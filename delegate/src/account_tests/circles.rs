//! A person's CIRCLES, kept by their nodes.

use super::*;

/// ANOTHER ACCOUNT on the network: its key log and its card naming its inbox key. → (its DID, its data seed)
fn other_account(net: &mut Net, n: u8) -> (String, [u8; 32]) {
    let entropy = [n; 16];
    let ev = craftworks_account::inception(&entropy).unwrap();
    let did = ev.id();
    net.st.insert(id(IDLOG, &did), craftworks_idlog_contract::Log { events: vec![ev] }.encode());
    let data = craftworks_account::data_seed(&entropy).unwrap();
    put_card_rows(net, &data, &[("inbox", hex(identity::inbox_public(&data)))]);
    (craftworks_account::did(&did), data)
}
/// The account `other_account(net, n)` made with ONE DEVICE on its card, the key `d`.
fn with_device(net: &mut Net, n: u8, data: &[u8; 32], d: &SigningKey) {
    let entropy = [n; 16];
    let did = craftworks_account::inception(&entropy).unwrap().id();
    let cred = identity::credential(&did, &d.verifying_key().to_bytes(), &[1; 32], &craftworks_account::owner_seed(&entropy).unwrap());
    put_card_rows(net, data, &[("inbox", hex(identity::inbox_public(data))), ("nodes", serde_json::to_string(&vec![hex(&cred)]).unwrap())]);
}
/// A follow of account `to` by `from` at `at`, signed by the key `k` (over `says`, the time it signs).
fn signed_follow(k: &SigningKey, from: &str, to: &[u8; 32], at: u64, says: u64) -> serde_json::Value {
    let sig = k.sign(&identity::notice_message(&craftworks_account::did_bytes(from).unwrap(), to, "follow", says, "")).to_bytes();
    serde_json::json!({ "kind": "follow", "from": from, "at": at, "node": hex(k.verifying_key().to_bytes()), "sig": hex(sig) })
}
/// Items sealed into THIS account's inbox, opened by the node (`history_round::inbox`, as each wake-up opens it).
fn into_inbox(w: &mut World, items: &[serde_json::Value]) -> Vec<([u8; 32], [u8; 32])> {
    let bag = contract_keys::code_hash(BAG);
    let mine = identity::inbox_address(&w.did);
    let sealed: Vec<Vec<u8>> = items.iter().enumerate().map(|(i, v)| craftworks_bag_contract::grind(&mine, &identity::seal_to(&identity::inbox_public(&w.data), v.to_string().as_bytes(), [0x50 + i as u8; 32]))).collect();
    let state = craftworks_bag_contract::encode(&mine, &sealed);
    crate::history_round::inbox(&mut w.h, &bag, &crate::upkeep::id_of(&bag, &mine), &state)
}
/// This device's feed of the account's `people` (edge.js `people`) with these rows, listed in its catalog.
fn own_people(w: &mut World, rows: &[(String, String)]) {
    let names = identity::upkeep_names(&w.h, &w.member).unwrap();
    let key = SigningKey::from_bytes(&SEED);
    let t = "people";
    let mut o = data::Open::new(TAIL, &w.member, &identity::blind_name(&identity::table_key(&names, t, 0), t));
    o.set_table_key(identity::table_key(&names, t, 0));
    let gens = identity::account_generations(&w.h, &w.member);
    let (n, secret) = *gens.last().expect("a generation");
    o.epoch_key(n, Some(identity::epoch_table_key(&secret, t)), true);
    let rows: Vec<(Vec<u8>, Vec<u8>)> = rows.iter().map(|(k, v)| (k.as_bytes().to_vec(), craftworks_feed::envelope((w.member, 1), None, Some(v.as_bytes())))).collect();
    let (seq, hh) = o.prepare_rows(&rows).unwrap();
    let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
    o.commit(key.sign(&p.signed_message(false, seq, &hh)).to_bytes()).unwrap();
    w.net.seed_tail(&o);
    let mut c = data::Open::new(TAIL, &w.member, identity::CATALOG);
    c.set_table_key(identity::table_key(&names, identity::CATALOG, 0));
    let env = craftworks_feed::envelope((w.member, 1), None, Some(br#"{"at":1,"b":1}"#));
    let (seq, hh) = c.prepare_rows(&[(b"spaces".to_vec(), env.clone()), (b"people".to_vec(), env)]).unwrap();
    let p = craftec_register_contract::wire::Params::parse(&c.params).unwrap();
    c.commit(key.sign(&p.signed_message(false, seq, &hh)).to_bytes()).unwrap();
    w.net.seed_tail(&c);
}
/// The account's `people` as a page reads them.
fn own_people_rows(w: &World) -> std::collections::BTreeMap<String, String> {
    let held = crate::rekey_round::Held::of(&w.h).expect("the codes");
    let names = identity::upkeep_names(&w.h, &w.member).unwrap();
    let epochs = identity::account_mls_epochs(&w.h, &w.member).into_iter().chain(identity::account_generations(&w.h, &w.member)).collect();
    let (mut r, mut todo) = crate::table::Reading::of_account_writers(&held.codes(), w.did, names, epochs, vec![w.member], &["people"]);
    while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
        let Io::Get { id, .. } = io else { panic!("a read only GETs") };
        todo.extend(r.got(&held.codes(), id, w.net.st.get(&id).cloned()));
    }
    r.rows("people").into_iter().map(|(k, v)| (String::from_utf8(k).unwrap(), String::from_utf8(v.value).unwrap())).collect()
}
/// A public table of the account's (under its data key, by name): its rows, `None` not there.
fn account_public(w: &World, name: &str) -> Option<std::collections::BTreeMap<String, String>> {
    let data_pub = SigningKey::from_bytes(&w.data).verifying_key().to_bytes();
    let mut o = data::Open::new(TAIL, &data_pub, name);
    o.public = true;
    o.absorb(w.net.st.get(&o.id_bytes())?);
    let Ok(data::Step::Ready(rows)) = o.opened() else { panic!("{name} opens") };
    Some(rows.into_iter().map(|(k, v)| (String::from_utf8(k).unwrap(), String::from_utf8(v).unwrap())).collect())
}
/// The account's DIRECTORY's rows.
fn directory_rows(w: &World) -> std::collections::BTreeMap<String, String> {
    let names = identity::upkeep_names(&w.h, &w.member).unwrap();
    let data_pub = SigningKey::from_bytes(&w.data).verifying_key().to_bytes();
    let mut o = data::Open::new(TAIL, &data_pub, identity::CATALOG);
    o.set_table_key(identity::table_key(&names, identity::CATALOG, 0));
    o.absorb(&w.net.st[&o.id_bytes()]);
    let Ok(data::Step::Ready(rows)) = o.opened() else { panic!("the directory opens") };
    rows.into_iter().map(|(k, v)| (String::from_utf8(k).unwrap(), String::from_utf8(v).unwrap())).collect()
}
const CIRCLE: [u8; 32] = [0xC1; 32];
/// A world whose account has a FRIEND F (its `people`) and a friends CIRCLE (its mandate), and whose inbox holds G's
/// follow — the node opens it (`history_round::inbox`), and its own round runs at once (`rekey_round::run_now`).
/// → (the world, F's DID and data seed, G's DID, what the round sent)
fn circles_world() -> (World, (String, [u8; 32]), (String, [u8; 32]), Vec<Io>) {
    let mut w = world(true);
    run(&mut w);
    own_catalog(&mut w);
    let me = craftworks_account::did(&w.did);
    let circle = identity::Mandate { space: CIRCLE, name: "Friends of me".into(), kind: "server".into(), owner: me.clone(), nonce: None, channel: "c".into(), epoch: 0, state: Vec::new(), group: Some("circle:friends".into()) };
    identity::serve(&mut w.h, Request::UpkeepMandate { me, spaces: vec![circle], spent: Vec::new() }, [9; 32]);
    let f = other_account(&mut w.net, 0x41);
    let g = other_account(&mut w.net, 0x42);
    own_people(&mut w, &[(format!("friend/{}", f.0), r#"{"at":100}"#.into())]);
    let d = SigningKey::from_bytes(&[0xD1; 32]);
    with_device(&mut w.net, 0x42, &g.1, &d);
    let v = signed_follow(&d, &g.0, &w.did, 200, 200);
    into_inbox(&mut w, &[v]);
    let io = crate::rekey_round::run_now(&mut w.h);
    let sent = own_round(&mut w, io);
    (w, f, g, sent)
}

/// FOLLOW AND CREDENTIAL NOTICES ARE THE NODE's (G2c 4a (1) — circles.js `takeFollows`/`takeCreds` read the page's
/// inbox): the inbox's one opening keeps each sender's NEWEST follow/unfollow (an older unfollow after it changes
/// nothing) and each sender's newest credential per circle, turns the account's circles on and begins its own round
/// AT ONCE (`run_now`). CONTROL: an item of another kind keeps nothing and begins nothing.
#[test]
fn g2c4a_follow_and_credential_notices_are_kept_from_the_inbox() {
    let mut w = world(true);
    run(&mut w);
    own_catalog(&mut w);
    into_inbox(&mut w, &[serde_json::json!({ "kind": "invited", "from": "did:craftec:x", "at": 1 })]);
    assert!(crate::circles::notices(&w.h, &w.member).is_empty() && !crate::circles::wanted(&w.h, &w.member), "control: no social notice, nothing kept");
    assert!(crate::rekey_round::run_now(&mut w.h).is_empty(), "control: no round begun");
    let t = "ab".repeat(16);
    into_inbox(&mut w, &[
        serde_json::json!({ "kind": "follow", "from": "did:craftec:f", "at": 5, "cred": "x" }),
        serde_json::json!({ "kind": "unfollow", "from": "did:craftec:f", "at": 3 }),
        serde_json::json!({ "kind": "cred", "from": "did:craftec:h", "circle": "friends", "token": t, "at": 7 }),
        serde_json::json!({ "kind": "cred", "from": "did:craftec:h", "circle": "nope", "token": t, "at": 8 }),
    ]);
    let n = crate::circles::notices(&w.h, &w.member);
    assert_eq!(n.iter().map(|x| (x.from.as_str(), x.kind.as_str(), x.at)).collect::<Vec<_>>(), vec![("did:craftec:f", "follow", 5), ("did:craftec:h", "cred", 7)], "the newest of each, a circle that is none dropped: {n:?}");
    assert!(crate::circles::wanted(&w.h, &w.member));
    let did = crate::rekey_round::own_account(&w.h, &w.member).unwrap();
    assert!(crate::rekey_round::marked_for_tests(&w.h).contains(&(w.member, did)), "its own round marked");
    assert!(!crate::rekey_round::run_now(&mut w.h).is_empty(), "…and begun now, not on the next wake-up");
}

/// A SIGNED FOLLOW COUNTS ONCE ITS DEVICE IS ITS SENDER's (`circles::judge`): G's account has device D on its card — D's
/// follow of this account is counted after G's devices are read, in the same round. Not counted: another's device signing
/// in G's name, at a later time (and it does not take the place of D's); a signature that is not its device's, or over
/// other words (nothing kept, nobody asked for). The one not known is asked for again, a few times.
#[test]
fn a_signed_follow_counts_once_its_device_is_its_senders() {
    let (d, x) = (SigningKey::from_bytes(&[0xD1; 32]), SigningKey::from_bytes(&[0xD2; 32]));
    let follower = |notices: &[(&SigningKey, u64, bool)]| {
        let mut w = world(true);
        run(&mut w);
        own_catalog(&mut w);
        identity::serve(&mut w.h, Request::UpkeepMandate { me: craftworks_account::did(&w.did), spaces: Vec::new(), spent: Vec::new() }, [9; 32]);
        let (g, data) = other_account(&mut w.net, 0x42);
        let gd = craftworks_account::did_bytes(&g).unwrap();
        with_device(&mut w.net, 0x42, &data, &d);
        own_people(&mut w, &[("hide/did:craftec:z".into(), r#"{"at":1}"#.into())]);
        let items: Vec<serde_json::Value> = notices.iter().map(|(k, at, good)| signed_follow(k, &g, &w.did, *at, if *good { *at } else { at + 1 })).collect();
        into_inbox(&mut w, &items);
        let io = crate::rekey_round::run_now(&mut w.h);
        let sent = own_round(&mut w, io);
        let card = sent.iter().filter(|x| matches!(x, Io::Get { id: i, .. } if *i == id(IDLOG, &gd))).count();
        let own = crate::rekey_round::own_account(&w.h, &w.member).unwrap();
        let again = crate::rekey_round::marked_for_tests(&w.h).contains(&(w.member, own));
        (own_people_rows(&w).get(&format!("follower/{g}")).cloned(), card, again)
    };
    assert_eq!(follower(&[(&d, 200, true)]), (Some(r#"{"at":200}"#.into()), 1, false), "G's own device: counted, G's account read once");
    assert_eq!(follower(&[(&x, 200, true)]), (None, 1, true), "another's device in G's name: not counted, asked again later");
    assert_eq!(follower(&[(&d, 200, true), (&x, 900, true)]).0.as_deref(), Some(r#"{"at":200}"#), "…nor in the place of G's own");
    let (row, card, _) = follower(&[(&d, 200, false)]);
    assert_eq!((row, card), (None, 0), "not what D signed: nothing kept, nobody asked for");
}

/// A PERSON's CIRCLES KEPT BY THEIR NODE (G2c 4a (2)–(4) — circles.js `sync` every upkeep tick, the page's before): the
/// account's own round reads its `people` whole and decides — G's follow counted (`follower/G`, the rule anyone), a
/// credential per friend (F) and follower (G), each token DERIVED (`circles::token`): its table (the account's public
/// tail named by it) written `for` = `{did, circle, at}`, the token LISTED in the account's directory (what a data-key
/// rotation moves), the `cred-<circle>` row, and the holder TOLD (a PUT into their inbox, the bytes `circles::told`
/// makes — any device's); the circles' VIEW kept and the circle marked. A second round writes nothing more.
/// CONTROL `NO_CIRCLES`: nothing.
#[test]
fn g2c4a_a_persons_circles_are_kept_by_its_node() {
    let (mut w, f, g, sent) = circles_world();
    let names = identity::upkeep_names(&w.h, &w.member).unwrap();
    let me = craftworks_account::did(&w.did);
    let p = own_people_rows(&w);
    let tf = crate::circles::token(&names, &f.0, "friends", 100);
    let tg = crate::circles::token(&names, &g.0, "followers", 200);
    assert_eq!(p.get(&format!("follower/{}", g.0)).map(String::as_str), Some(r#"{"at":200}"#), "G counted: {p:?} {:?}", identity::upkeep_trace_lines(&w.h));
    assert_eq!(p.get(&format!("cred-friends/{}", f.0)), Some(&format!(r#"{{"at":100,"about":{{"token":"{tf}"}}}}"#)));
    assert_eq!(p.get(&format!("cred-followers/{}", g.0)), Some(&format!(r#"{{"at":200,"about":{{"token":"{tg}"}}}}"#)));
    let issue = crate::circles::Issue { did: f.0.clone(), circle: "friends".into(), token: tf.clone(), at: 100 };
    assert_eq!(account_public(&w, &tf).and_then(|r| r.get("for").cloned()), Some(String::from_utf8(crate::circles::for_row(&issue)).unwrap()), "F's table names F");
    assert!(account_public(&w, &tg).is_some_and(|r| r["for"].contains(&g.0)), "G's table names G");
    let dir = directory_rows(&w);
    assert!(dir.contains_key(&tf) && dir.contains_key(&tg), "both listed in the directory: {dir:?}");
    let told = crate::circles::told(&names, &me, &issue, &identity::inbox_public(&f.1)).unwrap();
    assert_eq!(sent.iter().filter(|x| **x == told).count(), 1, "F told, once, the bytes any device sends");
    let view = crate::upkeep::keys_round::group_view_kept(&w.h, &w.member, &w.did).expect("the circles' view kept");
    assert_eq!(view.passes["friends"], vec![f.0.clone()]);
    assert_eq!(view.passes["followers"], vec![g.0.clone()]);
    assert_eq!(view.inbox.get(&f.0), Some(&hex(identity::inbox_public(&f.1))), "F's inbox key, from F's card");
    assert!(crate::upkeep::marked_now(&w.h).contains(&(w.member, CIRCLE)), "the circle marked: it keeps its list to the view");
    // AGAIN: nothing more.
    let before = w.net.st.clone();
    crate::rekey_round::circles_now(&mut w.h, &w.member);
    let io = crate::rekey_round::run_now(&mut w.h);
    let again = own_round(&mut w, io);
    assert!(!again.iter().any(|x| matches!(x, Io::Put { .. } | Io::Update { .. })) && w.net.st == before, "a second round writes nothing: {again:?}");
    // CONTROL.
    let (w, ..) = with_switch(&crate::circles::NO_CIRCLES, circles_world);
    let p = own_people_rows(&w);
    assert!(!p.keys().any(|k| k.starts_with("cred-") || k.starts_with("follower/")) && account_public(&w, &tf).is_none(), "control (`NO_CIRCLES`): nothing kept: {p:?}");
}

/// EVERY DEVICE ISSUES THE SAME CREDENTIAL (owner 12-20: distributed, outputs converge): the account's node run on the
/// same network twice — device A's, then device B's on what A left — writes ONE table per holder, B's writes adding
/// nothing; the token is the account's, not a device's. MUTANT `DRAWN_TOKENS` (the page's 16 random bytes): the second
/// node hands F a second table — caught.
#[test]
fn g2c4a_two_devices_issue_one_credential() {
    let go = |drawn: bool| {
        if drawn {
            crate::circles::DRAWN_TOKENS.with(|x| x.set(21));
        }
        let (mut w, f, ..) = circles_world();
        let first = own_people_rows(&w);
        // ANOTHER NODE OF THE ACCOUNT, on the network A's left (its own upkeep state, its own identity's signing record),
        // its read of `people` behind — A's `cred-*` rows not in it: its round decides on the people as they were.
        if drawn {
            crate::circles::DRAWN_TOKENS.with(|x| x.set(97));
        }
        let mut v = world(true);
        v.net = w.net.clone();
        run(&mut v);
        identity::serve(&mut v.h, Request::UpkeepMandate { me: craftworks_account::did(&v.did), spaces: Vec::new(), spent: Vec::new() }, [9; 32]);
        own_people(&mut v, &[(format!("friend/{}", f.0), r#"{"at":100}"#.into())]);
        crate::circles::noticed(&mut v.h, &v.member, &serde_json::json!({ "kind": "friend", "from": f.0 }));
        crate::rekey_round::circles_now(&mut v.h, &v.member);
        let io = crate::rekey_round::run_now(&mut v.h);
        own_round(&mut v, io);
        crate::circles::DRAWN_TOKENS.with(|x| x.set(0));
        let tables: Vec<String> = directory_rows(&v).keys().filter(|k| k.len() == 32).cloned().collect();
        let _ = &mut w;
        (first, own_people_rows(&v), tables)
    };
    let (a, b, tables) = go(false);
    let k = a.keys().find(|k| k.starts_with("cred-friends/")).cloned().expect("A handed F one");
    assert_eq!(a.get(&k), b.get(&k), "B's node writes the row A's did, byte for byte");
    assert_eq!(tables.len(), 2, "one table per holder (F's, G's): {tables:?}");
    let (_, _, tables) = go(true);
    assert_eq!(tables.len(), 3, "mutant `DRAWN_TOKENS`: F handed a second table: {tables:?}");
}

/// A PAGE's WRITE TO `people` IS ACTED ON WHEN IT ARRIVES (owner rule: inputs, not the 60 s wake-up): this device's
/// `people` feed changes (a friend made) — the notification (`node::notified`) begins the account's own round in the same
/// run (its first read, the account's key log, asked). CONTROL: the same change where the account's circles are not
/// kept here — nothing begun.
#[test]
fn g2c4a_a_change_to_people_begins_the_circles_round_at_once() {
    let begun = |w: &mut World| {
        let names = identity::upkeep_names(&w.h, &w.member).unwrap();
        let feed = data::Open::new(TAIL, &w.member, &identity::blind_name(&identity::table_key(&names, "people", 0), "people")).id_bytes();
        let st = w.net.st[&feed].clone();
        let (io, _) = crate::node::notified(&mut w.h, feed, &st);
        io.iter().any(|x| matches!(x, Io::Get { id: i, .. } if *i == id(IDLOG, &w.did)))
    };
    let (mut w, ..) = circles_world();
    assert!(begun(&mut w), "the own round begun in the run the change arrived");
    let mut c = world(true);
    run(&mut c);
    own_catalog(&mut c);
    own_people(&mut c, &[("friend/did:craftec:x".into(), r#"{"at":1}"#.into())]);
    let did = crate::rekey_round::own_account(&c.h, &c.member).unwrap();
    crate::rekey_round::keep_inputs_for_tests(&mut c.h, &c.member, &did, &[]);
    assert!(!begun(&mut c), "control: circles not kept here — nothing begun");
}
