//! PIECES SENT: put a few at a time, put again when a peer was busy, and asked for again until the node serves them.
use super::*;

/// The pieces the node does NOT serve: each asked for (a GET, all at once on one connection), and those not answered
/// with their state within 60 s of the last ask — refused, or silent — named by address.
pub(crate) async fn not_served(ws: &str, pieces: &[&Piece]) -> Result<std::collections::HashSet<String>> {
    not_served_within(ws, pieces, Duration::from_secs(60)).await
}
pub(crate) async fn not_served_within(ws: &str, pieces: &[&Piece], wait: Duration) -> Result<std::collections::HashSet<String>> {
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
/// refuses the rest without naming them; what an earlier try left queued stays with its connection, and never counts
/// against the next (12-25: peers silent for 75 s, the second try sent on top of the first one's queue was refused).
/// EVERY PIECE IS FOLLOWED FROM BEFORE IT IS PUT, and `following` keeps its connection open after: see [`Following`].
/// Returns the pieces still unanswered.
pub(crate) async fn put_all(
    ws: &str,
    following: &mut Following,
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
        let mut rest = Ended::default();
        let keys: Vec<String> = owed.keys().cloned().collect();
        for part in keys.chunks(A_CONNECTION) {
            let before = owed.len();
            let ended = put_once(ws, following, part, &mut owed).await?;
            let silent = ended.unanswered > 0 && owed.len() == before;
            rest.and(ended);
            // (A node that took none of these and said nothing: the next part would wait out the same silence.)
            if silent {
                break;
            }
        }
        if owed.is_empty() {
            break;
        }
        eprintln!("{} piece(s) not taken: {} (try {attempt} of {TRIES})", owed.len(), rest.said());
        for p in owed.values() {
            eprintln!("  still owed: {} of package {}, {} B", p.address, package_of(&p.address), p.state.len());
        }
        // Every package can be rebuilt already: the rest are spares, not worth waiting out another silence.
        if rest.unanswered > 0 && enough(&owed.keys().cloned().collect()) {
            break;
        }
    }
    Ok(owed.into_keys().collect())
}

/// WHAT FOLLOWS FOR GOOD TAKES OVER (`FOLLOW_ASK`, `FOLLOW_ANSWER`: two files; unset, nothing is waited for): the site is
/// out, so whoever keeps the list of what the node must hold is asked to take the new version's pieces in, and the
/// connections above stay open until it says they are held. Asked only here: a publish that stopped before never asks.
/// The site is out by now, so nothing here is an error: what could not be asked for is followed after the publish.
pub(crate) async fn hand_over(following: &Following) {
    let (Ok(ask), Ok(answer)) = (std::env::var("FOLLOW_ASK"), std::env::var("FOLLOW_ANSWER")) else {
        return println!("{}", following.said());
    };
    const WAIT: Duration = Duration::from_secs(720);
    if let Err(e) = std::fs::write(&ask, "the site is out\n") {
        return println!("{}; not asked to take over ({ask}: {e})", following.said());
    }
    let t = Instant::now();
    let said = loop {
        match std::fs::read_to_string(&answer) {
            Ok(a) if a.ends_with('\n') => break a.trim().to_string(),
            _ if t.elapsed() > WAIT => break format!("no answer in {} s, let go", WAIT.as_secs()),
            _ => tokio::time::sleep(Duration::from_millis(500)).await,
        }
    };
    println!("{}; taken over after {} s: {said}", following.said(), t.elapsed().as_secs());
}

/// The node's own words in an error that names no contract (`wire` keeps its code only).
pub(crate) fn node_words(frame: &[u8]) -> Option<String> {
    use freenet_stdlib::client_api::{ClientError, HostResponse};
    match bincode::deserialize::<std::result::Result<HostResponse, ClientError>>(frame) {
        Ok(Err(e)) => Some(e.to_string()),
        _ => None,
    }
}

/// The piece in flight that an error's words name, if they name one: an error `wire` can't attribute can still say
/// which contract it is about (12-26, v474: "update error for contract GrLw…, reason: …", from a peer that could not
/// run the piece's code). An address is a hash, so words holding one are about that piece.
pub(crate) fn named_in(words: &str, in_flight: &std::collections::HashSet<String>) -> Option<String> {
    in_flight.iter().find(|key| words.contains(key.as_str())).cloned()
}

/// At most this many pieces on one connection: freenet gives a client 500 subscriptions (`MAX_SUBSCRIPTIONS_PER_CLIENT`)
/// and refuses what comes past them, a PUT that subscribes with it. The same number as `tools/node-io` `hold`.
const A_CONNECTION: usize = 450;

/// THE PIECES SENT, FOLLOWED while the publish runs: a node keeps what a client follows, and only 8,192 contracts nobody
/// does; a full one lets a new piece go the moment it took it (1-02, v532: 6, 33 and 32 of 467 accepted pieces gone when
/// asked for, each put again). So each is put WITH its subscription, which the node (1.0.0 `client_events.rs`) registers
/// before the PUT itself; a subscription asked for after the answer comes too late. It lasts as long as its connection: a
/// publish that stops leaves nothing followed, and no list to clean.
#[derive(Default)]
pub(crate) struct Following {
    connections: Vec<tokio::task::JoinHandle<()>>,
}

impl Following {
    /// Kept open and read, so the node's pings are answered and nothing waits unread.
    fn keep(&mut self, mut rx: futures::stream::SplitStream<Socket>) {
        use futures::StreamExt;
        self.connections.push(tokio::spawn(async move { while let Some(Ok(_)) = rx.next().await {} }));
    }

    /// Said at the end: how many connections followed, and how many the node closed on the way.
    pub(crate) fn said(&self) -> String {
        let closed = self.connections.iter().filter(|c| c.is_finished()).count();
        format!("followed while sent: {} connection(s), {closed} closed by the node", self.connections.len())
    }
}

type Socket = tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

/// A PUT that follows what it puts. (Here and not beside `wire::frame_put`: `wire` is compiled into the login program, whose
/// bytes are its name, so a change there is a new login program for everyone. The chunking is stdlib's, as in `wire`.)
pub(crate) fn frame_put_followed(contract: ContractContainer, state: WrappedState, stream_id: u32) -> Result<Vec<Vec<u8>>> {
    use freenet_stdlib::client_api::streaming::{chunk_request, ensure_chunkable, CHUNK_THRESHOLD};
    use freenet_stdlib::client_api::{ClientRequest, ContractRequest};
    let put = ContractRequest::Put { contract, state, related_contracts: RelatedContracts::default(), subscribe: true, blocking_subscribe: false };
    let body = bincode::serialize(&ClientRequest::ContractOp(put))?;
    if body.len() <= CHUNK_THRESHOLD {
        return Ok(vec![body]);
    }
    ensure_chunkable(body.len()).map_err(|e| anyhow::anyhow!("{e}"))?;
    chunk_request(body, stream_id).iter().map(|c| Ok(bincode::serialize(c)?)).collect()
}

/// How the pieces a try did not get taken ended.
#[derive(Default)]
pub(crate) struct Ended {
    refused: usize,
    nameless: usize,
    unanswered: usize,
    quiet: u64,
    not_sent: usize,
}

impl Ended {
    fn and(&mut self, o: Ended) {
        self.refused += o.refused;
        self.nameless += o.nameless;
        self.unanswered += o.unanswered;
        self.quiet = o.quiet;
        self.not_sent += o.not_sent;
    }
    fn said(&self) -> String {
        format!("{} refused, {} refused without a name, {} unanswered for {} s, {} not sent", self.refused, self.nameless, self.unanswered, self.quiet, self.not_sent)
    }
}

/// One try of [`put_all`] for the pieces of `part`, on a connection of its own: each sent once, those the node took
/// removed from `owed`.
async fn put_once(ws: &str, following: &mut Following, part: &[String], owed: &mut std::collections::HashMap<String, &Piece>) -> Result<Ended> {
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
    let mut todo: Vec<&Piece> = part.iter().filter_map(|a| owed.get(a).copied()).collect();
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
            for f in frame_put_followed(p.contract.clone(), WrappedState::new(p.state.clone()), stream)? {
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
    following.keep(rx);
    let unanswered = in_flight.len().saturating_sub(nameless);
    Ok(Ended { refused, nameless, unanswered, quiet: QUIET.as_secs(), not_sent: todo.len() })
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
