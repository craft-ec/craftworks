//! A long run of the PAGE's own steps past the node's copy, and a write that comes after it.

use super::*;

/// THE PAGE (this device's, open) ASKS ITS NODE TO DECIDE for the account (`Request::Decide`, identity.js `decide`): the
/// request answered with what its round decided (read after the round, as the delegate's entry answers it — `lib.rs`);
/// the node reads for its round itself (ONE READ PATH), its reads and writes landing on the network; asked again while it
/// marks no generation to write (identity.js waits on the node's mark) — 9 asks at most. The last answer.
pub(crate) fn page_decides_account(w: &mut World, write: bool) -> identity::Answer {
    let app = [9u8; 32];
    let why = if write { identity::DECIDE_WRITE } else { identity::DECIDE_LOOK };
    let mut answer: Option<identity::Answer> = None;
    for _ in 0..1 + 8 {
        crate::door::page_here(&mut w.h);
        if let Some(identity::Answer::Decided { writing: Some(_), .. }) = &answer {
            break;
        }
        let a = identity::serve(&mut w.h, Request::Decide { space: None, stir: [3; 32], why }, app);
        assert!(matches!(a, identity::Answer::Decided { .. }), "{a:?}");
        let io = crate::node::page_asked(&mut w.h);
        land(w, io);
        answer = Some(crate::node::decided_answer(&w.h, &w.member, None));
    }
    answer.expect("asked")
}
/// What the node sent, landed: its writes taken by the network and answered (`node::put` / `updated`); a read answered
/// from the network.
pub(crate) fn land(w: &mut World, mut io: Vec<Io>) {
    while let Some(x) = (!io.is_empty()).then(|| io.remove(0)) {
        match w.net.answer(&x) {
            crate::upkeep::Reply::Put { id, ok } => {
                io.extend(crate::node::put(&mut w.h, id, ok).1);
                io.extend(crate::node::follow(&mut w.h));
            }
            crate::upkeep::Reply::Updated { id, ok } => io.extend(crate::node::updated(&mut w.h, id, ok).1),
            crate::upkeep::Reply::Got { id, state } => {
                if let Some((_, _, o)) = crate::node::got(&mut w.h, id, state) {
                    io.extend(o);
                }
            }
        }
    }
}
/// THE PAGE's KEY CHANGE of the account's tree (members.js `account()`'s rotate): merged from the channel as it is, one
/// key change made, written as a step of the channel SIGNED THROUGH THIS IDENTITY's FORK GUARD (the page's `Sign` and
/// the node's `upkeep_sign_channel` share it), and its new generation HELD here (`EpochHold`, as the page hands it).
fn page_key_change(w: &mut World, n: u8) {
    let (a, b) = (w.a.id.0.to_bytes(), w.b.id.0.to_bytes());
    let check = craftworks_groups::AccountCheck { current: vec![a, b], ever: vec![a, b], writers: vec![a], leaves: [(a, w.a.leaf_key().to_bytes()), (b, w.b.leaf_key().to_bytes())].into_iter().collect() };
    let rows = channel_rows(w);
    let ops: Vec<Vec<u8>> = rows.iter().filter(|(k, _)| k.starts_with("o/")).map(|(_, v)| identity::unhex(v).unwrap()).collect();
    let mut g = Group::empty(&w.did, w.a.clone());
    g.merge_all(&ops, &check);
    let op = g.rotate_seeded([n; 32]).expect("a key change");
    let data_pub = SigningKey::from_bytes(&w.data).verifying_key().to_bytes();
    let name = account_round::channel_name(&w.did);
    let mut o = data::Open::new(TAIL, &data_pub, &name);
    o.set_table_key(identity::table_key(&w.data, &name, 0));
    o.absorb(&w.net.st[&o.id_bytes()]);
    o.on_network = true;
    let step = o.prepare_rows(&[(format!("o/{}", craftworks_rules::members::keyop_key(&op)).into_bytes(), hex(&op).into_bytes())]).unwrap();
    let io = crate::write::signed_with(&mut w.h, &w.member, &mut o, step, identity::upkeep_sign_channel).expect("signed through the fork guard");
    w.net.answer(&io);
    // (An OLD BUILD's page held the generation it reached — G2c 3d: this build's identity refuses it, holding nothing and
    // leaving the mark; the node's round holds what its tree reaches.)
    let (epoch, secret) = g.generations().into_iter().max_by_key(|(e, _)| *e).expect("a generation");
    assert_eq!(identity::serve(&mut w.h, Request::EpochHold { space: None, epoch, secret }, [9; 32]), identity::Answer::Refused(identity::Why::NodeOnly));
}
/// The page open: its node's account round run in its `Decide`s (B added, read again: in step, marked) — the channel's
/// copy held from the page's word; then THE PAGE's OWN RUN of key changes (`changes`) past that copy; then ONE WRITE's
/// `Decide { why: write }` (identity.js `decide`, its reads answered). What that one write's ask was answered.
fn a_write_after_a_long_run_of_the_pages_own_steps(changes: u8) -> (Option<u64>, String, Option<u64>) {
    let mut w = world(true);
    let _ = page_decides_account(&mut w, false);
    let _ = page_decides_account(&mut w, false);
    assert!(identity::account_writing_epoch(&w.h, &w.member).is_some(), "control: in step, marked");
    for n in 0..changes {
        page_key_change(&mut w, 0x50 + n);
    }
    let answer = page_decides_account(&mut w, true);
    // (THE CURRENT generation, as the channel's operations make it: the mark a write must find — G2c 3d, a page's hold
    // refused, the mark from before stands until the node marks again.)
    let newest = tree_from_channel(&w, &[w.a.id.0.to_bytes(), w.b.id.0.to_bytes()]).generations().into_iter().map(|(e, _)| e).max();
    match answer {
        identity::Answer::Decided { writing, why, .. } => (writing, why, newest),
        a => panic!("{a:?}"),
    }
}

/// A PICTURE SHORT ONLY BECAUSE A COPY IS BEHIND WHAT THIS NODE's IDENTITY SIGNED IS NEVER ANSWERED "NOT READY" WHILE A
/// READ CAN SETTLE IT (G2c 3b, FOUNDATION "ONE PICTURE, ONE DECIDER"). Live k95-long-tree on 16c3391 (v465, 11-29): fx's
/// page made 31 key changes of the account's tree — its channel from seq 7 to 77, each step signed by this identity —
/// while its node held the channel at seq 7 from the page's word; the write after asked `Decide { why: write }` 30 times
/// and every answer was "its own feed read at seq 7, below seq 77 its identity signed". Now (a) the round reads exactly
/// that contract again AT ONCE (`picture::reread`), and (b) ONE READ PATH: no copy from the page's word — a kept copy
/// answers only while immutable or subscribed (`door::current`). FAILS on 16c3391 (one write's ask: no mark — "its own
/// feed read at seq 2, below seq 14 its identity signed"). With no copy from the page's word the stale copy this needed
/// is not reachable: settled with either rule off and with both (measured, printed). The removed path's control is the
/// group-check ban on a page-said copy (`tools/group-check.mjs`).
#[test]
fn a_write_after_a_long_run_of_the_pages_own_steps_is_decided_in_its_ask() {
    let (writing, why, newest) = a_write_after_a_long_run_of_the_pages_own_steps(12);
    assert!(writing.is_some() && writing == newest, "the write's one ask found the node's mark on the current generation ({newest:?}): {writing:?} {why}");
    // (G2c 3d: the page also FOLLOWS what its node holds from its word — a third path; off in the controls. And a page's
    // request CARRIES the wake-up's background — a fourth; off too. Each run on its own thread: the delegate's
    // per-instance state — `door`'s spacing of a contract's UPDATEs — starts fresh, as an instance's does.)
    // (Copies let go by the page's word ALONE no longer settle it: the page's hold of its tree's new generation — which
    // let every copy go, `page_ahead` — is refused since 3d; this build's page makes no key change of its own.)
    for (reread, one_path) in [(true, false), (false, true), (false, false)] {
        let (writing, why, newest) = std::thread::spawn(move || {
            crate::node::NO_CARRY.with(|f| f.set(true));
            crate::picture::NO_REREAD.with(|f| f.set(!reread));
            crate::door::NO_FRESH_RULE.with(|f| f.set(!one_path));
            a_write_after_a_long_run_of_the_pages_own_steps(12)
        })
        .join()
        .expect("the run");
        eprintln!("LONG RUN OF OWN STEPS (read again at once {reread}, one read path {one_path}): mark {writing:?} newest {newest:?} — {why}");
        // (Without the read again at once — measured, printed only: since 12-22 a copy whose subscribe was SENT is current
        // (`door::sub_sent`, freenet answers the GET before the subscribe), and this harness never notifies the page's
        // writes to the node's subscription — the copy stands at seq 2. The read again at once is what settles it.)
        if reread {
            assert!(writing.is_some() && writing == newest, "settled (read again at once {reread}, one read path {one_path}): {writing:?} {why}");
        }
    }
}

/// THE PAGE ADDS A DEVICE (members.js `account()`'s reconcile): B, current now, added to the tree as the channel holds
/// it and a key change made — one step through this identity's fork guard, the new generation held (`EpochHold`).
fn page_adds_b(w: &mut World) {
    let (a, b) = (w.a.id.0.to_bytes(), w.b.id.0.to_bytes());
    let check = craftworks_groups::AccountCheck { current: vec![a, b], ever: vec![a, b], writers: vec![a], leaves: [(a, w.a.leaf_key().to_bytes()), (b, w.b.leaf_key().to_bytes())].into_iter().collect() };
    let rows = channel_rows(w);
    let ops: Vec<Vec<u8>> = rows.iter().filter(|(k, _)| k.starts_with("o/")).map(|(_, v)| identity::unhex(v).unwrap()).collect();
    let mut g = Group::empty(&w.did, w.a.clone());
    g.merge_all(&ops, &check);
    // (The page's reconcile, through the one door: B listed, not placed — added, one key change.)
    let hexs = |m: &[u8; 32]| hex(m);
    let cards: Vec<craftworks_groups::Card> = [(a, w.a.leaf_key().to_bytes()), (b, w.b.leaf_key().to_bytes())].iter().map(|(m, l)| (hexs(m), *m, *l)).collect();
    let listed = [hexs(&a), hexs(&b)];
    let ins: std::collections::BTreeMap<String, [u8; 32]> = listed.iter().map(|d| (d.clone(), [0; 32])).collect();
    let rec = g.reconcile(&cards, &|d| listed.iter().any(|l| l == d), &ins, &Default::default(), [0x61; 32]);
    assert!(!rec.added.is_empty() && rec.ops.len() >= 2, "B added, one key change: {:?}", rec.not);
    let data_pub = SigningKey::from_bytes(&w.data).verifying_key().to_bytes();
    let name = account_round::channel_name(&w.did);
    let mut o = data::Open::new(TAIL, &data_pub, &name);
    o.set_table_key(identity::table_key(&w.data, &name, 0));
    o.absorb(&w.net.st[&o.id_bytes()]);
    o.on_network = true;
    let rows: Vec<(Vec<u8>, Vec<u8>)> = rec.ops.iter().map(|op| (format!("o/{}", craftworks_rules::members::keyop_key(op)).into_bytes(), hex(op).into_bytes())).collect();
    let step = o.prepare_rows(&rows).unwrap();
    let io = crate::write::signed_with(&mut w.h, &w.member, &mut o, step, identity::upkeep_sign_channel).expect("signed through the fork guard");
    w.net.answer(&io);
    // (An OLD BUILD's page held the generation it reached — G2c 3d: this build's identity refuses it, holding nothing and
    // leaving the mark; the node's round holds what its tree reaches.)
    let (epoch, secret) = g.generations().into_iter().max_by_key(|(e, _)| *e).expect("a generation");
    assert_eq!(identity::serve(&mut w.h, Request::EpochHold { space: None, epoch, secret }, [9; 32]), identity::Answer::Refused(identity::Why::NodeOnly));
}
/// A fresh account, its member NOT FOLLOWED yet, its page open: its node's account round reads the devices list (A alone)
/// in the page's `Decide`s; then B's device is CREDENTIALED (another device's write — never this identity's); the member
/// followed (`followed_after`) or not; the page ADDS B (and changes the key); ONE WRITE asks. What it was answered.
fn a_write_after_a_device_joined(followed_after: bool) -> (Option<u64>, String, Option<u64>) {
    let mut w = world(false);
    identity::upkeep_set_tick(&mut w.h, &w.member);
    w.h.set_secret(identity::UPKEEP_WAKEUPS, &(30 + crate::door::ACTIVE + 1).to_le_bytes());
    assert!(!crate::door::follows(&w.h, &w.member), "not followed yet");
    let _ = page_decides_account(&mut w, false);
    let _ = page_decides_account(&mut w, false);
    assert!(identity::account_writing_epoch(&w.h, &w.member).is_some(), "control: A alone, in step, marked");
    let owner = craftworks_account::owner_seed(&[0x77; 16]).unwrap();
    let creds = vec![identity::credential(&w.did, &w.member, &w.a.id.0.to_bytes(), &owner), identity::credential(&w.did, &[0xB1; 32], &w.b.id.0.to_bytes(), &owner)];
    let dev = devices_id(&w);
    w.net.st.insert(dev, craftworks_devices_contract::encode(&creds));
    if followed_after {
        let m = w.member;
        identity::upkeep_set_tick(&mut w.h, &m);
    }
    page_adds_b(&mut w);
    let answer = page_decides_account(&mut w, true);
    let newest = tree_from_channel(&w, &[w.a.id.0.to_bytes(), w.b.id.0.to_bytes()]).generations().into_iter().map(|(e, _)| e).max();
    match answer {
        identity::Answer::Decided { writing, why, .. } => (writing, why, newest),
        a => panic!("{a:?}"),
    }
}

/// A DEVICE CREDENTIALED WHILE THE PAGE WRITES REACHES THE NODE (live k95-long-tree on 81eec94, 11-29): fx's node read the
/// account's key log and card at 16:48:26 for a member not followed yet and held them AS CONTENT-ADDRESSED for good
/// (`door::issue`: an entry first made by an unsubscribed ask), so fy's device — credentialed at 16:48:49 — never
/// reached its check: the page's add of fy refused there, every operation after waiting on it, the merge never settled,
/// no mark (cleared by the page's deeper generation), the write refused after 120 s, answered a case from before. Now
/// what a round reads that is not content-addressed CAN CHANGE (`door::can_change`; followed once any ask subscribes
/// it): the page's tree ahead lets the copy go — B current, its add merged, marked. Followed meanwhile or not.
/// NEGATIVE CONTROL: 81eec94's door (`HELD_FOR_GOOD`) — no mark, the answer naming the merge's wait; with
/// `NO_MERGE_CASE` too (81eec94's round) — answered a case from before.
#[test]
fn a_device_credentialed_while_the_page_writes_reaches_the_node() {
    for followed in [false, true] {
        let (writing, why, newest) = a_write_after_a_device_joined(followed);
        assert!(writing.is_some() && writing == newest, "followed meanwhile {followed}: the write's ask found the node's mark on the current generation ({newest:?}): {writing:?} {why}");
    }
    // (The devices list reaches the node by its own read — ONE READ PATH; held for good, the copy stays as first read.)
    crate::door::HELD_FOR_GOOD.with(|f| f.set(true));
    let (writing, why, newest) = a_write_after_a_device_joined(true);
    crate::account_round::NO_MERGE_CASE.with(|f| f.set(true));
    let (writing2, why2, _) = a_write_after_a_device_joined(true);
    crate::door::HELD_FOR_GOOD.with(|f| f.set(false));
    crate::account_round::NO_MERGE_CASE.with(|f| f.set(false));
    assert!(writing != newest && why.contains("merge waits"), "negative control: held for good, unfollowed — no mark on the current generation, the merge's wait named: {writing:?} {why}");
    assert!(!why2.contains("merge waits"), "negative control: and no merge case — answered a case from before: {writing2:?} {why2}");
}

// ---- G2c 3d: THE PAGE's ACCOUNT TREE DELETED (members.js `accountTreeOf`/`account()`, keys.js's reconciles and its
// `stray` gate, the 10-minute job) — THE NODE ALONE REACHES EACH RESULT; each test FAILS with its twin off (`NO_*`). ----
