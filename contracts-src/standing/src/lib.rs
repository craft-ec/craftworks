//! THE STANDING CONTRACT (TOKEN §7a): one per peer (params [`Params`]: the clock — its code, for its outputs logs, and
//! its id — and the peer), its state the peer's standing record (`craftworks_standing::record`). Checked FROM SCRATCH
//! against the clock's outputs: the clock for the heights it still keeps, its OUTPUTS LOG for older ones — all read
//! in one round. Copies merge record by record, the same bytes in every order.

use craftworks_clock_contract as C;
use craftworks_standing::{codec, record};

pub const STANDING: u8 = 0x53;

/// A standing contract's PARAMS.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Params {
    /// The clock's code hash (its outputs logs are contracts of the same code).
    pub clock_code: [u8; 32],
    /// The clock's contract id.
    pub clock: [u8; 32],
    pub peer: String,
}

impl Params {
    pub fn encode(&self) -> Vec<u8> {
        [&[STANDING][..], &self.clock_code, &self.clock, &[self.peer.len() as u8], self.peer.as_bytes()].concat()
    }
    pub fn decode(b: &[u8]) -> Option<Params> {
        if b.len() < 66 || b[0] != STANDING {
            return None;
        }
        let n = b[65] as usize;
        if n > craftworks_standing::PEER_MAX || b.len() != 66 + n {
            return None;
        }
        Some(Params { clock_code: b[1..33].try_into().ok()?, clock: b[33..65].try_into().ok()?, peer: String::from_utf8(b[66..].to_vec()).ok()? })
    }
    /// A PAGE KEEPER's record params: named by its key (`craftworks_standing::keeper_peer`).
    pub fn keeper(clock_code: [u8; 32], clock: [u8; 32], key: &[u8; 32]) -> Params {
        Params { clock_code, clock, peer: craftworks_standing::keeper_peer(key) }
    }
    /// The record's contract id under the standing contract's code hash `code_hash`.
    pub fn id(&self, code_hash: &[u8; 32]) -> [u8; 32] {
        contract_keys::instance(code_hash, &self.encode())
    }
    /// The outputs log holding height `h`: its contract id.
    pub fn log_id(&self, h: u64) -> [u8; 32] {
        contract_keys::instance(&self.clock_code, &C::log::Params::of(self.clock, h).encode())
    }
}

/// What a check of `s` reads: the clock, and the outputs logs of every height it answers at.
pub fn wanted(p: &Params, s: &record::State) -> Vec<[u8; 32]> {
    let mut w = vec![p.clock];
    for e in &s.epochs {
        for a in &e.answers {
            let l = p.log_id(a.height);
            if !w.contains(&l) {
                w.push(l);
            }
        }
    }
    w
}

/// The output at `h`: from the clock (`c`) while it keeps that step, else from the outputs log of its span (`logs`).
pub fn out_at(c: Option<&C::State>, logs: &dyn Fn(u64) -> Option<C::log::Log>, h: u64) -> Option<[u8; 32]> {
    c.and_then(|c| c.out(h)).or_else(|| logs(h).and_then(|l| l.out(h)))
}

/// The record of `p`'s peer holds, against the clock and its logs (as read).
pub fn check(p: &Params, s: &record::State, c: Option<&C::State>, logs: &dyn Fn(u64) -> Option<C::log::Log>) -> Result<(), craftworks_standing::Why> {
    record::holds(&p.peer, s, &|h| out_at(c, logs, h))
}

pub fn decode(b: &[u8]) -> Option<record::State> {
    codec::decode(b)
}

#[cfg(feature = "freenet-main-contract")]
mod contract {
    use super::{check, codec, record, wanted, Params, C};
    use freenet_stdlib::prelude::*;

    pub struct Standing;

    fn related_state(related: &RelatedContracts<'static>, want: &[u8; 32]) -> Option<Option<Vec<u8>>> {
        related.states().find(|(id, _)| id.as_bytes() == want).map(|(_, s)| s.as_ref().map(|s| s.as_ref().to_vec()))
    }

    #[contract]
    impl ContractInterface for Standing {
        fn validate_state(parameters: Parameters<'static>, state: State<'static>, related: RelatedContracts<'static>) -> Result<ValidateResult, ContractError> {
            let (Some(p), Some(s)) = (Params::decode(parameters.as_ref()), codec::decode(state.as_ref())) else { return Ok(ValidateResult::Invalid) };
            let want = wanted(&p, &s);
            let missing: Vec<ContractInstanceId> = want.iter().filter(|w| related_state(&related, w).is_none()).map(|w| ContractInstanceId::new(*w)).collect();
            if !missing.is_empty() {
                return Ok(ValidateResult::RequestRelated(missing));
            }
            let c = related_state(&related, &p.clock).flatten().and_then(|b| C::wire::decode(&b));
            let logs = |h: u64| related_state(&related, &p.log_id(h)).flatten().and_then(|l| C::log::Log::decode(&l));
            Ok(if check(&p, &s, c.as_ref(), &logs).is_ok() { ValidateResult::Valid } else { ValidateResult::Invalid })
        }

        fn update_state(parameters: Parameters<'static>, state: State<'static>, data: Vec<UpdateData<'static>>) -> Result<UpdateModification<'static>, ContractError> {
            let p = Params::decode(parameters.as_ref()).ok_or(ContractError::InvalidState)?;
            let held = codec::decode(state.as_ref()).ok_or(ContractError::InvalidState)?;
            let mut merged = held.clone();
            let mut related: Vec<([u8; 32], Vec<u8>)> = Vec::new();
            for d in data {
                let b: &[u8] = match &d {
                    UpdateData::State(s) => s.as_ref(),
                    UpdateData::Delta(x) => x.as_ref(),
                    UpdateData::StateAndDelta { state, .. } => state.as_ref(),
                    UpdateData::RelatedState { related_to, state } => {
                        let mut k = [0u8; 32];
                        k.copy_from_slice(related_to.as_bytes());
                        related.push((k, state.as_ref().to_vec()));
                        continue;
                    }
                    _ => continue,
                };
                merged = record::merge(&merged, &codec::decode(b).ok_or(ContractError::InvalidUpdate)?);
            }
            if merged == held {
                return Ok(UpdateModification::valid(State::from(codec::encode(&held))));
            }
            let want = wanted(&p, &merged);
            let got = |w: &[u8; 32]| related.iter().find(|(k, _)| k == w).map(|(_, b)| b.clone());
            if want.iter().any(|w| got(w).is_none()) {
                return UpdateModification::requires(want.iter().map(|w| RelatedContract { contract_instance_id: ContractInstanceId::new(*w), mode: RelatedMode::StateOnce }).collect());
            }
            let c = got(&p.clock).and_then(|b| C::wire::decode(&b));
            let logs = |h: u64| got(&p.log_id(h)).and_then(|l| C::log::Log::decode(&l));
            check(&p, &merged, c.as_ref(), &logs).map_err(|w| ContractError::InvalidUpdateWithInfo { reason: w.into() })?;
            Ok(UpdateModification::valid(State::from(codec::encode(&merged))))
        }

        fn summarize_state(_parameters: Parameters<'static>, state: State<'static>) -> Result<StateSummary<'static>, ContractError> {
            Ok(StateSummary::from(blake3::hash(state.as_ref()).as_bytes().to_vec()))
        }

        fn get_state_delta(_parameters: Parameters<'static>, state: State<'static>, summary: StateSummary<'static>) -> Result<StateDelta<'static>, ContractError> {
            Ok(StateDelta::from(if summary.as_ref() == blake3::hash(state.as_ref()).as_bytes() { Vec::new() } else { state.as_ref().to_vec() }))
        }
    }

}

#[cfg(test)]
mod tests;
