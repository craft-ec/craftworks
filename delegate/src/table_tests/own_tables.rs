//! The account's OWN tables.

use super::*;

/// A DONE STANDS FOR A WHILE, THE ROW DECIDES: a row still due ten minutes after its done was first read here is re-keyed
/// here, with the same pieces; before that it is skipped.
#[test]
fn a_row_still_due_long_after_its_done_is_rekeyed_here() {
    let others = vec![craftworks_account::did(&[0x51; 32])];
    crate::duty::NO_CAP.with(|f| f.set(true));
    let pieces = rekey_pieces(4, &others).4;
    let dones: std::collections::BTreeSet<[u8; 32]> = LIST_POSTS.with(|l| l.borrow().iter().filter(|x| x.0 == "done").map(|x| x.1).collect());
    LIST_SEEN.with(|l| *l.borrow_mut() = Some((dones.clone(), dones)));
    let early = rekey_pieces(4, &others).4;
    WAKES.with(|x| x.set(crate::rekey_round::CLOSED_FOR_MS / 60_000 + 3));
    let late = rekey_pieces(4, &others).4;
    WAKES.with(|x| x.set(10));
    LIST_SEEN.with(|l| *l.borrow_mut() = None);
    crate::duty::NO_CAP.with(|f| f.set(false));
    assert!(early.is_empty(), "skipped while the row may be on its way: {early:?}");
    assert_eq!(late, pieces, "still due: re-keyed here, the same pieces");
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
    let e = write::rows(&mut h, &member, &codes(), &mut r, "files", &rows, false, true).unwrap_err();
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
    let Next::More(listing) = write::rows(&mut h, &member, &codes(), &mut r, "files", &rows, false, true).unwrap() else { panic!("listed first") };
    assert!(!listing.io.iter().any(|io| matches!(io, Io::Put { code: upkeep::Code::Bag, .. })), "no writers bag for the account");
    put(&mut net, &r);
    let Next::Done(_) = write::rows(&mut h, &member, &codes(), &mut r, "files", &rows, false, true).unwrap() else { panic!("then the rows") };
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
