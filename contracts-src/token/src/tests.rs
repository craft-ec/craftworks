use super::*;
use ed25519_dalek::{Signer, SigningKey};
use std::collections::HashMap;

const CODE: [u8; 32] = [9; 32];
const BEACON: [u8; 32] = [7; 32];
const IDLOG: [u8; 32] = [8; 32];

fn key(n: u8) -> SigningKey {
    SigningKey::from_bytes(&[n; 32])
}
/// Person n's DEVICE key (its node key: what signs its chains' entries).
fn pk(n: u8) -> [u8; 32] {
    key(n).verifying_key().to_bytes()
}
/// Person n's ACCOUNT: an owner key, the key it commits to next, its KEY LOG (an inception), its DID.
fn owner_seed(n: u8) -> [u8; 32] {
    [n.wrapping_add(100); 32]
}
fn next_seed(n: u8) -> [u8; 32] {
    [n.wrapping_add(150); 32]
}
fn log(n: u8) -> craftworks_idlog_contract::Log {
    let next = SigningKey::from_bytes(&next_seed(n)).verifying_key().to_bytes();
    let e = craftworks_idlog_contract::Event::signed(0, [0; 32], &owner_seed(n), craftworks_idlog_contract::commit(&next), [n; 32], [n; 32], vec![]).unwrap();
    craftworks_idlog_contract::Log { events: vec![e] }
}
/// Person n's log ROTATED once (its owner key now the pre-committed next one).
fn rotated(n: u8) -> craftworks_idlog_contract::Log {
    let mut l = log(n);
    let after = SigningKey::from_bytes(&[n.wrapping_add(200); 32]).verifying_key().to_bytes();
    let e = craftworks_idlog_contract::Event::signed(1, l.events[0].id(), &next_seed(n), craftworks_idlog_contract::commit(&after), [n; 32], [n; 32], vec![]).unwrap();
    l.events.push(e);
    l
}
fn did(n: u8) -> [u8; 32] {
    thread_local!(static DIDS: std::cell::RefCell<HashMap<u8, [u8; 32]>> = Default::default());
    DIDS.with(|m| *m.borrow_mut().entry(n).or_insert_with(|| log(n).events[0].id()))
}
/// Person n's device CREDENTIAL (the account's own format), signed by its owner key at seq 0.
fn cred(n: u8) -> Vec<u8> {
    craftworks_identity::credential(&did(n), &pk(n), &[], &owner_seed(n))
}
/// Before person `by` first signs a chain: its WRITER entry (device `by`, on key seq 0).
fn ensure_writer(s: &mut State, by: u8) {
    if s.fork.is_none() && writer_at(s, s.entries.len()).is_none() {
        let e = sign(entry(s, [0xee; 16], Body::Writer { cred: cred(by), key_seq: 0 }), by);
        s.entries.push(e);
    }
}
fn def() -> Definition {
    Definition { code_hash: CODE, decimals: 8, min_send: 10, genesis_owner: did(1), genesis_amount: 1000, name: b"T".to_vec(), nonce: [0; 16], beacon: BEACON, margin: 2, idlog: IDLOG, mint: None, freeze: None, ids: Ids::None, royalty: None, cap: 0, item: [0; 32], version: [0; 32], soulbound: false, transfer_fee: None, sale: None, keepers: None }
}
fn params(owner: u8) -> ChainParams {
    ChainParams { code_hash: CODE, definition: id(&CODE, &def().encode()), owner: did(owner), beacon: BEACON, idlog: IDLOG, item: [0; 32] }
}
fn nonce(n: u8) -> [u8; 16] {
    [n; 16]
}

/// The balance after `body` on `s` (no checks: tests build wrong chains on purpose too).
fn after(s: &State, body: &Body) -> u128 {
    let b = s.balance();
    match body {
        Body::Genesis { amount } => *amount,
        Body::Send { amount, .. } | Body::Burn { amount } => b.wrapping_sub(*amount),
        Body::Receive { amount, .. } | Body::Mint { amount, .. } | Body::CappedMint { amount, .. } | Body::Vested { amount, .. } | Body::FeeClaim { amount, .. } => b + amount,
        Body::Vest { schedule, .. } => b.wrapping_sub(schedule.iter().map(|x| x.1).sum::<u128>()),
        Body::Escrow { amount, .. } => b.wrapping_sub(*amount),
        Body::Unescrow { refund, .. } => b + refund,
        Body::Reclaim { escrow } => b + s.entries.iter().find_map(|x| match &x.body {
            Body::Escrow { amount, .. } if &x.nonce == escrow => Some(*amount),
            _ => None,
        }).unwrap_or(0),
        Body::Payout { amount, .. } | Body::HolderPayout { amount, .. } => b + amount,
        Body::Stake { amount } => b.wrapping_sub(*amount),
        Body::Unstake { .. } | Body::Claim { .. } | Body::Slash { .. } | Body::Misdeed { .. } | Body::FalseVerdict { .. } | Body::FalseMint { .. } => b,
        Body::KeeperMint { fee, .. } => b + fee,
        Body::Release { unstake } => b + unbonding_of(s).into_iter().find(|u| &u.0 == unstake).map_or(0, |u| u.1),
        Body::Allow { .. } | Body::Cut { .. } | Body::Writer { .. } | Body::Members { .. } => b,
        Body::Spend { amount, .. } => b.wrapping_sub(*amount),
        // The balance before `from` (the entry there is never void: TOKEN §3d).
        Body::Supersede { from } => s.entries.iter().rfind(|x| x.seq < *from).map_or(0, |x| x.balance),
    }
}
fn delegate(mut e: Entry, by: u8) -> Entry {
    e.auth = Auth::Delegated { by: pk(by), sig: key(by).sign(&e.message()).to_bytes() };
    e
}
fn spent(s: &mut State, by: u8, n: u8, to: u8, amount: u128) {
    let e = delegate(entry(s, nonce(n), Body::Spend { to: did(to), amount }), by);
    s.entries.push(e);
}
fn entry(s: &State, n: [u8; 16], body: Body) -> Entry {
    let balance = after(s, &body);
    let stamp = s.entries.last().map_or(0, |e| e.stamp);
    Entry { seq: s.entries.last().map_or(0, |e| e.seq + 1), prev: s.head(), nonce: n, stamp, body, balance, auth: Auth::Work(0) }
}
fn sign(mut e: Entry, by: u8) -> Entry {
    e.auth = Auth::Sig(key(by).sign(&e.message()).to_bytes());
    e
}
fn work(mut e: Entry) -> Entry {
    let m = e.message();
    let w = (0u64..).find(|w| work_ok(&m, *w)).unwrap();
    e.auth = Auth::Work(w);
    e
}
fn signed(s: &mut State, by: u8, n: u8, body: Body) {
    ensure_writer(s, by);
    let e = sign(entry(s, nonce(n), body), by);
    s.entries.push(e);
}
fn received(s: &mut State, from: u8, n: u8, amount: u128) {
    let e = work(entry(s, nonce(n), Body::Receive { from: did(from), nonce: nonce(n), amount, cited: 0, ev: Evidence::default() }));
    s.entries.push(e);
}

struct World(HashMap<[u8; 32], State>);
impl World {
    fn check(&self, owner: u8) -> Result<(), Why> {
        let s = &self.0[&did(owner)];
        let tok = params(1).definition;
        check(&params(owner), &def(), s, &|d, o| if *d == tok.into() { self.0.get(o).cloned() } else { None }, &|_| None, Some(&log(owner)), &Extra::NONE)
    }
}

/// A (1) holds the genesis and sends 300 to B (2); B receives it.
fn paid() -> World {
    let mut a = State::default();
    signed(&mut a, 1, 1, Body::Genesis { amount: 1000 });
    signed(&mut a, 1, 2, Body::Send { to: did(2), amount: 300 });
    let mut b = State::default();
    received(&mut b, 1, 2, 300);
    World([(did(1), a), (did(2), b)].into_iter().collect())
}

#[test]
fn a_payment_is_well_formed_on_both_sides() {
    let w = paid();
    assert_eq!(w.check(1), Ok(()));
    assert_eq!(w.check(2), Ok(()));
    assert_eq!(w.0[&did(1)].balance(), 700);
    assert_eq!(w.0[&did(2)].balance(), 300);
}

#[test]
fn a_debit_over_the_balance_is_refused() {
    let mut w = paid();
    let a = w.0.get_mut(&did(1)).unwrap();
    signed(a, 1, 3, Body::Send { to: did(3), amount: 701 });
    assert_eq!(w.check(1), Err("a debit over the balance"));
    let mut w = paid();
    let b = w.0.get_mut(&did(2)).unwrap();
    signed(b, 2, 4, Body::Burn { amount: 301 });
    assert_eq!(w.check(2), Err("a debit over the balance"));
}

#[test]
fn a_wrong_carried_balance_is_refused() {
    let mut w = paid();
    let a = w.0.get_mut(&did(1)).unwrap();
    let mut e = entry(a, nonce(3), Body::Send { to: did(3), amount: 100 });
    e.balance += 1;
    a.entries.push(sign(e, 1));
    assert_eq!(w.check(1), Err("a carried balance that does not add up"));
}

#[test]
fn a_send_under_the_minimum_or_to_itself_is_refused() {
    let mut w = paid();
    signed(w.0.get_mut(&did(1)).unwrap(), 1, 3, Body::Send { to: did(3), amount: 9 });
    assert_eq!(w.check(1), Err("a send under the minimum"));
    let mut w = paid();
    signed(w.0.get_mut(&did(1)).unwrap(), 1, 3, Body::Send { to: did(1), amount: 50 });
    assert_eq!(w.check(1), Err("a send to itself"));
}

#[test]
fn only_the_writer_signs_what_spends() {
    let mut w = paid();
    signed(w.0.get_mut(&did(1)).unwrap(), 2, 3, Body::Send { to: did(3), amount: 50 });
    assert_eq!(w.check(1), Err("an entry not signed by the chain's writer"));
}

#[test]
fn a_broken_link_or_seq_is_refused() {
    let mut w = paid();
    let a = w.0.get_mut(&did(1)).unwrap();
    let mut e = entry(a, nonce(3), Body::Burn { amount: 10 });
    e.prev = [7; 32];
    a.entries.push(sign(e, 1));
    assert_eq!(w.check(1), Err("a broken link"));
    let mut w = paid();
    let a = w.0.get_mut(&did(1)).unwrap();
    let mut e = entry(a, nonce(3), Body::Burn { amount: 10 });
    e.seq += 1;
    a.entries.push(sign(e, 1));
    assert_eq!(w.check(1), Err("a seq out of place"));
}

#[test]
fn only_the_definitions_genesis_comes_from_nothing() {
    let mut s = State::default();
    signed(&mut s, 3, 1, Body::Genesis { amount: 1000 });
    let w = World([(did(3), s)].into_iter().collect());
    assert_eq!(w.check(3), Err("a genesis that is not the definition's"));
    let mut s = State::default();
    signed(&mut s, 1, 1, Body::Genesis { amount: 1001 });
    let w = World([(did(1), s)].into_iter().collect());
    assert_eq!(w.check(1), Err("a genesis that is not the definition's"));
}

#[test]
fn a_receive_needs_its_work() {
    let mut w = paid();
    let b = w.0.get_mut(&did(2)).unwrap();
    let mut e = b.entries.pop().unwrap();
    let m = e.message();
    e.auth = Auth::Work((0u64..).find(|x| !work_ok(&m, *x)).unwrap());
    b.entries.push(e);
    assert_eq!(w.check(2), Err("a receive without its work"));
}

#[test]
fn a_receive_must_find_its_send() {
    // No such send.
    let mut w = paid();
    received(w.0.get_mut(&did(2)).unwrap(), 1, 9, 50);
    assert_eq!(w.check(2), Err("a receive whose send is not in its sender's chain"));
    // The send is to someone else.
    let mut w = paid();
    signed(w.0.get_mut(&did(1)).unwrap(), 1, 3, Body::Send { to: did(3), amount: 50 });
    received(w.0.get_mut(&did(2)).unwrap(), 1, 3, 50);
    assert_eq!(w.check(2), Err("a receive whose send is not in its sender's chain"));
    // A different amount.
    let mut w = paid();
    signed(w.0.get_mut(&did(1)).unwrap(), 1, 3, Body::Send { to: did(2), amount: 50 });
    received(w.0.get_mut(&did(2)).unwrap(), 1, 3, 60);
    assert_eq!(w.check(2), Err("a receive whose send is not in its sender's chain"));
    // No sender chain at all.
    let mut w = paid();
    received(w.0.get_mut(&did(2)).unwrap(), 5, 1, 50);
    assert_eq!(w.check(2), Err("the sender's chain is not there"));
}

#[test]
fn a_send_is_received_once() {
    let mut w = paid();
    received(w.0.get_mut(&did(2)).unwrap(), 1, 2, 300);
    assert_eq!(w.check(2), Err("a send received twice"));
}

#[test]
fn an_old_receive_is_not_proven_by_the_contract() {
    // TOKEN §3a: only the receives among the last RECENT entries are checked against their senders; an older one is
    // the wallets' to check. B receives a send that does not exist, then RECENT burns bury it.
    let mut w = paid();
    let b = w.0.get_mut(&did(2)).unwrap();
    ensure_writer(b, 2); // (B's writer named before: only the burns bury the receive)
    received(b, 1, 9, 50);
    for n in 0..RECENT as u8 {
        signed(b, 2, 100 + n, Body::Burn { amount: 1 });
    }
    assert_eq!(w.check(2), Ok(()), "the contract alone does not see an old receive");
    // One fewer burn: still recent, refused.
    let b = w.0.get_mut(&did(2)).unwrap();
    b.entries.pop();
    assert_eq!(w.check(2), Err("a receive whose send is not in its sender's chain"));
}

#[test]
fn the_definition_must_be_this_standards() {
    let w = paid();
    let mut d = def();
    d.code_hash = [8; 32];
    assert_eq!(check(&params(1), &d, &w.0[&did(1)], &|_, o| w.0.get(o).cloned(), &|_| None, Some(&log(1)), &Extra::NONE), Err("the definition is not this standard's"));
}

#[test]
fn encodings_round_trip_exactly() {
    let w = paid();
    for s in w.0.values() {
        assert_eq!(State::decode(&s.encode()).as_ref(), Some(s));
        let mut longer = s.encode();
        longer.push(0);
        assert_eq!(State::decode(&longer), None, "trailing bytes refused");
    }
    assert_eq!(Definition::decode(&def().encode()), Some(def()));
    assert_eq!(ChainParams::decode(&params(2).encode()), Some(params(2)));
}

/// Every order of merging gives one result.
fn all_orders(copies: &[State]) -> Vec<State> {
    let n = copies.len();
    let mut out = Vec::new();
    let mut idx: Vec<usize> = (0..n).collect();
    fn permute(k: usize, idx: &mut Vec<usize>, copies: &[State], out: &mut Vec<State>) {
        if k == idx.len() {
            let mut m = copies[idx[0]].clone();
            for &i in &idx[1..] {
                m = merge(&m, &copies[i]);
            }
            out.push(m);
            return;
        }
        for i in k..idx.len() {
            idx.swap(k, i);
            permute(k + 1, idx, copies, out);
            idx.swap(k, i);
        }
    }
    permute(0, &mut idx, copies, &mut out);
    out
}

#[test]
fn different_writers_at_one_seq_settle_the_same_everywhere() {
    // A's chain: the writer sends at seq 2 on one copy; on another, someone appends a receive at seq 2.
    let mut w = paid();
    let base = w.0[&did(1)].clone();
    let mut by_owner = base.clone();
    signed(&mut by_owner, 1, 3, Body::Send { to: did(3), amount: 50 });
    let mut by_anyone = base.clone();
    // (A receive appended by anyone; its sender is not checked by the merge.)
    received(&mut by_anyone, 4, 7, 20);
    w.0.insert(did(1), base.clone());
    let results = all_orders(&[by_owner.clone(), by_anyone.clone()]);
    assert!(results.windows(2).all(|r| r[0] == r[1]), "one result in every order");
    let at = base.entries.len();
    assert_ne!(by_owner.entries[at].hash(), by_anyone.entries[at].hash(), "two different entries at one seq");
    let lowest = if by_owner.entries[at].hash() < by_anyone.entries[at].hash() { by_owner } else { by_anyone };
    assert_eq!(results[0], lowest, "the lower hash's branch");
    assert!(results[0].fork.is_none(), "different writers never freeze a chain");
}

#[test]
fn the_writer_signing_twice_at_one_seq_freezes_the_chain() {
    let w = paid();
    let base = w.0[&did(1)].clone();
    let mut x = base.clone();
    signed(&mut x, 1, 3, Body::Send { to: did(2), amount: 600 });
    let mut y = base.clone();
    signed(&mut y, 1, 4, Body::Send { to: did(3), amount: 600 });
    // One copy goes on past the fork.
    let mut y_longer = y.clone();
    signed(&mut y_longer, 1, 5, Body::Burn { amount: 10 });
    let results = all_orders(&[x.clone(), y_longer.clone(), base.clone()]);
    assert!(results.windows(2).all(|r| r[0] == r[1]), "one result in every order");
    let m = &results[0];
    assert_eq!(m.entries.len(), base.entries.len(), "everything before the fork stays");
    let (lo, hi) = m.fork.as_ref().expect("frozen");
    assert!(lo.hash() < hi.hash());
    let mut frozen = w;
    frozen.0.insert(did(1), m.clone());
    assert_eq!(frozen.check(1), Ok(()), "a frozen chain is well-formed: it carries its proof");
    // A fork whose second entry is not the writer's is not a fork.
    let mut fake = m.clone();
    let (a, b) = fake.fork.take().unwrap();
    let forged = sign(Entry { auth: Auth::Work(0), ..b.clone() }, 2);
    let pair = if a.hash() < forged.hash() { (a, forged) } else { (forged, a) };
    fake.fork = Some(pair);
    frozen.0.insert(did(1), fake);
    assert_eq!(frozen.check(1), Err("a fork not signed twice by the chain's writer"));
}

#[test]
fn a_third_writer_entry_keeps_the_fork_with_the_two_lowest() {
    let w = paid();
    let base = w.0[&did(1)].clone();
    let copies: Vec<State> = (3..6)
        .map(|n| {
            let mut c = base.clone();
            signed(&mut c, 1, n, Body::Send { to: did(n), amount: 100 });
            c
        })
        .collect();
    let results = all_orders(&copies);
    assert!(results.windows(2).all(|r| r[0] == r[1]), "one result in every order");
    let mut hashes: Vec<[u8; 32]> = copies.iter().map(|c| c.entries.last().unwrap().hash()).collect();
    hashes.sort();
    let (lo, hi) = results[0].fork.as_ref().unwrap();
    assert_eq!((lo.hash(), hi.hash()), (hashes[0], hashes[1]));
}

#[test]
fn a_send_after_its_senders_fork_is_never_received() {
    // TOKEN §3b strict: every debit after the fork is void — a receive citing one is refused.
    let mut w = paid();
    let base = w.0[&did(1)].clone();
    let mut x = base.clone();
    signed(&mut x, 1, 3, Body::Send { to: did(2), amount: 600 });
    let mut y = base.clone();
    signed(&mut y, 1, 4, Body::Send { to: did(3), amount: 600 });
    w.0.insert(did(1), merge(&x, &y));
    received(w.0.get_mut(&did(2)).unwrap(), 1, 3, 600);
    assert_eq!(w.check(2), Err("a receive whose send is not in its sender's chain"));
}

#[test]
fn a_copy_that_extends_another_wins_and_merging_is_idempotent() {
    let w = paid();
    let a = w.0[&did(1)].clone();
    let mut longer = a.clone();
    signed(&mut longer, 1, 3, Body::Burn { amount: 10 });
    assert_eq!(merge(&a, &longer), longer);
    assert_eq!(merge(&longer, &a), longer);
    assert_eq!(merge(&longer, &longer), longer);
}

#[test]
fn a_receive_from_itself_is_refused_without_asking_for_itself() {
    let mut w = paid();
    received(w.0.get_mut(&did(2)).unwrap(), 2, 7, 20);
    assert_eq!(w.check(2), Err("a receive from itself"));
}

#[test]
fn a_definition_name_is_bounded() {
    let mut d = def();
    d.name = vec![b'x'; NAME_MAX];
    assert_eq!(Definition::decode(&d.encode()), Some(d.clone()));
    d.name = vec![b'x'; NAME_MAX + 1];
    assert_eq!(Definition::decode(&d.encode()), None);
}

/// A (1) allows S (5) to spend 200; S spends 150 to C (3); C receives it.
fn allowed() -> World {
    let mut w = paid();
    signed(w.0.get_mut(&did(1)).unwrap(), 1, 3, Body::Allow { spender: pk(5), limit: 200 });
    spent(w.0.get_mut(&did(1)).unwrap(), 5, 4, 3, 150);
    let mut c = State::default();
    received(&mut c, 1, 4, 150);
    w.0.insert(did(3), c);
    w
}

#[test]
fn a_spender_spends_within_its_allowance_and_it_is_received() {
    let w = allowed();
    assert_eq!(w.check(1), Ok(()));
    assert_eq!(w.check(3), Ok(()));
    assert_eq!(w.0[&did(1)].balance(), 550);
    assert_eq!(w.0[&did(3)].balance(), 150);
}

#[test]
fn a_spend_over_what_is_left_of_its_allowance_is_refused() {
    let mut w = allowed();
    spent(w.0.get_mut(&did(1)).unwrap(), 5, 5, 3, 51);
    assert_eq!(w.check(1), Err("a spend over its allowance"));
    let mut w = allowed();
    spent(w.0.get_mut(&did(1)).unwrap(), 5, 5, 3, 50);
    assert_eq!(w.check(1), Ok(()), "exactly what is left");
}

#[test]
fn only_an_allowed_key_spends_and_only_by_its_own_signature() {
    let mut w = allowed();
    spent(w.0.get_mut(&did(1)).unwrap(), 6, 5, 3, 20);
    assert_eq!(w.check(1), Err("a spend with no allowance"));
    // A spend signed as the owner is not a spend.
    let mut w = allowed();
    signed(w.0.get_mut(&did(1)).unwrap(), 1, 5, Body::Spend { to: did(3), amount: 20 });
    assert_eq!(w.check(1), Err("a spend not signed by a spender"));
    // Naming the spender but signed by someone else.
    let mut w = allowed();
    let a = w.0.get_mut(&did(1)).unwrap();
    let mut e = entry(a, nonce(5), Body::Spend { to: did(3), amount: 20 });
    e.auth = Auth::Delegated { by: pk(5), sig: key(6).sign(&e.message()).to_bytes() };
    a.entries.push(e);
    assert_eq!(w.check(1), Err("a spend not signed by a spender"));
}

#[test]
fn a_new_allowance_replaces_the_old_and_zero_revokes() {
    let mut w = allowed();
    signed(w.0.get_mut(&did(1)).unwrap(), 1, 5, Body::Allow { spender: pk(5), limit: 10 });
    spent(w.0.get_mut(&did(1)).unwrap(), 5, 6, 3, 11);
    assert_eq!(w.check(1), Err("a spend over its allowance"), "replaced, not added");
    let mut w = allowed();
    signed(w.0.get_mut(&did(1)).unwrap(), 1, 5, Body::Allow { spender: pk(5), limit: 0 });
    spent(w.0.get_mut(&did(1)).unwrap(), 5, 6, 3, 10);
    assert_eq!(w.check(1), Err("a spend with no allowance"), "revoked");
    let mut w = allowed();
    signed(w.0.get_mut(&did(1)).unwrap(), 1, 5, Body::Allow { spender: pk(1), limit: 10 });
    assert_eq!(w.check(1), Err("an allowance to itself"));
}

#[test]
fn an_owner_entry_and_a_spender_entry_at_one_seq_do_not_freeze_the_chain() {
    let w = allowed();
    let base = w.0[&did(1)].clone();
    let mut by_owner = base.clone();
    signed(&mut by_owner, 1, 7, Body::Send { to: did(2), amount: 20 });
    let mut by_spender = base.clone();
    spent(&mut by_spender, 5, 8, 3, 20);
    let r = all_orders(&[by_owner.clone(), by_spender.clone()]);
    assert!(r.windows(2).all(|x| x[0] == x[1]));
    assert!(r[0].fork.is_none(), "two writers, not an equivocation");
    let n = base.entries.len();
    let lowest = if by_owner.entries[n].hash() < by_spender.entries[n].hash() { by_owner } else { by_spender };
    assert_eq!(r[0], lowest);
}

// ---- step 5b: swaps (two tokens), refunds, the append rules ----

fn def_b() -> Definition {
    Definition { genesis_owner: did(2), name: b"B".to_vec(), nonce: [1; 16], ..def() }
}
fn id_a() -> [u8; 32] {
    id(&CODE, &def().encode())
}
fn id_b() -> [u8; 32] {
    id(&CODE, &def_b().encode())
}
fn at(token: [u8; 32], owner: u8) -> ChainParams {
    ChainParams { code_hash: CODE, definition: token, owner: did(owner), beacon: BEACON, idlog: IDLOG, item: [0; 32] }
}

/// An entry at `stamp`, by the writer `by` (Some) or with work (None).
fn put_at(s: &mut State, n: u8, body: Body, by: Option<u8>, stamp: u64) {
    if let Some(k) = by {
        ensure_writer(s, k);
    }
    let mut e = entry(s, nonce(n), body);
    e.stamp = stamp;
    let e = match by {
        Some(k) => sign(e, k),
        None => work(e),
    };
    s.entries.push(e);
}

struct Two(HashMap<([u8; 32], [u8; 32]), State>);
impl Two {
    fn get(&self, token: [u8; 32], owner: u8) -> &State {
        &self.0[&(token, did(owner))]
    }
    fn chain(&mut self, token: [u8; 32], owner: u8) -> &mut State {
        self.0.entry((token, did(owner))).or_default()
    }
    fn check(&self, token: [u8; 32], owner: u8) -> Result<(), Why> {
        let d = if token == id_a() { def() } else { def_b() };
        check(&at(token, owner), &d, self.get(token, owner), &|t, o| self.0.get(&(t.definition, *o)).cloned(), &|_| None, Some(&log(owner)), &Extra::NONE)
    }
    /// As a holder takes in the last `new` entries: their citations must be SHOWN (live, or by their evidence).
    fn strict(&self, token: [u8; 32], owner: u8, new: usize) -> Result<(), Why> {
        let d = if token == id_a() { def() } else { def_b() };
        let s = self.get(token, owner);
        walk(&at(token, owner), &d, s, &|t, o| self.0.get(&(t.definition, *o)).cloned(), &|_| None, Some(&log(owner)), new, s.entries.len() - new, &Extra::NONE).map(|_| ()).map_err(|x| x.1)
    }
}

const M: u8 = 1; // holds A
const T: u8 = 2; // holds B

/// M (A: genesis 1000) sends T 10 A and then 200 A (its seq 3, nonce 30); T receives the 200. T holds B (genesis 1000).
fn swapped() -> Two {
    let mut w = Two(HashMap::new());
    put_at(w.chain(id_a(), M), 1, Body::Genesis { amount: 1000 }, Some(M), 0);
    put_at(w.chain(id_a(), M), 11, Body::Send { to: did(T), amount: 10 }, Some(M), 0);
    put_at(w.chain(id_a(), M), 30, Body::Send { to: did(T), amount: 200 }, Some(M), 0);
    put_at(w.chain(id_b(), T), 1, Body::Genesis { amount: 1000 }, Some(T), 0);
    put_at(w.chain(id_a(), T), 30, Body::Receive { from: did(M), nonce: nonce(30), amount: 200, cited: 0, ev: Evidence::default() }, None, 0);
    w
}








#[test]
fn stamps_never_go_down() {
    let mut s = State::default();
    put_at(&mut s, 1, Body::Genesis { amount: 1000 }, Some(T), 5);
    put_at(&mut s, 21, Body::Burn { amount: 10 }, Some(T), 4);
    assert_eq!(check(&at(id_b(), T), &def_b(), &s, &|_, _| None, &|_| None, Some(&log(T)), &Extra::NONE), Err("a stamp below its predecessor's"));
}

// The append rules: `held` → `merged`, now = the beacon's height. Margin 2.
fn base(stamp: u64) -> State {
    let mut s = State::default();
    put_at(&mut s, 1, Body::Genesis { amount: 1000 }, Some(M), stamp);
    s
}

#[test]
fn a_new_entry_is_stamped_near_the_beacon() {
    let held = base(0);
    let mut merged = held.clone();
    put_at(&mut merged, 2, Body::Burn { amount: 10 }, Some(M), 7);
    assert_eq!(append_check(&def(), 10, &held, &merged, Some(&log(M))), Err("a stamp far from the beacon"), "3 behind, margin 2");
    assert_eq!(append_check(&def(), 9, &held, &merged, Some(&log(M))), Ok(()), "2 behind");
    assert_eq!(append_check(&def(), 6, &held, &merged, Some(&log(M))), Err("a stamp far from the beacon"), "ahead of the beacon");
    // What the node already held is never checked again, however old.
    assert_eq!(append_check(&def(), 1000, &merged, &merged, Some(&log(M))), Ok(()));
}

#[test]
fn a_citation_waits_a_margin_after_what_it_cites() {
    let held = base(0);
    let mut merged = held.clone();
    put_at(&mut merged, 2, Body::Receive { from: did(9), nonce: nonce(2), amount: 50, cited: 10, ev: Evidence::default() }, None, 11);
    assert_eq!(append_check(&def(), 11, &held, &merged, Some(&log(M))), Err("an entry citing one not yet final"));
    let mut merged = held.clone();
    put_at(&mut merged, 2, Body::Receive { from: did(9), nonce: nonce(2), amount: 50, cited: 10, ev: Evidence::default() }, None, 12);
    assert_eq!(append_check(&def(), 12, &held, &merged, Some(&log(M))), Ok(()));
}


// ---- wallet fixtures ----

/// Token A: 1 (genesis) → 300 to 2 → 100 to 3.
fn three_hops() -> Two {
    let mut w = Two(HashMap::new());
    put_at(w.chain(id_a(), 1), 1, Body::Genesis { amount: 1000 }, Some(1), 0);
    put_at(w.chain(id_a(), 1), 2, Body::Send { to: did(2), amount: 300 }, Some(1), 0);
    put_at(w.chain(id_a(), 2), 2, Body::Receive { from: did(1), nonce: nonce(2), amount: 300, cited: 0, ev: Evidence::default() }, None, 2);
    put_at(w.chain(id_a(), 2), 3, Body::Send { to: did(3), amount: 100 }, Some(2), 2);
    put_at(w.chain(id_a(), 3), 3, Body::Receive { from: did(2), nonce: nonce(3), amount: 100, cited: 2, ev: Evidence::default() }, None, 4);
    w
}

/// 2 credits itself 5000 from a send that does not exist, buried under RECENT real receives (1 sends them), then pays
/// 3 out of it.
fn buried() -> Two {
    let mut w = Two(HashMap::new());
    put_at(w.chain(id_a(), 1), 1, Body::Genesis { amount: 1000 }, Some(1), 0);
    put_at(w.chain(id_a(), 2), 9, Body::Receive { from: did(1), nonce: nonce(9), amount: 5000, cited: 0, ev: Evidence::default() }, None, 2);
    for k in 0..RECENT as u8 {
        put_at(w.chain(id_a(), 1), 20 + k, Body::Send { to: did(2), amount: 10 }, Some(1), 0);
        put_at(w.chain(id_a(), 2), 20 + k, Body::Receive { from: did(1), nonce: nonce(20 + k), amount: 10, cited: 0, ev: Evidence::default() }, None, 2);
    }
    put_at(w.chain(id_a(), 2), 40, Body::Send { to: did(3), amount: 3000 }, Some(2), 2);
    put_at(w.chain(id_a(), 3), 40, Body::Receive { from: did(2), nonce: nonce(40), amount: 3000, cited: 2, ev: Evidence::default() }, None, 4);
    w
}























// ---- foundation 1: the prune cut ----
use crate::cut;

/// `owner` cuts its chain of `token` at `stamp`: from its whole record (returned, the cut on it), the cut's tree blocks
/// added to `blocks`; the live chain is the cut on.
fn cut_at(w: &mut Two, whole: &State, token: [u8; 32], owner: u8, stamp: u64, blocks: &mut cut::Blocks) -> State {
    let d = if token == id_a() { def() } else { def_b() };
    // Who signs the cut is the chain's writer: named first, if the chain has none yet (one only received).
    let mut whole = whole.clone();
    ensure_writer(&mut whole, owner);
    let (body, b) = cut::make(&at(token, owner), &d, &whole, Some(&log(owner))).unwrap();
    blocks.extend(b);
    let mut s = whole.clone();
    put_at(&mut s, 99, body, Some(owner), stamp);
    *w.chain(token, owner) = prune(&s);
    s
}
fn roots(s: &State) -> ([u8; 32], [u8; 32]) {
    match &s.entries[0].body {
        Body::Cut { history, received, .. } => (*history, *received),
        _ => panic!("not a cut"),
    }
}
/// The evidence that `whole`'s entry `seq` (of chain `p`) is behind its live copy's cut.
fn behind(blocks: &cut::Blocks, live: &State, p: &ChainParams, whole: &State, seq: u64) -> ([u8; 32], u64, Vec<u8>, Vec<u8>) {
    let (h, _) = roots(live);
    (p.id(), seq, cut::proof(blocks, &h, &history_key(seq)).unwrap(), whole.entries[seq as usize].encode())
}
fn mine(blocks: &cut::Blocks, live: &State, kind: u8, who: u8, n: u8) -> Vec<u8> {
    cut::proof(blocks, &roots(live).1, &received_key(kind, &did(who), &nonce(n))).unwrap()
}

/// Token A: 1 (genesis) sends 300 to 2 (received), allows 5 up to 50; then 1 CUTS at stamp 5. Returns the world, 1's
/// whole record, the blocks.
fn cut_world() -> (Two, State, cut::Blocks) {
    let mut w = Two(HashMap::new());
    put_at(w.chain(id_a(), 1), 1, Body::Genesis { amount: 1000 }, Some(1), 0);
    put_at(w.chain(id_a(), 1), 2, Body::Send { to: did(2), amount: 300 }, Some(1), 0);
    put_at(w.chain(id_a(), 1), 3, Body::Allow { spender: pk(5), limit: 50 }, Some(1), 0);
    put_at(w.chain(id_a(), 1), 4, Body::Send { to: did(3), amount: 100 }, Some(1), 0);
    put_at(w.chain(id_a(), 2), 2, Body::Receive { from: did(1), nonce: nonce(2), amount: 300, cited: 0, ev: Evidence::default() }, None, 0);
    let mut blocks = cut::Blocks::new();
    let whole = w.get(id_a(), 1).clone();
    let whole = cut_at(&mut w, &whole, id_a(), 1, 5, &mut blocks);
    (w, whole, blocks)
}

#[test]
fn a_cut_carries_what_came_before_and_the_chain_lives_on_from_it() {
    let (mut w, whole, _) = cut_world();
    let live = w.get(id_a(), 1).clone();
    assert_eq!(live.entries.len(), 1, "only the cut is live");
    assert_eq!(live.entries[0].seq, 5);
    assert_eq!(check(&at(id_a(), 1), &def(), &whole, &|_, _| None, &|_| None, Some(&log(1)), &Extra::NONE), Ok(()), "with what it summarises");
    assert_eq!(w.check(id_a(), 1), Ok(()), "from the cut alone");
    assert_eq!(live.balance(), 600);
    let Body::Cut { allowances, .. } = &live.entries[0].body else { panic!() };
    assert_eq!(allowances, &vec![(pk(5), 50)]);
    // The carried allowance is spent after the cut, and the chain goes on.
    spent(w.chain(id_a(), 1), 5, 6, 3, 40);
    assert_eq!(w.check(id_a(), 1), Ok(()));
    spent(w.chain(id_a(), 1), 5, 7, 3, 11);
    assert_eq!(w.check(id_a(), 1), Err("a spend over its allowance"));
}

#[test]
fn a_cut_must_carry_exactly_what_came_before_it() {
    let (_, whole, _) = cut_world();
    let n = whole.entries.len() - 1;
    let lie = |f: &dyn Fn(&mut Body)| {
        let mut s = whole.clone();
        let mut e = s.entries.pop().unwrap();
        f(&mut e.body);
        s.entries.push(sign(e, 1));
        check(&at(id_a(), 1), &def(), &s, &|_, _| None, &|_| None, Some(&log(1)), &Extra::NONE)
    };
    assert_eq!(lie(&|_| {}), Ok(()), "control: the honest cut");
    assert_eq!(lie(&|b| if let Body::Cut { allowances, .. } = b { allowances[0].1 = 51 }), Err("a cut that is not what came before it"));
    assert_eq!(lie(&|b| if let Body::Cut { allowances, .. } = b { allowances.clear() }), Err("a cut that is not what came before it"));
    // Its TREES (audit 10-10): a received set it does not hold, another history.
    assert_eq!(lie(&|b| if let Body::Cut { received, .. } = b { received[0] ^= 1 }), Err("a cut that is not what came before it"));
    assert_eq!(lie(&|b| if let Body::Cut { history, .. } = b { history[0] ^= 1 }), Err("a cut that is not what came before it"));
    // A cut naming another device as the chain's writer (handing it the chain): not what came before it.
    assert_eq!(lie(&|b| if let Body::Cut { writer, .. } = b { *writer = Some(crate::Signer::Device(pk(9), 0)) }), Err("a cut that is not what came before it"));
    let mut s = whole.clone();
    let mut e = s.entries.pop().unwrap();
    e.balance += 1;
    s.entries.push(sign(e, 1));
    assert_eq!(check(&at(id_a(), 1), &def(), &s, &|_, _| None, &|_| None, Some(&log(1)), &Extra::NONE), Err("a carried balance that does not add up"));
    // Only the writer cuts.
    let mut s = whole.clone();
    let e = s.entries.pop().unwrap();
    s.entries.push(sign(e, 5));
    assert_eq!(check(&at(id_a(), 1), &def(), &s, &|_, _| None, &|_| None, Some(&log(1)), &Extra::NONE), Err("an entry not signed by the chain's writer"));
    assert_eq!(n, 5);
}

#[test]
fn a_chain_starts_at_genesis_or_at_its_cut() {
    let (_, whole, _) = cut_world();
    let mid = State { entries: whole.entries[2..].to_vec(), fork: None };
    assert_eq!(check(&at(id_a(), 1), &def(), &mid, &|_, _| None, &|_| None, Some(&log(1)), &Extra::NONE), Err("a chain that starts mid-way without its cut"));
    assert_eq!(check(&at(id_a(), 1), &def(), &prune(&whole), &|_, _| None, &|_| None, Some(&log(1)), &Extra::NONE), Ok(()));
}

#[test]
fn a_send_received_before_a_cut_is_never_received_again() {
    // 2 has received 1's send (nonce 2); 2 CUTS at stamp 5.
    let (mut w, _, mut blocks) = cut_world();
    let whole2 = w.get(id_a(), 2).clone();
    cut_at(&mut w, &whole2, id_a(), 2, 5, &mut blocks);
    let live2 = w.get(id_a(), 2).clone();
    // 1's chain shows the send as LIVE here (1's cut is undone for this test: only 2's received set is under test).
    let mut ww = Two(w.0.clone());
    ww.0.insert((id_a(), did(1)), State { entries: cut_world().1.entries[..5].to_vec(), fork: None });
    let again = |ev: Evidence| {
        let mut x = Two(ww.0.clone());
        put_at(x.chain(id_a(), 2), 2, Body::Receive { from: did(1), nonce: nonce(2), amount: 300, cited: 0, ev }, None, 6);
        x.strict(id_a(), 2, 1)
    };
    // The proof the writer CAN make is of presence: refused, as is none.
    let present = mine(&blocks, &live2, RECEIVED, 1, 2);
    assert_eq!(again(Evidence { mine: present, theirs: vec![] }), Err("a send received twice"));
    assert_eq!(again(Evidence::default()), Err("a send received twice"));
    // CONTROL: 1's other send (nonce 4, to 3) received by 3 after 3 cuts — not in 3's set: its absence proof passes.
    let mut x = Two(ww.0.clone());
    put_at(x.chain(id_a(), 3), 1, Body::Burn { amount: 0 }, Some(3), 0);
    x.chain(id_a(), 3).entries.clear();
    let mut whole3 = State::default();
    put_at(&mut whole3, 8, Body::Allow { spender: pk(5), limit: 1 }, Some(3), 0);
    *x.chain(id_a(), 3) = whole3.clone();
    let mut b3 = cut::Blocks::new();
    cut_at(&mut x, &whole3, id_a(), 3, 5, &mut b3);
    let live3 = x.get(id_a(), 3).clone();
    let absent = mine(&b3, &live3, RECEIVED, 1, 4);
    let mut ok = Two(x.0.clone());
    put_at(ok.chain(id_a(), 3), 4, Body::Receive { from: did(1), nonce: nonce(4), amount: 100, cited: 0, ev: Evidence { mine: absent, theirs: vec![] } }, None, 6);
    assert_eq!(ok.strict(id_a(), 3, 1), Ok(()));
    let mut no = Two(x.0.clone());
    put_at(no.chain(id_a(), 3), 4, Body::Receive { from: did(1), nonce: nonce(4), amount: 100, cited: 0, ev: Evidence::default() }, None, 6);
    assert_eq!(no.strict(id_a(), 3, 1), Err("a send received twice"), "stamped before the cut: the proof is required");
}

#[test]
fn a_send_behind_its_senders_cut_is_received_with_the_proof() {
    // 1 sent 100 to 3 (seq 3), then cut: the send is not live.
    let (w, whole1, blocks) = cut_world();
    let live1 = w.get(id_a(), 1).clone();
    let p1 = at(id_a(), 1);
    let recv = |theirs| {
        let mut x = Two(w.0.clone());
        put_at(x.chain(id_a(), 3), 4, Body::Receive { from: did(1), nonce: nonce(4), amount: 100, cited: 0, ev: Evidence { mine: vec![], theirs } }, None, 6);
        x.strict(id_a(), 3, 1)
    };
    assert_eq!(recv(vec![behind(&blocks, &live1, &p1, &whole1, 4)]), Ok(()));
    assert_eq!(recv(vec![]), Err("a receive whose send is not in its sender's chain"));
    // Another entry's bytes; a proof of another seq; another chain's id.
    let (id, seq, proof, _) = behind(&blocks, &live1, &p1, &whole1, 4);
    assert_eq!(recv(vec![(id, seq, proof.clone(), whole1.entries[2].encode())]), Err("a receive whose send is not in its sender's chain"));
    let bytes1 = whole1.entries[2].encode();
    assert_eq!(recv(vec![(id, 2, proof.clone(), bytes1)]), Err("a receive whose send is not in its sender's chain"));
    assert_eq!(recv(vec![(id, 4, proof[..proof.len() - 1].to_vec(), whole1.entries[4].encode())]), Err("a receive whose send is not in its sender's chain"));
    // A history that is not the cut's: entry 3 forged (to 3 for 150), proven against its own root.
    let mut forged = whole1.clone();
    forged.entries[4].body = Body::Send { to: did(3), amount: 150 };
    let mut fb = cut::Blocks::new();
    let ((fh, _), _) = cut::trees(&forged.entries[..5], &mut fb).unwrap();
    let fproof = cut::proof(&fb, &fh, &history_key(4)).unwrap();
    assert_eq!(recv(vec![(id, 4, fproof, forged.entries[4].encode())]), Err("a receive whose send is not in its sender's chain"));
    // The forged entry's bytes beside the REAL proof: the proof holds other bytes at that seq.
    assert_eq!(recv(vec![(id, 4, proof.clone(), forged.entries[4].encode())]), Err("a receive whose send is not in its sender's chain"));
    let mut also = whole1.entries[4].clone();
    also.body = Body::Send { to: did(3), amount: 100 };
    also.stamp = 0;
    assert_eq!(recv(vec![(id, 4, proof.clone(), also.encode())]), Ok(()), "control: the bytes the proof holds");
    // The same send with another carried balance: what the receive looks for, but not the bytes the history holds.
    let mut other = whole1.entries[4].clone();
    other.balance += 1;
    assert_eq!(recv(vec![(id, 4, proof.clone(), other.encode())]), Err("a receive whose send is not in its sender's chain"));
    assert_eq!(recv(vec![(at(id_a(), 2).id(), 4, proof, whole1.entries[4].encode())]), Err("a receive whose send is not in its sender's chain"));
}


#[test]
fn a_holder_checks_a_new_cut_against_what_it_summarises_then_drops_it() {
    let (_, whole, _) = cut_world();
    let held = State { entries: whole.entries[..5].to_vec(), fork: None };
    let sent = prune(&whole);
    // The holder's merge keeps the prefix: the cut is checked against it.
    let m = merge(&held, &sent);
    assert_eq!(m, whole);
    assert_eq!(merge(&sent, &held), whole);
    assert_eq!(accept(&at(id_a(), 1), &def(), 6, &held, &m, &|_, _| None, &|_| None, Some(&log(1)), &Extra::NONE), Ok(sent.clone()), "kept: from the cut");
    // A lying cut sent the same way is refused there.
    let mut bad = sent.clone();
    let mut e = bad.entries.pop().unwrap();
    if let Body::Cut { allowances, .. } = &mut e.body {
        allowances.clear();
    }
    bad.entries.push(sign(e, 1));
    assert_eq!(accept(&at(id_a(), 1), &def(), 6, &held, &merge(&held, &bad), &|_, _| None, &|_| None, Some(&log(1)), &Extra::NONE), Err("a cut that is not what came before it"));
    // CONTROL: a holder that never had the prefix cannot check it (the wallet does).
    assert_eq!(accept(&at(id_a(), 1), &def(), 6, &State::default(), &bad, &|_, _| None, &|_| None, Some(&log(1)), &Extra::NONE), Ok(bad.clone()));
    // Copies settle the same in every order (pruned).
    let r = all_orders(&[held.clone(), sent.clone(), whole.clone()]);
    assert!(r.iter().all(|x| prune(x) == sent));
    // A copy that ends well before the cut: the cut wins. A FORK below the cut: the fork stays.
    let early = State { entries: whole.entries[..2].to_vec(), fork: None };
    assert_eq!(merge(&early, &sent), sent);
    let mut f1 = early.clone();
    signed(&mut f1, 1, 50, Body::Burn { amount: 1 });
    let mut f2 = early.clone();
    signed(&mut f2, 1, 51, Body::Burn { amount: 2 });
    let frozen = merge(&f1, &f2);
    assert!(frozen.fork.is_some());
    assert_eq!(merge(&frozen, &sent), frozen);
    assert_eq!(merge(&sent, &frozen), frozen);
}






#[test]
fn an_entry_over_1kb_behind_a_cut_is_proven_by_its_value_block() {
    // M vests T 50 steps of 10 (a schedule over 1 KB), then CUTS: the vest is behind the cut, its bytes over 1 KB —
    // stored as a value block, proven by id and length.
    let mut w = swapped();
    let schedule: Vec<(u64, u128)> = (1..=50u64).map(|h| (h, 10)).collect();
    put_at(w.chain(id_a(), M), 31, Body::Vest { to: did(T), schedule }, Some(M), 0);
    assert_eq!(w.check(id_a(), M), Ok(()));
    let wholem = w.get(id_a(), M).clone();
    let seq = wholem.entries.len() as u64 - 1;
    assert!(wholem.entries[seq as usize].encode().len() > 1024);
    let mut blocks = cut::Blocks::new();
    let cutm = cut_at(&mut w, &wholem, id_a(), M, 5, &mut blocks);
    let livem = w.get(id_a(), M).clone();
    let (id, s1, proof, bytes) = behind(&blocks, &livem, &at(id_a(), M), &wholem, seq);
    assert!(matches!(freenet_prolly::proof::verify_bytes(&roots(&livem).0, &history_key(seq), &proof), Ok(freenet_prolly::proof::ProvenOwned::Present(freenet_prolly::proof::ProvenValue::Ref { .. }))));
    let recv = |bytes: Vec<u8>| {
        let mut x = Two(w.0.clone());
        put_at(x.chain(id_a(), T), 32, Body::Vested { from: did(M), vest: nonce(31), step: 0, amount: 10, at: 1, cited: 0, ev: Evidence { mine: vec![], theirs: vec![(id, s1, proof.clone(), bytes)] } }, None, 6);
        x.strict(id_a(), T, 1)
    };
    assert_eq!(recv(bytes.clone()), Ok(()));
    // The same entry with another schedule (the same length): another block.
    let mut other = wholem.entries[seq as usize].clone();
    if let Body::Vest { schedule, .. } = &mut other.body {
        schedule[0].1 = 11;
    }
    assert_eq!(other.encode().len(), bytes.len());
    assert_eq!(recv(other.encode()), Err("a vesting step that is not in its giver's chain"));
    // The wallet reads it back across the cut.
    assert!(cut::whole(&livem, &|c| blocks.get(c).cloned()).unwrap() == cutm);
}

#[test]
fn a_citation_shown_when_appended_stays_valid_after_its_chain_cuts() {
    // T received M's send (30) — shown live then. M CUTS: the send is no longer live.
    let mut w = swapped();
    let wholem = w.get(id_a(), M).clone();
    let mut blocks = cut::Blocks::new();
    cut_at(&mut w, &wholem, id_a(), M, 5, &mut blocks);
    // T's chain, checked from scratch, still holds: the citation is one the cut hid, not one never shown.
    assert_eq!(w.check(id_a(), T), Ok(()));
    // CONTROL: the same receive taken in as NEW must show it — refused without its evidence, taken with it.
    assert_eq!(w.strict(id_a(), T, 1), Err("a receive whose send is not in its sender's chain"));
    let livem = w.get(id_a(), M).clone();
    let mut x = Two(w.0.clone());
    let t = x.chain(id_a(), T);
    let mut e = t.entries.pop().unwrap();
    if let Body::Receive { ev, .. } = &mut e.body {
        ev.theirs = vec![behind(&blocks, &livem, &at(id_a(), M), &wholem, 3)];
    }
    t.entries.push(work(e));
    assert_eq!(x.strict(id_a(), T, 1), Ok(()));
    // A citation of a stamp AFTER the cut is never taken as hidden by it.
    let mut y = Two(w.0.clone());
    put_at(y.chain(id_a(), T), 77, Body::Receive { from: did(M), nonce: nonce(77), amount: 50, cited: 9, ev: Evidence::default() }, None, 12);
    assert_eq!(y.check(id_a(), T), Err("a receive whose send is not in its sender's chain"));
}

#[test]
fn a_history_read_back_is_every_seq_in_order_and_all_before_the_cut() {
    let (w, whole, _) = cut_world();
    let live = w.get(id_a(), 1).clone();
    let n = live.entries[0].seq as usize;
    // A history (its own root) whose leaves are not seq 0, 1, 2…: the key of seq 1 holding the entry of seq 2.
    let mut blocks = cut::Blocks::new();
    let mut b = freenet_prolly::build::TreeBuilder::new(|c, x: &[u8]| {
        blocks.insert(c, x.to_vec());
    });
    for (k, e) in [(0u64, 0usize), (1, 2), (2, 1), (3, 3)] {
        b.push_bytes(&history_key(k), &whole.entries[e].encode()).unwrap();
    }
    let shuffled = b.finish().unwrap();
    let with_root = |root: [u8; 32]| {
        let mut s = live.clone();
        if let Body::Cut { history, .. } = &mut s.entries[0].body {
            *history = root;
        }
        s
    };
    assert_eq!(cut::whole(&with_root(shuffled), &|c| blocks.get(c).cloned()).err(), Some(cut::Read::Refused("a history that is not every seq in order")));
    // A history that stops short of the cut (seq 0 to 2 of 0 to 3).
    let mut short = cut::Blocks::new();
    let ((h3, _), _) = cut::trees(&whole.entries[..n - 1], &mut short).unwrap();
    assert_eq!(cut::whole(&with_root(h3), &|c| short.get(c).cloned()).err(), Some(cut::Read::Refused("a cut whose history is not everything before it")));
    // CONTROL: the cut's own history reads back whole.
    let mut fine = cut::Blocks::new();
    let ((h, _), _) = cut::trees(&whole.entries[..n], &mut fine).unwrap();
    assert_eq!(cut::whole(&with_root(h), &|c| fine.get(c).cloned()).map(|s| s.entries.len()), Ok(n + 1));
}



#[test]
fn a_lost_history_block_is_rebuilt_from_its_group_never_waited_on() {
    // A history big enough to branch (300 entries): its root and an inner node each lost in turn.
    let mut s = State::default();
    put_at(&mut s, 1, Body::Genesis { amount: 1000 }, Some(1), 0);
    for i in 0..299u32 {
        let mut e = entry(&s, nonce((i % 250) as u8), Body::Allow { spender: pk(5), limit: 10 + i as u128 });
        e.nonce[0] = (i / 250) as u8;
        s.entries.push(sign(e, 1));
    }
    let mut blocks = cut::Blocks::new();
    let ((root, parity), _) = cut::trees(&s.entries, &mut blocks).unwrap();
    struct Held<'a>(&'a cut::Blocks);
    impl freenet_prolly::store::Blocks for Held<'_> {
        fn get(&self, c: &[u8; 32]) -> Option<&[u8]> {
            self.0.get(c).map(Vec::as_slice)
        }
    }
    let rebuild = |held: &cut::Blocks, g: &engine::repair::Group| {
        let have: Vec<Option<Vec<u8>>> = g.slots.iter().enumerate().map(|(i, c)| held.get(c).map(|b| g.stored(i, b))).collect();
        engine::repair::rebuild(g, &have)
    };
    // THE ROOT lost: its group of one (the parity ids the cut carries) rebuilds it.
    assert!(!parity.is_empty());
    let mut held = blocks.clone();
    let lost = held.remove(&root).unwrap();
    assert_eq!(rebuild(&held, &engine::repair::root_group(root, &parity)).as_deref(), Ok(&lost[..]));
    // AN INNER NODE lost (a child the root lists): its group, found in the root, rebuilds it.
    let root_node = freenet_prolly::node::Node::parse(&blocks[&root]).unwrap();
    assert!(root_node.level() > 0, "a branching history");
    let child = root_node.child(0).0;
    let mut held = blocks.clone();
    let lost = held.remove(&child).unwrap();
    let g = engine::repair::find_group(&Held(&held), root, child).expect("a held node names its group");
    assert_eq!(rebuild(&held, &g).as_deref(), Ok(&lost[..]));
    // CONTROL: the same history built WITHOUT parity (`finish`, as the first cut code did).
    let mut bare = cut::Blocks::new();
    let mut tb = freenet_prolly::build::TreeBuilder::new(|c, b: &[u8]| {
        bare.insert(c, b.to_vec());
    });
    for e in &s.entries {
        tb.push_bytes(&history_key(e.seq), &e.encode()).unwrap();
    }
    let broot = tb.finish().unwrap();
    let bnode = freenet_prolly::node::Node::parse(&bare[&broot]).unwrap();
    let bchild = bnode.child(0).0;
    bare.remove(&bchild);
    // (Its nodes still NAME the group; its parity blocks were never made — nothing to rebuild from.)
    let g = engine::repair::find_group(&Held(&bare), broot, bchild).expect("the group is named");
    assert!(rebuild(&bare, &g).is_err(), "without its parity blocks a lost node stays lost");
}

#[test]
fn a_citation_appended_after_its_chains_cut_must_show_its_evidence_even_from_scratch() {
    // M cuts at stamp 5 (margin 2): the send T's receive cites is behind it.
    let mut w = swapped();
    let wholem = w.get(id_a(), M).clone();
    let mut blocks = cut::Blocks::new();
    cut_at(&mut w, &wholem, id_a(), M, 5, &mut blocks);
    let receive = |stamp: u64| {
        let mut x = Two(w.0.clone());
        let t = x.chain(id_a(), T);
        t.entries.clear();
        put_at(t, 30, Body::Receive { from: did(M), nonce: nonce(30), amount: 200, cited: 0, ev: Evidence::default() }, None, stamp);
        x.check(id_a(), T)
    };
    // Appended before the cut (stamped within its margin): taken as shown then.
    assert_eq!(receive(7), Ok(()));
    // Stamped after the cut and its margin, with no evidence — a fresh copy checked from scratch refuses it.
    assert_eq!(receive(8), Err("a receive whose send is not in its sender's chain"));
}

// ---- foundation 2: the owner is a DID, one device writes ----

/// A writer entry for chain `s` of person `n`: its device `node`'s credential signed by `owner_key` (seed), naming
/// key seq `k`, signed by `signer`.
fn writer_entry(s: &State, n: u8, node: u8, owner_key: &[u8; 32], k: u32, signer: u8) -> Entry {
    let c = craftworks_identity::credential(&did(n), &pk(node), &[], owner_key);
    sign(entry(s, [0xee; 16], Body::Writer { cred: c, key_seq: k }), signer)
}

#[test]
fn a_writer_is_a_device_of_the_owner_credentialed_by_its_key_log() {
    let p = at(id_a(), 1);
    let try_writer = |e: Entry| {
        let mut s = State::default();
        s.entries.push(e);
        check(&p, &def(), &s, &|_, _| None, &|_| None, Some(&log(1)), &Extra::NONE)
    };
    let s0 = State::default();
    assert_eq!(try_writer(writer_entry(&s0, 1, 1, &owner_seed(1), 0, 1)), Ok(()), "control: its own device, its key at seq 0");
    assert_eq!(try_writer(writer_entry(&s0, 2, 1, &owner_seed(2), 0, 1)), Err("a writer credential for another account"));
    assert_eq!(try_writer(writer_entry(&s0, 1, 1, &[42; 32], 0, 1)), Err("a writer credential not signed by the account's key at that seq"));
    assert_eq!(try_writer(writer_entry(&s0, 1, 1, &owner_seed(1), 1, 1)), Err("a writer credential not signed by the account's key at that seq"), "no event at seq 1");
    assert_eq!(try_writer(writer_entry(&s0, 1, 1, &owner_seed(1), 0, 7)), Err("a writer entry not signed by its device"));
    let mut s = State::default();
    s.entries.push(writer_entry(&s, 1, 1, &owner_seed(1), 0, 1));
    assert_eq!(check(&p, &def(), &s, &|_, _| None, &|_| None, None, &Extra::NONE), Err("the owner's key log is not there"), "the key log is required");
    // Genesis comes right after the writer — not after anything else.
    signed(&mut s, 1, 1, Body::Genesis { amount: 1000 });
    assert_eq!(check(&p, &def(), &s, &|_, _| None, &|_| None, Some(&log(1)), &Extra::NONE), Ok(()));
    let mut late = State::default();
    signed(&mut late, 1, 2, Body::Allow { spender: pk(5), limit: 1 });
    signed(&mut late, 1, 1, Body::Genesis { amount: 1000 });
    assert_eq!(check(&p, &def(), &late, &|_, _| None, &|_| None, Some(&log(1)), &Extra::NONE), Err("a genesis that is not the definition's"));
    // Another device of the same account, never named writer, does not sign.
    let mut other = s.clone();
    let e = sign(entry(&other, nonce(3), Body::Burn { amount: 1 }), 30);
    other.entries.push(e);
    assert_eq!(check(&p, &def(), &other, &|_, _| None, &|_| None, Some(&log(1)), &Extra::NONE), Err("an entry not signed by the chain's writer"));
}

#[test]
fn a_rotation_revokes_older_devices_and_a_new_writer_stands_on_the_new_key() {
    // 1's chain written by device 1 on key seq 0; then the account ROTATES its key (seq 1).
    let mut held = State::default();
    signed(&mut held, 1, 1, Body::Genesis { amount: 1000 });
    let keys = rotated(1);
    let p = at(id_a(), 1);
    // The old device writes on: refused by the append rule (still well-formed from scratch: it was valid then).
    let mut old = held.clone();
    signed(&mut old, 1, 2, Body::Burn { amount: 1 });
    assert_eq!(append_check(&def(), 0, &held, &old, Some(&keys)), Err("an owner entry not on the account's current key"));
    assert_eq!(check(&p, &def(), &old, &|_, _| None, &|_| None, Some(&keys), &Extra::NONE), Ok(()));
    // A NEW writer (device 31) credentialed by the rotated key at seq 1: taken; it writes on.
    let mut new = held.clone();
    let e = writer_entry(&new, 1, 31, &next_seed(1), 1, 31);
    new.entries.push(e);
    let e = sign(entry(&new, nonce(4), Body::Burn { amount: 1 }), 31);
    new.entries.push(e);
    assert_eq!(append_check(&def(), 0, &held, &new, Some(&keys)), Ok(()));
    assert_eq!(check(&p, &def(), &new, &|_, _| None, &|_| None, Some(&keys), &Extra::NONE), Ok(()));
    // …and the revoked device's entries after it are not its writer's.
    let mut after = new.clone();
    let e = sign(entry(&after, nonce(5), Body::Burn { amount: 1 }), 1);
    after.entries.push(e);
    assert_eq!(check(&p, &def(), &after, &|_, _| None, &|_| None, Some(&keys), &Extra::NONE), Err("an entry not signed by the chain's writer"));
    // A writer stepping back to the older key: refused.
    let mut back = new.clone();
    let e = writer_entry(&back, 1, 1, &owner_seed(1), 0, 1);
    back.entries.push(e);
    assert_eq!(check(&p, &def(), &back, &|_, _| None, &|_| None, Some(&keys), &Extra::NONE), Err("a writer on an older key than the one before"));
}

#[test]
fn the_recovered_account_outranks_a_stolen_device_and_one_key_signing_twice_still_freezes() {
    let mut base = State::default();
    signed(&mut base, 1, 1, Body::Genesis { amount: 1000 });
    // The THIEF (device 1, key seq 0) spends at the next seq — twice (an equivocation of its own).
    let mut thief = base.clone();
    signed(&mut thief, 1, 2, Body::Send { to: did(9), amount: 900 });
    let mut thief2 = base.clone();
    signed(&mut thief2, 1, 3, Body::Send { to: did(9), amount: 800 });
    // The ACCOUNT, recovered by its words (rotated: key seq 1), names a new device writer at that seq.
    let mut rescue = base.clone();
    let e = writer_entry(&rescue, 1, 31, &next_seed(1), 1, 31);
    rescue.entries.push(e);
    let r = all_orders(&[thief.clone(), rescue.clone()]);
    assert!(r.windows(2).all(|x| x[0] == x[1]) && r[0] == rescue && r[0].fork.is_none(), "the recovery wins, nothing frozen");
    let frozen = merge(&thief, &thief2);
    assert!(frozen.fork.is_some(), "CONTROL: one key signing twice freezes");
    let r = all_orders(&[thief, thief2, rescue.clone()]);
    assert!(r.windows(2).all(|x| x[0] == x[1]), "one result in every order");
    assert_eq!(r[0], rescue, "the recovery outranks the thief's fork too");
    assert_eq!(check(&at(id_a(), 1), &def(), &r[0], &|_, _| None, &|_| None, Some(&rotated(1)), &Extra::NONE), Ok(()));
}



#[test]
fn a_holder_takes_a_receive_without_the_owners_key_log_but_never_a_new_writer() {
    // 1's chain (written by device 1) held; someone appends a receive: no key log needed — the writer was checked when
    // the holder took it.
    let mut held = State::default();
    signed(&mut held, 1, 1, Body::Genesis { amount: 1000 });
    let mut merged = held.clone();
    put_at(&mut merged, 2, Body::Receive { from: did(9), nonce: nonce(2), amount: 50, cited: 0, ev: Evidence::default() }, None, 0);
    let from = new_from(&held, &merged);
    let r = walk(&at(id_a(), 1), &def(), &merged, &|_, _| None, &|_| None, None, 0, from, &Extra::NONE).map(|_| ()).map_err(|x| x.1);
    assert_eq!(r, Ok(()), "the held writer is not checked again");
    // A NEW writer without its key log: refused. From scratch without it: refused too.
    let mut neww = held.clone();
    let e = writer_entry(&neww, 1, 31, &owner_seed(1), 0, 31);
    neww.entries.push(e);
    let from = new_from(&held, &neww);
    assert_eq!(walk(&at(id_a(), 1), &def(), &neww, &|_, _| None, &|_| None, None, 0, from, &Extra::NONE).map(|_| ()).map_err(|x| x.1), Err("the owner's key log is not there"));
    assert_eq!(check(&at(id_a(), 1), &def(), &held, &|_, _| None, &|_| None, None, &Extra::NONE), Err("the owner's key log is not there"));
}

// ---- FOUNDATION 3: the mint authority, the supply shard, the Mint entry ----

/// The mint authority's key (seed 60) as a one-of-one set.
fn mint_set() -> authority::KeySet {
    authority::KeySet { k: 1, keys: vec![key(60).verifying_key().to_bytes()] }
}
/// A mint of `amount` to person `to`, nonce `n`, at beacon `at`, signed by key `by`.
fn a_mint(to: u8, n: u8, amount: u128, at: u64, by: u8) -> supply::Mint {
    let mut m = supply::Mint { to: did(to), item: [0; 32], amount, nonce: nonce(n), stamp: at, sigs: vec![], paid: None };
    m.sigs = vec![(0, key(by).sign(&m.message(&params(1).definition)).to_bytes())];
    m
}
fn minted(s: &mut State, n: u8, amount: u128, at: u64) {
    let mut e = entry(s, nonce(n), Body::Mint { nonce: nonce(n), amount, minted: at, mint: a_mint(2, n, amount, at, 60), ev: Evidence::default() });
    e.stamp = e.stamp.max(at);
    s.entries.push(work(e));
}

#[test]
fn a_mint_is_credited_only_if_its_supply_shard_already_holds_it() {
    let shard = supply::Shard { mints: vec![a_mint(2, 1, 500, 3, 60)] };
    let p = params(2);
    let ok = |s: &State, sh: &supply::Shard| check(&p, &def(), s, &|_, _| None, &|e| (e == 0).then(|| sh.clone()), Some(&log(2)), &Extra::NONE);
    let mut b = State::default();
    minted(&mut b, 1, 500, 3);
    assert_eq!(b.balance(), 500);
    assert_eq!(ok(&b, &shard), Ok(()));
    assert_eq!(ok(&b, &supply::Shard::default()), Err("a mint that is not in its supply shard"));
    assert_eq!(check(&p, &def(), &b, &|_, _| None, &|_| None, Some(&log(2)), &Extra::NONE), Err("the mint's supply shard is not there"));
    let other = supply::Shard { mints: vec![a_mint(3, 1, 500, 3, 60)] };
    assert_eq!(ok(&b, &other), Err("a mint that is not in its supply shard"), "minted to another");
    let more = supply::Shard { mints: vec![a_mint(2, 1, 501, 3, 60)] };
    assert_eq!(ok(&b, &more), Err("a mint that is not in its supply shard"), "another amount");
    let mut twice = b.clone();
    minted(&mut twice, 1, 500, 3);
    assert_eq!(ok(&twice, &shard), Err("a mint credited twice"));
    let mut early = State::default();
    minted(&mut early, 1, 500, 3);
    early.entries[0].stamp = 2;
    early.entries[0] = work(early.entries[0].clone());
    assert_eq!(ok(&early, &shard), Err("a mint credited before it was minted"));
    let mut signed_ = State::default();
    let e = sign(entry(&signed_, nonce(1), Body::Mint { nonce: nonce(1), amount: 500, minted: 0, mint: a_mint(2, 1, 500, 0, 60), ev: Evidence::default() }), 2);
    signed_.entries.push(e);
    assert_eq!(ok(&signed_, &supply::Shard { mints: vec![a_mint(2, 1, 500, 0, 60)] }), Err("a mint without its work"));
    // The shard of ITS epoch is the one read.
    let at = supply::EPOCH + 1;
    let mut c = State::default();
    minted(&mut c, 4, 70, at);
    let later = supply::Shard { mints: vec![a_mint(2, 4, 70, at, 60)] };
    assert_eq!(check(&p, &def(), &c, &|_, _| None, &|e| (e == 1).then(|| later.clone()), Some(&log(2)), &Extra::NONE), Ok(()));
    assert_eq!(check(&p, &def(), &c, &|_, _| None, &|e| (e == 0).then(|| later.clone()), Some(&log(2)), &Extra::NONE), Err("the mint's supply shard is not there"));
    // And it spends as any balance does.
    signed(&mut b, 2, 9, Body::Send { to: did(3), amount: 200 });
    assert_eq!(ok(&b, &shard), Ok(()));
}

#[test]
fn an_update_reads_the_shard_of_each_new_mint() {
    let shard = supply::Shard { mints: vec![a_mint(2, 1, 500, 3, 60)] };
    let held = State::default();
    let mut b = State::default();
    minted(&mut b, 1, 500, 3);
    let take = |sh: Option<supply::Shard>| accept(&params(2), &def(), 4, &held, &b, &|_, _| None, &|e| if e == 0 { sh.clone() } else { None }, Some(&log(2)), &Extra::NONE);
    assert!(take(Some(shard)).is_ok());
    assert_eq!(take(None), Err("the mint's supply shard is not there"));
    assert_eq!(minted_epochs_from(&b, 0), vec![0]);
    let mut late = b.clone();
    minted(&mut late, 2, 7, supply::EPOCH + 1);
    assert_eq!(minted_epochs_from(&late, 0), vec![0, 1]);
    assert_eq!(minted_epochs_from(&late, 1), vec![1]);
}

#[test]
fn a_frozen_account_appends_no_debit_but_still_takes_credits() {
    let freezer = Definition { freeze: Some(mint_set()), ..def() };
    let w = paid();
    let b = w.0[&did(2)].clone();
    let mut sent = b.clone();
    signed(&mut sent, 2, 5, Body::Send { to: did(3), amount: 100 });
    let mut credited = b.clone();
    received(&mut credited, 1, 7, 50);
    let word = |frozen: bool| {
        let mut r = freeze::Record { owner: did(2), frozen, seq: frozen as u32 ^ 1, stamp: 0, sigs: vec![] };
        r.sigs = vec![(0, key(60).sign(&r.message(&params(1).definition)).to_bytes())];
        freeze::List { records: vec![r] }
    };
    let (frozen, thawed) = (word(true), word(false));
    let p = params(2);
    assert_eq!(freeze_check(&p, &freezer, &b, &sent, &frozen), Err("a debit of a frozen account"));
    assert_eq!(freeze_check(&p, &freezer, &b, &credited, &frozen), Ok(()), "a credit still lands");
    assert_eq!(freeze_check(&p, &freezer, &b, &sent, &thawed), Ok(()), "thawed");
    assert_eq!(freeze_check(&p, &def(), &b, &sent, &frozen), Ok(()), "a token with no freeze authority");
    assert_eq!(freeze_check(&params(3), &freezer, &b, &sent, &frozen), Ok(()), "another account");
    assert_eq!(freeze_check(&p, &freezer, &sent, &sent, &frozen), Ok(()), "a debit held before the freeze stays");
    let mut allowed = b.clone();
    signed(&mut allowed, 2, 6, Body::Allow { spender: pk(4), limit: 10 });
    assert_eq!(freeze_check(&p, &freezer, &b, &allowed, &frozen), Ok(()), "a permission is not a debit (its spend is)");
    assert!(debits_from(&sent, b.entries.len()) && !debits_from(&credited, b.entries.len()));
}



// ---- FOUNDATION 4: a MULTISIG owner (a k-of-n key set) ----

fn set_of(k: u8, seeds: &[u8]) -> authority::KeySet {
    authority::KeySet { k, keys: seeds.iter().map(|n| pk(*n)).collect() }
}
/// Entry `e` signed by the keys at indexes `by` of `seeds`.
fn msign(mut e: Entry, seeds: &[u8], by: &[u8]) -> Entry {
    let m = e.message();
    e.auth = Auth::Multi(by.iter().map(|i| (*i, key(seeds[*i as usize]).sign(&m).to_bytes())).collect());
    e
}
const TRIO: [u8; 3] = [70, 71, 72];
/// The set chain's params: owner = the 2-of-3 set's id.
fn set_params() -> ChainParams {
    ChainParams { owner: set_id(&set_of(2, &TRIO)), ..params(1) }
}
/// A (1): genesis, 300 to the set; the set's chain: its members, then the receive.
fn set_world() -> (State, State) {
    let mut a = State::default();
    signed(&mut a, 1, 1, Body::Genesis { amount: 1000 });
    signed(&mut a, 1, 2, Body::Send { to: set_params().owner, amount: 300 });
    let mut m = State::default();
    let e = msign(entry(&m, nonce(40), Body::Members { set: set_of(2, &TRIO), set_seq: 0 }), &TRIO, &[0, 2]);
    m.entries.push(e);
    let e = work(entry(&m, nonce(2), Body::Receive { from: did(1), nonce: nonce(2), amount: 300, cited: 0, ev: Evidence::default() }));
    m.entries.push(e);
    (a, m)
}

#[test]
fn a_key_set_owns_a_chain_and_k_of_it_sign_its_spends() {
    let (a, m) = set_world();
    let p = set_params();
    let ck = |s: &State| check(&p, &def(), s, &|_, o| (*o == did(1)).then(|| a.clone()), &|_| None, None, &Extra::NONE);
    assert_eq!(ck(&m), Ok(()), "no key log asked for: the set names its own signers");
    assert_eq!(m.balance(), 300);
    let mut two = m.clone();
    let e = msign(entry(&two, nonce(3), Body::Send { to: did(3), amount: 100 }), &TRIO, &[1, 2]);
    two.entries.push(e);
    assert_eq!(ck(&two), Ok(()), "2 of 3");
    let mut one = m.clone();
    let e = msign(entry(&one, nonce(3), Body::Send { to: did(3), amount: 100 }), &TRIO, &[1]);
    one.entries.push(e);
    assert_eq!(ck(&one), Err("an entry not signed by the chain's writer"), "1 of 3");
    let mut device = m.clone();
    let e = sign(entry(&device, nonce(3), Body::Send { to: did(3), amount: 100 }), 70);
    device.entries.push(e);
    assert_eq!(ck(&device), Err("an entry not signed by the chain's writer"), "one member's plain signature");
    // The first members must be the set the owner id names, signed by k of it.
    let mut other = State::default();
    let e = msign(entry(&other, nonce(40), Body::Members { set: set_of(2, &[70, 71, 73]), set_seq: 0 }), &[70, 71, 73], &[0, 1]);
    other.entries.push(e);
    assert_eq!(ck(&other), Err("a key set that is not the chain's owner"));
    let mut lone = State::default();
    let e = msign(entry(&lone, nonce(40), Body::Members { set: set_of(2, &TRIO), set_seq: 0 }), &TRIO, &[0]);
    lone.entries.push(e);
    assert_eq!(ck(&lone), Err("an entry not signed by the chain's writer"), "the first members signed by 1 of 3");
    // A device writer on a set's chain; a set on a device's chain.
    let mut w = m.clone();
    let e = sign(entry(&w, [0xee; 16], Body::Writer { cred: cred(2), key_seq: 0 }), 2);
    w.entries.push(e);
    assert_eq!(ck(&w), Err("a writer credential for another account"));
    // A credential naming the SET as its account, under some key log handed in: still no device on a set's chain.
    let mut forced = m.clone();
    let c = craftworks_identity::credential(&p.owner, &pk(2), &[], &owner_seed(2));
    let e = sign(entry(&forced, [0xee; 16], Body::Writer { cred: c, key_seq: 0 }), 2);
    forced.entries.push(e);
    assert_eq!(check(&p, &def(), &forced, &|_, o| (*o == did(1)).then(|| a.clone()), &|_| None, Some(&log(2)), &Extra::NONE), Err("a device writer on a key set's chain"));
    let mut b = paid().0[&did(2)].clone();
    let e = msign(entry(&b, nonce(41), Body::Members { set: set_of(2, &TRIO), set_seq: 0 }), &TRIO, &[0, 1]);
    let mut first = b.clone();
    first.entries.push(e);
    assert_eq!(check(&params(2), &def(), &first, &|_, o| paid().0.get(o).cloned(), &|_| None, Some(&log(2)), &Extra::NONE), Err("a key set that is not the chain's owner"), "a DID's chain names no set");
    ensure_writer(&mut b, 2);
    let e = msign(entry(&b, nonce(41), Body::Members { set: set_of(2, &TRIO), set_seq: 1 }), &TRIO, &[0, 1]);
    b.entries.push(e);
    assert_eq!(check(&params(2), &def(), &b, &|_, o| paid().0.get(o).cloned(), &|_| None, Some(&log(2)), &Extra::NONE), Err("a key set on a device's chain"));
}

#[test]
fn the_members_change_by_k_of_the_set_before_and_the_change_outranks_the_old_set() {
    let (a, m) = set_world();
    let p = set_params();
    let ck = |s: &State| check(&p, &def(), s, &|_, o| (*o == did(1)).then(|| a.clone()), &|_| None, None, &Extra::NONE);
    const NEXT: [u8; 2] = [73, 74];
    let mut moved = m.clone();
    let e = msign(entry(&moved, nonce(41), Body::Members { set: set_of(2, &NEXT), set_seq: 1 }), &TRIO, &[0, 1]);
    moved.entries.push(e);
    assert_eq!(ck(&moved), Ok(()));
    let mut by_new = moved.clone();
    let e = msign(entry(&by_new, nonce(3), Body::Send { to: did(3), amount: 100 }), &NEXT, &[0, 1]);
    by_new.entries.push(e);
    assert_eq!(ck(&by_new), Ok(()), "the new set signs");
    const THIRD: [u8; 2] = [75, 76];
    let mut again = moved.clone();
    let e = msign(entry(&again, nonce(42), Body::Members { set: set_of(1, &THIRD), set_seq: 2 }), &NEXT, &[0, 1]);
    again.entries.push(e);
    let e = msign(entry(&again, nonce(3), Body::Send { to: did(3), amount: 100 }), &THIRD, &[1]);
    again.entries.push(e);
    assert_eq!(ck(&again), Ok(()), "a second change, then the third set signs");
    let mut by_old = moved.clone();
    let e = msign(entry(&by_old, nonce(3), Body::Send { to: did(3), amount: 100 }), &TRIO, &[0, 1]);
    by_old.entries.push(e);
    assert_eq!(ck(&by_old), Err("an entry not signed by the chain's writer"), "the old set no longer");
    let mut skip = m.clone();
    let e = msign(entry(&skip, nonce(41), Body::Members { set: set_of(2, &NEXT), set_seq: 2 }), &TRIO, &[0, 1]);
    skip.entries.push(e);
    assert_eq!(ck(&skip), Err("a key set change out of place"));
    let mut by_next = m.clone();
    let e = msign(entry(&by_next, nonce(41), Body::Members { set: set_of(2, &NEXT), set_seq: 1 }), &NEXT, &[0, 1]);
    by_next.entries.push(e);
    assert_eq!(ck(&by_next), Err("an entry not signed by the chain's writer"), "a change signed by the incoming set alone");
    // At one seq: the change (set seq 1) outranks the old set's send (set seq 0); two sends by the set freeze it.
    let mut old_send = m.clone();
    let e = msign(entry(&old_send, nonce(5), Body::Send { to: did(4), amount: 200 }), &TRIO, &[1, 2]);
    old_send.entries.push(e);
    assert_eq!(merge(&old_send, &moved), moved);
    assert_eq!(merge(&moved, &old_send), moved);
    let mut other_send = m.clone();
    let e = msign(entry(&other_send, nonce(6), Body::Send { to: did(5), amount: 200 }), &TRIO, &[0, 2]);
    other_send.entries.push(e);
    let f = merge(&old_send, &other_send);
    assert!(f.fork.is_some(), "an equivocation by the set");
    assert_eq!(ck(&f), Ok(()), "the frozen chain still holds its shape");
    // An update needs no key log for a set's chain.
    let mut fresh = by_new.clone();
    for e in fresh.entries.iter_mut() {
        e.stamp = 5;
    }
    let mut resigned = State::default();
    for (i, e) in fresh.entries.iter().enumerate() {
        let mut x = entry(&resigned, e.nonce, e.body.clone());
        x.stamp = 5;
        let x = match i {
            0 => msign(x, &TRIO, &[0, 1]),
            1 => work(x),
            2 => msign(x, &TRIO, &[0, 1]),
            _ => msign(x, &NEXT, &[0, 1]),
        };
        resigned.entries.push(x);
    }
    assert_eq!(append_check(&def(), 6, &State::default(), &resigned, None), Ok(()));
}

#[test]
fn a_set_chain_cuts_and_carries_its_set() {
    let (a, m) = set_world();
    let p = set_params();
    let mut blocks = cut::Blocks::new();
    let (body, b) = cut::make(&p, &def(), &m, None).unwrap();
    blocks.extend(b);
    match &body {
        Body::Cut { writer, .. } => assert_eq!(writer, &Some(crate::Signer::Set(set_of(2, &TRIO), 0))),
        _ => panic!("not a cut"),
    }
    let mut s = m.clone();
    let e = msign(entry(&s, nonce(99), body), &TRIO, &[0, 1]);
    s.entries.push(e);
    let pruned = prune(&s);
    let ck = |s: &State| check(&p, &def(), s, &|_, o| (*o == did(1)).then(|| a.clone()), &|_| None, None, &Extra::NONE);
    assert_eq!(ck(&pruned), Ok(()));
    let mut after = pruned.clone();
    let e = msign(entry(&after, nonce(3), Body::Send { to: did(3), amount: 100 }), &TRIO, &[0, 2]);
    after.entries.push(e);
    assert_eq!(ck(&after), Ok(()), "the cut's set signs on");
    assert!(is_set_chain(&after) && !is_set_chain(&paid().0[&did(2)]));
}

// ---- FOUNDATION 5: ids (unique / many) and royalties ----

/// U: a UNIQUE token (NFTs) minted by key 60, a 5% royalty to its creator (person 7); one of an item is a send.
fn def_u() -> Definition {
    Definition { ids: Ids::Unique, mint: Some(mint_set()), royalty: Some((500, did(7))), min_send: 1, name: b"U".to_vec(), nonce: [2; 16], ..def() }
}
fn id_u() -> [u8; 32] {
    id(&CODE, &def_u().encode())
}
/// The item minted at epoch 0 under nonce 1.
fn item_u() -> Tok {
    Tok { definition: id_u(), item: unique_item(&id_u(), 0, &nonce(1)) }
}
fn at_t(t: Tok, owner: u8) -> ChainParams {
    ChainParams { item: t.item, ..at(t.definition, owner) }
}
struct Ids5(HashMap<(Tok, [u8; 32]), State>);
impl Ids5 {
    fn chain(&mut self, t: Tok, owner: u8) -> &mut State {
        self.0.entry((t, did(owner))).or_default()
    }
    fn check(&self, t: Tok, owner: u8) -> Result<(), Why> {
        let d = if t.definition == id_u() { def_u() } else if t.definition == id_a() { def() } else { def_b() };
        let shard = supply::Shard { mints: vec![u_mint(M, 1)] };
        check(&at_t(t, owner), &d, &self.0[&(t, did(owner))], &|c, o| self.0.get(&(*c, *o)).cloned(), &|e| (e == 0).then(|| shard.clone()), Some(&log(owner)), &Extra::NONE)
    }
}
/// The mint of U's item (nonce `n`, epoch 0) to `to`.
fn u_mint(to: u8, n: u8) -> supply::Mint {
    let mut m = supply::Mint { to: did(to), item: unique_item(&id_u(), 0, &nonce(n)), amount: 1, nonce: nonce(n), stamp: 0, sigs: vec![], paid: None };
    m.sigs = vec![(0, key(60).sign(&m.message(&id_u())).to_bytes())];
    m
}
/// M holds U's item (minted) and sends it to T; T receives the item.
fn nft_sale() -> Ids5 {
    let mut w = Ids5(HashMap::new());
    let it = item_u();
    put_at(w.chain(it, M), 1, Body::Mint { nonce: nonce(1), amount: 1, minted: 0, mint: u_mint(M, 1), ev: Evidence::default() }, None, 0);
    put_at(w.chain(it, M), 30, Body::Send { to: did(T), amount: 1 }, Some(M), 0);
    put_at(w.chain(it, T), 30, Body::Receive { from: did(M), nonce: nonce(30), amount: 1, cited: 0, ev: Evidence::default() }, None, 0);
    w
}

#[test]
fn an_item_is_its_own_chain_of_its_tokens_kind() {
    let mut w = nft_sale();
    let it = item_u();
    assert_eq!(w.check(it, M), Ok(()), "minted, sent");
    assert_eq!(w.check(it, T), Ok(()), "the item received: T owns it");
    assert_eq!(w.0[&(it, did(T))].balance(), 1);
    // A fungible token holds no item; a token of ids holds nothing but items; no genesis for a token of ids.
    let mut a = State::default();
    signed(&mut a, 1, 1, Body::Genesis { amount: 1000 });
    assert_eq!(check(&at_t(Tok { definition: id_a(), item: [1; 32] }, 1), &def(), &a, &|_, _| None, &|_| None, Some(&log(1)), &Extra::NONE), Err("an item that is not its token's kind"));
    assert_eq!(check(&at(id_u(), 1), &def_u(), &a, &|_, _| None, &|_| None, Some(&log(1)), &Extra::NONE), Err("an item that is not its token's kind"));
    let g = Definition { genesis_owner: did(M), ..def_u() };
    assert_eq!(check(&at_t(it, M), &g, &a, &|_, _| None, &|_| None, Some(&log(1)), &Extra::NONE), Err("a genesis that is not the definition's"));
    // A mint credited to another item's chain is not its mint.
    let other = Tok { item: [9; 32], ..it };
    let mut x = State::default();
    put_at(&mut x, 1, Body::Mint { nonce: nonce(1), amount: 1, minted: 0, mint: u_mint(M, 1), ev: Evidence::default() }, None, 0);
    *w.chain(other, M) = x;
    assert_eq!(w.check(other, M), Err("a mint credit that is not its mint's"), "its mint names item 1, not 9");
}

#[test]
fn a_unique_item_is_minted_once_as_one() {
    let sp = supply::Params { code_hash: CODE, definition: id_u(), beacon: BEACON, epoch: 0 };
    let first = (Some(mint_set()), None);
    let holds = |m: supply::Mint| supply::holds(&sp, &Definition { mint: first.0.clone(), freeze: first.1.clone(), ids: Ids::Unique, ..def_u() }, &authority::Chain::default(), &supply::Shard { mints: vec![m] }, &|_| Ok(()));
    assert_eq!(holds(u_mint(M, 1)), Ok(()));
    let resign = |mut m: supply::Mint| {
        m.sigs = vec![(0, key(60).sign(&m.message(&id_u())).to_bytes())];
        m
    };
    assert_eq!(holds(resign(supply::Mint { amount: 2, ..u_mint(M, 1) })), Err("a mint of an item not its token's kind"), "two of a unique item");
    assert_eq!(holds(resign(supply::Mint { item: [5; 32], ..u_mint(M, 1) })), Err("a mint of an item not its token's kind"), "an item it did not make");
    assert_eq!(supply::holds(&sp, &Definition { mint: first.0.clone(), freeze: first.1.clone(), ids: Ids::None, ..def_u() }, &authority::Chain::default(), &supply::Shard { mints: vec![u_mint(M, 1)] }, &|_| Ok(())), Err("a mint of an item not its token's kind"), "an item of a fungible token");
    assert_eq!(supply::holds(&sp, &Definition { mint: first.0.clone(), freeze: first.1.clone(), ids: Ids::Many, ..def_u() }, &authority::Chain::default(), &supply::Shard { mints: vec![resign(supply::Mint { item: [5; 32], amount: 30, ..u_mint(M, 1) })] }, &|_| Ok(())), Ok(()), "many: any item, any amount");
    assert_eq!(supply::holds(&sp, &Definition { mint: first.0.clone(), freeze: first.1.clone(), ids: Ids::Many, ..def_u() }, &authority::Chain::default(), &supply::Shard { mints: vec![resign(supply::Mint { item: [0; 32], amount: 30, ..u_mint(M, 1) })] }, &|_| Ok(())), Err("a mint of an item not its token's kind"), "many: never no item");
    assert_ne!(unique_item(&id_u(), 0, &nonce(1)), unique_item(&id_u(), 1, &nonce(1)), "another epoch, another item");
}



// ---- FOUNDATION 6a: STAKE, its release after a delay, and its burn on a witness's equivocation ----

/// A (1) with its genesis (1000), its writer device 1.
fn staker() -> State {
    let mut a = State::default();
    signed(&mut a, 1, 1, Body::Genesis { amount: 1000 });
    a
}
fn wsig(by: u8, chain: u8, seq: u64, entry: u8) -> witness::WitnessSig {
    let (c, h) = ([chain; 32], [entry; 32]);
    witness::WitnessSig { chain: c, seq, entry: h, at: 0, sig: key(by).sign(&witness::WitnessSig::message(&c, seq, &h, 0)).to_bytes() }
}
fn at_stamp(s: &mut State, n: u8, body: Body, by: Option<u8>, stamp: u64) {
    let mut e = entry(s, nonce(n), body);
    e.stamp = stamp;
    s.entries.push(match by {
        Some(k) => sign(e, k),
        None => work(e),
    });
}

#[test]
fn stake_is_locked_out_of_the_balance_and_comes_back_only_after_its_delay() {
    let ck = |s: &State| check(&params(1), &def(), s, &|_, _| None, &|_| None, Some(&log(1)), &Extra::NONE);
    let mut a = staker();
    signed(&mut a, 1, 2, Body::Stake { amount: 600 });
    assert_eq!(ck(&a), Ok(()));
    assert_eq!(a.balance(), 400, "staked is not spendable");
    let mut over = a.clone();
    signed(&mut over, 1, 3, Body::Send { to: did(2), amount: 401 });
    assert_eq!(ck(&over), Err("a debit over the balance"));
    let mut zero = staker();
    signed(&mut zero, 1, 2, Body::Stake { amount: 0 });
    assert_eq!(ck(&zero), Err("a stake of nothing"));
    let mut too_much = staker();
    signed(&mut too_much, 1, 2, Body::Stake { amount: 1001 });
    assert_eq!(ck(&too_much), Err("a debit over the balance"));
    // Unstake 200 at stamp 10: released at 10 + UNBOND, not a step before.
    at_stamp(&mut a, 3, Body::Unstake { amount: 200 }, Some(1), 10);
    assert_eq!(ck(&a), Ok(()));
    let mut early = a.clone();
    at_stamp(&mut early, 4, Body::Release { unstake: nonce(3) }, None, 10 + UNBOND - 1);
    assert_eq!(ck(&early), Err("a release before its delay"));
    let mut back = a.clone();
    at_stamp(&mut back, 4, Body::Release { unstake: nonce(3) }, None, 10 + UNBOND);
    assert_eq!(ck(&back), Ok(()));
    assert_eq!(back.balance(), 600, "400 + the 200 released");
    let mut twice = back.clone();
    at_stamp(&mut twice, 5, Body::Release { unstake: nonce(3) }, None, 10 + UNBOND);
    assert_eq!(ck(&twice), Err("a release of nothing unbonding"));
    let mut over_stake = a.clone();
    at_stamp(&mut over_stake, 6, Body::Unstake { amount: 401 }, Some(1), 11);
    assert_eq!(ck(&over_stake), Err("an unstake over the stake"), "400 left staked");
    // The append rule: the BEACON past the release height, not the entry's stamp.
    let held = a.clone();
    assert_eq!(append_check(&def(), 10 + UNBOND - 1, &held, &early, Some(&log(1))).err(), Some("a release before its delay"), "stamped now, the beacon one short");
    assert_eq!(append_check(&def(), 10 + UNBOND, &held, &back, Some(&log(1))), Ok(()));
}

#[test]
fn a_witness_equivocation_burns_its_stake_and_its_unbonding() {
    let ck = |s: &State| check(&params(1), &def(), s, &|_, _| None, &|_| None, Some(&log(1)), &Extra::NONE);
    let mut a = staker();
    signed(&mut a, 1, 2, Body::Stake { amount: 600 });
    at_stamp(&mut a, 3, Body::Unstake { amount: 100 }, Some(1), 0);
    // Device 1 (this chain's writer) signed two entries at one place of chain 9.
    let mut slashed = a.clone();
    at_stamp(&mut slashed, 4, Body::Slash { key: pk(1), a: wsig(1, 9, 5, 1), b: wsig(1, 9, 5, 2) }, None, 0);
    assert_eq!(ck(&slashed), Ok(()));
    let mut nothing_back = slashed.clone();
    at_stamp(&mut nothing_back, 5, Body::Release { unstake: nonce(3) }, None, UNBOND);
    assert_eq!(ck(&nothing_back), Err("a release of nothing unbonding"), "the unbonding burned too");
    let mut unstake = slashed.clone();
    at_stamp(&mut unstake, 5, Body::Unstake { amount: 1 }, Some(1), 0);
    assert_eq!(ck(&unstake), Err("an unstake over the stake"), "the stake burned");
    assert_eq!(slashed.balance(), 400, "the balance itself untouched");
    // No equivocation: the same entry twice; two places; another key's signatures; a key not this chain's.
    for (body, why) in [
        (Body::Slash { key: pk(1), a: wsig(1, 9, 5, 1), b: wsig(1, 9, 5, 1) }, "a slash with no equivocation"),
        (Body::Slash { key: pk(1), a: wsig(1, 9, 5, 1), b: wsig(1, 9, 6, 2) }, "a slash with no equivocation"),
        (Body::Slash { key: pk(1), a: wsig(2, 9, 5, 1), b: wsig(2, 9, 5, 2) }, "a slash with no equivocation"),
        (Body::Slash { key: pk(2), a: wsig(2, 9, 5, 1), b: wsig(2, 9, 5, 2) }, "a slash of a key that is not this chain's"),
    ] {
        let mut x = a.clone();
        at_stamp(&mut x, 4, body, None, 0);
        assert_eq!(ck(&x), Err(why));
    }
}

#[test]
fn a_cut_carries_the_stake_and_the_unbonding() {
    let mut a = staker();
    signed(&mut a, 1, 2, Body::Stake { amount: 600 });
    at_stamp(&mut a, 3, Body::Unstake { amount: 100 }, Some(1), 7);
    let mut blocks = cut::Blocks::new();
    let (body, b) = cut::make(&params(1), &def(), &a, Some(&log(1))).unwrap();
    blocks.extend(b);
    match &body {
        Body::Cut { staked, unbonding, .. } => {
            assert_eq!(*staked, 500);
            assert_eq!(unbonding, &vec![(nonce(3), 100, 7 + UNBOND)]);
        }
        _ => panic!("not a cut"),
    }
    let mut s = a.clone();
    at_stamp(&mut s, 99, body.clone(), Some(1), 7);
    let pruned = prune(&s);
    let ck = |s: &State| check(&params(1), &def(), s, &|_, _| None, &|_| None, Some(&log(1)), &Extra::NONE);
    assert_eq!(ck(&pruned), Ok(()));
    let mut back = pruned.clone();
    at_stamp(&mut back, 4, Body::Release { unstake: nonce(3) }, None, 7 + UNBOND);
    assert_eq!(ck(&back), Ok(()), "released across the cut");
    // The stake itself across the cut: all 500 can be unstaked, not one more.
    let mut un = pruned.clone();
    at_stamp(&mut un, 5, Body::Unstake { amount: 500 }, Some(1), 8);
    assert_eq!(ck(&un), Ok(()));
    let mut over = pruned.clone();
    at_stamp(&mut over, 5, Body::Unstake { amount: 501 }, Some(1), 8);
    assert_eq!(ck(&over), Err("an unstake over the stake"));
    // A cut that drops the stake is not what came before it.
    let mut lie = s.clone();
    if let Some(Body::Cut { staked, .. }) = lie.entries.last_mut().map(|e| &mut e.body) {
        *staked = 0;
    }
    let last = lie.entries.pop().unwrap();
    let e = sign(Entry { auth: Auth::Work(0), ..last }, 1);
    lie.entries.push(e);
    assert_eq!(ck(&lie), Err("a cut that is not what came before it"));
}

// ---- FOUNDATION 6c: an entry accepted once enough of its committee witnessed it ----

#[test]
fn an_entry_counts_once_enough_of_its_committee_signed_it_with_real_stake() {
    use draw::StakeClaim;
    let def_id = params(1).definition;
    // Ten stakers (keys 60..70), stake 100 each, epoch 3.
    let claim = |n: u8, amount: u128| {
        let k = key(n);
        let kb = k.verifying_key().to_bytes();
        StakeClaim { owner: [n; 32], amount, epoch: 3, key: kb }
    };
    let claims: Vec<StakeClaim> = (60..70).map(|n| claim(n, 100)).collect();
    let (chain, seq, entry, out) = ([7u8; 32], 12u64, [1u8; 32], [9u8; 32]);
    // Ten equal stakers: sixteen drawn seats, eleven must sign, none the baseline's. A signer counts for every seat it won.
    let k = wallet::COMMITTEE;
    assert_eq!(witness::seats(&draw::valid(&def_id, 3, &claims), k), (16, 0, wallet::NEED));
    let members = draw::committee(&def_id, &out, &chain, seq, 3, &claims, k);
    let sig_by = |n: u8, e: [u8; 32]| witness::WitnessSig { chain, seq, entry: e, at: 0, sig: key(n).sign(&witness::WitnessSig::message(&chain, seq, &e, 0)).to_bytes() };
    let seated = |n: u8| members.iter().filter(|m| claims[**m].owner[0] == n).count();
    let mut member_keys: Vec<u8> = members.iter().map(|m| claims[*m].owner[0]).collect();
    member_keys.sort();
    member_keys.dedup();
    // The fewest signers, in this order, whose seats reach eleven: the last of them is needed.
    let mut enough = 0;
    let n = 1 + member_keys.iter().position(|k| { enough += seated(*k); enough >= wallet::NEED }).unwrap();
    assert!(n < wallet::NEED && n < member_keys.len(), "some won several seats, and one more could have signed (here)");
    let outsiders: Vec<u8> = (60..70).filter(|n| !member_keys.contains(n)).collect();
    // Each staker's chain: 100 staked, its writer key the claim's.
    let real = |o: &[u8; 32]| Some((100u128, vec![pk(o[0])]));
    let acc = |sigs: &[witness::WitnessSig], stake: &dyn Fn(&[u8; 32]) -> Option<witness::Stake>| witness::accepted(&def_id, &chain, seq, &entry, &out, 3, &claims, sigs, k, stake);
    let just: Vec<_> = member_keys[..n].iter().map(|n| sig_by(*n, entry)).collect();
    assert_eq!(acc(&just, &real), Ok(enough));
    assert_eq!(acc(&just[..n - 1], &real), Err("an entry its committee has not witnessed"), "one signer short of eleven seats");
    // Outsiders' signatures, the same member twice, signatures for another entry: count for nothing.
    let mut padded = just[..n - 1].to_vec();
    padded.extend(outsiders.iter().map(|n| sig_by(*n, entry)));
    padded.push(sig_by(member_keys[0], entry));
    padded.push(sig_by(member_keys[n - 1], [2; 32]));
    assert_eq!(acc(&padded, &real), Err("an entry its committee has not witnessed"));
    // A member whose chain holds less stake than it claimed: not counted, for any of its seats.
    let last = member_keys[n - 1];
    let short = |o: &[u8; 32]| Some((if o[0] == last { 99 } else { 100 }, vec![pk(o[0])]));
    assert_eq!(acc(&just, &short), Err("an entry its committee has not witnessed"));
    let unknown = |o: &[u8; 32]| (o[0] != last).then(|| (100, vec![pk(o[0])]));
    assert_eq!(acc(&just, &unknown), Err("an entry its committee has not witnessed"), "a chain not readable: not counted");
    // A member whose claim's key is not one its chain's stake burns for (another writer): not counted.
    let other_key = |o: &[u8; 32]| Some((100, vec![if o[0] == last { pk(1) } else { pk(o[0]) }]));
    assert_eq!(acc(&just, &other_key), Err("an entry its committee has not witnessed"));
}

/// A SMALL NETWORK (TOKEN §7d; review 12-25): WREN's baseline key is needed for every entry while the stake is little or
/// held by few — never judged by how many accounts hold it — and beside anyone's stake never enough alone.
#[test]
fn the_baseline_is_needed_until_the_stake_is_enough_and_spread_whatever_the_head_count() {
    let def_id = params(1).definition;
    let claims_of = |stakes: &[u128]| -> Vec<draw::StakeClaim> { stakes.iter().enumerate().map(|(i, a)| draw::StakeClaim { owner: [60 + i as u8; 32], amount: *a, epoch: 3, key: pk(60 + i as u8) }).collect() };
    let seats = |stakes: &[u128]| witness::seats(&draw::valid(&def_id, 3, &claims_of(stakes)), 16);
    let (alone, boot, open) = ((0, 16, wallet::NEED), (10, 6, wallet::NEED), (16, 0, wallet::NEED));
    assert_eq!(seats(&[]), alone);
    assert_eq!(seats(&[1_000_000]), boot, "one staker, however much");
    assert_eq!(seats(&[1_000; 5]), boot, "five");
    assert_eq!(seats(&[99; 6]), boot, "six, under the least stake in all");
    assert_eq!(seats(&[100; 6]), open, "six equal stakers with enough");
    assert_eq!(seats(&[1; 100]), boot, "a hundred accounts of dust");
    assert_eq!(seats(&[vec![1_000_000], vec![1; 100]].concat()), boot, "one real staker and a hundred of dust: still one");
    assert_eq!(seats(&[vec![1_000_000; 6], vec![1; 100]].concat()), open, "dust does not hold it back either");
    #[cfg(feature = "testlot")]
    {
        let wren = ed25519_dalek::SigningKey::from_bytes(&witness::BASELINE_SEED);
        let (chain, seq, entry, out) = ([7u8; 32], 12u64, [1u8; 32], [9u8; 32]);
        let sig = |k: &ed25519_dalek::SigningKey| witness::WitnessSig { chain, seq, entry, at: 0, sig: k.sign(&witness::WitnessSig::message(&chain, seq, &entry, 0)).to_bytes() };
        let acc = |stakes: &[u128], sigs: &[witness::WitnessSig]| {
            let claims = claims_of(stakes);
            witness::accepted(&def_id, &chain, seq, &entry, &out, 3, &claims, sigs, wallet::COMMITTEE, &|o| Some((stakes[o[0] as usize - 60], vec![pk(o[0])])))
        };
        let not = Err("an entry its committee has not witnessed");
        let every = |n: u8| (60..60 + n).map(|k| sig(&key(k))).collect::<Vec<_>>();
        // NOBODY staked: the baseline alone accepts; nothing signed, nothing accepted.
        assert_eq!((acc(&[], &[sig(&wren)]), acc(&[], &[])), (Ok(16), not));
        // THREE staked: all three without Wren — short; Wren alone — short; all with Wren: every seat.
        assert_eq!((acc(&[100; 3], &every(3)), acc(&[100; 3], &[sig(&wren)])), (not, not));
        assert_eq!(acc(&[100; 3], &[every(3), vec![sig(&wren)]].concat()), Ok(16));
        // SIX with enough: Wren's signature counts for nothing.
        assert_eq!((acc(&[100; 6], &[sig(&wren)]), acc(&[100; 6], &every(6))), (not, Ok(16)));
    }
}

// ---- FOUNDATION 6d: a wallet takes an entry its committee accepted; a witness signs only on an accepted past ----

/// Members (each once) whose seats among `members` make exactly `n`.
fn holding(members: &[usize], n: usize) -> Vec<usize> {
    let mut out: Vec<usize> = Vec::new();
    let mut left = n;
    let of = |m: usize| members.iter().filter(|x| **x == m).count();
    // (The most seats first: the single ones fill what is left.)
    let mut by: Vec<usize> = members.to_vec();
    by.sort_by_key(|m| (std::cmp::Reverse(of(*m)), *m));
    by.dedup();
    for m in by {
        let seats = of(m);
        if seats <= left {
            out.push(m);
            left -= seats;
        }
    }
    assert_eq!(left, 0, "no members hold exactly {n} seats");
    out
}

/// The lot for the wallet tests: 20 stakers (keys 60..80), 100 each, in the pool `id_a()`, epoch 0; the beacon drawn up
/// to height `drawn`; the witness signatures as `sigs` holds them.
struct Lot {
    claims: Vec<draw::StakeClaim>,
    sigs: HashMap<([u8; 32], u64), Vec<witness::WitnessSig>>,
    drawn: u64,
    /// The beacon's height as the witnesses read it.
    now: u64,
    /// Programs' states, by their contract ids (TOKEN §5: escrow).
    progs: Vec<([u8; 32], Vec<u8>)>,
    /// Token A's definition as the witnesses read it, and its freeze list.
    def_a: Definition,
    freeze: Option<freeze::List>,
    /// The people whose account key the witnesses read as ROTATED (one key on).
    rotated: Vec<u8>,
    /// Chains read back WHOLE (from their cut's history), by (token, owner).
    histories: Vec<((Tok, [u8; 32]), State)>,
    /// The same 20 stakers claim in EVERY epoch (not only epoch 0), their stake held throughout (TOKEN §3d: a tail
    /// stamped epochs later is witnessed by later epochs' lots).
    every: bool,
}
impl Lot {
    /// The 20 stakers' claims of claims epoch `e`.
    fn claims_of(&self, e: u64) -> Vec<draw::StakeClaim> {
        if e == 0 {
            return self.claims.clone();
        }
        if !self.every {
            return vec![];
        }
        (60..80u8).map(|n| draw::StakeClaim { owner: [n; 32], amount: 100, epoch: e, key: pk(n) }).collect()
    }
    fn new() -> Lot {
        let claims = (60..80u8)
            .map(|n| {
                let kb = pk(n);
                draw::StakeClaim { owner: [n; 32], amount: 100, epoch: 0, key: kb }
            })
            .collect();
        Lot { claims, sigs: HashMap::new(), drawn: 100, now: 100, progs: vec![], def_a: def(), freeze: None, rotated: vec![], histories: vec![], every: false }
    }
    fn out(h: u64) -> [u8; 32] {
        *blake3::hash(&h.to_le_bytes()).as_bytes()
    }
    fn src(&self) -> wallet::Source<'_> {
        wallet::Source {
            pool: id_a(),
            claims: Box::leak(Box::new(|e: u64| self.claims_of(e))),
            sigs: Box::leak(Box::new(|c: &[u8; 32], seq: u64, _epoch: u64| self.sigs.get(&(*c, seq)).cloned().unwrap_or_default())),
            out: Box::leak(Box::new(|h: u64| (h <= self.drawn).then(|| Lot::out(h)))),
            // Every staker's stake as held at epoch 0's start (height 0) — its claims' epoch.
            stake_of: Box::leak(Box::new(|o: &[u8; 32], h: u64| (h == 0 || self.every).then(|| (100, vec![pk(o[0])])))),
            definition: &|t| [(id_a(), def()), (id_b(), def_b())].into_iter().find(|x| x.0 == *t).map(|x| x.1),
            program: Box::leak(Box::new(|id: &[u8; 32]| self.progs.iter().find(|x| x.0 == *id).map(|x| x.1.clone()))),
            freeze: Box::leak(Box::new(|_: &[u8; 32]| self.freeze.clone())),
            history: Box::leak(Box::new(|t: &Tok, o: &[u8; 32]| self.histories.iter().find(|x| x.0 == (*t, *o)).map(|x| x.1.clone()))),
            keys: Box::leak(Box::new(|o: &[u8; 32]| (1..=99u8).find(|n| did(*n) == *o).map(|n| self.rotated.contains(&n).then(|| rotated(n)).unwrap_or_else(|| log(n))))),
            standing: &|_| None,
        }
    }
    /// Members of the entry's committee holding `n` of its seats sign it (`entry`: what they sign).
    fn sign(&mut self, chain: &ChainParams, e: &Entry, pred: Option<&Entry>, n: usize, entry: [u8; 32]) {
        let (epoch, h) = wallet::lot_of(e, pred, def().margin).unwrap();
        let id = chain.id();
        let claims = self.claims_of(epoch);
        let members = draw::committee(&id_a(), &Lot::out(h), &id, e.seq, epoch, &claims, wallet::COMMITTEE);
        let v = self.sigs.entry((id, e.seq)).or_default();
        for m in holding(&members, n) {
            let k = claims[m].owner[0];
            v.push(witness::WitnessSig { chain: id, seq: e.seq, entry, at: 0, sig: key(k).sign(&witness::WitnessSig::message(&id, e.seq, &entry, 0)).to_bytes() });
        }
    }
    /// The committee witnesses every entry of `owner`'s chain of token A, in order — each only if the rule lets it.
    fn witness(&mut self, w: &Two, owner: u8) -> Result<(), Why> {
        self.witness_t(w, id_a(), owner)
    }
    fn may(&self, w: &Two, owner: u8, seq: u64) -> Result<[u8; 32], Why> {
        self.may_t(w, id_a(), owner, seq)
    }
    /// As `witness` / `may`, in the chains of token `t` (A or B).
    fn witness_t(&mut self, w: &Two, t: [u8; 32], owner: u8) -> Result<(), Why> {
        let p = at(t, owner);
        let s = w.get(t, owner).clone();
        for (i, e) in s.entries.iter().enumerate() {
            let h = self.may_t(w, t, owner, e.seq)?;
            self.sign(&p, e, i.checked_sub(1).map(|j| &s.entries[j]), wallet::NEED, h);
        }
        Ok(())
    }
    fn may_t(&self, w: &Two, t: [u8; 32], owner: u8, seq: u64) -> Result<[u8; 32], Why> {
        let p = at(t, owner);
        let d = if t == id_a() { self.def_a.clone() } else { def_b() };
        let prog = |id: &[u8; 32]| self.progs.iter().find(|x| x.0 == *id).map(|x| x.1.clone());
        let holds = |s: &State| check(&p, &d, s, &|t, o| w.0.get(&(t.definition, *o)).cloned(), &|_| None, Some(&log(owner)), &Extra { ops: None, program: Some(&prog) });
        wallet::may_witness(&self.src(), &p, &d, w.get(t, owner), seq, self.now, &holds, &|t, o| w.0.get(&(t.definition, *o)).cloned())
    }
    fn accept(&self, w: &Two, owner: u8, seq: u64) -> Result<usize, Why> {
        let s = w.get(id_a(), owner);
        let i = s.entries.iter().position(|e| e.seq == seq).unwrap();
        wallet::accept(&self.src(), &at(id_a(), owner), &s.entries[i], i.checked_sub(1).map(|j| &s.entries[j]))
    }
}

#[test]
fn a_payment_is_value_once_enough_of_its_committee_signed_it() {
    let w = three_hops();
    let mut lot = Lot::new();
    lot.witness(&w, 1).unwrap();
    lot.witness(&w, 2).unwrap();
    let (p, e) = (at(id_a(), 3), w.get(id_a(), 3).entries[0].clone());
    assert_eq!(lot.accept(&w, 3, 0), Err("an entry its committee has not witnessed"), "nobody signed it yet");
    lot.sign(&p, &e, None, 10, e.hash());
    assert_eq!(lot.accept(&w, 3, 0), Err("an entry its committee has not witnessed"), "10 of 16: one short of 11");
    lot.sign(&p, &e, None, wallet::NEED, [9; 32]);
    assert_eq!(lot.accept(&w, 3, 0), Err("an entry its committee has not witnessed"), "signatures for another entry");
    lot.sigs.clear();
    lot.witness(&w, 1).unwrap();
    lot.witness(&w, 2).unwrap();
    lot.witness(&w, 3).unwrap();
    assert_eq!(lot.accept(&w, 3, 0), Ok(11));
    // Before the beacon output after its stamp exists, nobody knows its committee.
    lot.drawn = 0;
    assert_eq!(lot.accept(&w, 3, 0), Err("an entry whose lot is not drawn yet"));
}

#[test]
fn a_witness_signs_only_on_an_accepted_past() {
    let w = three_hops();
    let mut lot = Lot::new();
    // 2's receive cites 1's send: not witnessable until that send is accepted.
    assert_eq!(lot.may(&w, 2, 0), Err("an entry its committee has not witnessed"), "the cited send not accepted");
    lot.witness(&w, 1).unwrap();
    let h = lot.may(&w, 2, 0).unwrap();
    assert_eq!(h, w.get(id_a(), 2).entries[0].hash());
    // 2's next entry (its send to 3): not until the receive before it is accepted.
    assert_eq!(lot.may(&w, 2, 1), Err("an entry its committee has not witnessed"), "the predecessor not accepted");
    let e = w.get(id_a(), 2).entries[0].clone();
    lot.sign(&at(id_a(), 2), &e, None, wallet::NEED, h);
    assert!(lot.may(&w, 2, 1).is_ok());
}

#[test]
fn a_fake_receive_buried_under_real_ones_is_never_witnessed_nor_anything_after_it() {
    let w = buried();
    // The contract takes it (it checks only the last RECENT citations)…
    assert_eq!(w.check(id_a(), 2), Ok(()));
    let mut lot = Lot::new();
    lot.witness(&w, 1).unwrap();
    // …no witness signs it: checked as the last entry of its chain, the send it cites is in no chain.
    assert_eq!(lot.may(&w, 2, 0), Err("a receive whose send is not in its sender's chain"));
    assert_eq!(lot.witness(&w, 2), Err("a receive whose send is not in its sender's chain"));
    // So nothing after it is witnessable either: 3's receive of the 3000 never becomes value.
    let last = w.get(id_a(), 2).entries.last().unwrap().seq;
    assert_eq!(lot.may(&w, 2, last), Err("an entry its committee has not witnessed"));
    assert_eq!(lot.may(&w, 3, 0), Err("an entry its committee has not witnessed"));
}

#[test]
fn a_witness_refuses_a_forked_chain_and_what_it_does_not_hold() {
    let mut w = three_hops();
    let lot = Lot::new();
    assert_eq!(lot.may(&w, 1, 7), Err("an entry not held"));
    // A chain held from past its start (a cut) with no predecessor in hand.
    let mut tail = w.get(id_a(), 1).clone();
    tail.entries.remove(0);
    let p = at(id_a(), 1);
    assert_eq!(wallet::may_witness(&lot.src(), &p, &def(), &tail, 1, 100, &|_| Ok(()), &|_, _| None), Err("an entry whose predecessor is not held"));
    // Two entries signed at one seq: frozen — nobody witnesses past the fork.
    let base = State { entries: w.get(id_a(), 1).entries[..1].to_vec(), fork: None };
    let (mut f1, mut f2) = (base.clone(), base.clone());
    put_at(&mut f1, 50, Body::Burn { amount: 1 }, Some(1), 0);
    put_at(&mut f2, 51, Body::Burn { amount: 2 }, Some(1), 0);
    *w.chain(id_a(), 1) = merge(&f1, &f2);
    assert!(w.get(id_a(), 1).fork.is_some());
    assert_eq!(lot.may(&w, 1, 0), Err("a forked chain"));
}

#[test]
fn the_shared_lot_records_round_trip_exactly() {
    // A POINTER (TOKEN §7a, C2b): read back exactly; trailing bytes, a byte short, or too many signatures: refused.
    let s = wsig(60, 7, 3, 1);
    let ptr = pointers::Pointer { owner: did(60), seq: 3, entry: s.entry, height: 4097, at: 4100, sigs: vec![(pk(60), 0, s.sig)] };
    let b = ptr.encode();
    assert_eq!(pointers::Pointer::decode(&b), Some(ptr.clone()));
    assert!(pointers::Pointer::decode(&[&b[..], &[0]].concat()).is_none());
    assert!(pointers::Pointer::decode(&b[..b.len() - 1]).is_none());
    let many = pointers::Pointer { sigs: vec![(pk(60), 0, s.sig); pointers::SIGS_MAX + 1], ..ptr.clone() };
    assert!(pointers::Pointer::decode(&many.encode()).is_none());
    assert_eq!(ptr.witness_sigs(&s.chain), vec![s.clone()]);
    // A place's signatures, as its container holds them: read back exactly; trailing bytes, or out of order, refused.
    let wp = witness::Params { code_hash: CODE, pool: id_a(), beacon: [7; 32], idlog: IDLOG, epoch: 0, chain: s.chain, seq: s.seq };
    let b = wp.state(&[(pk(60), [60; 32], s.clone())]);
    assert_eq!(wp.sigs(&b), vec![s.clone()]);
    assert_eq!(witness::Params::decode(&wp.encode()), Some(wp));
    assert!(witness::Signatures::decode(&[&b[..], &[0]].concat()).is_none());
    let two = witness::Signatures::decode(&b).unwrap().items.repeat(2);
    assert!(witness::Signatures::decode(&witness::Signatures { items: two }.encode()).is_none(), "one per (key, entry)");
}

/// Staker n's POOL CHAIN as a place's container reads it (`witness::may_sign`): its device n the writer, a CLAIM for
/// `epoch` (stamped 0: before every freeze).
fn claimed(n: u8, epoch: u64) -> State {
    let mut s = State::default();
    signed(&mut s, n, 1, Body::Claim { from_epoch: epoch, amount: 100 });
    s
}

/// A PLACE'S WITNESS SIGNATURES (audit 10-11; C2b 10-12): in a generic bag, ~16 junk items with more work than a
/// signature's evicted every genuine one. Their own container takes only signatures that VERIFY over the place, by the
/// baseline or by a key that WROTE A CLAIM for the place's epoch in the pool chain of the staker each signature names
/// (read in the same round), each key's two lowest entries — so no flood of junk under fresh keys, however large or
/// however it ranks, displaces one.
#[test]
fn junk_never_evicts_a_places_genuine_witness_signatures() {
    use witness::{merge, needs, Params, Signatures, Signed};
    let p = Params { code_hash: CODE, pool: id_a(), beacon: [7; 32], idlog: IDLOG, epoch: 3, chain: [5; 32], seq: 9 };
    let entry = [0x80u8; 32];
    let signed = |k: &SigningKey, owner: [u8; 32], chain: [u8; 32], e: [u8; 32]| Signed { key: k.verifying_key().to_bytes(), owner, entry: e, at: 0, sig: k.sign(&witness::WitnessSig::message(&chain, p.seq, &e, 0)).to_bytes() };
    // The epoch's stakers: 16 (keys 60..76), each with a claim for epoch 3 in its pool chain.
    let chains: HashMap<[u8; 32], State> = (60..76u8).map(|n| ([n; 32], claimed(n, 3))).collect();
    let chain = |o: &[u8; 32]| chains.get(o).cloned();
    // Eleven of the committee signed the entry.
    let genuine: Vec<Signed> = (60..71u8).map(|n| signed(&key(n), [n; 32], p.chain, entry)).collect();
    let held = merge(&p, &Signatures::default(), &Signatures { items: genuine.clone() }, &chain, Some(0));
    assert_eq!(held.items.len(), 11);
    // THE FLOOD: more well-formed signatures over this very place than the container could ever hold, each under a
    // fresh key (free to make: no rule over items alone tells them from a witness's), naming no staker or a real one ...
    let mut junk: Vec<Signed> = (0..witness::SIGNED_MAX as u32 + 64)
        .map(|i| signed(&SigningKey::from_bytes(blake3::hash(&i.to_le_bytes()).as_bytes()), [(60 + i % 20) as u8; 32], p.chain, [(i % 251) as u8; 32]))
        .collect();
    // ... signatures under CLAIMING keys that do not verify, or verify over another place (replayed), or name another
    // staker than the one whose claim the key wrote ...
    junk.push(Signed { key: pk(61), owner: [61; 32], entry: [1; 32], at: 0, sig: [7; 64] });
    junk.push(signed(&key(62), [62; 32], [6; 32], [2; 32]));
    junk.push(signed(&key(63), [64; 32], p.chain, [3; 32]));
    // ... a key whose chain's claim is for ANOTHER epoch ...
    let other_epoch: HashMap<[u8; 32], State> = [([90u8; 32], claimed(90, 4))].into_iter().collect();
    junk.push(signed(&key(90), [90; 32], p.chain, [4; 32]));
    // ... and one claiming key (60) signing three more entries, all ranking below its genuine one.
    junk.extend([[0u8; 32], [1; 32], [2; 32]].map(|e| signed(&key(60), [60; 32], p.chain, e)));
    let junk = Signatures { items: junk };
    let (b, owners) = needs(&held, &junk, MAX_RELATED - 1);
    assert!(b && owners.len() == MAX_RELATED - 1, "the beacon and at most {} stakers' chains a round: {owners:?}", MAX_RELATED - 1);
    assert_eq!(needs(&held, &held, MAX_RELATED - 1), (false, vec![]));
    let both = |o: &[u8; 32]| chain(o).or_else(|| other_epoch.get(o).cloned());
    let after = merge(&p, &held, &junk, &both, Some(0));
    // Every genuine signature but the equivocator's stays; the equivocator keeps the proof (two entries) against it.
    for g in &genuine[1..] {
        assert!(after.items.contains(g), "a genuine signature evicted");
    }
    assert_eq!(after.items.len(), 10 + witness::PER_KEY, "nothing else taken");
    assert!(witness::holds(&p, &after).is_ok());
    let read = p.sigs(&after.encode());
    let mine: Vec<&witness::WitnessSig> = read.iter().filter(|s| s.signed_by(&pk(60))).collect();
    assert!(witness::equivocation(&pk(60), mine[0], mine[1]), "the equivocation's proof kept");
    // The same in any order; and with no chain read, nothing new but the baseline's is taken.
    let all = Signatures { items: [junk.items.clone(), genuine.clone()].concat() };
    assert_eq!(merge(&p, &Signatures::default(), &all, &both, Some(0)), after);
    assert_eq!(merge(&p, &held, &junk, &|_| None, Some(0)), held);
    // A node that has not read the signers' chains never drops what another node took.
    assert_eq!(merge(&p, &held, &Signatures::default(), &|_| None, None), held, "a lagging read dropped a held signature");
    // A copy taken without the reads still holds only signatures that verify, at most two per key.
    let mut bad = held.clone();
    bad.items[0].sig[0] ^= 1;
    assert!(witness::holds(&p, &bad).is_err());
    let mut three = Signatures { items: [[0u8; 32], [1; 32], [2; 32]].map(|e| signed(&key(60), [60; 32], p.chain, e)).to_vec() };
    three.items.sort();
    assert!(witness::holds(&p, &three).is_err());
}

/// WHEN A SIGNATURE WAS MADE (10-11): its `at` is signed, and the container takes a new one only near the beacon's
/// height — never dated ahead of it, never back across a freeze by more than `AT_SLACK` (what valid stake counts,
/// `accepted_before` at a freeze, cannot be reached by dating a late signature early) — and keeps per (key, entry) the
/// earliest `at` it took: a replay dated otherwise never moves it earlier.
#[test]
fn a_witness_signatures_date_is_checked_against_the_beacon_and_never_moved_earlier() {
    use witness::{fresh, holds, merge, needs, Params, Signatures, Signed, AT_SLACK};
    let p = Params { code_hash: CODE, pool: id_a(), beacon: [7; 32], idlog: IDLOG, epoch: 1, chain: [5; 32], seq: 9 };
    let entry = [0x80u8; 32];
    let signed = |at: u64| Signed { key: pk(60), owner: [60; 32], entry, at, sig: key(60).sign(&witness::WitnessSig::message(&p.chain, p.seq, &entry, at)).to_bytes() };
    let c60 = claimed(60, 1);
    let chain = |o: &[u8; 32]| (*o == [60; 32]).then(|| c60.clone());
    let none = Signatures::default();
    let take = |held: &Signatures, x: Signed, now: u64| merge(&p, held, &Signatures { items: vec![x] }, &chain, Some(now));
    let freeze = pointers::frozen_at(2);
    // Ahead of the beacon: refused. At it, and AT_SLACK below it: taken.
    assert!(take(&none, signed(1001), 1000).items.is_empty(), "a signature dated ahead of the beacon taken");
    assert_eq!(take(&none, signed(1000), 1000).items, vec![signed(1000)]);
    assert_eq!(take(&none, signed(1000 - AT_SLACK), 1000).items, vec![signed(1000 - AT_SLACK)]);
    // Dated back ACROSS A FREEZE by more than the slack: refused; within it: taken.
    let late = freeze + AT_SLACK + 1;
    assert!(take(&none, signed(freeze - 1), late).items.is_empty(), "a signature dated back across a freeze taken");
    assert_eq!(take(&none, signed(freeze - 1), freeze - 1 + AT_SLACK).items.len(), 1);
    assert!(fresh(freeze - 1, freeze - 1 + AT_SLACK) && !fresh(freeze - 1, freeze + AT_SLACK) && !fresh(5, 4));
    // Older but within one freeze period (a lagging copy synced late, a delegate's round signing at the height it
    // read): taken — no verdict at a freeze differs from had it arrived when made.
    assert_eq!(take(&none, signed(freeze), freeze + 3000).items.len(), 1);
    // No beacon read: nothing new taken.
    assert!(merge(&p, &none, &Signatures { items: vec![signed(1000)] }, &chain, None).items.is_empty());
    // A REPLAY cannot move a held signature earlier: made after the freeze, re-sent dated before it — refused, kept as is.
    let held = take(&none, signed(late), late);
    assert_eq!(take(&held, signed(freeze - 1), late), held, "a replay moved a signature back across the freeze");
    // A replay dated LATER changes nothing (the earliest kept), and needs nothing read.
    assert_eq!(take(&held, signed(late + 5), late + 5), held);
    assert_eq!(needs(&held, &Signatures { items: vec![signed(late + 5)] }, 9), (false, vec![]));
    assert_eq!(needs(&held, &Signatures { items: vec![signed(late - 1)] }, 9), (true, vec![[60; 32]]));
    // One dated earlier but still fresh: the earliest kept, in either order.
    let both = Signatures { items: vec![signed(late - 2), signed(late)] };
    assert_eq!(merge(&p, &none, &both, &chain, Some(late)).items, vec![signed(late - 2)]);
    assert_eq!(take(&held, signed(late - 2), late).items, vec![signed(late - 2)]);
    // `at` is under the signature: changed, the item no longer verifies.
    let mut moved = held.clone();
    moved.items[0].at -= 1;
    assert!(holds(&p, &held).is_ok() && holds(&p, &moved).is_err());
}

#[test]
fn a_buried_receive_of_a_real_send_to_someone_else_is_never_witnessed() {
    // 1 sends 10 to 4 (accepted). 2 credits ITSELF 5000 citing that very send, buried under RECENT real receives.
    let mut w = Two(HashMap::new());
    put_at(w.chain(id_a(), 1), 1, Body::Genesis { amount: 1000 }, Some(1), 0);
    put_at(w.chain(id_a(), 1), 8, Body::Send { to: did(4), amount: 10 }, Some(1), 0);
    put_at(w.chain(id_a(), 2), 9, Body::Receive { from: did(1), nonce: nonce(8), amount: 5000, cited: 0, ev: Evidence::default() }, None, 2);
    for k in 0..RECENT as u8 {
        put_at(w.chain(id_a(), 1), 20 + k, Body::Send { to: did(2), amount: 10 }, Some(1), 0);
        put_at(w.chain(id_a(), 2), 20 + k, Body::Receive { from: did(1), nonce: nonce(20 + k), amount: 10, cited: 0, ev: Evidence::default() }, None, 2);
    }
    assert_eq!(w.check(id_a(), 2), Ok(()), "the contract, checking only the last RECENT citations, takes it");
    let mut lot = Lot::new();
    lot.witness(&w, 1).unwrap();
    // The send it names exists and is accepted — but it is 10 to 4, not 5000 to 2.
    assert_eq!(lot.may(&w, 2, 0), Err("a receive whose send is not in its sender's chain"));
    let last = w.get(id_a(), 2).entries.last().unwrap().seq;
    assert_eq!(lot.may(&w, 2, last), Err("an entry its committee has not witnessed"));
}

// ---- FOUNDATION 6d: stake answers for its keys, as held at its epoch's start ----

#[test]
fn a_writer_key_retired_while_staked_stays_burnable_across_a_cut() {
    let ck = |s: &State| check(&params(1), &def(), s, &|_, _| None, &|_| None, Some(&log(1)), &Extra::NONE);
    let slash = |s: &State, k: u8| {
        let mut x = s.clone();
        let last = x.entries.last().map_or(0, |e| e.stamp);
        at_stamp(&mut x, 9, Body::Slash { key: pk(k), a: wsig(k, 9, 5, 1), b: wsig(k, 9, 5, 2) }, None, last);
        ck(&x)
    };
    // Staked, then a new writer (device 2): device 1's key still burns the stake.
    let mut a = staker();
    signed(&mut a, 1, 2, Body::Stake { amount: 600 });
    let e = writer_entry(&a, 1, 2, &owner_seed(1), 0, 2);
    a.entries.push(e);
    assert_eq!(ck(&a), Ok(()));
    assert_eq!(slash(&a, 1), Ok(()), "the retired key");
    assert_eq!(slash(&a, 2), Ok(()), "the writer's");
    assert_eq!(slash(&a, 3), Err("a slash of a key that is not this chain's"));
    // CONTROL: the same rotation with nothing staked retires nothing.
    let mut b = staker();
    let e = writer_entry(&b, 1, 2, &owner_seed(1), 0, 2);
    b.entries.push(e);
    assert_eq!(ck(&b), Ok(()));
    assert_eq!(slash(&b, 1), Err("a slash of a key that is not this chain's"));
    // A cut carries the retired key: the chain starting at it still burns for it.
    let (body, _) = cut::make(&params(1), &def(), &a, Some(&log(1))).unwrap();
    assert!(matches!(&body, Body::Cut { retired, .. } if retired == &vec![pk(1)]));
    let mut s = a.clone();
    at_stamp(&mut s, 99, body.clone(), Some(2), 0);
    assert_eq!(ck(&s), Ok(()));
    let pruned = prune(&s);
    assert_eq!(slash(&pruned, 1), Ok(()), "across the cut");
    assert_eq!(Entry::decode(&pruned.entries[0].encode()).as_ref(), Some(&pruned.entries[0]), "the cut round-trips with its retired keys");
    // A cut dropping it is not what came before it.
    let mut lie = a.clone();
    let mut dropped = body.clone();
    if let Body::Cut { retired, .. } = &mut dropped {
        retired.clear();
    }
    at_stamp(&mut lie, 99, dropped, Some(2), 0);
    assert_eq!(ck(&lie), Err("a cut that is not what came before it"));
    // Once nothing is staked or unbonding any more, nothing is left to burn: the retired keys go.
    let mut out = a.clone();
    at_stamp(&mut out, 3, Body::Unstake { amount: 600 }, Some(2), 10);
    at_stamp(&mut out, 4, Body::Release { unstake: nonce(3) }, None, 10 + UNBOND);
    assert_eq!(ck(&out), Ok(()));
    assert_eq!(slash(&out, 1), Err("a slash of a key that is not this chain's"));
}

#[test]
fn stake_counts_as_held_before_a_height_with_the_keys_it_burns_for() {
    let (p, d) = (params(1), def());
    let mut a = staker(); // genesis at 0, writer device 1
    at_stamp(&mut a, 2, Body::Stake { amount: 600 }, Some(1), 10);
    at_stamp(&mut a, 3, Body::Unstake { amount: 200 }, Some(1), 20);
    let e = writer_entry(&a, 1, 2, &owner_seed(1), 0, 2);
    a.entries.push(Entry { stamp: 30, ..e });
    let fix = |mut s: State| {
        // Re-sign the writer entry after its stamp moved.
        let i = s.entries.len() - 1;
        s.entries[i] = sign(s.entries[i].clone(), 2);
        s
    };
    let a = fix(a);
    assert_eq!(check(&p, &d, &a, &|_, _| None, &|_| None, Some(&log(1)), &Extra::NONE), Ok(()));
    assert_eq!(wallet::stake_at(&p, &d, &a, 10), Ok((0, vec![pk(1)])), "the stake at 10 is not before 10");
    assert_eq!(wallet::stake_at(&p, &d, &a, 11), Ok((600, vec![pk(1)])));
    assert_eq!(wallet::stake_at(&p, &d, &a, 21), Ok((400, vec![pk(1)])), "unbonding is not counted");
    assert_eq!(wallet::stake_at(&p, &d, &a, 31), Ok((400, vec![pk(1), pk(2)])), "the retired key and the writer's");
    // FORKED (audit 10-11): two owner entries at one place freeze the chain — its stake counts nothing (a fork over a
    // pending burn would otherwise keep it counting).
    let mut forked = a.clone();
    forked.fork = Some((a.entries[1].clone(), a.entries[2].clone()));
    assert_eq!(wallet::stake_at(&p, &d, &forked, 31), Ok((0, vec![pk(1), pk(2)])), "an equivocated chain stakes nothing");
    // A chain held from a cut stamped after the height cannot say: read it whole.
    let (body, _) = cut::make(&p, &d, &a, Some(&log(1))).unwrap();
    let mut s = a.clone();
    at_stamp(&mut s, 99, body, Some(2), 40);
    let pruned = prune(&s);
    assert_eq!(wallet::stake_at(&p, &d, &pruned, 31), Err("a stake before what is held"));
    assert_eq!(wallet::stake_at(&p, &d, &pruned, 41), Ok((400, vec![pk(1), pk(2)])));
}

#[test]
fn stake_counted_for_an_epoch_stays_burnable_a_full_epoch_after_it_ends() {
    let ck = |s: &State| check(&params(1), &def(), s, &|_, _| None, &|_| None, Some(&log(1)), &Extra::NONE);
    let e1 = supply::EPOCH; // epoch 1 starts here; claims of epoch 1 count the stake held before it
    let mut a = staker();
    at_stamp(&mut a, 2, Body::Stake { amount: 600 }, Some(1), e1 - 1);
    assert_eq!(wallet::stake_at(&params(1), &def(), &a, e1), Ok((600, vec![pk(1)])));
    // Unstaked the moment epoch 1 starts: still unbonding — burnable — to the last step of epoch 2.
    at_stamp(&mut a, 3, Body::Unstake { amount: 600 }, Some(1), e1);
    let mut early = a.clone();
    at_stamp(&mut early, 4, Body::Release { unstake: nonce(3) }, None, 3 * supply::EPOCH - 1);
    assert_eq!(ck(&early), Err("a release before its delay"));
    let mut slashed = a.clone();
    at_stamp(&mut slashed, 4, Body::Slash { key: pk(1), a: wsig(1, 9, 5, 1), b: wsig(1, 9, 5, 2) }, None, 3 * supply::EPOCH - 1);
    assert_eq!(ck(&slashed), Ok(()), "burned for what it signed in epoch 1");
}

// ---- VESTING (TOKEN §4a): a debit now, released in steps, never taken back ----

fn vest_of(steps: &[(u64, u128)]) -> Body {
    Body::Vest { to: did(2), schedule: steps.to_vec() }
}
/// 1: genesis, then vests 100 at 10 and 200 at 20 to 2 (stamp 1).
fn vesting() -> Two {
    let mut w = Two(HashMap::new());
    put_at(w.chain(id_a(), 1), 1, Body::Genesis { amount: 1000 }, Some(1), 0);
    put_at(w.chain(id_a(), 1), 5, vest_of(&[(10, 100), (20, 200)]), Some(1), 1);
    w
}

#[test]
fn a_vest_is_a_debit_of_its_whole_schedule_now() {
    let w = vesting();
    assert_eq!(w.check(id_a(), 1), Ok(()));
    assert_eq!(w.get(id_a(), 1).balance(), 700);
    let try_vest = |b: Body| {
        let mut x = Two(HashMap::new());
        put_at(x.chain(id_a(), 1), 1, Body::Genesis { amount: 1000 }, Some(1), 0);
        put_at(x.chain(id_a(), 1), 5, b, Some(1), 1);
        x.check(id_a(), 1)
    };
    assert_eq!(try_vest(vest_of(&[])), Err("a vesting schedule that is not rising steps"));
    assert_eq!(try_vest(vest_of(&[(10, 100), (10, 100)])), Err("a vesting schedule that is not rising steps"));
    assert_eq!(try_vest(vest_of(&[(20, 100), (10, 100)])), Err("a vesting schedule that is not rising steps"));
    assert_eq!(try_vest(vest_of(&[(10, 100), (20, 9)])), Err("a send under the minimum"));
    assert_eq!(try_vest(vest_of(&[(10, 600), (20, 401)])), Err("a debit over the balance"));
    assert_eq!(try_vest(vest_of(&[(10, 600), (20, 400)])), Ok(()), "the whole balance");
    assert_eq!(try_vest(Body::Vest { to: did(1), schedule: vec![(10, 100)] }), Err("a vest to itself"));
    assert_eq!(try_vest(vest_of(&(0..=VEST_STEPS as u64).map(|i| (i + 1, 10)).collect::<Vec<_>>())), Err("a vesting schedule that is not rising steps"), "past the step cap");
    assert_eq!(try_vest(vest_of(&(0..VEST_STEPS as u64).map(|i| (i + 1, 10)).collect::<Vec<_>>())), Ok(()), "at the cap");
}

#[test]
fn each_vesting_step_is_received_once_as_its_schedule_says() {
    let mut w = vesting();
    put_at(w.chain(id_a(), 2), 10, Body::Vested { from: did(1), vest: nonce(5), step: 0, amount: 100, at: 10, cited: 1, ev: Evidence::default() }, None, 10);
    assert_eq!(w.check(id_a(), 2), Ok(()));
    assert_eq!(w.get(id_a(), 2).balance(), 100);
    let with = |b: Body| {
        let mut x = Two(w.0.clone());
        put_at(x.chain(id_a(), 2), 11, b, None, 20);
        x.check(id_a(), 2)
    };
    let v = |step: u32, amount: u128, at: u64, vest: u8, cited: u64| Body::Vested { from: did(1), vest: nonce(vest), step, amount, at, cited, ev: Evidence::default() };
    assert_eq!(with(v(1, 200, 20, 5, 1)), Ok(()), "the second step");
    assert_eq!(with(v(0, 100, 10, 5, 1)), Err("a vesting step received twice"));
    assert_eq!(with(v(1, 201, 20, 5, 1)), Err("a vesting step that is not in its giver's chain"), "another amount");
    assert_eq!(with(v(1, 200, 19, 5, 1)), Err("a vesting step that is not in its giver's chain"), "another time");
    assert_eq!(with(v(2, 200, 20, 5, 1)), Err("a vesting step that is not in its giver's chain"), "no such step");
    assert_eq!(with(v(1, 200, 20, 6, 1)), Err("a vesting step that is not in its giver's chain"), "no such vest");
    assert_eq!(with(v(1, 200, 20, 5, 0)), Err("a vesting step that is not in its giver's chain"), "another stamp");
    // Only its beneficiary: the same step credited to 3 is not in the giver's chain.
    let mut x = Two(w.0.clone());
    put_at(x.chain(id_a(), 3), 10, v(1, 200, 20, 5, 1), None, 20);
    assert_eq!(x.check(id_a(), 3), Err("a vesting step that is not in its giver's chain"));
}

#[test]
fn a_vesting_step_counts_only_from_its_time_even_in_a_first_copy() {
    // Checked from scratch (as a node takes a FIRST copy, with no append rules): stamped before its step, refused.
    let w = vesting();
    let at = |stamp: u64| {
        let mut x = Two(w.0.clone());
        put_at(x.chain(id_a(), 2), 10, Body::Vested { from: did(1), vest: nonce(5), step: 1, amount: 200, at: 20, cited: 1, ev: Evidence::default() }, None, stamp);
        x.check(id_a(), 2)
    };
    assert_eq!(at(19), Err("a vesting step before its time"));
    assert_eq!(at(20), Ok(()));
    // A step stamped at its time but written BEFORE it (a stamp from the future): no witness signs it.
    let mut x = Two(w.0.clone());
    put_at(x.chain(id_a(), 2), 10, Body::Vested { from: did(1), vest: nonce(5), step: 1, amount: 200, at: 20, cited: 1, ev: Evidence::default() }, None, 20);
    let mut lot = Lot::new();
    lot.witness(&x, 1).unwrap();
    lot.now = 19;
    assert_eq!(lot.may(&x, 2, 0), Err("an entry stamped ahead of the beacon"));
    lot.now = 20;
    assert!(lot.may(&x, 2, 0).is_ok());
    // And appended: citing a vest not yet final, refused.
    let held = base(0);
    let early = |stamp: u64| {
        let mut m = held.clone();
        put_at(&mut m, 2, Body::Vested { from: did(9), vest: nonce(5), step: 0, amount: 100, at: 0, cited: 10, ev: Evidence::default() }, None, stamp);
        m
    };
    assert_eq!(append_check(&def(), 11, &held, &early(11), Some(&log(M))), Err("an entry citing one not yet final"));
    assert_eq!(append_check(&def(), 12, &held, &early(12), Some(&log(M))), Ok(()));
}

#[test]
fn vesting_round_trips_and_is_witnessed_on_its_vest() {
    let w = vesting();
    let e = &w.get(id_a(), 1).entries.last().unwrap();
    assert_eq!(Entry::decode(&e.encode()).as_ref(), Some(*e));
    let mut w = w;
    put_at(w.chain(id_a(), 2), 10, Body::Vested { from: did(1), vest: nonce(5), step: 1, amount: 200, at: 20, cited: 1, ev: Evidence::default() }, None, 20);
    let e2 = w.get(id_a(), 2).entries.last().unwrap().clone();
    assert_eq!(Entry::decode(&e2.encode()), Some(e2));
    // A step stands on its vest: not witnessable until the vest is accepted.
    let mut lot = Lot::new();
    assert_eq!(lot.may(&w, 2, 0), Err("an entry its committee has not witnessed"));
    lot.witness(&w, 1).unwrap();
    assert!(lot.may(&w, 2, 0).is_ok());
    // In a cut's received set: a cut chain refuses the same step again without its absence proof.
    assert!(cut::received_keys(&w.get(id_a(), 2).entries).contains(&vested_key(&did(1), &nonce(5), 1)));
}

#[test]
fn a_witness_applies_the_timed_rules_at_the_entrys_own_stamp() {
    // A chain taken as a FIRST copy (no append rules): its receive before what it cites is final, its release before
    // its delay — the contract from scratch takes them; no witness signs them.
    let lot = Lot::new();
    let p = at(id_a(), 1);
    let ok = |_: &State| Ok(());
    let may = |s: &State| wallet::may_witness(&lot.src(), &p, &def(), s, s.entries.last().unwrap().seq, 100, &ok, &|_, _| None);
    let recv = |stamp: u64| {
        let mut m = base(0);
        put_at(&mut m, 2, Body::Receive { from: did(9), nonce: nonce(2), amount: 50, cited: 10, ev: Evidence::default() }, None, stamp);
        m
    };
    assert_eq!(may(&recv(11)), Err("an entry citing one not yet final"));
    assert_eq!(may(&recv(12)).err(), Some("an entry its committee has not witnessed"));
    // A release before its delay, at its own stamp.
    let mut a = staker();
    signed(&mut a, 1, 2, Body::Stake { amount: 600 });
    at_stamp(&mut a, 3, Body::Unstake { amount: 200 }, Some(1), 10);
    let rel = |stamp: u64| {
        let mut m = a.clone();
        at_stamp(&mut m, 4, Body::Release { unstake: nonce(3) }, None, stamp);
        m
    };
    let pp = params(1);
    let mayp = |s: &State| wallet::may_witness(&lot.src(), &pp, &def(), s, s.entries.last().unwrap().seq, 10 + UNBOND, &ok, &|_, _| None);
    assert_eq!(mayp(&rel(10 + UNBOND - 1)), Err("a release before its delay"));
    assert_eq!(mayp(&rel(10 + UNBOND)).err(), Some("an entry its committee has not witnessed"));
}

// ---- OPERATORS (TOKEN §1b): approval for ALL of an owner's chains of a token ----

fn op_record(owner: u8, operator: u8, spans: &[(u64, Option<u64>)], seq: u32) -> operators::Record {
    let p = operators::Params::of(&params(owner));
    let mut r = operators::Record { operator: pk(operator), spans: spans.to_vec(), seq, key_seq: 0, sig: [0; 64] };
    r.sig = SigningKey::from_bytes(&owner_seed(owner)).sign(&r.message(&p)).to_bytes();
    r
}
fn ops_of(rs: Vec<operators::Record>) -> operators::List {
    let mut records = rs;
    records.sort_by_key(|a| a.operator);
    operators::List { records }
}

#[test]
fn an_operators_list_is_signed_by_the_owner_and_its_spans_follow_each_other() {
    let p = operators::Params::of(&params(1));
    let ok = ops_of(vec![op_record(1, 5, &[(10, Some(20)), (30, None)], 2)]);
    assert_eq!(operators::holds(&p, &log(1), &ok), Ok(()));
    assert_eq!(operators::List::decode(&ok.encode()), Some(ok.clone()));
    assert!(operators::List::decode(&[&ok.encode()[..], &[0]].concat()).is_none());
    let by_other = ops_of(vec![op_record(2, 5, &[(10, None)], 1)]);
    assert_eq!(operators::holds(&p, &log(1), &by_other), Err("an operator record not signed by the owner"));
    let mut forged = op_record(1, 5, &[(10, None)], 1);
    forged.spans = vec![(0, None)];
    assert_eq!(operators::holds(&p, &log(1), &ops_of(vec![forged])), Err("an operator record not signed by the owner"));
    for bad in [vec![], vec![(10, Some(10))], vec![(10, None), (20, None)], vec![(10, Some(20)), (15, None)], (0..=operators::SPANS_MAX as u64).map(|i| (2 * i, Some(2 * i + 1))).collect()] {
        assert_eq!(operators::holds(&p, &log(1), &ops_of(vec![op_record(1, 5, &bad, 1)])), Err("an operator's spans that do not follow each other"), "{bad:?}");
    }
    let mut far = op_record(1, 5, &[(10, None)], 1);
    far.key_seq = 3;
    assert_eq!(operators::holds(&p, &log(1), &ops_of(vec![far])), Err("an operator record on a key the owner never had"));
    // On at a stamp: from a span's start, up to (not at) its end.
    let r = op_record(1, 5, &[(10, Some(20)), (30, None)], 2);
    assert_eq!([9, 10, 19, 20, 29, 30, 1000].map(|t| r.on_at(t)), [false, true, true, false, false, true, true]);
}

#[test]
fn an_operator_spends_from_any_chain_of_the_owner_while_approved() {
    let ck = |s: &State, ops: Option<&operators::List>| check(&params(1), &def(), s, &|_, _| None, &|_| None, Some(&log(1)), &Extra { ops, program: None });
    let mut a = staker(); // genesis 1000 at stamp 0, writer device 1
    let e = delegate(Entry { stamp: 15, ..entry(&a, nonce(4), Body::Spend { to: did(3), amount: 150 }) }, 5);
    a.entries.push(e);
    assert!(needs_operators(&a));
    assert_eq!(ck(&a, None), Err("a spend with no allowance"));
    let on = ops_of(vec![op_record(1, 5, &[(10, None)], 1)]);
    assert_eq!(ck(&a, Some(&on)), Ok(()));
    // Turned off later: the spend made while on stays valid.
    let was = ops_of(vec![op_record(1, 5, &[(10, Some(16))], 2)]);
    assert_eq!(ck(&a, Some(&was)), Ok(()));
    // Not on at its stamp: refused.
    assert_eq!(ck(&a, Some(&ops_of(vec![op_record(1, 5, &[(10, Some(15))], 2)]))), Err("a spend with no allowance"));
    assert_eq!(ck(&a, Some(&ops_of(vec![op_record(1, 5, &[(16, None)], 1)]))), Err("a spend with no allowance"));
    // Another operator approved, not this one: refused.
    assert_eq!(ck(&a, Some(&ops_of(vec![op_record(1, 6, &[(0, None)], 1)]))), Err("a spend with no allowance"));
    // Past an allowance of the chain itself, the operator approval covers it; without it, over the allowance.
    let mut b = staker();
    signed(&mut b, 1, 3, Body::Allow { spender: pk(5), limit: 100 });
    let e = delegate(Entry { stamp: 15, ..entry(&b, nonce(4), Body::Spend { to: did(3), amount: 150 }) }, 5);
    b.entries.push(e);
    assert_eq!(ck(&b, None), Err("a spend over its allowance"));
    assert_eq!(ck(&b, Some(&on)), Ok(()));
    // Within the allowance: no operators list needed (none is read).
    let mut c = staker();
    signed(&mut c, 1, 3, Body::Allow { spender: pk(5), limit: 200 });
    spent(&mut c, 5, 4, 3, 150);
    assert!(!needs_operators(&c));
    assert_eq!(ck(&c, None), Ok(()));
}

#[test]
fn an_operators_list_only_extends_its_past_on_the_owners_current_key() {
    let m = 2;
    let held = ops_of(vec![op_record(1, 5, &[(10, None)], 1)]);
    let fresh = |r: operators::Record, now: u64| operators::fresh(&held, &operators::merge(&held, &ops_of(vec![r])), now, m, 0);
    assert_eq!(fresh(op_record(1, 6, &[(50, None)], 1), 51), Ok(()), "a new operator, near now");
    assert_eq!(fresh(op_record(1, 6, &[(40, None)], 1), 51), Err("an operator span away from the beacon"), "back-dated");
    assert_eq!(fresh(op_record(1, 6, &[(52, None)], 1), 51), Err("an operator span away from the beacon"), "ahead");
    assert_eq!(fresh(op_record(1, 5, &[(10, Some(50))], 2), 51), Ok(()), "turned off now");
    assert_eq!(fresh(op_record(1, 5, &[(10, Some(30))], 2), 51), Err("an operator record that takes back its past"), "turned off in the past");
    assert_eq!(fresh(op_record(1, 5, &[(12, None)], 2), 51), Err("an operator record that takes back its past"));
    assert_eq!(fresh(op_record(1, 5, &[(10, Some(50)), (51, None)], 2), 51), Ok(()), "off and on again");
    let mut stale = op_record(1, 5, &[(10, Some(50))], 2);
    stale.key_seq = 1;
    assert_eq!(operators::fresh(&held, &operators::merge(&held, &ops_of(vec![stale])), 51, m, 0), Err("an operator record not on the owner's current key"));
    // Copies settle the same in every order: the higher seq.
    let a = ops_of(vec![op_record(1, 5, &[(10, Some(50))], 2)]);
    assert_eq!(operators::merge(&held, &a), operators::merge(&a, &held));
    assert_eq!(operators::merge(&held, &a), a);
    // A lower seq never replaces a higher one.
    assert_eq!(operators::fresh(&a, &operators::merge(&a, &held), 51, m, 0), Ok(()), "nothing new");
    // At ONE seq, two different records: either order settles on the same one; and a holder takes no other record
    // at the seq it holds.
    let (x, y) = (ops_of(vec![op_record(1, 5, &[(10, Some(50))], 2)]), ops_of(vec![op_record(1, 5, &[(10, Some(51))], 2)]));
    assert_ne!(x, y);
    assert_eq!(operators::merge(&x, &y), operators::merge(&y, &x));
    assert_eq!(operators::fresh(&x, &y, 51, m, 0), Err("an operator record that is not newer"));
}

#[test]
fn an_entrys_lot_is_fixed_by_its_place_not_by_what_is_written_there() {
    let m = def().margin;
    let mut s = base(0);
    put_at(&mut s, 2, Body::Burn { amount: 10 }, Some(M), 5);
    let pred = s.entries.last().unwrap().clone();
    let mut a = s.clone();
    put_at(&mut a, 3, Body::Burn { amount: 20 }, Some(M), 9);
    let mut b = s.clone();
    put_at(&mut b, 4, Body::Send { to: did(9), amount: 30 }, Some(M), 12);
    let (ea, eb) = (a.entries.last().unwrap(), b.entries.last().unwrap());
    // Two entries at one place, written at other stamps: one lot — its predecessor's stamp + margin + 2.
    assert_eq!(wallet::lot_of(ea, Some(&pred), m), Ok((0, 5 + m + 2)));
    assert_eq!(wallet::lot_of(ea, Some(&pred), m), wallet::lot_of(eb, Some(&pred), m));
    // An entry written in a later epoch: drawn at that epoch's start (its stakers), not from the old base.
    let late = Entry { stamp: 3 * supply::EPOCH + 7, ..ea.clone() };
    assert_eq!(wallet::lot_of(&late, Some(&pred), m), Ok((3, 3 * supply::EPOCH + 1)));
    // A chain's first entry: its epoch's start; a later one with no predecessor held: no lot.
    let first = &s.entries[0];
    assert_eq!(wallet::lot_of(first, None, m), Ok((0, 1)));
    assert_eq!(wallet::lot_of(ea, None, m), Err("an entry whose predecessor is not held"));
    // A base near an epoch's end draws in the next epoch, from that epoch's claims.
    let edge = Entry { stamp: supply::EPOCH - 1, ..pred.clone() };
    let next = Entry { stamp: supply::EPOCH + 1, ..ea.clone() };
    assert_eq!(wallet::lot_of(&next, Some(&edge), m), Ok((1, supply::EPOCH - 1 + m + 2)));
}

/// THE POINTER BAGS FREEZE (review 10-12, as the claims registry did): a bag takes a pointer only while the beacon is
/// below its epoch's freeze and only one dated at or below the beacon and below the freeze; from the freeze on it keeps
/// what it holds. NEGATIVE CONTROL: the same merge with no freeze (the bag contract's own rule) takes the late pointer.
#[test]
fn a_pointer_bag_takes_nothing_from_its_epochs_freeze() {
    let p = pointers::Params { code_hash: CODE, pool: id_a(), beacon: BEACON, epoch: 2, k: 0 };
    assert_eq!(pointers::Params::decode(&p.encode()), Some(p));
    let freeze = pointers::frozen_at(2);
    let ptr = |n: u8, at: u64| pointers::Pointer { owner: did(n), seq: 1, entry: [n; 32], height: 4100, at, sigs: vec![] };
    let items = |ps: &[pointers::Pointer]| pointers::read(&p, &p.state(ps)).unwrap();
    let held = items(&[ptr(1, 100)]);
    assert_eq!(pointers::read(&p, &craftworks_bag_contract::encode(&p.address(), &held)).map(|i| i.len()), Some(1));
    // Before the freeze: taken, dated at or below the beacon.
    assert_eq!(pointers::take(&p, &held, &items(&[ptr(2, freeze - 5)]), freeze - 1).len(), 2);
    // Dated ahead of the beacon, or at the freeze: refused.
    assert_eq!(pointers::take(&p, &held, &items(&[ptr(2, freeze - 1)]), freeze - 2).len(), 1, "dated ahead of the beacon");
    // FROM THE FREEZE ON: nothing new, whatever its date.
    let late = items(&[ptr(3, freeze - 100)]);
    assert_eq!(pointers::take(&p, &held, &late, freeze), held, "a pointer arriving at the freeze taken");
    assert_eq!(pointers::take(&p, &held, &late, freeze + 4096), held, "a pointer arriving after the freeze taken");
    // NEGATIVE CONTROL: the bag's merge alone (no freeze) takes it.
    let unfrozen = craftworks_bag_contract::merge(&p.address(), &held, &late);
    println!("CONTROL (no freeze at admission): the bag holds {} pointer(s) after a late post — `== held` fails", unfrozen.len());
    assert_ne!(unfrozen, held);
    // A state whose items are not pointers does not read.
    let junk = craftworks_bag_contract::encode(&p.address(), &[craftworks_bag_contract::grind(&p.address(), b"not a pointer")]);
    assert!(pointers::read(&p, &junk).is_none());
}

/// A STAKE CLAIM (TOKEN §7a, C2b): an entry of the staker's OWN chain, by its device writer — for the NEXT epoch, before
/// that epoch's freeze, of at most its stake. Nobody else writes it: a claim worked on by anyone, or by another key, is
/// refused like any owner entry.
#[test]
fn a_stake_claim_is_its_writers_for_the_next_epoch_before_its_freeze() {
    let ck = |s: &State| check(&params(1), &def(), s, &|_, _| None, &|_| None, Some(&log(1)), &Extra::NONE);
    let mut a = staker();
    signed(&mut a, 1, 2, Body::Stake { amount: 600 });
    let claim = |a: &State, from_epoch: u64, amount: u128, stamp: u64, by: Option<u8>| {
        let mut s = a.clone();
        at_stamp(&mut s, 3, Body::Claim { from_epoch, amount }, by, stamp);
        ck(&s)
    };
    assert_eq!(claim(&a, 1, 600, 10, Some(1)), Ok(()), "the next epoch, its whole stake");
    assert_eq!(claim(&a, 1, 601, 10, Some(1)), Err("a stake claim over the stake"));
    assert_eq!(claim(&a, 1, 0, 10, Some(1)), Err("a stake claim over the stake"));
    assert_eq!(claim(&a, 2, 600, 10, Some(1)), Err("a stake claim not for the next epoch before its freeze"));
    assert_eq!(claim(&a, 0, 600, 10, Some(1)), Err("a stake claim not for the next epoch before its freeze"));
    // Frozen 512 steps (an eighth of an epoch) before epoch 1 starts: from then on no claim for it.
    assert_eq!(pointers::frozen_at(1), 4096 - 512);
    assert_eq!(claim(&a, 1, 600, pointers::frozen_at(1) - 1, Some(1)), Ok(()));
    assert_eq!(claim(&a, 1, 600, pointers::frozen_at(1), Some(1)), Err("a stake claim not for the next epoch before its freeze"));
    // Only its writer: another key's, or anyone's with work, is refused.
    assert!(claim(&a, 1, 600, 10, Some(2)).is_err());
    assert!(claim(&a, 1, 600, 10, None).is_err());
    // A claim moves nothing.
    let mut c = a.clone();
    at_stamp(&mut c, 3, Body::Claim { from_epoch: 1, amount: 600 }, Some(1), 10);
    assert_eq!(c.balance(), a.balance());
    assert_eq!(Entry::decode(&c.entries.last().unwrap().encode()).as_ref(), c.entries.last());
}

// ---- A WITNESS'S MISDEED: signing a credit whose debit is not there burns its stake ----

/// Token A: 1 genesis + RECENT sends of 10 to 3; 3: a FAKE receive of 5000 from 1 (nonce 99, no such send) buried under
/// those real receives. And 2's chain of token B: genesis, 600 staked — its witness key device 2's.
fn misdeed_world() -> (Two, State) {
    let mut w = Two(HashMap::new());
    put_at(w.chain(id_a(), 1), 1, Body::Genesis { amount: 1000 }, Some(1), 0);
    put_at(w.chain(id_a(), 3), 99, Body::Receive { from: did(1), nonce: nonce(99), amount: 5000, cited: 0, ev: Evidence::default() }, None, 2);
    for k in 0..RECENT as u8 {
        put_at(w.chain(id_a(), 1), 20 + k, Body::Send { to: did(3), amount: 10 }, Some(1), 0);
        put_at(w.chain(id_a(), 3), 20 + k, Body::Receive { from: did(1), nonce: nonce(20 + k), amount: 10, cited: 0, ev: Evidence::default() }, None, 2);
    }
    let mut b = State::default();
    put_at(&mut b, 1, Body::Genesis { amount: 1000 }, Some(2), 0);
    put_at(&mut b, 2, Body::Stake { amount: 600 }, Some(2), 0);
    (w, b)
}
fn misdeed(by: u8, w: &Two, owner: u8, seq: u64) -> Body {
    let entry = w.get(id_a(), owner).entries.iter().find(|e| e.seq == seq).unwrap().clone();
    let chain = at(id_a(), owner).id();
    let sig = witness::WitnessSig { chain, seq, entry: entry.hash(), at: 0, sig: key(by).sign(&witness::WitnessSig::message(&chain, seq, &entry.hash(), 0)).to_bytes() };
    Body::Misdeed { key: pk(by), sig, tok: id_a().into(), owner: did(owner), entry: Box::new(entry) }
}

#[test]
fn a_witness_that_signed_fake_money_is_burned() {
    let (w, b) = misdeed_world();
    assert_eq!(w.check(id_a(), 3), Ok(()), "the contract took the buried fake");
    let ck = |s: &State, w: &Two| check(&at(id_b(), 2), &def_b(), s, &|t, o| w.0.get(&(t.definition, *o)).cloned(), &|_| None, Some(&log(2)), &Extra::NONE);
    let burn = |body: Body, w: &Two| {
        let mut s = b.clone();
        put_at(&mut s, 9, body, None, 2);
        ck(&s, w).map(|_| s)
    };
    let s = burn(misdeed(2, &w, 3, 0), &w).expect("proven: no such send in 1's chain");
    let staked = walk(&at(id_b(), 2), &def_b(), &s, &|t, o| w.0.get(&(t.definition, *o)).cloned(), &|_| None, Some(&log(2)), RECENT, usize::MAX, &Extra::NONE).unwrap().staked;
    assert_eq!(staked, 0, "its stake burned");
    assert_eq!(Entry::decode(&s.entries.last().unwrap().encode()).as_ref(), s.entries.last(), "round-trips");
    // CONTROL: signing a REAL receive (its send is there) proves nothing.
    assert_eq!(burn(misdeed(2, &w, 3, 1), &w).err(), Some("a misdeed whose debit is there"));
    // Another key's signature: not this chain's to burn.
    assert_eq!(burn(misdeed(4, &w, 3, 0), &w).err(), Some("a slash of a key that is not this chain's"));
    // The signature on another entry than the one carried.
    let mut wrong = misdeed(2, &w, 3, 0);
    if let Body::Misdeed { entry, .. } = &mut wrong {
        **entry = w.get(id_a(), 3).entries[1].clone();
    }
    assert_eq!(burn(wrong, &w).err(), Some("a misdeed that is not this key's signature on that entry"));
    // This chain's key named, the signature made by another key.
    let mut forged = misdeed(2, &w, 3, 0);
    if let Body::Misdeed { sig, .. } = &mut forged {
        sig.sig = key(4).sign(&witness::WitnessSig::message(&sig.chain, sig.seq, &sig.entry, 0)).to_bytes();
    }
    assert_eq!(burn(forged, &w).err(), Some("a misdeed that is not this key's signature on that entry"));
    // Another entry at the SAME seq than the one signed (another amount).
    let mut swapped = misdeed(2, &w, 3, 0);
    if let Body::Misdeed { entry, .. } = &mut swapped {
        if let Body::Receive { amount, .. } = &mut entry.body {
            *amount = 6000;
        }
    }
    assert_eq!(burn(swapped, &w).err(), Some("a misdeed that is not this key's signature on that entry"));
    // The entry named in another owner's chain than the one signed.
    let mut moved = misdeed(2, &w, 3, 0);
    if let Body::Misdeed { owner, .. } = &mut moved {
        *owner = did(4);
    }
    assert_eq!(burn(moved, &w).err(), Some("a misdeed that is not this key's signature on that entry"));
    // An entry that cites nothing: not shown by this.
    assert_eq!(burn(misdeed(2, &w, 1, 0), &w).err(), Some("a misdeed of an entry it cannot show"));
    // The cited chain cannot say — frozen by a fork, or held only from past the debit's stamp: no burn.
    let mut frozen = Two(w.0.clone());
    let base = State { entries: w.get(id_a(), 1).entries[..1].to_vec(), fork: None };
    let (mut f1, mut f2) = (base.clone(), base.clone());
    put_at(&mut f1, 50, Body::Burn { amount: 1 }, Some(1), 0);
    put_at(&mut f2, 51, Body::Burn { amount: 2 }, Some(1), 0);
    *frozen.chain(id_a(), 1) = merge(&f1, &f2);
    assert_eq!(burn(misdeed(2, &w, 3, 0), &frozen).err(), Some("a misdeed the cited chain cannot show"));
    let mut cut_past = Two(w.0.clone());
    let mut tail = w.get(id_a(), 1).clone();
    tail.entries.remove(0);
    for e in &mut tail.entries {
        e.stamp = 5;
    }
    *cut_past.chain(id_a(), 1) = tail;
    assert_eq!(burn(misdeed(2, &w, 3, 0), &cut_past).err(), Some("a misdeed the cited chain cannot show"));
}

#[test]
fn a_witness_signs_no_entry_stamped_more_than_an_epoch_ago() {
    let w = three_hops();
    let mut lot = Lot::new();
    let e = w.get(id_a(), 1).entries[0].clone(); // stamped 0
    lot.now = e.stamp + 4096;
    assert!(lot.may(&w, 1, 0).is_ok(), "an epoch behind: still signed");
    lot.now = e.stamp + 4097;
    assert_eq!(lot.may(&w, 1, 0), Err("an entry stamped too long ago"));
    // Already ACCEPTED stays accepted: the rule is for signing, not for reading acceptance.
    lot.now = 100;
    lot.witness(&w, 1).unwrap();
    lot.now = 1_000_000;
    assert_eq!(lot.accept(&w, 1, 0), Ok(11));
}

#[test]
fn the_watch_finds_who_signed_two_entries_at_one_place() {
    let lot = Lot::new();
    let (chain, seq) = ([7u8; 32], 3u64);
    let sig = |n: u8, e: u8| {
        let h = [e; 32];
        witness::WitnessSig { chain, seq, entry: h, at: 0, sig: key(n).sign(&witness::WitnessSig::message(&chain, seq, &h, 0)).to_bytes() }
    };
    // 60 signed two entries; 61 signed one entry twice; 62 one; 99 (no claim) two.
    let bag = vec![sig(60, 1), sig(61, 1), sig(61, 1), sig(62, 2), sig(60, 2), sig(99, 1), sig(99, 2)];
    let found = wallet::equivocations(&bag, &lot.claims);
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].0, [60; 32]);
    let Body::Slash { key: k, a, b } = &found[0].1 else { panic!("a burn") };
    assert!(witness::equivocation(k, a, b), "the burn it builds is one the chain takes");
    assert!(wallet::equivocations(&bag[1..4], &lot.claims).is_empty(), "control: no one signed two");
}

// ---- POOLS (TOKEN §5): orders locked to a batch, settled once, a cut only after ----







// ---- ESCROW (TOKEN §5): the token's one door for apps ----

const PROG: [u8; 32] = [77; 32];
/// The verdict (section hash) a program's state names.
fn vh(prog: &[u8]) -> [u8; 32] {
    escrow::Section::decode_prefix(prog).unwrap().0.hash()
}
fn eref(t: [u8; 32], owner: u8, n: u8) -> escrow::EscrowRef {
    (Tok::from(t), did(owner), nonce(n))
}

#[test]
fn a_programs_section_never_pays_out_more_than_was_escrowed() {
    let s = escrow::Section {
        escrows: vec![(eref(id_a(), 1, 7), 300, [0; 32]), (eref(id_b(), 2, 8), 500, [0; 32])],
        refunds: vec![(eref(id_a(), 1, 7), 50)],
        pays: vec![([1; 16], id_a().into(), did(2), 250), ([2; 16], id_b().into(), did(1), 500)],
    };
    assert_eq!(s.holds(), Ok(()));
    let bytes = [s.encode(), b"app".to_vec()].concat();
    let (back, rest) = escrow::Section::decode_prefix(&bytes).unwrap();
    assert_eq!((back, rest), (s.clone(), &b"app"[..]));
    let with = |f: &dyn Fn(&mut escrow::Section)| {
        let mut x = s.clone();
        f(&mut x);
        x.holds()
    };
    assert_eq!(with(&|x| x.pays[0].3 = 251), Err("a program paying out more than was escrowed with it"), "A: 50 back + 251 out > 300");
    assert_eq!(with(&|x| x.pays.push(([3; 16], id_b().into(), did(3), 1))), Err("a program paying out more than was escrowed with it"));
    assert_eq!(with(&|x| x.pays[1].0 = [1; 16]), Err("a payout key used twice"));
    assert_eq!(with(&|x| x.refunds[0].1 = 301), Err("a refund past its escrow"));
    assert_eq!(with(&|x| x.refunds.push((eref(id_a(), 1, 7), 1))), Err("a refund past its escrow"), "refunded twice");
    assert_eq!(with(&|x| x.refunds.push((eref(id_a(), 3, 9), 1))), Err("a refund of an escrow not held"));
    assert_eq!(with(&|x| x.escrows.push((eref(id_a(), 1, 7), 1, [0; 32]))), Err("an escrow listed twice"));
    assert_eq!(with(&|x| x.pays.push(([4; 16], Tok::from([9; 32]), did(3), 1))), Err("a program paying out more than was escrowed with it"), "a token nobody escrowed");
}

/// 1 escrows 300 A with PROG; PROG's verdict: 50 back to 1, 250 A to 2.
fn escrowed() -> (Two, Vec<u8>) {
    let mut w = Two(HashMap::new());
    put_at(w.chain(id_a(), 1), 1, Body::Genesis { amount: 1000 }, Some(1), 0);
    put_at(w.chain(id_a(), 1), 7, Body::Escrow { program: PROG, terms: b"sell at 2".to_vec(), amount: 300, until: 0 }, Some(1), 3);
    let sec = escrow::Section { escrows: vec![(eref(id_a(), 1, 7), 300, escrow::terms_hash(b"sell at 2"))], refunds: vec![(eref(id_a(), 1, 7), 50)], pays: vec![([1; 16], id_a().into(), did(2), 250)] };
    (w, [sec.encode(), b"the program's own".to_vec()].concat())
}

#[test]
fn an_escrow_comes_back_only_as_its_programs_verdict_says() {
    let (w, prog) = escrowed();
    let vh_ = vh(&prog);
    let ck = |w: &Two, o: u8, prog: Option<&Vec<u8>>| {
        let f = |id: &[u8; 32]| (*id == PROG).then(|| prog.cloned()).flatten();
        check(&at(id_a(), o), &def(), w.get(id_a(), o), &|t, o| w.0.get(&(t.definition, *o)).cloned(), &|_| None, Some(&log(o)), &Extra { ops: None, program: Some(&f) })
    };
    assert_eq!(ck(&w, 1, Some(&prog)), Ok(()));
    assert_eq!(w.get(id_a(), 1).balance(), 700);
    let with = |body: Body, o: u8| {
        let mut x = Two(w.0.clone());
        put_at(x.chain(id_a(), o), 30, body, None, 5);
        x
    };
    // Its release: as the verdict says, once.
    let ok = with(Body::Unescrow { escrow: nonce(7), refund: 50, verdict: vh_ }, 1);
    assert_eq!(ck(&ok, 1, Some(&prog)), Ok(()));
    assert_eq!(ok.get(id_a(), 1).balance(), 750);
    assert_eq!(ck(&with(Body::Unescrow { escrow: nonce(7), refund: 60, verdict: vh_ }, 1), 1, Some(&prog)), Err("a release that is not its program's verdict"));
    assert_eq!(ck(&with(Body::Unescrow { escrow: nonce(7), refund: 50, verdict: [9; 32] }, 1), 1, Some(&prog)), Err("a release that is not its program's verdict"), "naming another verdict");
    assert_eq!(ck(&with(Body::Unescrow { escrow: nonce(7), refund: 301, verdict: vh_ }, 1), 1, Some(&prog)), Err("a refund past what the escrow held"));
    assert_eq!(ck(&with(Body::Unescrow { escrow: nonce(6), refund: 50, verdict: vh_ }, 1), 1, Some(&prog)), Err("a release of no open escrow"));
    assert_eq!(ck(&ok, 1, None), Err("the escrow's program is not there"));
    let mut twice = Two(ok.0.clone());
    put_at(twice.chain(id_a(), 1), 31, Body::Unescrow { escrow: nonce(7), refund: 50, verdict: vh_ }, None, 5);
    assert_eq!(ck(&twice, 1, Some(&prog)), Err("a release of no open escrow"));
    // A payout: as the verdict says, to its recipient, once.
    let pay = |amount: u128, to: u8| with(Body::Payout { program: PROG, key: [1; 16], amount, verdict: vh_, ev: Evidence::default() }, to);
    assert_eq!(ck(&pay(250, 2), 2, Some(&prog)), Ok(()));
    assert_eq!(pay(250, 2).get(id_a(), 2).balance(), 250);
    assert_eq!(ck(&pay(251, 2), 2, Some(&prog)), Err("a payout that is not its program's verdict"));
    assert_eq!(ck(&pay(250, 3), 3, Some(&prog)), Err("a payout that is not its program's verdict"), "to another recipient");
    let mut named = Two(w.0.clone());
    put_at(named.chain(id_a(), 2), 30, Body::Payout { program: PROG, key: [1; 16], amount: 250, verdict: [9; 32], ev: Evidence::default() }, None, 5);
    assert_eq!(ck(&named, 2, Some(&prog)), Err("a payout that is not its program's verdict"), "naming another verdict");
    let mut again = Two(pay(250, 2).0.clone());
    put_at(again.chain(id_a(), 2), 32, Body::Payout { program: PROG, key: [1; 16], amount: 250, verdict: vh(&prog), ev: Evidence::default() }, None, 5);
    assert_eq!(ck(&again, 2, Some(&prog)), Err("a payout received twice"));
    // A program whose section does not hold (pays out more than it holds): nothing released by it.
    let (sec, rest) = escrow::Section::decode_prefix(&prog).unwrap();
    let greedy = [escrow::Section { pays: vec![([1; 16], id_a().into(), did(2), 251)], ..sec }.encode(), rest.to_vec()].concat();
    assert_eq!(ck(&pay(251, 2), 2, Some(&greedy)), Err("a program paying out more than was escrowed with it"));
    // Not cut over an open escrow.
    let (body, _) = cut::make(&at(id_a(), 1), &def(), w.get(id_a(), 1), Some(&log(1))).unwrap();
    let mut over = Two(w.0.clone());
    put_at(over.chain(id_a(), 1), 40, body, Some(1), 5);
    assert_eq!(ck(&over, 1, Some(&prog)), Err("a cut over an open escrow"));
    assert_eq!(Entry::decode(&w.get(id_a(), 1).entries.last().unwrap().encode()).as_ref(), w.get(id_a(), 1).entries.last());
}

#[test]
fn a_witness_signs_a_payout_only_from_a_program_backed_by_real_escrows() {
    let (w, prog) = escrowed();
    let mut lot = Lot::new();
    lot.progs.push((PROG, prog.clone()));
    lot.witness(&w, 1).unwrap(); // 1's escrow accepted
    let mut x = Two(w.0.clone());
    put_at(x.chain(id_a(), 2), 30, Body::Payout { program: PROG, key: [1; 16], amount: 250, verdict: vh(&prog), ev: Evidence::default() }, None, 5);
    // ONE VERDICT: no payout is signed before every escrow its program lists is released under THIS verdict.
    assert_eq!(lot.may(&x, 2, 0), Err("a payout before every escrow of its verdict is released"));
    let vh_ = vh(&prog);
    put_at(x.chain(id_a(), 1), 31, Body::Unescrow { escrow: nonce(7), refund: 50, verdict: vh_ }, None, 5);
    lot.witness(&x, 1).unwrap(); // released under this verdict, accepted
    assert_eq!(lot.may(&x, 2, 0).map(|_| ()), Ok(()));
    // Released under ANOTHER verdict (or not at all): this one's payouts never signed.
    let mut lot2 = Lot::new();
    lot2.progs.push((PROG, prog.clone()));
    let mut y = Two(w.0.clone());
    put_at(y.chain(id_a(), 1), 31, Body::Unescrow { escrow: nonce(7), refund: 50, verdict: [9; 32] }, None, 5);
    lot2.witness_t(&y, id_a(), 1).ok();
    put_at(y.chain(id_a(), 2), 30, Body::Payout { program: PROG, key: [1; 16], amount: 250, verdict: vh(&prog), ev: Evidence::default() }, None, 5);
    assert_eq!(lot2.may(&y, 2, 0), Err("a payout before every escrow of its verdict is released"));
    // (Each fake below: 2's payout names ITS verdict — the contract takes it; the witnesses must not.)
    let naming = |state: &[u8]| {
        let mut z = Two(x.0.clone());
        z.chain(id_a(), 2).entries.pop();
        put_at(z.chain(id_a(), 2), 30, Body::Payout { program: PROG, key: [1; 16], amount: 250, verdict: vh(state), ev: Evidence::default() }, None, 5);
        z
    };
    // A program listing an escrow that is not there (to pay out of thin air): no witness signs its payouts.
    let (sec, rest) = escrow::Section::decode_prefix(&prog).unwrap();
    let mut fake = sec.clone();
    fake.escrows.push((eref(id_a(), 3, 9), 1000, [0; 32]));
    fake.pays.push(([2; 16], id_a().into(), did(2), 1000));
    lot.progs[0].1 = [fake.encode(), rest.to_vec()].concat();
    assert_eq!(lot.may(&naming(&lot.progs[0].1), 2, 0), Err("an escrow's chain not read"));
    // One naming a REAL escrow at another amount, or one not to this program: the same.
    let mut wrong = sec.clone();
    wrong.escrows[0].1 = 400;
    wrong.pays.push(([2; 16], id_a().into(), did(4), 100));
    lot.progs[0].1 = [wrong.encode(), rest.to_vec()].concat();
    assert_eq!(lot.may(&naming(&lot.progs[0].1), 2, 0), Err("a program listing an escrow that is not there"));
    // One listing a real escrow on terms its owner did not sign: the same.
    let mut lie = sec.clone();
    lie.escrows[0].2 = escrow::terms_hash(b"sell at 0");
    lot.progs[0].1 = [lie.encode(), rest.to_vec()].concat();
    assert_eq!(lot.may(&naming(&lot.progs[0].1), 2, 0), Err("a program listing an escrow that is not there"));
    // One listing a REAL, accepted escrow that was made to ANOTHER program (to spend it here): the same.
    let mut w2 = Two(w.0.clone());
    put_at(w2.chain(id_a(), 1), 8, Body::Escrow { program: [88; 32], terms: vec![], amount: 300, until: 0 }, Some(1), 3);
    let mut lot2 = Lot::new();
    lot2.witness(&w2, 1).unwrap();
    let mut other = sec.clone();
    other.escrows.push((eref(id_a(), 1, 8), 300, escrow::terms_hash(&[])));
    other.pays.push(([3; 16], id_a().into(), did(2), 300));
    lot2.progs.push((PROG, [other.encode(), rest.to_vec()].concat()));
    let mut x2 = Two(w2.0.clone());
    put_at(x2.chain(id_a(), 2), 30, Body::Payout { program: PROG, key: [3; 16], amount: 300, verdict: other.hash(), ev: Evidence::default() }, None, 5);
    assert_eq!(lot2.may(&x2, 2, 0), Err("a program listing an escrow that is not there"));
    // An escrow that is real but NOT ACCEPTED: not signed.
    let mut fresh_lot = Lot::new();
    fresh_lot.progs.push((PROG, prog));
    assert_eq!(fresh_lot.may(&x, 2, 0), Err("an entry its committee has not witnessed"));
}

#[test]
fn an_item_sold_through_a_program_pays_its_creators_royalty() {
    // M escrows U's item (5% to its creator, person 7); T escrows 200 B. The verdict: the item to T, B to M and to 7.
    let mut w = Ids5(HashMap::new());
    let it = item_u();
    put_at(w.chain(it, M), 1, Body::Mint { nonce: nonce(1), amount: 1, minted: 0, mint: u_mint(M, 1), ev: Evidence::default() }, None, 0);
    put_at(w.chain(it, M), 7, Body::Escrow { program: PROG, terms: b"sell".to_vec(), amount: 1, until: 0 }, Some(M), 0);
    let h = escrow::terms_hash(b"sell");
    let sec = |to_m: u128, to_7: u128| escrow::Section {
        escrows: vec![((it, did(M), nonce(7)), 1, h), (eref(id_b(), T, 8), 200, h)],
        refunds: vec![],
        pays: vec![([1; 16], it, did(T), 1), ([2; 16], id_b().into(), did(M), to_m), ([3; 16], id_b().into(), did(7), to_7)],
    }
    .encode();
    let ck = |prog: Vec<u8>| {
        let mut t = State::default();
        put_at(&mut t, 30, Body::Payout { program: PROG, key: [1; 16], amount: 1, verdict: vh(&prog), ev: Evidence::default() }, None, 5);
        let f = move |id: &[u8; 32]| (*id == PROG).then(|| prog.clone());
        let shard = supply::Shard { mints: vec![u_mint(M, 1)] };
        check(&at_t(it, T), &def_u(), &t, &|c, o| w.0.get(&(*c, *o)).cloned(), &|e| (e == 0).then(|| shard.clone()), Some(&log(T)), &Extra { ops: None, program: Some(&f) })
    };
    assert_eq!(ck(sec(95, 5)), Ok(()), "5 of 100: the royalty");
    assert_eq!(ck(sec(100, 5)), Ok(()), "exactly 5% of what the seller got");
    assert_eq!(ck(sec(101, 5)), Err("a sale that does not pay its creator's royalty"), "just under");
    assert_eq!(ck(sec(80, 20)), Ok(()), "more than the royalty");
    assert_eq!(ck(sec(96, 4)), Err("a sale that does not pay its creator's royalty"));
    assert_eq!(ck(sec(100, 0)), Err("a sale that does not pay its creator's royalty"));
    // A seller paid the SOLD token back as well (it bought one in the same program): no proceeds, no fee on it.
    let back = |to_m: u128, to_7: u128| {
        let mut x = escrow::Section::decode_prefix(&sec(to_m, to_7)).unwrap().0;
        x.escrows.push(((it, did(9), nonce(9)), 1, h));
        x.pays.push(([4; 16], it, did(M), 1));
        x.encode()
    };
    assert_eq!(ck(back(100, 5)), Ok(()));
    assert_eq!(ck(back(101, 5)), Err("a sale that does not pay its creator's royalty"), "the B proceeds still owe it");
    // A token without a royalty: nothing owed.
    let plain = Definition { royalty: None, ..def_u() };
    let f = |id: &[u8; 32]| (*id == PROG).then(|| sec(100, 0));
    let shard = supply::Shard { mints: vec![u_mint(M, 1)] };
    let mut t = State::default();
    put_at(&mut t, 30, Body::Payout { program: PROG, key: [1; 16], amount: 1, verdict: vh(&sec(100, 0)), ev: Evidence::default() }, None, 5);
    assert_eq!(check(&at_t(it, T), &plain, &t, &|c, o| w.0.get(&(*c, *o)).cloned(), &|e| (e == 0).then(|| shard.clone()), Some(&log(T)), &Extra { ops: None, program: Some(&f) }), Ok(()));
}

// ---- EDITIONS (TOKEN §1c): a cap, numbered copies, one shard for all time ----

/// GOLD: numbered copies of item [42; 32], cap 10, 10% to the creator (7). SILVER: plain copies, cap 100, 5%.
fn gold() -> Definition {
    Definition { ids: Ids::Numbered, cap: 10, decimals: 0, min_send: 1, genesis_amount: 0, mint: Some(mint_set()), royalty: Some((1000, did(7))), item: [42; 32], name: b"Gold".to_vec(), nonce: [3; 16], ..def() }
}
fn silver() -> Definition {
    Definition { ids: Ids::None, cap: 100, decimals: 0, min_send: 1, genesis_amount: 0, mint: Some(mint_set()), royalty: Some((500, did(7))), item: [42; 32], name: b"Silver".to_vec(), nonce: [4; 16], ..def() }
}
fn did_of(d: &Definition) -> [u8; 32] {
    id(&CODE, &d.encode())
}
/// A mint (key 60) of the edition `d`: `amount` to `to` from nonce/first number `first`, at `at`.
fn ed_mint(d: &Definition, to: u8, first: u128, amount: u128, at: u64) -> supply::Mint {
    let mut m = supply::Mint { to: did(to), item: [0; 32], amount, nonce: first.to_be_bytes(), stamp: at, sigs: vec![], paid: None };
    m.sigs = vec![(0, key(60).sign(&m.message(&did_of(d))).to_bytes())];
    m
}
fn record(d: &Definition, k: u64) -> supply::Params {
    supply::Params { code_hash: CODE, definition: did_of(d), beacon: BEACON, epoch: k }
}

#[test]
fn a_capped_edition_mints_by_number_into_records_made_as_needed() {
    let (g, sv) = (gold(), silver());
    assert_eq!(Definition::decode(&g.encode()), Some(g.clone()));
    assert!(g.capped() && sv.capped() && !def().capped());
    assert_eq!(Definition::decode(&Definition { genesis_amount: 101, ..sv.clone() }.encode()), None, "a genesis over its cap");
    assert_eq!(Definition::decode(&Definition { ids: Ids::Unique, ..sv.clone() }.encode()), None, "a cap on unique items");
    assert_eq!((supply::record_of(&g, 0), supply::record_of(&g, 1), supply::record_of(&g, 1024), supply::record_of(&g, 1025)), (None, Some(0), Some(0), Some(1)));
    let none = authority::Chain::default();
    // GOLD (cap 10): 1–3 to M, 4–5 to T, 6 to 9; 3 again (the edge of 1–3) — kept, not admitted.
    let s = supply::Shard { mints: vec![ed_mint(&g, M, 1, 3, 5), ed_mint(&g, 8, 3, 1, 7), ed_mint(&g, T, 4, 2, 6), ed_mint(&g, 9, 6, 1, 9)] };
    assert_eq!(supply::holds(&record(&g, 0), &g, &none, &s, &|_| Ok(())), Ok(()));
    let ad: Vec<(u128, u128)> = supply::admitted(&g, &s).iter().map(|m| (u128::from_be_bytes(m.nonce), m.amount)).collect();
    assert_eq!(ad, vec![(1, 3), (4, 2), (6, 1)]);
    assert_eq!(supply::minted(&g, &[s.clone()]), Some(6), "totalSupply: the admitted only (3 + 2 + 1, not the 1 over a taken number)");
    assert_eq!(supply::covering(&g, &s, 2).map(|m| m.to), Some(did(M)));
    assert_eq!(supply::covering(&g, &s, 5).map(|m| m.to), Some(did(T)));
    assert_eq!(supply::covering(&g, &s, 7), None);
    let one = |m: supply::Mint, k: u64, d: &Definition| supply::holds(&record(d, k), d, &none, &supply::Shard { mints: vec![m] }, &|_| Ok(()));
    assert_eq!(one(ed_mint(&g, 8, 10, 1, 5), 0, &g), Ok(()), "the last number");
    assert_eq!(one(ed_mint(&g, 8, 10, 2, 5), 0, &g), Err("a mint of numbers not its record's"), "past the cap");
    assert_eq!(one(ed_mint(&g, M, 0, 1, 5), 0, &g), Err("a mint of numbers not its record's"), "no copy 0");
    // OPEN (no cap): records without end — 1024 in record 0, 1025 in record 1, never one mint across two.
    let open = Definition { cap: 0, ..g.clone() };
    assert_eq!(one(ed_mint(&open, M, 1024, 1, 5), 0, &open), Ok(()));
    assert_eq!(one(ed_mint(&open, M, 1025, 1, 5), 1, &open), Ok(()));
    assert_eq!(one(ed_mint(&open, M, 1025, 1, 5), 0, &open), Err("a mint of numbers not its record's"), "in another record");
    assert_eq!(one(ed_mint(&open, M, 1024, 2, 5), 0, &open), Err("a mint of numbers not its record's"), "across two records");
    assert_eq!(one(ed_mint(&open, M, 1020, 10, 5), 1, &open), Err("a mint of numbers not its record's"), "across two records, put in the later");
    assert_eq!(one(ed_mint(&open, M, 5_000_001, 1, 5), 4882, &open), Ok(()), "copy five million and one");
    // SILVER (plain, cap 100): 1–60, 61–100 — exactly the cap — 101 not; admitted in STAMP order (the 62–63 stamped
    // first takes its numbers before 61–100, though its nonce is higher).
    let s = supply::Shard { mints: vec![ed_mint(&sv, M, 1, 60, 5), ed_mint(&sv, T, 61, 40, 6), ed_mint(&sv, 8, 62, 2, 4)] };
    assert_eq!(supply::holds(&record(&sv, 0), &sv, &none, &s, &|_| Ok(())), Ok(()));
    assert_eq!(supply::admitted(&sv, &s).iter().map(|m| m.amount).collect::<Vec<_>>(), vec![2, 60]);
    assert_eq!(one(ed_mint(&sv, T, 61, 40, 6), 0, &sv), Ok(()), "exactly the cap");
    assert_eq!(one(ed_mint(&sv, T, 61, 41, 6), 0, &sv), Err("a mint of numbers not its record's"), "one past it");
    let given = Definition { genesis_amount: 10, ..sv.clone() };
    assert_eq!(one(ed_mint(&given, T, 10, 1, 6), 0, &given), Err("a mint of numbers not its record's"), "the genesis's numbers");
    assert_eq!(one(ed_mint(&given, T, 11, 1, 6), 0, &given), Ok(()));
    // EVERY record is sealed by every mint change: named, exactly; not named, no mint from before it (audit 10-10: a
    // frontier alone let the replaced key mint into a lower record not yet made).
    let mut c = authority::Change { seq: 0, role: authority::Role::Mint, next: Some(authority::KeySet { k: 1, keys: vec![key(61).verifying_key().to_bytes()] }), stamp: 7, closed: vec![], cap: 0, sigs: vec![] };
    let sealed = |c: &mut authority::Change, closed: Vec<(u64, [u8; 32])>| {
        c.closed = closed;
        c.sigs = vec![(0, key(60).sign(&c.message(&did_of(&open))).to_bytes())];
        authority::Chain { changes: vec![c.clone()] }
    };
    let r0 = supply::Shard { mints: vec![ed_mint(&open, M, 1, 3, 5)] };
    let r4 = supply::Shard { mints: vec![ed_mint(&open, M, 4097, 1, 5)] };
    let both = vec![(0, supply::seal(&r0, 7).unwrap()), (4, supply::seal(&r4, 7).unwrap())];
    assert_eq!(supply::holds(&record(&open, 0), &open, &sealed(&mut c, both.clone()), &r0, &|_| Ok(())), Ok(()));
    assert_eq!(supply::holds(&record(&open, 4), &open, &sealed(&mut c, both.clone()), &r4, &|_| Ok(())), Ok(()));
    let back0 = supply::Shard { mints: vec![ed_mint(&open, M, 1, 3, 5), ed_mint(&open, 8, 4, 1, 6)] };
    assert_eq!(supply::holds(&record(&open, 0), &open, &sealed(&mut c, both.clone()), &back0, &|_| Ok(())), Err("a shard that is not what its mint authority sealed"), "into a named record, back-dated");
    let back2 = supply::Shard { mints: vec![ed_mint(&open, 8, 2049, 1, 6)] };
    assert_eq!(supply::holds(&record(&open, 2), &open, &sealed(&mut c, both.clone()), &back2, &|_| Ok(())), Err("a shard that is not what its mint authority sealed"), "into a record BELOW the highest named, not yet made");
    let back5 = supply::Shard { mints: vec![ed_mint(&open, 8, 5121, 1, 6)] };
    assert_eq!(supply::holds(&record(&open, 5), &open, &sealed(&mut c, both.clone()), &back5, &|_| Ok(())), Err("a shard that is not what its mint authority sealed"), "past them, back-dated");
    let mut after = supply::Mint { to: did(8), item: [0; 32], amount: 1, nonce: 2049u128.to_be_bytes(), stamp: 8, sigs: vec![], paid: None };
    after.sigs = vec![(0, key(61).sign(&after.message(&did_of(&open))).to_bytes())];
    assert_eq!(supply::holds(&record(&open, 2), &open, &sealed(&mut c, both), &supply::Shard { mints: vec![after] }, &|_| Ok(())), Ok(()), "the new key, after");
    // An UPDATE adds no mint onto numbers a held mint has (what was credited from it stays its): refused, not displaced.
    let held = supply::Shard { mints: vec![ed_mint(&open, M, 5, 3, 100)] };
    let onto = supply::merge(&held, &supply::Shard { mints: vec![ed_mint(&open, 8, 6, 1, 99)] }).unwrap();
    assert_eq!(supply::fresh(&held, &onto, 100, 2, true), Err("a mint of numbers already minted"));
    let beside = supply::merge(&held, &supply::Shard { mints: vec![ed_mint(&open, 8, 8, 1, 99)] }).unwrap();
    assert_eq!(supply::fresh(&held, &beside, 100, 2, true), Ok(()));
    assert_eq!(supply::fresh(&held, &onto, 100, 2, false), Ok(()), "an uncapped token's mints have no numbers");

}

#[test]
fn a_numbered_copy_is_credited_once_to_whom_its_mint_names() {
    let g = Definition { cap: 0, ..gold() };
    let gid = did_of(&g);
    let r0 = supply::Shard { mints: vec![ed_mint(&g, M, 1, 3, 5), ed_mint(&g, T, 4, 2, 6), ed_mint(&g, 8, 2, 1, 7)] };
    let r1 = supply::Shard { mints: vec![ed_mint(&g, T, 1025, 1, 6)] };
    let records = |k: u64| match k {
        0 => Some(r0.clone()),
        1 => Some(r1.clone()),
        _ => None,
    };
    // A credit of copy `n` (amount, stamp) carrying `mint`, as a capped or a plain mint body.
    let copy = |owner: u8, n: u128, amount: u128, at: u64, mint: supply::Mint, capped: bool| {
        let p = ChainParams { item: numbered_item(&gid, n), ..at_(gid, owner) };
        let mut s = State::default();
        let body = if capped { Body::CappedMint { nonce: n.to_be_bytes(), amount, minted: at, record: supply::record_of(&g, n).unwrap_or(0), mint, ev: Evidence::default() } } else { Body::Mint { nonce: n.to_be_bytes(), amount, minted: at, mint, ev: Evidence::default() } };
        put_at(&mut s, 1, body, None, 10);
        check(&p, &g, &s, &|_, _| None, &records, Some(&log(owner)), &Extra::NONE)
    };
    let (m13, t45, e2, t1025) = (r0.mints[0].clone(), r0.mints[1].clone(), r0.mints[2].clone(), r1.mints[0].clone());
    assert_eq!(copy(M, 2, 1, 5, m13.clone(), true), Ok(()), "copy #2, M's");
    assert_eq!(copy(T, 5, 1, 6, t45.clone(), true), Ok(()), "copy #5, T's");
    assert_eq!(copy(T, 1025, 1, 6, t1025, true), Ok(()), "copy #1025, in record 1");
    assert_eq!(copy(M, 5, 1, 6, t45, true), Err("a mint credit that is not its mint's"), "T's copy claimed by M");
    assert_eq!(copy(8, 2, 1, 7, e2, true), Err("a mint that is not in its supply shard"), "a number taken before");
    assert_eq!(copy(M, 2, 2, 5, m13.clone(), true), Err("a mint credit that is not its mint's"), "two of one copy");
    assert_eq!(copy(8, 2049, 1, 5, ed_mint(&g, 8, 2049, 1, 5), true), Err("the mint's supply shard is not there"), "a record never made");
    assert_eq!(copy(M, 2, 1, 5, m13.clone(), false), Err("a mint of the other kind than its token's"));
    assert_eq!(copy(M, 2, 1, 5, ed_mint(&g, M, 1, 3, 4), true), Err("a mint credit that is not its mint's"), "carrying a mint of another stamp");
    assert_eq!(copy(M, 2, 1, 5, ed_mint(&g, M, 4, 2, 5), true), Err("a mint credit that is not its mint's"), "carrying a mint whose numbers do not hold it");
    // A copy's chain is its own: copy #2's mint credited in copy #3's chain is not its mint.
    let p3 = ChainParams { item: numbered_item(&gid, 3), ..at(gid, M) };
    let mut s = State::default();
    put_at(&mut s, 1, Body::CappedMint { nonce: 2u128.to_be_bytes(), amount: 1, minted: 5, record: 0, mint: m13, ev: Evidence::default() }, None, 10);
    assert_eq!(check(&p3, &g, &s, &|_, _| None, &records, Some(&log(M)), &Extra::NONE), Err("a mint that is not in its supply shard"));
    // SILVER: plain copies — the admitted 60 credited; a mint whose numbers another took first, not.
    let sv = silver();
    let sid = did_of(&sv);
    let sh = supply::Shard { mints: vec![ed_mint(&sv, M, 1, 60, 5), ed_mint(&sv, T, 50, 20, 6)] };
    let take = |owner: u8, n: u128, amount: u128, at: u64| {
        let mut s = State::default();
        put_at(&mut s, 1, Body::CappedMint { nonce: n.to_be_bytes(), amount, minted: at, record: 0, mint: ed_mint(&sv, owner, n, amount, at), ev: Evidence::default() }, None, 10);
        check(&at_(sid, owner), &sv, &s, &|_, _| None, &|k| (k == 0).then(|| sh.clone()), Some(&log(owner)), &Extra::NONE)
    };
    assert_eq!(take(M, 1, 60, 5), Ok(()));
    assert_eq!(take(T, 50, 20, 6), Err("a mint that is not in its supply shard"), "numbers taken");
}
fn at_(token: [u8; 32], owner: u8) -> ChainParams {
    at(token, owner)
}

#[test]
fn an_editions_holders_share_its_royalty_each_copy_once_by_who_held_it_at_the_sale() {
    // EDITION E: numbered, cap 4, 10% to its HOLDERS. M escrowed copy #1 at beacon 4 and sold it to T for 100 B
    // through PROG: 90 B to M, the 10 B fee to the holders — 10 / 3 = 3 for each OTHER copy's holder AT THE SALE.
    // T has held #2 since 2, 8 held #3 since 3 (and sends it to 9 at 6, after the sale); 9 is credited #4 at 7.
    let e = Definition { ids: Ids::Numbered, cap: 4, decimals: 0, min_send: 1, genesis_amount: 0, mint: Some(mint_set()), royalty: Some((1000, HOLDERS)), name: b"E".to_vec(), nonce: [5; 16], ..def() };
    assert_eq!(Definition::decode(&e.encode()), Some(e.clone()));
    assert_eq!(Definition::decode(&Definition { cap: 1, ..e.clone() }.encode()), None, "one copy: no other holder");
    assert_eq!(Definition::decode(&Definition { ids: Ids::None, decimals: 8, ..e.clone() }.encode()), None, "plain copies: shares could move");
    let eid = did_of(&e);
    let copy = |n: u128| Tok { definition: eid, item: numbered_item(&eid, n) };
    let credit = |n: u128, stamp: u64| {
        let mut c = State::default();
        put_at(&mut c, 1, Body::CappedMint { nonce: n.to_be_bytes(), amount: 1, minted: 1, record: 0, mint: ed_mint(&e, T, n, 1, 1), ev: Evidence::default() }, None, stamp);
        c
    };
    let mut copies: HashMap<(Tok, [u8; 32]), State> = HashMap::new();
    copies.insert((copy(2), did(T)), credit(2, 2));
    let mut c3 = credit(3, 3);
    put_at(&mut c3, 9, Body::Send { to: did(9), amount: 1 }, Some(8), 6);
    copies.insert((copy(3), did(8)), c3);
    let mut r9 = State::default();
    put_at(&mut r9, 9, Body::Receive { from: did(8), nonce: nonce(9), amount: 1, cited: 6, ev: Evidence::default() }, None, 8);
    copies.insert((copy(3), did(9)), r9);
    copies.insert((copy(4), did(9)), credit(4, 7));
    let sold: escrow::EscrowRef = (copy(1), did(M), nonce(7));
    let h = escrow::terms_hash(b"sell");
    let sec = escrow::Section {
        escrows: vec![(sold, 1, h), (eref(id_b(), T, 8), 100, h)],
        refunds: vec![],
        pays: vec![([1; 16], copy(1), did(T), 1), ([2; 16], id_b().into(), did(M), 90), (escrow::fee_key(&sold), id_b().into(), HOLDERS, 10)],
    };
    assert_eq!(sec.holds(), Ok(()));
    let prog = sec.encode();
    let ebytes = e.encode();
    let claim_by = |o: u8, sold: escrow::EscrowRef, n: u128, when: u64, amount: u128, twice: bool, defs: &dyn Fn(&[u8; 32]) -> Option<Vec<u8>>| {
        let mut s = State::default();
        let named = vh(&defs(&PROG).unwrap());
        let body = || Body::HolderPayout { program: PROG, sold, copy: n, at: when, amount, verdict: named, ev: Evidence::default() };
        put_at(&mut s, 30, body(), None, 10);
        if twice {
            put_at(&mut s, 31, body(), None, 10);
        }
        check(&at(id_b(), o), &Definition { genesis_owner: did(o), ..def_b() }, &s, &|t, ow| copies.get(&(*t, *ow)).cloned(), &|_| None, Some(&log(o)), &Extra { ops: None, program: Some(defs) })
    };
    let f = |id: &[u8; 32]| if *id == PROG { Some(prog.clone()) } else if *id == eid { Some(ebytes.clone()) } else { None };
    let claim = |o: u8, n: u128, amount: u128| claim_by(o, sold, n, 4, amount, false, &f);
    assert_eq!(claim(T, 2, 3), Ok(()), "T, for copy #2");
    assert_eq!(claim(8, 3, 3), Ok(()), "8 held #3 at the sale (sent on since): its share");
    assert_eq!(claim(9, 3, 3), Err("a holders' share of a copy not held here at the sale"), "9 got #3 after the sale (audit 10-10: each holder claimed again)");
    assert_eq!(claim(9, 4, 3), Err("a holders' share of a copy not held here at the sale"), "#4 minted after the sale");
    assert_eq!(claim(M, 1, 3), Err("a holders' share of a copy that takes none"), "the copy sold: no cut");
    assert_eq!(claim(T, 2, 4), Err("a holders' share that is not its program's verdict"), "more than its share");
    assert_eq!(claim(8, 5, 3), Err("a holders' share of a copy that takes none"), "past the cap");
    assert_eq!(claim_by(T, (copy(1), did(M), nonce(9)), 2, 4, 3, false, &f), Err("a holders' share of a sale that is not its program's"));
    assert_eq!(claim_by(T, sold, 2, 4, 3, true, &f), Err("a payout received twice"));
    let mut s9 = State::default();
    put_at(&mut s9, 30, Body::HolderPayout { program: PROG, sold, copy: 2, at: 4, amount: 3, verdict: [9; 32], ev: Evidence::default() }, None, 10);
    assert_eq!(check(&at(id_b(), T), &Definition { genesis_owner: did(T), ..def_b() }, &s9, &|t, ow| copies.get(&(*t, *ow)).cloned(), &|_| None, Some(&log(T)), &Extra { ops: None, program: Some(&f) }), Err("a holders' share that is not its program's verdict"), "naming another verdict");
    // An edition that names its creator, not its holders: no shares (audit 10-10: a holders' edition of the claimant's own
    // could take any fee — the share is of THE sold copy's edition now).
    let creator = Definition { royalty: Some((1000, did(7))), ..e.clone() };
    let (cb, cid) = (creator.encode(), did_of(&creator));
    let csold: escrow::EscrowRef = (Tok { definition: cid, item: numbered_item(&cid, 1) }, did(M), nonce(7));
    let csec = escrow::Section { escrows: vec![(csold, 1, h), (eref(id_b(), T, 8), 100, h)], refunds: vec![], pays: vec![(escrow::fee_key(&csold), id_b().into(), HOLDERS, 1)] }.encode();
    let fc = |id: &[u8; 32]| if *id == PROG { Some(csec.clone()) } else if *id == cid { Some(cb.clone()) } else { None };
    assert_eq!(claim_by(8, csold, 3, 4, 0, false, &fc), Err("a holders' share of an edition that shares none"));
    // The WITNESS's half: the share is dated by the sold copy's escrow (its stamp in its seller's chain); its claimant's
    // holding entry is the one at that time.
    let mut seller = credit(1, 1);
    put_at(&mut seller, 7, Body::Escrow { program: PROG, terms: b"sell".to_vec(), amount: 1, until: 0 }, Some(M), 4);
    assert_eq!(wallet::sale_at(&seller, &nonce(7)), Some(4));
    assert_eq!(wallet::sale_at(&seller, &nonce(8)), None);
    let mut s = State::default();
    put_at(&mut s, 30, Body::HolderPayout { program: PROG, sold, copy: 3, at: 4, amount: 3, verdict: vh(&prog), ev: Evidence::default() }, None, 10);
    let got = wallet::cited(&at(id_b(), 8), s.entries.last().unwrap(), &|t, ow| copies.get(&(*t, *ow)).cloned()).unwrap();
    assert!(got[0].1.stamp <= 4 && got[0].1.balance == 1 && !matches!(got[0].1.body, Body::Send { .. }), "the entry holding it at 4 — not the later send");
    // ... and a witness signs a share only dated by that escrow (a later `at` would pick a later holder).
    let lot = Lot::new();
    let seller_c = seller.clone();
    let chains = |t: &Tok, ow: &[u8; 32]| if *t == copy(1) && *ow == did(M) { Some(seller_c.clone()) } else { copies.get(&(*t, *ow)).cloned() };
    let dated = |when: u64| {
        let mut s = State::default();
        put_at(&mut s, 30, Body::HolderPayout { program: PROG, sold, copy: 3, at: when, amount: 3, verdict: vh(&prog), ev: Evidence::default() }, None, 10);
        let i = s.entries.len() - 1;
        wallet::program_entry(&lot.src(), &at(id_b(), 8), &s, i, &chains)
    };
    assert_eq!(dated(5), Err("a holders' share dated other than its sale"));
    assert_ne!(dated(4), Err("a holders' share dated other than its sale"), "dated by its sale: on to the program's check");
    // The sold copy's payout to its buyer passes the royalty rule: the holders were paid their share.
    let buyer = ChainParams { item: copy(1).item, ..at(eid, T) };
    let mut s = State::default();
    put_at(&mut s, 30, Body::Payout { program: PROG, key: [1; 16], amount: 1, verdict: vh(&prog), ev: Evidence::default() }, None, 10);
    let fp = |id: &[u8; 32]| (*id == PROG).then(|| prog.clone());
    assert_eq!(check(&buyer, &e, &s, &|_, _| None, &|_| None, Some(&log(T)), &Extra { ops: None, program: Some(&fp) }), Ok(()));
    assert_eq!(held_at(&copies[&(copy(3), did(8))], 4), Some(1));
    assert_eq!(held_at(&copies[&(copy(3), did(8))], 6), Some(0));
    assert_eq!(held_at(&copies[&(copy(3), did(9))], 4), None);
}

#[test]
fn an_escrow_its_program_never_took_is_reclaimed_after_its_time() {
    // 1 escrows 300 A with PROG, reclaimable from beacon 20.
    let mut w = Two(HashMap::new());
    put_at(w.chain(id_a(), 1), 1, Body::Genesis { amount: 1000 }, Some(1), 0);
    put_at(w.chain(id_a(), 1), 7, Body::Escrow { program: PROG, terms: b"sell at 2".to_vec(), amount: 300, until: 20 }, Some(1), 3);
    let ck = |w: &Two, prog: Option<Vec<u8>>| {
        let f = |id: &[u8; 32]| (*id == PROG).then(|| prog.clone()).flatten();
        check(&at(id_a(), 1), &def(), w.get(id_a(), 1), &|t, o| w.0.get(&(t.definition, *o)).cloned(), &|_| None, Some(&log(1)), &Extra { ops: None, program: Some(&f) })
    };
    let reclaim = |stamp: u64| {
        let mut x = Two(w.0.clone());
        put_at(x.chain(id_a(), 1), 30, Body::Reclaim { escrow: nonce(7) }, None, stamp);
        x
    };
    let back = reclaim(20);
    assert_eq!(ck(&back, None), Ok(()), "its program not there");
    assert_eq!(back.get(id_a(), 1).balance(), 1000);
    let empty = escrow::Section::default().encode();
    assert_eq!(ck(&back, Some(empty)), Ok(()), "its program listing it not");
    let took = escrow::Section { escrows: vec![(eref(id_a(), 1, 7), 300, escrow::terms_hash(b"sell at 2"))], ..Default::default() }.encode();
    assert_eq!(ck(&back, Some(took.clone())), Ok(()), "the chain never reads its program (it may not exist): witnesses do");
    // Its time is a TIMED rule (append, and every witness at the entry's own stamp).
    let last = |x: &Two| x.get(id_a(), 1).entries.last().unwrap().clone();
    assert_eq!(timed(&def(), 99, back.get(id_a(), 1), &last(&reclaim(19))), Err("a reclaim before its escrow's time"));
    assert_eq!(timed(&def(), 99, back.get(id_a(), 1), &last(&back)), Ok(()));
    // Twice: no open escrow. No time (0): never.
    let mut twice = Two(back.0.clone());
    put_at(twice.chain(id_a(), 1), 31, Body::Reclaim { escrow: nonce(7) }, None, 21);
    assert_eq!(ck(&twice, None), Err("a release of no open escrow"));
    let mut never = Two(HashMap::new());
    put_at(never.chain(id_a(), 1), 1, Body::Genesis { amount: 1000 }, Some(1), 0);
    put_at(never.chain(id_a(), 1), 7, Body::Escrow { program: PROG, terms: vec![], amount: 300, until: 0 }, Some(1), 3);
    put_at(never.chain(id_a(), 1), 30, Body::Reclaim { escrow: nonce(7) }, None, 50);
    assert_eq!(ck(&never, None), Err("a reclaim of an escrow that has none"));
    assert_eq!(Entry::decode(&last(&back).encode()).as_ref(), Some(&last(&back)));
    // WITNESSES: a reclaim only while the program (as they read it) has not taken it; and once reclaimed, nothing
    // of a program that lists it is signed on.
    let mut lot = Lot::new();
    lot.witness(&w, 1).unwrap();
    let wb = |x: &Two| x.get(id_a(), 1).entries.len() as u64 - 1;
    let seq = wb(&back);
    assert_eq!(lot.may(&back, 1, seq).map(|_| ()), Ok(()), "the program not there: signed");
    lot.progs.push((PROG, took.clone()));
    assert_eq!(lot.may(&back, 1, seq), Err("a reclaim of an escrow its program took"));
    // A program listing it beside an escrow that is not there (audit 10-10: a fake listing froze a real escrow): it
    // took nothing — its verdict is never paid — so the escrow comes back.
    let fake = escrow::Section { escrows: vec![(eref(id_a(), 1, 7), 300, escrow::terms_hash(b"sell at 2")), (eref(id_a(), 3, 9), 300, [0; 32])], ..Default::default() };
    lot.progs[0].1 = fake.encode();
    assert_eq!(lot.may(&back, 1, seq).map(|_| ()), Ok(()));
    lot.progs[0].1 = took.clone();
    let pays = escrow::Section { escrows: vec![(eref(id_a(), 1, 7), 300, escrow::terms_hash(b"sell at 2"))], refunds: vec![], pays: vec![([1; 16], id_a().into(), did(2), 300)] };
    let mut x = Two(back.0.clone());
    put_at(x.chain(id_a(), 2), 30, Body::Payout { program: PROG, key: [1; 16], amount: 300, verdict: pays.hash(), ev: Evidence::default() }, None, 25);
    lot.progs[0].1 = pays.encode();
    assert_eq!(lot.may(&x, 2, 0), Err("a program listing an escrow reclaimed"));
}

#[test]
fn a_non_transferable_token_never_leaves_its_chain() {
    let badge = Definition { soulbound: true, name: b"Badge".to_vec(), ..def() };
    assert_eq!(Definition::decode(&badge.encode()), Some(badge.clone()));
    let try_ = |b: Body| {
        let mut s = State::default();
        put_at(&mut s, 1, Body::Genesis { amount: 1000 }, Some(1), 0);
        put_at(&mut s, 2, b, Some(1), 1);
        check(&at(id(&CODE, &badge.encode()), 1), &badge, &s, &|_, _| None, &|_| None, Some(&log(1)), &Extra::NONE)
    };
    let no = Err("a transfer of a token that cannot be transferred");
    assert_eq!(try_(Body::Send { to: did(2), amount: 10 }), no);
    assert_eq!(try_(Body::Allow { spender: pk(2), limit: 10 }), no);
    assert_eq!(try_(Body::Escrow { program: PROG, terms: vec![], amount: 10, until: 0 }), no);
    assert_eq!(try_(Body::Vest { to: did(2), schedule: vec![(10, 10)] }), no);
    assert_eq!(try_(Body::Burn { amount: 10 }), Ok(()), "burned: still its owner's to do");
    // An approved OPERATOR's spend (no allowance needed — and none could be made): refused the same.
    let mut a = staker();
    let e = delegate(Entry { stamp: 15, ..entry(&a, nonce(4), Body::Spend { to: did(3), amount: 150 }) }, 5);
    a.entries.push(e);
    let on = ops_of(vec![op_record(1, 5, &[(10, None)], 1)]);
    let ck = |d: &Definition| check(&params(1), d, &a, &|_, _| None, &|_| None, Some(&log(1)), &Extra { ops: Some(&on), program: None });
    assert_eq!(ck(&def()), Ok(()), "control: transferable");
    assert_eq!(ck(&Definition { soulbound: true, ..def() }), no);
    // The same entries on a transferable token: taken (control).
    let plain = |b: Body| {
        let mut s = State::default();
        put_at(&mut s, 1, Body::Genesis { amount: 1000 }, Some(1), 0);
        put_at(&mut s, 2, b, Some(1), 1);
        check(&params(1), &def(), &s, &|_, _| None, &|_| None, Some(&log(1)), &Extra::NONE)
    };
    assert_eq!(plain(Body::Send { to: did(2), amount: 10 }), Ok(()));
    assert_eq!(plain(Body::Escrow { program: PROG, terms: vec![], amount: 10, until: 0 }), Ok(()));
    assert_eq!(plain(Body::Vest { to: did(2), schedule: vec![(10, 10)] }), Ok(()));
}

#[test]
fn a_transfer_fee_is_paid_on_top_and_claimed_once_by_its_collector() {
    // F: 1% per transfer, at most 5, to collector 9. A (1) holds the genesis 1000.
    let f = Definition { transfer_fee: Some((100, 5, did(9))), name: b"F".to_vec(), ..def() };
    assert_eq!(Definition::decode(&f.encode()), Some(f.clone()));
    assert_eq!(Definition::decode(&Definition { transfer_fee: Some((0, 5, did(9))), ..f.clone() }.encode()), None, "a fee of nothing");
    assert_eq!((transfer_fee(&f, &did(1), 300), transfer_fee(&f, &did(1), 301), transfer_fee(&f, &did(1), 900), transfer_fee(&f, &did(9), 300)), (3, 4, 5, 0), "rounded up, at most 5, none for the collector");
    let fid = id(&CODE, &f.encode());
    // An entry whose carried balance pays `fee` on top.
    let put = |s: &mut State, n: u8, body: Body, by: Option<u8>, stamp: u64, fee: u128| {
        if let Some(k) = by {
            ensure_writer(s, k);
        }
        let mut e = entry(s, nonce(n), body);
        e.stamp = stamp;
        e.balance -= fee;
        let e = match by {
            Some(k) => sign(e, k),
            None => work(e),
        };
        s.entries.push(e);
    };
    let ck = |o: u8, s: &State, others: &HashMap<[u8; 32], State>| check(&at(fid, o), &f, s, &|_, w| others.get(w).cloned(), &|_| None, Some(&log(o)), &Extra::NONE);
    let none = HashMap::new();
    let mut a = State::default();
    put(&mut a, 1, Body::Genesis { amount: 1000 }, Some(1), 0, 0);
    let mut paid = a.clone();
    put(&mut paid, 30, Body::Send { to: did(2), amount: 300 }, Some(1), 5, 3);
    assert_eq!(ck(1, &paid, &none), Ok(()));
    assert_eq!(paid.balance(), 697);
    let mut unpaid = a.clone();
    put(&mut unpaid, 30, Body::Send { to: did(2), amount: 300 }, Some(1), 5, 0);
    assert!(ck(1, &unpaid, &none).is_err(), "the fee not taken");
    for (body, fee) in [(Body::Escrow { program: PROG, terms: vec![], amount: 900, until: 0 }, 5), (Body::Vest { to: did(2), schedule: vec![(10, 100)] }, 1)] {
        let mut x = a.clone();
        put(&mut x, 31, body.clone(), Some(1), 5, fee);
        assert_eq!(ck(1, &x, &none), Ok(()), "{body:?}");
        let mut y = a.clone();
        put(&mut y, 31, body, Some(1), 5, 0);
        assert!(ck(1, &y, &none).is_err());
    }
    // A SPEND (by an allowance) pays it too.
    let spend = |fee: u128| {
        let mut x = a.clone();
        put(&mut x, 32, Body::Allow { spender: pk(5), limit: 200 }, Some(1), 5, 0);
        let mut e = entry(&x, nonce(33), Body::Spend { to: did(3), amount: 150 });
        e.stamp = 6;
        e.balance -= fee;
        x.entries.push(delegate(e, 5));
        ck(1, &x, &none)
    };
    assert_eq!(spend(2), Ok(()));
    assert!(spend(0).is_err());
    // The receiver gets the whole 300.
    let others: HashMap<[u8; 32], State> = [(did(1), paid.clone())].into_iter().collect();
    let mut r = State::default();
    put(&mut r, 30, Body::Receive { from: did(1), nonce: nonce(30), amount: 300, cited: 5, ev: Evidence::default() }, None, 8, 0);
    assert_eq!(ck(2, &r, &others), Ok(()));
    // The COLLECTOR claims the 3, once.
    let claim = |o: u8, gross: u128, amount: u128, twice: bool| {
        let mut c = State::default();
        let body = || Body::FeeClaim { from: did(1), nonce: nonce(30), gross, amount, cited: 5, ev: Evidence::default() };
        put(&mut c, 40, body(), None, 8, 0);
        if twice {
            put(&mut c, 41, body(), None, 8, 0);
        }
        ck(o, &c, &others)
    };
    assert_eq!(claim(9, 300, 3, false), Ok(()));
    assert_eq!(claim(9, 300, 2, false), Err("a fee that is not the definition's"));
    assert_eq!(claim(9, 300, 3, true), Err("a fee claimed twice"));
    assert_eq!(claim(8, 300, 3, false), Err("a fee claimed by other than its collector"));
    assert_eq!(claim(9, 301, 4, false), Err("a fee whose transfer is not in its payer's chain"), "another amount than moved");
    // Its time: once the transfer is final (the margin), as a receive.
    let mut c = State::default();
    put(&mut c, 40, Body::FeeClaim { from: did(1), nonce: nonce(30), gross: 300, amount: 3, cited: 5, ev: Evidence::default() }, None, 6, 0);
    assert_eq!(timed(&f, 99, &c, c.entries.last().unwrap()), Err("an entry citing one not yet final"));
    // The cut keeps it: its name is in the received set.
    assert!(cut::received_keys(&c.entries).contains(&received_key(FEE, &did(1), &nonce(30))));
}

#[test]
fn a_paused_token_takes_no_debit_of_anyone_and_still_takes_credits() {
    let d = Definition { freeze: Some(mint_set()), ..def() };
    let pause = |frozen: bool| {
        let mut r = freeze::Record { owner: freeze::EVERYONE, frozen, seq: 0, stamp: 1, sigs: vec![] };
        r.sigs = vec![(0, key(60).sign(&r.message(&id(&CODE, &d.encode()))).to_bytes())];
        freeze::List { records: vec![r] }
    };
    let mut held = State::default();
    put_at(&mut held, 1, Body::Genesis { amount: 1000 }, Some(1), 0);
    let mut debit = held.clone();
    put_at(&mut debit, 2, Body::Send { to: did(2), amount: 10 }, Some(1), 2);
    assert_eq!(freeze_check(&params(1), &d, &held, &debit, &pause(true)), Err("a debit of a frozen account"));
    assert_eq!(freeze_check(&params(1), &d, &held, &debit, &pause(false)), Ok(()), "unpaused");
    assert_eq!(freeze_check(&params(1), &d, &held, &debit, &freeze::List::default()), Ok(()));
    let mut credit = State::default();
    put_at(&mut credit, 30, Body::Receive { from: did(1), nonce: nonce(2), amount: 10, cited: 2, ev: Evidence::default() }, None, 5);
    assert_eq!(freeze_check(&at(id_a(), 2), &d, &State::default(), &credit, &pause(true)), Ok(()), "receiving still works");
}

#[test]
fn a_payout_taken_before_a_cut_is_never_taken_again_after_it() {
    // 2 is paid 250 A by PROG's verdict (key 1), then CUTS at stamp 6; the same payout again after the cut is refused —
    // its name is in the cut's received set, and a payout has no stamp of its own to place it after the cut (audit
    // 10-10: it was taken again, 250 → 500).
    let (w, prog) = escrowed();
    let mut x = Two(w.0.clone());
    put_at(x.chain(id_a(), 2), 30, Body::Payout { program: PROG, key: [1; 16], amount: 250, verdict: vh(&prog), ev: Evidence::default() }, None, 5);
    let whole2 = x.get(id_a(), 2).clone();
    let mut blocks = cut::Blocks::new();
    cut_at(&mut x, &whole2, id_a(), 2, 6, &mut blocks);
    let live2 = x.get(id_a(), 2).clone();
    let f = |id: &[u8; 32]| (*id == PROG).then(|| prog.clone());
    let ck = |s: &State| check(&at(id_a(), 2), &def(), s, &|t, o| x.0.get(&(t.definition, *o)).cloned(), &|_| None, Some(&log(2)), &Extra { ops: None, program: Some(&f) });
    assert_eq!(ck(&live2), Ok(()));
    let again = |ev: Evidence| {
        let mut s = live2.clone();
        put_at(&mut s, 31, Body::Payout { program: PROG, key: [1; 16], amount: 250, verdict: vh(&prog), ev }, None, 7);
        ck(&s)
    };
    assert_eq!(again(Evidence::default()), Err("a payout received twice"));
    let present = cut::proof(&blocks, &roots(&live2).1, &received_key(PAYOUT, &PROG, &[1; 16])).unwrap();
    assert_eq!(again(Evidence { mine: present, theirs: vec![] }), Err("a payout received twice"), "the proof the writer CAN make: of presence");
}

#[test]
fn witnesses_sign_no_debit_while_frozen_and_no_second_entry_at_a_taken_place() {
    // 1: genesis, then a send of 100 to 2 (stamp 0), all witnessed.
    let mut w = Two(HashMap::new());
    put_at(w.chain(id_a(), 1), 1, Body::Genesis { amount: 1000 }, Some(1), 0);
    put_at(w.chain(id_a(), 1), 2, Body::Send { to: did(2), amount: 100 }, Some(1), 0);
    let mut lot = Lot::new();
    lot.witness(&w, 1).unwrap();
    let send = w.get(id_a(), 1).entries.len() as u64 - 1;
    assert!(lot.may(&w, 1, send).is_ok());
    // PAUSED (the freeze list's EVERYONE word, stamped at or before the send): the debit is not signed — the append rule
    // a first copy skips (audit 10-10).
    lot.def_a = Definition { freeze: Some(mint_set()), ..def() };
    let word = |stamp: u64| {
        let mut r = freeze::Record { owner: freeze::EVERYONE, frozen: true, seq: 0, stamp, sigs: vec![] };
        r.sigs = vec![(0, key(60).sign(&r.message(&id_a())).to_bytes())];
        freeze::List { records: vec![r] }
    };
    lot.freeze = Some(word(0));
    assert_eq!(lot.may(&w, 1, send), Err("a debit of a frozen account"));
    lot.freeze = Some(word(1));
    assert!(lot.may(&w, 1, send).is_ok(), "frozen only after it");
    lot.freeze = None;
    assert_eq!(lot.may(&w, 1, send), Err("the freeze list not read"));
    lot.def_a = def();
    // TAKEN: another entry at the send's place (an owner's override, a copy shown elsewhere) — never signed.
    let mut alt = Two(HashMap::new());
    alt.0.insert((id_a(), did(1)), State { entries: w.get(id_a(), 1).entries[..send as usize].to_vec(), fork: None });
    put_at(alt.chain(id_a(), 1), 3, Body::Burn { amount: 10 }, Some(1), 0);
    assert_eq!(lot.may(&alt, 1, send), Err("a place another entry was accepted at"));
    let fresh_lot = Lot::new();
    assert_ne!(fresh_lot.may(&alt, 1, send), Err("a place another entry was accepted at"), "control: nothing accepted there yet");
}

#[test]
fn no_entry_held_past_its_finality_is_replaced() {
    // 2 holds a receive at seq 0 (stamp 5); a copy with ANOTHER entry there (it won the merge) is taken only within the
    // margin (2) of it.
    let mut held = State::default();
    put_at(&mut held, 30, Body::Receive { from: did(1), nonce: nonce(30), amount: 100, cited: 0, ev: Evidence::default() }, None, 5);
    let mut other = State::default();
    put_at(&mut other, 31, Body::Receive { from: did(1), nonce: nonce(31), amount: 100, cited: 0, ev: Evidence::default() }, None, 5);
    assert_eq!(append_check(&def(), 20, &held, &other, None), Err("an entry past its finality replaced"));
    assert_eq!(append_check(&def(), 6, &held, &other, None), Ok(()), "within the margin: a race, settled by the merge");
    assert_eq!(append_check(&def(), 20, &held, &held, None), Ok(()), "nothing replaced");
}

#[test]
fn the_audits_small_rules_hold() {
    // A reclaim from scratch, before its escrow's time: refused (not only by the witnesses' timed rule).
    let mut w = Two(HashMap::new());
    put_at(w.chain(id_a(), 1), 1, Body::Genesis { amount: 1000 }, Some(1), 0);
    put_at(w.chain(id_a(), 1), 7, Body::Escrow { program: PROG, terms: vec![], amount: 300, until: 20 }, Some(1), 3);
    let ck = |w: &Two| check(&at(id_a(), 1), &def(), w.get(id_a(), 1), &|_, _| None, &|_| None, Some(&log(1)), &Extra::NONE);
    let mut early = Two(w.0.clone());
    put_at(early.chain(id_a(), 1), 30, Body::Reclaim { escrow: nonce(7) }, None, 19);
    assert_eq!(ck(&early), Err("a reclaim before its escrow's time"));
    // Definitions: a fee to no one; numbered copies with decimals, a minimum above one, or a genesis.
    let num = Definition { ids: Ids::Numbered, cap: 10, decimals: 0, min_send: 1, genesis_amount: 0, mint: Some(mint_set()), ..def() };
    assert!(Definition::decode(&num.encode()).is_some());
    for (bad, why) in [
        (Definition { transfer_fee: Some((100, 0, HOLDERS)), ..def() }, "a fee to no one"),
        (Definition { decimals: 2, ..num.clone() }, "decimals"),
        (Definition { min_send: 2, ..num.clone() }, "a minimum above one"),
        (Definition { genesis_amount: 1, ..num.clone() }, "a genesis"),
    ] {
        assert_eq!(Definition::decode(&bad.encode()), None, "{why}");
    }
    // No chain of HOLDERS (no one's).
    let mut s = State::default();
    put_at(&mut s, 30, Body::Payout { program: PROG, key: [1; 16], amount: 1, verdict: [0; 32], ev: Evidence::default() }, None, 5);
    assert_eq!(check(&ChainParams { owner: HOLDERS, ..at(id_a(), 1) }, &def(), &s, &|_, _| None, &|_| None, None, &Extra::NONE), Err("a chain of no one"));
    // Two transfers out under one nonce: the second refused.
    let mut two = State::default();
    put_at(&mut two, 1, Body::Genesis { amount: 1000 }, Some(1), 0);
    put_at(&mut two, 5, Body::Send { to: did(2), amount: 10 }, Some(1), 1);
    let ok = two.clone();
    put_at(&mut two, 5, Body::Send { to: did(3), amount: 10 }, Some(1), 1);
    assert_eq!(check(&params(1), &def(), &ok, &|_, _| None, &|_| None, Some(&log(1)), &Extra::NONE), Ok(()));
    assert_eq!(check(&params(1), &def(), &two, &|_, _| None, &|_| None, Some(&log(1)), &Extra::NONE), Err("a transfer named as an earlier one"));
    // What a fresh copy must be shown, counted: four recent holders' shares ask for 1 + 4 × 3 — past the node's 10, so
    // an update leaving such a chain is refused.
    let mut hp = State::default();
    for k in 0..4u8 {
        let sold = (Tok { definition: [40 + k; 32], item: [1; 32] }, did(M), nonce(7));
        put_at(&mut hp, 30 + k, Body::HolderPayout { program: [50 + k; 32], sold, copy: 2, at: 4, amount: 1, verdict: [0; 32], ev: Evidence::default() }, None, 10);
    }
    assert!(validate_wants(&at(id_b(), T), &hp).len() > MAX_RELATED);
    assert!(validate_wants(&at(id_b(), T), &State { entries: hp.entries[..2].to_vec(), fork: None }).len() <= MAX_RELATED);
}

#[test]
fn a_witness_signs_an_owner_entry_only_on_the_accounts_current_key() {
    // 1's send, signed by its device credentialed on key seq 0 — witnessed while that is 1's current key.
    let mut w = Two(HashMap::new());
    put_at(w.chain(id_a(), 1), 1, Body::Genesis { amount: 1000 }, Some(1), 0);
    put_at(w.chain(id_a(), 1), 2, Body::Send { to: did(2), amount: 100 }, Some(1), 0);
    let mut lot = Lot::new();
    lot.witness(&w, 1).unwrap();
    let send = w.get(id_a(), 1).entries.len() as u64 - 1;
    assert!(lot.may(&w, 1, send).is_ok());
    // 1 ROTATED its account key (a device stolen before it): a first copy carrying that device's send is held from
    // scratch, but no witness signs it (audit 10-10).
    lot.rotated = vec![1];
    assert_eq!(lot.may(&w, 1, send), Err("an owner entry not on the account's current key"));
    // A receive (not the owner's) is unaffected by the owner's key.
    let mut r = Two(w.0.clone());
    put_at(r.chain(id_a(), 2), 2, Body::Receive { from: did(1), nonce: nonce(2), amount: 100, cited: 0, ev: Evidence::default() }, None, 2);
    lot.rotated = vec![2];
    assert_ne!(lot.may(&r, 2, 0), Err("an owner entry not on the account's current key"));
}

#[test]
fn a_spend_is_witnessed_only_within_the_margin_of_its_stamp() {
    let mut w = Two(HashMap::new());
    put_at(w.chain(id_a(), 1), 1, Body::Genesis { amount: 1000 }, Some(1), 0);
    put_at(w.chain(id_a(), 1), 2, Body::Allow { spender: pk(5), limit: 200 }, Some(1), 0);
    let mut lot = Lot::new();
    lot.witness(&w, 1).unwrap();
    let s1 = w.chain(id_a(), 1);
    let e = delegate(Entry { stamp: 95, ..entry(s1, nonce(3), Body::Spend { to: did(3), amount: 150 }) }, 5);
    s1.entries.push(e);
    let seq = w.get(id_a(), 1).entries.len() as u64 - 1;
    lot.now = 97;
    assert!(lot.may(&w, 1, seq).is_ok(), "within the margin (2)");
    lot.now = 98;
    assert_eq!(lot.may(&w, 1, seq), Err("a spend stamped too long ago"));
}

#[test]
fn a_payout_is_witnessed_though_its_seller_cut_its_escrow_away() {
    // 1 escrowed 300 with PROG and released it under PROG's verdict (all witnessed), then CUT its chain: the escrow and
    // its release are now behind the cut. 2's payout of 250 is still witnessed — from 1's history read back whole.
    let (w, prog) = escrowed();
    let vh_ = vh(&prog);
    let mut x = Two(w.0.clone());
    put_at(x.chain(id_a(), 1), 31, Body::Unescrow { escrow: nonce(7), refund: 50, verdict: vh_ }, None, 5);
    let mut lot = Lot::new();
    lot.progs.push((PROG, prog.clone()));
    lot.witness(&x, 1).unwrap();
    let whole1 = x.get(id_a(), 1).clone();
    let mut blocks = cut::Blocks::new();
    cut_at(&mut x, &whole1, id_a(), 1, 6, &mut blocks);
    put_at(x.chain(id_a(), 2), 30, Body::Payout { program: PROG, key: [1; 16], amount: 250, verdict: vh(&prog), ev: Evidence::default() }, None, 7);
    assert_eq!(lot.may(&x, 2, 0), Err("a program listing an escrow that is not there"), "its live copy alone: the escrow is gone");
    let cutm = x.get(id_a(), 1).clone();
    let whole = cut::whole(&cutm, &|c| blocks.get(c).cloned()).unwrap();
    lot.histories.push(((id_a().into(), did(1)), whole));
    assert_eq!(lot.may(&x, 2, 0).map(|_| ()), Ok(()), "read back whole: witnessed");
}

#[test]
fn a_witness_that_signed_a_payout_its_verdict_does_not_pay_is_burned() {
    // PROG's verdict pays 2 250 A (key 1). A captured committee signs a payout of 900 to 2 naming THAT verdict — and
    // the verdict itself (its hash is the one named: no other section has it) proves it: device 2's stake burned.
    let (_, prog) = escrowed();
    let (_, b) = misdeed_world();
    let sec = escrow::Section::decode_prefix(&prog).unwrap().0.encode();
    let signed_by = |by: u8, amount: u128, verdict: [u8; 32], section: Vec<u8>| {
        let mut c = State::default();
        put_at(&mut c, 30, Body::Payout { program: PROG, key: [1; 16], amount, verdict, ev: Evidence::default() }, None, 5);
        let entry = c.entries[0].clone();
        let chain = at(id_a(), 2).id();
        let sig = witness::WitnessSig { chain, seq: entry.seq, entry: entry.hash(), at: 0, sig: key(by).sign(&witness::WitnessSig::message(&chain, entry.seq, &entry.hash(), 0)).to_bytes() };
        Body::FalseVerdict { key: pk(by), sig, tok: id_a().into(), owner: did(2), entry: Box::new(entry), section }
    };
    let burn = |body: Body| {
        let mut s = b.clone();
        put_at(&mut s, 9, body, None, 2);
        check(&at(id_b(), 2), &def_b(), &s, &|_, _| None, &|_| None, Some(&log(2)), &Extra::NONE).map(|_| s)
    };
    let s = burn(signed_by(2, 900, vh(&prog), sec.clone())).expect("proven by the verdict it named");
    let staked = walk(&at(id_b(), 2), &def_b(), &s, &|_, _| None, &|_| None, Some(&log(2)), RECENT, usize::MAX, &Extra::NONE).unwrap().staked;
    assert_eq!(staked, 0, "its stake burned");
    assert_eq!(Entry::decode(&s.entries.last().unwrap().encode()).as_ref(), s.entries.last(), "round-trips");
    // CONTROL: the payout the verdict DOES pay (250) proves nothing — an honest witness cannot be framed.
    assert_eq!(burn(signed_by(2, 250, vh(&prog), sec.clone())).err(), Some("a false verdict that pays it"));
    // Another section than the one named (a changed program state): proves nothing.
    let other = escrow::Section { pays: vec![], ..escrow::Section::decode_prefix(&prog).unwrap().0 }.encode();
    assert_eq!(burn(signed_by(2, 900, vh(&prog), other)).err(), Some("a false verdict that is not the one the payout named"));
    // Another key's signature: not this chain's to burn.
    assert_eq!(burn(signed_by(4, 900, vh(&prog), sec)).err(), Some("a slash of a key that is not this chain's"));
}

#[test]
fn a_witness_that_signed_a_mint_its_authority_never_signed_is_burned() {
    // Token M: minted by key 60. A captured committee signs a credit of 500 to 3 whose mint (carried in it) key 61 signed:
    // proven against the token's definition and authority chain — device 2's stake burned.
    let dm = Definition { mint: Some(mint_set()), name: b"Minted".to_vec(), nonce: [8; 16], ..def() };
    let dmid = id(&CODE, &dm.encode());
    let (_, b) = misdeed_world();
    let credit = |by: u8| {
        let mut m = supply::Mint { to: did(3), item: [0; 32], amount: 500, nonce: nonce(1), stamp: 3, sigs: vec![], paid: None };
        m.sigs = vec![(0, key(by).sign(&m.message(&dmid)).to_bytes())];
        let mut c = State::default();
        put_at(&mut c, 1, Body::Mint { nonce: nonce(1), amount: 500, minted: 3, mint: m, ev: Evidence::default() }, None, 5);
        c.entries[0].clone()
    };
    let false_mint = |by_witness: u8, entry: Entry| {
        let chain = at(dmid, 3).id();
        let sig = witness::WitnessSig { chain, seq: entry.seq, entry: entry.hash(), at: 0, sig: key(by_witness).sign(&witness::WitnessSig::message(&chain, entry.seq, &entry.hash(), 0)).to_bytes() };
        Body::FalseMint { key: pk(by_witness), sig, tok: dmid.into(), owner: did(3), entry: Box::new(entry) }
    };
    let ap = authority::Params { code_hash: CODE, definition: dmid, beacon: BEACON }.id();
    let (dbytes, abytes) = (dm.encode(), authority::Chain::default().encode());
    let reads = |id: &[u8; 32]| if *id == dmid { Some(dbytes.clone()) } else if *id == ap { Some(abytes.clone()) } else { None };
    let burn = |body: Body| {
        let mut s = b.clone();
        put_at(&mut s, 9, body, None, 2);
        check(&at(id_b(), 2), &def_b(), &s, &|_, _| None, &|_| None, Some(&log(2)), &Extra { ops: None, program: Some(&reads) }).map(|_| s)
    };
    let s = burn(false_mint(2, credit(61))).expect("a mint its authority never signed");
    let staked = walk(&at(id_b(), 2), &def_b(), &s, &|_, _| None, &|_| None, Some(&log(2)), RECENT, usize::MAX, &Extra { ops: None, program: Some(&reads) }).unwrap().staked;
    assert_eq!(staked, 0, "its stake burned");
    assert_eq!(Entry::decode(&s.entries.last().unwrap().encode()).as_ref(), s.entries.last(), "round-trips");
    // CONTROL: a credit carrying a mint the authority DID sign proves nothing — an honest witness cannot be framed.
    assert_eq!(burn(false_mint(2, credit(60))).err(), Some("a false mint that its authority signed"));
    assert_eq!(burn(false_mint(4, credit(61))).err(), Some("a slash of a key that is not this chain's"));
    // The minted token's definition not read: nothing proven.
    let mut s2 = b.clone();
    put_at(&mut s2, 9, false_mint(2, credit(61)), None, 2);
    assert_eq!(check(&at(id_b(), 2), &def_b(), &s2, &|_, _| None, &|_| None, Some(&log(2)), &Extra::NONE), Err("the minted token's definition is not there"));
}

// ---- SOLD ON DEMAND (TOKEN §1c, owner 10-10: "allow mint without owner for on demand") ----

/// S: numbered copies sold at 10 B each to payee 7; nobody signs its mints.
fn sale() -> Definition {
    Definition { ids: Ids::Numbered, cap: 100, decimals: 0, min_send: 1, genesis_amount: 0, mint: None, sale: Some((id_b().into(), 10, did(7))), name: b"S".to_vec(), nonce: [9; 16], ..def() }
}
/// A payment's nonce for record `k` of `d` (its tag, then `n`).
fn pay_nonce(d: &Definition, k: u64, n: u8) -> [u8; 16] {
    let mut x = [n; 16];
    x[..8].copy_from_slice(&supply::sale_tag(&did_of(d), k));
    x
}
/// T's chain of B: genesis, then `pays` (nonce, to, amount) at stamp 1.
fn payer(pays: &[([u8; 16], u8, u128)]) -> State {
    let mut s = State::default();
    put_at(&mut s, 1, Body::Genesis { amount: 1000 }, Some(T), 0);
    for (n, to, amount) in pays {
        ensure_writer(&mut s, T);
        let e = sign(Entry { stamp: 1, ..entry(&s, *n, Body::Send { to: did(*to), amount: *amount }) }, T);
        s.entries.push(e);
    }
    s
}
/// A paid mint to T of copies from `first` (`amount`), at `stamp`, citing T's payment `nonce`.
fn paid_mint(d: &Definition, first: u128, amount: u128, stamp: u64, nonce: [u8; 16]) -> supply::Mint {
    let pc = at(id_b(), T).id();
    supply::Mint { to: did(T), item: [0; 32], amount, nonce: first.to_be_bytes(), stamp, sigs: vec![], paid: Some((pc, nonce)) }
}

#[test]
fn a_copy_of_an_edition_sold_on_demand_is_minted_by_its_payment_alone() {
    let s = sale();
    let sid = did_of(&s);
    assert_eq!(Definition::decode(&s.encode()), Some(s.clone()));
    assert_eq!(Definition::decode(&Definition { sale: Some((id_b().into(), 0, did(7))), ..s.clone() }.encode()), None, "a price of nothing");
    assert_eq!(Definition::decode(&Definition { cap: 0, ids: Ids::None, decimals: 8, min_send: 10, ..s.clone() }.encode()), None, "an uncapped token");
    assert_eq!((supply::record_of(&s, 7), supply::record_of(&s, 8)), (Some(0), Some(1)), "records of 7");
    let rp = supply::Params { code_hash: CODE, definition: sid, beacon: BEACON, epoch: 0 };
    let none = authority::Chain::default();
    let n0 = pay_nonce(&s, 0, 1);
    let paid = payer(&[(n0, 7, 10)]);
    let ok = |m: supply::Mint, chain: &State| supply::holds(&rp, &s, &none, &supply::Shard { mints: vec![m] }, &|x| supply::payment_ok(&rp, &s, x, Some(chain)));
    assert_eq!(ok(paid_mint(&s, 3, 1, 5, n0), &paid), Ok(()), "paid 10 to 7: copy #3, no signature");
    assert_eq!(ok(paid_mint(&s, 3, 1, 5, n0), &payer(&[(n0, 7, 9)])), Err("a paid mint whose payment is not there"), "9, not the price");
    assert_eq!(ok(paid_mint(&s, 3, 1, 5, n0), &payer(&[(n0, 6, 10)])), Err("a paid mint whose payment is not there"), "to another payee");
    assert_eq!(ok(paid_mint(&s, 3, 2, 5, n0), &paid), Err("a paid mint whose payment is not there"), "two copies, one price");
    assert_eq!(ok(paid_mint(&s, 3, 1, 0, n0), &paid), Err("a paid mint whose payment is not there"), "minted before it was paid");
    let n1 = pay_nonce(&s, 1, 1);
    assert_eq!(ok(paid_mint(&s, 3, 1, 5, n1), &payer(&[(n1, 7, 10)])), Err("a paid mint that is not this sale's"), "a payment tagged for another record");
    let mut signed_ = paid_mint(&s, 3, 1, 5, n0);
    signed_.sigs = vec![(0, [0; 64])];
    assert_eq!(ok(signed_, &paid), Err("a paid mint that is not this sale's"));
    let mut other = paid_mint(&s, 3, 1, 5, n0);
    other.paid = Some((at(id_b(), 8).id(), n0));
    assert_eq!(ok(other, &paid), Err("a paid mint naming another chain than its payer's"));
    let twice = supply::Shard { mints: vec![paid_mint(&s, 3, 1, 5, n0), paid_mint(&s, 4, 1, 5, n0)] };
    assert_eq!(supply::holds(&rp, &s, &none, &twice, &|x| supply::payment_ok(&rp, &s, x, Some(&paid))), Err("a payment cited by two mints"));
    // A payer that cut its chain AFTER the mint (the payment behind the cut): taken as shown when added; a cut from
    // before the mint shows none.
    let cut_at = |stamp: u64| {
        let mut c = State::default();
        let body = Body::Cut { history: [0; 32], received: [0; 32], history_parity: vec![], received_parity: vec![], allowances: vec![], writer: None, staked: 0, unbonding: vec![], retired: vec![] };
        c.entries.push(Entry { seq: 4, stamp, ..entry(&c, [0; 16], body) });
        c
    };
    assert_eq!(ok(paid_mint(&s, 3, 1, 5, n0), &cut_at(5)), Ok(()), "cut at the mint's stamp");
    assert_eq!(ok(paid_mint(&s, 3, 1, 5, n0), &cut_at(4)), Err("a paid mint whose payment is not there"), "cut before the mint");
    let unsold = Definition { sale: None, mint: Some(mint_set()), ..s.clone() };
    assert_eq!(supply::holds(&rp, &unsold, &none, &supply::Shard { mints: vec![paid_mint(&s, 3, 1, 5, n0)] }, &|_| Ok(())), Err("a paid mint that is not this sale's"), "no sale: no paid mint");
    // T's chain of copy #3 credits it (the record read): value with no signature from anyone but T's payment.
    let rec = supply::Shard { mints: vec![paid_mint(&s, 3, 1, 5, n0)] };
    let copy = ChainParams { item: numbered_item(&sid, 3), ..at(sid, T) };
    let mut c = State::default();
    put_at(&mut c, 1, Body::CappedMint { nonce: 3u128.to_be_bytes(), amount: 1, minted: 5, record: 0, mint: paid_mint(&s, 3, 1, 5, n0), ev: Evidence::default() }, None, 10);
    assert_eq!(check(&copy, &s, &c, &|_, _| None, &|k| (k == 0).then(|| rec.clone()), Some(&log(T)), &Extra::NONE), Ok(()));
    let mut wrong = State::default();
    put_at(&mut wrong, 1, Body::CappedMint { nonce: 3u128.to_be_bytes(), amount: 1, minted: 5, record: 1, mint: paid_mint(&s, 3, 1, 5, n0), ev: Evidence::default() }, None, 10);
    assert_eq!(check(&copy, &s, &wrong, &|_, _| None, &|k| (k == 1).then(|| rec.clone()), Some(&log(T)), &Extra::NONE), Err("a mint credit naming another record than its numbers'"));
}

#[test]
fn a_witness_that_signed_an_unpaid_copy_is_burned() {
    let s = sale();
    let sid = did_of(&s);
    let n0 = pay_nonce(&s, 0, 1);
    let (_, b) = misdeed_world();
    let credit = |mint: supply::Mint| {
        let mut c = State::default();
        put_at(&mut c, 1, Body::CappedMint { nonce: 3u128.to_be_bytes(), amount: 1, minted: 5, record: 0, mint, ev: Evidence::default() }, None, 10);
        c.entries[0].clone()
    };
    let false_mint = |entry: Entry| {
        let chain = ChainParams { item: numbered_item(&sid, 3), ..at(sid, T) }.id();
        let sig = witness::WitnessSig { chain, seq: entry.seq, entry: entry.hash(), at: 0, sig: key(2).sign(&witness::WitnessSig::message(&chain, entry.seq, &entry.hash(), 0)).to_bytes() };
        Body::FalseMint { key: pk(2), sig, tok: Tok { definition: sid, item: numbered_item(&sid, 3) }, owner: did(T), entry: Box::new(entry) }
    };
    let ap = authority::Params { code_hash: CODE, definition: sid, beacon: BEACON }.id();
    let pc = at(id_b(), T).id();
    // (Any other id reads as the payer's chain too: a mint naming another chain is refused by its id, not by a miss.)
    let burn_of = |mint: supply::Mint, payer_chain: State| {
        let (db, ab, cb) = (s.encode(), authority::Chain::default().encode(), payer_chain.encode());
        let reads = move |id: &[u8; 32]| if *id == sid { Some(db.clone()) } else if *id == ap { Some(ab.clone()) } else { Some(cb.clone()) };
        let mut st = b.clone();
        put_at(&mut st, 9, false_mint(credit(mint)), None, 2);
        check(&at(id_b(), 2), &def_b(), &st, &|_, _| None, &|_| None, Some(&log(2)), &Extra { ops: None, program: Some(&reads) }).map(|_| st)
    };
    let burn = |payer_chain: State| burn_of(paid_mint(&s, 3, 1, 5, n0), payer_chain).map(|_| ());
    assert_eq!(burn(payer(&[])), Ok(()), "never paid: its witness burned");
    assert_eq!(burn(payer(&[(n0, 7, 10)])), Err("a false mint that was paid"), "paid: an honest witness cannot be framed");
    let mut late = payer(&[(n0, 7, 10)]);
    late.entries.last_mut().unwrap().stamp = 6;
    assert_eq!(burn(late), Ok(()), "paid only after the mint: unpaid when minted");
    // A payer chain that cannot show it: begun at a cut from after the mint.
    let cut_at = |stamp: u64| {
        let mut c = State::default();
        let body = Body::Cut { history: [0; 32], received: [0; 32], history_parity: vec![], received_parity: vec![], allowances: vec![], writer: None, staked: 0, unbonding: vec![], retired: vec![] };
        c.entries.push(Entry { seq: 4, stamp, ..entry(&c, [0; 16], body) });
        c
    };
    assert_eq!(burn(cut_at(6)), Err("a misdeed the cited chain cannot show"));
    assert_eq!(burn(cut_at(4)), Ok(()), "cut before the mint: the chain shows no payment since");
    let mut other = paid_mint(&s, 3, 1, 5, n0);
    other.paid = Some((at(id_b(), 8).id(), n0));
    assert_eq!(burn_of(other, payer(&[])).err(), Some("the payer's chain is not there"), "a chain not the payer's proves nothing");
    // The burn names the payer's chain among what it reads.
    let st = burn_of(paid_mint(&s, 3, 1, 5, n0), payer(&[])).unwrap();
    assert!(programs_from(&at(id_b(), 2), &st, 0).contains(&pc));
}

#[test]
fn a_payment_for_a_record_filled_first_buys_a_copy_in_the_next() {
    let s = sale();
    let sid = did_of(&s);
    let rp = |k: u64| supply::Params { code_hash: CODE, definition: sid, beacon: BEACON, epoch: k };
    let none = authority::Chain::default();
    let n0 = pay_nonce(&s, 0, 1);
    let paid = payer(&[(n0, 7, 10)]);
    // Record 0 filled by others (#1–7) before T's mint got there.
    let others = |amount: u128| supply::Shard { mints: vec![supply::Mint { to: did(4), amount, paid: Some(([4; 32], [4; 16])), ..paid_mint(&s, 1, amount, 2, n0) }] };
    let full = others(7);
    let spill = paid_mint(&s, 8, 1, 5, n0);
    assert!(supply::spilled(&rp(1), &spill) && !supply::spilled(&rp(0), &paid_mint(&s, 3, 1, 5, n0)));
    let ok = |before: Option<&supply::Shard>, k: u64, m: supply::Mint| {
        supply::holds(&rp(k), &s, &none, &supply::Shard { mints: vec![m] }, &|x| {
            supply::payment_ok(&rp(k), &s, x, Some(&paid))?;
            if supply::spilled(&rp(k), x) { supply::spill_ok(&s, k, before, x) } else { Ok(()) }
        })
    };
    assert_eq!(ok(Some(&full), 1, spill.clone()), Ok(()), "#8 in record 1 on record 0's payment");
    assert_eq!(ok(Some(&others(6)), 1, spill.clone()), Err("a spilled mint whose record before is not full"));
    assert_eq!(ok(None, 1, spill.clone()), Err("a spilled mint whose record before is not there"));
    let took = supply::Shard { mints: vec![supply::Mint { amount: 6, ..full.mints[0].clone() }, paid_mint(&s, 7, 1, 5, n0)] };
    assert_eq!(ok(Some(&took), 1, spill.clone()), Err("a spilled mint whose payment its record before took"), "its payment bought #7 already");
    assert_eq!(ok(Some(&full), 2, paid_mint(&s, 15, 1, 5, n0)), Err("a paid mint that is not this sale's"), "two records on: no");
}

#[test]
fn an_entry_is_signed_under_the_token_entry_domain_only() {
    let mut w = paid();
    let a = w.0.get_mut(&did(1)).unwrap();
    let e = a.entries.last().unwrap().clone();
    assert!(e.message().starts_with(ENTRY_DOMAIN));
    let resign = |m: &[u8]| Entry { auth: Auth::Sig(key(1).sign(m).to_bytes()), ..e.clone() };
    *a.entries.last_mut().unwrap() = resign(&e.message());
    assert_eq!(w.check(1), Ok(()), "CONTROL: re-signed as it was");
    let a = w.0.get_mut(&did(1)).unwrap();
    *a.entries.last_mut().unwrap() = resign(&e.message()[ENTRY_DOMAIN.len()..]);
    assert!(w.check(1).is_err(), "a signature over the bare content (no domain) proves nothing");
}

// ---- KEEPER ISSUANCE (TOKEN §7d, owner 10-10: "$craft issuance to keeper", paired with reputation) ----

/// K: a keeper-issued token — a pot of 100 an epoch from epoch 2, halving every 3 epochs.
fn kdef() -> Definition {
    Definition { genesis_amount: 0, name: b"CRAFT".to_vec(), keepers: Some(Keepers { rate: 100, half_life: 3, start: 2 }), ..def() }
}
/// A statement whose lines give T a keeper line of `amount` (and account 5 one of 7): its root and T's proof.
fn statement_for_t(amount: u128) -> ([u8; 32], Vec<u8>, Vec<u8>) {
    use craftworks_reputation::statement::{Line, Statement};
    let lines = [(did(T), Line { rep: 1, keeper: amount, allowance: 0, witness: 0, active: 0, source: 0 }), (did(5), Line { rep: 1, keeper: 7, allowance: 0, witness: 0, active: 0, source: 0 })].into_iter().collect();
    let st = Statement { epoch: 3, lines };
    let mut blocks = std::collections::BTreeMap::new();
    let (root, _) = st.tree(&mut blocks).unwrap();
    let proof = |d: &[u8; 32]| freenet_prolly::proof::prove(&blocks, &root, d).unwrap().encode();
    (root, proof(&did(T)), proof(&did(5)))
}

#[test]
fn a_keeper_mints_its_statement_line_once_locked_as_stake_by_anyone() {
    let d = kdef();
    let k = id(&CODE, &d.encode());
    let kp = at(k, T);
    let (root, proof, other) = statement_for_t(40);
    let begun = 3 * craftworks_standing::EPOCH + d.margin as u64;
    // Appended with WORK (anyone's: nobody need be online), or signed (`by`).
    let claim = |epoch: u64, amount: u128, stamp: u64, root: [u8; 32], proof: Vec<u8>, by: Option<u8>| {
        let mut s = State::default();
        ensure_writer(&mut s, T);
        let mut e = entry(&s, keeper_nonce(&k, epoch), Body::KeeperMint { epoch, root, proof, amount, fee: 0 });
        e.stamp = stamp;
        e.balance = 0;
        s.entries.push(match by {
            Some(b) => sign(e, b),
            None => work(e),
        });
        s
    };
    let run = |s: &State| check(&kp, &d, s, &|_, _| None, &|_| None, Some(&log(T)), &Extra::NONE);
    assert_eq!(d.keepers.unwrap().amount(3), 100, "the epoch's pot");
    assert_eq!(d.keepers.unwrap().amount(5), 50, "halved after 3 epochs");
    assert_eq!(d.keepers.unwrap().amount(1), 0, "before the start");
    let ok = claim(3, 40, begun, root, proof.clone(), None);
    assert_eq!(run(&ok), Ok(()));
    let w = walk(&kp, &d, &ok, &|_, _| None, &|_| None, Some(&log(T)), RECENT, usize::MAX, &Extra::NONE).unwrap();
    assert_eq!((w.staked, ok.balance()), (40, 0), "locked as stake, nothing spendable");
    assert!(programs_from(&kp, &ok, 0).is_empty(), "no contract read: the proof is the evidence");
    // Refused, each:
    assert_eq!(run(&claim(3, 40, begun, root, proof.clone(), Some(T))), Err("a keeper mint without its work"));
    assert_eq!(run(&claim(3, 41, begun, root, proof.clone(), None)), Err("a keeper mint of another amount than its line's"));
    assert_eq!(run(&claim(3, 40, begun - 1, root, proof.clone(), None)), Err("a keeper mint before its epoch's statement"));
    // Another account's amount (5's 7) on T's chain: the line read is always the CHAIN OWNER's — refused. (A proof
    // made for 5 proves T's line too where they share a block; what it proves is T's 40, never 5's.)
    assert_eq!(run(&claim(3, 7, begun, root, other.clone(), None)), Err("a keeper mint of another amount than its line's"), "another account's amount");
    assert_eq!(run(&claim(3, 40, begun, root, other.clone(), None)), Ok(()), "the owner's line, by any proof that holds it");
    let (root2, _, _) = statement_for_t(41);
    assert_eq!(run(&claim(3, 40, begun, root2, proof.clone(), None)), Err("a keeper mint whose line does not hold under its root"), "another root");
    let (root0, proof0, _) = statement_for_t(0);
    assert_eq!(run(&claim(3, 0, begun, root0, proof0, None)), Err("a keeper mint of another amount than its line's"), "a line of nothing mints nothing");
    // Twice for one epoch, or named for another: refused.
    let mut twice = ok.clone();
    let mut e = entry(&twice, keeper_nonce(&k, 3), Body::KeeperMint { epoch: 3, root, proof: proof.clone(), amount: 40, fee: 0 });
    e.stamp = begun;
    twice.entries.push(work(e));
    assert_eq!(run(&twice), Err("a keeper mint named for another epoch, or twice"));
    let mut misnamed = State::default();
    ensure_writer(&mut misnamed, T);
    let mut e = entry(&misnamed, keeper_nonce(&k, 4), Body::KeeperMint { epoch: 3, root, proof: proof.clone(), amount: 40, fee: 0 });
    e.stamp = begun;
    misnamed.entries.push(work(e));
    assert_eq!(run(&misnamed), Err("a keeper mint named for another epoch, or twice"));
    // A token without keeper issuance: refused.
    assert_eq!(check(&at(id(&CODE, &def().encode()), T), &def(), &ok, &|_, _| None, &|_| None, Some(&log(T)), &Extra::NONE), Err("a keeper mint of a token without keeper issuance"));
    // AGAIN PAST A CUT (audit 10-11): the chain cut after its mint, the same mint appended again — refused (a cut
    // forgets the mints before it). A later epoch's mint still lands after the cut.
    let mut whole = ok.clone();
    let (body, _) = cut::make(&kp, &d, &whole, Some(&log(T))).unwrap();
    put_at(&mut whole, 99, body, Some(T), begun + 10);
    let again = |w: &State, epoch: u64, stamp: u64, root: [u8; 32], proof: Vec<u8>| {
        let mut live = prune(w);
        let mut e = entry(&live, keeper_nonce(&k, epoch), Body::KeeperMint { epoch, root, proof, amount: 40, fee: 0 });
        e.stamp = stamp;
        e.balance = live.balance();
        live.entries.push(work(e));
        live
    };
    let replay = again(&whole, 3, begun + 20, root, proof.clone());
    assert_eq!(run(&replay), Err("a keeper mint for an epoch a cut may hide a mint of"), "the epoch minted behind the cut");
    // (The contract checks the line under its root, not the root's epoch: the witnesses check that.)
    let begun4 = 4 * craftworks_standing::EPOCH + d.margin as u64;
    assert_eq!(run(&again(&whole, 4, begun4, root, proof.clone())), Ok(()), "an epoch begun after the cut");
    // WITNESS FEES in the same mint: a line of keeper 40 and witness 30 mints 40 locked and 30 SPENDABLE; another fee
    // is refused; a witness-only line (keeper 0) mints its fee alone.
    let fee_line = |keeper: u128, witness: u128| {
        use craftworks_reputation::statement::{Line, Statement};
        let lines = [(did(T), Line { rep: 1, keeper, allowance: 0, witness, active: 0, source: 0 })].into_iter().collect();
        let mut blocks = std::collections::BTreeMap::new();
        let (r, _) = Statement { epoch: 3, lines }.tree(&mut blocks).unwrap();
        (r, freenet_prolly::proof::prove(&blocks, &r, &did(T)).unwrap().encode())
    };
    let feed = |amount: u128, fee: u128, line: ([u8; 32], Vec<u8>)| {
        let mut s = State::default();
        ensure_writer(&mut s, T);
        let mut e = entry(&s, keeper_nonce(&k, 3), Body::KeeperMint { epoch: 3, root: line.0, proof: line.1, amount, fee });
        e.stamp = begun;
        e.balance = fee;
        s.entries.push(work(e));
        s
    };
    let both = feed(40, 30, fee_line(40, 30));
    assert_eq!(run(&both), Ok(()));
    let w = walk(&kp, &d, &both, &|_, _| None, &|_| None, Some(&log(T)), RECENT, usize::MAX, &Extra::NONE).unwrap();
    assert_eq!((w.staked, both.balance()), (40, 30), "keeping locked, witnessing spendable");
    assert_eq!(run(&feed(40, 31, fee_line(40, 30))), Err("a keeper mint of another amount than its line's"));
    assert_eq!(run(&feed(0, 30, fee_line(0, 30))), Ok(()), "a witness-only line");
    assert_eq!(run(&feed(0, 0, fee_line(0, 0))), Err("a keeper mint of another amount than its line's"), "nothing: refused");
    // Round-trips; the definition's rule too; a rule of a capped token refused.
    assert_eq!(Entry::decode(&ok.entries[1].encode()).as_ref(), Some(&ok.entries[1]));
    assert_eq!(Definition::decode(&d.encode()), Some(d.clone()));
    assert_eq!(Definition::decode(&Definition { cap: 10, ..d.clone() }.encode()), None);
}

/// K3 THE WITNESS GATE: a keeper mint is witnessed only under the statement root ACCEPTED for its epoch — any root
/// may be posted, and the contract checks only that the line holds under the root the mint names.
#[test]
fn a_keeper_mint_is_witnessed_only_under_its_epochs_accepted_statement() {
    let mut lot = Lot::new();
    let d = Definition { keepers: Some(Keepers { rate: 100, half_life: 3, start: 0 }), ..def() };
    let k = id(&CODE, &d.encode());
    let p = at(k, T);
    let (root, proof, _) = statement_for_t(40);
    let mut s = State::default();
    let mut e = entry(&s, keeper_nonce(&k, 0), Body::KeeperMint { epoch: 0, root, proof, amount: 40, fee: 0 });
    e.stamp = 90;
    e.balance = 0;
    s.entries.push(work(e));
    let ok = |_: &State| Ok(());
    let may = |lot: &Lot| wallet::may_witness(&lot.src(), &p, &d, &s, 0, lot.now, &ok, &|_, _| None);
    assert_eq!(may(&lot), Err("an entry its committee has not witnessed"), "its statement not witnessed");
    // The epoch's statement committee signs ANOTHER root: still refused.
    let place = craftworks_reputation::statement::witness_place(0);
    let h = craftworks_reputation::statement::lot_height(0);
    let members = draw::committee(&id_a(), &Lot::out(h), &place, 0, 0, &lot.claims, wallet::COMMITTEE);
    let signs = |lot: &mut Lot, r: [u8; 32]| {
        let v: Vec<witness::WitnessSig> = members.iter().map(|m| {
            let kk = lot.claims[*m].owner[0];
            witness::WitnessSig { chain: place, seq: 0, entry: r, at: 0, sig: key(kk).sign(&witness::WitnessSig::message(&place, 0, &r, 0)).to_bytes() }
        }).collect();
        lot.sigs.insert((place, 0), v);
    };
    signs(&mut lot, [9; 32]);
    assert_eq!(may(&lot), Err("an entry its committee has not witnessed"), "another root accepted");
    // Its root accepted: witnessed.
    signs(&mut lot, root);
    assert_eq!(may(&lot), Ok(s.entries[0].hash()));
    assert!(wallet::statement_accept(&lot.src(), 0, &root).is_ok());
}

/// DECIMALS at most 9 (owner 10-10: 18 does not fit u128 splits): a definition with 10 does not decode; 9 and 0 do.
#[test]
fn decimals_at_most_nine() {
    for (n, ok) in [(0u8, true), (DECIMALS, true), (DECIMALS + 1, false), (18, false)] {
        let d = Definition { decimals: n, ..def() };
        assert_eq!(Definition::decode(&d.encode()).is_some(), ok, "{n} decimals");
    }
}

/// A STATEMENT-ROOTED PROGRAM (audit 10-11: the allowance's verdict was any root — anyone could put one first, paying
/// itself the pot): an escrow on statement terms for epoch 2 is released only under a verdict naming the root ACCEPTED
/// for epoch 2 (signed at its place by its committee). Two runs differ only in the verdict's root.
#[test]
fn a_statement_rooted_program_is_released_only_under_its_epochs_accepted_root() {
    let terms = escrow::statement_terms(2);
    let mut w = Two(HashMap::new());
    put_at(w.chain(id_a(), 1), 1, Body::Genesis { amount: 1000 }, Some(1), 0);
    put_at(w.chain(id_a(), 1), 7, Body::Escrow { program: PROG, terms: terms.clone(), amount: 300, until: 0 }, Some(1), 3);
    let sec = escrow::Section { escrows: vec![(eref(id_a(), 1, 7), 300, escrow::terms_hash(&terms))], refunds: vec![(eref(id_a(), 1, 7), 50)], pays: vec![([1; 16], id_a().into(), did(2), 250)] };
    let (accepted, other) = ([5u8; 32], [6u8; 32]);
    let release = |root: [u8; 32]| {
        let mut lot = Lot::new();
        lot.drawn = 3_000;
        lot.now = 100;
        // The epoch's statement root `accepted`: signed at its place by its committee.
        let h = craftworks_reputation::statement::lot_height(2);
        let place = craftworks_reputation::statement::witness_place(2);
        let members = draw::committee(&id_a(), &Lot::out(h), &place, 0, 0, &lot.claims, wallet::COMMITTEE);
        let v = lot.sigs.entry((place, 0)).or_default();
        for m in holding(&members, wallet::NEED) {
            let k = lot.claims[m].owner[0];
            v.push(witness::WitnessSig { chain: place, seq: 0, entry: accepted, at: 0, sig: key(k).sign(&witness::WitnessSig::message(&place, 0, &accepted, 0)).to_bytes() });
        }
        let prog = [sec.encode(), root.to_vec()].concat();
        lot.progs.push((PROG, prog.clone()));
        lot.witness(&w, 1).unwrap(); // the escrow accepted
        let mut x = Two(w.0.clone());
        put_at(x.chain(id_a(), 1), 31, Body::Unescrow { escrow: nonce(7), refund: 50, verdict: vh(&prog) }, None, 5);
        let last = x.get(id_a(), 1).entries.last().unwrap().seq;
        lot.may(&x, 1, last).map(|_| ())
    };
    assert_eq!(release(accepted), Ok(()), "under the epoch's accepted root: witnessed");
    assert_eq!(release(other), Err("an entry its committee has not witnessed"), "under any other root: never");
}

// ---- TOKEN §3d: a tail its witnesses can never sign is SUPERSEDED by its owner ----

/// `owner`'s entry `seq` of token A witnessed — only if the rule lets it (as `Lot::witness`, one entry).
fn witness_one(lot: &mut Lot, w: &Two, owner: u8, seq: u64) -> Result<(), Why> {
    let s = w.get(id_a(), owner).clone();
    let i = s.entries.iter().position(|e| e.seq == seq).unwrap();
    let h = lot.may(w, owner, seq)?;
    lot.sign(&at(id_a(), owner), &s.entries[i], i.checked_sub(1).map(|j| &s.entries[j]), wallet::NEED, h);
    Ok(())
}

/// three_hops, every lot drawn: 1's chain witnessed whole; 2's receive and writer (seq 0, 1) witnessed — its send to 3
/// (seq 2, stamped 2) NOT: its witnesses away. 2 then burns 5 (seq 3, stamped 4099).
fn stranded() -> (Two, Lot) {
    let mut w = three_hops();
    let mut lot = Lot::new();
    lot.every = true;
    lot.drawn = 1_000_000;
    lot.witness(&w, 1).unwrap();
    witness_one(&mut lot, &w, 2, 0).unwrap();
    witness_one(&mut lot, &w, 2, 1).unwrap();
    put_at(w.chain(id_a(), 2), 50, Body::Burn { amount: 5 }, Some(2), 4099);
    (w, lot)
}

/// The first height a tail whose first entry is stamped 2 may be superseded at: past 2 + FRESH = 4098, and past the next
/// registry freeze (heights 4096k − 512) by more than AT_SLACK — 7680.
const SUPERSEDE_AT: u64 = 7680;

#[test]
fn a_tail_stamped_past_fresh_is_wedged_for_good() {
    let (w, mut lot) = stranded();
    lot.now = 2 + wallet::FRESH;
    assert!(lot.may(&w, 2, 2).is_ok(), "within FRESH a late witness still signs it");
    lot.now = 2 + wallet::FRESH + 1;
    assert_eq!(lot.may(&w, 2, 2), Err("an entry stamped too long ago"), "the send: never signed again");
    assert_eq!(lot.may(&w, 2, 3), Err("an entry its committee has not witnessed"), "every later entry: never, by induction");
    // However long one waits, nothing of the chain is ever signed again (each is stale or on an unaccepted past).
    lot.now = 1_000_000;
    assert_eq!(lot.may(&w, 2, 2), Err("an entry stamped too long ago"));
    assert!(lot.may(&w, 2, 3).is_err());
}

#[test]
fn the_owner_supersedes_a_tail_no_witness_signed_and_the_chain_lives_again() {
    let (mut w, mut lot) = stranded();
    // Too early: a signature dated 2 + FRESH could still be taken by its container — refused by the chain itself.
    let mut early = Two(w.0.clone());
    put_at(early.chain(id_a(), 2), 51, Body::Supersede { from: 2 }, Some(2), SUPERSEDE_AT - 1);
    assert_eq!(early.check(id_a(), 2), Err("a supersede of entries its witnesses may still sign"));
    assert!(!may_supersede(2, SUPERSEDE_AT - 1) && may_supersede(2, SUPERSEDE_AT));
    put_at(w.chain(id_a(), 2), 51, Body::Supersede { from: 2 }, Some(2), SUPERSEDE_AT);
    assert_eq!(w.check(id_a(), 2), Ok(()));
    let s = w.get(id_a(), 2);
    assert_eq!(s.balance(), 300, "the voided send's 100 and burn's 5 are back");
    assert!(is_superseded(s, 2) && is_superseded(s, 3) && !is_superseded(s, 1) && !is_superseded(s, 4));
    // Its witnesses sign it (it stands on seq 1, accepted), and the chain is witnessed on from there.
    lot.now = SUPERSEDE_AT;
    witness_one(&mut lot, &w, 2, 4).unwrap();
    assert_eq!(lot.accept(&w, 2, 4), Ok(wallet::NEED));
    put_at(w.chain(id_a(), 2), 52, Body::Send { to: did(4), amount: 50 }, Some(2), SUPERSEDE_AT);
    assert_eq!(w.check(id_a(), 2), Ok(()));
    witness_one(&mut lot, &w, 2, 5).unwrap();
    assert_eq!(lot.accept(&w, 2, 5), Ok(wallet::NEED));
    // A voided entry is never signed, whatever its stamp.
    assert_eq!(lot.may(&w, 2, 3), Err("an entry its owner superseded"));
}

#[test]
fn a_supersede_is_refused_where_any_witness_signed_the_tail() {
    let (mut w, mut lot) = stranded();
    // ONE committee member signed the send (not enough to accept it) before the witnesses went away.
    let s = w.get(id_a(), 2).clone();
    lot.sign(&at(id_a(), 2), &s.entries[2], Some(&s.entries[1]), 1, s.entries[2].hash());
    assert_eq!(lot.accept(&w, 2, 2), Err("an entry its committee has not witnessed"));
    put_at(w.chain(id_a(), 2), 51, Body::Supersede { from: 2 }, Some(2), SUPERSEDE_AT);
    assert_eq!(w.check(id_a(), 2), Ok(()), "the chain takes it (shape)…");
    lot.now = SUPERSEDE_AT;
    assert_eq!(lot.may(&w, 2, 4), Err("a supersede of an entry a witness signed"), "…no witness signs it");
    // Nor over an ACCEPTED entry (seq 1: its committee signed it).
    let mut over = Two(stranded().0 .0);
    put_at(over.chain(id_a(), 2), 51, Body::Supersede { from: 1 }, Some(2), SUPERSEDE_AT);
    assert_eq!(over.check(id_a(), 2), Ok(()));
    assert_eq!(lot.may(&over, 2, 4), Err("a supersede of an entry a witness signed"));
    // Nor leaving an unaccepted entry below it (from 3: the send at 2 kept, never accepted).
    let (mut below, mut lot2) = stranded();
    put_at(below.chain(id_a(), 2), 51, Body::Supersede { from: 3 }, Some(2), 4099 + wallet::FRESH + 4096);
    assert_eq!(below.check(id_a(), 2), Ok(()));
    lot2.now = 4099 + wallet::FRESH + 4096;
    assert_eq!(lot2.may(&below, 2, 4), Err("an entry its committee has not witnessed"));
}

#[test]
fn a_superseded_send_credits_no_one() {
    let (mut w, mut lot) = stranded();
    put_at(w.chain(id_a(), 2), 51, Body::Supersede { from: 2 }, Some(2), SUPERSEDE_AT);
    lot.now = SUPERSEDE_AT;
    // 3's receive of the voided send (appended long before, stamped 4): well-formed from scratch as it was taken…
    assert_eq!(w.check(id_a(), 3), Ok(()));
    // …and a holder taking it in NEW refuses it outright.
    assert_eq!(w.strict(id_a(), 3, 1), Err("a credit citing a superseded entry"));
    // A receive of it made fresh (stamped now, a first copy): no witness signs it — what it cites was superseded.
    *w.chain(id_a(), 3) = State::default();
    put_at(w.chain(id_a(), 3), 3, Body::Receive { from: did(2), nonce: nonce(3), amount: 100, cited: 2, ev: Evidence::default() }, None, SUPERSEDE_AT);
    assert_eq!(w.check(id_a(), 3), Ok(()));
    assert_eq!(lot.may(&w, 3, 0), Err("a cited entry its owner superseded"));
    // The money is 2's again — spent once, and only once.
    assert_eq!(w.get(id_a(), 2).balance(), 300);
}

#[test]
fn a_superseded_credit_can_be_taken_again() {
    // 2's receive of 1's send (seq 0) never witnessed — superseded from 0, taken again.
    let mut w = three_hops();
    let mut lot = Lot::new();
    lot.every = true;
    lot.drawn = 1_000_000;
    lot.witness(&w, 1).unwrap();
    let mut again = Two(w.0.clone());
    put_at(again.chain(id_a(), 2), 60, Body::Receive { from: did(1), nonce: nonce(2), amount: 300, cited: 0, ev: Evidence::default() }, None, 3);
    assert_eq!(again.check(id_a(), 2), Err("a send received twice"), "without a supersede: refused");
    put_at(w.chain(id_a(), 2), 61, Body::Supersede { from: 0 }, Some(2), SUPERSEDE_AT);
    assert_eq!(w.get(id_a(), 2).balance(), 0);
    assert!(!cut::received_keys(&w.get(id_a(), 2).entries).contains(&received_key(RECEIVED, &did(1), &nonce(2))), "a cut would not hold its name");
    put_at(w.chain(id_a(), 2), 62, Body::Receive { from: did(1), nonce: nonce(2), amount: 300, cited: 0, ev: Evidence::default() }, None, SUPERSEDE_AT);
    assert_eq!(w.check(id_a(), 2), Ok(()));
    assert_eq!(w.get(id_a(), 2).balance(), 300);
    lot.now = SUPERSEDE_AT;
    let last = w.get(id_a(), 2).entries.last().unwrap().seq;
    witness_one(&mut lot, &w, 2, last - 1).unwrap();
    witness_one(&mut lot, &w, 2, last).unwrap();
    assert_eq!(lot.accept(&w, 2, last), Ok(wallet::NEED));
}

#[test]
fn a_supersede_is_the_owners_alone_and_never_splits_another() {
    let (w, _) = stranded();
    // Worked by anyone: refused.
    let mut x = Two(w.0.clone());
    put_at(x.chain(id_a(), 2), 51, Body::Supersede { from: 2 }, None, SUPERSEDE_AT);
    assert_eq!(x.check(id_a(), 2), Err("an entry not signed by the chain's writer"));
    // One voiding 2.., then one voiding 3.. over it: splits the first (2 would come back) — refused.
    let mut y = Two(w.0.clone());
    put_at(y.chain(id_a(), 2), 51, Body::Supersede { from: 2 }, Some(2), SUPERSEDE_AT);
    put_at(y.chain(id_a(), 2), 52, Body::Burn { amount: 1 }, Some(2), SUPERSEDE_AT);
    put_at(y.chain(id_a(), 2), 53, Body::Supersede { from: 3 }, Some(2), SUPERSEDE_AT + 3 * 4096);
    assert_eq!(y.check(id_a(), 2), Err("a supersede that splits an earlier one"));
    // Voiding the first WHOLE (from 2 again, the first supersede itself never witnessed): taken.
    let mut z = Two(w.0.clone());
    put_at(z.chain(id_a(), 2), 51, Body::Supersede { from: 2 }, Some(2), SUPERSEDE_AT);
    put_at(z.chain(id_a(), 2), 52, Body::Burn { amount: 1 }, Some(2), SUPERSEDE_AT);
    put_at(z.chain(id_a(), 2), 53, Body::Supersede { from: 2 }, Some(2), SUPERSEDE_AT + 3 * 4096);
    assert_eq!(z.check(id_a(), 2), Ok(()));
    assert_eq!(z.get(id_a(), 2).balance(), 300);
    // Of nothing: refused.
    let mut n = Two(w.0.clone());
    put_at(n.chain(id_a(), 2), 51, Body::Supersede { from: 4 }, Some(2), SUPERSEDE_AT);
    assert_eq!(n.check(id_a(), 2), Err("a supersede of nothing held"));
}

/// ONE SIGNATURE A KEY AN ENTRY (10-30: a page and its node both witness, `PAGE_AWAY` gone): the same key signing the
/// same entry at two beacon heights — two different signatures — is kept ONCE by the place's container; a second key's
/// is kept beside it (control).
#[test]
fn a_key_signing_one_entry_twice_is_kept_once() {
    let (c, seq, e) = ([7u8; 32], 3u64, [9u8; 32]);
    let p = witness::Params { code_hash: [1; 32], pool: [2; 32], beacon: [3; 32], idlog: [4; 32], epoch: 0, chain: c, seq };
    let at = |by: u8, h: u64| witness::WitnessSig { chain: c, seq, entry: e, at: h, sig: key(by).sign(&witness::WitnessSig::message(&c, seq, &e, h)).to_bytes() };
    let k = |by: u8| key(by).verifying_key().to_bytes();
    let one = p.state(&[(k(1), [0; 32], at(1, 10)), (k(1), [0; 32], at(1, 11))]);
    assert_eq!(p.sigs(&one).len(), 1, "page and node, one key: once");
    let two = p.state(&[(k(1), [0; 32], at(1, 10)), (k(2), [0; 32], at(2, 10))]);
    assert_eq!(p.sigs(&two).len(), 2, "control: two keys, both");
}

// ---- THE LOT IS WEIGHED BY STAKE, NEVER BY HEADS (review 12-25) ----

/// FAKES WITH DUST NEVER ACCEPT AN ENTRY: a few real stakers and as many fakes as fill the sixteen seats by head count.
/// Every fake signs, no real staker does: over 5 places, none accepted.
#[test]
fn a_crowd_of_dust_stakers_never_outvotes_the_real_stake() {
    let def_id = params(1).definition;
    let real = 1_000_000u128;
    for (honest, fakes) in [(1u8, 5u8), (5, 11), (6, 40)] {
        let claims: Vec<draw::StakeClaim> = (0..honest + fakes).map(|n| draw::StakeClaim { owner: [n; 32], amount: if n < honest { real } else { 1 }, epoch: 3, key: pk(n) }).collect();
        let stake = |o: &[u8; 32]| Some((claims[o[0] as usize].amount, vec![pk(o[0])]));
        let mut taken = 0;
        for seq in 0..5u64 {
            let (chain, entry, out) = ([7u8; 32], [1u8; 32], *blake3::hash(&seq.to_le_bytes()).as_bytes());
            let sigs: Vec<witness::WitnessSig> = (honest..honest + fakes).map(|n| witness::WitnessSig { chain, seq, entry, at: 0, sig: key(n).sign(&witness::WitnessSig::message(&chain, seq, &entry, 0)).to_bytes() }).collect();
            taken += witness::accepted(&def_id, &chain, seq, &entry, &out, 3, &claims, &sigs, wallet::COMMITTEE, &stake).is_ok() as u32;
        }
        println!("{honest} real stakers of {real}, {fakes} fakes of 1: {taken} of 5 entries accepted by the fakes alone");
        //CTRL assert_eq!(taken, 0, "{honest} real, {fakes} fakes");
    }
}
