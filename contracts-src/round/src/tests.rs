use super::*;
use craftworks_clock_contract::{Seat, Table};
use craftworks_token_contract::{Auth, Tok};
use ed25519_dalek::{Signer, SigningKey};

const PERIOD: u64 = round::PERIOD as u64;
const START: u64 = 3 * PERIOD;

fn holder(i: u8) -> SigningKey {
    SigningKey::from_bytes(&[200 + i; 32])
}
/// Two tables: the seed's alone (16 votes), then, from START, 8 holders of 2.
fn clock() -> Clock {
    let seat = |i: u8, votes| Seat { group: [i; 32], key: [i; 32], by: holder(i).verifying_key().to_bytes(), votes, tip: [0; 32] };
    let t = |n, from, seats| Table { n, from, prev: [0; 32], given: 0, loan: 0, reserve: [0; 32], trust: (0, [0; 32]), seats };
    let later = craftworks_clock_contract::Signed { table: t(1, START, (0..8).map(|i| seat(i, 2)).collect()), how: craftworks_clock_contract::How::Usual, sigs: vec![] };
    Clock { beat: 16, first: Some(t(0, 0, vec![seat(20, 16)])), tables: vec![later], ..Default::default() }
}
fn params() -> Params {
    Params { code: [1; 32], token: Tok { definition: [2; 32], item: [0; 32] }, token_code: [3; 32], clock: [4; 32], idlog: [5; 32], notes: [6; 32], share: [7; 32], unit: 1000, len: round::PERIOD, noted: round::NOTED, people: round::PEOPLE, period: 3, n: 0 }
}
fn sign(who: std::ops::Range<u8>, chain: &[u8; 32], seq: u64, entry: &[u8; 32], at: u64) -> Vec<Sig> {
    who.map(|i| {
        let k = holder(i);
        Sig { key: k.verifying_key().to_bytes(), at, sig: k.sign(&WitnessSig::message(chain, seq, entry, at)).to_bytes() }
    })
    .collect()
}
fn deposit_as(p: &Params, i: u8, stamp: u64, amount: u128, until: u64) -> Deposit {
    let body = Body::Escrow { program: p.id(), terms: round::terms(&[i; 32], &note::key(&[i; 32]).1), amount, until };
    let entry = Entry { seq: 4, prev: [0; 32], nonce: [i; 16], stamp, body, balance: 0, auth: Auth::Sig([0; 64]) };
    let sigs = sign(0..6, &p.chain(&[i; 32]).id(), 4, &entry.hash(), stamp + 1);
    Deposit { owner: [i; 32], entry, sigs }
}
fn deposit(p: &Params, i: u8) -> Deposit {
    deposit_as(p, i, START + i as u64, p.unit, 0)
}
fn one(d: Deposit) -> State {
    State { deposits: vec![d], ..Default::default() }
}
fn ringed(p: &Params, s: &State, t: u32, at: u64) -> State {
    State { ring: Some(Seal { t, sigs: sign(0..6, &ring_place(&p.id()), t as u64, &ring_entry(&s.deposits), at) }), tally: None, ..s.clone() }
}
fn tallied(p: &Params, s: &State, lines: Vec<(Did, u32)>, t: u32, at: u64) -> State {
    let h = section(p, &s.deposits, Some(&lines)).hash();
    State { tally: Some((lines, Seal { t, sigs: sign(0..6, &verdict_place(&p.id()), t as u64, &h, at) })), ..s.clone() }
}

#[test]
fn a_round_takes_only_accepted_deposits_of_its_own() {
    let (p, c) = (params(), clock());
    let no = State::default();
    let good = deposit(&p, 1);
    assert!(merge(&p, &no, &one(good.clone()), &c).is_ok());
    let bad = |d: Deposit| merge(&p, &no, &one(d), &c).unwrap_err();
    // Made up: nobody signed, too few did, or its entry is not the one signed.
    assert_eq!(bad(Deposit { sigs: vec![], ..good.clone() }), "without the votes it needs");
    assert_eq!(bad(Deposit { sigs: good.sigs[..5].to_vec(), ..good.clone() }), "without the votes it needs");
    let mut d = good.clone();
    d.entry.nonce = [9; 16];
    assert_eq!(bad(d), "a signature that does not hold");
    assert_eq!(bad(Deposit { sigs: [&good.sigs[..5], &good.sigs[..1]].concat(), ..good.clone() }), "signed twice, too early, or under two tables");
    // Who held every vote once signs nothing of now, at its own time or at today's.
    let (chain, h) = (p.chain(&[1; 32]).id(), good.entry.hash());
    assert_eq!(bad(Deposit { sigs: sign(20..21, &chain, 4, &h, START - 1), ..good.clone() }), "signed twice, too early, or under two tables");
    assert_eq!(bad(Deposit { sigs: sign(20..21, &chain, 4, &h, START + 2), ..good.clone() }), "signed by who holds no vote");
    // Another amount, another period, another round, one to be taken back at once.
    assert_eq!(bad(deposit_as(&p, 1, START + 1, 999, 0)), "an escrow to another round, or not of its amount");
    assert_eq!(bad(deposit_as(&p, 1, START + PERIOD, 1000, 0)), "a deposit of another period");
    assert_eq!(bad(deposit(&Params { n: 1, ..p }, 1)), "an escrow to another round, or not of its amount");
    assert_eq!(bad(deposit_as(&p, 1, START + 1, 1000, START + 100)), "a deposit its owner may take back too soon");
}

#[test]
fn copies_agree_in_every_order_and_what_is_signed_stands() {
    let (p, c) = (params(), clock());
    let all: Vec<State> = (1..=5).map(|i| one(deposit(&p, i))).collect();
    let fold = |it: &[&State]| it.iter().fold(State::default(), |h, g| merge(&p, &h, g, &c).unwrap());
    let open = fold(&all.iter().collect::<Vec<_>>());
    assert_eq!(open, fold(&all.iter().rev().collect::<Vec<_>>()));
    assert_eq!(open.deposits.len(), 5);
    assert!(open.holds(&p, &c).is_ok());
    assert_eq!(State::decode(&p, &open.encode(&p)).as_ref(), Some(&open));
    // A ring of four of them (the fifth came late), a ring of five at the next try: the first try stands on every copy.
    let four = State { deposits: open.deposits[..4].to_vec(), ..Default::default() };
    let (r0, r1) = (ringed(&p, &four, 0, START + 50), ringed(&p, &open, 1, START + 90));
    let t0 = tallied(&p, &r0, vec![([50; 32], 30), ([51; 32], 4)], 0, START + 100);
    let t1 = tallied(&p, &r0, vec![([50; 32], 31)], 1, START + 100);
    let many = [&open, &r0, &r1, &t0, &t1, &all[4]];
    let a = fold(&many);
    assert_eq!(a, t0);
    for k in 1..6 {
        let turned: Vec<&State> = (0..6).map(|i| many[(i * 5 + k) % 6]).collect();
        assert_eq!(fold(&turned), t0);
    }
    assert!(a.holds(&p, &c).is_ok());
    // What a lagging copy is sent brings it level, and one that is level is sent nothing.
    let sent = State::read_body(&t0.delta(&p, &four.summary(&p))).unwrap();
    assert_eq!(merge(&p, &four, &sent, &c).unwrap(), t0);
    assert!(t0.delta(&p, &t0.summary(&p)).is_empty());
    let sent = State::read_body(&open.delta(&p, &four.summary(&p))).unwrap();
    assert_eq!(sent.deposits.len(), 1);
    // Past the most a ring holds, the earliest stand.
    let full = (0..=128u8).rev().fold(State::default(), |h, i| merge(&p, &h, &one(deposit(&p, i)), &c).unwrap());
    assert_eq!((full.deposits.len(), full.deposits[127].owner), (128, [127; 32]));
}

#[test]
fn the_votes_close_and_pay_it_and_no_more_than_was_put_in() {
    let (p, c) = (params(), clock());
    let s = State { deposits: (1..=4).map(|i| deposit(&p, i)).collect(), ..Default::default() };
    assert!(!ready(&p, &s.deposits, START + 100) && ready(&p, &s.deposits, START + PERIOD) && !ready(&p, &s.deposits[..1], u64::MAX));
    let r = ringed(&p, &s, 0, START + 50);
    let bad = |g: &State| merge(&p, &s, g, &c).unwrap_err();
    // A ring signed over others, or before its last deposit; a tally before a ring, of too much, or not the one signed.
    let mut other = r.clone();
    other.deposits.pop();
    assert_eq!(bad(&other), "a signature that does not hold");
    assert_eq!(bad(&ringed(&p, &s, 0, START + 3)), "signed twice, too early, or under two tables");
    assert_eq!(bad(&tallied(&p, &r, vec![([50; 32], 37)], 0, START + 60)), "more notes than its deposits have");
    assert_eq!(bad(&tallied(&p, &r, vec![([50; 32], 30)], 0, START + 49)), "signed twice, too early, or under two tables");
    let mut t = tallied(&p, &r, vec![([50; 32], 30), ([51; 32], 4)], 0, START + 60);
    t.tally.as_mut().unwrap().0[1].1 = 5;
    assert_eq!(bad(&t), "a signature that does not hold");
    // Of 4,000: 3,000 and 400 to the receivers, all the rest Craftworks'; nothing is said of who paid whom.
    let t = tallied(&p, &r, vec![([50; 32], 30), ([51; 32], 4)], 0, START + 60);
    let sec = merge(&p, &s, &t, &c).unwrap().section(&p);
    sec.holds().unwrap();
    assert_eq!(sec.pay(&pay_key(&[50; 32])), Some((p.token, [50; 32], 3000)));
    assert_eq!(sec.pay(&pay_key(&[51; 32])), Some((p.token, [51; 32], 400)));
    assert_eq!(sec.pay(&SHARE_KEY), Some((p.token, p.share, 600)));
    assert!(sec.refunds.iter().all(|x| x.1 == 0) && sec.refunds.len() == 4);
    // The section of an open round decides nothing.
    assert!(r.section(&p).refunds.is_empty() && r.section(&p).pays.is_empty());
}

#[test]
fn the_tally_is_what_the_lists_say() {
    let p = params();
    let s: Vec<Deposit> = (1..=4).map(|i| deposit(&p, i)).collect();
    let (ls, keys) = (lists(&p, &s), keys(&s));
    let written = |l: &note::Params, who: &[u8]| {
        let ring = note::Ring::new(l, &keys).unwrap();
        let mut st = note::State { ring: keys.clone(), notes: vec![] };
        for i in who {
            let n = note::Note::make(l, &ring, &[*i; 32], &[50 + i % 2; 32], &[0; 32]).unwrap();
            st.merge(l, &ring, &[n]).unwrap();
        }
        st
    };
    let (a, b) = (written(&ls[0], &[1, 2, 3]), written(&ls[8], &[4]));
    let read = |l: &note::Params| if l.list == 0 { Some(a.clone()) } else { (l.list == 8).then(|| b.clone()) };
    assert_eq!(tally(&p, &s, &read), vec![([50; 32], 2), ([51; 32], 2)]);
    // A list that is not what its name says counts for nothing.
    let read = |l: &note::Params| (l.list == 1).then(|| a.clone());
    assert_eq!(tally(&p, &s, &read), vec![]);
}
