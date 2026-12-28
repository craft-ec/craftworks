//! THE FINDINGS: one focused test for each fault the simulation found.

use super::*;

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
pub(crate) fn heads_resolved_with(concurrent: bool, down: Option<usize>, writer: Option<usize>) -> (usize, usize, Option<String>) {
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
