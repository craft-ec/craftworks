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

/// A run's WHOLE (from its first instruction: the journal's load in it) and the gap before it, by kind.
pub fn whole<H: Host>(h: &mut H, kind: &str, entry_us: i64, exit_us: i64, flush_us: i64, sent: Sent) {
    let last: Last = h.get_secret(LAST).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let whole_us = (exit_us - entry_us).max(0) as u64;
    let mut pend = last.sent;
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

/// What was spent since the last report, by kind (largest first), in the node's trace; begun again.
pub fn report<H: Host>(h: &mut H) {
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
