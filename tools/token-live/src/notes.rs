//! NOTES (TOKEN §7h) on nodes: who was paid out of a round, and never by whom.
//!   token-live … notes     a round of 32 deposits, 9 notes each, written through X and Y in turn; then one full list of 128
use super::*;
use craftworks_note_contract as N;
use std::collections::BTreeMap;

fn secret(w: &W, round: u8, i: u32) -> [u8; 32] {
    *blake3::Hasher::new_derive_key("token-live note secret").update(&w.salt).update(&[round]).update(&i.to_le_bytes()).finalize().as_bytes()
}

/// Both nodes' copies of a list, once they say the same (or as they are after a minute).
async fn both(w: &W, id: [u8; 32], want: usize) -> Result<(N::State, u128)> {
    let t = Instant::now();
    loop {
        let (x, y) = (get(&w.x, id).await?, get(&w.y, id).await?);
        let s = x.as_deref().and_then(N::State::decode).unwrap_or_default();
        if x == y && s.notes.len() == want {
            return Ok((s, t.elapsed().as_millis()));
        }
        if t.elapsed() > Duration::from_secs(60) {
            bail!("the copies differ after a minute: {} notes on X, {} on Y, {want} written", s.notes.len(), y.as_deref().and_then(N::State::decode).unwrap_or_default().notes.len());
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
}

/// A round of `n` deposits, a note of each in each of `lists` lists: what each receiver was given in all.
async fn round(w: &W, code: &[u8], no: u8, n: u32, lists: u8) -> Result<()> {
    let ring: Vec<[u8; 32]> = (0..n).map(|i| N::key(&secret(w, no, i)).1).collect();
    let round = *blake3::Hasher::new().update(&w.salt).update(&[no]).finalize().as_bytes();
    let (mut told, mut owed) = (BTreeMap::<[u8; 32], u32>::new(), BTreeMap::<[u8; 32], u32>::new());
    let (mut took, mut makes, mut size) = (Vec::new(), Vec::new(), 0);
    for list in 0..lists {
        let p = N::Params { round, ring: N::ring_hash(&ring), list };
        let c = || container(code, p.encode());
        let id: [u8; 32] = c().key().id().as_bytes().try_into()?;
        let ready = N::Ring::new(&p, &ring).map_err(|e| anyhow::anyhow!(e))?;
        let state = |notes: Vec<N::Note>| N::State { ring: ring.clone(), notes }.encode();
        let note = |i: u32, to: [u8; 32]| N::Note::make(&p, &ready, &secret(w, no, i), &to, &[list ^ i as u8; 32]).map_err(|e| anyhow::anyhow!(e));
        for i in 0..n {
            let to = did(1 + ((i + list as u32) % 7) as u8);
            *owed.entry(to).or_default() += 1;
            let t = Instant::now();
            let x = note(i, to)?;
            makes.push(t.elapsed().as_secs_f64() * 1e3);
            let t = Instant::now();
            let said = put(if i % 2 == 0 { &w.x } else { &w.y }, c(), state(vec![x])).await?;
            took.push(t.elapsed().as_millis());
            if said.0 != "ACCEPTED" {
                bail!("note {i} of list {list}: {}", said.0);
            }
        }
        if list == 0 {
            // What must not be taken: another receiver on somebody's note; a list of another ring; a second note of a
            // deposit is taken or not, but the list still holds one of each.
            let mut lie = note(1, did(2))?;
            lie.to = did(9);
            println!("  a note with its receiver changed: {}", put(&w.x, c(), state(vec![lie])).await?.0);
            println!("  the list with another ring: {}", put(&w.x, c(), N::State { ring: ring[1..].to_vec(), notes: vec![] }.encode()).await?.0);
            let old = did(1 + (3 % 7) as u8);
            println!("  a second note of one deposit: {}", put(&w.y, c(), state(vec![note(3, did(9))?])).await?.0);
            let s = both(w, id, n as usize).await?.0;
            if s.tally().contains_key(&did(9)) {
                *owed.get_mut(&old).unwrap() -= 1;
                *owed.entry(did(9)).or_default() += 1;
            }
        }
        let (s, ms) = both(w, id, n as usize).await?;
        size = s.encode().len();
        s.tally().into_iter().for_each(|(d, k)| *told.entry(d).or_default() += k);
        println!("  list {list}: {} notes, the same on both nodes {ms} ms after the last", s.notes.len());
    }
    took.sort();
    makes.sort_by(f64::total_cmp);
    println!(
        "round of {n}: a note made in {:.0} ms here, taken in {} ms ({} at most); a full list {size} bytes; the tally is {}",
        makes[makes.len() / 2],
        took[took.len() / 2],
        took[took.len() - 1],
        if told == owed { "EXACTLY what was given" } else { "WRONG" }
    );
    Ok(())
}

pub async fn run(w: &W, code: &[u8]) -> Result<()> {
    round(w, code, 1, 32, 9).await?;
    round(w, code, 2, 128, 1).await
}
