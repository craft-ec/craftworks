use super::*;

/// A RECONNECT (sdk#376, the architect): every op ON THE WIRE went out on
/// the socket that is gone, so each is sent again in the SAME call -- and
/// it is not a timeout: nothing was lost on the path, so the window is not
/// halved, the RTO does not back off, the attempt is what it was, and the
/// re-send's answer is no RTT sample (Karn). A PARKED op was not on the
/// wire and keeps its backoff.
#[test]
fn a_reconnect_resends_every_op_on_the_wire_at_once_and_is_not_a_timeout() {
    let mut p = Page::new(Params::default(), PutPath::Page);
    let ids: Vec<[u8; 32]> = (1..=3u8).map(|i| [i; 32]).collect();
    for id in &ids {
        p.send(Waiting::Get(*id), Op::Get { id: *id });
    }
    let parked = [9u8; 32];
    p.send(Waiting::Get(parked), Op::Get { id: parked });
    let first = p.take_ops();
    assert_eq!(first.iter().filter(|o| matches!(o, Op::Get { .. })).count(), 4, "THE SETUP: the GETs did not go out (within the window)");
    p.answer(Answer::GetMissed(parked), Ms(10));
    let parked_at = p.deadlines[&Waiting::Get(parked)].at;
    let (rto, window) = (p.rto.rto_ms(), p.window.size());
    let attempts: Vec<u32> = ids.iter().map(|id| p.deadlines[&Waiting::Get(*id)].attempt).collect();

    p.reconnected(Ms(50));
    let again = p.take_ops();
    for id in &ids {
        assert!(again.contains(&Op::Get { id: *id }), "a GET on the wire was not re-sent on the reconnect: {again:?}");
    }
    assert!(!again.contains(&Op::Get { id: parked }), "a PARKED GET (not on the wire) was re-sent");
    assert_eq!(p.deadlines[&Waiting::Get(parked)].at, parked_at, "a parked GET lost its backoff");
    assert_eq!(p.window.size(), window, "the reconnect halved the window, as if the path were congested");
    assert_eq!(p.rto.rto_ms(), rto, "the reconnect backed the RTO off");
    let after: Vec<u32> = ids.iter().map(|id| p.deadlines[&Waiting::Get(*id)].attempt).collect();
    assert_eq!(after, attempts, "a re-send on the new socket was counted as another attempt");

    // KARN: the re-send's answer, however late, is no RTT sample.
    p.now = 50_000;
    p.answered(&Waiting::Get(ids[0]));
    assert_eq!(p.rto.rto_ms(), rto, "a re-sent op's answer was taken as an RTT sample");
}
