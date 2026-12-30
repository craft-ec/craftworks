//! The core, asked and answered with no node: what it frames, what it reads.
use super::*;

/// A build of the identity delegate (its code nothing real), as the page names one.
const A_BUILD: &[u8] = b"\0asm\x01\0\0\0";
fn a_build() -> freenet_stdlib::prelude::DelegateKey {
    wire::delegate_from_code(A_BUILD).1
}

/// ONE COPY PER CONTRACT (live upgrade gate on 82a575a, 12-06): a contract read first as a PLAIN read (its answer in
/// `got`) and then opened as a tail reads its rows — never "present at seq 0, no rows". Negative control: the core
/// before (`NO_GOT_INTO_TAIL`) — the tail opens empty. Control: a tail with nothing held opens empty.
#[test]
fn a_tail_opened_after_a_plain_read_of_its_contract_holds_that_state() {
    use ed25519_dalek::{Signer, SigningKey};
    let code: &[u8] = b"\0asm\x01\0\0\0";
    let key = SigningKey::from_bytes(&[6; 32]);
    let member = key.verifying_key().to_bytes();
    let mut w = data::Open::new(code, &member, "card");
    w.set_table_key([7; 32]);
    let p = craftec_register_contract::wire::Params::parse(&w.params).unwrap();
    for k in ["handle", "nodes"] {
        let (seq, h) = w.prepare_row(k.as_bytes(), b"v").unwrap();
        let sig = key.sign(&p.signed_message(false, seq, &h)).to_bytes();
        w.commit(sig).unwrap();
    }
    let state = w.state();
    let id = w.id_bytes();
    let open = |no: bool| {
        NO_GOT_INTO_TAIL.with(|f| f.set(no));
        let mut c = Core::new(a_build());
        c.got.insert(id, state.clone());
        let got = c.tail_open(code, &member, "card");
        assert_eq!(got, id, "the same contract");
        let seq = c.tail(&id).unwrap().writer.seq();
        NO_GOT_INTO_TAIL.with(|f| f.set(false));
        seq
    };
    assert_eq!(open(false), 2, "the held state taken into the tail as it opens");
    assert_eq!(open(true), 0, "NEGATIVE CONTROL (82a575a): the tail opens empty");
    let mut c = Core::new(a_build());
    c.tail_open(code, &member, "card");
    assert_eq!(c.tail(&id).unwrap().writer.seq(), 0, "control: nothing held, nothing taken");
}

#[test]
fn identity_requests_frame_and_ids_advance() {
    let mut c = Core::new(a_build());
    let (a, fa) = c.frames_identity(&Request::Lock).unwrap();
    let (b, _) = c.frames_identity(&Request::Who).unwrap();
    assert_eq!((a, b), (1, 2));
    assert!(!fa.is_empty());
    assert!(!c.frames_register_identity(A_BUILD).unwrap().is_empty());
    // Named as the release names it, the same build; another build's code is never registered as this one.
    assert_eq!(build_named(&build_name(&a_build())).unwrap(), a_build());
    assert!(c.frames_register_identity(b"\0asm\x01\0\0\0another").is_err());
}

/// Several questions go in one message, in their order, each with its own id; control: a registration is not a question.
#[test]
fn questions_go_together_in_one_message() {
    use freenet_stdlib::client_api::{ClientRequest, DelegateRequest};
    let mut c = Core::new(a_build());
    let (_, a) = c.frames_identity(&Request::Lock).unwrap();
    let (_, b) = c.frames_identity(&Request::Who).unwrap();
    let one = c.frames_together(&[a[0].clone(), b[0].clone()]).unwrap();
    let of = |f: &[u8]| match bincode::deserialize::<ClientRequest>(f).unwrap() {
        ClientRequest::DelegateOp(DelegateRequest::ApplicationMessages { key, inbound, .. }) => (key, inbound.iter().map(|m| format!("{m:?}")).collect::<Vec<_>>()),
        other => panic!("not a question: {other:?}"),
    };
    assert_eq!(of(&one), (a_build(), [of(&a[0]).1, of(&b[0]).1].concat()));
    let register = c.frames_register_identity(A_BUILD).unwrap();
    assert!(c.frames_together(&[a[0].clone(), register[0].clone()]).is_err());
    assert!(c.frames_together(&[]).is_err());
}

/// An earlier build is asked for a space's EPOCH SECRETS (10-18: what its handover left behind) — framed to it;
/// and to close its session (12-24); control: anything else (a grant, a forget) still refused there.
#[test]
fn an_earlier_build_is_asked_for_a_spaces_keys_and_nothing_else() {
    let mut c = Core::new(a_build());
    let prior = "AP3BuSjFrhJ45Fg7iTvsFb2ER8Hda3iXR3eXjTfrLvnQ:9gcqi8176H7WehFLSqsT1s6BZBxJD4DfX2X4g2Sma7r2";
    let (_, f) = c.frames_prior(prior, &Request::EpochSecrets { space: [5; 32], below: 1 << 24 }).expect("a space's keys may be asked of an earlier build");
    assert!(!f.is_empty());
    assert!(c.frames_prior(prior, &Request::Lock).is_ok(), "its session may be closed");
    assert!(c.frames_prior(prior, &Request::Forget).is_err(), "control: nothing there is ever erased");
    assert!(c.frames_prior(prior, &Request::Grant { tables: vec!["x".into()] }).is_err(), "control: nor a grant");
}

#[test]
fn a_handover_is_addressed_to_the_earlier_build_it_names() {
    let mut c = Core::new(a_build());
    let prior = "AP3BuSjFrhJ45Fg7iTvsFb2ER8Hda3iXR3eXjTfrLvnQ:9gcqi8176H7WehFLSqsT1s6BZBxJD4DfX2X4g2Sma7r2";
    let (_, to_prior) = c.frames_prior(prior, &Request::Handover { pin: "123456".into() }).unwrap();
    let has = |f: &[Vec<u8>], k: &[u8]| f.iter().any(|b| b.windows(k.len()).any(|w| w == k));
    let key = bs58::decode("AP3BuSjFrhJ45Fg7iTvsFb2ER8Hda3iXR3eXjTfrLvnQ")
        .into_vec()
        .unwrap();
    assert!(has(&to_prior, &key), "addressed to the earlier build's key");
    let (_, to_this) = c
        .frames_identity(&Request::Handover {
            pin: "123456".into(),
        })
        .unwrap();
    assert!(
        !has(&to_this, &key),
        "control: this build's own request does not carry it"
    );
    assert!(c.frames_prior("no-colon", &Request::Handover { pin: "1".into() }).is_err());
    assert!(c.frames_prior("abc:def", &Request::Handover { pin: "1".into() }).is_err());
}

/// A LOST block whose whole group is ALREADY HELD (owner 10-07: one block of `spacekeys` was not on the network; the
/// page held every other member of its group, so nothing was left to fetch — and that empty fetch was taken for
/// "no group": the block was declared lost, never rebuilt). The group is named, nothing asked, and it rebuilds.
#[test]
fn a_lost_block_whose_group_is_all_held_is_rebuilt_not_declared_lost() {
    use ed25519_dalek::{Signer, SigningKey};
    let code: &[u8] = b"\0asm\x01\0\0\0";
    let key = SigningKey::from_bytes(&[5; 32]);
    let member = key.verifying_key().to_bytes();
    let sign = |o: &data::Open, seq: u64, h: [u8; 32]| {
        let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
        key.sign(&p.signed_message(false, seq, &h)).to_bytes()
    };
    // A WRITER makes a tree of several leaves (as the data crate's own repair test).
    let mut w = data::Open::new(code, &member, "notes");
    w.set_table_key([7; 32]);
    for round in 0..6 {
        for i in 0..data::FLUSH_AT {
            let (seq, h) = w.prepare_row(format!("{round:02}-{i:03}").as_bytes(), "x".repeat(200).as_bytes()).unwrap();
            let s = sign(&w, seq, h);
            w.commit(s).unwrap();
        }
        let Ok(data::Step::Ready(f)) = w.flush() else { panic!("ready") };
        let s = sign(&w, f.seq, f.hash);
        w.commit(s).unwrap();
    }
    let root = w.writer.body().root.unwrap();
    let node = freenet_prolly::store::load(&w.blocks, &root).unwrap();
    let lost = node.child(1).0;
    let by = w.writes.unwrap();
    let net = |c: &freenet_prolly::Cid| data::seal_block(&[7; 32], by, c, &contract_keys::block::block_state(c, w.blocks.0.get(c).unwrap()).unwrap());
    // A READER in the core: every block of the tree held but the lost one — its whole group with it.
    let mut c = Core::new(a_build());
    let mut r = data::Open::new(code, &member, "notes");
    r.set_table_key([7; 32]);
    assert!(r.absorb(&w.writer.state()));
    for b in w.blocks.0.keys().copied().collect::<Vec<_>>() {
        if b != lost {
            assert!(r.absorb_block(&b, &net(&b)), "a block absorbs");
        }
    }
    let group = r.repair_group(&lost);
    let id = [0x11; 32];
    c.tails.insert(id, r);
    let asked = c.want(&id, &[lost]).expect("the lost block is asked for");
    let lost_contract = bytes32("contract", &asked[0]).unwrap();
    assert!(group.is_some(), "the writer's tree names a group for it");
    let g = c.tail_group(&id, &lost_contract).expect("its group is named, though nothing of it is left to fetch");
    assert!(g.is_empty(), "every member held: nothing asked");
    assert_eq!(c.tail_rebuild(&lost_contract), Ok(true), "rebuilt from what is held");
    // …and PUT BACK: the read names it by the contract it was asked at (the network's address), never its cid.
    let put = c.tail_keep_put(&id, &lost_contract).expect("a put back is made");
    assert!(put.is_some(), "the rebuilt block is put back, under the address it was lost at");
    assert_eq!(put.unwrap().0, bs58::encode(lost_contract).into_string(), "at the very contract that was not there");
}

/// A table's HISTORY over a NETWORK (contract → state): a writer whose table goes through versions `v1`, `v2`, `v3`
/// under one epoch's key and `v4` under the next, each flush's blocks put where the flush places them and each
/// replaced root logged; a reader in the core that holds the tail's state alone.
struct Versions {
    net: std::collections::HashMap<[u8; 32], Vec<u8>>,
    w: data::Open,
    /// Every tree block ever flushed, in the clear.
    blocks: freenet_prolly::store::MemBlocks,
    key: ed25519_dalek::SigningKey,
    /// Each version's root, and the contract it was put at.
    roots: Vec<(freenet_prolly::Cid, [u8; 32])>,
    c: Core,
}
const OLD_CODE: &[u8] = b"\0asm\x01\0\0\0";
const OLD_ID: [u8; 32] = [0x22; 32];
impl Versions {
    fn contract(p: (bool, [u8; 32])) -> [u8; 32] {
        wire::block::contract_for(if p.0 { b"sealed" } else { b"block" }, &p.1)
    }
    fn commit(&mut self, (seq, h): (u64, [u8; 32])) {
        use ed25519_dalek::Signer;
        let p = craftec_register_contract::wire::Params::parse(&self.w.params).unwrap();
        let s = self.key.sign(&p.signed_message(false, seq, &h)).to_bytes();
        self.w.commit(s).unwrap();
    }
    fn version(&mut self, v: &str, at: u64) {
        // (Every row each time: no version shares a leaf with another.)
        for i in 0..40 {
            let step = self.w.prepare_row(format!("r{i:02}").as_bytes(), format!("{v}{}", "x".repeat(200)).as_bytes()).unwrap();
            self.commit(step);
        }
        let (was, prior, found) = (self.w.root(), self.w.root_log(), self.w.found());
        let Ok(data::Step::Ready(f)) = self.w.flush() else { panic!("ready") };
        for (sealed, params, state) in f.placed().unwrap() {
            self.net.insert(Self::contract((sealed, params)), state.to_vec());
        }
        for (c, sealed) in &f.blocks {
            let plain = [[11; 32], [22; 32]].iter().find_map(|k| data::open_block(k, c, sealed)).expect("one of its keys opens it");
            self.blocks.insert(*c, &plain[1..]); // (`kind ‖ body`)
        }
        self.commit((f.seq, f.hash));
        let root = self.w.root().unwrap();
        self.roots.push((root, Self::contract(self.w.block_params(&root).unwrap())));
        if let Some(was) = was {
            let step = self.w.prepare_root_log(&prior, &found, was, at, 0, 200).unwrap();
            self.commit(step);
        }
    }
    fn new() -> Versions {
        let key = ed25519_dalek::SigningKey::from_bytes(&[5; 32]);
        let member = key.verifying_key().to_bytes();
        let open = || {
            let mut o = data::Open::new(OLD_CODE, &member, "notes");
            o.set_table_key([7; 32]);
            o
        };
        let mut v = Versions { net: Default::default(), blocks: Default::default(), w: open(), key, roots: Vec::new(), c: Core::new(a_build()) };
        v.w.epoch_key(1, Some([11; 32]), true);
        v.version("v1", 0);
        v.version("v2", 1_000);
        v.version("v3", 2_000);
        v.w.epoch_key(2, Some([22; 32]), true);
        v.version("v4", 3_000);
        let mut r = open();
        r.epoch_key(2, Some([22; 32]), true);
        assert!(r.absorb(&v.w.writer.state()));
        v.c.set_sealed_code(b"sealed");
        v.c.set_block_code(b"block");
        v.c.tails.insert(OLD_ID, r);
        v
    }
    /// What the page's `blocks.fetch` does of one block: asked, its group beside it; whether it is held after.
    fn fetch(&mut self, contract: &str) -> bool {
        let lost = bytes32("contract", contract).unwrap();
        let group = self.c.tail_group(&OLD_ID, &lost);
        for c in std::iter::once(contract.to_string()).chain(group.clone().unwrap_or_default()) {
            let c = bytes32("contract", &c).unwrap();
            let Some(state) = self.net.get(&c) else { continue };
            for (tail, cid) in self.c.wanted.get(&c).cloned().unwrap_or_default() {
                assert!(self.c.tails.get_mut(&tail).unwrap().absorb_block(&cid, state), "what the network has there is that block");
            }
        }
        if group.is_ok() { self.c.tail_rebuild(&lost).unwrap() } else { self.net.contains_key(&lost) }
    }
    /// The page's keep of a history (`packages/storage.js` `historyOf`): its groups' contracts, and the counts.
    fn keep(&mut self, since: u64) -> (Vec<[u8; 32]>, usize, usize) {
        let mut gone = Vec::new();
        for _ in 0..20 {
            match self.c.tail_history_asset(&OLD_ID, since, &gone).unwrap() {
                HistoryOut::Need(cs) => {
                    for c in cs {
                        if !self.fetch(&c) {
                            gone.push(bytes32("contract", &c).unwrap());
                        }
                    }
                }
                HistoryOut::Keys(e) => {
                    assert_eq!(e, [1], "the epoch the old trees are under");
                    self.c.tails.get_mut(&OLD_ID).unwrap().epoch_key(1, Some([11; 32]), false);
                }
                HistoryOut::Ready { groups, lost, expired, unkeyed } => {
                    assert_eq!(unkeyed, 0);
                    return (groups.iter().flat_map(|g| &g.1).map(|s| bytes32("contract", &s.1).unwrap()).collect(), lost, expired);
                }
            }
        }
        panic!("the history did not finish loading")
    }
    fn value(&mut self, root: freenet_prolly::Cid) -> Option<String> {
        for _ in 0..20 {
            match self.c.tail_value_at(&OLD_ID, &root, b"r07").unwrap() {
                OldRead::Need(cs) => {
                    for c in cs {
                        if !self.fetch(&c) {
                            return None;
                        }
                    }
                }
                OldRead::Keys(e) => {
                    assert_eq!(e, [1]);
                    self.c.tails.get_mut(&OLD_ID).unwrap().epoch_key(1, Some([11; 32]), false);
                }
                OldRead::Ready(v) => return v.map(|b| String::from_utf8(b[..2].to_vec()).unwrap()),
            }
        }
        panic!("the read did not finish")
    }
    /// A version's root GONE from the network, and (`parity`) every recovery copy of it.
    fn lose_root(&mut self, i: usize, parity: bool) {
        let (root, at) = self.roots[i];
        assert!(self.net.remove(&at).is_some(), "it was there");
        if parity {
            let body = self.blocks.0.get(&root).unwrap();
            for (cid, _) in engine::repair::root_parity(body).unwrap() {
                assert!(self.net.remove(&Self::contract((true, data::block_address(&[11; 32], &cid)))).is_some());
            }
        }
    }
}

/// AFTER A KEY CHANGE an old version is looked for WHERE IT WAS PUT, under the key it was put with (12-24, v467: two
/// spaces' old blocks asked for at addresses made from the new key, where nothing was ever put — "not on the
/// network"): every version reads back, and every block the history's keep lists is there.
#[test]
fn versions_from_before_a_key_change_are_found_where_they_were_put() {
    let mut v = Versions::new();
    let roots: Vec<_> = v.roots.iter().map(|r| r.0).collect();
    assert_eq!(roots.iter().map(|r| v.value(*r)).collect::<Vec<_>>(), ["v1", "v2", "v3", "v4"].map(|s| Some(s.to_string())));
    let (listed, lost, expired) = v.keep(0);
    assert_eq!((lost, expired), (0, 0));
    assert!(v.roots[..3].iter().all(|r| listed.contains(&r.1)), "each replaced root is kept");
    assert!(listed.iter().all(|c| v.net.contains_key(c)), "each block kept is asked for where it is");
    // CONTROL: at the current tree's key, nothing of them is there.
    assert!(!v.net.contains_key(&Versions::contract(v.w.block_params(&roots[0]).unwrap())));
}

/// A LOST OLD PIECE costs its own version, never the rest of the history (12-24, v467: it stopped a table's whole
/// history being kept): `v2`'s root gone with every recovery copy — `v1` and `v3` are listed whole, the loss is
/// counted. And a version past the retention is not kept.
#[test]
fn a_lost_old_piece_leaves_the_rest_of_the_history_kept() {
    let whole = Versions::new().keep(0).0;
    let mut v = Versions::new();
    v.lose_root(1, true);
    let (listed, lost, expired) = v.keep(0);
    assert_eq!((lost, expired), (1, 0));
    assert!(listed.len() < whole.len(), "what only v2 reaches is not listed");
    let there: std::collections::HashSet<_> = listed.iter().collect();
    for i in [0, 2] {
        let root = v.roots[i].0;
        assert!(there.contains(&v.roots[i].1));
        let node = freenet_prolly::store::load(&v.blocks, &root).unwrap();
        assert!(!node.is_leaf(), "a version of several leaves (else this proves little)");
        for n in 0..node.len() {
            let at = Versions::contract((true, data::block_address(&[11; 32], &node.child(n).0)));
            assert!(there.contains(&at), "every leaf of v{} is kept", i + 1);
            assert!(v.c.tail_keep_put(&OLD_ID, &at).unwrap().is_some(), "and can be put again");
        }
    }
    let (r1, r2, r3) = (v.roots[0].0, v.roots[1].0, v.roots[2].0);
    assert_eq!((v.value(r1), v.value(r2), v.value(r3)), (Some("v1".into()), None, Some("v3".into())));
    // Past the retention: v1 (replaced at 1 000) is not kept, the later ones are.
    let mut v = Versions::new();
    let (listed, lost, expired) = v.keep(1_500);
    assert_eq!((lost, expired), (0, 1));
    assert!(!listed.contains(&v.roots[0].1) && listed.contains(&v.roots[2].1));
}

/// A REPLACED VERSION IS REBUILT FROM ITS RECOVERY COPIES: its root gone, the parity logged with it brings it back —
/// verified against its id — and it is put back at the very contract it was lost at. So is a leaf, from its group.
#[test]
fn a_replaced_version_is_rebuilt_from_its_recovery_copies() {
    let mut v = Versions::new();
    v.lose_root(0, false);
    let (root, at) = v.roots[0];
    let leaf = freenet_prolly::store::load(&v.blocks, &root).unwrap().child(1).0;
    let leaf_at = Versions::contract((true, data::block_address(&[11; 32], &leaf)));
    v.net.remove(&leaf_at).expect("it was there");
    assert_eq!(v.value(root).as_deref(), Some("v1"));
    let (listed, lost, _) = v.keep(0);
    assert_eq!(lost, 0, "nothing is lost: both were rebuilt");
    for c in [at, leaf_at] {
        assert!(listed.contains(&c));
        let (name, _) = v.c.tail_keep_put(&OLD_ID, &c).unwrap().expect("a put back is made");
        assert_eq!(name, bs58::encode(c).into_string(), "at the contract it was lost at");
    }
}

/// A WRITE IS SPACED (G2c 3c/3d.5, FOUNDATION; live k92 12-02: B's card seq 2 and 3 sent 87 ms apart, seq 3 dropped by
/// freenet's 100 ms rule at fx, never repaired): a second UPDATE of a tail within `UPDATE_GAP_MS` of this page's last
/// is HELD, and after the gap sent AS ITS OWN DELTA — which a host holding the step before takes, and a host holding
/// ANOTHER device's step at that seq refuses (a whole state would have overwritten it by rank). CONTROL: a step past
/// the gap goes out at once.
#[test]
fn a_second_update_within_the_gap_is_held_and_sent_as_its_delta() {
    use ed25519_dalek::{Signer, SigningKey};
    let code: &[u8] = b"\0asm\x01\0\0\0";
    let key = SigningKey::from_bytes(&[5; 32]);
    let member = key.verifying_key().to_bytes();
    let sign = |o: &data::Open, seq: u64, h: [u8; 32]| {
        let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
        key.sign(&p.signed_message(false, seq, &h)).to_bytes()
    };
    let mut c = Core::new(a_build());
    let id = c.tail_open(code, &member, "card");
    c.tail(&id).unwrap().set_table_key([7; 32]);
    let step = |c: &mut Core, k: &str, now: u64| {
        let o = c.tail(&id).unwrap();
        let (seq, h) = o.prepare_row(k.as_bytes(), b"v").unwrap();
        let sig = sign(o, seq, h);
        let send = o.commit(sig).unwrap();
        c.send_spaced(&id, send, now).unwrap()
    };
    assert!(step(&mut c, "a", 900).is_ok(), "the first step (a PUT) goes out");
    let after_a = c.tail(&id).unwrap().state();
    assert!(step(&mut c, "b", 1000).is_ok(), "an UPDATE with none before it goes out at once");
    let after_b = c.tail(&id).unwrap().state();
    // THE SECOND, 87 ms later: held to the gap's end.
    assert_eq!(step(&mut c, "c", 1087), Err(13), "held 13 ms");
    let held = match c.held_send.get(&id) {
        Some(data::Send::Update(d)) => d.clone(),
        _ => panic!("the step is held as its delta"),
    };
    assert!(!c.send_held(&id, 1100).expect("its turn").is_empty());
    // A HOST (the Tail contract's merge): at "b" it takes the held delta — at the latest step; at "a" (it missed "b")
    // it does NOT — nothing is overwritten, the fork is read again (a whole state would have won by rank).
    let params = c.tail(&id).unwrap().params.clone();
    let p = craftec_register_contract::wire::Params::parse(&params).unwrap();
    let at = |st: &[u8]| craftec_tail_contract::read(&params, st).and_then(|(_, t)| t);
    let latest = c.tail(&id).unwrap().writer.seq();
    let host = craftec_tail_contract::absorb(at(&after_b), &held, &p).map(|t| t.signed.seq);
    assert_eq!(host, Some(latest), "a host at the step before takes it");
    let other = craftec_tail_contract::absorb(at(&after_a), &held, &p).map(|t| t.signed.seq);
    assert_eq!(other, Some(1), "a delta never lands past a step its host lacks");
    // CONTROL: past the gap — at once.
    assert!(step(&mut c, "d", 1300).is_ok(), "a step past the gap goes out at once");
}

/// VERSIONED COPIES, the page's half (FOUNDATION §2): a step's copy is put at V(X, seq) with its whole state; a READER
/// held at seq 1 with a record naming seq 3 reads V(X, 3) — and takes it (into its tail, and as an UPDATE of X on its
/// node); a forged copy is not taken. CONTROLS: held at the step named — nothing read; no Sealed code — nothing.
#[test]
fn a_step_puts_its_copy_and_a_reader_behind_takes_it() {
    use ed25519_dalek::{Signer, SigningKey};
    let code: &[u8] = b"\0asm\x01\0\0\0";
    let key = SigningKey::from_bytes(&[5; 32]);
    let member = key.verifying_key().to_bytes();
    let mut w = Core::new(a_build());
    w.set_sealed_code(b"sealed code");
    let id = w.tail_open(code, &member, "card");
    w.tail(&id).unwrap().set_table_key([7; 32]);
    let mut states = Vec::new();
    for k in ["a", "b", "c"] {
        let o = w.tail(&id).unwrap();
        let (seq, h) = o.prepare_row(k.as_bytes(), b"v").unwrap();
        let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
        let sig = key.sign(&p.signed_message(false, seq, &h)).to_bytes();
        o.commit(sig).unwrap();
        assert!(w.frames_tail_versioned(&id).unwrap().is_some(), "each step's copy put");
        states.push(w.tail(&id).unwrap().state());
    }
    // THE READER: held at seq 1.
    let mut r = Core::new(a_build());
    let rid = r.tail_open(code, &member, "card");
    assert!(r.tail(&rid).unwrap().absorb(&states[0]));
    assert_eq!(r.versioned_wanted(&rid, 3), None, "control: no Sealed code — nothing read");
    r.set_sealed_code(b"sealed code");
    assert_eq!(r.versioned_wanted(&rid, 1), None, "control: held at the step named");
    let v = r.versioned_wanted(&rid, 3).expect("behind: its copy read");
    let addr = data::versioned_address(&rid, &data::tail_version(3));
    assert_eq!(v[..], wire::block::block_contract(b"sealed code", &addr).key().id().as_bytes()[..32], "V(X, 3)");
    assert!(r.frames_versioned_take(&rid, b"forged bytes, no state of this tail at all", 3).unwrap().is_none(), "a forged copy is a miss");
    assert_eq!(r.tail(&rid).unwrap().seq(), 1);
    assert!(r.frames_versioned_take(&rid, &states[2], 3).unwrap().is_some(), "taken: an UPDATE of X");
    assert_eq!(r.tail(&rid).unwrap().seq(), 3, "and into its tail here");
}

/// VERSIONED COPIES OF A SET, the page's half (G2c 3c/3d.7): a bag write's copies — one per item, at V(bag, its
/// hash), its one-item state; a READER whose bag lacks the item named reads V(bag, item) and takes it (merged by the
/// union, an UPDATE of the bag); a copy of another item is a miss. CONTROLS: held — nothing read; no Sealed code —
/// nothing.
#[test]
fn a_bag_write_puts_a_copy_per_item_and_a_reader_lacking_one_takes_it() {
    use account::versioned::Kind;
    let bag_code: &[u8] = b"the bag's code";
    let a = [3u8; 32];
    let (x, y) = (craftworks_bag_contract::grind(&a, &[1; 48]), craftworks_bag_contract::grind(&a, &[2; 48]));
    let both = craftworks_bag_contract::encode(&a, &[x.clone(), y.clone()]);
    let only_y = craftworks_bag_contract::encode(&a, &[y.clone()]);
    let (_, c, _) = wire::puts::contract(bag_code, &a, &[]);
    let id: [u8; 32] = c.key().id().as_bytes().try_into().unwrap();
    let mut w = Core::new(a_build());
    assert!(w.frames_set_versioned(&id, Kind::Bag, &a, &both).is_err(), "control: no Sealed code");
    w.set_sealed_code(b"sealed code");
    assert_eq!(w.frames_set_versioned(&id, Kind::Bag, &a, &both).unwrap().len(), 2, "a copy per item");
    let hx = craftworks_bag_contract::hash(&a, &x);
    let mut r = Core::new(a_build());
    r.set_sealed_code(b"sealed code");
    r.got.insert(id, only_y.clone());
    assert_eq!(r.versioned_wanted_element(&id, Kind::Bag, &a, &craftworks_bag_contract::hash(&a, &y)), None, "control: held");
    let v = r.versioned_wanted_element(&id, Kind::Bag, &a, &hx).expect("lacking: its copy read");
    assert_eq!(v[..], wire::block::block_contract(b"sealed code", &data::versioned_address(&id, &hx)).key().id().as_bytes()[..32]);
    assert!(r.frames_versioned_take_element(bag_code, Kind::Bag, &a, &only_y, &hx).unwrap().is_none(), "another item's copy is a miss");
    let one = craftworks_bag_contract::encode(&a, &[x.clone()]);
    assert!(r.frames_versioned_take_element(bag_code, Kind::Bag, &a, &one, &hx).unwrap().is_some(), "taken: an UPDATE of the bag");
    assert!(account::versioned::holds(Kind::Bag, &a, r.got(&id), &hx) && account::versioned::holds(Kind::Bag, &a, r.got(&id), &craftworks_bag_contract::hash(&a, &y)), "merged by the union here");
}

#[test]
fn answers_read_as_json() {
    let a = answer_json(&Answer::Unlocked {
        public: [1; 32],
        did: [2; 32],
        data: Some([3; 32]),
    });
    assert_eq!(a["unlocked"]["data"], hex(&[3; 32]));
    assert_eq!(a["unlocked"]["did"], hex(&[2; 32]));
    assert_eq!(
        answer_json(&Answer::WrongPin { tries_left: 3 })["wrongPin"]["triesLeft"],
        3
    );
    assert_eq!(bytes32("x", &hex(&[7; 32])).unwrap(), [7; 32]);
    assert!(bytes32("x", "zz").is_err());
    // WHAT THE NODE DECIDED, whole (G2c 3a: the page's write seals with `writing`, answers `wanted`, says `why`).
    let d = answer_json(&Answer::Decided { seq: 4, placed: true, writing: Some(9), why: "keys-reconciled: x".into(), wanted: vec![[5; 32]], follow: vec![], members: vec![[6; 32]], generations: vec![1 << 24], accounts: vec!["did:craftec:x".into()], carry: true });
    assert_eq!(d["decided"]["writing"], 9);
    assert_eq!(d["decided"]["carry"], true, "the node's writes for this page to carry now (k93 on bccc310)");
    assert_eq!(d["decided"]["wanted"][0], hex(&[5; 32]));
    assert_eq!(d["decided"]["members"][0], hex(&[6; 32]), "the members the node's tree places (G2c 3b)");
    assert_eq!(d["decided"]["generations"][0], 1u64 << 24, "the generations held (G2c 3d — the page shows them)");
    assert_eq!((d["decided"]["seq"].as_u64(), d["decided"]["placed"].as_bool(), d["decided"]["why"].as_str()), (Some(4), Some(true), Some("keys-reconciled: x")));
    assert!(answer_json(&Answer::Decided { seq: 0, placed: false, writing: None, why: String::new(), wanted: vec![], follow: vec![], members: vec![], generations: vec![], accounts: vec![], carry: false })["decided"]["writing"].is_null(), "none marked: null");
}
