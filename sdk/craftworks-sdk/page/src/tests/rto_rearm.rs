use super::*;

/// sdk#378: an op sent while the RTO was backed off to its ceiling is
/// re-sent one NEW RTO after its sibling's answer -- not after the minute
/// it was first given -- while a RE-SEND keeps its backoff.
#[test]
fn a_first_send_is_rearmed_when_a_sample_lowers_the_rto_and_a_resend_is_not() {
    let mut p = Page::new(Params::default(), PutPath::Page);
    // The opening head read answered through the real path: the first PUT goes into an EMPTY queue, so its
    // answer is a sample (sdk#390).
    p.now = 5;
    p.answered(&Waiting::RecoverHead);
    // A cold phase timed out tick after tick: the shared RTO at its ceiling.
    for _ in 0..10 {
        p.rto.timed_out();
    }
    assert_eq!(p.rto.rto_ms(), rto::RTO_MAX_MS as u64, "THE SETUP: the RTO is not at its ceiling");
    let (answered, lost, resend) = ([1u8; 32], [2u8; 32], [3u8; 32]);
    p.now = 1_000;
    p.send(Waiting::Put(answered), Op::Put { id: answered, bytes: vec![1] });
    p.send(Waiting::Put(lost), Op::Put { id: lost, bytes: vec![2] });
    // A re-send: its first send went unanswered.
    p.attempt_of.insert(Waiting::Put(resend), 1);
    p.send(Waiting::Put(resend), Op::Put { id: resend, bytes: vec![3] });
    let _ = p.take_ops();
    let resend_at = p.deadlines[&Waiting::Put(resend)].at;
    assert_eq!(p.deadlines[&Waiting::Put(lost)].at, 1_000 + rto::RTO_MAX_MS as u64, "THE SETUP: the lost PUT was not given the ceiling");
    assert_eq!(p.deadlines[&Waiting::Put(resend)].attempt, 2, "THE SETUP: the re-send is not a second attempt");

    // Its sibling is answered on its first send after 100 ms: a sample, and the RTO falls.
    p.now = 1_100;
    p.answered(&Waiting::Put(answered));
    let rto = p.rto.rto_ms();
    assert!(rto < 1_000, "THE SETUP: the sample did not lower the RTO ({rto} ms)");
    assert_eq!(p.deadlines[&Waiting::Put(lost)].at, 1_100 + rto, "the lost PUT is not due one new RTO after its sibling's answer");
    assert_eq!(p.deadlines[&Waiting::Put(resend)].at, resend_at, "a RE-SEND was pulled in: it keeps its backoff");

    // And it is re-sent one RTO after that answer, not after a minute.
    p.tick(Ms(1_100 + rto));
    let again = p.take_ops();
    assert!(again.contains(&Op::Put { id: lost, bytes: vec![2] }), "the lost PUT was not re-sent at the new RTO: {again:?}");
    assert!(!again.iter().any(|o| matches!(o, Op::Put { id, .. } if *id == resend)), "the re-send went again early");
}
