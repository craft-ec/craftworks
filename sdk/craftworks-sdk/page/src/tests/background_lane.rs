//! THE ONE BACKGROUND LANE (KEEPER §7, OBSERVABILITY §3; the architect's design): one Background op on the node's
//! one queue at a time, outside the interactive GET window, and PROMOTED -- once, never back -- when an
//! interactive waiter joins it. Nothing on main is Background yet, so these tests class waits Background through
//! `test_background`, the stand-in for the audit's and the observation tree's arms of `lane_of`.
use super::*;

/// A page whose opening head read is answered: nothing on the wire.
fn page() -> Page {
    let mut p = Page::new(Params::default(), PutPath::Page);
    p.answered(&Waiting::RecoverHead);
    let _ = p.take_ops();
    p
}

fn put(i: u8) -> (Waiting, Op) {
    (Waiting::Put([i; 32]), Op::Put { id: [i; 32], bytes: vec![i] })
}

fn get(i: u8) -> (Waiting, Op) {
    (Waiting::Get([i; 32]), Op::Get { id: [i; 32] })
}

fn background(p: &mut Page, (w, op): (Waiting, Op)) {
    p.test_background.insert(w.clone());
    p.send(w, op);
}

/// (a) **ONE Background op on the wire**, across a burst of ten, in order: each answer lets the next out.
#[test]
fn a_burst_of_background_ops_goes_one_at_a_time_in_order() {
    let mut p = page();
    for i in 1..=10 {
        background(&mut p, put(i));
    }
    let mut sent = Vec::new();
    for i in 1..=10u8 {
        let ops = p.take_ops();
        assert_eq!(p.background_in_flight(), 1, "{} Background ops on the wire", p.background_in_flight());
        assert_eq!(ops, vec![put(i).1], "the {i}th Background op did not go out alone and in order");
        sent.push(i);
        p.answered(&put(i).0);
    }
    assert_eq!(sent, (1..=10).collect::<Vec<_>>());
    assert_eq!((p.background_in_flight(), p.bg_queue.len()), (0, 0));
}

/// (b) **A Background GET never takes the interactive window**: with the window full and an interactive GET
/// queued behind it, a Background GET goes out on its own slot, and the window's next place goes to the
/// interactive GET.
#[test]
fn a_background_get_never_takes_an_interactive_place() {
    let mut p = page();
    let n = p.window.size();
    for i in 1..=(n as u8 + 1) {
        let (w, op) = get(i);
        p.send(w, op);
    }
    assert_eq!((p.gets_in_flight(), p.get_queue.len()), (n, 1), "THE SETUP: the window is not full with one queued");
    background(&mut p, get(200));
    assert!(p.deadlines.get(&get(200).0).is_some_and(|d| d.sent), "the Background GET waited on the interactive window");
    assert_eq!(p.gets_in_flight(), n, "the Background GET counts in the interactive window");
    let _ = p.take_ops();
    p.answered(&get(1).0);
    let queued = get(n as u8 + 1).0;
    assert!(p.deadlines.get(&queued).is_some_and(|d| d.sent && d.lane == Lane::Interactive), "the freed place did not go to the queued interactive GET");
}

/// (c) **A Background GET neither grows nor shrinks the interactive window**: answered, or timed out.
#[test]
fn a_background_gets_answer_and_loss_leave_the_window_alone() {
    let mut p = page();
    let size = p.window.size();
    background(&mut p, get(1));
    p.answered(&get(1).0);
    assert_eq!(p.window.size(), size, "a Background GET's answer grew the interactive window");
    background(&mut p, get(2));
    // Its first deadline only makes it SILENT (sdk#447: the node's own GET is not over); the moved deadline, past
    // that node GET's bound, is the LOSS.
    let due = p.deadlines[&get(2).0].at;
    p.tick(Ms(due));
    assert!(p.deadlines[&get(2).0].silent, "THE SETUP: the first deadline did not make it silent");
    let lost_at = p.deadlines[&get(2).0].at;
    p.tick(Ms(lost_at));
    assert_eq!(p.window.size(), size, "a Background GET's loss shrank the interactive window");
    assert!(p.deadlines.get(&get(2).0).is_some_and(|d| d.lane == Lane::Background), "the lost Background GET's re-send left its lane");
    assert!(!p.get_queue.contains(&[2; 32]), "the lost Background GET's re-send queued for the interactive window");
    assert!(p.reasked.contains_key(&[2; 32]), "a lost Background GET's re-ask was not recorded (sdk#447's one overlap rule)");
}

/// (d) **A queued Background op that is withdrawn never goes out.**
#[test]
fn a_withdrawn_queued_background_op_is_never_sent() {
    let mut p = page();
    background(&mut p, put(1));
    background(&mut p, put(2));
    let _ = p.take_ops();
    p.end(&put(2).0, End::Withdrawn);
    p.answered(&put(1).0);
    assert!(p.take_ops().is_empty(), "the withdrawn queued Background op went out");
}

/// (e) **The person is never shown background work waiting.**
#[test]
fn not_answering_never_names_background_work() {
    let mut p = page();
    background(&mut p, put(1));
    assert_eq!(p.not_answering(), None, "a Background op was shown as not answering");
    let (w, op) = put(2);
    p.send(w, op);
    assert!(p.not_answering().is_some(), "THE CONTROL: an interactive op was not shown");
}

/// (f) **PROMOTION, queued**: a Background GET of X waits behind another Background op; an interactive waiter
/// joins X (the engine may emit no new fetch for it) -- at the next engine step X goes out NOW, as interactive
/// work, counted in the interactive window.
#[test]
fn a_queued_background_get_an_interactive_waiter_joins_goes_out_now() {
    let mut p = page();
    background(&mut p, put(1));
    background(&mut p, get(7));
    assert!(p.bg_queue.iter().any(|(w, _)| *w == get(7).0), "THE SETUP: X is not queued behind the slot");
    let before = p.gets_in_flight();
    // An app read joins X: its class is now Interactive.
    p.test_background.remove(&get(7).0);
    let now = p.now;
    p.tick(Ms(now));
    let d = p.deadlines.get(&get(7).0).expect("X was not sent");
    assert!(d.sent && d.lane == Lane::Interactive, "X did not go out as interactive work");
    assert_eq!(p.gets_in_flight(), before + 1, "the promoted GET is not counted in the interactive window");
    assert_eq!(p.background_in_flight(), 1, "THE CONTROL: the other Background op lost its slot");
}

/// (g) **A WITHDRAWN on-wire Background op KEEPS the slot** (engineer2's finding, the architect's fix): the node still
/// holds it, so the queued Background op does not go out until its answer comes (dropped) -- and, in a second run,
/// until its deadline comes due. An interactive withdrawn GET is not held (the window's own meaning).
#[test]
fn a_withdrawn_background_op_on_the_wire_keeps_the_slot_until_its_answer_or_deadline() {
    for by_answer in [true, false] {
        let mut p = page();
        background(&mut p, get(7));
        background(&mut p, put(2));
        let _ = p.take_ops();
        assert!(p.bg_queue.iter().any(|(w, _)| *w == put(2).0), "THE SETUP: the second op is not queued");
        p.end(&get(7).0, End::Withdrawn);
        assert_eq!(p.background_in_flight(), 1, "the withdrawn on-wire op freed the slot");
        let now = p.now;
        p.tick(Ms(now));
        assert!(p.take_ops().is_empty(), "a second Background op went out beside the withdrawn one");
        if by_answer {
            assert_eq!(p.answered(&get(7).0), None, "the withdrawn op's answer was taken as an answer");
        } else {
            let due = p.deadlines[&get(7).0].at;
            p.tick(Ms(due));
        }
        let _ = p.take_ops();
        assert!(!p.deadlines.contains_key(&get(7).0), "the withdrawn op outlived its {}", if by_answer { "answer" } else { "deadline" });
        assert!(p.deadlines.get(&put(2).0).is_some_and(|d| d.sent), "the slot did not go to the queued op after the {}", if by_answer { "answer" } else { "deadline" });
    }
    // THE CONTROL: an INTERACTIVE GET withdrawn on the wire frees its place at once (the window, unchanged).
    let mut p = page();
    let (w, op) = get(9);
    p.send(w.clone(), op);
    p.end(&w, End::Withdrawn);
    assert!(!p.deadlines.contains_key(&w), "an interactive withdrawn GET was held");
}

/// **UN-WITHDRAWN BY AN INTERACTIVE WAITER, PROMOTED** (the architect on c3a298a): a Background GET of X withdrawn
/// on the wire, then an app's read needs X -- X is waited on again as INTERACTIVE work, the slot frees, and the next
/// queued Background op goes out.
#[test]
fn a_withdrawn_background_get_an_app_read_wants_again_is_promoted() {
    let mut p = page();
    background(&mut p, get(7));
    background(&mut p, put(2));
    let _ = p.take_ops();
    p.end(&get(7).0, End::Withdrawn);
    assert!(p.deadlines[&get(7).0].withdrawn, "THE SETUP: X is not withdrawn");
    // The app's read of X: its class is Interactive now.
    p.test_background.remove(&get(7).0);
    let (w, op) = get(7);
    p.send(w, op);
    let d = &p.deadlines[&get(7).0];
    assert!(!d.withdrawn && d.lane == Lane::Interactive, "X wanted by an app was not promoted (withdrawn {}, lane {:?})", d.withdrawn, d.lane);
    assert!(p.deadlines.get(&put(2).0).is_some_and(|d| d.sent), "the freed slot did not take the next Background op");
}

/// **ONE END PER OP** (the architect): recorded when the entry LEAVES -- withdrawn, wanted again, answered: exactly
/// one end, the answer; withdrawn, then its deadline: exactly one end, Withdrawn.
#[test]
fn a_withdrawn_op_records_exactly_one_end() {
    use instrument::{Dir, Event, Outcome, Record};
    let ends = |p: &Page| -> Vec<Event> {
        p.recording().expect("recording").events().into_iter().filter(|e| matches!(e, Event::Exit { .. } | Event::Edge { dir: Dir::Response, .. })).collect()
    };
    // withdraw -> wanted again (Background) -> answer
    let mut p = page();
    p.record_into(256);
    background(&mut p, get(7));
    p.end(&get(7).0, End::Withdrawn);
    let (w, op) = get(7);
    p.send(w, op);
    p.answered(&get(7).0);
    let e = ends(&p);
    assert_eq!(e.len(), 1, "withdrawn, wanted again, answered: {} ends recorded: {e:?}", e.len());
    assert!(matches!(e[0], Event::Edge { dir: Dir::Response, .. }), "the one end is not the answer: {e:?}");
    // withdraw -> deadline
    let mut p = page();
    p.record_into(256);
    background(&mut p, get(8));
    p.end(&get(8).0, End::Withdrawn);
    assert!(ends(&p).is_empty(), "an end was recorded at withdraw, before the entry left");
    let due = p.deadlines[&get(8).0].at;
    p.tick(Ms(due));
    let e = ends(&p);
    assert_eq!(e.len(), 1, "withdrawn, then due: {} ends: {e:?}", e.len());
    assert!(matches!(e[0], Event::Exit { outcome: Outcome::Withdrawn, .. }), "the one end is not Withdrawn: {e:?}");
}

/// **not_answering_in(lane)**: a Background wait shows ONLY through the Background lane; the plain
/// `not_answering` (what an app shows) is the Interactive lane's.
#[test]
fn a_lanes_longest_wait_is_named_only_in_that_lane() {
    let mut p = page();
    background(&mut p, put(1));
    assert_eq!(p.not_answering(), None);
    assert!(p.not_answering_in(Lane::Background).is_some_and(|(what, _)| what == "a block's save"), "the Background wait was not named in its lane");
    let (w, op) = put(2);
    p.send(w, op);
    assert!(p.not_answering().is_some() && p.not_answering_in(Lane::Interactive) == p.not_answering(), "the plain form is not the Interactive lane's");
}

/// (f) **PROMOTION, on the wire**: the joined op moves to the interactive count and FREES the slot, which the
/// next queued Background op takes; it is never demoted back.
#[test]
fn an_on_wire_background_op_an_interactive_waiter_joins_frees_the_slot() {
    let mut p = page();
    background(&mut p, get(7));
    background(&mut p, put(2));
    let _ = p.take_ops();
    p.test_background.remove(&get(7).0);
    let now = p.now;
    p.tick(Ms(now));
    assert_eq!(p.deadlines[&get(7).0].lane, Lane::Interactive, "the joined on-wire op was not promoted");
    assert!(p.deadlines.get(&put(2).0).is_some_and(|d| d.sent), "the freed slot did not take the next Background op");
    // Never demoted: classing it Background again changes nothing.
    p.test_background.insert(get(7).0);
    p.tick(Ms(now));
    assert_eq!(p.deadlines[&get(7).0].lane, Lane::Interactive, "a promoted op was demoted back");
}
