//! THE NODE's DOOR (FOUNDATION §3 R7): every read a round makes goes through here — read once, then followed, as the
//! page's door (§2 R6).
//!
//! - A contract that can change (`Io::Get { subscribe: true }`) is GOT and SUBSCRIBED ONCE; its state is HELD; a
//!   notification's new state replaces it (`notified`). Asked again, a held one is ANSWERED HERE — no GET.
//! - A content-addressed read (`subscribe: false`: a tree block, a file piece) is held once got; one NOT THERE is
//!   answered here until the door's one backoff (1, 2, 4, then every 8 wake-ups) is due.
//! - A contract found NOT THERE is not remembered here: a round asks it again only when its listing moved (§2 R5,
//!   `upkeep::absent_of`), and that ask goes out.
//! - A read already asked is not asked twice: its answer reaches every round (R2).
//! - THE BUDGET: freenet 0.2.146 allows a delegate's unprompted runs 300 network operations a minute, and answers a
//!   GET it refuses as NOT THERE (`state: None`) — so the door never spends past `BUDGET` a wake-up (a GET and its
//!   SUBSCRIBE are two); the rest are kept WANTED and asked at the next wake-up (`woke`).
//!
//! Kept in the secrets: each id's entry (`door/e/<id>`), each held state (`door/h/<id>`), the wanted ids, the in-flight
//! ids, the held blocks in order (at most `BLOCKS`: the oldest let go), and this wake-up's spend.

use crate::upkeep::{Io, Reply};
use craftworks_identity::{self as identity, Host};
use serde::{Deserialize, Serialize};

/// Operations a WAKE-UP (~60 s): two wake-ups inside one of freenet's minutes still spend under its 300.
pub const BUDGET: u32 = 140;
/// Content-addressed states held at most (the oldest let go: read again when wanted).
pub const BLOCKS: usize = 2048;
/// A not-there content-addressed read: asked again after 1, 2, 4, then every `AGAIN_MAX` wake-ups.
pub const AGAIN_MAX: u64 = 8;
/// An ask unanswered this many wake-ups is let go (asked again when wanted) — `upkeep::STUCK`'s.
const LOST: u64 = crate::upkeep::STUCK;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
enum S {
    /// Known (content-addressed, said by its round), not asked yet.
    New,
    /// Asked at this wake-up, not answered yet.
    Asked(u64),
    /// Held (its state in `door/h/<id>`).
    Held,
    /// Content-addressed, not there: the last answer so at wake-up `at` (how many in a row: `Entry::misses`).
    Gone { at: u64 },
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
struct Entry {
    s: S,
    /// A contract that can change (got subscribed).
    follows: bool,
    /// Its subscription taken (`subscribed` ok): a held copy is current.
    subscribed: bool,
    /// Content-addressed: answers NOT THERE in a row (the backoff's step) — kept across an ask again.
    misses: u32,
    /// A LISTED contract (its writer's catalog names it): NOT THERE is asked again on the backoff, `RETRIES` times —
    /// noted before it is made (§2 R5: its own catalog notes it first), it is there moments later, and no change
    /// says so (11-01 audit: decided absent under a catalog that never changed again, it was never read). After, it is
    /// decided absent until its listing moves (R5).
    #[serde(default)]
    listed: bool,
}
/// A listed contract not there: asked again this many times on the backoff (1 + 2 + 4 + 8 + 8 + 8 wake-ups), then left
/// to its listing.
pub const RETRIES: u32 = 6;

const E: &[u8] = b"door/e/";
const H: &[u8] = b"door/h/";
const WANTED: &[u8] = b"door/wanted";
const ASKED: &[u8] = b"door/asked";
const HELD_BLOCKS: &[u8] = b"door/blocks";
const SPENT: &[u8] = b"door/spent";
const GONE: &[u8] = b"door/gone";

/// What the door knows of a contract's copy: read here (the node holds it — an UPDATE reaches it), read NOT THERE (no
/// copy reachable: a PUT makes it), or not read (yet).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Copy {
    Held,
    Gone,
    Unknown,
}
pub fn copy_of<H: Host>(h: &H, id: &[u8; 32]) -> Copy {
    match entry(h, id).map(|e| e.s) {
        Some(S::Held) => Copy::Held,
        Some(S::Gone { .. }) => Copy::Gone,
        _ => Copy::Unknown,
    }
}

fn key(p: &[u8], id: &[u8; 32]) -> Vec<u8> {
    [p, &id[..]].concat()
}
fn entry<H: Host>(h: &H, id: &[u8; 32]) -> Option<Entry> {
    h.get_secret(&key(E, id)).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok())
}
fn put_entry<H: Host>(h: &mut H, id: &[u8; 32], e: Option<Entry>) {
    h.set_secret(&key(E, id), &e.map(|e| bincode::serialize(&e).expect("an entry encodes")).unwrap_or_default());
}
fn list<H: Host, T: for<'a> Deserialize<'a>>(h: &H, k: &[u8]) -> Vec<T> {
    h.get_secret(k).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
fn put_list<H: Host, T: Serialize>(h: &mut H, k: &[u8], v: &[T]) {
    h.set_secret(k, &bincode::serialize(v).expect("a list encodes"));
}
/// This wake-up's spend: (wake-up, operations).
fn spent<H: Host>(h: &H) -> u32 {
    let w = identity::upkeep_wakeups(h);
    h.get_secret(SPENT).and_then(|b| bincode::deserialize::<(u64, u32)>(&b).ok()).filter(|(at, _)| *at == w).map_or(0, |(_, n)| n)
}
fn spend<H: Host>(h: &mut H, n: u32) {
    let w = identity::upkeep_wakeups(h);
    let now = spent(h) + n;
    h.set_secret(SPENT, &bincode::serialize(&(w, now)).expect("spend encodes"));
}

/// FOLLOWED BY INTENT (FOUNDATION §3 R7): a member whose page used this node within `ACTIVE` wake-ups (handed its
/// mandate over: `upkeep_since_tick`), among the `FOLLOWED_MAX` most recent — their contracts are subscribed; a dormant
/// member's are read, not followed (a delegate holds at most 256 subscriptions: 16 members, 16 each).
pub const ACTIVE: u64 = 30 * 24 * 60;
pub const FOLLOWED_MAX: usize = 16;
pub fn follows<H: Host>(h: &H, member: &[u8; 32]) -> bool {
    let mut recent: Vec<(u64, [u8; 32])> = identity::upkeep_members(h).into_iter().map(|m| (identity::upkeep_since_tick(h, &m), m)).filter(|(since, _)| *since <= ACTIVE).collect();
    recent.sort();
    recent.iter().take(FOLLOWED_MAX).any(|(_, m)| m == member)
}

/// CONTENT-ADDRESSED ids (tree blocks, file pieces) — never subscribed: said by the round that asks for them, before it
/// asks.
pub fn content_addressed<H: Host>(h: &mut H, ids: &[[u8; 32]]) {
    for id in ids {
        if entry(h, id).is_none() {
            put_entry(h, id, Some(Entry { s: S::New, follows: false, subscribed: false, misses: 0, listed: false }));
        }
    }
}
/// LISTED contracts (named by a writer's catalog): NOT THERE asked again on the backoff, `RETRIES` times — said by the
/// round that asks them.
pub fn listed<H: Host>(h: &mut H, ids: &[[u8; 32]]) {
    for id in ids {
        match entry(h, id) {
            Some(e) if !e.listed => put_entry(h, id, Some(Entry { listed: true, ..e })),
            None => put_entry(h, id, Some(Entry { s: S::New, follows: true, subscribed: false, misses: 0, listed: true })),
            _ => {}
        }
    }
}
/// Whether the door is still ASKING AGAIN for a listed contract not there (its round must not yet decide it absent).
pub fn retrying<H: Host>(h: &H, id: &[u8; 32]) -> bool {
    entry(h, id).is_some_and(|e| e.listed && matches!(e.s, S::Gone { .. }) && e.misses < RETRIES)
}

/// The backoff's wait after `misses` answers NOT THERE in a row: 1, 2, 4, then every `AGAIN_MAX` wake-ups.
fn again_after(misses: u32) -> u64 {
    (1u64 << misses.saturating_sub(1).min(3)).min(AGAIN_MAX)
}

/// The held state of `id`, if the door holds it.
pub fn held<H: Host>(h: &H, id: &[u8; 32]) -> Option<Vec<u8>> {
    entry(h, id).filter(|e| e.s == S::Held).and_then(|_| h.get_secret(&key(H, id)))
}

/// THE ROUNDS' READS, through the door: what goes out (GETs within the budget, a SUBSCRIBE with the first of a contract
/// that can change) and what is ANSWERED HERE (held, or a content-addressed read not there and not due). Writes pass.
pub fn issue<H: Host>(h: &mut H, io: Vec<Io>) -> (Vec<Io>, Vec<Reply>) {
    let w = identity::upkeep_wakeups(h);
    let (mut out, mut here) = (Vec::new(), Vec::new());
    let mut wanted: Vec<([u8; 32], bool)> = list(h, WANTED);
    let mut asked: Vec<[u8; 32]> = list(h, ASKED);
    for x in io {
        // (A write is sent as it is — its round's step — and counted: what the budget has left is the reads'. WRITTEN
        // HERE, the door's copy of that contract is the old one: read again on the next ask — as the page's door, R6.)
        let Io::Get { id, subscribe } = x else {
            if let Io::Update { id, .. } = &x {
                if entry(h, id).is_some_and(|e| e.s == S::Held) {
                    put_entry(h, id, None);
                    h.set_secret(&key(H, id), &[]);
                }
            }
            spend(h, 1);
            out.push(x);
            continue;
        };
        let e = entry(h, &id);
        // (Content-addressed — its round said so — is never subscribed, whatever it asked.)
        let subscribe = subscribe && e.is_none_or(|e| e.follows);
        match e.map(|e| e.s) {
            // HELD: answered here while it is current — a contract that can change only once its subscription is taken.
            Some(S::Held) if !subscribe || e.is_some_and(|e| e.subscribed) => {
                here.push(Reply::Got { id, state: h.get_secret(&key(H, &id)) });
                continue;
            }
            // ASKED: its answer is on its way (every round sees it).
            Some(S::Asked(_)) => continue,
            // NOT THERE (content-addressed), not due again yet: answered here.
            Some(S::Gone { at }) if (!subscribe || e.is_some_and(|e| e.listed)) && w < at + again_after(e.map_or(1, |e| e.misses)) => {
                here.push(Reply::Got { id, state: None });
                continue;
            }
            _ => {}
        }
        let cost = 1 + u32::from(subscribe && !e.is_some_and(|e| e.subscribed));
        if spent(h) + cost > BUDGET {
            if !wanted.iter().any(|(x, _)| *x == id) {
                wanted.push((id, subscribe));
            }
            continue;
        }
        spend(h, cost);
        put_entry(h, &id, Some(Entry { s: S::Asked(w), follows: subscribe, subscribed: e.is_some_and(|e| e.subscribed), misses: e.map_or(0, |e| e.misses), listed: e.is_some_and(|e| e.listed) }));
        if !asked.contains(&id) {
            asked.push(id);
        }
        out.push(Io::Get { id, subscribe: subscribe && !e.is_some_and(|e| e.subscribed) });
    }
    put_list(h, WANTED, &wanted);
    put_list(h, ASKED, &asked);
    (out, here)
}

/// A GET ANSWERED (`state`: none — not there): held, or remembered not there (content-addressed only). `false`: not
/// the door's ask (taken as it is).
pub fn got<H: Host>(h: &mut H, id: &[u8; 32], state: Option<&[u8]>) -> bool {
    let Some(e) = entry(h, id) else { return false };
    let w = identity::upkeep_wakeups(h);
    let mut asked: Vec<[u8; 32]> = list(h, ASKED);
    asked.retain(|x| x != id);
    put_list(h, ASKED, &asked);
    match state {
        Some(st) => {
            h.set_secret(&key(H, id), st);
            put_entry(h, id, Some(Entry { s: S::Held, misses: 0, ..e }));
            let mut gone: Vec<[u8; 32]> = list(h, GONE);
            if gone.contains(id) {
                gone.retain(|x| x != id);
                put_list(h, GONE, &gone);
            }
            if !e.follows {
                let mut b: Vec<[u8; 32]> = list(h, HELD_BLOCKS);
                b.retain(|x| x != id);
                b.push(*id);
                while b.len() > BLOCKS {
                    let old = b.remove(0);
                    h.set_secret(&key(H, &old), &[]);
                    put_entry(h, &old, None);
                }
                put_list(h, HELD_BLOCKS, &b);
            }
        }
        None if e.follows && !(e.listed && e.misses + 1 < RETRIES) => {
            // (A contract not there: nothing held — a round asks it again when its listing moved, §2 R5.)
            h.set_secret(&key(H, id), &[]);
            put_entry(h, id, None);
        }
        None => {
            put_entry(h, id, Some(Entry { s: S::Gone { at: w }, misses: e.misses + 1, ..e }));
            let mut gone: Vec<[u8; 32]> = list(h, GONE);
            if !gone.contains(id) {
                gone.push(*id);
                put_list(h, GONE, &gone);
            }
        }
    }
    true
}

/// A contract WRITTEN here (a PUT answered — its id known only then; an UPDATE is let go as it is sent): the door's
/// copy is the old one — read again on the next ask.
pub fn written<H: Host>(h: &mut H, id: &[u8; 32]) {
    if entry(h, id).is_some_and(|e| e.s == S::Held) {
        put_entry(h, id, None);
        h.set_secret(&key(H, id), &[]);
    }
}

/// A SUBSCRIPTION's answer: taken (a held copy is now current), or refused (asked again with the next read of it).
pub fn subscribed<H: Host>(h: &mut H, id: &[u8; 32], ok: bool) {
    if let Some(e) = entry(h, id) {
        put_entry(h, id, Some(Entry { subscribed: ok, ..e }));
    }
}

/// A CHANGE pushed: its new state held (a contract the door follows) — the rounds that read it wake on it.
pub fn notified<H: Host>(h: &mut H, id: &[u8; 32], state: &[u8]) {
    if entry(h, id).is_some() {
        h.set_secret(&key(H, id), state);
        put_entry(h, id, Some(Entry { s: S::Held, follows: true, subscribed: true, misses: 0, listed: false }));
    }
}

/// A WAKE-UP: a new budget — the WANTED reads asked (within it), an ask that never came back let go; and the
/// content-addressed reads NOT THERE whose backoff is due now (`due`: the rounds that wanted them begin again).
pub struct Woke {
    pub io: Vec<Io>,
    pub due: Vec<[u8; 32]>,
}
pub fn woke<H: Host>(h: &mut H) -> Woke {
    let w = identity::upkeep_wakeups(h);
    let mut asked: Vec<[u8; 32]> = list(h, ASKED);
    asked.retain(|id| match entry(h, id).map(|e| e.s) {
        Some(S::Asked(at)) if w.saturating_sub(at) >= LOST => {
            put_entry(h, id, None);
            false
        }
        Some(S::Asked(_)) => true,
        _ => false,
    });
    put_list(h, ASKED, &asked);
    let wanted: Vec<([u8; 32], bool)> = list(h, WANTED);
    put_list::<H, ([u8; 32], bool)>(h, WANTED, &[]);
    let (io, _) = issue(h, wanted.into_iter().map(|(id, subscribe)| Io::Get { id, subscribe }).collect());
    let due = list::<H, [u8; 32]>(h, GONE)
        .into_iter()
        .filter(|id| matches!(entry(h, id), Some(Entry { s: S::Gone { at }, misses, .. }) if w == at + again_after(misses)))
        .collect();
    Woke { io, due }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testhost::Map;

    fn wake(h: &mut Map, n: u64) {
        h.set_secret(identity::UPKEEP_WAKEUPS, &n.to_le_bytes());
    }
    fn get(id: u8, subscribe: bool) -> Io {
        Io::Get { id: [id; 32], subscribe }
    }

    /// A contract is got and subscribed ONCE; held and subscribed, it is answered here — no second GET.
    #[test]
    fn a_followed_contract_is_read_once_then_answered_from_its_copy() {
        let mut h = Map::default();
        let (out, here) = issue(&mut h, vec![get(1, true)]);
        assert_eq!((out, here.len()), (vec![get(1, true)], 0));
        assert_eq!(issue(&mut h, vec![get(1, true)]), (vec![], vec![]), "asked: not asked twice");
        assert!(got(&mut h, &[1; 32], Some(b"v1")));
        // (Its subscription not taken yet: the copy may be old — read again, and subscribed again.)
        let (out, _) = issue(&mut h, vec![get(1, true)]);
        assert_eq!(out, vec![get(1, true)], "not subscribed yet: read again, subscribed again");
        assert!(got(&mut h, &[1; 32], Some(b"v1")));
        subscribed(&mut h, &[1; 32], true);
        assert_eq!(issue(&mut h, vec![get(1, true)]), (vec![], vec![Reply::Got { id: [1; 32], state: Some(b"v1".to_vec()) }]));
        notified(&mut h, &[1; 32], b"v2");
        assert_eq!(issue(&mut h, vec![get(1, true)]).1, vec![Reply::Got { id: [1; 32], state: Some(b"v2".to_vec()) }], "the push is the copy");
        assert_eq!(held(&h, &[1; 32]), Some(b"v2".to_vec()));
    }

    /// A content-addressed read NOT THERE is answered here until the backoff is due: 1, 2, 4, then every 8 wake-ups.
    #[test]
    fn a_block_not_there_is_asked_again_backing_off() {
        let mut h = Map::default();
        let mut gaps = Vec::new();
        let mut last = 0;
        for w in 0..60u64 {
            wake(&mut h, w);
            let (out, _) = issue(&mut h, vec![get(2, false)]);
            if !out.is_empty() {
                gaps.push(w - last);
                last = w;
                assert!(got(&mut h, &[2; 32], None));
            }
        }
        assert_eq!(&gaps[1..7], &[1, 2, 4, 8, 8, 8]);
    }

    /// A content-addressed id (said by its round) is never SUBSCRIBED; NOT THERE, the wake-up its backoff is due names it
    /// (its round begins again) — once, at that wake-up.
    #[test]
    fn a_content_addressed_read_is_not_followed_and_its_due_wake_up_names_it() {
        let mut h = Map::default();
        content_addressed(&mut h, &[[7; 32]]);
        assert_eq!(issue(&mut h, vec![get(7, true)]).0, vec![get(7, false)], "never subscribed");
        assert!(got(&mut h, &[7; 32], None));
        let due: Vec<u64> = (1..20u64).filter(|w| { wake(&mut h, *w); let d = woke(&mut h).due; if !d.is_empty() { issue(&mut h, vec![get(7, true)]); got(&mut h, &[7; 32], None); } !d.is_empty() }).collect();
        assert_eq!(&due[..4], &[1, 3, 7, 15], "1, 2, 4, then 8 wake-ups apart");
        wake(&mut h, 20);
        issue(&mut h, vec![get(7, true)]);
        assert!(got(&mut h, &[7; 32], Some(b"b")));
        wake(&mut h, 23);
        assert!(woke(&mut h).due.is_empty(), "held: never due again");
    }

    /// A LISTED contract not there (noted before it was made) is asked again on the backoff while the door retries it —
    /// due wake-ups name it — and found, it is held; one never made is let go after RETRIES (its listing decides, R5).
    #[test]
    fn a_listed_contract_not_there_is_asked_again_then_left_to_its_listing() {
        let mut h = Map::default();
        listed(&mut h, &[[8; 32]]);
        issue(&mut h, vec![get(8, true)]);
        assert!(got(&mut h, &[8; 32], None));
        assert!(retrying(&h, &[8; 32]), "not there once: asked again");
        let mut asked = 1;
        for w in 1..60u64 {
            wake(&mut h, w);
            let due = woke(&mut h).due;
            if due.contains(&[8; 32]) {
                assert_eq!(issue(&mut h, vec![get(8, true)]).0.len(), 1, "due: asked again ({w})");
                got(&mut h, &[8; 32], None);
                asked += 1;
            }
        }
        assert_eq!(asked, RETRIES, "asked RETRIES times in all");
        assert!(!retrying(&h, &[8; 32]), "then left to its listing");
        // (Found on a retry: held.)
        let mut h = Map::default();
        listed(&mut h, &[[9; 32]]);
        issue(&mut h, vec![get(9, true)]);
        got(&mut h, &[9; 32], None);
        wake(&mut h, 1);
        assert!(woke(&mut h).due.contains(&[9; 32]));
        issue(&mut h, vec![get(9, true)]);
        assert!(got(&mut h, &[9; 32], Some(b"made")));
        assert!(!retrying(&h, &[9; 32]) && held(&h, &[9; 32]).is_some());
    }

    /// A CONTRACT not there is not remembered: asked again (its round asks only when its listing moved).
    #[test]
    fn a_contract_not_there_goes_out_again() {
        let mut h = Map::default();
        issue(&mut h, vec![get(3, true)]);
        assert!(got(&mut h, &[3; 32], None));
        assert_eq!(issue(&mut h, vec![get(3, true)]).0, vec![get(3, true)]);
    }

    /// THE BUDGET: past it, a read is kept WANTED — never sent to be refused (a refusal reads as "not there") — and
    /// asked at the next wake-up.
    #[test]
    fn past_the_budget_reads_wait_for_the_next_wake_up() {
        let mut h = Map::default();
        wake(&mut h, 1);
        let ids: Vec<Io> = (0..200u32).map(|i| { let mut id = [0u8; 32]; id[..4].copy_from_slice(&i.to_le_bytes()); Io::Get { id, subscribe: true } }).collect();
        let (out, _) = issue(&mut h, ids);
        assert_eq!(out.len() as u32, BUDGET / 2, "a GET and its SUBSCRIBE are two");
        assert_eq!(spent(&h), BUDGET);
        wake(&mut h, 2);
        let again = woke(&mut h).io;
        assert_eq!(again.len() as u32, BUDGET / 2, "the next wake-up asks the wanted");
        wake(&mut h, 3);
        assert_eq!(woke(&mut h).io.len(), 200 - 2 * (BUDGET as usize / 2));
    }

    /// An ask that never comes back is let go after LOST wake-ups (asked again when wanted).
    #[test]
    fn an_unanswered_ask_is_let_go() {
        let mut h = Map::default();
        issue(&mut h, vec![get(4, false)]);
        wake(&mut h, LOST);
        woke(&mut h);
        assert_eq!(issue(&mut h, vec![get(4, false)]).0, vec![get(4, false)]);
    }

    /// FOLLOWED BY INTENT: the most recent members within ACTIVE, at most FOLLOWED_MAX; one whose page has not used the
    /// node for longer is not followed.
    #[test]
    fn the_most_recent_members_are_followed() {
        let mut h = Map::default();
        let m = |i: u8| [i; 32];
        for i in 0..20u8 {
            wake(&mut h, u64::from(i));
            identity::upkeep_set_mandate(&mut h, &m(i), "did", &[]);
            identity::upkeep_set_tick(&mut h, &m(i));
        }
        wake(&mut h, 20);
        let followed: Vec<u8> = (0..20u8).filter(|i| follows(&h, &m(*i))).collect();
        assert_eq!(followed, (4..20).collect::<Vec<u8>>(), "the 16 most recent");
        wake(&mut h, 19 + ACTIVE + 1);
        assert!(!follows(&h, &m(19)), "dormant past ACTIVE");
    }

    /// Writes pass through untouched; an answer the door did not ask is not its own.
    #[test]
    fn writes_pass_and_strays_are_not_taken() {
        let mut h = Map::default();
        let put = Io::Update { id: [5; 32], delta: vec![1] };
        assert_eq!(issue(&mut h, vec![put.clone()]).0, vec![put]);
        assert!(!got(&mut h, &[6; 32], Some(b"x")));
    }
}
