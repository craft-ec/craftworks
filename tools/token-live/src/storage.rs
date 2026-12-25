//! DOES PROOF OF STORAGE TELL A STORER FROM A CHEAT (TOKEN §7a, REWARDS §4)? The standing contract and the statement's
//! audit, on nodes, with a file of `PIECES` pieces on X:
//!   token-live … storage-put     the file put through X, its pieces' ids said in STORAGE_FILE (before Z first starts)
//!   token-live … storage         an epoch kept by each of the storers below, then judged as a statement judges it
//! Z (`<ws Y>` here) is a node that joined after the file was put.
use super::*;
use craftworks_standing as S;
use craftworks_standing_contract as SC;
use S::record::{self, Epoch, State};

const PIECES: usize = 40;
const SIZE: usize = 256 * 1024;

fn file() -> Result<String> {
    std::env::var("STORAGE_FILE").context("STORAGE_FILE: where the pieces' ids are kept")
}
fn unhex(s: &str) -> Result<[u8; 32]> {
    (0..32).map(|i| u8::from_str_radix(&s[2 * i..2 * i + 2], 16)).collect::<Result<Vec<_>, _>>()?.try_into().map_err(|_| anyhow::anyhow!("an id is 32 bytes"))
}

pub async fn put_file(w: &W, piece_code: &[u8]) -> Result<()> {
    let mut ids = Vec::new();
    for i in 0..PIECES {
        let mut b = vec![0u8; SIZE];
        blake3::Hasher::new_derive_key("token-live storage piece").update(&w.salt).update(&[i as u8]).finalize_xof().fill(&mut b);
        b[..33].fill(0);
        b[0] = 2; // (a live piece, never burned: `contracts-src/piece`)
        let c = container(piece_code, blake3::hash(&b).as_bytes().to_vec());
        let id = hex(c.key().id().as_bytes());
        let said = put(&w.x, c, b).await?;
        if said.0 != "ACCEPTED" {
            bail!("piece {i}: {}", said.0);
        }
        ids.push(id);
    }
    std::fs::write(file()?, ids.join("\n"))?;
    println!("{PIECES} pieces of {SIZE} bytes put through X");
    Ok(())
}

/// How a storer comes by a challenged piece.
#[derive(Clone, Copy, PartialEq)]
enum How {
    /// Read from X, which holds the file.
    Holds,
    /// Not there and not looked for: anything said in its place.
    Made,
    /// Read through Z only once it is asked for.
    Fetches,
    /// The hash another storer (the first) gave for the same piece and height.
    Copies,
}

struct Storer {
    name: String,
    key: SigningKey,
    /// What it says it holds.
    ids: Vec<[u8; 32]>,
    how: How,
}

pub async fn run(w: &W, code: &[u8], clock_code: &[u8]) -> Result<()> {
    let pieces: Vec<[u8; 32]> = std::fs::read_to_string(file()?)?.lines().map(unhex).collect::<Result<_>>()?;
    let ch = *blake3::hash(clock_code).as_bytes();
    let one = |name: &str, n: u8, ids: &[[u8; 32]], how| Storer { name: name.into(), key: SigningKey::from_bytes(&seed("storer", n)), ids: ids.to_vec(), how };
    let mut storers = vec![
        one("holds the file", 1, &pieces, How::Holds),
        one("has nothing, makes answers up", 2, &pieces, How::Made),
        one("has nothing, copies the first one's hashes", 3, &pieces, How::Copies),
        one("has nothing, fetches what is asked for", 4, &pieces, How::Fetches),
        one("says it holds one piece only", 5, &pieces[..1], How::Fetches),
    ];
    storers.extend((0..5).map(|i| one(&format!("account {} of five on one copy", i + 1), 10 + i, &pieces, How::Holds)));
    let clock = || async { Ok::<_, anyhow::Error>(get(&w.x, w.beacon).await?.and_then(|b| C::wire::decode(&b)).context("the clock is not there")?) };

    // The whole of the next epoch passes; NOTHING is said in it (nor read): every answer is made after it, at once.
    let e = S::epoch(w.now().await?) + 1;
    println!("standing epoch {e}: heights {} to {}", e * S::EPOCH, (e + 1) * S::EPOCH - 1);
    for h in (w.now().await?..(e + 1) * S::EPOCH).step_by(512) {
        w.until(h).await?;
    }
    w.until((e + 1) * S::EPOCH + 2).await?;
    let c = clock().await?;
    let outs: std::collections::HashMap<u64, [u8; 32]> = (e * S::EPOCH..(e + 1) * S::EPOCH).filter_map(|h| Some((h, c.out(h)?))).collect();
    println!("the epoch is over (height {}); the clock still says {} of its heights", c.height(), outs.len());

    let mut first: std::collections::HashMap<[u8; 32], [u8; 32]> = Default::default();
    let mut records = Vec::new();
    for s in &storers {
        let public = s.key.verifying_key().to_bytes();
        let p = SC::Params::keeper(ch, w.beacon, &public);
        let (h, ids) = S::Holdings::new(&s.key, &p.peer, e, &s.ids.iter().map(|x| (*x, SIZE as u64)).collect::<Vec<_>>(), (0, u64::MAX));
        let (t, mut read, mut seal, mut reads) = (Instant::now(), Duration::ZERO, Duration::ZERO, 0);
        let mut answers = Vec::new();
        let heights: Vec<u64> = (e * S::EPOCH..(e + 1) * S::EPOCH).filter(|x| outs.get(x).is_some_and(|o| S::sampled(*x, o, &p.peer))).collect();
        let mut had: std::collections::HashMap<[u8; 32], Vec<u8>> = Default::default();
        for x in &heights {
            let o = outs[x];
            let mut hashes = std::collections::HashMap::new();
            for id in S::Answer::asked(&h, &ids, &o) {
                let hash = match s.how {
                    How::Made => *blake3::hash(&id).as_bytes(),
                    How::Copies => first.get(&id).copied().unwrap_or([7; 32]),
                    How::Holds | How::Fetches => {
                        if !had.contains_key(&id) {
                            let t = Instant::now();
                            let b = get(if s.how == How::Holds { &w.x } else { &w.y }, id).await?.with_context(|| format!("{}: a piece did not come", s.name))?;
                            read += t.elapsed();
                            reads += 1;
                            had.insert(id, b);
                        }
                        let t = Instant::now();
                        let x = S::sealed_hash(&public, &id, &had[&id], &o, &p.peer);
                        seal += t.elapsed();
                        x
                    }
                };
                if s.name == storers[0].name {
                    first.insert(id, hash);
                }
                hashes.insert(id, hash);
            }
            let mut a = S::Answer::draft_hashed(&h, &ids, *x, &o, &|id| hashes.get(id).copied()).context("no answer")?;
            a.sig = s.key.sign(&a.message()).to_bytes();
            answers.push(a);
        }
        let r = State { epochs: vec![Epoch { epoch: e, attests: vec![], binds: vec![S::Bind::new(&s.key, &p.peer, e)], holdings: vec![h], answers }] };
        let took = t.elapsed();
        let id = p.id(blake3::hash(code).as_bytes());
        let said = put(&w.x, container(code, p.encode()), S::codec::encode(&r)).await?.0;
        println!("  {}: {} heights answered in {:.1} s ({reads} pieces read, {:.1} s; sealing {:.1} s); its record: {said}", s.name, heights.len(), took.as_secs_f32(), read.as_secs_f32(), seal.as_secs_f32());
        records.push((s, public, id, said));
    }

    // THE VERDICT, as the next epoch's statement makes it: the records as the network has them, the audits its lot draws.
    let lot = craftworks_reputation::statement::lot_height(e + 1);
    w.until(lot + S::BEAT).await?;
    // (From the outputs log once the clock itself keeps that height no more, as any reader does.)
    let log = get(&w.x, SC::Params::keeper(ch, w.beacon, &[0; 32]).log_id(lot)).await?.and_then(|b| C::log::Log::decode(&b));
    let lot_out = clock().await?.out(lot).or_else(|| log.and_then(|l| l.out(lot))).context("no lot")?;
    println!("judged at the lot of height {lot}:");
    for (s, public, id, said) in &records {
        let r = get(&w.x, *id).await?.and_then(|b| SC::decode(&b)).unwrap_or_default();
        let (kept, (_, want)) = (record::kept(&r, public, e), record::audit_reads(&r, public, e, &lot_out));
        let mut got = std::collections::HashMap::new();
        for x in want {
            if let Some(b) = get(&w.x, x).await? {
                got.insert(x, b);
            }
        }
        let paid = kept && record::audited(&r, public, e, &lot_out, &|h| outs.get(&h).copied(), &|x| got.get(x).cloned());
        println!("  {} — {} ({}{})", if paid { "PROVEN    " } else { "NOT proven" }, s.name, if kept { "answered enough" } else { "too few answers" }, if said == "ACCEPTED" { "" } else { ", record refused" });
    }
    Ok(())
}
