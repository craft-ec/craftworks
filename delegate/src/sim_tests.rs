//! G2c THE SIMULATION (`.claude/g2c-plan.md` §3): the REAL node — each account's identity (`identity::serve` provisions
//! it) and its delegate's entry points (`node::wakeup`, `got`, `put`, `updated`, `notified`), real `groups`/`gov`/`data` —
//! over ONE shared test network (`testnet`), driven by a SEEDED SCHEDULER that delivers each pending ask, DELAYS it,
//! DROPS it, or answers a read with an EARLIER state (a stale copy, a late answer), runs wake-ups and notifications, and
//! scripted acts. Each account has one device: its node (a page stub: in Phase 1 the page is the OLD BUILD — a v462
//! page that, while open, writes VALID key operations at random on its own picture: reconciles, enters by itself,
//! rotates). Invariants after every step:
//!
//!   I-a ONE KEY CHANGE PER REMOVAL: the nodes remove a put-out member at most once (exactly once at quiescence unless an
//!       old page did), and build at most one key change on each removal.
//!   I-b A PLACED MEMBER HOLDS EVERY KEY IT NEEDS (at quiescence): one head; every listed account's node holds the
//!       current generation and writes with it; a put-out one holds nothing of it.
//!   I-c NO MARK CLEARED BY A SHORT READ: every `write_epoch(None)` a node made was taken on a whole picture.
//!   I-d NO DECISION ON AN UN-WHOLE PICTURE: every reconcile, removal, retirement and mark a node made was taken on a
//!       whole picture (and by type: `picture::Proof`).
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
use std::collections::{BTreeMap, BTreeSet, HashMap};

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
    told: HashMap<[u8; 32], Vec<u8>>,
    /// What the network has this node SUBSCRIBED to (a GET asking it, answered): freenet notifies a change of each —
    /// whatever the door holds of it (a late answer to an ask the door let go is subscribed too).
    subs: BTreeSet<[u8; 32]>,
}

/// THE WORLD a run starts from (cloned per seed): the network, the nodes, the acts written so far, which pages are open.
#[derive(Clone)]
struct World {
    net: Net,
    nodes: Vec<Node>,
    acts: Vec<(String, serde_json::Value)>,
    /// The operations OLD-BUILD pages wrote (by hash) — the nodes' own are every other.
    page_ops: BTreeSet<[u8; 32]>,
    pages_open: Vec<bool>,
    clock: u64,
    writers_in: BTreeSet<usize>,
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
}

/// THE WORLD BUILT: four accounts, each a node provisioned with its identity, the space in its mandate (owner A), the
/// space's first epoch kept (its acts read); every card naming its member, inbox and device; A's tree's root in A's
/// device's key operations; each device's catalog listing its key operations (a feed there), A's acts.
fn world(people: &People, acts: &[serde_json::Value], writers: &[usize]) -> World {
    let mut net = Net::default();
    let mut nodes = Vec::new();
    for (i, p) in people.0.iter().enumerate() {
        let key = dev_key(i);
        let member = key.verifying_key().to_bytes();
        let mut h = Secrets::default();
        identity::serve(&mut h, Request::Provision { seed: key.to_bytes(), did: p.did, pin: "246810".into(), data: p.data.to_vec() }, [9; 32]);
        assert!(identity::keep_epoch(&mut h, &member, Some(SPACE), 0, &S0));
        let me = p.id();
        let m = Mandate { space: SPACE, name: "Sim".into(), kind: "server".into(), owner: people.did(0), nonce: None, channel: "ch".into(), epoch: 0, state: Vec::new() };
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
        let cred = identity::credential(&p.did, &member, &p.mls_pub, &craftworks_account::owner_seed(&p.entropy).unwrap());
        p.publish_member_with(&mut net, &[cred], true);
        // (Its catalog lists its key operations; the feed is there — a row that is no operation.)
        let cat = table::table_name(&SPACE, "tables");
        let mut c = Feed::new(&key, &cat, &cat, &[(0, S0)]);
        if i == 0 {
            c.put(&table::table_name(&SPACE, "acts"), r#"{"b":1}"#);
        }
        c.put(&table::table_name(&SPACE, "pub-keyops"), r#"{"b":1}"#);
        net.seed_tail(&c.o);
        let name = table::table_name(&SPACE, "pub-keyops");
        let mut k = Feed::new(&key, &name, &name, &[]);
        k.o.public = true;
        if i == 0 {
            let (_, root) = groups::Group::create(&SPACE, p.bee()).unwrap();
            k.put(&hex(sha2::Sha256::digest(&root)), &hex(&root));
        } else {
            k.put("hello", "not an operation");
        }
        net.seed_tail(&k.o);
        nodes.push(Node { h, member, key, outbox: Vec::new(), told: HashMap::new(), subs: BTreeSet::new() });
    }
    let mut w = World { net, nodes, acts: acts.iter().enumerate().map(|(i, a)| (format!("a{i}"), a.clone())).collect(), page_ops: BTreeSet::new(), pages_open: vec![false; 4], clock: NOW_S, writers_in: BTreeSet::new() };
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
    let address = table::sealed_bag_address(&SPACE, "writers");
    let item = table::seal_open_item(&SPACE, &json!({ "w": hex(w.nodes[i].member), "did": people.did(i) }), [i as u8 + 1; 12]);
    w.net.answer(&Io::Put { code: crate::upkeep::Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, &item)]) });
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
fn ops_in(st: &HashMap<[u8; 32], Vec<u8>>, member: &[u8; 32]) -> Vec<Vec<u8>> {
    let name = table::table_name(&SPACE, "pub-keyops");
    let mut o = data::Open::new(TAIL, member, &name);
    o.public = true;
    let Some(s) = st.get(&o.id_bytes()) else { return Vec::new() };
    o.absorb(s);
    let Ok(data::Step::Ready(rows)) = o.opened() else { return Vec::new() };
    rows.iter()
        .filter_map(|(_, env)| craftworks_feed::open(env).and_then(|r| r.value))
        .filter_map(|v| match craftworks_rules::members::keyop_row(std::str::from_utf8(&v).ok()?)? {
            craftworks_rules::members::KeyopRow::Op(o) => Some(o),
            _ => None,
        })
        .collect()
}
fn all_ops(w: &World, st: &HashMap<[u8; 32], Vec<u8>>) -> Vec<(usize, Vec<u8>)> {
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
    for op in new {
        w.page_ops.insert(hash_of(op));
    }
    true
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
    let pending: Vec<usize> = (0..w.nodes.len()).filter(|&i| !w.nodes[i].outbox.is_empty()).collect();
    if r < 10 || pending.is_empty() && r < 70 {
        wake(w, rng.below(w.nodes.len()));
    } else if r < 22 || pending.is_empty() {
        notify(w, rng.below(w.nodes.len()));
    } else if r < 28 {
        let open: Vec<usize> = (0..4).filter(|&i| w.pages_open[i]).collect();
        if !open.is_empty() {
            let i = open[rng.below(open.len())];
            old_page(w, people, rng, i);
        }
    } else {
        let n = pending[rng.below(pending.len())];
        let k = rng.below(w.nodes[n].outbox.len());
        let f = if faults { rng.below(100) } else { 0 };
        if f >= 65 && f < 80 {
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
fn wake(w: &mut World, n: usize) {
    w.clock += 20;
    let node = &mut w.nodes[n];
    let wk = identity::upkeep_wakeups(&node.h) + 1;
    node.h.set_secret(identity::UPKEEP_WAKEUPS, &wk.to_le_bytes());
    identity::upkeep_set_clock(&mut node.h, w.clock);
    let (_, out) = crate::node::wakeup(&mut node.h);
    node.outbox.extend(out);
}
fn notify(w: &mut World, n: usize) {
    let changed: Vec<([u8; 32], Vec<u8>)> = w.net.st.iter().filter(|(id, st)| (w.nodes[n].subs.contains(*id) && std::env::var("SIM_NOTIFY_HELD_ONLY").is_err() || crate::door::held(&w.nodes[n].h, id).is_some()) && w.nodes[n].told.get(*id) != Some(*st)).map(|(id, st)| (*id, st.clone())).collect();
    for (id, st) in changed {
        let node = &mut w.nodes[n];
        node.told.insert(id, st.clone());
        if TRACING.with(|t| t.get()) {
            eprintln!("notified {} at w{}: {}", (b'A' + n as u8) as char, identity::upkeep_wakeups(&node.h), hex(&id[..4]));
        }
        let (_, out) = crate::node::notified(&mut node.h, id, &st);
        node.outbox.extend(out);
    }
}
fn deliver(w: &mut World, n: usize, io: Io, stale: bool, rng: &mut Rng) {
    use crate::upkeep::Reply;
    let reply = match &io {
        Io::Get { id, .. } if stale => {
            let hist = w.net.history.get(id).cloned().unwrap_or_default();
            let st = if hist.len() > 1 { Some(hist[rng.below(hist.len() - 1)].clone()) } else { w.net.st.get(id).cloned() };
            Reply::Got { id: *id, state: st }
        }
        _ => {
            let before: Vec<[u8; 32]> = all_ops(w, &w.net.st).iter().map(|(_, o)| hash_of(o)).collect();
            let r = w.net.answer(&io);
            if TRACING.with(|t| t.get()) && !matches!(io, Io::Get { .. }) {
                let after: Vec<[u8; 32]> = all_ops(w, &w.net.st).iter().map(|(_, o)| hash_of(o)).collect();
                let gone: Vec<String> = before.iter().filter(|h| !after.contains(h)).map(|h| hex(&h[..4])).collect();
                let new: Vec<String> = after.iter().filter(|h| !before.contains(h)).map(|h| hex(&h[..4])).collect();
                if !gone.is_empty() || !new.is_empty() {
                    eprintln!("write by {} at w{}: {:?} new {new:?} GONE {gone:?}", (b'A' + n as u8) as char, identity::upkeep_wakeups(&w.nodes[n].h), r);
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
                node.outbox.extend(out);
            }
        }
        Reply::Put { id, ok } => node.outbox.extend(crate::node::put(&mut node.h, id, ok).1),
        Reply::Updated { id, ok } => node.outbox.extend(crate::node::updated(&mut node.h, id, ok).1),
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
        while let Some(n) = (0..w.nodes.len()).find(|&i| !w.nodes[i].outbox.is_empty()) {
            let io = w.nodes[n].outbox.remove(0);
            deliver(w, n, io, false, &mut rng);
            check_step(w, people, count, removals);
            guard += 1;
            assert!(guard < 20_000, "quiescence ends");
        }
        for n in 0..w.nodes.len() {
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
    if let Some(v) = one_key_change(w, removals, false) {
        count.once("I-a", format!("step {}: I-a — {v}", count.steps));
    }
}
/// I-a: the nodes' removals of each put-out member (at most one; `done`: exactly one unless an old page removed it),
/// and the key changes the nodes built on each removal (at most one).
fn one_key_change(w: &World, removals: &[[u8; 32]], done: bool) -> Option<String> {
    let ops = all_ops(w, &w.net.st);
    let removes: Vec<&Vec<u8>> = ops.iter().map(|(_, o)| o).filter(|o| groups::op_info(o).is_some_and(|x| x.1 == "remove")).collect();
    let node_removes: Vec<&&Vec<u8>> = removes.iter().filter(|o| !w.page_ops.contains(&hash_of(o))).collect();
    if node_removes.len() > removals.len() {
        return Some(format!("{} removal(s) by the nodes for {} put out", node_removes.len(), removals.len()));
    }
    for r in &removes {
        let h = hash_of(r);
        let on: usize = ops.iter().filter(|(_, o)| !w.page_ops.contains(&hash_of(o)) && groups::op_info(o).is_some_and(|x| x.1 == "update" && x.2.contains(&h))).count();
        if on > 1 {
            return Some(format!("{on} key changes by the nodes built on one removal"));
        }
    }
    if done && node_removes.len() + removes.iter().filter(|o| w.page_ops.contains(&hash_of(o))).count().min(removals.len()) < removals.len() {
        return Some(format!("{} put out, {} removal(s) at quiescence", removals.len(), removes.len()));
    }
    None
}
/// I-b at quiescence.
fn holds_its_keys(w: &World, people: &People) -> Option<String> {
    let ops: Vec<Vec<u8>> = all_ops(w, &w.net.st).into_iter().map(|(_, o)| o).collect();
    let check = truth(w, people);
    let mut g = groups::Group::empty(&SPACE, people.0[0].bee());
    let m = g.merge_all(&ops, &check);
    if m.waiting > 0 {
        return Some(format!("{} operation(s) still waiting at quiescence: {:?}", m.waiting, m.waits));
    }
    let Some((n, _)) = g.writable(&check) else { return Some(format!("no clean single head at quiescence ({} member(s), current {:?})", g.members().len(), g.current_now().is_some())) };
    let list = roster(w, people);
    for i in 0..4 {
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
}

fn scenarios(people: &People) -> Vec<Scenario> {
    let added = |i: usize, at: u64| json!({ "act": "added", "did": people.did(i), "at": at });
    let removed = |i: usize, at: u64| json!({ "act": "remove", "did": people.did(i), "at": at });
    vec![
        Scenario { name: "join", before: vec![], before_writers: vec![], script: vec![(3, added(1, 10)), (20, added(2, 11))], pages_open: [false; 4], put_out: vec![] },
        Scenario { name: "self-enter", before: vec![], before_writers: vec![], script: vec![(3, added(2, 10))], pages_open: [false, false, true, false], put_out: vec![] },
        Scenario { name: "kick", before: vec![added(1, 10), added(2, 11)], before_writers: vec![1, 2], script: vec![(5, removed(1, 20))], pages_open: [false; 4], put_out: vec![1] },
        Scenario { name: "kick+join", before: vec![added(1, 10), added(2, 11)], before_writers: vec![1, 2], script: vec![(5, removed(1, 20)), (5, added(3, 21))], pages_open: [false; 4], put_out: vec![1] },
        Scenario { name: "re-key", before: vec![added(1, 10), added(2, 11)], before_writers: vec![1, 2], script: vec![(30, removed(2, 20))], pages_open: [true, true, false, false], put_out: vec![2] },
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

thread_local! {
    /// (The seed being traced: its writes said as they land — `SIM_TRACE`.)
    static TRACING: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
const SEEDS: u64 = 200;
const STEPS: usize = 120;

/// One scenario over `seeds`: (seeds run, steps, checks, violations — each with its seed).
fn run_scenario(people: &People, s: &Scenario, seeds: u64) -> (u64, usize, usize, Vec<String>) {
    // (The world before the run, settled once — every seed starts from it.)
    let mut base = world(people, &s.before, &s.before_writers);
    let mut c0 = Count::default();
    settle(&mut base, people, &mut c0, &[]);
    assert!(c0.violations.is_empty(), "{}: the world before the run is sound: {:?}", s.name, c0.violations);
    if !s.before.is_empty() {
        assert_eq!(holds_its_keys(&base, people), None, "{}: before the run, every listed member holds its keys", s.name);
    }
    let removals: Vec<[u8; 32]> = s.put_out.iter().map(|&i| people.member(i)).collect();
    let (mut steps, mut checks, mut violations) = (0, 0, Vec::new());
    for seed in seed_range(seeds) {
        let mut w = base.clone();
        w.pages_open = s.pages_open.to_vec();
        let mut rng = Rng::new(seed + 1);
        let mut count = Count::default();
        TRACING.with(|t| t.set(std::env::var("SIM_TRACE").ok().as_deref() == Some(&format!("{}:{seed}", s.name))));
        for step in 0..STEPS {
            count.steps = step;
            for (at, a) in &s.script {
                if *at == step {
                    let i = (0..4).find(|&i| a["did"] == people.did(i)).unwrap();
                    w.acts.push((format!("a{}", w.acts.len()), a.clone()));
                    write_acts(&mut w);
                    if a["act"] == "added" {
                        writer(&mut w, people, i);
                    }
                }
            }
            act(&mut w, people, &mut rng, true);
            check_step(&w, people, &mut count, &removals);
        }
        // (Pages closed: the nodes alone bring it to rest.)
        w.pages_open = vec![false; 4];
        settle(&mut w, people, &mut count, &removals);
        count.checks += 1;
        if let Some(v) = one_key_change(&w, &removals, true) {
            count.violations.push(format!("quiescence: I-a — {v}"));
        }
        count.checks += 1;
        if let Some(v) = holds_its_keys(&w, people) {
            count.violations.push(format!("quiescence: I-b — {v}"));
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
        // (The negative control stops at its first catch: one seed that decides on a short picture is the finding.)
        if crate::picture::SHORT_DECIDES.with(|f| f.get()) && violations.iter().any(|x: &String| !x.contains("I-b")) {
            return (seed + 1, steps, checks, violations);
        }
    }
    (seeds, steps, checks, violations)
}


// ---- THE ACCOUNT's TREE: a device removed (the node's account round, `account_round`) ----

/// THE ACCOUNT SCENARIO: the account's tree on its node (A's device, B's added — `account_tests::world`), B REMOVED at a
/// step (its key log moved on, A credentialed again on the new key, B not: B is off the devices list), every read under
/// the same scheduler. I-a: the node takes B out once, one key change on it; I-b: at rest the tree places A alone, one
/// head, and the node writes with its current generation; I-c, I-d as the spaces'.
fn run_account(seeds: u64) -> (u64, usize, usize, Vec<String>) {
    let mut base = crate::account_tests::world(true);
    let node = Node { h: std::mem::take(&mut base.h), member: base.member, key: SigningKey::from_bytes(&[0x31; 32]), outbox: Vec::new(), told: HashMap::new(), subs: BTreeSet::new() };
    let mut net = std::mem::take(&mut base.net);
    for (id, st) in net.st.clone() {
        net.history.insert(id, vec![st]);
    }
    net.keep_history = true;
    let mut w = World { net, nodes: vec![node], acts: Vec::new(), page_ops: BTreeSet::new(), pages_open: vec![false], clock: NOW_S, writers_in: BTreeSet::new() };
    // (B added before the run: settled.)
    let mut c0 = Count::default();
    account_settle(&mut w, &base, &mut c0);
    let (a, b) = (base.a.id.0.to_bytes(), base.b.id.0.to_bytes());
    assert!(account_tree(&w, &base, &[a, b]).1.contains(&b), "before the run: B placed");
    let (mut steps, mut checks, mut violations) = (0, 0, Vec::new());
    for seed in seed_range(seeds) {
        let mut w = w.clone();
        let mut rng = Rng::new(seed + 1);
        let mut count = Count::default();
        let mut removed = false;
        for step in 0..STEPS {
            count.steps = step;
            if step == 5 {
                remove_b(&mut w, &base);
                removed = true;
            }
            account_act(&mut w, &mut rng);
            account_check(&w, &base, &mut count, removed);
        }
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
        if placed != vec![a] || !heads || gen.is_none() || mark != gen {
            count.violations.push(format!("quiescence: I-b — placed {} member(s), one head {heads}, current {gen:?}, marked {mark:?}", placed.len()));
        }
        steps += STEPS;
        checks += count.checks;
        violations.extend(count.violations.into_iter().map(|v| format!("seed {seed}: {v}")));
        // (The negative control stops at its first catch: one seed that decides on a short picture is the finding.)
        if crate::picture::SHORT_DECIDES.with(|f| f.get()) && violations.iter().any(|x: &String| !x.contains("I-b")) {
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
    creds.extend(before);
    w.net.set(crate::account_tests::devices_id(base), craftworks_devices_contract::encode(&creds));
}
fn ops_of_channel(w: &World, base: &crate::account_tests::World) -> Vec<Vec<u8>> {
    let data_pub = SigningKey::from_bytes(&base.data).verifying_key().to_bytes();
    let name = crate::account_round::channel_name(&base.did);
    let mut o = data::Open::new(TAIL, &data_pub, &name);
    o.set_table_key(identity::table_key(&base.data, &name, 0));
    o.absorb(&w.net.st[&o.id_bytes()]);
    let Ok(data::Step::Ready(rows)) = o.opened() else { return Vec::new() };
    rows.into_iter().filter(|(k, _)| k.starts_with(b"o/")).filter_map(|(_, v)| identity::unhex(std::str::from_utf8(&v).ok()?)).collect()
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
        while !w.nodes[0].outbox.is_empty() {
            let io = w.nodes[0].outbox.remove(0);
            deliver(w, 0, io, false, &mut rng);
            account_check(w, base, count, true);
        }
        notify(w, 0);
        wake(w, 0);
        if w.net.st == before {
            quiet += 1;
            if quiet == 8 {
                return;
            }
        } else {
            quiet = 0;
        }
    }
    count.violations.push("quiescence never reached".into());
}

/// The seeds a run covers: `0..seeds`, or the one `SIM_SEED` names (a traced seed alone).
fn seed_range(seeds: u64) -> std::ops::Range<u64> {
    match std::env::var("SIM_SEED").ok().and_then(|s| s.parse::<u64>().ok()) {
        Some(s) => s..s + 1,
        None => 0..seeds,
    }
}
fn seeds() -> u64 {
    std::env::var("SIM_SEEDS").ok().and_then(|s| s.parse().ok()).unwrap_or(SEEDS)
}

/// One scenario's result: (name, seeds, steps, checks, violations, seconds).
type Ran = (String, u64, usize, usize, Vec<String>, f64);
/// EVERY SCENARIO RUN, each on its own thread (the tests' records — `decide::DECIDED`, `picture::JUDGED` — are per
/// thread). `short_decides`: the negative control's switch on.
fn run_all(short_decides: bool, only: Option<&str>) -> Vec<Ran> {
    let people = People::new();
    let scen = scenarios(&people);
    let n = seeds();
    std::thread::scope(|sc| {
        let mut hs = Vec::new();
        for s in scen.iter().filter(|s| only.is_none_or(|o| o == s.name)) {
            let people = &people;
            hs.push(sc.spawn(move || {
                crate::picture::SHORT_DECIDES.with(|f| f.set(short_decides));
                let t = std::time::Instant::now();
                let (a, b, c, d) = run_scenario(people, s, n);
                (s.name.to_string(), a, b, c, d, t.elapsed().as_secs_f64())
            }));
        }
        if only.is_none_or(|o| o == "device-out") {
            hs.push(sc.spawn(move || {
                crate::picture::SHORT_DECIDES.with(|f| f.set(short_decides));
                let t = std::time::Instant::now();
                let (a, b, c, d) = run_account(n);
                ("device-out".to_string(), a, b, c, d, t.elapsed().as_secs_f64())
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
    for (name, n, steps, checks, v, secs) in run_all(false, std::env::var("SIM_ONLY").ok().as_deref()) {
        eprintln!("sim {name:<11} seeds {n}, steps {steps}, invariant checks {checks}, violations {} ({secs:.1} s)", v.len());
        for x in v.iter().take(8) {
            eprintln!("    {x}");
        }
        failed.extend(v.iter().map(|x| format!("{name}: {x}")));
    }
    eprintln!("sim: all scenarios in {:.1} s", t.elapsed().as_secs_f64());
    assert!(failed.is_empty(), "{} violation(s), first: {:?}", failed.len(), failed.iter().take(5).collect::<Vec<_>>());
}

/// THE NEGATIVE CONTROL: the deleted rules back (`picture::SHORT_DECIDES` — a picture short only of an unread named
/// account or by a state behind one read before judged WHOLE): the simulation catches it within the seeds, the seed
/// printed.
#[test]
fn sim_negative_control_a_short_picture_deciding_is_caught() {
    let mut caught = Vec::new();
    for (name, n, _, _, v, _) in run_all(true, std::env::var("SIM_ONLY").ok().as_deref()) {
        // (Only a violation of a DECISION invariant counts: the deleted rules decide on short pictures — I-a, I-c, I-d.)
        let v: Vec<String> = v.into_iter().filter(|x| !x.contains("I-b")).collect();
        eprintln!("sim negative control {name:<11} seeds {n}: decision violations {}{}", v.len(), v.first().map(|x| format!(" — first: {x}")).unwrap_or_default());
        caught.extend(v);
    }
    assert!(!caught.is_empty(), "the rules restored: the simulation must catch a decision on a short picture");
}

// ---- THE FINDINGS' FOCUSED TESTS (each seed's mechanism, offline: failed before its fix, passes after, its control) ----

fn codes() -> table::Codes<'static> {
    table::Codes { tail: TAIL, bag_hash: contract_keys::code_hash(BAG), sealed_hash: contract_keys::code_hash(SEALED), block_hash: contract_keys::code_hash(BLOCK), idlog_hash: contract_keys::code_hash(IDLOG), devices_hash: contract_keys::code_hash(DEVICES) }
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
    settle(&mut w, &people, &mut count, &[]);
    let by_nodes = all_ops(&w, &w.net.st).iter().filter(|(_, o)| !before.contains(&hash_of(o)) && !w.page_ops.contains(&hash_of(o)) && groups::op_info(o).is_some_and(|x| x.1 == "update")).count();
    (by_nodes, holds_its_keys(&w, &people))
}

/// SELF-ENTER SEEDS 5, 24 (I-b: "no clean single head at rest"): two key changes made at once (two pages) left two
/// heads; EVERY placed member's node resolved them on its own whole picture — at once, so two key changes on the same
/// heads made two heads again, 50 in a row, until a feed's flush stopped the storm at two heads. A key change alone is
/// made by the LOWEST placed member's node (`decide::due`, the account tree's rule). CONTROL: one page's key change —
/// one head, no node key change.
#[test]
fn concurrent_heads_are_resolved_by_one_node_once() {
    assert_eq!(heads_resolved(false), (0, None), "control: one key change, one head — the nodes make none");
    assert_eq!(heads_resolved(true), (1, None), "two heads: one node's key change resolves them, one head at rest");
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
        w.nodes[0].outbox.extend(out);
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
