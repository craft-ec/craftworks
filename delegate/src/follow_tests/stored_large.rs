//! Large things read whole: deep cards, key operations stored as files, full bags.

use super::*;

/// fx 10-17: A CARD FLUSHED into blocks still names its member to the node — B added. (Before: the node read such a
/// card as having none, refused the owner's own placement and changed nothing.)
#[test]
fn k5_a_card_kept_in_blocks_is_read_whole() {
    let b = person(0x54);
    let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
    b.publish_member_flushed(&mut w.net, &[]);
    let cred = identity::credential(&w.owner.did, &w.member, &w.owner.mls_pub, &craftworks_account::owner_seed(&w.owner.entropy).unwrap());
    w.owner.publish_member_flushed(&mut w.net, &[cred]);
    let before = owner_ops(&w).len();
    w.run();
    assert_eq!(owner_ops(&w).len(), before + 2, "B added from cards kept in blocks: {:?}", w.said());
    assert!(merged(&b, &owner_ops(&w)).placed());
}

/// k87-three on 81eec94 (v465 chain, 11-29): A CARD WHOSE TREE IS DEEPER THAN ONE LEVEL is read whole — every level of
/// blocks fetched, each named by the one above (`data::Open::opened` asks one level at a time). Before, the reader fetched
/// ONE level and took a second `Need` for a card that does not read: fy's node read its own account's card (flushed at
/// seq 25, its root naming inner blocks) "its tree's blocks missing — still needs 1 block(s) after 1 fetched" 117 times,
/// the space's list SHORT every round, no generation marked, and fy's new space's writes waited past the probe's 120 s.
/// CONTROL: the same card one level deep (`publish_member_flushed`) reads before and after.
#[test]
fn k5_a_card_kept_in_a_deep_tree_is_read_whole() {
    let b = person(0x54);
    let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
    let depth = b.publish_member_flushed_deep(&mut w.net, &[], false, 6, 30);
    assert!(depth >= 2, "control: the card's tree is past one level ({depth})");
    let cred = identity::credential(&w.owner.did, &w.member, &w.owner.mls_pub, &craftworks_account::owner_seed(&w.owner.entropy).unwrap());
    let own = w.owner.publish_member_flushed_deep(&mut w.net, &[cred], false, 6, 30);
    assert!(own >= 2, "control: the owner's card's tree is past one level ({own})");
    let before = owner_ops(&w).len();
    for _ in 0..4 {
        w.run();
    }
    let said = w.said();
    assert!(!said.iter().any(|s| s.contains("still needs")), "no card left unread for its tree's depth: {said:?}");
    assert_eq!(owner_ops(&w).len(), before + 2, "B added from cards kept in deep trees: {said:?}");
    assert!(merged(&b, &owner_ops(&w)).placed());
}

/// fx 10-18: a space whose list names many accounts with NO card (gone; never made) — a round asks for at most
/// CARDS_A_ROUND of their cards, the next for the rest. (Before: every round re-read everyone the list ever named — past
/// the node's per-round cap, the delegate out of time on the live network.) A round runs on a CHANGE (FOUNDATION §3
/// R7), and each such round asks again within the cap — no clock holds "none there" (11-01).
#[test]
fn k5_cards_a_round_are_bounded() {
    let b = person(0x55);
    let gone: Vec<Person> = (0..20u8).map(|i| person(0x70 + i)).collect();
    let mut acts = vec![json!({ "act": "added", "did": b.id(), "at": 10 })];
    acts.extend(gone.iter().map(|p| json!({ "act": "added", "did": p.id(), "at": 11 })));
    let mut w = bee_world(&acts, &b);
    let logs_of = |asked: &[Io]| asked.iter().filter(|x| matches!(x, Io::Get { id: g, .. } if gone.iter().any(|p| *g == id(IDLOG, &p.did)))).count();
    for n in 1..=4 {
        let r = w.run();
        assert!(logs_of(&r) <= crate::upkeep::keys_round::CARDS_A_ROUND, "round {n} asked {} key logs of the gone", logs_of(&r));
    }
    assert!(merged(&b, &owner_ops(&w)).placed(), "B, who has a card, added meanwhile: {:?}", w.said());
}

/// 10-18, live: A BEEKEM SPACE whose key operations read EMPTY (its feeds not found from this node) is never taken for
/// an MLS space — the round says its operations did not read, and does not go to the MLS catch-up (a node's round
/// there waited on epoch 149's log, which nobody writes, and stalled 33 times). Control — a space with no generation
/// held (MLS) and the same empty read: the MLS path, nothing said of BeeKEM.
#[test]
fn k5_a_beekem_space_whose_operations_read_empty_is_not_caught_up_as_mls() {
    let b = person(0x55);
    let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
    w.run();
    let (n, _) = merged(&w.owner, &owner_ops(&w)).current_now().expect("a single head");
    assert!(n >= groups::FIRST_GENERATION, "the node holds a generation ({n})");
    // The owner device's `pub-keyops` not found from this node.
    let name = table::table_name(&SPACE, "pub-keyops");
    let mut o = data::Open::new(TAIL, &w.member, &name);
    o.public = true;
    assert!(w.net.st.remove(&o.id_bytes()).is_some(), "the feed was there");
    w.run();
    let said = w.said();
    assert!(said.iter().any(|s| s.starts_with("keys-ops-unread: ") && s.contains("read empty though it holds a BeeKEM generation")), "said: {said:?}");

    // CONTROL: no generation held (an MLS space), the same empty read — the MLS path, nothing said of BeeKEM.
    let mut c = world(&[], &[]);
    c.run();
    let said = c.said();
    assert!(!said.iter().any(|s| s.contains("BeeKEM generation")), "said: {said:?}");
}



/// Every round of the node's (upkeep's, the re-key's, the reads') is STUCK by one rule (`upkeep::stuck`): not moved for
/// `STUCK` wake-ups, or for `STUCK_MS` of the node's time even when no wake-up came.
#[test]
fn one_stuck_rule_by_wakeups_or_time() {
    use craftworks_identity::{Host, UPKEEP_CLOCK, UPKEEP_WAKEUPS};
    let mut h = crate::testhost::Map(Default::default());
    let clock = |h: &mut crate::testhost::Map, secs: u64, at: u64| h.set_secret(UPKEEP_CLOCK, &[secs.to_le_bytes(), at.to_le_bytes()].concat());
    clock(&mut h, 1000, 10);
    h.set_secret(UPKEEP_WAKEUPS, &10u64.to_le_bytes());
    let (w, ms) = (10, craftworks_identity::upkeep_now_ms(&h));
    assert!(!crate::upkeep::stuck(&h, w, ms, &|_| false), "just moved");
    h.set_secret(UPKEEP_WAKEUPS, &(10 + crate::upkeep::STUCK - 1).to_le_bytes());
    clock(&mut h, 1000, 10 + crate::upkeep::STUCK - 1);
    assert!(!crate::upkeep::stuck(&h, w, ms, &|_| false), "one wake-up short, no time passed");
    h.set_secret(UPKEEP_WAKEUPS, &(10 + crate::upkeep::STUCK).to_le_bytes());
    clock(&mut h, 1000, 10 + crate::upkeep::STUCK);
    assert!(crate::upkeep::stuck(&h, w, ms, &|_| false), "STUCK wake-ups");
    h.set_secret(UPKEEP_WAKEUPS, &10u64.to_le_bytes());
    clock(&mut h, 1000 + 3 * 60, 10);
    assert!(crate::upkeep::stuck(&h, w, ms, &|_| false), "three minutes with no wake-up");
}


/// K5, a key operation STORED AS A FILE (a page stores a large one so: a row holds 64 KB): the node READS it
/// (`file_io::FileRead`) and merges it — here the owner's first, so without it the node is in no tree. B listed:
/// added. Control — the file's pieces gone: the node says the file did not read, and adds nobody.
#[test]
fn k5_a_key_operation_stored_as_a_file_is_read_and_merged() {
    let b = person(0x55);
    let acts = [json!({ "act": "added", "did": b.id(), "at": 10 })];
    let mut w = bee_world_with(&acts, &b, true);
    w.run();
    let said = w.said();
    assert!(said.iter().any(|s| s.starts_with("keys-reconciled: ") && s.contains("1 added")), "said: {said:?}");
    assert!(merged(&b, &owner_ops(&w)).placed(), "B placed: {said:?}");

    let mut c = bee_world_with(&acts, &b, true);
    c.net.st.retain(|_, st| !(st.len() > 33 && st[0] == 2 && st[1..33] == [0u8; 32]));
    c.run();
    let said = c.said();
    assert!(said.iter().any(|s| s.starts_with("keys-ops-unread: ") && s.contains("did not read")), "said: {said:?}");
    assert!(!said.iter().any(|s| s.contains("1 added")), "nobody added: {said:?}");
}

/// K5, a LARGE key operation made by the node (here every one, by the test's switch): STORED AS A FILE
/// (`file_io::FileWrite`, as a page's put), its row naming it, the file listed in the space's `files` table — and the
/// next round reads it back (in step, nothing written). On a network where a contract made here does not reach the
/// others (`upkeep::creates`; freenet ≤ 0.2.141): the change is left to a page, and no generation of it kept.
#[test]
fn k5_a_large_operation_is_stored_as_a_file_and_read_back() {
    let b = person(0x55);
    let acts = [json!({ "act": "added", "did": b.id(), "at": 10 })];
    crate::upkeep::ALL_AS_FILES.with(|f| f.set(true));
    // Where nothing made here reaches the others (freenet ≤ 0.2.141): left to a page, nothing kept.
    crate::upkeep::CREATES.with(|f| f.set(false));
    let mut c = bee_world(&acts, &b);
    let before = identity::kept_epochs(&c.h, &c.member, &Some(SPACE)).len();
    c.run();
    let said = c.said();
    assert!(said.iter().any(|s| s.starts_with("keys-wait: ") && s.contains("too large for a row")), "said: {said:?}");
    assert_eq!(identity::kept_epochs(&c.h, &c.member, &Some(SPACE)).len(), before, "no generation of it kept");
    assert!(!merged(&b, &owner_ops(&c)).placed(), "B not added here");
    // Where it does reach them.
    crate::upkeep::CREATES.with(|f| f.set(true));
    let mut w = bee_world(&acts, &b);
    w.run();
    crate::upkeep::ALL_AS_FILES.with(|f| f.set(false));
    let said = w.said();
    assert!(said.iter().any(|s| s.starts_with("keys-reconciled: ") && s.contains("stored as files")), "said: {said:?}");
    // B, reading every row (a file read back by the test's own reader), is placed.
    assert!(merged(&b, &owner_ops(&w)).placed(), "B placed: {said:?}");
    // Listed in the space's `files` table, as a page's put lists it.
    let name = table::table_name(&SPACE, "files");
    let label = identity::blind_name(&identity::space_table_key(&SPACE, &name), &name);
    let mut o = data::Open::new(TAIL, &w.member, &label);
    o.set_table_key(identity::space_table_key(&SPACE, &name));
    assert!(w.net.st.contains_key(&o.id_bytes()), "its files feed written: {:?}", w.said());
    // The next round: read back, in step.
    w.run();
    let said = w.said();
    crate::upkeep::CREATES.with(|f| f.set(crate::upkeep::NEW_CONTRACTS_REACH_THE_NETWORK));
    assert!(said.iter().any(|s| s.starts_with("keys-in-step: ")), "said: {said:?}");
}

/// A WRITE INTO A BAG NOT HELD HERE READS IT FIRST (FOUNDATION §3 R7 — a delegate's PUT is by design a local upsert and a
/// broadcast, freenet `contract.rs:1758`: into a contract its node did not hold it made a new local copy, which the bag's
/// holders never heard of — row 39 at DEBUG, 0.2.146). The write is held back and the bag read (followed); an ABSENT answer writes nothing (a bag is made
/// by its owner); the HELD answer sends the write — into the real copy. A bag held already: the write goes at once.
#[test]
fn a_write_into_a_bag_not_held_here_reads_it_first_and_never_makes_it() {
    let mut w = world(&[], &[]);
    let bag = contract_keys::code_hash(BAG);
    let address = [0x42u8; 32];
    let id = upkeep::id_of(&bag, &address);
    let put = Io::Put { code: upkeep::Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, b"an item")]) };
    let none = &mut |_: &mut crate::testhost::Map, _: [u8; 32], _: Option<Vec<u8>>| Vec::<Io>::new();
    let out = crate::door::pump(&mut w.h, vec![put.clone()], none);
    assert_eq!(out, vec![Io::Get { id, subscribe: true }], "read first — no PUT into a bag not held: {out:?}");
    // (Read NOT THERE: nothing written.)
    assert!(crate::door::got(&mut w.h, &id, None));
    let out = crate::door::pump(&mut w.h, vec![], none);
    assert!(!out.iter().any(|x| matches!(x, Io::Put { .. })), "absent: never written (a bag is its owner's to make): {out:?}");
    // (Read again, and HELD: the write goes now.)
    crate::door::got(&mut w.h, &id, Some(&craftworks_bag_contract::encode(&address, &[])));
    let out = crate::door::pump(&mut w.h, vec![], none);
    assert_eq!(out, vec![put.clone()], "held: the write sent, into the real copy");
    assert!(crate::door::pump(&mut w.h, vec![], none).is_empty(), "sent once");
    // (A bag held already: the write at once.)
    let again = Io::Put { code: upkeep::Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, b"another")]) };
    assert_eq!(crate::door::pump(&mut w.h, vec![again.clone()], none), vec![again], "held: straight through");
}

/// A HELD-BACK WRITE's READ GOES FIRST (`door::metered`, `door/puts`): the read a decided write into a bag waits on is
/// sent ahead of every other read — queued or the run's own. 12-23, k68 in chain 108 on 680e8fb, fx: C's history answer
/// held back for its inbox's read at w134, the read pushed behind each later run's own reads ("4 network operation(s)
/// this run, 8 queued") until 00:36:34 — C held the keys 2 s past the probe's window. Here, at freenet's 4 a run: a run
/// of 6 reads (2 queued), then the write held back in a run of 4 more, then runs of 4 fresh reads each.
/// CONTROL (`NO_PUT_READ_FIRST`): its read waits behind the queued and the run's own.
#[test]
fn a_held_back_writes_read_goes_ahead_of_every_other_read() {
    let run = |off: bool| {
        let mut w = world(&[], &[]);
        let bag = contract_keys::code_hash(BAG);
        let address = [0x43u8; 32];
        let id = upkeep::id_of(&bag, &address);
        let put = Io::Put { code: upkeep::Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, b"an answer")]) };
        let none = &mut |_: &mut crate::testhost::Map, _: [u8; 32], _: Option<Vec<u8>>| Vec::<Io>::new();
        let reads = |k: u8, n: u8| (0..n).map(|i| Io::Get { id: [k ^ 0x80, i, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7], subscribe: false }).collect::<Vec<_>>();
        crate::door::NO_PUT_READ_FIRST.with(|f| f.set(off));
        let held = crate::door::pump(&mut w.h, vec![put], none);
        assert_eq!(held, vec![Io::Get { id, subscribe: true }], "held back: its bag read first");
        let mut sent_at = None;
        for k in 0..5u8 {
            let mut out = reads(k + 1, if k == 0 { 6 } else { 4 });
            if k == 1 {
                out.extend(held.clone());
            }
            let sent = crate::door::metered(&mut w.h, out);
            assert!(sent.len() <= crate::door::MAX_OPS_PER_RUN, "freenet's limit kept: {sent:?}");
            if sent_at.is_none() && sent.iter().any(|x| matches!(x, Io::Get { id: x, .. } if *x == id)) {
                sent_at = Some(k);
            }
        }
        crate::door::NO_PUT_READ_FIRST.with(|f| f.set(false));
        sent_at
    };
    let (ours, control) = (run(false), run(true));
    eprintln!("the held-back write's read sent at run {ours:?} (control: {control:?})");
    assert_eq!(ours, Some(1), "the write's read sent in the run that holds it back, ahead of the queued and the run's own");
    assert!(control.is_none_or(|k| k > 1), "control: queued behind the reads before it: {control:?}");
}
