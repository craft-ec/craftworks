//! THE EPOCH STATEMENT (TOKEN §7d): one number set every witness computes alike — each account's REPUTATION as of the
//! epoch's start, where trust starts next, and its WREN ALLOWANCE — published as a PROLLY TREE (built the
//! one way a whole tree is built, `engine::repair::build_tree`) whose ROOT witnesses sign; a claim cites its line with a
//! prolly proof. Anyone computes and publishes it (TOKEN §7d, the two rules).
use crate::Did;
use freenet_prolly::Cid;
use std::collections::BTreeMap;

/// THE SPLIT (the WREN allowance's): `pot` divided by `weights`,
/// each share rounded DOWN and capped at `cap`; what rounding and the cap leave is NEVER PAID (never minted or sent) —
/// so moving weight around cannot gain anything the cap took. A zero weight gets nothing.
pub fn shares(pot: u128, cap: u128, weights: &BTreeMap<Did, u128>) -> BTreeMap<Did, u128> {
    let total: u128 = weights.values().sum();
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
    /// Its WREN allowance for the period this epoch closes (0: none).
    pub allowance: u128,
    /// The last standing epoch it was ACTIVE (kept or vouched) — carried from statement to statement: what
    /// its vouches' absence DECAY is read from (`reputation_active`). 0: not seen yet.
    pub active: u64,
    /// Its share of where TRUST STARTS from the next statement on (`source::Sources`, fixed point): a group's head, or the
    /// seed. 0: neither.
    pub source: u128,
    /// The epochs it proved keeping in, over its life: what makes a group ready (`source::MONTH`).
    pub kept: u64,
}

impl Line {
    pub fn encode(&self) -> Vec<u8> {
        [&self.rep.to_le_bytes()[..], &self.allowance.to_le_bytes(), &self.active.to_le_bytes(), &self.source.to_le_bytes(), &self.kept.to_le_bytes()].concat()
    }
    pub fn decode(b: &[u8]) -> Option<Line> {
        (b.len() == 64).then(|| Line {
            rep: u128::from_le_bytes(b[..16].try_into().unwrap()),
            allowance: u128::from_le_bytes(b[16..32].try_into().unwrap()),
            active: u64::from_le_bytes(b[32..40].try_into().unwrap()),
            source: u128::from_le_bytes(b[40..56].try_into().unwrap()),
            kept: u64::from_le_bytes(b[56..].try_into().unwrap()),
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
    /// The GATE: the least reputation that earns (a trust share, fixed point).
    pub gate: u128,
    /// The WREN allowance's pot and cap for the period this epoch closes (0: this epoch closes none).
    pub allowance_pot: u128,
    pub allowance_cap: u128,
    /// Each account's last ACTIVE epoch as of this statement (carried, refreshed by the epoch before's activity).
    pub active: &'a BTreeMap<Did, u64>,
    /// The epochs each account proved keeping in, so far (carried; [`kept_of`]).
    pub kept: &'a BTreeMap<Did, u64>,
    /// Accounts that never earn (the roots).
    pub never: &'a [Did],
    /// Where trust starts from the next statement on.
    pub sources: &'a crate::source::Sources,
}

/// THE STATEMENT of an epoch: every reputation listed, and everyone past the gate splits the allowance pot by it.
pub fn compute(x: &Inputs) -> Statement {
    let everyone: BTreeMap<Did, u128> = x.rep.iter().filter(|(d, r)| **r >= x.gate && !x.never.contains(d)).map(|(d, r)| (*d, *r)).collect();
    let a = shares(x.allowance_pot, x.allowance_cap, &everyone);
    let lines = x
        .rep
        .keys()
        .chain(x.active.keys())
        .chain(x.kept.keys())
        .chain(x.sources.shares.keys())
        .map(|d| (*d, Line { rep: x.rep.get(d).copied().unwrap_or(0), allowance: a.get(d).copied().unwrap_or(0), active: x.active.get(d).copied().unwrap_or(0), source: x.sources.shares.get(d).copied().unwrap_or(0), kept: x.kept.get(d).copied().unwrap_or(0) }))
        .collect();
    Statement { epoch: x.epoch, lines }
}

/// `did`'s LINE under statement root `root`, from its proof (a prolly proof): `None` — no line, or a proof that does not
/// hold. The one check every payout from a statement makes (the allowance's).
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

/// What an epoch's statement splits: the allowance's (pot, cap) (`craftworks_allowance_contract::{POT, CAP}`).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Pots {
    pub allowance: (u128, u128),
}

/// THE STATEMENT of standing epoch `epoch` — the ONE computation (pages publish it, witnesses recompute it): reputation
/// as of the epoch's START from the signed vouch items standing then (each verified by its voucher's key log,
/// `log_of`), from where the previous statement
/// says trust starts ([`crate::source`]: at first the [`crate::SEED`] alone), split by `pots` (`kept`: the accounts that proved keeping the epoch before) — and MISDEEDS (`proven`: each account whose misdeed the registry proves, and the
/// earliest registry epoch proving it — `crate::misdeed`): a cheat's reputation 0, its vouches passing nothing, never
/// earning; its direct vouchers charged by their vouch's weight.
#[allow(clippy::too_many_arguments)]
pub fn build(epoch: u64, items: &[crate::item::Item], log_of: &dyn Fn(&Did) -> Option<craftworks_idlog_contract::Log>, kept: &[Did], prev: &BTreeMap<Did, Line>, pots: Pots, proven: &BTreeMap<Did, u64>) -> Statement {
    build_from(crate::SEED, epoch, items, log_of, kept, prev, pots, proven)
}

/// [`build`] from the seed `seed` (tests: one whose keys they hold; the network's is [`crate::SEED`]).
#[allow(clippy::too_many_arguments)]
pub fn build_from(seed: Did, epoch: u64, items: &[crate::item::Item], log_of: &dyn Fn(&Did) -> Option<craftworks_idlog_contract::Log>, kept: &[Did], prev: &BTreeMap<Did, Line>, pots: Pots, proven: &BTreeMap<Did, u64>) -> Statement {
    let start = epoch * crate::EPOCH;
    let cheats = crate::misdeed::cheats(epoch, proven);
    let vs: Vec<crate::Vouch> = crate::item::standing(items, start, log_of).into_iter().filter(|v| !cheats.contains_key(&v.from)).collect();
    let active = active_of(epoch, prev, kept, items);
    // (A proven cheat's epochs count nothing.)
    let mut months = kept_of(epoch, prev, kept);
    months.retain(|d, _| !cheats.contains_key(d));
    let sources = sources_of(seed, prev);
    let mut rep = crate::reputation_active(&sources.shares, &vs, start, &|d| active.get(d).copied());
    let charges = crate::misdeed::charges(epoch, &cheats, &|h| crate::item::standing(items, h, log_of));
    crate::misdeed::apply(&mut rep, &cheats, &charges);
    let never: Vec<Did> = std::iter::once(seed).chain(cheats.keys().copied()).collect();
    let counted = crate::counted(&vs);
    let tree = crate::tree(&sources.shares.keys().copied().collect::<Vec<_>>(), &counted);
    let next = sources.next(&crate::source::Now { vouches: &counted, tree: &tree, rep: &rep, kept: &months, epoch, active: &active, cheats: &|d| cheats.contains_key(d) });
    compute(&Inputs { epoch, rep: &rep, gate: crate::GATE, allowance_pot: pots.allowance.0, allowance_cap: pots.allowance.1, active: &active, kept: &months, never: &never, sources: &next })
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
/// `epoch − 1` for every account active then — it KEPT, or made a vouch item that epoch.
/// How far back a statement looks for the newest ACCEPTED one to carry each account's last active epoch from (audit
/// 10-11: carried only from the epoch before, one statement not accepted in time reset every account's activity — and
/// their vouches decayed). An epoch with none accepted loses only its own epoch's activity.
pub const CARRY_BACK: u64 = 8;

pub fn active_of(epoch: u64, prev: &BTreeMap<Did, Line>, kept: &[Did], items: &[crate::item::Item]) -> BTreeMap<Did, u64> {
    let mut out: BTreeMap<Did, u64> = prev.iter().filter(|(_, l)| l.active > 0).map(|(d, l)| (*d, l.active)).collect();
    let Some(last) = epoch.checked_sub(1) else { return out };
    let vouched = items.iter().filter(|i| i.at / crate::EPOCH == last).map(|i| i.from);
    for d in kept.iter().copied().chain(vouched) {
        out.insert(d, last);
    }
    out
}

/// The epochs each account proved keeping in as of statement `epoch`: the previous statement's, and one more for each
/// that `kept` the epoch before.
pub fn kept_of(epoch: u64, prev: &BTreeMap<Did, Line>, kept: &[Did]) -> BTreeMap<Did, u64> {
    let mut out: BTreeMap<Did, u64> = prev.iter().filter(|(_, l)| l.kept > 0).map(|(d, l)| (*d, l.kept)).collect();
    if epoch > 0 {
        for d in kept.iter().collect::<std::collections::BTreeSet<_>>() {
            *out.entry(*d).or_default() += 1;
        }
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
    fn the_statement_pays_everyone_past_the_gate_but_the_root_and_its_tree_is_canonical() {
        let rep: BTreeMap<Did, u128> = [(d(0), ONE), (d(1), ONE / 10), (d(2), ONE / 100), (d(3), ONE / 1_000_000)].into_iter().collect();
        let x = Inputs { epoch: 5, rep: &rep, gate: ONE / 100_000, allowance_pot: 100, allowance_cap: 100, active: &BTreeMap::new(), kept: &BTreeMap::new(), never: &[d(0)], sources: &crate::source::Sources::start(d(9)) };
        let s = compute(&x);
        assert_eq!(s.lines[&d(0)].allowance, 0, "the root never earns");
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

    #[test]
    fn active_epochs_carry_from_statement_to_statement() {
        let prev: BTreeMap<Did, Line> = [(d(1), Line { active: 3, ..Default::default() }), (d(2), Line { active: 4, ..Default::default() })].into_iter().collect();
        let a = active_of(9, &prev, &[d(2), d(3)], &[]);
        assert_eq!((a[&d(1)], a[&d(2)], a[&d(3)]), (3, 8, 8), "carried; refreshed to the epoch before by keeping");
        let k = kept_of(9, &[(d(2), Line { kept: 4, ..Default::default() }), (d(1), Line { kept: 7, ..Default::default() })].into(), &[d(2), d(3), d(3)]);
        assert_eq!(k, [(d(1), 7), (d(2), 5), (d(3), 1)].into(), "one more for who kept, once an epoch");
        let l = Line { rep: 1, allowance: 3, active: 5, source: 6, kept: 7 };
        assert_eq!(Line::decode(&l.encode()), Some(l));
    }

    #[test]
    fn a_statements_lines_read_back_from_its_blocks() {
        let lines: BTreeMap<Did, Line> = (0..300u32).map(|i| (*blake3::hash(&i.to_le_bytes()).as_bytes(), Line { rep: i as u128, allowance: 0, active: i as u64, source: 0, kept: 0 })).collect();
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
    /// THE HAND-OVER, statement to statement (TOKEN §5b): the seed 1 vouches for 2 and 3; three of 2's group kept a month.
    #[test]
    fn where_trust_starts_is_carried_by_the_statements() {
        use crate::item::tests::{did, item, logs};
        let items = vec![item(1, 2, 10, true), item(1, 3, 10, true), item(2, 4, 20, true), item(2, 5, 20, true)];
        let none = BTreeMap::new();
        let at = |epoch: u64, prev: &BTreeMap<Did, Line>| build_from(did(1), epoch, &items, &logs, &[2, 3, 4, 5].map(did), prev, Pots { allowance: (1_000, 1_000) }, &none);
        // An epoch short of the month; this one completes it.
        let month: BTreeMap<Did, Line> = [2, 3, 4, 5].map(|n| (did(n), Line { kept: crate::source::MONTH - 1, active: 7, ..Default::default() })).into();
        assert_eq!(sources_of(did(1), &at(9, &BTreeMap::new()).lines).given(), 0);
        let a = at(9, &month);
        let source = |s: &Statement| s.lines.iter().filter(|(_, l)| l.source > 0).map(|(d, l)| (*d, l.source)).collect::<BTreeMap<_, _>>();
        let eighth = crate::source::STEP;
        assert_eq!(source(&a), [(did(1), 7 * eighth), (did(2), eighth)].into(), "2's group: three; 3's: one");
        // The next one starts trust there, and goes on: 2 stands on its own share, not on the seed's vouch.
        let b = at(10, &a.lines);
        assert_eq!(source(&b), source(&a));
        assert!(b.lines[&did(1)].rep < a.lines[&did(1)].rep);
        assert_eq!((b.lines[&did(1)].allowance, b.lines[&did(2)].allowance > 0), (0, true), "the seed never earns; a group's head does");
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
        let pots = Pots { allowance: (1_000_000, 1_000_000) };
        let at = |epoch: u64, items: &[crate::item::Item], proven: &BTreeMap<Did, u64>| build_from(did(1), epoch, items, &logs, &[did(3)], &BTreeMap::new(), pots, proven);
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
            // Paid without its misdeed, never with it.
            assert!(without.lines[&did(3)].allowance > 0);
            assert_eq!(with.lines[&did(3)].allowance, 0);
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
