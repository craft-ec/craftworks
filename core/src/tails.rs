//! Tails: opened, written (one step at a time, spaced), and their versioned copies.
use super::*;

impl Core {
    /// Open the account's table `table` under the data key `key` (idempotent). Returns its contract id.
    ///
    /// ONE COPY PER CONTRACT (G2c 3c/3d.5): a state this page already HOLDS for the contract as a plain read (`got` — a
    /// read the node holds followed for it, `identity.followForNode`, before any table opened it) is TAKEN into the tail
    /// as it opens. The door answers a held contract from "the core's copy" (R6) and the core kept two: an answer lands
    /// in the tail only when one is open, else in `got` — a tail opened after held nothing, and its read answered
    /// "present at seq 0, no rows" (live upgrade gate on 82a575a, 12-06: B's reloaded page read A's card so, counted A
    /// no device, and never read a feed of A's).
    pub fn tail_open(&mut self, tail_code: &[u8], key: &[u8; 32], table: &str) -> [u8; 32] {
        let o = data::Open::new(tail_code, key, table);
        let id = o.id_bytes();
        let t = self.tails.entry(id).or_insert(o);
        #[cfg(test)]
        let take = !NO_GOT_INTO_TAIL.with(|f| f.get());
        #[cfg(not(test))]
        let take = true;
        if take && t.writer.seq() == 0 {
            if let Some(st) = self.got.get(&id) {
                t.absorb(st);
            }
        }
        id
    }

    pub fn tail(&mut self, id: &[u8; 32]) -> Result<&mut data::Open, String> {
        self.tails
            .get_mut(id)
            .ok_or_else(|| "that tail is not open".into())
    }

    /// Frames that send a committed write: the first as a PUT of the whole state, then UPDATEs of one delta each.
    pub fn frames_send(&mut self, id: &[u8; 32], send: data::Send) -> Result<Vec<Vec<u8>>, String> {
        let s = self.stream();
        let o = self.tail(id)?;
        match send {
            data::Send::Put(state) => {
                let (_, c, state) = wire::puts::contract(&o.code, &o.params, &state);
                wire::frame_put(c, state, s)
            }
            data::Send::Update(delta) => wire::frame_update_delta(
                wire::puts::contract(&o.code, &o.params, &[]).1.key(),
                delta,
                s,
            ),
        }
    }

    /// A COMMITTED STEP SENT, SPACED (`data::update_wait`, FOUNDATION "A WRITE IS SPACED"): a PUT, or an UPDATE at least
    /// `UPDATE_GAP_MS` after this page's last UPDATE of the tail — `Ok(Ok(frames))`, sent now; else `Ok(Err(wait_ms))`,
    /// HELD: after the wait, `send_held` sends it — AS ITS OWN DELTA, never folded into a whole state (a whole state
    /// absorbs by rank and would overwrite another device's step at that seq: live k95-long-tree on 68089d8, 12-06, the
    /// account's shared card). `now_ms`: the page's clock.
    pub fn send_spaced(&mut self, id: &[u8; 32], send: data::Send, now_ms: u64) -> Result<Result<Vec<Vec<u8>>, u64>, String> {
        if let data::Send::Update(_) = send {
            if let Some(wait) = data::update_wait(self.sent_at.get(id).copied(), now_ms) {
                self.held_send.insert(*id, send);
                return Ok(Err(wait));
            }
            self.sent_at.insert(*id, now_ms);
        }
        self.frames_send(id, send).map(Ok)
    }
    /// A HELD write's turn (`send_spaced`): its own delta, its time kept.
    pub fn send_held(&mut self, id: &[u8; 32], now_ms: u64) -> Result<Vec<Vec<u8>>, String> {
        let send = self.held_send.remove(id).ok_or("no write of that tail is held")?;
        self.sent_at.insert(*id, now_ms);
        self.frames_send(id, send)
    }

    /// VERSIONED COPIES (FOUNDATION §2 "VERSIONED COPIES"): the frames of the PUT of tail `id`'s copy at its head — the
    /// Sealed contract at `data::versioned_address(id, seq)`, its whole state (`data::Open::versioned`, the node's
    /// `write::signed_with` too: one rule). None before a first step, or past the copy's bounds.
    pub fn frames_tail_versioned(&mut self, id: &[u8; 32]) -> Result<Option<(String, Vec<Vec<u8>>)>, String> {
        let Some((params, state)) = self.tail(id)?.versioned() else { return Ok(None) };
        if self.sealed_code.is_empty() {
            return Err("the Sealed code is not set (set_sealed_code)".into());
        }
        let s = self.stream();
        let c = wire::block::block_contract(&self.sealed_code, &params);
        // (Named as the node names its answer — a waiter matches its OWN put, never the step's.)
        let name = c.key().id().encode();
        wire::frame_put(c, freenet_stdlib::prelude::WrappedState::new(state), s).map(|f| Some((name, f)))
    }
    /// THE READ RULE, the page's half (`data::behind`, the node's `versioned::want` too): tail `id` as held here, a record
    /// naming its step `named` — the contract id of V(id, named) to read (plainly: never held, the network answers), or
    /// none (held at it or past it; the Sealed code not set).
    pub fn versioned_wanted(&self, id: &[u8; 32], named: u64) -> Option<[u8; 32]> {
        if self.sealed_code.is_empty() {
            return None;
        }
        let held = self.tails.get(id).map(|o| o.seq());
        let addr = data::behind(id, held, named)?;
        let c = wire::block::block_contract(&self.sealed_code, &addr);
        c.key().id().as_bytes().try_into().ok()
    }
    /// A COPY READ (`versioned_wanted`'s answer): taken into tail `id` here when it verifies as its state at `named` or
    /// past it — and the frames of an UPDATE of `id` on this page's node with it (merged there by its contract, its
    /// subscribers told: the node's delegate too). None: not such a state (a forged copy is a miss).
    pub fn frames_versioned_take(&mut self, id: &[u8; 32], state: &[u8], named: u64) -> Result<Option<Vec<Vec<u8>>>, String> {
        let s = self.stream();
        let o = self.tail(id)?;
        if data::tail_state_seq(&o.params, state).is_none_or(|q| q < named) {
            return Ok(None);
        }
        o.absorb(state);
        let key = wire::puts::contract(&o.code, &o.params, &[]).1.key();
        wire::frame_update_delta(key, state.to_vec(), s).map(Some)
    }

    /// VERSIONED COPIES OF A SET (G2c 3c/3d.7, `account::versioned` — the node's `versioned::wrote_element` too): the PUTs
    /// of the copies a write of set `x` (a `kind` set under `params`, the `state` its PUT carries) puts beside it — one
    /// per element, `V(x, element)`, its one-element state: `(the copy contract's name, the PUT's frames)` each.
    pub fn frames_set_versioned(&mut self, x: &[u8; 32], kind: account::versioned::Kind, params: &[u8], state: &[u8]) -> Result<Vec<(String, Vec<Vec<u8>>)>, String> {
        if self.sealed_code.is_empty() {
            return Err("the Sealed code is not set (set_sealed_code)".into());
        }
        let mut out = Vec::new();
        for (el, one) in account::versioned::puts(kind, params, state) {
            if !data::versioned_fits(&one) {
                continue;
            }
            let s = self.stream();
            let c = wire::block::block_contract(&self.sealed_code, &data::versioned_address(x, &data::element_version(&el)));
            let name = c.key().id().encode();
            out.push((name, wire::frame_put(c, freenet_stdlib::prelude::WrappedState::new(one), s)?));
        }
        Ok(out)
    }
    /// THE READ RULE FOR A SET, the page's half (`data::behind_element`, the node's `versioned::want_element`): set `x` as
    /// the node last sent it here LACKS `element` a record names — the id of V(x, element) to read; none: held, or no
    /// Sealed code set.
    pub fn versioned_wanted_element(&self, x: &[u8; 32], kind: account::versioned::Kind, params: &[u8], element: &[u8; 32]) -> Option<[u8; 32]> {
        if self.sealed_code.is_empty() {
            return None;
        }
        let has = account::versioned::holds(kind, params, self.got(x).filter(|s| !s.is_empty()), element);
        let addr = data::behind_element(x, has, element)?;
        wire::block::block_contract(&self.sealed_code, &addr).key().id().as_bytes().try_into().ok()
    }
    /// A SET's COPY READ (`versioned_wanted_element`'s answer, `state`): taken when it holds `element` — merged into what
    /// is held here by the set's union, and the frames of an UPDATE of `x` (`code` its contract's code) with its
    /// one-element state on this page's node. None: a miss (another element, a forged copy).
    pub fn frames_versioned_take_element(&mut self, code: &[u8], kind: account::versioned::Kind, params: &[u8], state: &[u8], element: &[u8; 32]) -> Result<Option<Vec<Vec<u8>>>, String> {
        let Some(one) = account::versioned::take(kind, params, state, element) else { return Ok(None) };
        let (_, c, _) = wire::puts::contract(code, params, &[]);
        let x: [u8; 32] = c.key().id().as_bytes().try_into().map_err(|_| "a contract id is 32 bytes")?;
        let held = self.got(&x).filter(|s| !s.is_empty()).map(<[u8]>::to_vec);
        if let Some(m) = account::versioned::merge(kind, params, held.as_deref(), &one) {
            self.got.insert(x, m);
        }
        let s = self.stream();
        wire::frame_update_delta(c.key(), one, s).map(Some)
    }

    /// Frames of a GET of an open tail, subscribing (so other devices' writes arrive as they land).
    pub fn frames_tail_get(&mut self, id: &[u8; 32]) -> Result<Vec<Vec<u8>>, String> {
        let s = self.stream();
        wire::frame_get(wire::contract_id(*id), true, s)
    }

    pub(crate) fn tail_state(&mut self, id: [u8; 32], state: &[u8]) -> Option<Value> {
        self.tails.get_mut(&id)?.absorb(state);
        Some(self.tail_view(&id))
    }
}
