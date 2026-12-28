//! READING a space's table: feeds merged, departed writers capped.

use super::*;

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
