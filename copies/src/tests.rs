use super::*;
use std::collections::HashMap;

/// A node: this delegate's store, the contracts it holds, its clock.
#[derive(Default)]
struct Node {
    store: HashMap<Vec<u8>, Vec<u8>>,
    here: HashMap<Id, Vec<u8>>,
    now: u64,
}
impl Host for Node {
    fn get(&self, k: &[u8]) -> Option<Vec<u8>> {
        self.store.get(k).cloned()
    }
    fn set(&mut self, k: &[u8], v: &[u8]) -> bool {
        self.store.insert(k.to_vec(), v.to_vec());
        true
    }
    fn remove(&mut self, k: &[u8]) {
        self.store.remove(k);
    }
    fn held(&self, id: &Id) -> Option<Vec<u8>> {
        self.here.get(id).cloned()
    }
    fn now(&self) -> u64 {
        self.now
    }
}
const CODE: &[u8] = b"a contract's code";
const SITE: &str = "craftworks";
fn made(n: u16) -> (Id, Vec<u8>) {
    let params = n.to_le_bytes().to_vec();
    (contract_keys::instance(&contract_keys::code_hash(CODE), &params), params)
}
fn hand(h: &mut Node, list: &str, rank: u8, add: bool, ns: &[u16]) {
    let ids = ns.iter().map(|n| made(*n).0).collect();
    loop {
        let Answer::Wanted { ids: want } = serve(h, SITE, Request::Hand { list: list.into(), rank, add, root: None, ids: if add { ns.iter().map(|n| made(*n).0).collect() } else { Vec::clone(&ids) } }) else { panic!("handed") };
        if want.is_empty() {
            return;
        }
        for n in ns {
            let (id, params) = made(*n);
            if want.contains(&id) {
                if let Answer::Taken { code: true } = serve(h, SITE, Request::Made { id, code: contract_keys::code_hash(CODE), params }) {
                    assert_eq!(serve(h, SITE, Request::Code { code: CODE.to_vec() }), Answer::Taken { code: false });
                }
            }
        }
    }
}
/// `mins` wake-ups; every asking answered by `net` (the rest of the network); what was put, by contract.
fn run(h: &mut Node, mins: u64, net: &HashMap<Id, Vec<u8>>) -> Vec<(Id, Vec<u8>)> {
    let mut out = Vec::new();
    for _ in 0..mins {
        h.now += 60_000;
        let mut todo = std::collections::VecDeque::from(woke(h, false));
        assert!(todo.iter().filter(|i| matches!(i, Io::Get(_))).count() <= 4, "more than freenet takes of one run");
        assert!(todo.iter().filter(|i| matches!(i, Io::Put { .. })).count() <= 10, "more than freenet takes of one run");
        while let Some(io) = todo.pop_front() {
            match io {
                Io::Get(id) => {
                    if let Some(s) = net.get(&id) {
                        h.here.insert(id, s.clone());
                    }
                    todo.extend(answered(h, &id, if net.contains_key(&id) { Said::There } else { Said::Nowhere }));
                }
                Io::Put { code, params, state } => {
                    let id = contract_keys::instance(&contract_keys::code_hash(&code), &params);
                    // (Merged as a set is: the longer one stands.)
                    if h.here.get(&id).is_none_or(|s| s.len() < state.len()) {
                        h.here.insert(id, state.clone());
                    }
                    out.push((id, state));
                    todo.extend(answered(h, &id, Said::Put(true)));
                }
                Io::Follow(_) => {}
            }
        }
    }
    out
}
fn status(h: &mut Node) -> (u32, u32, u32, u64) {
    match serve(h, SITE, Request::Status) {
        Answer::Status { known, copies, missing, back, .. } => (known, copies, missing, back),
        _ => panic!("status"),
    }
}
fn node(ns: &[u16]) -> Node {
    let mut h = Node { now: 1_000_000_000_000, ..Default::default() };
    for n in ns {
        h.here.insert(made(*n).0, vec![*n as u8; 100]);
    }
    h
}

/// Gone from this node and found nowhere: put back from the copy, once, not before two askings ten minutes apart.
#[test]
fn what_is_gone_everywhere_is_put_back() {
    let mut h = node(&[1, 2]);
    hand(&mut h, "a/heads", 1, false, &[1, 2]);
    assert!(run(&mut h, 6, &HashMap::new()).is_empty(), "both there: nothing put");
    assert_eq!(status(&mut h), (2, 2, 0, 0));
    h.here.remove(&made(1).0);
    let none = HashMap::new();
    assert!(run(&mut h, 14, &none).is_empty(), "not found once: not gone yet");
    let put = run(&mut h, 25, &none);
    assert_eq!(put, vec![(made(1).0, vec![1; 100])], "put back as it was, once");
    assert_eq!(status(&mut h).3, 1);
}
/// Gone here, but some other node has it (newer): read, never put, and the copy follows it.
#[test]
fn what_another_node_has_is_read_not_put() {
    let mut h = node(&[1]);
    hand(&mut h, "a/heads", 1, false, &[1]);
    run(&mut h, 6, &HashMap::new());
    h.here.remove(&made(1).0);
    let net = HashMap::from([(made(1).0, vec![9; 120])]);
    assert!(run(&mut h, 60, &net).is_empty());
    h.here.remove(&made(1).0);
    assert_eq!(run(&mut h, 120, &HashMap::new()), vec![(made(1).0, vec![9; 120])], "the newer one is what is put back later");
}
/// The node holds LESS than the copy (a page that found nothing began it anew): the copy is put, and never replaced by it.
#[test]
fn a_shorter_one_never_replaces_the_copy() {
    let mut h = node(&[1]);
    hand(&mut h, "a/catalogs", 0, false, &[1]);
    run(&mut h, 6, &HashMap::new());
    h.here.insert(made(1).0, vec![7; 10]);
    let put = run(&mut h, 30, &HashMap::new());
    assert_eq!(put, vec![(made(1).0, vec![1; 100])], "put once an hour at most");
}
/// A DEVICE BACK AFTER ALL WAS LOST finds another's OLDER copy on the network: its own newer one is put at the next look.
#[test]
fn found_older_than_the_copy_the_copy_is_put_soon() {
    let mut h = node(&[1]);
    hand(&mut h, "a/heads", 1, false, &[1]);
    run(&mut h, 6, &HashMap::new());
    h.here.clear();
    let older = HashMap::from([(made(1).0, vec![7; 10])]);
    assert_eq!(run(&mut h, 15, &older), vec![(made(1).0, vec![1; 100])]);
    assert_eq!(h.here[&made(1).0], vec![1; 100]);
}
/// A PUT THE NODE REFUSES (what it needs beside it not there yet) is put again, minutes later and not an hour.
#[test]
fn a_put_refused_is_put_again() {
    let mut h = node(&[1]);
    hand(&mut h, "a/catalogs", 0, false, &[1]);
    run(&mut h, 6, &HashMap::new());
    h.here.clear();
    let mut mins = 0;
    while run(&mut h, 1, &HashMap::new()).is_empty() {
        mins += 1;
        assert!(mins < 40);
    }
    h.here.clear();
    let again = run(&mut h, 20, &HashMap::new());
    assert_eq!(again, vec![(made(1).0, vec![1; 100])], "and once taken, not again");
}
/// A CONTRACT THAT SHRINKS (a River room: someone removed, a message deleted): the copy put once; shorter still after that
/// merge, it is what stands, and the copy follows it. Refused: the copy stays.
#[test]
fn one_that_shrinks_is_followed_once_merged() {
    let mut h = node(&[1]);
    hand(&mut h, "a/river", 2, false, &[1]);
    run(&mut h, 6, &HashMap::new());
    let id = made(1).0;
    h.here.insert(id, vec![7; 60]);
    let puts = |h: &mut Node, mins: u64, taken: bool| {
        let mut n = 0;
        for _ in 0..mins {
            h.now += 60_000;
            for io in woke(h, false) {
                if let Io::Put { .. } = io {
                    n += 1;
                    answered(h, &id, Said::Put(taken));
                }
            }
        }
        n
    };
    assert_eq!(puts(&mut h, 30, false), 1);
    assert_eq!(load(&h).all[&id].len, 100, "refused: the copy stays");
    assert_eq!(puts(&mut h, 60, true), 1);
    assert_eq!(load(&h).all[&id].len, 60, "merged and shorter: followed");
    assert_eq!(puts(&mut h, 180, true), 0, "and not put again");
}
/// In no list any more (its table deleted, or moved to a new key): its copy goes, and it is never put back.
#[test]
fn what_its_owner_let_go_is_not_put_back() {
    let mut h = node(&[1, 2]);
    hand(&mut h, "a/heads", 1, false, &[1, 2]);
    run(&mut h, 6, &HashMap::new());
    hand(&mut h, "a/heads", 1, false, &[2]);
    h.here.clear();
    let put = run(&mut h, 60, &HashMap::new());
    assert_eq!(put.iter().map(|p| p.0).collect::<Vec<_>>(), vec![made(2).0]);
    assert!(!h.store.keys().any(|k| k.starts_with(b"c/") && k[2..34] == made(1).0), "no copy left");
}
/// Full: the table blocks (the highest rank) give way to an account's own contracts, never the other way.
#[test]
fn full_the_least_needed_give_way() {
    let ns: Vec<u16> = (0..60).collect();
    let mut h = node(&ns);
    for n in &ns {
        h.here.insert(made(*n).0, vec![*n as u8; STATE_MAX]);
    }
    hand(&mut h, "a/t/x", 3, false, &ns[..50]);
    run(&mut h, 60, &HashMap::new());
    assert_eq!(status(&mut h).1, 20, "twenty of two MiB");
    hand(&mut h, "a/catalogs", 0, false, &ns[50..]);
    run(&mut h, 60, &HashMap::new());
    let x = load(&h);
    assert!(ns[50..].iter().all(|n| x.all[&made(*n).0].n > 0), "every one of rank 0 copied");
    assert_eq!(status(&mut h).1, 20);
}
/// Nothing but the contract itself is taken for it; an added list keeps what it had; the rest of the bounds.
#[test]
fn only_what_makes_it_is_taken() {
    let mut h = node(&[1, 2]);
    hand(&mut h, "a/bags", 2, true, &[1]);
    hand(&mut h, "a/bags", 2, true, &[2]);
    assert_eq!(status(&mut h).0, 2);
    assert_eq!(serve(&mut h, SITE, Request::Made { id: made(1).0, code: [0; 32], params: vec![] }), Answer::Refused);
    assert_eq!(serve(&mut h, SITE, Request::Code { code: b"another".to_vec() }), Answer::Refused);
}
/// What is followed in `mins` wake-ups.
fn follows(h: &mut Node, mins: u64) -> Vec<Id> {
    let mut n = Vec::new();
    for _ in 0..mins {
        h.now += 60_000;
        n.extend(woke(h, false).into_iter().filter_map(|i| if let Io::Follow(id) = i { Some(id) } else { None }));
    }
    n
}
/// Followed once each after a start, blocks never; idle, nothing is written.
#[test]
fn followed_once_and_idle_writes_nothing() {
    let ns: Vec<u16> = (0..300).collect();
    let mut h = node(&ns);
    hand(&mut h, "a/heads", 1, false, &ns[..290]);
    hand(&mut h, "a/t/x", 3, false, &ns[290..]);
    let first = follows(&mut h, 120);
    assert_eq!(first.len(), FOLLOWS_OF[1]);
    assert!(ns[290..].iter().all(|n| !first.contains(&made(*n).0)));
    let index = |h: &Node| { let mut x = load(h); x.looked = 0; x.at = None; bincode::serialize(&x).unwrap() };
    let was = index(&h);
    assert!(follows(&mut h, 120).is_empty());
    assert_eq!(index(&h), was);
    started(&mut h);
    let again: BTreeSet<Id> = follows(&mut h, 120).into_iter().collect();
    assert_eq!(again, first.into_iter().collect(), "the same ones asked for again after a start");
}
/// NEVER PAST FREENET's 256, which it keeps over a restart: lists that change between starts take no place given out before
/// (it counted from nothing at each start, and the 257th made freenet drop the quietest without a word).
#[test]
fn places_given_out_stay_taken_over_a_restart() {
    let ns: Vec<u16> = (0..900).collect();
    let mut h = node(&ns);
    let mut freenet = BTreeSet::new(); // what the node follows for this delegate: kept over restarts, ended never
    for s in 0..3 {
        hand(&mut h, "a/heads", 1, false, &ns[s * 290..(s + 1) * 290]);
        started(&mut h);
        freenet.extend(follows(&mut h, 120));
        assert!(freenet.len() <= 256, "{} followed after start {s}", freenet.len());
    }
}
/// STALE PLACES are said, and given back by a registration: what waited is followed, the copies are as they were.
#[test]
fn places_gone_stale_are_said_and_given_back() {
    let ns: Vec<u16> = (0..500).collect();
    let mut h = node(&ns);
    let places = |h: &mut Node| { let Answer::Status { waiting, stale, copies, .. } = serve(h, SITE, Request::Status) else { panic!("a status") }; (waiting, stale, copies) };
    hand(&mut h, "a/heads", 1, false, &ns[..232]);
    follows(&mut h, 60);
    assert_eq!(places(&mut h), (0, 0, 232), "none waits, none stale");
    hand(&mut h, "a/heads", 1, false, &ns[200..432]);
    assert!(follows(&mut h, 60).is_empty());
    assert_eq!(places(&mut h), (200, 200, 232));
    assert_eq!(serve(&mut h, SITE, Request::Registered), Answer::Taken { code: false });
    assert_eq!(follows(&mut h, 60).len(), 232);
    assert_eq!(places(&mut h), (0, 0, 232));
}
/// Bags took the places before the heads came: those count as stale, and after a registration the heads go first.
#[test]
fn what_matters_more_takes_the_places_of_what_matters_less() {
    let ns: Vec<u16> = (0..500).collect();
    let mut h = node(&ns);
    hand(&mut h, "a/bags", 2, true, &ns[..250]);
    follows(&mut h, 60);
    hand(&mut h, "a/heads", 1, false, &ns[250..350]);
    follows(&mut h, 60);
    let Answer::Status { waiting, stale, .. } = serve(&mut h, SITE, Request::Status) else { panic!("a status") };
    assert_eq!((waiting, stale), (118, 216), "84 heads and 34 bags wait; 216 bags matter less than a head");
    serve(&mut h, SITE, Request::Registered);
    let now: BTreeSet<Id> = follows(&mut h, 60).into_iter().collect();
    assert!(ns[250..350].iter().all(|n| now.contains(&made(*n).0)));
    assert_eq!(now.len(), 216);
    let Answer::Status { stale, .. } = serve(&mut h, SITE, Request::Status) else { panic!("a status") };
    assert_eq!(stale, 0, "and it rests");
}
/// A CATALOG's BLOCKS, handed at its rank, take no place.
#[test]
fn a_catalogs_blocks_are_not_followed() {
    let ns: Vec<u16> = (0..40).collect();
    let mut h = node(&ns);
    let table: String = made(0).0.iter().map(|b| format!("{b:02x}")).collect();
    hand(&mut h, "a/catalogs", 0, false, &ns[..1]);
    hand(&mut h, &format!("a/t/{table}"), 1, false, &ns);
    assert_eq!(follows(&mut h, 30), vec![made(0).0]);
}
/// A CATALOG MADE LATER FINDS A PLACE, whatever bags and heads there are before it.
#[test]
fn a_later_catalog_is_followed_past_many_bags_and_heads() {
    let ns: Vec<u16> = (0..808).collect(); // (the 8 places heads leave to catalogs)
    let mut h = node(&ns);
    hand(&mut h, "a/bags", 2, true, &ns[..400]);
    assert_eq!(follows(&mut h, 120).len(), FOLLOWS_OF[2]);
    hand(&mut h, "a/heads", 1, false, &ns[400..800]);
    assert_eq!(follows(&mut h, 120).len(), FOLLOWS_OF[1] - FOLLOWS_OF[2]);
    hand(&mut h, "a/catalogs", 0, false, &ns[800..808]);
    let last: BTreeSet<Id> = follows(&mut h, 120).into_iter().collect();
    assert_eq!(last, ns[800..808].iter().map(|n| made(*n).0).collect());
}
#[test]
fn a_table_a_page_finds_gone_is_handed_to_it_blocks_first() {
    let ns: Vec<u16> = (1..=40).collect();
    let mut h = node(&ns);
    let table: String = made(1).0.iter().map(|b| format!("{b:02x}")).collect();
    hand(&mut h, "me/heads", 1, false, &[1]);
    hand(&mut h, &format!("me/t/{table}"), 3, false, &ns[1..]);
    run(&mut h, 40, &HashMap::new());
    assert_eq!(status(&mut h).1, 40, "all copied");
    h.here.clear();
    let id = made(1).0;
    let (mut got, mut after) = (Vec::new(), None);
    loop {
        let Answer::Back { had, puts, next } = serve(&mut h, SITE, Request::Back { id, after }) else { panic!("its copies") };
        assert!(had && puts.len() <= 32);
        got.extend(puts);
        let Some(n) = next else { break };
        after = Some(n);
    }
    assert_eq!(got.iter().map(|p| p.id).collect::<std::collections::BTreeSet<_>>().len(), 40);
    assert_eq!((got.len(), got.last().expect("some").id), (40, id), "each once, the head last");
    assert!(got.iter().all(|p| contract_keys::instance(&p.code, &p.params) == p.id && !p.state.is_empty()));
    assert_eq!(serve(&mut h, SITE, Request::Back { id: made(99).0, after: None }), Answer::Back { had: false, puts: Vec::new(), next: None }, "new, not lost");
}

/// A HEAD IS COPIED WITH ITS TREE: a flush seen on the node before its blocks are handed leaves the older head AND the
/// blocks it names; handed, both move, and the older blocks go.
#[test]
fn a_head_is_never_copied_ahead_of_its_tree() {
    use craftworks_data::{Open, Step};
    use ed25519_dalek::{Signer, SigningKey};
    let key = SigningKey::from_bytes(&[5; 32]);
    let mut o = Open::new(CODE, &key.verifying_key().to_bytes(), "notes");
    o.public = true;
    let sign = |o: &Open, seq: u64, hash: [u8; 32]| key.sign(&craftec_register_contract::wire::Params::parse(&o.params).expect("its params").signed_message(false, seq, &hash)).to_bytes();
    let flush = |o: &mut Open, v: &str| {
        let (seq, hash) = o.prepare_row(b"n0", v.as_bytes()).expect("a row");
        o.commit(sign(o, seq, hash)).expect("its step");
        let Ok(Step::Ready(f)) = o.flush() else { panic!("flushes") };
        o.commit(sign(o, f.seq, f.hash)).expect("the flush");
        o.state()
    };
    let head = contract_keys::instance(&contract_keys::code_hash(CODE), &o.params);
    let tree = tree_of(&head);
    let mut h = node(&[1, 2, 3, 4]);
    let one = flush(&mut o, "one");
    h.here.insert(head, one.clone());
    let params = o.params.clone();
    let root = |st: &[u8]| craftworks_data::tail_state_root(&params, st);
    let hand_tree = |h: &mut Node, st: &[u8], ns: &[u16]| {
        let r = Request::Hand { list: format!("me{tree}"), rank: 3, add: false, ids: ns.iter().map(|n| made(*n).0).collect(), root: root(st) };
        serve(h, SITE, r);
        for n in ns {
            serve(h, SITE, Request::Made { id: made(*n).0, code: contract_keys::code_hash(CODE), params: made(*n).1 });
        }
        serve(h, SITE, Request::Code { code: CODE.to_vec() });
    };
    serve(&mut h, SITE, Request::Hand { list: "me/heads".into(), rank: 1, add: false, ids: vec![head], root: None });
    serve(&mut h, SITE, Request::Made { id: head, code: contract_keys::code_hash(CODE), params: o.params.clone() });
    hand_tree(&mut h, &one, &[1, 2]);
    run(&mut h, 8, &HashMap::new());
    let copy = |h: &Node| load(h).all[&head].clone();
    assert_eq!((status(&mut h).1, copy(&h).root), (3, root(&one)));
    let two = flush(&mut o, "two");
    assert_ne!(root(&one), root(&two));
    h.here.insert(head, two.clone());
    run(&mut h, 12, &HashMap::new());
    assert_eq!(copy(&h).root, root(&one), "its tree not handed: the older one stays, whole");
    hand_tree(&mut h, &two, &[3, 4]);
    assert_eq!(load(&h).all.len(), 5, "both trees, until the head's copy moves");
    run(&mut h, 4, &HashMap::new());
    assert_eq!(copy(&h).root, root(&two));
    assert_eq!((load(&h).all.len(), status(&mut h).1), (3, 3), "and the older tree let go");
}

/// Another site's page on the same node: it lets go of nothing here, and is handed nothing it did not name.
#[test]
fn a_sites_copies_are_its_own() {
    let mut h = node(&[1, 2]);
    hand(&mut h, "me/heads", 1, false, &[1, 2]);
    run(&mut h, 10, &HashMap::new());
    let kept = status(&mut h);
    assert_eq!(kept.1, 2);
    let id = made(1).0;
    let theirs = |h: &mut Node, r| serve(h, "other", r);
    assert_eq!(theirs(&mut h, Request::Back { id, after: None }), Answer::Back { had: false, puts: Vec::new(), next: None });
    theirs(&mut h, Request::Hand { list: "me/heads".into(), rank: 1, add: false, ids: vec![], root: None });
    theirs(&mut h, Request::Clear);
    assert_eq!(status(&mut h), kept);
    assert!(matches!(serve(&mut h, SITE, Request::Back { id, after: None }), Answer::Back { had: true, .. }));
    serve(&mut h, SITE, Request::Clear);
    assert_eq!(status(&mut h).1, 0);
}
/// WHAT OTHERS WROTE: a share, whole tables, not the same on two devices; it gives way to this person's own, is never
/// followed, and goes when its space is left.
#[test]
fn of_others_a_share_that_differs_by_device_and_goes_with_its_space() {
    let ns: Vec<u16> = (0..2100).collect();
    let tables: Vec<Vec<u16>> = ns[..2000].chunks(100).map(<[u16]>::to_vec).collect();
    let held = |at: u64| {
        let mut h = node(&ns);
        h.now += at;
        for (i, t) in tables.iter().enumerate() {
            hand(&mut h, &format!("me/o/s{}/t/{i}", i % 2), 5, false, t);
        }
        h
    };
    let whole = |h: &Node| -> BTreeSet<usize> {
        let x = load(h);
        assert!(x.all.len() <= OTHERS_MAX);
        (0..tables.len()).filter(|i| { let n = tables[*i].iter().filter(|n| x.all.contains_key(&made(**n).0)).count(); assert!(n == 0 || n == 100, "part of a table"); n > 0 }).collect()
    };
    let (mut a, b) = (held(1), held(2));
    assert_eq!((whole(&a).len(), whole(&b).len()), (10, 10));
    assert_ne!(whole(&a), whole(&b), "two devices, two shares");
    assert!(follows(&mut a, 30).is_empty(), "never followed");
    hand(&mut a, "me/heads", 1, false, &ns[2000..]);
    assert!(ns[2000..].iter().all(|n| load(&a).all.contains_key(&made(*n).0)), "one's own fits beside it");
    assert_eq!(serve(&mut a, SITE, Request::LetGo { under: vec!["me/o/s0/".into()] }), Answer::Taken { code: false });
    assert!(whole(&a).iter().all(|i| i % 2 == 1) && load(&a).all.contains_key(&made(2000).0), "the space's alone gone");
    assert_eq!(serve(&mut a, "another site", Request::LetGo { under: vec!["me/".into()] }), Answer::Taken { code: false });
    assert!(load(&a).all.contains_key(&made(2000).0), "another site's word lets nothing go");
}
