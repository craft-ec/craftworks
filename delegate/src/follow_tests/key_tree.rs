//! A SPACE's KEY TREE kept to its list by the node: members added and taken out.

use super::*;

// ---- K5: a BeeKEM space kept to its list by the node (docs/proposals/members-and-keys-beekem.md, K5) ----


impl Person {
    /// This account's BeeKEM member (one per account: from its space member seed).
    pub(crate) fn bee(&self) -> groups::Account {
        groups::Account::of(&identity::space_member_seed(&self.data))
    }
    /// Their CARD with their member on it, its rows FLUSHED into a tree (a card with many rows: what a node reads from
    /// blocks, fx 10-17 — before, it read such a card as having no member).
    pub(crate) fn publish_member_flushed(&self, net: &mut Net, nodes: &[Vec<u8>]) {
        self.publish_member(net, nodes);
        let key = SigningKey::from_bytes(&self.data);
        let mut o = data::Open::new(TAIL, &key.verifying_key().to_bytes(), "card");
        o.public = true;
        assert!(o.absorb(&net.st[&o.id_bytes()]));
        let Ok(data::Step::Ready(f)) = o.flush() else { panic!("the card flushes") };
        for (cid, st) in &f.blocks {
            let id = table::block_id(&o, cid, &contract_keys::code_hash(SEALED), &contract_keys::code_hash(BLOCK)).unwrap();
            net.st.insert(id, st.clone());
        }
        let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
        o.commit(key.sign(&p.signed_message(false, f.seq, &f.hash)).to_bytes()).unwrap();
        net.seed_tail(&o);
        // (Its rows are in the tree now: a reader that does not fetch blocks reads no member.)
        let mut bare = data::Open::new(TAIL, &key.verifying_key().to_bytes(), "card");
        bare.public = true;
        bare.absorb(&net.st[&o.id_bytes()]);
        assert!(matches!(bare.opened(), Ok(data::Step::Need(_))), "control: the card needs its blocks");
    }
    /// …its tree DEEPER THAN ONE LEVEL (`rounds` flushes of `per` filler rows each — a card a page keeps writing: k87-three
    /// on 81eec94, fy's card flushed into a tree whose root names inner blocks). The tree's depth (the reads it takes,
    /// one level each) returned: a control that it is past one.
    pub(crate) fn publish_member_flushed_deep(&self, net: &mut Net, nodes: &[Vec<u8>], inbox: bool, rounds: usize, per: usize) -> usize {
        self.publish_member_with(net, nodes, inbox);
        let key = SigningKey::from_bytes(&self.data);
        let mut o = data::Open::new(TAIL, &key.verifying_key().to_bytes(), "card");
        o.public = true;
        assert!(o.absorb(&net.st[&o.id_bytes()]));
        let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
        for r in 0..rounds {
            let ops = (0..per).map(|i| tail::Op::Set { key: format!("x/{r:03}/{i:03}").into_bytes(), value: vec![b'a' + (i % 26) as u8; 300] }).collect();
            let (seq, h) = o.prepare(ops).unwrap();
            o.commit(key.sign(&p.signed_message(false, seq, &h)).to_bytes()).unwrap();
            let Ok(data::Step::Ready(f)) = o.flush() else { panic!("the card flushes") };
            for (cid, st) in &f.blocks {
                let id = table::block_id(&o, cid, &contract_keys::code_hash(SEALED), &contract_keys::code_hash(BLOCK)).unwrap();
                net.st.insert(id, st.clone());
            }
            o.commit(key.sign(&p.signed_message(false, f.seq, &f.hash)).to_bytes()).unwrap();
        }
        net.seed_tail(&o);
        // (Its depth: how many rounds of blocks a reader needs, each level named by the one above.)
        let mut r = data::Open::new(TAIL, &key.verifying_key().to_bytes(), "card");
        r.public = true;
        r.absorb(&net.st[&o.id_bytes()]);
        let mut levels = 0;
        while let Ok(data::Step::Need(cids)) = r.opened() {
            levels += 1;
            for cid in cids {
                let id = table::block_id(&r, &cid, &contract_keys::code_hash(SEALED), &contract_keys::code_hash(BLOCK)).unwrap();
                assert!(r.absorb_block(&cid, &net.st[&id]), "a block of the card absorbs");
            }
            assert!(levels < 16, "the card's tree opens");
        }
        assert!(matches!(r.opened(), Ok(data::Step::Ready(_))), "the card opens whole");
        levels
    }
    /// Their CARD with their BeeKEM member on it (`beekem`: `{ cred, leaf }` — the page's `directory.setMember`).
    pub(crate) fn publish_member(&self, net: &mut Net, nodes: &[Vec<u8>]) {
        self.publish_member_with(net, nodes, false)
    }
    /// …and, `inbox`, its INBOX key too (where a history answer to it is sealed — FOUNDATION (f)).
    pub(crate) fn publish_member_with(&self, net: &mut Net, nodes: &[Vec<u8>], inbox: bool) {
        net.st.insert(id(IDLOG, &self.did), self.log.encode());
        let key = SigningKey::from_bytes(&self.data);
        let mut o = data::Open::new(TAIL, &key.verifying_key().to_bytes(), "card");
        o.public = true;
        let leaf: [u8; 32] = *self.bee().leaf_key().as_bytes();
        let cred = identity::space_member_credential(&self.did, &self.data, &self.mls_pub);
        let mut ops = vec![tail::Op::Set { key: b"beekem".to_vec(), value: json!({ "cred": hex(&cred), "leaf": hex(&leaf) }).to_string().into_bytes() }];
        if inbox {
            ops.push(tail::Op::Set { key: b"inbox".to_vec(), value: hex(&identity::inbox_public(&self.data)).into_bytes() });
        }
        if !nodes.is_empty() {
            ops.push(tail::Op::Set { key: b"nodes".to_vec(), value: serde_json::to_vec(&nodes.iter().map(|n| hex(n)).collect::<Vec<_>>()).unwrap() });
        }
        let (seq, h) = o.prepare(ops).unwrap();
        let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
        o.commit(key.sign(&p.signed_message(false, seq, &h)).to_bytes()).unwrap();
        net.seed_tail(&o);
    }
}

/// The OWNER's tree made (its first operation in its device's `pub-keyops`, listed in its catalog); B's card names its
/// member. `acts` as the test says.
pub(crate) fn bee_world(acts: &[serde_json::Value], b: &Person) -> World {
    bee_world_with(acts, b, false)
}
/// …its first operation stored as a public FILE of the space, its row naming it (as a page stores a large one).
pub(crate) fn bee_world_with(acts: &[serde_json::Value], b: &Person, as_file: bool) -> World {
    let mut w = world(acts, &[]);
    let me_key = SigningKey::from_bytes(&SEED);
    let cred = identity::credential(&w.owner.did, &w.member, &w.owner.mls_pub, &craftworks_account::owner_seed(&w.owner.entropy).unwrap());
    w.owner.publish_member(&mut w.net, &[cred]);
    b.publish_member(&mut w.net, &[]);
    let (_, first) = groups::Group::create(&SPACE, w.owner.bee()).unwrap();
    let s0 = identity::upkeep_mandate(&w.h, &w.member).map(|_| ()).unwrap();
    let _ = s0;
    let ep: Vec<(u64, [u8; 32])> = Vec::new();
    let cat = table::table_name(&SPACE, "tables");
    let mut c = Feed::new(&me_key, &cat, &cat, &[(0, epoch0(&w))]);
    c.put(&table::table_name(&SPACE, "acts"), r#"{"b":1}"#);
    c.put(&table::table_name(&SPACE, "pub-keyops"), r#"{"b":1}"#);
    w.net.seed_tail(&c.o);
    let name = table::table_name(&SPACE, "pub-keyops");
    let mut k = Feed::new(&me_key, &name, &name, &ep);
    k.o.public = true;
    if as_file {
        let refd = store_file(&mut w.net, &first);
        k.put(&hex(&sha2_of(&first)), &json!({ "file": refd }).to_string());
    } else {
        k.put(&hex(&sha2_of(&first)), &hex(&first));
    }
    w.net.seed_tail(&k.o);
    w
}

/// A PUBLIC FILE stored as a page stores one (its content's key, every part coded, its index): its reference.
fn store_file(net: &mut Net, bytes: &[u8]) -> serde_json::Value {
    use craftworks_files as files;
    let key = files::content_key(blake3::hash(bytes).as_bytes(), None);
    let plan = files::Plan::of(bytes.len() as u64);
    let per = plan.chunk * files::GEN;
    let mut stored = Vec::new();
    for g in 0..plan.gens {
        let part = &bytes[(g as usize * per).min(bytes.len())..((g as usize + 1) * per).min(bytes.len())];
        let pcs = files::encode(&key, &plan, g, part, files::EXTRA);
        for (_, p) in &pcs {
            net.st.insert(id(PIECE, &p.address), [&[2u8][..], &[0u8; 32], &p.state].concat());
        }
        stored.push(pcs.iter().map(|(j, p)| (*j, p.hash())).collect());
    }
    let (index, root) = files::index_hashed(&key, &plan, &stored);
    for p in index {
        net.st.insert(id(PIECE, &p.address), [&[2u8][..], &[0u8; 32], &p.state].concat());
    }
    craftworks_rules::rekey::file_ref(&hex(root), Some(&hex(SPACE)), &key, &root, &[0; 32], bytes.len() as u64, "file", "application/octet-stream")
}
/// A file READ BACK as a reader does, from the `files` crate alone (the test's own reader, not the node's).
fn read_back(net: &Net, refd: &serde_json::Value) -> Option<Vec<u8>> {
    use craftworks_files as files;
    let un = |k: &str| craftworks_identity::unhex32(refd[k].as_str()?);
    let (key, root_hash) = (un("key")?, un("root")?);
    let piece = |a: [u8; 32]| net.st.get(&id(PIECE, &a)).filter(|st| st.len() > 33).map(|st| st[33..].to_vec());
    let root = files::Root::open(&key, &root_hash, &piece(files::hashed_address(&key, &root_hash))?).ok()?;
    let mut out = Vec::new();
    for g in 0..root.plan.gens {
        let leaf = root.children[files::Root::leaf_of(g) as usize];
        let listed = files::open_leaf(&key, &root.plan, files::Root::leaf_of(g), &leaf, &piece(files::hashed_address(&key, &leaf))?).ok()?[files::Root::gen_slot(g)].clone();
        let mut d = files::Decoder::new(&key, &root.plan, g, listed.clone());
        for (j, _) in &listed {
            if let Some(st) = piece(files::fragment_address(&key, g, *j)) {
                let _ = d.add(*j, &st);
            }
        }
        out.extend(d.plain().ok()?);
    }
    Some(out)
}
pub(crate) fn epoch0(_: &World) -> [u8; 32] {
    S0
}
pub(crate) fn sha2_of(b: &[u8]) -> [u8; 32] {
    use sha2::Digest;
    sha2::Sha256::digest(b).into()
}
/// Every operation in the owner device's `pub-keyops`, as a reader takes them.
pub(crate) fn owner_ops(w: &World) -> Vec<Vec<u8>> {
    let name = table::table_name(&SPACE, "pub-keyops");
    let mut o = data::Open::new(TAIL, &w.member, &name);
    o.public = true;
    o.absorb(&w.net.st[&o.id_bytes()]);
    let Ok(data::Step::Ready(rows)) = o.opened() else { panic!("the feed reads") };
    // (A row is its operation, or names its file: read back. A member's binding beside its add — #68 — is neither, nor a
    // departed device's record beside a removal.)
    rows.iter()
        .filter(|(k, _)| craftworks_rules::members::binding_member(std::str::from_utf8(k).unwrap_or("")).is_none())
        .filter(|(k, _)| craftworks_rules::members::departed_device(std::str::from_utf8(k).unwrap_or("")).is_none())
        .filter_map(|(_, env)| craftworks_feed::open(env).and_then(|r| r.value))
        .map(|v| match craftworks_rules::members::keyop_row(std::str::from_utf8(&v).unwrap()).expect("a key operation's row") {
            craftworks_rules::members::KeyopRow::Op(o) => o,
            craftworks_rules::members::KeyopRow::File(f) => read_back(&w.net, &f).expect("its file reads back"),
        })
        .collect()
}
/// The owner's feed's MEMBER BINDINGS (#68): `(member, value)` for each `b/<member>` row.
pub(crate) fn owner_bindings(w: &World) -> Vec<([u8; 32], Vec<u8>)> {
    let name = table::table_name(&SPACE, "pub-keyops");
    let mut o = data::Open::new(TAIL, &w.member, &name);
    o.public = true;
    o.absorb(&w.net.st[&o.id_bytes()]);
    let Ok(data::Step::Ready(rows)) = o.opened() else { panic!("the feed reads") };
    rows.iter()
        .filter_map(|(k, env)| Some((craftworks_rules::members::binding_member(std::str::from_utf8(k).ok()?)?, craftworks_feed::open(env)?.value?)))
        .collect()
}
/// B's page: merges every operation (no check needed for this reading: the operations are the node's own).
/// (Its leaves: every person the test made — 11-03: a FIXED list of seeds here had every add of a person made with
/// another seed wait, and `merged` showed it unplaced though the node had added it correctly.)
struct Anyone;
impl groups::Check for Anyone {
    fn account_of(&self, _: &[u8; 32]) -> Option<String> {
        Some("x".into())
    }
    fn listed(&self, _: &str) -> bool {
        true
    }
    fn allows(&self, _: &[u8; 32], _: bool, _: &[u8; 32]) -> bool {
        true
    }
    fn creator(&self) -> Option<String> {
        Some("x".into())
    }
    // (Every person these tests make: each one's published leaf — an add is taken only with it.)
    fn leaf_of(&self, m: &[u8; 32]) -> Option<[u8; 32]> {
        PEOPLE.with(|l| l.borrow().iter().find(|(id, _)| id == m).map(|(_, leaf)| *leaf))
    }
}
pub(crate) fn merged(p: &Person, ops: &[Vec<u8>]) -> groups::Group {
    let mut g = groups::Group::empty(&SPACE, p.bee());
    let mut pending = ops.to_vec();
    for _ in 0..8 {
        pending.retain(|op| g.merge(op, &Anyone) == groups::Merged::Waiting);
    }
    // (Nothing left waiting: a helper that cannot judge an operation says so, never shows a placement it did not reach.)
    assert!(pending.is_empty(), "merged: {} operation(s) still waiting — a member whose leaf this helper does not know?", pending.len());
    g
}

/// FLOW 1 + 3 — B LISTED, every page closed: the OWNER's NODE adds B (by the act that lets it in) and changes the key;
/// B, reading the operations, is placed and derives the generation the node kept. The next round: nothing.
/// Control — B NOT listed: nobody added.
#[test]
fn k5_the_node_adds_a_listed_member_every_page_closed() {
    let b = person(0x52);
    let mut w = bee_world(&[json!({ "act": "added", "did": b.id(), "at": 10 })], &b);
    let before = owner_ops(&w).len();
    w.run();
    let ops = owner_ops(&w);
    assert_eq!(ops.len(), before + 2, "an add and a key change: {:?}", w.said());
    let mut gb = merged(&b, &ops);
    assert!(gb.placed(), "B placed: {:?}", w.said());
    let mut go = merged(&w.owner, &ops);
    let (n, k) = go.current_now().expect("a single head");
    assert!(gb.generations().contains(&(n, k)), "B reaches the generation the owner writes with");
    assert_eq!(identity::epoch_secret(&w.h, &w.member, SPACE, n), Some(k), "the node kept it as the space's epoch");
    let again = w.run();
    assert_eq!(owner_ops(&w).len(), ops.len(), "nothing more: {:?} {:?}", w.said(), World::writes(&again));

    // CONTROL: no act lets B in — nothing added.
    let mut c = bee_world(&[], &b);
    c.run();
    // (The creation alone has no root: its one key change made — `Group::due`, a rootless tree — and nobody added.)
    assert_eq!(owner_ops(&c).len(), 2, "nobody added, one key change: {:?}", c.said());
    assert!(!merged(&b, &owner_ops(&c)).placed());
}

/// FLOW 6 — B placed, then the acts put B out: the node removes B and changes the key; B does not reach the new
/// generation. Control: the owner does.
#[test]
fn k5_the_node_takes_out_a_member_the_list_put_out() {
    let b = person(0x53);
    let added = json!({ "act": "added", "did": b.id(), "at": 10 });
    let mut w = bee_world(&[added.clone()], &b);
    w.run();
    let placed = owner_ops(&w);
    assert!(merged(&b, &placed).placed());
    // The acts now put B out (the owner's device writes the removal).
    let me_key = SigningKey::from_bytes(&SEED);
    let mut a = Feed::new(&me_key, &table::table_name(&SPACE, "acts"), &blinded("acts"), &[(0, epoch0(&w))]);
    a.put("a0", &added.to_string());
    a.put("a1", &json!({ "act": "remove", "did": b.id(), "at": 20 }).to_string());
    w.net.seed_tail(&a.o);
    w.run();
    let ops = owner_ops(&w);
    assert_eq!(ops.len(), placed.len() + 2, "a removal and a key change: {:?}", w.said());
    let (n, k) = merged(&w.owner, &ops).current_now().expect("a single head");
    assert!(!merged(&b, &ops).generations().iter().any(|(x, _)| *x == n), "B does not reach the new generation");
    assert!(merged(&w.owner, &ops).generations().contains(&(n, k)), "control: the owner does");
}

/// #68 THE BINDING TRAVELS WITH THE ADD, end to end on the node: the node adds B and writes B's binding beside the add
/// (`b/<member>`, B's card value); B is then KICKED and rewrites its card WITHOUT its member. A FRESH node (nothing
/// learned, nothing saved) still judges B's add from the binding and takes B out. CONTROL: the same fresh node where B's
/// key log does not verify the binding (another account's log at B's address — no data key it ever named) waits on
/// B's add and takes nobody out.
#[test]
fn k68_a_fresh_node_judges_an_add_whose_member_dropped_its_card() {
    let b = person(0x68);
    let added = json!({ "act": "added", "did": b.id(), "at": 10 });
    let mut w = bee_world(&[added.clone()], &b);
    w.run();
    let placed = owner_ops(&w);
    assert!(merged(&b, &placed).placed(), "B added by the node: {:?}", w.said());
    let bid: [u8; 32] = b.bee().id.0.to_bytes();
    let binds = owner_bindings(&w);
    assert_eq!(binds.iter().map(|(m, _)| *m).collect::<Vec<_>>(), vec![bid], "B's binding written beside its add");
    assert_eq!(craftworks_account::beekem_binding_did(&binds[0].1), Some(b.did), "…its card value: B's credential");
    // (Bounded: the next round, in step, writes nothing — the binding is never written again.)
    let again = w.run();
    assert_eq!(World::writes(&again), 0, "nothing written again: {:?}", w.said());
    // A FRESH node: the owner's feed as the network has it; B kicked, its card naming no member now.
    let fresh = |log_ok: bool| {
        let mut f = bee_world(&[added.clone(), json!({ "act": "remove", "did": b.id(), "at": 20 })], &b);
        let feed = data::Open::new(TAIL, &f.member, &table::table_name(&SPACE, "pub-keyops")).id_bytes();
        f.net.st.insert(feed, w.net.st[&feed].clone());
        b.publish(&mut f.net, &[]);
        if !log_ok {
            // (Another account's key log where B's is: its data keys never signed B's credential.)
            f.net.st.insert(id(IDLOG, &b.did), person(0x69).log.encode());
        }
        f.run();
        f
    };
    let f = fresh(true);
    let ops = owner_ops(&f);
    assert_eq!(ops.len(), placed.len() + 2, "B's add judged from its binding, B taken out — a removal and a key change: {:?}", f.said());
    assert!(f.said().iter().any(|s| s.contains("1 removed")), "said: {:?}", f.said());
    assert!(!merged(&b, &ops).generations().iter().any(|(x, _)| Some(*x) == merged(&f.owner, &ops).current_now().map(|c| c.0)), "B does not reach the new generation");
    // (CONTROL: the binding unverified, B's add waits — the fresh node takes nobody out.)
    let c = fresh(false);
    assert!(c.said().iter().all(|s| !s.contains("1 removed")), "control: nobody taken out: {:?}", c.said());
    assert!(owner_ops(&c).len() < placed.len() + 2, "control: no removal written: {:?}", c.said());
}
