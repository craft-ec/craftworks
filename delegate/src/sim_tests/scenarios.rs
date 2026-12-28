//! THE SCENARIOS of a space, and one seeded run of each.

use super::*;

/// (The trace's LEGEND: each contract id's first 4 bytes, named — whose key log, card, catalog, feed; the writers bag.)
fn legend(w: &World, people: &People) {
    let h4 = |id: &[u8; 32]| hex(&id[..4]);
    let mut l = vec![format!("{} writers bag", h4(&crate::testnet::id(BAG, &table::sealed_bag_address(&SPACE, "writers"))))];
    for i in 0..4 {
        let n = (b'A' + i as u8) as char;
        let p = &people.0[i];
        l.push(format!("{} {n}'s key log", h4(&crate::testnet::id(IDLOG, &p.did))));
        l.push(format!("{} {n}'s card", h4(&data::Open::new(TAIL, &SigningKey::from_bytes(&p.data).verifying_key().to_bytes(), "card").id_bytes())));
        let member = w.nodes[i].member;
        for t in ["tables", "pub-keyops"] {
            let name = table::table_name(&SPACE, t);
            l.push(format!("{} {n}'s {t}", h4(&data::Open::new(TAIL, &member, &name).id_bytes())));
        }
        l.push(format!("{} {n}'s acts", h4(&data::Open::new(TAIL, &member, &blinded("acts")).id_bytes())));
    }
    eprintln!("legend: {}", l.join("; "));
}

/// A SCENARIO: its world, its acts at their steps (`(step, act index into the world's acts)`), which pages are open.
pub(crate) struct Scenario {
    pub(crate) name: &'static str,
    /// The acts before the run (settled first), and the writers they made.
    pub(crate) before: Vec<serde_json::Value>,
    pub(crate) before_writers: Vec<usize>,
    /// `(step, act)`: each written at its step by the owner's page (its writer joining as it is added).
    pub(crate) script: Vec<(usize, serde_json::Value)>,
    pub(crate) pages_open: [bool; 4],
    /// Who the script puts out (their removals counted, I-a).
    pub(crate) put_out: Vec<usize>,
    /// How the world starts (no tree yet; rows pending in every feed).
    pub(crate) shape: Shape,
    /// Nodes DOWN for the run and its first rest, up for a second (an admitter away while a listed member enters by
    /// itself; back, it answers its history ask).
    pub(crate) down_run: Vec<usize>,
    /// Nodes down for good (their account's lowest device, asleep: concurrent heads never wait on it).
    pub(crate) down_always: Vec<usize>,
    /// At rest, every account's list LOSES the space (a v465 page's forget, 12-09): handed to each node as KNOWN — I-r.
    pub(crate) lost: bool,
    /// `(reader, writer)`: every change of the writer's key operations NEVER PUSHED to the reader until freenet's heal,
    /// and its reads of them answered from its node's stale copy — a reader not following them (live k90 r1 on 5d54195:
    /// fx at the 240-subscription cap, A's removal of B in its key operations' seq 3 never reached C's node).
    pub(crate) unfollowed: Option<(usize, usize)>,
    /// `(node, back)`: that node LEAVES once its removal is on the network — before its salt (G2c 3e's open item: the
    /// remover away after the removal, before the salt); `back`: up again after the rest, its writes held meanwhile
    /// landing late (a late remover — I-a's salts judged again).
    pub(crate) leaves: Option<(usize, bool)>,
    /// `Scenario::leaves` EARLY: the node leaves once its removal is on the network, BEFORE its departed record (I-g's
    /// open item: nobody wrote it) — every other listed node writes the record the merged key operations carry.
    pub(crate) early: bool,
}
impl Scenario {
    pub(crate) fn of(name: &'static str, before: Vec<serde_json::Value>, before_writers: Vec<usize>, script: Vec<(usize, serde_json::Value)>, pages_open: [bool; 4], put_out: Vec<usize>) -> Scenario {
        Scenario { name, before, before_writers, script, pages_open, put_out, shape: Shape::default(), down_run: Vec::new(), down_always: Vec::new(), lost: false, unfollowed: None, leaves: None, early: false }
    }
}

pub(crate) fn scenarios(people: &People) -> Vec<Scenario> {
    let added = |i: usize, at: u64| json!({ "act": "added", "did": people.did(i), "at": at });
    let removed = |i: usize, at: u64| json!({ "act": "remove", "did": people.did(i), "at": at });
    // (The LOWEST placed member of A, B, C — whose node resolves concurrent heads at once: down for good in `heads-down`.)
    let lowest = (0..3).min_by_key(|&i| people.member(i)).expect("three");
    let others: Vec<usize> = (0..3).filter(|&i| i != lowest).collect();
    let mut open = [false; 4];
    for &i in &others {
        open[i] = true;
    }
    vec![
        Scenario::of("join", vec![], vec![], vec![(3, added(1, 10)), (20, added(2, 11))], [false; 4], vec![]),
        Scenario::of("self-enter", vec![], vec![], vec![(3, added(2, 10))], [false, false, true, false], vec![]),
        Scenario::of("kick", vec![added(1, 10), added(2, 11)], vec![1, 2], vec![(5, removed(1, 20))], [false; 4], vec![1]),
        Scenario::of("kick+join", vec![added(1, 10), added(2, 11)], vec![1, 2], vec![(5, removed(1, 20)), (5, added(3, 21))], [false; 4], vec![1]),
        // THE KICK WITH THE TWO WHO STAY's PAGES OPEN (G2c 3e: live k90-kick-closed, C's page wrote a salt 100 s before
        // A's node wrote its own): one salt for the one removal, its nodes' alone — `kick` is the same, every page closed.
        Scenario::of("kick-open", vec![added(1, 10), added(2, 11)], vec![1, 2], vec![(5, removed(1, 20))], [true, false, true, false], vec![1]),
        // NOTHING A NEWCOMER's PLACEMENT NEEDS WAITS ON ONE NODE (FOUNDATION, 12-10): a kick and a join with a MEMBER's
        // node away for good (C: the owner's node removes, admits and answers; C's share of anything taken over). (The
        // OWNER's node away for good: `kick-remover-down`, below.)
        Scenario { down_always: vec![2], ..Scenario::of("kick+join-down", vec![added(1, 10), added(2, 11)], vec![1, 2], vec![(5, removed(1, 20)), (5, added(3, 21))], [false; 4], vec![1]) },
        // A REMOVAL WITH ITS REMOVER's NODE AWAY FOR GOOD (FOUNDATION, the audit's (3)): the owner's page kicks B, the
        // owner's node — B's remover — away for good; C's node removes B at once (every listed node does, 12-20).
        Scenario { down_always: vec![0], ..Scenario::of("kick-remover-down", vec![added(1, 10), added(2, 11)], vec![1, 2], vec![(5, removed(1, 20))], [false; 4], vec![1]) },
        Scenario::of("re-key", vec![added(1, 10), added(2, 11)], vec![1, 2], vec![(30, removed(2, 20))], [true, true, false, false], vec![2]),
        // G2c PHASE 2 — what only a page decided before, every page closed (or one asking its node, `Decide`):
        // THE TREE MADE by its creator's node (no tree yet; B added).
        Scenario { shape: Shape { no_root: true, ..Shape::default() }, ..Scenario::of("create", vec![], vec![], vec![(3, added(1, 10))], [false; 4], vec![]) },
        // A LISTED MEMBER ENTERS BY ITSELF and asks its history: the owner's node away (B placed before; C added by the
        // owner's page — then away); back at rest, it answers.
        Scenario { down_run: vec![0, 1], ..Scenario::of("enter", vec![added(1, 10)], vec![1], vec![(3, added(2, 11))], [false; 4], vec![]) },
        // CONCURRENT HEADS with the lowest placed member's node asleep for good: the others' pages make key changes at
        // once, and ask their nodes (`Decide`, as about to write too).
        Scenario { down_always: vec![lowest], ..Scenario::of("heads-down", vec![added(1, 10), added(2, 11)], vec![1, 2], vec![(40, added(3, 12))], open, vec![]) },
        // A FEED PAST THE FLUSH MARK: every device's key operations with rows pending — the nodes' writes flush their
        // public trees first.
        Scenario { shape: Shape { fill: 29, ..Shape::default() }, ..Scenario::of("long-feed", vec![], vec![], vec![(3, added(1, 10)), (20, added(2, 11))], [false; 4], vec![]) },
        // EVERY CARD IN A TREE PAST ONE LEVEL (k87-three on 81eec94): members join and one is put out, pages open asking
        // their nodes — every node reads every card whole.
        Scenario { shape: Shape { deep_cards: true, ..Shape::default() }, ..Scenario::of("deep-card", vec![added(1, 10)], vec![1], vec![(3, added(2, 11)), (30, removed(1, 20))], [true, false, true, false], vec![1]) },
        // THE KICK, ITS REMOVAL NEVER PUSHED TO A READER NOT FOLLOWING IT (live k90 r1 on 5d54195): A's key operations
        // never pushed to C until freenet's heal, C's reads of them answered from its stale copy. C's whole list puts B
        // out; at the first rest C's tree must not place B (I-v).
        // THE REMOVER LEAVES AFTER THE REMOVAL, BEFORE THE SALT (G2c 3e's open item): the owner's node removes B, its
        // removal on the network, and goes away before its salt; C's node writes the merged tree's salt at once
        // (`rekey::canonical`) — one salt, the files re-keyed. Back after the rest, the owner's node's writes
        // held meanwhile land late: the same salt, never a second (`kick-remover-leaves` stays away for good).
        Scenario { leaves: Some((0, false)), ..Scenario::of("kick-remover-leaves", vec![added(1, 10), added(2, 11)], vec![1, 2], vec![(5, removed(1, 20))], [false; 4], vec![1]) },
        // THE REMOVER LEAVES AFTER THE REMOVAL, BEFORE ITS DEPARTED RECORD (I-g): the owner's node removes B and goes away
        // before writing where B's feeds stood; C's node writes the record the merged key operations carry
        // (`keys_round::departed_converge`) — B's devices, once. Back after the rest (`-back`), the owner's node's own
        // write lands late: the same record, never a second.
        Scenario { leaves: Some((0, false)), early: true, ..Scenario::of("kick-remover-leaves-early", vec![added(1, 10), added(2, 11)], vec![1, 2], vec![(5, removed(1, 20))], [false; 4], vec![1]) },
        Scenario { leaves: Some((0, true)), early: true, ..Scenario::of("kick-remover-early-back", vec![added(1, 10), added(2, 11)], vec![1, 2], vec![(5, removed(1, 20))], [false; 4], vec![1]) },
        Scenario { leaves: Some((0, true)), ..Scenario::of("kick-remover-back", vec![added(1, 10), added(2, 11)], vec![1, 2], vec![(5, removed(1, 20))], [false; 4], vec![1]) },
        // A SPACE's FIRST SALT, ITS NODES' (G2c 4a — a page drew one on its first upload: two pages, two salts numbered
        // 0): members join with pages open, each upload asking its node; one salt numbered 0 at rest, whoever wrote it.
        // With a kick (`-kick`): the first salt, then the removal's.
        Scenario { shape: Shape { files: true, unsalted: true, ..Shape::default() }, ..Scenario::of("first-salt", vec![added(1, 10)], vec![1], vec![(3, added(2, 11))], [true, true, true, false], vec![]) },
        // …asked by the late joiner's page ALONE (C, added at step 3): its node asks its history for the first key change.
        Scenario { shape: Shape { files: true, unsalted: true, salt_asker: Some(2), ..Shape::default() }, ..Scenario::of("first-salt-joiner", vec![added(1, 10)], vec![1], vec![(3, added(2, 11))], [true, true, true, false], vec![]) },
        Scenario { shape: Shape { files: true, unsalted: true, ..Shape::default() }, ..Scenario::of("first-salt-kick", vec![added(1, 10), added(2, 11)], vec![1, 2], vec![(25, removed(1, 20))], [true, false, true, false], vec![1]) },
        // TWO PUT OUT, ONE AFTER THE OTHER (12-20): B and C kicked by the owner's page; A's and D's nodes both remove
        // each at once and salt from what each read — two removal sets, two first key changes — and converge on the
        // merged tree's salts (`rekey::canonical`).
        Scenario::of("kick-two", vec![added(1, 10), added(2, 11), added(3, 12)], vec![1, 2, 3], vec![(5, removed(1, 20)), (9, removed(2, 21))], [false; 4], vec![1, 2]),
        Scenario { unfollowed: Some((2, 0)), ..Scenario::of("kick-unfollowed", vec![added(1, 10), added(2, 11)], vec![1, 2], vec![(5, removed(1, 20))], [false; 4], vec![1]) },
    ]
}

// EVERY INVARIANT ENFORCED (11-28): any violation of I-a..I-d, at any step or at rest, fails the run — none is OPEN.
// The I-b findings of phase 1, each fixed at its cause (`.claude/g2c-plan.md` Phase 1): join seeds 48/64/100/146 and
// self-enter 30 (`Reading::bag_due`: a read took another round's answer of the writers bag before its members were read,
// read no feed, judged the space "not migrated"); self-enter 124/156 (`Missing::OwnSignedUnread`: a node decided on its
// own feed read below its page's landed step and wrote past it, dropping the page's operations); join 27, self-enter
// 96/136/161/183/198, re-key 26 (the SIMULATION's own: it notified only what a node's door held, where the network
// notifies what it SUBSCRIBED — `Node::subs`; `SIM_NOTIFY_HELD_ONLY=1` restores the old model); self-enter 5/24
// (`decide::due`: a key change alone is the lowest placed member's); self-enter 633 at 1000 seeds (`node::written_out`:
// a write answered runs the rounds that read its tail).

/// (`Shape::unsalted`: the seeds where an open page asked its node for the space's first salt — exercised, counted over
/// every thread.)
pub(crate) static SALT_ASKED_SEEDS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
thread_local! {
    /// (The seed being traced: its writes said as they land — `SIM_TRACE`.)
    pub(crate) static TRACING: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// (`Scenario::leaves`: the seeds whose remover left with its removal on the network and no salt for it yet — the
    /// case exercised, counted.)
    pub(crate) static LEFT_UNSALTED: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };
    /// (`Scenario::early`: the seeds whose remover left with its removal on the network and no departed record yet.)
    pub(crate) static LEFT_UNRECORDED: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };
    /// (12-20: this seed, some step's feeds held two salts for one number — nodes that salted from different removal
    /// sets, or one removal from two first key changes — and the seeds where it happened, counted.)
    pub(crate) static SEED_SALTS_DIVERGED: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    pub(crate) static SALTS_DIVERGED: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };
    /// (12-20: the seeds where TWO nodes removed one member at once — each its own Remove, merged.)
    pub(crate) static TWO_REMOVERS: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };

}
pub(crate) const SEEDS: u64 = 200;
pub(crate) const STEPS: usize = 120;

/// One scenario over `seeds`: (seeds run, steps, checks, violations — each with its seed).
pub(crate) fn run_scenario(people: &People, s: &Scenario, seeds: u64) -> (u64, usize, usize, Vec<String>) {
    run_scenario_seeds(people, s, seed_range(seeds))
}
pub(crate) fn run_scenario_seeds(people: &People, s: &Scenario, range: std::ops::Range<u64>) -> (u64, usize, usize, Vec<String>) {
    crate::duty::NO_CAP.with(|f| f.set(true)); // (The wake-up's cap apart, `duty::CAP`: a node here wakes each 20 s, freenet's minute is the cap's; the cost gates hold the cap.)
    let seeds = range.end;
    let first = range.start;
    // (The world before the run, settled once — every seed starts from it.)
    // (A scenario that puts someone out: its space has files — a salt the nodes rotate, I-a's salts.)
    let mut base = world_shaped(people, &s.before, &s.before_writers, Shape { files: s.shape.files || !s.put_out.is_empty(), ..s.shape });
    OVER_OPS.with(|o| *o.borrow_mut() = (0, 0));
    let mut c0 = Count::default();
    settle(&mut base, people, &mut c0, &[]);
    // (A negative control may already break the world before the run: caught there, before any seed.)
    if control_on() && !c0.violations.is_empty() {
        return (0, 0, c0.checks, c0.violations.into_iter().map(|v| format!("before the run: {v}")).collect());
    }
    assert!(c0.violations.is_empty(), "{}: the world before the run is sound: {:?}", s.name, c0.violations);
    if !s.before.is_empty() {
        let held = holds_its_keys(&base, people);
        if control_on() && held.is_some() {
            return (0, 0, c0.checks, vec![format!("before the run: I-b — {}", held.expect("some"))]);
        }
        assert_eq!(held, None, "{}: before the run, every listed member holds its keys", s.name);
    }
    let removals: Vec<[u8; 32]> = s.put_out.iter().map(|&i| people.member(i)).collect();
    // (Listed before the run — each node read it whole while settling: I-n.)
    let listed_before = roster(&base, people);
    let (mut steps, mut checks, mut violations) = (0, 0, Vec::new());
    for seed in range {
        let mut w = base.clone();
        w.pages_open = s.pages_open.to_vec();
        w.down = s.down_run.iter().chain(&s.down_always).copied().collect();
        let mut rng = Rng::new(seed + 1);
        // (Each open page this build's or an old build's tab, drawn for the seed.)
        w.old_build = (0..4).map(|_| rng.chance(50)).collect();
        let mut count = Count::default();
        SEED_SALTS_DIVERGED.with(|f| f.set(false));
        OVER_OPS.with(|o| *o.borrow_mut() = (0, 0));
        TRACING.with(|t| t.set(std::env::var("SIM_TRACE").ok().as_deref() == Some(&format!("{}:{seed}", s.name))));
        w.nf = NetFaults { on: true, seed, ..NetFaults::default() };
        w.slow_files = s.leaves.map(|(i, _)| i);
        w.unfollowed = s.unfollowed.map(|(reader, writer)| vec![(reader, keyops_of(&w, writer))]).unwrap_or_default();
        for step in 0..STEPS {
            count.steps = step;
            for (at, a) in &s.script {
                if *at == step {
                    let i = (0..4).find(|&i| a["did"] == people.did(i)).unwrap();
                    // (A REMOVAL made NOW: its `at` the world's clock, as a page's act carries its device's — the time a
                    // departed record carries, the same on every node. Other acts as scripted: their seeds' paths
                    // unchanged.)
                    let mut a = a.clone();
                    if a["act"] == "remove" {
                        a["at"] = json!(w.clock * 1000);
                    }
                    w.acts.push((format!("a{}", w.acts.len()), a.clone()));
                    write_acts(&mut w);
                    if a["act"] == "added" {
                        writer(&mut w, people, i);
                    }
                }
            }
            act(&mut w, people, &mut rng, true);
            // (THE REMOVER LEAVES once its removal's round is done on the network — its key operations' step and copy, its
            // departures — every write it still has to send its FILES' (a salt; slow, `World::slow_files`) —
            // `Scenario::leaves`: those held while it is away (sent late if it comes back; never, if not). Left before its
            // salt is on the network: counted.)
            if let Some((i, _)) = s.leaves {
                // (EARLY: once its removal's step and copy are out — its departed record's writes, and its files', held.)
                let other = if s.early {
                    w.nodes[i].outbox.iter().any(|io| !matches!(io, Io::Get { .. }) && !files_write(&w, i, io) && !departed_write(&w, i, io))
                } else {
                    departures_recorded(&w, people, &s.put_out).is_some() || w.nodes[i].outbox.iter().any(|io| !matches!(io, Io::Get { .. }) && !files_write(&w, i, io))
                };
                if !w.down.contains(&i) && !other && ops_in(&w.net.st, &w.nodes[i].member).iter().any(|o| groups::op_info(o).is_some_and(|x| x.1 == "remove")) {
                    w.down.insert(i);
                    if departures_recorded(&w, people, &s.put_out).is_some() {
                        LEFT_UNRECORDED.with(|c| c.set(c.get() + 1));
                    }
                    if salts(&w).iter().all(|(_, n, _)| *n < removals.len() as i64) {
                        LEFT_UNSALTED.with(|c| c.set(c.get() + 1));
                    }
                }
            }
            check_step(&w, people, &mut count, &removals);
            count.checks += 1;
            let still: Vec<String> = roster(&w, people).into_iter().filter(|d| listed_before.contains(d)).collect();
            if let Some(v) = not_listed_said(&w, people, &still) {
                count.once("I-n", format!("step {}: I-n — {v}", count.steps));
            }
        }
        // (Pages closed: the nodes alone bring it to rest — the nodes down left down. No new fault; the pushes lost stay
        // lost, an inbox put not seen yet seen after its time — NO HEARTBEAT: I-v, every version a record names held by
        // what the nodes do alone. Then freenet's own heal on, and the rest every other invariant judges.)
        w.pages_open = vec![false; 4];
        w.nf.on = false;
        w.nf.heartbeat = false;
        settle(&mut w, people, &mut count, &removals);
        // (THE REMOVER AWAY — `Scenario::leaves`: the others run on while it is, 30 minutes past the rest — nothing they
        // owe waits on it.)
        if s.leaves.is_some() {
            let until = w.clock + 2 * 15 * 60;
            while w.clock < until {
                settle(&mut w, people, &mut count, &removals);
            }
        }
        count.checks += 1;
        if let Some(v) = versions_held(&w, people) {
            count.violations.push(format!("rest before freenet's heal: I-v — {v}"));
        }
        // (I-f AT THE FIRST REST too — G2c 3c/3d.7: an inbox put unseen until freenet's heal — an ask, an answer — is
        // read from its copy by the name its putter wrote; history entered by itself held before the heartbeat. Not
        // where the answerers are DOWN through this rest (`enter`: they answer at the second).)
        if s.down_run.is_empty() {
            count.checks += 1;
            if let Some(v) = holds_its_history(&w, people) {
                count.violations.push(format!("rest before freenet's heal: I-f — {v}"));
            }
        }
        w.nf.heartbeat = std::env::var("SIM_NO_HEARTBEAT").is_err();
        settle(&mut w, people, &mut count, &removals);
        count.checks += 1;
        if let Some(v) = one_key_change(&w, &removals, true) {
            count.violations.push(format!("quiescence: I-a — {v}"));
        }
        count.checks += 1;
        if let Some(v) = one_salt(&w, people, removals.len(), true) {
            count.violations.push(format!("quiescence: I-a — {v}"));
        }
        if SEED_SALTS_DIVERGED.with(|f| f.get()) {
            SALTS_DIVERGED.with(|c| c.set(c.get() + 1));
        }
        {
            let mut by: BTreeMap<[u8; 32], BTreeSet<[u8; 32]>> = BTreeMap::new();
            for (_, o) in all_ops(&w, &w.net.st) {
                if let Some((out, issuer)) = groups::remove_of(&o).filter(|_| !w.page_ops.contains(&hash_of(&o))) {
                    by.entry(out).or_default().insert(issuer);
                }
            }
            if by.values().any(|x| x.len() > 1) {
                TWO_REMOVERS.with(|c| c.set(c.get() + 1));
            }
        }
        // (G2c 4a: an upload asked for the space's first salt — its nodes wrote it.)
        count.checks += 1;
        if w.salt_asked {
            SALT_ASKED_SEEDS.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        }
        if w.salt_asked && salts(&w).is_empty() {
            count.violations.push("quiescence: I-a — an upload asked for the space's first salt: no salt at rest".to_string());
        }
        count.checks += 1;
        if let Some(v) = holds_its_keys(&w, people) {
            count.violations.push(format!("quiescence: I-b — {v}"));
        }
        count.checks += 1;
        if let Some(v) = marks_at_rest(&w, people) {
            count.violations.push(format!("quiescence: I-h — {v}"));
        }
        count.checks += 1;
        if let Some(v) = not_listed_said(&w, people, &roster(&w, people)) {
            count.violations.push(format!("quiescence: I-n — {v}"));
        }
        // (THE REMOVER BACK — `Scenario::leaves`: its writes held while away land late; one salt still.)
        if let Some((i, true)) = s.leaves {
            w.down.remove(&i);
            settle(&mut w, people, &mut count, &removals);
            count.checks += 1;
            if let Some(v) = one_salt(&w, people, removals.len(), true) {
                count.violations.push(format!("the remover back: I-a — {v}"));
            }
            count.checks += 1;
            if let Some(v) = one_key_change(&w, &removals, true) {
                count.violations.push(format!("the remover back: I-a — {v}"));
            }
            count.checks += 1;
            if let Some(v) = departures_one_record(&w, people, &s.put_out) {
                count.violations.push(format!("the remover back: I-g — {v}"));
            }
        }
        // (The nodes down for the run back up: a second rest — what they answer, what they read.)
        if !s.down_run.is_empty() {
            w.down = s.down_always.iter().copied().collect();
            settle(&mut w, people, &mut count, &removals);
            count.checks += 1;
            if let Some(v) = holds_its_keys(&w, people) {
                count.violations.push(format!("second rest: I-b — {v}"));
            }
        }
        count.checks += 1;
        if let Some(v) = holds_its_history(&w, people) {
            count.violations.push(format!("quiescence: I-f — {v}"));
        }
        count.checks += 1;
        if let Some(v) = departures_recorded(&w, people, &s.put_out) {
            count.violations.push(format!("quiescence: I-g — {v}"));
        }
        count.checks += 1;
        if let Some(v) = departures_one_record(&w, people, &s.put_out) {
            count.violations.push(format!("quiescence: I-g — {v}"));
        }
        // I-r (RECOVERY, 12-09): every account's list LOSES the space at rest — each node handed it as KNOWN
        // (`identity::MANDATE_KNOWN`), its page asking (`Decide`) — and at the next rest each node said, since: `listed`
        // of an account the list names, never `listed` of one it does not (a real kick stays out).
        if s.lost {
            let since: Vec<u64> = w.nodes.iter().map(|n| identity::upkeep_decided(&n.h, &n.member).iter().map(|d| d.seq).max().unwrap_or(0)).collect();
            for n in 0..w.nodes.len() {
                let node = &mut w.nodes[n];
                if let Some((me, mut ms)) = identity::upkeep_mandate(&node.h, &node.member) {
                    ms.iter_mut().for_each(|m| m.state = identity::MANDATE_KNOWN.to_vec());
                    identity::upkeep_set_mandate(&mut node.h, &node.member, &me, &ms);
                }
                page_looks(&mut w, n);
            }
            settle(&mut w, people, &mut count, &removals);
            count.checks += 1;
            if let Some(v) = known_judged(&w, people, &since) {
                count.violations.push(format!("lost list: I-r — {v}"));
            }
        }
        // (A seed's trace, on asking: `SIM_TRACE=<scenario>:<seed>` — each node's recorded steps, in order.)
        if std::env::var("SIM_TRACE").ok().as_deref() == Some(&format!("{}:{seed}", s.name)) {
            legend(&w, people);
            for (i, n) in w.nodes.iter().enumerate() {
                eprintln!("--- node {} ---", (b'A' + i as u8) as char);
                let h4 = |id: &[u8; 32]| hex(&id[..4]);
                eprintln!(
                    "  at rest: round {}, dirty {}, inputs [{}], held-differs [{}], door [{}], SUBSCRIBED UNHELD STALE [{}]",
                    n.h.get_secret(crate::upkeep::ROUND).is_some_and(|b| !b.is_empty()),
                    crate::upkeep::dirty_for_tests(&n.h).len(),
                    crate::upkeep::inputs_of(&n.h, &n.member, &SPACE).iter().map(h4).collect::<Vec<_>>().join(" "),
                    w.net.st.iter().filter(|(id, st)| crate::door::held(&n.h, id).is_some_and(|x| x != **st)).map(|(id, _)| h4(id)).collect::<Vec<_>>().join(" "),
                    crate::upkeep::inputs_of(&n.h, &n.member, &SPACE).iter().map(|id| format!("{}={}", h4(id), crate::door::entry_said(&n.h, id))).collect::<Vec<_>>().join(" "),
                    n.subs.iter().filter(|id| crate::door::held(&n.h, id).is_none() && n.told.get(*id) != w.net.st.get(*id)).map(h4).collect::<Vec<_>>().join(" ")
                );
                for l in identity::upkeep_trace_lines(&n.h) {
                    eprintln!("  {l}");
                }
            }
            for (i, o) in all_ops(&w, &w.net.st) {
                let (h, kind, preds, by) = groups::op_info(&o).unwrap();
                eprintln!("op {} {kind} in {} by {} on [{}]{}", hex(&h[..4]), (b'A' + i as u8) as char, hex(&by[..4]), preds.iter().map(|p| hex(&p[..4])).collect::<Vec<_>>().join(" "), if w.page_ops.contains(&h) { " (old page)" } else { "" });
            }
        }
        steps += STEPS;
        checks += count.checks;
        violations.extend(count.violations.into_iter().map(|v| format!("seed {seed}: {v}")));
        // (A negative control stops at its first catch: one seed is the finding.)
        if control_on() && !violations.is_empty() {
            return (seed + 1, steps, checks, violations);
        }
    }
    // (THE COPIES' READ COST under the faults — every node, every seed: GETs of a copy, and how many were not there.)
    if !control_on() {
        let (gets, misses) = crate::versioned::GETS.with(|c| c.replace((0, 0)));
        eprintln!("sim {} copies read: {gets} GET(s), {misses} not there ({} seed(s))", s.name, seeds - first);
    }
    (seeds, steps, checks, violations)
}
