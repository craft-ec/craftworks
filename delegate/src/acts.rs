//! THE NODE WRITES ACTS (G2c 4a, `.claude/g2c-plan.md` "node writes acts"): the acts a space's list is KEPT TRUE by —
//! each before a page's on a clock or a pass (upkeep.js roster `publish`, roles.js `keepListed`, conversation.js
//! `lapse`) — decided here from the space round's WHOLE picture (the keys round's `gov` replay and the cards it read)
//! and written after its key operations (`Round::then`, as `departed` is).
//!
//! DISTRIBUTED, NO TURNS: every eligible node decides on the same picture and writes at once. Each act's ROW KEY is
//! derived from what it is about (`key`: the act and its basis), never drawn — so two nodes writing it write ONE row
//! (a table's rows merge by key: one counts), and a node that reads it written decides nothing more. A copied act keeps
//! its own key and bytes.
//!
//! Pure: what is owed, from the picture — the keys round writes it.

use craftworks_gov::Gov;
use serde_json::Value;
use sha2::Digest;
use std::collections::BTreeMap;

use craftworks_identity::{self as identity, Mandate};

/// Acts never made public, whatever the space: an invite's code is a bearer secret (roles.js `SECRET_ACTS`).
const SECRET_ACTS: [&str; 2] = ["invite", "revoke-invite"];

/// An act's ROW KEY from what it is about: 16 hex (a page's act key's shape, `roles.newId`), the same on every node.
pub fn key(act: &str, did: &str, basis: &str) -> String {
    let d = sha2::Sha256::digest(format!("craftworks node act\0{act}\0{did}\0{basis}").as_bytes());
    d[..8].iter().map(|b| format!("{b:02x}")).collect()
}

#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL: nothing published by the node (the page's `r.publish()` the only publisher, as before).
    pub(crate) static NO_PUBLISH: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL: no `lapsed` by the node (conversation.js `lapse` the only one, as before).
    pub(crate) static NO_LAPSE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL: the space never listed in Discover by the node (roles.js `keepListed`, as before).
    pub(crate) static NO_LISTING: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL: joins copied, none vouched for (a reader outside lists nobody who came in by a code).
    pub(crate) static NO_VOUCH: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL: Discover's item taken as listed once sent (never looked for, never sent again that day).
    pub(crate) static LISTED_ONCE_SENT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL: Discover's list one bag, full or not (past its cap it keeps the most-worked items).
    pub(crate) static ONE_LISTING_BAG: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// A MUTANT: each act keyed by a fresh draw (a page's `newId`), not by what it is about — two nodes, two rows.
    pub(crate) static DRAWN_KEYS: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };
}
macro_rules! control {
    ($name:ident, $flag:ident) => {
        fn $name() -> bool {
            #[cfg(test)]
            return $flag.with(|x| x.get());
            #[cfg(not(test))]
            false
        }
    };
}
control!(no_publish, NO_PUBLISH);
control!(no_lapse, NO_LAPSE);
control!(no_listing, NO_LISTING);
control!(no_vouch, NO_VOUCH);
control!(listed_once_sent_, LISTED_ONCE_SENT);
control!(one_listing_bag, ONE_LISTING_BAG);
pub(crate) fn listed_once_sent() -> bool {
    listed_once_sent_()
}

fn keyed(act: &str, did: &str, basis: &str) -> String {
    #[cfg(test)]
    {
        let n = DRAWN_KEYS.with(|x| x.get());
        if n > 0 {
            DRAWN_KEYS.with(|x| x.set(n.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407)));
            return format!("{:016x}", n);
        }
    }
    key(act, did, basis)
}

/// THE PICTURE an act is decided on: the space's replay (`gov`), this node's account, the space's `acts` (sealed) and
/// `pub-acts` as read (`rekey::acts`: each writer's own rows), whose each writer is, each card read's contributions, and
/// the round's clock.
pub struct Inputs<'a> {
    pub gov: &'a Gov,
    pub me: &'a str,
    pub sealed: &'a [craftworks_gov::Row],
    pub public: &'a [craftworks_gov::Row],
    pub writers: &'a [([u8; 32], String)],
    pub contrib: &'a [(String, Option<Vec<u8>>)],
    pub now_ms: u64,
}
impl Inputs<'_> {
    /// Whether the act keyed `k` is written: it counted, or this account wrote it (whatever became of it — never written
    /// again and again). Another's row under that key that does not count is not it.
    fn have(&self, k: &str) -> bool {
        self.gov.counted.iter().any(|a| a.get("id").and_then(Value::as_str) == Some(k)) || self.sealed.iter().chain(self.public).any(|r| r.id == k && self.by(r) == Some(self.me))
    }
    fn by(&self, r: &craftworks_gov::Row) -> Option<&str> {
        let w = r.writer.as_deref()?;
        self.writers.iter().find(|(n, _)| identity::hex(n) == w).map(|(_, d)| d.as_str())
    }
}

/// THE ROSTER PUBLIC (upkeep.js `r.publish()` once a page, roles.js `listed` hourly, before): a PUBLIC space's counted
/// acts — never an invite's — in its PUBLIC acts, so a reader outside knows whose posts count and who is in (every
/// listed account is listed by a counted act, copied with it). WHO: the owner's nodes (roles.js: "only the owner makes
/// the space's acts public"). Each copy keeps the act's key and bytes: several owner devices write the same row.
pub fn published(i: &Inputs) -> Vec<(Vec<u8>, Option<Vec<u8>>)> {
    if no_publish() || i.gov.owner.as_deref() != Some(i.me) || !i.gov.is_public() {
        return Vec::new();
    }
    // (Public: this account wrote a row of its key there, or its own author the act itself.)
    let mut out: BTreeMap<&str, (&str, &str)> = BTreeMap::new();
    for r in i.public {
        if let Some(by) = i.by(r).filter(|by| *by == i.me || out.get(r.id.as_str()).is_none_or(|(b, _)| *b != i.me)) {
            out.insert(&r.id, (by, &r.value));
        }
    }
    let mut owed: BTreeMap<&str, &str> = BTreeMap::new();
    for (a, text) in i.gov.counted.iter().zip(&i.gov.written) {
        let (Some(act), Some(id), Some(by)) = (a.get("act").and_then(Value::as_str), a.get("id").and_then(Value::as_str), a.get("by").and_then(Value::as_str)) else { continue };
        if !SECRET_ACTS.contains(&act) && !out.get(id).is_some_and(|(b, t)| *b == i.me || (*b == by && t == text)) {
            owed.entry(id).or_insert(text);
        }
    }
    let mut rows: Vec<(Vec<u8>, Option<Vec<u8>>)> = owed.into_iter().map(|(id, text)| (id.as_bytes().to_vec(), Some(text.as_bytes().to_vec()))).collect();
    if !no_vouch() {
        rows.extend(vouched(i));
    }
    rows
}
/// WHO ENTERED BY ITSELF, VOUCHED FOR (`gov::vouch`): a reader outside cannot judge a `join` by a code (its invite is
/// never public), nor tell whose device wrote it — so for each listed member's counted `join`, the owner's word that it
/// counted. Keyed by the join: once, whichever owner's node writes it; joins from before this are owed like any other.
fn vouched(i: &Inputs) -> Vec<(Vec<u8>, Option<Vec<u8>>)> {
    i.gov
        .counted
        .iter()
        .filter(|a| a.get("by").and_then(Value::as_str).is_some_and(|d| i.gov.roster.contains(d)))
        .filter_map(craftworks_gov::vouch)
        .filter_map(|v| Some((keyed(craftworks_gov::VOUCHED, v["did"].as_str()?, v["join"].as_str()?), v)))
        .filter(|(k, _)| !i.public.iter().any(|r| r.id == *k && i.by(r) == Some(i.me)))
        .map(|(k, v)| (k.into_bytes(), Some(v.to_string().into_bytes())))
        .collect()
}

/// LAPSED (conversation.js `lapse`, every upkeep pass, before): in a LEVEL GROUP (its join policy a level), a listed
/// member whose card, READ, no longer reaches the level is put out by a `lapsed` act (not a ban: they enter again when
/// they give again) — never the owner or an admin (the replay's own rule). WHO: any listed member's node, AT ONCE (owner
/// 10-30: no grace, no turns). Keyed by the member and the act that listed them: every node writes the one row, and a
/// member let in again (a new listing act) can lapse again.
pub fn lapsed(i: &Inputs) -> Vec<(Vec<u8>, Option<Vec<u8>>)> {
    let Some((need, judged)) = level_judged(i) else { return Vec::new() };
    let mut out = Vec::new();
    for (did, contrib) in judged {
        if craftworks_rules::guards::level(contrib.as_deref(), need, i.now_ms).is_ok() {
            continue;
        }
        let Some(listing) = listing_act(i.gov, did) else { continue };
        let k = keyed("lapsed", did, &listing);
        if i.have(&k) {
            continue;
        }
        let act = i.gov.stamp(serde_json::json!({ "act": "lapsed", "did": did }), i.now_ms as f64);
        out.push((k.into_bytes(), Some(act.to_string().into_bytes())));
    }
    out
}
/// A LEVEL RUNS OUT BY TIME ALONE — a contribution's last day passing, nothing written (`gov::level_from`: a running
/// contribution counts through its UTC day `from + days - 1`): whether a member this node judges has one ending TODAY.
/// The keys round then judges the space again soon (`upkeep::stand`) so tomorrow's first rounds put them out — with no
/// change to any input, no round would run (conversation.js `lapse` ran on every upkeep pass of an open page).
pub fn lapse_ends_today(i: &Inputs) -> bool {
    let Some((_, judged)) = level_judged(i) else { return false };
    let today = (i.now_ms / DAY_MS) as f64;
    judged.iter().any(|(_, contrib)| {
        let cs: Vec<Value> = contrib.as_deref().and_then(|c| serde_json::from_str(c).ok()).unwrap_or_default();
        cs.iter().any(|c| {
            let (Some(at), Some(amount), Some(days)) = (c.get("at").and_then(Value::as_f64), c.get("amount").and_then(Value::as_f64), c.get("days").and_then(Value::as_f64)) else { return false };
            amount > 0.0 && days.round() >= 1.0 && (at / DAY_MS as f64).floor() + days.round() - 1.0 == today
        })
    })
}
const DAY_MS: u64 = 86_400_000;
/// A LEVEL GROUP's level and the members this node judges against it — listed, not itself, the owner or an admin, their
/// card READ (a card not read decides nothing: a short read never lapses anyone) — when this node may lapse: listed.
fn level_judged<'a>(i: &'a Inputs) -> Option<(&'a str, Vec<(&'a String, Option<String>)>)> {
    let need = i.gov.policy_at("", "join", f64::INFINITY).and_then(craftworks_gov::level_of)?;
    if no_lapse() || !i.gov.roster.contains(i.me) || i.gov.role(i.me, true).is_none() {
        return None;
    }
    let judged = i
        .gov
        .roster
        .iter()
        .filter(|did| did.as_str() != i.me && Some(did.as_str()) != i.gov.owner.as_deref() && craftworks_gov::rank(i.gov.role(did, true).as_deref()) < 2)
        .filter_map(|did| {
            let (_, c) = i.contrib.iter().find(|(d, _)| d == did)?;
            Some((did, c.as_deref().map(|b| String::from_utf8_lossy(b).into_owned())))
        })
        .collect();
    Some((need, judged))
}
/// The id of the counted act that last put `did` on the list (`added`, `admitted`, `member`, or its own `join`).
fn listing_act(g: &Gov, did: &str) -> Option<String> {
    let s = |a: &Value, k: &str| a.get(k).and_then(Value::as_str).map(str::to_string);
    g.counted
        .iter()
        .rev()
        .find(|a| match a.get("act").and_then(Value::as_str) {
            Some("added" | "admitted" | "member") => s(a, "did").as_deref() == Some(did),
            Some("join") => s(a, "by").as_deref() == Some(did),
            _ => false,
        })
        .and_then(|a| s(a, "id"))
}

/// DISCOVER's LIST of public spaces (roles.js `keepListed` hourly and its act hook, before): a PUBLIC server this
/// account OWNS is listed — its description `{ id, name, kind, governance: { owner, nonce } }` (index.js `listSpace`'s
/// bytes, so a page's earlier item and this one are one) dropped into the pointer list `discover:spaces`
/// (`listing_address`). WHO: the
/// owner's nodes; the same bytes from each. `None`: not owed.
pub fn listing(gov: &Gov, me: &str, m: &Mandate) -> Option<Vec<u8>> {
    if no_listing() || gov.owner.as_deref() != Some(me) || m.kind != "server" || !gov.is_public() {
        return None;
    }
    let q = |x: &str| serde_json::to_string(x).unwrap_or_default();
    let nonce = m.nonce.as_deref().map(q).unwrap_or_else(|| "null".into());
    Some(format!("{{\"id\":{},\"name\":{},\"kind\":{},\"governance\":{{\"owner\":{},\"nonce\":{nonce}}}}}", q(&identity::hex(&m.space)), q(&m.name), q(&m.kind), q(&m.owner)).into_bytes())
}
/// The pointer bag `ref`'s address (index.js `refAddress`: the inbox address of SHA-256("craftworks pointers <ref>")).
pub fn pointers_address(r: &str) -> [u8; 32] {
    let d: [u8; 32] = sha2::Sha256::digest(format!("craftworks pointers {r}").as_bytes()).into();
    identity::inbox_address(&d)
}
/// Bag `k` of Discover's list: CONTINUED past a full one (`bag::chained`; index.js `spacesAddress`, the same names): the
/// first where it always was, so what a page or a node from before reads and adds to; the next `… #1`, `… #2`.
pub fn listing_address(k: u32) -> [u8; 32] {
    if k == 0 { pointers_address("discover:spaces") } else { pointers_address(&format!("discover:spaces #{k}")) }
}
/// How many of its bags are looked in (index.js `chain`'s).
pub const LISTING_BAGS: u32 = 64;
/// What bag `k`'s copy `state` says of `item`: in it; not, and FULL (the next bag is the one to look in); or not, with room.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Lists {
    Holds,
    Full,
    Room,
}
pub fn lists(k: u32, state: &[u8], item: &[u8]) -> Lists {
    let its = craftworks_bag_contract::read(&listing_address(k), state).unwrap_or_default();
    if its.iter().any(|x| craftworks_bag_contract::payload(x) == item) {
        Lists::Holds
    } else if !one_listing_bag() && craftworks_bag_contract::chained::full(its.iter().map(|x| craftworks_bag_contract::payload(x).len())) {
        Lists::Full
    } else {
        Lists::Room
    }
}
/// Its PUT into bag `k`: the item in the bag (a host merges it into what it holds).
pub fn listing_put(k: u32, item: &[u8]) -> crate::upkeep::Io {
    let address = listing_address(k);
    crate::upkeep::Io::Put { code: crate::upkeep::Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_account::bags::grind(&address, item)]) }
}

/// A SPACE's GROUPS — spaces kept to ANOTHER space's list (a share of one of its items, `item:<space>/<id>`; an
/// AUDIENCE narrower than its members, `audience:<space>/<who>`) — decided on what that PARENT space's round last read
/// WHOLE: its `GroupView`, kept by the parent's round for the groups this account holds (`keys_round::owe_acts`), and
/// read by each group's own round (no round reads two spaces).
#[derive(Clone, Debug, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct GroupView {
    /// The parent's list.
    pub roster: Vec<String>,
    /// Its rule for what is shared from it: with people outside it too (`share`/`with` "anyone") — no share kept to it.
    pub share_anyone: bool,
    /// Per audience `who` this account holds a group for: the parent's members who pass it now, never the banned.
    pub passes: BTreeMap<String, Vec<String>>,
    /// The parent's admins (and owner): its audiences' admins too.
    pub admins: Vec<String>,
    /// Each listed member's INBOX key (hex, from their card as read): where a member put in a group is told.
    pub inbox: BTreeMap<String, String>,
}
/// Which group a space is, by its key (`Mandate::group`): its parent and, an audience, its `who`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Group {
    Share { parent: [u8; 32] },
    Audience { parent: [u8; 32], who: String },
    /// A PERSON's CIRCLE (`circle:<friends|followers>`): kept to their own `people` (`circles`), its view kept by their
    /// own round at `member ‖ their account`.
    Circle { which: String },
}
pub fn group_of(key: &str) -> Option<Group> {
    let parent = |rest: &str| -> Option<([u8; 32], String)> {
        let (p, tail) = rest.split_once('/')?;
        Some((identity::unhex32(p).filter(|_| p.len() == 64)?, tail.to_string()))
    };
    if let Some(rest) = key.strip_prefix("item:") {
        return parent(rest).map(|(parent, _)| Group::Share { parent });
    }
    if let Some(which) = key.strip_prefix("circle:") {
        return crate::circles::AUDIENCES.iter().any(|(w, _)| *w == which).then(|| Group::Circle { which: which.to_string() });
    }
    if let Some(rest) = key.strip_prefix("audience:") {
        return parent(rest).filter(|(_, who)| !who.is_empty()).map(|(parent, who)| Group::Audience { parent, who });
    }
    None
}
/// The parent's view for its groups `whos` (the audiences' `who`s this account holds), from its whole picture.
pub fn group_view(gov: &Gov, whos: &[String], inbox: &[(String, [u8; 32])]) -> GroupView {
    let role = |d: &str| gov.role(d, true);
    let roster: Vec<String> = gov.roster.iter().cloned().collect();
    let passes = whos
        .iter()
        .map(|w| (w.clone(), roster.iter().filter(|d| !gov.bans.contains(*d) && gov.passes_did(w, d, role(d).as_deref())).cloned().collect()))
        .collect();
    GroupView {
        share_anyone: gov.configs.get("share/with").and_then(Value::as_str) == Some("anyone"),
        passes,
        admins: roster.iter().filter(|d| craftworks_gov::rank(role(d).as_deref()) >= 2).cloned().collect(),
        inbox: inbox.iter().filter(|(d, _)| roster.contains(d)).map(|(d, k)| (d.clone(), identity::hex(k))).collect(),
        roster,
    }
}

/// What a group's node writes to keep it: rows into its PUBLIC acts (`added`, `remove` — they move who holds its keys)
/// and its SEALED acts (`grant`), and whom it tells they are in.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Kept {
    pub public: Vec<(Vec<u8>, Option<Vec<u8>>)>,
    pub sealed: Vec<(Vec<u8>, Option<Vec<u8>>)>,
    pub told: Vec<String>,
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL: no group kept by the node (share.js `keepAll`, conversation.js `keepReaders` the only
    /// keepers, as before).
    pub(crate) static NO_GROUP_KEEP: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
control!(no_group_keep, NO_GROUP_KEEP);

/// A GROUP KEPT TO ITS PARENT (share.js `keepAll` every 10 min, conversation.js `keepReaders` every upkeep pass, before):
///  - A SHARE (its owner's nodes): whoever its parent no longer lists taken off (`remove`) — unless the parent shares with
///    anyone; never its owner or this account.
///  - AN AUDIENCE (its maker's nodes, and its admins' who may invite and remove — at once, no turns): its list as the
///    parent's members who pass its `who` — the missing put on (`added`, and TOLD), the extra taken off (`remove`, where
///    this account may); its maker's nodes also make the parent's admins its admins (`grant`).
/// Each act keyed by what it is about (`key`: the member, and the act it follows — the last putting them out for an add,
/// the last listing them for a removal or grant), so every eligible node writes one row.
pub fn kept(i: &Inputs, g: &Group, view: &GroupView, writers: &[([u8; 32], String)]) -> Kept {
    let mut out = Kept::default();
    let gov = i.gov;
    if no_group_keep() || !gov.roster.contains(i.me) {
        return out;
    }
    let owner = gov.owner.clone().unwrap_or_default();
    let keep_in = |d: &str| d == i.me || d == owner;
    let role = gov.role(i.me, true);
    let maker = owner == i.me;
    let (want, adds): (Vec<String>, bool) = match g {
        Group::Share { .. } if maker && !view.share_anyone => (gov.roster.iter().filter(|d| keep_in(d) || view.roster.contains(*d)).cloned().collect(), false),
        Group::Audience { who, .. } if maker || (role.as_deref() == Some("admin") && gov.may(i.me, role.as_deref(), "invite") && gov.may(i.me, role.as_deref(), "remove")) => {
            let Some(w) = view.passes.get(who) else { return out };
            (w.clone(), true)
        }
        // (A CIRCLE: its owner's nodes alone — its people as their `people` says, circles.js `sync`'s `groups.keep`.)
        Group::Circle { which } if maker => {
            let Some(w) = view.passes.get(which) else { return out };
            (w.clone(), true)
        }
        _ => return out,
    };
    let stamp = |a: Value| gov.stamp(a, i.now_ms as f64).to_string().into_bytes();
    let row = |rows: &mut Vec<(Vec<u8>, Option<Vec<u8>>)>, k: String, v: Vec<u8>| {
        if !i.have(&k) {
            rows.push((k.into_bytes(), Some(v)));
        }
    };
    if adds {
        for did in want.iter().filter(|d| !gov.roster.contains(*d) && !keep_in(d) && gov.may_be_added(d)) {
            let k = keyed("added", did, &last_out_act(gov, did).unwrap_or_default());
            if !i.have(&k) && view.inbox.contains_key(did) {
                out.told.push(did.clone());
            }
            row(&mut out.public, k, stamp(serde_json::json!({ "act": "added", "did": did })));
        }
    }
    for did in gov.roster.iter().filter(|d| !want.contains(*d) && !keep_in(d) && gov.may_take_out(i.me, d)) {
        let Some(listing) = listing_act(gov, did) else { continue };
        let nodes: Vec<String> = writers.iter().filter(|(_, d)| d == did).map(|(w, _)| identity::hex(w)).collect();
        row(&mut out.public, keyed("remove", did, &listing), stamp(serde_json::json!({ "act": "remove", "did": did, "nodes": nodes })));
    }
    if maker && adds {
        for did in gov.roster.iter().filter(|d| !keep_in(d) && view.admins.contains(*d) && gov.role(d, true).as_deref() == Some("member")) {
            let Some(listing) = listing_act(gov, did) else { continue };
            let v = stamp(serde_json::json!({ "act": "grant", "did": did, "role": "admin" }));
            if gov.is_public() {
                row(&mut out.public, keyed("grant", did, &listing), v);
            } else {
                row(&mut out.sealed, keyed("grant", did, &listing), v);
            }
        }
    }
    out
}
/// The id of the counted act that last put `did` out (`remove`, `ban`, `leave`, `lapsed`), if any.
fn last_out_act(g: &Gov, did: &str) -> Option<String> {
    let s = |a: &Value, k: &str| a.get(k).and_then(Value::as_str).map(str::to_string);
    g.out_acts().into_iter().rev().find(|a| s(a, "did").or_else(|| s(a, "by")).as_deref() == Some(did)).and_then(|a| s(a, "id"))
}
/// TOLD THEY ARE IN (conversation.js `tell`'s item, `index.send`): `{ kind: "invited", space, desc, from }` sealed to
/// their inbox key into their inbox bag — the SAME bytes from every node that tells them (its seal's randomness derived
/// from the space and the member; `from`: the group's owner; no time), so a bag keeps one.
pub fn tell(m: &Mandate, did: &str, inbox: &[u8; 32], from: &str) -> Option<crate::upkeep::Io> {
    let mut desc = serde_json::json!({ "id": identity::hex(&m.space), "kind": m.kind, "name": m.name, "owner": m.owner, "nonce": m.nonce, "group": m.group });
    // (A circle's description names its circle, as the page's `descOf` does — never a group key.)
    if let Some(which) = m.group.as_deref().and_then(|g| g.strip_prefix("circle:")) {
        desc["circle"] = which.into();
        desc["group"] = serde_json::Value::Null;
    }
    let item = serde_json::json!({ "kind": "invited", "space": identity::hex(&m.space), "desc": desc, "from": from }).to_string();
    let eph = blake3::derive_key("craftworks 2026-12-20 node tell", &[&m.space[..], did.as_bytes()].concat());
    let sealed = identity::seal_to(inbox, item.as_bytes(), eph);
    let address = identity::inbox_address(&craftworks_account::did_bytes(did)?);
    Some(crate::upkeep::Io::Put { code: crate::upkeep::Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_account::bags::grind(&address, &sealed)]) })
}
