//! Each page path deleted: the NODE alone reaches its result.

use super::*;

// ---- G2c 3b: EACH PAGE PATH DELETED (members.js — the space's reconcile on the page), THE NODE ALONE REACHES ITS RESULT
// — every page closed, wake-ups only: each test passes with the node's twin, and FAILS with that twin switched off (its
// `NO_*` control: the node as it was when only a page did it). Paths covered elsewhere with the same shape:
// `reconcileNow`'s root — `sim_tests::the_creators_node_makes_the_tree_with_every_page_closed` (`decide::NO_CREATE`);
// its self-enter and history ask — `sim_tests::a_listed_member_enters_by_itself_and_asks_its_history` (`NO_ENTER`,
// `NO_ASK`); `g.current()`'s heads — `sim_tests::concurrent_heads_never_wait_on_an_absent_lowest_node`
// (`NO_HEADS_FALLBACK`); the follow triggers (`soon`/`follow`/`waitsFollowed`/`watchCard`) — `sim_tests::
// a_node_with_no_wake_ups_decides_in_its_pages_requests` (`door::NO_PAGE_FOLLOW`).

/// Runs `f` with `flag` set, then clears it.
pub(crate) fn with_switch<T>(flag: &'static std::thread::LocalKey<std::cell::Cell<bool>>, f: impl FnOnce() -> T) -> T {
    flag.with(|x| x.set(true));
    let out = f();
    flag.with(|x| x.set(false));
    out
}

/// members.js `reconcileNow` → `g.reconcile` (an add, a removal, one key change): the node's `decide::reconcile`.
#[test]
fn g2c3b_the_node_alone_adds_and_takes_out_by_the_list() {
    let run = |off: bool| {
        let b = person(0x71);
        let added = json!({ "act": "added", "did": b.id(), "at": 10 });
        let mut w = bee_world(&[added.clone()], &b);
        let step = |w: &mut World| if off { with_switch(&crate::decide::NO_RECONCILE, || w.run()) } else { w.run() };
        step(&mut w);
        let in_after_add = merged(&b, &owner_ops(&w)).placed();
        let me_key = SigningKey::from_bytes(&SEED);
        let mut a = Feed::new(&me_key, &table::table_name(&SPACE, "acts"), &blinded("acts"), &[(0, epoch0(&w))]);
        a.put("a0", &added.to_string());
        a.put("a1", &json!({ "act": "remove", "did": b.id(), "at": 20 }).to_string());
        w.net.seed_tail(&a.o);
        let before = owner_ops(&w).len();
        step(&mut w);
        (in_after_add, owner_ops(&w).len() - before, w.said())
    };
    let (added, removal_ops, said) = run(false);
    assert!(added, "the node alone adds B: {said:?}");
    assert_eq!(removal_ops, 2, "the node alone takes B out — a removal, one key change: {said:?}");
    let (added, removal_ops, _) = run(true);
    assert!(!added && removal_ops == 0, "control (`NO_RECONCILE`): nobody added, nobody taken out");
}

/// members.js `bind` (beside an add) and `beekem_bindings_owed` (a merger's): the node's binding rows (#68).
#[test]
fn g2c3b_the_node_alone_writes_the_binding_beside_its_add() {
    let run = |off: bool| {
        let b = person(0x72);
        let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
        if off {
            with_switch(&crate::upkeep::keys_round::NO_BINDINGS, || w.run());
        } else {
            w.run();
        }
        let id = b.bee().id.0.to_bytes();
        owner_bindings(&w).iter().any(|(m, _)| *m == id)
    };
    assert!(run(false), "the node alone writes B's binding beside its add");
    assert!(!run(true), "control (`NO_BINDINGS`): none written");
}

/// members.js `keepGenerations` (each generation the page's tree reached, `epochHold`): the node's `keep_generations`.
#[test]
fn g2c3b_the_node_alone_holds_every_generation_it_reaches() {
    let run = |off: bool| {
        let b = person(0x73);
        let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
        if off {
            with_switch(&crate::decide::NO_HOLD, || w.run());
        } else {
            w.run();
        }
        let (n, k) = merged(&w.owner, &owner_ops(&w)).current_now().expect("a single head");
        identity::epoch_secret(&w.h, &w.member, SPACE, n) == Some(k)
    };
    assert!(run(false), "the node alone holds the generation it reached");
    assert!(!run(true), "control (`NO_HOLD`): not held");
}

/// members.js `syncNow`'s republish (`g.unpublished`, `BeeGroup.saved_unpublished`): an operation this member's tree
/// holds that no feed holds, written again — the node's `lost`.
#[test]
fn g2c3b_the_node_alone_writes_again_what_no_feed_holds() {
    let run = |off: bool| {
        let b = person(0x74);
        let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
        w.run();
        // (Its saved tree holds a key change of its own that never reached its feed — a write lost.)
        let seed = identity::upkeep_space_member(&w.h, &w.member).expect("its member");
        let (mut g, saved) = crate::upkeep::keys_round::tree_for(&w.h, &w.member, &SPACE, &seed);
        assert!(saved, "the tree saved");
        let op = g.rotate_seeded([0x5C; 32]).expect("a key change");
        crate::upkeep::keys_round::keep_tree(&mut w.h, &w.member, &SPACE, &g);
        assert!(!owner_ops(&w).contains(&op), "on no feed");
        if off {
            with_switch(&crate::upkeep::keys_round::NO_REPUBLISH, || w.run());
        } else {
            w.run();
        }
        owner_ops(&w).contains(&op)
    };
    assert!(run(false), "the node alone writes the lost operation again");
    assert!(!run(true), "control (`NO_REPUBLISH`): it stays on no feed");
}

/// members.js `reconcileNow`'s `g.retire(c.superseded)` (K8.7: a member its account replaced, still placed, taken out):
/// the node's `decide::retire`, which `keys_reconcile` calls with the picture's replaced members.
#[test]
fn g2c3b_the_node_alone_takes_out_a_replaced_member() {
    let space = [0x5B; 32];
    let (a, b) = (groups::Account::of(&[0xA3; 32]), groups::Account::of(&[0xB3; 32]));
    let bi = b.id.0.to_bytes();
    let tree = || {
        let (mut g, _) = groups::Group::create(&space, a.clone()).unwrap();
        g.add_member_raw(&bi, &b.leaf_key().to_bytes(), &[0; 32]).unwrap();
        g
    };
    let crate::picture::Whole::Whole(proof) = crate::picture::judge(Vec::new()) else { panic!("whole") };
    let mut g = tree();
    let ops = crate::decide::retire(&mut g, proof, &[bi], [3; 32]).expect("retires");
    assert!(!ops.is_empty() && !g.members().contains(&bi), "the node alone takes the replaced member out");
    let mut g = tree();
    let ops = with_switch(&crate::decide::NO_RETIRE, || crate::decide::retire(&mut g, proof, &[bi], [3; 32]).expect("answers"));
    assert!(ops.is_empty() && g.members().contains(&bi), "control (`NO_RETIRE`): it stays placed");
}

/// AN ACCOUNT's NEW MEMBER BESIDE ITS CARD READ STALE (from before the rotation: it names the replaced member): the
/// replaced one taken out once, then nothing more to do (`picture::named_now`). NEGATIVE CONTROL (`STALE_CARD_PLACES`):
/// added back by the card and retired again, a key change every round, for good.
#[test]
fn a_replaced_member_a_stale_card_still_names_is_taken_out_once() {
    let space = [0x5D; 32];
    let me = "did:me".to_string();
    let (old, new) = (groups::Account::of(&[0xA3; 32]), groups::Account::of(&[0xB3; 32]));
    let card = |x: &groups::Account| (me.clone(), x.id.0.to_bytes(), x.leaf_key().to_bytes());
    let (was, now) = (card(&old), card(&new));
    let rounds = || {
        let mut chk = groups::ListCheck { owner: me.clone(), listed: vec![me.clone()], ..Default::default() };
        for (d, id, leaf) in [&was, &now] {
            chk.by_member.insert(*id, d.clone());
            chk.leaves.insert(*id, *leaf);
        }
        chk.superseded.insert(was.1);
        let (mut g, root) = groups::Group::create(&space, old.clone()).unwrap();
        let mut ops = vec![root, g.rotate_seeded([1; 32]).unwrap()];
        let mut g = groups::Group::empty(&space, new.clone());
        g.merge_all(&ops, &chk);
        ops.push(g.add_member_raw(&now.1, &now.2, &[0; 32]).unwrap().unwrap());
        ops.push(g.rotate_seeded([3; 32]).unwrap());
        let mut changed = 0;
        for n in 0..10u8 {
            let mut g = groups::Group::empty(&space, new.clone());
            g.merge_all(&ops, &chk);
            let retiring: Vec<[u8; 32]> = g.members().into_iter().filter(|m| *m == was.1).collect();
            let cards = crate::picture::named_now(vec![was.clone()], &[was.clone()]);
            let mut made = g.reconcile(&cards, &|d| d == me, &Default::default(), &Default::default(), [10 + n; 32]).ops;
            made.extend(g.retire_superseded(&retiring, [100 + n; 32]).unwrap());
            if made.is_empty() {
                return (changed, g.members());
            }
            changed += 1;
            ops.extend(made);
        }
        (changed, Vec::new())
    };
    assert_eq!(rounds(), (1, vec![now.1]), "out once, the new member alone, at rest");
    assert_eq!(with_switch(&crate::picture::STALE_CARD_PLACES, rounds).0, 10, "control: never at rest");
}

/// members.js `crossBridge` (the space's `keys-history`: the MLS epochs before its tree, `e<epoch>`, and a dropped
/// tree's generations, `a<n>~`, held for reading): the node's `keys_round::cross_bridge`, once a space. An alternate of
/// a forked MLS epoch (`a<e>~`, e below 2^24) is not held as that epoch (the page's storage reads it).
#[test]
fn g2c3b_the_node_alone_crosses_the_bridge_once() {
    let (e_mls, s_mls) = (7u64, [0x07; 32]);
    let (e_gen, s_gen) = ((1u64 << 24) + 99, [0x63; 32]);
    let (e_alt, s_alt) = (5u64, [0x05; 32]);
    let run = |off: bool| {
        let b = person(0x75);
        let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
        let me_key = SigningKey::from_bytes(&SEED);
        let cat = table::table_name(&SPACE, "tables");
        let mut c = Feed::new(&me_key, &cat, &cat, &[(0, epoch0(&w))]);
        c.put(&table::table_name(&SPACE, "acts"), r#"{"b":1}"#);
        c.put(&table::table_name(&SPACE, "pub-keyops"), r#"{"b":1}"#);
        c.put(&table::table_name(&SPACE, "keys-history"), r#"{"b":1}"#);
        w.net.seed_tail(&c.o);
        let mut k = Feed::new(&me_key, &table::table_name(&SPACE, "keys-history"), &blinded("keys-history"), &[(0, epoch0(&w))]);
        k.put(&format!("e{e_mls}"), &hex(s_mls));
        k.put(&format!("a{e_gen}~0a0b0c0d0e0f"), &hex(s_gen));
        k.put(&format!("a{e_alt}~1a1b1c1d1e1f"), &hex(s_alt));
        w.net.seed_tail(&k.o);
        if off {
            with_switch(&crate::upkeep::keys_round::NO_CROSS, || w.run());
        } else {
            w.run();
        }
        let held = |e| identity::epoch_secret(&w.h, &w.member, SPACE, e);
        let first = (held(e_mls), held(e_gen), held(e_alt));
        // (Once: the next round does not read the table again.)
        let again = if off { with_switch(&crate::upkeep::keys_round::NO_CROSS, || w.run()) } else { w.run() };
        let reads_it_again = again.iter().any(|io| matches!(io, Io::Get { id, .. } if *id == k.o.id_bytes()));
        (first, crate::upkeep::keys_round::crossed(&w.h, &w.member, &SPACE), reads_it_again, w.said())
    };
    let ((mls, gen, alt), crossed, again, said) = run(false);
    assert_eq!((mls, gen), (Some(s_mls), Some(s_gen)), "the node alone holds the bridge's MLS epoch and dropped generation: {said:?}");
    assert_eq!(alt, None, "an alternate of a forked MLS epoch is not held as that epoch");
    assert!(crossed && !again, "crossed once: the table not read again");
    let ((mls, gen, _), crossed, _, _) = run(true);
    assert!(mls.is_none() && gen.is_none() && !crossed, "control (`NO_CROSS`): nothing held from the bridge");
}

/// space.js `create` → the page's `reconcile` (members.js: "only the creator makes the tree"), for a space made A MOMENT
/// AGO: no key operation anywhere yet, no feed of them — the OWNER's node makes the tree alone (`decide::create`), every
/// page closed. (Before 3b its round said `not-migrated` for a read of no operation and made nothing: the page did.)
/// CONTROL (`NO_CREATE`): no tree.
#[test]
fn g2c3b_a_new_space_s_owner_node_makes_its_tree_with_every_page_closed() {
    let run = |off: bool| {
        let mut w = world_of(&[], &[], false);
        let cred = identity::credential(&w.owner.did, &w.member, &w.owner.mls_pub, &craftworks_account::owner_seed(&w.owner.entropy).unwrap());
        w.owner.publish_member(&mut w.net, &[cred]);
        if off {
            with_switch(&crate::decide::NO_CREATE, || w.run());
        } else {
            w.run();
        }
        let name = table::table_name(&SPACE, "pub-keyops");
        let mut o = data::Open::new(TAIL, &w.member, &name);
        o.public = true;
        let ops = if w.net.st.contains_key(&o.id_bytes()) { owner_ops(&w) } else { Vec::new() };
        (!ops.is_empty() && merged(&w.owner, &ops).placed(), w.said())
    };
    let (made, said) = run(false);
    assert!(made, "the owner's node makes the new space's tree: {said:?}");
    let (made, said) = run(true);
    assert!(!made, "control (`NO_CREATE`): no tree: {said:?}");
}
