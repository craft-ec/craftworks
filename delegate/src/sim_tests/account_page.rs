//! THE ACCOUNT's TREE WITH ITS PAGE OPEN: its own long run of key changes.

use super::*;

// ---- THE ACCOUNT's TREE WITH ITS PAGE OPEN: the page's own long run of key changes, its writes asking (G2c 3b) ----

/// THE PAGE-OPEN ACCOUNT SCENARIO (`own-long-run`, live k95-long-tree on 16c3391): A's page open beside its node; at random
/// it makes KEY CHANGES of the account's tree (merged from the channel as the network holds it, written as a step SIGNED
/// by its identity — `Request::Sign`, the fork guard the node's writes share — and its generation HELD, `EpochHold`), and
/// WRITES (`Decide { why: write }`, identity.js `decide`: each answer read after its round, the reads it names answered from
/// the network, asked again while it names any); the scheduler wakes, notifies, delivers, delays, drops and stales the
/// node's asks. I-i NO ASK LEFT SHORT WHILE THE NODE COULD SETTLE ITS PICTURE: a write's or a key change's ask never
/// ends on a picture short only of a stale copy (`StateBehind`, `OwnSignedUnread`) — a read settles that. At rest (the
/// page closed): one head, A and B placed, the mark the current generation (I-b); I-c, I-d as every scenario.
/// A write's bound, in the scheduler's steps (identity.js `writing`'s `WAIT.answer`: a few of the node's wake-ups — each
/// step wakes it about one time in eight).
const WRITE_BOUND: usize = 30;
pub(crate) fn run_account_page(seeds: u64) -> (u64, usize, usize, Vec<String>) {
    run_account_page_with(seeds, false)
}
/// THE SECOND DEVICE JOINS WHILE THE PAGE WRITES (`device-joins`, live k95-long-tree on 81eec94): the account's tree
/// places A alone; its member NOT FOLLOWED YET (a fresh account before its mandate's first tick: `door::follows` false —
/// its round's first reads unsubscribed); B's device CREDENTIALED at step `JOIN` (the devices list on the network gains
/// it — another device's write, never this identity's); the member followed at `FOLLOWED` (its mandate handed); A's page
/// then ADDS B in its next key change (members.js `account()`'s reconcile) and writes. At rest: A and B placed, one head,
/// the mark the current generation (I-b) — before, the node held its first copy of the devices list for good, B's add
/// refused by its check, nothing after it merged, no mark ever (the write refused after its bound).
pub(crate) fn run_account_join(seeds: u64) -> (u64, usize, usize, Vec<String>) {
    run_account_page_with(seeds, true)
}
const JOIN: usize = 4;
const FOLLOWED: usize = 10;
fn run_account_page_with(seeds: u64, joins: bool) -> (u64, usize, usize, Vec<String>) {
    let mut base = crate::account_tests::world(!joins);
    fresh_card(&mut base);
    if joins {
        // (NOT FOLLOWED YET: its mandate last handed past `ACTIVE` wake-ups ago.)
        identity::upkeep_set_tick(&mut base.h, &base.member);
        base.h.set_secret(identity::UPKEEP_WAKEUPS, &(30 + crate::door::ACTIVE + 1).to_le_bytes());
        assert!(!crate::door::follows(&base.h, &base.member), "not followed yet");
    }
    let node = Node { h: std::mem::take(&mut base.h), member: base.member, key: SigningKey::from_bytes(&[0x31; 32]), outbox: Vec::new(), told: BTreeMap::new(), subs: BTreeSet::new(), lost: BTreeMap::new() };
    let mut net = std::mem::take(&mut base.net);
    for (id, st) in net.st.clone() {
        net.history.insert(id, vec![st]);
    }
    net.keep_history = true;
    let mut w = World { net, nodes: vec![node], acts: Vec::new(), page_ops: BTreeSet::new(), page_marks_moved: Vec::new(), page_writes: (0, 0), pages_open: vec![false], old_build: vec![false; 4], stub_wrote: Vec::new(), clock: NOW_S, writers_in: BTreeSet::new(), down: BTreeSet::new(), nf: NetFaults::default(), unfollowed: Vec::new(), slow_files: None, unsalted: false, salt_asked: false, salt_asker: None };
    // (The home page's grant of the account's channel: what its `Sign` of a step needs.)
    assert!(matches!(identity::serve(&mut w.nodes[0].h, Request::Grant { tables: vec![identity::CHANNEL.into()] }, [9; 32]), identity::Answer::Granted { .. }));
    OVER_OPS.with(|o| *o.borrow_mut() = (0, 0));
    let mut c0 = Count::default();
    account_settle(&mut w, &base, &mut c0);
    let (a, b) = (base.a.id.0.to_bytes(), base.b.id.0.to_bytes());
    assert!(joins || account_tree(&w, &base, &[a, b]).1.contains(&b), "before the run: B placed");
    assert!(!joins || !account_tree(&w, &base, &[a]).1.contains(&b), "before the run: B not placed");
    // (THE SEEDS SPLIT OVER THREADS — each its own clone of the settled world: a seed's run is independent of the others,
    // and one thread ran 1000 seeds in ~100 minutes. Their records — `decide::DECIDED`, `picture::JUDGED` — are per thread.)
    let range = seed_range(seeds);
    let threads = std::thread::available_parallelism().map_or(4, |n| n.get()).min(8) as u64;
    let chunk = (range.end - range.start).div_ceil(threads).max(1);
    let control = CONTROL.with(|c| c.get());
    let parts: Vec<(u64, usize, usize, Vec<String>)> = std::thread::scope(|sc| {
        let hs: Vec<_> = (range.start..range.end)
            .step_by(chunk as usize)
            .map(|from| {
                let (w, base) = (&w, &base);
                let to = (from + chunk).min(range.end);
                sc.spawn(move || {
                    set_control(control);
                    run_account_page_seeds(w, base, from..to, joins)
                })
            })
            .collect();
        hs.into_iter().map(|h| h.join().expect("a seed range ran")).collect()
    });
    let (mut steps, mut checks, mut violations, mut ran) = (0, 0, Vec::new(), 0);
    for (n, s, c, v) in parts {
        ran += n;
        steps += s;
        checks += c;
        violations.extend(v);
        if control_on() && !violations.is_empty() {
            break;
        }
    }
    (if control_on() && !violations.is_empty() { ran } else { seeds }, steps, checks, violations)
}
/// A SEED's BUDGET (the guard against a loop that never ends — a bounded wait must end in the simulation exactly as it
/// would live): past it, the seed FAILS, said with its seed and step, instead of hanging the run. Seeds take 1–25 s here.
const SEED_BUDGET: std::time::Duration = std::time::Duration::from_secs(300);
fn run_account_page_seeds(w0: &World, base: &crate::account_tests::World, range: std::ops::Range<u64>, joins: bool) -> (u64, usize, usize, Vec<String>) {
    crate::duty::NO_CAP.with(|f| f.set(true)); // (The wake-up's cap apart, `duty::CAP`: a node here wakes each 20 s, freenet's minute is the cap's; the cost gates hold the cap.)
    let name = if joins { "device-joins" } else { "own-long-run" };
    let (a, b) = (base.a.id.0.to_bytes(), base.b.id.0.to_bytes());
    let base = base;
    let (mut steps, mut checks, mut violations) = (0, 0, Vec::new());
    let mut slowest = (range.start, 0.0f64);
    for seed in range.clone() {
        let t0 = std::time::Instant::now();
        let mut w = w0.clone();
        w.pages_open = vec![true];
        let mut rng = Rng::new(seed + 1);
        let mut count = Count::default();
        OVER_OPS.with(|o| *o.borrow_mut() = (0, 0));
        // (THE OLD BUILD — a v465 tab still deciding on the account's tree beside its node during the rollout: drawn per
        // seed, one seed in three.)
        let old_tab = rng.chance(33);
        w.old_build[0] = old_tab;
        // (A WRITE waiting for the node's mark: the step it began — asked again every step, as identity.js `writing`
        // asks again while none, within its bound.)
        let mut writing_since: Option<usize> = None;
        for step in 0..STEPS {
            count.steps = step;
            if t0.elapsed() > SEED_BUDGET {
                count.violations.push(format!("step {step}: past its budget ({} s) — a loop that does not end", SEED_BUDGET.as_secs()));
                break;
            }
            // (B's device credentialed — the devices list on the network; then the member followed.)
            if joins && step == JOIN {
                let owner = craftworks_account::owner_seed(&[0x77; 16]).unwrap();
                let creds = vec![identity::credential(&base.did, &base.member, &a, &owner), identity::credential(&base.did, &[0xB1; 32], &b, &owner)];
                page_devices(&mut w, base, craftworks_devices_contract::encode(&creds));
            }
            if joins && step == FOLLOWED {
                let m = w.nodes[0].member;
                identity::upkeep_set_tick(&mut w.nodes[0].h, &m);
            }
            let r = rng.below(100);
            if r < 20 {
                // (THIS BUILD's page ASKS its node for a key change of its own leaf — `Decide { why: DECIDE_ROTATE }`, G2c
                // 3d: it makes none itself; an OLD BUILD's tab (v465, drawn per seed) still makes its own, beside its node.)
                if old_tab {
                    page_key_change(&mut w, &base, &mut rng);
                } else {
                    let (_, why, missing) = page_asks_account(&mut w, &mut rng, identity::DECIDE_ROTATE);
                    // (I-i FOR EVERY ASK, not the writes alone — G2c 3d: the page's key changes are ASKS now, and since 3a a
                    // short picture leaves the mark as it stood, so a write is answered whatever the picture: an ask of a
                    // key change its rounds left short ONLY of a copy the network holds past, no read on its way, is the
                    // refusal I-i names — 16c3391's rules (`NoReread`) caught here.)
                    count.checks += 1;
                    let reading = crate::door::outstanding(&w.nodes[0].h) || w.nodes[0].outbox.iter().any(|x| matches!(x, Io::Get { .. }));
                    let net = channel_open(&w, base).map_or(0, |o| o.seq());
                    let settles = |m: &crate::picture::Missing| match m {
                        crate::picture::Missing::StateBehind { seen, .. } => net >= *seen,
                        crate::picture::Missing::OwnSignedUnread { signed, .. } => net >= *signed,
                        _ => false,
                    };
                    if !reading && !missing.is_empty() && missing.iter().all(settles) {
                        count.once("I-i", format!("step {step}: I-i — a key change asked, left undecided while a read could settle its picture ({}): {why}", crate::picture::said(&missing)));
                    }
                }
            } else if writing_since.is_none() && r < 32 {
                writing_since = Some(step);
            } else {
                account_act(&mut w, &mut rng);
            }
            if let Some(since) = writing_since {
                let m = w.nodes[0].member;
                let before = identity::upkeep_decided(&w.nodes[0].h, &m).into_iter().filter(|d| d.space == [0; 32]).max_by_key(|d| d.seq).map(|d| d.seq);
                let (writing, why, missing) = page_write_account(&mut w, &mut rng);
                // (I-j, at each ask: a write answered NO MARK is answered by the case of a round OF THIS ASK — never a
                // case left by a round before while this ask's rounds recorded nothing: the page names the node's case.)
                count.checks += 1;
                let after = identity::upkeep_decided(&w.nodes[0].h, &m).into_iter().filter(|d| d.space == [0; 32]).max_by_key(|d| d.seq);
                let ran = !crate::picture::judged().is_empty() || !missing.is_empty();
                // (The answer names THIS ask's case when it says what its rounds judged missing — recorded again it stays
                // the latest, unchanged: `identity::upkeep_decide`.)
                let names_its_case = !missing.is_empty() && why.contains(&crate::picture::said(&missing));
                let on_its_way = crate::door::outstanding(&w.nodes[0].h) || w.nodes[0].outbox.iter().any(|x| matches!(x, Io::Get { .. }));
                if writing.is_none() && ran && !names_its_case && !on_its_way && after.as_ref().map(|d| d.seq) == before && before.is_some() {
                    count.once("I-j", format!("step {step}: I-j — a write answered no mark with a case its ask's rounds did not record: {}", why.chars().take(160).collect::<String>()));
                }
                if writing.is_some() || step >= since + WRITE_BOUND {
                    writing_since = None;
                }
                // (I-i, at each ask: its rounds judged their picture short ONLY of a stale copy THE NETWORK HOLDS PAST
                // (a read settles it — a step signed whose write never landed does not), and no read is on its way —
                // none handed to the page, none out to the network. WHATEVER THE MARK: since 3a a short picture leaves
                // the mark as it stood, so a write is answered with the last one while its node never settles — asking
                // "no mark" too, the 3b control `NoReread` was caught in no scenario at 200 seeds, 12-01.)
                count.checks += 1;
                // (On its way: a read out to the network, or one the door waits on the page for — the channel, or a block
                // of its tree the round walks.)
                // (…or one the scheduler still holds: a GET in the node's outbox is out to the network — G2c 3a.3, seed
                // 746 under the network's model: the channel's read sat in the outbox, its door entry already answered.)
                let reading = crate::door::outstanding(&w.nodes[0].h) || w.nodes[0].outbox.iter().any(|x| matches!(x, Io::Get { .. }));
                // (The channel opened only when the rest holds — it is the costly part.)
                let net_seq = || channel_open(&w, base).map_or(0, |o| o.seq());
                let settles = |m: &crate::picture::Missing, net: u64| match m {
                    crate::picture::Missing::StateBehind { seen, .. } => net >= *seen,
                    crate::picture::Missing::OwnSignedUnread { signed, .. } => net >= *signed,
                    _ => false,
                };
                if !reading && !missing.is_empty() && { let net = net_seq(); missing.iter().all(|m| settles(m, net)) } {
                    count.once("I-i", format!("step {step}: I-i — a write's ask left short while a read could settle its picture ({}): {why}", crate::picture::said(&missing)));
                    // (A seed's trace, on asking: `SIM_TRACE=own-long-run:<seed>` — the node's recorded steps.)
                    if std::env::var("SIM_TRACE").ok().as_deref() == Some(&format!("{name}:{seed}")) {
                        for l in identity::upkeep_trace_lines(&w.nodes[0].h) {
                            eprintln!("  {l}");
                        }
                    }
                }
            }
            account_check(&w, &base, &mut count, false);
            // (I-k: A MARK IS MOVED ONLY BY THE NODE's ONE RULE — `decide::keep_generations` through `write_epoch`; no page
            // request moves it: an old tab's `EpochHold` of a deeper generation, its `EpochWrite`, refused, the mark as it
            // stood — G2c 3c/3d, live k90-kick-closed run5: a page's history keeping cleared the node's mark.)
            count.checks += 1;
            if let Some(v) = w.page_marks_moved.first() {
                count.once("I-k", format!("step {step}: I-k — a page request moved the mark: {v}"));
            }
        }
        w.pages_open = vec![false];
        account_settle(&mut w, &base, &mut count);
        count.checks += 1;
        let (gen, placed, heads) = account_tree(&w, &base, &[a, b]);
        let mark = identity::account_writing_epoch(&w.nodes[0].h, &w.nodes[0].member);
        // (I-l: THE ACCOUNT's TREE HAS ONE HEAD AT REST — G2c 3d, live k87-three run5: both pages republished operations
        // beside their nodes, the tree 6 → 8 generations in a minute, "not marked clean: 2 heads".)
        count.checks += 1;
        if !heads {
            count.violations.push(format!("quiescence: I-l — the account's tree in more than one head (current {gen:?})"));
        }
        if placed.len() != 2 || gen.is_none() || mark != gen {
            count.violations.push(format!("quiescence: I-b — placed {} member(s), one head {heads}, current {gen:?}, marked {mark:?}", placed.len()));
        }
        if std::env::var("SIM_TRACE").ok().as_deref() == Some(&format!("{name}:{seed}")) || (std::env::var("SIM_TRACE_FAILS").is_ok() && !count.violations.is_empty()) {
            eprintln!("--- at rest --- mark {:?} gen {gen:?} member {}", identity::account_writing_epoch(&w.nodes[0].h, &w.nodes[0].member), hex(&w.nodes[0].member[..4]));
            for l in identity::upkeep_trace_lines(&w.nodes[0].h) {
                eprintln!("  {l}");
            }
        }
        steps += STEPS;
        checks += count.checks;
        if t0.elapsed().as_secs_f64() > slowest.1 {
            slowest = (seed, t0.elapsed().as_secs_f64());
        }
        violations.extend(count.violations.into_iter().map(|v| format!("seed {seed}: {v}")));
        if control_on() && !violations.is_empty() {
            return (seed + 1 - range.start, steps, checks, violations);
        }
    }
    eprintln!("sim {name} seeds {}..{}: slowest seed {} ({:.1} s)", range.start, range.end, slowest.0, slowest.1);
    (range.end - range.start, steps, checks, violations)
}
/// THE PAGE's KEY CHANGE (members.js `account()`'s rotate) on the channel as the network holds it: written as a step
/// signed by its identity (`Request::Sign` — refused past a step its node signed and has not landed: skipped), its
/// generation held (`EpochHold`); the page's request answered (`node::page_asked`).
fn page_key_change(w: &mut World, base: &crate::account_tests::World, rng: &mut Rng) {
    let (a, b) = (base.a.id.0.to_bytes(), base.b.id.0.to_bytes());
    // (THE PAGE's CHECK as it reads the devices list NOW — the network's: B current once credentialed.)
    let b_now = w.net.st.get(&crate::account_tests::devices_id(base)).and_then(|st| craftworks_devices_contract::decode(st)).is_some_and(|c| c.len() > 1);
    let current = if b_now { vec![a, b] } else { vec![a] };
    let check = groups::AccountCheck { current: current.clone(), ever: current, writers: vec![a], leaves: [(a, base.a.leaf_key().to_bytes()), (b, base.b.leaf_key().to_bytes())].into_iter().collect() };
    let mut g = groups::Group::empty(&base.did, base.a.clone());
    g.merge_all(&ops_of_channel(w, base), &check);
    if !g.placed() {
        return;
    }
    // (B CURRENT AND NOT PLACED: the page adds it first — its reconcile — the key change after.)
    // (Through the one door — the page's reconcile: B listed, not placed — added, its key change; else one key change.)
    let mut ops: Vec<Vec<u8>> = Vec::new();
    if b_now && !g.members().contains(&b) {
        let cards: Vec<groups::Card> = [(a, base.a.leaf_key().to_bytes()), (b, base.b.leaf_key().to_bytes())].iter().map(|(m, l)| (hex(m), *m, *l)).collect();
        let listed = [hex(&a), hex(&b)];
        let ins: BTreeMap<String, [u8; 32]> = listed.iter().map(|d| (d.clone(), [0; 32])).collect();
        let rec = g.reconcile(&cards, &|d| listed.iter().any(|l| l == d), &ins, &BTreeMap::new(), blake3::derive_key("sim page reconcile", &rng.next().to_le_bytes()));
        if rec.ops.is_empty() {
            return;
        }
        ops.extend(rec.ops);
    } else {
        let Ok(op) = g.rotate_seeded(blake3::derive_key("sim page key change", &rng.next().to_le_bytes())) else { return };
        ops.push(op);
    }
    let open = |w: &World| channel_open(w, base);
    let app = [9u8; 32];
    // ONE STEP signed by the page's identity (`Request::Sign`) and landed; `false`: refused (past a step its node
    // signed that has not landed — the fork guard).
    let step = |w: &mut World, o: &mut data::Open, (seq, value_hash): (u64, [u8; 32])| {
        let identity::Answer::Signed { sig } = identity::serve(&mut w.nodes[0].h, Request::Sign { params: o.params.clone(), seq, value_hash, space: None, table: Some(identity::CHANNEL.into()) }, app) else { return false };
        let Some(send) = o.commit(sig.try_into().expect("64")) else { return false };
        let io = match send {
            data::Send::Put(state) => Io::Put { code: crate::upkeep::Code::Tail, params: o.params.clone(), state },
            data::Send::Update(delta) => Io::Update { id: o.id_bytes(), delta },
        };
        w.net.answer(&io);
        // (Its versioned copy beside it — the page's one step, FOUNDATION "VERSIONED COPIES".)
        w.net.put_tail_copy(o);
        true
    };
    let Some(mut o) = open(w) else { return };
    // DUE A FLUSH (storage's, as a page does it — the node leaves the account's channel's flush to a page): its tree's
    // blocks put, then the step naming its root.
    if data::flush_due(o.pending_rows(), ops.len()) {
        let Ok(data::Step::Ready(f)) = o.flush() else { return };
        for (sealed, params, state) in f.placed().expect("placed") {
            w.net.answer(&Io::Put { code: if sealed { crate::upkeep::Code::Sealed } else { crate::upkeep::Code::Block }, params: params.to_vec(), state: state.to_vec() });
        }
        if !step(w, &mut o, (f.seq, f.hash)) {
            return;
        }
        let Some(again) = open(w) else { return };
        o = again;
    }
    let rows: Vec<(Vec<u8>, Vec<u8>)> = ops.iter().map(|op| (format!("o/{}", craftworks_rules::members::keyop_key(op)).into_bytes(), hex(op).into_bytes())).collect();
    let Some(rows) = o.prepare_rows(&rows) else { return };
    if !step(w, &mut o, rows) {
        return;
    }
    for op in &ops {
        w.page_ops.insert(hash_of(op));
    }
    // (ITS HOLD of the generation it reached — refused since G2c 3d, the mark as it stood: I-k.)
    let (epoch, secret) = g.generations().into_iter().max_by_key(|(e, _)| *e).expect("a generation");
    let node = &mut w.nodes[0];
    let before = identity::account_writing_epoch(&node.h, &node.member);
    let a = identity::serve(&mut node.h, Request::EpochHold { space: None, epoch, secret }, app);
    if CONTROL.with(|c| c.get()) == Control::PageHolds {
        let m = node.member;
        identity::hold_epoch(&mut node.h, &m, None, epoch, &secret);
        if before.is_some_and(|l| epoch >> 24 > l >> 24) {
            identity::write_epoch(&mut node.h, &m, None, None);
        }
    }
    let after = identity::account_writing_epoch(&node.h, &node.member);
    if after != before || a != identity::Answer::Refused(identity::Why::NodeOnly) {
        w.page_marks_moved.push(format!("an old tab's hold of {epoch}: answered {a:?}, the mark {before:?} → {after:?}"));
    }
    let node = &mut w.nodes[0];
    let out = crate::node::page_asked(&mut node.h);
    emit(&mut node.outbox, out);
}
/// THE PAGE's WRITE (identity.js `decide`, one ask): `Decide { why: write }` answered after its round
/// (`identity::decided_for`, as the delegate's entry answers it), the reads it names answered from the network and asked
/// again — `DECIDE_ROUNDS` (8) at most. `(the mark it was answered, why, what the node's last picture missed)`.
fn page_write_account(w: &mut World, rng: &mut Rng) -> (Option<u64>, String, Vec<crate::picture::Missing>) {
    let r = page_asks_account(w, rng, identity::DECIDE_WRITE);
    w.page_writes.0 += 1;
    if r.0.is_some() {
        w.page_writes.1 += 1;
    }
    r
}
/// THE PAGE ASKS its node about the account's tree (`why`: a write, a key change of its own leaf — G2c 3d), as
/// identity.js `decide` does: `(the mark it was answered, why, what the node's last picture missed)`.
fn page_asks_account(w: &mut World, rng: &mut Rng, why: u8) -> (Option<u64>, String, Vec<crate::picture::Missing>) {
    let app = [9u8; 32];
    crate::picture::JUDGED.with(|j| j.borrow_mut().clear());
    let mut answer: Option<identity::Answer> = None;
    for _ in 0..1 + 8 {
        // (ONE READ PATH: the node reads for its round itself — its reads answered by the network between the page's
        // asks, as freenet answers them; the page asks again while the node marks no generation to write, as identity.js
        // waits on the node's mark.)
        if let Some(identity::Answer::Decided { writing, .. }) = &answer {
            if writing.is_some() {
                break;
            }
            while !w.nodes[0].outbox.is_empty() {
                let io = w.nodes[0].outbox.remove(0);
                deliver(w, 0, io, false, rng);
            }
        }
        let stir: [u8; 32] = blake3::derive_key("sim page stir", &rng.next().to_le_bytes());
        let node = &mut w.nodes[0];
        identity::serve(&mut node.h, Request::Decide { space: None, stir, why }, app);
        let out = crate::node::page_asked(&mut node.h);
        emit(&mut node.outbox, out);
        answer = Some(identity::decided_for(&node.h, &node.member, None));
        if std::env::var("SIM_TRACE").is_ok_and(|t| t.starts_with("own-long-run") || t.starts_with("device-joins")) {
            if let Some(identity::Answer::Decided { writing, why, wanted, .. }) = &answer {
                eprintln!("write ask at w{} d{}: mark {writing:?}, wanted {:?} (net seq {:?}), outbox [{}], why {} — judged [{}]", identity::upkeep_wakeups(&w.nodes[0].h), identity::upkeep_decides(&w.nodes[0].h), wanted.iter().map(|x| hex(&x[..4])).collect::<Vec<_>>(), wanted.iter().map(|id| w.net.st.get(id).and_then(|s| w.net.params.get(id).and_then(|p| craftec_tail_contract::read(p, s))).and_then(|(_, t)| t).map(|t| t.signed.seq)).collect::<Vec<_>>(), w.nodes[0].outbox.iter().map(|x| format!("{x:?}").chars().take(60).collect::<String>()).collect::<Vec<_>>().join(" | "), why.chars().take(90).collect::<String>(), crate::picture::said(&crate::picture::judged()));
            }
        }
    }
    match answer {
        Some(identity::Answer::Decided { writing, why, .. }) => (writing, why, crate::picture::judged()),
        a => panic!("a page's Decide is answered Decided: {a:?}"),
    }
}
