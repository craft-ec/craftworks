//! TOKEN OPERATIONS on a node (owner 10-10: "handle the first token via Wren, and manage the beacon via B").
//!
//!   token-ops clock-params <seed file> <seed's account, DID hex> <witness key hex> <reserve key hex> [slot ms] [beat] [term]
//!       A NEW CLOCK's params (a page's `beacon-config`): from now, every vote the seed file's. Keep them: a clock is
//!       its params. (The reserve key's own seed file stays off the box that signs: `token-ops key` prints its key.)
//!   token-ops clock <clock.wasm> <ws> <seed file> <params hex>
//!       A HOLDER OF THE CLOCK'S VOTES, kept running: signs each step when it is due (`rules::clock`) and records the
//!       signed ones in the outputs log. A service on the node's own box.
//!   token-ops witness <NET> <key seed file> [tick secs]
//!       A WITNESS kept running: while its key holds votes, signs every queued entry the rule takes (TOKEN §7a).
//!   token-ops make-token <token.wasm> <idlog.wasm> <ws> <clock id hex> <words file> <device seed file> <name> <supply>
//!       (`supply` in whole tokens: made with the standard 9 decimals, `T::DECIMALS`)
//!       A TOKEN made by the account the words hold: its definition (the account its creator, the whole supply its
//!       genesis), its authority chain and freeze list, and the account's chain begun — written by a device of the
//!       account this tool keeps (its seed file; credentialed by the words' owner key). Prints the token's id.
//!   token-ops misdeed <NET> <standing epoch>… [--post]
//!       THE MISDEED WATCH: witness equivocations in those epochs as self-proving proofs; --post puts each into the
//!       misdeed registry of the epoch now (TOKEN §7d decision 3: reputation 0, direct vouchers charged).
//!
//! <NET>: <token.wasm> <idlog.wasm> <bag.wasm> <ws> <clock id hex> — clock.wasm, standing.wasm and block.wasm beside
//! token.wasm.
use anyhow::{bail, Context, Result};
use craftworks_clock_contract as C;
use craftworks_token_contract as T;
use ed25519_dalek::{Signer as _, SigningKey};
use freenet_stdlib::prelude::*;
use std::time::{Duration, Instant};
use node_io::{seed_file, container, get};

/// A PUT's answer (`node_io::put`), its time dropped.
async fn put(ws: &str, c: ContractContainer, state: Vec<u8>) -> Result<String> {
    Ok(node_io::put(ws, c, state).await?.0)
}


fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}
fn unhex(s: &str) -> Result<Vec<u8>> {
    (0..s.len() / 2).map(|i| u8::from_str_radix(s.get(2 * i..2 * i + 2).unwrap_or(""), 16)).collect::<Result<_, _>>().context("hex")
}
fn unhex32(s: &str) -> Result<[u8; 32]> {
    unhex(s)?.try_into().map_err(|_| anyhow::anyhow!("32 bytes of hex"))
}


/// THE NETWORK a command reads (`<NET>`: see the top), from its arguments.
fn net(a: &[String]) -> Result<token_net::Net> {
    if a.len() < 7 {
        bail!("<token.wasm> <idlog.wasm> <bag.wasm> <ws> <clock id hex>");
    }
    let hash = |b: &[u8]| *blake3::hash(b).as_bytes();
    let beside = |name: &str| std::fs::read(std::path::Path::new(&a[2]).with_file_name(name)).with_context(|| format!("{name} beside {}", a[2]));
    let code = std::fs::read(&a[2])?;
    Ok(token_net::Net {
        ws: a[5].clone(),
        code_hash: hash(&code),
        code,
        idlog_hash: hash(&std::fs::read(&a[3])?),
        bag_code: std::fs::read(&a[4])?,
        clock_hash: hash(&beside("clock.wasm")?),
        clock: unhex32(&a[6])?,
        standing_hash: hash(&beside("standing.wasm")?),
        block_code: beside("block.wasm")?,
    })
}

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

/// A clock holder's KEYS for its first table, from its seed.
fn holder(seed: &[u8; 32], group: [u8; 32], by: [u8; 32]) -> (SigningKey, craftworks_rules::clock::Holder) {
    let of = |what: &str| *blake3::hash(&[b"craftworks 2026-12-25 clock holder ", what.as_bytes(), seed].concat()).as_bytes();
    let key = SigningKey::from_bytes(&of("key"));
    let h = craftworks_rules::clock::Holder { group, key: key.verifying_key().to_bytes(), by, reveals: of("reveals") };
    (key, h)
}

/// SIGN the clock `p` with `seed`'s votes, for as long as this runs.
async fn clock(code: &[u8], ws: &str, seed: [u8; 32], p: C::Params) -> Result<()> {
    let (key, me) = holder(&seed, p.seed.group, p.seed.by);
    if me.key != p.seed.key {
        bail!("this seed file is not the clock's");
    }
    let c = || container(code, p.encode());
    let id: [u8; 32] = c().key().id().as_bytes().try_into()?;
    let read = || async { get(ws, id).await.map(|b| b.and_then(|b| C::wire::decode(&b)).unwrap_or_default()) };
    println!("clock {} — a step every {} ms", hex(&id), p.beat as u64 * p.slot_ms as u64);
    let look = Duration::from_millis((p.beat as u64 * p.slot_ms as u64 / 4).clamp(100, 5000));
    let (mut said, mut last) = (String::new(), Instant::now());
    loop {
        let r: Result<()> = async {
            let s = read().await?;
            let Some(mut x) = craftworks_rules::clock::step(&p, &s, &me, now_ms()) else { return Ok(()) };
            x.sigs.push(C::Sig { key: me.key, sig: key.sign(&x.message()).to_bytes() });
            x.sigs.sort();
            let h = x.h;
            let s = C::merge(&p, &s, &C::State { open: vec![x], ..C::State::default() });
            let answer = put(ws, c(), C::wire::encode(&s)).await?;
            if answer != "ACCEPTED" {
                bail!("height {h}: {answer}");
            }
            // Its logs: this step's, and — a step or two into a new one — the one before's last.
            if s.height() == h {
                let now = C::log::Params::of(id, h);
                let before = C::log::Params::of(id, h.saturating_sub(2 * p.beat as u64).max(1));
                for lp in if before == now { vec![now] } else { vec![before, now] } {
                    let answer = put(ws, container(code, lp.encode()), C::log::record(&lp, &s).encode()).await?;
                    if answer != "ACCEPTED" {
                        bail!("height {h}: the log {}: {answer}", lp.index);
                    }
                }
            }
            if last.elapsed() > Duration::from_secs(600) {
                println!("height {h}");
                last = Instant::now();
            }
            said.clear();
            Ok(())
        }
        .await;
        if let Err(e) = r {
            let e = format!("{e:#}");
            if e != said {
                println!("{e}");
                said = e;
            }
        }
        tokio::time::sleep(look).await;
    }
}

/// The tool's DEVICE of an account: its key, and the credential the words' owner key gave it.
struct Dev {
    key: SigningKey,
    cred: Vec<u8>,
    seq: u32,
}
impl craftworks_wallet::Device for Dev {
    fn public(&self) -> [u8; 32] {
        self.key.verifying_key().to_bytes()
    }
    fn sign(&self, m: &[u8]) -> [u8; 64] {
        self.key.sign(m).to_bytes()
    }
    fn credential(&self) -> Vec<u8> {
        self.cred.clone()
    }
    fn key_seq(&self) -> u32 {
        self.seq
    }
}

#[allow(clippy::too_many_arguments)]
/// The ACCOUNT a tool acts for (env `DID`) and this tool's DEVICE of it (`device_seed`, credentialed by the account's
/// owner key from `words`, whichever of its keys they hold): its DID, key log and device — what signs its chains.
async fn account_device(ws: &str, ih: &[u8; 32], words: &str, device_seed: [u8; 32]) -> Result<(String, [u8; 32], craftworks_idlog_contract::Log, Dev)> {
    let entropy = craftworks_account::entropy(words).context("the words do not read")?;
    let did_text = std::env::var("DID").context("DID: the account's did:craftec:… (the words may be rotated into it)")?;
    let did = craftworks_account::did_bytes(&did_text).context("not a DID")?;
    let log = get(ws, T::id(ih, &did)).await?.and_then(|b| craftworks_idlog_contract::read(&did, &b)).context("the account's key log is not there")?;
    let (seq, owner_seed) = (0..8u32)
        .filter_map(|j| craftworks_account::owner_seed_at(&entropy, j))
        .find_map(|s| {
            let pk = SigningKey::from_bytes(&s).verifying_key().to_bytes();
            log.events.iter().position(|e| e.key == pk).map(|i| (i as u32, s))
        })
        .context("these words hold none of the account's keys")?;
    let key = SigningKey::from_bytes(&device_seed);
    let cred = craftworks_identity::credential(&did, &key.verifying_key().to_bytes(), &[], &owner_seed);
    Ok((did_text, did, log.clone(), Dev { key, cred, seq }))
}

async fn make_token(code: &[u8], idlog_code: &[u8], ws: &str, beacon: [u8; 32], words: &str, device_seed: [u8; 32], name: &str, supply: u128) -> Result<()> {
    let ch = *blake3::hash(code).as_bytes();
    let ih = *blake3::hash(idlog_code).as_bytes();
    let (did_text, did, log, dev) = account_device(ws, &ih, words, device_seed).await?;
    let mut nonce = [0u8; 16];
    getrandom::getrandom(&mut nonce).map_err(|e| anyhow::anyhow!("randomness: {e}"))?;
    let d = T::Definition {
        code_hash: ch, decimals: T::DECIMALS, min_send: 1, genesis_owner: did, genesis_amount: supply.checked_mul(T::UNIT).context("a supply too large")?, name: name.as_bytes().to_vec(), nonce, beacon, margin: 2, idlog: ih,
        mint: None, freeze: None, ids: T::Ids::None, royalty: None, cap: 0, item: [0; 32], version: [0; 32], soulbound: false, transfer_fee: None, sale: None, matched: None,
    };
    let id = T::id(&ch, &d.encode());
    for (what, (params, state)) in ["definition", "authority chain", "freeze list"].into_iter().zip(d.contracts(&ch)) {
        println!("{what}: {}", put(ws, container(code, params), state).await?);
    }
    let now = get(ws, beacon).await?.and_then(|b| C::wire::decode(&b)).map(|s| s.height()).context("the clock is not there")?;
    let params = T::ChainParams { code_hash: ch, definition: id, owner: did, beacon, idlog: ih, item: [0; 32] };
    let held = craftworks_wallet::Held { params: params.clone(), definition: d.clone(), state: T::State::default(), blocks: Default::default() };
    let w = craftworks_wallet::Wallet { device: &dev, keys: &log };
    let entries = w.genesis(&held, now).map_err(|e| anyhow::anyhow!("{e}"))?;
    let mut s = T::State::default();
    s.entries.extend(entries);
    println!("the account's chain ({} of {name}): {}", s.balance(), put(ws, container(code, params.encode()), s.encode()).await?);
    println!("TOKEN {} — {name}, {supply}, made by {did_text} (its chain {})", hex(&id), hex(&params.id()));
    Ok(())
}

/// FUND THE ALLOWANCE (TOKEN §7d, decision 6; audit G7: nothing funded it): the account (`DID`, Wren — the token's
/// treasury) escrows the allowance POT of token `token` to each standing epoch's program from now to `ahead` epochs on,
/// each epoch once (an escrow there already is skipped), unpaid ones reclaimable after their epoch (`until`).
#[allow(clippy::too_many_arguments)]
async fn fund_allowance(code: &[u8], idlog_code: &[u8], allowance_code: &[u8], ws: &str, beacon: [u8; 32], words: &str, device_seed: [u8; 32], token: [u8; 32], ahead: u64) -> Result<()> {
    use craftworks_allowance_contract as A;
    let (ch, ih, ah) = (*blake3::hash(code).as_bytes(), *blake3::hash(idlog_code).as_bytes(), *blake3::hash(allowance_code).as_bytes());
    let (did_text, did, log, dev) = account_device(ws, &ih, words, device_seed).await?;
    let d = get(ws, token).await?.and_then(|b| T::Definition::decode(&b)).context("the token's definition is not there")?;
    let params = T::ChainParams { code_hash: ch, definition: token, owner: did, beacon: d.beacon, idlog: ih, item: [0; 32] };
    let state = get(ws, params.id()).await?.and_then(|b| T::State::decode(&b)).context("the treasury's chain is not there")?;
    let now = get(ws, beacon).await?.and_then(|b| C::wire::decode(&b)).map(|s| s.height()).context("the clock is not there")?;
    let first = now / craftworks_standing::EPOCH;
    let mut held = craftworks_wallet::Held { params: params.clone(), definition: d.clone(), state, blocks: Default::default() };
    let w = craftworks_wallet::Wallet { device: &dev, keys: &log };
    let mut funded = Vec::new();
    for e in first..=first + ahead {
        let pid = T::id(&ah, &A::Params { token: T::Tok { definition: token, item: [0; 32] }, epoch: e }.encode());
        if held.state.entries.iter().any(|x| matches!(&x.body, T::Body::Escrow { program, .. } if *program == pid)) {
            continue;
        }
        let until = (e + 1) * craftworks_standing::EPOCH + 8;
        let entries = w.debit(&held, T::Body::Escrow { program: pid, terms: A::terms(e), amount: A::POT, until }, now).map_err(|x| anyhow::anyhow!("epoch {e}: {x}"))?;
        held.state.entries.extend(entries);
        funded.push(e);
    }
    if funded.is_empty() {
        println!("nothing to fund: epochs {first}..={} escrowed already", first + ahead);
        return Ok(());
    }
    println!("{did_text} escrows {} of {} to epochs {funded:?}: {}", A::POT, hex(&token[..4]), put(ws, container(code, params.encode()), held.state.encode()).await?);
    Ok(())
}

#[tokio::main]
async fn main() -> Result<()> {
    let a: Vec<String> = std::env::args().collect();
    match a.get(1).map(String::as_str) {
        Some("clock-params") => {
            let (seed, group, by, reserve) = (seed_file(&a[2])?, unhex32(&a[3])?, unhex32(&a[4])?, unhex32(&a[5])?);
            let n = |i: usize, d: u32| a.get(i).map_or(Ok(d), |x| x.parse::<u32>());
            let (_, me) = holder(&seed, group, by);
            let p = C::Params { start_ms: now_ms(), slot_ms: n(6, 5000)?, beat: n(7, 16)?, term: n(8, 16_384)?, keep: 64, seed: me.seat(C::VOTES as u8), reserve };
            C::Params::decode(&p.encode()).context("a clock no copy would take: its beat must divide its term and 1024")?;
            println!("{{\"params\":\"{}\"}}", hex(&p.encode()));
            Ok(())
        }
        Some("clock-id") => {
            // token-ops clock-id <clock.wasm> <params hex>
            println!("{}", hex(container(&std::fs::read(&a[2])?, unhex(&a[3])?).key().id().as_bytes()));
            Ok(())
        }
        Some("clock") => {
            let p = C::Params::decode(&unhex(&a[5])?).context("not a clock's params")?;
            clock(&std::fs::read(&a[2])?, &a[3], seed_file(&a[4])?, p).await
        }
        Some("registry") => {
            // token-ops registry <bag.wasm> <ws> <epoch>: the signed vouches in that epoch's vouch registry.
            let code = std::fs::read(&a[2])?;
            let epoch: u64 = a[4].parse()?;
            let mut items = Vec::new();
            for k in 0..64 {
                let address = craftworks_reputation::item::registry_address(epoch, k);
                let id: [u8; 32] = container(&code, address.to_vec()).key().id().as_bytes().try_into()?;
                let these = get(&a[3], id).await?.and_then(|b| craftworks_bag_contract::read(&address, &b)).unwrap_or_default();
                let full = craftworks_bag_contract::chained::full(these.iter().map(|i| craftworks_bag_contract::payload(i).len()));
                items.extend(these);
                if !full {
                    break;
                }
            }
            for i in &items {
                match craftworks_reputation::item::Item::decode(craftworks_bag_contract::payload(i)) {
                    Some(v) => println!("{} → {} at {} {}", hex(&v.from[..4]), hex(&v.to[..4]), v.at, if v.on { "vouch" } else { "withdraw" }),
                    None => println!("(not a vouch item)"),
                }
            }
            println!("{} item(s)", items.len());
            Ok(())
        }
        Some("statement") => {
            // token-ops statement <bag.wasm> <ws> <epoch>: the roots posted for that epoch's statement — and each
            // root's entries as stored (key, value bytes) when block.wasm lies beside bag.wasm: what two differing
            // roots differ in.
            let code = std::fs::read(&a[2])?;
            let block_code = std::fs::read(std::path::Path::new(&a[2]).with_file_name("block.wasm")).ok();
            let address = craftworks_reputation::statement::bag_address(a[4].parse()?);
            let id: [u8; 32] = container(&code, address.to_vec()).key().id().as_bytes().try_into()?;
            let items = get(&a[3], id).await?.and_then(|b| craftworks_bag_contract::read(&address, &b)).unwrap_or_default();
            for i in &items {
                let Some(p) = craftworks_reputation::statement::Posted::decode(craftworks_bag_contract::payload(i)) else {
                    println!("(not a posted statement)");
                    continue;
                };
                println!("epoch {} root {} ({} parity)", p.epoch, hex(&p.root), p.parity.len());
                let Some(bc) = &block_code else { continue };
                let mut held: std::collections::HashMap<[u8; 32], Vec<u8>> = Default::default();
                for _ in 0..64 {
                    match craftworks_reputation::statement::entries(&p.root, &|c| held.get(c).cloned()) {
                        Ok(es) => {
                            for (k, v) in es {
                                println!("  {} = {}", hex(&k), v.map_or("(not inline)".into(), |v| format!("{} B {}", v.len(), hex(&v))));
                            }
                            break;
                        }
                        Err(want) if want.is_empty() => break,
                        Err(want) => {
                            for c in want {
                                match get(&a[3], contract_keys::block::contract_for(bc, &c)).await?.filter(|s| s.len() > 1) {
                                    Some(st) => held.insert(c, st[1..].to_vec()),
                                    None => {
                                        println!("  block {} not on the network", hex(&c));
                                        held.insert(c, Vec::new())
                                    }
                                };
                            }
                        }
                    }
                }
            }
            println!("{} posted", items.len());
            Ok(())
        }
        Some("chains") => {
            // token-ops chains <NET> <epoch>…: every chain queued for its witnesses in those standing epochs, and whether
            // the network still answers it (its entries) — a diagnosis for "not seen".
            let net = net(&a)?;
            let epochs: Vec<u64> = a[7..].iter().map(|e| e.parse()).collect::<Result<_, _>>()?;
            tokio::task::spawn_blocking(move || -> Result<()> {
                let r = token_net::Reader::new(&net)?;
                let mut seen = std::collections::HashSet::new();
                for e in epochs {
                    for q in r.queue(e) {
                        if !seen.insert((q.token.definition, q.owner)) {
                            continue;
                        }
                        let id = r.params(&q.token, &q.owner).map(|p| hex(&p.id()));
                        let st = r.chain(&q.token, &q.owner);
                        println!("epoch {e} token {} owner {} chain {}: {}", hex(&q.token.definition[..4]), hex(&q.owner[..4]), id.unwrap_or("? (no definition)".into()), st.map_or("NOT FOUND".into(), |s| format!("{} entries", s.entries.len())));
                    }
                }
                Ok(())
            })
            .await?
        }
        Some("keepers") => {
            // token-ops keepers <NET> <epoch>: each keeper listed that epoch and the heights its record answered, by epoch.
            let net = net(&a)?;
            let epoch: u64 = a[7].parse()?;
            tokio::task::spawn_blocking(move || -> Result<()> {
                let r = token_net::Reader::new(&net)?;
                for (did, key, rec) in r.keepers(epoch) {
                    match rec {
                        None => println!("{} key {}: no record", hex(&did[..4]), hex(&key[..4])),
                        Some(eps) => {
                            for (e, hs) in eps {
                                println!("{} key {} epoch {e}: {} answer(s) {:?}", hex(&did[..4]), hex(&key[..4]), hs.len(), hs);
                            }
                        }
                    }
                }
                Ok(())
            })
            .await?
        }
        Some("witnessed") => {
            // token-ops witnessed <NET> <standing epoch>: each entry queued in that standing epoch, its stamp, WHICH of the
            // clock's holders signed it, and whether the rule every page runs accepts it — what tells a closed page's
            // delegate signing.
            let net = net(&a)?;
            let epoch: u64 = a[7].parse()?;
            tokio::task::spawn_blocking(move || -> Result<()> {
                let r = token_net::Reader::new(&net)?;
                let clock = r.clock().context("the clock is not there")?;
                for q in r.queue(epoch) {
                    let Some(p) = r.params(&q.token, &q.owner) else { continue };
                    let Some(st) = r.chain(&q.token, &q.owner) else { continue };
                    let Some(e) = st.entries.iter().find(|e| e.seq == q.seq) else { continue };
                    let sigs: Vec<_> = r.sigs(&p.id(), q.seq).into_iter().filter(|s| s.entry == e.hash()).collect();
                    let by: Vec<String> = sigs.iter().flat_map(|s| clock.table_at(s.at).into_iter().flat_map(|t| &t.seats).filter(|x| s.signed_by(&x.by)).map(|x| format!("{} ({} votes)", hex(&x.by[..4]), x.votes))).collect();
                    let verdict = r.accepted(&p, &st, q.seq).map_or_else(|w| format!("not accepted: {w}"), |n| format!("ACCEPTED ({n} votes)"));
                    let kind: String = format!("{:?}", e.body).chars().take_while(|c| c.is_alphanumeric()).collect();
                    println!("{}…/{} seq {} {kind} stamp {}: signed by {by:?} — {verdict}", hex(&q.token.definition[..4]), hex(&q.owner[..4]), q.seq, e.stamp);
                }
                Ok(())
            })
            .await?
        }
        Some("statement-diff") => {
            // token-ops statement-diff <NET> <epoch>: the statement THIS tool builds for the epoch (rules::statement::build
            // over its reads) against each POSTED root's lines — every account whose line differs, field by field: what two
            // builders disagree on, measured.
            let net = net(&a)?;
            let epoch: u64 = a[7].parse()?;
            tokio::task::spawn_blocking(move || -> Result<()> {
                let r = token_net::Reader::new(&net)?;
                let Some((mine, kept)) = r.statement_built(epoch) else { anyhow::bail!("this tool's build did not complete") };
                let root = mine.tree(&mut std::collections::BTreeMap::new()).map(|(x, _)| x).unwrap_or_default();
                println!("built here: root {} — {} lines, {kept} kept", hex(&root[..6]), mine.lines.len());
                let show = |l: &craftworks_reputation::statement::Line| format!("{l:?}");
                for posted in r.posted_roots(epoch) {
                    println!("posted {}:", hex(&posted[..6]));
                    let Some(theirs) = r.posted_lines(&posted) else {
                        println!("  (its blocks not all on the network)");
                        continue;
                    };
                    let mut same = 0;
                    for d in mine.lines.keys().chain(theirs.keys()).collect::<std::collections::BTreeSet<_>>() {
                        match (mine.lines.get(d), theirs.get(d)) {
                            (Some(x), Some(y)) if x == y => same += 1,
                            (x, y) => println!("  {}: here {} | posted {}", hex(&d[..4]), x.map_or("—".into(), show), y.map_or("—".into(), show)),
                        }
                    }
                    println!("  {same} line(s) the same");
                }
                Ok(())
            })
            .await?
        }
        Some("accepted") => {
            // token-ops accepted <NET> <epoch>: each root posted for that EPOCH STATEMENT, and whether the rules' own check
            // accepts it.
            let net = net(&a)?;
            let epoch: u64 = a[7].parse()?;
            tokio::task::spawn_blocking(move || -> Result<()> {
                let r = token_net::Reader::new(&net)?;
                for root in r.posted_roots(epoch) {
                    println!("epoch {epoch} root {}: {}", hex(&root[..6]), r.statement_accepted(epoch, &root).map_or_else(|w| format!("not accepted: {w}"), |n| format!("ACCEPTED ({n} votes)")));
                }
                Ok(())
            })
            .await?
        }
        Some("witness") => {
            // token-ops witness <NET> <key seed file> [tick secs]: A WITNESS (TOKEN §7a), kept running: every tick it reads
            // the witness queue of this standing epoch and the last, and — while its key holds votes of the clock — signs
            // each entry the rule takes (`wallet::may_witness`, by induction: an entry refused now, its past not yet
            // accepted, is tried again until it is too old) into its place's signatures container (`witness::Params`).
            let net = net(&a)?;
            let key = SigningKey::from_bytes(&seed_file(&a[7])?);
            let tick = Duration::from_secs(a.get(8).map_or(Ok(10), |t| t.parse())?);
            println!("witness {} — tick {:?}", hex(&key.verifying_key().to_bytes()[..6]), tick);
            tokio::task::spawn_blocking(move || -> Result<()> {
                let r = token_net::Reader::new(&net)?;
                let mut signed: std::collections::HashSet<Vec<u8>> = std::collections::HashSet::new();
                let mut said: std::collections::HashMap<Vec<u8>, String> = std::collections::HashMap::new();
                let mut statements: std::collections::HashSet<u64> = std::collections::HashSet::new();
                loop {
                    // The epoch STATEMENT (TOKEN §7d): the posted root this witness computes too, signed once.
                    let h = r.height();
                    let se = h.saturating_sub(craftworks_reputation::statement::SETTLE) / craftworks_reputation::EPOCH;
                    if !statements.contains(&se) {
                        match r.witness_statement(se, &key) {
                            Ok(Some(root)) => {
                                println!("signed  the statement of epoch {se}: root {}", hex(&root[..6]));
                                statements.insert(se);
                            }
                            Ok(None) => {}
                            Err(why) => {
                                let k = format!("statement {se}").into_bytes();
                                if said.get(&k) != Some(&why) {
                                    println!("refused the statement of epoch {se}: {why}");
                                    said.insert(k, why);
                                }
                            }
                        }
                    }
                    // The queue is per STANDING epoch (`wallet::queue::address`), as pages write it.
                    let epoch = h / craftworks_reputation::EPOCH;
                    for e in epoch.saturating_sub(1)..=epoch {
                        for q in r.queue(e) {
                            let k = q.encode();
                            if signed.contains(&k) {
                                continue;
                            }
                            let place = format!("{}…/{} seq {}", hex(&q.token.definition[..4]), hex(&q.owner[..4]), q.seq);
                            match r.witness(&q, &key) {
                                Ok(Some(_)) => {
                                    println!("signed  {place}");
                                    signed.insert(k);
                                }
                                Ok(None) => {}
                                Err(why) => {
                                    if said.get(&k) != Some(&why) {
                                        println!("refused {place}: {why}");
                                        said.insert(k, why);
                                    }
                                }
                            }
                        }
                    }
                    std::thread::sleep(tick);
                }
            })
            .await?
        }
        Some("misdeed") => {
            // token-ops misdeed <NET> <standing epoch>… [--post]: THE MISDEED WATCH (TOKEN §7d decision 3) — every witness
            // EQUIVOCATION on those epochs' queued entries and statements, as a self-proving proof; with --post, each posted
            // into the MISDEED REGISTRY of the epoch now (anyone may: it counts from the next statement on — the account's
            // reputation 0, its direct vouchers charged).
            let post = a.iter().any(|x| x == "--post");
            let net = net(&a)?;
            let epochs: Vec<u64> = a[7..].iter().filter(|x| *x != "--post").map(|e| e.parse()).collect::<Result<_, _>>()?;
            tokio::task::spawn_blocking(move || -> Result<()> {
                let r = token_net::Reader::new(&net)?;
                let now = r.height() / craftworks_reputation::EPOCH;
                for e in epochs {
                    for m in r.misdeeds(e) {
                        let said = if post {
                            match r.post_chained(craftworks_rules::misdeed::registry_address, now, &m.encode())? {
                                None => format!("in epoch {now}'s registry already"),
                                Some(answer) => format!("posted to epoch {now}'s registry: {answer}"),
                            }
                        } else {
                            "found (--post to post it)".into()
                        };
                        println!("epoch {e}: {} key {} signed {} and {} at seq {} — {said}", hex(&m.did[..4]), hex(&m.key[..4]), hex(&m.a.entry[..4]), hex(&m.b.entry[..4]), m.a.seq);
                    }
                }
                Ok(())
            })
            .await?
        }
        Some("key") => {
            // token-ops key <seed file>: the ed25519 PUBLIC key of a seed file (hex) — never the seed.
            println!("{}", hex(&SigningKey::from_bytes(&seed_file(&a[2])?).verifying_key().to_bytes()));
            Ok(())
        }
        Some("height") => {
            // token-ops height <ws> <clock id hex>: its height now (0: not there).
            let h = get(&a[2], unhex32(&a[3])?).await?.and_then(|b| C::wire::decode(&b)).map_or(0, |s| s.height());
            println!("{h}");
            Ok(())
        }
        Some("fund-allowance") => {
            // token-ops fund-allowance <token.wasm> <idlog.wasm> <ws> <clock id hex> <words file> <device seed file> <token hex> <epochs ahead>
            // (allowance.wasm beside token.wasm; env DID: the treasury account)
            let (code, idlog) = (std::fs::read(&a[2])?, std::fs::read(&a[3])?);
            let acode = std::fs::read(std::path::Path::new(&a[2]).with_file_name("allowance.wasm"))?;
            let words = std::fs::read_to_string(&a[6])?;
            fund_allowance(&code, &idlog, &acode, &a[4], unhex32(&a[5])?, words.trim(), seed_file(&a[7])?, unhex32(&a[8])?, a[9].parse()?).await
        }
        Some("make-token") => {
            let (code, idlog) = (std::fs::read(&a[2])?, std::fs::read(&a[3])?);
            let words = std::fs::read_to_string(&a[6])?;
            make_token(&code, &idlog, &a[4], unhex32(&a[5])?, words.trim(), seed_file(&a[7])?, &a[8], a[9].parse()?).await
        }
        _ => bail!("token-ops clock-params | clock-id | clock | height | key | make-token | fund-allowance | witness | witnessed | accepted | misdeed | registry | statement | statement-diff | chains | keepers (arguments: the top of tools/token-ops/src/main.rs)"),
    }
}
