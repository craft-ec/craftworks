//! PUBLISH the Craftworks app on freenet, through a node's signer (the identity it already holds, or, for a rehearsal on a
//! private node, a key given by seed).
//!
//! What goes up:
//! - every PACKAGE as a PIECE SET: k data + 8 parity pieces (the SDK's `pieces::cut`), each its own immutable web
//!   container (served at `/v1/contract/web/<address>/piece`); any k rebuild it. The manifest names each piece by
//!   address and sha256, and the package by its own sha256. The loader races them: the first k to arrive win;
//! - the LOADER as its own SITE `loader` (loader.js, trace.js, and the SDK's racing parts): signed, versioned;
//! - the APP as its SITE `craftworks` (the wrapper's index.html + boot.js, and manifest.json: its layout — what fills
//!   the header and footer — its pages, and its packages).
//!
//! Sites go through page-io's one site publication (`publish_site`: read, sign the next version, PUT, read back).
//!
//! usage: publish-craftworks <ws_url> <craftworks_root>
//!   env PUBLISH_KEY_SEED=<text>  rehearsal only: provision the node's signer with a key from this seed
use anyhow::{bail, Context, Result};
use freenet_stdlib::prelude::*;
use futures::SinkExt;
use page::server::{Server, SignerFacts};
use page::{Ms, Page, Publication, PutPath};
use page_io::{Artefacts, PageIo};
use probe::live::{next_frame, now_ms};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use tokio_tungstenite::tungstenite::Message;

/// A delegate build as the page addresses it: `<key>:<code hash>`, both base58.
fn delegate_id(wasm: &[u8]) -> String {
    let (_, key) = wire::delegate_from_code(wasm);
    format!("{}:{}", key.encode(), key.code_hash().encode())
}

fn read(p: &Path) -> Result<Vec<u8>> {
    std::fs::read(p).with_context(|| format!("reading {}", p.display()))
}

/// THE PACKAGES' OWN CODE without its comments (tools/strip-comments.mjs; 12-25: 350 KB of a first load's gzipped code
/// were comments), written beside the built files: where each file of `packages/` is read from when it is cut. Each keeps
/// its lines, so a fault a page reports still names the line in this repo. What others wrote (vendor/) goes as it is.
fn without_comments(app: &Path, files: &[PathBuf]) -> Result<std::collections::HashMap<PathBuf, PathBuf>> {
    let out = app.join("packages/build/stripped");
    let done = std::process::Command::new("node").arg(app.join("tools/strip-comments.mjs")).arg(&out).args(files).status().context("node tools/strip-comments.mjs")?;
    if !done.success() {
        bail!("the packages' comments could not be taken out (tools/strip-comments.mjs, above)");
    }
    files.iter().map(|f| Ok((f.clone(), out.join(f.file_name().context("a package file name")?)))).collect()
}

fn sha256_hex(b: &[u8]) -> String {
    use sha2::Digest;
    core_types::hex::encode(&sha2::Sha256::digest(b))
}

/// PARITY for every package: m = 8, whatever its size (the owner's). A package is cut into k data pieces of at most
/// PAYLOAD bytes plus M parity pieces; any k of them rebuild it. A package smaller than one piece is k = 1: its 9
/// pieces are 9 ways to the same bytes.
const M: usize = 8;
/// The builder's own piece size.
const PAYLOAD: usize = 96 * 1024;
/// A LOGIN BUILD's pieces (`identity-wasm`, and an archived one's, `identity-wasm@…`; 12-24): fewer and larger, of its GZIPPED bytes (`"pack": "gzip"` in its
/// entry, the page unpacks it) — 7 + 8 against 33 + 8. A freenet node since 0.2.175 keeps at most 8,192 contracts nobody
/// subscribes to, whatever their size, and 157 archived builds were 6,358 of the live site's 7,724.
const PACKED_PAYLOAD: usize = 192 * 1024;

/// One piece: its bytes, its SALT, and — from them — its container, its state and the address the node names it by.
struct Piece {
    bytes: Vec<u8>,
    salt: u32,
    address: String,
    contract: ContractContainer,
    state: Vec<u8>,
}

/// WHERE A PIECE LIVES is its address, and the address is the hash of its container: a SALT (a second file in the
/// container, `salt`) moves it to other peers while the `piece` file — what a page fetches and checks against its
/// sha256 — stays the same bytes. Salt 0 is the container as before (a piece already findable keeps its address).
fn placed(webapp_code: &[u8], bytes: &[u8], salt: u32) -> Result<Piece> {
    let state = if salt == 0 {
        wire::webapp::piece_container(bytes)
    } else {
        wire::webapp::app_container(&[(wire::webapp::PIECE_FILE, bytes), ("salt", salt.to_string().as_bytes())])
    }
    .map_err(|e| anyhow::anyhow!(e))?;
    let address = wire::webapp::address(webapp_code, &state);
    let contract = ContractContainer::from(ContractWasmAPIVersion::V1(WrappedContract::new(
        std::sync::Arc::new(ContractCode::from(webapp_code.to_vec())),
        Parameters::from(wire::webapp::params(&state).to_vec()),
    )));
    Ok(Piece { bytes: bytes.to_vec(), salt, address, contract, state })
}

/// A package CUT (`pieces::bundle` then `pieces::cut`, the SDK's one implementation): its pieces and the entry's other
/// fields. Nothing is sent here; the entry is written once every piece is placed (`entry_fields`).
struct Cut {
    file: String,
    sha: String,
    k: usize,
    m: usize,
    payload: usize,
    bundle_len: usize,
    /// Its bytes gzipped in the bundle (`PACKED_PAYLOAD`); `sha` is of the bytes unpacked.
    packed: bool,
    pieces: Vec<Piece>,
}
/// The same bytes give the same pieces on every machine: one implementation (`flate2`'s Rust one), no name, no time.
fn gzip(bytes: &[u8]) -> Result<Vec<u8>> {
    use std::io::Write;
    let mut z = flate2::GzBuilder::new().mtime(0).operating_system(255).write(Vec::new(), flate2::Compression::best());
    z.write_all(bytes)?;
    Ok(z.finish()?)
}
fn cut_package(webapp_code: &[u8], file: &str, bytes: &[u8], packed: bool) -> Result<Cut> {
    let small = if packed { Some(gzip(bytes)?) } else { None };
    let bundle = pieces::bundle(&[(file, small.as_deref().unwrap_or(bytes))]).map_err(|e| anyhow::anyhow!("{e:?}"))?;
    let cut = pieces::cut(&bundle, if packed { PACKED_PAYLOAD } else { PAYLOAD }, M).map_err(|e| anyhow::anyhow!("{e:?}"))?;
    let pieces = cut.pieces.iter().map(|p| placed(webapp_code, p, 0)).collect::<Result<Vec<_>>>()?;
    Ok(Cut { file: file.to_string(), sha: sha256_hex(bytes), k: cut.k, m: cut.m, payload: cut.payload, bundle_len: cut.bundle_len, packed, pieces })
}
/// The manifest entry's fields after `kind`: the pieces at the addresses they were PLACED at.
fn entry_fields(c: &Cut) -> String {
    let lines: Vec<String> = c.pieces.iter().map(|p| format!(r#"{{ "address": "{}", "sha256": "{}" }}"#, p.address, sha256_hex(&p.bytes))).collect();
    format!(r#""file": "{}", "sha256": "{}", "k": {}, "m": {}, "payload": {}, "bundle_len": {}, {}"pieces": [{}]"#, c.file, c.sha, c.k, c.m, c.payload, c.bundle_len, if c.packed { r#""pack": "gzip", "# } else { "" }, lines.join(", "))
}

/// The pieces the node does NOT serve: each asked for (a GET, all at once on one connection), and those not answered
/// with their state within 60 s of the last ask — refused, or silent — named by address.
async fn not_served(ws: &str, pieces: &[&Piece]) -> Result<std::collections::HashSet<String>> {
    not_served_within(ws, pieces, Duration::from_secs(60)).await
}
async fn not_served_within(ws: &str, pieces: &[&Piece], wait: Duration) -> Result<std::collections::HashSet<String>> {
    use futures::{SinkExt, StreamExt};
    let mut owed: std::collections::HashSet<String> = pieces.iter().map(|p| p.address.clone()).collect();
    if owed.is_empty() {
        return Ok(owed);
    }
    let (mut c, _) = tokio_tungstenite::connect_async(ws).await.context("the served check's connection")?;
    let mut r = wire::Reassembler::new();
    // AT MOST `WINDOW` GETs IN FLIGHT, the next asked as each is answered (10-31: thousands asked at once — every piece
    // of the archived builds — would flood the node as the PUTs did); `wait` counted from the LAST answer.
    const WINDOW: usize = 64;
    let mut next = 0usize;
    let mut in_flight = 0usize;
    let mut until = Instant::now() + wait;
    loop {
        while in_flight < WINDOW && next < pieces.len() {
            let p = pieces[next];
            let id = ContractInstanceId::from_base58(&p.address).map_err(|e| anyhow::anyhow!("{}: {e}", p.address))?;
            for f in wire::frame_get(id, false, 1 + next as u32).map_err(|e| anyhow::anyhow!(e))? {
                c.send(Message::Binary(f.into())).await?;
            }
            next += 1;
            in_flight += 1;
        }
        if owed.is_empty() || in_flight == 0 {
            break;
        }
        let Some(left) = until.checked_duration_since(Instant::now()) else { break };
        match tokio::time::timeout(left, c.next()).await {
            Err(_) | Ok(None) => break,
            Ok(Some(Err(e))) => bail!("the served check's connection: {e}"),
            Ok(Some(Ok(Message::Binary(b)))) => match wire::unframe(&mut r, &b) {
                wire::Incoming::Got { id, state } => {
                    if !state.is_empty() {
                        owed.remove(&ContractInstanceId::new(id).encode());
                    }
                    in_flight = in_flight.saturating_sub(1);
                    until = Instant::now() + wait;
                }
                wire::Incoming::GetFailed { .. } => {
                    in_flight = in_flight.saturating_sub(1);
                    until = Instant::now() + wait;
                }
                _ => {}
            },
            Ok(Some(Ok(_))) => {}
        }
    }
    Ok(owed)
}

/// Put every piece, a window of them at a time. The socket is SPLIT, so answers are read while PUTs are still
/// going out (a client that sends everything before reading deadlocks: the node stops reading while its answers sit
/// unread). Framing and reading are the SDK's (`wire::frame_put`, `wire::unframe`); answers are matched by the key
/// each names, never by order. A PUT of the same container is the same PUT, so when the node has answered nothing for
/// QUIET the pieces it still owes are sent again, up to TRIES times, unless `enough` says they no longer matter.
/// EACH TRY IS A CONNECTION OF ITS OWN: freenet 0.2.180 runs 4 large PUTs of a connection at a time, queues 64 and
/// refuses the rest without naming them; what an earlier try left queued goes with its connection, and never counts
/// against the next (12-25: peers silent for 75 s, the second try sent on top of the first one's queue was refused).
/// Returns the pieces still unanswered.
async fn put_all(
    ws: &str,
    pieces: &[&Piece],
    package_of: impl Fn(&str) -> String,
    enough: impl Fn(&std::collections::HashSet<String>) -> bool,
) -> Result<std::collections::HashSet<String>> {
    const TRIES: u32 = 3;
    let mut owed: std::collections::HashMap<String, &Piece> = pieces.iter().map(|p| (p.address.clone(), *p)).collect();
    for attempt in 1..=TRIES {
        if owed.is_empty() {
            break;
        }
        let (silent, said) = put_once(ws, &mut owed).await?;
        if owed.is_empty() {
            break;
        }
        eprintln!("{} piece(s) not taken: {said} (try {attempt} of {TRIES})", owed.len());
        for p in owed.values() {
            eprintln!("  still owed: {} of package {}, {} B", p.address, package_of(&p.address), p.state.len());
        }
        // Every package can be rebuilt already: the rest are spares, not worth waiting out another silence.
        if silent && enough(&owed.keys().cloned().collect()) {
            break;
        }
    }
    Ok(owed.into_keys().collect())
}

/// The node's own words in an error that names no contract (`wire` keeps its code only).
fn node_words(frame: &[u8]) -> Option<String> {
    use freenet_stdlib::client_api::{ClientError, HostResponse};
    match bincode::deserialize::<std::result::Result<HostResponse, ClientError>>(frame) {
        Ok(Err(e)) => Some(e.to_string()),
        _ => None,
    }
}

/// The piece in flight that an error's words name, if they name one: an error `wire` can't attribute can still say
/// which contract it is about (12-26, v474: "update error for contract GrLw…, reason: …", from a peer that could not
/// run the piece's code). An address is a hash, so words holding one are about that piece.
fn named_in(words: &str, in_flight: &std::collections::HashSet<String>) -> Option<String> {
    in_flight.iter().find(|key| words.contains(key.as_str())).cloned()
}

/// One try of [`put_all`], on a connection of its own: each piece in `owed` sent once, those the node took removed
/// from it. Whether the node went silent over any, and how the rest ended.
async fn put_once(ws: &str, owed: &mut std::collections::HashMap<String, &Piece>) -> Result<(bool, String)> {
    use futures::StreamExt;
    use std::sync::atomic::{AtomicU64, Ordering};
    // LONGER THAN THE NODE's OWN WAIT for a silent peer (60 s an attempt, freenet 0.2.160 and 0.2.180), after which it
    // answers: at 60 s too, every piece was sent again just as its answer came.
    const QUIET: Duration = Duration::from_secs(90);
    // AT MOST `WINDOW` PUTs IN FLIGHT: the next sent as each is answered (10-31, fx: 2,350 pieces sent at once — the
    // release's 63 archived identity builds — left the node's contract queue full, 2,263 unanswered on every try, and
    // the node serving nothing for 3 minutes after). Under the 68 large PUTs freenet 0.2.180 takes from a connection.
    const WINDOW: usize = 64;
    let (mut tx, mut rx) = tokio_tungstenite::connect_async(ws).await.context("the pieces' connection")?.0.split();
    // THE SENDER, its own task: frames go out whole and in order (a chunked PUT is several frames), while this task
    // reads answers. It stamps each send, so the node's silence is counted from the last frame actually sent.
    let t0 = Instant::now();
    let last_sent = std::sync::Arc::new(AtomicU64::new(0));
    let (queue, mut frames) = tokio::sync::mpsc::unbounded_channel::<Vec<u8>>();
    let stamp = last_sent.clone();
    let sender = tokio::spawn(async move {
        while let Some(f) = frames.recv().await {
            tx.send(Message::Binary(f.into())).await?;
            stamp.store(t0.elapsed().as_millis() as u64, Ordering::Relaxed);
        }
        anyhow::Ok(())
    });
    let mut r = wire::Reassembler::new();
    let mut todo: Vec<&Piece> = owed.values().copied().collect();
    let mut in_flight: std::collections::HashSet<String> = Default::default();
    // REFUSED pieces: a peer on the way would not store one (a full peer's disk budget, say). A piece is one of a
    // package's n, any k of which rebuild it, so a refusal is a missing piece like an unanswered one: tried again
    // next time, and the package is judged by the k it needs, never by one peer.
    let mut refused = 0usize;
    // Refusals that name no piece (every request here is a PUT, so each is one of the pieces in flight): its place in
    // the window is not used again on this connection, so a node that refuses is sent fewer at a time.
    let mut nameless = 0usize;
    let mut words: std::collections::BTreeMap<String, usize> = Default::default(); // what they said, and how often
    let mut stream = 1u32;
    let mut heard = Duration::ZERO;
    loop {
        while in_flight.len() < WINDOW {
            let Some(p) = todo.pop() else { break };
            stream += 1;
            for f in wire::frame_put(p.contract.clone(), WrappedState::new(p.state.clone()), stream).map_err(|e| anyhow::anyhow!(e))? {
                queue.send(f).context("the sender stopped")?;
            }
            in_flight.insert(p.address.clone());
        }
        if in_flight.len() <= nameless {
            break;
        }
        let since = Duration::from_millis(last_sent.load(Ordering::Relaxed)).max(heard);
        let Some(left) = (since + QUIET).checked_sub(t0.elapsed()) else { break };
        match tokio::time::timeout(left.min(Duration::from_secs(1)), rx.next()).await {
            Err(_) => continue,
            Ok(None) => bail!("the node closed the pieces' connection"),
            Ok(Some(Err(e))) => bail!("the pieces' connection: {e}"),
            Ok(Some(Ok(Message::Binary(b)))) => match wire::unframe(&mut r, &b) {
                wire::Incoming::Ack(wire::AckKind::Put(key)) => {
                    heard = t0.elapsed();
                    in_flight.remove(&key);
                    owed.remove(&key);
                }
                wire::Incoming::PutFailed { key, said } | wire::Incoming::PutFailedByText { key, said } if in_flight.contains(&key) => {
                    heard = t0.elapsed();
                    eprintln!("piece {key} refused: {said}");
                    in_flight.remove(&key);
                    refused += 1;
                }
                wire::Incoming::Refused(why) => {
                    heard = t0.elapsed();
                    let said = node_words(&b).unwrap_or(why.said);
                    if let Some(key) = named_in(&said, &in_flight) {
                        eprintln!("piece {key} refused: {}: {said}", why.code);
                        in_flight.remove(&key);
                        refused += 1;
                    } else {
                        *words.entry(format!("{}: {said}", why.code)).or_default() += 1;
                        nameless += 1;
                    }
                }
                _ => {}
            },
            Ok(Some(Ok(_))) => {}
        }
    }
    drop(queue);
    sender.abort();
    for (said, n) in &words {
        eprintln!("{n} piece(s) refused without a name: {said}");
    }
    let unanswered = in_flight.len().saturating_sub(nameless);
    Ok((unanswered > 0, format!("{refused} refused, {nameless} refused without a name, {unanswered} unanswered for {} s, {} not sent", QUIET.as_secs(), todo.len())))
}

async fn follow(ws: &str, sites: &[String]) -> Result<()> {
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
async fn holds(ws: &str, site: &str, web: &[u8]) -> Result<()> {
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

async fn relay(from: &str, to: &str, sites: &[String]) -> Result<()> {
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

struct Driver {
    sock: probe::live::Sock,
    io: PageIo,
    t0: Instant,
}

impl Driver {
    /// THE NODE's SIGNER, on a connection of its own, answering as the identity it holds. Opened again for each site it
    /// signs, never kept through the work between: a connection nobody reads answers no pings, and freenet 1.0.0 closes it
    /// after 5 minutes (12-28: the pieces' check took longer on a slow link, and the signing after it failed).
    async fn signer(ws: &str, io: PageIo, t0: Instant) -> Result<Driver> {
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

    async fn drive(&mut self, what: &str, budget: Duration, mut done: impl FnMut(&PageIo) -> bool) -> Result<()> {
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

    async fn publish(&mut self, app: &str, site_code: &[u8], web: Vec<u8>) -> Result<u64> {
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

/// NO BUILD DROPPED (BEFORE anything is sent): every build the live version knows — its own (`identity_build`) and every
/// one it asks (`identity_prior`) — is taken into this one's history, so the LIVE MANIFEST is the one owner of which
/// builds hold members, and a tree's copied history file only adds to it. (v403, 10-18: a release worktree started from
/// the committed history and left v401's build out; 10-20: v409's build, appended only in its own release worktree, was
/// missing from main's copy, and a candidate read every v409 member's PIN as wrong.)
fn take_live_builds(contracts: &Path, built: &Path) -> Result<()> {
    let Ok(dir) = std::env::var("PREVIOUS_SITE") else { return Ok(()) };
    let this_build = delegate_id(&read(&built.join("identity.wasm"))?);
    let file = contracts.join("identity-history");
    let mut history: Vec<String> = std::fs::read_to_string(&file).unwrap_or_default().lines().map(str::to_string).filter(|l| !l.is_empty() && *l != this_build).collect();
    let live: serde_json::Value = serde_json::from_slice(&read(&Path::new(&dir).join("manifest.json"))?).context("PREVIOUS_SITE: manifest.json")?;
    // Oldest first: `identity_prior` is newest first, and the live build is the newest of all.
    let mut known: Vec<String> = live["identity_prior"].as_array().into_iter().flatten().filter_map(|v| v.as_str().map(String::from)).collect();
    known.reverse();
    known.extend(live["identity_build"].as_str().map(String::from));
    let mut taken = 0;
    for b in known {
        if b != this_build && !history.contains(&b) {
            history.push(b);
            taken += 1;
        }
    }
    std::fs::write(&file, history.join("\n") + "\n").context("writing contracts/identity-history")?;
    println!("identity: every build the live version knows is in this one's history ({taken} taken from the live manifest)");
    Ok(())
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<()> {
    let a: Vec<String> = std::env::args().skip(1).collect();
    if let [flag, wasm] = a.as_slice() {
        if flag == "--delegate-key" {
            println!("{}", delegate_id(&read(Path::new(wasm))?));
            return Ok(());
        }
    }
    // FOLLOW: a node that holds a site answers a plain GET from its copy; a GET that SUBSCRIBES has it ask the site's
    // peers and keep following it. Only GETs are sent — nothing is written — so this is the one mode allowed on the
    // owner's node, when the owner asks for it (a stale copy of their site).
    // RELAY: a site's current version, as `from` has it (its contract and signed state), PUT into `to` — for a node
    // holding an old copy that following did not bring up to date. The site contract checks the state's signature, so
    // only the real publication is taken.
    if a.first().map(String::as_str) == Some("relay") {
        let [_, from, to, sites @ ..] = a.as_slice() else { bail!("usage: publish-craftworks relay <from_ws> <to_ws> <site id>…") };
        return relay(from, to, sites).await;
    }
    if a.first().map(String::as_str) == Some("follow") {
        let [_, ws, sites @ ..] = a.as_slice() else { bail!("usage: publish-craftworks follow <ws_url> <site id>…") };
        return follow(ws, sites).await;
    }
    let [ws, root] = a.as_slice() else { bail!("usage: publish-craftworks <ws_url> <craftworks_root>") };
    probe::node::allowed_port(ws)?;
    let app = PathBuf::from(root);
    // (Before anything is sent: every build the live version knows joins this one's history.)
    take_live_builds(&app.join("contracts"), &app.join("packages/build"))?;
    let contracts = app.join("contracts");
    // The contract code and the frozen signer, exactly the bytes contracts/SHA256SUMS names: a different signer is a
    // different identity, a different contract a different address.
    // FROZEN (contracts/FROZEN): a contract whose code hash keys what it holds (the token's chains, the signer's
    // identity) is published only as its pinned bytes.
    for line in std::fs::read_to_string(contracts.join("FROZEN"))?.lines().filter(|l| !l.starts_with('#') && !l.trim().is_empty()) {
        let (want, file) = line.split_once("  ").context("FROZEN: a line that is not '<sha256>  <file>'")?;
        let got = sha256_hex(&read(&contracts.join(file))?);
        if got != want {
            bail!("contracts/{file} is FROZEN at {want} but hashes to {got}: every address it keys would move (a version bump needs the owner's say)");
        }
    }
    for line in std::fs::read_to_string(contracts.join("SHA256SUMS"))?.lines() {
        let (want, file) = line.split_once("  ").context("SHA256SUMS: a line that is not '<sha256>  <file>'")?;
        let got = sha256_hex(&read(&contracts.join(file))?);
        if got != want {
            bail!("contracts/{file} hashes to {got}, SHA256SUMS says {want}");
        }
    }
    let signer_wasm = read(&contracts.join("signer.wasm"))?;
    let (webapp_code, site_code) = (read(&contracts.join("webapp.wasm"))?, read(&contracts.join("site.wasm"))?);
    let (block_code, register_code) = (read(&contracts.join("block.wasm"))?, read(&contracts.join("register.wasm"))?);

    // 1. The identity: the node's signer's, or (rehearsal) a key from a seed. SIGNER_ONLY=1 stops once the signer has
    // answered (how long it took said): the signer checked without publishing anything.
    let t0 = Instant::now();
    let as_held = || {
        let (container, signer) = wire::delegate_from_code(&signer_wasm);
        let mut io = PageIo::new(
            Server::new(Page::unstarted(engine::Params::default(), PutPath::Page, Ms(0)), SignerFacts::default()),
            Artefacts { block_code: block_code.clone(), register_code: register_code.clone(), register_params: Vec::new(), signer },
        );
        io.begin(container);
        io
    };
    let first = match std::env::var("PUBLISH_KEY_SEED") {
        Ok(seed) => {
            let sk = ed25519_dalek::SigningKey::from_bytes(blake3::hash(seed.as_bytes()).as_bytes());
            probe::page::for_key(&sk, &signer_wasm, block_code.clone(), register_code.clone())
        }
        Err(_) => as_held(),
    };
    let d = Driver::signer(&ws, first, t0).await?;
    println!("signer: answered in {} ms", t0.elapsed().as_millis());
    if std::env::var("SIGNER_ONLY").as_deref() == Ok("1") {
        return Ok(());
    }
    let loader_site = d.io.site_link(&site_code, "loader").context("no loader site for this identity")?;
    // SITE_NAME: publish the same app at another address too (a second front end over the same account data); the
    // default is the app's own site.
    let site_name = std::env::var("SITE_NAME").unwrap_or_else(|_| "craftworks".into());
    let app_site = d.io.site_link(&site_code, &site_name).context("no site of that name for this identity")?;
    println!("identity: the signer's; loader site {loader_site}, craftworks site {app_site}");
    drop(d);

    // 2. Packages, immutable.
    let built = app.join("packages/build");
    // THE TOKEN OFF (`CRAFTWORKS_TOKEN=off`): a release of everything but the token (owner 10-12: features and fixes go
    // live apart from it) — no beacon and no tokens set up (both configs `{}`: the beacon, statements, keepers, witnesses
    // and the token service all idle), and the token's apps left out of the manifest.
    let token_off = std::env::var("CRAFTWORKS_TOKEN").as_deref() == Ok("off");
    let off_config = built.join("token-off-config.json");
    if token_off {
        std::fs::write(&off_config, b"{}").context("writing the token-off config")?;
        println!("token: OFF (no beacon, no tokens; Nodes, Wallet and Network left out)");
    }
    let packages: [(&str, &str, PathBuf); 193] = [
        // The look: design tokens and base styles, applied by the loader before anything mounts.
        ("theme", "service", app.join("packages/theme.js")),
        ("header", "module", app.join("packages/header.js")),
        ("footer", "module", app.join("packages/footer.js")),
        ("home", "module", app.join("packages/home.js")),
        ("home-widgets", "service", app.join("packages/home-widgets.js")),
        ("home-board", "service", app.join("packages/home-board.js")),
        ("app-browser", "service", app.join("packages/app-browser.js")),
        ("account", "module", app.join("packages/account.js")),
        ("settings", "module", app.join("packages/settings.js")),
        // FAULTS: what a failure is, once (FOUNDATION.md §4); the loader reports through it.
        ("fault", "service", app.join("packages/fault.js")),
        // LIFECYCLES: every process's states, one table each (FOUNDATION.md §1, §3).
        ("lifecycle", "service", app.join("packages/lifecycle.js")),
        // DRAFTS: what is typed, saved as it is typed and put back (FOUNDATION.md §3, "Close at any time").
        ("drafts", "service", app.join("packages/drafts.js")),
        // THE DESKTOP (ARCHITECTURE §1): installed apps, the App Store, the Spaces app.
        ("installed", "service", app.join("packages/installed.js")),
        // YOUR ITEMS, one private list: what a library draws first (`items`).
        ("yours", "service", app.join("packages/yours.js")),
        // THE PUBLIC CATALOGS: an artist's, a writer's, a genre's items, each a public list of pointers.
        ("catalog", "service", app.join("packages/catalog.js")),
        ("requests", "service", app.join("packages/requests.js")),
        ("request-page", "service", app.join("packages/request-page.js")),
        ("store", "module", app.join("packages/store.js")),
        ("spaces-app", "module", app.join("packages/spaces-app.js")),
        // WHERE an app is (its spaces), and the three ways an app shows them (rail, group, picker).
        ("places", "service", app.join("packages/places.js")),
        // THE SIDE PANEL (owner 10-15: "for all app, move spaces to side panel"): every app's places, as YouTube's and
        // Reddit's — Chat keeps its rail.
        ("places-side", "module", app.join("packages/places-side.js")),
        // APPS IN THEIR OWN FRAMES: the host (the system API) — what runs an app published as BYTES framed (FOUNDATION.md
        // §3, "Apps are installed").
        ("apphost", "service", app.join("packages/apphost.js")),
        // THE FRAME RUNTIME's bootstrap: the script an app's frame starts with (FOUNDATION §3).
        ("frame-runtime", "module", app.join("packages/frame-runtime.js")),
        // BUNDLES: a set that is an item of its own (any kinds, across capabilities), and the app that keeps them.
        ("bundles", "service", app.join("packages/bundles.js")),
        ("bundle-view", "service", app.join("packages/bundle-view.js")),
        ("bundle-app", "module", app.join("packages/bundle-app.js")),
        ("links", "service", app.join("packages/links.js")),
        ("save-panel", "service", app.join("packages/save-panel.js")),
        ("bookmarks", "module", app.join("packages/bookmarks.js")),
        ("node", "service", app.join("packages/node.js")),
        ("identity", "service", app.join("packages/identity.js")),
        ("auth", "service", app.join("packages/auth.js")),
        ("space", "service", app.join("packages/space.js")),
        ("login", "service", app.join("packages/login.js")),
        ("login-page", "module", app.join("packages/login-page.js")),
        // ABOUT: who makes this, how to give, whose work it is built with; and every licence in full, read when asked for.
        ("about-page", "module", app.join("packages/about-page.js")),
        ("licences", "bytes", app.join("THIRD-PARTY-LICENSES.txt")),
        ("access", "service", app.join("packages/access.js")),
        // The account's MLS group on this node: the source of every table key.
        // One agreed order of entries per object (several types: tail now; log, witnessed later).
        ("ordering", "service", app.join("packages/ordering.js")),
        ("keys", "service", app.join("packages/keys.js")),
        // Who belongs: your account's nodes (its devices list), and later spaces' members.
        ("membership", "service", app.join("packages/membership.js")),
        // Members and keys on BeeKEM: its own package (docs/proposals/members-and-keys-beekem.md).
        ("groups-glue", "module", built.join("craftworks_groups.js")),
        ("groups-wasm", "bytes", built.join("craftworks_groups_bg.wasm")),
        // A CO-EDITED DOCUMENT (`doc`, Automerge): loaded only by what co-edits.
        ("doc-glue", "module", built.join("craftworks_doc.js")),
        ("doc-wasm", "bytes", built.join("craftworks_doc_bg.wasm")),
        // RIVER's ROOMS (Freenet's group chat) kept with the account: River's own code is a package of its own (LGPL-3.0).
        ("river-glue", "module", built.join("craftworks_river.js")),
        ("river-wasm", "bytes", built.join("craftworks_river_bg.wasm")),
        ("river", "service", app.join("packages/river.js")),
        ("river-page", "service", app.join("packages/river-page.js")),
        // The groups' trees and their operations (BeeKEM, through our check): the one door on a page.
        ("members", "service", app.join("packages/members.js")),
        ("feed-glue", "module", built.join("craftworks_feed.js")),
        ("feed-wasm", "bytes", built.join("craftworks_feed_bg.wasm")),
        ("core-glue", "module", built.join("craftworks_core.js")),
        ("core-wasm", "bytes", built.join("craftworks_core_bg.wasm")),
        // The identity delegate's code (the node needs it to run it).
        ("identity-wasm", "bytes", built.join("identity.wasm")),
        // The account's key event log (its DID names it) and the Register (a set of words' whoami).
        ("idlog-wasm", "bytes", contracts.join("idlog.wasm")),
        ("register-wasm", "bytes", contracts.join("register.wasm")),
        // The data: each node's rows for this app, as its own tail.
        // Tree blocks: the one door (fetch raced against parity, put).
        ("blocks", "service", app.join("packages/blocks.js")),
        ("storage", "service", app.join("packages/storage.js")),
        // EDGE (pins, labels) and its two components.
        ("edge", "service", app.join("packages/edge.js")),
        ("pin-drag", "service", app.join("packages/pin-drag.js")),
        ("label-menu", "service", app.join("packages/label-menu.js")),
        ("history", "service", app.join("packages/history.js")),
        ("note", "module", app.join("packages/note.js")),
        ("content", "service", app.join("packages/content.js")),
        ("directory", "service", app.join("packages/directory.js")),
        // BAGS (read and written by `index` and `health`) and the page's REPORTS: neither needs a login.
        ("bags", "service", app.join("packages/bags.js")),
        ("health", "service", app.join("packages/health.js")),
        // A PERSON'S OWN REPORT of a problem (its form, sent), what became of it, and the page of both.
        ("report", "service", app.join("packages/report.js")),
        ("report-desk", "service", app.join("packages/report-desk.js")),
        ("reports", "module", app.join("packages/reports.js")),
        ("index", "service", app.join("packages/index.js")),
        ("conversation", "service", app.join("packages/conversation.js")),
        ("roles", "service", app.join("packages/roles.js")),
        ("moderation", "service", app.join("packages/moderation.js")),
        ("server-settings", "service", app.join("packages/server-settings.js")),
        ("person", "service", app.join("packages/person.js")),
        ("people-list", "service", app.join("packages/people-list.js")),
        ("activity", "service", app.join("packages/activity.js")),
        // TASKS: what this page is saving, sending and uploading, in words (the header lists it).
        ("tasks", "service", app.join("packages/tasks.js")),
        ("recovery", "service", app.join("packages/recovery.js")),
        ("contact", "module", app.join("packages/contact.js")),
        ("items", "service", app.join("packages/items.js")),
        ("board", "module", app.join("packages/board.js")),
        // BLOG (§7): Board's posts as articles — drafts, schedules, publications (`blog-press`); no store of its own.
        ("blog-press", "service", app.join("packages/blog-press.js")),
        ("blog-write", "service", app.join("packages/blog-write.js")),
        ("blog-manage", "service", app.join("packages/blog-manage.js")),
        ("blog", "module", app.join("packages/blog.js")),
        // Everything tagged #<tag>, every kind.
        ("tag", "module", app.join("packages/tag.js")),
        ("paste", "bytes", app.join("packages/paste.js")),
        // FORMS (ARCHITECTURE §7): a form as an item, its responses sealed to its owners; its fields' pure logic.
        ("form", "module", app.join("packages/form.js")),
        ("form-fields", "service", app.join("packages/form-fields.js")),
        // WIKI (ARCHITECTURE §7): pages by title, as sections over items; personal and a space's.
        ("wiki", "module", app.join("packages/wiki.js")),
        // DOCS: documents written together, live (`codoc`: each editor's changes merged — `doc`, Automerge).
        ("codoc", "service", app.join("packages/codoc.js")),
        ("docs", "module", app.join("packages/docs.js")),
        // SHEETS and SLIDES: the other office apps — each a spec of the one office app (`office-app`) and its editor.
        ("office-app", "module", app.join("packages/office-app.js")),
        ("sheets", "module", app.join("packages/sheets.js")),
        ("slides", "module", app.join("packages/slides.js")),
        ("sheet-grid", "service", app.join("packages/sheet-grid.js")),
        ("slide-deck", "service", app.join("packages/slide-deck.js")),
        ("doc-editor", "service", app.join("packages/doc-editor.js")),
        // THE ONE TOP PANEL of the office apps (Docs, Sheets, Slides): title, menus, toolbar, canvas.
        ("office-shell", "service", app.join("packages/office-shell.js")),
        // What is open in them as a file to keep: Word, Excel, PowerPoint, Markdown, CSV.
        ("office-copy", "service", app.join("packages/office-copy.js")),
        ("wiki-pages", "service", app.join("packages/wiki-pages.js")),
        // VOTE (ARCHITECTURE §7): polls, proposals with delegation; its records and their one tally.
        ("vote", "module", app.join("packages/vote.js")),
        ("vote-tally", "service", app.join("packages/vote-tally.js")),
        // NODES (owner 10-11): the account's nodes and their work — what each holds and proves, the witness seat, the
        // files this node keeps, the data used.
        ("nodes-app", "module", app.join("packages/nodes-app.js")),
        ("highlight", "service", app.join("packages/highlight.js")),
        ("usage", "service", app.join("packages/usage.js")),
        ("where", "service", app.join("packages/where.js")),
        ("cards", "service", app.join("packages/cards.js")),
        ("actions", "service", app.join("packages/actions.js")),
        ("groups", "service", app.join("packages/groups.js")),
        ("share", "service", app.join("packages/share.js")),
        ("upkeep", "service", app.join("packages/upkeep.js")),
        ("app-icons", "service", app.join("packages/app-icons.js")),
        ("join-button", "service", app.join("packages/join-button.js")),
        // FIND SPACES: an app's page of the public spaces that have it.
        ("find-spaces", "service", app.join("packages/find-spaces.js")),
        ("files", "service", app.join("packages/files.js")),
        ("file-keys", "service", app.join("packages/file-keys.js")),
        ("keep", "service", app.join("packages/keep.js")),
        ("copies", "service", app.join("packages/copies.js")),
        ("copies-wasm", "bytes", built.join("copies.wasm")),
        ("attachments", "service", app.join("packages/attachments.js")),
        ("markdown", "service", app.join("packages/markdown.js")),
        ("md-editor", "service", app.join("packages/md-editor.js")),
        ("media-view", "service", app.join("packages/media-view.js")),
        ("read-along", "service", app.join("packages/read-along.js")),
        ("now-playing", "service", app.join("packages/now-playing.js")),
        ("play-row", "service", app.join("packages/play-row.js")),
        ("player-window", "service", app.join("packages/player-window.js")),
        ("comments", "service", app.join("packages/comments.js")),
        ("media-look", "service", app.join("packages/media-look.js")),
        ("item-page", "service", app.join("packages/item-page.js")),
        ("members-list", "service", app.join("packages/members-list.js")),
        ("drive-store", "service", app.join("packages/drive-store.js")),
        ("drive", "module", app.join("packages/drive.js")),
        ("kinds", "service", app.join("packages/kinds.js")),
        ("signals", "service", app.join("packages/signals.js")),
        ("audience", "service", app.join("packages/audience.js")),
        ("image-studio", "service", app.join("packages/image-studio.js")),
        ("zip", "service", app.join("packages/zip.js")),
        ("book-studio", "service", app.join("packages/book-studio.js")),
        ("book-view", "service", app.join("packages/book-view.js")),
        ("publisher", "service", app.join("packages/publisher.js")),
        ("publishing", "service", app.join("packages/publishing.js")),
        ("circles", "service", app.join("packages/circles.js")),
        ("feed-bar", "service", app.join("packages/feed-bar.js")),
        ("tags", "service", app.join("packages/tags.js")),
        ("video-player", "service", app.join("packages/video-player.js")),
        ("player-chrome", "service", app.join("packages/player-chrome.js")),
        ("video-studio", "service", app.join("packages/video-studio.js")),
        // One page for every media app (Videos, Audio): its route chooses the domain.
        ("media", "module", app.join("packages/media.js")),
        // What it is browsed by (artists, albums, shows, genres, years …), those pages, and an item's details corrected.
        ("media-catalog", "service", app.join("packages/media-catalog.js")),
        ("media-browse", "service", app.join("packages/media-browse.js")),
        ("media-details", "service", app.join("packages/media-details.js")),
        // Studio: one's own uploads managed; many changed at once, in the page.
        ("studio", "module", app.join("packages/studio.js")),
        ("bulk", "service", app.join("packages/bulk.js")),
        ("caption-store", "service", app.join("packages/caption-store.js")),
        ("caption", "module", app.join("packages/caption.js")),
        ("app-settings", "service", app.join("packages/app-settings.js")),
        ("space-home", "module", app.join("packages/space-home.js")),
        ("chat", "module", app.join("packages/chat.js")),
        ("mail", "module", app.join("packages/mail.js")),
        ("room", "service", app.join("packages/room.js")),
        ("tail-wasm", "bytes", contracts.join("tail.wasm")),
        // The Block contract: a table's tree blocks, after a flush.
        ("block-wasm", "bytes", contracts.join("block.wasm")),
        ("sealed-wasm", "bytes", contracts.join("sealed.wasm")),
        // The Piece contract: a file's pieces since burning.
        ("piece-wasm", "bytes", contracts.join("piece.wasm")),
        // The Devices contract: an account's device credentials (one per DID, grow-only).
        ("devices-wasm", "bytes", contracts.join("devices.wasm")),
        // mp4box.js (vendor/mp4box): run by `video-player` to stream an MP4 by range.
        ("mp4box", "bytes", app.join("vendor/mp4box/mp4box.all.min.js")),
        // Mediabunny (vendor/mediabunny, MPL-2.0): run by `video-studio` to make a video's renditions.
        ("mediabunny", "bytes", app.join("vendor/mediabunny/mediabunny.min.mjs")),
        // PDF.js (vendor/pdfjs, Apache-2.0): run by `book-studio` to read a PDF book.
        ("pdfjs", "bytes", app.join("vendor/pdfjs/pdf.min.mjs")),
        ("pdfjs-worker", "bytes", app.join("vendor/pdfjs/pdf.worker.min.mjs")),
        ("bag-wasm", "bytes", contracts.join("bag.wasm")),
        // TOKENS (TOKEN §7c): what every token action shares, and its set-up — `{ beacon, pay }` (TOKENS_CONFIG names
        // the file; the default `{}`: no token action anywhere); EDITIONS on an item's page (§1c); the WALLET app.
        ("tokens", "service", app.join("packages/tokens.js")),
        ("editions", "service", app.join("packages/editions.js")),
        ("wallet-app", "module", app.join("packages/wallet-app.js")),
        // NETWORK (owner 10-11; was "Explorer"): every public record the token machinery runs on, as tables.
        ("explorer-app", "module", app.join("packages/explorer-app.js")),
        // THE WREN ALLOWANCE's program code (TOKEN §7d; `tokens-config` names its token: `allowance`).
        ("allowance-wasm", "bytes", contracts.join("allowance.wasm")),
        // THE PAGE'S WITNESS (TOKEN §7a): what its account's stake is drawn for, signed through its identity delegate.
        ("witness", "service", app.join("packages/witness.js")),
        ("standing-wasm", "bytes", contracts.join("standing.wasm")),
        ("token-wasm", "bytes", contracts.join("token.wasm")),
        // THE BEACON (TOKEN §5a): every open page extends it when it stalls — the service, the beacon's code, its step
        // (a classic worker's glue and wasm), and its set-up `{ params }` (BEACON_CONFIG; the default `{}` runs nothing).
        // VOUCHES (docs/REPUTATION.md): an account's public vouches, its table `vouches`.
        ("vouch", "service", app.join("packages/vouch.js")),
        ("reputation", "service", app.join("packages/reputation.js")),
        ("statement", "service", app.join("packages/statement.js")),
        ("beacon", "service", app.join("packages/beacon.js")),
        ("beacon-wasm", "bytes", contracts.join("beacon.wasm")),
        ("beacon-step-glue", "bytes", built.join("craftworks_beacon_step.js")),
        ("beacon-step-wasm", "bytes", built.join("craftworks_beacon_step_bg.wasm")),
        ("beacon-config", "bytes", if token_off { off_config.clone() } else { std::env::var("BEACON_CONFIG").map(std::path::PathBuf::from).unwrap_or_else(|_| app.join("packages/beacon-config.json")) }),
        ("tokens-config", "bytes", if token_off { off_config.clone() } else { std::env::var("TOKENS_CONFIG").map(std::path::PathBuf::from).unwrap_or_else(|_| app.join("packages/tokens-config.json")) }),
        // SUPPORT (`{ support }`: its X25519 public key, hex; SUPPORT_CONFIG names the file): `index.health` seals each
        // report to it — the health bag is public, only support (tools/health-watch, its secret) reads a report.
        ("support-config", "bytes", std::env::var("SUPPORT_CONFIG").map(std::path::PathBuf::from).unwrap_or_else(|_| app.join("packages/support-config.json"))),
    ];
    // THE BUILD ARCHIVE (IDENTITY_ARCHIVE, a directory of `<code hash>.wasm`, outside the tree: 3.3 MB a build): every
    // build of the history whose code is there is published as its own package (`identity-wasm@<code hash>`), and
    // `identity-archive` lists them — so a page can UNREGISTER an earlier build nobody on its node uses and register it
    // again when an account it holds logs in (10-30, fz: 41 registered builds, each woken every minute, spent the
    // node's one wake-up budget and starved the current build). This build is put into the archive first. A package
    // is its bytes' hash: one already up is not sent again.
    let mut packages: Vec<(String, &str, PathBuf)> = packages.into_iter().map(|(n, k, p)| (n.to_string(), k, p)).collect();
    // (Unset: the one archive this machine keeps, ~/dev/craftworks-assets/identity-archive, when it is there.)
    let archive_dir = std::env::var("IDENTITY_ARCHIVE").ok().map(PathBuf::from).or_else(|| {
        let d = PathBuf::from(std::env::var("HOME").ok()?).join("dev/craftworks-assets/identity-archive");
        d.is_dir().then_some(d)
    });
    if let Some(dir) = archive_dir {
        std::fs::create_dir_all(&dir).context("IDENTITY_ARCHIVE")?;
        let this = read(&built.join("identity.wasm"))?;
        let this_id = delegate_id(&this);
        let file_of = |id: &str| dir.join(format!("{}.wasm", id.split(':').nth(1).unwrap_or(id)));
        if !file_of(&this_id).exists() {
            std::fs::write(file_of(&this_id), &this).context("archiving this identity build")?;
        }
        let history: Vec<String> = std::fs::read_to_string(contracts.join("identity-history")).unwrap_or_default().lines().filter(|l| !l.is_empty()).map(String::from).collect();
        let mut archived = Vec::new();
        for id in &history {
            let f = file_of(id);
            // Only code that IS that build (its name recomputed from its bytes).
            if f.exists() && delegate_id(&read(&f)?) == *id {
                packages.push((format!("identity-wasm@{}", id.split(':').nth(1).unwrap_or(id)), "bytes", f));
                archived.push(serde_json::Value::from(id.as_str()));
            }
        }
        let list = built.join("identity-archive.json");
        std::fs::write(&list, serde_json::to_vec(&archived)?).context("writing identity-archive.json")?;
        println!("identity archive: {} of {} builds in the history archived", archived.len(), history.len());
        packages.push(("identity-archive".to_string(), "bytes", list));
    } else {
        println!("identity archive: none (IDENTITY_ARCHIVE unset, ~/dev/craftworks-assets/identity-archive absent) — no earlier build can be unregistered by this release's pages");
    }
    // WHICH BUILD THIS RELEASE RUNS, as a package of its own (`<key>:<code hash>`): all the page's core needs to talk to
    // it. The 3.2 MB of code are fetched only for a node that lacks the build (packages/identity.js, `start`).
    let named = built.join("identity-build");
    std::fs::write(&named, delegate_id(&read(&built.join("identity.wasm"))?)).context("writing identity-build")?;
    packages.push(("identity-build".to_string(), "bytes", named));
    // THE COPIES DELEGATE's builds (`contracts/copies-history`, one a line, appended here when this one is new): this
    // release's first, then the earlier ones, which its page tells to let go (packages/copies.js).
    let file = contracts.join("copies-history");
    let this = delegate_id(&read(&built.join("copies.wasm"))?);
    let mut history: Vec<String> = std::fs::read_to_string(&file).unwrap_or_default().lines().filter(|l| !l.is_empty()).map(String::from).collect();
    if !history.contains(&this) {
        history.push(this.clone());
        std::fs::write(&file, history.join("\n") + "\n").context("writing contracts/copies-history")?;
    }
    let named = built.join("copies-build");
    std::fs::write(&named, [vec![this.clone()], history.into_iter().filter(|b| *b != this).collect()].concat().join("\n")).context("writing copies-build")?;
    packages.push(("copies-build".to_string(), "bytes", named));
    let ours: Vec<PathBuf> = packages.iter().map(|(_, _, p)| p.clone()).filter(|p| p.extension().is_some_and(|e| e == "js") && !p.starts_with(app.join("vendor"))).collect();
    let stripped = without_comments(&app, &ours)?;
    let code_of = |p: &Path| read(stripped.get(p).map(PathBuf::as_path).unwrap_or(p));
    let mut entries = Vec::new();
    // WHAT IS ALREADY UP: the piece addresses the live manifest names (PUBLISHED_MANIFEST, the app site's own
    // manifest.json as the node serves it). A package whose pieces are all there is not sent again.
    let published: std::collections::HashSet<String> = match std::env::var("PUBLISHED_MANIFEST") {
        // BY ITS PIECES' ADDRESSES (the entries `p/<sha16>.json` beside the manifest, as `previous-site.sh` keeps them):
        // a package is up only when every piece it is cut into is one the live site names — the same bytes under
        // another file name, or placed elsewhere, are other pieces (10-31, k91: an archived build matched by its hash
        // alone was skipped as up while none of its pieces were, and a page waited on 0 of 35).
        Ok(f) => {
            let dir = Path::new(&f).parent().map(|d| d.join("p")).unwrap_or_default();
            let mut up = std::collections::HashSet::new();
            for e in std::fs::read_dir(&dir).into_iter().flatten().flatten() {
                if let Some(v) = std::fs::read(e.path()).ok().and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok()) {
                    for p in v["pieces"].as_array().into_iter().flatten() {
                        if let Some(a) = p["address"].as_str() {
                            up.insert(a.to_string());
                        }
                    }
                }
            }
            up
        }
        Err(_) => Default::default(),
    };
    // Per package: its name, kind, cut, and whether it is up already (its pieces not sent).
    let mut cuts: Vec<(String, String, Cut, bool)> = Vec::new();
    // Each package's ENTRY (its pieces), as its own file of the site named by its hash: a page reads only the ones it
    // needs. The manifest names each by kind and hash alone. Written once every piece is PLACED (its final address).
    let mut entry_files: Vec<(String, Vec<u8>)> = Vec::new();
    let mut sources: Vec<(String, String)> = Vec::new();
    for (name, kind, path) in &packages {
        let bytes = code_of(path)?;
        // (An ARCHIVED build is bundled as `identity.wasm`, the name it was published under as `identity-wasm`: a
        // package's pieces are its bundle's, NAME included, and one "already published" is matched by its bytes' hash —
        // 10-31, k91: the archive's copy of the build before, its own file name, was skipped as up while none of its
        // pieces were, and a page waited on 0 of 35.)
        // (Both packed, this build's `identity-wasm` and its copy in the archive: one hash, one entry, one set of pieces.)
        let archived = name.starts_with("identity-wasm@");
        let packed = archived || name == "identity-wasm";
        let file = if archived { "identity.wasm" } else { path.file_name().and_then(|n| n.to_str()).context("a package file name")? };
        let cut = cut_package(&webapp_code, file, &bytes, packed)?;
        let up = !cut.pieces.is_empty() && cut.pieces.iter().all(|p| published.contains(&p.address));
        println!("package {name}: {} B as {} pieces{}", bytes.len(), cut.pieces.len(), if up { " (already published)" } else { "" });
        entries.push(format!(r#"    "{name}": {{ "kind": "{kind}", "sha256": "{}" }}"#, cut.sha));
        if *kind != "bytes" {
            sources.push((name.to_string(), String::from_utf8_lossy(&bytes).into_owned()));
        }
        cuts.push((name.to_string(), kind.to_string(), cut, up));
    }
    // THE PACKS (12-25): the code every page runs, a second time as TWO piece sets, gzipped — a page asks for ~21 pieces
    // at once instead of ~880 in a chain of ~20 waits. `pack-code`: every package of our own JavaScript (each app's too:
    // 5 pieces for all of them) and the small set-ups; new with nearly every release. `pack-wasm`: the compiled code a
    // logged-in page needs before it shows anything; the same pieces release after release while none of it changes. (Not
    // the login build's, a third of a first load: a node that holds the build needs no page to bring its code.)
    // Each package stays published by itself: what a page falls back to, and what `packages` names by hash.
    let mut packs: Vec<(String, Vec<(String, usize)>)> = Vec::new();
    const PACK_WASM: [&str; 12] = ["core-wasm", "groups-wasm", "feed-wasm", "tail-wasm", "block-wasm", "sealed-wasm", "bag-wasm", "idlog-wasm", "register-wasm", "devices-wasm", "piece-wasm", "standing-wasm"];
    for pack in ["pack-code", "pack-wasm"] {
        let mut bytes = Vec::new();
        let mut holds = Vec::new();
        for (name, kind, path) in &packages {
            let mine = if pack == "pack-code" { *kind != "bytes" || name.ends_with("-config") || name == "identity-build" } else { PACK_WASM.contains(&name.as_str()) };
            if mine {
                let b = code_of(path)?;
                holds.push((name.clone(), b.len()));
                bytes.extend(b);
            }
        }
        if pack == "pack-wasm" && holds.len() != PACK_WASM.len() {
            bail!("pack-wasm holds {} of the {} packages it names", holds.len(), PACK_WASM.len());
        }
        let cut = cut_package(&webapp_code, pack, &bytes, true)?;
        let up = cut.pieces.iter().all(|p| published.contains(&p.address));
        println!("package {pack}: {} package(s), {} B as {} pieces{}", holds.len(), bytes.len(), cut.pieces.len(), if up { " (already published)" } else { "" });
        entries.push(format!(r#"    "{pack}": {{ "kind": "pack", "sha256": "{}" }}"#, cut.sha));
        cuts.push((pack.to_string(), "pack".to_string(), cut, up));
        packs.push((pack.to_string(), holds));
    }
    // "UP" CHECKED ON THE NODE: every piece of a package judged up is asked for (a GET), and a package with any piece
    // the node does not serve is sent after all — the live entries say where pieces SHOULD be, not that they are (10-31:
    // a publish wrote entries for an archived build's pieces it had skipped, and the next one took those entries as up).
    {
        let up_refs: Vec<&Piece> = cuts.iter().filter(|c| c.3).flat_map(|c| c.2.pieces.iter()).collect();
        let asked = up_refs.len();
        let absent = not_served(&ws, &up_refs).await?;
        drop(up_refs);
        let mut resent = 0;
        for c in cuts.iter_mut().filter(|c| c.3) {
            if c.2.pieces.iter().any(|p| absent.contains(&p.address)) {
                c.3 = false;
                resent += 1;
            }
        }
        println!("already up: {} package(s) checked on the node ({} pieces), {resent} not all served — sent", cuts.iter().filter(|c| c.3).count() + resent, asked);
    }
    let sending = |cuts: &Vec<(String, String, Cut, bool)>| -> Vec<(usize, usize)> {
        cuts.iter().enumerate().filter(|(_, c)| !c.3).flat_map(|(i, c)| (0..c.2.pieces.len()).map(move |j| (i, j))).collect()
    };
    let package_of = |cuts: &[(String, String, Cut, bool)], address: &str| -> String {
        cuts.iter().find(|c| c.2.pieces.iter().any(|p| p.address == address)).map_or_else(|| "?".into(), |c| c.0.clone())
    };
    let t = Instant::now();
    let all_ix = sending(&cuts);
    let mut missing = {
        let refs: Vec<&Piece> = all_ix.iter().map(|&(i, j)| &cuts[i].2.pieces[j]).collect();
        let rebuildable = |missing: &std::collections::HashSet<String>| cuts.iter().filter(|c| !c.3).all(|c| c.2.pieces.iter().filter(|p| !missing.contains(&p.address)).count() >= c.2.k);
        put_all(&ws, &refs, |a| package_of(&cuts, a), rebuildable).await?
    };
    println!("pieces: {} of {} accepted in {} ms", all_ix.len() - missing.len(), all_ix.len(), t.elapsed().as_millis());
    // SERVED, not only accepted: every accepted piece asked for again (a GET) — a PUT's ack can come before the node
    // serves it, and a page loaded then is answered "not found". Those put again, until each is served (or said).
    for round in 1..=3 {
        let accepted: Vec<&Piece> = all_ix.iter().map(|&(i, j)| &cuts[i].2.pieces[j]).filter(|p| !missing.contains(&p.address)).collect();
        let unserved = not_served(&ws, &accepted).await?;
        if unserved.is_empty() {
            println!("pieces: all {} accepted ones served", accepted.len());
            break;
        }
        println!("pieces: {} accepted but not served yet (round {round}): put again", unserved.len());
        let again: Vec<&Piece> = accepted.into_iter().filter(|p| unserved.contains(&p.address)).collect();
        let still = put_all(&ws, &again, |a| package_of(&cuts, a), |_| false).await?;
        if round == 3 {
            missing.extend(still);
            missing.extend(not_served(&ws, &again).await?);
        }
    }
    // FINDABLE FROM ANOTHER NODE (FIND_WS — not the publisher's own, which serves every piece from its own store):
    // a lookup is ROUTED to the peers nearest a piece's address, never to the publisher; peers there that are full
    // refuse it or never keep it, and then nobody finds it (v401, 10-18: 219 of its pieces could not be found from
    // the owner's node while B held every one). A piece not found there is PLACED ELSEWHERE — its salt moved, its
    // address with it — put again and asked again, up to FIND_ROUNDS times (10-18: v404's auth, identity and members
    // had all 9 pieces unfindable from the owner's node hours after a 4-round release: the page ran the version before).
    if let Ok(find_ws) = std::env::var("FIND_WS") {
        const FIND_ROUNDS: u32 = 8;
        for round in 1..=FIND_ROUNDS {
            let ix: Vec<(usize, usize)> = all_ix.iter().copied().filter(|&(i, j)| !missing.contains(&cuts[i].2.pieces[j].address)).collect();
            let lost = {
                let refs: Vec<&Piece> = ix.iter().map(|&(i, j)| &cuts[i].2.pieces[j]).collect();
                not_served_within(&find_ws, &refs, Duration::from_secs(120)).await?
            };
            println!("findable from another node (round {round}): {} of {}", ix.len() - lost.len(), ix.len());
            if lost.is_empty() || round == FIND_ROUNDS {
                if !lost.is_empty() {
                    println!("pieces: {} still not findable from another node after {FIND_ROUNDS} placements", lost.len());
                }
                break;
            }
            // Each not found: placed elsewhere (its next salt), and put.
            let mut moved = Vec::new();
            for &(i, j) in &ix {
                let p = &cuts[i].2.pieces[j];
                if lost.contains(&p.address) {
                    let next = placed(&webapp_code, &p.bytes, p.salt + 1)?;
                    cuts[i].2.pieces[j] = next;
                    moved.push((i, j));
                }
            }
            let refs: Vec<&Piece> = moved.iter().map(|&(i, j)| &cuts[i].2.pieces[j]).collect();
            let refused = put_all(&ws, &refs, |a| package_of(&cuts, a), |_| false).await?;
            missing.extend(refused);
        }
    }
    // RACING needs any k of a package's k + m pieces: a package with fewer accepted cannot be rebuilt, so nothing that
    // names it is published. One with k or more is fine; the rest are said.
    for (name, _, c, up) in &cuts {
        if *up {
            continue;
        }
        let have = c.pieces.iter().filter(|p| !missing.contains(&p.address)).count();
        if have < c.k {
            bail!("package {name}: only {have} of its {} pieces accepted, fewer than the {} that rebuild it", c.pieces.len(), c.k);
        }
        if have < c.pieces.len() {
            println!("package {name}: {have} of {} pieces accepted (any {} rebuild it)", c.pieces.len(), c.k);
        }
    }
    // The ENTRIES, at the addresses placed. One file per CONTENT: two packages with the same bytes (two configs both
    // `{}`) share it — a path twice in the site's archive makes the node refuse the whole site.
    for (_, kind, c, _) in &cuts {
        let entry_path = format!("p/{}.json", &c.sha[..16]);
        if !entry_files.iter().any(|(p, _)| *p == entry_path) {
            entry_files.push((entry_path, format!(r#"{{ "kind": "{kind}", {} }}"#, entry_fields(c)).into_bytes()));
        }
    }
    // EARLIER IDENTITY BUILDS: each build is a new delegate, and the members on a node stay in the build that made
    // them. The page asks these (newest first) to hand a member over on a PIN its own build does not know. The list
    // is contracts/identity-history, one build per line, appended here when this build is new.
    let history_file = contracts.join("identity-history");
    let this_build = delegate_id(&read(&built.join("identity.wasm"))?);
    let mut history: Vec<String> = std::fs::read_to_string(&history_file).unwrap_or_default().lines().map(str::to_string).filter(|l| !l.is_empty()).collect();
    if history.last() != Some(&this_build) {
        history.push(this_build.clone());
        std::fs::write(&history_file, history.join("\n") + "\n").context("writing contracts/identity-history")?;
    }
    // EVERY earlier build, not the newest few: builds published only to test nodes push a user's real build out of any
    // window (10-05: eight test builds hid the sites' build, and every PIN read as wrong). A build a node never ran answers
    // "missing" at once; the list restarts at a fresh start.
    let prior: Vec<String> = history.iter().rev().filter(|l| **l != this_build).map(|l| format!("\"{l}\"")).collect();
    println!("identity: {} earlier build(s) asked on a PIN it does not know, oldest {}", prior.len(), history.first().map(|l| &l[..12.min(l.len())]).unwrap_or("none"));
    // Each page's NEEDS: every package its code could ask for — its own, the layout's and the theme, and, through
    // them, every package name any of them mentions (a name in a string: over-counting costs a few small reads; missing
    // one would only cost a read later). The loader asks for them all at once when the page opens.
    let names: Vec<&str> = packages.iter().map(|(n, _, _)| n.as_str()).collect();
    let mentions = |src: &str| -> Vec<&str> { names.iter().copied().filter(|n| src.contains(&format!("\"{n}\""))).collect() };
    // The app's PAGES (route → its package): the manifest's `pages`, and where each page's needs start.
    // ACCESS, as any website's routes: every page is PUBLIC (opened by anyone; what each shows is the access rules' —
    // `roles`/`audience` — and a guest is "anyone"), except these, which open only for someone logged in (the loader
    // draws `login-page` there for a visitor, never a dialog).
    // (DOCS too: a document's text is its owner's or its group's sealed table — nothing of it reads for a guest.)
    // (An app with a PUBLIC side is not here: a link to a public note or file opens for anyone — 12-27; its own page sends a
    // guest to its Discover, `where`. CHAT and CONTACT are: their own page is a person's messages and people, and only their
    // Discover is public — the loader's rule.)
    const LOGIN_ONLY: [&str; 12] = ["/studio", "/store", "/settings", "/docs", "/sheets", "/slides", "/chat", "/mail", "/contact", "/nodes", "/usage", "/wallet"];
    let pages: [(&str, &str); 35] = [("/about", "about-page"), ("/bookmarks", "bookmarks"), ("/studio", "studio"), ("/reports", "reports"), ("/docs", "docs"), ("/sheets", "sheets"), ("/slides", "slides"), ("/bundle", "bundle-app"), ("/spaces", "spaces-app"), ("/store", "store"), ("/form", "form"), ("/blog", "blog"), ("/wiki", "wiki"), ("/vote", "vote"), ("/tag", "tag"), ("/nodes", "nodes-app"), ("/usage", "nodes-app"), ("/wallet", "wallet-app"), ("/network", "explorer-app"), ("/explorer", "explorer-app"), ("/paste", "paste"), ("/caption", "caption"), ("/video", "media"), ("/audio", "media"), ("/image", "media"), ("/book", "media"), ("/space", "space-home"), ("/", "home"), ("/settings", "settings"), ("/note", "note"), ("/chat", "chat"), ("/mail", "mail"), ("/contact", "contact"), ("/board", "board"), ("/drive", "drive")];
    let mut needs = Vec::new();
    for (route, page) in pages {
        let mut have: Vec<&str> = vec!["theme", "header", "places-side", "footer", page];
        let mut i = 0;
        while i < have.len() {
            if let Some((_, src)) = sources.iter().find(|(n, _)| n == have[i]) {
                for m in mentions(src) {
                    if !have.contains(&m) {
                        have.push(m);
                    }
                }
            }
            i += 1;
        }
        needs.push(format!("\"{route}\": [{}]", have.iter().map(|n| format!("\"{n}\"")).collect::<Vec<_>>().join(", ")));
    }
    let mut manifest = format!(
        "{{ \"app\": \"Craftworks\",\n  \"theme\": \"theme\",\n  \"layout\": {{ \"header\": [\"header\"], \"side\": [\"places-side\"], \"footer\": [\"footer\"] }},\n  \"pages\": {{ {} }},\n  \"apps\": [ {{ \"name\": \"Note\", \"category\": \"Productivity\", \"views\": [\"personal\", \"shared\", \"public\", \"person\"], \"icon\": \"📝\", \"route\": \"/note\", \"yours\": \"Your notes\", \"needs\": [\"note\"], \"reads\": [\"caption\"], \"about\": \"Quick notes with labels and pins, for you or a whole space.\" }}, {{ \"name\": \"Paste\", \"category\": \"Productivity\", \"views\": [\"personal\", \"public\", \"person\"], \"icon\": \"📄\", \"route\": \"/paste\", \"yours\": \"Your pastes\", \"needs\": [\"text\"], \"kinds\": [\"paste\"], \"about\": \"Share a piece of code or text with a link. It can expire.\" }}, {{ \"name\": \"Sheets\", \"category\": \"Office suite\", \"views\": [\"personal\", \"shared\", \"person\"], \"icon\": \"📊\", \"route\": \"/sheets\", \"yours\": \"Your spreadsheets\", \"needs\": [\"sheet\"], \"about\": \"Spreadsheets you fill in together, with formulas and number formats.\" }}, {{ \"name\": \"Slides\", \"category\": \"Office suite\", \"views\": [\"personal\", \"shared\", \"person\"], \"icon\": \"📽\", \"route\": \"/slides\", \"yours\": \"Your presentations\", \"needs\": [\"slides\"], \"about\": \"Presentations you build together and show full screen.\" }}, {{ \"name\": \"Docs\", \"category\": \"Office suite\", \"views\": [\"personal\", \"shared\", \"person\"], \"icon\": \"📝\", \"route\": \"/docs\", \"yours\": \"Your documents\", \"needs\": [\"doc\"], \"about\": \"Documents you write together, at the same time.\" }}, {{ \"name\": \"Wiki\", \"category\": \"Productivity\", \"views\": [\"personal\", \"shared\", \"public\", \"person\"], \"icon\": \"📖\", \"route\": \"/wiki\", \"yours\": \"Your wiki\", \"needs\": [\"wiki\"], \"reads\": [\"caption\"], \"about\": \"Linked pages that build up what you or your space knows.\" }},{{ \"name\": \"Vote\", \"category\": \"Productivity\", \"views\": [\"personal\", \"shared\", \"public\", \"person\"], \"icon\": \"🗳\", \"route\": \"/vote\", \"yours\": \"Your polls\", \"needs\": [\"vote\"], \"about\": \"Polls and decisions, counted the same way for everyone.\" }},{{ \"name\": \"Form\", \"category\": \"Productivity\", \"views\": [\"personal\", \"shared\", \"public\", \"person\"], \"icon\": \"🗒\", \"route\": \"/form\", \"yours\": \"Your forms\", \"needs\": [\"form\", \"mail\"], \"reads\": [\"caption\"], \"about\": \"Ask questions, collect private answers, see the results.\" }}, {{ \"name\": \"Chat\", \"category\": \"Communication\", \"views\": [\"personal\", \"shared\", \"public\"], \"entry\": \"personal\", \"icon\": \"💬\", \"route\": \"/chat\", \"needs\": [\"chat\"], \"counts\": \"chat\", \"about\": \"Talk to one person, a group, or a whole space in channels.\" }}, {{ \"name\": \"Mail\", \"category\": \"Communication\", \"views\": [\"personal\", \"shared\"], \"icon\": \"📮\", \"route\": \"/mail\", \"needs\": [\"mail\"], \"about\": \"Private letters to anyone, from you or from your space.\" }}, {{ \"name\": \"Contact\", \"category\": \"Communication\", \"views\": [\"personal\", \"shared\", \"public\"], \"icon\": \"👤\", \"route\": \"/contact\", \"yours\": \"Your people\", \"needs\": [\"contact\"], \"about\": \"The people you know: friends, follows and requests.\" }}, {{ \"name\": \"Board\", \"category\": \"Social\", \"views\": [\"personal\", \"shared\", \"public\", \"person\"], \"icon\": \"📋\", \"route\": \"/board\", \"yours\": \"Your posts\", \"needs\": [\"text\"], \"reads\": [\"caption\"], \"about\": \"Posts people vote and comment on, in a space or on your profile.\" }}, {{ \"name\": \"Blog\", \"category\": \"Social\", \"views\": [\"personal\", \"shared\", \"public\", \"person\"], \"icon\": \"✍️\", \"route\": \"/blog\", \"yours\": \"Your blog\", \"needs\": [\"text\"], \"reads\": [\"caption\"], \"about\": \"Write articles and publish them now or later, on your own blog or with others in a space.\" }},{{ \"name\": \"Drive\", \"category\": \"Productivity\", \"views\": [\"personal\", \"shared\", \"public\", \"person\"], \"icon\": \"🗂️\", \"route\": \"/drive\", \"yours\": \"Your Drive\", \"needs\": [\"file\"], \"reads\": [\"*\"], \"about\": \"All your files in folders, yours or shared with a space.\" }}, {{ \"name\": \"Video\", \"category\": \"Media\", \"views\": [\"personal\", \"shared\", \"public\", \"person\"], \"icon\": \"▶️\", \"route\": \"/video\", \"yours\": \"Your channel\", \"needs\": [\"video\"], \"reads\": [\"caption\", \"bundle\"], \"about\": \"Your channel and the ones you follow: films, episodes and shorts.\" }}, {{ \"name\": \"Audio\", \"category\": \"Media\", \"views\": [\"personal\", \"shared\", \"public\", \"person\"], \"icon\": \"🎧\", \"route\": \"/audio\", \"yours\": \"Your library\", \"needs\": [\"audio\"], \"reads\": [\"caption\", \"bundle\"], \"about\": \"Music, podcasts and audiobooks, with lyrics and transcripts.\" }}, {{ \"name\": \"Image\", \"category\": \"Media\", \"views\": [\"personal\", \"shared\", \"public\", \"person\"], \"icon\": \"🖼\", \"route\": \"/image\", \"yours\": \"Your photostream\", \"needs\": [\"image\"], \"about\": \"Your photos and pictures, and those of people you follow.\" }}, {{ \"name\": \"Book\", \"category\": \"Media\", \"views\": [\"personal\", \"shared\", \"public\", \"person\"], \"icon\": \"📚\", \"route\": \"/book\", \"yours\": \"Your shelf\", \"needs\": [\"book\"], \"about\": \"A shelf for your books and comics, read right here.\" }}, {{ \"name\": \"Studio\", \"category\": \"Media\", \"views\": [\"personal\"], \"icon\": \"🎛\", \"route\": \"/studio\", \"yours\": \"Your uploads\", \"needs\": [\"video\", \"audio\", \"image\", \"book\"], \"reads\": [\"caption\"], \"about\": \"Manage everything you uploaded: details, covers, who sees it, comments and numbers.\" }}, {{ \"name\": \"Caption\", \"category\": \"Media\", \"views\": [\"personal\", \"shared\", \"public\", \"person\"], \"icon\": \"🔤\", \"route\": \"/caption\", \"yours\": \"Your captions\", \"needs\": [\"caption\"], \"reads\": [\"video\", \"audio\"], \"about\": \"Write subtitles and lyrics for any video or track.\" }}, {{ \"name\": \"Nodes\", \"category\": \"System\", \"views\": [\"personal\"], \"icon\": \"🖥️\", \"route\": \"/nodes\", \"needs\": [], \"about\": \"Your machines and their work: what each keeps and proves, your witness seat, the data you used.\" }}, {{ \"name\": \"Wallet\", \"category\": \"System\", \"views\": [\"personal\"], \"icon\": \"👛\", \"route\": \"/wallet\", \"needs\": [], \"about\": \"Your money: balances, payments, what you earned and what you give.\" }}, {{ \"name\": \"Network\", \"category\": \"System\", \"views\": [\"personal\"], \"icon\": \"🌐\", \"route\": \"/network\", \"needs\": [], \"about\": \"The network's public records: clock, statements, the witness lot and queue, registries.\" }}, {{ \"name\": \"Bookmarks\", \"category\": \"Productivity\", \"views\": [\"personal\", \"shared\", \"public\", \"person\"], \"icon\": \"🔖\", \"route\": \"/bookmarks\", \"yours\": \"Your bookmarks\", \"needs\": [\"link\"], \"reads\": [\"*\"], \"about\": \"Links from Freenet and the web, your folders and playlists, and everything you saved in any app.\" }}, {{ \"name\": \"Bundle\", \"category\": \"Media\", \"views\": [\"personal\", \"shared\", \"public\", \"person\"], \"icon\": \"🧺\", \"route\": \"/bundle\", \"yours\": \"Your bundles\", \"needs\": [\"bundle\"], \"reads\": [\"caption\"], \"about\": \"Put anything together in order: an album, a course, a collection.\" }}, {{ \"name\": \"Space\", \"category\": \"System\", \"views\": [\"personal\"], \"always\": true, \"icon\": \"🏘️\", \"route\": \"/spaces\", \"needs\": [], \"about\": \"Make or join a space, and choose what it can do.\" }}, {{ \"name\": \"App Store\", \"category\": \"System\", \"views\": [\"personal\"], \"always\": true, \"icon\": \"🛍️\", \"route\": \"/store\", \"needs\": [], \"about\": \"Add an app, or remove one you do not use.\" }}, {{ \"name\": \"Settings\", \"category\": \"System\", \"views\": [\"personal\", \"shared\"], \"always\": true, \"icon\": \"⚙️\", \"route\": \"/settings\", \"needs\": [], \"about\": \"Your account, devices and permissions.\" }} ],\n  \"framed\": {{ \"studio\": [\"app-settings.href\", \"bulk.edit\", \"bulk.remove\", \"bulk.seen\", \"catalog.names\", \"conversation.asked\", \"conversation.cancelJoin\", \"conversation.joinOpen\", \"directory.faceEl\", \"directory.handle\", \"directory.levelOf\", \"directory.name\", \"directory.nameEl\", \"directory.shown\", \"directory.vouchedOf\", \"edge.labels\", \"edge.people\", \"edge.pins\", \"edge.prefs\", \"files.adopt\", \"files.get\", \"files.put\", \"files.range\", \"items.appOf\", \"items.attach\", \"items.attached\", \"items.boardOf\", \"items.comment\", \"items.editItem\", \"items.feed\", \"items.following\", \"items.get\", \"items.history\", \"items.homeIdOf\", \"items.inPlaces\", \"items.isNsfw\", \"items.linkOf\", \"items.list\", \"items.mayWriteOn\", \"items.normalTags\", \"items.nsfwShown\", \"items.onChange\", \"items.outsideOf\", \"items.pageOf\", \"items.placeOf\", \"items.publicIn\", \"items.publicSpace\", \"items.publicSpaces\", \"items.refOf\", \"items.remove\", \"items.signal\", \"items.spaceIdOf\", \"items.submit\", \"items.tagsOf\", \"items.thread\", \"items.uploadPlace\", \"items.visible\", \"items.vote\", \"moderation.lists\", \"node.hex\", \"node.newHex\", \"now-playing.hush\", \"now-playing.inSight\", \"now-playing.lend\", \"now-playing.lent\", \"now-playing.media\", \"now-playing.onChange\", \"now-playing.play\", \"now-playing.seek\", \"now-playing.set\", \"now-playing.showQueue\", \"now-playing.step\", \"now-playing.toggle\", \"now-playing.watchSight\", \"person.mentionable\", \"person.open\", \"person.openMention\", \"person.shown\", \"publishing.begin\", \"publishing.forget\", \"publishing.list\", \"publishing.onChange\", \"publishing.result\", \"publishing.retry\", \"roles.mayWrite\", \"roles.of\", \"roles.ofPublic\", \"roles.personalPolicy\", \"share.groups\", \"share.isShared\", \"share.moveTo\", \"share.open\", \"share.parentId\", \"share.people\", \"share.setAudience\", \"space.account\", \"space.find\", \"space.isGroup\", \"space.loginNeeded\", \"space.me\", \"space.mine\", \"space.shared\", \"space.shown\", \"usage.trackItem\", \"video-studio.make\", \"video-studio.probe\"], \"sheets\": [\"app-settings.href\", \"catalog.names\", \"codoc.create\", \"codoc.mark\", \"codoc.set\", \"codoc.splice\", \"codoc.state\", \"conversation.asked\", \"conversation.cancelJoin\", \"conversation.joinOpen\", \"directory.faceEl\", \"directory.handle\", \"directory.levelOf\", \"directory.name\", \"directory.nameEl\", \"directory.shown\", \"directory.vouchedOf\", \"edge.labels\", \"edge.people\", \"edge.pins\", \"edge.prefs\", \"files.adopt\", \"files.get\", \"files.put\", \"files.range\", \"items.appOf\", \"items.attach\", \"items.attached\", \"items.boardOf\", \"items.editItem\", \"items.feed\", \"items.following\", \"items.get\", \"items.history\", \"items.inPlaces\", \"items.isNsfw\", \"items.linkOf\", \"items.list\", \"items.mayWriteOn\", \"items.normalTags\", \"items.nsfwShown\", \"items.onChange\", \"items.outsideOf\", \"items.pageOf\", \"items.placeOf\", \"items.publicIn\", \"items.publicSpace\", \"items.publicSpaces\", \"items.refOf\", \"items.remove\", \"items.signal\", \"items.spaceIdOf\", \"items.submit\", \"items.tagsOf\", \"items.uploadPlace\", \"items.visible\", \"items.vote\", \"moderation.lists\", \"node.hex\", \"node.newHex\", \"now-playing.hush\", \"now-playing.inSight\", \"now-playing.lend\", \"now-playing.lent\", \"now-playing.media\", \"now-playing.onChange\", \"now-playing.play\", \"now-playing.seek\", \"now-playing.set\", \"now-playing.showQueue\", \"now-playing.step\", \"now-playing.toggle\", \"now-playing.watchSight\", \"person.mentionable\", \"person.open\", \"person.openMention\", \"person.shown\", \"publishing.begin\", \"publishing.forget\", \"publishing.list\", \"publishing.onChange\", \"publishing.result\", \"publishing.retry\", \"roles.mayWrite\", \"roles.of\", \"roles.ofPublic\", \"roles.personalPolicy\", \"share.groups\", \"share.isShared\", \"share.moveTo\", \"share.open\", \"share.parentId\", \"space.account\", \"space.find\", \"space.isGroup\", \"space.loginNeeded\", \"space.me\", \"space.mine\", \"space.shared\", \"space.shown\", \"usage.trackItem\", \"video-studio.make\", \"video-studio.probe\"], \"slides\": [\"app-settings.href\", \"catalog.names\", \"codoc.create\", \"codoc.mark\", \"codoc.set\", \"codoc.splice\", \"codoc.state\", \"conversation.asked\", \"conversation.cancelJoin\", \"conversation.joinOpen\", \"directory.faceEl\", \"directory.handle\", \"directory.levelOf\", \"directory.name\", \"directory.nameEl\", \"directory.shown\", \"directory.vouchedOf\", \"edge.labels\", \"edge.people\", \"edge.pins\", \"edge.prefs\", \"files.adopt\", \"files.get\", \"files.put\", \"files.range\", \"items.appOf\", \"items.attach\", \"items.attached\", \"items.boardOf\", \"items.editItem\", \"items.feed\", \"items.following\", \"items.get\", \"items.history\", \"items.inPlaces\", \"items.isNsfw\", \"items.linkOf\", \"items.list\", \"items.mayWriteOn\", \"items.normalTags\", \"items.nsfwShown\", \"items.onChange\", \"items.outsideOf\", \"items.pageOf\", \"items.placeOf\", \"items.publicIn\", \"items.publicSpace\", \"items.publicSpaces\", \"items.refOf\", \"items.remove\", \"items.signal\", \"items.spaceIdOf\", \"items.submit\", \"items.tagsOf\", \"items.uploadPlace\", \"items.visible\", \"items.vote\", \"moderation.lists\", \"node.hex\", \"node.newHex\", \"now-playing.hush\", \"now-playing.inSight\", \"now-playing.lend\", \"now-playing.lent\", \"now-playing.media\", \"now-playing.onChange\", \"now-playing.play\", \"now-playing.seek\", \"now-playing.set\", \"now-playing.showQueue\", \"now-playing.step\", \"now-playing.toggle\", \"now-playing.watchSight\", \"person.mentionable\", \"person.open\", \"person.openMention\", \"person.shown\", \"publishing.begin\", \"publishing.forget\", \"publishing.list\", \"publishing.onChange\", \"publishing.result\", \"publishing.retry\", \"roles.mayWrite\", \"roles.of\", \"roles.ofPublic\", \"roles.personalPolicy\", \"share.groups\", \"share.isShared\", \"share.moveTo\", \"share.open\", \"share.parentId\", \"space.account\", \"space.find\", \"space.isGroup\", \"space.loginNeeded\", \"space.me\", \"space.mine\", \"space.shared\", \"space.shown\", \"usage.trackItem\", \"video-studio.make\", \"video-studio.probe\"], \"docs\": [\"app-settings.href\", \"catalog.names\", \"codoc.create\", \"codoc.mark\", \"codoc.set\", \"codoc.splice\", \"codoc.state\", \"conversation.asked\", \"conversation.cancelJoin\", \"conversation.joinOpen\", \"directory.faceEl\", \"directory.handle\", \"directory.levelOf\", \"directory.name\", \"directory.nameEl\", \"directory.shown\", \"directory.vouchedOf\", \"edge.labels\", \"edge.people\", \"edge.pins\", \"edge.prefs\", \"files.adopt\", \"files.get\", \"files.put\", \"files.range\", \"items.appOf\", \"items.attach\", \"items.attached\", \"items.boardOf\", \"items.editItem\", \"items.feed\", \"items.following\", \"items.get\", \"items.history\", \"items.inPlaces\", \"items.isNsfw\", \"items.linkOf\", \"items.list\", \"items.mayWriteOn\", \"items.normalTags\", \"items.nsfwShown\", \"items.onChange\", \"items.outsideOf\", \"items.pageOf\", \"items.placeOf\", \"items.publicIn\", \"items.publicSpace\", \"items.publicSpaces\", \"items.refOf\", \"items.remove\", \"items.signal\", \"items.spaceIdOf\", \"items.submit\", \"items.tagsOf\", \"items.uploadPlace\", \"items.visible\", \"items.vote\", \"moderation.lists\", \"node.hex\", \"node.newHex\", \"now-playing.hush\", \"now-playing.inSight\", \"now-playing.lend\", \"now-playing.lent\", \"now-playing.media\", \"now-playing.onChange\", \"now-playing.play\", \"now-playing.seek\", \"now-playing.set\", \"now-playing.showQueue\", \"now-playing.step\", \"now-playing.toggle\", \"now-playing.watchSight\", \"person.mentionable\", \"person.open\", \"person.openMention\", \"person.shown\", \"publishing.begin\", \"publishing.forget\", \"publishing.list\", \"publishing.onChange\", \"publishing.result\", \"publishing.retry\", \"roles.mayWrite\", \"roles.of\", \"roles.ofPublic\", \"roles.personalPolicy\", \"share.groups\", \"share.isShared\", \"share.moveTo\", \"share.open\", \"share.parentId\", \"space.account\", \"space.find\", \"space.isGroup\", \"space.loginNeeded\", \"space.me\", \"space.mine\", \"space.shared\", \"space.shown\", \"usage.trackItem\", \"video-studio.make\", \"video-studio.probe\"], \"vote\": [\"app-settings.href\", \"conversation.asked\", \"conversation.cancelJoin\", \"conversation.joinOpen\", \"directory.levelOf\", \"directory.name\", \"directory.nameEl\", \"directory.shown\", \"directory.vouchedOf\", \"edge.people\", \"items.feed\", \"items.get\", \"items.inPlaces\", \"items.linkOf\", \"items.pageOf\", \"items.publicIn\", \"items.publicSpace\", \"items.publicSpaces\", \"items.submit\", \"node.newHex\", \"roles.mayWrite\", \"roles.of\", \"roles.ofPublic\", \"roles.personalPolicy\", \"space.loginNeeded\", \"space.madeBy\", \"space.me\", \"space.mine\", \"space.shown\", \"vote-tally.CHOICES\", \"vote-tally.DEPTH\", \"vote-tally.createPoll\", \"vote-tally.delegationChains\", \"vote-tally.graphOf\", \"vote-tally.inSpace\", \"vote-tally.normalizePoll\", \"vote-tally.outcomeText\", \"vote-tally.participation\", \"vote-tally.pollView\", \"vote-tally.setOpen\", \"vote-tally.spaceOf\", \"vote-tally.vote\"], \"form\": [\"app-settings.href\", \"catalog.names\", \"conversation.asked\", \"conversation.cancelJoin\", \"conversation.joinOpen\", \"conversation.mail\", \"conversation.mailbox\", \"directory.faceEl\", \"directory.handle\", \"directory.levelOf\", \"directory.name\", \"directory.nameEl\", \"directory.shown\", \"directory.vouchedOf\", \"edge.labels\", \"edge.people\", \"edge.pins\", \"edge.prefs\", \"files.adopt\", \"files.get\", \"files.put\", \"files.range\", \"items.appOf\", \"items.attach\", \"items.attached\", \"items.boardOf\", \"items.editItem\", \"items.feed\", \"items.following\", \"items.get\", \"items.history\", \"items.inPlaces\", \"items.isNsfw\", \"items.linkOf\", \"items.list\", \"items.mayWriteOn\", \"items.normalTags\", \"items.nsfwShown\", \"items.onChange\", \"items.outsideOf\", \"items.pageOf\", \"items.placeOf\", \"items.publicIn\", \"items.publicSpace\", \"items.publicSpaces\", \"items.refOf\", \"items.remove\", \"items.signal\", \"items.spaceIdOf\", \"items.submit\", \"items.tagsOf\", \"items.uploadPlace\", \"items.visible\", \"items.vote\", \"moderation.lists\", \"node.hex\", \"node.newHex\", \"now-playing.hush\", \"now-playing.inSight\", \"now-playing.lend\", \"now-playing.lent\", \"now-playing.media\", \"now-playing.onChange\", \"now-playing.play\", \"now-playing.seek\", \"now-playing.set\", \"now-playing.showQueue\", \"now-playing.step\", \"now-playing.toggle\", \"now-playing.watchSight\", \"person.mentionable\", \"person.open\", \"person.openMention\", \"person.shown\", \"publishing.begin\", \"publishing.forget\", \"publishing.list\", \"publishing.onChange\", \"publishing.result\", \"publishing.retry\", \"roles.allows\", \"roles.credToCite\", \"roles.mayWrite\", \"roles.of\", \"roles.ofPublic\", \"roles.personalPolicy\", \"share.groups\", \"share.isShared\", \"share.moveTo\", \"share.open\", \"share.parentId\", \"space.account\", \"space.find\", \"space.isGroup\", \"space.loginNeeded\", \"space.madeBy\", \"space.me\", \"space.mine\", \"space.shared\", \"space.shown\", \"usage.trackItem\", \"video-studio.make\", \"video-studio.probe\"], \"wiki\": [\"app-settings.href\", \"catalog.names\", \"conversation.asked\", \"conversation.cancelJoin\", \"conversation.joinOpen\", \"directory.faceEl\", \"directory.handle\", \"directory.levelOf\", \"directory.name\", \"directory.nameEl\", \"directory.shown\", \"directory.vouchedOf\", \"edge.labels\", \"edge.people\", \"edge.pins\", \"edge.prefs\", \"files.adopt\", \"files.get\", \"files.put\", \"files.range\", \"items.appOf\", \"items.attach\", \"items.attached\", \"items.boardOf\", \"items.editItem\", \"items.feed\", \"items.following\", \"items.get\", \"items.history\", \"items.inPlaces\", \"items.isNsfw\", \"items.linkOf\", \"items.list\", \"items.mayWriteOn\", \"items.normalTags\", \"items.nsfwShown\", \"items.onChange\", \"items.outsideOf\", \"items.pageOf\", \"items.placeOf\", \"items.publicIn\", \"items.publicSpace\", \"items.publicSpaces\", \"items.refOf\", \"items.remove\", \"items.signal\", \"items.spaceIdOf\", \"items.submit\", \"items.tagsOf\", \"items.uploadPlace\", \"items.visible\", \"items.vote\", \"moderation.lists\", \"node.hex\", \"node.newHex\", \"now-playing.hush\", \"now-playing.inSight\", \"now-playing.lend\", \"now-playing.lent\", \"now-playing.media\", \"now-playing.onChange\", \"now-playing.play\", \"now-playing.seek\", \"now-playing.set\", \"now-playing.showQueue\", \"now-playing.step\", \"now-playing.toggle\", \"now-playing.watchSight\", \"person.mentionable\", \"person.open\", \"person.openMention\", \"person.shown\", \"publishing.begin\", \"publishing.forget\", \"publishing.list\", \"publishing.onChange\", \"publishing.result\", \"publishing.retry\", \"roles.mayWrite\", \"roles.of\", \"roles.ofPublic\", \"roles.personalPolicy\", \"share.groups\", \"share.isShared\", \"share.moveTo\", \"share.open\", \"share.parentId\", \"space.account\", \"space.find\", \"space.isGroup\", \"space.loginNeeded\", \"space.madeBy\", \"space.me\", \"space.mine\", \"space.shared\", \"space.shown\", \"usage.trackItem\", \"video-studio.make\", \"video-studio.probe\", \"wiki-pages.backlinks\", \"wiki-pages.cleanTitle\", \"wiki-pages.copyToMine\", \"wiki-pages.joinSections\", \"wiki-pages.linkify\", \"wiki-pages.normTitle\", \"wiki-pages.of\", \"wiki-pages.planSection\", \"wiki-pages.planWhole\", \"wiki-pages.propose\", \"wiki-pages.tree\"], \"note\": [\"app-settings.href\", \"catalog.names\", \"catalog.read\", \"conversation.asked\", \"conversation.cancelJoin\", \"conversation.joinLevel\", \"conversation.joinOpen\", \"directory.faceEl\", \"directory.handle\", \"directory.levelOf\", \"directory.name\", \"directory.nameEl\", \"directory.shown\", \"directory.vouchedOf\", \"edge.labels\", \"edge.people\", \"edge.pins\", \"edge.prefs\", \"editions.section\", \"files.adopt\", \"files.get\", \"files.put\", \"files.range\", \"items.appOf\", \"items.attach\", \"items.attached\", \"items.boardOf\", \"items.comment\", \"items.editItem\", \"items.feed\", \"items.following\", \"items.get\", \"items.history\", \"items.inPlaces\", \"items.isNsfw\", \"items.linkOf\", \"items.list\", \"items.mayWriteOn\", \"items.normalTags\", \"items.nsfwShown\", \"items.onChange\", \"items.outsideOf\", \"items.pageOf\", \"items.placeOf\", \"items.publicIn\", \"items.publicSpace\", \"items.publicSpaces\", \"items.refOf\", \"items.remove\", \"items.signal\", \"items.spaceIdOf\", \"items.submit\", \"items.tagsOf\", \"items.thread\", \"items.uploadPlace\", \"items.view\", \"items.visible\", \"items.vote\", \"moderation.lists\", \"node.hex\", \"node.newHex\", \"now-playing.enqueue\", \"now-playing.hush\", \"now-playing.inSight\", \"now-playing.keyOf\", \"now-playing.lend\", \"now-playing.lent\", \"now-playing.media\", \"now-playing.onChange\", \"now-playing.play\", \"now-playing.playAll\", \"now-playing.seek\", \"now-playing.set\", \"now-playing.showQueue\", \"now-playing.step\", \"now-playing.takeBack\", \"now-playing.toggle\", \"now-playing.watchSight\", \"person.mentionable\", \"person.open\", \"person.openMention\", \"person.shown\", \"publishing.begin\", \"publishing.forget\", \"publishing.list\", \"publishing.onChange\", \"publishing.result\", \"publishing.retry\", \"roles.allows\", \"roles.mayWrite\", \"roles.of\", \"roles.ofPublic\", \"roles.personalPolicy\", \"share.groups\", \"share.isShared\", \"share.moveTo\", \"share.open\", \"share.parentId\", \"space.account\", \"space.find\", \"space.isGroup\", \"space.loginNeeded\", \"space.me\", \"space.mine\", \"space.shared\", \"space.shown\", \"usage.level\", \"usage.mayOpen\", \"usage.opened\", \"usage.played\", \"usage.reaches\", \"usage.reading\", \"usage.track\", \"usage.trackItem\", \"usage.watch\", \"video-studio.MANIFEST\", \"video-studio.make\", \"video-studio.probe\", \"video-studio.progress\"], \"board\": [\"activity.showing\", \"app-settings.href\", \"catalog.names\", \"catalog.read\", \"conversation.asked\", \"conversation.cancelJoin\", \"conversation.joinLevel\", \"conversation.joinOpen\", \"directory.faceEl\", \"directory.handle\", \"directory.levelOf\", \"directory.name\", \"directory.nameEl\", \"directory.shown\", \"directory.vouchedOf\", \"edge.labels\", \"edge.people\", \"edge.pins\", \"edge.prefs\", \"editions.section\", \"files.adopt\", \"files.get\", \"files.put\", \"files.range\", \"items.appOf\", \"items.attach\", \"items.attached\", \"items.boardOf\", \"items.comment\", \"items.editItem\", \"items.feed\", \"items.following\", \"items.get\", \"items.history\", \"items.inPlaces\", \"items.isNsfw\", \"items.linkOf\", \"items.list\", \"items.mayWriteOn\", \"items.normalTags\", \"items.nsfwShown\", \"items.onChange\", \"items.outsideOf\", \"items.pageOf\", \"items.placeOf\", \"items.publicIn\", \"items.publicSpace\", \"items.publicSpaces\", \"items.refOf\", \"items.remove\", \"items.signal\", \"items.spaceIdOf\", \"items.submit\", \"items.tagsOf\", \"items.thread\", \"items.uploadPlace\", \"items.view\", \"items.visible\", \"items.vote\", \"moderation.lists\", \"node.hex\", \"node.newHex\", \"now-playing.enqueue\", \"now-playing.hush\", \"now-playing.inSight\", \"now-playing.keyOf\", \"now-playing.lend\", \"now-playing.lent\", \"now-playing.media\", \"now-playing.onChange\", \"now-playing.play\", \"now-playing.playAll\", \"now-playing.seek\", \"now-playing.set\", \"now-playing.showQueue\", \"now-playing.step\", \"now-playing.takeBack\", \"now-playing.toggle\", \"now-playing.watchSight\", \"person.mentionable\", \"person.open\", \"person.openMention\", \"person.shown\", \"publishing.begin\", \"publishing.forget\", \"publishing.list\", \"publishing.onChange\", \"publishing.result\", \"publishing.retry\", \"roles.mayWrite\", \"roles.of\", \"roles.ofPublic\", \"roles.personalPolicy\", \"share.groups\", \"share.isShared\", \"share.moveTo\", \"share.open\", \"share.parentId\", \"space.account\", \"space.board\", \"space.find\", \"space.isGroup\", \"space.loginNeeded\", \"space.me\", \"space.mine\", \"space.shared\", \"space.shown\", \"usage.level\", \"usage.mayOpen\", \"usage.opened\", \"usage.played\", \"usage.reaches\", \"usage.reading\", \"usage.track\", \"usage.trackItem\", \"usage.watch\", \"video-studio.MANIFEST\", \"video-studio.make\", \"video-studio.probe\", \"video-studio.progress\"], \"blog\": [\"app-settings.href\", \"blog-press.approve\", \"blog-press.around\", \"blog-press.categoryTag\", \"blog-press.coverOf\", \"blog-press.drafts\", \"blog-press.find\", \"blog-press.front\", \"blog-press.headingsOf\", \"blog-press.isArticle\", \"blog-press.mayEdit\", \"blog-press.needsReview\", \"blog-press.publish\", \"blog-press.readingTime\", \"blog-press.review\", \"blog-press.saveDraft\", \"blog-press.setFront\", \"blog-press.totals\", \"catalog.names\", \"catalog.read\", \"conversation.asked\", \"conversation.cancelJoin\", \"conversation.joinLevel\", \"conversation.joinOpen\", \"directory.faceEl\", \"directory.handle\", \"directory.levelOf\", \"directory.name\", \"directory.nameEl\", \"directory.shown\", \"directory.vouchedOf\", \"edge.labels\", \"edge.people\", \"edge.pins\", \"edge.prefs\", \"editions.section\", \"files.adopt\", \"files.get\", \"files.put\", \"files.range\", \"items.appOf\", \"items.attach\", \"items.attached\", \"items.boardOf\", \"items.comment\", \"items.editItem\", \"items.feed\", \"items.following\", \"items.get\", \"items.history\", \"items.inPlaces\", \"items.isNsfw\", \"items.linkOf\", \"items.list\", \"items.mayWriteOn\", \"items.normalTags\", \"items.nsfwShown\", \"items.onChange\", \"items.outsideOf\", \"items.pageOf\", \"items.placeOf\", \"items.publicIn\", \"items.publicSpace\", \"items.publicSpaces\", \"items.refOf\", \"items.remove\", \"items.signal\", \"items.spaceIdOf\", \"items.submit\", \"items.tagsOf\", \"items.thread\", \"items.uploadPlace\", \"items.view\", \"items.visible\", \"items.vote\", \"moderation.lists\", \"node.hex\", \"node.newHex\", \"now-playing.enqueue\", \"now-playing.hush\", \"now-playing.inSight\", \"now-playing.keyOf\", \"now-playing.lend\", \"now-playing.lent\", \"now-playing.media\", \"now-playing.onChange\", \"now-playing.play\", \"now-playing.playAll\", \"now-playing.seek\", \"now-playing.set\", \"now-playing.showQueue\", \"now-playing.step\", \"now-playing.takeBack\", \"now-playing.toggle\", \"now-playing.watchSight\", \"person.mentionable\", \"person.open\", \"person.openMention\", \"person.shown\", \"publishing.begin\", \"publishing.forget\", \"publishing.list\", \"publishing.onChange\", \"publishing.result\", \"publishing.retry\", \"roles.mayWrite\", \"roles.of\", \"roles.ofPublic\", \"roles.personalPolicy\", \"share.groups\", \"share.isShared\", \"share.moveTo\", \"share.open\", \"share.parentId\", \"space.account\", \"space.find\", \"space.isGroup\", \"space.loginNeeded\", \"space.me\", \"space.mine\", \"space.shared\", \"space.shown\", \"usage.level\", \"usage.mayOpen\", \"usage.opened\", \"usage.played\", \"usage.reaches\", \"usage.reading\", \"usage.track\", \"usage.trackItem\", \"usage.watch\", \"video-studio.MANIFEST\", \"video-studio.make\", \"video-studio.probe\", \"video-studio.progress\"], \"media\": [\"app-settings.href\", \"bulk.edit\", \"catalog.check\", \"catalog.known\", \"catalog.names\", \"catalog.read\", \"conversation.asked\", \"conversation.cancelJoin\", \"conversation.joinLevel\", \"conversation.joinOpen\", \"directory.faceEl\", \"directory.handle\", \"directory.levelOf\", \"directory.name\", \"directory.nameEl\", \"directory.shown\", \"directory.vouchedOf\", \"edge.labels\", \"edge.people\", \"edge.pins\", \"edge.prefs\", \"editions.section\", \"files.adopt\", \"files.get\", \"files.put\", \"files.range\", \"items.appOf\", \"items.attach\", \"items.attached\", \"items.boardOf\", \"items.comment\", \"items.editItem\", \"items.feed\", \"items.following\", \"items.front\", \"items.get\", \"items.history\", \"items.inPlaces\", \"items.isNsfw\", \"items.linkOf\", \"items.list\", \"items.mayWriteOn\", \"items.normalTags\", \"items.nsfwShown\", \"items.onChange\", \"items.outsideOf\", \"items.pageOf\", \"items.placeOf\", \"items.publicIn\", \"items.publicSpace\", \"items.publicSpaces\", \"items.refOf\", \"items.remove\", \"items.signal\", \"items.spaceIdOf\", \"items.submit\", \"items.tagsOf\", \"items.thread\", \"items.uploadPlace\", \"items.view\", \"items.visible\", \"items.vote\", \"moderation.lists\", \"node.hex\", \"node.newHex\", \"now-playing.enqueue\", \"now-playing.hush\", \"now-playing.inSight\", \"now-playing.keyOf\", \"now-playing.lend\", \"now-playing.lent\", \"now-playing.media\", \"now-playing.onChange\", \"now-playing.play\", \"now-playing.playAll\", \"now-playing.recent\", \"now-playing.seek\", \"now-playing.set\", \"now-playing.showQueue\", \"now-playing.step\", \"now-playing.takeBack\", \"now-playing.toggle\", \"now-playing.watchSight\", \"person.mentionable\", \"person.open\", \"person.openMention\", \"person.shown\", \"publishing.begin\", \"publishing.forget\", \"publishing.list\", \"publishing.onChange\", \"publishing.result\", \"publishing.retry\", \"requests.ask\", \"requests.list\", \"requests.notThis\", \"requests.one\", \"requests.same\", \"requests.withdraw\", \"roles.mayWrite\", \"roles.of\", \"roles.ofPublic\", \"roles.personalPolicy\", \"share.groups\", \"share.isShared\", \"share.moveTo\", \"share.open\", \"share.parentId\", \"space.account\", \"space.find\", \"space.isGroup\", \"space.loginNeeded\", \"space.me\", \"space.mine\", \"space.shared\", \"space.shown\", \"usage.level\", \"usage.mayOpen\", \"usage.opened\", \"usage.played\", \"usage.reaches\", \"usage.reading\", \"usage.track\", \"usage.trackItem\", \"usage.watch\", \"video-studio.MANIFEST\", \"video-studio.make\", \"video-studio.probe\", \"video-studio.progress\"], \"drive\": [\"app-settings.href\", \"catalog.names\", \"catalog.read\", \"conversation.asked\", \"conversation.cancelJoin\", \"conversation.joinLevel\", \"conversation.joinOpen\", \"directory.faceEl\", \"directory.handle\", \"directory.levelOf\", \"directory.name\", \"directory.nameEl\", \"directory.shown\", \"directory.vouchedOf\", \"edge.labels\", \"edge.people\", \"edge.pins\", \"edge.prefs\", \"editions.section\", \"files.adopt\", \"files.get\", \"files.put\", \"files.range\", \"items.appOf\", \"items.attach\", \"items.attached\", \"items.boardOf\", \"items.comment\", \"items.editItem\", \"items.feed\", \"items.following\", \"items.get\", \"items.history\", \"items.inPlaces\", \"items.isNsfw\", \"items.linkOf\", \"items.list\", \"items.mayWriteOn\", \"items.normalTags\", \"items.nsfwShown\", \"items.onChange\", \"items.outsideOf\", \"items.pageOf\", \"items.placeOf\", \"items.publicIn\", \"items.publicSpace\", \"items.publicSpaces\", \"items.refOf\", \"items.remove\", \"items.signal\", \"items.spaceIdOf\", \"items.submit\", \"items.tagsOf\", \"items.thread\", \"items.uploadPlace\", \"items.view\", \"items.visible\", \"items.vote\", \"moderation.lists\", \"node.hex\", \"node.newHex\", \"now-playing.enqueue\", \"now-playing.hush\", \"now-playing.inSight\", \"now-playing.keyOf\", \"now-playing.lend\", \"now-playing.lent\", \"now-playing.media\", \"now-playing.onChange\", \"now-playing.play\", \"now-playing.playAll\", \"now-playing.seek\", \"now-playing.set\", \"now-playing.showQueue\", \"now-playing.step\", \"now-playing.takeBack\", \"now-playing.toggle\", \"now-playing.watchSight\", \"person.mentionable\", \"person.open\", \"person.openMention\", \"person.shown\", \"publishing.begin\", \"publishing.forget\", \"publishing.list\", \"publishing.onChange\", \"publishing.result\", \"publishing.retry\", \"roles.mayWrite\", \"roles.of\", \"roles.ofPublic\", \"roles.personalPolicy\", \"share.groups\", \"share.isShared\", \"share.moveTo\", \"share.open\", \"share.parentId\", \"space.account\", \"space.find\", \"space.isGroup\", \"space.loginNeeded\", \"space.me\", \"space.mine\", \"space.shared\", \"space.shown\", \"usage.level\", \"usage.mayOpen\", \"usage.opened\", \"usage.played\", \"usage.reaches\", \"usage.reading\", \"usage.track\", \"usage.trackItem\", \"usage.watch\", \"video-studio.MANIFEST\", \"video-studio.make\", \"video-studio.probe\", \"video-studio.progress\"], \"caption\": [\"app-settings.href\", \"catalog.names\", \"conversation.asked\", \"conversation.cancelJoin\", \"conversation.joinOpen\", \"directory.faceEl\", \"directory.handle\", \"directory.levelOf\", \"directory.name\", \"directory.nameEl\", \"directory.shown\", \"directory.vouchedOf\", \"edge.labels\", \"edge.people\", \"edge.pins\", \"edge.prefs\", \"files.adopt\", \"files.get\", \"files.put\", \"files.range\", \"items.appOf\", \"items.attach\", \"items.attached\", \"items.boardOf\", \"items.editItem\", \"items.feed\", \"items.following\", \"items.get\", \"items.history\", \"items.inPlaces\", \"items.isNsfw\", \"items.linkOf\", \"items.list\", \"items.mayWriteOn\", \"items.normalTags\", \"items.nsfwShown\", \"items.onChange\", \"items.outsideOf\", \"items.pageOf\", \"items.placeOf\", \"items.publicIn\", \"items.publicSpace\", \"items.publicSpaces\", \"items.refOf\", \"items.remove\", \"items.signal\", \"items.spaceIdOf\", \"items.submit\", \"items.tagsOf\", \"items.uploadPlace\", \"items.visible\", \"items.vote\", \"moderation.lists\", \"node.hex\", \"node.newHex\", \"now-playing.hush\", \"now-playing.inSight\", \"now-playing.lend\", \"now-playing.lent\", \"now-playing.media\", \"now-playing.onChange\", \"now-playing.play\", \"now-playing.seek\", \"now-playing.set\", \"now-playing.showQueue\", \"now-playing.step\", \"now-playing.toggle\", \"now-playing.watchSight\", \"person.mentionable\", \"person.open\", \"person.openMention\", \"person.shown\", \"publishing.begin\", \"publishing.forget\", \"publishing.list\", \"publishing.onChange\", \"publishing.result\", \"publishing.retry\", \"roles.mayWrite\", \"roles.of\", \"roles.ofPublic\", \"roles.personalPolicy\", \"share.groups\", \"share.isShared\", \"share.moveTo\", \"share.open\", \"share.parentId\", \"space.account\", \"space.find\", \"space.isGroup\", \"space.loginNeeded\", \"space.me\", \"space.mine\", \"space.shared\", \"space.shown\", \"usage.trackItem\", \"video-studio.make\", \"video-studio.probe\"], \"bookmarks\": [\"app-settings.href\", \"catalog.names\", \"catalog.read\", \"conversation.asked\", \"conversation.cancelJoin\", \"conversation.joinLevel\", \"conversation.joinOpen\", \"directory.faceEl\", \"directory.handle\", \"directory.levelOf\", \"directory.name\", \"directory.nameEl\", \"directory.shown\", \"directory.vouchedOf\", \"edge.labels\", \"edge.people\", \"edge.pins\", \"edge.prefs\", \"editions.section\", \"files.adopt\", \"files.get\", \"files.put\", \"files.range\", \"items.appOf\", \"items.attach\", \"items.attached\", \"items.boardOf\", \"items.comment\", \"items.editItem\", \"items.feed\", \"items.following\", \"items.get\", \"items.history\", \"items.inPlaces\", \"items.isNsfw\", \"items.linkOf\", \"items.list\", \"items.mayWriteOn\", \"items.normalTags\", \"items.nsfwShown\", \"items.onChange\", \"items.outsideOf\", \"items.pageOf\", \"items.placeOf\", \"items.publicIn\", \"items.publicSpace\", \"items.publicSpaces\", \"items.refOf\", \"items.remove\", \"items.signal\", \"items.spaceIdOf\", \"items.submit\", \"items.tagsOf\", \"items.thread\", \"items.uploadPlace\", \"items.view\", \"items.visible\", \"items.vote\", \"moderation.lists\", \"node.hex\", \"node.newHex\", \"now-playing.enqueue\", \"now-playing.hush\", \"now-playing.inSight\", \"now-playing.keyOf\", \"now-playing.lend\", \"now-playing.lent\", \"now-playing.media\", \"now-playing.onChange\", \"now-playing.play\", \"now-playing.playAll\", \"now-playing.seek\", \"now-playing.set\", \"now-playing.showQueue\", \"now-playing.step\", \"now-playing.takeBack\", \"now-playing.toggle\", \"now-playing.watchSight\", \"person.mentionable\", \"person.open\", \"person.openMention\", \"person.shown\", \"publishing.begin\", \"publishing.forget\", \"publishing.list\", \"publishing.onChange\", \"publishing.result\", \"publishing.retry\", \"roles.mayWrite\", \"roles.of\", \"roles.ofPublic\", \"roles.personalPolicy\", \"share.groups\", \"share.isShared\", \"share.moveTo\", \"share.open\", \"share.parentId\", \"space.account\", \"space.find\", \"space.isGroup\", \"space.loginNeeded\", \"space.me\", \"space.mine\", \"space.shared\", \"space.shown\", \"usage.level\", \"usage.mayOpen\", \"usage.opened\", \"usage.played\", \"usage.reaches\", \"usage.reading\", \"usage.track\", \"usage.trackItem\", \"usage.watch\", \"video-studio.MANIFEST\", \"video-studio.make\", \"video-studio.probe\", \"video-studio.progress\"], \"bundle-app\": [\"app-settings.href\", \"catalog.names\", \"catalog.read\", \"conversation.asked\", \"conversation.cancelJoin\", \"conversation.joinLevel\", \"conversation.joinOpen\", \"directory.faceEl\", \"directory.handle\", \"directory.levelOf\", \"directory.name\", \"directory.nameEl\", \"directory.shown\", \"directory.vouchedOf\", \"edge.labels\", \"edge.people\", \"edge.pins\", \"edge.prefs\", \"editions.section\", \"files.adopt\", \"files.get\", \"files.put\", \"files.range\", \"items.appOf\", \"items.attach\", \"items.attached\", \"items.boardOf\", \"items.comment\", \"items.editItem\", \"items.feed\", \"items.following\", \"items.get\", \"items.history\", \"items.inPlaces\", \"items.isNsfw\", \"items.linkOf\", \"items.list\", \"items.mayWriteOn\", \"items.normalTags\", \"items.nsfwShown\", \"items.onChange\", \"items.outsideOf\", \"items.pageOf\", \"items.placeOf\", \"items.publicIn\", \"items.publicSpace\", \"items.publicSpaces\", \"items.refOf\", \"items.remove\", \"items.signal\", \"items.spaceIdOf\", \"items.submit\", \"items.tagsOf\", \"items.thread\", \"items.uploadPlace\", \"items.view\", \"items.visible\", \"items.vote\", \"moderation.lists\", \"node.hex\", \"node.newHex\", \"now-playing.enqueue\", \"now-playing.hush\", \"now-playing.inSight\", \"now-playing.keyOf\", \"now-playing.lend\", \"now-playing.lent\", \"now-playing.media\", \"now-playing.onChange\", \"now-playing.play\", \"now-playing.playAll\", \"now-playing.seek\", \"now-playing.set\", \"now-playing.showQueue\", \"now-playing.step\", \"now-playing.takeBack\", \"now-playing.toggle\", \"now-playing.watchSight\", \"person.mentionable\", \"person.open\", \"person.openMention\", \"person.shown\", \"publishing.begin\", \"publishing.forget\", \"publishing.list\", \"publishing.onChange\", \"publishing.result\", \"publishing.retry\", \"roles.mayWrite\", \"roles.of\", \"roles.ofPublic\", \"roles.personalPolicy\", \"share.groups\", \"share.isShared\", \"share.moveTo\", \"share.open\", \"share.parentId\", \"space.account\", \"space.find\", \"space.isGroup\", \"space.loginNeeded\", \"space.me\", \"space.mine\", \"space.shared\", \"space.shown\", \"usage.level\", \"usage.mayOpen\", \"usage.opened\", \"usage.played\", \"usage.reaches\", \"usage.reading\", \"usage.track\", \"usage.trackItem\", \"usage.watch\", \"video-studio.MANIFEST\", \"video-studio.make\", \"video-studio.probe\", \"video-studio.progress\"] }},\n  \"uses\": [\"pins\", \"tags\", \"spaces\", \"mailbox\", \"spacekeys\", \"spacekeys-2\", \"spacekeys-3\", \"spacekeys-4\", \"spacekeys-5\", \"spacekeys-6\", \"spacekeys-7\", \"spacekeys-8\", \"spacekeys-9\", \"reads\", \"people\", \"posts\", \"journal\", \"asks\", \"files\", \"uploads\", \"keypacks\", \"encodes\", \"keep\", \"usage\", \"kept\", \"contrib\", \"keyevents\", \"vouches\", \"tokens\", \"wallet\", \"forms\", \"drafts\", \"installed\", \"yours\", \"appdata\"],\n  \"identity_prior\": [{}],\n  \"identity_build\": \"{}\",\n  \"needs\": {{ {} }},\n  \"packages\": {{\n{}\n  }} }}\n",
        // (Chat keeps its own rail of spaces — Discord's — in its body: no side panel there.)
        pages
            .iter()
            .map(|(r, p)| {
                let mut extra = String::new();
                if LOGIN_ONLY.contains(r) {
                    extra.push_str(", \"access\": \"login\"");
                }
                if extra.is_empty() { format!("\"{r}\": [\"{p}\"]") } else { format!("\"{r}\": {{ \"body\": [\"{p}\"]{extra} }}") }
            })
            .collect::<Vec<_>>()
            .join(", "),
        prior.join(", "),
        this_build,
        needs.join(", "),
        entries.join(",\n")
    );
    if token_off {
        // The token's apps and their pages out of the manifest (nothing links to what has nothing to run).
        const TOKEN_ROUTES: [&str; 5] = ["/nodes", "/usage", "/wallet", "/network", "/explorer"];
        let mut m: serde_json::Value = serde_json::from_str(&manifest).context("the manifest is not JSON")?;
        if let Some(apps) = m["apps"].as_array_mut() {
            apps.retain(|a| !TOKEN_ROUTES.contains(&a["route"].as_str().unwrap_or("")));
        }
        for key in ["pages", "needs"] {
            if let Some(o) = m[key].as_object_mut() {
                o.retain(|r, _| !TOKEN_ROUTES.contains(&r.as_str()));
            }
        }
        manifest = serde_json::to_string(&m)?;
    }
    // THE RUNTIME these packages are built against (`runtime.js`, in the app's own site, step 3 — its sha256): the loader runs no
    // other, a different one being "not yet" (11-03, v454: a page ran this release's packages on the runtime before it).
    {
        let mut m: serde_json::Value = serde_json::from_str(&manifest).context("the manifest is not JSON")?;
        // (Each pack's entry in the manifest itself: read with it, not one more wait.)
        for (pack, holds) in &packs {
            let c = &cuts.iter().find(|c| c.0 == *pack).context("a pack's cut")?.2;
            let mut e: serde_json::Value = serde_json::from_str(&format!("{{ {} }}", entry_fields(c))).context("a pack's entry")?;
            e["holds"] = serde_json::to_value(holds)?;
            m["packs"][pack] = e;
        }
        m["runtime"] = serde_json::Value::String(sha256_hex(&read(&app.join("packages/runtime.js"))?));
        manifest = serde_json::to_string(&m)?;
    }

    // (No VERSION BEFORE is carried: a page runs the version served — d4e9bea removed the loader's fallback to it, and
    // its manifest and entries were carried for no reader since, 11-01. `PREVIOUS_SITE` gives the identity builds the
    // live version knows, above.)

    // 3. The loader's site, then the app's (whose wrapper names the loader's site).
    let sdk = app.join("loader/sdk");
    // The runtimes an app's site before 12-25 asks the loader's site for, by hash (packages/loader.js, "THE RUNTIME"):
    // the releases before this, and this one's. An app's site since then has its own: nothing is added there any more.
    let runtime = read(&app.join("packages/runtime.js"))?;
    let runtime_path = format!("runtime/{}.js", sha256_hex(&runtime));
    let mut runtimes = vec![(runtime_path.clone(), runtime.clone())];
    for f in std::fs::read_dir(app.join("loader/runtime"))? {
        let bytes = read(&f?.path())?;
        runtimes.push((format!("runtime/{}.js", sha256_hex(&bytes)), bytes));
    }
    runtimes.sort();
    runtimes.dedup();
    let (loader_js, trace_js) = (read(&app.join("packages/loader.js"))?, read(&app.join("packages/trace.js"))?);
    let racing: Vec<(&str, Vec<u8>)> = ["served.js", "rto.js", "instrument-vocab.js", "pieces.js", "decoder.wasm"].into_iter().map(|f| Ok((f, read(&sdk.join(f))?))).collect::<Result<_>>()?;
    let mut loader_files: Vec<(&str, &[u8])> = vec![
        ("loader.js", &loader_js),
        // THE RUNTIME's helpers: the page's loader installs them, and an app's frame the same file (FOUNDATION §3).
        ("runtime.js", &runtime),
        ("trace.js", &trace_js),
    ];
    // The racing parts, the SDK's own (tools/sdk-racing-parts.sh).
    loader_files.extend(racing.iter().map(|(p, b)| (*p, b.as_slice())));
    loader_files.extend(runtimes.iter().map(|(p, b)| (p.as_str(), b.as_slice())));
    let loader_web = wire::webapp::app_web(&loader_files).map_err(|e| anyhow::anyhow!(e))?;
    Driver::signer(&ws, as_held(), t0).await?.publish("loader", &site_code, loader_web.clone()).await?;
    // THE APP IS SWITCHED ONLY ONCE THE LOADER's SITE IS THERE: on the node published through, and on every node named in
    // CHECK_NODES (their WebSocket addresses, comma-separated; only read). (12-25, v470: the loader's site never reached
    // the owner's node, the app's did, and nothing opened there.)
    let named = std::env::var("CHECK_NODES").unwrap_or_default();
    for node in std::iter::once(ws.as_str()).chain(named.split(',').map(str::trim).filter(|n| !n.is_empty())) {
        holds(node, &loader_site, &loader_web).await.context("the app's site was NOT switched")?;
    }
    let boot = String::from_utf8(read(&app.join("wrapper/boot.js"))?)?;
    if !boot.contains("__LOADER_SITE__") {
        bail!("wrapper/boot.js has no __LOADER_SITE__ to fill in");
    }
    let boot = boot.replace("__LOADER_SITE__", &loader_site);
    let index_html = read(&app.join("wrapper/index.html"))?;
    let mut files: Vec<(&str, &[u8])> = vec![("index.html", &index_html), ("boot.js", boot.as_bytes()), ("manifest.json", manifest.as_bytes())];
    // THE RUNTIME the manifest names, in the same site as the manifest (wrapper/boot.js `get`): the two arrive together.
    files.push((&runtime_path, &runtime));
    files.extend(entry_files.iter().map(|(p, b)| (p.as_str(), b.as_slice())));
    let app_web = wire::webapp::app_web(&files).map_err(|e| anyhow::anyhow!(e))?;
    println!("manifest: {} B ({} package entries in their own files)", manifest.len(), entry_files.len());
    Driver::signer(&ws, as_held(), t0).await?.publish(&site_name, &site_code, app_web).await?;
    println!("OPEN: /v1/contract/web/{app_site}/");
    println!("SITE {app_site}");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_error_is_about_the_piece_its_words_name() {
        let [ours, other] = [7u8, 8].map(|b| ContractInstanceId::new([b; 32]).encode());
        let in_flight = [ours.clone()].into_iter().collect();
        let live = |key: &str| format!("update error for contract {key}, reason: execution error: compile: unable to make memory executable");
        assert_eq!(named_in(&live(&ours), &in_flight), Some(ours));
        assert_eq!(named_in(&live(&other), &in_flight), None, "a piece that is not in flight");
        assert_eq!(named_in("put failed after 2 peer attempt(s)", &in_flight), None, "no name at all");
    }
}
