//! Request bags: their names, and what is sealed in one.
use super::*;

/// A REQUEST BAG's NAME (`craftworks_rules::admission::bag_name`, the node's): `code` a code, or "open".
#[wasm_bindgen]
pub fn bag_name(code: &str, space: &[u8]) -> Result<String, JsValue> {
    Ok(craftworks_rules::admission::bag_name(code, &b32(space)?))
}

/// A space's SEALED BAG items (`identity::bag_*`, the node's too). An OPEN bag (its writers list, an epoch's door)?
#[wasm_bindgen]
pub fn bag_is_open(name: &str) -> bool {
    craftworks_identity::bag_is_open(name)
}
/// The epoch an open bag's items are sealed at (`identity::BAG_OPEN`).
#[wasm_bindgen]
pub fn bag_open_epoch() -> u32 {
    craftworks_identity::BAG_OPEN
}
/// An open bag's key (hex): the space's own.
#[wasm_bindgen]
pub fn bag_open_key(space: &[u8]) -> Result<String, JsValue> {
    let s: [u8; 32] = space.try_into().map_err(|_| err("a space's id is 32 bytes".into()))?;
    Ok(hex(&craftworks_identity::bag_open_key(&s)))
}
/// A data seed's PUBLIC key (hex): what the key log names as the account's data key (K8.7: a seed read from the
/// channel checked against the head).
#[wasm_bindgen]
pub fn data_public(seed: &[u8]) -> Result<String, JsValue> {
    let s: [u8; 32] = seed.try_into().map_err(|_| err("a seed is 32 bytes".into()))?;
    Ok(hex(&ed25519_dalek::SigningKey::from_bytes(&s).verifying_key().to_bytes()))
}
/// An item SEALED: `plain` under `key` (hex), marked `epoch`; `nonce` 12 random bytes.
#[wasm_bindgen]
pub fn bag_seal(key: &str, epoch: u32, plain: &[u8], nonce: &[u8]) -> Result<Vec<u8>, JsValue> {
    let k = craftworks_identity::unhex32(key).ok_or_else(|| err("a bag key is 32 bytes (hex)".into()))?;
    let n: [u8; 12] = nonce.try_into().map_err(|_| err("a nonce is 12 bytes".into()))?;
    Ok(craftworks_identity::bag_seal(&k, epoch, plain, n))
}
/// The nonce of an entry sealed with a list's OPEN key (`account::bags::open_nonce`).
#[wasm_bindgen]
pub fn bag_open_nonce(plain: &[u8]) -> Vec<u8> {
    craftworks_account::bags::open_nonce(plain).to_vec()
}
/// The epoch an item says it was sealed at; undefined: not an item.
#[wasm_bindgen]
pub fn bag_item_epoch(item: &[u8]) -> Option<u32> {
    craftworks_identity::bag_item_epoch(item)
}
/// An item OPENED with `key` (hex); undefined: not this key's.
#[wasm_bindgen]
pub fn bag_open(key: &str, item: &[u8]) -> Option<Vec<u8>> {
    craftworks_identity::bag_open(&craftworks_identity::unhex32(key)?, item)
}
