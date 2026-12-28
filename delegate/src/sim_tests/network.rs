//! THE SIMULATED NETWORK: its nodes, its faults, its accounts and the space they share.

use super::*;

/// The scheduler's randomness: xorshift64* (no new dependency), seeded per run.
pub(crate) struct Rng(pub(crate) u64);
impl Rng {
    pub(crate) fn new(seed: u64) -> Rng {
        Rng(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1)
    }
    pub(crate) fn next(&mut self) -> u64 {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        self.0.wrapping_mul(0x2545_F491_4F6C_DD1D)
    }
    pub(crate) fn below(&mut self, n: usize) -> usize {
        (self.next() % n.max(1) as u64) as usize
    }
    pub(crate) fn chance(&mut self, pct: u64) -> bool {
        self.next() % 100 < pct
    }
}

/// ONE NODE: an account's device — its identity and delegate (`h`), its member (the device key), what it has asked
/// and not been answered (`outbox`), and what each followed contract last told it.
#[derive(Clone)]
pub(crate) struct Node {
    pub(crate) h: Secrets,
    pub(crate) member: [u8; 32],
    pub(crate) key: SigningKey,
    pub(crate) outbox: Vec<Io>,
    pub(crate) told: BTreeMap<[u8; 32], Vec<u8>>,
    /// What the network has this node SUBSCRIBED to (a GET asking it, answered): freenet notifies a change of each —
    /// whatever the door holds of it (a late answer to an ask the door let go is subscribed too).
    pub(crate) subs: BTreeSet<[u8; 32]>,
    /// PUSHES LOST (the fault "a push to a subscriber is dropped", G2c 3c/3d.6): each contract's state whose push never
    /// reached this node — its freenet's copy stays `told` (what it last was told), and a GET of it is answered FROM THAT
    /// COPY (freenet 0.2.146 `client_events.rs:180-187`: a held contract is answered locally), never again pushed; only a
    /// later change, or this node's own write of it, moves its copy.
    pub(crate) lost: BTreeMap<[u8; 32], Vec<u8>>,
}

/// THE NETWORK's FAULTS of G2c 3c/3d.6, on in a run's steps (never while settling — no new fault then; the losses stay):
/// a push to a subscriber DROPPED 1 in `DROP_IN`; an INBOX put not seen by its owner's node for `INBOX_LATE_S` s. Drawn
/// per (seed, node, contract, state) — the same in every replay of a seed.
#[derive(Clone, Default)]
pub(crate) struct NetFaults {
    pub(crate) on: bool,
    pub(crate) seed: u64,
    /// When each contract last changed (the world's clock).
    pub(crate) changed_at: BTreeMap<[u8; 32], u64>,
    pub(crate) dropped: usize,
    /// FREENET's OWN HEAL (its summary heartbeat, ≥ 300 s): a push lost delivered after all — off through the run and
    /// the first rest (what I-v judges: the nodes alone, from what they hold), on for the second rest.
    pub(crate) heartbeat: bool,
}
const DROP_IN: u64 = 10;
const INBOX_LATE_S: u64 = 300;
pub(crate) fn push_dropped(w: &World, n: usize, id: &[u8; 32], st: &[u8]) -> bool {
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
pub(crate) fn inbox_late(w: &World, n: usize, id: &[u8; 32]) -> bool {
    std::env::var("SIM_NO_INBOX_LATE").is_err() && identity::upkeep_inbox(&w.nodes[n].h) == Some(*id) && w.nf.changed_at.get(id).is_some_and(|at| w.clock < at + INBOX_LATE_S || !w.nf.heartbeat)
}
/// The items of node `n`'s INBOX named by a member (`history_round::ASK_ROW` rows on every account's CARD as node `n`
/// holds it — its door's copy, the tree's blocks the network's): the asks and answers it is owed.
pub(crate) fn inbox_named(w: &World, people: &People, n: usize) -> Vec<[u8; 32]> {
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
pub(crate) fn node_copy(w: &World, n: usize, id: &[u8; 32]) -> Option<Vec<u8>> {
    let node = &w.nodes[n];
    if node.lost.contains_key(id) || inbox_late(w, n, id) {
        return node.told.get(id).cloned();
    }
    w.net.st.get(id).cloned()
}

/// THE WORLD a run starts from (cloned per seed): the network, the nodes, the acts written so far, which pages are open.
#[derive(Clone)]
pub(crate) struct World {
    pub(crate) net: Net,
    pub(crate) nodes: Vec<Node>,
    pub(crate) acts: Vec<(String, serde_json::Value)>,
    /// The operations OLD-BUILD pages wrote (by hash) — the nodes' own are every other.
    pub(crate) page_ops: BTreeSet<[u8; 32]>,
    /// I-h: a page's `EpochWrite` that MOVED its identity's mark (each said), and the page writes asked through
    /// `Decide { why: write }` — `(asked, sealed with a mark)`.
    pub(crate) page_marks_moved: Vec<String>,
    pub(crate) page_writes: (usize, usize),
    pub(crate) pages_open: Vec<bool>,
    /// THE OLD BUILD (G2c 3b's upgrade): which open pages are a v465 tab still reconciling on its own picture (drawn per
    /// seed) — the others are this build's, which decide nothing.
    pub(crate) old_build: Vec<bool>,
    /// I-e: a page of THIS build that changed the network itself (each said).
    pub(crate) stub_wrote: Vec<String>,
    pub(crate) clock: u64,
    pub(crate) writers_in: BTreeSet<usize>,
    /// Nodes NOT RUNNING now (their device off): never woken, notified or answered; their pages closed.
    pub(crate) down: BTreeSet<usize>,
    pub(crate) nf: NetFaults,
    /// PUSHES LOST FOR GOOD until freenet's heal (`Scenario::unfollowed`): `(node, contract)` — every change of that
    /// contract never pushed to that node, its GETs answered from its node's stale copy (a reader not following it).
    pub(crate) unfollowed: Vec<(usize, [u8; 32])>,
    /// A node whose FILES' writes are SLOW to go out (`Scenario::leaves` — live k90: the remover's files round re-keyed
    /// 109–403 s after the kick, its departures seconds after its removal): held back while the run's scheduler has other
    /// work; at rest, sent as any write.
    pub(crate) slow_files: Option<usize>,
    /// G2c 4a: the space's files hold NO SALT yet (`Shape::unsalted`) — an open page about to upload asks its node for the
    /// first (`Decide { why: DECIDE_SALT }`); `salt_asked`: one asked (I-a's salts: at rest, there is one).
    pub(crate) unsalted: bool,
    pub(crate) salt_asked: bool,
    /// …only THIS node's page asks (`Shape::salt_asker`); `None`: any open page.
    pub(crate) salt_asker: Option<usize>,
}

/// The people: A (the space's owner), B, C, D.
pub(crate) struct People(pub(crate) Vec<Person>);
impl People {
    pub(crate) fn new() -> People {
        People((0..4).map(|i| person(0xA1 + i as u8)).collect())
    }
    pub(crate) fn did(&self, i: usize) -> String {
        self.0[i].id()
    }
    pub(crate) fn member(&self, i: usize) -> [u8; 32] {
        self.0[i].bee().id.0.to_bytes()
    }
}

pub(crate) fn dev_key(i: usize) -> SigningKey {
    SigningKey::from_bytes(&[0x40 + i as u8; 32])
}

/// The space's acts as the OWNER's page writes them (its device's acts feed, sealed with the space's first epoch).
pub(crate) fn write_acts(w: &mut World) {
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
pub(crate) fn world(people: &People, acts: &[serde_json::Value], writers: &[usize]) -> World {
    world_shaped(people, acts, writers, Shape::default())
}
/// How a world starts beyond its acts (G2c phase 2): `no_root` — no tree yet (the owner's key operations hold no
/// operation: its creator's node makes the root); `fill` — rows already pending in every device's key operations (a
/// node's next writes go past the flush mark: its public tree's blocks put).
#[derive(Clone, Copy, Default)]
pub(crate) struct Shape {
    pub(crate) no_root: bool,
    pub(crate) fill: usize,
    /// Every card kept in a tree PAST ONE LEVEL (a page keeps writing its card — it flushes as it grows: k87-three on
    /// 81eec94, fy's own card flushed so, its node read "still needs 1 block(s) after 1 fetched" for good).
    pub(crate) deep_cards: bool,
    /// A `files` table with a SALT (n 0, in the owner's feed — its first upload's): the nodes' files re-key rounds
    /// rotate it after each removal (I-a's salts). On in every scenario that puts someone out.
    pub(crate) files: bool,
    /// …its `files` listed with NO SALT in it (G2c 4a): the first salt its nodes' — asked by an open page's upload.
    pub(crate) unsalted: bool,
    /// …asked by THIS person's page alone (sim first-salt seeds 71/131: a member who joined after the tree's first key
    /// change the only one to ask — its node reaches that generation only through its history).
    pub(crate) salt_asker: Option<usize>,
}
pub(crate) fn world_shaped(people: &People, acts: &[serde_json::Value], writers: &[usize], shape: Shape) -> World {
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
pub(crate) fn writer(w: &mut World, people: &People, i: usize) {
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
pub(crate) fn roster(w: &World, people: &People) -> Vec<String> {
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
pub(crate) fn truth(w: &World, people: &People) -> groups::ListCheck {
    groups::ListCheck {
        by_member: (0..4).map(|i| (people.member(i), people.did(i))).collect(),
        leaves: (0..4).map(|i| (people.member(i), people.0[i].bee().leaf_key().to_bytes())).collect(),
        listed: roster(w, people),
        owner: people.did(0),
        acts: w.acts.iter().filter_map(|(k, a)| Some((sha2::Sha256::digest(k.as_bytes()).into(), (a["act"].as_str()? == "added", a["did"].as_str()?.to_string())))).collect(),
        ..groups::ListCheck::default()
    }
}
pub(crate) fn acts_of(w: &World, inn: bool) -> BTreeMap<String, [u8; 32]> {
    w.acts.iter().filter(|(_, a)| (a["act"] == "added") == inn && (a["act"] == "added" || a["act"] == "remove")).filter_map(|(k, a)| Some((a["did"].as_str()?.to_string(), sha2::Sha256::digest(k.as_bytes()).into()))).collect()
}

/// Every key operation in device `i`'s feed of `st` (the network's states, or an earlier view of them).
pub(crate) fn ops_in(st: &BTreeMap<[u8; 32], Vec<u8>>, member: &[u8; 32]) -> Vec<Vec<u8>> {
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
pub(crate) fn all_ops(w: &World, st: &BTreeMap<[u8; 32], Vec<u8>>) -> Vec<(usize, Vec<u8>)> {
    (0..w.nodes.len()).flat_map(|i| ops_in(st, &w.nodes[i].member).into_iter().map(move |o| (i, o))).collect()
}
pub(crate) fn hash_of(op: &[u8]) -> [u8; 32] {
    groups::op_info(op).map(|x| x.0).unwrap_or_default()
}
