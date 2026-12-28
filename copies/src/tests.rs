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
fn made(n: u16) -> (Id, Vec<u8>) {
    let params = n.to_le_bytes().to_vec();
    (contract_keys::instance(&contract_keys::code_hash(CODE), &params), params)
}
fn hand(h: &mut Node, list: &str, rank: u8, add: bool, ns: &[u16]) {
    let ids = ns.iter().map(|n| made(*n).0).collect();
    loop {
        let Answer::Wanted { ids: want } = serve(h, Request::Hand { list: list.into(), rank, add, ids: if add { ns.iter().map(|n| made(*n).0).collect() } else { Vec::clone(&ids) } }) else { panic!("handed") };
        if want.is_empty() {
            return;
        }
        for n in ns {
            let (id, params) = made(*n);
            if want.contains(&id) {
                if let Answer::Taken { code: true } = serve(h, Request::Made { id, code: contract_keys::code_hash(CODE), params }) {
                    assert_eq!(serve(h, Request::Code { code: CODE.to_vec() }), Answer::Taken { code: false });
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
        assert!(todo.iter().filter(|i| !matches!(i, Io::Follow(_))).count() <= 4, "more than freenet takes of one run");
        while let Some(io) = todo.pop_front() {
            match io {
                Io::Get(id) => {
                    if let Some(s) = net.get(&id) {
                        h.here.insert(id, s.clone());
                    }
                    todo.extend(answered(h, &id, Some(net.contains_key(&id))));
                }
                Io::Put { code, params, state } => {
                    let id = contract_keys::instance(&contract_keys::code_hash(&code), &params);
                    // (Merged as a set is: the longer one stands.)
                    if h.here.get(&id).is_none_or(|s| s.len() < state.len()) {
                        h.here.insert(id, state.clone());
                    }
                    out.push((id, state));
                    todo.extend(answered(h, &id, None));
                }
                Io::Follow(_) => {}
            }
        }
    }
    out
}
fn status(h: &mut Node) -> (u32, u32, u32, u64) {
    match serve(h, Request::Status) {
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
    assert_eq!(status(&mut h).1, 40, "forty of one MiB");
    hand(&mut h, "a/catalogs", 0, false, &ns[50..]);
    run(&mut h, 60, &HashMap::new());
    let x = load(&h);
    assert!(ns[50..].iter().all(|n| x.all[&made(*n).0].n > 0), "every one of rank 0 copied");
    assert_eq!(status(&mut h).1, 40);
}
/// Nothing but the contract itself is taken for it; an added list keeps what it had; the rest of the bounds.
#[test]
fn only_what_makes_it_is_taken() {
    let mut h = node(&[1, 2]);
    hand(&mut h, "a/bags", 2, true, &[1]);
    hand(&mut h, "a/bags", 2, true, &[2]);
    assert_eq!(status(&mut h).0, 2);
    assert_eq!(serve(&mut h, Request::Made { id: made(1).0, code: [0; 32], params: vec![] }), Answer::Refused);
    assert_eq!(serve(&mut h, Request::Code { code: b"another".to_vec() }), Answer::Refused);
}
/// Followed once each after a start, at most `FOLLOWS`, blocks never; idle, nothing is written.
#[test]
fn followed_once_and_idle_writes_nothing() {
    let ns: Vec<u16> = (0..300).collect();
    let mut h = node(&ns);
    hand(&mut h, "a/heads", 1, false, &ns[..290]);
    hand(&mut h, "a/t/x", 3, false, &ns[290..]);
    let follows = |h: &mut Node| {
        let mut n = Vec::new();
        for _ in 0..120 {
            h.now += 60_000;
            n.extend(woke(h, false).into_iter().filter_map(|i| if let Io::Follow(id) = i { Some(id) } else { None }));
        }
        n
    };
    let first = follows(&mut h);
    assert_eq!(first.len(), 240);
    assert!(ns[290..].iter().all(|n| !first.contains(&made(*n).0)));
    let index = |h: &Node| { let mut x = load(h); x.looked = 0; x.at = None; bincode::serialize(&x).unwrap() };
    let was = index(&h);
    assert!(follows(&mut h).is_empty());
    assert_eq!(index(&h), was);
    started(&mut h);
    assert_eq!(follows(&mut h).len(), 240, "followed again after a start");
}
