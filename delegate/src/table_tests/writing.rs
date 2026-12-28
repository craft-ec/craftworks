//! WRITING this member's own feed with no page open.

use super::*;

// ---- R4b: writing this member's own feed with no page open ----


/// (The tests' one host: `testhost::Map`.)
pub(crate) const SEED: [u8; 32] = [0x31; 32];
pub(crate) const DATA: [u8; 32] = [0xD1; 32];
/// A node holding a member (its data seed too); the member's public key.
pub(crate) fn node() -> (Secrets, [u8; 32]) {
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
    for w in 0..writes {
        let rows: Vec<(Vec<u8>, Option<Vec<u8>>)> = (0..rows_each).map(|i| (format!("op{w:02}-{i:02}").into_bytes(), Some(b"an operation".to_vec()))).collect();
        let mut r = read(&net);
        let mut blocks_put = false;
        for _ in 0..8 {
            let sent = match write::rows(&mut h, &member, &codes(), &mut r, "pub-keyops", &rows, blocks_put, true) {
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
    let Next::More(listing) = write::rows(&mut h, &member, &codes(), &mut r, "files", &rows, false, true).unwrap() else { panic!("listed first") };
    let (bp, bag) = listing.io.iter().find_map(|io| match io { Io::Put { code: upkeep::Code::Bag, params, state } => Some((params.clone(), state.clone())), _ => None }).expect("in the writers bag before its catalog");
    // (Listed AGAIN by a round made again: the same bytes, no entry more — 12-27, a list full of one device's entries.)
    let (mut again, _) = read_files(&net, writers.clone(), &epochs);
    let Next::More(twice) = write::rows(&mut h, &member, &codes(), &mut again, "files", &rows, false, true).unwrap() else { panic!("listed again") };
    assert!(twice.io.iter().any(|io| matches!(io, Io::Put { code: upkeep::Code::Bag, state, .. } if *state == bag)));
    // READ BY ANY MEMBER, whatever epochs it holds — none here (10-16: sealed with epoch 0's key, a member without it
    // read nothing of what the node listed).
    let items = craftworks_bag_contract::read(&bp, &bag).expect("a bag state");
    let item = craftworks_bag_contract::payload(&items[0]);
    let w = table::open_bag_item(&SPACE, &Default::default(), "writers", item).expect("the writers item opens with no epoch held");
    assert_eq!(w["w"], table::hex(&me));
    apply(&mut net, &r, &listing, &me, "files");
    let Next::Done(sent) = write::rows(&mut h, &member, &codes(), &mut r, "files", &rows, false, true).unwrap() else { panic!("then the rows") };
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
    for half in [&many[..20], &many[20..]] {
        // Called until its rows are written: each step answered before the next (a flush: its blocks, then its step).
        let mut blocks_put = false;
        for _ in 0..6 {
            match write::rows(&mut h, &member, &codes(), &mut r, "files", half, blocks_put, true).unwrap() {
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

    // A STEP SIGNED AND LOST (its write never landed): waited for (`write::UNREAD_WAIT` wake-ups), then the next write
    // goes past it as a whole state, not wedged.
    let (mut r, _) = read_files(&net, writers.clone(), &epochs);
    let lost = write::rows(&mut h, &member, &codes(), &mut r, "files", &[(b"k/lost".to_vec(), Some(b"never landed".to_vec()))], false, true).unwrap();
    assert!(matches!(lost, Next::Done(_)), "signed (and then lost: not applied to the network)");
    let after = [(b"k/after".to_vec(), Some(b"written past it".to_vec()))];
    for _ in 0..write::UNREAD_WAIT {
        let (mut r, _) = read_files(&net, writers.clone(), &epochs);
        assert!(write::rows(&mut h, &member, &codes(), &mut r, "files", &after, false, true).is_err(), "it may still be on its way");
        identity::upkeep_woke(&mut h);
        write::woke(&mut h);
    }
    let (mut r, _) = read_files(&net, writers.clone(), &epochs);
    let Next::Done(past) = write::rows(&mut h, &member, &codes(), &mut r, "files", &after, false, true).unwrap() else { panic!("written") };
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
