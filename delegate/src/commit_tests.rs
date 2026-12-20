//! A RUN KILLED AFTER EACH PREFIX OF ITS WRITES (`commit`): freenet 0.2.146 kills a run past 5 s, and the kill lands
//! between two of the flush's host calls as readily as anywhere. For every k — none of the run's host calls kept, 1,
//! 2, … all — the next run begins (`commit::load`: the journal over the store) and its state and decisions are checked:
//! the run's OLD state or its NEW one, never a mix.

use crate::commit::{self, Journal, Store};
use crate::testhost::Map;
use crate::upkeep::{Io, Reply};
use craftworks_identity::Host;
use std::collections::BTreeMap;

impl Store for Map {
    fn stored(&self, key: &[u8]) -> Option<Vec<u8>> {
        self.0.get(key).cloned()
    }
    fn keep(&mut self, key: &[u8], value: &[u8]) {
        self.0.insert(key.to_vec(), value.to_vec());
    }
}

/// A NODE's store as its delegate reads it: the secrets, the journal over them.
#[derive(Clone, Default)]
struct Node {
    m: Map,
    j: Journal,
}
impl Node {
    /// The node after a restart (or the next run): the journal read from the store.
    fn of(m: Map) -> Node {
        let j = commit::load(&m);
        Node { m, j }
    }
    /// Every key as read (the journal itself apart) — a door's copy only where its entry names it Held (`door::held`:
    /// nothing reads it otherwise).
    fn state(&self) -> BTreeMap<Vec<u8>, Vec<u8>> {
        let all: BTreeMap<Vec<u8>, Vec<u8>> = self.m.0.keys().chain(self.j.keys()).filter(|k| !commit::is_journal(k)).map(|k| (k.clone(), commit::view(&self.m, &self.j, k).unwrap())).collect();
        all.into_iter()
            .filter(|(k, _)| match k.strip_prefix(b"door/h/".as_slice()).and_then(|id| <[u8; 32]>::try_from(id).ok()) {
                Some(id) => crate::door::held(&Run { node: self, pending: BTreeMap::new() }, &id).is_some(),
                None => true,
            })
            .collect()
    }
}

/// A RUN as the node runs it (`lib.rs`): every write held back, every read seeing it over the journal over the store.
struct Run<'a> {
    node: &'a Node,
    pending: BTreeMap<Vec<u8>, Vec<u8>>,
}
impl Host for Run<'_> {
    fn get_secret(&self, key: &[u8]) -> Option<Vec<u8>> {
        self.pending.get(key).cloned().or_else(|| commit::view(&self.node.m, &self.node.j, key))
    }
    fn set_secret(&mut self, key: &[u8], value: &[u8]) -> bool {
        self.pending.insert(key.to_vec(), value.to_vec());
        true
    }
}
/// What a run writes, run over `node`.
fn run(node: &Node, f: impl FnOnce(&mut Run)) -> BTreeMap<Vec<u8>, Vec<u8>> {
    let mut r = Run { node, pending: BTreeMap::new() };
    f(&mut r);
    r.pending
}

/// The store a KILLED run leaves: its first `left` host calls kept, none after.
struct Killed {
    m: Map,
    left: usize,
    made: usize,
}
impl Store for Killed {
    fn stored(&self, key: &[u8]) -> Option<Vec<u8>> {
        self.m.0.get(key).cloned()
    }
    fn keep(&mut self, key: &[u8], value: &[u8]) {
        self.made += 1;
        if self.left > 0 {
            self.left -= 1;
            self.m.0.insert(key.to_vec(), value.to_vec());
        }
    }
}
/// `writes` flushed onto `node`, killed after `k` host calls: the node the next run finds.
fn killed(node: &Node, writes: &BTreeMap<Vec<u8>, Vec<u8>>, k: usize, spare: bool) -> Node {
    let mut s = Killed { m: node.m.clone(), left: k, made: 0 };
    let mut j = node.j.clone();
    commit::flush(&mut s, &mut j, writes.clone(), spare, true);
    Node::of(s.m)
}

/// What a round asking `id` is told by the door, in the next run: `Some(answer)` answered from its copy; `None` —
/// still out (asked, its answer on its way).
fn door_answer(node: &Node, id: &[u8; 32]) -> Option<Option<Vec<u8>>> {
    let mut r = Run { node, pending: BTreeMap::new() };
    let (out, here) = crate::door::issue(&mut r, vec![Io::Get { id: *id, subscribe: false }]);
    match here.as_slice() {
        [Reply::Got { state, .. }] => Some(state.clone()),
        [] => {
            assert!(out.is_empty(), "asked again: {out:?}");
            None
        }
        other => panic!("{other:?}"),
    }
}

/// THE DOOR's HELD COPY (`door/e/<id>` = Held names `door/h/<id>`; 'e' < 'h'): a GET answered — its copy and its
/// entry, one run's writes — killed after each prefix of the flush's host calls. The next run must be told the answer,
/// or find it still out; never "not there". Then a second answer of the same read (a changed copy) the same way.
/// NEGATIVE CONTROL: the flush as it was (key order, no journal) — a kill after `door/e` keeps the entry Held without
/// its copy, and the read answers "not there".
#[test]
fn a_run_killed_after_any_prefix_of_its_writes_leaves_the_door_old_or_new() {
    let id = [0xD0; 32];
    let copy = b"the contract's state".to_vec();
    // An ask out: its entry Asked, listed — a run of its own, committed.
    let mut base = Node::default();
    let mut out = Vec::new();
    let w = run(&base, |r| out = crate::door::issue(r, vec![Io::Get { id, subscribe: false }]).0);
    assert_eq!(out.len(), 1, "sent");
    commit::flush(&mut base.m, &mut base.j, w, false, true);
    let base = Node::of(base.m);
    assert_eq!(door_answer(&base, &id), None, "control: before its answer, still out");
    // ITS ANSWER's RUN: what it writes.
    let writes = run(&base, |r| assert!(crate::door::got(r, &id, Some(&copy))));
    assert!(writes.len() >= 2, "an answer writes its copy and its entry: {:?}", writes.keys().map(|k| String::from_utf8_lossy(k).to_string()).collect::<Vec<_>>());
    let mut whole = base.clone();
    let n = commit::flush(&mut whole.m, &mut whole.j, writes.clone(), false, true);
    let whole = Node::of(whole.m);
    assert_eq!(door_answer(&whole, &id), Some(Some(copy.clone())), "control: the whole flush answers from the copy");
    for k in 0..=n {
        let next = killed(&base, &writes, k, false);
        let st = next.state();
        assert!(st == base.state() || st == whole.state(), "killed after {k} of {n} host calls: neither the old state nor the new");
        let said = door_answer(&next, &id);
        assert!(said.is_none() || said == Some(Some(copy.clone())), "killed after {k} of {n}: the read is told {said:?}");
    }
    eprintln!("door h/e: the answer's run commits in {n} host call(s)");
    // NEGATIVE CONTROL: unjournaled, some prefix answers "not there".
    let n0 = commit::flush_unjournaled(&mut Map(base.state().into_iter().collect()), writes.clone());
    let wrong: Vec<usize> = (0..=n0)
        .filter(|&k| {
            // (The flush before: no journal — the same state, each key in its own secret.)
            let mut s = Killed { m: Map(base.state().into_iter().collect()), left: k, made: 0 };
            commit::flush_unjournaled(&mut s, writes.clone());
            door_answer(&Node { m: s.m, j: Journal::default() }, &id) == Some(None)
        })
        .collect();
    assert!(!wrong.is_empty(), "control: the unjournaled flush, killed mid-way, must answer the read 'not there'");
    eprintln!("unjournaled ({n0} writes), killed after {wrong:?} write(s): the read answered 'not there'");
}

/// RUN AFTER RUN, EACH KILLED AFTER EVERY PREFIX: a seeded sequence of runs over a few dozen keys — runs that change
/// many keys, one key, nothing, keys written back to an EARLIER value, and values big enough that the journal passes
/// its bound and writes its oldest entries out — and at every step, every kill point: the next run finds the old state
/// or the new, exactly as the journal's one write decides. Then the sequence goes on from the whole flush.
#[test]
fn runs_killed_at_every_write_never_leave_a_mix() {
    let keys: Vec<Vec<u8>> = (0..400u16).map(|i| format!("k/{i}").into_bytes()).collect();
    let mut seed = 0x2545F4914F6CDD1Du64;
    let mut rnd = move |n: u64| {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        seed % n
    };
    let mut node = Node::default();
    let (mut kills, mut evicted, mut runs, mut compactions) = (0, 0, 0, 0);
    for _ in 0..800 {
        let size = [0, 1, 1, 2, 3, 5, 9, 30][rnd(8) as usize];
        let mut writes = BTreeMap::new();
        for _ in 0..size {
            let len = [0, 1, 3, 600, 9000][rnd(5) as usize];
            let fill = rnd(3) as u8;
            writes.insert(keys[rnd(keys.len() as u64) as usize].clone(), vec![fill; len]);
        }
        let old = node.state();
        // (A run that may spend compacts at `SEG_SOFT` segments; one that may not, at `SEG_HARD`.)
        let spare = rnd(3) == 0;
        let mut whole = node.clone();
        let segs = whole.j.segments();
        let n = commit::flush(&mut whole.m, &mut whole.j, writes.clone(), spare, true);
        if whole.j.segments() < segs + 1 && n > 0 {
            compactions += 1;
        }
        let flushed = whole.j.clone();
        let whole = Node::of(whole.m);
        assert!(flushed.segments() == whole.j.segments() && flushed.len() == whole.j.len() && flushed.keys().all(|k| flushed.get(k) == whole.j.get(k)), "the journal read back is the one written");
        let new = whole.state();
        evicted += whole.m.0.keys().filter(|k| !commit::is_journal(k) && !node.m.0.contains_key(*k)).count();
        // (Every call before the commit is a journal entry written out — what the journal said; the commit — a segment or
        // the base, the last call — makes the new state.)
        let mut seen_new = false;
        for k in 0..=n {
            let st = killed(&node, &writes, k, spare).state();
            if st == new && (k > 0 || n == 0) {
                seen_new = true;
            } else {
                assert!(!seen_new, "a kill after {k} of {n} host calls went back to the old state");
                assert_eq!(st, old, "a kill after {k} of {n} host calls left a state that is neither old nor new");
            }
            kills += 1;
        }
        assert!(seen_new || old == new, "no kill point gave the new state");
        assert!(n == 0 || new != old || writes.is_empty(), "a commit changed nothing it was asked to");
        node = whole;
        runs += 1;
    }
    eprintln!("{runs} runs: {kills} kill points checked; {evicted} keys written out of the journal; {compactions} compactions; {} segments now", node.j.segments());
    assert!(evicted > 50, "the journal passed its bound and wrote entries out");
    assert!(compactions > 20, "the journal compacted");
    let slots = node.m.0.keys().filter(|k| k.starts_with(b"identity_upkeep/journal/s/")).count() as u64;
    assert!(slots <= commit::SEG_HARD, "the segments are a ring: {slots} slots");
}
