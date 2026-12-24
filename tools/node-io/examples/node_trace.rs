//! THE NODE's DEBUG TRACE, read with no page (the identity's `UpkeepTrace`, answered to a local client): every request,
//! answer and decision of its delegate, oldest first.   cargo run --example node_trace -- <ws url> <identity.wasm>
use futures::{SinkExt, StreamExt};
use std::time::Duration;
use tokio_tungstenite::tungstenite::Message;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let a: Vec<String> = std::env::args().collect();
    let (ws, wasm) = (a.get(1).ok_or(anyhow::anyhow!("the node's ws url"))?, std::fs::read(a.get(2).ok_or(anyhow::anyhow!("the identity build's wasm"))?)?);
    let (_, key) = wire::delegate_from_code(&wasm);
    eprintln!("delegate {key}");
    let params = freenet_stdlib::prelude::Parameters::from(Vec::new());
    let payload = craftworks_identity::encode_request(1, &craftworks_identity::Request::UpkeepTrace);
    let (mut tx, mut rx) = tokio_tungstenite::connect_async(ws.as_str()).await?.0.split();
    for f in wire::frame_delegate_op(&key, &params, payload, 3).map_err(|e| anyhow::anyhow!(e))? {
        tx.send(Message::Binary(f.into())).await?;
    }
    let mut r = wire::Reassembler::new();
    let deadline = tokio::time::Instant::now() + Duration::from_secs(30);
    loop {
        let Ok(Some(Ok(Message::Binary(b)))) = tokio::time::timeout_at(deadline, rx.next()).await else {
            anyhow::bail!("no trace answered within 30 s");
        };
        let got = wire::unframe(&mut r, &b);
        if let wire::Incoming::DelegateMissing { .. } = got {
            anyhow::bail!("the node does not hold this build: {got:?}");
        }
        if let wire::Incoming::EngineBytes { msgs: list, .. } = got {
            for m in list {
                match craftworks_identity::decode_answer(&m) {
                    Some((_, craftworks_identity::Answer::Trace { lines })) => {
                        for l in lines {
                            println!("{l}");
                        }
                        return Ok(());
                    }
                    Some((_, other)) => anyhow::bail!("answered {other:?}"),
                    None => {}
                }
            }
        }
    }
}
