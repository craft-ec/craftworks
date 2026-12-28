//! The door to BeeKEM: each property with its control.
use super::*;
use rand::{rngs::StdRng, SeedableRng};
use std::collections::{BTreeMap, BTreeSet};

const SPACE: [u8; 32] = [0x5a; 32];

/// The list, as a test sets it: member id → account, listed accounts, acts → (add?, target).
#[derive(Default)]
struct List {
    accounts: BTreeMap<[u8; 32], String>,
    leaves: BTreeMap<[u8; 32], [u8; 32]>,
    listed: BTreeSet<String>,
    acts: BTreeMap<[u8; 32], (bool, [u8; 32])>,
    creator: Option<String>,
}
impl List {
    fn act(&mut self, h: [u8; 32], mv: (bool, [u8; 32])) {
        self.acts.insert(h, mv);
    }
}
impl Check for List {
    /// As the real list: listed, or let in by an act on record.
    fn ever_in(&self, did: &str) -> bool {
        self.listed.contains(did) || self.acts.values().any(|(i, t)| *i && self.accounts.get(t).is_some_and(|d| d == did))
    }
    fn account_of(&self, member: &[u8; 32]) -> Option<String> {
        self.accounts.get(member).cloned()
    }
    fn listed(&self, did: &str) -> bool {
        self.listed.contains(did)
    }
    /// As the real list: an act names an ACCOUNT — any of its members (a replaced one's successor too) it lets in.
    fn allows(&self, act: &[u8; 32], add: bool, target: &[u8; 32]) -> bool {
        self.acts.get(act).is_some_and(|(i, t)| *i == add && (t == target || self.accounts.get(t).is_some_and(|d| self.accounts.get(target) == Some(d))))
    }
    fn creator(&self) -> Option<String> {
        self.creator.clone()
    }
    fn root_maker(&self) -> Option<String> {
        self.creator.clone()
    }
    fn leaf_of(&self, member: &[u8; 32]) -> Option<[u8; 32]> {
        self.leaves.get(member).copied()
    }
}

fn account(n: u8) -> Account {
    Account::of(&[n; 32])
}
fn id(a: &Account) -> [u8; 32] {
    a.id.0.to_bytes()
}
/// Each account's published leaf (its first: what a card names), keyed by its member id.
fn lv(of: &[&Account]) -> BTreeMap<[u8; 32], [u8; 32]> {
    of.iter().map(|a| (id(a), a.leaf_key().to_bytes())).collect()
}
/// The act letting an account in (each listed one has its own, as the real roster's `member`/`join` acts).
fn act_in(a: &Account) -> [u8; 32] {
    let mut x = id(a);
    x[31] ^= 0xAC;
    x
}
fn list(of: &[(&Account, &str)]) -> List {
    let mut l = List::default();
    for (a, did) in of {
        l.accounts.insert(id(a), did.to_string());
        l.leaves.insert(id(a), a.leaf_key().to_bytes());
        l.listed.insert(did.to_string());
        l.act(act_in(a), (true, id(a)));
        // (The maker's own placement names no act: allowed for the first member.)
        l.acts.insert([0; 32], (true, id(of[0].0)));
    }
    // (The first listed made the tree.)
    l.creator = of.first().map(|(_, d)| d.to_string());
    l
}
/// NOT WRITTEN FOR (FOUNDATION "WHO RECEIVES IS DECIDED BY THE ONE WHO SEALS"): `honest`, having taken `rogue_op`
/// (admission judges fixed facts only), places `rogue` — and is NOT written with (`writable`: none) until it takes it out
/// (`out_act`) and changes the key; then it is, and `rogue` (the tree as it stood, merging everything after) opens
/// nothing sealed with it. CONTROL: sealed with the tree as it stands while it places the rogue, the rogue reads it —
/// the reason it is not written with.
fn not_written_for(honest: &mut Group, check: &impl Check, rogue_op: &[u8], rogue: &Account, out_act: [u8; 32], seed: u64) {
    let mut rng = StdRng::seed_from_u64(seed);
    assert_eq!(honest.merge(rogue_op, check), Merged::Applied, "taken: admission judges fixed facts only");
    assert!(honest.members().contains(&id(rogue)), "the rogue placed");
    // (A key change made as it stands: a CURRENT generation exists — the precondition that makes `writable` decide.)
    let (rot0, _) = honest.rotate(&mut rng).unwrap();
    assert!(honest.current_now().is_some(), "a current generation exists");
    assert!(honest.writable(check).is_none(), "placing one the list puts out: not written with");
    let mut seen = Group::load(&honest.save().unwrap(), rogue.clone()).unwrap();
    // CONTROL: written with as it stands — the rogue would read it.
    let (leak, op) = Group::load(&honest.save().unwrap(), honest.account.clone()).unwrap().seal([9; 32], b"as it stands", &mut rng).unwrap();
    let mut seen_c = Group::load(&seen.save().unwrap(), rogue.clone()).unwrap();
    for o in [Some(rot0), op].into_iter().flatten() {
        seen_c.merge(&o, check);
    }
    assert_eq!(seen_c.open(&leak).as_deref().ok(), Some(&b"as it stands"[..]), "control: a tree placing the rogue, written with, reaches it");
    // TAKEN OUT, the key changed: written with again — the rogue opens nothing.
    let out = honest.remove_member(&id(rogue), &out_act).unwrap().expect("its removal");
    let (rot, _) = honest.rotate(&mut rng).unwrap();
    let (n, _) = honest.writable(check).expect("clean: written with");
    let (sealed, op) = honest.seal([8; 32], b"after", &mut rng).unwrap();
    assert!(honest.current_now().is_some_and(|(m, _)| m == n), "sealed with the writable generation");
    for o in [Some(out), Some(rot), op].into_iter().flatten() {
        seen.merge(&o, check);
    }
    assert!(seen.open(&sealed).is_err(), "the rogue opens nothing written after");
}
fn merge_all(g: &mut Group, ops: &[Vec<u8>], l: &impl Check) {
    for op in ops {
        assert_eq!(g.merge(op, l), Merged::Applied);
    }
}

#[test]
fn a_member_added_reads_and_writes_with_the_maker() {
    let mut rng = StdRng::seed_from_u64(1);
    let (a, b) = (account(1), account(2));
    let mut l = list(&[(&a, "did:a"), (&b, "did:b")]);
    l.act([7; 32], (true, id(&b)));
    let (mut ga, first) = Group::create(&SPACE, a.clone()).unwrap();
    let add = ga.add_member(&id(&b), &b.leaf_key(), &[7; 32]).unwrap().unwrap();
    let (rot, _) = ga.rotate(&mut rng).unwrap();
    let mut gb = Group::empty(&SPACE, b.clone());
    merge_all(&mut gb, &[first, add, rot], &l);
    assert!(gb.placed());
    let (sealed, op) = ga.seal([1; 32], b"hello b", &mut rng).unwrap();
    if let Some(op) = op {
        assert_eq!(gb.merge(&op, &l), Merged::Applied);
    }
    assert_eq!(gb.open(&sealed).unwrap(), b"hello b");
    let (back, op) = gb.seal([2; 32], b"hello a", &mut rng).unwrap();
    if let Some(op) = op {
        assert_eq!(ga.merge(&op, &l), Merged::Applied);
    }
    assert_eq!(ga.open(&back).unwrap(), b"hello a");
}

#[test]
fn our_check_refuses_an_outsiders_operation_and_an_add_of_an_unlisted_account() {
    let (a, b, x) = (account(1), account(2), account(9));
    let l = list(&[(&a, "did:a"), (&b, "did:b")]);
    let (mut ga, first) = Group::create(&SPACE, a.clone()).unwrap();
    // X (no listed account publishes its id) holds the operations and adds itself.
    let mut gx = Group::empty(&SPACE, x.clone());
    gx.merge(&first, &l);
    let evil = gx.add_member(&id(&x), &x.leaf_key(), &[7; 32]).unwrap().unwrap();
    assert!(matches!(ga.merge(&evil, &l), Merged::Refused(_)), "an outsider's operation");
    // A (listed) adds C, whose card is known but whom the list does not name: refused, whatever act it names; control —
    // C listed: taken (K7: an add of a listed account needs no act).
    let c = account(3);
    let mut unlisted = list(&[(&a, "did:a"), (&b, "did:b")]);
    unlisted.accounts.insert(id(&c), "did:c".into());
    let mut ga2 = Group::empty(&SPACE, a.clone());
    ga2.merge(&first, &unlisted);
    let add_c = ga.add_member(&id(&c), &c.leaf_key(), &act_in(&c)).unwrap().unwrap();
    assert!(matches!(ga2.merge(&add_c, &unlisted), Merged::Refused(_)), "an add of an account not listed");
    let listed = list(&[(&a, "did:a"), (&b, "did:b"), (&c, "did:c")]);
    let mut ga3 = Group::empty(&SPACE, a.clone());
    ga3.merge(&first, &listed);
    assert_eq!(ga3.merge(&add_c, &listed), Merged::Applied, "control: listed, taken");
}

#[test]
fn reconcile_places_the_list_and_takes_out_whom_an_act_put_out() {
    let (a, b, c) = (account(1), account(2), account(3));
    let cards: Vec<Card> = [(&a, "did:a"), (&b, "did:b"), (&c, "did:c")].iter().map(|(p, d)| (d.to_string(), id(p), *p.leaf_key().as_bytes())).collect();
    let (mut ga, _) = Group::create(&SPACE, a.clone()).unwrap();
    let mut listed: Vec<&str> = vec!["did:a", "did:b", "did:c"];
    let r = ga.reconcile(&cards, &|d| listed.contains(&d), &Default::default(), &Default::default(), [5; 32]);
    assert_eq!((r.added.len(), r.removed.len(), r.ops.len()), (2, 0, 3), "B and C added, one key change: {:?}", r.not);
    assert_eq!(ga.members().len(), 3);
    // Again: nothing to do, nothing sent.
    assert!(ga.reconcile(&cards, &|d| listed.contains(&d), &Default::default(), &Default::default(), [6; 32]).ops.is_empty(), "the list placed: nothing");
    // C off the list: without the act putting it out, left (nothing decided); with it, removed.
    listed.retain(|d| *d != "did:c");
    assert!(ga.reconcile(&cards, &|d| listed.contains(&d), &Default::default(), &Default::default(), [7; 32]).removed.is_empty(), "control: no act, not removed");
    let outs = std::collections::BTreeMap::from([("did:c".to_string(), [4u8; 32])]);
    let r = ga.reconcile(&cards, &|d| listed.contains(&d), &Default::default(), &outs, [8; 32]);
    assert_eq!(r.removed, vec!["did:c".to_string()]);
    assert_eq!(ga.members().len(), 2);
}

#[test]
fn an_operation_ahead_of_its_predecessors_waits() {
    let (a, b) = (account(1), account(2));
    let mut l = list(&[(&a, "did:a"), (&b, "did:b")]);
    l.act([7; 32], (true, id(&b)));
    let (mut ga, first) = Group::create(&SPACE, a.clone()).unwrap();
    let add = ga.add_member(&id(&b), &b.leaf_key(), &[7; 32]).unwrap().unwrap();
    let mut gb = Group::empty(&SPACE, b);
    assert_eq!(gb.merge(&add, &l), Merged::Waiting, "its predecessor not held");
    assert_eq!(gb.merge(&first, &l), Merged::Applied);
    assert_eq!(gb.merge(&add, &l), Merged::Applied, "offered again: taken");
}

#[test]
fn a_removed_member_cannot_open_what_is_sealed_after() {
    let mut rng = StdRng::seed_from_u64(2);
    let (a, b) = (account(1), account(2));
    let mut l = list(&[(&a, "did:a"), (&b, "did:b")]);
    l.act([7; 32], (true, id(&b)));
    l.act([6; 32], (false, id(&b)));
    let (mut ga, first) = Group::create(&SPACE, a.clone()).unwrap();
    let add = ga.add_member(&id(&b), &b.leaf_key(), &[7; 32]).unwrap().unwrap();
    let (rot, _) = ga.rotate(&mut rng).unwrap();
    let mut gb = Group::empty(&SPACE, b.clone());
    merge_all(&mut gb, &[first, add, rot], &l);
    let remove = ga.remove_member(&id(&b), &[6; 32]).unwrap().unwrap();
    let (rot2, _) = ga.rotate(&mut rng).unwrap();
    let (sealed, _) = ga.seal([3; 32], b"after", &mut rng).unwrap();
    gb.merge(&remove, &l);
    gb.merge(&rot2, &l);
    assert!(gb.open(&sealed).is_err(), "removed: cannot open");
    // Control: a member still in (a second device of A) opens it.
    let mut ga_copy = Group::load(&ga.save().unwrap(), a).unwrap();
    assert_eq!(ga_copy.open(&sealed).unwrap(), b"after");
}

#[test]
fn an_accounts_devices_are_one_member_and_derive_each_others_new_leaf() {
    let mut rng = StdRng::seed_from_u64(3);
    let (a, b) = (account(1), account(2));
    assert_eq!(id(&Account::of(&[2; 32])), id(&b), "every device of an account derives the same member");
    let mut l = list(&[(&a, "did:a"), (&b, "did:b")]);
    l.act([7; 32], (true, id(&b)));
    let (mut ga, first) = Group::create(&SPACE, a.clone()).unwrap();
    let add = ga.add_member(&id(&b), &b.leaf_key(), &[7; 32]).unwrap().unwrap();
    let (rot, _) = ga.rotate(&mut rng).unwrap();
    let ops = [first, add, rot];
    let (mut b1, mut b2) = (Group::empty(&SPACE, b.clone()), Group::empty(&SPACE, b.clone()));
    merge_all(&mut b1, &ops, &l);
    merge_all(&mut b2, &ops, &l);
    // Device 1 (or the account's node) changes B's leaf; A seals after it.
    let (brot, _) = b1.rotate(&mut rng).unwrap();
    ga.merge(&brot, &l);
    let (sealed, op) = ga.seal([4; 32], b"to b", &mut rng).unwrap();
    let after: Vec<Vec<u8>> = op.into_iter().collect();
    // Control: device 2 WITHOUT that change cannot open what is sealed after it.
    let mut b2_before = Group::load(&b2.save().unwrap(), b.clone()).unwrap();
    for o in &after {
        b2_before.merge(o, &l);
    }
    assert!(b2_before.open(&sealed).is_err(), "control: without the change, device 2 cannot read");
    // Merging it, device 2 DERIVES the new leaf secret (nothing handed over) and reads.
    for g in [&mut b1, &mut b2] {
        g.merge(&brot, &l);
        for o in &after {
            g.merge(o, &l);
        }
    }
    assert_eq!(b1.open(&sealed).unwrap(), b"to b");
    assert_eq!(b2.open(&sealed).unwrap(), b"to b", "device 2 derives the account's new leaf and reads");
    // And ANOTHER account's device merging the same change derives nothing of B's: control on the derivation.
    let c = account(3);
    l.accounts.insert(id(&c), "did:c".into());
    let mut gc = Group::empty(&SPACE, c);
    for o in ops.iter().chain([&brot]).chain(after.iter()) {
        gc.merge(o, &l);
    }
    assert!(gc.open(&sealed).is_err(), "control: an account not in the group derives nothing");
}

#[test]
fn a_group_saved_and_loaded_is_the_same() {
    let mut rng = StdRng::seed_from_u64(4);
    let a = account(1);
    let (mut ga, _) = Group::create(&SPACE, a.clone()).unwrap();
    let (sealed, _) = ga.seal([5; 32], b"kept", &mut rng).unwrap();
    let mut again = Group::load(&ga.save().unwrap(), a).unwrap();
    assert_eq!(again.open(&sealed).unwrap(), b"kept");
}

#[test]
fn generations_agree_reach_history_and_end_at_a_removal() {
    let mut rng = StdRng::seed_from_u64(9);
    let (a, b, c) = (account(1), account(2), account(3));
    let mut l = list(&[(&a, "did:a"), (&b, "did:b"), (&c, "did:c")]);
    l.act([7; 32], (true, id(&b)));
    l.act([8; 32], (true, id(&c)));
    l.act([6; 32], (false, id(&b)));
    let (mut ga, first) = Group::create(&SPACE, a.clone()).unwrap();
    let add_b = ga.add_member(&id(&b), &b.leaf_key(), &[7; 32]).unwrap().unwrap();
    let (rot1, _) = ga.rotate(&mut rng).unwrap();
    let mut gb = Group::empty(&SPACE, b.clone());
    merge_all(&mut gb, &[first.clone(), add_b.clone(), rot1.clone()], &l);
    // THE SAME GENERATION, number and secret, for every member.
    let (na, ka, op) = ga.current(&mut rng).unwrap();
    assert!(op.is_none(), "a single head: no key change needed");
    let (nb, kb, _) = gb.current(&mut rng).unwrap();
    assert_eq!((na, ka), (nb, kb), "A and B write with one generation");
    // A NEWCOMER (C, added later) reaches the earlier generation too (history); control: before its add, it reaches none.
    let add_c = ga.add_member(&id(&c), &c.leaf_key(), &[8; 32]).unwrap().unwrap();
    let (rot2, _) = ga.rotate(&mut rng).unwrap();
    let mut gc = Group::empty(&SPACE, c.clone());
    merge_all(&mut gc, &[first.clone(), add_b.clone(), rot1.clone()], &l);
    assert!(gc.generations().is_empty(), "control: not added yet, nothing reached");
    merge_all(&mut gc, &[add_c, rot2.clone()], &l);
    assert!(gc.generations().iter().any(|(n, k)| (*n, *k) == (na, ka)), "C reaches the generation from before its add");
    // B REMOVED, A rotates: B does not reach the new generation; control — C does.
    gb.merge(&rot2, &l);
    let remove = ga.remove_member(&id(&b), &[6; 32]).unwrap().unwrap();
    let (rot3, _) = ga.rotate(&mut rng).unwrap();
    let (n_after, k_after, _) = ga.current(&mut rng).unwrap();
    for g in [&mut gb, &mut gc] {
        g.merge(&remove, &l);
        g.merge(&rot3, &l);
    }
    assert!(!gb.generations().iter().any(|(n, _)| *n == n_after), "removed: the generation after is not reached");
    assert!(gc.generations().contains(&(n_after, k_after)), "control: a member still in reaches it");
}

#[test]
fn a_later_generation_has_a_higher_number() {
    let mut rng = StdRng::seed_from_u64(11);
    let a = account(1);
    let (mut ga, _) = Group::create(&SPACE, a).unwrap();
    let mut last = 0;
    for _ in 0..5 {
        ga.rotate(&mut rng).unwrap();
        let (n, _, _) = ga.current(&mut rng).unwrap();
        assert!(n > last, "the newest is the highest: {n} after {last}");
        last = n;
    }
}

/// MEASURED (10-18, the v401 delegate's budget): what a node round does for one space — the tree rebuilt from every
/// operation (`Group::empty` + merge all), then every generation derived — at sizes of the live spaces.
#[test]
#[ignore]
fn cost_of_a_rebuild_round() {
    use std::time::Instant;
    for &(n, rounds) in &[(10usize, 3usize), (30, 3), (60, 3), (60, 10)] {
        let mut rng = StdRng::seed_from_u64(n as u64);
        let people: Vec<Account> = (0..n).map(|i| account(i as u8 + 1)).collect();
        let mut l = List::default();
        for (i, p) in people.iter().enumerate() {
            l.accounts.insert(id(p), format!("did:{i}"));
            l.listed.insert(format!("did:{i}"));
        }
        let (mut g0, first) = Group::create(&SPACE, people[0].clone()).unwrap();
        let mut ops = vec![first];
        for p in &people[1..] {
            ops.push(g0.add_member(&id(p), &p.leaf_key(), &act_in(&p)).unwrap().unwrap());
        }
        // Rotations by members in turn (each reconcile on a page makes one).
        let mut reps: Vec<Group> = people.iter().map(|p| Group::empty(&SPACE, p.clone())).collect();
        for _ in 0..rounds {
            for (i, r) in reps.iter_mut().enumerate().take(n.min(8)) {
                for op in &ops {
                    r.merge(op, &l);
                }
                if r.placed() {
                    ops.push(r.rotate(&mut rng).unwrap().0);
                }
                let _ = i;
            }
        }
        let t = Instant::now();
        let mut g = Group::empty(&SPACE, people[0].clone());
        let mut pending = ops.clone();
        for _ in 0..64 {
            let before = pending.len();
            pending.retain(|op| g.merge(op, &l) == Merged::Waiting);
            if pending.is_empty() || pending.len() == before {
                break;
            }
        }
        let merged = t.elapsed();
        let gens = g.generations().len();
        let total = t.elapsed();
        println!("{n} members, {} ops: rebuild {:?}, + {gens} generations {:?} (native)", ops.len(), merged, total);
    }
}

/// 10-19, live: TWO TREES in one space — a listed member's page made one (it read no operations yet) while the owner's
/// made another; the owner's operations waited forever on a root that lost, and nobody was ever added. Only the
/// space's CREATOR (its owner) makes the root: another member's root is refused by every reader, the owner's tree is
/// the one every reader holds, and the owner adds the other maker into it. Control: with the other maker as creator,
/// the owner's root is the one refused — the rule decides, not the order the operations arrive in.
#[test]
fn only_the_creators_root_is_taken_two_makers_one_tree() {
    let mut rng = StdRng::seed_from_u64(9);
    let (owner, member, reader) = (account(11), account(12), account(13));
    let l = list(&[(&owner, "did:owner"), (&member, "did:member"), (&reader, "did:reader")]);
    // Both make a tree, each seeing none.
    let (mut go, owners_root) = Group::create(&SPACE, owner.clone()).unwrap();
    let (_gm, members_root) = Group::create_by(&SPACE, member.clone(), &[0; 32]).unwrap();
    // The member's root arrives FIRST at the reader.
    let mut gr = Group::empty(&SPACE, reader.clone());
    assert!(matches!(gr.merge(&members_root, &l), Merged::Refused(ref w) if w.contains("not the space's creator")), "the member's root refused");
    assert_eq!(gr.merge(&owners_root, &l), Merged::Applied, "the owner's root taken");
    // The owner adds both; every reader is on the owner's tree.
    let add_m = go.add_member(&id(&member), &member.leaf_key(), &act_in(&member)).unwrap().unwrap();
    let add_r = go.add_member(&id(&reader), &reader.leaf_key(), &act_in(&reader)).unwrap().unwrap();
    let (rot, _) = go.rotate(&mut rng).unwrap();
    for op in [&add_m, &add_r, &rot] {
        assert_eq!(gr.merge(op, &l), Merged::Applied);
    }
    assert!(gr.placed(), "the reader is placed in the owner's tree");
    let mut gm2 = Group::empty(&SPACE, member.clone());
    assert!(matches!(gm2.merge(&members_root, &l), Merged::Refused(_)), "the member's own page refuses its root too");
    for op in [&owners_root, &add_m, &add_r, &rot] {
        assert_eq!(gm2.merge(op, &l), Merged::Applied);
    }
    assert!(gm2.placed(), "the other maker is placed in the owner's tree");
    assert_eq!(gr.current_now().map(|x| x.0), gm2.current_now().map(|x| x.0), "one tree: the same generation for both");

    // CONTROL: the member as creator — the owner's root is the one refused.
    let mut lc = list(&[(&member, "did:member"), (&owner, "did:owner"), (&reader, "did:reader")]);
    lc.creator = Some("did:member".into());
    let mut gc = Group::empty(&SPACE, reader.clone());
    assert!(matches!(gc.merge(&owners_root, &lc), Merged::Refused(_)), "control: the owner's root refused when it is not the creator");
    assert_eq!(gc.merge(&members_root, &lc), Merged::Applied);
}

/// OUR CHECK FROM THE LIST (`ListCheck`, page and node): an add allowed by the act that names the member's account; the
/// owner's own placement by no act; the creator the owner (else the lowest listed); a refusal kept with what it saw.
#[test]
fn list_check_allows_by_the_act_and_keeps_what_a_refusal_saw() {
    let (a, b) = ([1u8; 32], [2u8; 32]);
    let mut l = ListCheck { owner: "did:o".into(), listed: vec!["did:b".into()], ..ListCheck::default() };
    l.by_member.insert(a, "did:o".into());
    l.by_member.insert(b, "did:b".into());
    l.acts.insert([7; 32], (true, "did:b".into()));
    assert!(l.allows(&[7; 32], true, &b), "the act letting B in");
    assert!(!l.allows(&[7; 32], false, &b), "not a removal");
    assert!(l.allows(&[0; 32], true, &a), "the owner's own placement, by no act");
    assert!(!l.allows(&[0; 32], true, &b), "nobody else's");
    assert_eq!(l.misses.borrow().len(), 2);
    assert_eq!(l.creator().as_deref(), Some("did:o"));
    assert_eq!(ListCheck { listed: vec!["did:z".into(), "did:c".into()], ..ListCheck::default() }.creator().as_deref(), Some("did:c"));
}

/// #68 THE BINDING TRAVELS WITH THE ADD: B was added, then B's card dropped its member. A FRESH reader's check names
/// the owner only — B's add waits (control). Bound by its adder's row (`ListCheck::bind`, verified upstream against
/// B's key log), the same fresh merge admits it and B is placed; a binding from a data key the log named before makes
/// B a replaced member (never in now). A card read wins over a binding.
#[test]
fn an_add_bound_by_its_adder_is_judged_when_the_card_no_longer_names_the_member() {
    let (o, b, r) = (account(1), account(2), account(3));
    let (mut go, root) = Group::create(&SPACE, o.clone()).unwrap();
    let add = go.add_member(&id(&b), &b.leaf_key(), &[7; 32]).unwrap().unwrap();
    // (A fresh reader: B's card names no member any more — only the owner's card does.)
    let fresh = || {
        let mut l = ListCheck { owner: "did:o".into(), listed: vec!["did:o".into()], ..ListCheck::default() };
        l.by_member.insert(id(&o), "did:o".into());
        l.leaves.insert(id(&o), o.leaf_key().to_bytes());
        l.acts.insert([7; 32], (true, "did:b".into()));
        l
    };
    let mut g0 = Group::empty(&SPACE, r.clone());
    assert_eq!(g0.merge_all(&[root.clone(), add.clone()], &fresh()).waiting, 1, "control: unbound, B's add waits");
    let mut l = fresh();
    l.bind("did:b", id(&b), b.leaf_key().to_bytes(), true);
    let mut g1 = Group::empty(&SPACE, r.clone());
    let m = g1.merge_all(&[root.clone(), add.clone()], &l);
    assert_eq!((m.waiting, m.refused.len()), (0, 0), "bound by its add: judged");
    assert!(g1.members().contains(&id(&b)), "B placed");
    assert!(!l.in_now(&id(&b)), "kicked: not in now");
    // (Bound by a data key the log named BEFORE: a member its account replaced.)
    let mut lr = fresh();
    lr.bind("did:b", id(&b), b.leaf_key().to_bytes(), false);
    assert!(lr.superseded(&id(&b)));
    // (A card read wins.)
    let mut lc = fresh();
    lc.by_member.insert(id(&b), "did:card".into());
    lc.bind("did:b", id(&b), [9; 32], true);
    assert_eq!((lc.account_of(&id(&b)).as_deref(), lc.leaf_of(&id(&b))), (Some("did:card"), None), "the card's, the binding not taken");
}

/// #68 THE BINDINGS A MERGER OWES (`bindings_owed`, page and node): B ENTERED BY ITSELF (its own add, its own binding
/// in its own feed — which it can rewrite once kicked); C was added by the owner (its binding the owner's). Another
/// member merging owes B's binding in ITS feed although B's own is visible, and C's only while none is visible; never
/// its own; never one it wrote already. The self-entry, card dropped after, is then judged by a FRESH check from that
/// other member's binding alone (B's own removed — `ListCheck::bind` is what each row verified becomes).
#[test]
fn a_member_that_entered_by_itself_is_bound_by_another_members_feed_too() {
    let (o, b, c, r) = (account(1), account(2), account(4), account(3));
    let chk = AccountCheck { ever: vec![], current: vec![id(&o), id(&b), id(&c), id(&r)], writers: vec![id(&o)], leaves: lv(&[&o, &b, &c, &r]) };
    let (mut go, root) = Group::create(&SPACE, o.clone()).unwrap();
    let add_c = go.add_member(&id(&c), &c.leaf_key(), &[0; 32]).unwrap().unwrap();
    let mut gb = Group::empty(&SPACE, b.clone());
    gb.merge(&root, &chk);
    // (Naming the act that let B in, as a page's self-entry does.)
    let self_add = gb.add_member(&id(&b), &b.leaf_key(), &[7; 32]).unwrap().unwrap();
    assert_eq!(add_of(&self_add), Some((id(&b), id(&b))), "B's add is its own");
    let ops = vec![root.clone(), add_c.clone(), self_add.clone()];
    // R merges every operation: B and C placed.
    let mut gr = Group::empty(&SPACE, r.clone());
    gr.merge_all(&ops, &chk);
    let placed = gr.members();
    assert!(placed.contains(&id(&b)) && placed.contains(&id(&c)));
    let owed = |visible: &[[u8; 32]], mine: &[[u8; 32]], me: [u8; 32]| bindings_owed(&ops, &placed, &me, &|m| visible.contains(m), &|m| mine.contains(m));
    // (The ROOT is its creator's own add: the owner is bound as one that entered by itself.)
    assert_eq!(owed(&[], &[], id(&r)), vec![id(&o), id(&c), id(&b)], "none visible: all three");
    assert_eq!(owed(&[id(&o), id(&b), id(&c)], &[id(&o)], id(&r)), vec![id(&b)], "B's own visible: still owed (B entered by itself); C's: not");
    assert_eq!(owed(&[id(&o), id(&b), id(&c)], &[id(&o), id(&b)], id(&r)), Vec::<[u8; 32]>::new(), "written already: never again");
    assert!(!owed(&[], &[], id(&b)).contains(&id(&b)), "never its own");
    // THE SELF-ENTRY JUDGED FRESH from R's binding of B (B's own feed rewritten without it; B's card naming none).
    let fresh = || {
        let mut l = ListCheck { owner: "did:o".into(), listed: vec!["did:o".into(), "did:r".into()], ..ListCheck::default() };
        for (a, d) in [(&o, "did:o"), (&r, "did:r"), (&c, "did:c")] {
            l.by_member.insert(id(a), d.into());
            l.leaves.insert(id(a), a.leaf_key().to_bytes());
        }
        l.acts.insert([7; 32], (true, "did:b".into()));
        l
    };
    let mut lb = fresh();
    lb.bind("did:b", id(&b), b.leaf_key().to_bytes(), true);
    let mut gf = Group::empty(&SPACE, r.clone());
    let m = gf.merge_all(&[root.clone(), self_add.clone()], &lb);
    assert_eq!((m.waiting, m.refused.len()), (0, 0), "B's self-entry judged from R's binding: {m:?}");
    assert!(gf.members().contains(&id(&b)));
    // CONTROL: no binding left at all — B's self-entry is not judged (its signer, B, is nobody's here): B not placed.
    let mut gc = Group::empty(&SPACE, r.clone());
    let mc = gc.merge_all(&[root, self_add], &fresh());
    assert!(!gc.members().contains(&id(&b)) && mc.waiting + mc.refused.len() == 1, "control: unbound, not taken: {mc:?}");
}

#[test]
fn a_held_operation_no_feed_holds_is_handed_back_and_places_the_member() {
    let (a, b) = (account(1), account(2));
    let mut l = list(&[(&a, "did:a"), (&b, "did:b")]);
    l.act([7; 32], (true, id(&b)));
    let (mut ga, root) = Group::create(&SPACE, a.clone()).unwrap();
    let add = ga.add_member(&id(&b), &b.leaf_key(), &[7; 32]).unwrap().unwrap();
    // THE NETWORK lost the root: only the add is published — B waits on it forever.
    let mut gb = Group::empty(&SPACE, b.clone());
    assert_eq!(gb.merge_all(&[add.clone()], &l).waiting, 1);
    // The maker's tree holds it: handed back (control — published whole, nothing is).
    let back = ga.unpublished(&[add.clone()], &l);
    assert_eq!(back, vec![root.clone()]);
    assert!(ga.unpublished(&[root.clone(), add.clone()], &l).is_empty());
    let all: Vec<Vec<u8>> = back.into_iter().chain([add]).collect();
    assert_eq!(gb.merge_all(&all, &l).waiting, 0);
    assert!(gb.placed());
    // An operation our check refuses is never handed back: the root's maker taken off the list.
    let mut off = list(&[(&b, "did:b")]);
    off.accounts.insert(id(&a), "did:a".into());
    assert!(ga.unpublished(&[], &off).is_empty());
}


/// K8.5 THE ACCOUNT's CHECK: the account's tree's members are its devices, the devices list its word. A current device
/// is added and reads; a device not current is refused; one no longer current is taken out and does not read what is
/// sealed after; the root is the lowest current device that wrote. Each with its control.
#[test]
fn the_accounts_tree_follows_its_devices_list() {
    let mut rng = StdRng::seed_from_u64(9);
    let (d1, d2, d3) = (account(0x31), account(0x32), account(0x33));
    let mut chk = AccountCheck { ever: vec![], current: vec![id(&d1), id(&d2)], writers: vec![id(&d1)], leaves: lv(&[&d1, &d2]) };
    // The ROOT: d1, current and a writer.
    let (mut g1, root) = Group::create(&SPACE, d1.clone()).unwrap();
    let mut g2 = Group::empty(&SPACE, d2.clone());
    assert_eq!(g2.merge(&root, &chk), Merged::Applied, "d1's root taken");
    // CONTROL: the same root, d1 not a writer and d2 the only one — refused (one maker).
    let other = AccountCheck { ever: vec![], current: vec![id(&d1), id(&d2)], writers: vec![id(&d2)], leaves: lv(&[&d1, &d2]) };
    assert!(matches!(Group::empty(&SPACE, d3.clone()).merge(&root, &other), Merged::Refused(_)), "not the creator's root");
    // A CURRENT device added: placed, reads what d1 seals.
    let add = g1.add_member(&id(&d2), &d2.leaf_key(), &[0; 32]).unwrap().expect("an add");
    assert_eq!(g2.merge(&add, &chk), Merged::Applied);
    assert!(g2.placed(), "d2 placed");
    let (sealed, op) = g1.seal([1; 32], b"the account's row", &mut rng).unwrap();
    if let Some(op) = op {
        g2.merge(&op, &chk);
    }
    assert_eq!(g2.open(&sealed).unwrap(), b"the account's row");
    // A device NOT current: its add refused.
    // (Made on a copy of d1's tree: d1 itself goes on without it.)
    let add3 = Group::load(&g1.save().unwrap(), d1.clone()).unwrap().add_member(&id(&d3), &d3.leaf_key(), &[0; 32]).unwrap().expect("an add");
    assert!(matches!(g2.merge(&add3, &chk), Merged::Refused(_)), "d3 is not a current device");
    // CONTROL: d3 current — the same add taken.
    let with3 = AccountCheck { ever: vec![], current: vec![id(&d1), id(&d2), id(&d3)], writers: vec![id(&d1)], leaves: lv(&[&d1, &d2, &d3]) };
    assert_eq!(Group::load(&g2.save().unwrap(), d2.clone()).unwrap().merge(&add3, &with3), Merged::Applied);
    // d2 REMOVED (the key log rotated, d2 not credentialed again): taken out; reads nothing sealed after.
    chk.current = vec![id(&d1)];
    let out = g1.remove_member(&id(&d2), &[0; 32]).unwrap().expect("a removal");
    // CONTROL: d2 still current — the removal refused.
    let still = AccountCheck { ever: vec![], current: vec![id(&d1), id(&d2)], writers: vec![id(&d1)], leaves: lv(&[&d1, &d2]) };
    assert!(matches!(Group::load(&g2.save().unwrap(), d2.clone()).unwrap().merge(&out, &still), Merged::Refused(_)), "a current device is not taken out");
    assert_eq!(g2.merge(&out, &chk), Merged::Applied);
    let (after, op) = g1.seal([2; 32], b"after the removal", &mut rng).unwrap();
    if let Some(op) = op {
        let _ = g2.merge(&op, &chk);
    }
    assert!(g2.open(&after).is_err(), "the removed device reads nothing sealed after");
}

/// K8.5 A DEVICE's LEAF is taken only signed by its member: a leaf signed by another member, or changed, is refused.
#[test]
fn a_devices_leaf_is_taken_only_signed_by_it() {
    let (d1, d2) = (account(0x41), account(0x42));
    let (leaf, sig) = d1.signed_leaf();
    assert!(leaf_checks(&id(&d1), &leaf, &sig), "its own, signed");
    assert_eq!(leaf, d1.leaf_key().to_bytes(), "the leaf an add encrypts to");
    // CONTROLS: another member's signature; a changed leaf.
    let (_, other) = d2.signed_leaf();
    assert!(!leaf_checks(&id(&d1), &leaf, &other), "signed by another member");
    let mut changed = leaf;
    changed[0] ^= 1;
    assert!(!leaf_checks(&id(&d1), &changed, &sig), "a leaf put in its place");
}

/// K8.5 A REMOVED DEVICE's HISTORY STILL COUNTS: d1 made the root and added d2; d1 is removed (no longer current, but
/// ever the account's) — a fresh tree of d2 still takes the root and the add, and d2 takes d1 out. Control: judged by
/// the current list alone, the root is refused (what fx/fy showed 10-26).
#[test]
fn a_removed_devices_history_still_counts() {
    let (d1, d2) = (account(0x61), account(0x62));
    let both = AccountCheck { current: vec![id(&d1), id(&d2)], ever: vec![id(&d1), id(&d2)], writers: vec![id(&d1)], leaves: lv(&[&d1, &d2]) };
    let (mut g1, root) = Group::create(&SPACE, d1.clone()).unwrap();
    let add = g1.add_member(&id(&d2), &d2.leaf_key(), &[0; 32]).unwrap().expect("an add");
    // d1 REMOVED: d2 alone current.
    let after = AccountCheck { current: vec![id(&d2)], ever: vec![id(&d1), id(&d2)], writers: vec![id(&d1)], leaves: lv(&[&d2, &d1]) };
    // (d2 merged them while d1 was current.)
    let mut g2 = Group::empty(&SPACE, d2.clone());
    assert_eq!(g2.merge(&root, &both), Merged::Applied, "the root");
    assert_eq!(g2.merge(&add, &both), Merged::Applied, "its add of d2");
    assert!(g2.placed());
    let out = g2.remove_member(&id(&d1), &[0; 32]).unwrap().expect("a removal");
    assert_eq!(Group::load(&g2.save().unwrap(), d2.clone()).unwrap().merge(&out, &after), Merged::Applied, "d2 takes d1 out");
    // A FRESH MERGE after it: d1's root and add are HISTORY — taken with d1's removal on record.
    let fresh = Group::empty(&SPACE, account(0x3E)).merge_all(&[out.clone(), add.clone(), root.clone()], &after);
    assert!(fresh.refused.is_empty() && fresh.waiting == 0, "a removed device's history, its removal on record: {fresh:?}");
    // …its root alone too, with no removal of it held: history is judged by fixed facts, never by what else is held.
    assert_eq!(Group::empty(&SPACE, account(0x3D)).merge(&root, &after), Merged::Applied, "its root, alone");
    // A REMOVED DEVICE ADDING ITSELF BACK (its own view, its removal merged — 10-28 review C1): taken, and never
    // written for.
    let mut g1b = Group::empty(&SPACE, d1.clone());
    for op in [&root, &add] { let _ = g1b.merge(op, &both); }
    assert_eq!(g1b.merge(&out, &after), Merged::Applied, "its removal, judged after it");
    assert!(!g1b.placed(), "d1, its removal merged, is out");
    let back = g1b.add_member(&id(&d1), &d1.leaf_key(), &[0; 32]).unwrap().expect("its own add");
    let mut g2b = Group::load(&g2.save().unwrap(), d2.clone()).unwrap();
    g2b.merge(&out, &after);
    not_written_for(&mut g2b, &after, &back, &d1, [0; 32], 61);
    // CONTROL: the current list alone — the root refused.
    let current_only = AccountCheck { current: vec![id(&d2)], ever: vec![], writers: vec![id(&d1)], leaves: lv(&[&d2, &d1]) };
    assert!(matches!(Group::empty(&SPACE, d2.clone()).merge(&root, &current_only), Merged::Refused(_)), "judged by now alone");
}


/// K8.6 A DEVICE ENTERS THE ACCOUNT's TREE BY ITSELF (a words login, every placed device gone): current, unplaced, it adds
/// its own leaf and changes the key; the old device's tree takes both, and reads what the new one seals.
#[test]
fn a_current_device_enters_the_accounts_tree_by_itself() {
    let mut rng = StdRng::seed_from_u64(11);
    let (d1, d3) = (account(0x41), account(0x43));
    let chk = AccountCheck { ever: vec![], current: vec![id(&d1), id(&d3)], writers: vec![id(&d1)], leaves: lv(&[&d1, &d3]) };
    let (mut g1, root) = Group::create(&SPACE, d1.clone()).unwrap();
    let mut g3 = Group::empty(&SPACE, d3.clone());
    assert_eq!(g3.merge(&root, &chk), Merged::Applied);
    assert!(!g3.placed(), "control: not placed before");
    let add = g3.add_member(&id(&d3), &d3.leaf_key(), &[0; 32]).unwrap().expect("its own add");
    let (rot, _) = g3.rotate(&mut rng).unwrap();
    assert!(g3.placed(), "placed by itself");
    assert_eq!(g1.merge(&add, &chk), Merged::Applied, "its add taken: it is current");
    assert_eq!(g1.merge(&rot, &chk), Merged::Applied, "its key change taken");
    let (sealed, op) = g3.seal([3; 32], b"written by the new device", &mut rng).unwrap();
    if let Some(op) = op {
        g1.merge(&op, &chk);
    }
    assert_eq!(g1.open(&sealed).unwrap(), b"written by the new device");
    // CONTROL: a device NOT current cannot enter.
    let (d4, not) = (account(0x44), AccountCheck { ever: vec![], current: vec![id(&d1)], writers: vec![id(&d1)], leaves: lv(&[&d1]) });
    let mut g4 = Group::empty(&SPACE, d4.clone());
    g4.merge(&root, &not);
    let add4 = g4.add_member(&id(&d4), &d4.leaf_key(), &[0; 32]).unwrap().expect("an add");
    assert!(matches!(Group::load(&g1.save().unwrap(), d1.clone()).unwrap().merge(&add4, &not), Merged::Refused(_)), "not current: refused");
}

/// K8.6 THE RACE: a placed device adds a device while it enters by itself — two adds of one member, concurrent. Both
/// trees take both, the new device is placed, and each reads what the other seals.
#[test]
fn a_device_added_while_it_enters_by_itself_converges() {
    let mut rng = StdRng::seed_from_u64(12);
    let (d1, d3) = (account(0x51), account(0x53));
    let chk = AccountCheck { ever: vec![], current: vec![id(&d1), id(&d3)], writers: vec![id(&d1)], leaves: lv(&[&d1, &d3]) };
    let (mut g1, root) = Group::create(&SPACE, d1.clone()).unwrap();
    let mut g3 = Group::empty(&SPACE, d3.clone());
    g3.merge(&root, &chk);
    let by1 = g1.add_member(&id(&d3), &d3.leaf_key(), &[0; 32]).unwrap().expect("d1's add");
    let self_add = g3.add_member(&id(&d3), &d3.leaf_key(), &[0; 32]).unwrap().expect("its own add");
    let (rot, _) = g3.rotate(&mut rng).unwrap();
    let a = g1.merge_all(&[self_add.clone(), rot.clone()], &chk);
    let b = g3.merge_all(&[by1.clone()], &chk);
    eprintln!("d1 took {a:?}; d3 took {b:?}; members d1 {} d3 {}", g1.members().len(), g3.members().len());
    assert!(g3.placed());
    let (s3, op3) = g3.seal([4; 32], b"from d3", &mut rng).unwrap();
    if let Some(op) = op3 {
        g1.merge(&op, &chk);
    }
    assert_eq!(g1.open(&s3).unwrap(), b"from d3", "d1 reads d3");
    let (s1, op1) = g1.seal([5; 32], b"from d1", &mut rng).unwrap();
    if let Some(op) = op1 {
        g3.merge(&op, &chk);
    }
    assert_eq!(g3.open(&s1).unwrap(), b"from d1", "d3 reads d1");
}

/// K8.6 KEY OPERATIONS AUTHENTICATED: an operation is taken only SIGNED BY THE MEMBER IT NAMES — the same operation with
/// another member named as its issuer (what a device that can write where we read could forge) is refused. CONTROL: the
/// genuine one merges; and one already held is not judged again.
#[test]
fn an_operation_signed_by_another_than_it_names_is_refused() {
    let (d1, d2) = (account(0x61), account(0x62));
    let chk = AccountCheck { ever: vec![], current: vec![id(&d1), id(&d2)], writers: vec![id(&d1)], leaves: lv(&[&d1, &d2]) };
    let (mut g1, root) = Group::create(&SPACE, d1.clone()).unwrap();
    let add = g1.add_member(&id(&d2), &d2.leaf_key(), &[0; 32]).unwrap().expect("d1's add");
    // FORGED: d1's add, named as d2's.
    let mut forged: Signed<CgkaOperation> = bincode::deserialize(&add).unwrap();
    forged.issuer = ed25519_dalek::VerifyingKey::from_bytes(&id(&d2)).unwrap();
    let forged = bincode::serialize(&forged).unwrap();
    let mut g = Group::empty(&SPACE, account(0x63));
    assert_eq!(g.merge(&root, &chk), Merged::Applied);
    assert!(matches!(g.merge(&forged, &chk), Merged::Refused(w) if w.contains("signature")), "forged: refused");
    // CONTROL: the genuine one merges — and again, held, it is simply taken.
    assert_eq!(g.merge(&add, &chk), Merged::Applied, "genuine: merged");
    assert_eq!(g.merge(&add, &chk), Merged::Applied, "held: taken again without a second judgement");
}

/// A KEY CHANGE IS ITS SIGNER's OWN: one that names another member, or whose path begins at another's leaf, is refused —
/// for good, whoever signed it. CONTROL: the same change as its member made it merges.
#[test]
fn a_key_change_is_taken_only_from_the_member_it_changes() {
    let mut rng = StdRng::seed_from_u64(22);
    let (o, a, b) = (account(0x64), account(0x65), account(0x66));
    let l = list(&[(&o, "o"), (&a, "a"), (&b, "b")]);
    let (mut g, root) = Group::create(&SPACE, o.clone()).unwrap();
    let mut ops = vec![root];
    for m in [&a, &b] {
        ops.push(g.add_member(&id(m), &m.leaf_key(), &act_in(m)).unwrap().expect("an add"));
    }
    let mut ga = Group::empty(&SPACE, a.clone());
    merge_all(&mut ga, &ops, &l);
    let (own, _) = ga.rotate(&mut rng).unwrap();
    // The same change with one of its names another's, signed by `a` like the genuine one.
    let renamed = |id_of_b: bool, leaf_of_b: bool| {
        let mut p = bincode::deserialize::<Signed<CgkaOperation>>(&own).unwrap().payload;
        let CgkaOperation::Update { id, new_path, .. } = &mut p else { panic!("a key change") };
        if id_of_b {
            *id = b.id;
        }
        if leaf_of_b {
            new_path.leaf_id = b.id;
        }
        bincode::serialize(&a.signer.try_sign_sync(p).unwrap()).unwrap()
    };
    for op in [renamed(true, false), renamed(false, true), renamed(true, true)] {
        let mut h = Group::empty(&SPACE, o.clone());
        merge_all(&mut h, &ops, &l);
        assert!(matches!(h.merge(&op, &l), Merged::Refused(w) if w.contains("did not sign")), "another's: refused");
        assert!(refused_for_good(&op, &l, true), "…for good");
    }
    assert!(!refused_for_good(&own, &l, true));
    assert_eq!(g.merge(&own, &l), Merged::Applied, "control: its own is taken");
}

/// BEEKEM's OWN RULE, measured (K8.7): a member REMOVED while it made a key change CONCURRENTLY (the same predecessors)
/// reads nothing sealed after both are merged — on the remover's tree and on the removed one's. CONTROL: without the
/// removal, the same key change leaves it reading.
#[test]
fn a_key_change_concurrent_with_its_own_removal_reads_nothing_after() {
    let mut rng = StdRng::seed_from_u64(21);
    let (a, b) = (account(0x71), account(0x72));
    let chk = AccountCheck { ever: vec![], current: vec![id(&a), id(&b)], writers: vec![id(&a)], leaves: lv(&[&a, &b]) };
    let out = AccountCheck { ever: vec![id(&b)], current: vec![id(&a)], writers: vec![id(&a)], leaves: lv(&[&b, &a]) };
    let (mut ga, root) = Group::create(&SPACE, a.clone()).unwrap();
    let add = ga.add_member(&id(&b), &b.leaf_key(), &act_in(&b)).unwrap().unwrap();
    let (rot_a, _) = ga.rotate(&mut rng).unwrap();
    let mut gb = Group::empty(&SPACE, b.clone());
    gb.merge_all(&[root.clone(), add.clone(), rot_a.clone()], &chk);
    assert!(gb.placed());
    // CONTROL: b's key change alone — b still reads.
    let mut ca = Group::load(&ga.save().unwrap(), a.clone()).unwrap();
    let mut cb = Group::load(&gb.save().unwrap(), b.clone()).unwrap();
    let (cu, _) = cb.rotate(&mut rng).unwrap();
    ca.merge(&cu, &chk);
    let (s, op) = ca.seal([1; 32], b"control", &mut rng).unwrap();
    if let Some(op) = op {
        cb.merge(&op, &chk);
    }
    assert_eq!(cb.open(&s).unwrap(), b"control", "control: a key change alone leaves b reading");
    // CONCURRENT: a removes b and changes the key; b changes its key from the same heads.
    let rm = ga.remove_member(&id(&b), &[0; 32]).unwrap().unwrap();
    let (rot2, _) = ga.rotate(&mut rng).unwrap();
    let (bu, _) = gb.rotate(&mut rng).unwrap();
    let ma = ga.merge(&bu, &out);
    let mb = gb.merge_all(&[rm.clone(), rot2.clone()], &out);
    eprintln!("a took b's concurrent key change: {ma:?}; b took the removal: {mb:?}");
    let (sealed, op) = ga.seal([2; 32], b"after the removal", &mut rng).unwrap();
    if let Some(op) = op {
        let _ = gb.merge(&op, &out);
    }
    assert!(gb.open(&sealed).is_err(), "b reads nothing sealed after its removal, its concurrent key change merged");
}

/// H3 AN ADD CARRIES THE LEAF ITS MEMBER PUBLISHED: an add of b with a leaf the adder chose is refused (else the adder,
/// once removed, reads on through b's leaf); one of a member whose leaf is not known is refused too. CONTROL: b's own
/// published leaf — taken.
#[test]
fn an_add_with_a_leaf_its_member_did_not_publish_is_refused() {
    let (a, b, c) = (account(0x81), account(0x82), account(0x83));
    let l = list(&[(&a, "did:a"), (&b, "did:b")]);
    let (mut ga, root) = Group::create(&SPACE, a.clone()).unwrap();
    let planted = Group::load(&ga.save().unwrap(), a.clone()).unwrap().add_member(&id(&b), &c.leaf_key(), &act_in(&b)).unwrap().unwrap();
    let mut g = Group::empty(&SPACE, account(0x84));
    assert_eq!(g.merge(&root, &l), Merged::Applied);
    assert!(matches!(g.merge(&planted, &l), Merged::Refused(w) if w.contains("did not publish")), "a planted leaf: refused");
    let mut unknown = list(&[(&a, "did:a"), (&b, "did:b")]);
    unknown.leaves.remove(&id(&b));
    let real = ga.add_member(&id(&b), &b.leaf_key(), &act_in(&b)).unwrap().unwrap();
    assert_eq!(Group::load(&g.save().unwrap(), account(0x84)).unwrap().merge(&real, &unknown), Merged::Waiting, "a leaf not known yet: it waits");
    assert_eq!(g.merge(&real, &l), Merged::Applied, "control: its published leaf — taken");
}

/// K8.7 A MEMBER ITS ACCOUNT REPLACED: taken out with NO act (`retire_superseded`), its earlier operations still its
/// account's (a fresh merge keeps them); out, it reads nothing sealed after. CONTROL: not marked superseded — the same
/// removal with no act is refused.
#[test]
fn a_superseded_member_is_retired_with_no_act_and_keeps_its_history() {
    let mut rng = StdRng::seed_from_u64(31);
    let (a, old, new) = (account(0x91), account(0x92), account(0x93));
    let mut l = list(&[(&a, "did:a"), (&old, "did:b")]);
    let (mut ga, root) = Group::create(&SPACE, a.clone()).unwrap();
    let add = ga.add_member(&id(&old), &old.leaf_key(), &act_in(&old)).unwrap().unwrap();
    let mut gold = Group::empty(&SPACE, old.clone());
    gold.merge_all(&[root.clone(), add.clone()], &l);
    let (old_rot, _) = gold.rotate(&mut rng).unwrap();
    ga.merge(&old_rot, &l);
    // b's account REPLACES its member: the card names `new`; `old` superseded.
    l.accounts.insert(id(&new), "did:b".into());
    l.leaves.insert(id(&new), new.leaf_key().to_bytes());
    let control = Group::load(&ga.save().unwrap(), a.clone()).unwrap().remove_member(&id(&old), &[0; 32]).unwrap().unwrap();
    assert!(matches!(Group::load(&ga.save().unwrap(), a.clone()).unwrap().merge(&control, &l), Merged::Refused(_)), "control: not superseded — no act, refused");
    let mut sup = SupList(l, BTreeSet::new());
    sup.1.insert(id(&old));
    let ops = ga.retire_superseded(&[id(&old)], [5; 32]).unwrap();
    assert_eq!(ops.len(), 2, "its removal and a key change");
    let add_new = ga.add_member(&id(&new), &new.leaf_key(), &act_in(&old)).unwrap().unwrap();
    // A FRESH MERGE of everything: its history still authored, the retirement taken.
    let mut fresh = Group::empty(&SPACE, new.clone());
    let all: Vec<Vec<u8>> = [root, add, old_rot].into_iter().chain(ops.clone()).chain([add_new]).collect();
    let r = fresh.merge_all(&all, &sup);
    assert!(r.refused.is_empty() && r.waiting == 0, "all taken: {r:?}");
    assert!(fresh.placed(), "the new member placed");
    // OUT: the old member reads nothing sealed after.
    gold.merge_all(&ops, &sup);
    let (sealed, op) = ga.seal([6; 32], b"after", &mut rng).unwrap();
    if let Some(op) = op {
        let _ = gold.merge(&op, &sup);
    }
    assert!(gold.open(&sealed).is_err(), "the replaced member reads nothing after");
}
/// A test check with members marked superseded.
struct SupList(List, BTreeSet<[u8; 32]>);
impl Check for SupList {
    fn account_of(&self, m: &[u8; 32]) -> Option<String> {
        self.0.account_of(m)
    }
    fn listed(&self, d: &str) -> bool {
        self.0.listed(d)
    }
    fn allows(&self, act: &[u8; 32], add: bool, t: &[u8; 32]) -> bool {
        self.0.allows(act, add, t)
    }
    fn creator(&self) -> Option<String> {
        self.0.creator()
    }
    fn leaf_of(&self, m: &[u8; 32]) -> Option<[u8; 32]> {
        self.0.leaf_of(m)
    }
    fn superseded(&self, m: &[u8; 32]) -> bool {
        self.1.contains(m)
    }
}

/// K8.7 A TREE SAVED BY THE ACCOUNT's OLD MEMBER, loaded by its NEW one: the operations kept, the new member NOT placed
/// (the old one's keys are not its own), and it enters by itself — reading what is sealed after. CONTROL: loaded by the
/// same member, it is placed as saved.
#[test]
fn a_tree_saved_by_the_old_member_loads_for_the_new_one_unplaced() {
    let mut rng = StdRng::seed_from_u64(41);
    let (a, old, new) = (account(0xA1), account(0xA2), account(0xA3));
    let l = list(&[(&a, "did:a"), (&old, "did:b"), (&new, "did:b")]);
    let (mut ga, root) = Group::create(&SPACE, a.clone()).unwrap();
    let add = ga.add_member(&id(&old), &old.leaf_key(), &act_in(&old)).unwrap().unwrap();
    let mut gold = Group::empty(&SPACE, old.clone());
    gold.merge_all(&[root, add], &l);
    assert!(gold.placed());
    let saved = gold.save().unwrap();
    assert!(Group::load(&saved, old.clone()).unwrap().placed(), "control: the same member — placed");
    let mut gnew = Group::load(&saved, new.clone()).unwrap();
    assert!(!gnew.placed(), "the new member: not placed by the old one's save");
    let entry = gnew.add_member(&id(&new), &new.leaf_key(), &act_in(&new)).unwrap().unwrap();
    let (rot, _) = gnew.rotate(&mut rng).unwrap();
    assert!(gnew.placed(), "entered by itself");
    ga.merge_all(&[entry, rot], &l);
    let (sealed, op) = ga.seal([7; 32], b"after", &mut rng).unwrap();
    if let Some(op) = op {
        gnew.merge(&op, &l);
    }
    assert_eq!(gnew.open(&sealed).unwrap(), b"after");
}

/// 10-28 REVIEW C1: a SUPERSEDED member (its account replaced it — it keeps the old seed) adding ITSELF back is refused,
/// though it still authors its history. CONTROL: the account's current member's add is taken.
#[test]
fn a_superseded_member_never_adds_itself_back() {
    let (a, old, new) = (account(0xB1), account(0xB2), account(0xB3));
    let mut l = list(&[(&a, "did:a"), (&old, "did:b")]);
    let (mut ga, root) = Group::create(&SPACE, a.clone()).unwrap();
    let add = ga.add_member(&id(&old), &old.leaf_key(), &act_in(&old)).unwrap().unwrap();
    l.accounts.insert(id(&new), "did:b".into());
    l.leaves.insert(id(&new), new.leaf_key().to_bytes());
    let sup = SupList(l, [id(&old)].into_iter().collect());
    let out = ga.retire_superseded(&[id(&old)], [9; 32]).unwrap();
    let mut gold = Group::empty(&SPACE, old.clone());
    gold.merge_all(&[root.clone(), add.clone()], &sup);
    gold.merge_all(&out, &sup);
    assert!(!gold.placed());
    let back = gold.add_member(&id(&old), &old.leaf_key(), &act_in(&old)).unwrap().expect("its own add");
    not_written_for(&mut Group::load(&ga.save().unwrap(), a.clone()).unwrap(), &sup, &back, &old, [0; 32], 62);
    let real = ga.add_member(&id(&new), &new.leaf_key(), &act_in(&new)).unwrap().unwrap();
    assert_eq!(Group::load(&ga.save().unwrap(), a.clone()).unwrap().merge(&real, &sup), Merged::Applied, "control: the current member's add");
}

/// BeeKEM's OWN RULE (measured 10-28, asserted since): a removed member's add of ITSELF made CONCURRENT with its removal
/// (predecessors from before its first add) is taken and leaves it OUT — it reads nothing sealed after.
#[test]
fn a_concurrent_re_add_after_removal_leaves_the_member_out() {
    let mut rng = StdRng::seed_from_u64(51);
    let (a, b) = (account(0xC1), account(0xC2));
    let l = list(&[(&a, "did:a"), (&b, "did:b")]);
    let (mut ga, root) = Group::create(&SPACE, a.clone()).unwrap();
    let a1 = ga.add_member(&id(&b), &b.leaf_key(), &act_in(&b)).unwrap().unwrap();
    let (ar, _) = ga.rotate(&mut rng).unwrap();
    let mut gb = Group::empty(&SPACE, b.clone());
    gb.merge_all(&[root.clone(), a1.clone(), ar.clone()], &l);
    let rm = ga.remove_member(&id(&b), &[0; 32]).unwrap().unwrap();
    let (rr, _) = ga.rotate(&mut rng).unwrap();
    // b's forged re-add: from a tree that saw only the root.
    let mut gb0 = Group::empty(&SPACE, b.clone());
    gb0.merge(&root, &l);
    let a2 = gb0.add_member(&id(&b), &b.leaf_key(), &act_in(&b)).unwrap().unwrap();
    let took = ga.merge(&a2, &l);
    let in_a = ga.members().contains(&id(&b));
    let (sealed, op) = ga.seal([8; 32], b"after", &mut rng).unwrap();
    gb.merge_all(&[rm, rr, a2.clone()], &l);
    if let Some(op) = op {
        gb.merge(&op, &l);
    }
    assert_eq!(took, Merged::Applied, "taken: fixed facts only");
    assert!(!in_a, "concurrent with its removal: left out");
    assert!(gb.open(&sealed).is_err(), "it reads nothing sealed after");
}

/// 10-28 RE-REVIEW N1: a member REMOVED and then ADMITTED AGAIN (a space: kicked, then listed again — its member id the
/// same) is added back, by its adder and by a fresh merge alike: no fork. CONTROL: still not listed — refused.
#[test]
fn a_member_removed_and_admitted_again_is_added_back_everywhere() {
    let (a, b) = (account(0xD1), account(0xD2));
    let mut l = list(&[(&a, "did:a"), (&b, "did:b")]);
    l.act([5; 32], (false, id(&b)));
    let (mut ga, root) = Group::create(&SPACE, a.clone()).unwrap();
    // AN ADD NAMING NO ACT — refused though its account is listed now (judged by "now", it would go unauthorized once
    // its member left, and every later fresh merge would fork).
    let noact = Group::load(&ga.save().unwrap(), a.clone()).unwrap().add_member(&id(&b), &b.leaf_key(), &[0; 32]).unwrap().unwrap();
    assert!(matches!(Group::load(&ga.save().unwrap(), a.clone()).unwrap().merge(&noact, &l), Merged::Refused(w) if w.contains("no act")), "an add naming no act — refused");
    let add = ga.add_member(&id(&b), &b.leaf_key(), &act_in(&b)).unwrap().unwrap();
    let out = ga.remove_member(&id(&b), &[5; 32]).unwrap().unwrap();
    l.act([6; 32], (true, id(&b)));
    let back = ga.add_member(&id(&b), &b.leaf_key(), &[6; 32]).unwrap().expect("re-added by the act letting it in again");
    assert!(ga.placed() && ga.members().contains(&id(&b)), "the adder places b again");
    let ops = vec![root, add, out, back.clone()];
    let fresh = Group::empty(&SPACE, account(0xD3)).merge_all(&ops, &l);
    assert!(fresh.refused.is_empty() && fresh.waiting == 0, "a fresh merge takes it too: {fresh:?}");
    // KICKED AGAIN: b removed a second time, no longer listed — the history (its re-add by its act) still merges whole.
    let out2 = ga.remove_member(&id(&b), &[7; 32]).unwrap().unwrap();
    let mut again = list(&[(&a, "did:a")]);
    again.accounts.insert(id(&b), "did:b".into());
    again.leaves.insert(id(&b), b.leaf_key().to_bytes());
    for (k, v) in [(act_in(&b), (true, id(&b))), ([5; 32], (false, id(&b))), ([6; 32], (true, id(&b))), ([7; 32], (false, id(&b)))] {
        again.act(k, v);
    }
    let all: Vec<Vec<u8>> = ops.iter().cloned().chain([out2]).collect();
    let r2 = Group::empty(&SPACE, account(0xD5)).merge_all(&all, &again);
    assert!(r2.refused.is_empty() && r2.waiting == 0, "kicked twice: the history still whole: {r2:?}");
    // A KICKED MEMBER ADDED BACK by an act letting it in BEFORE its kick (its first act-in, still on record), by a
    // listed member's pre-kick view (10-28 re-reviews: history-judged refusal read evidence the sender chooses): taken,
    // and never written for.
    let all_g = || Group::load(&ga.save().unwrap(), a.clone()).unwrap();
    let mut gz = Group::empty(&SPACE, a.clone());
    let took = gz.merge_all(&ops[..3], &l);
    assert!(took.refused.is_empty() && took.waiting == 0, "a's view up to the kick: {took:?}");
    let rogue = gz.add_member(&id(&b), &b.leaf_key(), &act_in(&b)).unwrap().expect("an add");
    // (Concurrent with b's second removal: BeeKEM's own rule leaves it out — nothing placed to guard.)
    let mut h = all_g();
    assert_eq!(h.merge(&rogue, &again), Merged::Applied, "taken: fixed facts only");
    assert!(!h.members().contains(&id(&b)), "concurrent with its later removal: left out");
    let mut gz2 = Group::empty(&SPACE, a.clone());
    let took2 = gz2.merge_all(&all, &again);
    assert!(took2.refused.is_empty() && took2.waiting == 0 && !gz2.members().contains(&id(&b)), "a's view after the second kick: {took2:?}");
    let view2 = gz2.save().unwrap();
    // CONTROL: a THIRD invite, after the second kick — taken.
    again.act([8; 32], (true, id(&b)));
    let back3 = Group::load(&view2, a.clone()).unwrap().add_member(&id(&b), &b.leaf_key(), &[8; 32]).unwrap().expect("an add");
    assert_eq!(all_g().merge(&back3, &again), Merged::Applied, "control: an invite after the kick lets it back");
}


/// A DEVICE REMOVED BEFORE IT WAS EVER PLACED (10-28 re-review: it added itself and read): its own add is taken — and
/// never written for; a current device's, taken (control).
#[test]
fn a_device_removed_before_it_was_placed_is_never_written_for() {
    let (a, y, c) = (account(0x71), account(0x72), account(0x73));
    let chk = AccountCheck { current: vec![id(&a), id(&c)], ever: vec![id(&a), id(&y), id(&c)], writers: vec![id(&a)], leaves: lv(&[&a, &y, &c]) };
    let (ga, root) = Group::create(&SPACE, a.clone()).unwrap();
    let mut gy = Group::empty(&SPACE, y.clone());
    gy.merge(&root, &chk);
    let rogue = gy.add_member(&id(&y), &y.leaf_key(), &[0; 32]).unwrap().expect("its own add");
    not_written_for(&mut Group::load(&ga.save().unwrap(), a.clone()).unwrap(), &chk, &rogue, &y, [0; 32], 65);
    let mut gat = Group::load(&ga.save().unwrap(), a.clone()).unwrap();
    // CONTROL: a current device's own add — taken.
    let mut gc = Group::empty(&SPACE, c.clone());
    gc.merge(&root, &chk);
    let enter = gc.add_member(&id(&c), &c.leaf_key(), &[0; 32]).unwrap().expect("its own add");
    assert_eq!(gat.merge(&enter, &chk), Merged::Applied, "control: a current device enters");
}

/// A KICKED MEMBER's OWN OPERATIONS stay history (10-28 re-review): b added c and changed the key, then was kicked; a
/// fresh merge — b no longer listed — takes every one and places the next member; b signing AFTER its own removal: refused.
#[test]
fn a_kicked_members_operations_stay_history() {
    let mut rng = StdRng::seed_from_u64(41);
    let (a, b, c, d, e2) = (account(0xE1), account(0xE2), account(0xE3), account(0xE4), account(0xE5));
    let mut l = list(&[(&a, "did:a"), (&b, "did:b"), (&c, "did:c"), (&d, "did:d"), (&e2, "did:e")]);
    l.act([5; 32], (false, id(&b)));
    let (mut ga, root) = Group::create(&SPACE, a.clone()).unwrap();
    let add_b = ga.add_member(&id(&b), &b.leaf_key(), &act_in(&b)).unwrap().unwrap();
    let mut gb = Group::empty(&SPACE, b.clone());
    gb.merge_all(&[root.clone(), add_b.clone()], &l);
    let add_c = gb.add_member(&id(&c), &c.leaf_key(), &act_in(&c)).unwrap().unwrap();
    let (rot_b, _) = gb.rotate(&mut rng).unwrap();
    ga.merge_all(&[add_c.clone(), rot_b.clone()], &l);
    let out_b = ga.remove_member(&id(&b), &[5; 32]).unwrap().unwrap();
    let add_d = ga.add_member(&id(&d), &d.leaf_key(), &act_in(&d)).unwrap().unwrap();
    // b KICKED: not listed now (its acts still on record).
    l.listed.remove("did:b");
    let all = [root, add_b, add_c, rot_b, out_b.clone(), add_d];
    let mut gd = Group::empty(&SPACE, d.clone());
    let r = gd.merge_all(&all, &l);
    assert!(r.refused.is_empty() && r.waiting == 0 && gd.placed(), "the kicked member's history taken, d placed: {r:?}");
    // b, its removal merged, adding a listed member after it: refused.
    gb.merge_all(&all, &l);
    // (b, out, adding itself back: taken — and never written for.)
    let late = gb.add_member(&id(&b), &b.leaf_key(), &act_in(&b)).unwrap().expect("an add");
    not_written_for(&mut Group::load(&gd.save().unwrap(), d.clone()).unwrap(), &l, &late, &b, [5; 32], 64);
    // CONTROL: a never-listed account's operation — refused.
    let z = account(0xE9);
    l.accounts.insert(id(&z), "did:z".into());
    let mut gz = Group::empty(&SPACE, z.clone());
    gz.merge_all(&all, &l);
    let zop = gz.add_member(&id(&e2), &e2.leaf_key(), &act_in(&e2)).unwrap().expect("an add");
    assert!(matches!(gd.merge(&zop, &l), Merged::Refused(w) if w.contains("never on the list")), "control: never let in");
}

/// THE FOUNDER IS LISTED AS ANYONE (10-28 re-review): out of the roster, not listed — still EVER in (its root counts).
#[test]
fn the_founder_put_out_is_not_listed() {
    let l = ListCheck { owner: "did:o".into(), listed: vec!["did:n".into()], ..ListCheck::default() };
    assert!(!l.listed("did:o"), "the founder, off the roster: not listed");
    assert!(l.ever_in("did:o"), "…ever in: its first placement counts");
    assert!(!l.ever_in("did:x"));
    // An account let in by an act, off the roster since (kicked): ever in.
    let k = ListCheck { owner: "did:o".into(), acts: [([1; 32], (true, "did:k".to_string())), ([2; 32], (false, "did:k".to_string()))].into_iter().collect(), ..ListCheck::default() };
    assert!(!k.listed("did:k") && k.ever_in("did:k"), "kicked: not listed, ever in");
    assert!(!k.ever_in("did:x"), "never let in");
}

/// A KICKED ACCOUNT's NEW MEMBER added by its first act-in (10-28 re-review: it read what was sealed after the kick): taken —
/// and never written for; listed again, an add of it is (control).
#[test]
fn a_kicked_accounts_new_member_is_never_written_for() {
    let (a, b, b2) = (account(0xF1), account(0xF2), account(0xF3));
    let mut l = list(&[(&a, "did:a"), (&b, "did:b")]);
    l.act([5; 32], (false, id(&b)));
    let (mut ga, _root) = Group::create(&SPACE, a.clone()).unwrap();
    ga.add_member(&id(&b), &b.leaf_key(), &act_in(&b)).unwrap().unwrap();
    ga.remove_member(&id(&b), &[5; 32]).unwrap().unwrap();
    // b's account REPLACES its member: b2 on its card.
    l.accounts.insert(id(&b2), "did:b".into());
    l.leaves.insert(id(&b2), b2.leaf_key().to_bytes());
    let base = ga.save().unwrap();
    // (b KICKED: not listed now.)
    l.listed.remove("did:b");
    let old = Group::load(&base, a.clone()).unwrap().add_member(&id(&b2), &b2.leaf_key(), &act_in(&b)).unwrap().unwrap();
    not_written_for(&mut Group::load(&base, a.clone()).unwrap(), &l, &old, &b2, [5; 32], 66);
    l.listed.insert("did:b".into());
    l.act([6; 32], (true, id(&b)));
    let again = Group::load(&base, a.clone()).unwrap().add_member(&id(&b2), &b2.leaf_key(), &[6; 32]).unwrap().unwrap();
    assert_eq!(Group::load(&base, a.clone()).unwrap().merge(&again, &l), Merged::Applied, "control: an act after the kick");
}

/// THE KEY LOG MOVED, THE DEVICES NOT CREDENTIALED AGAIN YET (no current device): the account's check judges nothing —
/// every operation waits, none refused; once they are, all taken (control).
#[test]
fn an_account_check_with_no_current_device_judges_nothing() {
    let (a, b) = (account(0x81), account(0x82));
    let both = AccountCheck { current: vec![id(&a), id(&b)], ever: vec![id(&a), id(&b)], writers: vec![id(&a)], leaves: lv(&[&a, &b]) };
    let (mut ga, root) = Group::create(&SPACE, a.clone()).unwrap();
    let add = ga.add_member(&id(&b), &b.leaf_key(), &[0; 32]).unwrap().unwrap();
    let window = AccountCheck { current: vec![], ever: both.ever.clone(), writers: both.writers.clone(), leaves: both.leaves.clone() };
    let mut g = Group::empty(&SPACE, account(0x8F));
    let r = g.merge_all(&[root.clone(), add.clone()], &window);
    assert!(r.refused.is_empty() && r.applied == 0 && r.waiting == 2, "the window: all wait, none refused: {r:?}");
    let r = g.merge_all(&[root, add], &both);
    assert!(r.refused.is_empty() && r.applied == 2, "control: credentialed again — taken: {r:?}");
}

/// A KICKED MEMBER WHOSE CARD NO LONGER NAMES IT (10-28 review: it rewrote its card without its member — nothing could
/// take it out, and the tree was never clean): judged by WHOSE it was when taken (`known`, kept with the tree), not
/// written for, and taken out by its account's act. CONTROL: a tree saved before (no record) loads.
#[test]
fn a_kicked_member_that_drops_its_card_is_still_taken_out() {
    let mut rng = StdRng::seed_from_u64(71);
    let (a, b) = (account(0xA1), account(0xA2));
    let mut l = list(&[(&a, "did:a"), (&b, "did:b")]);
    l.act([5; 32], (false, id(&b)));
    let (mut ga, _root) = Group::create(&SPACE, a.clone()).unwrap();
    // (Added by THIS tree's own reconcile — the adder: its add comes back held, never judged here again — 10-28 review.)
    let ins: BTreeMap<String, [u8; 32]> = [("did:b".to_string(), act_in(&b))].into_iter().collect();
    let r0 = ga.reconcile(&[("did:b".to_string(), id(&b), b.leaf_key().to_bytes())], &|d| l.listed.contains(d), &ins, &BTreeMap::new(), [3; 32]);
    assert_eq!(r0.added, vec!["did:b".to_string()]);
    for op in &r0.ops {
        assert_eq!(ga.merge(op, &l), Merged::Applied, "its own, held");
    }
    ga.rotate(&mut rng).unwrap();
    assert!(ga.writable(&l).is_some(), "control: b listed — written with");
    // b KICKED, and its card no longer names its member.
    l.listed.remove("did:b");
    l.accounts.remove(&id(&b));
    let mut g = Group::load(&ga.save().unwrap(), a.clone()).unwrap();
    assert_eq!(g.whose(&id(&b)), None, "the tree's own save carries no record (every build reads it)");
    g.take_known(&ga.save_known());
    assert_eq!(g.whose(&id(&b)), Some("did:b"), "whose it was, saved beside the tree");
    assert!(g.writable(&l).is_none(), "placing it: not written with");
    let outs: BTreeMap<String, [u8; 32]> = [("did:b".to_string(), [5; 32])].into_iter().collect();
    assert!(g.due(&[], &|d| l.listed.contains(d), &outs), "its removal due — no card names it");
    let r = g.reconcile(&[], &|d| l.listed.contains(d), &BTreeMap::new(), &outs, [7; 32]);
    assert_eq!(r.removed, vec!["did:b".to_string()], "taken out by its account's act: {r:?}");
    assert!(g.writable(&l).is_some(), "clean again: written with");
    // (The tree's save is the cgka alone, as every earlier build saves and reads it.)
    assert_eq!(ga.save().unwrap(), bincode::serialize(&ga.cgka).unwrap(), "the save every build reads");
}

/// 10-29, live (Craftworks): three operations of the owner's device waited, said as "a predecessor not held" — read
/// as LOST operations. They were built on a stray root the creator rule refuses (taken on a page before the rule): a
/// waiting operation says which it waits on — REFUSED (for good), or on no feed read here (CONTROL: the predecessor
/// held back, then given: it applies).
#[test]
fn a_waiting_operation_says_its_predecessor_was_refused() {
    let (owner, member, reader) = (account(21), account(22), account(23));
    let l = list(&[(&owner, "did:owner"), (&member, "did:member"), (&reader, "did:reader")]);
    let (_go, owners_root) = Group::create(&SPACE, owner.clone()).unwrap();
    // The member's own tree on its stray root, the reader added on it.
    let (mut gm, members_root) = Group::create_by(&SPACE, member.clone(), &[0; 32]).unwrap();
    let on_stray = gm.add_member(&id(&reader), &reader.leaf_key(), &act_in(&reader)).unwrap().unwrap();
    let mut gr = Group::empty(&SPACE, reader.clone());
    let said = gr.merge_all(&[owners_root.clone(), members_root.clone(), on_stray.clone()], &l);
    // (Refused for good, so SET ASIDE — 12-25: counted as waiting, it kept the space's writes refused for good.)
    assert_eq!((said.applied, said.waiting, said.refused.len(), said.aside.len()), (1, 0, 1, 1), "{said:?}");
    assert!(said.aside[0].contains("refused for good"), "{said:?}");
    // …and what is built on THAT, given before it.
    let on_that = gm.rotate_seeded([9; 32]).unwrap();
    let said = Group::empty(&SPACE, reader.clone()).merge_all(&[on_that.clone(), owners_root.clone(), on_stray.clone(), members_root.clone()], &l);
    assert_eq!((said.applied, said.waiting, said.refused.len(), said.aside.len()), (1, 0, 1, 2), "{said:?}");
    // The stray root's author named by no card: a tree has one root, the owner's, taken — set aside all the same. CONTROL:
    // the owner's root not read yet — the reader's own change on it waits.
    let unknown = list(&[(&owner, "did:owner"), (&reader, "did:reader")]);
    let mut on_it = Group::empty(&SPACE, reader.clone());
    on_it.merge_all(&[members_root.clone(), on_stray.clone()], &list(&[(&member, "did:member"), (&reader, "did:reader")]));
    let readers = on_it.rotate_seeded([8; 32]).unwrap();
    let said = Group::empty(&SPACE, reader.clone()).merge_all(&[owners_root.clone(), members_root.clone(), readers.clone()], &unknown);
    assert_eq!((said.waiting, said.aside.len()), (1, 0), "on an add not read here: {said:?}");
    let owner_card = |ops: &[Vec<u8>]| Group::empty(&SPACE, reader.clone()).merge_all(ops, &unknown);
    let direct = on_root(&members_root, &member, &reader);
    let said = owner_card(&[owners_root.clone(), members_root.clone(), direct.clone()]);
    assert_eq!((said.waiting, said.aside.len()), (0, 1), "{said:?}");
    let said = owner_card(&[members_root.clone(), direct]);
    assert_eq!((said.waiting, said.aside.len()), (1, 0), "{said:?}");
    // …through an add on the stray root refused for want of an act, too (k108 on fz: B's add of A, named by no act read):
    // what is built on that add is set aside with the root.
    let mut l2 = list(&[(&owner, "did:owner"), (&member, "did:member"), (&reader, "did:reader")]);
    l2.acts.retain(|_, (_, t)| *t != id(&reader));
    let said = Group::empty(&SPACE, reader.clone()).merge_all(&[owners_root.clone(), members_root.clone(), on_stray.clone(), readers.clone()], &l2);
    assert_eq!((said.applied, said.refused.len(), said.waiting, said.aside.len()), (1, 2, 0, 1), "{said:?}");
    // …and an add refused for want of an act (one a read may still bring): what is built on it waits.
    let (mut go, owners_root) = Group::create(&SPACE, owner.clone()).unwrap();
    let no_act = go.add_member(&id(&reader), &reader.leaf_key(), &[0xEE; 32]).unwrap().unwrap();
    let after = go.rotate_seeded([7; 32]).unwrap();
    let said = Group::empty(&SPACE, reader.clone()).merge_all(&[owners_root.clone(), no_act, after], &l);
    assert_eq!((said.refused.len(), said.waiting, said.aside.len()), (1, 1, 0), "{said:?}");
    // CONTROL: the stray root never given — the same add waits on a predecessor on no feed read here.
    let mut gc = Group::empty(&SPACE, reader.clone());
    let said = gc.merge_all(&[owners_root, on_stray], &l);
    assert_eq!(said.waiting, 1, "{said:?}");
    assert!(said.waits[0].contains("on no feed read here"), "{said:?}");
}

/// `by`'s own entry (its add of itself) directly on `root`.
fn on_root(root: &[u8], maker: &Account, by: &Account) -> Vec<u8> {
    let mut g = Group::empty(&SPACE, by.clone());
    let l = list(&[(maker, "did:maker"), (by, "did:by")]);
    assert_eq!(g.merge(root, &l), Merged::Applied);
    g.add_member(&id(by), &by.leaf_key(), &act_in(by)).unwrap().unwrap()
}

/// An add waiting on its member's CARD names the act that let them in (`waiting_cards`): the node reads that account's
/// card next round, not after its 10-minute "asked, none there" wait (10-29, fz). CONTROL: the card known, the add applies
/// and nothing is named.
#[test]
fn an_add_waiting_on_a_card_names_its_act() {
    let (owner, member) = (account(31), account(32));
    let full = list(&[(&owner, "did:owner"), (&member, "did:member")]);
    let (mut go, root) = Group::create(&SPACE, owner.clone()).unwrap();
    let add = go.add_member(&id(&member), &member.leaf_key(), &act_in(&member)).unwrap().unwrap();
    // The member's card not read: whose it is unknown.
    let mut no_card = list(&[(&owner, "did:owner"), (&member, "did:member")]);
    no_card.accounts.remove(&id(&member));
    let mut g = Group::empty(&SPACE, owner.clone());
    let said = g.merge_all(&[root.clone(), add.clone()], &no_card);
    assert_eq!(said.waiting, 1, "{said:?}");
    assert_eq!(said.waiting_cards, vec![act_in(&member)], "{said:?}");
    let mut gc = Group::empty(&SPACE, owner);
    let said = gc.merge_all(&[root, add], &full);
    assert_eq!((said.waiting, said.waiting_cards.len()), (0, 0), "{said:?}");
}

/// A REMOVAL LEAVES THE TREE ROOTLESS — the removed member cannot make the key change and every other one is in step:
/// `due` says so and `reconcile` makes the one key change, after which the tree is writable (10-29, fz: a self-leave held
/// the node's re-key forever).
#[test]
fn a_tree_a_removal_left_rootless_is_due_its_key_change() {
    let mut rng = StdRng::seed_from_u64(9);
    let (a, b) = (account(1), account(2));
    let mut l = list(&[(&a, "did:a")]);
    l.act([7; 32], (true, id(&b)));
    l.act([6; 32], (false, id(&b)));
    let (mut ga, _) = Group::create(&SPACE, a.clone()).unwrap();
    ga.add_member(&id(&b), &b.leaf_key(), &[7; 32]).unwrap().unwrap();
    ga.rotate(&mut rng).unwrap();
    ga.remove_member(&id(&b), &[6; 32]).unwrap().unwrap();
    let cards: Vec<Card> = vec![("did:a".to_string(), id(&a), a.leaf_key().to_bytes())];
    let outs = std::collections::BTreeMap::new();
    let listed = |d: &str| d == "did:a";
    assert!(ga.writable(&l).is_none(), "rootless: nothing to write with");
    assert!(ga.rootless());
    assert!(ga.due(&cards, &listed, &outs), "a rootless tree is due its key change, the list already placed");
    let r = ga.reconcile(&cards, &listed, &std::collections::BTreeMap::new(), &outs, [4; 32]);
    assert_eq!(r.ops.len(), 1, "one key change, nothing added or removed: {:?}", r.not);
    assert!(ga.writable(&l).is_some(), "rooted again: writable");
    assert!(!ga.due(&cards, &listed, &outs), "in step: nothing due");
}

/// AN ACCOUNT TREE's INPUTS (page and node): a leaf signed by its member is kept, one signed by another or malformed is
/// not; no operations, no root makers.
#[test]
fn account_inputs_keep_only_signed_leaves() {
    let a = Account::of(&[1; 32]);
    let b = Account::of(&[2; 32]);
    let (leaf, sig) = a.signed_leaf();
    let (_, other_sig) = b.signed_leaf();
    let hx = |x: &[u8]| ::hex::encode(x);
    let rows = vec![
        (format!("d/{}", hx(&a.id.0.to_bytes())), serde_json::json!({ "leaf": hx(&leaf), "sig": hx(&sig) }).to_string()),
        (format!("d/{}", hx(&b.id.0.to_bytes())), serde_json::json!({ "leaf": hx(&leaf), "sig": hx(&other_sig) }).to_string()),
        ("d/zz".to_string(), "{}".to_string()),
    ];
    let (leaves, writers) = account_inputs(&[], &rows);
    assert_eq!(leaves, vec![(a.id.0.to_bytes(), leaf)], "only A's own signed leaf");
    assert!(writers.is_empty());
}

/// A DEVICE's OWN KEY CHANGE IS NEVER DROPPED by a tree built afresh (11-26, k87-three on fy: "a branch the check
/// refuses dropped" — its removal's key change). d2 removes d1 and changes the key while d1 changes its own concurrently.
/// (1) Merged afresh from ALL the operations, in every order, d2 reaches every generation its own tree does — its own
/// update's root from its own leaf (`PathChange::root_secret_from_leaf`); before, only where the merge happened to
/// record it (one order of six). (2) Its feed read not holding its two operations yet, the tree afresh from that read
/// AND what it holds (`Group::rebuilt`) keeps them; CONTROL: from the read alone (what the page did), its newest
/// generation is not reached. (3) What our check refuses is never held over.
#[test]
fn a_devices_own_key_change_is_never_dropped_by_a_tree_afresh() {
    let mut rng = StdRng::seed_from_u64(78);
    let (d1, d2, d3) = (account(0x81), account(0x82), account(0x83));
    let all = AccountCheck { ever: vec![], current: vec![id(&d1), id(&d2), id(&d3)], writers: vec![id(&d1)], leaves: lv(&[&d1, &d2, &d3]) };
    let out = AccountCheck { ever: vec![id(&d1), id(&d2), id(&d3)], current: vec![id(&d2), id(&d3)], writers: vec![id(&d1)], leaves: lv(&[&d1, &d2, &d3]) };
    let (mut g1, root) = Group::create(&SPACE, d1.clone()).unwrap();
    let mut ops = vec![root];
    ops.push(g1.add_member(&id(&d2), &d2.leaf_key(), &[0; 32]).unwrap().unwrap());
    ops.push(g1.add_member(&id(&d3), &d3.leaf_key(), &[0; 32]).unwrap().unwrap());
    ops.push(g1.rotate(&mut rng).unwrap().0);
    let (mut g2, mut g3) = (Group::empty(&SPACE, d2.clone()), Group::empty(&SPACE, d3.clone()));
    g2.merge_all(&ops, &all);
    g3.merge_all(&ops, &all);
    ops.push(g2.rotate(&mut rng).unwrap().0);
    ops.push(g3.rotate(&mut rng).unwrap().0);
    for g in [&mut g1, &mut g2, &mut g3] {
        assert_eq!(g.merge_all(&ops, &all).waiting, 0);
    }
    // d2 REMOVES d1 and changes the key; d1, concurrently, changes its own.
    let rm = g2.remove_member(&id(&d1), &[0; 32]).unwrap().unwrap();
    let (u2, _) = g2.rotate(&mut rng).unwrap();
    let newest = g2.current_now().expect("d2's key change: current").0;
    let (u1, _) = g1.rotate(&mut rng).unwrap();
    assert_eq!(g2.merge(&u1, &out), Merged::Applied);
    let gens = |g: &mut Group| -> BTreeSet<u64> { g.generations().into_iter().map(|x| x.0).collect() };
    let mine = gens(&mut g2);
    assert!(mine.contains(&newest));
    // (1) EVERY ORDER of the last three, merged afresh: the same generations as d2's own tree.
    let last = [u1.clone(), rm.clone(), u2.clone()];
    for order in [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]] {
        let seq: Vec<Vec<u8>> = ops.iter().cloned().chain(order.iter().map(|&i| last[i].clone())).collect();
        let mut t = Group::empty(&SPACE, d2.clone());
        assert_eq!(t.merge_all(&seq, &out).waiting, 0);
        assert_eq!(gens(&mut t), mine, "merged afresh in the order {order:?} (0 d1's change, 1 the removal, 2 d2's change)");
    }
    // (2) THE READ, d2's own two not in it yet.
    let read: Vec<Vec<u8>> = ops.iter().cloned().chain([u1.clone()]).collect();
    let (mut fresh, said) = g2.rebuilt(&SPACE, &read, &[], &out);
    assert!(said.refused.is_empty() && said.waiting == 0, "{said:?}");
    assert_eq!(gens(&mut fresh), mine, "every generation d2 reaches kept");
    assert!(fresh.placed() && !fresh.members().contains(&id(&d1)), "d1 out, d2 placed");
    // CONTROL: from the read alone — d2's newest generation not reached (the drop).
    let mut alone = Group::empty(&SPACE, d2.clone());
    alone.merge_all(&read, &out);
    assert!(!gens(&mut alone).contains(&newest), "control: the read alone drops d2's newest generation {newest}");
    // …held in another saved version (`also`): kept the same way.
    let (mut fresh2, _) = Group::empty(&SPACE, d2.clone()).rebuilt(&SPACE, &read, &[rm.clone(), u2.clone()], &out);
    assert_eq!(gens(&mut fresh2), mine, "held in another saved version: kept too");
    // (3) What our check REFUSES is never held over: judged with d1 still current, d2's removal of it is not taken.
    let (mut still, said) = g2.rebuilt(&SPACE, &read, &[], &all);
    assert!(still.members().contains(&id(&d1)) && !gens(&mut still).contains(&newest), "a removal of a current device is not taken: {said:?}");
}


/// A LONG-LIVED GROUP for the saved-form tests: `people` (the devices of one account under `AccountCheck`, or the
/// accounts of a space under its list), then key changes made in turn until `ops_n` operations (every third round two
/// at once — concurrent heads, resolved by the next): every member's tree, and every operation as the feeds hold it.
fn long_lived<C: Check>(people: &[Account], chk: &C, account_tree: bool, ops_n: usize, seed: u64) -> (Vec<Group>, Vec<Vec<u8>>) {
    let mut rng = StdRng::seed_from_u64(seed);
    let n = people.len();
    let (mut g0, root) = Group::create(&SPACE, people[0].clone()).unwrap();
    let mut ops = vec![root];
    for p in &people[1..] {
        ops.push(g0.add_member(&id(p), &p.leaf_key(), &if account_tree { [0; 32] } else { act_in(p) }).unwrap().unwrap());
    }
    let mut gs: Vec<Group> = people.iter().map(|p| Group::empty(&SPACE, p.clone())).collect();
    for g in gs.iter_mut() {
        assert_eq!(g.merge_all(&ops, chk).waiting, 0);
    }
    let mut step = 0;
    while ops.len() < ops_n {
        let makers: Vec<usize> = if step % 3 == 2 { vec![step % n, (step + 1) % n] } else { vec![step % n] };
        let made: Vec<Vec<u8>> = makers.iter().map(|&i| gs[i].rotate(&mut rng).unwrap().0).collect();
        for g in gs.iter_mut() {
            let said = g.merge_all(&made, chk);
            assert!(said.refused.is_empty() && said.waiting == 0, "{said:?}");
        }
        ops.extend(made);
        step += 1;
    }
    (gs, ops)
}
/// What a tree reaches: its generations (number, secret), members, the current generation.
fn state(g: &mut Group) -> (BTreeSet<(u64, [u8; 32])>, BTreeSet<[u8; 32]>, Option<(u64, [u8; 32])>) {
    (g.generations().into_iter().collect(), g.members().into_iter().collect(), g.current_now())
}
fn account_people(n: usize) -> (Vec<Account>, AccountCheck) {
    let people: Vec<Account> = (0..n).map(|i| account(0x70 + i as u8)).collect();
    let chk = AccountCheck { ever: vec![], current: people.iter().map(id).collect(), writers: vec![id(&people[0])], leaves: lv(&people.iter().collect::<Vec<_>>()) };
    (people, chk)
}
fn space_people(n: usize) -> (Vec<Account>, List) {
    let people: Vec<Account> = (0..n).map(|i| account(0x90 + i as u8)).collect();
    let dids: Vec<String> = (0..n).map(|i| format!("did:{i}")).collect();
    let chk = list(&people.iter().zip(dids.iter()).map(|(p, d)| (p, d.as_str())).collect::<Vec<_>>());
    (people, chk)
}

/// One shape: at N = 21, 100, 1000 operations — the sizes printed; the held form small; restored = continued; goes on
/// alike. The largest whole form returned.
fn saved_form_bounded<C: Check>(people: &[Account], chk: &C, account_tree: bool, what: &str) -> usize {
    let mut grown = 0;
    for target in [21usize, 100, 1000] {
        let (mut gs, ops) = long_lived(people, chk, account_tree, target, target as u64);
        let whole = 2 * gs[0].save().unwrap().len();
        // EVERYTHING ON A FEED: nothing held.
        let all_on = 2 * gs[0].save_held(&ops, &[]).len();
        // ITS OWN NEWEST KEY CHANGE NOT ON A FEED YET (made, not read back): that one held.
        let mut rng = StdRng::seed_from_u64(9);
        let (mine, _) = gs[0].rotate(&mut rng).unwrap();
        let held = gs[0].save_held(&ops, &[]);
        assert_eq!(Group::held_ops(&held), vec![mine.clone()], "only what no feed holds");
        println!("{what}, {} operations: whole {whole} B as hex — held {all_on} B; one not on a feed yet {} B", ops.len(), 2 * held.len());
        assert!(2 * held.len() < 16 * 1024 && all_on < 128, "{what}: the held form stays small");
        grown = grown.max(whole);
        // RESTORED from the held form and the feeds: the tree as it went on.
        let (mut back, said, carried) = Group::restore(&SPACE, &held, gs[0].account.clone(), &ops, chk).unwrap();
        assert!(said.refused.is_empty() && said.waiting == 0, "{said:?}");
        assert_eq!(carried, vec![mine.clone()]);
        assert_eq!(state(&mut back), state(&mut gs[0]), "{what} at {}: restored = continued", ops.len());
        // …and it GOES ON alike: another member's key change after reaches the same generation in both.
        for g in gs.iter_mut().skip(1) {
            assert_eq!(g.merge(&mine, chk), Merged::Applied);
        }
        let (next, _) = gs[1].rotate(&mut rng).unwrap();
        assert_eq!(back.merge(&next, chk), Merged::Applied);
        assert_eq!(gs[0].merge(&next, chk), Merged::Applied);
        assert_eq!(state(&mut back), state(&mut gs[0]), "{what}: goes on alike");
        let (sealed, op) = back.seal([3; 32], b"after a restore", &mut rng).unwrap();
        if let Some(op) = op {
            gs[1].merge(&op, chk);
        }
        assert_eq!(gs[1].open(&sealed).unwrap(), b"after a restore", "{what}: a member that never restored opens it");
    }
    grown
}

/// A SAVED TREE HOLDS WHAT NO FEED HOLDS (FOUNDATION, 11-26): the whole tree grew ~1.4 KB an operation and its row (hex)
/// passed the tail's 64 KiB one-row limit at ~21 operations of a 3-device account — every later save refused. The held
/// form (`save_held`) is as large as what no feed holds, at N = 21, 100 and 1000 operations, for a 3-device account and a
/// 10-member space; the tree RESTORED from it and the feeds is the tree as it went on (generations, members, current
/// generation), and it goes on alike (a key change made after by another member; content sealed by the restored tree
/// opens for a member that never restored). CONTROL: the whole form at N=21 is over the limit, and grows without bound.
#[test]
fn a_saved_tree_stays_small_however_long_it_lives_and_restores_as_it_went_on() {
    let (people, chk) = account_people(3);
    let grown = saved_form_bounded(&people, &chk, true, "3-device account");
    // CONTROL: where the whole form (what a page wrote before) passes the one-row limit (64 KiB as hex).
    let over = (21..60).find(|&n| 2 * long_lived(&people, &chk, true, n, 1).0[0].save().unwrap().len() > 64 * 1024).expect("the whole form passes the limit");
    println!("3-device account: the whole form passes 64 KiB at {over} operations");
    assert!(over < 30, "control: the whole form passes the one-row limit within a few dozen operations ({over})");
    assert!(grown > 1_000_000, "control: the whole form grows without bound ({grown} B at 1000)");
    let (people, chk) = space_people(10);
    let grown = saved_form_bounded(&people, &chk, false, "10-member space");
    assert!(grown > 1_000_000, "control: the whole form grows without bound ({grown} B at 1000)");
}

/// MIGRATION: a WHOLE tree saved before (an account past the row limit: any size, here ~140 KB at 100 operations) loads
/// as it was, is saved next in the held form — under the limit — and that restores to the same tree. Its operations no
/// feed holds are still found (`saved_unpublished`, either form): written again, never lost; a held one is carried by
/// every save until a feed holds it.
#[test]
fn a_whole_tree_saved_before_loads_and_is_saved_held() {
    let (people, chk) = account_people(3);
    let (gs, ops) = long_lived(&people, &chk, true, 100, 5);
    let mut g0 = gs.into_iter().next().unwrap();
    let old = g0.save().unwrap();
    assert!(2 * old.len() > 64 * 1024, "an oversized old row: {} B", 2 * old.len());
    assert!(!Group::is_held_form(&old));
    let (mut loaded, said, carried) = Group::restore(&SPACE, &old, g0.account.clone(), &ops, &chk).unwrap();
    assert_eq!((said, carried.len()), (MergedAll::default(), 0), "a whole tree loads as it was: nothing merged");
    assert_eq!(state(&mut loaded), state(&mut g0));
    let held = loaded.save_held(&ops, &carried);
    assert!(Group::is_held_form(&held) && 2 * held.len() < 1024, "saved held: {} B", 2 * held.len());
    let (mut again, ..) = Group::restore(&SPACE, &held, g0.account.clone(), &ops, &chk).unwrap();
    assert_eq!(state(&mut again), state(&mut g0), "the held form restores the same tree");
    // WHAT NO FEED HOLDS, found in either form: the old whole row's, and a held row's.
    let (short, last) = (&ops[..ops.len() - 1], ops.last().unwrap().clone());
    assert_eq!(Group::saved_unpublished(&old, g0.account.clone(), short, &chk), vec![last.clone()], "a whole row: its operation no feed holds");
    let held_short = loaded.save_held(short, &[]);
    assert_eq!(Group::saved_unpublished(&held_short, g0.account.clone(), short, &chk), vec![last.clone()], "a held row: the same");
    // CARRIED by every save while no feed holds it (a restore that merged it or not) — dropped once one does.
    let (_, _, carry) = Group::restore(&SPACE, &held_short, g0.account.clone(), short, &chk).unwrap();
    let empty = Group::empty(&SPACE, g0.account.clone());
    assert_eq!(Group::held_ops(&empty.save_held(short, &carry)), vec![last.clone()], "carried while no feed holds it");
    assert!(Group::held_ops(&empty.save_held(&ops, &carry)).is_empty(), "dropped once a feed holds it");
}

/// A GROUP's SAVED TREE FITS ITS ROW however long it lives — through the REAL limits of the `beekem` table
/// (`data::Open::prepare_row`): a 3-device account's tree, at every one of its own key changes up to 1000 operations,
/// saved held (hex, as the page writes it — its newest change not on a feed yet) is TAKEN. NEGATIVE CONTROL (what a484be4
/// and every build before save): the whole form is refused by the one-row limit from a few dozen operations, and
/// `row_refusal` says so.
#[test]
fn a_long_lived_groups_saved_tree_fits_its_row() {
    const CODE: &[u8] = b"\0asm\x01\0\0\0";
    let key = ed25519_dalek::SigningKey::from_bytes(&[5; 32]);
    let mut o = craftworks_data::Open::new(CODE, &key.verifying_key().to_bytes(), "beekem");
    o.set_table_key([7; 32]);
    let (ds, chk) = account_people(3);
    let mut rng = StdRng::seed_from_u64(3);
    let (mut g0, root) = Group::create(&SPACE, ds[0].clone()).unwrap();
    let mut ops = vec![root];
    for d in &ds[1..] {
        ops.push(g0.add_member(&id(d), &d.leaf_key(), &[0; 32]).unwrap().unwrap());
    }
    let mut gs: Vec<Group> = ds.iter().map(|d| Group::empty(&SPACE, d.clone())).collect();
    for g in gs.iter_mut() {
        assert_eq!(g.merge_all(&ops, &chk).waiting, 0);
    }
    let mut refused_at = None;
    while ops.len() < 1000 {
        let i = ops.len() % 3;
        let (op, _) = gs[i].rotate(&mut rng).unwrap();
        if i == 0 {
            let held = ::hex::encode(gs[0].save_held(&ops, &[]));
            assert!(o.prepare_row(b"g3/account/ab", held.as_bytes()).is_some(), "the held form is taken at {} operations: {}", ops.len() + 1, o.row_refusal(b"g3/account/ab", held.as_bytes()));
        }
        for (j, g) in gs.iter_mut().enumerate() {
            if j != i {
                assert_eq!(g.merge(&op, &chk), Merged::Applied);
            }
        }
        ops.push(op);
        if refused_at.is_none() {
            let whole = ::hex::encode(gs[0].save().unwrap());
            if o.prepare_row(b"g2/account/ab", whole.as_bytes()).is_none() {
                let why = o.row_refusal(b"g2/account/ab", whole.as_bytes());
                assert!(why.contains("limit for one row"), "{why}");
                refused_at = Some(ops.len());
            }
        }
    }
    let at = refused_at.expect("NEGATIVE CONTROL: the whole form is refused");
    println!("the whole form refused from {at} operations; the held form taken at each of its own key changes up to {}", ops.len());
    assert!(at < 30, "negative control: refused within a few dozen operations ({at})");
}

/// k68 ON A SHORT LIST (11-26, v460 on fz): newcomer C, the space's acts sealed with a generation it lacked (its list
/// read SHORT until a member hands its history), merged A's add of B — its act not held here — and REFUSED it "no act
/// allowing it"; A's removal of B and A's key changes were then said to wait "for good" on a REFUSED operation. A
/// missing input WAITS: the add and the removal wait on their acts, named as not read yet; nothing is refused. Read
/// whole, the same unknown act is refused (control), and once the acts arrive everything is taken.
#[test]
fn on_a_short_list_an_add_whose_act_is_not_read_waits_never_refused() {
    let (a, b, c) = (account(1), account(2), account(3));
    let (mut ga, root) = Group::create(&SPACE, a.clone()).unwrap();
    let (add_b, out_b) = ([0xAB; 32], [0x0B; 32]);
    let add = ga.add_member(&id(&b), &b.leaf_key(), &add_b).unwrap().unwrap();
    let kick = ga.remove_member(&id(&b), &out_b).unwrap().unwrap();
    let (rot, _) = ga.rotate(&mut StdRng::seed_from_u64(7)).unwrap();
    let ops = vec![root, add, kick, rot];
    // C's check: every card read (B's by its binding), only its own act held — the others sealed away.
    let check = |short: bool, acts: bool| {
        let mut l = ListCheck { owner: "did:a".into(), listed: vec!["did:a".into(), "did:c".into()], short, ..ListCheck::default() };
        for (x, d) in [(&a, "did:a"), (&b, "did:b"), (&c, "did:c")] {
            l.by_member.insert(id(x), d.into());
            l.leaves.insert(id(x), x.leaf_key().to_bytes());
        }
        l.acts.insert([0xCC; 32], (true, "did:c".into()));
        if acts {
            l.acts.insert(add_b, (true, "did:b".into()));
            l.acts.insert(out_b, (false, "did:b".into()));
        }
        l
    };
    let mut g = Group::empty(&SPACE, c.clone());
    let m = g.merge_all(&ops, &check(true, false));
    assert!(m.refused.is_empty(), "short: nothing refused — {m:?}");
    assert_eq!(m.waiting, 3, "the add, the removal after it, the key change after that wait");
    assert!(m.waits[0].contains("its act abababab not read yet (the list read short)"), "named: {:?}", m.waits);
    assert!(m.waits.iter().all(|w| !w.contains("REFUSED")), "never 'waits for good': {:?}", m.waits);
    // CONTROL: read WHOLE, an act it does not hold is a fact — the add is refused.
    let mut g2 = Group::empty(&SPACE, c.clone());
    let m2 = g2.merge_all(&ops, &check(false, false));
    assert_eq!(m2.refused.len(), 2, "whole: the add and the removal refused — {m2:?}");
    // The acts arrive (its history handed): the waiting ones taken.
    let m3 = g.merge_all(&ops, &check(true, true));
    assert_eq!((m3.waiting, m3.refused.len()), (0, 0), "{m3:?}");
    assert!(!g.members().contains(&id(&b)) && g.members().contains(&id(&a)), "B out, A in");
}

/// A MEMBER PUT OUT WRITES NO KEY OPERATION (11-27, k90-kick-closed on fz): kicked B's page, reconciling, took ITSELF out
/// — 3 s after the kick, past where A's page had recorded B's feeds as standing (`departed`) — and A's node, merging that
/// removal beside its own, made a SECOND key change on it, which C (reading B's feed to its cap) never placed: the new
/// salt, sealed with it, unread. Now B's reconcile does nothing and nothing is due on its tree; A's reconcile takes B out
/// with the ONE key change, after which — merging whatever B wrote — nothing more is due. CONTROL: C, still listed,
/// is not put out: its tree reconciles and resolves as before.
#[test]
fn a_member_put_out_writes_no_key_operation_and_its_removal_is_one_key_change() {
    let mut rng = StdRng::seed_from_u64(1127);
    let (a, b, c) = (account(0x91), account(0x92), account(0x93));
    let mut l = list(&[(&a, "did:a"), (&b, "did:b"), (&c, "did:c")]);
    let (mut ga, root) = Group::create(&SPACE, a.clone()).unwrap();
    let add_b = ga.add_member(&id(&b), &b.leaf_key(), &act_in(&b)).unwrap().unwrap();
    let add_c = ga.add_member(&id(&c), &c.leaf_key(), &act_in(&c)).unwrap().unwrap();
    let (rot, _) = ga.rotate(&mut rng).unwrap();
    let placed = [root, add_b, add_c, rot];
    let (mut gb, mut gc) = (Group::empty(&SPACE, b.clone()), Group::empty(&SPACE, c.clone()));
    merge_all(&mut gb, &placed, &l);
    merge_all(&mut gc, &placed, &l);
    // B KICKED: off the list, an act putting it out.
    l.listed.remove("did:b");
    l.act([0xB0; 32], (false, id(&b)));
    let cards: Vec<Card> = [(&a, "did:a"), (&b, "did:b"), (&c, "did:c")].iter().map(|(p, d)| (d.to_string(), id(p), p.leaf_key().to_bytes())).collect();
    let listed = |d: &str| d != "did:b";
    let outs = BTreeMap::from([("did:b".to_string(), [0xB0; 32])]);
    let rb = gb.reconcile(&cards, &listed, &BTreeMap::new(), &outs, [1; 32]);
    // A: B taken out, the ONE key change.
    let ra = ga.reconcile(&cards, &listed, &BTreeMap::new(), &outs, [2; 32]);
    assert_eq!((ra.removed.clone(), ra.ops.len()), (vec!["did:b".to_string()], 2), "a removal and one key change: {ra:?}");
    // …and whatever B wrote merged: nothing more due — the removal's ONE key change.
    for op in &rb.ops {
        ga.merge(op, &l);
    }
    assert!(!ga.due(&cards, &listed, &outs), "no second key change due (B wrote {} operation(s))", rb.ops.len());
    assert!(rb.out && rb.ops.is_empty(), "B writes no key operation — not even its own removal: {rb:?}");
    assert!(gb.put_out(&cards, &listed, &outs), "B is put out");
    assert!(!gb.due(&cards, &listed, &outs), "nothing due on B's tree");
    // C (the reader) places A's operations and reaches A's generation; B does not.
    merge_all(&mut gc, &ra.ops, &l);
    let (n, k) = ga.current_now().expect("one head");
    assert!(gc.generations().contains(&(n, k)), "C reaches the generation written with");
    for op in &ra.ops {
        gb.merge(op, &l);
    }
    assert!(!gb.generations().iter().any(|(m, _)| *m == n), "B does not");
    // CONTROL: C, still listed, is not put out.
    assert!(!gc.put_out(&cards, &listed, &outs), "control: C is not put out");
    assert!(!gc.reconcile(&cards, &listed, &BTreeMap::new(), &outs, [3; 32]).out);
}

/// THE WRITING MARK, ONE RULE (`Group::mark`, page and node — FOUNDATION "ONE RULE MOVES IT"): an EMPTY tree (an empty
/// or short read: this device listed, not placed) judges nothing — `Leave`; so does a check that cannot judge. CONTROLS:
/// a clean tree `Write`s its current generation; one placing a member the list puts out `Clear`s; a removal before its
/// key change (rootless: the last generation the removed one held) `Clear`s; this device put out, not placed, `Clear`s.
#[test]
fn the_writing_mark_moves_only_from_a_tree_that_judges() {
    let mut rng = StdRng::seed_from_u64(31);
    let (a, b) = (account(0x61), account(0x62));
    // AN EMPTY READ: the account's tree rebuilt from a channel with no operation — this device current.
    let chk = AccountCheck { current: vec![id(&a)], ever: vec![], writers: vec![], leaves: lv(&[&a]) };
    let mut empty = Group::empty(&SPACE, a.clone());
    assert!(matches!(empty.mark(&chk), Mark::Leave(_)), "an empty read judges nothing: {:?}", empty.mark(&chk));
    // (The same tree's `writable_why` is an Err — which the node took for "not clean" and cleared the mark on.)
    assert!(empty.writable_why(&chk).is_err());
    let none = AccountCheck { current: vec![], ever: vec![], writers: vec![], leaves: lv(&[&a]) };
    assert!(matches!(empty.mark(&none), Mark::Leave(_)), "no current device: judges nothing");
    // CONTROL: this device put out (the list names B alone), not placed — cleared.
    let out = AccountCheck { current: vec![id(&b)], ever: vec![], writers: vec![], leaves: lv(&[&a, &b]) };
    assert!(matches!(empty.mark(&out), Mark::Clear(_)), "this device put out: cleared");
    // CONTROL: clean — written with.
    let mut l = list(&[(&a, "did:a"), (&b, "did:b")]);
    l.act([6; 32], (false, id(&b)));
    let (mut ga, _) = Group::create(&SPACE, a.clone()).unwrap();
    ga.add_member(&id(&b), &b.leaf_key(), &act_in(&b)).unwrap().unwrap();
    ga.rotate(&mut rng).unwrap();
    assert!(matches!(ga.mark(&l), Mark::Write(..)), "clean: {:?}", ga.mark(&l));
    // CONTROL: b put out by the list, still placed — cleared.
    l.listed.remove("did:b");
    assert!(matches!(ga.mark(&l), Mark::Clear(_)), "placing one put out: cleared");
    // CONTROL: its removal made, its key change not yet (rootless) — cleared, never the generation b held.
    ga.remove_member(&id(&b), &[6; 32]).unwrap().unwrap();
    assert!(matches!(ga.mark(&l), Mark::Clear(_)), "rootless after a removal: cleared: {:?}", ga.mark(&l));
    ga.rotate(&mut rng).unwrap();
    assert!(matches!(ga.mark(&l), Mark::Write(..)), "rooted again: written with");
}

/// CONCURRENT HEADS CONVERGE WITHOUT WAITING ON ONE NODE (owner 12-20; `Cgka::eligible_head`). A, B, C placed, one head.
/// (1) A and B change the key AT ONCE on that tree: two heads, both after every membership change — every member names
/// the SAME generation (the deepest, then highest digest) with no further key change. (2) A adds D while B changes the
/// key: no head holds every membership change — rootless (a key change due); A, B and C EACH make one at once on the
/// merged graph: three heads, all eligible — all four name one generation, the tree not rootless: no further key change
/// (a storm needed each resolution to leave it rootless again). CONTROL (`NO_ELIGIBLE`, the rule before): (1)'s and
/// (2)'s resolved trees are rootless — a key change due again whenever two are made at once.
#[test]
fn concurrent_key_changes_after_every_membership_change_converge_with_no_further_one() {
    let mut rng = StdRng::seed_from_u64(20);
    let (a, b, c, d) = (account(1), account(2), account(3), account(4));
    let mut l = list(&[(&a, "did:a"), (&b, "did:b"), (&c, "did:c"), (&d, "did:d")]);
    l.act([7; 32], (true, id(&d)));
    let (mut ga, first) = Group::create(&SPACE, a.clone()).unwrap();
    let mut base = vec![first];
    for m in [&b, &c] {
        base.push(ga.add_member(&id(m), &m.leaf_key(), &act_in(m)).unwrap().unwrap());
    }
    base.push(ga.rotate(&mut rng).unwrap().0);
    let tree = |who: &Account, ops: &[Vec<u8>]| {
        let mut g = Group::empty(&SPACE, who.clone());
        merge_all(&mut g, ops, &l);
        g
    };
    let names = |ops: &[Vec<u8>], who: &[&Account]| -> Vec<Option<u64>> { who.iter().map(|w| tree(w, ops).writable(&l).map(|(n, _)| n)).collect() };
    let keys = |ops: &[Vec<u8>], who: &[&Account]| -> BTreeSet<Option<[u8; 32]>> { who.iter().map(|w| tree(w, ops).writable(&l).map(|(_, k)| k)).collect() };
    // (1)
    let mut one = base.clone();
    one.push(tree(&a, &base).rotate(&mut rng).unwrap().0);
    one.push(tree(&b, &base).rotate(&mut rng).unwrap().0);
    let named = names(&one, &[&a, &b, &c]);
    eprintln!("(1) two key changes at once: generation named by A, B, C {named:?}; rootless {}", tree(&c, &one).rootless());
    assert!(named[0].is_some() && named.iter().all(|n| *n == named[0]), "(1) every member names one generation: {named:?}");
    assert_eq!(keys(&one, &[&a, &b, &c]).len(), 1, "(1) one secret");
    assert!(!tree(&c, &one).rootless(), "(1) no further key change due");
    // (2)
    let mut two = base.clone();
    two.push(tree(&a, &base).add_member(&id(&d), &d.leaf_key(), &[7; 32]).unwrap().unwrap());
    two.push(tree(&b, &base).rotate(&mut rng).unwrap().0);
    assert!(tree(&c, &two).rootless(), "(2) an add concurrent with every head: a key change due");
    let resolved: Vec<Vec<u8>> = [&a, &b, &c].iter().map(|w| tree(w, &two).rotate(&mut rng).unwrap().0).collect();
    two.extend(resolved);
    let named = names(&two, &[&a, &b, &c, &d]);
    eprintln!("(2) three key changes at once after the add: generation named by A, B, C, D {named:?}; rootless {}", tree(&d, &two).rootless());
    assert!(named[0].is_some() && named.iter().all(|n| *n == named[0]), "(2) every member, D too, names one generation: {named:?}");
    assert_eq!(keys(&two, &[&a, &b, &c, &d]).len(), 1, "(2) one secret");
    assert!(!tree(&a, &two).rootless(), "(2) no further key change due");
    // CONTROL
    NO_ELIGIBLE.with(|f| f.set(true));
    let (r1, r2) = (tree(&c, &one).rootless(), tree(&a, &two).rootless());
    let n2 = names(&two, &[&a, &d]);
    NO_ELIGIBLE.with(|f| f.set(false));
    eprintln!("CONTROL (no eligible head): (1) rootless {r1}, (2) rootless {r2}, named {n2:?}");
    assert!(r1 && r2 && n2.iter().all(Option::is_none), "control: concurrent heads are rootless, nothing written with");
}

/// 12-20 (FOUNDATION "ONE SALT PER REMOVAL, FROM THE MERGED GRAPH"): TWO MEMBERS REMOVE ONE MEMBER AT ONCE, each its own
/// Remove and key change — the merged graph counts ONE removal, and every member names the same removal chain (the
/// generation its salt is made from) whatever order it merged in. A second member removed after: two removals, the
/// second's generation the key change holding both. CONTROL: the Remove operations counted (`Cgka::removals`, the count
/// before) — two for one member.
#[test]
fn two_members_removing_one_at_once_merge_into_one_removal_and_one_chain() {
    let mut rng = StdRng::seed_from_u64(1220);
    let (a, b, c, x, y) = (account(0xE1), account(0xE2), account(0xE3), account(0xE4), account(0xE5));
    let mut l = list(&[(&a, "did:a"), (&b, "did:b"), (&c, "did:c"), (&x, "did:x"), (&y, "did:y")]);
    let (out_x, out_y) = ([0x77; 32], [0x78; 32]);
    l.act(out_x, (false, id(&x)));
    l.act(out_y, (false, id(&y)));
    let (mut ga, root) = Group::create(&SPACE, a.clone()).unwrap();
    let mut base = vec![root];
    for m in [&b, &c, &x, &y] {
        base.push(ga.add_member(&id(m), &m.leaf_key(), &act_in(m)).unwrap().unwrap());
    }
    base.push(ga.rotate(&mut rng).unwrap().0);
    let mut gb = Group::empty(&SPACE, b.clone());
    gb.merge_all(&base, &l);
    // A and B remove X at once, each from the same tree, each its key change.
    let ra = ga.remove_member(&id(&x), &out_x).unwrap().unwrap();
    let ua = ga.rotate(&mut rng).unwrap().0;
    let rb = gb.remove_member(&id(&x), &out_x).unwrap().unwrap();
    let ub = gb.rotate(&mut rng).unwrap().0;
    assert_ne!(ra, rb, "two Remove operations of one member");
    assert_eq!(ga.removal_chain(&|_| true).0, 1, "A's own view: one removal");
    ga.merge_all(&[rb.clone(), ub.clone()], &l);
    gb.merge_all(&[ra.clone(), ua.clone()], &l);
    let mut gc = Group::empty(&SPACE, c.clone());
    let mut all = base.clone();
    all.extend([ub.clone(), rb.clone(), ua.clone(), ra.clone()]);
    gc.merge_all(&all, &l);
    let chain = ga.removal_chain(&|_| true);
    assert_eq!(chain.0, 1, "merged: one removal of X");
    assert_eq!(chain.1.len(), 1, "its generation named");
    assert_eq!(gb.removal_chain(&|_| true), chain, "B names the same chain");
    assert_eq!(gc.removal_chain(&|_| true), chain, "C, merging in another order, the same");
    assert_eq!(ga.removals(), 1);
    // CONTROL: the Remove operations, counted — two.
    assert_eq!(ga.cgka.removals(), 2, "control: two Remove operations for one member");
    // Y removed after, by C alone: two removals, the second's generation the key change holding both.
    let ry = gc.remove_member(&id(&y), &out_y).unwrap().unwrap();
    let uy = gc.rotate(&mut rng).unwrap().0;
    ga.merge_all(&[ry.clone(), uy.clone()], &l);
    let chain2 = gc.removal_chain(&|_| true);
    assert_eq!(chain2.0, 2);
    assert_eq!(chain2.1.len(), 2);
    assert_eq!(chain2.1[0], chain.1[0], "the first removal's generation unchanged");
    assert_eq!(ga.removal_chain(&|_| true), chain2, "A names the same");
    // (`counts`: a removal not counted — a space's of a member its account replaced — leaves the other.)
    assert_eq!(gc.removal_chain(&|m| *m != id(&x)).0, 1);
}

/// `List`, counting the operations it was asked about — each one's signature was verified just before (`Group::merge`).
struct Counting<'a>(&'a List, std::cell::Cell<usize>);
impl Check for Counting<'_> {
    fn account_of(&self, member: &[u8; 32]) -> Option<String> {
        self.0.account_of(member)
    }
    fn listed(&self, did: &str) -> bool {
        self.0.listed(did)
    }
    fn ever_in(&self, did: &str) -> bool {
        self.0.ever_in(did)
    }
    fn allows(&self, act: &[u8; 32], add: bool, target: &[u8; 32]) -> bool {
        self.0.allows(act, add, target)
    }
    fn creator(&self) -> Option<String> {
        self.0.creator()
    }
    fn root_maker(&self) -> Option<String> {
        self.0.root_maker()
    }
    fn leaf_of(&self, member: &[u8; 32]) -> Option<[u8; 32]> {
        self.0.leaf_of(member)
    }
    fn whole(&self) -> bool {
        self.1.set(self.1.get() + 1);
        true
    }
}

/// 12-28: a device that joins reads a space's operations feed by feed, so in another order than they were made. Each is
/// verified once, and once more at most when what it is built on is held — not again at every pass (205 operations:
/// about 17,000 signatures, 6 s in one step); and a history deeper than any number of passes is merged whole.
#[test]
fn operations_in_any_order_are_each_verified_at_most_twice() {
    let mut rng = StdRng::seed_from_u64(64);
    let (a, b) = (account(1), account(2));
    let l = list(&[(&a, "did:a"), (&b, "did:b")]);
    let (mut ga, root) = Group::create(&SPACE, a.clone()).unwrap();
    let mut ops = vec![root, ga.add_member(&id(&b), &b.leaf_key(), &act_in(&b)).unwrap().unwrap()];
    for _ in 0..100 {
        ops.push(ga.rotate(&mut rng).unwrap().0);
    }
    let mut in_order = Group::empty(&SPACE, b.clone());
    assert_eq!(in_order.merge_all(&ops, &l).applied, ops.len());
    // The latest first: the order in which every pass finds one more.
    let last_first: Vec<Vec<u8>> = ops.iter().rev().cloned().collect();
    let check = Counting(&l, Default::default());
    let mut gb = Group::empty(&SPACE, b.clone());
    let m = gb.merge_all(&last_first, &check);
    assert_eq!((m.applied, m.waiting, m.refused.len(), m.aside.len()), (ops.len(), 0, 0, 0), "all merged: {:?}", m.waits);
    assert!(check.1.get() <= 2 * ops.len(), "{} verified for {} operations", check.1.get(), ops.len());
    assert_eq!(gb.generations(), in_order.generations(), "the same keys as in order");
    // One missing: those built on it wait, each still verified once.
    let without: Vec<Vec<u8>> = last_first.iter().filter(|o| **o != ops[50]).cloned().collect();
    let check = Counting(&l, Default::default());
    let mut gb = Group::empty(&SPACE, b);
    let m = gb.merge_all(&without, &check);
    assert_eq!((m.applied, m.waiting), (50, ops.len() - 51));
    assert!(check.1.get() <= 2 * without.len());
    assert_eq!(gb.merge_all(&[ops[50].clone()], &check).applied, 1, "it arrives");
    assert_eq!(gb.merge_all(&without, &check).waiting, 0, "and the rest follow");
    assert_eq!(gb.generations(), in_order.generations());
}
