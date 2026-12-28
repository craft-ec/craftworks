//! HOLD contracts on a node: every id in a file GOT and SUBSCRIBED to, for as long as this runs. Since freenet 0.2.175 a
//! node lets go of contracts nobody subscribes to: past 8,192 of them, and past a limit on the time their updates take
//! (12-28: the publishing node let go of 2,232 in six minutes after its start). One subscribed to by a local client is
//! exempt from both (`ring/hosting/decision.rs`).
//!   hold <ws> <ids file: a line's first word an id, in hex or base58> [seconds between asks of all again, default 600]
//! The file is read again every minute: ids added to it are taken up, on connections of their own (one taken out stays
//! until a restart). What is not there is asked again every minute. A connection that closes is made again at once: ALL OF
//! ITS ids count as nobody's until then, and a sweep of the node (each minute) that finds them so lets go of as many items.
//! The first ten asks follow each other: what is read more is let go later. The second waits until every connection has
//! had its first. All connections together have at most `IN_FLIGHT` asks open: 62 of them with 32 each (28,000 ids) filled
//! the queue of a node that had just started, its refusals name no contract, and after two minutes not one was through.
use anyhow::{Context, Result};
use futures::{SinkExt, StreamExt};
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicUsize, Ordering::SeqCst};
use std::time::Duration;
use tokio::sync::{Semaphore, SemaphorePermit};
use tokio::time::Instant;
use tokio_tungstenite::tungstenite::Message;

const AT_ONCE: usize = 32;
/// The same over all connections. An ask that takes longer than `SLOW` (the node asks the network) gives its place away.
const IN_FLIGHT: usize = 256;
static PLACES: Semaphore = Semaphore::const_new(IN_FLIGHT);
const SLOW: Duration = Duration::from_secs(5);
/// Longer than this: not there, asked again.
const GIVEN_UP: Duration = Duration::from_secs(60);
/// Connections whose first ask of all isn't through yet.
static FIRST: AtomicUsize = AtomicUsize::new(0);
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
                    FIRST.fetch_add(1, SeqCst);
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
    let (mut said, mut first) = (String::new(), true);
    loop {
        // (Said once: a node that is stopped is tried every second.)
        let (t, e) = (Instant::now(), hold(n, &ws, &ids, every, &mut first).await.expect_err("it holds until it fails"));
        let why = format!("{e:#}");
        if said != why || t.elapsed().as_secs() > 60 {
            println!("client {n}: {why}; trying again every second");
        }
        said = why;
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
}

async fn hold(n: usize, ws: &str, ids: &[[u8; 32]], every: Duration, first: &mut bool) -> Result<std::convert::Infallible> {
    let (mut tx, mut rx) = tokio::time::timeout(Duration::from_secs(20), tokio_tungstenite::connect_async(ws)).await.context("connecting")?.context("connecting")?.0.split();
    let (mut r, mut stream, mut asks) = (wire::Reassembler::new(), 1u32, 0);
    let mut last: Option<usize> = None;
    let mut ask = ids.to_vec();
    let mut all_again = Instant::now() + every;
    loop {
        let (mut left, mut missing) = (ask.iter().peekable(), Vec::new());
        let mut out: HashMap<[u8; 32], (Instant, Option<SemaphorePermit>)> = HashMap::new();
        let t = Instant::now();
        loop {
            while out.len() < AT_ONCE && left.peek().is_some() {
                let place = if out.is_empty() { PLACES.acquire().await? } else if let Ok(p) = PLACES.try_acquire() { p } else { break };
                let Some(id) = left.next() else { break };
                stream += 1;
                for f in wire::frame_get(wire::contract_id(*id), true, stream).map_err(|e| anyhow::anyhow!(e))? {
                    tx.send(Message::Binary(f.into())).await?;
                }
                out.insert(*id, (Instant::now(), Some(place)));
            }
            if out.is_empty() {
                break;
            }
            if let Ok(m) = tokio::time::timeout(Duration::from_secs(1), rx.next()).await {
                if let Message::Binary(b) = m.context("closed")?? {
                    match wire::unframe(&mut r, &b) {
                        wire::Incoming::Got { id, .. } => { out.remove(&id); }
                        wire::Incoming::GetFailed { id, .. } => if out.remove(&id).is_some() { missing.push(id); },
                        _ => {}
                    }
                }
            }
            out.retain(|id, (since, place)| {
                if since.elapsed() > SLOW {
                    place.take();
                }
                let keep = since.elapsed() < GIVEN_UP;
                if !keep {
                    missing.push(*id);
                }
                keep
            });
        }
        if last != Some(missing.len()) {
            let named: Vec<String> = missing.iter().take(10).map(|i| hex::encode(&i[..8])).collect();
            println!("client {n}: {} of {} held, asked in {} s{}{}", ids.len() - missing.len(), ids.len(), t.elapsed().as_secs(), if named.is_empty() { "" } else { "; NOT THERE: " }, named.join(" "));
        }
        last = Some(missing.len());
        asks += 1;
        if std::mem::take(first) {
            FIRST.fetch_sub(1, SeqCst);
            while FIRST.load(SeqCst) > 0 && t.elapsed() < Duration::from_secs(120) {
                if let Ok(m) = tokio::time::timeout(Duration::from_millis(200), rx.next()).await {
                    m.context("closed")??;
                }
            }
        }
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
