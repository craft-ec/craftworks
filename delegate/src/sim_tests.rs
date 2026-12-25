//! G2c THE SIMULATION (`.claude/g2c-plan.md` §3): the REAL node — each account's identity (`identity::serve` provisions
//! it) and its delegate's entry points (`node::wakeup`, `got`, `put`, `updated`, `notified`), real `groups`/`gov`/`data` —
//! over ONE shared test network (`testnet`), driven by a SEEDED SCHEDULER that delivers each pending ask, DELAYS it,
//! DROPS it, or answers a read with an EARLIER state (a stale copy, a late answer), runs wake-ups and notifications, and
//! scripted acts. Each account has one device: its node (a page stub: in Phase 1 the page is the OLD BUILD — a v462
//! page that, while open, writes VALID key operations at random on its own picture: reconciles, enters by itself,
//! rotates). Invariants after every step:
//!
//!   I-a ONE KEY CHANGE PER REMOVAL: the nodes remove a put-out member at most once (exactly once at quiescence unless an
//!       old page did), and build at most one key change on each removal. AND ONE SALT PER REMOVAL (G2c 3e: a space's
//!       files re-key is its nodes' alone — `rekey_round`): every salt any device's `files` holds for a number `n` is
//!       the same secret, no number past the removals, and at quiescence the salt's number is the removals' count.
//!   I-b A PLACED MEMBER HOLDS EVERY KEY IT NEEDS (at quiescence): one head; every listed account's node holds the
//!       current generation and writes with it; a put-out one holds nothing of it.
//!   I-c NO MARK CLEARED BY A SHORT READ: every `write_epoch(None)` a node made was taken on a whole picture.
//!   I-d NO DECISION ON AN UN-WHOLE PICTURE: every reconcile, removal, retirement and mark a node made was taken on a
//!       whole picture (and by type: `picture::Proof`).
//!   I-e NO KEY OPERATION, HOLD OR BRIDGE ROW BY THIS BUILD's PAGE (G2c 3b): a page stub of this build asks its node
//!       (`Decide`), answers its reads and follows what it holds — the network is the same after it as before (every
//!       key operation is a node's, or an OLD-BUILD page's: `old_page`, a v465 tab still reconciling during the rollout,
//!       on a device of its own — `World::old_build`).
//!   I-o A NODE's DECIDED WRITE GOES OUT IN THE RUN THAT DECIDES IT (G2c 3c/3d.4): every account round that read its
//!       card naming no member leaves that run with the card's UPDATE in its node's outbox (or the card naming one);
//!       at rest the card of the data key the node holds names the account's member. (Account scenarios: each begins
//!       from a fresh registration's card — devices, no member.)
//!   I-n A LISTED ACCOUNT's SPACE IS NEVER SAID NOT ITS OWN (G2c 3c/3d.3): no node of an account listed (before the run,
//!       and at rest) has `not-listed` as its latest word on the space — its page forgets a space on that word alone.
//!   I-h THE MARK IS THE NODE's (G2c phase 3a): a page never moves it — an old page's `EpochWrite` (a v463/v464 page's
//!       write path, sending its own judgement) is refused and the mark stands; a page WRITES only through `Decide {
//!       why: write }`, sealing with what its identity then holds; and at rest every listed node's mark is the current
//!       generation (what a page there would seal with).
//!
//! The NEGATIVE CONTROL (`picture::SHORT_DECIDES`: a picture short only of an unread named account or by a stale state
//! judged whole — the rules `picture` replaced) must be caught within the seeds, its seed printed.

use crate::follow_tests::{blinded, person, Feed, Person, S0, SPACE};
use crate::table;
use crate::testhost::Map as Secrets;
use crate::testnet::{Net, BLOCK, DEVICES, IDLOG, PIECE, SEALED, TAIL, BAG};
use crate::upkeep::Io;
use craftworks_data as data;
use craftworks_groups as groups;
use craftworks_identity::{self as identity, hex, Host, Mandate, Request};
use ed25519_dalek::SigningKey;
use serde_json::json;
use sha2::Digest;
use std::collections::{BTreeMap, BTreeSet};

const NOW_S: u64 = 1_800_000_000;

/// The scheduler's randomness: xorshift64* (no new dependency), seeded per run.
struct Rng(u64);
impl Rng {
    fn new(seed: u64) -> Rng {
        Rng(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1)
    }
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        self.0.wrapping_mul(0x2545_F491_4F6C_DD1D)
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() % n.max(1) as u64) as usize
    }
    fn chance(&mut self, pct: u64) -> bool {
        self.next() % 100 < pct
    }
}

/// ONE NODE: an account's device — its identity and delegate (`h`), its member (the device key), what it has asked
/// and not been answered (`outbox`), and what each followed contract last told it.
#[derive(Clone)]
struct Node {
    h: Secrets,
    member: [u8; 32],
    key: SigningKey,
    outbox: Vec<Io>,
    told: BTreeMap<[u8; 32], Vec<u8>>,
    /// What the network has this node SUBSCRIBED to (a GET asking it, answered): freenet notifies a change of each —
    /// whatever the door holds of it (a late answer to an ask the door let go is subscribed too).
    subs: BTreeSet<[u8; 32]>,
    /// PUSHES LOST (the fault "a push to a subscriber is dropped", G2c 3c/3d.6): each contract's state whose push never
    /// reached this node — its freenet's copy stays `told` (what it last was told), and a GET of it is answered FROM THAT
    /// COPY (freenet 0.2.146 `client_events.rs:180-187`: a held contract is answered locally), never again pushed; only a
    /// later change, or this node's own write of it, moves its copy.
    lost: BTreeMap<[u8; 32], Vec<u8>>,
}

/// THE NETWORK's FAULTS of G2c 3c/3d.6, on in a run's steps (never while settling — no new fault then; the losses stay):
/// a push to a subscriber DROPPED 1 in `DROP_IN`; an INBOX put not seen by its owner's node for `INBOX_LATE_S` s. Drawn
/// per (seed, node, contract, state) — the same in every replay of a seed.
#[derive(Clone, Default)]
struct NetFaults {
    on: bool,
    seed: u64,
    /// When each contract last changed (the world's clock).
    changed_at: BTreeMap<[u8; 32], u64>,
    dropped: usize,
    /// FREENET's OWN HEAL (its summary heartbeat, ≥ 300 s): a push lost delivered after all — off through the run and
    /// the first rest (what I-v judges: the nodes alone, from what they hold), on for the second rest.
    heartbeat: bool,
}
const DROP_IN: u64 = 10;
const INBOX_LATE_S: u64 = 300;
fn push_dropped(w: &World, n: usize, id: &[u8; 32], st: &[u8]) -> bool {
    if !w.nf.heartbeat && w.unfollowed.contains(&(n, *id)) {
        return true;
    }
    if !w.nf.on || std::env::var("SIM_NO_PUSH_DROP").is_ok() {
        return false;
    }
    let mut hh = blake3::Hasher::new();
    hh.update(&w.nf.seed.to_le_bytes()).update(&[n as u8]).update(id).update(st);
    u64::from_le_bytes(hh.finalize().as_bytes()[..8].try_into().expect("8")) % DROP_IN == 0
}
/// An INBOX's change not seen by its owner's node yet (`INBOX_LATE_S`) — and, G2c 3c/3d.7, NOT AT ALL until freenet's
/// heal (the heartbeat, the second rest): what heals an ask unseen at the FIRST rest is the node's own read of a named
/// item's copy (`history_round::ASK_ROW`), never the clock.
fn inbox_late(w: &World, n: usize, id: &[u8; 32]) -> bool {
    std::env::var("SIM_NO_INBOX_LATE").is_err() && identity::upkeep_inbox(&w.nodes[n].h) == Some(*id) && w.nf.changed_at.get(id).is_some_and(|at| w.clock < at + INBOX_LATE_S || !w.nf.heartbeat)
}
/// The items of node `n`'s INBOX named by a member (`history_round::ASK_ROW` rows on every account's CARD as node `n`
/// holds it — its door's copy, the tree's blocks the network's): the asks and answers it is owed.
fn inbox_named(w: &World, people: &People, n: usize) -> Vec<[u8; 32]> {
    let address = identity::inbox_address(&people.0[n].did);
    let prefix = format!("{}{}/", crate::history_round::ASK_ROW, hex(address)).into_bytes();
    let mut out = Vec::new();
    for p in &people.0 {
        let mut o = data::Open::new(TAIL, &SigningKey::from_bytes(&p.data).verifying_key().to_bytes(), "card");
        o.public = true;
        let Some(st) = crate::door::held(&w.nodes[n].h, &o.id_bytes()) else { continue };
        o.absorb(&st);
        let rows = loop {
            match o.opened() {
                Ok(data::Step::Ready(rows)) => break rows,
                Ok(data::Step::Need(cids)) => {
                    let mut fed = false;
                    for cid in cids {
                        for code in [BLOCK, SEALED] {
                            if let Some(b) = w.net.st.get(&crate::testnet::id(code, &cid)) {
                                fed |= o.absorb_block(&cid, b);
                            }
                        }
                    }
                    if !fed {
                        break Default::default();
                    }
                }
                _ => break Default::default(),
            }
        };
        out.extend(rows.keys().filter_map(|k| k.strip_prefix(prefix.as_slice())).filter_map(|h| identity::unhex(std::str::from_utf8(h).ok()?)?.try_into().ok()).collect::<Vec<[u8; 32]>>());
    }
    // (…and in every device's key operations as node `n` holds them: an entry's step names its asks too.)
    for node in &w.nodes {
        let name = table::table_name(&SPACE, "pub-keyops");
        let mut o = data::Open::new(TAIL, &node.member, &name);
        o.public = true;
        let Some(st) = crate::door::held(&w.nodes[n].h, &o.id_bytes()) else { continue };
        o.absorb(&st);
        let rows = loop {
            match o.opened() {
                Ok(data::Step::Ready(rows)) => break rows,
                Ok(data::Step::Need(cids)) => {
                    let mut fed = false;
                    for cid in cids {
                        if let Some(b) = w.net.st.get(&crate::testnet::id(BLOCK, &cid)) {
                            fed |= o.absorb_block(&cid, b);
                        }
                    }
                    if !fed {
                        break Default::default();
                    }
                }
                _ => break Default::default(),
            }
        };
        out.extend(rows.keys().filter_map(|k| k.strip_prefix(prefix.as_slice())).filter_map(|h| identity::unhex(std::str::from_utf8(h).ok()?)?.try_into().ok()).collect::<Vec<[u8; 32]>>());
    }
    out
}
/// WHAT NODE n's FREENET ANSWERS A GET OF `id` WITH: its own copy where it holds one stale (a push lost, an inbox put not
/// seen yet) — else the network's.
fn node_copy(w: &World, n: usize, id: &[u8; 32]) -> Option<Vec<u8>> {
    let node = &w.nodes[n];
    if node.lost.contains_key(id) || inbox_late(w, n, id) {
        return node.told.get(id).cloned();
    }
    w.net.st.get(id).cloned()
}

/// THE WORLD a run starts from (cloned per seed): the network, the nodes, the acts written so far, which pages are open.
#[derive(Clone)]
struct World {
    net: Net,
    nodes: Vec<Node>,
    acts: Vec<(String, serde_json::Value)>,
    /// The operations OLD-BUILD pages wrote (by hash) — the nodes' own are every other.
    page_ops: BTreeSet<[u8; 32]>,
    /// I-h: a page's `EpochWrite` that MOVED its identity's mark (each said), and the page writes asked through
    /// `Decide { why: write }` — `(asked, sealed with a mark)`.
    page_marks_moved: Vec<String>,
    page_writes: (usize, usize),
    pages_open: Vec<bool>,
    /// THE OLD BUILD (G2c 3b's upgrade): which open pages are a v465 tab still reconciling on its own picture (drawn per
    /// seed) — the others are this build's, which decide nothing.
    old_build: Vec<bool>,
    /// I-e: a page of THIS build that changed the network itself (each said).
    stub_wrote: Vec<String>,
    clock: u64,
    writers_in: BTreeSet<usize>,
    /// Nodes NOT RUNNING now (their device off): never woken, notified or answered; their pages closed.
    down: BTreeSet<usize>,
    nf: NetFaults,
    /// PUSHES LOST FOR GOOD until freenet's heal (`Scenario::unfollowed`): `(node, contract)` — every change of that
    /// contract never pushed to that node, its GETs answered from its node's stale copy (a reader not following it).
    unfollowed: Vec<(usize, [u8; 32])>,
    /// A node whose FILES' writes are SLOW to go out (`Scenario::leaves` — live k90: the remover's files round re-keyed
    /// 109–403 s after the kick, its departures seconds after its removal): held back while the run's scheduler has other
    /// work; at rest, sent as any write.
    slow_files: Option<usize>,
    /// G2c 4a: the space's files hold NO SALT yet (`Shape::unsalted`) — an open page about to upload asks its node for the
    /// first (`Decide { why: DECIDE_SALT }`); `salt_asked`: one asked (I-a's salts: at rest, there is one).
    unsalted: bool,
    salt_asked: bool,
    /// …only THIS node's page asks (`Shape::salt_asker`); `None`: any open page.
    salt_asker: Option<usize>,
}

/// The people: A (the space's owner), B, C, D.
struct People(Vec<Person>);
impl People {
    fn new() -> People {
        People((0..4).map(|i| person(0xA1 + i as u8)).collect())
    }
    fn did(&self, i: usize) -> String {
        self.0[i].id()
    }
    fn member(&self, i: usize) -> [u8; 32] {
        self.0[i].bee().id.0.to_bytes()
    }
}

fn dev_key(i: usize) -> SigningKey {
    SigningKey::from_bytes(&[0x40 + i as u8; 32])
}

/// The space's acts as the OWNER's page writes them (its device's acts feed, sealed with the space's first epoch).
fn write_acts(w: &mut World) {
    let k = w.nodes[0].key.clone();
    let mut a = Feed::new(&k, &table::table_name(&SPACE, "acts"), &blinded("acts"), &[(0, S0)]);
    for (key, act) in &w.acts {
        a.put(key, &act.to_string());
    }
    w.net.seed_tail(&a.o);
    // (The owner's page wrote them: on its own node first.)
    page_lands(w, 0, &a.o.id_bytes());
}

/// THE WORLD BUILT: four accounts, each a node provisioned with its identity, the space in its mandate (owner A), the
/// space's first epoch kept (its acts read); every card naming its member, inbox and device; A's tree's root in A's
/// device's key operations; each device's catalog listing its key operations (a feed there), A's acts.
fn world(people: &People, acts: &[serde_json::Value], writers: &[usize]) -> World {
    world_shaped(people, acts, writers, Shape::default())
}
/// How a world starts beyond its acts (G2c phase 2): `no_root` — no tree yet (the owner's key operations hold no
/// operation: its creator's node makes the root); `fill` — rows already pending in every device's key operations (a
/// node's next writes go past the flush mark: its public tree's blocks put).
#[derive(Clone, Copy, Default)]
struct Shape {
    no_root: bool,
    fill: usize,
    /// Every card kept in a tree PAST ONE LEVEL (a page keeps writing its card — it flushes as it grows: k87-three on
    /// 81eec94, fy's own card flushed so, its node read "still needs 1 block(s) after 1 fetched" for good).
    deep_cards: bool,
    /// A `files` table with a SALT (n 0, in the owner's feed — its first upload's): the nodes' files re-key rounds
    /// rotate it after each removal (I-a's salts). On in every scenario that puts someone out.
    files: bool,
    /// …its `files` listed with NO SALT in it (G2c 4a): the first salt its nodes' — asked by an open page's upload.
    unsalted: bool,
    /// …asked by THIS person's page alone (sim first-salt seeds 71/131: a member who joined after the tree's first key
    /// change the only one to ask — its node reaches that generation only through its history).
    salt_asker: Option<usize>,
}
fn world_shaped(people: &People, acts: &[serde_json::Value], writers: &[usize], shape: Shape) -> World {
    let mut net = Net::default();
    let mut nodes = Vec::new();
    for (i, p) in people.0.iter().enumerate() {
        let key = dev_key(i);
        let member = key.verifying_key().to_bytes();
        let mut h = Secrets::default();
        identity::serve(&mut h, Request::Provision { seed: key.to_bytes(), did: p.did, pin: "246810".into(), data: p.data.to_vec() }, [9; 32]);
        assert!(identity::keep_epoch(&mut h, &member, Some(SPACE), 0, &S0));
        let me = p.id();
        let m = Mandate { space: SPACE, name: "Sim".into(), kind: "server".into(), owner: people.did(0), nonce: None, channel: "ch".into(), epoch: 0, state: Vec::new(), group: None };
        identity::upkeep_set_mandate(&mut h, &member, &me, &[m]);
        identity::upkeep_set_tick(&mut h, &member);
        h.set_secret(identity::UPKEEP_WAKEUPS, &30u64.to_le_bytes());
        identity::upkeep_stir(&mut h, &[0x70 + i as u8; 32]);
        identity::upkeep_set_clock(&mut h, NOW_S);
        for (k, v) in [(identity::UPKEEP_TAIL, TAIL), (identity::UPKEEP_BAG, BAG), (identity::UPKEEP_SEALED, SEALED), (identity::UPKEEP_PIECE, PIECE)] {
            h.set_secret(k, v);
        }
        h.set_secret(identity::UPKEEP_BLOCK, &contract_keys::code_hash(BLOCK));
        h.set_secret(identity::UPKEEP_DEVICES, &contract_keys::code_hash(DEVICES));
        h.set_secret(identity::UPKEEP_IDLOG, &contract_keys::code_hash(IDLOG));
        // (Its account's INBOX watched, as `UpkeepWatch` sets it — there from its registration: history asks and answers
        // arrive there — G2c phase 2.)
        h.set_secret(identity::UPKEEP_INBOX, &crate::testnet::id(BAG, &identity::inbox_address(&p.did)));
        let inbox = identity::inbox_address(&p.did);
        net.answer(&Io::Put { code: crate::upkeep::Code::Bag, params: inbox.to_vec(), state: craftworks_bag_contract::encode(&inbox, &[]) });
        let cred = identity::credential(&p.did, &member, &p.mls_pub, &craftworks_account::owner_seed(&p.entropy).unwrap());
        if shape.deep_cards {
            assert!(p.publish_member_flushed_deep(&mut net, &[cred], true, 6, 30) >= 2, "a card past one level");
        } else {
            p.publish_member_with(&mut net, &[cred], true);
        }
        // (Its catalog lists its key operations; the feed is there — a row that is no operation.)
        let cat = table::table_name(&SPACE, "tables");
        let mut c = Feed::new(&key, &cat, &cat, &[(0, S0)]);
        if i == 0 {
            c.put(&table::table_name(&SPACE, "acts"), r#"{"b":1}"#);
            if shape.files && !shape.unsalted {
                c.put(&table::table_name(&SPACE, "files"), r#"{"b":1}"#);
            }
        }
        c.put(&table::table_name(&SPACE, "pub-keyops"), r#"{"b":1}"#);
        net.seed_tail(&c.o);
        // (Written by its PAGE through the identity — its fork guard holds the catalog's last step, as a page's write
        // leaves it: what the node knows it wrote here.)
        let _ = identity::upkeep_sign_space(&mut h, &member, &c.o.params, c.o.seq(), &[0; 32]);
        let name = table::table_name(&SPACE, "pub-keyops");
        let mut k = Feed::new(&key, &name, &name, &[]);
        k.o.public = true;
        if i == 0 && !shape.no_root {
            let (_, root) = groups::Group::create(&SPACE, p.bee()).unwrap();
            k.put(&hex(sha2::Sha256::digest(&root)), &hex(&root));
        } else {
            k.put("hello", "not an operation");
        }
        for f in 0..shape.fill {
            k.put(&format!("fill{f:02}"), "not an operation");
        }
        net.seed_tail(&k.o);
        // (The owner's FIRST UPLOAD's salt, n 0 — written by its page through the identity, as its catalog.)
        if i == 0 && shape.files && !shape.unsalted {
            let mut f = Feed::new(&key, &table::table_name(&SPACE, "files"), &blinded("files"), &[(0, S0)]);
            f.put("salt/0", &hex(SALT0));
            f.put("salt", &json!({ "s": hex(SALT0), "n": 0, "removals": 0 }).to_string());
            net.seed_tail(&f.o);
            let _ = identity::upkeep_sign_space(&mut h, &member, &f.o.params, f.o.seq(), &[0; 32]);
        }
        nodes.push(Node { h, member, key, outbox: Vec::new(), told: BTreeMap::new(), subs: BTreeSet::new(), lost: BTreeMap::new() });
    }
    let mut w = World { net, nodes, acts: acts.iter().enumerate().map(|(i, a)| (format!("a{i}"), a.clone())).collect(), page_ops: BTreeSet::new(), page_marks_moved: Vec::new(), page_writes: (0, 0), pages_open: vec![false; 4], old_build: vec![false; 4], stub_wrote: Vec::new(), clock: NOW_S, writers_in: BTreeSet::new(), down: BTreeSet::new(), nf: NetFaults::default(), unfollowed: Vec::new(), slow_files: None, unsalted: shape.unsalted, salt_asked: false, salt_asker: shape.salt_asker };
    write_acts(&mut w);
    for i in std::iter::once(0).chain(writers.iter().copied()) {
        writer(&mut w, people, i);
    }
    w.net.keep_history = true;
    w
}

/// A WRITER of the space (its page wrote its first row): its device's entry in the writers bag.
fn writer(w: &mut World, people: &People, i: usize) {
    if !w.writers_in.insert(i) {
        return;
    }
    // (ITS ADMIT on the space's work list FIRST — storage.js `listSelf`: a page's post makes the list, a node's never does.)
    let list = crate::work::list_address(&SPACE);
    let admit = crate::work::Entry::Item(crate::history_round::admit_item(&people.did(i), &w.nodes[i].member));
    w.net.answer(&crate::work::post(&list, &admit, crate::work::Seal::Open(&SPACE)));
    page_lands(w, i, &crate::testnet::id(BAG, &list));
    let address = table::sealed_bag_address(&SPACE, "writers");
    let item = table::seal_open_item(&SPACE, &json!({ "w": hex(w.nodes[i].member), "did": people.did(i), "list": true }), [i as u8 + 1; 12]);
    let state = craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, &item)]);
    w.net.answer(&Io::Put { code: crate::upkeep::Code::Bag, params: address.to_vec(), state: state.clone() });
    // (A PAGE's bag write puts its VERSIONED COPY too — `index.drop`, the one rule: by the writer it lists.)
    w.net.put_set_copies(&crate::testnet::id(BAG, &address), craftworks_account::versioned::Kind::Writers, &[&address[..], &SPACE[..]].concat(), &state);
    // (Its page wrote it: on its own node first.)
    page_lands(w, i, &crate::testnet::id(BAG, &address));
}

/// THE LIST NOW, as the acts say: the owner, every account an `added` act let in and no later `remove` put out.
fn roster(w: &World, people: &People) -> Vec<String> {
    let mut l = vec![people.did(0)];
    for (_, a) in &w.acts {
        let Some(d) = a["did"].as_str() else { continue };
        match a["act"].as_str() {
            Some("added") if !l.iter().any(|x| x == d) => l.push(d.to_string()),
            Some("remove") => l.retain(|x| x != d),
            _ => {}
        }
    }
    l
}
/// The acts' check as a v462 page builds it (whose each member is, their leaves, the list, each act by its hash).
fn truth(w: &World, people: &People) -> groups::ListCheck {
    groups::ListCheck {
        by_member: (0..4).map(|i| (people.member(i), people.did(i))).collect(),
        leaves: (0..4).map(|i| (people.member(i), people.0[i].bee().leaf_key().to_bytes())).collect(),
        listed: roster(w, people),
        owner: people.did(0),
        acts: w.acts.iter().filter_map(|(k, a)| Some((sha2::Sha256::digest(k.as_bytes()).into(), (a["act"].as_str()? == "added", a["did"].as_str()?.to_string())))).collect(),
        ..groups::ListCheck::default()
    }
}
fn acts_of(w: &World, inn: bool) -> BTreeMap<String, [u8; 32]> {
    w.acts.iter().filter(|(_, a)| (a["act"] == "added") == inn && (a["act"] == "added" || a["act"] == "remove")).filter_map(|(k, a)| Some((a["did"].as_str()?.to_string(), sha2::Sha256::digest(k.as_bytes()).into()))).collect()
}

/// Every key operation in device `i`'s feed of `st` (the network's states, or an earlier view of them).
fn ops_in(st: &BTreeMap<[u8; 32], Vec<u8>>, member: &[u8; 32]) -> Vec<Vec<u8>> {
    let name = table::table_name(&SPACE, "pub-keyops");
    let mut o = data::Open::new(TAIL, member, &name);
    o.public = true;
    let Some(s) = st.get(&o.id_bytes()) else { return Vec::new() };
    o.absorb(s);
    // (A FLUSHED feed: its public tree's blocks, Block contracts by their ids — `long-feed`.)
    let rows = loop {
        match o.opened() {
            Ok(data::Step::Ready(rows)) => break rows,
            Ok(data::Step::Need(cids)) => {
                let mut fed = false;
                for cid in cids {
                    if let Some(b) = st.get(&crate::testnet::id(BLOCK, &cid)) {
                        fed |= o.absorb_block(&cid, b);
                    }
                }
                if !fed {
                    return Vec::new();
                }
            }
            _ => return Vec::new(),
        }
    };
    rows.iter()
        .filter_map(|(_, env)| craftworks_feed::open(env).and_then(|r| r.value))
        .filter_map(|v| match craftworks_rules::members::keyop_row(std::str::from_utf8(&v).ok()?)? {
            craftworks_rules::members::KeyopRow::Op(o) => Some(o),
            _ => None,
        })
        .collect()
}
fn all_ops(w: &World, st: &BTreeMap<[u8; 32], Vec<u8>>) -> Vec<(usize, Vec<u8>)> {
    (0..w.nodes.len()).flat_map(|i| ops_in(st, &w.nodes[i].member).into_iter().map(move |o| (i, o))).collect()
}
fn hash_of(op: &[u8]) -> [u8; 32] {
    groups::op_info(op).map(|x| x.0).unwrap_or_default()
}

/// AN OLD-BUILD PAGE (v462) of account `i` decides on its OWN picture — the network now, or a stale view of it — and
/// writes what it decided into its device's key operations: the reconcile (adds, removals, entering by itself, one key
/// change), or now and then a key change of its own. Valid operations: signed by its member, each add and removal by
/// its act. A put-out account's page writes nothing.
fn old_page(w: &mut World, people: &People, rng: &mut Rng, i: usize) {
    let list = roster(w, people);
    if !list.contains(&people.did(i)) {
        return;
    }
    // (Its view: the network now, or as it stood a while ago.)
    let mut view = w.net.st.clone();
    if rng.chance(40) {
        for (id, hist) in &w.net.history {
            if hist.len() > 1 {
                view.insert(*id, hist[rng.below(hist.len())].clone());
            }
        }
    }
    let check = truth(w, people);
    let mut g = groups::Group::empty(&SPACE, people.0[i].bee());
    let ops: Vec<Vec<u8>> = all_ops(w, &view).into_iter().map(|(_, o)| o).collect();
    g.merge_all(&ops, &check);
    let cards: Vec<groups::Card> = (0..4).map(|j| (people.did(j), people.member(j), people.0[j].bee().leaf_key().to_bytes())).collect();
    let (ins, outs) = (acts_of(w, true), acts_of(w, false));
    let listed = |d: &str| list.iter().any(|x| x == d);
    if g.put_out(&cards, &listed, &outs) {
        return;
    }
    // (ITS WRITE PATH SENDS ITS OWN MARK — a v463/v464 page's `generationToWrite`: a generation its own tree reaches,
    // here the oldest, as if it reached this build's identity. Refused (`NodeOnly`), the mark untouched — I-h.)
    if let Some((n, _)) = g.generations().first().copied() {
        old_page_marks(w, i, n);
    }
    let seed: [u8; 32] = blake3::derive_key("sim old page", &rng.next().to_le_bytes());
    let mut new = g.reconcile(&cards, &listed, &ins, &outs, seed).ops;
    if new.is_empty() && g.placed() && rng.chance(30) {
        if let Ok(op) = g.rotate_seeded(seed) {
            new.push(op);
        }
    }
    if new.is_empty() {
        return;
    }
    page_write(w, i, &new);
}
/// AN OLD PAGE SENDS ITS MARK (`Request::EpochWrite`, generation `n`) to its node's identity: refused, the mark as it was
/// — else recorded (I-h). (The negative control `PageMarks`: the identity before 3a, which took it — `write_epoch`.)
fn old_page_marks(w: &mut World, i: usize, n: u64) {
    let node = &mut w.nodes[i];
    let before = identity::latest_epoch(&node.h, &node.member, SPACE);
    let a = identity::serve(&mut node.h, Request::EpochWrite { space: Some(SPACE), epoch: Some(n) }, [9u8; 32]);
    if CONTROL.with(|c| c.get()) == Control::PageMarks {
        identity::write_epoch(&mut node.h, &node.member, Some(SPACE), Some(n));
    }
    let after = identity::latest_epoch(&node.h, &node.member, SPACE);
    if after != before || a != identity::Answer::Refused(identity::Why::NodeOnly) {
        w.page_marks_moved.push(format!("{}'s page sent mark {n}: answered {a:?}, the mark {before:?} → {after:?}", letter(i)));
    }
}
/// A PAGE's WRITE of key operations (`new`) into its device's feed — the one its node writes — absorbing that feed as it
/// is now on the network, signed through its identity's fork guard as `Request::Sign` signs a page's step (past a step
/// the guard signed and the feed does not hold: `tail_skip`, a whole state). Whether it was written.
fn page_write(w: &mut World, i: usize, new: &[Vec<u8>]) -> bool {
    let name = table::table_name(&SPACE, "pub-keyops");
    let member = w.nodes[i].member;
    let mut o = data::Open::new(TAIL, &member, &name);
    o.public = true;
    assert!(o.absorb(&w.net.st[&o.id_bytes()]));
    o.on_network = true;
    let rows: Vec<(Vec<u8>, Vec<u8>)> = new.iter().enumerate().map(|(n, op)| (craftworks_rules::members::keyop_key(op).into_bytes(), craftworks_feed::envelope((member, o.writer.seq() + 1 + n as u64), None, Some(hex(op).as_bytes())))).collect();
    let step = o.prepare_rows(&rows).unwrap();
    let Ok(io) = crate::write::signed_with(&mut w.nodes[i].h, &member, &mut o, step, identity::upkeep_sign_space) else { return false };
    w.net.answer(&io);
    // (ITS COPY PUT BESIDE IT, by the page — storage's `step`, at once: never left to its node's next run.)
    w.net.put_tail_copy(&o);
    page_lands(w, i, &o.id_bytes());
    // (A STEP ITS IDENTITY SIGNED FOR A PAGE — `Request::Sign` notes it, and the page's next request hands it to the node
    // (`node::page_asked`: its copy let go, the rounds that read it begun again, G2c 3b). This path signs through the
    // node's signer, so it says the same here. Sim re-key seed 192 at 1000 seeds, G2c 3c/3d.7: an old tab's key change
    // of A's own feed, unsubscribed there, never began A's round again — A never held the generation it made.)
    {
        let id = o.id_bytes();
        let h = &mut w.nodes[i].h;
        let mut io = crate::upkeep::notified_by(h, &id);
        io.extend(crate::account_round::notified(h, &id));
        let out = crate::node::pump(h, io);
        let out = crate::door::metered(h, out);
        emit(&mut w.nodes[i].outbox, out);
    }
    for op in new {
        w.page_ops.insert(hash_of(op));
    }
    true
}

/// A PAGE's WRITE LANDS ON ITS OWN NODE FIRST (node `i`'s page wrote `id`): a client UPDATE or PUT is merged by that node
/// and tells its local subscribers, its delegate among them (`executor_impl.rs:2376-2414`) — never a push lost THERE
/// (the faults' drops are pushes between nodes). (Sim re-key seed 461, join seed 129 at 1000 seeds, G2c 3c/3d.7: A's node
/// held its own feed — its acts — below the step its own page wrote, "pushed" to it and dropped; nothing ran its round
/// again at rest.)
fn page_lands(w: &mut World, i: usize, id: &[u8; 32]) {
    let Some(st) = w.net.st.get(id).cloned() else { return };
    let node = &mut w.nodes[i];
    node.lost.remove(id);
    if node.subs.contains(id) && node.told.get(id) != Some(&st) {
        node.told.insert(*id, st.clone());
        let (_, out) = crate::node::notified(&mut node.h, *id, &st);
        emit(&mut node.outbox, out);
    }
}

/// What a run counted.
#[derive(Default)]
struct Count {
    steps: usize,
    checks: usize,
    violations: Vec<String>,
    /// The invariants already found violated in this run (each said once, at its first step).
    found: BTreeSet<&'static str>,
}
impl Count {
    fn once(&mut self, inv: &'static str, v: String) {
        if self.found.insert(inv) {
            self.violations.push(v);
        }
    }
}

/// ONE ACTION of the scheduler on node `n`'s outbox, or a wake-up, a notification, an old page's decision.
fn act(w: &mut World, people: &People, rng: &mut Rng, faults: bool) {
    let r = rng.below(100);
    let up: Vec<usize> = (0..w.nodes.len()).filter(|i| !w.down.contains(i)).collect();
    let pending: Vec<usize> = up.iter().copied().filter(|&i| !w.nodes[i].outbox.is_empty()).collect();
    if r < 10 || pending.is_empty() && r < 70 {
        wake(w, up[rng.below(up.len())]);
    } else if r < 22 || pending.is_empty() {
        notify(w, up[rng.below(up.len())]);
    } else if r < 28 {
        let open: Vec<usize> = up.iter().copied().filter(|&i| w.pages_open[i]).collect();
        if !open.is_empty() {
            let i = open[rng.below(open.len())];
            // (An open page: THIS build's asks its node to decide in its request (`Request::Decide`) and answers the reads
            // it waits on — it decides nothing (G2c 3b); an OLD BUILD's (v465 and before, during the rollout) decides beside
            // its node on its own picture.)
            if w.old_build[i] {
                old_page(w, people, rng, i);
            } else {
                let before = w.net.st.clone();
                page_decides(w, rng, i);
                if w.net.st != before {
                    let changed = w.net.st.iter().filter(|(id, st)| before.get(*id) != Some(*st)).count() + before.keys().filter(|id| !w.net.st.contains_key(*id)).count();
                    w.stub_wrote.push(format!("{}'s page (this build) changed {changed} contract(s) itself", letter(i)));
                }
            }
        }
    } else {
        let n = pending[rng.below(pending.len())];
        let k = rng.below(w.nodes[n].outbox.len());
        let f = if faults { rng.below(100) } else { 0 };
        if w.slow_files == Some(n) && files_write(w, n, &w.nodes[n].outbox[k]) {
            // SLOW: its files' writes to the back, every time (`World::slow_files`).
            let io = w.nodes[n].outbox.remove(k);
            w.nodes[n].outbox.push(io);
        } else if f >= 65 && f < 80 {
            // DELAYED: to the back.
            let io = w.nodes[n].outbox.remove(k);
            w.nodes[n].outbox.push(io);
        } else if f >= 80 && f < 87 && matches!(w.nodes[n].outbox[k], Io::Get { .. }) {
            // A READ DROPPED: never answered (the door lets it go after its wake-ups; the stalled round runs again). A
            // write is never dropped here — delayed, it lands late (the plan's scheduler: the door's backoff asks a read
            // again; a write's answer is the host's).
            w.nodes[n].outbox.remove(k);
        } else {
            let io = w.nodes[n].outbox.remove(k);
            deliver(w, n, io, f >= 87, rng);
        }
    }
}
/// A PAGE ASKS ITS NODE TO DECIDE (`Request::Decide`, in its request — G2c phase 2), now and then as about to write —
/// the node reads for its round itself (ONE READ PATH).
fn page_decides(w: &mut World, rng: &mut Rng, n: usize) {
    // (An UPLOAD into a space whose files hold no salt yet — G2c 4a: the page asks its node for the first; this build's
    // pages only.)
    let salt = w.unsalted && !w.old_build[n] && w.salt_asker.is_none_or(|a| a == n) && rng.chance(25);
    let why = if salt { identity::DECIDE_SALT } else if rng.chance(40) { identity::DECIDE_WRITE } else { identity::DECIDE_LOOK };
    w.salt_asked |= salt;
    let stir: [u8; 32] = blake3::derive_key("sim page stir", &rng.next().to_le_bytes());
    let app = [9u8; 32];
    let node = &mut w.nodes[n];
    let a = identity::serve(&mut node.h, Request::Decide { space: Some(SPACE), stir, why }, app);
    assert!(matches!(a, identity::Answer::Decided { .. }), "a page's Decide is answered Decided: {a:?}");
    let out = crate::node::page_asked(&mut node.h);
    emit(&mut node.outbox, out);
    // (A WRITE: sealed with what the identity holds now — the node's mark; the page computes and sends none. None: the
    // write refused for now, as `storage` refuses it.)
    if why == identity::DECIDE_WRITE {
        let node = &w.nodes[n];
        w.page_writes.0 += 1;
        if identity::latest_epoch(&node.h, &node.member, SPACE).is_some() {
            w.page_writes.1 += 1;
        }
    }
}
/// A page asking its node to decide, LOOKING (no write).
fn page_looks(w: &mut World, n: usize) {
    let app = [9u8; 32];
    let node = &mut w.nodes[n];
    let a = identity::serve(&mut node.h, Request::Decide { space: Some(SPACE), stir: [0x5A; 32], why: identity::DECIDE_LOOK }, app);
    assert!(matches!(a, identity::Answer::Decided { .. }), "a page's Decide is answered Decided: {a:?}");
    let out = crate::node::page_asked(&mut node.h);
    emit(&mut node.outbox, out);
}
/// I-r: each node up, since `since` (its sequence when the space became one it only knows of): its latest word `listed`
/// where the list names its account (the owner's too), and never `listed` where it does not.
fn known_judged(w: &World, people: &People, since: &[u64]) -> Option<String> {
    let listed = roster(w, people);
    for (i, n) in w.nodes.iter().enumerate().filter(|(i, _)| !w.down.contains(i)) {
        let words: Vec<_> = identity::upkeep_decided(&n.h, &n.member).into_iter().filter(|d| d.space == SPACE && d.seq > since[i] && [craftworks_rules::steps::LISTED, craftworks_rules::steps::NOT_LISTED].contains(&d.step.as_str())).collect();
        let last = words.iter().max_by_key(|d| d.seq).map(|d| d.step.clone());
        if i == 0 || listed.contains(&people.did(i)) {
            if last.as_deref() != Some(craftworks_rules::steps::LISTED) {
                return Some(format!("node {} — its account on the list — said {last:?}, not `listed`", letter(i)));
            }
        } else if words.iter().any(|d| d.step == craftworks_rules::steps::LISTED) {
            return Some(format!("node {} — its account not on the list — said `listed`", letter(i)));
        }
    }
    None
}
fn wake(w: &mut World, n: usize) {
    w.clock += 20;
    let node = &mut w.nodes[n];
    let wk = identity::upkeep_wakeups(&node.h) + 1;
    node.h.set_secret(identity::UPKEEP_WAKEUPS, &wk.to_le_bytes());
    identity::upkeep_set_clock(&mut node.h, w.clock);
    let (_, out) = crate::node::wakeup(&mut node.h);
    emit(&mut node.outbox, out);
}
fn notify(w: &mut World, n: usize) {
    // (WHAT IS NOTIFIED: what a node SUBSCRIBED — the network's model (G2c 3a.3: every scenario). Before, the test read
    // `subs && !HELD_ONLY || held`: every copy the door held was notified too, so a copy held unsubscribed was never
    // stale here — live k95-long-tree's mechanism could not occur, nor a page-held copy of another member's feed never
    // let go. A copy held from a page's word is followed by the PAGE (`page_follows`). `SIM_NOTIFY_UNION=1`: the old
    // union model; `SIM_NOTIFY_HELD_ONLY=1` with it: held only.)
    let held_only = std::env::var("SIM_NOTIFY_HELD_ONLY").is_ok();
    let subscribed_only = !std::env::var("SIM_NOTIFY_UNION").is_ok();
    let changed: Vec<([u8; 32], Vec<u8>)> = w.net.st.iter().filter(|(id, st)| (if subscribed_only { w.nodes[n].subs.contains(*id) } else { w.nodes[n].subs.contains(*id) && !held_only || crate::door::held(&w.nodes[n].h, id).is_some() }) && w.nodes[n].told.get(*id) != Some(*st) && (w.nf.heartbeat || w.nodes[n].lost.get(*id) != Some(*st))).map(|(id, st)| (*id, st.clone())).collect();
    for (id, st) in changed {
        // (THE FAULTS: an inbox put not seen yet — pushed later; a push DROPPED — lost for good, its copy stale.)
        if inbox_late(w, n, &id) {
            continue;
        }
        if push_dropped(w, n, &id, &st) {
            w.nf.dropped += 1;
            if TRACING.with(|t| t.get()) {
                let seq = w.net.params.get(&id).and_then(|p| crate::versioned::seq_of(p, &st));
                eprintln!("PUSH LOST to {} at w{}: {} seq {seq:?}", letter(n), identity::upkeep_wakeups(&w.nodes[n].h), hex(&id[..4]));
            }
            w.nodes[n].lost.insert(id, st);
            continue;
        }
        let node = &mut w.nodes[n];
        node.lost.remove(&id);
        node.told.insert(id, st.clone());
        if TRACING.with(|t| t.get()) {
            eprintln!("notified {} at w{}: {}", (b'A' + n as u8) as char, identity::upkeep_wakeups(&node.h), hex(&id[..4]));
        }
        let (_, out) = crate::node::notified(&mut node.h, id, &st);
        emit(&mut node.outbox, out);
    }
}
/// A PEER's STALE answer `picked` for `id` as the node's delegate sees it: merged into the node's own copy (`held`) by
/// the contract's rule (`merged`; false — the old model: as picked, the node's copy moved back to it).
fn stale_through_node(net: &Net, id: &[u8; 32], held: Option<&[u8]>, picked: Option<Vec<u8>>, merged: bool) -> Option<Vec<u8>> {
    match (held, picked) {
        (Some(held), Some(st)) if merged => net.merge_local(id, Some(held), &st).or(Some(st)),
        (Some(held), None) if merged => Some(held.to_vec()),
        (_, st) => st,
    }
}
#[test]
fn a_stale_answer_reaches_the_delegate_merged_into_its_nodes_copy() {
    // A tail at seq 1 and 2 (A's acts, say): the node holds seq 2, a peer answers seq 1.
    let mut f = crate::follow_tests::Feed::new(&SigningKey::from_bytes(&[0x51; 32]), "acts", "acts", &[]);
    f.put("k1", "v");
    let one = f.o.state();
    f.put("k2", "v");
    let two = f.o.state();
    let mut net = Net::default();
    net.seed_tail(&f.o);
    let id = f.o.id_bytes();
    let seq = |s: &Option<Vec<u8>>| s.as_deref().and_then(|s| crate::versioned::seq_of(&f.o.params, s));
    // THE RULE: never below the node's own copy — a stale state, or none.
    assert_eq!(seq(&stale_through_node(&net, &id, Some(&two), Some(one.clone()), true)), Some(2), "a stale answer merged into the node's seq 2");
    assert_eq!(seq(&stale_through_node(&net, &id, Some(&two), None, true)), Some(2), "not there over a held copy: the held copy");
    // CONTROL: an answer past the node's copy stands; a node holding nothing takes it as it is.
    assert_eq!(seq(&stale_through_node(&net, &id, Some(&one), Some(two.clone()), true)), Some(2));
    assert_eq!(seq(&stale_through_node(&net, &id, None, Some(one.clone()), true)), Some(1));
    // NEGATIVE CONTROL (d72a7cb's model, `SIM_STALE_UNMERGED`): the node's seq 2 answered as seq 1.
    assert_eq!(seq(&stale_through_node(&net, &id, Some(&two), Some(one), false)), Some(1));
}
fn deliver(w: &mut World, n: usize, io: Io, stale: bool, rng: &mut Rng) {
    use crate::upkeep::Reply;
    let reply = match &io {
        Io::Get { id, .. } if stale => {
            let hist = w.net.history.get(id).cloned().unwrap_or_default();
            let st = if hist.len() > 1 { Some(hist[rng.below(hist.len() - 1)].clone()) } else { w.net.st.get(id).cloned() };
            // (A PEER's STALE STATE reaches the delegate through ITS NODE's copy: freenet merges an answer into what the
            // node holds by the contract's own rule (`update_state` — a tail's rank, a bag's union) and answers the
            // merge — never below what the node held. G2c 3c/3d.8, sim join 206 / long-feed 900 at 1000 seeds: C's node
            // held A's acts at seq 2 (its versioned copy's UPDATE, merged), a stale GET answered seq 1 AND moved the
            // node's own copy back to it — C judged "not on the space's list" one step behind its own node's copy, to
            // the first rest. `SIM_STALE_UNMERGED=1`: the old model.)
            Reply::Got { id: *id, state: stale_through_node(&w.net, id, w.nodes[n].told.get(id).map(|v| &v[..]), st, !STALE_UNMERGED.with(|f| f.get()) && std::env::var("SIM_STALE_UNMERGED").is_err()) }
        }
        // (A node's freenet answers what it holds — stale where a push was lost: `node_copy`.)
        Io::Get { id, .. } if w.nodes[n].lost.contains_key(id) || inbox_late(w, n, id) => Reply::Got { id: *id, state: node_copy(w, n, id) },
        _ => {
            let before: Vec<[u8; 32]> = all_ops(w, &w.net.st).iter().map(|(_, o)| hash_of(o)).collect();
            let st0 = w.net.st.clone();
            let r = w.net.answer(&io);
            for (id, st) in &w.net.st {
                if st0.get(id) != Some(st) {
                    w.nf.changed_at.insert(*id, w.clock);
                }
            }
            // (THIS node's own write moves its own copy: what it sent, MERGED INTO WHAT IT HELD — never the network's
            // newest, which it may not have — and its local subscribers, its delegate, told of the merge (freenet
            // `executor_impl.rs:2376-2414`). G2c 3c/3d.7, sim join seed 184 at 1000 seeds: B's node UPDATEd A's acts
            // with a versioned copy of seq 1; the sim took B's copy for the network's seq 2 and never pushed seq 2 to
            // it — B judged C unlisted for good.)
            let wrote = match &io {
                Io::Update { id, delta } => Some((*id, delta.clone())),
                Io::Put { state, .. } => match &r { crate::upkeep::Reply::Put { id, .. } => Some((*id, state.clone())), _ => None },
                _ => None,
            };
            if let Some((id, sent)) = wrote {
                let held = w.nodes[n].told.get(&id).cloned();
                let local = w.net.merge_local(&id, held.as_deref(), &sent).or_else(|| w.net.st.get(&id).cloned());
                if let Some(st) = local {
                    w.nodes[n].lost.remove(&id);
                    if held.as_ref() != Some(&st) {
                        w.nodes[n].told.insert(id, st.clone());
                        if w.nodes[n].subs.contains(&id) {
                            let (_, out) = crate::node::notified(&mut w.nodes[n].h, id, &st);
                            emit(&mut w.nodes[n].outbox, out);
                        }
                    }
                }
            }
            if TRACING.with(|t| t.get()) && !matches!(io, Io::Get { .. }) {
                let after: Vec<[u8; 32]> = all_ops(w, &w.net.st).iter().map(|(_, o)| hash_of(o)).collect();
                let gone: Vec<String> = before.iter().filter(|h| !after.contains(h)).map(|h| hex(&h[..4])).collect();
                let new: Vec<String> = after.iter().filter(|h| !before.contains(h)).map(|h| hex(&h[..4])).collect();
                if !gone.is_empty() || !new.is_empty() {
                    eprintln!("write by {} at w{}: {:?} new {new:?} GONE {gone:?}", (b'A' + n as u8) as char, identity::upkeep_wakeups(&w.nodes[n].h), r);
                } else if std::env::var("SIM_TRACE_WRITES").is_ok() {
                    eprintln!("wrote by {} at w{}: {:?}", (b'A' + n as u8) as char, identity::upkeep_wakeups(&w.nodes[n].h), r);
                }
            }
            r
        }
    };
    let node = &mut w.nodes[n];
    match reply {
        Reply::Got { id, state } => {
            if TRACING.with(|t| t.get()) {
                let seq = state.as_ref().and_then(|s| w.net.params.get(&id).and_then(|p| craftec_tail_contract::read(p, s)).and_then(|(_, t)| t).map(|t| t.signed.seq));
                eprintln!("got by {} at w{}: {} {} seq {seq:?}{}", (b'A' + n as u8) as char, identity::upkeep_wakeups(&node.h), hex(&id[..4]), if state.is_some() { "state" } else { "NONE" }, if stale { " (stale)" } else { "" });
            }
            if matches!(io, Io::Get { subscribe: true, .. }) {
                crate::door::subscribed(&mut node.h, &id, true);
                node.subs.insert(id);
            }
            if let Some(st) = &state {
                node.told.insert(id, st.clone());
            }
            if let Some((_, _, out)) = crate::node::got(&mut node.h, id, state) {
                emit(&mut node.outbox, out);
            }
        }
        Reply::Put { id, ok } => {
            emit(&mut node.outbox, crate::node::put(&mut node.h, id, ok).1);
            emit(&mut node.outbox, crate::node::follow(&mut node.h));
        }
        Reply::Updated { id, ok } => emit(&mut node.outbox, crate::node::updated(&mut node.h, id, ok).1),
    }
}

thread_local! {
    /// I-q: each node run's output past freenet's limit — its operations (`door::ops_of`), the most so far.
    static OVER_OPS: std::cell::RefCell<(usize, usize)> = const { std::cell::RefCell::new((0, 0)) };
}
/// A RUN's OUTPUT, into its node's outbox — under the network's 100 ms rule (FOUNDATION "A WRITE IS SPACED"; freenet
/// 0.2.146 `node.rs:1763-1772`): a run's output leaves together, so a SECOND UPDATE of one contract in it reaches the
/// receiving peer within 100 ms of the first and is DROPPED there — answered ok to its sender (its own node took it),
/// never applied to the network (`testnet::DROPPED`), never repaired. Always on: it is how the network is
/// (`SIM_NO_UPDATE_DROP=1`: off).
fn emit(outbox: &mut Vec<Io>, out: Vec<Io>) {
    let ops: usize = out.iter().map(crate::door::ops_of).sum();
    if ops > crate::door::MAX_OPS_PER_RUN {
        OVER_OPS.with(|o| {
            let mut o = o.borrow_mut();
            o.0 += 1;
            o.1 = o.1.max(ops);
        });
    }
    if std::env::var("SIM_NO_UPDATE_DROP").is_ok() {
        return outbox.extend(out);
    }
    let mut sent = BTreeSet::new();
    if TRACING.with(|t| t.get()) && std::env::var("SIM_TRACE_WRITES").is_ok() {
        for x in &out {
            match x {
                Io::Put { code, params, .. } => eprintln!("  emit PUT {code:?} {}", hex(&params[..4.min(params.len())])),
                Io::Update { id, delta } => eprintln!("  emit UPDATE {} {}B", hex(&id[..4]), delta.len()),
                Io::Get { .. } => {}
            }
        }
    }
    for x in out {
        match x {
            Io::Update { id, delta } if !sent.insert(id) => { if std::env::var("SIM_DUP_BT").is_ok() { eprintln!("DUP UPDATE {}: {}", hex(&id[..4]), std::backtrace::Backtrace::force_capture()); } outbox.push(Io::Update { id, delta: [crate::testnet::DROPPED, &delta[..]].concat() }) }
            x => outbox.push(x),
        }
    }
}

/// QUIESCENCE: every ask answered in order, no fault; every node notified and woken; until nothing moves.
fn settle(w: &mut World, people: &People, count: &mut Count, removals: &[[u8; 32]]) {
    let mut rng = Rng::new(7);
    // (At rest once QUIET-in-a-row passes moved nothing — past a stalled round's wake-ups and the door's letting go.)
    const QUIET: usize = 8;
    let mut quiet = 0;
    for _ in 0..120 {
        let before = w.net.st.clone();
        let mut guard = 0;
        while let Some(n) = (0..w.nodes.len()).find(|&i| !w.down.contains(&i) && !w.nodes[i].outbox.is_empty()) {
            let io = w.nodes[n].outbox.remove(0);
            deliver(w, n, io, false, &mut rng);
            check_step(w, people, count, removals);
            guard += 1;
            assert!(guard < 20_000, "quiescence ends");
        }
        for n in (0..w.nodes.len()).filter(|i| !w.down.contains(i)).collect::<Vec<_>>() {
            notify(w, n);
            wake(w, n);
        }
        if w.net.st == before {
            quiet += 1;
            if quiet == QUIET {
                return;
            }
        } else {
            quiet = 0;
        }
    }
    count.violations.push("quiescence never reached in 120 passes".into());
}

/// THE INVARIANTS after a step (I-a's "at most", I-c, I-d).
fn check_step(w: &World, people: &People, count: &mut Count, removals: &[[u8; 32]]) {
    count.checks += 1;
    let decided = crate::decide::DECIDED.with(|d| std::mem::take(&mut *d.borrow_mut()));
    for (what, missing) in decided {
        if !missing.is_empty() {
            let inv = if what == "mark cleared" { "I-c" } else { "I-d" };
            count.once(inv, format!("step {}: {inv} — {what} on a picture missing {}", count.steps, crate::picture::said(&missing)));
        }
    }
    let _ = people;
    if let Some(v) = w.page_marks_moved.first() {
        count.once("I-h", format!("step {}: I-h — {v}", count.steps));
    }
    if let Some(v) = w.stub_wrote.first() {
        count.once("I-e", format!("step {}: I-e — {v}", count.steps));
    }
    if let Some(v) = one_key_change(w, removals, false) {
        count.once("I-a", format!("step {}: I-a — {v}", count.steps));
    }
    if let Some(v) = one_salt(w, people, removals.len(), false) {
        count.once("I-a", format!("step {}: I-a — {v}", count.steps));
    }
    {
        let mut by_n: BTreeMap<i64, BTreeSet<String>> = BTreeMap::new();
        for (_, n, sec) in salts(w) {
            by_n.entry(n).or_default().insert(sec);
        }
        if by_n.values().any(|x| x.len() > 1) {
            SEED_SALTS_DIVERGED.with(|f| f.set(true));
        }
    }
    dropped_update(w, count);
    over_ops(count);
}
/// I-q NO RUN SENDS MORE THAN freenet's LIMIT (v466 check, 12-08 — freenet 0.2.146 `MAX_NETWORK_CONTRACT_OPS_PER_PARK`,
/// 4 a run: the rest answered "not there"): every node run's output holds at most `door::MAX_OPS_PER_RUN` network
/// operations (a GET 1, its SUBSCRIBE 1 more, an UPDATE 1). (On a6d986e: a wake-up after the page closed sent ~50.)
fn over_ops(count: &mut Count) {
    let (n, most) = OVER_OPS.with(|o| *o.borrow());
    if n > 0 {
        count.once("I-q", format!("step {}: I-q — {n} run(s) sent more than {} network operations (the most: {most})", count.steps, crate::door::MAX_OPS_PER_RUN));
    }
}
/// I-p EVERY UPDATE A NODE SENDS LANDS (G2c 3c/3d.5, FOUNDATION "A WRITE IS SPACED"): none is dropped at the receiving peer
/// by freenet's 100 ms rule (`emit`) — a node's run sends at most one UPDATE of a contract. (On 9d8cf1e: a node's run
/// stepped its own feed twice and sent both.)
fn dropped_update(w: &World, count: &mut Count) {
    if let Some(id) = w.net.dropped.first() {
        count.once("I-p", format!("step {}: I-p — an UPDATE of {} dropped at the receiving peer: a second of that contract in one run ({} dropped so far)", count.steps, hex(&id[..4]), w.net.dropped.len()));
    }
}
/// I-n A LISTED ACCOUNT's SPACE IS NEVER SAID NOT ITS OWN (G2c 3c/3d.3 — live upgrade gate, 12-02: a page forgot a DM it
/// was listed in on its own read): no node of an account in `listed` (listed before the run and still: every node read it
/// whole before) has `not-listed` as its latest word on the space — its page would forget it. (Its rule's negative
/// control is follow_tests `g2c3cd3_*`'s `NO_LISTED_ONCE`: in the sim a stale answer of a feed read before is caught by
/// `picture::behind` first — measured 12-02, `NO_LISTED_ONCE` on, 20 seeds, every scenario: no I-n.)
fn not_listed_said(w: &World, people: &People, listed: &[String]) -> Option<String> {
    for (i, n) in w.nodes.iter().enumerate() {
        if !listed.contains(&people.did(i)) {
            continue;
        }
        let last = identity::upkeep_decided(&n.h, &n.member).into_iter().filter(|d| d.space == SPACE).max_by_key(|d| d.seq);
        if let Some(d) = last.filter(|d| d.step == craftworks_rules::steps::NOT_LISTED) {
            return Some(format!("node {} said its listed account's space is not its own: {}", (b'A' + i as u8) as char, d.why));
        }
    }
    None
}
/// The SALT of the space's files the owner's first upload made (n 0).
const SALT0: [u8; 32] = [0x55; 32];
/// EVERY SALT ANY DEVICE's `files` HOLDS: `(device, n, secret hex)` — its `salt` row and each `salt/<n>` kept — read with
/// every generation any node holds (a rotation is sealed with the generation its writer wrote with).
fn salts(w: &World) -> Vec<(usize, i64, String)> {
    let name = table::table_name(&SPACE, "files");
    let mut keys: BTreeMap<u64, [u8; 32]> = [(0, S0)].into_iter().collect();
    for n in &w.nodes {
        for e in identity::kept_epochs(&n.h, &n.member, &Some(SPACE)) {
            if let Some(sec) = identity::epoch_secret(&n.h, &n.member, SPACE, e) {
                keys.insert(e, sec);
            }
        }
    }
    let mut out = Vec::new();
    for (i, node) in w.nodes.iter().enumerate() {
        let mut o = data::Open::new(TAIL, &node.member, &blinded("files"));
        o.set_table_key(identity::space_table_key(&SPACE, &name));
        for (e, sec) in &keys {
            o.epoch_key(*e, Some(identity::epoch_table_key(sec, &name)), false);
        }
        let Some(st) = w.net.st.get(&o.id_bytes()) else { continue };
        o.absorb(st);
        let rows = loop {
            match o.opened() {
                Ok(data::Step::Ready(rows)) => break rows,
                Ok(data::Step::Need(cids)) => {
                    let mut fed = false;
                    for cid in cids {
                        for code in [BLOCK, SEALED] {
                            if let Some(b) = w.net.st.get(&crate::testnet::id(code, &cid)) {
                                fed |= o.absorb_block(&cid, b);
                            }
                        }
                    }
                    if !fed {
                        break Default::default();
                    }
                }
                _ => break Default::default(),
            }
        };
        for (k, env) in rows {
            let Some(v) = craftworks_feed::open(&env).and_then(|r| r.value) else { continue };
            let (Ok(k), Ok(v)) = (String::from_utf8(k), String::from_utf8(v)) else { continue };
            if k == "salt" {
                if let Some((sec, n, _)) = craftworks_rules::rekey::parse_salt(&v) {
                    out.push((i, n, hex(sec)));
                }
            } else if let Some(n) = k.strip_prefix("salt/").and_then(|n| n.parse::<i64>().ok()) {
                out.push((i, n, v));
            }
        }
    }
    out
}
/// A WRITE of node `i`'s FILES feed (`Scenario::leaves`): its UPDATE, its first PUT, or its versioned copy (a Sealed put
/// whose state is a step of that feed).
fn files_write(w: &World, i: usize, io: &Io) -> bool {
    let o = data::Open::new(TAIL, &w.nodes[i].member, &blinded("files"));
    let id = o.id_bytes();
    match io {
        Io::Update { id: x, .. } => *x == id,
        Io::Put { params, state, .. } => {
            if crate::testnet::id(TAIL, params) == id {
                return true;
            }
            let mut f = data::Open::new(TAIL, &w.nodes[i].member, &blinded("files"));
            f.set_table_key(identity::space_table_key(&SPACE, &table::table_name(&SPACE, "files")));
            f.absorb(state)
        }
        Io::Get { .. } => false,
    }
}
/// A WRITE of node `i`'s `departed` or `pub-departed` feed (`Scenario::early`): its UPDATE, its first PUT, or its
/// versioned copy.
fn departed_write(w: &World, i: usize, io: &Io) -> bool {
    let feeds = || {
        let d = {
            let mut o = data::Open::new(TAIL, &w.nodes[i].member, &blinded("departed"));
            o.set_table_key(identity::space_table_key(&SPACE, &table::table_name(&SPACE, "departed")));
            o
        };
        let mut p = data::Open::new(TAIL, &w.nodes[i].member, &table::table_name(&SPACE, "pub-departed"));
        p.public = true;
        [d, p]
    };
    match io {
        Io::Update { id: x, .. } => feeds().iter().any(|o| o.id_bytes() == *x),
        Io::Put { params, state, .. } => {
            let id = crate::testnet::id(TAIL, params);
            feeds().iter().any(|o| o.id_bytes() == id) || feeds().into_iter().any(|mut o| o.absorb(state))
        }
        Io::Get { .. } => false,
    }
}
/// THE SPACE's `files` AS ITS READERS MERGE IT: every listed account's device's feed, merged (`feed::merge` — the
/// longest chain, then the highest id: the same on every node that reads them).
fn merged_files(w: &World, people: &People) -> BTreeMap<Vec<u8>, craftworks_feed::Row> {
    let name = table::table_name(&SPACE, "files");
    let mut keys: BTreeMap<u64, [u8; 32]> = [(0, S0)].into_iter().collect();
    for n in &w.nodes {
        for e in identity::kept_epochs(&n.h, &n.member, &Some(SPACE)) {
            if let Some(sec) = identity::epoch_secret(&n.h, &n.member, SPACE, e) {
                keys.insert(e, sec);
            }
        }
    }
    let listed = roster(w, people);
    let mut feeds: Vec<([u8; 32], BTreeMap<Vec<u8>, Vec<u8>>)> = Vec::new();
    for (i, node) in w.nodes.iter().enumerate().filter(|(i, _)| listed.contains(&people.did(*i))) {
        let mut o = data::Open::new(TAIL, &node.member, &blinded("files"));
        o.set_table_key(identity::space_table_key(&SPACE, &name));
        for (e, sec) in &keys {
            o.epoch_key(*e, Some(identity::epoch_table_key(sec, &name)), false);
        }
        let Some(st) = w.net.st.get(&o.id_bytes()) else { continue };
        o.absorb(st);
        let Ok(data::Step::Ready(rows)) = o.opened() else { continue };
        let rows: BTreeMap<Vec<u8>, Vec<u8>> = rows.into_iter().collect();
        let Some(writer) = rows.values().find_map(|e| craftworks_feed::open(e)).map(|v| v.id.0) else { continue };
        let _ = i;
        feeds.push((writer, rows));
    }
    let refs: Vec<([u8; 32], &BTreeMap<Vec<u8>, Vec<u8>>)> = feeds.iter().map(|(w, r)| (*w, r)).collect();
    craftworks_feed::merge(&refs)
}
/// I-a's SALTS (12-20, FOUNDATION "ONE SALT PER REMOVAL, FROM THE MERGED GRAPH"): no salt anywhere numbered past the
/// removals; `done` (at quiescence, a world with files): the space's salts AS ITS READERS MERGE THEM are the merged key
/// tree's (`rekey::canonical` over every operation on the network: one per removal, from the generation holding it) —
/// whichever nodes wrote, whatever each read first — and numbered the removals' count. (Before 12-20 every feed's salt
/// for a number had to be the same bytes at EVERY step: one writer per removal.)
fn one_salt(w: &World, people: &People, removals: usize, done: bool) -> Option<String> {
    let all = salts(w);
    if all.is_empty() {
        return None;
    }
    let top = all.iter().map(|(_, n, _)| *n).max().unwrap_or(0);
    if top > removals as i64 {
        return Some(format!("a salt numbered {top} for {removals} removal(s)"));
    }
    // (THE FIRST SALT is never derived again — from the tree's first key change, the same on every node: one secret
    // numbered 0 at EVERY step, in every feed.)
    let zero: BTreeSet<&String> = all.iter().filter(|(_, n, _)| *n == 0).map(|(_, _, s)| s).collect();
    if zero.len() > 1 {
        let who: Vec<String> = all.iter().filter(|(_, n, _)| *n == 0).map(|(i, _, sec)| format!("{} {}", letter(*i), &sec[..8])).collect();
        return Some(format!("{} different salts numbered 0 ({}) — two first salts", zero.len(), who.join(", ")));
    }
    if !done {
        return None;
    }
    let merged = merged_files(w, people);
    let mut seen = BTreeSet::new();
    let ops: Vec<Vec<u8>> = all_ops(w, &w.net.st).into_iter().map(|(_, o)| o).filter(|o| seen.insert(hash_of(o))).collect();
    let mut g = groups::Group::empty(&SPACE, people.0[0].bee());
    g.merge_all(&ops, &truth(w, people));
    let chain = g.removal_chain(&|_| true);
    let mut secrets: BTreeMap<u64, [u8; 32]> = [(0, S0)].into_iter().collect();
    for n in &w.nodes {
        for e in identity::kept_epochs(&n.h, &n.member, &Some(SPACE)) {
            if let Some(sec) = identity::epoch_secret(&n.h, &n.member, SPACE, e) {
                secrets.insert(e, sec);
            }
        }
    }
    match crate::rekey::canonical(&merged, &chain, &|n| secrets.get(&n).copied()) {
        crate::rekey::Canon::Settled(Some(st)) if st.n == removals as i64 => None,
        crate::rekey::Canon::Settled(st) => Some(format!("{removals} removal(s), the merged salt numbered {:?} at quiescence", st.map(|s| s.n))),
        crate::rekey::Canon::Write(rows, now) => {
            let held: Vec<String> = all.iter().map(|(i, n, sec)| format!("{} {n} {}", letter(*i), &sec[..8])).collect();
            Some(format!("the merged salts are not the merged tree's: {} row(s) differ ({}), the tree's salt {} {} — held {}", rows.len(), rows.iter().map(|(k, _)| String::from_utf8_lossy(k).to_string()).collect::<Vec<_>>().join(","), now.n, &hex(now.s)[..8], held.join(", ")))
        }
        crate::rekey::Canon::Wait(why) => Some(format!("the merged tree's salts not computable at quiescence: {why}")),
    }
}
/// I-a: the nodes' removals of each put-out member — at most ONE PER NODE (12-20: every eligible node removes it at
/// once; the tree merges them), none of a member not put out; `done`: at least one unless an old page removed it — and
/// the key changes the nodes built on each removal (at most one).
fn one_key_change(w: &World, removals: &[[u8; 32]], done: bool) -> Option<String> {
    // (Each operation once, whatever feeds hold it — a node writes again what no feed held, `Group::unpublished`.)
    let mut seen = BTreeSet::new();
    let ops: Vec<(usize, Vec<u8>)> = all_ops(w, &w.net.st).into_iter().filter(|(_, o)| seen.insert(hash_of(o))).collect();
    let removes: Vec<&Vec<u8>> = ops.iter().map(|(_, o)| o).filter(|o| groups::op_info(o).is_some_and(|x| x.1 == "remove")).collect();
    let node_removes: Vec<&&Vec<u8>> = removes.iter().filter(|o| !w.page_ops.contains(&hash_of(o))).collect();
    let mut by: BTreeMap<([u8; 32], [u8; 32]), usize> = BTreeMap::new();
    for o in &node_removes {
        let Some((out, issuer)) = groups::remove_of(o) else { continue };
        if !removals.contains(&out) {
            return Some(format!("a node removed {}, never put out", hex(&out[..4])));
        }
        *by.entry((out, issuer)).or_default() += 1;
    }
    if let Some(((out, issuer), n)) = by.iter().find(|(_, n)| **n > 1) {
        return Some(format!("{n} removals of {} by one node ({})", hex(&out[..4]), hex(&issuer[..4])));
    }
    for r in &removes {
        let h = hash_of(r);
        let on: usize = ops.iter().filter(|(_, o)| !w.page_ops.contains(&hash_of(o)) && groups::op_info(o).is_some_and(|x| x.1 == "update" && x.2.contains(&h))).count();
        if on > 1 {
            return Some(format!("{on} key changes by the nodes built on one removal"));
        }
    }
    if done {
        let removed: BTreeSet<[u8; 32]> = removes.iter().filter_map(|o| groups::remove_of(o).map(|x| x.0)).collect();
        if let Some(m) = removals.iter().find(|m| !removed.contains(*m)) {
            return Some(format!("{} put out, {} not removed at quiescence", removals.len(), hex(&m[..4])));
        }
    }
    None
}
/// I-b at quiescence.
/// I-v EVERY VERSION A RECORD NAMES IS HELD (G2c 3c/3d.6, VERSIONED COPIES), at rest — within the settle's passes, no
/// heartbeat: no node's copy of a tail it reads stands below a step a record it holds names — its own identity's signed
/// step (its own write), a state it read before (`picture` seen) — and no versioned copy it wants is left unread. What
/// a node HOLDS of X is what its rounds read (`versioned::held`: the door's copy, or — short of a step its evidence named
/// — that step's copy, ONE READ PATH: nothing merged into X's copy).
fn versions_held(w: &World, people: &People) -> Option<String> {
    let listed = roster(w, people);
    // (A REMOVAL ON THE NETWORK A LISTED NODE's TREE LACKS WHILE ITS OWN LIST PUTS THE MEMBER OUT — its last round's
    // whole list (`listed …` of its in-step word) does not name the member, the network's tree no longer places it, and
    // this node's tree still does: its list was evidence of a step it never read. A node whose own list still names the
    // member — its acts' push lost too, nothing it holds naming their step — is freenet's heal's (kick+join seeds 14, 27:
    // C's acts' push lost with the key operations').)
    {
        let ops: Vec<Vec<u8>> = all_ops(w, &w.net.st).into_iter().map(|(_, o)| o).collect();
        let mut g = groups::Group::empty(&SPACE, people.0[0].bee());
        g.merge_all(&ops, &truth(w, people));
        let net = g.members();
        for (i, node) in w.nodes.iter().enumerate().filter(|(i, _)| !w.down.contains(i) && listed.contains(&people.did(*i))) {
            let placed = identity::upkeep_tree_members(&node.h, &node.member, Some(SPACE));
            let last = identity::upkeep_decided(&node.h, &node.member).into_iter().filter(|d| d.space == SPACE).max_by_key(|d| d.seq);
            // (Its own list as its last in-step word said it — `listed` by each account's short name.)
            let Some(own) = last.as_ref().filter(|d| d.step == craftworks_rules::steps::KEYS_IN_STEP).and_then(|d| d.why.split("; listed ").nth(1)).map(|l| l.split(';').next().unwrap_or("").split(',').map(str::to_string).collect::<Vec<_>>()) else { continue };
            let short = |d: String| d.get(12..20).map(str::to_string).unwrap_or(d);
            if let Some(j) = (0..4).find(|&j| !listed.contains(&people.did(j)) && !own.contains(&short(people.did(j))) && !net.contains(&people.member(j)) && placed.contains(&people.member(j))) {
                return Some(format!("{}'s node's tree places {}, whom its list puts out and the network's tree removed; {} push(es) lost this run", letter(i), letter(j), w.nf.dropped));
            }
        }
    }
    for (i, node) in w.nodes.iter().enumerate() {
        if w.down.contains(&i) {
            continue;
        }
        // (ITS OWN PICTURE NAMES A STEP IT LACKS — an operation waiting on a predecessor no feed read there holds, or its
        // listed account not placed / not listed — while a tail it reads stands behind the network: that step was there
        // to read.)
        let last = identity::upkeep_decided(&node.h, &node.member).into_iter().filter(|d| d.space == SPACE).max_by_key(|d| d.seq);
        let named = last.as_ref().is_some_and(|d| {
            d.step == craftworks_rules::steps::KEYS_NOT_PLACED && listed.contains(&people.did(i))
                || d.step == craftworks_rules::steps::NOT_LISTED && listed.contains(&people.did(i))
                // (A count of none — " 0 waiting" or "(0 waiting", as "not in the tree yet (0 waiting: …" says it — names
                // nothing: kick-two seeds 24/86, a put-out C's word read as a step it lacked.)
                || d.why.contains(" waiting") && !d.why.contains(" 0 waiting") && !d.why.contains("(0 waiting")
        });
        if named {
            let behind: Vec<String> = crate::upkeep::inputs_of(&node.h, &node.member, &SPACE)
                .iter()
                .filter_map(|id| {
                    let p = w.net.params.get(id)?;
                    let have = crate::versioned::held(&node.h, id).and_then(|st| crate::versioned::seq_of(p, &st)).unwrap_or(0);
                    let net = w.net.st.get(id).and_then(|st| crate::versioned::seq_of(p, st)).unwrap_or(0);
                    (net > have).then(|| format!("{} at {have} (network {net})", hex(&id[..4])))
                })
                .collect();
            if !behind.is_empty() {
                return Some(format!("{}'s node said \"{}\" holding {}; {} push(es) lost this run", letter(i), last.map(|d| d.why.chars().take(100).collect::<String>()).unwrap_or_default(), behind.join(", "), w.nf.dropped));
            }
        }
        for (id, params) in &w.net.params {
            let Some(held) = crate::versioned::held(&node.h, id) else { continue };
            let Some(have) = crate::versioned::seq_of(params, &held) else { continue };
            // (A STATE IT READ BEFORE — `picture` seen: its record that the step exists.)
            let seen = crate::picture::seen_seq(&node.h, &node.member, id);
            if seen > have {
                return Some(format!("{}'s node holds {} at seq {have}, behind seq {seen} it read before; {} push(es) lost this run", letter(i), hex(&id[..4]), w.nf.dropped));
            }
            if let Some(signed) = identity::signed_seq(&node.h, params).filter(|s| *s > have) {
                // (A step signed whose write never landed is no version anyone holds: only one the network holds counts.)
                let net = w.net.st.get(id).and_then(|st| crate::versioned::seq_of(params, st)).unwrap_or(0);
                if net >= signed {
                    return Some(format!("{}'s node holds {} at seq {have}, its identity signed seq {signed} (the network at {net}); {} push(es) lost this run", letter(i), hex(&id[..4]), w.nf.dropped));
                }
            }
        }
        // (EVERY INBOX ITEM A MEMBER's STEP NAMES IS HELD — G2c 3c/3d.7: its push lost or late, the inbox's owner reads
        // it from its copy, at the first rest, not on freenet's heal.)
        if let Some(inbox) = identity::upkeep_inbox(&node.h) {
            let address = identity::inbox_address(&people.0[i].did);
            let held = crate::versioned::held(&node.h, &inbox);
            let missing: Vec<String> = inbox_named(w, people, i).into_iter().filter(|e| !craftworks_account::versioned::holds(craftworks_account::versioned::Kind::Bag, &address, held.as_deref(), e)).map(|e| hex(&e[..4])).collect();
            if !missing.is_empty() {
                return Some(format!("{}'s node's inbox lacks item(s) [{}] a member's step names; {} push(es) lost this run", letter(i), missing.join(" "), w.nf.dropped));
            }
        }
        // (A copy still wanted at rest is judged by what it names — the checks above — never by the want itself: one asked
        // speculatively, `versioned::next`, may be for a step nobody made, let go on its backoff.)
    }
    None
}
/// A DEVICE's KEY OPERATIONS feed (its `pub-keyops` tail's contract id).
fn keyops_of(w: &World, i: usize) -> [u8; 32] {
    let name = table::table_name(&SPACE, "pub-keyops");
    data::Open::new(TAIL, &w.nodes[i].member, &name).id_bytes()
}
/// THE CURRENT GENERATION AS THE CHECKS OBSERVE IT (I-b, I-h): the network's tree read with A's account — clean (every
/// placed member in now) and one head, one nearest update. When that root does not decrypt for the OBSERVER only — a
/// leaf secret it never held, a node's own (G2c 3c/3d.7, sim deep-card seed 37: A's node resolved its old tab's two
/// heads with an update of its own; C's node resolved that against C's old tab's concurrent one and sealed the root to
/// A's leaf as A's node left it — A's and C's nodes in step and clean, the observer "SecretKey not found") — its number
/// by the graph: whether each listed NODE holds it is what I-b and I-h then judge.
fn observed_generation(g: &mut groups::Group, check: &impl groups::Check) -> Option<u64> {
    match g.writable_why(check) {
        Ok((n, _)) => Some(n),
        Err(why) if why.starts_with("no current generation: the root does not decrypt here") && std::env::var("SIM_OBSERVER_DECRYPTS").is_err() => g.current_number().ok(),
        // (Concurrent heads, one ELIGIBLE — 12-20: the observer, a tree merged fresh from the operations, may not open
        // it, as above; its number stands, and every listed node is checked to HOLD it below. None eligible: rootless.)
        Err(why) if why.ends_with(" heads") && std::env::var("SIM_OBSERVER_DECRYPTS").is_err() => g.current_number().ok(),
        Err(_) => None,
    }
}
fn holds_its_keys(w: &World, people: &People) -> Option<String> {
    let ops: Vec<Vec<u8>> = all_ops(w, &w.net.st).into_iter().map(|(_, o)| o).collect();
    let check = truth(w, people);
    let mut g = groups::Group::empty(&SPACE, people.0[0].bee());
    let m = g.merge_all(&ops, &check);
    if m.waiting > 0 {
        return Some(format!("{} operation(s) still waiting at quiescence: {:?}", m.waiting, m.waits));
    }
    let Some(n) = observed_generation(&mut g, &check) else { return Some(format!("no clean single head at quiescence ({} member(s), current {:?}: {:?})", g.members().len(), g.current_now().is_some(), g.writable_why(&check).err())) };
    let list = roster(w, people);
    for i in (0..4).filter(|i| !w.down.contains(i)) {
        let node = &w.nodes[i];
        let holds = identity::epoch_secret(&node.h, &node.member, SPACE, n).is_some();
        if list.contains(&people.did(i)) {
            if !g.members().contains(&people.member(i)) {
                return Some(format!("listed {} not placed at quiescence", (b'A' + i as u8) as char));
            }
            if !holds {
                return Some(format!("listed {} does not hold the current generation {n}", (b'A' + i as u8) as char));
            }
        } else if holds && w.acts.iter().any(|(_, a)| a["did"] == people.did(i)) {
            return Some(format!("put-out {} holds the current generation {n}", (b'A' + i as u8) as char));
        }
    }
    None
}

/// I-h at quiescence: every listed node that is up MARKS the current generation — what its page's write seals with
/// (`Decide { why: write }`, then the identity's mark).
fn marks_at_rest(w: &World, people: &People) -> Option<String> {
    let ops: Vec<Vec<u8>> = all_ops(w, &w.net.st).into_iter().map(|(_, o)| o).collect();
    let check = truth(w, people);
    let mut g = groups::Group::empty(&SPACE, people.0[0].bee());
    g.merge_all(&ops, &check);
    let n = observed_generation(&mut g, &check)?;
    let list = roster(w, people);
    for i in (0..4).filter(|i| !w.down.contains(i) && list.contains(&people.did(*i))) {
        let node = &w.nodes[i];
        let mark = identity::latest_epoch(&node.h, &node.member, SPACE);
        if mark != Some(n) {
            return Some(format!("listed {}'s node marks {mark:?}, the current generation is {n}: its page's write would not seal with it", letter(i)));
        }
    }
    None
}

fn letter(i: usize) -> char {
    (b'A' + i as u8) as char
}
/// I-f AT REST (G2c phase 2, FOUNDATION "Members and keys" (f)): every member that ENTERED BY ITSELF through its node (its
/// own add of itself, no page's) holds every generation BELOW its entry — those its add was built on, as the owner's
/// tree reaches them: asked for in its entering step, answered by a member that holds them.
fn holds_its_history(w: &World, people: &People) -> Option<String> {
    let mut seen = BTreeSet::new();
    let ops: Vec<Vec<u8>> = all_ops(w, &w.net.st).into_iter().map(|(_, o)| o).filter(|o| seen.insert(hash_of(o))).collect();
    let by_hash: BTreeMap<[u8; 32], &Vec<u8>> = ops.iter().map(|o| (hash_of(o), o)).collect();
    let list = roster(w, people);
    for i in (0..4).filter(|i| !w.down.contains(i) && list.contains(&people.did(*i))) {
        let me = people.member(i);
        for op in &ops {
            let Some((target, by)) = groups::add_of(op) else { continue };
            if target != me || by != me || w.page_ops.contains(&hash_of(op)) {
                continue;
            }
            let mut below = BTreeSet::new();
            let mut todo = groups::op_info(op).map(|x| x.2).unwrap_or_default();
            while let Some(h) = todo.pop() {
                if below.insert(h) {
                    if let Some(o) = by_hash.get(&h) {
                        todo.extend(groups::op_info(o).map(|x| x.2).unwrap_or_default());
                    }
                }
            }
            let below: Vec<Vec<u8>> = below.iter().filter_map(|h| by_hash.get(h).map(|o| (*o).clone())).collect();
            let mut g = groups::Group::empty(&SPACE, people.0[0].bee());
            g.merge_all(&below, &truth(w, people));
            for (n, _) in g.generations() {
                if identity::epoch_secret(&w.nodes[i].h, &w.nodes[i].member, SPACE, n).is_none() {
                    return Some(format!("{} entered by itself and does not hold generation {n} below its entry", letter(i)));
                }
            }
        }
    }
    None
}
/// I-g AT REST (G2c phase 2, moderation.js `departed`): for every account put out that a NODE took out, where its feeds
/// stood is recorded — a `pub-departed` row naming it in some member's feed.
fn departures_recorded(w: &World, people: &People, put_out: &[usize]) -> Option<String> {
    let mut seen = BTreeSet::new();
    let ops: Vec<Vec<u8>> = all_ops(w, &w.net.st).into_iter().map(|(_, o)| o).filter(|o| seen.insert(hash_of(o))).collect();
    let name = table::table_name(&SPACE, "pub-departed");
    for &j in put_out {
        let by_node = ops.iter().any(|o| !w.page_ops.contains(&hash_of(o)) && groups::op_info(o).is_some_and(|x| x.1 == "remove"));
        if !by_node {
            continue;
        }
        let named = (0..4).any(|i| {
            let mut o = data::Open::new(TAIL, &w.nodes[i].member, &name);
            o.public = true;
            let Some(st) = w.net.st.get(&o.id_bytes()) else { return false };
            o.absorb(st);
            let Ok(data::Step::Ready(rows)) = o.opened() else { return false };
            rows.iter().filter_map(|(_, env)| craftworks_feed::open(env).and_then(|r| r.value)).any(|v| serde_json::from_slice::<serde_json::Value>(&v).is_ok_and(|v| v["did"] == people.did(j)))
        });
        if !named {
            return Some(format!("{} taken out by a node, where its feeds stood recorded nowhere", letter(j)));
        }
    }
    None
}

/// I-g's RECORD (12-20): where a put-out account's devices' feeds stood is ONE record per device AS ITS READERS MERGE IT —
/// the merged `pub-departed` row and the merged record beside the removals (`members::departed_key`, every remover's)
/// the same bytes, whichever nodes removed it at once and whatever each read — and its devices are exactly that
/// account's (each with where its feeds stood: heads named), never empty rows. (Before 12-20 every row in every feed
/// had to be the same bytes: one remover wrote it.)
fn departures_one_record(w: &World, people: &People, put_out: &[usize]) -> Option<String> {
    let listed = roster(w, people);
    let mut merged: BTreeMap<&str, BTreeMap<Vec<u8>, craftworks_feed::Row>> = BTreeMap::new();
    for t in ["pub-departed", "pub-keyops"] {
        let name = table::table_name(&SPACE, t);
        let mut feeds: Vec<([u8; 32], BTreeMap<Vec<u8>, Vec<u8>>)> = Vec::new();
        for i in 0..4 {
            // (A put-out account's feeds: not read for its own record — every reader's cap.)
            if put_out.contains(&i) && !listed.contains(&people.did(i)) {
                continue;
            }
            let mut o = data::Open::new(TAIL, &w.nodes[i].member, &name);
            o.public = true;
            let Some(st) = w.net.st.get(&o.id_bytes()) else { continue };
            o.absorb(st);
            let Ok(data::Step::Ready(rows)) = o.opened() else { continue };
            let rows: BTreeMap<Vec<u8>, Vec<u8>> = rows.into_iter().filter(|(k, _)| t == "pub-departed" || std::str::from_utf8(k).ok().and_then(craftworks_rules::members::departed_device).is_some()).collect();
            let Some(writer) = rows.values().find_map(|e| craftworks_feed::open(e)).map(|v| v.id.0) else { continue };
            feeds.push((writer, rows));
        }
        let refs: Vec<([u8; 32], &BTreeMap<Vec<u8>, Vec<u8>>)> = feeds.iter().map(|(w, r)| (*w, r)).collect();
        let m = craftworks_feed::merge(&refs)
            .into_iter()
            .filter_map(|(k, r)| {
                let key = if t == "pub-keyops" { hex(&craftworks_rules::members::departed_device(std::str::from_utf8(&k).ok()?)?).into_bytes() } else { k };
                Some((key, r))
            })
            .collect();
        merged.insert(t, m);
    }
    for &j in put_out {
        let did = people.did(j);
        let devices: BTreeSet<Vec<u8>> = [hex(&w.nodes[j].member).into_bytes()].into_iter().collect();
        let mut by_key: BTreeMap<Vec<u8>, BTreeSet<Vec<u8>>> = BTreeMap::new();
        for m in merged.values() {
            for (k, r) in m {
                let Ok(x) = serde_json::from_slice::<serde_json::Value>(&r.value) else { continue };
                if x["did"] != did {
                    continue;
                }
                if x["heads"].as_object().is_none_or(|h| h.is_empty()) {
                    return Some(format!("{} recorded departed with no heads: {}", letter(j), String::from_utf8_lossy(&r.value)));
                }
                by_key.entry(k.clone()).or_default().insert(r.value.clone());
            }
        }
        if by_key.is_empty() {
            continue;
        }
        let keys: BTreeSet<Vec<u8>> = by_key.keys().cloned().collect();
        let short = |k: &Vec<u8>| String::from_utf8_lossy(&k[..k.len().min(8)]).to_string();
        if keys != devices {
            return Some(format!("{} recorded departed for devices {:?}, its devices {:?}", letter(j), keys.iter().map(short).collect::<Vec<_>>(), devices.iter().map(short).collect::<Vec<_>>()));
        }
        if let Some((k, vs)) = by_key.iter().find(|(_, vs)| vs.len() > 1) {
            return Some(format!("{} recorded departed {} different ways for device {}", letter(j), vs.len(), short(k)));
        }
    }
    None
}

/// (The trace's LEGEND: each contract id's first 4 bytes, named — whose key log, card, catalog, feed; the writers bag.)
fn legend(w: &World, people: &People) {
    let h4 = |id: &[u8; 32]| hex(&id[..4]);
    let mut l = vec![format!("{} writers bag", h4(&crate::testnet::id(BAG, &table::sealed_bag_address(&SPACE, "writers"))))];
    for i in 0..4 {
        let n = (b'A' + i as u8) as char;
        let p = &people.0[i];
        l.push(format!("{} {n}'s key log", h4(&crate::testnet::id(IDLOG, &p.did))));
        l.push(format!("{} {n}'s card", h4(&data::Open::new(TAIL, &SigningKey::from_bytes(&p.data).verifying_key().to_bytes(), "card").id_bytes())));
        let member = w.nodes[i].member;
        for t in ["tables", "pub-keyops"] {
            let name = table::table_name(&SPACE, t);
            l.push(format!("{} {n}'s {t}", h4(&data::Open::new(TAIL, &member, &name).id_bytes())));
        }
        l.push(format!("{} {n}'s acts", h4(&data::Open::new(TAIL, &member, &blinded("acts")).id_bytes())));
    }
    eprintln!("legend: {}", l.join("; "));
}

/// A SCENARIO: its world, its acts at their steps (`(step, act index into the world's acts)`), which pages are open.
struct Scenario {
    name: &'static str,
    /// The acts before the run (settled first), and the writers they made.
    before: Vec<serde_json::Value>,
    before_writers: Vec<usize>,
    /// `(step, act)`: each written at its step by the owner's page (its writer joining as it is added).
    script: Vec<(usize, serde_json::Value)>,
    pages_open: [bool; 4],
    /// Who the script puts out (their removals counted, I-a).
    put_out: Vec<usize>,
    /// How the world starts (no tree yet; rows pending in every feed).
    shape: Shape,
    /// Nodes DOWN for the run and its first rest, up for a second (an admitter away while a listed member enters by
    /// itself; back, it answers its history ask).
    down_run: Vec<usize>,
    /// Nodes down for good (their account's lowest device, asleep: concurrent heads never wait on it).
    down_always: Vec<usize>,
    /// At rest, every account's list LOSES the space (a v465 page's forget, 12-09): handed to each node as KNOWN — I-r.
    lost: bool,
    /// `(reader, writer)`: every change of the writer's key operations NEVER PUSHED to the reader until freenet's heal,
    /// and its reads of them answered from its node's stale copy — a reader not following them (live k90 r1 on 5d54195:
    /// fx at the 240-subscription cap, A's removal of B in its key operations' seq 3 never reached C's node).
    unfollowed: Option<(usize, usize)>,
    /// `(node, back)`: that node LEAVES once its removal is on the network — before its salt (G2c 3e's open item: the
    /// remover away after the removal, before the salt); `back`: up again after the rest, its writes held meanwhile
    /// landing late (a late remover — I-a's salts judged again).
    leaves: Option<(usize, bool)>,
    /// `Scenario::leaves` EARLY: the node leaves once its removal is on the network, BEFORE its departed record (I-g's
    /// open item: nobody wrote it) — every other listed node writes the record the merged key operations carry.
    early: bool,
}
impl Scenario {
    fn of(name: &'static str, before: Vec<serde_json::Value>, before_writers: Vec<usize>, script: Vec<(usize, serde_json::Value)>, pages_open: [bool; 4], put_out: Vec<usize>) -> Scenario {
        Scenario { name, before, before_writers, script, pages_open, put_out, shape: Shape::default(), down_run: Vec::new(), down_always: Vec::new(), lost: false, unfollowed: None, leaves: None, early: false }
    }
}

fn scenarios(people: &People) -> Vec<Scenario> {
    let added = |i: usize, at: u64| json!({ "act": "added", "did": people.did(i), "at": at });
    let removed = |i: usize, at: u64| json!({ "act": "remove", "did": people.did(i), "at": at });
    // (The LOWEST placed member of A, B, C — whose node resolves concurrent heads at once: down for good in `heads-down`.)
    let lowest = (0..3).min_by_key(|&i| people.member(i)).expect("three");
    let others: Vec<usize> = (0..3).filter(|&i| i != lowest).collect();
    let mut open = [false; 4];
    for &i in &others {
        open[i] = true;
    }
    vec![
        Scenario::of("join", vec![], vec![], vec![(3, added(1, 10)), (20, added(2, 11))], [false; 4], vec![]),
        Scenario::of("self-enter", vec![], vec![], vec![(3, added(2, 10))], [false, false, true, false], vec![]),
        Scenario::of("kick", vec![added(1, 10), added(2, 11)], vec![1, 2], vec![(5, removed(1, 20))], [false; 4], vec![1]),
        Scenario::of("kick+join", vec![added(1, 10), added(2, 11)], vec![1, 2], vec![(5, removed(1, 20)), (5, added(3, 21))], [false; 4], vec![1]),
        // THE KICK WITH THE TWO WHO STAY's PAGES OPEN (G2c 3e: live k90-kick-closed, C's page wrote a salt 100 s before
        // A's node wrote its own): one salt for the one removal, its nodes' alone — `kick` is the same, every page closed.
        Scenario::of("kick-open", vec![added(1, 10), added(2, 11)], vec![1, 2], vec![(5, removed(1, 20))], [true, false, true, false], vec![1]),
        // NOTHING A NEWCOMER's PLACEMENT NEEDS WAITS ON ONE NODE (FOUNDATION, 12-10): a kick and a join with a MEMBER's
        // node away for good (C: the owner's node removes, admits and answers; C's share of anything taken over). (The
        // OWNER's node away for good: `kick-remover-down`, below.)
        Scenario { down_always: vec![2], ..Scenario::of("kick+join-down", vec![added(1, 10), added(2, 11)], vec![1, 2], vec![(5, removed(1, 20)), (5, added(3, 21))], [false; 4], vec![1]) },
        // A REMOVAL WITH ITS REMOVER's NODE AWAY FOR GOOD (FOUNDATION, the audit's (3)): the owner's page kicks B, the
        // owner's node — B's remover — away for good; C's node removes B at once (every listed node does, 12-20).
        Scenario { down_always: vec![0], ..Scenario::of("kick-remover-down", vec![added(1, 10), added(2, 11)], vec![1, 2], vec![(5, removed(1, 20))], [false; 4], vec![1]) },
        Scenario::of("re-key", vec![added(1, 10), added(2, 11)], vec![1, 2], vec![(30, removed(2, 20))], [true, true, false, false], vec![2]),
        // G2c PHASE 2 — what only a page decided before, every page closed (or one asking its node, `Decide`):
        // THE TREE MADE by its creator's node (no tree yet; B added).
        Scenario { shape: Shape { no_root: true, ..Shape::default() }, ..Scenario::of("create", vec![], vec![], vec![(3, added(1, 10))], [false; 4], vec![]) },
        // A LISTED MEMBER ENTERS BY ITSELF and asks its history: the owner's node away (B placed before; C added by the
        // owner's page — then away); back at rest, it answers.
        Scenario { down_run: vec![0, 1], ..Scenario::of("enter", vec![added(1, 10)], vec![1], vec![(3, added(2, 11))], [false; 4], vec![]) },
        // CONCURRENT HEADS with the lowest placed member's node asleep for good: the others' pages make key changes at
        // once, and ask their nodes (`Decide`, as about to write too).
        Scenario { down_always: vec![lowest], ..Scenario::of("heads-down", vec![added(1, 10), added(2, 11)], vec![1, 2], vec![(40, added(3, 12))], open, vec![]) },
        // A FEED PAST THE FLUSH MARK: every device's key operations with rows pending — the nodes' writes flush their
        // public trees first.
        Scenario { shape: Shape { fill: 29, ..Shape::default() }, ..Scenario::of("long-feed", vec![], vec![], vec![(3, added(1, 10)), (20, added(2, 11))], [false; 4], vec![]) },
        // EVERY CARD IN A TREE PAST ONE LEVEL (k87-three on 81eec94): members join and one is put out, pages open asking
        // their nodes — every node reads every card whole.
        Scenario { shape: Shape { deep_cards: true, ..Shape::default() }, ..Scenario::of("deep-card", vec![added(1, 10)], vec![1], vec![(3, added(2, 11)), (30, removed(1, 20))], [true, false, true, false], vec![1]) },
        // THE KICK, ITS REMOVAL NEVER PUSHED TO A READER NOT FOLLOWING IT (live k90 r1 on 5d54195): A's key operations
        // never pushed to C until freenet's heal, C's reads of them answered from its stale copy. C's whole list puts B
        // out; at the first rest C's tree must not place B (I-v).
        // THE REMOVER LEAVES AFTER THE REMOVAL, BEFORE THE SALT (G2c 3e's open item): the owner's node removes B, its
        // removal on the network, and goes away before its salt; C's node writes the merged tree's salt at once
        // (`rekey::canonical`) — one salt, the files re-keyed. Back after the rest, the owner's node's writes
        // held meanwhile land late: the same salt, never a second (`kick-remover-leaves` stays away for good).
        Scenario { leaves: Some((0, false)), ..Scenario::of("kick-remover-leaves", vec![added(1, 10), added(2, 11)], vec![1, 2], vec![(5, removed(1, 20))], [false; 4], vec![1]) },
        // THE REMOVER LEAVES AFTER THE REMOVAL, BEFORE ITS DEPARTED RECORD (I-g): the owner's node removes B and goes away
        // before writing where B's feeds stood; C's node writes the record the merged key operations carry
        // (`keys_round::departed_converge`) — B's devices, once. Back after the rest (`-back`), the owner's node's own
        // write lands late: the same record, never a second.
        Scenario { leaves: Some((0, false)), early: true, ..Scenario::of("kick-remover-leaves-early", vec![added(1, 10), added(2, 11)], vec![1, 2], vec![(5, removed(1, 20))], [false; 4], vec![1]) },
        Scenario { leaves: Some((0, true)), early: true, ..Scenario::of("kick-remover-early-back", vec![added(1, 10), added(2, 11)], vec![1, 2], vec![(5, removed(1, 20))], [false; 4], vec![1]) },
        Scenario { leaves: Some((0, true)), ..Scenario::of("kick-remover-back", vec![added(1, 10), added(2, 11)], vec![1, 2], vec![(5, removed(1, 20))], [false; 4], vec![1]) },
        // A SPACE's FIRST SALT, ITS NODES' (G2c 4a — a page drew one on its first upload: two pages, two salts numbered
        // 0): members join with pages open, each upload asking its node; one salt numbered 0 at rest, whoever wrote it.
        // With a kick (`-kick`): the first salt, then the removal's.
        Scenario { shape: Shape { files: true, unsalted: true, ..Shape::default() }, ..Scenario::of("first-salt", vec![added(1, 10)], vec![1], vec![(3, added(2, 11))], [true, true, true, false], vec![]) },
        // …asked by the late joiner's page ALONE (C, added at step 3): its node asks its history for the first key change.
        Scenario { shape: Shape { files: true, unsalted: true, salt_asker: Some(2), ..Shape::default() }, ..Scenario::of("first-salt-joiner", vec![added(1, 10)], vec![1], vec![(3, added(2, 11))], [true, true, true, false], vec![]) },
        Scenario { shape: Shape { files: true, unsalted: true, ..Shape::default() }, ..Scenario::of("first-salt-kick", vec![added(1, 10), added(2, 11)], vec![1, 2], vec![(25, removed(1, 20))], [true, false, true, false], vec![1]) },
        // TWO PUT OUT, ONE AFTER THE OTHER (12-20): B and C kicked by the owner's page; A's and D's nodes both remove
        // each at once and salt from what each read — two removal sets, two first key changes — and converge on the
        // merged tree's salts (`rekey::canonical`).
        Scenario::of("kick-two", vec![added(1, 10), added(2, 11), added(3, 12)], vec![1, 2, 3], vec![(5, removed(1, 20)), (9, removed(2, 21))], [false; 4], vec![1, 2]),
        Scenario { unfollowed: Some((2, 0)), ..Scenario::of("kick-unfollowed", vec![added(1, 10), added(2, 11)], vec![1, 2], vec![(5, removed(1, 20))], [false; 4], vec![1]) },
    ]
}

// EVERY INVARIANT ENFORCED (11-28): any violation of I-a..I-d, at any step or at rest, fails the run — none is OPEN.
// The I-b findings of phase 1, each fixed at its cause (`.claude/g2c-plan.md` Phase 1): join seeds 48/64/100/146 and
// self-enter 30 (`Reading::bag_due`: a read took another round's answer of the writers bag before its members were read,
// read no feed, judged the space "not migrated"); self-enter 124/156 (`Missing::OwnSignedUnread`: a node decided on its
// own feed read below its page's landed step and wrote past it, dropping the page's operations); join 27, self-enter
// 96/136/161/183/198, re-key 26 (the SIMULATION's own: it notified only what a node's door held, where the network
// notifies what it SUBSCRIBED — `Node::subs`; `SIM_NOTIFY_HELD_ONLY=1` restores the old model); self-enter 5/24
// (`decide::due`: a key change alone is the lowest placed member's); self-enter 633 at 1000 seeds (`node::written_out`:
// a write answered runs the rounds that read its tail).

/// (`Shape::unsalted`: the seeds where an open page asked its node for the space's first salt — exercised, counted over
/// every thread.)
static SALT_ASKED_SEEDS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
thread_local! {
    /// (The seed being traced: its writes said as they land — `SIM_TRACE`.)
    static TRACING: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// (`Scenario::leaves`: the seeds whose remover left with its removal on the network and no salt for it yet — the
    /// case exercised, counted.)
    static LEFT_UNSALTED: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };
    /// (`Scenario::early`: the seeds whose remover left with its removal on the network and no departed record yet.)
    static LEFT_UNRECORDED: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };
    /// (12-20: this seed, some step's feeds held two salts for one number — nodes that salted from different removal
    /// sets, or one removal from two first key changes — and the seeds where it happened, counted.)
    static SEED_SALTS_DIVERGED: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    static SALTS_DIVERGED: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };
    /// (12-20: the seeds where TWO nodes removed one member at once — each its own Remove, merged.)
    static TWO_REMOVERS: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };

}
const SEEDS: u64 = 200;
const STEPS: usize = 120;

/// One scenario over `seeds`: (seeds run, steps, checks, violations — each with its seed).
fn run_scenario(people: &People, s: &Scenario, seeds: u64) -> (u64, usize, usize, Vec<String>) {
    run_scenario_seeds(people, s, seed_range(seeds))
}
fn run_scenario_seeds(people: &People, s: &Scenario, range: std::ops::Range<u64>) -> (u64, usize, usize, Vec<String>) {
    crate::duty::NO_CAP.with(|f| f.set(true)); // (The wake-up's cap apart, `duty::CAP`: a node here wakes each 20 s, freenet's minute is the cap's; the cost gates hold the cap.)
    let seeds = range.end;
    let first = range.start;
    // (The world before the run, settled once — every seed starts from it.)
    // (A scenario that puts someone out: its space has files — a salt the nodes rotate, I-a's salts.)
    let mut base = world_shaped(people, &s.before, &s.before_writers, Shape { files: s.shape.files || !s.put_out.is_empty(), ..s.shape });
    OVER_OPS.with(|o| *o.borrow_mut() = (0, 0));
    let mut c0 = Count::default();
    settle(&mut base, people, &mut c0, &[]);
    // (A negative control may already break the world before the run: caught there, before any seed.)
    if control_on() && !c0.violations.is_empty() {
        return (0, 0, c0.checks, c0.violations.into_iter().map(|v| format!("before the run: {v}")).collect());
    }
    assert!(c0.violations.is_empty(), "{}: the world before the run is sound: {:?}", s.name, c0.violations);
    if !s.before.is_empty() {
        let held = holds_its_keys(&base, people);
        if control_on() && held.is_some() {
            return (0, 0, c0.checks, vec![format!("before the run: I-b — {}", held.expect("some"))]);
        }
        assert_eq!(held, None, "{}: before the run, every listed member holds its keys", s.name);
    }
    let removals: Vec<[u8; 32]> = s.put_out.iter().map(|&i| people.member(i)).collect();
    // (Listed before the run — each node read it whole while settling: I-n.)
    let listed_before = roster(&base, people);
    let (mut steps, mut checks, mut violations) = (0, 0, Vec::new());
    for seed in range {
        let mut w = base.clone();
        w.pages_open = s.pages_open.to_vec();
        w.down = s.down_run.iter().chain(&s.down_always).copied().collect();
        let mut rng = Rng::new(seed + 1);
        // (Each open page this build's or an old build's tab, drawn for the seed.)
        w.old_build = (0..4).map(|_| rng.chance(50)).collect();
        let mut count = Count::default();
        SEED_SALTS_DIVERGED.with(|f| f.set(false));
        OVER_OPS.with(|o| *o.borrow_mut() = (0, 0));
        TRACING.with(|t| t.set(std::env::var("SIM_TRACE").ok().as_deref() == Some(&format!("{}:{seed}", s.name))));
        w.nf = NetFaults { on: true, seed, ..NetFaults::default() };
        w.slow_files = s.leaves.map(|(i, _)| i);
        w.unfollowed = s.unfollowed.map(|(reader, writer)| vec![(reader, keyops_of(&w, writer))]).unwrap_or_default();
        for step in 0..STEPS {
            count.steps = step;
            for (at, a) in &s.script {
                if *at == step {
                    let i = (0..4).find(|&i| a["did"] == people.did(i)).unwrap();
                    // (A REMOVAL made NOW: its `at` the world's clock, as a page's act carries its device's — the time a
                    // departed record carries, the same on every node. Other acts as scripted: their seeds' paths
                    // unchanged.)
                    let mut a = a.clone();
                    if a["act"] == "remove" {
                        a["at"] = json!(w.clock * 1000);
                    }
                    w.acts.push((format!("a{}", w.acts.len()), a.clone()));
                    write_acts(&mut w);
                    if a["act"] == "added" {
                        writer(&mut w, people, i);
                    }
                }
            }
            act(&mut w, people, &mut rng, true);
            // (THE REMOVER LEAVES once its removal's round is done on the network — its key operations' step and copy, its
            // departures — every write it still has to send its FILES' (a salt; slow, `World::slow_files`) —
            // `Scenario::leaves`: those held while it is away (sent late if it comes back; never, if not). Left before its
            // salt is on the network: counted.)
            if let Some((i, _)) = s.leaves {
                // (EARLY: once its removal's step and copy are out — its departed record's writes, and its files', held.)
                let other = if s.early {
                    w.nodes[i].outbox.iter().any(|io| !matches!(io, Io::Get { .. }) && !files_write(&w, i, io) && !departed_write(&w, i, io))
                } else {
                    departures_recorded(&w, people, &s.put_out).is_some() || w.nodes[i].outbox.iter().any(|io| !matches!(io, Io::Get { .. }) && !files_write(&w, i, io))
                };
                if !w.down.contains(&i) && !other && ops_in(&w.net.st, &w.nodes[i].member).iter().any(|o| groups::op_info(o).is_some_and(|x| x.1 == "remove")) {
                    w.down.insert(i);
                    if departures_recorded(&w, people, &s.put_out).is_some() {
                        LEFT_UNRECORDED.with(|c| c.set(c.get() + 1));
                    }
                    if salts(&w).iter().all(|(_, n, _)| *n < removals.len() as i64) {
                        LEFT_UNSALTED.with(|c| c.set(c.get() + 1));
                    }
                }
            }
            check_step(&w, people, &mut count, &removals);
            count.checks += 1;
            let still: Vec<String> = roster(&w, people).into_iter().filter(|d| listed_before.contains(d)).collect();
            if let Some(v) = not_listed_said(&w, people, &still) {
                count.once("I-n", format!("step {}: I-n — {v}", count.steps));
            }
        }
        // (Pages closed: the nodes alone bring it to rest — the nodes down left down. No new fault; the pushes lost stay
        // lost, an inbox put not seen yet seen after its time — NO HEARTBEAT: I-v, every version a record names held by
        // what the nodes do alone. Then freenet's own heal on, and the rest every other invariant judges.)
        w.pages_open = vec![false; 4];
        w.nf.on = false;
        w.nf.heartbeat = false;
        settle(&mut w, people, &mut count, &removals);
        // (THE REMOVER AWAY — `Scenario::leaves`: the others run on while it is, 30 minutes past the rest — nothing they
        // owe waits on it.)
        if s.leaves.is_some() {
            let until = w.clock + 2 * 15 * 60;
            while w.clock < until {
                settle(&mut w, people, &mut count, &removals);
            }
        }
        count.checks += 1;
        if let Some(v) = versions_held(&w, people) {
            count.violations.push(format!("rest before freenet's heal: I-v — {v}"));
        }
        // (I-f AT THE FIRST REST too — G2c 3c/3d.7: an inbox put unseen until freenet's heal — an ask, an answer — is
        // read from its copy by the name its putter wrote; history entered by itself held before the heartbeat. Not
        // where the answerers are DOWN through this rest (`enter`: they answer at the second).)
        if s.down_run.is_empty() {
            count.checks += 1;
            if let Some(v) = holds_its_history(&w, people) {
                count.violations.push(format!("rest before freenet's heal: I-f — {v}"));
            }
        }
        w.nf.heartbeat = std::env::var("SIM_NO_HEARTBEAT").is_err();
        settle(&mut w, people, &mut count, &removals);
        count.checks += 1;
        if let Some(v) = one_key_change(&w, &removals, true) {
            count.violations.push(format!("quiescence: I-a — {v}"));
        }
        count.checks += 1;
        if let Some(v) = one_salt(&w, people, removals.len(), true) {
            count.violations.push(format!("quiescence: I-a — {v}"));
        }
        if SEED_SALTS_DIVERGED.with(|f| f.get()) {
            SALTS_DIVERGED.with(|c| c.set(c.get() + 1));
        }
        {
            let mut by: BTreeMap<[u8; 32], BTreeSet<[u8; 32]>> = BTreeMap::new();
            for (_, o) in all_ops(&w, &w.net.st) {
                if let Some((out, issuer)) = groups::remove_of(&o).filter(|_| !w.page_ops.contains(&hash_of(&o))) {
                    by.entry(out).or_default().insert(issuer);
                }
            }
            if by.values().any(|x| x.len() > 1) {
                TWO_REMOVERS.with(|c| c.set(c.get() + 1));
            }
        }
        // (G2c 4a: an upload asked for the space's first salt — its nodes wrote it.)
        count.checks += 1;
        if w.salt_asked {
            SALT_ASKED_SEEDS.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        }
        if w.salt_asked && salts(&w).is_empty() {
            count.violations.push("quiescence: I-a — an upload asked for the space's first salt: no salt at rest".to_string());
        }
        count.checks += 1;
        if let Some(v) = holds_its_keys(&w, people) {
            count.violations.push(format!("quiescence: I-b — {v}"));
        }
        count.checks += 1;
        if let Some(v) = marks_at_rest(&w, people) {
            count.violations.push(format!("quiescence: I-h — {v}"));
        }
        count.checks += 1;
        if let Some(v) = not_listed_said(&w, people, &roster(&w, people)) {
            count.violations.push(format!("quiescence: I-n — {v}"));
        }
        // (THE REMOVER BACK — `Scenario::leaves`: its writes held while away land late; one salt still.)
        if let Some((i, true)) = s.leaves {
            w.down.remove(&i);
            settle(&mut w, people, &mut count, &removals);
            count.checks += 1;
            if let Some(v) = one_salt(&w, people, removals.len(), true) {
                count.violations.push(format!("the remover back: I-a — {v}"));
            }
            count.checks += 1;
            if let Some(v) = one_key_change(&w, &removals, true) {
                count.violations.push(format!("the remover back: I-a — {v}"));
            }
            count.checks += 1;
            if let Some(v) = departures_one_record(&w, people, &s.put_out) {
                count.violations.push(format!("the remover back: I-g — {v}"));
            }
        }
        // (The nodes down for the run back up: a second rest — what they answer, what they read.)
        if !s.down_run.is_empty() {
            w.down = s.down_always.iter().copied().collect();
            settle(&mut w, people, &mut count, &removals);
            count.checks += 1;
            if let Some(v) = holds_its_keys(&w, people) {
                count.violations.push(format!("second rest: I-b — {v}"));
            }
        }
        count.checks += 1;
        if let Some(v) = holds_its_history(&w, people) {
            count.violations.push(format!("quiescence: I-f — {v}"));
        }
        count.checks += 1;
        if let Some(v) = departures_recorded(&w, people, &s.put_out) {
            count.violations.push(format!("quiescence: I-g — {v}"));
        }
        count.checks += 1;
        if let Some(v) = departures_one_record(&w, people, &s.put_out) {
            count.violations.push(format!("quiescence: I-g — {v}"));
        }
        // I-r (RECOVERY, 12-09): every account's list LOSES the space at rest — each node handed it as KNOWN
        // (`identity::MANDATE_KNOWN`), its page asking (`Decide`) — and at the next rest each node said, since: `listed`
        // of an account the list names, never `listed` of one it does not (a real kick stays out).
        if s.lost {
            let since: Vec<u64> = w.nodes.iter().map(|n| identity::upkeep_decided(&n.h, &n.member).iter().map(|d| d.seq).max().unwrap_or(0)).collect();
            for n in 0..w.nodes.len() {
                let node = &mut w.nodes[n];
                if let Some((me, mut ms)) = identity::upkeep_mandate(&node.h, &node.member) {
                    ms.iter_mut().for_each(|m| m.state = identity::MANDATE_KNOWN.to_vec());
                    identity::upkeep_set_mandate(&mut node.h, &node.member, &me, &ms);
                }
                page_looks(&mut w, n);
            }
            settle(&mut w, people, &mut count, &removals);
            count.checks += 1;
            if let Some(v) = known_judged(&w, people, &since) {
                count.violations.push(format!("lost list: I-r — {v}"));
            }
        }
        // (A seed's trace, on asking: `SIM_TRACE=<scenario>:<seed>` — each node's recorded steps, in order.)
        if std::env::var("SIM_TRACE").ok().as_deref() == Some(&format!("{}:{seed}", s.name)) {
            legend(&w, people);
            for (i, n) in w.nodes.iter().enumerate() {
                eprintln!("--- node {} ---", (b'A' + i as u8) as char);
                let h4 = |id: &[u8; 32]| hex(&id[..4]);
                eprintln!(
                    "  at rest: round {}, dirty {}, inputs [{}], held-differs [{}], door [{}], SUBSCRIBED UNHELD STALE [{}]",
                    n.h.get_secret(crate::upkeep::ROUND).is_some_and(|b| !b.is_empty()),
                    crate::upkeep::dirty_for_tests(&n.h).len(),
                    crate::upkeep::inputs_of(&n.h, &n.member, &SPACE).iter().map(h4).collect::<Vec<_>>().join(" "),
                    w.net.st.iter().filter(|(id, st)| crate::door::held(&n.h, id).is_some_and(|x| x != **st)).map(|(id, _)| h4(id)).collect::<Vec<_>>().join(" "),
                    crate::upkeep::inputs_of(&n.h, &n.member, &SPACE).iter().map(|id| format!("{}={}", h4(id), crate::door::entry_said(&n.h, id))).collect::<Vec<_>>().join(" "),
                    n.subs.iter().filter(|id| crate::door::held(&n.h, id).is_none() && n.told.get(*id) != w.net.st.get(*id)).map(h4).collect::<Vec<_>>().join(" ")
                );
                for l in identity::upkeep_trace_lines(&n.h) {
                    eprintln!("  {l}");
                }
            }
            for (i, o) in all_ops(&w, &w.net.st) {
                let (h, kind, preds, by) = groups::op_info(&o).unwrap();
                eprintln!("op {} {kind} in {} by {} on [{}]{}", hex(&h[..4]), (b'A' + i as u8) as char, hex(&by[..4]), preds.iter().map(|p| hex(&p[..4])).collect::<Vec<_>>().join(" "), if w.page_ops.contains(&h) { " (old page)" } else { "" });
            }
        }
        steps += STEPS;
        checks += count.checks;
        violations.extend(count.violations.into_iter().map(|v| format!("seed {seed}: {v}")));
        // (A negative control stops at its first catch: one seed is the finding.)
        if control_on() && !violations.is_empty() {
            return (seed + 1, steps, checks, violations);
        }
    }
    // (THE COPIES' READ COST under the faults — every node, every seed: GETs of a copy, and how many were not there.)
    if !control_on() {
        let (gets, misses) = crate::versioned::GETS.with(|c| c.replace((0, 0)));
        eprintln!("sim {} copies read: {gets} GET(s), {misses} not there ({} seed(s))", s.name, seeds - first);
    }
    (seeds, steps, checks, violations)
}

// ---- THE ACCOUNT's TREE: a device removed (the node's account round, `account_round`) ----

/// THE ACCOUNT SCENARIO: the account's tree on its node (A's device, B's added — `account_tests::world`), B REMOVED at a
/// step (its key log moved on, A credentialed again on the new key, B not: B is off the devices list), every read under
/// the same scheduler. I-a: the node takes B out once, one key change on it; I-b: at rest the tree places A alone, one
/// head, and the node writes with its current generation; I-c, I-d as the spaces'.
fn run_account(seeds: u64) -> (u64, usize, usize, Vec<String>) {
    crate::duty::NO_CAP.with(|f| f.set(true)); // (The wake-up's cap apart, `duty::CAP`: a node here wakes each 20 s, freenet's minute is the cap's; the cost gates hold the cap.)
    let mut base = crate::account_tests::world(true);
    fresh_card(&mut base);
    let node = Node { h: std::mem::take(&mut base.h), member: base.member, key: SigningKey::from_bytes(&[0x31; 32]), outbox: Vec::new(), told: BTreeMap::new(), subs: BTreeSet::new(), lost: BTreeMap::new() };
    let mut net = std::mem::take(&mut base.net);
    for (id, st) in net.st.clone() {
        net.history.insert(id, vec![st]);
    }
    net.keep_history = true;
    let mut w = World { net, nodes: vec![node], acts: Vec::new(), page_ops: BTreeSet::new(), page_marks_moved: Vec::new(), page_writes: (0, 0), pages_open: vec![false], old_build: vec![false; 4], stub_wrote: Vec::new(), clock: NOW_S, writers_in: BTreeSet::new(), down: BTreeSet::new(), nf: NetFaults::default(), unfollowed: Vec::new(), slow_files: None, unsalted: false, salt_asked: false, salt_asker: None };
    // (B added before the run: settled.)
    OVER_OPS.with(|o| *o.borrow_mut() = (0, 0));
    let mut c0 = Count::default();
    account_settle(&mut w, &base, &mut c0);
    let (a, b) = (base.a.id.0.to_bytes(), base.b.id.0.to_bytes());
    assert!(account_tree(&w, &base, &[a, b]).1.contains(&b), "before the run: B placed");
    let (mut steps, mut checks, mut violations) = (0, 0, Vec::new());
    for seed in seed_range(seeds) {
        let mut w = w.clone();
        let mut rng = Rng::new(seed + 1);
        let mut count = Count::default();
        OVER_OPS.with(|o| *o.borrow_mut() = (0, 0));
        let mut removed = false;
        // (THE NETWORK's FAULTS of G2c 3c/3d.6 here too — G2c 3c/3d.7: pushes dropped 1 in 10 — the key log's, the devices
        // set's, the card's — so a copy the node holds can stand behind what the page wrote: what a picture judged whole
        // on it would decide on. Off at rest, freenet's heal on.)
        w.nf = NetFaults { on: true, seed, ..NetFaults::default() };
        for step in 0..STEPS {
            count.steps = step;
            if step == 5 {
                remove_b(&mut w, &base);
                removed = true;
            }
            account_act(&mut w, &mut rng);
            account_check(&w, &base, &mut count, removed);
        }
        w.nf.on = false;
        w.nf.heartbeat = true;
        account_settle(&mut w, &base, &mut count);
        if std::env::var("SIM_TRACE").ok().as_deref() == Some(&format!("device-out:{seed}")) {
            for l in identity::upkeep_trace_lines(&w.nodes[0].h) {
                eprintln!("  {l}");
            }
            let data_pub = SigningKey::from_bytes(&base.data).verifying_key().to_bytes();
            let ch = data::Open::new(TAIL, &data_pub, &crate::account_round::channel_name(&base.did)).id_bytes();
            let seq_of = |s: Option<&Vec<u8>>| s.and_then(|s| craftec_tail_contract::read(&w.net.params[&ch], s)).and_then(|(_, t)| t).map(|t| t.signed.seq);
            eprintln!("channel: net seq {:?}, door {:?}, told {:?}", seq_of(w.net.st.get(&ch)), seq_of(crate::door::held(&w.nodes[0].h, &ch).as_ref()), seq_of(w.nodes[0].told.get(&ch)));
        }
        count.checks += 2;
        let (gen, placed, heads) = account_tree(&w, &base, &[a]);
        let mark = identity::account_writing_epoch(&w.nodes[0].h, &w.nodes[0].member);
        let removes = ops_of_channel(&w, &base).iter().filter(|o| groups::op_info(o).is_some_and(|x| x.1 == "remove")).count();
        if removes != 1 {
            count.violations.push(format!("quiescence: I-a — {removes} removal(s) of B"));
        }
        if !heads {
            count.violations.push(format!("quiescence: I-l — the account's tree in more than one head (current {gen:?})"));
        }
        if placed != vec![a] || gen.is_none() || mark != gen {
            count.violations.push(format!("quiescence: I-b — placed {} member(s), one head {heads}, current {gen:?}, marked {mark:?}", placed.len()));
        }
        steps += STEPS;
        checks += count.checks;
        violations.extend(count.violations.into_iter().map(|v| format!("seed {seed}: {v}")));
        // (A negative control stops at its first catch: one seed is the finding.)
        if control_on() && !violations.is_empty() {
            return (seed + 1, steps, checks, violations);
        }
    }
    (seeds, steps, checks, violations)
}
/// B REMOVED as `removeDevice` does it: the key log moved on (the data seed kept), A credentialed again on its new key.
fn remove_b(w: &mut World, base: &crate::account_tests::World) {
    let entropy = [0x77u8; 16];
    let owner = craftworks_account::owner_seed(&entropy).unwrap();
    let lid = crate::testnet::id(IDLOG, &base.did);
    let log = craftworks_idlog_contract::read(&base.did, &w.net.st[&lid]).unwrap();
    let rotated = craftworks_account::rotate_data(&log, &entropy, &base.data).unwrap();
    w.net.set(lid, rotated.encode());
    let before = vec![identity::credential(&base.did, &base.member, &base.a.id.0.to_bytes(), &owner), identity::credential(&base.did, &[0xB1; 32], &base.b.id.0.to_bytes(), &owner)];
    let mut creds = craftworks_account::reissue(&base.did, &rotated, &entropy, &before[..1]).expect("A credentialed again");
    let card = creds.clone();
    creds.extend(before);
    page_devices(w, base, craftworks_devices_contract::encode(&creds));
    page_card_nodes(w, base, &card);
}
/// THE PAGE WRITES THE ACCOUNT's DEVICES (`identity.putDevices`): the set, and its versioned copies (`node.setCopies`,
/// the one rule — G2c 3c/3d.7).
fn page_devices(w: &mut World, base: &crate::account_tests::World, state: Vec<u8>) {
    let id = crate::account_tests::devices_id(base);
    let params = craftworks_devices_contract::params(&base.did, &contract_keys::code_hash(IDLOG));
    w.net.put_set_copies(&id, craftworks_account::versioned::Kind::Devices, &params, &state);
    w.net.set(id, state);
}
/// …and then its CARD's `nodes` (`directory.putNodes`: the credentials its tree's devices hold now, after the devices
/// contract) — the record a reader whose devices copy lags reads the lack from (G2c 3c/3d.7).
fn page_card_nodes(w: &mut World, base: &crate::account_tests::World, creds: &[Vec<u8>]) {
    use ed25519_dalek::Signer;
    let mut c: Vec<String> = creds.iter().map(hex).collect();
    c.sort();
    // (A STEP on the card as it stands — its other rows kept: `devices`, its member.)
    let key = SigningKey::from_bytes(&base.data);
    let mut o = data::Open::new(TAIL, &key.verifying_key().to_bytes(), "card");
    o.public = true;
    if let Some(st) = w.net.st.get(&o.id_bytes()).cloned() {
        o.absorb(&st);
    }
    let Some((seq, hh)) = o.prepare_rows(&[(b"nodes".to_vec(), serde_json::to_string(&c).expect("a list").into_bytes())]) else { return };
    let p = craftec_register_contract::wire::Params::parse(&o.params).expect("params");
    if o.commit(key.sign(&p.signed_message(false, seq, &hh)).to_bytes()).is_none() {
        return;
    }
    w.net.params.insert(o.id_bytes(), o.params.clone());
    w.net.set(o.id_bytes(), o.state());
    w.net.put_tail_copy(&o);
}

// ---- THE REMOVER's ROTATION: a NEW data seed, sealed for the devices that stay (`device-out-seed`) ----

/// The new data seed of `device-out-seed`'s rotation.
const NEW_SEED: [u8; 32] = [0x6F; 32];
/// I-m A REMOVED DEVICE GETS NOTHING MADE AFTER ITS REMOVAL (FOUNDATION K8.7 "A REMOVAL TAKES BACK EVERYTHING"; live
/// k87-rot on 4aabd8d, 12-01: the removed fx read a space row written after — its node had OPENED the rotation's new
/// data seed, sealed with a generation of the account's tree fx still reached, and so derived the account's new space
/// member): every generation the removed device's tree reaches — merged from every operation the old channel and the
/// cleaned rows hold, as its node would — is one made before its removal; the new seed is never sealed with one of them,
/// and at rest the tree is written with none of them.
fn removed_reaches(w: &World, base: &crate::account_tests::World, extra: &[Vec<u8>]) -> Vec<u64> {
    let (a, b) = (base.a.id.0.to_bytes(), base.b.id.0.to_bytes());
    let check = groups::AccountCheck { current: vec![a], ever: vec![a, b], writers: vec![a], leaves: [(a, base.a.leaf_key().to_bytes()), (b, base.b.leaf_key().to_bytes())].into_iter().collect() };
    let mut g = groups::Group::empty(&base.did, base.b.clone());
    let ops: Vec<Vec<u8>> = ops_of_channel(w, base).into_iter().chain(extra.iter().cloned()).collect();
    g.merge_all(&ops, &check);
    g.generations().into_iter().map(|(n, _)| n).collect()
}
/// B REMOVED BY THIS DEVICE (membership.remove → identity.removeDevice on A's page): the key log rotated to a NEW data
/// key, A credentialed again on it (the devices contract a grow-only set), the new seed pending in A's identity
/// (`DataPending`) — A's node stays on the old channel and takes B out there (`account_round`'s "the remover's own
/// rotation").
fn rotate_out_b(w: &mut World, base: &crate::account_tests::World) -> u32 {
    let entropy = [0x77u8; 16];
    let owner = craftworks_account::owner_seed(&entropy).unwrap();
    let lid = crate::testnet::id(IDLOG, &base.did);
    let log = craftworks_idlog_contract::read(&base.did, &w.net.st[&lid]).unwrap();
    let rotated = craftworks_account::rotate_data(&log, &entropy, &NEW_SEED).unwrap();
    w.net.set(lid, rotated.encode());
    let again = craftworks_account::reissue(&base.did, &rotated, &entropy, &[identity::credential(&base.did, &base.member, &base.a.id.0.to_bytes(), &owner)]).expect("A credentialed again");
    let did = crate::account_tests::devices_id(base);
    let mut all = craftworks_devices_contract::decode(&w.net.st[&did]).unwrap_or_default();
    all.extend(again.clone());
    page_devices(w, base, craftworks_devices_contract::encode(&all));
    page_card_nodes(w, base, &again);
    let seq = rotated.head().seq;
    let n = &mut w.nodes[0];
    assert!(matches!(identity::serve(&mut n.h, Request::DataPending { data: NEW_SEED, seq }, [9; 32]), identity::Answer::DataPendingIs { pending: Some(_) }), "the rotation pending here");
    seq
}
/// A's PAGE MOVES THE CHANNEL (keys.js `rotateDataNow`: it asks its node's gate — `AccountChannelClean` — until it seals,
/// with the old channel's rows as it reads them and the key log as it stands): whether the node sealed; I-m on the answer.
fn page_cleans(w: &World, base: &crate::account_tests::World, seq: u32, stir: [u8; 32], count: &mut Count) -> bool {
    let Some(mut o) = channel_open(w, base) else { return false };
    let Ok(data::Step::Ready(rows)) = o.opened() else { return false };
    let rows: Vec<(String, String)> = rows.into_iter().filter_map(|(k, v)| Some((String::from_utf8(k).ok()?, String::from_utf8(v).ok()?))).collect();
    let lid = crate::testnet::id(IDLOG, &base.did);
    let identity::Answer::ChannelCleaned { rows: out, .. } = crate::account_round::clean_channel(&w.nodes[0].h, &w.nodes[0].member, &rows, seq, NEW_SEED, &w.net.st[&lid], stir) else { return false };
    if out.is_empty() {
        return false;
    }
    count.checks += 1;
    let extra: Vec<Vec<u8>> = out.iter().filter(|(k, _)| k.starts_with("o/")).filter_map(|(_, v)| identity::unhex(v)).collect();
    let reach = removed_reaches(w, base, &extra);
    for (k, _) in out.iter().filter(|(k, _)| k.starts_with("k/")) {
        if let Some(n) = k.rsplit('/').next().and_then(|n| n.parse::<u64>().ok()).filter(|n| reach.contains(n)) {
            count.once("I-m", format!("step {}: I-m — the new data seed sealed with generation {n}, which the removed B reaches ({k})", count.steps));
        }
    }
    true
}
/// THE REMOVER's SCENARIO (`device-out-seed`): `device-out`'s account (A's node, B placed), B REMOVED BY A at step 5 —
/// a new data seed pending here — and A's page asking its node's gate at random steps after, as keys.js does, until it
/// seals; every read under the same scheduler. I-m at each seal and at rest; at rest, as `device-out`: one removal of
/// B (I-a), one head (I-l), A alone placed and marked (I-b) — and the page's gate sealed (the rotation finishes).
fn run_account_seed(seeds: u64) -> (u64, usize, usize, Vec<String>) {
    let mut base = crate::account_tests::world(true);
    fresh_card(&mut base);
    let node = Node { h: std::mem::take(&mut base.h), member: base.member, key: SigningKey::from_bytes(&[0x31; 32]), outbox: Vec::new(), told: BTreeMap::new(), subs: BTreeSet::new(), lost: BTreeMap::new() };
    let mut net = std::mem::take(&mut base.net);
    for (id, st) in net.st.clone() {
        net.history.insert(id, vec![st]);
    }
    net.keep_history = true;
    let mut w = World { net, nodes: vec![node], acts: Vec::new(), page_ops: BTreeSet::new(), page_marks_moved: Vec::new(), page_writes: (0, 0), pages_open: vec![false], old_build: vec![false; 4], stub_wrote: Vec::new(), clock: NOW_S, writers_in: BTreeSet::new(), down: BTreeSet::new(), nf: NetFaults::default(), unfollowed: Vec::new(), slow_files: None, unsalted: false, salt_asked: false, salt_asker: None };
    OVER_OPS.with(|o| *o.borrow_mut() = (0, 0));
    let mut c0 = Count::default();
    account_settle(&mut w, &base, &mut c0);
    let (a, b) = (base.a.id.0.to_bytes(), base.b.id.0.to_bytes());
    assert!(account_tree(&w, &base, &[a, b]).1.contains(&b), "before the run: B placed");
    let (mut steps, mut checks, mut violations) = (0, 0, Vec::new());
    for seed in seed_range(seeds) {
        let mut w = w.clone();
        let mut rng = Rng::new(seed + 1);
        let mut count = Count::default();
        OVER_OPS.with(|o| *o.borrow_mut() = (0, 0));
        let (mut removed, mut seq, mut sealed) = (false, 0, false);
        // (The faults, as `run_account`.)
        w.nf = NetFaults { on: true, seed, ..NetFaults::default() };
        for step in 0..STEPS {
            count.steps = step;
            if step == 5 {
                seq = rotate_out_b(&mut w, &base);
                removed = true;
            }
            if removed && !sealed && rng.below(4) == 0 {
                let stir = [rng.below(250) as u8; 32];
                sealed = page_cleans(&w, &base, seq, stir, &mut count);
            }
            account_act(&mut w, &mut rng);
            account_check(&w, &base, &mut count, removed);
        }
        w.nf.on = false;
        w.nf.heartbeat = true;
        account_settle(&mut w, &base, &mut count);
        if !sealed {
            sealed = page_cleans(&w, &base, seq, [3; 32], &mut count);
        }
        count.checks += 3;
        if !sealed {
            count.violations.push("quiescence: I-m — the rotation never sealed: the page's gate refused at rest".into());
        }
        let (gen, placed, heads) = account_tree(&w, &base, &[a]);
        let mark = identity::account_writing_epoch(&w.nodes[0].h, &w.nodes[0].member);
        if gen.is_some_and(|g| removed_reaches(&w, &base, &[]).contains(&g)) {
            count.violations.push(format!("quiescence: I-m — the removed B reaches the generation the tree is written with ({gen:?})"));
        }
        let removes = ops_of_channel(&w, &base).iter().filter(|o| groups::op_info(o).is_some_and(|x| x.1 == "remove")).count();
        if removes != 1 {
            count.violations.push(format!("quiescence: I-a — {removes} removal(s) of B"));
        }
        if !heads {
            count.violations.push(format!("quiescence: I-l — the account's tree in more than one head (current {gen:?})"));
        }
        if placed != vec![a] || gen.is_none() || mark != gen {
            count.violations.push(format!("quiescence: I-b — placed {} member(s), one head {heads}, current {gen:?}, marked {mark:?}", placed.len()));
        }
        steps += STEPS;
        checks += count.checks;
        violations.extend(count.violations.into_iter().map(|v| format!("seed {seed}: {v}")));
        if control_on() && !violations.is_empty() {
            return (seed + 1, steps, checks, violations);
        }
    }
    (seeds, steps, checks, violations)
}
fn ops_of_channel(w: &World, base: &crate::account_tests::World) -> Vec<Vec<u8>> {
    let Some(mut o) = channel_open(w, base) else { return Vec::new() };
    let Ok(data::Step::Ready(rows)) = o.opened() else { return Vec::new() };
    rows.into_iter().filter(|(k, _)| k.starts_with(b"o/")).filter_map(|(_, v)| identity::unhex(std::str::from_utf8(&v).ok()?)).collect()
}
/// The account's channel as the network holds it, opened — its tree's blocks (once a page flushed it) fed in. `None`: a
/// block not there.
fn channel_open(w: &World, base: &crate::account_tests::World) -> Option<data::Open> {
    let data_pub = SigningKey::from_bytes(&base.data).verifying_key().to_bytes();
    let name = crate::account_round::channel_name(&base.did);
    let mut o = data::Open::new(TAIL, &data_pub, &name);
    o.set_table_key(identity::table_key(&base.data, &name, 0));
    o.absorb(&w.net.st[&o.id_bytes()]);
    while let Ok(data::Step::Need(cids)) = o.opened() {
        let mut fed = false;
        for cid in cids {
            let id = table::block_id(&o, &cid, &contract_keys::code_hash(SEALED), &contract_keys::code_hash(BLOCK))?;
            fed |= w.net.st.get(&id).is_some_and(|st| o.absorb_block(&cid, st));
        }
        if !fed {
            return None;
        }
    }
    o.on_network = true;
    Some(o)
}
/// The account's tree from its channel, judged by `current`: (its current generation, whom it places, one head).
fn account_tree(w: &World, base: &crate::account_tests::World, current: &[[u8; 32]]) -> (Option<u64>, Vec<[u8; 32]>, bool) {
    let (a, b) = (base.a.id.0.to_bytes(), base.b.id.0.to_bytes());
    let check = groups::AccountCheck { current: current.to_vec(), ever: vec![a, b], writers: vec![a], leaves: [(a, base.a.leaf_key().to_bytes()), (b, base.b.leaf_key().to_bytes())].into_iter().collect() };
    let mut g = groups::Group::empty(&base.did, base.a.clone());
    g.merge_all(&ops_of_channel(w, base), &check);
    let heads = g.current_now().is_some();
    (g.writable(&check).map(|(n, _)| n), g.members(), heads)
}
fn account_act(w: &mut World, rng: &mut Rng) {
    let r = rng.below(100);
    if r < 12 || w.nodes[0].outbox.is_empty() && r < 70 {
        wake(w, 0);
    } else if r < 25 || w.nodes[0].outbox.is_empty() {
        notify(w, 0);
    } else {
        let k = rng.below(w.nodes[0].outbox.len());
        let f = rng.below(100);
        if (65..80).contains(&f) {
            let io = w.nodes[0].outbox.remove(k);
            w.nodes[0].outbox.push(io);
        } else if (80..87).contains(&f) && matches!(w.nodes[0].outbox[k], Io::Get { .. }) {
            w.nodes[0].outbox.remove(k);
        } else {
            let io = w.nodes[0].outbox.remove(k);
            deliver(w, 0, io, f >= 87, rng);
        }
    }
}
fn account_check(w: &World, base: &crate::account_tests::World, count: &mut Count, removed: bool) {
    count.checks += 1;
    dropped_update(w, count);
    // I-o: a card this step's run read naming no member — its UPDATE left in this run's output (or the card names one).
    let decided = crate::account_round::MEMBER_DECIDED.with(|d| std::mem::take(&mut *d.borrow_mut()));
    for card in decided {
        let sent = w.nodes[0].outbox.iter().any(|x| matches!(x, Io::Update { id, .. } if *id == card));
        if !sent && card_member(w, &base.did, &card) != Some(true) {
            count.once("I-o", format!("step {}: I-o — the node read its card {} naming no member and its run sent no write of it", count.steps, hex(&card[..4])));
        }
    }
    let decided = crate::decide::DECIDED.with(|d| std::mem::take(&mut *d.borrow_mut()));
    for (what, missing) in decided {
        if !missing.is_empty() {
            let inv = if what == "mark cleared" { "I-c" } else { "I-d" };
            count.once(inv, format!("step {}: {inv} — {what} on a picture missing {}", count.steps, crate::picture::said(&missing)));
        }
    }
    let ops = ops_of_channel(w, base);
    let removes: Vec<[u8; 32]> = ops.iter().filter(|o| groups::op_info(o).is_some_and(|x| x.1 == "remove")).map(|o| hash_of(o)).collect();
    if removes.len() > usize::from(removed) {
        count.once("I-a", format!("step {}: I-a — {} removal(s) of B", count.steps, removes.len()));
    }
    for r in &removes {
        let on = ops.iter().filter(|o| groups::op_info(o).is_some_and(|x| x.1 == "update" && x.2.contains(r))).count();
        if on > 1 {
            count.once("I-a", format!("step {}: I-a — {on} key changes on one removal", count.steps));
        }
    }
}
fn account_settle(w: &mut World, base: &crate::account_tests::World, count: &mut Count) {
    let mut rng = Rng::new(7);
    let mut quiet = 0;
    for _ in 0..120 {
        let before = w.net.st.clone();
        // (Bounded, as the spaces' quiescence is: a node that never stops asking FAILS the run, never hangs it.)
        let mut guard = 0;
        while !w.nodes[0].outbox.is_empty() {
            let io = w.nodes[0].outbox.remove(0);
            deliver(w, 0, io, false, &mut rng);
            account_check(w, base, count, true);
            guard += 1;
            if guard >= 20_000 {
                count.violations.push("quiescence never reached: the node's asks never ended (20000 delivered)".into());
                return;
            }
        }
        notify(w, 0);
        wake(w, 0);
        if w.net.st == before {
            quiet += 1;
            if quiet == 8 {
                // I-o AT REST: the card of the data key this node holds names the account's member.
                if let Some((_, data)) = identity::upkeep_account(&w.nodes[0].h, &w.nodes[0].member) {
                    let data_pub = SigningKey::from_bytes(&data).verifying_key().to_bytes();
                    let mut o = data::Open::new(TAIL, &data_pub, "card");
                    o.public = true;
                    if card_member(w, &base.did, &o.id_bytes()) == Some(false) {
                        count.violations.push(format!("quiescence: I-o — the account's card {} names no member", hex(&o.id_bytes()[..4])));
                    }
                }
                return;
            }
        } else {
            quiet = 0;
        }
    }
    count.violations.push("quiescence never reached".into());
}

/// A FRESH REGISTRATION's CARD (live k92 on 8750b33): devices marked, no member — what its node finds on its first round.
fn fresh_card(base: &mut crate::account_tests::World) {
    crate::account_tests::put_card_rows(&mut base.net, &base.data, &[("devices", "1".into())]);
}
/// Whether the card `id` on the network names a member its account's data key signed (`account::beekem_member`, the
/// readers' check, under the key the card is at); `None`: not there or not read whole.
fn card_member(w: &World, did: &[u8; 32], id: &[u8; 32]) -> Option<bool> {
    let st = w.net.st.get(id)?;
    let params = w.net.params.get(id)?;
    let p = craftec_register_contract::wire::Params::parse(params)?;
    let craftec_register_contract::wire::Authority::One(key) = &p.authority else { return None };
    let data_pub = key.to_bytes();
    let mut o = data::Open::new(TAIL, &data_pub, "card");
    o.public = true;
    o.absorb(st);
    let Ok(data::Step::Ready(rows)) = o.opened() else { return None };
    Some(rows.iter().any(|(k, v)| k == b"beekem" && craftworks_account::beekem_member(did, &data_pub, v).is_ok()))
}

// ---- THE ACCOUNT's TREE WITH ITS PAGE OPEN: the page's own long run of key changes, its writes asking (G2c 3b) ----

/// THE PAGE-OPEN ACCOUNT SCENARIO (`own-long-run`, live k95-long-tree on 16c3391): A's page open beside its node; at random
/// it makes KEY CHANGES of the account's tree (merged from the channel as the network holds it, written as a step SIGNED
/// by its identity — `Request::Sign`, the fork guard the node's writes share — and its generation HELD, `EpochHold`), and
/// WRITES (`Decide { why: write }`, identity.js `decide`: each answer read after its round, the reads it names answered from
/// the network, asked again while it names any); the scheduler wakes, notifies, delivers, delays, drops and stales the
/// node's asks. I-i NO ASK LEFT SHORT WHILE THE NODE COULD SETTLE ITS PICTURE: a write's or a key change's ask never
/// ends on a picture short only of a stale copy (`StateBehind`, `OwnSignedUnread`) — a read settles that. At rest (the
/// page closed): one head, A and B placed, the mark the current generation (I-b); I-c, I-d as every scenario.
/// A write's bound, in the scheduler's steps (identity.js `writing`'s `WAIT.answer`: a few of the node's wake-ups — each
/// step wakes it about one time in eight).
const WRITE_BOUND: usize = 30;
fn run_account_page(seeds: u64) -> (u64, usize, usize, Vec<String>) {
    run_account_page_with(seeds, false)
}
/// THE SECOND DEVICE JOINS WHILE THE PAGE WRITES (`device-joins`, live k95-long-tree on 81eec94): the account's tree
/// places A alone; its member NOT FOLLOWED YET (a fresh account before its mandate's first tick: `door::follows` false —
/// its round's first reads unsubscribed); B's device CREDENTIALED at step `JOIN` (the devices list on the network gains
/// it — another device's write, never this identity's); the member followed at `FOLLOWED` (its mandate handed); A's page
/// then ADDS B in its next key change (members.js `account()`'s reconcile) and writes. At rest: A and B placed, one head,
/// the mark the current generation (I-b) — before, the node held its first copy of the devices list for good, B's add
/// refused by its check, nothing after it merged, no mark ever (the write refused after its bound).
fn run_account_join(seeds: u64) -> (u64, usize, usize, Vec<String>) {
    run_account_page_with(seeds, true)
}
const JOIN: usize = 4;
const FOLLOWED: usize = 10;
fn run_account_page_with(seeds: u64, joins: bool) -> (u64, usize, usize, Vec<String>) {
    let mut base = crate::account_tests::world(!joins);
    fresh_card(&mut base);
    if joins {
        // (NOT FOLLOWED YET: its mandate last handed past `ACTIVE` wake-ups ago.)
        identity::upkeep_set_tick(&mut base.h, &base.member);
        base.h.set_secret(identity::UPKEEP_WAKEUPS, &(30 + crate::door::ACTIVE + 1).to_le_bytes());
        assert!(!crate::door::follows(&base.h, &base.member), "not followed yet");
    }
    let node = Node { h: std::mem::take(&mut base.h), member: base.member, key: SigningKey::from_bytes(&[0x31; 32]), outbox: Vec::new(), told: BTreeMap::new(), subs: BTreeSet::new(), lost: BTreeMap::new() };
    let mut net = std::mem::take(&mut base.net);
    for (id, st) in net.st.clone() {
        net.history.insert(id, vec![st]);
    }
    net.keep_history = true;
    let mut w = World { net, nodes: vec![node], acts: Vec::new(), page_ops: BTreeSet::new(), page_marks_moved: Vec::new(), page_writes: (0, 0), pages_open: vec![false], old_build: vec![false; 4], stub_wrote: Vec::new(), clock: NOW_S, writers_in: BTreeSet::new(), down: BTreeSet::new(), nf: NetFaults::default(), unfollowed: Vec::new(), slow_files: None, unsalted: false, salt_asked: false, salt_asker: None };
    // (The home page's grant of the account's channel: what its `Sign` of a step needs.)
    assert!(matches!(identity::serve(&mut w.nodes[0].h, Request::Grant { tables: vec![identity::CHANNEL.into()] }, [9; 32]), identity::Answer::Granted { .. }));
    OVER_OPS.with(|o| *o.borrow_mut() = (0, 0));
    let mut c0 = Count::default();
    account_settle(&mut w, &base, &mut c0);
    let (a, b) = (base.a.id.0.to_bytes(), base.b.id.0.to_bytes());
    assert!(joins || account_tree(&w, &base, &[a, b]).1.contains(&b), "before the run: B placed");
    assert!(!joins || !account_tree(&w, &base, &[a]).1.contains(&b), "before the run: B not placed");
    // (THE SEEDS SPLIT OVER THREADS — each its own clone of the settled world: a seed's run is independent of the others,
    // and one thread ran 1000 seeds in ~100 minutes. Their records — `decide::DECIDED`, `picture::JUDGED` — are per thread.)
    let range = seed_range(seeds);
    let threads = std::thread::available_parallelism().map_or(4, |n| n.get()).min(8) as u64;
    let chunk = (range.end - range.start).div_ceil(threads).max(1);
    let control = CONTROL.with(|c| c.get());
    let parts: Vec<(u64, usize, usize, Vec<String>)> = std::thread::scope(|sc| {
        let hs: Vec<_> = (range.start..range.end)
            .step_by(chunk as usize)
            .map(|from| {
                let (w, base) = (&w, &base);
                let to = (from + chunk).min(range.end);
                sc.spawn(move || {
                    set_control(control);
                    run_account_page_seeds(w, base, from..to, joins)
                })
            })
            .collect();
        hs.into_iter().map(|h| h.join().expect("a seed range ran")).collect()
    });
    let (mut steps, mut checks, mut violations, mut ran) = (0, 0, Vec::new(), 0);
    for (n, s, c, v) in parts {
        ran += n;
        steps += s;
        checks += c;
        violations.extend(v);
        if control_on() && !violations.is_empty() {
            break;
        }
    }
    (if control_on() && !violations.is_empty() { ran } else { seeds }, steps, checks, violations)
}
/// A SEED's BUDGET (the guard against a loop that never ends — a bounded wait must end in the simulation exactly as it
/// would live): past it, the seed FAILS, said with its seed and step, instead of hanging the run. Seeds take 1–25 s here.
const SEED_BUDGET: std::time::Duration = std::time::Duration::from_secs(300);
fn run_account_page_seeds(w0: &World, base: &crate::account_tests::World, range: std::ops::Range<u64>, joins: bool) -> (u64, usize, usize, Vec<String>) {
    crate::duty::NO_CAP.with(|f| f.set(true)); // (The wake-up's cap apart, `duty::CAP`: a node here wakes each 20 s, freenet's minute is the cap's; the cost gates hold the cap.)
    let name = if joins { "device-joins" } else { "own-long-run" };
    let (a, b) = (base.a.id.0.to_bytes(), base.b.id.0.to_bytes());
    let base = base;
    let (mut steps, mut checks, mut violations) = (0, 0, Vec::new());
    let mut slowest = (range.start, 0.0f64);
    for seed in range.clone() {
        let t0 = std::time::Instant::now();
        let mut w = w0.clone();
        w.pages_open = vec![true];
        let mut rng = Rng::new(seed + 1);
        let mut count = Count::default();
        OVER_OPS.with(|o| *o.borrow_mut() = (0, 0));
        // (THE OLD BUILD — a v465 tab still deciding on the account's tree beside its node during the rollout: drawn per
        // seed, one seed in three.)
        let old_tab = rng.chance(33);
        w.old_build[0] = old_tab;
        // (A WRITE waiting for the node's mark: the step it began — asked again every step, as identity.js `writing`
        // asks again while none, within its bound.)
        let mut writing_since: Option<usize> = None;
        for step in 0..STEPS {
            count.steps = step;
            if t0.elapsed() > SEED_BUDGET {
                count.violations.push(format!("step {step}: past its budget ({} s) — a loop that does not end", SEED_BUDGET.as_secs()));
                break;
            }
            // (B's device credentialed — the devices list on the network; then the member followed.)
            if joins && step == JOIN {
                let owner = craftworks_account::owner_seed(&[0x77; 16]).unwrap();
                let creds = vec![identity::credential(&base.did, &base.member, &a, &owner), identity::credential(&base.did, &[0xB1; 32], &b, &owner)];
                page_devices(&mut w, base, craftworks_devices_contract::encode(&creds));
            }
            if joins && step == FOLLOWED {
                let m = w.nodes[0].member;
                identity::upkeep_set_tick(&mut w.nodes[0].h, &m);
            }
            let r = rng.below(100);
            if r < 20 {
                // (THIS BUILD's page ASKS its node for a key change of its own leaf — `Decide { why: DECIDE_ROTATE }`, G2c
                // 3d: it makes none itself; an OLD BUILD's tab (v465, drawn per seed) still makes its own, beside its node.)
                if old_tab {
                    page_key_change(&mut w, &base, &mut rng);
                } else {
                    let (_, why, missing) = page_asks_account(&mut w, &mut rng, identity::DECIDE_ROTATE);
                    // (I-i FOR EVERY ASK, not the writes alone — G2c 3d: the page's key changes are ASKS now, and since 3a a
                    // short picture leaves the mark as it stood, so a write is answered whatever the picture: an ask of a
                    // key change its rounds left short ONLY of a copy the network holds past, no read on its way, is the
                    // refusal I-i names — 16c3391's rules (`NoReread`) caught here.)
                    count.checks += 1;
                    let reading = crate::door::outstanding(&w.nodes[0].h) || w.nodes[0].outbox.iter().any(|x| matches!(x, Io::Get { .. }));
                    let net = channel_open(&w, base).map_or(0, |o| o.seq());
                    let settles = |m: &crate::picture::Missing| match m {
                        crate::picture::Missing::StateBehind { seen, .. } => net >= *seen,
                        crate::picture::Missing::OwnSignedUnread { signed, .. } => net >= *signed,
                        _ => false,
                    };
                    if !reading && !missing.is_empty() && missing.iter().all(settles) {
                        count.once("I-i", format!("step {step}: I-i — a key change asked, left undecided while a read could settle its picture ({}): {why}", crate::picture::said(&missing)));
                    }
                }
            } else if writing_since.is_none() && r < 32 {
                writing_since = Some(step);
            } else {
                account_act(&mut w, &mut rng);
            }
            if let Some(since) = writing_since {
                let m = w.nodes[0].member;
                let before = identity::upkeep_decided(&w.nodes[0].h, &m).into_iter().filter(|d| d.space == [0; 32]).max_by_key(|d| d.seq).map(|d| d.seq);
                let (writing, why, missing) = page_write_account(&mut w, &mut rng);
                // (I-j, at each ask: a write answered NO MARK is answered by the case of a round OF THIS ASK — never a
                // case left by a round before while this ask's rounds recorded nothing: the page names the node's case.)
                count.checks += 1;
                let after = identity::upkeep_decided(&w.nodes[0].h, &m).into_iter().filter(|d| d.space == [0; 32]).max_by_key(|d| d.seq);
                let ran = !crate::picture::judged().is_empty() || !missing.is_empty();
                // (The answer names THIS ask's case when it says what its rounds judged missing — recorded again it stays
                // the latest, unchanged: `identity::upkeep_decide`.)
                let names_its_case = !missing.is_empty() && why.contains(&crate::picture::said(&missing));
                let on_its_way = crate::door::outstanding(&w.nodes[0].h) || w.nodes[0].outbox.iter().any(|x| matches!(x, Io::Get { .. }));
                if writing.is_none() && ran && !names_its_case && !on_its_way && after.as_ref().map(|d| d.seq) == before && before.is_some() {
                    count.once("I-j", format!("step {step}: I-j — a write answered no mark with a case its ask's rounds did not record: {}", why.chars().take(160).collect::<String>()));
                }
                if writing.is_some() || step >= since + WRITE_BOUND {
                    writing_since = None;
                }
                // (I-i, at each ask: its rounds judged their picture short ONLY of a stale copy THE NETWORK HOLDS PAST
                // (a read settles it — a step signed whose write never landed does not), and no read is on its way —
                // none handed to the page, none out to the network. WHATEVER THE MARK: since 3a a short picture leaves
                // the mark as it stood, so a write is answered with the last one while its node never settles — asking
                // "no mark" too, the 3b control `NoReread` was caught in no scenario at 200 seeds, 12-01.)
                count.checks += 1;
                // (On its way: a read out to the network, or one the door waits on the page for — the channel, or a block
                // of its tree the round walks.)
                // (…or one the scheduler still holds: a GET in the node's outbox is out to the network — G2c 3a.3, seed
                // 746 under the network's model: the channel's read sat in the outbox, its door entry already answered.)
                let reading = crate::door::outstanding(&w.nodes[0].h) || w.nodes[0].outbox.iter().any(|x| matches!(x, Io::Get { .. }));
                // (The channel opened only when the rest holds — it is the costly part.)
                let net_seq = || channel_open(&w, base).map_or(0, |o| o.seq());
                let settles = |m: &crate::picture::Missing, net: u64| match m {
                    crate::picture::Missing::StateBehind { seen, .. } => net >= *seen,
                    crate::picture::Missing::OwnSignedUnread { signed, .. } => net >= *signed,
                    _ => false,
                };
                if !reading && !missing.is_empty() && { let net = net_seq(); missing.iter().all(|m| settles(m, net)) } {
                    count.once("I-i", format!("step {step}: I-i — a write's ask left short while a read could settle its picture ({}): {why}", crate::picture::said(&missing)));
                    // (A seed's trace, on asking: `SIM_TRACE=own-long-run:<seed>` — the node's recorded steps.)
                    if std::env::var("SIM_TRACE").ok().as_deref() == Some(&format!("{name}:{seed}")) {
                        for l in identity::upkeep_trace_lines(&w.nodes[0].h) {
                            eprintln!("  {l}");
                        }
                    }
                }
            }
            account_check(&w, &base, &mut count, false);
            // (I-k: A MARK IS MOVED ONLY BY THE NODE's ONE RULE — `decide::keep_generations` through `write_epoch`; no page
            // request moves it: an old tab's `EpochHold` of a deeper generation, its `EpochWrite`, refused, the mark as it
            // stood — G2c 3c/3d, live k90-kick-closed run5: a page's history keeping cleared the node's mark.)
            count.checks += 1;
            if let Some(v) = w.page_marks_moved.first() {
                count.once("I-k", format!("step {step}: I-k — a page request moved the mark: {v}"));
            }
        }
        w.pages_open = vec![false];
        account_settle(&mut w, &base, &mut count);
        count.checks += 1;
        let (gen, placed, heads) = account_tree(&w, &base, &[a, b]);
        let mark = identity::account_writing_epoch(&w.nodes[0].h, &w.nodes[0].member);
        // (I-l: THE ACCOUNT's TREE HAS ONE HEAD AT REST — G2c 3d, live k87-three run5: both pages republished operations
        // beside their nodes, the tree 6 → 8 generations in a minute, "not marked clean: 2 heads".)
        count.checks += 1;
        if !heads {
            count.violations.push(format!("quiescence: I-l — the account's tree in more than one head (current {gen:?})"));
        }
        if placed.len() != 2 || gen.is_none() || mark != gen {
            count.violations.push(format!("quiescence: I-b — placed {} member(s), one head {heads}, current {gen:?}, marked {mark:?}", placed.len()));
        }
        if std::env::var("SIM_TRACE").ok().as_deref() == Some(&format!("{name}:{seed}")) || (std::env::var("SIM_TRACE_FAILS").is_ok() && !count.violations.is_empty()) {
            eprintln!("--- at rest --- mark {:?} gen {gen:?} member {}", identity::account_writing_epoch(&w.nodes[0].h, &w.nodes[0].member), hex(&w.nodes[0].member[..4]));
            for l in identity::upkeep_trace_lines(&w.nodes[0].h) {
                eprintln!("  {l}");
            }
        }
        steps += STEPS;
        checks += count.checks;
        if t0.elapsed().as_secs_f64() > slowest.1 {
            slowest = (seed, t0.elapsed().as_secs_f64());
        }
        violations.extend(count.violations.into_iter().map(|v| format!("seed {seed}: {v}")));
        if control_on() && !violations.is_empty() {
            return (seed + 1 - range.start, steps, checks, violations);
        }
    }
    eprintln!("sim {name} seeds {}..{}: slowest seed {} ({:.1} s)", range.start, range.end, slowest.0, slowest.1);
    (range.end - range.start, steps, checks, violations)
}
/// THE PAGE's KEY CHANGE (members.js `account()`'s rotate) on the channel as the network holds it: written as a step
/// signed by its identity (`Request::Sign` — refused past a step its node signed and has not landed: skipped), its
/// generation held (`EpochHold`); the page's request answered (`node::page_asked`).
fn page_key_change(w: &mut World, base: &crate::account_tests::World, rng: &mut Rng) {
    let (a, b) = (base.a.id.0.to_bytes(), base.b.id.0.to_bytes());
    // (THE PAGE's CHECK as it reads the devices list NOW — the network's: B current once credentialed.)
    let b_now = w.net.st.get(&crate::account_tests::devices_id(base)).and_then(|st| craftworks_devices_contract::decode(st)).is_some_and(|c| c.len() > 1);
    let current = if b_now { vec![a, b] } else { vec![a] };
    let check = groups::AccountCheck { current: current.clone(), ever: current, writers: vec![a], leaves: [(a, base.a.leaf_key().to_bytes()), (b, base.b.leaf_key().to_bytes())].into_iter().collect() };
    let mut g = groups::Group::empty(&base.did, base.a.clone());
    g.merge_all(&ops_of_channel(w, base), &check);
    if !g.placed() {
        return;
    }
    // (B CURRENT AND NOT PLACED: the page adds it first — its reconcile — the key change after.)
    // (Through the one door — the page's reconcile: B listed, not placed — added, its key change; else one key change.)
    let mut ops: Vec<Vec<u8>> = Vec::new();
    if b_now && !g.members().contains(&b) {
        let cards: Vec<groups::Card> = [(a, base.a.leaf_key().to_bytes()), (b, base.b.leaf_key().to_bytes())].iter().map(|(m, l)| (hex(m), *m, *l)).collect();
        let listed = [hex(&a), hex(&b)];
        let ins: BTreeMap<String, [u8; 32]> = listed.iter().map(|d| (d.clone(), [0; 32])).collect();
        let rec = g.reconcile(&cards, &|d| listed.iter().any(|l| l == d), &ins, &BTreeMap::new(), blake3::derive_key("sim page reconcile", &rng.next().to_le_bytes()));
        if rec.ops.is_empty() {
            return;
        }
        ops.extend(rec.ops);
    } else {
        let Ok(op) = g.rotate_seeded(blake3::derive_key("sim page key change", &rng.next().to_le_bytes())) else { return };
        ops.push(op);
    }
    let open = |w: &World| channel_open(w, base);
    let app = [9u8; 32];
    // ONE STEP signed by the page's identity (`Request::Sign`) and landed; `false`: refused (past a step its node
    // signed that has not landed — the fork guard).
    let step = |w: &mut World, o: &mut data::Open, (seq, value_hash): (u64, [u8; 32])| {
        let identity::Answer::Signed { sig } = identity::serve(&mut w.nodes[0].h, Request::Sign { params: o.params.clone(), seq, value_hash, space: None, table: Some(identity::CHANNEL.into()) }, app) else { return false };
        let Some(send) = o.commit(sig.try_into().expect("64")) else { return false };
        let io = match send {
            data::Send::Put(state) => Io::Put { code: crate::upkeep::Code::Tail, params: o.params.clone(), state },
            data::Send::Update(delta) => Io::Update { id: o.id_bytes(), delta },
        };
        w.net.answer(&io);
        // (Its versioned copy beside it — the page's one step, FOUNDATION "VERSIONED COPIES".)
        w.net.put_tail_copy(o);
        true
    };
    let Some(mut o) = open(w) else { return };
    // DUE A FLUSH (storage's, as a page does it — the node leaves the account's channel's flush to a page): its tree's
    // blocks put, then the step naming its root.
    if data::flush_due(o.pending_rows(), ops.len()) {
        let Ok(data::Step::Ready(f)) = o.flush() else { return };
        for (sealed, params, state) in f.placed().expect("placed") {
            w.net.answer(&Io::Put { code: if sealed { crate::upkeep::Code::Sealed } else { crate::upkeep::Code::Block }, params: params.to_vec(), state: state.to_vec() });
        }
        if !step(w, &mut o, (f.seq, f.hash)) {
            return;
        }
        let Some(again) = open(w) else { return };
        o = again;
    }
    let rows: Vec<(Vec<u8>, Vec<u8>)> = ops.iter().map(|op| (format!("o/{}", craftworks_rules::members::keyop_key(op)).into_bytes(), hex(op).into_bytes())).collect();
    let Some(rows) = o.prepare_rows(&rows) else { return };
    if !step(w, &mut o, rows) {
        return;
    }
    for op in &ops {
        w.page_ops.insert(hash_of(op));
    }
    // (ITS HOLD of the generation it reached — refused since G2c 3d, the mark as it stood: I-k.)
    let (epoch, secret) = g.generations().into_iter().max_by_key(|(e, _)| *e).expect("a generation");
    let node = &mut w.nodes[0];
    let before = identity::account_writing_epoch(&node.h, &node.member);
    let a = identity::serve(&mut node.h, Request::EpochHold { space: None, epoch, secret }, app);
    if CONTROL.with(|c| c.get()) == Control::PageHolds {
        let m = node.member;
        identity::hold_epoch(&mut node.h, &m, None, epoch, &secret);
        if before.is_some_and(|l| epoch >> 24 > l >> 24) {
            identity::write_epoch(&mut node.h, &m, None, None);
        }
    }
    let after = identity::account_writing_epoch(&node.h, &node.member);
    if after != before || a != identity::Answer::Refused(identity::Why::NodeOnly) {
        w.page_marks_moved.push(format!("an old tab's hold of {epoch}: answered {a:?}, the mark {before:?} → {after:?}"));
    }
    let node = &mut w.nodes[0];
    let out = crate::node::page_asked(&mut node.h);
    emit(&mut node.outbox, out);
}
/// THE PAGE's WRITE (identity.js `decide`, one ask): `Decide { why: write }` answered after its round
/// (`identity::decided_for`, as the delegate's entry answers it), the reads it names answered from the network and asked
/// again — `DECIDE_ROUNDS` (8) at most. `(the mark it was answered, why, what the node's last picture missed)`.
fn page_write_account(w: &mut World, rng: &mut Rng) -> (Option<u64>, String, Vec<crate::picture::Missing>) {
    let r = page_asks_account(w, rng, identity::DECIDE_WRITE);
    w.page_writes.0 += 1;
    if r.0.is_some() {
        w.page_writes.1 += 1;
    }
    r
}
/// THE PAGE ASKS its node about the account's tree (`why`: a write, a key change of its own leaf — G2c 3d), as
/// identity.js `decide` does: `(the mark it was answered, why, what the node's last picture missed)`.
fn page_asks_account(w: &mut World, rng: &mut Rng, why: u8) -> (Option<u64>, String, Vec<crate::picture::Missing>) {
    let app = [9u8; 32];
    crate::picture::JUDGED.with(|j| j.borrow_mut().clear());
    let mut answer: Option<identity::Answer> = None;
    for _ in 0..1 + 8 {
        // (ONE READ PATH: the node reads for its round itself — its reads answered by the network between the page's
        // asks, as freenet answers them; the page asks again while the node marks no generation to write, as identity.js
        // waits on the node's mark.)
        if let Some(identity::Answer::Decided { writing, .. }) = &answer {
            if writing.is_some() {
                break;
            }
            while !w.nodes[0].outbox.is_empty() {
                let io = w.nodes[0].outbox.remove(0);
                deliver(w, 0, io, false, rng);
            }
        }
        let stir: [u8; 32] = blake3::derive_key("sim page stir", &rng.next().to_le_bytes());
        let node = &mut w.nodes[0];
        identity::serve(&mut node.h, Request::Decide { space: None, stir, why }, app);
        let out = crate::node::page_asked(&mut node.h);
        emit(&mut node.outbox, out);
        answer = Some(identity::decided_for(&node.h, &node.member, None));
        if std::env::var("SIM_TRACE").is_ok_and(|t| t.starts_with("own-long-run") || t.starts_with("device-joins")) {
            if let Some(identity::Answer::Decided { writing, why, wanted, .. }) = &answer {
                eprintln!("write ask at w{} d{}: mark {writing:?}, wanted {:?} (net seq {:?}), outbox [{}], why {} — judged [{}]", identity::upkeep_wakeups(&w.nodes[0].h), identity::upkeep_decides(&w.nodes[0].h), wanted.iter().map(|x| hex(&x[..4])).collect::<Vec<_>>(), wanted.iter().map(|id| w.net.st.get(id).and_then(|s| w.net.params.get(id).and_then(|p| craftec_tail_contract::read(p, s))).and_then(|(_, t)| t).map(|t| t.signed.seq)).collect::<Vec<_>>(), w.nodes[0].outbox.iter().map(|x| format!("{x:?}").chars().take(60).collect::<String>()).collect::<Vec<_>>().join(" | "), why.chars().take(90).collect::<String>(), crate::picture::said(&crate::picture::judged()));
            }
        }
    }
    match answer {
        Some(identity::Answer::Decided { writing, why, .. }) => (writing, why, crate::picture::judged()),
        a => panic!("a page's Decide is answered Decided: {a:?}"),
    }
}

/// The seeds a run covers: `0..seeds`, or the one `SIM_SEED` names (a traced seed alone).
fn seed_range(seeds: u64) -> std::ops::Range<u64> {
    // (`SIM_SEED_FROM=a`: the seeds a..`seeds` — one long scenario's run split across processes.)
    let from = std::env::var("SIM_SEED_FROM").ok().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
    match std::env::var("SIM_SEED").ok().and_then(|s| s.parse::<u64>().ok()) {
        Some(s) => s..s + 1,
        None => from.min(seeds)..seeds,
    }
}
fn seeds() -> u64 {
    std::env::var("SIM_SEEDS").ok().and_then(|s| s.parse().ok()).unwrap_or(SEEDS)
}

/// One scenario's result: (name, seeds, steps, checks, violations, seconds).
type Ran = (String, u64, usize, usize, Vec<String>, f64);
/// A NEGATIVE CONTROL: one deleted rule restored (`ShortDecides`: every picture judged whole — the rule `picture`
/// replaced, `named_unread` → false, "nothing waiting" alone), or one phase-2 decision switched off.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Control {
    None,
    ShortDecides,
    NoCreate,
    NoEnter,
    NoAsk,
    NoHeadsFallback,
    NoPublicFlush,
    NoDeparted,
    /// G2c 3a: the identity before 3a — a page's `EpochWrite` taken (`write_epoch`).
    PageMarks,
    /// G2c 3a: the node never marks (`decide::NO_MARK`) — only a page did, before.
    NoNodeMark,
    /// G2c 3b: a stale copy not read again at once (`picture::NO_REREAD`) — 16c3391's rule.
    NoReread,
    /// k87-three on 81eec94: a card's tree read one level only (`table::ONE_LEVEL_CARDS`).
    OneLevelCards,
    /// k95-long-tree on 81eec94: a door entry first made unsubscribed held as content-addressed for good
    /// (`door::HELD_FOR_GOOD`).
    HeldForGood,
    /// G2c 3b: the node reconciles nothing (`decide::NO_RECONCILE`) — only a page did (members.js `reconcileNow`).
    NoReconcile,
    /// G2c 3b: the node holds no space generation (`decide::NO_HOLD`) — only a page did (members.js `keepGenerations`).
    NoHold,
    /// G2c 3c/3d: the identity before them — a page's `EpochHold` held, and one deeper than the mark CLEARED it (the
    /// k90-kick-closed run5 mechanism: conversation.js `keepHistory` cleared the node's mark).
    PageHolds,
    /// G2c 3c/3d.4: the node decides its card names no member and writes nothing (`account_round::NO_OWN_MEMBER` —
    /// 8750b33, where only the page wrote it).
    NoOwnMember,
    /// G2c 3c/3d.5: a node's run sends every UPDATE it makes, two of one contract included (`door::NO_SPACING` — 9d8cf1e).
    NoSpacing,
    /// G2c 3c/3d.6: no versioned copy written or read, no own copy kept (`versioned::NO_VERSIONED` — c32cb9e).
    NoVersioned,
    /// G2c 3c/3d.7: an inbox item (a history ask, an answer) named nowhere and copied nowhere (`history_round::NO_NAMED`
    /// — 85a5de0).
    NoNamed,
    /// G2c 3e: the node never rotates a removal's salt (`rekey_round::NO_ROTATE`) — only a page did, before.
    NoRotate,
    /// 12-20: each node's salt from its LOCAL view, never derived again from the merged graph (`rekey_round::LOCAL_SALT`).
    LocalSalt,
    /// 12-20: the turn-taking before — a put-out member removed by its REMOVER's node alone (`picture::REMOVER_ONLY`).
    RemoverOnly,
    /// 12-20: no node writes the merged departed record (`keys_round::NO_DEPARTED_CONVERGE`) — each remover its own.
    NoDepartedConverge,
    /// G2c 4a: the node never writes a space's first salt (`keys_round::NO_FIRST_SALT` — 46f22aa, a page drew it).
    NoFirstSalt,
    /// G2c 4a: every node draws its own first salt (`keys_round::RANDOM_FIRST_SALT` — the page's draw, on each node).
    RandomFirstSalt,
    /// G2c 4a: the first salt from the tree's own generations only (`keys_round::NO_FIRST_SALT_HISTORY` — 39562ea): a
    /// late joiner alone asking, no salt at rest.
    NoFirstSaltHistory,
}
thread_local! {
    static CONTROL: std::cell::Cell<Control> = const { std::cell::Cell::new(Control::None) };
}
fn control_on() -> bool {
    CONTROL.with(|c| c.get()) != Control::None
}
fn set_control(c: Control) {
    CONTROL.with(|x| x.set(c));
    crate::picture::SHORT_DECIDES.with(|f| f.set(c == Control::ShortDecides));
    crate::decide::NO_CREATE.with(|f| f.set(c == Control::NoCreate));
    crate::decide::NO_ENTER.with(|f| f.set(c == Control::NoEnter));
    crate::history_round::NO_ASK.with(|f| f.set(c == Control::NoAsk));
    crate::decide::NO_HEADS_FALLBACK.with(|f| f.set(c == Control::NoHeadsFallback));
    // (The fallback is the RANK's; 12-20 there is no rank and an eligible head needs none: the control is the rule
    // before whole — concurrent heads rootless, the lowest node's alone.)
    crate::decide::RANKED_HEADS.with(|f| f.set(c == Control::NoHeadsFallback));
    groups::NO_ELIGIBLE.with(|f| f.set(c == Control::NoHeadsFallback));
    crate::write::NO_PUBLIC_FLUSH.with(|f| f.set(c == Control::NoPublicFlush));
    crate::upkeep::keys_round::NO_DEPARTED.with(|f| f.set(c == Control::NoDeparted));
    crate::decide::NO_MARK.with(|f| f.set(c == Control::NoNodeMark));
    crate::picture::NO_REREAD.with(|f| f.set(c == Control::NoReread));
    crate::table::ONE_LEVEL_CARDS.with(|f| f.set(c == Control::OneLevelCards));
    crate::door::HELD_FOR_GOOD.with(|f| f.set(c == Control::HeldForGood));
    crate::decide::NO_RECONCILE.with(|f| f.set(c == Control::NoReconcile));
    crate::decide::NO_HOLD.with(|f| f.set(c == Control::NoHold));
    crate::account_round::NO_OWN_MEMBER.with(|f| f.set(c == Control::NoOwnMember));
    crate::door::NO_SPACING.with(|f| f.set(c == Control::NoSpacing));
    crate::versioned::NO_VERSIONED.with(|f| f.set(c == Control::NoVersioned));
    crate::history_round::NO_NAMED.with(|f| f.set(c == Control::NoNamed));
    crate::rekey_round::NO_ROTATE.with(|f| f.set(c == Control::NoRotate));
    crate::rekey_round::LOCAL_SALT.with(|f| f.set(c == Control::LocalSalt));
    crate::picture::REMOVER_ONLY.with(|f| f.set(c == Control::RemoverOnly));
    crate::upkeep::keys_round::NO_DEPARTED_CONVERGE.with(|f| f.set(c == Control::NoDepartedConverge));
    crate::upkeep::keys_round::NO_FIRST_SALT.with(|f| f.set(c == Control::NoFirstSalt));
    crate::upkeep::keys_round::RANDOM_FIRST_SALT.with(|f| f.set(c == Control::RandomFirstSalt));
    crate::upkeep::keys_round::NO_FIRST_SALT_HISTORY.with(|f| f.set(c == Control::NoFirstSaltHistory));
}

/// EVERY SCENARIO RUN, each on its own thread (the tests' records — `decide::DECIDED`, `picture::JUDGED` — are per
/// thread), under `control`.
fn run_all(control: Control, only: Option<&str>) -> Vec<Ran> {
    let people = People::new();
    let scen = scenarios(&people);
    let n = seeds();
    std::thread::scope(|sc| {
        let mut hs = Vec::new();
        for s in scen.iter().filter(|s| only.is_none_or(|o| o == s.name)) {
            let people = &people;
            hs.push(sc.spawn(move || {
                set_control(control);
                let t = std::time::Instant::now();
                // (A SLOW SCENARIO's seeds split over threads — `deep-card` reads every card's tree, ~18 s a seed: each
                // range its own clone of the settled world, as `own-long-run`'s.)
                let (a, b, c, d) = if s.name == "deep-card" && !control_on() {
                    let range = seed_range(n);
                    let chunk = (range.end - range.start).div_ceil(8).max(1);
                    let parts: Vec<(u64, usize, usize, Vec<String>)> = std::thread::scope(|sc2| {
                        let hs2: Vec<_> = (range.start..range.end)
                            .step_by(chunk as usize)
                            .map(|from| {
                                let to = (from + chunk).min(range.end);
                                sc2.spawn(move || {
                                    set_control(control);
                                    run_scenario_seeds(people, s, from..to)
                                })
                            })
                            .collect();
                        hs2.into_iter().map(|h| h.join().expect("a seed range ran")).collect()
                    });
                    parts.into_iter().fold((n, 0, 0, Vec::new()), |(n, st, ch, mut v), (_, s2, c2, v2)| {
                        v.extend(v2);
                        (n, st + s2, ch + c2, v)
                    })
                } else {
                    run_scenario(people, s, n)
                };
                (s.name.to_string(), a, b, c, d, t.elapsed().as_secs_f64())
            }));
        }
        if only.is_none_or(|o| o == "device-out") {
            hs.push(sc.spawn(move || {
                set_control(control);
                let t = std::time::Instant::now();
                let (a, b, c, d) = run_account(n);
                ("device-out".to_string(), a, b, c, d, t.elapsed().as_secs_f64())
            }));
        }
        if only.is_none_or(|o| o == "device-out-seed") {
            hs.push(sc.spawn(move || {
                set_control(control);
                let t = std::time::Instant::now();
                let (a, b, c, d) = run_account_seed(n);
                ("device-out-seed".to_string(), a, b, c, d, t.elapsed().as_secs_f64())
            }));
        }
        if only.is_none_or(|o| o == "device-joins") {
            hs.push(sc.spawn(move || {
                set_control(control);
                let t = std::time::Instant::now();
                let (a, b, c, d) = run_account_join(n);
                ("device-joins".to_string(), a, b, c, d, t.elapsed().as_secs_f64())
            }));
        }
        if only.is_none_or(|o| o == "own-long-run") {
            hs.push(sc.spawn(move || {
                set_control(control);
                let t = std::time::Instant::now();
                let (a, b, c, d) = run_account_page(n);
                ("own-long-run".to_string(), a, b, c, d, t.elapsed().as_secs_f64())
            }));
        }
        hs.into_iter().map(|h| h.join().expect("a scenario ran")).collect()
    })
}

/// THE SIMULATION: every scenario over its seeds, every invariant after every step — none violated. Said per scenario:
/// seeds run, steps, invariant checks, violations.
#[test]
fn sim_the_nodes_decide_only_on_whole_pictures() {
    let t = std::time::Instant::now();
    let mut failed = Vec::new();
    for (name, n, steps, checks, v, secs) in run_all(Control::None, std::env::var("SIM_ONLY").ok().as_deref()) {
        eprintln!("sim {name:<11} seeds {n}, steps {steps}, invariant checks {checks}, violations {} ({secs:.1} s)", v.len());
        for x in v.iter().take(8) {
            eprintln!("    {x}");
        }
        failed.extend(v.iter().map(|x| format!("{name}: {x}")));
    }
    eprintln!("sim: all scenarios in {:.1} s", t.elapsed().as_secs_f64());
    assert!(failed.is_empty(), "{} violation(s), first: {:?}", failed.len(), failed.iter().take(5).collect::<Vec<_>>());
}

/// THE NEGATIVE CONTROL: the deleted rules back (`picture::SHORT_DECIDES` — EVERY picture judged WHOLE, whatever it
/// misses: the rules `picture` replaced) — caught in EVERY scenario within the seeds, each seed printed. (Phase 1's
/// control judged whole only a picture short of an unread named account or by a stale state: caught in kick and
/// device-out alone, G2c phase 2 (c).)
#[test]
fn sim_negative_control_a_short_picture_deciding_is_caught() {
    let mut missed = Vec::new();
    for (name, n, _, _, v, _) in run_all(Control::ShortDecides, std::env::var("SIM_ONLY").ok().as_deref()) {
        eprintln!("sim negative control {name:<11} seeds {n}: violations {}{}", v.len(), v.first().map(|x| format!(" — first: {x}")).unwrap_or_default());
        if v.is_empty() {
            missed.push(name);
        }
    }
    assert!(missed.is_empty(), "the rules restored: every scenario must catch a decision on a short picture — not caught in {missed:?}");
}

/// EACH PHASE-2 DECISION's NEGATIVE CONTROL (G2c phase 2): the decision switched off, the scenario that covers it fails
/// within the seeds — the tree never made (`create`), a listed member never entering by itself or never asking its
/// history (`enter`), concurrent heads left to an absent lowest node (`heads-down`), a public feed due a flush refused
/// (`long-feed`), a departure never recorded (`kick`).
#[test]
fn sim_negative_controls_of_each_phase_2_decision_are_caught() {
    let mut missed = Vec::new();
    for (control, scenario) in [(Control::NoCreate, "create"), (Control::NoEnter, "enter"), (Control::NoAsk, "enter"), (Control::NoHeadsFallback, "heads-down"), (Control::NoPublicFlush, "long-feed"), (Control::NoDeparted, "kick")] {
        for (name, n, _, _, v, _) in run_all(control, Some(scenario)) {
            eprintln!("sim control {control:?} on {name}: seeds {n}, violations {}{}", v.len(), v.first().map(|x| format!(" — first: {x}")).unwrap_or_default());
            if v.is_empty() {
                missed.push(format!("{control:?} on {name}"));
            }
        }
    }
    assert!(missed.is_empty(), "every decision switched off must be caught: not caught — {missed:?}");
}

/// ONE SALT PER REMOVAL WITH TWO NODES, PAGES CLOSED AND OPEN (G2c 3e): B put out of A's space, A and C stay — each
/// one's node runs the files re-key; `kick` with every page closed, `kick-open` with A's and C's open (this build's or
/// an old build's tab, drawn per seed). At every step and at rest every salt for one number is the same secret, and at
/// rest the space's salts as its readers merge them are the merged tree's, numbered 1 (I-a's salts — every node writes
/// them, 12-20). CONTROLS, each caught within the seeds: the node never rotating (`NoRotate`, the page's rotation gone
/// with 3e — no salt at rest), each node's salt from its local view never derived again from the merge (`LocalSalt`).
#[test]
fn one_salt_per_removal_with_two_nodes_pages_closed_and_open() {
    let mut failed = Vec::new();
    for only in ["kick", "kick-open"] {
        for (name, n, _, checks, v, _) in run_all(Control::None, Some(only)) {
            eprintln!("one salt: {name} seeds {n}, checks {checks}, violations {}", v.len());
            failed.extend(v.iter().map(|x| format!("{name}: {x}")));
        }
    }
    assert!(failed.is_empty(), "{} violation(s), first: {:?}", failed.len(), failed.iter().take(5).collect::<Vec<_>>());
    let mut caught = Vec::new();
    for control in [Control::NoRotate, Control::LocalSalt] {
        let v: Vec<String> = ["kick", "kick-open", "re-key"].iter().flat_map(|only| run_all(control, Some(only))).flat_map(|(name, _, _, _, v, _)| v.into_iter().map(move |x| format!("{name}: {x}"))).collect();
        let salt = v.iter().find(|x| x.contains("I-a") && x.contains("salt"));
        eprintln!("one salt: control {control:?} — {} violation(s){}", v.len(), salt.map(|x| format!(", first of salts: {x}")).unwrap_or_default());
        caught.push((control, salt.is_some()));
    }
    assert!(caught.iter().all(|(_, c)| *c), "every control must be caught by I-a's salts: {caught:?}");
}

/// NO SINGLE HOLDING POINT FOR A REMOVAL (owner 12-20): every listed node removes a put-out member at once and writes its
/// salt and departed record — `kick`: A's and C's nodes both remove B; `kick-two`: A's and D's nodes remove B and C, each
/// salting from the removals it read first. At rest ONE salt per removal as the readers merge it — the merged tree's —
/// and ONE departed record per device (I-a, I-g). Exercised, counted on this thread: seeds where two nodes removed one
/// member (> 0), seeds where two salts for one number stood at some step and converged (> 0). CONTROL (`LocalSalt`:
/// each node's salt from its local view, never derived again from the merge): caught by I-a's salts at rest.
#[test]
fn two_nodes_removing_at_once_converge_on_one_salt_and_one_record() {
    let people = People::new();
    let all = scenarios(&people);
    let n = seeds();
    let (mut two, mut diverged, mut failed) = (0, 0, Vec::new());
    for name in ["kick", "kick-two"] {
        let s = all.iter().find(|s| s.name == name).expect("the scenario");
        TWO_REMOVERS.with(|c| c.set(0));
        SALTS_DIVERGED.with(|c| c.set(0));
        let (ran, _, checks, v) = run_scenario(&people, s, n);
        let (t, d) = (TWO_REMOVERS.with(|c| c.get()), SALTS_DIVERGED.with(|c| c.get()));
        eprintln!("at once: {name} seeds {ran}, checks {checks}, violations {}; two removers of one member in {t} seed(s), two salts for one number at some step in {d}", v.len());
        for x in v.iter().take(5) {
            eprintln!("    {x}");
        }
        failed.extend(v.into_iter().map(|x| format!("{name}: {x}")));
        two += t;
        diverged += d;
    }
    assert!(failed.is_empty(), "{} violation(s), first: {:?}", failed.len(), failed.iter().take(5).collect::<Vec<_>>());
    assert!(two > 0, "the case is exercised: two nodes removed one member at once in some seed");
    assert!(diverged > 0, "the case is exercised: two salts for one number stood at some step (different removal sets) in some seed");
    set_control(Control::LocalSalt);
    let v: Vec<String> = ["kick", "kick-two"].iter().flat_map(|name| run_scenario(&people, all.iter().find(|s| s.name == *name).expect("the scenario"), n.min(40)).3).collect();
    set_control(Control::None);
    let salt = v.iter().find(|x| x.contains("I-a") && x.contains("salt"));
    eprintln!("at once: control LocalSalt — {} violation(s){}", v.len(), salt.map(|x| format!(", first of salts: {x}")).unwrap_or_default());
    assert!(salt.is_some(), "the control (salts from the local view) must diverge, caught by I-a's salts: {v:?}");
}

/// A SPACE's FIRST SALT IS ITS NODES' (G2c 4a): open pages about to upload ask (`Decide { why: DECIDE_SALT }`), the nodes
/// write the salt made from the tree's first key change — at every step and at rest one salt numbered 0 (then the
/// removal's, `first-salt-kick`), and an asked salt there at rest. Exercised: seeds where a page asked, counted (> 0).
/// CONTROLS: the node never writing it (`NoFirstSalt`, 46f22aa's rule with no page to draw it — no salt at rest), every
/// node drawing its own (`RandomFirstSalt`, the page's draw moved to each node — two salts numbered 0).
#[test]
fn a_spaces_first_salt_is_its_nodes_one_salt_whoever_writes_it() {
    let mut failed = Vec::new();
    for only in ["first-salt", "first-salt-kick", "first-salt-joiner"] {
        for (name, n, _, checks, v, _) in run_all(Control::None, Some(only)) {
            eprintln!("first salt: {name} seeds {n}, checks {checks}, violations {}", v.len());
            failed.extend(v.iter().map(|x| format!("{name}: {x}")));
        }
    }
    assert!(failed.is_empty(), "{} violation(s), first: {:?}", failed.len(), failed.iter().take(5).collect::<Vec<_>>());
    let asked = SALT_ASKED_SEEDS.load(std::sync::atomic::Ordering::Relaxed);
    eprintln!("first salt: {asked} seed run(s) where a page asked for the first salt");
    assert!(asked > 0, "the case is exercised: a page asked for the first salt in some seed");
    let mut caught = Vec::new();
    for control in [Control::NoFirstSalt, Control::RandomFirstSalt, Control::NoFirstSaltHistory] {
        let v: Vec<String> = ["first-salt", "first-salt-kick", "first-salt-joiner"].iter().flat_map(|only| run_all(control, Some(only))).flat_map(|(name, _, _, _, v, _)| v.into_iter().map(move |x| format!("{name}: {x}"))).collect();
        let salt = v.iter().find(|x| x.contains("I-a") && x.contains("salt"));
        eprintln!("first salt: control {control:?} — {} violation(s){}", v.len(), salt.map(|x| format!(", first of salts: {x}")).unwrap_or_default());
        caught.push((control, salt.is_some()));
    }
    assert!(caught.iter().all(|(_, c)| *c), "every control must be caught by I-a's salts: {caught:?}");
}

/// A REMOVAL's SALT WITH ITS REMOVER's NODE GONE AFTER THE REMOVAL (12-20: no single holding point): the owner's node
/// removes B and leaves, its removal on the network, before its salt — every other listed node writes the merged tree's
/// salt at once (`rekey::canonical`): at rest one salt as merged, numbered 1; `kick-remover-back`: the owner's node back,
/// its writes held meanwhile landing late — still the merged tree's. Exercised: seeds where the remover left with no
/// salt on the network, counted (> 0). CONTROL (`RemoverOnly`, the turn-taking before 12-20 with its takeover gone):
/// the salt waits on the remover's node — caught by I-a's salts at quiescence.
#[test]
fn a_removals_salt_is_every_nodes_when_its_remover_leaves_before_it() {
    let mut failed = Vec::new();
    for only in ["kick-remover-leaves", "kick-remover-back"] {
        for (name, n, _, checks, v, _) in run_all(Control::None, Some(only)) {
            eprintln!("salt takeover: {name} seeds {n}, checks {checks}, violations {}", v.len());
            for x in v.iter().take(5) {
                eprintln!("    {x}");
            }
            failed.extend(v.iter().map(|x| format!("{name}: {x}")));
        }
    }
    assert!(failed.is_empty(), "{} violation(s), first: {:?}", failed.len(), failed.iter().take(5).collect::<Vec<_>>());
    // (The case exercised — counted on one thread: the scenario run here.)
    let people = People::new();
    let s = scenarios(&people).into_iter().find(|s| s.name == "kick-remover-leaves").expect("the scenario");
    LEFT_UNSALTED.with(|c| c.set(0));
    let (n, ..) = run_scenario(&people, &s, seeds());
    let left = LEFT_UNSALTED.with(|c| c.get());
    eprintln!("salt takeover: kick-remover-leaves — {left} of {n} seed(s) the remover left with its removal on the network and no salt");
    assert!(left > 0, "the case is exercised: the remover left before its salt in some seed");
    set_control(Control::RemoverOnly);
    let v = run_scenario(&people, &s, seeds()).3;
    set_control(Control::None);
    let salt = v.iter().find(|x| x.contains("I-a") && x.contains("salt"));
    eprintln!("salt takeover: control RemoverOnly — {} violation(s){}", v.len(), salt.map(|x| format!(", first of salts: {x}")).unwrap_or_default());
    assert!(salt.is_some(), "the control (the remover's turn) must leave the space unsalted, caught by I-a's salts: {v:?}");
}

/// A REMOVAL's DEPARTED RECORD WITH ITS REMOVER's NODE GONE AFTER THE REMOVAL (12-20): the owner's node removes B and
/// leaves at once, its removal on the network, before writing where B's feeds stood — every other listed node writes
/// the record the merged key operations carry (`keys_round::departed_converge`): at rest B's record as merged, its
/// devices exactly B's, one record (I-g); `kick-remover-early-back`: the owner's node back, its own record landing
/// late — the same bytes as merged. Exercised: seeds where the remover left with no record on the network, counted
/// (> 0). CONTROL (`RemoverOnly`, the remover's turn): nobody else writes it — caught by I-g at quiescence.
#[test]
fn a_removals_departed_record_is_every_nodes_when_its_remover_leaves_before_it() {
    let mut failed = Vec::new();
    for only in ["kick-remover-leaves-early", "kick-remover-early-back"] {
        for (name, n, _, checks, v, _) in run_all(Control::None, Some(only)) {
            eprintln!("departed takeover: {name} seeds {n}, checks {checks}, violations {}", v.len());
            for x in v.iter().take(5) {
                eprintln!("    {x}");
            }
            failed.extend(v.iter().map(|x| format!("{name}: {x}")));
        }
    }
    assert!(failed.is_empty(), "{} violation(s), first: {:?}", failed.len(), failed.iter().take(5).collect::<Vec<_>>());
    let people = People::new();
    let s = scenarios(&people).into_iter().find(|s| s.name == "kick-remover-leaves-early").expect("the scenario");
    LEFT_UNRECORDED.with(|c| c.set(0));
    let (n, ..) = run_scenario(&people, &s, seeds());
    let left = LEFT_UNRECORDED.with(|c| c.get());
    eprintln!("departed takeover: kick-remover-leaves-early — {left} of {n} seed(s) the remover left with its removal on the network and no departed record");
    assert!(left > 0, "the case is exercised: the remover left before its departed record in some seed");
    set_control(Control::RemoverOnly);
    let v = run_scenario(&people, &s, seeds()).3;
    set_control(Control::None);
    let g = v.iter().find(|x| x.contains("I-g"));
    eprintln!("departed takeover: control RemoverOnly — {} violation(s){}", v.len(), g.map(|x| format!(", first of I-g: {x}")).unwrap_or_default());
    assert!(g.is_some(), "the control (the remover's turn) must leave B's record unwritten, caught by I-g: {v:?}");
}

/// PHASE 3a's NEGATIVE CONTROLS (G2c 3a — I-h): the identity taking a page's mark (`PageMarks`: an old page's
/// `EpochWrite` moves it — `re-key`, A's and B's pages open) and a node that never marks (`NoNodeMark`: at rest no
/// listed node marks the current generation, so no page write would seal — `join`, every page closed) are each caught.
#[test]
fn sim_negative_controls_of_phase_3a_are_caught() {
    let mut missed = Vec::new();
    for (control, scenario) in [(Control::PageMarks, "re-key"), (Control::NoNodeMark, "join")] {
        for (name, n, _, _, v, _) in run_all(control, Some(scenario)) {
            eprintln!("sim control {control:?} on {name}: seeds {n}, violations {}{}", v.len(), v.first().map(|x| format!(" — first: {x}")).unwrap_or_default());
            if !v.iter().any(|x| x.contains("I-h")) {
                missed.push(format!("{control:?} on {name}"));
            }
        }
    }
    assert!(missed.is_empty(), "each 3a rule switched off must be caught by I-h: not caught — {missed:?}");
}

/// G2c 3b — THE PAGE PATHS DELETED, THE NODE's TWIN SWITCHED OFF, with this build's pages deciding nothing: the node
/// reconciling nothing (`NoReconcile` — members.js `reconcileNow`'s `g.reconcile`: B never taken out in `kick`, I-a at
/// rest) and holding no generation (`NoHold` — members.js `keepGenerations`: a listed member's node without its keys in
/// `join`, I-b) are each caught.
#[test]
fn sim_negative_controls_of_phase_3b_page_paths_are_caught() {
    let mut missed = Vec::new();
    for (control, scenario, inv) in [(Control::NoReconcile, "kick", "I-a"), (Control::NoHold, "join", "I-b")] {
        for (name, n, _, _, v, _) in run_all(control, Some(scenario)) {
            eprintln!("sim control {control:?} on {name}: seeds {n}, violations {}{}", v.len(), v.first().map(|x| format!(" — first: {x}")).unwrap_or_default());
            if !v.iter().any(|x| x.contains(inv)) {
                missed.push(format!("{control:?} on {name} ({inv})"));
            }
        }
    }
    assert!(missed.is_empty(), "each 3b page path's node twin switched off must be caught: not caught — {missed:?}");
}

/// PHASE 3b's NEGATIVE CONTROL (G2c 3b — I-i): 16c3391's rules (`NoReread`: a stale copy neither read again at once nor
/// let go by the page's signed steps or its tree ahead) — caught by I-i in `own-long-run`: a write's (or a key change's)
/// ask left short while a read could settle its picture.
#[test]
fn sim_negative_control_of_phase_3b_is_caught() {
    let (name, n, _, _, v, _) = run_all(Control::NoReread, Some("own-long-run")).pop().expect("the scenario ran");
    eprintln!("sim control NoReread on {name}: seeds {n}, violations {}{}", v.len(), v.first().map(|x| format!(" — first: {x}")).unwrap_or_default());
    // (Caught by I-i — or I-b. 12-01: with the flush's read-back form replaced (07002e0) it was caught NOWHERE in 200
    // seeds: I-i asked only for a write answered NO mark, and since 3a a short picture leaves the mark standing. I-i now
    // asks of every write's and key change's ask; the page's answers and its follow may lag the network as live ones do.)
    assert!(v.iter().any(|x| x.contains("I-i") || x.contains("I-b")), "16c3391's rules must be caught: {v:?}");
}

/// k87-three's NEGATIVE CONTROL (81eec94's card reader: one level of a card's tree, a second `Need` a card that does not
/// read) — caught in `deep-card`: every card kept past one level, the space's list never read whole, no node marks.
/// G2c 3c/3d's NEGATIVE CONTROL: the identity before them (`PageHolds` — a page's hold of a deeper generation cleared
/// the node's mark) is caught by I-k in `own-long-run`, an old tab's key change on some seed.
#[test]
fn sim_negative_control_of_phase_3c_3d_is_caught() {
    let ran = run_all(Control::PageHolds, Some("own-long-run"));
    assert!(ran.iter().any(|r| r.4.iter().any(|v| v.contains("I-k"))), "PageHolds caught by I-k: {:?}", ran.iter().map(|r| (&r.0, r.4.first())).collect::<Vec<_>>());
}

/// G2c 3c/3d.4's NEGATIVE CONTROL (`NoOwnMember`: 8750b33's node — it reads its card naming no member and writes
/// nothing) — caught by I-o in `device-out`.
#[test]
fn sim_negative_control_of_phase_3c_3d_4_is_caught() {
    let (name, n, _, _, v, _) = run_all(Control::NoOwnMember, Some("device-out")).pop().expect("the scenario ran");
    eprintln!("sim control NoOwnMember on {name}: seeds {n}, violations {}{}", v.len(), v.first().map(|x| format!(" — first: {x}")).unwrap_or_default());
    assert!(v.iter().any(|x| x.contains("I-o")), "8750b33's node must be caught by I-o: {v:?}");
}

/// G2c 3c/3d.5's NEGATIVE CONTROL (`NoSpacing`: 9d8cf1e's door — a run sends two UPDATEs of one contract, the second
/// dropped at the receiving peer) — was caught by I-p. SINCE ONE READ PATH (12-22) no scenario's run makes two UPDATEs
/// of one contract: the one that did was a versioned copy's UPDATE of X beside the node's own step (removed — a copy is
/// a read). Measured (printed); the rule's control is asserted by `door::tests::a_contracts_second_step_in_a_run_is_held`.
/// `SIM_SPACING_SCENARIO`: one scenario (default: every one).
#[test]
fn sim_negative_control_of_phase_3c_3d_5_is_caught() {
    let only = std::env::var("SIM_SPACING_SCENARIO").ok();
    let ran = run_all(Control::NoSpacing, only.as_deref());
    for (name, n, _, _, v, _) in &ran {
        eprintln!("sim control NoSpacing on {name}: seeds {n}, violations {}{}", v.len(), v.first().map(|x| format!(" — first: {x}")).unwrap_or_default());
    }
}

/// G2c 3c/3d.6: c32cb9e's node (no versioned copy, no own copy: `NoVersioned`) under the network's lost pushes and late
/// inbox — caught (each scenario's first seed printed). `SIM_VERSIONED_SCENARIO`: one scenario (default: every one).
#[test]
fn sim_negative_control_of_phase_3c_3d_6_is_caught() {
    let only = std::env::var("SIM_VERSIONED_SCENARIO").ok();
    let ran = run_all(Control::NoVersioned, only.as_deref());
    for (name, n, _, _, v, _) in &ran {
        eprintln!("sim control NoVersioned on {name}: seeds {n}, violations {}{}", v.len(), v.first().map(|x| format!(" — first: {x}")).unwrap_or_default());
    }
    assert!(ran.iter().any(|r| !r.4.is_empty()), "c32cb9e's node must be caught under lost pushes");
}

/// G2c 3c/3d.7's NEGATIVE CONTROL: an inbox item named nowhere (85a5de0) — a history ask or answer whose push is unseen
/// until freenet's heal leaves the entered member without its history at the first rest (I-f), caught in the scenarios
/// where a member enters by itself with its answerers up.
#[test]
fn sim_negative_control_of_named_inbox_items_is_caught() {
    let mut missed = Vec::new();
    for s in ["self-enter", "join"] {
        let (name, n, _, _, v, _) = run_all(Control::NoNamed, Some(s)).pop().expect("the scenario ran");
        eprintln!("sim control NoNamed on {name}: seeds {n}, violations {}{}", v.len(), v.first().map(|x| format!(" — first: {x}")).unwrap_or_default());
        if v.is_empty() {
            missed.push(name);
        }
    }
    assert!(missed.is_empty(), "the control: an inbox item named nowhere must be caught — not in {missed:?}");
}

#[test]
fn sim_negative_control_of_deep_cards_is_caught() {
    let (name, n, _, _, v, _) = run_all(Control::OneLevelCards, Some("deep-card")).pop().expect("the scenario ran");
    eprintln!("sim control OneLevelCards on {name}: seeds {n}, violations {}{}", v.len(), v.first().map(|x| format!(" — first: {x}")).unwrap_or_default());
    assert!(!v.is_empty(), "81eec94's card reader must be caught in deep-card: {v:?}");
}

/// k95-long-tree's NEGATIVE CONTROL (81eec94's door) — caught in `device-joins`: `HeldForGood` (the devices list first
/// read unsubscribed, held for good: B never current to the node, no mark at rest — I-b). (The answer's case — I-j, and
/// `account_round::NO_MERGE_CASE` — is the offline `a_device_credentialed_while_the_page_writes_reaches_the_node`'s.)
#[test]
fn sim_negative_controls_of_the_device_join_are_caught() {
    let mut missed = Vec::new();
    for (control, inv) in [(Control::HeldForGood, "I-b")] {
        let (name, n, _, _, v, _) = run_all(control, Some("device-joins")).pop().expect("the scenario ran");
        eprintln!("sim control {control:?} on {name}: seeds {n}, violations {}{}", v.len(), v.first().map(|x| format!(" — first: {x}")).unwrap_or_default());
        if !v.iter().any(|x| x.contains(inv)) {
            missed.push(format!("{control:?} ({inv})"));
        }
    }
    assert!(missed.is_empty(), "81eec94's rules must be caught in device-joins: not caught — {missed:?}");
}

// ---- THE FINDINGS' FOCUSED TESTS (each seed's mechanism, offline: failed before its fix, passes after, its control) ----

fn codes() -> table::Codes<'static> {
    table::Codes { tail: TAIL, tail_hash: contract_keys::code_hash(TAIL), bag_hash: contract_keys::code_hash(BAG), sealed_hash: contract_keys::code_hash(SEALED), block_hash: contract_keys::code_hash(BLOCK), idlog_hash: contract_keys::code_hash(IDLOG), devices_hash: contract_keys::code_hash(DEVICES) }
}
/// A read by the owner's devices run to its end; `early`: the writers bag's answer handed to it FIRST — before its
/// members' devices are read (another round's ask of the same bag answered: `upkeep::replied` gives an answer to every
/// round that wants it). The key operations it read.
fn read_with_bag_early(early: bool) -> usize {
    let people = People::new();
    let w = world(&people, &[], &[]);
    let c = codes();
    let (mut r, mut io) = table::Reading::of_members(&c, SPACE, [(0, S0)].into_iter().collect(), &[people.0[0].did], &["acts", "pub-acts", "pub-keyops"]);
    let bag = crate::testnet::id(BAG, &table::sealed_bag_address(&SPACE, "writers"));
    if early {
        io.extend(r.got(&c, bag, w.net.st.get(&bag).cloned()));
    }
    for _ in 0..64 {
        let mut next = Vec::new();
        for x in std::mem::take(&mut io) {
            if let Io::Get { id, .. } = x {
                next.extend(r.got(&c, id, w.net.st.get(&id).cloned()));
            }
        }
        io = next;
    }
    assert!(r.done(), "the read ends");
    r.rows("pub-keyops").len()
}

/// JOIN SEED 48 (I-b): newcomer B's round, run again at once for a reader it lacked, was handed the WRITERS BAG's answer
/// another round had asked BEFORE its own members' devices were read — it took it, asked no writer's catalog (it knew no
/// writer yet), and ended having read no feed: the owner's key operations EMPTY, the space judged "not migrated", B never
/// given the generation. A read takes the bag only once it asks it (its members read). CONTROL: the bag in its turn.
#[test]
fn a_read_handed_the_writers_bag_before_its_members_are_read_still_reads_their_feeds() {
    assert!(read_with_bag_early(false) > 0, "control: the bag answered in its turn — the owner's key operations read");
    assert!(read_with_bag_early(true) > 0, "the bag answered before the members' devices: still read, by its writers");
}

/// The owner's node's round over a world where B is listed (added, its card naming its member) and not yet placed, every
/// ask answered in order; `page_between`: after the node has READ its own key operations and before it decides, the
/// owner's PAGE writes a key change of its own into that same feed (its identity's fork guard signing it). Then every
/// node to rest. `(the page's operation still on a feed, I-b at rest)`.
fn page_writes_between_read_and_decision(page_between: bool) -> (bool, Option<String>) {
    crate::duty::NO_CAP.with(|f| f.set(true)); // (The wake-up's cap apart, `duty::CAP`: the page writes while the node's first wake-up's reads are out — all of them in one; the cost gates hold the cap.)
    let people = People::new();
    let acts = [json!({ "act": "added", "did": people.did(1), "at": 10 })];
    let mut w = world(&people, &acts, &[1]);
    let mine = data::Open::new(TAIL, &w.nodes[0].member, &table::table_name(&SPACE, "pub-keyops")).id_bytes();
    let mut rng = Rng::new(1);
    wake(&mut w, 0);
    let mut page_op = None;
    while !w.nodes[0].outbox.is_empty() {
        let io = w.nodes[0].outbox.remove(0);
        let own = matches!(io, Io::Get { id, .. } if id == mine);
        deliver(&mut w, 0, io, false, &mut rng);
        // (The page's key change, once the node holds its read of the feed: built on the tree the network has.)
        if own && page_between && page_op.is_none() {
            let mut g = groups::Group::empty(&SPACE, people.0[0].bee());
            g.merge_all(&all_ops(&w, &w.net.st).into_iter().map(|(_, o)| o).collect::<Vec<_>>(), &truth(&w, &people));
            let op = g.rotate_seeded([0x5E; 32]).expect("the owner's tree rotates");
            assert!(page_write(&mut w, 0, std::slice::from_ref(&op)), "the page's write lands");
            page_op = Some(hash_of(&op));
        }
    }
    assert!(!page_between || page_op.is_some(), "the node read its own feed through the network");
    let mut count = Count::default();
    settle(&mut w, &people, &mut count, &[]);
    let kept = page_op.is_none_or(|h| all_ops(&w, &w.net.st).iter().any(|(_, o)| hash_of(o) == h));
    (kept, holds_its_keys(&w, &people))
}

/// Two members placed (A, B), the tree clean; then `concurrent`: each one's PAGE makes a key change on the same tree at
/// once (two heads), else one page does. Every node to rest. `(key changes the NODES made, I-b at rest)`.
fn heads_resolved(concurrent: bool) -> (usize, Option<String>) {
    let (n, _, rest) = heads_resolved_with(concurrent, None, None);
    (n, rest)
}
/// …`down`: that node down after the heads are made (its device asleep); `writer`: that node's page asks it to decide as
/// about to write (`Request::Decide{why: write}`) before anything else runs. `(node key changes, those by the writer's
/// node, I-b at rest)`.
fn heads_resolved_with(concurrent: bool, down: Option<usize>, writer: Option<usize>) -> (usize, usize, Option<String>) {
    let people = People::new();
    let acts = [json!({ "act": "added", "did": people.did(1), "at": 10 })];
    let mut w = world(&people, &acts, &[1]);
    let mut count = Count::default();
    settle(&mut w, &people, &mut count, &[]);
    assert_eq!(holds_its_keys(&w, &people), None, "before: B placed, one head");
    let before: BTreeSet<[u8; 32]> = all_ops(&w, &w.net.st).iter().map(|(_, o)| hash_of(o)).collect();
    let mut g = groups::Group::empty(&SPACE, people.0[0].bee());
    g.merge_all(&all_ops(&w, &w.net.st).into_iter().map(|(_, o)| o).collect::<Vec<_>>(), &truth(&w, &people));
    let mut gb = groups::Group::empty(&SPACE, people.0[1].bee());
    gb.merge_all(&all_ops(&w, &w.net.st).into_iter().map(|(_, o)| o).collect::<Vec<_>>(), &truth(&w, &people));
    let a = g.rotate_seeded([0xA5; 32]).expect("A rotates");
    assert!(page_write(&mut w, 0, &[a]));
    if concurrent {
        let b = gb.rotate_seeded([0xB5; 32]).expect("B rotates");
        assert!(page_write(&mut w, 1, &[b]));
    }
    w.down = down.into_iter().collect();
    if let Some(n) = writer {
        // (Its page about to write: the node runs the space's round in that request, reading what it needs itself — the
        // heads' writes notified first, as freenet pushes them.)
        notify(&mut w, n);
        let mut rng = Rng::new(3);
        identity::upkeep_stir(&mut w.nodes[n].h, &[0x99; 32]);
        let app = [9u8; 32];
        let why = if LOOK_NOT_WRITE.with(|f| f.get()) { identity::DECIDE_LOOK } else { identity::DECIDE_WRITE };
        identity::serve(&mut w.nodes[n].h, Request::Decide { space: Some(SPACE), stir: [0x98; 32], why }, app);
        let out = crate::node::page_asked(&mut w.nodes[n].h);
        emit(&mut w.nodes[n].outbox, out);
        for _ in 0..40 {
            while !w.nodes[n].outbox.is_empty() {
                let io = w.nodes[n].outbox.remove(0);
                deliver(&mut w, n, io, false, &mut rng);
            }
        }
    }
    dump(&w);
    let wrote_first = writer.map(|n| all_ops(&w, &w.net.st).iter().filter(|(_, o)| !before.contains(&hash_of(o)) && !w.page_ops.contains(&hash_of(o)) && groups::op_info(o).is_some_and(|x| x.1 == "update" && x.3 == people.member(n))).count()).unwrap_or(0);
    settle(&mut w, &people, &mut count, &[]);
    let by_nodes = all_ops(&w, &w.net.st).iter().filter(|(_, o)| !before.contains(&hash_of(o)) && !w.page_ops.contains(&hash_of(o)) && groups::op_info(o).is_some_and(|x| x.1 == "update")).count();
    (by_nodes, wrote_first, holds_its_keys(&w, &people))
}

/// ROOTLESS HEADS ARE RESOLVED BY EVERY PLACED NODE AT ONCE, AND CONVERGE (owner 12-20, no single-node dependence —
/// `decide::resolves_heads`, `Group::rootless`, its eligible head): A and B placed; C and D listed; A's PAGE adds C and B's PAGE adds D
/// at once, each with its key change — two heads, neither after both adds: rootless. Then every node runs AT ONCE (one
/// pass: each up node's notifications and wake-up on the same network, then all their writes delivered) until every
/// listed member holds one generation. `(passes, key changes the
/// nodes made, I-b at rest)`. CONTROL (`RANKED_HEADS`, the rank's wait restored): more passes — the lowest node's alone
/// at once, the next after `HEADS_WAIT` of its wake-ups when the lowest is down.
fn rootless_heads_resolved(ranked: bool, down: Option<usize>) -> (usize, usize, Option<String>) {
    let people = People::new();
    let before_acts = [json!({ "act": "added", "did": people.did(1), "at": 10 })];
    let mut w = world(&people, &before_acts, &[1]);
    let mut count = Count::default();
    settle(&mut w, &people, &mut count, &[]);
    assert_eq!(holds_its_keys(&w, &people), None, "before: B placed, one head");
    for (i, at) in [(2usize, 11), (3, 12)] {
        w.acts.push((format!("a{}", w.acts.len()), json!({ "act": "added", "did": people.did(i), "at": at })));
    }
    write_acts(&mut w);
    let act = |k: &str| -> [u8; 32] { sha2::Sha256::digest(k.as_bytes()).into() };
    let before: BTreeSet<[u8; 32]> = all_ops(&w, &w.net.st).iter().map(|(_, o)| hash_of(o)).collect();
    let ops: Vec<Vec<u8>> = all_ops(&w, &w.net.st).into_iter().map(|(_, o)| o).collect();
    let check = truth(&w, &people);
    for (page, newcomer, key, seed) in [(0usize, 2usize, "a1", [0xA5; 32]), (1, 3, "a2", [0xB5; 32])] {
        let mut g = groups::Group::empty(&SPACE, people.0[page].bee());
        g.merge_all(&ops, &check);
        let add = g.add_member_raw(&people.member(newcomer), &people.0[newcomer].bee().leaf_key().to_bytes(), &act(key)).unwrap().expect("the add");
        let rot = g.rotate_seeded(seed).unwrap();
        assert!(page_write(&mut w, page, &[add, rot]));
    }
    {
        let mut g = groups::Group::empty(&SPACE, people.0[0].bee());
        g.merge_all(&all_ops(&w, &w.net.st).into_iter().map(|(_, o)| o).collect::<Vec<_>>(), &truth(&w, &people));
        assert!(g.rootless(), "the two pages' adds, each with its key change: rootless");
    }
    w.down = down.into_iter().collect();
    crate::decide::RANKED_HEADS.with(|f| f.set(ranked));
    let mut rng = Rng::new(7);
    let mut passes = 0;
    while passes < 40 && holds_its_keys(&w, &people).is_some() {
        passes += 1;
        // (AT ONCE: every up node runs on the same network before any of its writes lands — then all are delivered.)
        let up: Vec<usize> = (0..w.nodes.len()).filter(|i| !w.down.contains(i)).collect();
        for &n in &up {
            notify(&mut w, n);
            wake(&mut w, n);
        }
        let mut guard = 0;
        while let Some(n) = up.iter().copied().find(|&i| !w.nodes[i].outbox.is_empty()) {
            let io = w.nodes[n].outbox.remove(0);
            deliver(&mut w, n, io, false, &mut rng);
            guard += 1;
            assert!(guard < 20_000, "a pass ends");
        }
    }
    settle(&mut w, &people, &mut count, &[]);
    crate::decide::RANKED_HEADS.with(|f| f.set(false));
    let by_nodes = all_ops(&w, &w.net.st).iter().filter(|(_, o)| !before.contains(&hash_of(o)) && !w.page_ops.contains(&hash_of(o)) && groups::op_info(o).is_some_and(|x| x.1 == "update")).count();
    (passes, by_nodes, holds_its_keys(&w, &people))
}
#[test]
fn rootless_heads_are_resolved_by_every_placed_node_at_once_and_converge() {
    let people = People::new();
    let (low, _) = lower_of_a_b(&people);
    let (passes, made, rest) = rootless_heads_resolved(false, None);
    let (passes_down, made_down, rest_down) = rootless_heads_resolved(false, Some(low));
    eprintln!("AT ONCE: one generation after {passes} pass(es), {made} node key change(s); the lowest down: {passes_down} pass(es), {made_down}");
    let (c_passes, c_made, c_rest) = rootless_heads_resolved(true, Some(low));
    eprintln!("NEGATIVE CONTROL RANKED_HEADS, the lowest down: one generation after {c_passes} pass(es), {c_made} node key change(s)");
    assert_eq!((rest, rest_down, c_rest), (None, None, None), "every listed member holds one generation at rest");
    assert!(passes <= 2 && passes_down <= 2, "resolved in the pass the heads are read: {passes}, {passes_down}");
    assert!(made >= 2 && made <= 4 && made_down <= 3, "two or more nodes resolved at once, at most one key change each — no storm: {made}, {made_down}");
    assert!(c_passes > passes_down, "control: the rank's wait shows ({c_passes} vs {passes_down})");
}

/// SELF-ENTER SEEDS 5, 24 (I-b: "no clean single head at rest"): two key changes made at once (two pages) left two
/// heads; EVERY placed member's node resolved them on its own whole picture — at once, so two key changes on the same
/// heads made two heads again, 50 in a row, until a feed's flush stopped the storm at two heads. A key change alone is
/// made by the LOWEST placed member's node (`decide::due`, the account tree's rule). CONTROL: one page's key change —
/// one head, no node key change.
#[test]
fn concurrent_heads_are_resolved_by_one_node_once() {
    assert_eq!(heads_resolved(false), (0, None), "control: one key change, one head — the nodes make none");
    // (12-20: two key changes after every membership change — one ELIGIBLE head, written with by every member: no node
    // key change at all. Before (`NO_ELIGIBLE` + `RANKED_HEADS`): the lowest node's one.)
    assert_eq!(heads_resolved(true), (0, None), "two heads, one eligible: no node key change, one generation at rest");
    groups::NO_ELIGIBLE.with(|f| f.set(true));
    crate::decide::RANKED_HEADS.with(|f| f.set(true));
    let before = heads_resolved(true);
    crate::decide::RANKED_HEADS.with(|f| f.set(false));
    groups::NO_ELIGIBLE.with(|f| f.set(false));
    assert_eq!(before, (1, None), "control (before): one node's key change resolves them");
}

/// The owner's node reconciles (B listed, not placed) and its write LANDS while its answer is held back; its next round
/// reads its feed with the write in it — short, the write still out — then the answer comes (`answer`). `(the space
/// marked before the answer, after it, I-b at rest)`.
fn a_write_answered_after_its_landing(answer: bool) -> (bool, bool, Option<String>) {
    let people = People::new();
    let acts = [json!({ "act": "added", "did": people.did(1), "at": 10 })];
    let mut w = world(&people, &acts, &[1]);
    let mine = data::Open::new(TAIL, &w.nodes[0].member, &table::table_name(&SPACE, "pub-keyops")).id_bytes();
    let mut rng = Rng::new(1);
    wake(&mut w, 0);
    let mut held = None;
    while !w.nodes[0].outbox.is_empty() {
        let io = w.nodes[0].outbox.remove(0);
        if held.is_none() && matches!(&io, Io::Update { id, .. } if *id == mine) {
            // (Landed on the network; its answer held back.)
            held = Some(w.net.answer(&io));
            continue;
        }
        deliver(&mut w, 0, io, false, &mut rng);
    }
    let Some(crate::upkeep::Reply::Updated { id, ok }) = held else { panic!("the node wrote its key operations as an update") };
    // (Its next wake-up: the round waiting on that answer gives way, the space read again — its own feed with the write
    // in it, the answer not yet in. No notification: the round's read is what saw the change.)
    wake(&mut w, 0);
    while !w.nodes[0].outbox.is_empty() {
        let io = w.nodes[0].outbox.remove(0);
        deliver(&mut w, 0, io, false, &mut rng);
    }
    let marked = |w: &World| crate::upkeep::dirty_for_tests(&w.nodes[0].h).contains(&(w.nodes[0].member, SPACE));
    let before = marked(&w);
    if std::env::var("SIM_TRACE").is_ok() {
        for l in identity::upkeep_trace_lines(&w.nodes[0].h).iter().filter(|l| !l.contains("door:")) {
            eprintln!("  {l}");
        }
    }
    if answer {
        let out = crate::node::updated(&mut w.nodes[0].h, id, ok).1;
        emit(&mut w.nodes[0].outbox, out);
    }
    let after = marked(&w);
    (before, after, None)
}

/// SELF-ENTER SEED 633 (at 1000 seeds; I-b: two heads at rest): C's round read its own feed with its write already
/// landed and that write's ANSWER not yet in — short ("its own write is still out") — and nothing ran it again: the
/// answer came, but no contract had changed since the read. A write answered that the picture held out runs the rounds
/// that read its tail (`node::written_out`). CONTROL: no answer — not marked.
#[test]
fn a_write_answered_after_its_landing_runs_its_rounds_again() {
    let (before, after, _) = a_write_answered_after_its_landing(false);
    assert!(!before && !after, "control: the short round marks nothing by itself, nothing answered");
    let (before, after, _) = a_write_answered_after_its_landing(true);
    assert!(!before, "before the answer: not marked");
    assert!(after, "the write's answer marks the space that reads its tail");
}

/// SELF-ENTER SEEDS 124, 156 (I-b: "operations on no feed"): a node READ its own feed, its PAGE then wrote key operations
/// into it (through the same fork guard), and the node DECIDED on its read — its write refused by the guard went past
/// the page's step as a whole state from that read (`write::signed_with`'s skip) and dropped the page's operations,
/// which other members had already built on (their key changes waiting for good). A picture whose own feed reads below
/// what its identity signed is SHORT (`Missing::OwnSignedUnread`): nothing decided, read again. CONTROL: no page write.
#[test]
fn a_page_write_between_the_nodes_read_and_its_decision_is_never_dropped() {
    assert_eq!(page_writes_between_read_and_decision(false), (true, None), "control: no page write — B placed, every listed member holds its keys");
    let (kept, rest) = page_writes_between_read_and_decision(true);
    assert!(kept, "the page's key change is still on a feed");
    assert_eq!(rest, None, "at rest every listed member holds its keys");
}

// ---- G2c PHASE 2: WHAT ONLY A PAGE DECIDED, THE NODE's NOW (each: fails with the decision off, passes on, its control) ----

/// The lower of A and B by member (whose node resolves concurrent heads at once), and the other.
fn lower_of_a_b(people: &People) -> (usize, usize) {
    if people.member(0) < people.member(1) { (0, 1) } else { (1, 0) }
}

/// CONCURRENT HEADS NEVER WAIT ON ONE NODE (FOUNDATION, `decide::resolves_heads` — (b)): two heads, the LOWEST placed
/// member's node down for good — the other's node resolves them after its wait (`HEADS_WAIT` of its own wake-ups): one
/// head at rest. Off (`NO_HEADS_FALLBACK`, the lowest only — phase 1's rule): two heads for good. CONTROL: the lowest
/// up — it resolves them, one key change.
#[test]
fn concurrent_heads_never_wait_on_an_absent_lowest_node() {
    let people = People::new();
    let (low, high) = lower_of_a_b(&people);
    // (12-20: the heads ELIGIBLE — nobody need resolve, the lowest down or not; `rootless_heads_are_resolved_…` for
    // heads that are not. The rule before is the control: `NO_ELIGIBLE` + `RANKED_HEADS`.)
    let (n, _, rest) = heads_resolved_with(true, Some(low), None);
    assert_eq!((n, rest), (0, None), "the lowest asleep: one eligible head, one generation, no key change");
    groups::NO_ELIGIBLE.with(|f| f.set(true));
    crate::decide::RANKED_HEADS.with(|f| f.set(true));
    let (n, _, rest) = heads_resolved_with(true, None, None);
    assert_eq!((n, rest), (1, None), "control: the lowest up — one key change, one head");
    crate::decide::NO_HEADS_FALLBACK.with(|f| f.set(true));
    let (n, _, rest) = heads_resolved_with(true, Some(low), None);
    crate::decide::NO_HEADS_FALLBACK.with(|f| f.set(false));
    assert_eq!(n, 0, "the lowest only, asleep: nobody resolves");
    assert!(rest.is_some_and(|v| v.contains("no clean single head")), "before: two heads at rest");
    let (n, _, rest) = heads_resolved_with(true, Some(low), None);
    crate::decide::RANKED_HEADS.with(|f| f.set(false));
    groups::NO_ELIGIBLE.with(|f| f.set(false));
    assert_eq!((n, rest), (1, None), "the next placed member's node resolves them: one key change, one head");
    let _ = high;
}

/// THE WRITER's NODE RESOLVES HEADS ON ITS PAGE's `Decide{why: write}` (members.js `generationToWrite`'s rule, now the
/// node's): the HIGHER placed member's page about to write — its node makes the key change in that request, at once (no
/// wait of its rank). CONTROL: no write asked — the higher node makes none before the lowest's.
#[test]
fn a_page_about_to_write_has_its_node_resolve_concurrent_heads_at_once() {
    let people = People::new();
    let (_, high) = lower_of_a_b(&people);
    // (12-20: one ELIGIBLE head — the writer writes with it, no key change; the rule before, `NO_ELIGIBLE` +
    // `RANKED_HEADS`, is what follows.)
    let (n, first, rest) = heads_resolved_with(true, None, Some(high));
    assert_eq!((n, first, rest), (0, 0, None), "the writer's node writes with the eligible head: no key change");
    groups::NO_ELIGIBLE.with(|f| f.set(true));
    crate::decide::RANKED_HEADS.with(|f| f.set(true));
    let (_, first, rest) = heads_resolved_with(true, None, Some(high));
    assert_eq!(first, 1, "the writer's node: the one key change, in its page's request");
    assert_eq!(rest, None, "one head at rest");
    // CONTROL: a look (no write) — its rank's wait stands: nothing in the request.
    let people2 = People::new();
    let _ = people2;
    crate::sim_tests::LOOK_NOT_WRITE.with(|f| f.set(true));
    let (_, first, _) = heads_resolved_with(true, None, Some(high));
    crate::sim_tests::LOOK_NOT_WRITE.with(|f| f.set(false));
    crate::decide::RANKED_HEADS.with(|f| f.set(false));
    groups::NO_ELIGIBLE.with(|f| f.set(false));
    assert_eq!(first, 0, "control: asked to look, not to write — the higher node waits its turn");
}
thread_local! {
    /// (The writer test's control: the page's `Decide` a look, not a write.)
    static LOOK_NOT_WRITE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// A world brought to rest with `down` nodes down; then those up and to rest again. `(I-b at the first rest, at the
/// second, I-f at the second, the world)`.
fn rest_then_up(people: &People, w: &mut World, down: &[usize]) -> (Option<String>, Option<String>, Option<String>) {
    let mut count = Count::default();
    w.down = down.iter().copied().collect();
    settle(w, people, &mut count, &[]);
    let first = holds_its_keys(w, people);
    w.down.clear();
    settle(w, people, &mut count, &[]);
    dump(w);
    (first, holds_its_keys(w, people), holds_its_history(w, people))
}

/// A SPACE MADE BEFORE WORK LISTS (v466): no list, each node's absence of it decided under the writers bag. A member's
/// page makes it and lists itself again (storage.js `listSelf`): every node reads it. CONTROL: the list made and nobody
/// listed after it (before 12-23: the listing came first) — no node ever reads it, and an ask on it is lost.
#[test]
fn a_work_list_made_later_is_found_by_every_node_once_its_maker_lists_itself_again() {
    let people = People::new();
    let id = crate::testnet::id(BAG, &crate::work::list_address(&SPACE));
    let read_it = |listed_after: bool| {
        let mut w = world(&people, &[json!({ "act": "added", "did": people.did(1), "at": 10 })], &[1]);
        let list = crate::work::list_address(&SPACE);
        w.net.st.remove(&id);
        for n in &mut w.nodes {
            n.told.remove(&id);
        }
        let mut count = Count::default();
        settle(&mut w, &people, &mut count, &[]);
        assert!(!w.net.st.contains_key(&id), "no node makes the list");
        // (NOT THERE: no subscription taken either — a node learns of it only by reading it again.)
        for n in &mut w.nodes {
            n.subs.remove(&id);
            crate::door::subscribed(&mut n.h, &id, false);
        }
        w.net.answer(&Io::Put { code: crate::upkeep::Code::Bag, params: list.to_vec(), state: craftworks_bag_contract::encode(&list, &[]) });
        if listed_after {
            let address = table::sealed_bag_address(&SPACE, "writers");
            let item = table::seal_open_item(&SPACE, &json!({ "w": hex(w.nodes[0].member), "did": people.did(0), "list": true }), [0x77; 12]);
            w.net.answer(&Io::Put { code: crate::upkeep::Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, &item)]) });
        }
        settle(&mut w, &people, &mut count, &[]);
        [0, 1].map(|n: usize| crate::door::held(&w.nodes[n].h, &id).is_some())
    };
    assert_eq!(read_it(true), [true, true], "read by each member's node");
    assert_eq!(read_it(false), [false, false], "control: made with no listing after it, never read");
}

/// THE TREE MADE BY ITS CREATOR's NODE (`decide::create`, members.js / space.js — every page closed): no tree yet, B
/// listed — the owner's node makes the root and adds B. Off (`NO_CREATE`): no tree at rest. CONTROL: the creator's node
/// down — no other node makes a root (one root: the creator's).
#[test]
fn the_creators_node_makes_the_tree_with_every_page_closed() {
    let people = People::new();
    let acts = [json!({ "act": "added", "did": people.did(1), "at": 10 })];
    let shape = Shape { no_root: true, ..Shape::default() };
    let mut w = world_shaped(&people, &acts, &[1], shape);
    let (_, rest, _) = rest_then_up(&people, &mut w, &[]);
    assert_eq!(rest, None, "the root made, B placed, every listed member holds its keys");
    crate::decide::NO_CREATE.with(|f| f.set(true));
    let mut w = world_shaped(&people, &acts, &[1], shape);
    let (_, rest, _) = rest_then_up(&people, &mut w, &[]);
    crate::decide::NO_CREATE.with(|f| f.set(false));
    assert!(rest.is_some_and(|v| v.contains("no clean single head")), "before: no tree at rest");
    let mut w = world_shaped(&people, &acts, &[1], shape);
    let (first, _, _) = rest_then_up(&people, &mut w, &[0]);
    assert!(first.is_some(), "control: the creator's node down — B's makes no tree: {first:?}");
}

/// A LISTED ACCOUNT ENTERS BY ITSELF AND ASKS ITS HISTORY (`decide::enter`, `history_round::ask` — members.js
/// `reconcileNow`, conversation.js's ask): C added by the owner's page while the owner's and B's nodes are away — C's node
/// enters (its add, a key change) and asks for the history below its entry; the others back, they answer: C holds every
/// generation below its entry. Off (`NO_ENTER`): C not placed while they are away. CONTROL: D, never listed, never enters.
/// THE ASK ITSELF is judged where nothing else hands the history over: the others back answer but make no key change
/// (`NO_RECONCILE`). Where they do — the owner's node adds C too, not having read C's own add yet, and the two heads are
/// merged (a28c36fa: by any eligible node) — that change's own chain carries the generations before it to C, asked or
/// not. Off (`NO_ASK`): the history below its entry never held. D's node, holding the first generation alone, answers
/// C's asks while A and B are away: theirs hands the rest all the same. Off (`work::ANY_DONE`, 029a68d): D's done closed
/// each ask, A and B never answered.
#[test]
fn a_listed_member_enters_by_itself_and_asks_its_history() {
    let people = People::new();
    let before = [json!({ "act": "added", "did": people.did(1), "at": 10 })];
    let base = || {
        let mut w = world(&people, &before, &[1]);
        let mut c = Count::default();
        settle(&mut w, &people, &mut c, &[]);
        w.acts.push((format!("a{}", w.acts.len()), json!({ "act": "added", "did": people.did(2), "at": 11 })));
        write_acts(&mut w);
        writer(&mut w, &people, 2);
        w
    };
    let mut w = base();
    let (first, second, history) = rest_then_up(&people, &mut w, &[0, 1]);
    assert_eq!(first, None, "C entered by itself with the others away");
    assert_eq!(second, None, "every listed member holds its keys");
    assert_eq!(history, None, "C holds its history below its entry: asked, answered");
    let d = people.member(3);
    assert!(!all_ops(&w, &w.net.st).iter().any(|(_, o)| groups::add_of(o).is_some_and(|(t, _)| t == d)), "control: D, never listed, never entered");
    crate::decide::NO_ENTER.with(|f| f.set(true));
    let mut w = base();
    let (first, _, _) = rest_then_up(&people, &mut w, &[0, 1]);
    crate::decide::NO_ENTER.with(|f| f.set(false));
    assert!(first.is_some_and(|v| v.contains("listed C not placed")), "before: C never placed while the others are away");
    let only_answered = |no_ask: bool, any_done: bool| {
        crate::history_round::NO_ASK.with(|f| f.set(no_ask));
        crate::work::ANY_DONE.with(|f| f.set(any_done));
        let mut w = base();
        let before = all_ops(&w, &w.net.st).len();
        crate::decide::NO_RECONCILE.with(|f| f.set(true));
        let (first, _, history) = rest_then_up(&people, &mut w, &[0, 1]);
        crate::decide::NO_RECONCILE.with(|f| f.set(false));
        crate::history_round::NO_ASK.with(|f| f.set(false));
        crate::work::ANY_DONE.with(|f| f.set(false));
        assert_eq!(first, None, "C entered by itself with the others away");
        let mut seen = BTreeSet::new();
        assert_eq!(all_ops(&w, &w.net.st).iter().filter(|(_, o)| seen.insert(hash_of(o))).count(), before + 2, "C's add and its key change, nobody else's");
        history
    };
    assert_eq!(only_answered(false, false), None, "asked, answered: C holds its history with no key change but its own");
    assert!(only_answered(true, false).is_some_and(|v| v.contains("below its entry")), "before: its history never asked, never held");
    assert!(only_answered(false, true).is_some_and(|v| v.contains("below its entry")), "before: closed by whoever answered first, whatever it held");
}

/// WHERE A DEPARTED ACCOUNT's FEEDS STOOD, RECORDED BY THE NODE THAT TAKES IT OUT (moderation.js `departed`, P43/P44):
/// B kicked with every page closed — the owner's node removes B and writes `departed`/`pub-departed` naming B. Off
/// (`NO_DEPARTED`): recorded nowhere. CONTROL: nobody kicked — no row.
#[test]
fn the_node_that_takes_an_account_out_records_where_its_feeds_stood() {
    let people = People::new();
    let before = [json!({ "act": "added", "did": people.did(1), "at": 10 }), json!({ "act": "added", "did": people.did(2), "at": 11 })];
    let kicked = |off: bool| {
        crate::upkeep::keys_round::NO_DEPARTED.with(|f| f.set(off));
        let mut w = world(&people, &before, &[1, 2]);
        let mut c = Count::default();
        settle(&mut w, &people, &mut c, &[]);
        assert_eq!(departures_recorded(&w, &people, &[1]), None, "control: nobody kicked, nothing to record");
        w.acts.push((format!("a{}", w.acts.len()), json!({ "act": "remove", "did": people.did(1), "at": 20 })));
        write_acts(&mut w);
        settle(&mut w, &people, &mut c, &[people.member(1)]);
        crate::upkeep::keys_round::NO_DEPARTED.with(|f| f.set(false));
        (departures_recorded(&w, &people, &[1]), holds_its_keys(&w, &people))
    };
    assert_eq!(kicked(false), (None, None), "B's departure recorded; every listed member holds its keys");
    assert!(kicked(true).0.is_some_and(|v| v.contains("recorded nowhere")), "before: recorded nowhere");
}

/// A row more in a feed of `i`'s own as its PAGE writes it (`label`: its tail's), over what the network holds.
fn page_puts(w: &mut World, i: usize, table: &str, label: &str, rows: &[(String, String)]) -> u64 {
    let key = w.nodes[i].key.clone();
    let mut f = Feed::new(&key, table, label, &[(0, S0)]);
    if let Some(st) = w.net.st.get(&f.o.id_bytes()).cloned() {
        f.o.absorb(&st);
    }
    rows.iter().for_each(|(k, v)| f.put(k, v));
    w.net.seed_tail(&f.o);
    let member = w.nodes[i].member;
    let _ = identity::upkeep_sign_space(&mut w.nodes[i].h, &member, &f.o.params, f.o.seq(), &[0; 32]);
    f.o.seq()
}

/// WHAT A REMOVED PERSON WROTE STAYS (FOUNDATION "A DEPARTURE's RECORD IS WHOLE"; live v472, 12-25: their messages and
/// posts gone from every page): B, with messages in a `chat` table no key round reads, kicked with every page closed —
/// the one record every node ends with says where `chat` stood, and is never added to: B's later messages are past it, a
/// table B makes later is not in it. Before (`NO_STANDS`): where the key tables stood alone — such a record, already
/// there, is made whole as the feeds stand then.
#[test]
fn what_a_removed_person_wrote_is_in_their_departure_record() {
    let people = People::new();
    let before = [json!({ "act": "added", "did": people.did(1), "at": 10 }), json!({ "act": "added", "did": people.did(2), "at": 11 })];
    let cat = table::table_name(&SPACE, "tables");
    let name = |t: &str| table::table_name(&SPACE, t);
    let says = |w: &mut World, t: &str, n: usize| {
        page_puts(w, 1, &cat, &cat, &[(name(t), r#"{"b":1}"#.into())]);
        page_puts(w, 1, &name(t), &blinded(t), &(0..n).map(|k| (format!("{t}{k}-{}", w.clock), "said".into())).collect::<Vec<_>>())
    };
    let record = |w: &World| -> BTreeMap<String, u64> {
        assert_eq!(departures_one_record(w, &people, &[1]), None, "one record, from every node");
        let mut o = data::Open::new(TAIL, &w.nodes[0].member, &name("pub-departed"));
        o.public = true;
        o.absorb(w.net.st.get(&o.id_bytes()).expect("A's node wrote it"));
        let Ok(data::Step::Ready(rows)) = o.opened() else { panic!("a public feed opens") };
        let v = rows.values().find_map(|e| craftworks_feed::open(e)?.value).expect("B's row");
        serde_json::from_value(serde_json::from_slice::<serde_json::Value>(&v).unwrap()["heads"].clone()).unwrap()
    };
    let kicked = |off: bool| {
        crate::upkeep::keys_round::NO_STANDS.with(|f| f.set(off));
        let mut w = world(&people, &before, &[1, 2]);
        let mut c = Count::default();
        settle(&mut w, &people, &mut c, &[]);
        let stood = says(&mut w, "chat", 3);
        // (Their pushes reach the others first.)
        settle(&mut w, &people, &mut c, &[]);
        w.acts.push((format!("a{}", w.acts.len()), json!({ "act": "remove", "did": people.did(1), "at": 20 })));
        write_acts(&mut w);
        settle(&mut w, &people, &mut c, &[people.member(1)]);
        let first = record(&w);
        // B WRITES ON: more messages, and a table of its own made since.
        let later = says(&mut w, "chat", 2);
        says(&mut w, "late", 1);
        crate::upkeep::keys_round::NO_STANDS.with(|f| f.set(false));
        for n in [0, 2] {
            let m = w.nodes[n].member;
            crate::upkeep::mark(&mut w.nodes[n].h, vec![(m, SPACE)]);
        }
        settle(&mut w, &people, &mut c, &[people.member(1)]);
        assert_eq!(holds_its_keys(&w, &people), None, "every listed member holds its keys");
        assert!(later > stood);
        (first, record(&w), stood, later)
    };
    let (first, then, stood, _) = kicked(false);
    assert_eq!(first.get(&name("chat")), Some(&stood), "where B's messages stood, recorded: {first:?}");
    assert!(first.contains_key(&cat), "whole: its catalog's own");
    assert_eq!(first, then, "never added to: neither B's later messages nor its later table");
    let (first, then, _, later) = kicked(true);
    assert!(first.contains_key(&name("pub-keyops")) && !first.contains_key(&name("chat")), "before: the key tables alone, {first:?}");
    assert_eq!(then.get(&name("chat")), Some(&later), "such a record made whole, as it stands then: {then:?}");
}

/// THE NODE DECIDES IN ITS PAGE's REQUEST (`Request::Decide`, `node::page_asked` — G2c): no wake-up ever runs; the two
/// pages only ask their nodes to decide and answer the reads they wait on — B placed, every listed member holds its
/// keys. CONTROL: no `Decide` — nothing moves.
#[test]
fn a_node_with_no_wake_ups_decides_in_its_pages_requests() {
    let people = People::new();
    let acts = [json!({ "act": "added", "did": people.did(1), "at": 10 })];
    let run = |asks: bool| {
        let mut w = world(&people, &acts, &[1]);
        let mut rng = Rng::new(5);
        for _ in 0..30 {
            // (What each node SUBSCRIBED changed: notified — freenet's push; no wake-up ever.)
            for n in 0..2 {
                notify(&mut w, n);
            }
            if asks {
                for n in 0..2 {
                    page_decides(&mut w, &mut rng, n);
                }
            }
            for n in 0..2 {
                while !w.nodes[n].outbox.is_empty() {
                    let io = w.nodes[n].outbox.remove(0);
                    deliver(&mut w, n, io, false, &mut rng);
                }
            }
        }
        let ops = all_ops(&w, &w.net.st).len();
        dump(&w);
        (ops, holds_its_keys(&w, &people))
    };
    let (ops0, rest) = run(false);
    assert!(rest.is_some(), "control: no Decide, no wake-up — nothing decided ({ops0} op(s))");
    let (_, rest) = run(true);
    assert_eq!(rest, None, "decided in the pages' requests alone: B placed, every listed member holds its keys");
}

/// A MEMBER's NEW DEVICE, STARTED FROM THE WORDS, AFTER SOMEONE WAS REMOVED (live v472, 12-25: k120 with `ONE=1`, stuck in
/// 5 of 5 runs). A let B in, then removed B; the acts of it were written again with the generation B's add made. A's new
/// device merges A's root, and the add names an act sealed past it. `helper`: A's older device is on, too; else nothing
/// but the network is there. `all_later`: every act written again so, not that one alone. How many it lists, whether it
/// writes with the space's NEWEST generation and holds it, and the key operations it made itself. `who`: whose new device.
fn new_device_after_a_removal(helper: bool, ahead: bool, own_answered: bool, remove: bool, all_later: bool, who: usize) -> (usize, bool, bool, usize) {
    let people = People::new();
    let join = json!({ "act": "added", "did": people.did(1), "at": 10 });
    let mut w = world(&people, &[join], &[1]);
    let mut c = Count::default();
    settle(&mut w, &people, &mut c, &[]);
    let sp = |h: &Secrets, m: &[u8; 32]| identity::epochs_below(h, m, SPACE, u64::MAX);
    let old = w.nodes[0].member;
    let (with_b, with_b_secret) = *sp(&w.nodes[0].h, &old).last().expect("B's add made a generation");
    assert!(with_b >= groups::FIRST_GENERATION && holds_its_keys(&w, &people).is_none(), "control: B placed, every listed member holds its keys");
    if remove {
        w.acts.push(("a1".into(), json!({ "act": "remove", "did": people.did(1), "at": 20, "deps": ["a0"] })));
        write_acts(&mut w);
        settle(&mut w, &people, &mut c, &[people.member(1)]);
    }
    let newest = *sp(&w.nodes[0].h, &old).last().unwrap();
    assert_eq!(remove, newest.0 > with_b, "a removal makes a key change");
    // (Sealed over upward, as a page does: the act that let B in under the generation its own add led to.)
    let key = w.nodes[0].key.clone();
    let t = table::table_name(&SPACE, "acts");
    let mut a = Feed::new(&key, &t, &blinded("acts"), &[(0, S0)]);
    if !all_later {
        w.acts.iter().skip(1).for_each(|(k, act)| a.put(k, &act.to_string()));
    }
    a.o.epoch_key(with_b, Some(identity::epoch_table_key(&with_b_secret, &t)), true);
    w.acts.iter().take(if all_later { usize::MAX } else { 1 }).for_each(|(k, act)| a.put(k, &act.to_string()));
    w.net.seed_tail(&a.o);
    // A's NEW DEVICE: a node of its own, credentialed beside the old one, holding what a login from the words gives it —
    // the account, the space's name and its first epoch.
    let new_key = dev_key(9);
    let member = new_key.verifying_key().to_bytes();
    let p = &people.0[who];
    let owner = craftworks_account::owner_seed(&p.entropy).unwrap();
    p.publish_member_with(&mut w.net, &[&w.nodes[who].member, &member].map(|m| identity::credential(&p.did, m, &p.mls_pub, &owner)), true);
    let mut h = Secrets::default();
    identity::serve(&mut h, Request::Provision { seed: new_key.to_bytes(), did: p.did, pin: "246810".into(), data: p.data.to_vec() }, [9; 32]);
    assert!(identity::keep_epoch(&mut h, &member, Some(SPACE), 0, &S0));
    let m = Mandate { space: SPACE, name: "Sim".into(), kind: "server".into(), owner: people.did(0), nonce: None, channel: "ch".into(), epoch: 0, state: Vec::new(), group: None };
    identity::upkeep_set_mandate(&mut h, &member, &p.id(), &[m]);
    identity::upkeep_set_tick(&mut h, &member);
    h.set_secret(identity::UPKEEP_WAKEUPS, &30u64.to_le_bytes());
    identity::upkeep_stir(&mut h, &[0x79; 32]);
    identity::upkeep_set_clock(&mut h, w.clock);
    for k in [identity::UPKEEP_TAIL, identity::UPKEEP_BAG, identity::UPKEEP_SEALED, identity::UPKEEP_PIECE, identity::UPKEEP_BLOCK, identity::UPKEEP_DEVICES, identity::UPKEEP_IDLOG, identity::UPKEEP_INBOX] {
        let v = w.nodes[who].h.get_secret(k).expect("as every node's");
        h.set_secret(k, &v);
    }
    w.nodes.push(Node { h, member, key: new_key, outbox: Vec::new(), told: BTreeMap::new(), subs: BTreeSet::new(), lost: BTreeMap::new() });
    w.pages_open.push(false);
    w.old_build.push(false);
    let new = w.nodes.len() - 1;
    // (A page of the new device read something it has no key for — its node asks.)
    identity::upkeep_set_key_missing(&mut w.nodes[new].h, &member, &[(SPACE, newest.0)]);
    crate::upkeep::keys_round::NO_READ_AHEAD.with(|f| f.set(!ahead));
    crate::history_round::OWN_ACCOUNT_SKIPPED.with(|f| f.set(!own_answered));
    let on: Vec<usize> = if helper { vec![who, new] } else { vec![new] };
    let mut rng = Rng::new(7);
    for _ in 0..24 {
        for _ in 0..4000 {
            let Some(&n) = on.iter().find(|n| !w.nodes[**n].outbox.is_empty()) else { break };
            let io = w.nodes[n].outbox.remove(0);
            deliver(&mut w, n, io, false, &mut rng);
        }
        for &n in &on {
            notify(&mut w, n);
            wake(&mut w, n);
        }
    }
    crate::upkeep::keys_round::NO_READ_AHEAD.with(|f| f.set(false));
    crate::history_round::OWN_ACCOUNT_SKIPPED.with(|f| f.set(false));
    dump(&w);
    let n = &w.nodes[new];
    let held = identity::epoch_secret(&n.h, &member, SPACE, newest.0) == Some(newest.1);
    (crate::upkeep::roster_kept(&n.h, &member, &SPACE).len(), identity::latest_epoch(&n.h, &member, SPACE).is_some_and(|e| e >= newest.0), held, ops_in(&w.net.st, &member).len())
}
#[test]
fn a_members_new_device_opens_a_space_someone_was_removed_from() {
    let run = new_device_after_a_removal;
    // From the network alone, nothing else on: it lists who is in, holds and writes with the newest generation, and has no
    // key operation to make — someone removed or not, that act alone or every one written again.
    for all_later in [false, true] {
        assert_eq!(run(false, true, true, true, all_later, 0), (1, true, true, 0), "someone removed (every act written again: {all_later})");
        assert_eq!(run(false, true, true, false, all_later, 0), (2, true, true, 0), "nobody removed (every act written again: {all_later})");
    }
    // B, REMOVED, on a new device of its own with the same words: the generation of its removal never held — reading ahead
    // reaches what B's own leaf opens, and that is what B was given before — and nothing written.
    for all_later in [false, true] {
        let (_, writes, held, ops) = run(true, true, true, true, all_later, 1);
        assert!(!writes && !held && ops == 0, "the removed member's new device: {writes} {held} {ops}");
    }
    // Not reading ahead, its account's older device answers its ask.
    let (list, writes, held, _) = run(true, false, true, true, false, 0);
    assert!(list == 1 && writes && held, "its older device answers: {list} {writes} {held}");
    // BEFORE (both rules off): never opened, its older device on or off…
    for helper in [false, true] {
        assert_eq!(run(helper, false, false, true, false, 0), (0, false, false, 0), "before (older device on: {helper}): stuck");
    }
    // …nor with nobody removed, the others away — and there it took itself for the space's only member, and made a key
    // change of its own beside everyone's.
    assert_eq!(run(false, false, false, false, false, 0), (1, false, false, 1), "before, nobody removed: alone, forked");
}

/// (Debugging a focused test: `SIM_DEBUG=1` — each node's trace and the operations at the end.)
fn dump(w: &World) {
    if std::env::var("SIM_DEBUG").is_err() {
        return;
    }
    for (i, n) in w.nodes.iter().enumerate() {
        eprintln!("--- node {} ---", letter(i));
        for l in identity::upkeep_trace_lines(&n.h).iter().filter(|l| !l.contains("door:")) {
            eprintln!("  {l}");
        }
    }
    for (i, o) in all_ops(w, &w.net.st) {
        let (h, kind, preds, by) = groups::op_info(&o).unwrap();
        eprintln!("op {} {kind} in {} by {} on [{}]{}", hex(&h[..4]), letter(i), hex(&by[..4]), preds.iter().map(|p| hex(&p[..4])).collect::<Vec<_>>().join(" "), if w.page_ops.contains(&h) { " (old page)" } else { "" });
    }
}

/// LONG-FEED SEEDS 439, 617, 728 (at 1000 seeds; I-b "A does not hold the current generation"): A's round adding B and
/// C was due a FLUSH — its public tree's blocks put first — and stalled waiting on them; dropped unmarked (a round
/// stalled on its own write is not run again: that write's landing begins it), it never ran again, for its tail step was
/// never sent and nothing landed. A round stalled on a flush's blocks (or a large operation's file) is marked
/// (`upkeep::woke`). Before: each of these seeds failed (the 1000-seed run of 11-29); after: none.
#[test]
fn long_feed_seeds_where_a_round_stalled_on_its_flush_come_to_rest() {
    let people = People::new();
    let s = scenarios(&people).into_iter().find(|s| s.name == "long-feed").expect("the scenario");
    for seed in [439u64, 617, 728] {
        let (_, _, _, v) = run_scenario_seeds(&people, &s, seed..seed + 1);
        assert!(v.is_empty(), "long-feed seed {seed}: {v:?}");
    }
}

thread_local! {
    /// (The old stale model on this thread — `SIM_STALE_UNMERGED` for one test: a stale answer as picked.)
    static STALE_UNMERGED: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// THE SEEDS OF G2c 3c/3d.8 (the 1000-seed run on d72a7cb, each I-v/I-f at the first rest), each at rest now — and
/// each failing again with its rule's negative control:
/// - join 206, long-feed 900, kick 101: a stale answer merged into the node's copy (`stale_through_node`) — control the
///   old model (`STALE_UNMERGED`). SINCE ONE READ PATH (12-22) the node's copy no longer holds a versioned copy's UPDATE
///   (removed: a copy is a read), which is what that model's stale answer fell below: the control is caught on none of
///   them; 206 is kept as a seed that must come to rest (kick 334 until the run's limit, `door::metered`, moved its schedule: 12-09, its control
///   no longer caught there; then 228, until the list's evidence — `keys_round` "placed but not in now", 12-09 — healed
///   that one too: 101 was the one kick seed of 0..200 the control caught — until G2c 3e seeded kick's files (its salt,
///   sim I-a's salts): that moved its schedule, and the control is caught on NO kick seed of 0..200 (scanned 12-12);
///   101 is kept as a seed that must come to rest, its control asserted on join 206 and long-feed 900);
/// - self-enter 522: an inbox item a held record names, a standing wait — control `versioned::NAMED_LET_GO`. SINCE ONE
///   READ PATH (12-22: the page's follow, which drew from the sim's stream, removed) that control is caught on NO
///   self-enter seed of 0..1000 (scanned 12-22); 522 is kept as a seed that must come to rest, the control asserted by
///   its unit test in `versioned.rs`;
/// - kick+join 749: an operation waiting, a standing wait — control `keys_round::WAITING_LET_GO`. SINCE THE RUN's LIMIT
///   (`door::metered`, 12-09) that control is caught on NO seed scanned: kick+join 0..800, join, self-enter, kick, enter,
///   long-feed, heads-down, re-key, create 0..400 each — the schedule that let a waiting picture go is not reached any
///   more. 749 is kept as a seed that must come to rest; its control is not asserted (OPEN: a seed or a unit shape that
///   reaches it again).
#[test]
fn the_seeds_of_3d8_come_to_rest_and_fail_with_their_rule_off() {
    let people = People::new();
    let all = scenarios(&people);
    let run = |name: &str, seed: u64| -> Vec<String> {
        let s = all.iter().find(|s| s.name == name).expect("the scenario");
        run_scenario_seeds(&people, s, seed..seed + 1).3
    };
    // (long-feed 900: kept as a seed that must come to rest — since 12-20's eligible heads (no node key change for two
    // key changes made after every membership change) its STALE_UNMERGED control is caught on no long-feed seed of
    // 880..1000 (scanned 12-20); the control stays asserted on join 206.)
    let cases: [(&str, u64, fn(bool)); 0] = [];
    let v = run("long-feed", 900);
    assert!(v.is_empty(), "long-feed 900: at rest — {v:?}");
    let v = run("kick+join", 749);
    assert!(v.is_empty(), "kick+join 749: at rest — {v:?}");
    let v = run("kick", 101);
    assert!(v.is_empty(), "kick 101: at rest — {v:?}");
    let v = run("self-enter", 522);
    assert!(v.is_empty(), "self-enter 522: at rest — {v:?}");
    let v = run("join", 206);
    assert!(v.is_empty(), "join 206: at rest — {v:?}");
    for (name, seed, control) in cases {
        let v = run(name, seed);
        assert!(v.is_empty(), "{name} {seed}: at rest — {v:?}");
        control(true);
        let v = run(name, seed);
        control(false);
        assert!(!v.is_empty(), "{name} {seed}: NEGATIVE CONTROL — its rule off, the seed fails again");
    }
}


/// I-q's NEGATIVE CONTROL (`door::NO_METER`, a6d986e's door — every run's output sent as it is): the sim catches a run
/// past freenet's 4 network operations; the same seed under the limit holds none.
#[test]
fn sim_a_run_past_four_network_operations_is_caught() {
    let people = People::new();
    let s = scenarios(&people).into_iter().find(|s| s.name == "join").expect("the scenario");
    let iq = |v: &[String]| v.iter().any(|x| x.contains("I-q"));
    crate::door::NO_METER.with(|f| f.set(true));
    // (Caught already in the world before the run — its settle asserts — or in the seed.)
    let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| run_scenario_seeds(&people, &s, 0..1).3));
    crate::door::NO_METER.with(|f| f.set(false));
    let v: Vec<String> = match r {
        Ok(v) => v,
        Err(e) => vec![e.downcast_ref::<String>().cloned().or_else(|| e.downcast_ref::<&str>().map(|s| s.to_string())).unwrap_or_default()],
    };
    eprintln!("sim I-q control (no limit), join seed 0: {:?}", v.iter().find(|x| x.contains("I-q")).map(|x| x.chars().take(300).collect::<String>()));
    assert!(iq(&v), "control: without the limit a run sends past 4 — {v:?}");
    let (_, _, _, v) = run_scenario_seeds(&people, &s, 0..1);
    assert!(!iq(&v), "under the limit no run sends past 4: {v:?}");
}

/// RECOVERY's SCENARIO (12-09, gate-3 run 3): the kick's shape (B and C added, B put out at step 5), then at rest EVERY
/// account's list loses the space — each node handed it as KNOWN, its page asking. I-r: A (the owner) and C say `listed`
/// (their pages put it back), B never does (the kick stays), and D (never listed) never does. Every other invariant as
/// the run's. NEGATIVE CONTROL (`KNOWN_ALL_LISTED`): a known space judged listed whatever its list says — caught.
/// (`SIM_SEEDS`: its seeds — 40 at most by default.)
#[test]
fn sim_a_lost_list_is_judged_by_each_node_s_whole_picture() {
    let people = People::new();
    let added = |i: usize, at: u64| json!({ "act": "added", "did": people.did(i), "at": at });
    let s = Scenario { lost: true, ..Scenario::of("lost-list", vec![added(1, 10), added(2, 11)], vec![1, 2], vec![(5, json!({ "act": "remove", "did": people.did(1), "at": 20 }))], [false; 4], vec![1]) };
    let t = std::time::Instant::now();
    let (n, steps, checks, v) = run_scenario(&people, &s, seeds().min(40));
    eprintln!("sim lost-list seeds {n}, steps {steps}, invariant checks {checks}, violations {} ({:.1} s){}", v.len(), t.elapsed().as_secs_f64(), v.first().map(|x| format!(" — first: {x}")).unwrap_or_default());
    assert!(v.is_empty(), "{} violation(s): {:?}", v.len(), v.iter().take(5).collect::<Vec<_>>());
    crate::upkeep::keys_round::KNOWN_ALL_LISTED.with(|f| f.set(true));
    let (_, _, _, v) = run_scenario_seeds(&people, &s, 0..1);
    crate::upkeep::keys_round::KNOWN_ALL_LISTED.with(|f| f.set(false));
    eprintln!("sim lost-list control (KNOWN_ALL_LISTED), seed 0: {:?}", v.iter().find(|x| x.contains("I-r")));
    assert!(v.iter().any(|x| x.contains("I-r") && x.contains("node B")), "control: the kicked B judged listed must be caught: {v:?}");
}



/// EVIDENCE FROM THE LIST (live k90 r1 on 5d54195): the kick, A's key operations NEVER PUSHED to C until freenet's heal
/// and C's reads of them answered from its node's stale copy (`kick-unfollowed`). C's whole list puts B out, its tree
/// still places B ("placed but not in now"), the removal A's: that IS evidence of A's step — C reads each feed's next
/// step from its copy, standing, until its tree holds the removal. I-v at the first rest (before freenet's heal): no
/// listed node's tree places a member its own list puts out and the network's tree removed.
/// FAILS BEFORE (`NO_LIST_EVIDENCE` — 5d54195's keys round, which asks nothing on it) WHERE THE REMOVAL IS ANOTHER's
/// (`RemoverOnly`, the turn-taking it was found under: since 12-20 C removes B itself and needs no push): caught at seed
/// 0. CONTROL: the plain kick (every push but the faults' delivered) passes with the rule off too — the lost push is
/// what it rests on.
#[test]
fn sim_a_whole_list_putting_out_a_placed_member_reads_its_removers_step() {
    let people = People::new();
    let all = scenarios(&people);
    let s = all.iter().find(|s| s.name == "kick-unfollowed").expect("the scenario");
    let iv = |v: &[String]| v.iter().any(|x| x.contains("I-v") && x.contains("C's node's tree places B"));
    let (_, _, _, v) = run_scenario_seeds(&people, s, 0..4);
    eprintln!("sim kick-unfollowed seeds 0..4: {} violation(s){}", v.len(), v.first().map(|x| format!(" — first: {x}")).unwrap_or_default());
    assert!(v.is_empty(), "with the rule, C's tree holds the removal at the first rest: {v:?}");
    crate::upkeep::keys_round::NO_LIST_EVIDENCE.with(|f| f.set(true));
    crate::picture::REMOVER_ONLY.with(|f| f.set(true));
    let (_, _, _, before) = run_scenario_seeds(&people, s, 0..1);
    let plain = all.iter().find(|s| s.name == "kick").expect("the kick");
    let (_, _, _, control) = run_scenario_seeds(&people, plain, 0..1);
    crate::picture::REMOVER_ONLY.with(|f| f.set(false));
    crate::upkeep::keys_round::NO_LIST_EVIDENCE.with(|f| f.set(false));
    eprintln!("sim kick-unfollowed, the rule off (5d54195), seed 0: {:?}", before.iter().find(|x| x.contains("I-v")).map(|x| x.chars().take(240).collect::<String>()));
    assert!(iv(&before), "fails before: without the rule C waits on a push that never comes — {before:?}");
    assert!(control.is_empty(), "control: the plain kick, the rule off, seed 0 — {control:?}");
}

/// A REMOVAL WAITS ON NO ONE NODE (12-20, owner: no single holding point): the owner kicks B and its node — B's remover
/// — is away for good; at every rest B is taken out by the other listed node at once — no wait on the act's age or
/// the evidence (`SIM_SEEDS` seeds, capped 40). NEGATIVE CONTROL (`RemoverOnly`, the turn-taking before, its takeover
/// gone): "not removed at quiescence".
#[test]
fn sim_a_removal_whose_remover_is_away_is_made_by_the_others() {
    let people = People::new();
    let all = scenarios(&people);
    let n = seeds().min(40);
    let s = all.iter().find(|s| s.name == "kick-remover-down").expect("the scenario");
    let v = run_scenario_seeds(&people, s, 0..n).3;
    eprintln!("kick-remover-down, {n} seeds: {} violation(s) {:?}", v.len(), v.iter().take(4).collect::<Vec<_>>());
    assert!(v.is_empty(), "kick-remover-down: {v:?}");
    set_control(Control::RemoverOnly);
    let c = run_scenario_seeds(&people, s, 0..4).3;
    set_control(Control::None);
    eprintln!("CONTROL (the remover's turn), 4 seeds: {:?}", c.iter().take(2).collect::<Vec<_>>());
    assert!(c.iter().any(|x| x.contains("I-a") && x.contains("not removed")), "control: with the remover's turn B is never taken out: {c:?}");
}


