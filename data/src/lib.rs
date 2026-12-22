//! DATA (ARCHITECTURE §1): an ACCOUNT's table for one app: a TAIL, whose state is the tree root plus the rows written
//! since the last flush. It is the account's, not a node's: its key is the account's DATA key, which every node of
//! the account holds, so any of them reads and writes it, and losing a node loses nothing.
//!
//! The tail's params are the Register's: the data key and a label `t/<table>`. No site is in it: the table is the
//! account's, and every site the person allows (its grant, kept by the identity delegate) reads and writes the same
//! one — another developer's front end, or a second address for the same app. The address is derived, never looked
//! up.
//!
//! This holds each open tail's WRITER (`tail::Writer`, the SDK's one client of the contract) and feeds it every
//! state the node sends (a GET or a subscription push), verified in full. Signing is the identity delegate's: the
//! page takes `message` out, the delegate signs it, the signature comes back to `commit`.

use craftec_register_contract::wire::Signed;
use freenet_prolly::apply::ApplyError;
use freenet_prolly::range::{range, read_value, PageEnd, Range, RangeError};
use freenet_prolly::store::{MemBlocks, ReadError};
use freenet_prolly::Cid;
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};
use tail::{Op, Unsigned, Writer};
use ::hex::encode as hex;


/// A table's tail is FLUSHED into its tree once it holds this many rows: the tail stays small (every write re-signs
/// and every reader re-reads the whole tail), the tree holds the rest.
pub const FLUSH_AT: usize = 32;

/// Whether a FLUSH is due (page and node): a tail is never left holding `FLUSH_AT` rows — `adding`: the rows about to be
/// written (the node asks before it writes), or 0 (the page asks after).
pub fn flush_due(pending: usize, adding: usize) -> bool {
    pending + adding >= FLUSH_AT
}

/// A table's PLACE in its writer's catalog (page and node read and write it one way): `Listed` (found by its name),
/// `Blinded` (at its blinded name), `None` (listed, never made).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Place {
    Listed,
    Blinded,
    None,
}
/// A catalog row's place (anything not a place: `Listed`, by its name).
pub fn catalog_place(v: &[u8]) -> Place {
    let o: serde_json::Value = serde_json::from_slice(v).unwrap_or_default();
    if o["n"] == 1 {
        Place::None
    } else if o["b"] == 1 {
        Place::Blinded
    } else {
        Place::Listed
    }
}
/// A CATALOG ROW's place — `None` for a value that is not one (a card holds rows of its own beside the tables it lists:
/// a handle, an inbox key, its member, its devices — `catalog_place` reads any of those as "listed", K8.7 found it).
pub fn catalog_row(v: &[u8]) -> Option<Place> {
    let o: serde_json::Map<String, serde_json::Value> = serde_json::from_slice(v).ok()?;
    if o.is_empty() || !o.keys().all(|k| ["at", "b", "n"].contains(&k.as_str())) {
        return None;
    }
    Some(catalog_place(v))
}
/// A catalog row for `place`, noted `at` (ms) when given.
pub fn catalog_value(place: Place, at: Option<u64>) -> Vec<u8> {
    let mut o = serde_json::Map::new();
    if let Some(at) = at {
        o.insert("at".into(), at.into());
    }
    if place != Place::Listed {
        o.insert("b".into(), 1.into());
    }
    if place == Place::None {
        o.insert("n".into(), 1.into());
    }
    serde_json::Value::Object(o).to_string().into_bytes()
}

/// The tail's own row naming the ROOT's parity blocks (the root's group of one, `engine::repair::root_parity`): the
/// root is the one block no parent's group covers, so its parity ids ride beside the root, in the tail, where a
/// reader missing the root still finds them. Hidden from the rows; never written into the tree.
pub const ROOT_PARITY: &[u8] = b"\0root-parity";

/// The tail's own row naming the key its tree is SEALED with (ARCHITECTURE: sealing covers whole tree nodes): every
/// tree block of a private table in a Sealed contract at its address ([`block_address`]), sealed whole
/// ([`seal_block`]), with the rows IN THE CLEAR inside — so keys stay ordered (range reads work) and nothing of the
/// tree's shape shows. (A PUBLIC table's tree is in the clear: Block contracts named by their ids.)
///
/// Its value names THE ONE KEY the whole tree is sealed with: that key's header ([`KeyRef::header`]) and its id
/// ([`key_id`]). Every block's address comes from that key ([`Open::address_key`]), so the same block sealed under
/// another key lives at ANOTHER address: a Sealed contract keeps the first state it is given, and a tree sealed over
/// to a new key (an epoch moved, a fork healed onto the winner's) must never land where the old one is. A flush whose
/// key is not the tree's builds the tree again, whole, under its own.
pub const SEALED_TREE: &[u8] = b"\0sealed-tree";

/// A sealed row's key and value, and a sealed tree block, start with WHICH KEY sealed them: `[1, 0]` the table's own
/// key (derived from the account's data key), or `[2, epoch]` the account's key of that MLS epoch. (A PUBLIC table's
/// rows are in the clear.)
pub const SEALED: u8 = 1;
pub const SEALED_EPOCH: u8 = 2;

/// Which key sealed something. The table's own key is for the `mls` channel (a node reads it before it holds any
/// epoch) and for an account with no group on this node; every other table is sealed with its epoch's key, so a node
/// removed from the account reads nothing written after. Ordered: an epoch is newer than the table's key, a later
/// epoch newer than an earlier one — rows are only ever sealed over UPWARD.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum KeyRef {
    Table,
    Epoch(u64),
}

impl KeyRef {
    pub fn header(self) -> Vec<u8> {
        match self {
            KeyRef::Table => vec![SEALED, 0],
            KeyRef::Epoch(e) => [&[SEALED_EPOCH][..], &e.to_be_bytes()].concat(),
        }
    }

    /// Which key sealed `raw`, and how long its header is. `None`: it is not sealed (plaintext), or its header is
    /// not one this code reads.
    pub fn of(raw: &[u8]) -> Option<(KeyRef, usize)> {
        match *raw.first()? {
            SEALED if raw.get(1) == Some(&0) => Some((KeyRef::Table, 2)),
            SEALED_EPOCH => Some((KeyRef::Epoch(u64::from_be_bytes(raw.get(1..9)?.try_into().ok()?)), 9)),
            _ => None,
        }
    }
}

fn subkey(tk: &[u8; 32], what: &str) -> [u8; 32] {
    blake3::derive_key(what, tk)
}

fn nonce(key: &[u8; 32], parts: &[&[u8]]) -> [u8; 24] {
    let mut h = blake3::Hasher::new_keyed(key);
    for p in parts {
        h.update(&(p.len() as u32).to_le_bytes());
        h.update(p);
    }
    h.finalize().as_bytes()[..24].try_into().expect("24")
}

fn aead(key: &[u8; 32], n: &[u8; 24], aad: &[u8], data: &[u8], open: bool) -> Option<Vec<u8>> {
    use chacha20poly1305::aead::{Aead, Payload};
    use chacha20poly1305::{KeyInit, XChaCha20Poly1305, XNonce};
    let c = XChaCha20Poly1305::new(key.into());
    let p = Payload { msg: data, aad };
    if open {
        c.decrypt(XNonce::from_slice(n), p).ok()
    } else {
        c.encrypt(XNonce::from_slice(n), p).ok()
    }
}

/// A row key, sealed DETERMINISTICALLY (the nonce from the key itself): the same row under the same key always seals
/// to the same bytes, so a write or delete of a row finds the row; nothing else about the key shows.
pub fn seal_key(tk: &[u8; 32], by: KeyRef, key: &[u8]) -> Vec<u8> {
    let head = by.header();
    let k = subkey(tk, "craftworks 2026-09-28 sealed row key");
    let n = nonce(&k, &[key]);
    [&head[..], &n, &aead(&k, &n, &head, key, false).expect("seals")].concat()
}

/// A row value, sealed and BOUND to its sealed key (a value moved to another row does not open).
pub fn seal_value(tk: &[u8; 32], by: KeyRef, sealed_key: &[u8], value: &[u8]) -> Vec<u8> {
    let k = subkey(tk, "craftworks 2026-09-28 sealed row value");
    let n = nonce(&k, &[sealed_key, value]);
    [&by.header()[..], &n, &aead(&k, &n, sealed_key, value, false).expect("seals")].concat()
}

pub fn open_key(tk: &[u8; 32], raw: &[u8]) -> Option<Vec<u8>> {
    let (_, hl) = KeyRef::of(raw)?;
    let (head, rest) = raw.split_at(hl);
    let (n, ct) = rest.split_at_checked(24)?;
    aead(&subkey(tk, "craftworks 2026-09-28 sealed row key"), n.try_into().ok()?, head, ct, true)
}

pub fn open_value(tk: &[u8; 32], sealed_key: &[u8], raw: &[u8]) -> Option<Vec<u8>> {
    let (_, hl) = KeyRef::of(raw)?;
    let (n, ct) = raw[hl..].split_at_checked(24)?;
    aead(&subkey(tk, "craftworks 2026-09-28 sealed row value"), n.try_into().ok()?, sealed_key, ct, true)
}

/// A tree block SEALED WHOLE (its Block state, `kind ‖ body`), bound to its id. The nonce comes from the key and the
/// id, and an id names exactly one content, so the same block under the same key is always the same bytes.
pub fn seal_block(tk: &[u8; 32], by: KeyRef, cid: &Cid, state: &[u8]) -> Vec<u8> {
    let head = by.header();
    let k = subkey(tk, "craftworks 2026-09-28 sealed block");
    let n = nonce(&k, &[cid]);
    [&head[..], &n, &aead(&k, &n, &[&head[..], cid].concat(), state, false).expect("seals")].concat()
}

pub fn open_block(tk: &[u8; 32], cid: &Cid, raw: &[u8]) -> Option<Vec<u8>> {
    let (_, hl) = KeyRef::of(raw)?;
    let (head, rest) = raw.split_at(hl);
    let (n, ct) = rest.split_at_checked(24)?;
    aead(&subkey(tk, "craftworks 2026-09-28 sealed block"), n.try_into().ok()?, &[head, cid].concat(), ct, true)
}

/// Where a sealed block lives: a keyed hash of its id under the table's own key (the Sealed contract's params). Only
/// the account names it; nobody else can tell which blocks are one table's, or link a block to the one it came from.
pub fn block_address(tk: &[u8; 32], cid: &Cid) -> [u8; 32] {
    *blake3::keyed_hash(&subkey(tk, "craftworks 2026-09-28 block address"), cid).as_bytes()
}

/// A key's id, as a tree names the key it is sealed with ([`SEALED_TREE`]): says which key, gives nothing of it.
pub fn key_id(k: &[u8; 32]) -> [u8; 32] {
    subkey(k, "craftworks 2026-10-04 tree key id")
}

pub struct Open {
    pub params: Vec<u8>,
    /// The Tail contract's code (the node needs it for the first PUT) and its hash (what names the instance).
    pub code: std::sync::Arc<Vec<u8>>,
    pub code_hash: [u8; 32],
    pub writer: Writer,
    /// Whether the network holds this tail (a GET found it, or this page put it). Before, the first write is a PUT
    /// of the whole state; after, every write is an UPDATE carrying one delta.
    pub on_network: bool,
    pub pending: Option<Unsigned>,
    /// The tree's blocks this page holds (fetched and opened, or built by a flush), by id: `Blocks` bodies, in the
    /// clear.
    pub blocks: MemBlocks,
    /// A flush's new blocks, kept until its step is signed and sent: then they are this page's too.
    staged: Option<MemBlocks>,
    /// The table's own key, from the identity delegate: the key of [`KeyRef::Table`], and the key its sealed blocks'
    /// addresses come from. Without it nothing of the table reads, and nothing is written.
    pub table_key: Option<[u8; 32]>,
    /// The account's epoch keys for this table this page holds, and the epochs the identity had none for.
    epochs: BTreeMap<u64, [u8; 32]>,
    /// ALTERNATE keys of an epoch — a group branch that lost the race for that epoch (`keys`' heal): read with, never
    /// written with; a row opened with one is stale, sealed over under the epoch's own key by `migrate`.
    alternates: BTreeMap<u64, Vec<[u8; 32]>>,
    no_key: BTreeSet<u64>,
    /// The key new rows and blocks are sealed with.
    pub writes: Option<KeyRef>,
    /// Tail rows the last read found under an OLDER key than `writes` (or plaintext): by row, the stored keys it is
    /// under and its value. Sealed over by `migrate`; a write of the same row deletes them in its own step.
    stale: BTreeMap<Vec<u8>, (Vec<Vec<u8>>, Vec<u8>)>,
    /// Tail rows the last read could not open here (sealed under a key not held: a group fork's other branch).
    unreadable: usize,
    /// Sealed blocks fetched before their epoch's key was held: opened when it is.
    locked: BTreeMap<Cid, Vec<u8>>,
    /// The key this tail is under: its writer's.
    pub writer_key: [u8; 32],
    /// A PUBLIC tail (a person's card, a board's public copies): rows in the clear, readable by anyone who can name
    /// it; never sealed — and its tree in the clear too (Block contracts named by their ids, as trees from before
    /// sealing), so it grows past what one tail holds.
    pub public: bool,
    /// SEALED BY A GROUP (a space's table, the account's): its table key READS what was written before any epoch, and
    /// is never WRITTEN with (FOUNDATION "WHO RECEIVES IS DECIDED BY THE ONE WHO SEALS": a table key anyone who once
    /// held it — or anyone who names the space — opens) — only a current epoch's key is (`group_sealed`).
    pub group: bool,
    /// What this page's flushes put, by block id (the tests' network).
    #[cfg(test)]
    sent: BTreeMap<Cid, Vec<u8>>,
}

/// A flush, ready: the blocks to put FIRST (by id, the state to store: sealed whole), then the step to sign.
pub struct Flush {
    /// Whether the blocks are sealed (at their addresses in Sealed contracts) or in the clear (a public tree: Block
    /// contracts named by their ids).
    pub sealed: bool,
    /// The key the new tree is sealed with: its blocks' addresses come from it ([`block_address`]).
    pub address_key: Option<[u8; 32]>,
    pub seq: u64,
    pub hash: [u8; 32],
    pub blocks: Vec<(Cid, Vec<u8>)>,
}
impl Flush {
    /// WHERE EACH BLOCK GOES (page and node, the one placing — G2c phase 2: the node's flush knew only the sealed one,
    /// so a PUBLIC feed due a flush — its own `pub-keyops`, 32 rows pending — refused every write): `(sealed, the
    /// contract's params, the block's state)` — a sealed tree's at its address under the Sealed code, a public tree's in
    /// the clear, the Block contract its id names.
    pub fn placed(&self) -> Result<Vec<(bool, [u8; 32], &[u8])>, String> {
        let tk = if self.sealed { Some(self.address_key.ok_or("this table's key is not held here")?) } else { None };
        Ok(self.blocks.iter().map(|(cid, st)| match tk {
            Some(tk) => (true, block_address(&tk, cid), st.as_slice()),
            None => (false, *cid, st.as_slice()),
        }).collect())
    }
}

/// A group of a table's asset: `k` members, then their parity (none for a tree written before parity).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AssetGroup {
    pub slots: Vec<Cid>,
    pub k: usize,
}

/// What a flush or a read needs before it can go on.
pub enum Step<T> {
    Ready(T),
    /// These tree blocks, fetched and handed to `absorb_block`, then ask again.
    Need(Vec<Cid>),
    /// The keys of these epochs of the account (the identity's, for this table), handed to `epoch_key`, then ask
    /// again.
    Keys(Vec<u64>),
}

/// Every row in the clear, and what reading them found.
/// A page of rows (`Open::page`): in its order, and the key to continue after (`None`: done).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Page {
    pub rows: Vec<(Vec<u8>, Vec<u8>)>,
    pub next: Option<Vec<u8>>,
}

struct Rows {
    rows: BTreeMap<Vec<u8>, Vec<u8>>,
    stale: BTreeMap<Vec<u8>, (Vec<Vec<u8>>, Vec<u8>)>,
    unreadable: usize,
}

/// THE TAIL CODE's HASH, kept for the code last hashed (12-23, k68 on fx: the identity delegate makes an `Open` for every
/// table a round touches — blake3 of the 140 KB tail code each time, in its duty time). The kept hash answers only the
/// same bytes: compared whole, never by address alone.
fn tail_hash(code: &[u8]) -> [u8; 32] {
    thread_local! {
        static LAST: std::cell::RefCell<Option<(Vec<u8>, [u8; 32])>> = const { std::cell::RefCell::new(None) };
    }
    LAST.with(|l| {
        let mut l = l.borrow_mut();
        if let Some((_, h)) = l.as_ref().filter(|(c, _)| c.as_slice() == code) {
            return *h;
        }
        let h = contract_keys::code_hash(code);
        *l = Some((code.to_vec(), h));
        h
    })
}

impl Open {
    /// Table `table` of the account whose data key is `key`.
    pub fn new(tail_code: &[u8], key: &[u8; 32], table: &str) -> Open {
        let params = contract_keys::register_params(key, &[b"t/".as_slice(), table.as_bytes()].concat());
        let writer = Writer::new(&params).expect("our own params parse");
        Open {
            params,
            code: std::sync::Arc::new(tail_code.to_vec()),
            code_hash: tail_hash(tail_code),
            writer,
            on_network: false,
            pending: None,
            blocks: MemBlocks::default(),
            staged: None,
            table_key: None,
            epochs: BTreeMap::new(),
            alternates: BTreeMap::new(),
            no_key: BTreeSet::new(),
            writes: None,
            stale: BTreeMap::new(),
            unreadable: 0,
            locked: BTreeMap::new(),
            writer_key: *key,
            public: false,
            group: false,
            #[cfg(test)]
            sent: BTreeMap::new(),
        }
    }

    /// The tail's signed state as this page holds it (re-published as it is: the network keeps the newest).
    pub fn state(&self) -> Vec<u8> {
        self.writer.state()
    }

    /// The instance id, as the node writes it (base58).
    pub fn id(&self) -> String {
        bs58::encode(self.id_bytes()).into_string()
    }

    /// The instance id: `contract_keys::instance` (the node's derivation, pinned to the stdlib by the SDK's tests).
    pub fn id_bytes(&self) -> [u8; 32] {
        contract_keys::instance(&self.code_hash, &self.params)
    }

    /// The table's own key: rows and blocks under it read, and — until an epoch's key is given — writes use it.
    pub fn set_table_key(&mut self, key: [u8; 32]) {
        self.table_key = Some(key);
        if !self.group {
            self.writes.get_or_insert(KeyRef::Table);
        }
    }
    /// SEALED BY A GROUP (`group`): written only with a current epoch's key — none yet, nothing is written.
    pub fn group_sealed(&mut self) {
        self.group = true;
        if self.writes == Some(KeyRef::Table) {
            self.writes = None;
        }
    }
    /// NO GENERATION TO WRITE WITH now (the group's writing mark cleared): nothing written until one is given.
    pub fn no_writing_epoch(&mut self) {
        if self.group {
            self.writes = None;
        }
    }

    /// An epoch's key for this table (`None`: the identity has none for it). `current`: new writes are sealed with it.
    /// Blocks that were waiting for it are opened now.
    pub fn epoch_key(&mut self, epoch: u64, key: Option<[u8; 32]>, current: bool) {
        match key {
            Some(k) => {
                self.epochs.insert(epoch, k);
                if current {
                    self.writes = Some(KeyRef::Epoch(epoch));
                }
            }
            None => {
                self.no_key.insert(epoch);
            }
        }
        let waiting: Vec<Cid> = self.locked.keys().copied().collect();
        for cid in waiting {
            let raw = self.locked.remove(&cid).expect("listed");
            self.absorb_block(&cid, &raw);
        }
    }

    fn key_for(&self, by: KeyRef) -> Option<[u8; 32]> {
        match by {
            KeyRef::Table => self.table_key,
            KeyRef::Epoch(e) => self.epochs.get(&e).copied(),
        }
    }

    /// Every key that may open what is sealed under `by`: its own, then (an epoch) the alternates of that epoch.
    fn keys_for(&self, by: KeyRef) -> Vec<[u8; 32]> {
        let mut ks: Vec<[u8; 32]> = self.key_for(by).into_iter().collect();
        if let KeyRef::Epoch(e) = by {
            ks.extend(self.alternates.get(&e).into_iter().flatten().copied());
        }
        ks
    }

    /// An ALTERNATE key of an epoch (see `alternates`): blocks waiting for a key are tried again.
    pub fn epoch_key_also(&mut self, epoch: u64, key: [u8; 32]) {
        let list = self.alternates.entry(epoch).or_default();
        if self.epochs.get(&epoch) != Some(&key) && !list.contains(&key) {
            list.push(key);
        }
        let waiting: Vec<Cid> = self.locked.keys().copied().collect();
        for cid in waiting {
            let raw = self.locked.remove(&cid).expect("listed");
            self.absorb_block(&cid, &raw);
        }
    }

    /// The key the tree names as the one it is sealed with (see [`SEALED_TREE`]) — `(which, its id)`; `None`: no tree
    /// yet (or a public one).
    /// WHY a sealed tree does not open here, with what settles it (a support read tells a missing epoch from another
    /// branch's key): the key the tree names, whether this page holds that epoch at all, and the epochs it holds.
    fn sealed_why(&self) -> String {
        let held: Vec<u64> = self.epochs.keys().copied().collect();
        let held = match held.len() {
            0 => "none".to_string(),
            n if n <= 6 => format!("{held:?}"),
            n => format!("{n}: {}..{}", held[0], held[n - 1]),
        };
        match self.tree_key_ref() {
            Some((KeyRef::Epoch(e), _)) if self.no_key.contains(&e) => format!("its tree is sealed with a key this page does not hold (epoch {e}: no key here; held {held})"),
            Some((KeyRef::Epoch(e), _)) => format!("its tree is sealed with a key this page does not hold (epoch {e}: the key held here does not open it — another branch's; held {held})"),
            Some((KeyRef::Table, _)) => "its tree is sealed with a key this page does not hold (the table's own key)".into(),
            None => "its tree is sealed with a key this page does not hold (it names no key)".into(),
        }
    }

    fn tree_key_ref(&self) -> Option<(KeyRef, [u8; 32])> {
        let v = self.writer.current()?.body.entries.get(SEALED_TREE)?.value.clone()?;
        let (by, hl) = KeyRef::of(&v)?;
        Some((by, v.get(hl..hl + 32)?.try_into().ok()?))
    }

    /// A tree that names no key (written before the fresh start of 2026-10-04): read as no tree at all — the tail's own
    /// rows are the table — and built again, in the current form, by the next flush. Nothing written since lacks it.
    fn tree_from_before(&self) -> bool {
        self.sealed_tree() && self.tree_key_ref().is_none() && self.writer.current().is_some_and(|t| t.body.root.is_some())
    }

    /// THE key the tree's blocks are sealed with and their addresses come from: found by its id among the keys held
    /// for it (its epoch's own, or an alternate). `None`: not held here.
    pub fn address_key(&self) -> Option<[u8; 32]> {
        let (by, id) = self.tree_key_ref()?;
        self.keys_for(by).into_iter().find(|k| key_id(k) == id)
    }

    /// Whether the tail's tree is sealed whole (see [`SEALED_TREE`]): every private table's is.
    pub fn sealed_tree(&self) -> bool {
        !self.public
    }

    /// Where the tree block `cid` lives: `(sealed, params)` — a Sealed contract at its address, or (a public tree) the
    /// Block contract its id names.
    pub fn block_params(&self, cid: &Cid) -> Option<(bool, [u8; 32])> {
        if self.sealed_tree() {
            Some((true, block_address(&self.address_key()?, cid)))
        } else {
            Some((false, *cid))
        }
    }

    /// Forget the local state: a write the network refused never landed, so the next state read is the truth.
    pub fn reset(&mut self) {
        self.writer = Writer::new(&self.params).expect("our own params parse");
        self.pending = None;
    }

    /// A state from the network. Taken only if it verifies and is not behind what this writer holds.
    pub fn absorb(&mut self, state: &[u8]) -> bool {
        self.on_network = true;
        match Writer::resume(&self.params, state) {
            Some(w) if w.seq() >= self.writer.seq() => {
                self.writer = w;
                true
            }
            _ => false,
        }
    }

    /// One row written (an empty value deletes it), SEALED with the key writes use: the step to sign. `None` without
    /// that key, or if the tail would refuse it. The row's copies under older keys are deleted in the same step. (A
    /// feed's value is already a version, shaped by the `feed` package; a delete there is a version, never empty.)
    pub fn prepare_row(&mut self, key: &[u8], value: &[u8]) -> Option<(u64, [u8; 32])> {
        let ops = self.row_ops(key, value)?;
        self.prepare(ops)
    }

    /// WHY `prepare_row(key, value)` gave none — which limit of the tail refused it, with the sizes (11-26, k87-three on
    /// fy: "the tail refuses that write (too large?)" was all a refused save of the account's tree said, and was read as
    /// a generation lost under the table; the row was its tree, over the tail's one-row limit).
    pub fn row_refusal(&self, key: &[u8], value: &[u8]) -> String {
        let name = String::from_utf8_lossy(&key[..key.len().min(48)]).into_owned();
        let Some(ops) = self.row_ops(key, value) else {
            return match self.writes {
                None => format!("row {name}: this table writes with no key here"),
                Some(KeyRef::Epoch(e)) => format!("row {name}: the key of epoch {e} it writes with is not held here"),
                Some(KeyRef::Table) => format!("row {name}: the table's own key is not held here"),
            };
        };
        for op in &ops {
            let (k, v) = match op {
                Op::Set { key, value } => (key, Some(value)),
                Op::Delete { key } => (key, None),
                Op::Flush { .. } => continue,
            };
            if k.is_empty() || k.len() > tail::MAX_KEY {
                return format!("row {name}: its key, {} bytes sealed, is over the tail's {}-byte limit for a key", k.len(), tail::MAX_KEY);
            }
            if let Some(v) = v.filter(|v| v.len() > tail::MAX_VALUE) {
                return format!("row {name}: {} bytes sealed ({} given), over the tail's {}-byte limit for one row", v.len(), value.len(), tail::MAX_VALUE);
            }
        }
        let body = self.writer.body().encode().len();
        let adds: usize = ops.iter().map(|op| match op { Op::Set { key, value } => key.len() + value.len(), Op::Delete { key } => key.len(), Op::Flush { .. } => 0 }).sum();
        if body + adds > tail::MAX_BODY {
            return format!("row {name}: the tail's pending rows ({body} bytes) and this one ({adds}) are over its {}-byte limit — flushed into its tree first", tail::MAX_BODY);
        }
        format!("row {name}: {} operation(s) at step {} — not a step the tail takes", ops.len(), self.writer.seq() + 1)
    }

    /// SEVERAL ROWS in ONE step (what must land together: a re-keyed file's row and its progress cleared), each as
    /// `prepare_row` writes one.
    pub fn prepare_rows(&mut self, rows: &[(Vec<u8>, Vec<u8>)]) -> Option<(u64, [u8; 32])> {
        let mut ops = Vec::new();
        for (k, v) in rows {
            ops.extend(self.row_ops(k, v)?);
        }
        self.prepare(ops)
    }

    /// One row's operations: sealed with the key writes use (a public tail: in the clear), its copies under older keys
    /// deleted.
    fn row_ops(&self, key: &[u8], value: &[u8]) -> Option<Vec<Op>> {
        if self.public {
            return Some(vec![if value.is_empty() { Op::Delete { key: key.to_vec() } } else { Op::Set { key: key.to_vec(), value: value.to_vec() } }]);
        }
        let by = self.writes?;
        let tk = self.key_for(by)?;
        let sk = seal_key(&tk, by, key);
        let mut ops = vec![if value.is_empty() {
            Op::Delete { key: sk.clone() }
        } else {
            Op::Set { value: seal_value(&tk, by, &sk, value), key: sk.clone() }
        }];
        if let Some((old, _)) = self.stale.get(key) {
            ops.extend(old.iter().filter(|o| **o != sk).map(|o| Op::Delete { key: o.clone() }));
        }
        Some(ops)
    }

    /// SEAL OVER up to `n` rows under an older key (or an alternate's): each written under the key writes use and its old
    /// copies deleted, in ONE step. `None` when there are none (or no key).
    pub fn migrate(&mut self, n: usize) -> Option<(u64, [u8; 32])> {
        let by = self.writes?;
        let tk = self.key_for(by)?;
        let mut ops = Vec::new();
        for (k, (old, v)) in self.stale.iter().take(n) {
            let sk = seal_key(&tk, by, k);
            ops.push(Op::Set { value: seal_value(&tk, by, &sk, v), key: sk.clone() });
            ops.extend(old.iter().filter(|o| **o != sk).map(|o| Op::Delete { key: o.clone() }));
        }
        if ops.is_empty() {
            return None;
        }
        self.prepare(ops)
    }

    /// The next step: what to sign (the Register's message fields).
    pub fn prepare(&mut self, ops: Vec<Op>) -> Option<(u64, [u8; 32])> {
        let u = self.writer.prepare(ops)?;
        let out = (u.seq, u.body.hash());
        self.pending = Some(u);
        Some(out)
    }

    /// A block the network sent, kept if it is one this table asked for: its id is computed from the bytes, never
    /// taken on trust. A sealed tree's block is opened first (with the key its header names); one whose epoch's key
    /// is not held yet is kept until it is.
    pub fn absorb_block(&mut self, want: &Cid, state: &[u8]) -> bool {
        if !self.sealed_tree() {
            return self.take_block(want, state);
        }
        let Some((by, _)) = KeyRef::of(state) else { return false };
        let keys = self.keys_for(by);
        if keys.is_empty() {
            self.locked.insert(*want, state.to_vec());
            return true;
        }
        match keys.iter().find_map(|tk| open_block(tk, want, state)) {
            Some(plain) => self.take_block(want, &plain),
            None => false,
        }
    }

    fn take_block(&mut self, want: &Cid, state: &[u8]) -> bool {
        match contract_keys::block::block_of_state(state) {
            Some((id, body)) if id == *want => {
                self.blocks.insert(id, body);
                true
            }
            _ => false,
        }
    }

    /// Blocks a read needs: to fetch, or (fetched, sealed under an epoch not held) the keys to get first.
    fn need<T>(&self, ids: Vec<Cid>) -> Result<Step<T>, String> {
        let (mut fetch, mut keys) = (Vec::new(), BTreeSet::new());
        for id in ids {
            match self.locked.get(&id).and_then(|raw| KeyRef::of(raw)) {
                None => fetch.push(id),
                Some((KeyRef::Epoch(e), _)) if !self.no_key.contains(&e) => {
                    keys.insert(e);
                }
                Some((by, _)) => return Err(format!("a tree block is sealed with a key this node does not hold ({by:?})")),
            }
        }
        Ok(if keys.is_empty() { Step::Need(fetch) } else { Step::Keys(keys.into_iter().collect()) })
    }

    /// The step (seq) of the state this table holds — what a trace names as the state it read.
    pub fn seq(&self) -> u64 {
        self.writer.seq()
    }

    /// Pending rows in the tail (its own rows are not ones).
    pub fn pending_rows(&self) -> usize {
        self.writer.body().entries.keys().filter(|k| k.first() != Some(&0)).count()
    }

    /// The root's parity ids, as the tail names them.
    pub fn root_parity_ids(&self) -> Vec<Cid> {
        let body = self.writer.body();
        let Some(e) = body.entries.get(ROOT_PARITY) else { return Vec::new() };
        e.value.as_deref().unwrap_or_default().chunks_exact(32).map(|c| c.try_into().expect("32")).collect()
    }

    /// The table's ASSET (phase 4, Lifecycle: what keeping it keeps): every block its current tree reaches, in the
    /// groups they are coded in — the root's group of one, then each node's groups (a branch's children, a leaf's
    /// values), each `k` members then their parity. `Need` the nodes not held yet (the walk descends through them).
    pub fn asset(&self) -> Result<Step<Vec<AssetGroup>>, String> {
        let Some(root) = self.writer.body().root else { return Ok(Step::Ready(Vec::new())) };
        let mut groups = vec![AssetGroup { slots: [vec![root], self.root_parity_ids()].concat(), k: 1 }];
        let (mut stack, mut seen, mut need) = (vec![root], BTreeSet::new(), Vec::new());
        while let Some(cid) = stack.pop() {
            if !seen.insert(cid) {
                continue;
            }
            let Some(bytes) = self.blocks.0.get(&cid) else {
                need.push(cid);
                continue;
            };
            let node = freenet_prolly::node::Node::parse(bytes).map_err(|e| format!("tree node {} does not parse: {e:?}", hex(&cid)))?;
            let ids: Vec<Cid> = node.parity().collect();
            let pn = freenet_prolly::parity::PARITY;
            for (g, (_, members)) in freenet_prolly::parity::group_members(&node).into_iter().enumerate() {
                let par = ids.get(pn * g..pn * (g + 1)).unwrap_or(&[]);
                let k = members.len();
                groups.push(AssetGroup { slots: [members, par.to_vec()].concat(), k });
            }
            if !node.is_leaf() {
                for i in 0..node.len() {
                    stack.push(node.child(i).0);
                }
            }
        }
        if !need.is_empty() {
            return self.need(need);
        }
        Ok(Step::Ready(groups))
    }

    /// A block of the asset AS STORED — to put again (re-publishing it, or repairing it where it is missing): held
    /// here, it is its block state (sealed at its address for a sealed tree, with the key writes use: the nonce comes
    /// from the key and the id, so the bytes are the same as the first put's under that key); a PARITY block is coded
    /// again from its group's members, all held. `(sealed, state)`; `None`: neither can be made here.
    pub fn stored(&self, cid: &Cid, groups: &[AssetGroup]) -> Option<(bool, Vec<u8>)> {
        let state = match self.blocks.0.get(cid) {
            Some(body) => contract_keys::block::block_state(cid, body)?,
            None => {
                let g = groups.iter().find(|g| g.slots[g.k..].contains(cid))?;
                let members: Option<Vec<Vec<u8>>> = g.slots[..g.k]
                    .iter()
                    .map(|m| self.blocks.0.get(m).and_then(|b| contract_keys::block::block_state(m, b)))
                    .collect();
                let p = freenet_prolly::parity::encode_group(&members?).ok()?.into_iter().find(|p| freenet_prolly::block_id(freenet_prolly::kind::PARITY, p) == *cid)?;
                contract_keys::block::block_state(cid, &p)?
            }
        };
        if !self.sealed_tree() {
            return Some((false, state));
        }
        // Under the TREE's key — the one its address comes from — never another.
        let (by, _) = self.tree_key_ref()?;
        Some((true, seal_block(&self.address_key()?, by, cid, &state)))
    }

    /// REPAIR: the group a missing tree block can be rebuilt from — the root's group of one, or the group a held
    /// node lists it in. `None`: nothing held names a group for it.
    pub fn repair_group(&self, missing: &Cid) -> Option<engine::repair::Group> {
        let root = self.writer.body().root?;
        if *missing == root {
            let ids = self.root_parity_ids();
            return (!ids.is_empty()).then(|| engine::repair::root_group(root, &ids));
        }
        engine::repair::find_group(&self.blocks, root, *missing)
    }

    /// Rebuild `missing` from what is held of its group; kept only if it hashes to `missing` (`engine::repair::rebuild`).
    pub fn rebuild(&mut self, group: &engine::repair::Group) -> Result<(), String> {
        let have: Vec<Option<Vec<u8>>> =
            group.slots.iter().enumerate().map(|(i, c)| self.blocks.0.get(c).map(|b| group.stored(i, b))).collect();
        let body = engine::repair::rebuild(group, &have)?;
        self.blocks.insert(group.missing, &body);
        Ok(())
    }

    /// Whether the tree is sealed under another key than writes' (an epoch moved, a fork healed onto the winner's):
    /// the next flush builds it again whole under writes' key, so readers who hold only that one read it.
    pub fn rekey(&self) -> bool {
        let has_tree = self.writer.current().is_some_and(|t| t.body.root.is_some());
        let tk = self.writes.and_then(|by| self.key_for(by));
        self.sealed_tree() && has_tree && tk.is_some() && self.address_key() != tk
    }

    /// FLUSH: write the tail's rows — opened: the tree holds them in the clear, inside sealed blocks — into the tree
    /// (the SDK's `flush_into`, the tree library's own `apply`), and prepare the step that names the new root. A tree
    /// under another key than writes' is built again whole under it. The blocks go out FIRST: a tail must never name a root whose blocks
    /// are not there. `Need` when the old tree's blocks along the edited paths are not held yet; `Keys` when a row is
    /// sealed under an epoch whose key is not held yet.
    pub fn flush(&mut self) -> Result<Step<Flush>, String> {
        self.flush_given(None)
    }

    /// REPLACE (a repair, never an ordinary write): the table becomes exactly `rows` (plain keys and values) — a new
    /// tree of them alone, under the key writes use, every row the tail holds leaving with it. For a table no key held
    /// here opens any more (its tree sealed over by another branch of the group): what it held is not read, it is
    /// replaced. The caller decides what the rows are.
    pub fn replace(&mut self, rows: Vec<(Vec<u8>, Vec<u8>)>) -> Result<Step<Flush>, String> {
        self.flush_given(Some(rows))
    }

    fn flush_given(&mut self, given: Option<Vec<(Vec<u8>, Vec<u8>)>>) -> Result<Step<Flush>, String> {
        // A public tail: its tree in the clear, no key.
        let seal = if self.public {
            None
        } else {
            let by = self.writes.ok_or("this table's key is not held here")?;
            Some((by, self.key_for(by).ok_or("this table's key is not held here")?))
        };
        // Under another key than the tree's (an epoch moved, a fork healed): the tree built again, whole, under this one.
        let reseal = self.rekey() || given.is_some();
        if self.pending_rows() == 0 && !reseal {
            return Err("nothing to flush".into());
        }
        let body = self.writer.body();
        let through = self.writer.seq();
        let mut plain = body.clone();
        plain.entries.clear();
        let mut staging = if reseal {
            let all = match given {
                Some(rows) => rows.into_iter().collect(),
                None => match self.collect()? {
                    Step::Ready(r) => r.rows,
                    Step::Need(x) => return Ok(Step::Need(x)),
                    Step::Keys(k) => return Ok(Step::Keys(k)),
                },
            };
            plain.root = None;
            for (k, v) in all {
                plain.entries.insert(k, tail::Entry { seq: through, value: Some(v) });
            }
            MemBlocks::default()
        } else {
            let (rows, keys) = self.tail_rows(&body);
            if !keys.is_empty() {
                return Ok(Step::Keys(keys));
            }
            for (k, seq, v) in rows {
                plain.entries.insert(k, tail::Entry { seq, value: v });
            }
            self.blocks.clone()
        };
        let (applied, op) = match tail::flush_into(&mut staging, &plain, through) {
            Ok(x) => x,
            Err(ApplyError::Read(ReadError::Need(ids))) => return self.need(ids),
            Err(e) => return Err(format!("the tree would not take the rows: {e:?}")),
        };
        for (cid, bytes) in &applied.parity {
            staging.insert(*cid, bytes);
        }
        // The root's group of one: parity no parent lists, so its ids go in the tail beside the root.
        let root_bytes = staging.0.get(&applied.root).ok_or("the new root is not among the blocks")?.clone();
        let root_parity = engine::repair::root_parity(&root_bytes).ok_or("the root's parity would not code")?;
        let mut ids = Vec::new();
        for (cid, bytes) in &root_parity {
            staging.insert(*cid, bytes);
            ids.extend_from_slice(cid);
        }
        let mut blocks = Vec::new();
        for (cid, body) in staging.0.iter().filter(|(c, _)| reseal || !self.blocks.0.contains_key(*c)) {
            let state = contract_keys::block::block_state(cid, body).ok_or_else(|| format!("block {} is of no known kind", hex(cid)))?;
            blocks.push((*cid, match seal {
                Some((by, tk)) => seal_block(&tk, by, cid, &state),
                None => state,
            }));
        }
        let mut ops = vec![op, Op::Set { key: ROOT_PARITY.to_vec(), value: ids }];
        if seal.is_some() {
            let (by, tk) = seal.expect("sealed");
            ops.push(Op::Set { key: SEALED_TREE.to_vec(), value: [by.header(), key_id(&tk).to_vec()].concat() });
        }
        let (seq, hash) = self.prepare(ops).ok_or("the tail would refuse the flush")?;
        self.staged = Some(staging);
        Ok(Step::Ready(Flush { sealed: seal.is_some(), address_key: seal.map(|(_, tk)| tk), seq, hash, blocks }))
    }

    /// SKIP AHEAD: the identity signed this tail through `last`, and the network — asked, and answering — holds less
    /// (those steps never landed, or were lost). The pending step moves to `last + 1`, to go out as a WHOLE state: a
    /// delta must be the exact next step, but a whole state at a higher step replaces a lower one. The step to sign;
    /// `None` when nothing is pending or it is past `last` already.
    pub fn skip_to(&mut self, last: u64) -> Option<(u64, [u8; 32])> {
        let seq = last.checked_add(1)?;
        let u = self.pending.take()?;
        if seq <= u.seq {
            self.pending = Some(u);
            return None;
        }
        let body = self.writer.body().apply(&u.ops, seq)?;
        let out = (seq, body.hash());
        self.pending = Some(Unsigned { seq, ops: u.ops, body, message: Vec::new() });
        Some(out)
    }

    /// The signature for the prepared step. Returns what to send: `Put(state)` if the network has no tail yet, else
    /// `Update(delta)`.
    /// This tail's VERSIONED COPY at its head (`versioned_address`, FOUNDATION "VERSIONED COPIES"): `(V's params, the
    /// whole state)` — what every write of it also puts (page `core`, node `write::signed_with`: one rule). None before
    /// a first step, or a state outside the copy's bounds.
    pub fn versioned(&self) -> Option<([u8; 32], Vec<u8>)> {
        let seq = self.seq();
        let state = self.state();
        (seq > 0 && versioned_fits(&state)).then(|| (versioned_address(&self.id_bytes(), &tail_version(seq)), state))
    }

    pub fn commit(&mut self, sig: [u8; 64]) -> Option<Send> {
        let u = self.pending.take()?;
        let signed = Signed { terminal: false, seq: u.seq, value_hash: u.body.hash(), bitmap: 0, sigs: vec![sig] };
        // A step past the next (`skip_to`): the whole state, checked as any reader checks it.
        if u.seq > self.writer.seq() + 1 {
            let p = craftec_register_contract::wire::Params::parse(&self.params)?;
            let state = tail::Tail { signed, body: u.body }.encode(&p.authority);
            let w = Writer::resume(&self.params, &state).filter(|w| w.seq() == u.seq)?;
            self.writer = w;
            if let Some(b) = self.staged.take() {
                self.blocks = b;
            }
            self.on_network = true;
            return Some(Send::Put(state));
        }
        let delta = self.writer.commit(u, signed)?;
        if let Some(b) = self.staged.take() {
            self.blocks = b;
        }
        Some(if self.on_network {
            Send::Update(delta)
        } else {
            self.on_network = true;
            Send::Put(self.writer.state())
        })
    }

    /// One stored row opened: `Some((row key, value))` (a delete's value `None`), `None` if its key is not held. A
    /// public table's row is as it is.
    fn open_row(&self, k: &[u8], v: Option<&[u8]>) -> Option<(Vec<u8>, Option<Vec<u8>>)> {
        self.open_row_by(k, v).map(|(pk, pv, _)| (pk, pv))
    }

    /// As `open_row`, and whether an ALTERNATE key opened it (the row is then stale: sealed over by `migrate`).
    fn open_row_by(&self, k: &[u8], v: Option<&[u8]>) -> Option<(Vec<u8>, Option<Vec<u8>>, bool)> {
        if self.public {
            return Some((k.to_vec(), v.map(<[u8]>::to_vec), false));
        }
        let (by, _) = KeyRef::of(k)?;
        for (i, tk) in self.keys_for(by).iter().enumerate() {
            let Some(pk) = open_key(tk, k) else { continue };
            let pv = match v {
                Some(v) => match open_value(tk, k, v) {
                    Some(x) => Some(x),
                    None => continue,
                },
                None => None,
            };
            return Some((pk, pv, i > 0));
        }
        None
    }

    /// The tail's rows in the clear, in the order they were written (at one step, deletions first: a row sealed over
    /// in one step is written after its old copy is deleted), as `(row, seq, value)`; and the epochs whose keys are
    /// needed first to open the rest.
    fn tail_rows(&self, body: &tail::Body) -> (Vec<(Vec<u8>, u64, Option<Vec<u8>>)>, Vec<u64>) {
        let mut list: Vec<_> = body.entries.iter().filter(|(k, _)| k.first() != Some(&0)).collect();
        list.sort_by_key(|(_, e)| (e.seq, e.value.is_some()));
        let (mut rows, mut keys) = (Vec::new(), BTreeSet::new());
        for (k, e) in list {
            match self.open_row(k, e.value.as_deref()) {
                Some((pk, pv)) => rows.push((pk, e.seq, pv)),
                None => {
                    if let Some((KeyRef::Epoch(x), _)) = KeyRef::of(k) {
                        if !self.no_key.contains(&x) && !self.epochs.contains_key(&x) {
                            keys.insert(x);
                        }
                    }
                }
            }
        }
        (rows, keys.into_iter().collect())
    }

    /// Every row in the clear: the TREE's (at the tail's root) with the TAIL's over them (a pending delete hides a
    /// tree row). `Need` names the tree blocks to fetch first, `Keys` the epochs whose keys to get first.
    fn collect(&mut self) -> Result<Step<Rows>, String> {
        // The key the tree is sealed with, first: without it no block of it can even be named.
        if self.sealed_tree() && self.writer.body().root.is_some() && self.address_key().is_none() && !self.tree_from_before() {
            return match self.tree_key_ref() {
                Some((KeyRef::Epoch(e), _)) if !self.epochs.contains_key(&e) && !self.no_key.contains(&e) => Ok(Step::Keys(vec![e])),
                _ => Err(self.sealed_why()),
            };
        }
        let body = self.writer.body();
        let (tail_rows, keys) = self.tail_rows(&body);
        if !keys.is_empty() {
            return Ok(Step::Keys(keys));
        }
        let mut all: BTreeMap<Vec<u8>, Vec<u8>> = BTreeMap::new();
        let mut unreadable = 0usize;
        let root = if self.tree_from_before() { None } else { body.root };
        if let Some(root) = &root {
            let mut tree = BTreeMap::new();
            let mut r = Range { max_entries: 4096, max_bytes: 4 << 20, ..Range::default() };
            loop {
                let page = match range(&self.blocks, root, &r) {
                    Ok(p) => p,
                    Err(RangeError::Read(ReadError::Need(ids))) => return self.need(ids),
                    Err(e) => return Err(format!("the tree does not read: {e:?}")),
                };
                if page.end == PageEnd::Blocked {
                    return self.need(page.need.clone());
                }
                for (k, v) in &page.entries {
                    match read_value(&self.blocks, *v) {
                        Ok(b) => {
                            tree.insert(k.clone(), b.to_vec());
                        }
                        Err(ReadError::Need(ids)) => return self.need(ids),
                        Err(e) => return Err(format!("a value does not read: {e:?}")),
                    }
                }
                match (&page.end, &page.next) {
                    (PageEnd::Limit, Some(n)) => r.after = Some(n.clone()),
                    _ => break,
                }
            }
            // Sealed whole (or public): its rows are in the clear.
            all = tree;
        }
        // The tail over the tree, in the order it was written; and each row's copies under keys older than writes'.
        let mut under: BTreeMap<Vec<u8>, Vec<Vec<u8>>> = BTreeMap::new();
        for (pk, _, pv) in tail_rows {
            match pv {
                Some(v) => all.insert(pk, v),
                None => all.remove(&pk),
            };
        }
        for (k, e) in body.entries.iter().filter(|(k, _)| k.first() != Some(&0)) {
            if e.value.is_none() {
                continue;
            }
            let older = self.writes.is_some_and(|w| KeyRef::of(k).map(|(by, _)| by) < Some(w));
            match self.open_row_by(k, None) {
                Some((pk, _, alt)) if older || alt => under.entry(pk).or_default().push(k.clone()),
                Some(_) => {}
                None => unreadable += 1,
            }
        }
        let stale = under.into_iter().filter_map(|(pk, old)| all.get(&pk).map(|v| (pk, (old, v.clone())))).collect();
        Ok(Step::Ready(Rows { rows: all, stale, unreadable }))
    }

    /// A PAGE of rows in the clear (phase 3, Reads): those with keys from `lo` (inclusive) to `hi` (exclusive), at most
    /// `limit` from the tree, newest-key first when `reverse`, continuing past `after` — the TREE's walked only along
    /// the page's path (its other blocks never fetched), the TAIL's over them in the span the page covers (a pending
    /// delete hides a tree row). With it, the key to continue from (`None`: the range is done). `Need`/`Keys` as for
    /// `rows`.
    pub fn page(&mut self, lo: Option<Vec<u8>>, hi: Option<Vec<u8>>, reverse: bool, after: Option<Vec<u8>>, limit: usize) -> Result<Step<Page>, String> {
        use std::ops::Bound;
        let inside = |k: &[u8], lo: &Option<Vec<u8>>, hi: &Option<Vec<u8>>| lo.as_deref().is_none_or(|l| k >= l) && hi.as_deref().is_none_or(|h| k < h);
        let body = self.writer.body();
        let (tail_rows, keys) = self.tail_rows(&body);
        if !keys.is_empty() {
            return Ok(Step::Keys(keys));
        }
        let mut rows: BTreeMap<Vec<u8>, Vec<u8>> = BTreeMap::new();
        let mut next = None;
        let root = if self.tree_from_before() { None } else { body.root };
        if let Some(root) = root {
            if self.sealed_tree() && self.address_key().is_none() {
                return match self.tree_key_ref() {
                    Some((KeyRef::Epoch(e), _)) if !self.epochs.contains_key(&e) && !self.no_key.contains(&e) => Ok(Step::Keys(vec![e])),
                    _ => Err(self.sealed_why()),
                };
            }
            let r = Range {
                lo: lo.clone().map_or(Bound::Unbounded, Bound::Included),
                hi: hi.clone().map_or(Bound::Unbounded, Bound::Excluded),
                reverse,
                after: after.clone(),
                max_entries: limit.max(1),
                max_bytes: 4 << 20,
                ..Range::default()
            };
            let page = match range(&self.blocks, &root, &r) {
                Ok(p) => p,
                Err(RangeError::Read(ReadError::Need(ids))) => return self.need(ids),
                Err(e) => return Err(format!("the tree does not read: {e:?}")),
            };
            if page.end == PageEnd::Blocked {
                return self.need(page.need.clone());
            }
            for (k, v) in &page.entries {
                match read_value(&self.blocks, *v) {
                    Ok(b) => {
                        rows.insert(k.clone(), b.to_vec());
                    }
                    Err(ReadError::Need(ids)) => return self.need(ids),
                    Err(e) => return Err(format!("a value does not read: {e:?}")),
                }
            }
            if page.end == PageEnd::Limit {
                next = page.next.clone();
            }
        }
        // The TAIL over the tree, in the SPAN this page covers: from where it started to where the tree page stopped
        // (the whole rest of the range when it did not stop).
        let started = |k: &[u8]| after.as_deref().is_none_or(|a| if reverse { k < a } else { k > a });
        let within = |k: &[u8]| match &next {
            None => true,
            Some(n) => if reverse { k >= n.as_slice() } else { k <= n.as_slice() },
        };
        for (pk, _, pv) in tail_rows {
            if !inside(&pk, &lo, &hi) || !started(&pk) || !within(&pk) {
                continue;
            }
            match pv {
                Some(v) => rows.insert(pk, v),
                None => rows.remove(&pk),
            };
        }
        let mut out: Vec<_> = rows.into_iter().collect();
        if reverse {
            out.reverse();
        }
        Ok(Step::Ready(Page { rows: out, next }))
    }

    /// Every row in the clear, as stored (a feed's: versions), for the merge. `Need`/`Keys` as for `rows`.
    pub fn opened(&mut self) -> Result<Step<BTreeMap<Vec<u8>, Vec<u8>>>, String> {
        Ok(match self.collect()? {
            Step::Ready(r) => {
                self.stale = r.stale;
                self.unreadable = r.unreadable;
                Step::Ready(r.rows)
            }
            Step::Need(x) => Step::Need(x),
            Step::Keys(k) => Step::Keys(k),
        })
    }

    /// Tail rows the last `opened` could not open here (sealed under a key not held).
    pub fn unreadable(&self) -> usize {
        self.unreadable
    }

    /// The rows, for the page. `Need` names the tree blocks to fetch first, `Keys` the epochs whose keys to get
    /// first.
    pub fn rows(&mut self) -> Result<Step<Value>, String> {
        let r = match self.collect()? {
            Step::Ready(r) => r,
            Step::Need(x) => return Ok(Step::Need(x)),
            Step::Keys(k) => return Ok(Step::Keys(k)),
        };
        self.stale = r.stale;
        let body = self.writer.body();
        let rows: Vec<Value> =
            r.rows.iter().map(|(k, v)| json!({ "key": String::from_utf8_lossy(k), "value": String::from_utf8_lossy(v) })).collect();
        let writes = match self.writes {
            Some(KeyRef::Epoch(e)) => json!(format!("epoch {e}")),
            Some(KeyRef::Table) => json!("table"),
            None => Value::Null,
        };
        Ok(Step::Ready(json!({
            "id": self.id(), "seq": self.writer.seq(), "rows": rows, "root": body.root.map(|r| hex(&r)),
            "pending": self.pending_rows(), "legacy": self.stale.len(), "unreadable": r.unreadable,
            "sealedTree": self.sealed_tree(), "rekey": self.rekey(), "writes": writes,
        })))
    }
}


pub enum Send {
    Put(Vec<u8>),
    Update(Vec<u8>),
}

/// VERSIONED COPIES (FOUNDATION §2 "VERSIONED COPIES", G2c 3c/3d.6). freenet 0.2.146 answers every GET of a contract a
/// node HOLDS from that copy (`client_events.rs:180-187`, `1142-1171`; no GET option forces a network read), and a push
/// it missed heals only by the summary heartbeat (≥ 300 s, 64 contracts a round — `node.rs:1872`, `3383`); a GET of a
/// contract the node has NEVER held goes to the network. So every write of a followed tail ALSO puts its new whole state
/// as an IMMUTABLE contract `V(X, version)` — the Sealed contract's code (first valid state stays; reused, no new code):
/// params `versioned_address(X, version)`, state X's state at that version. Self-verifying: a reader takes it only as an
/// UPDATE of X, which X's own contract validates (signature, chain) — a forged V is refused there and is only a miss. A
/// reader holding X below a version some record names reads V (never held: the network answers) and UPDATEs its own
/// node's X with it (merged by X's contract, its subscribers told — `executor_impl.rs:2376-2414`).
///   Version per type: a TAIL — its `seq` (8 bytes, little-endian); a BAG — the item's hash (`bag_contract::hash`).
///   Retention: a reader needs only the version named, and any later one serves it too — old V are never read again;
///   unsubscribed, a node evicts them first (by count, least recently used).
pub const VERSIONED_DOMAIN: &str = "craftworks 2026-12-06 versioned copy";
/// The Sealed contract's bounds (`contracts-src/sealed`: `STATE_MIN`, `STATE_MAX`): a state outside them has no copy.
pub const VERSIONED_MIN: usize = 1 + 1 + 24 + 16;
pub const VERSIONED_MAX: usize = 256 * 1024 + 1024;
/// V's PARAMS (its Sealed address) for contract `x` at `version`.
pub fn versioned_address(x: &[u8; 32], version: &[u8]) -> [u8; 32] {
    let mut h = blake3::Hasher::new_derive_key(VERSIONED_DOMAIN);
    h.update(x);
    h.update(version);
    *h.finalize().as_bytes()
}
/// The seq of a VERIFIED tail state under `params` (none: not one — a forged copy, another contract's state).
pub fn tail_state_seq(params: &[u8], state: &[u8]) -> Option<u64> {
    Writer::resume(params, state).map(|w| w.seq())
}
/// DID THE STEP `mine` LAND (`seq ‖ value hash` — the identity's fork guard record of the last step it signed), by the
/// tail state `state` the network answered under `params`: `tail::landed`, the page's rule (`Writer::landed`).
/// `Some(false)`: it did not — built again on what the network has.
pub fn tail_landed(params: &[u8], mine: &[u8], state: Option<&[u8]>) -> Option<bool> {
    let summary = match state {
        Some(st) => Writer::resume(params, st)?.summary(),
        None => Vec::new(),
    };
    // (NOT THERE, or an empty tail: below any step signed.)
    if summary.is_empty() {
        return mine.get(..8).map(|_| false);
    }
    tail::landed(mine, &summary)
}
/// A tail's version: its seq.
pub fn tail_version(seq: u64) -> [u8; 8] {
    seq.to_le_bytes()
}
/// Whether a state can be held as a versioned copy (the Sealed contract's bounds).
pub fn versioned_fits(state: &[u8]) -> bool {
    (VERSIONED_MIN..=VERSIONED_MAX).contains(&state.len())
}
/// THE READ RULE — ONE, page and node: a reader holding X at `held` (none: not held, or held empty) with EVIDENCE of
/// `named` (a record it holds naming that version) reads `V(X, named)` — `Some(its address)` — and nothing otherwise
/// (zero cost when nothing is behind).
pub fn behind(x: &[u8; 32], held: Option<u64>, named: u64) -> Option<[u8; 32]> {
    (named > held.unwrap_or(0)).then(|| versioned_address(x, &tail_version(named)))
}
/// A SET's or a BAG's version: the ELEMENT's identity, as a reader names it from a record it holds (FOUNDATION §2
/// "VERSIONED COPIES" — sets and bags, G2c 3c/3d.7): a devices contract — the device's NODE key in its credential (what
/// every reader counts devices by, and what a writers bag and a tree's credential name); a writers bag — the writer's
/// node key its item names; any other bag (an inbox) — the item's hash (`bag_contract::hash`). V's state: a ONE-ELEMENT
/// state of X (valid under X's own merge, a union): read, it is an UPDATE of X that adds that element.
pub fn element_version(element: &[u8; 32]) -> [u8; 32] {
    *element
}
/// THE READ RULE for a set or a bag (one rule with `behind`): a reader whose copy of X LACKS the element a record it
/// holds names (`held_has` false) reads `V(X, element)`; holding it, nothing.
pub fn behind_element(x: &[u8; 32], held_has: bool, element: &[u8; 32]) -> Option<[u8; 32]> {
    (!held_has).then(|| versioned_address(x, &element_version(element)))
}
/// How many times a reader asks one V before it says so and stops (`VERSIONED_TRIES`): a V not there is a write whose
/// copy never landed (or a forged one taken first) — the reader then waits on freenet's own heal, named.
pub const VERSIONED_TRIES: u32 = 4;
/// A STANDING WAIT's RE-ASK — ONE RULE, page and node (G2c 3c/3d.7, live k90 r5 #2 on 8476bff): a wait that stands on a
/// step NOBODY HAS MADE YET (a table open here a writer's catalog does not list; a round ending not placed) asks that
/// step's copy again `standing_again_ms(misses)` after its `misses`-th "not there" — 2, 4, 8, 16, then every 30 s —
/// for as long as the wait stands, never let go (the writer may list it a minute later: k90 r5 #2, A's catalog step
/// listing its public acts made after B's one ask — B let it go for 8 minutes and was never placed by its own page).
/// It stops the moment the step is held or the wait ends: nothing stands, nothing asked.
pub const STANDING_AGAIN_MS: [u64; 5] = [2_000, 4_000, 8_000, 16_000, 30_000];
pub fn standing_again_ms(misses: u32) -> u64 {
    STANDING_AGAIN_MS[(misses as usize).min(STANDING_AGAIN_MS.len() - 1)]
}
/// …in a node's wake-ups (`wake_ms` each, its only clock): at least one.
pub fn standing_again_wakeups(misses: u32, wake_ms: u64) -> u64 {
    standing_again_ms(misses).div_ceil(wake_ms.max(1)).max(1)
}

/// ONE SENDER, ONE UPDATE OF A CONTRACT PER `UPDATE_GAP_MS` (FOUNDATION "A WRITE IS SPACED", G2c 3c/3d.5): freenet 0.2.146
/// drops a routed UPDATE that reaches a peer within 100 ms of the same sender's previous UPDATE of the same contract
/// (`node.rs:1763-1772`, `update_rate_limit.rs:429-437`, class `request`) and never repairs it (`node.rs:1876-1881`) —
/// live k92 (12-02, new-r1): B's card seq 2 and 3 sent 87 ms apart, seq 3 dropped at fx, fx never took B's card again.
/// So a write of a contract sent less than the gap after this sender's last one is HELD to the gap's end and then sent
/// as the LATEST WHOLE STATE (`spaced`): whatever else was committed meanwhile rides in it, and a peer that missed an
/// earlier step still takes it (a whole state absorbs by rank; a delta only as the exact next seq). A write already
/// spaced is sent as it is — the rule adds nothing then. The ONE rule of both writers of a tail: the page (`core`'s
/// `tail_commit`) and the node (`delegate::write`, `door::issue`).
pub const UPDATE_GAP_MS: u64 = 100;
/// When this sender may send an UPDATE of a contract it last sent at `last_ms` (none: never): `None` — now; `Some(ms)`
/// — held that long (then sent as the latest whole state).
pub fn update_wait(last_ms: Option<u64>, now_ms: u64) -> Option<u64> {
    let last = last_ms?;
    let since = now_ms.saturating_sub(last);
    (since < UPDATE_GAP_MS).then(|| UPDATE_GAP_MS - since)
}


#[cfg(test)]
mod tests {

    /// K8.7 A CARD's CATALOG ROWS are the tables it lists; its own rows (a handle, an inbox key, its member, its devices)
    /// are none. CONTROL: `catalog_place` reads every one of them as listed.
    #[test]
    fn a_cards_own_rows_are_not_catalog_rows() {
        assert_eq!(catalog_row(&catalog_value(Place::Listed, Some(1))), Some(Place::Listed));
        assert_eq!(catalog_row(&catalog_value(Place::Blinded, Some(1))), Some(Place::Blinded));
        for own in [&b"alice"[..], b"\"9f3c\"", b"[\"ab\"]", br#"{"cred":"00","leaf":"11"}"#, b"1", b"{}"] {
            assert_eq!(catalog_row(own), None, "{}", String::from_utf8_lossy(own));
            assert_eq!(catalog_place(own), Place::Listed, "control: catalog_place reads it as listed");
        }
    }
    /// One catalog place rule, page and node: written and read back; a row that is no place is listed by its name.
    /// VERSIONED COPIES: one address per (contract, version), never another's; the read rule asks only when a record names
    /// a version past what is held.
    #[test]
    fn a_versioned_copy_is_named_by_its_contract_and_version_and_read_only_when_behind() {
        let (x, y) = ([1u8; 32], [2u8; 32]);
        assert_ne!(super::versioned_address(&x, &super::tail_version(3)), super::versioned_address(&x, &super::tail_version(4)));
        assert_ne!(super::versioned_address(&x, &super::tail_version(3)), super::versioned_address(&y, &super::tail_version(3)));
        assert_eq!(super::behind(&x, Some(3), 3), None, "held at the version named: nothing read");
        assert_eq!(super::behind(&x, Some(5), 3), None, "held past it: nothing read");
        assert_eq!(super::behind(&x, Some(2), 3), Some(super::versioned_address(&x, &super::tail_version(3))));
        assert_eq!(super::behind(&x, None, 1), Some(super::versioned_address(&x, &super::tail_version(1))), "not held: read");
        assert_eq!(super::behind(&x, None, 0), None);
        assert!(!super::versioned_fits(&[0; 10]) && super::versioned_fits(&[0; 100]));
        // (A set's: by its element — read only while the copy lacks it.)
        let e = [5u8; 32];
        assert_eq!(super::behind_element(&x, false, &e), Some(super::versioned_address(&x, &e)));
        assert_eq!(super::behind_element(&x, true, &e), None, "control: held — nothing read");
        assert_ne!(super::versioned_address(&x, &e), super::versioned_address(&x, &super::tail_version(5)));
    }
    /// A STANDING WAIT's re-ask: 2, 4, 8, 16, then every 30 s — bounded, never let go; a node's in wake-ups, at least one.
    #[test]
    fn a_standing_wait_reasks_on_a_short_bounded_backoff() {
        let s: Vec<u64> = (0..8).map(super::standing_again_ms).collect();
        assert_eq!(s, vec![2_000, 4_000, 8_000, 16_000, 30_000, 30_000, 30_000, 30_000]);
        assert_eq!(super::standing_again_wakeups(0, 60_000), 1);
        assert_eq!(super::standing_again_wakeups(9, 60_000), 1);
        assert_eq!(super::standing_again_wakeups(4, 10_000), 3);
    }
    #[test]
    fn catalog_places_round_trip() {
        for p in [super::Place::Listed, super::Place::Blinded, super::Place::None] {
            assert_eq!(super::catalog_place(&super::catalog_value(p, Some(5))), p);
            assert_eq!(super::catalog_place(&super::catalog_value(p, None)), p);
        }
        assert_eq!(super::catalog_place(b"not json"), super::Place::Listed);
        assert_eq!(super::catalog_value(super::Place::Blinded, None), br#"{"b":1}"#.to_vec(), "the node's row, as before");
        assert!(super::flush_due(super::FLUSH_AT - 1, 1) && !super::flush_due(super::FLUSH_AT - 2, 1) && super::flush_due(super::FLUSH_AT, 0));
    }
    use super::*;
    use craftec_register_contract::wire::Params;
    use craftec_register_contract::wire::Signed as S;
    use ed25519_dalek::{Signer, SigningKey};

    const CODE: &[u8] = b"\0asm\x01\0\0\0";

    fn sign(key: &SigningKey, o: &Open, seq: u64, hash: [u8; 32]) -> [u8; 64] {
        let p = Params::parse(&o.params).unwrap();
        key.sign(&p.signed_message(false, seq, &hash)).to_bytes()
    }

    /// SEALED BY A GROUP (FOUNDATION "WHO RECEIVES IS DECIDED BY THE ONE WHO SEALS"): its table key reads, and is never
    /// written with — no current epoch, nothing written; an epoch made current, written with it; the mark cleared, nothing
    /// again. CONTROL: a table not sealed by a group writes with its table key.
    #[test]
    fn a_group_sealed_table_is_never_written_with_its_table_key() {
        let member = SigningKey::from_bytes(&[5; 32]).verifying_key().to_bytes();
        let mut plain = Open::new(CODE, &member, "notes");
        plain.set_table_key([1; 32]);
        assert_eq!(plain.writes, Some(KeyRef::Table), "control: its table key written with");
        let mut o = Open::new(CODE, &member, "notes");
        o.group_sealed();
        o.set_table_key([1; 32]);
        assert_eq!(o.writes, None, "no current epoch: nothing written");
        assert!(o.prepare_row(b"a", b"1").is_none(), "…a write refused");
        o.epoch_key(1 << 24, Some([2; 32]), false);
        assert_eq!(o.writes, None, "an epoch held to read: still nothing written");
        o.epoch_key(1 << 25, Some([3; 32]), true);
        assert_eq!(o.writes, Some(KeyRef::Epoch(1 << 25)), "the current one: written with");
        assert!(o.prepare_row(b"a", b"1").is_some());
        o.no_writing_epoch();
        assert_eq!(o.writes, None, "the mark cleared: nothing written");
        // (Set after group_sealed too: the order does not matter.)
        let mut late = Open::new(CODE, &member, "notes");
        late.set_table_key([1; 32]);
        late.group_sealed();
        assert_eq!(late.writes, None, "sealed by a group after its table key: not written with it");
    }

    /// A REFUSED ROW SAYS WHICH LIMIT (11-26, k87-three: "the tail refuses that write (too large?)" was read as a
    /// generation lost under the table): a row over the one-row limit names its bytes and the limit; a table writing
    /// with an epoch whose key is not held names that; CONTROL: a row under the limit is taken.
    #[test]
    fn a_refused_row_says_which_limit_refused_it() {
        let key = SigningKey::from_bytes(&[5; 32]);
        let member = key.verifying_key().to_bytes();
        let mut o = Open::new(CODE, &member, "beekem");
        assert!(o.prepare_row(b"g2/account/ab", b"x").is_none());
        assert!(o.row_refusal(b"g2/account/ab", b"x").contains("writes with no key here"), "{}", o.row_refusal(b"g2/account/ab", b"x"));
        o.set_table_key([7; 32]);
        let big = vec![b'a'; tail::MAX_VALUE + 1];
        assert!(o.prepare_row(b"g2/account/ab", &big).is_none(), "over the one-row limit: refused");
        let why = o.row_refusal(b"g2/account/ab", &big);
        assert!(why.contains("g2/account/ab") && why.contains(&format!("({} given)", big.len())) && why.contains(&format!("{}-byte limit for one row", tail::MAX_VALUE)), "{why}");
        // CONTROL: under it, taken.
        let fits = vec![b'a'; tail::MAX_VALUE / 2];
        assert!(o.prepare_row(b"g2/account/ab", &fits).is_some(), "control: a row under the limit is taken");
    }

    #[test]
    fn first_write_puts_the_state_then_deltas_and_another_writer_resumes() {
        let key = SigningKey::from_bytes(&[5; 32]);
        let member = key.verifying_key().to_bytes();
        // (A public table: its rows as written, so the register's steps are what this checks.)
        let mut o = Open::new(CODE, &member, "notes");
        o.public = true;
        let (seq, h) = o.prepare(vec![Op::Set { key: b"a".to_vec(), value: b"1".to_vec() }]).unwrap();
        let Some(Send::Put(state)) = o.commit(sign(&key, &o, seq, h)) else { panic!("first write is a put") };
        let (seq, h) = o.prepare(vec![Op::Set { key: b"b".to_vec(), value: b"2".to_vec() }]).unwrap();
        assert!(matches!(o.commit(sign(&key, &o, seq, h)), Some(Send::Update(_))));
        let Ok(Step::Ready(v)) = o.rows() else { panic!("no tree yet: nothing to fetch") };
        assert_eq!(v["rows"].as_array().unwrap().len(), 2);
        // Another page of the same member reads the first state from the network.
        let mut other = Open::new(CODE, &member, "notes");
        other.public = true;
        assert!(other.absorb(&state));
        assert_eq!(other.writer.seq(), 1);
        // An older state never moves a writer back.
        assert!(!o.absorb(&state));
        assert_eq!(o.writer.seq(), 2);
    }

    fn write(key: &SigningKey, o: &mut Open, k: &str, v: &str) {
        let (seq, h) = o.prepare_row(k.as_bytes(), v.as_bytes()).unwrap();
        o.commit(sign(key, o, seq, h)).unwrap();
    }

    /// A tree block as the network holds it: sealed whole, under the key `o` writes with.
    fn net(o: &Open, id: &Cid) -> Vec<u8> {
        let by = o.writes.unwrap();
        let tk = o.key_for(by).unwrap();
        seal_block(&tk, by, id, &contract_keys::block::block_state(id, o.blocks.0.get(id).expect("the writer made it")).unwrap())
    }

    fn keys(v: &Value) -> Vec<String> {
        v["rows"].as_array().unwrap().iter().map(|r| format!("{}={}", r["key"].as_str().unwrap(), r["value"].as_str().unwrap())).collect()
    }

    #[test]
    fn a_flush_moves_the_rows_into_the_tree_and_a_reader_walks_tail_then_tree() {
        let key = SigningKey::from_bytes(&[5; 32]);
        let member = key.verifying_key().to_bytes();
        let mut o = Open::new(CODE, &member, "notes");
        o.set_table_key([7; 32]);
        for (k, v) in [("a", "1"), ("b", "2"), ("c", "3")] {
            write(&key, &mut o, k, v);
        }
        let Ok(Step::Ready(f)) = o.flush() else { panic!("a flush of held rows is ready") };
        assert!(!f.blocks.is_empty(), "the new tree's blocks go out first");
        o.commit(sign(&key, &o, f.seq, f.hash)).unwrap();
        assert_eq!(o.pending_rows(), 0, "the tail is empty after the flush");
        // After the flush: a new row in the tail, one tree row deleted from the tail.
        write(&key, &mut o, "d", "4");
        write(&key, &mut o, "b", "");
        let Ok(Step::Ready(v)) = o.rows() else { panic!("the writer holds its own blocks") };
        assert_eq!(keys(&v), ["a=1", "c=3", "d=4"]);
        // Another page: the state only. It walks tail -> tree root -> blocks it must fetch.
        let mut r = Open::new(CODE, &member, "notes");
        r.set_table_key([7; 32]);
        assert!(r.absorb(&o.writer.state()));
        let mut rounds = 0;
        let v = loop {
            match r.rows().unwrap() {
                Step::Ready(v) => break v,
                Step::Keys(k) => panic!("no epochs here: {k:?}"),
                Step::Need(ids) => {
                    rounds += 1;
                    assert!(rounds < 10, "the walk ends");
                    for id in ids {
                        assert!(r.absorb_block(&id, &net(&o, &id)));
                    }
                }
            }
        };
        assert!(rounds >= 1, "control: the reader had to fetch the tree");
        assert_eq!(keys(&v), ["a=1", "c=3", "d=4"]);
        // A block that is not the one asked for is refused.
        let id = *o.blocks.0.keys().next().unwrap();
        let other = [0u8; 32];
        assert!(!r.absorb_block(&other, &net(&o, &id)));
    }

    /// REPLACE (a repair): a table whose tree another BRANCH of the group sealed over (10-12: a second account group
    /// re-sealed the account's directory with its epoch 1) cannot be read by the original branch — control — and is
    /// replaced by it with exactly the rows it gives: then read under the original key, the other branch's rows gone.
    #[test]
    fn a_table_sealed_by_another_branch_is_replaced_whole_by_the_original() {
        let key = SigningKey::from_bytes(&[5; 32]);
        let member = key.verifying_key().to_bytes();
        let (original, fork) = ([1u8; 32], [2u8; 32]);
        // The FORK writes and flushes under its epoch 1.
        let mut f = Open::new(CODE, &member, "tables");
        f.epoch_key(1, Some(fork), true);
        write(&key, &mut f, "node:fork", "1");
        let Ok(Step::Ready(fl)) = f.flush() else {
            panic!("the fork flushes")
        };
        f.commit(sign(&key, &f, fl.seq, fl.hash)).unwrap();
        // The ORIGINAL: epoch 0 held, epoch 1 not (another branch's).
        let mut o = Open::new(CODE, &member, "tables");
        o.epoch_key(0, Some(original), true);
        o.epoch_key(1, None, false);
        assert!(o.absorb(&f.writer.state()));
        let err = match o.rows() {
            Err(e) => e,
            Ok(_) => panic!("control: the original branch cannot read the fork's tree"),
        };
        assert!(
            err.contains("epoch 1: no key here"),
            "the reason names the epoch: {err}"
        );
        // REPLACED with the original's rows: a new tree under epoch 0, every fork row leaving.
        let Ok(Step::Ready(r)) = o.replace(vec![(b"node:original".to_vec(), b"1".to_vec())]) else {
            panic!("a replace needs nothing read")
        };
        o.commit(sign(&key, &o, r.seq, r.hash)).unwrap();
        let Ok(Step::Ready(v)) = o.rows() else {
            panic!("the original reads its own new tree")
        };
        assert_eq!(keys(&v), ["node:original=1"]);
        // Another page of the original branch, from the network state: it walks the new tree.
        let mut n = Open::new(CODE, &member, "tables");
        n.epoch_key(0, Some(original), true);
        assert!(n.absorb(&o.writer.state()));
        let v = loop {
            match n.rows().unwrap() {
                Step::Ready(v) => break v,
                Step::Keys(k) => panic!("only epoch 0 is needed: {k:?}"),
                Step::Need(ids) => {
                    for id in ids {
                        assert!(n.absorb_block(&id, &net(&o, &id)));
                    }
                }
            }
        };
        assert_eq!(keys(&v), ["node:original=1"]);
    }

    /// KEEP (phase 4): a READER — holding only what it fetched, no parity — lists the table's asset (every group its
    /// tree reaches) and makes every block of it AS STORED: members from what it holds, parity coded again from them.
    /// Each is byte for byte what the writer put, so re-publishing and repair need nothing the reader does not have.
    #[test]
    fn a_reader_lists_the_asset_and_makes_every_block_as_stored() {
        let key = SigningKey::from_bytes(&[5; 32]);
        let member = key.verifying_key().to_bytes();
        let mut o = Open::new(CODE, &member, "chat");
        o.set_table_key([7; 32]);
        for i in 0..300 {
            write(&key, &mut o, &format!("t{i:05}"), &format!("{i}-{}", "x".repeat(900)));
            if i % 50 == 49 {
                flush(&key, &mut o);
            }
        }
        let mut r = Open::new(CODE, &member, "chat");
        r.set_table_key([7; 32]);
        assert!(r.absorb(&o.writer.state()));
        let groups = loop {
            match r.asset().unwrap() {
                Step::Ready(g) => break g,
                Step::Keys(k) => panic!("no epochs here: {k:?}"),
                Step::Need(ids) => {
                    for id in ids {
                        assert!(r.absorb_block(&id, &o.sent[&id]));
                    }
                }
            }
        };
        assert!(groups.len() > 2, "the root's group and the nodes' groups");
        assert_eq!(groups[0].k, 1, "the root is a group of one");
        let root = o.writer.body().root.unwrap();
        let (mut members, mut parity, mut made) = (0, 0, 0);
        // A leaf's values are members too: fetched as a read would.
        for g in &groups {
            for c in &g.slots[..g.k] {
                if !r.blocks.0.contains_key(c) {
                    assert!(r.absorb_block(c, &o.sent[c]), "a value block the writer put");
                }
            }
        }
        for g in &groups {
            for (i, c) in g.slots.iter().enumerate() {
                if i < g.k { members += 1 } else { parity += 1 }
                let (sealed, st) = r.stored(c, &groups).unwrap_or_else(|| panic!("block {} could not be made", hex(c)));
                assert!(sealed);
                if let Some(sent) = o.sent.get(c) {
                    assert_eq!(&st, sent, "block {} as the writer put it", hex(c));
                    made += 1;
                } else {
                    assert_eq!(*c, root, "only the latest root may be absent from what the helper recorded");
                }
            }
        }
        assert!(parity > 0 && members > parity, "members {members}, parity {parity}");
        assert!(made >= members + parity - 1);
        // Control: a parity block whose group is not all held cannot be made.
        let g = groups.iter().find(|g| g.k > 1 && g.slots.len() > g.k).unwrap();
        let mut short = Open::new(CODE, &member, "chat");
        short.set_table_key([7; 32]);
        assert!(short.stored(&g.slots[g.k], &groups).is_none());
    }

    /// READS: a reader asks the LATEST page and fetches only the blocks on its path — fewer than a whole read; pages
    /// continue back to the start and, together, are every row (the tail's pending rows and deletes included).
    #[test]
    fn a_page_reads_only_its_path_and_pages_chain_to_every_row() {
        let key = SigningKey::from_bytes(&[5; 32]);
        let member = key.verifying_key().to_bytes();
        let mut o = Open::new(CODE, &member, "chat");
        o.set_table_key([7; 32]);
        for i in 0..600 {
            write(&key, &mut o, &format!("t{i:05}"), &format!("{i}-{}", "x".repeat(900)));
            if i % 40 == 39 {
                flush(&key, &mut o);
            }
        }
        // After the flush: one new row (the newest), one tree row deleted, one tree row changed — in the tail.
        write(&key, &mut o, "t00600", "newest");
        write(&key, &mut o, "t00598", "");
        write(&key, &mut o, "t00597", "changed");
        let fetches = |o: &Open, mut f: Box<dyn FnMut(&mut Open) -> Result<Step<Page>, String>>| -> (Page, usize) {
            let mut r = Open::new(CODE, &member, "chat");
            r.set_table_key([7; 32]);
            assert!(r.absorb(&o.writer.state()));
            let mut n = 0;
            loop {
                match f(&mut r).unwrap() {
                    Step::Ready(p) => return (p, n),
                    Step::Keys(k) => panic!("no epochs: {k:?}"),
                    Step::Need(ids) => {
                        n += ids.len();
                        assert!(n < 10_000);
                        for id in ids {
                            assert!(r.absorb_block(&id, &net(o, &id)));
                        }
                    }
                }
            }
        };
        let (latest, few) = fetches(&o, Box::new(|r: &mut Open| r.page(Some(b"t".to_vec()), None, true, None, 20)));
        let names = |p: &Page| p.rows.iter().map(|(k, _)| String::from_utf8_lossy(k).into_owned()).collect::<Vec<_>>();
        assert_eq!(names(&latest)[..4], ["t00600", "t00599", "t00597", "t00596"], "newest first; the tail's new row in, its delete out");
        assert_eq!(latest.rows[2].1, b"changed", "the tail's change over the tree's");
        // CONTROL: a whole read of the same table fetches more blocks.
        let (_, all) = fetches(
            &o,
            Box::new(|r: &mut Open| {
                Ok(match r.rows()? {
                    Step::Ready(_) => Step::Ready(Page { rows: vec![], next: None }),
                    Step::Need(x) => Step::Need(x),
                    Step::Keys(k) => Step::Keys(k),
                })
            }),
        );
        assert!(few < all, "the latest page fetched {few} blocks, a whole read {all}");
        println!("READS: the latest 20 of 600 rows fetched {few} blocks; a whole read {all}");
        // Pages chain back to the start: every row, once, newest first.
        let mut r = Open::new(CODE, &member, "chat");
        r.set_table_key([7; 32]);
        assert!(r.absorb(&o.writer.state()));
        let (mut seen, mut after) = (Vec::new(), None);
        loop {
            let p = loop {
                match r.page(Some(b"t".to_vec()), None, true, after.clone(), 50).unwrap() {
                    Step::Ready(p) => break p,
                    Step::Need(ids) => ids.iter().for_each(|id| assert!(r.absorb_block(id, &net(&o, id)))),
                    Step::Keys(k) => panic!("no epochs: {k:?}"),
                }
            };
            seen.extend(names(&p));
            match p.next {
                Some(n) => after = Some(n),
                None => break,
            }
        }
        assert_eq!(seen.len(), 600, "600 made, one added, one deleted");
        assert_eq!(seen.first().unwrap(), "t00600");
        assert_eq!(seen.last().unwrap(), "t00000");
        let mut sorted = seen.clone();
        sorted.sort_by(|a, b| b.cmp(a));
        sorted.dedup();
        assert_eq!(sorted, seen, "in order, each once");
    }

    /// ERASURE: once a table's tree is past one leaf, its root lists parity for its children, and every one of
    /// those parity blocks is among what the flush PUT (none is owed and left unsent). A single-leaf tree has no
    /// children, so no parity: the control.
    #[test]
    fn a_tree_past_one_leaf_puts_parity_for_its_blocks() {
        let key = SigningKey::from_bytes(&[5; 32]);
        let mut o = Open::new(CODE, &key.verifying_key().to_bytes(), "notes");
        o.set_table_key([7; 32]);
        let mut put: std::collections::BTreeSet<Cid> = Default::default();
        let mut flush = |o: &mut Open, round: usize, n: usize, size: usize| {
            for i in 0..n {
                write(&key, o, &format!("{round:02}-{i:03}"), &"x".repeat(size));
            }
            let Ok(Step::Ready(f)) = o.flush() else { panic!("ready") };
            put.extend(f.blocks.iter().map(|(c, _)| *c));
            o.commit(sign(&key, o, f.seq, f.hash)).unwrap();
        };
        // Small: one leaf, a root with no children, so nothing to code.
        flush(&mut o, 0, 3, 10);
        let root = o.writer.body().root.unwrap();
        let node = freenet_prolly::store::load(&o.blocks, &root).unwrap();
        assert_eq!((node.level(), node.parity_count()), (0, 0), "control: a one-leaf tree has no parity");
        // Past one leaf.
        for round in 1..6 {
            flush(&mut o, round, FLUSH_AT, 200);
        }
        let root = o.writer.body().root.unwrap();
        let node = freenet_prolly::store::load(&o.blocks, &root).unwrap();
        assert!(node.level() >= 1, "the tree grew a branch");
        assert!(node.parity_count() >= freenet_prolly::parity::PARITY, "the root's children are coded");
        for p in node.parity() {
            assert!(put.contains(&p), "parity block {} was put by a flush", hex(&p));
        }
    }

    /// A reader of `o`'s state that is DENIED `lost` (the network no longer has it) and must repair it from its
    /// group. Returns the rows it ends with.
    fn read_without(o: &Open, member: &[u8; 32], lost: Cid) -> (Vec<String>, bool) {
        let mut r = Open::new(CODE, member, "notes");
        r.set_table_key([7; 32]);
        assert!(r.absorb(&o.writer.state()));
        let mut repaired = false;
        for _ in 0..20 {
            match r.rows().unwrap() {
                Step::Ready(v) => return (keys(&v), repaired),
                Step::Keys(k) => panic!("no epochs here: {k:?}"),
                Step::Need(ids) => {
                    for id in ids {
                        if id == lost {
                            let g = r.repair_group(&id).expect("a group names the lost block");
                            for (i, c) in g.slots.iter().enumerate() {
                                if *c != lost && i < g.slots.len() {
                                    if o.blocks.0.contains_key(c) {
                                        r.absorb_block(c, &net(o, c));
                                    }
                                }
                            }
                            r.rebuild(&g).expect("rebuilt and verified");
                            repaired = true;
                        } else {
                            r.absorb_block(&id, &net(o, &id));
                        }
                    }
                }
            }
        }
        panic!("the read did not finish");
    }

    #[test]
    fn a_one_leaf_tree_is_repairable_its_root_through_the_parity_the_tail_names() {
        let key = SigningKey::from_bytes(&[5; 32]);
        let member = key.verifying_key().to_bytes();
        let mut o = Open::new(CODE, &member, "notes");
        o.set_table_key([7; 32]);
        for (k, v) in [("a", "1"), ("b", "2")] {
            write(&key, &mut o, k, v);
        }
        let Ok(Step::Ready(f)) = o.flush() else { panic!("ready") };
        o.commit(sign(&key, &o, f.seq, f.hash)).unwrap();
        let root = o.writer.body().root.unwrap();
        let ids = o.root_parity_ids();
        assert_eq!(ids.len(), freenet_prolly::parity::PARITY, "the tail names the root's parity");
        let put: std::collections::BTreeSet<Cid> = f.blocks.iter().map(|(c, _)| *c).collect();
        assert!(ids.iter().all(|i| put.contains(i)), "and the flush put every one");
        assert_eq!(o.pending_rows(), 0, "the root-parity row is not a pending row");
        // The control: with the root there, no repair.
        let (rows, repaired) = read_without(&o, &member, [9; 32]);
        assert_eq!((rows.clone(), repaired), (vec!["a=1".to_string(), "b=2".to_string()], false));
        // The root lost: rebuilt from its parity, verified, and the rows are whole.
        let (rows2, repaired) = read_without(&o, &member, root);
        assert!(repaired, "the root was rebuilt");
        assert_eq!(rows2, rows);
        // A second flush clears the old row and names the new root's; the old parity never reaches the tree.
        write(&key, &mut o, "c", "3");
        let Ok(Step::Ready(f)) = o.flush() else { panic!("ready") };
        o.commit(sign(&key, &o, f.seq, f.hash)).unwrap();
        assert_ne!(o.root_parity_ids(), ids);
        let Ok(Step::Ready(v)) = o.rows() else { panic!("held") };
        assert_eq!(keys(&v), ["a=1", "b=2", "c=3"]);
    }

    #[test]
    fn a_lost_leaf_of_a_bigger_tree_is_rebuilt_from_its_group() {
        let key = SigningKey::from_bytes(&[5; 32]);
        let member = key.verifying_key().to_bytes();
        let mut o = Open::new(CODE, &member, "notes");
        o.set_table_key([7; 32]);
        for round in 0..6 {
            for i in 0..FLUSH_AT {
                write(&key, &mut o, &format!("{round:02}-{i:03}"), &"x".repeat(200));
            }
            let Ok(Step::Ready(f)) = o.flush() else { panic!("ready") };
            o.commit(sign(&key, &o, f.seq, f.hash)).unwrap();
        }
        let root = o.writer.body().root.unwrap();
        let node = freenet_prolly::store::load(&o.blocks, &root).unwrap();
        assert!(node.level() >= 1);
        let leaf = node.child(1).0;
        let (whole, _) = read_without(&o, &member, [9; 32]);
        let (rows, repaired) = read_without(&o, &member, leaf);
        assert!(repaired, "the leaf was rebuilt");
        assert_eq!(rows, whole);
        assert_eq!(rows.len(), 6 * FLUSH_AT);
    }

    fn contains(hay: &[u8], needle: &[u8]) -> bool {
        hay.windows(needle.len()).any(|w| w == needle)
    }

    fn put_row(key: &SigningKey, o: &mut Open, k: &str, v: &str) {
        let (seq, h) = o.prepare_row(k.as_bytes(), v.as_bytes()).unwrap();
        o.commit(sign(key, o, seq, h)).unwrap();
    }

    #[test]
    fn a_sealed_table_shows_nothing_to_the_network_and_nothing_without_its_key() {
        let key = SigningKey::from_bytes(&[5; 32]);
        let member = key.verifying_key().to_bytes();
        let mut o = Open::new(CODE, &member, "notes");
        assert!(o.prepare_row(b"a", b"x").is_none(), "no key, no write");
        o.set_table_key([7; 32]);
        put_row(&key, &mut o, "shopping", "buy oat milk");
        put_row(&key, &mut o, "trip", "book the train");
        let Ok(Step::Ready(v)) = o.rows() else { panic!() };
        assert_eq!(keys(&v), ["shopping=buy oat milk", "trip=book the train"]);
        // What the network holds: none of it in plaintext.
        let state = o.writer.state();
        for secret in ["shopping", "buy oat milk", "trip", "book the train"] {
            assert!(!contains(&state, secret.as_bytes()), "{secret} is in the stored state");
        }
        // Control: the same rows written plaintext DO show — the check can see them.
        let mut plain = Open::new(CODE, &member, "plain");
        let (seq, h) = plain.prepare(vec![Op::Set { key: b"shopping".to_vec(), value: b"buy oat milk".to_vec() }]).unwrap();
        plain.commit(sign(&key, &plain, seq, h)).unwrap();
        assert!(contains(&plain.writer.state(), b"buy oat milk"));
        // Another reader: without the key, nothing; with the wrong key, nothing; with the key, all.
        let read = |seal: Option<[u8; 32]>| {
            let mut r = Open::new(CODE, &member, "notes");
            r.absorb(&o.writer.state());
            if let Some(k) = seal {
                r.set_table_key(k);
            }
            let Ok(Step::Ready(v)) = r.rows() else { panic!() };
            (keys(&v).len(), v["unreadable"].as_u64().unwrap())
        };
        assert_eq!(read(None), (0, 2));
        assert_eq!(read(Some([8; 32])), (0, 2));
        assert_eq!(read(Some([7; 32])), (2, 0));
        // Rewriting and deleting a row find it (the sealed key is the same every time).
        put_row(&key, &mut o, "trip", "booked");
        put_row(&key, &mut o, "shopping", "");
        let Ok(Step::Ready(v)) = o.rows() else { panic!() };
        assert_eq!(keys(&v), ["trip=booked"]);
        // Through a flush and the tree: still sealed, still readable.
        let Ok(Step::Ready(f)) = o.flush() else { panic!() };
        o.commit(sign(&key, &o, f.seq, f.hash)).unwrap();
        assert!(o.blocks.0.values().any(|b| contains(b, b"booked")), "control: the tree holds the row in the clear");
        assert!(f.blocks.iter().all(|(_, b)| !contains(b, b"booked") && !contains(b, b"trip")), "no block the network gets does");
        let Ok(Step::Ready(v)) = o.rows() else { panic!() };
        assert_eq!(keys(&v), ["trip=booked"]);
    }

    /// Read `o`'s state as another page holding `table` and the keys of `epochs` (and none for any other): the rows,
    /// how many it could not read, and whether the tree would not read at all.
    fn read_with(o: &Open, member: &[u8; 32], table: [u8; 32], epochs: &[(u64, [u8; 32])]) -> Result<(Vec<String>, u64), String> {
        let mut r = Open::new(CODE, member, "notes");
        r.set_table_key(table);
        assert!(r.absorb(&o.writer.state()));
        for _ in 0..20 {
            match r.rows()? {
                Step::Ready(v) => return Ok((keys(&v), v["unreadable"].as_u64().unwrap())),
                Step::Need(ids) => {
                    for id in ids {
                        assert!(r.absorb_block(&id, &o.sent[&id]));
                    }
                }
                Step::Keys(want) => {
                    for e in want {
                        r.epoch_key(e, epochs.iter().find(|(x, _)| *x == e).map(|(_, k)| *k), false);
                    }
                }
            }
        }
        panic!("the read did not finish");
    }

    fn flush(key: &SigningKey, o: &mut Open) {
        let Ok(Step::Ready(f)) = o.flush() else { panic!("a flush of held rows is ready") };
        for (cid, state) in &f.blocks {
            o.sent.insert(*cid, state.clone());
        }
        o.commit(sign(key, o, f.seq, f.hash)).unwrap();
    }

    /// REMOVAL: rows and tree blocks written after the account moved to a new epoch are sealed with that epoch's key,
    /// so a node that holds only the earlier ones (a removed node) reads what was written before and nothing after.
    #[test]
    fn a_node_without_the_new_epoch_reads_what_came_before_and_nothing_after() {
        let key = SigningKey::from_bytes(&[5; 32]);
        let member = key.verifying_key().to_bytes();
        let (table, e1, e2) = ([7; 32], [11; 32], [22; 32]);
        let mut o = Open::new(CODE, &member, "notes");
        o.set_table_key(table);
        o.epoch_key(1, Some(e1), true);
        put_row(&key, &mut o, "old", "before the removal");
        flush(&key, &mut o);
        o.epoch_key(2, Some(e2), true);
        put_row(&key, &mut o, "new", "after the removal");
        // The account's nodes: everything.
        assert_eq!(read_with(&o, &member, table, &[(1, e1), (2, e2)]), Ok((vec!["new=after the removal".into(), "old=before the removal".into()], 0)));
        // The removed node: the old row, and the new one counted unreadable, not shown.
        assert_eq!(read_with(&o, &member, table, &[(1, e1)]), Ok((vec!["old=before the removal".into()], 1)));
        // After a flush under epoch 2 the whole tree is sealed with it: the removed node reads none of it.
        flush(&key, &mut o);
        assert!(read_with(&o, &member, table, &[(1, e1)]).is_err(), "the new tree does not open without epoch 2");
        assert_eq!(read_with(&o, &member, table, &[(1, e1), (2, e2)]).unwrap().0, ["new=after the removal", "old=before the removal"]);
        // Control: the table's own key alone opens nothing sealed with an epoch.
        assert!(read_with(&o, &member, table, &[]).is_err());
    }

    /// A GROUP FORK healed: the same epoch number on two branches, two keys. What the losing branch wrote is unreadable
    /// with the winner's key alone (the control) and opens with its own key held as an ALTERNATE of that epoch; the
    /// writer, moved onto the winner's key, seals its rows over to it — and then they open with the winner's key alone.
    #[test]
    fn a_losing_branchs_rows_open_with_its_key_as_an_alternate_and_are_sealed_over_to_the_winners() {
        let key = SigningKey::from_bytes(&[5; 32]);
        let member = key.verifying_key().to_bytes();
        let (table, lost, won) = ([7; 32], [44; 32], [55; 32]);
        let mut o = Open::new(CODE, &member, "notes");
        o.set_table_key(table);
        o.epoch_key(2, Some(lost), true);
        put_row(&key, &mut o, "a", "on the losing branch");
        flush(&key, &mut o);
        put_row(&key, &mut o, "b", "still in the tail");
        // The control: with the winner's key alone, the losing branch's tree cannot even be named — its addresses come
        // from the losing key — so nothing of it is asked for, and the read says so.
        let mut c = Open::new(CODE, &member, "notes");
        c.set_table_key(table);
        assert!(c.absorb(&o.writer.state()));
        c.epoch_key(2, Some(won), false);
        assert!(c.rows().is_err(), "a tree under a key not held is refused, never fetched");
        let root = o.writer.body().root.expect("a tree");
        let lost_at = c.block_params(&root);
        assert!(lost_at.is_none(), "no address for a tree whose key is not held");
        // With the losing key as an alternate of epoch 2: all of it.
        let mut r = Open::new(CODE, &member, "notes");
        r.set_table_key(table);
        assert!(r.absorb(&o.writer.state()));
        r.epoch_key(2, Some(won), false);
        r.epoch_key_also(2, lost);
        let mut rows = None;
        for _ in 0..20 {
            match r.rows().unwrap() {
                Step::Ready(v) => {
                    rows = Some(keys(&v));
                    break;
                }
                Step::Need(ids) => {
                    for id in ids {
                        assert!(r.absorb_block(&id, &o.sent[&id]));
                    }
                }
                Step::Keys(k) => panic!("keys asked: {k:?}"),
            }
        }
        assert_eq!(rows.unwrap(), ["a=on the losing branch", "b=still in the tail"]);
        // The writer healed: writes with the winner's key, the losing one kept as an alternate — its tail row is stale
        // and sealed over; after a flush, the winner's key alone opens everything.
        o.epoch_key(2, Some(won), true);
        o.epoch_key_also(2, lost);
        let Ok(Step::Ready(v)) = o.rows() else { panic!() };
        assert!(v["legacy"].as_u64().unwrap() >= 1, "the losing branch's tail row is stale");
        while let Some((seq, h)) = o.migrate(10) {
            o.commit(sign(&key, &o, seq, h)).unwrap();
            o.rows().unwrap();
        }
        // Where each block of the losing tree lives, as the tail names it.
        let before: BTreeMap<Cid, [u8; 32]> = o.blocks.0.keys().filter_map(|c| Some((*c, o.block_params(c)?.1))).collect();
        flush(&key, &mut o);
        // Sealed over WHOLE under the winner's key, at the winner's addresses: a block whose bytes did not change is
        // never put where its losing copy is (a Sealed contract keeps the first state it is given).
        assert_eq!(o.address_key(), Some(won));
        let same: Vec<Cid> = o.blocks.0.keys().filter(|c| before.contains_key(*c)).copied().collect();
        assert!(!same.is_empty(), "blocks whose contents survive the heal (else this proves nothing)");
        for c in &same {
            assert_ne!(o.block_params(c).unwrap().1, before[c], "an unchanged block moved to the winner's address");
        }
        assert_eq!(read_with(&o, &member, table, &[(2, won)]).unwrap().0, ["a=on the losing branch", "b=still in the tail"]);
    }

    /// A TREE FROM BEFORE the fresh start (it names no key): read as no tree — the tail's rows are the table — and
    /// built again in the current form by the next flush. The control: a current tree whose key is not held is still
    /// refused, never read as empty.
    #[test]
    fn a_tree_from_before_reads_as_none_and_is_built_again() {
        let key = SigningKey::from_bytes(&[5; 32]);
        let member = key.verifying_key().to_bytes();
        let mut o = Open::new(CODE, &member, "notes");
        o.set_table_key([7; 32]);
        o.epoch_key(1, Some([11; 32]), true);
        put_row(&key, &mut o, "old", "in the tree");
        flush(&key, &mut o);
        // Its key named no more: as a tree written before the fresh start.
        let (seq, h) = o.prepare(vec![Op::Delete { key: SEALED_TREE.to_vec() }]).unwrap();
        o.commit(sign(&key, &o, seq, h)).unwrap();
        put_row(&key, &mut o, "new", "in the tail");
        let Ok(Step::Ready(v)) = o.rows() else { panic!("a tree from before reads as none") };
        assert_eq!(keys(&v), ["new=in the tail"]);
        assert!(o.rekey(), "built again by the next flush");
        flush(&key, &mut o);
        assert!(o.tree_key_ref().is_some() && !o.rekey());
        let Ok(Step::Ready(v)) = o.rows() else { panic!() };
        assert_eq!(keys(&v), ["new=in the tail"]);
        // The control: a current tree, its key not held here — refused.
        let mut r = Open::new(CODE, &member, "notes");
        r.set_table_key([7; 32]);
        assert!(r.absorb(&o.writer.state()));
        r.epoch_key(1, Some([99; 32]), false);
        assert!(r.rows().is_err(), "a current tree under a key not held is never read as empty");
    }

    /// Rows are sealed over UPWARD only: under the table's key, then an epoch arrives — sealed over to it; a page that
    /// writes with the table's key (no group here) never seals an epoch's rows down to it.
    #[test]
    fn rows_are_sealed_over_to_a_newer_key_never_to_an_older_one() {
        let key = SigningKey::from_bytes(&[5; 32]);
        let member = key.verifying_key().to_bytes();
        let mut o = Open::new(CODE, &member, "notes");
        o.set_table_key([7; 32]);
        put_row(&key, &mut o, "a", "1");
        put_row(&key, &mut o, "b", "2");
        o.epoch_key(3, Some([33; 32]), true);
        let Ok(Step::Ready(v)) = o.rows() else { panic!() };
        assert_eq!((keys(&v), v["legacy"].as_u64()), (vec!["a=1".into(), "b=2".into()], Some(2)));
        while let Some((seq, h)) = o.migrate(1) {
            o.commit(sign(&key, &o, seq, h)).unwrap();
            o.rows().unwrap();
        }
        let Ok(Step::Ready(v)) = o.rows() else { panic!() };
        assert_eq!((keys(&v), v["legacy"].as_u64()), (vec!["a=1".into(), "b=2".into()], Some(0)));
        // Under the table's key only deletions remain (they reach the tree at the next flush).
        assert!(o.writer.body().entries.iter().all(|(k, e)| k.first() != Some(&SEALED) || e.value.is_none()), "no value left under the table's key");
        // A page with no epoch: it reads nothing of them and seals nothing down.
        let mut low = Open::new(CODE, &member, "notes");
        low.set_table_key([7; 32]);
        low.absorb(&o.writer.state());
        low.epoch_key(3, None, false);
        let Ok(Step::Ready(v)) = low.rows() else { panic!() };
        assert_eq!((keys(&v).len(), v["legacy"].as_u64(), v["unreadable"].as_u64()), (0, Some(0), Some(2)));
        assert!(low.migrate(10).is_none());
    }

    /// FEEDS: two nodes each write their own feed of one table (versions shaped by the `feed` package, stored and
    /// sealed here); merged, a version replaces the one it names, a delete is a version, and it all survives a flush
    /// into the (sealed) tree.
    #[test]
    fn two_nodes_feeds_merge_causally_through_the_tree() {
        use craftworks_feed::{envelope, merge};
        let (ka, kb) = (SigningKey::from_bytes(&[5; 32]), SigningKey::from_bytes(&[6; 32]));
        let (wa, wb) = (ka.verifying_key().to_bytes(), kb.verifying_key().to_bytes());
        let open = |w: &[u8; 32]| {
            let mut o = Open::new(CODE, w, "notes");
            o.set_table_key([7; 32]);
            o.epoch_key(1, Some([11; 32]), true);
            o
        };
        let (mut a, mut b) = (open(&wa), open(&wb));
        let merged = |a: &mut Open, b: &mut Open| {
            let (Ok(Step::Ready(ra)), Ok(Step::Ready(rb))) = (a.opened(), b.opened()) else { panic!("held") };
            merge(&[(a.writer_key, &ra), (b.writer_key, &rb)])
        };
        let put = |key: &SigningKey, o: &mut Open, k: &str, v: Option<&str>, after| {
            let ver = envelope((o.writer_key, o.writer.seq() + 1), after, v.map(str::as_bytes));
            let (seq, h) = o.prepare_row(k.as_bytes(), &ver).unwrap();
            o.commit(sign(key, o, seq, h)).unwrap();
        };
        put(&ka, &mut a, "n", Some("from a"), None);
        let m = merged(&mut a, &mut b);
        let seen = m[&b"n".to_vec()].id;
        assert_eq!(seen, (wa, 1));
        put(&kb, &mut b, "n", Some("b edits it"), Some(seen));
        let m = merged(&mut a, &mut b);
        assert_eq!(String::from_utf8_lossy(&m[&b"n".to_vec()].value), "b edits it");
        // A flushes its feed into its tree: the versions go with it.
        for i in 0..3 {
            put(&ka, &mut a, &format!("x{i}"), Some("filler"), None);
        }
        let Ok(Step::Ready(f)) = a.flush() else { panic!("ready") };
        a.commit(sign(&ka, &a, f.seq, f.hash)).unwrap();
        let m = merged(&mut a, &mut b);
        assert_eq!(String::from_utf8_lossy(&m[&b"n".to_vec()].value), "b edits it", "b's version still replaces a's from a's tree");
        // A deletes what it now sees (b's): gone.
        put(&ka, &mut a, "n", None, Some((wb, 1)));
        assert!(!merged(&mut a, &mut b).contains_key(&b"n".to_vec()));
        assert_eq!(merged(&mut a, &mut b).len(), 3, "control: the other rows are there");
    }

    /// A PUBLIC tail (a person's card): its rows are in the clear in what the network holds, anyone reads them with no
    /// key, a delete removes one, and it flushes into a tree in the clear that anyone reads too.
    #[test]
    fn a_public_tail_is_readable_by_anyone_and_flushes_in_the_clear() {
        let key = SigningKey::from_bytes(&[5; 32]);
        let owner = key.verifying_key().to_bytes();
        let mut o = Open::new(CODE, &owner, "card");
        o.public = true;
        put_row(&key, &mut o, "handle", "alice");
        put_row(&key, &mut o, "kp/node", "abcdef");
        assert!(contains(&o.writer.state(), b"alice"), "in the clear, by design");
        let mut r = Open::new(CODE, &owner, "card");
        r.public = true;
        r.absorb(&o.writer.state());
        let Ok(Step::Ready(v)) = r.rows() else { panic!() };
        assert_eq!(keys(&v), ["handle=alice", "kp/node=abcdef"], "no key needed to read");
        put_row(&key, &mut o, "kp/node", "");
        let Ok(Step::Ready(v)) = o.rows() else { panic!() };
        assert_eq!(keys(&v), ["handle=alice"]);
        // FLUSHED into a tree in the clear (it grows past one tail): the blocks hold the rows readable, and a reader
        // with no key walks tail -> root -> blocks to the same rows.
        for i in 0..40 {
            put_row(&key, &mut o, &format!("p{i:02}"), "post");
        }
        flush(&key, &mut o);
        assert_eq!(o.pending_rows(), 0, "the tail is emptied");
        assert!(!o.sealed_tree(), "the tree is not marked sealed");
        assert!(o.sent.values().any(|b| contains(b, b"alice")), "its blocks are in the clear");
        let mut r = Open::new(CODE, &owner, "card");
        r.public = true;
        assert!(r.absorb(&o.writer.state()));
        let mut rounds = 0;
        let v = loop {
            match r.rows().unwrap() {
                Step::Ready(v) => break v,
                Step::Keys(k) => panic!("a public tree needs no key: {k:?}"),
                Step::Need(ids) => {
                    rounds += 1;
                    assert!(rounds < 10, "the walk ends");
                    for id in ids {
                        assert_eq!(r.block_params(&id), Some((false, id)), "a Block contract named by its id");
                        assert!(r.absorb_block(&id, &o.sent[&id]));
                    }
                }
            }
        };
        assert!(rounds >= 1, "control: the reader fetched the tree");
        assert_eq!(v["rows"].as_array().unwrap().len(), 41, "the card's row and the 40 posts");
        // Control: the same rows in a sealed tail do not show.
        let mut sealed = Open::new(CODE, &owner, "card");
        sealed.set_table_key([7; 32]);
        put_row(&key, &mut sealed, "handle", "alice");
        assert!(!contains(&sealed.writer.state(), b"alice"));
    }

    /// SKIP AHEAD: the identity signed steps 2 and 3, which never reached the network (it holds step 1). The next write
    /// goes out at step 4 as a WHOLE state; the contract (and any reader holding step 1) takes it — step 1's rows kept,
    /// the new row there. Control: a step already past `last` is not moved.
    #[test]
    fn a_write_skips_past_steps_the_network_never_saw() {
        let key = SigningKey::from_bytes(&[5; 32]);
        let owner = key.verifying_key().to_bytes();
        let mut o = Open::new(CODE, &owner, "card");
        o.public = true;
        put_row(&key, &mut o, "kp/node", "abc");
        let held = o.writer.state(); // what the network holds: step 1
        // A page that read step 1 prepares step 2; the identity says it signed through 3.
        let mut w = Open::new(CODE, &owner, "card");
        w.public = true;
        assert!(w.absorb(&held));
        let (seq, _) = w.prepare_row(b"handle", b"alice").unwrap();
        assert_eq!(seq, 2);
        let (seq, h) = w.skip_to(3).expect("moved past 3");
        assert_eq!(seq, 4);
        let Some(Send::Put(state)) = w.commit(sign(&key, &w, seq, h)) else { panic!("a whole state") };
        assert_eq!(w.writer.seq(), 4);
        // The network (a reader holding step 1) takes it, as the contract does.
        let mut r = Open::new(CODE, &owner, "card");
        r.public = true;
        assert!(r.absorb(&held));
        assert!(r.absorb(&state), "a higher whole state replaces the lower one");
        let Ok(Step::Ready(v)) = r.rows() else { panic!() };
        assert_eq!(keys(&v), ["handle=alice", "kp/node=abc"]);
        // Control: nothing to skip when the pending step is past `last` already.
        let mut d = Open::new(CODE, &owner, "card");
        d.public = true;
        assert!(d.absorb(&held));
        let (s2, _) = d.prepare_row(b"handle", b"alice").unwrap();
        assert_eq!(s2, 2);
        assert!(d.skip_to(1).is_none());
    }

    #[test]
    fn a_wrong_signature_sends_nothing() {
        let key = SigningKey::from_bytes(&[5; 32]);
        let mut o = Open::new(CODE, &key.verifying_key().to_bytes(), "notes");
        let (seq, h) = o.prepare(vec![Op::Set { key: b"a".to_vec(), value: b"1".to_vec() }]).unwrap();
        let wrong = SigningKey::from_bytes(&[6; 32]);
        assert!(o.commit(sign(&wrong, &o, seq, h)).is_none());
        assert_eq!(o.writer.seq(), 0);
        let _ = S { terminal: false, seq: 0, value_hash: [0; 32], bitmap: 0, sigs: vec![] };
    }
}

// HISTORY (the page's only: `--features history`, which the identity delegate's build never names — its bytes, its
// key, stay as they are).
#[cfg(feature = "history")]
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

    /// The step LOGGING `root` (the one a flush just replaced) as replaced at `at_ms`, after `prior` — the log as it
    /// was BEFORE that flush (a flush keeps only the tail's entries newer than itself: it drops the log, so it is read
    /// first and written again here): entries before `keep_after_ms` dropped (the retention), and at most `max` kept
    /// (the newest). `None`: nothing to log (already its last).
    pub fn prepare_root_log(&mut self, prior: &[(u64, Cid)], root: Cid, at_ms: u64, keep_after_ms: u64, max: usize) -> Option<(u64, [u8; 32])> {
        let mut log = prior.to_vec();
        if log.last().map(|x| x.1) == Some(root) {
            return None;
        }
        log.retain(|(t, _)| *t >= keep_after_ms);
        log.push((at_ms, root));
        let skip = log.len().saturating_sub(max);
        let value: Vec<u8> = log[skip..].iter().flat_map(|(t, r)| [t.to_be_bytes().as_slice(), r.as_slice()].concat()).collect();
        self.prepare(vec![Op::Set { key: ROOT_LOG.to_vec(), value }])
    }

    /// A row's VALUE in the tree at `root` (one the table had: its history) — `Need` names the blocks to fetch first
    /// (the same as any read), `None`: no such row then.
    pub fn value_at(&mut self, root: &Cid, key: &[u8]) -> Result<Step<Option<Vec<u8>>>, String> {
        match freenet_prolly::read::get(&self.blocks, root, key) {
            Ok(None) => Ok(Step::Ready(None)),
            Ok(Some(v)) => match read_value(&self.blocks, v) {
                Ok(b) => Ok(Step::Ready(Some(b.to_vec()))),
                Err(ReadError::Need(ids)) => self.need(ids),
                Err(e) => Err(format!("a value then does not read: {e:?}")),
            },
            Err(ReadError::Need(ids)) => self.need(ids),
            Err(e) => Err(format!("the tree then does not read: {e:?}")),
        }
    }

    /// Its HISTORY's asset: the blocks its LOGGED roots reach that its current tree does not — each old root a group
    /// of one, each node's groups as [`Open::asset`] — so keeping the table keeps every version it can read back.
    /// `Need` the current tree's nodes first, then the old trees' not held yet.
    pub fn history_asset(&self) -> Result<Step<Vec<AssetGroup>>, String> {
        let current = match self.asset()? {
            Step::Ready(g) => g,
            other => return Ok(other),
        };
        let mut seen: BTreeSet<Cid> = current.iter().flat_map(|g| g.slots.iter().copied()).collect();
        let (mut groups, mut need) = (Vec::new(), Vec::new());
        for (_, root) in self.root_log() {
            if !seen.insert(root) {
                continue;
            }
            groups.push(AssetGroup { slots: vec![root], k: 1 });
            let mut stack = vec![root];
            while let Some(cid) = stack.pop() {
                let Some(bytes) = self.blocks.0.get(&cid) else {
                    need.push(cid);
                    continue;
                };
                let node = freenet_prolly::node::Node::parse(bytes).map_err(|e| format!("tree node {} does not parse: {e:?}", hex(&cid)))?;
                let ids: Vec<Cid> = node.parity().collect();
                let pn = freenet_prolly::parity::PARITY;
                for (g, (_, members)) in freenet_prolly::parity::group_members(&node).into_iter().enumerate() {
                    let new: Vec<Cid> = members.iter().copied().filter(|m| !seen.contains(m)).collect();
                    if new.is_empty() {
                        continue;
                    }
                    let par = ids.get(pn * g..pn * (g + 1)).unwrap_or(&[]);
                    seen.extend(new.iter().copied());
                    groups.push(AssetGroup { slots: [members.clone(), par.to_vec()].concat(), k: members.len() });
                    if !node.is_leaf() {
                        stack.extend(new);
                    }
                }
            }
        }
        if !need.is_empty() {
            return self.need(need);
        }
        Ok(Step::Ready(groups))
    }
}

/// The tail's own row LOGGING the roots this table's tree had — its HISTORY (a flush replaces the root; the old one,
/// with when it was replaced, is kept here so every row's earlier values can be read back: [`Open::value_at`]).
/// Entries of 8 bytes (when, ms, big-endian) and 32 (the root), oldest first; pruned to the table's retention. Hidden
/// from the rows; never written into the tree; never counted as a pending row (no flush is ever owed to it).
#[cfg(feature = "history")]
pub const ROOT_LOG: &[u8] = b"\0root-log";

#[cfg(all(test, feature = "history"))]
mod history_tests {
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
        let prior = o.root_log();
        net.extend(flush(&key, &mut o));
        let r2 = o.root().unwrap();
        assert_ne!(r1, r2);
        assert!(o.root_log().is_empty(), "a flush keeps none of the tail's older entries");
        let (seq, h) = o.prepare_root_log(&prior, r1, 1_000, 0, 20).expect("the replaced root is logged");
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
                    Step::Ready(v) => return v,
                    Step::Need(ids) => ids.iter().for_each(|id| assert!(r.absorb_block(id, &net[id]))),
                    Step::Keys(k) => panic!("no epochs here: {k:?}"),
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
        let Ok(Step::Ready(old)) = o.history_asset() else { panic!("the writer holds its old tree") };
        let older: BTreeSet<Cid> = old.iter().flat_map(|g| g.slots[..g.k].to_vec()).collect();
        assert!(older.contains(&r1), "the logged root is kept");
        assert!(older.is_disjoint(&current), "nothing the current tree already keeps");
        assert!(!current.contains(&r1), "control: the current tree does not reach the old root");
    }
}

/// THE JOURNAL's WRITE COST (10-20, live: "putting journal's tree" ×2607, 4 h of waits): a 500-row rolling window
/// (each move a row put and the oldest removed) against appends alone — flushes, blocks and bytes for 400 moves, each
/// flushed at `FLUSH_AT` waiting rows as `storage` does. A measurement, printed: `cargo test -p craftworks-data
/// journal_cost -- --ignored --nocapture`.
#[cfg(test)]
mod journal_cost {
    use super::*;
    use craftec_register_contract::wire::Params;
    use ed25519_dalek::{Signer, SigningKey};

    fn sign(key: &SigningKey, o: &Open, seq: u64, hash: [u8; 32]) -> [u8; 64] {
        let p = Params::parse(&o.params).unwrap();
        key.sign(&p.signed_message(false, seq, &hash)).to_bytes()
    }
    fn put(key: &SigningKey, o: &mut Open, k: &str, v: &str, cost: &mut (usize, usize, usize)) {
        let (seq, h) = o.prepare_row(k.as_bytes(), v.as_bytes()).unwrap();
        o.commit(sign(key, o, seq, h)).unwrap();
        if flush_due(o.pending_rows(), 0) {
            let Ok(Step::Ready(f)) = o.flush() else { panic!("flush") };
            *cost = (cost.0 + 1, cost.1 + f.blocks.len(), cost.2 + f.blocks.iter().map(|(_, b)| b.len()).sum::<usize>());
            o.commit(sign(key, o, f.seq, f.hash)).unwrap();
        }
    }
    fn row(i: usize) -> (String, String) {
        (format!("{:010x}-{:06}", 1_790_000_000_000u64 + i as u64 * 1000, i), format!(r#"{{"m":"group","key":"x{i:08}","event":"keys-in-step","why":"the tree places the list (5) {}","at":{},"device":"dd089b3562909c2c"}}"#, "x".repeat(260), i))
    }

    #[test]
    #[ignore]
    fn journal_cost() {
        let key = SigningKey::from_bytes(&[5; 32]);
        let member = key.verifying_key().to_bytes();
        for rolling in [true, false] {
            let mut o = Open::new(b"\0asm\x01\0\0\0", &member, "journal");
            o.set_table_key([7; 32]);
            let mut fill = (0, 0, 0);
            for i in 0..500 {
                let (k, v) = row(i);
                put(&key, &mut o, &k, &v, &mut fill);
            }
            let mut cost = (0, 0, 0);
            for i in 500..900 {
                let (k, v) = row(i);
                put(&key, &mut o, &k, &v, &mut cost);
                if rolling {
                    let (old, _) = row(i - 500);
                    put(&key, &mut o, &old, "", &mut cost);
                }
            }
            println!("{}: 400 moves → {} flushes, {} blocks, {} KB", if rolling { "A rolling 500 (today)" } else { "B appends only" }, cost.0, cost.1, cost.2 / 1024);
        }
    }

}
