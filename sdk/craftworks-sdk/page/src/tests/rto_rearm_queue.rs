use super::*;

/// THE QUEUE (the architect, sdk#378): the node answers one client's ops
/// one at a time (F61), so a batch's answers arrive spread out, the first
/// the fastest. With the RTO at its ceiling, 13 PUTs go at once; 12 are
/// answered every 175 ms from 100 ms on, one never is. No answered
/// sibling is ever re-sent -- none is declared lost while the others keep
/// answering -- and the lost one is re-sent one RTO after the LAST answer.
#[test]
fn a_serialised_batch_re_sends_only_the_lost_put_one_rto_after_the_last_answer() {
    let mut p = Page::new(Params::default(), PutPath::Page);
    // THE COLD OPEN, through the real path: the opening head read times out until the RTO is at its
    // ceiling, then is answered on a RE-send -- no sample (Karn), so the batch meets the ceiling.
    while p.rto.rto_ms() < rto::RTO_MAX_MS as u64 {
        let due = p.deadlines[&Waiting::RecoverHead].at;
        p.tick(Ms(due));
        let _ = p.take_ops();
    }
    let start = p.now;
    p.answered(&Waiting::RecoverHead);
    assert_eq!(p.rto.rto_ms(), rto::RTO_MAX_MS as u64, "THE SETUP: the RTO is not at its ceiling");
    assert!(p.rto.srtt_ms().is_none(), "THE SETUP: a sample was taken before the batch");
    let ids: Vec<[u8; 32]> = (1..=13u8).map(|i| [i; 32]).collect();
    let lost = ids[12];
    for id in &ids {
        p.send(Waiting::Put(*id), Op::Put { id: *id, bytes: vec![id[0]] });
    }
    let _ = p.take_ops();
    let mut resent: Vec<u8> = Vec::new();
    let mut last = 0;
    for (i, id) in ids[..12].iter().enumerate() {
        let t = start + 100 + 175 * i as u64;
        p.tick(Ms(t));
        resent.extend(p.take_ops().iter().filter_map(|o| match o { Op::Put { id, .. } => Some(id[0]), _ => None }));
        p.now = t;
        p.answered(&Waiting::Put(*id));
        last = t;
    }
    assert!(resent.is_empty(), "answered siblings were declared lost and re-sent: {resent:?}");
    let rto = p.rto.rto_ms();
    println!("  12 answered 175 ms apart, last at {last}; rto {rto}; the lost PUT due at {}", p.deadlines[&Waiting::Put(lost)].at);
    assert_eq!(p.deadlines[&Waiting::Put(lost)].at, last + rto, "the lost PUT is not due one RTO after the last answer");
    p.tick(Ms(last + rto));
    assert!(p.take_ops().contains(&Op::Put { id: lost, bytes: vec![13] }), "the lost PUT was not re-sent at last answer + RTO");
}

/// sdk#390: the node answers one client's ops in ONE sequence, ~37 ms
/// each (F61), so an op's wait is its place in that queue. After a FAST
/// sample (the opening head read, 5 ms) the RTO is at its floor; a batch
/// of 13 PUTs sent at once is answered one every 37 ms, one never is. No
/// answered sibling is re-sent -- each was still in the node's queue --
/// and the lost one is still re-sent within an RTO of the last answer
/// (#386's guarantee).
#[test]
fn after_a_fast_sample_a_serialised_batch_re_sends_only_the_lost_put() {
    let mut p = Page::new(Params::default(), PutPath::Page);
    p.now = 5;
    p.answered(&Waiting::RecoverHead);
    assert_eq!(p.rto.srtt_ms(), Some(5.0), "THE SETUP: the opening head read was not a 5 ms sample");
    println!("  after the fast sample: rto {} ms", p.rto.rto_ms());
    let ids: Vec<[u8; 32]> = (1..=13u8).map(|i| [i; 32]).collect();
    let lost = ids[12];
    let start = 1_000;
    p.now = start;
    for id in &ids {
        p.send(Waiting::Put(*id), Op::Put { id: *id, bytes: vec![id[0]] });
    }
    let _ = p.take_ops();
    let mut resent: Vec<(u64, u8)> = Vec::new();
    let mut last = 0;
    for (i, id) in ids[..12].iter().enumerate() {
        let t = start + 37 * (i as u64 + 1);
        // Every ms between answers: a deadline due inside the gap fires in it.
        for ms in last.max(start) + 1..=t {
            p.tick(Ms(ms));
            resent.extend(p.take_ops().iter().filter_map(|o| match o { Op::Put { id, .. } => Some((ms, id[0])), _ => None }));
        }
        p.now = t;
        p.answered(&Waiting::Put(*id));
        last = t;
    }
    println!("  12 answered 37 ms apart, last at {last}; rto {}; re-sent (ms, put): {resent:?}", p.rto.rto_ms());
    assert!(resent.is_empty(), "siblings still in the node's queue were re-sent: {resent:?}");
    let rto = p.rto.rto_ms();
    // Only an answer to an op sent into an EMPTY queue is a sample: a queued one times its wait too.
    assert!(rto < 200, "the batch's queue waits were taken as RTT samples: rto {rto} ms");
    let due = p.deadlines[&Waiting::Put(lost)].at;
    assert!(due <= last + rto, "the lost PUT is due at {due}, later than an RTO ({rto} ms) after the last answer ({last})");
    p.tick(Ms(due));
    assert!(p.take_ops().contains(&Op::Put { id: lost, bytes: vec![13] }), "the lost PUT was not re-sent at {due}");
}
