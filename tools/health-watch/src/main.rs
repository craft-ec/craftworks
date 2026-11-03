//! HEALTH WATCH: reads the day's health bag (`health YYYY-MM-DD`, written by every page's `index.health`) through a
//! node, opens each report with the SUPPORT key, and prints the problems grouped by kind and space — newest first,
//! with how many devices said it. The bag is public (anyone may write a report) but each report is SEALED to support's
//! public key (`packages/support-config.json`, `{ "support": hex }`): only who holds the secret reads one.
//!
//!   health-watch keygen [key file]                                  (a new support key: the secret written to the
//!                                                                   file, 0600; its PUBLIC half printed)
//!   health-watch <ws url> <contracts/bag.wasm> [YYYY-MM-DD …]      (no date: today and yesterday, UTC)
//!   health-watch <ws url> <contracts/bag.wasm> --post '<json>'      (a report, sealed as a page's `index.health` seals it)
//!
//! The support key: the file HEALTH_KEY names, else ~/.config/craftworks/health.key (64 hex: the X25519 secret seed).
//! Never in the repo.
use anyhow::{bail, Context, Result};
use futures::{SinkExt, StreamExt};
use sha2::Digest;
use std::collections::BTreeMap;
use tokio_tungstenite::tungstenite::Message;
use wire::{unframe, Incoming, Reassembler};
use node_io::{get};

/// The bag a page's `index.point(ref)` writes: `inbox_address(sha256("craftworks pointers " + ref))`.
fn pointer_address(r: &str) -> [u8; 32] {
    let h: [u8; 32] = sha2::Sha256::digest(format!("craftworks pointers {r}").as_bytes()).into();
    craftworks_identity::inbox_address(&h)
}



/// The support key file: the one given, else HEALTH_KEY, else ~/.config/craftworks/health.key.
fn key_path(given: Option<&str>) -> std::path::PathBuf {
    given
        .map(std::path::PathBuf::from)
        .or_else(|| std::env::var_os("HEALTH_KEY").map(std::path::PathBuf::from))
        .unwrap_or_else(|| std::path::PathBuf::from(std::env::var("HOME").unwrap_or_default()).join(".config/craftworks/health.key"))
}
fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}
/// The support key's secret seed, from its file (64 hex).
fn read_key(path: &std::path::Path) -> Result<[u8; 32]> {
    let t = std::fs::read_to_string(path).with_context(|| format!("the support key {} (HEALTH_KEY; `health-watch keygen` makes one)", path.display()))?;
    let t = t.trim();
    if t.len() != 64 || !t.is_ascii() {
        bail!("the support key {}: not 64 hex", path.display());
    }
    let mut k = [0u8; 32];
    for (i, b) in k.iter_mut().enumerate() {
        *b = u8::from_str_radix(&t[2 * i..2 * i + 2], 16).with_context(|| format!("the support key {}: not hex", path.display()))?;
    }
    Ok(k)
}
/// The PUBLIC half of a support key (what pages seal reports to: `support-config`'s `support`).
fn public_of(seed: &[u8; 32]) -> [u8; 32] {
    x25519_dalek::PublicKey::from(&x25519_dalek::StaticSecret::from(*seed)).to_bytes()
}
fn random32() -> Result<[u8; 32]> {
    use std::io::Read;
    let mut b = [0u8; 32];
    std::fs::File::open("/dev/urandom")?.read_exact(&mut b)?;
    Ok(b)
}
/// One bag item OPENED with the support key: its report, or `None` (not sealed to this key, or not a report).
fn open_report(seed: &[u8; 32], payload: &[u8]) -> Option<serde_json::Value> {
    serde_json::from_slice(&craftworks_identity::open_with(seed, payload)?).ok()
}

fn day(offset_days: i64) -> String {
    let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs() as i64 + offset_days * 86_400;
    // Civil date from days since 1970-01-01 (Howard Hinnant's algorithm).
    let z = secs.div_euclid(86_400) + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02}")
}

#[tokio::main]
async fn main() -> Result<()> {
    let a: Vec<String> = std::env::args().collect();
    if a.get(1).map(String::as_str) == Some("keygen") {
        let path = key_path(a.get(2).map(String::as_str));
        if path.exists() {
            bail!("{} exists: not replaced (reports sealed to it would no longer open)", path.display());
        }
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let seed = random32()?;
        use std::io::Write;
        use std::os::unix::fs::OpenOptionsExt;
        std::fs::OpenOptions::new().write(true).create_new(true).mode(0o600).open(&path)?.write_all(format!("{}\n", hex(&seed)).as_bytes())?;
        return Ok(println!("{}", hex(&public_of(&seed))));
    }
    if a.len() < 3 {
        bail!("health-watch <ws url> <contracts/bag.wasm> [YYYY-MM-DD …]  |  health-watch keygen [key file]");
    }
    let seed = read_key(&key_path(None))?;
    let bag_code = std::fs::read(&a[2]).context("bag.wasm")?;
    if a.get(3).map(String::as_str) == Some("--post") {
        let address = pointer_address(&format!("health {}", day(0)));
        let sealed = craftworks_identity::seal_to(&public_of(&seed), a.get(4).context("the report's json")?.as_bytes(), random32()?);
        let item = craftworks_bag_contract::grind(&address, &sealed);
        let state = craftworks_bag_contract::encode(&address, &[item]);
        let (_, c, _) = wire::puts::contract(&bag_code, &address, &[]);
        let (mut tx, mut rx) = tokio_tungstenite::connect_async(&a[1]).await?.0.split();
        for f in wire::frame_put(c, freenet_stdlib::prelude::WrappedState::new(state), 2).map_err(|e| anyhow::anyhow!(e))? {
            tx.send(Message::Binary(f.into())).await?;
        }
        let mut r = Reassembler::new();
        while let Some(Ok(Message::Binary(b))) = rx.next().await {
            match unframe(&mut r, &b) {
                Incoming::Ack(_) => return Ok(println!("posted")),
                Incoming::Partial => {}
                other => bail!("not posted: {other:?}"),
            }
        }
        bail!("no answer");
    }
    let days: Vec<String> = if a.len() > 3 { a[3..].to_vec() } else { vec![day(0), day(-1)] };
    let hm = |v: &serde_json::Value| v["at"].as_u64().map(|ms| { let s = ms / 1000 % 86_400; format!("{:02}:{:02}", s / 3600, s / 60 % 60) }).unwrap_or("--:--".into());
    for d in days {
        // The day's bags CHAINED (`health <day>`, `health <day> #1`, …: `index.health`), each full at ROOM items.
        let mut items = Vec::new();
        let mut found = false;
        for k in 0..64 {
            let address = pointer_address(&if k == 0 { format!("health {d}") } else { format!("health {d} #{k}") });
            let (_, c, _) = wire::puts::contract(&bag_code, &address, &[]);
            let id: [u8; 32] = c.key().id().as_bytes()[..32].try_into().unwrap();
            let Some(state) = get(&a[1], id).await? else { break };
            found = true;
            let these = craftworks_bag_contract::read(&address, &state).unwrap_or_default();
            let full = craftworks_bag_contract::chained::full(these.iter().map(|i| craftworks_bag_contract::payload(i).len()));
            items.extend(these);
            if !full {
                break;
            }
        }
        if !found {
            println!("{d}: no health bag (nothing reported, or not reachable)");
            continue;
        }
        // Each item OPENED with the support key; what does not open (sealed to another key, a plain report from before
        // reports were sealed, junk) is COUNTED and said — never dropped silently.
        // (A PLAIN report — pages from before reports were sealed, still live until they update — is read as it is.)
        let mut plain = 0usize;
        let all: Vec<serde_json::Value> = items
            .iter()
            .filter_map(|it| {
                let p = craftworks_bag_contract::payload(it);
                open_report(&seed, p).or_else(|| serde_json::from_slice::<serde_json::Value>(p).ok().filter(|v| v.get("k").is_some()).inspect(|_| plain += 1))
            })
            .collect();
        let unopened = items.len() - all.len();
        // HEARTBEATS (`seen`): each account's pages open that day — first and last beat, version, and each space's
        // state as it went (a change of a space's `on`/epoch shown in time order).
        let mut beats: BTreeMap<String, Vec<&serde_json::Value>> = BTreeMap::new();
        for v in all.iter().filter(|v| v["k"] == "seen") {
            beats.entry(v["r"].as_str().unwrap_or("?").to_string()).or_default().push(v);
        }
        println!("{d}: {} report(s) — {} heartbeat(s) from {} account(s)", all.len(), beats.values().map(Vec::len).sum::<usize>(), beats.len());
        if plain > 0 {
            println!("  ({plain} of them plain: from pages before reports were sealed)");
        }
        if unopened > 0 {
            println!("  {unopened} item(s) did not open with the support key");
        }
        for (r, mut vs) in beats {
            vs.sort_by_key(|v| v["at"].as_u64().unwrap_or(0));
            let last = vs[vs.len() - 1];
            println!("  seen {r}  ×{:<3} {}–{} UTC  v={}", vs.len(), hm(vs[0]), hm(last), last["v"].as_str().unwrap_or("?"));
            // The APPS opened (each heartbeat's, since the one before): which apps this account used today.
            let mut apps: Vec<&str> = vs.iter().flat_map(|v| v["apps"].as_array().into_iter().flatten().filter_map(|a| a.as_str())).collect();
            apps.sort();
            apps.dedup();
            if !apps.is_empty() {
                println!("    apps opened: {}", apps.join(" "));
            }
            // WHAT ITS PAGES ASKED of their identity (`idc`, per heartbeat since the one before), summed, most first.
            let mut idc: BTreeMap<String, u64> = BTreeMap::new();
            for v in &vs {
                for (k, n) in v["idc"].as_object().into_iter().flatten() {
                    *idc.entry(k.clone()).or_default() += n.as_u64().unwrap_or(0);
                }
            }
            if !idc.is_empty() {
                let mut top: Vec<(String, u64)> = idc.into_iter().collect();
                top.sort_by(|a, b| b.1.cmp(&a.1));
                println!("    identity asks: {}", top.iter().take(8).map(|(k, n)| format!("{k} {n}")).collect::<Vec<_>>().join(", "));
            }
            let mut was: BTreeMap<String, String> = BTreeMap::new();
            for v in &vs {
                for sp in v["sp"].as_array().into_iter().flatten() {
                    let s = sp["s"].as_str().unwrap_or("?").to_string();
                    let now = format!("e={} oe={} on={} unread={}{}", sp["e"], sp["oe"], sp["on"], sp["u"], sp.get("why").map(|w| format!(" why={w}")).unwrap_or_default());
                    if was.get(&s) != Some(&now) {
                        println!("    {} space {s:6} {now}", hm(v));
                        was.insert(s, now);
                    }
                }
            }
        }
        // VISITS (`visit`): how each page load went, success included — per site version: visits, guests and members,
        // and per page opened how many SETTLED (and the median time to it), were late, STUCK, SAID or FAILED. A visit
        // sends #1 once its first page settles and #2… later: only the newest of each page load (`to` = pid#n) counts.
        let mut latest: BTreeMap<String, &serde_json::Value> = BTreeMap::new();
        for v in all.iter().filter(|v| v["k"] == "visit") {
            let to = v["to"].as_str().unwrap_or("");
            let (pid, n) = to.split_once('#').map(|(p, n)| (p.to_string(), n.parse::<u32>().unwrap_or(0))).unwrap_or((to.to_string(), 0));
            let newer = latest.get(&pid).map(|o| o["to"].as_str().and_then(|t| t.split_once('#')).and_then(|(_, m)| m.parse::<u32>().ok()).unwrap_or(0) < n).unwrap_or(true);
            if newer {
                latest.insert(pid, v);
            }
        }
        if !latest.is_empty() {
            for line in visit_summary(latest.values().copied()) {
                println!("  {line}");
            }
        }
        // PROBLEMS: by kind × space (× the member it is about), newest first.
        let mut groups: BTreeMap<(String, String, String), Vec<&serde_json::Value>> = BTreeMap::new();
        for v in all.iter().filter(|v| v["k"] != "seen" && v["k"] != "visit") {
            let k = (v["k"].as_str().unwrap_or("?").to_string(), v["s"].as_str().unwrap_or("-").to_string(), v["to"].as_str().unwrap_or("").to_string());
            groups.entry(k).or_default().push(v);
        }
        for ((k, s, to), mut vs) in groups {
            vs.sort_by_key(|v| std::cmp::Reverse(v["at"].as_u64().unwrap_or(0)));
            let n = vs.len();
            let last = vs[0];
            // How many ACCOUNTS (`r`: the reporter's id prefix — none on reports from before it was sent).
            let mut who: Vec<&str> = vs.iter().filter_map(|v| v["r"].as_str()).collect();
            who.sort();
            who.dedup();
            let detail: Vec<String> = ["r", "st", "e", "oe", "why", "v"].iter().filter_map(|f| last.get(*f).filter(|x| !x.is_null()).map(|x| format!("{f}={}", x.as_str().map(str::to_string).unwrap_or_else(|| x.to_string())))).collect();
            let about = if to.is_empty() { String::new() } else { format!(" member {to}") };
            println!("  {k:15} space {s:6}{about}  ×{n:<3} from {} account(s)  newest {} UTC: {}", who.len(), hm(last), detail.join(" "));
            // What settles its cause (`d`), as the page measured it.
            if let Some(d) = last.get("d").filter(|x| !x.is_null()) {
                println!("  {:15}               detail: {d}", "");
            }
        }
    }
    Ok(())
}

/// The VISITS of one day, summed: per site version, how many page loads, members and guests, and per page opened its
/// outcomes and the median time to settle (ms). Each visit is its newest report.
fn visit_summary<'a>(visits: impl Iterator<Item = &'a serde_json::Value>) -> Vec<String> {
    #[derive(Default)]
    struct Page {
        settled: Vec<u64>,
        outs: BTreeMap<String, usize>,
    }
    // A WAIT (what the page asked the node, or queued for): how many, slow, never answered, the longest and total ms.
    #[derive(Default)]
    struct Wait {
        n: u64,
        slow: u64,
        timeouts: u64,
        max: u64,
        total: u64,
    }
    let mut waits: BTreeMap<String, Wait> = BTreeMap::new();
    let mut by_v: BTreeMap<String, (usize, usize, usize, Vec<u64>, BTreeMap<String, Page>, BTreeMap<String, u64>)> = BTreeMap::new();
    for v in visits {
        let e = by_v.entry(v["v"].as_str().unwrap_or("?").to_string()).or_default();
        let d = &v["d"];
        e.0 += 1;
        match d["member"].as_bool() {
            Some(true) => e.1 += 1,
            Some(false) => e.2 += 1,
            None => {}
        }
        if let Some(b) = d["boot"].as_u64() {
            e.3.push(b);
        }
        for r in d["routes"].as_array().into_iter().flatten() {
            let p = e.4.entry(r["r"].as_str().unwrap_or("?").to_string()).or_default();
            *p.outs.entry(r["out"].as_str().unwrap_or("?").to_string()).or_default() += 1;
            if let Some(ms) = r["settled"].as_u64() {
                p.settled.push(ms);
            }
        }
        for w in d["waits"].as_array().into_iter().flatten() {
            let x = waits.entry(w["what"].as_str().unwrap_or("?").to_string()).or_default();
            let f = |k: &str| w[k].as_u64().unwrap_or(0);
            x.n += f("n");
            x.slow += f("slow");
            x.timeouts += f("timeouts");
            x.max = x.max.max(f("max"));
            x.total += f("total");
        }
        for (k, n) in d["faults"].as_object().into_iter().flatten() {
            *e.5.entry(k.clone()).or_default() += n.as_u64().unwrap_or(0);
        }
    }
    let median = |xs: &mut Vec<u64>| -> String {
        xs.sort_unstable();
        xs.get(xs.len() / 2).map(|m| format!("{m}")).unwrap_or_else(|| "-".into())
    };
    let mut out = Vec::new();
    for (ver, (n, members, guests, mut boot, pages, faults)) in by_v {
        out.push(format!("visits v={ver}: {n} page load(s) — {members} member, {guests} guest; start median {} ms", median(&mut boot)));
        for (r, mut p) in pages {
            let outs: Vec<String> = p.outs.iter().map(|(o, c)| format!("{o} {c}")).collect();
            out.push(format!("  {r:12} {}  settled median {} ms", outs.join(", "), median(&mut p.settled)));
        }
        if !faults.is_empty() {
            out.push(format!("  faults: {}", faults.iter().map(|(k, c)| format!("{k} {c}")).collect::<Vec<_>>().join(", ")));
        }
    }
    // WHAT STALLS: the slow waits of every visit, the most time lost first — what to optimize.
    let mut ws: Vec<(String, Wait)> = waits.into_iter().collect();
    ws.sort_by(|a, b| b.1.total.cmp(&a.1.total));
    if !ws.is_empty() {
        out.push("slow waits (most time lost first):".into());
    }
    for (what, x) in ws.into_iter().take(10) {
        out.push(format!("  {what:40} ×{} slow {} never {}  longest {} ms  total {} ms", x.n, x.slow, x.timeouts, x.max, x.total));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    /// VISITS are summed per version and page; a page that never settled counts as stuck, not as settled.
    #[test]
    fn visits_summed() {
        let a: serde_json::Value = serde_json::from_str(r#"{"k":"visit","v":"abc","to":"p1#1","d":{"member":true,"boot":900,"routes":[{"r":"/chat","settled":1200,"out":"drawn"}],"faults":{"transient":2},"waits":[{"what":"reading chat","n":5,"slow":2,"timeouts":1,"max":30000,"total":41000}]}}"#).unwrap();
        let b: serde_json::Value = serde_json::from_str(r#"{"k":"visit","v":"abc","to":"p2#1","d":{"member":false,"boot":700,"routes":[{"r":"/chat","settled":null,"out":"stuck"}],"faults":{}}}"#).unwrap();
        let lines = visit_summary([&a, &b].into_iter());
        assert_eq!(lines[0], "visits v=abc: 2 page load(s) — 1 member, 1 guest; start median 900 ms");
        assert_eq!(lines[1], "  /chat        drawn 1, stuck 1  settled median 1200 ms");
        assert_eq!(lines[2], "  faults: transient 2");
        assert_eq!(lines[3], "slow waits (most time lost first):");
        assert_eq!(lines[4], "  reading chat                             ×5 slow 2 never 1  longest 30000 ms  total 41000 ms");
    }

    /// A report sealed to the support key's public half opens with its secret — and with no other key.
    #[test]
    fn a_sealed_report_opens_with_the_support_key_only() {
        let support = [7u8; 32];
        let other = [9u8; 32];
        let report = br#"{"k":"seen","r":"abcd1234","sp":[{"s":"a1b2c3"}]}"#;
        let sealed = craftworks_identity::seal_to(&public_of(&support), report, [3u8; 32]);
        assert!(!sealed.windows(8).any(|w| w == b"abcd1234"), "the reporter's id is not in the clear");
        assert_eq!(open_report(&support, &sealed).unwrap()["r"], "abcd1234");
        assert!(open_report(&other, &sealed).is_none());
        // A plain report (from before sealing) is not one to this key: counted as unopened, never read as a report.
        assert!(open_report(&support, report).is_none());
    }

    #[test]
    fn a_key_file_reads_back() {
        let dir = std::env::temp_dir().join(format!("health-watch-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("health.key");
        std::fs::write(&f, format!("{}\n", hex(&[0xabu8; 32]))).unwrap();
        assert_eq!(read_key(&f).unwrap(), [0xabu8; 32]);
        std::fs::write(&f, "zz").unwrap();
        assert!(read_key(&f).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
