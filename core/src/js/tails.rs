//! Tails: opened, read by row, written a step at a time, and their versioned copies.
use super::*;

#[wasm_bindgen]
impl CraftworksCore {
    /// Open one of the account's tables under its data key: its contract id (hex).
    pub fn tail_open(
        &mut self,
        tail_code: &[u8],
        key: &[u8],
        table: &str,
    ) -> Result<String, JsValue> {
        if table.is_empty() || table.len() > 32 {
            return Err(err("a table's name is 1 to 32 bytes".into()));
        }
        Ok(hex(&self.0.tail_open(tail_code, &b32(key)?, table)))
    }

    /// `[id hex, frames]`: read an open tail and follow it.
    pub fn tail_get(&mut self, id: &[u8]) -> Result<js_sys::Array, JsValue> {
        let id = b32(id)?;
        let f = self.0.frames_tail_get(&id).map_err(err)?;
        Ok([JsValue::from(hex(&id)), JsValue::from(frames(f))]
            .into_iter()
            .collect())
    }

    /// Forget what this page holds of an open table (a write the node refused, so the local step never landed):
    /// read it again before the next write.
    pub fn tail_reset(&mut self, id: &[u8]) -> Result<(), JsValue> {
        self.0.tail(&b32(id)?).map_err(err)?.reset();
        Ok(())
    }

    /// Mark an open tail as absent from the network (a GET found none): its first write is a PUT.
    pub fn tail_absent(&mut self, id: &[u8]) -> Result<(), JsValue> {
        self.0.tail(&b32(id)?).map_err(err)?.on_network = false;
        Ok(())
    }

    /// The next write to an open tail: set `key` to `value` (empty value: delete). Returns `{ params, seq,
    /// valueHash }`, what the identity delegate signs; nothing moves until `tail_commit`.
    pub fn tail_prepare(
        &mut self,
        id: &[u8],
        key: &[u8],
        value: &[u8],
    ) -> Result<js_sys::Object, JsValue> {
        let o = self.0.tail(&b32(id)?).map_err(err)?;
        if o.writes.is_none() && !o.public {
            return Err(err(if o.group {
                "no generation of its group to write with yet (the tree not clean): not written".into()
            } else {
                "this table's key is not held here: it cannot be written".into()
            }));
        }
        // (Refused: WHICH limit, with the sizes — `data::Open::row_refusal`, never a guess.)
        let Some((seq, hash)) = o.prepare_row(key, value) else {
            return Err(err(format!("the tail refuses that write: {}", o.row_refusal(key, value))));
        };
        prepared(&o.params, seq, hash)
    }

    /// SEVERAL ROWS in ONE step (`data::Open::prepare_rows`, the node's door for the same): `rows` is `[[key, value]]`
    /// (bytes; an empty value deletes). Returns what `tail_prepare` returns; refused, the first row the tail refuses
    /// named (or the step's size).
    pub fn tail_prepare_rows(&mut self, id: &[u8], rows: js_sys::Array) -> Result<js_sys::Object, JsValue> {
        let rows: Vec<(Vec<u8>, Vec<u8>)> = rows
            .iter()
            .map(|r| {
                let a = js_sys::Array::from(&r);
                (js_sys::Uint8Array::new(&a.get(0)).to_vec(), js_sys::Uint8Array::new(&a.get(1)).to_vec())
            })
            .collect();
        let o = self.0.tail(&b32(id)?).map_err(err)?;
        if o.writes.is_none() && !o.public {
            return Err(err(if o.group {
                "no generation of its group to write with yet (the tree not clean): not written".into()
            } else {
                "this table's key is not held here: it cannot be written".into()
            }));
        }
        let Some((seq, hash)) = o.prepare_rows(&rows) else {
            let why = rows.iter().map(|(k, v)| o.row_refusal(k, v)).find(|w| !w.contains("operation(s) at step")).unwrap_or_else(|| format!("{} rows in one step: not a step the tail takes", rows.len()));
            return Err(err(format!("the tail refuses that write: {why}")));
        };
        prepared(&o.params, seq, hash)
    }

    /// HISTORY (`data::ROOT_LOG`): the table's tree root now (hex, or null), and the roots it had — `[[at, root]]`,
    /// oldest first (each with when it was replaced).
    pub fn tail_root(&mut self, id: &[u8]) -> Result<JsValue, JsValue> {
        Ok(match self.0.tail(&b32(id)?).map_err(err)?.root() {
            Some(r) => JsValue::from(hex(&r)),
            None => JsValue::NULL,
        })
    }
    pub fn tail_root_log(&mut self, id: &[u8]) -> Result<js_sys::Array, JsValue> {
        Ok(self
            .0
            .tail(&b32(id)?)
            .map_err(err)?
            .root_log()
            .into_iter()
            .map(|(at, r)| -> JsValue { [JsValue::from(at as f64), JsValue::from(hex(&r))].into_iter().collect::<js_sys::Array>().into() })
            .collect())
    }
    /// The step LOGGING `root` (just replaced by a flush, at `at` ms) after `prior` (`tail_root_log` read BEFORE that
    /// flush: a flush drops the log), keeping what is newer than `keep_after` and at most `max`: `{ params, seq,
    /// valueHash }` to sign, or null (nothing to log).
    pub fn tail_log_root(&mut self, id: &[u8], prior: js_sys::Array, root: &str, at: f64, keep_after: f64, max: u32) -> Result<JsValue, JsValue> {
        let cid = |s: &str| -> Option<[u8; 32]> { (0..32).map(|i| u8::from_str_radix(s.get(2 * i..2 * i + 2)?, 16).ok()).collect::<Option<Vec<u8>>>()?.try_into().ok() };
        let prior: Vec<(u64, [u8; 32])> = prior
            .iter()
            .filter_map(|e| {
                let a = js_sys::Array::from(&e);
                Some((a.get(0).as_f64()? as u64, cid(&a.get(1).as_string()?)?))
            })
            .collect();
        let root = cid(root).ok_or_else(|| err("not a root".into()))?;
        let id = b32(id)?;
        match self.0.tail_log_root(&id, &prior, root, at as u64, keep_after as u64, max as usize).map_err(err)? {
            Some((seq, hash)) => Ok(prepared(&self.0.tail(&id).map_err(err)?.params, seq, hash)?.into()),
            None => Ok(JsValue::NULL),
        }
    }
    /// A row's value in the tree at an earlier `root` (hex; its history): `{ value }` (bytes, or null: no such row
    /// then), or `{ fetch }` — Block contract ids to GET first (their answers through `take`), or `{ keys }` — epochs
    /// whose keys to get first (its tree is under an earlier one) — then ask again.
    pub fn tail_value_at(&mut self, id: &[u8], root: &str, key: &[u8]) -> Result<JsValue, JsValue> {
        let cid: [u8; 32] = (0..32)
            .map(|i| u8::from_str_radix(root.get(2 * i..2 * i + 2).unwrap_or("zz"), 16).ok())
            .collect::<Option<Vec<u8>>>()
            .and_then(|v| v.try_into().ok())
            .ok_or_else(|| err("not a root".into()))?;
        let out = js_sys::Object::new();
        match self.0.tail_value_at(&b32(id)?, &cid, key).map_err(err)? {
            OldRead::Need(fetch) => set(&out, "fetch", &strings(fetch))?,
            OldRead::Keys(e) => set(&out, "keys", &epochs(e))?,
            OldRead::Ready(v) => set(&out, "value", &v.map(|b| JsValue::from(js_sys::Uint8Array::from(&b[..]))).unwrap_or(JsValue::NULL))?,
        }
        Ok(out.into())
    }

    /// SKIP AHEAD (`data::Open::skip_to`): the prepared step moved past `last` (the identity signed through it; the
    /// network, which answered, holds less): the step to sign, or null.
    pub fn tail_skip(&mut self, id: &[u8], last: f64) -> Result<JsValue, JsValue> {
        let o = self.0.tail(&b32(id)?).map_err(err)?;
        match o.skip_to(last as u64) {
            Some((seq, hash)) => Ok(prepared(&o.params, seq, hash)?.into()),
            None => Ok(JsValue::NULL),
        }
    }

    /// The table's own key (from the identity delegate): rows and blocks under it read, its blocks' addresses come
    /// from it, and — until an epoch's key is given — writes are sealed with it.
    /// An open tail's rows AS STORED (bytes: a feed's are versions, for the `feed` package), `[[key, value]]`, once
    /// read to the end; `null` while its view still needs blocks or keys (settle it, then ask again).
    pub fn tail_raw(&mut self, id: &[u8]) -> Result<JsValue, JsValue> {
        match self.0.tail(&b32(id)?).map_err(err)?.opened().map_err(err)? {
            data::Step::Ready(rows) => Ok(rows
                .into_iter()
                .map(|(k, v)| -> JsValue {
                    [
                        JsValue::from(js_sys::Uint8Array::from(&k[..])),
                        JsValue::from(js_sys::Uint8Array::from(&v[..])),
                    ]
                    .into_iter()
                    .collect::<js_sys::Array>()
                    .into()
                })
                .collect::<js_sys::Array>()
                .into()),
            _ => Ok(JsValue::NULL),
        }
    }

    /// The key an open tail is under (its writer's), and the sequence its next write will have.
    /// DID A STEP OF THIS TAIL LAND (`tail::landed`, the one rule): the step as it was SIGNED (`seq`, `hash`: what
    /// `tail_prepare` gave), never what this page holds by now — another writer's step pushed before the answer
    /// takes its place here, and was then found "landed" for it (12-25: from the code and its test, not met live). Against the contract's summary the node gave with its UPDATE answer (hex), or with none given,
    /// against what this page HOLDS of the tail. `false` — it did not (another writer's step took it first and the
    /// contract ignored this one: 11-26, k95, 28 steps answered "updated" and lost); `true` — it did; `null` — not
    /// known (no summary, or a later step's).
    pub fn tail_landed(&mut self, id: &[u8], seq: f64, hash: &[u8], summary_hex: Option<String>) -> Result<JsValue, JsValue> {
        let mine = [&(seq as u64).to_le_bytes()[..], hash].concat();
        let against = match summary_hex {
            Some(s) => unhex(&s).unwrap_or_default(),
            None => self.0.tail(&b32(id)?).map_err(err)?.writer.summary(),
        };
        Ok(tail::landed(&mine, &against).map_or(JsValue::NULL, JsValue::from_bool))
    }

    pub fn tail_next(&mut self, id: &[u8]) -> Result<f64, JsValue> {
        Ok((self.0.tail(&b32(id)?).map_err(err)?.writer.seq() + 1) as f64)
    }

    /// Make an open tail PUBLIC (a person's card): rows in the clear.
    pub fn tail_public(&mut self, id: &[u8]) -> Result<(), JsValue> {
        self.0.tail(&b32(id)?).map_err(err)?.public = true;
        Ok(())
    }

    pub fn tail_seal(&mut self, id: &[u8], key: &[u8]) -> Result<(), JsValue> {
        self.0
            .tail(&b32(id)?)
            .map_err(err)?
            .set_table_key(b32(key)?);
        Ok(())
    }

    /// SEALED BY A GROUP (`data::Open::group_sealed`): its table key never written with — only a current epoch's.
    pub fn tail_group_sealed(&mut self, id: &[u8]) -> Result<(), JsValue> {
        self.0.tail(&b32(id)?).map_err(err)?.group_sealed();
        Ok(())
    }
    /// NO GENERATION TO WRITE WITH now (the writing mark cleared: the tree places one the list puts out).
    pub fn tail_no_writing(&mut self, id: &[u8]) -> Result<(), JsValue> {
        self.0.tail(&b32(id)?).map_err(err)?.no_writing_epoch();
        Ok(())
    }
    /// An epoch's key for an open table (from the identity delegate; empty: it has none for that epoch). `current`:
    /// new rows and blocks are sealed with it.
    pub fn tail_epoch_key(
        &mut self,
        id: &[u8],
        epoch: f64,
        key: &[u8],
        current: bool,
    ) -> Result<(), JsValue> {
        let k = if key.is_empty() {
            None
        } else {
            Some(b32(key)?)
        };
        self.0
            .tail(&b32(id)?)
            .map_err(err)?
            .epoch_key(epoch as u64, k, current);
        Ok(())
    }

    /// An ALTERNATE key of an epoch for an open table (a group branch that lost the race for that epoch, `keys`'
    /// heal): read with, never written with — rows opened with it are sealed over to the epoch's own key.
    pub fn tail_epoch_key_also(
        &mut self,
        id: &[u8],
        epoch: f64,
        key: &[u8],
    ) -> Result<(), JsValue> {
        let k = b32(key)?;
        self.0
            .tail(&b32(id)?)
            .map_err(err)?
            .epoch_key_also(epoch as u64, k);
        Ok(())
    }

    /// SEAL OVER up to `n` of the table's plaintext rows from before sealing, as one step: `{ params, seq,
    /// valueHash }` to sign as for a write, or null when none are left.
    pub fn tail_migrate(&mut self, id: &[u8], n: u32) -> Result<JsValue, JsValue> {
        let o = self.0.tail(&b32(id)?).map_err(err)?;
        match o.migrate(n as usize) {
            Some((seq, hash)) => Ok(prepared(&o.params, seq, hash)?.into()),
            None => Ok(JsValue::NULL),
        }
    }

    /// The delegate's signature (hex) for the prepared write: `[kind, frames]`, kind "put" or "update" — or
    /// `["held", wait_ms]`: an UPDATE within `data::UPDATE_GAP_MS` of this page's last one of the tail (`now_ms`).
    pub fn tail_commit(&mut self, id: &[u8], sig_hex: &str, now_ms: f64) -> Result<js_sys::Array, JsValue> {
        let id = b32(id)?;
        let sig: [u8; 64] = unhex(sig_hex)
            .and_then(|b| b.try_into().ok())
            .ok_or_else(|| err("not a signature".into()))?;
        // READ ONCE: a commit replaces the table's held blocks with what its write staged (taken BEFORE any block
        // that arrived since) — the blocks read meanwhile kept, never dropped to be fetched again.
        let open = self.0.tail(&id).map_err(err)?;
        let held = open.blocks.0.clone();
        let send = open
            .commit(sig)
            .ok_or_else(|| err("the signature does not cover that write".into()))?;
        for (cid, body) in held {
            open.blocks.0.entry(cid).or_insert(body);
        }
        let kind = if matches!(send, data::Send::Put(_)) {
            "put"
        } else {
            "update"
        };
        // (A WRITE IS SPACED — `Core::send_spaced`: `["held", wait_ms]`, then `tail_send_held` after the wait.)
        match self.0.send_spaced(&id, send, now_ms as u64).map_err(err)? {
            Ok(f) => Ok([JsValue::from(kind), JsValue::from(frames(f))].into_iter().collect()),
            Err(wait) => Ok([JsValue::from("held"), JsValue::from(wait as f64)].into_iter().collect()),
        }
    }
    /// A HELD write's turn (`tail_commit` answered `["held", wait_ms]`, the wait over): `["update", frames]` of its
    /// own delta.
    pub fn tail_send_held(&mut self, id: &[u8], now_ms: f64) -> Result<js_sys::Array, JsValue> {
        let f = self.0.send_held(&b32(id)?, now_ms as u64).map_err(err)?;
        Ok([JsValue::from("update"), JsValue::from(frames(f))].into_iter().collect())
    }

    /// VERSIONED COPIES (`Core::frames_tail_versioned`): `[its contract's name, the PUT's frames]` of tail `id`'s copy at
    /// its head, or null.
    pub fn tail_versioned_put(&mut self, id: &[u8]) -> Result<JsValue, JsValue> {
        Ok(match self.0.frames_tail_versioned(&b32(id)?).map_err(err)? {
            Some((name, f)) => [JsValue::from(name), JsValue::from(frames(f))].into_iter().collect::<js_sys::Array>().into(),
            None => JsValue::NULL,
        })
    }
    /// The seq tail `id` is held at here (0: none).
    pub fn tail_seq(&mut self, id: &[u8]) -> Result<f64, JsValue> {
        Ok(self.0.tail(&b32(id)?).map(|o| o.seq() as f64).unwrap_or(0.0))
    }
    /// THE DEVICES a person's CARD names (`card`: its credentials, bytes each) that their devices contract as held
    /// here lacks (`account::versioned::devices_lacking`, the node's too): `{ id, params, elements: [hex] }` — each
    /// read from its copy (`node.versionedElement`).
    pub fn devices_lacking(&self, devices_code: &[u8], idlog_code: &[u8], did: &[u8], card: js_sys::Array) -> Result<JsValue, JsValue> {
        let did = b32(did)?;
        let p = account::devices_put(devices_code, idlog_code, &did, &[]);
        let params = p.contract.params().as_ref().to_vec();
        let held = self.0.got(&p.id_bytes).filter(|s| !s.is_empty());
        // (Only a devices contract READ here lacks anything: not read, or absent — its card names the devices itself.)
        let els = held.map(|st| account::versioned::devices_lacking(&params, Some(st), &bytes_list(&card))).unwrap_or_default();
        let o = js_sys::Object::new();
        js_sys::Reflect::set(&o, &"id".into(), &hex(&p.id_bytes).into())?;
        js_sys::Reflect::set(&o, &"params".into(), &js_sys::Uint8Array::from(&params[..]).into())?;
        js_sys::Reflect::set(&o, &"elements".into(), &els.iter().map(|e| JsValue::from(hex(e))).collect::<js_sys::Array>().into())?;
        Ok(o.into())
    }
    /// A SET's COPIES (`Core::frames_set_versioned`): `[[copy name, frames], …]` of a write of set `x` (`kind`:
    /// "devices" | "writers" | "bag"; `params`; the `state` its PUT carries).
    pub fn set_versioned_puts(&mut self, x: &[u8], kind: &str, params: &[u8], state: &[u8]) -> Result<js_sys::Array, JsValue> {
        let k = account::versioned::Kind::parse(kind).ok_or_else(|| err(format!("not a set kind: {kind}")))?;
        Ok(self.0.frames_set_versioned(&b32(x)?, k, params, state).map_err(err)?.into_iter().map(|(n, f)| [JsValue::from(n), JsValue::from(frames(f))].into_iter().collect::<js_sys::Array>()).collect())
    }
    /// THE READ RULE FOR A SET (`Core::versioned_wanted_element`): the copy to read (hex), or null.
    pub fn versioned_wanted_element(&self, x: &[u8], kind: &str, params: &[u8], element: &[u8]) -> Result<JsValue, JsValue> {
        let k = account::versioned::Kind::parse(kind).ok_or_else(|| err(format!("not a set kind: {kind}")))?;
        Ok(self.0.versioned_wanted_element(&b32(x)?, k, params, &b32(element)?).map(|v| JsValue::from(hex(&v))).unwrap_or(JsValue::NULL))
    }
    /// A SET's COPY READ (`Core::frames_versioned_take_element`): the UPDATE frames, or null (a miss). Its state taken
    /// from what the node sent (`take_got` of the copy's id); `code`: the set's contract code.
    pub fn versioned_take_element(&mut self, code: &[u8], kind: &str, params: &[u8], copy_hex: &str, element: &[u8]) -> Result<JsValue, JsValue> {
        let k = account::versioned::Kind::parse(kind).ok_or_else(|| err(format!("not a set kind: {kind}")))?;
        let copy = bytes32("copy", copy_hex).map_err(err)?;
        let Some(state) = self.0.take_got(&copy) else { return Ok(JsValue::NULL) };
        Ok(match self.0.frames_versioned_take_element(code, k, params, &state, &b32(element)?).map_err(err)? {
            Some(f) => frames(f).into(),
            None => JsValue::NULL,
        })
    }
    /// A STANDING WAIT's RE-ASK (`data::standing_again_ms`, one rule page and node): ms after its `misses`-th miss.
    pub fn standing_again_ms(&self, misses: u32) -> f64 {
        data::standing_again_ms(misses) as f64
    }
    /// THE READ RULE (`Core::versioned_wanted`): the copy to read (hex), or null.
    pub fn versioned_wanted(&self, id: &[u8], named: f64) -> Result<JsValue, JsValue> {
        Ok(self.0.versioned_wanted(&b32(id)?, named as u64).map(|v| JsValue::from(hex(&v))).unwrap_or(JsValue::NULL))
    }
    /// A COPY READ (`Core::frames_versioned_take`): the UPDATE frames, or null (not a state at `named` or past it).
    /// Its state taken from what the node sent (`take_got` of the copy's id).
    pub fn versioned_take(&mut self, id: &[u8], copy_hex: &str, named: f64) -> Result<JsValue, JsValue> {
        let copy = bytes32("copy", copy_hex).map_err(err)?;
        let Some(state) = self.0.take_got(&copy) else { return Ok(JsValue::NULL) };
        Ok(match self.0.frames_versioned_take(&b32(id)?, &state, named as u64).map_err(err)? {
            Some(f) => frames(f).into(),
            None => JsValue::NULL,
        })
    }
}
