//! A HOLDER OF THE CLOCK'S VOTES as a program (TOKEN §5b): what is signed is the rules' (`craftworks_rules::clock`).
use anyhow::{bail, Context, Result};
use craftworks_clock_contract as C;
use ed25519_dalek::{Signer as _, SigningKey};
use node_io::{container, get, put};
use std::time::{Duration, Instant};

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

/// A clock holder's KEYS for its first table, from its seed.
pub fn holder(seed: &[u8; 32], group: [u8; 32], by: [u8; 32]) -> (SigningKey, craftworks_rules::clock::Holder) {
    let of = |what: &str| *blake3::hash(&[b"craftworks 2026-12-25 clock holder ", what.as_bytes(), seed].concat()).as_bytes();
    let key = SigningKey::from_bytes(&of("key"));
    let h = craftworks_rules::clock::Holder { group, key: key.verifying_key().to_bytes(), by, reveals: of("reveals") };
    (key, h)
}

/// A NEW clock's params: from now, every vote `seed`'s (`group`: its account; `by`: its witness key).
pub fn params(seed: &[u8; 32], group: [u8; 32], by: [u8; 32], reserve: [u8; 32], slot_ms: u32, beat: u32, term: u32) -> Result<C::Params> {
    let p = C::Params { start_ms: now_ms(), slot_ms, beat, term, keep: 64, seed: holder(seed, group, by).1.seat(C::VOTES as u8), reserve };
    C::Params::decode(&p.encode()).context("a clock no copy would take: its beat must divide its term and 1024")
}

/// SIGN the clock `p` with `seed`'s votes, for as long as this runs.
pub async fn run(code: &[u8], ws: &str, seed: [u8; 32], p: C::Params) -> Result<()> {
    let (key, me) = holder(&seed, p.seed.group, p.seed.by);
    if me.key != p.seed.key {
        bail!("this seed file is not the clock's");
    }
    let c = || container(code, p.encode());
    let id: [u8; 32] = c().key().id().as_bytes().try_into()?;
    let read = || async { get(ws, id).await.map(|b| b.and_then(|b| C::wire::decode(&b)).unwrap_or_default()) };
    println!("clock {} — a step every {} ms", id.map(|x| format!("{x:02x}")).concat(), p.beat as u64 * p.slot_ms as u64);
    let look = Duration::from_millis((p.beat as u64 * p.slot_ms as u64 / 4).clamp(100, 5000));
    let (mut said, mut last) = (String::new(), Instant::now());
    loop {
        let r: Result<()> = async {
            let s = read().await?;
            let Some(mut x) = craftworks_rules::clock::step(&p, &s, &me, now_ms()) else { return Ok(()) };
            x.sigs.push(C::Sig { key: me.key, sig: key.sign(&x.message()).to_bytes() });
            x.sigs.sort();
            let h = x.h;
            let s = C::merge(&p, &s, &C::State { open: vec![x], ..C::State::default() });
            let answer = put(ws, c(), C::wire::encode(&s)).await?.0;
            if answer != "ACCEPTED" {
                bail!("height {h}: {answer}");
            }
            // Its logs: this step's, and — a step or two into a new one — the one before's last.
            if s.height() == h {
                let now = C::log::Params::of(id, h);
                let before = C::log::Params::of(id, h.saturating_sub(2 * p.beat as u64).max(1));
                for lp in if before == now { vec![now] } else { vec![before, now] } {
                    let answer = put(ws, container(code, lp.encode()), C::log::record(&lp, &s).encode()).await?.0;
                    if answer != "ACCEPTED" {
                        bail!("height {h}: the log {}: {answer}", lp.index);
                    }
                }
            }
            if last.elapsed() > Duration::from_secs(600) {
                println!("height {h}");
                last = Instant::now();
            }
            said.clear();
            Ok(())
        }
        .await;
        if let Err(e) = r {
            let e = format!("{e:#}");
            if e != said {
                println!("{e}");
                said = e;
            }
        }
        tokio::time::sleep(look).await;
    }
}
