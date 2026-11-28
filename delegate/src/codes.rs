//! THE CONTRACTS' CODE upkeep writes and reads: THIS BUILD's OWN — the same `contracts/*.wasm` the site's `*-wasm`
//! packages are published from (`publish`), one source (11-01 audit: a page's hand-over, `UpkeepCodes`, was a second,
//! and won over these; a page and its delegate are one release). 10-30, k87-three: before these were built in, a page
//! that logged in and closed before handing them over left the node's account round with nothing to wait for.
use craftworks_identity::{self as identity, Host};

const BAG: &[u8] = include_bytes!("../../contracts/bag.wasm");
const TAIL: &[u8] = include_bytes!("../../contracts/tail.wasm");
const SEALED: &[u8] = include_bytes!("../../contracts/sealed.wasm");
const PIECE: &[u8] = include_bytes!("../../contracts/piece.wasm");
const IDLOG: &[u8] = include_bytes!("../../contracts/idlog.wasm");
const BLOCK: &[u8] = include_bytes!("../../contracts/block.wasm");
const DEVICES: &[u8] = include_bytes!("../../contracts/devices.wasm");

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
    let hash = |b: &[u8]| contract_keys::code_hash(b).to_vec();
    Some(match key {
        k if k == identity::UPKEEP_BAG => BAG.to_vec(),
        k if k == identity::UPKEEP_TAIL => TAIL.to_vec(),
        k if k == identity::UPKEEP_SEALED => SEALED.to_vec(),
        k if k == identity::UPKEEP_PIECE => PIECE.to_vec(),
        k if k == identity::UPKEEP_IDLOG => hash(IDLOG),
        k if k == identity::UPKEEP_BLOCK => hash(BLOCK),
        k if k == BLOCK_CODE => BLOCK.to_vec(),
        k if k == identity::UPKEEP_DEVICES => hash(DEVICES),
        _ => return None,
    })
}
