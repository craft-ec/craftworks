//! THE COST GATE (FOUNDATION §3 R7 — an idle account costs nothing; a change costs only what it touches). 11-04: change-
//! only rounds were in (v454), yet every SIDE path still fell back to "mark everything" — an unread contract, a history
//! ask, a door due, a clean tree's re-key, the inbox opened every wake-up — and fx/fy's duty budget was spent by
//! accounts nothing had happened to. No test drove the whole delegate. This one does: a node holding MANY accounts
//! (N members, 3 BeeKEM spaces each), its state as after it ran, driven through `node::*` — the very functions freenet's
//! messages call (`lib.rs`) — every write counted by key.
//!   (1) IDLE: K wake-ups with nothing changed write NOTHING and run no round.
//!   (2) ONE CHANGE of each kind writes a bounded amount, the same at N = 10 and N = 20 — only for what it touched.

use super::*;
use crate::node;
use craftworks_identity::Answer;
use std::collections::{BTreeMap, BTreeSet};

/// The host, every write COUNTED by its key — and each RUN's CHARGED writes as the node makes them (`lib.rs` `flush`,
/// `commit::flush` on a store of its own: a run's changes committed in one write, the journal; its oldest entries
/// written out past its bound; the trace after): a run is one call freenet makes (`node::*`), ended by `end_run`.
#[derive(Default)]
struct Counting {
    m: Secrets,
    writes: Vec<Vec<u8>>,
    /// This run's keys written, each with what the store held before it.
    run: BTreeMap<Vec<u8>, Option<Vec<u8>>>,
    /// Each ended run's charged writes.
    runs: Vec<usize>,
    /// …of them, the journal's entries written out (`commit`: what earlier runs changed, paid now).
    out: Vec<usize>,
    /// Each ended run's keys CHANGED (what it would write key by key, the flush before 12-10).
    changed: Vec<usize>,
    /// Every charged write's key, in order.
    charged: Vec<Vec<u8>>,
    /// The node's store as `commit` keeps it, and its journal.
    kept: Secrets,
    journal: crate::commit::Journal,
    /// Each ended run's `(µs from the run before's end, charged writes)` (`cost_gate_the_heaviest_runs`).
    timed: Vec<(u128, usize)>,
    since: Option<std::time::Instant>,
}
impl Host for Counting {
    fn get_secret(&self, key: &[u8]) -> Option<Vec<u8>> {
        self.m.get_secret(key)
    }
    fn set_secret(&mut self, key: &[u8], value: &[u8]) -> bool {
        self.writes.push(key.to_vec());
        if !self.run.contains_key(key) {
            let old = self.m.get_secret(key);
            self.run.insert(key.to_vec(), old);
        }
        self.m.set_secret(key, value)
    }
    fn run_writes(&self) -> usize {
        self.run.len()
    }
}
impl Counting {
    /// A run ended: its charged writes (each key once, an unchanged one not at all).
    fn end_run(&mut self) -> usize {
        let run = std::mem::take(&mut self.run);
        self.changed.push(run.iter().filter(|(k, old)| self.m.get_secret(k) != **old).count());
        let writes: BTreeMap<Vec<u8>, Vec<u8>> = run.keys().map(|k| (k.clone(), self.m.get_secret(k).unwrap_or_default())).collect();
        struct Rec<'a>(&'a mut Secrets, Vec<Vec<u8>>);
        impl crate::commit::Store for Rec<'_> {
            fn stored(&self, key: &[u8]) -> Option<Vec<u8>> {
                self.0.get_secret(key)
            }
            fn keep(&mut self, key: &[u8], value: &[u8]) {
                self.1.push(key.to_vec());
                self.0.set_secret(key, value);
            }
        }
        let mut rec = Rec(&mut self.kept, Vec::new());
        crate::commit::flush(&mut rec, &mut self.journal, writes, false, true);
        let kept = rec.1;
        // (What `commit` keeps reads as what the rounds wrote.)
        for k in run.keys() {
            assert_eq!(crate::commit::view(&self.kept, &self.journal, k), self.m.get_secret(k), "the journal over the store reads {} wrong", name(k));
        }
        self.runs.push(kept.len());
        self.out.push(kept.iter().filter(|k| !crate::commit::is_journal(k)).count());
        let now = std::time::Instant::now();
        self.timed.push((self.since.map_or(0, |t| now.duration_since(t).as_micros()), kept.len()));
        self.since = Some(now);
        self.charged.extend(kept);
        self.runs[self.runs.len() - 1]
    }
}
/// A key's NAME: its text up to where the ids begin.
fn name(k: &[u8]) -> String {
    let end = k.iter().position(|b| !b.is_ascii_graphic()).unwrap_or(k.len());
    let t = String::from_utf8_lossy(&k[..end]).to_string();
    match t.rfind('/') {
        Some(i) if end < k.len() => t[..=i].to_string(),
        _ => t,
    }
}

/// A writer's feed of a table of `space` (the page's: sealed with the table's key and the epochs').
struct SFeed {
    key: SigningKey,
    o: data::Open,
}
impl SFeed {
    fn new(key: &SigningKey, space: &[u8; 32], table: &str, label: &str, epochs: &[(u64, [u8; 32])]) -> SFeed {
        let mut o = data::Open::new(TAIL, &key.verifying_key().to_bytes(), label);
        o.set_table_key(identity::space_table_key(space, table));
        for (e, s) in epochs {
            o.epoch_key(*e, Some(identity::epoch_table_key(s, table)), true);
        }
        SFeed { key: key.clone(), o }
    }
    fn put(&mut self, k: &str, v: &str) {
        let id = (self.key.verifying_key().to_bytes(), self.o.writer.seq() + 1);
        let env = craftworks_feed::envelope(id, None, Some(v.as_bytes()));
        let (seq, h) = self.o.prepare_row(k.as_bytes(), &env).unwrap();
        let p = craftec_register_contract::wire::Params::parse(&self.o.params).unwrap();
        self.o.commit(self.key.sign(&p.signed_message(false, seq, &h)).to_bytes()).unwrap();
    }
}
fn sblinded(space: &[u8; 32], n: &str) -> String {
    let t = table::table_name(space, n);
    identity::blind_name(&identity::space_table_key(space, &t), &t)
}

/// One account on the node: its member, its person, and its spaces (each: its catalog and key-operation feeds, its
/// tree as its owner holds it).
#[allow(dead_code)]
struct Acct {
    member: [u8; 32],
    p: Person,
    spaces: Vec<Sp>,
}
#[allow(dead_code)]
struct Sp {
    id: [u8; 32],
    cat: SFeed,
    acts: SFeed,
    keyops: SFeed,
    tree: groups::Group,
}

/// THE NODE and its network: `n` accounts, 3 spaces each, every page away.
struct Gate {
    h: Counting,
    net: Net,
    subs: BTreeSet<[u8; 32]>,
    seen: BTreeMap<[u8; 32], Vec<u8>>,
    accts: Vec<Acct>,
    /// Every GET answered NOT THERE, in order (each a 60–75 s not-found parking the delegate on a real node).
    not_there: Vec<[u8; 32]>,
    /// Reads the PAGE made for the delegate (`first_reads`): the page's own, parking nothing.
    page_read: usize,
    /// (THE NEGATIVE CONTROL of the burst gate: the inbox read on every one of its notifications — the rule before 11-26.)
    inbox_on_notify: bool,
    /// Every GET that reached the NETWORK, with the wake-up count it went out at.
    sent: Vec<([u8; 32], u64)>,
    /// What started the calls now being driven (a wake-up, the page's word, a page's request, a push): each network
    /// read the delegate sends is counted under it (`ops`).
    origin: &'static str,
    /// Every network READ the delegate sent (a GET, with its SUBSCRIBE or not): where from, and whether a page of this
    /// node was open — on a live node each is a park while it is out (freenet 0.2.146 `MAX_NETWORK_CONTRACT_OPS_PER_PARK`).
    ops: Vec<NetOp>,
    /// GROUND TRUTH, not the delegate's judgement: a page of this node is open now (its requests flowing) — set by the
    /// shape driving it. `door::page_open` is what the delegate BELIEVES; a park with this set queues the page's requests.
    page_on: bool,
    /// Each RUN's network operations that can park the delegate on freenet 0.2.146 (a GET of a contract, a SUBSCRIBE —
    /// `contract.rs` parks both on a local miss, at most `MAX_NETWORK_CONTRACT_OPS_PER_PARK`, 4, the rest refused):
    /// `(what started it, page_on, ops)` — one entry per node call that sent any.
    run_ops: Vec<(&'static str, bool, usize)>,
    /// Each RUN's network operations as freenet 0.2.146 counts them against its limit of 4 a run (a GET 1, its SUBSCRIBE
    /// 1 more, an UPDATE 1 — its self-heal GET when the store lacks it; a PUT 0): `(what started it, ops)`.
    run_all: Vec<(&'static str, usize)>,
    /// Each SUBSCRIBE answered as freenet answers it: its own run (`node::subscribed`), after its GET's.
    sub_runs: bool,
    /// LATE READS: a GET of one of these goes out and is not answered (`held_late`) until the test lets it in
    /// (`late_answer`) — its answer then a run of its own, between wake-ups.
    late: BTreeSet<[u8; 32]>,
    held_late: Vec<Io>,
}
thread_local! {
    /// Every write the node sent in a cost gate (how many, their bytes) on this thread.
    static WRITE_BYTES: std::cell::Cell<(usize, usize)> = const { std::cell::Cell::new((0, 0)) };
}
/// One network read the delegate sent.
#[derive(Debug, Clone)]
#[allow(dead_code)]
struct NetOp {
    id: [u8; 32],
    subscribe: bool,
    wake: u64,
    origin: &'static str,
    page_open: bool,
    /// A page of this node truly open then (`Gate::page_on`).
    page_on: bool,
    /// A bag a write held back waits on (`door::hold_first`).
    held_back_bag: bool,
    there: bool,
}

fn space_id(i: usize, k: usize) -> [u8; 32] {
    let mut s = [0xA0 + k as u8; 32];
    s[0] = i as u8;
    s[1] = 0x5C;
    s
}

impl Gate {
    fn new(n: usize) -> Gate {
        Gate::with(n, 3)
    }
    /// `n` accounts, `per` spaces each.
    fn with(n: usize, per: usize) -> Gate {
        Gate::shaped(n, per, false)
    }
    /// …`low`: each space's catalog lists its `files` and `keys-history` too (rows and a history tail: LOW to follow —
    /// `door::Worth`) and its `pub-acts`, each feed there.
    fn shaped(n: usize, per: usize, low: bool) -> Gate {
        let mut h = Counting::default();
        for (k, v) in [(identity::UPKEEP_TAIL, TAIL), (identity::UPKEEP_BAG, BAG), (identity::UPKEEP_SEALED, SEALED), (identity::UPKEEP_PIECE, PIECE)] {
            h.set_secret(k, v);
        }
        h.set_secret(identity::UPKEEP_BLOCK, &contract_keys::code_hash(BLOCK));
        h.set_secret(identity::UPKEEP_DEVICES, &contract_keys::code_hash(DEVICES));
        h.set_secret(identity::UPKEEP_IDLOG, &contract_keys::code_hash(IDLOG));
        let mut net = Net::default();
        let mut accts = Vec::new();
        for i in 0..n {
            let seed = [0x40 + i as u8; 32];
            let p = person(0x80 + i as u8);
            identity::serve(&mut h, Request::Provision { seed, did: p.did, pin: format!("{:06}", 135_790 + i), data: p.data.to_vec() }, [i as u8 + 1; 32]);
            let member = SigningKey::from_bytes(&seed).verifying_key().to_bytes();
            let cred = identity::credential(&p.did, &member, &p.mls_pub, &craftworks_account::owner_seed(&p.entropy).unwrap());
            p.publish_member(&mut net, &[cred]);
            // THE ACCOUNT's TREE kept here too (`account_round`): this device's member (its seed: the one its card's
            // credential names), and the account's channel as its pages wrote it (the root, its signed leaf). Its card
            // carries NO `devices` mark and no devices contract was made: the round reads its devices from the card.
            let dev_seed = identity::space_member_seed(&p.data);
            h.set_secret(&[b"identity_device/".as_slice(), &member[..]].concat(), &dev_seed);
            assert_eq!(identity::upkeep_device_seed(&h, &member), Some(dev_seed), "this device's member kept");
            let bee = groups::Account::of(&dev_seed);
            let (_, root) = groups::Group::create(&p.did, bee.clone()).unwrap();
            let chn = crate::account_round::channel_name(&p.did);
            let mut ch = data::Open::new(TAIL, &SigningKey::from_bytes(&p.data).verifying_key().to_bytes(), &chn);
            ch.set_table_key(identity::table_key(&identity::upkeep_names(&h, &member).unwrap_or(p.data), &chn, 0));
            let (l, s) = bee.signed_leaf();
            let rows = vec![
                (format!("o/{}", craftworks_rules::members::keyop_key(&root)).into_bytes(), hex(&root).into_bytes()),
                (format!("d/{}", hex(&bee.id.0.to_bytes())).into_bytes(), json!({ "leaf": hex(&l), "sig": hex(&s) }).to_string().into_bytes()),
            ];
            let (cs, chh) = ch.prepare_rows(&rows).unwrap();
            let cp = craftec_register_contract::wire::Params::parse(&ch.params).unwrap();
            ch.commit(SigningKey::from_bytes(&p.data).sign(&cp.signed_message(false, cs, &chh)).to_bytes()).unwrap();
            net.seed_tail(&ch);
            let me_key = SigningKey::from_bytes(&seed);
            let mut spaces = Vec::new();
            let mut mandates = Vec::new();
            for k in 0..per {
                let sp = space_id(i, k);
                let s0 = blake3::derive_key("cost gate epoch", &sp);
                assert!(identity::keep_epoch(&mut h, &member, Some(sp), 0, &s0));
                mandates.push(Mandate { space: sp, name: format!("space {i}.{k}"), kind: "server".into(), owner: p.id(), nonce: None, channel: "ch".into(), epoch: 0, state: Vec::new(), group: None });
                let catn = table::table_name(&sp, "tables");
                let mut cat = SFeed::new(&me_key, &sp, &catn, &catn, &[(0, s0)]);
                cat.put(&table::table_name(&sp, "acts"), r#"{"b":1}"#);
                cat.put(&table::table_name(&sp, "pub-keyops"), r#"{"b":1}"#);
                if low {
                    for t in ["files", "keys-history"] {
                        cat.put(&table::table_name(&sp, t), r#"{"b":1}"#);
                        let mut f = SFeed::new(&me_key, &sp, &table::table_name(&sp, t), &sblinded(&sp, t), &[(0, s0)]);
                        f.put("note", "{}");
                        net.seed_tail(&f.o);
                    }
                    // (…and its public acts: a decision input too.)
                    let pn = table::table_name(&sp, "pub-acts");
                    cat.put(&pn, r#"{"b":1}"#);
                    let mut pa = SFeed::new(&me_key, &sp, &pn, &pn, &[]);
                    pa.o.public = true;
                    pa.put("note", "{}");
                    net.seed_tail(&pa.o);
                }
                net.seed_tail(&cat.o);
                let mut acts = SFeed::new(&me_key, &sp, &table::table_name(&sp, "acts"), &sblinded(&sp, "acts"), &[(0, s0)]);
                acts.put("a0", &json!({ "act": "named", "did": p.id(), "at": 1 }).to_string());
                net.seed_tail(&acts.o);
                let (tree, first) = groups::Group::create(&sp, p.bee()).unwrap();
                let kn = table::table_name(&sp, "pub-keyops");
                let mut keyops = SFeed::new(&me_key, &sp, &kn, &kn, &[]);
                keyops.o.public = true;
                keyops.put(&hex(&sha2_of(&first)), &hex(&first));
                net.seed_tail(&keyops.o);
                let address = table::sealed_bag_address(&sp, "writers");
                let item = table::seal_open_item(&sp, &json!({ "w": hex(&member) }), [1; 12]);
                net.st.insert(id(BAG, &address), craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, &item)]));
                spaces.push(Sp { id: sp, cat, acts, keyops, tree });
            }
            identity::upkeep_set_mandate(&mut h, &member, &p.id(), &mandates);
            identity::upkeep_set_tick(&mut h, &member);
            accts.push(Acct { member, p, spaces });
        }
        // THE INBOX the node follows: the first account's (as a page hands it over).
        let mine = identity::inbox_address(&accts[0].p.did);
        let inbox = upkeep::id_of(&contract_keys::code_hash(BAG), &mine);
        net.st.insert(inbox, craftworks_bag_contract::encode(&mine, &[]));
        h.set_secret(identity::UPKEEP_INBOX, &inbox);
        h.set_secret(identity::UPKEEP_WAKEUPS, &30u64.to_le_bytes());
        identity::upkeep_stir(&mut h, &[7; 32]);
        identity::upkeep_set_clock(&mut h, NOW / 1000);
        let seen = net.st.clone();
        // (The world's making is no run: what it wrote is the store the node starts from, no journal.)
        h.kept = h.m.clone();
        h.run.clear();
        Gate { h, net, subs: BTreeSet::new(), seen, accts, not_there: Vec::new(), page_read: 0, inbox_on_notify: false, sent: Vec::new(), origin: "setup", ops: Vec::new(), page_on: false, run_ops: Vec::new(), run_all: Vec::new(), sub_runs: false, late: BTreeSet::new(), held_late: Vec::new() }
    }

    /// The network answers what went out; each answer comes back through its entry point, until nothing is out.
    /// One node call's output: its network operations that can park (each GET 1, its SUBSCRIBE 1 more), recorded.
    fn ran(&mut self, out: &[Io]) {
        let n: usize = out.iter().map(|x| if let Io::Get { subscribe, .. } = x { 1 + usize::from(*subscribe) } else { 0 }).sum();
        if n > 0 {
            self.run_ops.push((self.origin, self.page_on, n));
        }
        let all: usize = out.iter().map(|x| match x {
            Io::Get { subscribe, .. } => 1 + usize::from(*subscribe),
            Io::Update { .. } => 1,
            Io::Put { .. } => 0,
        }).sum();
        self.run_all.push((self.origin, all));
    }
    fn drive(&mut self, mut out: Vec<Io>) {
        self.ran(&out);
        let mut n = 0;
        while !out.is_empty() {
            n += 1;
            assert!(n < 20_000, "the calls end");
            let io = out.remove(0);
            match &io {
                Io::Put { params, state, .. } => WRITE_BYTES.with(|c| c.set((c.get().0 + 1, c.get().1 + params.len() + state.len()))),
                Io::Update { delta, .. } => WRITE_BYTES.with(|c| c.set((c.get().0 + 1, c.get().1 + delta.len()))),
                Io::Get { .. } => {}
            }
            if let Io::Get { id, subscribe } = &io {
                self.sent.push((*id, identity::upkeep_wakeups(&self.h.m)));
                self.ops.push(NetOp { id: *id, subscribe: *subscribe, wake: identity::upkeep_wakeups(&self.h.m), origin: self.origin, page_open: crate::door::page_open(&self.h.m), page_on: self.page_on, held_back_bag: crate::door::held_back_bags(&self.h.m).contains(id), there: self.net.st.contains_key(id) });
            }
            if matches!(&io, Io::Get { id, .. } if self.late.contains(id)) {
                self.held_late.push(io);
                self.h.end_run();
                continue;
            }
            if let Io::Get { id, subscribe: true } = &io {
                self.subs.insert(*id);
                if self.sub_runs {
                    let o = node::subscribed(&mut self.h, *id, true);
                    self.h.end_run();
                    self.ran(&o);
                    out.extend(o);
                } else {
                    crate::door::subscribed(&mut self.h, id, true);
                }
            }
            match self.net.answer(&io) {
                Reply::Got { id, state } => {
                    if state.is_none() {
                        self.not_there.push(id);
                    }
                    if let Some((_, _, o)) = node::got(&mut self.h, id, state) {
                        self.ran(&o);
                        out.extend(o);
                    }
                }
                Reply::Put { id, ok } => {
                    let o = node::put(&mut self.h, id, ok).1;
                    self.ran(&o);
                    out.extend(o)
                }
                Reply::Updated { id, ok } => {
                    let o = node::updated(&mut self.h, id, ok).1;
                    self.ran(&o);
                    out.extend(o)
                }
            }
            self.h.end_run();
        }
    }
    /// A LATE READ answered now (`late`): its answer's run, and every call it drives.
    fn late_answer(&mut self, id: &[u8; 32]) {
        self.late.remove(id);
        let (now, still): (Vec<Io>, Vec<Io>) = std::mem::take(&mut self.held_late).into_iter().partition(|x| matches!(x, Io::Get { id: g, .. } if g == id));
        self.held_late = still;
        self.origin = "late";
        self.drive(now);
    }
    /// What changed on the network since: NOTIFIED (freenet's push — a subscribed contract only).
    fn notify(&mut self) {
        let changed: Vec<([u8; 32], Vec<u8>)> = self.net.st.iter().filter(|(id, st)| self.subs.contains(*id) && self.seen.get(*id) != Some(*st)).map(|(id, st)| (*id, st.clone())).collect();
        for (id, st) in changed {
            let (_, out) = if self.inbox_on_notify && identity::upkeep_inbox(&self.h) == Some(id) {
                crate::door::notified(&mut self.h, &id, &st);
                let io = node::answered(&mut self.h, id, Some(st.clone()));
                let out = node::pump(&mut self.h, io);
                ((), crate::door::metered(&mut self.h, out))
            } else {
                ((), node::notified(&mut self.h, id, &st).1)
            };
            self.h.end_run();
            self.origin = "push";
            self.drive(out);
        }
        self.seen = self.net.st.clone();
    }
    /// A WAKE-UP (the minute's), its calls driven to their end.
    fn wake(&mut self) {
        let w = 1 + u64::from_le_bytes(self.h.get_secret(identity::UPKEEP_WAKEUPS).unwrap().try_into().unwrap());
        self.h.m.set_secret(identity::UPKEEP_WAKEUPS, &(w - 1).to_le_bytes());
        identity::upkeep_set_clock(&mut self.h.m, NOW / 1000 + 60 * w);
        let (_, out) = node::wakeup(&mut self.h);
        self.h.end_run();
        self.origin = "wake-up";
        self.drive(out);
        self.seen = self.net.st.clone();
    }
    /// …a wake-up with the duty ledger at `bal` µs as it begins (the live balance at that wake-up).
    fn wake_at(&mut self, bal: i64) {
        let w = 1 + u64::from_le_bytes(self.h.get_secret(identity::UPKEEP_WAKEUPS).unwrap().try_into().unwrap());
        self.h.m.set_secret(identity::UPKEEP_WAKEUPS, &(w - 1).to_le_bytes());
        identity::upkeep_set_clock(&mut self.h.m, NOW / 1000 + 60 * w);
        crate::duty::set_balance_for_tests(&mut self.h.m, bal);
        let (_, out) = node::wakeup(&mut self.h);
        self.h.end_run();
        self.origin = "wake-up";
        self.drive(out);
        self.seen = self.net.st.clone();
    }
    /// Lived in: wake-ups until one writes nothing but its own count, nothing left to read, its reads' budget refilled
    /// (at most 240 — a fresh node's first reads go a part a wake-up within the duty budget, `door::issue`: its first
    /// pass over every account takes tens of wake-ups).
    fn settle(&mut self) {
        for _ in 0..240 {
            self.h.writes.clear();
            self.wake();
            if self.h.writes.iter().all(|k| k == identity::UPKEEP_WAKEUPS) && crate::door::wanted_count(&self.h.m) == 0 && crate::door::reads_shadow(&self.h.m) >= crate::duty::BURST_US - 1_000_000 {
                return;
            }
        }
        let t = identity::upkeep_trace_lines(&self.h.m);
        panic!("the node never settled: last wake-up wrote {:?}\ntrace tail:\n{}", by_name(&self.h.writes), t[t.len().saturating_sub(14)..].join("\n"));
    }
    /// Run `f` (a change, notified), then wake-ups until it settles: every write it caused, by name.
    fn event(&mut self, f: impl FnOnce(&mut Gate)) -> BTreeMap<String, usize> {
        self.h.writes.clear();
        f(self);
        self.notify();
        let mut all = std::mem::take(&mut self.h.writes);
        for _ in 0..12 {
            self.wake();
            let w = std::mem::take(&mut self.h.writes);
            let quiet = w.iter().all(|k| k == identity::UPKEEP_WAKEUPS);
            all.extend(w);
            if quiet {
                break;
            }
        }
        all.retain(|k| k != identity::UPKEEP_WAKEUPS);
        by_name(&all)
    }
    /// READ ONLY WHAT IS LISTED (the owner, 11-04): a GET answered NOT THERE is a read of a computed address for
    /// something maybe never made — allowed only for a contract a listing the node read names, and then DECIDED ABSENT
    /// under that listing (`upkeep::absent_of`: not asked again until it moves). The ones that are not (short hex).
    fn unlisted(&self) -> Vec<String> {
        // (Kept per space — a catalog's, the bag's, the open list's tails — and per ACCOUNT, under its DID: its devices
        // contract, listed by its card's `devices` mark.)
        let scopes: Vec<[u8; 32]> = self.accts.iter().flat_map(|a| a.spaces.iter().map(|s| s.id).chain([a.p.did])).collect();
        let mut un: Vec<String> = self.not_there.iter().filter(|id| !scopes.iter().any(|s| upkeep::absent_of(&self.h.m, s).iter().any(|(x, _)| x == *id))).map(|id| hex(&id[..6])).collect();
        un.sort();
        un.dedup();
        un
    }
    fn passes(&self) -> Vec<String> {
        identity::upkeep_trace_lines(&self.h.m).into_iter().filter(|l| l.contains(" pass: ") || l.contains("decided files-read")).collect()
    }
}
fn by_name(ws: &[Vec<u8>]) -> BTreeMap<String, usize> {
    let mut m = BTreeMap::new();
    for k in ws {
        *m.entry(name(k)).or_default() += 1;
    }
    m
}
fn total(m: &BTreeMap<String, usize>) -> usize {
    m.values().sum()
}

/// What each kind of change costs on a node of `n` accounts: `(kind, writes)`; and the idle wake-ups' writes.
fn costs(n: usize) -> (BTreeMap<String, usize>, Vec<(&'static str, BTreeMap<String, usize>)>) {
    let mut g = Gate::new(n);
    g.settle();
    // (Lived in: every account's every space ran here — its inputs kept, its files read.)
    let unrun: Vec<String> = g.accts.iter().enumerate().flat_map(|(i, a)| a.spaces.iter().enumerate().filter(|(_, s)| upkeep::inputs_of(&g.h.m, &a.member, &s.id).is_empty()).map(move |(k, _)| format!("{i}.{k}")).collect::<Vec<_>>()).collect();
    assert!(unrun.is_empty(), "spaces whose round never ran after settling: {unrun:?}");
    // (…and every account's TREE round: its devices read from its card, unmarked — never a devices contract asked.)
    let untreed: Vec<usize> = g.accts.iter().enumerate().filter(|(_, a)| identity::account_writing_epoch(&g.h.m, &a.member).is_none()).map(|(i, _)| i).collect();
    assert!(untreed.is_empty(), "accounts whose tree round never kept a generation: {untreed:?}");
    // (1) IDLE: K wake-ups, nothing changed.
    g.h.writes.clear();
    let before = g.passes().len();
    for _ in 0..5 {
        g.wake();
    }
    let mut idle = std::mem::take(&mut g.h.writes);
    idle.retain(|k| k != identity::UPKEEP_WAKEUPS);
    let idle = by_name(&idle);
    assert_eq!(g.passes().len(), before, "idle: no round ran");
    let mut out = Vec::new();
    // (2) ONE CHANGE of each kind.
    // A space's INPUT changed: an act added in account 3's second space.
    out.push(("input", g.event(|g| {
        let did = g.accts[3].p.id();
        g.accts[3].spaces[1].acts.put("a1", &json!({ "act": "named", "did": did, "at": 2 }).to_string());
        g.net.seed_tail(&g.accts[3].spaces[1].acts.o);
    })));
    // A HISTORY ASK in the inbox (the first account's first space, from a newcomer).
    out.push(("history ask", g.event(|g| {
        let a = &g.accts[0];
        let mine = identity::inbox_address(&a.p.did);
        let asker = person(0x7E);
        let v = json!({ "kind": "history-ask", "space": hex(&a.spaces[0].id), "from": asker.id(), "below": 5, "at": 1 }).to_string();
        let item = craftworks_bag_contract::grind(&mine, &identity::seal_to(&identity::inbox_public(&a.p.data), v.as_bytes(), [0x7E; 32]));
        let inbox = upkeep::id_of(&contract_keys::code_hash(BAG), &mine);
        let mut items = craftworks_bag_contract::read(&mine, &g.net.st[&inbox]).unwrap_or_default();
        items.push(item);
        g.net.st.insert(inbox, craftworks_bag_contract::encode(&mine, &items));
    })));
    // A NEW INBOX ITEM that is no ask (a note).
    out.push(("inbox item", g.event(|g| {
        let a = &g.accts[0];
        let mine = identity::inbox_address(&a.p.did);
        let v = json!({ "kind": "note", "text": "hello" }).to_string();
        let item = craftworks_bag_contract::grind(&mine, &identity::seal_to(&identity::inbox_public(&a.p.data), v.as_bytes(), [0x7D; 32]));
        let inbox = upkeep::id_of(&contract_keys::code_hash(BAG), &mine);
        let mut items = craftworks_bag_contract::read(&mine, &g.net.st[&inbox]).unwrap_or_default();
        items.push(item);
        g.net.st.insert(inbox, craftworks_bag_contract::encode(&mine, &items));
    })));
    // A KEY CHANGE on one space's tree (its owner's other device): the tree moves, clean — that space's files re-key.
    out.push(("clean tree", g.event(|g| {
        // (On the tree as it stands — the node's own key change merged: one made on the creator's root alone is concurrent
        // with it, and of two eligible heads the written generation is the deepest — 12-20 `Group::rootless` — so
        // a shallower one moves nothing.)
        let (member, bee) = (g.accts[5].member, g.accts[5].p.bee());
        let saved = g.h.m.get_secret(&[&b"identity_keys/tree/"[..], &member[..], &g.accts[5].spaces[0].id[..]].concat());
        let sp = &mut g.accts[5].spaces[0];
        if let Some(t) = saved.and_then(|b| groups::Group::load(&b, bee).ok()) {
            sp.tree = t;
        }
        let op = sp.tree.rotate_seeded([0x99; 32]).unwrap();
        sp.keyops.put(&hex(&sha2_of(&op)), &hex(&op));
        g.net.seed_tail(&g.accts[5].spaces[0].keyops.o);
    })));
    // A contract NO ROUND READ changes (a new account's, a page's): nothing here reads it.
    out.push(("unread contract", g.event(|g| {
        let x = [0xEE; 32];
        g.subs.insert(x);
        g.net.st.insert(x, b"a contract nobody here reads".to_vec());
    })));
    // A LISTED TABLE NOT THERE: a followed account's third space lists a table nobody made — asked ONCE, decided absent.
    out.push(("listed absent", g.event(|g| {
        // (A FOLLOWED account's — the door subscribes the `FOLLOWED_MAX` most recent members' contracts.)
        let i = (6..g.accts.len()).find(|i| crate::door::follows(&g.h.m, &g.accts[*i].member)).expect("a followed account");
        let sp = &mut g.accts[i].spaces[2];
        let t = table::table_name(&sp.id, "pub-acts");
        sp.cat.put(&t, r#"{"b":1}"#);
        g.net.seed_tail(&g.accts[i].spaces[2].cat.o);
    })));
    // READ ONLY WHAT IS LISTED: no GET of a computed address that nothing read names (settling and every change).
    let un = g.unlisted();
    assert!(un.is_empty(), "{n} accounts: GETs of contracts nothing read lists, answered NOT THERE: {un:?}");
    (idle, out)
}

/// THE GATE: idle costs nothing; each change costs a bound that does not grow with the accounts held.
#[test]
fn cost_gate_idle_is_free_and_a_change_costs_only_what_it_touches() {
    let (idle10, c10) = costs(10);
    let (idle20, c20) = costs(20);
    let mut report = Vec::new();
    for ((k, a), (_, b)) in c10.iter().zip(c20.iter()) {
        report.push(format!("{k}: {} at 10, {} at 20\n    10: {a:?}\n    20: {b:?}", total(a), total(b)));
    }
    eprintln!("COST GATE (writes per event, 10 vs 20 accounts):\n  idle: {} / {}\n  {}", total(&idle10), total(&idle20), report.join("\n  "));
    assert!(idle10.is_empty() && idle20.is_empty(), "idle wake-ups write nothing: {idle10:?} / {idle20:?}");
    // (Each change DID what it is: a round for an input, a key change, an ask; a due asked again; nothing for a contract
    // nobody here reads.)
    for c in [&c10, &c20] {
        let of = |k: &str| c.iter().find(|(n, _)| *n == k).map(|(_, m)| m.clone()).unwrap();
        assert!(of("input").contains_key("identity_upkeep/inputs/"), "an input's round ran: {:?}", of("input"));
        assert!(of("clean tree").contains_key("identity_keys/clean_at/") && of("clean tree").contains_key("identity_upkeep/rekey/inputs/"), "the tree moved and its space's files were read: {:?}", of("clean tree"));
        assert!(of("history ask").contains_key("identity_history/pending2/"), "the ask kept: {:?}", of("history ask"));
        assert!(of("listed absent").contains_key("identity_upkeep/absent/") && !of("listed absent").contains_key("door/gone"), "the listed table not there, decided absent (never on the door's backoff): {:?}", of("listed absent"));
        assert!(of("unread contract").is_empty(), "a contract nobody here reads costs nothing: {:?}", of("unread contract"));
    }
    for ((k, a), (_, b)) in c10.iter().zip(c20.iter()) {
        assert!(total(b) <= total(a) + 2, "{k}: its cost grows with the accounts held: {} at 10, {} at 20\n10: {a:?}\n20: {b:?}", total(a), total(b));
        assert!(total(a) <= 400, "{k}: {} writes for one change: {a:?}", total(a));
    }
}

/// A LISTED CONTRACT NOT THERE COSTS ONE GET PER LISTING STATE (FOUNDATION §2 R5, §3 R7): a catalog lists a table nobody
/// made — asked once, DECIDED ABSENT, and never asked again over the wake-ups that follow (11-05, the owner's node: each
/// asked 6 times on the door's backoff, every ask a 60–75 s not-found parking the delegate — 11 parks in 15 min, 65 page
/// requests refused). CONTROL: its listing changes (the same catalog lists another table, made) — asked again, once.
#[test]
fn a_listed_absent_contract_costs_one_get_per_listing_state() {
    let mut g = Gate::new(2);
    g.settle();
    let list = |g: &mut Gate, row: &str| {
        let from = g.not_there.len();
        g.event(|g| {
            let sp = &mut g.accts[1].spaces[2];
            sp.cat.put(&table::table_name(&sp.id, row), r#"{"b":1}"#);
            g.net.seed_tail(&g.accts[1].spaces[2].cat.o);
        });
        for _ in 0..30 {
            g.wake();
        }
        g.not_there[from..].to_vec()
    };
    let first = list(&mut g, "pub-acts");
    assert_eq!(first.len(), 1, "listed, not there: asked ONCE over the event and 30 wake-ups after: {} asks", first.len());
    // CONTROL: the listing moves — the absent one asked again, once.
    let sp = g.accts[1].spaces[2].id;
    let t = table::table_name(&sp, "pub-board");
    let mut board = SFeed::new(&SigningKey::from_bytes(&[0x41; 32]), &sp, &t, &t, &[]);
    board.o.public = true;
    board.put("b0", "x");
    g.net.seed_tail(&board.o);
    let again = list(&mut g, "pub-board");
    assert_eq!(again, first, "its listing changed: asked again, exactly once");
    assert!(g.unlisted().is_empty(), "every NOT THERE was listed, and decided absent: {:?}", g.unlisted());
}

/// THE ACCOUNT's DEVICES CONTRACT IS READ ONLY WHERE ITS CARD's `devices` MARK LISTS IT (FOUNDATION §2 "NO READ IN
/// CASE", `account::devices_step`): settled, no account's devices contract was asked (every card here is unmarked — on
/// 4abc5ed's round each was asked at every run, a NOT THERE that `unlisted` names). Then one account's card MARKS it, the
/// contract not there: asked ONCE, decided absent under that card's state, never again over 30 wake-ups. CONTROL: the
/// card changes again (still marked) — asked again, once.
#[test]
fn cost_gate_the_accounts_devices_are_read_only_where_its_card_marks_them() {
    let mut g = Gate::new(3);
    g.settle();
    let dev = |g: &Gate, i: usize| upkeep::id_of(&contract_keys::code_hash(DEVICES), &craftworks_devices_contract::params(&g.accts[i].p.did, &contract_keys::code_hash(IDLOG)));
    let asks = |g: &Gate, from: usize, i: usize| g.not_there[from..].iter().filter(|x| **x == dev(g, i)).count();
    assert_eq!((0..3).map(|i| asks(&g, 0, i)).sum::<usize>(), 0, "unmarked cards: no devices contract asked for");
    assert!(g.unlisted().is_empty(), "every NOT THERE listed: {:?}", g.unlisted());
    let mark = |g: &mut Gate, extra: &str| {
        let from = g.not_there.len();
        let extra = extra.to_string();
        g.event(move |g| {
            let a = &g.accts[1];
            let key = SigningKey::from_bytes(&a.p.data);
            let mut o = data::Open::new(TAIL, &key.verifying_key().to_bytes(), "card");
            o.public = true;
            let cred = identity::credential(&a.p.did, &a.member, &a.p.mls_pub, &craftworks_account::owner_seed(&a.p.entropy).unwrap());
            // (Its MEMBER on it, as its node writes it once it reads the card without one — G2c 3c/3d.4: without it, the
            // node's own write moves the card and the devices contract is rightly asked again under the new state.)
            let member = crate::account_tests::member_value(&a.p.did, &a.p.data).into_bytes();
            let rows = vec![(b"nodes".to_vec(), serde_json::to_vec(&[hex(&cred)]).unwrap()), (b"devices".to_vec(), b"1".to_vec()), (b"handle".to_vec(), extra.into_bytes()), (b"beekem".to_vec(), member)];
            let (seq, hh) = o.prepare_rows(&rows).unwrap();
            let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
            o.commit(key.sign(&p.signed_message(false, seq, &hh)).to_bytes()).unwrap();
            g.net.seed_tail(&o);
        });
        for _ in 0..30 {
            g.wake();
        }
        from
    };
    let from = mark(&mut g, "ann");
    assert_eq!(asks(&g, from, 1), 1, "marked, not there: asked ONCE over the event and 30 wake-ups after");
    assert!(upkeep::absent_of(&g.h.m, &g.accts[1].p.did).iter().any(|(x, _)| *x == dev(&g, 1)), "decided absent, under the account");
    let from = mark(&mut g, "bea");
    assert_eq!(asks(&g, from, 1), 1, "control: the card changed — asked again, exactly once");
    assert!(g.unlisted().is_empty(), "every NOT THERE was listed, and decided absent: {:?}", g.unlisted());
}

/// THE PAGE (an account's page open on this node): it hands its mandate over every 30 s — twice a wake-up
/// (`upkeep.js` tick: `upkeepMandate`, `upkeep_set_tick`; like every request of a page it marks the page open,
/// `node::page_asked` → `door::page_here`) — and
/// READS FIRST what its delegate would ask the network for (`first_reads`).
impl Gate {
    fn page_tick(&mut self) {
        for a in &self.accts {
            identity::upkeep_set_tick(&mut self.h, &a.member);
        }
        // (The mandate is a page's request: answered, then `page_asked` — as `lib.rs` runs it.)
        let out = node::page_asked(&mut self.h);
        self.h.end_run();
        self.origin = "a page's request";
        self.drive(out);
        self.first_reads();
    }
    /// The page asks what its delegate waits on it for (`Request::FirstReads`), reads each through its own door (the
    /// node's answer — never the delegate's GET: counted apart, `page_read`), and says it; the delegate goes on with it
    /// (`node::page_said`, as `lib.rs` runs after the answer).
    fn first_reads(&mut self) {
        let app = [1u8; 32];
        let Answer::FirstReads { wanted } = identity::serve(&mut self.h, Request::FirstReads { said: vec![] }, app) else { panic!("the first reads") };
        if wanted.is_empty() {
            return;
        }
        // (Its STATE handed back, as the page's node answered it — or none: not there.)
        let said: Vec<([u8; 32], Option<Vec<u8>>)> = wanted.iter().map(|id| (*id, self.net.st.get(id).cloned())).collect();
        self.page_read += said.len();
        identity::serve(&mut self.h, Request::FirstReads { said }, app);
        let out = node::page_asked(&mut self.h);
        self.origin = "page's word";
        self.drive(out);
    }
}

/// THE FIRST LOGIN AFTER A RELEASE PARKS THE DELEGATE ON NOTHING (FOUNDATION §2 "THE PAGE READS FIRST"). A new identity
/// build starts with no decisions (its secrets are its own), and the account's catalogs list tables nobody made (11-25,
/// the owner's node on v459: ≥15 `pub-` tables; each GET of one a 60–75 s not-found PARKING the delegate, the page's
/// requests queued behind — 4 parks, 15 refused). Here: ONE account, its 3 spaces' catalogs listing 6 never-made tables
/// each (18), its page open — the new build's first wake-ups. COUNTED: the delegate's own network GETs answered NOT
/// THERE (each = one park on the live node). Every listed table must still end DECIDED ABSENT (the rounds ran, nothing
/// deferred for ever). NEGATIVE CONTROL: the page gone, a listing change — the delegate asks the network itself, once.
#[test]
fn cost_gate_a_new_builds_first_wake_ups_with_the_page_open_park_on_nothing() {
    // (16 spaces, each catalog listing its `pub-acts` — the follow round reads it — which nobody made.)
    let never = 16;
    let mut g = Gate::with(1, never);
    for k in 0..never {
        let sp = &mut g.accts[0].spaces[k];
        sp.cat.put(&table::table_name(&sp.id, "pub-acts"), r#"{"b":1}"#);
        g.net.seed_tail(&g.accts[0].spaces[k].cat.o);
    }
    // (The login: its page open from the first wake-up on — until every listed table is decided, 40 wake-ups at most.)
    let all_decided = |g: &Gate| g.accts[0].spaces.iter().all(|s| !upkeep::absent_of(&g.h.m, &s.id).is_empty());
    let mut wakes = 0;
    while wakes < 40 && !all_decided(&g) {
        g.page_tick();
        g.wake();
        g.page_tick();
        wakes += 1;
    }
    let parks = g.not_there.len();
    let decided: Vec<usize> = g.accts[0].spaces.iter().map(|s| upkeep::absent_of(&g.h.m, &s.id).len()).collect();
    eprintln!("FIRST LOGIN OF A NEW BUILD ({never} never-made tables listed): the delegate's GETs answered NOT THERE = {parks}; the page's reads for it = {}; every one decided by wake-up {wakes}; decided absent per space {decided:?}", g.page_read);
    assert_eq!(parks, 0, "the delegate asked the network for {parks} contract(s) nobody made with its page open — each a 60–75 s park");
    assert!(decided.iter().all(|n| *n >= 1), "every listed never-made table DECIDED ABSENT (nothing deferred for ever): {decided:?}");
    let unrun: Vec<usize> = (0..never).filter(|k| upkeep::inputs_of(&g.h.m, &g.accts[0].member, &g.accts[0].spaces[*k].id).is_empty()).collect();
    assert!(unrun.is_empty(), "every space's round ran: {unrun:?}");
    assert!(g.unlisted().is_empty(), "every NOT THERE listed and decided: {:?}", g.unlisted());
    // NEGATIVE CONTROL: the page gone (no tick for wake-ups), a catalog lists one more never-made table — the delegate
    // reads it ITSELF: one GET answered NOT THERE (the counter counts), decided absent, never again.
    for _ in 0..3 {
        g.wake();
    }
    let from = g.not_there.len();
    g.event(|g| {
        let sp = &mut g.accts[0].spaces[1];
        sp.cat.put(&table::table_name(&sp.id, "pub-acts"), r#"{"b":2}"#);
        g.net.seed_tail(&g.accts[0].spaces[1].cat.o);
    });
    for _ in 0..10 {
        g.wake();
    }
    let control = g.not_there.len() - from;
    eprintln!("NEGATIVE CONTROL (page gone, one more listed never-made table): the delegate's GETs answered NOT THERE = {control}");
    assert_eq!(control, 1, "page gone: the delegate reads the new listing's absent table itself, once");
}
/// WHAT A WAKE-UP's DOOR LETS GO IS SENT AT THAT WAKE-UP (FOUNDATION §3 R7 "ONE ISSUE A CALL"). 11-26, v460 on fz
/// (k87-three) and fx (k68-erase): a login enlisted a session, its page closed within the minute, and its rounds' FIRST
/// reads waited on a page that never said; at the next wake-up `door::woke` let them go to the network ALREADY ISSUED
/// (marked asked), and the wake-up's pump issued them again — "asked: its answer is on its way" — so none went out.
/// Lost after `STUCK` wake-ups: the account's inbox read 4 wake-ups late (C's history asks answered at 04:37:19, asked
/// from 04:33:46), its account round "reading 3 contract(s)" for good (the new data key never adopted). Here: ONE
/// account, its page open at the login and gone before it says. Every read that waited on it must reach the network at
/// the wake-up the page is gone, and every round must have run by the wake-up after. CONTROL: while the page is open,
/// none of them reaches the network (the scenario does exercise the wait).
#[test]
fn cost_gate_first_reads_left_by_a_closed_page_go_out_at_its_wake_up() {
    let mut g = Gate::with(1, 3);
    let login = identity::upkeep_wakeups(&g.h.m);
    // (The login's page ticked at `login`; no tick after — it closed.)
    let m = g.accts[0].member;
    identity::upkeep_set_tick(&mut g.h, &m);
    crate::door::page_here(&mut g.h);
    g.wake();
    let waited = identity::upkeep_first_reads(&g.h.m);
    assert!(!waited.is_empty(), "the scenario: the login's first reads wait on its page");
    assert!(g.sent.iter().all(|(id, _)| !waited.contains(id)), "control: with the page open none of them reached the network");
    let mut woke = 1;
    while crate::door::page_open(&g.h.m) {
        g.wake();
        woke += 1;
    }
    let gone = identity::upkeep_wakeups(&g.h.m);
    g.wake();
    let late: Vec<(String, Option<u64>)> = waited
        .iter()
        .map(|id| (hex(&id[..4]), g.sent.iter().find(|(x, _)| x == id).map(|(_, w)| *w)))
        .filter(|(_, w)| *w != Some(gone))
        .collect();
    eprintln!("FIRST READS LEFT BY A CLOSED PAGE: {} waited on it (login at wake-up {login}, page gone at {gone}, after {woke}); not sent at {gone} (id, sent at): {late:?}", waited.len());
    assert!(late.is_empty(), "the first reads let go at the wake-up the page was gone did not reach the network then: {late:?}");
    let a = &g.accts[0];
    let unrun: Vec<usize> = (0..a.spaces.len()).filter(|k| upkeep::inputs_of(&g.h.m, &a.member, &a.spaces[*k].id).is_empty()).collect();
    assert!(unrun.is_empty(), "spaces whose round had not run by the wake-up after the page was gone: {unrun:?}");
    assert!(identity::account_writing_epoch(&g.h.m, &a.member).is_some(), "the account's tree round had not run by the wake-up after the page was gone");
}

/// THE DUTY BUDGET's REFILL in charged writes a minute (FOUNDATION §3 R7: freenet 0.2.146 refills a delegate 10 ms a
/// second — 600 ms a minute — and a secret write costs ~6–12 ms; at 10 ms each, 60).
const REFILL_WRITES: usize = 60;
/// What a wake-up that answers a burst may charge, whatever the burst — its inbox read, its answers (at most
/// `history_round::ANSWERS_A_WAKEUP`, each a PUT through the door: ~5 writes), one round for a new asker not on the
/// list: under the refill.
const BURST_WAKEUP_WRITES: usize = REFILL_WRITES;

/// One burst's measure, minute by minute (a minute: the notifications that came in it, then its wake-up and every
/// answer that drove).
#[derive(Debug)]
struct Burst {
    /// Each notification run's charged writes.
    notified: Vec<usize>,
    /// …of each, its own commit (the journal's entries it wrote out apart: earlier runs' changes).
    notified_own: Vec<usize>,
    /// …and the keys each CHANGED.
    notified_keys: Vec<usize>,
    /// Each minute's notification runs' charged writes, together.
    notified_minute: Vec<usize>,
    /// Each minute's wake-up's charged writes (the wake-up run and every run it drove).
    woke: Vec<usize>,
    /// Inbox items opened, in all.
    opened: usize,
    /// Asks sent, in all.
    asked: usize,
    /// The wake-up by which every listed asker had its first answer.
    all_answered: Option<usize>,
    /// The asks pending at the end: `(asker, bound, at)`.
    left: Vec<(String, u64, u64)>,
    /// The first minute's charged writes, by key.
    first: BTreeMap<String, usize>,
}

/// A BURST OF HISTORY ASKS (11-25, fx, k68-erase: A's node read 9 asks at once — newcomer C's, a removed member's, each
/// re-asked with a new `at` on the asker's backoff — then freenet skipped its wake-ups, the budget spent, and C's ask
/// was never answered). `listed` askers on the space's list and D, who is not; `asks` asks in ONE minute, ONE INBOX
/// CHANGE EACH (each a notification), the askers in turn; then 6 minutes in which every asker asks again (none sees an
/// answer: the worst case of the asker's backoff), and 2 quiet ones.
fn history_burst(asks: usize, listed: usize, inbox_on_notify: bool) -> Burst {
    let mut g = Gate::new(10);
    g.inbox_on_notify = inbox_on_notify;
    let askers: Vec<Person> = (0..listed).map(|i| person(0x60 + i as u8)).collect();
    let d = person(0x7D);
    let sp = g.accts[0].spaces[0].id;
    // THE LISTED ASKERS ADDED to account 0's first space, each one's card (its inbox key) published and its inbox made
    // by it.
    g.event(|g| {
        for (i, c) in askers.iter().enumerate() {
            c.publish(&mut g.net, &[]);
            let to = identity::inbox_address(&c.did);
            g.net.st.insert(id(BAG, &to), craftworks_bag_contract::encode(&to, &[]));
            let did = c.id();
            g.accts[0].spaces[0].acts.put(&format!("add{i}"), &json!({ "act": "added", "did": did, "at": 2 + i }).to_string());
        }
        g.net.seed_tail(&g.accts[0].spaces[0].acts.o);
    });
    g.settle();
    let m0 = g.accts[0].member;
    let roster = upkeep::roster_kept(&g.h.m, &m0, &sp);
    assert!(askers.iter().all(|c| roster.contains(&c.id())), "every asker on the space's list as the node keeps it: {roster:?}");
    let mine = identity::inbox_address(&g.accts[0].p.did);
    let inbox = upkeep::id_of(&contract_keys::code_hash(BAG), &mine);
    let owner_data = g.accts[0].p.data;
    let mut at = 0u64;
    let mut ask = |g: &mut Gate, p: &Person| {
        at += 1;
        let v = json!({ "kind": "history-ask", "space": hex(&sp), "from": p.id(), "below": 5, "at": at }).to_string();
        let item = craftworks_bag_contract::grind(&mine, &identity::seal_to(&identity::inbox_public(&owner_data), v.as_bytes(), blake3::derive_key("ask", &at.to_le_bytes())));
        let mut items = craftworks_bag_contract::read(&mine, &g.net.st[&inbox]).unwrap_or_default();
        items.push(item);
        g.net.st.insert(inbox, craftworks_bag_contract::encode(&mine, &items));
        let r0 = g.h.runs.len();
        g.notify();
        g.h.runs[r0..].to_vec()
    };
    let answered = |g: &Gate| askers.iter().all(|c| !g.net.bag_items(identity::inbox_address(&c.did)).is_empty());
    let opened = |g: &Gate| identity::upkeep_trace_lines(&g.h.m).iter().filter(|l| l.contains("inbox item")).count();
    let o0 = opened(&g);
    let mut b = Burst { notified_keys: Vec::new(), notified_own: Vec::new(), notified: Vec::new(), notified_minute: Vec::new(), woke: Vec::new(), opened: 0, asked: 0, all_answered: None, left: Vec::new(), first: BTreeMap::new() };
    let everyone: Vec<&Person> = askers.iter().chain([&d]).collect();
    for minute in 0..9 {
        let c0 = g.h.charged.len();
        let n = match minute {
            0 => asks,
            1..=6 => everyone.len(),
            _ => 0,
        };
        b.notified_minute.push(0);
        for i in 0..n {
            let r0 = g.h.runs.len();
            let runs = ask(&mut g, everyone[i % everyone.len()]);
            b.notified_own.extend((r0..g.h.runs.len()).map(|r| g.h.runs[r] - g.h.out[r]));
            b.notified_keys.extend(g.h.changed[r0..].iter().copied());
            *b.notified_minute.last_mut().unwrap() += runs.iter().sum::<usize>();
            b.notified.extend(runs);
            b.asked += 1;
        }
        let r0 = g.h.runs.len();
        g.wake();
        b.woke.push(g.h.runs[r0..].iter().sum());
        if minute == 0 {
            b.first = by_name(&g.h.charged[c0..]);
        }
        if b.all_answered.is_none() && answered(&g) {
            b.all_answered = Some(minute + 1);
        }
    }
    b.opened = opened(&g) - o0;
    assert!(identity::upkeep_trace_lines(&g.h.m).len() < identity::TRACE_CAP, "the trace never wrapped (the opened count is whole)");
    let pending: Vec<(String, String, u64, u64)> = g.h.m.get_secret(&[b"identity_history/pending2/".as_slice(), &m0[..]].concat()).and_then(|v| bincode::deserialize(&v).ok()).unwrap_or_default();
    b.left = pending.into_iter().map(|(_, f, below, at)| (f, below, at)).collect();
    b
}

/// THE GATE ON A BURST OF HISTORY ASKS: whatever arrives at once — 9 or 30 asks, 6 listed askers (more than a
/// wake-up answers) and one not listed, every one asking again each minute — a notification costs one commit (the
/// door's copy and its charge in the duty ledger), a wake-up a bound that does not grow with the burst, every minute after the burst stays under the
/// budget's refill and so does the whole run on average; each inbox item is opened once; every listed asker is
/// answered by the 2nd wake-up, and at the end only the unlisted asker's ask is pending — once. NEGATIVE CONTROL: the
/// inbox read on every notification (the rule before) — the gate fires.
#[test]
fn cost_gate_a_burst_of_history_asks_stays_under_the_refill() {
    let mut woke_first = Vec::new();
    for n in [9, 30] {
        let b = history_burst(n, 6, false);
        let minutes: Vec<usize> = b.woke.clone();
        eprintln!("HISTORY BURST of {n} (6 listed askers + 1 not): notification runs' charged writes {:?} (sum {}); wake-ups' {:?}; opened {} of {} asks; every listed asker answered by wake-up {:?}; left {:?}\n  the burst's minute by key: {:?}", b.notified, b.notified.iter().sum::<usize>(), minutes, b.opened, b.asked, b.all_answered, b.left, b.first);
        assert!(b.notified_own.iter().all(|w| *w <= 1), "{n} asks: a notification charged more than its one commit: {:?}", b.notified_own);
        // (…the door's copy, and its charge in the duty ledger — `duty::ran`: a notification is charged in that one commit.)
        assert!(b.notified_keys.iter().all(|w| *w <= 2), "{n} asks: a notification changed more than the door's copy and its charge: {:?}", b.notified_keys);
        assert!(b.notified.iter().all(|w| *w <= 1 + crate::commit::OUT_A_RUN), "{n} asks: a notification charged more than its copy and the journal's bounded write-out: {:?}", b.notified);
        assert!(b.woke.iter().all(|w| *w <= BURST_WAKEUP_WRITES), "{n} asks: a wake-up charged past {BURST_WAKEUP_WRITES}: {:?}", b.woke);
        let per_minute: Vec<usize> = (1..b.woke.len()).map(|i| b.woke[i] + b.notified_minute[i]).collect();
        assert!(per_minute.iter().all(|w| *w <= REFILL_WRITES), "{n} asks: a minute after the burst past the refill ({REFILL_WRITES}): {per_minute:?}");
        let all = b.notified.iter().sum::<usize>() + b.woke.iter().sum::<usize>();
        assert!(all <= REFILL_WRITES * b.woke.len(), "{n} asks: {all} charged writes over {} minutes — past the refill on average", b.woke.len());
        assert_eq!(b.opened, b.asked, "{n} asks: each inbox item opened once");
        assert!(b.all_answered.is_some_and(|w| w <= 2), "{n} asks: a listed asker not answered by the 2nd wake-up: {:?}", b.all_answered);
        assert!(b.left.len() == 1 && b.left[0].0 == person(0x7D).id(), "{n} asks: only D's ask left pending, once: {:?}", b.left);
        woke_first.push(b.woke[0]);
    }
    assert!(woke_first[1] <= woke_first[0] + 2, "the burst's wake-up grows with the burst: {woke_first:?}");
    // NEGATIVE CONTROL: the inbox read on every notification — each charges its read, its trace, its pending list.
    let b = history_burst(9, 6, true);
    eprintln!("CONTROL (inbox read on every notification): notification runs' keys changed {:?}", b.notified_keys);
    assert!(b.notified_keys.iter().any(|w| *w > 2), "control: reading the inbox on every notification must fire the gate: {:?}", b.notified_keys);
}

impl Gate {
    /// A PAGE's REQUEST that is not the mandate (a status ask — any of the ~100 a minute a page makes: sign, keys,
    /// epochs), and what the delegate does after every answer to a page (`lib.rs` `ApplicationMessage`: `page_asked`).
    fn page_request(&mut self) {
        let app = [1u8; 32];
        identity::serve(&mut self.h, Request::UpkeepStatus, app);
        let out = node::page_asked(&mut self.h);
        self.h.end_run();
        self.origin = "a page's request";
        self.drive(out);
    }
    /// A PAGE's REQUEST that asks the follower to run now (`Request::FollowNow`), and what the delegate does after
    /// every answer to a page (`lib.rs` `ApplicationMessage`: the page's word taken, then the round now).
    fn follow_now(&mut self) {
        let app = [1u8; 32];
        let now = identity::upkeep_now(&self.h).unwrap_or(0);
        identity::serve(&mut self.h, Request::FollowNow { now }, app);
        let out = node::page_asked(&mut self.h);
        self.h.end_run();
        self.origin = "a page's request (follow now)";
        self.drive(out);
    }
    /// A PAGE ASKS ITS NODE TO DECIDE a space (`Request::Decide`, G2c phase 2 — run in its request, `node::page_asked`),
    /// as about to write; then what its delegate waits on it for answered at once (`upkeep.js`'s rule from phase 3a).
    fn decide(&mut self, space: [u8; 32]) {
        let app = [1u8; 32];
        identity::serve(&mut self.h, Request::Decide { space: Some(space), stir: [0x5D; 32], why: identity::DECIDE_WRITE }, app);
        let out = node::page_asked(&mut self.h);
        self.h.end_run();
        self.origin = "a page's request (decide)";
        self.drive(out);
        self.first_reads();
    }
}
thread_local! {
    /// The owner's shape with its page asking its node to DECIDE each space every minute (G2c phase 2).
    static DECIDES: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// THE OWNER's SHAPE as measured 11-27 on their node (v460, freenet 0.2.146): a new identity build's first login, ONE
/// account, its page open throughout — 4 spaces whose catalogs list tables nobody made, a newcomer's history ask in the
/// inbox (its answer a write into a bag this node does not hold: held back, `door::hold_first`), the page's journal
/// flushing (~1 UPDATE every 0.75 s into its day's table), a follow-now request every few minutes, a listing that moves
/// mid-way. `open`: the minutes the page is open (from the first). What every network read the delegate sent is
/// recorded in `g.ops`.
fn owner_shape(minutes: usize, open: usize) -> (Gate, Person) {
    owner_shape_mandate_every(minutes, open, 1)
}
/// The same shape, the page's MANDATE handed over only every `every` minutes while its other requests keep flowing —
/// as a first login's `upkeep.js` tick does: the mandate is one step of a tick that never overlaps itself
/// (`if (running) return`), after the inbox, the card and the blog, each a read that can take a 60 s not-found — so
/// one tick can run for minutes while the page asks its delegate ~100 times a minute (11-28, the owner's node on v461:
/// 79–141 requests a minute executed).
fn owner_shape_mandate_every(minutes: usize, open: usize, every: usize) -> (Gate, Person) {
    let spaces = 4;
    let mut g = Gate::with(1, spaces);
    for k in 0..spaces {
        let sp = &mut g.accts[0].spaces[k];
        for t in ["pub-acts", "pub-board"] {
            sp.cat.put(&table::table_name(&sp.id, t), r#"{"b":1}"#);
        }
        g.net.seed_tail(&g.accts[0].spaces[k].cat.o);
    }
    // THE NEWCOMER C on space 0's list (its card and its inbox made by it), its history ask in the owner's inbox.
    let c = person(0x6A);
    c.publish(&mut g.net, &[]);
    let to = identity::inbox_address(&c.did);
    g.net.st.insert(id(BAG, &to), craftworks_bag_contract::encode(&to, &[]));
    let did = c.id();
    g.accts[0].spaces[0].acts.put("addC", &json!({ "act": "added", "did": did, "at": 2 }).to_string());
    g.net.seed_tail(&g.accts[0].spaces[0].acts.o);
    let sp0 = g.accts[0].spaces[0].id;
    let mine = identity::inbox_address(&g.accts[0].p.did);
    let inbox = upkeep::id_of(&contract_keys::code_hash(BAG), &mine);
    let v = json!({ "kind": "history-ask", "space": hex(&sp0), "from": c.id(), "below": 5, "at": 1 }).to_string();
    let item = craftworks_bag_contract::grind(&mine, &identity::seal_to(&identity::inbox_public(&g.accts[0].p.data), v.as_bytes(), [0x6A; 32]));
    g.net.st.insert(inbox, craftworks_bag_contract::encode(&mine, &[item]));
    // THE PAGE's JOURNAL: the account's day table, written by the page.
    let jn = "moves-20261127";
    let mut journal = SFeed::new(&SigningKey::from_bytes(&g.accts[0].p.data), &[0; 32], jn, jn, &[]);
    journal.put("m0", "{}");
    g.net.seed_tail(&journal.o);
    let mut row = 0;
    for minute in 0..minutes {
        let page = minute < open;
        g.page_on = page;
        if page {
            if minute % every == 0 {
                g.page_tick();
            } else {
                // (Its other requests, and what its delegate waits on it for asked on its own 30 s job — `upkeep.js`.)
                g.page_request();
                g.first_reads();
            }
            if minute % 3 == 0 {
                g.follow_now();
            }
            if DECIDES.with(|d| d.get()) {
                for k in 0..g.accts[0].spaces.len() {
                    let sp = g.accts[0].spaces[k].id;
                    g.decide(sp);
                }
            }
            // (~80 journal UPDATEs a minute, pushed in 4 batches.)
            for _ in 0..4 {
                for _ in 0..20 {
                    row += 1;
                    journal.put(&format!("m{row}"), "{}");
                }
                g.net.seed_tail(&journal.o);
                g.notify();
            }
        }
        if minute == 4 {
            let sp = &mut g.accts[0].spaces[1];
            sp.cat.put(&table::table_name(&sp.id, "pub-files"), r#"{"b":1}"#);
            g.net.seed_tail(&g.accts[0].spaces[1].cat.o);
            g.notify();
        }
        g.wake();
        if page {
            if every == 1 {
                g.page_tick();
            } else {
                g.page_request();
                g.first_reads();
            }
        }
    }
    g.page_on = false;
    (g, c)
}
fn ops_by_origin(ops: &[&NetOp]) -> BTreeMap<String, usize> {
    let mut m = BTreeMap::new();
    for o in ops {
        let path = if o.held_back_bag { format!("{} / a held-back bag write's read", o.origin) } else { o.origin.to_string() };
        *m.entry(format!("{path}{}{}", if o.subscribe { " +sub" } else { "" }, if o.there { "" } else { " (NOT THERE)" })).or_default() += 1;
    }
    m
}

/// WHILE A PAGE OF THIS NODE IS OPEN, NO DELEGATE RUN MAKES A NETWORK READ (FOUNDATION §2 "THE PAGE READS FIRST"). 11-27,
/// the owner's node after their v460 login: the identity delegate parked 4 times back to back, each to freenet's
/// `PARK_WORK_BUDGET` (75 s) with 1–2 network operations unanswered — 8 requests queued, 3 refused, the page's identity
/// retries ran out and it went quiet until a reload. A park lasts as long as its operation, FOUND OR NOT: so with a page
/// open every read the door would send is the page's, which hands the STATE back. Here the owner's shape, 12 minutes
/// with the page open: every network read the delegate sent with it open, by what started it — must be NONE; and the
/// work still done (every listed table decided absent, every space's round run, C's history answered). NEGATIVE
/// CONTROL: the page away — the delegate reads the network itself.
#[test]
fn cost_gate_owner_shape_with_a_page_open_the_delegate_reads_nothing_itself() {
    // (12 minutes with the page open, then 4 with it closed: what its word made held is subscribed then.)
    crate::versioned::PUT_BYTES.with(|c| c.set((0, 0)));
    crate::versioned::GETS.with(|c| c.set((0, 0)));
    WRITE_BYTES.with(|c| c.set((0, 0)));
    let (g, c) = owner_shape(16, 12);
    // VERSIONED COPIES' COST (FOUNDATION "VERSIONED COPIES"): one extra PUT per tail step the node signs — said per
    // minute beside every write the node sent (the 16 minutes of the shape).
    let ((vn, vb), (wn, wb)) = (crate::versioned::PUT_BYTES.with(|c| c.get()), WRITE_BYTES.with(|c| c.get()));
    eprintln!("VERSIONED COPIES (owner shape, 16 min): {vn} copies put, {vb} B = {:.0} B/min; every write the node sent (copies included): {wn}, {wb} B = {:.0} B/min", vb as f64 / 16.0, wb as f64 / 16.0);
    assert!(vn <= wn, "a copy per step at most");
    // …and the copies READ (G2c 3c/3d.7): evidence-driven only — the owner's shape loses no push, so nothing it holds is
    // behind a step a record names: no copy is read (on 85a5de0 the speculative next-step read asked every feed's).
    let (gets, misses) = crate::versioned::GETS.with(|c| c.get());
    eprintln!("VERSIONED COPIES READ (owner shape, 16 min): {gets} GET(s) of a copy, {misses} not there");
    assert_eq!(gets, 0, "a copy read with nothing behind: {gets} GET(s), {misses} not there");
    let open: Vec<&NetOp> = g.ops.iter().filter(|o| o.page_open).collect();
    eprintln!("OWNER SHAPE, page open 12 min: the delegate's network reads with the page open = {} (page's reads for it {}), by path: {:#?}", open.len(), g.page_read, ops_by_origin(&open));
    let after: Vec<&NetOp> = g.ops.iter().filter(|o| !o.page_open).collect();
    eprintln!("  …then the page closed (4 min): the delegate's own reads = {}, by path: {:#?}", after.len(), ops_by_origin(&after));
    let later: Vec<[u8; 32]> = g.h.m.get_secret(b"door/later").and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    assert!(later.is_empty() && after.iter().any(|o| o.subscribe), "the page gone: what its word made held is SUBSCRIBED at the next wake-up ({} still waiting)", later.len());
    assert!(open.is_empty(), "with a page open the delegate read the network itself {} time(s) — each a park on a live node: {:#?}", open.len(), ops_by_origin(&open));
    let undecided: Vec<usize> = (0..g.accts[0].spaces.len()).filter(|k| upkeep::absent_of(&g.h.m, &g.accts[0].spaces[*k].id).is_empty()).collect();
    assert!(undecided.is_empty(), "spaces whose listed never-made `pub-acts` (the one a round reads) was not decided absent: {undecided:?}");
    let unrun: Vec<usize> = (0..g.accts[0].spaces.len()).filter(|k| upkeep::inputs_of(&g.h.m, &g.accts[0].member, &g.accts[0].spaces[*k].id).is_empty()).collect();
    assert!(unrun.is_empty(), "spaces whose round never ran: {unrun:?}");
    assert!(!g.net.bag_items(identity::inbox_address(&c.did)).is_empty(), "C's history ask was never answered");
    assert!(g.unlisted().is_empty(), "every NOT THERE listed and decided: {:?}", g.unlisted());
    // NEGATIVE CONTROL: the same shape, the page away — the delegate's own reads go out.
    let (g, _) = owner_shape(12, 0);
    let away: Vec<&NetOp> = g.ops.iter().filter(|o| !o.page_open).collect();
    eprintln!("NEGATIVE CONTROL, page away: the delegate's network reads = {}, by path: {:#?}", away.len(), ops_by_origin(&away));
    assert!(!away.is_empty() && g.ops.iter().all(|o| !o.page_open), "page away: the delegate reads the network itself");
}


/// WITH A PAGE OPEN NO DELEGATE RUN ISSUES ANYTHING THAT CAN PARK IT — whatever the page's mandate does (FOUNDATION §2
/// "THE PAGE READS FIRST"). 11-28, the owner's node on v461 (5c94fb9, ebe2789's rule in): the page open and asking its
/// delegate 79–141 times a minute, a run no page request started (none in the 3 s before it) sent 4 GETs that parked
/// and 2 SUBSCRIBEs refused past `MAX_NETWORK_CONTRACT_OPS_PER_PARK` (05:24:41.76) — the park ran to `PARK_WORK_BUDGET`
/// (05:25:56.77), the next began at its resume (to 05:27:12.72), 14 page requests refused, the page's queue (8) full.
/// Every read passes `door::issue`, which sends nothing while it judges a page open — so it judged the page AWAY: it
/// judged by the MANDATE's tick alone (`upkeep_since_tick < PAGE_AWAY`), and a first login's tick hands it over once
/// in minutes. Here: the owner's shape, the page open 12 minutes, its mandate every 4 minutes, its other requests
/// flowing. COUNTED: every run's network operations that can park (GET, SUBSCRIBE) while the page is open — must be 0,
/// and the work still done. NEGATIVE CONTROL: the page away — the delegate reads the network itself.
#[test]
fn cost_gate_owner_shape_with_a_page_open_and_its_mandate_late_nothing_parks() {
    let (g, c) = owner_shape_mandate_every(16, 12, 4);
    let open: Vec<&(&str, bool, usize)> = g.run_ops.iter().filter(|r| r.1).collect();
    let mut by: BTreeMap<&str, (usize, usize, usize)> = BTreeMap::new();
    for (o, _, n) in &open {
        let e = by.entry(o).or_default();
        e.0 += 1;
        e.1 += n;
        e.2 = e.2.max(*n);
    }
    let total: usize = open.iter().map(|r| r.2).sum();
    eprintln!("OWNER SHAPE, page open 12 min, mandate every 4: runs that sent parkable ops with the page open = {}, ops = {total}, (runs, ops, most in one run) by origin: {by:#?}; of its reads, the delegate believed the page open for {}", open.len(), g.ops.iter().filter(|o| o.page_on && o.page_open).count());
    assert_eq!(total, 0, "with a page open the delegate issued {total} op(s) that park it on freenet 0.2.146, in {} run(s): {by:#?}", open.len());
    let undecided: Vec<usize> = (0..g.accts[0].spaces.len()).filter(|k| upkeep::absent_of(&g.h.m, &g.accts[0].spaces[*k].id).is_empty()).collect();
    assert!(undecided.is_empty(), "spaces whose listed never-made `pub-acts` was not decided absent: {undecided:?}");
    let unrun: Vec<usize> = (0..g.accts[0].spaces.len()).filter(|k| upkeep::inputs_of(&g.h.m, &g.accts[0].member, &g.accts[0].spaces[*k].id).is_empty()).collect();
    assert!(unrun.is_empty(), "spaces whose round never ran: {unrun:?}");
    assert!(!g.net.bag_items(identity::inbox_address(&c.did)).is_empty(), "C's history ask was never answered");
    let after: usize = g.run_ops.iter().filter(|r| !r.1).map(|r| r.2).sum();
    assert!(after > 0, "the page closed: what its word made held is subscribed by the delegate itself");
    // NEGATIVE CONTROL: the page away throughout — the delegate's own reads go out.
    let (g, _) = owner_shape_mandate_every(12, 0, 4);
    let away: usize = g.run_ops.iter().map(|r| r.2).sum();
    eprintln!("NEGATIVE CONTROL, page away: parkable ops = {away} in {} run(s)", g.run_ops.len());
    assert!(away > 0 && g.run_ops.iter().all(|r| !r.1), "page away: the delegate reads the network itself");
}

/// THE PAGE's `Decide`s PARK NOTHING EITHER (G2c phase 2, `Request::Decide`: the node decides IN the page's request — the
/// plan's cost gate): the owner's shape, the page open 12 minutes asking its node to decide every space every minute as
/// about to write — the delegate's network reads with the page open: NONE (each round's reads the page's), and the work
/// still done. (Measured, freenet 0.2.146 source: a CLIENT-driven run — a page's request — is never charged to the
/// delegate's duty budget nor admitted against its unprompted-operation allowances, `contract.rs`
/// `is_unprompted_run`, `a_parked_client_run_is_not_charged_on_resume`.) CONTROL: the shape without the `Decide`s —
/// the same (0): the Decides add no parkable read.
#[test]
fn cost_gate_owner_shape_with_its_page_asking_decisions_nothing_parks() {
    DECIDES.with(|d| d.set(true));
    let (g, c) = owner_shape_mandate_every(16, 12, 4);
    DECIDES.with(|d| d.set(false));
    let total: usize = g.run_ops.iter().filter(|r| r.1).map(|r| r.2).sum();
    let decided = g.run_ops.iter().filter(|r| r.0 == "a page's request (decide)").count();
    eprintln!("OWNER SHAPE, page open 12 min deciding every space a minute: parkable ops with the page open = {total} ({decided} decide run(s) that issued anything)");
    assert_eq!(total, 0, "a page's Decides made the delegate issue {total} parkable op(s) with the page open");
    let unrun: Vec<usize> = (0..g.accts[0].spaces.len()).filter(|k| upkeep::inputs_of(&g.h.m, &g.accts[0].member, &g.accts[0].spaces[*k].id).is_empty()).collect();
    assert!(unrun.is_empty(), "spaces whose round never ran: {unrun:?}");
    assert!(!g.net.bag_items(identity::inbox_address(&c.did)).is_empty(), "C's history ask was never answered");
    let (g, _) = owner_shape_mandate_every(16, 12, 4);
    let control: usize = g.run_ops.iter().filter(|r| r.1).map(|r| r.2).sum();
    assert_eq!(control, 0, "control: the shape without Decides");
}

/// AN UNPROMPTED RUN's READS ARE PACED BY THE DUTY BUDGET (`door::issue`; live k68 ×3 on the spend build of db56b09,
/// 12-14, fy: at the first wake-up after k68 r1's pages closed the rounds' reads went out at once — got 119 runs +
/// subscribed 85 in one minute, freenet's bucket as the shadow kept it to 472 ms; after r2's, to −2520 ms and three
/// wake-ups skipped). A node of 4 accounts, 6 spaces each, a page open on it for three of its requests, then gone;
/// wake-ups to rest. Freenet's bucket as 0.2.146 keeps it (10 ms a second, a 10 s burst, a wake-up starts only while it
/// is positive), each unprompted run charged as calibrated (`table_tests::Bucket`: a wake-up 158 ms, a GET's answer 72
/// ms, its SUBSCRIBE's 33 ms; a page's request and every leg of it free): never under the floor the next wake-ups need
/// (`duty::FLOOR_KEEP_US`), no wake-up skipped —
/// and nothing lost: every read asked by the end, every space's round run. NEGATIVE CONTROL (`door::NO_READ_PACE`,
/// db56b09's door, reads bounded by `BUDGET` alone): the bucket under the reserve, wake-ups skipped.
#[test]
fn cost_gate_an_unprompted_run_s_reads_are_paced_by_the_duty_budget() {
    fn shape() -> (i64, Vec<u64>, usize, usize) {
        let mut g = Gate::with(4, 6);
        g.sub_runs = true;
        let members: Vec<[u8; 32]> = g.accts.iter().map(|a| a.member).collect();
        for m in &members {
            identity::upkeep_set_tick(&mut g.h, m);
        }
        crate::door::page_here(&mut g.h);
        g.page_on = true;
        g.wake();
        g.page_tick();
        g.page_tick();
        g.page_tick();
        g.page_on = false;
        let start = g.ops.len();
        let w0 = identity::upkeep_wakeups(&g.h.m);
        for _ in 0..60 {
            g.wake();
        }
        // (Freenet's bucket from the page's last request on, full then: each wake-up's runs, as charged.)
        let (mut bal, mut min, mut skipped) = (10_000_000i64, 10_000_000i64, Vec::new());
        let ops = &g.ops[start..];
        let mut gets = 0;
        for w in w0..identity::upkeep_wakeups(&g.h.m) {
            bal = (bal + 600_000).min(10_000_000);
            if bal + 450_000 <= 0 {
                skipped.push(w);
            }
            bal -= 158_000;
            for o in ops.iter().filter(|o| o.wake == w && !o.page_on) {
                gets += 1;
                bal -= 72_000 + if o.subscribe { 33_000 } else { 0 };
            }
            bal = bal.max(-5_000_000);
            min = min.min(bal);
        }
        let per: Vec<(u64, usize, usize)> = (w0..identity::upkeep_wakeups(&g.h.m)).map(|w| (w, ops.iter().filter(|o| o.wake == w).count(), ops.iter().filter(|o| o.wake == w && o.subscribe).count())).filter(|x| x.1 > 0).collect();
        eprintln!("GETs by wake-up (wake, gets, of them subscribed): {per:?}");
        // (Nothing lost: no read still waiting — on the page, on its word, on the budget — every space's round run.)
        let later: Vec<[u8; 32]> = g.h.m.get_secret(identity::UPKEEP_PAGE_HELD).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
        let wanted: Vec<([u8; 32], bool)> = g.h.m.get_secret(b"door/wanted").and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
        let unrun = g.accts.iter().flat_map(|a| a.spaces.iter().filter(|s| upkeep::inputs_of(&g.h.m, &a.member, &s.id).is_empty())).count();
        (min, skipped, gets, later.len() + identity::upkeep_first_reads(&g.h.m).len() + wanted.len() + unrun)
    }
    let (min, skipped, gets, left) = shape();
    eprintln!("READS PACED: lowest balance {} ms, skipped {skipped:?}, {gets} GET(s) after the page closed, {left} read(s)/round(s) left", min / 1000);
    crate::door::NO_READ_PACE.with(|f| f.set(true));
    let control = shape();
    crate::door::NO_READ_PACE.with(|f| f.set(false));
    eprintln!("NEGATIVE CONTROL (BUDGET alone): lowest balance {} ms, skipped {:?}, {} GET(s)", control.0 / 1000, control.1, control.2);
    assert!(control.0 < GATE_RESERVE_US && !control.1.is_empty(), "control: unpaced kept the bucket at {} ms, skipped {:?} — the shape asks too little", control.0 / 1000, control.1);
    assert!(min >= crate::duty::FLOOR_KEEP_US, "the bucket went to {} ms, under the floor a wake-up needs", min / 1000);
    assert!(skipped.is_empty(), "wake-ups skipped: {skipped:?}");
    assert_eq!(left, 0, "every read asked and every space's round run by the end");
}
const GATE_RESERVE_US: i64 = 4_800_000;

/// A DECISION READ IS NOT HELD BEHIND LOW ONES (live k68 r1 on 092b55c, 12-18: fx's first wake-up after A's page closed
/// spent the budget to the floor on its held copies' subscriptions; the space round that places C, asked after, was held
/// every wake-up). One unprompted run asks 40 LOW reads (held copies' subscriptions, `door::low`) and then a decision
/// read, the ledger at 5.4 s: the decision read goes out, the low ones stop at the reserve. CONTROL (`NO_LOW_BAND`,
/// 092b55c's door): the low ones spend the band to the floor and the decision read is held.
#[test]
fn an_unprompted_run_s_decision_read_is_not_held_behind_low_reads() {
    fn run(control: bool) -> (bool, usize, i64) {
        crate::door::NO_LOW_BAND.with(|f| f.set(control));
        let mut h = Secrets::default();
        crate::duty::set_balance_for_tests(&mut h, 5_400_000);
        let lows: Vec<[u8; 32]> = (0..40u32).map(|i| { let mut id = [0u8; 32]; id[..4].copy_from_slice(&i.to_le_bytes()); id[31] = 0x6C; id }).collect();
        let mut decision = [0u8; 32];
        decision[31] = 0xDE;
        crate::door::low(lows.iter().copied());
        let io: Vec<Io> = lows.iter().map(|&id| Io::Get { id, subscribe: true }).chain([Io::Get { id: decision, subscribe: true }]).collect();
        let (out, _) = crate::door::issue(&mut h, io);
        crate::door::metered(&mut h, Vec::new());
        crate::door::NO_LOW_BAND.with(|f| f.set(false));
        let sent_low = out.iter().filter(|x| matches!(x, Io::Get { id, .. } if lows.contains(id))).count();
        let low_us: i64 = out.iter().filter(|x| matches!(x, Io::Get { id, .. } if lows.contains(id))).map(crate::duty::cost).sum();
        (out.iter().any(|x| matches!(x, Io::Get { id, .. } if *id == decision)), sent_low, 5_400_000 - low_us)
    }
    let (sent, lows, after) = run(false);
    eprintln!("LOW BAND: decision read sent {sent}, {lows} low read(s) sent, balance after them {} ms", after / 1000);
    let control = run(true);
    eprintln!("NEGATIVE CONTROL (low paced to the floor): decision read sent {}, {} low read(s) sent, balance after them {} ms", control.0, control.1, control.2 / 1000);
    assert!(!control.0 && control.2 < GATE_RESERVE_US, "control: the low reads must spend the band and hold the decision read ({control:?})");
    assert!(sent, "the decision read is held behind low reads");
    assert!(after >= GATE_RESERVE_US, "low reads spent past the reserve: {} ms", after / 1000);
}

/// A ROUTINE ROUND's LOW FEEDS STAY LOW; THE ROUND THAT PLACES SOMEONE DECIDES (live k68 r1/r2 on 2bcfaa5, 12-19, fx:
/// every low feed a round waits on paced as a decision, the pass's rounds over the earlier probes' spaces spent each
/// wake-up to the floor — w51 "balance 3007 ms" — and A's inbox, C's history ask in it, was held two wake-ups; l2 r1 on
/// e6a5934: the round placing C waited on A's own tail, known here, held at the reserve, "gave way" two wake-ups). One
/// unprompted run, the ledger at 5.4 s: 40 low feeds a ROUTINE round waits on, then a decision read — the low ones stop
/// at the reserve and the decision read goes; the same 40 waited on by a round that PLACES a newcomer (an ask pending)
/// go past the reserve. CONTROL (`door::ANY_ROUND_READ`, 2bcfaa5's band): the routine round's spend to the floor and
/// the decision read is held.
#[test]
fn a_routine_rounds_low_feeds_stay_low_and_a_placing_rounds_decide() {
    fn run(places: bool, control: bool) -> (bool, i64) {
        crate::door::ANY_ROUND_READ.with(|f| f.set(control));
        crate::door::ROUND_PLACES.with(|f| f.set(places));
        let mut h = Secrets::default();
        crate::duty::set_balance_for_tests(&mut h, 5_400_000);
        let feeds: Vec<[u8; 32]> = (0..40u32).map(|i| { let mut id = [0u8; 32]; id[..4].copy_from_slice(&i.to_le_bytes()); id[31] = 0x6B; id }).collect();
        let mut decision = [0u8; 32];
        decision[31] = 0xDE;
        crate::door::ROUND_WAITS.with(|w| w.borrow_mut().extend(feeds.iter().copied()));
        crate::door::worth(feeds.iter().copied(), crate::door::Worth::Low);
        let io: Vec<Io> = feeds.iter().chain([&decision]).map(|&id| Io::Get { id, subscribe: true }).collect();
        let (out, _) = crate::door::issue(&mut h, io);
        crate::door::metered(&mut h, Vec::new());
        crate::door::ANY_ROUND_READ.with(|f| f.set(false));
        crate::door::ROUND_PLACES.with(|f| f.set(false));
        crate::door::ROUND_WAITS.with(|w| w.borrow_mut().clear());
        let feeds_us: i64 = out.iter().filter(|x| matches!(x, Io::Get { id, .. } if feeds.contains(id))).map(crate::duty::cost).sum();
        (out.iter().any(|o| matches!(o, Io::Get { id, .. } if *id == decision)), 5_400_000 - feeds_us)
    }
    let (decision, after) = run(false, false);
    let (_, placing) = run(true, false);
    eprintln!("ROUTINE ROUND: decision read sent {decision}, balance after its low feeds {} ms; PLACING ROUND: balance after its feeds {} ms", after / 1000, placing / 1000);
    let control = run(false, true);
    eprintln!("NEGATIVE CONTROL (every round read a decision): decision read sent {}, balance after the routine round's low feeds {} ms", control.0, control.1 / 1000);
    assert!(!control.0 && control.1 < GATE_RESERVE_US, "control: the routine round's feeds must spend the band and hold the decision read ({control:?})");
    assert!(decision, "the decision read held behind a routine round's low feeds");
    assert!(after >= GATE_RESERVE_US, "a routine round's low feeds spent past the reserve: {} ms", after / 1000);
    assert!(placing < GATE_RESERVE_US, "the placing round's feeds held at the reserve: {} ms", placing / 1000);
}

/// AN UNLISTED ASKER's LISTING IS READ AND DECIDED ON IN THE WAKE-UP THAT OPENS ITS ASK (live k68 r1 on 52a6536, 12-18,
/// fx: C's ask opened at w43, its node's writers bag lacking C — "its copy d8d59d33 asked", then "1 read(s) held for the
/// duty budget … balance 4423 ms" (a versioned copy is LOW: held to the 4.8 s reserve); got at w44 — "its node's copy
/// updated" — and nothing ran; the pass that placed C at w45, 48 s before the probe's end. r2 the same: asked w51 and
/// held at 4827 ms, got w52, placed w54). Here: the bag's push lost (the network's bag lists C, the node's copy does
/// not), C's ask naming its device in the inbox; the live balances (4.4 s, then 4.9 s). Counted: the wake-ups from the
/// one that opens the ask to the one whose pass runs with the bag's copy holding C — 0 (the same). NEGATIVE CONTROL
/// (`versioned::NO_DECIDES`, 52a6536's rule: the copy LOW, its answer only marking): 2, as live (1 on the ledger's
/// refill re-measured 12-21).
#[test]
fn an_unlisted_askers_listing_is_decided_on_in_the_wake_up_that_opens_its_ask() {
    fn run(control: bool) -> (Option<usize>, Option<usize>, Option<usize>) {
        crate::versioned::NO_DECIDES.with(|f| f.set(control));
        let mut g = Gate::with(1, 1);
        g.settle();
        let sp = g.accts[0].spaces[0].id;
        let address = table::sealed_bag_address(&sp, "writers");
        let params = [&address[..], &sp[..]].concat();
        let bag = id(BAG, &address);
        // C's listing in the bag on the network, its push to this node LOST (`seen` moved past it) — and its copies.
        let cdev = [0xC7u8; 32];
        let mut items = craftworks_bag_contract::read(&address, &g.net.st[&bag]).unwrap_or_default();
        items.push(craftworks_bag_contract::grind(&address, &table::seal_open_item(&sp, &json!({ "w": hex(cdev) }), [0xC7; 12])));
        let listed = craftworks_bag_contract::encode(&address, &items);
        g.net.st.insert(bag, listed.clone());
        g.net.put_set_copies(&bag, craftworks_account::versioned::Kind::Writers, &params, &listed);
        g.seen = g.net.st.clone();
        // C's ask, naming its device, in the account's inbox (pushed: the inbox is followed).
        let c = person(0x6C);
        let mine = identity::inbox_address(&g.accts[0].p.did);
        let inbox = upkeep::id_of(&contract_keys::code_hash(BAG), &mine);
        let v = json!({ "kind": "history-ask", "space": hex(sp), "from": c.id(), "below": 5, "at": 1, "w": hex(cdev) }).to_string();
        let item = craftworks_bag_contract::grind(&mine, &identity::seal_to(&identity::inbox_public(&g.accts[0].p.data), v.as_bytes(), [0x6C; 32]));
        g.net.st.insert(inbox, craftworks_bag_contract::encode(&mine, &[item]));
        g.notify();
        // THE LIVE BALANCES (fx, w43 on): 4.4 s, then 4.9 s.
        let (mut opened, mut read, mut placed) = (None, None, None);
        for (k, bal) in [4_423_000, 4_900_000, 4_900_000, 4_900_000].into_iter().enumerate() {
            let from = identity::upkeep_trace_lines(&g.h.m).len();
            g.wake_at(bal);
            let lines = identity::upkeep_trace_lines(&g.h.m);
            let new = &lines[from.min(lines.len())..];
            if opened.is_none() && new.iter().any(|l| l.contains("its ask names its device")) {
                opened = Some(k);
            }
            let got = new.iter().position(|l| l.contains("read from its copy"));
            if read.is_none() && got.is_some() {
                read = Some(k);
            }
            // (The pass that runs with the bag's copy holding C: after its read — in this wake-up's lines or a later one's.)
            let after = if read == Some(k) { &new[got.unwrap_or(0)..] } else { new };
            if placed.is_none() && read.is_some() && after.iter().any(|l| l.contains("pass: ")) {
                placed = Some(k);
            }
        }
        crate::versioned::NO_DECIDES.with(|f| f.set(false));
        (opened, read, placed)
    }
    let (o, r, p) = run(false);
    eprintln!("ASK OPENED at wake-up {o:?}, ITS LISTING READ at {r:?}, ITS PASS at {p:?}");
    let (co, cr, cp) = run(true);
    eprintln!("NEGATIVE CONTROL (the copy LOW, its answer only marking): opened {co:?}, read {cr:?}, pass {cp:?}");
    assert_eq!(co, Some(0), "control: the ask opened at the first wake-up");
    // (Two wake-ups more live, on the ledger of then; one more since its refill was re-measured with commits charged —
    // nothing kept out, not 3 ms/s, `duty::UNASKED_US_PER_S`: the held read reaches the reserve a wake-up sooner.)
    assert!(cp.is_some_and(|c| c >= 1), "control: 52a6536's rule takes a wake-up more ({cr:?}, {cp:?})");
    assert_eq!(o, Some(0), "the ask opened at the first wake-up");
    assert_eq!((r, p), (Some(0), Some(0)), "the asker's listing read and decided on in the wake-up that opened its ask");
}

/// A NEWCOMER IS PLACED IN THE RUN ITS LAST INPUT ARRIVES (live k68 r1 on f43dc69 + e416f06, 12-19, fx — A's node): C
/// joined by a code at 12:31:45, its ask sent 12:33:30. The space's round had GIVEN WAY at w50, waiting on a read
/// ("[88c5a275 Go]"), and was begun again at once, still waiting. C's ask opened at w51 (12:34:03) and its listing was
/// read from its copy in that run — but a round was there, so `pass_now` did nothing; the read that round waited on
/// came, and was driven only by the next wake-up (an answer waits while ANY ask is out: "2 answer(s) taken"); w52 ran the
/// round, named C, read C's feeds a GET a run, the last "held for the duty budget" (4284 ms, then 4671 ms at w53: a read
/// of a LOW feed held to the 4.8 s reserve) — C never placed before the probe's end (5:07 after the join).
/// Here: A's node, its space's round waiting on a LATE read (A's catalog lists a feed newly: its read not answered) — it
/// gives way at the next wake-up and begins again; C joins by a code (its `join` act in its own feed, its catalog listing
/// a LOW table too, its writers-bag item's push lost) and asks its history; the ask opens at the next wake-up (the live
/// balance 4.4 s), another round's read still out; then the late read comes. COUNTED: where C is placed — in the run
/// chain that late read drives (the last input), before any later wake-up. NEGATIVE CONTROLS, one per change:
/// `upkeep::NO_RESUME` (a round there: `pass_now` does nothing), `node::NO_DRIVE_NOW` (an answer waits while another ask
/// is out), `door::NO_ROUND_DECIDES` (a round's read of a LOW feed held to the reserve) — each places C a wake-up later.
#[test]
fn a_newcomer_is_placed_in_the_run_its_last_input_arrives() {
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    enum At {
        Late,
        Wake(usize),
        Never,
    }
    fn run(c_off: bool, d1_off: bool, d2_off: bool) -> (At, Vec<String>) {
        crate::upkeep::NO_RESUME.with(|f| f.set(c_off));
        crate::node::NO_DRIVE_NOW.with(|f| f.set(d1_off));
        crate::door::NO_ROUND_DECIDES.with(|f| f.set(d2_off));
        let mut g = Gate::with(1, 1);
        let sp = g.accts[0].spaces[0].id;
        let s0 = blake3::derive_key("cost gate epoch", &sp);
        // (THE CODE: an invite in A's acts.)
        let invite = json!({ "act": "invite", "code": "abcd-efgh", "uses": 1, "at": 11 });
        g.accts[0].spaces[0].acts.put("a1", &invite.to_string());
        let Gate { net, accts, .. } = &mut g;
        net.seed_tail(&accts[0].spaces[0].acts.o);
        g.settle();
        let added = |g: &Gate| identity::upkeep_trace_lines(&g.h.m).iter().filter(|l| l.contains("keys-reconciled") && l.contains(" 1 added (")).count();
        let base = added(&g);
        // A's CATALOG LISTS ITS PUBLIC ACTS NOW (a feed there): the round reads it — and its answer is LATE.
        let me_key = SigningKey::from_bytes(&[0x40; 32]);
        let pn = table::table_name(&sp, "pub-acts");
        let mut pa = SFeed::new(&me_key, &sp, &pn, &pn, &[]);
        pa.o.public = true;
        pa.put("note", "{}");
        g.net.seed_tail(&pa.o);
        let late = pa.o.id_bytes();
        g.late.insert(late);
        g.accts[0].spaces[0].cat.put(&pn, r#"{"b":1}"#);
        let Gate { net, accts, .. } = &mut g;
        net.seed_tail(&accts[0].spaces[0].cat.o);
        g.notify();
        g.wake();
        assert!(g.held_late.iter().any(|x| matches!(x, Io::Get { id, .. } if *id == late)), "the round's read of A's public acts is out, unanswered");
        // (THE NEXT WAKE-UP: not moved — it gives way, and begins again, still waiting.)
        g.wake();
        let gave = identity::upkeep_trace_lines(&g.h.m).iter().filter(|l| l.contains("gave way [")).count();
        assert!(gave > 0, "the round gave way");
        // C JOINS BY THE CODE: its device, card, catalog (its acts — and its keys-history, a LOW table), its acts feed
        // (its `join` act); its writers-bag item on the network, ITS PUSH TO A's NODE LOST; then its history ask, naming
        // its device, in A's inbox.
        let c = person(0x6C);
        let c_dev = SigningKey::from_bytes(&[0xC7; 32]);
        let cdev = c_dev.verifying_key().to_bytes();
        let cred = identity::credential(&c.did, &cdev, &c.mls_pub, &craftworks_account::owner_seed(&c.entropy).unwrap());
        c.publish_member_with(&mut g.net, &[cred], true);
        let catn = table::table_name(&sp, "tables");
        // (A LOW feed of C's that the round reads — live, which of C's was held is not in the trace; `keys-history` here,
        // the space's bridge not crossed on A's node yet: a round reads every reader's.)
        let member = g.accts[0].member;
        crate::upkeep::keys_round::uncross_for_tests(&mut g.h, &member, &sp);
        let mut cc = SFeed::new(&c_dev, &sp, &catn, &catn, &[(0, s0)]);
        cc.put(&table::table_name(&sp, "acts"), r#"{"b":1}"#);
        cc.put(&table::table_name(&sp, "keys-history"), r#"{"b":1}"#);
        g.net.seed_tail(&cc.o);
        let mut ca = SFeed::new(&c_dev, &sp, &table::table_name(&sp, "acts"), &sblinded(&sp, "acts"), &[(0, s0)]);
        ca.put("j0", &json!({ "act": "join", "join": "code", "p": craftworks_gov::join_proof("abcd-efgh", &c.id()), "at": 12 }).to_string());
        g.net.seed_tail(&ca.o);
        let mut ch = SFeed::new(&c_dev, &sp, &table::table_name(&sp, "keys-history"), &sblinded(&sp, "keys-history"), &[(0, s0)]);
        ch.put("note", "{}");
        g.net.seed_tail(&ch.o);
        let address = table::sealed_bag_address(&sp, "writers");
        let params = [&address[..], &sp[..]].concat();
        let bag = id(BAG, &address);
        let mut items = craftworks_bag_contract::read(&address, &g.net.st[&bag]).unwrap_or_default();
        items.push(craftworks_bag_contract::grind(&address, &table::seal_open_item(&sp, &json!({ "w": hex(cdev), "did": c.id() }), [0xC7; 12])));
        let listed = craftworks_bag_contract::encode(&address, &items);
        g.net.st.insert(bag, listed.clone());
        g.net.put_set_copies(&bag, craftworks_account::versioned::Kind::Writers, &params, &listed);
        g.seen = g.net.st.clone();
        let mine = identity::inbox_address(&g.accts[0].p.did);
        let inbox = upkeep::id_of(&contract_keys::code_hash(BAG), &mine);
        let v = json!({ "kind": "history-ask", "space": hex(sp), "from": c.id(), "below": 5, "at": 1, "w": hex(cdev) }).to_string();
        let item = craftworks_bag_contract::grind(&mine, &identity::seal_to(&identity::inbox_public(&g.accts[0].p.data), v.as_bytes(), [0x6C; 32]));
        g.net.st.insert(inbox, craftworks_bag_contract::encode(&mine, &[item]));
        g.notify();
        // THE ASK OPENS (the live balance 4.4 s) — another round's read still out (any: live, a held copy's +sub).
        let opened = |g: &Gate| identity::upkeep_trace_lines(&g.h.m).iter().filter(|l| l.contains("its ask names its device")).count();
        let o0 = opened(&g);
        g.wake_at(4_423_000);
        assert!(opened(&g) > o0, "C's ask opened at this wake-up");
        let mut other = [0u8; 32];
        other[31] = 0x07;
        g.late.insert(other);
        let (out, _) = crate::door::issue(&mut g.h, vec![Io::Get { id: other, subscribe: false }]);
        g.h.end_run();
        g.drive(out);
        let mut at = if added(&g) > base { At::Wake(0) } else { At::Never };
        // THE LATE READ COMES (the last input): its run, and every call it drives.
        if at == At::Never {
            g.late_answer(&late);
            if added(&g) > base {
                at = At::Late;
            }
        }
        for k in 1..4 {
            if at != At::Never {
                break;
            }
            g.wake_at(4_900_000);
            if added(&g) > base {
                at = At::Wake(k);
            }
        }
        crate::upkeep::NO_RESUME.with(|f| f.set(false));
        crate::node::NO_DRIVE_NOW.with(|f| f.set(false));
        crate::door::NO_ROUND_DECIDES.with(|f| f.set(false));
        let t = identity::upkeep_trace_lines(&g.h.m);
        (at, t[t.len().saturating_sub(60)..].to_vec())
    }
    let (at, trace) = run(false, false, false);
    eprintln!("C PLACED: {at:?}");
    let controls = [("NO_RESUME (c)", run(true, false, false).0), ("NO_DRIVE_NOW (d)", run(false, true, false).0), ("NO_ROUND_DECIDES (d)", run(false, false, true).0)];
    for (name, c) in &controls {
        eprintln!("NEGATIVE CONTROL {name}: C placed {c:?}");
    }
    assert_eq!(at, At::Late, "C placed in the run chain its last input drives — trace:\n{}", trace.join("\n"));
    for (name, c) in &controls {
        assert!(!matches!(c, At::Late | At::Wake(0)), "control {name}: placed {c:?} — the scenario does not exercise it");
    }
}

/// A BURST's QUEUED SUBSCRIPTIONS DO NOT HOLD A DECISION READ (live k68 r1 on 52a6536, fx w42: the first wake-up after A's
/// page closed sent 50 +sub GETs — "4 network operation(s) this run, 47 queued to the next runs"). A run queues 24 +sub
/// reads past freenet's 4 a run; the next runs each ask one decision read (an inbox's, an asker's listing): counted, the
/// runs from its ask to its going out — 0. NEGATIVE CONTROL (`door::NO_DECISIONS_FIRST`, 52a6536's door: the queue
/// first, in order): it waits behind the burst, two +sub a run.
#[test]
fn a_bursts_queued_subscriptions_do_not_hold_a_decision_read() {
    fn run(control: bool) -> (usize, usize) {
        crate::door::NO_DECISIONS_FIRST.with(|f| f.set(control));
        let mut h = Secrets::default();
        let burst: Vec<Io> = (0..24u32).map(|i| { let mut id = [0u8; 32]; id[..4].copy_from_slice(&i.to_le_bytes()); id[31] = 0x5B; Io::Get { id, subscribe: true } }).collect();
        let first = crate::door::metered(&mut h, burst);
        let mut decision = [0u8; 32];
        decision[31] = 0xDE;
        let mut out = crate::door::metered(&mut h, vec![Io::Get { id: decision, subscribe: false }]);
        let mut runs = 0;
        while !out.iter().any(|x| matches!(x, Io::Get { id, .. } if *id == decision)) && runs < 40 {
            runs += 1;
            out = crate::door::metered(&mut h, Vec::new());
        }
        crate::door::NO_DECISIONS_FIRST.with(|f| f.set(false));
        (first.len(), runs)
    }
    let (first, runs) = run(false);
    eprintln!("BURST: {first} read(s) out of 24 in its run; THE DECISION READ out {runs} run(s) after it was asked");
    let (_, control) = run(true);
    eprintln!("NEGATIVE CONTROL (the queue first): the decision read out {control} run(s) after it was asked");
    assert!(control >= 5, "control: the queue holds it ({control} runs)");
    assert_eq!(runs, 0, "the decision read goes out in the run that asks it");
}

/// A PAGE's CLOSE DOES NOT HOLD A PLACING ROUND (live k68-erase on bccc310, 12-20, fx — 20 members held, its 240
/// subscriptions taken): the first wake-up after A's page closed (w204) asked the subscriptions of the 95 copies the page
/// had handed over — "49 read(s) not followed", the 49 sent down to the reserve and 46 held — and at w205 17 of the held
/// went as DECISION reads (their LOW word lost with the run) to the floor, "balance 3080 ms"; the round placing C waited on
/// two key-log reads, held at the floor w205–w207, dropped as stalled, C placed 9 min after its join. Here: a delegate at
/// `SUBS_MAX`, a page that handed over 95 copies, then gone; at the next wake-up the round placing a newcomer asks its two
/// inputs. Counted: the hand-over reads sent at the page's close, and the wake-ups from the placing round's ask to both
/// its reads out — 0 (the run that asks them). CONTROL (bccc310's door): `HANDOVER_ANY` — every copy's read sent at
/// the close, the bucket spent to the reserve for nothing.
#[test]
fn a_page_close_hand_over_does_not_hold_a_placing_rounds_reads() {
    fn tagged(i: u32, t: u8) -> [u8; 32] {
        let mut id = [0u8; 32];
        id[..4].copy_from_slice(&i.to_le_bytes());
        id[31] = t;
        id
    }
    fn run(handover_any: bool) -> (usize, Option<u64>, i64) {
        let mut h = Secrets::default();
        identity::upkeep_set_clock(&mut h, 1_800_000_000);
        // (The earlier accounts' subscriptions: the cap taken.)
        crate::door::NO_READ_PACE.with(|f| f.set(true));
        for i in 0..crate::door::SUBS_MAX as u32 {
            let id = tagged(i, 0x5B);
            let (out, _) = crate::door::issue(&mut h, vec![Io::Get { id, subscribe: true }]);
            crate::door::got(&mut h, &id, Some(b"state"));
            crate::door::take_answered(&mut h);
            crate::door::subscribed(&mut h, &id, out.iter().any(|x| matches!(x, Io::Get { subscribe: true, .. })));
        }
        crate::door::NO_READ_PACE.with(|f| f.set(false));
        crate::door::metered(&mut h, Vec::new());
        // (A page open: the rounds' asks of 95 contracts that can change answered from its word — held, unsubscribed.)
        crate::door::page_here(&mut h);
        let copies: Vec<[u8; 32]> = (0..95u32).map(|i| tagged(i, 0xC0)).collect();
        let (out, _) = crate::door::issue(&mut h, copies.iter().map(|&id| Io::Get { id, subscribe: true }).collect());
        assert!(out.is_empty(), "a page open: nothing sent");
        for (id, st) in crate::door::page_said(&mut h, copies.iter().map(|&id| (id, Some(b"state".to_vec()))).collect()) {
            crate::door::got(&mut h, &id, st.as_deref());
        }
        crate::door::take_answered(&mut h);
        crate::door::metered(&mut h, Vec::new());
        // (The page gone; the bucket full.)
        let bump = |h: &mut Secrets| {
            let w = identity::upkeep_wakeups(h) + 1;
            h.set_secret(identity::UPKEEP_WAKEUPS, &w.to_le_bytes());
        };
        for _ in 0..crate::door::PAGE_AWAY {
            bump(&mut h);
        }
        crate::duty::set_balance_for_tests(&mut h, crate::duty::BURST_US);
        crate::door::HANDOVER_ANY.with(|f| f.set(handover_any));
        let placing = [tagged(1, 0xD1), tagged(2, 0xD1)];
        crate::door::ROUND_WAITS.with(|w| w.borrow_mut().extend(placing));
        crate::door::ROUND_PLACES.with(|f| f.set(true));
        let (mut handover, mut placed, mut min) = (0usize, None, i64::MAX);
        let mut out_placing = BTreeSet::new();
        for k in 0..10u64 {
            crate::duty::charge(&mut h, 158_000);
            let mut ask = crate::door::woke(&mut h).io;
            // (The newcomer's ask opened at the wake-up after the page's close: its round's two inputs.)
            if k >= 1 {
                ask.extend(placing.iter().filter(|id| !out_placing.contains(*id)).map(|&id| Io::Get { id, subscribe: true }));
            }
            let (out, _) = crate::door::issue(&mut h, ask);
            crate::door::metered(&mut h, Vec::new());
            for x in &out {
                let Io::Get { id, subscribe } = x else { continue };
                if k == 0 && copies.contains(id) {
                    handover += 1;
                }
                if placing.contains(id) {
                    out_placing.insert(*id);
                }
                crate::door::got(&mut h, id, Some(b"state"));
                crate::door::subscribed(&mut h, id, *subscribe);
                crate::duty::charge(&mut h, crate::duty::cost(x));
            }
            crate::door::take_answered(&mut h);
            min = min.min(crate::duty::balance(&h));
            if placed.is_none() && out_placing.len() == placing.len() {
                placed = Some(k - 1);
            }
            bump(&mut h);
        }
        crate::door::ROUND_WAITS.with(|w| w.borrow_mut().clear());
        crate::door::ROUND_PLACES.with(|f| f.set(false));
        crate::door::HANDOVER_ANY.with(|f| f.set(false));
        (handover, placed, min)
    }
    let (handover, placed, min) = run(false);
    eprintln!("PAGE CLOSE: {handover} hand-over read(s) sent; the placing round's reads out {placed:?} wake-up(s) after its ask; lowest balance {} ms", min / 1000);
    let control = run(true);
    eprintln!("NEGATIVE CONTROL (bccc310: every copy handed over): {} sent; placing reads out {:?} wake-up(s) after; lowest {} ms", control.0, control.1, control.2 / 1000);
    assert!(control.0 >= 40 && control.2 < min, "control: the hand-over spends the bucket for nothing ({control:?})");
    assert_eq!(handover, 0, "no hand-over read where no subscription can be taken");
    assert_eq!(placed, Some(0), "the placing round's reads go out in the run that asks them");
}

/// A HAND-OVER TAKES THE SLOTS IT HAS, NOT ONE A COPY (live k68-erase on the spend-cap build, 12-21, fx at 5 of 8
/// subscriptions): A's page closed — "83 copy(ies) held from the page subscribed now, 3 kept unfollowed": each copy's slot
/// checked against the 5 held, none against those planned before it, so 83 GETs for 3 free slots; "46 read(s) not
/// followed", reads held for the duty budget w45–w48 (43, 33, 27, 25), the space round's two key-log reads among them, C's
/// history asks left pending past the probe's window. Here: a delegate 3 short of `SUBS_MAX`, a page that handed over 95
/// copies, then gone; at the wake-up after, the rounds re-read 14 of them (fx's at w45: 4 + 1 + 3 + … "re-read(s) of
/// copies held unfollowed") and the placing round asks its two inputs. Counted: the hand-over's reads, and the wake-ups
/// from the placing round's ask to both its reads out. NEGATIVE CONTROL (`door::HANDOVER_STATIC`, b23b6ee's hand-over).
#[test]
fn a_page_close_hand_over_takes_only_the_slots_it_has() {
    fn tagged(i: u32, t: u8) -> [u8; 32] {
        let mut id = [0u8; 32];
        id[..4].copy_from_slice(&i.to_le_bytes());
        id[31] = t;
        id
    }
    fn run(static_: bool) -> (usize, usize, Option<u64>, i64) {
        let mut h = Secrets::default();
        identity::upkeep_set_clock(&mut h, 1_800_000_000);
        crate::door::NO_READ_PACE.with(|f| f.set(true));
        for i in 0..crate::door::SUBS_MAX as u32 - 3 {
            let id = tagged(i, 0x5B);
            let (out, _) = crate::door::issue(&mut h, vec![Io::Get { id, subscribe: true }]);
            crate::door::got(&mut h, &id, Some(b"state"));
            crate::door::take_answered(&mut h);
            crate::door::subscribed(&mut h, &id, out.iter().any(|x| matches!(x, Io::Get { subscribe: true, .. })));
        }
        crate::door::NO_READ_PACE.with(|f| f.set(false));
        crate::door::metered(&mut h, Vec::new());
        crate::door::page_here(&mut h);
        let copies: Vec<[u8; 32]> = (0..95u32).map(|i| tagged(i, 0xC0)).collect();
        let (out, _) = crate::door::issue(&mut h, copies.iter().map(|&id| Io::Get { id, subscribe: true }).collect());
        assert!(out.is_empty(), "a page open: nothing sent");
        for (id, st) in crate::door::page_said(&mut h, copies.iter().map(|&id| (id, Some(b"state".to_vec()))).collect()) {
            crate::door::got(&mut h, &id, st.as_deref());
        }
        crate::door::take_answered(&mut h);
        crate::door::metered(&mut h, Vec::new());
        let bump = |h: &mut Secrets| {
            let w = identity::upkeep_wakeups(h) + 1;
            h.set_secret(identity::UPKEEP_WAKEUPS, &w.to_le_bytes());
        };
        for _ in 0..crate::door::PAGE_AWAY {
            bump(&mut h);
        }
        crate::duty::set_balance_for_tests(&mut h, crate::duty::BURST_US);
        crate::door::HANDOVER_STATIC.with(|f| f.set(static_));
        let placing = [tagged(1, 0xD1), tagged(2, 0xD1)];
        crate::door::ROUND_WAITS.with(|w| w.borrow_mut().extend(placing));
        crate::door::ROUND_PLACES.with(|f| f.set(true));
        let (mut handover, mut rereads, mut placed, mut min) = (0usize, 0usize, None, i64::MAX);
        let mut out_placing = BTreeSet::new();
        for k in 0..10u64 {
            crate::duty::charge(&mut h, 158_000);
            let mut ask = crate::door::woke(&mut h).io;
            if k == 1 {
                ask.extend(copies.iter().take(14).map(|&id| Io::Get { id, subscribe: true }));
            }
            if k >= 1 {
                ask.extend(placing.iter().filter(|id| !out_placing.contains(*id)).map(|&id| Io::Get { id, subscribe: true }));
            }
            let (out, _) = crate::door::issue(&mut h, ask);
            crate::door::metered(&mut h, Vec::new());
            for x in &out {
                let Io::Get { id, subscribe } = x else { continue };
                if copies.contains(id) {
                    if k == 0 {
                        handover += 1;
                    } else {
                        rereads += 1;
                    }
                }
                if placing.contains(id) {
                    out_placing.insert(*id);
                }
                crate::door::got(&mut h, id, Some(b"state"));
                crate::door::subscribed(&mut h, id, *subscribe);
                crate::duty::charge(&mut h, crate::duty::cost(x));
            }
            crate::door::take_answered(&mut h);
            min = min.min(crate::duty::balance(&h));
            if placed.is_none() && out_placing.len() == placing.len() {
                placed = Some(k - 1);
            }
            bump(&mut h);
        }
        crate::door::ROUND_WAITS.with(|w| w.borrow_mut().clear());
        crate::door::ROUND_PLACES.with(|f| f.set(false));
        crate::door::HANDOVER_STATIC.with(|f| f.set(false));
        (handover, rereads, placed, min)
    }
    let (handover, rereads, placed, min) = run(false);
    eprintln!("HAND-OVER 3 SLOTS SHORT: {handover} read(s) at the close, {rereads} re-read(s) of the handed-over copies after; the placing round's reads out {placed:?} wake-up(s) after its ask; lowest balance {} ms", min / 1000);
    let c = run(true);
    eprintln!("NEGATIVE CONTROL (b23b6ee: slots checked against those held): {} at the close, {} re-read(s) after; placing reads out {:?} wake-up(s) after; lowest {} ms", c.0, c.1, c.2, c.3 / 1000);
    assert!(c.0 >= 40 && c.3 < min, "control: the hand-over spends the bucket for slots it does not have ({c:?})");
    assert_eq!(handover, 3, "one read a free slot");
    assert_eq!(rereads, 11, "a kept copy the rounds ask is read again (never the page's last word for a decision) — 14 less the 3 followed");
    assert_eq!(placed, Some(0), "the placing round's reads go out in the run that asks them");
}

/// AT THE CAP, A RE-READ NEVER TAKES A PLACING ROUND's BAND (live k68-erase r3 on the spend-cap build, 12-21, fx at its
/// 8 slots + the inbox): after A's page closed the rounds re-read their unfollowed inputs ("5 + 1 + 3 + 2 + 4 read(s) not
/// followed", w19) down to the floor of the reads' budget, and the round placing C held its first reads w19–w22 ("held
/// for the duty budget … 3055 ms") — C added at w22, 4.5 min after its join, past the window. Here: a delegate at
/// `SUBS_MAX` holding 60 copies unfollowed; each wake-up its rounds re-read 40 of them; from the wake-up after the
/// first, a round placing a newcomer asks its two first reads. Counted: the wake-ups from that ask to both reads out,
/// and the re-reads sent. NEGATIVE CONTROL (`door::REREAD_DECISION`, b23b6ee's pacing: a re-read paced to the floor).
#[test]
fn at_the_cap_a_reread_never_takes_a_placing_rounds_band() {
    fn tagged(i: u32, t: u8) -> [u8; 32] {
        let mut id = [0u8; 32];
        id[..4].copy_from_slice(&i.to_le_bytes());
        id[31] = t;
        id
    }
    fn run(control: bool) -> (Option<u64>, usize) {
        let mut h = Secrets::default();
        identity::upkeep_set_clock(&mut h, 1_800_000_000);
        crate::door::NO_READ_PACE.with(|f| f.set(true));
        for i in 0..crate::door::SUBS_MAX as u32 {
            let id = tagged(i, 0x5B);
            let (out, _) = crate::door::issue(&mut h, vec![Io::Get { id, subscribe: true }]);
            crate::door::got(&mut h, &id, Some(b"state"));
            crate::door::take_answered(&mut h);
            crate::door::subscribed(&mut h, &id, out.iter().any(|x| matches!(x, Io::Get { subscribe: true, .. })));
        }
        // (60 decision inputs past the cap: read, not followed — held, unfollowed.)
        let copies: Vec<[u8; 32]> = (0..60u32).map(|i| tagged(i, 0xC0)).collect();
        for &id in &copies {
            let (out, _) = crate::door::issue(&mut h, vec![Io::Get { id, subscribe: true }]);
            assert!(out.iter().all(|x| matches!(x, Io::Get { subscribe: false, .. })), "past the cap: read, not followed");
            crate::door::got(&mut h, &id, Some(b"state"));
            crate::door::take_answered(&mut h);
        }
        crate::door::NO_READ_PACE.with(|f| f.set(false));
        crate::door::metered(&mut h, Vec::new());
        let bump = |h: &mut Secrets| {
            let w = identity::upkeep_wakeups(h) + 1;
            h.set_secret(identity::UPKEEP_WAKEUPS, &w.to_le_bytes());
        };
        bump(&mut h);
        bump(&mut h);
        crate::duty::set_balance_for_tests(&mut h, crate::duty::BURST_US);
        crate::door::REREAD_DECISION.with(|f| f.set(control));
        let placing = [tagged(1, 0xD1), tagged(2, 0xD1)];
        crate::door::ROUND_WAITS.with(|w| w.borrow_mut().extend(placing));
        crate::door::ROUND_PLACES.with(|f| f.set(true));
        let (mut placed, mut rereads) = (None, 0usize);
        let mut out_placing = BTreeSet::new();
        for k in 0..8u64 {
            let mut ask = crate::door::woke(&mut h).io;
            ask.extend(copies.iter().cycle().skip(k as usize * 40 % 60).take(40).map(|&id| Io::Get { id, subscribe: true }));
            if k >= 1 {
                ask.extend(placing.iter().filter(|id| !out_placing.contains(*id)).map(|&id| Io::Get { id, subscribe: true }));
            }
            let (out, _) = crate::door::issue(&mut h, ask);
            crate::door::metered(&mut h, Vec::new());
            for x in &out {
                let Io::Get { id, subscribe } = x else { continue };
                if copies.contains(id) {
                    rereads += 1;
                }
                if placing.contains(id) {
                    out_placing.insert(*id);
                }
                crate::door::got(&mut h, id, Some(b"state"));
                crate::door::subscribed(&mut h, id, *subscribe);
            }
            crate::door::take_answered(&mut h);
            if placed.is_none() && out_placing.len() == placing.len() {
                placed = Some(k - 1);
            }
            // (Two wake-ups a turn: every copy got past `FRESH` — each re-read a real one.)
            bump(&mut h);
            bump(&mut h);
        }
        crate::door::ROUND_WAITS.with(|w| w.borrow_mut().clear());
        crate::door::ROUND_PLACES.with(|f| f.set(false));
        crate::door::REREAD_DECISION.with(|f| f.set(false));
        (placed, rereads)
    }
    let (placed, rereads) = run(false);
    eprintln!("AT THE CAP: the placing round's reads out {placed:?} wake-up(s) after its ask; {rereads} re-read(s) sent");
    let c = run(true);
    eprintln!("NEGATIVE CONTROL (b23b6ee: re-reads paced to the floor): placing reads out {:?} wake-up(s) after; {} re-read(s) sent", c.0, c.1);
    assert!(c.0.is_none_or(|k| k >= 1), "control: the re-reads hold the placing round's reads ({c:?})");
    assert_eq!(placed, Some(0), "the placing round's reads go out in the run that asks them");
    assert!(rereads > 0, "the unfollowed inputs are still read again");
}

/// AT THE CAP, A PLACING ROUND's INPUTS ARE NOT READ AGAIN AT EVERY WAKE-UP (live k68-erase r3 on the spend-cap build
/// with the re-reads paced low, 12-21, fx at its 8 slots): the round placing C re-read its 5–7 unfollowed inputs at
/// every wake-up (w20 5, w21 7, w22 6 — ~0.5 s of the reads' ~0.6 s a minute), and C's first reads, its tails, were held
/// at the floor w19–w22: C added at w23, past the window. A copy got from the network this wake-up or the one before is
/// what `held` lets a decision read (`FRESH`); the door answers the round's ask from it too. Here: a delegate at
/// `SUBS_MAX`, the reads' budget near the floor, a minute between wake-ups; each wake-up the placing round asks its 8
/// unfollowed inputs and its 6 first reads. Counted: the wake-ups until all 6 first reads are out. NEGATIVE CONTROL
/// (`door::REREAD_EACH_RUN`, b23b6ee's door: each ask of an unfollowed copy read again).
#[test]
fn at_the_cap_a_placing_rounds_inputs_are_not_read_again_each_wake_up() {
    fn tagged(i: u32, t: u8) -> [u8; 32] {
        let mut id = [0u8; 32];
        id[..4].copy_from_slice(&i.to_le_bytes());
        id[31] = t;
        id
    }
    fn run(control: bool) -> (Option<u64>, usize) {
        let mut h = Secrets::default();
        let mut t = 1_800_000_000u64;
        identity::upkeep_set_clock(&mut h, t);
        crate::door::NO_READ_PACE.with(|f| f.set(true));
        for i in 0..crate::door::SUBS_MAX as u32 {
            let id = tagged(i, 0x5B);
            let (out, _) = crate::door::issue(&mut h, vec![Io::Get { id, subscribe: true }]);
            crate::door::got(&mut h, &id, Some(b"state"));
            crate::door::take_answered(&mut h);
            crate::door::subscribed(&mut h, &id, out.iter().any(|x| matches!(x, Io::Get { subscribe: true, .. })));
        }
        crate::door::NO_READ_PACE.with(|f| f.set(false));
        crate::door::metered(&mut h, Vec::new());
        let bump = |h: &mut Secrets, t: &mut u64| {
            let w = identity::upkeep_wakeups(h) + 1;
            h.set_secret(identity::UPKEEP_WAKEUPS, &w.to_le_bytes());
            *t += 60;
            identity::upkeep_set_clock(h, *t);
        };
        crate::door::REREAD_EACH_RUN.with(|f| f.set(control));
        let inputs: Vec<[u8; 32]> = (0..12u32).map(|i| tagged(i, 0xC0)).collect();
        let tails: Vec<[u8; 32]> = (0..4u32).map(|i| tagged(i, 0xD1)).collect();
        crate::door::ROUND_WAITS.with(|w| w.borrow_mut().extend(inputs.iter().chain(&tails).copied()));
        crate::door::ROUND_PLACES.with(|f| f.set(true));
        // (The inputs held unfollowed: read past the cap.)
        crate::door::NO_READ_PACE.with(|f| f.set(true));
        let (out, _) = crate::door::issue(&mut h, inputs.iter().map(|&id| Io::Get { id, subscribe: true }).collect());
        for x in &out {
            let Io::Get { id, .. } = x else { continue };
            crate::door::got(&mut h, id, Some(b"state"));
        }
        crate::door::take_answered(&mut h);
        crate::door::NO_READ_PACE.with(|f| f.set(false));
        // (The reads' budget spent to the floor by the close's reads: 95 decision reads of other copies, all sent.)
        let (out, _) = crate::door::issue(&mut h, (0..95u32).map(|i| Io::Get { id: tagged(i, 0xEE), subscribe: false }).collect());
        for x in &out {
            let Io::Get { id, .. } = x else { continue };
            crate::door::got(&mut h, id, Some(b"state"));
        }
        crate::door::take_answered(&mut h);
        crate::door::metered(&mut h, Vec::new());
        let (mut done, mut rereads) = (None, 0usize);
        let mut out_tails = BTreeSet::new();
        for k in 0..12u64 {
            bump(&mut h, &mut t);
            let mut ask = crate::door::woke(&mut h).io;
            ask.extend(inputs.iter().map(|&id| Io::Get { id, subscribe: true }));
            ask.extend(tails.iter().filter(|id| !out_tails.contains(*id)).map(|&id| Io::Get { id, subscribe: true }));
            let (out, _) = crate::door::issue(&mut h, ask);
            crate::door::metered(&mut h, Vec::new());
            for x in &out {
                let Io::Get { id, subscribe } = x else { continue };
                if inputs.contains(id) {
                    rereads += 1;
                }
                if tails.contains(id) {
                    out_tails.insert(*id);
                }
                crate::door::got(&mut h, id, Some(b"state"));
                crate::door::subscribed(&mut h, id, *subscribe);
            }
            crate::door::take_answered(&mut h);
            // (The round decides only when every input it reads is current at once — `held`.)
            if done.is_none() && inputs.iter().chain(&tails).all(|id| crate::door::held(&h, id).is_some()) {
                done = Some(k);
            }
        }
        crate::door::ROUND_WAITS.with(|w| w.borrow_mut().clear());
        crate::door::ROUND_PLACES.with(|f| f.set(false));
        crate::door::REREAD_EACH_RUN.with(|f| f.set(false));
        (done, rereads)
    }
    let (done, rereads) = run(false);
    eprintln!("A PLACING ROUND AT THE CAP: all its 12 inputs and 4 first reads current at once at wake-up {done:?}; {rereads} re-read(s) of its inputs in 12 wake-ups");
    let c = run(true);
    eprintln!("NEGATIVE CONTROL (b23b6ee: read again at each ask): all current at once at {:?}; {} re-read(s)", c.0, c.1);
    assert!(c.0.is_none(), "control: never all current at once — each wake-up's re-reads outrun the budget ({c:?})");
    assert!(done.is_some_and(|k| k <= 3), "all current at once within three wake-ups ({done:?})");
    assert!(rereads > 0, "the inputs still read again ({rereads})");
}

/// THE NODE's INBOX IS ALWAYS FOLLOWED (live k68-erase in the b429206 chain, 12-21, fx — 240 subscriptions taken, 221 of
/// them decision inputs): A's page closed, its held copies handed over, "83 kept unfollowed (no subscription to take)"
/// (w176) — the inbox among them, its copy the page's last word. The wake-ups read the inbox from that stale copy
/// (`node::wakeup` asks it only when not held): C's history asks, put 13:12:36, 13:13:36, 13:14:36, were opened only at
/// w178 (13:15:31), answered w179 (13:16:31) — after the probe's window (13:16:12): C never placed. Here: a delegate at
/// `SUBS_MAX`, a page that handed over 40 copies with the node's inbox among them, then gone; the wake-ups after.
/// Counted: whether the inbox holds a subscription (its changes notified) after the hand-over. NEGATIVE CONTROL
/// (`door::NO_INBOX_SLOT`, b429206's door): never — its changes reach the node only when some round reads it again.
#[test]
fn the_nodes_inbox_is_followed_whatever_the_subscriptions_held() {
    fn tagged(i: u32, t: u8) -> [u8; 32] {
        let mut id = [0u8; 32];
        id[..4].copy_from_slice(&i.to_le_bytes());
        id[31] = t;
        id
    }
    fn run(no_slot: bool) -> (bool, usize) {
        crate::door::NO_INBOX_SLOT.with(|f| f.set(no_slot));
        let mut h = Secrets::default();
        identity::upkeep_set_clock(&mut h, 1_800_000_000);
        crate::door::NO_READ_PACE.with(|f| f.set(true));
        for i in 0..crate::door::SUBS_MAX as u32 {
            let id = tagged(i, 0x5B);
            let (out, _) = crate::door::issue(&mut h, vec![Io::Get { id, subscribe: true }]);
            crate::door::got(&mut h, &id, Some(b"state"));
            crate::door::take_answered(&mut h);
            crate::door::subscribed(&mut h, &id, out.iter().any(|x| matches!(x, Io::Get { subscribe: true, .. })));
        }
        crate::door::NO_READ_PACE.with(|f| f.set(false));
        crate::door::metered(&mut h, Vec::new());
        let copies: Vec<[u8; 32]> = (0..40u32).map(|i| tagged(i, 0xC0)).collect();
        let inbox = copies[17];
        h.set_secret(identity::UPKEEP_INBOX, &inbox);
        crate::door::page_here(&mut h);
        let (out, _) = crate::door::issue(&mut h, copies.iter().map(|&id| Io::Get { id, subscribe: true }).collect());
        assert!(out.is_empty(), "a page open: nothing sent");
        for (id, st) in crate::door::page_said(&mut h, copies.iter().map(|&id| (id, Some(b"state".to_vec()))).collect()) {
            crate::door::got(&mut h, &id, st.as_deref());
        }
        crate::door::take_answered(&mut h);
        crate::door::metered(&mut h, Vec::new());
        let bump = |h: &mut Secrets| {
            let w = identity::upkeep_wakeups(h) + 1;
            h.set_secret(identity::UPKEEP_WAKEUPS, &w.to_le_bytes());
        };
        for _ in 0..crate::door::PAGE_AWAY {
            bump(&mut h);
        }
        let mut sent = 0;
        for _ in 0..4 {
            crate::duty::set_balance_for_tests(&mut h, crate::duty::BURST_US);
            // (As `node::wakeup`: the inbox asked where the door does not follow it.)
            let mut ask = crate::door::woke(&mut h).io;
            if !crate::door::followed(&h, &inbox) {
                ask.push(Io::Get { id: inbox, subscribe: true });
            }
            let (out, _) = crate::door::issue(&mut h, ask);
            crate::door::metered(&mut h, Vec::new());
            for x in &out {
                let Io::Get { id, subscribe } = x else { continue };
                sent += usize::from(*id == inbox);
                crate::door::got(&mut h, id, Some(b"state"));
                crate::door::subscribed(&mut h, id, *subscribe);
            }
            crate::door::take_answered(&mut h);
            bump(&mut h);
        }
        crate::door::NO_INBOX_SLOT.with(|f| f.set(false));
        (crate::door::followed(&h, &inbox), crate::door::subscriptions(&h))
    }
    let (followed, subs) = run(false);
    let control = run(true);
    eprintln!("THE NODE's INBOX after a hand-over at the cap: followed {followed} ({subs} subscriptions); NEGATIVE CONTROL (NO_INBOX_SLOT): followed {} ({} subscriptions)", control.0, control.1);
    assert!(!control.0, "control: at the cap the inbox is never followed ({control:?})");
    assert!(followed, "the node's inbox holds a subscription whatever the others take");
    assert!(subs <= crate::door::SUBS_LIMIT, "within freenet's limit ({subs})");
}

/// A DECISION NEVER READS A STALE UNFOLLOWED COPY (the class of the inbox's: k68-erase in the b429206 chain, fx at 240
/// subscriptions, 83 copies kept unfollowed at A's page's close). A delegate at `SUBS_MAX`; a page hands over a decision
/// input (here the account's own CARD — `history_round::card_step` writes owed names on it from the door's copy) and
/// closes; the network's card moves on. Counted: what the door answers a reader at the wake-ups after — never the
/// page's old copy — and, once the reader asks again (as `card_step` does when `door::held` says none), the network's
/// new state. NEGATIVE CONTROL (`door::NO_FRESH_RULE`, b429206's door): the old copy answered at every wake-up.
#[test]
fn a_decision_never_reads_a_stale_unfollowed_copy_at_the_cap() {
    fn tagged(i: u32, t: u8) -> [u8; 32] {
        let mut id = [0u8; 32];
        id[..4].copy_from_slice(&i.to_le_bytes());
        id[31] = t;
        id
    }
    fn run(any: bool) -> (usize, bool) {
        crate::door::NO_FRESH_RULE.with(|f| f.set(any));
        let mut h = Secrets::default();
        identity::upkeep_set_clock(&mut h, 1_800_000_000);
        crate::door::NO_READ_PACE.with(|f| f.set(true));
        for i in 0..crate::door::SUBS_MAX as u32 {
            let id = tagged(i, 0x5B);
            let (out, _) = crate::door::issue(&mut h, vec![Io::Get { id, subscribe: true }]);
            crate::door::got(&mut h, &id, Some(b"state"));
            crate::door::take_answered(&mut h);
            crate::door::subscribed(&mut h, &id, out.iter().any(|x| matches!(x, Io::Get { subscribe: true, .. })));
        }
        crate::door::NO_READ_PACE.with(|f| f.set(false));
        crate::door::metered(&mut h, Vec::new());
        let card = tagged(7, 0xCA);
        crate::door::page_here(&mut h);
        let (out, _) = crate::door::issue(&mut h, vec![Io::Get { id: card, subscribe: true }]);
        assert!(out.is_empty(), "a page open: nothing sent");
        for (id, st) in crate::door::page_said(&mut h, vec![(card, Some(b"card-old".to_vec()))]) {
            crate::door::got(&mut h, &id, st.as_deref());
        }
        crate::door::take_answered(&mut h);
        crate::door::metered(&mut h, Vec::new());
        let bump = |h: &mut Secrets| {
            let w = identity::upkeep_wakeups(h) + 1;
            h.set_secret(identity::UPKEEP_WAKEUPS, &w.to_le_bytes());
        };
        for _ in 0..crate::door::PAGE_AWAY {
            bump(&mut h);
        }
        // (The network's card moved on after the page's close.)
        let (mut stale, mut fresh) = (0usize, false);
        for _ in 0..4 {
            crate::duty::set_balance_for_tests(&mut h, crate::duty::BURST_US);
            let mut ask = crate::door::woke(&mut h).io;
            match crate::door::held(&h, &card) {
                Some(st) if st == b"card-old" => stale += 1,
                Some(st) if st == b"card-new" => fresh = true,
                Some(_) => {}
                // (The reader asks it again — `card_step`.)
                None => ask.push(Io::Get { id: card, subscribe: true }),
            }
            let (out, _) = crate::door::issue(&mut h, ask);
            crate::door::metered(&mut h, Vec::new());
            for x in &out {
                let Io::Get { id, subscribe } = x else { continue };
                crate::door::got(&mut h, id, Some(if *id == card { b"card-new".as_slice() } else { b"state".as_slice() }));
                crate::door::subscribed(&mut h, id, *subscribe);
            }
            crate::door::take_answered(&mut h);
            bump(&mut h);
        }
        crate::door::NO_FRESH_RULE.with(|f| f.set(false));
        (stale, fresh)
    }
    let (stale, fresh) = run(false);
    let control = run(true);
    eprintln!("A DECISION INPUT UNFOLLOWED AT THE CAP: the old copy answered {stale} wake-up(s), the network's new state read {fresh}; NEGATIVE CONTROL (NO_FRESH_RULE): old {} wake-up(s), new {}", control.0, control.1);
    assert!(control.0 >= 4 && !control.1, "control: the page's old copy answered every wake-up ({control:?})");
    assert_eq!(stale, 0, "the old copy is never a decision's");
    assert!(fresh, "read again, the network's state is the decision's");
}

/// A DECISION INPUT HANDED OVER AT A PAGE's CLOSE IS READ AS A DECISION ONCE ITS FIRST RUN IS PAST. Live k68-erase on
/// c265340 (12-21, fx, r5): A's page closed; its held copies' subscriptions went LOW at the first wake-up with no page
/// (`subscribe_later`), A's own inbox among them — held under the reserve — and kept LOW in WANTED, so the account
/// round's read of the inbox was held w31–w34 (balance 4813, 4270, 4239, 4632 ms) while C's history ask sat in it: C never
/// placed. Here: a delegate below the cap, a page that held 30 copies (the inbox one), then gone; the balance held where
/// fx's stood (4.6 s: under the reserve, over the floor); each wake-up the account round asks the inbox. Counted: the
/// wake-up its read goes out — 1 (the one after the hand-over's). NEGATIVE CONTROL (c265340's door): the inbox marked
/// LOW again at each later wake-up, as the kept word did — never read in the window.
#[test]
fn a_handed_over_decision_input_is_read_as_a_decision_after_its_first_run() {
    fn run(low_kept: bool) -> Option<u64> {
        let mut h = Secrets::default();
        identity::upkeep_set_clock(&mut h, 1_800_000_000);
        crate::door::page_here(&mut h);
        let copies: Vec<[u8; 32]> = (0..30u8).map(|i| [i; 32]).collect();
        let inbox = copies[7];
        let (out, _) = crate::door::issue(&mut h, copies.iter().map(|&id| Io::Get { id, subscribe: true }).collect());
        assert!(out.is_empty(), "a page open: nothing sent");
        for (id, st) in crate::door::page_said(&mut h, copies.iter().map(|&id| (id, Some(b"state".to_vec()))).collect()) {
            crate::door::got(&mut h, &id, st.as_deref());
        }
        crate::door::take_answered(&mut h);
        crate::door::metered(&mut h, Vec::new());
        let bump = |h: &mut Secrets| {
            let w = identity::upkeep_wakeups(h) + 1;
            h.set_secret(identity::UPKEEP_WAKEUPS, &w.to_le_bytes());
        };
        for _ in 0..crate::door::PAGE_AWAY {
            bump(&mut h);
        }
        let mut read = None;
        for k in 0..6u64 {
            crate::duty::set_balance_for_tests(&mut h, 4_600_000);
            let mut ask = crate::door::woke(&mut h).io;
            if k >= 1 && low_kept {
                crate::door::low([inbox]);
            }
            ask.push(Io::Get { id: inbox, subscribe: true });
            let (out, _) = crate::door::issue(&mut h, ask);
            crate::door::metered(&mut h, Vec::new());
            for x in &out {
                let Io::Get { id, subscribe } = x else { continue };
                if *id == inbox && read.is_none() {
                    read = Some(k);
                }
                crate::door::got(&mut h, id, Some(b"state"));
                crate::door::subscribed(&mut h, id, *subscribe);
            }
            crate::door::take_answered(&mut h);
            bump(&mut h);
        }
        read
    }
    let read = run(false);
    let control = run(true);
    eprintln!("HANDED-OVER INBOX: read at wake-up {read:?} after the close; NEGATIVE CONTROL (LOW kept): {control:?}");
    assert!(control.is_none(), "control: kept LOW, the inbox is never read under the reserve ({control:?})");
    assert_eq!(read, Some(1), "the inbox read goes out at the wake-up after the hand-over's");
}

/// NO RUN SENDS MORE THAN freenet's FOUR NETWORK OPERATIONS (v466 check, 12-08: fy's delegate 6EqC, at its first wake-up
/// after the page closed (w371), sent ONE output of ~50 GETs — the reads that waited on the page (`door::page_gone`), the
/// copies held from its word subscribed (`subscribe_later`), the versioned copies (`versioned::asks`) — and freenet
/// 0.2.146 refused 6 GETs and a SUBSCRIBE past `MAX_NETWORK_CONTRACT_OPS_PER_PARK` (4 a run), answering "not there" for
/// what exists). Here: 2 accounts, 6 spaces each; a login's page open — its first reads said, its copies held from its
/// word — then gone; wake-ups to rest. Every node call's output counted as freenet counts it (`run_all`): at most 4. And
/// NOTHING DROPPED: nothing left queued, every round ran, every NOT THERE a listed absent table.
/// NEGATIVE CONTROL (`door::NO_METER`, a6d986e's door): the same shape sends a run past 4.
#[test]
fn cost_gate_no_run_sends_more_than_freenets_four_network_operations() {
    fn shape() -> Gate {
        let mut g = Gate::with(2, 6);
        let members: Vec<[u8; 32]> = g.accts.iter().map(|a| a.member).collect();
        for m in &members {
            identity::upkeep_set_tick(&mut g.h, m);
        }
        crate::door::page_here(&mut g.h);
        g.page_on = true;
        g.wake();
        g.page_tick();
        g.page_tick();
        g.page_on = false;
        while crate::door::page_open(&g.h.m) {
            g.wake();
        }
        for _ in 0..6 {
            g.wake();
        }
        g
    }
    let g = shape();
    let most = g.run_all.iter().max_by_key(|r| r.1).copied().unwrap_or(("none", 0));
    let over: Vec<&(&str, usize)> = g.run_all.iter().filter(|r| r.1 > 4).collect();
    eprintln!("NETWORK OPERATIONS A RUN: {} run(s), the most {} (from {}), {} run(s) past 4", g.run_all.len(), most.1, most.0, over.len());
    assert!(over.is_empty(), "{} run(s) sent more than freenet's 4 network operations — the most {} (from {})", over.len(), most.1, most.0);
    let a: Vec<String> = g.accts.iter().flat_map(|a| a.spaces.iter().filter(|s| upkeep::inputs_of(&g.h.m, &a.member, &s.id).is_empty()).map(|s| hex(&s.id[..4]))).collect();
    assert!(a.is_empty(), "every space's round ran: {a:?}");
    assert!(g.unlisted().is_empty(), "every NOT THERE was a listed absent table (none refused): {:?}", g.unlisted());
    assert_eq!(crate::door::queued(&g.h.m), 0, "nothing left queued");
    // NEGATIVE CONTROL: a6d986e's door — every run's output sent as it is.
    crate::door::NO_METER.with(|f| f.set(true));
    let g = shape();
    crate::door::NO_METER.with(|f| f.set(false));
    let most = g.run_all.iter().map(|r| r.1).max().unwrap_or(0);
    eprintln!("NEGATIVE CONTROL (no limit): the most network operations in one run = {most}");
    assert!(most > 4, "control: the shape sends a run past 4 without the limit ({most})");
}

/// THE DELEGATE's SUBSCRIPTIONS STAY WITHIN freenet's 256 (`door::SUBS_MAX`): past it a contract that can change is
/// READ, not followed — and read again when asked (its copy never answered as current: nothing notifies it).
#[test]
fn the_door_never_takes_more_subscriptions_than_freenet_holds() {
    // (The subscription limit alone — its reads asked back to back in one minute, the duty budget's pacing apart.)
    crate::door::NO_READ_PACE.with(|f| f.set(true));
    let mut h = Secrets::default();
    let n = crate::door::SUBS_MAX + 20;
    let mut subscribed = 0;
    for i in 0..n {
        let mut id = [0u8; 32];
        id[..4].copy_from_slice(&(i as u32).to_le_bytes());
        id[31] = 0x5B;
        let (out, _) = crate::door::issue(&mut h, vec![Io::Get { id, subscribe: true }]);
        if out.iter().any(|x| matches!(x, Io::Get { subscribe: true, .. })) {
            subscribed += 1;
        }
        assert!(crate::door::got(&mut h, &id, Some(b"state")));
        crate::door::take_answered(&mut h);
        crate::door::subscribed(&mut h, &id, out.iter().any(|x| matches!(x, Io::Get { subscribe: true, .. })));
    }
    eprintln!("SUBSCRIPTIONS: {subscribed} taken for {n} contracts that can change (freenet's limit {})", crate::door::SUBS_LIMIT);
    assert_eq!(subscribed, crate::door::SUBS_MAX, "at most SUBS_MAX subscriptions");
    assert_eq!(crate::door::subscriptions(&h), crate::door::SUBS_MAX);
    // (One past the limit, asked again: answered from its copy while got this wake-up or the one before (`FRESH`, as
    // `held` reads it); past that, read again — never answered from a copy nothing notifies.)
    let mut id = [0u8; 32];
    id[..4].copy_from_slice(&((n - 1) as u32).to_le_bytes());
    id[31] = 0x5B;
    let (out, here) = crate::door::issue(&mut h, vec![Io::Get { id, subscribe: true }]);
    assert!(out.is_empty() && here.len() == 1, "got this wake-up: answered from its copy");
    let w = identity::upkeep_wakeups(&h) + 2;
    h.set_secret(identity::UPKEEP_WAKEUPS, &w.to_le_bytes());
    let (out, here) = crate::door::issue(&mut h, vec![Io::Get { id, subscribe: true }]);
    assert_eq!((out, here.len()), (vec![Io::Get { id, subscribe: false }], 0), "read again, not followed");
    // (A subscribed one asked again: answered from its copy.)
    let mut id0 = [0u8; 32];
    id0[31] = 0x5B;
    let (out, here) = crate::door::issue(&mut h, vec![Io::Get { id: id0, subscribe: true }]);
    assert!(out.is_empty() && here.len() == 1, "followed: answered from its copy");
}

/// SUBSCRIPTION PRIORITY (12-09, live k90 r1 on 5d54195: fx at the 240-subscription cap, C's node's re-read of A's key
/// operations "not followed"). An OWNER-SHAPE node — one account, 40 spaces, each catalog listing its rows (`files`) and
/// its history tail (`keys-history`) beside its acts and key operations: more contracts to follow than `SUBS_MAX`. The
/// slots go to the DECISION INPUTS first — every space's writers bag, acts (both) and key operations followed — the LOW ones
/// only to what the reserve leaves (`door::reserved`). CONTROL (`door::NO_WORTH`, 5d54195's door:
/// first come, first served): decision inputs left unfollowed.
#[test]
fn cost_gate_an_owner_shape_node_follows_its_decision_inputs_first() {
    fn run(control: bool) -> (usize, usize, [usize; 2], usize) {
        crate::door::NO_WORTH.with(|f| f.set(control));
        let mut g = Gate::shaped(1, 40, true);
        g.settle();
        crate::door::NO_WORTH.with(|f| f.set(false));
        let by = crate::door::subscriptions_by_worth(&mut g.h.m);
        let free = crate::door::SUBS_MAX - crate::door::reserved(&g.h.m);
        assert!(control || by[1] <= free, "the low ones within what the reserve leaves ({free}): {by:?}");
        let bag = |sp: &[u8; 32]| upkeep::id_of(&contract_keys::code_hash(BAG), &table::sealed_bag_address(sp, "writers"));
        let pub_acts = |s: &Sp| data::Open::new(TAIL, &s.keyops.key.verifying_key().to_bytes(), &table::table_name(&s.id, "pub-acts")).id_bytes();
        let decisions: Vec<[u8; 32]> = g.accts[0].spaces.iter().flat_map(|s| [bag(&s.id), s.acts.o.id_bytes(), s.keyops.o.id_bytes(), pub_acts(s)]).collect();
        let followed = decisions.iter().filter(|id| g.subs.contains(*id)).count();
        let read = g.ops.iter().map(|o| o.id).collect::<BTreeSet<_>>().len();
        eprintln!(
            "OWNER SHAPE ({}): {read} contract(s) read, {} subscribed — decision inputs {followed}/{} followed; held by worth [decision, low] = {by:?}",
            if control { "control: first come" } else { "by worth" },
            g.subs.len(),
            decisions.len()
        );
        (decisions.len(), followed, by, g.subs.len())
    }
    let (n, followed, by, subs) = run(false);
    assert!(subs <= crate::door::SUBS_MAX, "never past SUBS_MAX: {subs}");
    assert_eq!(by[0], subs, "with 40 spaces held, every slot reserved for decision inputs — no low one followed: {by:?}");
    assert_eq!(followed, n, "every space's writers bag, acts and key operations followed");
    // (The control's order of arrival is the reads' own, first come — not what the duty budget's pacing lets through: on
    // the ledger's refill re-measured 12-21 the budget let the decision inputs' reads through first, and first come
    // followed them all, 160/160.)
    crate::door::NO_READ_PACE.with(|f| f.set(true));
    let (n, followed, _, subs) = run(true);
    crate::door::NO_READ_PACE.with(|f| f.set(false));
    assert_eq!(subs, crate::door::SUBS_MAX, "control: the cap reached");
    assert!(followed < n, "control: first come, first served leaves decision inputs unfollowed ({followed}/{n})");
}


/// A SECRET WRITE on the node, at its worst (FOUNDATION §3 R7, measured 11-03: 6–12 ms — the store's own fsync).
const WRITE_MS_WORST: usize = 12;
/// THE HEAVIEST RUNS (freenet 0.2.146 KILLS a run past 5 s — "WASM execution timed out … epoch backstop" — and charges a
/// delegate's unprompted runs their wall time against its duty budget): each run's charged writes, the cost that
/// dominates a run on the node, and its time here — for a node of 20 accounts settling (every account's every space
/// run once: the heaviest wake-ups there are), and the owner's shape with its page open and asking a `Decide` of each
/// space every minute (the heaviest page requests). Each run's writes at their worst stay under half the 5 s.
#[test]
fn cost_gate_the_heaviest_runs_stay_far_under_freenets_five_seconds() {
    let top = |name: &str, t: &[(u128, usize)]| {
        let mut by_w: Vec<(u128, usize)> = t.to_vec();
        by_w.sort_by(|a, b| b.1.cmp(&a.1));
        let mut by_t: Vec<(u128, usize)> = t.to_vec();
        by_t.sort_by(|a, b| b.0.cmp(&a.0));
        eprintln!("{name}: {} runs; heaviest by charged writes (µs here, writes): {:?}; by time here: {:?}", t.len(), &by_w[..by_w.len().min(6)], &by_t[..by_t.len().min(6)]);
        by_w.first().map_or(0, |x| x.1)
    };
    let mut g = Gate::new(20);
    let made = g.h.timed.len();
    g.settle();
    let settle = top("20 accounts settling", &g.h.timed[made..]);
    eprintln!("its journal at the end: {} entries, {} B", g.h.journal.len(), g.h.journal.bytes());
    DECIDES.with(|d| d.set(true));
    let (o, _) = owner_shape(16, 12);
    DECIDES.with(|d| d.set(false));
    let owner = top("owner shape, a Decide of each space every minute", &o.h.timed[1..]);
    let worst = settle.max(owner);
    eprintln!("the heaviest run: {worst} charged writes — {} ms at {WRITE_MS_WORST} ms a write", worst * WRITE_MS_WORST);
    assert!(worst * WRITE_MS_WORST <= 2500, "a run whose writes alone may take {} ms: bound its work", worst * WRITE_MS_WORST);
}

/// A PAGE's BURST, THEN THE WAKE-UP's RESERVE (live l5 on fc59ff0, fx 12-20: k90's page sent 35 requests at 01:39:58 and
/// freenet skipped this delegate's next wake-up, 01:40:20 — the ledger had admitted background at its reserve). A page's
/// requests are free; each WRITE the page makes to a feed this node follows comes back as a NOTIFICATION, which freenet
/// charges in full. 35 requests, each followed by the page's write of a followed feed (one space's acts): the ledger
/// must fall by at least what freenet charges those notifications (each its run, an instance and its commit — every run
/// a fresh instance, as freenet's are), and a background write the wake-up after it would admit is HELD once freenet's
/// bucket after it would be under the reserve. CONTROL (`duty::NOTIFIED_CARRIED`, fc59ff0's ledger): a notification is
/// carried, lost with its instance — the ledger never falls, and the write goes, freenet's bucket under the reserve.
#[test]
fn a_page_bursts_notifications_are_charged_and_the_wake_ups_reserve_kept() {
    fn run(control: bool) -> (usize, i64, i64, bool) {
        crate::duty::NOTIFIED_CARRIED.with(|f| f.set(control));
        let mut g = Gate::with(2, 2);
        crate::door::page_here(&mut g.h);
        g.page_on = true;
        g.settle();
        // (A followed feed the page writes: a space's acts — a decision input, subscribed.)
        let (ai, si) = (0..g.accts.len()).flat_map(|a| (0..g.accts[a].spaces.len()).map(move |s| (a, s))).find(|(a, s)| g.subs.contains(&g.accts[*a].spaces[*s].acts.o.id_bytes())).expect("a space's acts followed");
        let piece = Io::Put { code: crate::upkeep::Code::Piece, params: vec![7; 32], state: vec![0; 16 * 1024] };
        let c = crate::duty::cost(&piece);
        let start = crate::duty::RESERVE_US + c + 400_000;
        crate::duty::set_balance_for_tests(&mut g.h.m, start);
        let per = crate::duty::run_us("notified") + crate::duty::INSTANCE_US + crate::duty::FLUSH_US;
        let mut notified = 0;
        for i in 0..35 {
            g.page_request();
            crate::duty::fresh_instance_for_tests();
            let did = g.accts[ai].p.id();
            g.accts[ai].spaces[si].acts.put(&format!("b{i}"), &json!({ "act": "named", "did": did, "at": 3 + i }).to_string());
            let Gate { net, accts, .. } = &mut g;
            net.seed_tail(&accts[ai].spaces[si].acts.o);
            notified += g.net.st.iter().filter(|(id, st)| g.subs.contains(*id) && g.seen.get(*id) != Some(*st)).count();
            g.notify();
            crate::duty::fresh_instance_for_tests();
        }
        let ledger = crate::duty::balance(&g.h.m);
        // (Freenet's bucket: at least the start less each notification's charge.)
        let freenet = start - notified as i64 * per;
        // THE WAKE-UP after it: a background write, paced.
        crate::duty::set_free(false);
        crate::door::background(std::slice::from_ref(&piece), false);
        let out = crate::door::paced(&mut g.h, vec![piece.clone()]);
        crate::duty::NOTIFIED_CARRIED.with(|f| f.set(false));
        (notified, ledger, freenet, !out.is_empty())
    }
    let (n, ledger, freenet, went) = run(false);
    eprintln!("BURST: {n} notification(s); ledger {} ms, freenet's bucket ≤ {} ms; the wake-up's background write went: {went}", ledger / 1000, freenet / 1000);
    let control = run(true);
    eprintln!("NEGATIVE CONTROL (notifications carried): {} notification(s); ledger {} ms, freenet's bucket ≤ {} ms; the write went: {}", control.0, control.1 / 1000, control.2 / 1000, control.3);
    assert!(n >= 35, "each write of the page notified this node: {n}");
    assert!(control.1 > control.2 && control.3, "control: the ledger above freenet's bucket and the write admitted ({control:?})");
    assert!(ledger <= freenet, "the ledger ({} ms) above freenet's bucket ({} ms): the burst's notifications not charged", ledger / 1000, freenet / 1000);
    assert!(!went, "the wake-up's background went past the reserve after the burst");
}
