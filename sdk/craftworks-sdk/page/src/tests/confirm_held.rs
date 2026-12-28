use super::*;

fn asks(p: &mut Page) -> usize {
    p.take_ops().iter().filter(|o| matches!(o, Op::AskHeld { .. })).count()
}

/// Safety gap class 2: `ConfirmHeld` is answered from what the NODE confirmed (`confirmed`, the one holder),
/// never from what the page holds. A block this page's PUT had answered is told at once, with no op; a block in
/// page memory only -- a READ rebuilt it from its group -- is asked of the node.
#[test]
fn a_block_is_confirmed_by_the_node_never_by_page_memory() {
    let mut p = Page::new(Params::default(), PutPath::Page);
    let _ = p.take_ops();
    let (put, rebuilt) = ([7u8; 32], [8u8; 32]);
    p.confirmed.insert(put);
    p.carry_out(vec![Effect::ConfirmHeld { id: put }]);
    assert_eq!(asks(&mut p), 0, "a block the node confirmed was asked about again");
    p.engine.blocks_mut().insert(rebuilt, b"rebuilt from its group");
    p.carry_out(vec![Effect::ConfirmHeld { id: rebuilt }]);
    assert_eq!(asks(&mut p), 1, "a block only in page memory was taken as on the node");
    p.answer(Answer::Held { batch: p.next_held_batch, present: vec![true] }, Ms(1));
    assert!(p.confirmed.contains(&rebuilt), "the node's Held answer did not confirm it");
}

/// RULE 7 for a block the page has NO bytes for (a foreign member it only asks about): absent, it is asked
/// again on the backoff for as long as it takes -- past HELD_ABSENTS, where a block with bytes would be PUT --
/// and never dropped. The absent path (`held_absent`) is driven directly: this engine waits on no injected id,
/// and an absent answer for an id nobody waits on ends its ask (sdk#459). The same, through the answer, on real
/// engine state: `model.rs` `a_foreign_members_absent_...`.
#[test]
fn a_foreign_block_absent_is_asked_again_for_as_long_as_it_takes() {
    let mut p = Page::new(Params::default(), PutPath::Page);
    let _ = p.take_ops();
    let id = [9u8; 32];
    p.carry_out(vec![Effect::ConfirmHeld { id }]);
    assert_eq!(asks(&mut p), 1);
    let mut now = 0u64;
    for n in 0..(HELD_ABSENTS + 3) {
        now += 1;
        p.answered(&Waiting::Held(p.next_held_batch));
        p.held_absent(id, now);
        now += rto::RTO_MAX_MS as u64 + 1;
        p.tick(Ms(now));
        assert_eq!(asks(&mut p), 1, "absent answer {}: the block was not asked again", n + 1);
    }
    assert!(p.put_again.is_empty(), "a block the page has no bytes for was queued to be PUT");
    p.answer(Answer::Held { batch: p.next_held_batch, present: vec![true] }, Ms(now + 1));
    assert!(p.confirmed.contains(&id));
}

/// **HF (sdk#411, the architect):** a FOREIGN member this page FETCHED (its bytes in the store) with a `Held`
/// ask out is pinned: after `HELD_ABSENTS` absent answers the page re-puts it from the store -- its self-heal of
/// another page's straggler -- even at a 1-byte budget, where an eviction pass runs every tick. Mutant "HF
/// unpinned" -> evicted at the first tick -> no heal PUT, only asks for ever -> red.
#[test]
fn a_fetched_foreign_member_with_an_ask_out_is_re_put_from_the_store_under_eviction() {
    let mut p = Page::new(Params { max_page_block_bytes: 1, ..Params::default() }, PutPath::Page);
    let _ = p.take_ops();
    let (id, bytes) = ([9u8; 32], b"another page's straggler, fetched here".to_vec());
    p.engine.blocks_mut().insert(id, &bytes);
    p.carry_out(vec![Effect::ConfirmHeld { id }]);
    assert_eq!(asks(&mut p), 1, "THE SETUP: the foreign member was not asked about");
    let mut now = 0u64;
    let mut healed = false;
    for _ in 0..(HELD_ABSENTS + 3) {
        now += 1;
        // The absent path itself (an injected ConfirmHeld: the engine waits on no such id, sdk#459).
        p.answered(&Waiting::Held(p.next_held_batch));
        p.held_absent(id, now);
        now += rto::RTO_MAX_MS as u64 + 1;
        p.tick(Ms(now));
        healed |= p.take_ops().iter().any(|o| matches!(o, Op::Put { id: x, bytes: b } if *x == id && *b == bytes));
        if healed {
            break;
        }
    }
    assert!(p.blocks().stats().peak_pinned_bytes > 0, "THE SETUP: no eviction pass ran over the pinned block");
    assert!(healed, "a fetched foreign member absent from the node was never re-put from the store (its bytes were evicted)");
}
