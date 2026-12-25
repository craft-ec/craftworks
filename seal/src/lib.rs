//! A PAGE'S HEAVY WORK, in a worker: a keeper's SEALED answer hashes (TOKEN §7a) — slow by design, so off the page's
//! thread. Built with `--target no-modules`: a CLASSIC worker (the app's frame has an opaque origin, where module workers
//! from a blob fail) runs it.
use wasm_bindgen::prelude::*;

/// A keeper's ANSWER HASH for one challenged piece (`craftworks_standing::sealed_hash`), for the keeper whose key is `key`
/// (its record named `keeper_peer(key)`): 32 bytes, or empty when an argument is not 32 bytes.
#[wasm_bindgen]
pub fn sealed_hash(key: &[u8], id: &[u8], piece: &[u8], out: &[u8]) -> Vec<u8> {
    let (Ok(key), Ok(id), Ok(out)) = (<[u8; 32]>::try_from(key), <[u8; 32]>::try_from(id), <[u8; 32]>::try_from(out)) else { return Vec::new() };
    craftworks_standing::sealed_hash(&key, &id, piece, &out, &craftworks_standing::keeper_peer(&key)).to_vec()
}
