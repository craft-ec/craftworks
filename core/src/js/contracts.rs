//! Contracts by id: got, put, followed, copied; and the bags that hold a list of small items.
use super::*;

#[wasm_bindgen]
impl CraftworksCore {
    /// Frames asking the node for its connected peers.
    pub fn frames_peers(&mut self) -> Result<js_sys::Array, JsValue> {
        Ok(frames(self.0.frames_peers().map_err(err)?))
    }

    /// `[id hex, frames]` of a GET of contract `id` (32 bytes).
    pub fn frames_get(&mut self, id: &[u8]) -> Result<js_sys::Array, JsValue> {
        let id = b32(id)?;
        let f = self.0.frames_get(id).map_err(err)?;
        Ok([JsValue::from(hex(&id)), JsValue::from(frames(f))]
            .into_iter()
            .collect())
    }

    /// Frames of a GET of contract `id` with its contract (how it is made).
    pub fn frames_get_whole(&mut self, id: &[u8]) -> Result<js_sys::Array, JsValue> {
        Ok(frames(self.0.frames_get_whole(b32(id)?).map_err(err)?))
    }
    pub(crate) fn copies(&mut self, build: &str, r: craftworks_copies::Request) -> Result<js_sys::Array, JsValue> {
        let (id, f) = self.0.frames_copies(build, &r).map_err(err)?;
        Ok([JsValue::from(id), JsValue::from(frames(f))].into_iter().collect())
    }
    /// THE COPIES DELEGATE (`packages/copies.js`), each `[id, frames]`: a list handed (`ids`: 32 bytes each, one after
    /// the other; `root`: of a tree's blocks, its root), how a contract is made (none: `frames_get_whole` not answered), its code, what it holds.
    pub fn frames_copies_hand(&mut self, build: &str, list: &str, rank: u8, add: bool, ids: &[u8], root: Option<String>) -> Result<js_sys::Array, JsValue> {
        let ids = ids.chunks_exact(32).map(|b| b.try_into().expect("32")).collect();
        self.copies(build, craftworks_copies::Request::Hand { list: list.into(), rank, add, ids, root: root.map(|r| bytes32("root", &r)).transpose().map_err(err)? })
    }
    /// Every list whose name begins as one of `under` (one a line) let go.
    pub fn frames_copies_let_go(&mut self, build: &str, under: &str) -> Result<js_sys::Array, JsValue> {
        self.copies(build, craftworks_copies::Request::LetGo { under: under.lines().map(String::from).collect() })
    }
    pub fn frames_copies_made(&mut self, build: &str, id: &[u8]) -> Result<Option<js_sys::Array>, JsValue> {
        let r = self.0.copies_made(&b32(id)?);
        r.map(|r| self.copies(build, r)).transpose()
    }
    pub fn frames_copies_code(&mut self, build: &str, id: &[u8]) -> Result<Option<js_sys::Array>, JsValue> {
        let r = self.0.copies_code(&b32(id)?);
        r.map(|r| self.copies(build, r)).transpose()
    }
    pub fn copies_told(&mut self, id: &[u8]) -> Result<(), JsValue> {
        self.0.made.remove(&b32(id)?);
        Ok(())
    }
    /// The code a contract asked whole was brought with (`frames_get_whole`), taken: or null.
    pub fn made_code(&mut self, id: &[u8]) -> Result<Option<Vec<u8>>, JsValue> {
        Ok(self.0.made.remove(&b32(id)?).map(|m| m.0))
    }
    /// A CONTRACT THIS NODE HOLDS, PUT AGAIN as it holds it (`frames_get_whole` answered: how it is made, and its state, both
    /// taken): `[id base58, frames]`, or null.
    pub fn frames_again(&mut self, id: &[u8]) -> Result<Option<js_sys::Array>, JsValue> {
        let id = b32(id)?;
        // (A table open here, or a block one holds, took the state it brought.)
        let state = self.0.take_got(&id).or_else(|| self.0.held.get(&id).cloned()).or_else(|| self.0.tail(&id).ok().map(|t| t.state().to_vec()));
        let (Some((code, params)), Some(state)) = (self.0.made.remove(&id), state) else { return Ok(None) };
        self.frames_put_as(&code, &params, &state).map(Some)
    }
    /// `[id base58, frames]` of a PUT of another app's contract as it is.
    pub fn frames_put_as(&mut self, code: &[u8], params: &[u8], state: &[u8]) -> Result<js_sys::Array, JsValue> {
        let (id, f) = self.0.frames_put_as(code, params, state).map_err(err)?;
        Ok([JsValue::from(id), JsValue::from(frames(f))].into_iter().collect())
    }
    /// `[id base58, frames]` of a delta to another app's contract.
    pub fn frames_update_as(&mut self, id: &[u8], code_hash: &[u8], delta: &[u8]) -> Result<js_sys::Array, JsValue> {
        let (id, f) = self.0.frames_update_as(b32(id)?, b32(code_hash)?, delta).map_err(err)?;
        Ok([JsValue::from(id), JsValue::from(frames(f))].into_iter().collect())
    }
    pub fn frames_copies_clear(&mut self, build: &str) -> Result<js_sys::Array, JsValue> {
        self.copies(build, craftworks_copies::Request::Clear)
    }
    /// A table's head or blocks not found: its copies, if there are any (`after`, hex: past that one), and the PUT of
    /// one of them, `[id, frames]` (nothing: its code is not this page's).
    pub fn frames_copies_back(&mut self, build: &str, id: &[u8], after: Option<String>) -> Result<js_sys::Array, JsValue> {
        self.copies(build, craftworks_copies::Request::Back { id: b32(id)?, after: after.map(|a| bytes32("after", &a)).transpose().map_err(err)? })
    }
    pub fn frames_copy(&mut self, code: &str, params: &str, state: &str) -> Result<Option<js_sys::Array>, JsValue> {
        let (p, st) = (unhex(params).ok_or_else(|| err("params hex".into()))?, unhex(state).ok_or_else(|| err("state hex".into()))?);
        let x = self.0.frames_copy(&bytes32("code", code).map_err(err)?, &p, &st).map_err(err)?;
        Ok(x.map(|(id, f)| [JsValue::from(id), JsValue::from(frames(f))].into_iter().collect()))
    }
    pub fn frames_copies_status(&mut self, build: &str) -> Result<js_sys::Array, JsValue> {
        self.copies(build, craftworks_copies::Request::Status)
    }

    /// `[id hex, frames]` of a GET of contract `id` that subscribes this node to it (its newest, and what follows).
    pub fn frames_follow(&mut self, id: &[u8]) -> Result<js_sys::Array, JsValue> {
        let id = b32(id)?;
        let f = self.0.frames_follow(id).map_err(err)?;
        Ok([JsValue::from(hex(&id)), JsValue::from(frames(f))]
            .into_iter()
            .collect())
    }

    /// A person's INBOX: its address (the bag's params) from their DID — every sender computes the same.
    pub fn inbox_address(did: &[u8]) -> Result<js_sys::Uint8Array, JsValue> {
        Ok(js_sys::Uint8Array::from(
            &craftworks_identity::inbox_address(&b32(did)?)[..],
        ))
    }

    /// An INVITE CODE's bag address (`identity::invite_address`; `open <space id>`: an open space's).
    pub fn invite_address(code: &str) -> js_sys::Uint8Array {
        js_sys::Uint8Array::from(&craftworks_identity::invite_address(code)[..])
    }

    /// SEAL `data` to a public key (`identity::seal_to`), with a one-time key the page draws (`eph`, 32 bytes).
    pub fn seal_to(
        public: &[u8],
        data: &[u8],
        eph: &[u8],
    ) -> Result<js_sys::Uint8Array, JsValue> {
        Ok(js_sys::Uint8Array::from(
            &craftworks_identity::seal_to(&b32(public)?, data, b32(eph)?)[..],
        ))
    }
    /// `[id hex, frames, the state put]`: ADD an item carrying `payload` to the bag at `address` (the work found here: the sender's
    /// `[id hex, frames]`: ADD an item carrying `payload` to the bag at `address` (the work found here: the sender's
    /// cost), as a PUT the host merges into what it holds. An empty payload: the empty bag (made).
    pub fn bag_add(
        &mut self,
        bag_code: &[u8],
        address: &[u8],
        payload: &[u8],
    ) -> Result<js_sys::Array, JsValue> {
        let items = if payload.is_empty() {
            Vec::new()
        } else {
            vec![craftworks_account::bags::grind(address, payload)]
        };
        let state = craftworks_bag_contract::encode(address, &items);
        let (_, c, _) = wire::puts::contract(bag_code, address, &[]);
        let id: [u8; 32] = c
            .key()
            .id()
            .as_bytes()
            .try_into()
            .map_err(|_| err("a contract id is 32 bytes".into()))?;
        // (Into a bag held here that is FULL: with the work it takes to be kept — the node's rule too.)
        let state = match self.0.got(&id) {
            Some(held) => craftworks_account::bags::over(address, held, &state),
            None => state,
        };
        let (_, c, w) = wire::puts::contract(bag_code, address, &state);
        let s = self.0.stream();
        let f = wire::frame_put(c, w, s).map_err(err)?;
        Ok([JsValue::from(hex(&id)), JsValue::from(frames(f)), JsValue::from(js_sys::Uint8Array::from(&state[..]))]
            .into_iter()
            .collect())
    }

    /// The bag at `address`'s contract id (hex): to GET it.
    pub fn bag_id(bag_code: &[u8], address: &[u8]) -> Result<String, JsValue> {
        let (_, c, _) = wire::puts::contract(bag_code, address, &[]);
        Ok(hex(&c.key().id().as_bytes()[..32]))
    }

    /// The PAYLOADS of the bag the node last sent (by contract id, hex), each as bytes; null if none was got.
    pub fn bag_payloads(&self, address: &[u8], id_hex: &str) -> Result<JsValue, JsValue> {
        let id = bytes32("bag", id_hex).map_err(err)?;
        let Some(st) = self.0.got(&id) else {
            return Ok(JsValue::NULL);
        };
        let items = craftworks_bag_contract::read(address, st)
            .ok_or_else(|| err("that bag does not read".into()))?;
        Ok(items
            .iter()
            .map(|i| {
                JsValue::from(js_sys::Uint8Array::from(craftworks_bag_contract::payload(
                    i,
                )))
            })
            .collect::<js_sys::Array>()
            .into())
    }

    /// The 32 bytes of a contract id written in base58 (as in a `/v1/contract/web/<id>/` path).
    pub fn id_bytes(id: &str) -> Result<js_sys::Uint8Array, JsValue> {
        let i = freenet_stdlib::prelude::ContractInstanceId::from_base58(id)
            .map_err(|e| err(format!("not a contract id: {e}")))?;
        Ok(js_sys::Uint8Array::from(&i[..]))
    }
    /// Mark a contract READ AND NOT THERE (its GET failed: no such contract).
    pub fn not_there(&mut self, id: &[u8]) -> Result<(), JsValue> {
        self.0.not_there(b32(id)?);
        Ok(())
    }
    // ---- THE EXPLORER (owner 10-11: "more transparent … like a block explorer"): what each public record holds ----

    /// Is a chained bag of these items (payloads) FULL (`bag::chained::full`: by count or by bytes)?
    pub fn chained_full(items: js_sys::Array) -> bool {
        craftworks_bag_contract::chained::full(items.iter().map(|x| js_sys::Uint8Array::from(x).length() as usize))
    }
    /// A FOLLOWED contract's state as held (hex id) — its first read's, or its newest push's: or null. Not taken: it
    /// is the page's copy (FOUNDATION §2 R6), read as often as wanted with no GET.
    pub fn held_state(&self, id_hex: &str) -> Result<JsValue, JsValue> {
        let id = bytes32("held", id_hex).map_err(err)?;
        Ok(self.0.got(&id).map(|s| JsValue::from(js_sys::Uint8Array::from(s))).unwrap_or(JsValue::NULL))
    }

    /// The state the node sent for an immutable read (a block, a file piece: hex id), taken — freed once used: or null.
    pub fn take_got(&mut self, id_hex: &str) -> Result<JsValue, JsValue> {
        let id = bytes32("got", id_hex).map_err(err)?;
        Ok(self
            .0
            .take_got(&id)
            .map(|s| JsValue::from(js_sys::Uint8Array::from(&s[..])))
            .unwrap_or(JsValue::NULL))
    }
}

/// The node's client-API URL on this machine (`wire::ws_url`: loopback only, native encoding), at the host the page
/// was served from (`localhost` and `127.0.0.1` are different origins to the node).
#[wasm_bindgen]
pub fn ws_url(host: &str, port: u16) -> Result<String, JsValue> {
    wire::ws_url(host, port).map_err(err)
}
