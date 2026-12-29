//! WHAT ONLY A PAGE DECIDED, the node's now.

use super::*;

// ---- G2c PHASE 2: WHAT ONLY A PAGE DECIDED, THE NODE's NOW (each: fails with the decision off, passes on, its control) ----

/// The lower of A and B by member (whose node resolves concurrent heads at once), and the other.
pub(crate) fn lower_of_a_b(people: &People) -> (usize, usize) {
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
    pub(crate) static LOOK_NOT_WRITE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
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

/// THE RECORD OF A DEPARTURE IS THE OTHERS' (`account::departed_row`): B's own feeds already hold a row of where B's device
/// stands, naming far more, when B is removed; the record every node ends with is what the others found.
#[test]
fn a_departure_record_is_the_others_word() {
    let people = People::new();
    let acts = [json!({ "act": "added", "did": people.did(1), "at": 10 }), json!({ "act": "added", "did": people.did(2), "at": 11 })];
    let name = |t: &str| table::table_name(&SPACE, t);
    let mut w = world(&people, &acts, &[1, 2]);
    let mut c = Count::default();
    settle(&mut w, &people, &mut c, &[]);
    let b = w.nodes[1].member;
    let says = json!({ "did": people.did(1), "heads": { name("tables"): 9999, name("chat"): 9999, name("pub-keyops"): 9999 }, "at": 5 }).to_string();
    let mut k = Feed::new(&w.nodes[1].key.clone(), &name("pub-keyops"), &name("pub-keyops"), &[]);
    k.o.public = true;
    if let Some(st) = w.net.st.get(&k.o.id_bytes()).cloned() {
        k.o.absorb(&st);
    }
    k.put(&craftworks_rules::members::departed_key(&b), &says);
    w.net.seed_tail(&k.o);
    let _ = identity::upkeep_sign_space(&mut w.nodes[1].h, &b, &k.o.params, k.o.seq(), &[0; 32]);
    settle(&mut w, &people, &mut c, &[]);
    w.acts.push((format!("a{}", w.acts.len()), json!({ "act": "remove", "did": people.did(1), "at": 20 })));
    write_acts(&mut w);
    settle(&mut w, &people, &mut c, &[people.member(1)]);
    assert_eq!(departures_recorded(&w, &people, &[1]), None, "recorded");
    for n in [0, 2] {
        let mut o = data::Open::new(TAIL, &w.nodes[n].member, &name("pub-departed"));
        o.public = true;
        o.absorb(w.net.st.get(&o.id_bytes()).expect("written by each node"));
        let Ok(data::Step::Ready(rows)) = o.opened() else { panic!("a public feed opens") };
        let said: Vec<Vec<u8>> = rows.values().filter_map(|e| craftworks_feed::open(e)?.value).collect();
        assert!(!said.is_empty() && !said.iter().any(|v| String::from_utf8_lossy(v).contains("9999")), "node {n}: what the others found, {:?}", said.iter().map(|v| String::from_utf8_lossy(v).into_owned()).collect::<Vec<_>>());
    }
}

/// A PERSON REMOVED AND LET IN AGAIN, the others' nodes away: B's own node leaves the record of where its own device stood
/// as the others wrote it (`Reading::stood`: its own word of itself counts for nobody) and comes to rest. Before
/// (`OWN_STANDS`): it made the short record whole in its own feed, read the others' short one again, and so on without
/// end, every write a run on every node (29 Dec 2026, private nodes: over 13 minutes, until stopped).
#[test]
fn a_person_let_in_again_does_not_write_their_own_departure_over_and_over() {
    use crate::upkeep::keys_round::{NO_STANDS, OWN_STANDS};
    let people = People::new();
    let before = [json!({ "act": "added", "did": people.did(1), "at": 10 }), json!({ "act": "added", "did": people.did(2), "at": 11 })];
    let name = |t: &str| table::table_name(&SPACE, t);
    let run = |own: bool| {
        let mut w = world(&people, &before, &[1, 2]);
        let mut c = Count::default();
        settle(&mut w, &people, &mut c, &[]);
        // (Removed, the record short; let in again.)
        NO_STANDS.with(|f| f.set(true));
        for act in [json!({ "act": "remove", "did": people.did(1), "at": 20 }), json!({ "act": "added", "did": people.did(1), "at": 30 })] {
            w.acts.push((format!("a{}", w.acts.len()), act));
            write_acts(&mut w);
            settle(&mut w, &people, &mut c, &[]);
        }
        NO_STANDS.with(|f| f.set(false));
        assert_eq!(holds_its_keys(&w, &people), None, "B is back");
        OWN_STANDS.with(|f| f.set(own));
        w.down = [0, 2].into();
        let b = w.nodes[1].member;
        crate::upkeep::mark(&mut w.nodes[1].h, vec![(b, SPACE)]);
        let mut c = Count::default();
        let seq = |w: &World| {
            let mut o = data::Open::new(TAIL, &b, &name("pub-keyops"));
            o.public = true;
            w.net.st.get(&o.id_bytes()).map(|st| o.absorb(st));
            o.seq()
        };
        let was = seq(&w);
        settle(&mut w, &people, &mut c, &[]);
        OWN_STANDS.with(|f| f.set(false));
        (seq(&w) - was, c.violations.iter().filter(|v| v.contains("never reached")).count())
    };
    assert_eq!(run(false), (0, 0), "nothing of its own to add, and at rest");
    let (steps, unrest) = run(true);
    eprintln!("CONTROL: {steps} steps, {unrest}");
    assert!(steps > 20 && unrest > 0, "the control: {steps} steps, never at rest ({unrest})");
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

/// A KEY STEP FREENET LOST IS FOUND BY ITS OWN COPY AND PUT FOR EVERYONE (28 Dec 2026, private nodes: "Broadcast queue
/// full", a step never sent again, whoever waited on it waited for good).
/// C, listed and added by A, whose step doing it was lost on the way, A and B away (C can't enter by itself: `NO_ENTER`):
/// C's node looks for the next step of each feed, reads the copy, is placed, and PUTs it as the feed — the network has
/// it; and before that it NAMED its own step on the work list. Off (45ae63c4): not placed, for good.
/// `named`: everybody placed, a step of A's lost, nothing waiting on it — nobody would look; named on the list, B's node
/// reads the copy and PUTs it. Off (the item of a kind no build knew): it stays lost.
#[test]
fn a_lost_key_step_is_found_by_its_copy_and_put_for_everyone() {
    let people = People::new();
    let run = |named: bool, off: bool| {
        let mut w = world(&people, &[json!({ "act": "added", "did": people.did(1), "at": 10 })], &[1]);
        w.net.keep_history = true;
        let mut count = Count::default();
        settle(&mut w, &people, &mut count, &[]);
        w.acts.push((format!("a{}", w.acts.len()), json!({ "act": "added", "did": people.did(2), "at": 11 })));
        write_acts(&mut w);
        writer(&mut w, &people, 2);
        if !named {
            w.down = [2].into_iter().collect();
        }
        settle(&mut w, &people, &mut count, &[]);
        // (The feed taken back a step on the network and wherever it was told; the step's own copy stays.)
        let feed = data::Open::new(TAIL, &w.nodes[0].member, &table::table_name(&SPACE, "pub-keyops"));
        let id = feed.id_bytes();
        let seq = |st: &[u8]| crate::versioned::seq_of(&feed.params, st).expect("a tail");
        let last = seq(&w.net.st[&id]);
        let before = w.net.history[&id].iter().rfind(|s| seq(s) < last).expect("a step before").clone();
        w.net.st.insert(id, before.clone());
        for n in &mut w.nodes {
            crate::door::notified(&mut n.h, &id, &before);
            n.told.insert(id, before.clone());
        }
        w.down = (if named { vec![0] } else { vec![0, 1] }).into_iter().collect();
        crate::decide::NO_ENTER.with(|f| f.set(true));
        crate::upkeep::keys_round::NO_FEEDS_AGAIN.with(|f| f.set(off));
        let list = crate::work::list_address(&SPACE);
        if named {
            let item = if off { crate::work::Item::new("unknown", "x", &[]) } else { crate::upkeep::keys_round::step_item(&w.nodes[0].member, last, 0) };
            w.net.answer(&crate::work::post(&list, &crate::work::Entry::Item(item), crate::work::Seal::Open(&SPACE)));
        }
        settle(&mut w, &people, &mut count, &[]);
        settle(&mut w, &people, &mut count, &[]);
        crate::upkeep::keys_round::NO_FEEDS_AGAIN.with(|f| f.set(false));
        crate::decide::NO_ENTER.with(|f| f.set(false));
        let listed = crate::work::read(&list, &w.net.st[&crate::testnet::id(BAG, &list)], &crate::work::Keys::Space(&SPACE, &[]));
        let said = listed.open.values().any(|i| i.kind == crate::upkeep::keys_round::STEP_ITEM && i.target.starts_with(&hex(&w.nodes[2].member)));
        (seq(&w.net.st[&id]) == last, identity::upkeep_placed(&w.nodes[2].h, &w.nodes[2].member, Some(SPACE)), said)
    };
    assert_eq!(run(false, false), (true, Some(true), true), "found, C placed, the feed whole again; its own step named");
    assert_eq!(run(false, true), (false, Some(false), false), "before: never");
    assert!(run(true, false).0, "named by its writer: found and put");
    assert!(!run(true, true).0, "before: nobody looks");
}

/// THE ACT LETTING ONE IN AGAIN, LOST ON THE WAY, IS FOUND BY THE ONE IT NAMES (29 Dec 2026, private nodes: A's acts one
/// step short on C's node for good, its login program new and so without the copies the one before had read: "not on
/// its list", a space only known of, and nothing asked). C, added by A, that act's step lost on every node; C's list
/// holds the space as KNOWN: its node looks for the next step of the list's feeds, reads the copy, says `listed`, and
/// the network has the step again. Off: `not-listed`, for good.
/// `lost` false — C not added at all, the same to its node: `not-listed`, and it stops looking.
#[test]
fn a_lost_act_is_found_by_the_one_it_lets_in() {
    use craftworks_rules::steps::{LISTED, NOT_LISTED};
    let people = People::new();
    let run = |lost: bool, off: bool| {
        let mut w = world(&people, &[json!({ "act": "added", "did": people.did(1), "at": 10 })], &[1]);
        let mut count = Count::default();
        // (Nothing looked for before the step is lost.)
        crate::upkeep::keys_round::NO_FEEDS_AGAIN.with(|f| f.set(true));
        settle(&mut w, &people, &mut count, &[]);
        let feed = data::Open::new(TAIL, &w.nodes[0].member, &blinded("acts"));
        let id = feed.id_bytes();
        let seq = |st: &[u8]| crate::versioned::seq_of(&feed.params, st).expect("a tail");
        let before = w.net.st[&id].clone();
        if lost {
            w.acts.push((format!("a{}", w.acts.len()), json!({ "act": "added", "did": people.did(2), "at": 11 })));
            write_acts(&mut w);
        }
        let last = seq(&w.net.st[&id]);
        // (Taken back a step on the network and wherever it was told; the step's own copy stays. C's node: a new login
        // program, looking from the start; its page heard it asked for once.)
        w.net.st.insert(id, before.clone());
        for n in &mut w.nodes {
            crate::door::notified(&mut n.h, &id, &before);
            n.told.insert(id, before.clone());
        }
        w.down = [0, 1, 3].into_iter().collect();
        let node = &mut w.nodes[2];
        let (me, mut ms) = identity::upkeep_mandate(&node.h, &node.member).expect("its mandate");
        ms.iter_mut().for_each(|m| m.state = identity::MANDATE_KNOWN.to_vec());
        identity::upkeep_set_mandate(&mut node.h, &node.member, &me, &ms);
        crate::upkeep::keys_round::list_looked_for_tests(&mut node.h, &node.member, &SPACE, true);
        let since = identity::upkeep_decided(&node.h, &node.member).iter().map(|d| d.seq).max().unwrap_or(0);
        page_looks(&mut w, 2);
        crate::upkeep::keys_round::NO_FEEDS_AGAIN.with(|f| f.set(off));
        for _ in 0..12 {
            // (Nothing arrives, no page asks: its turns come by themselves.)
            settle(&mut w, &people, &mut count, &[]);
        }
        crate::upkeep::keys_round::NO_FEEDS_AGAIN.with(|f| f.set(false));
        let n = &mut w.nodes[2];
        let said = identity::upkeep_decided(&n.h, &n.member).into_iter().filter(|d| d.space == SPACE && d.seq > since && [LISTED, NOT_LISTED].contains(&d.step.as_str())).max_by_key(|d| d.seq).map(|d| d.step);
        let looked = crate::upkeep::keys_round::list_looked_for_tests(&mut n.h, &n.member, &SPACE, false);
        (seq(&w.net.st[&id]) == last, said.as_deref() == Some(LISTED), looked)
    };
    let (whole, listed, _) = run(true, false);
    assert!(whole && listed, "found: on the list, the feed whole again: {whole} {listed}");
    let (whole, listed, _) = run(true, true);
    assert!(!whole && !listed, "before: never: {whole} {listed}");
    let (_, listed, looked) = run(false, false);
    assert!(!listed && looked > 0 && looked <= crate::upkeep::keys_round::LIST_PASSES as u32, "not let in: looked for {looked} times, and no more");
}
