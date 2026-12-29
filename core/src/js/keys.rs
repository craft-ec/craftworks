//! Names, seals and signatures from keys the page holds.
use super::*;

#[wasm_bindgen]
impl CraftworksCore {
    /// A contract id's base58 form, as the node names it in acks.
    pub fn id_name(id: &[u8]) -> Result<String, JsValue> {
        Ok(wire::contract_id(b32(id)?).encode())
    }

    /// The ed25519 public key of a seed.
    pub fn public_of(seed: &[u8]) -> Result<js_sys::Uint8Array, JsValue> {
        let k = ed25519_dalek::SigningKey::from_bytes(&b32(seed)?);
        Ok(js_sys::Uint8Array::from(&k.verifying_key().to_bytes()[..]))
    }

    /// A KEY a page holds itself (a space's mail key: its secret kept where only who may use it read it), the
    /// counterparts of the identity's: the public key to SEAL to (`seal_to`), opening what was sealed to it, and
    /// signing / checking with it (ed25519).
    pub fn box_public(seed: &[u8]) -> Result<js_sys::Uint8Array, JsValue> {
        let s = x25519_dalek::StaticSecret::from(b32(seed)?);
        Ok(js_sys::Uint8Array::from(&x25519_dalek::PublicKey::from(&s).to_bytes()[..]))
    }
    pub fn open_with(seed: &[u8], blob: &[u8]) -> Result<js_sys::Uint8Array, JsValue> {
        craftworks_identity::open_with(&b32(seed)?, blob)
            .map(|v| js_sys::Uint8Array::from(&v[..]))
            .ok_or_else(|| err("it does not open with that key".into()))
    }
    pub fn sign_with(seed: &[u8], message: &[u8]) -> Result<js_sys::Uint8Array, JsValue> {
        use ed25519_dalek::Signer;
        let k = ed25519_dalek::SigningKey::from_bytes(&b32(seed)?);
        Ok(js_sys::Uint8Array::from(&k.sign(message).to_bytes()[..]))
    }
    pub fn verify_with(public: &[u8], message: &[u8], sig: &[u8]) -> bool {
        let (Ok(p), Ok(s)) = (<[u8; 32]>::try_from(public), <[u8; 64]>::try_from(sig)) else { return false };
        ed25519_dalek::VerifyingKey::from_bytes(&p).is_ok_and(|k| k.verify_strict(message, &ed25519_dalek::Signature::from_bytes(&s)).is_ok())
    }
}

/// THE ACCOUNT's SEALING KEYS (`rules::members::data_seal_key` / `mls_seal_key`, the node's too): 32 bytes.
#[wasm_bindgen]
pub fn account_data_seal_key(secret: &[u8]) -> Result<Vec<u8>, JsValue> {
    Ok(craftworks_rules::members::data_seal_key(&b32(secret)?).to_vec())
}
#[wasm_bindgen]
pub fn account_mls_seal_key(secret: &[u8]) -> Result<Vec<u8>, JsValue> {
    Ok(craftworks_rules::members::mls_seal_key(&b32(secret)?).to_vec())
}

/// `did:craftec:<base58>` of the owner's public key (the DID the identity delegate answers, as bytes).
#[wasm_bindgen]
pub fn did_of(owner: &[u8]) -> Result<String, JsValue> {
    Ok(account::did(&b32(owner)?))
}

/// A DID's 32 bytes from its text (`did:craftec:<base58>`, or the base58 alone).
#[wasm_bindgen]
pub fn did_bytes(text: &str) -> Result<js_sys::Uint8Array, JsValue> {
    Ok(js_sys::Uint8Array::from(
        &account::did_bytes(text).ok_or_else(|| err("not a DID".into()))?[..],
    ))
}

/// The names of an account space's own tables — the identity's constants (the delegate's rules name them), given to
/// the `space` capability: `{ catalog, members, channel }`.
#[wasm_bindgen]
pub fn account_tables() -> String {
    serde_json::json!({ "catalog": craftworks_identity::CATALOG, "members": craftworks_identity::MEMBERS, "channel": craftworks_identity::CHANNEL }).to_string()
}

/// A table's BLINDED NAME (`identity::blind_name`): what its tail's label carries, from the table's key.
#[wasm_bindgen]
pub fn blind_name(table_key: &[u8], table: &str) -> Result<String, JsValue> {
    let k: [u8; 32] = table_key
        .try_into()
        .map_err(|_| err("a table key is 32 bytes".into()))?;
    Ok(craftworks_identity::blind_name(&k, table))
}

/// A table's key in an EPOCH, from that epoch's secret (`identity::epoch_table_key`, as the identity derives it) —
/// for an epoch secret the identity no longer gives (a group branch that lost, kept by `keys`).
#[wasm_bindgen]
pub fn epoch_table_key(epoch_secret: &[u8], table: &str) -> Result<String, JsValue> {
    let s: [u8; 32] = epoch_secret
        .try_into()
        .map_err(|_| err("an epoch's secret is 32 bytes".into()))?;
    Ok(hex(&craftworks_identity::epoch_table_key(&s, table)))
}

/// The address key (hex) of a space's table (`identity::space_table_key`).
#[wasm_bindgen]
pub fn space_table_key(space: &[u8], table: &str) -> Result<String, JsValue> {
    let s: [u8; 32] = space
        .try_into()
        .map_err(|_| err("a space's id is 32 bytes".into()))?;
    Ok(hex(&craftworks_identity::space_table_key(&s, table)))
}

/// The public key (hex) of an EPOCH's log: the tail of that epoch's MLS commits (`identity::epoch_log_key`, the one
/// derivation the identity delegate signs with).
#[wasm_bindgen]
pub fn epoch_log_public(secret: &[u8]) -> Result<String, JsValue> {
    let s: [u8; 32] = secret
        .try_into()
        .map_err(|_| err("an epoch secret is 32 bytes".into()))?;
    Ok(hex(&craftworks_identity::epoch_log_key(&s)
        .verifying_key()
        .to_bytes()))
}
