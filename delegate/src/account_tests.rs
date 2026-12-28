//! K8.5 THE NODE KEEPS THE ACCOUNT's TREE (`account_round`): a real account (key log, devices contract, this node's
//! device's MLS state), its channel as pages write it (device A's root, both devices' signed leaves), and a scripted
//! network. The node, A's page away, adds B (one key change), escrows the generations, keeps them as the account's.

use super::account_round;
use super::upkeep::Io;
use craftworks_data as data;
use craftworks_groups::{Account as Member, Group};
use craftworks_identity::{self as identity, hex, Host, Request};
use ed25519_dalek::{Signer, SigningKey};

/// (The contracts' codes and a contract's id: `testnet`, the tests' one network.)
use crate::testnet::{id, BAG, BLOCK, DEVICES, IDLOG, PIECE, SEALED, TAIL};
const SEED: [u8; 32] = [0x31; 32];
/// The account's MLS epochs this node's identity keeps (K8.6: frozen — no MLS code reads or moves them).
const MLS_EARLIER: (u64, [u8; 32]) = (2, [0x2E; 32]);
const MLS_LAST: (u64, [u8; 32]) = (3, [0x3E; 32]);
use crate::testhost::Map as Secrets;

/// A SAVED MLS STATE as a device from before the tree kept it (`CWMS`, then length-prefixed: the signer's secret, its
/// public key, the credential, the group's store — empty here: nothing reads it since K8.6 6c), then not removed.
fn saved_mls_state(seed: &[u8; 32], public: &[u8; 32], cred: &[u8]) -> Vec<u8> {
    let mut b = b"CWMS".to_vec();
    for x in [&[seed.as_slice(), public].concat()[..], public, cred, &[]] {
        b.extend_from_slice(&(x.len() as u32).to_le_bytes());
        b.extend_from_slice(x);
    }
    b.push(0);
    b
}

/// (The tests' one network: `testnet`, the follower's and the simulation's too.)
use crate::testnet::Net;

pub(crate) struct World {
    pub(crate) h: Secrets,
    pub(crate) member: [u8; 32],
    pub(crate) net: Net,
    pub(crate) did: [u8; 32],
    pub(crate) data: [u8; 32],
    pub(crate) a: Member,
    pub(crate) b: Member,
    pub(crate) root: Vec<u8>,
}

/// The channel as a page reads it: its rows (key → value).
pub(crate) fn channel_rows(w: &World) -> std::collections::BTreeMap<String, String> {
    let data_pub = SigningKey::from_bytes(&w.data).verifying_key().to_bytes();
    let name = account_round::channel_name(&w.did);
    let mut o = data::Open::new(TAIL, &data_pub, &name);
    o.set_table_key(identity::table_key(&w.data, &name, 0));
    o.absorb(&w.net.st[&o.id_bytes()]);
    // (A flushed channel's tree read through its blocks, as the network holds them.)
    let rows = loop {
        match o.opened() {
            Ok(data::Step::Ready(rows)) => break rows,
            Ok(data::Step::Need(cids)) => {
                for cid in cids {
                    let bid = crate::table::block_id(&o, &cid, &contract_keys::code_hash(SEALED), &contract_keys::code_hash(BLOCK)).expect("a block's place");
                    assert!(o.absorb_block(&cid, w.net.st.get(&bid).expect("the channel's block on the network")), "a block absorbed");
                }
            }
            _ => panic!("the channel opens"),
        }
    };
    rows.into_iter().map(|(k, v)| (String::from_utf8(k).unwrap(), String::from_utf8(v).unwrap())).collect()
}

pub(crate) fn world(b_current: bool) -> World {
    let entropy = [0x77u8; 16];
    let ev = craftworks_account::inception(&entropy).unwrap();
    let did = ev.id();
    let log = craftworks_idlog_contract::Log { events: vec![ev] };
    let owner = craftworks_account::owner_seed(&entropy).unwrap();
    let data_seed = craftworks_account::data_seed(&entropy).unwrap();
    let mut h = Secrets::default();
    identity::serve(&mut h, Request::Provision { seed: SEED, did, pin: "246810".into(), data: data_seed.to_vec() }, [9; 32]);
    let member = SigningKey::from_bytes(&SEED).verifying_key().to_bytes();
    // THIS NODE's DEVICE (A): its MLS state kept here (from before the tree: no MLS code reads it — K8.6 6c) — its
    // signer is A's member in the account's tree.
    let signer = SigningKey::from_bytes(&[0xA5; 32]);
    let state = saved_mls_state(&[0xA5; 32], &signer.verifying_key().to_bytes(), &identity::credential(&did, &member, &signer.verifying_key().to_bytes(), &owner));
    h.set_secret(&[identity::MLS, &member[..]].concat(), &state);
    let a_seed = identity::mls_signer_seed(&state).unwrap();
    assert_eq!(a_seed, [0xA5; 32], "the signer read from the saved state");
    let a = Member::of(&a_seed);
    let b = Member::of(&[0xB2; 32]);
    // ITS PRE-TREE EPOCHS, as the identity keeps them (an MLS-era account): the LAST is what `m/` is sealed with.
    assert!(identity::keep_epoch(&mut h, &member, None, MLS_EARLIER.0, &MLS_EARLIER.1));
    assert!(identity::keep_epoch(&mut h, &member, None, MLS_LAST.0, &MLS_LAST.1));
    // Upkeep's codes, its randomness, its clock.
    for (k, v) in [(identity::UPKEEP_TAIL, TAIL), (identity::UPKEEP_BAG, BAG), (identity::UPKEEP_SEALED, SEALED), (identity::UPKEEP_PIECE, PIECE)] {
        h.set_secret(k, v);
    }
    h.set_secret(identity::UPKEEP_BLOCK, &contract_keys::code_hash(BLOCK));
    h.set_secret(identity::UPKEEP_DEVICES, &contract_keys::code_hash(DEVICES));
    h.set_secret(identity::UPKEEP_IDLOG, &contract_keys::code_hash(IDLOG));
    h.set_secret(identity::UPKEEP_WAKEUPS, &30u64.to_le_bytes());
    // (ENLISTED as a page enlists it: its inbox watch.)
    identity::serve(&mut h, Request::UpkeepWatch { inbox: [0x1B; 32], seed: [7; 32], now: 1_800_000_000 }, [9; 32]);
    // THE DEVICES LIST: A, and B (current or not).
    let mut net = Net::default();
    net.st.insert(id(IDLOG, &did), log.encode());
    let mut creds = vec![identity::credential(&did, &member, &a.id.0.to_bytes(), &owner)];
    if b_current {
        creds.push(identity::credential(&did, &[0xB1; 32], &b.id.0.to_bytes(), &owner));
    }
    net.st.insert(id(DEVICES, &craftworks_devices_contract::params(&did, &contract_keys::code_hash(IDLOG))), craftworks_devices_contract::encode(&creds));
    // THE ACCOUNT's CARD, as a page writes it once it put the devices contract: `devices` marked (`directory.putNodes`).
    put_card(&mut net, &did, &data_seed, &[("devices", "1".into())]);
    // THE CHANNEL as pages write it: A's root, both leaves.
    let (_, root) = Group::create(&did, a.clone()).unwrap();
    let data_key = SigningKey::from_bytes(&data_seed);
    let name = account_round::channel_name(&did);
    let mut o = data::Open::new(TAIL, &data_key.verifying_key().to_bytes(), &name);
    o.set_table_key(identity::table_key(&data_seed, &name, 0));
    let leaf = |m: &Member| {
        let (l, s) = m.signed_leaf();
        serde_json::json!({ "leaf": hex(&l), "sig": hex(&s) }).to_string().into_bytes()
    };
    let rows = vec![
        (format!("o/{}", craftworks_rules::members::keyop_key(&root)).into_bytes(), hex(&root).into_bytes()),
        (format!("d/{}", hex(&a.id.0.to_bytes())).into_bytes(), leaf(&a)),
        (format!("d/{}", hex(&b.id.0.to_bytes())).into_bytes(), leaf(&b)),
    ];
    let (seq, hh) = o.prepare_rows(&rows).unwrap();
    let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
    o.commit(data_key.sign(&p.signed_message(false, seq, &hh)).to_bytes()).unwrap();
    net.params.insert(o.id_bytes(), o.params.clone());
    net.st.insert(o.id_bytes(), o.state());
    World { h, member, net, did, data: data_seed, a, b, root }
}

/// The account's CARD (public, under its data key) with these rows — and its MEMBER (`beekem`), as its node writes it
/// once it reads the card without one (G2c 3c/3d.4): a card as it stands after its account's first round.
fn put_card(net: &mut Net, did: &[u8; 32], data_seed: &[u8; 32], rows: &[(&str, String)]) -> [u8; 32] {
    let mut rows = rows.to_vec();
    rows.push(("beekem", member_value(did, data_seed)));
    put_card_rows(net, data_seed, &rows)
}
/// THIS ACCOUNT's MEMBER as its card names it — the page's form (`directory.setMember` before 3c/3d.4): `{ cred, leaf }`
/// in hex, the identity's `SpaceMember` credential and the member's first leaf key.
pub(crate) fn member_value(did: &[u8; 32], data_seed: &[u8; 32]) -> String {
    let seed = identity::space_member_seed(data_seed);
    let public = SigningKey::from_bytes(&seed).verifying_key().to_bytes();
    serde_json::json!({ "cred": hex(identity::space_member_credential(did, data_seed, &public)), "leaf": hex(Member::of(&seed).leaf_key().to_bytes()) }).to_string()
}
/// The account's CARD with exactly these rows (no member unless named).
pub(crate) fn put_card_rows(net: &mut Net, data_seed: &[u8; 32], rows: &[(&str, String)]) -> [u8; 32] {
    let key = SigningKey::from_bytes(data_seed);
    let mut o = data::Open::new(TAIL, &key.verifying_key().to_bytes(), "card");
    o.public = true;
    let rows: Vec<(Vec<u8>, Vec<u8>)> = rows.iter().map(|(k, v)| (k.as_bytes().to_vec(), v.as_bytes().to_vec())).collect();
    let (seq, hh) = o.prepare_rows(&rows).unwrap();
    let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
    o.commit(key.sign(&p.signed_message(false, seq, &hh)).to_bytes()).unwrap();
    net.params.insert(o.id_bytes(), o.params.clone());
    net.st.insert(o.id_bytes(), o.state());
    o.id_bytes()
}
pub(crate) fn devices_id(w: &World) -> [u8; 32] {
    id(DEVICES, &craftworks_devices_contract::params(&w.did, &contract_keys::code_hash(IDLOG)))
}
fn asked(sent: &[Io], x: &[u8; 32]) -> usize {
    sent.iter().filter(|io| matches!(io, Io::Get { id, .. } if id == x)).count()
}

/// NO READ "IN CASE" (FOUNDATION §2): the account's DEVICES contract is read only where its card's `devices` mark lists
/// it. A card WITHOUT the mark names the devices itself (`nodes`, `account::devices_step`): the node never asks for the
/// contract — and still places B from the card's word. (4abc5ed and before: the round asked the devices contract on every
/// run, mark or not — on the owner's node a 60–75 s not-found each time, the delegate parked behind it — and stopped
/// short with none there.) CONTROL: the marked card of `world` — asked.
#[test]
fn the_node_reads_the_accounts_devices_only_where_its_card_lists_them() {
    let mut control = world(true);
    let dev = devices_id(&control);
    assert_eq!(asked(&run(&mut control), &dev), 1, "control: the card marks the devices contract — read");
    let mut w = world(true);
    let owner = craftworks_account::owner_seed(&[0x77; 16]).unwrap();
    let creds = [identity::credential(&w.did, &w.member, &w.a.id.0.to_bytes(), &owner), identity::credential(&w.did, &[0xB1; 32], &w.b.id.0.to_bytes(), &owner)];
    w.net.st.remove(&dev);
    put_card(&mut w.net, &w.did, &w.data, &[("nodes", serde_json::to_string(&creds.iter().map(|c| hex(c)).collect::<Vec<_>>()).unwrap())]);
    let sent = run(&mut w);
    assert_eq!(asked(&sent, &dev), 0, "no mark on the card: the devices contract is never asked for: {sent:?}");
    assert_eq!(sent.iter().filter(|x| matches!(x, Io::Update { .. })).count(), 1, "B placed from the card's devices: {sent:?}");
    assert_eq!(asked(&run(&mut w), &dev), 0, "nor on the next round");
}

/// A MARKED devices contract NOT THERE is DECIDED ABSENT under that card's state (`upkeep::decided_absent`, the record a
/// space's listed tails are kept in): asked once, never again while the card is unchanged — however many rounds run
/// (each begun by a change to the channel or key log). CONTROL: the card changes — asked again, once.
#[test]
fn a_marked_devices_contract_not_there_is_asked_once_per_card_state() {
    let mut w = world(true);
    let dev = devices_id(&w);
    w.net.st.remove(&dev);
    let mut n = 0;
    for _ in 0..5 {
        n += asked(&run(&mut w), &dev);
    }
    assert_eq!(n, 1, "marked, not there: asked once over 5 rounds");
    put_card(&mut w.net, &w.did, &w.data, &[("devices", "1".into()), ("handle", "ann".into())]);
    let mut again = 0;
    for _ in 0..5 {
        again += asked(&run(&mut w), &dev);
    }
    assert_eq!(again, 1, "the card changed: asked again, once");
}

/// One round driven to its end against the network; every message sent.
fn run(w: &mut World) -> Vec<Io> {
    let mut sent = Vec::new();
    let mut todo = account_round::start(&mut w.h, w.member);
    while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
        let reply = w.net.answer(&io);
        // (A write's answer, as the node hands it: `node::put` / `updated` → `picture::written`.)
        if let super::upkeep::Reply::Put { id, ok } | super::upkeep::Reply::Updated { id, ok } = &reply {
            crate::picture::written(&mut w.h, id, *ok);
        }
        if let super::upkeep::Reply::Put { id, ok } = &reply {
            account_round::block_put(&mut w.h, id, *ok);
        }
        sent.push(io);
        todo.extend(account_round::replied(&mut w.h, &reply));
    }
    sent
}

/// THE CARD's MEMBER IS WRITTEN IN THE RUN THAT READS IT MISSING (G2c 3c/3d.4, FOUNDATION "A NODE's OWN WRITE GOES OUT
/// IN THE RUN THAT DECIDES IT"): a fresh registration's card — devices and inbox, no member (live k92 on 8750b33: B's
/// page's `members.me` skipped behind a refused `publish`, the members job that also wrote it gone with 3b; A's node
/// "no member on its card" to the end). ONE account round carries the card's UPDATE, and the card then names THIS
/// account's member (`account::beekem_member` under its data key: the readers' check), byte for byte the page's value.
/// Its PAGE OPEN changes nothing (a write passes the door). Run again: nothing more on the card. CONTROLS: a card naming
/// a member already — never written; `NO_OWN_MEMBER` (8750b33: decided, not written) — the card names no member after.
#[test]
fn g2c3cd4_the_node_writes_its_member_on_its_card_in_the_run_that_reads_it_missing() {
    let data_pub = |w: &World| SigningKey::from_bytes(&w.data).verifying_key().to_bytes();
    let card_of = |w: &World| {
        let mut o = data::Open::new(TAIL, &data_pub(w), "card");
        o.public = true;
        o.id_bytes()
    };
    let member_on = |w: &World| {
        let mut o = data::Open::new(TAIL, &data_pub(w), "card");
        o.public = true;
        o.absorb(&w.net.st[&o.id_bytes()]);
        let Ok(data::Step::Ready(rows)) = o.opened() else { panic!("the card opens") };
        rows.into_iter().find(|(k, _)| k == b"beekem").map(|(_, v)| v)
    };
    let wrote = |sent: &[Io], card: &[u8; 32]| sent.iter().any(|x| matches!(x, Io::Update { id, .. } if id == card));
    for page_open in [false, true] {
        let mut w = world(true);
        let card = put_card_rows(&mut w.net, &w.data, &[("devices", "1".into()), ("inbox", "ab".into())]);
        assert_eq!(card, card_of(&w));
        if page_open {
            crate::door::page_here(&mut w.h);
        }
        let sent = run(&mut w);
        assert!(wrote(&sent, &card), "page open {page_open}: the card's member written in this run: {sent:?}");
        let v = member_on(&w).expect("the card names a member");
        assert!(craftworks_account::beekem_member(&w.did, &data_pub(&w), &v).is_ok(), "its member reads under its data key");
        assert_eq!(String::from_utf8(v).unwrap(), member_value(&w.did, &w.data), "the page's value, byte for byte");
        assert!(!wrote(&run(&mut w), &card), "page open {page_open}: named now — never written again");
    }
    // CONTROL: the card names its member already (`world`'s card) — the round never writes it.
    let mut w = world(true);
    let card = card_of(&w);
    assert!(!wrote(&run(&mut w), &card), "control: a member there — never written");
    // NEGATIVE CONTROL (8750b33): the node decides and does not write — the card still names no member.
    let mut w = world(true);
    put_card_rows(&mut w.net, &w.data, &[("devices", "1".into()), ("inbox", "ab".into())]);
    account_round::NO_OWN_MEMBER.with(|f| f.set(true));
    let sent = run(&mut w);
    account_round::NO_OWN_MEMBER.with(|f| f.set(false));
    assert!(!wrote(&sent, &card) && member_on(&w).is_none(), "negative control: 8750b33's node leaves the card without its member");
}

/// THE NODE ADDS A CURRENT DEVICE: A's node, its page away, adds B (B's leaf signed, B current) with one key change;
/// the new generation escrowed to the words (`g/`) and for the account's LAST MLS epoch the identity keeps (`m/`:
/// K8.6 6c — no MLS code); the generations kept as the account's epochs. B, from the channel alone, is placed; a
/// device from before the tree holding ONLY that kept MLS epoch opens every generation from its `m/`. Run again:
/// nothing more is written.
#[test]
fn the_node_adds_a_current_device_to_the_accounts_tree() {
    let mut w = world(true);
    let sent = run(&mut w);
    assert_eq!(sent.iter().filter(|x| matches!(x, Io::Update { .. })).count(), 1, "one channel step: {sent:?}");
    let rows = channel_rows(&w);
    let ops: Vec<Vec<u8>> = rows.iter().filter(|(k, _)| k.starts_with("o/")).map(|(_, v)| identity::unhex(v).unwrap()).collect();
    assert!(ops.len() >= 3, "the root, B's add, a key change: {}", ops.len());
    // B, from the channel's operations alone, is placed.
    let mut gb = Group::empty(&w.did, w.b.clone());
    let check = craftworks_groups::AccountCheck { current: vec![w.a.id.0.to_bytes(), w.b.id.0.to_bytes()], ever: vec![], writers: vec![w.a.id.0.to_bytes()], leaves: [(w.a.id.0.to_bytes(), w.a.leaf_key().to_bytes()), (w.b.id.0.to_bytes(), w.b.leaf_key().to_bytes())].into_iter().collect() };
    gb.merge_all(&ops, &check);
    assert!(gb.placed(), "B placed by the node");
    // Every generation escrowed (`g/`), MLS-sealed under the LAST kept MLS epoch (`m/<n>/3` — not the earlier one), and
    // kept here as the account's epoch. A reader with ONLY that epoch's secret opens each (the page's `openMlsSealed`).
    assert!(!rows.keys().any(|r| r.starts_with("m/") && !r.ends_with(&format!("/{}", MLS_LAST.0))), "only the last MLS epoch: {:?}", rows.keys().filter(|r| r.starts_with("m/")).collect::<Vec<_>>());
    let gens = gb.generations();
    assert!(!gens.is_empty());
    let key = craftworks_rules::members::mls_seal_key(&MLS_LAST.1);
    for (n, k) in &gens {
        assert!(rows.contains_key(&format!("g/{n}")), "g/{n} escrowed");
        let m = identity::unhex(rows.get(&format!("m/{n}/{}", MLS_LAST.0)).unwrap_or_else(|| panic!("m/{n} sealed for the last MLS epoch"))).unwrap();
        assert_eq!(identity::bag_open(&key, &m), Some(k.to_vec()), "m/{n} opens with the kept MLS epoch alone");
        assert_eq!(identity::bag_open(&craftworks_rules::members::mls_seal_key(&MLS_EARLIER.1), &m), None, "control: not with another epoch");
        assert_eq!(identity::account_epoch_secret(&w.h, &w.member, *n), Some(*k), "generation {n} kept as the account's epoch");
    }
    // (The escrow opens with the words.)
    let (n, k) = gens[0];
    let blob = identity::unhex(&rows[&format!("g/{n}")]).unwrap();
    assert_eq!(craftworks_account::escrow_open(&[0x77u8; 16], &blob), Some(k));
    // AGAIN: in step — nothing written.
    let again = run(&mut w);
    assert_eq!(again.iter().filter(|x| matches!(x, Io::Update { .. })).count(), 0, "nothing more: {again:?}");
    let _ = &w.root;
}

/// THE MLS BRIDGE CLOSED once a device ever credentialed is out (10-28 review: through `m/` a removed device opened the
/// generation after its removal): no `m/` written though the MLS epoch is kept; the words' escrows (`g/`) still.
/// CONTROL: the test above — no device out, `m/` written.
#[test]
fn the_node_writes_no_mls_bridge_once_a_device_is_out() {
    let mut w = world(true);
    // C: credentialed once, then out — the key log moved (its data seed kept), A and B credentialed again, C not.
    let owner = craftworks_account::owner_seed(&[0x77; 16]).unwrap();
    let lid = id(IDLOG, &w.did);
    let log = craftworks_idlog_contract::read(&w.did, &w.net.st[&lid]).unwrap();
    let rotated = craftworks_account::rotate_data(&log, &[0x77; 16], &w.data).unwrap();
    w.net.st.insert(lid, rotated.encode());
    let before = vec![identity::credential(&w.did, &w.member, &w.a.id.0.to_bytes(), &owner), identity::credential(&w.did, &[0xB1; 32], &w.b.id.0.to_bytes(), &owner)];
    let mut creds = craftworks_account::reissue(&w.did, &rotated, &[0x77; 16], &before).expect("credentialed again");
    creds.extend(before);
    creds.push(identity::credential(&w.did, &[0xC1; 32], &[0xC2; 32], &owner));
    assert!(!craftworks_account::mls_bridge_open(&w.did, &rotated, &creds), "C out: the bridge closed");
    w.net.st.insert(id(DEVICES, &craftworks_devices_contract::params(&w.did, &contract_keys::code_hash(IDLOG))), craftworks_devices_contract::encode(&creds));
    run(&mut w);
    let rows = channel_rows(&w);
    assert!(rows.keys().any(|r| r.starts_with("g/")), "the words' escrows written");
    assert!(!rows.keys().any(|r| r.starts_with("m/")), "no MLS-sealed generation: {:?}", rows.keys().filter(|r| r.starts_with("m/")).collect::<Vec<_>>());
}

/// A TREE ITS MERGE LEFT SHORT IS NEVER MARKED FROM (10-28 review: the node's tree, stopped on an operation it waited
/// on, set the shared writing mark to an old generation): an operation whose predecessor is on no row — the merge leaves it
/// waiting, the mark stays as it was. CONTROL: whole — marked.
#[test]
fn the_node_marks_nothing_from_a_tree_its_merge_left_short() {
    let mut w = world(true);
    run(&mut w);
    assert!(identity::account_writing_epoch(&w.h, &w.member).is_some(), "control: a whole merge — marked");
    // A key change of A's on one never written: it waits.
    let rows = channel_rows(&w);
    let ops: Vec<Vec<u8>> = rows.iter().filter(|(k, _)| k.starts_with("o/")).map(|(_, v)| identity::unhex(v).unwrap()).collect();
    let check = craftworks_groups::AccountCheck { current: vec![w.a.id.0.to_bytes(), w.b.id.0.to_bytes()], ever: vec![], writers: vec![w.a.id.0.to_bytes()], leaves: [(w.a.id.0.to_bytes(), w.a.leaf_key().to_bytes()), (w.b.id.0.to_bytes(), w.b.leaf_key().to_bytes())].into_iter().collect() };
    let mut ga = Group::empty(&w.did, w.a.clone());
    ga.merge_all(&ops, &check);
    ga.rotate_seeded([5; 32]).unwrap();
    let orphan = ga.rotate_seeded([6; 32]).unwrap();
    let data_key = SigningKey::from_bytes(&w.data);
    let name = account_round::channel_name(&w.did);
    let mut o = data::Open::new(TAIL, &data_key.verifying_key().to_bytes(), &name);
    o.set_table_key(identity::table_key(&w.data, &name, 0));
    o.absorb(&w.net.st[&o.id_bytes()]);
    o.on_network = true;
    let (s2, hh) = o.prepare_rows(&[(format!("o/{}", craftworks_rules::members::keyop_key(&orphan)).into_bytes(), identity::hex(&orphan).into_bytes())]).unwrap();
    let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
    o.commit(data_key.sign(&p.signed_message(false, s2, &hh)).to_bytes()).unwrap();
    w.net.st.insert(o.id_bytes(), o.state());
    identity::write_epoch(&mut w.h, &w.member, None, None);
    run(&mut w);
    assert_eq!(identity::account_writing_epoch(&w.h, &w.member), None, "a merge left short: nothing marked");
}

/// The account's channel as a fresh page's first step leaves it: its devices' signed leaves, NO operation yet (or a
/// node's stale copy of it) — what the round read 11-28 on the upgrade gate (0 operation(s), 1 current, 1 leaf).
fn channel_with_no_operation(w: &mut World) {
    let data_key = SigningKey::from_bytes(&w.data);
    let name = account_round::channel_name(&w.did);
    let mut o = data::Open::new(TAIL, &data_key.verifying_key().to_bytes(), &name);
    o.set_table_key(identity::table_key(&w.data, &name, 0));
    let (l, s) = w.a.signed_leaf();
    let rows = vec![(format!("d/{}", hex(&w.a.id.0.to_bytes())).into_bytes(), serde_json::json!({ "leaf": hex(&l), "sig": hex(&s) }).to_string().into_bytes())];
    // (At a step past every one the node read — a channel emptied, not a stale copy of it: `picture` judges a state
    // behind one read before short, and decides nothing on it.)
    let _ = o.prepare_rows(&rows).unwrap();
    let (seq, hh) = o.skip_to(9).unwrap();
    let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
    o.commit(data_key.sign(&p.signed_message(false, seq, &hh)).to_bytes()).unwrap();
    w.net.st.insert(o.id_bytes(), o.state());
}

/// AN EMPTY READ JUDGES NOTHING (FOUNDATION "ONE RULE MOVES IT", `Group::mark`): the round reads the account's channel
/// with no operation (this device listed, its leaf there) — the tree it rebuilds places nobody, this device neither —
/// and the writing mark the page set STAYS (11-28, upgrade gate on v459: the round cleared it, the page's next space
/// save was refused). Its trace names what it read: the channel, its seq. CONTROL: the same empty read with THIS device
/// put out by the list (only B current) — cleared.
#[test]
fn an_empty_read_of_the_accounts_channel_leaves_the_writing_mark() {
    // (A node with NO saved tree — the upgrade gate's: a fresh account's node read the channel before any operation.
    // One holding a saved tree writes what the channel lost again: `a_round_merges_from_its_saved_tree_…`.)
    crate::account_round::NO_SAVED_TREE.with(|f| f.set(true));
    let mut w = world(true);
    run(&mut w);
    let marked = identity::account_writing_epoch(&w.h, &w.member);
    assert!(marked.is_some(), "a whole tree: marked");
    channel_with_no_operation(&mut w);
    run(&mut w);
    assert_eq!(identity::account_writing_epoch(&w.h, &w.member), marked, "an empty read: the mark left as it was");
    let trace = identity::upkeep_trace_lines(&w.h);
    assert!(trace.iter().any(|l| l.contains("0 operation(s)") && l.contains(" seq 10,")), "the trace names the channel's seq: {:?}", trace.iter().rev().take(6).collect::<Vec<_>>());
    assert!(trace.iter().any(|l| l.contains("mark left [account]")), "and why the mark was left");
    // CONTROL: this device put out (the list names B alone).
    let mut c = world(true);
    run(&mut c);
    assert!(identity::account_writing_epoch(&c.h, &c.member).is_some());
    // (As `removeDevice` puts A out: the key log moved on — the data seed kept — and B alone credentialed again on its new
    // key; the devices list a UNION — A's old credential stays in it, on the old key: no longer current.)
    let entropy = [0x77u8; 16];
    let owner = craftworks_account::owner_seed(&entropy).unwrap();
    let lid = id(IDLOG, &c.did);
    let log = craftworks_idlog_contract::read(&c.did, &c.net.st[&lid]).unwrap();
    let rotated = craftworks_account::rotate_data(&log, &entropy, &c.data).unwrap();
    c.net.st.insert(lid, rotated.encode());
    let before = vec![identity::credential(&c.did, &c.member, &c.a.id.0.to_bytes(), &owner), identity::credential(&c.did, &[0xB1; 32], &c.b.id.0.to_bytes(), &owner)];
    let mut creds = craftworks_account::reissue(&c.did, &rotated, &entropy, &before[1..]).expect("B credentialed again");
    creds.extend(before);
    let dev = devices_id(&c);
    c.net.st.insert(dev, craftworks_devices_contract::encode(&creds));
    channel_with_no_operation(&mut c);
    run(&mut c);
    assert_eq!(identity::account_writing_epoch(&c.h, &c.member), None, "control: this device put out — cleared");
}

/// CONTROL: B NOT CURRENT (no credential) — its leaf in the channel, but it is not added.
#[test]
fn the_node_does_not_add_a_device_that_is_not_current() {
    let mut w = world(false);
    run(&mut w);
    let rows = channel_rows(&w);
    let ops: Vec<Vec<u8>> = rows.iter().filter(|(k, _)| k.starts_with("o/")).map(|(_, v)| identity::unhex(v).unwrap()).collect();
    let mut gb = Group::empty(&w.did, w.b.clone());
    let check = craftworks_groups::AccountCheck { current: vec![w.a.id.0.to_bytes(), w.b.id.0.to_bytes()], ever: vec![], writers: vec![w.a.id.0.to_bytes()], leaves: [(w.a.id.0.to_bytes(), w.a.leaf_key().to_bytes()), (w.b.id.0.to_bytes(), w.b.leaf_key().to_bytes())].into_iter().collect() };
    gb.merge_all(&ops, &check);
    assert!(!gb.placed(), "B not added");
}

/// A RETIRED member (their page moved to a newer build, leaving this one an empty mandate): the round never starts for
/// them, and a build every member left reads nothing at a wake-up. CONTROL: before retiring, both do.
#[test]
fn a_retired_member_is_not_served_and_a_left_build_reads_nothing() {
    let mut c = world(true);
    assert!(!account_round::woke(&mut c.h).is_empty(), "control: the round starts for a member still here");
    assert_eq!(identity::upkeep_woke(&mut c.h), Some([0x1B; 32]), "control: the inbox read while a member is here");
    let mut w = world(true);
    identity::serve(&mut w.h, Request::UpkeepMandate { me: String::new(), spaces: Vec::new(), spent: Vec::new() }, [9; 32]);
    assert!(identity::upkeep_retired(&w.h, &w.member), "retired by the empty mandate");
    assert!(account_round::woke(&mut w.h).is_empty(), "no round for a retired member");
    assert_eq!(identity::upkeep_woke(&mut w.h), None, "no inbox read for a build every member left");
}

/// K8.7 THE NODE ADOPTS A ROTATED DATA KEY (every page of a device that STAYS closed): the key log's head names a new
/// data key; the new seed is in the NEW channel (the head's key's address — only that key writes it), sealed with a
/// generation this device's tree reaches (`k/<seq>/<n>`, as the remover's page writes it); the node keeps it. CONTROL:
/// before that channel is there, it keeps the old one.
#[test]
fn the_node_adopts_a_rotated_data_key_from_the_channel() {
    use sha2::Digest;
    let mut w = world(true);
    run(&mut w);
    // THE REMOVAL ELSEWHERE: the key log rotated with a new data key.
    let new = [0x6E; 32];
    let lid = id(IDLOG, &w.did);
    let log = craftworks_idlog_contract::read(&w.did, &w.net.st[&lid]).unwrap();
    let rotated = craftworks_account::rotate_data(&log, &[0x77; 16], &new).unwrap();
    w.net.st.insert(lid, rotated.encode());
    // (…and the devices that stay CREDENTIALED AGAIN on the new key, in the same step — `removeDevice`: after a
    // rotation they alone count.)
    let owner = craftworks_account::owner_seed(&[0x77; 16]).unwrap();
    let before = [identity::credential(&w.did, &w.member, &w.a.id.0.to_bytes(), &owner), identity::credential(&w.did, &[0xB1; 32], &w.b.id.0.to_bytes(), &owner)];
    let again = craftworks_account::reissue(&w.did, &rotated, &[0x77; 16], &before).expect("credentialed again");
    w.net.st.insert(id(DEVICES, &craftworks_devices_contract::params(&w.did, &contract_keys::code_hash(IDLOG))), craftworks_devices_contract::encode(&again));
    let seq = rotated.head().seq;
    // CONTROL: no sealed seed in the channel yet — the old key kept.
    run(&mut w);
    assert_eq!(identity::upkeep_account(&w.h, &w.member).map(|(_, d)| d), Some(w.data), "control: nothing to open — the old seed");
    // THE SEED sealed for the devices that stay, with the newest generation this device holds.
    let n = identity::kept_epochs(&w.h, &w.member, &None).into_iter().max().expect("a generation held");
    let secret = identity::account_epoch_secret(&w.h, &w.member, n).expect("its secret");
    let key: [u8; 32] = sha2::Sha256::new().chain_update(b"craftworks 2026-10-27 account data seed, generation-sealed").chain_update(secret).finalize().into();
    let sealed = identity::bag_seal(&key, 0, &new, [4; 12]);
    // (In the NEW channel — at the new key's address, written by it; its table key the names seed's, the old one here.)
    let data_key = SigningKey::from_bytes(&new);
    let name = account_round::channel_name(&w.did);
    let mut o = data::Open::new(TAIL, &data_key.verifying_key().to_bytes(), &name);
    o.set_table_key(identity::table_key(&w.data, &name, 0));
    let (s2, hh) = o.prepare_rows(&[(format!("k/{seq}/{n}").into_bytes(), hex(&sealed).into_bytes())]).unwrap();
    let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
    o.commit(data_key.sign(&p.signed_message(false, s2, &hh)).to_bytes()).unwrap();
    w.net.params.insert(o.id_bytes(), o.params.clone());
    w.net.st.insert(o.id_bytes(), o.state());
    run(&mut w);
    assert_eq!(identity::upkeep_account(&w.h, &w.member).map(|(_, d)| d), Some(new), "the new seed kept");
}

/// A NEW CHANNEL NOT THERE YET IS ASKED AGAIN (live k87-three on e6a5934, 12-19, fz w35–w40: the key log named the
/// new data key, its channel NOT FOUND at w35, and no wake-up began the round again until the probe's page asked at
/// w40): the key log rotated elsewhere, the new channel not made; the round says "not there yet"; the next wake-ups
/// begin it again on the door's backoff (1, 2, 4 …) — each asking the channel — and once it is there, the seed kept.
/// CONTROL (`NO_NEW_CHANNEL_WAIT`, e6a5934): no wake-up begins it.
#[test]
fn a_new_channel_not_there_yet_is_asked_again_on_the_backoff() {
    let go = |off: bool| {
        let mut w = world(true);
        run(&mut w);
        let lid = id(IDLOG, &w.did);
        let log = craftworks_idlog_contract::read(&w.did, &w.net.st[&lid]).unwrap();
        let rotated = craftworks_account::rotate_data(&log, &[0x77; 16], &[0x6E; 32]).unwrap();
        w.net.st.insert(lid, rotated.encode());
        let step = |w: &mut World| if off { with_switch(&account_round::NO_NEW_CHANNEL_WAIT, || run(w)) } else { run(w) };
        step(&mut w);
        // (The round dropped as it ends; each wake-up after: whether it begins the round, which asks the new channel.)
        let mut begun = Vec::new();
        for n in 1..=8u64 {
            w.h.set_secret(identity::UPKEEP_WAKEUPS, &(identity::upkeep_wakeups(&w.h) + 1).to_le_bytes());
            let io = account_round::woke(&mut w.h);
            if !io.is_empty() {
                begun.push(n);
                w.h.set_secret(&[account_round::ROUND, &w.member[..]].concat(), &[]);
                let _ = step(&mut w);
                w.h.set_secret(&[account_round::ROUND, &w.member[..]].concat(), &[]);
            }
        }
        begun
    };
    let begun = go(false);
    eprintln!("NEW CHANNEL NOT THERE: the round begun again at wake-ups {begun:?}");
    let control = go(true);
    eprintln!("NEGATIVE CONTROL (e6a5934): begun again at wake-ups {control:?}");
    assert!(control.is_empty(), "control: nothing begins the round again ({control:?})");
    assert_eq!(begun.first(), Some(&1), "asked again at the next wake-up: {begun:?}");
    assert!(begun.len() >= 3 && begun.len() < 8, "on the backoff, not every wake-up: {begun:?}");
}

/// CHANGE-DRIVEN (10-31, fz: a round for every member on every wake-up cost the build ~1.7 s a minute of a 0.6 s
/// budget): a wake-up inside the deadline starts no round; a change to a contract the round READ starts it at once;
/// a change to any other contract does not. CONTROL: the first wake-up (no pass yet) starts it.
/// AN ACCOUNT ROUND RUNS ON A CHANGE (FOUNDATION §3 R7): once for a member never served here; after, a wake-up begins
/// nothing — a change to a contract it read is MARKED and the next wake-up begins it (one a wake-up: the duty
/// budget). (Before, 10-31: every 10 wake-ups whatever changed, and a stopped round on its own backoff.)
#[test]
fn an_account_round_runs_on_a_change_to_its_contracts() {
    let mut w = world(true);
    let first = account_round::woke(&mut w.h);
    assert!(!first.is_empty(), "control: the first wake-up serves a member never served");
    let read: Vec<[u8; 32]> = first.iter().filter_map(|io| if let Io::Get { id, .. } = io { Some(*id) } else { None }).collect();
    assert!(!read.is_empty(), "control: the round reads contracts");
    // A change while it is out (its reads unanswered): marked, nothing begun now.
    assert!(account_round::notified(&mut w.h, &read[0]).is_empty(), "its round is out: marked, not begun twice");
    // (The round dropped, as a stalled one is.)
    w.h.set_secret(&[account_round::ROUND, &w.member[..]].concat(), &[]);
    assert!(!account_round::woke(&mut w.h).is_empty(), "the change marked meanwhile: the next wake-up begins it");
    w.h.set_secret(&[account_round::ROUND, &w.member[..]].concat(), &[]);
    for n in 0..20u64 {
        w.h.set_secret(identity::UPKEEP_WAKEUPS, &(100 + n).to_le_bytes());
        assert!(account_round::woke(&mut w.h).is_empty(), "served, nothing changed: no wake-up begins it (wake-up {n})");
    }
    account_round::notified(&mut w.h, &[0xEE; 32]);
    assert!(account_round::woke(&mut w.h).is_empty(), "a change to a contract it never read: the next wake-up begins nothing");
    assert!(account_round::notified(&mut w.h, &read[0]).is_empty(), "a change is MARKED, never run in the notification (the duty budget)");
    assert!(!account_round::woke(&mut w.h).is_empty(), "a change to a contract it read: the next wake-up begins it");
}

/// ONE BOUNDARY between an MLS epoch and a tree generation: the identity's (which picks the account's MLS epochs for
/// `m/`) is the groups' own.
#[test]
fn the_mls_epochs_end_where_the_generations_begin() {
    assert_eq!(identity::FIRST_GENERATION, craftworks_groups::FIRST_GENERATION);
}

/// A ROUND READ UNFOLLOWED IS BEGUN AGAIN ONCE ITS MEMBER IS FOLLOWED (FOUNDATION §3 R7, 11-25 k87-three on fz): the
/// session enlisted at its login, its round read before the page's handover made it followed — nothing subscribed, so
/// no change ever began it again and the removal's new key was not adopted with the page closed. Followed since: the
/// next wake-up begins it, its reads subscribed; after that, nothing until a change. CONTROL: the first round of a member
/// not followed subscribes nothing (fails on e539770: the second wake-up began nothing).
#[test]
fn a_round_read_unfollowed_begins_again_once_followed() {
    let mut w = world(true);
    let tick = [identity::UPKEEP_TICK, &w.member[..]].concat();
    let gets = |io: &[Io]| io.iter().filter_map(|x| if let Io::Get { subscribe, .. } = x { Some(*subscribe) } else { None }).collect::<Vec<bool>>();
    // NOT FOLLOWED: its page's last handover longer ago than ACTIVE.
    w.h.set_secret(&tick, &0u64.to_le_bytes());
    w.h.set_secret(identity::UPKEEP_WAKEUPS, &(crate::door::ACTIVE + 10).to_le_bytes());
    assert!(!crate::door::follows(&w.h, &w.member), "control: not followed");
    let first = gets(&account_round::woke(&mut w.h));
    assert!(!first.is_empty() && first.iter().all(|s| !s), "control: a round read unfollowed subscribes nothing: {first:?}");
    w.h.set_secret(&[account_round::ROUND, &w.member[..]].concat(), &[]);
    assert!(account_round::woke(&mut w.h).is_empty(), "served, still not followed, nothing changed: nothing begun");
    // THE HANDOVER (the page here now): followed.
    assert!(identity::upkeep_set_tick(&mut w.h, &w.member));
    assert!(crate::door::follows(&w.h, &w.member), "control: followed now");
    let again = gets(&account_round::woke(&mut w.h));
    assert!(!again.is_empty() && again.iter().all(|s| *s), "followed since its round read: begun again, its reads subscribed: {again:?}");
    w.h.set_secret(&[account_round::ROUND, &w.member[..]].concat(), &[]);
    assert!(account_round::woke(&mut w.h).is_empty(), "served followed, nothing changed: nothing begun");
}

/// A PICTURE BEHIND WHAT THIS NODE SAW IS SHORT (G2c, `picture`): the account's channel read at an EARLIER state than
/// one this node already read or wrote (a stale copy, a late answer) rebuilds a tree that does not place the device the
/// node added since — judged whole, the round ADDED IT AGAIN (a second add and key change, written over a channel that
/// moved on: a generation only this node holds) and MOVED THE WRITING MARK to it. Read behind, it decides nothing: the
/// mark stays, nothing is written. CONTROL: the same read at the newest state — in step, nothing written, the mark kept.
#[test]
fn an_account_round_reading_its_channel_behind_what_it_saw_decides_nothing() {
    let mut w = world(true);
    let name = account_round::channel_name(&w.did);
    let data_pub = SigningKey::from_bytes(&w.data).verifying_key().to_bytes();
    let ch = data::Open::new(TAIL, &data_pub, &name).id_bytes();
    let before = w.net.st[&ch].clone();
    let sent = run(&mut w);
    let writes = |s: &[Io]| s.iter().filter(|x| matches!(x, Io::Update { .. } | Io::Put { .. })).count();
    assert_eq!(writes(&sent), 1, "B added: one channel step");
    let marked = identity::account_writing_epoch(&w.h, &w.member);
    assert!(marked.is_some(), "a whole tree: marked");
    // CONTROL: the newest state read again — in step.
    let again = run(&mut w);
    assert_eq!(writes(&again), 0, "control: in step, nothing written");
    assert_eq!(identity::account_writing_epoch(&w.h, &w.member), marked, "control: the mark kept");
    // THE STALE READ: the channel as it stood before B's add (a copy behind the node's own write).
    w.net.st.insert(ch, before);
    let stale = run(&mut w);
    assert_eq!(writes(&stale), 0, "a read behind: B is not added a second time ({} write(s))", writes(&stale));
    assert_eq!(identity::account_writing_epoch(&w.h, &w.member), marked, "a read behind: the mark left as it was");
}

/// THE ACCOUNT ROUND MERGES FROM ITS SAVED TREE (G2c phase 2, R7 — the keys round's rule): its second round, the channel
/// unchanged, merges NOTHING new (every operation held); before, every round merged every operation from an empty tree,
/// verifying each signature again. CONTROL: no saved tree (`NO_SAVED_TREE`, the rule before) — every operation again.
#[test]
fn an_account_round_merges_only_what_its_saved_tree_lacks() {
    let merged_again = |from_saved: bool| {
        crate::account_round::NO_SAVED_TREE.with(|f| f.set(!from_saved));
        let mut w = world(true);
        run(&mut w);
        run(&mut w);
        crate::account_round::NO_SAVED_TREE.with(|f| f.set(false));
        identity::upkeep_trace_lines(&w.h).into_iter().filter(|l| l.contains("account tree: ") && l.contains("merged new")).last().expect("the round said what it merged")
    };
    let saved = merged_again(true);
    assert!(saved.contains("account tree: 0 of ") && saved.contains("from its saved tree"), "the second round merges nothing new: {saved}");
    let empty = merged_again(false);
    assert!(!empty.contains("account tree: 0 of ") && !empty.contains("from its saved tree"), "control: from empty, every operation again: {empty}");
}

// ---- G2c 3b: A LONG RUN OF THE PAGE's OWN STEPS PAST THE NODE's COPY (live k95-long-tree, 16c3391 / v465, 11-29) ----

/// THE PAGE (this device's, open) ASKS ITS NODE TO DECIDE for the account (`Request::Decide`, identity.js `decide`): the
/// request answered with what its round decided (read after the round, as the delegate's entry answers it — `lib.rs`);
/// the node reads for its round itself (ONE READ PATH), its reads and writes landing on the network; asked again while it
/// marks no generation to write (identity.js waits on the node's mark) — 9 asks at most. The last answer.
fn page_decides_account(w: &mut World, write: bool) -> identity::Answer {
    let app = [9u8; 32];
    let why = if write { identity::DECIDE_WRITE } else { identity::DECIDE_LOOK };
    let mut answer: Option<identity::Answer> = None;
    for _ in 0..1 + 8 {
        crate::door::page_here(&mut w.h);
        if let Some(identity::Answer::Decided { writing: Some(_), .. }) = &answer {
            break;
        }
        let a = identity::serve(&mut w.h, Request::Decide { space: None, stir: [3; 32], why }, app);
        assert!(matches!(a, identity::Answer::Decided { .. }), "{a:?}");
        let io = crate::node::page_asked(&mut w.h);
        land(w, io);
        answer = Some(crate::node::decided_answer(&w.h, &w.member, None));
    }
    answer.expect("asked")
}
/// What the node sent, landed: its writes taken by the network and answered (`node::put` / `updated`); a read answered
/// from the network.
fn land(w: &mut World, mut io: Vec<Io>) {
    while let Some(x) = (!io.is_empty()).then(|| io.remove(0)) {
        match w.net.answer(&x) {
            super::upkeep::Reply::Put { id, ok } => {
                io.extend(crate::node::put(&mut w.h, id, ok).1);
                io.extend(crate::node::follow(&mut w.h));
            }
            super::upkeep::Reply::Updated { id, ok } => io.extend(crate::node::updated(&mut w.h, id, ok).1),
            super::upkeep::Reply::Got { id, state } => {
                if let Some((_, _, o)) = crate::node::got(&mut w.h, id, state) {
                    io.extend(o);
                }
            }
        }
    }
}
/// THE PAGE's KEY CHANGE of the account's tree (members.js `account()`'s rotate): merged from the channel as it is, one
/// key change made, written as a step of the channel SIGNED THROUGH THIS IDENTITY's FORK GUARD (the page's `Sign` and
/// the node's `upkeep_sign_channel` share it), and its new generation HELD here (`EpochHold`, as the page hands it).
fn page_key_change(w: &mut World, n: u8) {
    let (a, b) = (w.a.id.0.to_bytes(), w.b.id.0.to_bytes());
    let check = craftworks_groups::AccountCheck { current: vec![a, b], ever: vec![a, b], writers: vec![a], leaves: [(a, w.a.leaf_key().to_bytes()), (b, w.b.leaf_key().to_bytes())].into_iter().collect() };
    let rows = channel_rows(w);
    let ops: Vec<Vec<u8>> = rows.iter().filter(|(k, _)| k.starts_with("o/")).map(|(_, v)| identity::unhex(v).unwrap()).collect();
    let mut g = Group::empty(&w.did, w.a.clone());
    g.merge_all(&ops, &check);
    let op = g.rotate_seeded([n; 32]).expect("a key change");
    let data_pub = SigningKey::from_bytes(&w.data).verifying_key().to_bytes();
    let name = account_round::channel_name(&w.did);
    let mut o = data::Open::new(TAIL, &data_pub, &name);
    o.set_table_key(identity::table_key(&w.data, &name, 0));
    o.absorb(&w.net.st[&o.id_bytes()]);
    o.on_network = true;
    let step = o.prepare_rows(&[(format!("o/{}", craftworks_rules::members::keyop_key(&op)).into_bytes(), hex(&op).into_bytes())]).unwrap();
    let io = crate::write::signed_with(&mut w.h, &w.member, &mut o, step, identity::upkeep_sign_channel).expect("signed through the fork guard");
    w.net.answer(&io);
    // (An OLD BUILD's page held the generation it reached — G2c 3d: this build's identity refuses it, holding nothing and
    // leaving the mark; the node's round holds what its tree reaches.)
    let (epoch, secret) = g.generations().into_iter().max_by_key(|(e, _)| *e).expect("a generation");
    assert_eq!(identity::serve(&mut w.h, Request::EpochHold { space: None, epoch, secret }, [9; 32]), identity::Answer::Refused(identity::Why::NodeOnly));
}
/// The page open: its node's account round run in its `Decide`s (B added, read again: in step, marked) — the channel's
/// copy held from the page's word; then THE PAGE's OWN RUN of key changes (`changes`) past that copy; then ONE WRITE's
/// `Decide { why: write }` (identity.js `decide`, its reads answered). What that one write's ask was answered.
fn a_write_after_a_long_run_of_the_pages_own_steps(changes: u8) -> (Option<u64>, String, Option<u64>) {
    let mut w = world(true);
    let _ = page_decides_account(&mut w, false);
    let _ = page_decides_account(&mut w, false);
    assert!(identity::account_writing_epoch(&w.h, &w.member).is_some(), "control: in step, marked");
    for n in 0..changes {
        page_key_change(&mut w, 0x50 + n);
    }
    let answer = page_decides_account(&mut w, true);
    // (THE CURRENT generation, as the channel's operations make it: the mark a write must find — G2c 3d, a page's hold
    // refused, the mark from before stands until the node marks again.)
    let newest = tree_from_channel(&w, &[w.a.id.0.to_bytes(), w.b.id.0.to_bytes()]).generations().into_iter().map(|(e, _)| e).max();
    match answer {
        identity::Answer::Decided { writing, why, .. } => (writing, why, newest),
        a => panic!("{a:?}"),
    }
}

/// A PICTURE SHORT ONLY BECAUSE A COPY IS BEHIND WHAT THIS NODE's IDENTITY SIGNED IS NEVER ANSWERED "NOT READY" WHILE A
/// READ CAN SETTLE IT (G2c 3b, FOUNDATION "ONE PICTURE, ONE DECIDER"). Live k95-long-tree on 16c3391 (v465, 11-29): fx's
/// page made 31 key changes of the account's tree — its channel from seq 7 to 77, each step signed by this identity —
/// while its node held the channel at seq 7 from the page's word; the write after asked `Decide { why: write }` 30 times
/// and every answer was "its own feed read at seq 7, below seq 77 its identity signed". Now (a) the round reads exactly
/// that contract again AT ONCE (`picture::reread`), and (b) ONE READ PATH: no copy from the page's word — a kept copy
/// answers only while immutable or subscribed (`door::current`). FAILS on 16c3391 (one write's ask: no mark — "its own
/// feed read at seq 2, below seq 14 its identity signed"). With no copy from the page's word the stale copy this needed
/// is not reachable: settled with either rule off and with both (measured, printed). The removed path's control is the
/// group-check ban on a page-said copy (`tools/group-check.mjs`).
#[test]
fn a_write_after_a_long_run_of_the_pages_own_steps_is_decided_in_its_ask() {
    let (writing, why, newest) = a_write_after_a_long_run_of_the_pages_own_steps(12);
    assert!(writing.is_some() && writing == newest, "the write's one ask found the node's mark on the current generation ({newest:?}): {writing:?} {why}");
    // (G2c 3d: the page also FOLLOWS what its node holds from its word — a third path; off in the controls. And a page's
    // request CARRIES the wake-up's background — a fourth; off too. Each run on its own thread: the delegate's
    // per-instance state — `door`'s spacing of a contract's UPDATEs — starts fresh, as an instance's does.)
    // (Copies let go by the page's word ALONE no longer settle it: the page's hold of its tree's new generation — which
    // let every copy go, `page_ahead` — is refused since 3d; this build's page makes no key change of its own.)
    for (reread, one_path) in [(true, false), (false, true), (false, false)] {
        let (writing, why, newest) = std::thread::spawn(move || {
            crate::node::NO_CARRY.with(|f| f.set(true));
            crate::picture::NO_REREAD.with(|f| f.set(!reread));
            crate::door::NO_FRESH_RULE.with(|f| f.set(!one_path));
            a_write_after_a_long_run_of_the_pages_own_steps(12)
        })
        .join()
        .expect("the run");
        eprintln!("LONG RUN OF OWN STEPS (read again at once {reread}, one read path {one_path}): mark {writing:?} newest {newest:?} — {why}");
        // (Without the read again at once — measured, printed only: since 12-22 a copy whose subscribe was SENT is current
        // (`door::sub_sent`, freenet answers the GET before the subscribe), and this harness never notifies the page's
        // writes to the node's subscription — the copy stands at seq 2. The read again at once is what settles it.)
        if reread {
            assert!(writing.is_some() && writing == newest, "settled (read again at once {reread}, one read path {one_path}): {writing:?} {why}");
        }
    }
}

/// THE PAGE ADDS A DEVICE (members.js `account()`'s reconcile): B, current now, added to the tree as the channel holds
/// it and a key change made — one step through this identity's fork guard, the new generation held (`EpochHold`).
fn page_adds_b(w: &mut World) {
    let (a, b) = (w.a.id.0.to_bytes(), w.b.id.0.to_bytes());
    let check = craftworks_groups::AccountCheck { current: vec![a, b], ever: vec![a, b], writers: vec![a], leaves: [(a, w.a.leaf_key().to_bytes()), (b, w.b.leaf_key().to_bytes())].into_iter().collect() };
    let rows = channel_rows(w);
    let ops: Vec<Vec<u8>> = rows.iter().filter(|(k, _)| k.starts_with("o/")).map(|(_, v)| identity::unhex(v).unwrap()).collect();
    let mut g = Group::empty(&w.did, w.a.clone());
    g.merge_all(&ops, &check);
    // (The page's reconcile, through the one door: B listed, not placed — added, one key change.)
    let hexs = |m: &[u8; 32]| hex(m);
    let cards: Vec<craftworks_groups::Card> = [(a, w.a.leaf_key().to_bytes()), (b, w.b.leaf_key().to_bytes())].iter().map(|(m, l)| (hexs(m), *m, *l)).collect();
    let listed = [hexs(&a), hexs(&b)];
    let ins: std::collections::BTreeMap<String, [u8; 32]> = listed.iter().map(|d| (d.clone(), [0; 32])).collect();
    let rec = g.reconcile(&cards, &|d| listed.iter().any(|l| l == d), &ins, &Default::default(), [0x61; 32]);
    assert!(!rec.added.is_empty() && rec.ops.len() >= 2, "B added, one key change: {:?}", rec.not);
    let data_pub = SigningKey::from_bytes(&w.data).verifying_key().to_bytes();
    let name = account_round::channel_name(&w.did);
    let mut o = data::Open::new(TAIL, &data_pub, &name);
    o.set_table_key(identity::table_key(&w.data, &name, 0));
    o.absorb(&w.net.st[&o.id_bytes()]);
    o.on_network = true;
    let rows: Vec<(Vec<u8>, Vec<u8>)> = rec.ops.iter().map(|op| (format!("o/{}", craftworks_rules::members::keyop_key(op)).into_bytes(), hex(op).into_bytes())).collect();
    let step = o.prepare_rows(&rows).unwrap();
    let io = crate::write::signed_with(&mut w.h, &w.member, &mut o, step, identity::upkeep_sign_channel).expect("signed through the fork guard");
    w.net.answer(&io);
    // (An OLD BUILD's page held the generation it reached — G2c 3d: this build's identity refuses it, holding nothing and
    // leaving the mark; the node's round holds what its tree reaches.)
    let (epoch, secret) = g.generations().into_iter().max_by_key(|(e, _)| *e).expect("a generation");
    assert_eq!(identity::serve(&mut w.h, Request::EpochHold { space: None, epoch, secret }, [9; 32]), identity::Answer::Refused(identity::Why::NodeOnly));
}
/// A fresh account, its member NOT FOLLOWED yet, its page open: its node's account round reads the devices list (A alone)
/// in the page's `Decide`s; then B's device is CREDENTIALED (another device's write — never this identity's); the member
/// followed (`followed_after`) or not; the page ADDS B (and changes the key); ONE WRITE asks. What it was answered.
fn a_write_after_a_device_joined(followed_after: bool) -> (Option<u64>, String, Option<u64>) {
    let mut w = world(false);
    identity::upkeep_set_tick(&mut w.h, &w.member);
    w.h.set_secret(identity::UPKEEP_WAKEUPS, &(30 + crate::door::ACTIVE + 1).to_le_bytes());
    assert!(!crate::door::follows(&w.h, &w.member), "not followed yet");
    let _ = page_decides_account(&mut w, false);
    let _ = page_decides_account(&mut w, false);
    assert!(identity::account_writing_epoch(&w.h, &w.member).is_some(), "control: A alone, in step, marked");
    let owner = craftworks_account::owner_seed(&[0x77; 16]).unwrap();
    let creds = vec![identity::credential(&w.did, &w.member, &w.a.id.0.to_bytes(), &owner), identity::credential(&w.did, &[0xB1; 32], &w.b.id.0.to_bytes(), &owner)];
    let dev = devices_id(&w);
    w.net.st.insert(dev, craftworks_devices_contract::encode(&creds));
    if followed_after {
        let m = w.member;
        identity::upkeep_set_tick(&mut w.h, &m);
    }
    page_adds_b(&mut w);
    let answer = page_decides_account(&mut w, true);
    let newest = tree_from_channel(&w, &[w.a.id.0.to_bytes(), w.b.id.0.to_bytes()]).generations().into_iter().map(|(e, _)| e).max();
    match answer {
        identity::Answer::Decided { writing, why, .. } => (writing, why, newest),
        a => panic!("{a:?}"),
    }
}

/// A DEVICE CREDENTIALED WHILE THE PAGE WRITES REACHES THE NODE (live k95-long-tree on 81eec94, 11-29): fx's node read the
/// account's key log and card at 16:48:26 for a member not followed yet and held them AS CONTENT-ADDRESSED for good
/// (`door::issue`: an entry first made by an unsubscribed ask), so fy's device — credentialed at 16:48:49 — never
/// reached its check: the page's add of fy refused there, every operation after waiting on it, the merge never settled,
/// no mark (cleared by the page's deeper generation), the write refused after 120 s, answered a case from before. Now
/// what a round reads that is not content-addressed CAN CHANGE (`door::can_change`; followed once any ask subscribes
/// it): the page's tree ahead lets the copy go — B current, its add merged, marked. Followed meanwhile or not.
/// NEGATIVE CONTROL: 81eec94's door (`HELD_FOR_GOOD`) — no mark, the answer naming the merge's wait; with
/// `NO_MERGE_CASE` too (81eec94's round) — answered a case from before.
#[test]
fn a_device_credentialed_while_the_page_writes_reaches_the_node() {
    for followed in [false, true] {
        let (writing, why, newest) = a_write_after_a_device_joined(followed);
        assert!(writing.is_some() && writing == newest, "followed meanwhile {followed}: the write's ask found the node's mark on the current generation ({newest:?}): {writing:?} {why}");
    }
    // (The devices list reaches the node by its own read — ONE READ PATH; held for good, the copy stays as first read.)
    crate::door::HELD_FOR_GOOD.with(|f| f.set(true));
    let (writing, why, newest) = a_write_after_a_device_joined(true);
    crate::account_round::NO_MERGE_CASE.with(|f| f.set(true));
    let (writing2, why2, _) = a_write_after_a_device_joined(true);
    crate::door::HELD_FOR_GOOD.with(|f| f.set(false));
    crate::account_round::NO_MERGE_CASE.with(|f| f.set(false));
    assert!(writing != newest && why.contains("merge waits"), "negative control: held for good, unfollowed — no mark on the current generation, the merge's wait named: {writing:?} {why}");
    assert!(!why2.contains("merge waits"), "negative control: and no merge case — answered a case from before: {writing2:?} {why2}");
}

// ---- G2c 3d: THE PAGE's ACCOUNT TREE DELETED (members.js `accountTreeOf`/`account()`, keys.js's reconciles and its
// `stray` gate, the 10-minute job) — THE NODE ALONE REACHES EACH RESULT; each test FAILS with its twin off (`NO_*`). ----

/// Runs `f` with `flag` set, then clears it.
fn with_switch<T>(flag: &'static std::thread::LocalKey<std::cell::Cell<bool>>, f: impl FnOnce() -> T) -> T {
    flag.with(|x| x.set(true));
    let out = f();
    flag.with(|x| x.set(false));
    out
}
/// The next wake-up (a new event: what the node's two-round flush waits for).
fn next_wakeup(w: &mut World) {
    let wk = identity::upkeep_wakeups(&w.h) + 1;
    w.h.set_secret(identity::UPKEEP_WAKEUPS, &wk.to_le_bytes());
}
/// The account's tree as the channel's operations make it, merged as A (its check: `current`).
fn tree_from_channel(w: &World, current: &[[u8; 32]]) -> Group {
    let (a, b) = (w.a.id.0.to_bytes(), w.b.id.0.to_bytes());
    let ops: Vec<Vec<u8>> = channel_rows(w).iter().filter(|(k, _)| k.starts_with("o/")).map(|(_, v)| identity::unhex(v).unwrap()).collect();
    // (The root's makers as the channel holds them — `account_inputs`, page and node.)
    let (_, writers) = craftworks_groups::account_inputs(&ops, &[]);
    let check = craftworks_groups::AccountCheck { current: current.to_vec(), ever: vec![a, b], writers, leaves: [(a, w.a.leaf_key().to_bytes()), (b, w.b.leaf_key().to_bytes())].into_iter().collect() };
    let mut g = Group::empty(&w.did, w.a.clone());
    g.merge_all(&ops, &check);
    g
}

/// keys.js `removeNow` → `tree.reconcile()` (the REMOVER's page took the removed device out of the account's tree,
/// while its node's round stopped at the key log's new data key: "its new channel is not there yet"): the remover's node
/// — its rotation pending in the identity (`DataPending`), named by the key log's head — stays on the OLD channel and
/// takes B out there (one removal, one key change), and says the tree places no stray (`Decided.placed`: the gate the
/// page's `stray` check was, so the new seed may be sealed). CONTROL (`NO_REMOVER_STAYS`): the node stops on the new
/// key — B still placed.
#[test]
fn g2c3d_the_remover_s_node_takes_the_removed_device_out_on_its_old_channel() {
    let go = |off: bool| {
        let mut w = world(true);
        run(&mut w);
        let (a, b) = (w.a.id.0.to_bytes(), w.b.id.0.to_bytes());
        assert!(tree_from_channel(&w, &[a, b]).members().contains(&b), "before: B placed");
        // THE REMOVAL (membership.remove → identity.removeDevice): the key log rotated to a new data key, A credentialed
        // again on it, the new seed pending HERE.
        let new = [0x6F; 32];
        let lid = id(IDLOG, &w.did);
        let log = craftworks_idlog_contract::read(&w.did, &w.net.st[&lid]).unwrap();
        let rotated = craftworks_account::rotate_data(&log, &[0x77; 16], &new).unwrap();
        w.net.st.insert(lid, rotated.encode());
        let owner = craftworks_account::owner_seed(&[0x77; 16]).unwrap();
        let again = craftworks_account::reissue(&w.did, &rotated, &[0x77; 16], &[identity::credential(&w.did, &w.member, &a, &owner)]).expect("A credentialed again");
        // (The devices contract a grow-only set: the credentials on the old key stay beside the new one.)
        let mut all = craftworks_devices_contract::decode(&w.net.st[&devices_id(&w)]).unwrap();
        all.extend(again);
        w.net.st.insert(devices_id(&w), craftworks_devices_contract::encode(&all));
        assert!(matches!(identity::serve(&mut w.h, Request::DataPending { data: new, seq: rotated.head().seq }, [9; 32]), identity::Answer::DataPendingIs { pending: Some(_) }));
        let step = |w: &mut World| if off { with_switch(&account_round::NO_REMOVER_STAYS, || run(w)) } else { run(w) };
        step(&mut w);
        step(&mut w);
        (tree_from_channel(&w, &[a]).members().contains(&b), identity::upkeep_placed(&w.h, &w.member, None), identity::upkeep_decided(&w.h, &w.member).into_iter().map(|d| d.why).collect::<Vec<_>>())
    };
    let (b_in, placed, said) = go(false);
    assert!(!b_in && placed == Some(true), "the remover's node took B out on the old channel, no stray: {said:?}");
    let (b_in, _, said) = go(true);
    assert!(b_in, "control (`NO_REMOVER_STAYS`): the node stopped on the new key — B still placed: {said:?}");
}

/// THE ACCOUNT's CHANNEL DUE A FLUSH is flushed by its NODE (storage's flush of the page's own writes of key changes,
/// before G2c 3d): 31 rows pending, the node's next rows (B's add) flush it first — its blocks put, then (another event)
/// the step naming the root, then the rows. CONTROL (`NO_ACCOUNT_FLUSH`): left to a page — B never added.
#[test]
fn g2c3d_the_node_flushes_the_accounts_channel() {
    let go = |off: bool| {
        let mut w = world(true);
        // (28 rows more, as pages wrote them: 31 pending.)
        let data_key = SigningKey::from_bytes(&w.data);
        let name = account_round::channel_name(&w.did);
        let mut o = data::Open::new(TAIL, &data_key.verifying_key().to_bytes(), &name);
        o.set_table_key(identity::table_key(&w.data, &name, 0));
        o.absorb(&w.net.st[&o.id_bytes()]);
        let rows: Vec<(Vec<u8>, Vec<u8>)> = (0..28).map(|i| (format!("x/{i}").into_bytes(), b"filler".to_vec())).collect();
        let (seq, hh) = o.prepare_rows(&rows).unwrap();
        let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
        o.commit(data_key.sign(&p.signed_message(false, seq, &hh)).to_bytes()).unwrap();
        w.net.st.insert(o.id_bytes(), o.state());
        assert!(data::flush_due(o.pending_rows(), 2), "due a flush with the node's rows");
        for _ in 0..4 {
            if off {
                with_switch(&account_round::NO_ACCOUNT_FLUSH, || run(&mut w));
            } else {
                run(&mut w);
            }
            next_wakeup(&mut w);
        }
        let (a, b) = (w.a.id.0.to_bytes(), w.b.id.0.to_bytes());
        (tree_from_channel(&w, &[a, b]).members().contains(&b), identity::upkeep_decided(&w.h, &w.member).into_iter().map(|d| d.why).collect::<Vec<_>>())
    };
    let (b_in, said) = go(false);
    assert!(b_in, "flushed by the node, then B added: {said:?}");
    let (b_in, said) = go(true);
    assert!(!b_in, "control (`NO_ACCOUNT_FLUSH`): left to a page — B never added: {said:?}");
}

/// THE FLUSH's BLOCKS ARE CARRIED BY THIS NODE's PAGES, as every contract a node makes (`write::carried`): a page reads a
/// delegate's PUT NOT THERE (freenet #6409). Live k95-long-tree 12-23: fx's node flushed the channel (50 blocks), none
/// listed, and fx's own page could not open the new tree. CONTROL (`NO_WRITE_CARRY`): put, none listed.
#[test]
fn g2c3d_the_accounts_channel_flush_is_carried_by_its_page() {
    let go = |off: bool| {
        let mut w = world(true);
        let data_key = SigningKey::from_bytes(&w.data);
        let name = account_round::channel_name(&w.did);
        let mut o = data::Open::new(TAIL, &data_key.verifying_key().to_bytes(), &name);
        o.set_table_key(identity::table_key(&w.data, &name, 0));
        o.absorb(&w.net.st[&o.id_bytes()]);
        let rows: Vec<(Vec<u8>, Vec<u8>)> = (0..28).map(|i| (format!("x/{i}").into_bytes(), b"filler".to_vec())).collect();
        let (seq, hh) = o.prepare_rows(&rows).unwrap();
        let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
        o.commit(data_key.sign(&p.signed_message(false, seq, &hh)).to_bytes()).unwrap();
        w.net.st.insert(o.id_bytes(), o.state());
        let (mut put, mut listed) = (Vec::new(), Vec::new());
        let body = |w: &mut World, put: &mut Vec<[u8; 32]>, listed: &mut Vec<[u8; 32]>| {
            let mut todo = account_round::start(&mut w.h, w.member);
            while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
                let block = matches!(io, Io::Put { code: crate::upkeep::Code::Block | crate::upkeep::Code::Sealed, .. });
                let reply = w.net.answer(&io);
                if let (true, super::upkeep::Reply::Put { id, .. }) = (block, &reply) {
                    put.push(*id);
                }
                todo.extend(account_round::replied(&mut w.h, &reply));
            }
            *listed = crate::door::page_carrying(&w.h);
        };
        if off {
            with_switch(&crate::write::NO_WRITE_CARRY, || body(&mut w, &mut put, &mut listed));
        } else {
            body(&mut w, &mut put, &mut listed);
        }
        (put.len(), put.iter().filter(|id| listed.contains(id)).count())
    };
    let (put, listed) = go(false);
    assert!(put > 0 && listed == put, "{listed} of {put} block(s) listed for the pages to carry");
    let (put, listed) = go(true);
    assert!(put > 0 && listed == 0, "control (`NO_WRITE_CARRY`): {listed} of {put} listed");
}

/// THE FLUSH's STEP NEVER LANDS BEFORE ITS BLOCKS — signed once every block's PUT is answered (sim device-joins seeds
/// 291/398 at 1000 seeds: the node signed the step at the next event while its blocks' PUTs were still out; the step
/// landed first, its own round read a block NOT THERE and stopped for good — the mark ahead of the channel's generation at rest). Here every block PUT is HELD back for
/// four wake-ups, then answered: the channel never names a root whose blocks the network lacks, and once they land the
/// node flushes and adds B. CONTROL (`NO_FLUSH_ANSWERED`): the step signed at the next event — a root named, its
/// blocks not there.
#[test]
fn g2c3d_the_accounts_channel_names_no_root_before_its_blocks_puts_are_answered() {
    // (A run that answers everything but a block's PUT: those held.)
    fn run_holding(w: &mut World, held: &mut Vec<Io>) {
        let mut todo = account_round::start(&mut w.h, w.member);
        while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
            if matches!(io, Io::Put { code: crate::upkeep::Code::Block | crate::upkeep::Code::Sealed, .. }) {
                held.push(io);
                continue;
            }
            let reply = w.net.answer(&io);
            if let super::upkeep::Reply::Put { id, ok } | super::upkeep::Reply::Updated { id, ok } = &reply {
                crate::picture::written(&mut w.h, id, *ok);
            }
            if let super::upkeep::Reply::Put { id, ok } = &reply {
                account_round::block_put(&mut w.h, id, *ok);
            }
            todo.extend(account_round::replied(&mut w.h, &reply));
        }
    }
    // (The channel on the network names a root a block of which is not there.)
    fn names_a_missing_block(w: &World) -> bool {
        let data_pub = SigningKey::from_bytes(&w.data).verifying_key().to_bytes();
        let name = account_round::channel_name(&w.did);
        let mut o = data::Open::new(TAIL, &data_pub, &name);
        o.set_table_key(identity::table_key(&w.data, &name, 0));
        o.absorb(&w.net.st[&o.id_bytes()]);
        loop {
            match o.opened() {
                Ok(data::Step::Need(cids)) => {
                    for cid in cids {
                        let bid = crate::table::block_id(&o, &cid, &contract_keys::code_hash(SEALED), &contract_keys::code_hash(BLOCK)).expect("a block's place");
                        let Some(st) = w.net.st.get(&bid) else { return true };
                        o.absorb_block(&cid, st);
                    }
                }
                _ => return false,
            }
        }
    }
    let go = |off: bool| {
        let mut w = world(true);
        let data_key = SigningKey::from_bytes(&w.data);
        let name = account_round::channel_name(&w.did);
        let mut o = data::Open::new(TAIL, &data_key.verifying_key().to_bytes(), &name);
        o.set_table_key(identity::table_key(&w.data, &name, 0));
        o.absorb(&w.net.st[&o.id_bytes()]);
        let rows: Vec<(Vec<u8>, Vec<u8>)> = (0..28).map(|i| (format!("x/{i}").into_bytes(), b"filler".to_vec())).collect();
        let (seq, hh) = o.prepare_rows(&rows).unwrap();
        let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
        o.commit(data_key.sign(&p.signed_message(false, seq, &hh)).to_bytes()).unwrap();
        w.net.st.insert(o.id_bytes(), o.state());
        let mut held = Vec::new();
        let mut missing_seen = false;
        let body = |w: &mut World, held: &mut Vec<Io>, missing_seen: &mut bool| {
            for i in 0..8 {
                if i < 4 {
                    run_holding(w, held);
                } else {
                    // (The held PUTs land, late.)
                    for io in held.drain(..) {
                        if let super::upkeep::Reply::Put { id, ok } = w.net.answer(&io) {
                            account_round::block_put(&mut w.h, &id, ok);
                        }
                    }
                    run(w);
                }
                *missing_seen |= names_a_missing_block(w);
                next_wakeup(w);
            }
        };
        if off {
            with_switch(&account_round::NO_FLUSH_ANSWERED, || body(&mut w, &mut held, &mut missing_seen));
        } else {
            body(&mut w, &mut held, &mut missing_seen);
        }
        let (a, b) = (w.a.id.0.to_bytes(), w.b.id.0.to_bytes());
        let b_in = !names_a_missing_block(&w) && tree_from_channel(&w, &[a, b]).members().contains(&b);
        (missing_seen, b_in, identity::upkeep_decided(&w.h, &w.member).into_iter().map(|d| d.why).collect::<Vec<_>>())
    };
    let (missing, b_in, said) = go(false);
    assert!(!missing, "no root named before its blocks are there: {said:?}");
    assert!(b_in, "its blocks landed: flushed, then B added: {said:?}");
    let (missing, _, said) = go(true);
    assert!(missing, "control (`NO_FLUSH_ANSWERED`): the step lands before its blocks: {said:?}");
}

/// MORE ROWS THAN ONE STEP HOLDS (sim device-joins seed 2 at 1000 seeds: 37 operations its saved tree kept while a
/// flush waited on its blocks; the channel flushed, nothing pending, and the round asked a flush of an empty tail —
/// "nothing to flush", for good, the mark ahead of the channel): written `FLUSH_AT - 1` a step, the channel flushed
/// between. Here A's node holds 36 key changes the channel lacks: all reach the channel. CONTROL (`NO_ROWS_CAP`): never.
#[test]
fn g2c3d_more_rows_than_a_step_holds_reach_the_channel() {
    let go = |off: bool| {
        let mut w = world(true);
        run(&mut w);
        run(&mut w);
        let (a, b) = (w.a.id.0.to_bytes(), w.b.id.0.to_bytes());
        let seed = identity::upkeep_device_seed(&w.h, &w.member).expect("A's seed");
        let (mut g, saved) = account_round::saved_tree(&w.h, &w.member, &w.did, &seed);
        assert!(saved && g.placed(), "A's node saved its tree");
        let made: Vec<Vec<u8>> = (0..36u8).map(|i| g.rotate_seeded([i; 32]).expect("a key change")).collect();
        account_round::keep_tree(&mut w.h, &w.member, &g);
        for _ in 0..8 {
            if off {
                with_switch(&account_round::NO_ROWS_CAP, || run(&mut w));
            } else {
                run(&mut w);
            }
            next_wakeup(&mut w);
        }
        let on: Vec<String> = channel_rows(&w).into_iter().filter(|(k, _)| k.starts_with("o/")).map(|(_, v)| v).collect();
        let _ = (a, b);
        (made.iter().filter(|op| on.contains(&hex(op))).count(), identity::upkeep_decided(&w.h, &w.member).into_iter().map(|d| d.why).collect::<Vec<_>>())
    };
    let (n, said) = go(false);
    assert_eq!(n, 36, "every key change on the channel: {said:?}");
    let (n, said) = go(true);
    assert!(n < 36, "control (`NO_ROWS_CAP`): stopped short ({n}): {said:?}");
}

/// members.js `openMlsSealed` (a device from before the tree — it holds the account's MLS epochs — opens each
/// generation's `m/<n>/<e>` copy and holds it): the node does, for a device NOT placed. Here A is not in the tree (B made
/// the root); B's copy of its generation under the account's last MLS epoch is in the channel; A's node holds that
/// generation. CONTROL (`NO_MLS_OPEN`): nothing held.
#[test]
fn g2c3d_a_device_from_before_the_tree_opens_the_mls_sealed_copies() {
    let go = |off: bool| {
        let mut w = world(true);
        let (mut g, root) = Group::create(&w.did, w.b.clone()).unwrap();
        let rot = g.rotate_seeded([8; 32]).unwrap();
        let (n, secret) = g.generations().into_iter().max_by_key(|(e, _)| *e).unwrap();
        let sealed = identity::bag_seal(&craftworks_rules::members::mls_seal_key(&MLS_LAST.1), MLS_LAST.0 as u32, &secret, [6; 12]);
        // (The channel afresh: B's root and B's copy; A's leaf signed.)
        let data_key = SigningKey::from_bytes(&w.data);
        let name = account_round::channel_name(&w.did);
        let mut o = data::Open::new(TAIL, &data_key.verifying_key().to_bytes(), &name);
        o.set_table_key(identity::table_key(&w.data, &name, 0));
        let (l, sg) = w.a.signed_leaf();
        let rows = vec![
            (format!("o/{}", craftworks_rules::members::keyop_key(&root)).into_bytes(), hex(&root).into_bytes()),
            (format!("o/{}", craftworks_rules::members::keyop_key(&rot)).into_bytes(), hex(&rot).into_bytes()),
            (format!("m/{n}/{}", MLS_LAST.0).into_bytes(), hex(&sealed).into_bytes()),
            (format!("d/{}", hex(&w.a.id.0.to_bytes())).into_bytes(), serde_json::json!({ "leaf": hex(&l), "sig": hex(&sg) }).to_string().into_bytes()),
        ];
        let (seq, hh) = o.prepare_rows(&rows).unwrap();
        let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
        o.commit(data_key.sign(&p.signed_message(false, seq, &hh)).to_bytes()).unwrap();
        w.net.st.insert(o.id_bytes(), o.state());
        if off {
            with_switch(&account_round::NO_MLS_OPEN, || run(&mut w));
        } else {
            run(&mut w);
        }
        (identity::account_epoch_secret(&w.h, &w.member, n), secret)
    };
    let (held, secret) = go(false);
    assert_eq!(held, Some(secret), "the generation opened with the account's MLS epoch, held");
    assert_eq!(go(true).0, None, "control (`NO_MLS_OPEN`): nothing held");
}

/// members.js `cleanChannel` (which rows of the old channel the remover vouches for, each generation's escrow made
/// again, the new seed sealed with the mark — on the page, from its own tree): the node's `clean_channel`. Every
/// operation, the signed leaves only, the words' escrows as they stand; no `m/`, nothing unknown; `g/<n>` for every
/// generation held, to the key log's encryption key; `k/<seq>/<n>` opening to the seed with the generation of the tree
/// its round judged ON THIS KEY LOG's HEAD. REFUSED while its tree places a stray (CONTROL: `Decided.placed` false — no
/// rows, its case said), and — K8.7, live k87-rot on 4aabd8d — for a rotation's head no round has judged yet (CONTROL:
/// the key log rotated after the round: before the rule the seed was sealed with the generation from before the
/// removal, which the removed device reaches — sim `device-out-seed`, I-m).
#[test]
fn g2c3d_the_node_cleans_the_channel_a_rotation_moves() {
    let mut w = world(true);
    run(&mut w);
    run(&mut w);
    let (judged, mark) = account_round::complete(&w.h, &w.member).expect("the round's gate: its tree places exactly the devices list");
    let held = identity::account_generations(&w.h, &w.member);
    let (l, sg) = w.a.signed_leaf();
    let good = serde_json::json!({ "leaf": hex(&l), "sig": hex(&sg) }).to_string();
    let bad = serde_json::json!({ "leaf": hex(&l), "sig": hex(&[7u8; 64]) }).to_string();
    let rows: Vec<(String, String)> = vec![
        ("o/aa".into(), "op".into()),
        (format!("d/{}", hex(&w.a.id.0.to_bytes())), good),
        (format!("d/{}", hex(&w.b.id.0.to_bytes())), bad),
        ("e/000000000001".into(), "escrow".into()),
        ("info".into(), "i".into()),
        ("start".into(), "0".into()),
        ("g/123".into(), "old".into()),
        ("m/1/3".into(), "mls".into()),
        ("zz".into(), "unknown".into()),
    ];
    let lid = id(IDLOG, &w.did);
    let log = w.net.st[&lid].clone();
    let seed = [0x5E; 32];
    let identity::Answer::ChannelCleaned { rows: out, why } = account_round::clean_channel(&w.h, &w.member, &rows, judged, seed, &log, [1; 32]) else { panic!("cleaned") };
    assert!(why.is_empty(), "{why}");
    let keys: Vec<&str> = out.iter().map(|(k, _)| k.as_str()).collect();
    for k in ["o/aa", "e/000000000001", "info", "start"] {
        assert!(keys.contains(&k), "{k} carried: {keys:?}");
    }
    assert!(keys.contains(&format!("d/{}", hex(&w.a.id.0.to_bytes())).as_str()), "a signed leaf carried");
    assert!(!keys.contains(&format!("d/{}", hex(&w.b.id.0.to_bytes())).as_str()), "a leaf its member did not sign: dropped");
    assert!(!keys.contains(&"m/1/3") && !keys.contains(&"zz") && !keys.contains(&"g/123"), "no m/, nothing unknown, no escrow carried as it was: {keys:?}");
    for (n, _) in &held {
        assert!(keys.contains(&format!("g/{n}").as_str()), "g/{n} made again");
    }
    // (Every operation the node's tree holds, though the page's rows lacked them — live k87-three on 2374: the removal
    // written a moment before the page read the old channel. Fails without the rule: none of these is in `rows`.)
    for k in channel_rows(&w).keys().filter(|k| k.starts_with("o/")) {
        assert!(keys.contains(&k.as_str()), "{k}: the node's operation carried");
    }
    let k = out.iter().find(|(k, _)| *k == format!("k/{judged}/{mark}")).expect("the seed sealed with the generation judged on this head");
    let secret = identity::account_epoch_secret(&w.h, &w.member, mark).unwrap();
    assert_eq!(identity::bag_open(&craftworks_rules::members::data_seal_key(&secret), &identity::unhex(&k.1).unwrap()), Some(seed.to_vec()), "opens to the seed");
    // CONTROL: a current device not placed yet (live k87-three on 2374) — refused, said.
    account_round::set_complete_for_tests(&mut w.h, &w.member, None);
    let identity::Answer::ChannelCleaned { rows: out, why } = account_round::clean_channel(&w.h, &w.member, &rows, judged, seed, &log, [1; 32]) else { panic!("answered") };
    assert!(out.is_empty() && why.contains("every device that stays"), "control: a staying device not placed — refused, said: {why}");
    account_round::set_complete_for_tests(&mut w.h, &w.member, Some((judged, mark)));
    identity::upkeep_set_placed(&mut w.h, &w.member, None, false);
    let identity::Answer::ChannelCleaned { rows: out, why } = account_round::clean_channel(&w.h, &w.member, &rows, judged, seed, &log, [1; 32]) else { panic!("answered") };
    assert!(out.is_empty() && !why.is_empty(), "control: a stray placed — refused, said");
    // CONTROL (K8.7, live k87-rot): the key log ROTATED after the round that judged it — B removed, a new data key — and
    // no round has judged the new head: refused, said (before: sealed with the generation from before the removal).
    identity::upkeep_set_placed(&mut w.h, &w.member, None, true);
    let rotated = craftworks_account::rotate_data(&craftworks_idlog_contract::read(&w.did, &log).unwrap(), &[0x77; 16], &[0x6F; 32]).unwrap();
    let next = rotated.head().seq;
    assert!(next > judged, "a new head");
    let identity::Answer::ChannelCleaned { rows: out, why } = account_round::clean_channel(&w.h, &w.member, &rows, next, seed, &rotated.encode(), [1; 32]) else { panic!("answered") };
    assert!(out.is_empty() && why.contains("not this rotation's head"), "control: a head no round judged — refused, said: {why}");
}

/// members.js `account().rotate()` (a key change of this device's own leaf, made in the page's tree — what a probe drives
/// a long-lived tree with): the page ASKS (`Decide { why: DECIDE_ROTATE }`), the node makes it from a settled picture —
/// one key change, marked. CONTROL: a `Decide` to look makes none.
#[test]
fn g2c3d_a_key_change_the_page_asks_is_made_by_the_node() {
    let mut w = world(true);
    let _ = page_decides_account(&mut w, false);
    let _ = page_decides_account(&mut w, false);
    let ops = |w: &World| channel_rows(w).keys().filter(|k| k.starts_with("o/")).count();
    let (n0, m0) = (ops(&w), identity::account_writing_epoch(&w.h, &w.member));
    let _ = page_decides_account(&mut w, false);
    assert_eq!(ops(&w), n0, "control: a look makes no key change");
    let app = [9u8; 32];
    crate::door::page_here(&mut w.h);
    identity::serve(&mut w.h, Request::Decide { space: None, stir: [4; 32], why: identity::DECIDE_ROTATE }, app);
    let io = crate::node::page_asked(&mut w.h);
    land(&mut w, io);
    let _ = page_decides_account(&mut w, false);
    assert_eq!(ops(&w), n0 + 1, "one key change, by the node");
    let m1 = identity::account_writing_epoch(&w.h, &w.member);
    assert!(m1.is_some() && m1 != m0, "marked its new generation: {m0:?} → {m1:?}");
}

/// A fresh account's channel: this device's signed leaf, no operation (a registration's, before any tree).
fn fresh_channel(w: &mut World, root_by_b: bool) {
    let data_key = SigningKey::from_bytes(&w.data);
    let name = account_round::channel_name(&w.did);
    let mut o = data::Open::new(TAIL, &data_key.verifying_key().to_bytes(), &name);
    o.set_table_key(identity::table_key(&w.data, &name, 0));
    let (l, sg) = w.a.signed_leaf();
    let mut rows = vec![(format!("d/{}", hex(&w.a.id.0.to_bytes())).into_bytes(), serde_json::json!({ "leaf": hex(&l), "sig": hex(&sg) }).to_string().into_bytes())];
    if root_by_b {
        let (_, root) = Group::create(&w.did, w.b.clone()).unwrap();
        rows.push((format!("o/{}", craftworks_rules::members::keyop_key(&root)).into_bytes(), hex(&root).into_bytes()));
        let (lb, sb) = w.b.signed_leaf();
        rows.push((format!("d/{}", hex(&w.b.id.0.to_bytes())).into_bytes(), serde_json::json!({ "leaf": hex(&lb), "sig": hex(&sb) }).to_string().into_bytes()));
    }
    let (seq, hh) = o.prepare_rows(&rows).unwrap();
    let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
    o.commit(data_key.sign(&p.signed_message(false, seq, &hh)).to_bytes()).unwrap();
    w.net.st.insert(o.id_bytes(), o.state());
}

/// members.js `account()` reconcile's ROOT ("only the creator makes the tree" — a registration's first reconcile, on the
/// page): the device's NODE makes it (`decide::account_create`) — its channel read whole with no operation, this
/// device current, no generation of the account held — one root, placed, marked. CONTROL (`NO_ACCOUNT_CREATE`): no tree.
#[test]
fn g2c3d_a_registration_s_node_makes_the_account_s_tree() {
    let go = |off: bool| {
        let mut w = world(false);
        fresh_channel(&mut w, false);
        for _ in 0..2 {
            if off {
                with_switch(&crate::decide::NO_ACCOUNT_CREATE, || run(&mut w));
            } else {
                run(&mut w);
            }
        }
        let a = w.a.id.0.to_bytes();
        // (Its roots: the adds — the root's key change, made by the heads' rule as the page's `current()` made it, beside.)
        let ops = channel_rows(&w).iter().filter(|(k, _)| k.starts_with("o/")).filter(|(_, v)| groups_kind(v) == "add").count();
        (ops, tree_from_channel(&w, &[a]).members().contains(&a), identity::account_writing_epoch(&w.h, &w.member))
    };
    let (ops, placed, mark) = go(false);
    assert!(ops == 1 && placed && mark.is_some(), "one root, A placed, marked: {ops} {placed} {mark:?}");
    let (ops, placed, _) = go(true);
    assert!(ops == 0 && !placed, "control (`NO_ACCOUNT_CREATE`): no tree");
}

/// …and a registration's CHANNEL NOT THERE AT ALL (the page made it, writing the root into it — live k86-reg on 2372:
/// "not yet placed in the account's tree (the account's channel is not there)"): the node makes it, a PUT of the tail
/// with the root and this device's leaf. CONTROL (`NO_NEW_CHANNEL`): no channel.
#[test]
fn g2c3d_a_registration_s_node_makes_the_account_s_channel() {
    let go = |off: bool| {
        let mut w = world(false);
        let data_pub = SigningKey::from_bytes(&w.data).verifying_key().to_bytes();
        let ch = data::Open::new(TAIL, &data_pub, &account_round::channel_name(&w.did)).id_bytes();
        w.net.st.remove(&ch);
        for _ in 0..2 {
            if off {
                with_switch(&account_round::NO_NEW_CHANNEL, || run(&mut w));
            } else {
                run(&mut w);
            }
        }
        if !w.net.st.contains_key(&ch) {
            return (false, false);
        }
        let a = w.a.id.0.to_bytes();
        (true, tree_from_channel(&w, &[a]).members().contains(&a))
    };
    assert_eq!(go(false), (true, true), "the channel made by the node, A placed");
    assert_eq!(go(true), (false, false), "control (`NO_NEW_CHANNEL`): no channel");
}

/// members.js `account()` reconcile's ENTRY (K8.6: a words login with every placed device away — the page added its own
/// member and changed the key): the device's NODE does (`decide::account_enter`) — B made the tree, A is current and not
/// placed, B's node away: A adds itself, one key change, placed; never again on the next rounds. CONTROL
/// (`NO_ACCOUNT_ENTER`): A stays out.
#[test]
fn g2c3d_a_current_device_s_node_enters_the_account_s_tree_by_itself() {
    let go = |off: bool| {
        let mut w = world(true);
        fresh_channel(&mut w, true);
        for _ in 0..3 {
            if off {
                with_switch(&crate::decide::NO_ACCOUNT_ENTER, || run(&mut w));
            } else {
                run(&mut w);
            }
        }
        let (a, b) = (w.a.id.0.to_bytes(), w.b.id.0.to_bytes());
        let adds = channel_rows(&w).iter().filter(|(k, _)| k.starts_with("o/")).filter(|(_, v)| craftworks_groups::add_of(&identity::unhex(v).unwrap()) == Some((a, a))).count();
        (adds, tree_from_channel(&w, &[a, b]).members().contains(&a))
    };
    let (adds, placed) = go(false);
    assert!(adds == 1 && placed, "A entered by itself, once: {adds} add(s), placed {placed}");
    let (adds, placed) = go(true);
    assert!(adds == 0 && !placed, "control (`NO_ACCOUNT_ENTER`): A stays out");
}
fn groups_kind(v: &str) -> String {
    identity::unhex(v).and_then(|op| craftworks_groups::op_info(&op)).map(|x| x.1.to_string()).unwrap_or_default()
}

/// A FRESH ACCOUNT's `Decide` IS ANSWERED BY THE ROUND IT RAN (live k94-keys-late on cf22cd6, 12-08): a registration's
/// node reads its channel NOT THERE and its card naming no member — writes both in its first round (the channel's first
/// rows, a PUT; its member on the card) — then reads them back in step. Every later round is whole and settled, its
/// mark written; before, none recorded a case, so the page's every ask was answered the FIRST round's "rows written …
/// seq 0" (a case minutes old) and no line said the mark moved. Now the answer names THIS round's case — in step, the
/// generation marked — and the trace says the mark once, as it moves. With the page open (its `Decide`s) and closed (wake-ups).
/// CONTROL: the node's own writes read back as what they wrote (the card's member, the channel's root): nothing is
/// written again after the first round, and the mark is the channel's current generation.
#[test]
fn g2c3d8_a_fresh_accounts_decide_is_answered_by_the_round_it_ran() {
    for page in [true, false] {
        let mut w = world(false);
        let data_pub = SigningKey::from_bytes(&w.data).verifying_key().to_bytes();
        let ch = data::Open::new(TAIL, &data_pub, &account_round::channel_name(&w.did)).id_bytes();
        w.net.st.remove(&ch);
        let card = put_card_rows(&mut w.net, &w.data, &[("devices", "1".into())]);
        let mut answer = None;
        let mut states = Vec::new();
        for _ in 0..4 {
            if page {
                answer = Some(page_decides_account(&mut w, true));
            } else {
                run(&mut w);
                next_wakeup(&mut w);
                answer = Some(crate::node::decided_answer(&w.h, &w.member, None));
            }
            states.push((w.net.st.get(&ch).cloned(), w.net.st.get(&card).cloned()));
        }
        let Some(identity::Answer::Decided { writing, why, .. }) = answer else { panic!("{answer:?}") };
        let newest = tree_from_channel(&w, &[w.a.id.0.to_bytes()]).generations().into_iter().map(|(e, _)| e).max();
        assert!(writing.is_some() && writing == newest, "page {page}: marked on the channel's generation ({newest:?}): {writing:?}");
        assert!(why.starts_with("account-tree: in step, nothing to write") && why.contains(&format!("generation {} marked", writing.unwrap())), "page {page}: answered THIS round's case: {why}");
        let tr = identity::upkeep_trace_lines(&w.h);
        assert_eq!(tr.iter().filter(|l| l.contains("mark written [account]")).count(), 1, "page {page}: the mark said once, as it moved: {tr:#?}");
        assert_eq!(tr.iter().filter(|l| l.contains("account-tree [000000000000]: in step")).count(), 1, "page {page}: the case said once, not every round");
        assert!(states.windows(2).skip(1).all(|x| x[0] == x[1]), "control (page {page}): its own writes read back as written — nothing written again after the first rounds");
    }
}

// ---- G2c 4a: THE ACCOUNT's OWN FILES, ITS NODES' (`rekey_round` `plan_own`) — files.js `ownSalt` and file-keys.js
// `pass(null)` before.

/// This device's CATALOG of the account's own tables, as its page made it (listing nothing yet): the node lists `files`.
fn own_catalog(w: &mut World) {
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
fn own_directory(w: &mut World, data: &[u8; 32], listed: bool) {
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
fn own_round(w: &mut World, first: Vec<Io>) -> Vec<Io> {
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
fn own_files(w: &World) -> std::collections::BTreeMap<String, String> {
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
    let v = serde_json::json!({ "in": hex(sp), "key": "aa".repeat(32), "root": "bb".repeat(32), "b": "cc".repeat(32), "h": "dd".repeat(32), "app": "drive", "at": 1 }).to_string();
    own_row(w, &format!("u/{id}"), &v);
}
/// This device's feed of the account's own `files` made with ONE row (`row` → `v`), listed in its catalog.
fn own_row(w: &mut World, row: &str, v: &str) {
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
        // LEFT: the mandate names `left` no more.
        mandate_of(&mut w, &[still]);
        let first = crate::rekey_round::woke(&mut w.h);
        if off { with_switch(&crate::rekey_round::NO_KEEP_OWN, || own_round(&mut w, first)) } else { own_round(&mut w, first) };
        own_files(&w)
    };
    let rows = go(false);
    let k = rows.get("k/f1").map(|v| serde_json::from_str::<serde_json::Value>(v).unwrap()).expect("kept as their own");
    assert_eq!((k["n"].as_i64(), k["key"].as_str(), k["root"].as_str()), (Some(-2), Some("aa".repeat(32).as_str()), Some("bb".repeat(32).as_str())), "adopted, its key and root: {k}");
    assert!(!rows.contains_key("u/f1"), "the record taken");
    let rows = go(true);
    assert!(!rows.contains_key("k/f1") && rows.contains_key("u/f1"), "control (`NO_KEEP_OWN`): nothing kept");
}

// ---- G2c 4a unit d: THE ACCOUNT's OWN FILES RE-KEYED BY ITS NODES (file-keys.js `pass(null)` before).

/// A file's pieces stored on the network under `key` (a reader's `[2, burn, piece]`); its root.
fn own_store(net: &mut Net, key: &[u8; 32], content: &[u8]) -> [u8; 32] {
    use craftworks_files as files;
    let plan = files::Plan::of(content.len() as u64);
    let mut stored = Vec::new();
    for g in 0..plan.gens {
        let (a, b) = plan.range(g);
        let mut listed = Vec::new();
        for (j, p) in files::encode(key, &plan, g, &content[a as usize..b as usize], files::EXTRA) {
            listed.push((j, p.hash()));
            net.st.insert(id(PIECE, &p.address), [&[2u8][..], &[0u8; 32], &p.state].concat());
        }
        stored.push(listed);
    }
    let (pieces, root) = files::index_hashed(key, &plan, &stored);
    for p in pieces {
        net.st.insert(id(PIECE, &p.address), [&[2u8][..], &[0u8; 32], &p.state].concat());
    }
    root
}
fn own_piece(net: &Net, address: &[u8; 32]) -> Option<Vec<u8>> {
    let st = net.st.get(&id(PIECE, address))?;
    (st.first() == Some(&2) && st.len() > 33).then(|| st[33..].to_vec())
}
/// The file read back whole by a reader holding `key` and `root`.
fn own_read(net: &Net, key: &[u8; 32], root: &[u8; 32]) -> Option<Vec<u8>> {
    use craftworks_files as files;
    let r = files::Root::open(key, root, &own_piece(net, &files::hashed_address(key, root))?).ok()?;
    let plan = r.plan;
    let mut out = Vec::new();
    for (n, leaf) in r.children.iter().enumerate() {
        let gens = files::open_leaf(key, &plan, n as u64, leaf, &own_piece(net, &files::hashed_address(key, leaf))?).ok()?;
        for (i, listed) in gens.into_iter().enumerate() {
            let g = (n * files::GENS_PER_LEAF + i) as u64;
            let mut d = files::Decoder::new(key, &plan, g, listed.clone());
            for (j, _) in &listed {
                if let Some(st) = own_piece(net, &files::fragment_address(key, g, *j)) {
                    let _ = d.add(*j, &st);
                }
            }
            out.extend(d.plain().ok()?);
        }
    }
    Some(out)
}
/// Wake-ups until the files round rests (the duty budget lets a re-key's parts out a wake-up at a time).
fn own_rest(w: &mut World) {
    for i in 0..40u64 {
        let wk = identity::upkeep_wakeups(&w.h) + 1;
        w.h.set_secret(identity::UPKEEP_WAKEUPS, &wk.to_le_bytes());
        identity::upkeep_set_clock(&mut w.h, 1_800_000_000 + 60 * (i + 1));
        let first = crate::rekey_round::woke(&mut w.h);
        own_round(w, first);
    }
}

/// THE ACCOUNT's OWN FILES ARE RE-KEYED BY ITS NODES (G2c 4a unit d — file-keys.js `pass(null)` + `files.recode`, the
/// page's before): a file ADOPTED into their own files (`n` -2, keyed under a space's salt) is copied under their own
/// first salt (written for it, not asked); then a device REMOVED — the new salt from the removal's key change — and the
/// file copied AGAIN, under it: `n` 1, its key `content_key(h, salt 1)`, whole under that key — never left under salt 0,
/// which the removed device holds. CONTROL (`OWN_NO_ROTATE`): left under salt 0.
#[test]
fn g2c4a_an_own_file_is_re_keyed_by_the_node_under_the_salt_after_a_removal() {
    let go = |off: bool| {
        let mut w = world(true);
        run(&mut w);
        own_catalog(&mut w);
        let content: Vec<u8> = (0..300_000u32).map(|i| (i.wrapping_mul(2654435761) >> 11) as u8).collect();
        let h = *blake3::hash(&content).as_bytes();
        let key0 = craftworks_files::content_key(&h, Some(&[0x77; 32]));
        let root0 = own_store(&mut w.net, &key0, &content);
        // ADOPTED (a save to Drive from a space — `files.adopt(ref, null)`): its row in their own files, then the salt
        // asked as `adopt` does.
        let v = serde_json::json!({ "key": hex(&key0), "root": hex(&root0), "b": hex(&[0u8; 32]), "h": hex(&h), "pub": false, "app": "drive", "n": -2, "at": 1 }).to_string();
        own_row(&mut w, "k/f1", &v);
        let io = crate::upkeep::decide_now(&mut w.h, w.member, None, identity::DECIDE_SALT, 1_800_000_000_000);
        own_round(&mut w, io);
        own_rest(&mut w);
        let rows = own_files(&w);
        let k: serde_json::Value = serde_json::from_str(&rows["k/f1"]).unwrap();
        let s0 = identity::unhex32(&rows["salt/0"]).expect("the first salt");
        assert_eq!((k["n"].as_i64(), k["key"].as_str()), (Some(0), Some(hex(&craftworks_files::content_key(&h, Some(&s0))).as_str())), "copied under the first salt: {:?}", identity::upkeep_decided(&w.h, &w.member).into_iter().map(|d| d.why).collect::<Vec<_>>());
        own_remove_b(&mut w);
        if off { with_switch(&crate::rekey_round::OWN_NO_ROTATE, || own_rest(&mut w)) } else { own_rest(&mut w) };
        let rows = own_files(&w);
        let k: serde_json::Value = serde_json::from_str(&rows["k/f1"]).unwrap();
        let said = identity::upkeep_decided(&w.h, &w.member).into_iter().map(|d| d.why).collect::<Vec<_>>();
        (w, rows, k, h, content, s0, said)
    };
    let (w, rows, k, h, content, s0, said) = go(false);
    let s1 = identity::unhex32(rows.get("salt/1").map(String::as_str).unwrap_or("")).unwrap_or_else(|| panic!("a salt after the removal: {said:?}"));
    let key1 = craftworks_files::content_key(&h, Some(&s1));
    assert_eq!((k["n"].as_i64(), k["key"].as_str()), (Some(1), Some(hex(&key1).as_str())), "re-keyed under the salt after the removal: {said:?}");
    let root1 = identity::unhex32(k["root"].as_str().unwrap()).unwrap();
    assert_eq!(own_read(&w.net, &key1, &root1).as_deref(), Some(content.as_slice()), "whole under its new key");
    assert_ne!(k["key"].as_str(), Some(hex(&craftworks_files::content_key(&h, Some(&s0))).as_str()), "not under salt 0 (the removed device's)");
    let (_, _, k, h, _, s0, _) = go(true);
    assert_eq!((k["n"].as_i64(), k["key"].as_str()), (Some(0), Some(hex(&craftworks_files::content_key(&h, Some(&s0))).as_str())), "control (`OWN_NO_ROTATE`): left under salt 0");
}

/// B REMOVED (as `g2c4a_the_accounts_own_salt_rotates_when_a_device_is_removed`): the data key rotated, the devices
/// reissued for A alone, the account's round run on it.
fn own_remove_b(w: &mut World) {
    let a = w.a.id.0.to_bytes();
    let new = [0x6F; 32];
    let lid = id(IDLOG, &w.did);
    let log = craftworks_idlog_contract::read(&w.did, &w.net.st[&lid]).unwrap();
    let rotated = craftworks_account::rotate_data(&log, &[0x77; 16], &new).unwrap();
    w.net.st.insert(lid, rotated.encode());
    let owner = craftworks_account::owner_seed(&[0x77; 16]).unwrap();
    let again = craftworks_account::reissue(&w.did, &rotated, &[0x77; 16], &[identity::credential(&w.did, &w.member, &a, &owner)]).unwrap();
    let mut all = craftworks_devices_contract::decode(&w.net.st[&devices_id(w)]).unwrap();
    all.extend(again);
    w.net.st.insert(devices_id(w), craftworks_devices_contract::encode(&all));
    put_card(&mut w.net, &w.did, &new, &[("devices", "1".into())]);
    own_directory(w, &new, true);
    identity::serve(&mut w.h, Request::DataPending { data: new, seq: rotated.head().seq }, [9; 32]);
    run(w);
    run(w);
}

/// A SOLE DEVICE's RE-KEYED OWN FILE IS CARRIED BY ITS PAGE, AND ITS BURN WAITS FOR IT (interim — FOUNDATION §3 "A SOLE
/// HOLDER's WRITES ARE CARRIED BY ITS PAGE"; live k87-rot 12-14: fy, the account's one device after fx's removal,
/// re-keyed its own file and its pages read the new root NotFound — freenet 0.2.146 hosts no delegate PUT). THE MODEL:
/// what the node PUT is not served to its own page (`page`: the network as it was, plus what a page put). After the
/// removal the node's re-key LISTS its new pieces for the page (`Carried` answered `Carry`: the node's bytes), the old
/// pieces NOT burned while any is listed; the page PUTs them (as a client) and says so — the file whole on the page's
/// view, and the old pieces burned only then. CONTROL (`NO_PAGE_CARRY`, 15135a2's door): nothing listed — the new file
/// never on the page's view, and the old burned at once: the file unreadable by its own pages.
#[test]
fn g2c4a_a_sole_devices_re_keyed_pieces_are_carried_by_its_page_and_burns_wait() {
    let go = |off: bool| {
        crate::door::NO_FOLLOW_MADE.with(|f| f.set(false));
        let mut w = world(true);
        run(&mut w);
        own_catalog(&mut w);
        let content: Vec<u8> = (0..300_000u32).map(|i| (i.wrapping_mul(2654435761) >> 11) as u8).collect();
        let h = *blake3::hash(&content).as_bytes();
        let key0 = craftworks_files::content_key(&h, Some(&[0x77; 32]));
        let root0 = own_store(&mut w.net, &key0, &content);
        let v = serde_json::json!({ "key": hex(&key0), "root": hex(&root0), "b": hex(&[0u8; 32]), "h": hex(&h), "pub": false, "app": "drive", "n": -2, "at": 1 }).to_string();
        own_row(&mut w, "k/f1", &v);
        let io = crate::upkeep::decide_now(&mut w.h, w.member, None, identity::DECIDE_SALT, 1_800_000_000_000);
        own_round(&mut w, io);
        own_rest(&mut w);
        let k: serde_json::Value = serde_json::from_str(&own_files(&w)["k/f1"]).unwrap();
        let (old_key, old_root) = (identity::unhex32(k["key"].as_str().unwrap()).unwrap(), identity::unhex32(k["root"].as_str().unwrap()).unwrap());
        // (The first re-key's new pieces: carried by its page before the removal.)
        let listed = crate::door::page_carrying(&w.h);
        w.h.set_secret(identity::UPKEEP_CARRIED, &bincode::serialize(&listed).unwrap());
        let released = crate::door::page_carried(&mut w.h);
        own_round(&mut w, released);
        assert!(crate::door::page_carrying(&w.h).is_empty(), "nothing listed before the removal");
        // (No place to follow them from here on: the page's carry alone — `door::MADE_MAX`.)
        crate::door::NO_FOLLOW_MADE.with(|f| f.set(true));
        if off { with_switch(&crate::door::NO_PAGE_CARRY, || own_remove_b(&mut w)) } else { own_remove_b(&mut w) };
        assert_eq!(identity::upkeep_tree_members(&w.h, &w.member, None).len(), 1, "the account's tree places this device alone");
        // THE PAGE's VIEW: the network as it was — what the node PUTs from here on is not served to its page.
        let mut page = w.net.clone();
        if off { with_switch(&crate::door::NO_PAGE_CARRY, || own_rest(&mut w)) } else { own_rest(&mut w) };
        let said = identity::upkeep_decided(&w.h, &w.member).into_iter().map(|d| d.why).collect::<Vec<_>>();
        let k: serde_json::Value = serde_json::from_str(&own_files(&w)["k/f1"]).unwrap();
        let (key1, root1) = (identity::unhex32(k["key"].as_str().unwrap()).unwrap(), identity::unhex32(k["root"].as_str().unwrap()).unwrap());
        assert_ne!(key1, old_key, "re-keyed after the removal: {said:?}");
        assert_eq!(own_read(&w.net, &key1, &root1).as_deref(), Some(content.as_slice()), "whole on the node");
        let old_root_id = id(PIECE, &craftworks_files::hashed_address(&old_key, &old_root));
        let old_live = |net: &Net| net.st.get(&old_root_id).and_then(|s| s.first().copied()) == Some(2);
        let before_carry = (own_read(&page, &key1, &root1).is_some(), old_live(&w.net), crate::door::page_carry_held_for_tests(&w.h));
        // THE PAGE CARRIES: asks, PUTs each as it is, says them done — asked again until none.
        let mut carried = 0;
        let mut done: Vec<[u8; 32]> = Vec::new();
        for _ in 0..64 {
            let identity::Answer::Carry { puts } = identity::serve(&mut w.h, Request::Carried { done: std::mem::take(&mut done) }, [9; 32]) else { panic!("carry answered") };
            if puts.is_empty() {
                break;
            }
            for c in puts {
                page.st.insert(c.id, c.state.clone());
                done.push(c.id);
                // (The re-key's pieces counted: the removal's move of the account's tables — `move_shared` — is carried
                // too.)
                carried += usize::from(c.kind == identity::CARRY_PIECE);
            }
        }
        // (Its request answered: what waited let out — `node::page_asked`'s `door::page_carried`.)
        let released = crate::door::page_carried(&mut w.h);
        own_round(&mut w, released);
        (before_carry, carried, own_read(&page, &key1, &root1) == Some(content.clone()), old_live(&w.net), said)
    };
    let ((on_page, old_kept, held), carried, whole, old_after, said) = go(false);
    assert!(!on_page, "before the page carries, the new file is not on its page's view (the model)");
    assert!(carried > 0, "the re-key's new pieces listed for the page: {said:?}");
    assert!(old_kept && held >= 1, "the old pieces NOT burned while the new are listed ({held} held)");
    assert!(whole, "carried: the file whole on the page's view");
    assert!(!old_after, "the old pieces burned once the page said it carried them");
    let ((on_page, old_kept, _), carried, whole, _, _) = go(true);
    assert!(carried == 0 && !on_page && !whole, "control (`NO_PAGE_CARRY`): nothing listed, the new file never on the page's view ({carried} carried, on page {on_page}, whole {whole})");
    assert!(!old_kept, "control: the old pieces burned at once — the file unreadable by its own pages");
}

/// A RE-KEY's BURN WAITS ONLY ON ITS OWN NEW PIECES' CARRY (owner 12-21: the burn of the replaced pieces is what makes a
/// removal effective, within 15 min — it never waits behind unrelated carries or on a page opening). As above (a sole
/// device's re-key after a removal), with an UNRELATED write listed for carrying too (a step's versioned copy —
/// 1c0a35c lists every copy the node puts) that the page does NOT carry: once the page carried the re-key's own new
/// writes, the old pieces are burned, the unrelated copy still listed. CONTROL (`door::BURN_WAITS_ALL`, 1c0a35c's door:
/// a burn waits on everything listed): the burn held behind the copy.
#[test]
fn g2c4a_a_rekeys_burn_waits_only_on_its_own_new_pieces_carry() {
    let go = |all: bool| {
        let mut w = world(true);
        run(&mut w);
        own_catalog(&mut w);
        let content: Vec<u8> = (0..300_000u32).map(|i| (i.wrapping_mul(2654435761) >> 11) as u8).collect();
        let h = *blake3::hash(&content).as_bytes();
        let key0 = craftworks_files::content_key(&h, Some(&[0x77; 32]));
        let root0 = own_store(&mut w.net, &key0, &content);
        let v = serde_json::json!({ "key": hex(&key0), "root": hex(&root0), "b": hex(&[0u8; 32]), "h": hex(&h), "pub": false, "app": "drive", "n": -2, "at": 1 }).to_string();
        own_row(&mut w, "k/f1", &v);
        let io = crate::upkeep::decide_now(&mut w.h, w.member, None, identity::DECIDE_SALT, 1_800_000_000_000);
        own_round(&mut w, io);
        own_rest(&mut w);
        let k: serde_json::Value = serde_json::from_str(&own_files(&w)["k/f1"]).unwrap();
        let (old_key, old_root) = (identity::unhex32(k["key"].as_str().unwrap()).unwrap(), identity::unhex32(k["root"].as_str().unwrap()).unwrap());
        own_remove_b(&mut w);
        // (AN UNRELATED CARRY listed: a step's copy the node put — never carried by the page in this test.)
        let copy = Io::Put { code: crate::upkeep::Code::Sealed, params: vec![0xC0; 32], state: vec![1, 2, 3] };
        let copy_id = [0xC0; 32];
        crate::door::page_carry(&mut w.h, &[(copy_id, &copy)]);
        let flag = |w: &mut World, f: &dyn Fn(&mut World)| if all { with_switch(&crate::door::BURN_WAITS_ALL, || f(w)) } else { f(w) };
        flag(&mut w, &|w| own_rest(w));
        let k: serde_json::Value = serde_json::from_str(&own_files(&w)["k/f1"]).unwrap();
        assert_ne!(identity::unhex32(k["key"].as_str().unwrap()).unwrap(), old_key, "re-keyed after the removal");
        let old_root_id = id(PIECE, &craftworks_files::hashed_address(&old_key, &old_root));
        let old_live = |net: &Net| net.st.get(&old_root_id).and_then(|s| s.first().copied()) == Some(2);
        // THE PAGE CARRIES all but the unrelated copy.
        let mut done: Vec<[u8; 32]> = Vec::new();
        let mut pieces = 0;
        for _ in 0..64 {
            let identity::Answer::Carry { puts } = identity::serve(&mut w.h, Request::Carried { done: std::mem::take(&mut done) }, [9; 32]) else { panic!("carry answered") };
            let puts: Vec<_> = puts.into_iter().filter(|c| c.id != copy_id).collect();
            if puts.is_empty() {
                break;
            }
            for c in puts {
                pieces += usize::from(c.kind == identity::CARRY_PIECE);
                done.push(c.id);
            }
        }
        let _ = identity::serve(&mut w.h, Request::Carried { done }, [9; 32]);
        let released = crate::door::page_carried(&mut w.h);
        own_round(&mut w, released);
        (pieces, crate::door::page_carrying(&w.h).contains(&copy_id), old_live(&w.net))
    };
    let (pieces, copy_listed, old_after) = go(false);
    eprintln!("BURN vs UNRELATED CARRY: {pieces} new piece(s) carried, the copy still listed {copy_listed}, old pieces live after {old_after}");
    let control = go(true);
    eprintln!("NEGATIVE CONTROL (BURN_WAITS_ALL): {control:?}");
    assert!(control.1 && control.2, "control: the burn held behind the unrelated copy ({control:?})");
    assert!(pieces > 0 && copy_listed, "the re-key's pieces carried, the unrelated copy still listed");
    assert!(!old_after, "the old pieces burned once the re-key's own new pieces were carried");
}

/// A SOLE DEVICE's NEW FEED IS CARRIED BY ITS PAGE (interim carry, G2c 4a — 2a8e6d5 carried pieces, sealed and blocks
/// only: a TAIL or BAG PUT was skipped "the page lacks its code", so a sole holder's first own-files write — the feed
/// itself, a delegate PUT freenet 0.2.146 does not host — was never on its own page's view). The account's tree places
/// this device alone; the page asks its first own salt; the node makes this device's own `files` feed (a TAIL PUT) and
/// LISTS it (`CARRY_TAIL`, its parameters and state as put); the page PUTs it under its own `tail-wasm` (the code the
/// delegate builds in — one release) and says it done: the salt then read on the page's view. CONTROL (`NO_PAGE_CARRY`):
/// nothing listed — the feed never on the page's view.
#[test]
fn g2c4a_a_sole_devices_new_feed_is_carried_by_its_page() {
    let go = |off: bool| {
        let mut w = world(false);
        run(&mut w);
        run(&mut w);
        own_catalog(&mut w);
        assert_eq!(identity::upkeep_tree_members(&w.h, &w.member, None).len(), 1, "the account's tree places this device alone");
        // THE PAGE's VIEW: what the node UPDATES of a contract its page made is served (hosted by the page's PUT); what the
        // node PUTs new is not — the network after the round, less every contract that was not there before it.
        let had: std::collections::BTreeSet<[u8; 32]> = w.net.st.keys().copied().collect();
        let ask = |w: &mut World| crate::upkeep::decide_now(&mut w.h, w.member, None, identity::DECIDE_SALT, 1_800_000_000_000);
        if off {
            with_switch(&crate::door::NO_PAGE_CARRY, || {
                let io = ask(&mut w);
                own_round(&mut w, io)
            });
        } else {
            let io = ask(&mut w);
            own_round(&mut w, io);
        }
        let said = identity::upkeep_decided(&w.h, &w.member).into_iter().map(|d| d.why).collect::<Vec<_>>();
        let on_node = own_files(&w).get("salt/0").cloned();
        assert!(on_node.is_some(), "the node wrote its first own salt: {said:?}");
        let view = |w: &World, net: &Net| {
            let mut v = world(false);
            v.net = net.clone();
            v.h = w.h.clone();
            own_files(&v).get("salt/0").cloned()
        };
        let mut page = w.net.clone();
        page.st.retain(|k, _| had.contains(k));
        let before = view(&w, &page);
        let mut kinds = Vec::new();
        let mut done: Vec<[u8; 32]> = Vec::new();
        for _ in 0..64 {
            let identity::Answer::Carry { puts } = identity::serve(&mut w.h, Request::Carried { done: std::mem::take(&mut done) }, [9; 32]) else { panic!("carry answered") };
            if puts.is_empty() {
                break;
            }
            for c in puts {
                // (The page's PUT: the kind's code — its own package — over the node's parameters; the id the node named.)
                let code: &[u8] = match c.kind {
                    identity::CARRY_TAIL => TAIL,
                    identity::CARRY_BAG => BAG,
                    identity::CARRY_SEALED => SEALED,
                    identity::CARRY_PIECE => PIECE,
                    _ => BLOCK,
                };
                assert_eq!(id(code, &c.params), c.id, "the page's contract is the one the node put");
                page.st.insert(c.id, c.state.clone());
                kinds.push(c.kind);
                done.push(c.id);
            }
        }
        (before, kinds, view(&w, &page), on_node)
    };
    let (before, kinds, on_page, on_node) = go(false);
    assert!(before.is_none(), "before the page carries, the new feed is not on its page's view (the model)");
    assert!(kinds.contains(&identity::CARRY_TAIL), "the new feed listed for the page as a TAIL: {kinds:?}");
    assert!(on_page.is_some() && on_page == on_node, "carried: the first salt read on the page's view ({on_page:?} vs {on_node:?})");
    let (_, kinds, on_page, _) = go(true);
    assert!(kinds.is_empty() && on_page.is_none(), "control (`NO_PAGE_CARRY`): nothing listed, the feed never on the page's view ({kinds:?})");
}

/// A READ OF THE OWN FILES WITHOUT ITS ROWS DECIDES NOTHING AND IS READ AGAIN (live k87-rot 12-14 on 7019c74): the
/// removal's key change marked the own files while the account's directory listed none of its devices' catalogs — the
/// read whole by every feed it asked, and EMPTY: no salt where one was seen. The round reads again at each wake-up until
/// the catalogs are listed, then writes the removal's salt. CONTROL (`OWN_NO_REREAD`, 7019c74): the round over on the
/// empty read, never read again — no salt after the removal.
#[test]
fn g2c4a_an_own_files_read_without_its_rows_is_read_again() {
    let go = |off: bool| {
        let mut w = world(true);
        run(&mut w);
        own_catalog(&mut w);
        let io = crate::upkeep::decide_now(&mut w.h, w.member, None, identity::DECIDE_SALT, 1_800_000_000_000);
        own_round(&mut w, io);
        own_rest(&mut w);
        assert!(own_files(&w).contains_key("salt/0"), "the first salt");
        let old = w.data;
        let new = [0x6F; 32];
        // THE DIRECTORY LISTS NO DEVICE (under either data key).
        own_directory(&mut w, &old, false);
        own_directory(&mut w, &new, false);
        let a = w.a.id.0.to_bytes();
        let lid = id(IDLOG, &w.did);
        let log = craftworks_idlog_contract::read(&w.did, &w.net.st[&lid]).unwrap();
        let rotated = craftworks_account::rotate_data(&log, &[0x77; 16], &new).unwrap();
        w.net.st.insert(lid, rotated.encode());
        let owner = craftworks_account::owner_seed(&[0x77; 16]).unwrap();
        let again = craftworks_account::reissue(&w.did, &rotated, &[0x77; 16], &[identity::credential(&w.did, &w.member, &a, &owner)]).unwrap();
        let mut all = craftworks_devices_contract::decode(&w.net.st[&devices_id(&w)]).unwrap();
        all.extend(again);
        w.net.st.insert(devices_id(&w), craftworks_devices_contract::encode(&all));
        put_card(&mut w.net, &w.did, &new, &[("devices", "1".into())]);
        identity::serve(&mut w.h, Request::DataPending { data: new, seq: rotated.head().seq }, [9; 32]);
        run(&mut w);
        run(&mut w);
        if off { with_switch(&crate::rekey_round::OWN_NO_REREAD, || own_rest(&mut w)) } else { own_rest(&mut w) };
        let said = identity::upkeep_decided(&w.h, &w.member).into_iter().map(|d| d.why).collect::<Vec<_>>();
        assert!(!own_files(&w).contains_key("salt/1"), "no salt from an empty read: {said:?}");
        // THE DEVICES LISTED AGAIN.
        own_directory(&mut w, &old, true);
        own_directory(&mut w, &new, true);
        if off { with_switch(&crate::rekey_round::OWN_NO_REREAD, || own_rest(&mut w)) } else { own_rest(&mut w) };
        let said = identity::upkeep_decided(&w.h, &w.member).into_iter().map(|d| d.why).collect::<Vec<_>>();
        (own_files(&w).get("salt/1").cloned(), said)
    };
    let (s1, said) = go(false);
    assert!(s1.is_some(), "read again once its devices are listed: the removal's salt — {said:?}");
    let (s1, said) = go(true);
    assert!(s1.is_none(), "control (`OWN_NO_REREAD`): never read again, no salt after the removal — {said:?}");
}

/// A table at `owner`'s address under `label` (`key`: its table key; none: public), as a page reads it: its rows, or
/// None — not there.
fn table_at(net: &Net, owner: &[u8; 32], label: &str, key: Option<[u8; 32]>) -> Option<std::collections::BTreeMap<String, String>> {
    let mut o = data::Open::new(TAIL, owner, label);
    match key {
        Some(k) => o.set_table_key(k),
        None => o.public = true,
    }
    o.absorb(net.st.get(&o.id_bytes())?);
    let rows = loop {
        match o.opened() {
            Ok(data::Step::Ready(rows)) => break rows,
            Ok(data::Step::Need(cids)) => {
                for cid in cids {
                    let bid = crate::table::block_id(&o, &cid, &contract_keys::code_hash(SEALED), &contract_keys::code_hash(BLOCK)).expect("a block's place");
                    assert!(o.absorb_block(&cid, net.st.get(&bid)?), "a block absorbed");
                }
            }
            other => panic!("{label} opens: {}", other.err().unwrap_or_else(|| "not whole".into())),
        }
    };
    Some(rows.into_iter().map(|(k, v)| (String::from_utf8(k).unwrap(), String::from_utf8(v).unwrap())).collect())
}
/// A tail as a page writes it, signed with `seed`'s key, at `label` (`key`: its table key; none: public).
fn page_table(net: &mut Net, seed: &[u8; 32], label: &str, key: Option<[u8; 32]>, rows: &[(String, String)]) {
    let k = SigningKey::from_bytes(seed);
    let mut o = data::Open::new(TAIL, &k.verifying_key().to_bytes(), label);
    match key {
        Some(t) => o.set_table_key(t),
        None => o.public = true,
    }
    let rows: Vec<(Vec<u8>, Vec<u8>)> = rows.iter().map(|(a, b)| (a.clone().into_bytes(), b.clone().into_bytes())).collect();
    let (seq, hh) = o.prepare_rows(&rows).unwrap();
    let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
    o.commit(k.sign(&p.signed_message(false, seq, &hh)).to_bytes()).unwrap();
    net.seed_tail(&o);
}
/// One account round driven to its end, a move's PUT answers handed as `node::put` hands them (`deliver`: false — the
/// run's PUTs lost, as a run killed after its commit loses what it sent). Every PUT of the move sent.
fn run_moving(w: &mut World, deliver: bool) -> Vec<Io> {
    let mut puts = Vec::new();
    let mut todo = account_round::start(&mut w.h, w.member);
    while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
        if matches!(io, Io::Put { .. }) && account_round::moving_puts(&w.h, &w.member).contains(&io) {
            puts.push(io.clone());
            if !deliver {
                continue;
            }
        }
        let reply = w.net.answer(&io);
        if let super::upkeep::Reply::Put { id, ok } | super::upkeep::Reply::Updated { id, ok } = &reply {
            crate::picture::written(&mut w.h, id, *ok);
        }
        if let super::upkeep::Reply::Put { id, ok } = &reply {
            account_round::block_put(&mut w.h, id, *ok);
            account_round::move_put(&mut w.h, id, *ok);
        }
        todo.extend(account_round::replied(&mut w.h, &reply));
    }
    puts
}
/// The page carries what the node listed (asked until none) and says it done. How many.
fn page_carries(w: &mut World) -> usize {
    let mut n = 0;
    let mut done: Vec<[u8; 32]> = Vec::new();
    for _ in 0..64 {
        let identity::Answer::Carry { puts } = identity::serve(&mut w.h, Request::Carried { done: std::mem::take(&mut done) }, [9; 32]) else { panic!("carry answered") };
        if puts.is_empty() {
            break;
        }
        n += puts.len();
        done.extend(puts.iter().map(|c| c.id));
    }
    let _ = crate::door::page_carried(&mut w.h);
    n
}

/// G2c 4a UNIT 3 — THE REMOVER's NODE MOVES THE ACCOUNT's TABLES TO THE ROTATION's NEW DATA KEY (keys.js `rotateDataNow`
/// + storage.js `moveShared` before, the page's): the account's directory (sealed, its table key), its card (public; its
/// member kept as `beekem-was/<seq>`), its channel (cleaned: the new seed sealed for the devices that stay), a public
/// table the card lists (40 rows: written as a tree, its blocks first) and a write-credential table the directory names
/// — each read under the old key and written at the new address, signed with the PENDING key; the page carries every
/// write; the new key KEPT only once every write is taken and carried (never before: checked after the first round).
/// RESUMABLE: the first round's writes LOST (a run killed after its commit) — the next wake-up sends the SAME bytes again
/// (nothing signed anew) and the move ends. CONTROL (`NO_MOVE`): nothing at the new address, the key never kept.
#[test]
fn g2c4a_the_remover_s_node_moves_the_account_s_tables_to_the_rotation_s_new_key() {
    let go = |off: bool| {
        let mut w = world(true);
        run(&mut w);
        run(&mut w);
        let a = w.a.id.0.to_bytes();
        let old = SigningKey::from_bytes(&w.data).verifying_key().to_bytes();
        let names = w.data;
        let cred = "0123456789abcdef0123456789abcdef".to_string();
        let dir_rows = vec![(format!("node:{}", hex(&w.member)), "1".to_string()), (cred.clone(), "{\"at\":1}".to_string()), ("spaces".into(), "{\"at\":2,\"b\":1}".into())];
        page_table(&mut w.net, &w.data, identity::CATALOG, Some(identity::table_key(&names, identity::CATALOG, 0)), &dir_rows);
        let notes: Vec<(String, String)> = (0..40).map(|i| (format!("n{i:02}"), format!("note {i}"))).collect();
        page_table(&mut w.net, &w.data, "pub-notes", None, &notes);
        page_table(&mut w.net, &w.data, &cred, None, &[("w".into(), "a credential".into())]);
        put_card(&mut w.net, &w.did, &w.data, &[("devices", "1".into()), ("pub-notes", "{\"at\":1}".into()), ("handle", "ann".into())]);
        run(&mut w);
        // THE REMOVAL (membership.remove, identity.removeDevice): the key log rotated to a new data key, A credentialed
        // again on it, the new seed pending HERE (as `g2c3d_the_remover_s_node_takes_the_removed_device_out…`).
        let new = [0x6F; 32];
        let lid = id(IDLOG, &w.did);
        let log = craftworks_idlog_contract::read(&w.did, &w.net.st[&lid]).unwrap();
        let rotated = craftworks_account::rotate_data(&log, &[0x77; 16], &new).unwrap();
        let seq = rotated.head().seq;
        w.net.st.insert(lid, rotated.encode());
        let owner = craftworks_account::owner_seed(&[0x77; 16]).unwrap();
        let again = craftworks_account::reissue(&w.did, &rotated, &[0x77; 16], &[identity::credential(&w.did, &w.member, &a, &owner)]).expect("A credentialed again");
        let mut all = craftworks_devices_contract::decode(&w.net.st[&devices_id(&w)]).unwrap();
        all.extend(again);
        w.net.st.insert(devices_id(&w), craftworks_devices_contract::encode(&all));
        assert!(matches!(identity::serve(&mut w.h, Request::DataPending { data: new, seq }, [9; 32]), identity::Answer::DataPendingIs { pending: Some(_) }));
        let step = |w: &mut World, deliver: bool| if off { with_switch(&account_round::NO_MOVE, || run_moving(w, deliver)) } else { run_moving(w, deliver) };
        // The removal taken out on the old channel, its tree judged on the new head — THE MOVE's FIRST ROUND: its
        // writes LOST.
        let mut first = Vec::new();
        for _ in 0..4 {
            first = step(&mut w, false);
            if !first.is_empty() {
                break;
            }
        }
        let kept_early = identity::upkeep_account(&w.h, &w.member).map(|(_, d)| d) == Some(new);
        // THE NEXT WAKE-UPS: sent again, taken, carried — the new key kept.
        let mut resent = Vec::new();
        for _ in 0..6 {
            next_wakeup(&mut w);
            let sent = step(&mut w, true);
            if resent.is_empty() {
                resent = sent;
            }
            page_carries(&mut w);
        }
        let said = identity::upkeep_decided(&w.h, &w.member).into_iter().map(|d| d.why).collect::<Vec<_>>();
        let kept = identity::upkeep_account(&w.h, &w.member).map(|(_, d)| d) == Some(new);
        let newp = SigningKey::from_bytes(&new).verifying_key().to_bytes();
        let at_new = (
            table_at(&w.net, &newp, identity::CATALOG, Some(identity::table_key(&names, identity::CATALOG, 0))),
            table_at(&w.net, &newp, "card", None),
            table_at(&w.net, &newp, identity::CHANNEL, Some(identity::table_key(&names, identity::CHANNEL, 0))),
            table_at(&w.net, &newp, "pub-notes", None),
            table_at(&w.net, &newp, &cred, None),
        );
        let at_old = table_at(&w.net, &old, "pub-notes", None);
        (kept_early, kept, first, resent, at_new, at_old, dir_rows, notes, seq, said)
    };
    let (kept_early, kept, first, resent, (dir, card, ch, notes_new, cred_new), at_old, dir_rows, notes, seq, said) = go(false);
    assert!(!first.is_empty(), "the move signed and sent its writes: {said:?}");
    assert!(!kept_early, "the new key NOT kept while its writes are not taken: {said:?}");
    let states = |x: &[Io]| x.iter().map(|i| format!("{i:?}")).collect::<std::collections::BTreeSet<_>>();
    assert_eq!(states(&resent), states(&first), "resumed: the SAME writes sent again — nothing signed anew");
    assert!(kept, "every write taken and carried: the new key kept: {said:?}");
    assert_eq!(dir.expect("the directory at the new address"), dir_rows.into_iter().collect(), "the directory moved whole");
    let card = card.expect("the card at the new address");
    // (Its member kept as replaced; the account's member on the new key written by its round once the key is kept.)
    let was = card.get(&format!("beekem-was/{seq}"));
    assert!(was.is_some() && card.get("beekem") != was && card["handle"] == "ann", "the card moved, its member kept as replaced: {card:?}");
    let ch = ch.expect("the channel at the new address");
    assert!(ch.keys().any(|k| k.starts_with(&format!("k/{seq}/"))), "the new seed sealed in the moved channel: {:?}", ch.keys().collect::<Vec<_>>());
    assert_eq!(notes_new.expect("the listed public table at the new address (a tree)"), notes.into_iter().collect(), "40 rows moved whole");
    assert_eq!(cred_new.expect("the credential table at the new address")["w"], "a credential");
    assert!(at_old.is_some(), "the old address left as it was");
    let (kept_early, kept, first, _, (dir, card, ch, notes_new, cred_new), ..) = go(true);
    assert!(!kept_early && !kept && first.is_empty(), "control (`NO_MOVE`): nothing moved, the key never kept");
    assert!(dir.is_none() && card.is_none() && ch.is_none() && notes_new.is_none() && cred_new.is_none(), "control: nothing at the new address");
}

// ---- G2c 4a: A PERSON's CIRCLES, THEIR NODES' (`circles`, `rekey_round::circles_step`) — circles.js `sync`,
// `takeFollows`, `takeCreds`, `issue` before.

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
    into_inbox(&mut w, &[serde_json::json!({ "kind": "follow", "from": g.0, "at": 200 })]);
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

// ---- THE ACCOUNT's CHANNEL LOST (27 Dec 2026: gone from the network, no copy; its devices' trees whole) ----

fn channel_id(w: &World) -> [u8; 32] {
    let data_pub = SigningKey::from_bytes(&w.data).verifying_key().to_bytes();
    data::Open::new(TAIL, &data_pub, &account_round::channel_name(&w.did)).id_bytes()
}
fn channel_seq(w: &World) -> Option<u64> {
    let id = channel_id(w);
    w.net.st.get(&id).and_then(|st| data::tail_state_seq(&w.net.params[&id], st))
}
/// The devices A's KEPT tree places (none: this device not placed).
fn kept_members(w: &World) -> usize {
    let seed = identity::upkeep_device_seed(&w.h, &w.member).unwrap();
    let (mut g, saved) = account_round::saved_tree(&w.h, &w.member, &w.did, &seed);
    if saved && g.placed() { g.members().len() } else { 0 }
}
/// `n` wake-ups, the round run at each one that begins it: the wake-ups (from 1) at which the channel was written.
fn wakeups(w: &mut World, n: u64) -> Vec<u64> {
    let ch = channel_id(w);
    let mut wrote = Vec::new();
    for i in 1..=n {
        next_wakeup(w);
        if account_round::woke(&mut w.h).is_empty() {
            continue;
        }
        w.h.set_secret(&[account_round::ROUND, &w.member[..]].concat(), &[]);
        let sent = run(w);
        w.h.set_secret(&[account_round::ROUND, &w.member[..]].concat(), &[]);
        if sent.iter().any(|x| matches!(x, Io::Update { id, .. } if *id == ch) || matches!(x, Io::Put { code: crate::upkeep::Code::Tail, params, .. } if *params == w.net.params[&ch])) {
            wrote.push(i);
        }
    }
    wrote
}
/// What a login with the words needs of the channel: every generation A holds, its escrow opening to it.
fn words_open_every_generation(w: &World) -> bool {
    let rows = channel_rows(w);
    let held = identity::account_generations(&w.h, &w.member);
    !held.is_empty() && held.iter().all(|(n, k)| rows.get(&format!("g/{n}")).and_then(|v| identity::unhex(v)).and_then(|b| craftworks_account::escrow_open(&[0x77u8; 16], &b)) == Some(*k))
}
/// A's node with both devices placed, its channel in step.
fn placed_world() -> World {
    let mut w = world(true);
    for _ in 0..3 {
        run(&mut w);
    }
    assert_eq!(kept_members(&w), 2, "control: both devices placed");
    assert!(words_open_every_generation(&w), "control: every generation escrowed");
    w
}

/// AN EMPTIED CHANNEL NEVER TAKES THE KEPT TREE: read at a later step with no operation, it names neither the root's
/// maker nor B's leaf. The tree A keeps stays, and the channel gets its operations and escrows back in that round.
/// CONTROL (a4107765: `NO_VOUCH` and `NO_FEWER`): the kept tree replaced by one that places nobody. `NO_VOUCH` alone:
/// `fewer_by_loss` still keeps the tree, nothing decided.
#[test]
fn an_emptied_channel_never_takes_the_kept_tree() {
    let mut w = placed_world();
    let ops = |w: &World| channel_rows(w).into_iter().filter(|(k, _)| k.starts_with("o/")).collect::<Vec<_>>();
    let (before, mark) = (ops(&w), identity::account_writing_epoch(&w.h, &w.member));
    channel_with_no_operation(&mut w);
    run(&mut w);
    assert_eq!(kept_members(&w), 2, "the kept tree stays");
    assert_eq!(ops(&w), before, "every operation on the channel again, and none made");
    assert!(words_open_every_generation(&w), "every escrow too");
    run(&mut w);
    assert_eq!(identity::account_writing_epoch(&w.h, &w.member), mark, "the writing mark as it was");
    assert!(wakeups(&mut w, 5).is_empty(), "in step after: nothing more written");

    let mut c = placed_world();
    channel_with_no_operation(&mut c);
    with_switch(&account_round::NO_VOUCH, || {
        run(&mut c);
        run(&mut c);
        assert_eq!(kept_members(&c), 2, "the check from the channel alone: the bigger tree still kept");
        assert!(ops(&c).is_empty(), "…and nothing decided on it");
        with_switch(&account_round::NO_FEWER, || run(&mut c));
    });
    assert_eq!(kept_members(&c), 0, "control: the kept tree lost");
}

/// A LOST CHANNEL IS WRITTEN AGAIN by a device that keeps the account's tree: not before `LOST_FOR` wake-ups (a copy may
/// still put it back), then whole, past the last step known here. CONTROLS: put back meanwhile — nothing written;
/// `NO_WRITE_BACK` (a4107765) — never there again.
#[test]
fn a_lost_channel_is_written_again_from_the_kept_tree() {
    let mut w = placed_world();
    let ch = channel_id(&w);
    let (rows, seq, mark) = (channel_rows(&w), channel_seq(&w).unwrap(), identity::account_writing_epoch(&w.h, &w.member));
    let was = w.net.st.remove(&ch).unwrap();
    run(&mut w);
    assert!(wakeups(&mut w, account_round::LOST_FOR - 1).is_empty(), "not before the copies had their turn");
    let wrote = wakeups(&mut w, 10);
    assert_eq!(wrote.len(), 1, "written once: {wrote:?}");
    assert!(channel_seq(&w).unwrap() > seq, "past the last step known here");
    let now = channel_rows(&w);
    for k in rows.keys().filter(|k| !k.starts_with("d/")) {
        assert!(now.contains_key(k), "{k} on the channel again");
    }
    assert!(now.contains_key(&format!("d/{}", hex(&w.a.id.0.to_bytes()))), "this device's own leaf");
    assert!(words_open_every_generation(&w), "a login with the words opens every generation");
    assert_eq!((kept_members(&w), identity::account_writing_epoch(&w.h, &w.member)), (2, mark), "the tree and the mark as they were");
    assert!(wakeups(&mut w, 80).is_empty(), "there again: nothing more");

    let mut c = placed_world();
    c.net.st.remove(&ch);
    run(&mut c);
    assert!(wakeups(&mut c, 30).is_empty());
    c.net.st.insert(ch, was.clone());
    assert!(wakeups(&mut c, 90).is_empty(), "control: its copy put back meanwhile — nothing written");

    let mut c = placed_world();
    c.net.st.remove(&ch);
    with_switch(&account_round::NO_WRITE_BACK, || {
        run(&mut c);
        assert!(wakeups(&mut c, 90).is_empty());
    });
    assert!(!c.net.st.contains_key(&ch), "control (a4107765): never there again");
}

/// …and a channel whose TREE's BLOCKS are gone: its tail reads, the rest does not. What the tail holds is kept.
#[test]
fn a_channel_with_a_lost_block_is_written_again() {
    let mut w = placed_world();
    let seed = identity::upkeep_device_seed(&w.h, &w.member).unwrap();
    let (mut g, _) = account_round::saved_tree(&w.h, &w.member, &w.did, &seed);
    for i in 0..36u8 {
        g.rotate_seeded([i; 32]).expect("a key change");
    }
    account_round::keep_tree(&mut w.h, &w.member, &g);
    for _ in 0..10 {
        run(&mut w);
        next_wakeup(&mut w);
    }
    let ch = channel_id(&w);
    let st = w.net.st[&ch].clone();
    assert!(data::tail_state_root(&w.net.params[&ch], &st).is_some(), "control: flushed into a tree");
    // (A row of a kind this device can't make again — a new data seed sealed for another device — in the tail alone.)
    put_row(&mut w, "k/9/9".into(), "sealed".into());
    let rows = channel_rows(&w);
    // (Every contract but those the round reads by name: the tree's blocks and the copies.)
    let keep = [ch, id(IDLOG, &w.did), devices_id(&w), {
        let mut o = data::Open::new(TAIL, &SigningKey::from_bytes(&w.data).verifying_key().to_bytes(), "card");
        o.public = true;
        o.id_bytes()
    }];
    w.net.st.retain(|k, _| keep.contains(k));
    // (The node's own copies of those blocks let go too, as a node that dropped them.)
    let held: Vec<Vec<u8>> = w.h.0.keys().filter(|k| k.starts_with(b"door/")).cloned().collect();
    for k in held {
        w.h.set_secret(&k, &[]);
    }
    let seq = channel_seq(&w).unwrap();
    run(&mut w);
    assert!(wakeups(&mut w, account_round::LOST_FOR - 1).is_empty(), "not before its wait");
    let wrote = wakeups(&mut w, 40);
    assert!(!wrote.is_empty() && channel_seq(&w).unwrap() > seq, "written again");
    let now = channel_rows(&w);
    let missing: Vec<&String> = rows.keys().filter(|k| !k.starts_with("d/") && !now.contains_key(*k)).collect();
    assert!(missing.is_empty(), "every operation and escrow again, in as many steps as it takes ({wrote:?}): {missing:?}");
    assert!(words_open_every_generation(&w));
}

/// A NEW LOGIN BUILD keeps no tree of the build before (`HandoverKeys`: the generations alone): the channel lost before
/// the update is written again all the same — the tree made anew, every generation held escrowed to the words, B back in
/// it once its leaf is there. CONTROL: the generations not held either — nothing to write from.
#[test]
fn a_channel_lost_before_an_update_is_written_again_without_the_kept_tree() {
    let updated = |w: &mut World| {
        let ours: Vec<Vec<u8>> = w.h.0.keys().filter(|k| [&b"identity_account_tree/"[..], b"identity_picture/", b"door/", b"write/", b"versioned/", b"identity_guard/"].iter().any(|p| k.starts_with(p))).cloned().collect();
        for k in ours {
            w.h.0.remove(&k);
        }
    };
    let mut w = placed_world();
    let ch = channel_id(&w);
    let held = identity::account_generations(&w.h, &w.member);
    w.net.st.remove(&ch);
    updated(&mut w);
    run(&mut w);
    assert!(wakeups(&mut w, account_round::LOST_FOR - 1).is_empty(), "not before the copies had their turn");
    let wrote = wakeups(&mut w, 10);
    assert!(!wrote.is_empty() && channel_seq(&w).unwrap() > 1 << 20, "written, above any step it had: {wrote:?}");
    assert_eq!(kept_members(&w), 1, "a tree again, this device in it");
    let rows = channel_rows(&w);
    assert!(held.iter().all(|(n, _)| rows.contains_key(&format!("g/{n}"))), "every generation from before");
    assert!(words_open_every_generation(&w));
    // B's node writes its leaf at its next round: A's adds it.
    let (b, (l, s)) = (hex(&w.b.id.0.to_bytes()), w.b.signed_leaf());
    put_row(&mut w, format!("d/{b}"), serde_json::json!({ "leaf": hex(&l), "sig": hex(&s) }).to_string());
    run(&mut w);
    assert_eq!(kept_members(&w), 2, "both devices again");
    assert!(wakeups(&mut w, 80).is_empty(), "in step after");
}

/// A CHANNEL BEGUN AGAIN BY ANOTHER DEVICE (a words login where it was gone: its node made a tree with no earlier
/// generation): this device enters it and escrows every generation it holds, so the next words login opens them.
#[test]
fn a_device_entering_a_channel_begun_again_escrows_every_generation_it_holds() {
    let mut w = placed_world();
    let held = identity::account_generations(&w.h, &w.member);
    let ours: Vec<Vec<u8>> = w.h.0.keys().filter(|k| k.starts_with(b"identity_account_tree/") || k.starts_with(b"identity_picture/")).cloned().collect();
    for k in ours {
        w.h.0.remove(&k);
    }
    let (_, root) = Group::create(&w.did, w.b.clone()).unwrap();
    let ch = channel_id(&w);
    w.net.st.remove(&ch);
    let (l, s) = w.b.signed_leaf();
    let b = hex(&w.b.id.0.to_bytes());
    put_row(&mut w, format!("o/{}", craftworks_rules::members::keyop_key(&root)), hex(&root));
    put_row(&mut w, format!("d/{b}"), serde_json::json!({ "leaf": hex(&l), "sig": hex(&s) }).to_string());
    for _ in 0..4 {
        run(&mut w);
        next_wakeup(&mut w);
    }
    assert_eq!(kept_members(&w), 2, "entered B's tree");
    let rows = channel_rows(&w);
    assert!(held.iter().all(|(n, _)| rows.contains_key(&format!("g/{n}"))) && words_open_every_generation(&w), "every generation held, escrowed");
}
/// A NEW DEVICE (a words login: no generation held) NEVER MAKES THE CHANNEL ANEW while another of the account's devices
/// may still write it: it waits, twice as long as they do. Put back meanwhile: it enters. CONTROLS: the account's only
/// device (a registration) makes it at once; `NO_FIRST_WAIT` (a4107765) — made at once, with none of the account's keys.
#[test]
fn a_new_device_waits_for_a_lost_channel_before_it_makes_one() {
    let fresh = |both: bool| {
        let mut w = world(both);
        let ch = channel_id(&w);
        let was = w.net.st.remove(&ch).unwrap();
        (w, ch, was)
    };
    let (mut w, ch, was) = fresh(true);
    run(&mut w);
    assert!(wakeups(&mut w, 2 * account_round::LOST_FOR - 1).is_empty() && !w.net.st.contains_key(&ch), "waits for a device that holds the keys");
    assert!(!wakeups(&mut w, 10).is_empty() && channel_seq(&w).unwrap() > 1 << 20, "none came: made");
    let (mut w2, ..) = fresh(true);
    run(&mut w2);
    assert!(wakeups(&mut w2, 70).is_empty());
    w2.net.st.insert(ch, was);
    wakeups(&mut w2, 9);
    assert_eq!(kept_members(&w2), 2, "written meanwhile: its tree, both devices");
    let (mut c, ..) = fresh(false);
    run(&mut c);
    assert!(c.net.st.contains_key(&ch), "control: the only device makes it at once");
    let (mut c, ..) = fresh(true);
    with_switch(&account_round::NO_FIRST_WAIT, || run(&mut c));
    assert!(c.net.st.contains_key(&ch), "control (a4107765): made at once");
}
/// A WORDS LOGIN WHILE THE CHANNEL IS LOST gets the account's earlier generations once it is back, with no words given
/// again: the seed handed over with no escrow (`AccountEscrowsOpen`) opens them in this device's own round, and is let go
/// `ESCROWS_FOR` wake-ups later. CONTROL: no seed handed (a4107765's page) — the generation is never held.
#[test]
fn a_login_while_the_channel_is_lost_gets_the_earlier_generations_once_it_is_back() {
    let go = |handed: bool| {
        let mut w = world(true);
        let ch = channel_id(&w);
        let was = w.net.st.remove(&ch).unwrap();
        let enc = craftworks_account::enc_seed_at(&[0x77; 16], 0).unwrap();
        if handed {
            assert_eq!(identity::serve(&mut w.h, Request::AccountEscrowsOpen { enc, escrows: vec![] }, [9; 32]), identity::Answer::EscrowsHeld { n: 0 });
        }
        run(&mut w);
        wakeups(&mut w, 20);
        assert_eq!(identity::upkeep_escrows_waiting(&w.h, &w.member), handed, "kept while the channel is lost");
        w.net.st.insert(ch, was);
        // (A generation made and left behind before this device's leaf was placed: its own tree never reaches it.)
        let earlier = identity::FIRST_GENERATION + 5;
        let public = craftworks_idlog_contract::read(&w.did, &w.net.st[&id(IDLOG, &w.did)]).unwrap().head().enc;
        put_row(&mut w, format!("g/{earlier}"), hex(&craftworks_account::escrow_seal(&public, &[0x5A; 32], [4; 32])));
        wakeups(&mut w, 9);
        let held = identity::account_epoch_secret(&w.h, &w.member, earlier);
        wakeups(&mut w, identity::ESCROWS_FOR + 1);
        assert!(!identity::upkeep_escrows_waiting(&w.h, &w.member), "the seed let go");
        assert!(wakeups(&mut w, 20).is_empty(), "nothing more");
        held
    };
    assert_eq!(go(true), Some([0x5A; 32]), "opened from its escrow");
    assert_eq!(go(false), None, "control: no seed handed");
}
/// A LOSS THIS NODE's COPIES HIDE is found and mended (0.2.160, 28 Dec 2026): a round reads its channel whole from the
/// copies the door keeps, no node holding it any more. Its blocks are PUT again as kept; its tail is asked of the
/// network and, not there, put back as it was — the same step, rows only another device could write included. At most
/// every `CHECK_EVERY` wake-ups, begun with no change to begin it. CONTROLS: what the node holds is never PUT again; a
/// tail the network still has stands; `NO_MEND` (55e8a8a7) — nothing.
#[test]
fn a_channel_only_this_device_s_copies_still_hold_is_put_back_as_it_was() {
    let mut w = placed_world();
    let ch = channel_id(&w);
    let seed = identity::upkeep_device_seed(&w.h, &w.member).unwrap();
    let (mut g, _) = account_round::saved_tree(&w.h, &w.member, &w.did, &seed);
    (0..36u8).for_each(|i| drop(g.rotate_seeded([i; 32]).unwrap()));
    account_round::keep_tree(&mut w.h, &w.member, &g);
    let writes = |sent: &[Io]| sent.iter().any(|x| !matches!(x, Io::Get { .. }));
    for _ in 0..30 {
        next_wakeup(&mut w);
        if !writes(&run(&mut w)) {
            break;
        }
    }
    put_row(&mut w, "k/9/9".into(), "sealed".into());
    assert!(!writes(&run(&mut w)), "control: in step");
    let (rows, state) = (channel_rows(&w), w.net.st[&ch].clone());
    // The round driven, its copies answered (`w.net`) — the tail, once let go, by the network (`there`).
    let go = |w: &mut World, there: Option<Vec<u8>>| -> Vec<Io> {
        let (mut sent, mut asked) = (Vec::new(), 0);
        for _ in 0..3 {
            next_wakeup(w);
            let mut todo = account_round::woke(&mut w.h);
            while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
                let reply = match &io {
                    Io::Get { id, .. } if *id == ch => {
                        asked += 1;
                        super::upkeep::Reply::Got { id: ch, state: if asked == 1 { Some(state.clone()) } else { there.clone().or_else(|| sent.iter().any(|x| matches!(x, Io::Put { params, .. } if *params == w.net.params[&ch])).then(|| state.clone())) } }
                    }
                    _ => w.net.answer(&io),
                };
                sent.push(io);
                todo.extend(account_round::replied(&mut w.h, &reply));
            }
        }
        sent
    };
    let puts = |sent: &[Io]| {
        let tail = sent.iter().filter(|x| matches!(x, Io::Put { code: crate::upkeep::Code::Tail, state: s, .. } if *s == state)).count();
        let blocks: std::collections::BTreeSet<[u8; 32]> = sent.iter().filter_map(|x| if let Io::Put { code: crate::upkeep::Code::Sealed, params, .. } = x { Some(id(SEALED, params)) } else { None }).collect();
        (tail, blocks, sent.iter().filter(|x| matches!(x, Io::Update { .. })).count())
    };
    let hold = |st: Option<std::collections::HashMap<[u8; 32], Vec<u8>>>| crate::testhost::NODE.with(|n| *n.borrow_mut() = st);
    let all: std::collections::HashMap<[u8; 32], Vec<u8>> = w.net.st.iter().map(|(k, v)| (*k, v.clone())).collect();
    let later = |w: &mut World| while !(identity::upkeep_wakeups(&w.h) + 1).is_multiple_of(account_round::CHECK_EVERY) {
        next_wakeup(w);
    };

    // CONTROL: this node holds it all.
    hold(Some(all.clone()));
    later(&mut w);
    assert_eq!(puts(&go(&mut w, Some(state.clone()))), (0, Default::default(), 0), "control: held here, nothing sent");
    // One look at a time.
    hold(Some(Default::default()));
    assert!(go(&mut w, Some(state.clone())).is_empty(), "not looked at again before its time");
    // CONTROL: nothing held, the check off.
    later(&mut w);
    assert_eq!(with_switch(&account_round::NO_MEND, || puts(&go(&mut w, None))), (0, Default::default(), 0), "control (55e8a8a7): never found");
    // THE LOSS: every block, and the tail nowhere.
    later(&mut w); // (the control took this look)
    let (tail, blocks, updates) = puts(&go(&mut w, None));
    assert!(!blocks.is_empty() && blocks.iter().all(|b| all.contains_key(b)), "its tree's blocks as they were");
    assert_eq!((tail, updates), (1, 0), "the tail put back once, the same step, nothing else written");
    assert_eq!(channel_rows(&w), rows);
    // CONTROL: the network still has the tail.
    later(&mut w);
    assert_eq!(puts(&go(&mut w, Some(state.clone()))).0, 0, "control: there, it stands");
    hold(None);
}
/// One row written to the channel as another device's node would: the next step of what the network holds.
fn put_row(w: &mut World, k: String, v: String) {
    let key = SigningKey::from_bytes(&w.data);
    let name = account_round::channel_name(&w.did);
    let mut o = data::Open::new(TAIL, &key.verifying_key().to_bytes(), &name);
    o.set_table_key(identity::table_key(&w.data, &name, 0));
    if let Some(st) = w.net.st.get(&o.id_bytes()) {
        o.absorb(st);
    }
    let (seq, hh) = o.prepare_rows(&[(k.into_bytes(), v.into_bytes())]).unwrap();
    let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
    o.commit(key.sign(&p.signed_message(false, seq, &hh)).to_bytes()).unwrap();
    w.net.params.insert(o.id_bytes(), o.params.clone());
    w.net.st.insert(o.id_bytes(), o.state());
}

/// …and a channel put back at a step BELOW one read here (an old copy): ignored for good before, every picture short.
/// After its wait it is written past that step, its own rows kept.
#[test]
fn a_channel_put_back_below_a_step_read_here_is_written_past_it() {
    let mut w = world(true);
    let ch = channel_id(&w);
    let old = w.net.st[&ch].clone();
    for _ in 0..3 {
        run(&mut w);
    }
    let (rows, seq) = (channel_rows(&w), channel_seq(&w).unwrap());
    w.net.st.insert(ch, old);
    run(&mut w);
    assert!(wakeups(&mut w, account_round::LOST_FOR - 1).is_empty(), "a late read is waited out");
    assert_eq!(wakeups(&mut w, 20).len(), 1, "written once");
    assert!(channel_seq(&w).unwrap() > seq);
    let now = channel_rows(&w);
    assert!(rows.keys().all(|k| now.contains_key(k)), "every row again, B's leaf from the old copy too");
}

/// A device PUT OUT of the account never writes its channel again, though it keeps a tree that places it.
#[test]
fn a_device_put_out_never_writes_a_lost_channel_again() {
    let mut w = placed_world();
    let entropy = [0x77u8; 16];
    let owner = craftworks_account::owner_seed(&entropy).unwrap();
    let lid = id(IDLOG, &w.did);
    let log = craftworks_idlog_contract::read(&w.did, &w.net.st[&lid]).unwrap();
    let rotated = craftworks_account::rotate_data(&log, &entropy, &w.data).unwrap();
    w.net.st.insert(lid, rotated.encode());
    let before = vec![identity::credential(&w.did, &w.member, &w.a.id.0.to_bytes(), &owner), identity::credential(&w.did, &[0xB1; 32], &w.b.id.0.to_bytes(), &owner)];
    let mut creds = craftworks_account::reissue(&w.did, &rotated, &entropy, &before[1..]).unwrap();
    creds.extend(before);
    let dev = devices_id(&w);
    w.net.st.insert(dev, craftworks_devices_contract::encode(&creds));
    let ch = channel_id(&w);
    w.net.st.remove(&ch);
    run(&mut w);
    assert!(wakeups(&mut w, 90).is_empty());
    assert!(!w.net.st.contains_key(&ch));
}
