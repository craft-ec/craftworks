//! Files (ARCHITECTURE §6: `craftworks_files`): a file's pieces made and read here; the page moves them.
use super::*;

#[wasm_bindgen]
impl CraftworksCore {
    /// A generation coded: `[[j, id hex, frames, hash hex]]` (fragments `0 .. k + extra`). `burn`: the file's burn
    /// hash (32 bytes: the `piece` contract; empty: the `sealed` one).
    pub fn file_encode(
        &mut self,
        key: &[u8],
        size: f64,
        g: f64,
        plain: &[u8],
        extra: u32,
        burn: &[u8],
    ) -> Result<js_sys::Array, JsValue> {
        let plan = craftworks_files::Plan::of(size as u64);
        let pieces =
            craftworks_files::encode(&b32(key)?, &plan, g as u64, plain, extra as usize);
        pieces_js(self, pieces, b32(burn)?)
    }
    /// One more fragment `j` (a slow or refused one replaced): `[j, id hex, frames, hash hex]`.
    pub fn file_mint(
        &mut self,
        key: &[u8],
        size: f64,
        g: f64,
        plain: &[u8],
        j: u8,
        burn: &[u8],
    ) -> Result<js_sys::Array, JsValue> {
        let plan = craftworks_files::Plan::of(size as u64);
        let p = craftworks_files::mint(&b32(key)?, &plan, g as u64, plain, j);
        Ok(pieces_js(self, vec![(j, p)], b32(burn)?)?.get(0).into())
    }
    /// The INDEX for the fragments stored (JSON `[[[j, hash hex]]]` per generation): `{ root, puts: [[id, frames]] }`,
    /// the root's put LAST; each index piece addressed by its hash.
    pub fn file_index(
        &mut self,
        key: &[u8],
        size: f64,
        stored: &str,
        burn: &[u8],
    ) -> Result<js_sys::Object, JsValue> {
        let burn = b32(burn)?;
        let plan = craftworks_files::Plan::of(size as u64);
        let v: Vec<serde_json::Value> =
            serde_json::from_str(stored).map_err(|e| err(e.to_string()))?;
        let stored: Vec<craftworks_files::Listed> = v
            .iter()
            .map(|g| listed_of(&g.to_string()))
            .collect::<Result<_, _>>()?;
        let (pieces, root) = craftworks_files::index_hashed(&b32(key)?, &plan, &stored);
        let puts = js_sys::Array::new();
        for p in pieces {
            let (id, f) = self.0.frames_piece(&p, &burn).map_err(err)?;
            puts.push(
                &[JsValue::from(id), JsValue::from(frames(f))]
                    .into_iter()
                    .collect::<js_sys::Array>(),
            );
        }
        let o = js_sys::Object::new();
        js_sys::Reflect::set(&o, &"root".into(), &JsValue::from(hex(&root)))?;
        js_sys::Reflect::set(&o, &"puts".into(), &puts)?;
        Ok(o)
    }
    /// Where a file's pieces are fetched (contract ids, hex): its root, an index piece (by `hash`, hex: its
    /// parent's, the reference's for the root), a fragment.
    pub fn file_root_id(&self, key: &[u8], hash: &str) -> Result<String, JsValue> {
        Ok(hex(&self.0.piece_id(&index_at(&b32(key)?, hash)?)))
    }
    pub fn file_index_id(&self, key: &[u8], hash: &str) -> Result<String, JsValue> {
        Ok(hex(&self.0.piece_id(&index_at(&b32(key)?, hash)?)))
    }
    pub fn file_fragment_id(&self, key: &[u8], g: f64, j: u8) -> Result<String, JsValue> {
        Ok(hex(&self.0.piece_id(&craftworks_files::fragment_address(&b32(key)?, g as u64, j))))
    }
    /// BURN a file's piece (`what`: "root", "index" with `a` = level and `b` = n, "fragment" with `a` = g and
    /// `b` = j) with its secret: `[id hex, frames]`.
    pub fn file_burn(
        &mut self,
        key: &[u8],
        what: &str,
        a: f64,
        b: f64,
        secret: &[u8],
        hash: &str,
    ) -> Result<js_sys::Array, JsValue> {
        let key = b32(key)?;
        let address = match what {
            "fragment" => craftworks_files::fragment_address(&key, a as u64, b as u8),
            _ => index_at(&key, hash)?,
        };
        let (id, f) = self.0.frames_burn(&address, &b32(secret)?).map_err(err)?;
        Ok([JsValue::from(id), JsValue::from(frames(f))]
            .into_iter()
            .collect())
    }
}

/// FILES (ARCHITECTURE §6: `craftworks_files`): a file's pieces made and read here; the page moves them.
pub(crate) fn plan_js(p: &craftworks_files::Plan) -> String {
    serde_json::json!({ "size": p.size, "chunk": p.chunk, "chunks": p.chunks, "gens": p.gens })
        .to_string()
}
pub(crate) fn listed_of(json: &str) -> Result<craftworks_files::Listed, JsValue> {
    let v: Vec<(u8, String)> = serde_json::from_str(json).map_err(|e| err(e.to_string()))?;
    v.into_iter()
        .map(|(j, h)| {
            Ok((
                j,
                unhex(&h)
                    .and_then(|b| b.try_into().ok())
                    .ok_or_else(|| err("a hash is 32 bytes".into()))?,
            ))
        })
        .collect()
}
pub(crate) fn file_err(e: craftworks_files::Error) -> JsValue {
    err(format!("{e:?}"))
}
/// `[j, id hex, frames]` per piece.
pub(crate) fn pieces_js(
    core: &mut CraftworksCore,
    pieces: Vec<(u8, craftworks_files::Piece)>,
    burn: [u8; 32],
) -> Result<js_sys::Array, JsValue> {
    let out = js_sys::Array::new();
    for (j, p) in pieces {
        let h = hex(&p.hash());
        let (id, f) = core.0.frames_piece(&p, &burn).map_err(err)?;
        out.push(
            &[
                JsValue::from(j),
                JsValue::from(id),
                JsValue::from(frames(f)),
                JsValue::from(h),
            ]
            .into_iter()
            .collect::<js_sys::Array>(),
        );
    }
    Ok(out)
}

/// The BLAKE3 of a file's content, fed a slice at a time (a large file is never whole in memory).
#[wasm_bindgen]
pub struct FileHasher(blake3::Hasher);
#[wasm_bindgen]
impl FileHasher {
    #[wasm_bindgen(constructor)]
    pub fn new() -> FileHasher {
        FileHasher(blake3::Hasher::new())
    }
    pub fn update(&mut self, b: &[u8]) {
        self.0.update(b);
    }
    pub fn finish(&self) -> js_sys::Uint8Array {
        js_sys::Uint8Array::from(&self.0.finalize().as_bytes()[..])
    }
}

/// A file's generation being rebuilt (`craftworks_files::Decoder`).
#[wasm_bindgen]
pub struct FileDecoder(craftworks_files::Decoder);
#[wasm_bindgen]
impl FileDecoder {
    #[wasm_bindgen(constructor)]
    pub fn new(key: &[u8], size: f64, g: f64, listed: &str) -> Result<FileDecoder, JsValue> {
        let plan = craftworks_files::Plan::of(size as u64);
        Ok(FileDecoder(craftworks_files::Decoder::new(
            &b32(key)?,
            &plan,
            g as u64,
            listed_of(listed)?,
        )))
    }
    /// "ok", "redundant", or an error (forged, malformed).
    pub fn add(&mut self, j: u8, state: &[u8]) -> Result<String, JsValue> {
        match self.0.add(j, state) {
            Ok(()) => Ok("ok".into()),
            Err(craftworks_files::Error::Redundant) => Ok("redundant".into()),
            Err(e) => Err(file_err(e)),
        }
    }
    pub fn done(&self) -> bool {
        self.0.done()
    }
    pub fn rank(&self) -> u32 {
        self.0.rank() as u32
    }
    /// The listed fragments not back yet: what the next round asks (`files::ASK_ROUNDS` rounds, the node's too).
    pub fn missing(&self) -> Vec<u8> {
        self.0.missing()
    }
    pub fn k(&self) -> u32 {
        self.0.k() as u32
    }
    /// Fragment `j` came back empty (not there).
    pub fn none(&mut self, j: u8) {
        self.0.none(j)
    }
    /// The fragments not there: what a reader makes again.
    pub fn not_there(&self) -> Vec<u8> {
        self.0.not_there()
    }
    pub fn rounds() -> u32 {
        craftworks_files::ASK_ROUNDS as u32
    }
    pub fn plain(&self) -> Result<js_sys::Uint8Array, JsValue> {
        Ok(js_sys::Uint8Array::from(
            &self.0.plain().map_err(file_err)?[..],
        ))
    }
}

/// Where a file's index piece (the root, or one below it) is: by its `hash` (hex).
pub(crate) fn index_at(key: &[u8; 32], hash: &str) -> Result<[u8; 32], JsValue> {
    Ok(craftworks_files::hashed_address(key, &bytes32("index piece", hash).map_err(err)?))
}

/// A file's plan: `{ size, chunk, chunks, gens }`.
#[wasm_bindgen]
pub fn file_plan(size: f64) -> String {
    plan_js(&craftworks_files::Plan::of(size as u64))
}
/// A file's key from its content hash, with its space's salt (none: a public file).
#[wasm_bindgen]
pub fn file_key(content: &[u8], salt: &[u8]) -> Result<js_sys::Uint8Array, JsValue> {
    let salt = if salt.is_empty() {
        None
    } else {
        Some(b32(salt)?)
    };
    Ok(js_sys::Uint8Array::from(
        &craftworks_files::content_key(&b32(content)?, salt.as_ref())[..],
    ))
}
/// A file's ROOT opened: `{ plan, depth, children: [hex] }`.
#[wasm_bindgen]
pub fn file_root(key: &[u8], root_hash: &str, state: &[u8]) -> Result<String, JsValue> {
    let h = bytes32("root", root_hash).map_err(err)?;
    let r = craftworks_files::Root::open(&b32(key)?, &h, state).map_err(file_err)?;
    Ok(serde_json::json!({
        "plan": serde_json::from_str::<serde_json::Value>(&plan_js(&r.plan)).unwrap(),
        "depth": r.depth, "children": r.children.iter().map(|c| hex(c)).collect::<Vec<_>>(),
    })
    .to_string())
}
/// HEX — the one implementation (`identity::hex` / `unhex`, every crate's) for every package of the page.
#[wasm_bindgen]
pub fn hex_of(b: &[u8]) -> String {
    hex(b)
}
/// Bytes from hex (whole bytes of hex digits only; anything else refused).
#[wasm_bindgen]
pub fn bytes_of(h: &str) -> Result<Vec<u8>, JsValue> {
    craftworks_identity::unhex(h).ok_or_else(|| err(format!("not hex: {:?}", h.chars().take(16).collect::<String>())))
}
/// The FILES constants the page uses (`files`'s): `{ inlineMax, gen, extra }`.
#[wasm_bindgen]
pub fn file_constants() -> String {
    json!({ "inlineMax": craftworks_files::INLINE_MAX, "gen": craftworks_files::GEN, "extra": craftworks_files::EXTRA }).to_string()
}
/// A generation's STORE, rateless (`files::store_next`, the node's too): "done", "failed", "wait", or the `j` to
/// mint and put next.
#[wasm_bindgen]
pub fn file_store_next(size: f64, g: f64, stored: u32, next: u32, out: u32) -> JsValue {
    use craftworks_files::StoreNext;
    match craftworks_files::store_next(&craftworks_files::Plan::of(size as u64), g as u64, stored as usize, next as usize, out as usize) {
        StoreNext::Mint(j) => JsValue::from(j),
        StoreNext::Wait => JsValue::from_str("wait"),
        StoreNext::Done => JsValue::from_str("done"),
        StoreNext::Failed => JsValue::from_str("failed"),
    }
}
/// THE INDEX WALK (`files::Root`, the node's too). The leaf listing generation `g` and its place there:
/// `[leaf, slot]`.
#[wasm_bindgen]
pub fn file_leaf_of(g: f64) -> Vec<f64> {
    vec![craftworks_files::Root::leaf_of(g as u64) as f64, craftworks_files::Root::gen_slot(g as u64) as f64]
}
/// Index piece `n` at `level`: its parent and its place there, `[parentLevel, parentN, slot]`.
#[wasm_bindgen]
pub fn file_parent(level: u8, n: f64) -> Vec<f64> {
    let ((l, p), slot) = craftworks_files::Root::parent(level, n as u64);
    vec![l as f64, p as f64, slot as f64]
}
/// An inner index piece opened: its children's hashes.
#[wasm_bindgen]
pub fn file_inner(key: &[u8], hash: &str, state: &[u8]) -> Result<Vec<String>, JsValue> {
    let h = bytes32("inner", hash).map_err(err)?;
    Ok(
        craftworks_files::open_inner(&b32(key)?, &h, state)
            .map_err(file_err)?
            .iter()
            .map(|c| hex(c))
            .collect(),
    )
}
/// A leaf opened: per generation it covers, `[[j, hash hex]]`.
#[wasm_bindgen]
pub fn file_leaf(
    key: &[u8],
    size: f64,
    n: f64,
    hash: &str,
    state: &[u8],
) -> Result<String, JsValue> {
    let h = bytes32("leaf", hash).map_err(err)?;
    let plan = craftworks_files::Plan::of(size as u64);
    let gens = craftworks_files::open_leaf(&b32(key)?, &plan, n as u64, &h, state)
        .map_err(file_err)?;
    Ok(serde_json::Value::Array(
        gens.iter()
            .map(|l| {
                serde_json::json!(l
                    .iter()
                    .map(|(j, h)| serde_json::json!([j, hex(h)]))
                    .collect::<Vec<_>>())
            })
            .collect(),
    )
    .to_string())
}
/// ONE CHUNK alone (a seek): chunk `i` from its systematic fragment, checked.
#[wasm_bindgen]
pub fn file_read_chunk(
    key: &[u8],
    size: f64,
    listed: &str,
    i: f64,
    state: &[u8],
) -> Result<js_sys::Uint8Array, JsValue> {
    let plan = craftworks_files::Plan::of(size as u64);
    Ok(js_sys::Uint8Array::from(
        &craftworks_files::read_chunk(&b32(key)?, &plan, &listed_of(listed)?, i as u64, state)
            .map_err(file_err)?[..],
    ))
}
