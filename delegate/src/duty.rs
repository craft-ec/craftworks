//! A WAKE-UP's WORK IS CAPPED (FOUNDATION §3 R7; G2c collapse P5b — owner: NO BUDGET MODEL). freenet 0.2.146 charges a
//! delegate the WALL TIME of its unprompted runs — a wake-up (`contract.rs:5107-5126`), a subscribed contract's
//! notification (`:4540-4585`) and every answer to what one sent (`:5697-5823`) — against a bucket refilled 10 ms a
//! second, at most 10 s (`contract/delegate_capabilities.rs:688-690`), and SKIPS a wake-up while it is spent
//! (`:807-821`, `contract.rs:5046-5062`). A page's request and every leg of it are never charged (`:5357`).
//!
//! THE DELEGATE KEEPS NO MODEL OF THAT BUCKET (no balance, no reserve, no price of a run): an UNPROMPTED run's network
//! operations are CAPPED at `CAP` a wake-up's period (by the clock, `LEFT`), what a quiet one left unused SAVED for a busy one (`SAVED_MAX`) — a GET, its SUBSCRIBE, a PUT, an UPDATE each one, each an answer's run
//! freenet charges — and what is past it waits: a read WANTED, asked by a later wake-up (`door::issue`), an UPDATE in
//! the door's queue (`door::metered`), or taken by a page's request (free). A PUT is never held: its producer makes only what the cap leaves it and builds
//! the rest again from its inputs at a later wake-up. Nothing is dropped; nothing is priced.
//!
//! SIZED FROM THE MEASURED COSTS: `CAP` under the REFILL, what is saved under a third of the burst (`SAVED_MAX`).

use crate::upkeep::Io;
use craftworks_identity::{self as identity, Host};

/// freenet's refill over one wake-up (10 ms a second, a wake-up a minute: `contract/delegate_capabilities.rs:688-690`).
pub const REFILL_A_WAKEUP_US: u64 = 600_000;
/// A wake-up's own run, measured (the `spend` build, fx in k68 12-23, after the code hashes were carried: 20–49 ms with
/// its commit, mean 32) — its most.
pub const WAKE_US: u64 = 50_000;
/// One network operation's answer run, measured the same: a GET's 40 ms mean (21–81, 44 runs; two writes — its door
/// copy and its commit — about 5 ms each and the most of it), a PUT's 13, an UPDATE's 17, a subscription's 12 — the
/// heaviest kind's mean. (12-22, before: a GET's 55, every answer run's 43 — `Held::of` and each table's `Open` hashed
/// the contracts' code again, ~329 KB of blake3 a call.)
pub const OP_US: u64 = 40_000;
/// The network operations sent at most in a WAKE-UP PERIOD — every charged run from one wake-up to the next together:
/// the wake-up's own and every UNPROMPTED run after it (an answer that came back charged) — what the refill leaves
/// after the wake-up's own run, at the measured cost of one: the SUSTAINABLE rate (10). One cap for all of them, no
/// kind of run outside it.
pub const CAP: usize = ((REFILL_A_WAKEUP_US - WAKE_US) / OP_US) as usize;
/// WHAT QUIET WAKE-UPS LEAVE UNUSED IS KEPT, this much in all (12-23) — freenet keeps it too: its bucket holds 10 s, and
/// 78 operations at `OP_US` are 3.1 s of it; the rest is for what no cap holds, a burst of notifications. Before, a
/// period's unused operations were lost and work with every page closed crawled on an idle node: live k90,
/// 12-23, a kick's file re-key ready at wake-up 3 and done at 8 — 291 s, 13 operations a minute, the bucket near
/// full. (Under freenet's 100 legs a chain too.)
pub const SAVED_MAX: usize = 6 * CAP;
/// The operations left: `(wake-up count, left, the run's clock)` as of that run — since then `CAP` a minute BY THE CLOCK,
/// up to `SAVED_MAX`; with no clock (`door::now_ms` 0), or one gone back, `CAP` a wake-up. None kept yet: all of it, as
/// freenet's bucket for a delegate it has not run starts full.
///
/// BY THE CLOCK, NEVER BY THE WAKE-UPS THAT RAN (12-23): freenet refills by the clock and SKIPS wake-ups while a delegate
/// is in debt — and notifications, charged and never refused, keep it there on a busy node. Counted by wake-ups, a
/// skipped one was a minute's operations lost: live k68 after eight probes, fx — no wake-up for 10 minutes, a newcomer's
/// asks read in five notification runs, and not one of the reads that let it in sent.
const LEFT: &[u8] = b"identity_upkeep/cap-left";
/// What a network operation counts against the cap: each answer freenet charges (a GET that subscribes: two).
pub fn cap_of(x: &Io) -> usize {
    match x {
        Io::Get { subscribe, .. } => 1 + usize::from(*subscribe),
        Io::Put { .. } | Io::Update { .. } => 1,
    }
}
/// A wake-up's period, as freenet runs them.
const PERIOD_MS: u64 = 60_000;
/// The run's clock (ms; 0: none known).
fn clock_ms() -> u64 {
    #[cfg(test)]
    return CLOCK_MS.with(|c| c.get());
    #[cfg(not(test))]
    crate::door::now_ms()
}
fn left<H: Host>(h: &H) -> usize {
    left_at(h).0
}
/// `left`, and the clock it is counted to: a part of an operation's time not yet one is kept for the next run.
fn left_at<H: Host>(h: &H) -> (usize, u64) {
    let now = clock_ms();
    #[cfg(test)]
    let lost = NO_SAVED.with(|f| f.get());
    #[cfg(not(test))]
    let lost = false;
    let most = if lost { CAP } else { SAVED_MAX };
    let Some(b) = h.get_secret(LEFT).filter(|b| b.len() == 24) else { return (most, now) };
    let n = |r: std::ops::Range<usize>| u64::from_le_bytes(b[r].try_into().expect("8"));
    let (kept, at) = (n(8..16) as usize, n(16..24));
    if at == 0 || now < at {
        let wakes = identity::upkeep_wakeups(h).saturating_sub(n(0..8)) as usize;
        return (kept.saturating_add(wakes.saturating_mul(CAP)).min(most), now);
    }
    let since = (now - at).saturating_mul(CAP as u64) / PERIOD_MS;
    let all = kept.saturating_add(since as usize);
    (all.min(most), if all >= most { now } else { at + since * PERIOD_MS / CAP as u64 })
}
fn keep_left<H: Host>(h: &mut H, left: usize, at: u64) {
    let w = identity::upkeep_wakeups(h);
    h.set_secret(LEFT, &[w.to_le_bytes(), (left as u64).to_le_bytes(), at.to_le_bytes()].concat());
}
/// What this run may still send under the cap: unbounded in a free run (a page's request or a leg of it).
pub fn room<H: Host>(h: &H) -> usize {
    #[cfg(test)]
    if NO_CAP.with(|f| f.get()) {
        return usize::MAX;
    }
    if free() {
        return usize::MAX;
    }
    left(h)
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL: no cap — an unprompted run sends all it may (freenet's 4 a run only).
    pub(crate) static NO_CAP: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL: a notification's run takes nothing from what is saved.
    pub(crate) static NO_NOTIFIED: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (5362ba82's rule): a period's unused operations are lost, each wake-up has `CAP`.
    pub(crate) static NO_SAVED: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// A test's clock (ms; 0: none — operations counted by wake-ups; also THE NEGATIVE CONTROL of counting by the clock).
    pub(crate) static CLOCK_MS: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };
}
/// `n` operations sent by an unprompted run, taken from what is left.
pub fn took<H: Host>(h: &mut H, n: usize) {
    if free() || n == 0 {
        return;
    }
    let (l, at) = left_at(h);
    keep_left(h, l.saturating_sub(n), at);
}
/// A NOTIFICATION's RUN: `NOTIFIED_OPS` taken from what is SAVED, never from this wake-up's own `CAP` — freenet charges it
/// too, and no cap holds it: it comes when another node writes. Without it the saved operations went out on top of a burst
/// of them: k90, 12-23 (spend build), joins and a kick in one period, 41 notifications and the 78 — 11.7 s charged, the
/// bucket 2.6 s in debt, the next wake-ups skipped and the re-key not taken up for minutes. Only `CAP` is promised, so a
/// busy space's notifications never starve the node's own work. (`asked`: what its rounds asked. One no round here reads
/// asks nothing, ends at once and writes nothing for this.)
pub fn notified<H: Host>(h: &mut H, asked: &[Io]) {
    if asked.is_empty() {
        return;
    }
    #[cfg(test)]
    if NO_NOTIFIED.with(|f| f.get()) {
        return;
    }
    let (l, at) = left_at(h);
    let to = l.saturating_sub(NOTIFIED_OPS).max(l.min(CAP));
    if to < l {
        keep_left(h, to, at);
    }
}
/// A notification's run against an operation's answer, measured (k90, 12-23): 111 ms against 26–83.
const NOTIFIED_OPS: usize = 2;
// ---- FREE WORK: A PAGE's REQUEST AND EVERY LEG OF IT ----
//
// freenet 0.2.146 charges ONLY unprompted runs (`contract.rs:4680` `is_unprompted_run`: a wake-up, a notification and
// the legs they resume); a page's request runs `InterDelegateDispatch::Allowed` (`:5357`) and so does EVERY LEG OF IT —
// each answer to what it sent, inline or resumed after a park (`:5697`: "a resumed run is classified like the run it
// continues"). So the work a page's request sends, and the work its answers send in turn, is FREE: never counted against
// the cap. The delegate cannot tell a leg by its origin (an unprompted run is handed the web app's
// inherited origin too, `runtime/delegates.rs:461-469`): it keeps the contracts a FREE run sent (`LEGS`, with the answers
// each still owes), and a run answering one of them is free in turn. FREE WORK IS BOUNDED BY ITS CHAIN, NOT THE CAP:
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
    let owed: Vec<([u8; 32], _)> = out.iter().map(|x| (crate::rekey_round::id_of_io(&c, x), if matches!(x, Io::Get { subscribe: true, .. }) { 2 } else { 1 })).collect();
    owes(h, owed);
}
/// A free run's operations, each `(contract, the answers it owes)`: their answers its legs, free.
pub fn owes<H: Host>(h: &mut H, owed: impl IntoIterator<Item = ([u8; 32], u8)>) {
    if !free() {
        return;
    }
    let mut l = legs(h);
    for (id, n) in owed {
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testhost::Map;

    /// WAKE-UPS SKIPPED, THE CLOCK GOES ON: `CAP` a minute whether or not one ran, small takings losing no part of it, and
    /// a wake-up adding nothing of its own; a clock gone back counts by wake-ups. NEGATIVE CONTROL (no clock): nothing.
    #[test]
    fn a_skipped_wake_up_loses_no_operations() {
        set_free(false);
        let sent = |clock: bool| {
            let mut h = Map::default();
            let at = |s: u64| CLOCK_MS.with(|c| c.set(if clock { 1_000_000 + s * 1000 } else { 0 }));
            at(0);
            took(&mut h, SAVED_MAX);
            let mut sent = 0;
            // (Ten minutes of notifications, one every 3 s: no wake-up.)
            for s in (3..=600).step_by(3) {
                at(s);
                let n = room(&h);
                sent += n;
                took(&mut h, n);
            }
            h.set_secret(identity::UPKEEP_WAKEUPS, &1u64.to_le_bytes());
            let woke = room(&h);
            (sent, woke, h)
        };
        let (n, woke, h) = sent(true);
        assert!(n == 10 * CAP || n + 1 == 10 * CAP, "{n} of {}", 10 * CAP);
        assert!(woke <= 1, "the wake-up adds nothing of its own: {woke}");
        CLOCK_MS.with(|c| c.set(500_000));
        assert_eq!(room(&h), CAP, "a clock gone back: by wake-ups");
        CLOCK_MS.with(|c| c.set(1_000_000_000));
        assert_eq!(room(&h), SAVED_MAX, "never past what is saved");
        let (n, woke, _) = sent(false);
        CLOCK_MS.with(|c| c.set(0));
        assert_eq!((n, woke), (0, CAP), "control: nothing until a wake-up runs");
    }

    /// WHAT QUIET WAKE-UPS LEAVE UNUSED IS THERE FOR A BUSY ONE, up to `SAVED_MAX`, and never sent twice: work all day
    /// goes at `CAP` a wake-up. NEGATIVE CONTROL (`NO_SAVED`): `CAP`, however long the node was idle.
    #[test]
    fn quiet_wake_ups_unused_operations_are_saved_for_a_busy_one() {
        fn run(control: bool) -> Vec<usize> {
            NO_SAVED.with(|f| f.set(control));
            set_free(false);
            let mut h = Map::default();
            let mut w = 0u64;
            let mut wake = |h: &mut Map, n: u64| {
                w += n;
                h.set_secret(identity::UPKEEP_WAKEUPS, &w.to_le_bytes());
            };
            wake(&mut h, 1);
            took(&mut h, SAVED_MAX);
            let mut rooms = vec![room(&h)];
            for quiet in [1, 1, 2, 60] {
                wake(&mut h, quiet);
                rooms.push(room(&h));
                let all = room(&h);
                took(&mut h, all);
                assert_eq!(room(&h), 0, "taken once");
            }
            NO_SAVED.with(|f| f.set(false));
            rooms
        }
        assert_eq!(run(false), vec![0, CAP, CAP, 2 * CAP, SAVED_MAX]);
        assert_eq!(run(true), vec![0, CAP, CAP, CAP, CAP], "control: the unused lost");
        // (Notifications take from what is saved, down to a wake-up's own — which they never touch.)
        let asked = [Io::Get { id: [1; 32], subscribe: false }];
        let saved = |control: bool| {
            NO_NOTIFIED.with(|f| f.set(control));
            let mut h = Map::default();
            let mut seen = vec![room(&h)];
            for n in [1, 9, 200] {
                (0..n).for_each(|_| notified(&mut h, &asked));
                notified(&mut h, &[]);
                seen.push(room(&h));
            }
            took(&mut h, 3);
            notified(&mut h, &asked);
            seen.push(room(&h));
            NO_NOTIFIED.with(|f| f.set(false));
            seen
        };
        assert_eq!(saved(false), vec![SAVED_MAX, SAVED_MAX - 2, SAVED_MAX - 20, CAP, CAP - 3]);
        assert_eq!(saved(true), vec![SAVED_MAX, SAVED_MAX, SAVED_MAX, SAVED_MAX, SAVED_MAX - 3], "control: they take nothing");
        assert!(SAVED_MAX as u64 * OP_US * 3 < 10_000_000, "under a third of freenet's burst");
        assert!(SAVED_MAX < 100, "under the legs freenet lets a chain take");
    }
}
