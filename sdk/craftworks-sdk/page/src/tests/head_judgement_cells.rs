//! The two cells the one judgement (sdk#396) changed beyond the gap, each forced: a register answer showing a
//! head THIS page's record beats, at a seq ABOVE the one the path was asked about, is never adopted.
use super::*;

const KEY: [u8; 32] = [7u8; 32];

/// THIS page's signed record at `seq` over `value` (the real Register format), and it read as a head.
fn my_record(seq: u64, value: &[u8]) -> (Vec<u8>, HeadRead) {
    let sk = ed25519_dalek::SigningKey::from_bytes(&KEY);
    let params = wire::register_params(&sk.verifying_key().to_bytes(), wire::HEAD_NAME);
    let record = contract_keys::register::head_state(&params, &sk.to_bytes(), seq, value).expect("signs");
    let read = HeadRead::from_record(&record).expect("reads as a head");
    (record, read)
}

/// A head at `mine.seq` under another root whose whole value LOSES the tie-break to `mine`.
fn a_losing_head(mine: &HeadRead) -> HeadRead {
    (1u8..=255)
        .map(|b| HeadRead::from_value(mine.seq, &[b; 32]).expect("a head"))
        .find(|h| h.root() != mine.root() && beats(mine.value(), h.value()))
        .expect("some root loses to mine")
}

/// A page whose opening head read is answered away (so an answer reaches only the path under test).
fn page() -> Page {
    let mut p = Page::new(Params::default(), PutPath::Page);
    p.answered(&Waiting::RecoverHead);
    let _ = p.take_ops();
    p
}

/// **VERIFY, above the signer's seq.** The signer named seq 0 (`NotNext`), the register shows seq 1 under a root
/// THIS page's record at seq 1 beats. Mine is LANDED (its UPDATE, my record's bytes), never adopted. The old
/// verify judged the tie-break only AT the signer's seq and adopted above it. Mutant "land only at the signer's
/// seq (`==`)" -> no UPDATE of mine -> red.
#[test]
fn a_verify_above_the_signers_seq_lands_a_head_my_record_beats_and_adopts_nothing() {
    let mut p = page();
    let (record, mine) = my_record(1, &[0xAA; 32]);
    p.my_records.insert(1, (mine.root(), record.clone()));
    let theirs = a_losing_head(&mine);
    let base = p.published().1;
    p.pubs.set_head_for_test(Life::Verifying { owed: Owed { seq: 1, root: [0x11; 32], base }, named: (0, [0u8; 32]), tries: 0, at: None });
    p.send(Waiting::Verify, Op::ReadHead { label: Label::Head });
    let _ = p.take_ops();
    let before = p.published();
    p.answer(Answer::Head { label: Label::Head, read: Some(theirs.clone()) }, Ms(10));
    assert_ne!(p.published(), (theirs.seq, theirs.root()), "verify adopted a head this page's own record beats");
    assert_eq!(p.published(), before, "verify moved the head on a head this page's own record beats");
    let ops = p.take_ops();
    assert!(ops.iter().any(|o| matches!(o, Op::Update { label: Label::Head, state } if *state == record)), "my winning record was not landed (its UPDATE): {ops:?}");
}

/// **READ-BACK, above the owed seq.** This page owes seq 1; the register shows seq 2 under a root THIS page's
/// record at seq 2 beats. Not adopted: the commit stays owed, and it is read again (a stale read counted). The
/// old read-back judged the tie-break only AT the owed seq and took anything above it as a conflict. Mutant "the
/// read-back adopts MineWins (HeadConflict)" -> the owed commit is dropped -> red.
#[test]
fn a_read_back_above_the_owed_seq_never_adopts_a_head_my_record_beats() {
    let mut p = page();
    let (record1, owed) = my_record(1, &[0xAA; 32]);
    let (record2, mine2) = my_record(2, &[0xBB; 32]);
    p.my_records.insert(1, (owed.root(), record1.clone()));
    p.my_records.insert(2, (mine2.root(), record2));
    p.pubs.set_head_for_test(Life::Written { owed: Owed { seq: 1, root: owed.root(), base: [0u8; 32] }, record: record1, stale: 0 });
    let theirs = a_losing_head(&mine2);
    p.send(Waiting::ReadBack(Label::Head), Op::ReadHead { label: Label::Head });
    let _ = p.take_ops();
    p.answer(Answer::Head { label: Label::Head, read: Some(theirs.clone()) }, Ms(10));
    assert_ne!(p.published(), (theirs.seq, theirs.root()), "the read-back adopted a head this page's own record beats");
    let Life::Written { owed: o, stale, .. } = p.pubs.head() else { panic!("the owed commit was dropped for a head this page's own record beats: {:?}", p.pubs.head()) };
    assert_eq!((o.seq, *stale), (1, 1), "the read-back did not read again (one stale read counted)");
}
