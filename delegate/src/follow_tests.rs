//! THE NODE'S FOLLOWER (FOUNDATION "Members and keys", the design of 10-17; `upkeep.rs`) — whole rounds against a
//! scripted network built with the real pieces: a provisioned node identity, real accounts (key logs, cards), the
//! space's acts in sealed feeds, the epochs of its pre-tree history (an MLS-era space's: secrets the identity keeps —
//! no MLS code, K8.6 6c), the open bags (writers list, doors).
//! Each test is one of the design's flows; the end is read the way a member's page reads it.

use super::table;
use super::upkeep::{self, Code, Io, Reply};
use craftworks_data as data;
use craftworks_identity::{self as identity, Host, Mandate, Request};
use ed25519_dalek::{Signer, SigningKey};
use serde_json::json;
use std::collections::BTreeMap;

/// (The tests' one network and the contracts' codes: `testnet` — the account round's and the simulation's too.)
use crate::testnet::{id, Net, BAG, BLOCK, DEVICES, IDLOG, PIECE, SEALED, TAIL};
pub(crate) const SPACE: [u8; 32] = [0x5A; 32];
const SEED: [u8; 32] = [0x31; 32];
const NOW: u64 = 1_800_000_000_000;

/// (The tests' one host: `testhost::Map`.)
use crate::testhost::Map as Secrets;

use craftworks_identity::hex;
use craftworks_groups as groups;

/// An ACCOUNT from its words' entropy: its DID, data seed, key log, and its space member (MLS: its credential names the
/// DID).
pub(crate) struct Person {
    pub(crate) entropy: [u8; 16],
    pub(crate) did: [u8; 32],
    pub(crate) data: [u8; 32],
    pub(crate) log: craftworks_idlog_contract::Log,
    pub(crate) mls_pub: [u8; 32],
}
pub(crate) fn person(e: u8) -> Person {
    let entropy = [e; 16];
    let ev = craftworks_account::inception(&entropy).unwrap();
    let did = ev.id();
    let data = craftworks_account::data_seed(&entropy).unwrap();
    let seed = identity::space_member_seed(&data);
    let mls_pub = SigningKey::from_bytes(&seed).verifying_key().to_bytes();
    let p = Person { entropy, did, data, log: craftworks_idlog_contract::Log { events: vec![ev] }, mls_pub };
    // (Its published leaf known to the tests' own check, `Anyone` — every person a test makes, whatever its seed.)
    let me = p.bee();
    PEOPLE.with(|l| l.borrow_mut().push((me.id.0.to_bytes(), me.leaf_key().to_bytes())));
    p
}
thread_local! {
    /// Every person this test made: `(member id, published leaf)` — what `Anyone::leaf_of` answers from.
    static PEOPLE: std::cell::RefCell<Vec<([u8; 32], [u8; 32])>> = const { std::cell::RefCell::new(Vec::new()) };
}
impl Person {
    pub(crate) fn id(&self) -> String {
        craftworks_account::did(&self.did)
    }
    /// Their key log and CARD on the network: the inbox key, and the devices (`nodes`) that write for them.
    fn publish(&self, net: &mut Net, nodes: &[Vec<u8>]) {
        net.st.insert(id(IDLOG, &self.did), self.log.encode());
        let key = SigningKey::from_bytes(&self.data);
        let mut o = data::Open::new(TAIL, &key.verifying_key().to_bytes(), "card");
        o.public = true;
        let mut ops = vec![tail::Op::Set { key: b"inbox".to_vec(), value: hex(&identity::inbox_public(&self.data)).into_bytes() }];
        if !nodes.is_empty() {
            ops.push(tail::Op::Set { key: b"nodes".to_vec(), value: serde_json::to_vec(&nodes.iter().map(|n| hex(n)).collect::<Vec<_>>()).unwrap() });
        }
        let (seq, h) = o.prepare(ops).unwrap();
        let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
        o.commit(key.sign(&p.signed_message(false, seq, &h)).to_bytes()).unwrap();
        net.seed_tail(&o);
    }
}

/// A writer's FEED of a space table, as a page writes it: sealed with the table's key and the epochs'.
pub(crate) struct Feed {
    pub(crate) key: SigningKey,
    pub(crate) o: data::Open,
}
impl Feed {
    pub(crate) fn new(key: &SigningKey, table: &str, label: &str, epochs: &[(u64, [u8; 32])]) -> Feed {
        let mut o = data::Open::new(TAIL, &key.verifying_key().to_bytes(), label);
        o.set_table_key(identity::space_table_key(&SPACE, table));
        for (e, s) in epochs {
            o.epoch_key(*e, Some(identity::epoch_table_key(s, table)), true);
        }
        Feed { key: key.clone(), o }
    }
    pub(crate) fn put(&mut self, k: &str, v: &str) {
        let id = (self.key.verifying_key().to_bytes(), self.o.writer.seq() + 1);
        let env = craftworks_feed::envelope(id, None, Some(v.as_bytes()));
        let (seq, h) = self.o.prepare_row(k.as_bytes(), &env).unwrap();
        let p = craftec_register_contract::wire::Params::parse(&self.o.params).unwrap();
        self.o.commit(self.key.sign(&p.signed_message(false, seq, &h)).to_bytes()).unwrap();
    }
}
pub(crate) fn blinded(name: &str) -> String {
    let t = table::table_name(&SPACE, name);
    identity::blind_name(&identity::space_table_key(&SPACE, &t), &t)
}

/// THE OWNER'S NODE and the space: its group made by the owner, `inside` entered by themselves (each listed or not,
/// as the test makes them), its acts as `acts` say (written by the owner's device), the owner's page away.
struct World {
    h: Secrets,
    net: Net,
    member: [u8; 32],
    owner: Person,
    /// The network's states as the last run left them: what changed since is NOTIFIED to the door (freenet's push).
    seen: BTreeMap<[u8; 32], Vec<u8>>,
}

/// THE SPACE's FIRST EPOCH's secret (its pre-tree history: kept by the identity, read with no MLS code).
pub(crate) const S0: [u8; 32] = [0xE0; 32];
/// …`inside`: the members its pre-tree history let in, one epoch each (an MLS-era space: no BeeKEM tree yet).
fn world(acts: &[serde_json::Value], inside: &[&Person]) -> World {
    world_of(acts, inside, true)
}
/// …`s0` false: a space made after MLS (K8.6) — no epoch of it held before its tree's first generation; its acts sealed
/// with the table's key alone.
fn world_of(acts: &[serde_json::Value], inside: &[&Person], s0: bool) -> World {
    let owner = person(0x61);
    let mut h = Secrets::default();
    identity::serve(&mut h, Request::Provision { seed: SEED, did: owner.did, pin: "246810".into(), data: owner.data.to_vec() }, [9; 32]);
    let member = SigningKey::from_bytes(&SEED).verifying_key().to_bytes();
    if s0 {
        assert!(identity::keep_epoch(&mut h, &member, Some(SPACE), 0, &S0));
    }
    for (e, p) in inside.iter().enumerate() {
        assert!(identity::keep_epoch(&mut h, &member, Some(SPACE), e as u64 + 1, &blake3::derive_key("follow tests epoch", &p.did)));
    }
    let epoch = inside.len() as u64;
    let me = owner.id();
    // (The mandate's `epoch`/`state` stay in the wire, always empty since K8.6 6b.)
    let m = Mandate { space: SPACE, name: "Makers".into(), kind: "server".into(), owner: me.clone(), nonce: None, channel: "ch".into(), epoch, state: Vec::new(), group: None };
    identity::upkeep_set_mandate(&mut h, &member, &me, &[m]);
    identity::upkeep_set_tick(&mut h, &member);
    h.set_secret(identity::UPKEEP_WAKEUPS, &30u64.to_le_bytes());
    identity::upkeep_stir(&mut h, &[7; 32]);
    for (k, v) in [(identity::UPKEEP_TAIL, TAIL), (identity::UPKEEP_BAG, BAG), (identity::UPKEEP_SEALED, SEALED), (identity::UPKEEP_PIECE, PIECE)] {
        h.set_secret(k, v);
    }
    h.set_secret(identity::UPKEEP_BLOCK, &contract_keys::code_hash(BLOCK));
    h.set_secret(identity::UPKEEP_DEVICES, &contract_keys::code_hash(DEVICES));
    h.set_secret(identity::UPKEEP_IDLOG, &contract_keys::code_hash(IDLOG));

    let mut net = Net::default();
    // The owner's device writes the space (its credential on the card: how a reader finds the space's writers).
    let cred = identity::credential(&owner.did, &member, &owner.mls_pub, &craftworks_account::owner_seed(&owner.entropy).unwrap());
    owner.publish(&mut net, &[cred]);
    let me_key = SigningKey::from_bytes(&SEED);
    let ep: Vec<(u64, [u8; 32])> = if s0 { vec![(0u64, S0)] } else { Vec::new() };
    let cat = table::table_name(&SPACE, "tables");
    let mut c = Feed::new(&me_key, &cat, &cat, &ep);
    c.put(&table::table_name(&SPACE, "acts"), r#"{"b":1}"#);
    net.seed_tail(&c.o);
    let mut a = Feed::new(&me_key, &table::table_name(&SPACE, "acts"), &blinded("acts"), &ep);
    for (i, act) in acts.iter().enumerate() {
        a.put(&format!("a{i}"), &act.to_string());
    }
    net.seed_tail(&a.o);
    // The writers list: there, with this device's own entry.
    let address = table::sealed_bag_address(&SPACE, "writers");
    let item = table::seal_open_item(&SPACE, &json!({ "w": hex(&member) }), [1; 12]);
    net.st.insert(id(BAG, &address), craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, &item)]));
    World { h, net, member, owner, seen: BTreeMap::new() }
}

impl World {
    /// A whole round: woken, every answer routed through upkeep. Every ask made.
    fn run(&mut self) -> Vec<Io> {
        self.run_at(NOW)
    }
    /// …at `now` (the node's clock: a takeover's time passed).
    fn run_at(&mut self, now: u64) -> Vec<Io> {
        identity::upkeep_set_clock(&mut self.h, now / 1000);
        let mut asked = Vec::new();
        // THROUGH THE NODE's DOOR, as the delegate runs (FOUNDATION §3 R7 — 11-01: the rounds were tested only around
        // it): every contract whose state changed since the last run NOTIFIED (freenet's push to a subscriber), the
        // rounds' reads issued through `door::issue` — held ones answered from its copy — and what the network answers
        // given to the door first, as `lib.rs` does.
        let changed: Vec<([u8; 32], Vec<u8>)> = self.net.st.iter().filter(|(id, st)| self.seen.get(*id) != Some(*st)).map(|(id, st)| (*id, st.clone())).collect();
        for (id, st) in &changed {
            crate::door::notified(&mut self.h, id, st);
        }
        // (A run follows a change to the network — what the node's notification marks: FOUNDATION §3 R7.)
        upkeep::tests_changed(&mut self.h);
        // (The reads past a wake-up's cap handed back, as `node::wakeup` asks them — `door::woke`.)
        let mut todo = crate::door::woke(&mut self.h).io;
        todo.extend(upkeep::woke(&mut self.h, now));
        let mut rounds = 0;
        while !todo.is_empty() {
            rounds += 1;
            assert!(rounds < 5000, "the round ends");
            let (net, here) = crate::door::issue(&mut self.h, std::mem::take(&mut todo));
            for io in net {
                let reply = self.net.answer(&io);
                if let Io::Get { id, subscribe: true } = &io {
                    crate::door::subscribed(&mut self.h, id, true);
                }
                match &reply {
                    Reply::Got { id, state } => {
                        crate::door::got(&mut self.h, id, state.as_deref());
                    }
                    Reply::Put { id, .. } => crate::door::written(&mut self.h, id),
                    _ => {}
                }
                asked.push(io);
                todo.extend(upkeep::replied(&mut self.h, reply, now));
            }
            for r in here {
                todo.extend(upkeep::replied(&mut self.h, r, now));
            }
        }
        self.seen = self.net.st.clone();
        // The next wake-up is a new one (a round never runs twice in one).
        let w = 10 + u64::from_le_bytes(self.h.get_secret(identity::UPKEEP_WAKEUPS).unwrap().try_into().unwrap());
        self.h.set_secret(identity::UPKEEP_WAKEUPS, &w.to_le_bytes());
        asked
    }
    fn mandate(&self) -> Mandate {
        identity::upkeep_mandate(&self.h, &self.member).unwrap().1.remove(0)
    }
    /// What the round recorded (its `followed` steps), as "step: why".
    fn said(&self) -> Vec<String> {
        identity::upkeep_decided(&self.h, &self.member).into_iter().map(|d| format!("{}: {}", d.step, d.why)).collect()
    }
    fn writes(asked: &[Io]) -> usize {
        asked.iter().filter(|x| !matches!(x, Io::Get { .. })).count()
    }
}

/// THE COST GATE: the whole delegate on a node holding many accounts (`cost_gate_tests.rs`).
#[path = "cost_gate_tests.rs"]
mod cost_gate;

// THE TESTS, a file per subject (`follow_tests/`). A helper several of them use is taken in here, so each sees it.
mod key_tree;
mod history_asks;
mod stored_large;
mod rounds;
mod node_alone;
mod history_alone;
mod acts;
mod group_lists;
use key_tree::{bee_world, bee_world_with, epoch0, owner_bindings, owner_ops};
pub(crate) use key_tree::{merged, sha2_of};
use node_alone::with_switch;
use acts::{owner_public_acts, release, with_flag};
