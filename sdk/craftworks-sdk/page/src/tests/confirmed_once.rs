//! A commit is confirmed ONCE, whichever of its two confirmations lands first (#378, after #393): its read-back
//! GET's answer (E4) or the node's push of exactly its head (E1, P3). #393 emits the held-back parity at the
//! confirmation, so a second confirmation would send it twice. ONE owner decides it (COMMIT-LIFE ⁹, sdk#414): the
//! engine's `pending` take in `on_head`; a second `HeadConfirmed` of the same seq is a no-op there. The page holds
//! no guard: its owed head FOLLOWS the engine's published seq (`drop_dead_head`). So these tests count what the
//! ENGINE emits for the commit -- its write's `Published` notices -- never the page's steps.
use super::*;

const KEY: [u8; 32] = [7u8; 32];

fn signer() -> (ed25519_dalek::SigningKey, Vec<u8>) {
    let sk = ed25519_dalek::SigningKey::from_bytes(&KEY);
    let params = wire::register_params(&sk.verifying_key().to_bytes(), wire::HEAD_NAME);
    (sk, params)
}

/// Sign `seq` over `root` and `ledger` under the test key.
fn sign(seq: u64, root: &Cid, ledger: &[u8]) -> Vec<u8> {
    let (sk, params) = signer();
    let value = [root.as_slice(), ledger].concat();
    contract_keys::register::head_state(&params, &sk.to_bytes(), seq, &value).expect("signs")
}

/// A page whose first write's UPDATE is out (and `second`, when given, queued behind that commit); its record,
/// read as a head; and the ids of every block the page put.
fn at_update(second: bool) -> (Page, HeadRead, BTreeSet<Cid>) {
    at_update_signed(second, None)
}

/// As [`at_update`]; with `other_root`, the signer answers `AlreadySigned` with a record ANOTHER page of this key
/// made at the same seq, under that root.
fn at_update_signed(second: bool, other_root: Option<Cid>) -> (Page, HeadRead, BTreeSet<Cid>) {
    let mut p = Page::new(Params::default(), PutPath::Page);
    p.write(ClientId(1), WriteId(1), vec![(b"k".to_vec(), WriteOp::Put(b"v".to_vec()))]);
    let mut put = BTreeSet::new();
    for _ in 0..20 {
        for op in p.take_ops() {
            match op {
                Op::ReadHead { label: Label::Head } => p.answer(Answer::Head { label: Label::Head, read: None }, Ms(10)),
                Op::Put { id, .. } => {
                    put.insert(id);
                    p.answer(Answer::PutOk(id), Ms(10));
                }
                Op::AskHeld { batch, ids } => p.answer(Answer::Held { batch, present: vec![true; ids.len()] }, Ms(10)),
                Op::Sign { id, seq, root, ledger, .. } => {
                    if second {
                        p.write(ClientId(1), WriteId(2), vec![(b"j".to_vec(), WriteOp::Put(b"w".to_vec()))]);
                    }
                    let answer = match other_root {
                        None => signer_proto::Answer::Signed(sign(seq, &root, &ledger)),
                        Some(other) => signer_proto::Answer::AlreadySigned(sign(seq, &other, &ledger)),
                    };
                    let record = match &answer {
                        signer_proto::Answer::Signed(r) | signer_proto::Answer::AlreadySigned(r) => r.clone(),
                        _ => unreachable!(),
                    };
                    p.answer(Answer::Signer { id, answer }, Ms(10));
                    let _ = p.take_ops();
                    return (p, HeadRead::from_record(&record).expect("reads"), put);
                }
                other => panic!("unexpected before the sign: {other:?}"),
            }
        }
    }
    panic!("the page never asked the signer");
}

/// The UPDATE answered: the read-back GET goes out (the setup asserts it).
fn read_back_out(p: &mut Page) {
    p.answer(Answer::Updated { label: Label::Head }, Ms(11));
    assert!(p.take_ops().contains(&Op::ReadHead { label: Label::Head }), "THE SETUP: the read-back GET did not go out");
}

/// How many times the engine told each write `Published`.
fn published(p: &mut Page) -> BTreeMap<WriteId, usize> {
    let mut n = BTreeMap::new();
    for (_, w, s) in p.take_notices() {
        if s == State::Published {
            *n.entry(w).or_default() += 1;
        }
    }
    n
}

/// **E1 then E4:** the push confirms; the read-back GET, already on the wire, answers after. Published once. The
/// ORDER pin (the architect on sdk#414): the confirmation withdrew the read-back GET, and its late answer is
/// DROPPED, as any withdrawn request's is (the deadline table: answer x withdrawn -> no end, no sample, no re-arm)
/// -- so here the engine hears ONE confirmation, and its take is pinned by the other order.
#[test]
fn a_push_then_the_read_backs_answer_confirm_once() {
    let (mut p, mine, _) = at_update(false);
    read_back_out(&mut p);
    p.head_pushed(mine.clone());
    assert!(!p.deadlines.contains_key(&Waiting::ReadBack(Label::Head)), "the confirmation did not withdraw the read-back GET");
    p.answer(Answer::Head { label: Label::Head, read: Some(mine.clone()) }, Ms(12));
    assert_eq!(published(&mut p), BTreeMap::from([(WriteId(1), 1)]), "the commit was not confirmed exactly once (E1 then E4)");
}

/// **E4 then E1:** the read-back's answer confirms; the node's push of the same head arrives after. Published once.
#[test]
fn a_read_backs_answer_then_the_push_confirm_once() {
    let (mut p, mine, _) = at_update(false);
    read_back_out(&mut p);
    p.answer(Answer::Head { label: Label::Head, read: Some(mine.clone()) }, Ms(12));
    p.head_pushed(mine.clone());
    assert_eq!(published(&mut p), BTreeMap::from([(WriteId(1), 1)]), "the commit was not confirmed exactly once (E4 then E1)");
}

/// THE ROOT IS PART OF A CONFIRMATION: the signer answers `AlreadySigned` with a record ANOTHER page of this key
/// made at the same seq under another root, and the read-back shows it. That is not this commit (the engine's
/// take checks the seq only): no `Published`.
#[test]
fn the_same_seq_under_another_root_is_not_a_confirmation() {
    let (mut p, theirs, _) = at_update_signed(false, Some([9u8; 32]));
    read_back_out(&mut p);
    p.answer(Answer::Head { label: Label::Head, read: Some(theirs.clone()) }, Ms(12));
    p.head_pushed(theirs.clone());
    assert_eq!(published(&mut p), BTreeMap::new(), "a head under another root was taken as this commit's confirmation");
}

/// Answer every op until the page is quiet, signing heads with the test key; the head a read-back sees is the
/// last one signed.
fn settle(p: &mut Page) {
    let mut last: Option<Vec<u8>> = None;
    for _ in 0..40 {
        let ops = p.take_ops();
        if ops.is_empty() {
            return;
        }
        for op in ops {
            match op {
                Op::Put { id, .. } => p.answer(Answer::PutOk(id), Ms(20)),
                Op::AskHeld { batch, ids } => p.answer(Answer::Held { batch, present: vec![true; ids.len()] }, Ms(20)),
                Op::Sign { id, seq, root, ledger, .. } => {
                    let record = sign(seq, &root, &ledger);
                    last = Some(record.clone());
                    p.answer(Answer::Signer { id, answer: signer_proto::Answer::Signed(record) }, Ms(20));
                }
                Op::Update { label: Label::Head, .. } => p.answer(Answer::Updated { label: Label::Head }, Ms(20)),
                Op::ReadHead { label: Label::Head } => {
                    let read = last.as_deref().and_then(HeadRead::from_record);
                    p.answer(Answer::Head { label: Label::Head, read }, Ms(20));
                }
                other => panic!("unexpected while settling: {other:?}"),
            }
        }
    }
    panic!("the page did not settle");
}

/// THE CROSS-COMMIT CELL (the architect's pin on sdk#414): the confirming step itself releases the NEXT commit's
/// head (a write queued behind the first; its blocks already on the node, so nothing holds its head back) --
/// the owed head is replaced inside the step, before `drop_dead_head` runs after it. The new owed head and its
/// sign wait survive; the confirmed one's waits end with it (the push path: its read-back GET was still out); the
/// next commit publishes.
fn the_next_head_survives_the_confirming_step(by_push: bool) {
    // The twin learns the second commit's blocks: the same writes, driven to the second commit's sign.
    let (mut twin, first, before) = at_update(true);
    read_back_out(&mut twin);
    twin.answer(Answer::Head { label: Label::Head, read: Some(first.clone()) }, Ms(12));
    let mut next = BTreeSet::new();
    for _ in 0..20 {
        for op in twin.take_ops() {
            match op {
                Op::Put { id, .. } => {
                    next.insert(id);
                    twin.answer(Answer::PutOk(id), Ms(13));
                }
                Op::AskHeld { batch, ids } => twin.answer(Answer::Held { batch, present: vec![true; ids.len()] }, Ms(13)),
                _ => {}
            }
        }
    }
    let next: BTreeSet<Cid> = next.difference(&before).copied().collect();
    assert!(!next.is_empty(), "THE SETUP: the twin's second commit put no block of its own");

    let (mut p, mine, _) = at_update(true);
    read_back_out(&mut p);
    // The second commit's blocks are on the node already (answered earlier): its head waits on nothing.
    p.confirmed.extend(next.iter().copied());
    if by_push {
        p.head_pushed(mine.clone());
    } else {
        p.answer(Answer::Head { label: Label::Head, read: Some(mine.clone()) }, Ms(12));
    }
    let o = p.pubs.head().owed().expect("the next commit's owed head was dropped by the confirming step");
    assert_eq!(o.seq, mine.seq + 1, "THE SETUP: the confirming step did not release the next commit's head");
    assert!(p.deadlines.contains_key(&Waiting::Sign(Label::Head)), "the next commit's sign wait was ended with the confirmed head");
    assert!(!p.deadlines.contains_key(&Waiting::ReadBack(Label::Head)), "the confirmed head's read-back wait outlived it");
    if by_push {
        // The first head's read-back GET answers late: nothing to confirm, nothing to count.
        p.answer(Answer::Head { label: Label::Head, read: Some(mine.clone()) }, Ms(13));
    }
    settle(&mut p);
    assert_eq!(p.engine_published().0, mine.seq + 1, "the next commit did not publish");
    assert_eq!(published(&mut p), BTreeMap::from([(WriteId(1), 1), (WriteId(2), 1)]), "each write was not published exactly once");
}

#[test]
fn the_next_commits_head_survives_a_read_back_confirming_the_one_before() {
    the_next_head_survives_the_confirming_step(false);
}

#[test]
fn the_next_commits_head_survives_a_push_confirming_the_one_before() {
    the_next_head_survives_the_confirming_step(true);
}
