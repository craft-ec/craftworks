use super::*;

/// AN OP THE HOST WILL NOT SEND ENDS ITS WAIT, whatever its kind: the
/// wait is found through the deadline `send` recorded, so no kind is left
/// waiting (a match on the op's kind with a `_ => None` arm left a Get or
/// a head read waiting for ever). Every op kind, and a head read under
/// each of its five waits.
#[test]
fn a_not_sent_answer_ends_the_wait_of_every_op_kind() {
    let id = [9u8; 32];
    let sign = Op::Sign { id: 1, prev_seq: 0, prev_root: [0u8; 32], seq: 1, root: id, ledger: Vec::new(), label: Label::Head };
    let cases = vec![
        (Waiting::Put(id), Op::Put { id, bytes: b"x".to_vec() }),
        (Waiting::Get(id), Op::Get { id }),
        (Waiting::Held(1), Op::AskHeld { batch: 1, ids: vec![id] }),
        (Waiting::Sign(Label::Head), sign),
        (Waiting::Update(Label::Head), Op::Update { label: Label::Head, state: b"s".to_vec() }),
        (Waiting::PutApp("k".into()), Op::PutApp { key: "k".into() }),
        (Waiting::Warm, Op::ReadHead { label: Label::Head }),
        (Waiting::RecoverHead, Op::ReadHead { label: Label::Head }),
        (Waiting::Verify, Op::ReadHead { label: Label::Head }),
        (Waiting::ReadBack(Label::Head), Op::ReadHead { label: Label::Head }),
        (Waiting::Hint, Op::ReadHead { label: Label::Head }),
    ];
    for (w, op) in cases {
        let mut p = Page::new(Params::default(), PutPath::Page);
        p.send(w.clone(), op.clone());
        let _ = p.take_ops();
        assert!(p.deadlines.contains_key(&w), "THE CONTROL: {w:?} was not waiting after its send");
        p.answer(Answer::NotSent { op: op.clone(), why: "refused".into() }, Ms(1));
        assert!(!p.deadlines.contains_key(&w), "a NotSent for {op:?} left {w:?} waiting");
    }
}
