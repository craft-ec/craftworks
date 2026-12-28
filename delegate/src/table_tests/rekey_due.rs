//! WHAT IS DUE a re-key, and when a new salt is.

use super::*;

// ---- R4c: what is due, and when a new salt is ----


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

/// EACH WRITER's ACTS ITS OWN (`rows_each`): another member's row under the key of the owner's act, naming it as the one
/// it replaces, is the table's current version (`rows`) and yet takes nothing from the owner's act in the replay.
#[test]
fn a_members_row_under_an_acts_key_does_not_stand_in_for_it() {
    let s0 = [0x10; 32];
    let ep = [(0, s0)];
    let (owner, other) = (writer(1), writer(2));
    let (owner_did, other_did) = ("did:craftec:owner".to_string(), "did:craftec:other".to_string());
    let mut net = Net::default();
    catalog(&mut net, &owner, &ep, &["acts"]);
    catalog(&mut net, &other, &ep, &["acts"]);
    let feed = |w| Feed::new(w, &table::table_name(&SPACE, "acts"), &blinded("acts"), &ep);
    let (mut a, mut b) = (feed(&owner), feed(&other));
    let first = a.put(&mut net, "a1", &serde_json::json!({ "at": 10, "act": "added", "did": "did:craftec:new" }).to_string(), None);
    b.put(&mut net, "a1", &serde_json::json!({ "at": 11, "act": "none" }).to_string(), Some(first));
    writers_bag(&mut net, &s0, &[pubkey(&owner), pubkey(&other)]);
    let roster = vec![(pubkey(&owner), owner_did.clone()), (pubkey(&other), other_did)];
    let (mut r, first) = Reading::new(&codes(), SPACE, ep.into_iter().collect(), roster.iter().map(|(w, _)| *w).collect(), &["acts", "pub-acts"]);
    run(&mut r, first, &net);
    assert_eq!(r.rows("acts")[b"a1".as_slice()].id.0, pubkey(&other), "control: the current version is the other's");
    assert_eq!(rekey::acts(&r, "acts").len(), 2);
    assert!(rekey::governance(&r, &roster, &owner_did, 100).roster.contains("did:craftec:new"), "the owner's act stands");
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
