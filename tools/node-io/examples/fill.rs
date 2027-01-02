//! FILL a private node with contracts nobody follows, to its limit (freenet 1.0.0: 8,192 of them; the next one in puts
//! another out): `count` small web containers, each its own, PUT without a subscription. Never against a real node.
//!   fill <ws> <contracts/webapp.wasm> <count> <a word that makes this fill's contracts its own>
use anyhow::{bail, Result};
use freenet_stdlib::prelude::*;
use futures::{SinkExt, StreamExt};
use tokio_tungstenite::tungstenite::Message;

const AT_ONCE: usize = 64;

#[tokio::main]
async fn main() -> Result<()> {
    let a: Vec<String> = std::env::args().collect();
    let (ws, code, count, word) = (&a[1], std::fs::read(&a[2])?, a[3].parse::<usize>()?, &a[4]);
    if ![":17691/", ":17692/", ":17693/", ":17694/"].iter().any(|p| ws.contains(p)) {
        bail!("a private test node only (17691 to 17694)");
    }
    let (mut tx, mut rx) = tokio_tungstenite::connect_async(ws).await?.0.split();
    let (mut r, mut sent, mut took, mut refused) = (wire::Reassembler::new(), 0, 0, 0);
    while took + refused < count {
        while sent < count && sent - took - refused < AT_ONCE {
            let state = wire::webapp::piece_container(format!("{word} {sent}").as_bytes()).map_err(|e| anyhow::anyhow!(e))?;
            let contract = ContractContainer::from(ContractWasmAPIVersion::V1(WrappedContract::new(
                std::sync::Arc::new(ContractCode::from(code.clone())),
                Parameters::from(wire::webapp::params(&state).to_vec()),
            )));
            sent += 1;
            for f in wire::frame_put(contract, WrappedState::new(state), sent as u32).map_err(|e| anyhow::anyhow!(e))? {
                tx.send(Message::Binary(f.into())).await?;
            }
        }
        match tokio::time::timeout(std::time::Duration::from_secs(90), rx.next()).await {
            Ok(Some(Ok(Message::Binary(b)))) => match wire::unframe(&mut r, &b) {
                wire::Incoming::Ack(wire::AckKind::Put(_)) => took += 1,
                wire::Incoming::PutFailed { .. } | wire::Incoming::PutFailedByText { .. } | wire::Incoming::Refused(_) => refused += 1,
                _ => {}
            },
            Ok(Some(Ok(_))) => {}
            _ => bail!("silent or closed after {took} taken, {refused} refused"),
        }
    }
    println!("{took} taken, {refused} refused");
    Ok(())
}
