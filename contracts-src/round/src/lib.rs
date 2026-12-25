//! A contribution ROUND (docs/TOKEN.md §7h): many payers' deposits, and what each receiver is paid out of them IN ALL. Who
//! paid is public (it gives a level); whom each one's money went to is told nowhere: it is said by notes nobody can tie
//! to a deposit (`contracts-src/note`), and only their sum comes here.
//!
//! The state: the token's standard escrow SECTION, then
//!
//! 1. **DEPOSITS**, while it is open: escrows of one fixed amount to this round, each with its entry and the signatures
//!    that ACCEPTED it (so a made-up one cannot be listed: witnesses pay out no program that lists one). Past
//!    [`note::RING_MAX`] the earliest stand; the rest go to their owners again ([`round::HOLD`]).
//! 2. **THE RING**: which deposits the round is of, signed by the votes once [`ready`]. From then on it holds these alone, and
//!    their notes are written.
//! 3. **THE TALLY**: how many notes each receiver was given, added up from the lists by the votes' holders, who sign the very
//!    SECTION it makes: each receiver paid, all the rest Craftworks'. The contract holds it to nine tenths.
//!
//! Signatures are taken by the clock's tables, and never from before the round's deposits were made: who held votes long
//! ago signs nothing here. Of two rings or tallies the lowest try stands, then the lower hash (any copy says the same).

use craftworks_clock_contract::{State as Clock, NEED};
use craftworks_note_contract as note;
use craftworks_token_contract::{
    escrow::{self, EscrowRef, Section, SHARE_KEY},
    round::{self, ring_place, verdict_place},
    witness::WitnessSig,
    Body, Entry,
};

pub use round::Params;
pub type Why = &'static str;
pub type Did = [u8; 32];

/// Different accounts that make a round ready before its period ends.
pub const PEOPLE: usize = 32;
/// The longest entry a deposit carries, and the most signatures.
const ENTRY_MAX: usize = 4096;
const SIGS_MAX: usize = craftworks_clock_contract::VOTES as usize;

/// A vote holder's signature: its witness key (`Seat::by`), the height it signed at.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Sig {
    pub key: [u8; 32],
    pub at: u64,
    pub sig: [u8; 64],
}

/// Do these signatures say `entry` at (`chain`, `seq`) with [`NEED`] votes of ONE table, none made before `after`?
fn voted(clock: &Clock, chain: &[u8; 32], seq: u64, entry: &[u8; 32], sigs: &[Sig], after: u64) -> Result<(), Why> {
    const FEW: Why = "without the votes it needs";
    let table = clock.table_at(sigs.first().ok_or(FEW)?.at).ok_or(FEW)?;
    let mut votes = 0;
    for (i, s) in sigs.iter().enumerate() {
        let seat = table.seats.iter().find(|x| x.by == s.key).ok_or("signed by who holds no vote")?;
        if s.at < after || sigs[..i].iter().any(|x| x.key == s.key) || clock.table_at(s.at).map(|t| t.n) != Some(table.n) {
            return Err("signed twice, too early, or under two tables");
        }
        if !(WitnessSig { chain: *chain, seq, entry: *entry, at: s.at, sig: s.sig }).signed_by(&s.key) {
            return Err("a signature that does not hold");
        }
        votes += seat.votes as u32;
    }
    (votes >= NEED).then_some(()).ok_or(FEW)
}

/// One DEPOSIT: the escrow entry of `owner`'s chain, and the signatures that accepted it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Deposit {
    pub owner: Did,
    pub entry: Entry,
    pub sigs: Vec<Sig>,
}

impl Deposit {
    /// (its account, its notes' key), as its terms say.
    pub fn terms(&self) -> Option<(Did, [u8; 32])> {
        let Body::Escrow { terms, .. } = &self.entry.body else { return None };
        round::of_terms(terms)
    }
    pub fn escrow(&self, p: &Params) -> EscrowRef {
        (p.token, self.owner, self.entry.nonce)
    }
    /// Its place among the others: the earliest first.
    fn place(&self) -> (u64, Did, [u8; 16]) {
        (self.entry.stamp, self.owner, self.entry.nonce)
    }
    /// THE RULE of a deposit.
    pub fn holds(&self, p: &Params, clock: &Clock) -> Result<(), Why> {
        let Body::Escrow { program, amount, until, .. } = &self.entry.body else { return Err("a deposit that is no escrow") };
        if *program != p.id() || *amount != p.unit {
            return Err("an escrow to another round, or not of its amount");
        }
        let (_, key) = self.terms().ok_or("an escrow without a deposit's terms")?;
        if !note::key_ok(&key) {
            return Err("a key that is none");
        }
        let (from, to) = p.window();
        if !(from..to).contains(&self.entry.stamp) {
            return Err("a deposit of another period");
        }
        // (Taken back sooner, it could be shown here after, and nobody of the round be paid.)
        if *until != 0 && *until < self.entry.stamp.saturating_add(round::HOLD) {
            return Err("a deposit its owner may take back too soon");
        }
        voted(clock, &p.chain(&self.owner).id(), self.entry.seq, &self.entry.hash(), &self.sigs, self.entry.stamp)
    }
}

/// What the votes signed: at which try, and the signatures.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Seal {
    pub t: u32,
    pub sigs: Vec<Sig>,
}

/// The state (its section is made from it).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct State {
    /// By [`Deposit::place`].
    pub deposits: Vec<Deposit>,
    pub ring: Option<Seal>,
    /// The notes each receiver was given, by receiver.
    pub tally: Option<(Vec<(Did, u32)>, Seal)>,
}

/// What a ring's signatures say: these deposits, in their order.
pub fn ring_entry(deposits: &[Deposit]) -> [u8; 32] {
    let mut h = blake3::Hasher::new_derive_key("craftworks round ring");
    deposits.iter().for_each(|d| {
        h.update(&d.owner).update(&d.entry.hash());
    });
    *h.finalize().as_bytes()
}

/// May the votes close it over these deposits, the clock at `now`? Enough people, or its period over (then two deposits do).
pub fn ready(p: &Params, deposits: &[Deposit], now: u64) -> bool {
    let mut by: Vec<Did> = deposits.iter().filter_map(|d| d.terms().map(|x| x.0)).collect();
    by.sort();
    by.dedup();
    by.len() >= PEOPLE || (now >= p.window().1 && deposits.len() >= note::RING_MIN)
}

/// The notes' keys of a ring, in its order, and the lists they are written into.
pub fn keys(deposits: &[Deposit]) -> Vec<[u8; 32]> {
    deposits.iter().filter_map(|d| d.terms().map(|x| x.1)).collect()
}
pub fn lists(p: &Params, deposits: &[Deposit]) -> Vec<note::Params> {
    let (round, ring) = (p.id(), note::ring_hash(&keys(deposits)));
    (0..round::NOTES).map(|list| note::Params { round, ring, list }).collect()
}
/// The TALLY of the lists as read (each that is this round's; one not there gives nothing).
pub fn tally(p: &Params, deposits: &[Deposit], read: &dyn Fn(&note::Params) -> Option<note::State>) -> Vec<(Did, u32)> {
    let mut all = std::collections::BTreeMap::new();
    for l in lists(p, deposits) {
        for (to, n) in read(&l).filter(|s| s.holds(&l).is_ok()).map(|s| s.tally()).unwrap_or_default() {
            *all.entry(to).or_insert(0) += n;
        }
    }
    all.into_iter().collect()
}

/// A receiver's payout key: once each.
pub fn pay_key(d: &Did) -> [u8; 16] {
    blake3::Hasher::new_derive_key("craftworks round payout").update(d).finalize().as_bytes()[..16].try_into().unwrap()
}

/// The section of `deposits`, paid out as `tally` says (none: nothing decided yet).
pub fn section(p: &Params, deposits: &[Deposit], tally: Option<&[(Did, u32)]>) -> Section {
    let escrows = deposits.iter().map(|d| (d.escrow(p), p.unit, escrow::terms_hash(d.terms().map(|(b, k)| round::terms(&b, &k)).unwrap_or_default().as_slice()))).collect();
    let Some(tally) = tally else { return Section { escrows, ..Default::default() } };
    let part = p.unit / round::PARTS;
    let given: u128 = tally.iter().map(|x| x.1 as u128).sum();
    let mut pays: Vec<_> = tally.iter().map(|(d, n)| (pay_key(d), p.token, *d, part * *n as u128)).collect();
    pays.push((SHARE_KEY, p.token, p.share, (p.unit * deposits.len() as u128).saturating_sub(part * given)));
    pays.sort();
    Section { escrows, refunds: deposits.iter().map(|d| (d.escrow(p), 0)).collect(), pays }
}

impl State {
    pub fn section(&self, p: &Params) -> Section {
        section(p, &self.deposits, self.tally.as_ref().map(|x| &x.0[..]))
    }
    /// THE RULE of the seals (each deposit's is its own): the ring signed after its deposits, the tally after the ring.
    fn sealed(&self, p: &Params, clock: &Clock) -> Result<(), Why> {
        let after = self.deposits.iter().map(|d| d.entry.stamp).max().unwrap_or(0);
        let Some(r) = &self.ring else { return if self.tally.is_none() { Ok(()) } else { Err("a tally before its ring") } };
        if !(note::RING_MIN..=note::RING_MAX).contains(&self.deposits.len()) {
            return Err("a ring too small or too large");
        }
        voted(clock, &ring_place(&p.id()), r.t as u64, &ring_entry(&self.deposits), &r.sigs, after)?;
        let Some((lines, s)) = &self.tally else { return Ok(()) };
        if lines.windows(2).any(|w| w[0].0 >= w[1].0) || lines.iter().any(|x| x.1 == 0) {
            return Err("receivers out of order, twice, or of nothing");
        }
        if lines.iter().map(|x| x.1 as u64).sum::<u64>() > self.deposits.len() as u64 * round::NOTES as u64 {
            return Err("more notes than its deposits have");
        }
        let after = r.sigs.iter().map(|s| s.at).max().unwrap_or(after);
        voted(clock, &verdict_place(&p.id()), s.t as u64, &self.section(p).hash(), &s.sigs, after)
    }
    /// The whole state holds.
    pub fn holds(&self, p: &Params, clock: &Clock) -> Result<(), Why> {
        if self.deposits.len() > note::RING_MAX || self.deposits.windows(2).any(|w| w[0].place() >= w[1].place()) {
            return Err("deposits out of order, twice, or too many");
        }
        self.deposits.iter().try_for_each(|d| d.holds(p, clock))?;
        self.sealed(p, clock)
    }
    fn rank(&self, p: &Params) -> (u32, [u8; 32], u32, [u8; 32]) {
        const NONE: (u32, [u8; 32]) = (u32::MAX, [255; 32]);
        let r = self.ring.as_ref().map_or(NONE, |r| (r.t, ring_entry(&self.deposits)));
        let t = self.tally.as_ref().map_or(NONE, |t| (t.1.t, self.section(p).hash()));
        (r.0, r.1, t.0, t.1)
    }

    /// Everything after the section.
    pub fn body(&self) -> Vec<u8> {
        let mut v = b"CWRD".to_vec();
        let sigs = |v: &mut Vec<u8>, s: &[Sig]| {
            v.push(s.len() as u8);
            for x in s {
                v.extend_from_slice(&x.key);
                v.extend_from_slice(&x.at.to_le_bytes());
                v.extend_from_slice(&x.sig);
            }
        };
        v.push(self.deposits.len() as u8);
        for d in &self.deposits {
            let e = d.entry.encode();
            v.extend_from_slice(&d.owner);
            v.extend_from_slice(&(e.len() as u16).to_le_bytes());
            v.extend_from_slice(&e);
            sigs(&mut v, &d.sigs);
        }
        v.push(self.ring.is_some() as u8 + self.tally.is_some() as u8);
        if let Some(r) = &self.ring {
            v.extend_from_slice(&r.t.to_le_bytes());
            sigs(&mut v, &r.sigs);
        }
        if let Some((lines, s)) = &self.tally {
            v.extend_from_slice(&(lines.len() as u16).to_le_bytes());
            for (d, n) in lines {
                v.extend_from_slice(d);
                v.extend_from_slice(&n.to_le_bytes());
            }
            v.extend_from_slice(&s.t.to_le_bytes());
            sigs(&mut v, &s.sigs);
        }
        v
    }
    pub fn read_body(b: &[u8]) -> Option<State> {
        let mut r = R(b.strip_prefix(b"CWRD")?);
        fn sigs(r: &mut R) -> Option<Vec<Sig>> {
            let n = r.arr::<1>()?[0] as usize;
            (n <= SIGS_MAX).then_some(())?;
            (0..n).map(|_| Some(Sig { key: r.arr()?, at: u64::from_le_bytes(r.arr()?), sig: r.arr()? })).collect()
        }
        let n = r.arr::<1>()?[0] as usize;
        (n <= note::RING_MAX).then_some(())?;
        let deposits = (0..n)
            .map(|_| {
                let (owner, len) = (r.arr()?, u16::from_le_bytes(r.arr()?) as usize);
                (len <= ENTRY_MAX).then_some(())?;
                let entry = Entry::decode(r.take(len)?)?;
                Some(Deposit { owner, entry, sigs: sigs(&mut r)? })
            })
            .collect::<Option<_>>()?;
        let k = r.arr::<1>()?[0];
        (k <= 2).then_some(())?;
        let ring = if k > 0 { Some(Seal { t: u32::from_le_bytes(r.arr()?), sigs: sigs(&mut r)? }) } else { None };
        let tally = if k > 1 {
            let n = u16::from_le_bytes(r.arr()?) as usize;
            (n <= note::RING_MAX * round::NOTES as usize).then_some(())?;
            let lines = (0..n).map(|_| Some((r.arr()?, u32::from_le_bytes(r.arr()?)))).collect::<Option<_>>()?;
            Some((lines, Seal { t: u32::from_le_bytes(r.arr()?), sigs: sigs(&mut r)? }))
        } else {
            None
        };
        r.0.is_empty().then_some(State { deposits, ring, tally })
    }
    pub fn encode(&self, p: &Params) -> Vec<u8> {
        [self.section(p).encode(), self.body()].concat()
    }
    /// Read: its section exactly the one it makes. (Whether it HOLDS, the clock says.)
    pub fn decode(p: &Params, b: &[u8]) -> Option<State> {
        let (sec, rest) = Section::decode_prefix(b)?;
        let s = Self::read_body(rest)?;
        (sec == s.section(p)).then_some(s)
    }

    /// What a copy holds, said shortly: 8 bytes a deposit, then what is signed.
    pub fn summary(&self, p: &Params) -> Vec<u8> {
        let (rt, rh, tt, th) = self.rank(p);
        let mut v = [&rt.to_le_bytes()[..], &rh, &tt.to_le_bytes(), &th].concat();
        self.deposits.iter().for_each(|d| v.extend_from_slice(&short(d)));
        v
    }
    /// What a copy that says `theirs` lacks (its deposits not there; a ring goes with all of them).
    pub fn delta(&self, p: &Params, theirs: &[u8]) -> Vec<u8> {
        let mine = self.summary(p);
        if theirs.len() < 72 || theirs[..72] != mine[..72] {
            return self.body();
        }
        let lacks: Vec<Deposit> = self.deposits.iter().filter(|d| !theirs[72..].chunks(8).any(|h| h == short(d))).cloned().collect();
        if lacks.is_empty() || self.ring.is_some() { vec![] } else { State { deposits: lacks, ring: None, tally: None }.body() }
    }
}
fn short(d: &Deposit) -> [u8; 8] {
    d.entry.hash()[..8].try_into().unwrap()
}

/// THE MERGE of `given` into `held` (which holds): the same in every order. An open round is the union of its deposits, the
/// earliest standing; a ring signed ends that; of two signed, the lower rank. Only what is new is checked.
pub fn merge(p: &Params, held: &State, given: &State, clock: &Clock) -> Result<State, Why> {
    if held == given {
        return Ok(held.clone());
    }
    let had = |d: &Deposit| held.deposits.iter().any(|h| h.owner == d.owner && h.entry == d.entry);
    if given.ring.is_some() {
        if given.deposits.len() > note::RING_MAX || given.deposits.windows(2).any(|w| w[0].place() >= w[1].place()) {
            return Err("deposits out of order, twice, or too many");
        }
        given.deposits.iter().filter(|d| !had(d)).try_for_each(|d| d.holds(p, clock))?;
        given.sealed(p, clock)?;
        return Ok(if given.rank(p) < held.rank(p) { given.clone() } else { held.clone() });
    }
    if held.ring.is_some() {
        return Ok(held.clone());
    }
    let mut out = held.deposits.clone();
    for d in given.deposits.iter().filter(|d| !had(d)) {
        // (A place full of earlier ones: not even checked.)
        if out.len() >= note::RING_MAX && out.last().is_some_and(|x| x.place() < d.place()) {
            continue;
        }
        d.holds(p, clock)?;
        if let Err(i) = out.binary_search_by_key(&d.place(), Deposit::place) {
            out.insert(i, d.clone());
            out.truncate(note::RING_MAX);
        }
    }
    Ok(State { deposits: out, ring: None, tally: None })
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
    use super::{merge, Params, State as S};
    use craftworks_clock_contract::wire;
    use freenet_stdlib::prelude::*;

    pub struct Round;

    #[contract]
    impl ContractInterface for Round {
        fn validate_state(parameters: Parameters<'static>, state: State<'static>, related: RelatedContracts<'static>) -> Result<ValidateResult, ContractError> {
            let Some((p, s)) = Params::decode(parameters.as_ref()).and_then(|p| Some((p, S::decode(&p, state.as_ref())?))) else { return Ok(ValidateResult::Invalid) };
            if s == S::default() {
                return Ok(ValidateResult::Valid);
            }
            let id = ContractInstanceId::new(p.clock);
            let Some((_, clock)) = related.states().find(|(x, _)| **x == id) else { return Ok(ValidateResult::RequestRelated(vec![id])) };
            let clock = clock.as_ref().and_then(|b| wire::decode(b.as_ref()));
            Ok(if clock.is_some_and(|c| s.holds(&p, &c).is_ok()) { ValidateResult::Valid } else { ValidateResult::Invalid })
        }

        fn update_state(parameters: Parameters<'static>, state: State<'static>, data: Vec<UpdateData<'static>>) -> Result<UpdateModification<'static>, ContractError> {
            let p = Params::decode(parameters.as_ref()).ok_or(ContractError::InvalidState)?;
            let mut held = S::decode(&p, state.as_ref()).ok_or(ContractError::InvalidState)?;
            let (mut clock, mut given) = (None, Vec::new());
            for x in &data {
                let b: &[u8] = match x {
                    UpdateData::State(s) => s.as_ref(),
                    UpdateData::Delta(d) => d.as_ref(),
                    UpdateData::StateAndDelta { state, .. } => state.as_ref(),
                    UpdateData::RelatedState { related_to, state } => {
                        if related_to.as_bytes() == p.clock {
                            clock = Some(wire::decode(state.as_ref()).ok_or(ContractError::InvalidUpdate)?);
                        }
                        continue;
                    }
                    _ => continue,
                };
                if !b.is_empty() {
                    given.push(S::read_body(b).or_else(|| S::decode(&p, b)).ok_or(ContractError::InvalidUpdate)?);
                }
            }
            given.retain(|g| *g != held && *g != S::default());
            if given.is_empty() {
                return Ok(UpdateModification::valid(state));
            }
            let Some(clock) = clock else {
                return UpdateModification::requires(vec![RelatedContract { contract_instance_id: ContractInstanceId::new(p.clock), mode: RelatedMode::StateOnce }]);
            };
            for g in &given {
                held = merge(&p, &held, g, &clock).map_err(|w| ContractError::InvalidUpdateWithInfo { reason: w.into() })?;
            }
            Ok(UpdateModification::valid(held.encode(&p).into()))
        }

        fn summarize_state(parameters: Parameters<'static>, state: State<'static>) -> Result<StateSummary<'static>, ContractError> {
            let p = Params::decode(parameters.as_ref()).ok_or(ContractError::InvalidState)?;
            Ok(StateSummary::from(S::decode(&p, state.as_ref()).ok_or(ContractError::InvalidState)?.summary(&p)))
        }

        fn get_state_delta(parameters: Parameters<'static>, state: State<'static>, summary: StateSummary<'static>) -> Result<StateDelta<'static>, ContractError> {
            let p = Params::decode(parameters.as_ref()).ok_or(ContractError::InvalidState)?;
            Ok(StateDelta::from(S::decode(&p, state.as_ref()).ok_or(ContractError::InvalidState)?.delta(&p, summary.as_ref())))
        }
    }
}
