use super::*;

/// A HEAD BELOW THE PUBLISHED-HEAD FLOOR IS AN ANSWER, NOT SILENCE (the
/// architect on sdk#354): it ends the head read it answers and adopts
/// nothing -- the read is PARKED at the one backoff, as a GET answered
/// without its block is. So coming due is no timeout: the RTO does not
/// back off and the window does not halve, and the head is asked again.
/// A later answer at the floor is adopted. Mutant "drop the answer before
/// it ends the read" -> red: the read times out as silence.
#[test]
fn a_head_below_the_floor_parks_the_read_and_a_later_one_at_it_is_adopted() {
    let mut p = Page::new(Params::default(), PutPath::Page);
    p.set_head_floor(2);
    assert!(p.take_ops().contains(&Op::ReadHead { label: Label::Head }), "THE CONTROL: the page did not read its head");
    let sent = p.deadlines.get(&Waiting::RecoverHead).map(|d| d.sent);
    assert_eq!(sent, Some(true), "THE CONTROL: the head read is not on the wire");

    p.answer(Answer::Head { label: Label::Head, read: Some(HeadRead::from((1, [1u8; 32]))) }, Ms(10));
    let parked = p.deadlines.get(&Waiting::RecoverHead).map(|d| (d.sent, d.at));
    let (sent, due) = parked.expect("a head below the floor dropped the head read instead of parking it");
    assert!(!sent, "a head below the floor left the read on the wire, to time out as silence");
    assert!(!p.recovered(), "a head below the floor was adopted");
    let (rto, window) = (p.rto.rto_ms(), p.window.size());
    p.tick(Ms(due));
    assert_eq!((p.rto.rto_ms(), p.window.size()), (rto, window), "the parked head read coming due was counted as a timeout");
    assert!(p.take_ops().contains(&Op::ReadHead { label: Label::Head }), "the parked head read was not asked again");
    assert_eq!(p.head_floor_wait(), Some((2, Some(1), 1)));

    p.answer(Answer::Head { label: Label::Head, read: Some(HeadRead::from((2, [2u8; 32]))) }, Ms(due + 10));
    assert!(p.recovered(), "a head at the floor was not adopted");
    assert_eq!(p.head_floor_wait(), None);
}
