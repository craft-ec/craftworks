//! THE EPOCH STATEMENT (TOKEN §7d): one number set every witness computes alike — each account's REPUTATION as of the
//! epoch's start, its KEEPER share of the epoch's issuance and its WREN ALLOWANCE — published as a PROLLY TREE (built the
//! one way a whole tree is built, `engine::repair::build_tree`) whose ROOT witnesses sign; a claim cites its line with a
//! prolly proof. Anyone computes and publishes it (TOKEN §7d, the two rules).
use crate::Did;
use freenet_prolly::Cid;
use std::collections::BTreeMap;

/// THE SPLIT (the one pot-split rule: keeper issuance, the witness slice, the WREN allowance): `pot` divided by `weights`,
/// each share rounded DOWN and capped at `cap`; what rounding and the cap leave is NEVER PAID (never minted or sent) —
/// so moving weight around cannot gain anything the cap took. A zero weight gets nothing.
pub fn shares(pot: u128, cap: u128, weights: &BTreeMap<Did, u128>) -> BTreeMap<Did, u128> {
    shares_of(pot, cap, weights, weights.values().sum())
}

/// [`shares`] of a pot meant for `total` weight, of which `weights` are those there to take it: what the absent would
/// have taken is not paid.
pub fn shares_of(pot: u128, cap: u128, weights: &BTreeMap<Did, u128>, total: u128) -> BTreeMap<Did, u128> {
    if total == 0 {
        return BTreeMap::new();
    }
    weights
        .iter()
        .filter(|(_, w)| **w > 0)
        .map(|(d, w)| (*d, (pot.saturating_mul(*w) / total).min(cap)))
        .filter(|(_, a)| *a > 0)
        .collect()
}

/// One account's LINE in an epoch's statement.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Line {
    /// Reputation as of the epoch's start (fixed point, [`crate::ONE`]).
    pub rep: u128,
    /// Its keeper share of the epoch's issuance (0: did not prove keeping, or below the gate).
    pub keeper: u128,
    /// Its WREN allowance for the period this epoch closes (0: none).
    pub allowance: u128,
    /// Its WITNESS FEES of the epoch's issuance (TOKEN §7d: the pot's 10%, by the signatures it gave — SPENDABLE).
    pub witness: u128,
    /// The last standing epoch it was ACTIVE (kept, witnessed or vouched) — carried from statement to statement: what
    /// its vouches' absence DECAY is read from (`reputation_active`). 0: not seen yet.
    pub active: u64,
    /// Its share of where TRUST STARTS from the next statement on (`source::Sources`, fixed point): a group's head, or the
    /// seed. 0: neither.
    pub source: u128,
}

impl Line {
    pub fn encode(&self) -> Vec<u8> {
        [&self.rep.to_le_bytes()[..], &self.keeper.to_le_bytes(), &self.allowance.to_le_bytes(), &self.witness.to_le_bytes(), &self.active.to_le_bytes(), &self.source.to_le_bytes()].concat()
    }
    pub fn decode(b: &[u8]) -> Option<Line> {
        (b.len() == 88).then(|| Line {
            rep: u128::from_le_bytes(b[..16].try_into().unwrap()),
            keeper: u128::from_le_bytes(b[16..32].try_into().unwrap()),
            allowance: u128::from_le_bytes(b[32..48].try_into().unwrap()),
            witness: u128::from_le_bytes(b[48..64].try_into().unwrap()),
            active: u64::from_le_bytes(b[64..72].try_into().unwrap()),
            source: u128::from_le_bytes(b[72..].try_into().unwrap()),
        })
    }
}

/// An epoch's statement: every account with a line.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Statement {
    pub epoch: u64,
    pub lines: BTreeMap<Did, Line>,
}

/// What the statement is computed from (all public, all the same everywhere).
pub struct Inputs<'a> {
    pub epoch: u64,
    /// Reputation as of the epoch's start (`reputation_at`).
    pub rep: &'a BTreeMap<Did, u128>,
    /// The accounts that PROVED keeping this epoch (their standing records).
    pub kept: &'a [Did],
    /// The epoch's keeper pot and the cap per account.
    pub keeper_pot: u128,
    pub keeper_cap: u128,
    /// The GATE: the least reputation that earns (a trust share, fixed point).
    pub gate: u128,
    /// The WREN allowance's pot and cap for the period this epoch closes (0: this epoch closes none).
    pub allowance_pot: u128,
    pub allowance_cap: u128,
    /// The WITNESS signatures each account gave (seated, on the epoch's queued entries: `wallet::fees::count`), the
    /// witness pot and its cap per account.
    pub signed: &'a BTreeMap<Did, u64>,
    pub witness_pot: u128,
    pub witness_cap: u128,
    /// Each account's last ACTIVE epoch as of this statement (carried, refreshed by the epoch before's activity).
    pub active: &'a BTreeMap<Did, u64>,
    /// Accounts that never earn (the roots).
    pub never: &'a [Did],
    /// Where trust starts from the next statement on.
    pub sources: &'a crate::source::Sources,
}

/// THE STATEMENT of an epoch: keepers split the keeper pot by reputation among those past the gate who kept (while few
/// kept — bootstrap — every keeper, by reputation plus a floor); everyone past the gate splits the allowance pot by
/// reputation; every reputation is listed, and every keeper (a line for it even with no reputation).
pub fn compute(x: &Inputs) -> Statement {
    let eligible = |d: &Did| x.rep.get(d).copied().unwrap_or(0) >= x.gate && !x.never.contains(d);
    // BOOTSTRAP (`KEEPERS_GATED_FROM`): too few kept for the gate — every keeper earns, reputation plus a floor.
    let bootstrap = x.kept.len() < crate::KEEPERS_GATED_FROM;
    let keepers: BTreeMap<Did, u128> = if bootstrap {
        x.kept.iter().filter(|d| !x.never.contains(d)).map(|d| (*d, x.rep.get(d).copied().unwrap_or(0) + x.gate)).collect()
    } else {
        x.kept.iter().filter(|d| eligible(d)).map(|d| (*d, x.rep[d])).collect()
    };
    let everyone: BTreeMap<Did, u128> = x.rep.iter().filter(|(d, _)| eligible(d)).map(|(d, r)| (*d, *r)).collect();
    // IN BOOTSTRAP a keeper takes its trust share of ALL the network's trust, never of the trust that happened to keep
    // (review 12-25: with no vouched keeper awake, accounts nobody vouched for split the whole pot — and the stake it
    // lands as — among themselves). A thousand unvouched keepers take at most 1% of a pot together, whoever is away.
    let k = shares_of(x.keeper_pot, x.keeper_cap, &keepers, keepers.values().sum::<u128>().max(if bootstrap { crate::ONE } else { 0 }));
    let a = shares(x.allowance_pot, x.allowance_cap, &everyone);
    // WITNESSES: by the signatures they gave (stake made them witnesses: no gate), the roots never.
    let signers: BTreeMap<Did, u128> = x.signed.iter().filter(|(d, n)| **n > 0 && !x.never.contains(d)).map(|(d, n)| (*d, *n as u128)).collect();
    let w = shares(x.witness_pot, x.witness_cap, &signers);
    let lines = x
        .rep
        .keys()
        .chain(k.keys())
        .chain(w.keys())
        .chain(x.active.keys())
        .chain(x.sources.shares.keys())
        .map(|d| (*d, Line { rep: x.rep.get(d).copied().unwrap_or(0), keeper: k.get(d).copied().unwrap_or(0), allowance: a.get(d).copied().unwrap_or(0), witness: w.get(d).copied().unwrap_or(0), active: x.active.get(d).copied().unwrap_or(0), source: x.sources.shares.get(d).copied().unwrap_or(0) }))
        .collect();
    Statement { epoch: x.epoch, lines }
}

/// `did`'s LINE under statement root `root`, from its proof (a prolly proof): `None` — no line, or a proof that does not
/// hold. The one check every payout from a statement makes (the allowance's, the keeper mint's).
pub fn line_proven(root: &Cid, did: &Did, proof: &[u8]) -> Option<Line> {
    match freenet_prolly::proof::verify_bytes(root, did, proof).ok()? {
        freenet_prolly::proof::ProvenOwned::Present(freenet_prolly::proof::ProvenValue::Inline(b)) => Line::decode(&b),
        _ => None,
    }
}

/// EVERY LINE of the statement under `root` (what the next statement carries forward: each account's last active
/// epoch), its blocks read through `block` (a block's bytes by its cid; `None`: not read yet). `Err(cids)`: read these
/// first, then ask again.
pub fn lines(root: &Cid, block: &dyn Fn(&Cid) -> Option<Vec<u8>>) -> Result<BTreeMap<Did, Line>, Vec<Cid>> {
    Ok(entries(root, block)?.into_iter().filter_map(|(k, v)| Some((Did::try_from(k.as_slice()).ok()?, Line::decode(&v?)?))).collect())
}

/// Every ENTRY under `root` as stored: its key, and its inline value's bytes (`None`: not an inline value) — what
/// [`lines`] reads, and what a diagnosis of two differing roots compares.
pub fn entries(root: &Cid, block: &dyn Fn(&Cid) -> Option<Vec<u8>>) -> Result<Vec<(Vec<u8>, Option<Vec<u8>>)>, Vec<Cid>> {
    use freenet_prolly::range::{range, PageEnd, Range};
    let mut held: BTreeMap<Cid, Vec<u8>> = BTreeMap::new();
    let mut out = Vec::new();
    let mut after: Option<Vec<u8>> = None;
    for _ in 0..100_000 {
        let r = Range { after: after.clone(), ..Range::default() };
        let (entries, next, need, end) = {
            let page = range(&held, root, &r).map_err(|_| vec![*root])?;
            let entries: Vec<(Vec<u8>, Option<Vec<u8>>)> = page.entries.iter().map(|(k, v)| (k.clone(), match v {
                freenet_prolly::node::Value::Inline(b) => Some(b.to_vec()),
                _ => None,
            })).collect();
            (entries, page.next.clone(), page.need.clone(), page.end)
        };
        match end {
            PageEnd::EndOfRange | PageEnd::EndOfTree => {
                out.extend(entries);
                return Ok(out);
            }
            PageEnd::Limit => {
                out.extend(entries);
                after = next;
            }
            PageEnd::Blocked => {
                let missing: Vec<Cid> = need.iter().filter(|c| !held.contains_key(*c)).copied().collect();
                let mut absent = Vec::new();
                for c in missing {
                    match block(&c) {
                        Some(b) => {
                            held.insert(c, b);
                        }
                        None => absent.push(c),
                    }
                }
                if !absent.is_empty() {
                    return Err(absent);
                }
            }
        }
    }
    Err(vec![])
}

/// The STATEMENT BAG of epoch `epoch` (a bag's address): where anyone posts the statement's root ([`Posted`]).
pub fn bag_address(epoch: u64) -> [u8; 32] {
    blake3::derive_key("craftworks 2026-10-10 epoch statement", &epoch.to_le_bytes())
}

/// A statement's ROOT as posted in its epoch's bag: what witnesses check and sign (TOKEN §7d).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Posted {
    pub epoch: u64,
    pub root: Cid,
    pub parity: Vec<Cid>,
}

impl Posted {
    pub fn encode(&self) -> Vec<u8> {
        let mut v = b"CWST".to_vec();
        v.extend_from_slice(&self.epoch.to_le_bytes());
        v.extend_from_slice(&self.root);
        v.push(self.parity.len() as u8);
        for c in &self.parity {
            v.extend_from_slice(c);
        }
        v
    }
    pub fn decode(b: &[u8]) -> Option<Posted> {
        let b = b.strip_prefix(b"CWST")?;
        let epoch = u64::from_le_bytes(b.get(..8)?.try_into().ok()?);
        let root: Cid = b.get(8..40)?.try_into().ok()?;
        let n = *b.get(40)? as usize;
        let rest = b.get(41..)?;
        (rest.len() == n * 32).then(|| Posted { epoch, root, parity: rest.chunks(32).map(|c| c.try_into().unwrap()).collect() })
    }
}

/// The pots an epoch's statement splits: (keeper issuance pot, cap), (allowance pot, cap) — each token's own rule
/// (the allowance's: `craftworks_allowance_contract::{POT, CAP}`).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Pots {
    pub keeper: (u128, u128),
    pub allowance: (u128, u128),
    pub witness: (u128, u128),
    /// Issuance halvings by this epoch (`wallet::craft::halvings`): the GATE halves with each (audit 10-11: it was a
    /// constant though TOKEN §7d lowers it as the network grows).
    pub halvings: u32,
}

/// THE STATEMENT of standing epoch `epoch` — the ONE computation (pages publish it, witnesses recompute it): reputation
/// as of the epoch's START from the signed vouch items standing then (each verified by its voucher's key log,
/// `log_of`), from where the previous statement
/// says trust starts ([`crate::source`]: at first the [`crate::SEED`] alone), split by `pots` (`kept`: the accounts that proved keeping; `signed`: the
/// witness signatures each gave) — and MISDEEDS (`proven`: each account whose misdeed the registry proves, and the
/// earliest registry epoch proving it — `crate::misdeed`): a cheat's reputation 0, its vouches passing nothing, never
/// earning; its direct vouchers charged by their vouch's weight.
#[allow(clippy::too_many_arguments)]
pub fn build(epoch: u64, items: &[crate::item::Item], log_of: &dyn Fn(&Did) -> Option<craftworks_idlog_contract::Log>, kept: &[Did], signed: &BTreeMap<Did, u64>, prev: &BTreeMap<Did, Line>, pots: Pots, proven: &BTreeMap<Did, u64>, stakes: Stakes) -> Statement {
    build_from(crate::SEED, epoch, items, log_of, kept, signed, prev, pots, proven, stakes)
}

/// [`build`] from the seed `seed` (tests: one whose keys they hold; the network's is [`crate::SEED`]).
#[allow(clippy::too_many_arguments)]
pub fn build_from(seed: Did, epoch: u64, items: &[crate::item::Item], log_of: &dyn Fn(&Did) -> Option<craftworks_idlog_contract::Log>, kept: &[Did], signed: &BTreeMap<Did, u64>, prev: &BTreeMap<Did, Line>, pots: Pots, proven: &BTreeMap<Did, u64>, stakes: Stakes) -> Statement {
    let start = epoch * crate::EPOCH;
    let cheats = crate::misdeed::cheats(epoch, proven);
    let vs: Vec<crate::Vouch> = crate::item::standing(items, start, log_of).into_iter().filter(|v| !cheats.contains_key(&v.from)).collect();
    let active = active_of(epoch, prev, kept, signed, items);
    let sources = sources_of(seed, prev);
    let mut rep = crate::reputation_active(&sources.shares, &vs, start, &|d| active.get(d).copied());
    let charges = crate::misdeed::charges(epoch, &cheats, &|h| crate::item::standing(items, h, log_of));
    crate::misdeed::apply(&mut rep, &cheats, &charges);
    let never: Vec<Did> = std::iter::once(seed).chain(cheats.keys().copied()).collect();
    let counted = crate::counted(&vs);
    let tree = crate::tree(&sources.shares.keys().copied().collect::<Vec<_>>(), &counted);
    let next = sources.next(&crate::source::Now { vouches: &counted, tree: &tree, rep: &rep, stake: stakes.of, least: stakes.least, epoch, active: &active, cheats: &|d| cheats.contains_key(d) });
    compute(&Inputs { epoch, rep: &rep, kept, keeper_pot: pots.keeper.0, keeper_cap: pots.keeper.1, gate: crate::GATE >> pots.halvings.min(127), allowance_pot: pots.allowance.0, allowance_cap: pots.allowance.1, signed, witness_pot: pots.witness.0, witness_cap: pots.witness.1, active: &active, never: &never, sources: &next })
}

/// The VALID STAKE as of the epoch's start (`wallet::valid_stakers`) and what makes a group a source: what its accounts
/// stake together.
#[derive(Clone, Copy)]
pub struct Stakes<'a> {
    pub of: &'a BTreeMap<Did, u128>,
    pub least: u128,
}

/// Where trust starts, as statement lines `prev` carry it (none: the seed alone, as at the network's start).
pub fn sources_of(seed: Did, prev: &BTreeMap<Did, Line>) -> crate::source::Sources {
    let shares: BTreeMap<Did, u128> = prev.iter().filter(|(_, l)| l.source > 0).map(|(d, l)| (*d, l.source)).collect();
    if shares.is_empty() {
        return crate::source::Sources::start(seed);
    }
    crate::source::Sources { seed, shares }
}

/// Each account's last ACTIVE epoch as of statement `epoch`: the previous statement's (`prev`, its lines), refreshed to
/// `epoch − 1` for every account active then — it KEPT, gave witness signatures, or made a vouch item that epoch.
/// How far back a statement looks for the newest ACCEPTED one to carry each account's last active epoch from (audit
/// 10-11: carried only from the epoch before, one statement not accepted in time reset every account's activity — and
/// their vouches decayed). An epoch with none accepted loses only its own epoch's activity.
pub const CARRY_BACK: u64 = 8;

pub fn active_of(epoch: u64, prev: &BTreeMap<Did, Line>, kept: &[Did], signed: &BTreeMap<Did, u64>, items: &[crate::item::Item]) -> BTreeMap<Did, u64> {
    let mut out: BTreeMap<Did, u64> = prev.iter().filter(|(_, l)| l.active > 0).map(|(d, l)| (*d, l.active)).collect();
    let Some(last) = epoch.checked_sub(1) else { return out };
    let vouched = items.iter().filter(|i| i.at / crate::EPOCH == last).map(|i| i.from);
    for d in kept.iter().copied().chain(signed.iter().filter(|(_, n)| **n > 0).map(|(d, _)| *d)).chain(vouched) {
        out.insert(d, last);
    }
    out
}

/// Where an epoch's statement is WITNESSED (TOKEN §7a, as an entry is): its signatures are the token's place
/// (`place`, 0)'s container (`witness::Params`), a signature names its ROOT as the entry; its lot is drawn at
/// [`lot_height`].
pub fn witness_place(epoch: u64) -> [u8; 32] {
    blake3::derive_key("craftworks 2026-10-10 statement witness place", &epoch.to_le_bytes())
}

/// Heights into an epoch before its statement is computed and posted (page and witness alike): the epoch before's
/// last keeper answers SETTLE first (measured 10-10: computed 2 heights in, a page and a witness read the same records
/// at different moments and disagreed on `kept`).
pub const SETTLE: u64 = 32;

/// The beacon height an epoch's statement's committee is drawn at: just past when it is due ([`SETTLE`] heights into
/// the epoch) — its output exists only after the statement is fixed.
pub fn lot_height(epoch: u64) -> u64 {
    epoch * crate::EPOCH + SETTLE + 2
}

impl Statement {
    /// Its TREE (DID → line) — blocks added to `blocks`: its root (what witnesses sign) and the root's parity ids.
    pub fn tree(&self, blocks: &mut BTreeMap<Cid, Vec<u8>>) -> Option<(Cid, Vec<Cid>)> {
        engine::repair::build_tree(self.lines.iter().map(|(d, l)| (d.to_vec(), l.encode())), blocks)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ONE;

    fn d(n: u8) -> Did {
        [n; 32]
    }

    #[test]
    fn the_split_is_by_weight_capped_rounded_down_and_never_pays_the_rest() {
        let w: BTreeMap<Did, u128> = [(d(1), 913), (d(2), 79), (d(3), 8), (d(4), 0)].into_iter().collect();
        let s = shares(10_000, 200, &w);
        // 1 would take 9,130 (capped 200), 2 790 (capped 200), 3 80; 4 nothing.
        assert_eq!(s, [(d(1), 200), (d(2), 200), (d(3), 80)].into_iter().collect());
        assert_eq!(10_000 - s.values().sum::<u128>(), 9_520, "the rest is not paid");
        // Uncapped: the parts never exceed the pot (rounded down).
        let u = shares(1_000, u128::MAX, &[(d(1), 1), (d(2), 1), (d(3), 1)].into_iter().collect());
        assert_eq!(u.values().sum::<u128>(), 999);
        assert!(shares(1_000, 10, &BTreeMap::new()).is_empty());
        // A weight whose share rounds down to nothing is not listed (nothing to pay).
        let tiny = shares(10, 10, &[(d(1), 1_000), (d(2), 1)].into_iter().collect());
        assert_eq!(tiny, [(d(1), 9)].into_iter().collect());
    }

    #[test]
    fn a_tree_of_one_split_gains_nothing_over_one_account() {
        // One account with weight 100, or the same 100 split over 1,000 fakes: the same total paid (to rounding).
        let one: BTreeMap<Did, u128> = [(d(1), 100), (d(2), 900)].into_iter().collect();
        let mut many: BTreeMap<Did, u128> = [(d(2), 900)].into_iter().collect();
        for i in 0..100u8 {
            let mut x = [7u8; 32];
            x[0] = i;
            many.insert(x, 1);
        }
        let a = shares(10_000, 10_000, &one)[&d(1)];
        let b: u128 = shares(10_000, 10_000, &many).iter().filter(|(k, _)| k[1] == 7).map(|(_, v)| v).sum();
        println!("one account: {a}; its weight split over 100: {b}");
        assert!(b <= a, "splitting gained {b} over {a}");
    }

    #[test]
    fn the_statement_pays_keepers_past_the_gate_never_the_root_and_its_tree_is_canonical() {
        let rep: BTreeMap<Did, u128> = [(d(0), ONE), (d(1), ONE / 10), (d(2), ONE / 100), (d(3), ONE / 1_000_000)].into_iter().collect();
        // GATED (as many kept as `KEEPERS_GATED_FROM`; the rest have no reputation).
        let fill: Vec<Did> = (0..crate::KEEPERS_GATED_FROM as u32).map(|i| *blake3::hash(&i.to_le_bytes()).as_bytes()).collect();
        let kept: Vec<Did> = [d(0), d(1), d(3)].into_iter().chain(fill.iter().copied()).take(crate::KEEPERS_GATED_FROM).collect();
        let none = BTreeMap::new();
        let x = Inputs { epoch: 5, rep: &rep, kept: &kept, keeper_pot: 1_000, keeper_cap: 1_000, gate: ONE / 100_000, allowance_pot: 100, allowance_cap: 100, signed: &none, witness_pot: 0, witness_cap: 0, active: &BTreeMap::new(), never: &[d(0)], sources: &crate::source::Sources::start(d(9)) };
        let s = compute(&x);
        // The root kept but never earns; 3 kept but is below the gate; 2 did not keep; no reputation, no line: only 1
        // earns the keeper pot.
        assert_eq!((s.lines[&d(0)].keeper, s.lines[&d(1)].keeper, s.lines[&d(2)].keeper, s.lines[&d(3)].keeper), (0, 1_000, 0, 0));
        assert!(!s.lines.contains_key(&fill[5]));
        // BOOTSTRAP (fewer kept): every keeper but the root earns — reputation plus the gate's floor, so reputation
        // still weighs more — and one with no reputation has a line to claim from.
        let few = Inputs { kept: &[d(0), d(1), d(3), d(4)], keeper_pot: 1_000_000, keeper_cap: 1_000_000, ..x };
        let b = compute(&few);
        let kp = |n: u8| b.lines.get(&d(n)).map_or(0, |l| l.keeper);
        assert_eq!(kp(0), 0, "the root never earns");
        assert_eq!(kp(2), 0, "did not keep");
        assert!(kp(1) > kp(3) && kp(3) > kp(4) && kp(4) > 0, "{} {} {}", kp(1), kp(3), kp(4));
        assert_eq!(b.lines[&d(4)].rep, 0);
        // The allowance keeps its gate in bootstrap too.
        assert_eq!((b.lines[&d(3)].allowance, b.lines[&d(4)].allowance), (0, 0));
        // WITNESS FEES: by the signatures given — the root never earns; 1 (3 signatures) and 6 (no reputation, 1
        // signature) split the pot 3 : 1; the cap holds.
        let signed: BTreeMap<Did, u64> = [(d(0), 10), (d(1), 3), (d(6), 1)].into_iter().collect();
        let fees = compute(&Inputs { signed: &signed, witness_pot: 400, witness_cap: 400, ..few });
        let wf = |n: u8| fees.lines.get(&d(n)).map_or(0, |l| l.witness);
        assert_eq!((wf(0), wf(1), wf(6)), (0, 300, 100));
        assert_eq!(fees.lines[&d(6)].rep, 0, "a line even without reputation");
        let capped = compute(&Inputs { signed: &signed, witness_pot: 400, witness_cap: 250, ..few });
        assert_eq!(capped.lines[&d(1)].witness, 250, "capped; the rest never minted");
        // The allowance: everyone past the gate but the root, by reputation (1 and 2: 100 × 10/11, 100 × 1/11).
        assert_eq!((s.lines[&d(1)].allowance, s.lines[&d(2)].allowance, s.lines[&d(3)].allowance), (90, 9, 0));
        assert_eq!(Line::decode(&s.lines[&d(1)].encode()), Some(s.lines[&d(1)]));
        // The tree: the same statement, the same root, however it is built; one changed line, another root.
        let (mut b1, mut b2, mut b3) = (BTreeMap::new(), BTreeMap::new(), BTreeMap::new());
        let r1 = s.tree(&mut b1).unwrap().0;
        assert_eq!(compute(&x).tree(&mut b2).unwrap().0, r1);
        let mut other = s.clone();
        other.lines.get_mut(&d(2)).unwrap().allowance += 1;
        assert_ne!(other.tree(&mut b3).unwrap().0, r1);
        // A line is provable from the root (a prolly proof): a claim cites it.
        let proof = freenet_prolly::proof::prove(&b1, &r1, &d(1)).unwrap();
        assert!(freenet_prolly::proof::verify(&r1, &d(1), &proof).is_ok());
        // Its root as posted round-trips.
        let posted = Posted { epoch: 5, root: r1, parity: s.tree(&mut BTreeMap::new()).unwrap().1 };
        assert_eq!(Posted::decode(&posted.encode()), Some(posted.clone()));
        assert_ne!(bag_address(5), bag_address(6));
    }

    /// UNVOUCHED KEEPERS ALONE never take the pot: 900 accounts nobody vouched for, no vouched keeper awake — their floor's
    /// share of the whole trust (900 × the gate: 0.9%), the same as with a vouched keeper beside them; a vouched one alone
    /// is still paid its share, to the cap.
    #[test]
    fn keepers_nobody_vouched_for_never_split_the_whole_pot() {
        let (pot, cap) = (1_000_000_000u128, 20_000_000u128);
        let fakes: Vec<Did> = (0..900u32).map(|i| *blake3::hash(&i.to_le_bytes()).as_bytes()).collect();
        let rep: BTreeMap<Did, u128> = [(d(1), ONE * 85 / 100)].into_iter().collect();
        let none = BTreeMap::new();
        let run = |kept: &[Did]| compute(&Inputs { epoch: 5, rep: &rep, kept, keeper_pot: pot, keeper_cap: cap, gate: crate::GATE, allowance_pot: 0, allowance_cap: 0, signed: &none, witness_pot: 0, witness_cap: 0, active: &BTreeMap::new(), never: &[], sources: &crate::source::Sources::start(d(9)) });
        let paid = |s: &Statement| fakes.iter().map(|f| s.lines.get(f).map_or(0, |l| l.keeper)).sum::<u128>();
        let alone = paid(&run(&fakes));
        let with: Vec<Did> = fakes.iter().copied().chain([d(1)]).collect();
        let beside = run(&with);
        println!("900 unvouched keepers of a pot of {pot}: alone {alone}, beside one vouched keeper {} (it: {})", paid(&beside), beside.lines[&d(1)].keeper);
        assert!(alone > 0 && alone <= pot / 100, "{alone}");
        assert_eq!(alone, paid(&beside));
        assert_eq!(beside.lines[&d(1)].keeper, cap);
        assert_eq!(run(&[d(1)]).lines[&d(1)].keeper, cap, "a vouched keeper alone: its share, to the cap");
    }

    #[test]
    fn active_epochs_carry_from_statement_to_statement() {
        let prev: BTreeMap<Did, Line> = [(d(1), Line { active: 3, ..Default::default() }), (d(2), Line { active: 4, ..Default::default() })].into_iter().collect();
        let signed: BTreeMap<Did, u64> = [(d(3), 2)].into_iter().collect();
        let a = active_of(9, &prev, &[d(2)], &signed, &[]);
        assert_eq!((a[&d(1)], a[&d(2)], a[&d(3)]), (3, 8, 8), "carried; refreshed to the epoch before by keeping or witnessing");
        let l = Line { rep: 1, keeper: 2, allowance: 3, witness: 4, active: 5, source: 6 };
        assert_eq!(Line::decode(&l.encode()), Some(l));
    }

    #[test]
    fn a_statements_lines_read_back_from_its_blocks() {
        let lines: BTreeMap<Did, Line> = (0..300u32).map(|i| (*blake3::hash(&i.to_le_bytes()).as_bytes(), Line { rep: i as u128, keeper: 1, allowance: 0, witness: 2, active: i as u64, source: 0 })).collect();
        let st = Statement { epoch: 4, lines: lines.clone() };
        let mut blocks = BTreeMap::new();
        let (root, parity) = st.tree(&mut blocks).unwrap();
        assert_eq!(lines_of(&root, &blocks), Ok(lines), "every line back");
        // Its root withheld: asked for, by its cid (nothing else read without it). Its parity is never needed to read.
        let mut short = blocks.clone();
        short.remove(&root);
        assert_eq!(lines_of(&root, &short), Err(vec![root]));
        let mut no_parity = blocks.clone();
        no_parity.retain(|c, _| !parity.contains(c));
        assert_eq!(lines_of(&root, &no_parity).map(|l| l.len()), Ok(300));
    }
    /// THE HAND-OVER, statement to statement (TOKEN §5b): the seed 1 vouches for 2 and 3; 2's group stakes enough.
    #[test]
    fn where_trust_starts_is_carried_by_the_statements() {
        use crate::item::tests::{did, item, logs};
        let items = vec![item(1, 2, 10, true), item(1, 3, 10, true), item(2, 4, 20, true)];
        let none = BTreeMap::new();
        let stake: BTreeMap<Did, u128> = [(did(4), 60), (did(2), 40), (did(3), 99)].into();
        let at = |epoch: u64, prev: &BTreeMap<Did, Line>| build_from(did(1), epoch, &items, &logs, &[did(1), did(2)], &none, prev, Pots { keeper: (1_000, 1_000), ..Default::default() }, &none, Stakes { of: &stake, least: 100 });
        let a = at(9, &BTreeMap::new());
        let source = |s: &Statement| s.lines.iter().filter(|(_, l)| l.source > 0).map(|(d, l)| (*d, l.source)).collect::<BTreeMap<_, _>>();
        let eighth = crate::source::STEP;
        assert_eq!(source(&a), [(did(1), 7 * eighth), (did(2), eighth)].into(), "2's group: 100 together; 3's: 99");
        // The next one starts trust there, and goes on: 2 stands on its own share, not on the seed's vouch.
        let b = at(10, &a.lines);
        assert_eq!(source(&b), source(&a));
        assert!(b.lines[&did(1)].rep < a.lines[&did(1)].rep);
        assert_eq!((b.lines[&did(1)].keeper, b.lines[&did(2)].keeper > 0), (0, true), "the seed never earns; a group's head does");
        assert_eq!(sources_of(did(1), &b.lines).given(), 1);
    }

    /// MISDEEDS (TOKEN §7d decision 3): root 1 vouches 2 and 4; 2 vouches 3 and 6; 4 vouches 3; 3 vouches 7. 3's misdeed
    /// is proven in the registry of epoch 8: from the statement of epoch 9 its reputation is 0, 7 (reached only through
    /// it) gets nothing, it earns nothing though it kept; its direct vouchers 2 and 4 lose exactly their vouch's share
    /// (2: DAMP / 2 — two vouches; 4: DAMP / 1), for CHARGE_EPOCHS statements; 6 and the root untouched. Any order.
    #[test]
    fn a_proven_cheat_is_zeroed_and_its_direct_vouchers_charged_by_their_vouchs_weight() {
        use crate::item::tests::{did, item, logs};
        let items = vec![item(1, 2, 10, true), item(1, 4, 10, true), item(2, 3, 20, true), item(2, 6, 20, true), item(4, 3, 20, true), item(3, 7, 30, true)];
        let pots = Pots { keeper: (1_000_000, 1_000_000), ..Default::default() };
        let none = BTreeMap::new();
        let at = |epoch: u64, items: &[crate::item::Item], proven: &BTreeMap<Did, u64>| build_from(did(1), epoch, items, &logs, &[did(3)], &none, &BTreeMap::new(), pots, proven, Stakes { of: &BTreeMap::new(), least: 1 });
        let proven: BTreeMap<Did, u64> = [(did(3), 8)].into_iter().collect();
        let rep = |s: &Statement, n: u8| s.lines.get(&did(n)).map_or(0, |l| l.rep);
        for e in [9, 20, 8 + crate::misdeed::CHARGE_EPOCHS] {
            let (with, without) = (at(e, &items, &proven), at(e, &items, &BTreeMap::new()));
            println!("epoch {e}: 2 {} → {}, 3 {} → {}, 4 {} → {}, 6 {} → {}, 7 {} → {}", rep(&without, 2), rep(&with, 2), rep(&without, 3), rep(&with, 3), rep(&without, 4), rep(&with, 4), rep(&without, 6), rep(&with, 6), rep(&without, 7), rep(&with, 7));
            assert!(rep(&without, 3) > 0 && rep(&without, 7) > 0, "the control: the cheat and its vouchee had reputation");
            assert_eq!((rep(&with, 3), rep(&with, 7)), (0, 0), "the cheat zeroed, passing nothing on");
            let charged = |r: u128, f: u128| r - r * f / crate::ONE;
            assert_eq!(rep(&with, 2), charged(rep(&without, 2), crate::ONE * 85 / 200), "2: DAMP / 2");
            assert_eq!(rep(&with, 4), charged(rep(&without, 4), crate::ONE * 85 / 100), "4: DAMP / 1");
            assert_eq!((rep(&with, 1), rep(&with, 6)), (rep(&without, 1), rep(&without, 6)), "the root and 6 untouched");
            // It KEPT: paid without its misdeed (bootstrap), never with it.
            assert!(without.lines[&did(3)].keeper > 0);
            assert_eq!(with.lines[&did(3)].keeper, 0);
            // Order-independent.
            let mut rev = items.clone();
            rev.reverse();
            assert_eq!(at(e, &rev, &proven), with);
        }
        // Proven in epoch 8's registry: not yet in epoch 8's statement (that registry still filling).
        assert_eq!(at(8, &items, &proven), at(8, &items, &BTreeMap::new()));
        // After CHARGE_EPOCHS the vouchers are no longer charged; the cheat stays at 0.
        let (late, late_without) = (at(9 + crate::misdeed::CHARGE_EPOCHS, &items, &proven), at(9 + crate::misdeed::CHARGE_EPOCHS, &items, &BTreeMap::new()));
        assert_eq!((rep(&late, 2), rep(&late, 4), rep(&late, 3)), (rep(&late_without, 2), rep(&late_without, 4), 0));
    }

    fn lines_of(root: &Cid, b: &BTreeMap<Cid, Vec<u8>>) -> Result<BTreeMap<Did, Line>, Vec<Cid>> {
        lines(root, &|c| b.get(c).cloned())
    }
}
