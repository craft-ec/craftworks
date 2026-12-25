use super::*;
use ed25519_dalek::{Signer, SigningKey};

const SEED: u8 = 200;
fn sk(g: u8, n: u64) -> SigningKey {
    SigningKey::from_bytes(&hash("test key", &[&[g], &n.to_le_bytes()]))
}
/// Group `g`'s seat in table `n` (a key for that table alone).
fn seat(g: u8, n: u64, votes: u8) -> Seat {
    let k = sk(g, n);
    Seat { group: [g; 32], key: k.verifying_key().to_bytes(), by: hash("test witness", &[&[g]]), votes, tip: link(&k.to_bytes(), 0) }
}
/// The seed's reserve key.
const RESERVE: u8 = 201;
fn reserve() -> Key {
    sk(RESERVE, 0).verifying_key().to_bytes()
}
fn params() -> Params {
    Params { start_ms: 1_000_000, slot_ms: 5_000, beat: 16, term: 16_384, keep: 8, seed: seat(SEED, 0, 16), reserve: reserve() }
}
fn table(p: &Params, before: &Table, given: u8, seats: &[(u8, u8)]) -> Table {
    let n = before.n + 1;
    let mut seats: Vec<Seat> = seats.iter().map(|(g, v)| seat(*g, n, *v)).collect();
    seats.sort_by_key(|s| s.key);
    Table { n, from: before.from + p.term as u64, prev: before.hash(), given, loan: 0, reserve: before.reserve, trust: before.trust, seats }
}
fn sign(gs: &[u8], n: u64, msg: &[u8]) -> Vec<Sig> {
    let mut v: Vec<Sig> = gs.iter().map(|g| sk(*g, n)).map(|k| Sig { key: k.verifying_key().to_bytes(), sig: k.sign(msg).to_bytes() }).collect();
    v.sort();
    v
}
/// `t` signed by groups `gs` with their keys of the table before it.
fn signed(t: &Table, gs: &[u8], how: How) -> Signed {
    Signed { sigs: sign(gs, t.n - 1, &message(t, how)), table: t.clone(), how }
}
fn step(p: &Params, t: &Table, h: u64, by: u8, gs: &[u8]) -> Step {
    let k = sk(by, t.n);
    let mut s = Step { h, n: t.n, by: k.verifying_key().to_bytes(), reveal: link(&k.to_bytes(), Step::link_at(p, t.from, h)), sigs: vec![] };
    s.sigs = sign(gs, t.n, &s.message());
    s
}
fn next(x: Signed) -> State {
    State { next: vec![x], ..State::default() }
}
fn open(x: Step) -> State {
    State { open: vec![x], ..State::default() }
}
/// The seats when `g` groups took their two votes.
fn after(g: u8) -> Vec<(u8, u8)> {
    let mut v: Vec<(u8, u8)> = (1..=g).map(|x| (x, 2)).collect();
    if g < 8 {
        v.push((SEED, 16 - 2 * g));
    }
    v
}
/// The clock handed over to `g` groups, one a table, everybody signing.
fn handed(p: &Params, g: u8) -> State {
    let mut s = State::default();
    for i in 1..=g {
        let last = s.last(p);
        let who: Vec<u8> = after(i - 1).iter().map(|x| x.0).collect();
        s = merge(p, &s, &next(signed(&table(p, &last, i, &after(i)), &who, How::Usual)));
        assert_eq!(s.tables.len(), i as usize);
    }
    assert_eq!(check(p, &s), Ok(()));
    s
}

#[test]
fn the_seed_starts_alone_and_the_clock_is_wall_time() {
    let p = params();
    assert_eq!(Params::decode(&p.encode()), Some(p));
    let s = merge(&p, &State::default(), &open(step(&p, &p.first(), 16, SEED, &[SEED])));
    assert_eq!((s.height(), s.open.len()), (16, 0));
    assert_eq!(check(&p, &s), Ok(()));
    assert!(s.out(7).is_some() && s.out(7) != s.out(8) && s.out(17).is_none());
    // After a pause it goes on at the time it is: no steps to catch up.
    let s = merge(&p, &s, &open(step(&p, &p.first(), 16_000, SEED, &[SEED])));
    assert_eq!((s.height(), p.height_at(1_000_000 + 16_000 * 5_000)), (16_000, 16_000));
    assert_eq!(wire::height(&wire::encode(&s)), Some(16_000));
    assert_eq!((s.table_at(0), State::default().table_at(0)), (Some(&p.first()), None));
    assert_eq!(wire::decode(&wire::encode(&s)), Some(s));
}

#[test]
fn the_seed_loses_the_say_the_veto_and_the_votes_and_none_come_back() {
    let p = params();
    for g in 0..=8u8 {
        let s = handed(&p, g);
        let t = s.last(&p);
        let h = t.from + 16;
        let others: Vec<u8> = (1..=g).collect();
        let alone = merge(&p, &s, &open(step(&p, &t, h, SEED, &[SEED]))).height() == h;
        let without = g > 0 && merge(&p, &s, &open(step(&p, &t, h, 1, &others))).height() == h;
        assert_eq!((alone, without), (g < 3, g >= 6), "{g} groups");
        // Votes back to the seed, or a group's third: refused, whoever signs.
        let who: Vec<u8> = after(g).iter().map(|x| x.0).collect();
        if g > 0 {
            for (given, seats) in [(g - 1, after(g - 1)), (g, after(g - 1))] {
                let back = table(&p, &t, given, &seats);
                let got = merge(&p, &s, &next(signed(&back, &who, How::Usual)));
                assert_eq!((got.tables.len(), got.next.len()), (g as usize, 0), "{g} groups, back to {}", g - 1);
            }
        }
        if g < 7 {
            assert!(table(&p, &t, g + 2, &after(g + 2)).follows(&p, &t, How::Usual).is_err(), "two groups at once");
        }
    }
    let t = handed(&p, 8).last(&p);
    let mut three = after(8);
    three[0].1 = 3;
    three.truncate(7);
    assert!(table(&p, &t, 8, &three).follows(&p, &t, How::Usual).is_err(), "three votes to one group");
}

#[test]
fn after_the_hand_over_other_groups_take_seats() {
    let p = params();
    let s = handed(&p, 8);
    // The daily draw: eleven groups now, 3, 5 and 7 not drawn.
    let t = table(&p, &s.last(&p), 8, &[(1, 2), (2, 2), (4, 2), (6, 2), (8, 2), (9, 2), (10, 2), (11, 2)]);
    let s = merge(&p, &s, &next(signed(&t, &[1, 2, 3, 4, 5, 6], How::Usual)));
    assert_eq!(s.last(&p), t);
    assert_eq!(check(&p, &s), Ok(()));
}

#[test]
fn a_faster_machine_gains_nothing_and_few_cannot_move_the_time() {
    let p = params();
    let s = handed(&p, 8);
    let t = s.last(&p);
    let far = t.from + 1_000_000 * 16;
    let got = merge(&p, &s, &open(step(&p, &t, far, 1, &[1, 2, 3, 4, 5])));
    assert_eq!((got.height(), got.open.len()), (0, 1), "ten votes do not move it");
    // The honest go on beside it, and it can still be finished by nobody honest.
    let got = merge(&p, &got, &open(step(&p, &t, t.from + 16, 6, &[3, 4, 5, 6, 7, 8])));
    assert_eq!(got.height(), t.from + 16);
    // Signed by strangers, a wrong reveal, off the beat, one signature twice: nothing.
    let strangers = step(&p, &t, t.from + 32, 1, &[20, 21, 22, 23, 24, 25]);
    let mut reveal = step(&p, &t, t.from + 32, 1, &[1, 2, 3, 4, 5, 6]);
    reveal.reveal = [7; 32];
    reveal.sigs = sign(&[1, 2, 3, 4, 5, 6], t.n, &reveal.message());
    let off = step(&p, &t, t.from + 25, 1, &[1, 2, 3, 4, 5, 6]);
    let mut twice = step(&p, &t, t.from + 32, 1, &[1]);
    twice.sigs = vec![twice.sigs[0]; 11];
    for bad in [strangers, reveal, off, twice] {
        assert_eq!(merge(&p, &got, &open(bad.clone())).height(), t.from + 16);
        let mut forged = got.clone();
        forged.steps.push(bad);
        assert!(check(&p, &forged).is_err());
    }
}

#[test]
fn proposals_gather_signatures_in_any_order() {
    let p = params();
    let s = handed(&p, 8);
    let t = s.last(&p);
    let parts: Vec<State> = [1u8, 2, 3, 4, 5, 6].iter().map(|g| open(step(&p, &t, t.from + 16, 1, if *g == 1 { &[1] } else { std::slice::from_ref(g) }))).collect();
    // (A signature that arrives before its proposer's is not lost with it: it is sent beside it.)
    let with = |g: usize| merge(&p, &merge(&p, &s, &parts[0]), &parts[g]);
    let a = (1..6).fold(s.clone(), |a, g| merge(&p, &a, &with(g)));
    let b = (1..6).rev().fold(s.clone(), |a, g| merge(&p, &a, &with(g)));
    assert_eq!(a, b);
    assert_eq!((a.height(), a.open.len()), (t.from + 16, 0));
    assert_eq!(merge(&p, &a, &a), a);
    // What another copy lacks is enough, and small.
    let d = delta::of(&a, &delta::summary(&s));
    assert!(d.len() < 1_500, "{}", d.len());
    assert_eq!(merge(&p, &s, &wire::decode(&d).unwrap()), a);
    assert!(delta::of(&a, &delta::summary(&a)).is_empty());
}

/// Days, in heights.
fn days(p: &Params, d: u64) -> u64 {
    (d * 86_400_000).div_ceil(p.slot_ms as u64)
}
/// The clock of eight groups, its last step one beat into its last table: that step's height, and a table `d` days after
/// it with `seats`.
fn silent(p: &Params, g: u8, d: u64, given: u8, seats: &[(u8, u8)]) -> (State, u64, Table) {
    let s = handed(p, g);
    let last = s.last(p);
    let h = last.from + 16;
    let who: Vec<u8> = after(g).iter().map(|x| x.0).collect();
    let s = merge(p, &s, &open(step(p, &last, h, who[0], &who)));
    assert_eq!(s.height(), h);
    let mut t = table(p, &last, given, seats);
    t.from = (h + days(p, d)).next_multiple_of(16);
    (s, h, t)
}
fn here(last: &Table, g: u8, n: u64) -> State {
    State { here: vec![Here { table: last.hash(), sig: sign(&[g], n, &last.here())[0] }], ..State::default() }
}

#[test]
fn nine_votes_pass_the_absent_ones_on_after_fourteen_days_but_never_a_holder_who_is_there() {
    let p = params();
    // Groups 6, 7 and 8 gone: ten votes left. Groups 9, 10 and 11 to take their seats.
    let seats = [(1, 2), (2, 2), (3, 2), (4, 2), (5, 2), (9, 2), (10, 2), (11, 2)];
    let (s, h, t) = silent(&p, 8, 14, 8, &seats);
    let last = s.last(&p);
    let how = How::PassOn(h);
    let by = |gs: &[u8], how| next(signed(&t, gs, how));
    assert_eq!(merge(&p, &s, &by(&[1, 2, 3, 4, 5], How::Usual)).tables.len(), 8, "as a usual table: too few");
    assert_eq!(merge(&p, &s, &by(&[1, 2, 3, 4], how)).tables.len(), 8, "eight votes");
    let (_, _, early) = silent(&p, 8, 13, 8, &seats);
    assert_eq!(merge(&p, &s, &next(signed(&early, &[1, 2, 3, 4, 5], how))).tables.len(), 8, "thirteen days");
    // One of the absent says it is there, from anywhere: it cannot be left out — nor can it hold the others up.
    let answered = merge(&p, &s, &here(&last, 7, last.n));
    assert_eq!(answered.here.len(), 1);
    assert_eq!(check(&p, &answered), Ok(()));
    assert_eq!(merge(&p, &answered, &by(&[1, 2, 3, 4, 5], how)).tables.len(), 8, "answered");
    let mut with = table(&p, &last, 8, &[(1, 2), (2, 2), (3, 2), (4, 2), (5, 2), (7, 2), (10, 2), (11, 2)]);
    with.from = t.from;
    assert_eq!(merge(&p, &answered, &next(signed(&with, &[1, 2, 3, 4, 5], how))).last(&p), with);
    // Nobody answers, or only a stranger.
    let done = merge(&p, &merge(&p, &s, &here(&last, 30, last.n)), &by(&[1, 2, 3, 4, 5], how));
    assert_eq!(done.last(&p), t);
    assert_eq!(check(&p, &done), Ok(()));
    assert_eq!(wire::decode(&wire::encode(&done)), Some(done.clone()));
    assert_eq!(merge(&p, &done, &open(step(&p, &t, t.from + 16, 9, &[1, 2, 3, 9, 10, 11]))).height(), t.from + 16);
}

#[test]
fn a_seed_gone_for_good_after_five_groups_does_not_stop_the_clock() {
    let p = params();
    let six: Vec<(u8, u8)> = (1..=6).map(|g| (g, 2)).collect();
    let (s, h, t) = silent(&p, 5, 14, 6, &six);
    assert_eq!(merge(&p, &s, &next(signed(&t, &[1, 2, 3, 4, 5], How::PassOn(h)))).last(&p), t);
    // With four groups (eight votes) it waits for the seed.
    let (s, h, t) = silent(&p, 4, 14, 6, &six);
    assert_eq!(merge(&p, &s, &next(signed(&t, &[1, 2, 3, 4], How::PassOn(h)))).tables.len(), 4);
}

/// Two groups left (1 and 2) of eight, and the seed stepping in with ten votes.
fn lent(p: &Params, d: u64) -> (State, u64, Table) {
    let (s, h, mut t) = silent(p, 8, d, 8, &[(1, 2), (2, 2), (SEED, 10)]);
    t.loan = s.last(p).n + 1;
    (s, h, t)
}
/// The table after `before` with votes still lent.
fn still(p: &Params, before: &Table, seats: &[(u8, u8)]) -> Table {
    Table { loan: before.loan, ..table(p, before, 8, seats) }
}
/// Signed by the seed's reserve key and `gs`.
fn stepped(t: &Table, gs: &[u8], since: u64) -> State {
    let mut x = signed(t, gs, How::StepIn(since));
    x.sigs.extend(sign(&[RESERVE], 0, &message(t, How::StepIn(since))));
    x.sigs.sort();
    next(x)
}

#[test]
fn the_seed_steps_in_only_after_thirty_days_of_silence_with_two_groups_and_never_alone() {
    let p = params();
    let (s, h, t) = lent(&p, 30);
    for (what, x) in [
        ("the reserve key alone", stepped(&t, &[], h)),
        ("one group with it", stepped(&t, &[1], h)),
        ("two strangers", stepped(&t, &[30, 31], h)),
        ("the groups without it", next(signed(&t, &[1, 2], How::StepIn(h)))),
        ("twenty-nine days", stepped(&lent(&p, 29).2, &[1, 2], h)),
        ("a last step that was not the last", stepped(&t, &[1, 2], h - 16)),
        ("without a word that votes are lent", stepped(&Table { loan: 0, ..t.clone() }, &[1, 2], h)),
        ("eleven votes for the seed", stepped(&still(&p, &Table { from: t.from - p.term as u64, loan: t.loan, ..s.last(&p) }, &[(1, 2), (2, 2), (SEED, 11)]), &[1, 2], h)),
    ] {
        assert_eq!(merge(&p, &s, &x).tables.len(), 8, "{what}");
    }
    let s = merge(&p, &s, &stepped(&t, &[1, 2], h));
    assert_eq!(s.last(&p), t);
    assert_eq!(check(&p, &s), Ok(()));
    let at = |gs: &[u8], h: u64| merge(&p, &s, &open(step(&p, &t, h, gs[0], gs))).height();
    assert_eq!(at(&[SEED], t.from + 16), h, "never alone");
    assert_eq!(at(&[SEED, 1], t.from + 16), t.from + 16);
    assert_eq!(at(&[SEED, 1], t.from + 2 * p.term as u64), h, "two terms at most");
}

#[test]
fn a_stolen_reserve_key_does_nothing_while_the_network_lives() {
    let p = params();
    let (s, h, t) = lent(&p, 30);
    // The thief has two dishonest groups too, and writes the whole step-in at once — steps under it and a table after.
    let mut forged = merge(&p, &s, &stepped(&t, &[1, 2], h));
    forged = merge(&p, &forged, &open(step(&p, &t, t.from + 16, SEED, &[SEED, 1])));
    let after = still(&p, &t, &[(1, 2), (2, 2), (SEED, 10)]);
    forged = merge(&p, &forged, &next(signed(&after, &[SEED, 1], How::Usual)));
    assert_eq!((forged.tables.len(), forged.height()), (10, t.from + 16));
    // One minute of the living network: whoever meets both, in either order, is back with it.
    let living = merge(&p, &s, &open(step(&p, &s.last(&p), h + 16, 3, &[3, 4, 5, 6, 7, 8])));
    for got in [merge(&p, &living, &forged), merge(&p, &forged, &living)] {
        assert_eq!((got.tables.len(), got.height()), (8, h + 16));
        assert_eq!(check(&p, &got), Ok(()));
    }
}

#[test]
fn what_is_lent_goes_back_by_itself_and_whoever_returns_is_seated() {
    let p = params();
    let (s, h, t) = lent(&p, 30);
    let old = s.last(&p);
    let s = merge(&p, &s, &stepped(&t, &[1, 2], h));
    // Group 5 is back, with the key it held before: the seed and group 1 cannot go on without it.
    let back = merge(&p, &s, &here(&t, 5, old.n));
    assert_eq!(back.here.len(), 1);
    let by = |t: &Table, gs: &[u8]| next(signed(t, gs, How::Usual));
    assert_eq!(merge(&p, &back, &by(&still(&p, &t, &[(1, 2), (2, 2), (SEED, 10)]), &[SEED, 1])).tables.len(), 9);
    let three = still(&p, &t, &[(1, 2), (2, 2), (5, 2), (SEED, 9)]);
    let s = merge(&p, &back, &by(&three, &[SEED, 1]));
    assert_eq!(s.last(&p), three);
    // Never more than it had; and with six groups back, nothing.
    let grown = still(&p, &three, &[(1, 2), (2, 2), (SEED, 10)]);
    assert_eq!(merge(&p, &s, &by(&grown, &[SEED, 1])).tables.len(), 10, "grown");
    let six: Vec<(u8, u8)> = (1..=6).map(|g| (g, 2)).collect();
    let kept = still(&p, &three, &[six.clone(), vec![(SEED, 4)]].concat());
    assert_eq!(merge(&p, &s, &by(&kept, &[SEED, 1])).tables.len(), 10, "beside six groups");
    let free = table(&p, &three, 8, &six);
    let s = merge(&p, &s, &by(&free, &[SEED, 1]));
    assert_eq!(s.last(&p), free);
    assert_eq!(check(&p, &s), Ok(()));
    let again = still(&p, &Table { loan: t.loan, ..free.clone() }, &[(1, 2), (2, 2), (SEED, 10)]);
    assert_eq!(merge(&p, &s, &by(&again, &[1, 2, 3, 4, 5, 6])).tables.len(), 11, "lent again without a silence");
}

#[test]
fn another_past_signed_later_does_not_replace_the_one_held() {
    let p = params();
    let s = handed(&p, 8);
    // The seed's first key, kept or stolen: it signs another first table.
    let other = table(&p, &p.first(), 1, &[(50, 2), (SEED, 14)]);
    let forged = merge(&p, &State::default(), &next(signed(&other, &[SEED], How::Usual)));
    assert_eq!(check(&p, &forged), Ok(()), "why a holder deletes each key after its table");
    assert_eq!(merge(&p, &s, &forged).tables, s.tables);
}

#[test]
fn a_flood_of_proposals_takes_no_room() {
    let p = params();
    let s = handed(&p, 8);
    let last = s.last(&p);
    let good = signed(&table(&p, &last, 8, &after(8)), &[2, 3, 4, 5], How::Usual);
    let mut held = merge(&p, &s, &next(good.clone()));
    for i in 0..40u64 {
        let mut t = table(&p, &last, 8, &after(8));
        t.from += 16 * (i + 1);
        held = merge(&p, &held, &next(signed(&t, &[1], How::Usual)));
        held = merge(&p, &held, &open(step(&p, &last, last.from + 16 * (i + 1), 1, &[1])));
        held = merge(&p, &held, &next(signed(&t, &[40], How::Usual)));
    }
    assert!(held.next.len() <= 2 && held.open.len() == 1, "{} {}", held.next.len(), held.open.len());
    assert!(held.next.contains(&good));
    assert_eq!(check(&p, &held), Ok(()));
}

/// What a year of daily tables costs a copy.
#[test]
#[ignore]
fn a_year() {
    let p = params();
    let mut s = handed(&p, 8);
    for _ in 0..357 {
        let t = table(&p, &s.last(&p), 8, &after(8));
        s.tables.push(signed(&t, &[1, 2, 3, 4, 5, 6], How::Usual));
    }
    let at = std::time::Instant::now();
    assert_eq!(check(&p, &s), Ok(()));
    println!("365 tables: {} bytes, checked in {:?}", wire::encode(&s).len(), at.elapsed());
}

/// THE OUTPUTS LOG: what the clock let go of is still there, taken only as its votes signed it, at any time, by anyone.
#[test]
fn the_log_keeps_every_step_and_takes_none_that_was_not_signed() {
    use log::{Log, Params as LP};
    let p = params();
    let (mut c, mut l) = (State::default(), Log::default());
    let lp = LP { clock: [9; 32], index: 0 };
    let first = p.first();
    let all: Vec<Step> = (1..=70).map(|i| step(&p, &first, 16 * i, SEED, &[SEED])).collect();
    for x in &all {
        c = merge(&p, &c, &open(x.clone()));
        l = log::merge(&lp, &l, &log::record(&lp, &c), &c);
    }
    assert_eq!((c.steps.len(), l.steps.len()), (8, 64), "the clock keeps 8; the log its whole span");
    assert_eq!(log::check(&lp, &l, &c), Ok(()));
    assert_eq!(Log::decode(&l.encode()), Some(l.clone()));
    // The same outputs as the clock's, for any height; none where no step was.
    assert_eq!((l.out(1024), l.out(1025), c.out(1025).is_some()), (c.out(1024), None, true));
    assert!(l.out(1).is_some() && l.out(1) != l.out(2) && c.out(1).is_none());
    assert_eq!((LP::of([9; 32], 1024).index, LP::of([9; 32], 1025).index, LP::of([9; 32], 0).index), (0, 1, 0));
    // Filled late, in any order: the same.
    let late = log::merge(&lp, &Log::default(), &Log { beat: 16, steps: all.iter().rev().cloned().collect() }, &c);
    assert_eq!(late, l);
    // Signed by a stranger, of another span, off the beat, under a table not there: not taken, and no first copy holds it.
    let bad = |f: &dyn Fn(&mut Step)| {
        let mut x = all[4].clone();
        f(&mut x);
        x.sigs = sign(&[SEED], 0, &x.message());
        x
    };
    let mut stranger = all[4].clone();
    stranger.sigs = sign(&[7], 0, &stranger.message());
    for x in [stranger, bad(&|x| x.h = 1040), bad(&|x| x.h = 81), bad(&|x| x.n = 1)] {
        let g = Log { beat: 16, steps: vec![x] };
        assert!(log::check(&lp, &g, &c).is_err());
        assert_eq!(log::merge(&lp, &Log::default(), &g, &c).steps, vec![]);
    }
    assert!(log::check(&lp, &Log { beat: 8, ..l.clone() }, &c).is_err(), "another beat");
    // Two its votes signed at one height: the same one stands wherever they meet.
    let two = Log { beat: 16, steps: vec![bad(&|x| x.reveal = [1; 32])] };
    let one = Log { beat: 16, steps: vec![all[4].clone()] };
    assert_eq!(log::merge(&lp, &one, &two, &c), log::merge(&lp, &two, &one, &c));
    assert!(log::news(&one, &two) != log::news(&two, &one) && !log::news(&l, &one));
}

/// THE STATEMENT a table goes by only gets newer, and stays while votes are lent.
#[test]
fn a_table_never_goes_back_to_an_older_statement() {
    let p = params();
    let a = Table { trust: (7, [1; 32]), ..table(&p, &p.first(), 1, &[(1, 2), (SEED, 14)]) };
    let ok = |t: &Table, before: &Table, how: How| t.follows(&p, before, how).is_ok();
    assert!(ok(&a, &p.first(), How::Usual));
    let b = table(&p, &a, 2, &[(1, 2), (2, 2), (SEED, 12)]);
    for (trust, may) in [((7, [1; 32]), true), ((8, [2; 32]), true), ((7, [2; 32]), false), ((6, [2; 32]), false), ((0, [0; 32]), false)] {
        assert_eq!(ok(&Table { trust, ..b.clone() }, &a, How::Usual), may, "{trust:?}");
    }
    let (_, _, lent) = lent(&p, 30);
    let still = still(&p, &lent, &[(1, 2), (2, 2), (SEED, 10)]);
    assert!(ok(&still, &lent, How::Usual));
    assert!(!ok(&Table { trust: (9, [3; 32]), ..still }, &lent, How::Usual));
}
