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
/// `pub-acts` rows as read, each card read's contributions, and the round's clock.
pub struct Inputs<'a> {
    pub gov: &'a Gov,
    pub me: &'a str,
    pub sealed: &'a BTreeMap<Vec<u8>, craftworks_feed::Row>,
    pub public: &'a BTreeMap<Vec<u8>, craftworks_feed::Row>,
    pub contrib: &'a [(String, Option<Vec<u8>>)],
    pub now_ms: u64,
}
impl Inputs<'_> {
    fn have(&self, k: &str) -> bool {
        self.sealed.contains_key(k.as_bytes()) || self.public.contains_key(k.as_bytes())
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
    i.gov
        .counted
        .iter()
        .filter(|a| a.get("act").and_then(Value::as_str).is_some_and(|x| !SECRET_ACTS.contains(&x)))
        .filter_map(|a| a.get("id").and_then(Value::as_str))
        .filter(|id| !i.public.contains_key(id.as_bytes()))
        .filter_map(|id| Some((id.as_bytes().to_vec(), Some(i.sealed.get(id.as_bytes())?.value.clone()))))
        .collect()
}

/// LAPSED (conversation.js `lapse`, every upkeep pass, before): in a LEVEL GROUP (its join policy a level), a listed
/// member whose card, READ, no longer reaches the level is put out by a `lapsed` act (not a ban: they enter again when
/// they give again) — never the owner or an admin (the replay's own rule). WHO: any listed member's node, AT ONCE (owner
/// 10-30: no grace, no turns). Keyed by the member and the act that listed them: every node writes the one row, and a
/// member let in again (a new listing act) can lapse again.
pub fn lapsed(i: &Inputs) -> Vec<(Vec<u8>, Option<Vec<u8>>)> {
    let Some(need) = i.gov.policy_at("", "join", f64::INFINITY).and_then(craftworks_gov::level_of) else { return Vec::new() };
    if no_lapse() || !i.gov.roster.contains(i.me) || i.gov.role(i.me, true).is_none() {
        return Vec::new();
    }
    let mut out = Vec::new();
    for did in &i.gov.roster {
        if did == i.me || Some(did.as_str()) == i.gov.owner.as_deref() || craftworks_gov::rank(i.gov.role(did, true).as_deref()) >= 2 {
            continue;
        }
        // (A card not read decides nothing: a short read never lapses anyone.)
        let Some((_, contrib)) = i.contrib.iter().find(|(d, _)| d == did) else { continue };
        let contrib = contrib.as_deref().map(String::from_utf8_lossy);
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
/// bytes, so a page's earlier item and this one are one) dropped into the pointer bag `discover:spaces`. WHO: the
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
/// Its PUT: the item in the bag (a host merges it into what it holds).
pub fn listing_put(item: &[u8]) -> crate::upkeep::Io {
    let address = pointers_address("discover:spaces");
    crate::upkeep::Io::Put { code: crate::upkeep::Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, item)]) }
}
