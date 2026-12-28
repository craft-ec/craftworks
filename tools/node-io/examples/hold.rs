//! HOLD contracts on a node: every id in a file GOT and SUBSCRIBED to, for as long as this runs. Since freenet 0.2.175 a
//! node lets go of contracts nobody subscribes to: past 8,192 of them, and past a limit on the time their updates take
//! (12-28: the publishing node let go of 2,232 in six minutes after its start). One subscribed to by a local client is
//! exempt from both (`ring/hosting/decision.rs`).
//!   hold <ws> <ids file: a line's first word an id, in hex or base58> [seconds between asks of all again, default 600]
//! The file is read again every minute: ids added to it are taken up, on connections of their own (one taken out stays
//! until a restart). What is not there is asked again every minute. A connection that closes is made again at once: ALL OF
//! ITS ids count as nobody's until then, and a sweep of the node (each minute) that finds them so lets go of as many items.
//! The first ten asks follow each other: what is read more is let go later.
use anyhow::{Context, Result};
use futures::{SinkExt, StreamExt};
use std::collections::HashSet;
use std::time::Duration;
use tokio::time::Instant;
use tokio_tungstenite::tungstenite::Message;

const AT_ONCE: usize = 32;
/// Freenet's most for one client is 500 (`executor.rs` `MAX_SUBSCRIPTIONS_PER_CLIENT`, refused past it): a connection for
/// each this many.
const A_CLIENT: usize = 450;
const FIRST_ASKS: usize = 10;

#[tokio::main]
async fn main() -> Result<()> {
    let a: Vec<String> = std::env::args().collect();
    anyhow::ensure!(a.len() >= 3, "hold <ws> <ids file> [seconds between asks of all again]");
    let every = Duration::from_secs(a.get(3).map(|s| s.parse()).transpose()?.unwrap_or(600));
    let mut known = HashSet::new();
    let mut client = 0;
    loop {
        // (A file that can't be read now, being written: the ids known already stay held.)
        match std::fs::read_to_string(&a[2]) {
            Err(e) if known.is_empty() => return Err(e).context("the ids file"),
            Err(e) => println!("the ids file: {e}"),
            Ok(s) => {
                let new: Vec<[u8; 32]> = s.lines().filter_map(|l| id(l.split_whitespace().next()?)).filter(|i| known.insert(*i)).collect();
                anyhow::ensure!(!known.is_empty(), "no ids in {}", a[2]);
                for part in new.chunks(A_CLIENT) {
                    client += 1;
                    tokio::spawn(client_for(client, a[1].clone(), part.to_vec(), every));
                }
            }
        }
        tokio::time::sleep(Duration::from_secs(60)).await;
    }
}

/// An id in hex, or in base58 as a web address has it.
fn id(word: &str) -> Option<[u8; 32]> {
    hex::decode(word).ok().or_else(|| bs58::decode(word).into_vec().ok())?.try_into().ok()
}

async fn client_for(n: usize, ws: String, ids: Vec<[u8; 32]>, every: Duration) {
    let mut said = String::new();
    loop {
        // (Said once: a node that is stopped is tried every second.)
        let (t, e) = (Instant::now(), hold(n, &ws, &ids, every).await.expect_err("it holds until it fails"));
        let why = format!("{e:#}");
        if said != why || t.elapsed().as_secs() > 60 {
            println!("client {n}: {why}; trying again every second");
        }
        said = why;
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
}

async fn hold(n: usize, ws: &str, ids: &[[u8; 32]], every: Duration) -> Result<std::convert::Infallible> {
    let (mut tx, mut rx) = tokio::time::timeout(Duration::from_secs(20), tokio_tungstenite::connect_async(ws)).await.context("connecting")?.context("connecting")?.0.split();
    let (mut r, mut stream, mut asks) = (wire::Reassembler::new(), 1u32, 0);
    let mut last: Option<usize> = None;
    let mut ask = ids.to_vec();
    let mut all_again = Instant::now() + every;
    loop {
        let (mut left, mut out, mut missing) = (ask.iter(), HashSet::new(), Vec::new());
        let t = Instant::now();
        loop {
            while out.len() < AT_ONCE {
                let Some(id) = left.next() else { break };
                stream += 1;
                for f in wire::frame_get(wire::contract_id(*id), true, stream).map_err(|e| anyhow::anyhow!(e))? {
                    tx.send(Message::Binary(f.into())).await?;
                }
                out.insert(*id);
            }
            if out.is_empty() {
                break;
            }
            match tokio::time::timeout(Duration::from_secs(90), rx.next()).await {
                Err(_) => missing.extend(out.drain()),
                Ok(None) => anyhow::bail!("closed"),
                Ok(Some(m)) => if let Message::Binary(b) = m? {
                    match wire::unframe(&mut r, &b) {
                        wire::Incoming::Got { id, .. } => { out.remove(&id); }
                        wire::Incoming::GetFailed { id, .. } => if out.remove(&id) { missing.push(id); },
                        _ => {}
                    }
                },
            }
        }
        if last != Some(missing.len()) {
            let named: Vec<String> = missing.iter().take(10).map(|i| hex::encode(&i[..8])).collect();
            println!("client {n}: {} of {} held, asked in {} s{}{}", ids.len() - missing.len(), ids.len(), t.elapsed().as_secs(), if named.is_empty() { "" } else { "; NOT THERE: " }, named.join(" "));
        }
        last = Some(missing.len());
        asks += 1;
        if asks < FIRST_ASKS {
            ask = ids.to_vec();
            continue;
        }
        // (Kept open and read: the subscriptions are this connection's.)
        let until = if missing.is_empty() { all_again } else { all_again.min(Instant::now() + Duration::from_secs(60)) };
        while let Ok(m) = tokio::time::timeout_at(until, rx.next()).await {
            m.context("closed")??;
        }
        if Instant::now() >= all_again {
            all_again = Instant::now() + every;
            ask = ids.to_vec();
        } else {
            ask = missing;
        }
    }
}
