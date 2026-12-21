//! THE DUTY BUDGET, ACCOUNTED (FOUNDATION §3 R7, "A NODE's BACKGROUND WORK IS PACED"). freenet 0.2.146 keeps, per
//! delegate, a bucket of loop time (`contract/delegate_capabilities.rs:688-690`: refilled 10 ms a second, at most 10 s;
//! `:833-840`: a run that overspends leaves it in debt, floored at −5 s) and admits a WAKE-UP only while it is positive
//! (`:807-821`; `contract.rs:5046-5062`: refused, the fire is retried at 15 s three times and then SKIPPED). It charges
//! the WALL TIME of every unprompted run on its loop — a wake-up (`contract.rs:5107-5126`), a subscribed contract's
//! notification (`:4540-4585`, `:5953-5983`) and each resumed leg of one (`:5697-5823`) — from its first instance to
//! its last answer: every iteration of `handle_delegate_with_contract_requests` (`:1457`), i.e. the delegate's own
//! run on a fresh instance (`execute_delegate_request` → `runtime.rs` `prepare_delegate_call`) AND, between two of
//! them, the node's own work for what the run sent: a PUT's or an UPDATE's upsert inline (`:1769-1790`, the contract's
//! code and the state store), a local GET, a subscription's registration. A PAGE's request (`contract.rs:5357`,
//! `InterDelegateDispatch::Allowed`) and its resumed legs (`:5697`, `is_unprompted_run`) are never charged.
//!
//! MEASURED (12-10, fz, k90 ×5 back to back, the `spend` build timing each run from its first instruction and every gap
//! between two runs on the node's clock): the window of a files re-key with no page open charged ~4.2 s on a fresh
//! build (150 runs' own time 3.1 s, the node's inline work between them 1.1 s: a PUT's upsert ~15 ms — 20 pieces of
//! 16 KB in 446 ms — an instance ~2–3 ms), ~7.0 s by the 2nd re-key, as the node's accounts grew (a GET's answer
//! 41–51 ms, a PUT's 38–41, an UPDATE's 22–41, a subscription's 21–25, a notification's 12–14, a wake-up 43–120). The
//! 4th run's window — the 3rd re-key and the next run's joins, 01:50–01:58 — charged ≥ 9.1 s (225 runs) and fz skipped
//! three wake-ups (01:54:06, 01:55:57, 01:57:45, `parked=false`): no wake-up ran for 8.5 minutes. 683 page runs in that
//! window (21 s of the delegate's time) charged nothing.
//!
//! SO THE DELEGATE ACCOUNTS ITS OWN BUCKET (`LEDGER`): every UNPROMPTED run is charged at its end what freenet charges it
//! (`ran`) — its OWN WALL TIME on the node's clock (from its first instruction, `run_began`; with no clock — the tests'
//! scheduler — its kind's measured time, `RUN_US`), its commit (`FLUSH_US`), an instance (`INSTANCE_US`), and the node's
//! inline work for what it sends (`inline`: a PUT's or an UPDATE's upsert). A run that writes nothing and sends nothing
//! keeps its time in the instance (`CARRIED`) for the next run that writes — never a write of its own for it. What the
//! node spends unasked that no run of ours sees (a run not charged here, the node's own work around a leg) is kept out
//! of the refill the ledger counts on (`UNASKED_US_PER_S`). BACKGROUND work is ADMITTED only while the balance after it
//! — PREDICTED, `cost` — stays at `RESERVE_US`: a file's pieces a PART at a time — its reads, the pieces they become
//! and the runs their answers wake, priced together before its first read goes (`rekey_round::paced`, held in the round
//! and let out by a wake-up); a history ask asked again as it goes (`door::paced`; a step's versioned copy never — it goes with its step); what is
//! DEFERRABLE — the old pieces' burns — only above `HIGH_US`. Decision-critical work (an answer to an ask, a round's
//! reads and writes, a page's `Decide`) is never held. A run's work is already batched as freenet allows (every inline
//! answer of an iteration on one instance, `delegate/interface.rs:62`): an instance costs ~2–3 ms against a run's
//! 12–51, so fewer runs would buy little.

use crate::upkeep::{Code, Io};
use craftworks_identity::Host;
use serde::{Deserialize, Serialize};

/// freenet's bucket (`delegate_capabilities.rs:689-690`, `:838`): refill a second, its size, the debt floor (µs).
pub const REFILL_US_PER_S: i64 = 10_000;
pub const BURST_US: i64 = 10_000_000;
pub const FLOOR_US: i64 = -BURST_US / 2;
/// CALIBRATED 12-11 (spend build on 8d4486a, k90 ×5 back to back, fz = A and fx = C; each wake-up said the ledger's charge
/// of the minute before beside freenet's as measured — every charged run's whole on the node's clock + an instance + the
/// chain's inline gap before it — and a SHADOW of freenet's bucket kept by its own rule; `spend::calib`). Per run the
/// ledger charged 0.58–1.10 of the measured (A 19.3 s of 26.4 s, C 22.0 s of 25.5 s over the five): commits past
/// `FLUSH_US` (a got run's 118 writes 1.49 s) and runs it never sees. That RESIDUAL, (measured − ledger) a second per run
/// and node: A −0.9 / 2.6 / 3.0 / 1.8 / 2.3, C 0.6 / 0.9 / 0.7 / 1.2 / 1.4 ms/s — kept out of the refill at its highest
/// (it was 4 ms/s, a guess: the ledger then sat 0.6–2 s under the shadow at every hold). RE-CALIBRATED 12-21 with each
/// commit charged by its writes (`commit_charge`; the `spend` build's per-kind writes, live k90 ×2 on 7fd97fa, fz = A
/// and fx = C, every wake-up's measured beside the ledger's charge + 11 ms a write past the one it counted): the
/// residual fell from 3.48 to 1.20 ms/s (A) and 0.62 to −0.73 (C). Kept at 3 ms/s, the ledger stood ~1 s under freenet's
/// bucket after 15 minutes and both nodes held a part 480–660 s at 4.6–5.2 s (live k90 on the commit-charging build,
/// 12-20 23:41–23:56). MEASURED ON IT (`spend`, k90 ×3 back to back, 12-21 01:36–02:10, ~20 min a node): measured −
/// ledger −0.65 ms/s (A, fz), −0.18 (C, fx) — the ledger charges more than freenet; kept at 1.5 ms/s it ended 2.8 s (A)
/// and 3.6 s (C) under the shadow, and in the release chain on a63345e (12-21 05:18–05:24, k68-erase FAIL) fx and fy sat
/// at the floor for minutes holding 50–73 reads a wake-up while C's merge waited on versioned copies the network did not
/// have ("not there"). Nothing is kept out.
/// (The duty gates run the ledger as the node keeps it — each commit charged by its writes, `Committing` in
/// `table_tests` — and hold at 0: re-key then join lowest 4.85 s.)
pub const UNASKED_US_PER_S: i64 = 0;
/// THE RESERVE: background work stops where the balance would go under it — what the next JOIN and two wake-ups need,
/// MEASURED (12-11, the same series): the heaviest minute of each run on each node (its joins and the kick: A 3.6 / 2.6 /
/// 4.5 / 2.6 / 4.0 s, C 2.3 / 2.5 / 2.7 / 2.9 / 3.2 s — 4.52 s at most) + two idle wake-ups at their p95 (138 ms each).
/// A wake-up is refused only at ≤ 0; a re-key held past `rekey_round::HELD_MAX_MS` goes at `FLOOR_KEEP_US` instead.
pub const RESERVE_US: i64 = 4_800_000;
/// THE FLOOR a re-key part goes at once held `rekey_round::HELD_MAX_MS` (FOUNDATION §3 "A FILES RE-KEY FINISHES IN TIME"):
/// what freenet needs to START the next two wake-ups and run them (it starts one while the bucket is above 0) — two idle
/// wake-ups at their measured p95, 138 ms each — PLUS what this ledger is measured to MISS of a part, by freenet's own
/// word (12-11, live k90 r5 on this build's first cut, fz): a part let out at the floor then (0.3 s) at a ledger of
/// 6.08 s left the ledger at 2.77 s, and freenet refused this delegate's very next wake-up ~50 s later (its 15 s retries
/// from 02:23:53, "Skipping a wake-up" 02:24:38; 4 skipped in all, B and C placed late) — its bucket at or under 0 where
/// the ledger said ≥ 2.77 s: 2.8 s missed.
pub const FLOOR_KEEP_US: i64 = 3_100_000;
/// Deferrable work (a burn of old pieces) only while the balance stays above this.
pub const HIGH_US: i64 = 6_000_000;
/// The node's inline work for a PUT or an UPDATE a run sends (its upsert: ~15 ms, +0.5 ms a KB put — 20 pieces of 16 KB
/// in 446 ms), an instance, a run's commit's first write (its others: `commit_charge`).
pub const UPSERT_US: i64 = 15_000;
pub const PUT_US_PER_KB: i64 = 500;
pub const INSTANCE_US: i64 = 3_000;
pub const FLUSH_US: i64 = 10_000;
/// A run's own time by its kind, where no clock times it (the tests' scheduler): the highest measured 12-10 on fz.
pub fn run_us(kind: &str) -> i64 {
    match kind {
        "wake" => 120_000,
        "got" => 51_000,
        "put" | "updated" => 41_000,
        "subscribed" => 25_000,
        _ => 14_000,
    }
}
/// A RUN's COMMIT, PRICED BY ITS WRITES (12-21). freenet keeps each secret on its own (`secrets_store::store_secret`:
/// the value encrypted, the old ciphertext moved to its snapshot history, a tmp file synced and renamed), inside the run
/// it charges — and a run's commit (`commit::flush`, after `ran`) is its door copies (a piece read: 16 KB each), then a
/// segment or, a compaction due, the journal's base after up to `commit::OUT_A_RUN` of its oldest entries written out.
/// `ran` counted `FLUSH_US` — one write — for every commit. MEASURED (the `spend` build's per-write log, live k90 on
/// 7fd97fa, fz and fx, 12-21, 2453 writes): a write takes ~10.6 ms whatever its size (≤ 1 KB 9.7 ms mean, ≤ 4 KB 12.7,
/// ≤ 16 KB 11.4, ≤ 64 KB 9.0, ≤ 256 KB 6.0); and a re-key's runs make ~2–3.5 each (fz, A re-keying 21 pieces with no page
/// open, 12-20 21:20: its 22 got runs 76 writes 896 ms, its 51 put runs 115 writes 1290 ms) — the ledger charged 51 + 22
/// flushes, 0.73 s, of 2.19 s: its whole calib under freenet's by 1.32 s in that one minute (model 2462 ms, measured
/// 3780). The burst the ledger then let in at the floor is what freenet refused 4 wake-ups for (aa96, fz w72: 23 pieces
/// at a ledger of 5.34 s). `WRITE_US`: the measured mean, rounded up.
pub const WRITE_US: i64 = 11_000;
/// What a commit of these writes (their sizes, bytes — the price does not depend on them, measured) costs the node.
pub fn commit_price(sizes: &[usize]) -> i64 {
    sizes.len() as i64 * WRITE_US
}
thread_local! {
    /// Whether this run was charged (`ran`): its commit is too.
    static CHARGED: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (7fd97fa's ledger and commit): every commit counted at `FLUSH_US`, whatever it writes; no
    /// compaction foreseen; the journal written out past `commit::JOURNAL_MAX` by every run.
    pub(crate) static COMMIT_FLAT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// Whether this run was charged and its commit is not yet (`commit_charge` takes it).
pub fn run_charged() -> bool {
    CHARGED.with(|c| c.get())
}
/// A CHARGED RUN COMMITS (`commit::plan`'s write sizes, before the commit is made): what its writes cost past the
/// `FLUSH_US` `ran` counted is charged now — in the same commit (the ledger is a journal entry: its value changes, not its
/// size, so the plan priced is the commit made). What was charged.
pub fn commit_charge<H: Host>(h: &mut H, sizes: &[usize]) -> i64 {
    if !CHARGED.with(|c| c.replace(false)) {
        return 0;
    }
    #[cfg(test)]
    if COMMIT_FLAT.with(|f| f.get()) {
        return 0;
    }
    let extra = (commit_price(sizes) - FLUSH_US).max(0);
    charge(h, extra);
    #[cfg(feature = "spend")]
    if extra > 0 {
        crate::spend::model_commit(h, extra);
    }
    extra
}
thread_local! {
    /// THE JOURNAL as this run read it (`set_journal`): its bytes, and its entries' bytes oldest first.
    static JOURNAL: std::cell::RefCell<(usize, Vec<usize>)> = const { std::cell::RefCell::new((0, Vec::new())) };
}
/// The journal this run read (`commit::load`, at the run's start).
pub fn set_journal(j: &crate::commit::Journal) {
    JOURNAL.with(|x| *x.borrow_mut() = (j.bytes(), j.sizes_oldest_first()));
}
/// PREDICTED, what the COMMITS of the next `runs` runs will write past the one write a run's price counts (`h`: the
/// balance now): a journal past its bound makes a run's commit a compaction that first writes out up to
/// `commit::OUT_A_RUN` of its oldest entries, until it holds `commit::JOURNAL_KEEP` — each its own write, `WRITE_US`;
/// small entries take that many runs (128 KB of 200 B entries: 20 runs of 32 writes). Past `commit::JOURNAL_MAX` only a
/// run with room for it does it (`may_write_out`), so at most what is above `WRITE_OUT_US` and one run's more; past
/// `commit::JOURNAL_HARD`, every run. Measured (aa96, fz 12-20 19:10:57–19:11:09): the 21 runs answering a re-key's 21
/// piece PUTs held freenet's loop 11.6 s, ~550 ms each, where a put run is priced 41 ms. A part's price
/// (`rekey_round::part_cost`) and a held background write's (`door::paced`) carry it.
pub fn commit_outlook<H: Host>(h: &H, runs: usize) -> i64 {
    #[cfg(test)]
    if COMMIT_FLAT.with(|f| f.get()) {
        return 0;
    }
    let writes = |bound: usize| {
        JOURNAL.with(|x| {
            let (bytes, sizes) = &*x.borrow();
            let (mut size, mut i, mut writes) = (*bytes, 0usize, 0i64);
            for _ in 0..runs {
                if size <= bound {
                    break;
                }
                let mut outs = 0;
                while outs < crate::commit::OUT_A_RUN && size > crate::commit::JOURNAL_KEEP && i < sizes.len() {
                    size -= sizes[i];
                    i += 1;
                    outs += 1;
                }
                if outs == 0 {
                    break;
                }
                writes += outs as i64;
            }
            writes * WRITE_US
        })
    };
    let forced = writes(crate::commit::JOURNAL_HARD);
    let all = writes(crate::commit::JOURNAL_MAX);
    // (Past `JOURNAL_MAX` alone, written out only while the balance is at `WRITE_OUT_US`: what is above it, one run's more.)
    let room = balance(h) - WRITE_OUT_US;
    let roomy = if room >= 0 { room + crate::commit::OUT_A_RUN as i64 * WRITE_US } else { 0 };
    forced + (all - forced).min(roomy)
}
/// THE JOURNAL's WRITING OUT IS HOUSEKEEPING (`commit::JOURNAL_MAX`..`JOURNAL_HARD`): done by a run with room for it —
/// free (a page's request or its leg: never charged), or the balance at this, near full: above what a re-key part held
/// at the floor needs (`FLOOR_KEEP_US` + a part, ≤ 3.6 s: 6.7 s) and the burns' `HIGH_US` — so it never takes the
/// budget they wait for. (At `HIGH_US` — measured with the aa96 gate, `table_tests` — every minute's ~400 ms of it kept
/// the balance at 5.7–6.0 s and a held part never went.)
pub const WRITE_OUT_US: i64 = 9_000_000;
/// Whether this run's commit may write the journal out past `commit::JOURNAL_MAX` (`WRITE_OUT_US`).
pub fn may_write_out<H: Host>(h: &H) -> bool {
    #[cfg(test)]
    if COMMIT_FLAT.with(|f| f.get()) {
        return true;
    }
    free() || balance(h) >= WRITE_OUT_US
}
/// PREDICTED, what sending `x` will cost (pacing's price): the node's inline work for it and the run its answer wakes.
/// CALIBRATED 12-11 (the series above): each answer run measured whole + an instance + its chain's gap (the upserts of
/// what the run before it sent) — got mean 50 ms (p50 35, p95 125, n 130), put 38 (26 / 98, n 128), updated 30 (24 / 65),
/// subscribed 23 (21 / 33) — priced at its MEAN × 1.44, the p95/mean of a part's charge (21 reads + 21 pieces of 16 KB
/// drawn from those runs 20000 times: mean 1848 ms, p95 2662): a part 21 × (72 + 54) = 2.65 s, its measured p95. (Before:
/// 55 + 73 a read and its piece — the same sum, split the other way.)
pub const GET_US: i64 = 72_000;
pub const SUBSCRIBE_US: i64 = 33_000;
pub const PUT_US: i64 = 41_000;
pub const UPDATE_US: i64 = 43_000;
pub fn cost(x: &Io) -> i64 {
    match x {
        Io::Get { subscribe, .. } => GET_US + if *subscribe { SUBSCRIBE_US } else { 0 },
        Io::Put { state, code, .. } => PUT_US + PUT_US_PER_KB * (state.len() as i64 / 1024) + if *code == Code::Piece { 5_000 } else { 0 },
        Io::Update { .. } => UPDATE_US,
    }
}
/// The node's inline work for what a run sends (charged to that run's leg).
pub(crate) fn inline(out: &[Io]) -> i64 {
    out.iter()
        .map(|x| match x {
            Io::Put { state, .. } => UPSERT_US + PUT_US_PER_KB * (state.len() as i64 / 1024),
            Io::Update { .. } => UPSERT_US,
            Io::Get { .. } => 0,
        })
        .sum()
}

const LEDGER: &[u8] = b"identity_upkeep/duty";
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
struct Ledger {
    /// The balance (µs) as of `at_ms`.
    bal: i64,
    at_ms: u64,
}

/// THE RUN's CLOCK (µs; set by the delegate's entry, `lib.rs`: freenet's time): when this run began, and the clock.
static RUN_BEGAN_US: std::sync::atomic::AtomicI64 = std::sync::atomic::AtomicI64::new(0);
static CLOCK: std::sync::OnceLock<fn() -> i64> = std::sync::OnceLock::new();
pub fn set_clock(f: fn() -> i64) {
    let _ = CLOCK.set(f);
}
pub fn run_began(us: i64) {
    RUN_BEGAN_US.store(us, std::sync::atomic::Ordering::Relaxed);
    CHARGED.with(|c| c.set(false));
}
thread_local! {
    /// Time of this instance's runs that wrote nothing, not charged yet (µs).
    static CARRIED: std::cell::Cell<i64> = const { std::cell::Cell::new(0) };
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (fc59ff0's ledger): a notification is carried whatever it writes — never charged on a fresh
    /// instance.
    pub(crate) static NOTIFIED_CARRIED: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// (Tests: this instance's carried time, not charged yet — it goes with the next run that writes.)
#[cfg(test)]
pub(crate) fn carried_for_tests() -> i64 {
    CARRIED.with(|c| c.get())
}
/// (Tests: this instance's carried time let go — a fresh instance, as freenet's next run is.)
#[cfg(test)]
pub(crate) fn fresh_instance_for_tests() {
    CARRIED.with(|c| c.set(0));
}

/// The clock the ledger refills by (ms): the run's own (freenet's, `door::now_ms`) or, with none (the tests' scheduler),
/// the node's upkeep clock.
pub(crate) fn now_ms<H: Host>(h: &H) -> u64 {
    match crate::door::now_ms() {
        0 => crate::node::clock_now(h),
        t => t,
    }
}
fn read<H: Host>(h: &H) -> Ledger {
    h.get_secret(LEDGER).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or(Ledger { bal: BURST_US, at_ms: now_ms(h) })
}
/// The ledger brought to now: refilled, less what the node spends unasked.
fn current<H: Host>(h: &H) -> Ledger {
    let mut l = read(h);
    let now = now_ms(h);
    let secs = now.saturating_sub(l.at_ms) as i64;
    l.bal = (l.bal + secs * (REFILL_US_PER_S - UNASKED_US_PER_S) / 1000).min(BURST_US).max(FLOOR_US);
    l.at_ms = now.max(l.at_ms);
    l
}
/// The balance now, as this node accounts it (µs).
pub fn balance<H: Host>(h: &H) -> i64 {
    current(h).bal
}
/// (Tests: the ledger set to `bal` µs now.)
#[cfg(test)]
pub fn set_balance_for_tests<H: Host>(h: &mut H, bal: i64) {
    let mut l = current(h);
    l.bal = bal;
    h.set_secret(LEDGER, &bincode::serialize(&l).expect("a ledger encodes"));
}
/// `us` charged now.
pub fn charge<H: Host>(h: &mut H, us: i64) {
    if us <= 0 {
        return;
    }
    let mut l = current(h);
    l.bal = (l.bal - us).max(FLOOR_US);
    h.set_secret(LEDGER, &bincode::serialize(&l).expect("a ledger encodes"));
}
/// AN UNPROMPTED RUN of `kind` ENDS, sending `out`: charged what freenet charges it (a page's run never is:
/// `contract.rs:5357`). What goes out.
pub fn ran<H: Host>(h: &mut H, kind: &str, out: Vec<Io>) -> Vec<Io> {
    // (A free run — a page's request or a leg of one — is never charged.)
    if free() {
        return out;
    }
    let began = RUN_BEGAN_US.load(std::sync::atomic::Ordering::Relaxed);
    let own = match CLOCK.get() {
        Some(now) if began > 0 => (now() - began).max(0),
        _ => run_us(kind),
    };
    let us = own + INSTANCE_US + inline(&out);
    // (A run that changed nothing of its own and sends nothing — an idle wake-up writes only its count — is carried, no
    // write for it (R7: idle writes nothing); a fresh instance's carry is lost: an idle wake-up's ~45 ms is in what is
    // kept out of the refill, `UNASKED_US_PER_S`.)
    // A NOTIFICATION IS CHARGED whenever it writes (its door copy: the ledger's key joins that one commit, no write of its
    // own). Before, every notification was carried — and carried away with its instance, never charged — on the
    // reckoning that one now and then is the ~12 ms `UNASKED_US_PER_S` keeps out of the refill. A PAGE's BURST breaks
    // that reckoning: its requests are free, but each write it makes to a feed this node follows comes back as a
    // NOTIFICATION, which freenet charges in full (`contract.rs:4540-4585`) — 35 at once (live l5, fx 12-20 01:39:58,
    // k90's page) ~1 s the ledger never saw, so the background it admitted at the reserve left freenet's bucket under
    // what the next wake-up needed (skipped 01:40:20). Test
    // `a_page_bursts_notifications_are_charged_and_the_wake_ups_reserve_kept`; control `NOTIFIED_CARRIED`.
    #[cfg(test)]
    let carried_notified = NOTIFIED_CARRIED.with(|f| f.get());
    #[cfg(not(test))]
    let carried_notified = false;
    let idle = match kind {
        "notified" if carried_notified => usize::MAX,
        "wake" => 1,
        _ => 0,
    };
    if h.run_writes() <= idle && out.is_empty() {
        CARRIED.with(|c| c.set(c.get() + us));
        #[cfg(feature = "spend")]
        crate::spend::model(h, us, true);
        return out;
    }
    let carried = CARRIED.with(|c| c.replace(0));
    charge(h, us + carried + FLUSH_US);
    // (Its commit's writes past `FLUSH_US` charged as the run commits — `commit_charge`.)
    CHARGED.with(|c| c.set(true));
    #[cfg(feature = "spend")]
    crate::spend::model(h, us + carried + FLUSH_US, false);
    out
}
/// Whether a re-key part held past its bound (`rekey_round::at_floor`) goes now at the FLOOR: the balance after it at
/// `FLOOR_KEEP_US` — and the reserve would NOT take it by the next wake-up (a minute's refill as the ledger counts it):
/// a part the reserve takes a minute later waits that minute, the reserve kept.
pub fn admits_floor(bal: i64, us: i64) -> bool {
    bal - us >= FLOOR_KEEP_US && bal + 60 * (REFILL_US_PER_S - UNASKED_US_PER_S) - us < RESERVE_US
}
/// Whether work of `us` is admitted now: the balance after it at `RESERVE_US` (`deferrable`: above `HIGH_US`).
pub fn admits(bal: i64, us: i64, deferrable: bool) -> bool {
    bal - us >= if deferrable { HIGH_US } else { RESERVE_US }
}

// ---- FREE WORK: A PAGE's REQUEST AND EVERY LEG OF IT ----
//
// freenet 0.2.146 charges ONLY unprompted runs (`contract.rs:4680` `is_unprompted_run`: a wake-up, a notification and
// the legs they resume); a page's request runs `InterDelegateDispatch::Allowed` (`:5357`) and so does EVERY LEG OF IT —
// each answer to what it sent, inline or resumed after a park (`:5697`: "a resumed run is classified like the run it
// continues"). So the work a page's request sends, and the work its answers send in turn, is FREE: never charged here,
// never held for the budget. The delegate cannot tell a leg by its origin (an unprompted run is handed the web app's
// inherited origin too, `runtime/delegates.rs:461-469`): it keeps the contracts a FREE run sent (`LEGS`, with the answers
// each still owes), and a run answering one of them is free in turn. FREE WORK IS BOUNDED BY ITS CHAIN, NOT THE BUDGET:
// the page waits for its request's ONE answer until the whole chain ends (`:5380`), and freenet cuts a chain past 100
// legs — a chain takes at most `CHAIN_OPS` background operations; the rest held for the next page request.

thread_local! {
    /// Whether this run is free (a page's request, or an answer to what a free run sent).
    static FREE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// This run is a page's request (`true`) or unprompted (`false`).
pub fn set_free(free: bool) {
    FREE.with(|f| f.set(free));
}
/// Whether this run is free.
pub fn free() -> bool {
    FREE.with(|f| f.get())
}
const LEGS: &[u8] = b"identity_upkeep/duty/legs";
/// The contracts a free run sent, kept at most (oldest let go: its answer, if it comes, is charged — never the reverse).
const LEGS_MAX: usize = 256;
type Legs = Vec<([u8; 32], u8)>;
fn legs<H: Host>(h: &H) -> Legs {
    h.get_secret(LEGS).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
/// AN ANSWER for contract `id` begins this run (a GET's, a PUT's, an UPDATE's, a subscription's): free when a free run
/// sent it — the answer it owed taken.
pub fn answer_for<H: Host>(h: &mut H, id: &[u8; 32]) -> bool {
    let mut l = legs(h);
    let free = match l.iter().position(|(x, _)| x == id) {
        Some(i) => {
            l[i].1 = l[i].1.saturating_sub(1);
            if l[i].1 == 0 {
                l.remove(i);
            }
            h.set_secret(LEGS, &bincode::serialize(&l).expect("ids encode"));
            true
        }
        None => false,
    };
    set_free(free);
    self::free()
}
/// What a FREE run sends: each operation's contract kept with the answers it owes (a GET that subscribes: two).
pub fn sent<H: Host>(h: &mut H, out: &[Io]) {
    if !free() || out.is_empty() {
        return;
    }
    let Some(c) = crate::rekey_round::Held::of(h) else { return };
    let mut l = legs(h);
    for x in out {
        let id = crate::rekey_round::id_of_io(&c, x);
        let n = match x {
            Io::Get { subscribe: true, .. } => 2,
            _ => 1,
        };
        match l.iter_mut().find(|(y, _)| *y == id) {
            Some(e) => e.1 = e.1.saturating_add(n),
            None => l.push((id, n)),
        }
    }
    let over = l.len().saturating_sub(LEGS_MAX);
    l.drain(..over);
    h.set_secret(LEGS, &bincode::serialize(&l).expect("ids encode"));
}
/// The background operations a page request's chain takes at most (a file's part — 4 reads, their pieces, its end —
/// is ~12; the chain's legs stay far under freenet's 100).
pub const CHAIN_OPS: u32 = 48;
const CHAIN: &[u8] = b"identity_upkeep/duty/chain";
/// A PAGE's REQUEST begins a chain.
pub fn chain_begin<H: Host>(h: &mut H) {
    if h.get_secret(CHAIN).is_some_and(|b| b != 0u32.to_le_bytes()) {
        h.set_secret(CHAIN, &0u32.to_le_bytes());
    }
}
/// Whether this free run's chain takes `n` background operations more (taken if so).
pub fn chain_takes<H: Host>(h: &mut H, n: u32) -> bool {
    let used = h.get_secret(CHAIN).and_then(|b| b.try_into().ok()).map(u32::from_le_bytes).unwrap_or(0);
    if used + n > CHAIN_OPS {
        return false;
    }
    h.set_secret(CHAIN, &(used + n).to_le_bytes());
    true
}
