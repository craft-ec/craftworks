//! The tree a tail points at: pages of rows, assets, history, rebuilding and flushing.
use super::*;

#[wasm_bindgen]
impl CraftworksCore {
    /// An open table's view, as JSON text: `{ kind: "tail", tail: { id, seq, rows: [{ key, value }], root,
    /// pending } }`, or `{ kind: "tail-need", blocks: [Block contract ids to GET] }`.
    pub fn tail_view(&mut self, id: &[u8]) -> Result<String, JsValue> {
        Ok(self.0.tail_view(&b32(id)?).to_string())
    }
    /// A page of an open tail: `lo`/`hi`/`after` as bytes (empty: none), newest key first when `reverse`.
    pub fn tail_page(
        &mut self,
        id: &[u8],
        lo: &[u8],
        hi: &[u8],
        reverse: bool,
        after: &[u8],
        limit: u32,
    ) -> Result<String, JsValue> {
        let opt = |b: &[u8]| (!b.is_empty()).then(|| b.to_vec());
        Ok(self
            .0
            .tail_page(
                &b32(id)?,
                opt(lo),
                opt(hi),
                reverse,
                opt(after),
                limit as usize,
            )
            .to_string())
    }

    pub fn set_block_code(&mut self, code: &[u8]) {
        self.0.set_block_code(code);
    }

    pub fn set_sealed_code(&mut self, code: &[u8]) {
        self.0.set_sealed_code(code);
    }
    pub fn set_piece_code(&mut self, code: &[u8]) {
        self.0.set_piece_code(code);
    }
    pub fn set_tail_code(&mut self, code: &[u8]) {
        self.0.set_tail_code(code);
    }
    pub fn set_bag_code(&mut self, code: &[u8]) {
        self.0.set_bag_code(code);
    }

    /// A tree block's group: the Block contract ids (hex) to GET with it (the race).
    pub fn tail_group(&mut self, id: &[u8], block_hex: &str) -> Result<js_sys::Array, JsValue> {
        let b = bytes32("block", block_hex).map_err(err)?;
        Ok(self
            .0
            .tail_group(&b32(id)?, &b)
            .map_err(err)?
            .into_iter()
            .map(JsValue::from)
            .collect())
    }

    /// Settle a raced block: true once held (arrived, or rebuilt and verified from its group).
    pub fn tail_rebuild(&mut self, block_hex: &str) -> Result<bool, JsValue> {
        let b = bytes32("block", block_hex).map_err(err)?;
        self.0.tail_rebuild(&b).map_err(err)
    }

    /// How many rows wait in an open table's tail (a flush is due at `data::FLUSH_AT`).
    pub fn tail_pending(&mut self, id: &[u8]) -> Result<u32, JsValue> {
        Ok(self.0.tail(&b32(id)?).map_err(err)?.pending_rows() as u32)
    }

    pub fn flush_at() -> u32 {
        data::FLUSH_AT as u32
    }
    /// Whether a flush is due after a write (`data::flush_due`, the node's too).
    pub fn flush_due(pending: u32) -> bool {
        data::flush_due(pending as usize, 0)
    }
    /// A catalog row's PLACE (`data::catalog_place`, the node's too): "listed", "blinded" or "none".
    pub fn catalog_place(v: &str) -> String {
        match data::catalog_place(v.as_bytes()) {
            data::Place::Listed => "listed",
            data::Place::Blinded => "blinded",
            data::Place::None => "none",
        }
        .into()
    }
    /// A CATALOG ROW's place ("listed", "blinded", "none"), or null for a value that is not a catalog row
    /// (`data::catalog_row`: a card's own rows).
    pub fn catalog_row(v: &str) -> Option<String> {
        data::catalog_row(v.as_bytes()).map(|p| match p {
            data::Place::Listed => "listed".to_string(),
            data::Place::Blinded => "blinded".to_string(),
            data::Place::None => "none".to_string(),
        })
    }
    /// A catalog row for a place ("listed", "blinded", "none"), noted `at` (ms).
    pub fn catalog_value(place: &str, at: f64) -> Result<String, JsValue> {
        let p = match place {
            "listed" => data::Place::Listed,
            "blinded" => data::Place::Blinded,
            "none" => data::Place::None,
            _ => return Err(err(format!("no place {place:?}"))),
        };
        Ok(String::from_utf8(data::catalog_value(p, Some(at as u64))).expect("JSON"))
    }

    /// FLUSH an open table. `{ need: [Block contract ids] }` to GET first; or `{ params, seq, valueHash, puts:
    /// [[name, frames]] }`: send every put and see each accepted, THEN sign and `tail_commit` as for a write.
    pub fn tail_flush(&mut self, id: &[u8]) -> Result<js_sys::Object, JsValue> {
        self.flush_out(id, None)
    }

    /// REPLACE an open table with exactly `rows` (`[[key bytes, value bytes]]`) — a REPAIR for a table no key held
    /// here opens (its tree sealed over by another branch of the group); answered as `tail_flush` is.
    pub fn tail_replace(&mut self, id: &[u8], rows: js_sys::Array) -> Result<js_sys::Object, JsValue> {
        let mut given = Vec::new();
        for r in rows.iter() {
            let pair: js_sys::Array = r.dyn_into()?;
            let k = js_sys::Uint8Array::new(&pair.get(0)).to_vec();
            let v = js_sys::Uint8Array::new(&pair.get(1)).to_vec();
            given.push((k, v));
        }
        self.flush_out(id, Some(given))
    }

    pub(crate) fn flush_out(&mut self, id: &[u8], given: Option<Vec<(Vec<u8>, Vec<u8>)>>) -> Result<js_sys::Object, JsValue> {
        let id = b32(id)?;
        let out = js_sys::Object::new();
        match (match given {
            Some(rows) => self.0.tail_replace(&id, rows),
            None => self.0.tail_flush(&id),
        })
        .map_err(err)?
        {
            FlushOut::Need(blocks) => {
                let a: js_sys::Array = blocks.into_iter().map(JsValue::from).collect();
                js_sys::Reflect::set(&out, &"need".into(), &a.into())?;
            }
            FlushOut::Keys(epochs) => {
                let a: js_sys::Array = epochs
                    .into_iter()
                    .map(|e| JsValue::from(e as f64))
                    .collect();
                js_sys::Reflect::set(&out, &"keys".into(), &a.into())?;
            }
            FlushOut::Ready { seq, hash, puts } => {
                let params = self.0.tail(&id).map_err(err)?.params.clone();
                js_sys::Reflect::set(
                    &out,
                    &"params".into(),
                    &js_sys::Uint8Array::from(&params[..]).into(),
                )?;
                js_sys::Reflect::set(&out, &"seq".into(), &JsValue::from(seq as f64))?;
                js_sys::Reflect::set(
                    &out,
                    &"valueHash".into(),
                    &js_sys::Uint8Array::from(&hash[..]).into(),
                )?;
                let a: js_sys::Array = puts
                    .into_iter()
                    .map(|(name, f)| -> JsValue {
                        [JsValue::from(name), JsValue::from(frames(f))]
                            .into_iter()
                            .collect::<js_sys::Array>()
                            .into()
                    })
                    .collect();
                js_sys::Reflect::set(&out, &"puts".into(), &a.into())?;
            }
        }
        Ok(out)
    }

    /// A table's ASSET: `{ need: [contract hex] }`, `{ keys: [epoch] }`, or `{ groups: [{ k, slots: [[block hex,
    /// contract hex]] }] }`.
    pub fn tail_asset(&mut self, id: &[u8]) -> Result<js_sys::Object, JsValue> {
        let out = js_sys::Object::new();
        match self.0.tail_asset(&b32(id)?).map_err(err)? {
            AssetOut::Need(c) => set(&out, "need", &strings(c))?,
            AssetOut::Keys(e) => set(&out, "keys", &epochs(e))?,
            AssetOut::Ready(groups) => set(&out, "groups", asset_groups(groups)?)?,
        }
        Ok(out)
    }

    /// Its HISTORY's asset (`Core::tail_history_asset`): as `tail_asset`, of the roots logged since `keep_after` (ms),
    /// `lost` the contracts (hex) asked for and not there; with its groups, `lost`, `expired` and `unkeyed` — counts
    /// of what is not kept. Its slots name each block by its contract: what `tail_keep_put` takes.
    pub fn tail_history_asset(&mut self, id: &[u8], keep_after: f64, lost: Vec<String>) -> Result<js_sys::Object, JsValue> {
        let lost = lost.iter().map(|c| bytes32("contract", c)).collect::<Result<Vec<_>, _>>().map_err(err)?;
        let out = js_sys::Object::new();
        match self.0.tail_history_asset(&b32(id)?, keep_after as u64, &lost).map_err(err)? {
            HistoryOut::Need(c) => set(&out, "need", &strings(c))?,
            HistoryOut::Keys(e) => set(&out, "keys", &epochs(e))?,
            HistoryOut::Ready { groups, lost, expired, unkeyed } => {
                set(&out, "groups", asset_groups(groups)?)?;
                for (k, n) in [("lost", lost), ("expired", expired), ("unkeyed", unkeyed)] {
                    set(&out, k, &JsValue::from(n as f64))?;
                }
            }
        }
        Ok(out)
    }

    /// A block of the asset put again: `[name, frames]`, or null when it cannot be made here.
    pub fn tail_keep_put(&mut self, id: &[u8], block_hex: &str) -> Result<JsValue, JsValue> {
        let b = bytes32("block", block_hex).map_err(err)?;
        Ok(match self.0.tail_keep_put(&b32(id)?, &b).map_err(err)? {
            Some((name, f)) => [JsValue::from(name), JsValue::from(frames(f))]
                .into_iter()
                .collect::<js_sys::Array>()
                .into(),
            None => JsValue::NULL,
        })
    }

    /// The tail's signed state put again.
    pub fn tail_keep_state(&mut self, id: &[u8]) -> Result<js_sys::Array, JsValue> {
        Ok(frames(self.0.tail_keep_state(&b32(id)?).map_err(err)?))
    }
}
