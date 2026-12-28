use super::*;

/// A GET the node ANSWERED without the block is PARKED on its own deadline, at the same per-op backoff as a
/// silent one (one backoff, `send`'s): not re-sent at once, holding no window place, and not a timeout when
/// it comes due. One the engine no longer needs ends there instead of going out again.
#[test]
fn a_get_answered_notfound_waits_on_its_own_deadline() {
    let mut p = Page::new(Params::default(), PutPath::Page);
    // The page's OPENING head read answered first, through the real path: the GET goes into an EMPTY queue,
    // so its answer is a sample (sdk#390), and the tick below tests only the parked GET.
    p.now = 5;
    p.answered(&Waiting::RecoverHead);
    let id = [9u8; 32];
    p.send(Waiting::Get(id), Op::Get { id });
    assert!(p.take_ops().contains(&Op::Get { id }), "the GET did not go out");
    p.answer(Answer::GetMissed(id), Ms(10));
    // After the answer: an attempt-1 answer is an RTO sample, and it opens the window.
    let (rto_before, window_before) = (p.rto.rto_ms(), p.window.size());
    let (sent, due) = p.deadlines.get(&Waiting::Get(id)).map(|d| (d.sent, d.at)).expect("a NotFound GET is parked on its deadline, not dropped");
    assert!(!sent, "a parked GET counts as on the wire");
    assert_eq!(due, 10 + p.backoff(1), "parked at a backoff other than send()'s");
    assert_eq!(p.gets_in_flight(), 0, "a parked GET holds a window place");
    assert!(p.take_ops().iter().all(|o| !matches!(o, Op::Get { .. })), "a NotFound GET was re-sent at once");
    p.tick(Ms(due));
    assert_eq!(p.rto.rto_ms(), rto_before, "a parked GET coming due was counted as a timeout");
    assert_eq!(p.window.size(), window_before, "a parked GET coming due halved the window");
    // The engine here waits on nothing: the parked GET ends rather than going out.
    assert!(!p.deadlines.contains_key(&Waiting::Get(id)), "an unneeded parked GET was kept");
    assert!(p.take_ops().iter().all(|o| !matches!(o, Op::Get { .. })), "an unneeded parked GET was sent");
}

/// **A HELD block's audit goes to the NODE, through the page** (the second reviewer on #538): the page holds `b`,
/// an audit wants it -- the FetchBlock arm serves the held bytes as a LOCAL landing (no audit answered), SENDS the
/// GET, and the held sweep leaves that GET alone; only the node's answer answers the audit. Mutants: the arm stepping
/// `BlockArrived` for held bytes, and the sweep's audit guard removed -> red.
#[test]
fn a_held_blocks_audit_is_answered_only_by_the_node() {
    use freenet_prolly::{block_id, kind};
    let mut p = Page::new(Params::default(), PutPath::Page);
    p.now = 5;
    p.answered(&Waiting::RecoverHead);
    let bytes = vec![3u8; 8];
    let id = block_id(kind::RAW, &bytes);
    p.engine.blocks_mut().insert(id, &bytes);
    p.audit_want(id, engine::PassId(2));
    assert!(p.take_audit_answers().is_empty(), "the page's held bytes answered the audit");
    assert!(p.take_ops().contains(&Op::Get { id }), "a held block's audit sent no GET to the node");
    assert!(p.deadlines.contains_key(&Waiting::Get(id)), "the held sweep ended the GET the audit waits on");
    p.answer(Answer::Got { id, bytes }, Ms(20));
    assert_eq!(p.take_audit_answers(), vec![AuditAnswer { id, passes: vec![engine::PassId(2)], verdict: engine::AuditVerdict::Present }]);
}

/// **The due-time backstop's HELD arm spares an audit** (the architect on #538; W7, OP-LIFE E2): a GET parked after
/// a NotFound, the page then HOLDING the block (a repair rebuilt it), and an audit joining the parked GET -- at the
/// due time the GET is SENT, never ended, and the audit is answered by the NODE. Mutant: drop the audits clause at
/// the held arm -> red (the key ends, and the pass waits for an answer that never comes).
#[test]
fn a_parked_get_an_audit_joined_goes_out_at_its_due_time_though_the_block_is_held() {
    use freenet_prolly::{block_id, kind};
    let mut p = Page::new(Params::default(), PutPath::Page);
    p.now = 5;
    p.answered(&Waiting::RecoverHead);
    let bytes = vec![7u8; 8];
    let id = block_id(kind::RAW, &bytes);
    p.send(Waiting::Get(id), Op::Get { id });
    let _ = p.take_ops();
    p.answer(Answer::GetMissed(id), Ms(10));
    assert!(p.deadlines.get(&Waiting::Get(id)).is_some_and(|d| !d.sent), "THE SETUP: the NotFound GET is not parked");
    // The page now holds it (a repair rebuilt it), and an audit joins the parked GET.
    p.engine.blocks_mut().insert(id, &bytes);
    p.audit_want(id, engine::PassId(1));
    assert!(p.take_ops().iter().all(|o| *o != Op::Get { id }), "the audit sent a second GET beside the parked one");
    let due = p.deadlines.get(&Waiting::Get(id)).map(|d| d.at).expect("the parked GET is still there after the audit joined");
    p.tick(Ms(due));
    assert!(p.take_ops().contains(&Op::Get { id }), "the parked GET an audit waits on was ended at its due time: the page holds the block");
    p.answer(Answer::Got { id, bytes }, Ms(due + 5));
    assert_eq!(p.take_audit_answers(), vec![AuditAnswer { id, passes: vec![engine::PassId(1)], verdict: engine::AuditVerdict::Present }], "the node's answer did not reach the audit");
}
