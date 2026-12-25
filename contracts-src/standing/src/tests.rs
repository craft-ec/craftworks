use super::*;
use craftworks_standing::record::{Epoch, State};
use craftworks_standing::{place, sampled, seal, Answer, Attest, Bind, Holdings, EPOCH};
use ed25519_dalek::{Signer, SigningKey};
use std::net::SocketAddr;

const P: &str = "5cCFQqQwLPNKX4zwK";

fn key(n: u8) -> SigningKey {
    SigningKey::from_bytes(&[n; 32])
}
fn id(n: u32) -> [u8; 32] {
    *blake3::hash(&n.to_le_bytes()).as_bytes()
}

/// A REAL clock run to `top` by its seed (keeping 40 steps), and its outputs logs as anyone fills them.
fn clock(top: u64) -> (C::State, Vec<C::log::Log>) {
    let k = key(3);
    let vk = k.verifying_key().to_bytes();
    let seed = C::Seat { group: [1; 32], key: vk, by: [2; 32], votes: 16, tip: C::link(&[4; 32], 0) };
    let p = C::Params { start_ms: 0, slot_ms: 5_000, beat: 16, term: 16_384, keep: 40, seed, reserve: [5; 32] };
    let mut s = C::State::default();
    let mut logs = vec![C::log::Log::default(); (top / C::log::SPAN + 1) as usize];
    for h in (16..=top).step_by(16) {
        let mut x = C::Step { h, n: 0, by: vk, reveal: C::link(&[4; 32], C::Step::link_at(&p, 0, h)), sigs: vec![] };
        x.sigs = vec![C::Sig { key: vk, sig: k.sign(&x.message()).to_bytes() }];
        s = C::merge(&p, &s, &C::State { open: vec![x], ..Default::default() });
        assert_eq!(s.height(), h);
        if h % 512 != 0 && h != top {
            continue;
        }
        for (i, l) in logs.iter_mut().enumerate() {
            let lp = C::log::Params { clock: [9; 32], index: i as u64 };
            *l = C::log::merge(&lp, l, &C::log::record(&lp, &s), &s);
        }
    }
    (s, logs)
}

/// Peer P placed by three attesters, key 7 bound, holdings over 40 contracts, an answer at each height of epoch 2
/// sampled for it (by the REAL clock's outputs).
fn record(out: &dyn Fn(u64) -> [u8; 32], upto: u64) -> State {
    let e = 2;
    let addr: SocketAddr = "86.38.75.1:1".parse().unwrap();
    let ring = craftworks_standing::ring_of_addr(&addr);
    let at = |n: u64| ring.wrapping_add(if n.is_multiple_of(2) { u64::MAX / 4 } else { (u64::MAX / 4).wrapping_neg() });
    let attests: Vec<Attest> = (1..=3u8).map(|n| Attest::new(&key(n), P, &addr, at(n as u64), e)).collect();
    let k = key(7);
    let binds = vec![Bind::new(&k, P, e)];
    let (_, arc_) = place(P, e, &attests, &[k.verifying_key().to_bytes()], 3).unwrap();
    let hosted: Vec<([u8; 32], u64)> = (0..40).map(|n| (id(n), 1000)).collect();
    let (h, ids) = Holdings::new(&k, P, e, &hosted, arc_);
    let kb = k.verifying_key().to_bytes();
    let replica = |i: &[u8; 32]| Some(seal(&kb, i, i));
    let answers: Vec<Answer> = (e * EPOCH..=upto).filter(|x| sampled(*x, &out(*x), P)).filter_map(|x| Answer::new(&k, &h, &ids, x, &out(x), &replica)).collect();
    State { epochs: vec![Epoch { epoch: e, attests, binds, holdings: vec![h], answers }] }
}

#[test]
fn a_standing_record_is_checked_against_the_clock_and_its_outputs_log() {
    let top = 2 * EPOCH + 992;
    let (c, logs) = clock(top);
    let truth = |h: u64| c.out(h).or_else(|| logs[C::log::Params::of([9; 32], h).index as usize].out(h)).unwrap();
    let s = record(&truth, top - 5);
    let first = s.epochs[0].answers.iter().map(|a| a.height).min().unwrap();
    let oldest = c.steps.first().unwrap().h;
    assert!(first < oldest, "THE SETUP: an answer older than the clock keeps ({first} < {oldest})");
    let p = Params { clock_code: [8; 32], clock: [9; 32], peer: P.into() };
    assert_eq!(Params::decode(&p.encode()), Some(p.clone()));
    let logs_of = |h: u64| logs.get(C::log::Params::of([9; 32], h).index as usize).cloned();
    assert_eq!(check(&p, &s, Some(&c), &logs_of), Ok(()));
    // Only recent answers: checked from the clock alone, with no log at all.
    let mut recent = s.clone();
    recent.epochs[0].answers.retain(|a| a.height >= oldest);
    assert!(!recent.epochs[0].answers.is_empty(), "THE SETUP: answers the clock still keeps");
    assert_eq!(check(&p, &recent, Some(&c), &|_| None), Ok(()));
    // Without the log: its oldest answers cannot be checked.
    assert_eq!(check(&p, &s, Some(&c), &|_| None), Err("an answer outside the clock's window"));
    // A log that says another output: the answer does not hold.
    let lying = |h: u64| logs_of(h).map(|mut l| {
        for x in &mut l.steps {
            x.reveal = [7; 32];
        }
        l
    });
    assert!(check(&p, &s, Some(&c), &lying).is_err());
    // What a check reads: the clock, and the log of every answered span.
    let w = wanted(&p, &s);
    assert_eq!(w[0], p.clock);
    assert!(w.contains(&p.log_id(first)));
    assert_eq!(w.iter().filter(|x| **x == p.log_id(first)).count(), 1, "each log once");
    // Another peer's contract: its record does not hold there.
    let q = Params { peer: "another".into(), ..p.clone() };
    assert!(check(&q, &s, Some(&c), &logs_of).is_err());
}
