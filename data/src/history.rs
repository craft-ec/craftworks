//! A TABLE'S HISTORY: the roots its tree had (`ROOT_LOG`), each version read back and kept from the tree it was in.
//!
//! AN OLD TREE LIVES WHERE IT WAS PUT. A sealed tree's blocks are at addresses made from the key it was sealed with, and
//! that key moves (an epoch moved, a fork healed): the flush then builds the CURRENT tree whole under the new one, the
//! trees before stay at the old one's addresses. So every logged root carries which key its tree is under, and two of
//! its root's parity ids (`ROOT_FOUND`): what the tail said of it while it was the current one, and says no more.
//! Everything here names a block by the tree it is of ([`OldTree`]), never by the current tree's key.
//!
//! The page's only (`--features history`): the identity delegate's build never names it.

use super::*;
use freenet_prolly::parity::PARITY;

/// The tail's own row LOGGING the roots this table's tree had — its HISTORY (a flush replaces the root; the old one,
/// with when it was replaced, is kept here so every row's earlier values can be read back: [`Open::value_at`]).
/// Entries of 8 bytes (when, ms, big-endian) and 32 (the root), oldest first; pruned to the table's retention. Hidden
/// from the rows; never written into the tree; never counted as a pending row (no flush is ever owed to it).
pub const ROOT_LOG: &[u8] = b"\0root-log";

/// The tail's own row saying how each logged root's tree is FOUND ([`Found`]), beside `ROOT_LOG` — a row of its own, so
/// a page from before it reads the log as it always did (and, flushing, drops this one: its roots are then looked for
/// under the current key, as before). `[n]`, `n` keys of [`KEY_LEN`], then an entry a root: the root's first 8 bytes,
/// which key, its parity ids ([`LOGGED_PARITY`]). Keys apart: nearly every root shares one (73 bytes a root, not 113).
pub const ROOT_FOUND: &[u8] = b"\0root-found";

/// How many of a replaced root's parity ids are logged: with the root itself, any one of three brings it back. (All
/// eight would be 51 KB of the tail at 200 roots, read by everyone who opens the table.)
const LOGGED_PARITY: usize = 2;
const KEY_LEN: usize = 1 + 8 + 32;
const PREFIX: usize = 8;
const ENTRY_LEN: usize = PREFIX + 1 + 32 * LOGGED_PARITY;

/// How a tree is found: the key it is sealed under (which, and its id — nothing of the key itself; `None`: a public
/// tree, in the clear), and its root's parity ids.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Found {
    key: Option<(KeyRef, [u8; 32])>,
    parity: Vec<Cid>,
}

impl Found {
    fn key_bytes(&self) -> [u8; KEY_LEN] {
        let mut out = [0u8; KEY_LEN];
        if let Some((by, id)) = &self.key {
            out[0] = SEALED;
            if let KeyRef::Epoch(e) = by {
                out[0] = SEALED_EPOCH;
                out[1..9].copy_from_slice(&e.to_be_bytes());
            }
            out[9..].copy_from_slice(id);
        }
        out
    }

    /// `None`: a kind of key this code does not read.
    fn key_of(raw: &[u8]) -> Option<Option<(KeyRef, [u8; 32])>> {
        let by = match raw[0] {
            0 => return Some(None),
            SEALED => KeyRef::Table,
            SEALED_EPOCH => KeyRef::Epoch(u64::from_be_bytes(raw[1..9].try_into().ok()?)),
            _ => return None,
        };
        Some(Some((by, raw[9..KEY_LEN].try_into().ok()?)))
    }
}

/// A tree the table had, and where its blocks are: under `key` (`None`: a public tree's, each at its own id).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct OldTree {
    root: Cid,
    key: Option<(KeyRef, [u8; 32])>,
    parity: Vec<Cid>,
}

impl OldTree {
    /// A block of this tree, told apart from the same block under another key.
    pub fn at(&self, cid: &Cid) -> (Option<[u8; 32]>, Cid) {
        (self.key.map(|k| k.1), *cid)
    }

    /// Where its block `cid` lives, as [`Open::block_params`] says it of the current tree.
    pub fn params(&self, cid: &Cid) -> (bool, [u8; 32]) {
        match &self.key {
            Some((_, k)) => (true, block_address(k, cid)),
            None => (false, *cid),
        }
    }
}

/// A read of old trees: done, or the blocks to fetch first — each with the tree it is of — or the epochs whose keys to
/// get.
#[derive(Debug)]
pub enum Old<T> {
    Ready(T),
    Need(Vec<(OldTree, Cid)>),
    Keys(Vec<u64>),
}

/// What keeping a table's history keeps, and what of it cannot be.
#[derive(Debug, Default)]
pub struct HistoryAsset {
    pub groups: Vec<(OldTree, AssetGroup)>,
    /// Nodes that did not come back (the caller's `lost`): what only they reach is not listed.
    pub lost: usize,
    /// Logged roots past the retention: not kept.
    pub expired: usize,
    /// Logged roots whose tree's key is not held here.
    pub unkeyed: usize,
}

impl Open {
    /// THE ROOT of the table's tree now (none: never flushed).
    pub fn root(&self) -> Option<Cid> {
        self.writer.body().root
    }

    /// ITS HISTORY: the roots it had, each with when it was replaced, oldest first (`ROOT_LOG`).
    pub fn root_log(&self) -> Vec<(u64, Cid)> {
        let body = self.writer.body();
        let Some(raw) = body.entries.get(ROOT_LOG).and_then(|e| e.value.clone()) else { return Vec::new() };
        raw.chunks_exact(40)
            .filter_map(|c| Some((u64::from_be_bytes(c[..8].try_into().ok()?), c[8..].try_into().ok()?)))
            .collect()
    }

    /// How each tree is found: the logged roots' (`ROOT_FOUND`; one logged by a page from before it is taken to be under
    /// the current tree's key, and said so from the next log on), and the current one's, from the tail. Read BEFORE a
    /// flush, with the log: a flush drops both.
    pub fn found(&self) -> BTreeMap<Cid, Found> {
        let mut out = self.logged_found().unwrap_or_default();
        let key = self.tree_key_ref();
        if key.is_some() || !self.sealed_tree() {
            for (_, root) in self.root_log() {
                out.entry(root).or_insert(Found { key, parity: Vec::new() });
            }
            if let Some(root) = self.root() {
                out.insert(root, Found { key, parity: self.root_parity_ids().into_iter().take(LOGGED_PARITY).collect() });
            }
        }
        out
    }

    fn logged_found(&self) -> Option<BTreeMap<Cid, Found>> {
        let raw = self.writer.body().entries.get(ROOT_FOUND)?.value.clone()?;
        let (&n, rest) = raw.split_first()?;
        let (keys, entries) = rest.split_at_checked(n as usize * KEY_LEN)?;
        let mut by_prefix = BTreeMap::new();
        for e in entries.chunks_exact(ENTRY_LEN) {
            let Some(key) = keys.chunks_exact(KEY_LEN).nth(e[PREFIX] as usize).and_then(Found::key_of) else { continue };
            // (An id of zeros: a root logged with fewer.)
            let parity = e[PREFIX + 1..].chunks_exact(32).map(|c| c.try_into().expect("32")).filter(|c| *c != [0; 32]).collect();
            by_prefix.insert(&e[..PREFIX], Found { key, parity });
        }
        Some(self.root_log().into_iter().filter_map(|(_, r)| Some((r, by_prefix.get(&r[..PREFIX])?.clone()))).collect())
    }

    fn found_row(log: &[(u64, Cid)], found: &BTreeMap<Cid, Found>) -> Option<Vec<u8>> {
        let (mut keys, mut entries) = (Vec::<[u8; KEY_LEN]>::new(), Vec::new());
        // Newest first: past 255 keys, the oldest go without.
        for (_, root) in log.iter().rev() {
            let Some(f) = found.get(root) else { continue };
            let key = f.key_bytes();
            let ix = match keys.iter().position(|k| *k == key) {
                Some(i) => i,
                None if keys.len() < u8::MAX as usize => {
                    keys.push(key);
                    keys.len() - 1
                }
                None => continue,
            };
            entries.extend_from_slice(&root[..PREFIX]);
            entries.push(ix as u8);
            for i in 0..LOGGED_PARITY {
                entries.extend_from_slice(f.parity.get(i).unwrap_or(&[0; 32]));
            }
        }
        (!entries.is_empty()).then(|| [vec![keys.len() as u8], keys.concat(), entries].concat())
    }

    /// The step LOGGING `root` (the one a flush just replaced) as replaced at `at_ms`, after `prior` — the log as it
    /// was BEFORE that flush, and `found` ([`Open::found`]) as it was then (a flush keeps only the tail's entries newer
    /// than itself: it drops both, so they are read first and written again here): entries before `keep_after_ms`
    /// dropped (the retention), and at most `max` kept (the newest). `None`: nothing to log (already its last).
    pub fn prepare_root_log(&mut self, prior: &[(u64, Cid)], found: &BTreeMap<Cid, Found>, root: Cid, at_ms: u64, keep_after_ms: u64, max: usize) -> Option<(u64, [u8; 32])> {
        let mut log = prior.to_vec();
        if log.last().map(|x| x.1) == Some(root) {
            return None;
        }
        log.retain(|(t, _)| *t >= keep_after_ms);
        log.push((at_ms, root));
        let log = &log[log.len().saturating_sub(max)..];
        let value: Vec<u8> = log.iter().flat_map(|(t, r)| [t.to_be_bytes().as_slice(), r.as_slice()].concat()).collect();
        let mut ops = vec![Op::Set { key: ROOT_LOG.to_vec(), value }];
        ops.extend(Self::found_row(log, found).map(|value| Op::Set { key: ROOT_FOUND.to_vec(), value }));
        self.prepare(ops)
    }

    /// The tree at `root`: found as the tail says ([`Open::found`]) — or, nothing said of it, under the current tree's
    /// key. `Keys`: its epoch's key to get first.
    fn old_tree(&self, root: Cid, found: Option<&Found>) -> Result<Old<OldTree>, String> {
        let parity = found.map(|f| f.parity.clone()).unwrap_or_default();
        if !self.sealed_tree() {
            return Ok(Old::Ready(OldTree { root, key: None, parity }));
        }
        let (by, id) = found.and_then(|f| f.key).or_else(|| self.tree_key_ref()).ok_or("its tree names no key")?;
        if let Some(k) = self.keys_for(by).into_iter().find(|k| key_id(k) == id) {
            return Ok(Old::Ready(OldTree { root, key: Some((by, k)), parity }));
        }
        match by {
            KeyRef::Epoch(e) if !self.epochs.contains_key(&e) && !self.no_key.contains(&e) => Ok(Old::Keys(vec![e])),
            _ => Err(format!("a version's tree is sealed with a key not held here ({by:?})")),
        }
    }

    /// `ids` of `tree`, to fetch — or the keys that open those fetched already.
    fn need_of<T>(&self, tree: &OldTree, ids: Vec<Cid>) -> Result<Old<T>, String> {
        Ok(match self.need::<()>(ids)? {
            Step::Need(ids) => Old::Need(ids.into_iter().map(|c| (tree.clone(), c)).collect()),
            Step::Keys(k) => Old::Keys(k),
            Step::Ready(()) => unreachable!("a need is never ready"),
        })
    }

    /// A row's VALUE in the tree at `root` (one the table had: its history) — `Need` names the blocks to fetch first,
    /// where THAT tree has them; `None`: no such row then.
    pub fn value_at(&mut self, root: &Cid, key: &[u8]) -> Result<Old<Option<Vec<u8>>>, String> {
        let read = match freenet_prolly::read::get(&self.blocks, root, key) {
            Ok(None) => return Ok(Old::Ready(None)),
            Ok(Some(v)) => read_value(&self.blocks, v).map(|b| b.to_vec()),
            Err(e) => Err(e),
        };
        match read {
            Ok(b) => Ok(Old::Ready(Some(b))),
            Err(ReadError::Need(ids)) => match self.old_tree(*root, self.found().get(root))? {
                Old::Ready(tree) => self.need_of(&tree, ids),
                Old::Keys(k) => Ok(Old::Keys(k)),
                Old::Need(n) => Ok(Old::Need(n)),
            },
            Err(e) => Err(format!("a version does not read: {e:?}")),
        }
    }

    /// Its HISTORY's asset: the blocks its LOGGED roots (replaced since `keep_after_ms`) reach that its current tree
    /// does not keep already — each old root with its parity, each node's groups as [`Open::asset`] — so keeping the
    /// table keeps every version it can read back. `Need` the current tree's nodes first, then the old trees' not held
    /// yet; a node in `lost` ([`OldTree::at`]) is counted and passed over: one lost block costs what only it reaches,
    /// never the rest of the history.
    pub fn history_asset(&self, keep_after_ms: u64, lost: &BTreeSet<(Option<[u8; 32]>, Cid)>) -> Result<Old<HistoryAsset>, String> {
        let mut out = HistoryAsset::default();
        let found = self.found();
        let Some(now) = self.root() else { return Ok(Old::Ready(out)) };
        let now = match self.old_tree(now, found.get(&now))? {
            Old::Ready(t) => t,
            Old::Keys(k) => return Ok(Old::Keys(k)),
            Old::Need(n) => return Ok(Old::Need(n)),
        };
        // (A block of the current tree under ANOTHER key is another copy: an old tree's own is kept too.)
        let mut seen: BTreeSet<_> = match self.asset()? {
            Step::Ready(g) => g.iter().flat_map(|g| &g.slots).map(|c| now.at(c)).collect(),
            Step::Need(ids) => return self.need_of(&now, ids),
            Step::Keys(k) => return Ok(Old::Keys(k)),
        };
        let (mut need, mut keys) = (Vec::new(), BTreeSet::new());
        for (at_ms, root) in self.root_log() {
            if at_ms < keep_after_ms {
                out.expired += 1;
                continue;
            }
            let tree = match self.old_tree(root, found.get(&root)) {
                Ok(Old::Ready(t)) => t,
                Ok(Old::Keys(k)) => {
                    keys.extend(k);
                    continue;
                }
                Ok(Old::Need(_)) | Err(_) => {
                    out.unkeyed += 1;
                    continue;
                }
            };
            if !seen.insert(tree.at(&root)) {
                continue;
            }
            out.groups.push((tree.clone(), AssetGroup { slots: [vec![root], tree.parity.clone()].concat(), k: 1 }));
            let mut stack = vec![root];
            while let Some(cid) = stack.pop() {
                let Some(bytes) = self.blocks.0.get(&cid) else {
                    if lost.contains(&tree.at(&cid)) {
                        out.lost += 1;
                    } else {
                        need.push((tree.clone(), cid));
                    }
                    continue;
                };
                let node = freenet_prolly::node::Node::parse(bytes).map_err(|e| format!("tree node {} does not parse: {e:?}", hex(&cid)))?;
                let ids: Vec<Cid> = node.parity().collect();
                for (g, (_, members)) in freenet_prolly::parity::group_members(&node).into_iter().enumerate() {
                    let new: Vec<Cid> = members.iter().copied().filter(|m| seen.insert(tree.at(m))).collect();
                    if new.is_empty() {
                        continue;
                    }
                    let par = ids.get(PARITY * g..PARITY * (g + 1)).unwrap_or(&[]);
                    out.groups.push((tree.clone(), AssetGroup { k: members.len(), slots: [members, par.to_vec()].concat() }));
                    if !node.is_leaf() {
                        stack.extend(new);
                    }
                }
            }
        }
        if !keys.is_empty() {
            return Ok(Old::Keys(keys.into_iter().collect()));
        }
        if !need.is_empty() {
            return Ok(Old::Need(need));
        }
        Ok(Old::Ready(out))
    }

    /// A block of an old tree AS STORED, to put again where that tree has it ([`Open::stored`], under ITS key).
    pub fn old_stored(&self, tree: &OldTree, cid: &Cid, groups: &[AssetGroup]) -> Option<(bool, Vec<u8>)> {
        let state = self.state_of(cid, groups)?;
        Some(match &tree.key {
            Some((by, k)) => (true, seal_block(k, *by, cid, &state)),
            None => (false, state),
        })
    }

    /// REPAIR in an old tree ([`Open::repair_group`]): its root from the parity logged with it, any other block from
    /// the group a held node of that tree lists it in.
    pub fn old_repair_group(&self, tree: &OldTree, missing: &Cid) -> Option<engine::repair::Group> {
        // The current tree's own block: its group there (a root's whole parity, not the two logged).
        if self.block_params(missing) == Some(tree.params(missing)) {
            if let Some(g) = self.repair_group(missing) {
                return Some(g);
            }
        }
        if *missing == tree.root {
            return (!tree.parity.is_empty()).then(|| engine::repair::root_group(tree.root, &tree.parity));
        }
        engine::repair::find_group(&self.blocks, tree.root, *missing)
    }

    /// [`Open::rebuild`] for a group naming only SOME of its parity (an old root's): the code counts every column, so
    /// those not named are not there.
    pub fn rebuild_from(&mut self, group: &engine::repair::Group) -> Result<(), String> {
        let mut have: Vec<Option<Vec<u8>>> =
            group.slots.iter().enumerate().map(|(i, c)| self.blocks.0.get(c).map(|b| group.stored(i, b))).collect();
        have.resize(group.k + PARITY, None);
        let body = engine::repair::rebuild(group, &have)?;
        self.blocks.insert(group.missing, &body);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use craftec_register_contract::wire::Params;
    use ed25519_dalek::{Signer, SigningKey};

    const CODE: &[u8] = b"\0asm\x01\0\0\0";
    fn sign(key: &SigningKey, o: &Open, seq: u64, hash: [u8; 32]) -> [u8; 64] {
        key.sign(&Params::parse(&o.params).unwrap().signed_message(false, seq, &hash)).to_bytes()
    }
    fn write(key: &SigningKey, o: &mut Open, k: &str, v: &str) {
        let (seq, h) = o.prepare_row(k.as_bytes(), v.as_bytes()).unwrap();
        o.commit(sign(key, o, seq, h)).unwrap();
    }
    fn flush(key: &SigningKey, o: &mut Open) -> Vec<(Cid, Vec<u8>)> {
        let Ok(Step::Ready(f)) = o.flush() else { panic!("a flush of held rows is ready") };
        o.commit(sign(key, o, f.seq, f.hash)).unwrap();
        f.blocks
    }

    /// HISTORY: a row changed across two flushes reads back at the root it had — the log written AFTER the flush that
    /// replaced it (a flush drops the tail's older entries), from the log read BEFORE it; a reader with the state only
    /// fetches the old tree's blocks as any read does.
    #[test]
    fn a_row_reads_back_as_it_was_at_a_logged_root() {
        let key = SigningKey::from_bytes(&[5; 32]);
        let member = key.verifying_key().to_bytes();
        let mut o = Open::new(CODE, &member, "notes");
        o.set_table_key([7; 32]);
        let mut net: BTreeMap<Cid, Vec<u8>> = BTreeMap::new();
        write(&key, &mut o, "a", "v1");
        net.extend(flush(&key, &mut o));
        let r1 = o.root().expect("a root after the first flush");
        write(&key, &mut o, "a", "v2");
        let (prior, found) = (o.root_log(), o.found());
        net.extend(flush(&key, &mut o));
        let r2 = o.root().unwrap();
        assert_ne!(r1, r2);
        assert!(o.root_log().is_empty(), "a flush keeps none of the tail's older entries");
        let (seq, h) = o.prepare_root_log(&prior, &found, r1, 1_000, 0, 20).expect("the replaced root is logged");
        o.commit(sign(&key, &o, seq, h)).unwrap();
        assert_eq!(o.root_log(), vec![(1_000, r1)]);
        assert_eq!(o.pending_rows(), 0, "the log is no row: no flush is owed to it");
        // A reader with the state only.
        let mut r = Open::new(CODE, &member, "notes");
        r.set_table_key([7; 32]);
        assert!(r.absorb(&o.writer.state()));
        let logged = r.root_log()[0].1;
        let mut at = |root: Cid, k: &str| -> Option<Vec<u8>> {
            for _ in 0..10 {
                match r.value_at(&root, k.as_bytes()).unwrap() {
                    Old::Ready(v) => return v,
                    Old::Need(ids) => ids.iter().for_each(|(_, id)| assert!(r.absorb_block(id, &net[id]))),
                    Old::Keys(k) => panic!("no epochs here: {k:?}"),
                }
            }
            panic!("the read did not finish")
        };
        assert_eq!(at(logged, "a").as_deref(), Some(b"v1".as_slice()), "as it was then");
        assert_eq!(at(r2, "a").as_deref(), Some(b"v2".as_slice()), "as it is now");
        assert_eq!(at(logged, "zz"), None, "control: a row that never was");
        // ITS HISTORY's asset: the old root and what only it reaches — none of the current tree's blocks.
        let Ok(Step::Ready(now)) = o.asset() else { panic!("the writer holds its tree") };
        let current: BTreeSet<Cid> = now.iter().flat_map(|g| g.slots.clone()).collect();
        let Ok(Old::Ready(old)) = o.history_asset(0, &BTreeSet::new()) else { panic!("the writer holds its old tree") };
        let older: BTreeSet<Cid> = old.groups.iter().flat_map(|(_, g)| g.slots[..g.k].to_vec()).collect();
        assert!(older.contains(&r1), "the logged root is kept");
        assert!(older.is_disjoint(&current), "nothing the current tree already keeps");
        assert!(!current.contains(&r1), "control: the current tree does not reach the old root");
    }

    /// HOW EACH TREE IS FOUND survives the log: a key of each kind, and the full log (200 roots) with its row within the
    /// tail's limits. A log with no such row (a page from before it wrote it) reads its roots as under the current key.
    #[test]
    fn the_found_row_reads_back_and_a_log_without_one_still_reads() {
        let key = SigningKey::from_bytes(&[5; 32]);
        let mut o = Open::new(CODE, &key.verifying_key().to_bytes(), "notes");
        o.set_table_key([7; 32]);
        write(&key, &mut o, "a", "v1");
        flush(&key, &mut o);
        let now = o.root().unwrap();
        let root = |i: u64| *blake3::hash(&i.to_be_bytes()).as_bytes();
        let kinds = [None, Some((KeyRef::Table, [1; 32])), Some((KeyRef::Epoch(9), [2; 32]))];
        let found: BTreeMap<Cid, Found> = (0..200).map(|i| (root(i), Found { key: kinds[i as usize % 3], parity: vec![[3; 32]; i as usize % 3] })).collect();
        let prior: Vec<_> = (0..199).map(|i| (i, root(i))).collect();
        let (seq, h) = o.prepare_root_log(&prior, &found, root(199), 199, 0, 200).unwrap();
        o.commit(sign(&key, &o, seq, h)).expect("within the tail's limits");
        let row = o.writer.body().entries[ROOT_FOUND].value.clone().unwrap().len();
        println!("the found row at 200 roots: {row} bytes");
        assert!(row < 16 * 1024, "{row}");
        assert_eq!(o.root_log().len(), 200);
        let mut read = o.found();
        let current = read.remove(&now).expect("the current tree is found too");
        assert_eq!(read, found);
        // Dropped (as a page from before it leaves the log): under the current key, nothing of their parity known.
        let (seq, h) = o.prepare(vec![Op::Delete { key: ROOT_FOUND.to_vec() }]).unwrap();
        o.commit(sign(&key, &o, seq, h)).unwrap();
        assert_eq!(o.found()[&root(4)], Found { key: current.key, parity: vec![] });
    }
}
