//! What the node keeps between rounds: tails decided absent, seeds, the marked generation.

use super::*;

/// ABSENT, DECIDED (owner 10-25: "it either is there or not"): a writer the bag lists whose catalog the node answers NOT
/// THERE is asked once; the next read, carrying what was found absent, does not ask it again while the bag is the same
/// — and asks again once the bag changes. (On the owner's node a writer listed with tables it never made was asked
/// every round, each a 60 s not-found parking the delegate, a loading page queued behind it.)
#[test]
fn an_absent_listed_tail_is_not_asked_again_until_its_listing_changes() {
    let s0 = [0x10; 32];
    let epochs: BTreeMap<u64, [u8; 32]> = [(0, s0)].into_iter().collect();
    let (a, b) = (writer(1), writer(2));
    let mut net = Net::default();
    writers_bag(&mut net, &s0, &[pubkey(&a)]); // A listed; its catalog never made
    let (mut r1, first) = Reading::new(&codes(), SPACE, epochs.clone(), vec![pubkey(&a), pubkey(&b)], &["files"]);
    let asked1 = run(&mut r1, first, &net);
    assert_eq!(asked1.len(), 2, "the bag, then A's catalog: {asked1:?}");
    assert_eq!(r1.absent.len(), 1, "A's catalog found absent, remembered");
    // The next read, carrying it: the bag only.
    let (mut r2, first) = Reading::new(&codes(), SPACE, epochs.clone(), vec![pubkey(&a), pubkey(&b)], &["files"]);
    r2.absent = r1.absent.clone();
    let asked2 = run(&mut r2, first, &net);
    assert_eq!(asked2, asked1[..1].to_vec(), "not asked again: {asked2:?}");
    // CONTROL: carrying nothing, it is asked.
    let (mut r0, first) = Reading::new(&codes(), SPACE, epochs.clone(), vec![pubkey(&a), pubkey(&b)], &["files"]);
    assert_eq!(run(&mut r0, first, &net), asked1);
    // The bag CHANGES (B listed too): A's catalog asked again, and B's.
    writers_bag(&mut net, &s0, &[pubkey(&a), pubkey(&b)]);
    let (mut r3, first) = Reading::new(&codes(), SPACE, epochs, vec![pubkey(&a), pubkey(&b)], &["files"]);
    r3.absent = r1.absent.clone();
    let asked3 = run(&mut r3, first, &net);
    assert!(asked3.contains(&asked1[1]), "asked again once its listing changed: {asked3:?}");
    assert_eq!(asked3.len(), 3, "the bag, A's catalog, B's: {asked3:?}");
}

/// K8.5 THE NODE SIGNS THE ACCOUNT's CHANNEL (its tree's operations, leaves and escrows, with no page open): with the
/// account's DATA key, through the fork guard — the same step again signed, a different one at that place refused; a
/// tail with another authority (the member's own key) refused.
#[test]
fn the_node_signs_the_accounts_channel_with_its_data_key_behind_the_fork_guard() {
    let (mut h, member) = node();
    let data_pub = SigningKey::from_bytes(&DATA).verifying_key().to_bytes();
    let o = data::Open::new(TAIL, &data_pub, "x0123456789ab-log");
    let sig = identity::upkeep_sign_channel(&mut h, &member, &o.params, 1, &[0xAA; 32]).expect("signed");
    let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
    let vk = ed25519_dalek::VerifyingKey::from_bytes(&data_pub).unwrap();
    assert!(ed25519_dalek::Verifier::verify(&vk, &p.signed_message(false, 1, &[0xAA; 32]), &ed25519_dalek::Signature::from_bytes(&sig)).is_ok(), "by the data key");
    assert!(identity::upkeep_sign_channel(&mut h, &member, &o.params, 1, &[0xAA; 32]).is_ok(), "the same step again");
    assert!(identity::upkeep_sign_channel(&mut h, &member, &o.params, 1, &[0xBB; 32]).is_err(), "never two different steps at one place");
    let mine = data::Open::new(TAIL, &member, "x0123456789ab-log");
    assert!(identity::upkeep_sign_channel(&mut h, &member, &mine.params, 1, &[0xAA; 32]).is_err(), "not the account's channel");
}

/// K8.6 THIS DEVICE's MEMBER SEED, kept by the identity: with no MLS state, the first fresh seed is kept and given again
/// (a second, different fresh one ignored); upkeep reads the same, never minting one. A device WITH an account MLS state
/// gives its signer's (the key its credential names).
#[test]
fn a_devices_member_seed_is_kept_once_or_its_mls_signers() {
    let (mut h, member) = node();
    assert_eq!(identity::upkeep_device_seed(&h, &member), None, "none before a page asks");
    let first = match identity::serve(&mut h, Request::DeviceMember { fresh: [0x61; 32] }, [9; 32]) {
        identity::Answer::DeviceMember { seed } => seed,
        other => panic!("{other:?}"),
    };
    assert_eq!(first, [0x61; 32]);
    let again = match identity::serve(&mut h, Request::DeviceMember { fresh: [0x62; 32] }, [9; 32]) {
        identity::Answer::DeviceMember { seed } => seed,
        other => panic!("{other:?}"),
    };
    assert_eq!(again, first, "kept: a second fresh one ignored");
    assert_eq!(identity::upkeep_device_seed(&h, &member), Some(first), "upkeep reads it");
    // A device with an account MLS state: its signer's seed.
    let (mut h2, member2) = node();
    let mut st = b"CWMS".to_vec();
    st.extend_from_slice(&64u32.to_le_bytes());
    st.extend_from_slice(&[0x5E; 64]);
    identity::Host::set_secret(&mut h2, &[identity::MLS, &member2[..]].concat(), &st);
    let mine = match identity::serve(&mut h2, Request::DeviceMember { fresh: [0x63; 32] }, [9; 32]) {
        identity::Answer::DeviceMember { seed } => seed,
        other => panic!("{other:?}"),
    };
    assert_eq!(mine, [0x5E; 32], "its MLS signer's seed");
}

/// THE NODE's FILE RE-KEY, a TREE-ONLY space (no MLS state — every space since K8.3): its members are the list the
/// follower kept, and its owner — never "its group does not load" (10-27: every such space was UNLOADABLE, its files
/// never re-keyed with the pages closed). Control: no list kept yet — the owner alone.
#[test]
fn the_rekey_round_reads_a_tree_only_spaces_members_from_its_kept_list() {
    use identity::Host;
    let mut h = crate::testhost::Map::default();
    let (member, space) = ([0x21; 32], [0x5A; 32]);
    let m = identity::Mandate { space, name: "tree only".into(), kind: "server".into(), owner: "did:craftec:owner".into(), nonce: None, channel: "ch".into(), epoch: 0, state: Vec::new(), group: None };
    let (alone, _) = crate::rekey_round::space_of(&h, &member, &m);
    assert_eq!(alone, vec!["did:craftec:owner".to_string()], "control: no list kept — the owner alone");
    h.set_secret(&crate::upkeep::roster_key(&member, &space), &serde_json::to_vec(&["did:craftec:owner", "did:craftec:bob"]).unwrap());
    let (roster, _) = crate::rekey_round::space_of(&h, &member, &m);
    assert_eq!(roster, vec!["did:craftec:owner".to_string(), "did:craftec:bob".to_string()], "the list kept");
}

/// K8.6 THIS DEVICE's MEMBER SEED CARRIED from an earlier build (`DeviceSeedKeep`): kept when none is, the same one
/// again answered, ANOTHER refused (never a second member for one device); `DeviceMember` then answers the carried seed,
/// never a fresh one. Control: without it, `DeviceMember` keeps the fresh seed the page drew.
#[test]
fn a_devices_member_seed_carried_from_an_earlier_build_is_kept() {
    let fresh_world = || {
        let mut h = crate::testhost::Map::default();
        identity::serve(&mut h, identity::Request::Provision { seed: [0x31; 32], did: [0x32; 32], pin: "246810".into(), data: vec![0x33; 32] }, [9; 32]);
        h
    };
    let seed_of = |a: identity::Answer| match a {
        identity::Answer::DeviceMember { seed } => Some(seed),
        _ => None,
    };
    let mut c = fresh_world();
    assert_eq!(seed_of(identity::serve(&mut c, identity::Request::DeviceMember { fresh: [0xF1; 32] }, [9; 32])), Some([0xF1; 32]), "control: none carried — the fresh one kept");
    let mut h = fresh_world();
    assert_eq!(seed_of(identity::serve(&mut h, identity::Request::DeviceSeedKeep { seed: [0xC1; 32] }, [9; 32])), Some([0xC1; 32]), "carried: kept");
    assert_eq!(seed_of(identity::serve(&mut h, identity::Request::DeviceSeedKeep { seed: [0xC1; 32] }, [9; 32])), Some([0xC1; 32]), "the same again: answered");
    assert!(seed_of(identity::serve(&mut h, identity::Request::DeviceSeedKeep { seed: [0xC2; 32] }, [9; 32])).is_none(), "another: refused");
    assert_eq!(seed_of(identity::serve(&mut h, identity::Request::DeviceMember { fresh: [0xF1; 32] }, [9; 32])), Some([0xC1; 32]), "the carried seed, not a fresh one");
}

/// THE NODE WRITES WITH THE MARK (FOUNDATION "WHO RECEIVES IS DECIDED BY THE ONE WHO SEALS"): the identity's writing
/// generation, below the newest held — never the newest held (10-28 review: it sealed with the highest epoch it held).
#[test]
fn the_node_writes_with_the_marked_generation_not_the_newest_held() {
    let epochs: BTreeMap<u64, [u8; 32]> = [(1 << 24, [0x10; 32]), (1 << 25, [0x11; 32])].into_iter().collect();
    let (mut r, _) = Reading::new(&codes(), SPACE, epochs, vec![], &["files"]);
    r.writing = Some(1 << 24);
    let me = pubkey(&writer(9));
    let o = crate::write::feed_open(&codes(), &r, &me, "files", "files", None);
    assert_eq!(o.writes, Some(data::KeyRef::Epoch(1 << 24)), "the marked one, below the newest held");
    r.writing = None;
    let o = crate::write::feed_open(&codes(), &r, &me, "files", "files", None);
    assert_eq!(o.writes, None, "no mark: nothing written — never the table's key");
}

/// CONTROL of the salt's gate: the key tree NOT found clean at the generation written with (no record) — no new salt;
/// it says it waits for the key tree.
#[test]
fn a_removal_waits_for_a_clean_key_tree_before_its_new_salt() {
    let a = round_after_a_removal_full(true, false, false);
    let files_rows = files_after(&a);
    assert!(rekey::salt(&files_rows).is_none_or(|st| st.n == 0), "no new salt: {:?}", a.said);
    assert!(a.said.iter().any(|l| l.contains("waits for the key tree to be clean")), "it says so: {:?}", a.said);
}

/// 11-04 k68: a writer ASKED FIRST as a current writer (in the roster), then named by a departed row, is still capped —
/// `ask` dedupes by (owner, label), so its feed's job stays uncapped; the cap applies in `rows` however it was asked.
#[test]
fn a_departed_writer_first_asked_as_current_is_still_capped() {
    let (s0, s1) = ([0x10; 32], [0x11; 32]);
    let epochs = [(0, s0), (1, s1)];
    let (a, d) = (writer(1), writer(4));
    let files = table::table_name(&SPACE, "files");
    let departed = table::table_name(&SPACE, "departed");
    let mut net = Net::default();
    catalog(&mut net, &a, &epochs, &["files", "departed"]);
    let mut fa = Feed::new(&a, &files, &blinded("files"), &epochs);
    fa.put(&mut net, "k/a1", "A's a1", None);
    let mut da = Feed::new(&a, &departed, &blinded("departed"), &epochs);
    da.put(&mut net, &table::hex(&pubkey(&d)), &serde_json::json!({ "did": "did:craftec:D", "heads": { files.clone(): 1 } }).to_string(), None);
    catalog(&mut net, &d, &epochs, &["files"]);
    let mut fd = Feed::new(&d, &files, &blinded("files"), &epochs);
    fd.put(&mut net, "k/d1", "D's d1", None);
    fd.put(&mut net, "k/d2", "D's late op (after its removal)", None);
    writers_bag(&mut net, &s0, &[pubkey(&a), pubkey(&d)]);

    let epochs_map: BTreeMap<u64, [u8; 32]> = epochs.into_iter().collect();
    // D is still in this reader's roster (its removal not merged here yet): its feed is asked as a current writer's.
    let (mut r, first) = Reading::new(&codes(), SPACE, epochs_map, vec![pubkey(&a), pubkey(&d)], &["files"]);
    run(&mut r, first, &net);
    assert!(r.done(), "the read finished: {:?}", r.feeds_unread);
    let keys: Vec<String> = r.rows("files").into_keys().map(|k| String::from_utf8(k).unwrap()).collect();
    assert_eq!(keys, vec!["k/a1".to_string(), "k/d1".to_string()], "D's op past its cap is not read");
}

/// A WRITER's OWN FEED READ ABSENT is at seq 0 in `own_steps` (G2c 3b, live k68-erase on fy: B's node entered a space by
/// itself into a feed it made, its next round read that feed NOT THERE, and — `own_steps` skipping a feed with no state
/// — judged its entry "on no feed", wrote it again and was refused `WouldFork { last_seq: 1 }` 22 times a wake-up: a
/// read absent below a step its identity signed is now `Missing::OwnSignedUnread`). CONTROL: the feed there — its seq.
#[test]
fn a_writers_own_feed_read_absent_is_a_step_at_seq_zero() {
    let a = writer(0xA7);
    let epochs: BTreeMap<u64, [u8; 32]> = [(0, [0x10; 32])].into_iter().collect();
    let steps = |net: &Net| {
        let (mut r, first) = Reading::new(&codes(), SPACE, epochs.clone(), vec![pubkey(&a)], &["pub-keyops"]);
        run(&mut r, first, net);
        r.own_steps(TAIL, &pubkey(&a))
    };
    let mut net = Net::default();
    catalog(&mut net, &a, &[(0, [0x10; 32])], &["pub-keyops"]);
    writers_bag(&mut net, &[0x10; 32], &[pubkey(&a)]);
    let absent = steps(&net);
    assert!(absent.iter().any(|(_, _, seq)| *seq == 0), "the feed listed and absent: a step at seq 0 ({absent:?})");
    let mut f = Feed::new(&a, &table::table_name(&SPACE, "pub-keyops"), &blinded("pub-keyops"), &[(0, [0x10; 32])]);
    f.put(&mut net, "k", "v", None);
    let there = steps(&net);
    assert!(there.iter().any(|(_, _, seq)| *seq >= 1), "control: the feed there — its seq ({there:?})");
}

/// A FEED THIS IDENTITY SIGNED A STEP OF IS NEVER DECIDED ABSENT (`upkeep::read_got`). A node making its own feed LISTS
/// IT FIRST (`write::rows`: its catalog's step, then the feed's first PUT); a round reading between the two finds it
/// listed and not there. Decided absent under that listing — which the PUT never changes — every later read answered
/// "absent": live k88-join-kick and k90-kick-closed on 70109b6 (B's and C's nodes right after "1 binding(s) written
/// (#68)", their rounds short "its own feed read at seq 0, below seq 1 its identity signed" for `WRITE_OUT` wake-ups).
/// CONTROL (`NO_OWN_UNABSENT`): decided absent, the feed read absent after its PUT landed. And another writer's feed
/// listed and not there IS decided absent (one GET per listing state, §2 R5).
#[test]
fn a_feed_this_identity_signed_a_step_of_is_never_decided_absent() {
    let a = writer(0xA8);
    let other = writer(0xA9);
    let epochs: BTreeMap<u64, [u8; 32]> = [(0, [0x10; 32])].into_iter().collect();
    let c = codes();
    let mut net = Net::default();
    catalog(&mut net, &a, &[(0, [0x10; 32])], &["pub-keyops"]);
    catalog(&mut net, &other, &[(0, [0x10; 32])], &["pub-keyops"]);
    writers_bag(&mut net, &[0x10; 32], &[pubkey(&a), pubkey(&other)]);
    // THIS IDENTITY signed the first step of A's feed (its PUT on its way): the fork guard's record.
    let name = table::table_name(&SPACE, "pub-keyops");
    let feed_of = |k: &SigningKey| {
        let mut f = Feed::new(k, &name, &name, &[(0, [0x10; 32])]);
        f.o.public = true;
        f
    };
    let own = feed_of(&a).o;
    let p = craftec_register_contract::wire::Params::parse(&own.params).expect("a tail's params");
    let read = |h: &mut crate::testhost::Map, net: &Net| {
        let (mut r, first) = Reading::new(&c, SPACE, epochs.clone(), vec![pubkey(&a), pubkey(&other)], &["pub-keyops"]);
        r.absent = upkeep::absent_of(h, &SPACE);
        let mut todo = first;
        while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
            let Io::Get { id, .. } = io else { panic!("a read only GETs") };
            todo.extend(upkeep::read_got(h, &mut r, &SPACE, &c, id, net.0.get(&id).cloned()));
        }
        r.own_steps(TAIL, &pubkey(&a))
    };
    let go = |control: bool| {
        let mut h = crate::testhost::Map::default();
        h.0.insert([identity::GUARD, &p.hash[..]].concat(), [&1u64.to_le_bytes()[..], &[0u8; 32][..]].concat());
        let mut net = net.clone();
        upkeep::NO_OWN_UNABSENT.with(|f| f.set(control));
        // (…and the consult-time rule off too — `NO_SIGNED_REASK`: it would ask the feed again after its PUT.)
        upkeep::NO_SIGNED_REASK.with(|f| f.set(control));
        let between = read(&mut h, &net);
        // …its PUT lands.
        feed_of(&a).put(&mut net, "k", "v", None);
        let after = read(&mut h, &net);
        upkeep::NO_OWN_UNABSENT.with(|f| f.set(false));
        upkeep::NO_SIGNED_REASK.with(|f| f.set(false));
        let other_id = feed_of(&other).o.id_bytes();
        (between, after, upkeep::absent_of(&h, &SPACE).iter().any(|(x, _)| *x == other_id))
    };
    let (between, after, other_absent) = go(false);
    assert!(between.iter().any(|(id, _, seq)| *id == own.id_bytes() && *seq == 0), "read between: absent, at seq 0 ({between:?})");
    assert!(after.iter().any(|(id, _, seq)| *id == own.id_bytes() && *seq >= 1), "after its PUT: read, its seq ({after:?})");
    assert!(other_absent, "another writer's feed listed and not there: decided absent");
    let (_, after, _) = go(true);
    assert!(after.iter().any(|(id, _, seq)| *id == own.id_bytes() && *seq == 0), "control: decided absent — read absent after its PUT ({after:?})");
}

/// A FEED DECIDED ABSENT BEFORE THIS IDENTITY SIGNED A STEP OF IT IS ASKED AGAIN ONCE IT HAS (`Reading::
/// signed_since_absent`, G2c 4a — sim first-salt-kick seed 94: C's node listed its `files` feed, its round gave way
/// before the feed's first step; a later round read it listed and not there — nothing signed yet: decided absent; the
/// node then PUT the first salt, and every read after took the feed for absent under the unchanged listing). CONTROL
/// (`NO_SIGNED_REASK`): read absent after its PUT landed. And another writer's feed, listed and not there, stays
/// decided absent (one GET per listing state, §2 R5).
#[test]
fn a_feed_decided_absent_before_this_identity_signed_it_is_read_again_after() {
    let a = writer(0xB8);
    let other = writer(0xB9);
    let epochs: BTreeMap<u64, [u8; 32]> = [(0, [0x10; 32])].into_iter().collect();
    let c = codes();
    let mut net = Net::default();
    catalog(&mut net, &a, &[(0, [0x10; 32])], &["pub-keyops"]);
    catalog(&mut net, &other, &[(0, [0x10; 32])], &["pub-keyops"]);
    writers_bag(&mut net, &[0x10; 32], &[pubkey(&a), pubkey(&other)]);
    let name = table::table_name(&SPACE, "pub-keyops");
    let feed_of = |k: &SigningKey| {
        let mut f = Feed::new(k, &name, &name, &[(0, [0x10; 32])]);
        f.o.public = true;
        f
    };
    let own = feed_of(&a).o;
    let other_id = feed_of(&other).o.id_bytes();
    let p = craftec_register_contract::wire::Params::parse(&own.params).expect("a tail's params");
    let read = |h: &mut crate::testhost::Map, net: &Net| {
        let (mut r, first) = Reading::new(&c, SPACE, epochs.clone(), vec![pubkey(&a), pubkey(&other)], &["pub-keyops"]);
        r.absent = upkeep::absent_of(h, &SPACE);
        let mut todo = first;
        let mut asked = Vec::new();
        while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
            let Io::Get { id, .. } = io else { panic!("a read only GETs") };
            asked.push(id);
            todo.extend(upkeep::read_got(h, &mut r, &SPACE, &c, id, net.0.get(&id).cloned()));
        }
        (r.own_steps(TAIL, &pubkey(&a)), asked)
    };
    let go = |control: bool| {
        let mut h = crate::testhost::Map::default();
        let mut net = net.clone();
        // NOTHING SIGNED YET: listed, not there — decided absent.
        let (before, _) = read(&mut h, &net);
        let decided = upkeep::absent_of(&h, &SPACE).iter().any(|(x, _)| *x == own.id_bytes());
        // …then THIS IDENTITY signs its first step (the fork guard's record) and its PUT lands.
        h.0.insert([identity::GUARD, &p.hash[..]].concat(), [&1u64.to_le_bytes()[..], &[0u8; 32][..]].concat());
        feed_of(&a).put(&mut net, "k", "v", None);
        upkeep::NO_SIGNED_REASK.with(|f| f.set(control));
        let (after, asked) = read(&mut h, &net);
        upkeep::NO_SIGNED_REASK.with(|f| f.set(false));
        (before, decided, after, asked.contains(&other_id), upkeep::absent_of(&h, &SPACE).iter().any(|(x, _)| *x == other_id))
    };
    let (before, decided, after, other_asked, other_absent) = go(false);
    assert!(before.iter().any(|(id, _, seq)| *id == own.id_bytes() && *seq == 0), "before: absent, at seq 0 ({before:?})");
    assert!(decided, "nothing signed: decided absent under its listing");
    assert!(after.iter().any(|(id, _, seq)| *id == own.id_bytes() && *seq >= 1), "signed since, its PUT landed: read, its seq ({after:?})");
    assert!(!other_asked && other_absent, "another writer's feed: still decided absent, not asked again");
    let (_, _, after, _, _) = go(true);
    assert!(after.iter().any(|(id, _, seq)| *id == own.id_bytes() && *seq == 0), "control: taken for absent after its PUT ({after:?})");
}
