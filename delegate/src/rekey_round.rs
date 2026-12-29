//! THE RE-KEY ROUND with no page open (R4e): `file-keys.js`'s pass, run by upkeep for a member whose page is away —
//! each of their spaces in turn:
//!
//!   1. READ its `files`, `acts` and `pub-acts` (`table`), every member's feed merged.
//!   2. PLAN (`rekey`): a new salt if a removal is in and the group moved; the rows due, this member's turn for each.
//!   3. A new salt WRITTEN (`write`), then each due row whose turn it is now RE-KEYED (`recode`), its row written (and
//!      any page's progress for it cleared) in one step, its OLD pieces BURNED when no row still names that key.
//!
//!   4. In a SPACE SHARED with others, an upload of this account's own (`u/<id>` in its own files, with a burn secret only
//!      it holds) re-keyed since: its old copy BURNED once the new one was read whole and checked (`next_wipe`).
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
/// OLD PIECES STILL TO BURN past what the wake-up's cap left (`duty::CAP`): `(address, burn secret)` — the burn's
/// inputs, its PUT made again from them at a later wake-up (`burns_left`), never held as a PUT.
const BURNS_LEFT: &[u8] = b"identity_upkeep/rekey/burns-left";
type BurnsLeft = Vec<([u8; 32], [u8; 32])>;
fn burn_io(a: &[u8; 32], x: &[u8; 32]) -> Io {
    Io::Put { code: crate::upkeep::Code::Piece, params: a.to_vec(), state: recode::burned(x) }
}
/// The burns left, as many as the cap leaves room for now.
fn burns_left<H: Host>(h: &mut H) -> Vec<Io> {
    let mut left: BurnsLeft = h.get_secret(BURNS_LEFT).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    if left.is_empty() {
        return Vec::new();
    }
    let n = left.len().min(crate::duty::room(h));
    let io: Vec<Io> = left.drain(..n).map(|(a, x)| burn_io(&a, &x)).collect();
    if n > 0 {
        h.set_secret(BURNS_LEFT, &if left.is_empty() { Vec::new() } else { bincode::serialize(&left).expect("encodes") });
    }
    io
}
/// The new pieces and blocks the re-key in hand listed for its pages to carry — what its burn waits on (`carry_new`).
const NEW_CARRIED: &[u8] = b"identity_upkeep/rekey/new-carried";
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
/// (id, key, root) of each.
type Taken = Vec<(String, [u8; 32], [u8; 32])>;
fn taken<H: Host>(h: &H, space: &[u8; 32]) -> Taken {
    h.get_secret(&[TAKEN, &space[..]].concat()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
/// Row `id` keyed `key`: held here (re-keyed here, or taken), never read back again.
fn set_taken<H: Host>(h: &mut H, space: &[u8; 32], id: &str, key: [u8; 32], root: [u8; 32]) {
    let mut t = taken(h, space);
    t.retain(|(i, ..)| i != id);
    t.push((id.to_string(), key, root));
    h.set_secret(&[TAKEN, &space[..]].concat(), &bincode::serialize(&t).expect("ids encode"));
    // (Another space's row waiting for a copy of it: looked at again.)
    let (now, wait): (Vec<_>, Vec<_>) = waiting_copy(h).into_iter().partition(|(_, s, i)| s != space && i == id);
    if !now.is_empty() {
        h.set_secret(WAITING_COPY, &bincode::serialize(&wait).expect("ids encode"));
        mark(h, now.into_iter().map(|(m, s, _)| (m, s)).collect());
    }
}
/// A FILE ATTACHED FROM ANOTHER SPACE (`n` -2, the row's id the file's there) whose old copy could not be read — that space
/// re-keyed it first: copied from THAT SPACE's COPY NOW, where a node of the same person holds it (`taken`). Rows no copy
/// was found for yet, `(member, space, id)`: looked at again once one is held.
const WAITING_COPY: &[u8] = b"identity_upkeep/rekey/waiting-copy";
const WAITING_COPY_MAX: usize = 256;
fn waiting_copy<H: Host>(h: &H) -> Vec<([u8; 32], [u8; 32], String)> {
    h.get_secret(WAITING_COPY).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
/// The next copy to try for `due` (key, root), none of `tried`; none held: noted.
fn copy_elsewhere<H: Host>(h: &mut H, r: &Round, due: &Task, tried: &[[u8; 32]]) -> Option<([u8; 32], [u8; 32])> {
    let v: serde_json::Value = serde_json::from_str(&due.row).ok()?;
    if v["n"].as_i64().unwrap_or(-2) != -2 {
        return None;
    }
    let mut spaces: Vec<[u8; 32]> = identity::upkeep_mandate(h, &r.member).map(|(_, s)| s.into_iter().map(|s| s.space).collect()).unwrap_or_default();
    spaces.extend(own_account(h, &r.member));
    let found = spaces.iter().filter(|s| **s != r.space).flat_map(|s| taken(h, s)).find(|(id, key, _)| *id == due.id && !tried.contains(key));
    if found.is_none() {
        let mut w = waiting_copy(h);
        let one = (r.member, r.space, due.id.clone());
        if !w.contains(&one) {
            w.push(one);
            let over = w.len().saturating_sub(WAITING_COPY_MAX);
            w.drain(..over);
            h.set_secret(WAITING_COPY, &bincode::serialize(&w).expect("ids encode"));
        }
    }
    found.map(|(_, key, root)| (key, root))
}
/// (Tests: a file held of a space's.)
#[cfg(test)]
pub(crate) fn set_taken_for_tests<H: Host>(h: &mut H, space: &[u8; 32], id: &str, key: [u8; 32], root: [u8; 32]) {
    set_taken(h, space, id, key, root)
}
/// (Tests: what this node holds of a space's re-keyed rows.)
#[cfg(test)]
pub(crate) fn taken_for_tests<H: Host>(h: &H, space: &[u8; 32]) -> Vec<(String, [u8; 32])> {
    taken(h, space).into_iter().map(|(id, key, _)| (id, key)).collect()
}

/// (Tests: this account's uploads, as its own files' round notes them.)
#[cfg(test)]
pub(crate) fn note_uploads_for_tests<H: Host>(h: &mut H, member: &[u8; 32], files: &std::collections::BTreeMap<Vec<u8>, craftworks_feed::Row>) {
    note_uploads(h, member, files)
}
#[cfg(test)]
pub(crate) fn uploads_for_tests<H: Host>(h: &H, member: &[u8; 32]) -> Vec<String> {
    uploads(h, member).into_iter().map(|u| u.id).collect()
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
    /// AN UPLOAD OF THIS ACCOUNT's OWN, re-keyed since: the new copy read whole and checked, then the old one's index read
    /// and its pieces burned (`next_wipe`).
    Wiping { read: FileRead, wipe: Wipe, out: usize, queued: Vec<[u8; 32]> },
    /// THE ACCOUNT's CIRCLES (`circles_step`): the credential tables it writes read first (`waiting`; `got` as answered),
    /// then written on what they hold — `d`, what was decided.
    Creds { waiting: Vec<[u8; 32]>, got: Vec<([u8; 32], Option<Vec<u8>>)>, d: crate::circles::Decided },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
enum After {
    /// A new salt written: plan again.
    Replan,
    /// A row written: its old pieces burned (`old`, with `secret`) when no row names `old_key` any more; then the next.
    Row {
        burn: Option<([u8; 32], Vec<[u8; 32]>, String)>,
        /// Its item on the space's work list: closed by a done once the row is written.
        #[serde(default)]
        done: Option<[u8; 32]>,
    },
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
    /// A part's piece reads asked again HELD while the door's not-there is not due (`paced`), let out by a wake-up
    /// (`let_held`).
    #[serde(default)]
    held: Vec<Io>,
    /// The rows due here that are OTHER members' shares taken over (`share`).
    #[serde(default)]
    over: Vec<String>,
    /// THE ACCOUNT's CIRCLES decided this round already (`circles_step`): its files next.
    #[serde(default)]
    circled: bool,
    /// This account's uploads whose old copy was looked at this round (`next_wipe`).
    #[serde(default)]
    wiped: Vec<String>,
}

fn load<H: Host>(h: &H) -> Option<Round> {
    LIVE.with(|l| crate::live::get(l, h, ROUND))
}
fn keep<H: Host>(h: &mut H, r: Option<&Round>) {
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
/// What a round sends: each contract it names noted as the round's (its answer routed here).
/// The contract an operation names (a PUT's: its code's hash and its parameters).
pub(crate) fn id_of_io(c: &Held, x: &Io) -> [u8; 32] {
    match x {
        Io::Get { id, .. } | Io::Update { id, .. } => *id,
        Io::Put { code, params, .. } => {
            let hash = match code {
                crate::upkeep::Code::Tail => c.tail_hash,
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
    carry_new(h, c, &io);
    paced(h, io)
}
fn note_issued<H: Host>(h: &mut H, c: &Held, io: &[Io]) {
    if io.is_empty() {
        return;
    }
    let new: Vec<[u8; 32]> = io.iter().map(|x| id_of_io(c, x)).collect();
    let all = crate::bytes::ids_push(&h.get_secret(ISSUED).unwrap_or_default(), &new, ISSUED_MAX);
    h.set_secret(ISSUED, &all);
}

/// NO OTHER HOLDER of what the round in hand writes (`door::page_carry`, interim — FOUNDATION §3 "A SOLE HOLDER's WRITES ARE
/// CARRIED BY ITS PAGE"): no other device of its group will read — and so host — its new pieces and blocks. The account's
/// own files: its tree places this device alone; a space: its tree places this one leaf, and the account's tree no other
/// device. A tree not known here (no round of it left its members) is NOT judged sole: today's path. (A shared
/// space's other devices read them from this node: followed here, `door::serve`.)
fn sole<H: Host>(h: &H, r: &Round) -> bool {
    let devices = identity::upkeep_tree_members(h, &r.member, None).len();
    if own_account(h, &r.member) == Some(r.space) {
        return devices == 1;
    }
    devices <= 1 && identity::upkeep_tree_members(h, &r.member, Some(r.space)).len() == 1
}
/// The round's NEW pieces and blocks: a sole holder's listed for its pages to carry (and followed); a SHARED space's
/// followed (`door::serve`, 12-24): its other devices read them from this node, and freenet 0.2.161 – 0.2.180 serve
/// nobody a delegate's PUT its node does not use — the old pieces burned at once, the file was readable nowhere. A burn
/// is never carried: it waits on them (`door::after_page_carried`).
fn carry_new<H: Host>(h: &mut H, c: &Held, io: &[Io]) {
    let puts: Vec<([u8; 32], &Io)> = io
        .iter()
        .filter(|x| match x {
            Io::Put { code: crate::upkeep::Code::Piece, state, .. } => state.first() == Some(&2),
            Io::Put { .. } => true,
            _ => false,
        })
        .map(|x| (id_of_io(c, x), x))
        .collect();
    // (What a burn waits on: the file's pieces and blocks — never a bag item or a feed, a contract others hold too, its
    // write kept back while its bag is read, `door::hold_first`.)
    let content: Vec<([u8; 32], &Io)> = puts.iter().filter(|(_, x)| !matches!(x, Io::Put { code: crate::upkeep::Code::Bag | crate::upkeep::Code::Tail, .. })).copied().collect();
    if puts.is_empty() {
        return;
    }
    if load(h).is_some_and(|r| sole(h, &r)) {
        crate::door::page_carry(h, &puts);
    } else {
        crate::door::serve(h, &content);
    }
    if content.is_empty() {
        return;
    }
    // (…and kept as what THIS re-key's burn waits on — its own new pieces and blocks, nothing else listed.)
    let mut mine: Vec<[u8; 32]> = h.get_secret(NEW_CARRIED).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    mine.extend(content.iter().map(|(id, _)| *id).filter(|id| !mine.contains(id)).collect::<Vec<_>>());
    let over = mine.len().saturating_sub(crate::door::PAGE_CARRY_MAX);
    mine.drain(..over);
    h.set_secret(NEW_CARRIED, &bincode::serialize(&mine).expect("ids encode"));
}
/// The new pieces and blocks re-keys listed for carrying (`carry_new`) and not yet carried: what a burn waits on — those
/// carried let go here. (Never cleared at a burn: a round re-keys file after file, and a later file's pieces listed
/// before an earlier file's burn must still hold that later file's own burn.)
fn new_carried<H: Host>(h: &mut H) -> Vec<[u8; 32]> {
    let mine: Vec<[u8; 32]> = h.get_secret(NEW_CARRIED).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let listed = crate::door::unserved(h);
    let still: Vec<[u8; 32]> = mine.iter().filter(|x| listed.contains(x)).copied().collect();
    if still.len() != mine.len() {
        h.set_secret(NEW_CARRIED, &if still.is_empty() { Vec::new() } else { bincode::serialize(&still).expect("ids encode") });
    }
    still
}

/// A FILE's PIECE READS ARE BACKGROUND (FOUNDATION §3 R7): LOW in the door's queue (`door::low`) — behind every read a
/// decision waits on, under the wake-up's cap (`duty::CAP`) like everything an unprompted run sends; a page's request
/// takes them free. AN ASK AGAIN of reads answered none waits for the door's backoff (`door::not_there_yet`): asked in
/// the same chain, the door answers each NOT THERE from its own record and the part's every round comes back none at
/// once — "0 of 16 pieces found after 3 rounds", the file not re-keyed. Held in the round (`Round::held`), let out by
/// a later wake-up (`woke`).
fn paced<H: Host>(h: &mut H, io: Vec<Io>) -> Vec<Io> {
    let Some(mut r) = load(h) else { return io };
    if !matches!(r.step, Step::Recoding { .. } | Step::Taking { .. }) {
        return io;
    }
    let (gets, rest): (Vec<Io>, Vec<Io>) = io.into_iter().partition(|x| matches!(x, Io::Get { subscribe, .. } if !subscribe));
    if gets.is_empty() {
        return rest;
    }
    if r.held.is_empty() && gets.iter().any(|x| matches!(x, Io::Get { id, .. } if crate::door::not_there_yet(h, id))) {
        r.held.extend(gets);
        identity::upkeep_trace(h, &[format!("{}: piece reads asked again — {} held to a later wake-up (answered none; the door's not-there not due yet)", r.name, r.held.len())]);
        keep(h, Some(&r));
        return rest;
    }
    if !r.held.is_empty() {
        r.held.extend(gets);
        keep(h, Some(&r));
        return rest;
    }
    crate::door::low(gets.iter().filter_map(|x| if let Io::Get { id, .. } = x { Some(*id) } else { None }));
    rest.into_iter().chain(gets).collect()
}
/// A page's request (`node::carry`): the round's held reads, let out as its chain takes them. What goes out.
pub fn let_held_now<H: Host>(h: &mut H) -> Vec<Io> {
    match load(h) {
        Some(r) if !r.held.is_empty() => let_held(h, r),
        _ => Vec::new(),
    }
}
/// The held reads let out (a wake-up, or a page's request carries them) once the door would ask them of the network.
/// What goes out.
fn let_held<H: Host>(h: &mut H, mut r: Round) -> Vec<Io> {
    if r.held.iter().any(|x| matches!(x, Io::Get { id, .. } if crate::door::not_there_yet(h, id))) {
        return Vec::new();
    }
    let io = std::mem::take(&mut r.held);
    identity::upkeep_trace(h, &[format!("{}: piece reads let out — {}", r.name, io.len())]);
    keep(h, Some(&r));
    crate::door::low(io.iter().filter_map(|x| if let Io::Get { id, .. } = x { Some(*id) } else { None }));
    io
}

/// The contracts, as upkeep holds them.
pub struct Held {
    pub(crate) tail: std::borrow::Cow<'static, [u8]>,
    pub(crate) tail_hash: [u8; 32],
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
            tail: crate::codes::tail(h),
            tail_hash: crate::codes::hash(h, identity::UPKEEP_TAIL)?,
            bag: crate::codes::hash(h, identity::UPKEEP_BAG)?,
            sealed: crate::codes::hash(h, identity::UPKEEP_SEALED)?,
            block: crate::codes::hash(h, identity::UPKEEP_BLOCK)?,
            piece: crate::codes::hash(h, identity::UPKEEP_PIECE)?,
            idlog: crate::codes::hash(h, identity::UPKEEP_IDLOG)?,
            devices: crate::codes::hash(h, identity::UPKEEP_DEVICES)?,
        })
    }
    pub(crate) fn codes(&self) -> Codes<'_> {
        Codes { tail: &self.tail, tail_hash: self.tail_hash, bag_hash: self.bag, sealed_hash: self.sealed, block_hash: self.block, idlog_hash: self.idlog, devices_hash: self.devices }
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
    let r = Round { member, me, rest, space, name: m.name.clone(), owner: m.owner.clone(), roster, reading, step: Step::Reading, queue: Vec::new(), moved: identity::upkeep_wakeups(h), moved_ms: identity::upkeep_now_ms(h), salt: None, inputs: Vec::new(), take: Vec::new(), held: Vec::new(), over: Vec::new(), circled: false, wiped: Vec::new() };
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
    let r = Round { member, me, rest, space: did, name: "your own files".into(), owner: craftworks_account::did(&did), roster: Vec::new(), reading, step: Step::Reading, queue: Vec::new(), moved: identity::upkeep_wakeups(h), moved_ms: identity::upkeep_now_ms(h), salt: None, inputs: Vec::new(), take: Vec::new(), held: Vec::new(), over: Vec::new(), circled: false, wiped: Vec::new() };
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
    // (OLD PIECES LEFT TO BURN, as the cap allows — first: a burn frees what nothing reads any more.)
    let mut io = burns_left(h);
    if let (false, Some(c)) = (io.is_empty(), Held::of(h)) {
        note_issued(h, &c, &io);
    }
    io.extend(woke_round(h));
    io
}
fn woke_round<H: Host>(h: &mut H) -> Vec<Io> {
    left_a_space(h);
    let w = identity::upkeep_wakeups(h);
    if let Some(mut r) = load(h) {
        // (A PART's PIECES NOT SENT YET — the cap left the run that coded it no room, `duty::CAP`: minted again from its
        // kept bytes now, as the cap allows. The round MOVES.)
        if let (Step::Recoding { rec, .. }, Some(c)) = (&mut r.step, Held::of(h)) {
            let room = crate::duty::room(h);
            match rec.more(h, &c.piece, room) {
                Ok(io) if !io.is_empty() => {
                    r.moved = identity::upkeep_wakeups(h);
                    r.moved_ms = identity::upkeep_now_ms(h);
                    keep(h, Some(&r));
                    return issue(h, &c, io);
                }
                _ => {}
            }
        }
        // (A PART HELD — `paced`: its ask again waits for the door's backoff — WAITS, NOT STUCK: let out once due.)
        if !r.held.is_empty() {
            r.moved = identity::upkeep_wakeups(h);
            r.moved_ms = identity::upkeep_now_ms(h);
            keep(h, Some(&r));
            return let_held(h, r);
        } else {
            if !crate::upkeep::stuck(h, r.moved, r.moved_ms, &|id| wants(h, id)) {
                return Vec::new();
            }
            crate::upkeep::followed(h, &r.member, &r.space, craftworks_rules::steps::STALLED, &format!("{}: its files' re-key round did not finish: dropped", r.name));
            keep(h, None);
            // (…ITS SPACE MARKED: run again at once, never left to the next whole pass — 12-20, sim kick-remover-down
            // seed 110: the only node left to write a removal's salt had its write's round dropped, and with nothing
            // else changing, the space was never read again before rest. A keys round stalled is marked the same.)
            mark(h, vec![(r.member, r.space)]);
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
    h.get_secret(ISSUED).is_some_and(|b| crate::bytes::ids_have(&b, id))
        || load(h).is_some_and(|r| match &r.step {
            Step::Reading => r.reading.wants(id),
            Step::Writing { waiting, .. } => waiting.contains(id),
            Step::Recoding { rec, .. } => rec.wants(id),
            Step::Taking { read, .. } | Step::Wiping { read, .. } => read.wants(id),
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
        (Step::Taking { read, .. } | Step::Wiping { read, .. }, Reply::Got { id, .. }) => read.wants(id),
        (Step::Creds { waiting, .. }, Reply::Got { id, .. }) => waiting.contains(id),
        (Step::Reading, Reply::Put { .. } | Reply::Updated { .. }) | (Step::Writing { .. }, Reply::Got { .. }) | (Step::Taking { .. } | Step::Wiping { .. } | Step::Creds { .. }, Reply::Put { .. } | Reply::Updated { .. }) => false,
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
                After::Row { burn, done } => {
                    let mut io = Vec::new();
                    // (ITS ITEM CLOSED on the space's work list: another member reading the done skips it — `plan_rows`.)
                    if let Some(item) = done {
                        io.extend(crate::work::post_sealed(h, &r.member, &r.space, vec![crate::work::Entry::Done { item, result: *blake3::hash(item.as_slice()).as_bytes(), gave: Vec::new() }]));
                    }
                    if let Some((old_key, old, secret)) = burn {
                        let still = rekey::key_rows(&r.reading.rows("files")).iter().any(|k| k.v.get("key").and_then(|v| v.as_str()) == Some(&table::hex(&old_key)));
                        if !still {
                            if let Some(x) = unhex32(&secret) {
                                let deps = new_carried(h);
                                io.extend(burn_old(h, c, &r, &old, x, &deps));
                            }
                        }
                    }
                    io.extend(next_due(h, &c, r, now_ms));
                    io
                }
            }
        }
        (Step::Recoding { mut rec, due }, reply) => {
            let sized = rec.size() > 0;
            let res = match reply {
                Reply::Got { id, state } => rec.got(h, &c.piece, id, state),
                Reply::Put { id, ok } => rec.put(h, &c.piece, id, ok),
                Reply::Updated { .. } => Ok(Vec::new()),
            };
            match res {
                Err(why) => {
                    if let Some((key, root)) = copy_elsewhere(h, &r, &due, &rec.tried) {
                        let io = rec.elsewhere(&c.piece, key, root);
                        r.step = Step::Recoding { rec, due };
                        keep(h, Some(&r));
                        return io;
                    }
                    crate::upkeep::followed(h, &r.member, &r.space, craftworks_rules::steps::FILES_NOT_REKEYED, &format!("{}: {}…: not re-keyed — {why}", r.name, due.short()));
                    next_due(h, &c, r, now_ms)
                }
                // (Its size just read, nothing of it written yet.)
                Ok(_) if !sized && rec.size() > 0 && left_for_places(h, &r, &rec, &due) => next_due(h, &c, r, now_ms),
                Ok(io) => match rec.end() {
                    Some(End::Done { row, old }) => {
                        // (Its new pieces are on this node: never read back here.)
                        if let Some(root) = rec.root {
                            set_taken(h, &r.space, &due.id, rec.new_key, root);
                        }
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
                            set_taken(h, &r.space, &take.id, take.key, take.root);
                            crate::upkeep::followed(h, &r.member, &r.space, craftworks_rules::steps::FILES_TAKEN, &format!("{}: {short}…: re-keyed by another node, read back here ({} B, key {}…)", r.name, read.size(), &table::hex(&take.key)[..8]))
                        }
                        Err(why) => crate::upkeep::followed(h, &r.member, &r.space, craftworks_rules::steps::FILES_NOT_TAKEN, &format!("{}: {short}…: re-keyed by another node, not read back — {why}", r.name)),
                    }
                    next_take(h, &c, r)
                }
            }
        }
        (Step::Wiping { read, wipe, out, queued }, Reply::Got { id, state }) => wiping(h, c, r, (read, wipe, out, queued), id, state),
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
        (Step::Reading, Reply::Put { .. } | Reply::Updated { .. }) | (Step::Writing { .. }, Reply::Got { .. } | Reply::Put { .. } | Reply::Updated { .. }) | (Step::Taking { .. } | Step::Wiping { .. } | Step::Creds { .. }, Reply::Put { .. } | Reply::Updated { .. }) => Vec::new(),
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


#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (G2c 3e — before it a PAGE wrote a removal's salt too): the node never rotates the salt.
    pub(crate) static NO_ROTATE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (a salt from the LOCAL view): each node's salt as it derived it from what it had read — never
    /// derived again from the merged graph (two nodes removing one member at once: two salts numbered 1 for good).
    pub(crate) static LOCAL_SALT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// THE PLAN: a new salt first; else the rows due whose turn it is now, one by one.
fn plan<H: Host>(h: &mut H, c: &Held, r: Round, now_ms: u64) -> Vec<Io> {
    if r.reading.is_account() {
        return plan_own(h, c, r, now_ms);
    }
    // Whose acts are whose: each device read → its member's DID.
    let g = rekey::governance(&r.reading, &r.reading.writer_dids, &r.owner, now_ms);
    // THE SALTS THE MERGED GRAPH GIVES (`rekey::canonical`, 12-20): written by EVERY node that holds their generations, at
    // once — the same bytes from each — the moment its keys round names the chain from a whole picture
    // (`keys_round::salt_chain`); a salt this node or another wrote from a partial view replaced by the merge's.
    let files = r.reading.rows("files");
    let chain = crate::upkeep::keys_round::salt_chain(h, &r.member, &r.space);
    #[cfg(test)]
    let chain = if NO_ROTATE.with(|f| f.get()) { None } else { chain };
    let canon = match &chain {
        Some(chain) => rekey::canonical(&files, chain, &|n| identity::epoch_secret(h, &r.member, r.space, n)),
        None => rekey::Canon::Settled(rekey::salt(&files)),
    };
    // (THE NEGATIVE CONTROL: the salt each node derived from its own view, never derived again from the merge — a table
    // holding a salt numbered for every removal is taken as it is.)
    #[cfg(test)]
    let canon = match canon {
        rekey::Canon::Write(_, ref now) if LOCAL_SALT.with(|f| f.get()) && rekey::salt(&files).is_some_and(|st| st.n >= now.n) => rekey::Canon::Settled(rekey::salt(&files)),
        x => x,
    };
    let st = match canon {
        rekey::Canon::Settled(st) => st,
        rekey::Canon::Wait(why) => {
            crate::upkeep::followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_WAIT, &format!("{}: a member removed — its new salt waits: {why}", r.name));
            return next_space(h, c, r.member, r.me.clone(), r.rest.clone());
        }
        rekey::Canon::Write(rows, now) => {
            // (The removal SEEN here now: its rows due from now, whoever writes the new salt — the control's `share`.)
            #[cfg(test)]
            {
                let mut rs = rot_seen(h);
                if !rs.iter().any(|(s, _)| *s == r.space) {
                    rs.push((r.space, now_ms));
                    h.set_secret(ROT_SEEN, &bincode::serialize(&rs).expect("ids encode"));
                }
            }
            // (THE KEY TREE CLEAN FIRST — the page's gate too: the new salt sealed with the generation written with only
            // once the tree found clean at THAT mark placed no account off the list now; else the keys round goes first —
            // 10-28 review: the salt was sealed with a generation the one removed held.)
            let at = crate::account_round::clean_at(h, &r.member, &r.space);
            let latest = identity::latest_epoch(h, &r.member, r.space);
            let clean = at.as_ref().is_some_and(|(n, placed)| latest == Some(*n) && placed.iter().all(|d| r.roster.contains(d)));
            if !clean {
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
            crate::upkeep::followed(h, &r.member, &r.space, craftworks_rules::steps::FILES_NEW_SALT, &format!("{}: a member removed: its salt {} from the merged key tree (the space's files re-key)", r.name, now.n));
            return write_step(h, c, r, rows, After::Replan, false);
        }
    };
    let p = rekey::plan(&r.reading, &g, &r.roster, &r.me, now_ms);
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
    note_uploads(h, &r.member, &files);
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
        // (…the generation holding every removal — `Group::removal_chain`'s last: the same on every device's node.)
        let (removed, chain) = if saved { g.removal_chain(&|_| true) } else { (0, Vec::new()) };
        let first = if !saved { None } else if removed > 0 { chain.get(removed - 1).copied() } else { g.first_generation_number() };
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
    // A DEVICE REMOVED: THE SALTS THE MERGED ACCOUNT TREE GIVES (`rekey::canonical`, 12-20 — one per device removed,
    // however many of its devices' nodes removed it at once; before, each Remove operation counted and each node salted
    // from the first key change on the latest removal it had read): every device that stays reaches them, the removed
    // one never. Written by every device's node at once, the same bytes.
    let chain = if saved { g.removal_chain(&|_| true) } else { (0, Vec::new()) };
    #[cfg(test)]
    let chain = if OWN_NO_ROTATE.with(|f| f.get()) { (was.removals, chain.1) } else { chain };
    let gens = g.generations();
    let canon = rekey::canonical(&files, &chain, &|n| gens.iter().find(|(x, _)| *x == n).map(|(_, s)| *s).or_else(|| identity::account_epoch_secret(h, &r.member, n)));
    #[cfg(test)]
    let canon = match canon {
        rekey::Canon::Write(_, ref now) if LOCAL_SALT.with(|f| f.get()) && was.n >= now.n => rekey::Canon::Settled(Some(was.clone())),
        x => x,
    };
    let was = match canon {
        rekey::Canon::Settled(st) => st.unwrap_or(was),
        rekey::Canon::Wait(why) => {
            wait(h, &r, &format!("a device removed — its new salt waits: {why}"));
            return next_space(h, c, r.member, r.me.clone(), r.rest.clone());
        }
        rekey::Canon::Write(rows, now) => {
            // (Sealed with a generation the removed device does not hold: the identity's writing mark on the tree's
            // current generation, past the removal.)
            let current = g.current_now().map(|x| x.0);
            let writing = identity::account_writing_epoch(h, &r.member);
            if current.is_none() || writing != current {
                wait(h, &r, &format!("a device removed — the new salt waits for the account's writing mark to reach its current generation (marked {writing:?}, current {current:?})"));
                return next_space(h, c, r.member, r.me.clone(), r.rest.clone());
            }
            crate::upkeep::followed(h, &r.member, &r.space, craftworks_rules::steps::FILES_NEW_SALT, &format!("{}: a device removed: its salt {} from the merged account tree (the own files re-key)", r.name, now.n));
            return write_step(h, c, r, rows, After::Replan, false);
        }
    };
    // THE ROWS DUE (`rules::rekey::plan`, the page's `pass(null)` too): under an older salt, adopted, no longer public —
    // every name reads in public for a person's own files (`rules::rekey::subject`: no policy).
    let keys = rekey::key_rows(&files);
    let progress = |id: &str| files.get(format!("p/{id}").as_bytes()).and_then(|p| serde_json::from_slice::<serde_json::Value>(&p.value).ok()).and_then(|v| v["at"].as_u64()).unwrap_or(0);
    let input: Vec<craftworks_rules::rekey::Row> = keys.iter().map(|k| craftworks_rules::rekey::Row { id: k.id.clone(), n: k.n(), public: k.public(), app: k.subject(), moved: k.at().max(progress(&k.id)) }).collect();
    let p = craftworks_rules::rekey::plan(Some((was.n, was.removals)), &[], &devices, &[], &[], &input, &|_| true, &mine, now_ms);
    let mut due: Vec<rekey::Due> = p.due.into_iter().filter_map(|d| Some(rekey::Due { row: keys.iter().find(|k| k.id == d.id)?.clone(), public: d.public, moved: d.moved, turn: d.turn })).collect();
    due.extend(rekey::stale(&files, &keys, &due));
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
    // (Another's row taken over — the control's share only: every row is this node's now, paced as its own.)
    #[cfg(test)]
    {
        r.over = if SHARED.with(|f| f.get()) { mine.iter().filter(|d| d.turn > 0).map(|d| d.row.id.clone()).collect() } else { Vec::new() };
    }
    #[cfg(not(test))]
    {
        r.over = Vec::new();
    }
    let mut queue: Vec<Task> = mine.iter().map(Task::of).collect();
    // THE SPACE's WORK LIST (FOUNDATION §3 "Work lists"): each due row an item — posted (one write, the ones the list
    // lacks); a row another member's done closed, skipped; the rest taken in this node's order, `hash(node ‖ item)`.
    let mut post = None;
    if rekey_items() && crate::work::is_space(h, &r.member, &r.space) {
        let (_, done) = crate::work::seen(h, &r.space);
        let before = queue.len();
        let ids: Vec<[u8; 32]> = queue.iter().map(|t| rekey_item(t, r.salt).id()).filter(|id| done.contains(id)).collect();
        let skip = closed_lately(h, &r.member, &r.space, &ids);
        queue.retain(|t| !skip.contains(&rekey_item(t, r.salt).id()));
        let closed = before - queue.len();
        queue.sort_by_key(|t| crate::work::rank(&r.member, &rekey_item(t, r.salt).id()));
        let items: Vec<crate::work::Entry> = queue.iter().map(|t| crate::work::Entry::Item(rekey_item(t, r.salt))).collect();
        post = crate::work::post_sealed(h, &r.member, &r.space, items);
        if closed > 0 || post.is_some() {
            crate::upkeep::followed(h, &r.member, &r.space, craftworks_rules::steps::FILES_READ, &format!("{}: work list — {closed} re-key(s) done by another member, skipped; {} posted", r.name, if post.is_some() { "items" } else { "none" }));
        }
    }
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
            (!held.iter().any(|x| x.0 == k.id && x.1 == key)).then_some(Take { id: k.id, key, root })
        })
        .collect();
    let mut io: Vec<Io> = post.into_iter().collect();
    io.extend(next_due(h, c, r, now_ms));
    io
}

/// How long a done on the work list stands for a row STILL DUE here: the row it speaks of is on its way.
pub(crate) const CLOSED_FOR_MS: u64 = 10 * 60_000;
/// The due items a done closed, `(space, item, first skipped here, ms)`.
const CLOSED: &[u8] = b"identity_upkeep/rekey/closed";
/// THE DUE ITEMS (`ids`: each with a done) SKIPPED NOW: for `CLOSED_FOR_MS` from when each was first skipped here, the
/// space read again as that ends. Then the row decides, not the done: one still due (its write lost to another, or never
/// made) is re-keyed here — the same pieces whoever makes them. Items no longer due are forgotten.
fn closed_lately<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], ids: &[[u8; 32]]) -> Vec<[u8; 32]> {
    let was: Vec<([u8; 32], [u8; 32], u64)> = h.get_secret(CLOSED).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let now = identity::upkeep_now_ms(h);
    let mut all = was.clone();
    all.retain(|(s, id, _)| s != space || ids.contains(id));
    for id in ids {
        if !all.iter().any(|(s, x, _)| s == space && x == id) {
            all.push((*space, *id, now));
        }
    }
    if all != was {
        h.set_secret(CLOSED, &bincode::serialize(&all).expect("ids encode"));
    }
    let lately: Vec<([u8; 32], u64)> = all.iter().filter(|(s, _, at)| s == space && now < at.saturating_add(CLOSED_FOR_MS)).map(|(_, id, at)| (*id, at.saturating_add(CLOSED_FOR_MS))).collect();
    if let Some(at) = lately.iter().map(|x| x.1).min() {
        let mut re: Vec<([u8; 32], [u8; 32], u64)> = h.get_secret(RECHECK).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
        if !re.contains(&(*member, *space, at)) {
            re.retain(|(m, s, _)| (m, s) != (member, space));
            re.push((*member, *space, at));
            h.set_secret(RECHECK, &bincode::serialize(&re).expect("ids encode"));
        }
    }
    lately.into_iter().map(|x| x.0).collect()
}

/// EVERY MEMBER's NODE RE-KEYS EVERY DUE ROW AT ONCE (owner 12-20: no single-node dependence — FOUNDATION "NOTHING A
/// NEWCOMER's PLACEMENT NEEDS WAITS ON ONE NODE"): a re-key's pieces come from the file and the salt alone (`rekey`:
/// "two doing one make the same pieces"), so whoever writes a row writes the same key and root, and rows only move
/// forward; what each node sends is under its own wake-up's cap (`duty::CAP`). (Before, 12-10 to 12-20: a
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
/// (Tests: a space to be read again now, marked or its time come.)
#[cfg(test)]
pub(crate) fn only_due_for_tests<H: Host>(h: &H, now: u64) -> bool {
    let re: Vec<([u8; 32], [u8; 32], u64)> = h.get_secret(RECHECK).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    !marked(h, DIRTY).is_empty() || re.iter().any(|x| now >= x.2)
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
        return next_wipe(h, c, r);
    }
    let take = r.take.remove(0);
    let (read, io) = FileRead::start(TAKE_SLOT, &c.piece, take.key, take.root);
    let read = read.every();
    let (mut out, mut queued) = (0, Vec::new());
    let io = let_out(h, &mut out, &mut queued, io);
    r.step = Step::Taking { read, take, out, queued };
    keep(h, Some(&r));
    io
}
/// (Tests: `piece`, a re-key's new one, listed for a page to carry: no place left to follow it.)
#[cfg(test)]
pub(crate) fn uncarried_for_tests<H: Host>(h: &mut H, address: [u8; 32], state: Vec<u8>) {
    let c = Held::of(h).expect("the contracts held");
    let put = Io::Put { code: crate::upkeep::Code::Piece, params: address.to_vec(), state };
    let id = id_of_io(&c, &put);
    crate::door::page_carry(h, &[(id, &put)]);
    h.set_secret(NEW_CARRIED, &bincode::serialize(&vec![id]).expect("ids encode"));
}
/// OLD PIECES BURNED once the new can be read.
fn burn_old<H: Host>(h: &mut H, c: &Held, r: &Round, old: &[[u8; 32]], x: [u8; 32], deps: &[[u8; 32]]) -> Vec<Io> {
    let burns: Vec<Io> = old.iter().map(|a| burn_io(a, &x)).collect();
    // (A burn waits until the new pieces can be read — followed here, or carried by a page:
    // `door::after_page_carried`. Until then the old are the file's only readable copy.)
    let n = burns.len();
    note_issued(h, c, &burns);
    let held = crate::door::after_page_carried(h, burns, deps).is_empty();
    let out = if held {
        Vec::new()
    } else {
        // (As many as the cap leaves room for; the rest's inputs kept, burned by later wake-ups — `burns_left`.)
        let mut left: BurnsLeft = h.get_secret(BURNS_LEFT).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
        left.extend(old.iter().map(|a| (*a, x)));
        h.set_secret(BURNS_LEFT, &bincode::serialize(&left).expect("encodes"));
        burns_left(h)
    };
    crate::upkeep::followed(h, &r.member, &r.space, craftworks_rules::steps::FILES_BURNED, &if held { format!("{}: {n} old piece(s) burned once the new can be read (followed here, or carried by a page)", r.name) } else { format!("{}: {n} old piece(s) burned", r.name) });
    out
}

/// THIS ACCOUNT's UPLOADS TO SPACES that name a burn secret of its own (`u/<id>`'s `x`, the page's at upload: kept in the
/// account's own files alone), as its own files' round last read them whole: what a space's round burns from (`next_wipe`).
const UPLOADS: &[u8] = b"identity_upkeep/rekey/uploads/";
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Upload {
    space: [u8; 32],
    id: String,
    key: [u8; 32],
    root: [u8; 32],
    /// Its content's hash: what a new copy must hold before the old one goes.
    h: [u8; 32],
    x: [u8; 32],
}
fn uploads<H: Host>(h: &H, member: &[u8; 32]) -> Vec<Upload> {
    h.get_secret(&[UPLOADS, &member[..]].concat()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
fn note_uploads<H: Host>(h: &mut H, member: &[u8; 32], files: &std::collections::BTreeMap<Vec<u8>, craftworks_feed::Row>) {
    let now: Vec<Upload> = files
        .iter()
        .filter_map(|(k, row)| {
            let id = std::str::from_utf8(k).ok()?.strip_prefix("u/")?.to_string();
            let v: serde_json::Value = serde_json::from_slice(&row.value).ok()?;
            let f = |n: &str| v[n].as_str().and_then(unhex32);
            Some(Upload { space: f("in")?, id, key: f("key")?, root: f("root")?, h: f("h")?, x: f("x")? })
        })
        .collect();
    let was = uploads(h, member);
    if was == now {
        return;
    }
    h.set_secret(&[UPLOADS, &member[..]].concat(), &bincode::serialize(&now).expect("uploads encode"));
    // (A space re-keyed before this node knew the upload: looked at again.)
    let mut spaces: Vec<([u8; 32], [u8; 32])> = now.iter().filter(|u| !was.contains(u)).map(|u| (*member, u.space)).collect();
    spaces.sort();
    spaces.dedup();
    mark(h, spaces);
}

/// Old copies looked at, `(hash of the upload's key and the new copy's root, how often)`: `WIPED` once burned, left at
/// `WIPE_TRIES`.
const WIPES: &[u8] = b"identity_upkeep/rekey/wipes/";
const WIPED: u8 = u8::MAX;
const WIPE_TRIES: u8 = 5;
fn wipes<H: Host>(h: &H, member: &[u8; 32]) -> std::collections::BTreeMap<[u8; 32], u8> {
    h.get_secret(&[WIPES, &member[..]].concat()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
fn set_wipe<H: Host>(h: &mut H, member: &[u8; 32], at: [u8; 32], n: u8) {
    let mut w = wipes(h, member);
    w.insert(at, n);
    h.set_secret(&[WIPES, &member[..]].concat(), &bincode::serialize(&w).expect("tries encode"));
}

/// THE UPLOAD's OLD COPY BURNED, whatever its row names since (a second removal: nothing left there to look at).
fn wiped_key(up: &Upload) -> [u8; 32] {
    *blake3::hash(&[&up.key[..], &up.root[..], b"burned"].concat()).as_bytes()
}

/// An upload's old copy on its way out.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct Wipe {
    up: Upload,
    at: [u8; 32],
    /// The new copy still being checked: each part's hash so far. None: checked, the old one's index being read.
    parts: Option<Vec<[u8; 32]>>,
    /// The new copy's own pieces (contracts), once checked: what the burn waits on.
    new: Vec<[u8; 32]>,
}

/// THE NEXT UPLOAD OF THIS ACCOUNT whose row names another key now, its new copy held here (re-keyed here, or taken):
/// the old copy burned by its uploader's node alone, and only once the new one was READ WHOLE, holds the same content,
/// and names no burn secret (nobody can burn it after). Else the old one stays, and fades. None left: the next space.
fn next_wipe<H: Host>(h: &mut H, c: &Held, mut r: Round) -> Vec<Io> {
    let ups: Vec<Upload> = if r.reading.is_account() { Vec::new() } else { uploads(h, &r.member).into_iter().filter(|u| u.space == r.space && !r.wiped.contains(&u.id)).collect() };
    if !ups.is_empty() {
        let (rows, here, tried) = (rekey::key_rows(&r.reading.rows("files")), taken(h, &r.space), wipes(h, &r.member));
        let field = |k: &rekey::KeyRow, n: &str| k.v.get(n).and_then(|v| v.as_str()).and_then(unhex32);
        for up in ups {
            r.wiped.push(up.id.clone());
            if tried.contains_key(&wiped_key(&up)) {
                continue;
            }
            let Some((key, root)) = rows.iter().find(|k| k.id == up.id && !k.public()).and_then(|k| Some((field(k, "key")?, field(k, "root")?))) else { continue };
            // (Another row still on the old key: its pieces are that file's too.)
            if rows.iter().any(|k| field(k, "key") == Some(up.key)) || !here.iter().any(|x| x.0 == up.id && x.1 == key) {
                continue;
            }
            let at: [u8; 32] = *blake3::hash(&[up.key, key, root].concat()).as_bytes();
            let n = tried.get(&at).copied().unwrap_or(0);
            if n >= WIPE_TRIES {
                continue;
            }
            set_wipe(h, &r.member, at, n + 1);
            let (read, io) = FileRead::start(TAKE_SLOT, &c.piece, key, root);
            let (mut out, mut queued) = (0, Vec::new());
            let io = let_out(h, &mut out, &mut queued, io);
            r.step = Step::Wiping { read: read.every(), wipe: Wipe { up, at, parts: Some(Vec::new()), new: Vec::new() }, out, queued };
            keep(h, Some(&r));
            return io;
        }
    }
    look_again_for_wipes(h, &r);
    next_space(h, c, r.member, r.me.clone(), r.rest.clone())
}
/// AN OLD COPY STILL OWED ITS BURN at the end of its space's round — the new copy not read back yet, or its check cut
/// short: the space read again later though nothing in it changes (`RECHECK`), `WIPE_AGAIN_MS` from now, twice as long
/// each time, `WIPE_LOOKS` times. (Before: only a change in the space brought it back, so in a quiet space it stayed.)
const WIPE_LOOKS: u8 = 9;
pub(crate) const WIPE_AGAIN_MS: u64 = 5 * 60_000;
fn look_again_for_wipes<H: Host>(h: &mut H, r: &Round) {
    let ups: Vec<Upload> = if r.reading.is_account() { Vec::new() } else { uploads(h, &r.member).into_iter().filter(|u| u.space == r.space).collect() };
    let mut re: Vec<([u8; 32], [u8; 32], u64)> = h.get_secret(RECHECK).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    if ups.is_empty() || re.iter().any(|(m, s, _)| (*m, *s) == (r.member, r.space)) {
        return;
    }
    let (rows, tried) = (rekey::key_rows(&r.reading.rows("files")), wipes(h, &r.member));
    let field = |k: &rekey::KeyRow, n: &str| k.v.get(n).and_then(|v| v.as_str()).and_then(unhex32);
    let mut soonest: Option<u8> = None;
    for up in ups.into_iter().filter(|u| !tried.contains_key(&wiped_key(u))) {
        let Some((key, root)) = rows.iter().find(|k| k.id == up.id && !k.public()).and_then(|k| Some((field(k, "key")?, field(k, "root")?))) else { continue };
        let at: [u8; 32] = *blake3::hash(&[up.key, key, root].concat()).as_bytes();
        let looks: [u8; 32] = *blake3::hash(&[&at[..], b"looks"].concat()).as_bytes();
        let n = tried.get(&looks).copied().unwrap_or(0);
        if rows.iter().any(|k| field(k, "key") == Some(up.key)) || tried.get(&at).copied().unwrap_or(0) >= WIPE_TRIES || n >= WIPE_LOOKS {
            continue;
        }
        set_wipe(h, &r.member, looks, n + 1);
        soonest = Some(soonest.map_or(n, |x| x.min(n)));
    }
    if let Some(n) = soonest {
        re.push((r.member, r.space, identity::upkeep_now_ms(h).saturating_add(WIPE_AGAIN_MS << n)));
        h.set_secret(RECHECK, &bincode::serialize(&re).expect("ids encode"));
    }
}
/// A piece of it in (`next_wipe`): the new copy checked, then the old one's index, then its pieces burned.
fn wiping<H: Host>(h: &mut H, c: &Held, mut r: Round, (mut read, mut wipe, out, mut queued): (FileRead, Wipe, usize, Vec<[u8; 32]>), id: [u8; 32], state: Option<Vec<u8>>) -> Vec<Io> {
    let mut out = out.saturating_sub(1);
    let checking = wipe.parts.is_some();
    let res = if checking && state.as_ref().and_then(|s| crate::file_io::burn_of(s)).is_some_and(|b| b != [0; 32]) {
        Err("its new copy names a burn secret".to_string())
    } else {
        read.got(h, &c.piece, id, state).and_then(|got| match got {
            Read::Io(io) => Ok(io),
            Read::Part(g, plain) => {
                let part = read.part_hash(g, &plain);
                wipe.parts.get_or_insert_default().push(part);
                read.next(h, &c.piece)
            }
        })
    };
    let res = res.map(|io| let_out(h, &mut out, &mut queued, io));
    let short = wipe.up.id[..wipe.up.id.len().min(8)].to_string();
    let res = res.and_then(|mut io| {
        if !(read.done() && queued.is_empty() && out == 0) {
            return Ok(Some(io));
        }
        let Some(parts) = wipe.parts.take() else { return Ok(None) };
        if read.content_hash(&parts) != Some(wipe.up.h) {
            return Err("its new copy holds other content".to_string());
        }
        wipe.new = read.pieces().iter().map(|a| crate::upkeep::id_of(&c.piece, a)).collect();
        let (old, first) = FileRead::start(TAKE_SLOT, &c.piece, wipe.up.key, wipe.up.root);
        read = old.index_only();
        io.extend(let_out(h, &mut out, &mut queued, first));
        Ok(Some(io))
    });
    match res {
        Ok(Some(io)) => {
            r.step = Step::Wiping { read, wipe, out, queued };
            keep(h, Some(&r));
            io
        }
        Ok(None) => {
            set_wipe(h, &r.member, wipe.at, WIPED);
            set_wipe(h, &r.member, wiped_key(&wipe.up), WIPED);
            // (Waits on ITS OWN new copy's pieces alone. Before, on every re-key's not yet followed: another file's, no
            // place left to follow them and no page open, held it for good — check 5, 12-29: 26 pieces, 20 min and on.)
            let deps: Vec<[u8; 32]> = new_carried(h).into_iter().filter(|id| wipe.new.contains(id)).collect();
            let mut io = burn_old(h, c, &r, &read.pieces(), wipe.up.x, &deps);
            io.extend(next_wipe(h, c, r));
            io
        }
        Err(why) => {
            crate::upkeep::followed(h, &r.member, &r.space, craftworks_rules::steps::FILES_LEFT, &format!("{}: {short}…: its old copy left to fade — {why}", r.name));
            next_wipe(h, c, r)
        }
    }
}
/// A file's pieces are CONTENT-ADDRESSED (the door: never subscribed, never a page's first read).
fn mark_pieces<H: Host>(h: &mut H, io: Vec<Io>) -> Vec<Io> {
    let ids: Vec<[u8; 32]> = io.iter().filter_map(|x| if let Io::Get { id, .. } = x { Some(*id) } else { None }).collect();
    crate::door::content_addressed(h, &ids);
    io
}

/// A SHARED space's file whose new pieces this node could not serve (`door::made_places`: they are followed, and a
/// subscription is never given back) is LEFT AS IT IS, said: its row moved to pieces nobody else can read, it would open
/// nowhere but here until a page came. Its item stays on the space's list for a node with places, or a page. (A page open
/// here now: re-keyed, its page carries what is not followed.)
fn left_for_places<H: Host>(h: &mut H, r: &Round, rec: &Recode, due: &Task) -> bool {
    let (makes, places) = (rec.makes(), crate::door::made_places(h));
    if makes <= places || sole(h, r) || crate::door::page_open(h) {
        return false;
    }
    crate::upkeep::followed(h, &r.member, &r.space, craftworks_rules::steps::FILES_LEFT, &format!("{}: {}…: {makes} new contract(s) to follow, {places} place(s) left — another node's, or a page's", r.name, due.short()));
    true
}

/// The next due row re-keyed (or the next space).
fn next_due<H: Host>(h: &mut H, c: &Held, mut r: Round, now_ms: u64) -> Vec<Io> {
    while !r.queue.is_empty() {
        let due = r.queue.remove(0);
        let target = Target { salt: if due.public { None } else { r.salt }, shared: !r.reading.is_account() };
        if !due.public && r.salt.is_none() {
            // (A file attached where nothing was ever uploaded: the space's FIRST SALT asked, as an upload's page asks it —
            // `keys_round::first_salt`; written, this space is read again.)
            if r.reading.table_read_whole("files") && !crate::upkeep::keys_round::salt_asked(h, &r.member, &r.space) {
                crate::upkeep::keys_round::set_salt_asked(h, &r.member, &r.space, true);
                crate::upkeep::mark(h, vec![(r.member, r.space)]);
            }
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
                if left_for_places(h, &r, &rec, &due) {
                    continue;
                }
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
    let done = crate::work::is_space(h, &r.member, &r.space).then(|| rekey_item(due, r.salt).id());
    write_step(h, c, r, rows, After::Row { burn, done }, false)
}

/// A RE-KEY's ITEM on the space's work list (FOUNDATION §3 "Work lists"): `kind` "rekey", `target` "<file id>|<salt
/// number>|<the salt's tag>" ("|pub": a public file, keyed by its content alone) — every member that finds the row due
/// posts the same item. (THE SALT ITSELF, not its number alone: two nodes that each saw one removal their own way make two
/// salts of one number until their trees merge, and the row under the losing one is due again (`rekey::stale`). By number,
/// the done of the losing re-key closed the winning one: k90, 12-23, both nodes re-keyed in one second, each skipped the
/// other's, the row stayed on a key only one node held the pieces of, and no page could open the file.) Its pieces are the same whoever makes them (`files`: key and nonces derived, no random one), so two doing it
/// is harmless; a done read skips it.
fn rekey_item(t: &Task, salt: Option<([u8; 32], i64)>) -> crate::work::Item {
    let n = if t.public { "pub".to_string() } else { salt.map(|s| salt_name(&s)).unwrap_or_default() };
    crate::work::Item::new("rekey", &format!("{}|{n}", t.id), &[])
}
/// A salt named on the list: its number, and a hash of it that tells it from another of that number (never the salt).
fn salt_name((s, n): &([u8; 32], i64)) -> String {
    #[cfg(test)]
    if SALT_BY_NUMBER.with(|f| f.get()) {
        return n.to_string();
    }
    format!("{n}|{}", table::hex(&blake3::derive_key("craftworks rekey item salt", s)[..8]))
}
/// (Tests: the item of file `id` under salt `s`, numbered `n`.)
#[cfg(test)]
pub(crate) fn item_id_for_tests(id: &str, s: [u8; 32], n: i64) -> [u8; 32] {
    crate::work::Item::new("rekey", &format!("{id}|{}", salt_name(&(s, n))), &[]).id()
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (5362ba82's rule): a re-key's item names its salt by number alone.
    pub(crate) static SALT_BY_NUMBER: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL: the space's work list neither posted to nor read by the re-key — every due row re-keyed
    /// here, each node deriving its work from its own copies alone.
    pub(crate) static NO_REKEY_ITEMS: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
fn rekey_items() -> bool {
    #[cfg(test)]
    if NO_REKEY_ITEMS.with(|f| f.get()) {
        return false;
    }
    true
}

/// One step of a write (listing first when the feed is new, a flush when due: then the rows again once answered).
/// `blocks_put`: a flush's blocks were confirmed (its step now).
fn write_step<H: Host>(h: &mut H, c: &Held, mut r: Round, rows: Vec<(Vec<u8>, Option<Vec<u8>>)>, after: After, blocks_put: bool) -> Vec<Io> {
    let table = table_of(&after);
    match write::rows(h, &r.member, &c.codes(), &mut r.reading, table, &rows, blocks_put, crate::upkeep::creates()) {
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
///  0. whose each signed notice is: its sender's devices read with 1. (`circles::judge`);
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
    let (people, rule) = (r.reading.rows("people"), crate::circles::rule(h, &r.member));
    // 0. WHOSE EACH SIGNED NOTICE IS (`circles::judge`): the devices of the senders read last, then of those still to know.
    crate::circles::judge(h, &r.member, &r.reading.others);
    let notices = crate::circles::notices(h, &r.member);
    let senders: Vec<[u8; 32]> = if r.reading.cards_asked() { Vec::new() } else { crate::circles::senders_wanted(&notices, rule.as_deref()) };
    let d = crate::circles::decide(&crate::circles::Inputs { me: &r.me, names: &names, people: &people, notices: &notices, rule: rule.as_deref() });
    crate::circles::keep_inbox_keys(h, &r.member, &r.reading.inbox_keys);
    let known = crate::circles::inbox_keys(h, &r.member);
    // 1. THE HOLDERS' INBOX KEYS: their cards read, once a round (a card naming none: told nothing — the page's
    // `index.send` refused the same).
    let missing: Vec<[u8; 32]> = crate::circles::inbox_wanted(&d, &known).iter().filter_map(|x| craftworks_account::did_bytes(x)).collect();
    if !(missing.is_empty() && senders.is_empty()) && !r.reading.cards_asked() {
        crate::circles::asked(h, &r.member, &senders);
        let missing: Vec<[u8; 32]> = missing.into_iter().filter(|d| !senders.contains(d)).collect();
        let mut io = r.reading.cards_of(&c.codes(), &missing);
        io.extend(r.reading.devices_of(&c.codes(), &senders));
        r.step = Step::Reading;
        keep(h, Some(&r));
        return io;
    }
    // (Senders still not known — not read, or more than one round asks: again at the next wake-up, a few times each.)
    if crate::circles::senders_wanted(&notices, rule.as_deref()).iter().any(|d| crate::circles::soon(&notices, d)) {
        mark(h, vec![(r.member, r.space)]);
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
