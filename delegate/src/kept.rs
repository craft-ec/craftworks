//! WHAT THIS NODE KEEPS, READ ONCE A DAY (12-24), a page open or not. Since 0.2.175 a freenet node keeps at most 8,192
//! contracts nobody subscribes to and lets go first those read least (`ring/hosting/cache.rs`, `estimators.rs`: a client's or
//! a delegate's reads, halved every four days). A delegate cannot subscribe to more than 256 contracts, ever; it can READ:
//! the lists its pages hand it (`identity::Request::Keep` — a table's blocks, a file's pieces, the app's own), each id
//! asked once a day, `A_WAKEUP` at a wake-up that has nothing else to send. An id not here any more is
//! never asked of the network here: an open page gets it (`first`); with none it waits for a page's own pass (`keep.js`:
//! tables and files) or a day's reading that finds a page open.
//!
//! IN ORDER (12-26): the app's two SITES, the tables' HEADS (one contract each, with one state: gone, the table is gone — a
//! board and a channel, four full nodes), their blocks, the files and the rest, the app's packages last (every node that
//! uses the app holds those). A head is handed by its page (the list `heads`, and each table's first id), and NOTED HERE as
//! the account signs it for a page (`signed`): a page closed a moment after its first write handed nothing yet. The sites are FOLLOWED too, two places of the 256: freenet
//! never lets go what a delegate follows. Four full nodes moved from 0.2.160 to 1.0.0 with no page open had let go of the
//! loader's site in 25 min, and the app opened on none of them.
//! AFTER A NODE's START, BEGUN AGAIN (`started`): what 0.2.160 counted as read is not carried over a move to 0.2.175 or
//! later, which lets go from its 8th minute. The sites and the tables are then read as fast as the cap allows, `SPARE` left
//! to the rounds: each last answer asks for the next ones (`next`).
//!
//! Its answers drive no round: nothing kept, nothing written (`mine`).

use crate::upkeep::Io;
use craftworks_identity::{self as identity, Host};
use serde::{Deserialize, Serialize};

/// The ids asked at one wake-up: a run's most (`door::MAX_OPS_PER_RUN`). A day's wake-ups read `KEPT_MAX` with room.
const A_WAKEUP: usize = 4;
const DAY_MS: u64 = 86_400_000;
/// The app's list, and its SITES: the first ids of it (`loader.js`, `ctx.sitePieces`).
const APP: &str = "app";
const SITES: u32 = 2;
/// A table's list (`keep.js`: `t/<id>`), its head first; and the list of every head.
const TABLE: &str = "t/";
/// The heads this account signed for its pages, oldest first, at most `SIGNED_MAX`.
const SIGNED: &[u8] = b"identity_upkeep/kept-signed";
const SIGNED_MAX: usize = 512;
/// What the reading after a node's start leaves of the cap to the rounds (`duty::room`).
const SPARE: usize = 3 * crate::duty::CAP;
/// The pass: when it began, how many ids it is past (every list one after the other, `parts`), the ones asked last, and
/// whether the node's start began it (its sites and tables read at once).
const PASS: &[u8] = b"identity_upkeep/kept-pass";
#[derive(Default, Serialize, Deserialize)]
struct Pass {
    began: u64,
    at: u32,
    out: Vec<[u8; 32]>,
    quick: bool,
}
fn pass<H: Host>(h: &H) -> Option<Pass> {
    h.get_secret(PASS).and_then(|b| bincode::deserialize(&b).ok())
}
fn put<H: Host>(h: &mut H, p: &Pass) {
    h.set_secret(PASS, &bincode::serialize(p).expect("a pass encodes"));
}

/// HEADS SIGNED for a page (`node::page_asked`): each noted once.
pub fn signed<H: Host>(h: &mut H, ids: &[[u8; 32]]) {
    let mut all = heads(h);
    let n = all.len();
    for id in ids {
        if !all.contains(id) {
            all.push(*id);
        }
    }
    if all.len() > n {
        all.drain(..all.len().saturating_sub(SIGNED_MAX));
        h.set_secret(SIGNED, &all.concat());
    }
}
fn heads<H: Host>(h: &H) -> Vec<[u8; 32]> {
    h.get_secret(SIGNED).unwrap_or_default().chunks_exact(32).map(|b| b.try_into().expect("32")).collect()
}

/// What is read: the lists handed (`identity::upkeep_kept`) and the heads signed.
struct What {
    lists: identity::KeptLists,
    signed: Vec<[u8; 32]>,
}
/// The heads signed, among `What`'s parts.
const NO_LIST: usize = usize::MAX;
impl What {
    fn of<H: Host>(h: &H) -> Self {
        What { lists: identity::upkeep_kept(h), signed: heads(h) }
    }
    fn all(&self) -> usize {
        self.signed.len() + self.lists.iter().map(|l| l.2 as usize).sum::<usize>()
    }
    /// In the order they are read: `(list, from, to)`, the sites first — and how many ids the sites, the heads and the
    /// tables are.
    fn parts(&self) -> (Vec<(usize, usize, usize)>, usize) {
        let mut all = vec![(1u8, NO_LIST, 0, self.signed.len())];
        for (i, (_, name, n)) in self.lists.iter().enumerate() {
            let n = *n as usize;
            // (`own`: the first ids of a list that go before the rest of it.)
            let (own, before, after) = match name.as_str() {
                APP => (n.min(SITES as usize), 0, 4),
                identity::KEPT_HEADS => (n, 1, 1),
                t if t.starts_with(TABLE) => (n.min(1), 1, 2),
                _ => (0, 3, 3),
            };
            all.extend([(before, i, 0, own), (after, i, own, n)]);
        }
        all.sort_by_key(|p| p.0);
        let first = all.iter().filter(|p| p.0 < 3).map(|p| p.3 - p.2).sum();
        (all.into_iter().map(|(_, i, from, to)| (i, from, to)).collect(), first)
    }
    /// At most `most` ids of a part, from `at`; and whether they are the app's sites.
    fn ids<H: Host>(&self, h: &H, i: usize, at: usize, most: usize) -> (Vec<[u8; 32]>, bool) {
        if i == NO_LIST {
            return (self.signed.iter().skip(at).take(most).copied().collect(), false);
        }
        let (m, name, _) = &self.lists[i];
        let chunk = identity::upkeep_kept_chunk(h, m, name, at / identity::KEPT_CHUNK);
        (chunk.into_iter().skip(at % identity::KEPT_CHUNK).take(most).collect(), name == APP && at < SITES as usize)
    }
}

/// THE NODE STARTED: the pass begins again at the next wake-up, its sites and tables at once.
pub fn started<H: Host>(h: &mut H) {
    if What::of(h).all() > 0 {
        put(h, &Pass { quick: true, ..Default::default() });
    }
}
/// Whether the node's start began the pass and its sites and tables are not all asked: read whatever else a wake-up sends.
pub fn behind<H: Host>(h: &H) -> bool {
    pass(h).is_some_and(|p| p.quick)
}

/// A WAKE-UP WITH NOTHING ELSE TO SEND (or `behind`): the next ids of the day's pass, to be asked, counted against the
/// cap; a site followed too. `now`: ms — none known, no pass.
pub fn woke<H: Host>(h: &mut H, now: u64) -> Vec<Io> {
    let what = What::of(h);
    let all = what.all();
    if all == 0 || now == 0 {
        return Vec::new();
    }
    let mut p = pass(h).unwrap_or_default();
    if p.at as usize >= all && now.saturating_sub(p.began) < DAY_MS {
        return Vec::new();
    }
    if p.at as usize >= all || p.began == 0 {
        identity::upkeep_trace(h, &[format!("kept: {all} contract(s) of {} list(s), each read from now on{}", what.lists.len(), if p.quick { ", the node just started" } else { "" })]);
        p = Pass { began: now, quick: p.quick, ..Default::default() };
    }
    let most = A_WAKEUP.min(crate::duty::room(h));
    ask(h, p, &what, most)
}

/// AN ANSWER of the pass (`mine`), the last one asked: after a node's start, the next ids at once, `SPARE` left.
pub fn next<H: Host>(h: &mut H, id: &[u8; 32]) -> Vec<Io> {
    let Some(p) = pass(h).filter(|p| p.quick && p.out.last() == Some(id)) else { return Vec::new() };
    let most = A_WAKEUP.min(crate::duty::room(h).saturating_sub(SPARE));
    if most == 0 {
        return Vec::new();
    }
    let what = What::of(h);
    ask(h, p, &what, most)
}

/// The pass's next `most` ids.
fn ask<H: Host>(h: &mut H, mut p: Pass, what: &What, most: usize) -> Vec<Io> {
    let all = what.all();
    let (parts, first) = what.parts();
    let mut asked: Vec<([u8; 32], bool)> = Vec::new();
    let mut skip = p.at as usize;
    'all: for (i, from, to) in parts {
        let mut at = from + skip;
        while at < to && asked.len() < most {
            let (part, site) = what.ids(h, i, at, (most - asked.len()).min(to - at));
            if part.is_empty() {
                break; // (Its ids not there: past this list.)
            }
            at += part.len();
            asked.extend(part.into_iter().map(|id| (id, site)));
        }
        if asked.len() >= most {
            break 'all;
        }
        skip = skip.saturating_sub(to - from);
    }
    // (Fewer than asked for: every list's end reached.)
    p.at = if asked.len() < most { all as u32 } else { p.at + asked.len() as u32 };
    p.quick = p.quick && (p.at as usize) < first;
    p.out = asked.iter().map(|a| a.0).collect();
    put(h, &p);
    let io: Vec<Io> = asked.into_iter().map(|(id, site)| Io::Get { id, subscribe: site && crate::door::site_slot(h, &id) }).collect();
    crate::duty::took(h, io.iter().map(crate::duty::cap_of).sum());
    io
}

/// An ANSWER that is only this pass's (no round waits on the contract): nothing to do for it.
pub fn mine<H: Host>(h: &H, id: &[u8; 32]) -> bool {
    !crate::door::waits(h, id) && pass(h).is_some_and(|p| p.out.contains(id))
}

#[cfg(test)]
mod tests {
    use super::*;
    use identity::{Answer, Request};
    use crate::testhost::Map;
    fn ids(tag: u8, n: usize) -> Vec<[u8; 32]> {
        (0..n).map(|i| { let mut b = [tag; 32]; b[..4].copy_from_slice(&(i as u32).to_le_bytes()); b }).collect()
    }
    fn keep(h: &mut Map, name: &str, ids: Vec<[u8; 32]>) -> Answer {
        identity::serve(h, Request::Keep { name: name.into(), ids }, [9; 32])
    }
    /// The day's reads, `mins` wake-ups from `t`.
    fn day(h: &mut Map, t: &mut u64, mins: u64) -> Vec<[u8; 32]> {
        let mut out = Vec::new();
        for _ in 0..mins {
            *t += 60_000;
            crate::duty::set_free(false);
            crate::duty::CLOCK_MS.with(|c| c.set(*t));
            out.extend(woke(h, *t).into_iter().map(|io| match io { Io::Get { id, .. } => id, _ => panic!("read") }));
        }
        out
    }

    /// Every id of every list read ONCE A DAY, four a wake-up at most, within a day at the most kept; a list handed again
    /// replaces its ids, one emptied is read no more; past the most a list is refused whole and the others stay.
    #[test]
    fn each_kept_contract_is_read_once_a_day() {
        let mut h = Map::default();
        assert!(matches!(identity::serve(&mut h, Request::Provision { seed: [5; 32], did: [0x44; 32], pin: "246810".into(), data: vec![] }, [9; 32]), Answer::Unlocked { .. }));
        let (a, b) = (ids(1, 700), ids(2, 5));
        assert!(matches!(keep(&mut h, "f/a", a.clone()), Answer::Kept { kept: true, all: 700, .. }));
        assert!(matches!(keep(&mut h, "t/b", b.clone()), Answer::Kept { kept: true, all: 705, .. }));
        let mut t = 1_000_000_000_000;
        let got = day(&mut h, &mut t, 1439);
        assert_eq!(got, [b.clone(), a.clone()].concat(), "each once, in a day, the table first");
        assert!(mine(&h, got.last().unwrap()), "its answer drives nothing");
        let second = day(&mut h, &mut t, 200);
        assert_eq!(second.len(), 705, "read again the next day");
        assert!(matches!(keep(&mut h, "f/a", ids(3, 2)), Answer::Kept { kept: true, all: 7, .. }));
        t += DAY_MS;
        assert_eq!(day(&mut h, &mut t, 10), [b.clone(), ids(3, 2)].concat(), "the list as handed last");
        assert!(matches!(keep(&mut h, "app", ids(4, identity::KEPT_MAX)), Answer::Kept { kept: false, all: 7, .. }));
        assert!(matches!(keep(&mut h, "f/a", Vec::new()), Answer::Kept { kept: false, all: 5, .. }));
        assert!(matches!(keep(&mut h, "app", ids(4, identity::KEPT_MAX - 5)), Answer::Kept { kept: true, .. }));
        // (The tables' heads: beside the most, never refused for it.)
        assert!(matches!(keep(&mut h, "heads", ids(5, 9)), Answer::Kept { kept: true, .. }));
        assert!(matches!(keep(&mut h, "app", ids(4, identity::KEPT_MAX - 5)), Answer::Kept { kept: true, .. }));
        assert!(matches!(keep(&mut h, "heads", Vec::new()), Answer::Kept { kept: false, .. }));
        t += DAY_MS;
        // (From a pass's start: the most kept fits in a day of wake-ups.)
        h.set_secret(PASS, &[]);
        assert_eq!(day(&mut h, &mut t, 1439).len(), identity::KEPT_MAX, "the most kept, all of it in a day");
        assert!(!mine(&h, &[7; 32]));
    }

    /// THE NODE STARTED: the pass begins again — the two sites, followed, then the tables, each last answer asking for the
    /// next ones within the cap (`SPARE` left); the files and the app's packages after them, at a wake-up's pace.
    #[test]
    fn a_nodes_start_reads_the_sites_and_the_tables_first() {
        let mut h = Map::default();
        assert!(matches!(identity::serve(&mut h, Request::Provision { seed: [5; 32], did: [0x44; 32], pin: "246810".into(), data: vec![] }, [9; 32]), Answer::Unlocked { .. }));
        let (app, file, table) = (ids(1, 300), ids(2, 9), ids(3, 100));
        keep(&mut h, "app", app.clone());
        keep(&mut h, "f/a", file.clone());
        keep(&mut h, "t/b", table.clone());
        keep(&mut h, "heads", vec![[7; 32], [8; 32]]);
        signed(&mut h, &[[9; 32]]);
        signed(&mut h, &[[9; 32], [10; 32]]);
        let mut t = 1_000_000_000_000;
        let order = [app[..2].to_vec(), vec![[9; 32], [10; 32], table[0], [7; 32], [8; 32]], table[1..].to_vec(), file.clone(), app[2..].to_vec()].concat();
        assert_eq!(day(&mut h, &mut t, 1439), order, "each once, in order");
        assert!(day(&mut h, &mut t, 0).is_empty() && woke(&mut h, t).is_empty() && !behind(&h), "read: not again today");
        started(&mut h);
        assert!(behind(&h));
        let (mut got, mut first) = (Vec::new(), 0);
        for wake in 1..=8 {
            t += 60_000;
            crate::duty::CLOCK_MS.with(|c| c.set(t));
            let mut io = woke(&mut h, t);
            if wake == 1 {
                assert_eq!(io[..2], [Io::Get { id: app[0], subscribe: true }, Io::Get { id: app[1], subscribe: true }], "the sites followed");
            }
            assert!(io[if wake == 1 { 2 } else { 0 }..].iter().all(|x| matches!(x, Io::Get { subscribe: false, .. })), "nothing else is");
            while !io.is_empty() {
                let asked: Vec<[u8; 32]> = io.iter().map(|x| match x { Io::Get { id, .. } => *id, _ => panic!("read") }).collect();
                got.extend(asked.clone());
                io = asked.iter().flat_map(|id| { assert!(mine(&h, id)); next(&mut h, id) }).collect();
            }
            assert!(crate::duty::room(&h) + A_WAKEUP >= SPARE, "the rounds' part left");
            if wake == 1 {
                assert!(got.len() >= 7, "the sites and every head at the first wake-up: {}", got.len());
            }
            if first == 0 && !behind(&h) {
                first = wake;
            }
        }
        assert_eq!(got, order[..got.len()], "in order, each once");
        assert!((1..=7).contains(&first), "the sites and the tables within 7 min of the start, before freenet lets anything go: {first}");
        // A start in the middle of a pass: from its beginning.
        started(&mut h);
        t += 60_000;
        crate::duty::CLOCK_MS.with(|c| c.set(t));
        assert_eq!(woke(&mut h, t).len(), A_WAKEUP);
        assert_eq!(pass(&h).unwrap().out, order[..A_WAKEUP]);
    }
}
