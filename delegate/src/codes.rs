//! THE CONTRACTS' CODE upkeep writes and reads: THIS BUILD's OWN — the same `contracts/*.wasm` the site's `*-wasm`
//! packages are published from (`publish`), one source (11-01 audit: a page's hand-over, `UpkeepCodes`, was a second,
//! and won over these; a page and its delegate are one release). 10-30, k87-three: before these were built in, a page
//! that logged in and closed before handing them over left the node's account round with nothing to wait for.
use craftworks_identity::{self as identity, Host};

use std::sync::OnceLock;

// CARRIED DEFLATED (`build.rs`: the same files, 12-20 — 469,132 B as they are, about 209 KB deflated), each inflated
// once, on first use, and kept.
static BAG: Packed = Packed(include_bytes!(concat!(env!("OUT_DIR"), "/bag.deflate")), OnceLock::new());
static TAIL: Packed = Packed(include_bytes!(concat!(env!("OUT_DIR"), "/tail.deflate")), OnceLock::new());
static SEALED: Packed = Packed(include_bytes!(concat!(env!("OUT_DIR"), "/sealed.deflate")), OnceLock::new());
static PIECE: Packed = Packed(include_bytes!(concat!(env!("OUT_DIR"), "/piece.deflate")), OnceLock::new());
static BLOCK: Packed = Packed(include_bytes!(concat!(env!("OUT_DIR"), "/block.deflate")), OnceLock::new());

/// A code as this build carries it (deflated) and, once asked for, as it is.
struct Packed(&'static [u8], OnceLock<Vec<u8>>);
impl Packed {
    fn code(&self) -> &[u8] {
        // (Deflated by `build.rs` from a file it read: a failure here is a broken build, never an input.)
        self.1.get_or_init(|| miniz_oxide::inflate::decompress_to_vec(self.0).expect("a carried code inflates"))
    }
}
// idlog and devices: named by hash only — the hash of the same file, computed by `build.rs` (their code not carried).
include!(concat!(env!("OUT_DIR"), "/code_hashes.rs"));

/// THE BLOCK CODE ITSELF (a public tree's flush PUTs it — `upkeep::Code::Block`): `identity::UPKEEP_BLOCK` holds its
/// hash only (a page hands the hash; this build carries the code).
pub const BLOCK_CODE: &[u8] = b"identity_upkeep/block-code";

/// The code `key` names (one of `identity::UPKEEP_*`'s): this build's own (a code, or — idlog, block, devices — its
/// hash).
pub fn get<H: Host>(_h: &H, key: &[u8]) -> Option<Vec<u8>> {
    // (Tests give their fixtures' codes in the secrets — a test build only.)
    #[cfg(test)]
    if let Some(v) = _h.get_secret(key).filter(|v| !v.is_empty()) {
        return Some(v);
    }
    Some(match key {
        k if k == identity::UPKEEP_BAG => BAG.code().to_vec(),
        k if k == identity::UPKEEP_TAIL => TAIL.code().to_vec(),
        k if k == identity::UPKEEP_SEALED => SEALED.code().to_vec(),
        k if k == identity::UPKEEP_PIECE => PIECE.code().to_vec(),
        k if k == identity::UPKEEP_IDLOG => IDLOG_HASH.to_vec(),
        k if k == identity::UPKEEP_BLOCK => BLOCK_HASH.to_vec(),
        k if k == BLOCK_CODE => BLOCK.code().to_vec(),
        k if k == identity::UPKEEP_DEVICES => DEVICES_HASH.to_vec(),
        _ => return None,
    })
}

/// THE CODE HASH of the code `key` names — carried, computed by `build.rs` from the same file (12-23, k68 on fx: every
/// `Held::of` copied the four codes and hashed them again, ~329 KB of blake3 a call, in the delegate's duty time).
pub fn hash<H: Host>(_h: &H, key: &[u8]) -> Option<[u8; 32]> {
    #[cfg(test)]
    if let Some(v) = _h.get_secret(key).filter(|v| !v.is_empty()) {
        return Some(if v.len() == 32 && [identity::UPKEEP_BLOCK, identity::UPKEEP_IDLOG, identity::UPKEEP_DEVICES].contains(&key) { v.try_into().ok()? } else { contract_keys::code_hash(&v) });
    }
    Some(match key {
        k if k == identity::UPKEEP_BAG => BAG_HASH,
        k if k == identity::UPKEEP_TAIL => TAIL_HASH,
        k if k == identity::UPKEEP_SEALED => SEALED_HASH,
        k if k == identity::UPKEEP_PIECE => PIECE_HASH,
        k if k == identity::UPKEEP_IDLOG => IDLOG_HASH,
        k if k == identity::UPKEEP_BLOCK => BLOCK_HASH,
        k if k == identity::UPKEEP_DEVICES => DEVICES_HASH,
        _ => return None,
    })
}
/// THE TAIL CODE, as this build carries it (inflated once, borrowed — never copied a call).
pub fn tail<H: Host>(_h: &H) -> std::borrow::Cow<'static, [u8]> {
    #[cfg(test)]
    if let Some(v) = _h.get_secret(identity::UPKEEP_TAIL).filter(|v| !v.is_empty()) {
        return std::borrow::Cow::Owned(v);
    }
    std::borrow::Cow::Borrowed(TAIL.code())
}

#[cfg(test)]
mod tests {
    /// The hashes `build.rs` carries are `code_hash` of the same files.
    #[test]
    fn carried_hashes_are_the_files_code_hashes() {
        for (h, file) in [
            (super::BAG_HASH, &include_bytes!("../../contracts/bag.wasm")[..]),
            (super::TAIL_HASH, &include_bytes!("../../contracts/tail.wasm")[..]),
            (super::SEALED_HASH, &include_bytes!("../../contracts/sealed.wasm")[..]),
            (super::PIECE_HASH, &include_bytes!("../../contracts/piece.wasm")[..]),
            (super::BLOCK_HASH, &include_bytes!("../../contracts/block.wasm")[..]),
        ] {
            assert_eq!(h, contract_keys::code_hash(file));
        }
        assert_eq!(
            super::IDLOG_HASH,
            contract_keys::code_hash(include_bytes!("../../contracts/idlog.wasm"))
        );
        assert_eq!(
            super::DEVICES_HASH,
            contract_keys::code_hash(include_bytes!("../../contracts/devices.wasm"))
        );
    }

    /// The codes carried deflated inflate to the same files, byte for byte.
    #[test]
    fn carried_codes_inflate_to_the_files() {
        for (packed, file) in [
            (&super::BAG, &include_bytes!("../../contracts/bag.wasm")[..]),
            (&super::TAIL, &include_bytes!("../../contracts/tail.wasm")[..]),
            (&super::SEALED, &include_bytes!("../../contracts/sealed.wasm")[..]),
            (&super::PIECE, &include_bytes!("../../contracts/piece.wasm")[..]),
            (&super::BLOCK, &include_bytes!("../../contracts/block.wasm")[..]),
        ] {
            assert_eq!(packed.code(), file);
        }
    }
}
