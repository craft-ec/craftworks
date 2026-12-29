//! A PACKAGE CUT INTO PIECES: its comments taken out, k data and 8 parity pieces, each with the address it lives at.
use super::*;

/// THE PACKAGES' OWN CODE without its comments (tools/strip-comments.mjs; 12-25: 350 KB of a first load's gzipped code
/// were comments), written beside the built files: where each file of `packages/` is read from when it is cut. Each keeps
/// its lines, so a fault a page reports still names the line in this repo. What others wrote (vendor/) goes as it is.
pub(crate) fn without_comments(app: &Path, files: &[PathBuf]) -> Result<std::collections::HashMap<PathBuf, PathBuf>> {
    let out = app.join("packages/build/stripped");
    let done = std::process::Command::new("node").arg(app.join("tools/strip-comments.mjs")).arg(&out).args(files).status().context("node tools/strip-comments.mjs")?;
    if !done.success() {
        bail!("the packages' comments could not be taken out (tools/strip-comments.mjs, above)");
    }
    files.iter().map(|f| Ok((f.clone(), out.join(f.file_name().context("a package file name")?)))).collect()
}

pub(crate) fn sha256_hex(b: &[u8]) -> String {
    use sha2::Digest;
    core_types::hex::encode(&sha2::Sha256::digest(b))
}

/// PARITY for every package: m = 8, whatever its size (the owner's). A package is cut into k data pieces of at most
/// PAYLOAD bytes plus M parity pieces; any k of them rebuild it. A package smaller than one piece is k = 1: its 9
/// pieces are 9 ways to the same bytes.
pub(crate) const M: usize = 8;
/// The builder's own piece size.
pub(crate) const PAYLOAD: usize = 96 * 1024;
/// A LOGIN BUILD's pieces (`identity-wasm`, and an archived one's, `identity-wasm@…`; 12-24): fewer and larger, of its GZIPPED bytes (`"pack": "gzip"` in its
/// entry, the page unpacks it) — 7 + 8 against 33 + 8. A freenet node since 0.2.175 keeps at most 8,192 contracts nobody
/// subscribes to, whatever their size, and 157 archived builds were 6,358 of the live site's 7,724.
pub(crate) const PACKED_PAYLOAD: usize = 192 * 1024;

/// One piece: its bytes, its SALT, and — from them — its container, its state and the address the node names it by.
pub(crate) struct Piece {
    pub(crate) bytes: Vec<u8>,
    pub(crate) salt: u32,
    pub(crate) address: String,
    pub(crate) contract: ContractContainer,
    pub(crate) state: Vec<u8>,
}

/// WHERE A PIECE LIVES is its address, and the address is the hash of its container: a SALT (a second file in the
/// container, `salt`) moves it to other peers while the `piece` file — what a page fetches and checks against its
/// sha256 — stays the same bytes. Salt 0 is the container as before (a piece already findable keeps its address).
pub(crate) fn placed(webapp_code: &[u8], bytes: &[u8], salt: u32) -> Result<Piece> {
    let state = if salt == 0 {
        wire::webapp::piece_container(bytes)
    } else {
        wire::webapp::app_container(&[(wire::webapp::PIECE_FILE, bytes), ("salt", salt.to_string().as_bytes())])
    }
    .map_err(|e| anyhow::anyhow!(e))?;
    let address = wire::webapp::address(webapp_code, &state);
    let contract = ContractContainer::from(ContractWasmAPIVersion::V1(WrappedContract::new(
        std::sync::Arc::new(ContractCode::from(webapp_code.to_vec())),
        Parameters::from(wire::webapp::params(&state).to_vec()),
    )));
    Ok(Piece { bytes: bytes.to_vec(), salt, address, contract, state })
}

/// A package CUT (`pieces::bundle` then `pieces::cut`, the SDK's one implementation): its pieces and the entry's other
/// fields. Nothing is sent here; the entry is written once every piece is placed (`entry_fields`).
pub(crate) struct Cut {
    pub(crate) file: String,
    pub(crate) sha: String,
    pub(crate) k: usize,
    pub(crate) m: usize,
    pub(crate) payload: usize,
    pub(crate) bundle_len: usize,
    /// Its bytes gzipped in the bundle (`PACKED_PAYLOAD`); `sha` is of the bytes unpacked.
    pub(crate) packed: bool,
    pub(crate) pieces: Vec<Piece>,
}
/// The same bytes give the same pieces on every machine: one implementation (`flate2`'s Rust one), no name, no time.
pub(crate) fn gzip(bytes: &[u8]) -> Result<Vec<u8>> {
    use std::io::Write;
    let mut z = flate2::GzBuilder::new().mtime(0).operating_system(255).write(Vec::new(), flate2::Compression::best());
    z.write_all(bytes)?;
    Ok(z.finish()?)
}
pub(crate) fn cut_package(webapp_code: &[u8], file: &str, bytes: &[u8], packed: bool) -> Result<Cut> {
    let small = if packed { Some(gzip(bytes)?) } else { None };
    let bundle = pieces::bundle(&[(file, small.as_deref().unwrap_or(bytes))]).map_err(|e| anyhow::anyhow!("{e:?}"))?;
    let cut = pieces::cut(&bundle, if packed { PACKED_PAYLOAD } else { PAYLOAD }, M).map_err(|e| anyhow::anyhow!("{e:?}"))?;
    let pieces = cut.pieces.iter().map(|p| placed(webapp_code, p, 0)).collect::<Result<Vec<_>>>()?;
    Ok(Cut { file: file.to_string(), sha: sha256_hex(bytes), k: cut.k, m: cut.m, payload: cut.payload, bundle_len: cut.bundle_len, packed, pieces })
}
/// The manifest entry's fields after `kind`: the pieces at the addresses they were PLACED at.
pub(crate) fn entry_fields(c: &Cut) -> String {
    let lines: Vec<String> = c.pieces.iter().map(|p| format!(r#"{{ "address": "{}", "sha256": "{}" }}"#, p.address, sha256_hex(&p.bytes))).collect();
    format!(r#""file": "{}", "sha256": "{}", "k": {}, "m": {}, "payload": {}, "bundle_len": {}, {}"pieces": [{}]"#, c.file, c.sha, c.k, c.m, c.payload, c.bundle_len, if c.packed { r#""pack": "gzip", "# } else { "" }, lines.join(", "))
}
