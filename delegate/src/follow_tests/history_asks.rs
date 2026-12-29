//! HISTORY ASKS answered: a newcomer gets the keys from before it joined.

use super::*;

/// THE NODE ANSWERS A HISTORY ASK (FOUNDATION "Members and keys" (f), R7, `history_round` — k68 live: the newcomer's
/// ask went unanswered with the answering member's page closed; x3: an answer accepted where it was sent never reached
/// the asker): the account's inbox holds C's ask; the node keeps it once; the space's round answers it — C a member
/// now, every epoch held, sealed to C's inbox key — as a PUT of C's inbox bag's item (the one write rule, the page's
/// `index.drop` the same), and never again; a RE-ASK (a new `at`: C not answered as it sees it) answered again. D's
/// ask (not on the list) is not answered.
#[test]
fn the_node_answers_a_members_history_ask_once_per_ask() {
    let w0 = world(&[], &[]);
    let mut w = w0;
    let (c, d) = (person(0x71), person(0x72));
    let bag = contract_keys::code_hash(BAG);
    let mine = identity::inbox_address(&w.owner.did);
    let ask = |p: &Person, below: u64, at: u64| {
        let v = json!({ "kind": "history-ask", "space": hex(&SPACE), "from": p.id(), "below": below, "at": at }).to_string();
        craftworks_bag_contract::grind(&mine, &identity::seal_to(&identity::inbox_public(&w.owner.data), v.as_bytes(), [p.did[0] ^ at as u8; 32]))
    };
    // (C asked twice — a lower bound first, then a higher one: answered ONCE, by the higher.)
    let state = craftworks_bag_contract::encode(&mine, &[ask(&c, 1, 1), ask(&c, 5, 1), ask(&d, 5, 1)]);
    let inbox_id = upkeep::id_of(&bag, &mine);
    assert_eq!(crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &state), vec![(w.member, SPACE)], "the asks kept: their space marked");
    assert!(crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &state).is_empty(), "kept once");
    let keys = vec![(c.id(), identity::inbox_public(&c.data)), (d.id(), identity::inbox_public(&d.data))];
    let listed = crate::picture::Roster::for_tests(vec![c.id()]);
    let to = identity::inbox_address(&c.did);
    let io = crate::history_round::answers(&mut w.h, &w.member, &SPACE, &listed, &keys, NOW, crate::history_round::ANSWERS_A_WAKEUP);
    assert_eq!(io.len(), 1, "C answered, D not: {io:?}");
    let Io::Put { code: upkeep::Code::Bag, params, state: put } = &io[0] else { panic!("a PUT into C's inbox: {:?}", io[0]) };
    assert_eq!(params.as_slice(), to.as_slice(), "into C's inbox");
    let items = craftworks_bag_contract::read(&to, put).expect("a bag state");
    let opened = identity::open_with(&identity::inbox_seed(&c.data), craftworks_bag_contract::payload(&items[0])).expect("sealed to C");
    let v: serde_json::Value = serde_json::from_slice(&opened).unwrap();
    assert_eq!(v["kind"], "history");
    assert_eq!(v["from"], w.owner.id());
    assert_eq!(v["epochs"], json!([[0, hex(&S0)]]), "every epoch held");
    assert!(identity::open_with(&identity::inbox_seed(&d.data), craftworks_bag_contract::payload(&items[0])).is_none(), "not D's to read");
    assert!(crate::history_round::answers(&mut w.h, &w.member, &SPACE, &listed, &keys, NOW, crate::history_round::ANSWERS_A_WAKEUP).is_empty(), "never again");
    assert!(crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &state).is_empty(), "answered: not kept again");
    // A RE-ASK OF THE BOUND ANSWERED (a new `at`) — not answered again (owner 12-22: each asker's ask once).
    let again = craftworks_bag_contract::encode(&mine, &[ask(&c, 5, 2)]);
    assert!(crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &again).is_empty(), "the re-ask of a bound answered: not kept");
    assert!(crate::history_round::answers(&mut w.h, &w.member, &SPACE, &listed, &keys, NOW, crate::history_round::ANSWERS_A_WAKEUP).is_empty(), "nothing to answer");
    // …ITS ANSWER's PUT REFUSED: the next re-ask answered again.
    crate::history_round::answer_refused(&mut w.h, &bag, &upkeep::id_of(&bag, &to));
    let again = craftworks_bag_contract::encode(&mine, &[ask(&c, 5, 3)]);
    assert!(!crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &again).is_empty(), "the re-ask kept");
    let io = crate::history_round::answers(&mut w.h, &w.member, &SPACE, &listed, &keys, NOW, crate::history_round::ANSWERS_A_WAKEUP);
    assert!(matches!(io.as_slice(), [Io::Put { params, .. }] if params.as_slice() == to.as_slice()), "the re-ask answered again: {io:?}");
    assert!(crate::history_round::answers(&mut w.h, &w.member, &SPACE, &listed, &keys, NOW, crate::history_round::ANSWERS_A_WAKEUP).is_empty(), "the re-ask answered once");
}

/// A HISTORY ANSWER TO THIS ACCOUNT kept by its node (FOUNDATION (f), R7 — k68 live: the answer sat in the inbox, the
/// page's held copy never pushed): an epoch not held here is held for reading, one held already never replaced (a
/// stranger's "history" cannot overwrite a key), an answer for a space this account is not in kept nowhere; said
/// once (`history-received`), and never kept twice.
#[test]
fn the_node_keeps_a_history_answer_to_its_account_and_replaces_no_key() {
    let mut w = world(&[], &[]);
    let bag = contract_keys::code_hash(BAG);
    let mine = identity::inbox_address(&w.owner.did);
    let item = |space: [u8; 32], epochs: serde_json::Value, at: u64| {
        let v = json!({ "kind": "history", "space": hex(&space), "from": "did:craftec:Sender", "epochs": epochs, "at": at }).to_string();
        craftworks_bag_contract::grind(&mine, &identity::seal_to(&identity::inbox_public(&w.owner.data), v.as_bytes(), [at as u8; 32]))
    };
    let state = craftworks_bag_contract::encode(&mine, &[item(SPACE, json!([[0, "99".repeat(32)], [9, "09".repeat(32)]]), 1), item([0x77; 32], json!([[5, "05".repeat(32)]]), 2)]);
    let inbox_id = upkeep::id_of(&bag, &mine);
    assert!(crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &state).is_empty(), "no ask among them");
    assert_eq!(identity::epoch_secret(&w.h, &w.member, SPACE, 9), Some([0x09; 32]), "the epoch it lacked held");
    assert_eq!(identity::epoch_secret(&w.h, &w.member, SPACE, 0), Some(S0), "the epoch it held never replaced");
    assert_eq!(identity::epoch_secret(&w.h, &w.member, [0x77; 32], 5), None, "a space it is not in: nothing kept");
    assert_eq!(w.said().iter().filter(|s| s.starts_with("history-received")).count(), 1, "said once: {:?}", w.said());
    crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &state);
    assert_eq!(w.said().iter().filter(|s| s.starts_with("history-received")).count(), 1, "never kept twice");
}

/// A HISTORY ANSWER KEPT WHILE THE SPACE's ROUND READS ITS ACTS (12-13, live k90-kick-closed run 1 on d547f8c: C's node
/// kept 2 epochs at w197 and the same run's round, begun before with none, decided "the list read SHORT (… epoch
/// 73503496: no key here; held none)"; C placed two wake-ups later): that round set aside and the space marked — the
/// next pass reads with the keys. CONTROL (`NO_KEYS_CAME`): the round begun without them goes on.
#[test]
fn a_history_answer_kept_sets_aside_the_round_reading_without_it() {
    let run = |off: bool| {
        let mut w = world(&[], &[]);
        let asked = crate::upkeep::now(&mut w.h, w.member, NOW);
        assert!(!asked.is_empty(), "the round reads");
        assert_eq!(crate::upkeep::round_now(&w.h), Some((w.member, SPACE)), "the space's round reads its acts");
        let bag = contract_keys::code_hash(BAG);
        let mine = identity::inbox_address(&w.owner.did);
        let v = json!({ "kind": "history", "space": hex(&SPACE), "from": "did:craftec:Sender", "epochs": [[9, "09".repeat(32)]], "at": 4 }).to_string();
        let item = craftworks_bag_contract::grind(&mine, &identity::seal_to(&identity::inbox_public(&w.owner.data), v.as_bytes(), [4; 32]));
        let state = craftworks_bag_contract::encode(&mine, &[item]);
        let inbox_id = upkeep::id_of(&bag, &mine);
        if off {
            with_switch(&crate::upkeep::NO_KEYS_CAME, || crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &state));
        } else {
            crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &state);
        }
        assert_eq!(identity::epoch_secret(&w.h, &w.member, SPACE, 9), Some([0x09; 32]), "the epoch kept");
        (crate::upkeep::round_now(&w.h), crate::upkeep::marked_now(&w.h).contains(&(w.member, SPACE)))
    };
    assert_eq!(run(false), (None, true), "the round set aside, the space marked: read again with the key");
    assert_eq!(run(true).0.map(|x| x.1), Some(SPACE), "control (`NO_KEYS_CAME`): the round begun without the key goes on");
}

/// THE HISTORY STEP OF A WAKE-UP (FOUNDATION (f) — k68 e1: the keys round stalled and the asks sat unanswered): a
/// pending ask answered from what the node KEEPS — the list as last read whole, the asker's inbox key from its card —
/// with no keys round; an asker not on the kept list left pending until it is.
#[test]
fn the_wake_up_answers_a_pending_history_ask_from_what_the_node_keeps() {
    let mut w = world(&[], &[]);
    let c = person(0x74);
    let bag = contract_keys::code_hash(BAG);
    let mine = identity::inbox_address(&w.owner.did);
    let v = json!({ "kind": "history-ask", "space": hex(&SPACE), "from": c.id(), "below": 5, "at": 1 }).to_string();
    let item = craftworks_bag_contract::grind(&mine, &identity::seal_to(&identity::inbox_public(&w.owner.data), v.as_bytes(), [9; 32]));
    assert!(!crate::history_round::inbox(&mut w.h, &bag, &upkeep::id_of(&bag, &mine), &craftworks_bag_contract::encode(&mine, &[item])).is_empty(), "kept");
    w.h.set_secret(&[b"identity_keys/inbox/".as_slice(), &w.member[..], &SPACE[..]].concat(), &bincode::serialize(&vec![(c.id(), identity::inbox_public(&c.data))]).unwrap());
    assert!(crate::history_round::woke(&mut w.h, NOW).is_empty(), "C not on the kept list yet: pending");
    w.h.set_secret(&upkeep::roster_key(&w.member, &SPACE), &serde_json::to_vec(&vec![w.owner.id(), c.id()]).unwrap());
    let io = crate::history_round::woke(&mut w.h, NOW);
    assert!(matches!(io.as_slice(), [Io::Put { params, .. }] if params.as_slice() == identity::inbox_address(&c.did).as_slice()), "answered into C's inbox: {io:?}");
    assert!(crate::history_round::woke(&mut w.h, NOW).is_empty(), "once");
}

/// AN ASKER THE LIST AND THE WRITERS BAG DO NOT NAME — ITS LISTING READ FROM ITS COPY (G2c 3c/3d.7; 12-11 probes106
/// k92-react: B joined by a code, its listing in the writers bag pushed from fy at 15:59:26 reached fx's copy at
/// 16:04:21; A's node opened B's ask and its re-asks at w224–w228 and judged "listed 23x3CWQN" from the stale copy each
/// time — B placed at 16:07, past CROSS_DEVICE_MS). An ask names its asker's device (`w`); the answering node whose kept
/// list and bag both lack the asker wants V(bag, device) — once, a re-ask asks nothing more. CONTROLS: an asker the
/// kept list names, and an ask naming no device (an older build's), want nothing. The asking side: this node's own ask
/// names its device.
#[test]
fn an_unlisted_askers_device_is_read_from_its_writers_bag_copy() {
    let mut w = world(&[], &[]);
    let (c, d, e) = (person(0x77), person(0x78), person(0x79));
    let bag = contract_keys::code_hash(BAG);
    let mine = identity::inbox_address(&w.owner.did);
    let inbox_id = upkeep::id_of(&bag, &mine);
    let ask = |p: &Person, at: u64, dev: Option<[u8; 32]>| {
        let mut v = json!({ "kind": "history-ask", "space": hex(&SPACE), "from": p.id(), "below": 5, "at": at });
        if let Some(dev) = dev {
            v["w"] = hex(dev).into();
        }
        craftworks_bag_contract::grind(&mine, &identity::seal_to(&identity::inbox_public(&w.owner.data), v.to_string().as_bytes(), [p.did[0] ^ at as u8; 32]))
    };
    // (D on the list as kept here.)
    w.h.set_secret(&upkeep::roster_key(&w.member, &SPACE), &serde_json::to_vec(&vec![w.owner.id(), d.id()]).unwrap());
    let before = crate::versioned::wanted(&w.h);
    let st = craftworks_bag_contract::encode(&mine, &[ask(&c, 1, Some([0xC7; 32]))]);
    crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &st);
    assert_eq!(crate::versioned::wanted(&w.h), before + 1, "C's listing wanted from its copy V(bag, C's device): {:?}", w.said());
    let gets = crate::versioned::asks(&mut w.h);
    assert_eq!(gets.iter().filter(|io| matches!(io, Io::Get { subscribe: false, .. })).count(), 1, "…and asked: {gets:?}");
    // (A re-ask while it is wanted: nothing more.)
    let st = craftworks_bag_contract::encode(&mine, &[ask(&c, 1, Some([0xC7; 32])), ask(&c, 2, Some([0xC7; 32]))]);
    crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &st);
    assert_eq!(crate::versioned::wanted(&w.h), before + 1, "a re-ask wants it once");
    // CONTROLS: D (listed) and E's ask naming no device — nothing wanted.
    let st = craftworks_bag_contract::encode(&mine, &[ask(&d, 1, Some([0xD8; 32])), ask(&e, 1, None)]);
    crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &st);
    assert_eq!(crate::versioned::wanted(&w.h), before + 1, "control: a listed asker and a deviceless ask want nothing");
    // CONTROL: an ask naming a space this account is not in — nothing wanted.
    let v = json!({ "kind": "history-ask", "space": hex([0x5E; 32]), "from": e.id(), "below": 5, "at": 7, "w": hex([0xE9; 32]) }).to_string();
    let other = craftworks_bag_contract::grind(&mine, &identity::seal_to(&identity::inbox_public(&w.owner.data), v.as_bytes(), [0x5E; 32]));
    crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &craftworks_bag_contract::encode(&mine, &[other]));
    assert_eq!(crate::versioned::wanted(&w.h), before + 1, "control: a space not in the mandate wants nothing");
    // THE ASKING SIDE: this node's own ask (on the space's work list) names its device.
    let roster = std::collections::BTreeSet::new();
    let io = crate::history_round::ask(&mut w.h, &w.member, &SPACE, 9, &roster, &w.owner.id(), &[], NOW, "test");
    let list = crate::work::list_address(&SPACE);
    let put = io.iter().find_map(|x| match x { Io::Put { code: Code::Bag, params, state } if params.as_slice() == list.as_slice() => Some(state.clone()), _ => None }).expect("an ask on the space's work list");
    let l = crate::work::read(&list, &put, &crate::work::Keys::Space(&SPACE, &[]));
    let item = l.open.values().next().expect("an item");
    assert_eq!(item.target.split('|').nth(2), Some(hex(w.member).as_str()), "the ask names this node's device: {item:?}");
}

/// MANY JOINERS TO CLOSE ON A LIST (12-27, live v481, Wren's new device: over 60 background writes a minute into one
/// contract, 101 refused — not proven to be these): closed in ONE write; and none while entries there are sealed at an epoch not held here,
/// for their dones may be among them (a device whose history is still coming saw every item others had closed as open).
#[test]
fn many_joiners_are_closed_in_one_write_and_none_while_dones_are_unread() {
    let c = person(0x77);
    let mut w = bee_world(&[json!({ "act": "added", "did": c.id(), "at": 10 })], &c);
    c.publish_member_with(&mut w.net, &[], true);
    w.run();
    let list = crate::work::list_address(&SPACE);
    let epochs = identity::epochs_below(&w.h, &w.member, SPACE, u64::MAX);
    let admits: Vec<crate::work::Entry> = (0..161u8).map(|i| crate::work::Entry::Item(crate::history_round::admit_item(&c.id(), &[i; 32]))).collect();
    let dones: Vec<crate::work::Entry> = admits.iter().map(|e| if let crate::work::Entry::Item(i) = e { crate::work::Entry::Done { item: i.id(), result: *blake3::hash(i.target.as_bytes()).as_bytes(), gave: vec![] } } else { unreachable!() }).collect();
    let items = |es: &[crate::work::Entry], how: crate::work::Seal| match crate::work::post_all(&list, es, how) { Io::Put { state, .. } => craftworks_bag_contract::read(&list, &state).unwrap(), _ => unreachable!() };
    let open = items(&admits, crate::work::Seal::Open(&SPACE));
    let closed = items(&dones, crate::work::Seal::Epoch(9_999, &[0x99; 32]));
    let read = |its: Vec<Vec<u8>>| { let mut its = its; its.sort_by_key(|i| craftworks_bag_contract::hash(&list, i)); crate::work::read(&list, &craftworks_bag_contract::encode(&list, &its), &crate::work::Keys::Space(&SPACE, &epochs)) };
    let l = read([open.clone(), closed].concat());
    assert_eq!((l.open.len(), l.unopened.len()), (161, 161), "all look open here");
    let io = crate::history_round::work_listed(&mut w.h, &w.member, &SPACE, &l, true);
    let blind = io.len();
    let io = crate::history_round::work_listed(&mut w.h, &w.member, &SPACE, &read(open), true);
    assert_eq!((blind, io.len()), (0, 1));
}

/// THE SAME KEYS ARE HANDED TO AN ASKER ONCE, whatever bound its asks name (12-29: 203 epochs, 16 KB, again for each
/// bound its page's reads found missing — its inbox full for good); asked AGAIN with nothing heard, or the answer
/// refused, handed again. CONTROL (`SAME_AGAIN`): once for each bound.
#[test]
fn the_same_keys_are_handed_to_an_asker_once_whatever_the_bound() {
    let go = || {
        let c = person(0x77);
        let mut w = bee_world(&[json!({ "act": "added", "did": c.id(), "at": 10 })], &c);
        c.publish_member_with(&mut w.net, &[], true);
        w.net.st.insert(id(BAG, &identity::inbox_address(&c.did)), craftworks_bag_contract::encode(&identity::inbox_address(&c.did), &[]));
        w.run();
        let list = crate::work::list_address(&SPACE);
        let epochs = identity::epochs_below(&w.h, &w.member, SPACE, u64::MAX);
        let handed = |io: &[Io]| io.iter().filter(|x| matches!(x, Io::Put { params, state, .. } if params.as_slice() == identity::inbox_address(&c.did).as_slice() || (params.as_slice() == list.as_slice() && !crate::work::read(&list, state, &crate::work::Keys::Space(&SPACE, &[])).answers.is_empty()))).count();
        let mut ask = |w: &mut World, item: crate::work::Item| {
            let Io::Put { state, .. } = crate::work::post(&list, &crate::work::Entry::Item(item), crate::work::Seal::Open(&SPACE)) else { unreachable!() };
            let l = crate::work::read(&list, &state, &crate::work::Keys::Space(&SPACE, &epochs));
            crate::history_round::work_listed(&mut w.h, &w.member, &SPACE, &l, true);
            handed(&crate::history_round::answer_pending(&mut w.h, NOW))
        };
        let by_bound: Vec<usize> = [5, 9, 7].into_iter().map(|b| ask(&mut w, crate::history_round::ask_item(&c.id(), b, Some(&[0xC7; 32])))).collect();
        let again = ask(&mut w, crate::history_round::ask_again_item(&c.id(), 9, Some(&[0xC7; 32]), 1));
        let bag = contract_keys::code_hash(BAG);
        crate::history_round::answer_refused(&mut w.h, &bag, &upkeep::id_of(&bag, &identity::inbox_address(&c.did)));
        let refused = ask(&mut w, crate::history_round::ask_item(&c.id(), 11, Some(&[0xC7; 32])));
        (by_bound, again, refused)
    };
    assert_eq!(go(), (vec![1, 0, 0], 1, 1), "once; again when asked again; again when refused");
    crate::history_round::SAME_AGAIN.with(|f| f.set(true));
    let control = go();
    crate::history_round::SAME_AGAIN.with(|f| f.set(false));
    assert_eq!(control, (vec![1, 1, 1], 1, 1), "control: for each bound");
}

/// A HISTORY ASK AND AN ADMIT ON THE SPACE's WORK LIST (FOUNDATION §3 "Work lists"): a member's node that reads the list
/// takes C's ask as an inbox's (pending), answers it on the list, sealed to C, and posts its DONE with it; the admit, C on the list kept
/// here, closed by a done. Another member's node reading that done drops the ask. NEGATIVE CONTROL: the same list
/// without the done — the other member keeps the ask.
#[test]
fn a_history_ask_on_the_work_list_is_answered_once_and_closed() {
    let c = person(0x77);
    let added = json!({ "act": "added", "did": c.id(), "at": 10 });
    let mut w = bee_world(&[added], &c);
    c.publish_member_with(&mut w.net, &[], true);
    let to_c = identity::inbox_address(&c.did);
    w.net.st.insert(id(BAG, &to_c), craftworks_bag_contract::encode(&to_c, &[]));
    w.run();
    assert!(upkeep::roster_kept(&w.h, &w.member, &SPACE).contains(&c.id()), "C listed: {:?}", w.said());
    let list = crate::work::list_address(&SPACE);
    let entries = |es: &[crate::work::Entry], seal: crate::work::Seal| -> Vec<Vec<u8>> {
        es.iter().map(|e| match crate::work::post(&list, e, seal) {
            Io::Put { state, .. } => craftworks_bag_contract::read(&list, &state).unwrap()[0].clone(),
            _ => unreachable!(),
        }).collect()
    };
    let ask = crate::history_round::ask_item(&c.id(), 5, Some(&[0xC7; 32]));
    let admit = crate::history_round::admit_item(&c.id(), &[0xC7; 32]);
    let open = entries(&[crate::work::Entry::Item(ask.clone()), crate::work::Entry::Item(admit.clone())], crate::work::Seal::Open(&SPACE));
    let epochs = identity::epochs_below(&w.h, &w.member, SPACE, u64::MAX);
    let state = craftworks_bag_contract::encode(&list, &open);
    let l = crate::work::read(&list, &state, &crate::work::Keys::Space(&SPACE, &epochs));
    assert_eq!(l.open.len(), 2);
    let io = crate::history_round::work_listed(&mut w.h, &w.member, &SPACE, &l, true);
    let dones = |io: &[Io]| -> Vec<[u8; 32]> {
        io.iter().filter_map(|x| match x {
            Io::Put { params, state, .. } if params.as_slice() == list.as_slice() => Some(crate::work::read(&list, state, &crate::work::Keys::Space(&SPACE, &epochs)).done.into_keys().collect::<Vec<_>>()),
            _ => None,
        }).flatten().collect()
    };
    assert_eq!(dones(&io), vec![admit.id()], "the admit closed: C on the list kept here");
    let io = crate::history_round::answer_pending(&mut w.h, NOW);
    let to_list = |io: &[Io]| -> Vec<Vec<u8>> {
        io.iter().filter_map(|x| match x {
            Io::Put { params, state, .. } if params.as_slice() == list.as_slice() => Some(crate::work::read(&list, state, &crate::work::Keys::Space(&SPACE, &[])).answers),
            _ => None,
        }).flatten().filter(|(_, to, _)| *to == c.id()).map(|(_, _, sealed)| sealed).collect()
    };
    let given = to_list(&io);
    assert_eq!((io.len(), given.len(), dones(&io)), (1, 1, vec![ask.id()]), "C answered on the list, the ask's item closed, one write: {io:?}");
    // (Only C opens it: this node, a member that reads the list, does not.)
    assert!(identity::inbox_open(&w.h, &w.member, &given)[0].is_none(), "sealed to C");
    // ASKED AGAIN, nothing having reached C: into its inbox (`owe` heals it there), once.
    let again = crate::history_round::ask_again_item(&c.id(), 5, Some(&[0xC7; 32]), 1);
    let l = crate::work::read(&list, &craftworks_bag_contract::encode(&list, &entries(&[crate::work::Entry::Item(again.clone())], crate::work::Seal::Open(&SPACE))), &crate::work::Keys::Space(&SPACE, &epochs));
    let into_c = |io: &[Io]| io.iter().filter(|x| matches!(x, Io::Put { params, .. } if params.as_slice() == to_c.as_slice())).count();
    let mut seen = Vec::new();
    for _ in 0..2 {
        crate::history_round::work_listed(&mut w.h, &w.member, &SPACE, &l, true);
        let io = crate::history_round::answer_pending(&mut w.h, NOW);
        seen.push((into_c(&io), to_list(&io).len(), dones(&io)));
    }
    assert_eq!(seen, vec![(1, 0, vec![again.id()]), (0, 0, vec![])], "a re-ask unheard: into the inbox, once");
    // ANOTHER MEMBER's NODE reads the list with that done: the ask dropped. CONTROL: without it, kept.
    let other = |with_done: bool| {
        let mut x = bee_world(&[json!({ "act": "added", "did": c.id(), "at": 10 })], &c);
        c.publish_member_with(&mut x.net, &[], true);
        x.run();
        let mut items = open.clone();
        if with_done {
            let (e, s) = epochs[epochs.len() - 1];
            items.extend(entries(&[crate::work::Entry::Done { item: ask.id(), result: [1; 32], gave: Vec::new() }], crate::work::Seal::Epoch(e, &s)));
        }
        let l = crate::work::read(&list, &craftworks_bag_contract::encode(&list, &items), &crate::work::Keys::Space(&SPACE, &epochs));
        crate::history_round::work_listed(&mut x.h, &x.member, &SPACE, &l, true);
        to_list(&crate::history_round::answer_pending(&mut x.h, NOW)).len()
    };
    let (dropped, kept) = (other(true), other(false));
    eprintln!("WORK LIST ASK: answered here 1; another member with the done answers {dropped}; CONTROL without it {kept}");
    assert_eq!((dropped, kept), (0, 1));
}

/// AN ASK ANSWERED BY THE ROUND THAT LISTS ITS ASKER (FOUNDATION "Members and keys" (f) — 11-27, k68-erase on fx, 5 of 5
/// failures: the wake-up's history step ran BEFORE the round that admitted newcomer C, so C's answer waited for the
/// next wake-up — skipped by freenet, the admitting round having spent the duty budget). C's ask pending, C not on the
/// list kept yet: the wake-up's step answers nothing; the round whose read lists C answers C IN ITS OWN RUN (a PUT into
/// C's inbox among what that run asks), once. CONTROLS: D, asking and not listed, is not answered; an asker the list
/// held before (C again, a re-ask) is left to the wake-up's step — the round answers only whom it lists first.
#[test]
fn the_round_that_lists_an_asker_answers_its_history_ask() {
    let c = person(0x75);
    let d = person(0x76);
    let added = json!({ "act": "added", "did": c.id(), "at": 10 });
    let mut w = bee_world(&[added], &c);
    c.publish_member_with(&mut w.net, &[], true);
    d.publish(&mut w.net, &[]);
    let bag = contract_keys::code_hash(BAG);
    let mine = identity::inbox_address(&w.owner.did);
    let owner_inbox = identity::inbox_public(&w.owner.data);
    let ask = |p: &Person, at: u64| {
        let v = json!({ "kind": "history-ask", "space": hex(&SPACE), "from": p.id(), "below": 5, "at": at }).to_string();
        craftworks_bag_contract::grind(&mine, &identity::seal_to(&owner_inbox, v.as_bytes(), [p.did[0] ^ at as u8; 32]))
    };
    let inbox_id = upkeep::id_of(&bag, &mine);
    let state = craftworks_bag_contract::encode(&mine, &[ask(&c, 1), ask(&d, 1)]);
    crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &state);
    // THE WAKE-UP's HISTORY STEP first (`node::wakeup`'s order): C not on the kept list yet — nothing.
    assert!(crate::history_round::woke(&mut w.h, NOW).is_empty(), "control: C not listed yet, the step answers nothing");
    let to_c = identity::inbox_address(&c.did);
    let to_d = identity::inbox_address(&d.did);
    // (C's inbox there, as an account's is once made — empty.)
    w.net.st.insert(id(BAG, &to_c), craftworks_bag_contract::encode(&to_c, &[]));
    let puts_to = |asked: &[Io], to: &[u8; 32]| asked.iter().filter(|io| matches!(io, Io::Put { code: Code::Bag, params, .. } if params.as_slice() == to.as_slice())).count();
    // THE ROUND that reads the list whole, listing C: C answered in this run — its write into C's inbox, read first by the
    // door (`hold_first`: a bag not held here), let go by the door's next call as the delegate's next event does.
    let mut asked = w.run();
    let released = crate::door::pump(&mut w.h, Vec::new(), &mut |_, _, _| Vec::new());
    for io in &released {
        w.net.answer(io);
    }
    asked.extend(released);
    assert!(upkeep::roster_kept(&w.h, &w.member, &SPACE).contains(&c.id()), "the round lists C: {:?}", w.said());
    assert_eq!(puts_to(&asked, &to_c), 1, "C answered by the round that lists it, in its own run: {:?}", w.said());
    assert_eq!(puts_to(&asked, &to_d), 0, "control: D, not listed, not answered");
    let items = w.net.bag_items(to_c);
    let opened = identity::open_with(&identity::inbox_seed(&c.data), items.last().expect("an item in C's inbox")).expect("sealed to C");
    assert_eq!(serde_json::from_slice::<serde_json::Value>(&opened).unwrap()["kind"], "history");
    assert!(crate::history_round::woke(&mut w.h, NOW).is_empty(), "answered once: the next step has nothing for C");
    // (CONTROL: C listed before — its re-ask is the wake-up step's, never a round's: a round run again answers nothing.)
    let again = craftworks_bag_contract::encode(&mine, &[ask(&c, 2)]);
    crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &again);
    let n = w.said().len();
    upkeep::mark(&mut w.h, vec![(w.member, SPACE)]);
    let mut asked = w.run();
    asked.extend(crate::door::pump(&mut w.h, Vec::new(), &mut |_, _, _| Vec::new()));
    assert!(w.said().len() > n, "control: the round ran again: {:?}", w.said());
    assert_eq!(puts_to(&asked, &to_c), 0, "control: an asker listed before is not the round's to answer: {:?}", w.said());
    // (…nor the step's: its bound answered here — each asker's ask once, owner 12-22.)
    let io = crate::history_round::woke(&mut w.h, NOW);
    assert!(io.iter().all(|x| !matches!(x, Io::Put { params, .. } if params.as_slice() == to_c.as_slice())), "…nor the step's: {io:?}");
}
