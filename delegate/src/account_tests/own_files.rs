//! The account's OWN FILES: their salt, their catalog, an upload to a space since left.

use super::*;

/// This device's CATALOG of the account's own tables, as its page made it (listing nothing yet): the node lists `files`.
pub(crate) fn own_catalog(w: &mut World) {
    let names = identity::upkeep_names(&w.h, &w.member).expect("the names seed");
    let key = SigningKey::from_bytes(&SEED);
    let mut o = data::Open::new(TAIL, &w.member, identity::CATALOG);
    o.set_table_key(identity::table_key(&names, identity::CATALOG, 0));
    let env = craftworks_feed::envelope((w.member, 1), None, Some(br#"{"at":1,"b":1}"#));
    let (seq, hh) = o.prepare_row(b"spaces", &env).unwrap();
    let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
    o.commit(key.sign(&p.signed_message(false, seq, &hh)).to_bytes()).unwrap();
    w.net.seed_tail(&o);
    let data = w.data;
    own_directory(w, &data, true);
    // (Its mandate handed — a member whose page handed none is passed over; no space: its own files only.)
    identity::serve(&mut w.h, Request::UpkeepMandate { me: craftworks_account::did(&w.did), spaces: Vec::new(), spent: Vec::new() }, [9; 32]);
}
/// The account's DIRECTORY under the data key `data` (storage.js `directory`): `node:<this device>` listed (`listed`) or
/// not — the devices whose catalog of the account's own tables was made.
pub(crate) fn own_directory(w: &mut World, data: &[u8; 32], listed: bool) {
    let names = identity::upkeep_names(&w.h, &w.member).expect("the names seed");
    let key = SigningKey::from_bytes(data);
    let mut o = data::Open::new(TAIL, &key.verifying_key().to_bytes(), identity::CATALOG);
    o.set_table_key(identity::table_key(&names, identity::CATALOG, 0));
    let row = if listed { format!("node:{}", hex(&w.member)) } else { "tables".to_string() };
    let (seq, hh) = o.prepare_rows(&[(row.into_bytes(), br#"{"at":1}"#.to_vec())]).unwrap();
    let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
    o.commit(key.sign(&p.signed_message(false, seq, &hh)).to_bytes()).unwrap();
    w.net.seed_tail(&o);
}
/// The files round driven to its end, every answer routed (`first`: what began it).
pub(crate) fn own_round(w: &mut World, first: Vec<Io>) -> Vec<Io> {
    let now = identity::upkeep_now_ms(&w.h).max(1_800_000_000_000);
    let mut sent = Vec::new();
    let mut todo = first;
    while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
        assert!(sent.len() < 5000, "the round ends");
        let reply = w.net.answer(&io);
        sent.push(io);
        let put = if let crate::upkeep::Reply::Put { id, ok } = &reply { Some((*id, *ok)) } else { None };
        todo.extend(crate::rekey_round::replied(&mut w.h, reply, now));
        if let Some((id, ok)) = put {
            crate::door::made_put(&mut w.h, &id, ok);
            todo.extend(crate::node::follow(&mut w.h));
        }
        todo.extend(crate::rekey_round::run_now(&mut w.h));
    }
    sent
}
/// The account's own `files` as a page reads them (this device's feed: the one the node writes).
pub(crate) fn own_files(w: &World) -> std::collections::BTreeMap<String, String> {
    let held = crate::rekey_round::Held::of(&w.h).expect("the codes");
    let names = identity::upkeep_names(&w.h, &w.member).unwrap();
    let epochs = identity::account_mls_epochs(&w.h, &w.member).into_iter().chain(identity::account_generations(&w.h, &w.member)).collect();
    let (mut r, mut todo) = crate::table::Reading::of_account_writers(&held.codes(), w.did, names, epochs, vec![w.member], &["files"]);
    while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
        let Io::Get { id, .. } = io else { panic!("a read only GETs") };
        todo.extend(r.got(&held.codes(), id, w.net.st.get(&id).cloned()));
    }
    r.rows("files").into_iter().map(|(k, v)| (String::from_utf8(k).unwrap(), String::from_utf8(v.value).unwrap())).collect()
}

/// THE ACCOUNT's OWN FIRST SALT IS ITS NODE's (G2c 4a — files.js `ownSalt` drew it at random: two devices uploading at
/// once, two salts numbered 0): a page's `Decide { space: none, why: salt }` begins the account's files round, which
/// writes `salt/0` + `salt` into this device's feed of the account's `files` — `rules::rekey::first_salt` of the account
/// tree's FIRST KEY CHANGE, the bytes any device reaching it writes (here: the tree as the channel makes it for B too).
/// Not asked: none written. CONTROL (`OWN_RANDOM_SALT`, the page's draw moved to each device): another salt.
#[test]
fn g2c4a_the_accounts_own_first_salt_is_written_by_its_node_from_the_trees_first_key_change() {
    let go = |random: bool| {
        let mut w = world(true);
        run(&mut w);
        own_catalog(&mut w);
        // NOT ASKED: a whole pass writes no salt.
        let first = crate::rekey_round::woke(&mut w.h);
        own_round(&mut w, first);
        assert!(!own_files(&w).contains_key("salt"), "no upload asked: no salt");
        let ask = |w: &mut World| crate::upkeep::decide_now(&mut w.h, w.member, None, identity::DECIDE_SALT, 1_800_000_000_000);
        let io = if random { with_switch(&crate::rekey_round::OWN_RANDOM_SALT, || { let io = ask(&mut w); own_round(&mut w, io) }) } else { let io = ask(&mut w); own_round(&mut w, io) };
        let _ = io;
        let (a, b) = (w.a.id.0.to_bytes(), w.b.id.0.to_bytes());
        let (_, secret) = tree_from_channel(&w, &[a, b]).first_generation().expect("A reaches the tree's first key change");
        let want = hex(&craftworks_rules::rekey::first_salt(&secret));
        let got = own_files(&w);
        (got.get("salt/0").cloned(), want, got.get("salt").cloned())
    };
    let (got, want, salt) = go(false);
    assert_eq!(got.as_deref(), Some(want.as_str()), "salt/0 from the first key change (salt row {salt:?})");
    assert_eq!(salt.and_then(|s| craftworks_rules::rekey::parse_salt(&s)).map(|x| (identity::hex(&x.0), x.1, x.2)), Some((want.clone(), 0, 0)));
    let (got, want, _) = go(true);
    assert!(got.is_some() && got != Some(want), "control (`OWN_RANDOM_SALT`): a salt of its own — not the one every device writes");
}

/// THE ACCOUNT's OWN SALT ROTATES WHEN A DEVICE IS REMOVED (owner 12-11 / coordinator 12-14: a removed device holds the
/// salt as a removed member does): B taken out of the account's tree (`g2c3d_the_remover_s_node_takes_…`'s removal), the
/// own files round writes `salt/1` = `rules::rekey::next_salt(salt 0, 0, the first key change on the removal)` — the
/// generation B never reaches — `removals` 1; a row keyed under salt 0 is due then (named in the round's word).
/// CONTROL (`OWN_NO_ROTATE`, the page's own files before): salt 0 stays — the removed device still derives every key.
#[test]
fn g2c4a_the_accounts_own_salt_rotates_when_a_device_is_removed() {
    let go = |off: bool| {
        let mut w = world(true);
        run(&mut w);
        own_catalog(&mut w);
        let io = crate::upkeep::decide_now(&mut w.h, w.member, None, identity::DECIDE_SALT, 1_800_000_000_000);
        own_round(&mut w, io);
        let s0 = own_files(&w).get("salt/0").cloned().expect("the first salt");
        // B REMOVED (as `g2c3d_the_remover_s_node_takes_the_removed_device_out_on_its_old_channel`).
        let a = w.a.id.0.to_bytes();
        let new = [0x6F; 32];
        let lid = id(IDLOG, &w.did);
        let log = craftworks_idlog_contract::read(&w.did, &w.net.st[&lid]).unwrap();
        let rotated = craftworks_account::rotate_data(&log, &[0x77; 16], &new).unwrap();
        w.net.st.insert(lid, rotated.encode());
        let owner = craftworks_account::owner_seed(&[0x77; 16]).unwrap();
        let again = craftworks_account::reissue(&w.did, &rotated, &[0x77; 16], &[identity::credential(&w.did, &w.member, &a, &owner)]).unwrap();
        let mut all = craftworks_devices_contract::decode(&w.net.st[&devices_id(&w)]).unwrap();
        all.extend(again);
        w.net.st.insert(devices_id(&w), craftworks_devices_contract::encode(&all));
        // (The CARD under the new data key, as the remover's page writes it: `devices` marked.)
        put_card(&mut w.net, &w.did, &new, &[("devices", "1".into())]);
        // (…and the DIRECTORY moved to it — storage.js `moveShared`.)
        own_directory(&mut w, &new, true);
        identity::serve(&mut w.h, Request::DataPending { data: new, seq: rotated.head().seq }, [9; 32]);
        run(&mut w);
        run(&mut w);
        let mut g = tree_from_channel(&w, &[a]);
        assert!(!g.members().contains(&w.b.id.0.to_bytes()), "B out of the account's tree");
        assert_eq!(g.removals(), 1);
        let (_, gen) = g.removal_generation().expect("A reaches the first key change on the removal");
        // The removal's mark moved: the account's files round marked (`decide::keep_generations`) — run.
        let io = if off { with_switch(&crate::rekey_round::OWN_NO_ROTATE, || { let first = crate::rekey_round::woke(&mut w.h); own_round(&mut w, first) }) } else { let first = crate::rekey_round::woke(&mut w.h); own_round(&mut w, first) };
        let _ = io;
        let rows = own_files(&w);
        let mut s0b = [0u8; 32];
        s0b.copy_from_slice(&identity::unhex(&s0).unwrap());
        (rows.get("salt/1").cloned(), hex(&craftworks_rules::rekey::next_salt(&s0b, 0, &gen)), rows.get("salt").and_then(|s| craftworks_rules::rekey::parse_salt(s)).map(|x| (x.1, x.2)), identity::upkeep_decided(&w.h, &w.member).into_iter().map(|d| d.why).collect::<Vec<_>>())
    };
    let (s1, want, salt, said) = go(false);
    assert_eq!(s1.as_deref(), Some(want.as_str()), "salt/1 from the first key change on the removal: {said:?}");
    assert_eq!(salt, Some((1, 1)), "the salt now: n 1, made after 1 removal");
    let (s1, _, salt, _) = go(true);
    assert!(s1.is_none() && salt == Some((0, 0)), "control (`OWN_NO_ROTATE`): salt 0 stays");
}

/// THE ACCOUNT's OWN TABLES ARE FOUND BY ITS DIRECTORY (storage.js `catalogOf`: a device's catalog read only where the
/// directory lists it — FOUNDATION "never look up what is not listed"): the directory lists no device here — its catalog
/// never asked, the files never read whole, no first salt written though asked. CONTROL: the test above (listed: written).
#[test]
fn g2c4a_an_own_catalog_the_directory_does_not_list_is_never_asked() {
    let mut w = world(true);
    run(&mut w);
    own_catalog(&mut w);
    let data = w.data;
    own_directory(&mut w, &data, false);
    let io = crate::upkeep::decide_now(&mut w.h, w.member, None, identity::DECIDE_SALT, 1_800_000_000_000);
    let sent = own_round(&mut w, io);
    let names = identity::upkeep_names(&w.h, &w.member).unwrap();
    let cat = data::Open::new(TAIL, &w.member, identity::CATALOG).id_bytes();
    assert!(!sent.iter().any(|x| matches!(x, Io::Get { id, .. } if *id == cat)), "this device's catalog never asked");
    let _ = names;
    assert!(!own_files(&w).contains_key("salt"), "no salt: the files not read whole");
}

/// This device's feed of the account's own `files` with an UPLOAD RECORD (`u/<id>`, `files.uploaded`): a file uploaded
/// to space `sp`.
fn own_upload(w: &mut World, sp: &[u8; 32], id: &str) {
    let v = serde_json::json!({ "in": hex(sp), "key": "aa".repeat(32), "root": "bb".repeat(32), "b": "cc".repeat(32), "h": "dd".repeat(32), "x": "ee".repeat(32), "app": "drive", "at": 1 }).to_string();
    own_row(w, &format!("u/{id}"), &v);
}
/// This device's feed of the account's own `files` made with ONE row (`row` → `v`), listed in its catalog.
pub(crate) fn own_row(w: &mut World, row: &str, v: &str) {
    let names = identity::upkeep_names(&w.h, &w.member).unwrap();
    let key = SigningKey::from_bytes(&SEED);
    let t = "files";
    let mut o = data::Open::new(TAIL, &w.member, &identity::blind_name(&identity::table_key(&names, t, 0), t));
    o.set_table_key(identity::table_key(&names, t, 0));
    let gens = identity::account_generations(&w.h, &w.member);
    let (n, secret) = *gens.last().expect("a generation");
    o.epoch_key(n, Some(identity::epoch_table_key(&secret, t)), true);
    let env = craftworks_feed::envelope((w.member, 1), None, Some(v.as_bytes()));
    let (seq, hh) = o.prepare_row(row.as_bytes(), &env).unwrap();
    let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
    o.commit(key.sign(&p.signed_message(false, seq, &hh)).to_bytes()).unwrap();
    w.net.seed_tail(&o);
    // (…listed in this device's catalog, as its page lists a table before its first write.)
    let mut c = data::Open::new(TAIL, &w.member, identity::CATALOG);
    c.set_table_key(identity::table_key(&names, identity::CATALOG, 0));
    let env = craftworks_feed::envelope((w.member, 1), None, Some(br#"{"at":1,"b":1}"#));
    let (seq, hh) = c.prepare_rows(&[(b"spaces".to_vec(), env.clone()), (b"files".to_vec(), env)]).unwrap();
    let p = craftec_register_contract::wire::Params::parse(&c.params).unwrap();
    c.commit(key.sign(&p.signed_message(false, seq, &hh)).to_bytes()).unwrap();
    w.net.seed_tail(&c);
}
fn mandate_of(w: &mut World, spaces: &[[u8; 32]]) {
    let spaces = spaces.iter().map(|s| identity::Mandate { space: *s, name: "s".into(), kind: "server".into(), owner: String::new(), nonce: None, channel: "mls".into(), epoch: 0, state: Vec::new(), group: None }).collect();
    identity::serve(&mut w.h, Request::UpkeepMandate { me: craftworks_account::did(&w.did), spaces, spent: Vec::new() }, [9; 32]);
}

/// KEEP OWN IS THE NODE's (G2c 4a unit c — file-keys.js `keepOwn`, the page's before): an upload this person made to a
/// space they have LEFT (its `u/<id>` record; the mandate names that space no more) is kept as their own — `k/<id>`
/// adopted (`n` -2, its key and root) and the record taken — and copied under their own salt (asked with it). An upload
/// to a space they are STILL in stays a record. CONTROL (`NO_KEEP_OWN`): nothing kept.
#[test]
fn g2c4a_an_upload_to_a_space_left_is_kept_as_their_own_by_the_node() {
    let go = |off: bool| {
        let mut w = world(true);
        run(&mut w);
        own_catalog(&mut w);
        let (left, still) = ([0x51; 32], [0x52; 32]);
        mandate_of(&mut w, &[left, still]);
        // (Recorded at its upload — then its own salt asked, as `files.uploaded` does.)
        own_upload(&mut w, &left, "f1");
        let io = crate::upkeep::decide_now(&mut w.h, w.member, None, identity::DECIDE_SALT, 1_800_000_000_000);
        own_round(&mut w, io);
        let first = crate::rekey_round::woke(&mut w.h);
        own_round(&mut w, first);
        assert!(own_files(&w).contains_key("u/f1"), "in the space: a record still, nothing kept: {:?} {:?}", own_files(&w).keys().collect::<Vec<_>>(), identity::upkeep_decided(&w.h, &w.member).into_iter().map(|d| d.why).collect::<Vec<_>>());
        assert_eq!(crate::rekey_round::uploads_for_tests(&w.h, &w.member), ["f1"], "its burn secret known to that space's rounds here");
        // LEFT: the mandate names `left` no more.
        mandate_of(&mut w, &[still]);
        let first = crate::rekey_round::woke(&mut w.h);
        if off { with_switch(&crate::rekey_round::NO_KEEP_OWN, || own_round(&mut w, first)) } else { own_round(&mut w, first) };
        own_files(&w)
    };
    let rows = go(false);
    let k = rows.get("k/f1").map(|v| serde_json::from_str::<serde_json::Value>(v).unwrap()).expect("kept as their own");
    assert_eq!((k["n"].as_i64(), k["key"].as_str(), k["root"].as_str()), (Some(-2), Some("aa".repeat(32).as_str()), Some("bb".repeat(32).as_str())), "adopted, its key and root: {k}");
    assert!(k.get("x").is_none(), "its burn secret not kept with it: {k}");
    assert!(!rows.contains_key("u/f1"), "the record taken");
    let rows = go(true);
    assert!(!rows.contains_key("k/f1") && rows.contains_key("u/f1"), "control (`NO_KEEP_OWN`): nothing kept");
}

// ---- G2c 4a unit d: THE ACCOUNT's OWN FILES RE-KEYED BY ITS NODES (file-keys.js `pass(null)` before).
