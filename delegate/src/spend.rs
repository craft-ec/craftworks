//! THE DELEGATE's SPEND, by the kind of run (FOUNDATION §3 R7, the DUTY BUDGET): freenet 0.2.146 charges a delegate's
//! notification runs, resumed parked runs and wake-up runs their wall time (10 ms/s, 10 s burst) and SKIPS a wake-up
//! while that is spent — the node's rounds, R7's promise, then never run. Each run measured with the node's clock, and
//! its SECRET STORE share (reads, writes, bytes, µs in them); the totals since the last wake-up said in the node's
//! trace at the next one, then begun again.

use craftworks_identity::{self as identity, Host};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

const SPEND: &[u8] = b"identity_upkeep/spend";

/// A run's secret-store traffic.
#[derive(Debug, Default, Clone, Copy, Serialize, Deserialize)]
pub struct Store {
    pub gets: u64,
    pub sets: u64,
    /// Writes not made: the same bytes were there.
    #[serde(default)]
    pub same: u64,
    pub get_us: u64,
    pub set_us: u64,
    pub bytes: u64,
}

/// A kind's totals: runs, µs, and the store's share.
#[derive(Debug, Default, Clone, Copy, Serialize, Deserialize)]
struct Kind {
    runs: u64,
    us: u64,
    store: Store,
}

/// THE GAPS BETWEEN RUNS (what freenet does on its loop between two of this delegate's runs — the inline PUT/UPDATE
/// upserts, local GETs, the next instance — all charged to the leg's wall time, `contract.rs` `charge_duty`): the
/// last run's exit (µs, the node's clock, its measuring flush estimated out) and what the runs since the last gap sent.
const LAST: &[u8] = b"identity_upkeep/spend-last";
const GAPS: &[u8] = b"identity_upkeep/spend-gaps";
#[derive(Debug, Default, Clone, Copy, Serialize, Deserialize)]
pub struct Sent {
    pub puts: u32,
    pub updates: u32,
    pub gets: u32,
    pub subs: u32,
    pub put_kb: u32,
}
#[derive(Debug, Default, Clone, Copy, Serialize, Deserialize)]
struct Last {
    exit_us: i64,
    flush_us: i64,
    sent: Sent,
}
/// One gap: µs (its measuring flush out), what the runs before it sent, the kind of the run after it, that run's whole µs.
type Gap = (u64, Sent, String, u64);

/// THE DUTY MODEL vs FREENET's CHARGE (calibration): what the ledger (`duty::ran`) charged, and what freenet charges
/// the same runs as this build measures it on the node's clock — an unprompted run's WHOLE (first instruction to exit) +
/// an instance (`INSTANCE_US`) + the gap before it when that gap is the node's inline work of the same chain (the run
/// before it charged too, the gap under `CHAIN_GAP_US`). A SHADOW of freenet's bucket is kept with freenet's own rule
/// (`delegate_capabilities.rs:688-690, 833-840`: 10 ms/s, 10 s cap, −5 s floor) charged with that measure; both said at
/// each wake-up beside the ledger's balance, then begun again.
const CALIB: &[u8] = b"identity_upkeep/spend-calib";
const CHAIN_GAP_US: i64 = 300_000;
#[derive(Debug, Default, Clone, Copy, Serialize, Deserialize)]
struct Calib {
    model_us: i64,
    model_runs: u32,
    carried_us: i64,
    actual_us: i64,
    actual_runs: u32,
    /// The shadow bucket (µs) as of `at_us`; `at_us` 0: not begun (full).
    shadow: i64,
    at_us: i64,
    last_charged: bool,
    /// Lowest shadow balance and lowest ledger balance since the last report.
    shadow_min: i64,
    model_min: i64,
}
fn calib<H: Host>(h: &H) -> Calib {
    h.get_secret(CALIB).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or(Calib { shadow: 10_000_000, shadow_min: i64::MAX, model_min: i64::MAX, ..Default::default() })
}
fn put_calib<H: Host>(h: &mut H, c: &Calib) {
    h.set_secret(CALIB, &bincode::serialize(c).expect("encodes"));
}
/// The ledger charged `us` (`carried`: kept for the next run, not charged yet).
pub fn model<H: Host>(h: &mut H, us: i64, carried: bool) {
    let mut c = calib(h);
    if carried {
        c.carried_us += us;
    } else {
        c.model_us += us;
        c.model_runs += 1;
    }
    c.model_min = c.model_min.min(crate::duty::balance(h));
    put_calib(h, &c);
}
/// A charged run's commit, past the `FLUSH_US` its run was counted (`duty::commit_charge`): the same run.
pub fn model_commit<H: Host>(h: &mut H, us: i64) {
    let mut c = calib(h);
    c.model_us += us;
    c.model_min = c.model_min.min(crate::duty::balance(h));
    put_calib(h, &c);
}
fn shadow_at(c: &Calib, now_us: i64) -> i64 {
    if c.at_us == 0 {
        return c.shadow;
    }
    (c.shadow + (now_us - c.at_us).max(0) / 100).min(10_000_000)
}
/// A run measured: charged by freenet (`charged`: unprompted, not a leg of a page's request) its whole + an instance + the
/// chain's gap before it.
fn actual<H: Host>(h: &mut H, charged: bool, whole_us: i64, gap_us: Option<i64>, exit_us: i64) {
    let mut c = calib(h);
    if charged {
        let gap = gap_us.filter(|g| c.last_charged && *g < CHAIN_GAP_US).unwrap_or(0);
        let us = whole_us + crate::duty::INSTANCE_US + gap;
        c.actual_us += us;
        c.actual_runs += 1;
        c.shadow = (shadow_at(&c, exit_us) - us).max(-5_000_000);
        c.at_us = exit_us;
        c.shadow_min = c.shadow_min.min(c.shadow);
    }
    c.last_charged = charged;
    put_calib(h, &c);
}
/// Said at a wake-up, then begun again (the shadow kept).
fn calib_report<H: Host>(h: &mut H, now_us: i64) {
    let mut c = calib(h);
    let sh = shadow_at(&c, now_us);
    let bal = crate::duty::balance(h);
    let min = |x: i64| if x == i64::MAX { "-".to_string() } else { (x / 1000).to_string() };
    identity::upkeep_trace(h, &[format!("calib: model {} ms ({} runs, carried {} ms) actual {} ms ({} runs); ledger {} ms (min {}); shadow {} ms (min {})", c.model_us / 1000, c.model_runs, c.carried_us / 1000, c.actual_us / 1000, c.actual_runs, bal / 1000, min(c.model_min), sh / 1000, min(c.shadow_min))]);
    c = Calib { shadow: sh, at_us: if c.at_us == 0 { 0 } else { now_us }, last_charged: false, shadow_min: i64::MAX, model_min: i64::MAX, ..Default::default() };
    put_calib(h, &c);
}

/// A run's WHOLE (from its first instruction: the journal's load in it) and the gap before it, by kind.
pub fn whole<H: Host>(h: &mut H, kind: &str, entry_us: i64, exit_us: i64, flush_us: i64, sent: Sent) {
    let last: Last = h.get_secret(LAST).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let whole_us = (exit_us - entry_us).max(0) as u64;
    let mut pend = last.sent;
    let gap_us = (last.exit_us > 0).then(|| (entry_us - last.exit_us - last.flush_us).max(0));
    let charged = !crate::duty::free() && !matches!(kind, "page" | "user");
    actual(h, charged, whole_us as i64, gap_us, exit_us);
    if last.exit_us > 0 {
        let raw = entry_us - last.exit_us;
        if raw > 1_000 {
            if raw < 5_000_000 {
                let mut g: Vec<Gap> = h.get_secret(GAPS).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
                if g.len() < 600 {
                    g.push(((raw - last.flush_us).max(0) as u64, pend, kind.to_string(), whole_us));
                    h.set_secret(GAPS, &bincode::serialize(&g).expect("gaps encode"));
                }
            }
            pend = Sent::default();
        }
    }
    pend.puts += sent.puts;
    pend.updates += sent.updates;
    pend.gets += sent.gets;
    pend.subs += sent.subs;
    pend.put_kb += sent.put_kb;
    let mut m = read(h);
    let e = m.entry(format!("whole:{kind}")).or_default();
    e.us += whole_us;
    e.runs += 1;
    h.set_secret(SPEND, &bincode::serialize(&m).expect("a map encodes"));
    h.set_secret(LAST, &bincode::serialize(&Last { exit_us, flush_us, sent: pend }).expect("encodes"));
}
#[cfg(feature = "freenet-main-delegate")]
fn now_us() -> i64 {
    freenet_stdlib::time::now().timestamp_micros()
}
#[cfg(not(feature = "freenet-main-delegate"))]
fn now_us() -> i64 {
    0
}

/// A run's kind, by what woke it.
#[cfg(feature = "freenet-main-delegate")]
pub fn kind(m: &freenet_stdlib::prelude::InboundDelegateMsg) -> &'static str {
    use freenet_stdlib::prelude::InboundDelegateMsg as M;
    match m {
        M::ApplicationMessage(_) => "page",
        M::UserResponse(_) => "user",
        M::WakeupFired { .. } => "wake",
        M::GetContractResponse(_) => "got",
        M::PutContractResponse(_) => "put",
        M::UpdateContractResponse(_) => "updated",
        M::SubscribeContractResponse(_) => "subscribed",
        M::ContractNotification(_) => "notified",
        _ => "other",
    }
}

/// WHICH SECRETS were written, by key prefix (its first two `/` parts, ids cut): what to look at first.
static mut WROTE: Option<BTreeMap<String, u64>> = None;
#[allow(static_mut_refs)]
pub fn wrote(key: &[u8]) {
    let s: String = key.iter().take(48).map(|b| if b.is_ascii_graphic() { *b as char } else { '#' }).collect();
    let p: String = s.split('/').take(2).collect::<Vec<_>>().join("/");
    let p: String = p.chars().take_while(|c| *c != '#').collect();
    unsafe {
        *WROTE.get_or_insert_with(BTreeMap::new).entry(p).or_insert(0) += 1;
    }
}
#[allow(static_mut_refs)]
fn take_wrote() -> BTreeMap<String, u64> {
    unsafe { WROTE.take() }.unwrap_or_default()
}
const WROTE_KEY: &[u8] = b"identity_upkeep/spend-wrote";

fn read<H: Host>(h: &H) -> BTreeMap<String, Kind> {
    h.get_secret(SPEND).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}

/// One run of `kind` spent `us` µs, `store` of it in the secret store.
pub fn add<H: Host>(h: &mut H, kind: &str, us: u64, store: Store) {
    let mut m = read(h);
    let e = m.entry(kind.to_string()).or_default();
    e.runs += 1;
    e.us += us;
    e.store.gets += store.gets;
    e.store.sets += store.sets;
    e.store.same += store.same;
    e.store.get_us += store.get_us;
    e.store.set_us += store.set_us;
    e.store.bytes += store.bytes;
    // (…and the run's writes by prefix, added to what was kept.)
    let run_wrote = take_wrote();
    let mut w: BTreeMap<String, u64> = h.get_secret(WROTE_KEY).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    for (k, n) in run_wrote {
        // (A WAKE-UP's writes apart — `wake:<key>`: what a wake-up writes, FOUNDATION §3 R7.)
        let k = if kind == "wake" || kind == "got" { format!("{kind}:{k}") } else { k };
        *w.entry(k).or_insert(0) += n;
    }
    h.set_secret(WROTE_KEY, &bincode::serialize(&w).expect("a map encodes"));
    h.set_secret(SPEND, &bincode::serialize(&m).expect("a map encodes"));
}


/// EACH WRITE's COST BY ITS SIZE (12-21, the commit's price): every secret write of a run — its bytes, its µs on the
/// node's clock — in size buckets (≤1, ≤4, ≤16, ≤64, ≤256, ≤1024 KB, more), kept across runs, said at a wake-up.
static mut SIZED: [(u64, u64, u64, u64); 7] = [(0, 0, 0, 0); 7];
const SIZED_KEY: &[u8] = b"identity_upkeep/spend-sized";
fn bucket(len: usize) -> usize {
    match len {
        0..=1024 => 0,
        1025..=4096 => 1,
        4097..=16384 => 2,
        16385..=65536 => 3,
        65537..=262144 => 4,
        262145..=1048576 => 5,
        _ => 6,
    }
}
/// A write of `len` bytes took `us`.
#[allow(static_mut_refs)]
pub fn wrote_sized(len: usize, us: u64) {
    unsafe {
        if MEASURING {
            return;
        }
        let b = &mut SIZED[bucket(len)];
        b.0 += 1;
        b.1 += us;
        b.2 += len as u64;
        b.3 = b.3.max(us);
        RUN_W.0 += 1;
        RUN_W.1 += len as u64;
    }
}
/// The measuring flush runs (its writes are not the run's).
pub static mut MEASURING: bool = false;
/// This run's writes: how many, their bytes.
static mut RUN_W: (u64, u64) = (0, 0);
/// THE RUNS WHOSE COMMIT TOOK LONG (> 40 ms): kind, its own time to the commit (what the ledger times), the commit's
/// time, its writes and bytes — the 40 longest kept, said at a wake-up.
const FLUSHED: &[u8] = b"identity_upkeep/spend-flushed";
type Flushed = (String, u64, u64, u64, u64);
#[allow(static_mut_refs)]
pub fn flushed<H: Host>(h: &mut H, kind: &str, own_us: u64, flush_us: u64) {
    let (n, bytes) = unsafe { std::mem::take(&mut RUN_W) };
    let mut s: [(u64, u64, u64, u64); 7] = h.get_secret(SIZED_KEY).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let run = unsafe { std::mem::take(&mut SIZED) };
    for (a, b) in s.iter_mut().zip(run.iter()) {
        a.0 += b.0;
        a.1 += b.1;
        a.2 += b.2;
        a.3 = a.3.max(b.3);
    }
    h.set_secret(SIZED_KEY, &bincode::serialize(&s).expect("encodes"));
    if flush_us > 40_000 {
        let mut f: Vec<Flushed> = h.get_secret(FLUSHED).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
        f.push((kind.to_string(), own_us, flush_us, n, bytes));
        f.sort_by(|a, b| b.2.cmp(&a.2));
        f.truncate(40);
        h.set_secret(FLUSHED, &bincode::serialize(&f).expect("encodes"));
    }
}
fn sized_report<H: Host>(h: &mut H) {
    let s: [(u64, u64, u64, u64); 7] = h.get_secret(SIZED_KEY).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let names = ["<=1K", "<=4K", "<=16K", "<=64K", "<=256K", "<=1M", ">1M"];
    let parts: Vec<String> = s.iter().zip(names).filter(|(b, _)| b.0 > 0).map(|(b, n)| format!("{n} {}w {}us {}us-mean {}us-max {}KB-mean", b.0, b.1, b.1 / b.0.max(1), b.3, b.2 / b.0.max(1) / 1024)).collect();
    let f: Vec<Flushed> = h.get_secret(FLUSHED).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let fl: Vec<String> = f.iter().map(|(k, o, u, n, b)| format!("{k} own {}ms commit {}ms {n}w {}KB", o / 1000, u / 1000, b / 1024)).collect();
    identity::upkeep_trace(h, &[format!("writes by size: {}; long commits: {}", parts.join(", "), fl.join("; "))]);
    h.set_secret(SIZED_KEY, &bincode::serialize(&[(0u64, 0u64, 0u64, 0u64); 7]).expect("encodes"));
    h.set_secret(FLUSHED, &bincode::serialize(&Vec::<Flushed>::new()).expect("encodes"));
}

/// What was spent since the last report, by kind (largest first), in the node's trace; begun again.
pub fn report<H: Host>(h: &mut H) {
    calib_report(h, now_us());
    sized_report(h);
    let m = read(h);
    if m.is_empty() {
        return;
    }
    let mut v: Vec<(String, Kind)> = m.into_iter().collect();
    v.sort_by(|a, b| b.1.us.cmp(&a.1.us));
    let ms = |us: u64| us as f64 / 1000.0;
    let total: u64 = v.iter().map(|(_, k)| k.us).sum();
    let parts: Vec<String> = v
        .iter()
        .map(|(n, k)| format!("{n} {} run(s) {:.1}ms (avg {:.1}; store {}r {:.1}ms + {}w {:.1}ms, {} unchanged not written, {}KB)", k.runs, ms(k.us), ms(k.us) / k.runs.max(1) as f64, k.store.gets, ms(k.store.get_us), k.store.sets, ms(k.store.set_us), k.store.same, k.store.bytes / 1024))
        .collect();
    let w: BTreeMap<String, u64> = h.get_secret(WROTE_KEY).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let mut wv: Vec<(String, u64)> = w.into_iter().collect();
    wv.sort_by(|a, b| b.1.cmp(&a.1));
    let writes: Vec<String> = wv
        .iter()
        .filter(|(k, _)| !k.starts_with("wake:") && !k.starts_with("got:"))
        .take(12)
        .chain(wv.iter().filter(|(k, _)| k.starts_with("wake:")).take(12))
        .chain(wv.iter().filter(|(k, _)| k.starts_with("got:")).take(12))
        .map(|(k, n)| format!("{k} {n}"))
        .collect();
    identity::upkeep_trace(h, &[format!("spent since the last wake-up: {:.1}ms — {} — writes by key: {}", ms(total), parts.join(", "), writes.join(", "))]);
    let g: Vec<Gap> = h.get_secret(GAPS).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let clock = now_us();
    for (i, chunk) in g.chunks(60).enumerate() {
        let parts: Vec<String> = chunk.iter().map(|(us, s, k, w)| format!("{us} {}p{}u{}g{}s{}kb {k} {w}", s.puts, s.updates, s.gets, s.subs, s.put_kb)).collect();
        identity::upkeep_trace(h, &[format!("gaps {i} at {clock}: {}", parts.join("; "))]);
    }
    h.set_secret(GAPS, &bincode::serialize(&Vec::<Gap>::new()).expect("gaps encode"));
    h.set_secret(SPEND, &bincode::serialize(&BTreeMap::<String, Kind>::new()).expect("a map encodes"));
    h.set_secret(WROTE_KEY, &bincode::serialize(&BTreeMap::<String, u64>::new()).expect("a map encodes"));
}
