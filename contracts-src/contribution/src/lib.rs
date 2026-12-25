//! A CONTRIBUTION (docs/TOKEN.md §7): what someone pays, divided among those it rewards — an APP over the token's escrow,
//! not part of the token. One contract per payment ([`Params`]): the payer ESCROWS the amount to it (terms [`terms`],
//! never reclaimable), and its state is the token's standard escrow SECTION, then the payer's signed [`Split`].
//!
//! - **A SPLIT says who the payment went to SO FAR**: each receiver's total to date, through day `day` of `days`. The
//!   payer's pages sign it again as things are used (`n` counts them: the highest stands), so days are never added up and
//!   nothing rounds to more than was paid. The first, empty, is signed as the payment is made: there is always one.
//! - **AT MOST [`PAID_PCT`]% of the days covered** goes to receivers, never to the payer
//!   (the chain, or the account it gives for: `Params::by`). ALL THE REST — the network's share,
//!   and every day nothing was used — is CRAFTWORKS' (owner 12-25: "10 is for craftworks"): the account `share`, by a payout
//!   anyone appends to its public chain, so its income is anyone's to add up, and no payment ever waits for it.
//! - **MATCHED** (`Definition::matched`): everyone paid here, Craftworks too, gets as much of the matching token, new. So as
//!   much of it is made as was ever paid, with no most: the same money may be paid again and again.
//! - **WHAT PAYING ONESELF COSTS**: a payer with a second account gets all but the house's share back, and the match of what
//!   it got with it — each unit for (100 − PAID_PCT) / PAID_PCT = 0.111 of a unit paid. It is worth doing whenever the
//!   matching token sells for more; no rule here can stop that while the payer says who is paid. For whoever holds the
//!   `share` account it costs NOTHING. So nothing may be decided by how much of the matching token someone holds.
//! - **IT CLOSES** at `close` on the network's clock: no split is taken after it, and witnesses sign its release only then
//!   (the escrow's terms: `escrow::closing_terms`). So it is paid out once, by anyone, the payer there or not.
//!
//! Its signing `key` is made by the payer for this payment alone; the escrow, signed by the payer's account, names this
//! contract and so the key: no key log to read. That each escrow is real and accepted, witnesses check
//! (`wallet::program_backed`).

use craftworks_token_contract::escrow::{self, EscrowRef, Section, SHARE_KEY};
use ed25519_dalek::{Signature, Signer, SigningKey, VerifyingKey};

pub type Why = &'static str;
pub type Did = [u8; 32];

pub use craftworks_token_contract::contribution::{Params, DAYS_MAX, LINES_MAX, PAID_PCT};

/// WHO THE PAYMENT WENT TO through day `day`: each receiver's total to date. `n`: which of the payer's splits (a second
/// device's use may come after a day was signed).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Split {
    /// The payer's escrow: its nonce and amount.
    pub escrow: [u8; 16],
    pub amount: u128,
    pub n: u32,
    pub day: u16,
    /// By receiver, each once.
    pub lines: Vec<(Did, u128)>,
    pub sig: [u8; 64],
}

impl Split {
    fn body(&self) -> Vec<u8> {
        let mut v = [&self.escrow[..], &self.amount.to_le_bytes(), &self.n.to_le_bytes(), &self.day.to_le_bytes(), &(self.lines.len() as u32).to_le_bytes()].concat();
        for (d, a) in &self.lines {
            v.extend_from_slice(d);
            v.extend_from_slice(&a.to_le_bytes());
        }
        v
    }
    fn message(&self, p: &Params) -> [u8; 32] {
        *blake3::Hasher::new_derive_key("craftworks contribution split").update(&p.encode()).update(&self.body()).finalize().as_bytes()
    }
    /// Made and signed: `totals` in any order (nothing owed: left out).
    pub fn sign(p: &Params, escrow: [u8; 16], amount: u128, n: u32, day: u16, totals: &[(Did, u128)], key: &SigningKey) -> Result<Split, Why> {
        let mut lines: Vec<(Did, u128)> = totals.iter().filter(|x| x.1 > 0).copied().collect();
        lines.sort();
        let mut s = Split { escrow, amount, n, day, lines, sig: [0; 64] };
        s.sig = key.sign(&s.message(p)).to_bytes();
        s.holds(p).map(|_| s)
    }
    /// THE RULE of a split.
    pub fn holds(&self, p: &Params) -> Result<(), Why> {
        if self.amount == 0 || !(1..=p.days).contains(&self.day) {
            return Err("a split of nothing, or of a day that is not its payment's");
        }
        if self.lines.len() > LINES_MAX || self.lines.windows(2).any(|w| w[0].0 >= w[1].0) || self.lines.iter().any(|x| x.1 == 0) {
            return Err("receivers out of order, twice, too many, or of nothing");
        }
        if self.lines.iter().any(|x| x.0 == p.payer || x.0 == p.by) {
            return Err("a payer paying itself");
        }
        let paid = self.lines.iter().try_fold(0u128, |s, x| s.checked_add(x.1)).ok_or("an overflow")?;
        if p.most(self.amount, self.day).is_none_or(|m| paid > m) {
            return Err("more than its days' share");
        }
        let key = VerifyingKey::from_bytes(&p.key).map_err(|_| "a key that is none")?;
        key.verify_strict(&self.message(p), &Signature::from_bytes(&self.sig)).map_err(|_| "a split its payer did not sign")
    }
    /// The VERDICT it makes: each receiver paid, all the rest Craftworks', nothing refunded.
    pub fn section(&self, p: &Params) -> Section {
        let r: EscrowRef = (p.token, p.payer, self.escrow);
        let mut pays: Vec<_> = self.lines.iter().map(|(d, a)| (pay_key(d), p.token, *d, *a)).collect();
        let rest = self.amount - self.lines.iter().map(|x| x.1).sum::<u128>();
        pays.push((SHARE_KEY, p.token, p.share, rest));
        pays.sort();
        Section { escrows: vec![(r, self.amount, escrow::terms_hash(&p.terms()))], refunds: vec![(r, 0)], pays }
    }
    /// Which of two stands: the higher `n`; of one `n` (two devices at once), the lower hash (any copy says the same).
    fn over(&self, other: &Split, p: &Params) -> bool {
        (self.n, std::cmp::Reverse(self.message(p))) > (other.n, std::cmp::Reverse(other.message(p)))
    }
}

/// A receiver's payout key: once each.
pub fn pay_key(d: &Did) -> [u8; 16] {
    blake3::Hasher::new_derive_key("craftworks contribution payout").update(d).finalize().as_bytes()[..16].try_into().unwrap()
}

/// The state: nothing yet, or the split that stands (its section said first, for the token's readers).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct State(pub Option<Split>);

impl State {
    pub fn encode(&self, p: &Params) -> Vec<u8> {
        let Some(s) = &self.0 else { return Section::default().encode() };
        [s.section(p).encode(), s.body(), s.sig.to_vec()].concat()
    }
    /// Read AND checked: a split that holds, its section exactly the one it makes.
    pub fn decode(p: &Params, b: &[u8]) -> Result<State, Why> {
        const BAD: Why = "a state that does not read";
        let (sec, rest) = Section::decode_prefix(b).ok_or(BAD)?;
        if rest.is_empty() {
            return if sec == Section::default() { Ok(State(None)) } else { Err("a verdict nobody signed") };
        }
        let mut r = R(rest);
        let s = (|| {
            let (escrow, amount, turn, day) = (r.arr()?, u128::from_le_bytes(r.arr()?), u32::from_le_bytes(r.arr()?), u16::from_le_bytes(r.arr()?));
            let n = u32::from_le_bytes(r.arr()?) as usize;
            (n <= LINES_MAX).then_some(())?;
            let lines = (0..n).map(|_| Some((r.arr()?, u128::from_le_bytes(r.arr()?)))).collect::<Option<_>>()?;
            let sig = r.arr()?;
            r.0.is_empty().then_some(Split { escrow, amount, n: turn, day, lines, sig })
        })()
        .ok_or(BAD)?;
        s.holds(p)?;
        if sec != s.section(p) {
            return Err("a verdict that is not its split's");
        }
        Ok(State(Some(s)))
    }
}

/// `held` taking `given` at clock height `now`: past the close, what is held stays (a copy holding nothing takes it still).
pub fn merge(p: &Params, held: State, given: State, now: u64) -> State {
    match (held.0, given.0) {
        (Some(h), Some(g)) if now < p.close && g.over(&h, p) => State(Some(g)),
        (Some(h), _) => State(Some(h)),
        (None, g) => State(g),
    }
}

struct R<'a>(&'a [u8]);
impl R<'_> {
    fn arr<const N: usize>(&mut self) -> Option<[u8; N]> {
        let (a, b) = self.0.split_at_checked(N)?;
        self.0 = b;
        a.try_into().ok()
    }
}

#[cfg(test)]
mod tests;

#[cfg(feature = "freenet-main-contract")]
mod contract {
    use super::{merge, Params};
    use freenet_stdlib::prelude::*;

    pub struct Contribution;

    #[contract]
    impl ContractInterface for Contribution {
        fn validate_state(parameters: Parameters<'static>, state: State<'static>, _related: RelatedContracts<'static>) -> Result<ValidateResult, ContractError> {
            let ok = Params::decode(parameters.as_ref()).is_some_and(|p| super::State::decode(&p, state.as_ref()).is_ok());
            Ok(if ok { ValidateResult::Valid } else { ValidateResult::Invalid })
        }

        fn update_state(parameters: Parameters<'static>, state: State<'static>, data: Vec<UpdateData<'static>>) -> Result<UpdateModification<'static>, ContractError> {
            let p = Params::decode(parameters.as_ref()).ok_or(ContractError::InvalidState)?;
            let held = super::State::decode(&p, state.as_ref()).map_err(|_| ContractError::InvalidState)?;
            let (mut now, mut given) = (None, Vec::new());
            for x in &data {
                let b: &[u8] = match x {
                    UpdateData::State(s) => s.as_ref(),
                    UpdateData::Delta(d) => d.as_ref(),
                    UpdateData::StateAndDelta { state, .. } => state.as_ref(),
                    UpdateData::RelatedState { related_to, state } => {
                        if related_to.as_bytes() == p.clock {
                            now = Some(craftworks_clock_contract::wire::height(state.as_ref()).ok_or(ContractError::InvalidUpdate)?);
                        }
                        continue;
                    }
                    _ => continue,
                };
                if b.is_empty() {
                    continue;
                }
                given.push(super::State::decode(&p, b).map_err(|w| ContractError::InvalidUpdateWithInfo { reason: w.into() })?);
            }
            // The clock is read only for a split that would take the held one's place.
            let news = given.iter().any(|g| merge(&p, held.clone(), g.clone(), 0) != held);
            if news && held.0.is_some() && now.is_none() {
                return UpdateModification::requires(vec![RelatedContract { contract_instance_id: ContractInstanceId::new(p.clock), mode: RelatedMode::StateOnce }]);
            }
            let out = given.into_iter().fold(held, |h, g| merge(&p, h, g, now.unwrap_or(p.close)));
            Ok(UpdateModification::valid(out.encode(&p).into()))
        }

        fn summarize_state(_p: Parameters<'static>, state: State<'static>) -> Result<StateSummary<'static>, ContractError> {
            Ok(StateSummary::from(blake3::hash(state.as_ref()).as_bytes().to_vec()))
        }

        fn get_state_delta(_p: Parameters<'static>, state: State<'static>, summary: StateSummary<'static>) -> Result<StateDelta<'static>, ContractError> {
            Ok(StateDelta::from(if summary.as_ref() == blake3::hash(state.as_ref()).as_bytes() { vec![] } else { state.as_ref().to_vec() }))
        }
    }
}
