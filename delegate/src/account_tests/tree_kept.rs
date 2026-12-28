//! THE ACCOUNT's TREE KEPT: devices added, never by a stale or short read, never twice.

use super::*;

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
pub(crate) fn run(w: &mut World) -> Vec<Io> {
    let mut sent = Vec::new();
    let mut todo = account_round::start(&mut w.h, w.member);
    while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
        let reply = w.net.answer(&io);
        // (A write's answer, as the node hands it: `node::put` / `updated` → `picture::written`.)
        if let crate::upkeep::Reply::Put { id, ok } | crate::upkeep::Reply::Updated { id, ok } = &reply {
            crate::picture::written(&mut w.h, id, *ok);
        }
        if let crate::upkeep::Reply::Put { id, ok } = &reply {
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
pub(super) fn channel_with_no_operation(w: &mut World) {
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
