//! The tree a tail points at: read, listed with its recovery blocks, rebuilt, and flushed with new rows.
use super::*;

/// A table's asset, from the core: the contracts to GET first (hex), the epochs whose keys to get, or its groups —
/// `(k, [(block id hex, contract id hex)])`.
pub enum AssetOut {
    Need(Vec<String>),
    Keys(Vec<u64>),
    Ready(Vec<(usize, Vec<(String, String)>)>),
}

/// A read of a table's old trees, from the core: done, the contracts to GET first (hex), or the epochs whose keys to get.
#[derive(Debug)]
pub enum OldRead<T> {
    Ready(T),
    Need(Vec<String>),
    Keys(Vec<u64>),
}

/// A table's history's asset, from the core: as [`AssetOut`], with what of it is not kept (`data::HistoryAsset`).
pub enum HistoryOut {
    Need(Vec<String>),
    Keys(Vec<u64>),
    Ready { groups: Vec<(usize, Vec<(String, String)>)>, lost: usize, expired: usize, unkeyed: usize },
}

/// A flush, from the core: the Block contract ids (hex) to GET first, or the block PUTs (by name, with their frames)
/// and the step to sign.
pub enum FlushOut {
    Need(Vec<String>),
    /// The keys of these epochs, first (a row is sealed under one not held yet).
    Keys(Vec<u64>),
    Ready {
        seq: u64,
        hash: [u8; 32],
        puts: Vec<(String, Vec<Vec<u8>>)>,
    },
}

impl Core {
    pub fn set_block_code(&mut self, code: &[u8]) {
        self.block_code = code.to_vec();
    }

    pub fn set_sealed_code(&mut self, code: &[u8]) {
        self.sealed_code = code.to_vec();
    }

    /// An open table as the page sees it: `{ kind: "tail", tail: { rows, … } }` once every tree block it needs is
    /// held; else `{ kind: "tail-need", blocks: [Block contract ids] }`, each to GET (its answer comes back through
    /// `take`, which feeds it in and gives the next view).
    /// A PAGE of an open tail (phase 3, Reads: `data::Open::page`): `{ kind: "tail-page", rows: [[key hex, value hex]],
    /// next: hex | null }` once the blocks on its path are held; else `tail-need` / `tail-keys` as for a view.
    pub fn tail_page(
        &mut self,
        id: &[u8; 32],
        lo: Option<Vec<u8>>,
        hi: Option<Vec<u8>>,
        reverse: bool,
        after: Option<Vec<u8>>,
        limit: usize,
    ) -> Value {
        let span = data::Span { lo, hi, reverse, after, limit };
        match self.read(id, |o| o.page_ahead(&span)) {
            Ok(Err(blocks)) => json!({ "kind": "tail-need", "id": hex(id), "blocks": blocks }),
            Ok(Ok(data::Step::Need(_))) => unreachable!(),
            Ok(Ok(data::Step::Ready(p))) => json!({
                "kind": "tail-page", "id": hex(id),
                "rows": p.rows.iter().map(|(k, v)| [hex(k), hex(v)]).collect::<Vec<_>>(),
                "next": p.next.as_deref().map(hex),
            }),
            Ok(Ok(data::Step::Keys(epochs))) => {
                json!({ "kind": "tail-keys", "id": hex(id), "epochs": epochs })
            }
            Err(e) => json!({ "kind": "tail-unreadable", "id": hex(id), "said": e }),
        }
    }

    pub fn tail_view(&mut self, id: &[u8; 32]) -> Value {
        if !self.tails.contains_key(id) {
            return json!({ "kind": "error", "said": "that tail is not open" });
        }
        match self.read(id, |o| o.rows_ahead()) {
            Ok(Ok(data::Step::Ready(rows))) => {
                json!({ "kind": "tail", "id": hex(id), "tail": rows })
            }
            Ok(Err(blocks)) => json!({ "kind": "tail-need", "id": hex(id), "blocks": blocks }),
            Ok(Ok(data::Step::Need(_))) => unreachable!(),
            Ok(Ok(data::Step::Keys(epochs))) => {
                json!({ "kind": "tail-keys", "id": hex(id), "epochs": epochs })
            }
            Err(e) => json!({ "kind": "tail-unreadable", "id": hex(id), "said": e }),
        }
    }

    /// A table's ASSET (phase 4, Lifecycle): its groups — each `k` members then parity — with every block's id and
    /// the contract it lives in (hex); or the blocks to GET first (as a read), or the epochs whose keys to get.
    pub fn tail_asset(&mut self, id: &[u8; 32]) -> Result<AssetOut, String> {
        match self.read(id, |o| o.asset())? {
            Err(fetch) => Ok(AssetOut::Need(fetch)),
            Ok(data::Step::Need(_)) => unreachable!(),
            Ok(data::Step::Keys(e)) => Ok(AssetOut::Keys(e)),
            Ok(data::Step::Ready(groups)) => {
                let o = self.tails.get(id).ok_or("that tail is not open")?;
                let mut out = Vec::new();
                for g in &groups {
                    let mut slots = Vec::new();
                    for c in &g.slots {
                        let params = o.block_params(c).ok_or("this table's key is not held here")?;
                        slots.push((hex(c), hex(&self.block_at(params))));
                    }
                    out.push((g.k, slots));
                }
                self.assets.insert(*id, groups);
                Ok(AssetOut::Ready(out))
            }
        }
    }

    /// Its HISTORY's asset (`data::Open::history_asset`), asked after the current one and added to what `tail_keep_put`
    /// makes from: the blocks only its logged roots since `keep_after_ms` reach, each named by its contract alone (its
    /// tree's key may not be the current one's). `lost`: contracts asked for and not there — passed over, and counted.
    pub fn tail_history_asset(&mut self, id: &[u8; 32], keep_after_ms: u64, lost: &[[u8; 32]]) -> Result<HistoryOut, String> {
        let lost = lost.iter().filter_map(|c| self.old.get(&(*id, *c))).map(|(tree, cid)| tree.at(cid)).collect();
        let a = match self.read_old(id, |o| o.history_asset(keep_after_ms, &lost))? {
            OldRead::Need(fetch) => return Ok(HistoryOut::Need(fetch)),
            OldRead::Keys(e) => return Ok(HistoryOut::Keys(e)),
            OldRead::Ready(a) => a,
        };
        let mut groups = Vec::new();
        for (tree, g) in &a.groups {
            let mut slots = Vec::new();
            for cid in &g.slots {
                let c = self.block_at(tree.params(cid));
                self.old.insert((*id, c), (tree.clone(), *cid));
                slots.push((hex(&c), hex(&c)));
            }
            groups.push((g.k, slots));
        }
        self.assets.entry(*id).or_default().extend(a.groups.into_iter().map(|(_, g)| g));
        Ok(HistoryOut::Ready { groups, lost: a.lost, expired: a.expired, unkeyed: a.unkeyed })
    }

    /// A row's value in the tree at an earlier `root` (`data::Open::value_at`).
    pub fn tail_value_at(&mut self, id: &[u8; 32], root: &freenet_prolly::Cid, key: &[u8]) -> Result<OldRead<Option<Vec<u8>>>, String> {
        self.read_old(id, |o| o.value_at(root, key))
    }

    /// The step logging a root a flush just replaced (`data::Open::prepare_root_log`), with how each tree was found
    /// before that flush.
    pub fn tail_log_root(&mut self, id: &[u8; 32], prior: &[(u64, freenet_prolly::Cid)], root: freenet_prolly::Cid, at_ms: u64, keep_after_ms: u64, max: usize) -> Result<Option<(u64, [u8; 32])>, String> {
        let found = self.found.get(id).cloned().unwrap_or_default();
        Ok(self.tail(id)?.prepare_root_log(prior, &found, root, at_ms, keep_after_ms, max))
    }

    /// The contract a tree block lives in: a Sealed contract at its address, or a Block contract.
    pub(crate) fn block_at(&self, (sealed, params): (bool, [u8; 32])) -> [u8; 32] {
        wire::block::contract_for(if sealed { &self.sealed_code } else { &self.block_code }, &params)
    }

    /// Frames that PUT a block of a table's asset AGAIN (`data::Open::stored`: re-publishing it, or repairing it where
    /// it is missing): `(contract id base58, frames)`; `None`: it cannot be made here.
    pub fn tail_keep_put(
        &mut self,
        id: &[u8; 32],
        cid: &[u8; 32],
    ) -> Result<Option<(String, Vec<Vec<u8>>)>, String> {
        let groups = self.assets.get(id).cloned().unwrap_or_default();
        // An OLD tree's block, named by its contract: put where that tree has it, under its key.
        if let Some((tree, old)) = self.old.get(&(*id, *cid)) {
            let o = self.tails.get(id).ok_or("that tail is not open")?;
            let Some((sealed, state)) = o.old_stored(tree, old, &groups) else { return Ok(None) };
            let c = wire::block::block_contract(if sealed { &self.sealed_code } else { &self.block_code }, &tree.params(old).1);
            return self.block_put(c, state).map(Some);
        }
        // A rebuilt block is named by the contract it was lost at: its cid from the rebuild.
        let cid = &self.rebuilt.get(cid).copied().unwrap_or(*cid);
        let o = self.tails.get(id).ok_or("that tail is not open")?;
        let Some((sealed, state)) = o.stored(cid, &groups) else {
            return Ok(None);
        };
        let c = if sealed {
            wire::block::block_contract(
                &self.sealed_code,
                &data::block_address(
                    &o.address_key().ok_or("this table's key is not held here")?,
                    cid,
                ),
            )
        } else {
            wire::block::block_contract(&self.block_code, cid)
        };
        self.block_put(c, state).map(Some)
    }

    /// A BLOCK's put — `(its contract's name, frames)` — the one way a block is framed (a table's, a statement's).
    pub(crate) fn block_put(&mut self, c: freenet_stdlib::prelude::ContractContainer, state: Vec<u8>) -> Result<(String, Vec<Vec<u8>>), String> {
        let name = c.key().id().encode();
        let s = self.stream();
        Ok((name, wire::frame_put(c, freenet_stdlib::prelude::WrappedState::new(state), s)?))
    }

    /// Frames that PUT the tail's signed state AGAIN (re-publishing it: the network keeps the newest).
    pub fn tail_keep_state(&mut self, id: &[u8; 32]) -> Result<Vec<Vec<u8>>, String> {
        let state = self.tail(id)?.state();
        self.frames_send(id, data::Send::Put(state))
    }

    /// Record tree blocks `cids` as wanted by tail `id`; the contract ids (hex) they live in, to GET: a sealed
    /// tree's Sealed contracts at their addresses, or a tree from before's Block contracts.
    /// A block this table cannot name (a tree sealed with a key not held here — a table opened as public whose tree
    /// was written sealed), or nothing to ask at all, is an ERROR: a read that asked for nothing would ask again forever.
    pub(crate) fn want(&mut self, id: &[u8; 32], cids: &[freenet_prolly::Cid]) -> Result<Vec<String>, String> {
        let o = self.tails.get(id).ok_or("that tail is not open")?;
        let at: Vec<_> = cids
            .iter()
            .filter_map(|c| Some((*c, o.block_params(c)?)))
            .collect();
        if at.is_empty() || at.len() < cids.len() {
            // WHICH key (the report carries it, so a support read can tell a missing epoch from another branch's key
            // or a table key not held): the tree's own key reference, as its tail names it.
            let named = o
                .writer
                .current()
                .and_then(|t| t.body.entries.get(data::SEALED_TREE).and_then(|e| e.value.clone()))
                .and_then(|v| data::KeyRef::of(&v).map(|x| x.0));
            return Err(match named {
                Some(data::KeyRef::Epoch(e)) => format!("its tree is sealed with the key of epoch {e}: not held here, or held from another branch"),
                Some(data::KeyRef::Table) => "its tree is sealed with the table's own key: not held here".into(),
                None => "its tree is sealed under no key this page reads".into(),
            });
        }
        let at = at.into_iter().map(|(cid, params)| (cid, self.block_at(params))).collect();
        Ok(self.want_at(id, at))
    }

    /// The same for blocks of OLD trees, each asked for where its own tree has it.
    pub(crate) fn want_old(&mut self, id: &[u8; 32], blocks: Vec<(data::OldTree, freenet_prolly::Cid)>) -> Vec<String> {
        let mut at = Vec::new();
        for (tree, cid) in blocks {
            let c = self.block_at(tree.params(&cid));
            self.old.insert((*id, c), (tree, cid));
            at.push((cid, c));
        }
        self.want_at(id, at)
    }

    /// Blocks and the contracts they live in: what is held already is taken in, the rest recorded as wanted.
    pub(crate) fn want_at(&mut self, id: &[u8; 32], at: Vec<(freenet_prolly::Cid, [u8; 32])>) -> Vec<String> {
        let mut fetch = Vec::new();
        for (cid, c) in at {
            // Held already (another table's read, an older version's): taken from here, not asked again.
            if let Some(state) = self.held.get(&c) {
                if let Some(o) = self.tails.get_mut(id) {
                    if o.absorb_block(&cid, state) {
                        continue;
                    }
                }
            }
            let w = self.wanted.entry(c).or_default();
            if !w.contains(&(*id, cid)) {
                w.push((*id, cid));
            }
            fetch.push(hex(&c));
        }
        fetch
    }

    /// [`Core::read`] of old trees.
    pub(crate) fn read_old<T>(&mut self, id: &[u8; 32], mut step: impl FnMut(&mut data::Open) -> Result<data::Old<T>, String>) -> Result<OldRead<T>, String> {
        loop {
            match step(self.tails.get_mut(id).ok_or("that tail is not open")?)? {
                data::Old::Need(blocks) => {
                    let fetch = self.want_old(id, blocks);
                    if !fetch.is_empty() {
                        return Ok(OldRead::Need(fetch));
                    }
                }
                data::Old::Keys(e) => return Ok(OldRead::Keys(e)),
                data::Old::Ready(v) => return Ok(OldRead::Ready(v)),
            }
        }
    }

    /// A read step resolved against what is HELD: `Need` blocks already held are taken in and the read runs again —
    /// only blocks no one holds come back to fetch.
    pub(crate) fn read<T>(
        &mut self,
        id: &[u8; 32],
        mut step: impl FnMut(&mut data::Open) -> Result<data::Step<T>, String>,
    ) -> Result<Result<data::Step<T>, Vec<String>>, String> {
        loop {
            let o = self.tails.get_mut(id).ok_or("that tail is not open")?;
            match step(o)? {
                data::Step::Need(cids) => {
                    let fetch = self.want(id, &cids)?;
                    if !fetch.is_empty() {
                        return Ok(Err(fetch));
                    }
                }
                other => return Ok(Ok(other)),
            }
        }
    }

    /// A tree block's GROUP, found in what the table holds: its other blocks to GET at the same time as the block
    /// itself (Block contract ids, hex) — the RACE (rule 11): whichever comes first, the block or any k of its group,
    /// ends the read. Their answers come back through `take`. `Err`: nothing held names a group for it (a root written
    /// before root parity): it is fetched alone.
    pub fn tail_group(
        &mut self,
        id: &[u8; 32],
        lost_contract: &[u8; 32],
    ) -> Result<Vec<String>, String> {
        let cid = self
            .wanted
            .get(lost_contract)
            .and_then(|w| w.iter().find(|(t, _)| t == id).or(w.first()))
            .map(|(_, c)| *c)
            .or_else(|| self.repairs.get(lost_contract).map(|(_, g)| g.missing))
            .ok_or("that block was not asked for")?;
        let o = self.tails.get(id).ok_or("that tail is not open")?;
        let old = self.old.get(&(*id, *lost_contract)).map(|(tree, _)| tree.clone());
        let group = match &old {
            Some(tree) => o.old_repair_group(tree, &cid),
            None => o.repair_group(&cid),
        }
        .ok_or("nothing held names a group for that block: it cannot be rebuilt")?;
        let missing: Vec<freenet_prolly::Cid> = group
            .slots
            .iter()
            .filter(|c| **c != cid && !o.blocks.0.contains_key(*c))
            .copied()
            .collect();
        self.repairs.insert(*lost_contract, (*id, group));
        // EVERY MEMBER HELD already: nothing to ask — the block rebuilds from what is here (`tail_rebuild`). Never an
        // error: an empty ask taken for "no group" declared a rebuildable block lost (owner 10-07, `spacekeys`).
        if missing.is_empty() {
            return Ok(Vec::new());
        }
        if let Some(tree) = old {
            return Ok(self.want_old(id, missing.into_iter().map(|c| (tree.clone(), c)).collect()));
        }
        self.want(id, &missing)
    }

    /// Settle a raced block: `Ok(true)` once it is held — it arrived itself, or enough of its group did and it was
    /// rebuilt (verified against its id); `Ok(false)` while neither is so yet. Held: the race is forgotten.
    pub fn tail_rebuild(&mut self, lost_contract: &[u8; 32]) -> Result<bool, String> {
        let (id, group) = self
            .repairs
            .get(lost_contract)
            .cloned()
            .ok_or("no race under way for that block")?;
        let o = self.tail(&id)?;
        let held = o.blocks.0.contains_key(&group.missing) || o.rebuild_from(&group).is_ok();
        if held {
            self.rebuilt.insert(*lost_contract, group.missing);
            self.repairs.remove(lost_contract);
            self.wanted.remove(lost_contract);
        }
        Ok(held)
    }

    /// FLUSH an open table: `Ready` with the frames that PUT its new tree blocks (send and see them all accepted
    /// FIRST) and the step to sign; or `Need` with Block contract ids to GET first.
    pub fn tail_flush(&mut self, id: &[u8; 32]) -> Result<FlushOut, String> {
        self.tail_flush_given(id, None)
    }

    /// REPLACE an open table with exactly `rows` (`data::Open::replace`: a repair): as a flush, its tree made of them.
    pub fn tail_replace(&mut self, id: &[u8; 32], rows: Vec<(Vec<u8>, Vec<u8>)>) -> Result<FlushOut, String> {
        self.tail_flush_given(id, Some(rows))
    }

    pub(crate) fn tail_flush_given(&mut self, id: &[u8; 32], given: Option<Vec<(Vec<u8>, Vec<u8>)>>) -> Result<FlushOut, String> {
        // (Its history: how the tree this flush replaces is found, and those logged — read before it drops them.)
        let found = self.tail(id)?.found();
        self.found.insert(*id, found);
        let step = match self.read(id, |o| match &given {
            Some(rows) => o.replace(rows.clone()),
            None => o.flush(),
        })? {
            Err(fetch) => return Ok(FlushOut::Need(fetch)),
            Ok(s) => s,
        };
        match step {
            data::Step::Need(_) => unreachable!(),
            data::Step::Keys(epochs) => Ok(FlushOut::Keys(epochs)),
            data::Step::Ready(f) => {
                let mut puts = Vec::new();
                // Sealed whole, at its address — or (a public tree) in the clear, the Block contract its id names:
                // `data::Flush::placed`, the one placing (the node's flush too).
                for (sealed, params, state) in f.placed()? {
                    let s = self.stream();
                    let c = wire::block::block_contract(if sealed { &self.sealed_code } else { &self.block_code }, &params);
                    let name = c.key().id().encode();
                    puts.push((
                        name,
                        wire::frame_put(c, freenet_stdlib::prelude::WrappedState::new(state.to_vec()), s)?,
                    ));
                }
                Ok(FlushOut::Ready {
                    seq: f.seq,
                    hash: f.hash,
                    puts,
                })
            }
        }
    }
}
