use super::*;

/// A page whose opening head read was answered on its first send after
/// 5 ms: the RTO at its floor, nothing on the wire.
fn fast() -> Page {
    fast_at(0)
}

/// [`fast`] on a page whose clock starts at `origin` (the browser's is `Date.now()`, EPOCH ms: #397's lesson).
fn fast_at(origin: u64) -> Page {
    let mut p = Page::new_at(Params::default(), PutPath::Page, Ms(origin));
    p.now = origin + 5;
    p.answered(&Waiting::RecoverHead);
    assert_eq!(p.rto.rto_ms(), rto::RTO_FLOOR_MS as u64, "THE SETUP: the RTO is not at its floor");
    p
}

const EPOCH_MS: u64 = 1_790_253_181_367;

/// sdk#390 (i), the architect's amendment: UNDER LOAD no op is sent into an empty queue, so nothing samples -- and
/// a sample was the only thing that ended the back-off (seed 39's shape: a page sat at the 60 s ceiling for 38 s
/// while answers kept arriving). A QUEUED first send's answer ends the back-off, and is still no sample. Mutant
/// "a queued answer does not clear" -> red.
#[test]
fn under_load_a_queued_answer_ends_the_back_off_without_sampling() {
    let mut p = Page::unstarted(Params::default(), PutPath::Page, Ms(EPOCH_MS));
    for _ in 0..10 {
        p.rto.timed_out();
    }
    assert_eq!(p.rto.rto_ms(), rto::RTO_MAX_MS as u64, "THE SETUP: the RTO is not at its ceiling");
    p.now = EPOCH_MS + 1_000;
    for i in 1..=3u8 {
        put(&mut p, i);
    }
    // The SECOND put is answered: it was queued behind the first, so it is no sample -- but the back-off ends.
    p.now = EPOCH_MS + 1_074;
    p.answered(&Waiting::Put([2; 32]));
    assert_eq!(p.rto.srtt_ms(), None, "a queued answer was taken as an RTT sample");
    assert_eq!(p.rto.rto_ms(), rto::RTO_INITIAL_MS as u64, "the back-off did not end on a queued first-send answer");
}

fn put(p: &mut Page, i: u8) {
    p.send(Waiting::Put([i; 32]), Op::Put { id: [i; 32], bytes: vec![i] });
}

/// sdk#390 (b): ANY answer re-arms the first sends, a RE-SEND's too -- no
/// sample, but the queue is one shorter. A PUT is lost and re-sent; a
/// batch of 3 goes out behind it, each armed an RTO per place. The
/// re-send is answered: every op of the batch moves up one place, timed
/// from that answer. Mutant "re-arm only on a sample" -> red.
///
/// (A whole batch the node DROPS cannot show it: the head's timeout
/// doubles the RTO, so from the head's re-send answer each op's place is
/// timed at twice the RTO it was armed at -- never earlier than `armed`.)
#[test]
fn a_resends_answer_moves_the_batch_behind_it_up_one_place() {
    let mut p = fast();
    p.now = 1_000;
    put(&mut p, 9);
    p.tick(Ms(1_100));
    assert!(p.take_ops().contains(&Op::Put { id: [9; 32], bytes: vec![9] }), "THE SETUP: the lost PUT was not re-sent");
    let rto = p.rto.rto_ms();
    for i in 1..=3u8 {
        put(&mut p, i);
    }
    let _ = p.take_ops();
    let armed: Vec<u64> = (1..=3u8).map(|i| p.deadlines[&Waiting::Put([i; 32])].at).collect();
    assert_eq!(armed, vec![1_100 + 2 * rto, 1_100 + 3 * rto, 1_100 + 4 * rto], "THE SETUP: the batch is not armed an RTO per place behind the re-send");
    p.now = 1_110;
    p.answered(&Waiting::Put([9; 32]));
    assert_eq!(p.rto.rto_ms(), rto, "a re-send's answer was taken as a sample");
    let at: Vec<u64> = (1..=3u8).map(|i| p.deadlines[&Waiting::Put([i; 32])].at).collect();
    println!("  rto {rto}; batch armed {armed:?}; after the re-send's answer {at:?}");
    assert_eq!(at, vec![1_110 + rto, 1_110 + 2 * rto, 1_110 + 3 * rto], "the batch did not move up one place on the re-send's answer");
}

/// sdk#390: A SLOW OP AT THE HEAD costs ITS re-send, not the queue's. A
/// batch of 3 after a fast sample; the first is answered at 37 ms, the
/// second takes 187 ms -- past an RTO from that answer, so it times out
/// and is re-sent (it is the head: nothing can tell slow from lost). The
/// third, one place behind it, keeps an RTO for its place and is answered
/// on its first send. Mutant "re-arm at one RTO whatever the place" ->
/// red: the third is re-sent with the head.
#[test]
fn a_slow_head_is_re_sent_alone_and_the_op_behind_it_is_not() {
    // At a small clock AND at the browser's epoch clock (#397's lesson): the same rounds, the same re-sends.
    for o in [0, EPOCH_MS] {
        let mut p = fast_at(o);
        p.now = o + 1_000;
        for i in 1..=3u8 {
            put(&mut p, i);
        }
        let _ = p.take_ops();
        let mut resent: Vec<(u64, u8)> = Vec::new();
        let mut rto_after_first = 0;
        for ms in 1_001..=1_300u64 {
            p.tick(Ms(o + ms));
            resent.extend(p.take_ops().iter().filter_map(|op| match op { Op::Put { id, .. } => Some((ms, id[0])), _ => None }));
            let answer = match ms { 1_037 => Some(1u8), 1_187 => Some(2), 1_224 => Some(3), _ => None };
            if let Some(i) = answer {
                p.now = o + ms;
                p.answered(&Waiting::Put([i; 32]));
                if i == 1 {
                    rto_after_first = p.rto.rto_ms();
                }
            }
        }
        println!("  origin {o}: rto after the first answer {rto_after_first}; re-sent (ms, put): {resent:?}");
        assert_eq!(resent, vec![(1_037 + rto_after_first, 2)], "origin {o}: not the slow head alone was re-sent");
    }
}

/// sdk#390: a DEAD PATH is still found at one RTO. Position arming waits
/// longer only for ops BEHIND another; the head of the queue times out at
/// one RTO, and only it.
#[test]
fn the_head_of_the_queue_still_times_out_at_one_rto() {
    let mut p = fast();
    let rto = p.rto.rto_ms();
    p.now = 1_000;
    for i in 1..=13u8 {
        put(&mut p, i);
    }
    let _ = p.take_ops();
    let mut resent: Vec<(u64, u8)> = Vec::new();
    for ms in 1_001..=1_000 + rto {
        p.tick(Ms(ms));
        resent.extend(p.take_ops().iter().filter_map(|o| match o { Op::Put { id, .. } => Some((ms, id[0])), _ => None }));
    }
    println!("  rto {rto}; re-sent by 1000 + rto: {resent:?}");
    assert_eq!(resent, vec![(1_000 + rto, 1)], "the head of the queue did not time out alone at one RTO");
}
