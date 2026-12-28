//! WHEN A ROUND RUNS: on a change, never on a wake-up alone, and what a stalled one does.

use super::*;

/// THE KEYS ROUND MERGES ONLY WHAT ITS SAVED TREE DOES NOT HOLD (FOUNDATION §3 R7 — 11-04, k68: every pass merged every
/// operation of a space from an empty tree, each signature verified again — most of a wake-up's 200–800 ms): the tree
/// merged once is saved (`keep_tree`); the next pass, given those operations and ONE new, merges exactly that one.
#[test]
fn a_second_pass_merges_only_the_new_operation() {
    let w = world(&[], &[]);
    let mut h = w.h;
    let seed = identity::upkeep_space_member(&h, &w.member).expect("the member's seed");
    let me = groups::Account::of(&seed);
    let (mid, leaf) = (me.id.0.to_bytes(), me.leaf_key().to_bytes());
    let did = w.owner.id();
    let (mut maker, first) = groups::Group::create(&SPACE, groups::Account::of(&seed)).unwrap();
    let second = maker.rotate_seeded([9; 32]).unwrap();
    let check = groups::ListCheck { by_member: [(mid, did.clone())].into(), leaves: [(mid, leaf)].into(), listed: vec![did.clone()], owner: did.clone(), ..groups::ListCheck::default() };
    let (mut g, saved) = crate::upkeep::keys_round::tree_for(&h, &w.member, &SPACE, &seed);
    assert!(!saved, "nothing saved yet");
    let m = g.merge_all(&[first.clone()], &check);
    assert_eq!((m.fresh, m.waiting, m.refused.len()), (1, 0, 0), "the first pass merges the one operation: {m:?}");
    crate::upkeep::keys_round::keep_tree(&mut h, &w.member, &SPACE, &g);
    let (mut g, saved) = crate::upkeep::keys_round::tree_for(&h, &w.member, &SPACE, &seed);
    assert!(saved, "the tree kept");
    let m = g.merge_all(&[first, second], &check);
    assert_eq!((m.fresh, m.waiting), (1, 0), "the second pass merges exactly the new one: {m:?}");
}

/// A ROUND RUNS ON A CHANGE TO ITS OWN INPUTS (FOUNDATION §3 R7 — 11-04, k68: one push marked the whole node and every
/// wake-up re-ran every space): a pass keeps what each space's reading took in; a push of one of those marks THAT space,
/// and the next pass runs it alone; a push of a contract no round read marks the node — a whole pass.
#[test]
fn a_push_marks_only_the_spaces_that_read_it() {
    let b = person(0x57);
    let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
    let _ = w.run_at(NOW);
    let ins = upkeep::inputs_of(&w.h, &w.member, &SPACE);
    assert!(!ins.is_empty(), "the pass kept what the space's reading took in");
    let passes = |h: &crate::testhost::Map| identity::upkeep_trace_lines(h).into_iter().filter(|l| l.contains(" pass: ")).collect::<Vec<_>>();
    let before = passes(&w.h).len();
    // (A push of one of its inputs: the space marked — not the node.)
    assert!(upkeep::notified_by(&mut w.h, &ins[0]).is_empty(), "marked, never run in the push");
    let wk = u64::from_le_bytes(w.h.get_secret(identity::UPKEEP_WAKEUPS).unwrap().try_into().unwrap());
    w.h.set_secret(identity::UPKEEP_WAKEUPS, &(wk + 1).to_le_bytes());
    let _ = upkeep::woke(&mut w.h, NOW);
    let p = passes(&w.h);
    assert_eq!(p.len(), before + 1, "a pass began: {p:?}");
    assert!(p.last().unwrap().contains("1 space(s) marked"), "only the marked space: {:?}", p.last());
    // (A push of a contract no round read, every space's round run here: nothing marked — no pass.)
    upkeep::keep_round_none_for_tests(&mut w.h);
    let n = passes(&w.h).len();
    assert!(upkeep::notified_by(&mut w.h, &[0xAB; 32]).is_empty());
    w.h.set_secret(identity::UPKEEP_WAKEUPS, &(wk + 2).to_le_bytes());
    let _ = upkeep::woke(&mut w.h, NOW);
    assert_eq!(passes(&w.h).len(), n, "no pass: {:?}", passes(&w.h).last());
}

/// A STANDING WAIT's SPACE IS JUDGED AGAIN ON ITS TURN, NOT EVERY WAKE-UP (`upkeep::stand`, `versioned::STAND_EVERY` —
/// 12-11, fy on 86237ec: two spaces whose account's add was refused for good stood every pass, each re-run every
/// wake-up from unchanged copies; the candidate's delegate spent its duty budget at rest and freenet skipped 1–6 of its
/// wake-ups in k68, k92 and the three-hop gate). The space's round ran here and ended standing: the wake-ups after it
/// begin no pass until its turn, `STAND_EVERY` wake-ups on, which runs that space alone; a push of what it read begins
/// it at once. NEGATIVE CONTROL (`STAND_EVERY_WAKE`, 86237ec's rule): a pass at the very next wake-up.
#[test]
fn a_standing_space_is_judged_again_on_its_turn_not_every_wake_up() {
    let run = |every_wake: bool| {
        upkeep::STAND_EVERY_WAKE.with(|f| f.set(every_wake));
        let b = person(0x57);
        let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
        let _ = w.run_at(NOW);
        upkeep::keep_round_none_for_tests(&mut w.h);
        let passes = |h: &crate::testhost::Map| identity::upkeep_trace_lines(h).into_iter().filter(|l| l.contains(" pass: ")).collect::<Vec<_>>();
        let wk = u64::from_le_bytes(w.h.get_secret(identity::UPKEEP_WAKEUPS).unwrap().try_into().unwrap());
        // (The round ended STANDING, as `versioned::next` ends one: not placed in, or not listed on, a space its mandate
        // names.)
        upkeep::stand(&mut w.h, &w.member, &SPACE);
        let mut ran_at = Vec::new();
        for k in 1..=crate::versioned::STAND_EVERY + 1 {
            let n = passes(&w.h).len();
            w.h.set_secret(identity::UPKEEP_WAKEUPS, &(wk + k).to_le_bytes());
            let _ = upkeep::woke(&mut w.h, NOW);
            upkeep::keep_round_none_for_tests(&mut w.h);
            if passes(&w.h).len() > n {
                assert!(passes(&w.h).last().unwrap().contains("— 1 space(s) marked"), "that space alone: {:?}", passes(&w.h).last());
                ran_at.push(k);
            }
        }
        // (A push of what it read, while it waits for its turn: begun at once.)
        upkeep::stand(&mut w.h, &w.member, &SPACE);
        let ins = upkeep::inputs_of(&w.h, &w.member, &SPACE);
        assert!(upkeep::notified_by(&mut w.h, &ins[0]).is_empty());
        let n = passes(&w.h).len();
        w.h.set_secret(identity::UPKEEP_WAKEUPS, &(wk + crate::versioned::STAND_EVERY + 2).to_le_bytes());
        let _ = upkeep::woke(&mut w.h, NOW);
        let pushed = passes(&w.h).len() > n;
        upkeep::STAND_EVERY_WAKE.with(|f| f.set(false));
        (ran_at, pushed)
    };
    let (ran_at, pushed) = run(false);
    assert_eq!(ran_at, vec![crate::versioned::STAND_EVERY], "judged again on its turn alone, never at the wake-ups before it");
    assert!(pushed, "a push of what it read begins it at once");
    let (ran_at, _) = run(true);
    assert_eq!(ran_at, vec![1], "negative control (86237ec): judged again at the very next wake-up");
}

/// AN ACCOUNT WHOSE INPUTS DID NOT CHANGE IS NOT IN THE PASS (FOUNDATION §3 R7 — 11-04, k68 on fx: nine accounts with no
/// page open, every new account's contracts marked the whole node, each old member's every space ran 2–3 times a
/// wake-up and the duty budget skipped the wake-ups that mattered). N idle members, each space's round run here (its
/// inputs kept); one member's input changes, and a contract nobody read changes: the pass covers that one space alone —
/// the follower's and the files round's.
#[test]
fn n_idle_members_and_one_changed_the_pass_covers_only_the_changed() {
    let b = person(0x57);
    let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
    let _ = w.run_at(NOW);
    // Six idle members, each with a server space whose rounds ran (their inputs kept), none of them changed.
    for i in 0..6u8 {
        let m = [0x70 + i; 32];
        let sp = [0x90 + i; 32];
        let md = Mandate { space: sp, name: format!("idle {i}"), kind: "server".into(), owner: format!("did:craftec:idle{i}"), nonce: None, channel: "ch".into(), epoch: 0, state: Vec::new(), group: None };
        assert!(identity::upkeep_set_mandate(&mut w.h, &m, &format!("did:craftec:idle{i}"), &[md]));
        upkeep::keep_inputs_for_tests(&mut w.h, &m, &sp, &[[0x30 + i; 32]]);
        crate::rekey_round::keep_inputs_for_tests(&mut w.h, &m, &sp, &[[0x30 + i; 32]]);
    }
    let ins = upkeep::inputs_of(&w.h, &w.member, &SPACE);
    assert!(!ins.is_empty(), "the changed member's space ran: its inputs kept");
    crate::rekey_round::keep_inputs_for_tests(&mut w.h, &w.member, &SPACE, &ins);
    upkeep::keep_round_none_for_tests(&mut w.h);
    let passes = |h: &crate::testhost::Map| identity::upkeep_trace_lines(h).into_iter().filter(|l| l.contains(" pass: ")).collect::<Vec<_>>();
    // A contract no round read changes, then one of the member's inputs.
    for id in [[0xAB; 32], ins[0]] {
        assert!(upkeep::notified_by(&mut w.h, &id).is_empty());
        crate::rekey_round::notified_by(&mut w.h, &id);
    }
    assert_eq!(crate::rekey_round::marked_for_tests(&w.h), vec![(w.member, SPACE)], "the files round: the changed space alone");
    let wk = u64::from_le_bytes(w.h.get_secret(identity::UPKEEP_WAKEUPS).unwrap().try_into().unwrap());
    w.h.set_secret(identity::UPKEEP_WAKEUPS, &(wk + 1).to_le_bytes());
    let _ = upkeep::woke(&mut w.h, NOW);
    let p = passes(&w.h);
    assert!(p.last().unwrap().contains("7 member(s)") && p.last().unwrap().contains("— 1 space(s) marked"), "the follower: the changed space alone: {:?}", p.last());
}

/// A REMOVAL's CLEAN TREE RE-KEYS THAT SPACE ALONE (R7 — 11-04, v457's chain on fx: each removal's clean tree began a
/// WHOLE files pass, 28 spaces read in one wake-up, and the duty budget skipped the next five while a newcomer's history
/// asks waited). N idle members, each space's files read here before; one member's tree moves: the files round runs that
/// space only.
#[test]
fn a_removals_clean_tree_rekeys_only_its_space() {
    let b = person(0x57);
    let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
    let _ = w.run_at(NOW);
    for i in 0..6u8 {
        let m = [0x70 + i; 32];
        let sp = [0x90 + i; 32];
        let md = Mandate { space: sp, name: format!("idle {i}"), kind: "server".into(), owner: format!("did:craftec:idle{i}"), nonce: None, channel: "ch".into(), epoch: 0, state: Vec::new(), group: None };
        assert!(identity::upkeep_set_mandate(&mut w.h, &m, &format!("did:craftec:idle{i}"), &[md]));
        crate::rekey_round::keep_inputs_for_tests(&mut w.h, &m, &sp, &[[0x30 + i; 32]]);
    }
    crate::rekey_round::keep_inputs_for_tests(&mut w.h, &w.member, &SPACE, &[[0x2F; 32]]);
    // The files round ran here before (its first pass), nothing marked since.
    let _ = crate::rekey_round::woke(&mut w.h);
    upkeep::keep_round_none_for_tests(&mut w.h);
    crate::rekey_round::drop_round_for_tests(&mut w.h);
    // The member's tree moved (a removal's key change), clean: that space's re-key now.
    crate::rekey_round::clean_now(&mut w.h, &w.member, &SPACE, true);
    let _ = crate::rekey_round::run_now(&mut w.h);
    assert_eq!(crate::rekey_round::only_for_tests(&w.h), Some(vec![(w.member, SPACE)]), "the files pass covers the moved space alone");
}

/// A ROUND WAITING ON THE NETWORK GIVES WAY (FOUNDATION §3 R7 — row 39, fx 11-03: a round waiting on one lookup held the
/// follower's pass 3 wake-ups and the next space never got its turn): not moved since the last wake-up, its space goes
/// to the pass's end and the pass goes on now (here the only space: begun again — its asks out); ONCE a pass — waiting
/// again, it is left, and dropped as stuck after `STUCK` wake-ups as before.
#[test]
fn a_round_waiting_on_the_network_gives_way_once_a_pass() {
    use craftworks_identity::Host;
    let b = person(0x56);
    let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
    let todo = upkeep::woke(&mut w.h, NOW);
    assert!(!todo.is_empty(), "the pass begins");
    // (Its first answer never comes: the round waits on the network.)
    assert!(w.h.get_secret(upkeep::ROUND).is_some_and(|r| !r.is_empty()), "a round waiting");
    let w0 = u64::from_le_bytes(w.h.get_secret(identity::UPKEEP_WAKEUPS).unwrap().try_into().unwrap());
    let gave = |h: &crate::testhost::Map| identity::upkeep_trace_lines(h).iter().filter(|l| l.contains(" gave way [")).count();
    w.h.set_secret(identity::UPKEEP_WAKEUPS, &(w0 + 1).to_le_bytes());
    let io = upkeep::woke(&mut w.h, NOW);
    assert_eq!(gave(&w.h), 1, "gave way: {:?}", identity::upkeep_trace_lines(&w.h));
    assert!(!io.is_empty(), "the pass went on at once (its next space — here the same one, begun again)");
    w.h.set_secret(identity::UPKEEP_WAKEUPS, &(w0 + 2).to_le_bytes());
    assert!(upkeep::woke(&mut w.h, NOW).is_empty(), "waiting again: left — once a pass");
    assert_eq!(gave(&w.h), 1, "gave way once");
    w.h.set_secret(identity::UPKEEP_WAKEUPS, &(w0 + 1 + crate::upkeep::STUCK).to_le_bytes());
    let _ = upkeep::woke(&mut w.h, NOW);
    assert!(w.said().iter().any(|s| s.starts_with("stalled: ")), "then dropped as stuck: {:?}", w.said());
}

/// THE ROUNDS' MODEL TEST (FOUNDATION "The node's rounds": R2, R3) — over the real follow round (and the files round
/// beside it: every answer reaches both), the node's clock a second on at every event: before EVERY answer, a STRAY of
/// every kind (a Got, a Put ok and refused, an Updated ok and refused — of a contract no step asked for); then, seeded,
/// the answer delivered or never coming. R2: a stray changes no round — not its step, not its moved time. R3: a round
/// whose answers stopped is dropped as stuck within `STUCK` wake-ups, its step recorded.
#[test]
fn rounds_model_strays_move_nothing_and_a_stalled_round_is_dropped() {
    use craftworks_identity::Host;
    let rounds = |h: &crate::testhost::Map| (h.get_secret(upkeep::ROUND), h.get_secret(crate::rekey_round::ROUND));
    let mut checked = (0, 0);
    for seed in 1..=16u64 {
        let b = person(0x55);
        let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
        let mut rng = seed.wrapping_mul(0x9E37_79B9_7F4A_7C15);
        let mut next = move || {
            rng ^= rng << 13;
            rng ^= rng >> 7;
            rng ^= rng << 17;
            rng
        };
        let mut now = NOW;
        let mut tick = |h: &mut crate::testhost::Map| {
            now += 1000;
            identity::upkeep_set_clock(h, now / 1000);
            now
        };
        let t = tick(&mut w.h);
        let mut todo = upkeep::woke(&mut w.h, t);
        let mut dropped = false;
        let mut steps = 0;
        while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
            steps += 1;
            assert!(steps < 5000, "seed {seed}: the round ends");
            for kind in 0..5u8 {
                let stray_id = {
                    let mut x = [0u8; 32];
                    x[..8].copy_from_slice(&next().to_le_bytes());
                    x[31] = 0xEE;
                    x
                };
                let stray = match kind {
                    0 => Reply::Got { id: stray_id, state: Some(vec![1, 2, 3]) },
                    1 => Reply::Put { id: stray_id, ok: true },
                    2 => Reply::Put { id: stray_id, ok: false },
                    3 => Reply::Updated { id: stray_id, ok: true },
                    _ => Reply::Updated { id: stray_id, ok: false },
                };
                let before = rounds(&w.h);
                let t = tick(&mut w.h);
                let out = upkeep::replied(&mut w.h, stray.clone(), t);
                assert!(out.is_empty(), "seed {seed}: a stray {stray:?} sent {out:?}");
                assert_eq!(rounds(&w.h), before, "seed {seed}: a stray {stray:?} changed a round (R2)");
                checked.0 += 1;
            }
            let reply = w.net.answer(&io);
            // The answer NEVER COMES (at most once a run, seeded): the rest of the round waits on it.
            if !dropped && next() % 6 == 0 {
                dropped = true;
                todo.clear();
                continue;
            }
            let t = tick(&mut w.h);
            todo.extend(upkeep::replied(&mut w.h, reply, t));
        }
        // R3: a round left waiting is dropped within STUCK wake-ups (by wake-ups alone: the clock not moved on).
        if dropped && rounds(&w.h).0.is_some_and(|b| !b.is_empty()) {
            let w0 = u64::from_le_bytes(w.h.get_secret(identity::UPKEEP_WAKEUPS).unwrap().try_into().unwrap());
            w.h.set_secret(identity::UPKEEP_WAKEUPS, &(w0 + crate::upkeep::STUCK).to_le_bytes());
            let _ = upkeep::woke(&mut w.h, now);
            assert!(w.said().iter().any(|s| s.starts_with("stalled: ")), "seed {seed}: a round left waiting was not dropped (R3): {:?}", w.said());
            checked.1 += 1;
        }
    }
    assert!(checked.0 >= 100 && checked.1 >= 3, "the model ran its cells: {checked:?} (strays, stalls)");
    println!("rounds model: {} strays, {} stalls checked", checked.0, checked.1);
}

/// K8.6 (owner 10-24: MLS-era support dropped): a space with NO BeeKEM tree is not followed — nothing asked of its MLS
/// epoch logs or doors (the catch-up read the NEXT epoch's log every round: a contract nobody made unless someone
/// committed, a 60–75 s not-found parking the delegate — 10-26, the owner's node), and said `not-migrated`.
#[test]
fn an_mls_era_space_is_not_followed() {
    let (x, y) = (person(0x35), person(0x36));
    let mut w = world(&[json!({ "act": "added", "did": x.id(), "at": 10 }), json!({ "act": "remove", "did": x.id(), "at": 20 })], &[&x, &y]);
    x.publish(&mut w.net, &[]);
    let e = w.mandate().epoch;
    let asked = w.run();
    assert_eq!(World::writes(&asked), 0, "nothing written: {:?}", w.said());
    assert_eq!(w.mandate().epoch, e, "its MLS group not moved");
    assert!(w.said().iter().any(|s| s.starts_with("not-migrated")), "said: {:?}", w.said());
}

/// DRIVEN BY CHANGE, NOT THE CLOCK (10-30; FOUNDATION §3 R7, 11-01): after a pass, no wake-up with nothing changed
/// asks anything — however many go by (no deadline: freenet keeps a delegate's subscriptions across a restart); a
/// subscribed feed's notification MARKS it, and the next wake-up begins the pass (one a wake-up: the duty budget).
#[test]
fn the_follower_runs_on_a_change_never_on_a_wake_up_alone() {
    let b = person(0x52);
    let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
    w.run();
    let at = u64::from_le_bytes(w.h.get_secret(identity::UPKEEP_WAKEUPS).unwrap().try_into().unwrap());
    for n in 1..=30u64 {
        w.h.set_secret(identity::UPKEEP_WAKEUPS, &(at + n).to_le_bytes());
        assert!(upkeep::woke(&mut w.h, NOW).is_empty(), "a quiet wake-up asks nothing ({n} later)");
    }
    assert!(upkeep::notified(&mut w.h).is_empty(), "a change is MARKED, never run in the notification (the duty budget)");
    assert!(!upkeep::woke(&mut w.h, NOW).is_empty(), "the next wake-up begins the pass");
}

/// THE CODES WITHOUT A PAGE (10-30): a node no page has handed the contracts' code holds this build's own — the files
/// the site's `*-wasm` packages are published from — so its rounds never stop waiting for a page.
#[test]
fn a_node_holds_the_contracts_code_with_no_page() {
    let h = crate::testhost::Map::default();
    let held = crate::rekey_round::Held::of(&h).expect("held with no page");
    assert_eq!(held.bag, contract_keys::code_hash(include_bytes!("../../../contracts/bag.wasm")));
    assert_eq!(held.idlog, contract_keys::code_hash(include_bytes!("../../../contracts/idlog.wasm")));
}

/// A SELF-JOINER NAMED BY THE WRITERS BAG for the first time is read by the NEXT round (`upkeep::readers`) — so the
/// round that first names it runs its space AGAIN at once (`next_space`), reading it (11-26, v460 k68-erase on fx:
/// newcomer C's first history ask began a round whose readers predated C's join; it ended listing A alone, C's re-asks
/// begin nothing, and nothing marked the round that would read C — #2: the round naming C ended a wake-up before the
/// probe's 4 minutes ran out). Once: the round that reads it neither runs again nor marks a pass.
#[test]
fn an_account_the_writers_bag_names_first_is_read_by_its_space_s_round_at_once() {
    let b = person(0x52);
    let mut w = bee_world(&[], &b);
    w.run();
    assert!(upkeep::dirty_for_tests(&w.h).is_empty(), "control: the bag naming nobody new marks nothing: {:?}", w.said());
    let c = person(0x74);
    c.publish(&mut w.net, &[]);
    let address = table::sealed_bag_address(&SPACE, "writers");
    let item = table::seal_open_item(&SPACE, &json!({ "w": hex(&[0xC7; 32]), "did": c.id() }), [2; 12]);
    w.net.answer(&Io::Put { code: Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, &item)]) });
    let c_log = id(IDLOG, &c.did);
    let asked = w.run();
    assert_eq!(upkeep::bag_named(&w.h, &w.member, &SPACE), vec![c.id()]);
    assert!(asked.iter().any(|io| matches!(io, Io::Get { id, .. } if *id == c_log)), "C's key log read in the same run — its space's round ran again at once");
    assert!(upkeep::dirty_for_tests(&w.h).is_empty(), "ran now: no pass marked");
    let asked = w.run();
    assert!(upkeep::dirty_for_tests(&w.h).is_empty(), "named before: not run again: {:?}", asked.len());
}

/// The OWNER's PAGE writes `ops` into its device's `pub-keyops` (the feed the node writes too), each in its row.
fn page_writes(w: &mut World, ops: &[Vec<u8>]) {
    let name = table::table_name(&SPACE, "pub-keyops");
    let key = SigningKey::from_bytes(&SEED);
    let mut o = data::Open::new(TAIL, &w.member, &name);
    o.public = true;
    assert!(o.absorb(&w.net.st[&o.id_bytes()]));
    let rows: Vec<(Vec<u8>, Vec<u8>)> = ops.iter().map(|op| (craftworks_rules::members::keyop_key(op).into_bytes(), craftworks_feed::envelope((w.member, o.writer.seq() + 1), None, Some(hex(op).as_bytes())))).collect();
    let (seq, h) = o.prepare_rows(&rows).unwrap();
    let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
    o.commit(key.sign(&p.signed_message(false, seq, &h)).to_bytes()).unwrap();
    w.net.st.insert(o.id_bytes(), o.state());
}
/// A BRANCH OUR CHECK REFUSES HOLDS NOBODY'S WRITES (12-25, live: Craftworks' owner could save nothing in the space —
/// "keys-in-step: … 6 placed, 3 waiting: key change by 649a2d9e: on a waiting operation 909f888a"): a member's stray root,
/// refused by the creator rule, and three of the owner's own operations built on it before that rule. They can never be
/// merged; the node's tree places the list, one current generation — it is MARKED, and a space's save is sealed. CONTROL:
/// the same three with the root on NO feed (missing, not refused — it may still arrive): not marked.
#[test]
fn operations_built_on_a_refused_root_never_hold_the_writing_mark() {
    for root_read in [true, false] {
        let b = person(0x55);
        let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
        // B's own tree on its stray root; the owner, taken into it, changes its key twice there.
        let (mut stray, root) = groups::Group::create_by(&SPACE, b.bee(), &[0; 32]).unwrap();
        let owner = w.owner.bee();
        let add = stray.add_member_raw(&owner.id.0.to_bytes(), &owner.leaf_key().to_bytes(), &[0; 32]).unwrap().unwrap();
        let mut on_it = merged(&w.owner, &[root.clone(), add.clone()]);
        let ops = [add, on_it.rotate_seeded([1; 32]).unwrap(), on_it.rotate_seeded([2; 32]).unwrap()];
        if root_read {
            page_writes(&mut w, &[root]);
        }
        page_writes(&mut w, &ops);
        w.run();
        w.run();
        let (mark, said) = (identity::latest_epoch(&w.h, &w.member, SPACE), w.said());
        // (Below `FIRST_GENERATION`: the epoch 0 this world starts with, never a tree's.)
        assert_eq!(mark.is_some_and(|n| n >= groups::FIRST_GENERATION), root_read, "marked: {mark:?}, the root read: {root_read} — {said:?}");
        let last = said.iter().rfind(|s| s.starts_with("keys-in-step: ")).expect("in step");
        if root_read {
            assert!(last.contains("2 placed, 0 waiting") && last.contains("3 set aside for good"), "{last}");
        } else {
            // (THE ROOT of the wait first: a report keeps 200 characters.)
            assert!(last.contains("2 placed, 3 waiting: ") && last.chars().take(200).collect::<String>().contains("on no feed read here"), "{last}");
        }
    }
}

/// AN OPERATION THAT WAITS FOR WHAT NEVER COMES HOLDS A SPACE FOR AN HOUR, NOT FOR GOOD (`held_up`): a key change built on
/// one no feed holds. The space is not marked while it is waited for, then marked without it; one whose signer is no
/// longer on the list is not waited for. What it was built on arriving after all, it is merged. CONTROL
/// (`ALWAYS_WAITED_FOR`): never marked.
#[test]
fn an_operation_that_waits_for_ever_holds_a_space_an_hour_at_most() {
    let marked = |w: &World| identity::latest_epoch(&w.h, &w.member, SPACE).is_some_and(|n| n >= groups::FIRST_GENERATION);
    // (B's member, in a tree the owner made, changes its key twice: the second alone is on a feed.)
    let world = |acts: &[serde_json::Value]| {
        let b = person(0x55);
        let mut w = bee_world(acts, &b);
        let owner = w.owner.bee();
        let (mut g, root) = groups::Group::create_by(&SPACE, owner, &[0; 32]).unwrap();
        let act: [u8; 32] = <sha2::Sha256 as sha2::Digest>::digest(b"a0").into();
        let bee = b.bee();
        let add = g.add_member_raw(&bee.id.0.to_bytes(), &bee.leaf_key().to_bytes(), &act).unwrap().unwrap();
        let mut on = merged(&b, &[root.clone(), add.clone()]);
        let (first, second) = (on.rotate_seeded([1; 32]).unwrap(), on.rotate_seeded([2; 32]).unwrap());
        page_writes(&mut w, &[root, add, second]);
        (w, first)
    };
    let (added, removed) = (json!({ "act": "added", "did": person(0x55).id(), "at": 10 }), json!({ "act": "remove", "did": person(0x55).id(), "at": 20 }));
    let minutes = |w: &mut World, from: u64, n: u64| (0..n).for_each(|i| drop(w.run_at(NOW + (from + i) * 60_000)));
    let (mut w, first) = world(&[added.clone()]);
    minutes(&mut w, 0, 50);
    assert!(!marked(&w), "waited for: {:?}", w.said().last());
    minutes(&mut w, 50, 20);
    assert!(marked(&w), "an hour later: decided without it — {:?}", w.said().last());
    page_writes(&mut w, &[first]);
    minutes(&mut w, 70, 3);
    let last = w.said().iter().rfind(|s| s.starts_with("keys-in-step: ")).cloned().expect("in step");
    assert!(marked(&w) && last.contains(", 0 waiting"), "what it was built on came: merged — {last}");
    let (mut w, _) = world(&[added.clone(), removed]);
    minutes(&mut w, 0, 5);
    assert!(marked(&w), "its signer off the list: not waited for — {:?}", w.said());
    crate::held_up::ALWAYS_WAITED_FOR.with(|f| f.set(true));
    let (mut w, _) = world(&[added]);
    minutes(&mut w, 0, 70);
    crate::held_up::ALWAYS_WAITED_FOR.with(|f| f.set(false));
    assert!(!marked(&w), "control: held for good");
}

/// The key changes among `ops` (updates).
fn key_changes(ops: &[Vec<u8>]) -> usize {
    ops.iter().filter(|o| groups::op_info(o).is_some_and(|(_, kind, _, _)| kind == "update")).count()
}

/// A REMOVAL MAKES ONE KEY CHANGE — never one from a round whose read MISSED AN ACCOUNT the writers bag names (11-27,
/// k90-kick-closed on fz, 1 of 3 runs FAILED and 1 of the 2 passes the same shape): newcomer C joined by a code (its
/// `join` act in ITS OWN feed), A's page added C naming that act and changed the key; then A kicked B. The node's round
/// that first named C did not read C — so A's add of C was refused ("no act allowing it") and its key change waited —
/// and it took B out on the tree WITHOUT them: its removal beside A's add of C. The round run again for C merged them —
/// two heads — and made a SECOND key change. Now that round is short for the keys (an unread account's acts are a
/// missing input) and the round that reads C takes B out: one removal, ONE key change, on the newest head. CONTROL:
/// with nobody new named, the kick's round takes B out at once — one key change too.
#[test]
fn a_round_that_names_an_account_it_did_not_read_takes_nobody_out_one_key_change() {
    for with_c in [true, false] {
        let b = person(0x55);
        let added = json!({ "act": "added", "did": b.id(), "at": 10 });
        let invite = json!({ "act": "invite", "code": "abcd-efgh", "uses": 1, "at": 11 });
        let mut w = bee_world(&[added.clone(), invite.clone()], &b);
        w.run();
        let placed = owner_ops(&w);
        assert!(merged(&b, &placed).placed(), "B placed by the node: {:?}", w.said());
        let me_key = SigningKey::from_bytes(&SEED);
        if with_c {
            // C JOINS BY THE CODE: its device, its card (its member), its catalog and acts feed (its `join` act).
            let c = person(0x76);
            let c_dev = SigningKey::from_bytes(&[0xC5; 32]);
            let cred = identity::credential(&c.did, &c_dev.verifying_key().to_bytes(), &c.mls_pub, &craftworks_account::owner_seed(&c.entropy).unwrap());
            c.publish_member(&mut w.net, &[cred]);
            let ep = [(0u64, S0)];
            let cat = table::table_name(&SPACE, "tables");
            let mut cc = Feed::new(&c_dev, &cat, &cat, &ep);
            cc.put(&table::table_name(&SPACE, "acts"), r#"{"b":1}"#);
            w.net.seed_tail(&cc.o);
            let mut ca = Feed::new(&c_dev, &table::table_name(&SPACE, "acts"), &blinded("acts"), &ep);
            ca.put("j0", &json!({ "act": "join", "join": "code", "p": craftworks_gov::join_proof("abcd-efgh", &c.id()), "at": 12 }).to_string());
            w.net.seed_tail(&ca.o);
            let address = table::sealed_bag_address(&SPACE, "writers");
            let item = table::seal_open_item(&SPACE, &json!({ "w": hex(&c_dev.verifying_key().to_bytes()), "did": c.id() }), [3; 12]);
            w.net.answer(&Io::Put { code: Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, &item)]) });
            // A's PAGE adds C, naming C's join act, and changes the key.
            let mut ga = merged(&w.owner, &placed);
            let leaf = c.bee().leaf_key().to_bytes();
            let add = ga.add_member_raw(&c.bee().id.0.to_bytes(), &leaf, &sha2_of(b"j0")).unwrap().expect("C's add");
            let rot = ga.rotate_seeded([0x33; 32]).unwrap();
            page_writes(&mut w, &[add, rot]);
        }
        // A KICKS B (its page closed after).
        let mut a = Feed::new(&me_key, &table::table_name(&SPACE, "acts"), &blinded("acts"), &[(0, epoch0(&w))]);
        a.put("a0", &added.to_string());
        a.put("a1", &invite.to_string());
        a.put("a2", &json!({ "act": "remove", "did": b.id(), "at": 20 }).to_string());
        w.net.seed_tail(&a.o);
        let before = owner_ops(&w);
        w.run();
        w.run();
        let ops = owner_ops(&w);
        let new: Vec<Vec<u8>> = ops.iter().filter(|o| !before.contains(o)).cloned().collect();
        assert_eq!(key_changes(&new), 1, "with C {with_c}: ONE key change for the removal: {:?}", w.said());
        assert_eq!(new.iter().filter(|o| groups::op_info(o).is_some_and(|(_, kind, _, _)| kind == "remove")).count(), 1, "one removal: {:?}", w.said());
        let mut go = merged(&w.owner, &ops);
        assert!(go.current_now().is_some(), "with C {with_c}: one head — the removal built on the newest: {:?}", w.said());
        assert!(!go.members().contains(&b.bee().id.0.to_bytes()), "B out");
    }
}

/// TWO SELF-JOINERS NAMED BY THE WRITERS BAG ARE READ IN ONE ROUND (G2c 3c — live k90-kick-closed run5 on fz, 11-30): B
/// and C joined by a code 5 s apart, each `join` act in its own feed. A round that read [A, B] listed B, and judged the
/// bag's named accounts against ITS OWN replay — naming C alone, B dropped from what the next round reads; that round
/// read [A, C] and named B alone: 89 rounds short in turn, never one reading both, A's tree placing A alone for minutes
/// while B's and C's placed all three. Named against the list as last read WHOLE (`roster_kept`), both are read
/// together: the round is whole, both are added. CONTROL (`NAMED_BY_REPLAY`, the rule before): the readers flip, nobody
/// is ever added.
#[test]
fn two_self_joiners_named_by_the_bag_are_read_in_one_round_and_both_added() {
    let run = |off: bool| -> (bool, bool, Vec<String>) {
        let invite = json!({ "act": "invite", "code": "abcd-efgh", "uses": 2, "at": 11 });
        let mut w = bee_world(&[invite], &person(0x57));
        w.run();
        let b = person(0x58);
        // B and C JOIN BY THE CODE: each its device, its card (its member), its catalog and acts feed (its `join` act),
        // its item in the writers bag.
        let c = person(0x79);
        let address = table::sealed_bag_address(&SPACE, "writers");
        for (p, dev, n) in [(&b, [0xB6u8; 32], 4u8), (&c, [0xC6u8; 32], 5u8)] {
            let dev = SigningKey::from_bytes(&dev);
            let cred = identity::credential(&p.did, &dev.verifying_key().to_bytes(), &p.mls_pub, &craftworks_account::owner_seed(&p.entropy).unwrap());
            p.publish_member(&mut w.net, &[cred]);
            let ep = [(0u64, S0)];
            let cat = table::table_name(&SPACE, "tables");
            let mut cc = Feed::new(&dev, &cat, &cat, &ep);
            cc.put(&table::table_name(&SPACE, "acts"), r#"{"b":1}"#);
            w.net.seed_tail(&cc.o);
            let mut ca = Feed::new(&dev, &table::table_name(&SPACE, "acts"), &blinded("acts"), &ep);
            ca.put(&format!("j{n}"), &json!({ "act": "join", "join": "code", "p": craftworks_gov::join_proof("abcd-efgh", &p.id()), "at": 12 + n as u64 }).to_string());
            w.net.seed_tail(&ca.o);
            let item = table::seal_open_item(&SPACE, &json!({ "w": hex(&dev.verifying_key().to_bytes()), "did": p.id() }), [n; 12]);
            w.net.answer(&Io::Put { code: Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, &item)]) });
        }
        // (THE LAST ROUND SAW THE BAG NAME B ALONE — C's item came after it: live, 5 s apart.)
        upkeep::bag_named_for_tests(&mut w.h, &w.member, &SPACE, &[b.id()]);
        let step = |w: &mut World| if off { with_switch(&upkeep::NAMED_BY_REPLAY, || w.run()) } else { w.run() };
        for _ in 0..3 {
            step(&mut w);
        }
        let ops = owner_ops(&w);
        (merged(&b, &ops).placed(), merged(&c, &ops).placed(), w.said())
    };
    let (b_in, c_in, said) = run(false);
    assert!(b_in && c_in, "both self-joiners added by the node (B {b_in}, C {c_in}): {said:?}");
    // (The control's readers flip within one run until its round bound — "the round ends" — as live they flipped
    // for 89 rounds over 8 minutes: caught, or ended with not both added.)
    let control = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| run(true)));
    upkeep::NAMED_BY_REPLAY.with(|f| f.set(false));
    assert!(control.as_ref().map_or(true, |(b, c, _)| !(*b && *c)), "control (`NAMED_BY_REPLAY`): the readers flip, never both added: {:?}", control.map(|x| x.2));
}
