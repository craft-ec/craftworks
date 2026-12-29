//! A SPACE's TABLE READ with no page open (R4a): what `storage.js` does for a page — every member's feed of a table,
//! merged — as a pure step machine (each step a GET out, an answer in, across calls; its state kept between them).
//!
//!   1. The space's WRITERS BAG (sealed with epoch 0's `bag-writers` key, AES-GCM): which writers have a catalog there
//!      — only those are asked (a GET of a contract nobody made is a whole network search).
//!   2. Each listed writer of the group's ROSTER (a DID writes a space under its `space_writer`, the same on every
//!      device): its CATALOG `x<id12>-tables` — whether it has a feed of the table, and where (blinded, or by name).
//!   3. Each feed's TAIL, then its tree's BLOCKS (Sealed contracts at the addresses its key gives; a public table's in
//!      Block contracts), each sealed with an EPOCH's key for that table (the member's kept secrets).
//!   4. DEPARTED writers (the space's `departed` table: a removed member's feeds as they stood when removed): read too,
//!      each up to its cap.
//!   5. The feeds MERGED (`feed`): the table's rows.
//!
//! A writer whose catalog or feed does not read here (absent, sealed with a key not held) is left out — the same as a
//! page: nothing is written over what is not seen, because upkeep writes only its own feed.

pub use craftworks_identity::hex;
use craftworks_identity::unhex32;
use std::collections::{BTreeMap, BTreeSet};

use craftworks_data as data;
use craftworks_identity as identity;
use serde::{Deserialize, Serialize};

use crate::upkeep::Io;

/// The contracts a read names: the Tail's code (its bytes: a tail's instance comes from them), and the hashes of the
/// Bag, Sealed and Block codes.
pub struct Codes<'a> {
    pub tail: &'a [u8],
    /// The tail code's hash (carried: never hashed again a call).
    pub tail_hash: [u8; 32],
    pub bag_hash: [u8; 32],
    pub sealed_hash: [u8; 32],
    pub block_hash: [u8; 32],
    /// The key log's code hash: a member's devices are checked against their key log.
    pub idlog_hash: [u8; 32],
    /// The Devices contract's code hash: a member's DEVICES are read there (owner 10-09: on their key log's current
    /// key) — their card only until they have one.
    pub devices_hash: [u8; 32],
}

/// What a tail is read for.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
enum Purpose {
    /// A writer's catalog of the space (a departed writer's: `capped` its feeds' caps by table).
    Catalog { capped: Option<BTreeMap<String, u64>> },
    /// A writer's feed of a table, up to `cap` (a departed writer's) — its rows merged into the table's.
    Feed { cap: Option<u64> },
    /// THE ACCOUNT's DIRECTORY (its data key's catalog — storage.js `directory`): `node:<device>` lists each device
    /// whose catalog of the account's own tables was made (`catalogOf`) — the only catalogs read (G2c 4a).
    Directory,
    /// A DEVICE DROPPED FROM THIS READ's OWN ACCOUNT, not recorded departed yet (`retire_of`, G2c 4a — moderation.js
    /// `retire` before): its catalog, and EVERY feed it lists read for where it stands (`retired_heads`) — each counted
    /// for no row (`Feed { cap: Some(0) }`): a dropped device is no writer until its departed record caps it.
    Retired,
    /// A feed of a PUT-OUT member's device read only for WHERE IT STANDS (`stands`): its state's seq — no block, no row.
    Stand,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Job {
    owner: [u8; 32],
    /// The table's NAME (its keys come from it).
    table: String,
    /// The tail's label: the name, or the name blinded.
    label: String,
    public: bool,
    purpose: Purpose,
    /// The tail's state as the network gave it (`None` once answered: not there).
    state: Option<Vec<u8>>,
    /// Its tree's blocks, as fetched: `(block id, contract state)`.
    blocks: Vec<([u8; 32], Vec<u8>)>,
    /// Read to its end: its rows as stored (`None`: absent or unreadable here).
    rows: Option<Option<BTreeMap<Vec<u8>, Vec<u8>>>>,
    /// WHAT LISTED IT, as it stood: the hash of the state of the contract that named this tail (the writers bag, a
    /// catalog). `None`: not remembered absent.
    #[serde(default)]
    listed_by: Option<[u8; 32]>,
    /// Its rows this node could not open (`data::Open::unreadable`: sealed under a key not held — a fork's other branch).
    #[serde(default)]
    unread: usize,
}

#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (P4's read before): every tail a following read asks is subscribed, a past one too.
    pub(crate) static NO_PAST: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// A READ of some of a space's tables, in progress.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Reading {
    space: [u8; 32],
    /// FOLLOWED (FOUNDATION §3 R7, by intent: `door::follows`): its contracts that can change are got subscribed; a
    /// dormant member's are read, not followed.
    #[serde(default = "yes")]
    pub follow: bool,
    /// The epoch secrets this member holds of the space (every table's epoch keys come from them).
    epochs: BTreeMap<u64, [u8; 32]>,
    /// THE ONE WRITTEN WITH (the identity's writing mark: a clean tree's current generation — FOUNDATION "WHO RECEIVES
    /// IS DECIDED BY THE ONE WHO SEALS"); none: nothing written. Every other epoch only reads.
    #[serde(default)]
    pub writing: Option<u64>,
    /// The roster's writers.
    writers: Vec<[u8; 32]>,
    /// The tables wanted (full names: `x<id12>-<name>`).
    tables: Vec<String>,
    jobs: Vec<Job>,
    /// GETs out: `(contract id, job, the block it is — none: the tail)`.
    waiting: Vec<([u8; 32], usize, Option<[u8; 32]>)>,
    /// The bag: asked (and its id), read.
    bag: Option<[u8; 32]>,
    bag_read: bool,
    /// `departed` read, and its departed writers' catalogs asked.
    departed_asked: bool,
    /// EACH DEPARTED WRITER's CAPS (its node → table → last seq), as the `departed` rows say: applied to EVERY feed of
    /// that writer however it was asked (11-04, k68: a kicked member's feeds were asked as a current writer's before
    /// `departed` named it — the capped ask then deduplicated away — and the node merged the member's own remove written
    /// after its kick, built on it, and the newcomer, reading it only to its cap, waited on it for good).
    #[serde(default)]
    departed_caps: BTreeMap<[u8; 32], BTreeMap<String, u64>>,
    /// MEMBERS whose devices are still being read: `(did, their key log's state once got, the contract waited on, their
    /// card's word once read — its credentials, read, marked, its state's hash)`.
    resolving: Vec<([u8; 32], Option<Vec<u8>>, [u8; 32], Option<(Vec<Vec<u8>>, bool, bool, [u8; 32])>)>,
    /// Each writer's DID (a device of a member, or a roster writer given): whose acts are whose.
    pub writer_dids: Vec<([u8; 32], String)>,
    /// Each member's BEEKEM MEMBER from their card (`beekem`: its credential checked against their key log's data key):
    /// `(DID, member id, first leaf key)` — whom an operation's signer is, whom to add (K5).
    #[serde(default)]
    pub beekem: Vec<(String, [u8; 32], [u8; 32])>,
    /// Members their accounts REPLACED (K8.7: a card's `beekem-was/<n>`, `account::beekem_superseded`): `(DID, member
    /// id, leaf)` — still their history's authors, taken out with no act.
    #[serde(default)]
    pub superseded: Vec<(String, [u8; 32], [u8; 32])>,
    /// Each member account's DATA KEYS as its key log named them, oldest first (`account::data_keys`): what a binding
    /// beside an add is verified against (#68, `account::beekem_bound`) — kept by the keys round, grow-only.
    #[serde(default)]
    pub data_keys: Vec<(String, Vec<[u8; 32]>)>,
    /// Each card's member VALUE as read (`{ cred, leaf }`, by member id): what an adder writes beside its add (#68).
    #[serde(default)]
    pub beekem_values: Vec<([u8; 32], Vec<u8>)>,
    /// Each card's INBOX key (`inbox`, hex), by DID: where the node's history answers are sealed (FOUNDATION (f)).
    #[serde(default)]
    pub inbox_keys: Vec<(String, [u8; 32])>,
    /// OTHER ACCOUNTS whose devices were asked on top of this read (`devices_of`), and those read, `(did, its devices now)`:
    /// never writers here.
    #[serde(default)]
    others_asked: Vec<[u8; 32]>,
    #[serde(default)]
    pub others: Vec<(String, Vec<[u8; 32]>)>,
    /// Each card READ's running contributions (`contrib`, JSON — `None`: read, it names none), by DID: whether a member
    /// of a LEVEL GROUP still reaches its level (`acts::lapsed`, G2c 4a — conversation.js `lapse` before). A card not
    /// read is absent: no decision on it.
    #[serde(default)]
    pub card_contrib: Vec<(String, Option<Vec<u8>>)>,
    /// A member's CARD whose tree is being fetched (a card with many rows keeps them in blocks): `(DID, its state,
    /// the blocks got, the block contracts still out — with each one's cid)`.
    /// What cards SAID about their member that is not a failed read (none on it, one that does not check) — reported by
    /// the keys round, never a short read.
    #[serde(default)]
    pub card_says: Vec<String>,
    /// The ACCOUNTS the writers bag names (`did` beside a device, K8.3: a self-joiner names its account there): read on
    /// the next round for the self-judged tables, as the page reads them (`storage.currentWriters`).
    #[serde(default)]
    pub bag_dids: Vec<String>,
    /// What did not read, as the one rule takes it (`guards::list_whole`): members' devices, and feeds `(table, why)`.
    #[serde(default)]
    pub devices_unread: Vec<String>,
    #[serde(default)]
    pub feeds_unread: Vec<(String, String)>,
    /// A CARDS-ONLY read in progress (`cards_of`): members' key logs and cards, nothing else (no catalogs, feeds or
    /// writers) — what the node's keys round still needs, on top of the read it has.
    #[serde(default)]
    cards_only: bool,
    #[serde(default)]
    card_trees: Vec<([u8; 32], Vec<u8>, Vec<([u8; 32], Vec<u8>)>, Vec<([u8; 32], [u8; 32])>)>,
    /// ABSENT, DECIDED (owner 10-25: "it either is there or not"): `(tail id, what listed it — its state's hash)` — a
    /// listed tail the node answered NOT THERE. Not asked again while what listed it is unchanged: each GET of a contract
    /// nobody made is a 60 s not-found that parks the delegate, a loading page's requests queued behind it (10-25, the
    /// owner's node: a writer listed with public tables it never made, asked every round). Kept across rounds by
    /// upkeep (`absent_of` / `keep_absent`); a listing that changes asks again.
    #[serde(default)]
    pub absent: Vec<([u8; 32], [u8; 32])>,
    /// …and a member's DEVICES contract its card's `devices` mark lists, answered NOT THERE: `(DID, contract id, the
    /// card's state's hash)` — the same record, kept by upkeep under the ACCOUNT (`upkeep::decide_absent`), so every
    /// space reading that member and the node's own account round ask it once per card state, never each round.
    #[serde(default)]
    pub devices_absent: Vec<([u8; 32], [u8; 32], [u8; 32])>,
    /// The members this read was BY (`of_members`: whose devices' feeds it asked) — `picture`: a member the list and the
    /// cards name now that this read was not by is a reader unread.
    #[serde(default)]
    pub read_by: Vec<[u8; 32]>,
    /// THE WRITERS BAG as read: the writers it lists (every item that opens here — the open list's and an epoch's).
    /// (VERSIONED COPIES of a bag, G2c 3c/3d.7: a member device it lacks is evidence the bag's copy is behind.)
    #[serde(default)]
    pub bag_listed: Vec<[u8; 32]>,
    /// A MEMBER's DEVICES CONTRACT as read lacking a credential their CARD names (VERSIONED COPIES of a set, G2c
    /// 3c/3d.7 — `account::versioned::devices_lacking`, the page's `directory.devicesRead` too): `(its contract id, its
    /// params, the element)` — each read from its copy (`picture`).
    #[serde(default)]
    pub devices_lack: Vec<([u8; 32], Vec<u8>, [u8; 32])>,
    /// The INBOX ITEMS the cards read NAME (`history_round::ASK_ROW` keys): what a member put in another's inbox.
    #[serde(default)]
    pub card_named: Vec<Vec<u8>>,
    /// The CARDS read: `(contract id, params, the seq read)` — the speculative next-step read covers them too (a card's
    /// step names what its account put in an inbox — `versioned::next`).
    #[serde(default)]
    pub cards_read: Vec<([u8; 32], Vec<u8>, u64)>,
    /// The CARDS read whole that name NO INBOX key: `(DID, contract id, the seq read)` — a history ask waiting on that
    /// key lets such a copy go and reads it again (`history_round::card_without_inbox`, 12-13).
    #[serde(default)]
    pub cards_no_inbox: Vec<(String, [u8; 32], u64)>,
    /// THE ACCOUNT's OWN TABLES (G2c 4a — the account's `files`): a read of the account, not a space — its NAMES seed
    /// (every table's key, `identity::table_key(names, name, 0)`; storage.js `access.key`). Its writers are the account's
    /// current DEVICES (its own DID resolved as a space's members are: key log, card, devices contract) — no writers bag,
    /// no departed; each device's CATALOG (`tables`, by its name) lists its feeds; the tables' names bare (`files`), not
    /// `x<id12>-files`; their epochs the account's (its tree's generations, `identity::account_generations`).
    #[serde(default)]
    account: Option<[u8; 32]>,
    /// The account's DATA KEY (public) — its directory's owner (`Purpose::Directory`).
    #[serde(default)]
    directory: Option<[u8; 32]>,
    /// THIS NODE's OWN ACCOUNT (its DID — the space round's `me`): the devices its devices contract has ever held and holds
    /// no more (`account::devices_ever` less the current) are `dropped`; each one the writers bag lists and no departed row
    /// caps yet is read as `retiring` (`Purpose::Retired`) — where its feeds stand, for the departed record its node writes
    /// (`keys_round::retire_dropped`; moderation.js `retire` before, G2c 4a).
    #[serde(default)]
    pub retire_of: Option<String>,
    #[serde(default)]
    dropped: Vec<[u8; 32]>,
    /// EVERY DEVICE each account read here has had, by its devices contract (`account::devices_ever`): whose a departed
    /// device was (`account::writers`).
    #[serde(default)]
    ever: Vec<(String, Vec<[u8; 32]>)>,
    #[serde(default)]
    retiring: Vec<[u8; 32]>,
    /// PUT-OUT DEVICES WHOSE RECORD IS SHORT (`keys_round::stands`): every feed their catalogs list read for where it
    /// stands (`Purpose::Stand`), for the whole record (`stand_of`).
    #[serde(default)]
    pub stands: Vec<[u8; 32]>,
}

/// The hash a listing is remembered by (`Reading::absent`): its state's (none: empty).
pub(crate) fn listing_hash(state: Option<&[u8]>) -> [u8; 32] {
    *blake3::hash(state.unwrap_or_default()).as_bytes()
}

/// A CARD's word on its account's devices (the page's `directory.card` too): the device credentials it names
/// (`nodes`), and whether it says the account HAS a devices contract (`devices` = "1", written once that is put) —
/// only then is the contract read (`account::devices_step`).
pub(crate) fn card_devices(rows: &BTreeMap<Vec<u8>, Vec<u8>>) -> (Vec<Vec<u8>>, bool) {
    let marked = rows.get(b"devices".as_slice()).is_some_and(|v| v.as_slice() == b"1");
    let creds = rows
        .get(b"nodes".as_slice())
        .and_then(|v| serde_json::from_slice::<Vec<String>>(v).ok())
        .unwrap_or_default()
        .iter()
        .filter_map(|h| (0..h.len() / 2).map(|i| u8::from_str_radix(h.get(2 * i..2 * i + 2)?, 16).ok()).collect())
        .collect();
    (creds, marked)
}


/// A space's table's full name: `x<first 12 hex of its id>-<name>` (`space.tableOf`).
fn yes() -> bool {
    true
}

pub fn table_name(space: &[u8; 32], name: &str) -> String {
    format!("x{}-{name}", &hex(space)[..12])
}
/// WHAT FOLLOWING A SPACE's FEED IS WORTH (`door::Worth`): its acts and key operations drive the decisions, and a
/// writer's catalog — what lists them (a feed made later is found only by its listing: cost gate "listed absent"); every
/// other table — rows, history tails, the departed — is low.
pub(crate) fn feed_worth(table: &str) -> crate::door::Worth {
    // (`table_name`'s shape: `x<space>-<name>` — `-acts` is `pub-acts`'s ending too.)
    if table.ends_with("-acts") || table.ends_with("-pub-keyops") || table.ends_with("-tables") {
        crate::door::Worth::Decides
    } else {
        crate::door::Worth::Low
    }
}
/// A table found by its NAME, never blinded: the space's own (catalog, members, log) and its public ones (`-pub-`).
fn by_name(space: &[u8; 32], table: &str) -> bool {
    ["tables", "members", "log"].iter().any(|n| table == table_name(space, n)) || is_public(space, table)
}
pub(crate) fn is_public(space: &[u8; 32], table: &str) -> bool {
    table.starts_with(&table_name(space, "pub-"))
}

/// The address of a space's SEALED bag `name` (`index.sealedAddress`): its pointer address from the space's key for it.
pub fn sealed_bag_address(space: &[u8; 32], name: &str) -> [u8; 32] {
    use sha2::Digest;
    let key = identity::space_table_key(space, &format!("bag-{name}"));
    let digest: [u8; 32] = sha2::Sha256::digest(format!("craftworks pointers space {}", hex(&key)).as_bytes()).into();
    identity::inbox_address(&digest)
}

#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (k87-three on 81eec94): a card's tree read ONE level only, as before — a second `Need` is a
    /// card that does not read.
    pub(crate) static ONE_LEVEL_CARDS: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
fn one_level_cards() -> bool {
    #[cfg(test)]
    return ONE_LEVEL_CARDS.with(|f| f.get());
    #[cfg(not(test))]
    false
}
/// Where a tail's tree BLOCK is (the one placing: this reader's and upkeep's card read): a sealed tree's under the
/// Sealed code, a public one's under the Block code.
pub fn block_id(o: &data::Open, cid: &[u8; 32], sealed_hash: &[u8; 32], block_hash: &[u8; 32]) -> Option<[u8; 32]> {
    let (sealed, params) = o.block_params(cid)?;
    Some(crate::upkeep::id_of(if sealed { sealed_hash } else { block_hash }, &params))
}

/// An item of a space's sealed bag opened (`identity::bag_open`, the page's too): under the epoch's key for the bag it
/// says it was sealed at — or, an open bag's `BAG_OPEN`, the space's own.
pub fn open_bag_item(space: &[u8; 32], epochs: &BTreeMap<u64, [u8; 32]>, name: &str, item: &[u8]) -> Option<serde_json::Value> {
    let epoch = identity::bag_item_epoch(item)?;
    let key = if epoch == identity::BAG_OPEN && identity::bag_is_open(name) {
        identity::bag_open_key(space)
    } else {
        identity::epoch_table_key(epochs.get(&(epoch as u64))?, &format!("bag-{name}"))
    };
    serde_json::from_slice(&identity::bag_open(&key, item)?).ok()
}

/// An item for one of a space's OPEN bags (its writers list, an epoch's door), sealed `BAG_OPEN` (`identity::bag_seal`,
/// the page's too): what a page writes there.
pub fn seal_open_item(space: &[u8; 32], value: &serde_json::Value, nonce: [u8; 12]) -> Vec<u8> {
    identity::bag_seal(&identity::bag_open_key(space), identity::BAG_OPEN, value.to_string().as_bytes(), nonce)
}

impl Reading {
    /// What it still WAITS for (a stalled round says it): GETs out — how many, of tails and of blocks — and whether
    /// the writers bag is read.
    pub fn waiting_for(&self, door: &dyn Fn(&[u8; 32]) -> String) -> String {
        let blocks = self.waiting.iter().filter(|(_, _, b)| b.is_some()).count();
        // (EACH READ OUT, named with its door state — 12-10, k90: one block unanswered nine wake-ups, unnamed.)
        let reads: Vec<String> = self.waiting.iter().map(|(w, _, _)| format!("{} {}", &hex(w)[..8], door(w))).collect();
        let bag = match (self.bag.is_some(), self.bag_read) {
            (_, true) => "read",
            (true, false) if self.resolving.is_empty() => "asked, not answered",
            _ => "not asked yet",
        };
        // (EACH LOOKUP OUT, named — 11-03, k68 e1: "1 member device lookup(s) out" stalled a round, and nothing said whose,
        // at which step, or which contract it waited on.)
        let h8 = |b: &[u8; 32]| b[..4].iter().map(|x| format!("{x:02x}")).collect::<String>();
        let out: Vec<String> = self
            .resolving
            .iter()
            .map(|(did, log, w, cr)| {
                let who = craftworks_account::did(did);
                let step = match (log.is_some(), cr.is_some()) {
                    (false, _) => "its key log",
                    (true, false) => match self.card_trees.iter().find(|t| t.0 == *did) {
                        Some(t) if !t.3.is_empty() => return format!("{}: its card's {} block(s) [{}]", who.get(12..20).unwrap_or(&who), t.3.len(), t.3.iter().map(|(b, _)| h8(b)).collect::<Vec<_>>().join(" ")),
                        _ => "its card",
                    },
                    (true, true) => "its devices",
                };
                format!("{}: {step} {}", who.get(12..20).unwrap_or(&who), h8(w))
            })
            .collect();
        format!("{} read(s) unanswered ({} tail(s), {blocks} block(s): [{}]), {} member device lookup(s) out [{}], writers bag {bag}", self.waiting.len(), self.waiting.len() - blocks, reads.join("; "), self.resolving.len(), out.join("; "))
    }
    /// A read of `tables` (their short names: `files`, `acts`…) of `space`, as a member holding `epochs`, whose group's
    /// writers are `writers`. The first GET: the writers bag.
    pub fn new(c: &Codes, space: [u8; 32], epochs: BTreeMap<u64, [u8; 32]>, writers: Vec<[u8; 32]>, tables: &[&str]) -> (Reading, Vec<Io>) {
        let bag = crate::upkeep::id_of(&c.bag_hash, &sealed_bag_address(&space, "writers"));
        let r = Reading {
            space,
            follow: true,
            epochs,
            writing: None,
            writers,
            tables: tables.iter().map(|t| table_name(&space, t)).collect(),
            account: None,
            directory: None,
            retire_of: None,
            dropped: Vec::new(),
            ever: Vec::new(),
            retiring: Vec::new(),
            stands: Vec::new(),
            jobs: Vec::new(),
            waiting: Vec::new(),
            bag: Some(bag),
            bag_read: false,
            bag_listed: Vec::new(),
            devices_lack: Vec::new(),
            card_named: Vec::new(),
            cards_read: Vec::new(),
            cards_no_inbox: Vec::new(),
            departed_asked: false,
            departed_caps: BTreeMap::new(),
            resolving: Vec::new(),
            writer_dids: Vec::new(),
            beekem: Vec::new(),
            superseded: Vec::new(),
            data_keys: Vec::new(),
            beekem_values: Vec::new(),
            inbox_keys: Vec::new(),
            others_asked: Vec::new(),
            others: Vec::new(),
            card_contrib: Vec::new(),
            card_says: Vec::new(),
            bag_dids: Vec::new(),
            devices_unread: Vec::new(),
            feeds_unread: Vec::new(),
            cards_only: false,
            card_trees: Vec::new(),
            absent: Vec::new(),
            devices_absent: Vec::new(),
            read_by: Vec::new(),
        };
        (r, vec![Io::Get { id: bag, subscribe: true }])
    }

    /// A read of `tables` whose WRITERS are the DEVICES of the group's `members` (DIDs) — a page writes a space under
    /// its member key, one per device: each member's key log, then their card's `nodes`, checked against the log (as
    /// `directory.devices`). Then the writers bag, as `new`.
    pub fn of_members(c: &Codes, space: [u8; 32], epochs: BTreeMap<u64, [u8; 32]>, members: &[[u8; 32]], tables: &[&str]) -> (Reading, Vec<Io>) {
        let (mut r, _) = Reading::new(c, space, epochs, Vec::new(), tables);
        r.read_by = members.to_vec();
        let mut io = Vec::new();
        for did in members {
            let id = crate::upkeep::id_of(&c.idlog_hash, did);
            r.resolving.push((*did, None, id, None));
            io.push(Io::Get { id, subscribe: r.follow });
        }
        if members.is_empty() {
            io.push(Io::Get { id: r.bag.expect("set"), subscribe: r.follow });
        }
        (r, io)
    }

    /// A read of the ACCOUNT's OWN `tables` (short names) — `account`: the account's DID (its devices resolved as a
    /// member's, then each one's catalog), `names`: its names seed, `epochs`: the account's (`account_generations`).
    pub fn of_account(c: &Codes, account: [u8; 32], names: [u8; 32], data: [u8; 32], epochs: BTreeMap<u64, [u8; 32]>, tables: &[&str]) -> (Reading, Vec<Io>) {
        let (mut r, io) = Reading::of_members(c, account, epochs, &[account], &[]);
        r.account = Some(names);
        r.directory = Some(data);
        r.bag = None;
        r.tables = tables.iter().map(|t| t.to_string()).collect();
        (r, io)
    }
    /// …its WRITERS given (tests; a round that holds the devices already): their catalogs asked at once.
    pub fn of_account_writers(c: &Codes, account: [u8; 32], names: [u8; 32], epochs: BTreeMap<u64, [u8; 32]>, writers: Vec<[u8; 32]>, tables: &[&str]) -> (Reading, Vec<Io>) {
        let (mut r, _) = Reading::new(c, account, epochs, Vec::new(), &[]);
        r.account = Some(names);
        r.bag = None;
        r.tables = tables.iter().map(|t| t.to_string()).collect();
        for w in &writers {
            r.writer_dids.push((*w, craftworks_account::did(&account)));
        }
        r.writers = writers;
        let io = r.members_done(c);
        (r, io)
    }
    /// The ACCOUNT's DIRECTORY as this read got it (`Purpose::Directory`): its state, its tree's blocks and its rows —
    /// `None` not read whole (not there, or not opened).
    #[allow(clippy::type_complexity)]
    pub fn directory_held(&self) -> Option<(Vec<u8>, Vec<([u8; 32], Vec<u8>)>, BTreeMap<Vec<u8>, Vec<u8>>)> {
        let j = self.jobs.iter().find(|j| matches!(j.purpose, Purpose::Directory))?;
        Some((j.state.clone()?, j.blocks.clone(), j.rows.clone()??))
    }
    /// Whether a cards-only read was asked on top of this one (`cards_of`).
    pub fn cards_asked(&self) -> bool {
        self.cards_only
    }
    /// Whether this is a read of the ACCOUNT's own tables (`of_account`).
    pub fn is_account(&self) -> bool {
        self.account.is_some()
    }
    /// A table's FULL NAME in this read: a space's `x<id12>-<name>`; the account's, bare.
    pub fn tname(&self, name: &str) -> String {
        if self.account.is_some() { name.to_string() } else { table_name(&self.space, name) }
    }
    /// A table's KEY (by its full name): a space's `space_table_key`; the account's, its names seed's.
    pub fn table_key(&self, t: &str) -> [u8; 32] {
        match &self.account {
            Some(names) => identity::table_key(names, t, 0),
            None => identity::space_table_key(&self.space, t),
        }
    }
    fn found_by_name(&self, t: &str) -> bool {
        if self.account.is_some() { t == identity::CATALOG } else { by_name(&self.space, t) }
    }
    pub(crate) fn public(&self, t: &str) -> bool {
        self.account.is_none() && is_public(&self.space, t)
    }
    /// A table's LABEL (its tail's): found by its name, or its name blinded under its key.
    pub fn label_of(&self, t: &str) -> String {
        if self.found_by_name(t) || self.public(t) { t.to_string() } else { identity::blind_name(&self.table_key(t), t) }
    }

    /// The members whose devices are still being read (their decided-absent devices contracts: `devices_absent`).
    pub fn resolving_dids(&self) -> Vec<[u8; 32]> {
        self.resolving.iter().map(|r| r.0).collect()
    }

    /// THE CARDS OF `dids` read on top of this read (its tables kept): each one's key log, then its card — its BeeKEM
    /// member (`beekem`). Nothing else is asked (the node's keys round: only the accounts it has not learned yet, a few
    /// a round — fx 10-18: re-reading everyone the list ever named each round asked past the node's per-round cap).
    pub fn cards_of(&mut self, c: &Codes, dids: &[[u8; 32]]) -> Vec<Io> {
        self.cards_only = true;
        let mut io = Vec::new();
        for did in dids {
            let id = crate::upkeep::id_of(&c.idlog_hash, did);
            self.resolving.push((*did, None, id, None));
            io.push(Io::Get { id, subscribe: self.follow });
        }
        io
    }

    /// …and THE DEVICES of `dids` with their cards (`others`): whose a signature is. Read once, never followed — anyone can
    /// have themselves asked for.
    pub fn devices_of(&mut self, c: &Codes, dids: &[[u8; 32]]) -> Vec<Io> {
        self.others_asked.extend(dids);
        let io = self.cards_of(c, dids);
        io.into_iter().map(|x| if let Io::Get { id, .. } = x { Io::Get { id, subscribe: false } } else { x }).collect()
    }

    /// A member's key log, card or devices contract answered: their devices, once known; the bag once every member's are.
    /// Order (as `directory.devices`): the KEY LOG, then the CARD, then the DEVICES contract only where the card says
    /// the account has one (`devices`), or where nothing on the card counts — an absent contract is never searched for
    /// on every round.
    fn resolved(&mut self, c: &Codes, at: usize, state: Option<Vec<u8>>) -> Vec<Io> {
        let (did, log, _, card_creds) = self.resolving[at].clone();
        let other = self.others_asked.contains(&did);
        let follow = self.follow && !other;
        let Some(log_state) = log else {
            // Their KEY LOG: its head names their data key — their card's address.
            let Some(st) = state.filter(|st| craftworks_idlog_contract::read(&did, st).is_some()) else {
                // (A cards-only read: an account with no key log has no member to learn — said, never a short read.)
                if self.cards_only {
                    self.card_says.push(format!("{}: no key log", craftworks_account::did(&did)));
                } else if let craftworks_account::DevicesStep::Done { unread: Some(why), .. } = craftworks_account::devices_step(&did, None, None, None) {
                    self.devices_unread.push(format!("{}: {why}", craftworks_account::did(&did)));
                }
                self.resolving.remove(at);
                return self.members_done(c);
            };
            let log = craftworks_idlog_contract::read(&did, &st).expect("checked");
            let card = data::Open::new(c.tail, &log.head().data, "card").id_bytes();
            self.resolving[at] = (did, Some(st), card, None);
            return vec![Io::Get { id: card, subscribe: follow }];
        };
        let log = craftworks_idlog_contract::read(&did, &log_state).expect("checked when got");
        let dev = crate::upkeep::id_of(&c.devices_hash, &craftworks_devices_contract::params(&did, &c.idlog_hash));
        let name = craftworks_account::did(&did);
        // (Its DATA KEYS, as its key log names them: what a binding beside an add is verified against — #68.)
        if !self.data_keys.iter().any(|(d, _)| *d == name) {
            self.data_keys.push((name.clone(), craftworks_account::data_keys(&log)));
        }
        let found = match card_creds {
            None => {
                // Their CARD: its `nodes` (each credential checked against the key log), and whether it says the account
                // has a devices contract.
                let mut o = data::Open::new(c.tail, &log.head().data, "card");
                o.public = true;
                let state_was_none = state.is_none();
                let tree = self.card_trees.iter().position(|t| t.0 == did);
                // (Its tree's blocks ASKED and not all answered: an answer of the card itself again — a second frame, a
                // push — waits for them; concluding then read "still needs 1 block(s) after 0 fetched", 10-29, fz.)
                if tree.is_some_and(|k| !self.card_trees[k].3.is_empty()) {
                    return Vec::new();
                }
                let absorbed = state.as_ref().is_some_and(|st| o.absorb(st));
                if absorbed {
                    let id = o.id_bytes();
                    self.cards_read.retain(|(x, ..)| *x != id);
                    self.cards_read.push((id, o.params.clone(), o.seq()));
                }
                if let Some(k) = tree {
                    for (cid, st) in &self.card_trees[k].2 {
                        o.absorb_block(cid, st);
                    }
                }
                let opened = o.opened();
                // (What the reader made of it, said when the card does not read — 10-29: "its tree's blocks missing" with every
                // block answered: the step itself, never a guess.)
                let said_open = match (&opened, tree) {
                    (Ok(data::Step::Need(c)), Some(k)) => format!("still needs {} block(s) after {} fetched", c.len(), self.card_trees[k].2.len()),
                    (Ok(data::Step::Need(c)), None) => format!("needs {} block(s)", c.len()),
                    (Ok(data::Step::Keys(e)), _) => format!("needs the keys of {} epoch(s)", e.len()),
                    (Ok(data::Step::Ready(_)), _) => "ready".into(),
                    (Err(e), _) => format!("error: {e}"),
                };
                let rows = match (absorbed, opened) {
                    (true, Ok(data::Step::Ready(rows))) => Some(rows),
                    // ITS TREE's BLOCKS fetched, LEVEL BY LEVEL (`opened` names the next level once the one above is in —
                    // k87-three on 81eec94: fy's card flushed into a tree past one level, the node fetched one and read
                    // "still needs 1 block(s) after 1 fetched" for good, the space's list short). Only blocks not fetched
                    // yet are asked: a block fetched that did not take is a card that does not read, never asked again.
                    (true, Ok(data::Step::Need(cids))) if tree.is_none() || !one_level_cards() => {
                        let fetched = |cid: &[u8; 32]| tree.is_some_and(|k| self.card_trees[k].2.iter().any(|(x, _)| x == cid));
                        let want: Vec<([u8; 32], [u8; 32])> = cids.iter().filter(|cid| !fetched(cid)).filter_map(|cid| Some((block_id(&o, cid, &c.sealed_hash, &c.block_hash)?, *cid))).collect();
                        if !want.is_empty() {
                            let io = want.iter().map(|(id, _)| Io::Get { id: *id, subscribe: false }).collect();
                            match tree {
                                Some(k) => self.card_trees[k].3 = want,
                                None => self.card_trees.push((did, state.clone().expect("absorbed"), Vec::new(), want)),
                            }
                            return io;
                        }
                        None
                    }
                    _ => None,
                };
                let (creds, marked) = rows.as_ref().map(card_devices).unwrap_or_default();
                for k in rows.iter().flat_map(|r| r.keys()).filter(|k| k.starts_with(crate::history_round::ASK_ROW.as_bytes())) {
                    if !self.card_named.contains(k) {
                        self.card_named.push(k.clone());
                    }
                }
                // (Its CONTRIBUTIONS: a level group's members judged by them — `acts::lapsed`.)
                if let Some(r) = rows.as_ref() {
                    self.card_contrib.retain(|(d, _)| *d != name);
                    self.card_contrib.push((name.clone(), r.get(b"contrib".as_slice()).cloned()));
                }
                // (Its INBOX key: where a history answer to it is sealed — FOUNDATION (f).)
                self.cards_no_inbox.retain(|(d, ..)| *d != name);
                match rows.as_ref().map(|r| r.get(b"inbox".as_slice()).and_then(unhex32)) {
                    Some(Some(k)) => {
                        self.inbox_keys.retain(|(d, _)| *d != name);
                        self.inbox_keys.push((name.clone(), k));
                    }
                    // (Read whole, naming none: which copy, at which seq — `cards_no_inbox`.)
                    Some(None) => self.cards_no_inbox.push((name.clone(), o.id_bytes(), o.seq())),
                    None => {}
                }
                for (k, v) in rows.iter().flat_map(|r| r.iter()) {
                    if k.starts_with(b"beekem-was/") {
                        if let Ok(m) = craftworks_account::beekem_superseded(&did, &log, v) {
                            self.superseded.push((name.clone(), m.0, m.1));
                        }
                    }
                }
                match rows.as_ref().map(|r| r.get(b"beekem".as_slice())) {
                    // (`account::beekem_member`, the page's too.)
                    Some(Some(v)) => match craftworks_account::beekem_member(&did, &log.head().data, v) {
                        Ok(m) => {
                            self.beekem.push((name.clone(), m.0, m.1));
                            self.beekem_values.push((m.0, v.clone()));
                        }
                        Err(why) => self.card_says.push(format!("{}: {why}", name.get(12..20).unwrap_or(&name))),
                    },
                    Some(None) => self.card_says.push(format!("{}: no member on its card", name.get(12..20).unwrap_or(&name))),
                    None if self.cards_only => self.card_says.push(format!("{}: its card did not read ({})", name.get(12..20).unwrap_or(&name), if state_was_none { "not there" } else { "unopened" })),
                    // (The list's read too: WHICH way it did not read — 10-29, fz: a node's list read short on "their card
                    // not read" for 15 min, nothing saying whether the card was missing, its blocks, or sealed.)
                    None => self.card_says.push(format!("{}: its card did not read ({})", name.get(12..20).unwrap_or(&name), if state_was_none { "not there" } else if !absorbed { "its state did not take" } else if tree.is_some() { "its tree's blocks missing" } else { "unopened" }) + &format!(" — {said_open}")),
                }
                if self.cards_only && !other {
                    self.resolving.remove(at);
                    return self.members_done(c);
                }
                let card_read = rows.is_some();
                // THE ONE STEP (`account::devices_step`, the page's too): their devices contract asked when it must be.
                let step = craftworks_account::devices_step(&did, Some(&log), card_read.then_some((creds.as_slice(), marked)), None);
                if step == craftworks_account::DevicesStep::ReadDevices {
                    // (Listed by the card, and DECIDED ABSENT under this card's state before: not asked again — the
                    // step taken as asked, not there.)
                    let listing = listing_hash(state.as_deref());
                    if self.devices_absent.contains(&(did, dev, listing)) {
                        craftworks_account::devices_step(&did, Some(&log), Some((creds.as_slice(), marked)), Some(None))
                    } else {
                        self.resolving[at] = (did, Some(log_state), dev, Some((creds, card_read, marked, listing)));
                        return vec![Io::Get { id: dev, subscribe: follow }];
                    }
                } else {
                    step
                }
            }
            Some((creds, card_read, marked, listing)) => {
                // (Listed, NOT THERE: decided absent under the card's state — `upkeep` keeps it under the account.)
                if state.is_none() && !self.devices_absent.contains(&(did, dev, listing)) {
                    self.devices_absent.push((did, dev, listing));
                }
                // (EVIDENCE — the card names a credential the devices contract as read lacks: its copy read, `picture`.)
                let params = craftworks_devices_contract::params(&did, &c.idlog_hash);
                for e in state.as_deref().map(|st| craftworks_account::versioned::devices_lacking(&params, Some(st), &creds)).unwrap_or_default() {
                    if !self.devices_lack.iter().any(|(d, _, x)| *d == dev && *x == e) {
                        self.devices_lack.push((dev, params.clone(), e));
                    }
                }
                // (Every device it has had. THIS NODE's OWN ACCOUNT: `dropped` once the current are known.)
                if let Some(all) = state.as_deref().and_then(craftworks_devices_contract::decode) {
                    let had = craftworks_account::devices_ever(&did, &all);
                    if self.retire_of.as_deref() == Some(name.as_str()) {
                        self.dropped = had.clone();
                    }
                    self.ever.retain(|(d, _)| *d != name);
                    self.ever.push((name.clone(), had));
                }
                craftworks_account::devices_step(&did, Some(&log), card_read.then_some((creds.as_slice(), marked)), Some(state.as_deref().and_then(craftworks_devices_contract::decode).as_deref()))
            }
        };
        let craftworks_account::DevicesStep::Done { devices: found, unread } = found else { return Vec::new() };
        if other {
            // (Not read whole: not said — asked again another time.)
            if unread.is_none() {
                self.others.push((name, found));
            }
            self.resolving.remove(at);
            return self.members_done(c);
        }
        self.devices_unread.extend(unread.map(|u| format!("{name}: {u}")));
        if self.retire_of.as_deref() == Some(name.as_str()) {
            self.dropped.retain(|d| !found.contains(d));
        }
        for node in found {
            if !self.writers.contains(&node) {
                self.writers.push(node);
                self.writer_dids.push((node, name.clone()));
            }
        }
        self.resolving.remove(at);
        self.members_done(c)
    }
    fn members_done(&mut self, _c: &Codes) -> Vec<Io> {
        // (A cards-only read asks nothing more: its tables were read already.)
        if self.cards_only {
            return Vec::new();
        }
        // (THE ACCOUNT: no writers bag — each current device's catalog, by its name.)
        if self.account.is_some() {
            if !self.resolving.is_empty() || self.bag_read {
                return Vec::new();
            }
            self.bag_read = true;
            let cat = identity::CATALOG.to_string();
            // (Its DIRECTORY first: only the devices it lists made a catalog — `Purpose::Directory`.)
            if let Some(d) = self.directory {
                return self.ask(_c, d, &cat, cat.clone(), Purpose::Directory, None);
            }
            let mut io = Vec::new();
            // (A device whose member is no key has no feed: never asked — its address would not parse.)
            for w in self.writers.clone().into_iter().filter(|w| ed25519_dalek::VerifyingKey::from_bytes(w).is_ok()) {
                io.extend(self.ask(_c, w, &cat, cat.clone(), Purpose::Catalog { capped: None }, None));
            }
            return io;
        }
        if self.resolving.is_empty() {
            vec![Io::Get { id: self.bag.expect("set"), subscribe: self.follow }]
        } else {
            Vec::new()
        }
    }

    /// Whether this read's member holds a key at a BeeKEM GENERATION (the space is on BeeKEM, whatever its feeds said).
    /// No epoch of the space held at all — a space made after MLS (K8.6) before its tree's first generation.
    pub fn no_epochs(&self) -> bool {
        self.epochs.is_empty()
    }
    pub fn holds_generation(&self) -> bool {
        self.epochs.keys().any(|e| *e >= craftworks_groups::FIRST_GENERATION)
    }

    /// (Tests: each job said — table, owner, rows read — for a traced seed.)
    #[cfg(test)]
    pub(crate) fn jobs_said(&self) -> String {
        self.jobs
            .iter()
            .map(|j| format!("{}:{}={}", j.table.rsplit('-').next().unwrap_or(""), hex(&j.owner[..4]), match &j.rows { None => "out".to_string(), Some(None) => "NONE".into(), Some(Some(r)) => r.len().to_string() }))
            .collect::<Vec<_>>()
            .join(" ")
    }
    /// Done: every tail asked read to its end.
    pub fn done(&self) -> bool {
        self.resolving.is_empty() && self.bag_read && self.waiting.is_empty() && self.jobs.iter().all(|j| j.rows.is_some())
    }

    /// THE WRITERS BAG IS TAKEN ONLY ONCE THIS READ ASKS IT — its members' devices read (`members_done`): whom it lists
    /// is read by those devices (`account::table_writers`). An answer of the same bag before (another round's ask: every
    /// round that wants an answer is given it, `upkeep::replied`) is not this read's. (G2c sim, join seed 48, 11-28: a
    /// round run again at once took the bag another round had asked while its members' key logs were still out, knew no
    /// writer, asked no catalog, and ended having read NO FEED — the owner's key operations "empty", the space judged not
    /// migrated, the newcomer never given the generation.)
    fn bag_due(&self) -> bool {
        !self.bag_read && self.resolving.is_empty()
    }
    /// Whether this read waits on contract `id`.
    pub fn wants(&self, id: &[u8; 32]) -> bool {
        self.bag == Some(*id) && self.bag_due() || self.waiting.iter().any(|(w, _, _)| w == id) || self.resolving.iter().any(|(_, _, w, _)| w == id) || self.card_trees.iter().any(|t| t.3.iter().any(|(w, _)| w == id))
    }

    /// A tail opened as its job says: its keys, its state, its blocks.
    fn open(&self, c: &Codes, j: &Job) -> data::Open {
        let mut o = data::Open::new(c.tail, &j.owner, &j.label);
        if j.public {
            o.public = true;
        } else {
            o.set_table_key(self.table_key(&j.table));
            for (e, s) in &self.epochs {
                o.epoch_key(*e, Some(identity::epoch_table_key(s, &j.table)), false);
            }
        }
        if let Some(st) = &j.state {
            o.absorb(st);
        }
        for (cid, st) in &j.blocks {
            o.absorb_block(cid, st);
        }
        o
    }

    /// A job's tail read on as far as it goes: its rows, or the blocks to GET next.
    fn advance(&mut self, c: &Codes, i: usize) -> Vec<Io> {
        if self.jobs[i].purpose == Purpose::Stand {
            self.jobs[i].rows = Some(Some(BTreeMap::new()));
            return self.finished(c, i);
        }
        let mut o = self.open(c, &self.jobs[i]);
        for _ in 0..4 {
            match o.opened() {
                Ok(data::Step::Ready(rows)) => {
                    self.jobs[i].rows = Some(Some(rows));
                    self.jobs[i].unread = o.unreadable();
                    return self.finished(c, i);
                }
                Ok(data::Step::Need(cids)) => {
                    let mut io = Vec::new();
                    for cid in cids {
                        let Some(id) = block_id(&o, &cid, &c.sealed_hash, &c.block_hash) else { continue };
                        if !self.waiting.iter().any(|(w, _, _)| *w == id) {
                            self.waiting.push((id, i, Some(cid)));
                            io.push(Io::Get { id, subscribe: false });
                        }
                    }
                    if io.is_empty() && !self.waiting.iter().any(|(_, j, _)| *j == i) {
                        return self.fail(c, i, "its tree names blocks it cannot place");
                    }
                    return io;
                }
                // Every epoch held was given: one it still asks for is one this member never had.
                Ok(data::Step::Keys(es)) => {
                    for e in es {
                        o.epoch_key(e, None, false);
                    }
                }
                Err(why) => return self.fail(c, i, &why),
            }
        }
        self.fail(c, i, "it asks for keys this member does not hold")
    }

    fn fail(&mut self, c: &Codes, i: usize, why: &str) -> Vec<Io> {
        let j = &self.jobs[i];
        self.feeds_unread.push((j.table.clone(), format!("{}…: {why}", &hex(&j.owner)[..12])));
        self.jobs[i].rows = Some(None);
        self.finished(c, i)
    }

    /// A job read to its end: a catalog names the feeds to read; `departed`, the departed writers to read.
    fn finished(&mut self, c: &Codes, i: usize) -> Vec<Io> {
        let j = self.jobs[i].clone();
        if matches!(j.purpose, Purpose::Directory) && !matches!(&j.rows, Some(Some(_))) && j.state.is_none() {
            // (Not there: the account's own tables cannot be found — never read whole.)
            self.feeds_unread.push((j.table.clone(), "the account's directory is not there".into()));
            return Vec::new();
        }
        let Some(Some(rows)) = &j.rows else { return Vec::new() };
        match &j.purpose {
            Purpose::Directory => {
                // EACH CURRENT DEVICE IT LISTS (`node:<member hex>`, storage.js `listInDirectory`): its catalog, listed by
                // this directory's state.
                let by = Some(listing_hash(j.state.as_deref()));
                let cat = identity::CATALOG.to_string();
                let mut io = Vec::new();
                for w in self.writers.clone() {
                    if !rows.contains_key(format!("node:{}", hex(&w)).as_bytes()) {
                        continue;
                    }
                    io.extend(self.ask(c, w, &cat, cat.clone(), Purpose::Catalog { capped: None }, by));
                }
                io
            }
            Purpose::Catalog { capped } => {
                // A catalog's own rows, merged alone: each table it lists, and where it is.
                let listed = data_rows(&j.owner, rows);
                let mut io = Vec::new();
                for t in self.tables.clone() {
                    let cap = match capped {
                        Some(caps) => match caps.get(&t) {
                            Some(cap) => Some(*cap),
                            None => continue,
                        },
                        None => None,
                    };
                    let Some(v) = listed.get(t.as_bytes()) else { continue };
                    // (`data::catalog_place`, the page's too.)
                    let place = data::catalog_place(v);
                    if place == data::Place::None {
                        continue; // listed, never made
                    }
                    let label = if place == data::Place::Blinded && !self.found_by_name(&t) { identity::blind_name(&self.table_key(&t), &t) } else { t.clone() };
                    io.extend(self.ask(c, j.owner, &t, label, Purpose::Feed { cap }, Some(listing_hash(j.state.as_deref()))));
                }
                // (A PUT-OUT DEVICE WHOSE RECORD IS SHORT: every other feed it lists, for where it stands.)
                if self.stands.contains(&j.owner) {
                    for (t, label) in self.listed_feeds(&listed) {
                        io.extend(self.ask(c, j.owner, &t, label, Purpose::Stand, None));
                    }
                }
                if capped.is_none() {
                    io.extend(self.retire_due(c));
                }
                io
            }
            Purpose::Retired => {
                // EVERY FEED IT LISTS (storage.js `headsOf`: the catalog's rows but its own `~here`), each counted for no
                // row — read only for where it stands.
                let listed = data_rows(&j.owner, rows);
                let by = Some(listing_hash(j.state.as_deref()));
                let mut io = Vec::new();
                for (t, label) in self.listed_feeds(&listed) {
                    io.extend(self.ask(c, j.owner, &t, label, Purpose::Feed { cap: Some(0) }, by));
                }
                io
            }
            Purpose::Stand => Vec::new(),
            Purpose::Feed { .. } => {
                // `departed` read from EVERY writer's feed of it (each remover writes theirs), then its writers read.
                let name = table_name(&self.space, "departed");
                if j.table == name && self.departed_due() {
                    self.departed_asked = true;
                    return self.departed(c);
                }
                Vec::new()
            }
        }
    }
    /// EVERY FEED OF THIS SPACE a catalog's rows list as made: `(table, its tail's label)`.
    fn listed_feeds(&self, listed: &BTreeMap<Vec<u8>, Vec<u8>>) -> Vec<(String, String)> {
        let mut out = Vec::new();
        for (k, v) in listed {
            let Ok(t) = String::from_utf8(k.clone()) else { continue };
            if t == "~here" || !t.starts_with(&table_name(&self.space, "")) {
                continue;
            }
            let place = data::catalog_place(v);
            if place == data::Place::None {
                continue;
            }
            let label = if place == data::Place::Blinded && !self.found_by_name(&t) { identity::blind_name(&self.table_key(&t), &t) } else { t.clone() };
            out.push((t, label));
        }
        out
    }
    /// WHERE EVERY FEED OF A PUT-OUT DEVICE STANDS (`stands`): `(table → its state's seq, how many it lists were not
    /// there)` — a row's sequence is its step's, so none it holds is above it. Its catalog's own among them: what says
    /// the record is WHOLE (`keys_round::record_short`). `None`: its catalog did not read.
    pub fn stand_of(&self, c: &Codes, device: &[u8; 32]) -> Option<(BTreeMap<String, u64>, usize)> {
        let cat = table_name(&self.space, "tables");
        if !self.jobs.iter().any(|j| j.owner == *device && j.table == cat && matches!(&j.rows, Some(Some(_)))) {
            return None;
        }
        let (mut heads, mut gone) = (BTreeMap::new(), 0);
        for j in self.jobs.iter().filter(|j| j.owner == *device) {
            match self.open(c, j).seq() {
                0 => gone += 1,
                n => {
                    heads.insert(j.table.clone(), n);
                }
            }
        }
        Some((heads, gone))
    }
    /// `departed` read from every writer's feed of it (none asked: no writer lists one), every current writer's catalog
    /// read: the departed writers may be asked.
    fn departed_due(&self) -> bool {
        let name = table_name(&self.space, "departed");
        !self.departed_asked
            && self.account.is_none()
            && self.bag_read
            && self.resolving.is_empty()
            && self.jobs.iter().filter(|x| x.table == name).all(|x| x.rows.is_some())
            && !self.waiting.iter().any(|(_, w, _)| self.jobs[*w].table == name)
            && self.jobs.iter().filter(|x| matches!(x.purpose, Purpose::Catalog { capped: None })).all(|x| x.rows.is_some())
    }
    /// A DROPPED DEVICE's departed record is owed (G2c 4a, `retire_of`) and no `departed` feed to finish on: once every
    /// current writer's catalog is read, the departed step taken here (its dropped devices asked there).
    fn retire_due(&mut self, c: &Codes) -> Vec<Io> {
        if self.dropped.is_empty() || !self.departed_due() {
            return Vec::new();
        }
        self.departed_asked = true;
        self.departed(c)
    }
    /// WHERE EACH DROPPED DEVICE OF THIS NODE's ACCOUNT STANDS (`retire_of`): `(device, table → its last seq)` for each one
    /// read as `retiring` — `None` while any of its catalog or feeds is still out (a record from a part read would cap
    /// it short).
    pub fn retired_heads(&self) -> Option<Vec<([u8; 32], BTreeMap<String, u64>)>> {
        if self.retiring.iter().any(|n| self.jobs.iter().any(|j| j.owner == *n && j.rows.is_none())) || self.retiring.iter().any(|n| self.waiting.iter().any(|(_, i, _)| self.jobs[*i].owner == *n)) {
            return None;
        }
        Some(self.retiring.iter().map(|n| (*n, self.heads_of(n))).collect())
    }

    /// DEPARTED writers (rows `<node hex>` → `{ heads: { table: last seq } }`): each one not of the roster, its catalog
    /// read, its feeds of the wanted tables up to their caps.
    fn departed(&mut self, c: &Codes) -> Vec<Io> {
        let name = table_name(&self.space, "departed");
        let feeds: Vec<([u8; 32], BTreeMap<Vec<u8>, Vec<u8>>)> =
            self.jobs.iter().filter(|j| j.table == name).filter_map(|j| Some((j.owner, j.rows.clone()??))).collect();
        let merged = merge(&feeds, &BTreeMap::new());
        // WHO WROTE — the one map (`craftworks_account::writers`, the page's too): the current devices as resolved, and
        // each DEPARTED writer → its DID, capped where it stood. Its feeds read up to there, its rows its author's.
        let mut by_did: BTreeMap<String, Vec<[u8; 32]>> = BTreeMap::new();
        for (n, d) in &self.writer_dids {
            by_did.entry(d.clone()).or_default().push(*n);
        }
        let members: Vec<(String, Vec<[u8; 32]>)> = by_did.into_iter().collect();
        // (The table's current rows, then each writer's own: `account::departed_row`.)
        let rows: Vec<craftworks_account::Departed> = merged
            .into_iter()
            .chain(feeds.into_iter().flat_map(|f| merge(&[f], &BTreeMap::new())))
            .filter_map(|(k, row)| Some(craftworks_account::Departed { node: String::from_utf8(k).ok()?, value: String::from_utf8(row.value).ok()?, by: Some(row.id.0) }))
            .collect();
        let mut io = Vec::new();
        // (THIS ACCOUNT's OWN DROPPED DEVICE recorded by nobody but itself: not recorded yet — `retiring`, below.)
        let recorded: std::collections::BTreeSet<[u8; 32]> = rows.iter().filter_map(|d| Some((unhex32(&d.node)?, d.by?))).filter(|(n, by)| n != by).map(|(n, _)| n).collect();
        for w in craftworks_account::writers(&members, &rows, &self.ever) {
            let Some(caps) = w.caps else { continue };
            if self.dropped.contains(&w.node) && !recorded.contains(&w.node) {
                continue;
            }
            // (Its caps kept: every feed of this writer read to there — `rows`.)
            self.departed_caps.insert(w.node, caps.clone().into_iter().collect());
            if !self.writers.contains(&w.node) {
                self.writer_dids.push((w.node, w.did.clone()));
            }
            let cat = table_name(&self.space, "tables");
            io.extend(self.ask(c, w.node, &cat, cat.clone(), Purpose::Catalog { capped: Some(caps) }, None));
        }
        // THIS NODE's ACCOUNT's DROPPED DEVICES no departed row caps yet (`retire_of`): each one the writers bag lists —
        // a catalog there — read for where it stands (`Purpose::Retired`).
        #[cfg(test)]
        let retire = !NO_RETIRE_READ.with(|f| f.get());
        #[cfg(not(test))]
        let retire = true;
        for n in self.dropped.clone() {
            if !retire || self.departed_caps.contains_key(&n) || self.writers.contains(&n) || !self.bag_listed.contains(&n) || self.retiring.contains(&n) || ed25519_dalek::VerifyingKey::from_bytes(&n).is_err() {
                continue;
            }
            self.retiring.push(n);
            let cat = table_name(&self.space, "tables");
            io.extend(self.ask(c, n, &cat, cat.clone(), Purpose::Retired, None));
        }
        io
    }

    /// A tail asked for (once) — not where it is remembered ABSENT under the listing that names it now (`absent`).
    fn ask(&mut self, _c: &Codes, owner: [u8; 32], table: &str, label: String, purpose: Purpose, listed_by: Option<[u8; 32]>) -> Vec<Io> {
        if self.jobs.iter().any(|j| j.owner == owner && j.label == label) {
            return Vec::new();
        }
        let public = self.public(table);
        self.jobs.push(Job { owner, table: table.to_string(), label, public, purpose, state: None, blocks: Vec::new(), rows: None, listed_by, unread: 0 });
        let i = self.jobs.len() - 1;
        let id = data::Open::new(_c.tail, &owner, &self.jobs[i].label).id_bytes();
        if listed_by.is_some_and(|l| self.absent.contains(&(id, l))) {
            self.jobs[i].rows = Some(None);
            return Vec::new();
        }
        self.waiting.push((id, i, None));
        crate::door::worth([id], feed_worth(table));
        vec![Io::Get { id, subscribe: self.follows(i) }]
    }

    /// WHETHER job `i`'s tail is FOLLOWED (a subscription) — this read follows (`follow`), and the tail is one that can
    /// still move what this node decides. NEVER a PAST one — read, never a subscription slot (freenet 0.2.146: 256 a
    /// delegate, none given back): a DEPARTED writer's capped catalog and feeds (`Catalog { capped }`, `Feed { cap }` —
    /// read only up to their caps), a DROPPED device's read for where it stood (`Retired`), the `keys-history` bridge
    /// (the epochs before the tree: read whole once, then crossed; `table_name`'s `x<space>-keys-history`).
    fn follows(&self, i: usize) -> bool {
        #[cfg(test)]
        if NO_PAST.with(|f| f.get()) {
            return self.follow;
        }
        let j = &self.jobs[i];
        let past = matches!(j.purpose, Purpose::Catalog { capped: Some(_) } | Purpose::Feed { cap: Some(_) } | Purpose::Retired | Purpose::Stand) || j.table.ends_with("-keys-history");
        self.follow && !past
    }

    /// THE TAILS THIS READ TOOK FOR ABSENT FROM AN EARLIER DECISION (`absent`, `ask`) that `signed` says this identity
    /// has signed a step of SINCE: that decision let go and each asked again (what goes out). A decision of absent is
    /// "nobody made it"; this identity's own step made it, and no change of the listing says so (G2c 4a, sim
    /// first-salt-kick seed 94: C's node listed its `files` feed, its round gave way before the feed's first step, a
    /// later round read the feed listed and not there and DECIDED IT ABSENT — the identity had signed no step of it yet;
    /// the node then PUT the first salt, and every later read took the feed for absent under the same listing: the salt
    /// written five times, read back never, the removal's salt never made).
    pub fn signed_since_absent(&mut self, tail_code: &[u8], earlier: usize, signed: impl Fn(&[u8]) -> bool) -> Vec<Io> {
        let mut io = Vec::new();
        for i in 0..self.jobs.len() {
            let Some(l) = self.jobs[i].listed_by else { continue };
            if !matches!(self.jobs[i].rows, Some(None)) {
                continue;
            }
            let mut o = data::Open::new(tail_code, &self.jobs[i].owner, &self.jobs[i].label);
            o.public = self.jobs[i].public;
            let id = o.id_bytes();
            if !self.absent[..earlier.min(self.absent.len())].contains(&(id, l)) || self.waiting.iter().any(|(w, _, _)| *w == id) || !signed(&o.params) {
                continue;
            }
            self.absent.retain(|(x, _)| *x != id);
            self.jobs[i].rows = None;
            self.waiting.push((id, i, None));
            crate::door::worth([id], feed_worth(&self.jobs[i].table));
            io.push(Io::Get { id, subscribe: self.follows(i) });
        }
        io
    }

    /// An ANSWER: the bag (its writers' catalogs asked), a tail (read on), or a block (read on).
    pub fn got(&mut self, c: &Codes, id: [u8; 32], state: Option<Vec<u8>>) -> Vec<Io> {
        // A block of a member's CARD: once all are in, the card read again with them.
        if let Some(k) = self.card_trees.iter().position(|t| t.3.iter().any(|(w, _)| *w == id)) {
            let t = &mut self.card_trees[k];
            let at = t.3.iter().position(|(w, _)| *w == id).expect("found");
            let (_, cid) = t.3.remove(at);
            match state {
                Some(st) => t.2.push((cid, st)),
                // (WHICH block, by its contract: followed across the nodes' logs — 10-29, fz: a card's tree blocks missing
                // every round for 15 min, nothing naming them.)
                None => {
                    let who = craftworks_account::did(&t.0);
                    self.card_says.push(format!("{}: card block {} not found", who.get(12..20).unwrap_or(&who), id.iter().map(|b| format!("{b:02x}")).collect::<String>()));
                }
            }
            if !t.3.is_empty() {
                return Vec::new();
            }
            let (did, card) = (t.0, t.1.clone());
            let Some(at) = self.resolving.iter().position(|(d, l, _, cr)| *d == did && l.is_some() && cr.is_none()) else { return Vec::new() };
            return self.resolved(c, at, Some(card));
        }
        if let Some(at) = self.resolving.iter().position(|(_, _, w, _)| *w == id) {
            return self.resolved(c, at, state);
        }
        if self.bag == Some(id) && self.bag_due() {
            self.bag_read = true;
            // The bag: whom it lists, and the OPEN list's public tables. An entry that does not open here names no one
            // here: skipped (`account::table_writers`).
            let (mut listed, mut named) = (BTreeSet::new(), Vec::<([u8; 32], String)>::new());
            if let Some(st) = &state {
                let address = sealed_bag_address(&self.space, "writers");
                for p in craftworks_bag_contract::read(&address, st).unwrap_or_default() {
                    let Some(v) = open_bag_item(&self.space, &self.epochs, "writers", craftworks_bag_contract::payload(&p)) else { continue };
                    let Some(w) = v["w"].as_str().and_then(unhex32) else { continue };
                    listed.insert(w);
                    if let Some(d) = v["did"].as_str().filter(|d| !self.bag_dids.iter().any(|x| x == d)) {
                        self.bag_dids.push(d.to_string());
                    }
                    named.extend(v["pub"].as_str().map(|t| (w, t.to_string())));
                }
            }
            self.bag_listed = listed.iter().copied().collect();
            let cat = table_name(&self.space, "tables");
            let by_bag = Some(listing_hash(state.as_deref()));
            let mut io = Vec::new();
            let mut wanted = self.tables.clone();
            // `departed` read alongside, for the departed writers' feeds.
            let departed = table_name(&self.space, "departed");
            if !wanted.contains(&departed) {
                wanted.push(departed);
                self.tables = wanted;
            }
            // THE WRITERS (`account::table_writers`, the page's too): their catalogs; a public table also by the open list.
            let members = craftworks_account::table_writers(&self.writers, &listed, &[], false, &[0; 32]);
            for w in &members {
                io.extend(self.ask(c, *w, &cat, cat.clone(), Purpose::Catalog { capped: None }, by_bag));
            }
            let space = self.space;
            for t in self.tables.clone().into_iter().filter(|t| is_public(&space, t)) {
                let by_list: Vec<[u8; 32]> = named.iter().filter(|(_, n)| *n == t).map(|(w, _)| *w).collect();
                for w in craftworks_account::table_writers(&[], &listed, &by_list, true, &[0; 32]).into_iter().filter(|w| !members.contains(w)) {
                    io.extend(self.ask(c, w, &t, t.clone(), Purpose::Feed { cap: None }, by_bag));
                }
            }
            return io;
        }
        let Some(at) = self.waiting.iter().position(|(w, _, _)| *w == id) else { return Vec::new() };
        let (_, i, block) = self.waiting.remove(at);
        match (block, state) {
            (None, Some(st)) => self.jobs[i].state = Some(st),
            (None, None) => {
                self.jobs[i].rows = Some(None);
                if let Some(l) = self.jobs[i].listed_by {
                    if !self.absent.contains(&(id, l)) {
                        self.absent.push((id, l));
                    }
                }
                return self.retire_due(c);
            }
            (Some(cid), Some(st)) => self.jobs[i].blocks.push((cid, st)),
            (Some(_), None) => {
                // A block not there: the tail cannot be read whole (a page would repair it from parity).
                if !self.waiting.iter().any(|(_, j, _)| *j == i) {
                    return self.fail(c, i, "a block of its tree is missing");
                }
                return Vec::new();
            }
        }
        if self.waiting.iter().any(|(_, j, _)| *j == i) {
            return Vec::new(); // more of its blocks still coming
        }
        self.advance(c, i)
    }

    /// A table's ROWS: its feeds merged (a departed writer's up to its cap). `name`: its short name.
    pub fn rows(&self, name: &str) -> BTreeMap<Vec<u8>, craftworks_feed::Row> {
        let (feeds, caps) = self.feeds_capped(name);
        merge(&feeds, &caps)
    }
    /// A table's rows, EACH WRITER's OWN: every feed by itself (a departed writer's up to its cap), nobody's row standing
    /// in for another's under its key — an act is its writer's word (`gov::Row`).
    pub fn rows_each(&self, name: &str) -> Vec<(Vec<u8>, craftworks_feed::Row)> {
        let (feeds, caps) = self.feeds_capped(name);
        feeds.into_iter().flat_map(|f| merge(&[f], &caps)).collect()
    }
    /// WHERE THE DEVICES NAMED BY A TABLE's ROWS STOOD (`device`: the device a row's key names), each by the row that says it
    /// (`account::departed_row`): the row's value. ANOTHER ACCOUNT's word alone: these are written on by this node as its own.
    pub fn stood(&self, name: &str, device: &dyn Fn(&str) -> Option<[u8; 32]>) -> BTreeMap<[u8; 32], Vec<u8>> {
        let rows: Vec<craftworks_account::Departed> = self
            .rows(name)
            .into_iter()
            .chain(self.rows_each(name))
            .filter(|(k, row)| {
                let whose = |n: &[u8; 32]| self.writer_dids.iter().find(|(x, _)| x == n).map(|(_, d)| d.as_str());
                let said = serde_json::from_slice::<serde_json::Value>(&row.value).ok();
                let did = said.as_ref().and_then(|v| v["did"].as_str());
                std::str::from_utf8(k).ok().and_then(device) != Some(row.id.0) && whose(&row.id.0).is_none_or(|w| Some(w) != did)
            })
            .filter_map(|(k, row)| Some(craftworks_account::Departed { node: hex(&device(std::str::from_utf8(&k).ok()?)?), value: String::from_utf8(row.value).ok()?, by: Some(row.id.0) }))
            .collect();
        let mut by_did: BTreeMap<String, Vec<[u8; 32]>> = BTreeMap::new();
        for (n, d) in &self.writer_dids {
            by_did.entry(d.clone()).or_default().push(*n);
        }
        let members: Vec<(String, Vec<[u8; 32]>)> = by_did.into_iter().collect();
        let nodes: std::collections::BTreeSet<[u8; 32]> = rows.iter().filter_map(|d| unhex32(&d.node)).collect();
        nodes.into_iter().filter_map(|n| craftworks_account::departed_row(&n, &members, &rows, &self.ever).map(|(i, ..)| (n, rows[i].value.clone().into_bytes()))).collect()
    }
    fn feeds_capped(&self, name: &str) -> (Vec<Feed>, BTreeMap<[u8; 32], u64>) {
        let t = self.tname(name);
        let mut caps = BTreeMap::new();
        let feeds: Vec<Feed> = self
            .jobs
            .iter()
            .filter(|j| j.table == t)
            .filter_map(|j| {
                if let Purpose::Feed { cap: Some(cap) } = j.purpose {
                    caps.insert(j.owner, cap);
                }
                Some((j.owner, j.rows.clone()??))
            })
            .collect();
        // (A DEPARTED writer's feed capped however it was asked — `departed_caps`.)
        for (node, by_table) in &self.departed_caps {
            if let Some(cap) = by_table.get(&t) {
                caps.entry(*node).or_insert(*cap);
            }
        }
        (feeds, caps)
    }

    /// Whether every feed of a table this read asked was read to its end — opened, or not there (`false`: one is there
    /// but did not open here: sealed with a key this node does not hold yet, or still on its way).
    pub fn table_whole(&self, name: &str) -> bool {
        let t = self.tname(name);
        self.jobs.iter().filter(|j| j.table == t).all(|j| matches!(&j.rows, Some(Some(_))) || (j.rows.is_some() && j.state.is_none()))
    }
    /// Whether EVERY feed of a table this read asked was read WHOLE — opened with every row (none sealed under a key not
    /// held), or not there — and none failed to read (`feeds_unread`): what a row's ABSENCE is judged on (G2c 4a, a
    /// space's first salt: a feed not opened may hold one).
    pub fn table_read_whole(&self, name: &str) -> bool {
        let t = self.tname(name);
        // (…its catalogs too: a writer whose catalog did not read may list the table there.)
        let cat = self.tname("tables");
        !self.feeds_unread.iter().any(|(x, _)| *x == t || *x == cat) && self.jobs.iter().filter(|j| j.table == t).all(|j| (matches!(&j.rows, Some(Some(_))) && j.unread == 0) || (j.rows.is_some() && j.state.is_none()))
    }
    /// Whether `owner`'s feed of a table was read WHOLE here — opened with every row (none sealed under a key not held),
    /// or not there.
    pub fn own_whole(&self, owner: &[u8; 32], name: &str) -> bool {
        let t = self.tname(name);
        self.jobs.iter().filter(|j| j.owner == *owner && j.table == t).all(|j| (matches!(&j.rows, Some(Some(_))) && j.unread == 0) || (j.rows.is_some() && j.state.is_none()))
    }
    /// Whether this read asks a table at all (`tables` it was begun with).
    pub fn asks(&self, name: &str) -> bool {
        let t = self.tname(name);
        self.tables.iter().any(|x| *x == t)
    }

    /// EVERY TAIL READ, by its contract id, with the seq of the state it was read at (`picture`: a tail read behind a
    /// state this node read before makes the picture short).
    pub fn seqs(&self, tail_code: &[u8]) -> Vec<([u8; 32], u64)> {
        self.jobs
            .iter()
            .filter_map(|j| {
                let st = j.state.as_ref()?;
                let mut o = craftworks_data::Open::new(tail_code, &j.owner, &j.label);
                o.public = j.public;
                o.absorb(st).then(|| (o.id_bytes(), o.seq()))
            })
            .collect()
    }

    /// The tails read of the tables an OPERATION or an ACT lives in (`-pub-keyops`, `-acts`, `-pub-acts`: what a
    /// standing picture's missing predecessor, a placement or a listing, is written in) and the CATALOGS that list them
    /// (`-tables`: a step there may list the very feed that holds it — sim kick seed 13, B "not in the tree yet" holding
    /// A's catalog one step behind), each with the seq read (`versioned::next`, G2c 3c/3d.7: the speculative next-step
    /// read narrowed to them — live k90 on 85a5de0, 9 copy GETs of every feed read, files' and others' with no later
    /// step, every one a miss). (`SIM_V_PROBE_ALL`, tests only: every tail, as on 85a5de0 — to measure the narrowing.)
    pub fn seqs_judged(&self, tail_code: &[u8]) -> Vec<([u8; 32], u64)> {
        #[cfg(test)]
        if std::env::var("SIM_V_PROBE_ALL").is_ok() {
            return self.seqs(tail_code);
        }
        self.jobs
            .iter()
            .filter(|j| ["-pub-keyops", "-acts", "-pub-acts", "-tables"].iter().any(|t| j.table.ends_with(t)))
            .filter_map(|j| {
                let st = j.state.as_ref()?;
                let mut o = craftworks_data::Open::new(tail_code, &j.owner, &j.label);
                o.public = j.public;
                o.absorb(st).then(|| (o.id_bytes(), o.seq()))
            })
            .collect()
    }

    /// EVIDENCE OF A FEED BEHIND (FOUNDATION "VERSIONED COPIES"; the one rule, `craftworks_feed::named_behind`, the
    /// page's too): per table, a version in any feed read naming a step of another writer's feed past the state that
    /// feed was read at — `(its contract id, params, the seq read, the seq named)`.
    pub fn named_behind(&self, tail_code: &[u8]) -> Vec<([u8; 32], Vec<u8>, u64, u64)> {
        let mut out = Vec::new();
        let mut tables: Vec<&String> = self.jobs.iter().filter(|j| matches!(j.purpose, Purpose::Feed { .. })).map(|j| &j.table).collect();
        tables.sort();
        tables.dedup();
        for t in tables {
            let mut feeds = Vec::new();
            let mut opens = Vec::new();
            for j in self.jobs.iter().filter(|j| j.table == *t && matches!(j.purpose, Purpose::Feed { .. })) {
                let (Some(st), Some(Some(rows))) = (&j.state, &j.rows) else { continue };
                let mut o = craftworks_data::Open::new(tail_code, &j.owner, &j.label);
                o.public = j.public;
                if !o.absorb(st) {
                    continue;
                }
                feeds.push((j.owner, rows, o.seq()));
                opens.push((j.owner, o.id_bytes(), o.params.clone(), o.seq()));
            }
            for (w, named) in craftworks_feed::named_behind(&feeds) {
                if let Some((_, id, params, seq)) = opens.iter().find(|(o, ..)| *o == w) {
                    out.push((*id, params.clone(), *seq, named));
                }
            }
        }
        out
    }

    /// THE WRITERS BAG this read asked (its contract id, and its params as a set — `account::versioned::Kind::Writers`:
    /// its address ‖ the space) and the MEMBER DEVICES it does not list (none before it is read): each a writer whose
    /// feeds this read did not ask — it never wrote here, or the bag's copy here is behind (VERSIONED COPIES, G2c 3c/3d.7).
    pub fn writers_bag_lacks(&self) -> Option<([u8; 32], Vec<u8>, Vec<[u8; 32]>)> {
        let id = self.bag.filter(|_| self.bag_read)?;
        let params = [&sealed_bag_address(&self.space, "writers")[..], &self.space[..]].concat();
        Some((id, params, self.writers.iter().filter(|w| !self.bag_listed.contains(w)).copied().collect()))
    }

    /// The PARAMS of a tail this read asked for, by its contract id (`None`: not one of its tails).
    pub fn params_of(&self, tail_code: &[u8], id: &[u8; 32]) -> Option<Vec<u8>> {
        self.jobs.iter().find_map(|j| {
            let mut o = craftworks_data::Open::new(tail_code, &j.owner, &j.label);
            o.public = j.public;
            (o.id_bytes() == *id).then(|| o.params.clone())
        })
    }

    /// THE SPACE's FEEDS OF `tables` as read here: each one's owner, contract id, params and seq (`keys_round::feeds_again`,
    /// `list_again`).
    pub fn feeds_of(&self, tail_code: &[u8], tables: &[&str]) -> Vec<([u8; 32], [u8; 32], Vec<u8>, u64)> {
        let names: Vec<String> = tables.iter().map(|t| table_name(&self.space, t)).collect();
        self.jobs
            .iter()
            .filter(|j| names.contains(&j.table))
            .filter_map(|j| {
                let mut o = craftworks_data::Open::new(tail_code, &j.owner, &j.label);
                o.public = j.public;
                o.absorb(j.state.as_ref()?).then(|| (j.owner, o.id_bytes(), o.params.clone(), o.seq()))
            })
            .collect()
    }

    /// `owner`'s TAILS READ (its own feeds, a node's — `picture`): each one's contract id, params, and the seq of the state
    /// it was read at.
    pub fn own_steps(&self, tail_code: &[u8], owner: &[u8; 32]) -> Vec<([u8; 32], Vec<u8>, u64)> {
        self.jobs
            .iter()
            .filter(|j| j.owner == *owner)
            .filter_map(|j| {
                let mut o = craftworks_data::Open::new(tail_code, &j.owner, &j.label);
                o.public = j.public;
                // (READ NOT THERE — answered absent: at seq 0. A feed this identity signed a first step of and the read
                // finds absent is behind that step, never "nothing there" — G2c 3b, k68-erase on fy: B's node entered by
                // itself into a feed it made, read it absent, and wrote its entry again 22 times, refused WouldFork.)
                match j.state.as_ref() {
                    Some(st) => o.absorb(st).then(|| (o.id_bytes(), o.params.clone(), o.seq())),
                    // (Its KEY OPERATIONS' feed only: there a write past the step drops operations others build on —
                    // a departed feed read absent is the round's own first write still on its way, owed until taken:
                    // judged behind, its departures were never written — sim deep-card seeds 615/727, I-g.)
                    None => (j.rows.is_some() && j.table.ends_with("-pub-keyops")).then(|| (o.id_bytes(), o.params.clone(), 0)),
                }
            })
            .collect()
    }

    /// WHERE `owner`'s FEEDS STAND as this read holds them (moderation.js `storage.headsOf`, the departed's caps): each
    /// table's full name → the highest row seq of its feed (a version's: `feed::seq_of`). A feed with no row: none.
    pub fn heads_of(&self, owner: &[u8; 32]) -> BTreeMap<String, u64> {
        let mut out = BTreeMap::new();
        for j in self.jobs.iter().filter(|j| j.owner == *owner && matches!(j.purpose, Purpose::Feed { .. })) {
            let Some(Some(rows)) = &j.rows else { continue };
            if let Some(top) = rows.values().filter_map(|v| craftworks_feed::seq_of(v)).max() {
                out.insert(j.table.clone(), top);
            }
        }
        out
    }

    /// A writer's tail of a table (`name`: short — `tables` its catalog), as read: its state (`None`: not there) and its
    /// tree's blocks — what a write from upkeep goes on from. `None`: never asked.
    pub fn own(&self, owner: &[u8; 32], name: &str) -> Option<(Option<Vec<u8>>, Vec<([u8; 32], Vec<u8>)>)> {
        let t = self.tname(name);
        self.jobs.iter().find(|j| j.owner == *owner && j.table == t).map(|j| (j.state.clone(), j.blocks.clone()))
    }

    /// A writer's tail of a table WRITTEN since (its new state, its tree's blocks): what the next write goes on from.
    /// Its rows read again from what it holds (its tree's blocks are all held: it was just written here).
    pub fn took_own(&mut self, c: &Codes, owner: &[u8; 32], name: &str, label: &str, state: Vec<u8>, blocks: Vec<([u8; 32], Vec<u8>)>) {
        let t = self.tname(name);
        let i = match self.jobs.iter().position(|j| j.owner == *owner && j.table == t) {
            Some(i) => {
                self.jobs[i].state = Some(state);
                self.jobs[i].blocks = blocks;
                i
            }
            None => {
                self.jobs.push(Job {
                owner: *owner,
                table: t.clone(),
                label: label.to_string(),
                public: self.public(&t),
                purpose: Purpose::Feed { cap: None },
                state: Some(state),
                blocks,
                rows: None,
                listed_by: None,
                unread: 0,
                });
                self.jobs.len() - 1
            }
        };
        let mut o = self.open(c, &self.jobs[i]);
        self.jobs[i].rows = Some(match o.opened() {
            Ok(data::Step::Ready(rows)) => Some(rows),
            _ => None,
        });
        self.jobs[i].unread = o.unreadable();
    }

    /// A writer's feed of a table that was asked and did NOT read (sealed with a key not held, broken).
    pub fn own_unreadable(&self, owner: &[u8; 32], name: &str) -> bool {
        let t = self.tname(name);
        self.jobs.iter().any(|j| j.owner == *owner && j.table == t && j.state.is_some() && matches!(j.rows, Some(None)))
    }

    /// The members' devices found (writer key, the DID's text).
    pub fn writer_dids(&self) -> &[([u8; 32], String)] {
        &self.writer_dids
    }
    pub fn space(&self) -> [u8; 32] {
        self.space
    }
    pub fn epochs(&self) -> &BTreeMap<u64, [u8; 32]> {
        &self.epochs
    }
}

/// A feed's rows merged alone (its catalog: each table it lists, as plain bytes).
fn data_rows(owner: &[u8; 32], rows: &BTreeMap<Vec<u8>, Vec<u8>>) -> BTreeMap<Vec<u8>, Vec<u8>> {
    craftworks_feed::merge(&[(*owner, rows)]).into_iter().map(|(k, r)| (k, r.value)).collect()
}

#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (G2c 4a): no dropped device of this node's account read — moderation.js `retire` the only
    /// recorder of one, as before.
    pub(crate) static NO_RETIRE_READ: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// FEEDS MERGED, each up to its cap (a version's sequence is in its envelope).
/// One writer's feed of a table: `(its key, its rows as stored)`.
type Feed = ([u8; 32], BTreeMap<Vec<u8>, Vec<u8>>);
fn merge(feeds: &[Feed], caps: &BTreeMap<[u8; 32], u64>) -> BTreeMap<Vec<u8>, craftworks_feed::Row> {
    let capped: Vec<([u8; 32], BTreeMap<Vec<u8>, Vec<u8>>)> = feeds
        .iter()
        .map(|(w, rows)| match caps.get(w) {
            Some(cap) => (*w, rows.iter().filter(|(_, v)| craftworks_feed::within_cap(v, *cap)).map(|(k, v)| (k.clone(), v.clone())).collect()),
            None => (*w, rows.clone()),
        })
        .collect();
    let refs: Vec<([u8; 32], &BTreeMap<Vec<u8>, Vec<u8>>)> = capped.iter().map(|(w, r)| (*w, r)).collect();
    craftworks_feed::merge(&refs)
}
