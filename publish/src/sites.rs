//! SITES: signed by the node's signer and published, read back, followed, or carried from one node to another.
use super::*;

pub(crate) async fn follow(ws: &str, sites: &[String]) -> Result<()> {
    use futures::{SinkExt, StreamExt};
    let (mut tx, mut rx) = tokio_tungstenite::connect_async(ws).await.context("connecting")?.0.split();
    let mut r = wire::Reassembler::new();
    for (i, site) in sites.iter().enumerate() {
        let id: [u8; 32] = *ContractInstanceId::from_base58(site).map_err(|e| anyhow::anyhow!("{site}: not a site id: {e}"))?;
        let t = Instant::now();
        for f in wire::frame_get(wire::contract_id(id), true, i as u32 + 2).map_err(|e| anyhow::anyhow!(e))? {
            tx.send(Message::Binary(f.into())).await?;
        }
        let said = loop {
            match tokio::time::timeout(Duration::from_secs(120), rx.next()).await {
                Err(_) => break "no answer in 120 s".to_string(),
                Ok(None) => bail!("the node closed the connection"),
                Ok(Some(Err(e))) => bail!("the connection: {e}"),
                Ok(Some(Ok(Message::Binary(b)))) => match wire::unframe(&mut r, &b) {
                    wire::Incoming::Got { state, .. } => break format!("got {} B", state.len()),
                    wire::Incoming::GetFailed { why, .. } => break format!("get failed: {why:?}"),
                    _ => {}
                },
                Ok(Some(Ok(_))) => {}
            }
        };
        println!("follow {site}: {said} in {} ms", t.elapsed().as_millis());
    }
    Ok(())
}

/// Waits until the node at `ws` answers a GET of `site` with a state that carries `web`, the version just published:
/// asked every 5 s, for 5 minutes. Only GETs are sent.
pub(crate) async fn holds(ws: &str, site: &str, web: &[u8]) -> Result<()> {
    use futures::{SinkExt, StreamExt};
    const LIMIT: Duration = Duration::from_secs(300);
    let id: [u8; 32] = *ContractInstanceId::from_base58(site).map_err(|e| anyhow::anyhow!("{site}: not a site id: {e}"))?;
    let (mut tx, mut rx) = tokio_tungstenite::connect_async(ws).await.with_context(|| format!("connecting to {ws}"))?.0.split();
    let mut r = wire::Reassembler::new();
    let t = Instant::now();
    for stream in 2u32.. {
        for f in wire::frame_get(wire::contract_id(id), false, stream).map_err(|e| anyhow::anyhow!(e))? {
            tx.send(Message::Binary(f.into())).await?;
        }
        let said = loop {
            match tokio::time::timeout(Duration::from_secs(60), rx.next()).await {
                Err(_) => break "no answer in 60 s".to_string(),
                Ok(None) => bail!("{ws} closed the connection"),
                Ok(Some(Err(e))) => bail!("{ws}: {e}"),
                Ok(Some(Ok(Message::Binary(b)))) => match wire::unframe(&mut r, &b) {
                    wire::Incoming::Got { state, .. } if state.windows(web.len()).any(|w| w == web) => {
                        println!("site {site}: {ws} has this version ({} ms)", t.elapsed().as_millis());
                        return Ok(());
                    }
                    wire::Incoming::Got { .. } => break "another version".to_string(),
                    wire::Incoming::GetFailed { why, .. } => break format!("get failed: {why:?}"),
                    _ => {}
                },
                Ok(Some(Ok(_))) => {}
            }
        };
        if t.elapsed() > LIMIT {
            bail!("site {site}: {ws} does not have this version after {} s: {said}", t.elapsed().as_secs());
        }
        tokio::time::sleep(Duration::from_secs(5)).await;
    }
    unreachable!("the asks never run out")
}

pub(crate) async fn relay(from: &str, to: &str, sites: &[String]) -> Result<()> {
    use freenet_stdlib::client_api::{ClientRequest, ContractRequest, ContractResponse, HostResponse};
    use futures::{SinkExt, StreamExt};
    let (mut ftx, mut frx) = tokio_tungstenite::connect_async(from).await.context("connecting to the source")?.0.split();
    for (i, site) in sites.iter().enumerate() {
        let key = ContractInstanceId::from_base58(site).map_err(|e| anyhow::anyhow!("{site}: not a site id: {e}"))?;
        let req = ClientRequest::ContractOp(ContractRequest::Get { key, return_contract_code: true, subscribe: false, blocking_subscribe: false });
        ftx.send(Message::Binary(bincode::serialize(&req)?.into())).await?;
        let mut r = wire::Reassembler::new();
        let (contract, state) = loop {
            let m = tokio::time::timeout(Duration::from_secs(120), frx.next()).await.context("the source did not answer in 120 s")?;
            let Some(Ok(Message::Binary(b))) = m else { continue };
            let resp = match wire::Reassembler::decode(&b) {
                Ok(HostResponse::StreamChunk { stream_id, index, total, data }) => match r.chunk(stream_id, index, total, data.to_vec()) {
                    Ok(Some(whole)) => wire::Reassembler::decode(&whole).map_err(|e| anyhow::anyhow!("{e:?}"))?,
                    Ok(None) => continue,
                    Err(e) => bail!("a broken stream from the source: {e:?}"),
                },
                Ok(x) => x,
                Err(e) => bail!("the source said: {e:?}"),
            };
            if let HostResponse::ContractResponse(ContractResponse::GetResponse { contract: Some(c), state, .. }) = resp {
                break (c, state);
            }
        };
        let bytes = state.as_ref().len();
        // (Opened for this PUT: never left unread while the source is.)
        let (mut ttx, mut trx) = tokio_tungstenite::connect_async(to).await.context("connecting to the target")?.0.split();
        for f in wire::frame_put(contract, state, i as u32 + 2).map_err(|e| anyhow::anyhow!(e))? {
            ttx.send(Message::Binary(f.into())).await?;
        }
        let mut r = wire::Reassembler::new();
        let said = loop {
            match tokio::time::timeout(Duration::from_secs(120), trx.next()).await {
                Err(_) => break "no answer in 120 s".to_string(),
                Ok(None) => bail!("the target closed the connection"),
                Ok(Some(Err(e))) => bail!("the target: {e}"),
                Ok(Some(Ok(Message::Binary(b)))) => match wire::unframe(&mut r, &b) {
                    wire::Incoming::Ack(wire::AckKind::Put(_)) => break "taken".to_string(),
                    wire::Incoming::PutFailed { said, .. } | wire::Incoming::PutFailedByText { said, .. } => break format!("refused: {said}"),
                    _ => {}
                },
                Ok(Some(Ok(_))) => {}
            }
        };
        println!("relay {site}: {bytes} B, {said}");
    }
    Ok(())
}

pub(crate) struct Driver {
    pub(crate) sock: probe::live::Sock,
    pub(crate) io: PageIo,
    pub(crate) t0: Instant,
}

impl Driver {
    /// THE NODE's SIGNER, on a connection of its own, answering as the identity it holds. Opened again for each site it
    /// signs, never kept through the work between: a connection nobody reads answers no pings, and freenet 1.0.0 closes it
    /// after 5 minutes (12-28: the pieces' check took longer on a slow link, and the signing after it failed).
    pub(crate) async fn signer(ws: &str, io: PageIo, t0: Instant) -> Result<Driver> {
        // Within SIGNER_WAIT_S (60 s by default; a loaded node answers slower).
        let wait = std::env::var("SIGNER_WAIT_S").ok().and_then(|s| s.parse().ok()).unwrap_or(60);
        let (sock, _) = tokio_tungstenite::connect_async(ws).await.context("connecting")?;
        let mut d = Driver { sock, io, t0 };
        // (A signer that HOLDS NO KEY answers at once — `begin`'s NeedsKey — and nothing more comes: said as such, never
        // waited out as "not within 60s". 12-12, fz: its signer was never provisioned; two publishes timed out on it.)
        d.drive("the signer", Duration::from_secs(wait), |io| io.needs_key() || (io.provisioned() && io.register_params_known())).await?;
        if d.io.needs_key() {
            bail!("the node's signer holds no publishing key (never provisioned on this node): a private test node is provisioned once with PUBLISH_KEY_SEED, the seed its other nodes' site was made from");
        }
        Ok(d)
    }

    pub(crate) async fn drive(&mut self, what: &str, budget: Duration, mut done: impl FnMut(&PageIo) -> bool) -> Result<()> {
        let start = Instant::now();
        loop {
            for f in self.io.take_frames() {
                self.sock.send(Message::Binary(f.into())).await.context("send")?;
            }
            let _ = self.io.take_replies();
            if done(&self.io) {
                return Ok(());
            }
            if start.elapsed() > budget {
                bail!("{what}: not within {budget:?} (unusable: {:?})", self.io.unusable());
            }
            if let Some(b) = next_frame(&mut self.sock, &mut self.io, self.t0).await? {
                self.io.inbound(&b, Ms(now_ms(self.t0)));
            }
        }
    }

    pub(crate) async fn publish(&mut self, app: &str, site_code: &[u8], web: Vec<u8>) -> Result<u64> {
        let t = Instant::now();
        self.io.publish_site(app, site_code, web, Ms(now_ms(self.t0))).map_err(|e| anyhow::anyhow!("{app}: {e}"))?;
        self.drive(app, Duration::from_secs(120), |io| !matches!(io.publication(app), Some(Publication::Publishing { .. }) | None)).await?;
        match self.io.publication(app) {
            Some(Publication::Published { version }) => {
                println!("site {app}: published version {version} in {} ms", t.elapsed().as_millis());
                Ok(version)
            }
            other => bail!("site {app} ended {other:?}"),
        }
    }
}
