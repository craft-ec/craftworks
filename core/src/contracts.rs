//! Contracts as such: put, get, follow, what was got, and the copies the node keeps of them.
use super::*;

impl Core {
    /// Frames of a PUT (`wire::frame_put`).
    pub fn frames_put(&mut self, p: &account::Put) -> Result<Vec<Vec<u8>>, String> {
        let s = self.stream();
        wire::frame_put(p.contract.clone(), p.state.clone(), s)
    }

    /// Frames asking the node for its connected peers (`wire::frame_connected_peers`): answered `{ kind: "peers" }`.
    pub fn frames_peers(&mut self) -> Result<Vec<Vec<u8>>, String> {
        let s = self.stream();
        wire::frame_connected_peers(s)
    }

    /// Frames of a GET of contract `id` (`wire::frame_get`, no subscription).
    pub fn frames_get(&mut self, id: [u8; 32]) -> Result<Vec<Vec<u8>>, String> {
        let s = self.stream();
        wire::frame_get(wire::contract_id(id), false, s)
    }

    /// Frames of a GET that also SUBSCRIBES this node to `id`: it asks the contract's peers, and keeps getting its
    /// updates (a node that holds a copy answers a plain GET from it).
    pub fn frames_follow(&mut self, id: [u8; 32]) -> Result<Vec<Vec<u8>>, String> {
        let s = self.stream();
        wire::frame_get(wire::contract_id(id), true, s)
    }

    /// Frames of a GET of `id` with its contract (`wire::frame_get_whole`): what `frames_copies_made` tells.
    pub fn frames_get_whole(&mut self, id: [u8; 32]) -> Result<Vec<Vec<u8>>, String> {
        let s = self.stream();
        wire::frame_get_whole(wire::contract_id(id), s)
    }

    /// ASK THE COPIES DELEGATE (`copies`: a person's own records, held to be put back), named `<key>:<code hash>`.
    pub fn frames_copies(&mut self, build: &str, req: &craftworks_copies::Request) -> Result<(u32, Vec<Vec<u8>>), String> {
        let key = build_named(build)?;
        let id = self.next_id;
        self.next_id += 1;
        let s = self.stream();
        let params = freenet_stdlib::prelude::Parameters::from(Vec::new());
        Ok((id, wire::frame_delegate_op(&key, &params, craftworks_copies::encode_request(id, req), s)?))
    }
    /// How `id` is made, as its GET brought it (`frames_get_whole`): told; and its code, kept for `code_of` until told.
    pub fn copies_made(&self, id: &[u8; 32]) -> Option<craftworks_copies::Request> {
        let (code, params) = self.made.get(id)?;
        Some(craftworks_copies::made(*id, code, params))
    }
    pub fn copies_code(&mut self, id: &[u8; 32]) -> Option<craftworks_copies::Request> {
        self.made.remove(id).map(|(code, _)| craftworks_copies::Request::Code { code })
    }

    /// ANOTHER APP's CONTRACT PUT as it is (a River room: `packages/river.js`), under the code its GET brought: `(id, frames)`.
    pub fn frames_put_as(&mut self, code: &[u8], params: &[u8], state: &[u8]) -> Result<(String, Vec<Vec<u8>>), String> {
        let (name, c, st) = wire::puts::contract(code, params, state);
        let s = self.stream();
        Ok((name, wire::frame_put(c, st, s)?))
    }

    /// ANOTHER APP's CONTRACT UPDATED: a delta for its own program to apply. `(id, frames)`.
    pub fn frames_update_as(&mut self, id: [u8; 32], code_hash: [u8; 32], delta: &[u8]) -> Result<(String, Vec<Vec<u8>>), String> {
        use freenet_stdlib::prelude::{CodeHash, ContractInstanceId, ContractKey};
        let key = ContractKey::from_id_and_code(ContractInstanceId::new(id), CodeHash::new(code_hash));
        let s = self.stream();
        Ok((key.id().encode(), wire::frame_update_delta(key, delta.to_vec(), s)?))
    }

    /// The state the node last sent for `id`.
    pub fn got(&self, id: &[u8; 32]) -> Option<&[u8]> {
        self.got.get(id).map(Vec::as_slice)
    }

    /// Mark `id` READ AND NOT THERE (the node found no such contract): the edition steps tell it from not read yet.
    pub fn not_there(&mut self, id: [u8; 32]) {
        self.got.insert(id, Vec::new());
    }

    /// The state the node sent for `id`, TAKEN (a file's fragments: read once, never kept here).
    pub fn take_got(&mut self, id: &[u8; 32]) -> Option<Vec<u8>> {
        self.got.remove(id)
    }

    /// A WRITE ITS NODE ASKED THIS PAGE TO CARRY (`Answer::Carry`, interim): its bytes PUT as they are — no byte made
    /// here — under the kind's code (the page's own). `(id, frames)`, the id as `frames_piece` names one.
    pub fn frames_carry(&mut self, kind: u8, params: &[u8], state: &[u8]) -> Result<(String, Vec<Vec<u8>>), String> {
        let code = match kind {
            craftworks_identity::CARRY_PIECE => &self.piece_code,
            craftworks_identity::CARRY_SEALED => &self.sealed_code,
            craftworks_identity::CARRY_BLOCK => &self.block_code,
            craftworks_identity::CARRY_TAIL => &self.tail_code,
            craftworks_identity::CARRY_BAG => &self.bag_code,
            k => return Err(format!("no carried kind {k}")),
        };
        if code.is_empty() {
            return Err(format!("the code of carried kind {kind} is not set"));
        }
        // (A piece, sealed or block is named by 32 bytes; a tail's or bag's parameters are its own — as the node put them.)
        let (name, c, st) = wire::puts::contract(code, params, state);
        let s = self.stream();
        Ok((name, wire::frame_put(c, st, s)?))
    }

    /// A COPY this page puts back (`craftworks_copies::Put`): as a carried write, under the page's own code of that hash —
    /// none here: `None`.
    pub fn frames_copy(&mut self, code: &[u8; 32], params: &[u8], state: &[u8]) -> Result<Option<(String, Vec<Vec<u8>>)>, String> {
        use craftworks_identity::{CARRY_BLOCK, CARRY_SEALED, CARRY_TAIL};
        let of = [(CARRY_TAIL, &self.tail_code), (CARRY_SEALED, &self.sealed_code), (CARRY_BLOCK, &self.block_code)];
        let Some(kind) = of.iter().find(|(_, c)| !c.is_empty() && craftworks_copies::code_hash(c) == *code).map(|c| c.0) else { return Ok(None) };
        self.frames_carry(kind, params, state).map(Some)
    }

    /// The codes a carried feed or bag is PUT under (`frames_carry`): the page's `tail-wasm` and `bag-wasm`.
    pub fn set_tail_code(&mut self, code: &[u8]) {
        self.tail_code = code.to_vec();
    }
    pub fn set_bag_code(&mut self, code: &[u8]) {
        self.bag_code = code.to_vec();
    }
}
