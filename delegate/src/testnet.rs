//! THE TESTS' ONE NETWORK (G2c: the follower's, the account round's and the simulation's — before, each test file had its
//! own copy): contract id → state, a tail's params (its deltas applied by its own contract, as a host does), a bag that
//! merges what is put; and every state each contract HAD, in order (`history`: what a late or stale answer returns).

use crate::upkeep::{Code, Io, Reply};
// (ORDERED maps — G2c 3c/3d.8: a HashMap here ordered what a node was told by the process's random hash seed; one
// seed replayed differently in every process.)
use std::collections::BTreeMap;

pub const TAIL: &[u8] = b"the tail contract's code";
pub const BAG: &[u8] = b"the bag contract's code";
pub const SEALED: &[u8] = b"the sealed contract's code";
pub const BLOCK: &[u8] = b"the block contract's code";
pub const IDLOG: &[u8] = b"the key log contract's code";
pub const DEVICES: &[u8] = b"the devices contract's code";
pub const PIECE: &[u8] = b"the piece contract's code";
/// AN UPDATE THE RECEIVING PEER DROPPED (`sim_tests::emit`: the second of one contract in one run — freenet's 100 ms
/// rule): answered ok to its sender, never applied; each counted (`dropped`).
pub const DROPPED: &[u8] = b"SIM: dropped at the receiving peer (100 ms)";

/// A contract's id from its code and params.
pub fn id(code: &[u8], params: &[u8]) -> [u8; 32] {
    crate::upkeep::id_of(&contract_keys::code_hash(code), params)
}
/// The contract id of tail `feed`'s step `seq`'s VERSIONED COPY (the one rule, `data::behind`).
pub fn tail_copy_id(feed: &[u8; 32], seq: u64) -> Option<[u8; 32]> {
    craftworks_data::behind(feed, None, seq).map(|a| id(SEALED, &a))
}

#[derive(Default, Clone)]
pub struct Net {
    pub st: BTreeMap<[u8; 32], Vec<u8>>,
    pub params: BTreeMap<[u8; 32], Vec<u8>>,
    /// Every state each contract had, oldest first (the current one last) — kept only once `keep_history` is on.
    pub history: BTreeMap<[u8; 32], Vec<Vec<u8>>>,
    pub keep_history: bool,
    /// The UPDATEs dropped at the receiving peer (`DROPPED`), by contract.
    pub dropped: Vec<[u8; 32]>,
    /// Each BAG's address (its params), by its id: an UPDATE of one merges as the bag's contract does (a union — a
    /// versioned copy of one item read and taken, G2c 3c/3d.7).
    pub bags: BTreeMap<[u8; 32], Vec<u8>>,
}
impl Net {
    /// A tail as a page made it: its params and its state.
    pub fn seed_tail(&mut self, o: &craftworks_data::Open) {
        self.params.insert(o.id_bytes(), o.params.clone());
        self.set(o.id_bytes(), o.state());
        // (A PAGE's write puts its VERSIONED COPY too — `core` `tail_versioned_put`, the one rule: FOUNDATION "VERSIONED
        // COPIES".)
        if let Some((params, state)) = o.versioned() {
            self.set(id(SEALED, &params), state);
        }
    }
    /// A NODE's OWN COPY after its write (`sent`: a delta or a state) MERGED into what it held (`held`; none: nothing) by
    /// the contract's own merge — a tail's rank, a bag's union. None: not a tail or a bag here (content-addressed: as the
    /// network holds it).
    pub fn merge_local(&self, id: &[u8; 32], held: Option<&[u8]>, sent: &[u8]) -> Option<Vec<u8>> {
        use craftec_register_contract::wire::Params;
        if let Some(a) = self.bags.get(id) {
            let h = held.and_then(|s| craftworks_bag_contract::read(a, s)).unwrap_or_default();
            return Some(craftworks_bag_contract::encode(a, &craftworks_bag_contract::merge(a, &h, &craftworks_bag_contract::read(a, sent).unwrap_or_default())));
        }
        let params = self.params.get(id)?;
        let p = Params::parse(params)?;
        let h = held.and_then(|s| craftec_tail_contract::read(params, s)).and_then(|(_, t)| t);
        match craftec_tail_contract::absorb(h.clone(), sent, &p) {
            Some(t) => Some(t.encode(&p.authority)),
            None => held.map(<[u8]>::to_vec),
        }
    }
    /// A PAGE's TAIL STEP's VERSIONED COPY (`storage`'s `step` → `core.tail_versioned_put`, the one rule).
    pub fn put_tail_copy(&mut self, o: &craftworks_data::Open) {
        if let Some((params, state)) = o.versioned() {
            self.answer(&Io::Put { code: Code::Sealed, params: params.to_vec(), state });
        }
    }
    /// A PAGE's SET write's VERSIONED COPIES (`node.setCopies`, the one rule): each element as `V(x, element)`.
    pub fn put_set_copies(&mut self, x: &[u8; 32], kind: craftworks_account::versioned::Kind, params: &[u8], state: &[u8]) {
        for (el, one) in craftworks_account::versioned::puts(kind, params, state) {
            self.answer(&Io::Put { code: Code::Sealed, params: craftworks_data::versioned_address(x, &craftworks_data::element_version(&el)).to_vec(), state: one });
        }
    }
    /// A contract's state set (and kept in its history).
    pub fn set(&mut self, id: [u8; 32], state: Vec<u8>) {
        if self.keep_history {
            let h = self.history.entry(id).or_default();
            if h.last() != Some(&state) {
                h.push(state.clone());
            }
        }
        self.st.insert(id, state);
    }
    pub fn answer(&mut self, io: &Io) -> Reply {
        use craftec_register_contract::wire::Params;
        match io {
            Io::Get { id, .. } => Reply::Got { id: *id, state: self.st.get(id).cloned() },
            Io::Put { code, params, state } => {
                let code_bytes: &[u8] = match code {
                    Code::Tail => TAIL,
                    Code::Bag => BAG,
                    Code::Sealed => SEALED,
                    Code::Piece => PIECE,
                    Code::Block => BLOCK,
                };
                let id = id(code_bytes, params);
                if *code == Code::Tail {
                    self.params.insert(id, params.clone());
                }
                if *code == Code::Bag {
                    self.bags.insert(id, params.clone());
                }
                // (A SEALED contract's first valid state stays — a versioned copy, a block: what is there is kept.)
                if *code == Code::Sealed && self.st.contains_key(&id) {
                    return Reply::Put { id, ok: true };
                }
                let st = if *code == Code::Bag {
                    // (The contract's own union: the same item put again is one item.)
                    let held = self.st.get(&id).and_then(|s| craftworks_bag_contract::read(params, s)).unwrap_or_default();
                    craftworks_bag_contract::encode(params, &craftworks_bag_contract::merge(params, &held, &craftworks_bag_contract::read(params, state).unwrap_or_default()))
                } else if *code == Code::Tail && self.st.contains_key(&id) {
                    // A TAIL PUT OVER ONE THAT IS THERE MERGES as the host does (`update_state`: the candidate whole
                    // state wins only by rank — a lower seq never replaces a higher one). Before (G2c 3a, sim long-feed
                    // seeds 202/331 at 1000 seeds): the sim REPLACED it — a node that took its own feed for absent PUT
                    // seq 1 over seq 30, the network's tail went BACK, and another node's picture judged every read of
                    // it "behind seq 30" for good, its mark never moved again.
                    let p = Params::parse(params).unwrap();
                    let held = craftec_tail_contract::read(params, &self.st[&id]).and_then(|(_, t)| t);
                    craftec_tail_contract::absorb(held, state, &p).map(|t| t.encode(&p.authority)).unwrap_or_default()
                } else {
                    state.clone()
                };
                self.set(id, st);
                Reply::Put { id, ok: true }
            }
            Io::Update { id, delta } if delta.starts_with(DROPPED) => {
                self.dropped.push(*id);
                Reply::Updated { id: *id, ok: true }
            }
            Io::Update { id, delta } if self.bags.contains_key(id) => {
                let a = self.bags[id].clone();
                let held = self.st.get(id).and_then(|s| craftworks_bag_contract::read(&a, s)).unwrap_or_default();
                let next = craftworks_bag_contract::encode(&a, &craftworks_bag_contract::merge(&a, &held, &craftworks_bag_contract::read(&a, delta).unwrap_or_default()));
                let ok = self.st.get(id) != Some(&next);
                if ok {
                    self.set(*id, next);
                }
                Reply::Updated { id: *id, ok }
            }
            Io::Update { id, delta } => {
                let Some(p) = self.params.get(id).and_then(|p| Params::parse(p)) else { return Reply::Updated { id: *id, ok: false } };
                let held = self.st.get(id).and_then(|s| craftec_tail_contract::read(&self.params[id], s)).and_then(|(_, t)| t);
                let next = craftec_tail_contract::absorb(held.clone(), delta, &p);
                let ok = next.as_ref().map(|t| t.signed.seq) != held.as_ref().map(|t| t.signed.seq);
                if let Some(t) = next {
                    self.set(*id, t.encode(&p.authority));
                }
                Reply::Updated { id: *id, ok }
            }
        }
    }
    pub fn bag_items(&self, address: [u8; 32]) -> Vec<Vec<u8>> {
        self.st.get(&id(BAG, &address)).and_then(|s| craftworks_bag_contract::read(&address, s)).unwrap_or_default().iter().map(|p| craftworks_bag_contract::payload(p).to_vec()).collect()
    }
}
