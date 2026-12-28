//! THE ACCOUNT's TREE: a device removed, and the remover's new data seed.

use super::*;

// ---- THE ACCOUNT's TREE: a device removed (the node's account round, `account_round`) ----

/// THE ACCOUNT SCENARIO: the account's tree on its node (A's device, B's added — `account_tests::world`), B REMOVED at a
/// step (its key log moved on, A credentialed again on the new key, B not: B is off the devices list), every read under
/// the same scheduler. I-a: the node takes B out once, one key change on it; I-b: at rest the tree places A alone, one
/// head, and the node writes with its current generation; I-c, I-d as the spaces'.
pub(crate) fn run_account(seeds: u64) -> (u64, usize, usize, Vec<String>) {
    crate::duty::NO_CAP.with(|f| f.set(true)); // (The wake-up's cap apart, `duty::CAP`: a node here wakes each 20 s, freenet's minute is the cap's; the cost gates hold the cap.)
    let mut base = crate::account_tests::world(true);
    fresh_card(&mut base);
    let node = Node { h: std::mem::take(&mut base.h), member: base.member, key: SigningKey::from_bytes(&[0x31; 32]), outbox: Vec::new(), told: BTreeMap::new(), subs: BTreeSet::new(), lost: BTreeMap::new() };
    let mut net = std::mem::take(&mut base.net);
    for (id, st) in net.st.clone() {
        net.history.insert(id, vec![st]);
    }
    net.keep_history = true;
    let mut w = World { net, nodes: vec![node], acts: Vec::new(), page_ops: BTreeSet::new(), page_marks_moved: Vec::new(), page_writes: (0, 0), pages_open: vec![false], old_build: vec![false; 4], stub_wrote: Vec::new(), clock: NOW_S, writers_in: BTreeSet::new(), down: BTreeSet::new(), nf: NetFaults::default(), unfollowed: Vec::new(), slow_files: None, unsalted: false, salt_asked: false, salt_asker: None };
    // (B added before the run: settled.)
    OVER_OPS.with(|o| *o.borrow_mut() = (0, 0));
    let mut c0 = Count::default();
    account_settle(&mut w, &base, &mut c0);
    let (a, b) = (base.a.id.0.to_bytes(), base.b.id.0.to_bytes());
    assert!(account_tree(&w, &base, &[a, b]).1.contains(&b), "before the run: B placed");
    let (mut steps, mut checks, mut violations) = (0, 0, Vec::new());
    for seed in seed_range(seeds) {
        let mut w = w.clone();
        let mut rng = Rng::new(seed + 1);
        let mut count = Count::default();
        OVER_OPS.with(|o| *o.borrow_mut() = (0, 0));
        let mut removed = false;
        // (THE NETWORK's FAULTS of G2c 3c/3d.6 here too — G2c 3c/3d.7: pushes dropped 1 in 10 — the key log's, the devices
        // set's, the card's — so a copy the node holds can stand behind what the page wrote: what a picture judged whole
        // on it would decide on. Off at rest, freenet's heal on.)
        w.nf = NetFaults { on: true, seed, ..NetFaults::default() };
        for step in 0..STEPS {
            count.steps = step;
            if step == 5 {
                remove_b(&mut w, &base);
                removed = true;
            }
            account_act(&mut w, &mut rng);
            account_check(&w, &base, &mut count, removed);
        }
        w.nf.on = false;
        w.nf.heartbeat = true;
        account_settle(&mut w, &base, &mut count);
        if std::env::var("SIM_TRACE").ok().as_deref() == Some(&format!("device-out:{seed}")) {
            for l in identity::upkeep_trace_lines(&w.nodes[0].h) {
                eprintln!("  {l}");
            }
            let data_pub = SigningKey::from_bytes(&base.data).verifying_key().to_bytes();
            let ch = data::Open::new(TAIL, &data_pub, &crate::account_round::channel_name(&base.did)).id_bytes();
            let seq_of = |s: Option<&Vec<u8>>| s.and_then(|s| craftec_tail_contract::read(&w.net.params[&ch], s)).and_then(|(_, t)| t).map(|t| t.signed.seq);
            eprintln!("channel: net seq {:?}, door {:?}, told {:?}", seq_of(w.net.st.get(&ch)), seq_of(crate::door::held(&w.nodes[0].h, &ch).as_ref()), seq_of(w.nodes[0].told.get(&ch)));
        }
        count.checks += 2;
        let (gen, placed, heads) = account_tree(&w, &base, &[a]);
        let mark = identity::account_writing_epoch(&w.nodes[0].h, &w.nodes[0].member);
        let removes = ops_of_channel(&w, &base).iter().filter(|o| groups::op_info(o).is_some_and(|x| x.1 == "remove")).count();
        if removes != 1 {
            count.violations.push(format!("quiescence: I-a — {removes} removal(s) of B"));
        }
        if !heads {
            count.violations.push(format!("quiescence: I-l — the account's tree in more than one head (current {gen:?})"));
        }
        if placed != vec![a] || gen.is_none() || mark != gen {
            count.violations.push(format!("quiescence: I-b — placed {} member(s), one head {heads}, current {gen:?}, marked {mark:?}", placed.len()));
        }
        steps += STEPS;
        checks += count.checks;
        violations.extend(count.violations.into_iter().map(|v| format!("seed {seed}: {v}")));
        // (A negative control stops at its first catch: one seed is the finding.)
        if control_on() && !violations.is_empty() {
            return (seed + 1, steps, checks, violations);
        }
    }
    (seeds, steps, checks, violations)
}
/// B REMOVED as `removeDevice` does it: the key log moved on (the data seed kept), A credentialed again on its new key.
fn remove_b(w: &mut World, base: &crate::account_tests::World) {
    let entropy = [0x77u8; 16];
    let owner = craftworks_account::owner_seed(&entropy).unwrap();
    let lid = crate::testnet::id(IDLOG, &base.did);
    let log = craftworks_idlog_contract::read(&base.did, &w.net.st[&lid]).unwrap();
    let rotated = craftworks_account::rotate_data(&log, &entropy, &base.data).unwrap();
    w.net.set(lid, rotated.encode());
    let before = vec![identity::credential(&base.did, &base.member, &base.a.id.0.to_bytes(), &owner), identity::credential(&base.did, &[0xB1; 32], &base.b.id.0.to_bytes(), &owner)];
    let mut creds = craftworks_account::reissue(&base.did, &rotated, &entropy, &before[..1]).expect("A credentialed again");
    let card = creds.clone();
    creds.extend(before);
    page_devices(w, base, craftworks_devices_contract::encode(&creds));
    page_card_nodes(w, base, &card);
}
/// THE PAGE WRITES THE ACCOUNT's DEVICES (`identity.putDevices`): the set, and its versioned copies (`node.setCopies`,
/// the one rule — G2c 3c/3d.7).
pub(crate) fn page_devices(w: &mut World, base: &crate::account_tests::World, state: Vec<u8>) {
    let id = crate::account_tests::devices_id(base);
    let params = craftworks_devices_contract::params(&base.did, &contract_keys::code_hash(IDLOG));
    w.net.put_set_copies(&id, craftworks_account::versioned::Kind::Devices, &params, &state);
    w.net.set(id, state);
}
/// …and then its CARD's `nodes` (`directory.putNodes`: the credentials its tree's devices hold now, after the devices
/// contract) — the record a reader whose devices copy lags reads the lack from (G2c 3c/3d.7).
fn page_card_nodes(w: &mut World, base: &crate::account_tests::World, creds: &[Vec<u8>]) {
    use ed25519_dalek::Signer;
    let mut c: Vec<String> = creds.iter().map(hex).collect();
    c.sort();
    // (A STEP on the card as it stands — its other rows kept: `devices`, its member.)
    let key = SigningKey::from_bytes(&base.data);
    let mut o = data::Open::new(TAIL, &key.verifying_key().to_bytes(), "card");
    o.public = true;
    if let Some(st) = w.net.st.get(&o.id_bytes()).cloned() {
        o.absorb(&st);
    }
    let Some((seq, hh)) = o.prepare_rows(&[(b"nodes".to_vec(), serde_json::to_string(&c).expect("a list").into_bytes())]) else { return };
    let p = craftec_register_contract::wire::Params::parse(&o.params).expect("params");
    if o.commit(key.sign(&p.signed_message(false, seq, &hh)).to_bytes()).is_none() {
        return;
    }
    w.net.params.insert(o.id_bytes(), o.params.clone());
    w.net.set(o.id_bytes(), o.state());
    w.net.put_tail_copy(&o);
}

// ---- THE REMOVER's ROTATION: a NEW data seed, sealed for the devices that stay (`device-out-seed`) ----

/// The new data seed of `device-out-seed`'s rotation.
const NEW_SEED: [u8; 32] = [0x6F; 32];
/// I-m A REMOVED DEVICE GETS NOTHING MADE AFTER ITS REMOVAL (FOUNDATION K8.7 "A REMOVAL TAKES BACK EVERYTHING"; live
/// k87-rot on 4aabd8d, 12-01: the removed fx read a space row written after — its node had OPENED the rotation's new
/// data seed, sealed with a generation of the account's tree fx still reached, and so derived the account's new space
/// member): every generation the removed device's tree reaches — merged from every operation the old channel and the
/// cleaned rows hold, as its node would — is one made before its removal; the new seed is never sealed with one of them,
/// and at rest the tree is written with none of them.
fn removed_reaches(w: &World, base: &crate::account_tests::World, extra: &[Vec<u8>]) -> Vec<u64> {
    let (a, b) = (base.a.id.0.to_bytes(), base.b.id.0.to_bytes());
    let check = groups::AccountCheck { current: vec![a], ever: vec![a, b], writers: vec![a], leaves: [(a, base.a.leaf_key().to_bytes()), (b, base.b.leaf_key().to_bytes())].into_iter().collect() };
    let mut g = groups::Group::empty(&base.did, base.b.clone());
    let ops: Vec<Vec<u8>> = ops_of_channel(w, base).into_iter().chain(extra.iter().cloned()).collect();
    g.merge_all(&ops, &check);
    g.generations().into_iter().map(|(n, _)| n).collect()
}
/// B REMOVED BY THIS DEVICE (membership.remove → identity.removeDevice on A's page): the key log rotated to a NEW data
/// key, A credentialed again on it (the devices contract a grow-only set), the new seed pending in A's identity
/// (`DataPending`) — A's node stays on the old channel and takes B out there (`account_round`'s "the remover's own
/// rotation").
fn rotate_out_b(w: &mut World, base: &crate::account_tests::World) -> u32 {
    let entropy = [0x77u8; 16];
    let owner = craftworks_account::owner_seed(&entropy).unwrap();
    let lid = crate::testnet::id(IDLOG, &base.did);
    let log = craftworks_idlog_contract::read(&base.did, &w.net.st[&lid]).unwrap();
    let rotated = craftworks_account::rotate_data(&log, &entropy, &NEW_SEED).unwrap();
    w.net.set(lid, rotated.encode());
    let again = craftworks_account::reissue(&base.did, &rotated, &entropy, &[identity::credential(&base.did, &base.member, &base.a.id.0.to_bytes(), &owner)]).expect("A credentialed again");
    let did = crate::account_tests::devices_id(base);
    let mut all = craftworks_devices_contract::decode(&w.net.st[&did]).unwrap_or_default();
    all.extend(again.clone());
    page_devices(w, base, craftworks_devices_contract::encode(&all));
    page_card_nodes(w, base, &again);
    let seq = rotated.head().seq;
    let n = &mut w.nodes[0];
    assert!(matches!(identity::serve(&mut n.h, Request::DataPending { data: NEW_SEED, seq }, [9; 32]), identity::Answer::DataPendingIs { pending: Some(_) }), "the rotation pending here");
    seq
}
/// A's PAGE MOVES THE CHANNEL (keys.js `rotateDataNow`: it asks its node's gate — `AccountChannelClean` — until it seals,
/// with the old channel's rows as it reads them and the key log as it stands): whether the node sealed; I-m on the answer.
fn page_cleans(w: &World, base: &crate::account_tests::World, seq: u32, stir: [u8; 32], count: &mut Count) -> bool {
    let Some(mut o) = channel_open(w, base) else { return false };
    let Ok(data::Step::Ready(rows)) = o.opened() else { return false };
    let rows: Vec<(String, String)> = rows.into_iter().filter_map(|(k, v)| Some((String::from_utf8(k).ok()?, String::from_utf8(v).ok()?))).collect();
    let lid = crate::testnet::id(IDLOG, &base.did);
    let identity::Answer::ChannelCleaned { rows: out, .. } = crate::account_round::clean_channel(&w.nodes[0].h, &w.nodes[0].member, &rows, seq, NEW_SEED, &w.net.st[&lid], stir) else { return false };
    if out.is_empty() {
        return false;
    }
    count.checks += 1;
    let extra: Vec<Vec<u8>> = out.iter().filter(|(k, _)| k.starts_with("o/")).filter_map(|(_, v)| identity::unhex(v)).collect();
    let reach = removed_reaches(w, base, &extra);
    for (k, _) in out.iter().filter(|(k, _)| k.starts_with("k/")) {
        if let Some(n) = k.rsplit('/').next().and_then(|n| n.parse::<u64>().ok()).filter(|n| reach.contains(n)) {
            count.once("I-m", format!("step {}: I-m — the new data seed sealed with generation {n}, which the removed B reaches ({k})", count.steps));
        }
    }
    true
}
/// THE REMOVER's SCENARIO (`device-out-seed`): `device-out`'s account (A's node, B placed), B REMOVED BY A at step 5 —
/// a new data seed pending here — and A's page asking its node's gate at random steps after, as keys.js does, until it
/// seals; every read under the same scheduler. I-m at each seal and at rest; at rest, as `device-out`: one removal of
/// B (I-a), one head (I-l), A alone placed and marked (I-b) — and the page's gate sealed (the rotation finishes).
pub(crate) fn run_account_seed(seeds: u64) -> (u64, usize, usize, Vec<String>) {
    let mut base = crate::account_tests::world(true);
    fresh_card(&mut base);
    let node = Node { h: std::mem::take(&mut base.h), member: base.member, key: SigningKey::from_bytes(&[0x31; 32]), outbox: Vec::new(), told: BTreeMap::new(), subs: BTreeSet::new(), lost: BTreeMap::new() };
    let mut net = std::mem::take(&mut base.net);
    for (id, st) in net.st.clone() {
        net.history.insert(id, vec![st]);
    }
    net.keep_history = true;
    let mut w = World { net, nodes: vec![node], acts: Vec::new(), page_ops: BTreeSet::new(), page_marks_moved: Vec::new(), page_writes: (0, 0), pages_open: vec![false], old_build: vec![false; 4], stub_wrote: Vec::new(), clock: NOW_S, writers_in: BTreeSet::new(), down: BTreeSet::new(), nf: NetFaults::default(), unfollowed: Vec::new(), slow_files: None, unsalted: false, salt_asked: false, salt_asker: None };
    OVER_OPS.with(|o| *o.borrow_mut() = (0, 0));
    let mut c0 = Count::default();
    account_settle(&mut w, &base, &mut c0);
    let (a, b) = (base.a.id.0.to_bytes(), base.b.id.0.to_bytes());
    assert!(account_tree(&w, &base, &[a, b]).1.contains(&b), "before the run: B placed");
    let (mut steps, mut checks, mut violations) = (0, 0, Vec::new());
    for seed in seed_range(seeds) {
        let mut w = w.clone();
        let mut rng = Rng::new(seed + 1);
        let mut count = Count::default();
        OVER_OPS.with(|o| *o.borrow_mut() = (0, 0));
        let (mut removed, mut seq, mut sealed) = (false, 0, false);
        // (The faults, as `run_account`.)
        w.nf = NetFaults { on: true, seed, ..NetFaults::default() };
        for step in 0..STEPS {
            count.steps = step;
            if step == 5 {
                seq = rotate_out_b(&mut w, &base);
                removed = true;
            }
            if removed && !sealed && rng.below(4) == 0 {
                let stir = [rng.below(250) as u8; 32];
                sealed = page_cleans(&w, &base, seq, stir, &mut count);
            }
            account_act(&mut w, &mut rng);
            account_check(&w, &base, &mut count, removed);
        }
        w.nf.on = false;
        w.nf.heartbeat = true;
        account_settle(&mut w, &base, &mut count);
        if !sealed {
            sealed = page_cleans(&w, &base, seq, [3; 32], &mut count);
        }
        count.checks += 3;
        if !sealed {
            count.violations.push("quiescence: I-m — the rotation never sealed: the page's gate refused at rest".into());
        }
        let (gen, placed, heads) = account_tree(&w, &base, &[a]);
        let mark = identity::account_writing_epoch(&w.nodes[0].h, &w.nodes[0].member);
        if gen.is_some_and(|g| removed_reaches(&w, &base, &[]).contains(&g)) {
            count.violations.push(format!("quiescence: I-m — the removed B reaches the generation the tree is written with ({gen:?})"));
        }
        let removes = ops_of_channel(&w, &base).iter().filter(|o| groups::op_info(o).is_some_and(|x| x.1 == "remove")).count();
        if removes != 1 {
            count.violations.push(format!("quiescence: I-a — {removes} removal(s) of B"));
        }
        if !heads {
            count.violations.push(format!("quiescence: I-l — the account's tree in more than one head (current {gen:?})"));
        }
        if placed != vec![a] || gen.is_none() || mark != gen {
            count.violations.push(format!("quiescence: I-b — placed {} member(s), one head {heads}, current {gen:?}, marked {mark:?}", placed.len()));
        }
        steps += STEPS;
        checks += count.checks;
        violations.extend(count.violations.into_iter().map(|v| format!("seed {seed}: {v}")));
        if control_on() && !violations.is_empty() {
            return (seed + 1, steps, checks, violations);
        }
    }
    (seeds, steps, checks, violations)
}
pub(crate) fn ops_of_channel(w: &World, base: &crate::account_tests::World) -> Vec<Vec<u8>> {
    let Some(mut o) = channel_open(w, base) else { return Vec::new() };
    let Ok(data::Step::Ready(rows)) = o.opened() else { return Vec::new() };
    rows.into_iter().filter(|(k, _)| k.starts_with(b"o/")).filter_map(|(_, v)| identity::unhex(std::str::from_utf8(&v).ok()?)).collect()
}
/// The account's channel as the network holds it, opened — its tree's blocks (once a page flushed it) fed in. `None`: a
/// block not there.
pub(crate) fn channel_open(w: &World, base: &crate::account_tests::World) -> Option<data::Open> {
    let data_pub = SigningKey::from_bytes(&base.data).verifying_key().to_bytes();
    let name = crate::account_round::channel_name(&base.did);
    let mut o = data::Open::new(TAIL, &data_pub, &name);
    o.set_table_key(identity::table_key(&base.data, &name, 0));
    o.absorb(&w.net.st[&o.id_bytes()]);
    while let Ok(data::Step::Need(cids)) = o.opened() {
        let mut fed = false;
        for cid in cids {
            let id = table::block_id(&o, &cid, &contract_keys::code_hash(SEALED), &contract_keys::code_hash(BLOCK))?;
            fed |= w.net.st.get(&id).is_some_and(|st| o.absorb_block(&cid, st));
        }
        if !fed {
            return None;
        }
    }
    o.on_network = true;
    Some(o)
}
/// The account's tree from its channel, judged by `current`: (its current generation, whom it places, one head).
pub(crate) fn account_tree(w: &World, base: &crate::account_tests::World, current: &[[u8; 32]]) -> (Option<u64>, Vec<[u8; 32]>, bool) {
    let (a, b) = (base.a.id.0.to_bytes(), base.b.id.0.to_bytes());
    let check = groups::AccountCheck { current: current.to_vec(), ever: vec![a, b], writers: vec![a], leaves: [(a, base.a.leaf_key().to_bytes()), (b, base.b.leaf_key().to_bytes())].into_iter().collect() };
    let mut g = groups::Group::empty(&base.did, base.a.clone());
    g.merge_all(&ops_of_channel(w, base), &check);
    let heads = g.current_now().is_some();
    (g.writable(&check).map(|(n, _)| n), g.members(), heads)
}
pub(crate) fn account_act(w: &mut World, rng: &mut Rng) {
    let r = rng.below(100);
    if r < 12 || w.nodes[0].outbox.is_empty() && r < 70 {
        wake(w, 0);
    } else if r < 25 || w.nodes[0].outbox.is_empty() {
        notify(w, 0);
    } else {
        let k = rng.below(w.nodes[0].outbox.len());
        let f = rng.below(100);
        if (65..80).contains(&f) {
            let io = w.nodes[0].outbox.remove(k);
            w.nodes[0].outbox.push(io);
        } else if (80..87).contains(&f) && matches!(w.nodes[0].outbox[k], Io::Get { .. }) {
            w.nodes[0].outbox.remove(k);
        } else {
            let io = w.nodes[0].outbox.remove(k);
            deliver(w, 0, io, f >= 87, rng);
        }
    }
}
pub(crate) fn account_check(w: &World, base: &crate::account_tests::World, count: &mut Count, removed: bool) {
    count.checks += 1;
    dropped_update(w, count);
    // I-o: a card this step's run read naming no member — its UPDATE left in this run's output (or the card names one).
    let decided = crate::account_round::MEMBER_DECIDED.with(|d| std::mem::take(&mut *d.borrow_mut()));
    for card in decided {
        let sent = w.nodes[0].outbox.iter().any(|x| matches!(x, Io::Update { id, .. } if *id == card));
        if !sent && card_member(w, &base.did, &card) != Some(true) {
            count.once("I-o", format!("step {}: I-o — the node read its card {} naming no member and its run sent no write of it", count.steps, hex(&card[..4])));
        }
    }
    let decided = crate::decide::DECIDED.with(|d| std::mem::take(&mut *d.borrow_mut()));
    for (what, missing) in decided {
        if !missing.is_empty() {
            let inv = if what == "mark cleared" { "I-c" } else { "I-d" };
            count.once(inv, format!("step {}: {inv} — {what} on a picture missing {}", count.steps, crate::picture::said(&missing)));
        }
    }
    let ops = ops_of_channel(w, base);
    let removes: Vec<[u8; 32]> = ops.iter().filter(|o| groups::op_info(o).is_some_and(|x| x.1 == "remove")).map(|o| hash_of(o)).collect();
    if removes.len() > usize::from(removed) {
        count.once("I-a", format!("step {}: I-a — {} removal(s) of B", count.steps, removes.len()));
    }
    for r in &removes {
        let on = ops.iter().filter(|o| groups::op_info(o).is_some_and(|x| x.1 == "update" && x.2.contains(r))).count();
        if on > 1 {
            count.once("I-a", format!("step {}: I-a — {on} key changes on one removal", count.steps));
        }
    }
}
pub(crate) fn account_settle(w: &mut World, base: &crate::account_tests::World, count: &mut Count) {
    let mut rng = Rng::new(7);
    let mut quiet = 0;
    for _ in 0..120 {
        let before = w.net.st.clone();
        // (Bounded, as the spaces' quiescence is: a node that never stops asking FAILS the run, never hangs it.)
        let mut guard = 0;
        while !w.nodes[0].outbox.is_empty() {
            let io = w.nodes[0].outbox.remove(0);
            deliver(w, 0, io, false, &mut rng);
            account_check(w, base, count, true);
            guard += 1;
            if guard >= 20_000 {
                count.violations.push("quiescence never reached: the node's asks never ended (20000 delivered)".into());
                return;
            }
        }
        notify(w, 0);
        wake(w, 0);
        if w.net.st == before {
            quiet += 1;
            if quiet == 8 {
                // I-o AT REST: the card of the data key this node holds names the account's member.
                if let Some((_, data)) = identity::upkeep_account(&w.nodes[0].h, &w.nodes[0].member) {
                    let data_pub = SigningKey::from_bytes(&data).verifying_key().to_bytes();
                    let mut o = data::Open::new(TAIL, &data_pub, "card");
                    o.public = true;
                    if card_member(w, &base.did, &o.id_bytes()) == Some(false) {
                        count.violations.push(format!("quiescence: I-o — the account's card {} names no member", hex(&o.id_bytes()[..4])));
                    }
                }
                return;
            }
        } else {
            quiet = 0;
        }
    }
    count.violations.push("quiescence never reached".into());
}

/// A FRESH REGISTRATION's CARD (live k92 on 8750b33): devices marked, no member — what its node finds on its first round.
pub(crate) fn fresh_card(base: &mut crate::account_tests::World) {
    crate::account_tests::put_card_rows(&mut base.net, &base.data, &[("devices", "1".into())]);
}
/// Whether the card `id` on the network names a member its account's data key signed (`account::beekem_member`, the
/// readers' check, under the key the card is at); `None`: not there or not read whole.
fn card_member(w: &World, did: &[u8; 32], id: &[u8; 32]) -> Option<bool> {
    let st = w.net.st.get(id)?;
    let params = w.net.params.get(id)?;
    let p = craftec_register_contract::wire::Params::parse(params)?;
    let craftec_register_contract::wire::Authority::One(key) = &p.authority else { return None };
    let data_pub = key.to_bytes();
    let mut o = data::Open::new(TAIL, &data_pub, "card");
    o.public = true;
    o.absorb(st);
    let Ok(data::Step::Ready(rows)) = o.opened() else { return None };
    Some(rows.iter().any(|(k, v)| k == b"beekem" && craftworks_account::beekem_member(did, &data_pub, v).is_ok()))
}
