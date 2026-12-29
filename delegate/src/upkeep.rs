//! THE NODE'S FOLLOWER (FOUNDATION "Members and keys", the design of 10-17; K5) — a space is kept to its LIST here, by
//! the account's node, on every wake-up (and whenever a page asks it to run now), page open or not: its BeeKEM tree
//! (`keys_round`) adds whom the list names and takes out whom it no longer does. A round, for one member on this node,
//! space by space (every kind: a server, a conversation, a level group, an audience, a circle):
//!
//!   1. READ the space's acts and key operations (`table::Reading`, every member's feeds) — the list (`gov`'s replay),
//!      whole or not. Nothing is decided from a short read (I6).
//!   2. RECONCILE the tree to the list (`keys_round::reconcile`), its operations written into this member's own feed.
//!
//! (No MLS here — K8.6: a space with no tree is said `not-migrated` and not followed.)
//!
//! Each step is a message out and an answer in; the round lives in the delegate's secrets. Pure: the whole round runs
//! in tests against a scripted network.

use craftworks_identity::hex;
use craftworks_identity::{self as identity, Host, Mandate};
use serde::{Deserialize, Serialize};

use crate::rekey_round::Held;

/// K5: a BeeKEM space kept to its list by the node (its own file; a child, so it reads the round as upkeep does).
#[path = "keys_round.rs"]
pub(crate) mod keys_round;
#[cfg(test)]
pub(crate) use keys_round::ALL_AS_FILES;
use crate::table::Reading;

/// What upkeep asks of the network.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum Io {
    /// GET (and follow: a request bag stays current on this node) a contract's state.
    Get { id: [u8; 32], subscribe: bool },
    /// PUT a contract (`code`: which of upkeep's) with a state.
    Put { code: Code, params: Vec<u8>, state: Vec<u8> },
    /// UPDATE a contract with a delta.
    Update { id: [u8; 32], delta: Vec<u8> },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Code {
    Bag,
    Tail,
    /// A tree block of a sealed table (a flush from upkeep).
    Sealed,
    /// A file's piece (a re-key from upkeep): its `piece` contract.
    Piece,
    /// A tree block of a PUBLIC table (a flush of the node's own `pub-keyops` — G2c phase 2: before, the node had no
    /// Block put, so a public feed due a flush refused every write): in the clear, named by its id.
    Block,
}

/// What the network answered.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Reply {
    Got { id: [u8; 32], state: Option<Vec<u8>> },
    Put { id: [u8; 32], ok: bool },
    Updated { id: [u8; 32], ok: bool },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
enum Step {
    /// The space's acts being read.
    Acts,
    /// K5: rows being written into this member's own feed of `table` — a BeeKEM space's operations (`pub-keyops`), or
    /// the files written for them (`files`) — `rows` still to send; `waiting`: the contracts whose answers come first;
    /// `blocks`: those were a flush's blocks.
    Keys { table: String, rows: Vec<(Vec<u8>, Option<Vec<u8>>)>, waiting: Vec<[u8; 32]>, blocks: bool },
    /// K5: a key operation stored as a FILE being read (`file_io::FileRead`, part by part); `rest`: the files still to
    /// read `(key, reference)`.
    KeyFileRead { key: String, read: crate::file_io::FileRead, parts: u64, rest: Vec<(String, String)> },
    /// K5: a large key operation being stored as a FILE (`file_io::FileWrite`, the page's put); `left`: the large
    /// operations still to store; `rows`: the `pub-keyops` rows so far.
    KeyFileWrite { key: String, write: crate::file_io::FileWrite, left: Vec<String>, rows: Vec<(Vec<u8>, Option<Vec<u8>>)> },
    /// The space's `files` table being read, to list the files written (`Round::listing`) in it.
    ListFiles,
    /// A table of this member's being read before `rows` are written into its feed of it (`Round::then`: the departed's
    /// feeds as they stand, G2c phase 2) — a write goes on from its own feed as read, never over rows it did not see.
    TableRead { table: String, rows: Vec<(Vec<u8>, Option<Vec<u8>>)> },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct Round {
    pub(crate) member: [u8; 32],
    pub(crate) me: String,
    pub(crate) space: [u8; 32],
    /// The spaces still to visit after this one.
    pub(crate) rest: Vec<[u8; 32]>,
    pub(crate) reading: Reading,
    step: Step,
    /// When the round last moved (the node's time, ms): one not moved for `STUCK_MS` is dropped — by TIME, never only by
    /// wake-ups (which may not come: I2).
    #[serde(default)]
    pub(crate) moved_ms: u64,
    /// The wake-up count when the round last moved.
    pub(crate) moved: u64,
    /// K5: this read is by EVERY account the list ever named (a BeeKEM space: whom to add or take out are read by their
    /// cards — a newcomer is in no group yet).
    #[serde(default)]
    pub(crate) by_list: bool,
    /// Key-operation files that did not read this round (not asked again until the next).
    #[serde(default)]
    pub(crate) files_unread: Vec<String>,
    /// The files this round wrote, to list in the space's `files` table (`k/<id>` rows) once its operations are written.
    #[serde(default)]
    pub(crate) listing: Vec<(Vec<u8>, Option<Vec<u8>>)>,
    /// The contracts this round's reading TOOK IN (its inputs): kept per space when it ends (`INPUTS`), so a change to
    /// one of them marks this space alone (FOUNDATION §3 R7 — a round runs on a change to ITS inputs).
    #[serde(default)]
    pub(crate) inputs: Vec<[u8; 32]>,
    /// Tables this round writes AFTER its key operations, in order — `(table, rows)`: each read first (`Step::TableRead`),
    /// then written (the departed's feeds as they stand, beside a removal — G2c phase 2).
    #[serde(default)]
    pub(crate) then: Vec<(String, Vec<(Vec<u8>, Option<Vec<u8>>)>)>,
}

pub const ROUND: &[u8] = b"identity_upkeep/round";
pub const STUCK: u64 = 3;
/// The member whose round ran last (the next round starts after it: each person in turn).
const LAST_SERVED: &[u8] = b"identity_upkeep/last-served";
/// A FOLLOWER PASS over every member, driven by CHANGE (10-30; FOUNDATION §3 R7): a subscribed feed's notification
/// marks the node CHANGED and begins a pass at once (or another as the one running ends); a wake-up begins one only when
/// something changed, or none ever ran here. No deadline: freenet keeps a delegate's subscriptions across a restart.
/// The members this pass served (`PASS_DONE`), the wake-up of the last pass (`PASS_AT`), and the mark.
const PASS_DONE: &[u8] = b"identity_upkeep/pass-done";
const PASS_AT: &[u8] = b"identity_upkeep/pass-at";
const CHANGED: &[u8] = b"identity_upkeep/changed";
/// A SUBSCRIBED contract changed (`ContractNotification`): the node is marked changed, and a pass begun now when none
/// is running.
pub fn notified<H: Host>(h: &mut H) -> Vec<Io> {
    // (MARKED, run at the next wake-up — one pass a wake-up at most: 11-01, node check run 4, a pass begun on every
    // notification spent the delegate's duty budget, and freenet skipped every wake-up after for 20 minutes.)
    h.set_secret(CHANGED, &[1]);
    Vec::new()
}
/// (Tests: what the node's notification of a changed feed marks — the next wake-up's pass.)
#[cfg(test)]
pub(crate) fn tests_changed<H: Host>(h: &mut H) {
    h.set_secret(CHANGED, &[1]);
}
/// A ROUND RUNS ON A CHANGE TO ITS OWN INPUTS (FOUNDATION §3 R7 — 11-04, k68: one notification marked the whole node,
/// and every wake-up re-ran every member's every space from the door's copies, 200–800 ms, until the duty budget was
/// spent and the wake-ups that mattered were skipped). Each space's round keeps what its reading took in (`INPUTS`);
/// a change to a contract marks only the spaces that read it (`DIRTY`); a pass runs those. A contract no space has
/// read (a new one) marks the node: a whole pass, as before.
const INPUTS: &[u8] = b"identity_upkeep/inputs/";
const DIRTY: &[u8] = b"identity_upkeep/dirty";
const PASS_ONLY: &[u8] = b"identity_upkeep/pass-only";
type Marked = Vec<([u8; 32], [u8; 32])>;
fn marked<H: Host>(h: &H, k: &[u8]) -> Marked {
    h.get_secret(k).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
fn inputs_key(member: &[u8; 32], space: &[u8; 32]) -> Vec<u8> {
    [INPUTS, &member[..], &space[..]].concat()
}
/// A contract changed (a push): the spaces whose rounds read it marked.
pub fn notified_by<H: Host>(h: &mut H, id: &[u8; 32]) -> Vec<Io> {
    let mut hit = Vec::new();
    for m in identity::upkeep_members(h) {
        for sp in identity::upkeep_mandate(h, &m).map(|(_, s)| s).unwrap_or_default() {
            if h.get_secret(&inputs_key(&m, &sp.space)).is_some_and(|b| crate::bytes::ids_have(&b, id)) {
                hit.push((m, sp.space));
            }
        }
    }
    // (…and the space whose round is RUNNING, by what IT has read so far: a change to a contract it read already comes
    // after its read — its decision is on the state before — and the inputs kept for the space are its LAST ENDED round's,
    // which may lack it: a round that gave way keeps its partial reading, cards and key logs. G2c 3c/3d.7, sim deep-card
    // seed 45 at 1000 seeds: the writers bag's push listing C reached A mid-round, after its read; the inputs kept were
    // the gave-way round's, without the bag — nothing marked, A never ran again, never read C's key operations, where
    // C's old tab made the key changes that followed: A never held the current generation.)
    if let Some(r) = round(h) {
        if r.inputs.contains(id) && !hit.contains(&(r.member, r.space)) && !running_ignores_changes() {
            hit.push((r.member, r.space));
        }
    }
    // (Read by no round here: only the spaces whose round NEVER RAN here — no inputs kept: a member just handed over, a
    // space just joined — never the node. 11-04, k68 on fx: each new account's contracts marked the whole node, every
    // old member's every space ran 2–3 times a wake-up, and the duty budget skipped the wake-ups a newcomer's history
    // answer waited on. An account whose inputs did not change is not in the pass.)
    if hit.is_empty() {
        hit = never_ran(h);
    }
    mark(h, hit);
    Vec::new()
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (8476bff's rule): a change matched against the space's KEPT inputs only — never the running
    /// round's reading (`SIM_NO_RUNNING_MARK` in the sim).
    pub(crate) static NO_RUNNING_MARK: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
fn running_ignores_changes() -> bool {
    #[cfg(test)]
    return NO_RUNNING_MARK.with(|c| c.get()) || std::env::var("SIM_NO_RUNNING_MARK").is_ok();
    #[cfg(not(test))]
    false
}
/// The spaces whose round never ran here (no inputs kept), of every member.
fn never_ran<H: Host>(h: &H) -> Marked {
    let mut out = Vec::new();
    for m in identity::upkeep_members(h) {
        for sp in identity::upkeep_mandate(h, &m).map(|(_, s)| s).unwrap_or_default() {
            if h.get_secret(&inputs_key(&m, &sp.space)).is_none() {
                out.push((m, sp.space));
            }
        }
    }
    out
}
/// These spaces marked: the next pass runs them — and only the marked.
pub(crate) fn mark<H: Host>(h: &mut H, hit: Marked) {
    let mut d = marked(h, DIRTY);
    let n = d.len();
    for x in hit {
        if !d.contains(&x) {
            d.push(x);
        }
    }
    if d.len() != n {
        h.set_secret(DIRTY, &bincode::serialize(&d).expect("ids encode"));
    }
}
/// A STANDING WAIT's SPACE (`versioned::next`, the inbox's in `picture::space`): its round judged again
/// `versioned::STAND_EVERY` wake-ups after it last stood (`woke`), never every wake-up — what can move it begins it
/// at once by itself (a push of what it read, a wanted copy answered, a read not there come due). Before (12-11, fy on
/// 86237ec): marked at once, each such space ran every wake-up from unchanged copies for as long as it stood — two
/// spaces whose account's add was refused for good, at rest, spent the duty budget and freenet skipped the delegate's
/// wake-ups. Stood again, its turn moves out.
const STANDS: &[u8] = b"identity_upkeep/stands";
fn stands<H: Host>(h: &H) -> Vec<(([u8; 32], [u8; 32]), u64)> {
    h.get_secret(STANDS).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
pub(crate) fn stand<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32]) {
    #[cfg(test)]
    if STAND_EVERY_WAKE.with(|f| f.get()) || std::env::var("SIM_STAND_EVERY_WAKE").is_ok() {
        return mark(h, vec![(*member, *space)]);
    }
    let due = identity::upkeep_wakeups(h) + crate::versioned::STAND_EVERY;
    let mut s = stands(h);
    match s.iter_mut().find(|(x, _)| *x == (*member, *space)) {
        Some((_, d)) if *d == due => return,
        Some((_, d)) => *d = due,
        None => s.push(((*member, *space), due)),
    }
    h.set_secret(STANDS, &bincode::serialize(&s).expect("ids encode"));
}
/// A SPACE LOOKING FOR LOST STEPS (`keys_round::feeds_again`, `list_again`): its round again at the wake-up `due`, its next
/// turn's — nothing else may come to begin it (29 Dec 2026, private nodes: a space quiet after its one round, the turn
/// kept for a later one never taken).
const LOOKS: &[u8] = b"identity_upkeep/looks";
pub(crate) fn look_again<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], due: Option<u64>) {
    let was: Vec<(([u8; 32], [u8; 32]), u64)> = h.get_secret(LOOKS).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let mut s = was.clone();
    s.retain(|(x, _)| *x != (*member, *space));
    s.extend(due.map(|d| ((*member, *space), d)));
    if s != was {
        h.set_secret(LOOKS, &bincode::serialize(&s).expect("ids encode"));
    }
}
fn looks_due<H: Host>(h: &mut H) {
    let s: Vec<(([u8; 32], [u8; 32]), u64)> = h.get_secret(LOOKS).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let now = identity::upkeep_wakeups(h);
    let (due, rest): (Vec<_>, Vec<_>) = s.into_iter().partition(|(_, d)| now >= *d);
    if !due.is_empty() {
        h.set_secret(LOOKS, &bincode::serialize(&rest).expect("ids encode"));
        mark(h, due.into_iter().map(|(x, _)| x).collect());
    }
}
/// The standing spaces whose turn came (`stand`): marked for this wake-up's pass.
fn stands_due<H: Host>(h: &mut H) {
    looks_due(h);
    let s = stands(h);
    if s.is_empty() {
        return;
    }
    let now = identity::upkeep_wakeups(h);
    let (due, rest): (Vec<_>, Vec<_>) = s.into_iter().partition(|(_, d)| now >= *d);
    if due.is_empty() {
        return;
    }
    h.set_secret(STANDS, &bincode::serialize(&rest).expect("ids encode"));
    mark(h, due.into_iter().map(|(x, _)| x).collect());
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (86237ec's rule): a standing wait's space marked at once — run every wake-up it stands.
    pub(crate) static STAND_EVERY_WAKE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// (Tests: the spaces marked for the next pass.)
#[cfg(test)]
pub(crate) fn dirty_for_tests<H: Host>(h: &H) -> Marked {
    marked(h, DIRTY)
}
/// (Tests: no round running — the next wake-up free to begin a pass.)
#[cfg(test)]
pub(crate) fn keep_round_none_for_tests<H: Host>(h: &mut H) {
    keep(h, None);
}
/// (Tests: a space's inputs kept as its round would at its end.)
#[cfg(test)]
pub(crate) fn keep_inputs_for_tests<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], ins: &[[u8; 32]]) {
    h.set_secret(&inputs_key(member, space), &bincode::serialize(&ins.to_vec()).expect("ids encode"));
}
/// (A space's kept inputs.)
pub(crate) fn inputs_of<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> Vec<[u8; 32]> {
    h.get_secret(&inputs_key(member, space)).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
/// A space's round ENDED: what its reading took in, kept (an unchanged list is not written again).
fn keep_inputs<H: Host>(h: &mut H, r: &Round) {
    let mut ins = r.inputs.clone();
    ins.sort();
    ins.dedup();
    h.set_secret(&inputs_key(&r.member, &r.space), &bincode::serialize(&ins).expect("ids encode"));
}
/// The spaces whose round GAVE WAY this pass (waiting on the network: sent to the pass's end, once a pass).
const GAVE_WAY: &[u8] = b"identity_upkeep/gave-way";
fn gave_way<H: Host>(h: &H) -> Vec<[u8; 32]> {
    h.get_secret(GAVE_WAY).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
fn new_pass<H: Host>(h: &mut H) -> Vec<Io> {
    pass_from(h, None)
}
/// A new pass — `first`: that member's round begun first, with that space first (`pass_now`'s resumed space).
fn pass_from<H: Host>(h: &mut H, first: Option<([u8; 32], [u8; 32])>) -> Vec<Io> {
    // (WHAT A PASS COVERS, said — FOUNDATION §3 R7: a wake-up's cost is the rounds it runs.)
    let members = identity::upkeep_members(h);
    let spaces: usize = members.iter().filter_map(|m| identity::upkeep_mandate(h, m)).map(|(_, s)| s.len()).sum();
    let ran = h.get_secret(PASS_AT).is_some_and(|b| !b.is_empty());
    let whole = h.get_secret(CHANGED).is_some_and(|b| b == [1]) || !ran;
    let mut dirty = marked(h, DIRTY);
    for x in never_ran(h) {
        if !dirty.contains(&x) {
            dirty.push(x);
        }
    }
    // (A WHOLE pass — the node marked, or none ran yet — or only the spaces marked, and those never run here.)
    let only: Option<Marked> = (!whole).then_some(dirty.clone());
    let why = if whole { if ran { "node marked (a contract no round read)".to_string() } else { "none ran yet".to_string() } } else { format!("{} space(s) marked", dirty.len()) };
    identity::upkeep_trace(h, &[format!("pass: {} member(s), {spaces} space(s) — {why}", members.len())]);
    h.set_secret(PASS_ONLY, &only.map(|o| bincode::serialize(&o).expect("ids encode")).unwrap_or_default());
    h.set_secret(DIRTY, &[]);
    h.set_secret(GAVE_WAY, &[]);
    h.set_secret(CHANGED, &[]);
    h.set_secret(PASS_DONE, &[]);
    h.set_secret(PASS_AT, &identity::upkeep_wakeups(h).to_le_bytes());
    if let Some((member, space)) = first {
        let io = start_with(h, member, space);
        if !io.is_empty() || round(h).is_some() {
            return io;
        }
    }
    start(h)
}
/// The pass's round for `member` begun now, `space` first, over its spaces this pass covers (`PASS_ONLY`) — `member`
/// served in this pass.
fn start_with<H: Host>(h: &mut H, member: [u8; 32], space: [u8; 32]) -> Vec<Io> {
    let Some(c) = Held::of(h) else { return Vec::new() };
    let Some((me, spaces)) = identity::upkeep_mandate(h, &member) else { return Vec::new() };
    let only: Option<Marked> = h.get_secret(PASS_ONLY).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok());
    let mut all: Vec<[u8; 32]> = spaces.iter().map(|m| m.space).filter(|s| *s != space && only.as_ref().is_none_or(|o| o.contains(&(member, *s)))).collect();
    if !spaces.iter().any(|m| m.space == space) {
        return Vec::new();
    }
    all.insert(0, space);
    let mut done: Vec<[u8; 32]> = h.get_secret(PASS_DONE).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    if !done.contains(&member) {
        done.push(member);
        h.set_secret(PASS_DONE, &bincode::serialize(&done).expect("ids encode"));
    }
    h.set_secret(LAST_SERVED, &member);
    let w = identity::upkeep_wakeups(h);
    identity::upkeep_set_round_at(h, &member, w);
    identity::upkeep_set_next(h, &member, 0);
    begin(h, &c, member, me, all)
}

fn round<H: Host>(h: &H) -> Option<Round> {
    let mut r = LIVE.with(|l| crate::live::get(l, h, ROUND))?;
    if let (Step::Keys { waiting, .. }, Some(o)) = (&mut r.step, out(h)) {
        waiting.retain(|id| o.ids.contains(id));
        (r.moved, r.moved_ms) = (r.moved.max(o.moved), r.moved_ms.max(o.moved_ms));
    }
    Some(r)
}
/// THE ROUND's WRITES STILL OUT, beside it (`Step::Keys`' `waiting`, the round's own as of when it was last kept): an
/// answer that is not the last takes its contract off here, the round — every feed it read — neither read nor written.
/// (29 Dec 2026: a key change of a space 140 generations deep is 142 writes, freenet answers each in a run of its own,
/// and each run decoded and wrote 2.7 MB: that node answered nobody for 40 to 150 s.)
const OUT: &[u8] = b"identity_upkeep/round-out";
#[derive(Default, Serialize, Deserialize)]
struct Out {
    ids: Vec<[u8; 32]>,
    moved: u64,
    moved_ms: u64,
}
fn out<H: Host>(h: &H) -> Option<Out> {
    h.get_secret(OUT).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok())
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (c1137d0d): every answer steps the whole round.
    pub(crate) static NO_OUT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// One of the round's writes answered, others still out: taken off, and nothing else to do.
fn landed<H: Host>(h: &mut H, reply: &Reply, now_ms: u64) -> bool {
    #[cfg(test)]
    if NO_OUT.with(|f| f.get()) {
        return false;
    }
    let (Reply::Put { id, ok: true } | Reply::Updated { id, ok: true }) = reply else { return false };
    let Some(mut o) = out(h).filter(|o| o.ids.len() > 1) else { return false };
    let Some(at) = o.ids.iter().position(|x| x == id) else { return false };
    o.ids.remove(at);
    (o.moved, o.moved_ms) = (identity::upkeep_wakeups(h), now_ms);
    h.set_secret(OUT, &bincode::serialize(&o).expect("ids encode"));
    true
}
pub(crate) fn keep<H: Host>(h: &mut H, r: Option<&Round>) {
    match r {
        Some(Round { step: Step::Keys { waiting, .. }, moved, moved_ms, .. }) if !waiting.is_empty() => {
            h.set_secret(OUT, &bincode::serialize(&Out { ids: waiting.clone(), moved: *moved, moved_ms: *moved_ms }).expect("ids encode"));
        }
        _ if h.get_secret(OUT).is_some_and(|b| !b.is_empty()) => {
            h.set_secret(OUT, &[]);
        }
        _ => {}
    }
    LIVE.with(|l| crate::live::keep(l, h, ROUND, r));
}
/// (The round held while one pump steps it: `live`.)
pub fn live_begin() -> bool {
    LIVE.with(crate::live::begin)
}
pub fn live_end<H: Host>(h: &mut H) {
    LIVE.with(|l| crate::live::end(l, h, ROUND));
}
pub fn live_drop() {
    LIVE.with(crate::live::drop);
}
thread_local! {
    static LIVE: std::cell::RefCell<crate::live::Live<Round>> = const { crate::live::Live::new() };
}
fn mandate<H: Host>(h: &H, r: &Round) -> Option<Mandate> {
    identity::upkeep_mandate(h, &r.member)?.1.into_iter().find(|m| m.space == r.space)
}

/// THE ROUND's step over a space (`identity::Decided`: the `group` lifecycle's `follow-<step>` move, by the node — its
/// plan, its commit, an entry skipped, a stall, each with why). Never free text beside it.
/// …a round's case that RECURS (said each round it holds — an account in step): recorded as the latest of its scope
/// (`identity::upkeep_decide` keeps the same case once), its trace line written only as it BECOMES the latest.
pub(crate) fn followed_now<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], step: &str, why: &str) {
    let scope = (*space != [0; 32]).then_some(*space);
    if let identity::Answer::Decided { why: last, .. } = identity::upkeep_decided_answer(h, member, scope) {
        if last == format!("{step}: {why}") {
            return;
        }
    }
    followed(h, member, space, step, why);
}
pub(crate) fn followed<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], step: &str, why: &str) {
    identity::upkeep_trace(h, &[format!("decided {step} [{}]: {why}", space[..6].iter().map(|b| format!("{b:02x}")).collect::<String>())]);
    let at = identity::upkeep_now_ms(h);
    identity::upkeep_decide(h, member, identity::Decided { seq: 0, space: *space, did: String::new(), q: [0; 16], at, step: step.into(), why: why.into() });
}

/// Whether a contract this delegate CREATES reaches the network. Yes on freenet 0.2.146 (measured 10-29, k90 on fx/fy/fz:
/// the node on fz re-keyed a file with every page closed — new pieces — and a page on fx read its 200 000 bytes whole)
/// — to the OTHER nodes only: its own node's pages read them once another node has (`rekey_round` `Taking`, 11-27).
/// Not on ≤ 0.2.141 (measured 10-05: stored on its own node only, `BROADCAST_NO_TARGETS`; freenet #5542) — there,
/// anything that makes one (a file's new pieces, a new feed or catalog, a flush's tree blocks) is left to a page.
pub const NEW_CONTRACTS_REACH_THE_NETWORK: bool = true;
#[cfg(test)]
thread_local! {
    /// A test's network that does take them (the paths that create, exercised).
    pub static CREATES: std::cell::Cell<bool> = const { std::cell::Cell::new(NEW_CONTRACTS_REACH_THE_NETWORK) };
    /// THE NEGATIVE CONTROL (G2c 3c, live k90-kick-closed run5): the writers bag's named accounts judged against THIS
    /// round's replay of the list, as before — two self-joiners read in turn, never together.
    pub(crate) static NAMED_BY_REPLAY: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
pub fn creates() -> bool {
    #[cfg(test)]
    return CREATES.with(|c| c.get());
    #[cfg(not(test))]
    NEW_CONTRACTS_REACH_THE_NETWORK
}

/// The id of the contract `code` names with `params`.
pub fn id_of(code_hash: &[u8; 32], params: &[u8]) -> [u8; 32] {
    contract_keys::instance(code_hash, params)
}

/// A space's READERS (`picture::readers`: the one builder of whom a space's round reads by).
pub(crate) use crate::picture::readers;

/// A space's round begun: its acts read, by its members' devices (the list's and its owner's).
fn begin<H: Host>(h: &mut H, c: &Held, member: [u8; 32], me: String, mut rest: Vec<[u8; 32]>) -> Vec<Io> {
    while !rest.is_empty() {
        let space = rest.remove(0);
        let Some(m) = identity::upkeep_mandate(h, &member).and_then(|(_, ms)| ms.into_iter().find(|m| m.space == space)) else { continue };
        let (epochs, dids) = readers(h, &member, &m);
        // (…and its `keys-history` until its bridge is crossed — `keys_round::cross_bridge`, G2c 3b: once a space.)
        let mut tables: Vec<&str> = vec!["acts", "pub-acts", "pub-keyops"];
        if !keys_round::crossed(h, &member, &space) {
            tables.push("keys-history");
        }
        // (…and `files` while a page's upload asked for the space's FIRST SALT — `keys_round::first_salt`, G2c 4a.)
        if keys_round::salt_asked(h, &member, &space) {
            tables.push("files");
        }
        let tables = tables.as_slice();
        let (mut reading, io) = members_read(h, &member, &c.codes(), space, epochs, &dids, tables);
        // (THIS ACCOUNT's DROPPED DEVICES read for where they stood — `keys_round::retire_dropped`, G2c 4a.)
        reading.retire_of = Some(me.clone());
        // (…and a PUT-OUT member's, whose record is short — `keys_round::stands`.)
        reading.stands = keys_round::stands_due(h, &member, &space);
        let r = Round { member, me, space, rest, reading, step: Step::Acts, moved_ms: identity::upkeep_now_ms(h), moved: identity::upkeep_wakeups(h), by_list: false, files_unread: Vec::new(), listing: Vec::new(), inputs: Vec::new(), then: Vec::new() };
        keep(h, Some(&r));
        return io;
    }
    keep(h, None);
    Vec::new()
}
pub(crate) fn next_space<H: Host>(h: &mut H, c: &Held, mut r: Round) -> Vec<Io> {
    // (Its inputs kept: a change to one of them marks this space — FOUNDATION §3 R7.)
    keep_inputs(h, &r);
    // THIS SPACE AGAIN, at once, when its round's reading named an account it did not read (`governance`: the writers
    // bag's newly named — a self-joiner): the round that reads it now, never a wake-up later (11-26, v460 k68-erase #2
    // on fx: the round naming C ended at w15, the probe's 4 minutes ran out before w16). Once per account named.
    let again = [AGAIN, &r.member[..], &r.space[..]].concat();
    if h.get_secret(&again).is_some_and(|b| b == [1]) {
        h.set_secret(&again, &[]);
        r.rest.insert(0, r.space);
        // (…and no longer marked for the next pass: it runs now.)
        let mut d = marked(h, DIRTY);
        let n = d.len();
        d.retain(|x| *x != (r.member, r.space));
        if d.len() != n {
            h.set_secret(DIRTY, &bincode::serialize(&d).expect("ids encode"));
        }
    }
    let io = begin(h, c, r.member, r.me, r.rest);
    // (This member's spaces done: the NEXT member's round now, on this answer — every member a pass, never one a
    // wake-up; 10-30, fz: a member's kick waited ~20 min behind the node's other members, one a minute.) The pass over
    // and the node CHANGED meanwhile: another pass at once.
    if io.is_empty() && round(h).is_none() {
        let more = start(h);
        if more.is_empty() && h.get_secret(CHANGED).is_some_and(|b| b == [1]) {
            return new_pass(h);
        }
        return more;
    }
    io
}

/// THE NEXT TABLE THIS ROUND WRITES (`Round::then`): read first, by the member's own devices (a write goes on from its
/// own feed as read) — the identity's writing mark now (the round's key change may have moved it); none left: the next
/// space.
pub(crate) fn then_next<H: Host>(h: &mut H, c: &Held, mut r: Round) -> Vec<Io> {
    if r.then.is_empty() {
        return next_space(h, c, r);
    }
    let (table, rows) = r.then.remove(0);
    let Some(m) = mandate(h, &r) else { return next_space(h, c, r) };
    let (epochs, dids) = readers(h, &r.member, &m);
    let (reading, io) = members_read(h, &r.member, &c.codes(), r.space, epochs, &dids, &[table.as_str()]);
    r.reading = reading;
    r.step = Step::TableRead { table, rows };
    keep(h, Some(&r));
    io
}

/// A PAGE ABOUT TO WRITE asked (`Request::Decide{why: write}`): the next round of that space resolves concurrent heads
/// on THIS node (`decide::due`) — taken once.
const WRITER: &[u8] = b"identity_upkeep/writer/";
pub(crate) fn take_writer<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32]) -> bool {
    let key = [WRITER, &member[..], &space[..]].concat();
    let asked = h.get_secret(&key).is_some_and(|b| b == [1]);
    if asked {
        h.set_secret(&key, &[]);
    }
    asked
}
fn set_writer<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32]) {
    h.set_secret(&[WRITER, &member[..], &space[..]].concat(), &[1]);
}
/// A KEY CHANGE OF THIS DEVICE's OWN LEAF ASKED BY ITS PAGE (`Decide { why: DECIDE_ROTATE }`, the account's tree only —
/// G2c 3d: the page's `account().rotate()` made it in the page's own tree): kept until the account's round makes it from
/// a whole, settled picture (`account_round`, `decide::account_rotate`), taken there.
const ROTATE: &[u8] = b"identity_upkeep/rotate/";
pub(crate) fn take_rotate<H: Host>(h: &mut H, member: &[u8; 32]) -> bool {
    let key = [ROTATE, &member[..]].concat();
    let asked = h.get_secret(&key).is_some_and(|b| b == [1]);
    if asked {
        h.set_secret(&key, &[]);
    }
    asked
}
pub(crate) fn rotate_asked<H: Host>(h: &H, member: &[u8; 32]) -> bool {
    h.get_secret(&[ROTATE, &member[..]].concat()).is_some_and(|b| b == [1])
}

/// A PAGE ASKED THE NODE TO DECIDE (`Request::Decide`, G2c — run inside the page's request, `node::page_asked`): THAT
/// space's round now (R1: another member's round set aside, never its own — a round of its own running goes on, the
/// space marked to run next), or the account's. `why`: a write (`DECIDE_WRITE`) makes a key change alone this node's.
pub fn decide_now<H: Host>(h: &mut H, member: [u8; 32], space: Option<[u8; 32]>, why: u8, now_ms: u64) -> Vec<Io> {
    let _ = now_ms;
    let Some(sp) = space else {
        if why == identity::DECIDE_WRITE {
            set_writer(h, &member, &[0; 32]);
        }
        if why == identity::DECIDE_ROTATE {
            h.set_secret(&[ROTATE, &member[..]].concat(), &[1]);
        }
        // (THE ACCOUNT's OWN FIRST SALT — a page about to upload to its own files, G2c 4a: the account's files round.)
        if why == identity::DECIDE_SALT {
            let mut io = crate::account_round::asked(h, member);
            io.extend(crate::rekey_round::own_salt_now(h, &member));
            return io;
        }
        return crate::account_round::asked(h, member);
    };
    let Some((me, spaces)) = identity::upkeep_mandate(h, &member) else { return Vec::new() };
    if !spaces.iter().any(|m| m.space == sp) {
        return Vec::new();
    }
    if why == identity::DECIDE_WRITE {
        set_writer(h, &member, &sp);
    }
    if why == identity::DECIDE_SALT {
        keys_round::set_salt_asked(h, &member, &sp, true);
    }
    if running(h) && round(h).is_some_and(|r| r.member == member) {
        // (Its own round running: it goes on; this space next — marked, and run again as that round ends. …THE SAME SPACE
        // asked for its first salt: marked too — sim first-salt seed 131, C's page asked during C's own round of that
        // space, begun without `files`; it ended reading none, nothing ran it again, no salt at rest.)
        if round(h).is_some_and(|r| ask_marks(&r, &sp, why)) {
            mark(h, vec![(member, sp)]);
        }
        return Vec::new();
    }
    // (Another member's round set aside: its space marked — the next pass runs it again; a round dropped with nothing
    // marking it never ran again, G2c phase 1 finding 2.)
    if let Some(r) = round(h) {
        mark(h, std::iter::once((r.member, r.space)).chain(r.rest.iter().map(|s| (r.member, *s))).collect());
    }
    keep(h, None);
    let Some(c) = Held::of(h) else { return Vec::new() };
    identity::upkeep_set_round_at(h, &member, identity::upkeep_wakeups(h));
    begin(h, &c, member, me, vec![sp])
}

/// Whether a page's ask for `sp` (`why`) during this member's own running round `r` MARKS `sp` to run again as `r` ends:
/// another space; or `r`'s own space asked for its first salt — `r` may have read without `files` (`begin` names what it
/// reads at its start) or decided past its first salt already: its next round reads `files` and decides it (`decide_now`).
pub(crate) fn ask_marks(r: &Round, sp: &[u8; 32], why: u8) -> bool {
    #[cfg(test)]
    let salt_rerun = !NO_SALT_RERUN.with(|f| f.get());
    #[cfg(not(test))]
    let salt_rerun = true;
    r.space != *sp || (salt_rerun && why == identity::DECIDE_SALT)
}

/// The space's list as its acts say (`gov`'s replay, the page's too). Read WHOLE, it is KEPT (`roster_kept`): whose
/// devices the next round reads (K8.1 — the list, not the MLS group, is who is in a space).
pub(crate) fn governance<H: Host>(h: &mut H, r: &Round, now_ms: u64) -> Option<craftworks_gov::Gov> {
    let m = mandate(h, r)?;
    let gov = crate::rekey::governance(&r.reading, &r.reading.writer_dids, &m.owner, now_ms);
    // (The bag's named accounts the list does not hold yet: the next round reads them — see `readers`.)
    if !r.reading.bag_dids.is_empty() {
        // (NAMED AGAINST THE LIST AS LAST READ WHOLE — `roster_kept` — never this round's replay, which is short of
        // every account it did not read: G2c 3c, live k90-kick-closed run5 on fz — B and C joined by a code within
        // 5 s; a round reading [A, B] listed B and named only C, the next read [A, C] and named only B, 89 rounds
        // short in turn for 8 minutes, no round ever reading both: A's tree placed A alone while B's and C's placed
        // all three. Against the kept list, every account the bag names that no whole read listed is read together.)
        let kept = roster_kept(h, &r.member, &r.space);
        #[cfg(test)]
        let kept = if NAMED_BY_REPLAY.with(|f| f.get()) { gov.roster.iter().cloned().collect() } else { kept };
        let named: Vec<&String> = r.reading.bag_dids.iter().filter(|d| !kept.contains(*d)).collect();
        // AN ACCOUNT NAMED FOR THE FIRST TIME — not read by this round (its readers came from the last): the space
        // MARKED, so the next pass reads it (R7: what the next round reads changed — its input). Before, nothing did:
        // its own feeds are no input of a round that never read them, and its history asks begin a round only the
        // FIRST time (11-26, v460 k68-erase on fx: newcomer C's first ask began a round whose readers predated C's
        // join; it ended listing A alone, C's asks pending, and C's re-asks begin nothing).
        let before = bag_named(h, &r.member, &r.space);
        // (…and NOT READ by this round: one its readers held — the list as last read whole, a member just put out of it —
        // was read, and is no reason to run again: `readers`.)
        let read = roster_kept(h, &r.member, &r.space);
        if named.iter().any(|d| !before.contains(*d) && !read.contains(*d)) {
            // (Run again at once when the round ends — `next_space`; marked too, should it not end.)
            h.set_secret(&[AGAIN, &r.member[..], &r.space[..]].concat(), &[1]);
            mark(h, vec![(r.member, r.space)]);
        }
        let _ = h.set_secret(&[BAG_NAMED, &r.member[..], &r.space[..]].concat(), &serde_json::to_vec(&named).unwrap_or_default());
    }
    // (KEPT only from a WHOLE picture of the list — `picture::keep_roster`, the one judge; WHO THIS READ LISTS FIRST
    // handed to the history step: an asker among them is answered by this round.)
    crate::picture::keep_roster(h, r, &gov);
    Some(gov)
}
/// A space's LIST as this node last read it whole (none yet: empty — its owner is read, and the list widens round by
/// round as its acts name more).
/// ABSENT, DECIDED (`Reading::absent`), per space: the listed tails the node answered NOT THERE, each with what listed
/// it — kept across rounds, so a contract nobody made is not asked again (a 60 s not-found that parks this delegate,
/// every request to it queued behind) until what lists it changes. The newest `ABSENT_KEPT`.
const ABSENT: &[u8] = b"identity_upkeep/absent/";
const ABSENT_KEPT: usize = 256;
pub(crate) fn absent_of<H: Host>(h: &H, space: &[u8; 32]) -> Vec<([u8; 32], [u8; 32])> {
    h.get_secret(&[ABSENT, &space[..]].concat()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
fn keep_absent<H: Host>(h: &mut H, space: &[u8; 32], absent: &[([u8; 32], [u8; 32])]) {
    let from = absent.len().saturating_sub(ABSENT_KEPT);
    let _ = h.set_secret(&[ABSENT, &space[..]].concat(), &bincode::serialize(&absent[from..]).unwrap_or_default());
}
/// The same record for a contract an ACCOUNT lists for itself (its card's `devices` mark → its devices contract,
/// `account_round`): kept under the account's DID in place of a space's id. `listing`: the state's hash of what lists it
/// (`table::listing_hash`). Decided absent: not asked again while that listing is unchanged.
pub(crate) fn decided_absent<H: Host>(h: &H, scope: &[u8; 32], id: &[u8; 32], listing: &[u8; 32]) -> bool {
    absent_of(h, scope).contains(&(*id, *listing))
}
pub(crate) fn decide_absent<H: Host>(h: &mut H, scope: &[u8; 32], id: &[u8; 32], listing: &[u8; 32]) {
    let mut absent = absent_of(h, scope);
    if !absent.contains(&(*id, *listing)) {
        // (One entry per contract: the listing it was decided under replaced.)
        absent.retain(|(x, _)| x != id);
        absent.push((*id, *listing));
        keep_absent(h, scope, &absent);
    }
}
/// A space's read of its members' tables (`Reading::of_members`), what it found absent before remembered.
pub(crate) fn members_read<H: Host>(h: &H, member: &[u8; 32], c: &crate::table::Codes, space: [u8; 32], epochs: std::collections::BTreeMap<u64, [u8; 32]>, dids: &[[u8; 32]], tables: &[&str]) -> (Reading, Vec<Io>) {
    let (mut reading, mut io) = Reading::of_members(c, space, epochs, dids, tables);
    // (FOLLOWED BY INTENT — `door::follows`: a dormant member's contracts are read, not followed.)
    reading.follow = crate::door::follows(h, member);
    if !reading.follow {
        for x in io.iter_mut() {
            if let Io::Get { subscribe, .. } = x {
                *subscribe = false;
            }
        }
    }
    reading.absent = absent_of(h, &space);
    // (Each member's devices contract decided absent, kept under the ACCOUNT — `decide_absent`.)
    reading.devices_absent = dids.iter().flat_map(|d| absent_of(h, d).into_iter().map(move |(id, l)| (*d, id, l))).collect();
    // (The generation written with: the identity's writing mark — never the newest one held.)
    reading.writing = identity::latest_epoch(h, member, space);
    (reading, io)
}
/// An answer to a read (`Reading::got`); what it found absent kept.
pub(crate) fn read_got<H: Host>(h: &mut H, reading: &mut Reading, space: &[u8; 32], c: &crate::table::Codes, id: [u8; 32], state: Option<Vec<u8>>) -> Vec<Io> {
    // (A STEP THIS ROUND's EVIDENCE NAMED, X short of it: read from its copy — `versioned::read`.)
    let state = crate::versioned::read(h, &id, state);
    let n = reading.absent.len();
    // (The members' devices decided absent AS KEPT NOW — another round, the account's own or another space's, may have
    // decided one since this read began.)
    reading.devices_absent = reading.resolving_dids().iter().flat_map(|d| absent_of(h, d).into_iter().map(move |(id, l)| (*d, id, l))).collect();
    let d = reading.devices_absent.len();
    let io = reading.got(c, id, state);
    // (A LISTED tail answered NOT THERE is DECIDED ABSENT at once — a listing names only what is made, §2 R5 — and
    // asked again only when what lists it changes: one GET per listing state.)
    // NEVER A TAIL THIS IDENTITY SIGNED A STEP OF: a feed this node makes is LISTED FIRST (`write::rows` — its catalog's
    // step, then the feed's first PUT), so a round reading between the two finds it listed and not there; decided absent
    // under that listing, which its PUT never changes, every later read answered "absent" — its own feed read at seq 0
    // below the step its identity signed, the round short for `WRITE_OUT` wake-ups and then written past (live k88-join-
    // kick and k90-kick-closed on 70109b6: B's and C's nodes, right after "1 binding(s) written (#68)").
    #[cfg(test)]
    let own_absent_kept = NO_OWN_UNABSENT.with(|f| f.get());
    #[cfg(not(test))]
    let own_absent_kept = false;
    if !own_absent_kept && reading.absent.len() > n {
        let fresh: Vec<([u8; 32], [u8; 32])> = reading.absent.split_off(n);
        for (x, l) in fresh {
            let signed = reading.params_of(c.tail, &x).is_some_and(|p| identity::signed_seq(h, &p).is_some());
            if !signed {
                reading.absent.push((x, l));
            }
        }
    }
    // …AND NEVER ONE TAKEN FOR ABSENT FROM AN EARLIER DECISION, this identity having signed a step of it since — the
    // same rule, at the read that CONSULTS the decision (`Reading::signed_since_absent`): asked again.
    #[cfg(test)]
    let reask = !NO_SIGNED_REASK.with(|f| f.get());
    #[cfg(not(test))]
    let reask = true;
    let mut io = io;
    let before = reading.absent.len();
    if reask {
        io.extend(reading.signed_since_absent(c.tail, n, |p| identity::signed_seq(h, p).is_some()));
    }
    if reading.absent.len() != n || reading.absent.len() != before {
        keep_absent(h, space, &reading.absent);
    }
    for (did, dev, listing) in reading.devices_absent[d..].to_vec() {
        decide_absent(h, &did, &dev, &listing);
    }
    io
}
/// Whether this space's round NAMED AN ACCOUNT IT DID NOT READ (`governance`: its writers bag names one for the first
/// time) — its round runs again at once (`next_space`), reading it. Until then its list is SHORT for the keys: that
/// account's acts are unread, and an add naming one of them is a missing input (`keys_round`).
pub(crate) fn named_unread<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> bool {
    h.get_secret(&[AGAIN, &member[..], &space[..]].concat()).is_some_and(|b| b == [1])
}
/// This space's round RUN AGAIN as it ends (`next_space`), marked too should it not end — its picture short of a reader
/// it now names (`picture::space`).
pub(crate) fn again<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32]) {
    h.set_secret(&[AGAIN, &member[..], &space[..]].concat(), &[1]);
    mark(h, vec![(*member, *space)]);
}
/// The wake-up a space's round last asked cards at (`member ‖ space`).
const CARDS_AT: &[u8] = b"identity_upkeep/cards-at/";
/// The accounts a space's writers bag NAMED at the last read that its list did not (`Reading::bag_dids`): read next round.
const BAG_NAMED: &[u8] = b"identity_upkeep/bag-named/";
/// A space whose round named an account it did not read: its round again as this one ends (`next_space`).
const AGAIN: &[u8] = b"identity_upkeep/again/";
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (live k88/k90 on 70109b6): a feed this identity signed a step of, read listed and not
    /// there, decided absent like any other.
    pub(crate) static NO_OWN_UNABSENT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (sim first-salt-kick seed 94): a feed decided absent BEFORE this identity signed a step of it
    /// stays absent after — taken from the decision, never asked again.
    pub(crate) static NO_SIGNED_REASK: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (sim first-salt seed 131): a first salt asked during the running round of that same space is
    /// not marked — the round, its read begun without `files`, ends and nothing runs it again.
    pub(crate) static NO_SALT_RERUN: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
#[cfg(test)]
pub(crate) fn bag_named_for_tests<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], named: &[String]) {
    let _ = h.set_secret(&[BAG_NAMED, &member[..], &space[..]].concat(), &serde_json::to_vec(named).unwrap_or_default());
}
pub(crate) fn bag_named<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> Vec<String> {
    h.get_secret(&[BAG_NAMED, &member[..], &space[..]].concat()).and_then(|v| serde_json::from_slice(&v).ok()).unwrap_or_default()
}
const ROSTER: &[u8] = b"identity_upkeep/roster/";
pub(crate) fn roster_key(member: &[u8; 32], space: &[u8; 32]) -> Vec<u8> {
    [ROSTER, &member[..], &space[..]].concat()
}
pub(crate) fn roster_kept<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> Vec<String> {
    h.get_secret(&roster_key(member, space)).and_then(|v| serde_json::from_slice(&v).ok()).unwrap_or_default()
}

/// A WAKE-UP: a stuck round dropped (said why); else, none running, the next member's round begun (each in turn).
pub fn woke<H: Host>(h: &mut H, now_ms: u64) -> Vec<Io> {
    let _ = now_ms;
    if let Some(r) = round(h) {
        if running(h) {
            // A ROUND WAITING ON THE NETWORK GIVES WAY (FOUNDATION §3 R7): not moved since the last wake-up, its space goes
            // to the END of the pass and the next space begins now — its asks stay out at the door, so when the pass comes
            // back to it they answer from the door's copies. Once a pass (a second wait is a stall, below). (11-03, row 39:
            // one round waiting on a lookup held the pass 3 wake-ups, and a newcomer's space never got its turn.)
            let w = identity::upkeep_wakeups(h);
            if r.moved < w && !gave_way(h).contains(&r.space) {
                let Some(c) = Held::of(h) else { return Vec::new() };
                let mut gw = gave_way(h);
                gw.push(r.space);
                h.set_secret(GAVE_WAY, &bincode::serialize(&gw).expect("ids encode"));
                let line = format!("gave way [{}]: waiting on the network ({}) — the pass goes on, back to it at its end", hex(&r.space[..6]), r.reading.waiting_for(&|id| crate::door::entry_said(h, id)));
                identity::upkeep_trace(h, &[line]);
                let mut r = r;
                r.rest.push(r.space);
                return next_space(h, &c, r);
            }
            return Vec::new();
        }
        let at = match &r.step {
            Step::Acts => format!("the space's acts never answered whole ({})", r.reading.waiting_for(&|id| crate::door::entry_said(h, id))),
            Step::Keys { .. } => "a key operation's write never answered".into(),
            Step::KeyFileRead { .. } => "a key operation's file never answered".into(),
            Step::KeyFileWrite { .. } => "a key operation's file was never stored".into(),
            Step::ListFiles => "the space's files never answered".into(),
            Step::TableRead { table, .. } => format!("its {table} never answered"),
        };
        // A ROUND STALLED ON A READ RUNS AGAIN (G2c sim, 11-28: a read whose answer never came stalled the round; dropped,
        // its space was marked by nothing — its inputs had not changed — so it never ran again: a kicked member never
        // taken out, a member added never given the generation). Marked: the next pass reads it again, the door asking
        // anew what it let go. (A round stalled on its own WRITE is not: run again while that write is still out, it
        // decides on its feed without it and its write — past the identity's fork guard, `write::signed_with` — drops
        // the rows the first one carried. That write's landing is a change: it begins the round itself.)
        // …nor is one whose tail step was NEVER SENT: stalled on a flush's tree blocks (`blocks`) or a large operation's
        // file — nothing of it lands, so nothing would begin it again (G2c phase 2, sim long-feed seeds 439/617/728 at
        // 1000 seeds: A's round adding B and C stalled on its flush's blocks, never ran again, and A never held the
        // generation the others went on to).
        let on_read = matches!(r.step, Step::Acts | Step::ListFiles | Step::KeyFileRead { .. } | Step::TableRead { .. } | Step::Keys { blocks: true, .. } | Step::KeyFileWrite { .. });
        followed(h, &r.member, &r.space, craftworks_rules::steps::STALLED, &format!("{}: the round stalled — {at}: dropped{}", hex(&r.space[..6]), if on_read { ", its space marked" } else { "" }));
        // (ITS WRITE's LANDING BEGINS IT — as said above: so the contracts it waits on are among the space's INPUTS, which
        // a change begins the round by (`notified_by`). G2c 3c/3d.6, sim long-feed seed 9: A's round gave way, then
        // stalled on its key change's write; its inputs kept were the gave-way round's (cards and key logs only), the
        // write's landing and B's next key change both began nothing, and A never held the generation B went on to.)
        if let Step::Keys { waiting, .. } = &r.step {
            let mut ins = inputs_of(h, &r.member, &r.space);
            let n = ins.len();
            ins.extend(waiting.iter().filter(|id| !ins.contains(id)).copied().collect::<Vec<_>>());
            if ins.len() != n {
                h.set_secret(&inputs_key(&r.member, &r.space), &bincode::serialize(&ins).expect("ids encode"));
            }
        }
        keep(h, None);
        if on_read {
            mark(h, vec![(r.member, r.space)]);
        }
    }
    // (…and a standing wait's space whose turn came: judged again — `stand`.)
    stands_due(h);
    // (Something changed, or none ever ran here: a pass. Else nothing — no sweep on the clock.)
    let ran = h.get_secret(PASS_AT).is_some_and(|b| !b.is_empty());
    let changed = h.get_secret(CHANGED).is_some_and(|b| b == [1]) || !marked(h, DIRTY).is_empty();
    if changed || !ran {
        return new_pass(h);
    }
    Vec::new()
}

/// A DECISION's INPUT ANSWERED (`versioned::answered`, an asker's listing read from its copy): the spaces it marked run
/// NOW when no round is there — a pass of the marked, as a wake-up begins it — never a wake-up later. A running round
/// sees the change itself (`notified_by` marks it; the next pass runs the marked).
pub fn pass_now<H: Host>(h: &mut H) -> Vec<Io> {
    let dirty = marked(h, DIRTY);
    if dirty.is_empty() {
        return Vec::new();
    }
    let Some(r) = round(h) else { return new_pass(h) };
    // A ROUND THERE (running or stuck, the wake-up's to go on with or drop — `woke`'s stall rule) — but A SPACE WHOSE
    // ROUND GAVE WAY this pass, marked now by the input it waited on, is RESUMED in this run: the round there set aside
    // (nothing of it written: `Step::Acts`), its spaces marked, and a pass of the marked begun with that space first —
    // reading the door's copies, the input just come among them. (Live k68 r1 on f43dc69, 12-19, fx: the space's round
    // gave way at w50 and was begun again, still waiting; C's listing came at w51 — "read from its copy" — and nothing
    // ran: the round there read the bag before it, and the space waited for the next wake-up's pass.)
    // (12-22, owner: AN ARRIVAL CONTINUES A RUNNING ROUND IN ITS RUN — a round never needs a wake-up to give way. Live
    // k68 on a96c5da, fx: C's ask opened 15 s after its join, the space's round there still running — nothing ran
    // until w9's wake-up made it give way.)
    let Some((member, space)) = resumes(h, &r, &dirty) else { return Vec::new() };
    // (THE SAME SPACE's ROUND BEGUN AGAIN AND AGAIN, a time apart that grows: in a space of a long history, four nodes
    // answering each other's asks move its work list every few seconds, and each move began the round's reading afresh — it
    // never ended while they went on. 28 and 29 Dec 2026, private nodes: a newcomer's keys after 35 restarts (127 s;
    // with 2: 42 s), first saves 3 to 6 minutes after four moves. The mark stays: the round there reads to its end and
    // the marked run then, or this one is set aside by the first call past the time.)
    if r.space == space && !gave_way(h).contains(&space) && !may_restart(h, &member, &space, crate::door::now_ms()) {
        return Vec::new();
    }
    identity::upkeep_trace(h, &[format!("resumed [{}]: an input it waits on came — the round there set aside, run now", hex(&space[..6]))]);
    mark(h, std::iter::once((r.member, r.space)).chain(r.rest.iter().map(|s| (r.member, *s))).collect());
    // (…and THE PASS SET ASIDE CARRIED WHOLE: every member it had not served yet, its spaces this pass covered, marked
    // for the new one — never dropped. 12-22, runs driven by arrivals (`node`: every answer, notification and write's
    // answer runs `pass_now`): a resume between two members of a pass began a new one over the marked alone, and the
    // members after it lost their turn — the cost gate at 20 accounts: space 3.1's own key change, answered, never read
    // back in its landing's check until the next change came.)
    mark(h, unserved(h, &r.member));
    keep(h, None);
    pass_from(h, Some((member, space)))
}
/// The last space whose running round was set aside for its own mark: `(member, space, when, how many in a row)`.
const RESTARTED: &[u8] = b"identity_upkeep/restarted";
type Restarted = ([u8; 32], [u8; 32], u64, u32);
/// In a row: none of these ms went by without one.
const RESTART_ROW_MS: u64 = 60_000;
/// A restart `now`, `last` the one before: `(allowed, how many in a row with it)`. The first two at once — an arrival
/// continues a running round in its run —, then 2, 4, 8, 16 s after the one before.
fn restart_after(last: Option<(u64, u32)>, now: u64) -> (bool, u32) {
    match last {
        Some((at, n)) if now >= at && now - at < RESTART_ROW_MS => (n < 2 || now - at >= 1_000 << (n - 1).min(4), n + 1),
        _ => (true, 1),
    }
}
fn may_restart<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], now: u64) -> bool {
    // (No clock: as it was.)
    if now == 0 {
        return true;
    }
    let last: Option<Restarted> = h.get_secret(RESTARTED).and_then(|b| bincode::deserialize(&b).ok());
    let (yes, n) = restart_after(last.filter(|l| l.0 == *member && l.1 == *space).map(|l| (l.2, l.3)), now);
    if yes {
        h.set_secret(RESTARTED, &bincode::serialize(&(*member, *space, now, n)).expect("numbers encode"));
    }
    yes
}
#[cfg(test)]
mod restart_tests {
    /// A list that moves every second: the round is begun again further and further apart, and at once after a quiet minute.
    #[test]
    fn a_round_is_begun_again_ever_further_apart() {
        let (mut last, mut at) = (None, Vec::new());
        for now in (1_000..=61_000).step_by(1_000) {
            let (yes, n) = super::restart_after(last, now);
            if yes {
                last = Some((now, n));
                at.push(now / 1_000);
            }
        }
        assert_eq!(at, [1, 2, 4, 8, 16, 32, 48], "never more than 16 s held");
        assert!(super::restart_after(Some((48_000, 7)), 109_000).0, "quiet for a minute: at once");
        assert_eq!(super::restart_after(Some((48_000, 7)), 109_000).1, 1);
        assert!(super::restart_after(Some((48_000, 7)), 5_000).0, "a clock gone back: at once");
    }
}
/// The (member, space)s the pass now running has not served yet — besides `running`'s own round: each member not in
/// `PASS_DONE`, its spaces the pass covers (`PASS_ONLY`, or all in a whole pass).
fn unserved<H: Host>(h: &H, running: &[u8; 32]) -> Marked {
    #[cfg(test)]
    if NO_CARRY_PASS.with(|f| f.get()) {
        return Vec::new();
    }
    let done: Vec<[u8; 32]> = h.get_secret(PASS_DONE).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let only: Option<Marked> = h.get_secret(PASS_ONLY).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok());
    let mut out = Vec::new();
    for m in identity::upkeep_members(h) {
        if m == *running || done.contains(&m) {
            continue;
        }
        for sp in identity::upkeep_mandate(h, &m).map(|(_, s)| s).unwrap_or_default() {
            if only.as_ref().is_none_or(|o| o.contains(&(m, sp.space))) {
                out.push((m, sp.space));
            }
        }
    }
    out
}
/// The MARKED space resumed now (`pass_now`) while the round there has written nothing (`Step::Acts`, still reading):
/// `r`'s own or one in its `rest` first, else any member's. (`GAVE_WAY_ONLY`, the control: only one whose round gave
/// way this pass — the rule before 12-22.)
fn resumes<H: Host>(h: &H, r: &Round, dirty: &Marked) -> Option<([u8; 32], [u8; 32])> {
    #[cfg(test)]
    if NO_RESUME.with(|f| f.get()) {
        return None;
    }
    if !matches!(r.step, Step::Acts) {
        return None;
    }
    #[cfg(test)]
    if GAVE_WAY_ONLY.with(|f| f.get()) {
        let gw = gave_way(h);
        return dirty.iter().find(|(m, s)| *m == r.member && gw.contains(s) && (r.space == *s || r.rest.contains(s))).copied();
    }
    let _ = h;
    dirty.iter().find(|(m, s)| *m == r.member && (r.space == *s || r.rest.contains(s))).or_else(|| dirty.first()).copied()
}
/// Whether the follower's round waits on an answer of `id` now (its read: `Reading::wants`) — the controls' old rule
/// (`node::batches`).
#[cfg(test)]
pub(crate) fn waits_on<H: Host>(h: &H, id: &[u8; 32]) -> bool {
    round(h).is_some_and(|r| matches!(r.step, Step::Acts | Step::ListFiles | Step::TableRead { .. }) && r.reading.wants(id))
}

#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (f43dc69's rule): a round there, `pass_now` does nothing — a gave-way space waits for the
    /// pass to come back to it, or the next wake-up's.
    pub(crate) static NO_RESUME: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (the resume before 12-22): a pass set aside by a resume drops the members it had not served.
    pub(crate) static NO_CARRY_PASS: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (the resume before 12-22): only a space whose round GAVE WAY — at a wake-up — is resumed.
    pub(crate) static GAVE_WAY_ONLY: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// A PAGE ASKED (`Request::FollowNow`): a round begun now when none is running (a running one sees the change itself).
pub fn now<H: Host>(h: &mut H, member: [u8; 32], now_ms: u64) -> Vec<Io> {
    let _ = now_ms;
    // ITS OWN round running: left to go on. ANOTHER member's: set aside — a page asking is this person waiting on
    // their own space now (a household's node, fx 10-17: one slow member's rounds kept another's removal out for
    // minutes); the other's round begins again at a later wake-up.
    if running(h) && round(h).is_some_and(|r| r.member == member) {
        return Vec::new();
    }
    keep(h, None);
    // THIS member's round (the one whose page asked) — never the next in turn.
    let Some(c) = Held::of(h) else { return Vec::new() };
    let Some((me, spaces)) = identity::upkeep_mandate(h, &member) else { return Vec::new() };
    let all: Vec<[u8; 32]> = spaces.iter().map(|m| m.space).collect();
    let w = identity::upkeep_wakeups(h);
    identity::upkeep_set_round_at(h, &member, w);
    identity::upkeep_set_next(h, &member, 0);
    begin(h, &c, member, me, all)
}
/// A SPACE's KEYS CAME IN (a history answer kept by this node — `history_round::kept_history`): a round of that space
/// still READING ITS ACTS is set aside and the space marked, so the next pass reads with them. A round's reading is
/// opened with the epochs held when it BEGAN (`begin` → `readers`), and a table sealed with one kept after reads "no key
/// here" to the round's end. (12-13, live k90-kick-closed run 1 on d547f8c: C's node kept 2 epochs of the space at w197,
/// and the same run's round decided "the list read SHORT (… epoch 73503496: no key here; held none)"; C placed at w199.)
/// Only at `Step::Acts` — nothing of the round written yet (a round set aside past its own write decides again without
/// it: `woke`'s stall rule).
pub(crate) fn keys_came<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32]) {
    #[cfg(test)]
    if NO_KEYS_CAME.with(|f| f.get()) {
        return;
    }
    if let Some(r) = round(h).filter(|r| r.member == *member && r.space == *space && matches!(r.step, Step::Acts)) {
        identity::upkeep_trace(h, &[format!("keys came [{}]: its round reading the acts set aside — read again with them", hex(&space[..6]))]);
        mark(h, std::iter::once((r.member, r.space)).chain(r.rest.iter().map(|s| (r.member, *s))).collect());
        keep(h, None);
        return;
    }
    mark(h, vec![(*member, *space)]);
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL: a history answer kept leaves the space's round as it is (before 12-13).
    pub(crate) static NO_KEYS_CAME: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// (Tests: the round running now — its member and space.)
#[cfg(test)]
pub(crate) fn round_now<H: Host>(h: &H) -> Option<([u8; 32], [u8; 32])> {
    round(h).map(|r| (r.member, r.space))
}
/// (Tests: the spaces marked for the next pass.)
#[cfg(test)]
pub(crate) fn marked_now<H: Host>(h: &H) -> Marked {
    marked(h, DIRTY)
}
/// A round RUNNING (not `stuck`): left to go on.
fn running<H: Host>(h: &H) -> bool {
    round(h).is_some_and(|r| !stuck(h, r.moved, r.moved_ms, &|id| r.reading.wants(id) || matches!(&r.step, Step::Keys { waiting, .. } if waiting.contains(id))))
}
/// A ROUND STUCK — every round of the node's (this one, the re-key's, the reads'), one rule (R3): its reads ASKED and
/// unanswered — not moved for `STUCK` wake-ups since it last moved or its latest read went out, or for `STUCK_MS` of
/// the node's time — by TIME too, never only by wake-ups (which may not come: I2). A read still BEHIND THE CAP
/// (`duty::CAP`: WANTED or queued, `door::waited`) is not asked yet: its round WAITS, it is not stuck. `moved`: the
/// wake-up count when it last moved; `moved_ms`: the node's time then; `waits`: the reads it waits on.
pub fn stuck<H: Host>(h: &H, moved: u64, moved_ms: u64, waits: &dyn Fn(&[u8; 32]) -> bool) -> bool {
    let (behind, asked) = crate::door::waited(h, waits);
    if behind || crate::door::unpublished::holds_up(h, waits) {
        return false;
    }
    let now = identity::upkeep_now_ms(h);
    identity::upkeep_wakeups(h).saturating_sub(moved.max(asked)) >= STUCK || asked <= moved && now.saturating_sub(moved_ms) >= STUCK_MS
}
/// A round not moved for this long (the node's time) is stalled.
const STUCK_MS: u64 = 3 * 60 * 1000;

/// The next member's round (each person in turn), over every space of theirs — each member ONCE a pass (one served in
/// this pass already is passed over: `next_space` goes on to the next as each finishes).
fn start<H: Host>(h: &mut H) -> Vec<Io> {
    let Some(c) = Held::of(h) else { return Vec::new() };
    let w = identity::upkeep_wakeups(h);
    let members = identity::upkeep_members(h);
    let mut done: Vec<[u8; 32]> = h.get_secret(PASS_DONE).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let last = h.get_secret(LAST_SERVED).and_then(|b| <[u8; 32]>::try_from(b.as_slice()).ok());
    let from = last.and_then(|l| members.iter().position(|m| *m == l)).map_or(0, |i| i + 1);
    // (This pass's spaces: every one in a whole pass, else only the marked — `PASS_ONLY`. A member with none marked is
    // passed over before anything is written: the cost gate, R7 — PASS_DONE was written for every member walked past.)
    let only: Option<Marked> = h.get_secret(PASS_ONLY).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok());
    for member in members.iter().cycle().skip(from).take(members.len()).copied() {
        if done.contains(&member) || only.as_ref().is_some_and(|o| !o.iter().any(|(m, _)| *m == member)) {
            continue;
        }
        done.push(member);
        h.set_secret(PASS_DONE, &bincode::serialize(&done).expect("ids encode"));
        let Some((me, spaces)) = identity::upkeep_mandate(h, &member) else { continue };
        let all: Vec<[u8; 32]> = spaces.iter().map(|m| m.space).filter(|s| only.as_ref().is_none_or(|o| o.contains(&(member, *s)))).collect();
        if all.is_empty() {
            continue;
        }
        h.set_secret(LAST_SERVED, &member);
        identity::upkeep_set_round_at(h, &member, w);
        identity::upkeep_set_next(h, &member, 0);
        let io = begin(h, &c, member, me, all);
        if !io.is_empty() {
            return io;
        }
    }
    Vec::new()
}

/// An ANSWER from the network: to EVERY round that asked for it (the re-key round and this one run side by side and
/// read the same space — its writers bag, its members' devices: fx 10-17, an answer given to the re-key round alone left
/// this one waiting with nothing asked, until it was dropped as stalled). What to send next.
pub fn replied<H: Host>(h: &mut H, reply: Reply, now_ms: u64) -> Vec<Io> {
    let id = match &reply {
        Reply::Got { id, .. } | Reply::Put { id, .. } | Reply::Updated { id, .. } => *id,
    };
    let mut io = if crate::rekey_round::wants(h, &id) { crate::rekey_round::replied(h, reply.clone(), now_ms) } else { Vec::new() };
    io.extend(follow_replied(h, reply, now_ms));
    io
}

fn follow_replied<H: Host>(h: &mut H, reply: Reply, now_ms: u64) -> Vec<Io> {
    if landed(h, &reply, now_ms) {
        return Vec::new();
    }
    let Some(mut r) = round(h) else { return Vec::new() };
    let Some(c) = Held::of(h) else { return Vec::new() };
    let Some(m) = mandate(h, &r) else {
        keep(h, None);
        return Vec::new();
    };
    r.moved = identity::upkeep_wakeups(h);
    r.moved_ms = now_ms;
    let member = r.member;
    match (r.step.clone(), reply) {
        (Step::Acts, Reply::Got { id, state }) => {
            if !r.reading.wants(&id) {
                return Vec::new();
            }
            if !r.inputs.contains(&id) {
                r.inputs.push(id);
            }
            let io = read_got(h, &mut r.reading, &r.space, &c.codes(), id, state);
            if !r.reading.done() {
                keep(h, Some(&r));
                return io;
            }
            #[cfg(test)]
            if std::env::var("SIM_TRACE").is_ok() {
                eprintln!("read done by {} at w{}: {} (absent {})", hex(&member[..4]), identity::upkeep_wakeups(h), r.reading.jobs_said(), r.reading.absent.len());
            }
            // A SPACE WITH A BEEKEM TREE (its operations in `pub-keyops`): kept to the list here (K5), not by MLS — and A
            // SPACE MADE A MOMENT AGO, its key operations read WHOLE and empty on its OWNER's node: no tree YET, the owner
            // makes it (`decide::create`, the creator's alone — G2c 3b: space.js's create asked its page to make it, and
            // a read of no operation was "not migrated" here; the page makes none now). A read with a feed unread is no
            // proof there is none (one root: 10-19). A space from before K8.6 holds its MLS epochs here: not migrated,
            // never a new space (`an_mls_era_space_is_not_followed`).
            let new_space = m.owner == r.me && r.reading.no_epochs() && r.reading.table_whole("pub-keyops") && r.reading.feeds_unread.is_empty();
            if !r.reading.rows("pub-keyops").is_empty() || new_space {
                if r.by_list {
                    return keys_round::reconcile(h, &c, r, &m, now_ms);
                }
                // THE CARDS STILL NEEDED: the accounts listed now whose member this node has not learned (kept per space:
                // `keys_round::known`) — at most CARDS_A_ROUND, the rest next round; this read's tables kept. (Not
                // everyone the list ever named, every round: fx 10-18, past the node's per-round cap, and on the live
                // network the delegate out of time — the page's requests unanswered.)
                let Some(gov) = governance(h, &r, now_ms) else { return next_space(h, &c, r) };
                let known = keys_round::known(h, &r.member, &r.space);
                let first = keys_round::first(h, &r.member, &r.space);
                // WHOSE CARDS (`gov::check_dids`, the page's too): the listed, the owner, everyone an act moved — read
                // through the door (a card learned is held and followed: no GET), this round, on a change (R7).
                let mut want: Vec<String> = craftworks_gov::check_dids(&gov.roster.iter().cloned().collect::<Vec<_>>(), &m.owner, &gov.counted).into_iter().filter(|d| !r.reading.beekem.iter().any(|(k, ..)| k == d)).collect();
                // (Those an operation waits on first, then never learned, then the longest ago: a re-read never holds
                // back a new member.)
                want.sort_by_key(|d| (!first.contains(d), known.iter().find(|k| k.0 == *d).map_or(0, |k| k.3 + 1)));
                want.truncate(keys_round::CARDS_A_ROUND);
                // (ONE ROUND OF CARDS A WAKE-UP per space: a round run again at once — `again`, a reader it lacked — asks
                // none; the rest are the next wake-up's — `k5_cards_a_round_are_bounded`, the duty budget.)
                let at = [CARDS_AT, &r.member[..], &r.space[..]].concat();
                let w_now = identity::upkeep_wakeups(h).to_le_bytes();
                if h.get_secret(&at).is_some_and(|b| b == w_now) {
                    want.clear();
                } else if !want.is_empty() {
                    h.set_secret(&at, &w_now);
                }
                let want: Vec<[u8; 32]> = want.iter().filter_map(|d| craftworks_account::did_bytes(d)).collect();
                r.by_list = true;
                if want.is_empty() {
                    return keys_round::reconcile(h, &c, r, &m, now_ms);
                }
                let io = r.reading.cards_of(&c.codes(), &want);
                keep(h, Some(&r));
                return io;
            }
            // A BEEKEM SPACE whose key operations read EMPTY (its feeds not found, or not answered): its operations did not
            // read — never taken for an MLS space (10-18, live: a node's round went to the MLS catch-up of a BeeKEM space
            // at epoch 149, whose log nobody writes, and stalled 33 times). Said with what the read noted; next round.
            if r.reading.holds_generation() {
                let notes = if r.reading.feeds_unread.is_empty() { "no feed noted".to_string() } else { r.reading.feeds_unread.iter().map(|(t, w)| format!("{t} of {w}")).collect::<Vec<_>>().join("; ") };
                followed(h, &member, &r.space, craftworks_rules::steps::KEYS_OPS_UNREAD, &format!("{}: its key operations read empty though it holds a BeeKEM generation ({notes}): not followed this round", m.name));
                return next_space(h, &c, r);
            }
            // NO TREE AT ALL: an MLS-era space, not migrated — not followed (no MLS catch-up: K8.6); the page hides it.
            followed(h, &member, &r.space, craftworks_rules::steps::NOT_MIGRATED, &format!("{}: no BeeKEM tree (not migrated): not followed", m.name));
            next_space(h, &c, r)
        }
        (Step::Keys { table, rows, mut waiting, blocks }, Reply::Put { id, ok } | Reply::Updated { id, ok }) if waiting.contains(&id) => {
            waiting.retain(|w| *w != id);
            if !ok {
                followed(h, &member, &r.space, craftworks_rules::steps::KEYS_REFUSED, &format!("{}: a key operation's write was refused: the next round reads again", m.name));
                // (…and there IS a next round: its space marked — G2c sim, 11-28: a write refused because its page wrote
                // the same feed first marked nothing, and the node never read that write, never holding its generation.)
                mark(h, vec![(r.member, r.space)]);
                return next_space(h, &c, r);
            }
            if !waiting.is_empty() {
                r.step = Step::Keys { table, rows, waiting, blocks };
                keep(h, Some(&r));
                return Vec::new();
            }
            if !rows.is_empty() {
                return keys_round::write(h, &c, r, &m, &table, rows, blocks);
            }
            if table == "departed" || table == "pub-departed" {
                keys_round::departed_written(h, &r.member, &r.space, &table);
            }
            // (The space's `files` written — its first salt, G2c 4a: its files round run on it, a removal's salt due from
            // it — sim first-salt-kick seed 5: the remover's node wrote the first salt after its removal, and nothing ran
            // its files round again: no removal's salt at rest.)
            if table == "files" {
                crate::rekey_round::clean_now(h, &r.member, &r.space, true);
            }
            // Its operations written: the files written for them listed in the space's `files` table (as a page's put).
            if table == "pub-keyops" && !r.listing.is_empty() {
                return keys_round::list_files(h, &c, r, &m);
            }
            then_next(h, &c, r)
        }
        (Step::KeyFileRead { .. }, Reply::Got { id, state }) => keys_round::file_got(h, &c, r, &m, id, state, now_ms),
        (Step::KeyFileWrite { .. }, Reply::Put { id, ok } | Reply::Updated { id, ok }) => keys_round::file_put(h, &c, r, &m, id, ok, now_ms),
        (Step::ListFiles, Reply::Got { id, state }) => {
            if !r.reading.wants(&id) {
                return Vec::new();
            }
            if !r.inputs.contains(&id) {
                r.inputs.push(id);
            }
            let io = read_got(h, &mut r.reading, &r.space, &c.codes(), id, state);
            if !r.reading.done() {
                keep(h, Some(&r));
                return io;
            }
            let rows = std::mem::take(&mut r.listing);
            keys_round::write(h, &c, r, &m, "files", rows, false)
        }
        (Step::TableRead { table, rows }, Reply::Got { id, state }) => {
            if !r.reading.wants(&id) {
                return Vec::new();
            }
            let io = read_got(h, &mut r.reading, &r.space, &c.codes(), id, state);
            if !r.reading.done() {
                keep(h, Some(&r));
                return io;
            }
            keys_round::write(h, &c, r, &m, &table, rows, false)
        }
        // R2 (FOUNDATION "The node's rounds"): an answer this step did not ask for — late, duplicated, the wrong kind —
        // moves nothing and is kept nowhere. Every (state, answer) cell is named: the table is the compiler's to check.
        (Step::Acts | Step::KeyFileRead { .. } | Step::ListFiles | Step::TableRead { .. }, Reply::Put { .. } | Reply::Updated { .. })
        | (Step::Keys { .. } | Step::KeyFileWrite { .. }, Reply::Got { .. })
        | (Step::Keys { .. }, Reply::Put { .. } | Reply::Updated { .. }) => Vec::new(),
    }
}

#[cfg(test)]
mod running_mark_tests {
    //! A CHANGE TO WHAT THE RUNNING ROUND READ MARKS ITS SPACE (G2c 3c/3d.7, sim deep-card seed 45 at 1000 seeds).
    use super::*;
    use crate::testnet::{SEALED, TAIL};

    /// The space's kept inputs lack X (its last ended round gave way: cards and key logs only); the round RUNNING now
    /// read X — a change to X notified now marks the space: its round runs again on the state after. CONTROLS: a
    /// contract the running round did not read (and none kept) marks nothing. NEGATIVE CONTROL (`NO_RUNNING_MARK`,
    /// 8476bff's rule: kept inputs only): nothing marked — the change is lost, the space never runs again.
    #[test]
    fn a_change_to_a_contract_the_running_round_read_marks_its_space() {
        let mut h = crate::testhost::Map::default();
        for (k, v) in [(identity::UPKEEP_TAIL, TAIL), (identity::UPKEEP_BAG, crate::testnet::BAG), (identity::UPKEEP_SEALED, SEALED), (identity::UPKEEP_PIECE, crate::testnet::PIECE)] {
            h.set_secret(k, v);
        }
        h.set_secret(identity::UPKEEP_BLOCK, &contract_keys::code_hash(crate::testnet::BLOCK));
        h.set_secret(identity::UPKEEP_DEVICES, &contract_keys::code_hash(crate::testnet::DEVICES));
        h.set_secret(identity::UPKEEP_IDLOG, &contract_keys::code_hash(crate::testnet::IDLOG));
        let c = Held::of(&h).expect("codes held");
        let (member, space, bag, other) = ([0xA1u8; 32], [0x5Au8; 32], [0xBAu8; 32], [0x0Cu8; 32]);
        keep_inputs_for_tests(&mut h, &member, &space, &[[0x11; 32]]);
        let (reading, _) = members_read(&h, &member, &c.codes(), space, std::collections::BTreeMap::new(), &[], &["acts"]);
        let r = Round { member, me: String::new(), space, rest: Vec::new(), reading, step: Step::Acts, moved_ms: 0, moved: 0, by_list: false, files_unread: Vec::new(), listing: Vec::new(), inputs: vec![bag], then: Vec::new() };
        keep(&mut h, Some(&r));
        notified_by(&mut h, &other);
        assert_eq!(dirty_for_tests(&h), Vec::new(), "control: a contract the running round did not read — nothing");
        NO_RUNNING_MARK.with(|f| f.set(true));
        notified_by(&mut h, &bag);
        let old = dirty_for_tests(&h);
        NO_RUNNING_MARK.with(|f| f.set(false));
        assert_eq!(old, Vec::new(), "negative control: 8476bff's rule marks nothing — the change after the read is lost");
        notified_by(&mut h, &bag);
        assert_eq!(dirty_for_tests(&h), vec![(member, space)], "the change after the running round's read marks its space");
    }

    /// A KEY CHANGE's WRITES ANSWERED ONE BY ONE: an answer that is not the last takes its contract off beside the round
    /// (`OUT`) — the round's own bytes, every feed it read, are not written; the round reads as if it had been. A
    /// contract it does not wait on changes nothing; a round kept anew says its own. CONTROL (`NO_OUT`): each writes it.
    #[test]
    fn an_answer_that_is_not_the_last_does_not_write_the_round() {
        let mut h = crate::testhost::Map::default();
        for (k, v) in [(identity::UPKEEP_TAIL, TAIL), (identity::UPKEEP_BAG, crate::testnet::BAG), (identity::UPKEEP_SEALED, SEALED), (identity::UPKEEP_PIECE, crate::testnet::PIECE)] {
            h.set_secret(k, v);
        }
        let c = Held::of(&h).expect("codes held");
        let (member, space, ids) = ([0xA1u8; 32], [0x5Au8; 32], [[1u8; 32], [2; 32], [3; 32]]);
        let (reading, _) = members_read(&h, &member, &c.codes(), space, std::collections::BTreeMap::new(), &[], &["acts"]);
        let step = |waiting: &[[u8; 32]]| Step::Keys { table: "pub-keyops".into(), rows: Vec::new(), waiting: waiting.to_vec(), blocks: false };
        let mut r = Round { member, me: String::new(), space, rest: Vec::new(), reading, step: step(&ids), moved_ms: 5, moved: 0, by_list: false, files_unread: Vec::new(), listing: Vec::new(), inputs: Vec::new(), then: Vec::new() };
        let waits = |h: &crate::testhost::Map| match round(h).expect("a round").step {
            Step::Keys { waiting, .. } => waiting,
            _ => panic!("its writes out"),
        };
        keep(&mut h, Some(&r));
        let stored = h.get_secret(ROUND);
        let put = |id, ok| Reply::Put { id, ok };
        assert!(!landed(&mut h, &put([9; 32], true), 70), "a write it does not wait on");
        assert!(!landed(&mut h, &put(ids[1], false), 70), "a refusal is the round's");
        assert!(landed(&mut h, &put(ids[1], true), 70));
        assert!(!landed(&mut h, &put(ids[1], true), 80), "answered twice: once");
        assert_eq!((waits(&h), round(&h).unwrap().moved_ms), (vec![ids[0], ids[2]], 70));
        assert!(landed(&mut h, &Reply::Updated { id: ids[0], ok: true }, 90));
        assert!(!landed(&mut h, &put(ids[2], true), 95), "the last is the round's");
        assert_eq!((waits(&h), h.get_secret(ROUND)), (vec![ids[2]], stored.clone()), "the round's own bytes as they were");
        r.step = step(&ids[..2]);
        keep(&mut h, Some(&r));
        assert_eq!(waits(&h), ids[..2], "kept anew: its own");
        r.step = Step::Acts;
        keep(&mut h, Some(&r));
        assert!(out(&h).is_none() && !landed(&mut h, &put(ids[0], true), 99));
        keep(&mut h, None);
        NO_OUT.with(|f| f.set(true));
        let control = landed(&mut h, &put(ids[0], true), 99);
        NO_OUT.with(|f| f.set(false));
        assert!(!control);
    }

    /// A PAGE's FIRST-SALT ASK DURING ITS OWN SPACE's RUNNING ROUND (sim first-salt seed 131): that round's read began
    /// without `files` (or decided past its first salt) — the space is marked, run again as it ends (`ask_marks`).
    /// CONTROLS: a write ask or a look — not marked (it goes on); another space — marked. NEGATIVE CONTROL
    /// (`NO_SALT_RERUN`): not marked — the round ends reading no `files`, and nothing runs it again.
    #[test]
    fn a_first_salt_asked_during_its_spaces_running_round_marks_it_again() {
        let h = crate::testhost::Map::default();
        let (member, space, other) = ([0xA1u8; 32], [0x5Au8; 32], [0x5Bu8; 32]);
        let c = Held::of(&{
            let mut h = h;
            for (k, v) in [(identity::UPKEEP_TAIL, TAIL), (identity::UPKEEP_BAG, crate::testnet::BAG), (identity::UPKEEP_SEALED, SEALED), (identity::UPKEEP_PIECE, crate::testnet::PIECE)] {
                h.set_secret(k, v);
            }
            h.set_secret(identity::UPKEEP_BLOCK, &contract_keys::code_hash(crate::testnet::BLOCK));
            h.set_secret(identity::UPKEEP_DEVICES, &contract_keys::code_hash(crate::testnet::DEVICES));
            h.set_secret(identity::UPKEEP_IDLOG, &contract_keys::code_hash(crate::testnet::IDLOG));
            h
        })
        .expect("codes held");
        let round_reading = |tables: &[&str]| {
            let h = crate::testhost::Map::default();
            let (reading, _) = members_read(&h, &member, &c.codes(), space, std::collections::BTreeMap::new(), &[], tables);
            Round { member, me: String::new(), space, rest: Vec::new(), reading, step: Step::Acts, moved_ms: 0, moved: 0, by_list: false, files_unread: Vec::new(), listing: Vec::new(), inputs: Vec::new(), then: Vec::new() }
        };
        let r = round_reading(&["acts"]);
        assert!(ask_marks(&r, &space, identity::DECIDE_SALT), "a first salt asked of the running round's space, its read without files: marked");
        assert!(!ask_marks(&r, &space, identity::DECIDE_WRITE) && !ask_marks(&r, &space, identity::DECIDE_LOOK), "control: a write or a look — the round goes on");
        assert!(ask_marks(&round_reading(&["acts", "files"]), &space, identity::DECIDE_SALT), "a round reading files, perhaps past its first salt: marked too");
        assert!(ask_marks(&r, &other, identity::DECIDE_LOOK), "control: another space — marked");
        NO_SALT_RERUN.with(|f| f.set(true));
        let old = ask_marks(&r, &space, identity::DECIDE_SALT);
        NO_SALT_RERUN.with(|f| f.set(false));
        assert!(!old, "negative control: not marked — the round ends reading no files, nothing runs it again");
    }
}
