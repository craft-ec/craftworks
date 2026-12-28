//! THE DEADLINE TABLE'S COLUMN "node GET in flight, silent (loopback)" (sdk#447, the architect's ruling). The
//! page→node socket is loopback and the node does not dedupe client GETs, so a GET whose deadline passes while the
//! node's own GET may still be running is SILENT: nothing is re-sent until that node GET is over
//! (`rto::NODE_GET_BOUND_MS`, F64, plus one RTO). Each test names its cell as `row × silent`.
use super::*;
use freenet_prolly::{block_id, kind};

const T0: u64 = 1_790_253_181_367;

fn page() -> Page {
    let mut p = Page::unstarted(Params::default(), PutPath::Page, Ms(T0));
    p.now = T0;
    p
}

fn block(i: u8) -> (Cid, Vec<u8>) {
    let bytes = vec![i; 8];
    (block_id(kind::RAW, &bytes), bytes)
}

fn get(p: &mut Page, id: Cid) {
    p.send(Waiting::Get(id), Op::Get { id });
}

fn put(p: &mut Page, i: u8) {
    p.send(Waiting::Put([i; 32]), Op::Put { id: [i; 32], bytes: vec![i] });
}

fn gets_of(ops: &[Op], id: Cid) -> usize {
    ops.iter().filter(|o| **o == Op::Get { id }).count()
}

/// **A PARITY block a GET brings is KEPT, and its GET ends** (`matches_id` reads the one list of kinds, parity
/// in it; engineer2's test): a race get or a repair GETs a group's parity, and a check that knew no parity took
/// the answer for a miss -- not kept, the GET parked. CONTROL: bytes that are not the id are still a miss (parked,
/// the GET waits: that cell is the OP-LIFE table's, unchanged here). Mutant "PARITY missing from the list" -> red.
#[test]
fn a_parity_block_a_get_brings_is_kept_and_not_asked_again() {
    let mut p = page();
    let bytes = vec![3u8; 40];
    let id = block_id(kind::PARITY, &bytes);
    get(&mut p, id);
    assert_eq!(gets_of(&p.take_ops(), id), 1, "THE SETUP: the GET did not go out");
    p.answer(Answer::Got { id, bytes: bytes.clone() }, Ms(T0 + 5));
    assert_eq!(freenet_prolly::store::Blocks::get(p.blocks(), &id), Some(&bytes[..]), "the parity block was not kept");
    assert!(!p.deadlines.contains_key(&Waiting::Get(id)), "the parity GET still waits (taken for a miss)");

    // CONTROL: bytes that are not the id -> a miss, parked.
    let mut p = page();
    let other = block_id(kind::PARITY, &[4u8; 40]);
    get(&mut p, other);
    let _ = p.take_ops();
    p.answer(Answer::Got { id: other, bytes: bytes.clone() }, Ms(T0 + 5));
    assert!(freenet_prolly::store::Blocks::get(p.blocks(), &other).is_none(), "THE CONTROL: bytes that are not the id were kept");
    assert!(p.deadlines.contains_key(&Waiting::Get(other)), "THE CONTROL: a wrong answer ended the GET");
}

/// Tick to the GET's deadline: it goes SILENT.
fn silence(p: &mut Page, id: Cid) {
    let at = p.deadlines[&Waiting::Get(id)].at;
    p.tick(Ms(at));
    assert!(p.deadlines[&Waiting::Get(id)].silent, "THE SETUP: the GET did not go silent at its deadline");
}

/// **timeout < B, then timeout > B: THE FORCED TEST.** A GET the node never answers is sent ONCE for as long as
/// the node's own GET may run -- no re-send, no RTO back-off, no window halving, at every tick up to 1 ms before
/// `sent + B + rto` -- and at that moment a SECOND GET goes, as attempt 2 on a new node GET. Mutant "re-send on RTO
/// while silent" -> red.
#[test]
fn silence_inside_b_sends_one_get_and_past_b_a_second() {
    let mut p = page();
    let (id, _) = block(1);
    get(&mut p, id);
    assert_eq!(gets_of(&p.take_ops(), id), 1, "THE SETUP: the GET did not go out");
    let (rto, window) = (p.rto.rto_ms(), p.window.size());
    let over = node_get_over_at(T0, rto);
    assert_eq!(over, T0 + rto::NODE_GET_BOUND_MS as u64 + rto, "the node GET's end is not B plus one RTO");
    let mut now = T0;
    while now < over - 1 {
        now = (now + 997).min(over - 1);
        p.tick(Ms(now));
        assert_eq!(gets_of(&p.take_ops(), id), 0, "the GET was sent again at +{} ms, inside B", now - T0);
    }
    assert_eq!((p.rto.rto_ms(), p.window.size()), (rto, window), "silence inside B backed off the RTO or halved the window");
    assert!(p.deadlines[&Waiting::Get(id)].silent, "THE CONTROL: the GET is not silent");
    p.tick(Ms(over));
    assert_eq!(gets_of(&p.take_ops(), id), 1, "past B the GET was not sent again");
    let d = &p.deadlines[&Waiting::Get(id)];
    assert_eq!((d.attempt, d.silent, d.sent_at), (2, false, over), "the second GET is not attempt 2 on a new node GET");
}

/// **send × silent:** a second ask for a silent GET's key JOINS it: nothing is sent, and its deadline and send
/// stand. One node GET per key. Mutant "a GET on the wire is sent again" -> red.
#[test]
fn a_second_ask_for_a_silent_get_sends_nothing() {
    let mut p = page();
    let (id, _) = block(1);
    get(&mut p, id);
    let _ = p.take_ops();
    silence(&mut p, id);
    let before = p.deadlines[&Waiting::Get(id)].clone();
    get(&mut p, id);
    assert_eq!(gets_of(&p.take_ops(), id), 0, "a second ask sent a second GET of the same key");
    let d = &p.deadlines[&Waiting::Get(id)];
    assert_eq!((d.at, d.seq, d.attempt, d.silent), (before.at, before.seq, before.attempt, true), "a second ask moved the silent GET");
}

/// **(1), RULED: a silent GET is NO PLACE in the node's client queue.** A PUT sent while a GET is silent goes into
/// an EMPTY queue: `alone`, armed at one RTO. Mutant "silent counted in `ahead`" -> red: armed at two.
#[test]
fn a_silent_get_is_no_place_ahead_of_a_later_send() {
    let mut p = page();
    let (id, _) = block(1);
    get(&mut p, id);
    silence(&mut p, id);
    put(&mut p, 9);
    let d = &p.deadlines[&Waiting::Put([9; 32])];
    assert!(d.alone, "a PUT sent behind only a silent GET was not alone");
    assert_eq!(d.at, p.now + p.rto.rto_ms(), "a PUT behind only a silent GET was armed for a place behind it");
}

/// **rule 2 × silent:** another op's answer re-arms the first sends ON THE NODE'S QUEUE, not a silent GET: its
/// deadline stays where its node GET is over. Mutant "a silent GET is re-armed" -> red: pulled back to `armed`.
#[test]
fn another_answer_does_not_re_arm_a_silent_get() {
    let mut p = page();
    let (a, _) = block(1);
    get(&mut p, a);
    silence(&mut p, a);
    let over = p.deadlines[&Waiting::Get(a)].at;
    put(&mut p, 9);
    p.answer(Answer::PutOk([9; 32]), Ms(p.now + 20));
    assert_eq!(p.deadlines[&Waiting::Get(a)].at, over, "an answer to another op re-armed the silent GET");
}

/// **answer × silent:** the node's answer at last (its network fetch) is NO SAMPLE -- its time is the fetch, not
/// the path -- and leaves the back-off; the GET opens the window. Mutant "a silent GET's answer samples" -> red.
#[test]
fn a_silent_gets_answer_samples_nothing_and_opens_the_window() {
    let mut p = page();
    let (a, bytes) = block(1);
    get(&mut p, a);
    silence(&mut p, a);
    let (rto, window) = (p.rto.rto_ms(), p.window.size());
    p.answer(Answer::Got { id: a, bytes }, Ms(p.now + 40_000));
    assert!(p.engine.blocks().get(&a).is_some(), "THE SETUP: the answer was not taken");
    assert_eq!((p.rto.srtt_ms(), p.rto.rto_ms()), (None, rto), "a silent GET's answer moved the RTO");
    assert!(p.window.size() > window, "a silent GET's answer did not open the window");
    assert!(!p.deadlines.contains_key(&Waiting::Get(a)), "the answered GET still waits");
}

/// **answer (NotFound) × silent:** parked at its attempt's back-off, as any GET's NotFound; no sample.
#[test]
fn a_silent_get_answered_notfound_is_parked() {
    let mut p = page();
    let (a, _) = block(1);
    get(&mut p, a);
    silence(&mut p, a);
    let now = p.now + 5_000;
    p.answer(Answer::GetMissed(a), Ms(now));
    let d = &p.deadlines[&Waiting::Get(a)];
    assert_eq!((d.sent, d.silent, d.at), (false, false, now + p.backoff(1)), "a silent GET's NotFound was not parked at its back-off");
    assert_eq!(p.rto.srtt_ms(), None, "a silent GET's NotFound was a sample");
}

/// **reconnect × silent:** re-sent AT ONCE on the new socket (#377), a NEW node GET: no longer silent, and its bound
/// starts again from the re-send.
#[test]
fn a_reconnect_re_sends_a_silent_get_at_once_and_restarts_b() {
    let mut p = page();
    let (a, _) = block(1);
    get(&mut p, a);
    let _ = p.take_ops();
    silence(&mut p, a);
    let now = p.now + 7_000;
    p.reconnected(Ms(now));
    assert_eq!(gets_of(&p.take_ops(), a), 1, "a reconnect did not re-send the silent GET");
    let d = &p.deadlines[&Waiting::Get(a)];
    assert_eq!((d.silent, d.sent_at, d.resent), (false, now, true), "the re-send is not a new node GET");
    // Silent again at its deadline, and over only B + rto after the RE-SEND.
    let rto = p.rto.rto_ms();
    silence(&mut p, a);
    assert_eq!(p.deadlines[&Waiting::Get(a)].at, node_get_over_at(now, rto), "the bound did not restart at the re-send");
}

/// **withdraw × silent:** nobody needs it: it ends, nothing is sent, the clock and window stand (the node's GET
/// runs on to its own end; the page cannot stop it).
#[test]
fn a_silent_get_nobody_needs_ends_with_nothing_sent() {
    let mut p = page();
    let (a, _) = block(1);
    get(&mut p, a);
    let _ = p.take_ops();
    silence(&mut p, a);
    let (rto, window) = (p.rto.rto_ms(), p.window.size());
    p.drop_get(a);
    assert!(p.take_ops().is_empty(), "a withdrawn silent GET sent something");
    assert!(!p.deadlines.contains_key(&Waiting::Get(a)), "a withdrawn silent GET still waits");
    assert_eq!((p.rto.rto_ms(), p.window.size()), (rto, window), "a withdrawal moved the clock or the window");
}

/// **THE OVERLAP, OBSERVABLE (the architect on B = 240 s):** a GET lost past B is asked again as a NEW node GET
/// while the stalled earlier one may still run (the node does not dedupe). The first answer ends the GET; a SECOND,
/// arriving when nothing waits on the key, is dropped -- nothing sent, nothing re-read -- and COUNTED, recorded as
/// `DroppedMsgs = DropReason::AnsweredAfterReask`. The control: a key never re-asked answered twice counts nothing.
/// Mutant "not counted" -> red.
#[test]
fn a_second_answer_after_a_re_ask_past_b_is_dropped_and_counted() {
    use instrument::{vocab::DropReason, Entry, Event, Key, Record};
    // THE ONE RECORD (rule 3): the recording's DroppedMsgs = AnsweredAfterReask events (at the GETs' one site).
    let overlaps = |p: &Page| {
        let want = Event::Counter { site: op_site(&Waiting::Get([0; 32])), op: instrument::OpId::NONE, entry: Entry { key: Key::DroppedMsgs, value: DropReason::AnsweredAfterReask.code() } };
        p.recording().expect("recording").events().into_iter().filter(|e| *e == want).count()
    };
    let mut p = page();
    p.record_into(256);
    let (a, bytes) = block(1);
    get(&mut p, a);
    let _ = p.take_ops();
    silence(&mut p, a);
    let over = p.deadlines[&Waiting::Get(a)].at;
    p.tick(Ms(over));
    assert_eq!(gets_of(&p.take_ops(), a), 1, "THE SETUP: the GET was not asked again past B");
    p.answer(Answer::Got { id: a, bytes: bytes.clone() }, Ms(over + 10));
    assert!(p.engine.blocks().get(&a).is_some(), "THE SETUP: the first answer was not taken");
    assert_eq!(overlaps(&p), 0, "the FIRST answer after a re-ask was recorded as the overlap");
    p.answer(Answer::Got { id: a, bytes }, Ms(over + 20));
    assert_eq!(overlaps(&p), 1, "the second answer after a re-ask past B was not recorded as DroppedMsgs = AnsweredAfterReask");
    assert!(p.take_ops().is_empty(), "the second answer made the page send something");

    // THE CONTROL: a key never re-asked, answered twice, is no overlap.
    let (b, bytes_b) = block(2);
    get(&mut p, b);
    p.answer(Answer::Got { id: b, bytes: bytes_b.clone() }, Ms(over + 30));
    p.answer(Answer::Got { id: b, bytes: bytes_b }, Ms(over + 40));
    assert_eq!(overlaps(&p), 1, "a duplicate answer of a key never re-asked was recorded as the overlap");
}

/// **(2), RULED: a silent GET KEEPS ITS WINDOW PLACE** (rule 9's backpressure: it is still taking the path's
/// bytes). Two silent GETs fill the window's floor, and a third ask WAITS. Mutant "silent releases its window
/// place" -> red: the third goes out onto the same trickle.
#[test]
fn silent_gets_keep_their_window_places() {
    let mut p = page();
    p.window.halved();
    p.window.halved();
    assert_eq!(p.window.size(), rto::WINDOW_FLOOR as usize, "THE SETUP: the window is not at its floor");
    let (a, b, c) = (block(1).0, block(2).0, block(3).0);
    get(&mut p, a);
    get(&mut p, b);
    let _ = p.take_ops();
    let later = p.deadlines[&Waiting::Get(a)].at.max(p.deadlines[&Waiting::Get(b)].at);
    p.tick(Ms(later));
    assert!(p.deadlines[&Waiting::Get(a)].silent && p.deadlines[&Waiting::Get(b)].silent, "THE SETUP: not both silent");
    get(&mut p, c);
    assert_eq!(gets_of(&p.take_ops(), c), 0, "a GET went out past a window full of silent GETs");
    assert!(p.get_queue.contains(&c), "the third ask is not waiting for a place");
}
