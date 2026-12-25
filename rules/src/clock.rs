//! THE CLOCK'S HOLDER (TOKEN §5b): what one holder of votes signs at a moment. The proposers take turns, one per beat, by
//! the table's order — and a proposal says nothing its proposer could choose (its reveal is fixed by the table) — so every
//! holder signs the same step at a height, however often it asks: there is nothing to remember.

use craftworks_clock_contract::{Key, Params, Seat, Step, Table};

/// A holder's secrets for one table, by its number: its seat, made from the secret itself.
pub struct Holder {
    pub group: Key,
    pub key: Key,
    pub by: Key,
    pub reveals: [u8; 32],
}
impl Holder {
    /// The seat this holder answers to with `votes`. (Making its tip takes `LINKS` hashes.)
    pub fn seat(&self, votes: u8) -> Seat {
        Seat { group: self.group, key: self.key, by: self.by, votes, tip: craftworks_clock_contract::link(&self.reveals, 0) }
    }
}

/// Whose turn it is to propose the step at `h`.
fn turn(p: &Params, t: &Table, h: u64) -> Option<Seat> {
    t.seats.get(((h / p.beat as u64) % t.seats.len().max(1) as u64) as usize).copied()
}

/// The STEP this holder signs at `now` (its own clock, ms of Unix time), over the clock's `state` as read — its own, or one
/// proposed by who has the turn, with the signatures it carries —: sign `Step::message` with the seat's key and PUT it back.
/// `None`: nothing to sign now — not seated, already signed, or whose turn it is has not proposed.
pub fn step(p: &Params, state: &craftworks_clock_contract::State, me: &Holder, now: u64) -> Option<Step> {
    let h = p.height_at(now) / p.beat as u64 * p.beat as u64;
    if h == 0 || h <= state.height() {
        return None;
    }
    let t = state.table_at(h).cloned().unwrap_or_else(|| p.first());
    let mine = t.seat(&me.key)?;
    let first = turn(p, &t, h)?;
    if first.key == mine.key {
        let reveal = craftworks_clock_contract::link(&me.reveals, Step::link_at(p, t.from, h));
        let own = Step { h, n: t.n, by: me.key, reveal, sigs: vec![] };
        // (Proposed already: nothing new to say.)
        return (!state.open.iter().any(|x| x.message() == own.message())).then_some(own);
    }
    // (The state's own rules hold here: a proposal whose reveal is not its proposer's is never kept.)
    state.open.iter().find(|x| x.h == h && x.n == t.n && x.by == first.key && !x.sigs.iter().any(|s| s.key == me.key)).cloned()
}

#[cfg(test)]
mod tests {
    use super::*;
    use craftworks_clock_contract::{self as C, Sig, State};
    use ed25519_dalek::{Signer, SigningKey};

    fn holder(n: u8) -> (SigningKey, Holder) {
        let k = SigningKey::from_bytes(&[n; 32]);
        (k.clone(), Holder { group: [n; 32], key: k.verifying_key().to_bytes(), by: [n + 100; 32], reveals: [n; 32] })
    }
    fn sign(k: &SigningKey, mut x: Step) -> State {
        x.sigs = vec![Sig { key: k.verifying_key().to_bytes(), sig: k.sign(&x.message()).to_bytes() }];
        State { open: vec![x], ..State::default() }
    }

    #[test]
    fn the_seed_keeps_time_alone_and_only_on_its_own_clock() {
        let (k, me) = holder(1);
        let p = Params { start_ms: 1000, slot_ms: 10, beat: 4, term: 64, keep: 8, seed: me.seat(16), reserve: [9; 32] };
        let mut s = State::default();
        assert_eq!(step(&p, &s, &me, 1039), None, "before the first beat");
        for (now, h) in [(1040, 4), (1085, 8), (1500, 48)] {
            let x = step(&p, &s, &me, now).unwrap();
            assert_eq!(x.h, h);
            s = C::merge(&p, &s, &sign(&k, x));
            assert_eq!(s.height(), h);
            assert_eq!(step(&p, &s, &me, now), None, "once a height");
        }
        assert_eq!(step(&p, &s, &holder(2).1, 9000), None, "no votes");
    }

    #[test]
    fn holders_take_turns_and_sign_what_whose_turn_it_is_proposed() {
        let all: Vec<_> = (1..=3).map(holder).collect();
        let p = Params { start_ms: 0, slot_ms: 10, beat: 4, term: 64, keep: 8, seed: all[0].1.seat(16), reserve: [9; 32] };
        // A table of three holders (as a state holds it: checked there before).
        let mut seats: Vec<Seat> = all.iter().zip([12, 2, 2]).map(|((_, h), v)| h.seat(v)).collect();
        seats.sort_by_key(|s| s.key);
        let mut t = Table { n: 1, from: 64, prev: p.first().hash(), given: 2, seats, ..p.first() };
        t.given = 1;
        let s = State { beat: 4, first: Some(p.first()), tables: vec![C::Signed { table: t.clone(), how: C::How::Usual, sigs: vec![] }], ..State::default() };
        let mut proposed = std::collections::BTreeSet::new();
        for i in 0..3u64 {
            let now = (64 + 4 * i) * 10;
            let asks: Vec<_> = all.iter().filter_map(|(k, h)| step(&p, &s, h, now).map(|x| (k, x))).collect();
            assert_eq!(asks.len(), 1, "one proposer a height");
            proposed.insert(asks[0].1.by);
            let with = State { open: sign(asks[0].0, asks[0].1.clone()).open, ..s.clone() };
            let signers = all.iter().filter_map(|(_, h)| step(&p, &with, h, now)).collect::<Vec<_>>();
            assert_eq!(signers.len(), 2, "the two others sign it, its proposer no more");
            assert!(signers.iter().all(|x| x.message() == asks[0].1.message()));
        }
        assert_eq!(proposed.len(), 3);
    }
}
