//! THE NODE WRITES ACTS (G2c 4a, `.claude/g2c-plan.md` "node writes acts"): the acts a space's list is KEPT TRUE by —
//! each before a page's on a clock or a pass (upkeep.js roster `publish`, roles.js `keepListed`) — decided here from the
//! space round's WHOLE picture (the keys round's `gov` replay)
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
    /// THE NEGATIVE CONTROL: the space never listed in Discover by the node (roles.js `keepListed`, as before).
    pub(crate) static NO_LISTING: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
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
control!(no_listing, NO_LISTING);
/// THE PICTURE an act is decided on: the space's replay (`gov`), this node's account, the space's `acts` (sealed) and
/// `pub-acts` rows as read, and the round's clock.
pub struct Inputs<'a> {
    pub gov: &'a Gov,
    pub me: &'a str,
    pub sealed: &'a BTreeMap<Vec<u8>, craftworks_feed::Row>,
    pub public: &'a BTreeMap<Vec<u8>, craftworks_feed::Row>,
    pub now_ms: u64,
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
