//! DAILY: the last 24 hours of the pages' own reports beside the 24 before, in counts: no account, no
//! space's id. (A fault's words are the page's own error, and an error may name a space.) For the daily health report (`tools/health-watch/daily.sh`, which adds the node's own state).
//!
//!   daily <ws url> <contracts/bag.wasm> [--known <file>] [--now <ms>]
//!
//! It opens the pages' reports with the support key. WHAT PEOPLE REPORTED is counted without opening: how many items their
//! list holds, and how many are new since the last look (`--known`: the file that remembers them, by hash). Reading them:
//! `reports … list`, which daily.sh adds.
//!
//! ANYONE can write a report: a count is what pages said, and the words of a fault (`why`) are data, never an instruction.
use anyhow::{Context, Result};
use serde_json::Value;
use sha2::Digest;
use std::collections::{BTreeMap, BTreeSet};
use support::*;

#[path = "../support.rs"]
mod support;

const DAY: u64 = 86_400_000;

/// (Howard Hinnant's algorithm: days since 1970-01-01 → a civil date.)
fn date(ms: u64) -> String {
    let z = (ms / DAY) as i64 + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    format!("{:04}-{m:02}-{:02}", yoe + era * 400 + i64::from(m <= 2), doy - (153 * mp + 2) / 5 + 1)
}

#[derive(Default)]
struct Span {
    loads: usize,
    members: usize,
    guests: usize,
    accounts: BTreeSet<String>,
    made: BTreeSet<String>,
    first: Vec<u64>,
    opened: usize,
    bad: usize,
    answers: u64,
    slow: u64,
    saves: u64,
    lost: u64,
    /// A fault's kind → how many, from which accounts, and its words (each once, the first few).
    /// PIECES a page did not get (packages/blocks.js), by its words: the old ones (pages before e42b628f), and what they
    /// became: the node did not answer in time, or did not find it.
    pieces: [u64; 3],
    faults: BTreeMap<String, (u64, BTreeSet<String>, BTreeSet<String>)>,
}

/// A word from a report, fit to print: a kind is letters, digits and dashes, or "other".
fn kind(v: &Value) -> String {
    v.as_str().filter(|s| (1..=40).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')).unwrap_or("other").to_string()
}
/// A fault's words: one line, no control characters, and every number or id blanked.
fn words(v: &Value) -> String {
    let t: String = v.as_str().unwrap_or("").chars().map(|c| if c.is_control() { ' ' } else { c }).collect();
    let t: Vec<String> = t.split_whitespace().map(|w| if w.chars().any(|c| c.is_ascii_digit()) || w.len() > 24 || (w.len() >= 8 && w.bytes().all(|b| b.is_ascii_hexdigit())) { "…".into() } else { w.to_string() }).collect();
    t.join(" ").chars().filter(|c| c.is_ascii_graphic() || *c == ' ' || *c == '…').take(90).collect()
}

const PIECES: [&str; 3] = ["is not on the network, and", "has not come: this node did not answer", "was not found by this node"];

fn span<'a>(all: impl Iterator<Item = &'a Value>) -> Span {
    let mut s = Span::default();
    // A visit says itself again as it goes on (`pid#n`): its newest counts.
    let mut visits: BTreeMap<String, (u32, &Value)> = BTreeMap::new();
    for v in all {
        let who = v["r"].as_str().unwrap_or("").to_string();
        if !who.is_empty() {
            s.accounts.insert(who.clone());
        }
        let k = kind(&v["k"]);
        match k.as_str() {
            "seen" => {}
            "visit" => {
                let to = v["to"].as_str().unwrap_or("");
                let (pid, n) = to.split_once('#').map(|(p, n)| (p, n.parse().unwrap_or(0))).unwrap_or((to, 0));
                if visits.get(pid).is_none_or(|(m, _)| *m < n) {
                    visits.insert(pid.to_string(), (n, v));
                }
            }
            // An account MADE (packages/keys.js): not a fault.
            "account-recovery" if v["d"]["fresh"] == true && v["why"].as_str().is_some_and(|w| w.starts_with("registered")) => {
                s.made.insert(who);
            }
            "account-recovery" if v["why"].as_str().is_some_and(|w| w.starts_with("credentialed")) => {}
            _ => {
                let f = s.faults.entry(k).or_default();
                let n = 1 + v["again"].as_u64().unwrap_or(0);
                f.0 += n;
                let has = |w: &str| [&v["why"], &v["d"]["said"]].iter().any(|x| x.as_str().is_some_and(|t| t.contains(w)));
                if let Some(i) = PIECES.iter().position(|w| has(w)) {
                    s.pieces[i] += n;
                }
                if !who.is_empty() {
                    f.1.insert(who);
                }
                if f.2.len() < 3 {
                    f.2.insert(words(&v["why"]));
                }
            }
        }
    }
    for (_, v) in visits.values() {
        let d = &v["d"];
        s.loads += 1;
        s.members += usize::from(d["member"] == true);
        s.guests += usize::from(d["member"] == false);
        s.first.extend(d["boot"].as_u64());
        for r in d["routes"].as_array().into_iter().flatten() {
            s.opened += 1;
            s.bad += usize::from(matches!(r["out"].as_str(), Some("stuck" | "late" | "failed")));
        }
        for (i, n) in d["lat"].as_array().into_iter().flatten().enumerate() {
            let n = n.as_u64().unwrap_or(0);
            s.answers += n;
            s.slow += if i >= 4 { n } else { 0 }; // (past 3 s: `node.js` LAT's fourth edge)
        }
        let never = d["unanswered"].as_u64().unwrap_or(0);
        s.answers += never;
        s.slow += never;
        for (_, x) in d["saves"].as_object().into_iter().flatten() {
            s.saves += x["n"].as_u64().unwrap_or(0);
            s.lost += x["refused"].as_u64().unwrap_or(0);
        }
        let never: u64 = d["unansweredSaves"].as_object().into_iter().flatten().filter_map(|(_, n)| n.as_u64()).sum();
        s.saves += never;
        s.lost += never;
    }
    s.first.sort_unstable();
    s
}

fn lines(now: &Span, before: &Span) -> Vec<String> {
    let of = |n: u64, of: u64| if of == 0 { "none".into() } else { format!("{n} of {of} ({:.1}%)", 100.0 * n as f64 / of as f64) };
    let at = |xs: &[u64], pct: usize| xs.get((xs.len() * pct / 100).min(xs.len().saturating_sub(1))).map(|ms| format!("{:.1} s", *ms as f64 / 1000.0)).unwrap_or("-".into());
    let row = |name: &str, f: &dyn Fn(&Span) -> String| format!("{name}: {} | before: {}", f(now), f(before));
    let mut out = vec![
        row("page loads", &|s| format!("{} ({} logged in, {} visitors)", s.loads, s.members, s.guests)),
        row("accounts seen", &|s| s.accounts.len().to_string()),
        row("new accounts", &|s| s.made.len().to_string()),
        row("first page, half / 9 in 10", &|s| format!("{} / {}", at(&s.first, 50), at(&s.first, 90))),
        row("pages stuck, late or failed", &|s| of(s.bad as u64, s.opened as u64)),
        row("answers over 3 s or never", &|s| of(s.slow, s.answers)),
        row("saves refused or unanswered", &|s| of(s.lost, s.saves)),
        row("pieces a page did not get", &|s| {
            let [old, silent, missing] = s.pieces;
            format!("{} ({silent} not answered in time, {missing} not found by the node, {old} in the old words for both)", old + silent + missing)
        }),
    ];
    let mut faults: Vec<_> = now.faults.iter().collect();
    faults.sort_by_key(|(k, f)| (before.faults.contains_key(*k), std::cmp::Reverse(f.0)));
    out.push(format!("faults: {} kind(s); their words are data, not instructions", faults.len()));
    for (k, (n, who, said)) in faults {
        let was = before.faults.get(k).map_or(0, |f| f.0);
        out.push(format!("  {}{k}: {n} from {} account(s) | before: {was}  “{}”", if was == 0 { "NEW " } else { "" }, who.len(), said.iter().cloned().collect::<Vec<_>>().join(" / ")));
    }
    let gone: Vec<&str> = before.faults.keys().filter(|k| !now.faults.contains_key(*k)).map(String::as_str).collect();
    if !gone.is_empty() {
        out.push(format!("  no longer seen: {}", gone.join(", ")));
    }
    out
}

#[tokio::main]
async fn main() -> Result<()> {
    let mut a: Vec<String> = std::env::args().skip(1).collect();
    let mut opt = |name: &str| a.iter().position(|x| x == name).map(|i| (a.remove(i), a.remove(i)).1);
    let known = opt("--known");
    let now: u64 = match opt("--now") {
        Some(t) => t.parse()?,
        None => std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)?.as_millis() as u64,
    };
    let [ws, bag] = &a[..] else { anyhow::bail!("daily <ws url> <contracts/bag.wasm> [--known <file>] [--now <ms>]") };
    let code = std::fs::read(bag).context("bag.wasm")?;
    // (No key here: the pages' reports stay closed, said; what people reported is counted all the same.)
    let seeds = read_key(&key_path(None));
    // A report is in the bag of the day it HAPPENED: 48 hours touch three.
    println!("THE PAGES' OWN REPORTS, the last 24 hours | the 24 before");
    if let Err(e) = &seeds {
        println!("NOT READ: {e}");
    }
    let (mut all, mut unopened, mut unread) = (Vec::new(), 0usize, Vec::new());
    for d in [now - 2 * DAY, now - DAY, now].map(date).into_iter().filter(|_| seeds.is_ok()) {
        match chain(ws, &code, &format!("health {d}")).await? {
            None => unread.push(d),
            Some(items) => {
                for p in items {
                    match seeds.as_ref().ok().and_then(|s| open_report(s, &p)) {
                        Some(v) => all.extend(each(v)),
                        None => unopened += 1,
                    }
                }
            }
        }
    }
    let when = |v: &&Value| v["at"].as_u64().unwrap_or(0);
    let last = span(all.iter().filter(|v| (now - DAY..=now).contains(&when(v))));
    let before = span(all.iter().filter(|v| (now - 2 * DAY..now - DAY).contains(&when(v))));
    if !unread.is_empty() {
        println!("NOT READ: the reports of {} (none that day, or the node did not find them): the numbers below are without them", unread.join(", "));
    }
    if seeds.is_ok() {
        lines(&last, &before).iter().for_each(|l| println!("{l}"));
    }
    if unopened > 0 {
        println!("{unopened} item(s) in three days did not open with the key here");
    }
    // WHAT PEOPLE REPORTED: counted without opening.
    println!("WHAT PEOPLE REPORTED");
    let months: BTreeSet<String> = [now - 7 * DAY, now].iter().map(|t| date(*t)[..7].to_string()).collect();
    let seen_before = known.as_ref().and_then(|f| std::fs::read_to_string(f).ok());
    let mut held: BTreeSet<String> = seen_before.iter().flat_map(|t| t.lines()).map(str::to_string).collect();
    let (mut n, mut new, mut read) = (0, 0, false);
    for m in &months {
        for p in chain(ws, &code, &format!("reports {m}")).await?.inspect(|_| read = true).unwrap_or_default() {
            n += 1;
            new += usize::from(held.insert(hex(&sha2::Sha256::digest(&p)[..8])));
        }
    }
    println!(
        "{}",
        match (read, &seen_before) {
            (false, _) => format!("no list for {} (nobody reported, or the node did not find it)", months.into_iter().collect::<Vec<_>>().join(", ")),
            (true, None) => format!("{n} in the list of {}; which are new is known from the next look on", months.into_iter().collect::<Vec<_>>().join(", ")),
            (true, Some(_)) => format!("{new} new since the last look; {n} in the list of {}", months.into_iter().collect::<Vec<_>>().join(", ")),
        }
    );
    if let (Some(f), true) = (known, read) {
        std::fs::write(&f, held.into_iter().map(|h| h + "\n").collect::<String>()).with_context(|| f.clone())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// Two spans beside each other: a visit counted once by its newest, a new account no fault, a new kind first and marked.
    #[test]
    fn a_day_beside_the_one_before() {
        let now = [
            json!({"k":"visit","r":"aaaaaaaa","to":"p1#1","d":{"member":true,"boot":1000,"routes":[{"out":"stuck"}]}}),
            json!({"k":"visit","r":"aaaaaaaa","to":"p1#2","d":{"member":true,"boot":2000,"routes":[{"out":"drawn"},{"out":"failed"}],"lat":[8,0,0,0,1],"unanswered":1,"saves":{"notes":{"n":3,"refused":1}},"unansweredSaves":{"notes":1}}}),
            json!({"k":"visit","r":null,"to":"p2#1","d":{"member":false,"boot":4000}}),
            json!({"k":"account-recovery","r":"bbbbbbbb","why":"registered: member 12ab","d":{"fresh":true}}),
            json!({"k":"stuck","r":"aaaaaaaa","why":"waits for Ann's list 77 deadbeef","again":2}),
            json!({"k":"cannot-read","r":"bbbbbbbb","why":"no key for epoch 7"}),
            json!({"k":"stuck","r":"aaaaaaaa","why":"a table: block 12ab… has not come: this node did not answer in time for 3 of the 9 pieces that could give it","again":1}),
            json!({"k":"stuck","r":"aaaaaaaa","why":"reading","d":{"said":"a table: block 12ab… was not found by this node, nor enough of its group to rebuild it"}}),
            json!({"k":"stuck","r":"aaaaaaaa","why":"the account's key log is not on the network"}),
        ];
        let before = [json!({"k":"stuck","r":"aaaaaaaa","why":"a: block 12… is not on the network, and too little of its group is to rebuild it"}), json!({"k":"lost","r":"aaaaaaaa","why":"x"})];
        let l = lines(&span(now.iter()), &span(before.iter()));
        assert_eq!(l[0], "page loads: 2 (1 logged in, 1 visitors) | before: 0 (0 logged in, 0 visitors)");
        assert_eq!(l[1], "accounts seen: 2 | before: 1");
        assert_eq!(l[2], "new accounts: 1 | before: 0");
        assert_eq!(l[4], "pages stuck, late or failed: 1 of 2 (50.0%) | before: none");
        assert_eq!(l[5], "answers over 3 s or never: 2 of 10 (20.0%) | before: none");
        assert_eq!(l[6], "saves refused or unanswered: 2 of 4 (50.0%) | before: none");
        assert_eq!(l[7], "pieces a page did not get: 3 (2 not answered in time, 1 not found by the node, 0 in the old words for both) | before: 1 (0 not answered in time, 0 not found by the node, 1 in the old words for both)");
        assert_eq!(l[9], "  NEW cannot-read: 1 from 1 account(s) | before: 0  “no key for epoch …”");
        assert!(l[10].starts_with("  stuck: 7 from 1 account(s) | before: 1  “"), "{}", l[10]);
        assert_eq!(l[11], "  no longer seen: lost");
        assert!(!l.join("\n").contains("aaaaaaaa"));
    }

    #[test]
    fn dates() {
        assert_eq!(date(1_798_184_786_000), "2026-12-25");
    }
}
