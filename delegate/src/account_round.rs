//! K8.5 THE ACCOUNT's TREE KEPT BY THE NODE, every page of the account away (FOUNDATION "THE ACCOUNT's GROUP ON
//! BEEKEM"): what `members.account()` does on a page, here. Per member whose page is away, one round:
//!
//!   1. READ its key log, its CARD and the account's CHANNEL (the data key's tail, under its table key — and its tree's
//!      blocks once flushed); its devices contract only where the card's `devices` mark lists it, decided absent under
//!      that card's state when not there (FOUNDATION §2 "NO READ IN CASE").
//!   2. THE TREE rebuilt from the channel's operations (`o/`) through the account's check (`AccountCheck`: the devices
//!      list — current, and every device ever credentialed), as THIS device (its member: the signer of the account's
//!      MLS state kept here). Nothing kept between rounds.
//!   3. ITS GENERATIONS kept as the account's epochs: the node reads the account's new rows.
//!   4. PLACED here: the reconcile (each current device with a signed leaf added, each placed one no longer current
//!      taken out — one key change), concurrent heads resolved by the lowest placed device only, this device's own leaf
//!      (`d/`), each generation's escrows (`g/` to the words, `m/` for the account's current MLS epoch).
//!   5. WRITTEN to the channel in ONE step, signed with the data key behind the fork guard (`upkeep_sign_channel`). A
//!      channel due a flush is left to a page (a delegate's new contracts stay on its node).

use std::collections::BTreeMap;

use craftworks_data as data;
use craftworks_groups::{Account, AccountCheck, Group};
use craftworks_identity::{self as identity, Host};

use crate::reads::{self, Round};
use crate::rekey_round::Held;
use crate::upkeep::{id_of, Code, Io, Reply};

pub const ROUND: &[u8] = b"identity_account_tree/round/";
/// A space's tree as last found CLEAN here: `(the generation marked, the accounts it placed)` (`keep_generations`).
const CLEAN_AT: &[u8] = b"identity_keys/clean_at/";
/// (Written only by the writing mark moved from a SETTLED picture: `decide::keep_generations`.)
pub(crate) fn set_clean<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], n: u64, placed: Vec<String>) {
    let _ = h.set_secret(&[CLEAN_AT, &member[..], &space[..]].concat(), &bincode::serialize(&(n, placed)).expect("encodes"));
}
#[cfg(test)]
pub(crate) fn set_clean_at<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], n: u64, placed: Vec<String>) {
    set_clean(h, member, space, n, placed);
}
pub(crate) fn clean_at<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> Option<(u64, Vec<String>)> {
    h.get_secret(&[CLEAN_AT, &member[..], &space[..]].concat()).and_then(|b| bincode::deserialize(&b).ok())
}

/// ONE ROUND PER MEMBER (a node serving several accounts serves each every wake-up — one in turn left a member waiting
/// as many minutes as the node had members: fx 10-27, a test node with a member per run never reached a new one).
fn round_of(member: &[u8; 32]) -> Vec<u8> {
    [ROUND, &member[..]].concat()
}

/// The account's CHANNEL's name: the identity's (`identity::CHANNEL` — the page's `space.tables.channel` for the
/// account; fx 10-27: a name computed as a space's, `x<id>-log`, named a contract nobody made).
pub fn channel_name(_did: &[u8; 32]) -> String {
    identity::CHANNEL.to_string()
}

/// A WAKE-UP: a round for a member NEVER SERVED here, FOLLOWED now but served while not, or changed while its round
/// was out — one whose node holds the account's data key and this device's member, its own round not in flight.
pub fn woke<H: Host>(h: &mut H) -> Vec<Io> {
    let mut out = Vec::new();
    for member in identity::upkeep_members(h) {
        // (A wake-up begins only a member NEVER SERVED here, one FOLLOWED since its round read — or one changed while its
        // round was out — a change begins the rest as it is notified, FOUNDATION §3 R7. A round read while its member
        // was not followed subscribed nothing, so no change would ever begin it again: 11-25, k87-three on fz — the
        // session enlisted at its login, the round read once unfollowed (no handover yet, 17 members more recent), the
        // handover came 45 s later, and the removal's new key was never adopted with the page closed.)
        // (…and one whose round STALLED — a read never answered: `reads::stalled`, begun again as a change begins one.)
        // (…and one whose key log names a NEW CHANNEL not there yet — `new_channel_wait`: asked again on the door's backoff.)
        // (…and one whose channel is LOST — `channel_lost`: asked again on the same backoff, then written again.)
        // (…and one whose rotation's MOVE is under way — `move_shared`: what is not taken sent again, the new key kept once all is.)
        // (…and one whose channel this node no longer holds, read from its own copies — `mend`.)
        let gone = !identity::upkeep_retired(h, &member) && found_gone(h, &member);
        if served(h, &member) && !changed(h, &member) && !move_due(h, &member) && !new_channel_due(h, &member) && !lost_due(h, &member) && !gone && !identity::upkeep_escrows_over(h, &member) && !reads::stalled(h, &round_of(&member)) && !(crate::door::follows(h, &member) && !served_followed(h, &member)) {
            continue;
        }
        // (Why a member's round does not start, SAID each wake-up.) NOT KEPT OUT OF A PAGE's WAY (as a space's follower is
        // not): a page and the node reconciling at once merge, and only the lowest placed device resolves heads — waiting
        // for the page to be "away" counted completed wake-ups, which a busy node runs rarely (fx 10-27: 2 in 20 minutes,
        // a device placed after 9 minutes or not in 10).
        // A RETIRED member (moved to a newer build): this build never touches their account's tree again.
        if identity::upkeep_retired(h, &member) {
            continue;
        }
        let not: Option<String> = if identity::upkeep_account(h, &member).is_none() {
            Some("not started: the account's data key is not held here".into())
        } else if identity::upkeep_device_seed(h, &member).is_none() {
            Some("not started: this device has no member in the account's tree here".into())
        } else if reads::busy(h, &round_of(&member)) {
            Some("not started: its round is still waiting on an answer".into())
        } else {
            None
        };
        match not {
            Some(why) => identity::upkeep_account_tree_said(h, &member, &why),
            None => out.extend(start(h, member)),
        }
    }
    out
}
/// A PAGE ASKED (`Request::Decide` for the account, G2c — run inside its request): the account's round now, unless one
/// is out (then marked: begun again as it ends, as a change does).
pub fn asked<H: Host>(h: &mut H, member: [u8; 32]) -> Vec<Io> {
    if identity::upkeep_retired(h, &member) || identity::upkeep_account(h, &member).is_none() || identity::upkeep_device_seed(h, &member).is_none() {
        return Vec::new();
    }
    if reads::busy(h, &round_of(&member)) {
        let _ = h.set_secret(&[CHANGED, &member[..]].concat(), &[1]);
        return Vec::new();
    }
    start(h, member)
}

/// THE ACCOUNT's TREE AS THIS DEVICE LAST MERGED IT (`Group::save`, per member — G2c phase 2: every round merged every
/// operation from an EMPTY tree, verifying each signature again; the keys round's saved tree, R7): only what it does not
/// hold merged.
const TREE: &[u8] = b"identity_account_tree/tree/";
const TREE_KNOWN: &[u8] = b"identity_account_tree/tree-known/";
pub(crate) fn saved_tree<H: Host>(h: &H, member: &[u8; 32], did: &[u8; 32], seed: &[u8; 32]) -> (Group, bool) {
    #[cfg(test)]
    if NO_SAVED_TREE.with(|f| f.get()) {
        return (Group::empty(did, Account::of(seed)), false);
    }
    if let Some(mut g) = h.get_secret(&[TREE, &member[..]].concat()).filter(|b| !b.is_empty()).and_then(|b| Group::load(&b, Account::of(seed)).ok()) {
        if let Some(k) = h.get_secret(&[TREE_KNOWN, &member[..]].concat()) {
            g.take_known(&k);
        }
        return (g, true);
    }
    (Group::empty(did, Account::of(seed)), false)
}
pub(crate) fn keep_tree<H: Host>(h: &mut H, member: &[u8; 32], g: &Group) {
    if let Ok(b) = g.save() {
        h.set_secret(&[TREE, &member[..]].concat(), &b);
        h.set_secret(&[TREE_KNOWN, &member[..]].concat(), &g.save_known());
    }
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (k95-long-tree on 81eec94): a whole picture whose merge waits records no case — the answer
    /// names a round's from before.
    pub(crate) static NO_MERGE_CASE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
fn no_merge_case() -> bool {
    #[cfg(test)]
    return NO_MERGE_CASE.with(|f| f.get());
    #[cfg(not(test))]
    false
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (`account_tests`): every round from an empty tree, as before.
    pub(crate) static NO_SAVED_TREE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// THE KEY LOG NAMES A NEW CHANNEL NOT THERE YET (K8.7: a removal elsewhere — the key log rotated first, the remover
/// writes the new channel after): the round asked it and ends, and NOTHING ELSE begins it again — the key log does not
/// move when the channel is made, and a contract answered not there is never asked again by the door (live k87-three
/// on e6a5934, 12-19, fz: w35 "its new channel is not there yet", 677bbbf9 NOT FOUND; w36–w39 four wake-ups ran with
/// no round; w40, the probe's page asking, "its new seed kept" — the probe's 5 min out). So the round is begun again
/// on the door's backoff (1, 2, 4, then every 8 wake-ups) until the channel is there: `(wake-up due, misses)`.
const NEW_CHANNEL: &[u8] = b"identity_account_tree/new-channel/";
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (e6a5934): a new channel not there begins nothing again.
    pub(crate) static NO_NEW_CHANNEL_WAIT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
fn new_channel_wait<H: Host>(h: &mut H, member: &[u8; 32], absent: bool) {
    let key = [NEW_CHANNEL, &member[..]].concat();
    let was: Option<(u64, u32)> = h.get_secret(&key).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok());
    #[cfg(test)]
    let absent = absent && !NO_NEW_CHANNEL_WAIT.with(|f| f.get());
    if !absent {
        if was.is_some() {
            h.set_secret(&key, &[]);
        }
        return;
    }
    let misses = was.map_or(1, |(_, m)| m.saturating_add(1));
    let due = identity::upkeep_wakeups(h) + crate::door::again_after(misses);
    h.set_secret(&key, &bincode::serialize(&(due, misses)).expect("a wait encodes"));
}
fn new_channel_due<H: Host>(h: &H, member: &[u8; 32]) -> bool {
    h.get_secret(&[NEW_CHANNEL, &member[..]].concat()).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize::<(u64, u32)>(&b).ok()).is_some_and(|(due, _)| identity::upkeep_wakeups(h) >= due)
}

/// THE ACCOUNT's CHANNEL LOST: not there, a block of its tree not there, or only a state below a step read here — round
/// after round, for `LOST_FOR` wake-ups (an hour: longer than the copies' own clock takes to put it back). Then a device
/// placed in the tree it keeps WRITES IT AGAIN past the last step known here, from what it holds (`step`, `again`): the
/// operations, each generation's escrow to the words, its own leaf; every other device adds its own leaf at its next
/// round. (27 Dec 2026: an account's channel gone, no copy of it; a login with the words got no key, and the devices
/// that still held every key wrote nothing.) Meanwhile the round is begun again on the door's backoff, as for a new
/// channel (`new_channel_wait`): nothing else begins it. `(since, due, misses)`.
const LOST: &[u8] = b"identity_account_tree/lost/";
/// A device that keeps no tree of this build's knows no step of the channel it lost: it writes past this one, above any
/// step a channel had — a copy found later, or a step another device read, is below it.
const LOST_FROM: u64 = 1 << 20;
const ESCROW_ALL: &[u8] = b"identity_account_tree/escrow-all/";
pub const LOST_FOR: u64 = 60;
fn lost_record<H: Host>(h: &H, member: &[u8; 32]) -> Option<(u64, u64, u32)> {
    h.get_secret(&[LOST, &member[..]].concat()).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok())
}
/// What this round read of the channel, recorded: whether it has been lost for `LOST_FOR` wake-ups.
fn channel_lost<H: Host>(h: &mut H, member: &[u8; 32], lost: bool) -> bool {
    channel_lost_for(h, member, lost, LOST_FOR)
}
fn channel_lost_for<H: Host>(h: &mut H, member: &[u8; 32], lost: bool, wait: u64) -> bool {
    #[cfg(test)]
    let lost = lost && !NO_WRITE_BACK.with(|f| f.get());
    let was = lost_record(h, member);
    let key = [LOST, &member[..]].concat();
    if !lost {
        if was.is_some() {
            h.set_secret(&key, &[]);
        }
        return false;
    }
    let w = identity::upkeep_wakeups(h);
    let (since, _, misses) = was.unwrap_or((w, 0, 0));
    let misses = misses.saturating_add(1);
    h.set_secret(&key, &bincode::serialize(&(since, w + crate::door::again_after(misses), misses)).expect("a wait encodes"));
    w >= since + wait
}
fn lost_due<H: Host>(h: &H, member: &[u8; 32]) -> bool {
    lost_record(h, member).is_some_and(|(_, due, _)| identity::upkeep_wakeups(h) >= due)
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROLS (a4107765): a lost channel is never written again (`NO_WRITE_BACK`); the check made from
    /// the channel's rows alone (`NO_VOUCH`); a tree made again kept whatever it places (`NO_FEWER`).
    pub(crate) static NO_WRITE_BACK: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    pub(crate) static NO_VOUCH: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    pub(crate) static NO_FEWER: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// …and what its own node no longer holds is never looked at (`NO_MEND`).
    /// …and a device logged in with the words makes a new channel at once where the account's is not there.
    pub(crate) static NO_MEND: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    pub(crate) static NO_FIRST_WAIT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
fn no_first_wait() -> bool {
    #[cfg(test)]
    return NO_FIRST_WAIT.with(|f| f.get());
    #[cfg(not(test))]
    false
}

/// This member's account round begun again at the next wake-up (as a change of what it reads begins it).
pub(crate) fn mark_changed<H: Host>(h: &mut H, member: &[u8; 32]) {
    let _ = h.set_secret(&[CHANGED, &member[..]].concat(), &[1]);
}

/// A round for `member` begun.
pub fn start<H: Host>(h: &mut H, member: [u8; 32]) -> Vec<Io> {
    // (Served FOLLOWED — its reads subscribed — or not: `woke` begins it again once it is followed. A page open changes
    // nothing: the node reads for its rounds itself, `door::current`.)
    let followed = crate::door::follows(h, &member);
    let _ = h.set_secret(&[SERVED, &member[..]].concat(), &[1 + u8::from(followed)]);
    let _ = h.set_secret(&[CHANGED, &member[..]].concat(), &[]);
    drive(h, Round { member, started: identity::upkeep_wakeups(h), started_ms: identity::upkeep_now_ms(h), ..Round::default() })
}

/// An ANSWER from the network: to EVERY member's round that asked for it, each driven on.
pub fn replied<H: Host>(h: &mut H, reply: &Reply) -> Vec<Io> {
    let Reply::Got { id, state } = reply else { return Vec::new() };
    // (A STEP OR ELEMENT THIS ROUND's EVIDENCE NAMED, X short of it: read from its copy — `versioned::read`.)
    let state = crate::versioned::read(h, id, state.clone());
    let mut out = Vec::new();
    for member in identity::upkeep_members(h) {
        if let Some(r) = reads::take(h, &round_of(&member), id, state.clone()) {
            out.extend(drive(h, r));
        }
    }
    out
}

fn drive<H: Host>(h: &mut H, mut r: Round) -> Vec<Io> {
    // (What this run DECIDED to write before its step ended — this account's member on its card — goes out with THIS
    // run's output, whatever the rest of the step came to: a write held until a later run is a write others wait on.)
    let mut first = Vec::new();
    let (out, want) = match step(h, &r, &mut first) {
        Ok((out, want, own)) => {
            // (What the step said of itself — a rotated data key adopted — else what it did.)
            let said = own.unwrap_or_else(|| if !want.is_empty() { format!("reading {} contract(s)", want.len()) } else if out.is_empty() { "in step: nothing to write".into() } else { "wrote to the channel".into() });
            identity::upkeep_account_tree_said(h, &r.member, &said);
            (out, want)
        }
        Err(why) => {
            // (STOPPED — a read not there yet, say: begun again when what it read changes, or the door's backoff for a
            // block it wanted is due — the wake-up names it, R7.)
            identity::upkeep_account_tree_said(h, &r.member, &format!("stopped: {why}"));
            crate::upkeep::followed(h, &r.member, &craftworks_rules::steps::ACCOUNT, craftworks_rules::steps::ACCOUNT_TREE, &why);
            (Vec::new(), Vec::new())
        }
    };
    let out: Vec<Io> = first.into_iter().chain(out).collect();
    // (A contract this round READ and wants again — a stale copy, `picture::reread`: its state read before dropped, so
    // it is asked anew.)
    for id in &want {
        r.got.remove(id);
    }
    // (Every contract this member's round reads, kept: a change to one of them starts the round — `notified`.)
    watch(h, &r.member, &want);
    let name = round_of(&r.member);
    reads::go(h, &name, r, out, want)
}

/// THE CONTRACTS each member's round reads (`watch`): a round begins when one of THEIRS changes (`notified`), when the
/// door's backoff for a block it wanted is due (the wake-up names it), or once for a member never SERVED here
/// (FOUNDATION §3 R7). A change while its round is out is MARKED (`CHANGED`) and the round begins again when it ends.
/// No deadline pass, no retry clock (10-31, fz: a round for every member every wake-up cost ~1.7 s a minute of a 0.6 s
/// budget; 11-01: re-reading every contract each pass ran past freenet's 300 operations a minute).
const WATCH: &[u8] = b"identity_account_tree/watch/";
const WATCH_MAX: usize = 256;
const SERVED: &[u8] = b"identity_account_tree/served/";
const CHANGED: &[u8] = b"identity_account_tree/changed/";
fn served<H: Host>(h: &H, member: &[u8; 32]) -> bool {
    h.get_secret(&[SERVED, &member[..]].concat()).is_some_and(|b| !b.is_empty())
}
/// Its round last begun while it was FOLLOWED (its reads subscribed).
fn served_followed<H: Host>(h: &H, member: &[u8; 32]) -> bool {
    h.get_secret(&[SERVED, &member[..]].concat()).is_some_and(|b| b.first() == Some(&2))
}
fn changed<H: Host>(h: &H, member: &[u8; 32]) -> bool {
    h.get_secret(&[CHANGED, &member[..]].concat()).is_some_and(|b| !b.is_empty())
}
fn watched<H: Host>(h: &H, member: &[u8; 32]) -> Vec<[u8; 32]> {
    h.get_secret(&[WATCH, &member[..]].concat()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
fn watch<H: Host>(h: &mut H, member: &[u8; 32], ids: &[[u8; 32]]) {
    let mut all = watched(h, member);
    let before = all.len();
    for id in ids {
        if !all.contains(id) {
            all.push(*id);
        }
    }
    if all.len() > WATCH_MAX {
        all.drain(..all.len() - WATCH_MAX);
    }
    if all.len() != before {
        let _ = h.set_secret(&[WATCH, &member[..]].concat(), &bincode::serialize(&all).expect("ids encode"));
    }
}
/// A SUBSCRIBED contract CHANGED: the rounds of the members who read it, begun now (each one not already waiting).
pub fn notified<H: Host>(h: &mut H, id: &[u8; 32]) -> Vec<Io> {
    let out = Vec::new();
    for member in identity::upkeep_members(h) {
        if identity::upkeep_retired(h, &member) || !watched(h, &member).contains(id) {
            continue;
        }
        // (MARKED, begun at the next wake-up — one round a wake-up at most: the duty budget, as the follower's.)
        let _ = h.set_secret(&[CHANGED, &member[..]].concat(), &[1]);
    }
    out
}

/// A TAIL's rows from its state — the account's channel, or its card (`what`) — its tree's blocks, once flushed, each
/// fetched once: `Err(want)` — read these first.
fn open_rows(r: &Round, c: &crate::table::Codes, o: &mut data::Open, st: &[u8], what: &str) -> Result<Result<std::collections::BTreeMap<Vec<u8>, Vec<u8>>, Vec<[u8; 32]>>, String> {
    open_rows_by(r, c, o, st, what, &mut Vec::new())
}
/// …and its tree's blocks as read: `(cid, contract)`.
fn open_rows_by(r: &Round, c: &crate::table::Codes, o: &mut data::Open, st: &[u8], what: &str, blocks: &mut Vec<([u8; 32], [u8; 32])>) -> Result<Result<std::collections::BTreeMap<Vec<u8>, Vec<u8>>, Vec<[u8; 32]>>, String> {
    o.absorb(st);
    loop {
        match o.opened() {
            Ok(data::Step::Ready(rows)) => return Ok(Ok(rows.into_iter().collect())),
            Ok(data::Step::Need(cids)) => {
                let mut want = Vec::new();
                let mut fed = false;
                for cid in cids {
                    let id = crate::table::block_id(o, &cid, &c.sealed_hash, &c.block_hash).ok_or_else(|| format!("a block of the account's {what} has no place"))?;
                    match got(r, &id) {
                        Some(Some(st)) => {
                            fed |= o.absorb_block(&cid, &st);
                            blocks.push((cid, id));
                        }
                        Some(None) => return Err(format!("a block of the account's {what} is not there")),
                        None => want.push(id),
                    }
                }
                if !want.is_empty() {
                    return Ok(Err(want));
                }
                if !fed {
                    return Err(format!("the account's {what}'s tree does not open"));
                }
            }
            Ok(data::Step::Keys(_)) => return Err(format!("the account's {what} asks for keys it is never sealed with")),
            Err(why) => return Err(format!("the account's {what} does not open: {why}")),
        }
    }
}

/// WHAT A MERGE's WAITING OPERATIONS WAIT ON AT THEIR ROOT (`MergedAll::waits`): each distinct reason that is not "on a
/// waiting operation" — a predecessor on no feed, a card or leaf not read, an act unread, a refused one built on — with
/// how many say it; only chains (every one on a waiting operation): said so. (Live k95-long-tree on 81eec94: the trace
/// named the first two of 32 waits, both "on a waiting operation" — the root not said anywhere.)
pub(crate) fn root_waits(waits: &[String]) -> String {
    let mut roots: Vec<(String, usize)> = Vec::new();
    for w in waits.iter().filter(|w| !w.contains(": on a waiting operation")) {
        let w: String = w.chars().take(160).collect();
        match roots.iter_mut().find(|(x, _)| *x == w) {
            Some((_, n)) => *n += 1,
            None => roots.push((w, 1)),
        }
    }
    if roots.is_empty() {
        return format!("{} on a waiting operation, no root said", waits.len());
    }
    roots.iter().take(4).map(|(w, n)| if *n > 1 { format!("{w} (×{n})") } else { w.clone() }).collect::<Vec<_>>().join(" / ")
}

/// The state read of `id` this round: `Some(None)` read, not there; `None` not read yet.
fn got(r: &Round, id: &[u8; 32]) -> Option<Option<Vec<u8>>> {
    r.got.get(id).map(|s| (!s.is_empty()).then(|| s.clone()))
}

/// One pass over what is read: (what to send now, what to read first).
fn step<H: Host>(h: &mut H, r: &Round, first: &mut Vec<Io>) -> Result<(Vec<Io>, Vec<[u8; 32]>, Option<String>), String> {
    let member = r.member;
    let held = Held::of(h).ok_or("the contracts' code is not held here yet")?;
    let c = held.codes();
    let (did, data_seed) = identity::upkeep_account(h, &member).ok_or("the account's data key is not held here")?;
    let seed = identity::upkeep_device_seed(h, &member).ok_or("this device's member in the account's tree is not kept here")?;
    let me = Account::of(&seed);
    let my_id = me.id.0.to_bytes();

    // 1. THE READS: the key log, the account's CARD, the channel — and its DEVICES contract only where the card's
    // `devices` mark lists it (FOUNDATION §2 "NO READ IN CASE", `account::devices_step`, the page's too). A listed one
    // the node answered NOT THERE is DECIDED ABSENT under that card's state (`upkeep::decided_absent`, the one record a
    // space's listed tails are kept in): not asked again until the card changes (each GET of a contract nobody made is a
    // 60 s not-found that parks this delegate, every page request queued behind it — 11-06, the owner's node).
    let log_id = id_of(&c.idlog_hash, &did);
    let dev_id = id_of(&c.devices_hash, &craftworks_devices_contract::params(&did, &c.idlog_hash));
    let data_pub = ed25519_dalek::SigningKey::from_bytes(&data_seed).verifying_key().to_bytes();
    // (The card this account writes with the data key held here: the one it made — a rotation's new card is a page's.)
    let mut card_o = data::Open::new(c.tail, &data_pub, "card");
    card_o.public = true;
    let card_id = card_o.id_bytes();
    let name = channel_name(&did);
    let mut o = data::Open::new(c.tail, &data_pub, &name);
    // (Its key the NAMES seed's — K8.7: it never moves; its address and authority are the data key's.)
    o.set_table_key(identity::table_key(&identity::upkeep_names(h, &member).unwrap_or(data_seed), &name, 0));
    let ch_id = o.id_bytes();
    let (Some(log), Some(card), Some(ch)) = (got(r, &log_id), got(r, &card_id), got(r, &ch_id)) else {
        return Ok((Vec::new(), vec![log_id, card_id, ch_id], None));
    };
    let log = log.and_then(|st| craftworks_idlog_contract::read(&did, &st)).ok_or("the account's key log does not read")?;
    let Some(card) = card else { return Err("the account's card is not there".into()) };
    let card_rows = match open_rows(r, &c, &mut card_o, &card, "card")? {
        Ok(rows) => rows,
        Err(want) => {
            crate::door::content_addressed(h, &want);
            return Ok((Vec::new(), want, None));
        }
    };
    // 1b. THIS ACCOUNT's MEMBER ON ITS CARD (G2c 3c/3d.4) — what anyone adding it reads (`table::Reading` "no member on
    // its card"), written by THIS NODE in the run that reads the card without it, and sent in that run's output (FOUNDATION
    // "A NODE's OWN WRITE GOES OUT IN THE RUN THAT DECIDES IT"). Before, the page wrote it — `members.me` from `keys.js`
    // `cardReady`, only after `directory.publish` passed, which a fresh registration refuses ("not yet placed in the
    // account's tree"), and from the members job 3b deleted: live k92 on 8750b33, B's card named no member in 5 of 6
    // runs, A's node "BMPP2YSp: no member on its card" to the end (base3cd3/new-r1, final3cd3/extra3: both FAILs).
    own_member(h, &member, &did, &data_seed, &data_pub, &log, &mut card_o, &card_id, &card_rows, first);
    // 1c. ITS FOLLOW RULE kept for its circles (`circles::keep_rule`: changed, its own round begun).
    crate::circles::keep_rule(h, &member, &craftworks_account::did(&did), &card_rows);

    let (card_creds, marked) = crate::table::card_devices(&card_rows);
    let listing = crate::table::listing_hash(Some(&card));
    let contract: Option<Option<Vec<Vec<u8>>>> = if !marked {
        None
    } else if crate::upkeep::decided_absent(h, &did, &dev_id, &listing) {
        Some(None)
    } else {
        match got(r, &dev_id) {
            None => return Ok((Vec::new(), vec![dev_id], None)),
            Some(None) => {
                crate::upkeep::decide_absent(h, &did, &dev_id, &listing);
                Some(None)
            }
            Some(Some(st)) => Some(Some(craftworks_devices_contract::decode(&st).ok_or("the account's devices contract does not read")?)),
        }
    };
    // (EVIDENCE OF THE DEVICES CONTRACT BEHIND — VERSIONED COPIES of a set, G2c 3c/3d.7, the space rounds' and the page's
    // too: the account's CARD names a credential (its page writes it from the tree, after the devices — `putNodes`) the
    // devices contract as read lacks — each read from its copy; got, this round runs again (`versioned::answered` →
    // `notified`). Short while one is wanted: judged on a devices list behind its card, a device that stays — this one
    // among them — reads as gone. (Not this device's own credential on the key log's head by itself: a device PUT OUT
    // has none either — `account_tests::an_empty_read_…`'s control clears its mark at once.)
    let mut set_behind = false;
    if let Some(Some(st)) = got(r, &dev_id).filter(|_| marked) {
        let params = craftworks_devices_contract::params(&did, &c.idlog_hash);
        for e in craftworks_account::versioned::devices_lacking(&params, Some(&st), &card_creds) {
            set_behind |= crate::versioned::want_element(h, &dev_id, craftworks_account::versioned::Kind::Devices, &params, false, &e, "the account's card names it");
        }
    }
    // (Why there would be none, as the one step says it — `picture::account_devices`, the page's too.)
    let creds = crate::picture::account_devices(&did, &log, &card_creds, marked, Some(contract.as_ref().and_then(|c| c.as_deref()))).map_err(|m| m.said())?;
    // A REGISTRATION's CHANNEL NOT THERE YET (G2c 3d — the page made it, writing the root into it): THIS NODE makes it,
    // with its first rows (a PUT of the tail) — only where its node's contracts reach the network and the identity holds
    // no generation of the account's tree (it never had one: a channel it had is never taken for absent). Live k86-reg
    // on 2372, 12-01: "not yet placed in the account's tree (the account's channel is not there)" — the card never
    // written.
    // (`again`: the channel LOST long enough, this device placed by the tree it keeps — written again past this step.)
    let mut again: Option<u64> = None;
    let mut left: BTreeMap<Vec<u8>, Vec<u8>> = BTreeMap::new();
    let mut blocks = Vec::new();
    let rows = match ch {
        Some(ch) => match open_rows_by(r, &c, &mut o, &ch, "channel", &mut blocks) {
            Ok(Ok(rows)) => {
                if let Some(out) = mend(h, r, &c, &o, &ch, &blocks) {
                    return Ok(out);
                }
                let behind = o.seq() < crate::picture::last_seen(h, &member, &ch_id);
                if channel_lost(h, &member, behind) && writes_again(h, &member, &did, &seed, &log, &creds) {
                    again = Some(past(h, &member, &did, &seed, &o));
                }
                rows
            }
            Ok(Err(want)) => {
                crate::door::content_addressed(h, &want);
                return Ok((Vec::new(), want, None));
            }
            Err(why) => {
                // (A block of its tree gone: what the tail itself holds is kept, the rest written from this device's.)
                if !why.ends_with("is not there") || !channel_lost(h, &member, true) || !writes_again(h, &member, &did, &seed, &log, &creds) {
                    return Err(why);
                }
                again = Some(past(h, &member, &did, &seed, &o));
                left = o.tail_only();
                // (…its operations only beside a kept tree: by themselves they lead to no root.)
                if !saved_tree(h, &member, &did, &seed).1 {
                    left.retain(|k, _| !k.starts_with(b"o/"));
                }
                o.reset();
                left.clone()
            }
        },
        // (…and only by the account's ONLY device: another ever credentialed, its channel was there and is lost. A words
        // login made a new one at once, its tree with none of the account's keys: the new device read none of its data
        // and said all was well — 28 Dec 2026, 0.2.160. It waits for a device that holds them to write the channel
        // again; none did for twice that long: made then, for want of any other.)
        None if crate::upkeep::creates() && identity::account_generations(h, &member).is_empty() && !no_new_channel() => {
            let others = craftworks_account::device_members_ever(&did, &log, &creds).iter().any(|m| *m != my_id);
            if others && !no_first_wait() && !channel_lost_for(h, &member, true, 2 * LOST_FOR) {
                return Err("the account's channel is not there".into());
            }
            if others && !no_first_wait() {
                again = Some(past(h, &member, &did, &seed, &o));
            }
            BTreeMap::new()
        }
        None => {
            if let Some(out) = put_back(h, &member, &c, &o) {
                return Ok(out);
            }
            if !channel_lost(h, &member, true) || !writes_again(h, &member, &did, &seed, &log, &creds) {
                return Err("the account's channel is not there".into());
            }
            again = Some(past(h, &member, &did, &seed, &o));
            BTreeMap::new()
        }
    };
    let text = |k: &[u8]| String::from_utf8(k.to_vec()).ok();
    // (WHAT IT READ, named in its trace: the channel's contract, the state's step, how long the round has been out —
    // 11-28: a round that rebuilt an empty tree 2 s after the page's writes said neither, so a stale read could not be
    // told from another contract.)
    let read_of = format!("channel {} seq {}, round begun {} ms before", identity::hex(&ch_id[..4]), o.seq(), identity::upkeep_now_ms(h).saturating_sub(r.started_ms));

    // 2. THE TREE through the account's check — THE PICTURE (`picture::account`: the devices list, the channel's
    // operations and signed leaves, and whether it is whole: never behind a state of the channel this node read).
    // (What only grows, read here: the key log's events, the card's step, the devices list's credentials.)
    let mut grown = vec![(log_id, log.events.len() as u64), (card_id, card_o.seq())];
    if let Some(Some(list)) = &contract {
        grown.push((dev_id, list.len() as u64));
    }
    // A DEVICE FROM BEFORE THE TREE (K8.6 6c — members.js `openMlsSealed`, the page's before G2c 3d): each generation's
    // copy sealed with the account's LAST MLS epoch (`m/<n>/<e>`, written while the MLS bridge was open) opened with the
    // epoch the identity keeps, and HELD for reading — what this device reads before its leaf was placed.
    open_mls_sealed(h, &member, &rows);
    // (A WORDS LOGIN THAT FOUND THE CHANNEL LOST: its escrows opened now they are there — `identity::upkeep_escrows_open`.)
    if identity::upkeep_escrows_waiting(h, &member) {
        let escrows: Vec<(u64, Vec<u8>)> = rows.iter().filter_map(|(k, v)| Some((std::str::from_utf8(k).ok()?.strip_prefix("g/")?.parse().ok()?, identity::unhex(std::str::from_utf8(v).ok()?)?))).collect();
        let n = identity::upkeep_escrows_open(h, &member, &escrows);
        if n > 0 {
            identity::upkeep_trace(h, &[format!("account tree: {n} generation(s) opened from the escrows of a channel that was lost at this device's login (g/)")]);
        }
    }
    let mut pic = crate::picture::account(h, &member, &did, &log, &creds, &ch_id, &o.params, again.unwrap_or(o.seq()), &rows, &grown);
    if set_behind {
        pic.short_of(crate::picture::Missing::SetBehind("the account's devices as read lack a credential its card names".into()));
    }
    // (FROM THE SAVED TREE: only what it lacks merged — and what it holds that the channel lacks, our check admitting
    // it, merged again afresh (`Group::rebuilt`) and written again from a whole picture below — the keys round's rule.)
    let (mut g, saved) = saved_tree(h, &member, &did, &seed);
    // (A CHANNEL THAT LOST ROWS names neither the root's maker nor the leaves: the saved tree's own beside its.)
    #[cfg(test)]
    let vouch = !NO_VOUCH.with(|f| f.get());
    #[cfg(not(test))]
    let vouch = true;
    if saved && vouch {
        g.vouch(&pic.ops, &mut pic.check);
    }
    let mut merged = g.merge_all(&pic.ops, &pic.check);
    let mut lost: Vec<Vec<u8>> = if saved { g.unpublished(&pic.ops, &pic.check) } else { Vec::new() };
    if !lost.is_empty() {
        let (mut made, said) = g.rebuilt(&did, &pic.ops, &[], &pic.check);
        // (NEVER A SMALLER TREE OVER A BIGGER ONE because operations are missing: the kept one stays, nothing decided.)
        #[cfg(test)]
        let keep = !NO_FEWER.with(|f| f.get());
        #[cfg(not(test))]
        let keep = true;
        if keep && g.fewer_by_loss(&mut made, &pic.ops) {
            lost.clear();
            pic.short_of(crate::picture::Missing::TreeFewer);
        } else {
            (g, merged) = (made, said);
        }
    }
    let (check, ops, leaves, current, have) = (&pic.check, &pic.ops, &pic.leaves, &pic.current, &pic.have);
    if merged.fresh > 0 || !saved || !lost.is_empty() {
        keep_tree(h, &member, &g);
    }
    identity::upkeep_trace(h, &[format!(
        "account tree: {} of {} operation(s) merged new{}{}{} ({read_of})",
        merged.fresh,
        ops.len(),
        if saved { ", from its saved tree" } else { "" },
        // (WHAT WAITS, said — a merge left waiting marks nothing: G2c 3a.1, its mark stayed none and no line said why.)
        if merged.waiting > 0 { format!("; {} waiting, at the root: {}", merged.waiting, root_waits(&merged.waits)) } else if !merged.aside.is_empty() { format!("; {} set aside for good ({})", merged.aside.len(), merged.aside[0]) } else { String::new() },
        if merged.refused.is_empty() { String::new() } else { format!("; {} refused: {}", merged.refused.len(), merged.refused[0].chars().take(120).collect::<String>()) }
    )]);
    let whole = pic.whole();
    let settled = match &whole {
        crate::picture::Whole::Whole(p) => crate::picture::settled(*p, &merged),
        crate::picture::Whole::Short(_) => None,
    };

    // 3. ITS GENERATIONS, kept as the account's epochs (held; the clean one written with).
    crate::decide::keep_generations(h, &member, None, &mut g, settled.map(|s| (check, s)));
    // 3b. THE DATA KEY ROTATED (K8.7: a removal elsewhere): this device STAYS — its new seed is in the channel the key
    // log's head names (only the new key writes it; its table key the names seed's), sealed with a generation of the
    // tree: that channel's operations merged too (a device behind by more than one rotation reaches the newest at
    // once), the seed the ROTATION's event names (`since`: a later change of words keeps the key) opened, checked
    // against the head, kept; the round ends here (the next wake-up reads the new channel).
    let head = log.head();
    // (THE REMOVER's OWN ROTATION — begun here, its new seed pending in the identity (`DataPending`) and named by the key
    // log's head: this device does NOT adopt; its round goes on on the OLD channel, where the removal is made (the
    // devices list on the head's key no longer holds the removed device) — G2c 3d: keys.js `removeNow`'s page reconcile
    // made it, while this node's round stopped here, its new channel "not there yet". The page moves the channel once
    // the tree places no removed device (`clean_channel`), then keeps the seed.)
    let rotating_here = identity::data_pending(h, &member).is_some_and(|(d, _)| ed25519_dalek::SigningKey::from_bytes(&d).verifying_key().to_bytes() == head.data);
    #[cfg(test)]
    let rotating_here = rotating_here && !NO_REMOVER_STAYS.with(|f| f.get());
    if head.data != data_pub && !rotating_here {
        let since = log.events.iter().find(|e| e.data == head.data).map(|e| e.seq).unwrap_or(head.seq);
        let mut o2 = data::Open::new(c.tail, &head.data, &name);
        o2.set_table_key(identity::table_key(&identity::upkeep_names(h, &member).unwrap_or(data_seed), &name, 0));
        let id2 = o2.id_bytes();
        let Some(st2) = got(r, &id2) else { return Ok((Vec::new(), vec![id2], None)) };
        new_channel_wait(h, &member, st2.is_none());
        let said = match st2 {
            None => format!("the account's data key moved (key log {since}): its new channel is not there yet"),
            Some(st2) => {
                let rows2 = match open_rows(r, &c, &mut o2, &st2, "channel")? {
                    Ok(rows) => rows,
                    Err(want) => {
                        crate::door::content_addressed(h, &want);
                        return Ok((Vec::new(), want, None));
                    }
                };
                let ops2: Vec<Vec<u8>> = rows2
                    .iter()
                    .filter(|(k, _)| k.starts_with(b"o/"))
                    .filter_map(|(_, v)| match craftworks_rules::members::keyop_row(&text(v)?) {
                        Some(craftworks_rules::members::KeyopRow::Op(op)) => Some(op),
                        _ => None,
                    })
                    .collect();
                // (Judged with the NEW channel's signed leaves too — an add made there after the move names a leaf only it
                // holds; 10-28 re-review.)
                let mut lv2 = check.leaves.clone();
                for (k, v) in &rows2 {
                    let (Some(k), Some(v)) = (text(k), text(v)) else { continue };
                    let Some(m) = k.strip_prefix("d/").and_then(identity::unhex32) else { continue };
                    let l: serde_json::Value = serde_json::from_str(&v).unwrap_or_default();
                    let (Some(leaf), Some(sig)) = (l["leaf"].as_str().and_then(identity::unhex32), l["sig"].as_str().and_then(identity::unhex).and_then(|s| <[u8; 64]>::try_from(s).ok())) else { continue };
                    if craftworks_groups::leaf_checks(&m, &leaf, &sig) {
                        lv2.insert(m, leaf);
                    }
                }
                let check2 = AccountCheck { current: check.current.clone(), ever: check.ever.clone(), writers: check.writers.clone(), leaves: lv2 };
                g.merge_all(&ops2, &check2);
                let held: BTreeMap<String, [u8; 32]> = g.generations().into_iter().map(|(n, k)| (n.to_string(), k)).collect();
                let found = rows2.iter().find_map(|(k, v)| {
                    let k = text(k)?;
                    let mut p = k.split('/');
                    if p.next()? != "k" || p.next()?.parse::<u32>().ok()? != since {
                        return None;
                    }
                    let secret = held.get(p.next()?)?;
                    let key = craftworks_rules::members::data_seal_key(secret);
                    let plain = identity::bag_open(&key, &identity::unhex(&text(v)?)?)?;
                    <[u8; 32]>::try_from(plain).ok().filter(|s| ed25519_dalek::SigningKey::from_bytes(s).verifying_key().to_bytes() == head.data)
                });
                match found {
                    Some(seed) if identity::upkeep_data_keep(h, &member, seed) => format!("the account's data key moved (key log {since}): its new seed kept — the channel follows it"),
                    Some(_) => "the account's data key moved: its new seed opened but not saved".to_string(),
                    None => format!("the account's data key moved (key log {since}): its new seed not opened here (this tree does not reach the removal's generation)"),
                }
            }
        };
        crate::upkeep::followed(h, &member, &craftworks_rules::steps::ACCOUNT, craftworks_rules::steps::ACCOUNT_TREE, &said);
        return Ok((Vec::new(), Vec::new(), Some(said)));
    }
    // A SHORT PICTURE DECIDES NOTHING (G2c): merged and held above; no leaf, no reconcile, no mark — said, with what it
    // misses (11-28: a channel read behind the node's own write added a device again and moved the mark to a
    // generation only this node held).
    let proof = match whole {
        crate::picture::Whole::Whole(p) => p,
        crate::picture::Whole::Short(missing) => {
            // SHORT ONLY OF A STALE COPY of its channel (`StateBehind`, `OwnSignedUnread` — let go by the picture): THE
            // CHANNEL READ AGAIN AT ONCE, in this round (`picture::reread`: in a page's `Decide`, the page reads it — the
            // request's answer names it — and the round decides on it). Never answered "not ready" for staleness a read
            // settles (G2c 3b, live k95-long-tree on 16c3391).
            let stale = missing.iter().all(|m| matches!(m, crate::picture::Missing::StateBehind { .. } | crate::picture::Missing::OwnSignedUnread { .. }));
            if stale && crate::picture::reread(h, &member, &[0; 32]) {
                let why = format!("its channel read again ({}; {read_of})", crate::picture::said(&missing));
                // (Every input that only grows read again with it: the one behind was let go.)
                let mut again = vec![log_id, card_id, ch_id];
                if marked {
                    again.push(dev_id);
                }
                return Ok((Vec::new(), again, Some(why)));
            }
            let why = format!("its picture is short ({}; {read_of}): merged and held, nothing decided", crate::picture::said(&missing));
            crate::upkeep::followed(h, &member, &craftworks_rules::steps::ACCOUNT, craftworks_rules::steps::ACCOUNT_TREE, &why);
            // (READ AGAIN: begun again at the next wake-up — its stale copies let go by the picture, so it reads them anew.)
            let _ = h.set_secret(&[CHANGED, &member[..]].concat(), &[1]);
            return Ok((Vec::new(), Vec::new(), Some(why)));
        }
    };
    // A WHOLE PICTURE WHOSE MERGE WAITS marks nothing (`picture::settled`) — and SAYS SO, with what the waiting operations
    // wait on at their ROOT (`root_waits`: never only "on a waiting operation"). Every outcome that marks nothing is this
    // round's case: a write's `Decide` is answered by it (`identity::upkeep_decided_answer` — the LAST recorded case).
    // (Live k95-long-tree on 81eec94, 11-29: every round from 16:48:56 read the channel whole — at seq 85 by the end —
    // and merged with 32 operations waiting, recording nothing; for 2 min 47 s the write's answers said "its own feed
    // read at seq 30, below seq 31 its identity signed", a case of a round from before — its step 31 had landed at
    // 16:49:08 — and its trace named only the first two waits, neither the root.)
    if settled.is_none() && !no_merge_case() {
        // (Said without the round's age: the same case recorded once, not once a round — `identity::upkeep_decide`.)
        let why = format!("its tree's merge waits ({} of {} operation(s) waiting: {}): merged and held, nothing marked (channel {} seq {})", merged.waiting, ops.len(), root_waits(&merged.waits), identity::hex(&ch_id[..4]), o.seq());
        crate::upkeep::followed(h, &member, &craftworks_rules::steps::ACCOUNT, craftworks_rules::steps::ACCOUNT_TREE, &why);
    }
    let mut out_rows: Vec<(Vec<u8>, Vec<u8>)> = Vec::new();
    // (What the tail of a lost channel still held goes with it: the state written again is a whole one.)
    out_rows.extend(left);
    // (Operations the saved tree holds and the channel does not: written again, their authors' signatures as they were.)
    for op in &lost {
        out_rows.push((format!("o/{}", craftworks_rules::members::keyop_key(op)).into_bytes(), identity::hex(op).into_bytes()));
    }
    // (This device's own leaf, signed: what an add encrypts to.)
    if !leaves.contains_key(&my_id) {
        out_rows.push(own_leaf(&seed, &my_id));
    }
    // 3c. THE ROOT, OR THIS DEVICE ENTERING BY ITSELF (G2c 3d — members.js `account()` reconcile made both on the page):
    // a registration's empty channel gets its tree from this device's node (`decide::account_create`); a current device
    // not placed in a tree that exists adds itself and makes one key change (`decide::account_enter`).
    // (EVERY GENERATION THIS IDENTITY HOLDS escrowed, not only those its tree reaches — where the channel was lost, or
    // this device enters a tree that does not place it: a channel begun again elsewhere holds none of the earlier ones,
    // and a login with the words opens only what is there. Kept on until a round finds every one there: `ESCROW_ALL`.)
    let all_key = [ESCROW_ALL, &member[..]].concat();
    let pending_all = h.get_secret(&all_key).is_some_and(|b| b == [1]);
    let escrow_all = pending_all || again.is_some() || !lost.is_empty() || !g.placed();
    if !g.placed() {
        let rand = identity::upkeep_random(h).ok_or("no randomness armed")?;
        // (A LOST channel written again by a device that keeps no tree: the tree is made anew.)
        let held = again.is_none() && !identity::account_generations(h, &member).is_empty();
        match crate::decide::account_create(&mut g, &pic, proof, merged.waiting, held, &did, &seed, &my_id)? {
            Some(op) => out_rows.push((format!("o/{}", craftworks_rules::members::keyop_key(&op)).into_bytes(), identity::hex(&op).into_bytes())),
            None => match crate::decide::account_enter(&mut g, &pic, proof, &seed, &my_id, blake3::derive_key("craftworks account enter", &rand)) {
                Ok(ops) => {
                    for op in &ops {
                        out_rows.push((format!("o/{}", craftworks_rules::members::keyop_key(op)).into_bytes(), identity::hex(op).into_bytes()));
                    }
                }
                Err(why) => crate::upkeep::followed(h, &member, &craftworks_rules::steps::ACCOUNT, craftworks_rules::steps::ACCOUNT_TREE, &why),
            },
        }
    }
    // 4. PLACED: the reconcile, the heads, the escrows. (Not placed here: SAID — what the node did is never silent.)
    if !g.placed() {
        let why = format!("not placed in the tree it rebuilt ({} operation(s), {} member(s), {} current, {} leaf/leaves; {read_of}): nothing it can add", ops.len(), g.members().len(), current.len(), leaves.len());
        crate::upkeep::followed(h, &member, &craftworks_rules::steps::ACCOUNT, craftworks_rules::steps::ACCOUNT_TREE, &why);
    }
    let mut said = String::new();
    if g.placed() {
        let rand = identity::upkeep_random(h).ok_or("no randomness armed")?;
        // (`decide::account_reconcile`: the reconcile, and concurrent heads resolved by the LOWEST placed device only.)
        let writer = crate::upkeep::take_writer(h, &member, &[0; 32]);
        let (rec, mut new_ops) = crate::decide::account_reconcile(h, &member, &did, &mut g, &pic, proof, rand, &my_id, writer);
        // (A KEY CHANGE ITS PAGE ASKED — `Decide { why: DECIDE_ROTATE }`: made from a settled picture, nothing else made
        // this round; else kept asked for the next.)
        if new_ops.is_empty() && settled.is_some() && crate::upkeep::rotate_asked(h, &member) {
            if let Some(op) = crate::decide::account_rotate(&mut g, proof, blake3::derive_key("craftworks account asked rotate", &rand)) {
                crate::upkeep::take_rotate(h, &member);
                new_ops.push(op);
            }
        }
        said = format!("{} added, {} removed{}", rec.added.len(), rec.removed.len(), if rec.not.is_empty() { format!(" — not: {}", rec.not.join("; ")) } else { String::new() });
        for op in &new_ops {
            out_rows.push((format!("o/{}", craftworks_rules::members::keyop_key(op)).into_bytes(), identity::hex(op).into_bytes()));
        }
        // EACH GENERATION's ESCROWS: to the words (`g/`), and for the account's LAST MLS epoch (`m/`) — only while the
        // MLS bridge is open (`account::mls_bridge_open`: no device ever credentialed out; one removed holds it). The
        // epoch and its secret: the highest the identity KEEPS (`identity::account_mls_epochs` — no MLS code, K8.6 6c):
        // a device from before the tree, without the words, opens the generations made before it was placed with it.
        let mls = if craftworks_account::mls_bridge_open(&did, &log, &creds) { identity::account_mls_epochs(h, &member).pop() } else { None };
        let mut eph = blake3::derive_key("craftworks account tree escrow", &rand);
        // (Rows LOST: the escrow of every generation this identity keeps, not only those this tree still reaches.)
        let mut gens = g.generations();
        if escrow_all {
            let more: Vec<(u64, [u8; 32])> = identity::account_generations(h, &member).into_iter().filter(|(n, _)| !gens.iter().any(|x| x.0 == *n)).collect();
            gens.extend(more);
        }
        let short = escrow_all && gens.iter().any(|(n, _)| !have.contains(&format!("g/{n}")));
        if short != pending_all {
            h.set_secret(&all_key, &[u8::from(short)]);
        }
        for (n, k) in gens {
            if !have.contains(&format!("g/{n}")) {
                eph = blake3::derive_key("craftworks account tree escrow next", &eph);
                out_rows.push((format!("g/{n}").into_bytes(), identity::hex(&craftworks_account::escrow_seal(&log.head().enc, &k, eph)).into_bytes()));
            }
            if let Some((e, s)) = mls {
                if !have.contains(&format!("m/{n}/{e}")) {
                    let key = craftworks_rules::members::mls_seal_key(&s);
                    let nonce: [u8; 12] = eph[..12].try_into().expect("12");
                    eph = blake3::derive_key("craftworks account tree escrow next", &eph);
                    out_rows.push((format!("m/{n}/{e}").into_bytes(), identity::hex(&identity::bag_seal(&key, e as u32, &k, nonce)).into_bytes()));
                }
            }
        }
    }
    // (Kept again: the key change this round made is a generation too.)
    crate::decide::keep_generations(h, &member, None, &mut g, settled.map(|s| (check, s)));
    // WHETHER A NEW DATA SEED MAY BE SEALED (keys.js `rotateDataNow`'s gate — G2c phase 2, `decide::strays`): this device
    // placed, and the tree it holds now places NO device the devices list no longer holds — said in `Decided`.
    let strays = crate::decide::strays(&mut g, &pic, proof);
    identity::upkeep_set_placed(h, &member, None, g.placed() && strays.is_empty());
    // (THE DEVICES ITS TREE PLACES, said in `Decided.members` — what a page shows: G2c 3d, the page holds no tree.)
    identity::upkeep_set_tree_members(h, &member, None, &g.members());
    // THE TREE PLACES EXACTLY THE DEVICES LIST — no stray, and every current device with a signed leaf placed: what a
    // rotation's new seed may be sealed with (`clean_channel`; the plan's "`Decided.placed` equals the devices list").
    // Live k87-three on 2374: fy's node removed fx before its tree had merged fz's entry; the seed sealed with that
    // generation, which fz — staying — never reached ("its new seed not opened here").
    let members_now = g.members();
    let unplaced = current.iter().filter(|c| leaves.contains_key(*c) && !members_now.contains(*c)).count();
    // (…RECORDED WITH THE KEY LOG's HEAD it was judged on and THIS TREE's generation — the one the seed is sealed with:
    // a gate is never carried from a round that judged another head, nor sealed with a mark an earlier tree left. Live
    // k87-rot on 4aabd8d: fy's node's last whole round had judged the head BEFORE the removal — fx current, placed — and
    // its flag and mark stood; the gate sealed the new seed with that generation, fx's node opened it, kept the new data
    // key, and read the space as the account's new member.)
    let gen = (g.placed() && strays.is_empty() && unplaced == 0).then(|| g.writable(check).map(|(n, _)| n)).flatten();
    set_complete(h, &member, gen.map(|n| (log.head().seq, n)));
    if unplaced > 0 {
        identity::upkeep_trace(h, &[format!("account tree: {unplaced} current device(s) with a signed leaf not placed: no new data seed is sealed yet")]);
    }
    // (WRITTEN AGAIN with nothing to add — a state below the step known here that holds every row: this device's own leaf
    // once more, so the channel's step goes past it.)
    if again.is_some() && out_rows.is_empty() {
        out_rows.push(own_leaf(&seed, &my_id));
    }
    if !strays.is_empty() {
        crate::upkeep::followed(h, &member, &craftworks_rules::steps::ACCOUNT, craftworks_rules::steps::ACCOUNT_TREE, &format!("the tree still places {} device(s) no longer the account's: no new data seed is sealed yet", strays.len()));
    }
    if !lost.is_empty() || merged.fresh > 0 || !out_rows.is_empty() {
        keep_tree(h, &member, &g);
    }
    // 4b. THE REMOVER's ROTATION MOVED BY ITS NODE (K8.7 — keys.js `rotateDataNow` + storage `moveShared` before G2c 4a):
    // its tree in step and judged whole on this head, the account's tables read under the old key and written under the
    // new (`move_shared`); the new key kept only once every one is taken.
    if rotating_here && out_rows.is_empty() && settled.is_some() && !no_move() {
        let names = identity::upkeep_names(h, &member).unwrap_or(data_seed);
        return move_shared(h, r, &c, &member, &log, &names, &data_pub, &card_rows, &rows);
    }
    if out_rows.is_empty() {
        // IN STEP, NOTHING TO WRITE — THIS ROUND's CASE, recorded (a write's `Decide` is answered by the LATEST case,
        // `identity::upkeep_decided_answer`): live k94 on cf22cd6, 12-08 — a fresh account's node wrote its channel's
        // first rows, and every later round (244, whole and settled, its mark written) recorded nothing; the page's 79
        // asks were each answered the FIRST round's "4 row(s) written … seq 0", a case three minutes old.
        // (Only a SETTLED round is in step: one whose merge waits has said so above — that case stands.)
        if settled.is_some() {
            let mark = identity::account_writing_epoch(h, &member).map(|n| format!("generation {n} marked")).unwrap_or_else(|| "no generation marked".into());
            crate::upkeep::followed_now(h, &member, &craftworks_rules::steps::ACCOUNT, craftworks_rules::steps::ACCOUNT_TREE, &format!("in step, nothing to write — {mark} (channel {} seq {})", identity::hex(&ch_id[..4]), o.seq()));
        }
        return Ok((Vec::new(), Vec::new(), None));
    }
    // 5. WRITTEN in one step — a channel DUE A FLUSH flushed first, by this node (G2c 3d: the page that flushed it as it
    // wrote its key changes holds no tree now; left to a page, the channel stopped taking the node's rows at 32).
    if data::flush_due(o.pending_rows(), out_rows.len()) && o.pending_rows() > 0 {
        return flush(h, &member, &c, &mut o, &read_of, again);
    }
    // (MORE ROWS THAN ONE STEP HOLDS on a channel just flushed — operations its saved tree kept while the flush waited:
    // the first `FLUSH_AT - 1` written, the rest the next round's — each kept in the saved tree or made again from what
    // the channel holds. Sim at 1000 seeds: 37 waiting, a flush of an empty tail "nothing to flush", stopped for good.)
    #[cfg(test)]
    let cap = !NO_ROWS_CAP.with(|x| x.get());
    #[cfg(not(test))]
    let cap = true;
    if cap && out_rows.len() >= data::FLUSH_AT {
        out_rows.truncate(data::FLUSH_AT - 1);
        // (The rest at the next wake-up, whatever else begins a round.)
        mark_changed(h, &member);
    } else if !cap && data::flush_due(o.pending_rows(), out_rows.len()) {
        return flush(h, &member, &c, &mut o, &read_of, again);
    }
    let step = o.prepare_rows(&out_rows).ok_or("the account's channel would not take the rows")?;
    let io = channel_step(h, &member, &mut o, step, again)?;
    if let Some(last) = again {
        identity::upkeep_trace(h, &[format!("account tree: its channel lost for {LOST_FOR} wake-ups, written again past step {last} from the tree kept here ({} operation(s), {} row(s))", lost.len(), out_rows.len())]);
    }
    crate::write::carried(h, &c, std::slice::from_ref(&io)); // (a registration's channel, made by this step)
    crate::upkeep::followed(h, &member, &craftworks_rules::steps::ACCOUNT, craftworks_rules::steps::ACCOUNT_TREE, &format!("{} row(s) written to the channel ({said}; {read_of})", out_rows.len()));
    Ok((vec![io], Vec::new(), None))
}

/// This device's own leaf, signed: its `d/` row.
fn own_leaf(seed: &[u8; 32], me: &[u8; 32]) -> (Vec<u8>, Vec<u8>) {
    let (leaf, sig) = Account::of(seed).signed_leaf();
    (format!("d/{}", identity::hex(me)).into_bytes(), serde_json::json!({ "leaf": identity::hex(&leaf), "sig": identity::hex(&sig) }).to_string().into_bytes())
}
/// WHO MAY WRITE A LOST CHANNEL AGAIN: a device that is the account's now and either is placed by the tree it KEEPS, or
/// keeps none though it holds the account's generations (a new login build: the build before hands over the generations,
/// never its tree). The second makes the tree anew (`decide::account_create`), every generation it holds escrowed.
fn writes_again<H: Host>(h: &H, member: &[u8; 32], did: &[u8; 32], seed: &[u8; 32], log: &craftworks_idlog_contract::Log, creds: &[Vec<u8>]) -> bool {
    let (mut g, saved) = saved_tree(h, member, did, seed);
    crate::upkeep::creates() && (if saved { g.placed() } else { !identity::account_generations(h, member).is_empty() }) && craftworks_account::device_members(did, log, creds).contains(&Account::of(seed).id.0.to_bytes())
}
/// A LOSS THIS NODE's OWN COPIES HIDE: the door answers a round from the copies it keeps, so a device reads its channel
/// whole for good though no node holds it any more, its own included (0.2.160, 28 Dec 2026: the first device "in step"
/// for ten minutes, every other told the channel is not there; 27 Dec's account the same way: its devices read on, a new
/// one got nothing). So what a whole read was made of is named (`HOLDS`, written when it changes) and every `CHECK_EVERY`
/// wake-ups THIS node is asked whether it still holds it (`Host::node_holds`: no request, nothing written — idle stays
/// free). Something gone begins a round, which PUTs the blocks this node lacks again as kept — content-addressed: the
/// same bytes wherever they are. The tail is let go and read from the network — another device's later step stands — and,
/// not there, put back as it was (`put_back`).
const HOLDS: &[u8] = b"identity_account_tree/holds/";
/// Something found gone: the next whole read mends it, once.
const GONE: &[u8] = b"identity_account_tree/gone/";
const TAIL_KEPT: &[u8] = b"identity_account_tree/tail-kept/";
pub const CHECK_EVERY: u64 = LOST_FOR;
fn gone_here<H: Host>(h: &H, id: &[u8; 32]) -> bool {
    h.node_holds(id) == Some(None)
}
/// The look (`woke`, before anything else begins the round): true begins it.
fn found_gone<H: Host>(h: &mut H, member: &[u8; 32]) -> bool {
    #[cfg(test)]
    if NO_MEND.with(|f| f.get()) {
        return false;
    }
    let gone = identity::upkeep_wakeups(h).is_multiple_of(CHECK_EVERY) && h.get_secret(&[HOLDS, &member[..]].concat()).is_some_and(|b| b.chunks_exact(32).any(|id| gone_here(h, id.try_into().expect("an id"))));
    if gone {
        h.set_secret(&[GONE, &member[..]].concat(), &[1]);
    }
    gone
}
type Step = (Vec<Io>, Vec<[u8; 32]>, Option<String>);
fn mend<H: Host>(h: &mut H, r: &Round, c: &crate::table::Codes, o: &data::Open, state: &[u8], blocks: &[([u8; 32], [u8; 32])]) -> Option<Step> {
    let member = r.member;
    #[cfg(test)]
    if NO_MEND.with(|f| f.get()) {
        return None;
    }
    let ch = o.id_bytes();
    let kept = [TAIL_KEPT, &member[..]].concat();
    if h.get_secret(&kept).is_some_and(|b| !b.is_empty()) {
        h.set_secret(&kept, &[]); // (read from the network since: there)
    }
    let made_of: Vec<u8> = std::iter::once(ch).chain(blocks.iter().map(|(_, id)| *id)).flatten().collect();
    let holds = [HOLDS, &member[..]].concat();
    if h.get_secret(&holds).is_none_or(|b| b != made_of) {
        h.set_secret(&holds, &made_of);
    }
    let found = [GONE, &member[..]].concat();
    if h.get_secret(&found).is_none_or(|b| b.is_empty()) {
        return None;
    }
    h.set_secret(&found, &[]);
    let io: Vec<Io> = blocks
        .iter()
        .filter(|(_, id)| gone_here(h, id))
        .filter_map(|(cid, id)| {
            let (sealed, params) = o.block_params(cid)?;
            Some(Io::Put { code: if sealed { Code::Sealed } else { Code::Block }, params: params.to_vec(), state: r.got.get(id)?.clone() })
        })
        .collect();
    let tail = gone_here(h, &ch);
    if io.is_empty() && !tail {
        return None;
    }
    crate::write::carried(h, c, &io);
    if tail {
        h.set_secret(&kept, state);
        crate::door::written(h, &ch);
    }
    let why = format!("this node no longer holds its channel ({} block(s){}): put again from the copies kept here", io.len(), if tail { " and the tail, read from the network first" } else { "" });
    crate::upkeep::followed(h, &member, &craftworks_rules::steps::ACCOUNT, craftworks_rules::steps::ACCOUNT_TREE, &why);
    mark_changed(h, &member);
    Some((io, if tail { vec![ch] } else { Vec::new() }, Some(why)))
}
/// The channel's tail not there, the state kept as it was let go (`mend`): put back, the same step.
fn put_back<H: Host>(h: &mut H, member: &[u8; 32], c: &crate::table::Codes, o: &data::Open) -> Option<Step> {
    let kept = [TAIL_KEPT, &member[..]].concat();
    let state = h.get_secret(&kept).filter(|b| !b.is_empty())?;
    h.set_secret(&kept, &[]);
    let io = Io::Put { code: Code::Tail, params: o.params.clone(), state };
    crate::write::carried(h, c, std::slice::from_ref(&io));
    let why = "its channel is not there: put back as this device kept it".to_string();
    crate::upkeep::followed(h, member, &craftworks_rules::steps::ACCOUNT, craftworks_rules::steps::ACCOUNT_TREE, &why);
    mark_changed(h, member);
    Some((vec![io], Vec::new(), Some(why)))
}
/// The step a lost channel is written past.
fn past<H: Host>(h: &H, member: &[u8; 32], did: &[u8; 32], seed: &[u8; 32], o: &data::Open) -> u64 {
    let last = crate::picture::last_known(h, member, &o.id_bytes(), &o.params).max(o.seq());
    if saved_tree(h, member, did, seed).1 { last } else { last.max(LOST_FROM) }
}
/// The channel's prepared step signed — a lost channel's past the last step known here, its wait then begun afresh.
fn channel_step<H: Host>(h: &mut H, member: &[u8; 32], o: &mut data::Open, step: (u64, [u8; 32]), again: Option<u64>) -> Result<Io, String> {
    let Some(last) = again else { return crate::write::signed_with(h, member, o, step, identity::upkeep_sign_channel) };
    let io = crate::write::signed_past(h, member, o, step, last, identity::upkeep_sign_channel)?;
    h.set_secret(&[LOST, &member[..]].concat(), &[]);
    Ok(io)
}

/// THIS ACCOUNT's BEEKEM MEMBER written on its card by its node (step 1b): only on the card of the data key the key log's
/// head names (a rotation's new card once this node holds the new key), only where the card names NO member its data key
/// signed (`account::beekem_member` — the readers' one check: a member another device or build wrote stands), never on
/// a card due a flush (its page flushes it when quiet). The value is the page's `{ cred, leaf }` (hex), byte for byte:
/// the identity's `SpaceMember` credential and the member's first leaf key. Sent in the deciding run (`first`).
#[allow(clippy::too_many_arguments)]
fn own_member<H: Host>(h: &mut H, member: &[u8; 32], did: &[u8; 32], data_seed: &[u8; 32], data_pub: &[u8; 32], log: &craftworks_idlog_contract::Log, card_o: &mut data::Open, card_id: &[u8; 32], rows: &BTreeMap<Vec<u8>, Vec<u8>>, first: &mut Vec<Io>) {
    if log.head().data != *data_pub || rows.get(b"beekem".as_slice()).is_some_and(|v| craftworks_account::beekem_member(did, data_pub, v).is_ok()) {
        return;
    }
    #[cfg(test)]
    MEMBER_DECIDED.with(|d| d.borrow_mut().push(*card_id));
    #[cfg(test)]
    if NO_OWN_MEMBER.with(|f| f.get()) {
        return;
    }
    if data::flush_due(card_o.pending_rows(), 1) {
        identity::upkeep_trace(h, &["account card: names no member — due a flush, its page flushes it first".into()]);
        return;
    }
    let seed = identity::space_member_seed(data_seed);
    let public = ed25519_dalek::SigningKey::from_bytes(&seed).verifying_key().to_bytes();
    let cred = identity::space_member_credential(did, data_seed, &public);
    let leaf = Account::of(&seed).leaf_key().to_bytes();
    let value = serde_json::json!({ "cred": identity::hex(&cred), "leaf": identity::hex(&leaf) }).to_string().into_bytes();
    let said = match card_o.prepare_rows(&[(b"beekem".to_vec(), value)]).ok_or_else(|| "the card would not take the row".to_string()).and_then(|step| crate::write::signed_with(h, member, card_o, step, identity::upkeep_sign_channel)) {
        Ok(io) => {
            first.push(io);
            format!("this account's member written on its card (card {} seq {})", identity::hex(&card_id[..4]), card_o.seq())
        }
        Err(why) => format!("this account's member NOT written on its card: {why}"),
    };
    identity::upkeep_trace(h, &[format!("account card: {said}")]);
}

/// THE ACCOUNT's CHANNEL FLUSHED BY ITS NODE (G2c 3d), in two rounds as the page's `storage` does it — a tail never names
/// a root whose blocks are not there: its new tree's BLOCKS put first (`write::block_puts`, the one placing) and the
/// flush recorded (its root's hash, the blocks' ids); a LATER round (another event) signs the step naming that root, the
/// same flush made again from the same pending rows — once EVERY BLOCK's PUT IS ANSWERED (`block_put`, from
/// `node::put`): a step signed at the next event, its PUTs still out, landed before them, a reader found a block NOT
/// THERE and its round stopped for good (sim device-joins seeds 291/398 at 1000 seeds). A PUT refused, or unanswered at
/// a later wake-up, is sent again. The rows waiting written by the round after. Each round's channel read again.
const FLUSH: &[u8] = b"identity_account_tree/flush/";
type FlushRecord = ([u8; 32], (u64, u64), Vec<[u8; 32]>);
fn flush_record<H: Host>(h: &H, member: &[u8; 32]) -> Option<FlushRecord> {
    h.get_secret(&[FLUSH, &member[..]].concat()).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok())
}
/// A PUT's ANSWER (`node::put`): a block of a member's pending flush answered taken is no longer waited on.
pub fn block_put<H: Host>(h: &mut H, id: &[u8; 32], ok: bool) {
    if !ok {
        return;
    }
    for member in identity::upkeep_members(h) {
        let Some((root, at, mut left)) = flush_record(h, &member) else { continue };
        if left.contains(id) {
            left.retain(|x| x != id);
            h.set_secret(&[FLUSH, &member[..]].concat(), &bincode::serialize(&(root, at, &left)).expect("a flush encodes"));
            if left.is_empty() {
                mark_changed(h, &member);
            }
        }
    }
}
fn flush<H: Host>(h: &mut H, member: &[u8; 32], c: &crate::table::Codes, o: &mut data::Open, read_of: &str, again: Option<u64>) -> Result<(Vec<Io>, Vec<[u8; 32]>, Option<String>), String> {
    #[cfg(test)]
    if NO_ACCOUNT_FLUSH.with(|f| f.get()) {
        return Err("the account's channel is due a flush: a page does it".into());
    }
    let f = match o.flush() {
        Ok(data::Step::Ready(f)) => f,
        Ok(_) => return Err("the account's channel is due a flush and would not flush".into()),
        Err(why) => return Err(format!("the account's channel is due a flush and would not flush: {why}")),
    };
    let event = (identity::upkeep_wakeups(h), identity::upkeep_decides(h));
    let key = [FLUSH, &member[..]].concat();
    let put = flush_record(h, member);
    mark_changed(h, member);
    #[cfg(test)]
    let answered_only = !NO_FLUSH_ANSWERED.with(|x| x.get());
    #[cfg(not(test))]
    let answered_only = true;
    match put {
        Some((root, at, left)) if root == f.hash && at != event && (left.is_empty() || !answered_only) => {
            let io = channel_step(h, member, o, (f.seq, f.hash), again)?;
            h.set_secret(&key, &[]);
            let why = format!("the channel flushed: its step naming the new root ({read_of})");
            crate::upkeep::followed(h, member, &craftworks_rules::steps::ACCOUNT, craftworks_rules::steps::ACCOUNT_TREE, &why);
            Ok((vec![io], Vec::new(), Some(why)))
        }
        // (Its blocks' PUTs not all answered: sent again at a later wake-up — a PUT refused, or never answered.)
        Some((root, at, left)) if root == f.hash && !left.is_empty() && at.0 != event.0 => {
            let (all, ids) = crate::write::block_puts(c, &f)?;
            let io: Vec<Io> = all.into_iter().zip(ids).filter(|(_, id)| left.contains(id)).map(|(io, _)| io).collect();
            h.set_secret(&key, &bincode::serialize(&(root, event, &left)).expect("a flush encodes"));
            Ok((io, Vec::new(), Some(format!("the channel's flush: {} block PUT(s) unanswered, sent again ({read_of})", left.len()))))
        }
        Some((root, _, left)) if root == f.hash => Ok((Vec::new(), Vec::new(), Some(format!("the channel's flush: its step once its blocks' PUTs are answered ({} left)", left.len())))),
        _ => {
            let (io, ids) = crate::write::block_puts(c, &f)?;
            h.set_secret(&key, &bincode::serialize(&(f.hash, event, &ids)).expect("a flush encodes"));
            // (CONTRACTS THIS NODE MAKES, as any other write's — `write::carried`: this node's pages read the channel too,
            // and read a delegate's PUT NOT THERE. 12-23, k95-long-tree: fx's page lost its channel at the first flush.)
            crate::write::carried(h, c, &io);
            let why = format!("the channel due a flush: {} tree block(s) put, its step once they are answered ({read_of})", io.len());
            crate::upkeep::followed(h, member, &craftworks_rules::steps::ACCOUNT, craftworks_rules::steps::ACCOUNT_TREE, &why);
            Ok((io, Vec::new(), Some(why)))
        }
    }
}

/// The `m/<n>/<e>` copies a device from before the tree opens (`open_mls_sealed`, above): each generation not held yet
/// whose copy opens with an MLS epoch the identity keeps, held. How many.
fn open_mls_sealed<H: Host>(h: &mut H, member: &[u8; 32], rows: &BTreeMap<Vec<u8>, Vec<u8>>) -> usize {
    #[cfg(test)]
    if NO_MLS_OPEN.with(|f| f.get()) {
        return 0;
    }
    let kept: BTreeMap<u64, [u8; 32]> = identity::account_mls_epochs(h, member).into_iter().collect();
    if kept.is_empty() {
        return 0;
    }
    let mut n = 0;
    for (k, v) in rows {
        let Some(k) = std::str::from_utf8(k).ok().and_then(|k| k.strip_prefix("m/")) else { continue };
        let mut p = k.split('/');
        let (Some(num), Some(e)) = (p.next().and_then(|x| x.parse::<u64>().ok()), p.next().and_then(|x| x.parse::<u64>().ok())) else { continue };
        let Some(secret) = kept.get(&e) else { continue };
        if identity::account_epoch_secret(h, member, num).is_some() {
            continue;
        }
        let plain = std::str::from_utf8(v).ok().and_then(identity::unhex).and_then(|b| identity::bag_open(&craftworks_rules::members::mls_seal_key(secret), &b));
        if let Some(g) = plain.and_then(|p| <[u8; 32]>::try_from(p).ok()) {
            if identity::hold_epoch(h, member, None, num, &g) {
                n += 1;
            }
        }
    }
    if n > 0 {
        identity::upkeep_trace(h, &[format!("account tree: {n} generation(s) opened with the account's MLS epoch (m/)")]);
    }
    n
}

/// THE ACCOUNT's CHANNEL AS IT GOES TO ITS NEW ADDRESS (K8.7 — `Request::AccountChannelClean`, served here: members.js
/// `cleanChannel` judged it on the page from its own tree before G2c 3d). ONLY WHAT THE REMOVER VOUCHES FOR (10-28
/// re-review: rows of kinds it cannot check, written by the removed device between the rotation and the move, were
/// promoted into the channel only the new key writes): every operation (each merge judges it), a leaf only signed by
/// its member, the pre-tree words escrows (`e/`, `info`, `start`: they open only with the words) as they stand; each
/// generation's escrow MADE AGAIN from the generations this identity holds, to the key log's (`log`) encryption key;
/// and the new seed sealed for the devices that stay with THE GENERATION OF THE TREE A ROUND JUDGED ON THIS KEY LOG's
/// HEAD to place exactly its devices (`k/<seq>/<n>` — made after the removal's key change: the removed device never
/// reaches it). REFUSED (no rows, its case said) while no round has judged this head so (`complete`), or its tree placed
/// a device the list put out (`Decided.placed`). No `m/`: after a removal the MLS bridge is closed for good.
pub fn clean_channel<H: Host>(h: &H, member: &[u8; 32], rows: &[(String, String)], seq: u32, seed: [u8; 32], log: &[u8], stir: [u8; 32]) -> identity::Answer {
    let no = |why: &str| identity::Answer::ChannelCleaned { rows: Vec::new(), why: why.to_string() };
    let Some((did, _)) = identity::upkeep_account(h, member) else { return no("the account's data key is not held here") };
    let Some(log) = craftworks_idlog_contract::read(&did, log) else { return no("the key log does not read") };
    if !identity::upkeep_placed(h, member, None).unwrap_or(false) {
        return no("the account's tree still places a device no longer the account's, or not this one: its round has not taken it out yet");
    }
    // A REMOVAL TAKES BACK EVERYTHING (K8.7): the seed only with a generation judged on THIS head — never a gate or a
    // mark an earlier round left (live k87-rot on 4aabd8d: sealed with the generation from before the removal, the
    // removed fx's node opened it and kept the new data key).
    let n = match complete(h, member) {
        Some((judged, n)) if judged == log.head().seq && judged >= seq => n,
        Some((judged, _)) => return no(&format!("the account's tree was last judged whole on key log {judged}, not this rotation's head {}: its round has not judged it yet", log.head().seq)),
        None => return no("the account's tree does not place every device that stays yet: its round has not added it"),
    };
    let Some(mark) = identity::account_epoch_secret(h, member, n) else { return no("the generation its round judged is not held here") };
    let enc = log.head().enc;
    let mut out: Vec<(String, String)> = Vec::new();
    for (k, v) in rows {
        if k.starts_with("o/") || k.starts_with("e/") || k == "info" || k == "start" {
            out.push((k.clone(), v.clone()));
        } else if let Some(m) = k.strip_prefix("d/").and_then(identity::unhex32) {
            let l: serde_json::Value = serde_json::from_str(v).unwrap_or_default();
            let (Some(leaf), Some(sig)) = (l["leaf"].as_str().and_then(identity::unhex32), l["sig"].as_str().and_then(identity::unhex).and_then(|s| <[u8; 64]>::try_from(s).ok())) else { continue };
            if craftworks_groups::leaf_checks(&m, &leaf, &sig) {
                out.push((k.clone(), v.clone()));
            }
        }
    }
    // EVERY OPERATION THIS NODE's TREE HOLDS that the rows lack — the removal and its key change, written by this node
    // a moment before the page read the old channel (its copy lags the node's write: live k87-three on 2374, the new
    // channel held no removal, the staying fz's node never reached the generation the seed is sealed with — "its new
    // seed not opened here"). Each one our check merged: vouched for.
    if let Some(seed_m) = identity::upkeep_device_seed(h, member) {
        let (g, saved) = saved_tree(h, member, &did, &seed_m);
        if saved {
            let have: Vec<Vec<u8>> = out.iter().filter(|(k, _)| k.starts_with("o/")).filter_map(|(_, v)| identity::unhex(v)).collect();
            for op in Group::held_ops(&g.save_held(&have, &[])) {
                out.push((format!("o/{}", craftworks_rules::members::keyop_key(&op)), identity::hex(&op)));
            }
        }
    }
    let mut eph = blake3::derive_key("craftworks account channel clean", &stir);
    for (g, secret) in identity::account_generations(h, member) {
        eph = blake3::derive_key("craftworks account tree escrow next", &eph);
        out.push((format!("g/{g}"), identity::hex(&craftworks_account::escrow_seal(&enc, &secret, eph))));
    }
    let nonce: [u8; 12] = blake3::derive_key("craftworks account channel seed nonce", &eph)[..12].try_into().expect("12");
    out.push((format!("k/{seq}/{n}"), identity::hex(&identity::bag_seal(&craftworks_rules::members::data_seal_key(&mark), 0, &seed, nonce))));
    identity::Answer::ChannelCleaned { rows: out, why: String::new() }
}

#[cfg(test)]
thread_local! {
    /// G2c 3d's controls — each the node as it was while only a page did it: the remover's node adopts (stops) on its
    /// own rotation (`NO_REMOVER_STAYS`); a channel due a flush is left to a page (`NO_ACCOUNT_FLUSH`); the `m/` copies
    /// are opened by none (`NO_MLS_OPEN`).
    pub(crate) static NO_REMOVER_STAYS: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    pub(crate) static NO_ACCOUNT_FLUSH: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    pub(crate) static NO_MLS_OPEN: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// …and a registration's channel is made by a page (`NO_NEW_CHANNEL`).
    pub(crate) static NO_NEW_CHANNEL: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// …and a flush's step signed at the next event, its blocks' PUTs answered or not (`NO_FLUSH_ANSWERED`).
    pub(crate) static NO_FLUSH_ANSWERED: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// …and more rows than a step holds on a tail with none pending: a flush of nothing, refused (`NO_ROWS_CAP`).
    pub(crate) static NO_ROWS_CAP: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// …and this account's member left off its card by its node (8750b33: the page's write, skipped on a fresh
    /// registration — `NO_OWN_MEMBER`).
    pub(crate) static NO_OWN_MEMBER: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE SIM's I-o: every card this node's round found naming no member (its id) — the run's output must carry it.
    pub(crate) static MEMBER_DECIDED: std::cell::RefCell<Vec<[u8; 32]>> = const { std::cell::RefCell::new(Vec::new()) };
}
fn no_new_channel() -> bool {
    #[cfg(test)]
    return NO_NEW_CHANNEL.with(|f| f.get());
    #[cfg(not(test))]
    false
}
#[cfg(test)]
thread_local! {
    /// G2c 4a's control: no node mover — the tables stay under the old key until a page moves them (as before).
    pub(crate) static NO_MOVE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
fn no_move() -> bool {
    #[cfg(test)]
    return NO_MOVE.with(|f| f.get());
    #[cfg(not(test))]
    false
}

/// A ROTATION's MOVE, as this node holds it (`MOVING ‖ member`): its key log seq, every PUT it signed (its id and the
/// PUT, in the order sent — a tree's blocks before the tail naming them), which were TAKEN, and when last sent (a
/// wake-up count). Written in the run that signs (the commit journal: the guard's record and this one land together —
/// a run killed before its commit signed nothing anyone holds; one killed after, sends what it kept again).
const MOVING: &[u8] = b"identity_keys/moving/";
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
struct Moving {
    seq: u32,
    puts: Vec<([u8; 32], Io)>,
    taken: Vec<[u8; 32]>,
    tables: Vec<String>,
    sent_at: u64,
}
fn moving<H: Host>(h: &H, member: &[u8; 32]) -> Option<Moving> {
    h.get_secret(&[MOVING, &member[..]].concat()).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok())
}
fn set_moving<H: Host>(h: &mut H, member: &[u8; 32], m: Option<&Moving>) {
    let _ = h.set_secret(&[MOVING, &member[..]].concat(), &m.map(|m| bincode::serialize(m).expect("a move encodes")).unwrap_or_default());
}
/// A PUT's ANSWER (`node::put`): a move's PUT answered taken — its round begun again at the next wake-up (or the page's
/// next `Decide`), which keeps the new key once every one is taken and carried.
pub fn move_put<H: Host>(h: &mut H, id: &[u8; 32], ok: bool) {
    if !ok {
        return;
    }
    for member in identity::upkeep_members(h) {
        let Some(mut m) = moving(h, &member) else { continue };
        if m.puts.iter().any(|(x, _)| x == id) && !m.taken.contains(id) {
            m.taken.push(*id);
            set_moving(h, &member, Some(&m));
            mark_changed(h, &member);
        }
    }
}
/// A move's PUTs as kept (the tests: a run's writes lost).
#[cfg(test)]
pub(crate) fn moving_puts<H: Host>(h: &H, member: &[u8; 32]) -> Vec<Io> {
    moving(h, member).map(|m| m.puts.into_iter().map(|(_, x)| x).collect()).unwrap_or_default()
}
/// Whether `member` has a move under way (`woke`: its round begun at a wake-up — what is not taken sent again).
fn move_due<H: Host>(h: &H, member: &[u8; 32]) -> bool {
    moving(h, member).is_some()
}

/// THE ACCOUNT's TABLES MOVED TO THE ROTATION's NEW DATA KEY BY ITS NODE (K8.7; storage.js `moveShared` + keys.js
/// `rotateDataNow` before G2c 4a, the page's): every table the data key ADDRESSES — the directory (`tables`, under its
/// table key), the card (public; its member `beekem` kept as `beekem-was/<seq>`), the account's channel (`mls`: cleaned —
/// `clean_channel`: the new seed sealed for the devices that stay), the public tables the card lists and the
/// write-credential tables the directory names (32-hex) — each READ WHOLE under the old key (absent: not moved; one
/// not read yet: read first), WRITTEN at the new address signed with the pending key (`upkeep_sign_pending`), a table
/// of `FLUSH_AT` rows or more as a tree (its blocks first). Private tables (device feeds) do not move. Every PUT listed
/// for this node's pages to carry (no other node reads the new address before the key is kept, and freenet serves this
/// node's pages a delegate's PUT only once another node takes it). THE NEW KEY KEPT (`upkeep_data_keep`, the rotation's
/// commit) only once every PUT is taken and carried; until then each round says how far it is, and a wake-up sends
/// again what is not taken. RESUMABLE: what was signed is kept (`MOVING`) and sent again, never signed anew.
#[allow(clippy::too_many_arguments)]
fn move_shared<H: Host>(
    h: &mut H,
    r: &Round,
    c: &crate::table::Codes,
    member: &[u8; 32],
    log: &craftworks_idlog_contract::Log,
    names: &[u8; 32],
    old: &[u8; 32],
    card_rows: &BTreeMap<Vec<u8>, Vec<u8>>,
    ch_rows: &BTreeMap<Vec<u8>, Vec<u8>>,
) -> Result<(Vec<Io>, Vec<[u8; 32]>, Option<String>), String> {
    let (seed, seq) = identity::data_pending(h, member).ok_or("no rotation pending here")?;
    let step = |h: &mut H, said: String| {
        crate::upkeep::followed(h, member, &craftworks_rules::steps::ACCOUNT, craftworks_rules::steps::ACCOUNT_TREE, &said);
        said
    };
    // A MOVE UNDER WAY: kept once every PUT is taken and carried; else what is not taken sent again, once a wake-up.
    if let Some(mut m) = moving(h, member).filter(|m| m.seq == seq) {
        let carrying = crate::door::page_carrying(h);
        let open: Vec<Io> = m.puts.iter().filter(|(id, _)| !m.taken.contains(id)).map(|(_, x)| x.clone()).collect();
        let carried = m.puts.iter().filter(|(id, _)| !carrying.contains(id)).count();
        if open.is_empty() && carried == m.puts.len() {
            if !identity::upkeep_data_keep(h, member, seed) {
                return Err("the account's new data key would not be saved".into());
            }
            set_moving(h, member, None);
            mark_changed(h, member);
            let said = step(h, format!("the account's data key rotated (key log {seq}): {} table(s) moved to the new key ({}), every write taken — the new key kept; its page starts again on it", m.tables.len(), m.tables.join(", ")));
            return Ok((Vec::new(), Vec::new(), Some(said)));
        }
        let now = identity::upkeep_wakeups(h);
        let again = if m.sent_at < now && !open.is_empty() {
            m.sent_at = now;
            set_moving(h, member, Some(&m));
            open
        } else {
            Vec::new()
        };
        let said = step(h, format!("moving the account's tables to its new data key (key log {seq}): {} of {} write(s) taken, {carried} carried by its page{}", m.taken.len(), m.puts.len(), if again.is_empty() { "" } else { " — the rest sent again" }));
        return Ok((again, Vec::new(), Some(said)));
    }
    // READ under the old key: the directory, then each table it and the card name.
    let tk = |t: &str| identity::table_key(names, t, 0);
    let mut dir_o = data::Open::new(c.tail, old, identity::CATALOG);
    dir_o.set_table_key(tk(identity::CATALOG));
    let dir_id = dir_o.id_bytes();
    let Some(dir) = got(r, &dir_id) else { return Ok((Vec::new(), vec![dir_id], None)) };
    let dir_rows = match dir {
        None => None,
        Some(st) => match open_rows(r, c, &mut dir_o, &st, "directory")? {
            Ok(rows) => Some(rows),
            Err(want) => {
                crate::door::content_addressed(h, &want);
                return Ok((Vec::new(), want, None));
            }
        },
    };
    let text = |k: &[u8]| String::from_utf8(k.to_vec()).ok();
    let mut publics: Vec<String> = card_rows.iter().filter(|(_, v)| data::catalog_row(v) == Some(data::Place::Listed)).filter_map(|(k, _)| text(k)).collect();
    for k in dir_rows.iter().flat_map(|d| d.keys()).filter_map(|k| text(k)) {
        if k.len() == 32 && k.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase()) && !publics.contains(&k) {
            publics.push(k);
        }
    }
    publics.retain(|n| n != "card" && n != identity::CHANNEL);
    let mut tables: Vec<(String, bool, Vec<(Vec<u8>, Vec<u8>)>)> = Vec::new();
    if let Some(d) = dir_rows {
        tables.push((identity::CATALOG.to_string(), false, d.into_iter().collect()));
    }
    let renamed = format!("beekem-was/{seq}").into_bytes();
    tables.push(("card".into(), true, card_rows.iter().map(|(k, v)| (if k == b"beekem" { renamed.clone() } else { k.clone() }, v.clone())).collect()));
    let mut want = Vec::new();
    for n in &publics {
        let mut o = data::Open::new(c.tail, old, n);
        o.public = true;
        let id = o.id_bytes();
        match got(r, &id) {
            None => want.push(id),
            Some(None) => {}
            Some(Some(st)) => match open_rows(r, c, &mut o, &st, n)? {
                Ok(rows) => tables.push((n.clone(), true, rows.into_iter().collect())),
                Err(w) => {
                    crate::door::content_addressed(h, &w);
                    want.extend(w);
                }
            },
        }
    }
    if !want.is_empty() {
        return Ok((Vec::new(), want, None));
    }
    // THE CHANNEL CLEANED (the new seed sealed for the devices that stay) — refused while the tree is not judged so.
    let rows: Vec<(String, String)> = ch_rows.iter().filter_map(|(k, v)| Some((text(k)?, text(v)?))).collect();
    let stir = blake3::derive_key("craftworks account move stir", &seed);
    let identity::Answer::ChannelCleaned { rows: cleaned, why } = clean_channel(h, member, &rows, seq, seed, &log.encode(), stir) else { return Err("the channel not cleaned".into()) };
    if cleaned.is_empty() {
        return Err(format!("the account's channel not moved yet: {why}"));
    }
    tables.push((identity::CHANNEL.to_string(), false, cleaned.into_iter().map(|(k, v)| (k.into_bytes(), v.into_bytes())).collect()));
    // WRITTEN at the new address, each signed with the pending key.
    let new = ed25519_dalek::SigningKey::from_bytes(&seed).verifying_key().to_bytes();
    let mut puts: Vec<([u8; 32], Io)> = Vec::new();
    for (label, public, rows) in &tables {
        let mut o = data::Open::new(c.tail, &new, label);
        if *public {
            o.public = true;
        } else {
            o.set_table_key(tk(label));
        }
        let signed = if rows.len() < data::FLUSH_AT {
            o.prepare_rows(rows).ok_or_else(|| format!("{label}: the new tail would not take its rows"))?
        } else {
            let data::Step::Ready(f) = o.replace(rows.clone())? else { return Err(format!("{label}: its new tree is not whole")) };
            let (io, ids) = crate::write::block_puts(c, &f)?;
            puts.extend(ids.into_iter().zip(io));
            (f.seq, f.hash)
        };
        let io = crate::write::signed_with(h, member, &mut o, signed, identity::upkeep_sign_pending)?;
        puts.push((o.id_bytes(), io));
    }
    let m = Moving { seq, puts, taken: Vec::new(), tables: tables.iter().map(|(n, _, r)| format!("{n}: {}", r.len())).collect(), sent_at: identity::upkeep_wakeups(h) };
    set_moving(h, member, Some(&m));
    let carry: Vec<([u8; 32], &Io)> = m.puts.iter().map(|(id, x)| (*id, x)).collect();
    crate::door::page_carry(h, &carry);
    let said = step(h, format!("the account's tables moving to its new data key (key log {seq}): {} write(s) for {} table(s) ({})", m.puts.len(), m.tables.len(), m.tables.join(", ")));
    Ok((m.puts.into_iter().map(|(_, x)| x).collect(), Vec::new(), Some(said)))
}

/// The account's tree, as its last whole round left it, PLACES EXACTLY THE DEVICES LIST (no stray, every current device
/// with a signed leaf placed) — `clean_channel`'s gate: `(the key log's head seq that round judged on, the generation
/// that tree is written with)`; `None` not complete. Written only when it changes. (An earlier form — one flag, the
/// seed sealed with the node's mark — stored `[1]`/`[0]`: read as not complete, the next whole round writes it anew.)
const COMPLETE: &[u8] = b"identity_account_tree/complete/";
fn set_complete<H: Host>(h: &mut H, member: &[u8; 32], judged: Option<(u32, u64)>) {
    if complete(h, member) != judged {
        h.set_secret(&[COMPLETE, &member[..]].concat(), &bincode::serialize(&judged).expect("a gate encodes"));
    }
}
pub(crate) fn complete<H: Host>(h: &H, member: &[u8; 32]) -> Option<(u32, u64)> {
    h.get_secret(&[COMPLETE, &member[..]].concat()).filter(|b| b.len() > 1).and_then(|b| bincode::deserialize(&b).ok()).flatten()
}
#[cfg(test)]
pub(crate) fn set_complete_for_tests<H: Host>(h: &mut H, member: &[u8; 32], judged: Option<(u32, u64)>) {
    set_complete(h, member, judged);
}
