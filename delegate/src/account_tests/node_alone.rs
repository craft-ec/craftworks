//! What the page used to do for the account's tree and channel, done by the NODE alone.

use super::*;

/// Runs `f` with `flag` set, then clears it.
pub(crate) fn with_switch<T>(flag: &'static std::thread::LocalKey<std::cell::Cell<bool>>, f: impl FnOnce() -> T) -> T {
    flag.with(|x| x.set(true));
    let out = f();
    flag.with(|x| x.set(false));
    out
}
/// The next wake-up (a new event: what the node's two-round flush waits for).
pub(crate) fn next_wakeup(w: &mut World) {
    let wk = identity::upkeep_wakeups(&w.h) + 1;
    w.h.set_secret(identity::UPKEEP_WAKEUPS, &wk.to_le_bytes());
}
/// The account's tree as the channel's operations make it, merged as A (its check: `current`).
pub(crate) fn tree_from_channel(w: &World, current: &[[u8; 32]]) -> Group {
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
                if let (true, crate::upkeep::Reply::Put { id, .. }) = (block, &reply) {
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
            if let crate::upkeep::Reply::Put { id, ok } | crate::upkeep::Reply::Updated { id, ok } = &reply {
                crate::picture::written(&mut w.h, id, *ok);
            }
            if let crate::upkeep::Reply::Put { id, ok } = &reply {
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
                        if let crate::upkeep::Reply::Put { id, ok } = w.net.answer(&io) {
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
