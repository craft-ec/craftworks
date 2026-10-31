//! UNREGISTER a delegate, then REGISTER the same code again (a TEST node): what its secrets are after — read with
//! `node_trace` before and after (10-30: an earlier build unregistered by a page is registered again from the archive
//! when an account it holds logs in; this checks the node gives it back the secrets it had).
//!   cargo run --example reregister -- <ws url> <delegate.wasm> [--only-unregister]
use futures::{SinkExt, StreamExt};
use std::time::Duration;
use tokio_tungstenite::tungstenite::Message;

async fn one(ws: &str, frames: Vec<Vec<u8>>, what: &str) -> anyhow::Result<()> {
    let (mut tx, mut rx) = tokio_tungstenite::connect_async(ws).await?.0.split();
    for f in frames {
        tx.send(Message::Binary(f.into())).await?;
    }
    let mut r = wire::Reassembler::new();
    let deadline = tokio::time::Instant::now() + Duration::from_secs(180);
    loop {
        let Ok(Some(Ok(Message::Binary(b)))) = tokio::time::timeout_at(deadline, rx.next()).await else {
            anyhow::bail!("{what}: no answer within 180 s");
        };
        match wire::unframe(&mut r, &b) {
            wire::Incoming::Partial => continue,
            other => {
                println!("{what}: {other:?}");
                return Ok(());
            }
        }
    }
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let a: Vec<String> = std::env::args().collect();
    let (ws, wasm) = (a.get(1).ok_or(anyhow::anyhow!("ws url"))?, std::fs::read(a.get(2).ok_or(anyhow::anyhow!("wasm"))?)?);
    let (d, key) = wire::delegate_from_code(&wasm);
    one(ws, wire::frame_unregister_delegate(key, 1).map_err(|e| anyhow::anyhow!(e))?, "unregister").await?;
    // (`--only-unregister`: left unregistered — what an ask of it then answers.)
    if a.get(3).map(String::as_str) != Some("--only-unregister") {
        one(ws, wire::frame_register_delegate(d, 2).map_err(|e| anyhow::anyhow!(e))?, "register").await?;
    }
    Ok(())
}
