//! A MEMBER AND AN ACCOUNT, the same person: the River key's half. The account's half is its public card, which only it
//! writes and which names this key and this signature (`packages/river.js`): either alone is only a claim. Nothing of it is
//! in the room.

use super::{b32, key};
use ed25519_dalek::{Signature, Signer};
use river_core::room_state::identity::IdentityExport;
use serde_json::{json, Value};

/// What is signed: for one account, in one room. (Its first bytes are text: nothing River signs — CBOR maps — reads as it.)
fn said(owner: &[u8; 32], did: &str) -> Vec<u8> {
    [b"craftworks 2026-12-28: this River key is this account's\0".as_slice(), owner, did.as_bytes()].concat()
}

/// `{ vk, sig }`: this identity's key says it is `did`'s.
pub fn link(token: &str, did: &str) -> Result<Value, String> {
    let e = IdentityExport::from_armored_string(token.trim())?;
    let sig = e.signing_key.sign(&said(e.room_owner.as_bytes(), did));
    Ok(json!({ "vk": hex::encode(e.signing_key.verifying_key().as_bytes()), "sig": hex::encode(sig.to_bytes()) }))
}

/// Whether the key `vk` said so of `did`, in `owner`'s room.
pub fn linked(owner: &str, vk: &str, did: &str, sig: &str) -> bool {
    let check = || -> Option<()> {
        let sig: [u8; 64] = hex::decode(sig).ok()?.try_into().ok()?;
        key(&b32(vk).ok()?).ok()?.verify_strict(&said(&b32(owner).ok()?, did), &Signature::from_bytes(&sig)).ok()
    };
    check().is_some()
}
