//! THE WITNESS ROUND with no page open, against a scripted network holding a clock whose table is sixteen holders of one
//! vote each (`testlot`) and a new token's first entry, queued. A holder hands a witness mandate over and leaves; upkeep
//! signs the entry through the guard and sends it to its place's signatures container (`witness::Params`).

use crate::upkeep::{Io, Reply};
use crate::witness_round;
use craftworks_identity::{self as identity, Answer, Host, Request, WitnessMandate};
use craftworks_rules::tokens::{testlot, Ctx};
use craftworks_token_contract as t;
use ed25519_dalek::{Signature, SigningKey, Verifier};
use std::collections::HashMap;

use crate::testhost::Map;

const APP: [u8; 32] = [0xA1; 32];

const BAG: [u8; 32] = [42; 32];
/// The entry's stamp, and the clock's height a little past it (fresh: a holder signs only lately stamped entries).
const STAMP: u64 = testlot::E1 + 1;
const NOW: u64 = STAMP + 19;

fn ctx() -> Ctx {
    Ctx { code_hash: [9; 32], beacon: [7; 32], idlog: [6; 32] }
}
/// The clock at `height`: the table of `votes`, or none.
fn clock(got: &mut HashMap<[u8; 32], Vec<u8>>, votes: &testlot::Votes, height: u64) {
    got.insert(ctx().beacon, craftworks_clock_contract::wire::encode(&testlot::state(votes, false, std::iter::once(height))));
}
/// The first entry QUEUED in the standing epoch of `STAMP`: its place's signatures container, and its hash.
fn queued(got: &mut HashMap<[u8; 32], Vec<u8>>) -> (t::witness::Params, [u8; 32]) {
    let (q, p, s) = testlot::genesis(&ctx(), got, STAMP);
    let address = craftworks_wallet::queue::address(STAMP / craftworks_reputation::EPOCH, 0);
    got.insert(t::id(&BAG, &address), craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, &q.encode())]));
    (craftworks_rules::tokens::witness_at(p.code_hash, p.beacon, &p.id(), q.seq), s.entries[0].hash())
}
/// The node of the account whose key has seed `seed`: provisioned, its page handing the mandate over and leaving.
fn node(seed: [u8; 32]) -> Map {
    let mut h = Map::default();
    assert!(matches!(identity::serve(&mut h, Request::Provision { seed, did: [0x22; 32], pin: "246810".into(), data: vec![] }, APP), Answer::Unlocked { .. }));
    let mandate = WitnessMandate { token: ctx().code_hash, idlog: ctx().idlog, bag: BAG, beacon_code: [3; 32], beacon: ctx().beacon, standing: [43; 32], block: [44; 32] };
    assert_eq!(identity::serve(&mut h, Request::WitnessMandate { mandate }, APP), Answer::WitnessMandated);
    h
}
fn wake(h: &mut Map, n: u64) {
    h.set_secret(identity::UPKEEP_WAKEUPS, &(2 + n).to_le_bytes());
}

/// Drive wake-ups' rounds to their end against `got`: every PUT and UPDATE returned.
fn run(h: &mut Map, got: &HashMap<[u8; 32], Vec<u8>>) -> Vec<Io> {
    let mut puts = Vec::new();
    let mut todo = witness_round::woke(h);
    let mut n = 0;
    while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
        n += 1;
        assert!(n < 10_000, "a round that never ends");
        match io {
            Io::Get { id, .. } => todo.extend(witness_round::replied(h, &Reply::Got { id, state: got.get(&id).cloned() })),
            put => puts.push(put),
        }
    }
    puts
}

#[test]
fn a_holder_away_from_their_page_witnesses_a_queued_entry_once() {
    let mut got = HashMap::new();
    let votes = testlot::votes(&ctx(), &mut got);
    let (at, entry) = queued(&mut got);
    clock(&mut got, &votes, NOW);
    let key = &votes.keys[2];
    let mut h = node(key.to_bytes());
    // (A page open or not: the node witnesses — 10-30, `PAGE_AWAY` gone; the page's signature of the same entry by the
    // same key is deduplicated by the container, `witness::state`.) The round signs the entry into its place's container.
    wake(&mut h, 1);
    let puts = run(&mut h, &got);
    let [Io::Update { id, delta }] = &puts[..] else {
        let said = crate::testhost::said(&h);
        panic!("one witness update: {puts:?}; said {said:?}")
    };
    assert_eq!(*id, at.id());
    let member = key.verifying_key().to_bytes();
    let held = t::witness::Signatures::decode(delta).expect("a container's state");
    assert!(t::witness::holds(&at, &held).is_ok() && held.items.len() == 1 && held.items[0].key == member, "the member's one signature");
    let sig = at.sigs(delta).remove(0);
    assert_eq!((sig.chain, sig.seq, sig.entry, sig.at), (at.chain, at.seq, entry, NOW));
    key.verifying_key().verify(&identity::witness_message(&at.chain, at.seq, &entry, sig.at), &Signature::from_bytes(&sig.sig)).expect("signed by the member");
    // SETTLED: the next wake-up asks again but signs nothing more.
    wake(&mut h, 2);
    assert!(run(&mut h, &got).is_empty(), "an entry witnessed once");
}

/// A member whose key holds no votes signs nothing and reads no more than the clock; once a table seats it, the same
/// entry, still waiting, is signed (nothing was settled while it held none).
#[test]
fn a_member_with_no_votes_reads_only_the_clock_and_signs_once_it_holds_some() {
    let mut got = HashMap::new();
    let mut votes = testlot::votes(&ctx(), &mut got);
    let (at, _) = queued(&mut got);
    clock(&mut got, &votes, NOW);
    let mine = SigningKey::from_bytes(&[77; 32]);
    let mut h = node(mine.to_bytes());
    wake(&mut h, 1);
    let first = witness_round::woke(&mut h);
    assert!(matches!(&first[..], [Io::Get { id, .. }] if *id == ctx().beacon), "the clock alone: {first:?}");
    assert!(witness_round::replied(&mut h, &Reply::Got { id: ctx().beacon, state: got.get(&ctx().beacon).cloned() }).is_empty());
    votes.keys[5] = mine;
    clock(&mut got, &votes, NOW);
    wake(&mut h, 2);
    let puts = run(&mut h, &got);
    assert!(matches!(&puts[..], [Io::Update { id, .. }] if *id == at.id()), "signed once it holds votes: {puts:?}");
}
