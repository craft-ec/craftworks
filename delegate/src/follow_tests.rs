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








// ---- K5: a BeeKEM space kept to its list by the node (docs/proposals/members-and-keys-beekem.md, K5) ----

use craftworks_groups as groups;

impl Person {
    /// This account's BeeKEM member (one per account: from its space member seed).
    pub(crate) fn bee(&self) -> groups::Account {
        groups::Account::of(&identity::space_member_seed(&self.data))
    }
    /// Their CARD with their member on it, its rows FLUSHED into a tree (a card with many rows: what a node reads from
    /// blocks, fx 10-17 — before, it read such a card as having no member).
    fn publish_member_flushed(&self, net: &mut Net, nodes: &[Vec<u8>]) {
        self.publish_member(net, nodes);
        let key = SigningKey::from_bytes(&self.data);
        let mut o = data::Open::new(TAIL, &key.verifying_key().to_bytes(), "card");
        o.public = true;
        assert!(o.absorb(&net.st[&o.id_bytes()]));
        let Ok(data::Step::Ready(f)) = o.flush() else { panic!("the card flushes") };
        for (cid, st) in &f.blocks {
            let id = table::block_id(&o, cid, &contract_keys::code_hash(SEALED), &contract_keys::code_hash(BLOCK)).unwrap();
            net.st.insert(id, st.clone());
        }
        let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
        o.commit(key.sign(&p.signed_message(false, f.seq, &f.hash)).to_bytes()).unwrap();
        net.seed_tail(&o);
        // (Its rows are in the tree now: a reader that does not fetch blocks reads no member.)
        let mut bare = data::Open::new(TAIL, &key.verifying_key().to_bytes(), "card");
        bare.public = true;
        bare.absorb(&net.st[&o.id_bytes()]);
        assert!(matches!(bare.opened(), Ok(data::Step::Need(_))), "control: the card needs its blocks");
    }
    /// …its tree DEEPER THAN ONE LEVEL (`rounds` flushes of `per` filler rows each — a card a page keeps writing: k87-three
    /// on 81eec94, fy's card flushed into a tree whose root names inner blocks). The tree's depth (the reads it takes,
    /// one level each) returned: a control that it is past one.
    pub(crate) fn publish_member_flushed_deep(&self, net: &mut Net, nodes: &[Vec<u8>], inbox: bool, rounds: usize, per: usize) -> usize {
        self.publish_member_with(net, nodes, inbox);
        let key = SigningKey::from_bytes(&self.data);
        let mut o = data::Open::new(TAIL, &key.verifying_key().to_bytes(), "card");
        o.public = true;
        assert!(o.absorb(&net.st[&o.id_bytes()]));
        let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
        for r in 0..rounds {
            let ops = (0..per).map(|i| tail::Op::Set { key: format!("x/{r:03}/{i:03}").into_bytes(), value: vec![b'a' + (i % 26) as u8; 300] }).collect();
            let (seq, h) = o.prepare(ops).unwrap();
            o.commit(key.sign(&p.signed_message(false, seq, &h)).to_bytes()).unwrap();
            let Ok(data::Step::Ready(f)) = o.flush() else { panic!("the card flushes") };
            for (cid, st) in &f.blocks {
                let id = table::block_id(&o, cid, &contract_keys::code_hash(SEALED), &contract_keys::code_hash(BLOCK)).unwrap();
                net.st.insert(id, st.clone());
            }
            o.commit(key.sign(&p.signed_message(false, f.seq, &f.hash)).to_bytes()).unwrap();
        }
        net.seed_tail(&o);
        // (Its depth: how many rounds of blocks a reader needs, each level named by the one above.)
        let mut r = data::Open::new(TAIL, &key.verifying_key().to_bytes(), "card");
        r.public = true;
        r.absorb(&net.st[&o.id_bytes()]);
        let mut levels = 0;
        while let Ok(data::Step::Need(cids)) = r.opened() {
            levels += 1;
            for cid in cids {
                let id = table::block_id(&r, &cid, &contract_keys::code_hash(SEALED), &contract_keys::code_hash(BLOCK)).unwrap();
                assert!(r.absorb_block(&cid, &net.st[&id]), "a block of the card absorbs");
            }
            assert!(levels < 16, "the card's tree opens");
        }
        assert!(matches!(r.opened(), Ok(data::Step::Ready(_))), "the card opens whole");
        levels
    }
    /// Their CARD with their BeeKEM member on it (`beekem`: `{ cred, leaf }` — the page's `directory.setMember`).
    fn publish_member(&self, net: &mut Net, nodes: &[Vec<u8>]) {
        self.publish_member_with(net, nodes, false)
    }
    /// …and, `inbox`, its INBOX key too (where a history answer to it is sealed — FOUNDATION (f)).
    pub(crate) fn publish_member_with(&self, net: &mut Net, nodes: &[Vec<u8>], inbox: bool) {
        net.st.insert(id(IDLOG, &self.did), self.log.encode());
        let key = SigningKey::from_bytes(&self.data);
        let mut o = data::Open::new(TAIL, &key.verifying_key().to_bytes(), "card");
        o.public = true;
        let leaf: [u8; 32] = *self.bee().leaf_key().as_bytes();
        let cred = identity::space_member_credential(&self.did, &self.data, &self.mls_pub);
        let mut ops = vec![tail::Op::Set { key: b"beekem".to_vec(), value: json!({ "cred": hex(&cred), "leaf": hex(&leaf) }).to_string().into_bytes() }];
        if inbox {
            ops.push(tail::Op::Set { key: b"inbox".to_vec(), value: hex(&identity::inbox_public(&self.data)).into_bytes() });
        }
        if !nodes.is_empty() {
            ops.push(tail::Op::Set { key: b"nodes".to_vec(), value: serde_json::to_vec(&nodes.iter().map(|n| hex(n)).collect::<Vec<_>>()).unwrap() });
        }
        let (seq, h) = o.prepare(ops).unwrap();
        let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
        o.commit(key.sign(&p.signed_message(false, seq, &h)).to_bytes()).unwrap();
        net.seed_tail(&o);
    }
}

/// The OWNER's tree made (its first operation in its device's `pub-keyops`, listed in its catalog); B's card names its
/// member. `acts` as the test says.
fn bee_world(acts: &[serde_json::Value], b: &Person) -> World {
    bee_world_with(acts, b, false)
}
/// …its first operation stored as a public FILE of the space, its row naming it (as a page stores a large one).
fn bee_world_with(acts: &[serde_json::Value], b: &Person, as_file: bool) -> World {
    let mut w = world(acts, &[]);
    let me_key = SigningKey::from_bytes(&SEED);
    let cred = identity::credential(&w.owner.did, &w.member, &w.owner.mls_pub, &craftworks_account::owner_seed(&w.owner.entropy).unwrap());
    w.owner.publish_member(&mut w.net, &[cred]);
    b.publish_member(&mut w.net, &[]);
    let (_, first) = groups::Group::create(&SPACE, w.owner.bee()).unwrap();
    let s0 = identity::upkeep_mandate(&w.h, &w.member).map(|_| ()).unwrap();
    let _ = s0;
    let ep: Vec<(u64, [u8; 32])> = Vec::new();
    let cat = table::table_name(&SPACE, "tables");
    let mut c = Feed::new(&me_key, &cat, &cat, &[(0, epoch0(&w))]);
    c.put(&table::table_name(&SPACE, "acts"), r#"{"b":1}"#);
    c.put(&table::table_name(&SPACE, "pub-keyops"), r#"{"b":1}"#);
    w.net.seed_tail(&c.o);
    let name = table::table_name(&SPACE, "pub-keyops");
    let mut k = Feed::new(&me_key, &name, &name, &ep);
    k.o.public = true;
    if as_file {
        let refd = store_file(&mut w.net, &first);
        k.put(&hex(&sha2_of(&first)), &json!({ "file": refd }).to_string());
    } else {
        k.put(&hex(&sha2_of(&first)), &hex(&first));
    }
    w.net.seed_tail(&k.o);
    w
}

/// A PUBLIC FILE stored as a page stores one (its content's key, every part coded, its index): its reference.
fn store_file(net: &mut Net, bytes: &[u8]) -> serde_json::Value {
    use craftworks_files as files;
    let key = files::content_key(blake3::hash(bytes).as_bytes(), None);
    let plan = files::Plan::of(bytes.len() as u64);
    let per = plan.chunk * files::GEN;
    let mut stored = Vec::new();
    for g in 0..plan.gens {
        let part = &bytes[(g as usize * per).min(bytes.len())..((g as usize + 1) * per).min(bytes.len())];
        let pcs = files::encode(&key, &plan, g, part, files::EXTRA);
        for (_, p) in &pcs {
            net.st.insert(id(PIECE, &p.address), [&[2u8][..], &[0u8; 32], &p.state].concat());
        }
        stored.push(pcs.iter().map(|(j, p)| (*j, p.hash())).collect());
    }
    let (index, root) = files::index_hashed(&key, &plan, &stored);
    for p in index {
        net.st.insert(id(PIECE, &p.address), [&[2u8][..], &[0u8; 32], &p.state].concat());
    }
    craftworks_rules::rekey::file_ref(&hex(root), Some(&hex(SPACE)), &key, &root, &[0; 32], bytes.len() as u64, "file", "application/octet-stream")
}
/// A file READ BACK as a reader does, from the `files` crate alone (the test's own reader, not the node's).
fn read_back(net: &Net, refd: &serde_json::Value) -> Option<Vec<u8>> {
    use craftworks_files as files;
    let un = |k: &str| craftworks_identity::unhex32(refd[k].as_str()?);
    let (key, root_hash) = (un("key")?, un("root")?);
    let piece = |a: [u8; 32]| net.st.get(&id(PIECE, &a)).filter(|st| st.len() > 33).map(|st| st[33..].to_vec());
    let root = files::Root::open(&key, &root_hash, &piece(files::hashed_address(&key, &root_hash))?).ok()?;
    let mut out = Vec::new();
    for g in 0..root.plan.gens {
        let leaf = root.children[files::Root::leaf_of(g) as usize];
        let listed = files::open_leaf(&key, &root.plan, files::Root::leaf_of(g), &leaf, &piece(files::hashed_address(&key, &leaf))?).ok()?[files::Root::gen_slot(g)].clone();
        let mut d = files::Decoder::new(&key, &root.plan, g, listed.clone());
        for (j, _) in &listed {
            if let Some(st) = piece(files::fragment_address(&key, g, *j)) {
                let _ = d.add(*j, &st);
            }
        }
        out.extend(d.plain().ok()?);
    }
    Some(out)
}
fn epoch0(_: &World) -> [u8; 32] {
    S0
}
fn sha2_of(b: &[u8]) -> [u8; 32] {
    use sha2::Digest;
    sha2::Sha256::digest(b).into()
}
/// Every operation in the owner device's `pub-keyops`, as a reader takes them.
fn owner_ops(w: &World) -> Vec<Vec<u8>> {
    let name = table::table_name(&SPACE, "pub-keyops");
    let mut o = data::Open::new(TAIL, &w.member, &name);
    o.public = true;
    o.absorb(&w.net.st[&o.id_bytes()]);
    let Ok(data::Step::Ready(rows)) = o.opened() else { panic!("the feed reads") };
    // (A row is its operation, or names its file: read back. A member's binding beside its add — #68 — is neither, nor a
    // departed device's record beside a removal.)
    rows.iter()
        .filter(|(k, _)| craftworks_rules::members::binding_member(std::str::from_utf8(k).unwrap_or("")).is_none())
        .filter(|(k, _)| craftworks_rules::members::departed_device(std::str::from_utf8(k).unwrap_or("")).is_none())
        .filter_map(|(_, env)| craftworks_feed::open(env).and_then(|r| r.value))
        .map(|v| match craftworks_rules::members::keyop_row(std::str::from_utf8(&v).unwrap()).expect("a key operation's row") {
            craftworks_rules::members::KeyopRow::Op(o) => o,
            craftworks_rules::members::KeyopRow::File(f) => read_back(&w.net, &f).expect("its file reads back"),
        })
        .collect()
}
/// The owner's feed's MEMBER BINDINGS (#68): `(member, value)` for each `b/<member>` row.
fn owner_bindings(w: &World) -> Vec<([u8; 32], Vec<u8>)> {
    let name = table::table_name(&SPACE, "pub-keyops");
    let mut o = data::Open::new(TAIL, &w.member, &name);
    o.public = true;
    o.absorb(&w.net.st[&o.id_bytes()]);
    let Ok(data::Step::Ready(rows)) = o.opened() else { panic!("the feed reads") };
    rows.iter()
        .filter_map(|(k, env)| Some((craftworks_rules::members::binding_member(std::str::from_utf8(k).ok()?)?, craftworks_feed::open(env)?.value?)))
        .collect()
}
/// B's page: merges every operation (no check needed for this reading: the operations are the node's own).
/// (Its leaves: every person the test made — 11-03: a FIXED list of seeds here had every add of a person made with
/// another seed wait, and `merged` showed it unplaced though the node had added it correctly.)
struct Anyone;
impl groups::Check for Anyone {
    fn account_of(&self, _: &[u8; 32]) -> Option<String> {
        Some("x".into())
    }
    fn listed(&self, _: &str) -> bool {
        true
    }
    fn allows(&self, _: &[u8; 32], _: bool, _: &[u8; 32]) -> bool {
        true
    }
    fn creator(&self) -> Option<String> {
        Some("x".into())
    }
    // (Every person these tests make: each one's published leaf — an add is taken only with it.)
    fn leaf_of(&self, m: &[u8; 32]) -> Option<[u8; 32]> {
        PEOPLE.with(|l| l.borrow().iter().find(|(id, _)| id == m).map(|(_, leaf)| *leaf))
    }
}
fn merged(p: &Person, ops: &[Vec<u8>]) -> groups::Group {
    let mut g = groups::Group::empty(&SPACE, p.bee());
    let mut pending = ops.to_vec();
    for _ in 0..8 {
        pending.retain(|op| g.merge(op, &Anyone) == groups::Merged::Waiting);
    }
    // (Nothing left waiting: a helper that cannot judge an operation says so, never shows a placement it did not reach.)
    assert!(pending.is_empty(), "merged: {} operation(s) still waiting — a member whose leaf this helper does not know?", pending.len());
    g
}

/// FLOW 1 + 3 — B LISTED, every page closed: the OWNER's NODE adds B (by the act that lets it in) and changes the key;
/// B, reading the operations, is placed and derives the generation the node kept. The next round: nothing.
/// Control — B NOT listed: nobody added.
#[test]
fn k5_the_node_adds_a_listed_member_every_page_closed() {
    let b = person(0x52);
    let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
    let before = owner_ops(&w).len();
    w.run();
    let ops = owner_ops(&w);
    assert_eq!(ops.len(), before + 2, "an add and a key change: {:?}", w.said());
    let mut gb = merged(&b, &ops);
    assert!(gb.placed(), "B placed: {:?}", w.said());
    let mut go = merged(&w.owner, &ops);
    let (n, k) = go.current_now().expect("a single head");
    assert!(gb.generations().contains(&(n, k)), "B reaches the generation the owner writes with");
    assert_eq!(identity::epoch_secret(&w.h, &w.member, SPACE, n), Some(k), "the node kept it as the space's epoch");
    let again = w.run();
    assert_eq!(owner_ops(&w).len(), ops.len(), "nothing more: {:?} {:?}", w.said(), World::writes(&again));

    // CONTROL: no act lets B in — nothing added.
    let mut c = bee_world(&[], &b);
    c.run();
    // (The creation alone has no root: its one key change made — `Group::due`, a rootless tree — and nobody added.)
    assert_eq!(owner_ops(&c).len(), 2, "nobody added, one key change: {:?}", c.said());
    assert!(!merged(&b, &owner_ops(&c)).placed());
}

/// FLOW 6 — B placed, then the acts put B out: the node removes B and changes the key; B does not reach the new
/// generation. Control: the owner does.
#[test]
fn k5_the_node_takes_out_a_member_the_list_put_out() {
    let b = person(0x53);
    let added = json!({ "act": "added", "did": b.id(), "at": 10 });
    let mut w = bee_world(&[added.clone()], &b);
    w.run();
    let placed = owner_ops(&w);
    assert!(merged(&b, &placed).placed());
    // The acts now put B out (the owner's device writes the removal).
    let me_key = SigningKey::from_bytes(&SEED);
    let mut a = Feed::new(&me_key, &table::table_name(&SPACE, "acts"), &blinded("acts"), &[(0, epoch0(&w))]);
    a.put("a0", &added.to_string());
    a.put("a1", &json!({ "act": "remove", "did": b.id(), "at": 20 }).to_string());
    w.net.seed_tail(&a.o);
    w.run();
    let ops = owner_ops(&w);
    assert_eq!(ops.len(), placed.len() + 2, "a removal and a key change: {:?}", w.said());
    let (n, k) = merged(&w.owner, &ops).current_now().expect("a single head");
    assert!(!merged(&b, &ops).generations().iter().any(|(x, _)| *x == n), "B does not reach the new generation");
    assert!(merged(&w.owner, &ops).generations().contains(&(n, k)), "control: the owner does");
}

/// #68 THE BINDING TRAVELS WITH THE ADD, end to end on the node: the node adds B and writes B's binding beside the add
/// (`b/<member>`, B's card value); B is then KICKED and rewrites its card WITHOUT its member. A FRESH node (nothing
/// learned, nothing saved) still judges B's add from the binding and takes B out. CONTROL: the same fresh node where B's
/// key log does not verify the binding (another account's log at B's address — no data key it ever named) waits on
/// B's add and takes nobody out.
#[test]
fn k68_a_fresh_node_judges_an_add_whose_member_dropped_its_card() {
    let b = person(0x68);
    let added = json!({ "act": "added", "did": b.id(), "at": 10 });
    let mut w = bee_world(&[added.clone()], &b);
    w.run();
    let placed = owner_ops(&w);
    assert!(merged(&b, &placed).placed(), "B added by the node: {:?}", w.said());
    let bid: [u8; 32] = b.bee().id.0.to_bytes();
    let binds = owner_bindings(&w);
    assert_eq!(binds.iter().map(|(m, _)| *m).collect::<Vec<_>>(), vec![bid], "B's binding written beside its add");
    assert_eq!(craftworks_account::beekem_binding_did(&binds[0].1), Some(b.did), "…its card value: B's credential");
    // (Bounded: the next round, in step, writes nothing — the binding is never written again.)
    let again = w.run();
    assert_eq!(World::writes(&again), 0, "nothing written again: {:?}", w.said());
    // A FRESH node: the owner's feed as the network has it; B kicked, its card naming no member now.
    let fresh = |log_ok: bool| {
        let mut f = bee_world(&[added.clone(), json!({ "act": "remove", "did": b.id(), "at": 20 })], &b);
        let feed = data::Open::new(TAIL, &f.member, &table::table_name(&SPACE, "pub-keyops")).id_bytes();
        f.net.st.insert(feed, w.net.st[&feed].clone());
        b.publish(&mut f.net, &[]);
        if !log_ok {
            // (Another account's key log where B's is: its data keys never signed B's credential.)
            f.net.st.insert(id(IDLOG, &b.did), person(0x69).log.encode());
        }
        f.run();
        f
    };
    let f = fresh(true);
    let ops = owner_ops(&f);
    assert_eq!(ops.len(), placed.len() + 2, "B's add judged from its binding, B taken out — a removal and a key change: {:?}", f.said());
    assert!(f.said().iter().any(|s| s.contains("1 removed")), "said: {:?}", f.said());
    assert!(!merged(&b, &ops).generations().iter().any(|(x, _)| Some(*x) == merged(&f.owner, &ops).current_now().map(|c| c.0)), "B does not reach the new generation");
    // (CONTROL: the binding unverified, B's add waits — the fresh node takes nobody out.)
    let c = fresh(false);
    assert!(c.said().iter().all(|s| !s.contains("1 removed")), "control: nobody taken out: {:?}", c.said());
    assert!(owner_ops(&c).len() < placed.len() + 2, "control: no removal written: {:?}", c.said());
}

/// THE NODE ANSWERS A HISTORY ASK (FOUNDATION "Members and keys" (f), R7, `history_round` — k68 live: the newcomer's
/// ask went unanswered with the answering member's page closed; x3: an answer accepted where it was sent never reached
/// the asker): the account's inbox holds C's ask; the node keeps it once; the space's round answers it — C a member
/// now, every epoch held, sealed to C's inbox key — as a PUT of C's inbox bag's item (the one write rule, the page's
/// `index.drop` the same), and never again; a RE-ASK (a new `at`: C not answered as it sees it) answered again. D's
/// ask (not on the list) is not answered.
#[test]
fn the_node_answers_a_members_history_ask_once_per_ask() {
    let w0 = world(&[], &[]);
    let mut w = w0;
    let (c, d) = (person(0x71), person(0x72));
    let bag = contract_keys::code_hash(BAG);
    let mine = identity::inbox_address(&w.owner.did);
    let ask = |p: &Person, below: u64, at: u64| {
        let v = json!({ "kind": "history-ask", "space": hex(&SPACE), "from": p.id(), "below": below, "at": at }).to_string();
        craftworks_bag_contract::grind(&mine, &identity::seal_to(&identity::inbox_public(&w.owner.data), v.as_bytes(), [p.did[0] ^ at as u8; 32]))
    };
    // (C asked twice — a lower bound first, then a higher one: answered ONCE, by the higher.)
    let state = craftworks_bag_contract::encode(&mine, &[ask(&c, 1, 1), ask(&c, 5, 1), ask(&d, 5, 1)]);
    let inbox_id = upkeep::id_of(&bag, &mine);
    assert_eq!(crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &state), vec![(w.member, SPACE)], "the asks kept: their space marked");
    assert!(crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &state).is_empty(), "kept once");
    let keys = vec![(c.id(), identity::inbox_public(&c.data)), (d.id(), identity::inbox_public(&d.data))];
    let listed = crate::picture::Roster::for_tests(vec![c.id()]);
    let to = identity::inbox_address(&c.did);
    let io = crate::history_round::answers(&mut w.h, &w.member, &SPACE, &listed, &keys, NOW, crate::history_round::ANSWERS_A_WAKEUP);
    assert_eq!(io.len(), 1, "C answered, D not: {io:?}");
    let Io::Put { code: upkeep::Code::Bag, params, state: put } = &io[0] else { panic!("a PUT into C's inbox: {:?}", io[0]) };
    assert_eq!(params.as_slice(), to.as_slice(), "into C's inbox");
    let items = craftworks_bag_contract::read(&to, put).expect("a bag state");
    let opened = identity::open_with(&identity::inbox_seed(&c.data), craftworks_bag_contract::payload(&items[0])).expect("sealed to C");
    let v: serde_json::Value = serde_json::from_slice(&opened).unwrap();
    assert_eq!(v["kind"], "history");
    assert_eq!(v["from"], w.owner.id());
    assert_eq!(v["epochs"], json!([[0, hex(&S0)]]), "every epoch held");
    assert!(identity::open_with(&identity::inbox_seed(&d.data), craftworks_bag_contract::payload(&items[0])).is_none(), "not D's to read");
    assert!(crate::history_round::answers(&mut w.h, &w.member, &SPACE, &listed, &keys, NOW, crate::history_round::ANSWERS_A_WAKEUP).is_empty(), "never again");
    assert!(crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &state).is_empty(), "answered: not kept again");
    // A RE-ASK OF THE BOUND ANSWERED (a new `at`) — not answered again (owner 12-22: each asker's ask once).
    let again = craftworks_bag_contract::encode(&mine, &[ask(&c, 5, 2)]);
    assert!(crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &again).is_empty(), "the re-ask of a bound answered: not kept");
    assert!(crate::history_round::answers(&mut w.h, &w.member, &SPACE, &listed, &keys, NOW, crate::history_round::ANSWERS_A_WAKEUP).is_empty(), "nothing to answer");
    // …ITS ANSWER's PUT REFUSED: the next re-ask answered again.
    crate::history_round::answer_refused(&mut w.h, &bag, &upkeep::id_of(&bag, &to));
    let again = craftworks_bag_contract::encode(&mine, &[ask(&c, 5, 3)]);
    assert!(!crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &again).is_empty(), "the re-ask kept");
    let io = crate::history_round::answers(&mut w.h, &w.member, &SPACE, &listed, &keys, NOW, crate::history_round::ANSWERS_A_WAKEUP);
    assert!(matches!(io.as_slice(), [Io::Put { params, .. }] if params.as_slice() == to.as_slice()), "the re-ask answered again: {io:?}");
    assert!(crate::history_round::answers(&mut w.h, &w.member, &SPACE, &listed, &keys, NOW, crate::history_round::ANSWERS_A_WAKEUP).is_empty(), "the re-ask answered once");
}

/// A HISTORY ANSWER TO THIS ACCOUNT kept by its node (FOUNDATION (f), R7 — k68 live: the answer sat in the inbox, the
/// page's held copy never pushed): an epoch not held here is held for reading, one held already never replaced (a
/// stranger's "history" cannot overwrite a key), an answer for a space this account is not in kept nowhere; said
/// once (`history-received`), and never kept twice.
#[test]
fn the_node_keeps_a_history_answer_to_its_account_and_replaces_no_key() {
    let mut w = world(&[], &[]);
    let bag = contract_keys::code_hash(BAG);
    let mine = identity::inbox_address(&w.owner.did);
    let item = |space: [u8; 32], epochs: serde_json::Value, at: u64| {
        let v = json!({ "kind": "history", "space": hex(&space), "from": "did:craftec:Sender", "epochs": epochs, "at": at }).to_string();
        craftworks_bag_contract::grind(&mine, &identity::seal_to(&identity::inbox_public(&w.owner.data), v.as_bytes(), [at as u8; 32]))
    };
    let state = craftworks_bag_contract::encode(&mine, &[item(SPACE, json!([[0, "99".repeat(32)], [9, "09".repeat(32)]]), 1), item([0x77; 32], json!([[5, "05".repeat(32)]]), 2)]);
    let inbox_id = upkeep::id_of(&bag, &mine);
    assert!(crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &state).is_empty(), "no ask among them");
    assert_eq!(identity::epoch_secret(&w.h, &w.member, SPACE, 9), Some([0x09; 32]), "the epoch it lacked held");
    assert_eq!(identity::epoch_secret(&w.h, &w.member, SPACE, 0), Some(S0), "the epoch it held never replaced");
    assert_eq!(identity::epoch_secret(&w.h, &w.member, [0x77; 32], 5), None, "a space it is not in: nothing kept");
    assert_eq!(w.said().iter().filter(|s| s.starts_with("history-received")).count(), 1, "said once: {:?}", w.said());
    crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &state);
    assert_eq!(w.said().iter().filter(|s| s.starts_with("history-received")).count(), 1, "never kept twice");
}

/// A HISTORY ANSWER KEPT WHILE THE SPACE's ROUND READS ITS ACTS (12-13, live k90-kick-closed run 1 on d547f8c: C's node
/// kept 2 epochs at w197 and the same run's round, begun before with none, decided "the list read SHORT (… epoch
/// 73503496: no key here; held none)"; C placed two wake-ups later): that round set aside and the space marked — the
/// next pass reads with the keys. CONTROL (`NO_KEYS_CAME`): the round begun without them goes on.
#[test]
fn a_history_answer_kept_sets_aside_the_round_reading_without_it() {
    let run = |off: bool| {
        let mut w = world(&[], &[]);
        let asked = crate::upkeep::now(&mut w.h, w.member, NOW);
        assert!(!asked.is_empty(), "the round reads");
        assert_eq!(crate::upkeep::round_now(&w.h), Some((w.member, SPACE)), "the space's round reads its acts");
        let bag = contract_keys::code_hash(BAG);
        let mine = identity::inbox_address(&w.owner.did);
        let v = json!({ "kind": "history", "space": hex(&SPACE), "from": "did:craftec:Sender", "epochs": [[9, "09".repeat(32)]], "at": 4 }).to_string();
        let item = craftworks_bag_contract::grind(&mine, &identity::seal_to(&identity::inbox_public(&w.owner.data), v.as_bytes(), [4; 32]));
        let state = craftworks_bag_contract::encode(&mine, &[item]);
        let inbox_id = upkeep::id_of(&bag, &mine);
        if off {
            with_switch(&crate::upkeep::NO_KEYS_CAME, || crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &state));
        } else {
            crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &state);
        }
        assert_eq!(identity::epoch_secret(&w.h, &w.member, SPACE, 9), Some([0x09; 32]), "the epoch kept");
        (crate::upkeep::round_now(&w.h), crate::upkeep::marked_now(&w.h).contains(&(w.member, SPACE)))
    };
    assert_eq!(run(false), (None, true), "the round set aside, the space marked: read again with the key");
    assert_eq!(run(true).0.map(|x| x.1), Some(SPACE), "control (`NO_KEYS_CAME`): the round begun without the key goes on");
}

/// THE HISTORY STEP OF A WAKE-UP (FOUNDATION (f) — k68 e1: the keys round stalled and the asks sat unanswered): a
/// pending ask answered from what the node KEEPS — the list as last read whole, the asker's inbox key from its card —
/// with no keys round; an asker not on the kept list left pending until it is.
#[test]
fn the_wake_up_answers_a_pending_history_ask_from_what_the_node_keeps() {
    let mut w = world(&[], &[]);
    let c = person(0x74);
    let bag = contract_keys::code_hash(BAG);
    let mine = identity::inbox_address(&w.owner.did);
    let v = json!({ "kind": "history-ask", "space": hex(&SPACE), "from": c.id(), "below": 5, "at": 1 }).to_string();
    let item = craftworks_bag_contract::grind(&mine, &identity::seal_to(&identity::inbox_public(&w.owner.data), v.as_bytes(), [9; 32]));
    assert!(!crate::history_round::inbox(&mut w.h, &bag, &upkeep::id_of(&bag, &mine), &craftworks_bag_contract::encode(&mine, &[item])).is_empty(), "kept");
    w.h.set_secret(&[b"identity_keys/inbox/".as_slice(), &w.member[..], &SPACE[..]].concat(), &bincode::serialize(&vec![(c.id(), identity::inbox_public(&c.data))]).unwrap());
    assert!(crate::history_round::woke(&mut w.h, NOW).is_empty(), "C not on the kept list yet: pending");
    w.h.set_secret(&upkeep::roster_key(&w.member, &SPACE), &serde_json::to_vec(&vec![w.owner.id(), c.id()]).unwrap());
    let io = crate::history_round::woke(&mut w.h, NOW);
    assert!(matches!(io.as_slice(), [Io::Put { params, .. }] if params.as_slice() == identity::inbox_address(&c.did).as_slice()), "answered into C's inbox: {io:?}");
    assert!(crate::history_round::woke(&mut w.h, NOW).is_empty(), "once");
}

/// AN ASKER THE LIST AND THE WRITERS BAG DO NOT NAME — ITS LISTING READ FROM ITS COPY (G2c 3c/3d.7; 12-11 probes106
/// k92-react: B joined by a code, its listing in the writers bag pushed from fy at 15:59:26 reached fx's copy at
/// 16:04:21; A's node opened B's ask and its re-asks at w224–w228 and judged "listed 23x3CWQN" from the stale copy each
/// time — B placed at 16:07, past CROSS_DEVICE_MS). An ask names its asker's device (`w`); the answering node whose kept
/// list and bag both lack the asker wants V(bag, device) — once, a re-ask asks nothing more. CONTROLS: an asker the
/// kept list names, and an ask naming no device (an older build's), want nothing. The asking side: this node's own ask
/// names its device.
#[test]
fn an_unlisted_askers_device_is_read_from_its_writers_bag_copy() {
    let mut w = world(&[], &[]);
    let (c, d, e) = (person(0x77), person(0x78), person(0x79));
    let bag = contract_keys::code_hash(BAG);
    let mine = identity::inbox_address(&w.owner.did);
    let inbox_id = upkeep::id_of(&bag, &mine);
    let ask = |p: &Person, at: u64, dev: Option<[u8; 32]>| {
        let mut v = json!({ "kind": "history-ask", "space": hex(&SPACE), "from": p.id(), "below": 5, "at": at });
        if let Some(dev) = dev {
            v["w"] = hex(dev).into();
        }
        craftworks_bag_contract::grind(&mine, &identity::seal_to(&identity::inbox_public(&w.owner.data), v.to_string().as_bytes(), [p.did[0] ^ at as u8; 32]))
    };
    // (D on the list as kept here.)
    w.h.set_secret(&upkeep::roster_key(&w.member, &SPACE), &serde_json::to_vec(&vec![w.owner.id(), d.id()]).unwrap());
    let before = crate::versioned::wanted(&w.h);
    let st = craftworks_bag_contract::encode(&mine, &[ask(&c, 1, Some([0xC7; 32]))]);
    crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &st);
    assert_eq!(crate::versioned::wanted(&w.h), before + 1, "C's listing wanted from its copy V(bag, C's device): {:?}", w.said());
    let gets = crate::versioned::asks(&mut w.h);
    assert_eq!(gets.iter().filter(|io| matches!(io, Io::Get { subscribe: false, .. })).count(), 1, "…and asked: {gets:?}");
    // (A re-ask while it is wanted: nothing more.)
    let st = craftworks_bag_contract::encode(&mine, &[ask(&c, 1, Some([0xC7; 32])), ask(&c, 2, Some([0xC7; 32]))]);
    crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &st);
    assert_eq!(crate::versioned::wanted(&w.h), before + 1, "a re-ask wants it once");
    // CONTROLS: D (listed) and E's ask naming no device — nothing wanted.
    let st = craftworks_bag_contract::encode(&mine, &[ask(&d, 1, Some([0xD8; 32])), ask(&e, 1, None)]);
    crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &st);
    assert_eq!(crate::versioned::wanted(&w.h), before + 1, "control: a listed asker and a deviceless ask want nothing");
    // CONTROL: an ask naming a space this account is not in — nothing wanted.
    let v = json!({ "kind": "history-ask", "space": hex([0x5E; 32]), "from": e.id(), "below": 5, "at": 7, "w": hex([0xE9; 32]) }).to_string();
    let other = craftworks_bag_contract::grind(&mine, &identity::seal_to(&identity::inbox_public(&w.owner.data), v.as_bytes(), [0x5E; 32]));
    crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &craftworks_bag_contract::encode(&mine, &[other]));
    assert_eq!(crate::versioned::wanted(&w.h), before + 1, "control: a space not in the mandate wants nothing");
    // THE ASKING SIDE: this node's own ask (on the space's work list) names its device.
    let roster = std::collections::BTreeSet::new();
    let io = crate::history_round::ask(&mut w.h, &w.member, &SPACE, 9, &roster, &w.owner.id(), &[], NOW, "test");
    let list = crate::work::list_address(&SPACE);
    let put = io.iter().find_map(|x| match x { Io::Put { code: Code::Bag, params, state } if params.as_slice() == list.as_slice() => Some(state.clone()), _ => None }).expect("an ask on the space's work list");
    let l = crate::work::read(&list, &put, &crate::work::Keys::Space(&SPACE, &[]));
    let item = l.open.values().next().expect("an item");
    assert_eq!(item.target.split('|').nth(2), Some(hex(w.member).as_str()), "the ask names this node's device: {item:?}");
}

/// MANY JOINERS TO CLOSE ON A LIST (12-27, live v481, Wren's new device: over 60 background writes a minute into one
/// contract, 101 refused — not proven to be these): closed in ONE write; and none while entries there are sealed at an epoch not held here,
/// for their dones may be among them (a device whose history is still coming saw every item others had closed as open).
#[test]
fn many_joiners_are_closed_in_one_write_and_none_while_dones_are_unread() {
    let c = person(0x77);
    let mut w = bee_world(&[json!({ "act": "added", "did": c.id(), "at": 10 })], &c);
    c.publish_member_with(&mut w.net, &[], true);
    w.run();
    let list = crate::work::list_address(&SPACE);
    let epochs = identity::epochs_below(&w.h, &w.member, SPACE, u64::MAX);
    let admits: Vec<crate::work::Entry> = (0..161u8).map(|i| crate::work::Entry::Item(crate::history_round::admit_item(&c.id(), &[i; 32]))).collect();
    let dones: Vec<crate::work::Entry> = admits.iter().map(|e| if let crate::work::Entry::Item(i) = e { crate::work::Entry::Done { item: i.id(), result: *blake3::hash(i.target.as_bytes()).as_bytes(), gave: vec![] } } else { unreachable!() }).collect();
    let items = |es: &[crate::work::Entry], how: crate::work::Seal| match crate::work::post_all(&list, es, how) { Io::Put { state, .. } => craftworks_bag_contract::read(&list, &state).unwrap(), _ => unreachable!() };
    let open = items(&admits, crate::work::Seal::Open(&SPACE));
    let closed = items(&dones, crate::work::Seal::Epoch(9_999, &[0x99; 32]));
    let read = |its: Vec<Vec<u8>>| { let mut its = its; its.sort_by_key(|i| craftworks_bag_contract::hash(&list, i)); crate::work::read(&list, &craftworks_bag_contract::encode(&list, &its), &crate::work::Keys::Space(&SPACE, &epochs)) };
    let l = read([open.clone(), closed].concat());
    assert_eq!((l.open.len(), l.unopened.len()), (161, 161), "all look open here");
    let io = crate::history_round::work_listed(&mut w.h, &w.member, &SPACE, &l, true);
    let blind = io.len();
    let io = crate::history_round::work_listed(&mut w.h, &w.member, &SPACE, &read(open), true);
    assert_eq!((blind, io.len()), (0, 1));
}

/// A HISTORY ASK AND AN ADMIT ON THE SPACE's WORK LIST (FOUNDATION §3 "Work lists"): a member's node that reads the list
/// takes C's ask as an inbox's (pending), answers it on the list, sealed to C, and posts its DONE with it; the admit, C on the list kept
/// here, closed by a done. Another member's node reading that done drops the ask. NEGATIVE CONTROL: the same list
/// without the done — the other member keeps the ask.
#[test]
fn a_history_ask_on_the_work_list_is_answered_once_and_closed() {
    let c = person(0x77);
    let added = json!({ "act": "added", "did": c.id(), "at": 10 });
    let mut w = bee_world(&[added], &c);
    c.publish_member_with(&mut w.net, &[], true);
    let to_c = identity::inbox_address(&c.did);
    w.net.st.insert(id(BAG, &to_c), craftworks_bag_contract::encode(&to_c, &[]));
    w.run();
    assert!(upkeep::roster_kept(&w.h, &w.member, &SPACE).contains(&c.id()), "C listed: {:?}", w.said());
    let list = crate::work::list_address(&SPACE);
    let entries = |es: &[crate::work::Entry], seal: crate::work::Seal| -> Vec<Vec<u8>> {
        es.iter().map(|e| match crate::work::post(&list, e, seal) {
            Io::Put { state, .. } => craftworks_bag_contract::read(&list, &state).unwrap()[0].clone(),
            _ => unreachable!(),
        }).collect()
    };
    let ask = crate::history_round::ask_item(&c.id(), 5, Some(&[0xC7; 32]));
    let admit = crate::history_round::admit_item(&c.id(), &[0xC7; 32]);
    let open = entries(&[crate::work::Entry::Item(ask.clone()), crate::work::Entry::Item(admit.clone())], crate::work::Seal::Open(&SPACE));
    let epochs = identity::epochs_below(&w.h, &w.member, SPACE, u64::MAX);
    let state = craftworks_bag_contract::encode(&list, &open);
    let l = crate::work::read(&list, &state, &crate::work::Keys::Space(&SPACE, &epochs));
    assert_eq!(l.open.len(), 2);
    let io = crate::history_round::work_listed(&mut w.h, &w.member, &SPACE, &l, true);
    let dones = |io: &[Io]| -> Vec<[u8; 32]> {
        io.iter().filter_map(|x| match x {
            Io::Put { params, state, .. } if params.as_slice() == list.as_slice() => Some(crate::work::read(&list, state, &crate::work::Keys::Space(&SPACE, &epochs)).done.into_keys().collect::<Vec<_>>()),
            _ => None,
        }).flatten().collect()
    };
    assert_eq!(dones(&io), vec![admit.id()], "the admit closed: C on the list kept here");
    let io = crate::history_round::answer_pending(&mut w.h, NOW);
    let to_list = |io: &[Io]| -> Vec<Vec<u8>> {
        io.iter().filter_map(|x| match x {
            Io::Put { params, state, .. } if params.as_slice() == list.as_slice() => Some(crate::work::read(&list, state, &crate::work::Keys::Space(&SPACE, &[])).answers),
            _ => None,
        }).flatten().filter(|(_, to, _)| *to == c.id()).map(|(_, _, sealed)| sealed).collect()
    };
    let given = to_list(&io);
    assert_eq!((io.len(), given.len(), dones(&io)), (1, 1, vec![ask.id()]), "C answered on the list, the ask's item closed, one write: {io:?}");
    // (Only C opens it: this node, a member that reads the list, does not.)
    assert!(identity::inbox_open(&w.h, &w.member, &given)[0].is_none(), "sealed to C");
    // ASKED AGAIN, nothing having reached C: into its inbox (`owe` heals it there), once.
    let again = crate::history_round::ask_again_item(&c.id(), 5, Some(&[0xC7; 32]), 1);
    let l = crate::work::read(&list, &craftworks_bag_contract::encode(&list, &entries(&[crate::work::Entry::Item(again.clone())], crate::work::Seal::Open(&SPACE))), &crate::work::Keys::Space(&SPACE, &epochs));
    let into_c = |io: &[Io]| io.iter().filter(|x| matches!(x, Io::Put { params, .. } if params.as_slice() == to_c.as_slice())).count();
    let mut seen = Vec::new();
    for _ in 0..2 {
        crate::history_round::work_listed(&mut w.h, &w.member, &SPACE, &l, true);
        let io = crate::history_round::answer_pending(&mut w.h, NOW);
        seen.push((into_c(&io), to_list(&io).len(), dones(&io)));
    }
    assert_eq!(seen, vec![(1, 0, vec![again.id()]), (0, 0, vec![])], "a re-ask unheard: into the inbox, once");
    // ANOTHER MEMBER's NODE reads the list with that done: the ask dropped. CONTROL: without it, kept.
    let other = |with_done: bool| {
        let mut x = bee_world(&[json!({ "act": "added", "did": c.id(), "at": 10 })], &c);
        c.publish_member_with(&mut x.net, &[], true);
        x.run();
        let mut items = open.clone();
        if with_done {
            let (e, s) = epochs[epochs.len() - 1];
            items.extend(entries(&[crate::work::Entry::Done { item: ask.id(), result: [1; 32], gave: Vec::new() }], crate::work::Seal::Epoch(e, &s)));
        }
        let l = crate::work::read(&list, &craftworks_bag_contract::encode(&list, &items), &crate::work::Keys::Space(&SPACE, &epochs));
        crate::history_round::work_listed(&mut x.h, &x.member, &SPACE, &l, true);
        to_list(&crate::history_round::answer_pending(&mut x.h, NOW)).len()
    };
    let (dropped, kept) = (other(true), other(false));
    eprintln!("WORK LIST ASK: answered here 1; another member with the done answers {dropped}; CONTROL without it {kept}");
    assert_eq!((dropped, kept), (0, 1));
}

/// AN ASK ANSWERED BY THE ROUND THAT LISTS ITS ASKER (FOUNDATION "Members and keys" (f) — 11-27, k68-erase on fx, 5 of 5
/// failures: the wake-up's history step ran BEFORE the round that admitted newcomer C, so C's answer waited for the
/// next wake-up — skipped by freenet, the admitting round having spent the duty budget). C's ask pending, C not on the
/// list kept yet: the wake-up's step answers nothing; the round whose read lists C answers C IN ITS OWN RUN (a PUT into
/// C's inbox among what that run asks), once. CONTROLS: D, asking and not listed, is not answered; an asker the list
/// held before (C again, a re-ask) is left to the wake-up's step — the round answers only whom it lists first.
#[test]
fn the_round_that_lists_an_asker_answers_its_history_ask() {
    let c = person(0x75);
    let d = person(0x76);
    let added = json!({ "act": "added", "did": c.id(), "at": 10 });
    let mut w = bee_world(&[added], &c);
    c.publish_member_with(&mut w.net, &[], true);
    d.publish(&mut w.net, &[]);
    let bag = contract_keys::code_hash(BAG);
    let mine = identity::inbox_address(&w.owner.did);
    let owner_inbox = identity::inbox_public(&w.owner.data);
    let ask = |p: &Person, at: u64| {
        let v = json!({ "kind": "history-ask", "space": hex(&SPACE), "from": p.id(), "below": 5, "at": at }).to_string();
        craftworks_bag_contract::grind(&mine, &identity::seal_to(&owner_inbox, v.as_bytes(), [p.did[0] ^ at as u8; 32]))
    };
    let inbox_id = upkeep::id_of(&bag, &mine);
    let state = craftworks_bag_contract::encode(&mine, &[ask(&c, 1), ask(&d, 1)]);
    crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &state);
    // THE WAKE-UP's HISTORY STEP first (`node::wakeup`'s order): C not on the kept list yet — nothing.
    assert!(crate::history_round::woke(&mut w.h, NOW).is_empty(), "control: C not listed yet, the step answers nothing");
    let to_c = identity::inbox_address(&c.did);
    let to_d = identity::inbox_address(&d.did);
    // (C's inbox there, as an account's is once made — empty.)
    w.net.st.insert(id(BAG, &to_c), craftworks_bag_contract::encode(&to_c, &[]));
    let puts_to = |asked: &[Io], to: &[u8; 32]| asked.iter().filter(|io| matches!(io, Io::Put { code: Code::Bag, params, .. } if params.as_slice() == to.as_slice())).count();
    // THE ROUND that reads the list whole, listing C: C answered in this run — its write into C's inbox, read first by the
    // door (`hold_first`: a bag not held here), let go by the door's next call as the delegate's next event does.
    let mut asked = w.run();
    let released = crate::door::pump(&mut w.h, Vec::new(), &mut |_, _, _| Vec::new());
    for io in &released {
        w.net.answer(io);
    }
    asked.extend(released);
    assert!(upkeep::roster_kept(&w.h, &w.member, &SPACE).contains(&c.id()), "the round lists C: {:?}", w.said());
    assert_eq!(puts_to(&asked, &to_c), 1, "C answered by the round that lists it, in its own run: {:?}", w.said());
    assert_eq!(puts_to(&asked, &to_d), 0, "control: D, not listed, not answered");
    let items = w.net.bag_items(to_c);
    let opened = identity::open_with(&identity::inbox_seed(&c.data), items.last().expect("an item in C's inbox")).expect("sealed to C");
    assert_eq!(serde_json::from_slice::<serde_json::Value>(&opened).unwrap()["kind"], "history");
    assert!(crate::history_round::woke(&mut w.h, NOW).is_empty(), "answered once: the next step has nothing for C");
    // (CONTROL: C listed before — its re-ask is the wake-up step's, never a round's: a round run again answers nothing.)
    let again = craftworks_bag_contract::encode(&mine, &[ask(&c, 2)]);
    crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &again);
    let n = w.said().len();
    upkeep::mark(&mut w.h, vec![(w.member, SPACE)]);
    let mut asked = w.run();
    asked.extend(crate::door::pump(&mut w.h, Vec::new(), &mut |_, _, _| Vec::new()));
    assert!(w.said().len() > n, "control: the round ran again: {:?}", w.said());
    assert_eq!(puts_to(&asked, &to_c), 0, "control: an asker listed before is not the round's to answer: {:?}", w.said());
    // (…nor the step's: its bound answered here — each asker's ask once, owner 12-22.)
    let io = crate::history_round::woke(&mut w.h, NOW);
    assert!(io.iter().all(|x| !matches!(x, Io::Put { params, .. } if params.as_slice() == to_c.as_slice())), "…nor the step's: {io:?}");
}

/// fx 10-17: A CARD FLUSHED into blocks still names its member to the node — B added. (Before: the node read such a
/// card as having none, refused the owner's own placement and changed nothing.)
#[test]
fn k5_a_card_kept_in_blocks_is_read_whole() {
    let b = person(0x54);
    let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
    b.publish_member_flushed(&mut w.net, &[]);
    let cred = identity::credential(&w.owner.did, &w.member, &w.owner.mls_pub, &craftworks_account::owner_seed(&w.owner.entropy).unwrap());
    w.owner.publish_member_flushed(&mut w.net, &[cred]);
    let before = owner_ops(&w).len();
    w.run();
    assert_eq!(owner_ops(&w).len(), before + 2, "B added from cards kept in blocks: {:?}", w.said());
    assert!(merged(&b, &owner_ops(&w)).placed());
}

/// k87-three on 81eec94 (v465 chain, 11-29): A CARD WHOSE TREE IS DEEPER THAN ONE LEVEL is read whole — every level of
/// blocks fetched, each named by the one above (`data::Open::opened` asks one level at a time). Before, the reader fetched
/// ONE level and took a second `Need` for a card that does not read: fy's node read its own account's card (flushed at
/// seq 25, its root naming inner blocks) "its tree's blocks missing — still needs 1 block(s) after 1 fetched" 117 times,
/// the space's list SHORT every round, no generation marked, and fy's new space's writes waited past the probe's 120 s.
/// CONTROL: the same card one level deep (`publish_member_flushed`) reads before and after.
#[test]
fn k5_a_card_kept_in_a_deep_tree_is_read_whole() {
    let b = person(0x54);
    let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
    let depth = b.publish_member_flushed_deep(&mut w.net, &[], false, 6, 30);
    assert!(depth >= 2, "control: the card's tree is past one level ({depth})");
    let cred = identity::credential(&w.owner.did, &w.member, &w.owner.mls_pub, &craftworks_account::owner_seed(&w.owner.entropy).unwrap());
    let own = w.owner.publish_member_flushed_deep(&mut w.net, &[cred], false, 6, 30);
    assert!(own >= 2, "control: the owner's card's tree is past one level ({own})");
    let before = owner_ops(&w).len();
    for _ in 0..4 {
        w.run();
    }
    let said = w.said();
    assert!(!said.iter().any(|s| s.contains("still needs")), "no card left unread for its tree's depth: {said:?}");
    assert_eq!(owner_ops(&w).len(), before + 2, "B added from cards kept in deep trees: {said:?}");
    assert!(merged(&b, &owner_ops(&w)).placed());
}

/// fx 10-18: a space whose list names many accounts with NO card (gone; never made) — a round asks for at most
/// CARDS_A_ROUND of their cards, the next for the rest. (Before: every round re-read everyone the list ever named — past
/// the node's per-round cap, the delegate out of time on the live network.) A round runs on a CHANGE (FOUNDATION §3
/// R7), and each such round asks again within the cap — no clock holds "none there" (11-01).
#[test]
fn k5_cards_a_round_are_bounded() {
    let b = person(0x55);
    let gone: Vec<Person> = (0..20u8).map(|i| person(0x70 + i)).collect();
    let mut acts = vec![json!({ "act": "added", "did": b.id(), "at": 10 })];
    acts.extend(gone.iter().map(|p| json!({ "act": "added", "did": p.id(), "at": 11 })));
    let mut w = bee_world(&acts, &b);
    let logs_of = |asked: &[Io]| asked.iter().filter(|x| matches!(x, Io::Get { id: g, .. } if gone.iter().any(|p| *g == id(IDLOG, &p.did)))).count();
    for n in 1..=4 {
        let r = w.run();
        assert!(logs_of(&r) <= crate::upkeep::keys_round::CARDS_A_ROUND, "round {n} asked {} key logs of the gone", logs_of(&r));
    }
    assert!(merged(&b, &owner_ops(&w)).placed(), "B, who has a card, added meanwhile: {:?}", w.said());
}

/// 10-18, live: A BEEKEM SPACE whose key operations read EMPTY (its feeds not found from this node) is never taken for
/// an MLS space — the round says its operations did not read, and does not go to the MLS catch-up (a node's round
/// there waited on epoch 149's log, which nobody writes, and stalled 33 times). Control — a space with no generation
/// held (MLS) and the same empty read: the MLS path, nothing said of BeeKEM.
#[test]
fn k5_a_beekem_space_whose_operations_read_empty_is_not_caught_up_as_mls() {
    let b = person(0x55);
    let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
    w.run();
    let (n, _) = merged(&w.owner, &owner_ops(&w)).current_now().expect("a single head");
    assert!(n >= groups::FIRST_GENERATION, "the node holds a generation ({n})");
    // The owner device's `pub-keyops` not found from this node.
    let name = table::table_name(&SPACE, "pub-keyops");
    let mut o = data::Open::new(TAIL, &w.member, &name);
    o.public = true;
    assert!(w.net.st.remove(&o.id_bytes()).is_some(), "the feed was there");
    w.run();
    let said = w.said();
    assert!(said.iter().any(|s| s.starts_with("keys-ops-unread: ") && s.contains("read empty though it holds a BeeKEM generation")), "said: {said:?}");

    // CONTROL: no generation held (an MLS space), the same empty read — the MLS path, nothing said of BeeKEM.
    let mut c = world(&[], &[]);
    c.run();
    let said = c.said();
    assert!(!said.iter().any(|s| s.contains("BeeKEM generation")), "said: {said:?}");
}



/// Every round of the node's (upkeep's, the re-key's, the reads') is STUCK by one rule (`upkeep::stuck`): not moved for
/// `STUCK` wake-ups, or for `STUCK_MS` of the node's time even when no wake-up came.
#[test]
fn one_stuck_rule_by_wakeups_or_time() {
    use craftworks_identity::{Host, UPKEEP_CLOCK, UPKEEP_WAKEUPS};
    let mut h = crate::testhost::Map(Default::default());
    let clock = |h: &mut crate::testhost::Map, secs: u64, at: u64| h.set_secret(UPKEEP_CLOCK, &[secs.to_le_bytes(), at.to_le_bytes()].concat());
    clock(&mut h, 1000, 10);
    h.set_secret(UPKEEP_WAKEUPS, &10u64.to_le_bytes());
    let (w, ms) = (10, craftworks_identity::upkeep_now_ms(&h));
    assert!(!crate::upkeep::stuck(&h, w, ms, &|_| false), "just moved");
    h.set_secret(UPKEEP_WAKEUPS, &(10 + crate::upkeep::STUCK - 1).to_le_bytes());
    clock(&mut h, 1000, 10 + crate::upkeep::STUCK - 1);
    assert!(!crate::upkeep::stuck(&h, w, ms, &|_| false), "one wake-up short, no time passed");
    h.set_secret(UPKEEP_WAKEUPS, &(10 + crate::upkeep::STUCK).to_le_bytes());
    clock(&mut h, 1000, 10 + crate::upkeep::STUCK);
    assert!(crate::upkeep::stuck(&h, w, ms, &|_| false), "STUCK wake-ups");
    h.set_secret(UPKEEP_WAKEUPS, &10u64.to_le_bytes());
    clock(&mut h, 1000 + 3 * 60, 10);
    assert!(crate::upkeep::stuck(&h, w, ms, &|_| false), "three minutes with no wake-up");
}


/// K5, a key operation STORED AS A FILE (a page stores a large one so: a row holds 64 KB): the node READS it
/// (`file_io::FileRead`) and merges it — here the owner's first, so without it the node is in no tree. B listed:
/// added. Control — the file's pieces gone: the node says the file did not read, and adds nobody.
#[test]
fn k5_a_key_operation_stored_as_a_file_is_read_and_merged() {
    let b = person(0x55);
    let acts = [json!({ "act": "added", "did": b.id(), "at": 10 })];
    let mut w = bee_world_with(&acts, &b, true);
    w.run();
    let said = w.said();
    assert!(said.iter().any(|s| s.starts_with("keys-reconciled: ") && s.contains("1 added")), "said: {said:?}");
    assert!(merged(&b, &owner_ops(&w)).placed(), "B placed: {said:?}");

    let mut c = bee_world_with(&acts, &b, true);
    c.net.st.retain(|_, st| !(st.len() > 33 && st[0] == 2 && st[1..33] == [0u8; 32]));
    c.run();
    let said = c.said();
    assert!(said.iter().any(|s| s.starts_with("keys-ops-unread: ") && s.contains("did not read")), "said: {said:?}");
    assert!(!said.iter().any(|s| s.contains("1 added")), "nobody added: {said:?}");
}

/// K5, a LARGE key operation made by the node (here every one, by the test's switch): STORED AS A FILE
/// (`file_io::FileWrite`, as a page's put), its row naming it, the file listed in the space's `files` table — and the
/// next round reads it back (in step, nothing written). On a network where a contract made here does not reach the
/// others (`upkeep::creates`; freenet ≤ 0.2.141): the change is left to a page, and no generation of it kept.
#[test]
fn k5_a_large_operation_is_stored_as_a_file_and_read_back() {
    let b = person(0x55);
    let acts = [json!({ "act": "added", "did": b.id(), "at": 10 })];
    crate::upkeep::ALL_AS_FILES.with(|f| f.set(true));
    // Where nothing made here reaches the others (freenet ≤ 0.2.141): left to a page, nothing kept.
    crate::upkeep::CREATES.with(|f| f.set(false));
    let mut c = bee_world(&acts, &b);
    let before = identity::kept_epochs(&c.h, &c.member, &Some(SPACE)).len();
    c.run();
    let said = c.said();
    assert!(said.iter().any(|s| s.starts_with("keys-wait: ") && s.contains("too large for a row")), "said: {said:?}");
    assert_eq!(identity::kept_epochs(&c.h, &c.member, &Some(SPACE)).len(), before, "no generation of it kept");
    assert!(!merged(&b, &owner_ops(&c)).placed(), "B not added here");
    // Where it does reach them.
    crate::upkeep::CREATES.with(|f| f.set(true));
    let mut w = bee_world(&acts, &b);
    w.run();
    crate::upkeep::ALL_AS_FILES.with(|f| f.set(false));
    let said = w.said();
    assert!(said.iter().any(|s| s.starts_with("keys-reconciled: ") && s.contains("stored as files")), "said: {said:?}");
    // B, reading every row (a file read back by the test's own reader), is placed.
    assert!(merged(&b, &owner_ops(&w)).placed(), "B placed: {said:?}");
    // Listed in the space's `files` table, as a page's put lists it.
    let name = table::table_name(&SPACE, "files");
    let label = identity::blind_name(&identity::space_table_key(&SPACE, &name), &name);
    let mut o = data::Open::new(TAIL, &w.member, &label);
    o.set_table_key(identity::space_table_key(&SPACE, &name));
    assert!(w.net.st.contains_key(&o.id_bytes()), "its files feed written: {:?}", w.said());
    // The next round: read back, in step.
    w.run();
    let said = w.said();
    crate::upkeep::CREATES.with(|f| f.set(crate::upkeep::NEW_CONTRACTS_REACH_THE_NETWORK));
    assert!(said.iter().any(|s| s.starts_with("keys-in-step: ")), "said: {said:?}");
}

/// A WRITE INTO A BAG NOT HELD HERE READS IT FIRST (FOUNDATION §3 R7 — a delegate's PUT is by design a local upsert and a
/// broadcast, freenet `contract.rs:1758`: into a contract its node did not hold it made a new local copy, which the bag's
/// holders never heard of — row 39 at DEBUG, 0.2.146). The write is held back and the bag read (followed); an ABSENT answer writes nothing (a bag is made
/// by its owner); the HELD answer sends the write — into the real copy. A bag held already: the write goes at once.
#[test]
fn a_write_into_a_bag_not_held_here_reads_it_first_and_never_makes_it() {
    let mut w = world(&[], &[]);
    let bag = contract_keys::code_hash(BAG);
    let address = [0x42u8; 32];
    let id = upkeep::id_of(&bag, &address);
    let put = Io::Put { code: upkeep::Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, b"an item")]) };
    let none = &mut |_: &mut crate::testhost::Map, _: [u8; 32], _: Option<Vec<u8>>| Vec::<Io>::new();
    let out = crate::door::pump(&mut w.h, vec![put.clone()], none);
    assert_eq!(out, vec![Io::Get { id, subscribe: true }], "read first — no PUT into a bag not held: {out:?}");
    // (Read NOT THERE: nothing written.)
    assert!(crate::door::got(&mut w.h, &id, None));
    let out = crate::door::pump(&mut w.h, vec![], none);
    assert!(!out.iter().any(|x| matches!(x, Io::Put { .. })), "absent: never written (a bag is its owner's to make): {out:?}");
    // (Read again, and HELD: the write goes now.)
    crate::door::got(&mut w.h, &id, Some(&craftworks_bag_contract::encode(&address, &[])));
    let out = crate::door::pump(&mut w.h, vec![], none);
    assert_eq!(out, vec![put.clone()], "held: the write sent, into the real copy");
    assert!(crate::door::pump(&mut w.h, vec![], none).is_empty(), "sent once");
    // (A bag held already: the write at once.)
    let again = Io::Put { code: upkeep::Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, b"another")]) };
    assert_eq!(crate::door::pump(&mut w.h, vec![again.clone()], none), vec![again], "held: straight through");
}

/// A HELD-BACK WRITE's READ GOES FIRST (`door::metered`, `door/puts`): the read a decided write into a bag waits on is
/// sent ahead of every other read — queued or the run's own. 12-23, k68 in chain 108 on 680e8fb, fx: C's history answer
/// held back for its inbox's read at w134, the read pushed behind each later run's own reads ("4 network operation(s)
/// this run, 8 queued") until 00:36:34 — C held the keys 2 s past the probe's window. Here, at freenet's 4 a run: a run
/// of 6 reads (2 queued), then the write held back in a run of 4 more, then runs of 4 fresh reads each.
/// CONTROL (`NO_PUT_READ_FIRST`): its read waits behind the queued and the run's own.
#[test]
fn a_held_back_writes_read_goes_ahead_of_every_other_read() {
    let run = |off: bool| {
        let mut w = world(&[], &[]);
        let bag = contract_keys::code_hash(BAG);
        let address = [0x43u8; 32];
        let id = upkeep::id_of(&bag, &address);
        let put = Io::Put { code: upkeep::Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, b"an answer")]) };
        let none = &mut |_: &mut crate::testhost::Map, _: [u8; 32], _: Option<Vec<u8>>| Vec::<Io>::new();
        let reads = |k: u8, n: u8| (0..n).map(|i| Io::Get { id: [k ^ 0x80, i, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7], subscribe: false }).collect::<Vec<_>>();
        crate::door::NO_PUT_READ_FIRST.with(|f| f.set(off));
        let held = crate::door::pump(&mut w.h, vec![put], none);
        assert_eq!(held, vec![Io::Get { id, subscribe: true }], "held back: its bag read first");
        let mut sent_at = None;
        for k in 0..5u8 {
            let mut out = reads(k + 1, if k == 0 { 6 } else { 4 });
            if k == 1 {
                out.extend(held.clone());
            }
            let sent = crate::door::metered(&mut w.h, out);
            assert!(sent.len() <= crate::door::MAX_OPS_PER_RUN, "freenet's limit kept: {sent:?}");
            if sent_at.is_none() && sent.iter().any(|x| matches!(x, Io::Get { id: x, .. } if *x == id)) {
                sent_at = Some(k);
            }
        }
        crate::door::NO_PUT_READ_FIRST.with(|f| f.set(false));
        sent_at
    };
    let (ours, control) = (run(false), run(true));
    eprintln!("the held-back write's read sent at run {ours:?} (control: {control:?})");
    assert_eq!(ours, Some(1), "the write's read sent in the run that holds it back, ahead of the queued and the run's own");
    assert!(control.is_none_or(|k| k > 1), "control: queued behind the reads before it: {control:?}");
}

/// THE KEYS ROUND MERGES ONLY WHAT ITS SAVED TREE DOES NOT HOLD (FOUNDATION §3 R7 — 11-04, k68: every pass merged every
/// operation of a space from an empty tree, each signature verified again — most of a wake-up's 200–800 ms): the tree
/// merged once is saved (`keep_tree`); the next pass, given those operations and ONE new, merges exactly that one.
#[test]
fn a_second_pass_merges_only_the_new_operation() {
    let w = world(&[], &[]);
    let mut h = w.h;
    let seed = identity::upkeep_space_member(&h, &w.member).expect("the member's seed");
    let me = groups::Account::of(&seed);
    let (mid, leaf) = (me.id.0.to_bytes(), me.leaf_key().to_bytes());
    let did = w.owner.id();
    let (mut maker, first) = groups::Group::create(&SPACE, groups::Account::of(&seed)).unwrap();
    let second = maker.rotate_seeded([9; 32]).unwrap();
    let check = groups::ListCheck { by_member: [(mid, did.clone())].into(), leaves: [(mid, leaf)].into(), listed: vec![did.clone()], owner: did.clone(), ..groups::ListCheck::default() };
    let (mut g, saved) = crate::upkeep::keys_round::tree_for(&h, &w.member, &SPACE, &seed);
    assert!(!saved, "nothing saved yet");
    let m = g.merge_all(&[first.clone()], &check);
    assert_eq!((m.fresh, m.waiting, m.refused.len()), (1, 0, 0), "the first pass merges the one operation: {m:?}");
    crate::upkeep::keys_round::keep_tree(&mut h, &w.member, &SPACE, &g);
    let (mut g, saved) = crate::upkeep::keys_round::tree_for(&h, &w.member, &SPACE, &seed);
    assert!(saved, "the tree kept");
    let m = g.merge_all(&[first, second], &check);
    assert_eq!((m.fresh, m.waiting), (1, 0), "the second pass merges exactly the new one: {m:?}");
}

/// A ROUND RUNS ON A CHANGE TO ITS OWN INPUTS (FOUNDATION §3 R7 — 11-04, k68: one push marked the whole node and every
/// wake-up re-ran every space): a pass keeps what each space's reading took in; a push of one of those marks THAT space,
/// and the next pass runs it alone; a push of a contract no round read marks the node — a whole pass.
#[test]
fn a_push_marks_only_the_spaces_that_read_it() {
    let b = person(0x57);
    let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
    let _ = w.run_at(NOW);
    let ins = upkeep::inputs_of(&w.h, &w.member, &SPACE);
    assert!(!ins.is_empty(), "the pass kept what the space's reading took in");
    let passes = |h: &crate::testhost::Map| identity::upkeep_trace_lines(h).into_iter().filter(|l| l.contains(" pass: ")).collect::<Vec<_>>();
    let before = passes(&w.h).len();
    // (A push of one of its inputs: the space marked — not the node.)
    assert!(upkeep::notified_by(&mut w.h, &ins[0]).is_empty(), "marked, never run in the push");
    let wk = u64::from_le_bytes(w.h.get_secret(identity::UPKEEP_WAKEUPS).unwrap().try_into().unwrap());
    w.h.set_secret(identity::UPKEEP_WAKEUPS, &(wk + 1).to_le_bytes());
    let _ = upkeep::woke(&mut w.h, NOW);
    let p = passes(&w.h);
    assert_eq!(p.len(), before + 1, "a pass began: {p:?}");
    assert!(p.last().unwrap().contains("1 space(s) marked"), "only the marked space: {:?}", p.last());
    // (A push of a contract no round read, every space's round run here: nothing marked — no pass.)
    upkeep::keep_round_none_for_tests(&mut w.h);
    let n = passes(&w.h).len();
    assert!(upkeep::notified_by(&mut w.h, &[0xAB; 32]).is_empty());
    w.h.set_secret(identity::UPKEEP_WAKEUPS, &(wk + 2).to_le_bytes());
    let _ = upkeep::woke(&mut w.h, NOW);
    assert_eq!(passes(&w.h).len(), n, "no pass: {:?}", passes(&w.h).last());
}

/// A STANDING WAIT's SPACE IS JUDGED AGAIN ON ITS TURN, NOT EVERY WAKE-UP (`upkeep::stand`, `versioned::STAND_EVERY` —
/// 12-11, fy on 86237ec: two spaces whose account's add was refused for good stood every pass, each re-run every
/// wake-up from unchanged copies; the candidate's delegate spent its duty budget at rest and freenet skipped 1–6 of its
/// wake-ups in k68, k92 and the three-hop gate). The space's round ran here and ended standing: the wake-ups after it
/// begin no pass until its turn, `STAND_EVERY` wake-ups on, which runs that space alone; a push of what it read begins
/// it at once. NEGATIVE CONTROL (`STAND_EVERY_WAKE`, 86237ec's rule): a pass at the very next wake-up.
#[test]
fn a_standing_space_is_judged_again_on_its_turn_not_every_wake_up() {
    let run = |every_wake: bool| {
        upkeep::STAND_EVERY_WAKE.with(|f| f.set(every_wake));
        let b = person(0x57);
        let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
        let _ = w.run_at(NOW);
        upkeep::keep_round_none_for_tests(&mut w.h);
        let passes = |h: &crate::testhost::Map| identity::upkeep_trace_lines(h).into_iter().filter(|l| l.contains(" pass: ")).collect::<Vec<_>>();
        let wk = u64::from_le_bytes(w.h.get_secret(identity::UPKEEP_WAKEUPS).unwrap().try_into().unwrap());
        // (The round ended STANDING, as `versioned::next` ends one: not placed in, or not listed on, a space its mandate
        // names.)
        upkeep::stand(&mut w.h, &w.member, &SPACE);
        let mut ran_at = Vec::new();
        for k in 1..=crate::versioned::STAND_EVERY + 1 {
            let n = passes(&w.h).len();
            w.h.set_secret(identity::UPKEEP_WAKEUPS, &(wk + k).to_le_bytes());
            let _ = upkeep::woke(&mut w.h, NOW);
            upkeep::keep_round_none_for_tests(&mut w.h);
            if passes(&w.h).len() > n {
                assert!(passes(&w.h).last().unwrap().contains("— 1 space(s) marked"), "that space alone: {:?}", passes(&w.h).last());
                ran_at.push(k);
            }
        }
        // (A push of what it read, while it waits for its turn: begun at once.)
        upkeep::stand(&mut w.h, &w.member, &SPACE);
        let ins = upkeep::inputs_of(&w.h, &w.member, &SPACE);
        assert!(upkeep::notified_by(&mut w.h, &ins[0]).is_empty());
        let n = passes(&w.h).len();
        w.h.set_secret(identity::UPKEEP_WAKEUPS, &(wk + crate::versioned::STAND_EVERY + 2).to_le_bytes());
        let _ = upkeep::woke(&mut w.h, NOW);
        let pushed = passes(&w.h).len() > n;
        upkeep::STAND_EVERY_WAKE.with(|f| f.set(false));
        (ran_at, pushed)
    };
    let (ran_at, pushed) = run(false);
    assert_eq!(ran_at, vec![crate::versioned::STAND_EVERY], "judged again on its turn alone, never at the wake-ups before it");
    assert!(pushed, "a push of what it read begins it at once");
    let (ran_at, _) = run(true);
    assert_eq!(ran_at, vec![1], "negative control (86237ec): judged again at the very next wake-up");
}

/// AN ACCOUNT WHOSE INPUTS DID NOT CHANGE IS NOT IN THE PASS (FOUNDATION §3 R7 — 11-04, k68 on fx: nine accounts with no
/// page open, every new account's contracts marked the whole node, each old member's every space ran 2–3 times a
/// wake-up and the duty budget skipped the wake-ups that mattered). N idle members, each space's round run here (its
/// inputs kept); one member's input changes, and a contract nobody read changes: the pass covers that one space alone —
/// the follower's and the files round's.
#[test]
fn n_idle_members_and_one_changed_the_pass_covers_only_the_changed() {
    let b = person(0x57);
    let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
    let _ = w.run_at(NOW);
    // Six idle members, each with a server space whose rounds ran (their inputs kept), none of them changed.
    for i in 0..6u8 {
        let m = [0x70 + i; 32];
        let sp = [0x90 + i; 32];
        let md = Mandate { space: sp, name: format!("idle {i}"), kind: "server".into(), owner: format!("did:craftec:idle{i}"), nonce: None, channel: "ch".into(), epoch: 0, state: Vec::new(), group: None };
        assert!(identity::upkeep_set_mandate(&mut w.h, &m, &format!("did:craftec:idle{i}"), &[md]));
        upkeep::keep_inputs_for_tests(&mut w.h, &m, &sp, &[[0x30 + i; 32]]);
        crate::rekey_round::keep_inputs_for_tests(&mut w.h, &m, &sp, &[[0x30 + i; 32]]);
    }
    let ins = upkeep::inputs_of(&w.h, &w.member, &SPACE);
    assert!(!ins.is_empty(), "the changed member's space ran: its inputs kept");
    crate::rekey_round::keep_inputs_for_tests(&mut w.h, &w.member, &SPACE, &ins);
    upkeep::keep_round_none_for_tests(&mut w.h);
    let passes = |h: &crate::testhost::Map| identity::upkeep_trace_lines(h).into_iter().filter(|l| l.contains(" pass: ")).collect::<Vec<_>>();
    // A contract no round read changes, then one of the member's inputs.
    for id in [[0xAB; 32], ins[0]] {
        assert!(upkeep::notified_by(&mut w.h, &id).is_empty());
        crate::rekey_round::notified_by(&mut w.h, &id);
    }
    assert_eq!(crate::rekey_round::marked_for_tests(&w.h), vec![(w.member, SPACE)], "the files round: the changed space alone");
    let wk = u64::from_le_bytes(w.h.get_secret(identity::UPKEEP_WAKEUPS).unwrap().try_into().unwrap());
    w.h.set_secret(identity::UPKEEP_WAKEUPS, &(wk + 1).to_le_bytes());
    let _ = upkeep::woke(&mut w.h, NOW);
    let p = passes(&w.h);
    assert!(p.last().unwrap().contains("7 member(s)") && p.last().unwrap().contains("— 1 space(s) marked"), "the follower: the changed space alone: {:?}", p.last());
}

/// A REMOVAL's CLEAN TREE RE-KEYS THAT SPACE ALONE (R7 — 11-04, v457's chain on fx: each removal's clean tree began a
/// WHOLE files pass, 28 spaces read in one wake-up, and the duty budget skipped the next five while a newcomer's history
/// asks waited). N idle members, each space's files read here before; one member's tree moves: the files round runs that
/// space only.
#[test]
fn a_removals_clean_tree_rekeys_only_its_space() {
    let b = person(0x57);
    let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
    let _ = w.run_at(NOW);
    for i in 0..6u8 {
        let m = [0x70 + i; 32];
        let sp = [0x90 + i; 32];
        let md = Mandate { space: sp, name: format!("idle {i}"), kind: "server".into(), owner: format!("did:craftec:idle{i}"), nonce: None, channel: "ch".into(), epoch: 0, state: Vec::new(), group: None };
        assert!(identity::upkeep_set_mandate(&mut w.h, &m, &format!("did:craftec:idle{i}"), &[md]));
        crate::rekey_round::keep_inputs_for_tests(&mut w.h, &m, &sp, &[[0x30 + i; 32]]);
    }
    crate::rekey_round::keep_inputs_for_tests(&mut w.h, &w.member, &SPACE, &[[0x2F; 32]]);
    // The files round ran here before (its first pass), nothing marked since.
    let _ = crate::rekey_round::woke(&mut w.h);
    upkeep::keep_round_none_for_tests(&mut w.h);
    crate::rekey_round::drop_round_for_tests(&mut w.h);
    // The member's tree moved (a removal's key change), clean: that space's re-key now.
    crate::rekey_round::clean_now(&mut w.h, &w.member, &SPACE, true);
    let _ = crate::rekey_round::run_now(&mut w.h);
    assert_eq!(crate::rekey_round::only_for_tests(&w.h), Some(vec![(w.member, SPACE)]), "the files pass covers the moved space alone");
}

/// A ROUND WAITING ON THE NETWORK GIVES WAY (FOUNDATION §3 R7 — row 39, fx 11-03: a round waiting on one lookup held the
/// follower's pass 3 wake-ups and the next space never got its turn): not moved since the last wake-up, its space goes
/// to the pass's end and the pass goes on now (here the only space: begun again — its asks out); ONCE a pass — waiting
/// again, it is left, and dropped as stuck after `STUCK` wake-ups as before.
#[test]
fn a_round_waiting_on_the_network_gives_way_once_a_pass() {
    use craftworks_identity::Host;
    let b = person(0x56);
    let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
    let todo = upkeep::woke(&mut w.h, NOW);
    assert!(!todo.is_empty(), "the pass begins");
    // (Its first answer never comes: the round waits on the network.)
    assert!(w.h.get_secret(upkeep::ROUND).is_some_and(|r| !r.is_empty()), "a round waiting");
    let w0 = u64::from_le_bytes(w.h.get_secret(identity::UPKEEP_WAKEUPS).unwrap().try_into().unwrap());
    let gave = |h: &crate::testhost::Map| identity::upkeep_trace_lines(h).iter().filter(|l| l.contains(" gave way [")).count();
    w.h.set_secret(identity::UPKEEP_WAKEUPS, &(w0 + 1).to_le_bytes());
    let io = upkeep::woke(&mut w.h, NOW);
    assert_eq!(gave(&w.h), 1, "gave way: {:?}", identity::upkeep_trace_lines(&w.h));
    assert!(!io.is_empty(), "the pass went on at once (its next space — here the same one, begun again)");
    w.h.set_secret(identity::UPKEEP_WAKEUPS, &(w0 + 2).to_le_bytes());
    assert!(upkeep::woke(&mut w.h, NOW).is_empty(), "waiting again: left — once a pass");
    assert_eq!(gave(&w.h), 1, "gave way once");
    w.h.set_secret(identity::UPKEEP_WAKEUPS, &(w0 + 1 + crate::upkeep::STUCK).to_le_bytes());
    let _ = upkeep::woke(&mut w.h, NOW);
    assert!(w.said().iter().any(|s| s.starts_with("stalled: ")), "then dropped as stuck: {:?}", w.said());
}

/// THE ROUNDS' MODEL TEST (FOUNDATION "The node's rounds": R2, R3) — over the real follow round (and the files round
/// beside it: every answer reaches both), the node's clock a second on at every event: before EVERY answer, a STRAY of
/// every kind (a Got, a Put ok and refused, an Updated ok and refused — of a contract no step asked for); then, seeded,
/// the answer delivered or never coming. R2: a stray changes no round — not its step, not its moved time. R3: a round
/// whose answers stopped is dropped as stuck within `STUCK` wake-ups, its step recorded.
#[test]
fn rounds_model_strays_move_nothing_and_a_stalled_round_is_dropped() {
    use craftworks_identity::Host;
    let rounds = |h: &crate::testhost::Map| (h.get_secret(upkeep::ROUND), h.get_secret(crate::rekey_round::ROUND));
    let mut checked = (0, 0);
    for seed in 1..=16u64 {
        let b = person(0x55);
        let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
        let mut rng = seed.wrapping_mul(0x9E37_79B9_7F4A_7C15);
        let mut next = move || {
            rng ^= rng << 13;
            rng ^= rng >> 7;
            rng ^= rng << 17;
            rng
        };
        let mut now = NOW;
        let mut tick = |h: &mut crate::testhost::Map| {
            now += 1000;
            identity::upkeep_set_clock(h, now / 1000);
            now
        };
        let t = tick(&mut w.h);
        let mut todo = upkeep::woke(&mut w.h, t);
        let mut dropped = false;
        let mut steps = 0;
        while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
            steps += 1;
            assert!(steps < 5000, "seed {seed}: the round ends");
            for kind in 0..5u8 {
                let stray_id = {
                    let mut x = [0u8; 32];
                    x[..8].copy_from_slice(&next().to_le_bytes());
                    x[31] = 0xEE;
                    x
                };
                let stray = match kind {
                    0 => Reply::Got { id: stray_id, state: Some(vec![1, 2, 3]) },
                    1 => Reply::Put { id: stray_id, ok: true },
                    2 => Reply::Put { id: stray_id, ok: false },
                    3 => Reply::Updated { id: stray_id, ok: true },
                    _ => Reply::Updated { id: stray_id, ok: false },
                };
                let before = rounds(&w.h);
                let t = tick(&mut w.h);
                let out = upkeep::replied(&mut w.h, stray.clone(), t);
                assert!(out.is_empty(), "seed {seed}: a stray {stray:?} sent {out:?}");
                assert_eq!(rounds(&w.h), before, "seed {seed}: a stray {stray:?} changed a round (R2)");
                checked.0 += 1;
            }
            let reply = w.net.answer(&io);
            // The answer NEVER COMES (at most once a run, seeded): the rest of the round waits on it.
            if !dropped && next() % 6 == 0 {
                dropped = true;
                todo.clear();
                continue;
            }
            let t = tick(&mut w.h);
            todo.extend(upkeep::replied(&mut w.h, reply, t));
        }
        // R3: a round left waiting is dropped within STUCK wake-ups (by wake-ups alone: the clock not moved on).
        if dropped && rounds(&w.h).0.is_some_and(|b| !b.is_empty()) {
            let w0 = u64::from_le_bytes(w.h.get_secret(identity::UPKEEP_WAKEUPS).unwrap().try_into().unwrap());
            w.h.set_secret(identity::UPKEEP_WAKEUPS, &(w0 + crate::upkeep::STUCK).to_le_bytes());
            let _ = upkeep::woke(&mut w.h, now);
            assert!(w.said().iter().any(|s| s.starts_with("stalled: ")), "seed {seed}: a round left waiting was not dropped (R3): {:?}", w.said());
            checked.1 += 1;
        }
    }
    assert!(checked.0 >= 100 && checked.1 >= 3, "the model ran its cells: {checked:?} (strays, stalls)");
    println!("rounds model: {} strays, {} stalls checked", checked.0, checked.1);
}

/// K8.6 (owner 10-24: MLS-era support dropped): a space with NO BeeKEM tree is not followed — nothing asked of its MLS
/// epoch logs or doors (the catch-up read the NEXT epoch's log every round: a contract nobody made unless someone
/// committed, a 60–75 s not-found parking the delegate — 10-26, the owner's node), and said `not-migrated`.
#[test]
fn an_mls_era_space_is_not_followed() {
    let (x, y) = (person(0x35), person(0x36));
    let mut w = world(&[json!({ "act": "added", "did": x.id(), "at": 10 }), json!({ "act": "remove", "did": x.id(), "at": 20 })], &[&x, &y]);
    x.publish(&mut w.net, &[]);
    let e = w.mandate().epoch;
    let asked = w.run();
    assert_eq!(World::writes(&asked), 0, "nothing written: {:?}", w.said());
    assert_eq!(w.mandate().epoch, e, "its MLS group not moved");
    assert!(w.said().iter().any(|s| s.starts_with("not-migrated")), "said: {:?}", w.said());
}

/// DRIVEN BY CHANGE, NOT THE CLOCK (10-30; FOUNDATION §3 R7, 11-01): after a pass, no wake-up with nothing changed
/// asks anything — however many go by (no deadline: freenet keeps a delegate's subscriptions across a restart); a
/// subscribed feed's notification MARKS it, and the next wake-up begins the pass (one a wake-up: the duty budget).
#[test]
fn the_follower_runs_on_a_change_never_on_a_wake_up_alone() {
    let b = person(0x52);
    let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
    w.run();
    let at = u64::from_le_bytes(w.h.get_secret(identity::UPKEEP_WAKEUPS).unwrap().try_into().unwrap());
    for n in 1..=30u64 {
        w.h.set_secret(identity::UPKEEP_WAKEUPS, &(at + n).to_le_bytes());
        assert!(upkeep::woke(&mut w.h, NOW).is_empty(), "a quiet wake-up asks nothing ({n} later)");
    }
    assert!(upkeep::notified(&mut w.h).is_empty(), "a change is MARKED, never run in the notification (the duty budget)");
    assert!(!upkeep::woke(&mut w.h, NOW).is_empty(), "the next wake-up begins the pass");
}

/// THE CODES WITHOUT A PAGE (10-30): a node no page has handed the contracts' code holds this build's own — the files
/// the site's `*-wasm` packages are published from — so its rounds never stop waiting for a page.
#[test]
fn a_node_holds_the_contracts_code_with_no_page() {
    let h = crate::testhost::Map::default();
    let held = crate::rekey_round::Held::of(&h).expect("held with no page");
    assert_eq!(held.bag, contract_keys::code_hash(include_bytes!("../../contracts/bag.wasm")));
    assert_eq!(held.idlog, contract_keys::code_hash(include_bytes!("../../contracts/idlog.wasm")));
}

/// A SELF-JOINER NAMED BY THE WRITERS BAG for the first time is read by the NEXT round (`upkeep::readers`) — so the
/// round that first names it runs its space AGAIN at once (`next_space`), reading it (11-26, v460 k68-erase on fx:
/// newcomer C's first history ask began a round whose readers predated C's join; it ended listing A alone, C's re-asks
/// begin nothing, and nothing marked the round that would read C — #2: the round naming C ended a wake-up before the
/// probe's 4 minutes ran out). Once: the round that reads it neither runs again nor marks a pass.
#[test]
fn an_account_the_writers_bag_names_first_is_read_by_its_space_s_round_at_once() {
    let b = person(0x52);
    let mut w = bee_world(&[], &b);
    w.run();
    assert!(upkeep::dirty_for_tests(&w.h).is_empty(), "control: the bag naming nobody new marks nothing: {:?}", w.said());
    let c = person(0x74);
    c.publish(&mut w.net, &[]);
    let address = table::sealed_bag_address(&SPACE, "writers");
    let item = table::seal_open_item(&SPACE, &json!({ "w": hex(&[0xC7; 32]), "did": c.id() }), [2; 12]);
    w.net.answer(&Io::Put { code: Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, &item)]) });
    let c_log = id(IDLOG, &c.did);
    let asked = w.run();
    assert_eq!(upkeep::bag_named(&w.h, &w.member, &SPACE), vec![c.id()]);
    assert!(asked.iter().any(|io| matches!(io, Io::Get { id, .. } if *id == c_log)), "C's key log read in the same run — its space's round ran again at once");
    assert!(upkeep::dirty_for_tests(&w.h).is_empty(), "ran now: no pass marked");
    let asked = w.run();
    assert!(upkeep::dirty_for_tests(&w.h).is_empty(), "named before: not run again: {:?}", asked.len());
}

/// The OWNER's PAGE writes `ops` into its device's `pub-keyops` (the feed the node writes too), each in its row.
fn page_writes(w: &mut World, ops: &[Vec<u8>]) {
    let name = table::table_name(&SPACE, "pub-keyops");
    let key = SigningKey::from_bytes(&SEED);
    let mut o = data::Open::new(TAIL, &w.member, &name);
    o.public = true;
    assert!(o.absorb(&w.net.st[&o.id_bytes()]));
    let rows: Vec<(Vec<u8>, Vec<u8>)> = ops.iter().map(|op| (craftworks_rules::members::keyop_key(op).into_bytes(), craftworks_feed::envelope((w.member, o.writer.seq() + 1), None, Some(hex(op).as_bytes())))).collect();
    let (seq, h) = o.prepare_rows(&rows).unwrap();
    let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
    o.commit(key.sign(&p.signed_message(false, seq, &h)).to_bytes()).unwrap();
    w.net.st.insert(o.id_bytes(), o.state());
}
/// A BRANCH OUR CHECK REFUSES HOLDS NOBODY'S WRITES (12-25, live: Craftworks' owner could save nothing in the space —
/// "keys-in-step: … 6 placed, 3 waiting: key change by 649a2d9e: on a waiting operation 909f888a"): a member's stray root,
/// refused by the creator rule, and three of the owner's own operations built on it before that rule. They can never be
/// merged; the node's tree places the list, one current generation — it is MARKED, and a space's save is sealed. CONTROL:
/// the same three with the root on NO feed (missing, not refused — it may still arrive): not marked.
#[test]
fn operations_built_on_a_refused_root_never_hold_the_writing_mark() {
    for root_read in [true, false] {
        let b = person(0x55);
        let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
        // B's own tree on its stray root; the owner, taken into it, changes its key twice there.
        let (mut stray, root) = groups::Group::create_by(&SPACE, b.bee(), &[0; 32]).unwrap();
        let owner = w.owner.bee();
        let add = stray.add_member_raw(&owner.id.0.to_bytes(), &owner.leaf_key().to_bytes(), &[0; 32]).unwrap().unwrap();
        let mut on_it = merged(&w.owner, &[root.clone(), add.clone()]);
        let ops = [add, on_it.rotate_seeded([1; 32]).unwrap(), on_it.rotate_seeded([2; 32]).unwrap()];
        if root_read {
            page_writes(&mut w, &[root]);
        }
        page_writes(&mut w, &ops);
        w.run();
        w.run();
        let (mark, said) = (identity::latest_epoch(&w.h, &w.member, SPACE), w.said());
        // (Below `FIRST_GENERATION`: the epoch 0 this world starts with, never a tree's.)
        assert_eq!(mark.is_some_and(|n| n >= groups::FIRST_GENERATION), root_read, "marked: {mark:?}, the root read: {root_read} — {said:?}");
        let last = said.iter().rfind(|s| s.starts_with("keys-in-step: ")).expect("in step");
        if root_read {
            assert!(last.contains("2 placed, 0 waiting") && last.contains("3 set aside for good"), "{last}");
        } else {
            // (THE ROOT of the wait first: a report keeps 200 characters.)
            assert!(last.contains("2 placed, 3 waiting: ") && last.chars().take(200).collect::<String>().contains("on no feed read here"), "{last}");
        }
    }
}

/// The key changes among `ops` (updates).
fn key_changes(ops: &[Vec<u8>]) -> usize {
    ops.iter().filter(|o| groups::op_info(o).is_some_and(|(_, kind, _, _)| kind == "update")).count()
}

/// A REMOVAL MAKES ONE KEY CHANGE — never one from a round whose read MISSED AN ACCOUNT the writers bag names (11-27,
/// k90-kick-closed on fz, 1 of 3 runs FAILED and 1 of the 2 passes the same shape): newcomer C joined by a code (its
/// `join` act in ITS OWN feed), A's page added C naming that act and changed the key; then A kicked B. The node's round
/// that first named C did not read C — so A's add of C was refused ("no act allowing it") and its key change waited —
/// and it took B out on the tree WITHOUT them: its removal beside A's add of C. The round run again for C merged them —
/// two heads — and made a SECOND key change. Now that round is short for the keys (an unread account's acts are a
/// missing input) and the round that reads C takes B out: one removal, ONE key change, on the newest head. CONTROL:
/// with nobody new named, the kick's round takes B out at once — one key change too.
#[test]
fn a_round_that_names_an_account_it_did_not_read_takes_nobody_out_one_key_change() {
    for with_c in [true, false] {
        let b = person(0x55);
        let added = json!({ "act": "added", "did": b.id(), "at": 10 });
        let invite = json!({ "act": "invite", "code": "abcd-efgh", "uses": 1, "at": 11 });
        let mut w = bee_world(&[added.clone(), invite.clone()], &b);
        w.run();
        let placed = owner_ops(&w);
        assert!(merged(&b, &placed).placed(), "B placed by the node: {:?}", w.said());
        let me_key = SigningKey::from_bytes(&SEED);
        if with_c {
            // C JOINS BY THE CODE: its device, its card (its member), its catalog and acts feed (its `join` act).
            let c = person(0x76);
            let c_dev = SigningKey::from_bytes(&[0xC5; 32]);
            let cred = identity::credential(&c.did, &c_dev.verifying_key().to_bytes(), &c.mls_pub, &craftworks_account::owner_seed(&c.entropy).unwrap());
            c.publish_member(&mut w.net, &[cred]);
            let ep = [(0u64, S0)];
            let cat = table::table_name(&SPACE, "tables");
            let mut cc = Feed::new(&c_dev, &cat, &cat, &ep);
            cc.put(&table::table_name(&SPACE, "acts"), r#"{"b":1}"#);
            w.net.seed_tail(&cc.o);
            let mut ca = Feed::new(&c_dev, &table::table_name(&SPACE, "acts"), &blinded("acts"), &ep);
            ca.put("j0", &json!({ "act": "join", "join": "code", "p": craftworks_gov::join_proof("abcd-efgh", &c.id()), "at": 12 }).to_string());
            w.net.seed_tail(&ca.o);
            let address = table::sealed_bag_address(&SPACE, "writers");
            let item = table::seal_open_item(&SPACE, &json!({ "w": hex(&c_dev.verifying_key().to_bytes()), "did": c.id() }), [3; 12]);
            w.net.answer(&Io::Put { code: Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, &item)]) });
            // A's PAGE adds C, naming C's join act, and changes the key.
            let mut ga = merged(&w.owner, &placed);
            let leaf = c.bee().leaf_key().to_bytes();
            let add = ga.add_member_raw(&c.bee().id.0.to_bytes(), &leaf, &sha2_of(b"j0")).unwrap().expect("C's add");
            let rot = ga.rotate_seeded([0x33; 32]).unwrap();
            page_writes(&mut w, &[add, rot]);
        }
        // A KICKS B (its page closed after).
        let mut a = Feed::new(&me_key, &table::table_name(&SPACE, "acts"), &blinded("acts"), &[(0, epoch0(&w))]);
        a.put("a0", &added.to_string());
        a.put("a1", &invite.to_string());
        a.put("a2", &json!({ "act": "remove", "did": b.id(), "at": 20 }).to_string());
        w.net.seed_tail(&a.o);
        let before = owner_ops(&w);
        w.run();
        w.run();
        let ops = owner_ops(&w);
        let new: Vec<Vec<u8>> = ops.iter().filter(|o| !before.contains(o)).cloned().collect();
        assert_eq!(key_changes(&new), 1, "with C {with_c}: ONE key change for the removal: {:?}", w.said());
        assert_eq!(new.iter().filter(|o| groups::op_info(o).is_some_and(|(_, kind, _, _)| kind == "remove")).count(), 1, "one removal: {:?}", w.said());
        let mut go = merged(&w.owner, &ops);
        assert!(go.current_now().is_some(), "with C {with_c}: one head — the removal built on the newest: {:?}", w.said());
        assert!(!go.members().contains(&b.bee().id.0.to_bytes()), "B out");
    }
}

/// TWO SELF-JOINERS NAMED BY THE WRITERS BAG ARE READ IN ONE ROUND (G2c 3c — live k90-kick-closed run5 on fz, 11-30): B
/// and C joined by a code 5 s apart, each `join` act in its own feed. A round that read [A, B] listed B, and judged the
/// bag's named accounts against ITS OWN replay — naming C alone, B dropped from what the next round reads; that round
/// read [A, C] and named B alone: 89 rounds short in turn, never one reading both, A's tree placing A alone for minutes
/// while B's and C's placed all three. Named against the list as last read WHOLE (`roster_kept`), both are read
/// together: the round is whole, both are added. CONTROL (`NAMED_BY_REPLAY`, the rule before): the readers flip, nobody
/// is ever added.
#[test]
fn two_self_joiners_named_by_the_bag_are_read_in_one_round_and_both_added() {
    let run = |off: bool| -> (bool, bool, Vec<String>) {
        let invite = json!({ "act": "invite", "code": "abcd-efgh", "uses": 2, "at": 11 });
        let mut w = bee_world(&[invite], &person(0x57));
        w.run();
        let b = person(0x58);
        // B and C JOIN BY THE CODE: each its device, its card (its member), its catalog and acts feed (its `join` act),
        // its item in the writers bag.
        let c = person(0x79);
        let address = table::sealed_bag_address(&SPACE, "writers");
        for (p, dev, n) in [(&b, [0xB6u8; 32], 4u8), (&c, [0xC6u8; 32], 5u8)] {
            let dev = SigningKey::from_bytes(&dev);
            let cred = identity::credential(&p.did, &dev.verifying_key().to_bytes(), &p.mls_pub, &craftworks_account::owner_seed(&p.entropy).unwrap());
            p.publish_member(&mut w.net, &[cred]);
            let ep = [(0u64, S0)];
            let cat = table::table_name(&SPACE, "tables");
            let mut cc = Feed::new(&dev, &cat, &cat, &ep);
            cc.put(&table::table_name(&SPACE, "acts"), r#"{"b":1}"#);
            w.net.seed_tail(&cc.o);
            let mut ca = Feed::new(&dev, &table::table_name(&SPACE, "acts"), &blinded("acts"), &ep);
            ca.put(&format!("j{n}"), &json!({ "act": "join", "join": "code", "p": craftworks_gov::join_proof("abcd-efgh", &p.id()), "at": 12 + n as u64 }).to_string());
            w.net.seed_tail(&ca.o);
            let item = table::seal_open_item(&SPACE, &json!({ "w": hex(&dev.verifying_key().to_bytes()), "did": p.id() }), [n; 12]);
            w.net.answer(&Io::Put { code: Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, &item)]) });
        }
        // (THE LAST ROUND SAW THE BAG NAME B ALONE — C's item came after it: live, 5 s apart.)
        upkeep::bag_named_for_tests(&mut w.h, &w.member, &SPACE, &[b.id()]);
        let step = |w: &mut World| if off { with_switch(&upkeep::NAMED_BY_REPLAY, || w.run()) } else { w.run() };
        for _ in 0..3 {
            step(&mut w);
        }
        let ops = owner_ops(&w);
        (merged(&b, &ops).placed(), merged(&c, &ops).placed(), w.said())
    };
    let (b_in, c_in, said) = run(false);
    assert!(b_in && c_in, "both self-joiners added by the node (B {b_in}, C {c_in}): {said:?}");
    // (The control's readers flip within one run until its round bound — "the round ends" — as live they flipped
    // for 89 rounds over 8 minutes: caught, or ended with not both added.)
    let control = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| run(true)));
    upkeep::NAMED_BY_REPLAY.with(|f| f.set(false));
    assert!(control.as_ref().map_or(true, |(b, c, _)| !(*b && *c)), "control (`NAMED_BY_REPLAY`): the readers flip, never both added: {:?}", control.map(|x| x.2));
}

/// THE COST GATE: the whole delegate on a node holding many accounts (`cost_gate_tests.rs`).
#[path = "cost_gate_tests.rs"]
mod cost_gate;

// ---- G2c 3b: EACH PAGE PATH DELETED (members.js — the space's reconcile on the page), THE NODE ALONE REACHES ITS RESULT
// — every page closed, wake-ups only: each test passes with the node's twin, and FAILS with that twin switched off (its
// `NO_*` control: the node as it was when only a page did it). Paths covered elsewhere with the same shape:
// `reconcileNow`'s root — `sim_tests::the_creators_node_makes_the_tree_with_every_page_closed` (`decide::NO_CREATE`);
// its self-enter and history ask — `sim_tests::a_listed_member_enters_by_itself_and_asks_its_history` (`NO_ENTER`,
// `NO_ASK`); `g.current()`'s heads — `sim_tests::concurrent_heads_never_wait_on_an_absent_lowest_node`
// (`NO_HEADS_FALLBACK`); the follow triggers (`soon`/`follow`/`waitsFollowed`/`watchCard`) — `sim_tests::
// a_node_with_no_wake_ups_decides_in_its_pages_requests` (`door::NO_PAGE_FOLLOW`).

/// Runs `f` with `flag` set, then clears it.
fn with_switch<T>(flag: &'static std::thread::LocalKey<std::cell::Cell<bool>>, f: impl FnOnce() -> T) -> T {
    flag.with(|x| x.set(true));
    let out = f();
    flag.with(|x| x.set(false));
    out
}

/// members.js `reconcileNow` → `g.reconcile` (an add, a removal, one key change): the node's `decide::reconcile`.
#[test]
fn g2c3b_the_node_alone_adds_and_takes_out_by_the_list() {
    let run = |off: bool| {
        let b = person(0x71);
        let added = json!({ "act": "added", "did": b.id(), "at": 10 });
        let mut w = bee_world(&[added.clone()], &b);
        let step = |w: &mut World| if off { with_switch(&crate::decide::NO_RECONCILE, || w.run()) } else { w.run() };
        step(&mut w);
        let in_after_add = merged(&b, &owner_ops(&w)).placed();
        let me_key = SigningKey::from_bytes(&SEED);
        let mut a = Feed::new(&me_key, &table::table_name(&SPACE, "acts"), &blinded("acts"), &[(0, epoch0(&w))]);
        a.put("a0", &added.to_string());
        a.put("a1", &json!({ "act": "remove", "did": b.id(), "at": 20 }).to_string());
        w.net.seed_tail(&a.o);
        let before = owner_ops(&w).len();
        step(&mut w);
        (in_after_add, owner_ops(&w).len() - before, w.said())
    };
    let (added, removal_ops, said) = run(false);
    assert!(added, "the node alone adds B: {said:?}");
    assert_eq!(removal_ops, 2, "the node alone takes B out — a removal, one key change: {said:?}");
    let (added, removal_ops, _) = run(true);
    assert!(!added && removal_ops == 0, "control (`NO_RECONCILE`): nobody added, nobody taken out");
}

/// members.js `bind` (beside an add) and `beekem_bindings_owed` (a merger's): the node's binding rows (#68).
#[test]
fn g2c3b_the_node_alone_writes_the_binding_beside_its_add() {
    let run = |off: bool| {
        let b = person(0x72);
        let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
        if off {
            with_switch(&crate::upkeep::keys_round::NO_BINDINGS, || w.run());
        } else {
            w.run();
        }
        let id = b.bee().id.0.to_bytes();
        owner_bindings(&w).iter().any(|(m, _)| *m == id)
    };
    assert!(run(false), "the node alone writes B's binding beside its add");
    assert!(!run(true), "control (`NO_BINDINGS`): none written");
}

/// members.js `keepGenerations` (each generation the page's tree reached, `epochHold`): the node's `keep_generations`.
#[test]
fn g2c3b_the_node_alone_holds_every_generation_it_reaches() {
    let run = |off: bool| {
        let b = person(0x73);
        let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
        if off {
            with_switch(&crate::decide::NO_HOLD, || w.run());
        } else {
            w.run();
        }
        let (n, k) = merged(&w.owner, &owner_ops(&w)).current_now().expect("a single head");
        identity::epoch_secret(&w.h, &w.member, SPACE, n) == Some(k)
    };
    assert!(run(false), "the node alone holds the generation it reached");
    assert!(!run(true), "control (`NO_HOLD`): not held");
}

/// members.js `syncNow`'s republish (`g.unpublished`, `BeeGroup.saved_unpublished`): an operation this member's tree
/// holds that no feed holds, written again — the node's `lost`.
#[test]
fn g2c3b_the_node_alone_writes_again_what_no_feed_holds() {
    let run = |off: bool| {
        let b = person(0x74);
        let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
        w.run();
        // (Its saved tree holds a key change of its own that never reached its feed — a write lost.)
        let seed = identity::upkeep_space_member(&w.h, &w.member).expect("its member");
        let (mut g, saved) = crate::upkeep::keys_round::tree_for(&w.h, &w.member, &SPACE, &seed);
        assert!(saved, "the tree saved");
        let op = g.rotate_seeded([0x5C; 32]).expect("a key change");
        crate::upkeep::keys_round::keep_tree(&mut w.h, &w.member, &SPACE, &g);
        assert!(!owner_ops(&w).contains(&op), "on no feed");
        if off {
            with_switch(&crate::upkeep::keys_round::NO_REPUBLISH, || w.run());
        } else {
            w.run();
        }
        owner_ops(&w).contains(&op)
    };
    assert!(run(false), "the node alone writes the lost operation again");
    assert!(!run(true), "control (`NO_REPUBLISH`): it stays on no feed");
}

/// members.js `reconcileNow`'s `g.retire(c.superseded)` (K8.7: a member its account replaced, still placed, taken out):
/// the node's `decide::retire`, which `keys_reconcile` calls with the picture's replaced members.
#[test]
fn g2c3b_the_node_alone_takes_out_a_replaced_member() {
    let space = [0x5B; 32];
    let (a, b) = (groups::Account::of(&[0xA3; 32]), groups::Account::of(&[0xB3; 32]));
    let bi = b.id.0.to_bytes();
    let tree = || {
        let (mut g, _) = groups::Group::create(&space, a.clone()).unwrap();
        g.add_member_raw(&bi, &b.leaf_key().to_bytes(), &[0; 32]).unwrap();
        g
    };
    let crate::picture::Whole::Whole(proof) = crate::picture::judge(Vec::new()) else { panic!("whole") };
    let mut g = tree();
    let ops = crate::decide::retire(&mut g, proof, &[bi], [3; 32]).expect("retires");
    assert!(!ops.is_empty() && !g.members().contains(&bi), "the node alone takes the replaced member out");
    let mut g = tree();
    let ops = with_switch(&crate::decide::NO_RETIRE, || crate::decide::retire(&mut g, proof, &[bi], [3; 32]).expect("answers"));
    assert!(ops.is_empty() && g.members().contains(&bi), "control (`NO_RETIRE`): it stays placed");
}

/// AN ACCOUNT's NEW MEMBER BESIDE ITS CARD READ STALE (from before the rotation: it names the replaced member): the
/// replaced one taken out once, then nothing more to do (`picture::named_now`). NEGATIVE CONTROL (`STALE_CARD_PLACES`):
/// added back by the card and retired again, a key change every round, for good.
#[test]
fn a_replaced_member_a_stale_card_still_names_is_taken_out_once() {
    let space = [0x5D; 32];
    let me = "did:me".to_string();
    let (old, new) = (groups::Account::of(&[0xA3; 32]), groups::Account::of(&[0xB3; 32]));
    let card = |x: &groups::Account| (me.clone(), x.id.0.to_bytes(), x.leaf_key().to_bytes());
    let (was, now) = (card(&old), card(&new));
    let rounds = || {
        let mut chk = groups::ListCheck { owner: me.clone(), listed: vec![me.clone()], ..Default::default() };
        for (d, id, leaf) in [&was, &now] {
            chk.by_member.insert(*id, d.clone());
            chk.leaves.insert(*id, *leaf);
        }
        chk.superseded.insert(was.1);
        let (mut g, root) = groups::Group::create(&space, old.clone()).unwrap();
        let mut ops = vec![root, g.rotate_seeded([1; 32]).unwrap()];
        let mut g = groups::Group::empty(&space, new.clone());
        g.merge_all(&ops, &chk);
        ops.push(g.add_member_raw(&now.1, &now.2, &[0; 32]).unwrap().unwrap());
        ops.push(g.rotate_seeded([3; 32]).unwrap());
        let mut changed = 0;
        for n in 0..10u8 {
            let mut g = groups::Group::empty(&space, new.clone());
            g.merge_all(&ops, &chk);
            let retiring: Vec<[u8; 32]> = g.members().into_iter().filter(|m| *m == was.1).collect();
            let cards = crate::picture::named_now(vec![was.clone()], &[was.clone()]);
            let mut made = g.reconcile(&cards, &|d| d == me, &Default::default(), &Default::default(), [10 + n; 32]).ops;
            made.extend(g.retire_superseded(&retiring, [100 + n; 32]).unwrap());
            if made.is_empty() {
                return (changed, g.members());
            }
            changed += 1;
            ops.extend(made);
        }
        (changed, Vec::new())
    };
    assert_eq!(rounds(), (1, vec![now.1]), "out once, the new member alone, at rest");
    assert_eq!(with_switch(&crate::picture::STALE_CARD_PLACES, rounds).0, 10, "control: never at rest");
}

/// members.js `crossBridge` (the space's `keys-history`: the MLS epochs before its tree, `e<epoch>`, and a dropped
/// tree's generations, `a<n>~`, held for reading): the node's `keys_round::cross_bridge`, once a space. An alternate of
/// a forked MLS epoch (`a<e>~`, e below 2^24) is not held as that epoch (the page's storage reads it).
#[test]
fn g2c3b_the_node_alone_crosses_the_bridge_once() {
    let (e_mls, s_mls) = (7u64, [0x07; 32]);
    let (e_gen, s_gen) = ((1u64 << 24) + 99, [0x63; 32]);
    let (e_alt, s_alt) = (5u64, [0x05; 32]);
    let run = |off: bool| {
        let b = person(0x75);
        let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
        let me_key = SigningKey::from_bytes(&SEED);
        let cat = table::table_name(&SPACE, "tables");
        let mut c = Feed::new(&me_key, &cat, &cat, &[(0, epoch0(&w))]);
        c.put(&table::table_name(&SPACE, "acts"), r#"{"b":1}"#);
        c.put(&table::table_name(&SPACE, "pub-keyops"), r#"{"b":1}"#);
        c.put(&table::table_name(&SPACE, "keys-history"), r#"{"b":1}"#);
        w.net.seed_tail(&c.o);
        let mut k = Feed::new(&me_key, &table::table_name(&SPACE, "keys-history"), &blinded("keys-history"), &[(0, epoch0(&w))]);
        k.put(&format!("e{e_mls}"), &hex(s_mls));
        k.put(&format!("a{e_gen}~0a0b0c0d0e0f"), &hex(s_gen));
        k.put(&format!("a{e_alt}~1a1b1c1d1e1f"), &hex(s_alt));
        w.net.seed_tail(&k.o);
        if off {
            with_switch(&crate::upkeep::keys_round::NO_CROSS, || w.run());
        } else {
            w.run();
        }
        let held = |e| identity::epoch_secret(&w.h, &w.member, SPACE, e);
        let first = (held(e_mls), held(e_gen), held(e_alt));
        // (Once: the next round does not read the table again.)
        let again = if off { with_switch(&crate::upkeep::keys_round::NO_CROSS, || w.run()) } else { w.run() };
        let reads_it_again = again.iter().any(|io| matches!(io, Io::Get { id, .. } if *id == k.o.id_bytes()));
        (first, crate::upkeep::keys_round::crossed(&w.h, &w.member, &SPACE), reads_it_again, w.said())
    };
    let ((mls, gen, alt), crossed, again, said) = run(false);
    assert_eq!((mls, gen), (Some(s_mls), Some(s_gen)), "the node alone holds the bridge's MLS epoch and dropped generation: {said:?}");
    assert_eq!(alt, None, "an alternate of a forked MLS epoch is not held as that epoch");
    assert!(crossed && !again, "crossed once: the table not read again");
    let ((mls, gen, _), crossed, _, _) = run(true);
    assert!(mls.is_none() && gen.is_none() && !crossed, "control (`NO_CROSS`): nothing held from the bridge");
}

/// space.js `create` → the page's `reconcile` (members.js: "only the creator makes the tree"), for a space made A MOMENT
/// AGO: no key operation anywhere yet, no feed of them — the OWNER's node makes the tree alone (`decide::create`), every
/// page closed. (Before 3b its round said `not-migrated` for a read of no operation and made nothing: the page did.)
/// CONTROL (`NO_CREATE`): no tree.
#[test]
fn g2c3b_a_new_space_s_owner_node_makes_its_tree_with_every_page_closed() {
    let run = |off: bool| {
        let mut w = world_of(&[], &[], false);
        let cred = identity::credential(&w.owner.did, &w.member, &w.owner.mls_pub, &craftworks_account::owner_seed(&w.owner.entropy).unwrap());
        w.owner.publish_member(&mut w.net, &[cred]);
        if off {
            with_switch(&crate::decide::NO_CREATE, || w.run());
        } else {
            w.run();
        }
        let name = table::table_name(&SPACE, "pub-keyops");
        let mut o = data::Open::new(TAIL, &w.member, &name);
        o.public = true;
        let ops = if w.net.st.contains_key(&o.id_bytes()) { owner_ops(&w) } else { Vec::new() };
        (!ops.is_empty() && merged(&w.owner, &ops).placed(), w.said())
    };
    let (made, said) = run(false);
    assert!(made, "the owner's node makes the new space's tree: {said:?}");
    let (made, said) = run(true);
    assert!(!made, "control (`NO_CREATE`): no tree: {said:?}");
}

// ---- G2c 3c: THE PAGE's HISTORY PATHS DELETED (conversation.js — its history-gap listener and asks, `REASKS`, the
// `history-ask` answer, `keepHistory`'s page `EpochHold`), THE NODE ALONE REACHES THEIR RESULT — every page closed, wake-
// ups only: each test passes with the node's twin, and FAILS with that twin switched off (its `NO_*` control).

/// A world whose kept list holds the owner and D, D's inbox key read — what the history step asks and answers from.
fn history_world(d: &Person) -> World {
    let mut w = world(&[], &[]);
    w.h.set_secret(&upkeep::roster_key(&w.member, &SPACE), &serde_json::to_vec(&vec![w.owner.id(), d.id()]).unwrap());
    w.h.set_secret(&[b"identity_keys/inbox/".as_slice(), &w.member[..], &SPACE[..]].concat(), &bincode::serialize(&vec![(d.id(), identity::inbox_public(&d.data))]).unwrap());
    w
}
/// The history asks among `io` that D reads: their bounds — posted on the space's WORK LIST, which every member's node
/// follows (FOUNDATION §3 "Work lists"; before, sealed into each named member's inbox).
fn asks_to(io: &[Io], _d: &Person) -> Vec<u64> {
    let to = crate::work::list_address(&SPACE);
    io.iter()
        .filter_map(|x| match x {
            Io::Put { code: Code::Bag, params, state } if params.as_slice() == to.as_slice() => Some(crate::work::read(&to, state, &crate::work::Keys::Space(&SPACE, &[]))),
            _ => None,
        })
        .flat_map(|l| l.open.into_values())
        .filter(|i| i.kind == "history-ask")
        .filter_map(|i| i.target.split('|').nth(1).and_then(|b| b.parse().ok()))
        .collect()
}

/// conversation.js's `craftworks:history-gap` listener (a table read with no key for an epoch: ALL the space's history
/// up to it asked of its members — this account first, the owner, the list): the identity notes the key missing
/// (`TableKeyAt`), the NODE asks (`history_round::gaps`) — D, on the list kept, asked for every epoch below the one
/// missing. CONTROL (`NO_GAP_ASK`): nothing asked.
#[test]
fn g2c3c_the_node_alone_asks_the_members_for_a_key_a_read_found_missing() {
    let run = |off: bool| {
        let d = person(0x81);
        let mut w = history_world(&d);
        identity::upkeep_set_key_missing(&mut w.h, &w.member, &[(SPACE, 7)]);
        let io = if off { with_switch(&crate::history_round::NO_GAP_ASK, || crate::history_round::woke(&mut w.h, NOW)) } else { crate::history_round::woke(&mut w.h, NOW) };
        asks_to(&io, &d)
    };
    assert_eq!(run(false), vec![8], "D asked for every epoch below the one missing");
    assert!(run(true).is_empty(), "control (`NO_GAP_ASK`): nothing asked");
}

/// conversation.js's `REASKS` / `askAgainLater` (an ask not answered asked again, 15 s → 120 s, six times): the node's
/// `reasks`, at `REASK_AT` of its wake-ups, while no answer is kept. CONTROL (`NO_REASK`): asked once only.
#[test]
fn g2c3c_the_node_alone_asks_again_while_unanswered() {
    let run = |off: bool| {
        let d = person(0x82);
        let mut w = history_world(&d);
        identity::upkeep_set_key_missing(&mut w.h, &w.member, &[(SPACE, 7)]);
        let first = asks_to(&crate::history_round::woke(&mut w.h, NOW), &d).len();
        let mut again = 0;
        for _ in 0..crate::history_round::REASK_AT[0] {
            let wk = identity::upkeep_wakeups(&w.h) + 1;
            w.h.set_secret(identity::UPKEEP_WAKEUPS, &wk.to_le_bytes());
            let io = if off { with_switch(&crate::history_round::NO_REASK, || crate::history_round::woke(&mut w.h, NOW + 1)) } else { crate::history_round::woke(&mut w.h, NOW + 1) };
            again += asks_to(&io, &d).len();
        }
        (first, again)
    };
    assert_eq!(run(false), (1, 1), "asked, then asked again at its first re-ask");
    assert_eq!(run(true), (1, 0), "control (`NO_REASK`): never asked again");
}

/// An ask unanswered for `SOON_MS` is asked once more in a page's request, not a wake-up later, and once only; the
/// wake-ups' own re-asks post no other item for it.
#[test]
fn an_ask_unanswered_for_seconds_is_asked_once_more_by_the_pages_request() {
    let d = person(0x82);
    let mut w = history_world(&d);
    crate::door::set_now_ms(1_000_000);
    identity::upkeep_set_key_missing(&mut w.h, &w.member, &[(SPACE, 7)]);
    let first = crate::history_round::woke(&mut w.h, NOW);
    assert!(crate::history_round::soon(&mut w.h).is_empty(), "just asked");
    crate::door::set_now_ms(1_006_000);
    let again = crate::history_round::soon(&mut w.h);
    assert_eq!(again.len(), 1);
    assert!(!first.contains(&again[0]), "another item: the list changes, its followers run");
    assert!(crate::history_round::soon(&mut w.h).is_empty(), "once");
    let mut later = Vec::new();
    for _ in 0..crate::history_round::REASK_AT[1] {
        let wk = identity::upkeep_wakeups(&w.h) + 1;
        w.h.set_secret(identity::UPKEEP_WAKEUPS, &wk.to_le_bytes());
        later.extend(crate::history_round::woke(&mut w.h, NOW + 1));
    }
    assert!(later.contains(&again[0]), "the second re-ask's item");
}

/// AN ASKER's CARD HELD FROM A COPY WITHOUT ITS INBOX ROW (live k90-kick-closed run 4, 12-13, fz): A's node read C's
/// card from its copy ("door: … from its copies [… 895a0416]", w25–w31) — C's member on it, no inbox key — and left
/// C's history ask pending "its inbox key not read here" from w27 to w31 while the card on the network named it (C's
/// page wrote it at seq 4, before C joined): C placed past CROSS_DEVICE_MS. The copy, held with no subscription (a
/// page's word), changes only when a page says it again. Here: C listed, its ask pending, its card copy without the
/// inbox, the network's card with it, no push — the node lets that copy go and reads it again, and answers C within two
/// rounds. (Before ONE READ PATH, `NO_INBOX_REREAD` left C unanswered; with no page-said copy it no longer can.)
#[test]
fn an_askers_card_copy_without_its_inbox_is_read_again_and_the_ask_answered() {
    let run = |off: bool| {
        let c = person(0x77);
        let added = json!({ "act": "added", "did": c.id(), "at": 10 });
        let mut w = bee_world(&[added], &c);
        c.publish_member_with(&mut w.net, &[], false);
        let bag = contract_keys::code_hash(BAG);
        let mine = identity::inbox_address(&w.owner.did);
        let v = json!({ "kind": "history-ask", "space": hex(SPACE), "from": c.id(), "below": 5, "at": 1 }).to_string();
        let item = craftworks_bag_contract::grind(&mine, &identity::seal_to(&identity::inbox_public(&w.owner.data), v.as_bytes(), [0x77; 32]));
        crate::history_round::inbox(&mut w.h, &bag, &upkeep::id_of(&bag, &mine), &craftworks_bag_contract::encode(&mine, &[item]));
        let to_c = identity::inbox_address(&c.did);
        w.net.st.insert(id(BAG, &to_c), craftworks_bag_contract::encode(&to_c, &[]));
        let puts_to_c = |asked: &[Io]| asked.iter().filter(|io| matches!(io, Io::Put { code: Code::Bag, params, .. } if params.as_slice() == to_c.as_slice())).count();
        let mut asked = w.run();
        asked.extend(crate::door::pump(&mut w.h, Vec::new(), &mut |_, _, _| Vec::new()));
        assert!(upkeep::roster_kept(&w.h, &w.member, &SPACE).contains(&c.id()), "C listed: {:?}", w.said());
        assert_eq!(puts_to_c(&asked), 0, "no inbox key on C's card yet: not answered");
        // C's card on the network now names its inbox (its page's write); the node's copy of it held with no
        // subscription, no push (a page's word).
        let key = SigningKey::from_bytes(&c.data);
        let mut o = data::Open::new(TAIL, &key.verifying_key().to_bytes(), "card");
        o.public = true;
        let card = o.id_bytes();
        assert!(o.absorb(&w.net.st[&card]));
        let (seq, hh) = o.prepare_rows(&[(b"inbox".to_vec(), hex(identity::inbox_public(&c.data)).into_bytes())]).unwrap();
        let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
        o.commit(key.sign(&p.signed_message(false, seq, &hh)).to_bytes()).unwrap();
        w.net.seed_tail(&o);
        crate::door::subscribed(&mut w.h, &card, false);
        w.seen = w.net.st.clone();
        crate::history_round::NO_INBOX_REREAD.with(|f| f.set(off));
        let mut asked = Vec::new();
        for _ in 0..2 {
            // (A's PAGE OPEN — as on fz.)
            crate::door::page_here(&mut w.h);
            upkeep::mark(&mut w.h, vec![(w.member, SPACE)]);
            asked.extend(w.run());
            asked.extend(crate::door::pump(&mut w.h, Vec::new(), &mut |_, _, _| Vec::new()));
            asked.extend(crate::history_round::woke(&mut w.h, NOW));
            // (A page's request: the node's round and its own reads, answered by the network — ONE READ PATH.)
            let mut out = crate::node::page_asked(&mut w.h);
            for _ in 0..20 {
                if out.is_empty() {
                    break;
                }
                let mut next = Vec::new();
                for io in out {
                    let reply = w.net.answer(&io);
                    asked.push(io);
                    next.extend(upkeep::replied(&mut w.h, reply, NOW));
                }
                let (net, here) = crate::door::issue(&mut w.h, next);
                out = net;
                for r in here {
                    out.extend(upkeep::replied(&mut w.h, r, NOW));
                }
            }
            asked.extend(crate::history_round::woke(&mut w.h, NOW));
            w.seen = w.net.st.clone();
        }
        crate::history_round::NO_INBOX_REREAD.with(|f| f.set(false));
        (puts_to_c(&asked), w.said())
    };
    let (answered, said) = run(false);
    assert_eq!(answered, 1, "C's card read again, C answered once: {said:?}");
    // (ONE READ PATH: the stale copy came from a page's word — gone; with `NO_INBOX_REREAD` the node's own read answers C
    // too. The removed path's control is the group-check ban on a page-said copy.)
    let (answered, _) = run(true);
    assert_eq!(answered, 1, "no page-said copy: C answered by the node's own read even without the re-read");
}

/// conversation.js's `history-ask` branch (a member's ask answered with every epoch held, judged by `r.members()` — the
/// list as the page last replayed it, with NO whole test): the node answers from the list as last read WHOLE
/// (`picture::roster`), so an asker a SHORT read lists is NOT answered — a round whose writers bag names an account it
/// cannot read is short, and lists C without keeping it — and the round that reads the list whole answers C.
/// CONTROL (`NO_ANSWER`): a whole read, C listed, never answered.
#[test]
fn g2c3c_the_node_answers_an_asker_listed_whole_never_one_a_short_read_lists() {
    let run = |unread: bool, off: bool| {
        let c = person(0x83);
        let added = json!({ "act": "added", "did": c.id(), "at": 10 });
        let mut w = bee_world(&[added], &c);
        c.publish_member_with(&mut w.net, &[], true);
        if unread {
            // (The bag names X, whose key log is nowhere: its acts never read — every round short.)
            let x = person(0x84);
            let address = table::sealed_bag_address(&SPACE, "writers");
            let item = table::seal_open_item(&SPACE, &json!({ "w": hex(&[0x84; 32]), "did": x.id() }), [8; 12]);
            w.net.answer(&Io::Put { code: Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, &item)]) });
        }
        let bag = contract_keys::code_hash(BAG);
        let mine = identity::inbox_address(&w.owner.did);
        let v = json!({ "kind": "history-ask", "space": hex(&SPACE), "from": c.id(), "below": 5, "at": 1 }).to_string();
        let item = craftworks_bag_contract::grind(&mine, &identity::seal_to(&identity::inbox_public(&w.owner.data), v.as_bytes(), [0x83; 32]));
        crate::history_round::inbox(&mut w.h, &bag, &upkeep::id_of(&bag, &mine), &craftworks_bag_contract::encode(&mine, &[item]));
        let to_c = identity::inbox_address(&c.did);
        w.net.st.insert(id(BAG, &to_c), craftworks_bag_contract::encode(&to_c, &[]));
        let mut asked = Vec::new();
        for _ in 0..2 {
            let step = |w: &mut World| if off { with_switch(&crate::history_round::NO_ANSWER, || w.run()) } else { w.run() };
            asked.extend(step(&mut w));
            asked.extend(crate::door::pump(&mut w.h, Vec::new(), &mut |_, _, _| Vec::new()));
            asked.extend(if off { with_switch(&crate::history_round::NO_ANSWER, || crate::history_round::woke(&mut w.h, NOW)) } else { crate::history_round::woke(&mut w.h, NOW) });
        }
        let answered = asked.iter().filter(|io| matches!(io, Io::Put { code: Code::Bag, params, .. } if params.as_slice() == to_c.as_slice())).count();
        (answered, upkeep::roster_kept(&w.h, &w.member, &SPACE).contains(&c.id()), w.said())
    };
    let (answered, kept, said) = run(false, false);
    assert!(kept && answered == 1, "a whole read lists C, C answered once (answered {answered}): {said:?}");
    let (answered, kept, said) = run(true, false);
    assert!(!kept && answered == 0, "a short read (X named, unread): C not kept, not answered (answered {answered}): {said:?}");
    let (answered, kept, said) = run(false, true);
    assert!(kept && answered == 0, "control (`NO_ANSWER`): C listed whole, never answered: {said:?}");
}

/// conversation.js's `keepHistory` (a history answer's epochs held by a PAGE's `EpochHold` — which, deeper than the
/// node's mark, CLEARED it: live k90-kick-closed run5, "mark cleared by a page's deeper generation 55634267", the node
/// holding all three already): the node keeps the answer itself (`kept_history`, `hold_epoch`: the mark untouched).
/// CONTROL (`NO_KEEP`): nothing held.
#[test]
fn g2c3c_the_node_alone_keeps_a_history_answer_and_its_mark_stands() {
    let run = |off: bool| {
        let mut w = world(&[], &[]);
        assert!(identity::write_epoch(&mut w.h, &w.member, Some(SPACE), Some(0)));
        let bag = contract_keys::code_hash(BAG);
        let mine = identity::inbox_address(&w.owner.did);
        let deep = 5u64 << 24 | 1;
        let v = json!({ "kind": "history", "space": hex(&SPACE), "from": "did:craftec:Sender", "epochs": [[deep, "55".repeat(32)]], "at": 3 }).to_string();
        let item = craftworks_bag_contract::grind(&mine, &identity::seal_to(&identity::inbox_public(&w.owner.data), v.as_bytes(), [3; 32]));
        let state = craftworks_bag_contract::encode(&mine, &[item]);
        let inbox_id = upkeep::id_of(&bag, &mine);
        if off {
            with_switch(&crate::history_round::NO_KEEP, || crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &state));
        } else {
            crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &state);
        }
        (identity::epoch_secret(&w.h, &w.member, SPACE, deep), identity::latest_epoch(&w.h, &w.member, SPACE))
    };
    assert_eq!(run(false), (Some([0x55; 32]), Some(0)), "the epoch held by the node, its mark standing");
    assert_eq!(run(true).0, None, "control (`NO_KEEP`): nothing held");
}


/// …a NEWCOMER whose node has not kept the owner's inbox key (its rounds short — live k68-erase on 2373: C's asks reached
/// its own account alone, never A's inbox): the wake-up's step leaves it to the SPACE's ROUND (marked), which asks with
/// the inbox keys its read learns (`history_round::gap_ask`): D, the owner here, asked for every epoch below the one
/// missing; the record taken. CONTROL (`NO_GAP_ASK`): nothing asked.
#[test]
fn g2c3c_the_space_s_round_asks_for_a_missing_key_with_the_keys_its_read_learned() {
    let run = |off: bool| {
        let d = person(0x85);
        let mut w = world(&[], &[]);
        identity::upkeep_set_key_missing(&mut w.h, &w.member, &[(SPACE, 7)]);
        let roster: std::collections::BTreeSet<String> = [d.id()].into_iter().collect();
        let keys = vec![(d.id(), identity::inbox_public(&d.data))];
        let ask = |w: &mut World| crate::history_round::gap_ask(&mut w.h, &w.member, &SPACE, &roster, &d.id(), &keys, NOW);
        let io = if off { with_switch(&crate::history_round::NO_GAP_ASK, || ask(&mut w)) } else { ask(&mut w) };
        (asks_to(&io, &d), identity::upkeep_key_missing(&w.h, &w.member).is_empty())
    };
    assert_eq!(run(false), (vec![8], true), "the owner asked by the round, the record taken");
    assert!(run(true).0.is_empty(), "control (`NO_GAP_ASK`): nothing asked");
}

/// A SPACE NO LONGER THIS PERSON's IS THE NODE's WORD, from a WHOLE picture (G2c 3c/3d.3 — live upgrade gate and k90
/// extra2, 12-02: B's freshly reloaded PAGE judged a DM's list whole with its acts table open on 0 feeds while the
/// writers bag named 2, and forgot a DM it was listed in — "unlisted (list of 1, whole)"). The node's account (the
/// world's `owner` person, its device the node) in a space ANOTHER owns, its list naming nobody else, read whole:
/// `not-listed` said. CONTROLS: an act listing it (`added`) — not said; its own `join` there, NOT counted (a code no
/// invite made: a newcomer's entry resting on keys still to come) — not said; the picture SHORT (the owner's key log not
/// there: a listed member's devices unread) — not said.
#[test]
fn g2c3cd3_a_space_is_not_this_person_s_only_on_the_node_s_whole_picture() {
    let other = person(0x91);
    let said_then = |owners: &[serde_json::Value], mine: &[serde_json::Value], short: bool, later: &[serde_json::Value]| -> Vec<String> {
        let mut w = world(mine, &[]);
        let mut m = w.mandate();
        m.owner = other.id();
        let me = w.owner.id();
        identity::upkeep_set_mandate(&mut w.h, &w.member, &me, &[m]);
        // THE OWNER's DEVICE: its card (its member), its catalog, and its `pub-keyops` with the tree's root; the writers
        // bag naming it.
        let dev = SigningKey::from_bytes(&[0x9D; 32]);
        let cred = identity::credential(&other.did, &dev.verifying_key().to_bytes(), &other.mls_pub, &craftworks_account::owner_seed(&other.entropy).unwrap());
        other.publish_member(&mut w.net, &[cred]);
        let cat = table::table_name(&SPACE, "tables");
        let mut c = Feed::new(&dev, &cat, &cat, &[(0, S0)]);
        c.put(&table::table_name(&SPACE, "pub-keyops"), r#"{"b":1}"#);
        c.put(&table::table_name(&SPACE, "acts"), r#"{"b":1}"#);
        w.net.seed_tail(&c.o);
        let mut a = Feed::new(&dev, &table::table_name(&SPACE, "acts"), &blinded("acts"), &[(0, S0)]);
        for (i, act) in owners.iter().enumerate() {
            a.put(&format!("o{i}"), &act.to_string());
        }
        w.net.seed_tail(&a.o);
        let (_, root) = groups::Group::create(&SPACE, other.bee()).unwrap();
        let name = table::table_name(&SPACE, "pub-keyops");
        let mut k = Feed::new(&dev, &name, &name, &[]);
        k.o.public = true;
        k.put(&hex(&sha2_of(&root)), &hex(&root));
        w.net.seed_tail(&k.o);
        let address = table::sealed_bag_address(&SPACE, "writers");
        let item = table::seal_open_item(&SPACE, &json!({ "w": hex(&dev.verifying_key().to_bytes()), "did": other.id() }), [5; 12]);
        w.net.answer(&Io::Put { code: Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, &item)]) });
        // (This device's own entry names its account, as a page's write puts it: its acts are read.)
        let item = table::seal_open_item(&SPACE, &json!({ "w": hex(&w.member), "did": me }), [6; 12]);
        w.net.answer(&Io::Put { code: Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, &item)]) });
        if short {
            w.net.st.remove(&id(IDLOG, &other.did));
        }
        w.run();
        // (`later`: the owner's acts feed now as a later state naming none of what it named — a read of an earlier list.)
        if !later.is_empty() {
            let mut a = Feed::new(&dev, &table::table_name(&SPACE, "acts"), &blinded("acts"), &[(0, S0)]);
            for (i, act) in later.iter().enumerate() {
                a.put(&format!("o{i}"), &act.to_string());
            }
            w.net.seed_tail(&a.o);
            w.run();
        }
        w.said()
    };
    let said = |owners: &[serde_json::Value], mine: &[serde_json::Value], short: bool| said_then(owners, mine, short, &[]);
    let me = person(0x61).id();
    let not_listed = |s: &[String]| s.iter().filter(|x| x.starts_with("not-listed")).count();
    let s = said(&[], &[], false);
    assert_eq!(not_listed(&s), 1, "not on its list, read whole: said: {s:?}");
    let s = said(&[json!({ "act": "added", "did": me, "at": 10 })], &[], false);
    assert_eq!(not_listed(&s), 0, "control: listed — not said: {s:?}");
    let s = said(&[], &[json!({ "act": "join", "join": "code", "p": "00", "at": 12 })], false);
    assert_eq!(not_listed(&s), 0, "control: its own join there, not counted — not said: {s:?}");
    let s = with_switch(&crate::upkeep::keys_round::NO_ACTS_NAMED, || said(&[], &[json!({ "act": "join", "join": "code", "p": "00", "at": 12 })], false));
    assert_eq!(not_listed(&s), 1, "negative control (`NO_ACTS_NAMED`): the join there not looked at — said: {s:?}");
    let s = said(&[], &[], true);
    assert_eq!(not_listed(&s), 0, "control: a short picture — not said: {s:?}");
    // LISTED ONCE BY A WHOLE PICTURE, a later whole read without it (an earlier state of the list — the list drops an
    // account only by an act putting it out): never said. NEGATIVE CONTROL (`NO_LISTED_ONCE`): said.
    let notes = [json!({ "act": "note", "at": 30 }), json!({ "act": "note", "at": 31 })];
    let s = said_then(&[json!({ "act": "added", "did": me, "at": 10 })], &[], false, &notes);
    assert_eq!(not_listed(&s), 0, "listed once by a whole read: never said after: {s:?}");
    let s = with_switch(&crate::upkeep::keys_round::NO_LISTED_ONCE, || said_then(&[json!({ "act": "added", "did": me, "at": 10 })], &[], false, &notes));
    assert_eq!(not_listed(&s), 1, "negative control (`NO_LISTED_ONCE`): said: {s:?}");
}

/// RECOVERY (12-09, gate-3 run 3: a v465 page forgot both of B's spaces — "no tree (its owner's key operations read
/// empty)" — and the next build brought neither back). A space this account KNOWS OF and does not list, handed to its node
/// as `identity::MANDATE_KNOWN`: judged from the node's WHOLE picture — `listed` when its list names this account (the
/// page puts it back on that word), `not-listed` when an act put it out (a real kick: it stays out) — and nothing else
/// decided there (no tree entered). CONTROLS: the same space handed as one of its list — never `listed` (the word is the
/// known space's only); the picture short — neither said.
#[test]
fn recovery_a_known_space_is_judged_listed_only_on_the_node_s_whole_picture() {
    let other = person(0x91);
    let said = |owners: &[serde_json::Value], known: bool, short: bool| -> Vec<String> {
        let mut w = world(&[], &[]);
        let mut m = w.mandate();
        m.owner = other.id();
        if known {
            m.state = identity::MANDATE_KNOWN.to_vec();
        }
        let me = w.owner.id();
        identity::upkeep_set_mandate(&mut w.h, &w.member, &me, &[m]);
        let dev = SigningKey::from_bytes(&[0x9D; 32]);
        let cred = identity::credential(&other.did, &dev.verifying_key().to_bytes(), &other.mls_pub, &craftworks_account::owner_seed(&other.entropy).unwrap());
        other.publish_member(&mut w.net, &[cred]);
        let cat = table::table_name(&SPACE, "tables");
        let mut c = Feed::new(&dev, &cat, &cat, &[(0, S0)]);
        c.put(&table::table_name(&SPACE, "pub-keyops"), r#"{"b":1}"#);
        c.put(&table::table_name(&SPACE, "acts"), r#"{"b":1}"#);
        w.net.seed_tail(&c.o);
        let mut a = Feed::new(&dev, &table::table_name(&SPACE, "acts"), &blinded("acts"), &[(0, S0)]);
        for (i, act) in owners.iter().enumerate() {
            a.put(&format!("o{i}"), &act.to_string());
        }
        w.net.seed_tail(&a.o);
        let (_, root) = groups::Group::create(&SPACE, other.bee()).unwrap();
        let name = table::table_name(&SPACE, "pub-keyops");
        let mut k = Feed::new(&dev, &name, &name, &[]);
        k.o.public = true;
        k.put(&hex(&sha2_of(&root)), &hex(&root));
        w.net.seed_tail(&k.o);
        let address = table::sealed_bag_address(&SPACE, "writers");
        let item = table::seal_open_item(&SPACE, &json!({ "w": hex(&dev.verifying_key().to_bytes()), "did": other.id() }), [5; 12]);
        w.net.answer(&Io::Put { code: Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, &item)]) });
        let item = table::seal_open_item(&SPACE, &json!({ "w": hex(&w.member), "did": me }), [6; 12]);
        w.net.answer(&Io::Put { code: Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, &item)]) });
        if short {
            w.net.st.remove(&id(IDLOG, &other.did));
        }
        w.run();
        w.said()
    };
    let me = person(0x61).id();
    let n = |s: &[String], step: &str| s.iter().filter(|x| x.split(':').next() == Some(step)).count();
    let added = json!({ "act": "added", "did": me, "at": 10 });
    let s = said(&[added.clone()], true, false);
    assert_eq!(n(&s, "listed"), 1, "known of, on its list read whole: `listed` — said: {s:?}");
    assert_eq!(n(&s, "not-listed") + n(&s, "keys-reconciled"), 0, "known of: nothing else decided: {s:?}");
    let s = said(&[added.clone(), json!({ "act": "remove", "did": me, "at": 20 })], true, false);
    assert_eq!(n(&s, "listed"), 0, "control: put out by an act (a real kick) — never `listed`: {s:?}");
    assert_eq!(n(&s, "not-listed"), 1, "the kick said: {s:?}");
    let s = said(&[added.clone()], false, false);
    assert_eq!(n(&s, "listed"), 0, "control: a space of its list — the word is the known space's only: {s:?}");
    let s = said(&[added], true, true);
    assert_eq!(n(&s, "listed") + n(&s, "not-listed"), 0, "control: a short picture — neither said: {s:?}");
}

// ---- G2c 4a: THE NODE WRITES ACTS (`acts`; the page's `publish`, `keepListed`, `lapse` before) ----

/// The owner device's `pub-acts` rows, as a reader outside takes them: key → act.
fn owner_public_acts(w: &World) -> BTreeMap<String, serde_json::Value> {
    let name = table::table_name(&SPACE, "pub-acts");
    let mut o = data::Open::new(TAIL, &w.member, &name);
    o.public = true;
    let Some(st) = w.net.st.get(&o.id_bytes()) else { return BTreeMap::new() };
    o.absorb(st);
    let Ok(data::Step::Ready(rows)) = o.opened() else { panic!("the feed reads") };
    rows.iter()
        .filter_map(|(k, env)| Some((String::from_utf8(k.clone()).ok()?, serde_json::from_slice(&craftworks_feed::open(env)?.value?).ok()?)))
        .collect()
}
fn with_flag<T>(flag: &'static std::thread::LocalKey<std::cell::Cell<bool>>, f: impl FnOnce() -> T) -> T {
    flag.with(|x| x.set(true));
    let out = f();
    flag.with(|x| x.set(false));
    out
}
/// The Discover item PUT (index.js `listSpace`'s bag): its payloads, as asked.
/// …and Discover's bag there (made by a page: `index.openPointers`) — a write into a bag this node does not hold is read
/// first (`door::hold_first`).
fn with_discover(mut w: World) -> World {
    let address = crate::acts::pointers_address("discover:spaces");
    w.net.st.insert(id(BAG, &address), craftworks_bag_contract::encode(&address, &[]));
    w
}
/// The door's held-back bag writes released (`door::pump`, `lib.rs`'s each run: the bag read since).
fn release(w: &mut World) -> Vec<Io> {
    let none = &mut |_: &mut Secrets, _: [u8; 32], _: Option<Vec<u8>>| Vec::<Io>::new();
    crate::door::pump(&mut w.h, Vec::new(), none)
}
fn discover_puts(asked: &[Io]) -> Vec<Io> {
    let address = crate::acts::pointers_address("discover:spaces");
    asked.iter().filter(|x| matches!(x, Io::Put { code: Code::Bag, params, .. } if params[..] == address[..])).cloned().collect()
}

/// THE ROSTER PUBLIC AND THE SPACE IN DISCOVER, BY THE OWNER's NODE (G2c 4a — upkeep.js `r.publish()` once a page and
/// roles.js `keepListed` hourly, before: with no page open, a space made public on another device stayed unlisted and its
/// roster sealed). The owner's acts — the space made public (`policy join anyone`) and B added — in its SEALED acts: its
/// node copies both into its PUBLIC acts (each with its own key and bytes), and PUTs the space's Discover item (the page's
/// bytes). The next round: nothing more (what it wrote counts; the item already put today). CONTROLS: `NO_PUBLISH` —
/// nothing public; `NO_LISTING` — no Discover PUT; a space NOT public — neither.
#[test]
fn g2c4a_a_public_spaces_roster_and_listing_are_its_owners_nodes() {
    let b = person(0x71);
    let public = json!({ "act": "policy", "path": "", "action": "join", "who": "anyone", "at": 5 });
    let added = json!({ "act": "added", "did": b.id(), "at": 10 });
    let mut w = with_discover(bee_world(&[public.clone(), added.clone()], &b));
    let mut asked = w.run();
    let got = owner_public_acts(&w);
    // (A list this node has not read yet is read first — which of its bags has room — and written on the next round; once
    // read, the bag stays held: a later listing goes at once.)
    assert!(discover_puts(&asked).is_empty(), "read before it is written");
    asked.extend([w.run(), release(&mut w)].concat());
    assert_eq!(got.get("a0"), Some(&public), "the policy act copied with its key and bytes: {got:?} {:?}", w.said());
    assert_eq!(got.get("a1"), Some(&added), "B's add copied: {got:?}");
    let puts = discover_puts(&asked);
    assert_eq!(puts.len(), 1, "the space listed in Discover once");
    let Io::Put { state, .. } = &puts[0] else { unreachable!() };
    let want = format!("{{\"id\":\"{}\",\"name\":\"Makers\",\"kind\":\"server\",\"governance\":{{\"owner\":\"{}\",\"nonce\":null}}}}", hex(&SPACE), w.owner.id());
    assert!(state.windows(want.len()).any(|x| x == want.as_bytes()), "index.js listSpace's bytes");
    w.net.answer(&puts[0]);
    let again = [w.run(), release(&mut w)].concat();
    assert_eq!(owner_public_acts(&w).len(), 2, "nothing more published");
    assert!(discover_puts(&again).is_empty(), "there: not sent again that day");
    assert!(!again.iter().any(|x| matches!(x, Io::Update { .. } | Io::Put { code: Code::Tail, .. })), "no write the next round: {again:?}");

    // CONTROLS.
    let mut c = with_discover(bee_world(&[public.clone(), added.clone()], &b));
    let asked = with_flag(&crate::acts::NO_PUBLISH, || [c.run(), c.run(), release(&mut c)].concat());
    assert!(owner_public_acts(&c).is_empty(), "control (`NO_PUBLISH`): nothing public");
    assert_eq!(discover_puts(&asked).len(), 1);
    let mut c = with_discover(bee_world(&[public, added.clone()], &b));
    let asked = with_flag(&crate::acts::NO_LISTING, || [c.run(), c.run(), release(&mut c)].concat());
    assert!(discover_puts(&asked).is_empty(), "control (`NO_LISTING`): not listed");
    let mut c = with_discover(bee_world(&[added], &b));
    let asked = [c.run(), c.run(), release(&mut c)].concat();
    assert!(owner_public_acts(&c).is_empty() && discover_puts(&asked).is_empty(), "control: a space not public — neither");
}

/// ONE WHO JOINED BY A CODE, FOR A READER OUTSIDE (12-24, Blog's visitor saw the owner's articles alone): C's `join`
/// counts here by its invite, which is never public. The owner's node vouches for it beside its copies; the replay of
/// what a reader outside has — the public acts, their writers — lists C, and nothing public names the code. The next
/// round: nothing more. A space from before the upgrade is this test's own: C joined, nothing vouched, nobody joins
/// again. CONTROLS: `NO_VOUCH` — C not listed; a space NOT public — nothing written.
#[test]
fn a_joiner_by_code_is_vouched_for_by_its_owners_node() {
    const CODE: &str = "abcd-efgh-1234-5678";
    let run = |public: bool| {
        let (b, c) = (person(0x71), person(0x76));
        let mut acts = vec![json!({ "act": "added", "did": b.id(), "at": 10 }), json!({ "act": "invite", "code": CODE, "uses": 1, "at": 11 })];
        if public {
            acts.push(json!({ "act": "policy", "path": "text", "action": "read", "who": "anyone", "at": 5 }));
        }
        let mut w = bee_world(&acts, &b);
        let dev = SigningKey::from_bytes(&[0xC5; 32]);
        let cred = identity::credential(&c.did, &dev.verifying_key().to_bytes(), &c.mls_pub, &craftworks_account::owner_seed(&c.entropy).unwrap());
        c.publish_member(&mut w.net, &[cred]);
        let ep = [(0u64, S0)];
        let cat = table::table_name(&SPACE, "tables");
        let mut cc = Feed::new(&dev, &cat, &cat, &ep);
        cc.put(&table::table_name(&SPACE, "acts"), r#"{"b":1}"#);
        w.net.seed_tail(&cc.o);
        let mut ca = Feed::new(&dev, &table::table_name(&SPACE, "acts"), &blinded("acts"), &ep);
        ca.put("j0", &json!({ "act": "join", "join": "code", "p": craftworks_gov::join_proof(CODE, &c.id()), "at": 12 }).to_string());
        w.net.seed_tail(&ca.o);
        let address = table::sealed_bag_address(&SPACE, "writers");
        let item = table::seal_open_item(&SPACE, &json!({ "w": hex(&dev.verifying_key().to_bytes()), "did": c.id() }), [3; 12]);
        w.net.answer(&Io::Put { code: Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, &item)]) });
        for _ in 0..3 {
            w.run();
        }
        let first = owner_public_acts(&w);
        w.run();
        assert_eq!(owner_public_acts(&w), first, "vouched once");
        (first, w.owner.id(), c.id(), w.said())
    };
    // (Outside: only the owner's device is known, as the space's id proves it.)
    let outside = |got: &BTreeMap<String, serde_json::Value>, owner: &str| {
        let rows: Vec<craftworks_gov::Row> = got.iter().map(|(k, v)| craftworks_gov::Row { id: k.clone(), value: v.to_string(), writer: Some("w0".into()) }).collect();
        craftworks_gov::Gov::replay(&rows, &[("w0".to_string(), owner.to_string())].into_iter().collect(), Some(owner), NOW as f64).roster
    };
    let (got, owner, c, said) = run(true);
    assert!(outside(&got, &owner).contains(&c), "C listed outside: {got:?} {said:?}");
    assert!(!format!("{got:?}").contains(CODE) && !got.values().any(|a| a["act"] == "invite"), "no code, no invite: {got:?}");
    let (got, owner, c, _) = with_flag(&crate::acts::NO_VOUCH, || run(true));
    assert!(got.len() >= 2 && !outside(&got, &owner).contains(&c), "control (`NO_VOUCH`): {got:?}");
    let (got, ..) = run(false);
    assert!(got.is_empty(), "control: a space not public — nothing: {got:?}");
}

/// A DISCOVER ITEM THAT DID NOT LAND IS SENT AGAIN (12-24: marked listed when sent; the write was lost and the space was
/// in no Discover till the next day). Its PUT lost: sent again within a few wake-ups, less and less often; landed: seen,
/// and never again that day. The same with the bag NOT THERE at first (a new network — a page makes it). CONTROL
/// (`LISTED_ONCE_SENT`): once, then nothing.
#[test]
fn a_discover_item_that_did_not_land_is_sent_again() {
    let b = person(0x71);
    let public = json!({ "act": "policy", "path": "", "action": "join", "who": "anyone", "at": 5 });
    // (`lands`: the first of its PUTs that reaches the network; none before it.)
    let sent = |bag_from: usize, lands: usize| {
        let mut w = bee_world(&[public.clone()], &b);
        let mut puts = Vec::new();
        for i in 0..60 {
            if i == bag_from {
                w = with_discover(w);
            }
            // (`run` answers every PUT; one that is LOST leaves the bag on the network as it was.)
            let bag = id(BAG, &crate::acts::pointers_address("discover:spaces"));
            let before = w.net.st.get(&bag).cloned();
            let asked = [w.run(), release(&mut w)].concat();
            for x in discover_puts(&asked) {
                puts.push(i);
                match &before {
                    Some(st) if puts.len() < lands => drop(w.net.st.insert(bag, st.clone())),
                    _ => drop(w.net.answer(&x)),
                }
            }
        }
        puts
    };
    let lost = sent(0, 3);
    assert_eq!(lost.len(), 3, "sent until it landed, then no more: {lost:?}");
    assert!(lost[2] <= 10, "soon: {lost:?}");
    // (Each `run` here is 10 wake-ups: 60 of them, 10 hours.)
    let never = sent(0, usize::MAX);
    assert!((8..=16).contains(&never.len()) && never.windows(2).skip(4).all(|w| w[1] - w[0] >= 6), "never landing: less and less often: {never:?}");
    let late = sent(30, 1);
    assert!(!late.is_empty() && late[0] >= 30, "the bag there late: {late:?}");
    let once = with_flag(&crate::acts::LISTED_ONCE_SENT, || sent(0, 3));
    assert_eq!(once.len(), 1, "control (`LISTED_ONCE_SENT`): {once:?}");
}

/// DISCOVER's LIST PAST ONE BAG (12-25: a bag keeps 1,024 items, the most-worked, whoever's: past that a space's item was
/// taken in and dropped again, or put another's out). Its first bag FULL: this space's item goes to the next — once that
/// is there (a page makes it) — and nothing of the first is put out; in it, it is seen and not sent again that day. In a
/// FULL first bag already: found there, never sent to the next. CONTROL (`ONE_LISTING_BAG`): sent into the full one.
#[test]
fn a_space_is_listed_past_a_full_discover_bag() {
    let b = person(0x71);
    let public = json!({ "act": "policy", "path": "", "action": "join", "who": "anyone", "at": 5 });
    let addr = crate::acts::listing_address;
    let bag_puts = |asked: &[Io], k: u32| asked.iter().filter(|x| matches!(x, Io::Put { code: Code::Bag, params, .. } if params[..] == addr(k)[..])).count();
    let others = |n: usize| -> Vec<Vec<u8>> { (0..n).map(|i| craftworks_bag_contract::grind(&addr(0), format!("other space {i}").as_bytes())).collect() };
    let full = others(craftworks_bag_contract::ITEMS_MAX);
    // → the PUTs into the first bag and the second, and the first bag after.
    let run = |first: &[Vec<u8>], second_from: usize| {
        let mut w = bee_world(&[public.clone()], &b);
        w.net.st.insert(id(BAG, &addr(0)), craftworks_bag_contract::encode(&addr(0), first));
        let (mut zero, mut one) = (Vec::new(), Vec::new());
        for i in 0..20 {
            if i == second_from {
                w.net.st.insert(id(BAG, &addr(1)), craftworks_bag_contract::encode(&addr(1), &[]));
            }
            let asked = [w.run(), release(&mut w)].concat();
            zero.extend(vec![i; bag_puts(&asked, 0)]);
            one.extend(vec![i; bag_puts(&asked, 1)]);
            for x in asked.iter().filter(|x| matches!(x, Io::Put { code: Code::Bag, .. })) {
                w.net.answer(x);
            }
        }
        (zero, one, w.net.st[&id(BAG, &addr(0))].clone())
    };
    let kept = |st: &[u8]| craftworks_bag_contract::read(&addr(0), st).unwrap().iter().filter(|x| full.contains(x)).count();
    let (zero, one, st) = run(&full, 0);
    assert!(zero.is_empty() && one.len() == 1, "in the second bag, once: {zero:?} {one:?}");
    assert_eq!(kept(&st), full.len(), "nobody put out of the first");
    let (zero, one, _) = run(&full, 8);
    assert!(zero.is_empty() && one.len() == 1 && one[0] >= 8, "the second made late: {zero:?} {one:?}");
    // (Its own item, as its node writes it, among a full bag's: sent once there, as each day's is.)
    let mine = {
        let mut w = with_discover(bee_world(&[public.clone()], &b));
        let asked = [w.run(), w.run(), release(&mut w)].concat();
        let Io::Put { state, .. } = &discover_puts(&asked)[0] else { unreachable!() };
        craftworks_bag_contract::read(&addr(0), state).unwrap().remove(0)
    };
    let with_mine: Vec<_> = others(craftworks_bag_contract::ITEMS_MAX - 1).into_iter().chain([mine]).collect();
    let (zero, one, _) = run(&with_mine, 0);
    assert!(zero.len() == 1 && one.is_empty(), "listed there already: {zero:?} {one:?}");
    let (zero, one, _) = with_flag(&crate::acts::ONE_LISTING_BAG, || run(&full, 0));
    assert!(!zero.is_empty() && one.is_empty(), "control (`ONE_LISTING_BAG`): {zero:?} {one:?}");
}

/// A LEVEL GROUP's LAPSED MEMBER PUT OUT BY A MEMBER's NODE (G2c 4a — conversation.js `lapse`, every upkeep pass of an
/// open page, before): a level group (`policy join level:pro`), B listed, B's card read naming no contribution (free):
/// the node writes `lapsed` B — keyed by B and the act that listed B (`acts::key`) — and B is out of the list; the next
/// rounds take B out of the tree (its remover the lapse's author). CONTROLS: `NO_LAPSE` — nothing; B's card reaching the
/// level — nothing.
#[test]
fn g2c4a_a_level_groups_lapsed_member_is_put_out_by_a_members_node() {
    let b = person(0x72);
    let level = json!({ "act": "policy", "path": "", "action": "join", "who": "level:pro", "at": 5 });
    let added = json!({ "act": "added", "did": b.id(), "at": 10 });
    let mut w = bee_world(&[level.clone(), added.clone()], &b);
    w.run();
    let got = owner_public_acts(&w);
    let k = crate::acts::key("lapsed", &b.id(), "a1");
    assert_eq!(got.get(&k).and_then(|a| a["act"].as_str()), Some("lapsed"), "B lapsed, keyed by B and its listing: {got:?} {:?}", w.said());
    assert_eq!(got.get(&k).and_then(|a| a["did"].as_str()), Some(b.id().as_str()));
    assert_eq!(got.len(), 1, "one act (a level group is not public: nothing else published)");
    for _ in 0..3 {
        w.run();
    }
    assert_eq!(owner_public_acts(&w).len(), 1, "lapsed once");
    let ops = owner_ops(&w);
    let (n, _) = merged(&w.owner, &ops).current_now().expect("a single head");
    assert!(!merged(&b, &ops).generations().iter().any(|(x, _)| *x == n), "B out of the tree: {:?}", w.said());

    // CONTROLS.
    let mut c = bee_world(&[level.clone(), added.clone()], &b);
    with_flag(&crate::acts::NO_LAPSE, || c.run());
    assert!(owner_public_acts(&c).is_empty(), "control (`NO_LAPSE`): B stays");
    let rich = person(0x73);
    let mut c = bee_world(&[level, json!({ "act": "added", "did": rich.id(), "at": 10 })], &rich);
    // (Its card with a running contribution of 1000 over 30 days, made today: VIP, past PRO.)
    let key = SigningKey::from_bytes(&rich.data);
    let mut o = data::Open::new(TAIL, &key.verifying_key().to_bytes(), "card");
    o.public = true;
    assert!(o.absorb(&c.net.st[&o.id_bytes()]));
    let (seq, h) = o.prepare(vec![tail::Op::Set { key: b"contrib".to_vec(), value: json!([{ "at": NOW, "amount": 1000, "days": 30 }]).to_string().into_bytes() }]).unwrap();
    let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
    o.commit(key.sign(&p.signed_message(false, seq, &h)).to_bytes()).unwrap();
    c.net.seed_tail(&o);
    c.run();
    assert!(owner_public_acts(&c).is_empty(), "control: a card reaching the level — nobody lapsed: {:?}", c.said());
}

/// EVERY ELIGIBLE NODE AT ONCE, ONE ACT (owner rule: no rank or turn; outputs converge): the owner's node and member C's,
/// deciding on the same picture, write the SAME row key for B's lapse — merged, one act; the replay of both counts one.
/// MUTANT `DRAWN_KEYS` (a page's `newId`): two keys — two rows.
#[test]
fn g2c4a_two_members_nodes_lapsing_one_member_write_one_act() {
    use craftworks_gov::{Gov, Row};
    let (o, b, c) = ("did:key:owner".to_string(), "did:key:b".to_string(), "did:key:c".to_string());
    let rows = vec![
        Row { id: "a0".into(), value: json!({ "act": "policy", "path": "", "action": "join", "who": "level:pro", "at": 5 }).to_string(), writer: Some("w0".into()) },
        Row { id: "a1".into(), value: json!({ "act": "added", "did": b, "at": 10 }).to_string(), writer: Some("w0".into()) },
        Row { id: "a2".into(), value: json!({ "act": "added", "did": c, "at": 11 }).to_string(), writer: Some("w0".into()) },
    ];
    let writers: BTreeMap<String, String> = [("w0", &o), ("w1", &b), ("w2", &c)].into_iter().map(|(w, d)| (w.to_string(), d.clone())).collect();
    let gov = Gov::replay(&rows, &writers, Some(&o), NOW as f64);
    let rich = Some(json!([{ "at": NOW, "amount": 1000, "days": 30 }]).to_string().into_bytes());
    let contrib = vec![(b.clone(), None), (c.clone(), rich)];
    let none = BTreeMap::new();
    let decide = |me: &str| crate::acts::lapsed(&crate::acts::Inputs { gov: &gov, me, sealed: &none, public: &none, contrib: &contrib, now_ms: NOW });
    let (by_owner, by_c) = (decide(&o), decide(&c));
    assert_eq!(by_owner.len(), 1, "B lapsed (C reaches the level)");
    assert_eq!(by_owner.iter().map(|x| &x.0).collect::<Vec<_>>(), by_c.iter().map(|x| &x.0).collect::<Vec<_>>(), "one key from either node");
    let replay = |acts: &[(Vec<u8>, Option<Vec<u8>>, &str)]| {
        let mut all = rows.clone();
        let mut seen = std::collections::BTreeSet::new();
        for (k, v, w) in acts {
            if seen.insert(k.clone()) {
                all.push(Row { id: String::from_utf8(k.clone()).unwrap(), value: String::from_utf8(v.clone().unwrap()).unwrap(), writer: Some(w.to_string()) });
            }
        }
        Gov::replay(&all, &writers, Some(&o), NOW as f64)
    };
    let both = [(by_owner[0].0.clone(), by_owner[0].1.clone(), "w0"), (by_c[0].0.clone(), by_c[0].1.clone(), "w2")];
    let g = replay(&both);
    assert!(!g.roster.contains(&b) && g.counted.iter().filter(|a| a["act"] == "lapsed").count() == 1, "one lapse counts, B out");
    // MUTANT: drawn keys — two rows.
    crate::acts::DRAWN_KEYS.with(|x| x.set(0x1234));
    let k1 = decide(&o);
    crate::acts::DRAWN_KEYS.with(|x| x.set(0x9876));
    let k2 = decide(&c);
    crate::acts::DRAWN_KEYS.with(|x| x.set(0));
    assert_ne!(k1[0].0, k2[0].0, "mutant (`DRAWN_KEYS`): two nodes, two rows");
}

/// A LEVEL RUNNING OUT BY TIME ALONE IS JUDGED AGAIN (G2c 4a — the page's `lapse` ran on every pass of an open page; a
/// node's round runs on a changed input, and a contribution's last day passing changes none): B's only contribution
/// ends TODAY — the space is judged again soon (`acts::lapse_ends_today` → `upkeep::stand`); TOMORROW B's card no longer
/// reaches the level and B lapses. CONTROLS: a contribution ending tomorrow — not yet; one ending today in a group that is
/// not a level group — nothing.
#[test]
fn g2c4a_a_level_running_out_by_time_alone_is_judged_again() {
    use craftworks_gov::{Gov, Row};
    let (o, b) = ("did:key:owner".to_string(), "did:key:b".to_string());
    let rows = |who: &str| {
        vec![
            Row { id: "a0".into(), value: json!({ "act": "policy", "path": "", "action": "join", "who": who, "at": 5 }).to_string(), writer: Some("w0".into()) },
            Row { id: "a1".into(), value: json!({ "act": "added", "did": b, "at": 10 }).to_string(), writer: Some("w0".into()) },
        ]
    };
    let writers: BTreeMap<String, String> = [("w0", &o), ("w1", &b)].into_iter().map(|(w, d)| (w.to_string(), d.clone())).collect();
    const DAY: u64 = 86_400_000;
    let today = NOW / DAY * DAY;
    // (1000 over 30 days from 29 days ago: its last day is today.)
    let ending = |days_ago: u64| vec![(b.clone(), Some(json!([{ "at": today - days_ago * DAY, "amount": 1000, "days": 30 }]).to_string().into_bytes()))];
    let none = BTreeMap::new();
    let at = |who: &str, contrib: &[(String, Option<Vec<u8>>)], now: u64| {
        let gov = Gov::replay(&rows(who), &writers, Some(&o), now as f64);
        let i = crate::acts::Inputs { gov: &gov, me: &o, sealed: &none, public: &none, contrib, now_ms: now };
        (crate::acts::lapse_ends_today(&i), crate::acts::lapsed(&i).len())
    };
    assert_eq!(at("level:pro", &ending(29), NOW), (true, 0), "ends today: judged again, not lapsed yet");
    assert_eq!(at("level:pro", &ending(29), NOW + DAY), (false, 1), "tomorrow: lapsed");
    assert_eq!(at("level:pro", &ending(28), NOW), (false, 0), "control: ends tomorrow — not yet");
    assert_eq!(at("anyone", &ending(29), NOW), (false, 0), "control: not a level group — nothing");
}

// ---- G2c 4a: GROUPS KEPT TO THEIR SPACE BY THE NODE (`acts::kept`; share.js `keepAll`, conversation.js `keepReaders`
// before) ----

const PARENT: [u8; 32] = [0x5e; 32];
/// The world's space made a GROUP of `PARENT` (its mandate's `group`), the parent's view as its round keeps it.
fn as_group(mut w: World, group: &str, view: Option<crate::acts::GroupView>) -> World {
    let (me, mut spaces) = identity::upkeep_mandate(&w.h, &w.member).unwrap();
    spaces[0].group = Some(group.to_string());
    identity::upkeep_set_mandate(&mut w.h, &w.member, &me, &spaces);
    if let Some(v) = view {
        crate::upkeep::keys_round::set_group_view(&mut w.h, &w.member, &PARENT, &v);
    }
    w
}
fn view(roster: &[&str]) -> crate::acts::GroupView {
    crate::acts::GroupView { roster: roster.iter().map(|d| d.to_string()).collect(), ..Default::default() }
}

/// A SHARE KEPT TO ITS SPACE BY ITS OWNER's NODE (share.js `keepAll` every 10 minutes of an open page, before): a share of
/// a space's item (`item:<space>/<id>`), B on it, the space's list (as its round last read it whole) no longer naming B:
/// the share's owner's node writes `remove` B — keyed by B and the act that listed B — and B is out of the share's tree.
/// The next rounds: nothing more. CONTROLS: `NO_GROUP_KEEP` — B stays; the space naming B — nothing; the space sharing
/// with anyone (`share/with`) — nothing; no view of the space read yet — nothing (never a share emptied on no picture).
#[test]
fn g2c4a_a_share_is_kept_to_its_space_by_its_owners_node() {
    let b = person(0x74);
    let added = json!({ "act": "added", "did": b.id(), "at": 10 });
    let key = format!("item:{}/x1", hex(&PARENT));
    let w = bee_world(&[added.clone()], &b);
    let me = w.owner.id();
    let mut w = as_group(w, &key, Some(view(&[&me])));
    w.run();
    let got = owner_public_acts(&w);
    let k = crate::acts::key("remove", &b.id(), "a0");
    assert_eq!(got.get(&k).and_then(|a| a["act"].as_str()), Some("remove"), "B taken off, keyed by B and its listing: {got:?} {:?}", w.said());
    assert_eq!(got.get(&k).and_then(|a| a["did"].as_str()), Some(b.id().as_str()));
    for _ in 0..3 {
        w.run();
    }
    assert_eq!(owner_public_acts(&w).len(), 1, "removed once");
    let ops = owner_ops(&w);
    let (n, _) = merged(&w.owner, &ops).current_now().expect("a single head");
    assert!(!merged(&b, &ops).generations().iter().any(|(x, _)| *x == n), "B out of the share's tree: {:?}", w.said());

    // CONTROLS.
    let c = |v: Option<crate::acts::GroupView>| {
        let mut c = as_group(bee_world(&[added.clone()], &b), &key, v);
        c.run();
        owner_public_acts(&c)
    };
    let mut cw = as_group(bee_world(&[added.clone()], &b), &key, Some(view(&[&me])));
    with_flag(&crate::acts::NO_GROUP_KEEP, || cw.run());
    assert!(owner_public_acts(&cw).is_empty(), "control (`NO_GROUP_KEEP`): B stays");
    assert!(c(Some(view(&[&me, &b.id()]))).is_empty(), "control: the space naming B — nothing");
    assert!(c(Some(crate::acts::GroupView { share_anyone: true, ..view(&[&me]) })).is_empty(), "control: shared with anyone — nothing");
    assert!(c(None).is_empty(), "control: no view of its space yet — nothing");
    // (…and its space's round MARKED, to keep the view: the share kept on its next round, not on a later pass.)
    let mut cw = as_group(bee_world(&[added.clone()], &b), &key, None);
    cw.run();
    assert!(crate::upkeep::marked_now(&cw.h).contains(&(cw.member, PARENT)), "no view: its space marked");
}

/// AN AUDIENCE KEPT TO ITS SPACE BY ITS MAKER's NODE (conversation.js `keepReaders` every upkeep pass, before): an
/// audience (`audience:<space>/<who>`) whose space now passes B for its `who`: the maker's node writes `added` B (keyed by
/// B and the act that last put B out: none) and TELLS B (an `invited` item sealed to B's inbox key in B's inbox — the
/// same bytes from every node). CONTROLS: `NO_GROUP_KEEP` — nothing; B not passing — nothing; B passing but without an
/// inbox key read — added, not told.
#[test]
fn g2c4a_an_audience_is_kept_to_its_space_by_its_makers_node() {
    let b = person(0x75);
    let key = format!("audience:{}/role:editor", hex(&PARENT));
    let inbox = [0x42u8; 32];
    let passes = |dids: Vec<String>, told: bool| {
        let mut v = view(&[]);
        v.passes.insert("role:editor".into(), dids);
        if told {
            v.inbox.insert(b.id(), hex(&inbox));
        }
        v
    };
    let to = identity::inbox_address(&craftworks_account::did_bytes(&b.id()).unwrap());
    // (B's inbox, made by B's page: a write into a bag this node does not hold is read first — `door::hold_first`.)
    let with_inbox = |mut w: World| {
        w.net.st.insert(id(BAG, &to), craftworks_bag_contract::encode(&to, &[]));
        w
    };
    let w = with_inbox(bee_world(&[], &b));
    let me = w.owner.id();
    let mut w = as_group(w, &key, Some(passes(vec![me.clone(), b.id()], true)));
    let mut asked = w.run();
    asked.extend(release(&mut w));
    let got = owner_public_acts(&w);
    let k = crate::acts::key("added", &b.id(), "");
    assert_eq!(got.get(&k).and_then(|a| a["act"].as_str()), Some("added"), "B added: {got:?} {:?}", w.said());
    let told: Vec<&Io> = asked.iter().filter(|x| matches!(x, Io::Put { code: Code::Bag, params, .. } if params[..] == to[..])).collect();
    assert_eq!(told.len(), 1, "B told, once: {asked:?}");
    let (me2, spaces) = identity::upkeep_mandate(&w.h, &w.member).unwrap();
    let _ = me2;
    assert_eq!(Some(told[0].clone()), crate::acts::tell(&spaces[0], &b.id(), &inbox, &me), "the same bytes from any node");

    // CONTROLS.
    let run = |v: crate::acts::GroupView, flag: bool| {
        let mut c = as_group(with_inbox(bee_world(&[], &b)), &key, Some(v));
        let asked = if flag { with_flag(&crate::acts::NO_GROUP_KEEP, || [c.run(), release(&mut c)].concat()) } else { [c.run(), release(&mut c)].concat() };
        (owner_public_acts(&c), asked.iter().filter(|x| matches!(x, Io::Put { code: Code::Bag, params, .. } if params[..] == to[..])).count())
    };
    let (acts, told) = run(passes(vec![me.clone(), b.id()], true), true);
    assert!(acts.is_empty() && told == 0, "control (`NO_GROUP_KEEP`): nothing");
    let (acts, told) = run(passes(vec![me.clone()], true), false);
    assert!(acts.is_empty() && told == 0, "control: B not passing — nothing");
    let (acts, told) = run(passes(vec![me.clone(), b.id()], false), false);
    assert!(acts.contains_key(&k) && told == 0, "control: no inbox key read — added, not told");
}

/// EVERY ELIGIBLE NODE AT ONCE, ONE ACT (owner rule): an audience's MAKER and an ADMIN of it (one who may invite and
/// remove), deciding on the same view, write the SAME rows — B added, D (no longer passing) removed — and the maker's
/// grant of admin to C (the space's admin); the admin grants nothing. The view: the space's list read whole — its banned
/// never pass. MUTANT `DRAWN_KEYS`: two nodes, two rows.
#[test]
fn g2c4a_an_audiences_maker_and_admin_keep_it_with_one_act_each() {
    use craftworks_gov::{Gov, Row};
    let [o, a, b, c, d, x] = ["owner", "a", "b", "c", "d", "x"].map(|n| format!("did:key:{n}"));
    // THE SPACE: A its admin, B a member holding `editor`, C its admin, X banned (an editor before).
    let prow = |id: &str, v: serde_json::Value| Row { id: id.into(), value: v.to_string(), writer: Some("p0".into()) };
    let prows = vec![
        prow("p1", json!({ "act": "added", "did": a, "at": 1 })),
        prow("p2", json!({ "act": "grant", "did": a, "role": "admin", "at": 2 })),
        prow("p3", json!({ "act": "added", "did": b, "at": 3 })),
        prow("p4", json!({ "act": "role", "role": "editor", "name": "Editor", "perms": ["post"], "at": 4 })),
        prow("p5", json!({ "act": "assign", "did": b, "role": "editor", "at": 5 })),
        prow("p6", json!({ "act": "added", "did": c, "at": 6 })),
        prow("p7", json!({ "act": "grant", "did": c, "role": "admin", "at": 7 })),
        prow("p8", json!({ "act": "added", "did": x, "at": 8 })),
        prow("p9", json!({ "act": "ban", "did": x, "at": 9 })),
    ];
    let pw: BTreeMap<String, String> = [("p0".to_string(), o.clone())].into();
    let parent = Gov::replay(&prows, &pw, Some(&o), NOW as f64);
    let v = crate::acts::group_view(&parent, &["role:editor".into()], &[]);
    let passing = &v.passes["role:editor"];
    assert!(passing.contains(&b) && passing.contains(&a) && !passing.contains(&x), "editors and admins pass, never the banned: {v:?}");
    assert!(v.admins.contains(&a) && v.admins.contains(&c));
    // THE AUDIENCE: its maker the owner, A its admin, C and D members.
    let grow = |id: &str, v: serde_json::Value| Row { id: id.into(), value: v.to_string(), writer: Some("w0".into()) };
    let grows = vec![
        grow("g1", json!({ "act": "added", "did": a, "at": 1 })),
        grow("g2", json!({ "act": "grant", "did": a, "role": "admin", "at": 2 })),
        grow("g3", json!({ "act": "added", "did": c, "at": 3 })),
        grow("g4", json!({ "act": "added", "did": d, "at": 4 })),
    ];
    let gw: BTreeMap<String, String> = [("w0".to_string(), o.clone())].into();
    let g = Gov::replay(&grows, &gw, Some(&o), NOW as f64);
    let group = crate::acts::Group::Audience { parent: [0; 32], who: "role:editor".into() };
    let none = BTreeMap::new();
    let decide = |me: &str| crate::acts::kept(&crate::acts::Inputs { gov: &g, me, sealed: &none, public: &none, contrib: &[], now_ms: NOW }, &group, &v, &[]);
    let (by_o, by_a) = (decide(&o), decide(&a));
    let keys = |k: &crate::acts::Kept| k.public.iter().map(|r| String::from_utf8(r.0.clone()).unwrap()).collect::<Vec<_>>();
    assert_eq!(keys(&by_o).len(), 2, "B added, D removed (C, an admin of the space, passes every role): {by_o:?}");
    assert_eq!(keys(&by_o), keys(&by_a), "one key per act from either node");
    assert_eq!(by_o.sealed.len(), 1, "the maker grants C admin");
    assert!(by_a.sealed.is_empty(), "an admin grants nothing");
    assert!(decide(&c).public.is_empty(), "a member of it keeps nothing");
    crate::acts::DRAWN_KEYS.with(|k| k.set(0x1234));
    let k1 = decide(&o);
    crate::acts::DRAWN_KEYS.with(|k| k.set(0x9876));
    let k2 = decide(&a);
    crate::acts::DRAWN_KEYS.with(|k| k.set(0));
    assert_ne!(keys(&k1), keys(&k2), "mutant (`DRAWN_KEYS`): two nodes, two rows");
}

/// THE SPACE's VIEW KEPT FOR ITS GROUPS BY ITS OWN ROUND (`keys_round::keep_group_view`): this account holding an
/// audience of the space (its mandate's `group` naming it), the space's round — its picture whole — keeps the view (its
/// list, who passes the audience's `who`) and MARKS the audience: its round keeps it at once. The next round, the view the
/// same: not marked again. CONTROL: no group of it held — no view.
#[test]
fn g2c4a_a_spaces_round_keeps_the_view_its_groups_are_kept_to() {
    let b = person(0x76);
    let g: [u8; 32] = [0x6a; 32];
    let added = json!({ "act": "added", "did": b.id(), "at": 10 });
    let mut w = bee_world(&[added.clone()], &b);
    let (me, mut spaces) = identity::upkeep_mandate(&w.h, &w.member).unwrap();
    let mut aud = spaces[0].clone();
    aud.space = g;
    aud.group = Some(format!("audience:{}/members", hex(&SPACE)));
    spaces.push(aud);
    identity::upkeep_set_mandate(&mut w.h, &w.member, &me, &spaces);
    w.run();
    let v = crate::upkeep::keys_round::group_view_kept(&w.h, &w.member, &SPACE).unwrap_or_else(|| panic!("the view kept: {:?}", w.said()));
    assert!(v.roster.contains(&b.id()) && v.roster.contains(&me), "{v:?}");
    assert!(v.passes["members"].contains(&b.id()), "B passes `members`: {v:?}");
    assert!(crate::upkeep::marked_now(&w.h).contains(&(w.member, g)), "the audience marked");

    // CONTROL: the list not read whole (an act it builds on not read: `Gov::missing`) — no view (a share kept to a list
    // short of an account would take them off).
    let mut c = bee_world(&[added.clone(), json!({ "act": "app", "app": "text", "on": true, "at": 11, "deps": ["not-read"] })], &b);
    identity::upkeep_set_mandate(&mut c.h, &c.member, &me, &spaces);
    c.run();
    assert!(crate::upkeep::keys_round::group_view_kept(&c.h, &c.member, &SPACE).is_none(), "control: a list not read whole — no view: {:?}", c.said());
    // CONTROL: no group of it held — no view.
    let mut c = bee_world(&[added], &b);
    c.run();
    assert!(crate::upkeep::keys_round::group_view_kept(&c.h, &c.member, &SPACE).is_none(), "control: no group — no view");
}

/// A CIRCLE KEPT TO ITS OWNER's PEOPLE (G2c 4a (5) — circles.js `sync`'s `groups.keep`, the page's before): a group key
/// `circle:<friends|followers>` is a circle (`acts::group_of`; any other name none); on the view its owner's own round
/// keeps (`circles::view`), the OWNER's node puts F on (`added`, told — F's inbox key in the view) and takes D off
/// (`remove`, keyed by the act that listed D), each keyed by what it is about; a member's node keeps nothing (a circle is
/// its owner's alone). CONTROL `NO_GROUP_KEEP`: nothing.
#[test]
fn g2c4a_a_circle_is_kept_to_its_owners_people() {
    use craftworks_gov::{Gov, Row};
    let [o, d, f] = ["owner", "d", "f"].map(|n| format!("did:key:{n}"));
    let grows = vec![Row { id: "g1".into(), value: json!({ "act": "added", "did": d, "at": 1 }).to_string(), writer: Some("w0".into()) }];
    let gw: BTreeMap<String, String> = [("w0".to_string(), o.clone())].into();
    let g = Gov::replay(&grows, &gw, Some(&o), NOW as f64);
    assert!(crate::acts::group_of("circle:enemies").is_none(), "no such circle");
    let group = crate::acts::group_of("circle:friends").expect("a circle");
    assert_eq!(group, crate::acts::Group::Circle { which: "friends".into() });
    let mut v = crate::acts::GroupView::default();
    v.passes.insert("friends".into(), vec![f.clone()]);
    v.passes.insert("followers".into(), vec![d.clone()]);
    v.inbox.insert(f.clone(), hex(&[0x42; 32]));
    let none = BTreeMap::new();
    let decide = |me: &str| crate::acts::kept(&crate::acts::Inputs { gov: &g, me, sealed: &none, public: &none, contrib: &[], now_ms: NOW }, &group, &v, &[]);
    let k = decide(&o);
    let keys: Vec<String> = k.public.iter().map(|r| String::from_utf8(r.0.clone()).unwrap()).collect();
    assert_eq!(keys, vec![crate::acts::key("added", &f, ""), crate::acts::key("remove", &d, "g1")], "F on, D off: {k:?}");
    assert_eq!(k.told, vec![f.clone()], "F told");
    assert!(decide(&d).public.is_empty(), "a member's node keeps nothing");
    assert_eq!(with_flag(&crate::acts::NO_GROUP_KEEP, || decide(&o)), crate::acts::Kept::default(), "control (`NO_GROUP_KEEP`): nothing");
}

/// A CONTRACT THE NODE MAKES IS CARRIED BY ITS PAGES, AND ITS NEXT `Decide` SAYS SO (live k93 on bccc310, 12-20, fw: MID's
/// node made the space's `tables` catalog in a `Decide` — a delegate PUT freenet 0.2.146 hosts nowhere — MID's page
/// logged out 1.2 s later, nothing carried it, and NEW's page on the same node read it NOT THERE: the row MID wrote never
/// read on NEW). The owner's node writes a public space's `pub-acts` — a NEW feed, a PUT. Then: listed for its pages to
/// carry, the `Decide` answer says `carry`, and once the page carries what the identity hands it, the feed is on the
/// page's view (the network as its own node serves it: what was there before, and what a page PUT). CONTROL
/// (`write::NO_WRITE_CARRY`, bccc310): nothing listed, `carry` false, the feed never on the page's view.
#[test]
fn g2c4a_a_contract_the_node_makes_is_carried_by_its_page_at_once() {
    let b = person(0x72);
    let public = json!({ "act": "policy", "path": "", "action": "join", "who": "anyone", "at": 5 });
    let go = |off: bool| {
        let mut w = bee_world(&[public.clone()], &b);
        let had: std::collections::BTreeSet<[u8; 32]> = w.net.st.keys().copied().collect();
        if off {
            with_flag(&crate::write::NO_WRITE_CARRY, || w.run());
        } else {
            w.run();
        }
        let mut feed = data::Open::new(TAIL, &w.member, &table::table_name(&SPACE, "pub-acts"));
        feed.public = true;
        let feed = feed.id_bytes();
        assert!(w.net.st.contains_key(&feed) && !had.contains(&feed), "the node made the feed: {:?}", w.said());
        let identity::Answer::Decided { carry, .. } = identity::upkeep_decided_answer(&w.h, &w.member, Some(SPACE)) else { panic!("decided") };
        // (The page carries: each PUT as the identity hands it, said done, until none.)
        let mut page = had.clone();
        let mut done: Vec<[u8; 32]> = Vec::new();
        for _ in 0..64 {
            let identity::Answer::Carry { puts } = identity::serve(&mut w.h, Request::Carried { done: std::mem::take(&mut done) }, [9; 32]) else { panic!("carry answered") };
            if puts.is_empty() {
                break;
            }
            for c in puts {
                let code: &[u8] = match c.kind {
                    identity::CARRY_TAIL => TAIL,
                    identity::CARRY_BAG => BAG,
                    identity::CARRY_SEALED => SEALED,
                    identity::CARRY_PIECE => PIECE,
                    _ => BLOCK,
                };
                assert_eq!(id(code, &c.params), c.id, "the page's contract is the one the node put");
                page.insert(c.id);
                done.push(c.id);
            }
        }
        (carry, page.contains(&feed), identity::upkeep_carry_pending(&w.h))
    };
    let (carry, on_page, pending) = go(false);
    eprintln!("NODE-MADE FEED: Decide says carry {carry}; on the page's view after it carried: {on_page}; still pending {pending}");
    let control = go(true);
    eprintln!("NEGATIVE CONTROL (NO_WRITE_CARRY): carry {}, on the page's view {}", control.0, control.1);
    assert!(!control.0 && !control.1, "control: nothing listed, the feed never on the page's view ({control:?})");
    assert!(carry, "the Decide answer says the node holds writes to carry");
    assert!(on_page, "the node's new feed is on its page's view once carried");
    assert!(!pending, "nothing left to carry once said done");
}

/// A STEP's VERSIONED COPY THE NODE MAKES IS CARRIED BY ITS PAGES TOO (live k68-erase on a63345e, 12-21: the feed
/// 84d07c19's step 8 named by A's history, its copy 4535811c asked by B and C and never found — fy w81 "in GOT 4535811c
/// NOT FOUND", fz w43/w45 "4535811c(not there)"). A copy is a NEW contract — a Sealed PUT out of `versioned::asks`, a
/// delegate's PUT freenet 0.2.146 hosts nowhere (`door::page_carry`) — and `write::carried` listed the step's own PUT,
/// never its copy: a reader on another node behind the step stalls on a copy not there. The owner's node writes a
/// public space's `pub-acts` (a NEW feed: its seq-1 step and that step's copy). Then: every copy of a step the node
/// signed is on the page's view once the page carried what the identity handed it. CONTROL
/// (`versioned::NO_COPY_CARRY`): the copy is in the node's store and never on the page's view — the k68 shape.
#[test]
fn g2c_a_step_copy_the_node_makes_is_carried_by_its_page() {
    let b = person(0x73);
    let public = json!({ "act": "policy", "path": "", "action": "join", "who": "anyone", "at": 5 });
    let go = |off: bool| {
        let mut w = bee_world(&[public.clone()], &b);
        let had: std::collections::BTreeSet<[u8; 32]> = w.net.st.keys().copied().collect();
        if off {
            with_flag(&crate::versioned::NO_COPY_CARRY, || w.run());
        } else {
            w.run();
        }
        // (The run's pump, as `door::pump_inner`: the copies of the steps signed go out — `versioned::asks`.)
        let io = if off { with_flag(&crate::versioned::NO_COPY_CARRY, || crate::versioned::asks(&mut w.h)) } else { crate::versioned::asks(&mut w.h) };
        for x in io.iter().filter(|x| matches!(x, Io::Put { .. })) {
            w.net.answer(x);
        }
        let mut page = had.clone();
        let mut done: Vec<[u8; 32]> = Vec::new();
        for _ in 0..64 {
            let identity::Answer::Carry { puts } = identity::serve(&mut w.h, Request::Carried { done: std::mem::take(&mut done) }, [9; 32]) else { panic!("carry answered") };
            if puts.is_empty() {
                break;
            }
            for c in puts {
                page.insert(c.id);
                done.push(c.id);
            }
        }
        // (Every tail the node made here, and the copy of each of its steps up to 8 the node's store holds.)
        let made: Vec<[u8; 32]> = w.net.st.keys().filter(|k| !had.contains(*k)).copied().collect();
        let copies: Vec<[u8; 32]> = made
            .iter()
            .flat_map(|f| (1..=8u64).filter_map(move |s| crate::testnet::tail_copy_id(f, s)))
            .filter(|c| w.net.st.contains_key(c) && !had.contains(c))
            .collect();
        let carried = copies.iter().filter(|c| page.contains(*c)).count();
        (copies.len(), carried)
    };
    let (made, carried) = go(false);
    eprintln!("NODE-SIGNED STEPS' COPIES: {made} in the node's store, {carried} on its page's view after it carried");
    let control = go(true);
    eprintln!("NEGATIVE CONTROL (NO_COPY_CARRY): {} copies in the node's store, {} on the page's view", control.0, control.1);
    assert!(control.0 > 0 && control.1 == 0, "control: the node's copies never on the page's view ({control:?})");
    assert!(made > 0, "the node signed steps with copies");
    assert_eq!(carried, made, "every copy of a step the node signed is carried by its page");
}
