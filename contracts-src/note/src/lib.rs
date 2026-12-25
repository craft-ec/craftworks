//! NOTES (docs/TOKEN.md §7h): one LIST of a contribution round. A round's deposits are public, each with a key K = kG; who
//! they reward must not be told beside who paid. So each deposit writes one note into each of the round's lists: "a tenth
//! of a deposit goes to `to`", with a proof that ONE key of the round's RING made it — not which.
//!
//! - **ONCE EACH**: a note's TAG is k⁻¹·U, `U` this list's own point. One key has one tag in a list, so a second note of
//!   it takes the first's place or falls ([`Note::over`]); in another list, or round, its tag is another, and nothing
//!   ties the two together.
//! - **BY ITSELF**: a list is named by the ring it is for ([`Params::ring`]) and holds that ring, so it is checked with nothing
//!   else read — no clock, no other contract. That the ring is the round's is for who reads it (the ring 11 votes signed).
//! - **NO FLOOD**: at most a note a deposit.
//!
//! The proof is Triptych (eprint 2020/018), by Tari's library: EXPERIMENTAL by its authors' word. To be reviewed, with this
//! use of it, before real money rests on it.

use curve25519_dalek::{constants::RISTRETTO_BASEPOINT_POINT as G, ristretto::CompressedRistretto, traits::IsIdentity, RistrettoPoint, Scalar};
use merlin::Transcript;
use std::sync::Arc;
use triptych::{
    parameters::TriptychParameters,
    proof::TriptychProof,
    statement::{TriptychInputSet, TriptychStatement},
    witness::TriptychWitness,
};

pub type Why = &'static str;
pub type Did = [u8; 32];

pub const NOTES: u8 = 0x52;
/// The most deposits one ring holds, and the fewest a proof is of.
pub const RING_MAX: usize = 128;
pub const RING_MIN: usize = 2;
const STATE: &[u8; 4] = b"CWN1";
const DELTA: &[u8; 4] = b"CWNd";

fn wide(what: &str, parts: &[&[u8]]) -> [u8; 64] {
    let mut h = blake3::Hasher::new_derive_key(what);
    parts.iter().for_each(|p| {
        h.update(p);
    });
    let mut out = [0; 64];
    h.finalize_xof().fill(&mut out);
    out
}

/// A deposit's KEY pair from its secret (32 fresh bytes, kept sealed): what its notes are made with, and what it shows.
pub fn key(secret: &[u8; 32]) -> (Scalar, [u8; 32]) {
    let k = Scalar::from_bytes_mod_order_wide(&wide("craftworks note key", &[secret]));
    (k, (G * k).compress().to_bytes())
}
/// Is `k` a key a deposit may show? (A round takes no other: one that does not read would spoil its ring.)
pub fn key_ok(k: &[u8; 32]) -> bool {
    point(k).is_some()
}
fn point(b: &[u8; 32]) -> Option<RistrettoPoint> {
    CompressedRistretto(*b).decompress().filter(|p| !p.is_identity())
}
/// A ring's NAME: its keys in their order.
pub fn ring_hash(keys: &[[u8; 32]]) -> [u8; 32] {
    let mut h = blake3::Hasher::new_derive_key("craftworks note ring");
    keys.iter().for_each(|k| {
        h.update(k);
    });
    *h.finalize().as_bytes()
}

/// Which list: its round (a contract id), the ring it is for, and its number.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Params {
    pub round: [u8; 32],
    pub ring: [u8; 32],
    pub list: u8,
}

impl Params {
    pub fn encode(&self) -> Vec<u8> {
        [&[NOTES][..], &self.round, &self.ring, &[self.list]].concat()
    }
    pub fn decode(b: &[u8]) -> Option<Params> {
        let mut r = R(b.strip_prefix(&[NOTES])?);
        let p = Params { round: r.arr()?, ring: r.arr()?, list: r.arr::<1>()?[0] };
        r.0.is_empty().then_some(p)
    }
    /// What a note's proof is over.
    fn transcript(&self, to: &Did) -> Transcript {
        let mut t = Transcript::new(b"craftworks note");
        t.append_message(b"list", &self.encode());
        t.append_message(b"to", to);
        t
    }
}

/// A list's ring made ready: every proof of it is made and checked against this.
pub struct Ring {
    pub keys: Vec<[u8; 32]>,
    params: Arc<TriptychParameters>,
    set: Arc<TriptychInputSet>,
}

impl Ring {
    pub fn new(p: &Params, keys: &[[u8; 32]]) -> Result<Ring, Why> {
        if !(RING_MIN..=RING_MAX).contains(&keys.len()) {
            return Err("a ring too small or too large");
        }
        if ring_hash(keys) != p.ring {
            return Err("a ring that is not this list's");
        }
        let points = keys.iter().map(point).collect::<Option<Vec<_>>>().ok_or("a key that is none")?;
        // 2^m places, m ≥ 2 (the scheme's least): the last key fills the rest, still one key with one tag.
        let m = keys.len().next_power_of_two().trailing_zeros().max(2);
        let u = RistrettoPoint::from_uniform_bytes(&wide("craftworks note tag", &[&p.encode()]));
        let params = Arc::new(TriptychParameters::new_with_generators(2, m, &G, &u).map_err(|_| "a ring that is none")?);
        let set = Arc::new(TriptychInputSet::new_with_padding(&points, &params).map_err(|_| "a ring that is none")?);
        Ok(Ring { keys: keys.to_vec(), params, set })
    }
}

/// One NOTE: a tenth of one of the round's deposits, to `to`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Note {
    pub tag: [u8; 32],
    pub to: Did,
    pub proof: Vec<u8>,
}

/// The library's proof wants a source of randomness: the note's own secret, what it says, and the caller's fresh bytes.
struct Rand(blake3::OutputReader);
impl rand_core::RngCore for Rand {
    fn next_u32(&mut self) -> u32 {
        rand_core::impls::next_u32_via_fill(self)
    }
    fn next_u64(&mut self) -> u64 {
        rand_core::impls::next_u64_via_fill(self)
    }
    fn fill_bytes(&mut self, b: &mut [u8]) {
        self.0.fill(b);
    }
    fn try_fill_bytes(&mut self, b: &mut [u8]) -> Result<(), rand_core::Error> {
        self.0.fill(b);
        Ok(())
    }
}
impl rand_core::CryptoRng for Rand {}

impl Note {
    /// MADE by the deposit whose key `secret` gives, to `to`; `rand`: 32 fresh bytes.
    pub fn make(p: &Params, ring: &Ring, secret: &[u8; 32], to: &Did, rand: &[u8; 32]) -> Result<Note, Why> {
        let (k, shown) = key(secret);
        let l = ring.keys.iter().position(|x| *x == shown).ok_or("a key not in the ring")?;
        let w = TriptychWitness::new(&ring.params, l as u32, &k).map_err(|_| "a key that is none")?;
        let tag = w.compute_linking_tag();
        let s = TriptychStatement::new(&ring.params, &ring.set, &tag).map_err(|_| "a tag that is none")?;
        let mut h = blake3::Hasher::new_derive_key("craftworks note randomness");
        h.update(secret).update(rand).update(&p.encode()).update(to);
        let proof = TriptychProof::prove_with_rng(&w, &s, &mut Rand(h.finalize_xof()), &mut p.transcript(to)).map_err(|_| "a proof that could not be made")?;
        Ok(Note { tag: tag.compress().to_bytes(), to: *to, proof: proof.to_bytes() })
    }
    /// Which of two of one tag stands: by whom they pay, then by their bytes (any copy says the same).
    fn over(&self, other: &Note) -> bool {
        let rank = |n: &Note| *blake3::Hasher::new_derive_key("craftworks note rank").update(&n.tag).update(&n.to).finalize().as_bytes();
        (rank(self), &self.proof) < (rank(other), &other.proof)
    }
    fn hash(&self) -> [u8; 8] {
        wide("craftworks note", &[&self.tag, &self.to, &self.proof])[..8].try_into().unwrap()
    }
}

/// Do ALL of `notes` hold? (Checked together: many cost little more than a few.)
pub fn hold(p: &Params, ring: &Ring, notes: &[&Note]) -> Result<(), Why> {
    if notes.is_empty() {
        return Ok(());
    }
    let (mut st, mut pf, mut tr) = (Vec::new(), Vec::new(), Vec::new());
    for n in notes {
        let tag = point(&n.tag).ok_or("a tag that is none")?;
        st.push(TriptychStatement::new(&ring.params, &ring.set, &tag).map_err(|_| "a tag that is none")?);
        pf.push(TriptychProof::from_bytes(&n.proof).map_err(|_| "a proof that does not read")?);
        tr.push(p.transcript(&n.to));
    }
    TriptychProof::verify_batch(&st, &pf, &mut tr).map_err(|_| "a note no deposit of the ring made")
}

/// The state: the ring, and its notes by tag.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct State {
    pub ring: Vec<[u8; 32]>,
    pub notes: Vec<Note>,
}

fn put_notes<'a>(v: &mut Vec<u8>, notes: impl ExactSizeIterator<Item = &'a Note>) {
    v.extend_from_slice(&(notes.len() as u32).to_le_bytes());
    for n in notes {
        v.extend_from_slice(&n.tag);
        v.extend_from_slice(&n.to);
        v.extend_from_slice(&(n.proof.len() as u16).to_le_bytes());
        v.extend_from_slice(&n.proof);
    }
}
fn read_notes(r: &mut R) -> Option<Vec<Note>> {
    let n = u32::from_le_bytes(r.arr()?) as usize;
    (n <= RING_MAX).then_some(())?;
    (0..n)
        .map(|_| {
            let (tag, to, len) = (r.arr()?, r.arr()?, u16::from_le_bytes(r.arr()?) as usize);
            Some(Note { tag, to, proof: r.take(len)?.to_vec() })
        })
        .collect()
}

impl State {
    pub fn encode(&self) -> Vec<u8> {
        let mut v = STATE.to_vec();
        v.push(self.ring.len() as u8);
        self.ring.iter().for_each(|k| v.extend_from_slice(k));
        put_notes(&mut v, self.notes.iter());
        v
    }
    pub fn decode(b: &[u8]) -> Option<State> {
        let mut r = R(b.strip_prefix(STATE)?);
        let n = r.arr::<1>()?[0] as usize;
        let ring = (0..n).map(|_| r.arr()).collect::<Option<_>>()?;
        let notes = read_notes(&mut r)?;
        r.0.is_empty().then_some(State { ring, notes })
    }
    /// THE RULE of a list: its own ring, its notes in order, a tag once, every proof holding.
    pub fn holds(&self, p: &Params) -> Result<Ring, Why> {
        let ring = Ring::new(p, &self.ring)?;
        if self.notes.len() > self.ring.len() || self.notes.windows(2).any(|w| w[0].tag >= w[1].tag) {
            return Err("notes out of order, or more than deposits");
        }
        hold(p, &ring, &self.notes.iter().collect::<Vec<_>>())?;
        Ok(ring)
    }
    /// What each receiver was given here: how many notes.
    pub fn tally(&self) -> std::collections::BTreeMap<Did, u32> {
        let mut m = std::collections::BTreeMap::new();
        self.notes.iter().for_each(|n| *m.entry(n.to).or_default() += 1);
        m
    }
    /// The notes of `given` that would stand here.
    pub fn news<'a>(&self, given: &'a [Note]) -> Vec<&'a Note> {
        given.iter().filter(|g| self.notes.binary_search_by(|n| n.tag.cmp(&g.tag)).map_or(true, |i| g.over(&self.notes[i]))).collect()
    }
    /// Take `n` (checked already).
    fn take(&mut self, n: &Note) {
        match self.notes.binary_search_by(|x| x.tag.cmp(&n.tag)) {
            Ok(i) if n.over(&self.notes[i]) => self.notes[i] = n.clone(),
            Ok(_) => {}
            Err(i) => self.notes.insert(i, n.clone()),
        }
    }
    /// THE MERGE: the union, one note a tag — the same in every order. Only what is new is checked.
    pub fn merge(&mut self, p: &Params, ring: &Ring, given: &[Note]) -> Result<(), Why> {
        let news = self.news(given);
        hold(p, ring, &news)?;
        news.into_iter().for_each(|n| self.take(n));
        Ok(())
    }
    /// What a copy holds, said shortly; and what one that says `theirs` lacks.
    pub fn summary(&self) -> Vec<u8> {
        self.notes.iter().flat_map(Note::hash).collect()
    }
    pub fn delta(&self, theirs: &[u8]) -> Vec<u8> {
        let lacks: Vec<&Note> = self.notes.iter().filter(|n| !theirs.chunks(8).any(|h| h == n.hash())).collect();
        if lacks.is_empty() { vec![] } else { delta(&lacks) }
    }
}

/// Notes alone: what a writer sends.
pub fn delta(notes: &[&Note]) -> Vec<u8> {
    let mut v = DELTA.to_vec();
    put_notes(&mut v, notes.iter().copied());
    v
}
pub fn read_delta(b: &[u8]) -> Option<Vec<Note>> {
    let mut r = R(b.strip_prefix(DELTA)?);
    let n = read_notes(&mut r)?;
    r.0.is_empty().then_some(n)
}

struct R<'a>(&'a [u8]);
impl<'a> R<'a> {
    fn take(&mut self, n: usize) -> Option<&'a [u8]> {
        let (a, b) = self.0.split_at_checked(n)?;
        self.0 = b;
        Some(a)
    }
    fn arr<const N: usize>(&mut self) -> Option<[u8; N]> {
        self.take(N)?.try_into().ok()
    }
}

#[cfg(test)]
mod tests;

#[cfg(feature = "freenet-main-contract")]
mod contract {
    use super::{read_delta, Params, Ring, State as S};
    use freenet_stdlib::prelude::*;

    pub struct Notes;

    #[contract]
    impl ContractInterface for Notes {
        fn validate_state(parameters: Parameters<'static>, state: State<'static>, _related: RelatedContracts<'static>) -> Result<ValidateResult, ContractError> {
            let ok = Params::decode(parameters.as_ref()).zip(S::decode(state.as_ref())).is_some_and(|(p, s)| s.holds(&p).is_ok());
            Ok(if ok { ValidateResult::Valid } else { ValidateResult::Invalid })
        }

        fn update_state(parameters: Parameters<'static>, state: State<'static>, data: Vec<UpdateData<'static>>) -> Result<UpdateModification<'static>, ContractError> {
            let p = Params::decode(parameters.as_ref()).ok_or(ContractError::InvalidState)?;
            let mut held = S::decode(state.as_ref()).ok_or(ContractError::InvalidState)?;
            let mut ring = None;
            for x in &data {
                let b: &[u8] = match x {
                    UpdateData::State(s) => s.as_ref(),
                    UpdateData::Delta(d) => d.as_ref(),
                    UpdateData::StateAndDelta { state, .. } => state.as_ref(),
                    _ => continue,
                };
                if b.is_empty() {
                    continue;
                }
                let given = read_delta(b).or_else(|| S::decode(b).filter(|s| s.ring == held.ring).map(|s| s.notes)).ok_or(ContractError::InvalidUpdate)?;
                if held.news(&given).is_empty() {
                    continue;
                }
                let bad = |w: super::Why| ContractError::InvalidUpdateWithInfo { reason: w.into() };
                if ring.is_none() {
                    ring = Some(Ring::new(&p, &held.ring).map_err(bad)?);
                }
                held.merge(&p, ring.as_ref().unwrap(), &given).map_err(bad)?;
            }
            Ok(UpdateModification::valid(held.encode().into()))
        }

        fn summarize_state(_p: Parameters<'static>, state: State<'static>) -> Result<StateSummary<'static>, ContractError> {
            Ok(StateSummary::from(S::decode(state.as_ref()).ok_or(ContractError::InvalidState)?.summary()))
        }

        fn get_state_delta(_p: Parameters<'static>, state: State<'static>, summary: StateSummary<'static>) -> Result<StateDelta<'static>, ContractError> {
            Ok(StateDelta::from(S::decode(state.as_ref()).ok_or(ContractError::InvalidState)?.delta(summary.as_ref())))
        }
    }
}
