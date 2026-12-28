//! THE BLOCKS THE PAGE HOLDS, and which leave first when they are over its budget.

use super::*;

/// The blocks the page holds: every block it wrote and every block it fetched, each verified against its id.
///
/// OWNED BY THE ENGINE (sdk#411): the engine's `B`, reached through `Engine::blocks` / `blocks_mut`, so no borrow
/// of it outlives an engine call -- the borrow checker's fact. That is what lets the page EVICT: past its budget
/// (`Params::max_page_block_bytes`), at the end of a page step, the least recently used blocks that
/// [`Engine::pinned`] does not pin are dropped; a later need fetches them from the node, which holds them. The
/// budget bounds the PEAK (a wasm memory never shrinks: bytes are reused under the budget, not handed back).
#[derive(Default)]
pub struct PageBlocks {
    pub(crate) map: BTreeMap<Cid, Stored>,
    /// THE ONE eviction order, TIERED (the architect's ruling on sdk#411, from the thrash measurement): first to
    /// go, tier 0, blocks stored and never read (a race get's unread siblings); then tier 1, blocks read; last,
    /// tier 2, INTERNAL tree nodes (the upper tree every read walks; recognised at insert). Insertion order within
    /// a tier. Measured at a third of the working set: LRU re-fetched the root 35 times, FIFO 15, tiered once -- a
    /// client read makes ~130 store reads (re-descents, a race get's group rebuilt), so recency cannot single out
    /// the tree's top, and LRU within a tier added nothing.
    tiers: [BTreeMap<u64, Cid>; 3],
    stamp: u64,
    pub(crate) bytes: usize,
    /// A pass that could not get under the budget (all that is left is pinned) re-arms only past this many bytes
    /// (the store at its end + budget/16): without it every step re-scanned the whole store to drop nothing --
    /// quadratic over a long queue (measured: a 40k-write queue, 227 MB all pinned, never finished in 5 h).
    pub(crate) rearm_at: usize,
    pub(crate) stats: StoreStats,
}

pub(crate) struct Stored {
    pub(crate) bytes: Box<[u8]>,
    pub(crate) stamp: u64,
    pub(crate) tier: usize,
    /// Read since stored: set by `get` (one bit, no borrow of the order), acted on by the next eviction pass.
    pub(crate) read: std::cell::Cell<bool>,
}

/// What the page's block store has done (sdk#411): printed by the probes, asserted by the tests.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct StoreStats {
    /// Blocks and bytes evicted, in all.
    pub evicted: u64,
    pub evicted_bytes: u64,
    /// The most bytes the store has held at the end of a step.
    pub peak_bytes: usize,
    /// The most bytes PINNED at the end of an eviction pass: outside the budget by construction.
    pub peak_pinned_bytes: usize,
    /// Blocks visited by eviction passes, in all: the WORK eviction costs (bounded by the re-arm, sdk#411).
    pub scanned: u64,
}

impl PageBlocks {
    pub(crate) fn insert(&mut self, id: Cid, bytes: &[u8]) {
        if self.map.contains_key(&id) {
            return;
        }
        // The eviction tier by KIND, exhaustively over the one list (core_types::kind): a new kind does not compile
        // until its tier is stated. An internal node (tier 2) is the costliest to lose: a walk needs it to reach
        // anything below it.
        use engine::read::BlockKind;
        let tier = match engine::read::kind_of(&id, bytes) {
            Some(BlockKind::TreeNode) if freenet_prolly::node::Node::parse(bytes).is_ok_and(|n| !n.is_leaf()) => 2,
            Some(BlockKind::TreeNode | BlockKind::Raw | BlockKind::Parity | BlockKind::Pack) | None => 0,
        };
        self.stamp += 1;
        self.tiers[tier].insert(self.stamp, id);
        self.bytes += bytes.len();
        self.map.insert(id, Stored { bytes: bytes.to_vec().into_boxed_slice(), stamp: self.stamp, tier, read: std::cell::Cell::new(false) });
    }

    pub(crate) fn remove(&mut self, id: &Cid) {
        if let Some(s) = self.map.remove(id) {
            self.tiers[s.tier].remove(&s.stamp);
            self.bytes -= s.bytes.len();
            self.stats.evicted += 1;
            self.stats.evicted_bytes += s.bytes.len() as u64;
        }
    }

    /// Every id, first to go first: tier 0, 1, 2, each in insertion order. Blocks READ since the last pass move
    /// from tier 0 to tier 1 here, where the store is `&mut` (a read never takes a borrow of the order).
    pub(crate) fn eviction_order(&mut self) -> Vec<Cid> {
        let read: Vec<(u64, Cid)> = self.tiers[0].iter().filter(|(_, id)| self.map.get(*id).is_some_and(|s| s.read.get())).map(|(t, id)| (*t, *id)).collect();
        for (t, id) in read {
            self.tiers[0].remove(&t);
            self.tiers[1].insert(t, id);
            if let Some(s) = self.map.get_mut(&id) {
                s.tier = 1;
            }
        }
        self.tiers.iter().flat_map(|t| t.values().copied()).collect()
    }

    pub fn len(&self) -> usize {
        self.map.len()
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    /// Bytes held now.
    pub fn bytes(&self) -> usize {
        self.bytes
    }

    pub fn stats(&self) -> StoreStats {
        self.stats
    }
}

impl Blocks for PageBlocks {
    fn get(&self, cid: &Cid) -> Option<&[u8]> {
        let s = self.map.get(cid)?;
        s.read.set(true);
        Some(&s.bytes)
    }
}
