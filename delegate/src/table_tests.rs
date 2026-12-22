//! A SPACE TABLE READ against a scripted network built with the real pieces (`data` tails sealed with epoch keys, a
//! flushed tree in Sealed contracts, `feed` versions, a writers bag sealed AES-GCM): the merge comes out as a page's.

use super::table::{self, Codes, Reading};
use super::upkeep::{self, Io};
use craftworks_data as data;
use craftworks_identity as identity;
use ed25519_dalek::{Signer, SigningKey};
use std::collections::{BTreeMap, HashMap};

const TAIL: &[u8] = b"the tail contract's code";
const BAG: &[u8] = b"the bag contract's code";
const SEALED: &[u8] = b"the sealed contract's code";
const BLOCK: &[u8] = b"the block contract's code";
const IDLOG: &[u8] = b"the key log contract's code";
const DEVICES: &[u8] = b"the devices contract's code";
const SPACE: [u8; 32] = [0x5A; 32];

fn codes() -> Codes<'static> {
    Codes { tail: TAIL, bag_hash: contract_keys::code_hash(BAG), sealed_hash: contract_keys::code_hash(SEALED), block_hash: contract_keys::code_hash(BLOCK), idlog_hash: contract_keys::code_hash(IDLOG), devices_hash: contract_keys::code_hash(DEVICES) }
}

/// The network: contract id → state.
#[derive(Default, Clone)]
struct Net(HashMap<[u8; 32], Vec<u8>>);

/// A writer's FEED of a space table, as a page writes it: sealed with the table's key and the newest epoch's.
struct Feed {
    key: SigningKey,
    o: data::Open,
}
impl Feed {
    fn new(key: &SigningKey, table: &str, label: &str, epochs: &[(u64, [u8; 32])]) -> Feed {
        let mut o = data::Open::new(TAIL, &key.verifying_key().to_bytes(), label);
        o.set_table_key(identity::space_table_key(&SPACE, table));
        for (e, s) in epochs {
            o.epoch_key(*e, Some(identity::epoch_table_key(s, table)), true);
        }
        Feed { key: key.clone(), o }
    }
    fn sign(&self, seq: u64, hash: [u8; 32]) -> [u8; 64] {
        let p = craftec_register_contract::wire::Params::parse(&self.o.params).unwrap();
        self.key.sign(&p.signed_message(false, seq, &hash)).to_bytes()
    }
    /// A row as a VERSION (replacing `after`), written and on the network. Its id.
    fn put(&mut self, net: &mut Net, k: &str, v: &str, after: Option<craftworks_feed::Id>) -> craftworks_feed::Id {
        let id = (self.key.verifying_key().to_bytes(), self.o.writer.seq() + 1);
        let env = craftworks_feed::envelope(id, after, Some(v.as_bytes()));
        let (seq, h) = self.o.prepare_row(k.as_bytes(), &env).unwrap();
        self.o.commit(self.sign(seq, h)).unwrap();
        net.0.insert(self.o.id_bytes(), self.o.state());
        id
    }
    /// Its rows FLUSHED into its tree: the blocks put in their Sealed contracts first.
    fn flush(&mut self, net: &mut Net) {
        let Ok(data::Step::Ready(f)) = self.o.flush() else { panic!("a flush of held rows is ready") };
        let ak = f.address_key.expect("a sealed tree");
        for (cid, state) in &f.blocks {
            net.0.insert(upkeep::id_of(&contract_keys::code_hash(SEALED), &data::block_address(&ak, cid)), state.clone());
        }
        self.o.commit(self.sign(f.seq, f.hash)).unwrap();
        net.0.insert(self.o.id_bytes(), self.o.state());
    }
}

fn writer(n: u8) -> SigningKey {
    SigningKey::from_bytes(&[n; 32])
}
fn pubkey(k: &SigningKey) -> [u8; 32] {
    k.verifying_key().to_bytes()
}
/// A writer's catalog listing `tables` (blinded).
fn catalog(net: &mut Net, k: &SigningKey, epochs: &[(u64, [u8; 32])], tables: &[&str]) {
    let cat = table::table_name(&SPACE, "tables");
    let mut f = Feed::new(k, &cat, &cat, epochs);
    for t in tables {
        f.put(net, &table::table_name(&SPACE, t), r#"{"at":1,"b":1}"#, None);
    }
}
fn blinded(name: &str) -> String {
    let t = table::table_name(&SPACE, name);
    identity::blind_name(&identity::space_table_key(&SPACE, &t), &t)
}
/// The writers bag: each writer listed, sealed with epoch 0's key.
fn writers_bag(net: &mut Net, s0: &[u8; 32], ws: &[[u8; 32]]) {
    use aes_gcm::aead::{Aead, KeyInit};
    let address = table::sealed_bag_address(&SPACE, "writers");
    let key = identity::epoch_table_key(s0, "bag-writers");
    let cipher = aes_gcm::Aes256Gcm::new_from_slice(&key).unwrap();
    let items: Vec<Vec<u8>> = ws
        .iter()
        .enumerate()
        .map(|(i, w)| {
            let nonce = [i as u8; 12];
            let ct = cipher.encrypt(aes_gcm::Nonce::from_slice(&nonce), serde_json::json!({ "w": table::hex(w) }).to_string().as_bytes()).unwrap();
            let item = [0u32.to_be_bytes().as_slice(), &nonce, &ct].concat();
            craftworks_bag_contract::grind(&address, &item)
        })
        .collect();
    net.0.insert(upkeep::id_of(&contract_keys::code_hash(BAG), &address), craftworks_bag_contract::encode(&address, &items));
}

/// Drive a read to its end against `net`; every GET made.
fn run(r: &mut Reading, first: Vec<Io>, net: &Net) -> Vec<[u8; 32]> {
    let c = codes();
    let mut asked = Vec::new();
    let mut todo = first;
    while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
        let Io::Get { id, .. } = io else { panic!("a read only GETs") };
        asked.push(id);
        todo.extend(r.got(&c, id, net.0.get(&id).cloned()));
    }
    asked
}

#[test]
fn a_space_table_reads_as_its_feeds_merged_departed_writers_capped() {
    let (s0, s1) = ([0x10; 32], [0x11; 32]);
    let epochs = [(0, s0), (1, s1)];
    let (a, b, c, d) = (writer(1), writer(2), writer(3), writer(4));
    let files = table::table_name(&SPACE, "files");
    let departed = table::table_name(&SPACE, "departed");
    let mut net = Net::default();
    // A: salt and f1, FLUSHED into a sealed tree; then f2 in its tail. The departed table: D's files feed capped at 1.
    catalog(&mut net, &a, &epochs, &["files", "departed"]);
    let mut fa = Feed::new(&a, &files, &blinded("files"), &epochs);
    fa.put(&mut net, "salt", "S", None);
    let f1 = fa.put(&mut net, "k/f1", "A's f1", None);
    fa.flush(&mut net);
    fa.put(&mut net, "k/f2", "A's f2", None);
    let mut da = Feed::new(&a, &departed, &blinded("departed"), &epochs);
    da.put(&mut net, &table::hex(&pubkey(&d)), &serde_json::json!({ "did": "did:craftec:D", "heads": { files.clone(): 1 } }).to_string(), None);
    // B: f3, and f1 again over A's version.
    catalog(&mut net, &b, &epochs, &["files"]);
    let mut fb = Feed::new(&b, &files, &blinded("files"), &epochs);
    fb.put(&mut net, "k/f3", "B's f3", None);
    fb.put(&mut net, "k/f1", "B's f1", Some(f1));
    // D, departed: d1 at seq 1 counts, d2 after its cap does not.
    catalog(&mut net, &d, &epochs, &["files"]);
    let mut fd = Feed::new(&d, &files, &blinded("files"), &epochs);
    fd.put(&mut net, "k/d1", "D's d1", None);
    fd.put(&mut net, "k/d2", "D's d2 (after it left)", None);
    // B removed E: its own departed row (a second remover's).
    let e = writer(5);
    catalog(&mut net, &b, &epochs, &["files", "departed"]);
    let mut db = Feed::new(&b, &departed, &blinded("departed"), &epochs);
    db.put(&mut net, &table::hex(&pubkey(&e)), &serde_json::json!({ "did": "did:craftec:E", "heads": { files.clone(): 1 } }).to_string(), None);
    catalog(&mut net, &e, &epochs, &["files"]);
    let mut fe = Feed::new(&e, &files, &blinded("files"), &epochs);
    fe.put(&mut net, "k/e1", "E's e1", None);
    // C: in the roster, never listed in the bag (never wrote here): its catalog is never asked.
    writers_bag(&mut net, &s0, &[pubkey(&a), pubkey(&b), pubkey(&d), pubkey(&e)]);

    let epochs_map: BTreeMap<u64, [u8; 32]> = epochs.into_iter().collect();
    let (mut r, first) = Reading::new(&codes(), SPACE, epochs_map, vec![pubkey(&a), pubkey(&b), pubkey(&c)], &["files"]);
    let asked = run(&mut r, first, &net);
    assert!(r.done(), "the read finished: {:?}", r.feeds_unread);

    let rows: BTreeMap<String, String> =
        r.rows("files").into_iter().map(|(k, v)| (String::from_utf8(k).unwrap(), String::from_utf8(v.value).unwrap())).collect();
    let want: BTreeMap<String, String> = [("salt", "S"), ("k/f1", "B's f1"), ("k/f2", "A's f2"), ("k/f3", "B's f3"), ("k/d1", "D's d1"), ("k/e1", "E's e1")]
        .into_iter()
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect();
    assert_eq!(rows, want, "notes: {:?}", r.feeds_unread);
    // THEIR ROWS ARE THEIR AUTHORS' (the one map, `craftworks_account::writers`): a departed writer → its DID.
    assert!(r.writer_dids.contains(&(pubkey(&d), "did:craftec:D".to_string())), "a departed writer keeps its author");
    assert!(r.writer_dids.contains(&(pubkey(&e), "did:craftec:E".to_string())));
    // The tree was read (A's flushed rows are there) — and C, never listed, was never asked for.
    let c_catalog = data::Open::new(TAIL, &pubkey(&c), &table::table_name(&SPACE, "tables")).id_bytes();
    assert!(!asked.contains(&c_catalog), "a writer not in the bag is never asked");
    // A's rows before its flush came from its TREE: blocks were fetched from Sealed contracts.
    let sealed_ids: Vec<[u8; 32]> = net.0.keys().copied().filter(|id| asked.contains(id)).filter(|id| {
        ![fa.o.id_bytes(), fb.o.id_bytes(), fd.o.id_bytes(), da.o.id_bytes(), db.o.id_bytes(), fe.o.id_bytes()].contains(id)
            && *id != upkeep::id_of(&contract_keys::code_hash(BAG), &table::sealed_bag_address(&SPACE, "writers"))
            && ![1u8, 2, 4, 5].iter().any(|n| *id == data::Open::new(TAIL, &pubkey(&writer(*n)), &table::table_name(&SPACE, "tables")).id_bytes())
    }).collect();
    assert!(!sealed_ids.is_empty(), "the flushed tree's blocks were read");
}

/// NEVER A PAST TAIL FOLLOWED (P4 — subscriptions go to decision inputs; freenet 0.2.146 holds 256 a delegate and gives
/// none back): a FOLLOWING read subscribes a current writer's catalog and feeds, never a DEPARTED writer's capped catalog
/// and feeds (read only up to their caps) nor the `keys-history` bridge (the epochs before the tree, read once).
/// NEGATIVE CONTROL (`NO_PAST`, the read before): every one subscribed.
#[test]
fn a_following_read_never_subscribes_a_past_tail() {
    let s0 = [0x10; 32];
    let epochs = [(0, s0)];
    let (a, d) = (writer(1), writer(4));
    let (files, departed, history) = (table::table_name(&SPACE, "files"), table::table_name(&SPACE, "departed"), table::table_name(&SPACE, "keys-history"));
    let mut net = Net::default();
    catalog(&mut net, &a, &epochs, &["files", "departed", "keys-history"]);
    let mut fa = Feed::new(&a, &files, &blinded("files"), &epochs);
    fa.put(&mut net, "k/a1", "A's a1", None);
    let mut ka = Feed::new(&a, &history, &blinded("keys-history"), &epochs);
    ka.put(&mut net, "e0", "bridge", None);
    let mut da = Feed::new(&a, &departed, &blinded("departed"), &epochs);
    da.put(&mut net, &table::hex(&pubkey(&d)), &serde_json::json!({ "did": "did:craftec:D", "heads": { files.clone(): 1 } }).to_string(), None);
    catalog(&mut net, &d, &epochs, &["files"]);
    let mut fd = Feed::new(&d, &files, &blinded("files"), &epochs);
    fd.put(&mut net, "k/d1", "D's d1", None);
    writers_bag(&mut net, &s0, &[pubkey(&a), pubkey(&d)]);
    let d_catalog = data::Open::new(TAIL, &pubkey(&d), &table::table_name(&SPACE, "tables")).id_bytes();
    let run = |control: bool| {
        table::NO_PAST.with(|f| f.set(control));
        let c = codes();
        let (mut r, first) = Reading::new(&c, SPACE, epochs.into_iter().collect(), vec![pubkey(&a)], &["files", "keys-history"]);
        r.follow = true;
        let mut subs: HashMap<[u8; 32], bool> = HashMap::new();
        let mut todo = first.into_iter().map(|io| if let Io::Get { id, .. } = io { Io::Get { id, subscribe: true } } else { io }).collect::<Vec<_>>();
        while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
            let Io::Get { id, subscribe } = io else { panic!("a read only GETs") };
            subs.insert(id, subscribe);
            todo.extend(r.got(&c, id, net.0.get(&id).cloned()));
        }
        table::NO_PAST.with(|f| f.set(false));
        assert!(r.done(), "the read finished");
        [fa.o.id_bytes(), d_catalog, fd.o.id_bytes(), ka.o.id_bytes()].map(|id| subs.get(&id).copied())
    };
    assert_eq!(run(false), [Some(true), Some(false), Some(false), Some(false)], "a current feed followed; a departed writer's catalog and feed, and the bridge, read unfollowed");
    assert_eq!(run(true), [Some(true); 4], "negative control (`NO_PAST`): every one subscribed");
}

#[test]
fn without_the_epoch_a_feed_is_sealed_with_nothing_of_it_reads() {
    let (s0, s1) = ([0x10; 32], [0x11; 32]);
    let epochs = [(0, s0), (1, s1)];
    let a = writer(1);
    let files = table::table_name(&SPACE, "files");
    let mut net = Net::default();
    catalog(&mut net, &a, &epochs, &["files"]);
    let mut fa = Feed::new(&a, &files, &blinded("files"), &epochs);
    fa.put(&mut net, "k/f1", "sealed with epoch 1", None);
    writers_bag(&mut net, &s0, &[pubkey(&a)]);
    // A member holding epoch 0 only (removed before epoch 1): the catalog (epoch 1 too) does not read — nothing does.
    let only0: BTreeMap<u64, [u8; 32]> = [(0, s0)].into_iter().collect();
    let (mut r, first) = Reading::new(&codes(), SPACE, only0, vec![pubkey(&a)], &["files"]);
    run(&mut r, first, &net);
    assert!(r.done());
    assert!(r.rows("files").is_empty(), "nothing sealed with epoch 1 reads without it");
    // Control: with epoch 1, it reads.
    let all: BTreeMap<u64, [u8; 32]> = epochs.into_iter().collect();
    let (mut r, first) = Reading::new(&codes(), SPACE, all, vec![pubkey(&a)], &["files"]);
    run(&mut r, first, &net);
    assert_eq!(r.rows("files").len(), 1);
}

// ---- R4b: writing this member's own feed with no page open ----

use super::write::{self, Next};
use craftworks_identity::Request;

/// (The tests' one host: `testhost::Map`.)
use crate::testhost::Map as Secrets;
const SEED: [u8; 32] = [0x31; 32];
const DATA: [u8; 32] = [0xD1; 32];
/// A node holding a member (its data seed too); the member's public key.
fn node() -> (Secrets, [u8; 32]) {
    let mut h = Secrets::default();
    identity::serve(&mut h, Request::Provision { seed: SEED, did: [0x44; 32], pin: "246810".into(), data: DATA.to_vec() }, [9; 32]);
    (h, SigningKey::from_bytes(&SEED).verifying_key().to_bytes())
}
/// What a write sent, applied to the network: PUTs and UPDATEs as the tail's (or bag's, block's) whole state now.
fn apply(net: &mut Net, r: &Reading, sent: &write::Sent, me: &[u8; 32], name: &str) {
    for io in &sent.io {
        match io {
            Io::Put { code: upkeep::Code::Bag, params, state } => {
                net.0.insert(upkeep::id_of(&contract_keys::code_hash(BAG), params), state.clone());
            }
            Io::Put { code: upkeep::Code::Sealed, params, state } => {
                net.0.insert(upkeep::id_of(&contract_keys::code_hash(SEALED), params), state.clone());
            }
            _ => {}
        }
    }
    // The tail the step was for: as the write left it.
    for n in [name, "tables"] {
        if let Some((Some(st), _)) = r.own(me, n) {
            let label = if n == "tables" { table::table_name(&SPACE, "tables") } else { blinded(n) };
            net.0.insert(data::Open::new(TAIL, me, &label).id_bytes(), st);
        }
    }
}
fn read_files(net: &Net, writers: Vec<[u8; 32]>, epochs: &BTreeMap<u64, [u8; 32]>) -> (Reading, BTreeMap<String, String>) {
    let (mut r, first) = Reading::new(&codes(), SPACE, epochs.clone(), writers, &["files"]);
    run(&mut r, first, net);
    // (The generation written with: the identity's mark — here the newest, a clean tree's current one.)
    r.writing = epochs.keys().max().copied();
    let rows = r.rows("files").into_iter().map(|(k, v)| (String::from_utf8(k).unwrap(), String::from_utf8(v.value).unwrap())).collect();
    (r, rows)
}

/// Rows written into this member's own PUBLIC feed (`pub-keyops`) step by step, every answer applied (a public tree's
/// blocks in Block contracts by their ids): `(Block puts, Sealed puts, rows read back, the first refusal)`.
fn write_public(rows_each: usize, writes: usize) -> (usize, usize, usize, Option<String>) {
    let (mut h, member) = node();
    let me = SigningKey::from_bytes(&SEED).verifying_key().to_bytes();
    let epochs: BTreeMap<u64, [u8; 32]> = [(0, [0x10; 32])].into_iter().collect();
    let mut net = Net::default();
    let name = table::table_name(&SPACE, "pub-keyops");
    let read = |net: &Net| {
        let (mut r, first) = Reading::new(&codes(), SPACE, epochs.clone(), vec![me], &["pub-keyops"]);
        run(&mut r, first, net);
        r.writing = Some(0);
        r
    };
    let (mut blocks, mut sealed, mut refused) = (0, 0, None);
    let mut nonce = 0u8;
    for w in 0..writes {
        let rows: Vec<(Vec<u8>, Option<Vec<u8>>)> = (0..rows_each).map(|i| (format!("op{w:02}-{i:02}").into_bytes(), Some(b"an operation".to_vec()))).collect();
        let mut r = read(&net);
        let mut blocks_put = false;
        for _ in 0..8 {
            nonce = nonce.wrapping_add(1);
            let sent = match write::rows(&mut h, &member, &codes(), &mut r, "pub-keyops", &rows, [nonce; 12], blocks_put, true) {
                Ok(Next::More(s)) => s,
                Ok(Next::Done(s)) => {
                    apply_public(&mut net, &r, &s, &me, &name);
                    break;
                }
                Err(why) => {
                    refused.get_or_insert(why);
                    break;
                }
            };
            blocks += sent.io.iter().filter(|io| matches!(io, Io::Put { code: upkeep::Code::Block, .. })).count();
            sealed += sent.io.iter().filter(|io| matches!(io, Io::Put { code: upkeep::Code::Sealed, .. })).count();
            blocks_put = sent.blocks;
            apply_public(&mut net, &r, &sent, &me, &name);
        }
    }
    let r = read(&net);
    (blocks, sealed, r.rows("pub-keyops").len(), refused)
}
/// A public write's step applied: a bag's, a public block's (Block, by its id), the catalog's and the feed's tails.
fn apply_public(net: &mut Net, r: &Reading, sent: &write::Sent, me: &[u8; 32], name: &str) {
    for io in &sent.io {
        match io {
            Io::Put { code: upkeep::Code::Bag, params, state } => {
                net.0.insert(upkeep::id_of(&contract_keys::code_hash(BAG), params), state.clone());
            }
            Io::Put { code: upkeep::Code::Block, params, state } => {
                net.0.insert(upkeep::id_of(&contract_keys::code_hash(BLOCK), params), state.clone());
            }
            _ => {}
        }
    }
    for (n, label) in [("pub-keyops", name.to_string()), ("tables", table::table_name(&SPACE, "tables"))] {
        if let Some((Some(st), _)) = r.own(me, n) {
            net.0.insert(data::Open::new(TAIL, me, &label).id_bytes(), st);
        }
    }
}

/// G2c PHASE 2 (a): THE NODE FLUSHES ITS OWN PUBLIC FEED. Its `pub-keyops` with rows pending past the flush mark: the
/// flush's blocks PUT as Block contracts (a public tree, in the clear, by id — `data::Flush::placed`, the page's one
/// placing), then the step naming the root, then the rows; every row read back from tree and tail. Before: refused
/// "a space table's tree is sealed" (only the sealed placing was here) — the live node's own key operations with 32 rows
/// pending refused every write. CONTROL: under the mark, no flush at all.
#[test]
fn the_node_flushes_its_own_public_feed_into_block_contracts() {
    let (blocks, sealed, read, refused) = write_public(4, 3);
    assert_eq!((blocks, sealed, read, refused), (0, 0, 12, None), "control: 12 rows, under the flush mark — no flush");
    let (blocks, sealed, read, refused) = write_public(20, 2);
    assert_eq!(refused, None, "a public feed due a flush is written");
    assert!(blocks > 0, "its tree's blocks put as Block contracts");
    assert_eq!(sealed, 0, "never as Sealed: a public tree is in the clear");
    assert_eq!(read, 40, "every row read back (tree and tail)");
}

#[test]
fn upkeep_writes_its_own_feed_listing_it_first_when_new_and_flushes_when_due() {
    let (mut h, member) = node();
    // A page writes a space under its member key (one per device): upkeep the same.
    let me_key = SigningKey::from_bytes(&SEED);
    let me = me_key.verifying_key().to_bytes();
    assert_eq!(identity::upkeep_space_writer(&h, &member), Some(me));
    let epochs: BTreeMap<u64, [u8; 32]> = [(0, [0x10; 32]), (1, [0x11; 32])].into_iter().collect();
    let ep: Vec<(u64, [u8; 32])> = epochs.clone().into_iter().collect();
    let other = writer(2);
    let mut net = Net::default();
    // Another member's feed holds k/x; this member has written nothing here (no catalog, not in the bag).
    catalog(&mut net, &other, &ep, &["files"]);
    let mut fo = Feed::new(&other, &table::table_name(&SPACE, "files"), &blinded("files"), &ep);
    let x = fo.put(&mut net, "k/x", "theirs", None);
    writers_bag(&mut net, &[0x10; 32], &[pubkey(&other)]);
    let writers = vec![pubkey(&other), me];

    let rows = vec![(b"k/x".to_vec(), Some(b"mine over theirs".to_vec())), (b"k/y".to_vec(), Some(b"new".to_vec()))];
    // (No generation to write with — the feed writes nothing, never with the table's key: `the_node_writes_with_the_marked_generation_not_the_newest_held`.)
    // FIRST WRITE: listed first (the bag, its catalog), then the feed made.
    let (mut r, _) = read_files(&net, writers.clone(), &epochs);
    let Next::More(listing) = write::rows(&mut h, &member, &codes(), &mut r, "files", &rows, [1; 12], false, true).unwrap() else { panic!("listed first") };
    let (bp, bag) = listing.io.iter().find_map(|io| match io { Io::Put { code: upkeep::Code::Bag, params, state } => Some((params.clone(), state.clone())), _ => None }).expect("in the writers bag before its catalog");
    // READ BY ANY MEMBER, whatever epochs it holds — none here (10-16: sealed with epoch 0's key, a member without it
    // read nothing of what the node listed).
    let items = craftworks_bag_contract::read(&bp, &bag).expect("a bag state");
    let item = craftworks_bag_contract::payload(&items[0]);
    let w = table::open_bag_item(&SPACE, &Default::default(), "writers", item).expect("the writers item opens with no epoch held");
    assert_eq!(w["w"], table::hex(&me));
    apply(&mut net, &r, &listing, &me, "files");
    let Next::Done(sent) = write::rows(&mut h, &member, &codes(), &mut r, "files", &rows, [2; 12], false, true).unwrap() else { panic!("then the rows") };
    assert!(matches!(sent.io[0], Io::Put { code: upkeep::Code::Tail, .. }), "the feed made with a PUT");
    apply(&mut net, &r, &sent, &me, "files");
    let (_, got) = read_files(&net, writers.clone(), &epochs);
    assert_eq!(got.get("k/x").map(String::as_str), Some("mine over theirs"), "a version over the one current (theirs): {got:?}");
    assert_eq!(got.get("k/y").map(String::as_str), Some("new"));
    let _ = x;

    // MANY ROWS: past 32 waiting, a FLUSH first (its tree's blocks put), then the rows; all read back from the tree.
    let (mut r, _) = read_files(&net, writers.clone(), &epochs);
    let many: Vec<(Vec<u8>, Option<Vec<u8>>)> = (0..40).map(|i| (format!("k/m{i:02}").into_bytes(), Some(b"m".to_vec()))).collect();
    let mut flushed = false;
    let mut nonce = 3u8;
    for half in [&many[..20], &many[20..]] {
        // Called until its rows are written: each step answered before the next (a flush: its blocks, then its step).
        let mut blocks_put = false;
        for _ in 0..6 {
            nonce += 1;
            match write::rows(&mut h, &member, &codes(), &mut r, "files", half, [nonce; 12], blocks_put, true).unwrap() {
                Next::More(s) => {
                    flushed |= s.io.iter().any(|io| matches!(io, Io::Put { code: upkeep::Code::Sealed, .. }));
                    if s.blocks {
                        assert!(s.io.iter().all(|io| matches!(io, Io::Put { code: upkeep::Code::Sealed, .. })), "a flush's blocks alone first");
                    }
                    blocks_put = s.blocks;
                    apply(&mut net, &r, &s, &me, "files");
                }
                Next::Done(s) => {
                    apply(&mut net, &r, &s, &me, "files");
                    break;
                }
            }
        }
    }
    assert!(flushed, "a feed past 32 rows is flushed into its tree");
    let (_, got) = read_files(&net, writers.clone(), &epochs);
    assert_eq!(got.keys().filter(|k| k.starts_with("k/m")).count(), 40, "every row read back (tree and tail)");

    // A STEP SIGNED AND LOST (its write never landed): the next write goes past it as a whole state, not wedged.
    let (mut r, _) = read_files(&net, writers.clone(), &epochs);
    let lost = write::rows(&mut h, &member, &codes(), &mut r, "files", &[(b"k/lost".to_vec(), Some(b"never landed".to_vec()))], [40; 12], false, true).unwrap();
    assert!(matches!(lost, Next::Done(_)), "signed (and then lost: not applied to the network)");
    let (mut r, _) = read_files(&net, writers.clone(), &epochs);
    let Next::Done(past) = write::rows(&mut h, &member, &codes(), &mut r, "files", &[(b"k/after".to_vec(), Some(b"written past it".to_vec()))], [41; 12], false, true).unwrap() else {
        panic!("written")
    };
    assert!(matches!(past.io[0], Io::Put { code: upkeep::Code::Tail, .. }), "past the lost step: the whole state");
    apply(&mut net, &r, &past, &me, "files");
    let (_, got) = read_files(&net, writers.clone(), &epochs);
    assert_eq!(got.get("k/after").map(String::as_str), Some("written past it"));
    assert!(!got.contains_key("k/lost"));

    // THE FORK GUARD: a different step at a place already signed is refused (a page holding an older state).
    let (r2, _) = read_files(&net, writers, &epochs);
    let (Some(st), _) = r2.own(&me, "files").unwrap() else { panic!("its feed") };
    let mut o = data::Open::new(TAIL, &me, &blinded("files"));
    o.absorb(&st);
    let p = o.params.clone();
    let seq = o.writer.seq();
    assert!(identity::upkeep_sign_space(&mut h, &member, &p, seq, &[0xEE; 32]).is_err(), "never two different steps at one place");
}

// ---- R4c: what is due, and when a new salt is ----

use super::rekey;

#[test]
fn a_removals_rows_come_due_once_its_new_salt_is_written() {
    let (s0, s1) = ([0x10; 32], [0x11; 32]);
    let ep = [(0, s0), (1, s1)];
    let epochs: BTreeMap<u64, [u8; 32]> = ep.into_iter().collect();
    let (owner, gone) = (writer(1), writer(2));
    let (owner_did, gone_did) = ("did:craftec:owner".to_string(), "did:craftec:gone".to_string());
    let mut net = Net::default();
    catalog(&mut net, &owner, &ep, &["files", "acts"]);
    // The files table: salt 0, a row under it, a public row whose app reads members-only, an adopted row, one current.
    let mut f = Feed::new(&owner, &table::table_name(&SPACE, "files"), &blinded("files"), &ep);
    let salt0 = table::hex(&[0x55; 32]);
    f.put(&mut net, "salt", &serde_json::json!({ "s": salt0, "n": 0, "removals": 0 }).to_string(), None);
    let row = |n: i64, public: bool| serde_json::json!({ "key": "aa", "root": "bb", "n": n, "pub": public, "app": "drive", "at": 1 }).to_string();
    f.put(&mut net, "k/under0", &row(0, false), None);
    f.put(&mut net, "k/public", &row(-1, true), None);
    f.put(&mut net, "k/adopted", &row(-2, false), None);
    // The acts: the owner admits, then REMOVES the member.
    let mut acts = Feed::new(&owner, &table::table_name(&SPACE, "acts"), &blinded("acts"), &ep);
    acts.put(&mut net, "a1", &serde_json::json!({ "at": 10, "act": "added", "did": gone_did }).to_string(), None);
    writers_bag(&mut net, &s0, &[pubkey(&owner)]);
    let roster = vec![(pubkey(&owner), owner_did.clone()), (pubkey(&gone), gone_did.clone())];
    let read = |net: &Net| {
        let (mut r, first) = Reading::new(&codes(), SPACE, epochs.clone(), roster.iter().map(|(w, _)| *w).collect(), &["files", "acts", "pub-acts"]);
        run(&mut r, first, net);
        r
    };

    // No removal yet: only the adopted and the no-longer-public rows are due.
    let r = read(&net);
    let g = rekey::governance(&r, &roster, &owner_did, 100);
    let p = rekey::plan(&r, &g, &[owner_did.clone(), gone_did.clone()], &owner_did, 100);
    let mut ids: Vec<&str> = p.due.iter().map(|d| d.row.id.as_str()).collect();
    ids.sort();
    assert_eq!(ids, ["adopted", "public"]);

    // The REMOVAL counted by the acts — its new salt is the merged tree's (`rekey::canonical`, 12-20), not the acts':
    // nothing more due until the salt row moves; the rows due regardless — made public, adopted — due NOW.
    acts.put(&mut net, "a2", &serde_json::json!({ "at": 20, "act": "remove", "did": gone_did }).to_string(), None);
    let r = read(&net);
    let g = rekey::governance(&r, &roster, &owner_did, 100);
    let p = rekey::plan(&r, &g, &[owner_did.clone()], &owner_did, 100);
    let mut ids: Vec<&str> = p.due.iter().map(|d| d.row.id.as_str()).collect();
    ids.sort();
    assert_eq!(ids, ["adopted", "public"]);
    // The new salt written (salt 1, after 1 removal): the row under salt 0 comes due.
    f.put(&mut net, "salt/0", &salt0, None);
    f.put(&mut net, "salt", &serde_json::json!({ "s": table::hex(&[0x66; 32]), "n": 1, "removals": 1 }).to_string(), None);
    let r = read(&net);
    let p = rekey::plan(&r, &g, &[owner_did.clone()], &owner_did, 100);
    let mut ids: Vec<&str> = p.due.iter().map(|d| d.row.id.as_str()).collect();
    ids.sort();
    assert_eq!(ids, ["adopted", "public", "under0"]);
}

/// THE SALTS THE MERGED GRAPH GIVES (`rekey::canonical`, 12-20): from `salt/0` and each removal's generation, the same
/// rows whoever computes them — a table holding them is settled; a salt for a number made from another generation (a
/// node's local view: a removal's first key change before the merge) is written over; a removal whose generation is
/// not held here waits (trusted when the table is numbered for it); a salt numbered past this tree's count is never
/// taken back. And `stale`: a row keyed under a salt for the current number that LOST is due again (CONTROL
/// `LOSING_SALT_KEPT`: left under it).
#[test]
fn the_merged_graphs_salts_are_one_set_whoever_computes_them() {
    let s0 = [0x55; 32];
    let (g1, g2) = ([0x21; 32], [0x22; 32]);
    let row = |v: &str| craftworks_feed::Row { value: v.as_bytes().to_vec(), id: ([1; 32], 1) };
    let mut files: BTreeMap<Vec<u8>, craftworks_feed::Row> = BTreeMap::new();
    files.insert(b"salt/0".to_vec(), row(&table::hex(&s0)));
    files.insert(b"salt".to_vec(), row(&serde_json::json!({ "s": table::hex(&s0), "n": 0, "removals": 0 }).to_string()));
    let secrets = |n: u64| match n {
        5 => Some(g1),
        7 => Some(g2),
        _ => None,
    };
    let s1 = craftworks_rules::rekey::next_salt(&s0, 0, &g1);
    let s2 = craftworks_rules::rekey::next_salt(&s1, 1, &g2);
    // No removal: settled at salt 0.
    assert!(matches!(rekey::canonical(&files, &(0, vec![]), &secrets), rekey::Canon::Settled(Some(ref st)) if st.n == 0));
    // Two removals, their generations 5 and 7: salt/1, salt/2 and `salt` written — the same rows on any node.
    let rekey::Canon::Write(rows, now) = rekey::canonical(&files, &(2, vec![5, 7]), &secrets) else { panic!("a write") };
    assert_eq!((now.n, now.removals, now.s), (2, 2, s2));
    let keys: Vec<&[u8]> = rows.iter().map(|(k, _)| k.as_slice()).collect();
    assert_eq!(keys, [b"salt/1".as_slice(), b"salt/2", b"salt"]);
    assert_eq!(rows[0].1.as_deref(), Some(table::hex(&s1).as_bytes()));
    for (k, v) in &rows {
        files.insert(k.clone(), row(std::str::from_utf8(v.as_ref().unwrap()).unwrap()));
    }
    assert!(matches!(rekey::canonical(&files, &(2, vec![5, 7]), &secrets), rekey::Canon::Settled(Some(ref st)) if st.s == s2), "written: settled");
    // A LOCAL VIEW's salt for 1 (another generation — the removal's first key change before the merge): written over.
    let local = craftworks_rules::rekey::next_salt(&s0, 0, &[0x99; 32]);
    files.insert(b"salt/1".to_vec(), row(&table::hex(&local)));
    let rekey::Canon::Write(rows, _) = rekey::canonical(&files, &(2, vec![5, 7]), &secrets) else { panic!("the local salt written over") };
    assert_eq!(rows.iter().map(|(k, _)| k.as_slice()).collect::<Vec<_>>(), [b"salt/1".as_slice()]);
    files.insert(b"salt/1".to_vec(), row(&table::hex(&s1)));
    // This tree counting one removal, the table two (a removal not merged here yet): never taken back.
    assert!(matches!(rekey::canonical(&files, &(1, vec![5]), &secrets), rekey::Canon::Settled(Some(ref st)) if st.n == 2));
    // A generation not held here: trusted where the table is numbered for every removal, else waited on.
    assert!(matches!(rekey::canonical(&files, &(2, vec![5, 9]), &secrets), rekey::Canon::Settled(Some(ref st)) if st.n == 2));
    assert!(matches!(rekey::canonical(&files, &(3, vec![5, 7, 9]), &secrets), rekey::Canon::Wait(_)));
    // A removal no key change holds yet: waited on.
    assert!(matches!(rekey::canonical(&files, &(3, vec![5, 7]), &secrets), rekey::Canon::Wait(_)));

    // `stale`: a row numbered 2 keyed under the LOSING salt 2 — due; one under the merged salt 2 — not.
    let h = [0x42; 32];
    let losing = craftworks_rules::rekey::next_salt(&s1, 1, &[0x98; 32]);
    let key_row = |id: &str, s: &[u8; 32]| rekey::KeyRow { id: id.into(), v: serde_json::json!({ "key": table::hex(&files::content_key(&h, Some(s))), "h": table::hex(&h), "n": 2, "at": 3 }).as_object().unwrap().clone() };
    let mut ahead = key_row("ahead", &[0x97; 32]);
    ahead.v.insert("n".into(), serde_json::json!(3));
    let rows = [key_row("lost", &losing), key_row("won", &s2), ahead];
    let due: Vec<String> = rekey::stale(&files, &rows, &[]).into_iter().map(|d| d.row.id).collect();
    assert_eq!(due, ["lost"], "a row numbered past the salt read here left (its salt not merged here yet)");
    rekey::LOSING_SALT_KEPT.with(|f| f.set(true));
    let control = rekey::stale(&files, &rows, &[]);
    rekey::LOSING_SALT_KEPT.with(|f| f.set(false));
    assert!(control.is_empty(), "control: the row under the losing salt left there");
}

// ---- R4d: a file re-keyed ----

use super::recode::{self, End, Recode, Target};
use craftworks_files as files;

const PIECE: &[u8] = b"the piece contract's code";
fn piece_hash() -> [u8; 32] {
    contract_keys::code_hash(PIECE)
}
fn sha256(b: &[u8]) -> [u8; 32] {
    use sha2::Digest;
    sha2::Sha256::digest(b).into()
}
/// A file stored under `key` with `burn`: its pieces on the network; its root's hash.
fn store_file(net: &mut Net, key: &[u8; 32], content: &[u8], burn: &[u8; 32]) -> [u8; 32] {
    let plan = files::Plan::of(content.len() as u64);
    let mut stored = Vec::new();
    for g in 0..plan.gens {
        let (a, b) = plan.range(g);
        let mut listed = Vec::new();
        for (j, p) in files::encode(key, &plan, g, &content[a as usize..b as usize], files::EXTRA) {
            listed.push((j, p.hash()));
            net.0.insert(upkeep::id_of(&piece_hash(), &p.address), [&[2u8][..], burn, &p.state].concat());
        }
        stored.push(listed);
    }
    let (pieces, root) = files::index_hashed(key, &plan, &stored);
    for p in pieces {
        net.0.insert(upkeep::id_of(&piece_hash(), &p.address), [&[2u8][..], burn, &p.state].concat());
    }
    root
}
/// A piece as a reader takes it: live only.
fn live_piece(net: &Net, address: &[u8; 32]) -> Option<Vec<u8>> {
    let st = net.0.get(&upkeep::id_of(&piece_hash(), address))?;
    (st.first() == Some(&2) && st.len() > 33).then(|| st[33..].to_vec())
}
/// The file read back whole by a reader holding `key` and `root`.
fn read_file(net: &Net, key: &[u8; 32], root: &[u8; 32]) -> Option<Vec<u8>> {
    let r = files::Root::open(key, root, &live_piece(net, &files::hashed_address(key, root))?).ok()?;
    let plan = r.plan;
    let mut out = Vec::new();
    for (n, leaf) in r.children.iter().enumerate() {
        let gens = files::open_leaf(key, &plan, n as u64, leaf, &live_piece(net, &files::hashed_address(key, leaf))?).ok()?;
        for (i, listed) in gens.into_iter().enumerate() {
            let g = (n * files::GENS_PER_LEAF + i) as u64;
            let mut d = files::Decoder::new(key, &plan, g, listed.clone());
            for (j, _) in &listed {
                if let Some(st) = live_piece(net, &files::fragment_address(key, g, *j)) {
                    let _ = d.add(*j, &st);
                }
            }
            out.extend(d.plain().ok()?);
        }
    }
    Some(out)
}

#[test]
fn a_file_is_re_keyed_under_the_new_salt_read_whole_and_its_old_pieces_burned() {
    let content: Vec<u8> = (0..5 * 1024 * 1024 + 777u32).map(|i| (i.wrapping_mul(2654435761) >> 13) as u8).collect();
    let h = *blake3::hash(&content).as_bytes();
    let (s0, s1) = ([0x50; 32], [0x51; 32]);
    let old_key = files::content_key(&h, Some(&s0));
    let secret0 = recode::burn_secret(&s0, &old_key);
    let burn0 = sha256(&secret0);
    let mut net = Net::default();
    let root0 = store_file(&mut net, &old_key, &content, &burn0);
    // Some fragments lost (fewer than its spare ones): it still reads.
    for j in [0u8, 3, 7] {
        net.0.remove(&upkeep::id_of(&piece_hash(), &files::fragment_address(&old_key, 0, j)));
    }
    let row = serde_json::json!({ "key": table::hex(&old_key), "root": table::hex(&root0), "b": table::hex(&burn0),
        "x": table::hex(&secret0), "h": table::hex(&h), "n": 0, "pub": false, "app": "drive" }).to_string();

    let mut hs = Secrets::default();
    let (mut r, mut todo) = Recode::start(&piece_hash(), "f1", &row, &Target { salt: Some((s1, 1)) }).unwrap();
    assert!(!r.same());
    let mut gets = 0;
    while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
        match io {
            Io::Get { id, .. } => {
                gets += 1;
                todo.extend(r.got(&mut hs, &piece_hash(), id, net.0.get(&id).cloned()).unwrap());
            }
            Io::Put { code: upkeep::Code::Piece, params, state } => {
                let id = upkeep::id_of(&piece_hash(), &params);
                net.0.insert(id, state);
                todo.extend(r.put(&mut hs, &piece_hash(), id, true).unwrap());
            }
            other => panic!("a re-key only GETs and PUTs pieces: {other:?}"),
        }
    }
    let Some(End::Done { row: new_row, old }) = r.end() else { panic!("re-keyed") };
    let v: serde_json::Value = serde_json::from_str(&new_row).unwrap();
    let new_key = files::content_key(&h, Some(&s1));
    assert_eq!(v["key"].as_str(), Some(table::hex(&new_key).as_str()));
    assert_eq!(v["n"].as_i64(), Some(1));
    let new_root: [u8; 32] = (0..32).map(|i| u8::from_str_radix(&v["root"].as_str().unwrap()[2 * i..2 * i + 2], 16).unwrap()).collect::<Vec<_>>().try_into().unwrap();
    assert_eq!(read_file(&net, &new_key, &new_root).as_deref(), Some(content.as_slice()), "read whole under the new key ({gets} GETs)");
    assert_ne!(v["x"], serde_json::Value::String(table::hex(&secret0)), "a new burn secret");
    // Its fragments' secrets cleaned out of the node.
    assert!(hs.0.iter().all(|(k, v)| !k.starts_with(b"identity_upkeep/rekey/frag/") || v.is_empty()));

    // The OLD pieces BURNED with the secret its row kept: then the old reference reads nothing.
    let secret = r.burnable().expect("its old pieces were this space's");
    assert_eq!(secret, secret0);
    assert!(read_file(&net, &old_key, &root0).is_some(), "control: the old reference reads before the burn");
    for address in old {
        net.0.insert(upkeep::id_of(&piece_hash(), &address), recode::burned(&secret));
    }
    assert!(read_file(&net, &old_key, &root0).is_none(), "the old reference reads nothing once burned");
    assert_eq!(read_file(&net, &new_key, &new_root).as_deref(), Some(content.as_slice()), "the new one still reads");
}

#[test]
fn a_row_with_no_content_hash_is_left_to_a_page() {
    let row = serde_json::json!({ "key": table::hex(&[1; 32]), "root": table::hex(&[2; 32]), "n": -2 }).to_string();
    assert!(Recode::start(&piece_hash(), "f", &row, &Target { salt: Some(([3; 32], 1)) }).is_err());
}

// ---- R4e: the whole re-key round, with no page open ----

/// The network a round runs against: every contract's state, tails taking deltas as hosts do.
#[derive(Default)]
struct Host2 {
    net: Net,
    params: HashMap<[u8; 32], Vec<u8>>,
}
impl Host2 {
    fn seed_tail(&mut self, o: &data::Open) {
        self.params.insert(o.id_bytes(), o.params.clone());
        self.net.0.insert(o.id_bytes(), o.state());
    }
    /// One ask answered: GETs from the state held, PUTs and UPDATEs taken (a tail's delta applied by its contract).
    fn answer(&mut self, io: &Io) -> upkeep::Reply {
        use craftec_register_contract::wire::Params;
        match io {
            Io::Get { id, .. } => upkeep::Reply::Got { id: *id, state: self.net.0.get(id).cloned() },
            Io::Put { code, params, state } => {
                let code_bytes: &[u8] = match code {
                    upkeep::Code::Tail => TAIL,
                    upkeep::Code::Bag => BAG,
                    upkeep::Code::Sealed => SEALED,
                    upkeep::Code::Piece => PIECE,
                    upkeep::Code::Block => BLOCK,
                };
                let id = upkeep::id_of(&contract_keys::code_hash(code_bytes), params);
                if *code == upkeep::Code::Tail {
                    self.params.insert(id, params.clone());
                }
                // A bag merges what it holds with what is put (its items, ground): kept both.
                let st = if *code == upkeep::Code::Bag {
                    let mut items = self.net.0.get(&id).and_then(|s| craftworks_bag_contract::read(params, s)).unwrap_or_default();
                    items.extend(craftworks_bag_contract::read(params, state).unwrap_or_default());
                    craftworks_bag_contract::encode(params, &items)
                } else {
                    state.clone()
                };
                self.net.0.insert(id, st);
                upkeep::Reply::Put { id, ok: true }
            }
            Io::Update { id, delta } => {
                let p = Params::parse(&self.params[id]).unwrap();
                let held = self.net.0.get(id).and_then(|s| craftec_tail_contract::read(&self.params[id], s)).and_then(|(_, t)| t);
                let next = craftec_tail_contract::absorb(held.clone(), delta, &p);
                let ok = next.as_ref().map(|t| t.signed.seq) != held.as_ref().map(|t| t.signed.seq);
                if let Some(t) = next {
                    self.net.0.insert(*id, t.encode(&p.authority));
                }
                upkeep::Reply::Updated { id: *id, ok }
            }
        }
    }
}

/// What a round with no page open left: upkeep's secrets, the network, what it said, and the file it found (its content,
/// hash, old key and root).
struct AfterRound {
    h: Secrets,
    net: Net,
    said: Vec<String>,
    content: Vec<u8>,
    hsh: [u8; 32],
    old_key: [u8; 32],
    root0: [u8; 32],
    me: [u8; 32],
    ep: Vec<(u64, [u8; 32])>,
    /// Every contract the round asked for, in order.
    gets: Vec<[u8; 32]>,
    /// The GETs each answer sent out (one delegate run's).
    batches: Vec<Vec<[u8; 32]>>,
}
/// The space as the round finds it.
#[derive(Clone, Copy, PartialEq)]
enum Shape {
    /// A member removed: the salt and the file due here.
    Removal,
    /// A member removed and the file ALREADY RE-KEYED by another node (the salt after it, the row under it, the new
    /// pieces on the network): nothing due here.
    ReKeyedElsewhere,
    /// Nobody removed: the file as uploaded, under the first salt.
    Upload,
}
/// A member removed from a space with one file, then a re-key round woken with no page open — on a network where a
/// contract the delegate makes does (`creates`) or does not reach it.
fn round_after_a_removal(creates: bool) -> AfterRound {
    round_after_a_removal_with(creates, false)
}
/// …`strays`: before every answer, a STRAY of every kind (a contract no step asked for), checked to change no round (R2).
fn round_after_a_removal_with(creates: bool, strays: bool) -> AfterRound {
    round_after_a_removal_full(creates, strays, true)
}
/// …`clean`: the key tree found clean here at the generation written with, placing the owner alone (`clean_at` — the
/// keys round's record; false: none — the salt waits).
fn round_after_a_removal_full(creates: bool, strays: bool, clean: bool) -> AfterRound {
    round_of_shape(creates, strays, clean, Shape::Removal)
}
/// The world a re-key round finds: the node's secrets, the network, the file (its content, hash, old key and root), the
/// member's key and its epochs.
struct World {
    h: Secrets,
    n: Host2,
    content: Vec<u8>,
    hsh: [u8; 32],
    old_key: [u8; 32],
    root0: [u8; 32],
    me_key: SigningKey,
    ep: Vec<(u64, [u8; 32])>,
}
fn round_of_shape(creates: bool, strays: bool, clean: bool, shape: Shape) -> AfterRound {
    let World { mut h, mut n, content, hsh, old_key, root0, me_key, ep } = world_of_shape(creates, clean, shape);
    round_in(&mut h, &mut n, strays);
    let said = crate::testhost::said(&h);
    AfterRound { h, net: n.net, said, content, hsh, old_key, root0, me: me_key.verifying_key().to_bytes(), ep, gets: GETS.with(|g| g.take()), batches: BATCHES.with(|b| b.take()) }
}
thread_local! {
    static GETS: std::cell::RefCell<Vec<[u8; 32]>> = const { std::cell::RefCell::new(Vec::new()) };
    static BATCHES: std::cell::RefCell<Vec<Vec<[u8; 32]>>> = const { std::cell::RefCell::new(Vec::new()) };
}
fn world_of_shape(creates: bool, clean: bool, shape: Shape) -> World {
    use craftworks_identity::{Host, Mandate};
    upkeep::CREATES.with(|c| c.set(creates));
    // The member on this node: a real account (its DID, data seed), its MLS member, a space it owns.
    let entropy = [0x61; 16];
    let ev = craftworks_account::inception(&entropy).unwrap();
    let did = ev.id();
    let data_seed = craftworks_account::data_seed(&entropy).unwrap();
    let me_did = craftworks_account::did(&did);
    let mut h = Secrets::default();
    identity::serve(&mut h, Request::Provision { seed: SEED, did, pin: "246810".into(), data: data_seed.to_vec() }, [9; 32]);
    let member = SigningKey::from_bytes(&SEED).verifying_key().to_bytes();
    let mls_seed = identity::space_member_seed(&data_seed);
    let mls_pub = SigningKey::from_bytes(&mls_seed).verifying_key().to_bytes();
    // (Its first epoch's secret, kept by the identity — no MLS code, K8.6 6c; the mandate's `state` always empty.)
    let s0 = [0xE0; 32];
    let epoch = 0;
    assert!(identity::keep_epoch(&mut h, &member, Some(SPACE), epoch, &s0));
    let m = Mandate {
        space: SPACE, name: "Makers".into(), kind: "server".into(), owner: me_did.clone(), nonce: None, channel: "ch".into(), epoch, state: Vec::new(),
        group: None,
    };
    identity::upkeep_set_mandate(&mut h, &member, &me_did, &[m]);
    identity::upkeep_set_tick(&mut h, &member);
    if clean {
        crate::account_round::set_clean_at(&mut h, &member, &SPACE, epoch, vec![me_did.clone()]);
    }
    // (One removal, the key change holding it the generation written with: its keys round names the chain —
    // `keys_round::set_salt_chain`. Nobody removed: none.)
    if shape != Shape::Upload {
        crate::upkeep::keys_round::set_salt_chain(&mut h, &member, &SPACE, &(1, vec![epoch]));
    }
    h.set_secret(identity::UPKEEP_WAKEUPS, &30u64.to_le_bytes()); // the page last ticked long ago
    identity::upkeep_stir(&mut h, &[7; 32]);
    for (k, v) in [(identity::UPKEEP_TAIL, TAIL), (identity::UPKEEP_BAG, BAG), (identity::UPKEEP_SEALED, SEALED), (identity::UPKEEP_PIECE, PIECE)] {
        h.set_secret(k, v);
    }
    h.set_secret(identity::UPKEEP_BLOCK, &contract_keys::code_hash(BLOCK));
    h.set_secret(identity::UPKEEP_DEVICES, &contract_keys::code_hash(DEVICES));

    // The space as the network holds it: written by this member's own feeds (its space writer).
    // A page writes a space under its member (device) key: upkeep the same.
    let me_key = SigningKey::from_bytes(&SEED);
    let ep = [(epoch, s0)];
    let mut n = Host2::default();
    let cat = table::table_name(&SPACE, "tables");
    let mut c = Feed::new(&me_key, &cat, &cat, &ep);
    for t in ["files", "acts"] {
        c.put(&mut n.net, &table::table_name(&SPACE, t), r#"{"b":1}"#, None);
    }
    n.seed_tail(&c.o);
    // A file stored under salt 0, its row keeping the burn secret.
    let content: Vec<u8> = (0..FILE_SIZE.with(|s| s.get())).map(|i| (i.wrapping_mul(2654435761) >> 11) as u8).collect();
    let hsh = *blake3::hash(&content).as_bytes();
    let salt0 = [0x70; 32];
    let old_key = files::content_key(&hsh, Some(&salt0));
    let secret0 = recode::burn_secret(&salt0, &old_key);
    let root0 = store_file(&mut n.net, &old_key, &content, &sha256(&secret0));
    let mut f = Feed::new(&me_key, &table::table_name(&SPACE, "files"), &blinded("files"), &ep);
    if shape == Shape::ReKeyedElsewhere {
        // (Another node's re-key: the next salt, the row under it, its pieces stored — by that node.)
        let salt1 = craftworks_rules::rekey::next_salt(&salt0, 0, &s0);
        let key1 = files::content_key(&hsh, Some(&salt1));
        let secret1 = recode::burn_secret(&salt1, &key1);
        let root1 = store_file(&mut n.net, &key1, &content, &sha256(&secret1));
        f.put(&mut n.net, "salt/0", &table::hex(&salt0), None);
        f.put(&mut n.net, "salt/1", &table::hex(&salt1), None);
        f.put(&mut n.net, "salt", &serde_json::json!({ "s": table::hex(&salt1), "n": 1, "removals": 1 }).to_string(), None);
        f.put(&mut n.net, "k/file1", &serde_json::json!({ "key": table::hex(&key1), "root": table::hex(&root1), "b": table::hex(&sha256(&secret1)),
            "x": table::hex(&secret1), "h": table::hex(&hsh), "n": 1, "pub": false, "app": "drive", "at": 2 }).to_string(), None);
    } else {
        f.put(&mut n.net, "salt", &serde_json::json!({ "s": table::hex(&salt0), "n": 0, "removals": 0 }).to_string(), None);
        f.put(&mut n.net, "k/file1", &serde_json::json!({ "key": table::hex(&old_key), "root": table::hex(&root0), "b": table::hex(&sha256(&secret0)),
            "x": table::hex(&secret0), "h": table::hex(&hsh), "n": 0, "pub": false, "app": "drive", "at": 1 }).to_string(), None);
        // (More files, each its own content, when a test asks — `FILES`.)
        for i in 2..=FILES.with(|f| f.get()) {
            let c: Vec<u8> = (0..60_000u32).map(|j| (j.wrapping_mul(2654435761).wrapping_add(i * 7919) >> 11) as u8).collect();
            let hi = *blake3::hash(&c).as_bytes();
            let ki = files::content_key(&hi, Some(&salt0));
            let si = recode::burn_secret(&salt0, &ki);
            let ri = store_file(&mut n.net, &ki, &c, &sha256(&si));
            f.put(&mut n.net, &format!("k/file{i}"), &serde_json::json!({ "key": table::hex(&ki), "root": table::hex(&ri), "b": table::hex(&sha256(&si)),
                "x": table::hex(&si), "h": table::hex(&hi), "n": 0, "pub": false, "app": "drive", "at": 1 }).to_string(), None);
        }
    }
    n.seed_tail(&f.o);
    // The acts: someone let in, then REMOVED (the group no longer holds them: only the owner is in it).
    let mut a = Feed::new(&me_key, &table::table_name(&SPACE, "acts"), &blinded("acts"), &ep);
    a.put(&mut n.net, "a1", &serde_json::json!({ "at": 10, "act": "added", "did": "did:craftec:gone" }).to_string(), None);
    if shape != Shape::Upload {
        a.put(&mut n.net, "a2", &serde_json::json!({ "at": 20, "act": "remove", "did": "did:craftec:gone" }).to_string(), None);
    }
    n.seed_tail(&a.o);
    writers_bag(&mut n.net, &s0, &[me_key.verifying_key().to_bytes()]);
    // The member's KEY LOG and CARD: its `nodes` name this device (its credential signed by the account's owner key)
    // — how upkeep finds a member's devices, the space's writers.
    let log = craftworks_idlog_contract::Log { events: vec![ev.clone()] };
    n.net.0.insert(upkeep::id_of(&contract_keys::code_hash(IDLOG), &did), log.encode());
    h.set_secret(identity::UPKEEP_IDLOG, &contract_keys::code_hash(IDLOG));
    let cred = identity::credential(&did, &member, &mls_pub, &craftworks_account::owner_seed(&entropy).unwrap());
    let data_key = SigningKey::from_bytes(&data_seed);
    let mut card = data::Open::new(TAIL, &data_key.verifying_key().to_bytes(), "card");
    card.public = true;
    let (seq, hh) = card.prepare(vec![tail::Op::Set { key: b"nodes".to_vec(), value: serde_json::to_vec(&vec![table::hex(&cred)]).unwrap() }]).unwrap();
    let pp = craftec_register_contract::wire::Params::parse(&card.params).unwrap();
    card.commit(data_key.sign(&pp.signed_message(false, seq, &hh)).to_bytes()).unwrap();
    n.net.0.insert(card.id_bytes(), card.state());
    World { h, n, content, hsh, old_key, root0, me_key, ep: ep.to_vec() }
}
/// THE ROUND: woken, every answer routed through upkeep (side by side with admissions).
fn round_in(h: &mut Secrets, n: &mut Host2, strays: bool) {
    let now = 1_800_000_000_000;
    let mut todo = crate::rekey_round::woke(h);
    assert!(!todo.is_empty(), "a round begins: the page is away");
    let mut steps = 0;
    let mut first: Option<upkeep::Reply> = None;
    let mut gets = Vec::new();
    let mut batches = Vec::new();
    while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
        steps += 1;
        if let Io::Get { id, .. } = &io {
            gets.push(*id);
        }
        assert!(steps < 5000, "the round ends");
        if strays {
            // A LATE ANSWER the round asked for EARLIER (its first one, again) — never while it asks that contract anew.
            if let Some(late @ upkeep::Reply::Got { id, .. }) = first.clone() {
                let asking = |x: &Io| matches!(x, Io::Get { id: g, .. } if *g == id);
                if !asking(&io) && !todo.iter().any(asking) {
                    use craftworks_identity::Host;
                    let before = (h.get_secret(crate::rekey_round::ROUND), h.get_secret(upkeep::ROUND));
                    identity::upkeep_set_clock(h, now / 1000 + steps as u64 * 8 + 6);
                    assert!(upkeep::replied(h, late.clone(), now).is_empty(), "a late answer sent something");
                    assert_eq!((h.get_secret(crate::rekey_round::ROUND), h.get_secret(upkeep::ROUND)), before, "a late answer changed a round (R2)");
                }
            }
            use craftworks_identity::Host;
            for kind in 0..5u8 {
                let mut id = [0xEEu8; 32];
                id[..8].copy_from_slice(&(steps as u64 * 8 + kind as u64).to_le_bytes());
                let stray = match kind {
                    0 => upkeep::Reply::Got { id, state: Some(vec![1, 2, 3]) },
                    1 => upkeep::Reply::Put { id, ok: true },
                    2 => upkeep::Reply::Put { id, ok: false },
                    3 => upkeep::Reply::Updated { id, ok: true },
                    _ => upkeep::Reply::Updated { id, ok: false },
                };
                let before = (h.get_secret(crate::rekey_round::ROUND), h.get_secret(upkeep::ROUND));
                // (The node's clock a second on: an answer that refreshed a round's moved time would show.)
                identity::upkeep_set_clock(h, now / 1000 + steps as u64 * 8 + kind as u64);
                assert!(upkeep::replied(h, stray.clone(), now).is_empty(), "a stray {stray:?} sent something");
                assert_eq!((h.get_secret(crate::rekey_round::ROUND), h.get_secret(upkeep::ROUND)), before, "a stray {stray:?} changed a round (R2)");
            }
        }
        let reply = n.answer(&io);
        if first.is_none() && matches!(reply, upkeep::Reply::Got { .. }) {
            first = Some(reply.clone());
        }
        let next = upkeep::replied(h, reply, now);
        batches.push(next.iter().filter_map(|x| if let Io::Get { id, .. } = x { Some(*id) } else { None }).collect());
        todo.extend(next);
    }
    GETS.with(|g| *g.borrow_mut() = gets);
    BATCHES.with(|b| *b.borrow_mut() = batches);
}

/// Read back as any member would: the space's `files`.
fn files_after(a: &AfterRound) -> BTreeMap<Vec<u8>, craftworks_feed::Row> {
    let ep_map: BTreeMap<u64, [u8; 32]> = a.ep.iter().copied().collect();
    let (mut r, first) = Reading::new(&codes(), SPACE, ep_map, vec![a.me], &["files"]);
    run(&mut r, first, &a.net);
    r.rows("files")
}

/// A SPACE's RE-KEY IS CARRIED BY ITS PAGE ONLY WITH NO OTHER HOLDER (interim — FOUNDATION §3 "A SOLE HOLDER's WRITES
/// ARE CARRIED BY ITS PAGE"): its tree placing this one leaf (the owner alone after the removal), the new pieces are
/// listed for the page and the burn of the old waits on them; its tree placing ANOTHER member's device (a shared space),
/// today's path — nothing listed, the old burned at once (the other devices' reads host the new).
#[test]
fn a_spaces_rekey_is_carried_by_its_page_only_with_no_other_holder() {
    let go = |placed: u8| {
        let World { mut h, mut n, .. } = world_of_shape(true, true, Shape::Removal);
        let member = SigningKey::from_bytes(&SEED).verifying_key().to_bytes();
        identity::upkeep_set_tree_members(&mut h, &member, Some(SPACE), &(0..placed).map(|i| [i + 1; 32]).collect::<Vec<_>>());
        round_in(&mut h, &mut n, false);
        let said = crate::testhost::said(&h);
        (crate::door::page_carrying(&h).len(), crate::door::page_carry_held_for_tests(&h), said)
    };
    let (carried, held, said) = go(1);
    assert!(carried > 0 && held == 1, "no other holder: {carried} write(s) listed for the page, {held} burn(s) waiting — {said:?}");
    assert!(said.iter().any(|l| l.contains("burned once its page carries the new")), "{said:?}");
    let (carried, held, said) = go(2);
    assert!(carried == 0 && held == 0, "a shared space: nothing listed ({carried}), nothing waiting ({held}) — {said:?}");
    assert!(said.iter().any(|l| l.starts_with("files-burned") && l.ends_with("old piece(s) burned")), "burned at once: {said:?}");
}

#[test]
fn with_no_page_open_a_removal_rotates_the_salt_and_the_spaces_files_re_key() {
    let mut a = round_after_a_removal(true);
    let said = &a.said;
    // Read back as any member would: a NEW SALT (made after the removal), the file's row under it, readable whole.
    let files_rows = files_after(&a);
    let st = rekey::salt(&files_rows).expect("a salt");
    assert_eq!((st.n, st.removals), (1, 1), "a new salt after the one removal: {said:?}");
    let row: serde_json::Value = serde_json::from_slice(&files_rows[b"k/file1".as_slice()].value).unwrap();
    let new_key = files::content_key(&a.hsh, Some(&st.s));
    assert_eq!(row["key"].as_str(), Some(table::hex(&new_key).as_str()), "re-keyed under the new salt: {said:?}");
    assert_eq!(row["n"].as_i64(), Some(1));
    let root: [u8; 32] = (0..32).map(|i| u8::from_str_radix(&row["root"].as_str().unwrap()[2 * i..2 * i + 2], 16).unwrap()).collect::<Vec<_>>().try_into().unwrap();
    assert_eq!(read_file(&a.net, &new_key, &root).as_deref(), Some(a.content.as_slice()), "the file reads under its new key");
    // The OLD reference reads nothing: its pieces burned.
    assert!(read_file(&a.net, &a.old_key, &a.root0).is_none(), "the old pieces burned: {said:?}");
    // A late answer to one of its burns is the re-key round's — never taken by an admission round.
    let burn_id = upkeep::id_of(&piece_hash(), &files::hashed_address(&a.old_key, &a.root0));
    assert!(crate::rekey_round::wants(&a.h, &burn_id), "its own put, remembered");
    assert!(upkeep::replied(&mut a.h, upkeep::Reply::Put { id: burn_id, ok: true }, 1_800_000_000_000).is_empty());
}

#[test]
fn where_a_delegates_new_contracts_stay_on_its_node_the_salt_rotates_and_the_file_is_left_to_a_page() {
    // freenet ≤ 0.2.141 (`upkeep::NEW_CONTRACTS_REACH_THE_NETWORK` false there): the salt is a row of a feed already
    // there — written; the file's new pieces would be new contracts — left to a page, its row and old pieces as they were.
    let a = round_after_a_removal(false);
    let said = &a.said;
    let files_rows = files_after(&a);
    let st = rekey::salt(&files_rows).expect("a salt");
    assert_eq!((st.n, st.removals), (1, 1), "the new salt written (an existing feed): {said:?}");
    let row: serde_json::Value = serde_json::from_slice(&files_rows[b"k/file1".as_slice()].value).unwrap();
    assert_eq!(row["key"].as_str(), Some(table::hex(&a.old_key).as_str()), "the row untouched: {said:?}");
    assert_eq!(read_file(&a.net, &a.old_key, &a.root0).as_deref(), Some(a.content.as_slice()), "the file still reads: nothing burned");
    assert!(said.iter().any(|l| l.starts_with("files-left-to-page: ")), "it says so: {said:?}");
}

#[test]
fn a_members_devices_are_read_from_their_devices_contract_on_the_current_key() {
    // An account with two devices, A and B; B REMOVED with the words: the key rotated, A credentialed again.
    let words = [0x21u8; 16];
    let log0 = craftworks_idlog_contract::Log { events: vec![craftworks_account::inception(&words).unwrap()] };
    let did = log0.events[0].id();
    let (a, b) = ([0xA1; 32], [0xB1; 32]);
    let creds0 = vec![identity::credential(&did, &a, &[1], &craftworks_account::owner_seed(&words).unwrap()), identity::credential(&did, &b, &[2], &craftworks_account::owner_seed(&words).unwrap())];
    let rotated = craftworks_account::rotate(&log0, &words).unwrap();
    let again = craftworks_account::reissue(&did, &rotated, &words, &creds0[..1]).unwrap();
    let writers = |log: &craftworks_idlog_contract::Log, creds: &[Vec<u8>]| {
        let mut net = Net::default();
        net.0.insert(upkeep::id_of(&contract_keys::code_hash(IDLOG), &did), log.encode());
        let dev = upkeep::id_of(&contract_keys::code_hash(DEVICES), &craftworks_devices_contract::params(&did, &contract_keys::code_hash(IDLOG)));
        net.0.insert(dev, craftworks_devices_contract::encode(creds));
        // Their CARD says the account has a devices contract (what lists it: read only then).
        let data_key = SigningKey::from_bytes(&craftworks_account::data_seed(&words).unwrap());
        let mut card = data::Open::new(TAIL, &data_key.verifying_key().to_bytes(), "card");
        card.public = true;
        let (seq, hh) = card.prepare(vec![tail::Op::Set { key: b"devices".to_vec(), value: b"1".to_vec() }]).unwrap();
        let pp = craftec_register_contract::wire::Params::parse(&card.params).unwrap();
        card.commit(data_key.sign(&pp.signed_message(false, seq, &hh)).to_bytes()).unwrap();
        net.0.insert(card.id_bytes(), card.state());
        let (mut r, first) = Reading::of_members(&codes(), SPACE, BTreeMap::new(), &[did], &["files"]);
        run(&mut r, first, &net);
        let mut w: Vec<[u8; 32]> = r.writer_dids().iter().map(|(k, _)| *k).collect();
        w.sort();
        w
    };
    let all: Vec<Vec<u8>> = creds0.iter().chain(&again).cloned().collect();
    assert_eq!(writers(&rotated, &all), vec![a], "only the device credentialed again");
    // CONTROL: before the rotation, both.
    assert_eq!(writers(&log0, &creds0), vec![a, b]);
    // The removed device's old credential alone, after the rotation: no writer.
    assert_eq!(writers(&rotated, &creds0[1..]), Vec::<[u8; 32]>::new());
}

#[test]
fn a_members_devices_contract_is_asked_for_only_when_their_card_says() {
    // One account, device A on its card; its devices contract absent from the network (an account never made one).
    let words = [0x31u8; 16];
    let log = craftworks_idlog_contract::Log { events: vec![craftworks_account::inception(&words).unwrap()] };
    let did = log.events[0].id();
    let a = [0xA2; 32];
    let cred = identity::credential(&did, &a, &[1], &craftworks_account::owner_seed(&words).unwrap());
    let dev = upkeep::id_of(&contract_keys::code_hash(DEVICES), &craftworks_devices_contract::params(&did, &contract_keys::code_hash(IDLOG)));
    // (writers, whether the devices contract was asked) for a card with these rows.
    let read = |rows: Vec<(&str, String)>| {
        let mut net = Net::default();
        net.0.insert(upkeep::id_of(&contract_keys::code_hash(IDLOG), &did), log.encode());
        let data_key = SigningKey::from_bytes(&craftworks_account::data_seed(&words).unwrap());
        let mut card = data::Open::new(TAIL, &data_key.verifying_key().to_bytes(), "card");
        card.public = true;
        let ops = rows.into_iter().map(|(k, v)| tail::Op::Set { key: k.as_bytes().to_vec(), value: v.into_bytes() }).collect();
        let (seq, hh) = card.prepare(ops).unwrap();
        let pp = craftec_register_contract::wire::Params::parse(&card.params).unwrap();
        card.commit(data_key.sign(&pp.signed_message(false, seq, &hh)).to_bytes()).unwrap();
        net.0.insert(card.id_bytes(), card.state());
        let (mut r, first) = Reading::of_members(&codes(), SPACE, BTreeMap::new(), &[did], &["files"]);
        let asked = run(&mut r, first, &net);
        (r.writer_dids().iter().map(|(k, _)| *k).collect::<Vec<_>>(), asked.contains(&dev))
    };
    let nodes = serde_json::to_string(&vec![table::hex(&cred)]).unwrap();
    // The card's device counts and it does not say: the contract is never asked for.
    assert_eq!(read(vec![("nodes", nodes.clone())]), (vec![a], false));
    // It says so: asked (absent here — the card's device still counts).
    assert_eq!(read(vec![("nodes", nodes), ("devices", "1".into())]), (vec![a], true));
    // Nothing on the card counts and it does not say: none, and nothing asked "in case" (owner 10-25: a read goes only
    // where something lists it).
    assert_eq!(read(vec![("nodes", "[]".into())]), (vec![], false));
}

/// The key and root a `files` row names.
fn key_root(row: &serde_json::Value) -> ([u8; 32], [u8; 32]) {
    let x = |f: &str| craftworks_identity::unhex32(row[f].as_str().unwrap()).unwrap();
    (x("key"), x("root"))
}

/// A FILE ANOTHER NODE RE-KEYED IS READ BACK HERE, ONCE (FOUNDATION §3 "A NODE's NEW PIECES ARE TAKEN BY ANOTHER
/// NODE"; 11-27, k90: C's node re-keyed, its new pieces only in its node's store — which never answers its own pages —
/// and A's node, finding nothing due, read none of them: C's page read "its root … not on the node" for good). Its root
/// and every fragment it lists asked here; said; held. Controls: a file as uploaded (nobody removed) is not read back;
/// a file this node re-keyed itself is held, never read back.
#[test]
fn a_file_another_node_re_keyed_is_read_back_here_once() {
    let a = round_of_shape(true, false, true, Shape::ReKeyedElsewhere);
    let rows = files_after(&a);
    let row: serde_json::Value = serde_json::from_slice(&rows[b"k/file1".as_slice()].value).unwrap();
    assert_eq!(row["n"].as_i64(), Some(1), "re-keyed elsewhere, untouched here: {:?}", a.said);
    let (key, root) = key_root(&row);
    let root_id = upkeep::id_of(&piece_hash(), &files::hashed_address(&key, &root));
    assert!(a.gets.contains(&root_id), "its root read back here: {:?}", a.said);
    // Every fragment of the re-keyed file the network holds, asked here.
    let plan = files::Root::open(&key, &root, &live_piece(&a.net, &files::hashed_address(&key, &root)).unwrap()).unwrap().plan;
    let frags: Vec<[u8; 32]> = (0..plan.gens)
        .flat_map(|g| (0..=u8::MAX).map(move |j| upkeep::id_of(&piece_hash(), &files::fragment_address(&key, g, j))))
        .filter(|id| a.net.0.contains_key(id))
        .collect();
    assert!(frags.len() > 16, "a file of fragments: {}", frags.len());
    let missed = frags.iter().filter(|id| !a.gets.contains(id)).count();
    assert_eq!(missed, 0, "every fragment read back ({missed} of {} missed): {:?}", frags.len(), a.said);
    assert!(a.said.iter().any(|l| l.starts_with("files-taken: ")), "it says so: {:?}", a.said);
    // AT MOST 4 OUT AT ONCE (freenet's `MAX_NETWORK_CONTRACT_OPS_PER_PARK`: past it a delegate's GET is answered none —
    // 11-27, fz: 69 refused, "4 of 13 pieces found"): no answer during the read back sends more.
    let from = a.batches.iter().position(|b| b.contains(&root_id)).expect("its root asked after an answer");
    let widest = a.batches[from..].iter().map(Vec::len).max().unwrap_or(0);
    assert!(widest <= 4, "{widest} GETs sent by one answer while reading back");
    assert_eq!(crate::rekey_round::taken_for_tests(&a.h, &SPACE), vec![("file1".to_string(), key)], "held now");
    // Its fragments' secrets cleaned out of the node.
    assert!(a.h.0.iter().all(|(k, v)| !k.starts_with(b"identity_upkeep/rekey-take/frag/") || v.is_empty()));
    // R2 (the model test's strays, before every answer): none moves the read back, and it is taken all the same.
    let s = round_of_shape(true, true, true, Shape::ReKeyedElsewhere);
    assert_eq!(crate::rekey_round::taken_for_tests(&s.h, &SPACE), vec![("file1".to_string(), key)], "taken with strays: {:?}", s.said);

    // CONTROL: the file as uploaded (nobody removed) — never read back.
    let up = round_of_shape(true, false, true, Shape::Upload);
    let root0_id = upkeep::id_of(&piece_hash(), &files::hashed_address(&up.old_key, &up.root0));
    assert!(!up.gets.contains(&root0_id), "an upload is not read back: {:?}", up.said);
    assert!(!up.said.iter().any(|l| l.starts_with("files-taken: ")), "{:?}", up.said);
    // CONTROL: a file this node re-keyed itself — its new pieces held, never read back.
    let mine = round_after_a_removal(true);
    let rows = files_after(&mine);
    let row: serde_json::Value = serde_json::from_slice(&rows[b"k/file1".as_slice()].value).unwrap();
    assert_eq!(crate::rekey_round::taken_for_tests(&mine.h, &SPACE), vec![("file1".to_string(), key_root(&row).0)], "its own re-key held: {:?}", mine.said);
    assert!(!mine.said.iter().any(|l| l.starts_with("files-taken: ")), "{:?}", mine.said);
}

/// THE ROUNDS' MODEL TEST, the FILES round (FOUNDATION "The node's rounds", R2): the same re-key after a removal with a
/// STRAY of every kind before every answer — none changes a round, and the round still re-keys the file whole.
#[test]
fn files_round_strays_move_nothing() {
    let a = round_after_a_removal_with(true, true);
    let files_rows = files_after(&a);
    let st = rekey::salt(&files_rows).expect("a salt");
    let row: serde_json::Value = serde_json::from_slice(&files_rows[b"k/file1".as_slice()].value).unwrap();
    assert_eq!(row["key"].as_str(), Some(table::hex(&files::content_key(&a.hsh, Some(&st.s))).as_str()), "re-keyed all the same: {:?}", a.said);
}

/// ABSENT, DECIDED (owner 10-25: "it either is there or not"): a writer the bag lists whose catalog the node answers NOT
/// THERE is asked once; the next read, carrying what was found absent, does not ask it again while the bag is the same
/// — and asks again once the bag changes. (On the owner's node a writer listed with tables it never made was asked
/// every round, each a 60 s not-found parking the delegate, a loading page queued behind it.)
#[test]
fn an_absent_listed_tail_is_not_asked_again_until_its_listing_changes() {
    let s0 = [0x10; 32];
    let epochs: BTreeMap<u64, [u8; 32]> = [(0, s0)].into_iter().collect();
    let (a, b) = (writer(1), writer(2));
    let mut net = Net::default();
    writers_bag(&mut net, &s0, &[pubkey(&a)]); // A listed; its catalog never made
    let (mut r1, first) = Reading::new(&codes(), SPACE, epochs.clone(), vec![pubkey(&a), pubkey(&b)], &["files"]);
    let asked1 = run(&mut r1, first, &net);
    assert_eq!(asked1.len(), 2, "the bag, then A's catalog: {asked1:?}");
    assert_eq!(r1.absent.len(), 1, "A's catalog found absent, remembered");
    // The next read, carrying it: the bag only.
    let (mut r2, first) = Reading::new(&codes(), SPACE, epochs.clone(), vec![pubkey(&a), pubkey(&b)], &["files"]);
    r2.absent = r1.absent.clone();
    let asked2 = run(&mut r2, first, &net);
    assert_eq!(asked2, asked1[..1].to_vec(), "not asked again: {asked2:?}");
    // CONTROL: carrying nothing, it is asked.
    let (mut r0, first) = Reading::new(&codes(), SPACE, epochs.clone(), vec![pubkey(&a), pubkey(&b)], &["files"]);
    assert_eq!(run(&mut r0, first, &net), asked1);
    // The bag CHANGES (B listed too): A's catalog asked again, and B's.
    writers_bag(&mut net, &s0, &[pubkey(&a), pubkey(&b)]);
    let (mut r3, first) = Reading::new(&codes(), SPACE, epochs, vec![pubkey(&a), pubkey(&b)], &["files"]);
    r3.absent = r1.absent.clone();
    let asked3 = run(&mut r3, first, &net);
    assert!(asked3.contains(&asked1[1]), "asked again once its listing changed: {asked3:?}");
    assert_eq!(asked3.len(), 3, "the bag, A's catalog, B's: {asked3:?}");
}

/// K8.5 THE NODE SIGNS THE ACCOUNT's CHANNEL (its tree's operations, leaves and escrows, with no page open): with the
/// account's DATA key, through the fork guard — the same step again signed, a different one at that place refused; a
/// tail with another authority (the member's own key) refused.
#[test]
fn the_node_signs_the_accounts_channel_with_its_data_key_behind_the_fork_guard() {
    let (mut h, member) = node();
    let data_pub = SigningKey::from_bytes(&DATA).verifying_key().to_bytes();
    let o = data::Open::new(TAIL, &data_pub, "x0123456789ab-log");
    let sig = identity::upkeep_sign_channel(&mut h, &member, &o.params, 1, &[0xAA; 32]).expect("signed");
    let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
    let vk = ed25519_dalek::VerifyingKey::from_bytes(&data_pub).unwrap();
    assert!(ed25519_dalek::Verifier::verify(&vk, &p.signed_message(false, 1, &[0xAA; 32]), &ed25519_dalek::Signature::from_bytes(&sig)).is_ok(), "by the data key");
    assert!(identity::upkeep_sign_channel(&mut h, &member, &o.params, 1, &[0xAA; 32]).is_ok(), "the same step again");
    assert!(identity::upkeep_sign_channel(&mut h, &member, &o.params, 1, &[0xBB; 32]).is_err(), "never two different steps at one place");
    let mine = data::Open::new(TAIL, &member, "x0123456789ab-log");
    assert!(identity::upkeep_sign_channel(&mut h, &member, &mine.params, 1, &[0xAA; 32]).is_err(), "not the account's channel");
}

/// K8.6 THIS DEVICE's MEMBER SEED, kept by the identity: with no MLS state, the first fresh seed is kept and given again
/// (a second, different fresh one ignored); upkeep reads the same, never minting one. A device WITH an account MLS state
/// gives its signer's (the key its credential names).
#[test]
fn a_devices_member_seed_is_kept_once_or_its_mls_signers() {
    let (mut h, member) = node();
    assert_eq!(identity::upkeep_device_seed(&h, &member), None, "none before a page asks");
    let first = match identity::serve(&mut h, Request::DeviceMember { fresh: [0x61; 32] }, [9; 32]) {
        identity::Answer::DeviceMember { seed } => seed,
        other => panic!("{other:?}"),
    };
    assert_eq!(first, [0x61; 32]);
    let again = match identity::serve(&mut h, Request::DeviceMember { fresh: [0x62; 32] }, [9; 32]) {
        identity::Answer::DeviceMember { seed } => seed,
        other => panic!("{other:?}"),
    };
    assert_eq!(again, first, "kept: a second fresh one ignored");
    assert_eq!(identity::upkeep_device_seed(&h, &member), Some(first), "upkeep reads it");
    // A device with an account MLS state: its signer's seed.
    let (mut h2, member2) = node();
    let mut st = b"CWMS".to_vec();
    st.extend_from_slice(&64u32.to_le_bytes());
    st.extend_from_slice(&[0x5E; 64]);
    identity::Host::set_secret(&mut h2, &[identity::MLS, &member2[..]].concat(), &st);
    let mine = match identity::serve(&mut h2, Request::DeviceMember { fresh: [0x63; 32] }, [9; 32]) {
        identity::Answer::DeviceMember { seed } => seed,
        other => panic!("{other:?}"),
    };
    assert_eq!(mine, [0x5E; 32], "its MLS signer's seed");
}

/// THE NODE's FILE RE-KEY, a TREE-ONLY space (no MLS state — every space since K8.3): its members are the list the
/// follower kept, and its owner — never "its group does not load" (10-27: every such space was UNLOADABLE, its files
/// never re-keyed with the pages closed). Control: no list kept yet — the owner alone.
#[test]
fn the_rekey_round_reads_a_tree_only_spaces_members_from_its_kept_list() {
    use identity::Host;
    let mut h = crate::testhost::Map::default();
    let (member, space) = ([0x21; 32], [0x5A; 32]);
    let m = identity::Mandate { space, name: "tree only".into(), kind: "server".into(), owner: "did:craftec:owner".into(), nonce: None, channel: "ch".into(), epoch: 0, state: Vec::new(), group: None };
    let (alone, _) = crate::rekey_round::space_of(&h, &member, &m);
    assert_eq!(alone, vec!["did:craftec:owner".to_string()], "control: no list kept — the owner alone");
    h.set_secret(&crate::upkeep::roster_key(&member, &space), &serde_json::to_vec(&["did:craftec:owner", "did:craftec:bob"]).unwrap());
    let (roster, _) = crate::rekey_round::space_of(&h, &member, &m);
    assert_eq!(roster, vec!["did:craftec:owner".to_string(), "did:craftec:bob".to_string()], "the list kept");
}

/// K8.6 THIS DEVICE's MEMBER SEED CARRIED from an earlier build (`DeviceSeedKeep`): kept when none is, the same one
/// again answered, ANOTHER refused (never a second member for one device); `DeviceMember` then answers the carried seed,
/// never a fresh one. Control: without it, `DeviceMember` keeps the fresh seed the page drew.
#[test]
fn a_devices_member_seed_carried_from_an_earlier_build_is_kept() {
    let fresh_world = || {
        let mut h = crate::testhost::Map::default();
        identity::serve(&mut h, identity::Request::Provision { seed: [0x31; 32], did: [0x32; 32], pin: "246810".into(), data: vec![0x33; 32] }, [9; 32]);
        h
    };
    let seed_of = |a: identity::Answer| match a {
        identity::Answer::DeviceMember { seed } => Some(seed),
        _ => None,
    };
    let mut c = fresh_world();
    assert_eq!(seed_of(identity::serve(&mut c, identity::Request::DeviceMember { fresh: [0xF1; 32] }, [9; 32])), Some([0xF1; 32]), "control: none carried — the fresh one kept");
    let mut h = fresh_world();
    assert_eq!(seed_of(identity::serve(&mut h, identity::Request::DeviceSeedKeep { seed: [0xC1; 32] }, [9; 32])), Some([0xC1; 32]), "carried: kept");
    assert_eq!(seed_of(identity::serve(&mut h, identity::Request::DeviceSeedKeep { seed: [0xC1; 32] }, [9; 32])), Some([0xC1; 32]), "the same again: answered");
    assert!(seed_of(identity::serve(&mut h, identity::Request::DeviceSeedKeep { seed: [0xC2; 32] }, [9; 32])).is_none(), "another: refused");
    assert_eq!(seed_of(identity::serve(&mut h, identity::Request::DeviceMember { fresh: [0xF1; 32] }, [9; 32])), Some([0xC1; 32]), "the carried seed, not a fresh one");
}

/// THE NODE WRITES WITH THE MARK (FOUNDATION "WHO RECEIVES IS DECIDED BY THE ONE WHO SEALS"): the identity's writing
/// generation, below the newest held — never the newest held (10-28 review: it sealed with the highest epoch it held).
#[test]
fn the_node_writes_with_the_marked_generation_not_the_newest_held() {
    let epochs: BTreeMap<u64, [u8; 32]> = [(1 << 24, [0x10; 32]), (1 << 25, [0x11; 32])].into_iter().collect();
    let (mut r, _) = Reading::new(&codes(), SPACE, epochs, vec![], &["files"]);
    r.writing = Some(1 << 24);
    let me = pubkey(&writer(9));
    let o = crate::write::feed_open(&codes(), &r, &me, "files", "files", None);
    assert_eq!(o.writes, Some(data::KeyRef::Epoch(1 << 24)), "the marked one, below the newest held");
    r.writing = None;
    let o = crate::write::feed_open(&codes(), &r, &me, "files", "files", None);
    assert_eq!(o.writes, None, "no mark: nothing written — never the table's key");
}

/// CONTROL of the salt's gate: the key tree NOT found clean at the generation written with (no record) — no new salt;
/// it says it waits for the key tree.
#[test]
fn a_removal_waits_for_a_clean_key_tree_before_its_new_salt() {
    let a = round_after_a_removal_full(true, false, false);
    let files_rows = files_after(&a);
    assert!(rekey::salt(&files_rows).is_none_or(|st| st.n == 0), "no new salt: {:?}", a.said);
    assert!(a.said.iter().any(|l| l.contains("waits for the key tree to be clean")), "it says so: {:?}", a.said);
}

/// 11-04 k68: a writer ASKED FIRST as a current writer (in the roster), then named by a departed row, is still capped —
/// `ask` dedupes by (owner, label), so its feed's job stays uncapped; the cap applies in `rows` however it was asked.
#[test]
fn a_departed_writer_first_asked_as_current_is_still_capped() {
    let (s0, s1) = ([0x10; 32], [0x11; 32]);
    let epochs = [(0, s0), (1, s1)];
    let (a, d) = (writer(1), writer(4));
    let files = table::table_name(&SPACE, "files");
    let departed = table::table_name(&SPACE, "departed");
    let mut net = Net::default();
    catalog(&mut net, &a, &epochs, &["files", "departed"]);
    let mut fa = Feed::new(&a, &files, &blinded("files"), &epochs);
    fa.put(&mut net, "k/a1", "A's a1", None);
    let mut da = Feed::new(&a, &departed, &blinded("departed"), &epochs);
    da.put(&mut net, &table::hex(&pubkey(&d)), &serde_json::json!({ "did": "did:craftec:D", "heads": { files.clone(): 1 } }).to_string(), None);
    catalog(&mut net, &d, &epochs, &["files"]);
    let mut fd = Feed::new(&d, &files, &blinded("files"), &epochs);
    fd.put(&mut net, "k/d1", "D's d1", None);
    fd.put(&mut net, "k/d2", "D's late op (after its removal)", None);
    writers_bag(&mut net, &s0, &[pubkey(&a), pubkey(&d)]);

    let epochs_map: BTreeMap<u64, [u8; 32]> = epochs.into_iter().collect();
    // D is still in this reader's roster (its removal not merged here yet): its feed is asked as a current writer's.
    let (mut r, first) = Reading::new(&codes(), SPACE, epochs_map, vec![pubkey(&a), pubkey(&d)], &["files"]);
    run(&mut r, first, &net);
    assert!(r.done(), "the read finished: {:?}", r.feeds_unread);
    let keys: Vec<String> = r.rows("files").into_keys().map(|k| String::from_utf8(k).unwrap()).collect();
    assert_eq!(keys, vec!["k/a1".to_string(), "k/d1".to_string()], "D's op past its cap is not read");
}

/// A WRITER's OWN FEED READ ABSENT is at seq 0 in `own_steps` (G2c 3b, live k68-erase on fy: B's node entered a space by
/// itself into a feed it made, its next round read that feed NOT THERE, and — `own_steps` skipping a feed with no state
/// — judged its entry "on no feed", wrote it again and was refused `WouldFork { last_seq: 1 }` 22 times a wake-up: a
/// read absent below a step its identity signed is now `Missing::OwnSignedUnread`). CONTROL: the feed there — its seq.
#[test]
fn a_writers_own_feed_read_absent_is_a_step_at_seq_zero() {
    let a = writer(0xA7);
    let epochs: BTreeMap<u64, [u8; 32]> = [(0, [0x10; 32])].into_iter().collect();
    let steps = |net: &Net| {
        let (mut r, first) = Reading::new(&codes(), SPACE, epochs.clone(), vec![pubkey(&a)], &["pub-keyops"]);
        run(&mut r, first, net);
        r.own_steps(TAIL, &pubkey(&a))
    };
    let mut net = Net::default();
    catalog(&mut net, &a, &[(0, [0x10; 32])], &["pub-keyops"]);
    writers_bag(&mut net, &[0x10; 32], &[pubkey(&a)]);
    let absent = steps(&net);
    assert!(absent.iter().any(|(_, _, seq)| *seq == 0), "the feed listed and absent: a step at seq 0 ({absent:?})");
    let mut f = Feed::new(&a, &table::table_name(&SPACE, "pub-keyops"), &blinded("pub-keyops"), &[(0, [0x10; 32])]);
    f.put(&mut net, "k", "v", None);
    let there = steps(&net);
    assert!(there.iter().any(|(_, _, seq)| *seq >= 1), "control: the feed there — its seq ({there:?})");
}

/// A FEED THIS IDENTITY SIGNED A STEP OF IS NEVER DECIDED ABSENT (`upkeep::read_got`). A node making its own feed LISTS
/// IT FIRST (`write::rows`: its catalog's step, then the feed's first PUT); a round reading between the two finds it
/// listed and not there. Decided absent under that listing — which the PUT never changes — every later read answered
/// "absent": live k88-join-kick and k90-kick-closed on 70109b6 (B's and C's nodes right after "1 binding(s) written
/// (#68)", their rounds short "its own feed read at seq 0, below seq 1 its identity signed" for `WRITE_OUT` wake-ups).
/// CONTROL (`NO_OWN_UNABSENT`): decided absent, the feed read absent after its PUT landed. And another writer's feed
/// listed and not there IS decided absent (one GET per listing state, §2 R5).
#[test]
fn a_feed_this_identity_signed_a_step_of_is_never_decided_absent() {
    let a = writer(0xA8);
    let other = writer(0xA9);
    let epochs: BTreeMap<u64, [u8; 32]> = [(0, [0x10; 32])].into_iter().collect();
    let c = codes();
    let mut net = Net::default();
    catalog(&mut net, &a, &[(0, [0x10; 32])], &["pub-keyops"]);
    catalog(&mut net, &other, &[(0, [0x10; 32])], &["pub-keyops"]);
    writers_bag(&mut net, &[0x10; 32], &[pubkey(&a), pubkey(&other)]);
    // THIS IDENTITY signed the first step of A's feed (its PUT on its way): the fork guard's record.
    let name = table::table_name(&SPACE, "pub-keyops");
    let feed_of = |k: &SigningKey| {
        let mut f = Feed::new(k, &name, &name, &[(0, [0x10; 32])]);
        f.o.public = true;
        f
    };
    let own = feed_of(&a).o;
    let p = craftec_register_contract::wire::Params::parse(&own.params).expect("a tail's params");
    let read = |h: &mut crate::testhost::Map, net: &Net| {
        let (mut r, first) = Reading::new(&c, SPACE, epochs.clone(), vec![pubkey(&a), pubkey(&other)], &["pub-keyops"]);
        r.absent = upkeep::absent_of(h, &SPACE);
        let mut todo = first;
        while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
            let Io::Get { id, .. } = io else { panic!("a read only GETs") };
            todo.extend(upkeep::read_got(h, &mut r, &SPACE, &c, id, net.0.get(&id).cloned()));
        }
        r.own_steps(TAIL, &pubkey(&a))
    };
    let go = |control: bool| {
        let mut h = crate::testhost::Map::default();
        h.0.insert([identity::GUARD, &p.hash[..]].concat(), [&1u64.to_le_bytes()[..], &[0u8; 32][..]].concat());
        let mut net = net.clone();
        upkeep::NO_OWN_UNABSENT.with(|f| f.set(control));
        // (…and the consult-time rule off too — `NO_SIGNED_REASK`: it would ask the feed again after its PUT.)
        upkeep::NO_SIGNED_REASK.with(|f| f.set(control));
        let between = read(&mut h, &net);
        // …its PUT lands.
        feed_of(&a).put(&mut net, "k", "v", None);
        let after = read(&mut h, &net);
        upkeep::NO_OWN_UNABSENT.with(|f| f.set(false));
        upkeep::NO_SIGNED_REASK.with(|f| f.set(false));
        let other_id = feed_of(&other).o.id_bytes();
        (between, after, upkeep::absent_of(&h, &SPACE).iter().any(|(x, _)| *x == other_id))
    };
    let (between, after, other_absent) = go(false);
    assert!(between.iter().any(|(id, _, seq)| *id == own.id_bytes() && *seq == 0), "read between: absent, at seq 0 ({between:?})");
    assert!(after.iter().any(|(id, _, seq)| *id == own.id_bytes() && *seq >= 1), "after its PUT: read, its seq ({after:?})");
    assert!(other_absent, "another writer's feed listed and not there: decided absent");
    let (_, after, _) = go(true);
    assert!(after.iter().any(|(id, _, seq)| *id == own.id_bytes() && *seq == 0), "control: decided absent — read absent after its PUT ({after:?})");
}

/// A FEED DECIDED ABSENT BEFORE THIS IDENTITY SIGNED A STEP OF IT IS ASKED AGAIN ONCE IT HAS (`Reading::
/// signed_since_absent`, G2c 4a — sim first-salt-kick seed 94: C's node listed its `files` feed, its round gave way
/// before the feed's first step; a later round read it listed and not there — nothing signed yet: decided absent; the
/// node then PUT the first salt, and every read after took the feed for absent under the unchanged listing). CONTROL
/// (`NO_SIGNED_REASK`): read absent after its PUT landed. And another writer's feed, listed and not there, stays
/// decided absent (one GET per listing state, §2 R5).
#[test]
fn a_feed_decided_absent_before_this_identity_signed_it_is_read_again_after() {
    let a = writer(0xB8);
    let other = writer(0xB9);
    let epochs: BTreeMap<u64, [u8; 32]> = [(0, [0x10; 32])].into_iter().collect();
    let c = codes();
    let mut net = Net::default();
    catalog(&mut net, &a, &[(0, [0x10; 32])], &["pub-keyops"]);
    catalog(&mut net, &other, &[(0, [0x10; 32])], &["pub-keyops"]);
    writers_bag(&mut net, &[0x10; 32], &[pubkey(&a), pubkey(&other)]);
    let name = table::table_name(&SPACE, "pub-keyops");
    let feed_of = |k: &SigningKey| {
        let mut f = Feed::new(k, &name, &name, &[(0, [0x10; 32])]);
        f.o.public = true;
        f
    };
    let own = feed_of(&a).o;
    let other_id = feed_of(&other).o.id_bytes();
    let p = craftec_register_contract::wire::Params::parse(&own.params).expect("a tail's params");
    let read = |h: &mut crate::testhost::Map, net: &Net| {
        let (mut r, first) = Reading::new(&c, SPACE, epochs.clone(), vec![pubkey(&a), pubkey(&other)], &["pub-keyops"]);
        r.absent = upkeep::absent_of(h, &SPACE);
        let mut todo = first;
        let mut asked = Vec::new();
        while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
            let Io::Get { id, .. } = io else { panic!("a read only GETs") };
            asked.push(id);
            todo.extend(upkeep::read_got(h, &mut r, &SPACE, &c, id, net.0.get(&id).cloned()));
        }
        (r.own_steps(TAIL, &pubkey(&a)), asked)
    };
    let go = |control: bool| {
        let mut h = crate::testhost::Map::default();
        let mut net = net.clone();
        // NOTHING SIGNED YET: listed, not there — decided absent.
        let (before, _) = read(&mut h, &net);
        let decided = upkeep::absent_of(&h, &SPACE).iter().any(|(x, _)| *x == own.id_bytes());
        // …then THIS IDENTITY signs its first step (the fork guard's record) and its PUT lands.
        h.0.insert([identity::GUARD, &p.hash[..]].concat(), [&1u64.to_le_bytes()[..], &[0u8; 32][..]].concat());
        feed_of(&a).put(&mut net, "k", "v", None);
        upkeep::NO_SIGNED_REASK.with(|f| f.set(control));
        let (after, asked) = read(&mut h, &net);
        upkeep::NO_SIGNED_REASK.with(|f| f.set(false));
        (before, decided, after, asked.contains(&other_id), upkeep::absent_of(&h, &SPACE).iter().any(|(x, _)| *x == other_id))
    };
    let (before, decided, after, other_asked, other_absent) = go(false);
    assert!(before.iter().any(|(id, _, seq)| *id == own.id_bytes() && *seq == 0), "before: absent, at seq 0 ({before:?})");
    assert!(decided, "nothing signed: decided absent under its listing");
    assert!(after.iter().any(|(id, _, seq)| *id == own.id_bytes() && *seq >= 1), "signed since, its PUT landed: read, its seq ({after:?})");
    assert!(!other_asked && other_absent, "another writer's feed: still decided absent, not asked again");
    let (_, _, after, _, _) = go(true);
    assert!(after.iter().any(|(id, _, seq)| *id == own.id_bytes() && *seq == 0), "control: taken for absent after its PUT ({after:?})");
}

/// A host that METERS each RUN's charged writes (freenet 0.2.146 charges a delegate's wake-up runs and their resumed
/// legs — every PUT, UPDATE and GET answer a round waits on — their wall time, 10 ms/s, a 10 s burst, and SKIPS a
/// wake-up while that is spent; a run's time is nearly all its secret writes, FOUNDATION §3 R7), both ways: as the node
/// flushed before 12-10 (each changed key its own write) and as it commits now (`commit::flush`: one journal write, the
/// entries it writes out past its bound, the trace).
#[derive(Default)]
struct Metered {
    m: Secrets,
    run: BTreeMap<Vec<u8>, Option<Vec<u8>>>,
    kept: Secrets,
    j: crate::commit::Journal,
    /// Each run's `(writes before, writes now)`.
    runs: Vec<(usize, usize)>,
    /// Each run's `(bytes written as committed at 6adc7a6 — the whole journal —, bytes written now)`.
    bytes: Vec<(usize, usize, bool)>,
    /// Each run's time here (µs), from the run before's end.
    us: Vec<u128>,
    since: Option<std::time::Instant>,
}
impl craftworks_identity::Host for Metered {
    fn get_secret(&self, key: &[u8]) -> Option<Vec<u8>> {
        self.m.get_secret(key)
    }
    fn set_secret(&mut self, key: &[u8], value: &[u8]) -> bool {
        if !self.run.contains_key(key) {
            let old = self.m.get_secret(key);
            self.run.insert(key.to_vec(), old);
        }
        self.m.set_secret(key, value)
    }
    fn run_writes(&self) -> usize {
        self.run.len()
    }
}
impl Metered {
    fn end(&mut self) {
        use craftworks_identity::Host;
        let run = std::mem::take(&mut self.run);
        let before = run.iter().filter(|(k, old)| self.m.get_secret(k) != **old).count();
        let writes: BTreeMap<Vec<u8>, Vec<u8>> = run.keys().map(|k| (k.clone(), self.m.get_secret(k).unwrap_or_default())).collect();
        // (Each run's BYTES written: as it commits now — its segment, a compaction's base, its copies — and as the
        // commit of 6adc7a6 did, the whole journal rewritten with its copies.)
        struct Bytes<'a>(&'a mut Secrets, usize, usize);
        impl crate::commit::Store for Bytes<'_> {
            fn stored(&self, key: &[u8]) -> Option<Vec<u8>> {
                crate::commit::Store::stored(&*self.0, key)
            }
            fn keep(&mut self, key: &[u8], value: &[u8]) {
                self.1 += value.len();
                if key.starts_with(b"door/h/") {
                    self.2 += value.len();
                }
                crate::commit::Store::keep(&mut *self.0, key, value)
            }
        }
        let segs = self.j.segments();
        let mut b = Bytes(&mut self.kept, 0, 0);
        let now = crate::commit::flush(&mut b, &mut self.j, writes, false, true);
        let (wrote, copies) = (b.1, b.2);
        // (The COMMIT's bytes — the copies apart, the same both ways.)
        if wrote > copies || self.j.segments() != segs {
            self.bytes.push((crate::commit::whole_journal_bytes(&self.j), wrote - copies, copies > 0));
        }
        for k in run.keys() {
            assert_eq!(crate::commit::view(&self.kept, &self.j, k), self.m.get_secret(k), "the journal over the store reads a key wrong");
        }
        self.runs.push((before, now));
        let t = std::time::Instant::now();
        self.us.push(self.since.map_or(0, |s| t.duration_since(s).as_micros()));
        self.since = Some(t);
    }
}

/// A FILES RE-KEY WITH NO PAGE OPEN, through the node's own entry points (`node::wakeup`, `got`, `put`, `updated` —
/// what freenet's messages call), every run metered. Live k90 r5 (12-09, fz = A's node): the removal's wake-up (w26)
/// re-keyed the space's file — 21 piece PUTs, 23 old pieces burned, the salt, the row — and its answers came back as
/// 102 charged runs before w27; fz then skipped three of this delegate's wake-ups ("Skipping a wake-up that could not
/// start", `parked=false`: its duty budget spent), A's history answer to C went out at w28 instead of w26, and C's node
/// read it ~4 min late. THE GATE: each run commits in one write (and at most `commit::OUT_A_RUN` of the journal's
/// entries written out), the whole re-key at most half what it charged before; CONTROL: as flushed before (each changed
/// key its own write), the same runs charged past two minutes' refill (`REFILL_WRITES`, 10 ms/s at 10 ms a write).
#[test]
fn a_files_rekey_with_no_page_open_charges_its_runs_one_write_each() {
    use craftworks_identity::Host;
    const REFILL_WRITES: usize = 60;
    let World { h, mut n, .. } = world_of_shape(true, true, Shape::Removal);
    let mut g = Metered { m: h, ..Default::default() };
    // (The world's making is no run: what it wrote is the store the node starts from, no journal.)
    g.kept = g.m.clone();
    let mut wakes = 0;
    let mut todo: Vec<Io> = Vec::new();
    for w in 0..20u64 {
        identity::upkeep_set_clock(&mut g.m, 1_800_000_000 + 60 * w);
        let (_, out) = crate::node::wakeup(&mut g);
        g.end();
        wakes += 1;
        todo.extend(out);
        let mut steps = 0;
        while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
            steps += 1;
            assert!(steps < 5000, "the calls end");
            let out = match n.answer(&io) {
                upkeep::Reply::Got { id, state } => crate::node::got(&mut g, id, state).map(|x| x.2).unwrap_or_default(),
                upkeep::Reply::Put { id, ok } => crate::node::put(&mut g, id, ok).1,
                upkeep::Reply::Updated { id, ok } => crate::node::updated(&mut g, id, ok).1,
            };
            g.end();
            todo.extend(out);
        }
        let said = crate::testhost::said(&g.m);
        if said.iter().any(|l| l.starts_with("files-burned")) {
            break;
        }
    }
    let said = crate::testhost::said(&g.m);
    assert!(said.iter().any(|l| l.starts_with("files-rekeyed")) && said.iter().any(|l| l.starts_with("files-burned")), "re-keyed and burned through the node's entry points in {wakes} wake-up(s): {said:?}");
    let before: usize = g.runs.iter().map(|r| r.0).sum();
    let now: usize = g.runs.iter().map(|r| r.1).sum();
    let most = g.runs.iter().map(|r| r.1).max().unwrap_or(0);
    let mut slow: Vec<u128> = g.us.clone();
    slow.sort_by(|a, b| b.cmp(a));
    eprintln!("FILES RE-KEY, time here: {} µs in all; the slowest runs {:?}", g.us.iter().sum::<u128>(), &slow[..slow.len().min(8)]);
    eprintln!("FILES RE-KEY, no page open: {} runs over {wakes} wake-up(s); charged writes as flushed before {before} (most in a run {}), as committed now {now} (most in a run {most}); the journal {} B", g.runs.len(), g.runs.iter().map(|r| r.0).max().unwrap_or(0), g.j.bytes());
    assert!(most <= 1 + crate::commit::OUT_A_RUN, "a run charged {most} writes");
    assert!(2 * now <= before, "the re-key charged {now} writes, {before} before: not halved");
    // THE COMMIT's BYTES (rule 2): a run writes its changes, not the journal. Each committing run's commit as 6adc7a6
    // wrote it (the whole journal) and now (its segment; a compaction's base) — door copies apart, the same both ways.
    let med = |v: &mut Vec<usize>| {
        v.sort();
        v.get(v.len() / 2).copied().unwrap_or(0)
    };
    let (b0, b1): (usize, usize) = g.bytes.iter().fold((0, 0), |a, (x, y, _)| (a.0 + x, a.1 + y));
    let mut was: Vec<usize> = g.bytes.iter().map(|(x, _, _)| *x).collect();
    let mut per: Vec<usize> = g.bytes.iter().map(|(_, y, _)| *y).collect();
    let mut was_piece: Vec<usize> = g.bytes.iter().filter(|b| b.2).map(|(x, _, _)| *x).collect();
    let mut per_piece: Vec<usize> = g.bytes.iter().filter(|b| b.2).map(|(_, y, _)| *y).collect();
    let pieces = per_piece.len();
    eprintln!("FILES RE-KEY BYTES: {} committing runs; written as 6adc7a6 {b0} B (median a run {} B), now {b1} B (median a run {} B, most {} B); PIECE runs ({pieces}, a door copy each) median commit 6adc7a6 {} B, now {} B", g.bytes.len(), med(&mut was), med(&mut per), per.iter().max().copied().unwrap_or(0), med(&mut was_piece), med(&mut per_piece));
    assert!(4 * b1 <= b0, "the re-key wrote {b1} B, 6adc7a6 {b0} B: not a quarter");
    assert!(before > 2 * REFILL_WRITES, "control: flushed key by key, the same runs charged {before}");
}

thread_local! {
    /// The test file's size (bytes) in `world_of_shape`.
    static FILE_SIZE: std::cell::Cell<u32> = const { std::cell::Cell::new(300_000) };
}

/// FREENET 0.2.146's DUTY BUCKET for one delegate, as it keeps it (`contract/delegate_capabilities.rs:688-690`: 10 ms a
/// second, a 10 s burst; `:838-840`: a debt floored at −5 s; `:807-821` + `contract.rs:5046-5062`: a wake-up starts only
/// while it is positive, retried at 15 s three times, then SKIPPED), each unprompted run charged its wall time as
/// MEASURED 12-10 on fz (the `spend` build, k90 ×2: every run timed from its first instruction, every gap between two
/// runs on the node's clock): the run's own time by kind, an instance, and the node's inline work for what it sent — a
/// PUT's upsert ~15 ms (+0.45 ms a KB: 20 pieces of 16 KB in 446 ms), an UPDATE's ~15 ms. Self-contained: it reads
/// nothing of the delegate's own accounting (`duty`).
struct Bucket {
    bal: i64,
    t_ms: u64,
    min: i64,
    skipped: Vec<u64>,
    /// Everything charged, in all (µs).
    spent: i64,
}
impl Bucket {
    fn to(&mut self, t_ms: u64) {
        self.bal = (self.bal + (t_ms.saturating_sub(self.t_ms) as i64) * 10).min(10_000_000);
        self.t_ms = t_ms.max(self.t_ms);
    }
    fn run(&mut self, kind: &str, _out: &[Io]) {
        // (CALIBRATED 12-11, spend build on 8d4486a, k90 ×5 back to back, fz and fx: each kind's run as freenet's loop
        // pays it — its whole + an instance + the chain's gap before it, where the node's upserts of what the run before
        // sent fall — at its MEAN × 1.44, the p95/mean of a re-key part's bootstrapped charge: wake 110 ms mean, got 50,
        // put 38, updated 30, subscribed 23, notified 34. `duty::GET_US`/`PUT_US`… are priced the same way.)
        let us: i64 = match kind {
            "wake" => 158_000,
            "got" => 72_000,
            "put" => 54_000,
            "updated" => 43_000,
            "subscribed" => 33_000,
            _ => 48_000,
        };
        self.bal = (self.bal - us).max(-5_000_000);
        self.spent += us;
        self.min = self.min.min(self.bal);
    }
    /// A wake-up's fire at `t_ms`: when it starts (retried at 15 s three times), or `None` — skipped.
    fn admits(&mut self, t_ms: u64) -> Option<u64> {
        for k in 0..4u64 {
            self.to(t_ms + 15_000 * k);
            if self.bal > 0 {
                return Some(t_ms + 15_000 * k);
            }
        }
        None
    }
}
/// The gate's reserve (the delegate's own, `duty::RESERVE_US`, checked equal in the gate).
const GATE_RESERVE_US: i64 = 4_800_000;

/// What a node did to freenet's bucket doing a FILES RE-KEY with no page open — the bucket at `start` µs (what the node
/// spent just before: the run before's joins, measured), the delegate's own account the same — then the wake-ups a JOIN
/// waits on: `(lowest balance µs, wake-ups skipped, the wake-up it re-keyed by, the wake-up its old pieces were burned
/// by, the bucket's charge by run kind)`.
type Joined = (i64, Vec<u64>, Option<u64>, Option<u64>, BTreeMap<&'static str, (usize, i64)>);
fn rekey_then_join(size: u32, start: i64) -> Joined {
    let World { mut h, mut n, old_key, root0, .. } = {
        FILE_SIZE.with(|s| s.set(size));
        let w = world_of_shape(true, true, Shape::Removal);
        FILE_SIZE.with(|s| s.set(300_000));
        w
    };
    // (The ledger as the node keeps it: each run's commit charged by its writes, `duty::commit_charge`.)
    let mut g = Committing::over(h);
    let mut b = Bucket { bal: start, t_ms: 0, min: start, skipped: Vec::new(), spent: 0 };
    // (The delegate's own account of what was spent before: those runs charged it as they went — `duty::sent`.)
    identity::upkeep_set_clock(&mut g.m, 1_800_000_000);
    crate::duty::charge(&mut g, 10_000_000 - start);
    let (mut rekeyed, mut burned) = (None, None);
    let mut by: BTreeMap<&'static str, (usize, i64)> = BTreeMap::new();
    let mut todo: Vec<Io> = Vec::new();
    for w in 0..30u64 {
        identity::upkeep_set_clock(&mut g.m, 1_800_000_000 + 60 * w);
        let Some(mut t) = b.admits(60_000 * w) else {
            b.skipped.push(w);
            continue;
        };
        g.begin();
        let (_, out) = crate::node::wakeup(&mut g);
        let before = b.bal;
        b.run("wake", &out);
        g.end("wake", &out);
        let e = by.entry("wake").or_default();
        *e = (e.0 + 1, e.1 + before - b.bal);
        todo.extend(out);
        let mut steps = 0;
        while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
            steps += 1;
            assert!(steps < 5000, "the calls end");
            t += 30;
            b.to(t);
            g.begin();
            let (kind, out) = match n.answer(&io) {
                upkeep::Reply::Got { id, state } => ("got", crate::node::got(&mut g, id, state).map(|x| x.2).unwrap_or_default()),
                upkeep::Reply::Put { id, ok } => ("put", crate::node::put(&mut g, id, ok).1),
                upkeep::Reply::Updated { id, ok } => ("updated", crate::node::updated(&mut g, id, ok).1),
            };
            let before = b.bal;
            b.run(kind, &out);
            g.end(kind, &out);
            let e = by.entry(kind).or_default();
            *e = (e.0 + 1, e.1 + before - b.bal);
            todo.extend(out);
        }
        let said = crate::testhost::said(&g.m);
        if rekeyed.is_none() && said.iter().any(|l| l.starts_with("files-rekeyed")) {
            rekeyed = Some(w);
        }
        // (BURNED on the network: the old reference reads nothing.)
        if burned.is_none() && read_file(&n.net, &old_key, &root0).is_none() {
            burned = Some(w);
        }
    }
    (b.min, b.skipped, rekeyed, burned, by)
}

/// THE DUTY GATE (FOUNDATION §3 R7, "A NODE's BACKGROUND WORK IS PACED"): a node re-keys a space's file with no page open
/// right after its accounts' joins spent 4 s of its bucket (live k90 ×5 back to back on 9ed1d7e, 12-10: fz's 3rd re-key
/// and the next run's joins charged ≥ 9.1 s in 3 minutes, and fz skipped three wake-ups — no wake-up for 8.5 minutes),
/// then waits through the wake-ups a join needs. On freenet's bucket as 0.2.146 keeps it, each run charged as measured:
/// the balance never goes under the reserve and no wake-up is skipped; the file is still re-keyed within
/// `CROSS_DEVICE_MS` (5 wake-ups) and its old pieces burned by the end. CONTROL: the same node with nothing paced
/// (9ed1d7e's door) — the re-key spends the bucket past the reserve. The bucket at START is MEASURED (12-11, spend
/// build on 8d4486a, k90 ×5 back to back: freenet's bucket as its shadow kept it, at the wake-up a node's re-key began
/// after that run's joins — fz 8.06 s in run 2); the reserve the calibrated one (`duty::RESERVE_US`). (From the lowest
/// measured — a held part going at the floor — the k90-shaped gate below.)
#[test]
fn a_files_rekey_then_a_join_never_spends_the_duty_budget_past_its_reserve() {
    assert_eq!(crate::duty::RESERVE_US, GATE_RESERVE_US);
    const SIZE: u32 = 300_000;
    const START: i64 = 8_000_000;
    let (min, skipped, rekeyed, burned, by) = rekey_then_join(SIZE, START);
    eprintln!("RE-KEY THEN JOIN ({SIZE} B, the bucket at {} ms, paced): lowest balance {} ms, skipped wake-ups {skipped:?}, re-keyed by wake-up {rekeyed:?}, burned by {burned:?}; charged by kind {by:?}", START / 1000, min / 1000);
    crate::door::NO_PACE.with(|f| f.set(true));
    let control = rekey_then_join(SIZE, START);
    crate::door::NO_PACE.with(|f| f.set(false));
    eprintln!("CONTROL (nothing paced): lowest balance {} ms, skipped {:?}, re-keyed by {:?}, burned by {:?}; charged by kind {:?}", control.0 / 1000, control.1, control.2, control.3, control.4);
    assert!(min >= GATE_RESERVE_US, "the bucket went to {} ms, under the reserve", min / 1000);
    assert!(skipped.is_empty(), "wake-ups skipped: {skipped:?}");
    assert!(rekeyed.is_some_and(|w| w <= 5), "re-keyed by wake-up {rekeyed:?}: past 300 s");
    assert!(burned.is_some(), "its old pieces never burned");
    assert!(control.0 < GATE_RESERVE_US, "control: unpaced, the re-key kept the bucket at {} ms", control.0 / 1000);
}

/// LET OUT, THEN HELD AGAIN (live k90 on 8d4486a, fz: "piece reads let out — 21" at w23, "paced — 21 held … balance 4441
/// ms after what is owed, these ~3188 ms" at w24, and again at w38): a part's reads HELD for the budget and let out by a
/// wake-up come back NONE, so the part asks its missing ones again (`file_io` `ask_fragments`). That ask again must be
/// priced as what it is — one part — not one part plus the pieces the none-answered reads were to become: those never
/// will. The ledger is set so a part's reads are held, then just over one part + the reserve + the none answers'
/// charges at the wake-up that lets them out: the ask again is never held for the budget, waits only for the door's
/// not-there to come due (the next wake-up — asked in the same chain the door answers it none from its record, every
/// round at once: "0 of 16 pieces found after 3 rounds"), and the file is re-keyed by then. (Fails on 8d4486a:
/// `Round::owed` kept the let-out batch's pieces, the ask again held for the budget at `rekey_round::paced`.)
#[test]
fn piece_reads_let_out_and_answered_none_are_priced_once_when_asked_again() {
    let World { mut h, mut n, .. } = world_of_shape(true, true, Shape::Removal);
    identity::upkeep_set_clock(&mut h, 1_800_000_000);
    // (Over the reserve by more than a root's or a leaf's read, under it by a part's: the part's reads held.)
    crate::duty::set_balance_for_tests(&mut h, crate::duty::RESERVE_US + 1_000_000);
    let lines = |h: &Secrets, what: &str| identity::upkeep_trace_lines(h).into_iter().filter(|l| l.contains(what)).collect::<Vec<_>>();
    let (mut part_ms, mut let_out_at, mut rekeyed_at): (Option<i64>, Option<u64>, Option<u64>) = (None, None, None);
    let mut held_after: Vec<String> = Vec::new();
    let mut max_owed = 0i64;
    let mut todo: Vec<Io> = Vec::new();
    for w in 0..12u64 {
        identity::upkeep_set_clock(&mut h, 1_800_000_000 + 60 * w);
        // (Held once — its price said — the ledger is set to one part + the reserve + 2.5 s before the next wake-up: the
        // none answers and the wake-up charge ~1.5 s of it, so one part asked again fits; one part + what the none-
        // answered reads owed (~2 s more) does not.)
        if let_out_at.is_none() {
            if let Some(ms) = part_ms {
                crate::duty::set_balance_for_tests(&mut h, (ms + 2_500) * 1000 + crate::duty::RESERVE_US);
            }
        }
        let out_before = lines(&h, "piece reads let out").len();
        let (_, out) = crate::node::wakeup(&mut h);
        // (The FIRST let-out only: its reads are the ones answered none.)
        let let_out_now = let_out_at.is_none() && lines(&h, "piece reads let out").len() > out_before;
        if let_out_now {
            let_out_at = Some(w);
        }
        let held_before = lines(&h, "piece reads paced").len();
        // (Every piece read of that wake-up answered NONE the first time it is asked — the batch let out, and the
        // reads the door sends after it as its per-run cap lets them go; asked again, answered.)
        let mut asked_once: Vec<[u8; 32]> = Vec::new();
        todo.extend(out);
        let mut steps = 0;
        while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
            steps += 1;
            assert!(steps < 5000, "the calls end");
            let reply = match &io {
                Io::Get { id, subscribe: false } if let_out_now && !asked_once.contains(id) => {
                    asked_once.push(*id);
                    upkeep::Reply::Got { id: *id, state: None }
                }
                _ => n.answer(&io),
            };
            let out = match reply {
                upkeep::Reply::Got { id, state } => crate::node::got(&mut h, id, state).map(|x| x.2).unwrap_or_default(),
                upkeep::Reply::Put { id, ok } => crate::node::put(&mut h, id, ok).1,
                upkeep::Reply::Updated { id, ok } => crate::node::updated(&mut h, id, ok).1,
            };
            todo.extend(out);
            max_owed = max_owed.max(crate::rekey_round::owed_for_tests(&h));
        }
        if part_ms.is_none() {
            part_ms = lines(&h, "piece reads paced").first().and_then(|l| l.split("these ~").nth(1)).and_then(|s| s.split(' ').next()).and_then(|s| s.parse().ok());
        }
        if let_out_at.is_some() {
            held_after.extend(lines(&h, "piece reads paced")[held_before..].iter().cloned());
        }
        if rekeyed_at.is_none() && crate::testhost::said(&h).iter().any(|l| l.starts_with("files-rekeyed")) {
            rekeyed_at = Some(w);
        }
        if rekeyed_at.is_some() {
            break;
        }
    }
    let again = lines(&h, "piece reads asked again");
    eprintln!("LET OUT, THEN NONE: a part ~{part_ms:?} ms; let out at wake-up {let_out_at:?}; held for the budget after it: {held_after:?}; asked again {again:?}; re-keyed at {rekeyed_at:?}; said {:?}", crate::testhost::said(&h).iter().filter(|l| l.starts_with("files")).collect::<Vec<_>>());
    assert!(part_ms.is_some() && let_out_at.is_some(), "the part was held, then let out");
    assert!(held_after.is_empty(), "the ask again after none answers was held for the budget: {held_after:?}");
    // (THE STATE THAT FLIPPED THE ADMISSION: what the reads out owe is ONE part's pieces at most, never the none-answered
    // batch's again on top.)
    let part_us = part_ms.unwrap_or(0) * 1000;
    eprintln!("most owed at once: {} ms (one part, reads and pieces: {} ms)", max_owed / 1000, part_us / 1000);
    assert!(max_owed <= part_us, "the reads out owed {} ms at once — more than one part's {} ms: the none-answered batch's pieces kept", max_owed / 1000, part_us / 1000);
    // (The ask again waits for the door's not-there to come due — one wake-up — then goes to the network.)
    assert!(rekeyed_at.is_some_and(|w| w <= let_out_at.unwrap_or(0) + 1), "re-keyed by the wake-up after the one that let its reads out: {rekeyed_at:?}");
}

/// What a node did to freenet's bucket doing a FILES RE-KEY WITH A PAGE OF IT OPEN — the page asking twice a minute (its
/// first reads every 30 s), each request and EVERY LEG OF IT free as freenet runs them (`contract.rs:5357`, `:5697`: an
/// answer to what a free run sent is free; only wake-ups, notifications and their legs are charged) — the bucket at
/// `start` µs: `(lowest balance µs, wake-ups skipped, the wake-up it re-keyed by, burned by, charged µs by kind, free runs)`.
type Opened = (i64, Vec<u64>, Option<u64>, Option<u64>, BTreeMap<&'static str, (usize, i64)>, usize);
fn rekey_with_a_page_open(start: i64) -> Opened {
    let World { mut h, mut n, old_key, root0, .. } = world_of_shape(true, true, Shape::Removal);
    let mut b = Bucket { bal: start, t_ms: 0, min: start, skipped: Vec::new(), spent: 0 };
    identity::upkeep_set_clock(&mut h, 1_800_000_000);
    crate::duty::charge(&mut h, 10_000_000 - start);
    let (mut rekeyed, mut burned) = (None, None);
    let mut by: BTreeMap<&'static str, (usize, i64)> = BTreeMap::new();
    let mut free_runs = 0usize;
    // (Each run: free — nothing charged — or charged as freenet charges it, by kind.)
    type By = BTreeMap<&'static str, (usize, i64)>;
    fn answer(h: &mut Secrets, b: &mut Bucket, n: &mut Host2, io: &Io, by: &mut By, free_runs: &mut usize) -> Vec<Io> {
        let (kind, out) = match n.answer(io) {
            upkeep::Reply::Got { id, state } => ("got", crate::node::got(h, id, state).map(|x| x.2).unwrap_or_default()),
            upkeep::Reply::Put { id, ok } => ("put", crate::node::put(h, id, ok).1),
            upkeep::Reply::Updated { id, ok } => ("updated", crate::node::updated(h, id, ok).1),
        };
        if crate::duty::free() {
            *free_runs += 1;
        } else {
            let before = b.bal;
            b.run(kind, &out);
            let e = by.entry(kind).or_default();
            *e = (e.0 + 1, e.1 + before - b.bal);
        }
        out
    }
    for w in 0..30u64 {
        identity::upkeep_set_clock(&mut h, 1_800_000_000 + 60 * w);
        let Some(mut t) = b.admits(60_000 * w) else {
            b.skipped.push(w);
            continue;
        };
        let (_, out) = crate::node::wakeup(&mut h);
        let before = b.bal;
        b.run("wake", &out);
        let e = by.entry("wake").or_default();
        *e = (e.0 + 1, e.1 + before - b.bal);
        let mut todo: Vec<Io> = out;
        // (The page's requests this minute: at +5 s and +35 s.)
        for k in 0..2u64 {
            let mut steps = 0;
            while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
                steps += 1;
                assert!(steps < 5000, "the calls end");
                t += 30;
                b.to(t);
                let out = answer(&mut h, &mut b, &mut n, &io, &mut by, &mut free_runs);
                todo.extend(out);
            }
            t = 60_000 * w + 5_000 + 30_000 * k;
            b.to(t);
            free_runs += 1;
            todo.extend(crate::node::page_asked(&mut h));
        }
        while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
            t += 30;
            b.to(t);
            let out = answer(&mut h, &mut b, &mut n, &io, &mut by, &mut free_runs);
            todo.extend(out);
        }
        let said = crate::testhost::said(&h);
        if rekeyed.is_none() && said.iter().any(|l| l.starts_with("files-rekeyed")) {
            rekeyed = Some(w);
        }
        if burned.is_none() && read_file(&n.net, &old_key, &root0).is_none() {
            burned = Some(w);
        }
    }
    (b.min, b.skipped, rekeyed, burned, by, free_runs)
}

/// THE k90-SHAPED COST GATE (FOUNDATION §3 R7, "FREE WORK WHEN A PAGE IS OPEN"): the duty gate's re-key — the bucket at
/// 6 s after the joins — with a page of the node open. The page's requests carry it (`node::carry`), the page reads what
/// the door hands it (its first reads, said back in its next request), and every leg of their chains is free: the file is re-keyed within 300 s (5 wake-ups), its old pieces burned, no wake-up skipped, and
/// the runs charged besides the wake-ups themselves (a GET's, a PUT's, an UPDATE's answer to an unprompted run) are ~0
/// for the re-key. CONTROL: the same re-key with no page open (the duty gate's) — charged its seconds. (Each on its own
/// thread: the delegate's per-instance state — `duty`'s carried time, `door`'s spacing — starts fresh, as an instance.)
#[test]
fn a_files_rekey_with_a_page_open_is_carried_free_by_its_requests() {
    const START: i64 = 6_000_000;
    let (min, skipped, rekeyed, burned, by, free_runs) = std::thread::spawn(|| rekey_with_a_page_open(START)).join().expect("the run");
    let wakes = by.get("wake").map_or(0, |x| x.0) as i64;
    let charged: i64 = by.iter().filter(|(k, _)| **k != "wake").map(|(_, x)| x.1).sum();
    eprintln!("RE-KEY WITH A PAGE OPEN (the bucket at {} ms): lowest balance {} ms, skipped {skipped:?}, re-keyed by wake-up {rekeyed:?}, burned by {burned:?}; charged besides the {wakes} wake-ups {} ms ({by:?}); {free_runs} free runs", START / 1000, min / 1000, charged / 1000);
    let control = std::thread::spawn(|| rekey_then_join(300_000, START)).join().expect("the control");
    let control_charged: i64 = control.4.iter().filter(|(k, _)| **k != "wake").map(|(_, x)| x.1).sum();
    eprintln!("CONTROL (no page open): lowest {} ms, re-keyed by {:?}, charged besides the wake-ups {} ms ({:?})", control.0 / 1000, control.2, control_charged / 1000, control.4);
    assert!(skipped.is_empty(), "wake-ups skipped: {skipped:?}");
    assert!(rekeyed.is_some_and(|w| w <= 5), "re-keyed by wake-up {rekeyed:?}: past 300 s");
    assert!(burned.is_some(), "its old pieces never burned");
    assert!(charged <= 1_000_000, "the runs besides the wake-ups were charged {} ms: the re-key was not carried free", charged / 1000);
    assert!(control_charged > 3 * charged, "control: with no page open the re-key is charged ({} ms vs {} ms)", control_charged / 1000, charged / 1000);
}

thread_local! {
    /// How many files the test space holds (`world_of_shape`: the first of 300 KB, the others 60 KB).
    static FILES: std::cell::Cell<u32> = const { std::cell::Cell::new(1) };
}
/// What one member's node did in a removal's FILES RE-KEY of a space of `n` files of 60 KB, its list `others` besides this
/// member — the others' nodes ABSENT (nothing they do reaches the network): `(rows its share, rows re-keyed here before
/// the first takeover, the bucket's charge then (µs), the wake-up every row was re-keyed by)`.
fn shared_rekey(n: u32, others: &[String]) -> (usize, usize, i64, Option<u64>) {
    let (a, b, c, d, _) = rekey_pieces(n, others);
    (a, b, c, d)
}
/// `shared_rekey`, and each row's re-key as said — `(file, key…, root contract…)`, sorted.
fn rekey_pieces(n: u32, others: &[String]) -> (usize, usize, i64, Option<u64>, Vec<String>) {
    use craftworks_identity::Host;
    FILES.with(|f| f.set(n));
    FILE_SIZE.with(|s| s.set(60_000));
    let World { mut h, n: mut n2, .. } = world_of_shape(true, true, Shape::Removal);
    FILES.with(|f| f.set(1));
    FILE_SIZE.with(|s| s.set(300_000));
    let member = SigningKey::from_bytes(&SEED).verifying_key().to_bytes();
    let (did, _) = identity::upkeep_account(&h, &member).expect("the account");
    let me = craftworks_account::did(&did);
    let mut list = vec![me.clone()];
    list.extend(others.iter().cloned());
    h.set_secret(&upkeep::roster_key(&member, &SPACE), &serde_json::to_vec(&list).unwrap());
    let share = (1..=n).filter(|i| craftworks_rules::admission::turn(&format!("file{i}"), &list, &me) == 0).count();
    let mut b = Bucket { bal: 10_000_000, t_ms: 0, min: 10_000_000, skipped: Vec::new(), spent: 0 };
    let (mut before, mut spent_before, mut all) = (0usize, 0i64, None);
    let mut todo: Vec<Io> = Vec::new();
    for w in 0..10u64 {
        identity::upkeep_set_clock(&mut h, 1_800_000_000 + 60 * w);
        let Some(mut t) = b.admits(60_000 * w) else {
            b.skipped.push(w);
            continue;
        };
        let (_, out) = crate::node::wakeup(&mut h);
        b.run("wake", &out);
        todo.extend(out);
        while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
            t += 30;
            b.to(t);
            let (kind, out) = match n2.answer(&io) {
                upkeep::Reply::Got { id, state } => ("got", crate::node::got(&mut h, id, state).map(|x| x.2).unwrap_or_default()),
                upkeep::Reply::Put { id, ok } => ("put", crate::node::put(&mut h, id, ok).1),
                upkeep::Reply::Updated { id, ok } => ("updated", crate::node::updated(&mut h, id, ok).1),
            };
            b.run(kind, &out);
            todo.extend(out);
        }
        let done = crate::testhost::said(&h).iter().filter(|l| l.starts_with("files-rekeyed")).count();
        // (Before the first takeover — `rekey_round::TAKEOVER_MS` after the rows were first seen due, at wake-up 0.)
        if 60_000 * (w + 1) <= crate::rekey_round::TAKEOVER_MS {
            before = done;
            spent_before = b.spent;
        }
        if all.is_none() && done >= n as usize {
            all = Some(w);
        }
    }
    let mut pieces: Vec<String> = crate::testhost::said(&h).iter().filter(|l| l.starts_with("files-rekeyed")).filter_map(|l| l.splitn(3, ": ").nth(2).map(String::from)).collect();
    pieces.sort();
    (share, before, spent_before, all, pieces)
}

/// THE k90 SHAPE, NO PAGE OPEN, BACK TO BACK: one file, two members left (this node's and one other — the kicked one
/// gone), this node's ledger LOW from the runs before (`start` µs: live k90 r3 on 8d4486a, A at 4.9 s, C at 3.5 s), freenet's
/// bucket at `start` too. `turn`: whether the file is this node's own share (0) or the other's, taken over here (1 — its
/// owner throttled or away). `(the wake-up it re-keyed by, the bucket's lowest µs, the wake-ups skipped)`.
fn k90_shaped(start: i64, turn: i64) -> (Option<u64>, i64, Vec<u64>) {
    use craftworks_identity::Host;
    let World { mut h, n: mut n2, .. } = world_of_shape(true, true, Shape::Removal);
    let member = SigningKey::from_bytes(&SEED).verifying_key().to_bytes();
    let (did, _) = identity::upkeep_account(&h, &member).expect("the account");
    let me = craftworks_account::did(&did);
    let other = (0x51u8..0xff).map(|b| craftworks_account::did(&[b; 32])).find(|o| craftworks_rules::admission::turn("file1", &[me.clone(), o.clone()], &me) == turn).expect("a member of that turn");
    h.set_secret(&upkeep::roster_key(&member, &SPACE), &serde_json::to_vec(&vec![me.clone(), other]).unwrap());
    identity::upkeep_set_clock(&mut h, 1_800_000_000);
    crate::duty::set_balance_for_tests(&mut h, start);
    // (The ledger as the node keeps it: each run's commit charged by its writes, `duty::commit_charge`.)
    let mut g = Committing::over(h);
    let mut b = Bucket { bal: start, t_ms: 0, min: start, skipped: Vec::new(), spent: 0 };
    let mut rekeyed = None;
    let mut todo: Vec<Io> = Vec::new();
    for w in 0..10u64 {
        identity::upkeep_set_clock(&mut g.m, 1_800_000_000 + 60 * w);
        let Some(mut t) = b.admits(60_000 * w) else {
            b.skipped.push(w);
            continue;
        };
        g.begin();
        let (_, out) = crate::node::wakeup(&mut g);
        b.run("wake", &out);
        g.end("wake", &out);
        todo.extend(out);
        while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
            t += 30;
            b.to(t);
            g.begin();
            let (kind, out) = match n2.answer(&io) {
                upkeep::Reply::Got { id, state } => ("got", crate::node::got(&mut g, id, state).map(|x| x.2).unwrap_or_default()),
                upkeep::Reply::Put { id, ok } => ("put", crate::node::put(&mut g, id, ok).1),
                upkeep::Reply::Updated { id, ok } => ("updated", crate::node::updated(&mut g, id, ok).1),
            };
            b.run(kind, &out);
            g.end(kind, &out);
            todo.extend(out);
        }
        if rekeyed.is_none() && crate::testhost::said(&g.m).iter().any(|l| l.starts_with("files-rekeyed")) {
            rekeyed = Some(w);
        }
    }
    if std::env::var("K90_TRACE").is_ok() {
        for l in identity::upkeep_trace_lines(&g.m).iter().filter(|l| l.contains("Makers") || l.contains("door: background")) {
            eprintln!("   {l}");
        }
    }
    (rekeyed, b.min, b.skipped)
}

/// A FILES RE-KEY FINISHES IN TIME (FOUNDATION §3), the k90 shape with NO page open, back to back: this node's ledger low
/// from the runs before. Whether the file is this node's own share or the other member's taken over, it is re-keyed
/// within `CROSS_DEVICE_MS` (300 s: 5 wake-ups from the removal's) and freenet's bucket skips no wake-up. A part held for
/// the budget goes at the floor once held `HELD_MAX_MS` (its own share, the space read again first) or at once (a
/// takeover). The starts are the ledger's MEASURED at a hold, live k90 back to back on this build's first cut: A (fz)
/// 5.65 s (r3), 5.15 s (r5); C's node, taking over, at the median of its lowest per run in the 12-11 spend series, 7.0 s.
/// (From 3.5–4.9 s — 8d4486a's r3 — a part cannot go without freenet refusing wake-ups, `duty::FLOOR_KEEP_US`: there the
/// other member's node takes it, on its own budget.) CONTROL: held for the reserve as 8d4486a held it (no floor) — not
/// re-keyed within 300 s from the same start.
#[test]
fn a_files_rekey_with_no_page_open_finishes_in_time_back_to_back() {
    // (`by`: the wake-up it must be re-keyed by — 5, inside the 300 s; from 5.15 s its own share alone takes longer, 6
    // (10 before the refill was re-measured with commits charged, 12-21: nothing kept out, not 3 ms/s): in k90 the other
    // member's node has taken it over by then, on its own budget — the 7.0 s case.)
    for (start, turn, by) in [(5_650_000, 0, 5), (7_000_000, 1, 5), (5_150_000, 0, 6)] {
        let (rekeyed, min, skipped) = k90_shaped(start, turn);
        crate::rekey_round::NO_FLOOR.with(|f| f.set(true));
        let control = k90_shaped(start, turn);
        crate::rekey_round::NO_FLOOR.with(|f| f.set(false));
        eprintln!("k90 SHAPE (ledger and bucket at {} ms, turn {turn}): re-keyed by wake-up {rekeyed:?}, bucket lowest {} ms, skipped {skipped:?}; CONTROL (no floor): {:?}, lowest {} ms, skipped {:?}", start / 1000, min / 1000, control.0, control.1 / 1000, control.2);
        // (Turn 1: taken over `TAKEOVER_MS` after first seen due — wake-up 2 — so 5 wake-ups from the removal's.)
        assert!(rekeyed.is_some_and(|w| w <= by), "start {} ms, turn {turn}: re-keyed by {rekeyed:?}, past wake-up {by}", start / 1000);
        assert!(skipped.is_empty(), "start {} ms, turn {turn}: wake-ups skipped {skipped:?}", start / 1000);
        if turn == 0 {
            assert!(control.0.is_none_or(|w| w > by), "control: held for the reserve, re-keyed by {:?}", control.0);
        }
    }
}

/// A host whose runs COMMIT as the node's do (`commit::flush` over a kept store and its journal), each charged run's
/// commit priced as the delegate's entry prices it (`duty::commit_charge` over `commit::plan`), and FREENET's bucket
/// beside it: each run charged its own time and inline work as the ledger models them (`duty::run_us`, `INSTANCE_US`,
/// `inline` — taken as given here) and its commit's writes at their MEASURED mean (`WRITE_MEASURED_US`) — so the two
/// differ by the commit alone.
struct Committing {
    m: Secrets,
    run: BTreeMap<Vec<u8>, ()>,
    kept: Secrets,
    j: crate::commit::Journal,
    b: Bucket,
    /// The most the ledger read ABOVE freenet's bucket after a run (µs), and at which run.
    over: (i64, usize),
    runs: usize,
    writes: usize,
}
/// A secret write, as freenet charged it: the mean of 2453 (the `spend` build, live k90 on 7fd97fa, fz and fx, 12-21).
const WRITE_MEASURED_US: i64 = 10_600;
impl craftworks_identity::Host for Committing {
    fn get_secret(&self, key: &[u8]) -> Option<Vec<u8>> {
        self.m.get_secret(key)
    }
    fn set_secret(&mut self, key: &[u8], value: &[u8]) -> bool {
        self.run.insert(key.to_vec(), ());
        self.m.set_secret(key, value)
    }
    fn run_writes(&self) -> usize {
        self.run.len()
    }
}
impl Committing {
    /// A node's secrets, committing as the node's entry does from here on (no journal yet); its own bucket unused.
    fn over(h: Secrets) -> Committing {
        let kept = h.clone();
        Committing { m: h, run: BTreeMap::new(), kept, j: Default::default(), b: Bucket { bal: 10_000_000, t_ms: 0, min: 10_000_000, skipped: Vec::new(), spent: 0 }, over: (i64::MIN, 0), runs: 0, writes: 0 }
    }
    fn begin(&mut self) {
        crate::duty::run_began(1);
        crate::duty::set_journal(&self.j);
    }
    /// The run of `kind` that sent `out` ends: its commit charged and made; freenet's bucket charged the same run.
    fn end(&mut self, kind: &str, out: &[Io]) {
        use craftworks_identity::Host;
        let writes = |s: &Self| -> BTreeMap<Vec<u8>, Vec<u8>> { s.run.keys().map(|k| (k.clone(), s.m.get_secret(k).unwrap_or_default())).collect() };
        // (As the delegate's entry: `spare` a free run or the balance high — `lib.rs` `flush`.)
        let spare = crate::duty::free() || crate::duty::balance(self) >= crate::duty::HIGH_US;
        let room = crate::duty::may_write_out(self);
        if crate::duty::run_charged() {
            let sizes = crate::commit::plan(&self.kept, &self.j, &writes(self), spare, room).sizes();
            crate::duty::commit_charge(self, &sizes);
        }
        let w = writes(self);
        self.run.clear();
        let n = crate::commit::flush(&mut self.kept, &mut self.j, w, spare, room);
        self.writes += n;
        self.runs += 1;
        let us = crate::duty::run_us(kind) + crate::duty::INSTANCE_US + crate::duty::inline(out) + n as i64 * WRITE_MEASURED_US;
        self.b.bal = (self.b.bal - us).max(-5_000_000);
        self.b.spent += us;
        self.b.min = self.b.min.min(self.b.bal);
        // (What the ledger holds to charge — a carried run's time, charged with the next run that writes — counted.)
        let over = crate::duty::balance(self) - crate::duty::carried_for_tests() - self.b.bal;
        if over > self.over.0 {
            self.over = (over, self.runs);
        }
    }
}

/// THE aa96 SHAPE (live k90 on 7fd97fa, fz 12-20 w72): a files re-key's part goes AT THE FLOOR on a node whose journal is
/// past its bound with small entries — so every run of the burst compacts, writing out `commit::OUT_A_RUN` of them — and
/// freenet, charging each run its commit's writes, refused this delegate's next 4 wake-ups (19:12:58–19:18:25) while
/// the ledger said 5.34 s. `(the wake-up it re-keyed by, wake-ups skipped, bucket lowest µs, the most the ledger read
/// above the bucket µs, runs, writes)`.
fn rekey_burst_committing(start: i64, journal_entries: usize) -> (Option<u64>, Vec<u64>, i64, i64, usize, usize) {
    use craftworks_identity::Host;
    let World { mut h, n: mut n2, .. } = world_of_shape(true, true, Shape::Removal);
    let member = SigningKey::from_bytes(&SEED).verifying_key().to_bytes();
    let (did, _) = identity::upkeep_account(&h, &member).expect("the account");
    let me = craftworks_account::did(&did);
    let other = (0x51u8..0xff).map(|b| craftworks_account::did(&[b; 32])).find(|o| craftworks_rules::admission::turn("file1", &[me.clone(), o.clone()], &me) == 0).expect("a member of that turn");
    h.set_secret(&upkeep::roster_key(&member, &SPACE), &serde_json::to_vec(&vec![me.clone(), other]).unwrap());
    identity::upkeep_set_clock(&mut h, 1_800_000_000);
    crate::duty::set_balance_for_tests(&mut h, start);
    // (The store the node starts from, and its journal: past `JOURNAL_MAX` with `journal_entries` small entries — what
    // runs left in it, a door's or a feed's word each, ~200 B.)
    let mut kept = h.clone();
    let mut j = crate::commit::Journal::default();
    let junk: BTreeMap<Vec<u8>, Vec<u8>> = (0..journal_entries).map(|i| (format!("door/e/junk{i:06}").into_bytes(), vec![7u8; 190])).collect();
    // (Committed a few at a time — segments then compactions, as runs made it — until it holds them all.)
    for chunk in junk.into_iter().collect::<Vec<_>>().chunks(64) {
        crate::commit::flush(&mut kept, &mut j, chunk.iter().cloned().collect(), true, true);
    }
    let mut g = Committing { m: h, run: BTreeMap::new(), kept, j, b: Bucket { bal: start, t_ms: 0, min: start, skipped: Vec::new(), spent: 0 }, over: (i64::MIN, 0), runs: 0, writes: 0 };
    let mut rekeyed = None;
    let mut todo: Vec<Io> = Vec::new();
    for w in 0..12u64 {
        identity::upkeep_set_clock(&mut g.m, 1_800_000_000 + 60 * w);
        // (The upkeep clock moves a minute at each wake-up — the ledger refills by it — and so does the bucket.)
        let Some(mut t) = g.b.admits(60_000 * (w + 1)) else {
            g.b.skipped.push(w);
            continue;
        };
        g.begin();
        let (_, out) = crate::node::wakeup(&mut g);
        g.end("wake", &out);
        todo.extend(out);
        let mut steps = 0;
        while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
            steps += 1;
            assert!(steps < 5000, "the calls end");
            t += 30;
            g.b.to(t);
            g.begin();
            let (kind, out) = match n2.answer(&io) {
                upkeep::Reply::Got { id, state } => ("got", crate::node::got(&mut g, id, state).map(|x| x.2).unwrap_or_default()),
                upkeep::Reply::Put { id, ok } => ("put", crate::node::put(&mut g, id, ok).1),
                upkeep::Reply::Updated { id, ok } => ("updated", crate::node::updated(&mut g, id, ok).1),
            };
            g.end(kind, &out);
            todo.extend(out);
        }
        if rekeyed.is_none() && crate::testhost::said(&g.m).iter().any(|l| l.starts_with("files-rekeyed")) {
            rekeyed = Some(w);
        }
        if std::env::var("AA96_TRACE").is_ok() {
            eprintln!("   w{w}: ledger {} ms, bucket {} ms, journal {} B, runs {} writes {}", crate::duty::balance(&g.m) / 1000, g.b.bal / 1000, g.j.bytes(), g.runs, g.writes);
        }
    }
    if std::env::var("AA96_TRACE").is_ok() {
        for l in identity::upkeep_trace_lines(&g.m).iter().filter(|l| l.contains("Kick") || l.contains("piece") || l.contains("door: background")) {
            eprintln!("   {l}");
        }
    }
    (rekeyed, g.b.skipped, g.b.min, g.over.0, g.runs, g.writes)
}

/// A RUN's COMMIT IS CHARGED BY ITS WRITES, AND A PART PRICED WITH THE COMPACTIONS IT WILL CAUSE (`duty::commit_charge`,
/// `duty::commit_outlook`; FOUNDATION §3 "A NODE's BACKGROUND WORK IS PACED"). The aa96 shape: a re-key's part held for
/// the budget goes at the floor (its own share, `rekey_round::HELD_MAX_MS`) from a ledger of 5.65 s, on a node whose
/// journal is past its bound with small entries. On freenet's bucket charging every run's commit at the measured
/// 10.6 ms a write: the ledger never reads above the bucket, no wake-up is skipped, and the file is still re-keyed.
/// CONTROL (`COMMIT_FLAT`: 7fd97fa's ledger, each commit one write and no compaction foreseen): the same burst — the
/// ledger reads seconds above freenet's bucket and wake-ups are skipped.
#[test]
fn a_rekey_burst_on_a_full_journal_is_charged_its_commits_and_skips_no_wake_up() {
    const START: i64 = 5_650_000;
    const ENTRIES: usize = 2_900;
    let (rekeyed, skipped, min, over, runs, writes) = rekey_burst_committing(START, ENTRIES);
    crate::duty::COMMIT_FLAT.with(|f| f.set(true));
    let control = rekey_burst_committing(START, ENTRIES);
    crate::duty::COMMIT_FLAT.with(|f| f.set(false));
    eprintln!("aa96 SHAPE ({ENTRIES} journal entries, ledger and bucket at {} ms): re-keyed by wake-up {rekeyed:?}, skipped {skipped:?}, bucket lowest {} ms, ledger above the bucket at most {} ms, {runs} runs {writes} writes; CONTROL (commit flat): re-keyed by {:?}, skipped {:?}, lowest {} ms, ledger above at most {} ms, {} runs {} writes", START / 1000, min / 1000, over / 1000, control.0, control.1, control.2 / 1000, control.3 / 1000, control.4, control.5);
    assert!(skipped.is_empty(), "wake-ups skipped: {skipped:?}");
    // (Within one idle wake-up: the ledger carries one — no write, `duty::ran` — that this bucket charges at its modelled
    // 123 ms; measured live, an idle wake-up's whole is ~27 ms, m6 fz 12-21.)
    assert!(over <= crate::duty::run_us("wake") + crate::duty::INSTANCE_US, "the ledger read {} ms above freenet's bucket", over / 1000);
    assert!(rekeyed.is_some(), "never re-keyed");
    assert!(control.3 > 1_000_000, "control: the ledger read at most {} ms above the bucket", control.3 / 1000);
    assert!(!control.1.is_empty(), "control: no wake-up skipped");
}

/// EVERY MEMBER's NODE RE-KEYS EVERY DUE ROW AT ONCE, AND THE PIECES CONVERGE (owner 12-20): a space of 6 files and 3
/// members, this member's node one of them (nothing paced: the duty gate is apart). Every file is re-keyed in the
/// removal's first wake-up — no row waits on another member's rank — and the re-key is the same whoever makes it: run
/// as a member of another list (another rank for every row), every file gets the same key and root contract. CONTROL
/// (`SHARED`, the share's rule 12-10 to 12-20): only this node's share before the others' 60 s, the rest after.
#[test]
fn every_node_rekeys_every_due_row_at_once_and_the_pieces_converge() {
    let others = vec![craftworks_account::did(&[0x51; 32]), craftworks_account::did(&[0x52; 32])];
    let other_list = vec![craftworks_account::did(&[0x61; 32])];
    crate::door::NO_PACE.with(|f| f.set(true));
    crate::door::NO_READ_PACE.with(|f| f.set(true));
    let (share, before, _, all, pieces) = rekey_pieces(6, &others);
    let (_, before_b, _, _, pieces_b) = rekey_pieces(6, &other_list);
    crate::rekey_round::SHARED.with(|f| f.set(true));
    let control = shared_rekey(6, &others);
    crate::rekey_round::SHARED.with(|f| f.set(false));
    crate::door::NO_PACE.with(|f| f.set(false));
    crate::door::NO_READ_PACE.with(|f| f.set(false));
    eprintln!("EVERY ROW AT ONCE, 6 files, 3 members: re-keyed before 60 s {before} (as another list's member {before_b}), every file by wake-up {all:?}; pieces alike {}. CONTROL (share): its share {share}, re-keyed before 60 s {}, every file by {:?}", pieces == pieces_b, control.1, control.3);
    assert_eq!((before, before_b), (6, 6), "every due row at once");
    assert_eq!(all, Some(0), "every file in the removal's first wake-up");
    assert_eq!(pieces.len(), 6);
    assert_eq!(pieces, pieces_b, "whoever re-keys a row makes the same pieces");
    assert!(control.1 == share && share < 6, "control: the share's rule — {} re-keyed before 60 s, its share {share}", control.1);
}

// ---- G2c 4a: THE ACCOUNT's OWN TABLES (`Reading::of_account`) — as storage.js keeps them: each device's CATALOG
// (`tables`, by its name, the names seed's key, no generation), its FEED at the name blinded under
// `table_key(names, name, 0)`, rows sealed with the account's generation (`epoch_table_key`).

const ACCOUNT: [u8; 32] = [0xAC; 32];
const NAMES: [u8; 32] = [0x4E; 32];

/// A device's feed of one of the account's own tables, as a page writes it.
fn account_feed(k: &SigningKey, name: &str, epochs: &[(u64, [u8; 32])]) -> Feed {
    let key = identity::table_key(&NAMES, name, 0);
    let label = if name == identity::CATALOG { name.to_string() } else { identity::blind_name(&key, name) };
    let mut o = data::Open::new(TAIL, &k.verifying_key().to_bytes(), &label);
    o.set_table_key(key);
    if name != identity::CATALOG {
        for (e, s) in epochs {
            o.epoch_key(*e, Some(identity::epoch_table_key(s, name)), true);
        }
    }
    Feed { key: k.clone(), o }
}
fn account_catalog(net: &mut Net, k: &SigningKey, tables: &[&str]) {
    let mut f = account_feed(k, identity::CATALOG, &[]);
    for t in tables {
        f.put(net, t, r#"{"at":1,"b":1}"#, None);
    }
}
fn read_account(net: &Net, writers: Vec<[u8; 32]>, epochs: &BTreeMap<u64, [u8; 32]>) -> (Reading, BTreeMap<String, String>) {
    let (mut r, first) = Reading::of_account_writers(&codes(), ACCOUNT, NAMES, epochs.clone(), writers, &["files"]);
    run(&mut r, first, net);
    r.writing = epochs.keys().max().copied();
    let rows = r.rows("files").into_iter().map(|(k, v)| (String::from_utf8(k).unwrap(), String::from_utf8(v.value).unwrap())).collect();
    (r, rows)
}

/// THE ACCOUNT's `files` READ AS A PAGE's: every current device's feed merged (a version over another's), found through
/// its catalog at its blinded name; a device's feed sealed with a generation not held does not read whole
/// (`table_read_whole` false — what an absent salt is judged on). CONTROL: the same read as a SPACE's (its names, its
/// keys) finds none of it.
#[test]
fn the_accounts_own_files_read_as_its_devices_feeds_merged() {
    let g: [(u64, [u8; 32]); 2] = [(1 << 24, [0x21; 32]), ((1 << 24) + 1, [0x22; 32])];
    let (a, b) = (writer(1), writer(2));
    let mut net = Net::default();
    account_catalog(&mut net, &a, &["files"]);
    let mut fa = account_feed(&a, "files", &g[..1]);
    fa.put(&mut net, "salt", "S", None);
    let f1 = fa.put(&mut net, "k/f1", "A's f1", None);
    account_catalog(&mut net, &b, &["files"]);
    let mut fb = account_feed(&b, "files", &g);
    fb.put(&mut net, "k/f1", "B's f1", Some(f1));
    fb.put(&mut net, "k/f2", "B's f2", None);
    let all: BTreeMap<u64, [u8; 32]> = g.into_iter().collect();
    let (r, rows) = read_account(&net, vec![pubkey(&a), pubkey(&b)], &all);
    assert!(r.done(), "{:?}", r.feeds_unread);
    let want: BTreeMap<String, String> = [("salt", "S"), ("k/f1", "B's f1"), ("k/f2", "B's f2")].into_iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
    assert_eq!(rows, want);
    assert!(r.table_read_whole("files"));
    // A device holding only the first generation: B's feed does not read whole.
    let first: BTreeMap<u64, [u8; 32]> = g[..1].iter().copied().collect();
    let (r, rows) = read_account(&net, vec![pubkey(&a), pubkey(&b)], &first);
    assert!(!r.table_read_whole("files"), "a feed sealed under a generation not held: not whole ({rows:?})");
    // CONTROL: read as a space (`x<id12>-files`, `space_table_key`) — nothing of the account's tables found.
    let (mut s, first) = Reading::new(&codes(), ACCOUNT, all, vec![pubkey(&a), pubkey(&b)], &["files"]);
    run(&mut s, first, &net);
    assert!(s.rows("files").is_empty(), "the account's tables are not a space's");
}

/// THE NODE WRITES ITS OWN DEVICE's FEED of the account's `files`: listed in its catalog first when new (no writers bag),
/// then the rows — and they read back as a page reads them. A device with NO catalog yet: refused (a page makes it).
#[test]
fn upkeep_writes_its_own_feed_of_the_accounts_files() {
    let (mut h, member) = node();
    let me = SigningKey::from_bytes(&SEED).verifying_key().to_bytes();
    let g: BTreeMap<u64, [u8; 32]> = [(1 << 24, [0x21; 32])].into_iter().collect();
    let gv: Vec<(u64, [u8; 32])> = g.clone().into_iter().collect();
    let other = writer(2);
    let mut net = Net::default();
    account_catalog(&mut net, &other, &["files"]);
    let mut fo = account_feed(&other, "files", &gv);
    fo.put(&mut net, "k/x", "theirs", None);
    let rows = vec![(b"salt/0".to_vec(), Some(b"00".to_vec())), (b"k/x".to_vec(), Some(b"mine over theirs".to_vec()))];
    // No catalog of this device: refused.
    let (mut r, _) = read_account(&net, vec![pubkey(&other), me], &g);
    let e = write::rows(&mut h, &member, &codes(), &mut r, "files", &rows, [1; 12], false, true).unwrap_err();
    assert!(e.contains("a page makes it"), "{e}");
    // Its catalog made (by a page), not listing `files`: listed first, then the feed.
    let me_key = SigningKey::from_bytes(&SEED);
    account_catalog(&mut net, &me_key, &["spaces"]);
    let put = |net: &mut Net, r: &Reading| {
        for (n, label) in [("files", identity::blind_name(&identity::table_key(&NAMES, "files", 0), "files")), ("tables", "tables".to_string())] {
            if let Some((Some(st), _)) = r.own(&me, n) {
                net.0.insert(data::Open::new(TAIL, &me, &label).id_bytes(), st);
            }
        }
    };
    let (mut r, _) = read_account(&net, vec![pubkey(&other), me], &g);
    let Next::More(listing) = write::rows(&mut h, &member, &codes(), &mut r, "files", &rows, [1; 12], false, true).unwrap() else { panic!("listed first") };
    assert!(!listing.io.iter().any(|io| matches!(io, Io::Put { code: upkeep::Code::Bag, .. })), "no writers bag for the account");
    put(&mut net, &r);
    let Next::Done(_) = write::rows(&mut h, &member, &codes(), &mut r, "files", &rows, [2; 12], false, true).unwrap() else { panic!("then the rows") };
    put(&mut net, &r);
    let (_, got) = read_account(&net, vec![pubkey(&other), me], &g);
    assert_eq!(got.get("k/x").map(String::as_str), Some("mine over theirs"), "{got:?}");
    assert_eq!(got.get("salt/0").map(String::as_str), Some("00"));
}

/// A DEVICE DROPPED FROM THIS NODE's ACCOUNT IS RECORDED DEPARTED BY ITS NODE (G2c 4a — moderation.js `retire`, the page's
/// 6-hourly job and `membership.remove`'s, before): an account with devices A and B, B removed (the key log rotated, A
/// credentialed again — B in the devices contract, a credential of the old key: `account::devices_ever`). B wrote the
/// space's `acts` (2 rows) and `files` (1). A's node reading the space for its own account (`retire_of`) reads B's
/// catalog and every feed it lists — counted for no row (B's acts are no writer's) — and its keys round owes `departed`
/// and `pub-departed` the page's row `<B hex>` → `{ did, heads: { acts: 2, files: 1 }, at }`. Once a departed row names
/// B, B is read as departed, never retiring again. CONTROLS: `NO_RETIRE_READ` — B's catalog never asked, nothing
/// owed; `NO_RETIRE` — read, nothing owed (moderation.js `retire` the only recorder, as before).
#[test]
fn g2c4a_a_device_dropped_from_this_account_is_recorded_departed_by_its_node() {
    use craftworks_identity::Host;
    fn with<T>(flag: &'static std::thread::LocalKey<std::cell::Cell<bool>>, f: impl FnOnce() -> T) -> T {
        flag.with(|x| x.set(true));
        let out = f();
        flag.with(|x| x.set(false));
        out
    }
    let words = [0x23u8; 16];
    let log0 = craftworks_idlog_contract::Log { events: vec![craftworks_account::inception(&words).unwrap()] };
    let did = log0.events[0].id();
    let me = craftworks_account::did(&did);
    let owner = craftworks_account::owner_seed(&words).unwrap();
    let (a, b) = (writer(0x41), writer(0x42));
    let creds0 = vec![identity::credential(&did, &pubkey(&a), &[1], &owner), identity::credential(&did, &pubkey(&b), &[2], &owner)];
    let rotated = craftworks_account::rotate(&log0, &words).unwrap();
    let again = craftworks_account::reissue(&did, &rotated, &words, &creds0[..1]).unwrap();
    let s0 = [0x10; 32];
    let epochs = [(0, s0)];
    let (acts, files, departed) = (table::table_name(&SPACE, "acts"), table::table_name(&SPACE, "files"), table::table_name(&SPACE, "departed"));
    let world = |b_departed: bool| {
        let mut net = Net::default();
        net.0.insert(upkeep::id_of(&contract_keys::code_hash(IDLOG), &did), rotated.encode());
        let dev = upkeep::id_of(&contract_keys::code_hash(DEVICES), &craftworks_devices_contract::params(&did, &contract_keys::code_hash(IDLOG)));
        net.0.insert(dev, craftworks_devices_contract::encode(&creds0.iter().chain(&again).cloned().collect::<Vec<_>>()));
        let data_key = SigningKey::from_bytes(&craftworks_account::data_seed(&words).unwrap());
        let mut card = data::Open::new(TAIL, &data_key.verifying_key().to_bytes(), "card");
        card.public = true;
        let (seq, hh) = card.prepare(vec![tail::Op::Set { key: b"devices".to_vec(), value: b"1".to_vec() }]).unwrap();
        let pp = craftec_register_contract::wire::Params::parse(&card.params).unwrap();
        card.commit(data_key.sign(&pp.signed_message(false, seq, &hh)).to_bytes()).unwrap();
        net.0.insert(card.id_bytes(), card.state());
        // A: its acts (and, once B is recorded, the departed row naming B).
        catalog(&mut net, &a, &epochs, if b_departed { &["acts", "departed"] } else { &["acts"] });
        let mut fa = Feed::new(&a, &acts, &blinded("acts"), &epochs);
        fa.put(&mut net, "a1", "A's act", None);
        if b_departed {
            let mut da = Feed::new(&a, &departed, &blinded("departed"), &epochs);
            da.put(&mut net, &table::hex(&pubkey(&b)), &serde_json::json!({ "did": me, "heads": { acts.clone(): 2, files.clone(): 1 }, "at": 1 }).to_string(), None);
        }
        // B, dropped: two acts and a file row.
        catalog(&mut net, &b, &epochs, &["acts", "files"]);
        let mut fb = Feed::new(&b, &acts, &blinded("acts"), &epochs);
        fb.put(&mut net, "b1", "B's act", None);
        fb.put(&mut net, "b2", "B's act after it was dropped", None);
        let mut ff = Feed::new(&b, &files, &blinded("files"), &epochs);
        ff.put(&mut net, "k/b", "B's file", None);
        writers_bag(&mut net, &s0, &[pubkey(&a), pubkey(&b)]);
        net
    };
    let b_catalog = data::Open::new(TAIL, &pubkey(&b), &table::table_name(&SPACE, "tables")).id_bytes();
    let read = |net: &Net, no_read: bool| {
        let (mut r, first) = Reading::of_members(&codes(), SPACE, epochs.into_iter().collect(), &[did], &["acts"]);
        r.retire_of = Some(me.clone());
        let asked = if no_read { with(&table::NO_RETIRE_READ, || run(&mut r, first, net)) } else { run(&mut r, first, net) };
        (r, asked)
    };
    let owed = |r: &Reading, no_retire: bool| {
        let mut h = crate::testhost::Map::default();
        let member = [0x77; 32];
        if no_retire {
            with(&upkeep::keys_round::NO_RETIRE, || upkeep::keys_round::retire_dropped_in(&mut h, r, &member, &SPACE, "Makers"));
        } else {
            upkeep::keys_round::retire_dropped_in(&mut h, r, &member, &SPACE, "Makers");
        }
        let _ = h.get_secret(b"");
        upkeep::keys_round::departed_owed(&h, &member, &SPACE)
    };
    let net = world(false);
    let (r, asked) = read(&net, false);
    assert!(r.done(), "the read finished: {:?}", r.feeds_unread);
    assert_eq!(r.writer_dids().iter().map(|(n, _)| *n).collect::<Vec<_>>(), vec![pubkey(&a)], "B is no current writer");
    assert!(asked.contains(&b_catalog), "B's catalog read for where it stands");
    let rows: Vec<String> = r.rows("acts").keys().map(|k| String::from_utf8(k.clone()).unwrap()).collect();
    assert_eq!(rows, vec!["a1".to_string()], "B's acts count for no row (a dropped device writes nothing that counts)");
    let heads = r.retired_heads().expect("every feed of B read");
    let want: BTreeMap<String, u64> = [(acts.clone(), 2), (files.clone(), 1)].into_iter().collect();
    assert_eq!(heads, vec![(pubkey(&b), want.clone())], "where B stands: every feed it lists");
    let o = owed(&r, false);
    for t in ["departed", "pub-departed"] {
        let rows = &o.iter().find(|(x, _)| x == t).unwrap_or_else(|| panic!("{t} owed: {o:?}")).1;
        assert_eq!(rows.len(), 1, "{t}: one row");
        assert_eq!(rows[0].0, table::hex(&pubkey(&b)).into_bytes(), "{t}: keyed by B");
        let v: serde_json::Value = serde_json::from_slice(rows[0].1.as_ref().unwrap()).unwrap();
        assert_eq!((v["did"].as_str(), v["heads"][&acts].as_u64(), v["heads"][&files].as_u64()), (Some(me.as_str()), Some(2), Some(1)), "{t}: the page's shape");
    }
    // ONCE: a departed row naming B — B read as departed (capped), not retiring; nothing owed again.
    let (r2, _) = read(&world(true), false);
    assert_eq!(r2.retired_heads(), Some(Vec::new()), "B capped: not read as retiring again");
    assert!(owed(&r2, false).is_empty(), "nothing owed once recorded");
    let rows: Vec<String> = r2.rows("acts").keys().map(|k| String::from_utf8(k.clone()).unwrap()).collect();
    assert_eq!(rows, vec!["a1".to_string(), "b1".to_string(), "b2".to_string()], "B's rows count up to its cap once recorded");
    // CONTROLS.
    let (r3, asked) = read(&net, true);
    assert!(!asked.contains(&b_catalog) && owed(&r3, false).is_empty(), "control (`NO_RETIRE_READ`): B never read, nothing owed");
    assert!(owed(&r, true).is_empty(), "control (`NO_RETIRE`): nothing owed — only a page recorded it");
}
