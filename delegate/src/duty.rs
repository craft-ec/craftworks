//! A WAKE-UP's WORK IS CAPPED (FOUNDATION §3 R7; G2c collapse P5b — owner: NO BUDGET MODEL). freenet 0.2.146 charges a
//! delegate the WALL TIME of its unprompted runs — a wake-up (`contract.rs:5107-5126`), a subscribed contract's
//! notification (`:4540-4585`) and every answer to what one sent (`:5697-5823`) — against a bucket refilled 10 ms a
//! second, at most 10 s (`contract/delegate_capabilities.rs:688-690`), and SKIPS a wake-up while it is spent
//! (`:807-821`, `contract.rs:5046-5062`). A page's request and every leg of it are never charged (`:5357`).
//!
//! THE DELEGATE KEEPS NO MODEL OF THAT BUCKET (no balance, no reserve, no price of a run): an UNPROMPTED run's network
//! operations are CAPPED at `CAP` a wake-up — a GET, its SUBSCRIBE, a PUT, an UPDATE each one, each an answer's run
//! freenet charges — and what is past it waits: a read WANTED, asked by a later wake-up (`door::issue`), an UPDATE in
//! the door's queue (`door::metered`), or taken by a page's request (free). A PUT is never held: its producer makes only what the cap leaves it and builds
//! the rest again from its inputs at a later wake-up. Nothing is dropped; nothing is priced.
//!
//! SIZED FROM THE MEASURED COSTS, under the REFILL — the burst never relied on (`CAP`).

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
/// This wake-up period's operations sent so far: `(wake-up count, ops)` — keyed by the count, so every charged run of
/// the period adds to the same tally and the next wake-up starts a new one.
const SPENT: &[u8] = b"identity_upkeep/cap";
/// What a network operation counts against the cap: each answer freenet charges (a GET that subscribes: two).
pub fn cap_of(x: &Io) -> usize {
    match x {
        Io::Get { subscribe, .. } => 1 + usize::from(*subscribe),
        Io::Put { .. } | Io::Update { .. } => 1,
    }
}
fn spent<H: Host>(h: &H) -> usize {
    let w = identity::upkeep_wakeups(h);
    h.get_secret(SPENT).filter(|b| b.len() == 16).filter(|b| u64::from_le_bytes(b[..8].try_into().expect("8")) == w).map_or(0, |b| u64::from_le_bytes(b[8..].try_into().expect("8")) as usize)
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
    CAP.saturating_sub(spent(h))
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL: no cap — an unprompted run sends all it may (freenet's 4 a run only).
    pub(crate) static NO_CAP: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// `n` operations sent by an unprompted run, counted against this wake-up's cap.
pub fn took<H: Host>(h: &mut H, n: usize) {
    if free() || n == 0 {
        return;
    }
    let w = identity::upkeep_wakeups(h);
    h.set_secret(SPENT, &[w.to_le_bytes(), ((spent(h) + n) as u64).to_le_bytes()].concat());
}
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
