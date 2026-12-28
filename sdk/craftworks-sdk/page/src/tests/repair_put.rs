use super::*;

/// A block rebuilt from its group is PUT through the one sender, and its answer is NOBODY's commit (the
/// architect's (b) on sdk#331): it confirms nothing a commit or a head's `after` waits on. When a commit puts
/// the same block, the answer is the commit's again.
#[test]
fn a_repair_puts_answer_confirms_nothing() {
    let mut p = Page::new(Params::default(), PutPath::Page);
    let (id, bytes) = ([7u8; 32], b"rebuilt".to_vec());
    p.carry_out(vec![Effect::PutRepaired { id, bytes: bytes.clone() }]);
    let puts: Vec<Op> = p.take_ops().into_iter().filter(|o| matches!(o, Op::Put { .. })).collect();
    assert_eq!(puts, vec![Op::Put { id, bytes: bytes.clone() }], "the repair was not PUT through the sender");
    assert!(p.deadlines.contains_key(&Waiting::Put(id)), "the repair PUT has no deadline: it would not be re-sent");
    p.answer(Answer::PutOk(id), Ms(1));
    assert!(!p.confirmed.contains(&id), "a repair PUT's answer confirmed the block for the commits");
    assert!(!p.deadlines.contains_key(&Waiting::Put(id)), "the answered repair PUT is still waiting");

    // The same block, then put by a commit: its answer is the commit's.
    p.carry_out(vec![Effect::PutBlock { id, bytes: bytes.clone(), after: Vec::new() }]);
    p.answer(Answer::PutOk(id), Ms(2));
    assert!(p.confirmed.contains(&id), "a commit's PUT of a once-repaired block was not confirmed");
}

/// RACE PUT's condition (a) (COMMIT-LIFE §P, the architect): a repair
/// re-PUT is NEVER in the race set a head waits on. The engine builds
/// `UpdateHead::after` from what it was told is confirmed, and the page
/// never tells it a repair's answer; here the page's side: a head whose
/// `after` names a block that only a REPAIR has put stays held -- no
/// signer request -- until a commit's own PUT of it is answered.
#[test]
fn a_head_is_never_released_by_a_repair_puts_answer() {
    let mut p = Page::new(Params::default(), PutPath::Page);
    let _ = p.take_ops();
    let (id, bytes) = ([7u8; 32], b"rebuilt".to_vec());
    p.carry_out(vec![Effect::PutRepaired { id, bytes: bytes.clone() }]);
    p.answer(Answer::PutOk(id), Ms(1));
    let _ = p.take_ops();
    let (pseq, base) = p.engine_published();
    p.held.push((BTreeSet::from([id]), Effect::UpdateHead { seq: pseq + 1, root: [3u8; 32], base, after: vec![id] }));
    p.release();
    assert!(!p.take_ops().iter().any(|o| matches!(o, Op::Sign { .. })), "a head was released by a REPAIR PUT's answer");
    // The commit's own PUT of the block is answered: the head goes.
    p.carry_out(vec![Effect::PutBlock { id, bytes, after: Vec::new() }]);
    p.answer(Answer::PutOk(id), Ms(2));
    assert!(p.take_ops().iter().any(|o| matches!(o, Op::Sign { .. })), "the commit's own PUT answer did not release the head to be signed");
}
