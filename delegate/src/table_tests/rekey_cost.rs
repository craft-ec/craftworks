//! WHAT A RE-KEY COSTS its node, and how several nodes share the work.

use super::*;

/// A host that METERS each RUN's charged writes (freenet 0.2.146 charges a delegate's wake-up runs and their resumed
/// legs — every PUT, UPDATE and GET answer a round waits on — their wall time, 10 ms/s, a 10 s burst, and SKIPS a
/// wake-up while that is spent; a run's time is nearly all its secret writes, FOUNDATION §3 R7), both ways: as the node
/// flushed before 12-10 (each changed key its own write) and as it commits now (`commit::flush`: one journal write, the
/// entries it writes out past its bound, the trace).
#[derive(Default)]
struct Metered {
    m: Secrets,
    run: BTreeMap<Vec<u8>, Option<Vec<u8>>>,
    kept: Secrets,
    j: crate::commit::Journal,
    /// Each run's `(writes before, writes now)`.
    runs: Vec<(usize, usize)>,
    /// Each run's copies (`commit::bulk`: each its own write, never journaled).
    copies: Vec<usize>,
    /// Each run's `(bytes written as committed at 6adc7a6 — the whole journal —, bytes written now)`.
    bytes: Vec<(usize, usize, bool)>,
    /// Each run's time here (µs), from the run before's end.
    us: Vec<u128>,
    since: Option<std::time::Instant>,
    /// What freenet 1.0.0 counts of each key (`secrets_store`): its value, and the last one it had before — let go only
    /// with its key — and the most they came to.
    disk: BTreeMap<Vec<u8>, (usize, usize)>,
    most: usize,
}
impl craftworks_identity::Host for Metered {
    fn get_secret(&self, key: &[u8]) -> Option<Vec<u8>> {
        self.m.get_secret(key)
    }
    fn set_secret(&mut self, key: &[u8], value: &[u8]) -> bool {
        if !self.run.contains_key(key) {
            let old = self.m.get_secret(key);
            self.run.insert(key.to_vec(), old);
        }
        self.m.set_secret(key, value)
    }
    fn run_writes(&self) -> usize {
        self.run.len()
    }
}
impl Metered {
    pub(crate) fn end(&mut self) {
        use craftworks_identity::Host;
        let run = std::mem::take(&mut self.run);
        let before = run.iter().filter(|(k, old)| self.m.get_secret(k) != **old).count();
        let writes: BTreeMap<Vec<u8>, Vec<u8>> = run.keys().map(|k| (k.clone(), self.m.get_secret(k).unwrap_or_default())).collect();
        // (Each run's BYTES written: as it commits now — its segment, a compaction's base, its copies — and as the
        // commit of 6adc7a6 did, the whole journal rewritten with its copies.)
        struct Bytes<'a>(&'a mut Secrets, usize, usize, usize, &'a mut BTreeMap<Vec<u8>, (usize, usize)>);
        impl crate::commit::Store for Bytes<'_> {
            fn stored(&self, key: &[u8]) -> Option<Vec<u8>> {
                crate::commit::Store::stored(&*self.0, key)
            }
            fn keep(&mut self, key: &[u8], value: &[u8]) {
                self.1 += value.len();
                if value.is_empty() && crate::commit::bulk(key) {
                    self.4.remove(key);
                } else {
                    let e = self.4.entry(key.to_vec()).or_default();
                    *e = (value.len(), e.0);
                }
                if crate::commit::bulk(key) {
                    self.2 += value.len();
                    self.3 += 1;
                }
                crate::commit::Store::keep(&mut *self.0, key, value)
            }
        }
        let segs = self.j.segments();
        let mut b = Bytes(&mut self.kept, 0, 0, 0, &mut self.disk);
        let now = crate::commit::flush(&mut b, &mut self.j, writes, false, true);
        let (wrote, copies, copies_n) = (b.1, b.2, b.3);
        self.most = self.most.max(self.disk.values().map(|(a, b)| a + b).sum());
        self.copies.push(copies_n);
        // (The COMMIT's bytes — the copies apart, the same both ways.)
        if wrote > copies || self.j.segments() != segs {
            self.bytes.push((crate::commit::whole_journal_bytes(&self.j), wrote - copies, copies > 0));
        }
        for k in run.keys() {
            assert_eq!(crate::commit::view(&self.kept, &self.j, k), self.m.get_secret(k), "the journal over the store reads a key wrong");
        }
        self.runs.push((before, now));
        let t = std::time::Instant::now();
        self.us.push(self.since.map_or(0, |s| t.duration_since(s).as_micros()));
        self.since = Some(t);
    }
}

/// The node's calls, answered until its file is re-keyed and the old pieces burned: how many wake-ups.
fn re_keyed(g: &mut Metered, n: &mut Host2) -> usize {
    let mut wakes = 0;
    let mut todo: Vec<Io> = Vec::new();
    for w in 0..20u64 {
        identity::upkeep_set_clock(&mut g.m, 1_800_000_000 + 60 * w);
        let (_, out) = crate::node::wakeup(g);
        g.end();
        wakes += 1;
        todo.extend(out);
        let mut steps = 0;
        while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
            steps += 1;
            assert!(steps < 5000, "the calls end");
            let out = match n.answer(&io) {
                upkeep::Reply::Got { id, state } => crate::node::got(g, id, state).map(|x| x.2).unwrap_or_default(),
                upkeep::Reply::Put { id, ok } => crate::node::put(g, id, ok).1,
                upkeep::Reply::Updated { id, ok } => crate::node::updated(g, id, ok).1,
            };
            g.end();
            todo.extend(out);
            for id in crate::door::to_follow(g) {
                let out = crate::node::subscribed(g, id, true);
                g.end();
                todo.extend(out);
            }
        }
        let said = crate::testhost::said(&g.m);
        if said.iter().any(|l| l.starts_with("files-burned")) {
            break;
        }
    }
    wakes
}

/// A FILES RE-KEY WITH NO PAGE OPEN, through the node's own entry points (`node::wakeup`, `got`, `put`, `updated` —
/// what freenet's messages call), every run metered. Live k90 r5 (12-09, fz = A's node): the removal's wake-up (w26)
/// re-keyed the space's file — 21 piece PUTs, 23 old pieces burned, the salt, the row — and its answers came back as
/// 102 charged runs before w27; fz then skipped three of this delegate's wake-ups ("Skipping a wake-up that could not
/// start", `parked=false`: its duty budget spent), A's history answer to C went out at w28 instead of w26, and C's node
/// read it ~4 min late. THE GATE: each run commits in one write (and at most `commit::OUT_A_RUN` of the journal's
/// entries written out), the whole re-key at most half what it charged before; CONTROL: as flushed before (each changed
/// key its own write), the same runs charged past two minutes' refill (`REFILL_WRITES`, 10 ms/s at 10 ms a write).
#[test]
fn a_files_rekey_with_no_page_open_charges_its_runs_one_write_each() {
    const REFILL_WRITES: usize = 60;
    let World { h, mut n, .. } = world_of_shape(true, true, Shape::Removal);
    let mut g = Metered { m: h, ..Default::default() };
    // (The world's making is no run: what it wrote is the store the node starts from, no journal.)
    g.kept = g.m.clone();
    let wakes = re_keyed(&mut g, &mut n);
    let said = crate::testhost::said(&g.m);
    assert!(said.iter().any(|l| l.starts_with("files-rekeyed")) && said.iter().any(|l| l.starts_with("files-burned")), "re-keyed and burned through the node's entry points in {wakes} wake-up(s): {said:?}");
    let before: usize = g.runs.iter().map(|r| r.0).sum();
    let now: usize = g.runs.iter().map(|r| r.1).sum();
    // (A run's door copies apart — each its own write, the piece it read: the bound is its commit and its write-out.)
    let most = g.runs.iter().zip(&g.copies).map(|(r, c)| r.1 - c).max().unwrap_or(0);
    let mut slow: Vec<u128> = g.us.clone();
    slow.sort_by(|a, b| b.cmp(a));
    eprintln!("FILES RE-KEY, time here: {} µs in all; the slowest runs {:?}", g.us.iter().sum::<u128>(), &slow[..slow.len().min(8)]);
    eprintln!("FILES RE-KEY, no page open: {} runs over {wakes} wake-up(s); charged writes as flushed before {before} (most in a run {}), as committed now {now} (most in a run {most}); the journal {} B", g.runs.len(), g.runs.iter().map(|r| r.0).max().unwrap_or(0), g.j.bytes());
    assert!(most <= 1 + crate::commit::OUT_A_RUN, "a run charged {most} writes");
    assert!(2 * now <= before, "the re-key charged {now} writes, {before} before: not halved");
    // THE COMMIT's BYTES (rule 2): a run writes its changes, not the journal. Each committing run's commit as 6adc7a6
    // wrote it (the whole journal) and now (its segment; a compaction's base) — door copies apart, the same both ways.
    let med = |v: &mut Vec<usize>| {
        v.sort();
        v.get(v.len() / 2).copied().unwrap_or(0)
    };
    let (b0, b1): (usize, usize) = g.bytes.iter().fold((0, 0), |a, (x, y, _)| (a.0 + x, a.1 + y));
    let mut was: Vec<usize> = g.bytes.iter().map(|(x, _, _)| *x).collect();
    let mut per: Vec<usize> = g.bytes.iter().map(|(_, y, _)| *y).collect();
    let mut was_piece: Vec<usize> = g.bytes.iter().filter(|b| b.2).map(|(x, _, _)| *x).collect();
    let mut per_piece: Vec<usize> = g.bytes.iter().filter(|b| b.2).map(|(_, y, _)| *y).collect();
    let pieces = per_piece.len();
    eprintln!("FILES RE-KEY BYTES: {} committing runs; written as 6adc7a6 {b0} B (median a run {} B), now {b1} B (median a run {} B, most {} B); PIECE runs ({pieces}, a door copy each) median commit 6adc7a6 {} B, now {} B", g.bytes.len(), med(&mut was), med(&mut per), per.iter().max().copied().unwrap_or(0), med(&mut was_piece), med(&mut per_piece));
    // (12-29: the pieces and the part being stored no longer ride in the journal — 1,777,184 B before —, nor in the whole
    // one it is measured by, 17 MB then.)
    assert!(5 * b1 <= 2 * b0 && b1 < 900_000, "the re-key wrote {b1} B, 6adc7a6 {b0} B");
    assert!(before > 2 * REFILL_WRITES, "control: flushed key by key, the same runs charged {before}");
}

/// A LARGE FILE's RE-KEY STAYS WITHIN WHAT FREENET GIVES A DELEGATE (1.0.0: 64 MiB for its secrets, the last value of each
/// key counted beside the one it has). 29 Dec, private nodes and the live build: an 11 MB film's pieces all stayed held,
/// three copies of it filled that, and every later write was refused. The same work holds no more for a file of any size:
/// a part at a time. CONTROL (`door::PIECES_HELD`): they stay.
#[test]
fn a_large_files_rekey_keeps_none_of_its_pieces() {
    let run = |held: bool| {
        FILE_SIZE.with(|s| s.set(11_400_000));
        crate::door::PIECES_HELD.with(|f| f.set(held));
        let World { h, mut n, .. } = world_of_shape(true, true, Shape::Removal);
        let mut g = Metered { m: h, ..Default::default() };
        g.kept = g.m.clone();
        re_keyed(&mut g, &mut n);
        FILE_SIZE.with(|s| s.set(300_000));
        crate::door::PIECES_HELD.with(|f| f.set(false));
        let said = crate::testhost::said(&g.m);
        assert!(said.iter().any(|l| l.starts_with("files-rekeyed")), "{said:?}");
        let left = g.disk.iter().filter(|(k, _)| crate::commit::bulk(k)).map(|(_, (a, b))| a + b).sum::<usize>();
        eprintln!("A LARGE FILE RE-KEYED (held {held}): most {} B, {left} B of copies left, {} runs", g.most, g.runs.len());
        (g.most, left)
    };
    let (most, left) = run(false);
    assert!(most < 24 << 20, "{most} B at most");
    assert!(left < 4 << 20, "{left} B of copies left");
    let (_, kept) = run(true);
    assert!(kept > 10 << 20, "control: {kept} B left");
}

thread_local! {
    /// The test file's size (bytes) in `world_of_shape`.
    pub(crate) static FILE_SIZE: std::cell::Cell<u32> = const { std::cell::Cell::new(300_000) };
}

/// FREENET 0.2.146's DUTY BUCKET for one delegate, as it keeps it (`contract/delegate_capabilities.rs:688-690`: 10 ms a
/// second, a 10 s burst; `:838-840`: a debt floored at −5 s; `:807-821` + `contract.rs:5046-5062`: a wake-up starts only
/// while it is positive, retried at 15 s three times, then SKIPPED), each unprompted run charged its wall time as
/// MEASURED 12-10 on fz (the `spend` build, k90 ×2: every run timed from its first instruction, every gap between two
/// runs on the node's clock): the run's own time by kind, an instance, and the node's inline work for what it sent — a
/// PUT's upsert ~15 ms (+0.45 ms a KB: 20 pieces of 16 KB in 446 ms), an UPDATE's ~15 ms. Self-contained: it reads
/// nothing of the delegate's own accounting (`duty`).
struct Bucket {
    bal: i64,
    t_ms: u64,
    min: i64,
    skipped: Vec<u64>,
    /// Everything charged, in all (µs).
    spent: i64,
}
impl Bucket {
    pub(crate) fn to(&mut self, t_ms: u64) {
        self.bal = (self.bal + (t_ms.saturating_sub(self.t_ms) as i64) * 10).min(10_000_000);
        self.t_ms = t_ms.max(self.t_ms);
    }
    pub(crate) fn run(&mut self, kind: &str, _out: &[Io]) {
        // (CALIBRATED 12-11, spend build on 8d4486a, k90 ×5 back to back, fz and fx: each kind's run as freenet's loop
        // pays it — its whole + an instance + the chain's gap before it, where the node's upserts of what the run before
        // sent fall — at its MEAN × 1.44, the p95/mean of a re-key part's bootstrapped charge: wake 110 ms mean, got 50,
        // put 38, updated 30, subscribed 23, notified 34. `duty::GET_US`/`PUT_US`… are priced the same way.)
        let us: i64 = match kind {
            "wake" => 158_000,
            "got" => 72_000,
            "put" => 54_000,
            "updated" => 43_000,
            "subscribed" => 33_000,
            _ => 48_000,
        };
        self.bal = (self.bal - us).max(-5_000_000);
        self.spent += us;
        self.min = self.min.min(self.bal);
    }
    /// A wake-up's fire at `t_ms`: when it starts (retried at 15 s three times), or `None` — skipped.
    pub(crate) fn admits(&mut self, t_ms: u64) -> Option<u64> {
        for k in 0..4u64 {
            self.to(t_ms + 15_000 * k);
            if self.bal > 0 {
                return Some(t_ms + 15_000 * k);
            }
        }
        None
    }
}


/// What a node did to freenet's bucket doing a FILES RE-KEY WITH A PAGE OF IT OPEN — the page asking twice a minute (its
/// first reads every 30 s), each request and EVERY LEG OF IT free as freenet runs them (`contract.rs:5357`, `:5697`: an
/// answer to what a free run sent is free; only wake-ups, notifications and their legs are charged) — the bucket at
/// `start` µs: `(lowest balance µs, wake-ups skipped, the wake-up it re-keyed by, burned by, charged µs by kind, free runs)`.
/// `(…, free runs, each wake-up period's charged answer runs — the runs besides the wake-up's own)`.
type Opened = (i64, Vec<u64>, Option<u64>, Option<u64>, BTreeMap<&'static str, (usize, i64)>, usize, Vec<usize>);
fn rekey_with_a_page_open(start: i64) -> Opened {
    let World { mut h, mut n, old_key, root0, .. } = world_of_shape(true, true, Shape::Removal);
    let mut b = Bucket { bal: start, t_ms: 0, min: start, skipped: Vec::new(), spent: 0 };
    identity::upkeep_set_clock(&mut h, 1_800_000_000);
    let (mut rekeyed, mut burned) = (None, None);
    let mut by: BTreeMap<&'static str, (usize, i64)> = BTreeMap::new();
    let mut free_runs = 0usize;
    let mut periods: Vec<usize> = Vec::new();
    let charged_runs = |by: &BTreeMap<&'static str, (usize, i64)>| by.iter().filter(|(k, _)| **k != "wake").map(|(_, x)| x.0).sum::<usize>();
    // (Each run: free — nothing charged — or charged as freenet charges it, by kind.)
    type By = BTreeMap<&'static str, (usize, i64)>;
    // (What a run made, followed — `lib.rs` `send`: each answer a run of its own.)
    fn follow(h: &mut Secrets, b: &mut Bucket, by: &mut By, free_runs: &mut usize) -> Vec<Io> {
        let mut out = Vec::new();
        for id in crate::door::to_follow(h) {
            let more = crate::node::subscribed(h, id, true);
            if crate::duty::free() {
                *free_runs += 1;
            } else {
                let before = b.bal;
                b.run("followed", &more);
                let e = by.entry("followed").or_default();
                *e = (e.0 + 1, e.1 + before - b.bal);
            }
            out.extend(more);
        }
        out
    }
    fn answer(h: &mut Secrets, b: &mut Bucket, n: &mut Host2, io: &Io, by: &mut By, free_runs: &mut usize) -> Vec<Io> {
        let (kind, mut out) = match n.answer(io) {
            upkeep::Reply::Got { id, state } => ("got", crate::node::got(h, id, state).map(|x| x.2).unwrap_or_default()),
            upkeep::Reply::Put { id, ok } => ("put", crate::node::put(h, id, ok).1),
            upkeep::Reply::Updated { id, ok } => ("updated", crate::node::updated(h, id, ok).1),
        };
        if crate::duty::free() {
            *free_runs += 1;
        } else {
            let before = b.bal;
            b.run(kind, &out);
            let e = by.entry(kind).or_default();
            *e = (e.0 + 1, e.1 + before - b.bal);
        }
        out.extend(follow(h, b, by, free_runs));
        out
    }
    for w in 0..30u64 {
        identity::upkeep_set_clock(&mut h, 1_800_000_000 + 60 * w);
        let Some(mut t) = b.admits(60_000 * w) else {
            b.skipped.push(w);
            continue;
        };
        let c0 = charged_runs(&by);
        let (_, out) = crate::node::wakeup(&mut h);
        let before = b.bal;
        b.run("wake", &out);
        let e = by.entry("wake").or_default();
        *e = (e.0 + 1, e.1 + before - b.bal);
        let mut todo: Vec<Io> = out;
        todo.extend(follow(&mut h, &mut b, &mut by, &mut free_runs));
        // (The page's requests this minute: at +5 s and +35 s.)
        for k in 0..2u64 {
            let mut steps = 0;
            while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
                steps += 1;
                assert!(steps < 5000, "the calls end");
                t += 30;
                b.to(t);
                let out = answer(&mut h, &mut b, &mut n, &io, &mut by, &mut free_runs);
                todo.extend(out);
            }
            t = 60_000 * w + 5_000 + 30_000 * k;
            b.to(t);
            free_runs += 1;
            todo.extend(crate::node::page_asked(&mut h));
            todo.extend(follow(&mut h, &mut b, &mut by, &mut free_runs));
        }
        while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
            t += 30;
            b.to(t);
            let out = answer(&mut h, &mut b, &mut n, &io, &mut by, &mut free_runs);
            todo.extend(out);
        }
        periods.push(charged_runs(&by) - c0);
        let said = crate::testhost::said(&h);
        if rekeyed.is_none() && said.iter().any(|l| l.starts_with("files-rekeyed")) {
            rekeyed = Some(w);
        }
        if burned.is_none() && read_file(&n.net, &old_key, &root0).is_none() {
            burned = Some(w);
        }
    }
    (b.min, b.skipped, rekeyed, burned, by, free_runs, periods)
}

/// THE k90-SHAPED COST GATE WITH A PAGE OPEN (FOUNDATION §3 R7): the duty gate's re-key — the bucket at 6 s after the
/// joins — with a page of the node open. The page's requests carry the re-key (`node::carry`) and every leg of their
/// chains is free; what an UNPROMPTED run sends — an answer that came back charged — is under the same cap as everything
/// (`duty::CAP`, a wake-up PERIOD: every charged run between two wake-ups). THE DERIVED BOUND: each period's charged
/// answer runs — each the answer to one operation the cap let out, a subscription's its own — at most what was saved and `CAP` a wake-up since; the file
/// re-keyed within 300 s (5 wake-ups), its old pieces burned, no wake-up skipped. (Before the collapse, 12-22: ~0
/// charged, the budget holding an unprompted run's reads for the page — the page-reads-for-node layer P2 deleted.)
/// CONTROL (`duty::NO_CAP`): the same re-key uncapped — a period past the cap. (Each on its own thread: the delegate's
/// per-instance state starts fresh, as an instance.)
#[test]
fn a_files_rekey_with_a_page_open_is_charged_within_the_cap() {
    const START: i64 = 6_000_000;
    let (min, skipped, rekeyed, burned, by, free_runs, periods) = std::thread::spawn(|| rekey_with_a_page_open(START)).join().expect("the run");
    let charged: i64 = by.iter().filter(|(k, _)| **k != "wake").map(|(_, x)| x.1).sum();
    eprintln!("RE-KEY WITH A PAGE OPEN (the bucket at {} ms): lowest balance {} ms, skipped {skipped:?}, re-keyed by wake-up {rekeyed:?}, burned by {burned:?}; charged besides the wake-ups {} ms ({by:?}); {free_runs} free runs; charged answer runs a period {periods:?} (cap {})", START / 1000, min / 1000, charged / 1000, crate::duty::CAP);
    let control = std::thread::spawn(|| {
        crate::duty::NO_CAP.with(|f| f.set(true));
        rekey_with_a_page_open(START)
    })
    .join()
    .expect("the control");
    eprintln!("CONTROL (NO_CAP): charged answer runs a period {:?}", control.6);
    assert!(skipped.is_empty(), "wake-ups skipped: {skipped:?}");
    assert!(rekeyed.is_some_and(|w| w <= 5), "re-keyed by wake-up {rekeyed:?}: past 300 s");
    assert!(burned.is_some(), "its old pieces never burned");
    let within = |p: &[usize]| (0..p.len()).all(|i| p[..=i].iter().sum::<usize>() <= crate::duty::SAVED_MAX + i * crate::duty::CAP);
    assert!(within(&periods), "charged answer runs past what was saved ({}) and the cap a wake-up since ({}): {periods:?}", crate::duty::SAVED_MAX, crate::duty::CAP);
    // (CONTROL, the rule before: nothing saved — the re-key's operations held over later periods.)
    let unsaved = std::thread::spawn(|| {
        crate::duty::NO_SAVED.with(|f| f.set(true));
        rekey_with_a_page_open(START)
    })
    .join()
    .expect("the control");
    eprintln!("CONTROL (NO_SAVED): re-keyed by wake-up {:?}, charged answer runs a period {:?}", unsaved.2, unsaved.6);
    assert!(unsaved.6.iter().all(|n| *n <= crate::duty::CAP) && periods[0] > crate::duty::CAP, "the scenario takes what was saved: {periods:?}, control {:?}", unsaved.6);
}

thread_local! {
    /// How many files the test space holds (`world_of_shape`: the first of 300 KB, the others 60 KB).
    pub(crate) static FILES: std::cell::Cell<u32> = const { std::cell::Cell::new(1) };
    /// The space's WORK LIST as this node last read it, set before the run (`work::seen`): `rekey_pieces`.
    static LIST_SEEN: std::cell::RefCell<Option<crate::work::Seen>> = const { std::cell::RefCell::new(None) };
    /// The entries the run posted on the space's work list: `(kind, id)` — "item"/"done".
    static LIST_POSTS: std::cell::RefCell<Vec<(&'static str, [u8; 32])>> = const { std::cell::RefCell::new(Vec::new()) };
    /// How many wake-ups, a minute apart, `rekey_pieces` runs.
    static WAKES: std::cell::Cell<u64> = const { std::cell::Cell::new(10) };
}
/// What one member's node did in a removal's FILES RE-KEY of a space of `n` files of 60 KB, its list `others` besides this
/// member — the others' nodes ABSENT (nothing they do reaches the network): `(rows its share, rows re-keyed here before
/// the first takeover, the bucket's charge then (µs), the wake-up every row was re-keyed by)`.
fn shared_rekey(n: u32, others: &[String]) -> (usize, usize, i64, Option<u64>) {
    let (a, b, c, d, _) = rekey_pieces(n, others);
    (a, b, c, d)
}
/// `shared_rekey`, and each row's re-key as said — `(file, key…, root contract…)`, sorted.
fn rekey_pieces(n: u32, others: &[String]) -> (usize, usize, i64, Option<u64>, Vec<String>) {
    use craftworks_identity::Host;
    FILES.with(|f| f.set(n));
    FILE_SIZE.with(|s| s.set(60_000));
    let World { mut h, n: mut n2, .. } = world_of_shape(true, true, Shape::Removal);
    FILES.with(|f| f.set(1));
    FILE_SIZE.with(|s| s.set(300_000));
    let member = SigningKey::from_bytes(&SEED).verifying_key().to_bytes();
    let (did, _) = identity::upkeep_account(&h, &member).expect("the account");
    let me = craftworks_account::did(&did);
    let mut list = vec![me.clone()];
    list.extend(others.iter().cloned());
    h.set_secret(&upkeep::roster_key(&member, &SPACE), &serde_json::to_vec(&list).unwrap());
    let share = (1..=n).filter(|i| craftworks_rules::admission::turn(&format!("file{i}"), &list, &me) == 0).count();
    let mut b = Bucket { bal: 10_000_000, t_ms: 0, min: 10_000_000, skipped: Vec::new(), spent: 0 };
    let (mut before, mut spent_before, mut all) = (0usize, 0i64, None);
    let mut todo: Vec<Io> = Vec::new();
    if let Some(seen) = LIST_SEEN.with(|l| l.borrow().clone()) {
        crate::work::set_seen_for_tests(&mut h, &SPACE, &seen);
    }
    LIST_POSTS.with(|l| l.borrow_mut().clear());
    let list = crate::work::list_address(&SPACE);
    // (The space's list there — made by a page's first post, a joiner's admit: a delegate never makes a bag.)
    n2.net.0.insert(upkeep::id_of(&contract_keys::code_hash(BAG), &list), craftworks_bag_contract::encode(&list, &[]));
    let posts = |h: &crate::testhost::Map, out: &[Io]| {
        let epochs = identity::epochs_below(h, &member, SPACE, u64::MAX);
        for x in out {
            if let Io::Put { params, state, .. } = x {
                if params.as_slice() == list.as_slice() {
                    let l = crate::work::read(&list, state, &crate::work::Keys::Space(&SPACE, &epochs));
                    LIST_POSTS.with(|p| {
                        p.borrow_mut().extend(l.open.keys().map(|id| ("item", *id)));
                        p.borrow_mut().extend(l.done.keys().map(|id| ("done", *id)));
                    });
                }
            }
        }
    };
    for w in 0..WAKES.with(|x| x.get()) {
        identity::upkeep_set_clock(&mut h, 1_800_000_000 + 60 * w);
        let Some(mut t) = b.admits(60_000 * w) else {
            b.skipped.push(w);
            continue;
        };
        let (_, out) = crate::node::wakeup(&mut h);
        b.run("wake", &out);
        posts(&h, &out);
        todo.extend(out);
        while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
            t += 30;
            b.to(t);
            let (kind, out) = match n2.answer(&io) {
                upkeep::Reply::Got { id, state } => ("got", crate::node::got(&mut h, id, state).map(|x| x.2).unwrap_or_default()),
                upkeep::Reply::Put { id, ok } => ("put", crate::node::put(&mut h, id, ok).1),
                upkeep::Reply::Updated { id, ok } => ("updated", crate::node::updated(&mut h, id, ok).1),
            };
            b.run(kind, &out);
            posts(&h, &out);
            todo.extend(out);
            for id in crate::door::to_follow(&mut h) {
                let out = crate::node::subscribed(&mut h, id, true);
                b.run("followed", &out);
                todo.extend(out);
            }
        }
        let done = crate::testhost::said(&h).iter().filter(|l| l.starts_with("files-rekeyed")).count();
        // (Before the first takeover — `rekey_round::TAKEOVER_MS` after the rows were first seen due, at wake-up 0.)
        if 60_000 * (w + 1) <= crate::rekey_round::TAKEOVER_MS {
            before = done;
            spent_before = b.spent;
        }
        if all.is_none() && done >= n as usize {
            all = Some(w);
        }
    }
    let mut pieces: Vec<String> = crate::testhost::said(&h).iter().filter(|l| l.starts_with("files-rekeyed")).filter_map(|l| l.splitn(3, ": ").nth(2).map(String::from)).collect();
    pieces.sort();
    (share, before, spent_before, all, pieces)
}


/// EVERY MEMBER's NODE RE-KEYS EVERY DUE ROW AT ONCE, AND THE PIECES CONVERGE (owner 12-20): a space of 6 files and 3
/// members, this member's node one of them (the wake-up's cap apart, `duty::NO_CAP`). Every file is re-keyed in the
/// removal's first wake-up — no row waits on another member's rank — and the re-key is the same whoever makes it: run
/// as a member of another list (another rank for every row), every file gets the same key and root contract. CONTROL
/// (`SHARED`, the share's rule 12-10 to 12-20): only this node's share before the others' 60 s, the rest after.
#[test]
fn every_node_rekeys_every_due_row_at_once_and_the_pieces_converge() {
    let others = vec![craftworks_account::did(&[0x51; 32]), craftworks_account::did(&[0x52; 32])];
    let other_list = vec![craftworks_account::did(&[0x61; 32])];
    crate::duty::NO_CAP.with(|f| f.set(true));
    let (share, before, _, all, pieces) = rekey_pieces(6, &others);
    let (_, before_b, _, _, pieces_b) = rekey_pieces(6, &other_list);
    crate::rekey_round::SHARED.with(|f| f.set(true));
    let control = shared_rekey(6, &others);
    crate::rekey_round::SHARED.with(|f| f.set(false));
    crate::duty::NO_CAP.with(|f| f.set(false));
    eprintln!("EVERY ROW AT ONCE, 6 files, 3 members: re-keyed before 60 s {before} (as another list's member {before_b}), every file by wake-up {all:?}; pieces alike {}. CONTROL (share): its share {share}, re-keyed before 60 s {}, every file by {:?}", pieces == pieces_b, control.1, control.3);
    assert_eq!((before, before_b), (6, 6), "every due row at once");
    assert_eq!(all, Some(0), "every file in the removal's first wake-up");
    assert_eq!(pieces.len(), 6);
    assert_eq!(pieces, pieces_b, "whoever re-keys a row makes the same pieces");
    assert!(control.1 == share && share < 6, "control: the share's rule — {} re-keyed before 60 s, its share {share}", control.1);
}

/// RE-KEY ITEMS ON THE SPACE's WORK LIST (FOUNDATION §3 "Work lists"): a removal's due rows are posted as items (one
/// write) and each closed by a done once its row is written; a node that has read those dones re-keys none of them —
/// another member did, with the same pieces. NEGATIVE CONTROL (`rekey_round::NO_REKEY_ITEMS`): the dones read, every row
/// re-keyed here again.
#[test]
fn a_rekey_done_by_another_member_on_the_work_list_is_skipped() {
    let others = vec![craftworks_account::did(&[0x51; 32])];
    crate::duty::NO_CAP.with(|f| f.set(true));
    let (_, _, _, _, pieces) = rekey_pieces(4, &others);
    let posted = LIST_POSTS.with(|l| l.borrow().clone());
    let items: std::collections::BTreeSet<[u8; 32]> = posted.iter().filter(|x| x.0 == "item").map(|x| x.1).collect();
    let dones: std::collections::BTreeSet<[u8; 32]> = posted.iter().filter(|x| x.0 == "done").map(|x| x.1).collect();
    let item_writes = posted.iter().filter(|x| x.0 == "item").count();
    // ANOTHER NODE: the list's dones read before its round.
    LIST_SEEN.with(|l| *l.borrow_mut() = Some((items.clone(), dones.clone())));
    let (_, _, _, _, skipped) = rekey_pieces(4, &others);
    crate::rekey_round::NO_REKEY_ITEMS.with(|f| f.set(true));
    let (_, _, _, _, control) = rekey_pieces(4, &others);
    crate::rekey_round::NO_REKEY_ITEMS.with(|f| f.set(false));
    // A DONE UNDER ANOTHER SALT OF THE SAME NUMBER (a node that saw the removal its own way, before the trees merged)
    // closes nothing: every row re-keyed here under the merged salt. CONTROL (`SALT_BY_NUMBER`): every row skipped, left
    // under a salt that lost.
    let under_another = || {
        let ids: std::collections::BTreeSet<[u8; 32]> = (1..=4).map(|i| crate::rekey_round::item_id_for_tests(&format!("file{i}"), [0x99; 32], 1)).collect();
        LIST_SEEN.with(|l| *l.borrow_mut() = Some((ids.clone(), ids)));
        rekey_pieces(4, &others).4
    };
    let another = under_another();
    crate::rekey_round::SALT_BY_NUMBER.with(|f| f.set(true));
    let by_number = under_another();
    crate::rekey_round::SALT_BY_NUMBER.with(|f| f.set(false));
    LIST_SEEN.with(|l| *l.borrow_mut() = None);
    assert_eq!(another, pieces, "a done under a losing salt closes nothing");
    assert!(by_number.is_empty(), "control: by number alone, it closed every row");
    crate::duty::NO_CAP.with(|f| f.set(false));
    eprintln!("RE-KEY ITEMS, 4 files: posted {} item(s) ({item_writes} entries), {} done(s); re-keyed here {}; with the dones read {}; CONTROL (no list) {}", items.len(), dones.len(), pieces.len(), skipped.len(), control.len());
    assert_eq!((items.len(), item_writes, dones.len(), pieces.len()), (4, 4, 4, 4), "each due row an item, posted once, closed once");
    assert_eq!(items, dones, "each item closed by its own done");
    assert_eq!(skipped.len(), 0, "every row another member re-keyed: skipped");
    assert_eq!(control.len(), 4, "control: every row re-keyed again");
}

/// A DONE STANDS FOR A WHILE, THE ROW DECIDES: a row still due ten minutes after its done was first read here is re-keyed
/// here, with the same pieces; before that it is skipped.
#[test]
fn a_row_still_due_long_after_its_done_is_rekeyed_here() {
    let others = vec![craftworks_account::did(&[0x51; 32])];
    crate::duty::NO_CAP.with(|f| f.set(true));
    let pieces = rekey_pieces(4, &others).4;
    let dones: std::collections::BTreeSet<[u8; 32]> = LIST_POSTS.with(|l| l.borrow().iter().filter(|x| x.0 == "done").map(|x| x.1).collect());
    LIST_SEEN.with(|l| *l.borrow_mut() = Some((dones.clone(), dones)));
    let early = rekey_pieces(4, &others).4;
    WAKES.with(|x| x.set(crate::rekey_round::CLOSED_FOR_MS / 60_000 + 3));
    let late = rekey_pieces(4, &others).4;
    WAKES.with(|x| x.set(10));
    LIST_SEEN.with(|l| *l.borrow_mut() = None);
    crate::duty::NO_CAP.with(|f| f.set(false));
    assert!(early.is_empty(), "skipped while the row may be on its way: {early:?}");
    assert_eq!(late, pieces, "still due: re-keyed here, the same pieces");
}
