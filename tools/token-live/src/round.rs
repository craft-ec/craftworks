//! A CONTRIBUTION ROUND (TOKEN §7h) on nodes, from payment to payout; then one of 128 deposits, for its cost.
//!   VOTES_SEED=<the seed file of who holds the clock's votes> token-live … round
//! (This run signs for the votes itself: that a holder signs only what is so is `rules`' part, not tried here.)
use super::*;
use craftworks_note_contract as N;
use craftworks_round_contract as K;
use std::collections::BTreeMap;
use T::round as R;

struct Votes<'a> {
    w: &'a W,
    key: SigningKey,
}
impl Votes<'_> {
    async fn sign(&self, chain: &[u8; 32], seq: u64, entry: &[u8; 32]) -> Result<Vec<K::Sig>> {
        let at = self.w.now().await?;
        Ok(vec![self.sig(chain, seq, entry, at)])
    }
    fn sig(&self, chain: &[u8; 32], seq: u64, entry: &[u8; 32], at: u64) -> K::Sig {
        K::Sig { key: self.key.verifying_key().to_bytes(), at, sig: self.key.sign(&T::witness::WitnessSig::message(chain, seq, entry, at)).to_bytes() }
    }
}

fn secret(w: &W, i: u32) -> [u8; 32] {
    *blake3::Hasher::new_derive_key("token-live round deposit").update(&w.salt).update(&i.to_le_bytes()).finalize().as_bytes()
}
fn deposits(d: Vec<K::Deposit>) -> K::State {
    K::State { deposits: d, ..Default::default() }
}
/// Both nodes' copies, once they are `want`.
async fn both(w: &W, p: &K::Params, want: &K::State) -> Result<u128> {
    let t = Instant::now();
    loop {
        let read = |b: Option<Vec<u8>>| b.and_then(|b| K::State::decode(p, &b));
        let (x, y) = (read(get(&w.x, p.id()).await?), read(get(&w.y, p.id()).await?));
        if x.as_ref() == Some(want) && y.as_ref() == Some(want) {
            return Ok(t.elapsed().as_millis());
        }
        if t.elapsed() > Duration::from_secs(60) {
            bail!("the copies are not what was written after a minute: {:?} and {:?} deposits", x.map(|s| s.deposits.len()), y.map(|s| s.deposits.len()));
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
}

pub async fn run(w: &W, code: &[u8], note_code: &[u8]) -> Result<()> {
    let votes = Votes { w, key: SigningKey::from_bytes(&node_io::seed_file(&std::env::var("VOTES_SEED").context("VOTES_SEED: the seed file of who holds the votes")?)?) };
    let hash = |b: &[u8]| *blake3::hash(b).as_bytes();
    let h0 = w.now().await?;
    let d = T::Definition { genesis_amount: 100_000, margin: T::MARGIN, ..w.def(1, b"Round", 40) };
    let token = w.put_def(&d).await?;
    let p = K::Params { code: hash(code), token: token.into(), token_code: w.ch, clock: w.beacon, idlog: w.idlog, notes: hash(note_code), share: did(5), unit: 1000, len: R::PERIOD, noted: R::NOTED, people: R::PEOPLE, period: (h0 / R::PERIOD as u64) as u32, n: 0 };
    let c = || container(code, p.encode());
    if p.id() != *c().key().id().as_bytes() {
        bail!("the round's id as computed is not the node's");
    }

    // 1. Eight payments of 1,000, each for an account of its own.
    let mut chain = T::State::default();
    push(&mut chain, T::Body::Genesis { amount: 100_000 }, w.n(1), Some(1), h0);
    for i in 0..8u8 {
        push(&mut chain, T::Body::Escrow { program: p.id(), terms: R::terms(&[100 + i; 32], &N::key(&secret(w, i as u32)).1), amount: 1000, until: 0 }, w.n(100 + i), Some(1), h0);
    }
    let said = w.put_chain(&w.x, token, 1, &chain).await?.0;
    println!("1  8 payments of 1,000 into the round: {said}");
    let mut all = Vec::new();
    for e in chain.entries.iter().filter(|e| matches!(e.body, T::Body::Escrow { .. })) {
        all.push(K::Deposit { owner: did(1), entry: e.clone(), sigs: votes.sign(&p.chain(&did(1)).id(), e.seq, &e.hash()).await? });
    }
    println!("2  the round, empty, on X: {}", put(&w.x, c(), K::State::default().encode(&p)).await?.0);
    let fake = K::Deposit { sigs: vec![K::Sig { key: pk(3), ..all[0].sigs[0] }], ..all[0].clone() };
    println!("   a payment nobody approved: {}", put(&w.x, c(), deposits(vec![fake]).encode(&p)).await?.0);
    for (i, x) in all.iter().enumerate() {
        let said = put(if i % 2 == 0 { &w.x } else { &w.y }, c(), deposits(vec![x.clone()]).encode(&p)).await?.0;
        if said != "ACCEPTED" {
            bail!("deposit {i}: {said}");
        }
    }
    let mut now = deposits(all.clone());
    now.deposits.sort_by_key(|d| (d.entry.stamp, d.owner, d.entry.nonce));
    println!("   8 approved ones, by X and Y in turn: on both {} ms after the last", both(w, &p, &now).await?);

    // 2. The ring, then nine notes of each (the last payer writes only four).
    now.ring = Some(K::Seal { t: 0, sigs: votes.sign(&R::ring_place(&p.id()), 0, &K::ring_entry(&now.deposits)).await? });
    println!("3  its ring, signed, on Y: {}; on both {} ms after", put(&w.y, c(), now.encode(&p)).await?.0, both(w, &p, &now).await?);
    let keys = K::keys(&now.deposits);
    let mut owed = BTreeMap::<[u8; 32], u32>::new();
    let lists = K::lists(&p, &now.deposits);
    for l in &lists {
        let ring = N::Ring::new(l, &keys).map_err(|e| anyhow::anyhow!(e))?;
        for i in 0..8u32 {
            if i == 7 && l.list >= 4 {
                continue;
            }
            let to = did(2 + ((i + l.list as u32) % 3) as u8);
            let n = N::Note::make(l, &ring, &secret(w, i), &to, &[i as u8; 32]).map_err(|e| anyhow::anyhow!(e))?;
            let said = put(if i % 2 == 0 { &w.x } else { &w.y }, container(note_code, l.encode()), N::State { ring: keys.clone(), notes: vec![n] }.encode()).await?.0;
            if said != "ACCEPTED" {
                bail!("a note: {said}");
            }
            *owed.entry(to).or_default() += 1;
        }
    }
    println!("4  {} notes written in 9 lists", owed.values().sum::<u32>());

    // 3. The tally, read from Y, signed, and paid out.
    let mut read = std::collections::HashMap::new();
    for l in &lists {
        let id: [u8; 32] = container(note_code, l.encode()).key().id().as_bytes().try_into()?;
        if let Some(s) = get(&w.y, id).await?.and_then(|b| N::State::decode(&b)) {
            read.insert(l.list, s);
        }
    }
    let lines = K::tally(&p, &now.deposits, &|l| read.get(&l.list).cloned());
    println!("5  the tally is {}", if lines == owed.into_iter().collect::<Vec<_>>() { "EXACTLY what was given" } else { "WRONG" });
    let sec = K::section(&p, &now.deposits, Some(&lines));
    let seal = K::Seal { t: 0, sigs: votes.sign(&R::verdict_place(&p.id()), 0, &sec.hash()).await? };
    let mut more = lines.clone();
    more[0].1 += 1;
    println!("   one note more than was signed, on X: {}", put(&w.x, c(), K::State { tally: Some((more, seal.clone())), ..now.clone() }.encode(&p)).await?.0);
    now.tally = Some((lines.clone(), seal));
    println!("   as signed, on X: {}; on both {} ms after", put(&w.x, c(), now.encode(&p)).await?.0, both(w, &p, &now).await?);
    let at = w.now().await?;
    for i in 0..8u8 {
        push(&mut chain, T::Body::Unescrow { escrow: w.n(100 + i), refund: 0, verdict: sec.hash() }, w.n(120 + i), None, at);
    }
    println!("6  the 8 payments released: {}", w.put_chain(&w.x, token, 1, &chain).await?.0);
    let mut paid = 0;
    for (key, _, to, amount) in &sec.pays {
        let who = (1..=9).find(|n| did(*n) == *to).context("a receiver nobody knows")?;
        let mut s = T::State::default();
        push(&mut s, T::Body::Payout { program: p.id(), key: *key, amount: amount + 1, verdict: sec.hash(), ev: T::Evidence::default() }, w.n(140), None, w.now().await?);
        let over = w.put_chain(&w.y, token, who, &s).await?.0;
        let mut s = T::State::default();
        push(&mut s, T::Body::Payout { program: p.id(), key: *key, amount: *amount, verdict: sec.hash(), ev: T::Evidence::default() }, w.n(141), None, w.now().await?);
        println!("   {} gets {amount}: {} (one more: {over})", if *to == p.share { "Craftworks".into() } else { format!("receiver {who}") }, w.put_chain(&w.y, token, who, &s).await?.0);
        paid += amount;
    }
    println!("   {paid} paid of 8,000; the payer's chain holds {} of 100,000", w.get_chain(&w.y, token, 1).await?.map_or(0, |s| s.balance()));

    // Each payout MATCHED in $CRAFT, once; never another amount, nor for who was not paid.
    let craft = w.put_def(&craftworks_wallet::craft::definition(w.ch, w.beacon, w.idlog, T::Matched { paid: token, program: p.code, share: p.share })).await?;
    let matched = |key: [u8; 16], amount: u128| T::Body::Match { program: p.id(), params: p.encode(), key, amount, verdict: sec.hash(), ev: T::Evidence::default() };
    let mut made = 0;
    for (key, _, to, amount) in &sec.pays {
        let who = (1..=9).find(|n| did(*n) == *to).context("a receiver nobody knows")?;
        let at = w.now().await?;
        let one = |amount: u128, times: u8| {
            let mut s = T::State::default();
            for i in 0..times {
                push(&mut s, matched(*key, amount), w.n(150 + i), None, at);
            }
            s
        };
        let over = w.put_chain(&w.x, craft, who, &one(amount + 1, 1)).await?.0;
        let other = w.put_chain(&w.x, craft, 1, &one(*amount, 1)).await?.0;
        let twice = w.put_chain(&w.x, craft, who, &one(*amount, 2)).await?.0;
        let said = w.put_chain(&w.x, craft, who, &one(*amount, 1)).await?.0;
        println!("   {amount} $CRAFT to {who}: {said} (one more: {over}; to the payer: {other}; twice: {twice})");
        made += if said == "ACCEPTED" { *amount } else { 0 };
    }
    println!("   {made} $CRAFT made for 8,000 paid");

    // 4. A FULL round's cost (entries made up, signed by the votes: the contract checks the same).
    let p = K::Params { n: 1, ..p };
    let c = || container(code, p.encode());
    let (at, mut took, mut held) = (w.now().await?, Vec::new(), Vec::new());
    for i in 0..128u32 {
        let owner = secret(w, 1000 + i);
        let e = T::Entry { seq: 3, prev: [0; 32], nonce: [1; 16], stamp: at, body: T::Body::Escrow { program: p.id(), terms: R::terms(&owner, &N::key(&owner).1), amount: 1000, until: 0 }, balance: 0, auth: T::Auth::Sig([0; 64]) };
        let sigs = vec![votes.sig(&p.chain(&owner).id(), 3, &e.hash(), at)];
        held.push(K::Deposit { owner, entry: e, sigs });
        let t = Instant::now();
        let said = put(if i % 2 == 0 { &w.x } else { &w.y }, c(), deposits(vec![held[i as usize].clone()]).encode(&p)).await?.0;
        took.push(t.elapsed().as_millis());
        if said != "ACCEPTED" {
            bail!("deposit {i} of the full round: {said}");
        }
    }
    let mut full = deposits(held);
    full.deposits.sort_by_key(|d| (d.entry.stamp, d.owner, d.entry.nonce));
    let ms = both(w, &p, &full).await?;
    println!("7  a round of 128: {} bytes; the first ten deposits taken in {} ms each, the last ten in {}; on both {ms} ms after", full.encode(&p).len(), took[..10].iter().sum::<u128>() / 10, took[118..].iter().sum::<u128>() / 10);
    Ok(())
}
