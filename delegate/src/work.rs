//! WORK LISTS (FOUNDATION §3 "Work lists", owner 12-22): background work as ITEMS on a shared list, done by any node
//! that can do them. One list per scope, a **Bag**:
//!
//! - the SPACE's (`list_address`: the space's sealed bag `work`) — an item sealed to the space's key at an epoch (a
//!   member's), or OPEN (`BAG_OPEN`, the space's own `bag-work-open` key: an asker not holding a key yet — a joiner's
//!   admit, a member's history ask — posts that way, as a joiner lists itself in the open writers bag);
//! - the ACCOUNT's (`account_list_address`), sealed to the account's own key (its data seed's): its devices' work;
//! - the PUBLIC one (`public_list_address`, a month's), open to anyone.
//!
//! An ITEM is `{kind, target, reads}` — the ids it reads — and its id the hash of those (`Item::id`): two nodes posting
//! the same work post the same bytes (a nonce from the id, the bag's grind from zero), one item. DONE is an entry
//! `{done: <item id>, result: <its result's id>}`: a node that reads it skips the item. TAKING needs no lock: each node
//! works the open items in the order `hash(its node id ‖ item id)` (`order`), within the period's cap; two doing one
//! item write the same result.
//!
//! FOLLOWING (`follow`): a node subscribes to the lists of its spaces and its account — one contract each; a list's
//! change is an ARRIVAL: its space run at once (`node::notified` → `marks`).

use crate::upkeep::{id_of, Io};
use craftworks_identity::{self as identity, Host};
use std::collections::BTreeMap;

/// The space list's bag name (`table::sealed_bag_address`).
pub const LIST: &str = "work";

/// AN ITEM: what to do (`kind`), to what (`target`), and the contracts it reads (`reads`) — plain GETs when taken.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Item {
    pub kind: String,
    pub target: String,
    pub reads: Vec<[u8; 32]>,
}

impl Item {
    pub fn new(kind: &str, target: &str, reads: &[[u8; 32]]) -> Item {
        let mut reads = reads.to_vec();
        reads.sort();
        reads.dedup();
        Item { kind: kind.to_string(), target: target.to_string(), reads }
    }
    /// ITS ID: the hash of kind, target and the ids it reads (sorted) — the same work, the same id, whoever posts it.
    pub fn id(&self) -> [u8; 32] {
        let mut h = blake3::Hasher::new_derive_key("craftworks 2026-12-22 work item");
        h.update(&(self.kind.len() as u32).to_le_bytes()).update(self.kind.as_bytes());
        h.update(&(self.target.len() as u32).to_le_bytes()).update(self.target.as_bytes());
        for r in &self.reads {
            h.update(r);
        }
        *h.finalize().as_bytes()
    }
    fn json(&self) -> serde_json::Value {
        serde_json::json!({ "kind": self.kind, "target": self.target, "reads": self.reads.iter().map(identity::hex).collect::<Vec<_>>() })
    }
}

/// An entry of a list: an item, the done of one, or AN ANSWER to one — what an asker asked for, sealed to its own inbox
/// key (`sealed`), so only `to` opens it. A history ask's done names the generations it handed (`gave`): a member's node
/// that holds one more below the ask's bound answers too (`Listed::covered`); any other work's names none.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Entry {
    Item(Item),
    Done { item: [u8; 32], result: [u8; 32], gave: Vec<u64> },
    Answer { item: [u8; 32], to: String, sealed: Vec<u8> },
}

impl Entry {
    fn json(&self) -> serde_json::Value {
        match self {
            Entry::Item(i) => i.json(),
            Entry::Done { item, result, gave } if gave.is_empty() => serde_json::json!({ "done": identity::hex(item), "result": identity::hex(result) }),
            Entry::Done { item, result, gave } => serde_json::json!({ "done": identity::hex(item), "result": identity::hex(result), "gave": gave }),
            Entry::Answer { item, to, sealed } => serde_json::json!({ "answer": identity::hex(item), "to": to, "sealed": identity::hex(sealed) }),
        }
    }
    /// Its id: an item's, or its done's (the item's id and its result).
    pub fn id(&self) -> [u8; 32] {
        match self {
            Entry::Item(i) => i.id(),
            Entry::Done { item, result, .. } => *blake3::Hasher::new_derive_key("craftworks 2026-12-22 work done").update(item).update(result).finalize().as_bytes(),
            Entry::Answer { item, to, sealed } => *blake3::Hasher::new_derive_key("craftworks 2026-12-23 work answer").update(item).update(to.as_bytes()).update(sealed).finalize().as_bytes(),
        }
    }
    pub fn parse(v: &serde_json::Value) -> Option<Entry> {
        if let Some(d) = v["done"].as_str() {
            return Some(Entry::Done { item: identity::unhex32(d)?, result: identity::unhex32(v["result"].as_str()?)?, gave: v["gave"].as_array().map(|g| g.iter().filter_map(|x| x.as_u64()).collect()).unwrap_or_default() });
        }
        if let Some(a) = v["answer"].as_str() {
            return Some(Entry::Answer { item: identity::unhex32(a)?, to: v["to"].as_str()?.to_string(), sealed: identity::unhex(v["sealed"].as_str()?)? });
        }
        let reads = v["reads"].as_array()?.iter().map(|r| r.as_str().and_then(identity::unhex32)).collect::<Option<Vec<_>>>()?;
        Some(Entry::Item(Item::new(v["kind"].as_str()?, v["target"].as_str()?, &reads)))
    }
}

/// HOW an entry is sealed: at a space's epoch (a member's), open (the space's own key — an asker's), or to an account.
#[derive(Debug, Clone, Copy)]
pub enum Seal<'a> {
    Epoch(u64, &'a [u8; 32]),
    Open(&'a [u8; 32]),
    Account(&'a [u8; 32]),
    Public,
}

fn open_key(space: &[u8; 32]) -> [u8; 32] {
    identity::space_table_key(space, "bag-work-open")
}
fn epoch_key(secret: &[u8; 32]) -> [u8; 32] {
    identity::epoch_table_key(secret, "bag-work")
}
fn account_key(data_seed: &[u8; 32]) -> [u8; 32] {
    blake3::derive_key("craftworks 2026-12-22 account work list key", data_seed)
}
fn public_key() -> [u8; 32] {
    blake3::derive_key("craftworks 2026-12-22 public work list key", b"public")
}

/// AN ENTRY SEALED for its list: the same bytes whoever seals it (its nonce from its id) — so the same work posted twice
/// is one item.
pub fn seal(e: &Entry, how: Seal) -> Vec<u8> {
    let nonce: [u8; 12] = blake3::Hasher::new_derive_key("craftworks 2026-12-22 work nonce").update(&e.id()).finalize().as_bytes()[..12].try_into().expect("12 bytes");
    let plain = e.json().to_string();
    let (key, epoch) = match how {
        Seal::Epoch(epoch, secret) => (epoch_key(secret), epoch as u32),
        Seal::Open(space) => (open_key(space), identity::BAG_OPEN),
        Seal::Account(data_seed) => (account_key(data_seed), identity::BAG_OPEN),
        Seal::Public => (public_key(), identity::BAG_OPEN),
    };
    identity::bag_seal(&key, epoch, plain.as_bytes(), nonce)
}

/// The KEYS a reader opens a list's entries with.
pub enum Keys<'a> {
    Space(&'a [u8; 32], &'a [(u64, [u8; 32])]),
    Account(&'a [u8; 32]),
    Public,
}
fn open(keys: &Keys, item: &[u8]) -> Option<Entry> {
    let epoch = identity::bag_item_epoch(item)?;
    let key = match keys {
        Keys::Space(space, _) if epoch == identity::BAG_OPEN => open_key(space),
        Keys::Space(_, epochs) => epoch_key(&epochs.iter().find(|(e, _)| *e == epoch as u64)?.1),
        Keys::Account(seed) => account_key(seed),
        Keys::Public => public_key(),
    };
    Entry::parse(&serde_json::from_slice(&identity::bag_open(&key, item)?).ok()?)
}

/// WHY an entry did not open with `keys` (said, never dropped unsaid).
fn unopened_why(keys: &Keys, item: &[u8]) -> String {
    let Some(epoch) = identity::bag_item_epoch(item) else { return "not a sealed entry".to_string() };
    match keys {
        Keys::Space(_, _) if epoch == identity::BAG_OPEN => "open-sealed, and the space's open key does not open it".to_string(),
        Keys::Space(_, epochs) if !epochs.iter().any(|(e, _)| *e == epoch as u64) => format!("sealed at epoch {epoch}, whose key is not held here ({} held)", epochs.len()),
        Keys::Space(..) => format!("sealed at epoch {epoch}: its key here does not open it, or it is not an entry"),
        Keys::Account(_) | Keys::Public => format!("sealed at {epoch}: this list's key does not open it, or it is not an entry"),
    }
}

/// A LIST AS READ: its open items (no done names them) by id, and the done ones with their results.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct Listed {
    pub open: BTreeMap<[u8; 32], Item>,
    pub done: BTreeMap<[u8; 32], [u8; 32]>,
    /// The done ones themselves, and the generations their dones say they handed (a history ask's).
    pub closed: BTreeMap<[u8; 32], Item>,
    pub gave: BTreeMap<[u8; 32], std::collections::BTreeSet<u64>>,
    /// The answers: `(entry id, whom to, sealed)`.
    pub answers: Vec<([u8; 32], String, Vec<u8>)>,
    /// The entries that did NOT open here, each with why (never dropped unsaid — k88 on 9e709b2, 12-23: B's ask on the
    /// list read by A's node three times, and nothing said of it).
    pub unopened: Vec<String>,
    /// Entries sealed at an epoch not held here: dones may be among them, so an item that looks open may be closed.
    pub unread: bool,
}

impl Listed {
    /// Whether the history ask `id` (its bound `below`) is ANSWERED for a member holding `held`: a done names it, and what
    /// was handed has every generation `held` has below the bound. One that holds more answers too: an answer from a node
    /// that joined late, or one behind, closed the ask for the members who held the rest (12-23, sim `enter`).
    pub fn covered(&self, id: &[u8; 32], below: u64, held: &[(u64, [u8; 32])]) -> bool {
        #[cfg(test)]
        if ANY_DONE.with(|f| f.get()) {
            return self.done.contains_key(id);
        }
        self.done.contains_key(id) && held.iter().filter(|(e, _)| *e < below).all(|(e, _)| self.gave.get(id).is_none_or(|g| g.contains(e)))
    }
}

/// A list's STATE read (`address`, the bag's): every entry that opens with `keys` — what does not open is not this
/// reader's (skipped).
pub fn read(address: &[u8; 32], state: &[u8], keys: &Keys) -> Listed {
    let mut l = Listed::default();
    let Some(items) = craftworks_bag_contract::read(address, state) else {
        l.unopened.push("the copy is not this list's bag state".to_string());
        return l;
    };
    for it in items {
        let payload = craftworks_bag_contract::payload(&it);
        match open(keys, payload) {
            Some(Entry::Item(i)) => {
                l.open.insert(i.id(), i);
            }
            Some(Entry::Done { item, result, gave }) => {
                l.done.insert(item, result);
                if !gave.is_empty() {
                    l.gave.entry(item).or_default().extend(gave);
                }
            }
            Some(e @ Entry::Answer { .. }) => {
                let id = e.id();
                if let Entry::Answer { to, sealed, .. } = e {
                    l.answers.push((id, to, sealed));
                }
            }
            None => {
                l.unread |= matches!(keys, Keys::Space(_, held) if identity::bag_item_epoch(payload).is_some_and(|e| e != identity::BAG_OPEN && !held.iter().any(|(x, _)| *x == e as u64)));
                l.unopened.push(unopened_why(keys, payload));
            }
        }
    }
    (l.closed, l.open) = std::mem::take(&mut l.open).into_iter().partition(|(id, _)| l.done.contains_key(id));
    l
}

/// THE ORDER this node takes open items in: by `hash(node ‖ item id)` — different nodes start on different items.
pub fn order(node: &[u8; 32], listed: &Listed) -> Vec<([u8; 32], Item)> {
    let rank = |id: &[u8; 32]| *blake3::Hasher::new_derive_key("craftworks 2026-12-22 work order").update(node).update(id).finalize().as_bytes();
    let mut v: Vec<([u8; 32], Item)> = listed.open.iter().map(|(id, i)| (*id, i.clone())).collect();
    v.sort_by_key(|(id, _)| rank(id));
    v
}

/// THE WRITE posting `e` to the list at `address` (a PUT of the bag's item — the door reads the bag first where it does
/// not hold it, `door::hold_first`).
pub fn post(address: &[u8; 32], e: &Entry, how: Seal) -> Io {
    let item = craftworks_account::bags::grind(address, &seal(e, how));
    Io::Put { code: crate::upkeep::Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(address, &[item]) }
}

/// Several entries in ONE write (one PUT, one operation against the cap): the bag unions them.
pub fn post_all(address: &[u8; 32], es: &[Entry], how: Seal) -> Io {
    let items: Vec<Vec<u8>> = es.iter().map(|e| craftworks_account::bags::grind(address, &seal(e, how))).collect();
    Io::Put { code: crate::upkeep::Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(address, &items) }
}
/// EVERY WRITE INTO THE LIST at `address` among `io` MADE ONE (one PUT, one operation): the bag unions their items.
pub fn one_put(address: &[u8; 32], io: Vec<Io>) -> Vec<Io> {
    let (mut items, mut out, mut at) = (Vec::new(), Vec::new(), None);
    for x in io {
        match x {
            Io::Put { code: crate::upkeep::Code::Bag, params, state } if params.as_slice() == address.as_slice() => {
                at.get_or_insert(out.len());
                items.extend(craftworks_bag_contract::read(address, &state).unwrap_or_default());
            }
            x => out.push(x),
        }
    }
    if let Some(at) = at {
        items.sort();
        items.dedup();
        out.insert(at, Io::Put { code: crate::upkeep::Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(address, &items) });
    }
    out
}
/// THE TAKING ORDER of an item at a node: `hash(node ‖ item)` — different nodes start on different items.
pub fn rank(node: &[u8; 32], id: &[u8; 32]) -> [u8; 32] {
    *blake3::Hasher::new_derive_key("craftworks 2026-12-22 work order").update(node).update(id).finalize().as_bytes()
}
/// Whether `id` is a list this node follows.
pub fn is_list<H: Host>(h: &H, id: &[u8; 32]) -> bool {
    lists(h).iter().any(|(_, s, x)| s.is_some() && x == id)
}
/// Whether `space` is one of `m`'s mandated spaces (its list followed here).
pub fn is_space<H: Host>(h: &H, m: &[u8; 32], space: &[u8; 32]) -> bool {
    lists(h).iter().any(|(x, s, _)| x == m && s.as_ref() == Some(space))
}
/// What a space's list held when last read here (`taken`): its open items' ids and its done ids.
const SEEN: &[u8] = b"work/seen/";
pub type Seen = (std::collections::BTreeSet<[u8; 32]>, std::collections::BTreeSet<[u8; 32]>);
pub fn seen<H: Host>(h: &H, space: &[u8; 32]) -> Seen {
    h.get_secret(&[SEEN, &space[..]].concat()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
#[cfg(test)]
pub fn set_seen_for_tests<H: Host>(h: &mut H, space: &[u8; 32], s: &Seen) {
    h.set_secret(&[SEEN, &space[..]].concat(), &bincode::serialize(s).expect("ids encode"));
}
/// This member's ITEMS POSTED, by entry id (each once — a done, or a re-key's item).
const POSTED: &[u8] = b"work/posted/";
fn posted<H: Host>(h: &H, m: &[u8; 32]) -> Vec<[u8; 32]> {
    h.get_secret(&[POSTED, &m[..]].concat()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
/// ENTRIES POSTED by `m` on `space`'s list, in one write, sealed at the newest epoch it holds (only members read them);
/// each entry once (`posted`), and none a done or an item the list already holds (`seen`). `None`: nothing new, or no
/// epoch held.
pub fn post_sealed<H: Host>(h: &mut H, m: &[u8; 32], space: &[u8; 32], es: Vec<Entry>) -> Option<Io> {
    let (open, done) = seen(h, space);
    let mut mine = posted(h, m);
    let es: Vec<Entry> = es
        .into_iter()
        .filter(|e| {
            let id = e.id();
            !mine.contains(&id)
                && match e {
                    Entry::Item(i) => !open.contains(&i.id()) && !done.contains(&i.id()),
                    // (One naming what it handed adds to the others'.)
                    Entry::Done { item, gave, .. } => !gave.is_empty() || !done.contains(item),
                    Entry::Answer { .. } => true,
                }
        })
        .collect();
    if es.is_empty() {
        return None;
    }
    let (epoch, secret) = identity::epochs_below(h, m, *space, u64::MAX).last().copied()?;
    mine.extend(es.iter().map(Entry::id));
    let n = mine.len().saturating_sub(512);
    mine.drain(..n);
    h.set_secret(&[POSTED, &m[..]].concat(), &bincode::serialize(&mine).expect("a list encodes"));
    Some(post_all(&list_address(space), &es, Seal::Epoch(epoch, &secret)))
}

/// The SPACE's list address.
pub fn list_address(space: &[u8; 32]) -> [u8; 32] {
    crate::table::sealed_bag_address(space, LIST)
}
/// The ACCOUNT's list address (from its DID).
pub fn account_list_address(did: &[u8; 32]) -> [u8; 32] {
    identity::inbox_address(&blake3::derive_key("craftworks 2026-12-22 account work list", did))
}
/// The PUBLIC list's address for a month (`YYYYMM`).
pub fn public_list_address(month: u32) -> [u8; 32] {
    identity::inbox_address(&blake3::derive_key("craftworks 2026-12-22 public work list", &month.to_le_bytes()))
}

/// A list followed: `(member, its space — None: its account's —, the list's contract id)`.
pub type Followed = ([u8; 32], Option<[u8; 32]>, [u8; 32]);
/// The LISTS THIS NODE FOLLOWS: each served member's spaces' lists (`(member, Some(space), id)`) and its account's
/// (`(member, None, id)`).
pub fn lists<H: Host>(h: &H) -> Vec<Followed> {
    let Some(held) = crate::rekey_round::Held::of(h) else { return Vec::new() };
    let mut out = Vec::new();
    for m in identity::upkeep_members(h) {
        // (THE ACCOUNT's LIST followed once a kind of account work is posted there: none is yet — and its absence decided
        // under the account's scope moved its round on every account, the cost gate's burst: 72 charged writes a wake-up.)
        #[cfg(test)]
        if ACCOUNT_LISTS.with(|f| f.get()) {
            if let Some((did, _)) = identity::upkeep_account(h, &m) {
                out.push((m, None, id_of(&held.bag, &account_list_address(&did))));
            }
        }
        for s in identity::upkeep_mandate(h, &m).map(|(_, s)| s).unwrap_or_default() {
            out.push((m, Some(s.space), id_of(&held.bag, &list_address(&s.space))));
        }
    }
    out
}

/// FOLLOW THE LISTS (at a wake-up): each not followed yet read and subscribed — one contract each; their changes come
/// as notifications (`marks`). A list NOT THERE (no item posted yet) is DECIDED ABSENT under what lists it — a space's
/// under its writers bag as held (a joiner lists itself there as it posts), an account's once — and read again only
/// when that moved: never a computed address read again on a timer (FOUNDATION §2 "never look up what is not listed").
pub fn follow<H: Host>(h: &mut H) -> Vec<Io> {
    #[cfg(test)]
    if NO_FOLLOW.with(|f| f.get()) {
        return Vec::new();
    }
    let Some(held) = crate::rekey_round::Held::of(h) else { return Vec::new() };
    let mut out: Vec<Io> = Vec::new();
    for (m, space, id) in lists(h) {
        // (FOLLOWED BY INTENT, as every contract of a member is (`door::follows`): the `FOLLOWED_MAX` most recent
        // members' lists; a dormant member's spaces are run on their wake-ups, from their inputs.)
        if !crate::door::follows(h, &m) {
            continue;
        }
        if crate::door::followed(h, &id) || out.iter().any(|x| matches!(x, Io::Get { id: g, .. } if *g == id)) {
            continue;
        }
        let Some((scope, listing)) = listed_by(h, &held.bag, &m, space) else { continue };
        match crate::upkeep::absent_of(h, &scope).into_iter().find(|(x, _)| *x == id).map(|(_, l)| l) {
            // (Absent under what lists it now: not read.)
            Some(l) if l == listing => continue,
            // (…what listed it MOVED — a joiner listed itself as it posted: read now, its not-there backoff ended.)
            Some(_) => crate::door::forget_not_there(h, &id),
            None if crate::door::read_not_there(h, &id) => {
                crate::upkeep::decide_absent(h, &scope, &id, &listing);
                continue;
            }
            None => {}
        }
        out.push(Io::Get { id, subscribe: true });
    }
    // (WORTH LOW until the inputs they replace are no longer followed — FOUNDATION §3 "Following": at the subscription
    // cap a list must not take a decision input's slot while that input still drives its round (12-23, lists as decision
    // inputs: the owner shape's 40 spaces left 4 of 160 decision inputs unfollowed; 20 accounts, 5 spaces' rounds never
    // ran after settling). Each work kind moved onto a list frees its inputs' slots.)
    crate::door::worth(out.iter().filter_map(|x| if let Io::Get { id, .. } = x { Some(*id) } else { None }), crate::door::Worth::Low);
    out
}

/// What LISTS a list (its absence decided under it): a space's, its writers bag as held here; an account's, nothing that
/// moves (`[0; 32]`).
/// (`None`: a space's writers bag not held here yet — its round reads it first; the list waits for it.)
fn listed_by<H: Host>(h: &H, bag: &[u8; 32], m: &[u8; 32], space: Option<[u8; 32]>) -> Option<([u8; 32], [u8; 32])> {
    match space {
        Some(sp) => crate::door::held(h, &id_of(bag, &crate::table::sealed_bag_address(&sp, "writers"))).map(|st| (sp, crate::table::listing_hash(Some(&st)))),
        None => Some((identity::upkeep_account(h, m).map(|(did, _)| did).unwrap_or(*m), [0; 32])),
    }
}

/// A SPACE's WRITERS BAG NOT THERE YET (each: its id, the looks made, when the next is due, ms — 0: from the next page's
/// request on). A space just made is served before its page has put the bag: until the bag is held here the space's list is
/// not followed either (`listed_by`), so an arrival reached this node only at its next wake-up.
const SOON: &[u8] = b"work/soon";
/// The looks a page's requests make for one bag (at least 3, 6, 12, 24 s apart); past them, the wake-ups' backoff alone.
const SOON_LOOKS: u32 = 4;
const SOON_MS: u64 = 3_000;
type Soon = ([u8; 32], u32, u64);
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (680e8fb's node): a bag not there is read again only at a wake-up.
    pub(crate) static NO_SOON: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
fn soon<H: Host>(h: &H) -> Vec<Soon> {
    #[cfg(test)]
    if NO_SOON.with(|f| f.get()) {
        return Vec::new();
    }
    h.get_secret(SOON).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
fn put_soon<H: Host>(h: &mut H, all: &[Soon]) {
    h.set_secret(SOON, &bincode::serialize(all).expect("a list encodes"));
}
/// A read of `id` ANSWERED: a served space's writers bag not there is noted (looked for again at a page's requests,
/// `look_again`); one noted and there now — its space marked and the lists it lists followed, in this run.
pub fn bag_answered<H: Host>(h: &mut H, id: &[u8; 32], there: bool) -> Vec<Io> {
    let mut all = soon(h);
    let noted = all.iter().any(|(x, ..)| x == id);
    if there {
        if !noted {
            return Vec::new();
        }
        all.retain(|(x, ..)| x != id);
        put_soon(h, &all);
        let mut io = crate::upkeep::notified_by(h, id);
        io.extend(follow(h));
        return io;
    }
    if !noted {
        let Some(held) = crate::rekey_round::Held::of(h) else { return Vec::new() };
        let served = lists(h).iter().any(|(_, s, _)| s.is_some_and(|s| id_of(&held.bag, &crate::table::sealed_bag_address(&s, "writers")) == *id));
        if served {
            all.push((*id, 0, 0));
            put_soon(h, &all);
        }
    }
    Vec::new()
}
/// A PAGE ASKED, at `now` (ms; 0: no clock known, nothing looked for): the noted bags whose look is due, read again —
/// free, as every leg of a page's request.
pub fn look_again<H: Host>(h: &mut H, now: u64) -> Vec<Io> {
    let mut all = soon(h);
    if now == 0 || all.is_empty() {
        return Vec::new();
    }
    let (mut out, mut moved) = (Vec::new(), false);
    for (id, looks, due) in all.iter_mut() {
        if *looks >= SOON_LOOKS || now < *due || !crate::door::read_not_there(h, id) {
            continue;
        }
        moved = true;
        // (The first request after the answer starts the wait; each look doubles it.)
        if *due > 0 {
            *looks += 1;
            crate::door::forget_not_there(h, id);
            out.push(Io::Get { id: *id, subscribe: true });
        }
        *due = now + (SOON_MS << *looks);
    }
    if moved {
        put_soon(h, &all);
    }
    out
}

/// A LIST's READ ANSWERED NOT THERE: decided absent in the run it comes (`listed_by`).
pub fn answered<H: Host>(h: &mut H, id: &[u8; 32], there: bool) {
    if there {
        return;
    }
    let Some(held) = crate::rekey_round::Held::of(h) else { return };
    for (m, space, x) in lists(h) {
        if x == *id {
            if let Some((scope, listing)) = listed_by(h, &held.bag, &m, space) {
                crate::upkeep::decide_absent(h, &scope, id, &listing);
            }
        }
    }
}

/// A LIST's CHANGE (`id`): the space whose list it is MARKED — run in this run, an arrival (R7). True if it was one.
pub fn marks<H: Host>(h: &mut H, id: &[u8; 32]) -> bool {
    let hit: Vec<([u8; 32], [u8; 32])> = lists(h).into_iter().filter(|(_, _, x)| x == id).filter_map(|(m, s, _)| s.map(|s| (m, s))).collect();
    if hit.is_empty() {
        return lists(h).iter().any(|(_, _, x)| x == id);
    }
    identity::upkeep_trace(h, &[format!("work list [{}]: changed — its space run now", identity::hex(&hit[0].1[..6]))]);
    crate::upkeep::mark(h, hit);
    true
}

/// A LIST's COPY TAKEN (its read answered, its change notified, a wake-up): for each member whose space's list it is,
/// its entries read with the epochs held and handed to the work they are (`history_round::work_listed`). What goes out.
pub fn taken<H: Host>(h: &mut H, id: &[u8; 32]) -> Vec<Io> {
    let Some(state) = crate::door::held(h, id) else { return Vec::new() };
    taken_from(h, id, &state)
}
/// …its items read from `state` — the copy in hand.
fn taken_from<H: Host>(h: &mut H, id: &[u8; 32], state: &[u8]) -> Vec<Io> {
    let mut io = Vec::new();
    for (m, space, x) in lists(h) {
        let Some(space) = space.filter(|_| x == *id) else { continue };
        let epochs = identity::epochs_below(h, &m, space, u64::MAX);
        let l = read(&list_address(&space), state, &Keys::Space(&space, &epochs));
        // (Written when it moved only: a wake-up that finds the list as it was writes nothing — and says what it did not
        // take only then: once a change, never once a read.)
        let s: Seen = (l.open.keys().copied().collect(), l.done.keys().copied().collect());
        let moved = seen(h, &space) != s;
        if moved {
            h.set_secret(&[SEEN, &space[..]].concat(), &bincode::serialize(&s).expect("ids encode"));
            let sp = identity::hex(&space[..6]);
            let lines: Vec<String> = l.unopened.iter().map(|why| format!("work list [{sp}]: an entry not opened here — {why}")).collect();
            identity::upkeep_trace(h, &lines);
        }
        io.extend(crate::history_round::work_listed(h, &m, &space, &l, moved));
    }
    io
}
/// A LIST ARRIVED (its change notified, its read answered): its items taken (`taken`), and the history asks they made
/// pending ANSWERED IN THIS RUN from what is kept (`history_round::answer_pending`, within its caps) — as the inbox's
/// arrival does (`node::notified`). Never the next wake-up's: live k68 on d068372, fx took B's ask off the list at w7
/// and answered it at w8 — the list path took the ask and left the answer to the wake-up.
///
/// `state`: the copy the arrival CARRIED (a GET's answer) — taken from it, current by definition. Never from the door's
/// copy alone (`door::held`): a list read but not subscribed is never "current" there (a bag changes), so its read was
/// stored and its items never taken — live k88 on 9e709b2, 12-23: fx at its subscription room read A's list (B's ask in
/// it, 633 B) at w91–w93 and took nothing; B was never placed by its own tree. `None` (a notification): the door's copy,
/// current there — the list is followed.
pub fn arrived<H: Host>(h: &mut H, id: &[u8; 32], state: Option<&[u8]>) -> Vec<Io> {
    #[cfg(test)]
    let state = if FROM_HELD.with(|f| f.get()) { None } else { state };
    let copy = state.map(<[u8]>::to_vec).or_else(|| crate::door::held(h, id));
    // (ARRIVED, no copy in hand: its items not taken — said. A wake-up's re-take of a list not there says nothing.)
    let Some(copy) = copy else {
        identity::upkeep_trace(h, &[format!("work list copy {}: arrived but not held here (or not current) — its items not taken", identity::hex(&id[..4]))]);
        return Vec::new();
    };
    let mut io = taken_from(h, id, &copy);
    #[cfg(test)]
    if NO_LIST_ANSWER.with(|f| f.get()) {
        return io;
    }
    io.extend(crate::history_round::answer_pending(h, crate::node::clock_now(h)));
    io
}
/// Every followed list's copy taken (a wake-up: what a lost push left).
pub fn woke<H: Host>(h: &mut H) -> Vec<Io> {
    let ids: Vec<[u8; 32]> = lists(h).into_iter().filter(|(_, s, _)| s.is_some()).map(|(_, _, id)| id).collect();
    let mut io = Vec::new();
    for id in ids {
        io.extend(taken(h, &id));
    }
    io
}

#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (d068372): a list's arrival takes its asks, the answer left to the wake-up.
    pub(crate) static NO_LIST_ANSWER: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (9e709b2): a list's arrival taken from the door's copy only, never the one it carried.
    pub(crate) static FROM_HELD: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (029a68d): any done closes a history ask, whatever it handed.
    pub(crate) static ANY_DONE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL: the node follows no list.
    pub(crate) static NO_FOLLOW: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// The account's list followed too (not yet in the node: no account work is posted there).
    pub(crate) static ACCOUNT_LISTS: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

#[cfg(test)]
mod tests {
    use super::*;

    const SPACE: [u8; 32] = [0x31; 32];
    const SECRET: [u8; 32] = [0x32; 32];

    /// THE FORMAT: an item's id is its content's (the same work posted by two nodes is ONE item — the same bytes); a
    /// member's item opens with the epoch's key, an asker's open one with the space's; a done closes its item; the order
    /// differs by node. NEGATIVE CONTROL: an item sealed at an epoch the reader lacks does not open.
    #[test]
    fn a_work_list_holds_items_once_and_closes_them_by_done() {
        let address = list_address(&SPACE);
        let a = Item::new("admit", "did:craftec:c", &[[1; 32], [2; 32]]);
        let a2 = Item::new("admit", "did:craftec:c", &[[2; 32], [1; 32]]);
        assert_eq!(a.id(), a2.id(), "the reads' order is not the item's");
        let b = Item::new("history", "did:craftec:c|5", &[[3; 32]]);
        let x = post(&address, &Entry::Item(a.clone()), Seal::Epoch(7, &SECRET));
        let y = post(&address, &Entry::Item(a2.clone()), Seal::Epoch(7, &SECRET));
        assert_eq!(x, y, "two nodes posting the same work post the same bytes");
        let z = post(&address, &Entry::Item(b.clone()), Seal::Open(&SPACE));
        let items: Vec<Vec<u8>> = [&x, &y, &z].iter().filter_map(|io| match io {
            Io::Put { state, .. } => craftworks_bag_contract::read(&address, state).map(|v| v[0].clone()),
            _ => None,
        }).collect();
        let merged = craftworks_bag_contract::merge(&address, &[], &items);
        assert_eq!(merged.len(), 2, "one item each");
        let state = craftworks_bag_contract::encode(&address, &merged);
        let epochs = [(7, SECRET)];
        let l = read(&address, &state, &Keys::Space(&SPACE, &epochs));
        assert_eq!(l.open.len(), 2, "a member reads both: {l:?}");
        let lacking = read(&address, &state, &Keys::Space(&SPACE, &[]));
        assert_eq!(lacking.open.keys().collect::<Vec<_>>(), vec![&b.id()], "control: the epoch's item does not open without its key");
        // AN ENTRY NOT OPENED IS SAID, with why (k88 on 9e709b2: dropped unsaid) — and one that opens is not.
        assert_eq!(lacking.unopened, vec!["sealed at epoch 7, whose key is not held here (0 held)".to_string()], "the unopened entry said");
        assert!(l.unopened.is_empty(), "control: a reader holding the key says nothing unopened");
        // A DONE closes its item.
        let done = post(&address, &Entry::Done { item: a.id(), result: [9; 32], gave: Vec::new() }, Seal::Epoch(7, &SECRET));
        let Io::Put { state: d, .. } = done else { panic!() };
        let all = craftworks_bag_contract::merge(&address, &merged, &craftworks_bag_contract::read(&address, &d).unwrap());
        let l = read(&address, &craftworks_bag_contract::encode(&address, &all), &Keys::Space(&SPACE, &epochs));
        assert_eq!((l.open.keys().collect::<Vec<_>>(), l.done.get(&a.id())), (vec![&b.id()], Some(&[9; 32])));
        // THE ORDER: by node.
        let two = read(&address, &state, &Keys::Space(&SPACE, &epochs));
        let firsts: std::collections::BTreeSet<[u8; 32]> = (0..8u8).map(|n| order(&[n; 32], &two)[0].0).collect();
        assert_eq!(firsts.len(), 2, "different nodes start on different items");
    }
}
