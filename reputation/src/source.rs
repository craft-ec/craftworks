//! WHERE TRUST STARTS (TOKEN §5b; owner 12-25: "Wren as the seed is fine. But it should move to distributed system"):
//! a LEDGER of shares, one a source, that every epoch's statement carries to the next. It starts whole with the seed.
//!
//! - A GROUP is a head and everyone whose trust reaches them through it. While the seed has any, a group with
//!   [`KEEPERS`] accounts that each proved keeping others' data for a [`MONTH`] takes [`STEP`] of the seed's share, the
//!   steps of the 16 votes (time and a disk, never stake: nobody buys a group ready); after [`HANDED`] the seed has none.
//! - Then a NEW group starts by vouches from [`SPONSORS`] groups, and its share comes OUT OF THEIRS, by what each
//!   voucher weighs in its group. Shares only ever move: making groups, or vouching in circles, adds nothing. (A share
//!   that followed a group's reputation would: a ring keeps the trust it passes on, honest groups lose some at every
//!   leaf, and the ring's share would grow each epoch.)
//! - A group nobody is active in passes its share on to the others, halving as a vouch does ([`crate::decay`]).

use crate::{Did, Tree, Vouch, ONE};
use std::collections::{BTreeMap, BTreeSet};

/// What a group takes of the seed's share, and how many may.
pub const STEP: u128 = ONE / 8;
pub const HANDED: usize = 8;
/// The epochs an account must have proved keeping in, over its life, to count: thirty days of them, at 5 s a height.
pub const MONTH: u64 = 30 * 86_400 / 5 / crate::EPOCH;
/// The accounts of a group that must have, for it to be ready.
pub const KEEPERS: usize = 3;
/// The groups whose vouches start one after that.
pub const SPONSORS: usize = 6;
/// The part of its weight a voucher gives a group it helps start: one of its ten vouches, and itself.
pub const GIVES: u128 = crate::BUDGET as u128 + 1;

/// Each source's share. A share is never 0 here; together they are [`ONE`].
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Sources {
    pub seed: Did,
    pub shares: BTreeMap<Did, u128>,
}

/// What a step reads: the statement's own snapshot.
pub struct Now<'a> {
    /// The standing vouches that count, and the trust tree from the sources over them.
    pub vouches: &'a [Vouch],
    pub tree: &'a Tree,
    /// Reputation from the sources as they were.
    pub rep: &'a BTreeMap<Did, u128>,
    /// The epochs each account proved keeping in, so far.
    pub kept: &'a BTreeMap<Did, u64>,
    /// The epoch, and each account's last active one.
    pub epoch: u64,
    pub active: &'a BTreeMap<Did, u64>,
    /// Proven cheats: never a source.
    pub cheats: &'a dyn Fn(&Did) -> bool,
}

impl Sources {
    pub fn start(seed: Did) -> Self {
        Self { seed, shares: [(seed, ONE)].into() }
    }
    /// The heads of groups that are sources.
    pub fn heads(&self) -> impl Iterator<Item = &Did> {
        self.shares.keys().filter(|d| **d != self.seed)
    }
    /// The votes' hand-over: how many groups took theirs from the seed.
    pub fn given(&self) -> u8 {
        ((ONE - self.shares.get(&self.seed).copied().unwrap_or(0)) / STEP) as u8
    }
    /// The GROUP `a` is of: the source its line ends at — or, under the seed, the seed's vouchee on it. `None`: the
    /// seed, or nobody trust reaches.
    pub fn group(&self, t: &Tree, a: &Did) -> Option<Did> {
        let mut x = *a;
        loop {
            match t.parent.get(&x)? {
                None => return (x != self.seed).then_some(x),
                Some(p) if *p == self.seed => return Some(x),
                Some(p) => x = *p,
            }
        }
    }

    /// The sources AFTER this epoch: at most one group more, the quiet ones' shares passed on.
    pub fn next(&self, n: &Now) -> Sources {
        let mut s = self.clone();
        for d in self.heads().filter(|d| (n.cheats)(d)).copied().collect::<Vec<_>>() {
            s.quit(&d, 0);
        }
        let members = |of: &Did| n.tree.parent.keys().filter(|a| self.group(n.tree, a) == Some(*of)).copied().collect::<Vec<Did>>();
        for d in self.heads().copied().collect::<Vec<_>>() {
            // (Its last active epoch as every statement carries it; halved once each DECAY_HALF, not every epoch.)
            let last = members(&d).iter().chain([&d]).filter_map(|a| n.active.get(a)).max().copied().unwrap_or(0);
            if let (Some(have), true) = (s.shares.get(&d).copied(), crate::decay(n.epoch, last) < crate::decay(n.epoch.saturating_sub(1), last)) {
                s.quit(&d, have / 2);
            }
        }
        // Who counts: a month kept, and still here.
        let counts = |a: &Did| n.kept.get(a).is_some_and(|k| *k >= MONTH) && crate::decay(n.epoch, n.active.get(a).copied().unwrap_or(0)) == ONE && !(n.cheats)(a);
        let mut keepers: BTreeMap<Did, usize> = BTreeMap::new();
        for a in n.kept.keys().filter(|a| counts(a)) {
            if let Some(g) = self.group(n.tree, a) {
                *keepers.entry(g).or_default() += 1;
            }
        }
        let enough = |d: &Did| keepers.get(d).copied().unwrap_or(0) >= KEEPERS && !(n.cheats)(d) && !s.shares.contains_key(d);
        let left = s.shares.get(&self.seed).copied().unwrap_or(0);
        if left > 0 {
            // FROM THE SEED: the group with the most of them.
            let direct = n.tree.parent.iter().filter(|(d, p)| **p == Some(self.seed) && enough(d)).map(|(d, _)| *d);
            if let Some(d) = direct.max_by_key(|d| (keepers[d], std::cmp::Reverse(*d))) {
                s.shares.insert(d, STEP);
                if left > STEP {
                    s.shares.insert(self.seed, left - STEP);
                } else {
                    s.shares.remove(&self.seed);
                }
            }
            return s;
        }
        // FROM OTHER GROUPS. It kept a month itself: those below it are still counted in the group it came through.
        let mut by: BTreeMap<Did, BTreeMap<Did, u128>> = BTreeMap::new();
        let mut weight: BTreeMap<Did, u128> = BTreeMap::new();
        for (a, r) in n.rep {
            if let Some(g) = self.group(n.tree, a) {
                *weight.entry(g).or_default() += r;
            }
        }
        for v in n.vouches {
            if let Some(g) = self.group(n.tree, &v.from).filter(|g| *g != v.to) {
                *by.entry(v.to).or_default().entry(g).or_default() += n.rep.get(&v.from).copied().unwrap_or(0);
            }
        }
        let new = |d: &Did| counts(d) && !s.shares.contains_key(d);
        let best = by.iter().filter(|(d, gs)| new(d) && gs.values().filter(|r| **r > 0).count() >= SPONSORS).max_by_key(|(d, gs)| (gs.len(), std::cmp::Reverse(**d)));
        if let Some((d, gs)) = best {
            let mut got = 0;
            for (g, r) in gs {
                if let Some(have) = s.shares.get_mut(g) {
                    let give = *have * r / weight[g].max(1) / GIVES;
                    *have -= give;
                    got += give;
                }
            }
            if got > 0 {
                s.shares.insert(*d, got);
            }
        }
        s
    }

    /// `d` left with `keep`: the rest to the other groups by their shares, or to nobody else but the seed if there is
    /// none (a last group keeps what it has).
    fn quit(&mut self, d: &Did, keep: u128) {
        let Some(have) = self.shares.get(d).copied() else { return };
        let others: BTreeSet<Did> = self.heads().filter(|x| *x != d).copied().collect();
        let total: u128 = others.iter().map(|x| self.shares[x]).sum();
        if total == 0 {
            return;
        }
        // (Too little to halve: gone.)
        let keep = if keep < crate::GATE { 0 } else { keep };
        let gives = have - keep;
        let mut left = gives;
        for x in &others {
            let y = gives * self.shares[x] / total;
            *self.shares.get_mut(x).unwrap() += y;
            left -= y;
        }
        // (Rounding: to the first, so the whole stays whole.)
        *self.shares.get_mut(others.first().unwrap()).unwrap() += left;
        if keep == 0 {
            self.shares.remove(d);
        } else {
            self.shares.insert(*d, keep);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{counted, reputation_from, tree};

    fn d(n: u32) -> Did {
        let mut x = [0u8; 32];
        x[..4].copy_from_slice(&n.to_be_bytes());
        x
    }
    fn v(from: u32, to: u32) -> Vouch {
        Vouch { from: d(from), to: d(to), at: 1 }
    }
    /// The seed (0) vouches for 1..=10, each of them for four (11 + 4·(i−1) ..).
    fn community() -> Vec<Vouch> {
        (1..=10).map(|i| v(0, i)).chain((1..=10).flat_map(|i| (0..4).map(move |j| v(i, 11 + 4 * (i - 1) + j)))).collect()
    }
    /// Three accounts of each of these groups (the head and two it vouches for) kept a month.
    fn three(groups: std::ops::RangeInclusive<u32>) -> BTreeMap<Did, u64> {
        groups.flat_map(|i| [i, 7 + 4 * i, 8 + 4 * i]).map(|a| (d(a), MONTH)).collect()
    }
    struct Net {
        s: Sources,
        vs: Vec<Vouch>,
        kept: BTreeMap<Did, u64>,
        epoch: u64,
        quiet: BTreeSet<Did>,
        cheat: Option<Did>,
    }
    impl Net {
        fn new(vs: Vec<Vouch>) -> Self {
            Self { s: Sources::start(d(0)), vs, kept: BTreeMap::new(), epoch: 100, quiet: BTreeSet::new(), cheat: None }
        }
        fn roots(&self) -> Vec<Did> {
            self.s.shares.keys().copied().collect()
        }
        fn rep(&self) -> BTreeMap<Did, u128> {
            reputation_from(&self.s.shares, &self.vs, &|_| ONE)
        }
        fn step(&mut self) {
            let vs = counted(&self.vs);
            let t = tree(&self.roots(), &vs);
            let active: BTreeMap<Did, u64> = t.parent.keys().map(|a| (*a, if self.quiet.contains(a) { 100 } else { self.epoch })).collect();
            let cheats = |x: &Did| Some(*x) == self.cheat;
            let rep = self.rep();
            self.s = self.s.next(&Now { vouches: &vs, tree: &t, rep: &rep, kept: &self.kept, epoch: self.epoch, active: &active, cheats: &cheats });
            self.epoch += 1;
            assert_eq!(self.s.shares.values().sum::<u128>(), ONE, "shares only move");
            assert!(self.s.shares.values().all(|x| *x > 0));
        }
        fn handed() -> Self {
            let mut n = Net::new(community());
            n.kept = three(1..=8);
            (0..8).for_each(|_| n.step());
            n
        }
    }

    #[test]
    fn the_seed_hands_over_a_group_a_step_and_then_starts_nothing() {
        let mut n = Net::new(community());
        n.step();
        assert_eq!((n.s.given(), n.s.shares.len()), (0, 1), "nobody kept");
        // A group is ready by three accounts that each kept a month: one short, or a day short, is not.
        n.kept = [(d(11), MONTH), (d(12), 9 * MONTH), (d(13), MONTH - 1)].into();
        n.step();
        assert_eq!(n.s.given(), 0);
        // Nor one whose keepers left.
        n.kept.insert(d(13), MONTH);
        n.epoch = 200;
        n.quiet = [d(13)].into();
        n.step();
        assert_eq!(n.s.given(), 0);
        n.quiet.clear();
        n.step();
        assert_eq!((n.s.given(), n.s.shares.get(&d(1)).copied()), (1, Some(STEP)));
        // A crowd in one group is one group.
        n.kept.extend((11..=14).map(|i| (d(i), 1_000_000)));
        (0..20).for_each(|_| n.step());
        assert_eq!(n.s.given(), 1);
        n.kept.extend(three(2..=10));
        (0..20).for_each(|_| n.step());
        assert_eq!((n.s.given(), n.s.shares.len(), n.s.shares.get(&d(0))), (8, 8, None));
        // The seed withdraws every vouch, or a thief of its key vouches for others: nothing of the groups moves.
        let before = n.rep();
        n.vs.retain(|x| x.from != d(0));
        n.vs.extend((900..910).map(|i| v(0, i)));
        n.kept.extend((900..910).map(|i| (d(i), 1_000_000)));
        (0..20).for_each(|_| n.step());
        let after = n.rep();
        assert_eq!((n.s.shares.len(), after.get(&d(900)), after.get(&d(0))), (8, None, None));
        assert!((1..=8).all(|i| before[&d(i)] == after[&d(i)]));
    }

    #[test]
    fn a_new_group_needs_six_groups_and_takes_its_share_from_them() {
        let mut n = Net::handed();
        n.kept.insert(d(500), MONTH);
        n.vs.extend((1..=5).map(|i| v(i, 500)));
        n.step();
        assert_eq!(n.s.shares.len(), 8, "five groups");
        n.vs.push(v(6, 500));
        n.step();
        let got = n.s.shares[&d(500)];
        assert!(got > 0 && got < 6 * STEP / GIVES + 1, "{got}");
        assert!(n.s.shares[&d(1)] < STEP && n.s.shares[&d(7)] == STEP, "from those who vouched, nobody else");
    }

    #[test]
    fn six_groups_acting_together_make_groups_without_end_and_gain_nothing() {
        let mut n = Net::handed();
        for k in 0..60u32 {
            n.vs.retain(|x| x.to < d(500) || x.to >= d(900));
            n.vs.extend((1..=6).map(|i| v(i, 500 + k)));
            n.kept.insert(d(500 + k), MONTH);
            n.step();
        }
        let honest = n.s.shares[&d(7)] + n.s.shares[&d(8)];
        println!("{} sources; the two honest groups hold {:.3}", n.s.shares.len(), honest as f64 / ONE as f64);
        assert!(n.s.shares.len() > 9);
        assert_eq!(honest, 2 * STEP);
    }

    #[test]
    fn vouching_in_circles_moves_no_share() {
        let mut n = Net::handed();
        // Group 1's thirty fakes vouch for each other.
        n.vs.push(v(11, 700));
        n.vs.extend((0..30).flat_map(|i| (1..=9).map(move |k| v(700 + i, 700 + (i + k) % 30))));
        let before = n.s.clone();
        (0..500).for_each(|_| n.step());
        assert_eq!(n.s, before);
    }

    #[test]
    fn a_group_gone_quiet_passes_its_share_on_and_a_cheat_loses_it() {
        let mut n = Net::handed();
        n.quiet = [d(1)].into();
        (0..200).for_each(|_| n.step());
        assert_eq!(n.s.shares[&d(1)], STEP, "its members are there");
        n.quiet = std::iter::once(d(1)).chain((11..=14).map(d)).collect();
        // (Active last at epoch 100.)
        let mut n = Net { epoch: 125, ..n };
        (0..5).for_each(|_| n.step());
        assert_eq!(n.s.shares[&d(1)], STEP, "within the absence allowed");
        (0..2).for_each(|_| n.step());
        assert_eq!(n.s.shares[&d(1)], STEP / 2);
        (0..700).for_each(|_| n.step());
        assert_eq!((n.s.shares.get(&d(1)), n.s.shares.len()), (None, 7));
        n.cheat = Some(d(2));
        n.step();
        assert_eq!(n.s.shares.get(&d(2)), None);
    }
}
