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
    // (Written only when it changed: an idle wake-up's door writes nothing — R7, the cost gate.)
    let b = bincode::serialize(v).expect("a list encodes");
    if h.get_secret(k).as_deref() != Some(b.as_slice()) && !(v.is_empty() && h.get_secret(k).is_none()) {
        h.set_secret(k, &b);
    }
}
/// This wake-up's spend: what its asks cost — each GET asked at this wake-up (its entry `Asked(w)`), and its
/// subscription when it asked one — DERIVED from the asks and their entries, never a key of its own rewritten per
/// request (FOUNDATION §3 R7: `door/spent` was written in every run that asked).
fn spent<H: Host>(h: &H) -> u32 {
    let w = identity::upkeep_wakeups(h);
    list::<H, [u8; 32]>(h, ASKED)
        .iter()
        .filter_map(|id| entry(h, id))
        .filter(|e| e.s == S::Asked(w))
        .map(|e| 1 + u32::from(e.follows && !e.subscribed))
        .sum()
}
#[allow(dead_code)]
const _SPENT_WAS: &[u8] = SPENT;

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
/// (Tests — the cost gate: whether a round said this contract was LISTED, named by a catalog it read.)
#[cfg(test)]
pub(crate) fn is_listed<H: Host>(h: &H, id: &[u8; 32]) -> bool {
    entry(h, id).is_some_and(|e| e.listed)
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

/// THE ROUNDS DRIVEN THROUGH THE DOOR in one call (FOUNDATION §3 R7): what they ask goes out (`issue`), what the door
/// holds is answered here (`answered`: the rounds' answer handler) and the rounds driven on — at most `PUMPS` levels a
/// call (a round that asks again what it was just answered would never end). NOTHING A ROUND ASKS IS DROPPED: past the
/// cap, what needs the network is SENT now and what the door would answer from its copies is CARRIED (`door/carry`) —
/// answered first in the next call, the pass going on where it stopped. (11-03, row 39: past the cap the rest was traced
/// and returned unsent — "left for the next event", which never sent it: a round waited 3 wake-ups on a devices lookup
/// nobody asked, and held the follower's pass.) What goes out: the network's requests.
pub const PUMPS: usize = 32;
const CARRY: &[u8] = b"door/carry";
pub fn pump<H: Host>(h: &mut H, io: Vec<Io>, answered: &mut dyn FnMut(&mut H, [u8; 32], Option<Vec<u8>>) -> Vec<Io>) -> Vec<Io> {
    let carried: Vec<([u8; 32], bool)> = list(h, CARRY);
    if !carried.is_empty() {
        put_list::<H, ([u8; 32], bool)>(h, CARRY, &[]);
    }
    let mut io: Vec<Io> = carried.into_iter().map(|(id, subscribe)| Io::Get { id, subscribe }).chain(release_puts(h)).chain(io).collect();
    let mut out = Vec::new();
    for _ in 0..PUMPS {
        let (net, here) = issue(h, io);
        said(h, &net, &here);
        out.extend(net);
        if here.is_empty() {
            return out;
        }
        io = Vec::new();
        for r in here {
            if let Reply::Got { id, state } = r {
                io.extend(answered(h, id, state));
            }
        }
    }
    // (THE CAP: the network's requests out now; what the door answers from its copies carried to the next call — each
    // read as it was asked, followed or not.)
    let asked: Vec<([u8; 32], bool)> = io.iter().filter_map(|x| if let Io::Get { id, subscribe } = x { Some((*id, *subscribe)) } else { None }).collect();
    let (net, here) = issue(h, io);
    said(h, &net, &here);
    out.extend(net);
    let mut carry: Vec<([u8; 32], bool)> = list(h, CARRY);
    let n = carry.len();
    for r in &here {
        if let Reply::Got { id, .. } = r {
            let subscribe = asked.iter().any(|(a, s)| a == id && *s);
            if !carry.iter().any(|(c, _)| c == id) {
                carry.push((*id, subscribe));
            }
        }
    }
    if carry.len() != n {
        put_list(h, CARRY, &carry);
    }
    identity::upkeep_trace(h, &[format!("door: answered from its copies {PUMPS} times in one call — {} sent, {} carried to the next call", out.len(), carry.len())]);
    out
}
/// A WRITE INTO A BAG IS MADE INTO THE BAG'S REAL COPY (FOUNDATION §3 R7). A delegate's PUT is, BY DESIGN, a local upsert
/// then a broadcast (freenet `contract.rs:1758`): into a contract its node does not hold, the upsert makes a new local
/// copy and the broadcast reaches no holder of the real one (measured 11-03 at DEBUG, 0.2.146: fx's history answer sat
/// in a 513-byte local copy while C's inbox, on fz and fw, never held it). So a delegate writes only into a bag its node
/// HOLDS — the correct use of that PUT, not a workaround. The bag held (read through the door, followed): the PUT goes —
/// an upsert that merges into the copy the network holds. Not held: kept PENDING (`door/puts`) and the bag READ (followed); sent
/// when the read lands. Read NOT THERE: never written (a bag is made by its owner — a delegate never makes one); read
/// again on a backoff (1, 2, 4, 8 wake-ups), `PUT_TRIES` times, then let go and said. (Tails, pieces and blocks are the
/// writer's OWN contracts — made by it, content-addressed or its member's feed: they pass as they are.)
const PUTS: &[u8] = b"door/puts";
pub const PUT_TRIES: u32 = 6;
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct PendingPut {
    id: [u8; 32],
    params: Vec<u8>,
    state: Vec<u8>,
    tries: u32,
    next: u64,
}
fn bag_id<H: Host>(h: &H, params: &[u8]) -> Option<[u8; 32]> {
    crate::rekey_round::Held::of(h).map(|c| crate::upkeep::id_of(&c.bag, params))
}
/// The write as it may go now: the PUT (the bag held), the bag's READ (not held: the write kept pending), or nothing
/// (pending already, its read out or not due).
fn hold_first<H: Host>(h: &mut H, params: Vec<u8>, state: Vec<u8>) -> Option<Io> {
    let Some(id) = bag_id(h, &params) else { return Some(Io::Put { code: crate::upkeep::Code::Bag, params, state }) };
    if entry(h, &id).is_some_and(|e| e.s == S::Held) {
        return Some(Io::Put { code: crate::upkeep::Code::Bag, params, state });
    }
    let mut p: Vec<PendingPut> = list(h, PUTS);
    if !p.iter().any(|x| x.id == id && x.state == state) {
        p.push(PendingPut { id, params, state, tries: 0, next: identity::upkeep_wakeups(h) });
        put_list(h, PUTS, &p);
        identity::upkeep_trace(h, &[format!("door: write into {} held back — read first (not held here)", id[..4].iter().map(|b| format!("{b:02x}")).collect::<String>())]);
    }
    Some(Io::Get { id, subscribe: true })
}
/// The PENDING writes, each call: a bag now held — its write sent; not held and its read due — read again (backoff);
/// past `PUT_TRIES` — let go, said.
fn release_puts<H: Host>(h: &mut H) -> Vec<Io> {
    let p: Vec<PendingPut> = list(h, PUTS);
    if p.is_empty() {
        return Vec::new();
    }
    let w = identity::upkeep_wakeups(h);
    let (mut out, mut keep) = (Vec::new(), Vec::new());
    for mut x in p {
        let e = entry(h, &x.id);
        if e.is_some_and(|e| e.s == S::Held) {
            out.push(Io::Put { code: crate::upkeep::Code::Bag, params: x.params, state: x.state });
        } else if e.is_some_and(|e| matches!(e.s, S::Asked(_))) || w < x.next {
            keep.push(x);
        } else if x.tries + 1 >= PUT_TRIES {
            identity::upkeep_trace(h, &[format!("door: write into {} let go — the bag never read here ({} reads)", x.id[..4].iter().map(|b| format!("{b:02x}")).collect::<String>(), x.tries + 1)]);
        } else {
            x.tries += 1;
            x.next = w + (1u64 << x.tries.min(3));
            out.push(Io::Get { id: x.id, subscribe: true });
            keep.push(x);
        }
    }
    put_list(h, PUTS, &keep);
    out
}

/// The door's trace line: what went out, and what it answered from its copies (11-01: the asks alone were traced, a read
/// answered here looked like a GET to the network).
/// THE RUN's TRACE, said only where the run DRIVES (a wake-up, a page asking, the last answer out, a write's reply) —
/// FOUNDATION §3 R7: a trace line is a store write; an answer's, a push's, a subscription's own run says nothing, so it
/// writes only itself. Set by the delegate at each run.
static LOUD: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(true);
pub fn loud(on: bool) {
    LOUD.store(on, std::sync::atomic::Ordering::Relaxed);
}
pub fn is_loud() -> bool {
    LOUD.load(std::sync::atomic::Ordering::Relaxed)
}
fn said<H: Host>(h: &mut H, net: &[Io], here: &[Reply]) {
    if !is_loud() {
        return;
    }
    let h8 = |b: &[u8; 32]| b[..4].iter().map(|x| format!("{x:02x}")).collect::<String>();
    let gets: Vec<String> = net.iter().filter_map(|x| if let Io::Get { id, subscribe } = x { Some(format!("{}{}", h8(id), if *subscribe { "+sub" } else { "" })) } else { None }).collect();
    let held: Vec<String> = here.iter().filter_map(|r| if let Reply::Got { id, state } = r { Some(format!("{}{}", h8(id), if state.is_some() { "" } else { "(not there)" })) } else { None }).collect();
    if !gets.is_empty() || !held.is_empty() {
        identity::upkeep_trace(h, &[format!("door: out GET [{}]; from its copies [{}]", gets.join(" "), held.join(" "))]);
    }
}

/// THE ROUNDS' READS, through the door: what goes out (GETs within the budget, a SUBSCRIBE with the first of a contract
/// that can change) and what is ANSWERED HERE (held, or a content-addressed read not there and not due). Writes pass.
pub fn issue<H: Host>(h: &mut H, io: Vec<Io>) -> (Vec<Io>, Vec<Reply>) {
    let w = identity::upkeep_wakeups(h);
    let (mut out, mut here) = (Vec::new(), Vec::new());
    let mut wanted: Vec<([u8; 32], bool)> = list(h, WANTED);
    let mut asked: Vec<[u8; 32]> = list(h, ASKED);
    // (This wake-up's spend so far — derived — and what this call adds to it.)
    let mut used = spent(h);
    for x in io {
        // (A write is sent as it is — its round's step — and counted: what the budget has left is the reads'. WRITTEN
        // HERE, the door's copy of that contract is the old one: read again on the next ask — as the page's door, R6.)
        // A WRITE INTO A BAG THIS NODE DOES NOT HOLD: read first (`hold_first`), the write kept pending.
        let x = match x {
            Io::Put { code: crate::upkeep::Code::Bag, params, state } => match hold_first(h, params, state) {
                Some(x) => x,
                None => continue,
            },
            x => x,
        };
        let Io::Get { id, subscribe } = x else {
            if let Io::Update { id, .. } = &x {
                if entry(h, id).is_some_and(|e| e.s == S::Held) {
                    put_entry(h, id, None);
                    h.set_secret(&key(H, id), &[]);
                }
            }
            used += 1;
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
        if used + cost > BUDGET {
            if !wanted.iter().any(|(x, _)| *x == id) {
                wanted.push((id, subscribe));
            }
            continue;
        }
        used += cost;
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
    // (AN ANSWER WRITES ONLY ITSELF — its copy and its entry, FOUNDATION §3 R7: the asks list and the held blocks are
    // kept when the answers are TAKEN (`take_answered`), once a batch — 11-03, a GET answer's run wrote ~10 keys, 85–225 ms,
    // and 8–31 of them a minute spent the duty budget 2–7 times over.)
    match state {
        Some(st) => {
            h.set_secret(&key(H, id), st);
            put_entry(h, id, Some(Entry { s: S::Held, misses: 0, ..e }));
            let mut gone: Vec<[u8; 32]> = list(h, GONE);
            if gone.contains(id) {
                gone.retain(|x| x != id);
                put_list(h, GONE, &gone);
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

/// AN ASK STILL OUT (sent, not answered): the rounds are driven when none is — the answers taken together.
pub fn outstanding<H: Host>(h: &H) -> bool {
    list::<H, [u8; 32]>(h, ASKED).iter().any(|id| matches!(entry(h, id).map(|e| e.s), Some(S::Asked(_))))
}
/// THE ANSWERS TAKEN (each once): every ask sent and answered since the last taking — held (its copy), or not there —
/// as the rounds' replies, in the order asked; the asks still out kept. The held blocks noted here (their cap kept),
/// so an answer's own run writes only itself.
pub fn take_answered<H: Host>(h: &mut H) -> Vec<Reply> {
    let asked: Vec<[u8; 32]> = list(h, ASKED);
    if asked.is_empty() {
        return Vec::new();
    }
    let (mut out, mut keep) = (Vec::new(), Vec::new());
    let mut blocks: Vec<[u8; 32]> = list(h, HELD_BLOCKS);
    let n = blocks.len();
    let mut moved = false;
    for id in asked {
        match entry(h, &id) {
            Some(Entry { s: S::Asked(_), .. }) => keep.push(id),
            Some(Entry { s: S::Held, follows, .. }) => {
                out.push(Reply::Got { id, state: h.get_secret(&key(H, &id)) });
                if !follows {
                    blocks.retain(|x| *x != id);
                    blocks.push(id);
                    moved = true;
                }
            }
            _ => out.push(Reply::Got { id, state: None }),
        }
    }
    while blocks.len() > BLOCKS {
        let old = blocks.remove(0);
        h.set_secret(&key(H, &old), &[]);
        put_entry(h, &old, None);
    }
    if moved || blocks.len() != n {
        put_list(h, HELD_BLOCKS, &blocks);
    }
    put_list(h, ASKED, &keep);
    out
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

    /// AN ANSWER WRITES ONLY ITSELF (FOUNDATION §3 R7 — 11-03, spend build: a GET answer's run wrote ~10 keys, 85–225 ms,
    /// and 8–31 a minute spent the duty budget 2–7 times over): its copy and its entry, nothing else; the answers TAKEN
    /// together once no ask is out — each once, in the order asked, held or not there.
    #[test]
    fn an_answer_writes_only_itself_and_the_answers_are_taken_together() {
        let mut h = Map::default();
        let (out, _) = issue(&mut h, vec![get(1, true), get(2, false), get(3, false)]);
        assert_eq!(out.len(), 3);
        let before = h.0.clone();
        assert!(got(&mut h, &[1; 32], Some(b"one")));
        let changed: Vec<Vec<u8>> = h.0.iter().filter(|(k, v)| before.get(*k) != Some(*v)).map(|(k, _)| k.clone()).collect();
        assert_eq!(changed.len(), 2, "the answer's copy and entry, nothing else: {changed:?}");
        assert!(changed.contains(&key(H, &[1; 32])) && changed.contains(&key(E, &[1; 32])));
        assert!(outstanding(&h), "two asks still out");
        assert!(got(&mut h, &[2; 32], None));
        assert!(outstanding(&h), "one still out");
        assert!(got(&mut h, &[3; 32], Some(b"three")));
        assert!(!outstanding(&h), "none out: the rounds are driven now");
        let taken = take_answered(&mut h);
        assert_eq!(taken, vec![Reply::Got { id: [1; 32], state: Some(b"one".to_vec()) }, Reply::Got { id: [2; 32], state: None }, Reply::Got { id: [3; 32], state: Some(b"three".to_vec()) }], "each once, in the order asked");
        assert!(take_answered(&mut h).is_empty(), "taken once");
    }

    /// NOTHING A ROUND ASKS IS DROPPED AT THE CAP (row 39, fx 11-03: past `PUMPS` the rest was traced and returned unsent —
    /// a round waited 3 wake-ups on a devices lookup nobody asked). A round whose asks chain through the door's copies
    /// past the cap: what needs the network at the cap is SENT in that call; what the copies answer is CARRIED and
    /// answered first in the next call, which reaches the network read beyond it.
    #[test]
    fn past_the_pump_cap_nothing_a_round_asks_is_dropped() {
        let chain = |last: u8| move |_: &mut Map, id: [u8; 32], _: Option<Vec<u8>>| if id[0] < last { vec![get(id[0] + 1, false)] } else { vec![] };
        let hold = |h: &mut Map, upto: u8| {
            for i in 1..=upto {
                issue(h, vec![get(i, false)]);
                assert!(got(h, &[i; 32], Some(b"held")));
            }
        };
        // (a) the 33rd ask needs the network: sent in the same call.
        let mut h = Map::default();
        hold(&mut h, 32);
        let out = pump(&mut h, vec![get(1, false)], &mut chain(40));
        assert_eq!(out, vec![get(33, false)], "the ask past the cap that needs the network goes out now");
        // (b) the asks past the cap answer from the copies: carried, and the next call reaches the network read.
        let mut h = Map::default();
        hold(&mut h, 40);
        let out = pump(&mut h, vec![get(1, false)], &mut chain(41));
        assert!(out.is_empty(), "nothing for the network yet: {out:?}");
        let out = pump(&mut h, vec![], &mut chain(41));
        assert_eq!(out, vec![get(41, false)], "carried, answered first in the next call, and the read beyond it sent");
        assert!(pump(&mut h, vec![], &mut chain(41)).is_empty(), "carried once, not again");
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
