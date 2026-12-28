//! THE RUNS over many seeds, and the NEGATIVE CONTROLS: each rule switched off must be caught.

use super::*;

/// The seeds a run covers: `0..seeds`, or the one `SIM_SEED` names (a traced seed alone).
pub(crate) fn seed_range(seeds: u64) -> std::ops::Range<u64> {
    // (`SIM_SEED_FROM=a`: the seeds a..`seeds` — one long scenario's run split across processes.)
    let from = std::env::var("SIM_SEED_FROM").ok().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
    match std::env::var("SIM_SEED").ok().and_then(|s| s.parse::<u64>().ok()) {
        Some(s) => s..s + 1,
        None => from.min(seeds)..seeds,
    }
}
pub(crate) fn seeds() -> u64 {
    std::env::var("SIM_SEEDS").ok().and_then(|s| s.parse().ok()).unwrap_or(SEEDS)
}

/// One scenario's result: (name, seeds, steps, checks, violations, seconds).
type Ran = (String, u64, usize, usize, Vec<String>, f64);
/// A NEGATIVE CONTROL: one deleted rule restored (`ShortDecides`: every picture judged whole — the rule `picture`
/// replaced, `named_unread` → false, "nothing waiting" alone), or one phase-2 decision switched off.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum Control {
    None,
    ShortDecides,
    NoCreate,
    NoEnter,
    NoAsk,
    NoHeadsFallback,
    NoPublicFlush,
    NoDeparted,
    /// G2c 3a: the identity before 3a — a page's `EpochWrite` taken (`write_epoch`).
    PageMarks,
    /// G2c 3a: the node never marks (`decide::NO_MARK`) — only a page did, before.
    NoNodeMark,
    /// G2c 3b: a stale copy not read again at once (`picture::NO_REREAD`) — 16c3391's rule.
    NoReread,
    /// k87-three on 81eec94: a card's tree read one level only (`table::ONE_LEVEL_CARDS`).
    OneLevelCards,
    /// k95-long-tree on 81eec94: a door entry first made unsubscribed held as content-addressed for good
    /// (`door::HELD_FOR_GOOD`).
    HeldForGood,
    /// G2c 3b: the node reconciles nothing (`decide::NO_RECONCILE`) — only a page did (members.js `reconcileNow`).
    NoReconcile,
    /// G2c 3b: the node holds no space generation (`decide::NO_HOLD`) — only a page did (members.js `keepGenerations`).
    NoHold,
    /// G2c 3c/3d: the identity before them — a page's `EpochHold` held, and one deeper than the mark CLEARED it (the
    /// k90-kick-closed run5 mechanism: conversation.js `keepHistory` cleared the node's mark).
    PageHolds,
    /// G2c 3c/3d.4: the node decides its card names no member and writes nothing (`account_round::NO_OWN_MEMBER` —
    /// 8750b33, where only the page wrote it).
    NoOwnMember,
    /// G2c 3c/3d.5: a node's run sends every UPDATE it makes, two of one contract included (`door::NO_SPACING` — 9d8cf1e).
    NoSpacing,
    /// G2c 3c/3d.6: no versioned copy written or read, no own copy kept (`versioned::NO_VERSIONED` — c32cb9e).
    NoVersioned,
    /// G2c 3c/3d.7: an inbox item (a history ask, an answer) named nowhere and copied nowhere (`history_round::NO_NAMED`
    /// — 85a5de0).
    NoNamed,
    /// G2c 3e: the node never rotates a removal's salt (`rekey_round::NO_ROTATE`) — only a page did, before.
    NoRotate,
    /// 12-20: each node's salt from its LOCAL view, never derived again from the merged graph (`rekey_round::LOCAL_SALT`).
    LocalSalt,
    /// 12-20: the turn-taking before — a put-out member removed by its REMOVER's node alone (`picture::REMOVER_ONLY`).
    RemoverOnly,
    /// 12-20: no node writes the merged departed record (`keys_round::NO_DEPARTED_CONVERGE`) — each remover its own.
    NoDepartedConverge,
    /// G2c 4a: the node never writes a space's first salt (`keys_round::NO_FIRST_SALT` — 46f22aa, a page drew it).
    NoFirstSalt,
    /// G2c 4a: every node draws its own first salt (`keys_round::RANDOM_FIRST_SALT` — the page's draw, on each node).
    RandomFirstSalt,
    /// G2c 4a: the first salt from the tree's own generations only (`keys_round::NO_FIRST_SALT_HISTORY` — 39562ea): a
    /// late joiner alone asking, no salt at rest.
    NoFirstSaltHistory,
}
thread_local! {
    pub(crate) static CONTROL: std::cell::Cell<Control> = const { std::cell::Cell::new(Control::None) };
}
pub(crate) fn control_on() -> bool {
    CONTROL.with(|c| c.get()) != Control::None
}
pub(crate) fn set_control(c: Control) {
    CONTROL.with(|x| x.set(c));
    crate::picture::SHORT_DECIDES.with(|f| f.set(c == Control::ShortDecides));
    crate::decide::NO_CREATE.with(|f| f.set(c == Control::NoCreate));
    crate::decide::NO_ENTER.with(|f| f.set(c == Control::NoEnter));
    crate::history_round::NO_ASK.with(|f| f.set(c == Control::NoAsk));
    crate::decide::NO_HEADS_FALLBACK.with(|f| f.set(c == Control::NoHeadsFallback));
    // (The fallback is the RANK's; 12-20 there is no rank and an eligible head needs none: the control is the rule
    // before whole — concurrent heads rootless, the lowest node's alone.)
    crate::decide::RANKED_HEADS.with(|f| f.set(c == Control::NoHeadsFallback));
    groups::NO_ELIGIBLE.with(|f| f.set(c == Control::NoHeadsFallback));
    crate::write::NO_PUBLIC_FLUSH.with(|f| f.set(c == Control::NoPublicFlush));
    crate::upkeep::keys_round::NO_DEPARTED.with(|f| f.set(c == Control::NoDeparted));
    crate::decide::NO_MARK.with(|f| f.set(c == Control::NoNodeMark));
    crate::picture::NO_REREAD.with(|f| f.set(c == Control::NoReread));
    crate::table::ONE_LEVEL_CARDS.with(|f| f.set(c == Control::OneLevelCards));
    crate::door::HELD_FOR_GOOD.with(|f| f.set(c == Control::HeldForGood));
    crate::decide::NO_RECONCILE.with(|f| f.set(c == Control::NoReconcile));
    crate::decide::NO_HOLD.with(|f| f.set(c == Control::NoHold));
    crate::account_round::NO_OWN_MEMBER.with(|f| f.set(c == Control::NoOwnMember));
    crate::door::NO_SPACING.with(|f| f.set(c == Control::NoSpacing));
    crate::versioned::NO_VERSIONED.with(|f| f.set(c == Control::NoVersioned));
    crate::history_round::NO_NAMED.with(|f| f.set(c == Control::NoNamed));
    crate::rekey_round::NO_ROTATE.with(|f| f.set(c == Control::NoRotate));
    crate::rekey_round::LOCAL_SALT.with(|f| f.set(c == Control::LocalSalt));
    crate::picture::REMOVER_ONLY.with(|f| f.set(c == Control::RemoverOnly));
    crate::upkeep::keys_round::NO_DEPARTED_CONVERGE.with(|f| f.set(c == Control::NoDepartedConverge));
    crate::upkeep::keys_round::NO_FIRST_SALT.with(|f| f.set(c == Control::NoFirstSalt));
    crate::upkeep::keys_round::RANDOM_FIRST_SALT.with(|f| f.set(c == Control::RandomFirstSalt));
    crate::upkeep::keys_round::NO_FIRST_SALT_HISTORY.with(|f| f.set(c == Control::NoFirstSaltHistory));
}

/// EVERY SCENARIO RUN, each on its own thread (the tests' records — `decide::DECIDED`, `picture::JUDGED` — are per
/// thread), under `control`.
fn run_all(control: Control, only: Option<&str>) -> Vec<Ran> {
    let people = People::new();
    let scen = scenarios(&people);
    let n = seeds();
    std::thread::scope(|sc| {
        let mut hs = Vec::new();
        for s in scen.iter().filter(|s| only.is_none_or(|o| o == s.name)) {
            let people = &people;
            hs.push(sc.spawn(move || {
                set_control(control);
                let t = std::time::Instant::now();
                // (A SLOW SCENARIO's seeds split over threads — `deep-card` reads every card's tree, ~18 s a seed: each
                // range its own clone of the settled world, as `own-long-run`'s.)
                let (a, b, c, d) = if s.name == "deep-card" && !control_on() {
                    let range = seed_range(n);
                    let chunk = (range.end - range.start).div_ceil(8).max(1);
                    let parts: Vec<(u64, usize, usize, Vec<String>)> = std::thread::scope(|sc2| {
                        let hs2: Vec<_> = (range.start..range.end)
                            .step_by(chunk as usize)
                            .map(|from| {
                                let to = (from + chunk).min(range.end);
                                sc2.spawn(move || {
                                    set_control(control);
                                    run_scenario_seeds(people, s, from..to)
                                })
                            })
                            .collect();
                        hs2.into_iter().map(|h| h.join().expect("a seed range ran")).collect()
                    });
                    parts.into_iter().fold((n, 0, 0, Vec::new()), |(n, st, ch, mut v), (_, s2, c2, v2)| {
                        v.extend(v2);
                        (n, st + s2, ch + c2, v)
                    })
                } else {
                    run_scenario(people, s, n)
                };
                (s.name.to_string(), a, b, c, d, t.elapsed().as_secs_f64())
            }));
        }
        if only.is_none_or(|o| o == "device-out") {
            hs.push(sc.spawn(move || {
                set_control(control);
                let t = std::time::Instant::now();
                let (a, b, c, d) = run_account(n);
                ("device-out".to_string(), a, b, c, d, t.elapsed().as_secs_f64())
            }));
        }
        if only.is_none_or(|o| o == "device-out-seed") {
            hs.push(sc.spawn(move || {
                set_control(control);
                let t = std::time::Instant::now();
                let (a, b, c, d) = run_account_seed(n);
                ("device-out-seed".to_string(), a, b, c, d, t.elapsed().as_secs_f64())
            }));
        }
        if only.is_none_or(|o| o == "device-joins") {
            hs.push(sc.spawn(move || {
                set_control(control);
                let t = std::time::Instant::now();
                let (a, b, c, d) = run_account_join(n);
                ("device-joins".to_string(), a, b, c, d, t.elapsed().as_secs_f64())
            }));
        }
        if only.is_none_or(|o| o == "own-long-run") {
            hs.push(sc.spawn(move || {
                set_control(control);
                let t = std::time::Instant::now();
                let (a, b, c, d) = run_account_page(n);
                ("own-long-run".to_string(), a, b, c, d, t.elapsed().as_secs_f64())
            }));
        }
        hs.into_iter().map(|h| h.join().expect("a scenario ran")).collect()
    })
}

/// THE SIMULATION: every scenario over its seeds, every invariant after every step — none violated. Said per scenario:
/// seeds run, steps, invariant checks, violations.
#[test]
fn sim_the_nodes_decide_only_on_whole_pictures() {
    let t = std::time::Instant::now();
    let mut failed = Vec::new();
    for (name, n, steps, checks, v, secs) in run_all(Control::None, std::env::var("SIM_ONLY").ok().as_deref()) {
        eprintln!("sim {name:<11} seeds {n}, steps {steps}, invariant checks {checks}, violations {} ({secs:.1} s)", v.len());
        for x in v.iter().take(8) {
            eprintln!("    {x}");
        }
        failed.extend(v.iter().map(|x| format!("{name}: {x}")));
    }
    eprintln!("sim: all scenarios in {:.1} s", t.elapsed().as_secs_f64());
    assert!(failed.is_empty(), "{} violation(s), first: {:?}", failed.len(), failed.iter().take(5).collect::<Vec<_>>());
}

/// THE NEGATIVE CONTROL: the deleted rules back (`picture::SHORT_DECIDES` — EVERY picture judged WHOLE, whatever it
/// misses: the rules `picture` replaced) — caught in EVERY scenario within the seeds, each seed printed. (Phase 1's
/// control judged whole only a picture short of an unread named account or by a stale state: caught in kick and
/// device-out alone, G2c phase 2 (c).)
#[test]
fn sim_negative_control_a_short_picture_deciding_is_caught() {
    let mut missed = Vec::new();
    for (name, n, _, _, v, _) in run_all(Control::ShortDecides, std::env::var("SIM_ONLY").ok().as_deref()) {
        eprintln!("sim negative control {name:<11} seeds {n}: violations {}{}", v.len(), v.first().map(|x| format!(" — first: {x}")).unwrap_or_default());
        if v.is_empty() {
            missed.push(name);
        }
    }
    assert!(missed.is_empty(), "the rules restored: every scenario must catch a decision on a short picture — not caught in {missed:?}");
}

/// EACH PHASE-2 DECISION's NEGATIVE CONTROL (G2c phase 2): the decision switched off, the scenario that covers it fails
/// within the seeds — the tree never made (`create`), a listed member never entering by itself or never asking its
/// history (`enter`), concurrent heads left to an absent lowest node (`heads-down`), a public feed due a flush refused
/// (`long-feed`), a departure never recorded (`kick`).
#[test]
fn sim_negative_controls_of_each_phase_2_decision_are_caught() {
    let mut missed = Vec::new();
    for (control, scenario) in [(Control::NoCreate, "create"), (Control::NoEnter, "enter"), (Control::NoAsk, "enter"), (Control::NoHeadsFallback, "heads-down"), (Control::NoPublicFlush, "long-feed"), (Control::NoDeparted, "kick")] {
        for (name, n, _, _, v, _) in run_all(control, Some(scenario)) {
            eprintln!("sim control {control:?} on {name}: seeds {n}, violations {}{}", v.len(), v.first().map(|x| format!(" — first: {x}")).unwrap_or_default());
            if v.is_empty() {
                missed.push(format!("{control:?} on {name}"));
            }
        }
    }
    assert!(missed.is_empty(), "every decision switched off must be caught: not caught — {missed:?}");
}

/// ONE SALT PER REMOVAL WITH TWO NODES, PAGES CLOSED AND OPEN (G2c 3e): B put out of A's space, A and C stay — each
/// one's node runs the files re-key; `kick` with every page closed, `kick-open` with A's and C's open (this build's or
/// an old build's tab, drawn per seed). At every step and at rest every salt for one number is the same secret, and at
/// rest the space's salts as its readers merge them are the merged tree's, numbered 1 (I-a's salts — every node writes
/// them, 12-20). CONTROLS, each caught within the seeds: the node never rotating (`NoRotate`, the page's rotation gone
/// with 3e — no salt at rest), each node's salt from its local view never derived again from the merge (`LocalSalt`).
#[test]
fn one_salt_per_removal_with_two_nodes_pages_closed_and_open() {
    let mut failed = Vec::new();
    for only in ["kick", "kick-open"] {
        for (name, n, _, checks, v, _) in run_all(Control::None, Some(only)) {
            eprintln!("one salt: {name} seeds {n}, checks {checks}, violations {}", v.len());
            failed.extend(v.iter().map(|x| format!("{name}: {x}")));
        }
    }
    assert!(failed.is_empty(), "{} violation(s), first: {:?}", failed.len(), failed.iter().take(5).collect::<Vec<_>>());
    let mut caught = Vec::new();
    for control in [Control::NoRotate, Control::LocalSalt] {
        let v: Vec<String> = ["kick", "kick-open", "re-key"].iter().flat_map(|only| run_all(control, Some(only))).flat_map(|(name, _, _, _, v, _)| v.into_iter().map(move |x| format!("{name}: {x}"))).collect();
        let salt = v.iter().find(|x| x.contains("I-a") && x.contains("salt"));
        eprintln!("one salt: control {control:?} — {} violation(s){}", v.len(), salt.map(|x| format!(", first of salts: {x}")).unwrap_or_default());
        caught.push((control, salt.is_some()));
    }
    assert!(caught.iter().all(|(_, c)| *c), "every control must be caught by I-a's salts: {caught:?}");
}

/// NO SINGLE HOLDING POINT FOR A REMOVAL (owner 12-20): every listed node removes a put-out member at once and writes its
/// salt and departed record — `kick`: A's and C's nodes both remove B; `kick-two`: A's and D's nodes remove B and C, each
/// salting from the removals it read first. At rest ONE salt per removal as the readers merge it — the merged tree's —
/// and ONE departed record per device (I-a, I-g). Exercised, counted on this thread: seeds where two nodes removed one
/// member (> 0), seeds where two salts for one number stood at some step and converged (> 0). CONTROL (`LocalSalt`:
/// each node's salt from its local view, never derived again from the merge): caught by I-a's salts at rest.
#[test]
fn two_nodes_removing_at_once_converge_on_one_salt_and_one_record() {
    let people = People::new();
    let all = scenarios(&people);
    let n = seeds();
    let (mut two, mut diverged, mut failed) = (0, 0, Vec::new());
    for name in ["kick", "kick-two"] {
        let s = all.iter().find(|s| s.name == name).expect("the scenario");
        TWO_REMOVERS.with(|c| c.set(0));
        SALTS_DIVERGED.with(|c| c.set(0));
        let (ran, _, checks, v) = run_scenario(&people, s, n);
        let (t, d) = (TWO_REMOVERS.with(|c| c.get()), SALTS_DIVERGED.with(|c| c.get()));
        eprintln!("at once: {name} seeds {ran}, checks {checks}, violations {}; two removers of one member in {t} seed(s), two salts for one number at some step in {d}", v.len());
        for x in v.iter().take(5) {
            eprintln!("    {x}");
        }
        failed.extend(v.into_iter().map(|x| format!("{name}: {x}")));
        two += t;
        diverged += d;
    }
    assert!(failed.is_empty(), "{} violation(s), first: {:?}", failed.len(), failed.iter().take(5).collect::<Vec<_>>());
    assert!(two > 0, "the case is exercised: two nodes removed one member at once in some seed");
    assert!(diverged > 0, "the case is exercised: two salts for one number stood at some step (different removal sets) in some seed");
    set_control(Control::LocalSalt);
    let v: Vec<String> = ["kick", "kick-two"].iter().flat_map(|name| run_scenario(&people, all.iter().find(|s| s.name == *name).expect("the scenario"), n.min(40)).3).collect();
    set_control(Control::None);
    let salt = v.iter().find(|x| x.contains("I-a") && x.contains("salt"));
    eprintln!("at once: control LocalSalt — {} violation(s){}", v.len(), salt.map(|x| format!(", first of salts: {x}")).unwrap_or_default());
    assert!(salt.is_some(), "the control (salts from the local view) must diverge, caught by I-a's salts: {v:?}");
}

/// A SPACE's FIRST SALT IS ITS NODES' (G2c 4a): open pages about to upload ask (`Decide { why: DECIDE_SALT }`), the nodes
/// write the salt made from the tree's first key change — at every step and at rest one salt numbered 0 (then the
/// removal's, `first-salt-kick`), and an asked salt there at rest. Exercised: seeds where a page asked, counted (> 0).
/// CONTROLS: the node never writing it (`NoFirstSalt`, 46f22aa's rule with no page to draw it — no salt at rest), every
/// node drawing its own (`RandomFirstSalt`, the page's draw moved to each node — two salts numbered 0).
#[test]
fn a_spaces_first_salt_is_its_nodes_one_salt_whoever_writes_it() {
    let mut failed = Vec::new();
    for only in ["first-salt", "first-salt-kick", "first-salt-joiner"] {
        for (name, n, _, checks, v, _) in run_all(Control::None, Some(only)) {
            eprintln!("first salt: {name} seeds {n}, checks {checks}, violations {}", v.len());
            failed.extend(v.iter().map(|x| format!("{name}: {x}")));
        }
    }
    assert!(failed.is_empty(), "{} violation(s), first: {:?}", failed.len(), failed.iter().take(5).collect::<Vec<_>>());
    let asked = SALT_ASKED_SEEDS.load(std::sync::atomic::Ordering::Relaxed);
    eprintln!("first salt: {asked} seed run(s) where a page asked for the first salt");
    assert!(asked > 0, "the case is exercised: a page asked for the first salt in some seed");
    let mut caught = Vec::new();
    for control in [Control::NoFirstSalt, Control::RandomFirstSalt, Control::NoFirstSaltHistory] {
        let v: Vec<String> = ["first-salt", "first-salt-kick", "first-salt-joiner"].iter().flat_map(|only| run_all(control, Some(only))).flat_map(|(name, _, _, _, v, _)| v.into_iter().map(move |x| format!("{name}: {x}"))).collect();
        let salt = v.iter().find(|x| x.contains("I-a") && x.contains("salt"));
        eprintln!("first salt: control {control:?} — {} violation(s){}", v.len(), salt.map(|x| format!(", first of salts: {x}")).unwrap_or_default());
        caught.push((control, salt.is_some()));
    }
    assert!(caught.iter().all(|(_, c)| *c), "every control must be caught by I-a's salts: {caught:?}");
}

/// A REMOVAL's SALT WITH ITS REMOVER's NODE GONE AFTER THE REMOVAL (12-20: no single holding point): the owner's node
/// removes B and leaves, its removal on the network, before its salt — every other listed node writes the merged tree's
/// salt at once (`rekey::canonical`): at rest one salt as merged, numbered 1; `kick-remover-back`: the owner's node back,
/// its writes held meanwhile landing late — still the merged tree's. Exercised: seeds where the remover left with no
/// salt on the network, counted (> 0). CONTROL (`RemoverOnly`, the turn-taking before 12-20 with its takeover gone):
/// the salt waits on the remover's node — caught by I-a's salts at quiescence.
#[test]
fn a_removals_salt_is_every_nodes_when_its_remover_leaves_before_it() {
    let mut failed = Vec::new();
    for only in ["kick-remover-leaves", "kick-remover-back"] {
        for (name, n, _, checks, v, _) in run_all(Control::None, Some(only)) {
            eprintln!("salt takeover: {name} seeds {n}, checks {checks}, violations {}", v.len());
            for x in v.iter().take(5) {
                eprintln!("    {x}");
            }
            failed.extend(v.iter().map(|x| format!("{name}: {x}")));
        }
    }
    assert!(failed.is_empty(), "{} violation(s), first: {:?}", failed.len(), failed.iter().take(5).collect::<Vec<_>>());
    // (The case exercised — counted on one thread: the scenario run here.)
    let people = People::new();
    let s = scenarios(&people).into_iter().find(|s| s.name == "kick-remover-leaves").expect("the scenario");
    LEFT_UNSALTED.with(|c| c.set(0));
    let (n, ..) = run_scenario(&people, &s, seeds());
    let left = LEFT_UNSALTED.with(|c| c.get());
    eprintln!("salt takeover: kick-remover-leaves — {left} of {n} seed(s) the remover left with its removal on the network and no salt");
    assert!(left > 0, "the case is exercised: the remover left before its salt in some seed");
    set_control(Control::RemoverOnly);
    let v = run_scenario(&people, &s, seeds()).3;
    set_control(Control::None);
    let salt = v.iter().find(|x| x.contains("I-a") && x.contains("salt"));
    eprintln!("salt takeover: control RemoverOnly — {} violation(s){}", v.len(), salt.map(|x| format!(", first of salts: {x}")).unwrap_or_default());
    assert!(salt.is_some(), "the control (the remover's turn) must leave the space unsalted, caught by I-a's salts: {v:?}");
}

/// A REMOVAL's DEPARTED RECORD WITH ITS REMOVER's NODE GONE AFTER THE REMOVAL (12-20): the owner's node removes B and
/// leaves at once, its removal on the network, before writing where B's feeds stood — every other listed node writes
/// the record the merged key operations carry (`keys_round::departed_converge`): at rest B's record as merged, its
/// devices exactly B's, one record (I-g); `kick-remover-early-back`: the owner's node back, its own record landing
/// late — the same bytes as merged. Exercised: seeds where the remover left with no record on the network, counted
/// (> 0). CONTROL (`RemoverOnly`, the remover's turn): nobody else writes it — caught by I-g at quiescence.
#[test]
fn a_removals_departed_record_is_every_nodes_when_its_remover_leaves_before_it() {
    let mut failed = Vec::new();
    for only in ["kick-remover-leaves-early", "kick-remover-early-back"] {
        for (name, n, _, checks, v, _) in run_all(Control::None, Some(only)) {
            eprintln!("departed takeover: {name} seeds {n}, checks {checks}, violations {}", v.len());
            for x in v.iter().take(5) {
                eprintln!("    {x}");
            }
            failed.extend(v.iter().map(|x| format!("{name}: {x}")));
        }
    }
    assert!(failed.is_empty(), "{} violation(s), first: {:?}", failed.len(), failed.iter().take(5).collect::<Vec<_>>());
    let people = People::new();
    let s = scenarios(&people).into_iter().find(|s| s.name == "kick-remover-leaves-early").expect("the scenario");
    LEFT_UNRECORDED.with(|c| c.set(0));
    let (n, ..) = run_scenario(&people, &s, seeds());
    let left = LEFT_UNRECORDED.with(|c| c.get());
    eprintln!("departed takeover: kick-remover-leaves-early — {left} of {n} seed(s) the remover left with its removal on the network and no departed record");
    assert!(left > 0, "the case is exercised: the remover left before its departed record in some seed");
    set_control(Control::RemoverOnly);
    let v = run_scenario(&people, &s, seeds()).3;
    set_control(Control::None);
    let g = v.iter().find(|x| x.contains("I-g"));
    eprintln!("departed takeover: control RemoverOnly — {} violation(s){}", v.len(), g.map(|x| format!(", first of I-g: {x}")).unwrap_or_default());
    assert!(g.is_some(), "the control (the remover's turn) must leave B's record unwritten, caught by I-g: {v:?}");
}

/// PHASE 3a's NEGATIVE CONTROLS (G2c 3a — I-h): the identity taking a page's mark (`PageMarks`: an old page's
/// `EpochWrite` moves it — `re-key`, A's and B's pages open) and a node that never marks (`NoNodeMark`: at rest no
/// listed node marks the current generation, so no page write would seal — `join`, every page closed) are each caught.
#[test]
fn sim_negative_controls_of_phase_3a_are_caught() {
    let mut missed = Vec::new();
    for (control, scenario) in [(Control::PageMarks, "re-key"), (Control::NoNodeMark, "join")] {
        for (name, n, _, _, v, _) in run_all(control, Some(scenario)) {
            eprintln!("sim control {control:?} on {name}: seeds {n}, violations {}{}", v.len(), v.first().map(|x| format!(" — first: {x}")).unwrap_or_default());
            if !v.iter().any(|x| x.contains("I-h")) {
                missed.push(format!("{control:?} on {name}"));
            }
        }
    }
    assert!(missed.is_empty(), "each 3a rule switched off must be caught by I-h: not caught — {missed:?}");
}

/// G2c 3b — THE PAGE PATHS DELETED, THE NODE's TWIN SWITCHED OFF, with this build's pages deciding nothing: the node
/// reconciling nothing (`NoReconcile` — members.js `reconcileNow`'s `g.reconcile`: B never taken out in `kick`, I-a at
/// rest) and holding no generation (`NoHold` — members.js `keepGenerations`: a listed member's node without its keys in
/// `join`, I-b) are each caught.
#[test]
fn sim_negative_controls_of_phase_3b_page_paths_are_caught() {
    let mut missed = Vec::new();
    for (control, scenario, inv) in [(Control::NoReconcile, "kick", "I-a"), (Control::NoHold, "join", "I-b")] {
        for (name, n, _, _, v, _) in run_all(control, Some(scenario)) {
            eprintln!("sim control {control:?} on {name}: seeds {n}, violations {}{}", v.len(), v.first().map(|x| format!(" — first: {x}")).unwrap_or_default());
            if !v.iter().any(|x| x.contains(inv)) {
                missed.push(format!("{control:?} on {name} ({inv})"));
            }
        }
    }
    assert!(missed.is_empty(), "each 3b page path's node twin switched off must be caught: not caught — {missed:?}");
}

/// PHASE 3b's NEGATIVE CONTROL (G2c 3b — I-i): 16c3391's rules (`NoReread`: a stale copy neither read again at once nor
/// let go by the page's signed steps or its tree ahead) — caught by I-i in `own-long-run`: a write's (or a key change's)
/// ask left short while a read could settle its picture.
#[test]
fn sim_negative_control_of_phase_3b_is_caught() {
    let (name, n, _, _, v, _) = run_all(Control::NoReread, Some("own-long-run")).pop().expect("the scenario ran");
    eprintln!("sim control NoReread on {name}: seeds {n}, violations {}{}", v.len(), v.first().map(|x| format!(" — first: {x}")).unwrap_or_default());
    // (Caught by I-i — or I-b. 12-01: with the flush's read-back form replaced (07002e0) it was caught NOWHERE in 200
    // seeds: I-i asked only for a write answered NO mark, and since 3a a short picture leaves the mark standing. I-i now
    // asks of every write's and key change's ask; the page's answers and its follow may lag the network as live ones do.)
    assert!(v.iter().any(|x| x.contains("I-i") || x.contains("I-b")), "16c3391's rules must be caught: {v:?}");
}

/// k87-three's NEGATIVE CONTROL (81eec94's card reader: one level of a card's tree, a second `Need` a card that does not
/// read) — caught in `deep-card`: every card kept past one level, the space's list never read whole, no node marks.
/// G2c 3c/3d's NEGATIVE CONTROL: the identity before them (`PageHolds` — a page's hold of a deeper generation cleared
/// the node's mark) is caught by I-k in `own-long-run`, an old tab's key change on some seed.
#[test]
fn sim_negative_control_of_phase_3c_3d_is_caught() {
    let ran = run_all(Control::PageHolds, Some("own-long-run"));
    assert!(ran.iter().any(|r| r.4.iter().any(|v| v.contains("I-k"))), "PageHolds caught by I-k: {:?}", ran.iter().map(|r| (&r.0, r.4.first())).collect::<Vec<_>>());
}

/// G2c 3c/3d.4's NEGATIVE CONTROL (`NoOwnMember`: 8750b33's node — it reads its card naming no member and writes
/// nothing) — caught by I-o in `device-out`.
#[test]
fn sim_negative_control_of_phase_3c_3d_4_is_caught() {
    let (name, n, _, _, v, _) = run_all(Control::NoOwnMember, Some("device-out")).pop().expect("the scenario ran");
    eprintln!("sim control NoOwnMember on {name}: seeds {n}, violations {}{}", v.len(), v.first().map(|x| format!(" — first: {x}")).unwrap_or_default());
    assert!(v.iter().any(|x| x.contains("I-o")), "8750b33's node must be caught by I-o: {v:?}");
}

/// G2c 3c/3d.5's NEGATIVE CONTROL (`NoSpacing`: 9d8cf1e's door — a run sends two UPDATEs of one contract, the second
/// dropped at the receiving peer) — was caught by I-p. SINCE ONE READ PATH (12-22) no scenario's run makes two UPDATEs
/// of one contract: the one that did was a versioned copy's UPDATE of X beside the node's own step (removed — a copy is
/// a read). Measured (printed); the rule's control is asserted by `door::tests::a_contracts_second_step_in_a_run_is_held`.
/// `SIM_SPACING_SCENARIO`: one scenario (default: every one).
#[test]
fn sim_negative_control_of_phase_3c_3d_5_is_caught() {
    let only = std::env::var("SIM_SPACING_SCENARIO").ok();
    let ran = run_all(Control::NoSpacing, only.as_deref());
    for (name, n, _, _, v, _) in &ran {
        eprintln!("sim control NoSpacing on {name}: seeds {n}, violations {}{}", v.len(), v.first().map(|x| format!(" — first: {x}")).unwrap_or_default());
    }
}

/// G2c 3c/3d.6: c32cb9e's node (no versioned copy, no own copy: `NoVersioned`) under the network's lost pushes and late
/// inbox — caught (each scenario's first seed printed). `SIM_VERSIONED_SCENARIO`: one scenario (default: every one).
#[test]
fn sim_negative_control_of_phase_3c_3d_6_is_caught() {
    let only = std::env::var("SIM_VERSIONED_SCENARIO").ok();
    let ran = run_all(Control::NoVersioned, only.as_deref());
    for (name, n, _, _, v, _) in &ran {
        eprintln!("sim control NoVersioned on {name}: seeds {n}, violations {}{}", v.len(), v.first().map(|x| format!(" — first: {x}")).unwrap_or_default());
    }
    assert!(ran.iter().any(|r| !r.4.is_empty()), "c32cb9e's node must be caught under lost pushes");
}

/// G2c 3c/3d.7's NEGATIVE CONTROL: an inbox item named nowhere (85a5de0) — a history ask or answer whose push is unseen
/// until freenet's heal leaves the entered member without its history at the first rest (I-f), caught in the scenarios
/// where a member enters by itself with its answerers up.
#[test]
fn sim_negative_control_of_named_inbox_items_is_caught() {
    let mut missed = Vec::new();
    for s in ["self-enter", "join"] {
        let (name, n, _, _, v, _) = run_all(Control::NoNamed, Some(s)).pop().expect("the scenario ran");
        eprintln!("sim control NoNamed on {name}: seeds {n}, violations {}{}", v.len(), v.first().map(|x| format!(" — first: {x}")).unwrap_or_default());
        if v.is_empty() {
            missed.push(name);
        }
    }
    assert!(missed.is_empty(), "the control: an inbox item named nowhere must be caught — not in {missed:?}");
}

#[test]
fn sim_negative_control_of_deep_cards_is_caught() {
    let (name, n, _, _, v, _) = run_all(Control::OneLevelCards, Some("deep-card")).pop().expect("the scenario ran");
    eprintln!("sim control OneLevelCards on {name}: seeds {n}, violations {}{}", v.len(), v.first().map(|x| format!(" — first: {x}")).unwrap_or_default());
    assert!(!v.is_empty(), "81eec94's card reader must be caught in deep-card: {v:?}");
}

/// k95-long-tree's NEGATIVE CONTROL (81eec94's door) — caught in `device-joins`: `HeldForGood` (the devices list first
/// read unsubscribed, held for good: B never current to the node, no mark at rest — I-b). (The answer's case — I-j, and
/// `account_round::NO_MERGE_CASE` — is the offline `a_device_credentialed_while_the_page_writes_reaches_the_node`'s.)
#[test]
fn sim_negative_controls_of_the_device_join_are_caught() {
    let mut missed = Vec::new();
    for (control, inv) in [(Control::HeldForGood, "I-b")] {
        let (name, n, _, _, v, _) = run_all(control, Some("device-joins")).pop().expect("the scenario ran");
        eprintln!("sim control {control:?} on {name}: seeds {n}, violations {}{}", v.len(), v.first().map(|x| format!(" — first: {x}")).unwrap_or_default());
        if !v.iter().any(|x| x.contains(inv)) {
            missed.push(format!("{control:?} ({inv})"));
        }
    }
    assert!(missed.is_empty(), "81eec94's rules must be caught in device-joins: not caught — {missed:?}");
}
