//! VERSIONED COPIES OF SETS AND BAGS (FOUNDATION §2 "VERSIONED COPIES", G2c 3c/3d.7) — the one definition, the page's
//! core and the node's delegate alike: what an ELEMENT of a set is (its identity, as a reader names it from a record it
//! holds), whether a state holds it, the ONE-ELEMENT state its copy carries, and the union a copy read is merged by.
//!
//! - DEVICES (an account's devices contract): an element is a CREDENTIAL; its identity `devices_element(node, owner)` —
//!   the device's node key and the key-log key that signed it (a rotation re-issues a device's credential on the new
//!   key: a new element, so a new copy — a copy is immutable, its first state stays). Params: the contract's
//!   (`did ‖ key log code hash`).
//! - WRITERS (a space's writers bag): an element is a writer's item `{ w }` sealed OPEN; its identity the writer's node
//!   key `w` — what a reader knows of it (an item's bytes are the writer's random sealing). Params: the bag's address ‖
//!   the space's id (its open key opens the item).
//! - BAG (any other bag — an inbox): an element is an item; its identity its hash (`bag_contract::hash`). Params: the
//!   bag's address.

/// Which set a copy is of (its params and its element's identity differ — above).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Devices,
    Writers,
    Bag,
}
impl Kind {
    pub fn parse(s: &str) -> Option<Kind> {
        match s {
            "devices" => Some(Kind::Devices),
            "writers" => Some(Kind::Writers),
            "bag" => Some(Kind::Bag),
            _ => None,
        }
    }
    pub fn code(self) -> u8 {
        match self {
            Kind::Devices => 1,
            Kind::Writers => 2,
            Kind::Bag => 3,
        }
    }
    pub fn of_code(c: u8) -> Option<Kind> {
        match c {
            1 => Some(Kind::Devices),
            2 => Some(Kind::Writers),
            3 => Some(Kind::Bag),
            _ => None,
        }
    }
}

/// A devices contract's element: the device's node key and the key-log key its credential is signed by.
pub fn devices_element(node: &[u8; 32], owner: &[u8; 32]) -> [u8; 32] {
    let mut h = blake3::Hasher::new_derive_key("craftworks 2026-12-06 devices element");
    h.update(node);
    h.update(owner);
    *h.finalize().as_bytes()
}

fn split_writers(params: &[u8]) -> Option<(&[u8], [u8; 32])> {
    (params.len() == 64).then(|| (&params[..32], params[32..].try_into().expect("32")))
}

/// EVERY ELEMENT a state of a `kind` set holds — its identity and its one-element state (none: not such a state).
pub fn elements(kind: Kind, params: &[u8], state: &[u8]) -> Option<Vec<([u8; 32], Vec<u8>)>> {
    match kind {
        Kind::Devices => {
            let did: [u8; 32] = params.get(..32)?.try_into().ok()?;
            let creds = craftworks_devices_contract::decode(state)?;
            Some(
                creds
                    .into_iter()
                    .filter_map(|c| {
                        let (d, owner, node, _) = craftworks_identity::read_credential(&c)?;
                        (d == did).then(|| (devices_element(&node, &owner), craftworks_devices_contract::encode(&[c])))
                    })
                    .collect(),
            )
        }
        Kind::Writers => {
            let (address, space) = split_writers(params)?;
            let key = craftworks_identity::bag_open_key(&space);
            let items = craftworks_bag_contract::read(address, state)?;
            Some(
                items
                    .into_iter()
                    .filter_map(|i| {
                        let plain = craftworks_identity::bag_open(&key, craftworks_bag_contract::payload(&i))?;
                        let v: serde_json::Value = serde_json::from_slice(&plain).ok()?;
                        let w: [u8; 32] = craftworks_identity::unhex(v["w"].as_str()?)?.try_into().ok()?;
                        Some((w, craftworks_bag_contract::encode(address, &[i])))
                    })
                    .collect(),
            )
        }
        Kind::Bag => {
            let items = craftworks_bag_contract::read(params, state)?;
            Some(items.into_iter().map(|i| (craftworks_bag_contract::hash(params, &i), craftworks_bag_contract::encode(params, &[i]))).collect())
        }
    }
}

/// THE ELEMENTS a record names that a devices state LACKS — a CARD's credentials (`nodes`, written from its account's
/// tree) against its devices contract as held (none: not held): each missing credential's element (the read rule's
/// evidence, page and node — `directory.devicesRead`, `table::Reading::resolved`).
pub fn devices_lacking(params: &[u8], held: Option<&[u8]>, named: &[Vec<u8>]) -> Vec<[u8; 32]> {
    let Some(did) = params.get(..32) else { return Vec::new() };
    let mut out: Vec<[u8; 32]> = named
        .iter()
        .filter_map(|c| craftworks_identity::read_credential(c).filter(|(d, ..)| d[..] == *did).map(|(_, owner, node, _)| devices_element(&node, &owner)))
        .filter(|e| !holds(Kind::Devices, params, held, e))
        .collect();
    out.sort();
    out.dedup();
    out
}

/// Whether `state` (none: not held) holds `element`.
pub fn holds(kind: Kind, params: &[u8], state: Option<&[u8]>, element: &[u8; 32]) -> bool {
    state.and_then(|s| elements(kind, params, s)).is_some_and(|e| e.iter().any(|(x, _)| x == element))
}

/// A COPY READ: its state taken only if it is a `kind` state that holds `element` — its one-element state (anything else,
/// a forged copy, is a miss).
pub fn take(kind: Kind, params: &[u8], copy: &[u8], element: &[u8; 32]) -> Option<Vec<u8>> {
    elements(kind, params, copy)?.into_iter().find(|(x, _)| x == element).map(|(_, one)| one)
}

/// THE UNION (each set's own merge — its contract's): `held` (none: nothing held) and `more`.
pub fn merge(kind: Kind, params: &[u8], held: Option<&[u8]>, more: &[u8]) -> Option<Vec<u8>> {
    match kind {
        Kind::Devices => {
            let a = held.map(craftworks_devices_contract::decode).unwrap_or(Some(Vec::new()))?;
            let b = craftworks_devices_contract::decode(more)?;
            Some(craftworks_devices_contract::encode(&craftworks_devices_contract::union(&a, &b)?))
        }
        Kind::Writers | Kind::Bag => {
            let address = if kind == Kind::Writers { split_writers(params)?.0 } else { params };
            let a = held.map(|h| craftworks_bag_contract::read(address, h)).unwrap_or(Some(Vec::new()))?;
            let b = craftworks_bag_contract::read(address, more)?;
            Some(craftworks_bag_contract::encode(address, &craftworks_bag_contract::merge(address, &a, &b)))
        }
    }
}

/// A WRITE's COPIES (each set write site, page and node — one rule): every element a put of a `kind` set carries, its
/// element and its one-element state — each put as `V(X, element)` (`data::versioned_address`) beside the write.
pub fn puts(kind: Kind, params: &[u8], state: &[u8]) -> Vec<([u8; 32], Vec<u8>)> {
    elements(kind, params, state).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A BAG's element: its item, by hash; a copy holding another item, or bytes that are no bag, is a miss; the union.
    #[test]
    fn a_bag_copy_is_taken_only_holding_the_item_named() {
        let a = [7u8; 32];
        let x = craftworks_bag_contract::grind(&a, b"one");
        let y = craftworks_bag_contract::grind(&a, b"two");
        let hx = craftworks_bag_contract::hash(&a, &x);
        let only_y = craftworks_bag_contract::encode(&a, &[y.clone()]);
        let copy = craftworks_bag_contract::encode(&a, &[x.clone()]);
        assert!(!holds(Kind::Bag, &a, Some(&only_y), &hx), "the copy held lacks it");
        assert!(!holds(Kind::Bag, &a, None, &hx));
        assert_eq!(take(Kind::Bag, &a, &copy, &hx), Some(copy.clone()));
        assert_eq!(take(Kind::Bag, &a, &only_y, &hx), None, "control: another item — a miss");
        assert_eq!(take(Kind::Bag, &a, b"forged, no bag at all", &hx), None, "a forged copy — a miss");
        let m = merge(Kind::Bag, &a, Some(&only_y), &copy).expect("a union");
        assert!(holds(Kind::Bag, &a, Some(&m), &hx) && holds(Kind::Bag, &a, Some(&m), &craftworks_bag_contract::hash(&a, &y)));
        assert_eq!(puts(Kind::Bag, &a, &m).len(), 2, "a put carrying two items: two copies");
    }

    /// A WRITERS bag's element: the writer `w` its open item names — not the item's bytes.
    #[test]
    fn a_writers_copy_is_named_by_its_writer() {
        let space = [3u8; 32];
        let address = [4u8; 32];
        let params = [&address[..], &space[..]].concat();
        let w = [9u8; 32];
        let sealed = craftworks_identity::bag_seal(&craftworks_identity::bag_open_key(&space), craftworks_identity::BAG_OPEN, serde_json::json!({ "w": craftworks_identity::hex(w) }).to_string().as_bytes(), [1; 12]);
        let st = craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, &sealed)]);
        assert!(holds(Kind::Writers, &params, Some(&st), &w));
        assert!(!holds(Kind::Writers, &params, Some(&st), &[8u8; 32]), "control: another writer");
        assert_eq!(take(Kind::Writers, &params, &st, &w), Some(st.clone()));
        // (Another space's key opens nothing.)
        let other = [&address[..], &[5u8; 32][..]].concat();
        assert!(!holds(Kind::Writers, &other, Some(&st), &w));
    }
}
