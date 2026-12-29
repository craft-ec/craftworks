//! THE NODE's DOOR (FOUNDATION §3 R7): every read a round makes goes through here — read once, then followed, as the
//! page's door (§2 R6).
//!
//! - A contract that can change (`Io::Get { subscribe: true }`) is GOT and SUBSCRIBED ONCE; its state is HELD; a
//!   notification's new state replaces it (`notified`). Asked again, a held one is ANSWERED HERE — no GET.
//! - A content-addressed read (`subscribe: false`: a tree block, a file piece) is held once got; one NOT THERE is
//!   answered here until the door's one backoff (1, 2, 4, then every 8 wake-ups) is due.
//! - A contract found NOT THERE is not remembered here, and NOT ASKED AGAIN by the door: what lists it is written only
//!   once it is made (§2 R5), so its round DECIDES IT ABSENT at once and asks again only when its listing moved
//!   (`upkeep::absent_of`) — one GET per listing state.
//! - ONE READ PATH: a page's reads never stand in for the node's — open or not, what the node reads it reads itself
//!   (`current`: a kept copy only while immutable or subscribed).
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

mod refollow;
pub mod unpublished;
pub use refollow::{refollow, started};

/// Operations a WAKE-UP (~60 s): two wake-ups inside one of freenet's minutes still spend under its 300.
pub const BUDGET: u32 = 140;
/// Content-addressed states held at most (the oldest let go: read again when wanted).
pub const BLOCKS: usize = 2048;
/// …and their bytes: freenet 1.0.0 gives a delegate 64 MiB for all its secrets and refuses its writes past that.
pub const BLOCKS_BYTES: usize = 12 << 20;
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
    /// DECLARED content-addressed by its round (`content_addressed`: a tree block, a file piece) — never followed,
    /// whatever an ask says. Every other entry is a contract that CAN CHANGE, followed once any ask subscribes it
    /// (k95-long-tree on 81eec94: the account's key log and card, first asked unsubscribed — the member not followed yet
    /// — were held as content-addressed for good, every later `+sub` ask answered from the copy).
    fixed: bool,
    /// SAID TO CHANGE by its round (`can_change`) though read unsubscribed (a member not followed: "read, not followed"):
    /// never held as content-addressed — its copy answered only while current (a page open, nothing known to change it),
    /// read again otherwise.
    mutable: bool,
    /// What following it is WORTH (`Worth`, as its round declared it; 0 — a decision input — undeclared).
    worth: u8,
}

const E: &[u8] = b"door/e/";
const H: &[u8] = b"door/h/";
const WANTED: &[u8] = b"door/wanted";
const ASKED: &[u8] = b"door/asked";
const HELD_BLOCKS: &[u8] = b"door/blocks";
const SPENT: &[u8] = b"door/spent";
const GONE: &[u8] = b"door/gone";
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (k95-long-tree on 81eec94): an entry's first ask decides for good whether it is followed —
    /// one made unsubscribed is held as content-addressed, every later `+sub` ask answered from its copy.
    pub(crate) static HELD_FOR_GOOD: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (a96c5da's door): a held copy is current only once its subscribe's reply came.
    pub(crate) static NO_SUB_SENT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
thread_local! {
    /// THE NEGATIVE CONTROL (dcb1c1f's door): a contract that can change, not there, forgotten — asked again at once.
    pub(crate) static NO_GONE_BACKOFF: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
fn no_gone_backoff() -> bool {
    #[cfg(test)]
    if NO_GONE_BACKOFF.with(|f| f.get()) {
        return true;
    }
    false
}
thread_local! {
    /// THE NEGATIVE CONTROL (f97849a's door): a read still queued is let go as lost like one sent.
    pub(crate) static QUEUED_LOST: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
fn queued_lost() -> bool {
    #[cfg(test)]
    if QUEUED_LOST.with(|f| f.get()) {
        return true;
    }
    false
}
fn sub_sent() -> bool {
    #[cfg(test)]
    if NO_SUB_SENT.with(|f| f.get()) {
        return false;
    }
    true
}
thread_local! {
    /// THE NEGATIVE CONTROL (09084ec's door): a read's entry alone says it waits — listed or not.
    pub(crate) static UNLISTED_WAITS: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
fn waits_unlisted() -> bool {
    #[cfg(test)]
    return UNLISTED_WAITS.with(|f| f.get());
    #[cfg(not(test))]
    false
}
fn held_for_good() -> bool {
    #[cfg(test)]
    return HELD_FOR_GOOD.with(|f| f.get());
    #[cfg(not(test))]
    false
}

impl Entry {
    /// A contract that CAN CHANGE: followed, or said to change by its round.
    fn changes(&self) -> bool {
        !self.fixed && (self.follows || self.mutable)
    }
}
/// THESE CONTRACTS CAN CHANGE (their round says so — a member's round reading them unsubscribed, the member not
/// followed: `reads::go`): never held as content-addressed (k95-long-tree on 81eec94 — the account's key log and card,
/// first read for a member not followed yet, held for good; the node never learned the device credentialed after).
pub fn can_change<H: Host>(h: &mut H, ids: &[[u8; 32]]) {
    if held_for_good() {
        return;
    }
    for id in ids {
        match entry(h, id) {
            None => put_entry(h, id, Some(Entry { s: S::New, follows: false, subscribed: false, misses: 0, fixed: false, mutable: true, worth: 0 })),
            Some(e) if !e.fixed && !e.mutable => put_entry(h, id, Some(Entry { mutable: true, ..e })),
            _ => {}
        }
    }
}
fn key(p: &[u8], id: &[u8; 32]) -> Vec<u8> {
    [p, &id[..]].concat()
}
fn entry<H: Host>(h: &H, id: &[u8; 32]) -> Option<Entry> {
    h.get_secret(&key(E, id)).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok())
}
/// A contract's door entry, SAID — and whether the page is asked it (`first`) and whether it is out (`asked`): a stalled
/// round names what each read it waits on is waiting for (12-10, k90 on 09084ec: "1 block(s)" unanswered for nine
/// wake-ups, nothing naming which, nor whether it was out, parked on the page, or answered to no one).
pub fn entry_said<H: Host>(h: &H, id: &[u8; 32]) -> String {
    let e = entry(h, id).map(|e| format!("{:?}{}", e.s, if e.subscribed { "+sub" } else { "" })).unwrap_or_else(|| "-".into());
    let out = if listed(h, ASKED, id) { " asked" } else { "" };
    format!("{e}{out}")
}
fn put_entry<H: Host>(h: &mut H, id: &[u8; 32], e: Option<Entry>) {
    h.set_secret(&key(E, id), &e.map(|e| bincode::serialize(&e).expect("an entry encodes")).unwrap_or_default());
}
fn list<H: Host, T: for<'a> Deserialize<'a>>(h: &H, k: &[u8]) -> Vec<T> {
    h.get_secret(k).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
/// Whether a list of ids kept holds `id` (never decoded for it: `bytes::ids_have`).
fn listed<H: Host>(h: &H, k: &[u8], id: &[u8; 32]) -> bool {
    h.get_secret(k).is_some_and(|b| crate::bytes::ids_have(&b, id))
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

/// A PAGE IS OPEN WHILE IT ASKS (11-28, the owner's node on v461): judged by the page's REQUESTS — any request a web app
/// of this node sent (`page_here`, at the one entry every answered request passes, `node::page_asked`) within
/// `PAGE_AWAY` wake-ups. A SIGNAL only (a page's request is a free run, `node::carry`): the page's reads never stand in
/// for the node's — what the node decides on it reads itself (`current`). Kept as the wake-up count of the last request
/// (`PAGE`), written only when that count moved.
pub const PAGE_AWAY: u64 = 2;
const PAGE: &[u8] = b"door/page";
pub fn page_open<H: Host>(h: &H) -> bool {
    let at = h.get_secret(PAGE).and_then(|b| b.try_into().ok()).map(u64::from_le_bytes);
    at.is_some_and(|at| identity::upkeep_wakeups(h).saturating_sub(at) < PAGE_AWAY)
}
/// A PAGE ASKED (a request from a web app of this node, answered): the page is open now.
pub fn page_here<H: Host>(h: &mut H) {
    let w = identity::upkeep_wakeups(h).to_le_bytes();
    if h.get_secret(PAGE).as_deref() != Some(&w[..]) {
        h.set_secret(PAGE, &w);
    }
}

/// CONTENT-ADDRESSED ids (tree blocks, file pieces) — never subscribed: said by the round that asks for them, before it
/// asks.
pub fn content_addressed<H: Host>(h: &mut H, ids: &[[u8; 32]]) {
    for id in ids {
        if entry(h, id).is_none() {
            put_entry(h, id, Some(Entry { s: S::New, follows: false, subscribed: false, misses: 0, fixed: true, mutable: false, worth: 0 }));
        }
    }
}
/// The backoff's wait after `misses` answers NOT THERE in a row: 1, 2, 4, then every `AGAIN_MAX` wake-ups.
pub(crate) fn again_after(misses: u32) -> u64 {
    (1u64 << misses.saturating_sub(1).min(3)).min(AGAIN_MAX)
}

/// Whether a read of content-addressed `id` would be answered NOT THERE here now (its last answer so, its backoff not
/// due): asked now, it never reaches the network. Never of a contract the node HOLDS BY NOW (`Host::node_holds`): its page
/// made it since. (12-25: a new account's node asked for its card a moment before its page PUT it; the page's `Decide`s
/// were answered "the account's card is not there" from this record, 62 s, to the next wake-up.)
pub fn not_there_yet<H: Host>(h: &H, id: &[u8; 32]) -> bool {
    let w = identity::upkeep_wakeups(h);
    entry(h, id).is_some_and(|e| matches!(e.s, S::Gone { at } if w < at + again_after(e.misses))) && h.node_holds(id).flatten().is_none()
}

/// What listed `id` MOVED: its not-there backoff ended — read at its next ask.
pub fn forget_not_there<H: Host>(h: &mut H, id: &[u8; 32]) {
    if let Some(e) = entry(h, id).filter(|e| matches!(e.s, S::Gone { .. })) {
        put_entry(h, id, Some(Entry { s: S::New, misses: 0, ..e }));
    }
}
/// Whether `id`'s last read here answered NOT THERE (any contract — its backoff aside).
pub fn read_not_there<H: Host>(h: &H, id: &[u8; 32]) -> bool {
    entry(h, id).is_some_and(|e| matches!(e.s, S::Gone { .. }))
}

/// Whether the door FOLLOWS `id` — holds its subscription (its changes notified).
pub fn followed<H: Host>(h: &H, id: &[u8; 32]) -> bool {
    entry(h, id).is_some_and(|e| e.subscribed)
}
/// THE ONE READ RULE (FOUNDATION §3 R7 — the node reads through `issue` alone): a KEPT COPY answers a read only while it
/// is CURRENT — IMMUTABLE (content-addressed, or never said to change: its first state stays) or SUBSCRIBED (its changes
/// notified, each replacing it: `notified`). Anything else is a GET. (Before: a copy got this wake-up or the one before
/// (`FRESH`), a page's word, a merged versioned copy — each a second answer to "what is X now", each with its own staleness:
/// live k68-erase in the b429206 chain, 12-21, fx at 240 subscriptions, the inbox read from the page's last word and C's
/// history asks unseen 3 min.) `held` is this rule for a reader outside a pump (`issue` itself uses it).
fn current(e: &Entry) -> bool {
    e.subscribed || !e.changes()
}
/// Whether a round here ever read `id` (held now or not).
pub fn known<H: Host>(h: &H, id: &[u8; 32]) -> bool {
    entry(h, id).is_some()
}
/// THE CURRENT state of `id` the door holds — what `issue` answers from it (`current`). None: its reader asks a GET.
pub fn held<H: Host>(h: &H, id: &[u8; 32]) -> Option<Vec<u8>> {
    let e = entry(h, id).filter(|e| e.s == S::Held)?;
    #[cfg(test)]
    let any = NO_FRESH_RULE.with(|f| f.get());
    #[cfg(not(test))]
    let any = false;
    (any || current(&e)).then(|| h.get_secret(&key(H, id))).flatten()
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (P3's door before): a content-addressed ask let go drops its entry — its late answer not kept.
    pub(crate) static NO_LATE_KEEP: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// Whether the door holds a copy of `id` at all, current or not (its reader then asks it again — `held`).
pub fn held_copy<H: Host>(h: &H, id: &[u8; 32]) -> bool {
    entry(h, id).is_some_and(|e| e.s == S::Held)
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
    let out = pump_inner(h, io, answered);
    spaced(h, out)
}

/// A WRITE IS SPACED (FOUNDATION; `data::update_wait`, the page's too): freenet 0.2.146 drops a routed UPDATE reaching a
/// peer within `data::UPDATE_GAP_MS` of the same sender's previous UPDATE of the same contract, and never repairs it. A
/// run's output leaves together — inside that gap — so ONE UPDATE OF A CONTRACT A RUN, and none within the gap of this
/// node's last one of it: a later step is HELD (`door/spaced`, in order) and sent AS ITS OWN DELTA by the first run
/// past the gap — never folded into a whole state: a whole state absorbs by RANK and would overwrite a step another
/// device wrote at that seq (live k95-long-tree on 68089d8, 12-06: whole-state sends of the account's shared card),
/// where a delta is refused and the fork read again. A contract with one UPDATE and none held: as it is (the rule adds
/// nothing). (Measured on 9d8cf1e, the sim, 20 seeds: a node's run sent two UPDATEs of one tail, device-joins seed 4.)
const SPACED: &[u8] = b"door/spaced";
/// The run's clock (ms; 0 — none known: the tests' scheduler, where a later run is past the gap), set by the delegate
/// at each run (`lib.rs`, `freenet_stdlib::time`).
#[cfg(not(test))]
static NOW_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
#[cfg(not(test))]
pub fn set_now_ms(ms: u64) {
    NOW_MS.store(ms, std::sync::atomic::Ordering::Relaxed);
}
/// The run's clock (ms; 0: none known).
#[cfg(not(test))]
pub fn now_ms() -> u64 {
    NOW_MS.load(std::sync::atomic::Ordering::Relaxed)
}
// (Tests run side by side: a clock each.)
#[cfg(test)]
thread_local!(static NOW_MS: std::cell::Cell<u64> = const { std::cell::Cell::new(0) });
#[cfg(test)]
pub fn set_now_ms(ms: u64) {
    NOW_MS.set(ms);
}
#[cfg(test)]
pub fn now_ms() -> u64 {
    NOW_MS.get()
}

thread_local! {
    /// When this node last sent an UPDATE of each contract (ms; or the run it went in, with no clock), this instance.
    static LAST: std::cell::RefCell<std::collections::HashMap<[u8; 32], u64>> = std::cell::RefCell::new(std::collections::HashMap::new());
    static RUN: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (52a6536's door): what the limit queued goes first, in order, its subscriptions too.
    pub(crate) static NO_DECISIONS_FIRST: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (9d8cf1e's door): every UPDATE a run makes sent as it is, however many of one contract.
    pub(crate) static NO_SPACING: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
fn spaced<H: Host>(h: &mut H, out: Vec<Io>) -> Vec<Io> {
    #[cfg(test)]
    if NO_SPACING.with(|f| f.get()) {
        return out;
    }
    let now = now_ms();
    let run = RUN.with(|r| {
        r.set(r.get() + 1);
        r.get()
    });
    let mut held: Vec<([u8; 32], Vec<u8>)> = list(h, SPACED);
    // (An UPDATE of a contract whose earlier UPDATE the run's limit holds (`metered`): never past — it waits behind it.)
    let metering: Vec<[u8; 32]> = list::<H, Queued>(h, QUEUED).into_iter().filter_map(|q| if let Q::Update(id, _) = q.op { Some(id) } else { None }).collect();
    if held.is_empty() && out.iter().filter(|x| matches!(x, Io::Update { .. })).count() < 2 && !out.iter().any(|x| matches!(x, Io::Update { id, .. } if metering.contains(id))) {
        // (The common run: one UPDATE or none, nothing held — as it is. Its time is kept as it GOES: `metered`.)
        let _ = (now, run);
        return out;
    }
    let n = held.len();
    let mut sent: std::collections::BTreeSet<[u8; 32]> = std::collections::BTreeSet::new();
    let past = |id: &[u8; 32]| !metering.contains(id) && gap_past(id, now, run);
    let mut kept = Vec::with_capacity(out.len() + 1);
    // (HELD ones first, in order: one a contract, the gap past.)
    let mut rest = Vec::new();
    for (id, delta) in held.drain(..) {
        if !sent.contains(&id) && !rest.iter().any(|(x, _): &([u8; 32], Vec<u8>)| *x == id) && past(&id) {
            sent.insert(id);
            kept.push(Io::Update { id, delta });
        } else {
            rest.push((id, delta));
        }
    }
    let mut said = Vec::new();
    for x in out {
        let Io::Update { id, delta } = x else {
            kept.push(x);
            continue;
        };
        if sent.contains(&id) || rest.iter().any(|(x, _)| *x == id) || !past(&id) {
            said.push(id[..4].iter().map(|b| format!("{b:02x}")).collect::<String>());
            rest.push((id, delta));
        } else {
            sent.insert(id);
            kept.push(Io::Update { id, delta });
        }
    }
    if rest.len() != n || !rest.is_empty() {
        put_list(h, SPACED, &rest);
    }
    if !said.is_empty() {
        identity::upkeep_trace(h, &[format!("door: a write is spaced — held to the next run past 100 ms: {}", said.join(" "))]);
    }
    kept
}
/// A RUN's WHOLE OUTPUT made of several pumps (a page's request: what it said, then the round it asked — `node::
/// page_asked`): still ONE UPDATE OF A CONTRACT — a later one of a contract already in it HELD (`door/spaced`, in order)
/// for the next run. With the run's clock each pump's `spaced` holds it already (one `now`, inside the gap); with none
/// (the tests' scheduler) each pump counted as its own run, and a page's request sent two UPDATEs of the account's channel
/// in one output — the second dropped at the receiving peer (sim own-long-run seed 9, device-joins seed 15: I-p).
pub fn run_out<H: Host>(h: &mut H, out: Vec<Io>) -> Vec<Io> {
    let mut seen: std::collections::BTreeSet<[u8; 32]> = std::collections::BTreeSet::new();
    let mut held: Vec<([u8; 32], Vec<u8>)> = Vec::new();
    let mut kept = Vec::with_capacity(out.len());
    for x in out {
        match x {
            Io::Update { id, delta } if !seen.insert(id) => held.push((id, delta)),
            x => kept.push(x),
        }
    }
    if !held.is_empty() {
        let mut l: Vec<([u8; 32], Vec<u8>)> = list(h, SPACED);
        identity::upkeep_trace(h, &[format!("door: a write is spaced — a second of one contract in this run, held to the next: {}", held.iter().map(|(id, _)| id[..4].iter().map(|b| format!("{b:02x}")).collect::<String>()).collect::<Vec<_>>().join(" "))]);
        l.extend(held);
        put_list(h, SPACED, &l);
    }
    kept
}
/// UPDATEs held by the spacing rule (`spaced`), not sent yet — what the next run sends.
pub fn spaced_held<H: Host>(h: &H) -> usize {
    list::<H, ([u8; 32], Vec<u8>)>(h, SPACED).len()
}
/// Whether this node's last UPDATE of `id` is past the network's gap (with the run's clock; with none — the tests'
/// scheduler — a later run is past it).
fn gap_past(id: &[u8; 32], now: u64, run: u64) -> bool {
    LAST.with(|l| l.borrow().get(id).is_none_or(|t| if now > 0 { craftworks_data::update_wait(Some(*t), now).is_none() } else { *t < run }))
}

/// A RUN SENDS AT MOST `MAX_OPS_PER_RUN` NETWORK OPERATIONS (v466 check, 12-08: fy's 6EqC delegate, its first wake-up
/// after the page closed, sent ONE output of ~50 GETs — the reads that had waited on the page and the copies held from
/// its word, subscribed (both gone with ONE READ PATH), the versioned copies (`versioned::asks`); freenet refused 6 GETs and a
/// SUBSCRIBE past its limit and answered them `state: None` — "not there" for what exists). freenet 0.2.146
/// (`contract/delegate_park.rs:235` `MAX_NETWORK_CONTRACT_OPS_PER_PARK = 4`; `contract.rs` ~1939 GET, ~2408 SUBSCRIBE,
/// ~2159 UPDATE's self-heal GET) admits 4 operations that reach the network per ITERATION of a delegate's round trip —
/// one `inbound_app_message`: a fresh wasm instance (`runtime.rs` `prepare_delegate_call` → `RunningInstance::new`) that
/// runs EVERY inbound message of the batch (`delegate/interface.rs:99`, e.g. 141 GET answers in one) — the rest REFUSED,
/// never queued. What counts: a GET or a SUBSCRIBE of a contract the node's store lacks, an UPDATE of one it lacks (its
/// self-heal GET); a PUT never (a local upsert). The delegate cannot see the store (a contract read before may have been
/// evicted since), so EVERY GET counts 1, its SUBSCRIBE 1 more, every UPDATE 1, a PUT 0 — and the count is the
/// INSTANCE's (a static: every message of the batch shares it). Past it, the rest is QUEUED IN ORDER (`door/queued`) and
/// goes out in the following runs — every operation sent is answered, and each answer's run (`node::got`, `put`,
/// `updated`, `subscribed`) takes the next ones, as a wake-up and a page's request do; NOTHING IS DROPPED. Priority: the
/// rounds' own reads and writes first, then the low ones (`low`: versioned copies and standing waits, the subscriptions
/// of copies held from a page's word), each in order. An UPDATE keeps the spacing rule: one of a contract a run, past the
/// gap from the last one sent (`LAST` stamped when it actually goes).
pub const MAX_OPS_PER_RUN: usize = 4;
const QUEUED: &[u8] = b"door/queued";
/// A CHAIN's READS END BEFORE FREENET ENDS THE CHAIN (12-28, full 1.0.0 nodes, a space of 120 key changes, an account's
/// first minutes on a new build): a request, and the answers to all it led to, are ONE chain of calls, which freenet
/// stops at its 100th answer (`contract.rs` `MAX_CONTRACT_REQUEST_ITERATIONS`) — what the last call asked is dropped,
/// this node never told. fx: one tree block (9faa9024) asked at a chain's end, never answered, the space's round waiting
/// on it until dropped as stuck — five minutes with nothing to write with. So past `CALLS_MAX` calls a chain's GETs and
/// UPDATEs wait in the queue, sent by the next chain's first run: a page's next request, a notification, a wake-up.
/// (An unprompted chain is held far under it by `duty::SAVED_MAX`; a page's is free.)
pub const CALLS_MAX: u32 = 90;
/// …AND A PAGE's CHAIN IS SHORT (`CHAIN_MS`), THE PAGE's TURN AFTER IT (`TURN_MS`). Freenet runs a delegate's chains one
/// after another and hands a request's answer only when its whole chain has ended. (12-28, a space of 142 key changes, a
/// newcomer's node: chains of up to 162 answers; the page heard nothing for 14 s, 16 s and 13 s in a row, its longest
/// request 42 s, and it had not joined in 180.) So a page's chain reads nothing more once it has run `CHAIN_MS`: its
/// reads wait in the queue (never its UPDATEs: `metered`). And a chain of `TURN_AFTER_MS` or more that leaves work behind — queued, or carried —
/// gives the page a turn when one of its requests waited behind it (begun within `WAITED_MS` of its end): for `TURN_MS`
/// its requests are answered and take up none of it (else each of forty waiting would run as long again). None waited:
/// the next goes on with the work at once. (`CHAIN_MS` under the 3 s the page speaks at: its next word finds the chain ended.) The page speaks every 3 s (`upkeep.js` "first reads"): the
/// request after the turn goes on with the work. Not for a page that spoke last over `LIVELY_MS` ago — a hidden tab, once
/// a minute: its chain goes on, nothing would take the work up for that long. Unprompted chains neither: `duty`'s.
pub const CHAIN_MS: u64 = 2_000;
const TURN_AFTER_MS: u64 = 1_000;
const TURN_MS: u64 = 2_000;
const WAITED_MS: u64 = 300;
const LIVELY_MS: u64 = 30_000;
/// The page's turn, `(begun, ms)`: due since a chain's end, or begun then; empty: none.
const TURN: &[u8] = b"door/turn";
/// Where this run stands in its chain.
#[derive(Clone, Copy, Default)]
struct Chain {
    /// Which call of it this is (1: its first; 0: not known, the tests' scheduler).
    call: u32,
    /// When it began, ms; 0: not known, or its page not lively — no limit by time.
    began: u64,
    /// It began within the page's turn.
    turn: bool,
}
thread_local! {
    static CHAIN: std::cell::Cell<Chain> = const { std::cell::Cell::new(Chain { call: 0, began: 0, turn: false }) };
}
/// A CALL BEGINS (`lib.rs`, an instance's first run, its clock set): `kept` — what the chain's call before left in the
/// context, `None` when this one begins a chain. What the context is to keep.
pub fn call_begins<H: Host>(h: &mut H, kept: Option<Vec<u8>>, page: bool) -> [u8; 13] {
    let c = match kept.and_then(|b| <[u8; 13]>::try_from(b).ok()) {
        Some(b) => Chain { call: u32::from_le_bytes(b[..4].try_into().expect("4")).saturating_add(1), began: u64::from_le_bytes(b[4..12].try_into().expect("8")), turn: b[12] == 1 },
        None if page && crate::first::spoke_within(h, LIVELY_MS) => Chain { call: 1, began: now_ms(), turn: turn(h) },
        None => Chain { call: 1, ..Chain::default() },
    };
    CHAIN.with(|x| x.set(c));
    let mut b = [0; 13];
    b[..4].copy_from_slice(&c.call.to_le_bytes());
    b[4..12].copy_from_slice(&c.began.to_le_bytes());
    b[12] = u8::from(c.turn);
    b
}
/// Whether a page's request beginning now is within the page's turn — begun by it when due.
fn turn<H: Host>(h: &mut H) -> bool {
    let now = now_ms();
    let Some((begun, at)) = h.get_secret(TURN).and_then(|b| bincode::deserialize::<(bool, u64)>(&b).ok()) else { return false };
    let on = now.saturating_sub(at) < if begun { TURN_MS } else { WAITED_MS };
    if !on {
        h.set_secret(TURN, &[]);
    } else if !begun {
        h.set_secret(TURN, &bincode::serialize(&(true, now)).expect("a turn encodes"));
    }
    on
}
fn chain_ran_ms(c: &Chain) -> u64 {
    now_ms().saturating_sub(c.began) + ran_ms()
}
/// Whether this run is a page's, its chain limited by time.
fn timed(c: &Chain) -> bool {
    #[cfg(test)]
    if NO_CHAIN_TIME.with(|f| f.get()) {
        return false;
    }
    c.began > 0 && crate::duty::free()
}
fn chain_ends() -> bool {
    #[cfg(test)]
    if NO_CHAIN_END.with(|f| f.get()) {
        return false;
    }
    let c = CHAIN.with(|c| c.get());
    chain_drops() || timed(&c) && (c.turn || chain_ran_ms(&c) >= CHAIN_MS)
}
/// Whether freenet may drop what this run asks (`CALLS_MAX`).
fn chain_drops() -> bool {
    #[cfg(test)]
    if NO_CHAIN_END.with(|f| f.get()) {
        return false;
    }
    CHAIN.with(|c| c.get()).call >= CALLS_MAX
}
/// Whether what was carried stays carried in this run: the page's turn.
fn turn_now() -> bool {
    let c = CHAIN.with(|c| c.get());
    timed(&c) && c.turn
}
fn chain_said() -> String {
    let c = CHAIN.with(|c| c.get());
    if turn_now() {
        "the page's turn".into()
    } else if c.call >= CALLS_MAX {
        format!("its chain's call {}: freenet drops what is asked past 100", c.call)
    } else {
        format!("its chain ends at call {}, {} ms on", c.call, chain_ran_ms(&c))
    }
}
/// THE RUN's END: a long chain of the page's that goes no further with work left behind — the page's turn is due.
fn chain_leaves<H: Host>(h: &mut H, sent: &[Io], held: bool) {
    let c = CHAIN.with(|c| c.get());
    if !timed(&c) || c.turn || chain_ran_ms(&c) < TURN_AFTER_MS {
        return;
    }
    if held && chain_ends() || sent.is_empty() && !list::<H, ([u8; 32], bool)>(h, CARRY).is_empty() {
        h.set_secret(TURN, &bincode::serialize(&(false, now_ms() + ran_ms())).expect("a turn encodes"));
    }
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
enum Q {
    Get([u8; 32], bool),
    Update([u8; 32], Vec<u8>),
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Queued {
    low: bool,
    op: Q,
}
thread_local! {
    /// This instance's operations sent (freenet's count is the iteration's: a fresh wasm instance each).
    static INSTANCE_OPS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    /// What this instance spent finding entries' work (`over_held`), in BLAKE3's blocks.
    static GROUND: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };
    /// The LOW reads of this run (`low`): versioned copies, standing waits, a page-held copy's subscription.
    static LOW: std::cell::RefCell<std::collections::BTreeSet<[u8; 32]>> = const { std::cell::RefCell::new(std::collections::BTreeSet::new()) };
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (a6d986e's door): a run's whole output sent as it is, however many operations.
    pub(crate) static NO_METER: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (`release_puts` before 12-22): every due re-read of a pending write's bag a try — waiting
    /// behind the cap too.
    pub(crate) static NO_ASKED_TRY: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (ed332c76): a signed step behind the reads, and held once the page's chain's time is up.
    pub(crate) static NO_WRITES_FIRST: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (12-23): a held-back write's read queued as any other read — behind each run's own.
    pub(crate) static NO_PUT_READ_FIRST: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// What one operation costs against freenet's limit.
pub fn ops_of(x: &Io) -> usize {
    match x {
        Io::Get { subscribe, .. } => 1 + usize::from(*subscribe),
        Io::Update { .. } => 1,
        Io::Put { .. } => 0,
    }
}
/// These reads are LOW (copies, standing waits, a held copy's subscription): after the rounds' own, in the run's limit.
pub fn low(ids: impl IntoIterator<Item = [u8; 32]>) {
    LOW.with(|l| l.borrow_mut().extend(ids));
}
/// Operations queued by the limit, not sent yet.
pub fn queued<H: Host>(h: &H) -> usize {
    list::<H, Queued>(h, QUEUED).len()
}
/// THE RUN's OUTPUT UNDER THE LIMIT (`MAX_OPS_PER_RUN`) AND, AN UNPROMPTED RUN's, UNDER THE WAKE-UP's CAP (`duty::CAP`,
/// `duty::room`: a PUT counts there too — its answer is a run freenet charges): every entry's last step (`node::*`).
/// What goes out now; the rest queued in order for the next runs — a free one (a page's request) takes it at once.
pub fn metered<H: Host>(h: &mut H, out: Vec<Io>) -> Vec<Io> {
    let out = metered_(h, out);
    let out = unpublished::leaves(h, out);
    // (Natively each entry is a call of its own, as below.)
    #[cfg(not(target_family = "wasm"))]
    unpublished::new_call();
    out
}
fn metered_<H: Host>(h: &mut H, out: Vec<Io>) -> Vec<Io> {
    // (Natively — the tests' scheduler — each entry call is its own instance: one message a run.)
    #[cfg(not(target_family = "wasm"))]
    INSTANCE_OPS.with(|s| s.set(0));
    #[cfg(not(target_family = "wasm"))]
    GROUND.with(|s| s.set(0));
    let low = LOW.with(|l| std::mem::take(&mut *l.borrow_mut()));
    WORTH.with(|m| m.borrow_mut().clear());
    #[cfg(test)]
    if NO_METER.with(|f| f.get()) {
        return out;
    }
    let queued: Vec<Queued> = list(h, QUEUED);
    let room = crate::duty::room(h);
    let ends = chain_ends();
    if queued.is_empty() && (!ends || out.iter().all(|x| ops_of(x) == 0)) && out.iter().map(ops_of).sum::<usize>() + INSTANCE_OPS.with(|s| s.get()) <= MAX_OPS_PER_RUN && out.iter().map(crate::duty::cap_of).sum::<usize>() <= room {
        // (The common run: within the limit, nothing waiting — as it is; its UPDATEs stamped.)
        let now = now_ms();
        let run = RUN.with(|r| r.get());
        for x in &out {
            if let Io::Update { id, .. } = x {
                LAST.with(|l| l.borrow_mut().insert(*id, if now > 0 { now } else { run }));
            }
        }
        INSTANCE_OPS.with(|s| s.set(s.get() + out.iter().map(ops_of).sum::<usize>()));
        crate::duty::took(h, out.iter().map(crate::duty::cap_of).sum());
        chain_leaves(h, &out, false);
        return out;
    }
    let now = now_ms();
    let run = RUN.with(|r| r.get());
    let n_queued = queued.len();
    let (mut sent, mut high, mut lows) = (Vec::new(), Vec::new(), Vec::new());
    // (A BURST's QUEUED SUBSCRIPTIONS go after this run's own reads — the decision reads a round asks now, an inbox's, an
    // asker's listing — never ahead of them: a burst of followed reads (a closed page's, 50 +sub at fx's w42 in live k68
    // r1 on 52a6536, "4 network operation(s) this run, 47 queued to the next runs") holds no read a decision waits on
    // behind it, four a run.)
    #[cfg(test)]
    let decisions_first = !NO_DECISIONS_FIRST.with(|f| f.get());
    #[cfg(not(test))]
    let decisions_first = true;
    let mut queued_subs = Vec::new();
    // A WRITE's READ FIRST: the read a decided write into a bag waits on (`hold_first`, `door/puts`) goes ahead of every
    // other read, queued or this run's — the write is made; nothing else this node asks finishes anything sooner.
    // 12-23, k68 in chain 108 on 680e8fb, fx: C's history answer made at w134, "door: write into 33293a34 held back —
    // read first (not held here)", its read pushed behind each later run's own reads ("4 network operation(s) this run,
    // 8 queued") until 00:36:34 — C held the keys 2 s past the probe's window.
    #[cfg(test)]
    let puts_first = !NO_PUT_READ_FIRST.with(|f| f.get());
    #[cfg(not(test))]
    let puts_first = true;
    let pending_puts: Vec<[u8; 32]> = if puts_first { list::<H, PendingPut>(h, PUTS).into_iter().map(|p| p.id).collect() } else { Vec::new() };
    let mut first = Vec::new();
    for q in queued {
        let x = match q.op {
            Q::Get(id, subscribe) => Io::Get { id, subscribe },
            Q::Update(id, delta) => Io::Update { id, delta },
        };
        if matches!(&x, Io::Get { id, .. } if pending_puts.contains(id)) {
            first.push(x)
        } else if q.low {
            lows.push(x)
        } else if decisions_first && matches!(x, Io::Get { subscribe: true, .. }) {
            queued_subs.push(x)
        } else {
            high.push(x)
        }
    }
    let mut fresh = 0;
    // (A PUT goes now, counted against the cap — NEVER QUEUED: its state is a piece's bytes or a sealed item, and the
    // queue a key written each run. Its PRODUCER keeps within what the cap leaves it (`duty::room`) and builds the rest
    // again from its inputs at a later wake-up — `file_io::FileWrite::more`, the history answers' limit, the burns
    // left.)
    let mut capped = 0usize;
    for x in out {
        match x {
            Io::Put { .. } => {
                capped += crate::duty::cap_of(&x);
                sent.push(x)
            }
            Io::Get { id, .. } if pending_puts.contains(&id) => {
                fresh += 1;
                first.push(x)
            }
            Io::Get { id, .. } if low.contains(&id) => {
                fresh += 1;
                lows.push(x)
            }
            x => {
                fresh += 1;
                high.push(x)
            }
        }
    }
    high.extend(queued_subs);
    first.extend(high);
    let mut high = first;
    // A SIGNED STEP GOES OUT IN THE RUN THAT SIGNED IT: ahead of every read, and past the page's chain's time (`CHAIN_MS`)
    // — held only by freenet's own limits. The identity refuses any other step of that number, so a page writing the same
    // table waits on it, unseen, and then writes on top of it what it had worked out before. (12-28, ed332c76 on 1.0.0,
    // two runs of two: a file's new key signed as its chain ended, sent at the page's next request; the page's older row
    // of that file went over it, the file's own copy lost for good.)
    #[cfg(test)]
    let writes_first = !NO_WRITES_FIRST.with(|f| f.get());
    #[cfg(not(test))]
    let writes_first = true;
    if writes_first {
        high.sort_by_key(|x| !matches!(x, Io::Update { .. }));
    }
    let drops = chain_drops();
    let mut spent = INSTANCE_OPS.with(|s| s.get());
    let mut updated: std::collections::BTreeSet<[u8; 32]> = std::collections::BTreeSet::new();
    let mut held_updates: std::collections::BTreeSet<[u8; 32]> = std::collections::BTreeSet::new();
    let mut keep: Vec<Queued> = Vec::new();
    let mut full = ends;
    #[cfg(test)]
    let spacing = !NO_SPACING.with(|f| f.get());
    #[cfg(not(test))]
    let spacing = true;
    for (is_low, x) in high.into_iter().map(|x| (false, x)).chain(lows.into_iter().map(|x| (true, x))) {
        let c = ops_of(&x);
        let k = crate::duty::cap_of(&x);
        let go = (!full || writes_first && !drops && matches!(x, Io::Update { .. }))
            && spent + c <= MAX_OPS_PER_RUN
            && capped + k <= room
            && match &x {
                // (One UPDATE of a contract a run, past the gap, never ahead of an earlier one held.)
                Io::Update { id, .. } => !spacing || !updated.contains(id) && !held_updates.contains(id) && gap_past(id, now, run),
                _ => true,
            };
        if go {
            spent += c;
            capped += k;
            if let Io::Update { id, .. } = &x {
                updated.insert(*id);
                LAST.with(|l| l.borrow_mut().insert(*id, if now > 0 { now } else { run }));
            }
            sent.push(x);
            continue;
        }
        // (IN ORDER: a read that does not fit stops the reads behind it; an UPDATE held by its spacing holds only its
        // own contract's.)
        match x {
            Io::Get { id, subscribe } => {
                full = true;
                keep.push(Queued { low: is_low, op: Q::Get(id, subscribe) });
            }
            Io::Update { id, delta } => {
                if spent + c > MAX_OPS_PER_RUN || capped + k > room {
                    full = true;
                }
                held_updates.insert(id);
                keep.push(Queued { low: is_low, op: Q::Update(id, delta) });
            }
            x @ Io::Put { .. } => sent.push(x),
        }
    }
    INSTANCE_OPS.with(|s| s.set(spent));
    crate::duty::took(h, capped);
    if keep.len() != n_queued || !keep.is_empty() {
        put_list(h, QUEUED, &keep);
    }
    // (Said only when this run's own operations wait — a trace line is a store write.)
    let waits = keep.len().saturating_sub(n_queued.min(keep.len()));
    if fresh > 0 && waits > 0 && is_loud() {
        let why = if ends { chain_said() } else if room == usize::MAX { format!("freenet answers past {MAX_OPS_PER_RUN} a run as not there") } else { format!("this wake-up's cap {} reached, or freenet's {MAX_OPS_PER_RUN} a run", crate::duty::CAP) };
        identity::upkeep_trace(h, &[format!("door: {} network operation(s) this run, {} queued to the next runs ({why})", spent, keep.len())]);
    }
    chain_leaves(h, &sent, !keep.is_empty());
    sent
}

fn pump_inner<H: Host>(h: &mut H, io: Vec<Io>, answered: &mut dyn FnMut(&mut H, [u8; 32], Option<Vec<u8>>) -> Vec<Io>) -> Vec<Io> {
    let carried: Vec<([u8; 32], bool)> = if turn_now() { Vec::new() } else { list(h, CARRY) };
    if !carried.is_empty() {
        put_list::<H, ([u8; 32], bool)>(h, CARRY, &[]);
    }
    // (VERSIONED COPIES — `versioned::asks`: the copies of the steps this call signed, and the copies wanted now — go out
    // with it.)
    // (Their reads are LOW in the run's limit — `metered`: after the rounds' own.)
    let copies = crate::versioned::asks(h);
    // (…but a DECISION's copy — an asker's listing its ask names, `versioned::want_element_decides` — is a round's input.)
    low(copies.iter().filter_map(|x| if let Io::Get { id, .. } = x { Some(*id) } else { None }).filter(|id| !crate::versioned::decides(h, id)).collect::<Vec<_>>());
    let mut io: Vec<Io> = carried.into_iter().map(|(id, subscribe)| Io::Get { id, subscribe }).chain(release_puts(h)).chain(unpublished::again(h)).chain(copies).chain(io).collect();
    let mut out = Vec::new();
    let mut bounded = false;
    for _ in 0..pumps() {
        let asked: Vec<([u8; 32], bool)> = io.iter().filter_map(|x| if let Io::Get { id, subscribe } = x { Some((*id, *subscribe)) } else { None }).collect();
        let (net, here) = issue(h, io);
        said(h, &net, &here);
        out.extend(net);
        if here.is_empty() {
            return out;
        }
        io = Vec::new();
        // A RUN's WORK BOUNDED BY ITS WRITES AND ITS TIME (`over`): past it, the rest of what the door answered from its
        // copies is carried to the next call, as past the cap — what the answers stepped so far asks goes on below.
        let mut left = Vec::new();
        for r in here {
            if !left.is_empty() || over(h) {
                left.push(r);
                continue;
            }
            if let Reply::Got { id, state } = r {
                let done = piece(state.as_deref());
                io.extend(answered(h, id, state));
                if done {
                    used(h, &id);
                }
            }
        }
        if !left.is_empty() {
            carry(h, &asked, &left);
            bounded = true;
            break;
        }
    }
    // (THE CAP, or THE BOUND: the network's requests out now; what the door answers from its copies carried to the next
    // call — each read as it was asked, followed or not.)
    let asked: Vec<([u8; 32], bool)> = io.iter().filter_map(|x| if let Io::Get { id, subscribe } = x { Some((*id, *subscribe)) } else { None }).collect();
    let (net, here) = issue(h, io);
    said(h, &net, &here);
    out.extend(net);
    let carried = carry(h, &asked, &here);
    let why = if bounded { over_said(h) } else { format!("answered from its copies {PUMPS} times in one call") };
    identity::upkeep_trace(h, &[format!("door: {why} — {} sent, {carried} carried to the next call", out.len())]);
    out
}

/// A RUN's WRITES, BOUNDED (freenet 0.2.146 KILLS a run past 5 s — its epoch backstop — and a run's time on the node is
/// nearly all its secret writes, 6–12 ms each, FOUNDATION §3 R7): a run that has written `RUN_WRITES` keys steps no
/// more rounds — what the door would answer from its copies is CARRIED (`door/carry`), answered first by the next call.
/// (Measured 12-10, the cost gate's node of 20 accounts settling: one GET answer's run took its batch together and
/// stepped every account's round — 473 keys, 2.8–5.7 s of writes.)
///
/// …AND BY ITS TIME (`RUN_MS`): a run computing that long steps no more either. (12-28, freenet 1.0.0, a newcomer's node
/// with three accounts in a space of 19: 23 runs in a row killed at 5 s with ~10,000 store reads and hardly a write — all
/// each did was lost, the next began the same work again, and nothing there moved for two minutes.)
pub const RUN_WRITES: usize = 120;
pub const RUN_MS: u64 = 1_500;
pub fn over<H: Host>(h: &H) -> bool {
    h.run_writes() >= RUN_WRITES || ran_ms() >= RUN_MS
}
/// What this run did, against its bounds: said where it stops at one.
pub fn over_said<H: Host>(h: &H) -> String {
    format!("this run wrote {} keys (bound {RUN_WRITES}) in {} ms (bound {RUN_MS})", h.run_writes(), ran_ms())
}
/// What this run took so far, ms (0: no clock known).
#[cfg(all(not(test), feature = "freenet-main-delegate"))]
pub fn ran_ms() -> u64 {
    match now_ms() {
        0 => 0,
        at => (freenet_stdlib::time::now().timestamp_millis().max(0) as u64).saturating_sub(at),
    }
}
#[cfg(all(not(test), not(feature = "freenet-main-delegate")))]
pub fn ran_ms() -> u64 {
    0
}
#[cfg(test)]
thread_local!(static RAN_MS: std::cell::Cell<u64> = const { std::cell::Cell::new(0) });
/// (A test's run: as long as it says.)
#[cfg(test)]
pub fn set_ran_ms(ms: u64) {
    RAN_MS.set(ms);
}
#[cfg(test)]
pub fn ran_ms() -> u64 {
    RAN_MS.get()
}
/// Answers the door has (`here`, from its copies) carried to the next call, each read as it was asked (`asked`: followed
/// or not; not named there — as an unfollowed read). How many are carried now.
pub fn carry<H: Host>(h: &mut H, asked: &[([u8; 32], bool)], here: &[Reply]) -> usize {
    let mut carry: Vec<([u8; 32], bool)> = list(h, CARRY);
    let n = carry.len();
    for r in here {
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
    carry.len()
}
/// WORK CARRIED, AND NOTHING OUT TO COME BACK FOR IT (12-28, full 1.0.0 nodes, every page closed): what a run carries
/// is taken by "the next call" — an answer, a notification, a page's request, a wake-up. A run that sent nothing gets no
/// answer; with no page open and the wake-ups skipped by freenet (665 s on end) no call came. Two members' nodes stopped
/// there at every ask of a newcomer, 130 s apart, each ask beginning the space's round again from its first read — more
/// than `PUMPS` levels deep, so never ended: the newcomer had no key after ten minutes. So such a run asks for ONE
/// contract it holds already (one it follows where it can: its node hosts it, the answer is there at once) — a plain GET
/// whose answer is taken as the next call, never as a read (`came_again`). One out at a time, counted against the cap
/// like any (`duty`), an unprompted run's only (`node::unprompted`: a page's request waits for its chain to end).
const AGAIN: &[u8] = b"door/again";
/// One asked this long ago is taken as lost: another may be sent.
const AGAIN_LOST_MS: u64 = 60_000;
pub fn again<H: Host>(h: &mut H) -> Option<Io> {
    #[cfg(test)]
    if NO_AGAIN.with(|f| f.get()) {
        return None;
    }
    let carried: Vec<([u8; 32], bool)> = list(h, CARRY);
    // (…an entry's work not all found, `over_held`, is work carried too.)
    let bags: Vec<([u8; 32], bool)> = if list::<H, Tried>(h, WORK).is_empty() { Vec::new() } else { list::<H, PendingPut>(h, PUTS).into_iter().filter(|p| entry(h, &p.id).is_some_and(|e| e.s == S::Held)).map(|p| (p.id, false)).collect() };
    let carried: Vec<([u8; 32], bool)> = carried.into_iter().chain(bags).collect();
    if carried.is_empty() || chain_ends() || crate::duty::room(h) == 0 || INSTANCE_OPS.with(|s| s.get()) >= MAX_OPS_PER_RUN {
        return None;
    }
    let now = now_ms();
    if again_out(h).is_some_and(|(_, at)| now > 0 && at <= now && now - at < AGAIN_LOST_MS) {
        return None;
    }
    let inbox = identity::upkeep_inbox(h);
    let id = carried.iter().map(|(id, _)| *id).chain(inbox).find(|id| followed(h, id) && held(h, id).is_some()).unwrap_or(carried[0].0);
    h.set_secret(AGAIN, &bincode::serialize(&(id, now)).expect("an id encodes"));
    INSTANCE_OPS.with(|s| s.set(s.get() + 1));
    crate::duty::took(h, 1);
    Some(Io::Get { id, subscribe: false })
}
fn again_out<H: Host>(h: &H) -> Option<([u8; 32], u64)> {
    h.get_secret(AGAIN).and_then(|b| bincode::deserialize(&b).ok())
}
/// Whether this answer is that call (`again`): nothing of it kept, whatever it says — the copy held stays. One a round
/// has asked the network for since is that round's read, as any.
pub fn came_again<H: Host>(h: &mut H, id: &[u8; 32]) -> bool {
    if again_out(h).is_none_or(|(x, _)| x != *id) {
        return false;
    }
    h.set_secret(AGAIN, &[]);
    !waits(h, id)
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (100f53fc): a page's chain goes on however long it has run, and gives no turn.
    pub(crate) static NO_CHAIN_TIME: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// (…and a chain of any length, `CALLS_MAX` too.)
    pub(crate) static NO_CHAIN_END: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (4f467def): an entry's work found whole in one run, however long it takes.
    pub(crate) static NO_WORK_PARTS: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (5fab99a7): work carried with nothing out waits for a call that may never come.
    pub(crate) static NO_AGAIN: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// A test's `PUMPS`: a small world's rounds past the cap.
    pub(crate) static FEW_PUMPS: std::cell::Cell<usize> = const { std::cell::Cell::new(PUMPS) };
}
/// The reads carried now.
#[cfg(test)]
pub(crate) fn carried_now<H: Host>(h: &H) -> usize {
    list::<H, ([u8; 32], bool)>(h, CARRY).len()
}
fn pumps() -> usize {
    #[cfg(test)]
    return FEW_PUMPS.with(|f| f.get());
    #[cfg(not(test))]
    PUMPS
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
    /// Its read ASKED of the network (sent, not behind the cap): only such a read, unanswered, is a try.
    asked: bool,
}
fn bag_id<H: Host>(h: &H, params: &[u8]) -> Option<[u8; 32]> {
    crate::rekey_round::Held::of(h).map(|c| crate::upkeep::id_of(&c.bag, params))
}
/// The bag at `params`: its id, and the copy last read here if one is held — followed or not (past `SUBS_MAX` a bag is
/// read, never followed: `held` would never answer).
pub fn bag_copy<H: Host>(h: &H, params: &[u8]) -> Option<([u8; 32], Option<Vec<u8>>)> {
    let id = bag_id(h, params)?;
    Some((id, entry(h, &id).filter(|e| e.s == S::Held).and_then(|_| h.get_secret(&key(H, &id)))))
}
/// A write into the bag held here, which may be FULL (`account::bags::over`): the work it takes to be kept there is found
/// in PARTS — a run's share (`GRIND_MAX`, `RUN_MS`), how far each entry's came kept (`door/work`) and gone on from by the
/// next run. `None`: not all found yet, the write waits (`door/puts`). (28 Dec 2026, a node just moved: two answers of
/// 10 KB into full inboxes took 5.8 s in one run; freenet kills a run at 5 s with all it did, and the next one began at
/// the first nonce again — every request of its page cut off, 14 minutes and going on.)
const WORK: &[u8] = b"door/work";
/// (The entry, by its bag and payload; the work wanted; the first nonce not tried yet, or the one found.)
type Tried = ([u8; 32], u32, u64);
/// What a run tries at most, in BLAKE3's blocks (`bags::Tries::cost`): about a quarter of a second in Node, three times
/// that in freenet's engine.
pub(crate) const GRIND_MAX: u64 = 1_000_000;
fn over_held<H: Host>(h: &mut H, id: &[u8; 32], params: &[u8], state: &[u8]) -> Option<Vec<u8>> {
    use craftworks_account::bags;
    let Some(held) = h.get_secret(&key(H, id)) else { return Some(state.to_vec()) };
    #[cfg(test)]
    let whole = NO_WORK_PARTS.with(|f| f.get());
    #[cfg(not(test))]
    let whole = false;
    let before: Vec<Tried> = list(h, WORK);
    let (mut tried, mut mine) = (before.clone(), Vec::new());
    let out = bags::over_by(params, &held, state, &mut |payload, want| {
        let k = *blake3::Hasher::new().update(params).update(payload).finalize().as_bytes();
        // (Every nonce before it had less than was wanted then: so less than is wanted now, unless that fell.)
        let mut n = tried.iter().find(|t| t.0 == k && t.1 <= want).map_or(0, |t| t.2);
        tried.retain(|t| t.0 != k);
        mine.push(k);
        let mut t = bags::Tries::new(params, payload);
        let cost = t.cost();
        let found = loop {
            if !whole && (GROUND.with(|g| g.get()) >= GRIND_MAX || n % 256 == 0 && ran_ms() >= RUN_MS) {
                break false;
            }
            GROUND.with(|g| g.set(g.get() + cost));
            if t.work(n) >= want {
                break true;
            }
            n += 1;
        };
        tried.push((k, want, n));
        found.then(|| bags::entry(n, payload))
    });
    if out.is_some() {
        tried.retain(|t| !mine.contains(&t.0));
    }
    if tried != before {
        put_list(h, WORK, &tried);
    }
    out
}
/// The write as it may go now: the PUT (the bag held), the bag's READ (not held: the write kept pending), or nothing
/// (pending already, its read out or not due).
fn hold_first<H: Host>(h: &mut H, params: Vec<u8>, state: Vec<u8>) -> Option<Io> {
    let Some(id) = bag_id(h, &params) else { return Some(Io::Put { code: crate::upkeep::Code::Bag, params, state }) };
    if entry(h, &id).is_some_and(|e| e.s == S::Held) {
        if let Some(state) = over_held(h, &id, &params, &state) {
            return Some(Io::Put { code: crate::upkeep::Code::Bag, params, state });
        }
        // (Its work not all found in this run: pending, gone on with by the next — `release_puts`.)
        let mut p: Vec<PendingPut> = list(h, PUTS);
        if !p.iter().any(|x| x.id == id && x.state == state) {
            p.push(PendingPut { id, params, state, tries: 0, next: identity::upkeep_wakeups(h), asked: false });
            put_list(h, PUTS, &p);
        }
        return None;
    }
    let mut p: Vec<PendingPut> = list(h, PUTS);
    if !p.iter().any(|x| x.id == id && x.state == state) {
        p.push(PendingPut { id, params, state, tries: 0, next: identity::upkeep_wakeups(h), asked: false });
        put_list(h, PUTS, &p);
        identity::upkeep_trace(h, &[format!("door: write into {} held back — read first (not held here)", id[..4].iter().map(|b| format!("{b:02x}")).collect::<String>())]);
    }
    Some(Io::Get { id, subscribe: true })
}
/// The bags writes are held back for (each waits on its read), as the cost gate counts them.
#[cfg(test)]
pub fn held_back_bags<H: Host>(h: &H) -> Vec<[u8; 32]> {
    list::<H, PendingPut>(h, PUTS).into_iter().map(|p| p.id).collect()
}
/// The PENDING writes, each call: a bag now held — its write sent; not held and its read due — read again (backoff);
/// past `PUT_TRIES` — let go, said. A TRY is a read ASKED and left unanswered — the stuck rule's (`upkeep::stuck`): a read
/// still behind the wake-up's cap (WANTED, queued) was never asked, and waiting there is never a try.
fn release_puts<H: Host>(h: &mut H) -> Vec<Io> {
    let p: Vec<PendingPut> = list(h, PUTS);
    if p.is_empty() {
        return Vec::new();
    }
    let w = identity::upkeep_wakeups(h);
    let (mut out, mut keep) = (Vec::new(), Vec::new());
    let mut room = crate::duty::room(h);
    let wanted: Vec<([u8; 32], bool)> = list(h, WANTED);
    let queued: Vec<Queued> = list(h, QUEUED);
    #[cfg(test)]
    let every_due = NO_ASKED_TRY.with(|f| f.get());
    #[cfg(not(test))]
    let every_due = false;
    for mut x in p {
        let e = entry(h, &x.id);
        let behind = wanted.iter().any(|(id, _)| *id == x.id) || queued.iter().any(|q| matches!(&q.op, Q::Get(id, _) if *id == x.id));
        if e.is_some_and(|e| e.s == S::Held) && room > 0 {
            match over_held(h, &x.id, &x.params, &x.state) {
                Some(state) => {
                    room -= 1;
                    out.push(Io::Put { code: crate::upkeep::Code::Bag, params: x.params, state });
                }
                None => keep.push(x),
            }
        } else if e.is_some_and(|e| e.s == S::Held) {
            // (Past what the wake-up's cap leaves: kept pending — its sealed item, never a piece — for a later period.)
            keep.push(x);
        } else if e.is_some_and(|e| matches!(e.s, S::Asked(_))) && !behind {
            // (Out on the network: a try when it comes back without the bag.)
            x.asked = true;
            keep.push(x);
        } else if not_there_yet(h, &x.id) && !no_gone_backoff() {
            // (Read and NOT THERE, its backoff not due — `got`: kept, asked again once it is.)
            keep.push(x);
        } else if !every_due && (behind || !x.asked) {
            // (BEHIND THE CAP — never asked yet: not a try. Asked again when it is not already waiting.)
            if !behind {
                out.push(Io::Get { id: x.id, subscribe: true });
            }
            keep.push(x);
        } else if w < x.next {
            keep.push(x);
        } else if x.tries + 1 >= PUT_TRIES {
            identity::upkeep_trace(h, &[format!("door: write into {} let go — the bag never read here ({} reads)", x.id[..4].iter().map(|b| format!("{b:02x}")).collect::<String>(), x.tries + 1)]);
        } else {
            x.tries += 1;
            x.next = w + (1u64 << x.tries.min(3));
            x.asked = false;
            out.push(Io::Get { id: x.id, subscribe: true });
            keep.push(x);
        }
    }
    put_list(h, PUTS, &keep);
    if keep.is_empty() && !list::<H, Tried>(h, WORK).is_empty() {
        put_list::<H, Tried>(h, WORK, &[]);
    }
    out
}
/// What this run spent finding entries' work (a test's).
#[cfg(test)]
pub(crate) fn ground_now() -> u64 {
    GROUND.with(|g| g.get())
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
    // (An UNPROMPTED run's share of this wake-up's cap, `duty::CAP` — what this call sends counted against it.)
    let mut room = crate::duty::room(h);
    let mut subs: Vec<[u8; 32]> = list(h, SUBS);
    let mut subs_full: Vec<[u8; 32]> = Vec::new();
    let mut reserve: Option<usize> = None;
    let mut rereads = 0usize;
    #[cfg(feature = "spend")]
    let mut reread_ids: Vec<String> = Vec::new();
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
            room = room.saturating_sub(crate::duty::cap_of(&x));
            out.push(x);
            continue;
        };
        // (A SUBSCRIPTION SENT — listed among this delegate's, `SUBS`, not refused — is the contract FOLLOWED from its
        // GET's answer on: freenet answers the GET and the subscribe apart, the GET first. Live k68 on a96c5da, 12-22,
        // fx: each of C's key log, card and feeds asked `+sub`, answered, and asked `+sub` again in the answer's own run
        // — its copy not current till the subscribe's reply — two operations twice for every read C's admission took.)
        let e = entry(h, &id).map(|e| if sub_sent() && !e.subscribed && subs.contains(&id) { Entry { subscribed: true, ..e } } else { e });
        // (CONTENT-ADDRESSED — its round SAID so, `content_addressed` — is never subscribed, whatever it asked. A contract
        // that can change is FOLLOWED once any ask subscribes it — an entry its first, unsubscribed ask made (a member
        // not followed yet: a fresh account before its mandate's first tick) is never kept as content-addressed: k95-long-
        // tree on 81eec94, fx's node held the account's key log and card from 16:48:26 for good — `+sub` asks answered
        // from that copy, never let go by what the page did — and never learned fy's device, credentialed at 16:48:49.)
        let subscribe = subscribe && e.is_none_or(|e| if held_for_good() { e.follows } else { !e.fixed });
        let worth = if WORTH.with(|m| m.borrow().contains(&id)) { Worth::Low as u8 } else { e.map_or(0, |e| e.worth) };
        match e.map(|e| e.s) {
            // HELD: answered here while it is CURRENT (`current`: immutable, or subscribed) — anything else a GET.
            // (An ask to FOLLOW is never answered from an unsubscribed copy: a contract first read unsubscribed is one
            // that can change once its round asks it so — k95-long-tree on 81eec94.)
            Some(S::Held) if e.is_some_and(|e| e.subscribed || !subscribe && current(&e)) || held_for_good() && !subscribe => {
                #[cfg(feature = "spend")]
                census_asked(&id);
                here.push(Reply::Got { id, state: h.get_secret(&key(H, &id)) });
                continue;
            }
            // ASKED: its answer is on its way (every round sees it) — ONLY WHILE IT IS LISTED among the asks out: the entry
            // and its list are two keys, and a run freenet KILLS MID-FLUSH keeps one without the other (its 5 s backstop).
            // Live k90 on 09084ec, 12-10: a block named in no list, every round's ask of it swallowed here, the round
            // stalled. An entry its list lost is asked again now, as a first ask is.
            Some(S::Asked(_)) if asked.contains(&id) || waits_unlisted() => continue,
            // NOT THERE (content-addressed), not due again yet: answered here.
            // (…and a contract that can change, not there: the same backoff, subscribed or not — `got`.)
            Some(S::Gone { .. }) if (!subscribe || e.is_some_and(|e| e.changes())) && not_there_yet(h, &id) => {
                here.push(Reply::Got { id, state: None });
                continue;
            }
            _ => {}
        }
        let cost = 1 + u32::from(subscribe && !e.is_some_and(|e| e.subscribed));
        // (Past freenet's operations a minute (`BUDGET`), or an unprompted run's past this wake-up's CAP: WANTED, asked
        // by a later wake-up — kept once, never queued: a read queued past `LOST` wake-ups is asked again, and a second
        // copy queued behind the first, the queue growing every wake-up — the cost gate's fresh node, 747 queued.)
        if used + cost > BUDGET || cost as usize > room {
            if !wanted.iter().any(|(x, _)| *x == id) {
                wanted.push((id, subscribe));
            }
            // (…its WORTH kept with it: asked again from `woke`, out of the round that marked it low (`low`), a low one
            // must not take a decision input's subscription.)
            if worth != e.map_or(0, |e| e.worth) {
                put_entry(h, &id, Some(match e {
                    Some(e) => Entry { worth, ..e },
                    None => Entry { s: S::New, follows: false, subscribed: false, misses: 0, fixed: false, mutable: false, worth },
                }));
            }
            continue;
        }
        used += cost;
        room = room.saturating_sub(cost as usize);
        // (THE DELEGATE's SUBSCRIPTIONS kept within `SUBS_MAX`: past it, read — not followed — and read again when
        // asked, never held as content-addressed.)
        let sub_now = subscribe && !e.is_some_and(|e| e.subscribed) && (inbox_slot(h, &mut subs, &id) || sub_room(&mut subs, &id, worth, &mut || *reserve.get_or_insert_with(|| reserved(h))));
        let over = subscribe && !e.is_some_and(|e| e.subscribed) && !sub_now;
        if over {
            subs_full.push(id);
        }
        put_entry(h, &id, Some(Entry { s: S::Asked(w), follows: subscribe || e.is_some_and(|e| e.follows), subscribed: e.is_some_and(|e| e.subscribed), misses: e.map_or(0, |e| e.misses), fixed: e.is_some_and(|e| e.fixed), mutable: e.is_some_and(|e| e.mutable) || over, worth }));
        if !asked.contains(&id) {
            asked.push(id);
        }
        // (A RE-READ of a contract that can change, held UNFOLLOWED — past the subscriptions, freshness is by reading:
        // counted, said once a run.)
        if e.is_some_and(|e| e.s == S::Held && e.mutable && !e.subscribed) {
            rereads += 1;
            #[cfg(feature = "spend")]
            reread_ids.push(format!("{}{}", identity::hex(&id[..4]), if e.is_some_and(|e| e.worth > 0) { "/low" } else { "" }));
        }
        #[cfg(feature = "spend")]
        census_asked(&id);
        out.push(Io::Get { id, subscribe: sub_now });
    }
    put_list(h, SUBS, &subs);
    if !subs_full.is_empty() && is_loud() {
        put_list(h, SUBS, &subs);
        let [d, o] = subscriptions_by_worth(h);
        identity::upkeep_trace(h, &[format!("door: {} read(s) not followed — this delegate holds {} subscriptions ({d} decision input(s), {o} low; {} reserved for decisions), freenet's limit {SUBS_LIMIT} (kept at {SUBS_MAX})", subs_full.len(), subs.len(), reserved(h))]);
    }
    if rereads > 0 && is_loud() {
        identity::upkeep_trace(h, &[format!("door: {rereads} re-read(s) of copies held unfollowed (subscriptions {})", list::<H, [u8; 32]>(h, SUBS).len())]);
        // (Spend builds: WHICH — per copy, so the at-cap cost scales.)
        #[cfg(feature = "spend")]
        for chunk in reread_ids.chunks(24) {
            identity::upkeep_trace(h, &[format!("door: re-read: {}", chunk.join(" "))]);
        }
    }
    #[cfg(feature = "spend")]
    census_flush(h);
    put_list(h, WANTED, &wanted);
    put_list(h, ASKED, &asked);
    (out, here)
}

/// A GET ANSWERED (`state`: none — not there): held, or remembered not there (content-addressed only). `false`: not
/// the door's ask (taken as it is).
pub fn got<H: Host>(h: &mut H, id: &[u8; 32], state: Option<&[u8]>) -> bool {
    let Some(e) = entry(h, id) else { return false };
    // (ONE READ PATH: the network's answer stored AS IT IS.)
    let w = identity::upkeep_wakeups(h);
    // (AN ANSWER WRITES ONLY ITSELF — its copy and its entry, FOUNDATION §3 R7: the asks list and the held blocks are
    // kept when the answers are TAKEN (`take_answered`), once a batch — 11-03, a GET answer's run wrote ~10 keys, 85–225 ms,
    // and 8–31 of them a minute spent the duty budget 2–7 times over.)
    match state {
        Some(st) => {
            // (LATE, its ask let go (`woke`): an immutable one kept, and noted — by nobody else, `take_answered` names those
            // asked; a file's piece is not kept, but told as it came.)
            let late = !e.changes() && !listed(h, ASKED, id);
            if late && piece(Some(st)) {
                put_entry(h, id, None);
                return false;
            }
            h.set_secret(&key(H, id), st);
            put_entry(h, id, Some(Entry { s: S::Held, misses: 0, ..e }));
            if late {
                hold_blocks(h, vec![(*id, st.len() as u32)]);
            }
            let mut gone: Vec<[u8; 32]> = list(h, GONE);
            if gone.contains(id) {
                gone.retain(|x| x != id);
                put_list(h, GONE, &gone);
            }
        }
        None if e.changes() => {
            // (A contract not there: nothing held — DECIDED ABSENT by its round, asked again only when its listing
            // moved, §2 R5 — and THE NOT-THERE BACKOFF kept for every read of it (`again_after`): 12-22, live k68 on
            // dcb1c1f, fx: a bag a write was held back for, NOT FOUND, read `+sub` 5 times in one period — every
            // arrival's run asked it again, 10 of the period's 10 operations.)
            h.set_secret(&key(H, id), &[]);
            put_entry(h, id, if no_gone_backoff() { None } else { Some(Entry { s: S::Gone { at: w }, misses: e.misses + 1, ..e }) });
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

/// Reads kept for a later wake-up: WANTED (past a wake-up's operations).
pub fn wanted_count<H: Host>(h: &H) -> usize {
    list::<H, ([u8; 32], bool)>(h, WANTED).len()
}

/// Whether an ask of this contract is out.
pub fn waits<H: Host>(h: &H, id: &[u8; 32]) -> bool {
    matches!(entry(h, id).map(|e| e.s), Some(S::Asked(_)))
}
/// Whether it is to be SUBSCRIBED now that its read is answered (`first`): followed, its place taken (`issue`), its
/// subscription not answered yet.
pub fn to_subscribe<H: Host>(h: &H, id: &[u8; 32]) -> bool {
    entry(h, id).is_some_and(|e| e.follows && !e.subscribed) && listed(h, SUBS, id)
}
/// AN ASK STILL OUT (sent, not answered): the rounds are driven when none is — the answers taken together.
pub fn outstanding<H: Host>(h: &H) -> bool {
    list::<H, [u8; 32]>(h, ASKED).iter().any(|id| matches!(entry(h, id).map(|e| e.s), Some(S::Asked(_))))
}
/// These immutable copies noted as held, the newest last; the oldest let go past `BLOCKS` or `BLOCKS_BYTES`.
fn hold_blocks<H: Host>(h: &mut H, held: Vec<([u8; 32], u32)>) {
    if held.is_empty() {
        return;
    }
    let mut blocks: Vec<([u8; 32], u32)> = list(h, HELD_BLOCKS);
    blocks.retain(|(b, _)| !held.iter().any(|(id, _)| id == b));
    blocks.extend(held);
    let mut bytes: usize = blocks.iter().map(|(_, n)| *n as usize).sum();
    let mut old = 0;
    while blocks.len() - old > BLOCKS || (bytes > BLOCKS_BYTES && blocks.len() - old > 1) {
        let (id, n) = blocks[old];
        bytes -= n as usize;
        old += 1;
        h.set_secret(&key(H, &id), &[]);
        put_entry(h, &id, None);
    }
    blocks.drain(..old);
    put_list(h, HELD_BLOCKS, &blocks);
}
/// A FILE's PIECE (`LIVE ‖ burn hash ‖ piece`, no tree block's first byte), not a small file's or a small index's.
const PIECE_SMALL: usize = 4096;
pub fn piece(state: Option<&[u8]>) -> bool {
    #[cfg(test)]
    if PIECES_HELD.with(|f| f.get()) {
        return false;
    }
    state.is_some_and(|s| s.len() > PIECE_SMALL && s[0] == 2)
}
/// A PIECE ANSWERED TO THE ROUNDS IS LET GO: whoever read it has it (`file_io::FileRead` keeps those of the part it is at),
/// and nobody reads it twice. (Before, `BLOCKS` of them were held like a tree's blocks, 262 KB each: 29 Dec, a space's
/// 11 MB film re-keyed after a removal filled the 64 MiB freenet gives a delegate, its writes were refused and each run
/// with one trapped — the node answered its pages nothing more.)
pub fn used<H: Host>(h: &mut H, id: &[u8; 32]) {
    if entry(h, id).is_some_and(|e| e.s == S::Held && !e.changes()) {
        h.set_secret(&key(H, id), &[]);
        put_entry(h, id, None);
        let mut blocks: Vec<([u8; 32], u32)> = list(h, HELD_BLOCKS);
        let n = blocks.len();
        blocks.retain(|(b, _)| b != id);
        if blocks.len() != n {
            put_list(h, HELD_BLOCKS, &blocks);
        }
    }
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (d7a5e5fa's door): a file's pieces held as a tree's blocks are.
    pub(crate) static PIECES_HELD: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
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
    let mut held: Vec<([u8; 32], u32)> = Vec::new();
    for id in asked {
        match entry(h, &id) {
            Some(Entry { s: S::Asked(_), .. }) => keep.push(id),
            Some(e @ Entry { s: S::Held, .. }) => {
                let state = h.get_secret(&key(H, &id));
                if !e.changes() {
                    held.push((id, state.as_ref().map_or(0, |s| s.len()) as u32));
                }
                out.push(Reply::Got { id, state });
            }
            _ => out.push(Reply::Got { id, state: None }),
        }
    }
    hold_blocks(h, held);
    put_list(h, ASKED, &keep);
    out
}

/// A contract WRITTEN here (a PUT answered — its id known only then; an UPDATE is let go as it is sent): the door's
/// copy is the old one — read again on the next ask.
pub fn written<H: Host>(h: &mut H, id: &[u8; 32]) {
    if listed(h, ASKED, id) {
        return;
    }
    if let Some(e) = entry(h, id).filter(|e| e.s == S::Held) {
        put_entry(h, id, Some(Entry { s: S::New, ..e }));
        h.set_secret(&key(H, id), &[]);
    }
    // (WRITTEN HERE, a contract read NOT THERE is there now: its backoff ends — a fresh account's channel, read not
    // there and PUT by its first round, read back at once.)
    if let Some(e) = entry(h, id).filter(|e| matches!(e.s, S::Gone { .. }) && e.changes()) {
        put_entry(h, id, Some(Entry { s: S::New, misses: 0, ..e }));
    }
}

/// A SUBSCRIPTION's answer: taken (a held copy is now current), or refused (asked again with the next read of it — its
/// place among `SUBS_MAX` given back).
/// What it let out (a write this node made, followed: `made_answered`).
pub fn subscribed<H: Host>(h: &mut H, id: &[u8; 32], ok: bool) -> Vec<Io> {
    // (Asked again after the node's start — `refollow` — and still there: nothing to write.)
    if let Some(e) = entry(h, id).filter(|e| e.subscribed != ok) {
        put_entry(h, id, Some(Entry { subscribed: ok, ..e }));
    }
    if !ok {
        let mut subs: Vec<[u8; 32]> = list(h, SUBS);
        let n = subs.len();
        subs.retain(|x| x != id);
        if subs.len() != n {
            put_list(h, SUBS, &subs);
        }
    }
    made_answered(h, id, ok)
}

/// THE DELEGATE's SUBSCRIPTIONS (freenet 0.2.146 `wasm_runtime/delegate_subscriptions.rs:178`
/// `MAX_CONTRACT_SUBSCRIPTIONS_PER_DELEGATE = 256`, durable per delegate key): past it freenet EVICTS the coldest one to
/// admit a new one and never tells the delegate (v466 check, fy 16:34:21: "Delegate at its contract-subscription cap;
/// evicted its coldest subscription") — a copy this door holds as current, then never notified again. freenet 0.2.146
/// cannot unsubscribe (`UnsubscribeContractRequest` fails the run, #5600), so a subscription once taken is held for good:
/// the door keeps the list of the ones it took (`door/subs`) and takes a new one only while it holds fewer than
/// `SUBS_MAX` — past it, a contract that can change is READ, not followed (re-read on each ask, as a dormant member's).
/// A refused subscription gives its place back (`subscribed`).
#[cfg(not(feature = "spend-cap"))]
pub const SUBS_LIMIT: usize = 256;
#[cfg(not(feature = "spend-cap"))]
pub const SUBS_MAX: usize = 240;
// (MEASURING ONLY — the `spend-cap` build reaches the cap with the release probes' few accounts: 12-21, spend +
// census on fx/fy, fx held 4 subscriptions after 5 probes and fz 13, a cap of 40 never reached. The at-cap regime,
// its re-reads and their charge, measured per copy; never published live.)
#[cfg(feature = "spend-cap")]
pub const SUBS_LIMIT: usize = 24;
#[cfg(feature = "spend-cap")]
pub const SUBS_MAX: usize = 8;
const SUBS: &[u8] = b"door/subs";
/// WHAT A SUBSCRIPTION IS WORTH — the order `SUBS_MAX`'s slots go in (12-09, live k90 r1 on 5d54195: fx at the cap, C's
/// node's re-read of A's key operations "not followed" while its slots held whatever came first). Since none is ever
/// given back, the slots the DECISION INPUTS will need are RESERVED for them from the start — `RESERVE_A_SPACE` for each
/// space a mandate here names (its writers bag, its writers' catalogs, key operations and acts, its members' cards) and
/// `RESERVE_A_MEMBER` for each member here (its account's channel, key log, card and devices), with the inbox — measured on fx 12-09 (39 spaces, 14 members: 41 key-operation feeds, 20 public
/// acts, 34 bags, 14 channels among the 240 the cap held, the key operations of 18 of its spaces not followed at all).
/// What DRIVES DECISIONS — each held space's key operations, acts, writers bag and catalogs (what lists the feeds), its
/// members' key logs, cards and devices contracts, the account's channel, directory and devices (`reads::go`), the inbox
/// — takes a slot up to `SUBS_MAX`; the LOW — rows (`files`), history tails (`keys-history`), the departed tables, every
/// other table — only while fewer than `SUBS_MAX` less the reserve are held. (Versioned copies are never subscribed.) A
/// decision input past `SUBS_MAX` is read, not followed: never answered from a copy nothing notifies — read again each
/// time its round runs (`mutable`) — and, where what the node holds is evidence of a step it lacks, read by that evidence
/// as a standing wait (`versioned::next`; `keys_round`'s "placed but not in now"). Not on every pass with no evidence:
/// measured 12-09 (cost gate at 20 accounts, past the cap) — a space round run each pass for its unfollowed inputs never
/// lets an idle node rest.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Worth {
    Decides,
    Low,
}
pub const RESERVE_A_SPACE: usize = 6;
pub const RESERVE_A_MEMBER: usize = 4;
/// The slots reserved for decision inputs: by the mandates held here (above), at most `SUBS_MAX`.
pub fn reserved<H: Host>(h: &H) -> usize {
    let ms = identity::upkeep_members(h);
    let spaces: usize = ms.iter().filter_map(|m| identity::upkeep_mandate(h, m)).map(|(_, s)| s.len()).sum();
    (1 + RESERVE_A_MEMBER * ms.len() + RESERVE_A_SPACE * spaces).min(SUBS_MAX)
}
thread_local! {
    /// The reads of this run declared LOW (`worth`).
    static WORTH: std::cell::RefCell<std::collections::BTreeSet<[u8; 32]>> = const { std::cell::RefCell::new(std::collections::BTreeSet::new()) };
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (5d54195's door): every subscription first come, first served, whatever it is worth.
    pub(crate) static NO_WORTH: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// THESE READS ARE WORTH `w` (said by the round that asks them, before it asks — as `content_addressed`): kept on their
/// entries when asked, so an ask carried to a later run keeps it.
pub fn worth(ids: impl IntoIterator<Item = [u8; 32]>, w: Worth) {
    if w != Worth::Decides {
        WORTH.with(|m| m.borrow_mut().extend(ids));
    }
}
/// THE NODE's INBOX TAKES A SUBSCRIPTION WHATEVER THE OTHERS HOLD — above `SUBS_MAX`, within freenet's `SUBS_LIMIT`: it
/// is where other nodes ASK this one (a history ask a newcomer waits on), read once a wake-up from the copy its
/// notifications keep (`node::wakeup`) — unfollowed, that copy is the page's last word and an ask in it is never seen
/// (live k68-erase in the b429206 chain, 12-21, fx at 240 subscriptions: "83 kept unfollowed" at A's page's close, the
/// inbox among them; C's asks put 13:12:36 on, opened only 13:15:31, answered after the probe's window).
fn inbox_slot<H: Host>(h: &H, subs: &mut Vec<[u8; 32]>, id: &[u8; 32]) -> bool {
    #[cfg(test)]
    if NO_INBOX_SLOT.with(|f| f.get()) {
        return false;
    }
    if identity::upkeep_inbox(h) != Some(*id) || subs.len() >= SUBS_LIMIT {
        return false;
    }
    if !subs.contains(id) {
        subs.push(*id);
    }
    true
}
/// WHAT THIS NODE KEEPS BY FOLLOWING IT (`kept`): freenet never lets go what a delegate follows. ONE OF THE APP's TWO SITES
/// (`site`) takes a place whatever the others hold, within freenet's `SUBS_LIMIT`: let go by every node, the app opens
/// nowhere. A catalog takes one a LOW read could have. No copy of either is held here; a place is given back when the
/// subscription is refused (`subscribed`).
pub fn keep_slot<H: Host>(h: &mut H, id: &[u8; 32], site: bool) -> bool {
    let mut subs: Vec<[u8; 32]> = list(h, SUBS);
    if subs.contains(id) {
        return true;
    }
    if site && subs.len() < SUBS_LIMIT {
        subs.push(*id);
    } else if site || !sub_room(&mut subs, id, Worth::Low as u8, &mut || reserved(h)) {
        return false;
    }
    put_list(h, SUBS, &subs);
    true
}
fn sub_room(subs: &mut Vec<[u8; 32]>, id: &[u8; 32], worth: u8, reserve: &mut dyn FnMut() -> usize) -> bool {
    if subs.contains(id) {
        return true;
    }
    // (The reserve counted only where it can matter: a low one below `SUBS_MAX`.)
    let r = if worth > 0 && subs.len() < SUBS_MAX { reserve() } else { 0 };
    if !sub_free(subs, id, worth, r) {
        return false;
    }
    subs.push(*id);
    true
}
/// Whether `sub_room` would take a subscription of `id` (worth `worth`) now — nothing taken.
fn sub_free(subs: &[[u8; 32]], id: &[u8; 32], worth: u8, reserve: usize) -> bool {
    if subs.contains(id) {
        return true;
    }
    #[cfg(test)]
    let worth = if NO_WORTH.with(|f| f.get()) { 0 } else { worth };
    !(worth > 0 && subs.len() >= SUBS_MAX - reserve || subs.len() >= SUBS_MAX)
}
/// The subscriptions held, by worth `[decision inputs, low]`.
pub fn subscriptions_by_worth<H: Host>(h: &H) -> [usize; 2] {
    let mut n = [0; 2];
    for id in list::<H, [u8; 32]>(h, SUBS) {
        n[entry(h, &id).map_or(0, |e| e.worth.min(1) as usize)] += 1;
    }
    n
}
/// The subscriptions this delegate took (at most `SUBS_MAX`).
pub fn subscriptions<H: Host>(h: &H) -> usize {
    list::<H, [u8; 32]>(h, SUBS).len()
}

/// A CHANGE pushed: its new state held (a contract the door follows) — the rounds that read it wake on it.
pub fn notified<H: Host>(h: &mut H, id: &[u8; 32], state: &[u8]) {
    if let Some(e) = entry(h, id) {
        h.set_secret(&key(H, id), state);
        put_entry(h, id, Some(Entry { s: S::Held, follows: true, subscribed: true, misses: 0, ..e }));
    }
}

/// A WAKE-UP: a new budget — the WANTED reads (and the first reads a page gone left) handed back to be asked by the
/// wake-up's pump (`io`: never issued here — one issue a call), an ask that never came back let go; and the
/// content-addressed reads NOT THERE whose backoff is due now (`due`: the rounds that wanted them begin again).
pub struct Woke {
    pub io: Vec<Io>,
    pub due: Vec<[u8; 32]>,
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (0d5a12b's door): what the cap left wanted waits for the next wake-up, a page asking or not.
    pub(crate) static NO_WANTED_NOW: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// A PAGE ASKED (or a notification came with room under the cap, `node::waiting`): the reads the cap left WANTED, taken by
/// its request (free, `duty`'s "or taken by a page's request") —
/// as many as one run sends (freenet's 4 a run), in order; the rest by the next request, or the next wake-up. Handed
/// back as `woke` does: issued by the request's own pump. (Live k68, 12-23, fx: a joiner's last read left wanted; 18
/// requests of A's open page went by in 40 s, and the wake-up sent it — B let in 74 s after it joined.)
pub fn wanted_now<H: Host>(h: &mut H) -> Vec<Io> {
    #[cfg(test)]
    if NO_WANTED_NOW.with(|f| f.get()) {
        return Vec::new();
    }
    let mut wanted: Vec<([u8; 32], bool)> = list(h, WANTED);
    if wanted.is_empty() {
        return Vec::new();
    }
    let mut ops = 0;
    let n = wanted.iter().take_while(|(_, subscribe)| { ops += 1 + usize::from(*subscribe); ops <= MAX_OPS_PER_RUN }).count();
    let io = wanted.drain(..n).map(|(id, subscribe)| Io::Get { id, subscribe }).collect();
    put_list(h, WANTED, &wanted);
    io
}
/// The reads `woke` handed back this wake-up (`(wake-up, ids)`): still behind the cap until the wake-up's pump asks them —
/// a round's stuck check in the same wake-up (`upkeep::woke`, after `door::woke`) sees them so.
const HANDED_BACK: &[u8] = b"door/handed-back";
/// What a round's reads (`waits`) are doing at the door, for `upkeep::stuck`: whether one is still BEHIND THE CAP —
/// WANTED or queued, not asked yet — and the wake-up the latest of them was ASKED (0: none out).
pub fn waited<H: Host>(h: &H, waits: &dyn Fn(&[u8; 32]) -> bool) -> (bool, u64) {
    let w = identity::upkeep_wakeups(h);
    let back: (u64, Vec<[u8; 32]>) = h.get_secret(HANDED_BACK).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let behind = list::<H, ([u8; 32], bool)>(h, WANTED).iter().any(|(id, _)| waits(id))
        || back.0 == w && back.1.iter().any(|id| waits(id))
        || list::<H, Queued>(h, QUEUED).iter().any(|q| matches!(&q.op, Q::Get(id, _) if waits(id)));
    let asked: Vec<[u8; 32]> = list(h, ASKED);
    let last = asked.iter().filter(|id| waits(id)).filter_map(|id| match entry(h, id).map(|e| e.s) {
        Some(S::Asked(at)) => Some(at),
        _ => None,
    });
    (behind, last.max().unwrap_or(0))
}
pub fn woke<H: Host>(h: &mut H) -> Woke {
    let w = identity::upkeep_wakeups(h);
    let mut asked: Vec<[u8; 32]> = list(h, ASKED);
    // (A read still QUEUED behind freenet's 4 a run or the cap was never sent: never LOST — let go, it was asked again
    // and sent twice once its queue moved. 12-22, the cost gate: a work list's read queued at w31, sent twice at w34.)
    let queued: Vec<[u8; 32]> = list::<H, Queued>(h, QUEUED).iter().filter_map(|q| match &q.op { Q::Get(id, _) => Some(*id), _ => None }).collect();
    asked.retain(|id| match entry(h, id).map(|e| e.s) {
        Some(S::Asked(at)) if w.saturating_sub(at) >= LOST && (queued_lost() || !queued.contains(id)) => {
            // (…a CONTENT-ADDRESSED read's entry kept, as not asked: its late answer is the immutable state, stored when
            // it comes — dropped, the answer was taken by its round and never kept, and a versioned copy read once read
            // as never read (sim kick-open seed 40 on ONE READ PATH: V(X, 3) answered after its ask was let go, B held X
            // at 2 for good). A changing contract's is dropped: its late answer is taken as it is.)
            #[cfg(test)]
            let keep = !NO_LATE_KEEP.with(|f| f.get());
            #[cfg(not(test))]
            let keep = true;
            let e = entry(h, id).filter(|e| keep && e.fixed && !e.mutable).map(|e| Entry { s: S::New, ..e });
            put_entry(h, id, e);
            false
        }
        Some(S::Asked(_)) => true,
        _ => false,
    });
    put_list(h, ASKED, &asked);
    let wanted: Vec<([u8; 32], bool)> = list(h, WANTED);
    put_list::<H, ([u8; 32], bool)>(h, WANTED, &[]);
    if !wanted.is_empty() || h.get_secret(HANDED_BACK).is_some_and(|b| !b.is_empty()) {
        let back: (u64, Vec<[u8; 32]>) = (w, wanted.iter().map(|(id, _)| *id).collect());
        h.set_secret(HANDED_BACK, &if back.1.is_empty() { Vec::new() } else { bincode::serialize(&back).expect("encodes") });
    }
    // ONE ISSUE A CALL: these are handed back as the ROUNDS' asks, NOT issued here — the wake-up's pump (`node::wakeup`)
    // issues them with every other ask, within the budget. Issued here they were marked asked, and the pump's issue then
    // took them for "asked: its answer is on its way" — never sent (11-26, v460: fz's account round and fx's inbox read
    // lost `LOST` wake-ups each, k87-three and k68-erase).
    carry_gone(h);
    let io = wanted.into_iter().map(|(id, subscribe)| Io::Get { id, subscribe }).chain(made_lost(h)).collect();
    made_uncarried(h);
    let due = list::<H, [u8; 32]>(h, GONE)
        .into_iter()
        .filter(|id| matches!(entry(h, id), Some(Entry { s: S::Gone { at }, misses, .. }) if w == at + again_after(misses)))
        .collect();
    Woke { io, due }
}

// A SOLE HOLDER's WRITES ARE CARRIED BY ITS PAGE — THE ONE INTERIM RELAY, freenet #6409 (FOUNDATION §3; removed once
// upstream hosts a delegate's PUT; kept by the G2c collapse, P5, on the #6409 check — same node, 0.2.146: a client PUT
// read back in 1 ms, a delegate PUT NotFound to its own client for 5 min, until another peer fetched it): freenet 0.2.146 hosts what a CLIENT puts — its PUT comes back through the node's own loopback into
// `relay_put_store_locally`, `host_contract` (`operations/put/op_ctx_task.rs:2811`) and `complete_host_formation`
// (`:2873` → `operations.rs:298-305`: announced, local hosting registered) — but a DELEGATE's PUT is only stored
// (`contract.rs:1758-1786`, `upsert_contract_state_deferrable`: no PutOp, no host), and a client GET serves a local copy
// only with local interest (`client_events.rs:180-187`) — so the node's OWN pages read NotFound what its delegate put
// (measured on fy 12-14: a client PUT "NEIGHBOR_HOSTING: Added contract to locally hosted", found 1 ms later; a delegate
// PUT of the re-key's root NotFound for 5 min). Another node's fetch hosts it (the relay's local fallback): a write a
// group's OTHER device will read is served once it reads it. A write with NO OTHER HOLDER is therefore ALSO handed to
// this node's pages to PUT as a client (`page_carry`: the same bytes, the delegate's PUT still made), and what must not
// happen before it is held until the page says it put THE ONES IT DEPENDS ON (`after_page_carried`: a re-key's burn of
// the pieces it replaces waits on that re-key's new pieces only).

/// Writes carried at most (the oldest let go: nothing waits on a write no longer listed). Each state is kept under a key
/// of its own (`identity::upkeep_carry_state`): the list alone is read and written as it grows.
pub const PAGE_CARRY_MAX: usize = 4096;

// WHAT THIS NODE MADE, IT FOLLOWS (12-24, freenet #6409 on 0.2.161 – 0.2.180): from 0.2.161 (b7ba2671) a node serves
// others only a contract it hosts or USES (`ring.may_merge_relayed_update`), and a delegate's PUT is neither — so what
// this delegate wrote was read by no other node, page or no page (measured, `tools/cloud/freenet-check.sh`: 0 of 12 on
// 0.2.165 and 0.2.180; on 0.2.146 the other node read all, its own client none). A delegate's SUBSCRIPTION to a contract
// its node holds is a use (`contract.rs` `record_delegate_demand`): followed right after its PUT, 12 of 12 are read by
// both, on 0.2.146 and 0.2.180 alike. So a write with no other holder (`page_carry`'s list) is followed once its PUT is
// answered — ONLY WITH NO PAGE OPEN: an open one carries it (`page_carry`), and what it closed on uncarried is followed
// at the next wake-up (`made_uncarried`). A subscription is never given back and freenet keeps 256 a delegate (past it
// the coldest is evicted, untold), so these take `MADE_MAX` places for files' pieces and `MADE_ROWS_MAX` for the rest (a
// file's row must be read with it), and only those a LOW read could have (`sub_free`): past that the page's carry is
// what gets a write out, as before. Both go once no supported freenet lacks the fix (a00fd75c).
pub const MADE_MAX: usize = 96;
pub const MADE_ROWS_MAX: usize = 48;
/// The contracts followed because this node made them: `(id, Made, the wake-up it was last moved, a file's piece)`.
const MADE: &[u8] = b"door/made";
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
enum Made {
    /// Its place taken, its PUT not answered yet.
    Put,
    /// Its PUT answered: to be followed, as the wake-up's cap leaves room (`to_follow`).
    Due,
    /// Its subscription sent.
    Asked,
    /// Freenet answered: this node serves it.
    Followed,
}
type MadeList = Vec<([u8; 32], Made, u64, bool)>;
/// An answer lost (a run freenet killed): after this many wake-ups nothing waits on that write any more — an old piece
/// is what a removed member can still read (owner: burned within 15 min).
const MADE_LOST: u64 = 10;
/// Subscriptions one run sends at most (each answer a run of its own).
const FOLLOWS_A_RUN: usize = 16;
/// A place among the subscriptions for a contract this node makes, or none (`MADE_MAX`, `sub_free` as a LOW one).
fn made_place<H: Host>(h: &mut H, id: &[u8; 32], at: Made, piece: bool) -> bool {
    #[cfg(test)]
    if NO_FOLLOW_MADE.with(|f| f.get()) {
        return false;
    }
    let mut made: MadeList = list(h, MADE);
    let mut subs: Vec<[u8; 32]> = list(h, SUBS);
    let most = if piece { MADE_MAX } else { MADE_ROWS_MAX };
    if made.iter().filter(|m| m.3 == piece).count() >= most || subs.contains(id) || !sub_room(&mut subs, id, Worth::Low as u8, &mut || reserved(h)) {
        return false;
    }
    put_list(h, SUBS, &subs);
    made.push((*id, at, identity::upkeep_wakeups(h), piece));
    put_list(h, MADE, &made);
    true
}
/// The places left for a file's pieces made here (`made_place` takes one each).
pub fn made_places<H: Host>(h: &H) -> usize {
    #[cfg(test)]
    if NO_FOLLOW_MADE.with(|f| f.get()) {
        return 0;
    }
    let made: MadeList = list(h, MADE);
    let subs: Vec<[u8; 32]> = list(h, SUBS);
    MADE_MAX.saturating_sub(made.iter().filter(|m| m.3).count()).min((SUBS_MAX - reserved(h)).saturating_sub(subs.len()))
}
/// THESE PUTS ARE READ BY OTHER DEVICES (a shared space's re-keyed pieces): each followed once answered; past the places,
/// or with a page open here, listed for a page to carry. (Followed alone is enough here — the readers' own nodes then hold them — and spares the
/// store a second copy of every piece.)
pub fn serve<H: Host>(h: &mut H, puts: &[([u8; 32], &Io)]) {
    #[cfg(test)]
    if NO_PAGE_CARRY.with(|f| f.get()) {
        return;
    }
    if page_open(h) {
        return page_carry(h, puts);
    }
    let made: MadeList = list(h, MADE);
    let mut left: Vec<([u8; 32], &Io)> = puts.iter().filter(|(id, _)| !made.iter().any(|(x, ..)| x == id)).copied().collect();
    left.retain(|(id, x)| !made_place(h, id, Made::Put, matches!(x, Io::Put { code: crate::upkeep::Code::Piece, .. })));
    page_carry(h, &left);
}
/// A PUT's ANSWER: that contract due to be followed (`serve`'s, or one listed for a page to carry with a place left); a
/// refused one's place given back.
pub fn made_put<H: Host>(h: &mut H, id: &[u8; 32], ok: bool) {
    let mut made: MadeList = list(h, MADE);
    match made.iter().position(|(x, ..)| x == id) {
        Some(at) if made[at].1 == Made::Put && ok => {
            made[at].1 = Made::Due;
            put_list(h, MADE, &made);
        }
        Some(at) if made[at].1 == Made::Put => {
            made.remove(at);
            put_list(h, MADE, &made);
            let subs: Vec<[u8; 32]> = list::<H, [u8; 32]>(h, SUBS).into_iter().filter(|x| x != id).collect();
            put_list(h, SUBS, &subs);
        }
        Some(_) => {}
        None => {
            if ok && !page_open(h) {
                if let Some(c) = identity::upkeep_carry(h).iter().find(|c| c.id == *id) {
                    made_place(h, id, Made::Due, c.kind == identity::CARRY_PIECE);
                }
            }
        }
    }
}
/// A WAKE-UP WITH NO PAGE OPEN: what its page closed on uncarried is followed, as places are left.
fn made_uncarried<H: Host>(h: &mut H) {
    if page_open(h) {
        return;
    }
    let made: MadeList = list(h, MADE);
    let kinds: Vec<([u8; 32], bool)> = identity::upkeep_carry(h).into_iter().map(|c| (c.id, c.kind == identity::CARRY_PIECE)).collect();
    for (id, piece) in kinds {
        if !made.iter().any(|m| m.0 == id) {
            made_place(h, &id, Made::Due, piece);
        }
    }
}
/// EVERY RUN's LAST STEP: the contracts to follow now, as the wake-up's cap leaves room — each a subscription to send.
pub fn to_follow<H: Host>(h: &mut H) -> Vec<[u8; 32]> {
    let mut made: MadeList = list(h, MADE);
    if !made.iter().any(|m| m.1 == Made::Due) {
        return Vec::new();
    }
    let (w, most) = (identity::upkeep_wakeups(h), crate::duty::room(h).min(FOLLOWS_A_RUN));
    let now: Vec<[u8; 32]> = made.iter_mut().filter(|m| m.1 == Made::Due).take(most).map(|m| { (m.1, m.2) = (Made::Asked, w); m.0 }).collect();
    if !now.is_empty() {
        put_list(h, MADE, &made);
        crate::duty::took(h, now.len());
        // (A page's request carries them: their answers its legs, free.)
        crate::duty::owes(h, now.iter().map(|id| (*id, 1)));
        if is_loud() {
            identity::upkeep_trace(h, &[format!("door: following {} contract(s) made here", now.len())]);
        }
    }
    now
}
/// Its subscription's answer: followed, or refused (its place given back, `subscribed`) — what waited on it let out.
fn made_answered<H: Host>(h: &mut H, id: &[u8; 32], ok: bool) -> Vec<Io> {
    let mut made: MadeList = list(h, MADE);
    let Some(at) = made.iter().position(|(x, ..)| x == id) else { return Vec::new() };
    if ok {
        made[at].1 = Made::Followed;
    } else {
        made.remove(at);
    }
    put_list(h, MADE, &made);
    let_out(h)
}
/// A WAKE-UP: answers that never came (`MADE_LOST`) waited on no longer — their places kept (freenet may hold them) — and
/// what the cap left of what was let out.
fn made_lost<H: Host>(h: &mut H) -> Vec<Io> {
    let mut made: MadeList = list(h, MADE);
    let w = identity::upkeep_wakeups(h);
    let n = made.len();
    made.retain(|(_, m, at, _)| matches!(m, Made::Followed | Made::Due) || w.saturating_sub(*at) < MADE_LOST);
    if made.len() != n {
        put_list(h, MADE, &made);
        identity::upkeep_trace(h, &[format!("door: {} write(s) made here never answered as followed — waited on no longer", n - made.len())]);
    }
    let_out(h)
}
/// The writes nobody else can read yet: listed for a page to carry, or to be followed, and not followed.
pub fn unserved<H: Host>(h: &H) -> Vec<[u8; 32]> {
    let made: MadeList = list(h, MADE);
    let mut all = page_carrying(h);
    all.retain(|id| !made.iter().any(|(x, ..)| x == id));
    all.extend(made.iter().filter(|m| m.1 != Made::Followed).map(|m| m.0));
    all
}
/// What waits on the carried writes listed now: `(the ids it waits on, what goes out then)`.
const PAGE_CARRY_HELD: &[u8] = b"door/carry-held";
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (15135a2's door): no write carried — a sole holder's PUT the delegate's alone.
    pub(crate) static NO_PAGE_CARRY: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (566cf1c's door): what this node made is carried by its page alone, never followed.
    pub(crate) static NO_FOLLOW_MADE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (1c0a35c): a burn waits on EVERY write listed for carrying, its own or not.
    pub(crate) static BURN_WAITS_ALL: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (b429206's door): `held` answers any copy held, current or not.
    pub(crate) static NO_FRESH_RULE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (b429206's door): the node's inbox takes a subscription only as any other read does.
    pub(crate) static NO_INBOX_SLOT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// The page-carried kind of a PUT's code (`identity::CARRY_*`): every code the node PUTs is one the page's packages hold
/// (`tail-wasm`, `bag-wasm`, `sealed-wasm`, `piece-wasm`, `block-wasm` — the files the delegate builds in).
pub fn carry_kind(code: crate::upkeep::Code) -> Option<u8> {
    match code {
        crate::upkeep::Code::Piece => Some(identity::CARRY_PIECE),
        crate::upkeep::Code::Sealed => Some(identity::CARRY_SEALED),
        crate::upkeep::Code::Block => Some(identity::CARRY_BLOCK),
        crate::upkeep::Code::Tail => Some(identity::CARRY_TAIL),
        crate::upkeep::Code::Bag => Some(identity::CARRY_BAG),
    }
}
/// THESE PUTS HAVE NO OTHER HOLDER (`(id, the PUT)`, said by their round): each listed for this node's pages to carry —
/// a kind the page cannot put, not. Written only when the list changed (R7).
pub fn page_carry<H: Host>(h: &mut H, puts: &[([u8; 32], &Io)]) {
    #[cfg(test)]
    if NO_PAGE_CARRY.with(|f| f.get()) {
        return;
    }
    let mut all = identity::upkeep_carry(h);
    let n = all.len();
    for (id, x) in puts {
        let Io::Put { code, params, state } = x else { continue };
        let Some(kind) = carry_kind(*code) else { continue };
        if !all.iter().any(|c| c.id == *id) {
            // (A FILE's PIECE IS NOT KEPT A SECOND TIME: this node stores its PUT, and is asked for it as the page takes it,
            // `identity::upkeep_carry_bytes`. 29 Dec, a private node: 57 pieces of a re-keyed film waited here for its page,
            // 15 MB of the 64 MiB a delegate has, each kept by freenet beside its emptied key afterwards.)
            if kind != identity::CARRY_PIECE || h.node_holds(id).is_none() {
                h.set_secret(&identity::upkeep_carry_state(id), state);
            }
            all.push(identity::CarryPut { id: *id, kind, params: params.clone(), state: Vec::new() });
        }
    }
    if all.len() == n {
        return;
    }
    let over = all.len().saturating_sub(PAGE_CARRY_MAX);
    for c in all.drain(..over).collect::<Vec<_>>() {
        h.set_secret(&identity::upkeep_carry_state(&c.id), &[]);
    }
    h.set_secret(identity::UPKEEP_CARRY, &bincode::serialize(&all).expect("carried writes encode"));
}
/// A WAKE-UP: a listed piece this node holds no more (its PUT refused, or let go since) is nobody's to carry — seen so at
/// two wake-ups in a row (its PUT may be on its way), off the list, and what waited on it waits no longer. The first few
/// listed: a page takes them in that order.
fn carry_gone<H: Host>(h: &mut H) {
    let mut all = identity::upkeep_carry(h);
    let was: Vec<[u8; 32]> = list(h, CARRY_GONE);
    let gone: Vec<[u8; 32]> = all
        .iter()
        .filter(|c| c.kind == identity::CARRY_PIECE && !unpublished::holds_up(h, &|id| *id == c.id))
        .take(CARRY_LOOKED_AT)
        .filter(|c| h.node_holds(&c.id).is_some() && identity::upkeep_carry_bytes(h, c).is_none())
        .map(|c| c.id)
        .collect();
    let n = all.len();
    all.retain(|c| !(gone.contains(&c.id) && was.contains(&c.id)));
    if all.len() != n {
        h.set_secret(identity::UPKEEP_CARRY, &if all.is_empty() { Vec::new() } else { bincode::serialize(&all).expect("carried writes encode") });
        identity::upkeep_trace(h, &[format!("door: {} piece(s) made here are gone from this node — no page carries them", n - all.len())]);
    }
    if gone != was {
        put_list(h, CARRY_GONE, &gone);
    }
}
const CARRY_GONE: &[u8] = b"door/carry-gone";
const CARRY_LOOKED_AT: usize = 8;
/// What is listed for the pages to carry now (ids).
pub fn page_carrying<H: Host>(h: &H) -> Vec<[u8; 32]> {
    identity::upkeep_carry(h).into_iter().map(|c| c.id).collect()
}
/// `io` WAITS ON THE CARRIES IT DEPENDS ON (`deps` — a re-key's burn: that re-key's own new pieces and blocks), those of
/// them listed now: out now when none is; else held, let out once the page carried every one of THEM (`page_carried`).
/// Nothing else listed gates it — a step's copy, another round's write, a page not open: a burn is what makes a removal
/// effective (owner: within 15 min), never held behind unrelated carries. What goes out now.
pub fn after_page_carried<H: Host>(h: &mut H, io: Vec<Io>, deps: &[[u8; 32]]) -> Vec<Io> {
    let listed = unserved(h);
    #[cfg(test)]
    let deps: &[[u8; 32]] = if BURN_WAITS_ALL.with(|f| f.get()) { &listed } else { deps };
    let waits: Vec<[u8; 32]> = deps.iter().filter(|d| listed.contains(d)).copied().collect();
    if waits.is_empty() || io.is_empty() {
        return io;
    }
    let mut held: Vec<(Vec<[u8; 32]>, Vec<Io>)> = list(h, PAGE_CARRY_HELD);
    held.push((waits, io));
    put_list(h, PAGE_CARRY_HELD, &held);
    Vec::new()
}
/// THE PAGE SAID WHAT IT CARRIED (`identity::upkeep_take_carried`): those let go of the list, and what waited on them let
/// out — what waits on a write no longer listed (carried, or let go past `PAGE_CARRY_MAX`) waits on nothing. What goes out.
pub fn page_carried<H: Host>(h: &mut H) -> Vec<Io> {
    let done = identity::upkeep_take_carried(h);
    if !done.is_empty() {
        let mut all = identity::upkeep_carry(h);
        let n = all.len();
        for c in all.iter().filter(|c| done.contains(&c.id)) {
            h.set_secret(&identity::upkeep_carry_state(&c.id), &[]);
        }
        all.retain(|c| !done.contains(&c.id));
        if all.len() != n {
            h.set_secret(identity::UPKEEP_CARRY, &if all.is_empty() { Vec::new() } else { bincode::serialize(&all).expect("carried writes encode") });
        }
    }
    let_out(h)
}
/// What waited on writes every one of which is carried, or followed, now.
fn let_out<H: Host>(h: &mut H) -> Vec<Io> {
    let held: Vec<(Vec<[u8; 32]>, Vec<Io>)> = list(h, PAGE_CARRY_HELD);
    if held.is_empty() {
        return Vec::new();
    }
    let now = unserved(h);
    let (go, keep): (Vec<_>, Vec<_>) = held.into_iter().partition(|(waits, _)| !waits.iter().any(|w| now.contains(w)));
    if go.is_empty() {
        return Vec::new();
    }
    // (As many as the wake-up's cap leaves room for; the rest wait on nothing, and go at the next wake-ups.)
    let mut out: Vec<Io> = go.into_iter().flat_map(|(_, io)| io).collect();
    let rest = out.split_off(out.len().min(crate::duty::room(h)));
    let mut keep = keep;
    if !rest.is_empty() {
        keep.push((Vec::new(), rest));
    }
    put_list(h, PAGE_CARRY_HELD, &keep);
    out
}
/// (Tests: what waits on carried writes.)
#[cfg(test)]
pub(crate) fn page_carry_held_for_tests<H: Host>(h: &H) -> usize {
    list::<H, (Vec<[u8; 32]>, Vec<Io>)>(h, PAGE_CARRY_HELD).len()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testhost::Map;

    fn wake(h: &mut Map, n: u64) {
        h.set_secret(identity::UPKEEP_WAKEUPS, &n.to_le_bytes());
    }
    /// A PIECE LISTED FOR A PAGE IS KEPT ONCE, by its node: the page is given the node's bytes; one its node lets go is off
    /// the list at the second wake-up, and the burn that waited on it goes out. (A block is kept here, as before.)
    #[test]
    fn a_piece_a_page_carries_is_read_from_its_node_and_one_gone_holds_nothing_up() {
        use crate::testhost::NODE;
        let put = |code, b: u8| Io::Put { code, params: vec![b], state: vec![b; 9000] };
        let (piece, block) = (put(crate::upkeep::Code::Piece, 2), put(crate::upkeep::Code::Block, 3));
        NODE.with(|n| *n.borrow_mut() = Some(Default::default()));
        let mut h = Map::default();
        wake(&mut h, 1);
        page_here(&mut h);
        page_carry(&mut h, &[([2; 32], &piece), ([3; 32], &block)]);
        let kept = |h: &Map, id| h.get_secret(&identity::upkeep_carry_state(&id)).map_or(0, |b| b.len());
        assert_eq!((kept(&h, [2; 32]), kept(&h, [3; 32])), (0, 9000));
        assert!(after_page_carried(&mut h, vec![put(crate::upkeep::Code::Piece, 9)], &[[2; 32]]).is_empty(), "a burn waits");
        NODE.with(|n| n.borrow_mut().as_mut().unwrap().insert([2; 32], vec![2; 9000]));
        let bytes = |h: &Map| identity::upkeep_carry(h).iter().map(|c| identity::upkeep_carry_bytes(h, c).map_or(0, |b| b.len())).collect::<Vec<_>>();
        assert_eq!(bytes(&h), [9000, 9000]);
        for w in 2..5 {
            wake(&mut h, w);
            page_here(&mut h);
            assert!(woke(&mut h).io.is_empty());
        }
        assert_eq!(page_carrying(&h).len(), 2, "held by its node: it stays");
        NODE.with(|n| n.borrow_mut().as_mut().unwrap().clear());
        wake(&mut h, 5);
        page_here(&mut h);
        assert!(woke(&mut h).io.is_empty());
        assert_eq!(page_carrying(&h).len(), 2, "gone once: its PUT may be on its way");
        wake(&mut h, 6);
        page_here(&mut h);
        let out = woke(&mut h).io;
        assert_eq!((page_carrying(&h), out.len()), (vec![[3; 32]], 1), "gone twice: the burn goes");
        NODE.with(|n| *n.borrow_mut() = None);
    }
    /// A WAKE-UP's UNPROMPTED RUNS SEND AT MOST `duty::CAP` OPERATIONS IN ALL (P5b, owner: no budget model): its own run
    /// and its answers' runs ask 4 reads each (freenet's 4 a run) — `CAP + 2` in all: the cap's go, 2 wait WANTED; the
    /// next wake-up asks them, nothing dropped; a page's request (free) is never capped. NEGATIVE CONTROL
    /// (`duty::NO_CAP`): all `CAP + 2` go in the wake-up.
    #[test]
    fn a_wake_ups_unprompted_runs_send_at_most_the_cap_and_the_rest_waits_in_order() {
        fn ask(h: &mut Map, ids: std::ops::Range<u8>) -> Vec<Io> {
            let (out, _) = issue(h, ids.map(|i| get(i, false)).collect());
            metered(h, out)
        }
        fn run(control: bool) -> (usize, Vec<u8>, usize) {
            let c = crate::duty::CAP as u8;
            crate::duty::NO_CAP.with(|f| f.set(control));
            crate::duty::set_free(false);
            let mut h = Map::default();
            // (Nothing saved: a node busy until now.)
            crate::duty::took(&mut h, crate::duty::SAVED_MAX);
            wake(&mut h, 1);
            let mut first = Vec::new();
            let mut at = 1u8;
            while at < c + 3 {
                let to = (at + 4).min(c + 3);
                first.extend(ask(&mut h, at..to));
                at = to;
            }
            let in_wake = first.len();
            wake(&mut h, 2);
            let wanted = woke(&mut h).io;
            let (out, _) = issue(&mut h, wanted);
            let next = metered(&mut h, out);
            crate::duty::set_free(true);
            let page = ask(&mut h, 100..103);
            crate::duty::set_free(false);
            crate::duty::NO_CAP.with(|f| f.set(false));
            let order: Vec<u8> = first.iter().chain(&next).map(|x| if let Io::Get { id, .. } = x { id[0] } else { 0 }).collect();
            (in_wake, order, page.len())
        }
        // WHAT WAITS IS TAKEN BY A PAGE's REQUEST, no wake-up between (`wanted_now`): 2 of the 5 left wanted (`+sub`, four
        // operations: a run's), then 2, then the last. NEGATIVE CONTROL (`NO_WANTED_NOW`): none.
        fn page_takes(control: bool) -> Vec<Vec<u8>> {
            NO_WANTED_NOW.with(|f| f.set(control));
            let mut h = Map::default();
            wake(&mut h, 1);
            crate::duty::took(&mut h, crate::duty::SAVED_MAX);
            let (out, _) = issue(&mut h, (1..6).map(|i| get(i, true)).collect());
            assert!(metered(&mut h, out).is_empty(), "the cap spent: all wait");
            crate::duty::set_free(true);
            let asked = (0..4).map(|_| {
                INSTANCE_OPS.with(|s| s.set(0));
                let io = wanted_now(&mut h);
                let (out, _) = issue(&mut h, io);
                metered(&mut h, out).iter().map(|x| if let Io::Get { id, .. } = x { id[0] } else { 0 }).collect()
            }).collect();
            crate::duty::set_free(false);
            NO_WANTED_NOW.with(|f| f.set(false));
            asked
        }
        assert_eq!(page_takes(false), vec![vec![1, 2], vec![3, 4], vec![5], vec![]], "a page's requests take what waits");
        assert_eq!(page_takes(true), vec![Vec::<u8>::new(); 4], "control: it waits for the wake-up");
        let (in_wake, order, page) = run(false);
        let control = run(true);
        eprintln!("CAP {}: the wake-up sent {in_wake}, in order {order:?}, a page's request {page}; NEGATIVE CONTROL (NO_CAP): {} sent", crate::duty::CAP, control.0);
        assert_eq!(in_wake, crate::duty::CAP, "a wake-up's runs send the cap");
        assert_eq!(order, (1..crate::duty::CAP as u8 + 3).collect::<Vec<_>>(), "what waited goes next wake-up, in order, none dropped");
        assert_eq!(page, 3, "a page's request is never capped");
        assert!(control.0 > crate::duty::CAP, "control: uncapped the wake-up sent {}", control.0);
    }
    fn get(id: u8, subscribe: bool) -> Io {
        Io::Get { id: [id; 32], subscribe }
    }

    /// WAKE-UPS SKIPPED (freenet, the delegate in debt), what the cap left wanted goes with the next notifications as the
    /// clock refills it. NEGATIVE CONTROL (no clock: counted by wake-ups): nothing goes, however many come.
    #[test]
    fn with_its_wake_ups_skipped_a_node_still_asks_what_waits() {
        let run = |clock: bool| {
            let at = |s: u64| crate::duty::CLOCK_MS.with(|c| c.set(if clock { 1_000_000 + s * 1000 } else { 0 }));
            at(0);
            crate::duty::set_free(false);
            let mut h = Map::default();
            wake(&mut h, 1);
            crate::duty::took(&mut h, crate::duty::SAVED_MAX);
            let (out, _) = issue(&mut h, (1..6).map(|i| get(i, true)).collect());
            assert!(metered(&mut h, out).is_empty(), "the cap spent: all wait");
            let sent: Vec<usize> = (1..=4)
                .map(|i| {
                    at(i * 20);
                    INSTANCE_OPS.with(|s| s.set(0));
                    crate::node::notified(&mut h, [200; 32], b"a change").1.len()
                })
                .collect();
            crate::duty::CLOCK_MS.with(|c| c.set(0));
            sent
        };
        let (with, without) = (run(true), run(false));
        eprintln!("SKIPPED WAKE-UPS: reads sent a notification {with:?}; NEGATIVE CONTROL (by wake-ups): {without:?}");
        assert_eq!(with.iter().sum::<usize>(), 5, "all five asked");
        assert_eq!(without, vec![0; 4], "control: nothing asked");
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

    /// A RUN PAST ITS TIME (`RUN_MS`) steps no more: what the copies would answer is carried, a read needing the network
    /// still sent, and the next run takes the rest — nothing lost, nothing answered twice.
    #[test]
    fn a_run_past_its_time_carries_the_rest_to_the_next() {
        let mut h = Map::default();
        for i in 1..=6 {
            issue(&mut h, vec![get(i, false)]);
            assert!(got(&mut h, &[i; 32], Some(b"held")));
        }
        let mut taken = Vec::new();
        let run = |h: &mut Map, io: Vec<Io>, taken: &mut Vec<u8>| {
            set_ran_ms(0);
            // (Each answer a second of computing; the first asks one the network has.)
            let out = pump(h, io, &mut |_, id, _| {
                set_ran_ms(ran_ms() + 1000);
                taken.push(id[0]);
                if id[0] == 1 { vec![get(9, false)] } else { vec![] }
            });
            let t = ran_ms();
            set_ran_ms(0);
            (out, t)
        };
        let (out, t) = run(&mut h, (1..=6).map(|i| get(i, false)).collect(), &mut taken);
        assert_eq!((out, t, taken.len()), (vec![get(9, false)], 2000, 2), "stopped at its bound, the network's read out");
        for n in [4, 6] {
            let (out, t) = run(&mut h, vec![], &mut taken);
            assert_eq!((out, t, taken.len()), (vec![], 2000, n));
        }
        taken.sort();
        assert_eq!(taken, [1, 2, 3, 4, 5, 6], "each answered once");
        assert_eq!(run(&mut h, vec![], &mut taken), (vec![], 0), "nothing left");
    }

    /// A contract is got and subscribed ONCE; held and subscribed, it is answered here — no second GET.
    #[test]
    fn a_followed_contract_is_read_once_then_answered_from_its_copy() {
        let mut h = Map::default();
        let (out, here) = issue(&mut h, vec![get(1, true)]);
        assert_eq!((out, here.len()), (vec![get(1, true)], 0));
        assert_eq!(issue(&mut h, vec![get(1, true)]), (vec![], vec![]), "asked: not asked twice");
        assert!(got(&mut h, &[1; 32], Some(b"v1")));
        // (Its subscribe sent before its GET, the reply not come: the copy is current — never asked twice. 12-22, live
        // k68 on a96c5da: the second ask was two operations for every read a newcomer's admission took.)
        let (out, here) = issue(&mut h, vec![get(1, true)]);
        assert_eq!((out, here.len()), (vec![], 1), "the subscribe sent: answered from its copy");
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

    /// A contract that can change, answered NOT THERE, is NEVER ASKED AGAIN BY THE DOOR — no backoff, no due wake-up
    /// (a listing names only what is made, §2 R5: its round decides it absent). Each GET of one nobody made is a 60–75 s
    /// not-found that parks this delegate (11-05, owner's node: 6 asks each on the backoff, 11 parks in 15 min).
    #[test]
    fn a_contract_not_there_is_never_asked_again_by_the_door() {
        let mut h = Map::default();
        issue(&mut h, vec![get(8, true)]);
        assert!(got(&mut h, &[8; 32], None));
        for w in 1..60u64 {
            wake(&mut h, w);
            let woke = woke(&mut h);
            assert!(!woke.due.contains(&[8; 32]) && woke.io.is_empty(), "never due, never asked by the door ({w})");
        }
        // (Control: a content-addressed read not there IS asked again on the backoff — the due wake-up names it.)
        let mut h = Map::default();
        content_addressed(&mut h, &[[9; 32]]);
        issue(&mut h, vec![get(9, false)]);
        got(&mut h, &[9; 32], None);
        wake(&mut h, 1);
        assert!(woke(&mut h).due.contains(&[9; 32]));
    }

    /// A CONTRACT not there waits its backoff (12-22, `got`), then goes out again — at once once written here.
    #[test]
    fn a_contract_not_there_goes_out_again() {
        let mut h = Map::default();
        issue(&mut h, vec![get(3, true)]);
        assert!(got(&mut h, &[3; 32], None));
        assert_eq!(issue(&mut h, vec![get(3, true)]), (vec![], vec![Reply::Got { id: [3; 32], state: None }]), "within its backoff: answered here");
        wake(&mut h, 1);
        assert!(matches!(issue(&mut h, vec![get(3, true)]).0.as_slice(), [Io::Get { id: [3, ..], .. }]), "its backoff due: out again");
        assert!(got(&mut h, &[3; 32], None));
        take_answered(&mut h);
        written(&mut h, &[3; 32]);
        assert!(matches!(issue(&mut h, vec![get(3, true)]).0.as_slice(), [Io::Get { id: [3, ..], .. }]), "written here: read back at once");
    }

    /// A READ QUEUED behind freenet's 4 a run (`metered`) is never sent yet: past LOST wake-ups it is not let go as lost —
    /// it stays asked, sent once when its queue moves. NEGATIVE CONTROL (`QUEUED_LOST`, before 12-22): let go, asked again.
    #[test]
    fn a_read_still_queued_is_not_let_go_as_lost() {
        let run = |control: bool| {
            QUEUED_LOST.with(|f| f.set(control));
            crate::duty::NO_CAP.with(|f| f.set(true));
            let mut h = Map::default();
            wake(&mut h, 1);
            let (out, _) = issue(&mut h, vec![get(1, true), get(2, true), get(3, true)]);
            let sent = metered(&mut h, out);
            wake(&mut h, 1 + LOST);
            woke(&mut h);
            let kept = list::<_, [u8; 32]>(&h, ASKED).contains(&[3; 32]);
            QUEUED_LOST.with(|f| f.set(false));
            crate::duty::NO_CAP.with(|f| f.set(false));
            (sent.len(), queued(&h), kept)
        };
        assert_eq!(run(false), (2, 1, true), "two sent, the third queued and still asked");
        assert_eq!(run(true), (2, 1, false), "control: the queued read let go as lost");
    }

    /// THE BUDGET: past it, a read is kept WANTED — never sent to be refused (a refusal reads as "not there") — and
    /// asked at the next wake-up. (freenet's operations a minute alone — the wake-up's cap, which binds first, apart:
    /// `a_wake_ups_unprompted_runs_send_at_most_the_cap_and_the_rest_waits_in_order`.)
    #[test]
    fn past_the_budget_reads_wait_for_the_next_wake_up() {
        crate::duty::NO_CAP.with(|f| f.set(true));
        let mut h = Map::default();
        wake(&mut h, 1);
        let ids: Vec<Io> = (0..200u32).map(|i| { let mut id = [0u8; 32]; id[..4].copy_from_slice(&i.to_le_bytes()); Io::Get { id, subscribe: true } }).collect();
        let (out, _) = issue(&mut h, ids);
        assert_eq!(out.len() as u32, BUDGET / 2, "a GET and its SUBSCRIBE are two");
        assert_eq!(spent(&h), BUDGET);
        wake(&mut h, 2);
        let wanted = woke(&mut h).io;
        assert_eq!(wanted.len(), 200 - BUDGET as usize / 2, "the wanted handed back, not issued: the wake-up's pump asks them");
        let (again, _) = issue(&mut h, wanted);
        assert_eq!(again.len() as u32, BUDGET / 2, "the next wake-up asks the wanted, within its budget");
        wake(&mut h, 3);
        let wanted = woke(&mut h).io;
        let (rest, _) = issue(&mut h, wanted);
        assert_eq!(rest.len(), 200 - 2 * (BUDGET as usize / 2));
    }

    /// An ask that never comes back is let go after LOST wake-ups (asked again when wanted).
    /// ONE UPDATE OF A CONTRACT A RUN (`spaced`): a run with two steps of X sends one and holds the other to the next
    /// run past the gap. CONTROL (`NO_SPACING`): both in one run.
    #[test]
    fn a_contracts_second_step_in_a_run_is_held() {
        let x = [9u8; 32];
        let up = |n: u8| Io::Update { id: x, delta: vec![n] };
        let ups = |o: &[Io]| o.iter().filter(|i| matches!(i, Io::Update { .. })).count();
        let run = |no_spacing: bool| {
            NO_SPACING.with(|f| f.set(no_spacing));
            let mut h = Map::default();
            let first = spaced(&mut h, vec![up(1), up(2)]);
            let second = spaced(&mut h, Vec::new());
            NO_SPACING.with(|f| f.set(false));
            (ups(&first), ups(&second))
        };
        assert_eq!(run(false), (1, 1), "one a run; the second held, then sent");
        assert_eq!(run(true), (2, 0), "control NO_SPACING: both in one run");
    }

    /// A CONTENT-ADDRESSED READ ANSWERED AFTER ITS ASK WAS LET GO IS KEPT (ONE READ PATH: a versioned copy is such a
    /// read, and what X's readers read with X — sim kick-open seed 40: V(X, 3)'s answer came after `LOST` wake-ups, was
    /// taken and never stored, and B read X at 2 for good). NEGATIVE CONTROL (`NO_LATE_KEEP`): not kept. CONTROL: a
    /// changing contract's late answer is not kept (its entry dropped, as before).
    #[test]
    fn a_content_addressed_answer_after_its_ask_was_let_go_is_kept() {
        let run = |control: bool, fixed: bool| {
            NO_LATE_KEEP.with(|f| f.set(control));
            let mut h = Map::default();
            if fixed {
                content_addressed(&mut h, &[[7; 32]]);
            }
            let (out, _) = issue(&mut h, vec![get(7, !fixed)]);
            assert_eq!(out.len(), 1);
            wake(&mut h, LOST);
            woke(&mut h);
            got(&mut h, &[7; 32], Some(b"late"));
            NO_LATE_KEEP.with(|f| f.set(false));
            held(&h, &[7; 32])
        };
        assert_eq!(run(false, true), Some(b"late".to_vec()), "the late answer to a content-addressed read is kept");
        assert_eq!(run(true, true), None, "negative control: dropped with its entry");
        assert_eq!(run(false, false), None, "control: a changing contract's late answer is not kept");
    }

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

    /// A READ WAITS ONLY WHILE IT IS LISTED AMONG THE ASKS OUT (live k90 on 09084ec, 12-10: a run killed by freenet's 5 s
    /// backstop mid-flush kept a block's entry and not the list naming it; every later ask of it was swallowed and the
    /// space's round stalled for good). The killed flush is played by dropping it from the list alone: sent again.
    /// CONTROL: a listed ask is never sent twice. NEGATIVE CONTROL (`UNLISTED_WAITS`, 09084ec's door): swallowed.
    #[test]
    fn a_wait_its_list_lost_is_asked_again() {
        let run = |unlisted: bool| {
            UNLISTED_WAITS.with(|f| f.set(unlisted));
            let mut h = Map::default();
            wake(&mut h, 5);
            identity::upkeep_set_mandate(&mut h, &[0x11; 32], "did", &[]);
            let (out, _) = issue(&mut h, vec![get(4, false)]);
            assert_eq!(out, vec![get(4, false)]);
            assert_eq!(issue(&mut h, vec![get(4, false)]).0, vec![], "CONTROL: asked, listed — not sent twice");
            put_list::<Map, [u8; 32]>(&mut h, ASKED, &[[3; 32]]);
            let again = issue(&mut h, vec![get(4, false)]).0;
            UNLISTED_WAITS.with(|f| f.set(false));
            again
        };
        assert_eq!(run(false), vec![get(4, false)], "asked again: its list lost it");
        assert_eq!(run(true), vec![], "NEGATIVE CONTROL: the entry alone — swallowed for good");
    }

    /// ONE READ PATH: a page open changes nothing the node reads — a first read, a block, a not-there due again go out as
    /// they would with none (the page's reads never stand in for the node's, and nothing waits on its word).
    #[test]
    fn with_a_page_open_the_node_reads_itself() {
        let mut h = Map::default();
        wake(&mut h, 5);
        identity::upkeep_set_mandate(&mut h, &[0x11; 32], "did", &[]);
        page_here(&mut h);
        assert!(page_open(&h));
        content_addressed(&mut h, &[[3; 32]]);
        let (out, here) = issue(&mut h, vec![get(1, true), get(3, false)]);
        assert_eq!((out, here), (vec![get(1, true), get(3, false)], vec![]), "a page open: the node's reads sent");
        assert!(got(&mut h, &[3; 32], None));
        let _ = take_answered(&mut h);
        wake(&mut h, 6);
        let Woke { due, .. } = woke(&mut h);
        assert_eq!(due, vec![[3; 32]], "its backoff came due");
        page_here(&mut h);
        assert_eq!(issue(&mut h, vec![get(3, false)]).0, vec![get(3, false)], "due with a page open: sent");
    }

    /// A CONTRACT FIRST READ UNSUBSCRIBED IS FOLLOWED ONCE ASKED TO BE (k95-long-tree on 81eec94, 11-29: fx's node held
    /// the account's key log and card, first read unsubscribed for a member not followed yet, AS CONTENT-ADDRESSED for
    /// good — every later `+sub` ask answered from that copy; fy's device, credentialed after, never reached its check).
    /// Asked to subscribe, it is read again with its subscription — never answered from the unsubscribed copy. A member
    /// never followed (`can_change`): each ask read again. CONTROL: a read its round DECLARED content-addressed stays
    /// held, asked `+sub` or not. NEGATIVE CONTROL (`HELD_FOR_GOOD`): the first copy answers the `+sub` ask.
    #[test]
    fn a_contract_first_read_unsubscribed_is_followed_once_asked_to_be() {
        let run = |for_good: bool| {
            HELD_FOR_GOOD.with(|f| f.set(for_good));
            let mut h = Map::default();
            wake(&mut h, 5);
            identity::upkeep_set_mandate(&mut h, &[0x11; 32], "did", &[]);
            assert_eq!(issue(&mut h, vec![get(1, false)]).0, vec![get(1, false)]);
            assert!(got(&mut h, &[1; 32], Some(b"card v1")));
            let _ = take_answered(&mut h);
            content_addressed(&mut h, &[[3; 32]]);
            assert_eq!(issue(&mut h, vec![get(3, false)]).0, vec![get(3, false)]);
            assert!(got(&mut h, &[3; 32], Some(b"block")));
            let _ = take_answered(&mut h);
            let followed = issue(&mut h, vec![get(1, true)]).0;
            // CONTROL: the declared block stays held, asked `+sub` or not.
            assert_eq!(issue(&mut h, vec![get(3, true)]), (vec![], vec![Reply::Got { id: [3; 32], state: Some(b"block".to_vec()) }]), "control: content-addressed stays held");
            can_change(&mut h, &[[5; 32]]);
            assert_eq!(issue(&mut h, vec![get(5, false)]).0, vec![get(5, false)]);
            assert!(got(&mut h, &[5; 32], Some(b"log v1")));
            let _ = take_answered(&mut h);
            let unfollowed = issue(&mut h, vec![get(5, false)]).0;
            HELD_FOR_GOOD.with(|f| f.set(false));
            (followed, unfollowed)
        };
        assert_eq!(run(false), (vec![get(1, true)], vec![get(5, false)]), "read again with its subscription; the unfollowed one read again");
        assert_eq!(run(true).0, vec![], "NEGATIVE CONTROL: the first copy answers the +sub ask");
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

// ---- THE SUBSCRIPTIONS' CENSUS (spend builds only — measurement, never shipped): the wake-up each subscribed contract
// was last asked by a round; said at each wake-up by age. Freenet 0.2.146 releases no subscription (#5600): one no round
// asks any more is a slot spent for good — counted here.
#[cfg(feature = "spend")]
thread_local! {
    static CENSUS: std::cell::RefCell<std::collections::BTreeSet<[u8; 32]>> = const { std::cell::RefCell::new(std::collections::BTreeSet::new()) };
}
#[cfg(feature = "spend")]
const CENSUS_KEY: &[u8] = b"door/census";
#[cfg(feature = "spend")]
fn census_asked(id: &[u8; 32]) {
    CENSUS.with(|c| c.borrow_mut().insert(*id));
}
#[cfg(feature = "spend")]
fn census_flush<H: Host>(h: &mut H) {
    let ids: Vec<[u8; 32]> = CENSUS.with(|c| std::mem::take(&mut *c.borrow_mut()).into_iter().collect());
    if ids.is_empty() {
        return;
    }
    let w = identity::upkeep_wakeups(h);
    let mut l: Vec<([u8; 32], u64)> = list(h, CENSUS_KEY);
    let mut changed = false;
    for id in ids {
        match l.iter_mut().find(|(x, _)| *x == id) {
            Some((_, at)) if *at == w => {}
            Some((_, at)) => {
                *at = w;
                changed = true;
            }
            None => {
                l.push((id, w));
                changed = true;
            }
        }
    }
    if changed {
        put_list(h, CENSUS_KEY, &l);
    }
}
/// The census said (spend builds, at each wake-up): the subscriptions by the age of their last ask.
#[cfg(feature = "spend")]
pub fn census_report<H: Host>(h: &mut H) {
    let subs: Vec<[u8; 32]> = list(h, SUBS);
    if subs.is_empty() {
        return;
    }
    let w = identity::upkeep_wakeups(h);
    let l: Vec<([u8; 32], u64)> = list(h, CENSUS_KEY);
    let mut by = [0usize; 4];
    let mut stale = Vec::new();
    for id in &subs {
        let age = l.iter().find(|(x, _)| x == id).map(|(_, at)| w.saturating_sub(*at));
        let b = match age {
            Some(a) if a <= 5 => 0,
            Some(a) if a <= 30 => 1,
            Some(_) => 2,
            None => 3,
        };
        by[b] += 1;
        if b >= 2 {
            stale.push(format!("{}{}", identity::hex(&id[..4]), if entry(h, id).is_some_and(|e| e.worth > 0) { "/low" } else { "" }));
        }
    }
    identity::upkeep_trace(h, &[format!("census: {} subscriptions — last asked ≤5 wake-ups ago {}, 6–30 {}, >30 {}, never since the census began {}", subs.len(), by[0], by[1], by[2], by[3])]);
    for chunk in stale.chunks(24) {
        identity::upkeep_trace(h, &[format!("census: not asked in 30 wake-ups: {}", chunk.join(" "))]);
    }
}
