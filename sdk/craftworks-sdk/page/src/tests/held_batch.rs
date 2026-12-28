//! THE BATCHED `Held` (sdk#455): asks go out as ONE op per up to `signer_proto::MAX_HELD` ids, answered per id.

use super::*;

fn held_ops(p: &mut Page) -> Vec<(u32, Vec<Cid>)> {
    p.take_ops().into_iter().filter_map(|o| match o { Op::AskHeld { batch, ids } => Some((batch, ids)), _ => None }).collect()
}

fn ids(n: usize) -> Vec<Cid> {
    (0..n).map(|i| { let mut c = [0u8; 32]; c[..8].copy_from_slice(&(i as u64 + 1).to_be_bytes()); c }).collect()
}

fn asked(p: &mut Page, ids: &[Cid]) {
    p.carry_out(ids.iter().map(|id| Effect::ConfirmHeld { id: *id }).collect());
}

/// **200 ids -> 2 ops (128 + 72), and each id's answer is its own.** ConfirmHeld for 200 ids in one step (injected:
/// the engine waits on none of them). Answered: present confirms; absent ENDS the ask of an id nobody waits on,
/// and touches no batch-mate. (An absent id the engine DOES wait on backs off alone: `model.rs`
/// `a_foreign_members_absent_...`, on real engine state.) Mutant "one op per id" -> 200 ops -> red on the COUNT.
#[test]
fn two_hundred_ids_are_two_ops_and_answers_map_by_id() {
    let mut p = Page::new(Params::default(), PutPath::Page);
    let _ = p.take_ops();
    let all = ids(200);
    asked(&mut p, &all);
    let ops = held_ops(&mut p);
    println!("200 ids asked: {} Held op(s), sizes {:?}", ops.len(), ops.iter().map(|(_, i)| i.len()).collect::<Vec<_>>());
    assert_eq!(ops.iter().map(|(_, i)| i.len()).collect::<Vec<_>>(), vec![signer_proto::MAX_HELD, 200 - signer_proto::MAX_HELD], "200 ids were not asked as 2 ops of MAX_HELD and the rest");
    let mut sent: Vec<Cid> = ops.iter().flat_map(|(_, i)| i.clone()).collect();
    sent.sort();
    assert_eq!(sent, all, "not every id was asked exactly once");
    for (batch, ids) in &ops {
        let present = ids.iter().map(|id| id[7] % 2 == 0).collect();
        p.answer(Answer::Held { batch: *batch, present }, Ms(1));
    }
    for id in &all {
        if id[7] % 2 == 0 {
            assert!(p.confirmed.contains(id), "an id answered present was not confirmed");
            assert!(!p.held_again.contains_key(id));
        } else {
            assert!(!p.confirmed.contains(id), "an id answered absent was confirmed (another id's answer)");
            assert!(!p.held_again.contains_key(id), "an absent id nobody waits on is still asked");
        }
    }
    assert!(held_ops(&mut p).is_empty(), "an id nobody waits on was asked again");
}

/// **An id the engine DOES wait on backs off when absent** (real engine state): a Wrapper-path page's own pending
/// commit block, its PUT answered, asked `Held`, answered ABSENT -> one absent counted and asked again on the
/// backoff, never ended. Mutant "the engine waits on nothing" -> the ask ends -> red.
#[test]
fn an_awaited_block_answered_absent_backs_off() {
    let mut p = Page::new(Params::default(), PutPath::Wrapper);
    p.write(ClientId(1), WriteId(1), vec![(b"k".to_vec(), WriteOp::Put(b"v".to_vec()))]);
    let mut put = None;
    for _ in 0..20 {
        for op in p.take_ops() {
            match op {
                Op::ReadHead { label: Label::Head } => p.answer(Answer::Head { label: Label::Head, read: None }, Ms(10)),
                Op::Put { id, .. } if put.is_none() => put = Some(id),
                _ => {}
            }
        }
    }
    let id = put.expect("THE SETUP: no block PUT went out");
    assert!(p.engine.awaits_confirmation(&id), "THE SETUP: the engine does not wait on its own pending block");
    p.answer(Answer::PutOk(id), Ms(20));
    let ops = held_ops(&mut p);
    assert_eq!(ops.iter().map(|(_, i)| i.clone()).collect::<Vec<_>>(), vec![vec![id]], "THE SETUP: the answered PUT was not asked Held");
    p.answer(Answer::Held { batch: ops[0].0, present: vec![false] }, Ms(21));
    assert_eq!(p.held_again.get(&id).map(|(_, n)| *n), Some(1), "an absent block the engine waits on did not back off");
    p.tick(Ms(21 + rto::RTO_MAX_MS as u64 + 1));
    assert!(held_ops(&mut p).iter().any(|(_, i)| i.contains(&id)), "an absent block the engine waits on was not asked again");
}

/// **A WITHDRAWN id a batch in flight still carries is not asked again** (the architect, on #459): ConfirmHeld x,
/// its batch sent, x withdrawn, then the batch answers ABSENT for x -- nobody waits on x (the engine's own record,
/// `awaits_confirmation`), so no backoff entry and no later ask. Mutant "absent always backs off" -> red.
#[test]
fn a_withdrawn_id_answered_absent_is_not_asked_again() {
    let mut p = Page::new(Params::default(), PutPath::Page);
    let _ = p.take_ops();
    let x = ids(1)[0];
    asked(&mut p, &[x]);
    let ops = held_ops(&mut p);
    assert_eq!(ops.len(), 1, "THE SETUP: x was not asked");
    p.carry_out(vec![Effect::Withdraw { id: x }]);
    p.answer(Answer::Held { batch: ops[0].0, present: vec![false] }, Ms(1));
    assert!(!p.held_again.contains_key(&x), "a withdrawn id answered absent was queued to be asked again");
    p.tick(Ms(rto::RTO_MAX_MS as u64 * 4));
    assert!(held_ops(&mut p).is_empty(), "a withdrawn id was asked again");
}

/// **A silent batch is sent AGAIN as the SAME op** (rule 7): same batch, same ids, one op -- never re-split.
#[test]
fn a_silent_batch_is_sent_again_as_the_same_op() {
    let mut p = Page::new(Params::default(), PutPath::Page);
    let _ = p.take_ops();
    asked(&mut p, &ids(3));
    let first = held_ops(&mut p);
    assert_eq!(first.len(), 1);
    p.tick(Ms(rto::RTO_MAX_MS as u64 + 1));
    let again = held_ops(&mut p);
    assert_eq!(again, first, "the silent batch was not re-sent as the same op");
}

/// **An id asked while its batch is in flight JOINS it:** no second op; the batch's answer is its answer.
#[test]
fn an_id_asked_again_while_in_flight_joins_its_batch() {
    let mut p = Page::new(Params::default(), PutPath::Page);
    let _ = p.take_ops();
    let two = ids(2);
    asked(&mut p, &two);
    let ops = held_ops(&mut p);
    assert_eq!(ops.len(), 1);
    p.ask_held(two[0]);
    assert!(held_ops(&mut p).is_empty(), "an id already in flight was asked in a second op");
    p.answer(Answer::Held { batch: ops[0].0, present: vec![true, true] }, Ms(1));
    assert!(two.iter().all(|id| p.confirmed.contains(id)));
}

/// **A SHORT answer is never silent** (the architect): the ids past its end are UNKNOWN -- neither confirmed nor
/// counted absent -- asked again in the next op, and counted; loud in debug.
#[test]
fn a_short_answer_asks_the_rest_again_and_is_counted() {
    let mut p = Page::new(Params::default(), PutPath::Page);
    let _ = p.take_ops();
    p.record_into(256);
    let five = ids(5);
    asked(&mut p, &five);
    let ops = held_ops(&mut p);
    let loud = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| p.answer(Answer::Held { batch: ops[0].0, present: vec![true, false, true] }, Ms(1))));
    assert_eq!(loud.is_err(), cfg!(debug_assertions), "a short answer is not loud in debug (or panics in release)");
    use instrument::Record;
    let short = p.recording().expect("recording").events().into_iter().filter(|e| matches!(e, instrument::Event::Counter { entry: instrument::Entry { key: instrument::vocab::Key::DroppedMsgs, value }, .. } if *value == instrument::vocab::DropReason::ShortAnswer.code())).count();
    assert_eq!(short, 2, "the 2 unanswered ids were not recorded as ShortAnswer");
    assert!(p.confirmed.contains(&five[0]) && p.confirmed.contains(&five[2]));
    assert!(!p.confirmed.contains(&five[3]) && !p.held_again.contains_key(&five[3]), "an unknown id was taken as present or absent");
    let again = held_ops(&mut p);
    assert_eq!(again.iter().map(|(_, i)| i.clone()).collect::<Vec<_>>(), vec![vec![five[3], five[4]]], "the unknown ids were not asked again in one op");
}
