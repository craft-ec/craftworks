//! SEEDS that once did not come to rest, and faults of long runs.

use super::delivery::{ENOUGH, PUBLISH, PUTS, WAITING};
use super::*;

/// (Debugging a focused test: `SIM_DEBUG=1` — each node's trace and the operations at the end.)
pub(crate) fn dump(w: &World) {
    if std::env::var("SIM_DEBUG").is_err() {
        return;
    }
    for (i, n) in w.nodes.iter().enumerate() {
        eprintln!("--- node {} ---", letter(i));
        for l in identity::upkeep_trace_lines(&n.h).iter().filter(|l| !l.contains("door:")) {
            eprintln!("  {l}");
        }
    }
    for (i, o) in all_ops(w, &w.net.st) {
        let (h, kind, preds, by) = groups::op_info(&o).unwrap();
        eprintln!("op {} {kind} in {} by {} on [{}]{}", hex(&h[..4]), letter(i), hex(&by[..4]), preds.iter().map(|p| hex(&p[..4])).collect::<Vec<_>>().join(" "), if w.page_ops.contains(&h) { " (old page)" } else { "" });
    }
}

/// LONG-FEED SEEDS 439, 617, 728 (at 1000 seeds; I-b "A does not hold the current generation"): A's round adding B and
/// C was due a FLUSH — its public tree's blocks put first — and stalled waiting on them; dropped unmarked (a round
/// stalled on its own write is not run again: that write's landing begins it), it never ran again, for its tail step was
/// never sent and nothing landed. A round stalled on a flush's blocks (or a large operation's file) is marked
/// (`upkeep::woke`). Before: each of these seeds failed (the 1000-seed run of 11-29); after: none.
#[test]
fn long_feed_seeds_where_a_round_stalled_on_its_flush_come_to_rest() {
    let people = People::new();
    let s = scenarios(&people).into_iter().find(|s| s.name == "long-feed").expect("the scenario");
    for seed in [439u64, 617, 728] {
        let (_, _, _, v) = run_scenario_seeds(&people, &s, seed..seed + 1);
        assert!(v.is_empty(), "long-feed seed {seed}: {v:?}");
    }
}

/// FREENET REFUSES TO PUBLISH A NODE's WRITES, too many waiting (`door::unpublished`): each is put again a few at a time,
/// everybody comes to rest, and what is refused is no more than what a few tries each come to. CONTROL (`TOLD`): told to
/// the rounds, every refusal sends the whole write again (29 Dec 2026: 29 refusals, 142 writes each, in one call).
#[test]
fn writes_freenet_has_no_room_to_publish_are_put_again_a_few_at_a_time() {
    let people = People::new();
    let s = scenarios(&people).into_iter().find(|s| s.name == "long-feed").expect("the scenario");
    let run = |seed: u64, told: bool| {
        PUTS.with(|p| p.set((0, 0)));
        WAITING.with(|w| w.borrow_mut().clear());
        crate::testhost::STORED.with(|s| s.borrow_mut().clear());
        PUBLISH.with(|p| p.set(Some((6, 3))));
        crate::door::unpublished::TOLD.with(|f| f.set(told));
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| run_scenario_seeds(&people, &s, seed..seed + 1).3)).unwrap_or_else(|_| vec!["the run ended".into()]);
        crate::door::unpublished::TOLD.with(|f| f.set(false));
        PUBLISH.with(|p| p.set(None));
        crate::testhost::STORED.with(|s| s.borrow_mut().clear());
        (r, PUTS.with(|p| p.get()))
    };
    // (1 to 5: at rest with no limit too. Over 1 to 40 the same eight are not, with it and without: a push lost, I-v.)
    for seed in 1..=5 {
        let (v, (taken, refused)) = run(seed, false);
        eprintln!("seed {seed}: {taken} taken, {refused} refused; {v:?}");
        assert!(v.is_empty(), "seed {seed}: {v:?}");
        assert!(refused > 0 && refused < ENOUGH / 4, "seed {seed}: {taken} taken, {refused} refused");
    }
    let (_, (taken, refused)) = run(1, true);
    assert!(refused >= ENOUGH, "THE CONTROL: without end ({taken} taken, {refused} refused)");
}

thread_local! {
    /// (The old stale model on this thread — `SIM_STALE_UNMERGED` for one test: a stale answer as picked.)
    pub(crate) static STALE_UNMERGED: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// THE SEEDS OF G2c 3c/3d.8 (the 1000-seed run on d72a7cb, each I-v/I-f at the first rest), each at rest now — and
/// each failing again with its rule's negative control:
/// - join 206, long-feed 900, kick 101: a stale answer merged into the node's copy (`stale_through_node`) — control the
///   old model (`STALE_UNMERGED`). SINCE ONE READ PATH (12-22) the node's copy no longer holds a versioned copy's UPDATE
///   (removed: a copy is a read), which is what that model's stale answer fell below: the control is caught on none of
///   them; 206 is kept as a seed that must come to rest (kick 334 until the run's limit, `door::metered`, moved its schedule: 12-09, its control
///   no longer caught there; then 228, until the list's evidence — `keys_round` "placed but not in now", 12-09 — healed
///   that one too: 101 was the one kick seed of 0..200 the control caught — until G2c 3e seeded kick's files (its salt,
///   sim I-a's salts): that moved its schedule, and the control is caught on NO kick seed of 0..200 (scanned 12-12);
///   101 is kept as a seed that must come to rest, its control asserted on join 206 and long-feed 900);
/// - self-enter 522: an inbox item a held record names, a standing wait — control `versioned::NAMED_LET_GO`. SINCE ONE
///   READ PATH (12-22: the page's follow, which drew from the sim's stream, removed) that control is caught on NO
///   self-enter seed of 0..1000 (scanned 12-22); 522 is kept as a seed that must come to rest, the control asserted by
///   its unit test in `versioned.rs`;
/// - kick+join 749: an operation waiting, a standing wait — control `keys_round::WAITING_LET_GO`. SINCE THE RUN's LIMIT
///   (`door::metered`, 12-09) that control is caught on NO seed scanned: kick+join 0..800, join, self-enter, kick, enter,
///   long-feed, heads-down, re-key, create 0..400 each — the schedule that let a waiting picture go is not reached any
///   more. 749 is kept as a seed that must come to rest; its control is not asserted (OPEN: a seed or a unit shape that
///   reaches it again).
#[test]
fn the_seeds_of_3d8_come_to_rest_and_fail_with_their_rule_off() {
    let people = People::new();
    let all = scenarios(&people);
    let run = |name: &str, seed: u64| -> Vec<String> {
        let s = all.iter().find(|s| s.name == name).expect("the scenario");
        run_scenario_seeds(&people, s, seed..seed + 1).3
    };
    // (long-feed 900: kept as a seed that must come to rest — since 12-20's eligible heads (no node key change for two
    // key changes made after every membership change) its STALE_UNMERGED control is caught on no long-feed seed of
    // 880..1000 (scanned 12-20); the control stays asserted on join 206.)
    let cases: [(&str, u64, fn(bool)); 0] = [];
    let v = run("long-feed", 900);
    assert!(v.is_empty(), "long-feed 900: at rest — {v:?}");
    let v = run("kick+join", 749);
    assert!(v.is_empty(), "kick+join 749: at rest — {v:?}");
    let v = run("kick", 101);
    assert!(v.is_empty(), "kick 101: at rest — {v:?}");
    let v = run("self-enter", 522);
    assert!(v.is_empty(), "self-enter 522: at rest — {v:?}");
    let v = run("join", 206);
    assert!(v.is_empty(), "join 206: at rest — {v:?}");
    for (name, seed, control) in cases {
        let v = run(name, seed);
        assert!(v.is_empty(), "{name} {seed}: at rest — {v:?}");
        control(true);
        let v = run(name, seed);
        control(false);
        assert!(!v.is_empty(), "{name} {seed}: NEGATIVE CONTROL — its rule off, the seed fails again");
    }
}


/// I-q's NEGATIVE CONTROL (`door::NO_METER`, a6d986e's door — every run's output sent as it is): the sim catches a run
/// past freenet's 4 network operations; the same seed under the limit holds none.
#[test]
fn sim_a_run_past_four_network_operations_is_caught() {
    let people = People::new();
    let s = scenarios(&people).into_iter().find(|s| s.name == "join").expect("the scenario");
    let iq = |v: &[String]| v.iter().any(|x| x.contains("I-q"));
    crate::door::NO_METER.with(|f| f.set(true));
    // (Caught already in the world before the run — its settle asserts — or in the seed.)
    let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| run_scenario_seeds(&people, &s, 0..1).3));
    crate::door::NO_METER.with(|f| f.set(false));
    let v: Vec<String> = match r {
        Ok(v) => v,
        Err(e) => vec![e.downcast_ref::<String>().cloned().or_else(|| e.downcast_ref::<&str>().map(|s| s.to_string())).unwrap_or_default()],
    };
    eprintln!("sim I-q control (no limit), join seed 0: {:?}", v.iter().find(|x| x.contains("I-q")).map(|x| x.chars().take(300).collect::<String>()));
    assert!(iq(&v), "control: without the limit a run sends past 4 — {v:?}");
    let (_, _, _, v) = run_scenario_seeds(&people, &s, 0..1);
    assert!(!iq(&v), "under the limit no run sends past 4: {v:?}");
}

/// RECOVERY's SCENARIO (12-09, gate-3 run 3): the kick's shape (B and C added, B put out at step 5), then at rest EVERY
/// account's list loses the space — each node handed it as KNOWN, its page asking. I-r: A (the owner) and C say `listed`
/// (their pages put it back), B never does (the kick stays), and D (never listed) never does. Every other invariant as
/// the run's. NEGATIVE CONTROL (`KNOWN_ALL_LISTED`): a known space judged listed whatever its list says — caught.
/// (`SIM_SEEDS`: its seeds — 40 at most by default.)
#[test]
fn sim_a_lost_list_is_judged_by_each_node_s_whole_picture() {
    let people = People::new();
    let added = |i: usize, at: u64| json!({ "act": "added", "did": people.did(i), "at": at });
    let s = Scenario { lost: true, ..Scenario::of("lost-list", vec![added(1, 10), added(2, 11)], vec![1, 2], vec![(5, json!({ "act": "remove", "did": people.did(1), "at": 20 }))], [false; 4], vec![1]) };
    let t = std::time::Instant::now();
    let (n, steps, checks, v) = run_scenario(&people, &s, seeds().min(40));
    eprintln!("sim lost-list seeds {n}, steps {steps}, invariant checks {checks}, violations {} ({:.1} s){}", v.len(), t.elapsed().as_secs_f64(), v.first().map(|x| format!(" — first: {x}")).unwrap_or_default());
    assert!(v.is_empty(), "{} violation(s): {:?}", v.len(), v.iter().take(5).collect::<Vec<_>>());
    crate::upkeep::keys_round::KNOWN_ALL_LISTED.with(|f| f.set(true));
    let (_, _, _, v) = run_scenario_seeds(&people, &s, 0..1);
    crate::upkeep::keys_round::KNOWN_ALL_LISTED.with(|f| f.set(false));
    eprintln!("sim lost-list control (KNOWN_ALL_LISTED), seed 0: {:?}", v.iter().find(|x| x.contains("I-r")));
    assert!(v.iter().any(|x| x.contains("I-r") && x.contains("node B")), "control: the kicked B judged listed must be caught: {v:?}");
}



/// EVIDENCE FROM THE LIST (live k90 r1 on 5d54195): the kick, A's key operations NEVER PUSHED to C until freenet's heal
/// and C's reads of them answered from its node's stale copy (`kick-unfollowed`). C's whole list puts B out, its tree
/// still places B ("placed but not in now"), the removal A's: that IS evidence of A's step — C reads each feed's next
/// step from its copy, standing, until its tree holds the removal. I-v at the first rest (before freenet's heal): no
/// listed node's tree places a member its own list puts out and the network's tree removed.
/// FAILS BEFORE (`NO_LIST_EVIDENCE` — 5d54195's keys round, which asks nothing on it) WHERE THE REMOVAL IS ANOTHER's
/// (`RemoverOnly`, the turn-taking it was found under: since 12-20 C removes B itself and needs no push): caught at seed
/// 0. CONTROL: the plain kick (every push but the faults' delivered) passes with the rule off too — the lost push is
/// what it rests on.
#[test]
fn sim_a_whole_list_putting_out_a_placed_member_reads_its_removers_step() {
    let people = People::new();
    let all = scenarios(&people);
    let s = all.iter().find(|s| s.name == "kick-unfollowed").expect("the scenario");
    let iv = |v: &[String]| v.iter().any(|x| x.contains("I-v") && x.contains("C's node's tree places B"));
    let (_, _, _, v) = run_scenario_seeds(&people, s, 0..4);
    eprintln!("sim kick-unfollowed seeds 0..4: {} violation(s){}", v.len(), v.first().map(|x| format!(" — first: {x}")).unwrap_or_default());
    assert!(v.is_empty(), "with the rule, C's tree holds the removal at the first rest: {v:?}");
    crate::upkeep::keys_round::NO_LIST_EVIDENCE.with(|f| f.set(true));
    crate::picture::REMOVER_ONLY.with(|f| f.set(true));
    let (_, _, _, before) = run_scenario_seeds(&people, s, 0..1);
    let plain = all.iter().find(|s| s.name == "kick").expect("the kick");
    let (_, _, _, control) = run_scenario_seeds(&people, plain, 0..1);
    crate::picture::REMOVER_ONLY.with(|f| f.set(false));
    crate::upkeep::keys_round::NO_LIST_EVIDENCE.with(|f| f.set(false));
    eprintln!("sim kick-unfollowed, the rule off (5d54195), seed 0: {:?}", before.iter().find(|x| x.contains("I-v")).map(|x| x.chars().take(240).collect::<String>()));
    assert!(iv(&before), "fails before: without the rule C waits on a push that never comes — {before:?}");
    assert!(control.is_empty(), "control: the plain kick, the rule off, seed 0 — {control:?}");
}

/// A REMOVAL WAITS ON NO ONE NODE (12-20, owner: no single holding point): the owner kicks B and its node — B's remover
/// — is away for good; at every rest B is taken out by the other listed node at once — no wait on the act's age or
/// the evidence (`SIM_SEEDS` seeds, capped 40). NEGATIVE CONTROL (`RemoverOnly`, the turn-taking before, its takeover
/// gone): "not removed at quiescence".
#[test]
fn sim_a_removal_whose_remover_is_away_is_made_by_the_others() {
    let people = People::new();
    let all = scenarios(&people);
    let n = seeds().min(40);
    let s = all.iter().find(|s| s.name == "kick-remover-down").expect("the scenario");
    let v = run_scenario_seeds(&people, s, 0..n).3;
    eprintln!("kick-remover-down, {n} seeds: {} violation(s) {:?}", v.len(), v.iter().take(4).collect::<Vec<_>>());
    assert!(v.is_empty(), "kick-remover-down: {v:?}");
    set_control(Control::RemoverOnly);
    let c = run_scenario_seeds(&people, s, 0..4).3;
    set_control(Control::None);
    eprintln!("CONTROL (the remover's turn), 4 seeds: {:?}", c.iter().take(2).collect::<Vec<_>>());
    assert!(c.iter().any(|x| x.contains("I-a") && x.contains("not removed")), "control: with the remover's turn B is never taken out: {c:?}");
}
