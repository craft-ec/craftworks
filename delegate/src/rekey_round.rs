//! THE RE-KEY ROUND with no page open (R4e): `file-keys.js`'s pass, run by upkeep for a member whose page is away —
//! each of their spaces in turn:
//!
//!   1. READ its `files`, `acts` and `pub-acts` (`table`), every member's feed merged.
//!   2. PLAN (`rekey`): a new salt if a removal is in and the group moved; the rows due, this member's turn for each.
//!   3. A new salt WRITTEN (`write`), then each due row whose turn it is now RE-KEYED (`recode`), its row written (and
//!      any page's progress for it cleared) in one step, its OLD pieces BURNED when no row still names that key.
//!
//! Its state lives in a secret between calls (as an admission round's); answers reach it by which contract it waits
//! on, so an admission round and a re-key round run side by side. Once every `EVERY` wake-ups at most (each round reads
//! every space: GETs on the network).

use craftworks_identity::unhex32;
use serde::{Deserialize, Serialize};

use craftworks_identity::{self as identity, Host};

use crate::file_io::{FileRead, Read};
use crate::recode::{self, End, Recode, Target};
use crate::rekey;
use crate::table::{self, Codes, Reading};
use crate::upkeep::{Io, Reply};
use crate::write::{self, Next};

pub const ROUND: &[u8] = b"identity_upkeep/rekey/round";
const LAST: &[u8] = b"identity_upkeep/rekey/last";
/// The member served last (members on one node take turns).
const LAST_MEMBER: &[u8] = b"identity_upkeep/rekey/member";
/// Every contract a re-key round asked of or put lately (a burn, a bag item, a block, a fragment asked and not needed):
/// their answers are the round's — never an admission round's. The newest `ISSUED_MAX`.
const ISSUED: &[u8] = b"identity_upkeep/rekey/issued";
const ISSUED_MAX: usize = 4096;
/// The wake-up the next round is due at (`clean_now`: a removal's new key generation).
const NEXT_AT: &[u8] = b"identity_upkeep/rekey/next";
/// A ROUND DUE on a change (FOUNDATION §3 R7): a contract the node follows changed (`notified`), or a write of the last
/// round was refused (the network's answer is "try again": the next wake-up). No pass every N wake-ups.
const DUE: &[u8] = b"identity_upkeep/rekey/due";
/// A ROUND RUNS ON A CHANGE TO ITS OWN INPUTS (FOUNDATION §3 R7 — 11-04, k68 on fx: every notification made the round
/// DUE, and it read every member's every space each time, 9 accounts, none of them changed). Each space's read keeps
/// what it took in (`INPUTS`); a change to one marks that space (`DIRTY`), and the pass runs only the marked. A contract
/// no space's read took in marks the spaces never read here (a member just handed over, a space just joined).
const INPUTS: &[u8] = b"identity_upkeep/rekey/inputs/";
const DIRTY: &[u8] = b"identity_upkeep/rekey/dirty";
const ONLY: &[u8] = b"identity_upkeep/rekey/only";
type Marked = Vec<([u8; 32], [u8; 32])>;
fn marked<H: Host>(h: &H, k: &[u8]) -> Marked {
    h.get_secret(k).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
fn inputs_key(member: &[u8; 32], space: &[u8; 32]) -> Vec<u8> {
    [INPUTS, &member[..], &space[..]].concat()
}
/// Every (member, server space) this node re-keys.
fn spaces_here<H: Host>(h: &H) -> Marked {
    let mut all: Marked = identity::upkeep_members(h).into_iter().flat_map(|m| identity::upkeep_mandate(h, &m).map(|(_, s)| s).unwrap_or_default().into_iter().filter(|s| s.kind == "server").map(move |s| (m, s.space))).collect();
    // (…and each member's OWN files — the account's, G2c 4a.)
    all.extend(identity::upkeep_members(h).into_iter().filter(|m| own_known(h, m) || crate::circles::wanted(h, m)).filter_map(|m| own_account(h, &m).map(|d| (m, d))));
    all
}

/// THE ACCOUNT's OWN FILES (G2c 4a — file-keys.js `pass(null)` and files.js `ownSalt`, the page's before): its `files`
/// re-keyed by its DEVICES' nodes as a space's by its members' — one more "space" of the round, the account's DID its
/// id. Its FIRST SALT from the account tree's first key change, asked by a page's first upload (`Decide { space: none,
/// why: salt }`); a NEW SALT ON EVERY REMOVAL of a device (owner 12-11, coordinator 12-14: a removed device holds the
/// salt as a removed member does) from the first key change on the latest removal; the rows under an older salt, adopted
/// (`n` -2) or no longer public re-keyed — shared among the account's devices by turn, another's taken over by the
/// evidence (`share`). Every device that writes a salt writes the same bytes: no writer is chosen.
/// `None`: no account here for this member (no data key, names seed or device seed held).
pub(crate) fn own_account<H: Host>(h: &H, member: &[u8; 32]) -> Option<[u8; 32]> {
    let (did, _) = identity::upkeep_account(h, member)?;
    (identity::upkeep_names(h, member).is_some() && identity::upkeep_device_seed(h, member).is_some() && !identity::upkeep_retired(h, member)).then_some(did)
}
/// THE ACCOUNT's OWN FIRST SALT ASKED by a page about to upload (`upkeep::decide_now`): read until a salt reads there.
const OWN_SALT_ASKED: &[u8] = b"identity_upkeep/rekey/own-salt-asked/";
pub(crate) fn own_salt_asked<H: Host>(h: &H, member: &[u8; 32]) -> bool {
    h.get_secret(&[OWN_SALT_ASKED, &member[..]].concat()).is_some_and(|b| b == [1])
}
pub(crate) fn set_own_salt_asked<H: Host>(h: &mut H, member: &[u8; 32], on: bool) {
    if own_salt_asked(h, member) != on {
        h.set_secret(&[OWN_SALT_ASKED, &member[..]].concat(), if on { &[1] } else { &[] });
    }
}
/// THE ACCOUNT's OWN FILES KNOWN here (R7 — an account with none costs nothing): its first salt asked, or a salt read
/// there once (`OWN_SALT_SEEN`). Until then only its own key changes run its round (`decide::keep_generations`, on a
/// removal of a device: `removals_moved`).
const OWN_SALT_SEEN: &[u8] = b"identity_upkeep/rekey/own-salt-seen/";
pub(crate) fn own_known<H: Host>(h: &H, member: &[u8; 32]) -> bool {
    own_salt_asked(h, member) || h.get_secret(&[OWN_SALT_SEEN, &member[..]].concat()).is_some_and(|b| b == [1])
}
/// THE REMOVALS the account's tree holds, last seen here (`removals_moved`).
const OWN_REMOVALS: &[u8] = b"identity_upkeep/rekey/own-removals/";
/// Whether the account's tree holds MORE REMOVALS than when last asked (kept): a device removed — its own files' salt
/// rotates (`plan_own`), read even where no salt was seen yet (one from before G2c 4a, the page's).
pub(crate) fn removals_moved<H: Host>(h: &mut H, member: &[u8; 32]) -> bool {
    let (Some(seed), Some((did, _))) = (identity::upkeep_device_seed(h, member), identity::upkeep_account(h, member)) else { return false };
    let (g, saved) = crate::account_round::saved_tree(h, member, &did, &seed);
    let n = if saved { g.removals() as u64 } else { 0 };
    let k = [OWN_REMOVALS, &member[..]].concat();
    let was = h.get_secret(&k).and_then(|b| b.try_into().ok()).map(u64::from_le_bytes).unwrap_or(0);
    if n != was {
        h.set_secret(&k, &n.to_le_bytes());
    }
    n > was
}
/// THE SPACES THIS PERSON WAS IN, as the files round last saw their mandate (`left_a_space`).
const OWN_INSIDE: &[u8] = b"identity_upkeep/rekey/own-inside/";
/// A SPACE LEFT (the mandate names one no more — removed, or left): the account's own files marked, where they are known
/// here — its uploads there kept as their own (`keep_own`). A write only when the mandate's spaces changed (R7).
fn left_a_space<H: Host>(h: &mut H) {
    for m in identity::upkeep_members(h) {
        let Some(did) = own_account(h, &m).filter(|_| own_known(h, &m)) else { continue };
        let Some((_, spaces)) = identity::upkeep_mandate(h, &m) else { continue };
        let mut now: Vec<[u8; 32]> = spaces.iter().map(|s| s.space).collect();
        now.sort();
        now.dedup();
        let k = [OWN_INSIDE, &m[..]].concat();
        let was: Option<Vec<[u8; 32]>> = h.get_secret(&k).and_then(|b| bincode::deserialize(&b).ok());
        if was.as_ref() == Some(&now) {
            continue;
        }
        h.set_secret(&k, &bincode::serialize(&now).expect("ids encode"));
        if was.is_some_and(|w| w.iter().any(|x| !now.contains(x))) {
            mark(h, vec![(m, did)]);
        }
    }
}
/// A page's ask for the account's own first salt: kept, and the account's files round begun now (`run_now`).
pub fn own_salt_now<H: Host>(h: &mut H, member: &[u8; 32]) -> Vec<Io> {
    let Some(did) = own_account(h, member) else { return Vec::new() };
    set_own_salt_asked(h, member, true);
    clean_now(h, member, &did, true);
    run_now(h)
}
/// A contract changed: the spaces whose read took it in marked — or, read by none, the spaces never read here.
pub fn notified_by<H: Host>(h: &mut H, id: &[u8; 32]) {
    let all = spaces_here(h);
    let mut hit: Marked = all.iter().copied().filter(|(m, s)| h.get_secret(&inputs_key(m, s)).and_then(|b| bincode::deserialize::<Vec<[u8; 32]>>(&b).ok()).is_some_and(|ins| ins.contains(id))).collect();
    // (THE ACCOUNT's CIRCLES act when their input arrives — a page's write to `people`, a friend made — never on the
    // next wake-up: its own round begun now.)
    let now = hit.iter().any(|(m, s)| own_account(h, m) == Some(*s) && crate::circles::wanted(h, m));
    if hit.is_empty() {
        hit = all.into_iter().filter(|(m, s)| h.get_secret(&inputs_key(m, s)).is_none()).collect();
    }
    mark(h, hit);
    if now {
        h.set_secret(RUN_NOW, &[1]);
    }
}
/// THE ACCOUNT's CIRCLES' INPUT ARRIVED (a notice opened, its follow rule changed — `circles`): its own round begun now.
pub(crate) fn circles_now<H: Host>(h: &mut H, member: &[u8; 32]) {
    if let Some(did) = own_account(h, member) {
        mark(h, vec![(*member, did)]);
        h.set_secret(RUN_NOW, &[1]);
    }
}
fn mark<H: Host>(h: &mut H, hit: Marked) {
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
/// (Tests: a space's read as kept at its end.)
#[cfg(test)]
pub(crate) fn keep_inputs_for_tests<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], ins: &[[u8; 32]]) {
    h.set_secret(&inputs_key(member, space), &bincode::serialize(&ins.to_vec()).expect("ids encode"));
}
/// (Tests: no files round running.)
#[cfg(test)]
pub(crate) fn drop_round_for_tests<H: Host>(h: &mut H) {
    keep(h, None);
}
/// (Tests: what the pass begun covers — `None`, every member's every space.)
#[cfg(test)]
pub(crate) fn only_for_tests<H: Host>(h: &H) -> Option<Marked> {
    h.get_secret(ONLY).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok())
}
/// (Tests: what the files round's next pass covers.)
#[cfg(test)]
pub(crate) fn marked_for_tests<H: Host>(h: &H) -> Marked {
    marked(h, DIRTY)
}
/// A re-key HELD for a clean key tree (`KEYS_WAIT`): begun THE MOMENT the keys round marks the tree clean (`clean_now`,
/// then `run_now` on the same answer) — waited on the condition, never on a wake-up (10-29, fz: held at wake-up 2, the
/// tree clean from wake-up 1, the next round due at 12; then one wake-up — a minute — per step).
const WAITS_CLEAN: &[u8] = b"identity_upkeep/rekey/waits-clean";
const RUN_NOW: &[u8] = b"identity_upkeep/rekey/run-now";
/// (THAT space — the one whose tree moved, or the one held for it — never every member's every space: 11-04, v457's
/// chain on fx, each removal's clean tree began a whole files pass, 28 spaces read in one wake-up, and the duty budget
/// skipped the next five while a newcomer's history asks waited. R7.)
pub(crate) fn clean_now<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], moved: bool) {
    let mut held = marked(h, WAITS_CLEAN);
    let was_held = held.contains(&(*member, *space));
    if moved || was_held {
        mark(h, vec![(*member, *space)]);
        if was_held {
            held.retain(|x| *x != (*member, *space));
            h.set_secret(WAITS_CLEAN, &bincode::serialize(&held).expect("ids encode"));
        }
        h.set_secret(RUN_NOW, &[1]);
    }
}
/// The re-key `clean_now` brought forward, begun now (on the answer that marked the tree clean).
pub fn run_now<H: Host>(h: &mut H) -> Vec<Io> {
    if !h.get_secret(RUN_NOW).is_some_and(|b| b == [1]) {
        return Vec::new();
    }
    h.set_secret(RUN_NOW, &[]);
    woke(h)
}

/// A FILE ANOTHER NODE RE-KEYED, TAKEN HERE (FOUNDATION §3 "A NODE's NEW PIECES ARE TAKEN BY ANOTHER NODE"): freenet
/// 0.2.146 answers a client's GET from its node's store only for a copy with local interest
/// (`client_events.rs` `should_serve_local_copy`), and a delegate's PUT of a contract nobody follows takes none
/// (`BROADCAST_NO_TARGETS`) — so the node that re-keys a file holds its new pieces where its OWN pages cannot read
/// them: their GET goes to the other nodes, which answer NotFound (11-27, k90: C's node re-keyed, C's page on it read
/// "its root … not on the node" for 2 min; a raw GET on fx NOT FOUND, on fy FOUND — served from fx's store as the
/// relay's fallback, `op_ctx_task.rs` `check_local_with_interest_gate` — then on fx FOUND). A GET from another node is
/// answered from the maker's store and kept there, hosted. So every OTHER node of the space reads a re-keyed row's
/// file ONCE (its bytes dropped): the maker's pages then read it through them.
const TAKEN: &[u8] = b"identity_upkeep/rekey/taken/";
/// Its read's secrets (`file_io::FileRead`'s slot — never the re-key's own).
const TAKE_SLOT: &[u8] = b"rekey-take/";
/// GETs of its pieces OUT AT ONCE: freenet 0.2.146 sends at most `MAX_NETWORK_CONTRACT_OPS_PER_PARK` (4) of a
/// delegate run's GETs for contracts its node has not seen, and answers the rest "none" (`contract.rs`: "Refusing a
/// delegate GET … past MAX_NETWORK_CONTRACT_OPS_PER_PARK") — 11-27, fz: a part's 21 fragments asked at once, 69 refused,
/// "4 of 13 pieces found after 3 rounds".
const TAKE_AT_ONCE: usize = 4;
/// The take's GETs let out: up to `TAKE_AT_ONCE` out, the rest queued (each answer lets the next go).
/// (A read only GETs its pieces — content-addressed, never subscribed: each kept by its id.)
fn let_out<H: Host>(h: &mut H, out: &mut usize, queued: &mut Vec<[u8; 32]>, more: Vec<Io>) -> Vec<Io> {
    queued.extend(more.iter().filter_map(|x| if let Io::Get { id, .. } = x { Some(*id) } else { None }));
    let n = TAKE_AT_ONCE.saturating_sub(*out).min(queued.len());
    let go: Vec<Io> = queued.drain(..n).map(crate::file_io::piece_get).collect();
    *out += go.len();
    mark_pieces(h, go)
}
fn taken<H: Host>(h: &H, space: &[u8; 32]) -> Vec<(String, [u8; 32])> {
    h.get_secret(&[TAKEN, &space[..]].concat()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
/// Row `id` keyed `key`: held here (re-keyed here, or taken), never read back again.
fn set_taken<H: Host>(h: &mut H, space: &[u8; 32], id: &str, key: [u8; 32]) {
    let mut t = taken(h, space);
    t.retain(|(i, _)| i != id);
    t.push((id.to_string(), key));
    h.set_secret(&[TAKEN, &space[..]].concat(), &bincode::serialize(&t).expect("ids encode"));
}
/// (Tests: what this node holds of a space's re-keyed rows.)
#[cfg(test)]
pub(crate) fn taken_for_tests<H: Host>(h: &H, space: &[u8; 32]) -> Vec<(String, [u8; 32])> {
    taken(h, space)
}
/// (Tests: what the round's reads out still owe the duty budget, µs — none with no round.)
#[cfg(test)]
pub(crate) fn owed_for_tests<H: Host>(h: &H) -> i64 {
    load(h).map_or(0, |r| r.owed)
}

/// A row to take: its id, key and root.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct Take {
    id: String,
    key: [u8; 32],
    root: [u8; 32],
}

#[derive(Debug, Clone, Serialize, Deserialize)]
enum Step {
    Reading,
    /// A write's step sent: waiting on its answers (`waiting`: all must be taken). `rows`: still to write after it (it
    /// was a listing, a flush's blocks or its step) — none: it was the rows' own; `blocks`: those were a flush's blocks
    /// (its step next); `after`: what comes once the rows are written.
    Writing { rows: Vec<(Vec<u8>, Option<Vec<u8>>)>, waiting: Vec<[u8; 32]>, refused: bool, blocks: bool, after: After },
    Recoding { rec: Recode, due: Task },
    /// A file another node re-keyed, read back (`Take`): at most `TAKE_AT_ONCE` of its GETs out (`out`), the rest
    /// `queued`.
    Taking { read: FileRead, take: Take, #[serde(default)] out: usize, #[serde(default)] queued: Vec<[u8; 32]> },
    /// THE ACCOUNT's CIRCLES (`circles_step`): the credential tables it writes read first (`waiting`; `got` as answered),
    /// then written on what they hold — `d`, what was decided.
    Creds { waiting: Vec<[u8; 32]>, got: Vec<([u8; 32], Option<Vec<u8>>)>, d: crate::circles::Decided },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
enum After {
    /// A new salt written: plan again.
    Replan,
    /// A row written: its old pieces burned (`old`, with `secret`) when no row names `old_key` any more; then the next.
    Row { burn: Option<([u8; 32], Vec<[u8; 32]>, String)> },
    /// The account's `people` rows written (`circles_step`): its holders told (`sends`), then its files planned.
    Circles { sends: Vec<Io> },
}
/// The table a write's rows go to: `people` for the circles', `files` else.
fn table_of(a: &After) -> &'static str {
    if matches!(a, After::Circles { .. }) { "people" } else { "files" }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Round {
    member: [u8; 32],
    me: String,
    /// The spaces still to visit after this one.
    rest: Vec<[u8; 32]>,
    space: [u8; 32],
    /// The space's name (for what upkeep says).
    name: String,
    owner: String,
    /// The group's members (DIDs): who takes turns. Their DEVICES write the space (`reading.writer_dids`).
    roster: Vec<String>,
    reading: Reading,
    step: Step,
    /// Rows still due this pass (turn now).
    queue: Vec<Task>,
    /// When it last moved (wake-up count; the node's time, ms): one `upkeep::stuck` is dropped (the next starts over
    /// from a read).
    moved: u64,
    moved_ms: u64,
    /// A salt's secret for the rows due (the space's now).
    salt: Option<([u8; 32], i64)>,
    /// The contracts its read TOOK IN: kept when the read is done (`INPUTS`).
    #[serde(default)]
    inputs: Vec<[u8; 32]>,
    /// Rows another node re-keyed, still to take this pass (`Take`).
    #[serde(default)]
    take: Vec<Take>,
    /// A part's piece reads HELD for the duty budget (`paced`), let out by a wake-up as it refills (`let_held`).
    #[serde(default)]
    held: Vec<Io>,
    /// What the piece reads out still OWE the duty budget (µs): the pieces they become, charged only as they go.
    #[serde(default)]
    owed: i64,
    /// When the file in hand was first held for the budget (the node's time, ms; 0: not held) — past `HELD_MAX_MS` its
    /// parts go at the floor (`at_floor`); a takeover starts aged.
    #[serde(default)]
    held_ms: u64,
    /// The rows due here that are OTHER members' shares taken over (`share`).
    #[serde(default)]
    over: Vec<String>,
    /// THE ACCOUNT's CIRCLES decided this round already (`circles_step`): its files next.
    #[serde(default)]
    circled: bool,
}

fn load<H: Host>(h: &H) -> Option<Round> {
    h.get_secret(ROUND).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok())
}
fn keep<H: Host>(h: &mut H, r: Option<&Round>) {
    h.set_secret(ROUND, &r.map(|r| bincode::serialize(r).expect("a round encodes")).unwrap_or_default());
}
fn issued<H: Host>(h: &H) -> Vec<[u8; 32]> {
    h.get_secret(ISSUED).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
/// What a round sends: each contract it names noted as the round's (its answer routed here).
/// The contract an operation names (a PUT's: its code's hash and its parameters).
pub(crate) fn id_of_io(c: &Held, x: &Io) -> [u8; 32] {
    match x {
        Io::Get { id, .. } | Io::Update { id, .. } => *id,
        Io::Put { code, params, .. } => {
            let hash = match code {
                crate::upkeep::Code::Tail => contract_keys::code_hash(&c.tail),
                crate::upkeep::Code::Bag => c.bag,
                crate::upkeep::Code::Sealed => c.sealed,
                crate::upkeep::Code::Piece => c.piece,
                crate::upkeep::Code::Block => c.block,
            };
            crate::upkeep::id_of(&hash, params)
        }
    }
}
fn issue<H: Host>(h: &mut H, c: &Held, io: Vec<Io>) -> Vec<Io> {
    note_issued(h, c, &io);
    carry_sole(h, c, &io);
    paced(h, io)
}
fn note_issued<H: Host>(h: &mut H, c: &Held, io: &[Io]) {
    if io.is_empty() {
        return;
    }
    let mut all = issued(h);
    for x in io {
        all.push(id_of_io(c, x));
    }
    let over = all.len().saturating_sub(ISSUED_MAX);
    all.drain(..over);
    h.set_secret(ISSUED, &bincode::serialize(&all).expect("ids encode"));
}

/// NO OTHER HOLDER of what the round in hand writes (`door::page_carry`, interim — FOUNDATION §3 "A SOLE HOLDER's WRITES ARE
/// CARRIED BY ITS PAGE"): no other device of its group will read — and so host — its new pieces and blocks. The account's
/// own files: its tree places this device alone; a space: its tree places this one leaf, and the account's tree no other
/// device. A tree not known here (no round of it left its members) is NOT judged sole: today's path. (A shared space
/// keeps today's path: its other devices' reads host what this node put.)
fn sole<H: Host>(h: &H, r: &Round) -> bool {
    let devices = identity::upkeep_tree_members(h, &r.member, None).len();
    if own_account(h, &r.member) == Some(r.space) {
        return devices == 1;
    }
    devices <= 1 && identity::upkeep_tree_members(h, &r.member, Some(r.space)).len() == 1
}
/// The round's NEW pieces and blocks, a sole holder's: listed for its pages to carry too (a burn is never carried — it
/// waits on them, `door::after_page_carried`).
fn carry_sole<H: Host>(h: &mut H, c: &Held, io: &[Io]) {
    let puts: Vec<([u8; 32], &Io)> = io
        .iter()
        .filter(|x| match x {
            Io::Put { code: crate::upkeep::Code::Piece, state, .. } => state.first() == Some(&2),
            Io::Put { code, .. } => crate::door::carry_kind(*code).is_some(),
            _ => false,
        })
        .map(|x| (id_of_io(c, x), x))
        .collect();
    if puts.is_empty() || !load(h).is_some_and(|r| sole(h, &r)) {
        return;
    }
    crate::door::page_carry(h, &puts);
}

/// A FILE's PIECES ARE BACKGROUND, PACED (FOUNDATION §3 R7, `duty`): a batch of piece reads — under the old key, each
/// to become a piece put under the new; or a file another node re-keyed, read back — goes out only while the duty
/// budget, as this node accounts it, stays at its reserve after the WHOLE of what it starts: its reads, the pieces they
/// become, the runs their answers wake — less nothing of what reads already out still OWE (`Round::owed`: their pieces
/// not put yet, charged only as they go). Else HELD in the round (`Round::held`: GET ids only) and let out by a later
/// wake-up as the budget refills (`woke`). Never the tables' reads a decision shares, never its row, never an answer.
fn paced<H: Host>(h: &mut H, io: Vec<Io>) -> Vec<Io> {
    let Some(mut r) = load(h) else { return io };
    if !matches!(r.step, Step::Recoding { .. } | Step::Taking { .. }) {
        return io;
    }
    // (The pieces going now pay what their reads owed.)
    let putting: i64 = io.iter().filter(|x| matches!(x, Io::Put { code: crate::upkeep::Code::Piece, .. })).map(crate::duty::cost).sum();
    let (gets, rest): (Vec<Io>, Vec<Io>) = io.into_iter().partition(|x| matches!(x, Io::Get { subscribe, .. } if !subscribe));
    // (A NEW BATCH of piece reads comes only once every read of the batch before is answered — a part's reads ask the
    // next part after its pieces are put, or ask its missing ones again once all came back (`FileRead::got_`). So what
    // the batch before still owes is VOID here: the pieces it became were paid as they went, and a read that came back
    // none never becomes one. Kept, it was priced again with every ask again — live k90 on 8d4486a, fz w23→w24: 21
    // reads let out, answered none, asked again and HELD at "balance 4441 ms after what is owed" — 6474 ms less the
    // 2033 ms the none-answered reads still owed, under 3188 + 3000; and held so at every later ask again.)
    let owed = if gets.is_empty() { (r.owed - putting).max(0) } else { 0 };
    #[cfg(test)]
    if crate::door::NO_PACE.with(|f| f.get()) {
        return rest.into_iter().chain(gets).collect();
    }
    if gets.is_empty() {
        if owed != r.owed {
            r.owed = owed;
            keep(h, Some(&r));
        }
        return rest;
    }
    let (reads, pieces) = part_cost(&r, gets.len());
    let bal = crate::duty::balance(h) - owed;
    r.owed = owed;
    // (AN ASK AGAIN OF READS ANSWERED NONE waits for the door's backoff: asked in the same chain, the door answers each
    // NOT THERE from its own record (`door::issue`, not due yet) and the part's every round comes back none at once —
    // "0 of 16 pieces found after 3 rounds", the file not re-keyed. Held to a later wake-up, it reaches the network.)
    if r.held.is_empty() && gets.iter().any(|x| matches!(x, Io::Get { id, .. } if crate::door::not_there_yet(h, id))) {
        r.held.extend(gets);
        identity::upkeep_trace(h, &[format!("{}: piece reads asked again — {} held to a later wake-up (answered none; the door's not-there not due yet)", r.name, r.held.len())]);
        keep(h, Some(&r));
        return rest;
    }
    // (A FREE run's piece reads are admitted as any run's: by the budget as this node accounts it. Sent out of a page's
    // chain they shared freenet's four network operations a park with the page's own and came back "none" — live k90 on
    // 388b38f, fz: 21 let out by a page request, "0 of 13 pieces found after 3 rounds", the file not re-keyed. With a page
    // open the door hands them to the page, as before; the legs their answers wake are free.)
    if r.held.is_empty() && (crate::duty::admits(bal, reads + pieces, false) || at_floor(h, &r) && crate::duty::admits_floor(bal, reads + pieces)) {
        r.owed += pieces;
        keep(h, Some(&r));
        // (Admitted here against the budget — the door does not pace them again, `door::admitted`.)
        crate::door::admitted(&gets);
        return rest.into_iter().chain(gets).collect();
    }
    r.held.extend(gets);
    if r.held_ms == 0 {
        r.held_ms = identity::upkeep_now_ms(h).max(1);
        if let Step::Recoding { due, .. } = &r.step {
            held_since_set(h, &r.space, &due.id, r.held_ms, false);
        }
    }
    identity::upkeep_trace(h, &[format!("{}: piece reads paced — {} held for the duty budget (balance {} ms after what is owed, these ~{} ms, reserve {} ms)", r.name, r.held.len(), bal / 1000, (reads + pieces) / 1000, crate::duty::RESERVE_US / 1000)]);
    keep(h, Some(&r));
    rest
}
/// A RE-KEY's PART HELD FOR THE BUDGET IS HELD AT MOST THIS LONG (FOUNDATION §3 "A FILES RE-KEY FINISHES IN TIME"): past
/// it, its reads go once the balance after them stays at `duty::FLOOR_KEEP_US` — what freenet needs to start the next
/// wake-ups — not at the reserve. A removal's re-key is the space's security; the reserve is a margin for what may come.
/// Live k90 ×5 back to back on 8d4486a, r3–r5: A's share held at 4.9 s and C's takeover at 3.5 s against 3.2 s + the
/// 3 s reserve, never let out in the window — no node re-keyed; freenet skipped none of their wake-ups (its bucket, as
/// the spend build's shadow kept it, never under 4.3 s). THE OTHER MEMBER FIRST: its node takes the share over
/// `TAKEOVER_MS` after it sees it due — aged, at the floor, on ITS budget (live, this build's first cut: A's own share at
/// the floor after 120 s in 3 runs in a row, and freenet then refused A 4 wake-ups — a part costs freenet more than the
/// ledger sees, `duty::FLOOR_KEEP_US`); its owner goes at the floor after two wake-ups, the space read again first
/// (`woke`) so a share another node re-keyed meanwhile is read back, never re-keyed twice. (Three wake-ups, live: the
/// removal lands ~120 s after k90's kick, so the owner's re-key landed at 302–303 s — the 300 s gone.)
pub const HELD_MAX_MS: u64 = 120_000;
/// Whether the file in hand goes at the floor now: held `HELD_MAX_MS` since its first hold — or another member's share
/// taken over here (its owner had its time already: `next_due` starts it aged).
fn at_floor<H: Host>(h: &H, r: &Round) -> bool {
    #[cfg(test)]
    if NO_FLOOR.with(|f| f.get()) {
        return false;
    }
    r.held_ms > 0 && identity::upkeep_now_ms(h).saturating_sub(r.held_ms) >= HELD_MAX_MS
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (8d4486a's hold): a held part goes only at the reserve, however long held.
    pub(crate) static NO_FLOOR: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// What `n` piece reads of the round's step will cost the duty budget: `(the reads, what follows from them)` —
/// re-keyed, each a piece put under the new key (its size the file's chunk), and a part's reads (more than one) the
/// file's end with them (`FILE_END_US`: its index and root put, its row written — measured with the gate, ~0.35 s);
/// read back, the reads alone.
const FILE_END_US: i64 = 500_000;
fn part_cost(r: &Round, n: usize) -> (i64, i64) {
    let n = n as i64;
    match &r.step {
        Step::Recoding { rec, .. } => {
            let kb = craftworks_files::Plan::of(rec.size()).chunk as i64 / 1024;
            let end = if n > 1 { FILE_END_US } else { 0 };
            (n * crate::duty::GET_US, n * (crate::duty::PUT_US + crate::duty::PUT_US_PER_KB * kb + 5_000) + end)
        }
        _ => (n * crate::duty::GET_US, 0),
    }
}
/// A page's request (`node::carry`): the round's held reads, let out as its chain takes them. What goes out.
pub fn let_held_now<H: Host>(h: &mut H) -> Vec<Io> {
    match load(h) {
        Some(r) if !r.held.is_empty() => let_held(h, r),
        _ => Vec::new(),
    }
}
/// The held reads let out, when the budget takes them now (a wake-up) or a page's request carries them. What goes out.
fn let_held<H: Host>(h: &mut H, mut r: Round) -> Vec<Io> {
    // (An ask again waits while the door would still answer it not there — `paced`.)
    if r.held.iter().any(|x| matches!(x, Io::Get { id, .. } if crate::door::not_there_yet(h, id))) {
        return Vec::new();
    }
    let (reads, pieces) = part_cost(&r, r.held.len());
    let bal = crate::duty::balance(h) - r.owed;
    // (Held past `HELD_MAX_MS`, or a takeover: at the floor, not the reserve.)
    let ok = crate::duty::admits(bal, reads + pieces, false) || at_floor(h, &r) && crate::duty::admits_floor(bal, reads + pieces);
    if !ok {
        return Vec::new();
    }
    let io = std::mem::take(&mut r.held);
    r.owed += pieces;
    let why = if crate::duty::admits(bal, reads + pieces, false) { "the budget refilled".to_string() } else { format!("held {} s: at the floor, balance {} ms", identity::upkeep_now_ms(h).saturating_sub(r.held_ms) / 1000, bal / 1000) };
    identity::upkeep_trace(h, &[format!("{}: piece reads let out — {} ({why})", r.name, io.len())]);
    keep(h, Some(&r));
    crate::door::admitted(&io);
    io
}

/// The contracts, as upkeep holds them.
pub struct Held {
    pub(crate) tail: Vec<u8>,
    pub(crate) bag: [u8; 32],
    sealed: [u8; 32],
    pub(crate) block: [u8; 32],
    pub(crate) piece: [u8; 32],
    pub(crate) idlog: [u8; 32],
    devices: [u8; 32],
}
impl Held {
    pub fn of<H: Host>(h: &H) -> Option<Held> {
        Some(Held {
            tail: crate::codes::get(h, identity::UPKEEP_TAIL)?,
            bag: contract_keys::code_hash(&crate::codes::get(h, identity::UPKEEP_BAG)?),
            sealed: contract_keys::code_hash(&crate::codes::get(h, identity::UPKEEP_SEALED)?),
            block: crate::codes::get(h, identity::UPKEEP_BLOCK)?.try_into().ok()?,
            piece: contract_keys::code_hash(&crate::codes::get(h, identity::UPKEEP_PIECE)?),
            idlog: crate::codes::get(h, identity::UPKEEP_IDLOG)?.try_into().ok()?,
            devices: crate::codes::get(h, identity::UPKEEP_DEVICES)?.try_into().ok()?,
        })
    }
    pub(crate) fn codes(&self) -> Codes<'_> {
        Codes { tail: &self.tail, bag_hash: self.bag, sealed_hash: self.sealed, block_hash: self.block, idlog_hash: self.idlog, devices_hash: self.devices }
    }
}

/// A space's MEMBERS (DIDs): its LIST as the follower last read it whole (`picture::roster`, kept only from a whole
/// picture — K8.1, the list is who
/// is in a space) and its owner; and the epoch secrets the member holds. (Never the MLS group: a space made since K8.3
/// has none — 10-27, every such space read UNLOADABLE here and its files were never re-keyed with the pages closed.)
pub(crate) fn space_of<H: Host>(h: &H, member: &[u8; 32], m: &identity::Mandate) -> (Vec<String>, std::collections::BTreeMap<u64, [u8; 32]>) {
    let mut roster = crate::picture::roster(h, member, &m.space).dids().to_vec();
    if !m.owner.is_empty() && !roster.contains(&m.owner) {
        roster.push(m.owner.clone());
    }
    // EVERY epoch held (the page keeps each one as the group moves, before any mandate names it): a row sealed with
    // an epoch newer than the mandate's group — a new salt after a removal — still reads.
    // (`identity::epochs_below`, the one walk of the kept epochs: counting up to the latest number walked millions with
    // BeeKEM's generation numbers, 2^24 and up — inventory #13, 10-19.)
    let epochs = identity::epochs_below(h, member, m.space, u64::MAX).into_iter().collect();
    (roster, epochs)
}

/// A space's round begun: its tables read.
fn begin<H: Host>(h: &mut H, c: &Held, member: [u8; 32], me: String, space: [u8; 32], rest: Vec<[u8; 32]>) -> Vec<Io> {
    if own_account(h, &member) == Some(space) {
        return begin_own(h, c, member, me, space, rest);
    }
    let Some((_, spaces)) = identity::upkeep_mandate(h, &member) else { return Vec::new() };
    let Some(m) = spaces.iter().find(|m| m.space == space).cloned() else { return next_space(h, c, member, me, rest) };
    let (roster, epochs) = space_of(h, &member, &m);
    // Its WRITERS: each member's devices (a page writes a space under its member key, one per device).
    let dids: Vec<[u8; 32]> = roster.iter().filter_map(|d| craftworks_account::did_bytes(d)).collect();
    let (reading, io) = crate::upkeep::members_read(h, &member, &c.codes(), space, epochs, &dids, &["files", "acts", "pub-acts"]);
    let r = Round { member, me, rest, space, name: m.name.clone(), owner: m.owner.clone(), roster, reading, step: Step::Reading, queue: Vec::new(), moved: identity::upkeep_wakeups(h), moved_ms: identity::upkeep_now_ms(h), salt: None, inputs: Vec::new(), take: Vec::new(), held: Vec::new(), owed: 0, held_ms: 0, over: Vec::new(), circled: false };
    keep(h, Some(&r));
    io
}
/// THE ACCOUNT's OWN FILES' round begun (`own_account`): its `files` read as a page reads them (`Reading::of_account`).
fn begin_own<H: Host>(h: &mut H, c: &Held, member: [u8; 32], me: String, did: [u8; 32], rest: Vec<[u8; 32]>) -> Vec<Io> {
    let (Some(names), Some((_, data))) = (identity::upkeep_names(h, &member), identity::upkeep_account(h, &member)) else { return next_space(h, c, member, me, rest) };
    let data = ed25519_dalek::SigningKey::from_bytes(&data).verifying_key().to_bytes();
    let epochs: std::collections::BTreeMap<u64, [u8; 32]> = identity::account_mls_epochs(h, &member).into_iter().chain(identity::account_generations(h, &member)).collect();
    // (…and its `people`, where its circles are kept here — `circles_step`.)
    let tables: &[&str] = if crate::circles::wanted(h, &member) { &["files", "people"] } else { &["files"] };
    let (mut reading, mut io) = Reading::of_account(&c.codes(), did, names, data, epochs, tables);
    reading.follow = crate::door::follows(h, &member);
    if !reading.follow {
        for x in io.iter_mut() {
            if let Io::Get { subscribe, .. } = x {
                *subscribe = false;
            }
        }
    }
    reading.absent = crate::upkeep::absent_of(h, &did);
    reading.writing = identity::account_writing_epoch(h, &member);
    let r = Round { member, me, rest, space: did, name: "your own files".into(), owner: craftworks_account::did(&did), roster: Vec::new(), reading, step: Step::Reading, queue: Vec::new(), moved: identity::upkeep_wakeups(h), moved_ms: identity::upkeep_now_ms(h), salt: None, inputs: Vec::new(), take: Vec::new(), held: Vec::new(), owed: 0, held_ms: 0, over: Vec::new(), circled: false };
    keep(h, Some(&r));
    io
}
fn next_space<H: Host>(h: &mut H, c: &Held, member: [u8; 32], me: String, mut rest: Vec<[u8; 32]>) -> Vec<Io> {
    if rest.is_empty() {
        keep(h, None);
        // (This member's spaces done: the next member's, in the same pass — every member each round, never one.)
        return pass(h, c);
    }
    let space = rest.remove(0);
    begin(h, c, member, me, space, rest)
}


/// A WAKE-UP: a round begun (none running, the time come, a member whose page is away), or a stuck one dropped.
pub fn woke<H: Host>(h: &mut H) -> Vec<Io> {
    left_a_space(h);
    let w = identity::upkeep_wakeups(h);
    if let Some(mut r) = load(h) {
        // (A PART HELD FOR THE BUDGET — `paced` — WAITS, NOT STUCK: let out once the budget takes it (it refills 10 ms a
        // second — a bound), its answers moving the round on; till then its time is the budget's. R3: it leaves by them.)
        // (Its OWN share come to the floor: the space READ AGAIN first, once — another member's node may have taken it
        // over meanwhile, its row re-keyed: then it is read back here, never re-keyed twice; still due, the round
        // begun again starts the file at the floor, `next_due`.)
        let rescan = match &r.step {
            Step::Recoding { due, .. } if !r.held.is_empty() && !r.over.contains(&due.id) && at_floor(h, &r) => held_since(h, &r.space, &due.id).is_some_and(|x| !x.1).then(|| due.id.clone()),
            _ => None,
        };
        if let Some(id) = rescan {
            held_since_set(h, &r.space, &id, r.held_ms, true);
            identity::upkeep_trace(h, &[format!("{}: {}…: held {} s — the space read again before it goes at the floor", r.name, &id[..id.len().min(8)], identity::upkeep_now_ms(h).saturating_sub(r.held_ms) / 1000)]);
            keep(h, None);
            mark(h, vec![(r.member, r.space)]);
        } else if !r.held.is_empty() {
            r.moved = identity::upkeep_wakeups(h);
            r.moved_ms = identity::upkeep_now_ms(h);
            keep(h, Some(&r));
            return let_held(h, r);
        } else {
            if !crate::upkeep::stuck(h, r.moved, r.moved_ms) {
                return Vec::new();
            }
            crate::upkeep::followed(h, &r.member, &r.space, craftworks_rules::steps::STALLED, &format!("{}: its files' re-key round did not finish: dropped", r.name));
            keep(h, None);
            // (A removal's salt this node is heir to, not known written: its space read again a wake-up on — nothing
            // else may run it, `salt_takeover`.)
            if crate::upkeep::keys_round::salt_heir(h, &r.member, &r.space).is_some() && !salt_known_written(h, &r.member, &r.space) {
                recheck_at(h, &r.member, &r.space, identity::upkeep_now_ms(h) + crate::versioned::WAKE_MS);
            }
        }
    }
    // (A share whose owner has had its time: its space read again — `share`.)
    rechecks_due(h);
    let last = h.get_secret(LAST).and_then(|b| b.try_into().ok()).map(u64::from_le_bytes).unwrap_or(0);
    let next_at = h.get_secret(NEXT_AT).and_then(|b| b.try_into().ok()).map(u64::from_le_bytes).unwrap_or(u64::MAX);
    // (WHOLE: the first pass here, a re-key brought forward or a refusal of before; else only the spaces marked.)
    let whole = last == 0 || w >= next_at || h.get_secret(DUE).is_some_and(|b| b == [1]);
    let dirty = marked(h, DIRTY);
    if !whole && dirty.is_empty() {
        return Vec::new();
    }
    h.set_secret(NEXT_AT, &u64::MAX.to_le_bytes());
    h.set_secret(DUE, &[]);
    h.set_secret(DIRTY, &[]);
    h.set_secret(ONLY, &if whole { Vec::new() } else { bincode::serialize(&dirty).expect("ids encode") });
    let Some(c) = Held::of(h) else {
        for m in identity::upkeep_members(h) {
            crate::upkeep::followed(h, &m, &craftworks_rules::steps::ACCOUNT, craftworks_rules::steps::REKEY_NO_CODES, "the contracts a re-key needs were not handed over yet (a page hands them)");
        }
        return Vec::new();
    };
    // A NEW PASS over every member (the one after the member served last first).
    h.set_secret(PASS_DONE, &[]);
    let io = pass(h, &c);
    issue(h, &c, io)
}

/// The members THIS PASS has served (a round goes on from one member's spaces to the next's: `next_space`).
const PASS_DONE: &[u8] = b"identity_upkeep/rekey/pass-done";
/// THE PASS, on: the next member not served in it yet — none left, the round ends.
fn pass<H: Host>(h: &mut H, c: &Held) -> Vec<Io> {
    let w = identity::upkeep_wakeups(h);
    let mut done: Vec<[u8; 32]> = h.get_secret(PASS_DONE).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let mut members = identity::upkeep_members(h);
    if let Some(i) = h.get_secret(LAST_MEMBER).and_then(|l| members.iter().position(|m| m.as_slice() == l.as_slice())) {
        members.rotate_left(i + 1);
    }
    // (A member passed over: why, recorded — quiet; the same reason once.)
    let idle = |h: &mut H, m: &[u8; 32], why: &str| crate::upkeep::followed(h, m, &craftworks_rules::steps::ACCOUNT, craftworks_rules::steps::REKEY_IDLE, why);
    // (A PAGE OPEN is no reason to wait: a re-key is the same pieces whoever makes it — `rules::rekey::plan` — so the
    // node re-keys beside it. 10-30: it stayed out of the way for two wake-ups after every page closed, and a page
    // going cannot tell it — measured on fz: a frame sent from `pagehide` never reaches the node.)
    // (A pass over the marked spaces only: a member with none of them is passed over, nothing said or written — R7.)
    let only: Option<Marked> = h.get_secret(ONLY).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok());
    for member in members {
        if done.contains(&member) || only.as_ref().is_some_and(|o| !o.iter().any(|(m, _)| *m == member)) {
            continue;
        }
        done.push(member);
        h.set_secret(PASS_DONE, &bincode::serialize(&done).expect("ids encode"));
        let Some((me, spaces)) = identity::upkeep_mandate(h, &member) else {
            idle(h, &member, "no mandate handed over");
            continue;
        };
        let mut all: Vec<[u8; 32]> = spaces.iter().filter(|m| m.kind == "server").map(|m| m.space).filter(|s| only.as_ref().is_none_or(|o| o.contains(&(member, *s)))).collect();
        // (THE ACCOUNT's OWN FILES first — `own_account`.)
        if let Some(d) = own_account(h, &member).filter(|d| match only.as_ref() { Some(o) => o.contains(&(member, *d)), None => own_known(h, &member) || crate::circles::wanted(h, &member) }) {
            all.insert(0, d);
        }
        if all.is_empty() {
            if only.is_none() {
                idle(h, &member, "no spaces to re-key");
            }
            continue;
        }
        h.set_secret(LAST, &w.to_le_bytes());
        h.set_secret(LAST_MEMBER, &member);
        let first = all.remove(0);
        return begin(h, c, member, me, first, all);
    }
    Vec::new()
}

/// Whether contract `id`'s answer is the round's: one it waits on, or one it asked of or put lately (never an
/// admission round's).
pub fn wants<H: Host>(h: &H, id: &[u8; 32]) -> bool {
    issued(h).contains(id)
        || load(h).is_some_and(|r| match &r.step {
            Step::Reading => r.reading.wants(id),
            Step::Writing { waiting, .. } => waiting.contains(id),
            Step::Recoding { rec, .. } => rec.wants(id),
            Step::Taking { read, .. } => read.wants(id),
            Step::Creds { waiting, .. } => waiting.contains(id),
        })
}

/// An ANSWER the round waits for (or one of its own it no longer needs: taken, nothing more). What to send next.
pub fn replied<H: Host>(h: &mut H, reply: Reply, now_ms: u64) -> Vec<Io> {
    let Some(c) = Held::of(h) else { return Vec::new() };
    let io = replied_(h, &c, reply, now_ms);
    issue(h, &c, io)
}
fn replied_<H: Host>(h: &mut H, c: &Held, reply: Reply, now_ms: u64) -> Vec<Io> {
    let Some(mut r) = load(h) else { return Vec::new() };
    // R2 (FOUNDATION "The node's rounds"): an answer moves the round — and counts as it moving (R3) — only when its
    // CURRENT step asked for it; one it issued earlier, late or duplicated, moves nothing and refreshes nothing.
    let own = match (&r.step, &reply) {
        (Step::Reading, Reply::Got { id, .. }) => r.reading.wants(id),
        (Step::Writing { waiting, .. }, Reply::Put { id, .. } | Reply::Updated { id, .. }) => waiting.contains(id),
        (Step::Recoding { rec, .. }, Reply::Got { id, .. } | Reply::Put { id, .. } | Reply::Updated { id, .. }) => rec.wants(id),
        (Step::Taking { read, .. }, Reply::Got { id, .. }) => read.wants(id),
        (Step::Creds { waiting, .. }, Reply::Got { id, .. }) => waiting.contains(id),
        (Step::Reading, Reply::Put { .. } | Reply::Updated { .. }) | (Step::Writing { .. }, Reply::Got { .. }) | (Step::Taking { .. } | Step::Creds { .. }, Reply::Put { .. } | Reply::Updated { .. }) => false,
    };
    if !own {
        return Vec::new();
    }
    r.moved = identity::upkeep_wakeups(h);
    r.moved_ms = identity::upkeep_now_ms(h);
    match (r.step.clone(), reply) {
        (Step::Reading, Reply::Got { id, state }) => {
            if !r.inputs.contains(&id) {
                r.inputs.push(id);
            }
            let io = crate::upkeep::read_got(h, &mut r.reading, &r.space, &c.codes(), id, state);
            if !r.reading.done() {
                keep(h, Some(&r));
                return io;
            }
            // (Its read done: what it took in kept — a change to one of them marks this space.)
            let mut ins = r.inputs.clone();
            ins.sort();
            h.set_secret(&inputs_key(&r.member, &r.space), &bincode::serialize(&ins).expect("ids encode"));
            plan(h, &c, r, now_ms)
        }
        (Step::Writing { rows, mut waiting, refused, blocks, after }, Reply::Put { id, ok } | Reply::Updated { id, ok }) if waiting.contains(&id) => {
            waiting.retain(|w| *w != id);
            let refused = refused || !ok;
            if !waiting.is_empty() {
                r.step = Step::Writing { rows, waiting, refused, blocks, after };
                keep(h, Some(&r));
                return Vec::new();
            }
            if refused {
                mark(h, vec![(r.member, r.space)]);
                crate::upkeep::followed(h, &r.member, &r.space, craftworks_rules::steps::FILES_WRITE_REFUSED, &format!("{}: a write was refused (the network holds more): the next round reads again", r.name));
                return next_space(h, c, r.member, r.me.clone(), r.rest.clone());
            }
            // A listing, a flush's blocks or its step answered: the rows themselves now (a flush's step first).
            if !rows.is_empty() {
                return write_step(h, c, r, rows, after, blocks);
            }
            match after {
                After::Replan => plan(h, &c, r, now_ms),
                After::Circles { sends } => {
                    let mut io = sends;
                    io.extend(plan(h, &c, r, now_ms));
                    io
                }
                After::Row { burn } => {
                    let mut io = Vec::new();
                    if let Some((old_key, old, secret)) = burn {
                        let still = rekey::key_rows(&r.reading.rows("files")).iter().any(|k| k.v.get("key").and_then(|v| v.as_str()) == Some(&table::hex(&old_key)));
                        if !still {
                            if let Some(x) = unhex32(&secret) {
                                let burns: Vec<Io> = old.iter().map(|a| Io::Put { code: crate::upkeep::Code::Piece, params: a.to_vec(), state: recode::burned(&x) }).collect();
                                // (A burn waits for the budget high: nothing reads an old piece once its row moved.)
                                crate::door::background(&burns, true);
                                // (A SOLE HOLDER's burn waits on its pages carrying the new pieces — `door::after_page_carried`:
                                // until then the new are where no page of its own reads them, and the old the file's only
                                // readable copy.)
                                let n = burns.len();
                                let out = if sole(h, &r) {
                                    note_issued(h, &c, &burns);
                                    crate::door::after_page_carried(h, burns)
                                } else {
                                    burns
                                };
                                let held = out.is_empty();
                                io.extend(out);
                                crate::upkeep::followed(h, &r.member, &r.space, craftworks_rules::steps::FILES_BURNED, &if held { format!("{}: {n} old piece(s) burned once its page carries the new (no other holder)", r.name) } else { format!("{}: {n} old piece(s) burned", r.name) });
                            }
                        }
                    }
                    io.extend(next_due(h, &c, r, now_ms));
                    io
                }
            }
        }
        (Step::Recoding { mut rec, due }, reply) => {
            let res = match reply {
                Reply::Got { id, state } => rec.got(h, &c.piece, id, state),
                Reply::Put { id, ok } => rec.put(h, &c.piece, id, ok),
                Reply::Updated { .. } => Ok(Vec::new()),
            };
            match res {
                Err(why) => {
                    crate::upkeep::followed(h, &r.member, &r.space, craftworks_rules::steps::FILES_NOT_REKEYED, &format!("{}: {}…: not re-keyed — {why}", r.name, due.short()));
                    next_due(h, &c, r, now_ms)
                }
                Ok(io) => match rec.end() {
                    Some(End::Done { row, old }) => {
                        // (Its new pieces are on this node: never read back here.)
                        set_taken(h, &r.space, &due.id, rec.new_key);
                        let burn = rec.burnable().map(|x| (old_key_of(&due), old, table::hex(&x)));
                        let root_id = rec.root.map(|root| table::hex(&crate::upkeep::id_of(&c.piece, &craftworks_files::hashed_address(&rec.new_key, &root)))).unwrap_or_default();
                        crate::upkeep::followed(h, &r.member, &r.space, craftworks_rules::steps::FILES_REKEYED, &format!("{}: {}…: re-keyed with no page open (key {}…, root contract {}…)", r.name, due.short(), &table::hex(&rec.new_key)[..8], &root_id[..root_id.len().min(12)]));
                        write_row(h, &c, r, &due, &row, burn, now_ms)
                    }
                    _ => {
                        r.step = Step::Recoding { rec, due };
                        keep(h, Some(&r));
                        io
                    }
                },
            }
        }
        (Step::Taking { mut read, take, mut out, mut queued }, Reply::Got { id, state }) => {
            out = out.saturating_sub(1);
            let res = read.got(h, &c.piece, id, state).and_then(|got| match got {
                Read::Io(io) => Ok(io),
                // (Its bytes dropped: the read is what takes the pieces here.)
                Read::Part(..) => read.next(h, &c.piece),
            });
            // (Read whole, it goes on until every piece it asked for is back — a part decodes on its first k, and the
            // maker's page asks every listed one.)
            let res = res.map(|io| let_out(h, &mut out, &mut queued, io));
            match res {
                Ok(io) if !(read.done() && queued.is_empty() && out == 0) => {
                    r.step = Step::Taking { read, take, out, queued };
                    keep(h, Some(&r));
                    io
                }
                end => {
                    let short = &take.id[..take.id.len().min(8)];
                    // (Taken: held. Not found: asked again at this space's next pass — its pieces content-addressed,
                    // the door's backoff paces it.)
                    match end {
                        Ok(_) => {
                            set_taken(h, &r.space, &take.id, take.key);
                            crate::upkeep::followed(h, &r.member, &r.space, craftworks_rules::steps::FILES_TAKEN, &format!("{}: {short}…: re-keyed by another node, read back here ({} B, key {}…)", r.name, read.size(), &table::hex(&take.key)[..8]))
                        }
                        Err(why) => crate::upkeep::followed(h, &r.member, &r.space, craftworks_rules::steps::FILES_NOT_TAKEN, &format!("{}: {short}…: re-keyed by another node, not read back — {why}", r.name)),
                    }
                    next_take(h, &c, r)
                }
            }
        }
        // (Not its own: answered above, R2. Named so the table stays whole.)
        (Step::Creds { mut waiting, mut got, d }, Reply::Got { id, state }) => {
            waiting.retain(|w| *w != id);
            got.push((id, state));
            if !waiting.is_empty() {
                r.step = Step::Creds { waiting, got, d };
                keep(h, Some(&r));
                return Vec::new();
            }
            circles_write(h, c, r, d, got, now_ms)
        }
        (Step::Reading, Reply::Put { .. } | Reply::Updated { .. }) | (Step::Writing { .. }, Reply::Got { .. } | Reply::Put { .. } | Reply::Updated { .. }) | (Step::Taking { .. } | Step::Creds { .. }, Reply::Put { .. } | Reply::Updated { .. }) => Vec::new(),
    }
}

/// A row due, as the round keeps it (its value as JSON text: the round's state is bincode).
#[derive(Debug, Clone, Serialize, Deserialize)]
struct Task {
    id: String,
    row: String,
    public: bool,
}
impl Task {
    fn of(d: &rekey::Due) -> Task {
        Task { id: d.row.id.clone(), row: serde_json::Value::Object(d.row.v.clone()).to_string(), public: d.public }
    }
    fn short(&self) -> &str {
        &self.id[..self.id.len().min(8)]
    }
}

fn old_key_of(d: &Task) -> [u8; 32] {
    serde_json::from_str::<serde_json::Value>(&d.row).ok().and_then(|v| v["key"].as_str().and_then(unhex32)).unwrap_or_default()
}

/// A REMOVAL's SALT WAITS ON ITS REMOVER's NODE — UNTIL THE EVIDENCE SAYS IT IS AWAY (G2c 3e's open item; FOUNDATION
/// "A REMOVAL WAITS ON ITS REMOVER's NODE"). Since f83f800 the salt is the removal's one writer's — its remover's node, or
/// the node that took the removal over (`keys_round::takeover`). That takeover covers a member still PLACED: a remover
/// whose node made the removal and went away before its salt left the space's files never re-keyed, no node writing it.
/// THE SAME RULE, for the salt: this node the removal's SUCCESSOR (`keys_round::SaltHeir`, named on a whole picture —
/// the same one node as the removal takeover's), the salt still owed here (the removal counted, no salt for it), the act
/// `keys_round::TAKEOVER_AGE_MS` old — it stands on the NEXT STEP of each of the remover's devices' files feeds (where
/// its salt is written) and catalogs (where a files feed it makes is listed first), read from their versioned copies (content-addressed: a salt the remover made answers the ask,
/// its push lost or not), and takes the salt over only when (a) it has stood `keys_round::TAKEOVER_WAKES` of its own
/// wake-ups and (b) every such next step has been asked `keys_round::TAKEOVER_MISSES` times and never there — a feed
/// that MOVED (the fewest asks falling) begins (a) again. Taken: `keys_round::take_salt` — the keys round names the
/// salt's generation for it (`name_salt`), the files round writes it. The salt the SAME as the remover's would be:
/// `next_salt` from the salt before and the first key change on the removal — a late remover and its successor write one
/// salt, never two.
const SALT_SINCE: &[u8] = b"identity_upkeep/rekey/salt-since";
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (3877f1d): no takeover of a removal's salt — its remover's node away after the removal, no
    /// node writes it.
    pub(crate) static NO_SALT_TAKEOVER: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
fn salt_takeover<H: Host>(h: &mut H, c: &Held, r: &Round, now_ms: u64) {
    use crate::upkeep::keys_round::{TAKEOVER_AGE_MS, TAKEOVER_MISSES, TAKEOVER_WAKES};
    #[cfg(test)]
    if NO_SALT_TAKEOVER.with(|f| f.get()) {
        return;
    }
    let key = [SALT_SINCE, &r.member[..], &r.space[..]].concat();
    let Some(heir) = crate::upkeep::keys_round::salt_heir(h, &r.member, &r.space) else {
        h.set_secret(&key, &[]);
        return;
    };
    let Some(at) = heir.removed_at else { return };
    let age = now_ms.saturating_sub(at);
    // (Not old enough: read again once it is.)
    if age < TAKEOVER_AGE_MS {
        recheck_at(h, &r.member, &r.space, at + TAKEOVER_AGE_MS);
        return;
    }
    // (The remover's devices' files feeds — and their catalogs: a device with no files feed yet lists one there first —
    // each one's next step stood on, from its copy.)
    let devices: Vec<[u8; 32]> = r.reading.writer_dids.iter().filter(|(_, d)| *d == heir.remover).map(|(n, _)| *n).collect();
    // (A remover's files feed not read WHOLE here — a row sealed under a key not held, a block still on its way — may
    // already carry the salt: no evidence of its absence. Sim kick-open seed 10: the remover's salt row was sealed on a
    // key-tree branch the successor did not hold, its read showed the salt before the removal, and it wrote a second.)
    if devices.iter().any(|n| !r.reading.own_whole(n, "files")) {
        h.set_secret(&key, &[]);
        recheck_at(h, &r.member, &r.space, now_ms + crate::versioned::WAKE_MS);
        return;
    }
    let feeds: Vec<([u8; 32], Vec<u8>, u64)> = devices.iter().flat_map(|n| [r.reading.steps_of(&c.tail, n, "-files"), r.reading.steps_of(&c.tail, n, "-tables")].concat()).collect();
    crate::versioned::next_steps(h, &feeds, "a removal's salt, its remover's node silent since the removal");
    let ids: Vec<[u8; 32]> = feeds.iter().map(|(id, _, _)| *id).collect();
    let (n, least) = crate::versioned::stall(h, &ids);
    let stalled = n > 0 && least >= TAKEOVER_MISSES;
    let w = identity::upkeep_wakeups(h);
    // (Its wait: the put-out account, the wake-up it began, the fewest asks seen last.)
    let was: Option<(String, u64, u32)> = h.get_secret(&key).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok());
    let now = match was {
        Some((d, since, last)) if d == heir.out => {
            if least < last {
                (d, w, least)
            } else if stalled && w >= since + TAKEOVER_WAKES {
                h.set_secret(&key, &[]);
                identity::upkeep_trace(h, &[format!("rekey [{}]: {} put out {} s ago, its salt not written — its remover {}'s node away by the evidence ({} wake-ups waiting, every next step of its files asked {}+ times and not there): its salt taken over here", table::hex(&r.space[..6]), d.get(12..20).unwrap_or(&d), age / 1000, heir.remover.get(12..20).unwrap_or("?"), w - since, TAKEOVER_MISSES)]);
                crate::upkeep::keys_round::take_salt(h, &r.member, &r.space, &d);
                return;
            } else {
                (d, since, least)
            }
        }
        _ => (heir.out.clone(), w, least),
    };
    h.set_secret(&key, &bincode::serialize(&now).expect("a wait encodes"));
    // (Judged again a wake-up on: the wait stood again before it lapses — `versioned::STAND_GRACE`.)
    recheck_at(h, &r.member, &r.space, now_ms + crate::versioned::WAKE_MS);
}
/// WHETHER THE SPACE's SALT WAS LAST READ UP TO ITS REMOVALS (`plan`: no new salt due) — unread yet: not known.
const SALT_WRITTEN: &[u8] = b"identity_upkeep/rekey/salt-written/";
fn salt_known_written<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> bool {
    h.get_secret(&[SALT_WRITTEN, &member[..], &space[..]].concat()).is_some_and(|b| b == [1])
}
/// (A new heir named — `keys_round::set_salt_heir`: whether its salt is written not known until the space is read.)
pub(crate) fn salt_not_known<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32]) {
    h.set_secret(&[SALT_WRITTEN, &member[..], &space[..]].concat(), &[]);
}
fn set_salt_known_written<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], written: bool) {
    if salt_known_written(h, member, space) != written {
        h.set_secret(&[SALT_WRITTEN, &member[..], &space[..]].concat(), &[written as u8]);
    }
}
/// The space read again at `at` (the node's ms — `RECHECK`, `woke`).
fn recheck_at<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], at: u64) {
    let mut re: Vec<([u8; 32], [u8; 32], u64)> = h.get_secret(RECHECK).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    re.retain(|(m, s, _)| (*m, *s) != (*member, *space));
    re.push((*member, *space, at));
    h.set_secret(RECHECK, &bincode::serialize(&re).expect("ids encode"));
}

#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (G2c 3e — before it a PAGE wrote a removal's salt too): the node never rotates the salt.
    pub(crate) static NO_ROTATE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (230c9c6's rule): EVERY node salts, from the generation it writes with — not the removal's one
    /// writer from the first key change on it (sim re-key seed 14: two salts for one removal).
    pub(crate) static EVERY_NODE_SALTS: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// THE PLAN: a new salt first; else the rows due whose turn it is now, one by one.
fn plan<H: Host>(h: &mut H, c: &Held, r: Round, now_ms: u64) -> Vec<Io> {
    if r.reading.is_account() {
        return plan_own(h, c, r, now_ms);
    }
    // Whose acts are whose: each device read → its member's DID.
    let g = rekey::governance(&r.reading, &r.reading.writer_dids, &r.owner, now_ms);
    let p = rekey::plan(&r.reading, &g, &r.roster, &r.me, now_ms);
    let st = rekey::salt(&r.reading.rows("files"));
    set_salt_known_written(h, &r.member, &r.space, p.rotate.is_none());
    #[cfg(test)]
    let p = if NO_ROTATE.with(|f| f.get()) { rekey::Plan { rotate: None, ..p } } else { p };
    if let (Some(removals), Some(was)) = (p.rotate, st.clone()) {
        // (The removal SEEN here now: its rows due from now, whoever writes the new salt — the control's `share`.)
        #[cfg(test)]
        {
            let mut rs = rot_seen(h);
            if !rs.iter().any(|(s, _)| *s == r.space) {
                rs.push((r.space, now_ms));
                h.set_secret(ROT_SEEN, &bincode::serialize(&rs).expect("ids encode"));
            }
        }
        // (THE KEY TREE CLEAN FIRST — the page's gate too: the new salt sealed with the generation written with only once
        // the tree found clean at THAT mark placed no account off the list now; else the keys round goes first — 10-28
        // review: the salt was sealed with a generation the one removed held.)
        let at = crate::account_round::clean_at(h, &r.member, &r.space);
        let latest = identity::latest_epoch(h, &r.member, r.space);
        let clean = at.as_ref().is_some_and(|(n, placed)| latest == Some(*n) && placed.iter().all(|d| r.roster.contains(d)));
        if !clean {
            // (Which way not clean — said: no clean merge marked, the mark on another generation, or one off the list.)
            let why = match &at {
                None => "no merge with nothing waiting marked yet".to_string(),
                Some((n, _)) if latest != Some(*n) => format!("marked at {n}, writing {latest:?}"),
                Some((_, placed)) => format!("{} placed off the list", placed.iter().filter(|d| !r.roster.contains(d)).count()),
            };
            crate::upkeep::followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_WAIT, &format!("{}: a member removed — the new salt waits for the key tree to be clean ({why})", r.name));
            let mut held = marked(h, WAITS_CLEAN);
            if !held.contains(&(r.member, r.space)) {
                held.push((r.member, r.space));
                h.set_secret(WAITS_CLEAN, &bincode::serialize(&held).expect("ids encode"));
            }
            return next_space(h, c, r.member, r.me.clone(), r.rest.clone());
        }
        // (THE ONE NEXT SALT — `rules::rekey::next_salt`: from the salt before and the secret of THE FIRST KEY CHANGE ON
        // THE LATEST REMOVAL (`Group::removal_generation`, as this node's keys round last named it from a whole picture),
        // so every node that writes it writes the same one, whatever key changes came after (G2c 3e — sim I-a's salts,
        // re-key seed 14: from each writer's own generation, A's node at depth 5 and B's at depth 8 wrote two salts for one
        // removal). ONE WRITER, the removal's (`keys_round::set_salt_generation`): any other node — or one that does not
        // reach that generation — writes none, and reads the writer's.)
        let named = crate::upkeep::keys_round::salt_generation(h, &r.member, &r.space);
        #[cfg(test)]
        let named = if EVERY_NODE_SALTS.with(|f| f.get()) { latest } else { named };
        let Some(secret) = named.and_then(|n| identity::epoch_secret(h, &r.member, r.space, n)) else {
            // (…ITS REMOVER's NODE AWAY BEFORE ITS SALT, THIS NODE its successor: taken over by the evidence —
            // `salt_takeover`.)
            if named.is_none() {
                salt_takeover(h, c, &r, now_ms);
            }
            crate::upkeep::followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_WAIT, &format!("{}: a member removed — the new salt is its remover's node's (or the first key change on the removal is not held here)", r.name));
            return next_space(h, c, r.member, r.me.clone(), r.rest.clone());
        };
        let new = craftworks_rules::rekey::next_salt(&was.s, was.n, &secret);
        crate::upkeep::followed(h, &r.member, &r.space, craftworks_rules::steps::FILES_NEW_SALT, &format!("{}: a member removed: a new salt (the space's files re-key)", r.name));
        let rows = rekey::rotation(&r.reading.rows("files"), &was, new, removals);
        return write_step(h, c, r, rows, After::Replan, false);
    }
    plan_rows(h, c, r, st, &p.due, now_ms)
}

#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (the page's draw, before G2c 4a): the account's own first salt drawn by each device.
    pub(crate) static OWN_RANDOM_SALT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (the page's own re-key, before G2c 4a): the account's own salt never rotated on a removal.
    pub(crate) static OWN_NO_ROTATE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (7019c74): a read not whole ends the round, read again only on a later mark.
    pub(crate) static OWN_NO_REREAD: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// THE PLAN FOR THE ACCOUNT's OWN FILES (`own_account`): its first salt (asked), a new salt per removal of a device, then
/// the rows due — the account's DEVICES taking turns (`rules::rekey::plan`, its members the devices' keys).
fn plan_own<H: Host>(h: &mut H, c: &Held, mut r: Round, now_ms: u64) -> Vec<Io> {
    // THE ACCOUNT's CIRCLES first (`circles_step`), where kept here (its `people` read).
    if !r.circled && r.reading.asks("people") {
        return circles_step(h, c, r, now_ms);
    }
    let files = r.reading.rows("files");
    let st = rekey::salt(&files);
    let devices: Vec<String> = r.reading.writer_dids.iter().map(|(n, _)| table::hex(n)).collect();
    let mine = identity::upkeep_space_writer(h, &r.member).map(|k| table::hex(&k)).unwrap_or_default();
    r.roster = devices.clone();
    let wait = |h: &mut H, r: &Round, why: &str| crate::upkeep::followed_now(h, &r.member, &r.space, craftworks_rules::steps::KEYS_WAIT, &format!("{}: {why}", r.name));
    let (Some(seed), Some((did, _))) = (identity::upkeep_device_seed(h, &r.member), identity::upkeep_account(h, &r.member)) else {
        return next_space(h, c, r.member, r.me.clone(), r.rest.clone());
    };
    // NOT READ WHOLE — a feed or catalog unread, its directory not there, or NO SALT where one was seen here (the salt rows
    // are never deleted: a read without them found none of the account's feeds — its devices' catalogs not listed by the
    // directory it read, or its writers not known yet): nothing decided from it — no salt, no removal's, no keep — and
    // READ AGAIN at the next wake-up until it is. (Live k87-rot 12-14 on 7019c74: fy's node read its own files the
    // moment the removal's key change marked them — "0 row(s) of files read", none unread — the round over and never run
    // again: the own file never re-keyed under the removal's salt.)
    #[cfg(test)]
    let no_reread = OWN_NO_REREAD.with(|f| f.get());
    #[cfg(not(test))]
    let no_reread = false;
    let seen = h.get_secret(&[OWN_SALT_SEEN, &r.member[..]].concat()).is_some_and(|b| b == [1]);
    if (!r.reading.table_read_whole("files") || (seen && st.is_none())) && !no_reread {
        wait(h, &r, &format!("the files not read whole ({} row(s); {:?}) — read again at the next wake-up", files.len(), r.reading.feeds_unread));
        mark(h, vec![(r.member, r.space)]);
        return next_space(h, c, r.member, r.me.clone(), r.rest.clone());
    }
    let (mut g, saved) = crate::account_round::saved_tree(h, &r.member, &did, &seed);
    // KEEP OWN (file-keys.js `keepOwn`, the page's before G2c 4a unit c): each upload this person made to a space (`u/<id>`,
    // the page's record at upload — `files.put`) whose space the mandate no longer names (removed, or left) ADOPTED into
    // their own files (`k/<id>`, `n` -2 — copied under their own salt while its old key still reads), the record taken.
    // From the mandate whole (`space.mine.strict`) and the files read whole; a space just known of is still named.
    if let Some((_, spaces)) = identity::upkeep_mandate(h, &r.member).filter(|_| r.reading.table_read_whole("files")) {
        let rows = keep_own(&files, &spaces.iter().map(|m| identity::hex(&m.space)).collect::<Vec<_>>(), now_ms);
        #[cfg(test)]
        let rows = if NO_KEEP_OWN.with(|f| f.get()) { Vec::new() } else { rows };
        if !rows.is_empty() {
            let n = rows.iter().filter(|(_, v)| v.is_some()).count();
            crate::upkeep::followed(h, &r.member, &r.space, craftworks_rules::steps::FILES_READ, &format!("{}: {n} upload(s) to a space left kept as their own", r.name));
            set_own_salt_asked(h, &r.member, n > 0 || own_salt_asked(h, &r.member));
            return write_step(h, c, r, rows, After::Replan, false);
        }
    }
    let Some(was) = st else {
        // NO SALT: the first only where a page asked (about to upload) or a row waits to be copied under it (adopted, `n`
        // -2 — file-keys.js `pass(null)` drew one for it before, G2c 4a unit d), from a read WHOLE (a feed not read may
        // hold one).
        if !own_salt_asked(h, &r.member) && !rekey::key_rows(&files).iter().any(|k| k.n() == -2) {
            return plan_rows(h, c, r, None, &[], now_ms);
        }
        if !r.reading.table_read_whole("files") {
            wait(h, &r, &format!("the first salt waits — the files not read whole ({:?})", r.reading.feeds_unread));
            return next_space(h, c, r.member, r.me.clone(), r.rest.clone());
        }
        // (A device removed BEFORE the first upload held the first key change: the salt from the first key change on the
        // latest removal then, made after that many removals — never one a removed device derives.)
        let removed = if saved { g.removals() } else { 0 };
        let first = if !saved { None } else if removed > 0 { g.removal_generation().map(|x| x.0) } else { g.first_generation_number() };
        let secret = first.and_then(|n| g.generations().into_iter().find(|(x, _)| *x == n).map(|(_, s)| s).or_else(|| identity::account_epoch_secret(h, &r.member, n)));
        let Some(secret) = secret else {
            wait(h, &r, &format!("the first salt waits — the account tree's first key change ({first:?}) not held here"));
            return next_space(h, c, r.member, r.me.clone(), r.rest.clone());
        };
        #[cfg(test)]
        let secret = if OWN_RANDOM_SALT.with(|f| f.get()) { blake3::derive_key("sim: a device's own first salt", &r.member) } else { secret };
        let salt = craftworks_rules::rekey::first_salt(&secret);
        let rows: Vec<(Vec<u8>, Option<Vec<u8>>)> = craftworks_rules::rekey::first_salt_rows(&salt).into_iter().map(|(k, v)| (k.clone().into_bytes(), Some(if k == "salt" { serde_json::json!({ "s": identity::hex(&salt), "n": 0, "removals": removed }).to_string() } else { v }.into_bytes()))).collect();
        crate::upkeep::followed(h, &r.member, &r.space, craftworks_rules::steps::FILES_NEW_SALT, &format!("{}: its first salt written (an upload asked)", r.name));
        return write_step(h, c, r, rows, After::Replan, false);
    };
    set_own_salt_asked(h, &r.member, false);
    if !h.get_secret(&[OWN_SALT_SEEN, &r.member[..]].concat()).is_some_and(|b| b == [1]) {
        h.set_secret(&[OWN_SALT_SEEN, &r.member[..]].concat(), &[1]);
    }
    // A DEVICE REMOVED since the salt (the account tree's graph counts more removals than the salt was made after): a new
    // salt, from the first key change on the latest removal — every device that stays reaches it, the removed one never.
    let removals = if saved { g.removals() } else { 0 };
    #[cfg(test)]
    let removals = if OWN_NO_ROTATE.with(|f| f.get()) { was.removals } else { removals };
    if removals > was.removals {
        let Some((n, secret)) = g.removal_generation() else {
            wait(h, &r, "a device removed — the first key change on the removal not reached here");
            return next_space(h, c, r.member, r.me.clone(), r.rest.clone());
        };
        // (Sealed with a generation the removed device does not hold: the identity's writing mark on the tree's current
        // generation, past the removal.)
        let current = g.current_now().map(|x| x.0);
        let writing = identity::account_writing_epoch(h, &r.member);
        if current.is_none() || writing != current {
            wait(h, &r, &format!("a device removed — the new salt waits for the account's writing mark to reach its current generation (marked {writing:?}, current {current:?})"));
            return next_space(h, c, r.member, r.me.clone(), r.rest.clone());
        }
        let new = craftworks_rules::rekey::next_salt(&was.s, was.n, &secret);
        crate::upkeep::followed(h, &r.member, &r.space, craftworks_rules::steps::FILES_NEW_SALT, &format!("{}: a device removed: a new salt (from generation {n}; the own files re-key)", r.name));
        let rows = rekey::rotation(&files, &was, new, removals);
        return write_step(h, c, r, rows, After::Replan, false);
    }
    // THE ROWS DUE (`rules::rekey::plan`, the page's `pass(null)` too): under an older salt, adopted, no longer public —
    // every name reads in public for a person's own files (`rules::rekey::subject`: no policy).
    let keys = rekey::key_rows(&files);
    let progress = |id: &str| files.get(format!("p/{id}").as_bytes()).and_then(|p| serde_json::from_slice::<serde_json::Value>(&p.value).ok()).and_then(|v| v["at"].as_u64()).unwrap_or(0);
    let input: Vec<craftworks_rules::rekey::Row> = keys.iter().map(|k| craftworks_rules::rekey::Row { id: k.id.clone(), n: k.n(), public: k.public(), app: k.subject(), moved: k.at().max(progress(&k.id)) }).collect();
    let p = craftworks_rules::rekey::plan(Some((was.n, was.removals)), &[], &devices, &[], &[], &input, &|_| true, &mine, now_ms);
    let due: Vec<rekey::Due> = p.due.into_iter().filter_map(|d| Some(rekey::Due { row: keys.iter().find(|k| k.id == d.id)?.clone(), public: d.public, moved: d.moved, turn: d.turn })).collect();
    plan_rows(h, c, r, Some(was), &due, now_ms)
}

#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (the page's `keepOwn` gone, nothing in its place): uploads to a space left never kept.
    pub(crate) static NO_KEEP_OWN: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// KEEP OWN's rows (`plan_own`): each record `u/<id>` of an upload to a space not `inside` — its key row adopted (`n` -2,
/// unless one is there) and the record taken (`None`).
pub(crate) fn keep_own(files: &std::collections::BTreeMap<Vec<u8>, craftworks_feed::Row>, inside: &[String], now_ms: u64) -> Vec<(Vec<u8>, Option<Vec<u8>>)> {
    let keys = rekey::key_rows(files);
    let mut out = Vec::new();
    for (k, row) in files {
        let Some(id) = std::str::from_utf8(k).ok().and_then(|k| k.strip_prefix("u/")) else { continue };
        let Ok(v) = serde_json::from_slice::<serde_json::Value>(&row.value) else { continue };
        let Some(sp) = v["in"].as_str() else { continue };
        if inside.iter().any(|x| x == sp) {
            continue;
        }
        if !keys.iter().any(|x| x.id == id) {
            let mut f = serde_json::Map::new();
            for n in ["key", "root", "b", "h", "app"] {
                if let Some(x) = v.get(n).filter(|x| !x.is_null()) {
                    f.insert(n.into(), x.clone());
                }
            }
            f.insert("pub".into(), false.into());
            f.insert("n".into(), (-2).into());
            let (kk, vv) = craftworks_rules::rekey::key_row_write(id, &f, now_ms);
            out.push((kk.into_bytes(), Some(vv.into_bytes())));
        }
        out.push((k.clone(), None));
    }
    out
}

/// THE ROWS DUE whose turn it is here now (this node's share, another's taken over), then the rows another node re-keyed
/// read back (`Taking`).
fn plan_rows<H: Host>(h: &mut H, c: &Held, mut r: Round, st: Option<rekey::Salt>, p_due: &[rekey::Due], now_ms: u64) -> Vec<Io> {
    r.salt = st.map(|s| (s.s, s.n));
    // EVERY DUE ROW, at once (`share`).
    let mine = share(h, &r, p_due, now_ms);
    held_since_keep(h, &r.space, &mine.iter().map(|d| d.row.id.clone()).collect::<Vec<_>>());
    // (Another's row taken over — the control's share only: every row is this node's now, paced as its own.)
    #[cfg(test)]
    {
        r.over = if SHARED.with(|f| f.get()) { mine.iter().filter(|d| d.turn > 0).map(|d| d.row.id.clone()).collect() } else { Vec::new() };
    }
    #[cfg(not(test))]
    {
        r.over = Vec::new();
    }
    let queue: Vec<Task> = mine.iter().map(Task::of).collect();
    // What it found, SAID — always (a round that does nothing is otherwise silent): what it read, what is due.
    {
        let name = r.name.clone();
        let files = r.reading.rows("files");
        let notes = if r.reading.feeds_unread.is_empty() { String::new() } else { format!(" ({:?})", r.reading.feeds_unread) };
        crate::upkeep::followed(
            h,
            &r.member,
            &r.space,
            craftworks_rules::steps::FILES_READ,
            &format!(
                "{name}: {} row(s) of files read{notes}; {} file(s) due, re-keyed now",
                files.len(),
                queue.len(),
            ),
        );
    }
    r.queue = queue;
    // THE ROWS ANOTHER NODE RE-KEYED (keyed under a salt after the first, not due here, not held here yet): taken once
    // each, after this node's own re-keys (`Taking`).
    let held = taken(h, &r.space);
    r.take = rekey::key_rows(&r.reading.rows("files"))
        .into_iter()
        .filter(|k| k.n() >= 1 && !r.queue.iter().any(|d| d.id == k.id) && !p_due.iter().any(|d| d.row.id == k.id))
        .filter_map(|k| {
            let key = k.v.get("key").and_then(|v| v.as_str()).and_then(unhex32)?;
            let root = k.v.get("root").and_then(|v| v.as_str()).and_then(unhex32)?;
            (!held.contains(&(k.id.clone(), key))).then_some(Take { id: k.id, key, root })
        })
        .collect();
    next_due(h, c, r, now_ms)
}

/// EVERY MEMBER's NODE RE-KEYS EVERY DUE ROW AT ONCE (owner 12-20: no single-node dependence — FOUNDATION "NOTHING A
/// NEWCOMER's PLACEMENT NEEDS WAITS ON ONE NODE"): a re-key's pieces come from the file and the salt alone (`rekey`:
/// "two doing one make the same pieces"), so whoever writes a row writes the same key and root, and rows only move
/// forward; what each node pays is paced by its own duty budget (`HELD_MAX_MS`, `at_floor`). (Before, 12-10 to 12-20: a
/// SHARE — the members ranked per row, the k-th's node taking a row over only after `k × 60 s` — kept here only as the
/// test's control, `SHARED`.)
#[cfg(test)]
pub const TAKEOVER_MS: u64 = 60_000;
/// When this node first saw a space's REMOVAL (its rows due from then): (space, the node's ms) — the control's.
#[cfg(test)]
const ROT_SEEN: &[u8] = b"identity_upkeep/rekey/rot-seen";
#[cfg(test)]
fn rot_seen<H: Host>(h: &H) -> Vec<([u8; 32], u64)> {
    h.get_secret(ROT_SEEN).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
#[cfg(test)]
const DUE_SEEN: &[u8] = b"identity_upkeep/rekey/due-seen";
/// THIS NODE's OWN SHARE first held for the budget: (space, row, when — the node's ms, whether the space was read again
/// at the floor) — kept across the round begun again (`woke`), let go when the row is written or no longer due.
const HELD_SINCE: &[u8] = b"identity_upkeep/rekey/held-since";
type HeldSince = Vec<([u8; 32], String, u64, bool)>;
fn held_since<H: Host>(h: &H, space: &[u8; 32], id: &str) -> Option<(u64, bool)> {
    let v: HeldSince = h.get_secret(HELD_SINCE).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    v.into_iter().find(|(s, i, _, _)| s == space && i == id).map(|(_, _, ms, again)| (ms, again))
}
fn held_since_set<H: Host>(h: &mut H, space: &[u8; 32], id: &str, ms: u64, again: bool) {
    let mut v: HeldSince = h.get_secret(HELD_SINCE).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    v.retain(|(s, i, _, _)| !(s == space && i == id));
    v.push((*space, id.to_string(), ms, again));
    h.set_secret(HELD_SINCE, &bincode::serialize(&v).expect("rows encode"));
}
/// A space's rows let go of `HELD_SINCE` but those still `due`.
fn held_since_keep<H: Host>(h: &mut H, space: &[u8; 32], due: &[String]) {
    let Some(v) = h.get_secret(HELD_SINCE).and_then(|b| bincode::deserialize::<HeldSince>(&b).ok()) else { return };
    let n = v.len();
    let v: HeldSince = v.into_iter().filter(|(s, i, _, _)| s != space || due.contains(i)).collect();
    if v.len() != n {
        h.set_secret(HELD_SINCE, &bincode::serialize(&v).expect("rows encode"));
    }
}
const RECHECK: &[u8] = b"identity_upkeep/rekey/recheck";
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (the share, 12-10 to 12-20): this node's own rows at once, another's after its rank's wait.
    pub(crate) static SHARED: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// The rows this node re-keys now: every due row (`SHARED`, the test's control: the share's rule).
fn share<H: Host>(h: &mut H, r: &Round, due: &[rekey::Due], now_ms: u64) -> Vec<rekey::Due> {
    #[cfg(not(test))]
    {
        let _ = (h, r, now_ms);
        due.to_vec()
    }
    #[cfg(test)]
    if !SHARED.with(|f| f.get()) {
        return due.to_vec();
    }
    #[cfg(test)]
    shared(h, r, due, now_ms)
}
#[cfg(test)]
fn shared<H: Host>(h: &mut H, r: &Round, due: &[rekey::Due], now_ms: u64) -> Vec<rekey::Due> {
    let mut seen: Vec<([u8; 32], String, u64)> = h.get_secret(DUE_SEEN).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let n = seen.clone();
    // (The removal first seen here: no row of it is due here later than that. None due: let go.)
    let mut rs = rot_seen(h);
    let removal_seen = rs.iter().find(|(s, _)| *s == r.space).map(|x| x.1);
    if due.is_empty() && removal_seen.is_some() {
        rs.retain(|(s, _)| *s != r.space);
        h.set_secret(ROT_SEEN, &bincode::serialize(&rs).expect("ids encode"));
    }
    // (Rows of this space no longer due: forgotten.)
    seen.retain(|(s, id, _)| *s != r.space || due.iter().any(|d| d.row.id == *id));
    let (mut mine, mut next): (Vec<rekey::Due>, Option<u64>) = (Vec::new(), None);
    for d in due {
        if d.turn <= 0 {
            mine.push(d.clone());
            continue;
        }
        let first = match seen.iter().find(|(s, id, _)| *s == r.space && *id == d.row.id) {
            Some(x) => x.2,
            None => {
                let first = removal_seen.map_or(now_ms, |t| t.min(now_ms));
                seen.push((r.space, d.row.id.clone(), first));
                first
            }
        };
        let at = first + d.turn as u64 * TAKEOVER_MS;
        if now_ms >= at {
            crate::upkeep::followed(h, &r.member, &r.space, craftworks_rules::steps::FILES_READ, &format!("{}: {}…: another member's share (turn {}), still due after {} s — taken here", r.name, &d.row.id[..d.row.id.len().min(8)], d.turn, now_ms.saturating_sub(first) / 1000));
            mine.push(d.clone());
        } else {
            next = Some(next.map_or(at, |x| x.min(at)));
        }
    }
    if seen != n {
        h.set_secret(DUE_SEEN, &bincode::serialize(&seen).expect("rows encode"));
    }
    if let Some(at) = next {
        let mut re: Vec<([u8; 32], [u8; 32], u64)> = h.get_secret(RECHECK).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
        re.retain(|(m, s, _)| (*m, *s) != (r.member, r.space));
        re.push((r.member, r.space, at));
        h.set_secret(RECHECK, &bincode::serialize(&re).expect("ids encode"));
    }
    mine
}
/// The spaces whose next takeover is due now (`share`): read again.
fn rechecks_due<H: Host>(h: &mut H) {
    let re: Vec<([u8; 32], [u8; 32], u64)> = h.get_secret(RECHECK).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    if re.is_empty() {
        return;
    }
    let now = identity::upkeep_now_ms(h);
    let (due, keep): (Vec<_>, Vec<_>) = re.into_iter().partition(|(_, _, at)| now >= *at);
    if due.is_empty() {
        return;
    }
    h.set_secret(RECHECK, &bincode::serialize(&keep).expect("ids encode"));
    mark(h, due.into_iter().map(|(m, s, _)| (m, s)).collect());
}

/// The next row another node re-keyed, read back (or the next space).
fn next_take<H: Host>(h: &mut H, c: &Held, mut r: Round) -> Vec<Io> {
    if r.take.is_empty() {
        return next_space(h, c, r.member, r.me.clone(), r.rest.clone());
    }
    let take = r.take.remove(0);
    let (read, io) = FileRead::start(TAKE_SLOT, &c.piece, take.key, take.root);
    let (mut out, mut queued) = (0, Vec::new());
    let io = let_out(h, &mut out, &mut queued, io);
    // (A READ BACK completes another node's re-key — its pieces servable here, where that node's pages read them: aged,
    // it goes at the floor.)
    r.held_ms = identity::upkeep_now_ms(h).saturating_sub(HELD_MAX_MS).max(1);
    r.step = Step::Taking { read, take, out, queued };
    keep(h, Some(&r));
    io
}
/// A file's pieces are CONTENT-ADDRESSED (the door: never subscribed, never a page's first read).
fn mark_pieces<H: Host>(h: &mut H, io: Vec<Io>) -> Vec<Io> {
    let ids: Vec<[u8; 32]> = io.iter().filter_map(|x| if let Io::Get { id, .. } = x { Some(*id) } else { None }).collect();
    crate::door::content_addressed(h, &ids);
    io
}

/// The next due row re-keyed (or the next space).
fn next_due<H: Host>(h: &mut H, c: &Held, mut r: Round, now_ms: u64) -> Vec<Io> {
    while !r.queue.is_empty() {
        let due = r.queue.remove(0);
        let target = Target { salt: if due.public { None } else { r.salt } };
        if !due.public && r.salt.is_none() {
            continue;
        }
        match Recode::start(&c.piece, &due.id, &due.row, &target) {
            Ok((rec, io)) => {
                if rec.same() {
                    let End::Same { row } = rec.same_row() else { continue };
                    return write_row(h, c, r, &due, &row, None, now_ms);
                }
                if !crate::upkeep::creates() {
                    crate::upkeep::followed(h, &r.member, &r.space, craftworks_rules::steps::FILES_LEFT, &format!("{}: {}…: its new pieces would stay on this node", r.name, due.short()));
                    continue;
                }
                // (A FILE's hold begins with it; another member's share taken over starts AGED — its owner had its time,
                // so its parts go at the floor at once, `at_floor`.)
                r.held_ms = if r.over.contains(&due.id) { now_ms.saturating_sub(HELD_MAX_MS).max(1) } else { held_since(h, &r.space, &due.id).map_or(0, |x| x.0) };
                r.step = Step::Recoding { rec, due };
                keep(h, Some(&r));
                return io;
            }
            Err(why) => crate::upkeep::followed(h, &r.member, &r.space, craftworks_rules::steps::FILES_LEFT, &format!("{}: {}…: {why}", r.name, due.short())),
        }
    }
    next_take(h, c, r)
}

/// A re-keyed row written (its page progress cleared in the same step), then its old pieces burned.
fn write_row<H: Host>(h: &mut H, c: &Held, r: Round, due: &Task, row: &str, burn: Option<([u8; 32], Vec<[u8; 32]>, String)>, now_ms: u64) -> Vec<Io> {
    // (`rekey::key_row_write`, the page's too.)
    let (k, v) = craftworks_rules::rekey::key_row_write(&due.id, &serde_json::from_str(row).unwrap_or_default(), now_ms);
    let rows = vec![
        (k.into_bytes(), Some(v.into_bytes())),
        (format!("p/{}", due.id).into_bytes(), None),
    ];
    write_step(h, c, r, rows, After::Row { burn }, false)
}

/// One step of a write (listing first when the feed is new, a flush when due: then the rows again once answered).
/// `blocks_put`: a flush's blocks were confirmed (its step now).
fn write_step<H: Host>(h: &mut H, c: &Held, mut r: Round, rows: Vec<(Vec<u8>, Option<Vec<u8>>)>, after: After, blocks_put: bool) -> Vec<Io> {
    let nonce: [u8; 12] = identity::upkeep_random(h).map(|b| b[..12].try_into().expect("12")).unwrap_or([0; 12]);
    let table = table_of(&after);
    match write::rows(h, &r.member, &c.codes(), &mut r.reading, table, &rows, nonce, blocks_put, crate::upkeep::creates()) {
        Ok(Next::Done(sent)) => {
            r.step = Step::Writing { rows: Vec::new(), waiting: sent.confirm, refused: false, blocks: false, after };
            keep(h, Some(&r));
            sent.io
        }
        Ok(Next::More(sent)) => {
            // A listing, a flush's blocks or its step: once answered, the same rows again.
            r.step = Step::Writing { rows, waiting: sent.confirm, refused: false, blocks: sent.blocks, after };
            keep(h, Some(&r));
            sent.io
        }
        Err(why) => {
            crate::upkeep::followed(h, &r.member, &r.space, craftworks_rules::steps::FILES_NOT_WRITTEN, &format!("{}: {why}", r.name));
            next_space(h, c, r.member, r.me.clone(), r.rest.clone())
        }
    }
}

/// THE ACCOUNT's CIRCLES (G2c 4a — circles.js `sync`, the page's before; `circles`): decided from its `people` READ
/// WHOLE, its inbox's notices and its card's follow rule — the same on every device's node, written at once:
///  1. the holders' inbox keys not known here read first (their cards — `Reading::cards_of`, once a round);
///  2. each circle's VIEW kept (`circles::view`, at `member ‖ the account`) — changed, its circles' rounds MARKED (they
///     keep their lists to it: `acts::kept`, `Group::Circle`);
///  3. each credential table that moves READ (`Step::Creds`), then written on what it holds (`circles_write`).
fn circles_step<H: Host>(h: &mut H, c: &Held, mut r: Round, now_ms: u64) -> Vec<Io> {
    let wait = |h: &mut H, r: &Round, why: &str| crate::upkeep::followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_WAIT, &format!("your circles: {why}"));
    if !r.reading.table_read_whole("people") {
        wait(h, &r, &format!("`people` not read whole ({:?}) — read again at the next wake-up", r.reading.feeds_unread));
        mark(h, vec![(r.member, r.space)]);
        r.circled = true;
        return plan_own(h, c, r, now_ms);
    }
    let Some(names) = identity::upkeep_names(h, &r.member) else {
        r.circled = true;
        return plan_own(h, c, r, now_ms);
    };
    let (people, notices, rule) = (r.reading.rows("people"), crate::circles::notices(h, &r.member), crate::circles::rule(h, &r.member));
    let d = crate::circles::decide(&crate::circles::Inputs { me: &r.me, names: &names, people: &people, notices: &notices, rule: rule.as_deref() });
    crate::circles::keep_inbox_keys(h, &r.member, &r.reading.inbox_keys);
    let known = crate::circles::inbox_keys(h, &r.member);
    // 1. THE HOLDERS' INBOX KEYS: their cards read, once a round (a card naming none: told nothing — the page's
    // `index.send` refused the same).
    let missing: Vec<[u8; 32]> = crate::circles::inbox_wanted(&d, &known).iter().filter_map(|x| craftworks_account::did_bytes(x)).collect();
    if !missing.is_empty() && !r.reading.cards_asked() {
        let io = r.reading.cards_of(&c.codes(), &missing);
        r.step = Step::Reading;
        keep(h, Some(&r));
        return io;
    }
    // 2. EACH CIRCLE's VIEW: changed, its circles marked.
    let view = crate::circles::view(&d, &known);
    if crate::upkeep::keys_round::group_view_kept(h, &r.member, &r.space).as_ref() != Some(&view) {
        crate::upkeep::keys_round::set_group_view(h, &r.member, &r.space, &view);
        let circles: Vec<([u8; 32], [u8; 32])> = identity::upkeep_mandate(h, &r.member).map(|(_, s)| s).unwrap_or_default().iter().filter(|s| s.group.as_deref().is_some_and(|g| g.starts_with("circle:"))).map(|s| (r.member, s.space)).collect();
        crate::upkeep::mark(h, circles);
    }
    r.circled = true;
    if d.people.is_empty() {
        return plan_own(h, c, r, now_ms);
    }
    crate::upkeep::followed(h, &r.member, &r.space, craftworks_rules::steps::FILES_READ, &format!("your circles: {} row(s) of people owed — {} credential(s) handed, {} taken back", d.people.len(), d.issue.len(), d.revoke.len()));
    // 3. THE CREDENTIAL TABLES THAT MOVE, read first.
    let Some((_, data)) = identity::upkeep_account(h, &r.member) else { return plan_own(h, c, r, now_ms) };
    let data_pub = ed25519_dalek::SigningKey::from_bytes(&data).verifying_key().to_bytes();
    let waiting: Vec<[u8; 32]> = d.issue.iter().map(|x| x.token.clone()).chain(d.revoke.iter().map(|x| x.2.clone())).map(|t| cred_open(c, &data_pub, &t).id_bytes()).collect();
    if waiting.is_empty() {
        return circles_write(h, c, r, d, Vec::new(), now_ms);
    }
    let io = waiting.iter().map(|id| Io::Get { id: *id, subscribe: r.reading.follow }).collect();
    r.step = Step::Creds { waiting, got: Vec::new(), d };
    keep(h, Some(&r));
    io
}
/// A WRITE CREDENTIAL's TABLE (directory.js `credTable`): the account's public tail named by its token, under its data key.
fn cred_open(c: &Held, data_pub: &[u8; 32], token: &str) -> craftworks_data::Open {
    let mut o = craftworks_data::Open::new(&c.tail, data_pub, token);
    o.public = true;
    o
}
/// THE CIRCLES' WRITES, on the credential tables as read (`got`): each new token LISTED in the account's directory
/// (storage.js `publicTail` unlisted: `listInDirectory` before the make — what a data-key rotation moves,
/// `account_round::move_shared`), each table's `for` written (handed) or cleared (taken back), all signed with the data
/// key; then — every one taken — the `people` rows, then the holders told (`After::Circles`). A directory that will not
/// take a row now (due a flush: its page flushes it) hands nothing this round — the rest goes on.
fn circles_write<H: Host>(h: &mut H, c: &Held, r: Round, mut d: crate::circles::Decided, got: Vec<([u8; 32], Option<Vec<u8>>)>, now_ms: u64) -> Vec<Io> {
    let Some((_, data)) = identity::upkeep_account(h, &r.member) else { return next_space(h, c, r.member, r.me.clone(), r.rest.clone()) };
    let data_pub = ed25519_dalek::SigningKey::from_bytes(&data).verifying_key().to_bytes();
    let mut io = Vec::new();
    let mut waiting = Vec::new();
    let mut said = Vec::new();
    // THE DIRECTORY: each new token listed (`data::catalog_value` blinded, at the relation's `at`).
    if !d.issue.is_empty() {
        let listed = r.reading.directory_held().and_then(|(state, blocks, rows)| {
            let names = identity::upkeep_names(h, &r.member)?;
            let add: Vec<(Vec<u8>, Vec<u8>)> = d.issue.iter().filter(|x| !rows.contains_key(x.token.as_bytes())).map(|x| (x.token.clone().into_bytes(), craftworks_data::catalog_value(craftworks_data::Place::Blinded, Some(x.at)))).collect();
            if add.is_empty() {
                return Some(None);
            }
            let mut o = craftworks_data::Open::new(&c.tail, &data_pub, identity::CATALOG);
            o.set_table_key(identity::table_key(&names, identity::CATALOG, 0));
            o.absorb(&state);
            for (cid, st) in &blocks {
                o.absorb_block(cid, st);
            }
            let step = o.prepare_rows(&add)?;
            Some(crate::write::signed_with(h, &r.member, &mut o, step, identity::upkeep_sign_channel).ok().map(|x| (o.id_bytes(), x)))
        });
        match listed {
            Some(Some((id, x))) => {
                waiting.push(id);
                io.push(x);
            }
            Some(None) => {}
            None => {
                said.push("the directory takes no row now (not read whole, or due a flush) — no credential handed this round".to_string());
                let gone: Vec<Vec<u8>> = d.issue.iter().map(|x| format!("cred-{}/{}", x.circle, x.did).into_bytes()).collect();
                d.people.retain(|(k, _)| !gone.contains(k));
                d.issue.clear();
            }
        }
    }
    // EACH TABLE's `for`.
    let moves: Vec<(String, Vec<u8>)> = d.issue.iter().map(|x| (x.token.clone(), crate::circles::for_row(x))).chain(d.revoke.iter().map(|x| (x.2.clone(), Vec::new()))).collect();
    for (token, v) in moves {
        let mut o = cred_open(c, &data_pub, &token);
        let state = got.iter().find(|(id, _)| *id == o.id_bytes()).and_then(|(_, s)| s.clone());
        if let Some(st) = &state {
            o.absorb(st);
        }
        let now: Option<Vec<u8>> = match o.opened() {
            Ok(craftworks_data::Step::Ready(rows)) => rows.get(&b"for"[..]).cloned(),
            _ => None,
        };
        if now.as_deref().unwrap_or_default() == &v[..] {
            continue;
        }
        let Some(step) = o.prepare_rows(&[(b"for".to_vec(), v)]) else {
            said.push(format!("{}…: its table takes no row now", &token[..8]));
            continue;
        };
        match crate::write::signed_with(h, &r.member, &mut o, step, identity::upkeep_sign_channel) {
            Ok(x) => {
                waiting.push(o.id_bytes());
                io.push(x);
            }
            Err(why) => said.push(format!("{}…: not written — {why}", &token[..8])),
        }
    }
    if !said.is_empty() {
        crate::upkeep::followed(h, &r.member, &r.space, craftworks_rules::steps::FILES_NOT_WRITTEN, &format!("your circles: {}", said.join("; ")));
    }
    // THE HOLDERS TOLD, once the rows are written.
    let names = identity::upkeep_names(h, &r.member).unwrap_or_default();
    let known = crate::circles::inbox_keys(h, &r.member);
    let sends: Vec<Io> = d.issue.iter().filter_map(|x| crate::circles::told(&names, &r.me, x, known.get(&x.did)?)).collect();
    let after = After::Circles { sends };
    if waiting.is_empty() {
        if d.people.is_empty() {
            return plan_own(h, c, r, now_ms);
        }
        return write_step(h, c, r, d.people, after, false);
    }
    let mut r = r;
    r.step = Step::Writing { rows: d.people, waiting, refused: false, blocks: false, after };
    keep(h, Some(&r));
    io
}
