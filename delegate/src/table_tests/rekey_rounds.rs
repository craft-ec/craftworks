//! THE WHOLE RE-KEY ROUND, with no page open.

use super::*;

// ---- R4e: the whole re-key round, with no page open ----

/// The network a round runs against: every contract's state, tails taking deltas as hosts do.
#[derive(Default)]
pub(crate) struct Host2 {
    pub(crate) net: Net,
    pub(crate) params: HashMap<[u8; 32], Vec<u8>>,
}
impl Host2 {
    pub(crate) fn seed_tail(&mut self, o: &data::Open) {
        self.params.insert(o.id_bytes(), o.params.clone());
        self.net.0.insert(o.id_bytes(), o.state());
    }
    /// One ask answered: GETs from the state held, PUTs and UPDATEs taken (a tail's delta applied by its contract).
    pub(crate) fn answer(&mut self, io: &Io) -> upkeep::Reply {
        use craftec_register_contract::wire::Params;
        match io {
            Io::Get { id, .. } => upkeep::Reply::Got { id: *id, state: self.net.0.get(id).cloned() },
            Io::Put { code, params, state } => {
                let code_bytes: &[u8] = match code {
                    upkeep::Code::Tail => TAIL,
                    upkeep::Code::Bag => BAG,
                    upkeep::Code::Sealed => SEALED,
                    upkeep::Code::Piece => PIECE,
                    upkeep::Code::Block => BLOCK,
                };
                let id = upkeep::id_of(&contract_keys::code_hash(code_bytes), params);
                if *code == upkeep::Code::Tail {
                    self.params.insert(id, params.clone());
                }
                // A bag merges what it holds with what is put (its items, ground): kept both.
                let st = if *code == upkeep::Code::Bag {
                    let mut items = self.net.0.get(&id).and_then(|s| craftworks_bag_contract::read(params, s)).unwrap_or_default();
                    items.extend(craftworks_bag_contract::read(params, state).unwrap_or_default());
                    craftworks_bag_contract::encode(params, &items)
                } else {
                    state.clone()
                };
                self.net.0.insert(id, st);
                upkeep::Reply::Put { id, ok: true }
            }
            Io::Update { id, delta } => {
                let p = Params::parse(&self.params[id]).unwrap();
                let held = self.net.0.get(id).and_then(|s| craftec_tail_contract::read(&self.params[id], s)).and_then(|(_, t)| t);
                let next = craftec_tail_contract::absorb(held.clone(), delta, &p);
                let ok = next.as_ref().map(|t| t.signed.seq) != held.as_ref().map(|t| t.signed.seq);
                if let Some(t) = next {
                    self.net.0.insert(*id, t.encode(&p.authority));
                }
                upkeep::Reply::Updated { id: *id, ok }
            }
        }
    }
}

/// What a round with no page open left: upkeep's secrets, the network, what it said, and the file it found (its content,
/// hash, old key and root).
pub(crate) struct AfterRound {
    pub(crate) h: Secrets,
    pub(crate) net: Net,
    pub(crate) said: Vec<String>,
    pub(crate) content: Vec<u8>,
    pub(crate) hsh: [u8; 32],
    pub(crate) old_key: [u8; 32],
    pub(crate) root0: [u8; 32],
    pub(crate) me: [u8; 32],
    pub(crate) ep: Vec<(u64, [u8; 32])>,
    /// Every contract the round asked for, in order.
    pub(crate) gets: Vec<[u8; 32]>,
    /// The GETs each answer sent out (one delegate run's).
    pub(crate) batches: Vec<Vec<[u8; 32]>>,
}
/// The space as the round finds it.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) enum Shape {
    /// A member removed: the salt and the file due here.
    Removal,
    /// A member removed and the file ALREADY RE-KEYED by another node (the salt after it, the row under it, the new
    /// pieces on the network): nothing due here.
    ReKeyedElsewhere,
    /// Nobody removed: the file as uploaded, under the first salt.
    Upload,
}
/// A member removed from a space with one file, then a re-key round woken with no page open — on a network where a
/// contract the delegate makes does (`creates`) or does not reach it.
fn round_after_a_removal(creates: bool) -> AfterRound {
    round_after_a_removal_with(creates, false)
}
/// …`strays`: before every answer, a STRAY of every kind (a contract no step asked for), checked to change no round (R2).
fn round_after_a_removal_with(creates: bool, strays: bool) -> AfterRound {
    round_after_a_removal_full(creates, strays, true)
}
/// …`clean`: the key tree found clean here at the generation written with, placing the owner alone (`clean_at` — the
/// keys round's record; false: none — the salt waits).
pub(crate) fn round_after_a_removal_full(creates: bool, strays: bool, clean: bool) -> AfterRound {
    round_of_shape(creates, strays, clean, Shape::Removal)
}
/// The world a re-key round finds: the node's secrets, the network, the file (its content, hash, old key and root), the
/// member's key and its epochs.
pub(crate) struct World {
    pub(crate) h: Secrets,
    pub(crate) n: Host2,
    pub(crate) content: Vec<u8>,
    pub(crate) hsh: [u8; 32],
    pub(crate) old_key: [u8; 32],
    pub(crate) root0: [u8; 32],
    pub(crate) me_key: SigningKey,
    pub(crate) ep: Vec<(u64, [u8; 32])>,
}
fn round_of_shape(creates: bool, strays: bool, clean: bool, shape: Shape) -> AfterRound {
    let World { mut h, mut n, content, hsh, old_key, root0, me_key, ep } = world_of_shape(creates, clean, shape);
    round_in(&mut h, &mut n, strays);
    let said = crate::testhost::said(&h);
    AfterRound { h, net: n.net, said, content, hsh, old_key, root0, me: me_key.verifying_key().to_bytes(), ep, gets: GETS.with(|g| g.take()), batches: BATCHES.with(|b| b.take()) }
}
thread_local! {
    static GETS: std::cell::RefCell<Vec<[u8; 32]>> = const { std::cell::RefCell::new(Vec::new()) };
    static BATCHES: std::cell::RefCell<Vec<Vec<[u8; 32]>>> = const { std::cell::RefCell::new(Vec::new()) };
}
pub(crate) fn world_of_shape(creates: bool, clean: bool, shape: Shape) -> World {
    use craftworks_identity::{Host, Mandate};
    upkeep::CREATES.with(|c| c.set(creates));
    // The member on this node: a real account (its DID, data seed), its MLS member, a space it owns.
    let entropy = [0x61; 16];
    let ev = craftworks_account::inception(&entropy).unwrap();
    let did = ev.id();
    let data_seed = craftworks_account::data_seed(&entropy).unwrap();
    let me_did = craftworks_account::did(&did);
    let mut h = Secrets::default();
    identity::serve(&mut h, Request::Provision { seed: SEED, did, pin: "246810".into(), data: data_seed.to_vec() }, [9; 32]);
    let member = SigningKey::from_bytes(&SEED).verifying_key().to_bytes();
    let mls_seed = identity::space_member_seed(&data_seed);
    let mls_pub = SigningKey::from_bytes(&mls_seed).verifying_key().to_bytes();
    // (Its first epoch's secret, kept by the identity — no MLS code, K8.6 6c; the mandate's `state` always empty.)
    let s0 = [0xE0; 32];
    let epoch = 0;
    assert!(identity::keep_epoch(&mut h, &member, Some(SPACE), epoch, &s0));
    let m = Mandate {
        space: SPACE, name: "Makers".into(), kind: "server".into(), owner: me_did.clone(), nonce: None, channel: "ch".into(), epoch, state: Vec::new(),
        group: None,
    };
    identity::upkeep_set_mandate(&mut h, &member, &me_did, &[m]);
    identity::upkeep_set_tick(&mut h, &member);
    if clean {
        crate::account_round::set_clean_at(&mut h, &member, &SPACE, epoch, vec![me_did.clone()]);
    }
    // (One removal, the key change holding it the generation written with: its keys round names the chain —
    // `keys_round::set_salt_chain`. Nobody removed: none.)
    if shape != Shape::Upload {
        crate::upkeep::keys_round::set_salt_chain(&mut h, &member, &SPACE, &(1, vec![epoch]));
    }
    h.set_secret(identity::UPKEEP_WAKEUPS, &30u64.to_le_bytes()); // the page last ticked long ago
    identity::upkeep_stir(&mut h, &[7; 32]);
    for (k, v) in [(identity::UPKEEP_TAIL, TAIL), (identity::UPKEEP_BAG, BAG), (identity::UPKEEP_SEALED, SEALED), (identity::UPKEEP_PIECE, PIECE)] {
        h.set_secret(k, v);
    }
    h.set_secret(identity::UPKEEP_BLOCK, &contract_keys::code_hash(BLOCK));
    h.set_secret(identity::UPKEEP_DEVICES, &contract_keys::code_hash(DEVICES));

    // The space as the network holds it: written by this member's own feeds (its space writer).
    // A page writes a space under its member (device) key: upkeep the same.
    let me_key = SigningKey::from_bytes(&SEED);
    let ep = [(epoch, s0)];
    let mut n = Host2::default();
    let cat = table::table_name(&SPACE, "tables");
    let mut c = Feed::new(&me_key, &cat, &cat, &ep);
    for t in ["files", "acts"] {
        c.put(&mut n.net, &table::table_name(&SPACE, t), r#"{"b":1}"#, None);
    }
    n.seed_tail(&c.o);
    // A file stored under salt 0, its row keeping the burn secret.
    let content: Vec<u8> = (0..FILE_SIZE.with(|s| s.get())).map(|i| (i.wrapping_mul(2654435761) >> 11) as u8).collect();
    let hsh = *blake3::hash(&content).as_bytes();
    let salt0 = [0x70; 32];
    let old_key = files::content_key(&hsh, Some(&salt0));
    let secret0 = recode::burn_secret(&salt0, &old_key);
    let root0 = store_file(&mut n.net, &old_key, &content, &sha256(&secret0));
    let mut f = Feed::new(&me_key, &table::table_name(&SPACE, "files"), &blinded("files"), &ep);
    if shape == Shape::ReKeyedElsewhere {
        // (Another node's re-key: the next salt, the row under it, its pieces stored — by that node.)
        let salt1 = craftworks_rules::rekey::next_salt(&salt0, 0, &s0);
        let key1 = files::content_key(&hsh, Some(&salt1));
        let secret1 = recode::burn_secret(&salt1, &key1);
        let root1 = store_file(&mut n.net, &key1, &content, &sha256(&secret1));
        f.put(&mut n.net, "salt/0", &table::hex(&salt0), None);
        f.put(&mut n.net, "salt/1", &table::hex(&salt1), None);
        f.put(&mut n.net, "salt", &serde_json::json!({ "s": table::hex(&salt1), "n": 1, "removals": 1 }).to_string(), None);
        f.put(&mut n.net, "k/file1", &serde_json::json!({ "key": table::hex(&key1), "root": table::hex(&root1), "b": table::hex(&sha256(&secret1)),
            "x": table::hex(&secret1), "h": table::hex(&hsh), "n": 1, "pub": false, "app": "drive", "at": 2 }).to_string(), None);
    } else {
        f.put(&mut n.net, "salt", &serde_json::json!({ "s": table::hex(&salt0), "n": 0, "removals": 0 }).to_string(), None);
        f.put(&mut n.net, "k/file1", &serde_json::json!({ "key": table::hex(&old_key), "root": table::hex(&root0), "b": table::hex(&sha256(&secret0)),
            "x": table::hex(&secret0), "h": table::hex(&hsh), "n": 0, "pub": false, "app": "drive", "at": 1 }).to_string(), None);
        // (More files, each its own content, when a test asks — `FILES`.)
        for i in 2..=FILES.with(|f| f.get()) {
            let c: Vec<u8> = (0..60_000u32).map(|j| (j.wrapping_mul(2654435761).wrapping_add(i * 7919) >> 11) as u8).collect();
            let hi = *blake3::hash(&c).as_bytes();
            let ki = files::content_key(&hi, Some(&salt0));
            let si = recode::burn_secret(&salt0, &ki);
            let ri = store_file(&mut n.net, &ki, &c, &sha256(&si));
            f.put(&mut n.net, &format!("k/file{i}"), &serde_json::json!({ "key": table::hex(&ki), "root": table::hex(&ri), "b": table::hex(&sha256(&si)),
                "x": table::hex(&si), "h": table::hex(&hi), "n": 0, "pub": false, "app": "drive", "at": 1 }).to_string(), None);
        }
    }
    n.seed_tail(&f.o);
    // The acts: someone let in, then REMOVED (the group no longer holds them: only the owner is in it).
    let mut a = Feed::new(&me_key, &table::table_name(&SPACE, "acts"), &blinded("acts"), &ep);
    a.put(&mut n.net, "a1", &serde_json::json!({ "at": 10, "act": "added", "did": "did:craftec:gone" }).to_string(), None);
    if shape != Shape::Upload {
        a.put(&mut n.net, "a2", &serde_json::json!({ "at": 20, "act": "remove", "did": "did:craftec:gone" }).to_string(), None);
    }
    n.seed_tail(&a.o);
    writers_bag(&mut n.net, &s0, &[me_key.verifying_key().to_bytes()]);
    // The member's KEY LOG and CARD: its `nodes` name this device (its credential signed by the account's owner key)
    // — how upkeep finds a member's devices, the space's writers.
    let log = craftworks_idlog_contract::Log { events: vec![ev.clone()] };
    n.net.0.insert(upkeep::id_of(&contract_keys::code_hash(IDLOG), &did), log.encode());
    h.set_secret(identity::UPKEEP_IDLOG, &contract_keys::code_hash(IDLOG));
    let cred = identity::credential(&did, &member, &mls_pub, &craftworks_account::owner_seed(&entropy).unwrap());
    let data_key = SigningKey::from_bytes(&data_seed);
    let mut card = data::Open::new(TAIL, &data_key.verifying_key().to_bytes(), "card");
    card.public = true;
    let (seq, hh) = card.prepare(vec![tail::Op::Set { key: b"nodes".to_vec(), value: serde_json::to_vec(&vec![table::hex(&cred)]).unwrap() }]).unwrap();
    let pp = craftec_register_contract::wire::Params::parse(&card.params).unwrap();
    card.commit(data_key.sign(&pp.signed_message(false, seq, &hh)).to_bytes()).unwrap();
    n.net.0.insert(card.id_bytes(), card.state());
    World { h, n, content, hsh, old_key, root0, me_key, ep: ep.to_vec() }
}
thread_local! {
    /// `round_in` follows what its round makes, as the delegate's entry does (`lib.rs`); off: its answers held back.
    static FOLLOWS: std::cell::Cell<bool> = const { std::cell::Cell::new(true) };
}
/// THE ROUND: woken, every answer routed through upkeep (side by side with admissions).
fn round_in(h: &mut Secrets, n: &mut Host2, strays: bool) {
    let now = 1_800_000_000_000;
    let mut todo = crate::rekey_round::woke(h);
    assert!(!todo.is_empty(), "a round begins: the page is away");
    let mut steps = 0;
    let mut first: Option<upkeep::Reply> = None;
    let mut gets = Vec::new();
    let mut batches = Vec::new();
    while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
        steps += 1;
        if let Io::Get { id, .. } = &io {
            gets.push(*id);
        }
        assert!(steps < 5000, "the round ends");
        if strays {
            // A LATE ANSWER the round asked for EARLIER (its first one, again) — never while it asks that contract anew.
            if let Some(late @ upkeep::Reply::Got { id, .. }) = first.clone() {
                let asking = |x: &Io| matches!(x, Io::Get { id: g, .. } if *g == id);
                if !asking(&io) && !todo.iter().any(asking) {
                    use craftworks_identity::Host;
                    let before = (h.get_secret(crate::rekey_round::ROUND), h.get_secret(upkeep::ROUND));
                    identity::upkeep_set_clock(h, now / 1000 + steps as u64 * 8 + 6);
                    assert!(upkeep::replied(h, late.clone(), now).is_empty(), "a late answer sent something");
                    assert_eq!((h.get_secret(crate::rekey_round::ROUND), h.get_secret(upkeep::ROUND)), before, "a late answer changed a round (R2)");
                }
            }
            use craftworks_identity::Host;
            for kind in 0..5u8 {
                let mut id = [0xEEu8; 32];
                id[..8].copy_from_slice(&(steps as u64 * 8 + kind as u64).to_le_bytes());
                let stray = match kind {
                    0 => upkeep::Reply::Got { id, state: Some(vec![1, 2, 3]) },
                    1 => upkeep::Reply::Put { id, ok: true },
                    2 => upkeep::Reply::Put { id, ok: false },
                    3 => upkeep::Reply::Updated { id, ok: true },
                    _ => upkeep::Reply::Updated { id, ok: false },
                };
                let before = (h.get_secret(crate::rekey_round::ROUND), h.get_secret(upkeep::ROUND));
                // (The node's clock a second on: an answer that refreshed a round's moved time would show.)
                identity::upkeep_set_clock(h, now / 1000 + steps as u64 * 8 + kind as u64);
                assert!(upkeep::replied(h, stray.clone(), now).is_empty(), "a stray {stray:?} sent something");
                assert_eq!((h.get_secret(crate::rekey_round::ROUND), h.get_secret(upkeep::ROUND)), before, "a stray {stray:?} changed a round (R2)");
            }
        }
        let reply = n.answer(&io);
        if first.is_none() && matches!(reply, upkeep::Reply::Got { .. }) {
            first = Some(reply.clone());
        }
        let put = if let upkeep::Reply::Put { id, ok } = &reply { Some((*id, *ok)) } else { None };
        let mut next = upkeep::replied(h, reply, now);
        if let Some((id, ok)) = put.filter(|_| FOLLOWS.with(|f| f.get())) {
            crate::door::made_put(h, &id, ok);
            next.extend(crate::node::follow(h));
        }
        batches.push(next.iter().filter_map(|x| if let Io::Get { id, .. } = x { Some(*id) } else { None }).collect());
        todo.extend(next);
    }
    GETS.with(|g| *g.borrow_mut() = gets);
    BATCHES.with(|b| *b.borrow_mut() = batches);
}

/// Read back as any member would: the space's `files`.
pub(crate) fn files_after(a: &AfterRound) -> BTreeMap<Vec<u8>, craftworks_feed::Row> {
    let ep_map: BTreeMap<u64, [u8; 32]> = a.ep.iter().copied().collect();
    let (mut r, first) = Reading::new(&codes(), SPACE, ep_map, vec![a.me], &["files"]);
    run(&mut r, first, &a.net);
    r.rows("files")
}

/// A RE-KEY's OLD PIECES ARE BURNED ONCE THE NEW CAN BE READ (12-24: from freenet 0.2.161 to 0.2.180 a node serves nobody
/// what its delegate PUT — `door::serve`). A SHARED space (its tree places another member's device): the new pieces are
/// followed, none listed for a page — the burn waits, and goes with the last subscription answered, no page open. A SOLE
/// HOLDER: listed for its page as before, and followed too; one REFUSED, the burn waits until a page carried that one.
/// No place left (`NO_FOLLOW_MADE`): a shared space's file is left as it is (`rekey_round::left_for_places`).
#[test]
fn a_spaces_rekey_burns_the_old_once_the_new_are_followed_or_carried() {
    use crate::door::{to_follow, made_put, page_carried, page_carry_held_for_tests as waiting, page_carrying, subscribed, unserved};
    let member = SigningKey::from_bytes(&SEED).verifying_key().to_bytes();
    let burns = |io: &[Io]| io.iter().filter(|x| matches!(x, Io::Put { code: upkeep::Code::Piece, state, .. } if state.first() != Some(&2))).count();
    let go = |placed: u8, off: bool| {
        FOLLOWS.with(|f| f.set(false));
        crate::door::NO_FOLLOW_MADE.with(|f| f.set(off));
        let World { mut h, mut n, .. } = world_of_shape(true, true, Shape::Removal);
        identity::upkeep_set_tree_members(&mut h, &member, Some(SPACE), &(0..placed).map(|i| [i + 1; 32]).collect::<Vec<_>>());
        round_in(&mut h, &mut n, false);
        let said = crate::testhost::said(&h);
        assert_eq!(waiting(&h), 1, "{placed} placed: the burn waits — {said:?}");
        assert!(said.iter().any(|l| l.contains("burned once the new can be read")), "{said:?}");
        let new = unserved(&h);
        assert!(new.len() > 1, "{placed} placed: the new pieces, not served yet");
        (h, new)
    };
    let says_carried = |h: &mut Secrets, ids: &[[u8; 32]]| {
        identity::Host::set_secret(h, identity::UPKEEP_CARRIED, &bincode::serialize(ids).unwrap());
        page_carried(h)
    };
    for placed in [1u8, 2] {
        let (mut h, new) = go(placed, false);
        assert!(new.iter().all(|id| page_carrying(&h).contains(id) == (placed == 1)), "listed for a page: a sole holder's alone");
        let mut out = Vec::new();
        for id in &new {
            assert!(out.is_empty(), "burned before the last new piece was followed");
            made_put(&mut h, id, true);
            assert!(to_follow(&mut h) == [*id] && to_follow(&mut h).is_empty(), "followed, once");
            out = subscribed(&mut h, id, true);
        }
        assert!(burns(&out) > 0 && waiting(&h) == 0, "{placed} placed: all followed, the old burned");
    }
    // One refused, a sole holder's.
    let (mut h, new) = go(1, false);
    let refused = *new.last().unwrap();   // (a piece: its bag item, first, no burn waits on)
    for id in &new {
        made_put(&mut h, id, true);
        assert_eq!(to_follow(&mut h), [*id]);
        assert!(subscribed(&mut h, id, *id != refused).is_empty(), "burned with a new piece nobody can read");
    }
    assert_eq!(crate::door::subscriptions(&h), new.len() - 1, "its place given back");
    assert!(burns(&says_carried(&mut h, &[refused])) > 0, "carried by a page: the old burned");
    // A PAGE OPEN: it carries them, no place taken; closed with them uncarried, they are followed from the next wake-up.
    FOLLOWS.with(|f| f.set(false));
    let World { mut h, mut n, .. } = world_of_shape(true, true, Shape::Removal);
    identity::upkeep_set_tree_members(&mut h, &member, Some(SPACE), &[[1; 32], [2; 32]]);
    crate::door::page_here(&mut h);
    round_in(&mut h, &mut n, false);
    let new = unserved(&h);
    assert!(new.len() > 1 && new.iter().all(|id| page_carrying(&h).contains(id)), "a page open: listed for it");
    new.iter().for_each(|id| { made_put(&mut h, id, true); });
    assert!(to_follow(&mut h).is_empty() && waiting(&h) == 1, "a page open: none followed, the burn waits on its carry");
    let w = identity::upkeep_wakeups(&h) + crate::door::PAGE_AWAY;
    identity::Host::set_secret(&mut h, identity::UPKEEP_WAKEUPS, &w.to_le_bytes());
    crate::door::woke(&mut h);
    let mut out = Vec::new();
    for _ in 0..4 {
        for id in to_follow(&mut h) {
            out.extend(subscribed(&mut h, &id, true));
        }
    }
    assert!(burns(&out) > 0 && waiting(&h) == 0, "the page closed: followed, the old burned");
    // NO PLACE LEFT, no page open: a shared space's file is left whole for a node with places, or a page.
    FOLLOWS.with(|f| f.set(false));
    crate::door::NO_FOLLOW_MADE.with(|f| f.set(true));
    let World { mut h, mut n, content, old_key, root0, .. } = world_of_shape(true, true, Shape::Removal);
    identity::upkeep_set_tree_members(&mut h, &member, Some(SPACE), &[[1; 32], [2; 32]]);
    round_in(&mut h, &mut n, false);
    let said = crate::testhost::said(&h);
    assert!(said.iter().any(|l| l.starts_with("files-left-to-page: ")) && !said.iter().any(|l| l.starts_with("files-rekeyed: ")), "{said:?}");
    assert_eq!(waiting(&h), 0, "nothing to burn");
    assert_eq!(read_file(&n.net, &old_key, &root0).as_deref(), Some(content.as_slice()), "the file still reads");
    crate::door::NO_FOLLOW_MADE.with(|f| f.set(false));
}

#[test]
fn with_no_page_open_a_removal_rotates_the_salt_and_the_spaces_files_re_key() {
    let mut a = round_after_a_removal(true);
    let said = &a.said;
    // Read back as any member would: a NEW SALT (made after the removal), the file's row under it, readable whole.
    let files_rows = files_after(&a);
    let st = rekey::salt(&files_rows).expect("a salt");
    assert_eq!((st.n, st.removals), (1, 1), "a new salt after the one removal: {said:?}");
    let row: serde_json::Value = serde_json::from_slice(&files_rows[b"k/file1".as_slice()].value).unwrap();
    let new_key = files::content_key(&a.hsh, Some(&st.s));
    assert_eq!(row["key"].as_str(), Some(table::hex(&new_key).as_str()), "re-keyed under the new salt: {said:?}");
    assert_eq!(row["n"].as_i64(), Some(1));
    let root: [u8; 32] = (0..32).map(|i| u8::from_str_radix(&row["root"].as_str().unwrap()[2 * i..2 * i + 2], 16).unwrap()).collect::<Vec<_>>().try_into().unwrap();
    assert_eq!(read_file(&a.net, &new_key, &root).as_deref(), Some(a.content.as_slice()), "the file reads under its new key");
    // The OLD reference reads nothing: its pieces burned.
    assert!(read_file(&a.net, &a.old_key, &a.root0).is_none(), "the old pieces burned: {said:?}");
    // A late answer to one of its burns is the re-key round's — never taken by an admission round.
    let burn_id = upkeep::id_of(&piece_hash(), &files::hashed_address(&a.old_key, &a.root0));
    assert!(crate::rekey_round::wants(&a.h, &burn_id), "its own put, remembered");
    assert!(upkeep::replied(&mut a.h, upkeep::Reply::Put { id: burn_id, ok: true }, 1_800_000_000_000).is_empty());
}

#[test]
fn where_a_delegates_new_contracts_stay_on_its_node_the_salt_rotates_and_the_file_is_left_to_a_page() {
    // freenet ≤ 0.2.141 (`upkeep::NEW_CONTRACTS_REACH_THE_NETWORK` false there): the salt is a row of a feed already
    // there — written; the file's new pieces would be new contracts — left to a page, its row and old pieces as they were.
    let a = round_after_a_removal(false);
    let said = &a.said;
    let files_rows = files_after(&a);
    let st = rekey::salt(&files_rows).expect("a salt");
    assert_eq!((st.n, st.removals), (1, 1), "the new salt written (an existing feed): {said:?}");
    let row: serde_json::Value = serde_json::from_slice(&files_rows[b"k/file1".as_slice()].value).unwrap();
    assert_eq!(row["key"].as_str(), Some(table::hex(&a.old_key).as_str()), "the row untouched: {said:?}");
    assert_eq!(read_file(&a.net, &a.old_key, &a.root0).as_deref(), Some(a.content.as_slice()), "the file still reads: nothing burned");
    assert!(said.iter().any(|l| l.starts_with("files-left-to-page: ")), "it says so: {said:?}");
}

/// AN UPLOAD's OLD COPY IS ITS UPLOADER's TO BURN (`rekey_round::next_wipe`), re-keyed here (`Removal`) or by another node
/// (`ReKeyedElsewhere`): burned by the node whose account holds its secret, the new copy whole and burnable by nobody.
/// Left as it is: by a member's node with no such record; where the new copy's pieces name a burn secret; where the new
/// copy is not the same content.
#[test]
fn an_uploads_old_copy_is_burned_by_its_uploaders_node_alone() {
    #[derive(Clone, Copy, PartialEq, Debug)]
    enum Case {
        Mine,
        NotMine,
        Burnable,
        Other,
        /// The new copy not there at the first look, there later, NOTHING ELSE CHANGED since.
        Late,
        /// CONTROL: the same, and never there.
        Never,
        /// ANOTHER FILE's new piece waits for a page, none open: no reason to hold this burn (check 5, 12-29).
        AnothersWaits,
        /// CONTROL: one of its OWN new copy's does: held.
        ItsOwnWaits,
    }
    let ends = |shape: Shape, case: Case| {
        let World { mut h, mut n, content, hsh, old_key, root0, me_key, ep } = world_of_shape(true, true, shape);
        let me = me_key.verifying_key().to_bytes();
        let x = [0x5A; 32];
        // THE UPLOAD as a page stores it: its pieces name the secret's hash, its row no secret.
        let salted = sha256(&recode::burn_secret(&[0x70; 32], &old_key));
        let salt1 = craftworks_rules::rekey::next_salt(&[0x70; 32], 0, &ep[0].1);
        let key1 = files::content_key(&hsh, Some(&salt1));
        let salted1 = sha256(&recode::burn_secret(&salt1, &key1));
        for st in n.net.0.values_mut().filter(|st| st.first() == Some(&2) && st.len() > 33) {
            if st[1..33] == salted {
                st[1..33].copy_from_slice(&sha256(&x));
            } else if st[1..33] == salted1 && case != Case::Burnable {
                st[1..33].fill(0);
            }
        }
        let mut f = Feed::new(&me_key, &table::table_name(&SPACE, "files"), &blinded("files"), &ep);
        f.o.absorb(&n.net.0[&f.o.id_bytes()].clone());
        let row = |key: &[u8; 32], root: &[u8; 32], b: [u8; 32], at: u64, n: i64| serde_json::json!({ "key": table::hex(key), "root": table::hex(root), "b": table::hex(&b), "h": table::hex(&hsh), "n": n, "pub": false, "app": "drive", "at": at }).to_string();
        if shape == Shape::Removal {
            f.put(&mut n.net, "k/file1", &row(&old_key, &root0, sha256(&x), 3, 0), None);
        } else if case == Case::Other {
            let other: Vec<u8> = content.iter().map(|b| b ^ 1).collect();
            let root = store_file(&mut n.net, &key1, &other, &[0; 32]);
            f.put(&mut n.net, "k/file1", &row(&key1, &root, [0; 32], 3, 1), None);
        }
        n.seed_tail(&f.o);
        if case != Case::NotMine {
            let v = serde_json::json!({ "in": table::hex(&SPACE), "id": "file1", "key": table::hex(&old_key), "root": table::hex(&root0), "h": table::hex(&hsh), "x": table::hex(&x), "app": "drive", "at": 1 }).to_string();
            let rec = craftworks_feed::Row { value: v.into_bytes(), id: (me, 1) };
            crate::rekey_round::note_uploads_for_tests(&mut h, &me, &BTreeMap::from([(b"u/file1".to_vec(), rec)]));
        }
        let ep_map: BTreeMap<u64, [u8; 32]> = ep.iter().copied().collect();
        let gone = if matches!(case, Case::Late | Case::Never) {
            let (mut r, first) = Reading::new(&codes(), SPACE, ep_map.clone(), vec![me], &["files"]);
            run(&mut r, first, &n.net);
            let (key, root) = key_root(&serde_json::from_slice(&r.rows("files")[b"k/file1".as_slice()].value).unwrap());
            let id = upkeep::id_of(&piece_hash(), &files::hashed_address(&key, &root));
            Some((id, n.net.0.remove(&id).expect("its new root")))
        } else {
            None
        };
        if matches!(case, Case::AnothersWaits | Case::ItsOwnWaits) {
            let (mut r, first) = Reading::new(&codes(), SPACE, ep_map.clone(), vec![me], &["files"]);
            run(&mut r, first, &n.net);
            let (key, root) = key_root(&serde_json::from_slice(&r.rows("files")[b"k/file1".as_slice()].value).unwrap());
            let own = files::hashed_address(&key, &root);
            let state = n.net.0[&upkeep::id_of(&piece_hash(), &own)].clone();
            crate::rekey_round::uncarried_for_tests(&mut h, if case == Case::ItsOwnWaits { own } else { [0xAB; 32] }, state);
        }
        let t0 = 1_800_000_000u64;
        identity::upkeep_set_clock(&mut h, t0);
        round_in(&mut h, &mut n, false);
        if let Some((id, st)) = gone {
            assert!(read_file(&n.net, &old_key, &root0).is_some(), "the only copy there stays");
            if case == Case::Late {
                n.net.0.insert(id, st.clone());
            }
            let (mut looks, mut t) = (0, t0);
            for _ in 0..4000 {
                t += 60;
                identity::upkeep_set_clock(&mut h, t);
                let w = identity::upkeep_wakeups(&h) + 1;
                identity::Host::set_secret(&mut h, identity::UPKEEP_WAKEUPS, &w.to_le_bytes());
                if !crate::rekey_round::only_due_for_tests(&h, t * 1000) {
                    continue;
                }
                looks += 1;
                round_in(&mut h, &mut n, false);
            }
            if case == Case::Late {
                assert_eq!(looks, 1, "looked at again once, by itself, then done");
            } else {
                assert_eq!(looks, 9, "looked at a number of times, never for good");
                n.net.0.insert(id, st);
            }
        }
        let (mut r, first) = Reading::new(&codes(), SPACE, ep_map, vec![me], &["files"]);
        run(&mut r, first, &n.net);
        let v: serde_json::Value = serde_json::from_slice(&r.rows("files")[b"k/file1".as_slice()].value).unwrap();
        let un = |k: &str| identity::unhex32(v[k].as_str().unwrap()).unwrap();
        let burned = read_file(&n.net, &old_key, &root0).is_none();
        assert_ne!(un("key"), old_key, "{shape:?} {case:?}: re-keyed");
        if shape == Shape::Removal {
            assert!(v.get("x").is_none() && un("b") == [0; 32], "{case:?}: the new copy's row names no secret: {v}");
        }
        (burned, read_file(&n.net, &un("key"), &un("root")).as_deref() == Some(&content[..]))
    };
    for shape in [Shape::Removal, Shape::ReKeyedElsewhere] {
        assert_eq!(ends(shape, Case::Mine), (true, true), "{shape:?}: the old copy burned by its uploader's node");
        assert_eq!(ends(shape, Case::NotMine), (false, true), "{shape:?}: another member's node leaves it");
    }
    assert_eq!(ends(Shape::ReKeyedElsewhere, Case::Burnable), (false, true), "a new copy somebody could burn: the old one stays");
    assert_eq!(ends(Shape::ReKeyedElsewhere, Case::Other), (false, false), "a new copy of other content: the old one stays");
    assert_eq!(ends(Shape::ReKeyedElsewhere, Case::Late), (true, true), "a new copy found later, nothing else changed: burned");
    assert_eq!(ends(Shape::ReKeyedElsewhere, Case::Never), (false, true), "never found: the old one stays");
    assert_eq!(ends(Shape::ReKeyedElsewhere, Case::AnothersWaits), (true, true), "another file's piece waits for a page: burned all the same");
    assert_eq!(ends(Shape::ReKeyedElsewhere, Case::ItsOwnWaits), (false, true), "its own new copy's piece waits: held");
}

#[test]
fn a_members_devices_are_read_from_their_devices_contract_on_the_current_key() {
    // An account with two devices, A and B; B REMOVED with the words: the key rotated, A credentialed again.
    let words = [0x21u8; 16];
    let log0 = craftworks_idlog_contract::Log { events: vec![craftworks_account::inception(&words).unwrap()] };
    let did = log0.events[0].id();
    let (a, b) = ([0xA1; 32], [0xB1; 32]);
    let creds0 = vec![identity::credential(&did, &a, &[1], &craftworks_account::owner_seed(&words).unwrap()), identity::credential(&did, &b, &[2], &craftworks_account::owner_seed(&words).unwrap())];
    let rotated = craftworks_account::rotate(&log0, &words).unwrap();
    let again = craftworks_account::reissue(&did, &rotated, &words, &creds0[..1]).unwrap();
    let writers = |log: &craftworks_idlog_contract::Log, creds: &[Vec<u8>]| {
        let mut net = Net::default();
        net.0.insert(upkeep::id_of(&contract_keys::code_hash(IDLOG), &did), log.encode());
        let dev = upkeep::id_of(&contract_keys::code_hash(DEVICES), &craftworks_devices_contract::params(&did, &contract_keys::code_hash(IDLOG)));
        net.0.insert(dev, craftworks_devices_contract::encode(creds));
        // Their CARD says the account has a devices contract (what lists it: read only then).
        let data_key = SigningKey::from_bytes(&craftworks_account::data_seed(&words).unwrap());
        let mut card = data::Open::new(TAIL, &data_key.verifying_key().to_bytes(), "card");
        card.public = true;
        let (seq, hh) = card.prepare(vec![tail::Op::Set { key: b"devices".to_vec(), value: b"1".to_vec() }]).unwrap();
        let pp = craftec_register_contract::wire::Params::parse(&card.params).unwrap();
        card.commit(data_key.sign(&pp.signed_message(false, seq, &hh)).to_bytes()).unwrap();
        net.0.insert(card.id_bytes(), card.state());
        let (mut r, first) = Reading::of_members(&codes(), SPACE, BTreeMap::new(), &[did], &["files"]);
        run(&mut r, first, &net);
        let mut w: Vec<[u8; 32]> = r.writer_dids().iter().map(|(k, _)| *k).collect();
        w.sort();
        w
    };
    let all: Vec<Vec<u8>> = creds0.iter().chain(&again).cloned().collect();
    assert_eq!(writers(&rotated, &all), vec![a], "only the device credentialed again");
    // CONTROL: before the rotation, both.
    assert_eq!(writers(&log0, &creds0), vec![a, b]);
    // The removed device's old credential alone, after the rotation: no writer.
    assert_eq!(writers(&rotated, &creds0[1..]), Vec::<[u8; 32]>::new());
}

#[test]
fn a_members_devices_contract_is_asked_for_only_when_their_card_says() {
    // One account, device A on its card; its devices contract absent from the network (an account never made one).
    let words = [0x31u8; 16];
    let log = craftworks_idlog_contract::Log { events: vec![craftworks_account::inception(&words).unwrap()] };
    let did = log.events[0].id();
    let a = [0xA2; 32];
    let cred = identity::credential(&did, &a, &[1], &craftworks_account::owner_seed(&words).unwrap());
    let dev = upkeep::id_of(&contract_keys::code_hash(DEVICES), &craftworks_devices_contract::params(&did, &contract_keys::code_hash(IDLOG)));
    // (writers, whether the devices contract was asked) for a card with these rows.
    let read = |rows: Vec<(&str, String)>| {
        let mut net = Net::default();
        net.0.insert(upkeep::id_of(&contract_keys::code_hash(IDLOG), &did), log.encode());
        let data_key = SigningKey::from_bytes(&craftworks_account::data_seed(&words).unwrap());
        let mut card = data::Open::new(TAIL, &data_key.verifying_key().to_bytes(), "card");
        card.public = true;
        let ops = rows.into_iter().map(|(k, v)| tail::Op::Set { key: k.as_bytes().to_vec(), value: v.into_bytes() }).collect();
        let (seq, hh) = card.prepare(ops).unwrap();
        let pp = craftec_register_contract::wire::Params::parse(&card.params).unwrap();
        card.commit(data_key.sign(&pp.signed_message(false, seq, &hh)).to_bytes()).unwrap();
        net.0.insert(card.id_bytes(), card.state());
        let (mut r, first) = Reading::of_members(&codes(), SPACE, BTreeMap::new(), &[did], &["files"]);
        let asked = run(&mut r, first, &net);
        (r.writer_dids().iter().map(|(k, _)| *k).collect::<Vec<_>>(), asked.contains(&dev))
    };
    let nodes = serde_json::to_string(&vec![table::hex(&cred)]).unwrap();
    // The card's device counts and it does not say: the contract is never asked for.
    assert_eq!(read(vec![("nodes", nodes.clone())]), (vec![a], false));
    // It says so: asked (absent here — the card's device still counts).
    assert_eq!(read(vec![("nodes", nodes), ("devices", "1".into())]), (vec![a], true));
    // Nothing on the card counts and it does not say: none, and nothing asked "in case" (owner 10-25: a read goes only
    // where something lists it).
    assert_eq!(read(vec![("nodes", "[]".into())]), (vec![], false));
}

/// The key and root a `files` row names.
fn key_root(row: &serde_json::Value) -> ([u8; 32], [u8; 32]) {
    let x = |f: &str| craftworks_identity::unhex32(row[f].as_str().unwrap()).unwrap();
    (x("key"), x("root"))
}

/// A FILE ANOTHER NODE RE-KEYED IS READ BACK HERE, ONCE (FOUNDATION §3 "A NODE's NEW PIECES ARE TAKEN BY ANOTHER
/// NODE"; 11-27, k90: C's node re-keyed, its new pieces only in its node's store — which never answers its own pages —
/// and A's node, finding nothing due, read none of them: C's page read "its root … not on the node" for good). Its root
/// and every fragment it lists asked here; said; held. Controls: a file as uploaded (nobody removed) is not read back;
/// a file this node re-keyed itself is held, never read back.
#[test]
fn a_file_another_node_re_keyed_is_read_back_here_once() {
    let a = round_of_shape(true, false, true, Shape::ReKeyedElsewhere);
    let rows = files_after(&a);
    let row: serde_json::Value = serde_json::from_slice(&rows[b"k/file1".as_slice()].value).unwrap();
    assert_eq!(row["n"].as_i64(), Some(1), "re-keyed elsewhere, untouched here: {:?}", a.said);
    let (key, root) = key_root(&row);
    let root_id = upkeep::id_of(&piece_hash(), &files::hashed_address(&key, &root));
    assert!(a.gets.contains(&root_id), "its root read back here: {:?}", a.said);
    // Every fragment of the re-keyed file the network holds, asked here.
    let plan = files::Root::open(&key, &root, &live_piece(&a.net, &files::hashed_address(&key, &root)).unwrap()).unwrap().plan;
    let frags: Vec<[u8; 32]> = (0..plan.gens)
        .flat_map(|g| (0..=u8::MAX).map(move |j| upkeep::id_of(&piece_hash(), &files::fragment_address(&key, g, j))))
        .filter(|id| a.net.0.contains_key(id))
        .collect();
    assert!(frags.len() > 16, "a file of fragments: {}", frags.len());
    let missed = frags.iter().filter(|id| !a.gets.contains(id)).count();
    assert_eq!(missed, 0, "every fragment read back ({missed} of {} missed): {:?}", frags.len(), a.said);
    assert!(a.said.iter().any(|l| l.starts_with("files-taken: ")), "it says so: {:?}", a.said);
    // AT MOST 4 OUT AT ONCE (freenet's `MAX_NETWORK_CONTRACT_OPS_PER_PARK`: past it a delegate's GET is answered none —
    // 11-27, fz: 69 refused, "4 of 13 pieces found"): no answer during the read back sends more.
    let from = a.batches.iter().position(|b| b.contains(&root_id)).expect("its root asked after an answer");
    let widest = a.batches[from..].iter().map(Vec::len).max().unwrap_or(0);
    assert!(widest <= 4, "{widest} GETs sent by one answer while reading back");
    assert_eq!(crate::rekey_round::taken_for_tests(&a.h, &SPACE), vec![("file1".to_string(), key)], "held now");
    // Its fragments' secrets cleaned out of the node.
    assert!(a.h.0.iter().all(|(k, v)| !k.starts_with(b"identity_upkeep/rekey-take/frag/") || v.is_empty()));
    // R2 (the model test's strays, before every answer): none moves the read back, and it is taken all the same.
    let s = round_of_shape(true, true, true, Shape::ReKeyedElsewhere);
    assert_eq!(crate::rekey_round::taken_for_tests(&s.h, &SPACE), vec![("file1".to_string(), key)], "taken with strays: {:?}", s.said);

    // CONTROL: the file as uploaded (nobody removed) — never read back.
    let up = round_of_shape(true, false, true, Shape::Upload);
    let root0_id = upkeep::id_of(&piece_hash(), &files::hashed_address(&up.old_key, &up.root0));
    assert!(!up.gets.contains(&root0_id), "an upload is not read back: {:?}", up.said);
    assert!(!up.said.iter().any(|l| l.starts_with("files-taken: ")), "{:?}", up.said);
    // CONTROL: a file this node re-keyed itself — its new pieces held, never read back.
    let mine = round_after_a_removal(true);
    let rows = files_after(&mine);
    let row: serde_json::Value = serde_json::from_slice(&rows[b"k/file1".as_slice()].value).unwrap();
    assert_eq!(crate::rekey_round::taken_for_tests(&mine.h, &SPACE), vec![("file1".to_string(), key_root(&row).0)], "its own re-key held: {:?}", mine.said);
    assert!(!mine.said.iter().any(|l| l.starts_with("files-taken: ")), "{:?}", mine.said);
}

/// THE ROUNDS' MODEL TEST, the FILES round (FOUNDATION "The node's rounds", R2): the same re-key after a removal with a
/// STRAY of every kind before every answer — none changes a round, and the round still re-keys the file whole.
#[test]
fn files_round_strays_move_nothing() {
    let a = round_after_a_removal_with(true, true);
    let files_rows = files_after(&a);
    let st = rekey::salt(&files_rows).expect("a salt");
    let row: serde_json::Value = serde_json::from_slice(&files_rows[b"k/file1".as_slice()].value).unwrap();
    assert_eq!(row["key"].as_str(), Some(table::hex(&files::content_key(&a.hsh, Some(&st.s))).as_str()), "re-keyed all the same: {:?}", a.said);
}

/// A FILE ATTACHED FROM ANOTHER SPACE whose old copy went before it was copied here (`rekey_round::copy_elsewhere`): copied
/// from that space's copy now, held here — never from one of other content. None held: the row waits, and its space is
/// looked at again once one is.
#[test]
fn an_attached_files_copy_is_made_from_its_spaces_new_one() {
    use craftworks_identity::{Host, Mandate};
    const OTHER: [u8; 32] = [0x77; 32];
    #[derive(Clone, Copy, PartialEq, Debug)]
    enum Held {
        Same,
        OtherContent,
        Later,
    }
    for held in [Held::Same, Held::OtherContent, Held::Later] {
        let World { mut h, mut n, content, hsh, me_key, ep, .. } = world_of_shape(true, true, Shape::Upload);
        let me = me_key.verifying_key().to_bytes();
        let (me_did, mut spaces) = identity::upkeep_mandate(&h, &me).unwrap();
        spaces.push(Mandate { space: OTHER, name: "Other".into(), kind: "server".into(), owner: me_did.clone(), nonce: None, channel: "ch2".into(), epoch: 0, state: Vec::new(), group: None });
        identity::upkeep_set_mandate(&mut h, &me, &me_did, &spaces);
        let salt0 = [0x72; 32]; // (that space's first salt)
        let old_key = files::content_key(&hsh, Some(&salt0));
        let secret = recode::burn_secret(&salt0, &old_key);
        let root0 = store_file(&mut n.net, &old_key, &content, &sha256(&secret));
        // Its row here names the key it had there; there it is under another key now, and the old pieces are burned.
        let mut f = Feed::new(&me_key, &table::table_name(&SPACE, "files"), &blinded("files"), &ep);
        f.o.absorb(&n.net.0[&f.o.id_bytes()].clone());
        let row = serde_json::json!({ "key": table::hex(&old_key), "root": table::hex(&root0), "h": table::hex(&hsh), "n": -2, "pub": false, "app": "drive", "at": 5 });
        f.put(&mut n.net, "k/file1", &row.to_string(), None);
        n.seed_tail(&f.o);
        let there: Vec<u8> = if held == Held::OtherContent { content.iter().map(|b| b ^ 1).collect() } else { content.clone() };
        for st in n.net.0.values_mut().filter(|st| st.first() == Some(&2) && st.len() > 33 && st[1..33] == sha256(&secret)) {
            *st = recode::burned(&secret);
        }
        let key1 = files::content_key(&hsh, Some(&[0x71; 32]));
        let root1 = store_file(&mut n.net, &key1, &there, &[0; 32]);
        assert!(read_file(&n.net, &old_key, &root0).is_none(), "control: the old copy is gone");
        if held != Held::Later {
            crate::rekey_round::set_taken_for_tests(&mut h, &OTHER, "file1", key1, root1);
        }
        let now = |n: &Host2| {
            let (mut r, first) = Reading::new(&codes(), SPACE, ep.iter().copied().collect(), vec![me], &["files"]);
            run(&mut r, first, &n.net);
            let v: serde_json::Value = serde_json::from_slice(&r.rows("files")[b"k/file1".as_slice()].value).unwrap();
            let un = |k: &str| identity::unhex32(v[k].as_str().unwrap()).unwrap();
            (un("key") != old_key, v["n"].as_i64().unwrap(), read_file(&n.net, &un("key"), &un("root")).as_deref() == Some(&content[..]))
        };
        round_in(&mut h, &mut n, false);
        assert_eq!(now(&n), if held == Held::Same { (true, 0, true) } else { (false, -2, false) }, "{held:?}: {:?}", crate::testhost::said(&h));
        assert!(read_file(&n.net, &key1, &root1).is_some(), "{held:?}: the other space's copy is left alone");
        if held == Held::Later {
            assert!(!crate::rekey_round::marked_for_tests(&h).contains(&(me, SPACE)), "control: nothing to look at");
            crate::rekey_round::set_taken_for_tests(&mut h, &OTHER, "file1", key1, root1);
            assert!(crate::rekey_round::marked_for_tests(&h).contains(&(me, SPACE)), "one is held now: looked at again");
            h.set_secret(identity::UPKEEP_WAKEUPS, &60u64.to_le_bytes());
            round_in(&mut h, &mut n, false);
            assert_eq!(now(&n), (true, 0, true), "{held:?}: {:?}", crate::testhost::said(&h));
        }
    }
}

/// A FILE ATTACHED IN A SPACE WITH NO SALT — nothing was ever uploaded there: its first salt asked of the keys round
/// (`keys_round::first_salt`), as an upload asks it, and the file copied once there is one. CONTROL: a space with none due
/// asks for none.
#[test]
fn an_attached_file_asks_for_its_spaces_first_salt() {
    for attached in [true, false] {
        let World { mut h, mut n, content, hsh, old_key, root0, me_key, ep } = world_of_shape(true, true, Shape::Upload);
        let me = me_key.verifying_key().to_bytes();
        let mut f = Feed::new(&me_key, &table::table_name(&SPACE, "files"), &blinded("files"), &ep);
        f.o.absorb(&n.net.0[&f.o.id_bytes()].clone());
        f.put(&mut n.net, "salt", "", None);
        let row = |n: i64| serde_json::json!({ "key": table::hex(&old_key), "root": table::hex(&root0), "h": table::hex(&hsh), "n": n, "pub": false, "app": "drive", "at": 5 }).to_string();
        f.put(&mut n.net, "k/file1", &row(if attached { -2 } else { 0 }), None);
        n.seed_tail(&f.o);
        let asked = |h: &Secrets| crate::upkeep::keys_round::salt_asked(h, &me, &SPACE);
        round_in(&mut h, &mut n, false);
        assert_eq!(asked(&h), attached, "{:?}", crate::testhost::said(&h));
        if !attached {
            continue;
        }
        // The salt written (the keys round's, `a_spaces_first_salt…` in the simulations): the file copied under it.
        let salt = [0x73; 32];
        f.put(&mut n.net, "salt", &serde_json::json!({ "s": table::hex(&salt), "n": 0, "removals": 0 }).to_string(), None);
        n.seed_tail(&f.o);
        crate::rekey_round::clean_now(&mut h, &me, &SPACE, true);
        {
            use craftworks_identity::Host;
            h.set_secret(identity::UPKEEP_WAKEUPS, &60u64.to_le_bytes());
        }
        round_in(&mut h, &mut n, false);
        let (mut r, first) = Reading::new(&codes(), SPACE, ep.iter().copied().collect(), vec![me], &["files"]);
        run(&mut r, first, &n.net);
        let v: serde_json::Value = serde_json::from_slice(&r.rows("files")[b"k/file1".as_slice()].value).unwrap();
        let key = files::content_key(&hsh, Some(&salt));
        assert_eq!((v["key"].as_str(), v["n"].as_i64()), (Some(table::hex(&key).as_str()), Some(0)), "{:?}", crate::testhost::said(&h));
        assert_eq!(read_file(&n.net, &key, &identity::unhex32(v["root"].as_str().unwrap()).unwrap()).as_deref(), Some(&content[..]));
    }
}
