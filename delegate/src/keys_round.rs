//! K5 — A BEEKEM SPACE KEPT TO ITS LIST BY THE NODE, every page closed (docs/proposals/members-and-keys-beekem.md, K5).
//! The follower round read the space's acts AND its `pub-keyops` (every member's feeds); here, for a space with a tree:
//!
//!   1. THE TREE, rebuilt from the operations (nothing kept: every leaf secret of the account derives — K6).
//!   2. OUR CHECK from the replay (`gov`) and the members' cards (`Reading::beekem`): the page's `members` check.
//!   3. THE GENERATIONS reached kept as the space's epochs (`keep_generations`: held; a clean tree's current one written
//!      with): the node reads the space's new rows.
//!   4. RECONCILE, from a WHOLE read only (I6): add each listed account its card names and the tree does not place (by
//!      the latest act letting it in), remove each placed member whose account the list no longer names (by the act
//!      putting it out); then ONE key change. No turns: several nodes doing it at once merge.
//!   5. WRITTEN into this member's own `pub-keyops` (`write::rows`).


use craftworks_groups::{Account, Group, ListCheck};
use craftworks_identity::{self as identity, Host, Mandate};

use super::{followed, governance, hex, keep, next_space, Io, Round, Step};
use crate::picture::{learn_inbox_keys};
pub(crate) use crate::picture::{inbox_keys_kept, known};
use crate::rekey_round::Held;
use crate::file_io::{FileRead, FileWrite, Read, Wrote};
use crate::write::{self, Next};
use craftworks_identity::unhex32;

/// The most cards a round reads (the rest the next round): their decoding is the round's duty time.
pub(crate) const CARDS_A_ROUND: usize = 8;
/// The accounts whose card is READ FIRST next round (`member ‖ space` → `[DID]`): those an operation waits on
/// (`MergedAll::waiting_cards` — the one who added them read it). (10-29, fz: asked once before the card had its
/// member, then held "none" ten minutes; the tree never placed them.) No time kept: a card not there is asked again the
/// next time the space's round runs — on a change (FOUNDATION §3 R7) — and a card learned is followed by the door.
const FIRST: &[u8] = b"identity_upkeep/beekem-first/";
pub(super) fn first<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> Vec<String> {
    h.get_secret(&[FIRST, &member[..], &space[..]].concat()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
fn set_first<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], dids: &[String]) {
    h.set_secret(&[FIRST, &member[..], &space[..]].concat(), &bincode::serialize(dids).expect("a list encodes"));
}

/// The members this node has written a binding for, in its own feed (#68, `groups::bindings_owed`'s `mine`) — never
/// written again.
const BOUND: &[u8] = b"identity_keys/bound/";
fn bound_mine<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> Vec<[u8; 32]> {
    h.get_secret(&[BOUND, &member[..], &space[..]].concat()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
fn bound_mine_add<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], written: &[[u8; 32]]) {
    let mut all = bound_mine(h, member, space);
    let n = all.len();
    for m in written {
        if !all.contains(m) {
            all.push(*m);
        }
    }
    if all.len() != n {
        h.set_secret(&[BOUND, &member[..], &space[..]].concat(), &bincode::serialize(&all).expect("a list encodes"));
    }
}
/// THE BINDING ROWS THIS NODE OWES (#68, `groups::bindings_owed`, the page's too): for each member its tree places by an
/// add it merged — none visible yet (`bound`: those that verify), or one that entered by itself — the card value it read, as
/// `b/<member>`.
fn owed_bindings(bound: &[[u8; 32]], ops: &[Vec<u8>], placed: &[[u8; 32]], me: &[u8; 32], mine: &[[u8; 32]], values: &[([u8; 32], Vec<u8>)]) -> Vec<(Vec<u8>, Option<Vec<u8>>)> {
    let visible = |m: &[u8; 32]| bound.contains(m);
    craftworks_groups::bindings_owed(ops, placed, me, &visible, &|m| mine.contains(m))
        .into_iter()
        .filter_map(|m| values.iter().find(|(x, _)| *x == m).map(|(_, v)| (craftworks_rules::members::binding_key(&m).into_bytes(), Some(v.clone()))))
        .collect()
}
/// The spaces a WHOLE picture of this node listed its account in (`member ‖ space` → [1]): never said `not-listed` after.
const LISTED_ONCE: &[u8] = b"identity_keys/listed-once/";
fn listed_once<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32]) {
    if !was_listed(h, member, space) {
        h.set_secret(&[LISTED_ONCE, &member[..], &space[..]].concat(), &[1]);
    }
}
fn was_listed<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> bool {
    #[cfg(test)]
    if NO_LISTED_ONCE.with(|f| f.get()) {
        return false;
    }
    h.get_secret(&[LISTED_ONCE, &member[..], &space[..]].concat()).is_some_and(|b| b == [1])
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL: an act there and not counted names nobody (the counted list alone).
    pub(crate) static NO_ACTS_NAMED: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL: a space this node's whole picture listed it in judged again from each read alone.
    pub(crate) static NO_LISTED_ONCE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (recovery, 12-09): a space only known of judged `listed` whatever its list says.
    pub(crate) static KNOWN_ALL_LISTED: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (d72a7cb): an operation waiting asks its feeds' next steps four times, then lets them go.
    pub(crate) static WAITING_LET_GO: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (5d54195): a tree placing a member its whole list puts out, the removal another's, asks
    /// nothing — it waits on a push.
    pub(crate) static NO_LIST_EVIDENCE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
fn no_list_evidence() -> bool {
    #[cfg(test)]
    return NO_LIST_EVIDENCE.with(|f| f.get()) || std::env::var("SIM_NO_LIST_EVIDENCE").is_ok();
    #[cfg(not(test))]
    false
}
fn waiting_let_go() -> bool {
    #[cfg(test)]
    return WAITING_LET_GO.with(|f| f.get()) || std::env::var("SIM_WAITING_LET_GO").is_ok();
    #[cfg(not(test))]
    false
}
/// WHETHER AN ACT THIS ROUND READ — counted or not — lets `did` in or puts it out (`gov::entry_move`; a row's `by` is its
/// feed's writer's account, as the replay fills it): a newcomer's own `join`, resting on keys still to come, is one.
fn acts_name(r: &Round, did: &str) -> bool {
    #[cfg(test)]
    if NO_ACTS_NAMED.with(|f| f.get()) {
        return false;
    }
    let by: std::collections::BTreeMap<String, &String> = r.reading.writer_dids.iter().map(|(n, d)| (crate::table::hex(n), d)).collect();
    r.reading.rows_each("acts").into_iter().chain(r.reading.rows_each("pub-acts")).any(|(_, row)| {
        let Ok(mut a) = serde_json::from_slice::<serde_json::Value>(&row.value) else { return false };
        if a.get("by").is_none() {
            if let (Some(o), Some(d)) = (a.as_object_mut(), by.get(&crate::table::hex(&row.id.0))) {
                o.insert("by".into(), serde_json::Value::String((*d).clone()));
            }
        }
        craftworks_gov::entry_move(&a).is_some_and(|(_, d)| d == did)
    })
}
/// No act names the owner's own placement (its tree's first operation).


/// THE ROUND's BEEKEM STEP for this space (the follower's, after its read).
pub(super) fn reconcile<H: Host>(h: &mut H, c: &Held, r: Round, m: &Mandate, now_ms: u64) -> Vec<Io> {
    // WHAT THE HISTORY ASKS ARE ANSWERED FROM, widened by this read (FOUNDATION "Members and keys" (f)): the list now
    // (`governance` keeps it whole: `upkeep::roster_kept`), each account's inbox key from its card. An asker THIS read
    // lists first is answered HERE, by the round that lists it (`history_round::entered`, under the same cap) — never a
    // wake-up later (11-27, k68-erase on fx, 5 of 5 failures: the round that admitted C ran after its wake-up's history
    // step, the next wake-ups were skipped — the admitting round had spent the duty budget — and C's answer missed the
    // probe's 4 minutes). Every other pending ask stays the wake-up's history step's (11-26: one cap a wake-up).
    let mut io = Vec::new();
    // (A space only KNOWN OF — `identity::MANDATE_KNOWN` — is judged, never answered or asked for: `keys_reconcile`.)
    if let Some(gov) = governance(h, &r, now_ms).filter(|_| m.state != identity::MANDATE_KNOWN) {
        let keys = learn_inbox_keys(h, &r.member, &r.space, &r.reading.inbox_keys);
        io.extend(crate::history_round::entered(h, &r.member, &r.space, &keys, now_ms));
        // (A KEY A READ HERE FOUND MISSING whose ask waited on the owner's inbox key — `history_round::gaps`: asked by
        // this round, with the keys its read learned. G2c 3c.)
        io.extend(crate::history_round::gap_ask(h, &r.member, &r.space, &gov.roster, &m.owner, &keys, now_ms));
        // (AN ASK WAITING ON ITS ASKER's INBOX KEY whose card this read found naming none: that copy let go and read
        // again — `history_round::card_without_inbox`, 12-13.)
        crate::history_round::card_without_inbox(h, &r.member, &r.space, &r.reading.cards_no_inbox, &keys);
    }
    io.extend(keys_reconcile(h, c, r, m, now_ms));
    io
}
/// A SPACE's TREE as this member's keys round last merged it (`Group::save` and whose each member is), kept per space —
/// written only when a merge took something new.
const TREE: &[u8] = b"identity_keys/tree/";
const TREE_KNOWN: &[u8] = b"identity_keys/tree-known/";
/// The saved tree (true), or an empty one (false: none saved, or one that does not load).
pub(crate) fn tree_for<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32], seed: &[u8; 32]) -> (Group, bool) {
    let key = [TREE, &member[..], &space[..]].concat();
    if let Some(mut g) = h.get_secret(&key).filter(|b| !b.is_empty()).and_then(|b| Group::load(&b, Account::of(seed)).ok()) {
        if let Some(k) = h.get_secret(&[TREE_KNOWN, &member[..], &space[..]].concat()) {
            g.take_known(&k);
        }
        return (g, true);
    }
    (Group::empty(space, Account::of(seed)), false)
}
pub(crate) fn keep_tree<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], g: &Group) {
    if let Ok(b) = g.save() {
        h.set_secret(&[TREE, &member[..], &space[..]].concat(), &b);
        h.set_secret(&[TREE_KNOWN, &member[..], &space[..]].concat(), &g.save_known());
    }
}
/// THE OPERATIONS LAST READ AHEAD OF THE LIST (`member ‖ space` → their digest, with the list's inputs): the same ones
/// never merged twice.
const AHEAD: &[u8] = b"identity_keys/read-ahead/";
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (d4406eef's rule): a short list reaches only what the check takes — a device starting from
    /// the words waits for good on an act sealed with the keys of the operation naming it.
    pub(crate) static NO_READ_AHEAD: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// A SHORT LIST STILL READS (`Group::readable`): the generations past what the check takes HELD FOR READING — the acts
/// sealed with them open, and the list is read whole by them. One held already is never replaced; the mark is not
/// touched; the judged tree holds its own over them (`keep_generations`). New ones (true): the round run again at once.
fn read_ahead<H: Host>(h: &mut H, r: &Round, g: &Group, ops: &[Vec<u8>], list: &ListCheck, name: &str) -> bool {
    #[cfg(test)]
    if NO_READ_AHEAD.with(|f| f.get()) {
        return false;
    }
    let mut d = blake3::Hasher::new();
    for op in ops {
        d.update(blake3::hash(op).as_bytes());
    }
    // (What a card or an act read since can change: whose each member is, its leaf, which acts are held.)
    d.update(&bincode::serialize(&(&list.by_member, &list.leaves, list.acts.keys().collect::<Vec<_>>())).expect("a list encodes"));
    let now = d.finalize();
    let key = [AHEAD, &r.member[..], &r.space[..]].concat();
    if h.get_secret(&key).as_deref() == Some(&now.as_bytes()[..]) {
        return false;
    }
    h.set_secret(&key, now.as_bytes());
    let mut n = 0;
    for (e, s) in g.readable(&r.space, ops, list) {
        if identity::epoch_secret(h, &r.member, r.space, e).is_none() && identity::hold_epoch(h, &r.member, Some(r.space), e, &s) {
            n += 1;
        }
    }
    if n > 0 {
        followed(h, &r.member, &r.space, "history-received", &format!("{name}: {n} generation(s) held for reading ahead of the list — read again with them"));
        crate::upkeep::again(h, &r.member, &r.space);
    }
    n > 0
}
/// THE STEPS THE SPACE's KEY FEEDS LOST ON THE WAY, LOOKED FOR while this account is not placed, or an operation waits.
/// 28 Dec 2026, private nodes: C's last five steps reached no other node, and D waited on three operations of A's: both
/// read the space and could not write, for good. Whose feed stands behind can't be told from here, so each of the
/// others' has its turn, `FEEDS_AT_ONCE` a time: the step after the one read asked by its own copy
/// (`versioned::repair`). This account's own is whole here, and the others can't know they are behind: its last step is
/// NAMED on the space's work list (`step_item`). After 2, 4, 8… wake-ups, `FEEDS_EVERY` at most — what is only on its
/// way arrives before the first.
const FEEDS_AGAIN: &[u8] = b"identity_keys/feeds-again/";
pub const FEEDS_AT_ONCE: usize = 8;
pub const FEEDS_EVERY: u64 = 64;
/// The next turn of a wait: `(state, feeds)` to `(state after, which feeds; none: not due)`. The state: the wake-up due,
/// the turns had, the feed next in turn.
fn feeds_turn(at: Option<(u64, u32, u32)>, now: u64, feeds: usize) -> ((u64, u32, u32), Option<Vec<usize>>) {
    let Some((due, n, from)) = at else { return ((now + 2, 0, 0), None) };
    // (A wake-up count begun again below what was kept — a store moved: begun afresh.)
    if now + FEEDS_EVERY < due {
        return ((now + 2, 0, from), None);
    }
    if now < due {
        return ((due, n, from), None);
    }
    let take = feeds.min(FEEDS_AT_ONCE);
    let from = from as usize % feeds.max(1);
    let which = (0..take).map(|k| (from + k) % feeds).collect();
    ((now + (4u64 << n.min(8)).min(FEEDS_EVERY), n.saturating_add(1), (from + take) as u32), Some(which))
}
/// "MY KEY FEED IS AT THIS STEP" (`kind` "feed-step", `target` "<the writer's device, hex>|<seq>|<n>"): posted OPEN by an
/// account that is not placed, on its first, third and sixth turn (`n`: an item of its own each time, a write there can
/// be lost too). A member's node whose copy is behind asks that step (`step_named`); a build before this one skips it.
pub fn step_item(w: &[u8; 32], seq: u64, n: u32) -> crate::work::Item {
    crate::work::Item::new(STEP_ITEM, &format!("{}|{seq}|{n}", identity::hex(w)), &[])
}
pub const STEP_ITEM: &str = "feed-step";
fn key_feed(tail: &[u8], w: &[u8; 32], space: &[u8; 32]) -> craftworks_data::Open {
    craftworks_data::Open::new(tail, w, &crate::table::table_name(space, "pub-keyops"))
}
/// Such an item read (`history_round::work_listed`). Only a feed the rounds here read (the list is open to write: a
/// stranger's names nothing), and only a step its writer signed is taken (`versioned::answered`). Why not, if not.
pub fn step_named<H: Host>(h: &mut H, space: &[u8; 32], target: &str) -> Result<(), &'static str> {
    let mut t = target.split('|');
    let (Some(w), Some(seq)) = (t.next().and_then(identity::unhex32), t.next().and_then(|s| s.parse::<u64>().ok())) else { return Err("its target does not parse") };
    let o = key_feed(&crate::codes::tail(h), &w, space);
    if !crate::door::known(h, &o.id_bytes()) {
        return Err("no round here reads that feed");
    }
    crate::versioned::named_step(h, &o.id_bytes(), &o.params, seq);
    Ok(())
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (45ae63c4): a feed's lost step is waited for, whatever the wait.
    pub(crate) static NO_FEEDS_AGAIN: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
fn feeds_again<H: Host>(h: &mut H, c: &Held, r: &Round, placed: bool) -> Vec<Io> {
    #[cfg(test)]
    if NO_FEEDS_AGAIN.with(|f| f.get()) {
        return Vec::new();
    }
    let feeds = r.reading.feeds_of(&c.tail, &["pub-keyops"]);
    let others: Vec<_> = feeds.iter().filter(|f| f.0 != r.member).collect();
    let key = [FEEDS_AGAIN, &r.member[..], &r.space[..]].concat();
    let at = h.get_secret(&key).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok());
    let (next, which) = feeds_turn(at, identity::upkeep_wakeups(h), others.len());
    if at != Some(next) {
        h.set_secret(&key, &bincode::serialize(&next).expect("numbers encode"));
    }
    crate::upkeep::look_again(h, &r.member, &r.space, Some(next.0));
    let Some(which) = which else { return Vec::new() };
    identity::upkeep_trace(h, &[format!("keys [{}]: waiting: the next step of {} of {} key feeds looked for", identity::hex(&r.space[..6]), which.len(), others.len())]);
    for i in which {
        let (_, id, params, seq) = others[i];
        crate::versioned::repair(h, id, params, *seq);
    }
    let turn = next.1 - 1;
    match feeds.iter().find(|f| f.0 == r.member) {
        Some((_, _, _, seq)) if !placed && matches!(turn, 0 | 2 | 5) => {
            let item = crate::work::Entry::Item(step_item(&r.member, *seq, turn));
            vec![crate::work::post(&crate::work::list_address(&r.space), &item, crate::work::Seal::Open(&r.space))]
        }
        _ => Vec::new(),
    }
}
/// THE STEPS THE LIST ITSELF LOST, LOOKED FOR where the whole read leaves this account off a space it was listed in: a
/// removal, or its adding again lost on the way (29 Dec 2026, private nodes: A's feed of acts one step short on C's node,
/// for good: "not on its list", and nothing asked). No telling which, so every other's feed that makes the list has its
/// turn, `LIST_AT_ONCE` a turn, the first at once, the next every `LIST_EVERY` wake-ups, `LIST_PASSES` times over and no
/// more: a real removal costs these reads once. `true`: still looking — the space's round comes again by itself
/// (`upkeep::look_again`), and no word is given: on `not-listed` the page drops the space for good.
const LIST_AGAIN: &[u8] = b"identity_keys/list-again/";
pub const LIST_PASSES: usize = 2;
pub const LIST_AT_ONCE: usize = 16;
pub const LIST_EVERY: u64 = 2;
fn list_again<H: Host>(h: &mut H, c: &Held, r: &Round) -> bool {
    #[cfg(test)]
    if NO_FEEDS_AGAIN.with(|f| f.get()) {
        return false;
    }
    let mut feeds = r.reading.feeds_of(&c.tail, &["acts", "pub-acts", "departed", "pub-departed"]);
    feeds.retain(|f| f.0 != r.member);
    let turns = (LIST_PASSES * feeds.len().div_ceil(LIST_AT_ONCE)) as u32;
    let key = [LIST_AGAIN, &r.member[..], &r.space[..]].concat();
    let now = identity::upkeep_wakeups(h);
    // (The wake-up its next turn is due, the turns had.)
    let (due, n): (u64, u32) = h.get_secret(&key).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or((0, 0));
    let waits = now < due && due <= now + LIST_EVERY;
    if !waits && n >= turns {
        return false;
    }
    if waits {
        crate::upkeep::look_again(h, &r.member, &r.space, Some(due));
        return true;
    }
    let due = now + LIST_EVERY;
    h.set_secret(&key, &bincode::serialize(&(due, n + 1)).expect("numbers encode"));
    crate::upkeep::look_again(h, &r.member, &r.space, Some(due));
    let from = n as usize * LIST_AT_ONCE;
    let take = feeds.len().min(LIST_AT_ONCE);
    identity::upkeep_trace(h, &[format!("list [{}]: this account is not on it: the next step of {take} of its {} feeds looked for (turn {} of {turns})", identity::hex(&r.space[..6]), feeds.len(), n + 1)]);
    for k in 0..take {
        let (_, id, params, seq) = &feeds[(from + k) % feeds.len()];
        crate::versioned::repair(h, id, params, *seq);
    }
    true
}
/// On the list: that wait is over (one put out later begins its own).
fn list_settled<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32]) {
    let key = [LIST_AGAIN, &member[..], &space[..]].concat();
    if h.get_secret(&key).is_some_and(|b| !b.is_empty()) {
        h.set_secret(&key, &[]);
        crate::upkeep::look_again(h, member, space, None);
    }
}
/// (Tests: the turns had; `afresh`: none yet.)
#[cfg(test)]
pub(crate) fn list_looked_for_tests<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], afresh: bool) -> u32 {
    if afresh {
        list_settled(h, member, space);
    }
    let key = [LIST_AGAIN, &member[..], &space[..]].concat();
    h.get_secret(&key).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize::<(u64, u32)>(&b).ok()).map_or(0, |a| a.1)
}
/// Placed, nothing waiting: the wait is over.
fn feeds_settled<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32]) {
    let key = [FEEDS_AGAIN, &member[..], &space[..]].concat();
    if h.get_secret(&key).is_some_and(|b| !b.is_empty()) {
        h.set_secret(&key, &[]);
        crate::upkeep::look_again(h, member, space, None);
    }
}
fn keys_reconcile<H: Host>(h: &mut H, c: &Held, mut r: Round, m: &Mandate, now_ms: u64) -> Vec<Io> {
    let Some(gov) = governance(h, &r, now_ms) else { return next_space(h, c, r) };
    let Some(seed) = identity::upkeep_space_member(h, &r.member) else {
        followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_NO_MEMBER, &format!("{}: the account's data key is not held here: its keys are a page's", m.name));
        return next_space(h, c, r);
    };
    // THE SPACE's TREE AS MERGED BEFORE (FOUNDATION §3 R7 — 11-04, k68: every pass merged every operation from an empty
    // tree, verifying each signature again; the keys round's compute was most of a wake-up's 200–800 ms): the saved tree
    // (`Group::save`, the page's saved trees the same) taken, and only what it does not hold merged.
    let (mut g, saved) = tree_for(h, &r.member, &r.space, &seed);
    // THE PICTURE (`picture::space`, G2c — the one builder of the space's key inputs, and the one judge of whether they
    // are whole): our check (`groups::ListCheck`, the page's too: each member's leaf as published — an add is taken only
    // with it), the members learned from cards, this node's own account, the members their accounts replaced, the
    // members bound by their adds (#68), the operations (one large stored as a file: read first), whom the list lets in
    // and puts out.
    let pic = match crate::picture::space(h, &c.tail, &r, m, &gov, &seed, now_ms) {
        Ok(p) => p,
        Err(to_read) => return read_file(h, c, r, m, to_read),
    };
    let (list, members, ops) = (&pic.list, &pic.members, &pic.ops);
    // (A measuring build names each operation read, by hash and issuer — 11-04: an add waited on "2 predecessor(s) on
    // no feed read here", and only this node's tree knew whose they were.)
    #[cfg(feature = "spend")]
    identity::upkeep_trace(h, &[format!(
        "keys [{}]: ops read {}",
        identity::hex(&r.space[..6]),
        ops.iter().filter_map(|o| craftworks_groups::op_info(o)).map(|(hash, kind, preds, by)| format!("{}:{kind} by {} on [{}]", identity::hex(&hash[..4]), identity::hex(&by[..4]), preds.iter().map(|p| identity::hex(&p[..4])).collect::<Vec<_>>().join(" "))).collect::<Vec<_>>().join("; ")
    )]);
    // 1–2. THE OPERATIONS merged through our check, in any order (`Group::merge_all`: the one loop, the page's too).
    let mut merged = g.merge_all(ops, list);
    // (What the saved tree holds that NO FEED holds and our check admits — written again below from a whole picture,
    // its author's signature as it was: `Group::unpublished`, members.js's rule — G2c phase 2: the node merged them and
    // never wrote them, so an operation its own write lost — a fork past it — stayed on no feed while every page was
    // closed, and every operation built on it waited for good.)
    let lost: Vec<Vec<u8>> = if saved && !no_republish() { g.unpublished(ops, list) } else { Vec::new() };
    // (The saved tree HOLDS what the read does not — its position is not the network's (a fork, a reorder): merged again
    // afresh, and said — from the read AND what it holds that our check admits (`Group::rebuilt`, the page's too: its
    // own key change, not read back yet, is never dropped).)
    if !lost.is_empty() {
        identity::upkeep_trace(h, &[format!("keys [{}]: the saved tree holds operations the read does not — merged again afresh, those held too", identity::hex(&r.space[..6]))]);
        (g, merged) = g.rebuilt(&r.space, ops, &[], list);
        keep_tree(h, &r.member, &r.space, &g);
    } else if merged.fresh > 0 || !saved {
        keep_tree(h, &r.member, &r.space, &g);
    }
    // (AN OPERATION WAITING — on a predecessor no feed read here holds, or an act this read lacks: EVIDENCE that a feed
    // read here stands behind a step its writer made — VERSIONED COPIES, `versioned::next`: each feed's next step read
    // from its copy.)
    // A STANDING WAIT (G2c 3c/3d.8 — the one rule: a picture reads until it holds every version a record it holds
    // names; an operation names its predecessors): its feeds' next steps asked while it waits, never let go, the space
    // judged again at the next pass. (Sim kick+join seed 749 at 1000 seeds: D's push of A's key operations' seq 3 lost;
    // C's key change built on A's update there waited at D; the four asks of seq 3 went out before A made it, then the
    // let-go (`GONE_FOR`, 8 wake-ups) — D held "1 waiting" one step behind through the first rest. Its own write not
    // read back is no reason to wait less: the picture is short for it until a read holds it — `own_signed_unread`.)
    // (…WAITED FOR AN HOUR A DAY of one account's, not at all of one off the list: then left aside, the space decided
    // without it — `held_up`. It is still asked for and offered to every merge.)
    let mut whose: std::collections::BTreeSet<String> = merged.held.iter().map(|(_, by, _)| crate::held_up::who(list, by)).collect();
    whose.extend(pic.unread_by.iter().cloned());
    crate::held_up::count(h, &r.member, &r.space, &whose, now_ms);
    let left = crate::held_up::aside(list, &merged, &crate::held_up::Over::of(h, &r.member, &r.space));
    if left > 0 {
        identity::upkeep_trace(h, &[format!("keys [{}]: {left} waiting operation(s) left aside, decided without", identity::hex(&r.space[..6]))]);
    }
    if merged.waiting > 0 {
        crate::versioned::next(h, &r.member, &r.space, &r.reading, &c.tail, "an operation waits on what no feed read here holds", !waiting_let_go());
    }
    // (ITS HISTORY ASKED AND NOT ANSWERED — a standing picture too: an answer's name is on its answerer's card, a step
    // this read may stand behind, its push lost — G2c 3c/3d.7, sim create seed 160 at 1000 seeds: A's card naming its
    // answer to B pushed to B and lost, B waited on freenet's heal. Each card's and feed's next step read; judged again.)
    else if crate::history_round::asking_now(h, &r.member, &r.space) {
        crate::versioned::next(h, &r.member, &r.space, &r.reading, &c.tail, "its history asked and not answered", true);
    }
    // (Each add waiting on a card: that account's card read next round — by the act the add names.)
    let card_now: Vec<String> = merged.waiting_cards.iter().filter_map(|a| list.acts.get(a)).filter(|(inn, _)| *inn).map(|(_, d)| d.clone()).collect();
    set_first(h, &r.member, &r.space, &card_now);
    // A SHORT PICTURE still MERGES what our check takes (K4 fix, the page's too): an operation taken on a short read is
    // taken on the whole one too; one it does not take waits for the whole list (DEFERRED, never refused). Its generations
    // kept; nothing reconciled — judged against a list read short, the adds of every account it missed would be refused
    // (R4). (Merging nothing deadlocked a member one generation behind: the acts sealed with the generation it lacked,
    // its list never read whole.) SHORT TOO while this round's writers bag names an account it did not read
    // (`Missing::AccountNamedUnread`: its acts unread, an add naming one is a missing input, never a fact; the round that
    // reads it runs at once — 11-27, k90-kick-closed on fz: the round that first named C took B out on a tree without A's
    // add of C, refused "no act allowing it", and the round run again for C found two heads and made a SECOND key change).
    // No proof, no decision (`decide`).
    // (FIRST, WHERE THE CHECK DID NOT TAKE EVERY OPERATION: the generations past them held for reading — `read_ahead`. New
    // ones: this read was without them, whatever it judges itself, so nothing is decided on it. An acts feed written again
    // with a later generation reads as holding no row at all: a list "whole" with its owner alone, on which a new device
    // made a key change of its own beside everyone's.)
    if (!merged.refused.is_empty() || merged.waiting > 0) && read_ahead(h, &r, &g, ops, list, &m.name) {
        crate::decide::keep_generations::<_, ListCheck>(h, &r.member, Some(r.space), &mut g, None);
        return next_space(h, c, r);
    }
    let proof = match pic.whole() {
        crate::picture::Whole::Whole(p) => p,
        crate::picture::Whole::Short(missing) => {
            crate::decide::keep_generations::<_, ListCheck>(h, &r.member, Some(r.space), &mut g, None);
            followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_SHORT, &format!("{}: {} — what the check takes merged, {} deferred; nothing reconciled this round{}", m.name, crate::picture::said(&missing), merged.refused.len(), if r.reading.card_says.is_empty() { String::new() } else { format!("; cards: {}", r.reading.card_says.join(", ")) }));
            return next_space(h, c, r);
        }
    };
    let (refused, waiting) = (merged.refused.len(), merged.waiting);
    let why: Vec<String> = merged.refused.iter().take(2).map(|w| w.chars().take(80).collect()).collect();
    // 3. THE GENERATIONS: the space's epochs on this node (the mark moved only from a SETTLED picture: nothing waiting).
    let settled = crate::picture::settled_but(proof, &merged, left);
    crate::decide::keep_generations(h, &r.member, Some(r.space), &mut g, settled.map(|s| (list, s)));
    // NOT ON ITS LIST, read whole (`decide::not_listed`): said — the page forgets the space on this word, never on its
    // own read — and nothing else decided here (it adds, enters, reconciles nothing).
    // (…and never of a space a whole picture of this node's LISTED it in: the list drops an account only by an act putting
    // it out — a whole read listing it no longer, with no such act, read an earlier state, never a fact.)
    let me_did = pic.own.first().map(|c| c.0.clone()).unwrap_or_default();
    let on = craftworks_groups::Check::listed(&pic.list, &me_did);
    if on {
        listed_once(h, &r.member, &r.space);
        list_settled(h, &r.member, &r.space);
    }
    let looking = !on && pic.list.owner != me_did && list_again(h, c, &r);
    // A SPACE THIS ACCOUNT KNOWS OF AND DOES NOT LIST (`identity::MANDATE_KNOWN` — a row its list held, taken out: a v465
    // page forgot every space whose owner's key operations it read empty, 12-09 gate-3): JUDGED from this whole picture,
    // its word each round — `listed` (the page puts it back) or `not-listed` (it stays out: a real kick) — nothing else.
    if m.state == identity::MANDATE_KNOWN {
        #[cfg(test)]
        let on = on || KNOWN_ALL_LISTED.with(|f| f.get());
        let on = on || pic.list.owner == me_did;
        if looking && !on {
            return next_space(h, c, r);
        }
        followed(h, &r.member, &r.space, if on { craftworks_rules::steps::LISTED } else { craftworks_rules::steps::NOT_LISTED }, &format!("{}: a space this account knows of, {} its list read whole", m.name, if on { "on" } else { "not on" }));
        return next_space(h, c, r);
    }
    if !was_listed(h, &r.member, &r.space) && crate::decide::not_listed(&pic, proof, acts_name(&r, &me_did)) {
        // (Looked for first: the page forgets the space on this word.)
        if looking {
            return next_space(h, c, r);
        }
        // (A SPACE ITS MANDATE NAMES, read whole without it: evidence an act listing it was not read here — each feed's
        // next step read from its copy, `versioned::next`.)
        crate::versioned::next(h, &r.member, &r.space, &r.reading, &c.tail, "a space its mandate names lists it not", true);
        followed(h, &r.member, &r.space, craftworks_rules::steps::NOT_LISTED, &format!("{}: this account is not on the space's list, read whole ({} listed): not this person's space", m.name, gov.roster.len()));
        return next_space(h, c, r);
    }
    // THE TREE MADE by its creator's node, or ENTERED BY ITSELF (`decide::create`, `decide::enter` — members.js
    // `reconcileNow`'s, G2c phase 2: the node did neither; with the creator's page or the admitter's node away the
    // account stayed out of the tree for good).
    let mut made: Vec<Vec<u8>> = Vec::new();
    let mut entered = false;
    if !g.placed() {
        match crate::decide::create(&mut g, &pic, proof, merged.waiting, &r.space, &seed) {
            Ok(Some(op)) => made.push(op),
            Ok(None) => {}
            Err(why) => followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_WAIT, &format!("{}: the tree not made — {why}", m.name)),
        }
        if made.is_empty() {
            if let Some(rand) = identity::upkeep_random(h) {
                match crate::decide::enter(&mut g, &pic, proof, merged.waiting, rand) {
                    Ok(ops) => {
                        entered = !ops.is_empty();
                        made.extend(ops);
                    }
                    Err(why) => followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_WAIT, &format!("{}: not entered by itself — {why}", m.name)),
                }
            }
        }
        if !made.is_empty() {
            keep_tree(h, &r.member, &r.space, &g);
            crate::decide::keep_generations(h, &r.member, Some(r.space), &mut g, settled.map(|s| (list, s)));
            followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_RECONCILED, &format!("{}: {}", m.name, if entered { "this account, on the list, entered the space's tree by itself" } else { "the tree made by its creator" }));
        }
    }
    identity::upkeep_set_placed(h, &r.member, Some(r.space), g.placed());
    let placed = g.members();
    // (WHOM the tree places, said to a page in `Decided.members` — G2c 3b: the page shows the node's tree.)
    identity::upkeep_set_tree_members(h, &r.member, Some(r.space), &placed);
    // (…and WHOSE: each placed member's account as this whole picture's list names it — `Decided.accounts`, G2c 3e: the
    // page shows whose keys are current from this, never from a card it reads itself.)
    let accounts: Vec<String> = placed.iter().filter_map(|id| list.by_member.get(id).cloned()).collect::<std::collections::BTreeSet<_>>().into_iter().collect();
    identity::upkeep_set_tree_accounts(h, &r.member, Some(r.space), &accounts);
    // (…and THE GENERATION a new files salt is made from — `name_salt`.)
    name_salt(h, &r, &pic, &mut g);
    // THE BRIDGE CROSSED, once (`cross_bridge`, members.js `crossBridge` — G2c 3b).
    let bridged = cross_bridge(h, &r);
    if bridged > 0 {
        followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_RECONCILED, &format!("{}: {bridged} epoch(s) of its history kept from the bridge", m.name));
    }
    // 4. RECONCILE (the picture whole: its proof).
    if !g.placed() {
        // (NOT PLACED on a whole picture of a space its mandate names: evidence a step adding it was not read here.)
        crate::versioned::next(h, &r.member, &r.space, &r.reading, &c.tail, "this account is not placed in a space its mandate names", true);
        followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_NOT_PLACED, &format!("{}: this account is not in the tree yet ({} waiting: {}; {refused} refused: {}; {} card(s) name a member, {} operation row(s){})", m.name, waiting, merged.waits.iter().take(3).map(|w| w.chars().take(90).collect::<String>()).collect::<Vec<_>>().join(" / "), why.join(" / "), members.len(), r.reading.rows("pub-keyops").len(), if r.reading.card_says.is_empty() { String::new() } else { format!("; cards: {}", r.reading.card_says.join(", ")) }));
        let mut io = feeds_again(h, c, &r, false);
        io.extend(next_space(h, c, r));
        return io;
    }
    if merged.waiting > 0 {
        feeds_again(h, c, &r, true);
    } else {
        feeds_settled(h, &r.member, &r.space);
    }
    // THIS NODE's ACCOUNT PUT OUT (`decide::put_out`, the page's too): it writes no key operation — its remover's
    // reconcile takes it out with the one key change. (Its own card read or not: its account is `own`.)
    if crate::decide::put_out(&g, &pic, proof) {
        followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_WAIT, &format!("{}: this account is put out of the space: it writes no key operation (its remover takes it out)", m.name));
        return next_space(h, c, r);
    }
    // THE BINDINGS THIS NODE OWES (#68): each member its tree places by an add it merged — none visible, or one that
    // entered by itself — bound in ITS feed too, once (`groups::bindings_owed`, the page's too).
    let my_id: [u8; 32] = Account::of(&seed).id.0.to_bytes();
    let owed = if no_bindings() { Vec::new() } else { owed_bindings(&pic.bound, ops, &placed, &my_id, &bound_mine(h, &r.member, &r.space), &pic.values) };
    // (The REPLACED members still placed: taken out with the reconcile — K8.7.)
    let retiring: Vec<[u8; 32]> = pic.superseded.iter().map(|(_, id, _)| *id).filter(|id| placed.contains(id)).collect();
    // WHAT THIS ROUND WRITES WHATEVER THE RECONCILE DOES: the tree's root or this account's own entry (its add, its key
    // change — with its member's binding, as an adder writes one), and every operation no feed holds (`lost`).
    let mut extra: Vec<(Vec<u8>, Option<Vec<u8>>)> = Vec::new();
    for op in made.iter().chain(&lost) {
        let key = craftworks_rules::members::keyop_key(op).into_bytes();
        if inline(op) && !extra.iter().any(|(k, _)| *k == key) {
            extra.push((key, Some(hex(op).into_bytes())));
        }
    }
    if entered && !no_bindings() {
        let key = craftworks_rules::members::binding_key(&my_id).into_bytes();
        if let Some((_, v)) = pic.values.iter().find(|(x, _)| *x == my_id).filter(|_| !pic.bound.contains(&my_id)) {
            extra.push((key, Some(v.clone())));
        }
    }
    if !lost.is_empty() {
        followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_RECONCILED, &format!("{}: {} operation(s) no feed held, written again from this node's tree", m.name, lost.len()));
    }
    // …and ITS HISTORY ASKED, an account that entered by itself (FOUNDATION "Members and keys" (f), members.js's ask in
    // the same step): what the members wrote before it entered is sealed with generations it never held.
    let mut asked: Vec<Io> = Vec::new();
    if entered {
        let below = g.generations().into_iter().map(|(n, _)| n).max().map_or(0, |n| n + 1);
        asked = crate::history_round::ask(h, &r.member, &r.space, below, &gov.roster, &m.owner, &r.reading.inbox_keys, now_ms, "it entered by itself");
        // (…its asks NAMED in the entry's own step too — `history_round::named`.)
        #[cfg(test)]
        let named = !crate::history_round::NO_NAMED.with(|f| f.get());
        #[cfg(not(test))]
        let named = true;
        if named {
            crate::history_round::named(h, &r.member, &r.space, &asked);
        }
    }
    // (The names still owed this member's feed — this step's asks, or an earlier entry's not yet held: `feed_owed`.)
    extra.extend(crate::history_round::feed_owed(h, &r.member, &r.space, &r.reading.rows("pub-keyops")));

    // (A page about to write asked: a key change alone is this node's — `decide::due`.)
    let writer = crate::upkeep::take_writer(h, &r.member, &r.space);
    // (The departures this node recorded and has not written yet — a round dropped midway, a write refused: every
    // decided round of the space writes them, after its key operations — `Round::then`.)
    // (…and a removal's departed record as the merged key operations carry it, where what this node wrote differs —
    // `departed_converge`: every node writes it, the same bytes.)
    departed_converge(h, &r, &pic);
    // (…and a record that says where only its key tables stood made WHOLE — `stands`.)
    for row in stands(h, c, &r, &pic, &m.name) {
        extra.push(row);
    }
    // (…and where this account's DROPPED DEVICES stood — `retire_dropped`, moderation.js `retire` before.)
    retire_dropped(h, &r, m);
    r.then = departed_owed(h, &r.member, &r.space);
    // (…and a space's FIRST SALT its page's upload asked for — `first_salt`, G2c 4a — after them.)
    let (salt, ask) = first_salt(h, &r, m, &gov.roster, now_ms, &mut g);
    asked.extend(ask);
    if let Some(salt) = salt {
        r.then.push(salt);
    }
    // (…and THE ACTS this node owes the space's list — `acts`, G2c 4a: its roster public, a member whose level ran out
    // put out — after them; and the space in Discover's list.)
    asked.extend(owe_acts(h, &mut r, m, &gov, &me_did));
    // (`decide::due`: reconcile's own conditions, the page's too — and whose a key change alone is.)
    if retiring.is_empty() && !crate::decide::due(h, &r.member, &r.space, &mut g, &pic, proof, writer) {
        // (PLACED BUT NOT IN NOW, no removal due here — this node put out itself, or the control's remover's turn: the whole list no
        // longer naming a member the tree places IS EVIDENCE a step removing it exists — a STANDING WAIT: each key-
        // operations, acts and catalog feed's next step read from its copy, the round judged again each pass until the
        // tree holds the removal. Live k90 r1 on 5d54195: A's node removed B in its key operations' seq 3; C's node held
        // them at seq 2 (the push lost, its re-read queued and not followed — the 240-subscription cap) and said "3
        // placed; listed 2" every round, asking nothing: nothing it held named seq 3.)
        let out_now = g.out_now(list);
        if !out_now.is_empty() && !no_list_evidence() {
            crate::versioned::next(h, &r.member, &r.space, &r.reading, &c.tail, "placed but not in now: its removal is another node's", true);
            // (…JUDGED AGAIN EVERY WAKE-UP, not on a standing turn (`upkeep::stand`): this wait is BOUNDED — it ends by a
            // removal, any listed node's.)
            crate::upkeep::mark(h, vec![(r.member, r.space)]);
        }
        let waits_said = if merged.waits.is_empty() { String::new() } else { format!(": {}", crate::account_round::root_waits(&merged.waits)) };
        // (Set aside for good: said, held up by nothing.)
        let aside_said = if merged.aside.is_empty() { String::new() } else { format!(", {} set aside for good ({})", merged.aside.len(), merged.aside[0]) };
        let cards_said = if r.reading.card_says.is_empty() { String::new() } else { format!("; cards: {}", r.reading.card_says.join(", ")) };
        // (WHOM it reads by — the list, the members learned with their ids, this read's cards: where a card is lost, said.)
        let short = |d: &str| d.get(12..20).unwrap_or(d).to_string();
        let hex8 = |b: &[u8; 32]| b[..4].iter().map(|x| format!("{x:02x}")).collect::<String>();
        let cards_said = format!(
            "{cards_said}; listed {}; learned {}; read now {}",
            gov.roster.iter().map(|d| short(d)).collect::<Vec<_>>().join(","),
            members.iter().map(|(d, id, _)| format!("{}={}", short(d), hex8(id))).collect::<Vec<_>>().join(","),
            r.reading.beekem.iter().map(|(d, id, _)| format!("{}={}", short(d), hex8(id))).collect::<Vec<_>>().join(","),
        );
        followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_IN_STEP, &format!("{}: the tree places the list ({} placed, {} waiting{waits_said}, {refused} refused{aside_said}){cards_said}{}", m.name, placed.len(), waiting, if owed.is_empty() { String::new() } else { format!("; {} binding(s) written (#68)", owed.len()) }));
        // (In step, but bindings owed, the tree made or entered, or operations no feed holds: written alone — no key
        // change of the reconcile's.)
        let mut rows = extra;
        for row in owed {
            if !rows.iter().any(|(k, _)| *k == row.0) {
                rows.push(row);
            }
        }
        if !rows.is_empty() {
            let written: Vec<[u8; 32]> = rows.iter().filter_map(|(k, _)| craftworks_rules::members::binding_member(std::str::from_utf8(k).ok()?)).collect();
            bound_mine_add(h, &r.member, &r.space, &written);
            asked.extend(write(h, c, r, m, "pub-keyops", rows, false));
            return asked;
        }
        asked.extend(crate::upkeep::then_next(h, c, r));
        return asked;
    }
    // (A delegate has no randomness of its own: a key change draws from upkeep's pool.)
    let Some(rand) = identity::upkeep_random(h) else {
        followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_WAIT, &format!("{}: the tree is not the list — no randomness yet (a page stirs the pool)", m.name));
        return next_space(h, c, r);
    };
    let done = crate::decide::reconcile(&mut g, &pic, proof, rand);
    let mut ops = made.clone();
    ops.extend(lost.iter().filter(|o| !inline(o)).cloned());
    ops.extend(done.ops.iter().cloned());
    let retired = match crate::decide::retire(&mut g, proof, &retiring, blake3::derive_key("craftworks 2026-10-27 node retire", &rand)) {
        Ok(o) => o,
        Err(why) => {
            followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_WAIT, &format!("{}: a replaced member not taken out — {why}", m.name));
            Vec::new()
        }
    };
    ops.extend(retired);
    // AN OPERATION TOO LARGE FOR A ROW is stored as a file — new contracts, which reach the network only from a page
    // (`upkeep::creates`, as a re-key's new pieces): then the change is a page's, and nothing of it is kept here (a
    // generation nobody else could ever read).
    if !crate::upkeep::creates() && ops.iter().any(|op| !inline(op)) {
        followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_WAIT, &format!("{}: the key change has an operation too large for a row: a page stores it (a contract made here stays on this node)", m.name));
        return next_space(h, c, r);
    }
    crate::decide::keep_generations(h, &r.member, Some(r.space), &mut g, settled.map(|s| (list, s)));
    // (A removal made in this round: the salt's generation named from the tree that holds it — `name_salt`.)
    name_salt(h, &r, &pic, &mut g);
    // Each operation in its row; a large one stored as a FILE first, its row naming it (`members::keyop_*`, the page's
    // too).
    let mut rows: Vec<(Vec<u8>, Option<Vec<u8>>)> = extra.into_iter().filter(|(k, _)| !ops.iter().any(|o| craftworks_rules::members::keyop_key(o).as_bytes() == k.as_slice())).collect();
    let mut large: Vec<String> = Vec::new();
    for op in &ops {
        let key = craftworks_rules::members::keyop_key(op);
        if inline(op) {
            rows.push((key.into_bytes(), Some(hex(op).into_bytes())));
        } else {
            h.set_secret(&out_op_key(&key), op);
            large.push(key);
        }
    }
    // BESIDE EACH ADD, ITS MEMBER's BINDING (#68, FOUNDATION "THE BINDING TRAVELS WITH THE ADD"): the card value this
    // node read for it (`b/<member>`), so no fresh merge waits on whose it is after its card stops naming it.
    for did in done.added.iter().filter(|_| !no_bindings()) {
        for (_, id, _) in members.iter().filter(|(d, _, _)| d == did) {
            let key = craftworks_rules::members::binding_key(id).into_bytes();
            if let Some((_, v)) = pic.values.iter().find(|(x, _)| x == id).filter(|_| !pic.bound.contains(id)) {
                rows.push((key, Some(v.clone())));
            }
        }
    }
    // …and every binding it OWES as a merger (`owed`, above): once each.
    for row in owed {
        if !rows.iter().any(|(k, _)| *k == row.0) {
            rows.push(row);
        }
    }
    let written: Vec<[u8; 32]> = rows.iter().filter_map(|(k, _)| craftworks_rules::members::binding_member(std::str::from_utf8(k).ok()?)).collect();
    bound_mine_add(h, &r.member, &r.space, &written);
    let names = |v: &[String]| v.iter().map(|d| d.get(12..20).unwrap_or(d).to_string()).collect::<Vec<_>>().join(", ");
    followed(
        h,
        &r.member,
        &r.space,
        craftworks_rules::steps::KEYS_RECONCILED,
        &format!("{}: {} added ({}), {} removed ({}), one key change{}{}", m.name, done.added.len(), names(&done.added), done.removed.len(), names(&done.removed), if large.is_empty() { String::new() } else { format!(" — {} stored as files", large.len()) }, if done.not.is_empty() { format!(" — {}", done.not.join("; ")) } else { String::new() }),
    );
    // THE DEPARTED's FEEDS AS THEY STAND (moderation.js `departed`, P43/P44 — G2c phase 2: only a page recorded them),
    // by the node that takes the account out, beside its removal: what it writes after counts for no reader
    // (`departed`, `pub-departed`: each read, then written, after the key operations — `Round::then`).
    #[cfg(test)]
    let recorded = !NO_DEPARTED.with(|x| x.get());
    #[cfg(not(test))]
    let recorded = true;
    let mut rows_beside: Vec<(Vec<u8>, Option<Vec<u8>>)> = Vec::new();
    if recorded && !done.removed.is_empty() {
        // (THE ACT's TIME, the same on every node — every listed node records it at once: one record's bytes.)
        let now = identity::upkeep_now_ms(h);
        let rows = departed_rows(&r, &done.removed, &|d| pic.removed_at.get(d).copied().filter(|at| *at >= crate::picture::ACT_EPOCH_MS).unwrap_or(now));
        if !rows.is_empty() {
            followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_RECONCILED, &format!("{}: where {} departed device(s)' feeds stand recorded", m.name, rows.len()));
            let mut owed = departed_owed(h, &r.member, &r.space);
            for t in ["departed", "pub-departed"] {
                match owed.iter_mut().find(|(x, _)| x == t) {
                    Some((_, have)) => have.extend(rows.iter().filter(|(k, _)| !have.iter().any(|(x, _)| x == k)).cloned().collect::<Vec<_>>()),
                    None => owed.push((t.to_string(), rows.clone())),
                }
            }
            set_departed_owed(h, &r.member, &r.space, &owed);
            departed_wrote(h, &r.member, &r.space, &rows);
            // (WHERE THE REST OF THEIR FEEDS STAND: read by this space's round again, at once — `stands`.)
            let short: Vec<[u8; 32]> = rows.iter().filter_map(|(k, _)| std::str::from_utf8(k).ok().and_then(unhex32)).collect();
            ask_stands(h, &r.member, &r.space, short);
            // …AND THE RECORD TRAVELS WITH THE REMOVAL (I-g, `members::departed_key`): each device's row beside the
            // removal, in this same key-operations step — the bytes owed (a round dropped and run again keeps the first),
            // so every node converges on one record from the merged key operations (`departed_converge`).
            if let Some((_, owed_rows)) = owed.iter().find(|(t, _)| t == "departed") {
                for (k, _) in &rows {
                    let Some(dev) = std::str::from_utf8(k).ok().and_then(unhex32) else { continue };
                    if let Some((_, v)) = owed_rows.iter().find(|(x, _)| x == k) {
                        rows_beside.push((craftworks_rules::members::departed_key(&dev).into_bytes(), v.clone()));
                    }
                }
            }
            // (…the first salt asked, kept after them.)
            // (…and the acts owed, after it — `owe_acts`.)
            let after: Vec<_> = r.then.iter().filter(|(t, _)| t == "files" || t == "pub-acts").cloned().collect();
            r.then = owed;
            r.then.extend(after);
        }
    }
    for row in rows_beside {
        if !rows.iter().any(|(k, _)| *k == row.0) {
            rows.push(row);
        }
    }
    if !large.is_empty() {
        asked.extend(write_file(h, c, r, m, large, rows));
        return asked;
    }
    asked.extend(write(h, c, r, m, "pub-keyops", rows, false));
    asked
}

/// THE BRIDGE CROSSED (members.js `crossBridge`, moved here — G2c 3b): the space's `keys-history` (sealed with a
/// generation of its tree) carries the MLS epochs a space had before its tree (`e<epoch>`, written before K8.6 — nothing
/// writes one since) and the generations of a tree the space no longer has (`a<n>~<tag>`, 2^24 and up): each one HELD
/// by the identity for reading (`hold_epoch`), the storage then reads the space's history with it. Once per space and
/// member, from a read of the table WHOLE (every feed opened or not there): `CROSSED` set, the table no longer read.
/// (An `a<e>~` below 2^24 — another branch's key of a forked MLS epoch, a second secret for one epoch number — is no
/// epoch the identity can hold beside the epoch's own: the page's storage reads it, `storage.alternatesOf`.)
const CROSSED: &[u8] = b"identity_keys/bridge-crossed/";
pub(crate) fn crossed<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> bool {
    h.get_secret(&[CROSSED, &member[..], &space[..]].concat()).is_some_and(|b| b == [1])
}
/// (Tests: the space's bridge not crossed yet — its `keys-history` read again, a LOW feed.)
#[cfg(test)]
pub(crate) fn uncross_for_tests<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32]) {
    h.set_secret(&[CROSSED, &member[..], &space[..]].concat(), &[]);
}
const BELOW_TREE: u64 = 1 << 24;
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (G2c 3b): the node crosses no bridge — only a page did (members.js `crossBridge`).
    pub(crate) static NO_CROSS: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (G2c 3b): no operation no feed holds written again — only a page did (members.js `syncNow`).
    pub(crate) static NO_REPUBLISH: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (G2c 3b): no binding written beside an add or owed — only a page did (members.js `bind`).
    pub(crate) static NO_BINDINGS: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
fn no_cross() -> bool {
    #[cfg(test)]
    return NO_CROSS.with(|x| x.get());
    #[cfg(not(test))]
    false
}
fn no_republish() -> bool {
    #[cfg(test)]
    return NO_REPUBLISH.with(|x| x.get());
    #[cfg(not(test))]
    false
}
fn no_bindings() -> bool {
    #[cfg(test)]
    return NO_BINDINGS.with(|x| x.get());
    #[cfg(not(test))]
    false
}
/// The epochs the bridge's rows carry that this node held now (how many).
fn cross_bridge<H: Host>(h: &mut H, r: &Round) -> usize {
    if no_cross() || crossed(h, &r.member, &r.space) || !r.reading.asks("keys-history") || !r.reading.table_whole("keys-history") {
        return 0;
    }
    let mut n = 0;
    for (k, row) in r.reading.rows("keys-history") {
        let Ok(k) = std::str::from_utf8(&k) else { continue };
        let epoch = match k.as_bytes().first() {
            Some(b'e') => k[1..].parse::<u64>().ok(),
            Some(b'a') => k[1..].split('~').next().and_then(|e| e.parse::<u64>().ok()).filter(|e| *e >= BELOW_TREE),
            _ => None,
        };
        let (Some(e), Some(secret)) = (epoch, std::str::from_utf8(&row.value).ok().and_then(unhex32)) else { continue };
        if identity::epoch_secret(h, &r.member, r.space, e).is_none() && identity::hold_epoch(h, &r.member, Some(r.space), e, &secret) {
            n += 1;
        }
    }
    h.set_secret(&[CROSSED, &r.member[..], &r.space[..]].concat(), &[1]);
    n
}

/// THE DEPARTURES RECORDED AND NOT WRITTEN YET (`member ‖ space` → `[(table, rows)]`): kept until each table's write is
/// taken (`departed_written`) — a round that recorded them and was dropped before writing (a read of `pub-departed`
/// never answered, G2c phase 2 sim kick seed 3) leaves them to the next.
const DEPARTED_OWED: &[u8] = b"identity_keys/departed-owed/";
type Owed = Vec<(String, Vec<(Vec<u8>, Option<Vec<u8>>)>)>;
pub(crate) fn departed_owed<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> Owed {
    h.get_secret(&[DEPARTED_OWED, &member[..], &space[..]].concat()).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
fn set_departed_owed<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], owed: &Owed) {
    h.set_secret(&[DEPARTED_OWED, &member[..], &space[..]].concat(), &if owed.is_empty() { Vec::new() } else { bincode::serialize(owed).expect("rows encode") });
}
/// A departed table's write TAKEN: its rows owed no more.
pub(super) fn departed_written<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], table: &str) {
    let mut owed = departed_owed(h, member, space);
    let n = owed.len();
    owed.retain(|(t, _)| t != table);
    if owed.len() != n {
        set_departed_owed(h, member, space, &owed);
    }
}

/// THE REMOVAL CHAIN A SPACE's FILES SALTS ARE MADE BY (`Group::removal_chain`, 12-20 — `rekey::canonical`): the removals
/// its tree counts (none of a member its account replaced) and the generation of each one's salt, as this node's last
/// WHOLE picture named it. None: not named yet. EVERY node names it — no one writer (before, the latest removal's
/// remover's node alone, its successor taking the salt over by the evidence 15 minutes on).
const SALT_CHAIN: &[u8] = b"identity_keys/salt-chain/";
pub(crate) fn salt_chain<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> Option<(usize, Vec<u64>)> {
    h.get_secret(&[SALT_CHAIN, &member[..], &space[..]].concat()).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok())
}
/// (Named anew: the files round begun for that space — a re-key it held for the salt goes on, `rekey_round::clean_now`.)
pub(crate) fn set_salt_chain<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], chain: &(usize, Vec<u64>)) {
    if salt_chain(h, member, space).as_ref() != Some(chain) {
        h.set_secret(&[SALT_CHAIN, &member[..], &space[..]].concat(), &bincode::serialize(chain).expect("a chain encodes"));
        if chain.0 > 0 {
            crate::rekey_round::clean_now(h, member, space, true);
        }
    }
}
fn name_salt<H: Host>(h: &mut H, r: &Round, pic: &crate::picture::SpacePicture, g: &mut craftworks_groups::Group) {
    // (THE CONTROL `picture::REMOVER_ONLY`: the latest removal's salt its remover's node's alone.)
    #[cfg(test)]
    if crate::picture::REMOVER_ONLY.with(|f| f.get()) {
        let me = pic.own.first().map(|c| c.0.clone()).unwrap_or_default();
        let latest = pic.outs.keys().max_by_key(|d| (pic.removed_at.get(*d).copied().unwrap_or(0), (*d).clone()));
        if latest.is_some_and(|d| pic.remover_of(d).as_deref() != Some(me.as_str())) {
            return;
        }
    }
    let replaced: Vec<[u8; 32]> = pic.superseded.iter().map(|(_, id, _)| *id).collect();
    let chain = g.removal_chain(&|id| !replaced.contains(id));
    set_salt_chain(h, &r.member, &r.space, &chain);
}

/// A REMOVAL's DEPARTED RECORD, ONE RECORD FROM EVERY NODE (12-20, FOUNDATION "NO SINGLE HOLDING POINT"): every listed
/// node removes a put-out member at once and records where its devices' feeds stood — the act's time, the heads its read
/// found — beside its removal (`members::departed_key`, the same key-operations step) and in `departed`/`pub-departed`.
/// Two nodes that read the feeds at different heads record two values; THE RECORD is the merged key operations' `d/`
/// row (one per device — `feed::merge`, the same on every node that reads the same feeds): each node owes it to both
/// tables while what it wrote there differs (`DEPARTED_WROTE`), so every node's tables converge on one record — and a
/// node that never removed (it read the removal first) writes it too. Before, the remover's node alone wrote it, its
/// successor taking it over 15 minutes on by the evidence the remover was away.
const DEPARTED_WROTE: &[u8] = b"identity_keys/departed-wrote/";
type DepartedWrote = Vec<(Vec<u8>, Vec<u8>)>;
fn wrote_of<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> DepartedWrote {
    h.get_secret(&take_key(DEPARTED_WROTE, member, space)).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
/// What this node owes `departed`/`pub-departed` for these devices — kept as what it wrote there.
fn departed_wrote<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], rows: &[(Vec<u8>, Option<Vec<u8>>)]) {
    let mut w = wrote_of(h, member, space);
    let was = w.clone();
    for (k, v) in rows {
        let Some(v) = v else { continue };
        w.retain(|(x, _)| x != k);
        w.push((k.clone(), v.clone()));
    }
    if w != was {
        h.set_secret(&take_key(DEPARTED_WROTE, member, space), &bincode::serialize(&w).expect("rows encode"));
    }
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (the remover's record alone): no node writes the merged record — a put-out member's devices
    /// recorded only by the nodes that removed it, each its own reading.
    pub(crate) static NO_DEPARTED_CONVERGE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
fn departed_converge<H: Host>(h: &mut H, r: &Round, pic: &crate::picture::SpacePicture) {
    #[cfg(test)]
    if NO_DEPARTED_CONVERGE.with(|f| f.get()) || crate::picture::REMOVER_ONLY.with(|f| f.get()) {
        return;
    }
    let wrote = wrote_of(h, &r.member, &r.space);
    // (…and while the merged `departed` SAYS ANOTHER: a remover's short record, not here yet when this node wrote the
    // whole one, stood beside it for good, its writer away — 12-25, sim kick-remover-leaves seed 45. Written again
    // over it, the one version named. `pub-departed` is not read each round, so there it can still stand: seed 16.)
    let reads = r.reading.rows("departed");
    let mut due: Vec<(Vec<u8>, Option<Vec<u8>>)> = Vec::new();
    for (dev, said) in r.reading.stood("pub-keyops", &|k| craftworks_rules::members::departed_device(k)) {
        let Some(did) = serde_json::from_slice::<serde_json::Value>(&said).ok().and_then(|v| v["did"].as_str().map(str::to_string)) else { continue };
        if !pic.outs.contains_key(&did) {
            continue;
        }
        let key = hex(&dev).into_bytes();
        if !wrote.iter().any(|(x, v)| *x == key && *v == said) || reads.get(&key).is_some_and(|x| x.value != said) {
            due.push((key, Some(said)));
        }
    }
    if due.is_empty() {
        return;
    }
    owe_departed(h, r, &due);
    followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_RECONCILED, &format!("where {} departed device(s)' feeds stood: the record the merged key operations carry, written here", due.len()));
}
/// These devices' records owed to `departed` and `pub-departed`, over what was owed for them.
fn owe_departed<H: Host>(h: &mut H, r: &Round, due: &[(Vec<u8>, Option<Vec<u8>>)]) {
    let mut owed = departed_owed(h, &r.member, &r.space);
    for t in ["departed", "pub-departed"] {
        match owed.iter_mut().find(|(x, _)| x == t) {
            Some((_, have)) => {
                for (k, v) in due {
                    have.retain(|(x, _)| x != k);
                    have.push((k.clone(), v.clone()));
                }
            }
            None => owed.push((t.to_string(), due.to_vec())),
        }
    }
    set_departed_owed(h, &r.member, &r.space, &owed);
    departed_wrote(h, &r.member, &r.space, due);
}

/// WHAT A PUT-OUT PERSON WROTE STAYS (12-25, FOUNDATION "A DEPARTURE's RECORD IS WHOLE"): the removal's round reads only
/// the tables a key decision needs, so its record said where those stood and no other — and a feed the record does not
/// name counts for no reader: their messages, posts and files gone from every page (live v472; the page's `headsOf` read
/// every feed the catalog lists, until 11-29). THE RECORD MADE WHOLE: the removal waits on nothing; the space's round run
/// again at once reads EVERY feed each such device lists for where it stands (`Reading::stand_of`: one state each, no
/// block) and writes the record again beside the removals (`d/<device>`), its catalog's own seq in it — what says it is
/// whole: once so, never added to, so a feed made later counts for nobody. What it said already is never raised.
/// A record written before this is made whole alike, as its feeds stand now.
const STANDS: &[u8] = b"identity_keys/stands/";
/// How many readings a listed feed that is not there holds the record up for.
const STAND_TRIES: u32 = 6;
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (4b0e8411): this account's own record made whole here too.
    pub(crate) static OWN_STANDS: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (d4406eef's record): where the key tables stood, and no other.
    pub(crate) static NO_STANDS: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
fn stands_kept<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> Vec<([u8; 32], u32)> {
    h.get_secret(&take_key(STANDS, member, space)).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
fn set_stands<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], v: &[([u8; 32], u32)]) {
    if stands_kept(h, member, space) != v {
        h.set_secret(&take_key(STANDS, member, space), &if v.is_empty() { Vec::new() } else { bincode::serialize(v).expect("ids encode") });
    }
}
/// The devices the space's next reading reads so (tried in vain a while: rarely, each doubling).
pub(crate) fn stands_due<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> Vec<[u8; 32]> {
    stands_kept(h, member, space).into_iter().filter(|(_, n)| *n <= STAND_TRIES || n.is_power_of_two()).map(|(d, _)| d).collect()
}
fn ask_stands<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], devices: Vec<[u8; 32]>) {
    #[cfg(test)]
    if NO_STANDS.with(|f| f.get()) {
        return;
    }
    let mut kept = stands_kept(h, member, space);
    let n = kept.len();
    kept.extend(devices.into_iter().filter(|d| !kept.iter().any(|(x, _)| x == d)).map(|d| (d, 0)).collect::<Vec<_>>());
    if kept.len() > n {
        set_stands(h, member, space, &kept);
        crate::upkeep::again(h, member, space);
    }
}
/// Whether a record names no feed but those a key round reads (a page's, before 11-29, named every one; a whole one
/// names its catalog).
fn record_short(v: &serde_json::Value, space: &[u8; 32]) -> bool {
    let key: Vec<String> = ["acts", "pub-acts", "pub-keyops", "keys-history", "files", "departed"].iter().map(|t| crate::table::table_name(space, t)).collect();
    v["heads"].as_object().is_none_or(|h| h.keys().all(|t| key.contains(t)))
}
/// The records this round makes whole (`d/` rows for its key operations); those still short asked for the next reading.
fn stands<H: Host>(h: &mut H, c: &Held, r: &Round, pic: &crate::picture::SpacePicture, name: &str) -> Vec<(Vec<u8>, Option<Vec<u8>>)> {
    let mut short: std::collections::BTreeMap<[u8; 32], serde_json::Value> = Default::default();
    // (NEVER THIS ACCOUNT's OWN, removed and let in again: its word of itself is not read, `Reading::stood` — the record
    // would be as short in the next reading, and made whole again without end.)
    let me: Vec<&str> = pic.own.iter().map(|c| c.0.as_str()).collect();
    #[cfg(test)]
    let own = OWN_STANDS.with(|f| f.get());
    #[cfg(not(test))]
    let own = false;
    // (THE RECORD is the merged key operations'; `departed` alone where a removal is from before it travelled with it.)
    for (dev, said) in r.reading.stood("departed", &|k| unhex32(k)).into_iter().chain(r.reading.stood("pub-keyops", &|k| craftworks_rules::members::departed_device(k))) {
        let Ok(v) = serde_json::from_slice::<serde_json::Value>(&said) else { continue };
        if v["did"].as_str().is_some_and(|d| pic.outs.contains_key(d) && (own || !me.contains(&d))) && record_short(&v, &r.space) {
            short.insert(dev, v);
        } else {
            short.remove(&dev);
        }
    }
    let kept = stands_kept(h, &r.member, &r.space);
    let mut still = Vec::new();
    let mut rows = Vec::new();
    let mut fresh = Vec::new();
    for (dev, mut v) in short {
        let Some(n) = kept.iter().find(|(d, _)| *d == dev).map(|(_, n)| *n) else {
            fresh.push(dev);
            continue;
        };
        if !r.reading.stands.contains(&dev) {
            still.push((dev, n + 1));
            continue;
        }
        match r.reading.stand_of(&c.codes(), &dev) {
            Some((mut heads, gone)) if gone == 0 || n >= STAND_TRIES => {
                for (t, s) in v["heads"].as_object().into_iter().flatten().filter_map(|(t, s)| Some((t.clone(), s.as_u64()?))) {
                    heads.insert(t, s);
                }
                v["heads"] = serde_json::json!(heads);
                rows.push((dev, v.to_string().into_bytes()));
            }
            _ => {
                still.push((dev, n + 1));
                crate::upkeep::mark(h, vec![(r.member, r.space)]);
            }
        }
    }
    set_stands(h, &r.member, &r.space, &still);
    ask_stands(h, &r.member, &r.space, fresh);
    if rows.is_empty() {
        return Vec::new();
    }
    owe_departed(h, r, &rows.iter().map(|(d, v)| (hex(d).into_bytes(), Some(v.clone()))).collect::<Vec<_>>());
    followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_RECONCILED, &format!("{name}: where every feed of {} departed device(s) stood recorded", rows.len()));
    rows.into_iter().map(|(d, v)| (craftworks_rules::members::departed_key(&d).into_bytes(), Some(v))).collect()
}
/// A SPACE's FIRST SALT ASKED (`Decide { why: DECIDE_SALT }` — its page about to upload, the space's `files` holding no
/// salt): its round reads `files` (`upkeep::begin`) until one reads a salt there.
const SALT_ASKED: &[u8] = b"identity_keys/salt-asked/";
pub(crate) fn salt_asked<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> bool {
    h.get_secret(&take_key(SALT_ASKED, member, space)).is_some_and(|b| b == [1])
}
pub(crate) fn set_salt_asked<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], on: bool) {
    if salt_asked(h, member, space) != on {
        h.set_secret(&take_key(SALT_ASKED, member, space), if on { &[1] } else { &[] });
    }
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (46f22aa's rule — the first salt was a page's): the node never writes a space's first salt.
    pub(crate) static NO_FIRST_SALT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (the page's draw, moved to each node): every node draws its own first salt.
    pub(crate) static RANDOM_FIRST_SALT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (39562ea's rule): the first salt from the tree's own generations only — a member who joined
    /// after the first key change neither holds it nor asks its history for it.
    pub(crate) static NO_FIRST_SALT_HISTORY: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// A SPACE's FIRST SALT, ITS NODE's (G2c 4a — files.js `salt()` drew it at random on a page's first upload: two pages at
/// once, two salts numbered 0; a page that read the table short, a second): asked by a page (`salt_asked`), from a read
/// of `files` WHOLE (`Reading::table_read_whole`) holding no salt, the rows `rules::rekey::first_salt_rows` of the salt
/// made from the tree's FIRST KEY CHANGE (`Group::first_generation_number`) — every node that writes it writes the same
/// bytes, so no writer is chosen. A salt read there: asked no more. THAT GENERATION's SECRET from the tree, or from the
/// history this member holds by epoch (`identity::epoch_secret`); neither — a member who joined after it, the only one
/// asked (sim first-salt seeds 71/131: a joiner's page alone asked, its node never reached the first key change and no
/// member's node that does was asked) — ITS HISTORY ASKED down to that generation (`history_round::ask`: its own
/// account, the owner, the list, each answering every epoch it holds — no one holder, re-asked at `REASK_AT`); the
/// answer kept runs this round again (`upkeep::keys_came`) and the salt is written from it. `(rows, asks)`.
#[allow(clippy::type_complexity)]
fn first_salt<H: Host>(h: &mut H, r: &Round, m: &Mandate, roster: &std::collections::BTreeSet<String>, now_ms: u64, g: &mut craftworks_groups::Group) -> (Option<(String, Vec<(Vec<u8>, Option<Vec<u8>>)>)>, Vec<Io>) {
    let name = &m.name;
    if !salt_asked(h, &r.member, &r.space) || !r.reading.asks("files") {
        return (None, Vec::new());
    }
    if crate::rekey::salt(&r.reading.rows("files")).is_some() {
        set_salt_asked(h, &r.member, &r.space, false);
        // (Rows may have waited for it — a file attached there: the space's files round begun.)
        crate::rekey_round::clean_now(h, &r.member, &r.space, true);
        return (None, Vec::new());
    }
    #[cfg(test)]
    if NO_FIRST_SALT.with(|f| f.get()) {
        return (None, Vec::new());
    }
    if !r.reading.table_read_whole("files") {
        crate::upkeep::followed_now(h, &r.member, &r.space, craftworks_rules::steps::KEYS_WAIT, &format!("{name}: its first salt waits — its files not read whole ({:?})", r.reading.feeds_unread));
        return (None, Vec::new());
    }
    let Some(n) = g.first_generation_number() else {
        crate::upkeep::followed_now(h, &r.member, &r.space, craftworks_rules::steps::KEYS_WAIT, &format!("{name}: its first salt waits — no key change in its tree yet"));
        return (None, Vec::new());
    };
    #[cfg(test)]
    let from_history = !NO_FIRST_SALT_HISTORY.with(|f| f.get());
    #[cfg(not(test))]
    let from_history = true;
    let held = g.generations().into_iter().find(|(x, _)| *x == n).map(|(_, s)| s).or_else(|| if from_history { identity::epoch_secret(h, &r.member, r.space, n) } else { None });
    let Some(secret) = held else {
        crate::upkeep::followed_now(h, &r.member, &r.space, craftworks_rules::steps::KEYS_WAIT, &format!("{name}: its first salt waits — the tree's first key change ({n}) not held here: its history asked"));
        let asks = if from_history { crate::history_round::ask(h, &r.member, &r.space, n + 1, roster, &m.owner, &r.reading.inbox_keys, now_ms, "its first salt's generation") } else { Vec::new() };
        return (None, asks);
    };
    #[cfg(test)]
    let secret = if RANDOM_FIRST_SALT.with(|f| f.get()) { blake3::derive_key("sim: a node's own first salt", &r.member) } else { secret };
    let rows = craftworks_rules::rekey::first_salt_rows(&craftworks_rules::rekey::first_salt(&secret));
    followed(h, &r.member, &r.space, craftworks_rules::steps::FILES_NEW_SALT, &format!("{name}: its first salt written (an upload asked)"));
    (Some(("files".to_string(), rows.into_iter().map(|(k, v)| (k.into_bytes(), Some(v.into_bytes()))).collect())), Vec::new())
}
/// A DEVICE DROPPED FROM THIS NODE's ACCOUNT IS RECORDED DEPARTED IN EACH SPACE IT WROTE (owner 10-16; G2c 4a —
/// moderation.js `retire`, a page's 6-hourly job and `membership.remove`'s, before): its feeds as they stand
/// (`Reading::retired_heads` — its catalog and every feed it lists, read by this round), so what it wrote stays its
/// account's, up to there, never after (a stolen device writes nothing that counts). The row is the page's one shape
/// (`<device hex>` → `{ did, heads, at }`, `departed_rows`'), owed to `departed` and `pub-departed` and written after the
/// round's key operations (`Round::then`) — once: a device a departed row caps is read as such, never as retiring.
/// A device with no feed: nothing to cap (the page's too).
fn retire_dropped<H: Host>(h: &mut H, r: &Round, m: &Mandate) {
    retire_dropped_in(h, &r.reading, &r.member, &r.space, &m.name);
}
pub(crate) fn retire_dropped_in<H: Host>(h: &mut H, reading: &crate::table::Reading, member: &[u8; 32], space: &[u8; 32], name: &str) {
    #[cfg(test)]
    if NO_RETIRE.with(|f| f.get()) {
        return;
    }
    let Some(did) = reading.retire_of.clone() else { return };
    let Some(heads) = reading.retired_heads() else { return };
    let at = identity::upkeep_now_ms(h);
    let tables = ["departed", "pub-departed"];
    // (Recorded by another writer than the device itself.)
    let have: Vec<Vec<(Vec<u8>, craftworks_feed::Row)>> = tables.iter().map(|t| reading.rows_each(t)).collect();
    let mut owed = departed_owed(h, member, space);
    let mut n = 0;
    for (node, hd) in heads {
        if hd.is_empty() {
            continue;
        }
        let key = hex(&node).into_bytes();
        let row = serde_json::json!({ "did": did, "heads": hd, "at": at }).to_string().into_bytes();
        let mut any = false;
        for (t, rows) in tables.iter().zip(&have) {
            if rows.iter().any(|(k, row)| *k == key && row.id.0 != node) {
                continue;
            }
            match owed.iter_mut().find(|(x, _)| x == t) {
                Some((_, have)) if have.iter().any(|(k, _)| *k == key) => {}
                Some((_, have)) => {
                    have.push((key.clone(), Some(row.clone())));
                    any = true;
                }
                None => {
                    owed.push((t.to_string(), vec![(key.clone(), Some(row.clone()))]));
                    any = true;
                }
            }
        }
        n += usize::from(any);
    }
    if n > 0 {
        set_departed_owed(h, member, space, &owed);
        followed(h, member, space, craftworks_rules::steps::KEYS_RECONCILED, &format!("{name}: {n} device(s) dropped from this account recorded as departed"));
    }
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (G2c 4a): no departed record of a dropped device written by its node — moderation.js `retire`
    /// its only writer, as before.
    pub(crate) static NO_RETIRE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// THE DEPARTED ROWS (moderation.js `departed`, the page's one shape — `table`'s reader caps by it): for each device of
/// each account taken out, `<device hex>` → `{ did, heads: { table: its last row's seq }, at }`, from the feeds this
/// round read of it. (A device none of whose feeds this read holds: nothing to cap.)
fn departed_rows(r: &Round, removed: &[String], at_of: &dyn Fn(&str) -> u64) -> Vec<(Vec<u8>, Option<Vec<u8>>)> {
    let mut out: Vec<(Vec<u8>, Option<Vec<u8>>)> = Vec::new();
    for did in removed {
        for (node, d) in &r.reading.writer_dids {
            if d != did || out.iter().any(|(k, _)| *k == hex(node).into_bytes()) {
                continue;
            }
            let heads = r.reading.heads_of(node);
            if heads.is_empty() {
                continue;
            }
            out.push((hex(node).into_bytes(), Some(serde_json::json!({ "did": did, "heads": heads, "at": at_of(did) }).to_string().into_bytes())));
        }
    }
    out
}

/// Whether an operation goes in its row (`members::keyop_inline`, the page's too) — a test may send every one to a
/// file (a large operation needs a large group).
fn inline(op: &[u8]) -> bool {
    #[cfg(test)]
    if ALL_AS_FILES.with(|f| f.get()) {
        return false;
    }
    craftworks_rules::members::keyop_inline(op)
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (`sim_tests`): no departure recorded by the node, as before G2c phase 2.
    pub(crate) static NO_DEPARTED: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    pub(crate) static ALL_AS_FILES: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// A key operation read from its file, kept here by its key (its bytes never change: content-addressed).
pub(crate) fn file_op_key(key: &str) -> Vec<u8> {
    [b"identity_upkeep/keyop-file/".as_slice(), key.as_bytes()].concat()
}
/// A large operation this round made, held until its file is stored.
fn out_op_key(key: &str) -> Vec<u8> {
    [b"identity_upkeep/keyop-out/".as_slice(), key.as_bytes()].concat()
}
/// A part of the file being read.
fn part_key(g: u64) -> Vec<u8> {
    [b"identity_upkeep/keyop-read/part/".as_slice(), &g.to_be_bytes()].concat()
}
/// Where `file_io` keeps a key operation's read and write between calls.
const READ_SLOT: &[u8] = b"keyop-read/";
/// The largest key operation read from a file.
const KEYOP_FILE_MAX: u64 = 16 << 20;
const WRITE_SLOT: &[u8] = b"keyop-write/";

/// The first of `files` READ (`file_io::FileRead`, from the reference its row names).
fn read_file<H: Host>(h: &mut H, c: &Held, mut r: Round, m: &Mandate, mut files: Vec<(String, String)>) -> Vec<Io> {
    while !files.is_empty() {
        let (key, f) = files.remove(0);
        let refd: serde_json::Value = serde_json::from_str(&f).unwrap_or_default();
        let (Some(fk), Some(root)) = (refd["key"].as_str().and_then(unhex32), refd["root"].as_str().and_then(unhex32)) else {
            r.files_unread.push(key);
            continue;
        };
        let (read, io) = FileRead::start(READ_SLOT, &c.piece, fk, root);
        r.step = Step::KeyFileRead { key, read, parts: 0, rest: files };
        keep(h, Some(&r));
        return io;
    }
    // Every file read (or not this round): the operations merged.
    let now = identity::upkeep_now_ms(h);
    reconcile(h, c, r, m, now)
}

/// An answer to the file read: its parts kept; whole, checked against its key (`members::keyop_file_ok`, the
/// page's too) and kept by it; then the next file.
pub(super) fn file_got<H: Host>(h: &mut H, c: &Held, mut r: Round, m: &Mandate, id: [u8; 32], state: Option<Vec<u8>>, now_ms: u64) -> Vec<Io> {
    let Step::KeyFileRead { key, mut read, mut parts, rest } = r.step.clone() else { return Vec::new() };
    if !read.wants(&id) {
        return Vec::new();
    }
    let failed = |h: &mut H, mut r: Round, why: String| {
        followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_OPS_UNREAD, &format!("{}: a key operation's file did not read — {why}", m.name));
        r.files_unread.push(key.clone());
        read_file(h, c, r, m, rest.clone())
    };
    let io = match read.got(h, &c.piece, id, state) {
        Err(why) => return failed(h, r, why),
        Ok(Read::Io(io)) => io,
        Ok(Read::Part(g, plain)) => {
            h.set_secret(&part_key(g), &plain);
            parts = g + 1;
            match read.next(h, &c.piece) {
                Err(why) => return failed(h, r, why),
                Ok(io) => io,
            }
        }
    };
    // (No key operation is this large: a row that names such a file names none, and it is read no further.)
    if read.size() > KEYOP_FILE_MAX {
        return failed(h, r, "larger than any key operation".into());
    }
    if read.done() {
        let op: Vec<u8> = (0..parts).flat_map(|g| h.get_secret(&part_key(g)).unwrap_or_default()).collect();
        for g in 0..parts {
            h.set_secret(&part_key(g), &[]);
        }
        if !craftworks_rules::members::keyop_file_ok(&key, &op) {
            return failed(h, r, "its bytes are not the operation its row names".into());
        }
        h.set_secret(&file_op_key(&key), &op);
        let _ = now_ms;
        return read_file(h, c, r, m, rest);
    }
    r.step = Step::KeyFileRead { key, read, parts, rest };
    keep(h, Some(&r));
    io
}

/// The first of the `large` operations STORED as a public file of the space (`file_io::FileWrite`, as a page's put:
/// keyed by its content alone).
fn write_file<H: Host>(h: &mut H, c: &Held, mut r: Round, m: &Mandate, mut large: Vec<String>, rows: Vec<(Vec<u8>, Option<Vec<u8>>)>) -> Vec<Io> {
    let Some(key) = (!large.is_empty()).then(|| large.remove(0)) else {
        return write(h, c, r, m, "pub-keyops", rows, false);
    };
    let op = h.get_secret(&out_op_key(&key)).unwrap_or_default();
    let fk = craftworks_files::content_key(blake3::hash(&op).as_bytes(), None);
    let mut w = FileWrite::new(WRITE_SLOT, fk, [0; 32], op.len() as u64);
    let io = w.part(h, &c.piece, 0, part_of(&op, 0), usize::MAX);
    r.step = Step::KeyFileWrite { key, write: w, left: large, rows };
    keep(h, Some(&r));
    io
}
/// Part `g` of a file's bytes (its plan's).
fn part_of(b: &[u8], g: u64) -> &[u8] {
    let plan = craftworks_files::Plan::of(b.len() as u64);
    let per = plan.chunk * craftworks_files::GEN;
    let from = (g as usize * per).min(b.len());
    &b[from..(from + per).min(b.len())]
}

/// An answer to the file write: the next part, the index; stored, its row (`{ file: <reference> }`) and its listing
/// (`rules::rekey::file_ref` / `key_row_write`, the page's too) — then the next file.
pub(super) fn file_put<H: Host>(h: &mut H, c: &Held, mut r: Round, m: &Mandate, id: [u8; 32], ok: bool, now_ms: u64) -> Vec<Io> {
    let Step::KeyFileWrite { key, write: mut w, left, mut rows } = r.step.clone() else { return Vec::new() };
    if !w.wants(&id) {
        return Vec::new();
    }
    let op = h.get_secret(&out_op_key(&key)).unwrap_or_default();
    let step = match w.put(h, &c.piece, id, ok, usize::MAX) {
        Ok(s) => s,
        Err(why) => {
            followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_WRITE, &format!("{}: a key operation's file was not stored — {why}", m.name));
            return next_space(h, c, r);
        }
    };
    let io = match step {
        Wrote::Io(io) => io,
        Wrote::Part(g) if (g + 1) < craftworks_files::Plan::of(w.size()).gens => w.part(h, &c.piece, g + 1, part_of(&op, g + 1), usize::MAX),
        Wrote::Part(_) => match w.index(&c.piece) {
            Ok(io) => io,
            Err(why) => {
                followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_WRITE, &format!("{}: a key operation's file was not stored — {why}", m.name));
                return next_space(h, c, r);
            }
        },
        Wrote::Done(root) => {
            let id = hex(root);
            let space = hex(r.space);
            let refd = craftworks_rules::rekey::file_ref(&id, Some(&space), &w.key(), &root, &[0; 32], w.size(), "file", "application/octet-stream");
            rows.push((key.clone().into_bytes(), Some(serde_json::json!({ "file": refd }).to_string().into_bytes())));
            let fields = serde_json::json!({ "key": hex(w.key()), "root": id, "b": hex([0u8; 32]), "h": hex(blake3::hash(&op).as_bytes()), "pub": true, "app": "members", "n": -1 });
            let (k, v) = craftworks_rules::rekey::key_row_write(&id, fields.as_object().expect("an object"), now_ms);
            r.listing.push((k.into_bytes(), Some(v.into_bytes())));
            h.set_secret(&out_op_key(&key), &[]);
            return write_file(h, c, r, m, left, rows);
        }
    };
    r.step = Step::KeyFileWrite { key, write: w, left, rows };
    keep(h, Some(&r));
    io
}

/// The space's `files` table read, to list the files written in it.
pub(super) fn list_files<H: Host>(h: &mut H, c: &Held, mut r: Round, m: &Mandate) -> Vec<Io> {
    let (epochs, dids) = crate::upkeep::readers(h, &r.member, m);
    let (reading, io) = crate::upkeep::members_read(h, &r.member, &c.codes(), r.space, epochs, &dids, &["files"]);
    r.reading = reading;
    r.step = Step::ListFiles;
    keep(h, Some(&r));
    io
}

/// ONE STEP of writing `rows` into this member's feed of `table` (listing first when the feed is new, a flush when
/// due — then the rows again once answered).
pub(super) fn write<H: Host>(h: &mut H, c: &Held, mut r: Round, m: &Mandate, table: &str, rows: Vec<(Vec<u8>, Option<Vec<u8>>)>, blocks_put: bool) -> Vec<Io> {
    match write::rows(h, &r.member, &c.codes(), &mut r.reading, table, &rows, blocks_put, crate::upkeep::creates()) {
        Ok(Next::Done(sent)) => {
            r.step = Step::Keys { table: table.into(), rows: Vec::new(), waiting: sent.confirm, blocks: false };
            keep(h, Some(&r));
            sent.io
        }
        Ok(Next::More(sent)) => {
            r.step = Step::Keys { table: table.into(), rows, waiting: sent.confirm, blocks: sent.blocks };
            keep(h, Some(&r));
            sent.io
        }
        Err(why) => {
            followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_WRITE, &format!("{}: the key operations were not written — {why}", m.name));
            next_space(h, c, r)
        }
    }
}

/// THE ACTS THIS NODE OWES THE SPACE's LIST (`acts`, G2c 4a — the page's `publish`, `lapse`, `keepListed` before), from
/// this round's whole picture: the rows owed `pub-acts` written after the key operations (`Round::then`); the space's
/// Discover item PUT — each day while owed, until seen there (`list_space`; its bytes the same from every owner device).
const LISTED: &[u8] = b"identity_upkeep/listed/";
fn owe_acts<H: Host>(h: &mut H, r: &mut Round, m: &Mandate, gov: &craftworks_gov::Gov, me: &str) -> Vec<Io> {
    let now_ms = identity::upkeep_now_ms(h);
    let (sealed, public) = (crate::rekey::acts(&r.reading, "acts"), crate::rekey::acts(&r.reading, "pub-acts"));
    let i = crate::acts::Inputs { gov, me, sealed: &sealed, public: &public, writers: &r.reading.writer_dids, contrib: &r.reading.card_contrib, now_ms };
    let mut rows = crate::acts::published(&i);
    let lapsed = crate::acts::lapsed(&i);
    // (…a level running out tonight by time alone: judged again soon — `acts::lapse_ends_today`.)
    if crate::acts::lapse_ends_today(&i) {
        crate::upkeep::stand(h, &r.member, &r.space);
    }
    if !rows.is_empty() || !lapsed.is_empty() {
        followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_RECONCILED, &format!("{}: acts owed — {} published, {} lapsed", m.name, rows.len(), lapsed.len()));
    }
    rows.extend(lapsed);
    // (…THIS SPACE's GROUPS kept to it — `acts::kept`: a share's, an audience's, on its parent's view — and the view
    // this space keeps for its own groups, from this whole picture: `keep_group_view`.)
    keep_group_view(h, r, gov);
    let mut sealed_rows = Vec::new();
    let mut io = Vec::new();
    if let Some(g) = m.group.as_deref().and_then(crate::acts::group_of) {
        let parent = match &g {
            crate::acts::Group::Share { parent } | crate::acts::Group::Audience { parent, .. } => *parent,
            // (A circle's "parent" is its owner: the view their own round keeps — `rekey_round::circles_step`.)
            crate::acts::Group::Circle { .. } => crate::rekey_round::own_account(h, &r.member).unwrap_or_default(),
        };
        let view = group_view_kept(h, &r.member, &parent);
        // (No view of its space kept yet — a group just made: its space's round MARKED, to keep one and mark this again.)
        if view.is_none() {
            if matches!(g, crate::acts::Group::Circle { .. }) {
                crate::rekey_round::circles_now(h, &r.member);
            } else {
                crate::upkeep::mark(h, vec![(r.member, parent)]);
            }
        }
        if let Some(view) = view {
            let k = crate::acts::kept(&i, &g, &view, &r.reading.writer_dids);
            if !k.public.is_empty() || !k.sealed.is_empty() {
                followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_RECONCILED, &format!("{}: kept to its space — {} act(s), {} told", m.name, k.public.len() + k.sealed.len(), k.told.len()));
            }
            rows.extend(k.public);
            sealed_rows = k.sealed;
            io.extend(k.told.iter().filter_map(|d| crate::acts::tell(m, d, &identity::unhex32(view.inbox.get(d)?)?, &m.owner)));
        }
    }
    if !rows.is_empty() {
        r.then.push(("pub-acts".to_string(), rows));
    }
    if !sealed_rows.is_empty() {
        r.then.push(("acts".to_string(), sealed_rows));
    }
    if let Some(item) = crate::acts::listing(gov, me, m) {
        io.extend(list_space(h, &r.member, &r.space, &m.name, &item, now_ms));
    }
    io
}
/// A SPACE's DISCOVER ITEM, SENT UNTIL IT IS SEEN: PUT, then looked for in the bag this node follows; done for the day
/// only once it is there. Before, done when sent — and a PUT into a bag this node does not hold waits on its read
/// (`door::hold_first`) and is let go when the bag is not there, so the space stayed out of Discover till the next day.
/// Not there: sent again, 6 wake-ups later, then 12, 24, … at most `LIST_AGAIN_MAX`.
/// WHICH BAG: the first that holds it, else the first with room (`acts::lists`; 12-25: past 1,024 spaces the one bag kept
/// the most-worked items, whoever's, and the rest were in no Discover). Each is READ before it is written: a full one
/// takes nothing more from here — an item more puts another's out. One not there yet is waited for (the door's backoff):
/// a page makes it (`index.openSpaces`).
#[derive(serde::Serialize, serde::Deserialize)]
struct Listed {
    /// The item (its hash's first 8) and the day it is for.
    of: ([u8; 8], u64),
    seen: bool,
    sent: u32,
    /// The bag read again since it was sent (a PUT answered lets this node's copy go: `door::written`).
    looked: bool,
    /// The wake-up it is looked for, and sent again, from.
    next: u64,
}
pub(crate) const LIST_AGAIN_MAX: u64 = 60;
fn list_space<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], name: &str, item: &[u8], now_ms: u64) -> Vec<Io> {
    use sha2::Digest;
    let of = (sha2::Sha256::digest(item)[..8].try_into().expect("8"), now_ms / 86_400_000);
    let key = [LISTED, &member[..], &space[..]].concat();
    let was = h.get_secret(&key).and_then(|b| bincode::deserialize::<Listed>(&b).ok()).filter(|l| l.of == of);
    if was.as_ref().is_some_and(|l| l.seen) {
        return Vec::new();
    }
    let mut at = None;
    for k in 0..crate::acts::LISTING_BAGS {
        let Some((bag, copy)) = crate::door::bag_copy(h, &crate::acts::listing_address(k)) else { return Vec::new() };
        let says = copy.map(|st| crate::acts::lists(k, &st, item));
        if says != Some(crate::acts::Lists::Full) {
            at = Some((k, bag, says));
            break;
        }
    }
    let Some((k, bag, says)) = at else { return Vec::new() };
    let w = identity::upkeep_wakeups(h);
    let sent = was.as_ref().map_or(0, |l| l.sent);
    let said = |h: &mut H, what: &str| identity::upkeep_trace(h, &[format!("keys [{}]: {name} {what} (a public space this account owns{})", hex(&space[..6]), if k > 0 { format!("; bag {k} of the list") } else { String::new() })]);
    // (Seen only after this day's PUT: each day's keeps the item alive.)
    if sent > 0 && (crate::acts::listed_once_sent() || says == Some(crate::acts::Lists::Holds)) {
        h.set_secret(&key, &bincode::serialize(&Listed { of, seen: true, sent, looked: true, next: 0 }).expect("encodes"));
        said(h, "listed in Discover");
        return Vec::new();
    }
    crate::upkeep::stand(h, member, space);
    // THE LOOK: the bag read again after the send, judged on the next round — never sent again unlooked.
    if let Some(l) = was.as_ref().filter(|l| !l.looked) {
        h.set_secret(&key, &bincode::serialize(&Listed { of, seen: false, sent, looked: true, next: l.next }).expect("encodes"));
        return vec![Io::Get { id: bag, subscribe: true }];
    }
    // (Not read here yet, or let go: read — whether it has room is not known.)
    if says.is_none() {
        return vec![Io::Get { id: bag, subscribe: true }];
    }
    if was.is_some_and(|l| w < l.next) {
        return Vec::new();
    }
    let again = (crate::versioned::STAND_EVERY << (sent + 1).min(10)).min(LIST_AGAIN_MAX);
    h.set_secret(&key, &bincode::serialize(&Listed { of, seen: false, sent: sent + 1, looked: false, next: w + again }).expect("encodes"));
    said(h, if sent == 0 { "sent to Discover" } else { "not in Discover yet: sent again" });
    vec![crate::acts::listing_put(k, item)]
}

/// A SPACE's VIEW FOR ITS GROUPS (`acts::GroupView`, `member ‖ parent`): kept from the parent's WHOLE picture only (a
/// short one returns before the acts owed: a share kept to a list short of an account would take them off), for the
/// groups of it this account holds (its mandate's spaces whose group key names it) — and, changed, those groups MARKED:
/// their rounds keep them to it at once (an input arrived), never on a later pass.
const GROUP_VIEW: &[u8] = b"identity_upkeep/group-view/";
pub(crate) fn group_view_kept<H: Host>(h: &H, member: &[u8; 32], parent: &[u8; 32]) -> Option<crate::acts::GroupView> {
    h.get_secret(&[GROUP_VIEW, &member[..], &parent[..]].concat()).and_then(|b| bincode::deserialize(&b).ok())
}
/// (A parent's view kept: its round's — or, a person's circles, their own round's: `rekey_round::circles_step`.)
pub(crate) fn set_group_view<H: Host>(h: &mut H, member: &[u8; 32], parent: &[u8; 32], view: &crate::acts::GroupView) {
    h.set_secret(&[GROUP_VIEW, &member[..], &parent[..]].concat(), &bincode::serialize(view).unwrap_or_default());
}
fn keep_group_view<H: Host>(h: &mut H, r: &Round, gov: &craftworks_gov::Gov) {
    let Some((_, spaces)) = identity::upkeep_mandate(h, &r.member) else { return };
    let groups: Vec<([u8; 32], crate::acts::Group)> = spaces.iter().filter_map(|s| Some((s.space, s.group.as_deref().and_then(crate::acts::group_of)?))).filter(|(_, g)| matches!(g, crate::acts::Group::Share { parent } | crate::acts::Group::Audience { parent, .. } if *parent == r.space)).collect();
    if groups.is_empty() {
        return;
    }
    let mut whos: Vec<String> = groups.iter().filter_map(|(_, g)| match g {
        crate::acts::Group::Audience { who, .. } => Some(who.clone()),
        _ => None,
    }).collect();
    whos.sort();
    whos.dedup();
    let view = crate::acts::group_view(gov, &whos, &crate::picture::inbox_keys_kept(h, &r.member, &r.space));
    if group_view_kept(h, &r.member, &r.space).as_ref() == Some(&view) {
        return;
    }
    h.set_secret(&[GROUP_VIEW, &r.member[..], &r.space[..]].concat(), &bincode::serialize(&view).unwrap_or_default());
    crate::upkeep::mark(h, groups.iter().map(|(g, _)| (r.member, *g)).collect());
}

fn take_key(p: &[u8], member: &[u8; 32], space: &[u8; 32]) -> Vec<u8> {
    [p, &member[..], &space[..]].concat()
}

#[cfg(test)]
mod feeds_again_tests {
    use super::*;
    /// The turns of a wait: nothing at first, then some feeds in turn, ever further apart.
    #[test]
    fn each_feed_has_its_turn_ever_further_apart() {
        let (mut at, mut seen, mut when) = (None, std::collections::BTreeSet::new(), Vec::new());
        for now in 100..400 {
            let (next, which) = feeds_turn(at, now, 10);
            at = Some(next);
            if let Some(which) = which {
                assert_eq!(which.len(), FEEDS_AT_ONCE, "some of them each time");
                when.push(now - 100);
                seen.extend(which);
            }
        }
        assert_eq!(when, [2, 6, 14, 30, 62, 126, 190, 254], "further apart, never past {FEEDS_EVERY}");
        assert_eq!(seen.len(), 10, "every feed had its turn");
        assert_eq!(feeds_turn(Some((9000, 5, 0)), 3, 1).0 .0, 5, "a count begun again: no wait of thousands");
        assert_eq!(feeds_turn(Some((1, 0, 0)), 3, 0).1, Some(Vec::new()), "nobody else's read: its own is still named");
    }
}
