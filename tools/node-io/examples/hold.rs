//! HOLD contracts on a node: every id in a file GOT and SUBSCRIBED to by one client, for as long as this runs (a
//! prototype, 12-24). Since freenet 0.2.175 a node keeps at most 8,192 contracts nobody subscribes to; a subscribed one
//! is never let go by that bound (`ring/hosting/decision.rs`, Tier 2).
//!   hold <ws> <ids file: one hex id a line> [seconds between asks of all again, default 600] [read: only read again, never subscribed to]
use anyhow::{Context, Result};
use futures::{SinkExt, StreamExt};
use std::collections::HashSet;
use std::time::Duration;
use tokio_tungstenite::tungstenite::Message;

const AT_ONCE: usize = 32;
/// Freenet's most for one client is 500 (`executor.rs` `MAX_SUBSCRIPTIONS_PER_CLIENT`, refused past it): a connection for
/// each this many.
const A_CLIENT: usize = 450;

#[tokio::main]
async fn main() -> Result<()> {
    let a: Vec<String> = std::env::args().collect();
    let ids: Vec<[u8; 32]> = std::fs::read_to_string(&a[2])?.lines().filter_map(|l| hex::decode(l.split_whitespace().next()?).ok()?.try_into().ok()).collect();
    let every = Duration::from_secs(a.get(3).map(|s| s.parse()).transpose()?.unwrap_or(600));
    let subscribe = a.get(4).map(String::as_str) != Some("read");
    let mut clients = tokio::task::JoinSet::new();
    for part in ids.chunks(A_CLIENT) {
        clients.spawn(hold(a[1].clone(), part.to_vec(), every, subscribe));
    }
    clients.join_next().await.context("no ids")??
}

async fn hold(ws: String, ids: Vec<[u8; 32]>, every: Duration, subscribe: bool) -> Result<()> {
    let (mut tx, mut rx) = tokio_tungstenite::connect_async(&ws).await.context("connecting")?.0.split();
    loop {
        let (mut r, mut left, mut out, mut held, mut gone) = (wire::Reassembler::new(), ids.iter(), HashSet::new(), 0, 0);
        let t = tokio::time::Instant::now();
        let mut stream = 1u32;
        loop {
            while out.len() < AT_ONCE {
                let Some(id) = left.next() else { break };
                stream += 1;
                for f in wire::frame_get(wire::contract_id(*id), subscribe, stream).map_err(|e| anyhow::anyhow!(e))? {
                    tx.send(Message::Binary(f.into())).await?;
                }
                out.insert(*id);
            }
            if out.is_empty() {
                break;
            }
            match tokio::time::timeout(Duration::from_secs(90), rx.next()).await {
                Err(_) => { gone += out.len(); out.clear(); }
                Ok(None) => anyhow::bail!("closed"),
                Ok(Some(m)) => if let Message::Binary(b) = m? {
                    match wire::unframe(&mut r, &b) {
                        wire::Incoming::Got { id, .. } => if out.remove(&id) { held += 1; },
                        wire::Incoming::GetFailed { id, .. } => if out.remove(&id) { gone += 1; },
                        _ => {}
                    }
                },
            }
        }
        println!("{} ids: {held} held, {gone} not there, asked in {} s", ids.len(), t.elapsed().as_secs());
        // (Kept open and read: the subscriptions are this connection's.)
        let until = tokio::time::Instant::now() + every;
        while let Ok(m) = tokio::time::timeout_at(until, rx.next()).await {
            m.context("closed")??;
        }
    }
}
