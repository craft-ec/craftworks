//! WHAT A SPACE's KEYS WAIT FOR, AND FOR HOW LONG. A key operation that waits (on another no feed holds, on a card not
//! read) or whose file does not read holds a space's decisions back: usually what it waits on is on its way. This says
//! when such an operation is LEFT ASIDE — held for, decided without:
//!
//! - its signer's account is no longer on the list: at once (who is in the space is the list's word, never an operation's);
//! - its signer's account has kept the space waiting `ALLOWED_MS` within a day, all its operations together;
//! - and nothing built on it is still waited for.
//!
//! Left aside is not refused: every merge offers it again, and what it waits on arriving it is taken then, as an operation
//! made at the same time as another is.

use std::collections::{BTreeMap, BTreeSet};

use craftworks_groups::{Check, ListCheck, MergedAll};
use craftworks_identity::Host;

/// How long one account's operations may keep a space waiting within a day.
pub const ALLOWED_MS: u64 = 60 * 60_000;
const DAY_MS: u64 = 24 * 60 * 60_000;
/// The longest one round's wait counts for (a node asleep in between counted nothing).
const STEP_MS: u64 = 10 * 60_000;

/// An account's (or, of a member no card names, the member's) waiting in a space: since when it is counted, how much, and
/// when it was last seen to wait (0: not waiting at the last round).
type Waited = BTreeMap<String, (u64, u64, u64)>;
const WAITED: &[u8] = b"identity_keys/held-up/";
fn key(member: &[u8; 32], space: &[u8; 32]) -> Vec<u8> {
    [WAITED, &member[..], &space[..]].concat()
}
fn waited<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> Waited {
    h.get_secret(&key(member, space)).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}

/// Who signed with member id `id`, as this check knows it.
pub fn who(list: &ListCheck, id: &[u8; 32]) -> String {
    list.account_of(id).unwrap_or_else(|| craftworks_identity::hex(id))
}

/// WHOSE OPERATIONS NEED NOT BE WAITED FOR now, from the waiting counted so far.
pub struct Over {
    used: BTreeSet<String>,
}
impl Over {
    pub fn of<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> Over {
        #[cfg(test)]
        if ALWAYS_WAITED_FOR.with(|f| f.get()) {
            return Over { used: BTreeSet::new() };
        }
        Over { used: waited(h, member, space).into_iter().filter(|(_, (_, used, _))| *used >= ALLOWED_MS).map(|(w, _)| w).collect() }
    }
    /// `who`: an account, or a member id no card names (then only its time counts: whose it is may be on its way).
    pub fn is(&self, list: &ListCheck, who: &str) -> bool {
        #[cfg(test)]
        if ALWAYS_WAITED_FOR.with(|f| f.get()) {
            return false;
        }
        self.used.contains(who) || (who.starts_with("did:") && !list.listed(who))
    }
}

/// THE WAITING OPERATIONS LEFT ASIDE, how many: each `Over`, with nothing built on it still waited for.
pub fn aside(list: &ListCheck, merged: &MergedAll, over: &Over) -> usize {
    let mut out: BTreeSet<[u8; 32]> = merged.held.iter().filter(|(_, by, _)| over.is(list, &who(list, by))).map(|x| x.0).collect();
    loop {
        let on: BTreeSet<[u8; 32]> = merged.held.iter().filter(|(op, ..)| !out.contains(op)).flat_map(|(_, _, preds)| preds.iter().copied()).collect();
        let before = out.len();
        out.retain(|op| !on.contains(op));
        if out.len() == before {
            return out.len();
        }
    }
}

/// A ROUND's WAITING COUNTED: `now`, whose operations wait (or did not read).
pub fn count<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], whose: &BTreeSet<String>, now_ms: u64) {
    let was = waited(h, member, space);
    let mut all = was.clone();
    // (A day over, counted anew — one still waiting stays as it is.)
    all.retain(|w, (since, ..)| whose.contains(w) || now_ms < since.saturating_add(DAY_MS));
    for (w, (_, _, last)) in all.iter_mut() {
        if !whose.contains(w) {
            *last = 0;
        }
    }
    for w in whose {
        let (_, used, last) = all.entry(w.clone()).or_insert((now_ms, 0, 0));
        if *last > 0 {
            *used = used.saturating_add(now_ms.saturating_sub(*last).min(STEP_MS)).min(ALLOWED_MS);
        }
        *last = now_ms;
    }
    if all != was {
        h.set_secret(&key(member, space), &if all.is_empty() { Vec::new() } else { bincode::serialize(&all).expect("a count encodes") });
    }
}

#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (the rule before): every operation is waited for, for good.
    pub(crate) static ALWAYS_WAITED_FOR: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

#[cfg(test)]
mod tests {
    use super::*;
    const ME: [u8; 32] = [1; 32];
    const S: [u8; 32] = [2; 32];

    fn list() -> ListCheck {
        let mut l = ListCheck { listed: vec!["did:a".into(), "did:b".into()], owner: "did:a".into(), ..ListCheck::default() };
        for (id, d) in [(0xA1, "did:a"), (0xB1, "did:b"), (0xC1, "did:c")] {
            l.by_member.insert([id; 32], d.into());
        }
        l
    }
    fn held(x: &[(u8, u8, &[u8])]) -> MergedAll {
        MergedAll { waiting: x.len(), held: x.iter().map(|(op, by, on)| ([*op; 32], [*by; 32], on.iter().map(|p| [*p; 32]).collect())).collect(), ..MergedAll::default() }
    }
    fn whose(x: &[&str]) -> BTreeSet<String> {
        x.iter().map(|s| s.to_string()).collect()
    }

    /// One no longer listed: at once, unless a listed member's operation is built on it.
    #[test]
    fn an_operation_of_one_off_the_list_is_left_aside_unless_built_on() {
        let h = crate::testhost::Map::default();
        let over = Over::of(&h, &ME, &S);
        assert_eq!(aside(&list(), &held(&[(1, 0xC1, &[9]), (2, 0xC1, &[1])]), &over), 2, "C's two");
        assert_eq!(aside(&list(), &held(&[(1, 0xC1, &[9]), (2, 0xB1, &[1])]), &over), 0, "B built on C's: both waited for");
        assert_eq!(aside(&list(), &held(&[(1, 0xC1, &[9]), (2, 0xB1, &[8])]), &over), 1, "B's own wait is B's");
        assert_eq!(aside(&list(), &held(&[(1, 0xD1, &[9])]), &over), 0, "a member no card names yet: waited for");
    }

    /// A listed member's operations: an hour of waiting in a day, together, however they come; short waits never add up to
    /// it, and time a node slept is not counted.
    #[test]
    fn one_account_keeps_a_space_waiting_an_hour_a_day() {
        let mut h = crate::testhost::Map::default();
        let (l, m) = (list(), 60_000u64);
        let b_waits = held(&[(1, 0xB1, &[9])]);
        let mut t = 1_800_000_000_000;
        count(&mut h, &ME, &S, &whose(&["did:b"]), t);
        t += 600 * m;
        count(&mut h, &ME, &S, &whose(&["did:b"]), t);
        assert_eq!(aside(&l, &b_waits, &Over::of(&h, &ME, &S)), 0, "ten hours asleep count ten minutes");
        // (Others in between: one operation goes, another comes.)
        for i in 0..50 {
            t += m;
            count(&mut h, &ME, &S, &if i % 10 == 9 { whose(&[]) } else { whose(&["did:b"]) }, t);
        }
        assert_eq!(aside(&l, &b_waits, &Over::of(&h, &ME, &S)), 0, "51 minutes");
        for _ in 0..11 {
            t += m;
            count(&mut h, &ME, &S, &whose(&["did:b"]), t);
        }
        let over = Over::of(&h, &ME, &S);
        assert_eq!(aside(&l, &b_waits, &over), 1, "an hour used");
        assert_eq!(aside(&l, &held(&[(3, 0xB1, &[7])]), &over), 1, "the next of B's too");
        assert_eq!(aside(&l, &held(&[(3, 0xA1, &[7])]), &over), 0, "A's are not B's");
        count(&mut h, &ME, &S, &whose(&["did:b"]), t + DAY_MS);
        assert_eq!(aside(&l, &b_waits, &Over::of(&h, &ME, &S)), 1, "still waiting a day later: as it was");
        count(&mut h, &ME, &S, &whose(&[]), t + DAY_MS + m);
        assert_eq!(aside(&l, &b_waits, &Over::of(&h, &ME, &S)), 0, "nothing waiting, the day over: counted anew");
    }
}
