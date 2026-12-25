//! WHAT THIS NODE KEEPS, READ ONCE A DAY (12-24), a page open or not. Since 0.2.175 a freenet node keeps at most 8,192
//! contracts nobody subscribes to and lets go first those read least (`ring/hosting/cache.rs`, `estimators.rs`: a client's or
//! a delegate's reads, halved every four days). A delegate cannot subscribe to more than 256 contracts, ever; it can READ:
//! the lists its pages hand it (`identity::Request::Keep` — a table's blocks, a file's pieces, the app's own), each id
//! asked once a day, `A_WAKEUP` at a wake-up that has nothing else to send. An id not here any more is
//! never asked of the network here: an open page gets it (`first`); with none it waits for a page's own pass (`keep.js`:
//! tables and files) or a day's reading that finds a page open.
//!
//! Its answers drive no round: nothing kept, nothing written (`mine`).

use crate::upkeep::Io;
use craftworks_identity::{self as identity, Host};
use serde::{Deserialize, Serialize};

/// The ids asked at one wake-up: a run's most (`door::MAX_OPS_PER_RUN`). A day's wake-ups read `KEPT_MAX` with room.
const A_WAKEUP: usize = 4;
const DAY_MS: u64 = 86_400_000;
/// The pass: when it began, how many ids it is past (every list one after the other), and the ones asked last.
const PASS: &[u8] = b"identity_upkeep/kept-pass";
#[derive(Default, Serialize, Deserialize)]
struct Pass {
    began: u64,
    at: u32,
    out: Vec<[u8; 32]>,
}
fn pass<H: Host>(h: &H) -> Option<Pass> {
    h.get_secret(PASS).and_then(|b| bincode::deserialize(&b).ok())
}
fn put<H: Host>(h: &mut H, p: &Pass) {
    h.set_secret(PASS, &bincode::serialize(p).expect("a pass encodes"));
}

/// A WAKE-UP WITH NOTHING ELSE TO SEND: the next ids of the day's pass, to be asked (never subscribed), counted against
/// the cap. `now`: ms — none known, no pass.
pub fn woke<H: Host>(h: &mut H, now: u64) -> Vec<Io> {
    let lists = identity::upkeep_kept(h);
    let all: usize = lists.iter().map(|l| l.2 as usize).sum();
    if all == 0 || now == 0 {
        return Vec::new();
    }
    let mut p = pass(h).unwrap_or_default();
    if p.at as usize >= all && now.saturating_sub(p.began) < DAY_MS {
        return Vec::new();
    }
    if p.at as usize >= all || p.began == 0 {
        identity::upkeep_trace(h, &[format!("kept: {all} contract(s) of {} list(s), each read from now on", lists.len())]);
        p = Pass { began: now, ..Default::default() };
    }
    let most = A_WAKEUP.min(crate::duty::room(h));
    let mut ids = Vec::new();
    let mut skip = p.at as usize;
    'all: for (m, name, n) in &lists {
        let n = *n as usize;
        while skip < n && ids.len() < most {
            let chunk = identity::upkeep_kept_chunk(h, m, name, skip / identity::KEPT_CHUNK);
            let from = skip % identity::KEPT_CHUNK;
            let part: Vec<[u8; 32]> = chunk.into_iter().skip(from).take(most - ids.len()).collect();
            if part.is_empty() {
                break; // (Its ids not there: past this list.)
            }
            skip += part.len();
            ids.extend(part);
        }
        if ids.len() >= most {
            break 'all;
        }
        skip = skip.saturating_sub(n);
    }
    // (Fewer than asked for: every list's end reached.)
    p.at = if ids.len() < most { all as u32 } else { p.at + ids.len() as u32 };
    p.out = ids.clone();
    put(h, &p);
    crate::duty::took(h, ids.len());
    ids.into_iter().map(|id| Io::Get { id, subscribe: false }).collect()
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
            out.extend(woke(h, *t).into_iter().map(|io| match io { Io::Get { id, subscribe: false } => id, _ => panic!("read, never followed") }));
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
        assert_eq!(got, [a.clone(), b.clone()].concat(), "each once, in a day");
        assert!(mine(&h, got.last().unwrap()), "its answer drives nothing");
        let second = day(&mut h, &mut t, 200);
        assert_eq!(second.len(), 705, "read again the next day");
        assert!(matches!(keep(&mut h, "f/a", ids(3, 2)), Answer::Kept { kept: true, all: 7, .. }));
        t += DAY_MS;
        assert_eq!(day(&mut h, &mut t, 10), [ids(3, 2), b.clone()].concat(), "the list as handed last");
        assert!(matches!(keep(&mut h, "app", ids(4, identity::KEPT_MAX)), Answer::Kept { kept: false, all: 7, .. }));
        assert!(matches!(keep(&mut h, "f/a", Vec::new()), Answer::Kept { kept: false, all: 5, .. }));
        assert!(matches!(keep(&mut h, "app", ids(4, identity::KEPT_MAX - 5)), Answer::Kept { kept: true, .. }));
        t += DAY_MS;
        // (From a pass's start: the most kept fits in a day of wake-ups.)
        h.set_secret(PASS, &[]);
        assert_eq!(day(&mut h, &mut t, 1439).len(), identity::KEPT_MAX, "the most kept, all of it in a day");
        assert!(!mine(&h, &[7; 32]));
    }
}
