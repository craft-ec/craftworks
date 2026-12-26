//! WHERE A PERSON STANDS AMONG THE VOUCHES (docs/REPUTATION.md §8), what the page shows while there is no token: who is LINKED
//! to where trust starts by a chain of vouches, and from how many GROUPS each is vouched for. A group: someone a root
//! vouches for, and everyone below them in the trust tree — so many fakes under one person who was fooled are one
//! group. No share is counted (it thins as the network grows) and no date is trusted: a vouch's own date only says
//! which of two statements by one person is the newer.
//! (Here, not in `reputation`: that is in the login build, whose bytes change with what it is made from.)
use craftworks_reputation::{counted, tree, Did, Vouch};
use std::collections::{BTreeMap, BTreeSet};

/// Everyone linked to `roots`, each with the number of groups that vouch for them (a root's own vouch is no group's).
pub fn groups(roots: &[Did], vouches: &[Vouch]) -> BTreeMap<Did, usize> {
    let vs = counted(vouches);
    let t = tree(roots, &vs);
    let mut from: BTreeMap<Did, BTreeSet<Did>> = t.parent.keys().map(|d| (*d, BTreeSet::new())).collect();
    for v in &vs {
        if let (Some(at), Some(group)) = (from.get_mut(&v.to), t.lineage(&v.from)) {
            at.insert(group);
        }
    }
    from.into_iter().map(|(d, g)| (d, g.len())).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn d(n: u32) -> Did {
        let mut x = [0u8; 32];
        x[..4].copy_from_slice(&n.to_be_bytes());
        x
    }
    fn v(from: u32, to: u32) -> Vouch {
        Vouch { from: d(from), to: d(to), at: 1_800_000_000 + from as u64 }
    }

    #[test]
    fn only_who_is_linked_to_a_root_stands() {
        // 0 → 1 → 2; 8 and 9 vouch for each other, and 8 for 2.
        let g = groups(&[d(0)], &[v(0, 1), v(1, 2), v(8, 9), v(9, 8), v(8, 2)]);
        assert_eq!(g.keys().copied().collect::<Vec<_>>(), vec![d(0), d(1), d(2)]);
        assert_eq!((g[&d(1)], g[&d(2)]), (0, 1), "the root's own vouch is no group's; the unlinked vouch counts for nothing");
    }

    #[test]
    fn fakes_under_one_person_are_one_group_and_people_of_three_groups_are_three() {
        // 1, 2, 3 are the root's; 1 was fooled by 10, who made 100..110, all vouching for 50.
        let mut vs = vec![v(0, 1), v(0, 2), v(0, 3), v(1, 10)];
        for k in 100..110 {
            vs.push(v(10, k));
            vs.push(v(k, 50));
        }
        assert_eq!(groups(&[d(0)], &vs)[&d(50)], 1);
        vs.extend([v(2, 50), v(3, 50)]);
        assert_eq!(groups(&[d(0)], &vs)[&d(50)], 3);
    }

    #[test]
    fn past_ten_vouches_a_persons_later_ones_do_not_count() {
        let mut vs = vec![v(0, 1)];
        for k in 0..20 {
            vs.push(Vouch { from: d(1), to: d(10 + k), at: 1_800_000_000 + k as u64 });
        }
        let g = groups(&[d(0)], &vs);
        assert!(g.contains_key(&d(19)) && !g.contains_key(&d(20)));
    }
}
