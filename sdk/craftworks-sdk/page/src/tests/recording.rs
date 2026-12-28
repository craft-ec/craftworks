use super::*;
use instrument::{Dir, Entry, Event, Key, Kind, Outcome, Record};

const EPOCH_MS: u64 = 1_790_253_181_367;

fn counters(r: &instrument::Recording<'_>, ordinal: u32, key: Key) -> Vec<u64> {
    let op = instrument::Label::new(Kind::Request, ordinal).expect("a small ordinal").op();
    r.events().into_iter().filter_map(|e| match e { Event::Counter { op: o, entry: Entry { key: k, value }, .. } if o == op && k == key => Some(value), _ => None }).collect()
}

/// WHAT THE PAGE'S RECORDING SAYS OF AN OP (sdk#386's instrument work), on a page at the browser's epoch clock
/// with the recorder attached 5 s after it was made: a send is a Request labelled by send order, with its
/// attempt, when it went and when it is due as OFFSETS from the attach (never the page's clock), and the RTO it
/// used; unanswered, it is closed Timeout and its re-send is a NEW Request; a first-send answer is a Response
/// and records its sample as computed and the RTO after it. The block's id is in none of it.
#[test]
fn a_send_its_timeout_its_resend_and_an_answer_are_recorded_by_send_order_and_offset() {
    let mut p = Page::unstarted(Params::default(), PutPath::Page, Ms(EPOCH_MS));
    p.now = EPOCH_MS + 5_000;
    p.record_into(1024);
    let id = [7u8; 32];
    p.send(Waiting::Put(id), Op::Put { id, bytes: vec![1] });
    let r = p.recording().expect("attached");
    let reqs: Vec<u32> = r.events().into_iter().filter_map(|e| match e { Event::Edge { dir: Dir::Request, id, .. } => Some(id.ordinal()), _ => None }).collect();
    assert_eq!(reqs, vec![1], "the send is not req#1");
    assert_eq!(counters(&r, 1, Key::OffsetMs), vec![0], "the send's offset does not count from the attach");
    assert_eq!(counters(&r, 1, Key::ArmedAtMs), vec![1_000], "armed at the initial RTO after the attach");
    assert_eq!(counters(&r, 1, Key::RtoMs), vec![1_000]);
    assert_eq!(counters(&r, 1, Key::Attempts), vec![1]);
    // Unanswered: it times out and is sent again -- a new send.
    p.tick(Ms(EPOCH_MS + 6_000));
    let r = p.recording().expect("attached");
    assert!(r.events().contains(&Event::Exit { site: op_site(&Waiting::Put(id)), op: instrument::Label::new(Kind::Request, 1).expect("1").op(), outcome: Outcome::Timeout }), "the timeout was not recorded");
    assert_eq!(counters(&r, 2, Key::Attempts), vec![2], "the re-send is not req#2 on its second attempt");
    // An op answered on its first send, into an EMPTY queue (sdk#390: a queued answer is no sample): the PUT's
    // re-send is answered first, then its sample as computed, and the RTO after it.
    p.now = EPOCH_MS + 6_050;
    p.answered(&Waiting::Put(id));
    p.now = EPOCH_MS + 6_100;
    p.send_ext(Ext::SignerFirst, Ms(EPOCH_MS + 6_100));
    p.ext_answered(Ext::SignerFirst, Ms(EPOCH_MS + 6_140));
    let r = p.recording().expect("attached");
    assert_eq!(counters(&r, 3, Key::SampleMs), vec![40], "the sample is not the 40 ms round trip");
    assert_eq!(counters(&r, 3, Key::RtoMs).last(), Some(&coarse(p.rto.rto_ms())));
    assert!(r.events().contains(&Event::Edge { site: op_site(&Waiting::Ext(Ext::SignerFirst)), dir: Dir::Response, id: instrument::Label::new(Kind::Request, 3).expect("3") }));
    let dump = p.dump(40);
    assert!(!dump.contains("0707"), "the block id leaked into the dump:\n{dump}");
    println!("{dump}");
}

/// PER WINDOW (sdk#399, the architect's carry-over from instrument#18): the page's observation records are drained
/// per window, so the second holds none of the first's operations -- an Exit carries no offset, so only the drain
/// keeps an old one out. Window 1: a PUT times out (a failure: it leaves) and its re-send is left unanswered (a
/// stall: it leaves). Window 2: that re-send is answered (Ok: stays local) and a second PUT times out. Window 2's
/// record holds exactly ONE timeout, the second PUT's. Mutant "publish the whole recording" -> red.
#[test]
fn each_observation_window_holds_only_its_own_operations() {
    use instrument::publish::{PubEvent, Published};
    let site = [9u8; 32];
    let mut p = Page::unstarted(Params::default(), PutPath::Page, Ms(EPOCH_MS));
    p.now = EPOCH_MS;
    p.record_into(1024);
    let (a, b) = ([7u8; 32], [8u8; 32]);
    p.send(Waiting::Put(a), Op::Put { id: a, bytes: vec![1] });
    p.tick(Ms(EPOCH_MS + 1_500));
    let (k1, v1) = p.close_obs_window(&site, 100, None).expect("a recording");
    p.answer(Answer::PutOk(a), Ms(EPOCH_MS + 2_000));
    p.now = EPOCH_MS + 2_000;
    p.send(Waiting::Put(b), Op::Put { id: b, bytes: vec![2] });
    p.tick(Ms(EPOCH_MS + 9_000));
    let (k2, v2) = p.close_obs_window(&site, 101, None).expect("a recording");
    assert_eq!((k1, k2), (obs::detail_key(&site, 100), obs::detail_key(&site, 101)));
    let exits = |v: &[u8]| -> Vec<Outcome> {
        Published::decode(v, &[]).expect("a record").events.iter().filter_map(|e| match e { PubEvent::Exit { outcome, .. } => Some(*outcome), _ => None }).collect()
    };
    let (w1, w2) = (exits(&v1), exits(&v2));
    println!("window 1 exits {w1:?}; window 2 exits {w2:?}");
    assert_eq!(w1, vec![Outcome::Timeout], "THE SETUP: window 1's record is not its one timeout");
    assert_eq!(w2.iter().filter(|o| **o == Outcome::Timeout).count(), 1, "window 2's record holds another window's operation, or lost its own: {w2:?}");
    assert!(!w2.contains(&Outcome::Ok), "an Ok operation left the device");
}

/// The observation detail key: `w/ ‖ site ‖ minute BE` -- one app's windows sort by time, and the site id is the
/// only name of the app in it.
#[test]
fn the_detail_key_is_the_site_then_the_minute() {
    let k = obs::detail_key(&[3u8; 32], 0x0102);
    assert_eq!(&k[..2], b"w/");
    assert_eq!(&k[2..34], &[3u8; 32]);
    assert_eq!(&k[34..], &0x0102u64.to_be_bytes());
    assert!(obs::detail_key(&[3u8; 32], 1) < obs::detail_key(&[3u8; 32], 256), "windows do not sort by time");
}

fn coarse(ms: u64) -> u64 {
    instrument::vocab::coarsen_ms(ms)
}

/// PAST THE LAST LABEL THE RECORDING STILL NEVER STEERS: two pages at the label limit, one recording and one
/// not, send and answer the same ops -- their deadlines, window and RTO end identical. An unlabellable send once
/// made `answered` return before its re-arm and window step on the recording page only. Mutant "leave `answered`
/// when no label can be made" -> red.
#[test]
fn past_the_last_label_recording_changes_nothing_the_page_does() {
    use instrument::label::MAX_ORDINAL;
    let run = |record: bool| {
        let mut p = Page::unstarted(Params::default(), PutPath::Page, Ms(EPOCH_MS));
        if record {
            p.record_into(64);
            p.rec_from = 0;
        }
        p.sends = MAX_ORDINAL + 5;
        for i in 1..=3u8 {
            p.send(Waiting::Get([i; 32]), Op::Get { id: [i; 32] });
        }
        p.now = EPOCH_MS + 40;
        p.answered(&Waiting::Get([1; 32]));
        let ats: Vec<u64> = p.deadlines.values().map(|d| d.at).collect();
        (ats, p.window.size(), p.rto.rto_ms())
    };
    assert_eq!(run(true), run(false), "past the last label, recording changed what the page did");
}

/// THE SEND ORDER OUTRUNS A LABEL (the architect on instrument v2): past `MAX_ORDINAL` the page stops labelling
/// and says so ONCE -- it never wraps into another kind's range or reuses an early ordinal. The ops themselves
/// still go out: recording is never an input. Mutant "wrap the send order" -> red.
#[test]
fn past_the_last_label_the_page_stops_labelling_and_says_so_once() {
    use instrument::label::MAX_ORDINAL;
    let mut p = Page::unstarted(Params::default(), PutPath::Page, Ms(EPOCH_MS));
    p.record_into(64);
    p.sends = MAX_ORDINAL - 1;
    p.rec_from = 0;
    for i in 1..=4u8 {
        let id = [i; 32];
        p.send(Waiting::Put(id), Op::Put { id, bytes: vec![i] });
    }
    assert_eq!(p.take_ops().len(), 4, "a send the recording could not label did not go out");
    let r = p.recording().expect("attached");
    let reqs: Vec<u32> = r.events().into_iter().filter_map(|e| match e { Event::Edge { dir: Dir::Request, id, .. } => Some(id.ordinal()), _ => None }).collect();
    assert_eq!(reqs, vec![MAX_ORDINAL], "only the last labellable send is labelled: {reqs:?}");
    let overflow = r.events().into_iter().filter(|e| e.site().name() == "page::recording").count();
    assert_eq!(overflow, 1, "the overflow was not said exactly once");
    assert_eq!(p.sends, MAX_ORDINAL + 3);
    // At the END of u32: a wrapped order would come round to 0, 1 -- small ordinals a label carries -- and reuse
    // them. Saturated, nothing past here is ever labelled.
    p.sends = u32::MAX - 1;
    for i in 5..=7u8 {
        let id = [i; 32];
        p.send(Waiting::Put(id), Op::Put { id, bytes: vec![i] });
    }
    let r = p.recording().expect("attached");
    let reqs: Vec<u32> = r.events().into_iter().filter_map(|e| match e { Event::Edge { dir: Dir::Request, id, .. } => Some(id.ordinal()), _ => None }).collect();
    assert_eq!(reqs, vec![MAX_ORDINAL], "the send order wrapped and reused an early ordinal: {reqs:?}");
    assert_eq!(p.sends, u32::MAX, "the send order did not saturate");
}

/// THE LOADER'S SEGMENT OPENS THE RECORDING (the architect's three conditions): valid fetch rounds are kept as
/// `fetch#n` beside the page's `req#n`; an unknown site, an unknown key and an impossible StatusClass are each
/// REFUSED and counted (`DroppedMsgs` at `loader::handover`), never passed through; an uncoarsened offset is
/// re-coarsened; the ring's own losses are counted; and the page's first send, 1.4 s after the loader started,
/// is at offset 1400 in the SAME recording -- one origin. Mutant "pass an unknown site through" -> red.
#[test]
fn the_loaders_segment_opens_the_recording_validated_on_one_origin() {
    use loader::{Segment, COUNTER, EDGE, EXIT};
    let start = EPOCH_MS;
    let seg = Segment {
        start_ms: start,
        events: vec![
            EDGE, 0, 0, 1, 0, // fetch#1 asked
            COUNTER, 0, 1, 1, 45, // its OffsetMs, uncoarsened: 45 -> 40
            EDGE, 0, 1, 1, 0, // answered
            COUNTER, 0, 1, 2, 1, // StatusClass NotFound
            EDGE, 0, 0, 2, 0, // fetch#2 asked
            EXIT, 0, 2, 1, 0, // withdrawn (the race had enough)
            EDGE, 7, 0, 3, 0, // an UNKNOWN site
            COUNTER, 0, 3, 9, 1, // an UNKNOWN key
            COUNTER, 0, 3, 2, 99, // an impossible StatusClass
        ],
        dropped: 3,
    };
    let mut p = Page::unstarted(Params::default(), PutPath::Page, Ms(start + 1_400));
    p.record_into_after(1024, &seg);
    p.send(Waiting::Ext(Ext::SignerFirst), Op::Ext(Ext::SignerFirst));
    let r = p.recording().expect("attached");
    let ev = r.events();
    let fetch = |n| instrument::Label::new(Kind::Fetch, n).expect("a small ordinal");
    let site = instrument::vocab::Site::of("loader::fetch");
    assert_eq!(ev[0], Event::Edge { site, dir: Dir::Request, id: fetch(1) });
    assert_eq!(ev[1], Event::Counter { site, op: fetch(1).op(), entry: Entry { key: Key::OffsetMs, value: 40 } }, "the offset was not re-coarsened");
    assert_eq!(ev[5], Event::Exit { site, op: fetch(2).op(), outcome: Outcome::Withdrawn });
    let refused = ev.iter().filter(|e| matches!(e, Event::Counter { site, entry: Entry { key: Key::DroppedMsgs, .. }, .. } if site.name() == "loader::handover")).count();
    assert_eq!(refused, 3, "not every unknown code was refused and counted: {ev:?}");
    assert!(ev.iter().any(|e| matches!(e, Event::Counter { site, entry: Entry { key: Key::DroppedMsgs, value: 3 }, .. } if site.name() == "loader::ring")), "the ring's losses were not counted");
    assert!(!ev.iter().any(|e| e.site().name() == "loader::fetch" && matches!(e, Event::Edge { id, .. } if id.ordinal() == 3)), "an event with an unknown site was recorded");
    assert_eq!(counters(&r, 1, Key::OffsetMs), vec![1_400], "the page's send is not on the loader's origin");
    println!("{}", p.dump(40));
}

/// A send that SUPERSEDES one still on the wire (the same op sent again before its answer) ENDS the old one,
/// Withdrawn: the recording never holds a request that nothing closed and nothing will answer. Found by the
/// page model's accounting; pinned here, where no seed decides whether the path is reached. Mutant "the
/// superseded send's end not recorded" -> red.
#[test]
fn a_send_superseding_one_on_the_wire_closes_it_withdrawn() {
    let mut p = Page::unstarted(Params::default(), PutPath::Page, Ms(EPOCH_MS));
    p.record_into(64);
    p.send(Waiting::Ext(Ext::SignerFirst), Op::Ext(Ext::SignerFirst));
    p.send(Waiting::Ext(Ext::SignerFirst), Op::Ext(Ext::SignerFirst));
    let r = p.recording().expect("attached");
    let site = op_site(&Waiting::Ext(Ext::SignerFirst));
    assert!(r.events().contains(&Event::Exit { site, op: instrument::Label::new(Kind::Request, 1).expect("1").op(), outcome: Outcome::Withdrawn }), "the superseded send req#1 was not closed");
    let open: Vec<_> = r.answers().into_iter().filter(|(_, a)| *a == instrument::Answered::Never).map(|(l, _)| l.ordinal()).collect();
    assert_eq!(open, vec![1, 2], "req#1 closed-unanswered and req#2 on the wire");
    assert_eq!(p.ops_on_wire(), 1, "one op on the wire");
}

