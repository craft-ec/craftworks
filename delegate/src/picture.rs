//! THE PICTURE (G2c, FOUNDATION "ONE PICTURE, ONE DECIDER"): the ONE builder of a group's KEY INPUTS on this node — a
//! space's (its list from the acts, its members' cards, the members bound by their adds, the key operations, whom the
//! list lets in and puts out) and the account's (its devices list, its channel's operations and signed leaves) — and
//! the ONE judge of whether that picture is WHOLE. Every round takes its inputs from here; none gathers or judges its
//! own (before 11-28 each round had its own completeness test, and every key bug of the month was a decision taken on
//! a picture its taker had judged complete itself).
//!
//! WHOLE carries a PROOF (`Proof`: a zero-sized value only this module makes), and every DECIDING call (`decide`: a
//! reconcile, `due`, `put_out`, the writing mark, a history answer's roster) takes it — a short picture has none, so it
//! cannot reach a decision: by type, not by a check each caller remembers. A short picture still MERGES and HOLDS
//! (FOUNDATION "A SHORT LIST STILL MERGES"); it says what it misses (`Missing`), one list, one trace line.
//!
//! The proof cannot be made anywhere else:
//!
//! ```compile_fail
//! let _forged = craftworks_delegate::picture::Proof { _whole: () };
//! ```
//!
//! (CONTROL: the judge that makes it is reachable — only its private field is not.)
//!
//! ```
//! use craftworks_delegate::picture::{judge, Missing, Whole};
//! assert!(matches!(judge(Vec::new()), Whole::Whole(_)));
//! assert!(matches!(judge(vec![Missing::AccountNamedUnread]), Whole::Short(_)));
//! ```

use std::collections::BTreeMap;

use craftworks_groups::{Account, AccountCheck, Card, ListCheck, MergedAll};
use craftworks_identity::{self as identity, Host, Mandate};
use sha2::Digest;

use crate::upkeep::Round;

/// A WHOLE PICTURE's proof: made only by `judge` (its field private), taken by every deciding call.
#[derive(Clone, Copy, Debug)]
pub struct Proof {
    _whole: (),
}
/// A whole picture whose MERGE left nothing waiting: what the WRITING MARK is moved from (FOUNDATION "MARKED ONLY FROM A
/// WHOLE MERGE").
#[derive(Clone, Copy, Debug)]
pub struct Settled {
    _whole: (),
}

/// WHAT A PICTURE MISSES — the one list every round says (before: eight tests, each its own words).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Missing {
    /// The list's acts not read whole (`guards::list_whole`: a listed member's devices, an acts feed, an act named and
    /// not held) — its words.
    ListShort(String),
    /// The writers bag names an account this round did not read: its acts unread (`upkeep::named_unread`).
    AccountNamedUnread,
    /// The account's devices list did not read (`account::devices_step`'s word).
    DevicesUnread(String),
    /// A contract read at a state BEHIND one this node already read (`read` below `seen`): a stale copy, a late answer.
    StateBehind { read: u64, seen: u64 },
    /// Members the list and the cards name now whose feeds this read was not by (learned this round).
    ReadersUnread(usize),
    /// Its OWN feed read at a step below the last one its identity SIGNED (a page's write through the same fork guard,
    /// landed after this read): the read holds less than this identity wrote.
    OwnSignedUnread { read: u64, signed: u64 },
    /// Key operations stored as FILES that did not read this round (members.js `syncNow`'s UNREAD, §0 "ops read whole"):
    /// an operation not merged is no proof there is none — G2c phase 2, the creator's node made a second root on a feed
    /// whose root was such a file.
    OpsUnread(usize),
    /// A SET's copy here lacks an element a record names (VERSIONED COPIES, G2c 3c/3d.7): the writers bag not listing
    /// this device though it wrote here — its copy V(bag, device) read; decided once read or let go.
    SetBehind(String),
    /// The account's tree made again from its channel places fewer devices than the one kept here, no operation read
    /// removing them: the channel lacks operations, and the tree kept here stays.
    TreeFewer,
}
impl Missing {
    pub fn said(&self) -> String {
        match self {
            Missing::ListShort(why) => why.clone(),
            Missing::AccountNamedUnread => "the writers bag names an account this round did not read (its acts unread): the round that reads it runs now".into(),
            Missing::DevicesUnread(why) => format!("the account's devices: {why}"),
            Missing::StateBehind { read, seen } => format!("read at seq {read}, behind seq {seen} this node already read: a stale copy decides nothing"),
            Missing::OwnSignedUnread { read, signed } => format!("its own feed read at seq {read}, below seq {signed} its identity signed (a page's write): decided once a read holds it"),
            Missing::ReadersUnread(n) => format!("{n} member(s) named now whose feeds this round did not read: the round that reads them runs now"),
            Missing::OpsUnread(n) => format!("{n} key operation(s) stored as files did not read: decided once they do"),
            Missing::TreeFewer => "its channel lacks operations of the tree kept here: that tree stays".into(),
            Missing::SetBehind(why) => format!("{why}: its copy read — decided once it is (or let go)"),
        }
    }
}
/// What a picture misses, said in one line.
pub fn said(missing: &[Missing]) -> String {
    missing.iter().map(Missing::said).collect::<Vec<_>>().join("; ")
}

/// WHOLE (with its proof) or SHORT (with what it misses).
#[derive(Debug)]
pub enum Whole {
    Whole(Proof),
    Short(Vec<Missing>),
}

/// THE ONE JUDGE: whole when nothing is missing. (Tests: what was judged, for the simulation's invariants; and the
/// negative control's switch, which re-enables the deleted rules "a short picture decides" — `SHORT_DECIDES`.)
pub fn judge(missing: Vec<Missing>) -> Whole {
    #[cfg(test)]
    {
        JUDGED.with(|j| *j.borrow_mut() = missing.clone());
        if SHORT_DECIDES.with(|s| s.get()) {
            return Whole::Whole(Proof { _whole: () });
        }
    }
    if missing.is_empty() {
        Whole::Whole(Proof { _whole: () })
    } else {
        Whole::Short(missing)
    }
}
#[cfg(test)]
thread_local! {
    /// What the last picture judged missed (empty: whole) — a decision taken next is taken on it.
    pub(crate) static JUDGED: std::cell::RefCell<Vec<Missing>> = const { std::cell::RefCell::new(Vec::new()) };
    /// THE NEGATIVE CONTROL (`sim_tests`): EVERY picture judged WHOLE, whatever it misses — the rules this module
    /// replaced (`named_unread` → false, the account round's "nothing waiting" alone, each round's own test). (Phase 1's
    /// judged whole only one short of an unread named account or by a stale state: caught in two scenarios of six.)
    pub(crate) static SHORT_DECIDES: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// (Tests: what the last picture judged missed.)
#[cfg(test)]
pub(crate) fn judged() -> Vec<Missing> {
    JUDGED.with(|j| j.borrow().clone())
}

/// A SETTLED picture: whole, and its merge left nothing waiting. (What is set aside for good — `MergedAll::aside`, built on
/// an operation refused for good — is waited for by nobody: 12-25, it held a space's writing mark for ever.)
pub fn settled(_: Proof, merged: &MergedAll) -> Option<Settled> {
    (merged.waiting == 0).then_some(Settled { _whole: () })
}
/// …a SPACE's: or left waiting only what is left aside (`held_up::aside`, how many).
pub fn settled_but(_: Proof, merged: &MergedAll, aside: usize) -> Option<Settled> {
    (merged.waiting <= aside).then_some(Settled { _whole: () })
}

// ---- A SPACE's PICTURE ----

/// THE LIST READ WHOLE — the one rule (was `upkeep::whole` and `named_unread`, each its own caller's test): no listed
/// member's devices unread, no acts feed silent, no act named and not held, and no account the writers bag names that
/// this round did not read.
pub(crate) fn list_missing<H: Host>(h: &H, r: &Round, gov: &craftworks_gov::Gov) -> Vec<Missing> {
    let have: std::collections::BTreeSet<String> = r.reading.rows_each("acts").iter().chain(&r.reading.rows_each("pub-acts")).map(|(k, _)| String::from_utf8_lossy(k).into_owned()).collect();
    let mut out = Vec::new();
    if let Err(why) = craftworks_rules::guards::list_whole(&r.reading.devices_unread, &r.reading.feeds_unread, gov.missing(&have).len()) {
        out.push(Missing::ListShort(why));
    }
    if crate::upkeep::named_unread(h, &r.member, &r.space) {
        out.push(Missing::AccountNamedUnread);
    }
    out
}

/// THE LIST KEPT (`upkeep::roster_kept`): written only from a WHOLE picture of it — what a history answer and a re-key's
/// members are judged against. The askers it lists FIRST handed to the history step (`history_round::listed`).
pub(crate) fn keep_roster<H: Host>(h: &mut H, r: &Round, gov: &craftworks_gov::Gov) {
    let missing = match judge(list_missing(h, r, gov)) {
        Whole::Whole(_) => None,
        Whole::Short(m) => Some(m),
    };
    if let Some(missing) = missing {
        // (A LIST THAT WOULD GROW, NOT KEPT — said once per change: who it would add and what the read lacked. 12-13, live
        // k90 run 1: a newcomer's history ask left pending four wake-ups, nothing said whether the kept list lacked it.)
        let before = crate::upkeep::roster_kept(h, &r.member, &r.space);
        let adds: Vec<&str> = gov.roster.iter().filter(|d| !before.contains(*d)).map(|d| d.get(12..20).unwrap_or(d)).collect();
        if !adds.is_empty() {
            let line = format!("list not kept [{}]: would add {} — the read short: {missing:?}", &identity::hex(&r.space)[..12], adds.join(","));
            let key = [NOT_KEPT, &r.member[..], &r.space[..]].concat();
            let digest = blake3::hash(line.as_bytes()).as_bytes()[..8].to_vec();
            if h.get_secret(&key).as_deref() != Some(&digest[..]) {
                h.set_secret(&key, &digest);
                identity::upkeep_trace(h, &[line]);
            }
        }
        return;
    }
    let list: Vec<&String> = gov.roster.iter().collect();
    let before = crate::upkeep::roster_kept(h, &r.member, &r.space);
    let entered: Vec<String> = list.iter().filter(|d| !before.contains(**d)).map(|d| d.to_string()).collect();
    crate::history_round::listed(h, &r.member, &r.space, &entered);
    let _ = h.set_secret(&crate::upkeep::roster_key(&r.member, &r.space), &serde_json::to_vec(&list).unwrap_or_default());
}

/// The last "list not kept" line said for a space (`member ‖ space` → its digest): said once per change.
const NOT_KEPT: &[u8] = b"identity_upkeep/list-not-kept/";

/// A LIST AS A WHOLE PICTURE LAST HAD IT (only `keep_roster` writes it): who a history answer goes to, whose devices a
/// re-key reads. Made only here.
#[derive(Clone, Debug)]
pub struct Roster {
    dids: Vec<String>,
}
impl Roster {
    pub fn lists(&self, did: &str) -> bool {
        self.dids.iter().any(|d| d == did)
    }
    pub fn dids(&self) -> &[String] {
        &self.dids
    }
    /// (Tests: a list as a whole picture would have it.)
    #[cfg(test)]
    pub(crate) fn for_tests(dids: Vec<String>) -> Roster {
        Roster { dids }
    }
}
/// The list as kept (last read whole here).
pub(crate) fn roster<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> Roster {
    Roster { dids: crate::upkeep::roster_kept(h, member, space) }
}
/// The askers a WHOLE read listed first (`keep_roster` → `history_round::listed`), taken.
pub(crate) fn entered<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32]) -> Roster {
    Roster { dids: crate::history_round::take_entered(h, member, space) }
}

/// A SPACE's READERS: the epochs held here and whose devices are read (`account::reading_dids`, the page's too: the
/// list as last read whole, the accounts the writers bag names, and the owner).
pub(crate) fn readers<H: Host>(h: &H, member: &[u8; 32], m: &Mandate) -> (BTreeMap<u64, [u8; 32]>, Vec<[u8; 32]>) {
    let epochs = identity::epochs_below(h, member, m.space, u64::MAX).into_iter().collect();
    // THE LIST (K8.1), as last read whole here (never an MLS group: K8.6).
    // (Only accounts whose card names their member — `known`: one never carded, or gone, is never read round after
    // round; fx 10-18, the per-round cap.)
    let known: Vec<String> = known(h, member, &m.space).into_iter().map(|k| k.0).collect();
    let mut listed: Vec<String> = crate::upkeep::roster_kept(h, member, &m.space).into_iter().filter(|d| known.contains(d)).collect();
    // …and the accounts the writers bag NAMES that the list does not (K8.3, the page's rule — `storage.currentWriters`): a
    // self-joiner's `join` act is in ITS OWN feed, read before the list names it; its devices confirm it (only the devices
    // its key log and card name are read). (10-29, fz: B and C joined by a code; the node's list stayed the owner alone —
    // their acts never read — and it never placed them, took nobody out, re-keyed nothing.)
    for d in crate::upkeep::bag_named(h, member, &m.space) {
        if !listed.contains(&d) {
            listed.push(d);
        }
    }
    let dids = craftworks_account::reading_dids(&listed, Some(&m.owner)).iter().filter_map(|d| craftworks_account::did_bytes(d)).collect();
    (epochs, dids)
}

/// An act's `at` a page's clock can give (ms: 2017-07-14); anything earlier is no time.
pub const ACT_EPOCH_MS: u64 = 1_500_000_000_000;

/// A SPACE's KEY PICTURE for one round: OUR CHECK (`groups::ListCheck`, the page's too), whom it may add (the members
/// learned from cards), this node's own account, the members their accounts replaced, the operations read, whom the
/// list lets in and puts out (each account's LATEST act), and what it misses.
pub struct SpacePicture {
    pub list: ListCheck,
    /// Every member a card names (this read's, and those learned before).
    pub members: Vec<Card>,
    /// This node's OWN account's member (from its own seed — never waited on its card being read).
    pub own: Vec<Card>,
    pub superseded: Vec<Card>,
    /// Each account's data keys, each card's member value (#68), kept.
    pub data_keys: Vec<(String, Vec<[u8; 32]>)>,
    pub values: Vec<([u8; 32], Vec<u8>)>,
    pub ops: Vec<Vec<u8>>,
    pub ins: BTreeMap<String, [u8; 32]>,
    pub outs: BTreeMap<String, [u8; 32]>,
    /// Each put-out account's REMOVER (the author of the latest act putting it out).
    pub removers: BTreeMap<String, String>,
    /// Each put-out account's latest act putting it out: its time (ms, the act's `at` — the same on every node).
    pub removed_at: BTreeMap<String, u64>,
    /// This round's clock (ms).
    pub now_ms: u64,
    /// The members a binding row read here names and verifies (`bound`).
    pub bound: Vec<[u8; 32]>,
    /// Whose feeds name the key operations whose files did not read this round.
    pub unread_by: std::collections::BTreeSet<String>,
    missing: Vec<Missing>,
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (the turn-taking before 12-20): only a put-out account's REMOVER's node takes it out — with
    /// that node away, nobody does (its successor's takeover waited the act's 15 minutes and the evidence).
    pub(crate) static REMOVER_ONLY: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
fn remover_only() -> bool {
    #[cfg(test)]
    return REMOVER_ONLY.with(|f| f.get());
    #[cfg(not(test))]
    false
}
impl SpacePicture {
    pub fn whole(&self) -> Whole {
        judge(self.missing.clone())
    }
    /// WHOM THIS NODE TAKES OUT (FOUNDATION "NO SINGLE HOLDING POINT", owner 12-20): EVERY put-out account — every listed
    /// node not put out itself (`decide::put_out`) removes it at once, on its own whole picture. Concurrent removals of
    /// one member merge in the tree (BeeKEM: a Remove of a member a concurrent history removed already is a no-op, and
    /// the key changes after them converge on the eligible head — `decide`), and its salt and departed
    /// record are the same bytes from any node (`rekey::canonical`, `keys_round::departed_converge`). Before, its
    /// REMOVER's node alone took it out, and with that node away its SUCCESSOR only after the act was 15 minutes old and
    /// the evidence said so (`TAKEOVER_AGE_MS`) — the control `REMOVER_ONLY` restores the remover's turn.
    pub fn takes_out(&self) -> BTreeMap<String, [u8; 32]> {
        let Some(me) = self.own.first().map(|c| c.0.clone()) else { return BTreeMap::new() };
        self.outs
            .iter()
            .filter(|(did, _)| !remover_only() || self.remover_of(did).as_deref() == Some(me.as_str()))
            .map(|(d, a)| (d.clone(), *a))
            .collect()
    }
    /// How long ago the act putting `did` out was made (ms; `None`: it says no time — or none a page's clock gives, before
    /// `ACT_EPOCH_MS`: a hand-made act's small number).
    pub fn age_of(&self, did: &str) -> Option<u64> {
        self.removed_at.get(did).filter(|at| **at >= ACT_EPOCH_MS).map(|at| self.now_ms.saturating_sub(*at))
    }
    /// A put-out account's REMOVER: the author of the latest act putting it out — or, that author put out itself or off
    /// the list (a self-leave, an admin gone), the space's owner (none: the lowest listed).
    pub fn remover_of(&self, did: &str) -> Option<String> {
        let fallback = Some(self.list.owner.clone()).filter(|o| !o.is_empty() && self.list.listed.contains(o)).or_else(|| self.list.listed.iter().min().cloned());
        self.removers.get(did).filter(|r| r.as_str() != did && self.list.listed.contains(r)).cloned().or(fallback)
    }
    /// This node's account and every carded member (whose this node is: `Group::put_out`).
    pub fn mine(&self) -> Vec<Card> {
        self.own.iter().chain(&self.members).cloned().collect()
    }
}

/// THE SPACE's PICTURE BUILT (was `keys_round`'s gathering, keys_round.rs:252–300 at 9c4a8f7): `Err(files)` — key
/// operations stored as files, to read first (`(row key, reference)`).
pub(crate) fn space<H: Host>(h: &mut H, tail: &[u8], r: &Round, m: &Mandate, gov: &craftworks_gov::Gov, seed: &[u8; 32], now_ms: u64) -> Result<SpacePicture, Vec<(String, String)>> {
    // Every member LEARNED, this read's added (a card read now replaces what was kept).
    let members = learn(h, &r.member, &r.space, &r.reading.beekem, now_ms);
    // …and THIS NODE's OWN ACCOUNT: its member and leaf derive from its own seed — never waited on its card being read
    // (10-29, fz: "679176a0's card not read" was the node's own account: it never saw itself placed, so it took nobody
    // out and re-keyed nothing while every page was closed).
    let own: Vec<Card> = identity::upkeep_account(h, &r.member)
        .map(|(did, _)| {
            let me = Account::of(seed);
            (craftworks_account::did(&did), me.id.0.to_bytes(), me.leaf_key().to_bytes())
        })
        .into_iter()
        .collect();
    // …and the members their accounts REPLACED (K8.7): authors of their history, taken out with no act.
    let superseded = learn_superseded(h, &r.member, &r.space, &r.reading.superseded);
    // …each account's DATA KEYS and each card's member VALUE, kept (#68: a binding verified; one written beside an add).
    let data_keys = learn_data_keys(h, &r.member, &r.space, &r.reading.data_keys);
    let values = learn_values(h, &r.member, &r.space, &r.reading.beekem_values);
    let mut missing = list_missing(h, r, gov);
    // …and NO TAIL READ BEHIND A STATE THIS NODE READ BEFORE (a stale copy, a late answer: its own feed among them — what
    // a write goes on from). (G2c sim, 11-28: a node's own key operations read at an earlier state, written on, dropped
    // the operation it had written before — every later one waited on it for good.)
    for (id, seq) in r.reading.seqs(tail) {
        if let Some(b) = behind(h, &r.member, &id, seq) {
            // (EVIDENCE — VERSIONED COPIES: the step read before is read from its copy, never from this node's again.)
            if let (Missing::StateBehind { seen, .. }, Some(params)) = (&b, r.reading.params_of(tail, &id)) {
                crate::versioned::want(h, &id, &params, Some(seq), *seen, "a state read before");
            }
            missing.push(b);
            // (Its stale copy let go — the door reads it anew — and READ AGAIN AT ONCE: `reread`.)
            crate::door::written(h, &id);
            stale_again(h, &r.member, &r.space);
        }
    }
    // …and ITS OWN FEEDS READ AT LEAST AS FAR AS ITS IDENTITY SIGNED (`own_signed_unread`): the stale copy let go, the
    // space's round run again at once — it reads it anew (`reread`).
    if let Some(me) = identity::upkeep_space_writer(h, &r.member) {
        for (id, _, seq) in r.reading.own_steps(tail, &me) {
            // (Its own step is never read from its copy: one that did not land is built again — `landing_read`.)
            if let Some(m) = own_signed_unread(h, &id, seq) {
                missing.push(m);
                crate::door::written(h, &id);
                stale_again(h, &r.member, &r.space);
            }
        }
    }
    // …and THIS DEVICE LISTED IN THE WRITERS BAG ONCE IT WROTE HERE (VERSIONED COPIES of a bag, G2c 3c/3d.7): its
    // identity signed a step of its catalog in this space, so its listing was put first (`write::rows`, `index.spacePoint`)
    // — a bag read here without it is behind: its own feeds were never asked, and what it wrote was decided without. Its
    // listing read from its copy V(bag, device); short while that copy is wanted. (Sim enter seed 36 on 85a5de0: the bag's
    // push listing C lost to C's node; C, reading A's and B's feeds only, entered the tree again over its own entry, the
    // identity refused it — WouldFork — and C was never placed.)
    if let Some(me) = identity::upkeep_space_writer(h, &r.member) {
        if let Some((bag, params, lacks)) = r.reading.writers_bag_lacks() {
            let cat = crate::table::table_name(&r.space, "tables");
            let wrote = identity::signed_seq(h, &craftworks_data::Open::new(tail, &me, &cat).params).is_some_and(|s| s > 0);
            if lacks.contains(&me) && wrote && crate::versioned::want_element(h, &bag, craftworks_account::versioned::Kind::Writers, &params, false, &me, "this device wrote here") {
                missing.push(Missing::SetBehind("the writers bag as read here does not list this device, which wrote here".into()));
            }
        }
    }
    // …and NO MEMBER's DEVICES CONTRACT LACKING A CREDENTIAL ITS CARD NAMES (VERSIONED COPIES of a set): a device of
    // theirs not counted — its feeds never asked. Its credential read from its copy V(devices, device ‖ key); short while
    // that copy is wanted.
    for (dev, params, e) in r.reading.devices_lack.clone() {
        if crate::versioned::want_element(h, &dev, craftworks_account::versioned::Kind::Devices, &params, false, &e, "a member's card names it") {
            missing.push(Missing::SetBehind("a member's devices as read lack a credential their card names".into()));
        }
    }
    // …and THIS ACCOUNT's INBOX HOLDING EVERY ITEM A MEMBER NAMED IN IT (VERSIONED COPIES of a bag, G2c 3c/3d.7 —
    // `history_round::ASK_ROW`, on the putter's card): one its copy lacks — the put's push lost, or late — read
    // from its copy V(inbox, item); taken, the inbox is opened at the next wake-up and the ask answered. Not a shortness
    // of this space's picture (the inbox decides nothing here). (Live k92 #3 on 9d8cf1e: B's asks unseen 328 s.)
    let named: Vec<Vec<u8>> = r.reading.card_named.iter().cloned().chain(r.reading.rows("pub-keyops").into_keys()).collect();
    // A STANDING WAIT (G2c 3c/3d.8 — the one rule: read until every version a held record names is held): while the
    // name stands and the inbox lacks the item, its copy is asked on the short backoff, never let go, and the space
    // judged again within the wait's grace (`upkeep::stand`, as `versioned::next`'s standing waits). Sim self-enter
    // seed 522 at 1000 seeds: C's entry step named its ask into A's inbox; the step reached A before C's copy
    // V(inbox, item) did (one run's output, delivered in any order) — A asked the copy four times before it was there,
    // let it go for `GONE_FOR`, and held its inbox without the item (and C without the history it asked) to the first
    // rest.
    if let Some((inbox, address, items)) = crate::history_round::named_in_mine(h, &r.member, &named) {
        let held = crate::door::held(h, &inbox);
        let held = crate::versioned::read(h, &inbox, held);
        let mut stands = false;
        for i in items {
            let has = craftworks_account::versioned::holds(craftworks_account::versioned::Kind::Bag, &address, held.as_deref(), &i);
            stands |= crate::versioned::want_element_standing(h, &inbox, craftworks_account::versioned::Kind::Bag, &address, has, &i, "a member's step names it");
        }
        if stands {
            crate::upkeep::stand(h, &r.member, &r.space);
        }
    }
    // …and NO FEED BEHIND A STEP ANOTHER FEED NAMES (VERSIONED COPIES, `table::Reading::named_behind`: a version naming
    // the one it replaced in a writer's feed past the state read here — that step exists): short, its copy read.
    // (Short only while its copy is wanted: one let go — an older build's step, which has none — leaves the read as it is.)
    for (id, params, seq, named) in r.reading.named_behind(tail) {
        if crate::versioned::want(h, &id, &params, Some(seq), named, "a version in another feed") {
            missing.push(Missing::StateBehind { read: seq, seen: named });
        }
    }
    // …and EVERY READER READ: a member the list (kept whole) and the cards name NOW whose feeds this read was not by —
    // learned this round — holds key operations this picture lacks (§0 "ops read whole": the node had no test). Short;
    // the round run again at once, by them (`upkeep::again`; it asks no cards: one round of cards a wake-up). (G2c sim, 11-28: the round that learned C's card added C
    // beside C's own entry, then never read C's feed — no input of its — and never held the generation C's key change
    // made.)
    if !r.reading.read_by.is_empty() {
        let (_, now) = readers(h, &r.member, m);
        let unread = now.iter().filter(|d| !r.reading.read_by.contains(d)).count();
        if unread > 0 {
            missing.push(Missing::ReadersUnread(unread));
            crate::upkeep::again(h, &r.member, &r.space);
        }
    }
    let earlier = earlier_members(h, &r.member, &r.space);
    let mut list = ListCheck {
        // (Every member a card names now, its account replaced, or a card named before: whose each is.)
        by_member: earlier.iter().chain(&members).chain(&superseded).chain(&own).map(|(d, id, _)| (*id, d.clone())).collect(),
        leaves: earlier.iter().chain(&members).chain(&superseded).chain(&own).map(|(_, id, leaf)| (*id, *leaf)).collect(),
        superseded: superseded.iter().map(|(_, id, _)| *id).collect(),
        listed: gov.roster.iter().cloned().collect(),
        owner: m.owner.clone(),
        acts: gov
            .counted
            .iter()
            .filter_map(|a| Some((sha2::Sha256::digest(a.get("id")?.as_str()?.as_bytes()).into(), craftworks_gov::entry_move(a)?)))
            .collect(),
        // (An account the writers bag names unread: its acts are a missing input — what names one waits.)
        short: missing.contains(&Missing::AccountNamedUnread),
        ..ListCheck::default()
    };
    // …and the members BOUND BY THEIR ADDS (#68): taken only where no card names them (`ListCheck::bind`, the page's too).
    let mut bound_here: Vec<[u8; 32]> = Vec::new();
    for (d, id, leaf, current) in bound(r, &data_keys) {
        list.bind(&d, id, leaf, current);
        bound_here.push(id);
    }
    // THE OPERATIONS (`ops_read`): one stored as a file is read once, then kept here by its key.
    let OpsRead { ops, to_read, unread } = ops_read(r.reading.rows_each("pub-keyops"), &|k| h.get_secret(&crate::upkeep::keys_round::file_op_key(k)).filter(|o| !o.is_empty()), &r.files_unread);
    if !to_read.is_empty() {
        return Err(to_read);
    }
    // (Each by whose feeds name it: one named only by accounts not waited for any more is left aside — `held_up`.)
    let over = crate::held_up::Over::of(h, &r.member, &r.space);
    let of = |w: &[u8; 32]| r.reading.writer_dids().iter().find(|(n, _)| n == w).map_or_else(|| identity::hex(w), |(_, d)| d.clone());
    let unread_by: Vec<std::collections::BTreeSet<String>> = unread.values().map(|ws| ws.iter().map(of).collect()).collect();
    let short = unread_by.iter().filter(|ws| !ws.iter().all(|d| over.is(&list, d))).count();
    if short > 0 {
        missing.push(Missing::OpsUnread(short));
    }
    let unread_by = unread_by.into_iter().flatten().collect();
    // (Each account's LATEST act letting it in / putting it out: what an add or a removal names.)
    let acts = |inn: bool| -> BTreeMap<String, [u8; 32]> {
        gov.counted
            .iter()
            .filter_map(|a| match craftworks_gov::entry_move(a)? {
                (i, did) if i == inn => Some((did, <[u8; 32]>::from(sha2::Sha256::digest(a.get("id")?.as_str()?.as_bytes())))),
                _ => None,
            })
            .collect()
    };
    let (ins, outs) = (acts(true), acts(false));
    // (Each put-out account's REMOVER: who wrote the latest act putting it out.)
    let mut removers = BTreeMap::new();
    for a in &gov.counted {
        if let (Some((false, did)), Some(by)) = (craftworks_gov::entry_move(a), a.get("by").and_then(|b| b.as_str())) {
            removers.insert(did, by.to_string());
        }
    }
    // (Each put-out account's latest act putting it out: its time.)
    let mut removed_at = BTreeMap::new();
    for a in &gov.counted {
        if let (Some((false, did)), Some(at)) = (craftworks_gov::entry_move(a), a.get("at").and_then(|x| x.as_f64())) {
            removed_at.insert(did, at.max(0.0) as u64);
        }
    }
    let members = named_now(members, &superseded);
    Ok(SpacePicture { list, members, own, superseded, data_keys, values, ops, ins, outs, removers, removed_at, now_ms, bound: bound_here, unread_by, missing })
}

// ---- THE ACCOUNT's PICTURE ----

/// THE ACCOUNT's DEVICES CREDENTIALS from its reads (`account::devices_step` / `device_creds`, the page's too): `Err` —
/// none read (the round stops, saying why).
pub(crate) fn account_devices(did: &[u8; 32], log: &craftworks_idlog_contract::Log, card_creds: &[Vec<u8>], marked: bool, contract: Option<Option<&[Vec<u8>]>>) -> Result<Vec<Vec<u8>>, Missing> {
    if let craftworks_account::DevicesStep::Done { unread: Some(why), devices } = craftworks_account::devices_step(did, Some(log), Some((card_creds, marked)), contract) {
        if devices.is_empty() {
            return Err(Missing::DevicesUnread(why));
        }
    }
    Ok(craftworks_account::device_creds(did, log, contract.flatten(), card_creds).0.to_vec())
}

/// The account's TREE PICTURE: its check (the devices list — current and ever — the root's makers, each device's
/// signed leaf), the channel's operations, the rows it holds, and what it misses.
pub struct AccountPicture {
    pub check: AccountCheck,
    pub ops: Vec<Vec<u8>>,
    pub leaves: BTreeMap<[u8; 32], [u8; 32]>,
    pub current: Vec<[u8; 32]>,
    /// The channel's row keys other than its leaves (`o/…`, `g/…`, `m/…`).
    pub have: Vec<String>,
    missing: Vec<Missing>,
}
impl AccountPicture {
    pub fn whole(&self) -> Whole {
        judge(self.missing.clone())
    }
    /// What the round found short beside the picture's own reads (a set's copy behind — `account_round`).
    pub(crate) fn short_of(&mut self, m: Missing) {
        self.missing.push(m);
    }
}
/// What a picture's contract was last READ at here (its seq), per member: a later read behind it is SHORT.
const SEEN: &[u8] = b"identity_picture/seen/";
fn seen_key(member: &[u8; 32], id: &[u8; 32]) -> Vec<u8> {
    [SEEN, &member[..], &id[..]].concat()
}
/// A PICTURE SHORT OF A COPY BEHIND (`StateBehind`, `OwnSignedUnread`) IS SETTLED BY A READ, NOT A WAIT (G2c 3b): the
/// round reads exactly that contract again AT ONCE — in the same request when a page asked (`Decide`: with a page open
/// the door hands the read to the page, and the request's answer names it, `wanted`), at the same wake-up otherwise —
/// never "not ready" for staleness the node can resolve. ONCE A DECIDE OR A WAKE-UP for a group (`scope`): a read that
/// comes back behind again (a step signed whose write has not landed) waits on what changes it (its write's answer, a
/// change of the contract, the next `Decide` or wake-up), so the rounds never chase it read after read. (Live
/// k95-long-tree on 16c3391, 11-29: the account's picture short of its own channel read at seq 7 below seq 77 its
/// identity signed — the copy let go, the round begun again only at the NEXT wake-up; every `Decide` of the write's 30
/// was answered "short".) `false`: already read again this time — wait.
pub(crate) fn reread<H: Host>(h: &mut H, member: &[u8; 32], scope: &[u8; 32]) -> bool {
    #[cfg(test)]
    if NO_REREAD.with(|f| f.get()) {
        return false;
    }
    let key = [REREAD, &member[..], &scope[..]].concat();
    let at = [identity::upkeep_decides(h).to_le_bytes(), identity::upkeep_wakeups(h).to_le_bytes()].concat();
    if h.get_secret(&key).as_deref() == Some(&at[..]) {
        return false;
    }
    h.set_secret(&key, &at);
    true
}
const REREAD: &[u8] = b"identity_picture/reread/";
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (G2c 3b): no read again at once — a short picture of a stale copy waits for the next
    /// wake-up's round, as on 16c3391.
    pub(crate) static NO_REREAD: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// A SPACE's picture short of a stale copy: its round run again at once (`upkeep::again`, `reread`'s bound), else marked
/// for the next pass.
pub(crate) fn stale_again<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32]) {
    if reread(h, member, space) {
        crate::upkeep::again(h, member, space);
    } else {
        crate::upkeep::mark(h, vec![(*member, *space)]);
    }
}

/// The seq of `id` this member's pictures last read (0: none) — the sim's I-v.
#[cfg(test)]
pub(crate) fn seen_seq<H: Host>(h: &H, member: &[u8; 32], id: &[u8; 32]) -> u64 {
    last_seen(h, member, id)
}
/// THE LAST STEP KNOWN HERE of the tail `id`: read by this member's rounds, or signed by its identity (0: none).
pub(crate) fn last_known<H: Host>(h: &H, member: &[u8; 32], id: &[u8; 32], params: &[u8]) -> u64 {
    last_seen(h, member, id).max(identity::signed_seq(h, params).unwrap_or(0))
}
pub(crate) fn last_seen<H: Host>(h: &H, member: &[u8; 32], id: &[u8; 32]) -> u64 {
    h.get_secret(&seen_key(member, id)).and_then(|b| b.try_into().ok()).map(u64::from_le_bytes).unwrap_or(0)
}
/// A STATE BEHIND ONE ALREADY READ (a tail's seq only grows): `Some(Missing)`; else the read recorded.
fn behind<H: Host>(h: &mut H, member: &[u8; 32], id: &[u8; 32], seq: u64) -> Option<Missing> {
    let seen = last_seen(h, member, id);
    if seq < seen {
        return Some(Missing::StateBehind { read: seq, seen });
    }
    if seq > seen {
        h.set_secret(&seen_key(member, id), &seq.to_le_bytes());
    }
    None
}

/// A FEED OF THIS NODE's READ BELOW A STEP THIS NODE WROTE (`LANDING`, its one write path's record): `Some(Missing)` —
/// decided on, its write would go past its own step on a base without it. Whose step: THIS NODE's only — a page's step
/// is the page's write, checked by the page's own `landed`; the node tracks none of it (G2c collapse P5). Short:
///   - an UPDATE sent, not answered: until its answer (unanswered past `WRITE_OUT` wake-ups: let go, as the door lets an
///     unanswered request go);
///   - an UPDATE answered: until X read after it says whether it landed (`landing_read`: landed — read; not landed —
///     built again on what the network has). No let-go: the next read decides;
///   - a PUT (a new tail — no step before it, so nothing to land on): `WRITE_OUT` wake-ups of reads that do not hold it,
///     then let go — THE PUT's LET-GO, all that covers a PUT whose read never shows it (a delegate's PUT is stored, not
///     hosted: live k68-erase on fy, a feed the node made read NOT THERE and written again, refused `WouldFork`).
fn own_signed_unread<H: Host>(h: &mut H, id: &[u8; 32], seq: u64) -> Option<Missing> {
    let key = [LANDING, &id[..]].concat();
    let l = h.get_secret(&key).and_then(|v| Landing::parse(&v))?;
    if seq >= l.step {
        // (Read at or past its own step: a PUT's or an unanswered UPDATE's record done; an answered one is `landing_read`'s.)
        if l.kind != ANSWERED {
            h.set_secret(&key, &[]);
        }
        return None;
    }
    let w = identity::upkeep_wakeups(h);
    let short = match l.kind {
        ANSWERED => true,
        _ => w < l.at + WRITE_OUT,
    };
    if !short {
        h.set_secret(&key, &[]);
        let what = if l.kind == PUT { "its PUT's let-go: a new tail's read never held it" } else { "its UPDATE unanswered" };
        identity::upkeep_trace(h, &[format!("landing: {} step {} let go after {WRITE_OUT} wake-ups — {what}", identity::hex(&id[..4]), l.step)]);
        return None;
    }
    Some(Missing::OwnSignedUnread { read: seq, signed: l.step })
}

/// A WRITE's ANSWER (`node::put`/`updated`): `true` when it answers THIS NODE's write of a tail (its `LANDING` record —
/// the one write path's): the rounds that read that tail run again (`node::written_out`) — a picture short on it
/// (`own_signed_unread`) waits on this answer, no change of a contract (G2c sim, self-enter seed 633 at 1000 seeds,
/// 11-28: C's round read its own feed with its write already landed and its answer not yet in, and nothing ran it
/// again). (12-22, the G2c collapse P5b: the sent-unanswered record `WRITING` — the same fact as `LANDING`'s, kept
/// twice — removed.)
pub(crate) fn written<H: Host>(h: &mut H, id: &[u8; 32], ok: bool) -> bool {
    let Some(_l) = h.get_secret(&[LANDING, &id[..]].concat()).and_then(|v| Landing::parse(&v)) else { return false };
    if ok {
        // (ANSWERED IS NOT LANDED — `tail::landed`, the page's rule: the step is never taken as SEEN by its answer; X read
        // after it says whether it landed — `landing_read`. Before (one write path's duplicate): seen at the answer, a
        // read of X without it was "behind" for good — sim device-joins seed 22: A's channel step 9 refused as not next
        // (its step 8 delivered after it), answered, never in X; A waited on it to rest.)
        #[cfg(test)]
        if NO_LANDED.with(|f| f.get()) || std::env::var("SIM_NO_LANDED").is_ok() {
            let _ = behind(h, &_l.member, id, _l.step);
        }
    }
    let _ = ok;
    true
}

/// THIS NODE's WRITE OF A TAIL — the one write path, `write::signed_with`: kind (an UPDATE sent, answered; a PUT), the
/// wake-up it was made at, the step, `(member, params)`. Read by `own_signed_unread`, decided by `landing_read`.
const LANDING: &[u8] = b"identity_picture/landing/";
/// The wake-ups a PUT, or an UPDATE never answered, is waited on (`own_signed_unread`) before its let-go.
pub const WRITE_OUT: u64 = 10;
const SENT: u8 = 0;
const ANSWERED: u8 = 1;
const PUT: u8 = 2;
/// `[kind][at: u64][this node's step: the fork guard's `seq ‖ value hash` as it signed it, 40 B][member: 32 B][params]`.
struct Landing {
    kind: u8,
    at: u64,
    step: u64,
    mine: Vec<u8>,
    #[cfg_attr(not(test), allow(dead_code))]
    member: [u8; 32],
    params: Vec<u8>,
}
impl Landing {
    fn parse(v: &[u8]) -> Option<Landing> {
        (v.len() > 81).then(|| Landing { kind: v[0], at: u64::from_le_bytes(v[1..9].try_into().expect("8")), step: u64::from_le_bytes(v[9..17].try_into().expect("8")), mine: v[9..49].to_vec(), member: v[49..81].try_into().expect("32"), params: v[81..].to_vec() })
    }
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (the node before): an answered step taken as SEEN, never checked against X — waited on.
    pub(crate) static NO_LANDED: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
pub(crate) fn landing<H: Host>(h: &mut H, member: &[u8; 32], params: &[u8], id: &[u8; 32], update: bool) {
    // (Called once its step is signed: the fork guard holds it.)
    let Some(mine) = identity::signed_summary(h, params).filter(|m| m.len() >= 40) else { return };
    let at = identity::upkeep_wakeups(h);
    let kind = if update { SENT } else { PUT };
    h.set_secret(&[LANDING, &id[..]].concat(), &[&[kind][..], &at.to_le_bytes(), &mine[..40], &member[..], params].concat());
}
/// AN UPDATE ANSWERED (`node::updated`, taken or refused): X's copy let go — the next read of it is the network's, after
/// the answer — and its step checked there (`landing_read`).
pub(crate) fn update_answered<H: Host>(h: &mut H, id: &[u8; 32]) {
    let key = [LANDING, &id[..]].concat();
    let Some(mut v) = h.get_secret(&key).filter(|v| Landing::parse(v).is_some_and(|l| l.kind == SENT)) else { return };
    v[0] = ANSWERED;
    h.set_secret(&key, &v);
    crate::door::written(h, id);
}
/// A READ OF X AFTER THIS NODE's UPDATE OF IT WAS ANSWERED (`node::answered`): DID ITS STEP LAND — `data::tail_landed`,
/// `tail::landed` (the page's `tail_landed`): this node's step of X (the fork guard's `seq ‖ value hash` as signed) against
/// what the network answered. Decided either way, the record goes: NOT LANDED — the round builds again on what the
/// network has (its write goes past the step, the identity's fork guard's skip); landed — read. Not known: the next read.
pub(crate) fn landing_read<H: Host>(h: &mut H, id: &[u8; 32], state: Option<&[u8]>) {
    // (`SIM_NO_LANDED`: the negative control in the sim — device-joins seed 22.)
    #[cfg(test)]
    if NO_LANDED.with(|f| f.get()) || std::env::var("SIM_NO_LANDED").is_ok() {
        return;
    }
    let key = [LANDING, &id[..]].concat();
    let Some(l) = h.get_secret(&key).and_then(|v| Landing::parse(&v)).filter(|l| l.kind == ANSWERED) else { return };
    match craftworks_data::tail_landed(&l.params, &l.mine, state) {
        Some(false) => {
            h.set_secret(&key, &[]);
            identity::upkeep_trace(h, &[format!("landed: {} step {} answered, not in X as read after — built again on what the network has", identity::hex(&id[..4]), l.step)]);
        }
        Some(true) => {
            h.set_secret(&key, &[]);
        }
        None => {}
    }
}

/// THE ACCOUNT's PICTURE BUILT (was `account_round::step`'s gathering, account_round.rs:331–355 at 9c4a8f7, and its own
/// completeness test `whole = waiting == 0`): from the devices credentials and the channel `ch` read at `seq`, its rows.
#[allow(clippy::too_many_arguments)]
/// `grown`: the account's OTHER inputs, each with a measure that only GROWS (the key log's events, the card's step, the
/// devices list's credentials — a UNION, never taken from): one read below what this node already read is a STALE copy,
/// as a channel behind is — let go and read again (`picture::reread`), never judged by. (G2c 3a.2, sim `device-joins`
/// seed 72: a devices list answered from before B's credential, after one holding it, put B out — the node removed a
/// current device.)
#[allow(clippy::too_many_arguments)]
pub(crate) fn account<H: Host>(h: &mut H, member: &[u8; 32], did: &[u8; 32], log: &craftworks_idlog_contract::Log, creds: &[Vec<u8>], ch: &[u8; 32], params: &[u8], seq: u64, rows: &BTreeMap<Vec<u8>, Vec<u8>>, grown: &[([u8; 32], u64)]) -> AccountPicture {
    let text = |k: &[u8]| String::from_utf8(k.to_vec()).ok();
    let current = craftworks_account::device_members(did, log, creds);
    let ever = craftworks_account::device_members_ever(did, log, creds);
    let mut ops = Vec::new();
    let mut d_rows: Vec<(String, String)> = Vec::new();
    let mut have: Vec<String> = Vec::new();
    for (k, v) in rows {
        let (Some(k), Some(v)) = (text(k), text(v)) else { continue };
        if let Some(rest) = k.strip_prefix("o/") {
            if let Some(craftworks_rules::members::KeyopRow::Op(op)) = craftworks_rules::members::keyop_row(&v) {
                ops.push(op);
            }
            have.push(format!("o/{rest}"));
        } else if k.starts_with("d/") {
            d_rows.push((k, v));
        } else {
            have.push(k);
        }
    }
    // (The leaves and the root's makers: `groups::account_inputs`, the page's too.)
    let (leaf_list, writers) = craftworks_groups::account_inputs(&ops, &d_rows);
    let leaves: BTreeMap<[u8; 32], [u8; 32]> = leaf_list.into_iter().collect();
    let check = AccountCheck { current: current.clone(), ever, writers, leaves: leaves.iter().map(|(m, l)| (*m, *l)).collect() };
    let mut missing: Vec<Missing> = behind(h, member, ch, seq).into_iter().chain(own_signed_unread(h, ch, seq)).collect();
    // (EVIDENCE — VERSIONED COPIES: the channel's step read before, or signed here, read from its copy.)
    for m in &missing {
        if let Missing::StateBehind { seen: n, .. } | Missing::OwnSignedUnread { signed: n, .. } = m {
            crate::versioned::want(h, ch, params, Some(seq), *n, "the channel's step read or signed before");
        }
    }
    // (A STALE COPY LET GO: the door reads it anew at the next ask — `door::written`.)
    if !missing.is_empty() {
        crate::door::written(h, ch);
    }
    for (id, n) in grown {
        if let Some(m) = behind(h, member, id, *n) {
            crate::door::written(h, id);
            missing.push(m);
        }
    }
    AccountPicture { check, ops, leaves, current, have, missing }
}

// ---- WHAT THE ROUNDS LEARN, KEPT (moved from `keys_round`: the picture's inputs across rounds) ----

/// What this node LEARNED of a space's members (`member ‖ space` → `[(DID, member id, leaf, ms read)]`): the time only
/// orders the next reads (the longest ago first). (`KNOWN_BEFORE`: kept before with no time — read first.)
const KNOWN: &[u8] = b"identity_upkeep/beekem-known2/";
const KNOWN_BEFORE: &[u8] = b"identity_upkeep/beekem-known/";

/// A member learned: its DID, member id, leaf, and when its card was read.
pub(crate) type Known = (String, [u8; 32], [u8; 32], u64);
pub(crate) fn known<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> Vec<Known> {
    if let Some(k) = h.get_secret(&[KNOWN, &member[..], &space[..]].concat()).and_then(|b| bincode::deserialize(&b).ok()) {
        return k;
    }
    let before: Vec<(String, [u8; 32], [u8; 32])> = h.get_secret(&[KNOWN_BEFORE, &member[..], &space[..]].concat()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    before.into_iter().map(|(d, id, leaf)| (d, id, leaf, 0)).collect()
}
/// THE MEMBERS TO PLACE: the cards' as learned, never one its account REPLACED — a card read stale (from before its
/// account's rotation) names it still. Placed by it and retired as replaced, in turns, each a key change: ~50 in one
/// wake-up, the old member never out (12-23, live k87-three: fy's node held its account's card from before the removal).
/// The new member is placed by its own entry, or once its card is read.
pub(crate) fn named_now(members: Vec<Card>, superseded: &[Card]) -> Vec<Card> {
    #[cfg(test)]
    if STALE_CARD_PLACES.with(|f| f.get()) {
        return members;
    }
    members.into_iter().filter(|(_, id, _)| !superseded.iter().any(|s| s.1 == *id)).collect()
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (029a68d): a member a stale card names is placed though its account replaced it.
    pub(crate) static STALE_CARD_PLACES: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// The members their accounts REPLACED (K8.7), as learned from cards — KEPT (a card not read this round: its old member
/// still authors its history in every fresh merge). `(DID, member id, leaf)`, grow-only.
const SUPERSEDED: &[u8] = b"identity_keys/superseded/";
fn learn_superseded<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], read: &[(String, [u8; 32], [u8; 32])]) -> Vec<(String, [u8; 32], [u8; 32])> {
    let key = [SUPERSEDED, &member[..], &space[..]].concat();
    let mut all: Vec<(String, [u8; 32], [u8; 32])> = h.get_secret(&key).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let n = all.len();
    for x in read {
        if !all.iter().any(|k| k.1 == x.1) {
            all.push(x.clone());
        }
    }
    if all.len() != n {
        h.set_secret(&key, &bincode::serialize(&all).expect("a list encodes"));
    }
    all
}
/// Each member account's DATA KEYS as its key log named them (#68: what a binding beside an add is verified against) —
/// KEPT, grow-only (a key log not read this round still verifies a binding read now): `(DID, keys oldest first)`.
const DATA_KEYS: &[u8] = b"identity_keys/data_keys/";
fn learn_data_keys<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], read: &[(String, Vec<[u8; 32]>)]) -> Vec<(String, Vec<[u8; 32]>)> {
    let key = [DATA_KEYS, &member[..], &space[..]].concat();
    let mut all: Vec<(String, Vec<[u8; 32]>)> = h.get_secret(&key).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let before = all.clone();
    for (d, keys) in read {
        match all.iter_mut().find(|(x, _)| x == d) {
            // (A later read names every key its log ever named: the longer list, old ones kept.)
            Some((_, kept)) => {
                for k in keys {
                    if !kept.contains(k) {
                        kept.push(*k);
                    }
                }
                // (The head stays last: its order is the log's.)
                if let Some(head) = keys.last() {
                    kept.retain(|k| k != head);
                    kept.push(*head);
                }
            }
            None => all.push((d.clone(), keys.clone())),
        }
    }
    if all != before {
        h.set_secret(&key, &bincode::serialize(&all).expect("a list encodes"));
    }
    all
}
/// Each card's member VALUE as read (`{ cred, leaf }`, by member id) — KEPT, grow-only: what this node writes beside an
/// add it makes (#68), the card read in an earlier round.
const VALUES: &[u8] = b"identity_keys/values/";
fn learn_values<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], read: &[([u8; 32], Vec<u8>)]) -> Vec<([u8; 32], Vec<u8>)> {
    let key = [VALUES, &member[..], &space[..]].concat();
    let mut all: Vec<([u8; 32], Vec<u8>)> = h.get_secret(&key).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let n = all.len();
    for (id, v) in read {
        if !all.iter().any(|(x, _)| x == id) {
            all.push((*id, v.clone()));
        }
    }
    if all.len() != n {
        h.set_secret(&key, &bincode::serialize(&all).expect("a list encodes"));
    }
    all
}

/// What the key-operations feeds hold (`ops_read`).
struct OpsRead {
    ops: Vec<Vec<u8>>,
    /// Those stored as files and not held here yet: `(key, the row's reference)`.
    to_read: Vec<(String, String)>,
    /// Those whose file did not read this round, by key: the writers whose feeds name it.
    unread: BTreeMap<String, std::collections::BTreeSet<[u8; 32]>>,
}
/// THE OPERATIONS of `rows`, EACH WRITER's OWN (`Reading::rows_each`): an operation is judged by itself, whoever's row
/// holds it, and one several feeds hold is taken once. One in its row, or a large one stored as a FILE
/// (`members::keyop_row`): `held` here by its key, else read from any writer's reference to it (`file_io::FileRead`) —
/// `failed`: the keys whose files did not read this round.
fn ops_read(rows: Vec<(Vec<u8>, craftworks_feed::Row)>, held: &dyn Fn(&str) -> Option<Vec<u8>>, failed: &[String]) -> OpsRead {
    use craftworks_rules::members::{keyop_row, KeyopRow};
    let mut said: std::collections::BTreeSet<(Vec<u8>, Vec<u8>)> = Default::default();
    let mut taken: std::collections::BTreeSet<Vec<u8>> = Default::default();
    let mut out = OpsRead { ops: Vec::new(), to_read: Vec::new(), unread: BTreeMap::new() };
    for (k, row) in rows {
        if !said.insert((k.clone(), row.value.clone())) {
            continue;
        }
        let (Ok(k), Ok(v)) = (std::str::from_utf8(&k), std::str::from_utf8(&row.value)) else { continue };
        let op = match keyop_row(v) {
            Some(KeyopRow::Op(o)) => o,
            Some(KeyopRow::File(f)) => match held(k) {
                Some(o) => o,
                None if failed.iter().any(|x| x == k) => {
                    out.unread.entry(k.to_string()).or_default().insert(row.id.0);
                    continue;
                }
                None => {
                    out.to_read.push((k.to_string(), f.to_string()));
                    continue;
                }
            },
            None => continue,
        };
        if taken.insert(op.clone()) {
            out.ops.push(op);
        }
    }
    out
}

/// THE MEMBERS BOUND BY THEIR ADDS (#68): each `b/<member>` row of the key-operations feeds, verified against its
/// account's data keys as kept (`account::beekem_bound`) — `(DID, member id, leaf, current)`. A row whose account's key
/// log was never read here, or that does not verify, binds nobody — and stands in for no other writer's (`rows_each`).
fn bound(r: &Round, data_keys: &[(String, Vec<[u8; 32]>)]) -> Vec<(String, [u8; 32], [u8; 32], bool)> {
    let mut out = Vec::new();
    let mut said: std::collections::HashSet<(Vec<u8>, Vec<u8>)> = Default::default();
    for (k, row) in r.reading.rows_each("pub-keyops") {
        if !said.insert((k.clone(), row.value.clone())) {
            continue;
        }
        let Some(member) = std::str::from_utf8(&k).ok().and_then(craftworks_rules::members::binding_member) else { continue };
        let Some(did) = craftworks_account::beekem_binding_did(&row.value) else { continue };
        let name = craftworks_account::did(&did);
        let Some((_, keys)) = data_keys.iter().find(|(d, _)| *d == name) else { continue };
        if let Ok((id, leaf, current)) = craftworks_account::beekem_bound(&did, keys, &row.value) {
            if id == member {
                out.push((name, id, leaf, current));
            }
        }
    }
    out
}
pub(crate) fn learn<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], read: &[(String, [u8; 32], [u8; 32])], now_ms: u64) -> Vec<(String, [u8; 32], [u8; 32])> {
    let mut all = known(h, member, space);
    let mut earlier = earlier_members(h, member, space);
    let n = earlier.len();
    for (d, id, leaf) in read {
        let m = (d.clone(), *id, *leaf, now_ms);
        if let Some(at) = all.iter().position(|k| k.0 == *d) {
            // (A card naming ANOTHER member now: the one it named before kept — whose it is, for every fresh merge of
            // its history and to take it out: 10-28 review, a kicked member's card rewritten left its add waiting.)
            if all[at].1 != *id && !earlier.iter().any(|e| e.1 == all[at].1) {
                earlier.push((all[at].0.clone(), all[at].1, all[at].2));
            }
            all[at] = m;
        } else {
            all.push(m);
        }
    }
    h.set_secret(&[KNOWN, &member[..], &space[..]].concat(), &bincode::serialize(&all).expect("a list encodes"));
    if earlier.len() != n {
        h.set_secret(&[EARLIER, &member[..], &space[..]].concat(), &bincode::serialize(&earlier).expect("a list encodes"));
    }
    all.into_iter().map(|(d, id, leaf, _)| (d, id, leaf)).collect()
}
/// The members a card NAMED BEFORE (`learn`): `(DID, member id, leaf)`, grow-only.
const EARLIER: &[u8] = b"identity_keys/earlier/";
pub(crate) fn earlier_members<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> Vec<(String, [u8; 32], [u8; 32])> {
    h.get_secret(&[EARLIER, &member[..], &space[..]].concat()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}

/// Each account's INBOX key as its card names it (FOUNDATION (f): where the node's history answer is sealed) — KEPT, the
/// newest read replacing what was: `(DID, key)`.
const INBOX_KEYS: &[u8] = b"identity_keys/inbox/";
/// The inbox keys KEPT for a space (what its rounds learned from cards).
pub(crate) fn inbox_keys_kept<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> Vec<(String, [u8; 32])> {
    h.get_secret(&[INBOX_KEYS, &member[..], &space[..]].concat()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
pub(crate) fn learn_inbox_keys<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], read: &[(String, [u8; 32])]) -> Vec<(String, [u8; 32])> {
    let key = [INBOX_KEYS, &member[..], &space[..]].concat();
    let mut all: Vec<(String, [u8; 32])> = h.get_secret(&key).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let before = all.clone();
    for (d, k) in read {
        all.retain(|(x, _)| x != d);
        all.push((d.clone(), *k));
    }
    if all != before {
        h.set_secret(&key, &bincode::serialize(&all).expect("a list encodes"));
    }
    all
}

#[cfg(test)]
mod tests {
    use super::*;

    /// ANSWERED IS NOT LANDED (`tail::landed`, the page's rule; ONE WRITE PATH — sim device-joins seed 22: A's channel
    /// step 9 refused as not next, answered, never in X; A waited on it to rest): this node's UPDATE of its feed answered,
    /// X read after it BELOW the step — not waited on, built again (`own_signed_unread` lets it go). CONTROLS: X read AT
    /// the step — landed, its mark cleared; no answer yet — waited on; NEGATIVE CONTROL (`NO_LANDED`, the node before):
    /// waited on as unread.
    #[test]
    fn an_answered_step_absent_from_x_as_read_after_is_built_again() {
        use crate::follow_tests::{Feed, SPACE};
        let name = crate::table::table_name(&SPACE, "pub-keyops");
        let feed = |n: usize| {
            let mut f = Feed::new(&ed25519_dalek::SigningKey::from_bytes(&[0x42; 32]), &name, &name, &[]);
            f.o.public = true;
            for i in 0..n {
                f.put(&format!("k{i}"), "v");
            }
            f
        };
        let (f2, f3) = (feed(2), feed(3));
        let (params, id, member) = (f3.o.params.clone(), f3.o.id_bytes(), [1u8; 32]);
        let run = |answered: bool, control: bool, read: &Feed| {
            let mut h = crate::testhost::Map::default();
            let p = craftec_register_contract::wire::Params::parse(&params).expect("params");
            h.set_secret(&[identity::GUARD, &p.hash[..]].concat(), &[&3u64.to_le_bytes()[..], &f3.o.writer.body().hash()[..]].concat());
            landing(&mut h, &member, &params, &id, true);
            if answered {
                update_answered(&mut h, &id);
            }
            NO_LANDED.with(|f| f.set(control));
            landing_read(&mut h, &id, Some(&read.o.state()));
            NO_LANDED.with(|f| f.set(false));
            let cleared = h.get_secret(&[LANDING, &id[..]].concat()).is_none_or(|v| v.is_empty());
            (own_signed_unread(&mut h, &id, read.o.seq()).is_some(), cleared)
        };
        assert_eq!(run(true, false, &f2), (false, true), "answered, X read after it below the step: built again");
        assert_eq!(run(true, false, &f3), (false, true), "control: X read at the step — landed, nothing waited on");
        assert_eq!(run(false, false, &f2), (true, false), "control: not answered yet — waited on");
        assert_eq!(run(true, true, &f2), (true, false), "negative control (`NO_LANDED`): waited on as unread");
    }

    /// WHOSE STEP IS WAITED ON (G2c collapse P5 — the `WRITE_OUT` let-go of every signed step removed): this node's
    /// answered UPDATE — until X read after decides, NO let-go however many wake-ups; a PAGE's step (the fork guard past
    /// the read, no `landing` of this node's) — never; this node's PUT — `WRITE_OUT` wake-ups, then its let-go; an UPDATE
    /// never answered — `WRITE_OUT`, then let go. CONTROL: each read at its step — nothing waited on.
    #[test]
    fn only_this_nodes_own_write_is_waited_on_and_only_a_put_or_an_unanswered_update_is_let_go() {
        use crate::follow_tests::{Feed, SPACE};
        let name = crate::table::table_name(&SPACE, "pub-keyops");
        let mut f = Feed::new(&ed25519_dalek::SigningKey::from_bytes(&[0x42; 32]), &name, &name, &[]);
        f.o.public = true;
        for i in 0..3 {
            f.put(&format!("k{i}"), "v");
        }
        let (params, id, member) = (f.o.params.clone(), f.o.id_bytes(), [1u8; 32]);
        // `write`: None — a page's step (the guard at 3, no landing here); Some(update) — this node's, then `answered`.
        let waited = |write: Option<bool>, answered: bool, wakeups: u64, read: u64| {
            let mut h = crate::testhost::Map::default();
            let p = craftec_register_contract::wire::Params::parse(&params).expect("params");
            h.set_secret(&[identity::GUARD, &p.hash[..]].concat(), &[&3u64.to_le_bytes()[..], &f.o.writer.body().hash()[..]].concat());
            if let Some(update) = write {
                landing(&mut h, &member, &params, &id, update);
                if answered {
                    update_answered(&mut h, &id);
                }
            }
            h.set_secret(identity::UPKEEP_WAKEUPS, &wakeups.to_le_bytes());
            own_signed_unread(&mut h, &id, read).is_some()
        };
        assert!(waited(Some(true), true, 0, 2), "this node's answered UPDATE, X not read after: waited on");
        assert!(waited(Some(true), true, WRITE_OUT * 5, 2), "…and NOT let go by wake-ups: the next read decides (`landing_read`)");
        assert!(!waited(None, false, 0, 2), "a page's step: never waited on by the node");
        assert!(waited(Some(false), false, 0, 2), "this node's PUT read below it: waited on");
        assert!(!waited(Some(false), false, WRITE_OUT, 2), "…its let-go past `WRITE_OUT` wake-ups");
        assert!(waited(Some(true), false, WRITE_OUT - 1, 2), "an UPDATE unanswered: waited on");
        assert!(!waited(Some(true), false, WRITE_OUT, 2), "…let go past `WRITE_OUT`, as an unanswered request");
        assert!(!waited(Some(true), true, 0, 3) && !waited(Some(false), false, 0, 3), "control: read at its step — nothing waited on");
    }

    /// A CARD NAMING ANOTHER MEMBER NOW (a kicked member's card rewritten — 10-28 review): the one it named before KEPT,
    /// whose it is, for every fresh merge of its history and to take it out. CONTROL: the same member named again keeps
    /// nothing apart.
    #[test]
    fn a_member_a_card_named_before_is_kept() {
        let mut h = crate::testhost::Map::default();
        let (me, space) = ([1u8; 32], [2u8; 32]);
        learn(&mut h, &me, &space, &[("did:b".into(), [0xB1; 32], [0x11; 32])], 1);
        learn(&mut h, &me, &space, &[("did:b".into(), [0xB1; 32], [0x11; 32])], 2);
        assert!(earlier_members(&h, &me, &space).is_empty(), "control: the same member — nothing kept apart");
        let now = learn(&mut h, &me, &space, &[("did:b".into(), [0xB2; 32], [0x12; 32])], 3);
        assert_eq!(now, vec![("did:b".to_string(), [0xB2; 32], [0x12; 32])], "the card's member now");
        assert_eq!(earlier_members(&h, &me, &space), vec![("did:b".to_string(), [0xB1; 32], [0x11; 32])], "the one it named before, kept");
    }

    /// ONE JUDGE: whole only with nothing missing; a state behind one read before is short, the same or a later one is
    /// not (and moves what was seen). Per member.
    #[test]
    fn a_picture_is_whole_only_with_nothing_missing_and_never_behind_a_state_it_read() {
        assert!(matches!(judge(Vec::new()), Whole::Whole(_)));
        for m in [Missing::AccountNamedUnread, Missing::ListShort("x".into()), Missing::DevicesUnread("y".into()), Missing::StateBehind { read: 1, seen: 2 }] {
            assert!(matches!(judge(vec![m.clone()]), Whole::Short(_)), "{m:?} is short");
        }
        let mut h = crate::testhost::Map::default();
        let (me, id) = ([1u8; 32], [3u8; 32]);
        assert_eq!(behind(&mut h, &me, &id, 2), None, "first read");
        assert_eq!(behind(&mut h, &me, &id, 2), None, "the same state again");
        assert_eq!(behind(&mut h, &me, &id, 1), Some(Missing::StateBehind { read: 1, seen: 2 }), "behind");
        assert_eq!(behind(&mut h, &me, &id, 3), None, "later");
        assert_eq!(behind(&mut h, &me, &id, 2), Some(Missing::StateBehind { read: 2, seen: 3 }), "behind the later one");
        assert_eq!(behind(&mut h, &[9u8; 32], &id, 1), None, "another member's reads are its own");
    }

    /// THE ROTATION's GATE (keys.js `rotateDataNow`'s `stray`, now `decide::strays` — G2c phase 2): the devices the
    /// account's tree places that its devices list no longer holds. A tree placing A and B, B off the list: B. CONTROL: B
    /// on the list — none.
    #[test]
    fn strays_are_the_placed_devices_off_the_list() {
        use craftworks_groups::Group;
        let (a, b) = (Account::of(&[0xA1; 32]), Account::of(&[0xB1; 32]));
        let (ai, bi) = (a.id.0.to_bytes(), b.id.0.to_bytes());
        let did = [0x44; 32];
        let (mut g, _) = Group::create(&did, a.clone()).unwrap();
        g.add_member_raw(&bi, &b.leaf_key().to_bytes(), &[0; 32]).unwrap();
        let pic = |current: Vec<[u8; 32]>| AccountPicture { check: AccountCheck::default(), ops: Vec::new(), leaves: BTreeMap::new(), current, have: Vec::new(), missing: Vec::new() };
        let Whole::Whole(proof) = judge(Vec::new()) else { panic!("whole") };
        assert_eq!(crate::decide::strays(&mut g, &pic(vec![ai]), proof), vec![bi], "B placed, off the list: a stray");
        assert!(crate::decide::strays(&mut g, &pic(vec![ai, bi]), proof).is_empty(), "control: B on the list — none");
    }

    /// EACH WRITER's KEY OPERATIONS ARE READ (`ops_read`): another writer's row under an operation's key leaves the
    /// operation read, one two feeds hold is taken once, and a file is asked from every reference to it until it is held.
    #[test]
    fn a_key_operation_is_read_whoever_else_wrote_under_its_key() {
        let row = |w: u8, k: &str, v: &str| (k.as_bytes().to_vec(), craftworks_feed::Row { value: v.as_bytes().to_vec(), id: ([w; 32], 1) });
        let rows = || vec![row(1, "k1", "0a0b"), row(2, "k1", "0c"), row(3, "k1", "0a0b"), row(1, "k2", r#"{"file":{"key":"aa","root":"bb"}}"#), row(2, "k2", r#"{"file":{"key":"cc","root":"dd"}}"#), row(2, "k3", "no operation")];
        let none = |_: &str| None;
        let got = ops_read(rows(), &none, &[]);
        assert_eq!(got.ops, vec![vec![0x0a, 0x0b], vec![0x0c]]);
        assert_eq!((got.to_read.len(), got.unread.len()), (2, 0), "both references asked");
        let got = ops_read(rows(), &none, &["k2".into()]);
        assert_eq!((got.to_read.len(), got.unread.len()), (0, 1), "neither read: one operation missing");
        let got = ops_read(rows(), &|k: &str| (k == "k2").then(|| vec![9]), &["k2".into()]);
        assert_eq!((got.ops.len(), got.to_read.len(), got.unread.len()), (3, 0, 0), "held from the other's reference: not missing");
    }

    /// A NODE ENTERS BY ITSELF ONCE, AND NEVER AS A MEMBER ITS ACCOUNT REPLACED (`decide::enter` — fx 11-29, k90's run: a
    /// node whose member was superseded entered every second wake-up, an add and a key change each time). B listed, not
    /// placed in A's tree: it enters (CONTROL). Its own add of itself already on a feed: not again. Its member replaced:
    /// nothing.
    #[test]
    fn a_node_enters_by_itself_once_and_never_as_a_replaced_member() {
        use craftworks_groups::Group;
        let space = [0x5A; 32];
        let (a, b) = (Account::of(&[0xA1; 32]), Account::of(&[0xB1; 32]));
        let (bi, bl) = (b.id.0.to_bytes(), b.leaf_key().to_bytes());
        let (g0, root) = Group::create(&space, a.clone()).unwrap();
        let _ = g0;
        let pic = |ops: Vec<Vec<u8>>, superseded: bool| {
            let mut list = ListCheck { listed: vec!["did:a".into(), "did:b".into()], owner: "did:a".into(), ..ListCheck::default() };
            list.by_member.insert(a.id.0.to_bytes(), "did:a".into());
            list.by_member.insert(bi, "did:b".into());
            list.leaves.insert(a.id.0.to_bytes(), a.leaf_key().to_bytes());
            list.leaves.insert(bi, bl);
            if superseded {
                list.superseded.insert(bi);
            }
            SpacePicture { list, members: Vec::new(), own: vec![("did:b".into(), bi, bl)], superseded: Vec::new(), data_keys: Vec::new(), values: Vec::new(), ops, ins: BTreeMap::new(), outs: BTreeMap::new(), removers: BTreeMap::new(), removed_at: BTreeMap::new(), now_ms: 0, bound: Vec::new(), unread_by: Default::default(), missing: Vec::new() }
        };
        let tree = |p: &SpacePicture| {
            let mut g = Group::empty(&space, b.clone());
            g.merge_all(&p.ops, &p.list);
            g
        };
        let Whole::Whole(proof) = judge(Vec::new()) else { panic!("whole") };
        let p = pic(vec![root.clone()], false);
        let mut g = tree(&p);
        let entered = crate::decide::enter(&mut g, &p, proof, 0, [7; 32]).expect("enters");
        assert_eq!(entered.len(), 2, "control: B enters — its add, a key change");
        let own_add = entered[0].clone();
        assert_eq!(craftworks_groups::add_of(&own_add), Some((bi, bi)), "its add of itself");
        let p = pic(vec![root.clone(), own_add], false);
        let mut g = Group::empty(&space, b.clone());
        g.merge_all(&p.ops[..1], &p.list);
        assert!(crate::decide::enter(&mut g, &p, proof, 0, [8; 32]).is_err(), "its own add already on a feed: not again");
        // PUT OUT AND LET IN AGAIN, many times, each entry lost on its way to the others: it enters by the act that lets it
        // in now, once — whatever adds of itself by the acts before are on its feed. (45ae63c4: refused for good.)
        let act = |n: u8| [n; 32];
        let mut on_feed = vec![root.clone()];
        for n in 1..=12u8 {
            let mut p = pic(on_feed.clone(), false);
            p.ins.insert("did:b".into(), act(n));
            let fresh = || {
                let mut g = Group::empty(&space, b.clone());
                g.merge_all(std::slice::from_ref(&root), &p.list);
                g
            };
            assert!(n == 1 || crate::decide::enter(&mut fresh(), &p, proof, 1, [n; 32]).is_err(), "an operation waiting: not yet");
            let ops = crate::decide::enter(&mut fresh(), &p, proof, 0, [n; 32]).unwrap_or_else(|e| panic!("let in the {n}th time: {e}"));
            assert_eq!(craftworks_groups::add_act(&ops[0]), Some(act(n)), "by the act letting it in now");
            on_feed.push(ops[0].clone());
            p.ops = on_feed.clone();
            assert!(crate::decide::enter(&mut fresh(), &p, proof, 0, [99; 32]).is_err(), "once an act");
        }
        let p = pic(vec![root], true);
        let mut g = tree(&p);
        assert!(crate::decide::enter(&mut g, &p, proof, 0, [9; 32]).is_err(), "a replaced member enters nothing");
    }

    /// `Request::Decide` (G2c): answered `Decided` from the last round's state, the ask kept for the delegate (taken once:
    /// `upkeep_take_decide`) and the page's randomness stirred in. Refused with no session.
    #[test]
    fn a_decide_is_answered_and_kept_for_the_delegate_once() {
        use craftworks_identity::{Answer, Request};
        let mut h = crate::testhost::Map::default();
        let app = [9u8; 32];
        assert!(matches!(identity::serve(&mut h, Request::Decide { space: Some([5; 32]), stir: [1; 32], why: identity::DECIDE_WRITE }, app), Answer::Refused(_)), "no session: refused");
        let seed = [0x31u8; 32];
        identity::serve(&mut h, Request::Provision { seed, did: [0x44; 32], pin: "246810".into(), data: [0xD1; 32].to_vec() }, app);
        let member = ed25519_dalek::SigningKey::from_bytes(&seed).verifying_key().to_bytes();
        identity::upkeep_set_placed(&mut h, &member, Some([5; 32]), true);
        let a = identity::serve(&mut h, Request::Decide { space: Some([5; 32]), stir: [1; 32], why: identity::DECIDE_WRITE }, app);
        assert!(matches!(a, Answer::Decided { placed: true, writing: None, .. }), "{a:?}");
        assert_eq!(identity::upkeep_take_decide(&mut h), Some((member, Some([5; 32]), identity::DECIDE_WRITE)));
        assert_eq!(identity::upkeep_take_decide(&mut h), None, "taken once");
        assert!(identity::upkeep_random(&mut h).is_some(), "the page's randomness stirred in");
    }

    /// ONE DECIDER's DOOR TO THE RULES (G2c): no file of this crate but `decide.rs` calls a deciding rule of `groups`
    /// (`reconcile`, `due`, `put_out`, `mark`) — every one takes the picture's proof there. CONTROL: `decide.rs` does.
    #[test]
    fn only_decide_calls_the_deciding_rules() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
        let calls = [".reconcile(&", ".due(&", ".put_out(&", ".mark("];
        let hits = |src: &str| src.lines().filter(|l| !l.trim_start().starts_with("//") && calls.iter().any(|c| l.contains(c))).map(str::to_string).collect::<Vec<_>>();
        let mut in_decide = 0;
        for e in std::fs::read_dir(&dir).unwrap() {
            let p = e.unwrap().path();
            let name = p.file_name().unwrap().to_string_lossy().to_string();
            if !name.ends_with(".rs") || name.ends_with("_tests.rs") || name == "picture.rs" {
                continue;
            }
            let found = hits(&std::fs::read_to_string(&p).unwrap());
            if name == "decide.rs" {
                in_decide = found.len();
            } else {
                assert!(found.is_empty(), "{name} calls a deciding rule of groups itself: {found:?}");
            }
        }
        assert!(in_decide >= 4, "control: decide.rs calls them ({in_decide})");
    }
}