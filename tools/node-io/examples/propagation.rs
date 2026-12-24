//! DOES A WRITE REACH THE OTHER NODE? A freenet version's check on private nodes, apart from the app.
//!   propagation delegate <put-delegate.wasm> <maker ws> <other ws> <ids file>
//!       pieces PUT by a DELEGATE on the maker: read by the maker's own client at once (freenet #6409), then by the
//!       other node's; a bag the delegate PUTs again, followed on the other node.
//!   propagation follow …
//!       the same, the delegate subscribing to each contract it put.
//!   propagation client <count> <maker ws> <other ws> <ids file>
//!       the same by a CLIENT's PUT (`count` pieces, 8 at a time), and a followed bag changed on the maker.
//!   propagation unasked | followed <put-delegate.wasm> <maker ws> <ids file> <count>
//!       pieces PUT by a delegate (followed: it then subscribes to each), read by nobody.
//!   propagation read <ws> <ids file>
//!       every id in the file, on this node alone (the maker stopped: does anyone else HOLD them?).
//! Piece sizes in turn 1 KiB, 40 KiB, 200 KiB (the last streamed). Run from the repo root (contracts/*.wasm).
use anyhow::{bail, Context, Result};
use craftworks_bag_contract as bag;
use freenet_stdlib::prelude::Parameters;
use futures::{SinkExt, StreamExt};
use std::time::{Duration, Instant};
use tokio_tungstenite::tungstenite::Message;

const SIZES: [usize; 3] = [1024, 40 * 1024, 200 * 1024];

fn random<const N: usize>() -> [u8; N] {
    let mut b = [0; N];
    getrandom::getrandom(&mut b).expect("randomness");
    b
}

/// A piece never seen before: its params and state (contracts-src/piece: `LIVE ‖ burn hash ‖ payload`).
fn piece(size: usize) -> (Vec<u8>, Vec<u8>) {
    let mut payload = vec![0; size];
    getrandom::getrandom(&mut payload).expect("randomness");
    (random::<32>().to_vec(), [&[2u8][..], &[0; 32], &payload].concat())
}

fn id_of(code: &[u8], params: &[u8]) -> [u8; 32] {
    **node_io::container(code, params.to_vec()).key().id()
}

/// Asked until `want` holds of the state, at most `secs`: how long that took, and the asks.
async fn until(ws: &str, id: [u8; 32], secs: u64, want: impl Fn(&[u8]) -> bool) -> Result<Option<(u128, u32)>> {
    let t = Instant::now();
    let mut asks = 0;
    while t.elapsed() < Duration::from_secs(secs) {
        asks += 1;
        if node_io::get(ws, id).await?.is_some_and(|s| want(&s)) {
            return Ok(Some((t.elapsed().as_millis(), asks)));
        }
        tokio::time::sleep(Duration::from_millis(500)).await;
    }
    Ok(None)
}

struct Delegate {
    ws: String,
    wasm: Vec<u8>,
    /// Asked to subscribe to what it put.
    follow: bool,
}

impl Delegate {
    /// Register it (again is the same), hand it one PUT, and the node's answer to it.
    async fn put(&self, code: &[u8], params: &[u8], state: &[u8]) -> Result<String> {
        let (container, key) = wire::delegate_from_code(&self.wasm);
        let (mut tx, mut rx) = tokio_tungstenite::connect_async(&self.ws).await.context("connecting")?.0.split();
        let len = |b: &[u8]| (b.len() as u32).to_le_bytes();
        let msg = [&[u8::from(self.follow)][..], &len(code), code, &len(params), params, state].concat();
        let frames = [
            wire::frame_register_delegate(container, 1),
            wire::frame_delegate_op(&key, &Parameters::from(vec![]), msg, 2),
        ];
        for f in frames {
            for b in f.map_err(|e| anyhow::anyhow!(e))? {
                tx.send(Message::Binary(b.into())).await?;
            }
        }
        let id = id_of(code, params);
        let mut r = wire::Reassembler::new();
        let deadline = tokio::time::Instant::now() + Duration::from_secs(60);
        loop {
            let Ok(Some(Ok(m))) = tokio::time::timeout_at(deadline, rx.next()).await else { bail!("the delegate did not answer in 60 s") };
            let Message::Binary(b) = m else { continue };
            match wire::unframe(&mut r, &b) {
                wire::Incoming::EngineBytes { msgs: list, .. } => {
                    if let Some(said) = list.iter().find_map(|m| m.strip_prefix(&id[..])) {
                        return Ok(String::from_utf8_lossy(said).into());
                    }
                }
                wire::Incoming::Refused(why) => bail!("refused: {why:?}"),
                _ => {}
            }
        }
    }
}

enum Writer {
    Delegate(Delegate),
    Client(String),
}

impl Writer {
    async fn put(&self, code: &[u8], params: &[u8], state: &[u8]) -> Result<String> {
        match self {
            Writer::Delegate(d) => d.put(code, params, state).await,
            Writer::Client(ws) => Ok(match node_io::put(ws, node_io::container(code, params.to_vec()), state.to_vec()).await?.0 {
                s if s == "ACCEPTED" => "ok".into(),
                s => s,
            }),
        }
    }
}

fn middle(mut v: Vec<u128>) -> String {
    v.sort();
    match v.len() {
        0 => "none".into(),
        n => format!("median {} ms, worst {} ms", v[n / 2], v[n - 1]),
    }
}

async fn run(w: &Writer, count: usize, maker: &str, other: &str, ids: &str) -> Result<bool> {
    let code = std::fs::read("contracts/piece.wasm")?;
    let bag_code = std::fs::read("contracts/bag.wasm")?;
    // 1. PIECES: put, read at once by the maker's own client, then by the other node.
    // (A delegate's one at a time: asked by eight connections at once, one's answer never came, on 0.2.146 and the fix alike.)
    let at_once = if matches!(w, Writer::Delegate(_)) { 1 } else { 8 };
    let results: Vec<Result<_>> = futures::stream::iter(0..count)
        .map(|n| {
            let code = &code;
            async move {
                let (params, state) = piece(SIZES[n % 3]);
                let id = id_of(code, &params);
                let said = w.put(code, &params, &state).await?;
                let own_first = node_io::get(maker, id).await?.is_some_and(|s| s == state);
                let own = if own_first { Some((0, 1)) } else { until(maker, id, 3, |s| s == state).await? };
                let theirs = until(other, id, 30, |s| s == state).await?;
                Ok((SIZES[n % 3], id, said, own_first, own.is_some(), theirs))
            }
        })
        .buffer_unordered(at_once)
        .collect()
        .await;
    let rows = results.into_iter().collect::<Result<Vec<_>>>()?;
    std::fs::write(ids, rows.iter().map(|r| hex::encode(r.1) + "\n").collect::<String>())?;
    let mut good = true;
    for size in SIZES {
        let of: Vec<_> = rows.iter().filter(|r| r.0 == size).collect();
        let n = of.len();
        let ok = of.iter().filter(|r| r.2 == "ok").count();
        let first = of.iter().filter(|r| r.3).count();
        let own = of.iter().filter(|r| r.4).count();
        let times: Vec<u128> = of.iter().filter_map(|r| r.5.map(|t| t.0)).collect();
        good &= ok == n && first == n && times.len() == n;
        println!("pieces of {:>3} KiB: accepted {ok}/{n}; read by the maker's client at once {first}/{n}, within 3 s {own}/{n}; by the other node {}/{n} ({})", size / 1024, times.len(), middle(times.clone()));
    }
    if let Some(r) = rows.iter().find(|r| r.2 != "ok") {
        println!("  first refusal: {}", r.2);
    }
    // 2. A BAG followed on the other node, changed on the maker ten times: each change seen there.
    let params = random::<32>().to_vec();
    let id = id_of(&bag_code, &params);
    let item = |n: u8| bag::grind(&params, &[&random::<16>()[..], &[n]].concat());
    let count_of = |s: &[u8]| s.get(4..6).map_or(0, |b| u16::from_le_bytes([b[0], b[1]]));
    let one = |i: Vec<u8>| bag::encode(&params, &[i]);
    let said = w.put(&bag_code, &params, &one(item(0))).await?;
    println!("bag: first PUT {said}");
    let first = until(other, id, 30, |s| count_of(s) >= 1).await?;
    if first.is_none() {
        println!("bag: never read on the other node");
        return Ok(false);
    }
    let (mut tx, mut rx) = tokio_tungstenite::connect_async(other).await?.0.split();
    for f in wire::frame_get(wire::contract_id(id), true, 9).map_err(|e| anyhow::anyhow!(e))? {
        tx.send(Message::Binary(f.into())).await?;
    }
    // (Kept read, so the follow stays open.)
    let follow = tokio::spawn(async move { while let Some(Ok(_)) = rx.next().await {} });
    tokio::time::sleep(Duration::from_secs(3)).await;
    let mut seen = Vec::new();
    for n in 1..=10u8 {
        let said = w.put(&bag_code, &params, &one(item(n))).await?;
        if said != "ok" {
            println!("bag: change {n} answered {said}");
        }
        match until(other, id, 30, |s| count_of(s) > n as u16).await? {
            Some((ms, _)) => seen.push(ms),
            None => println!("bag: change {n} not on the other node in 30 s"),
        }
    }
    follow.abort();
    good &= seen.len() == 10;
    println!("bag: changes seen on the other node {}/10 ({})", seen.len(), middle(seen));
    Ok(good)
}

#[tokio::main]
async fn main() -> Result<()> {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let a: Vec<&str> = a.iter().map(String::as_str).collect();
    let good = match a[..] {
        [kind @ ("delegate" | "follow"), wasm, maker, other, ids] => {
            let d = Delegate { ws: maker.into(), wasm: std::fs::read(wasm)?, follow: kind == "follow" };
            run(&Writer::Delegate(d), 12, maker, other, ids).await?
        }
        ["client", count, maker, other, ids] => run(&Writer::Client(maker.into()), count.parse()?, maker, other, ids).await?,
        [kind @ ("unasked" | "followed"), wasm, maker, ids, count] => {
            let d = Delegate { ws: maker.into(), wasm: std::fs::read(wasm)?, follow: kind == "followed" };
            let count: usize = count.parse()?;
            let code = std::fs::read("contracts/piece.wasm")?;
            let (mut list, mut ok) = (String::new(), 0);
            for n in 0..count {
                let (params, state) = piece(SIZES[n % if count > 12 { 1 } else { 3 }]);
                ok += usize::from(d.put(&code, &params, &state).await? == "ok");
                list += &(hex::encode(id_of(&code, &params)) + "\n");
            }
            std::fs::write(ids, list)?;
            println!("accepted {ok}/{count}");
            ok == count
        }
        ["read", ws, ids] => {
            let list = std::fs::read_to_string(ids)?;
            let ids: Vec<&str> = list.lines().collect();
            let mut found = 0;
            for id in &ids {
                let b: [u8; 32] = hex::decode(id)?.try_into().map_err(|_| anyhow::anyhow!("32 bytes"))?;
                found += usize::from(node_io::get(ws, b).await?.is_some());
            }
            println!("read: {found}/{}", ids.len());
            found == ids.len()
        }
        _ => bail!("propagation delegate | follow | client | unasked | followed | read (see the top of the file)"),
    };
    println!("RESULT {}", if good { "PASS" } else { "FAIL" });
    Ok(())
}
