//! The page's HISTORY paths deleted: the node alone asks, answers and keeps.

use super::*;

// ---- G2c 3c: THE PAGE's HISTORY PATHS DELETED (conversation.js — its history-gap listener and asks, `REASKS`, the
// `history-ask` answer, `keepHistory`'s page `EpochHold`), THE NODE ALONE REACHES THEIR RESULT — every page closed, wake-
// ups only: each test passes with the node's twin, and FAILS with that twin switched off (its `NO_*` control).

/// A world whose kept list holds the owner and D, D's inbox key read — what the history step asks and answers from.
fn history_world(d: &Person) -> World {
    let mut w = world(&[], &[]);
    w.h.set_secret(&upkeep::roster_key(&w.member, &SPACE), &serde_json::to_vec(&vec![w.owner.id(), d.id()]).unwrap());
    w.h.set_secret(&[b"identity_keys/inbox/".as_slice(), &w.member[..], &SPACE[..]].concat(), &bincode::serialize(&vec![(d.id(), identity::inbox_public(&d.data))]).unwrap());
    w
}
/// The history asks among `io` that D reads: their bounds — posted on the space's WORK LIST, which every member's node
/// follows (FOUNDATION §3 "Work lists"; before, sealed into each named member's inbox).
fn asks_to(io: &[Io], _d: &Person) -> Vec<u64> {
    let to = crate::work::list_address(&SPACE);
    io.iter()
        .filter_map(|x| match x {
            Io::Put { code: Code::Bag, params, state } if params.as_slice() == to.as_slice() => Some(crate::work::read(&to, state, &crate::work::Keys::Space(&SPACE, &[]))),
            _ => None,
        })
        .flat_map(|l| l.open.into_values())
        .filter(|i| i.kind == "history-ask")
        .filter_map(|i| i.target.split('|').nth(1).and_then(|b| b.parse().ok()))
        .collect()
}

/// conversation.js's `craftworks:history-gap` listener (a table read with no key for an epoch: ALL the space's history
/// up to it asked of its members — this account first, the owner, the list): the identity notes the key missing
/// (`TableKeyAt`), the NODE asks (`history_round::gaps`) — D, on the list kept, asked for every epoch below the one
/// missing. CONTROL (`NO_GAP_ASK`): nothing asked.
#[test]
fn g2c3c_the_node_alone_asks_the_members_for_a_key_a_read_found_missing() {
    let run = |off: bool| {
        let d = person(0x81);
        let mut w = history_world(&d);
        identity::upkeep_set_key_missing(&mut w.h, &w.member, &[(SPACE, 7)]);
        let io = if off { with_switch(&crate::history_round::NO_GAP_ASK, || crate::history_round::woke(&mut w.h, NOW)) } else { crate::history_round::woke(&mut w.h, NOW) };
        asks_to(&io, &d)
    };
    assert_eq!(run(false), vec![8], "D asked for every epoch below the one missing");
    assert!(run(true).is_empty(), "control (`NO_GAP_ASK`): nothing asked");
}

/// conversation.js's `REASKS` / `askAgainLater` (an ask not answered asked again, 15 s → 120 s, six times): the node's
/// `reasks`, at `REASK_AT` of its wake-ups, while no answer is kept. CONTROL (`NO_REASK`): asked once only.
#[test]
fn g2c3c_the_node_alone_asks_again_while_unanswered() {
    let run = |off: bool| {
        let d = person(0x82);
        let mut w = history_world(&d);
        identity::upkeep_set_key_missing(&mut w.h, &w.member, &[(SPACE, 7)]);
        let first = asks_to(&crate::history_round::woke(&mut w.h, NOW), &d).len();
        let mut again = 0;
        for _ in 0..crate::history_round::REASK_AT[0] {
            let wk = identity::upkeep_wakeups(&w.h) + 1;
            w.h.set_secret(identity::UPKEEP_WAKEUPS, &wk.to_le_bytes());
            let io = if off { with_switch(&crate::history_round::NO_REASK, || crate::history_round::woke(&mut w.h, NOW + 1)) } else { crate::history_round::woke(&mut w.h, NOW + 1) };
            again += asks_to(&io, &d).len();
        }
        (first, again)
    };
    assert_eq!(run(false), (1, 1), "asked, then asked again at its first re-ask");
    assert_eq!(run(true), (1, 0), "control (`NO_REASK`): never asked again");
}

/// An ask unanswered for `SOON_MS` is asked once more in a page's request, not a wake-up later, and once only; the
/// wake-ups' own re-asks post no other item for it.
#[test]
fn an_ask_unanswered_for_seconds_is_asked_once_more_by_the_pages_request() {
    let d = person(0x82);
    let mut w = history_world(&d);
    crate::door::set_now_ms(1_000_000);
    identity::upkeep_set_key_missing(&mut w.h, &w.member, &[(SPACE, 7)]);
    let first = crate::history_round::woke(&mut w.h, NOW);
    assert!(crate::history_round::soon(&mut w.h).is_empty(), "just asked");
    crate::door::set_now_ms(1_006_000);
    let again = crate::history_round::soon(&mut w.h);
    assert_eq!(again.len(), 1);
    assert!(!first.contains(&again[0]), "another item: the list changes, its followers run");
    assert!(crate::history_round::soon(&mut w.h).is_empty(), "once");
    let mut later = Vec::new();
    for _ in 0..crate::history_round::REASK_AT[1] {
        let wk = identity::upkeep_wakeups(&w.h) + 1;
        w.h.set_secret(identity::UPKEEP_WAKEUPS, &wk.to_le_bytes());
        later.extend(crate::history_round::woke(&mut w.h, NOW + 1));
    }
    assert!(later.contains(&again[0]), "the second re-ask's item");
}

/// AN ASKER's CARD HELD FROM A COPY WITHOUT ITS INBOX ROW (live k90-kick-closed run 4, 12-13, fz): A's node read C's
/// card from its copy ("door: … from its copies [… 895a0416]", w25–w31) — C's member on it, no inbox key — and left
/// C's history ask pending "its inbox key not read here" from w27 to w31 while the card on the network named it (C's
/// page wrote it at seq 4, before C joined): C placed past CROSS_DEVICE_MS. The copy, held with no subscription (a
/// page's word), changes only when a page says it again. Here: C listed, its ask pending, its card copy without the
/// inbox, the network's card with it, no push — the node lets that copy go and reads it again, and answers C within two
/// rounds. (Before ONE READ PATH, `NO_INBOX_REREAD` left C unanswered; with no page-said copy it no longer can.)
#[test]
fn an_askers_card_copy_without_its_inbox_is_read_again_and_the_ask_answered() {
    let run = |off: bool| {
        let c = person(0x77);
        let added = json!({ "act": "added", "did": c.id(), "at": 10 });
        let mut w = bee_world(&[added], &c);
        c.publish_member_with(&mut w.net, &[], false);
        let bag = contract_keys::code_hash(BAG);
        let mine = identity::inbox_address(&w.owner.did);
        let v = json!({ "kind": "history-ask", "space": hex(SPACE), "from": c.id(), "below": 5, "at": 1 }).to_string();
        let item = craftworks_bag_contract::grind(&mine, &identity::seal_to(&identity::inbox_public(&w.owner.data), v.as_bytes(), [0x77; 32]));
        crate::history_round::inbox(&mut w.h, &bag, &upkeep::id_of(&bag, &mine), &craftworks_bag_contract::encode(&mine, &[item]));
        let to_c = identity::inbox_address(&c.did);
        w.net.st.insert(id(BAG, &to_c), craftworks_bag_contract::encode(&to_c, &[]));
        let puts_to_c = |asked: &[Io]| asked.iter().filter(|io| matches!(io, Io::Put { code: Code::Bag, params, .. } if params.as_slice() == to_c.as_slice())).count();
        let mut asked = w.run();
        asked.extend(crate::door::pump(&mut w.h, Vec::new(), &mut |_, _, _| Vec::new()));
        assert!(upkeep::roster_kept(&w.h, &w.member, &SPACE).contains(&c.id()), "C listed: {:?}", w.said());
        assert_eq!(puts_to_c(&asked), 0, "no inbox key on C's card yet: not answered");
        // C's card on the network now names its inbox (its page's write); the node's copy of it held with no
        // subscription, no push (a page's word).
        let key = SigningKey::from_bytes(&c.data);
        let mut o = data::Open::new(TAIL, &key.verifying_key().to_bytes(), "card");
        o.public = true;
        let card = o.id_bytes();
        assert!(o.absorb(&w.net.st[&card]));
        let (seq, hh) = o.prepare_rows(&[(b"inbox".to_vec(), hex(identity::inbox_public(&c.data)).into_bytes())]).unwrap();
        let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
        o.commit(key.sign(&p.signed_message(false, seq, &hh)).to_bytes()).unwrap();
        w.net.seed_tail(&o);
        crate::door::subscribed(&mut w.h, &card, false);
        w.seen = w.net.st.clone();
        crate::history_round::NO_INBOX_REREAD.with(|f| f.set(off));
        let mut asked = Vec::new();
        for _ in 0..2 {
            // (A's PAGE OPEN — as on fz.)
            crate::door::page_here(&mut w.h);
            upkeep::mark(&mut w.h, vec![(w.member, SPACE)]);
            asked.extend(w.run());
            asked.extend(crate::door::pump(&mut w.h, Vec::new(), &mut |_, _, _| Vec::new()));
            asked.extend(crate::history_round::woke(&mut w.h, NOW));
            // (A page's request: the node's round and its own reads, answered by the network — ONE READ PATH.)
            let mut out = crate::node::page_asked(&mut w.h);
            for _ in 0..20 {
                if out.is_empty() {
                    break;
                }
                let mut next = Vec::new();
                for io in out {
                    let reply = w.net.answer(&io);
                    asked.push(io);
                    next.extend(upkeep::replied(&mut w.h, reply, NOW));
                }
                let (net, here) = crate::door::issue(&mut w.h, next);
                out = net;
                for r in here {
                    out.extend(upkeep::replied(&mut w.h, r, NOW));
                }
            }
            asked.extend(crate::history_round::woke(&mut w.h, NOW));
            w.seen = w.net.st.clone();
        }
        crate::history_round::NO_INBOX_REREAD.with(|f| f.set(false));
        (puts_to_c(&asked), w.said())
    };
    let (answered, said) = run(false);
    assert_eq!(answered, 1, "C's card read again, C answered once: {said:?}");
    // (ONE READ PATH: the stale copy came from a page's word — gone; with `NO_INBOX_REREAD` the node's own read answers C
    // too. The removed path's control is the group-check ban on a page-said copy.)
    let (answered, _) = run(true);
    assert_eq!(answered, 1, "no page-said copy: C answered by the node's own read even without the re-read");
}

/// conversation.js's `history-ask` branch (a member's ask answered with every epoch held, judged by `r.members()` — the
/// list as the page last replayed it, with NO whole test): the node answers from the list as last read WHOLE
/// (`picture::roster`), so an asker a SHORT read lists is NOT answered — a round whose writers bag names an account it
/// cannot read is short, and lists C without keeping it — and the round that reads the list whole answers C.
/// CONTROL (`NO_ANSWER`): a whole read, C listed, never answered.
#[test]
fn g2c3c_the_node_answers_an_asker_listed_whole_never_one_a_short_read_lists() {
    let run = |unread: bool, off: bool| {
        let c = person(0x83);
        let added = json!({ "act": "added", "did": c.id(), "at": 10 });
        let mut w = bee_world(&[added], &c);
        c.publish_member_with(&mut w.net, &[], true);
        if unread {
            // (The bag names X, whose key log is nowhere: its acts never read — every round short.)
            let x = person(0x84);
            let address = table::sealed_bag_address(&SPACE, "writers");
            let item = table::seal_open_item(&SPACE, &json!({ "w": hex(&[0x84; 32]), "did": x.id() }), [8; 12]);
            w.net.answer(&Io::Put { code: Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, &item)]) });
        }
        let bag = contract_keys::code_hash(BAG);
        let mine = identity::inbox_address(&w.owner.did);
        let v = json!({ "kind": "history-ask", "space": hex(&SPACE), "from": c.id(), "below": 5, "at": 1 }).to_string();
        let item = craftworks_bag_contract::grind(&mine, &identity::seal_to(&identity::inbox_public(&w.owner.data), v.as_bytes(), [0x83; 32]));
        crate::history_round::inbox(&mut w.h, &bag, &upkeep::id_of(&bag, &mine), &craftworks_bag_contract::encode(&mine, &[item]));
        let to_c = identity::inbox_address(&c.did);
        w.net.st.insert(id(BAG, &to_c), craftworks_bag_contract::encode(&to_c, &[]));
        let mut asked = Vec::new();
        for _ in 0..2 {
            let step = |w: &mut World| if off { with_switch(&crate::history_round::NO_ANSWER, || w.run()) } else { w.run() };
            asked.extend(step(&mut w));
            asked.extend(crate::door::pump(&mut w.h, Vec::new(), &mut |_, _, _| Vec::new()));
            asked.extend(if off { with_switch(&crate::history_round::NO_ANSWER, || crate::history_round::woke(&mut w.h, NOW)) } else { crate::history_round::woke(&mut w.h, NOW) });
        }
        let answered = asked.iter().filter(|io| matches!(io, Io::Put { code: Code::Bag, params, .. } if params.as_slice() == to_c.as_slice())).count();
        (answered, upkeep::roster_kept(&w.h, &w.member, &SPACE).contains(&c.id()), w.said())
    };
    let (answered, kept, said) = run(false, false);
    assert!(kept && answered == 1, "a whole read lists C, C answered once (answered {answered}): {said:?}");
    let (answered, kept, said) = run(true, false);
    assert!(!kept && answered == 0, "a short read (X named, unread): C not kept, not answered (answered {answered}): {said:?}");
    let (answered, kept, said) = run(false, true);
    assert!(kept && answered == 0, "control (`NO_ANSWER`): C listed whole, never answered: {said:?}");
}

/// conversation.js's `keepHistory` (a history answer's epochs held by a PAGE's `EpochHold` — which, deeper than the
/// node's mark, CLEARED it: live k90-kick-closed run5, "mark cleared by a page's deeper generation 55634267", the node
/// holding all three already): the node keeps the answer itself (`kept_history`, `hold_epoch`: the mark untouched).
/// CONTROL (`NO_KEEP`): nothing held.
#[test]
fn g2c3c_the_node_alone_keeps_a_history_answer_and_its_mark_stands() {
    let run = |off: bool| {
        let mut w = world(&[], &[]);
        assert!(identity::write_epoch(&mut w.h, &w.member, Some(SPACE), Some(0)));
        let bag = contract_keys::code_hash(BAG);
        let mine = identity::inbox_address(&w.owner.did);
        let deep = 5u64 << 24 | 1;
        let v = json!({ "kind": "history", "space": hex(&SPACE), "from": "did:craftec:Sender", "epochs": [[deep, "55".repeat(32)]], "at": 3 }).to_string();
        let item = craftworks_bag_contract::grind(&mine, &identity::seal_to(&identity::inbox_public(&w.owner.data), v.as_bytes(), [3; 32]));
        let state = craftworks_bag_contract::encode(&mine, &[item]);
        let inbox_id = upkeep::id_of(&bag, &mine);
        if off {
            with_switch(&crate::history_round::NO_KEEP, || crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &state));
        } else {
            crate::history_round::inbox(&mut w.h, &bag, &inbox_id, &state);
        }
        (identity::epoch_secret(&w.h, &w.member, SPACE, deep), identity::latest_epoch(&w.h, &w.member, SPACE))
    };
    assert_eq!(run(false), (Some([0x55; 32]), Some(0)), "the epoch held by the node, its mark standing");
    assert_eq!(run(true).0, None, "control (`NO_KEEP`): nothing held");
}


/// …a NEWCOMER whose node has not kept the owner's inbox key (its rounds short — live k68-erase on 2373: C's asks reached
/// its own account alone, never A's inbox): the wake-up's step leaves it to the SPACE's ROUND (marked), which asks with
/// the inbox keys its read learns (`history_round::gap_ask`): D, the owner here, asked for every epoch below the one
/// missing; the record taken. CONTROL (`NO_GAP_ASK`): nothing asked.
#[test]
fn g2c3c_the_space_s_round_asks_for_a_missing_key_with_the_keys_its_read_learned() {
    let run = |off: bool| {
        let d = person(0x85);
        let mut w = world(&[], &[]);
        identity::upkeep_set_key_missing(&mut w.h, &w.member, &[(SPACE, 7)]);
        let roster: std::collections::BTreeSet<String> = [d.id()].into_iter().collect();
        let keys = vec![(d.id(), identity::inbox_public(&d.data))];
        let ask = |w: &mut World| crate::history_round::gap_ask(&mut w.h, &w.member, &SPACE, &roster, &d.id(), &keys, NOW);
        let io = if off { with_switch(&crate::history_round::NO_GAP_ASK, || ask(&mut w)) } else { ask(&mut w) };
        (asks_to(&io, &d), identity::upkeep_key_missing(&w.h, &w.member).is_empty())
    };
    assert_eq!(run(false), (vec![8], true), "the owner asked by the round, the record taken");
    assert!(run(true).0.is_empty(), "control (`NO_GAP_ASK`): nothing asked");
}

/// A SPACE NO LONGER THIS PERSON's IS THE NODE's WORD, from a WHOLE picture (G2c 3c/3d.3 — live upgrade gate and k90
/// extra2, 12-02: B's freshly reloaded PAGE judged a DM's list whole with its acts table open on 0 feeds while the
/// writers bag named 2, and forgot a DM it was listed in — "unlisted (list of 1, whole)"). The node's account (the
/// world's `owner` person, its device the node) in a space ANOTHER owns, its list naming nobody else, read whole:
/// `not-listed` said. CONTROLS: an act listing it (`added`) — not said; its own `join` there, NOT counted (a code no
/// invite made: a newcomer's entry resting on keys still to come) — not said; the picture SHORT (the owner's key log not
/// there: a listed member's devices unread) — not said.
#[test]
fn g2c3cd3_a_space_is_not_this_person_s_only_on_the_node_s_whole_picture() {
    let other = person(0x91);
    let said_then = |owners: &[serde_json::Value], mine: &[serde_json::Value], short: bool, later: &[serde_json::Value]| -> Vec<String> {
        let mut w = world(mine, &[]);
        let mut m = w.mandate();
        m.owner = other.id();
        let me = w.owner.id();
        identity::upkeep_set_mandate(&mut w.h, &w.member, &me, &[m]);
        // THE OWNER's DEVICE: its card (its member), its catalog, and its `pub-keyops` with the tree's root; the writers
        // bag naming it.
        let dev = SigningKey::from_bytes(&[0x9D; 32]);
        let cred = identity::credential(&other.did, &dev.verifying_key().to_bytes(), &other.mls_pub, &craftworks_account::owner_seed(&other.entropy).unwrap());
        other.publish_member(&mut w.net, &[cred]);
        let cat = table::table_name(&SPACE, "tables");
        let mut c = Feed::new(&dev, &cat, &cat, &[(0, S0)]);
        c.put(&table::table_name(&SPACE, "pub-keyops"), r#"{"b":1}"#);
        c.put(&table::table_name(&SPACE, "acts"), r#"{"b":1}"#);
        w.net.seed_tail(&c.o);
        let mut a = Feed::new(&dev, &table::table_name(&SPACE, "acts"), &blinded("acts"), &[(0, S0)]);
        for (i, act) in owners.iter().enumerate() {
            a.put(&format!("o{i}"), &act.to_string());
        }
        w.net.seed_tail(&a.o);
        let (_, root) = groups::Group::create(&SPACE, other.bee()).unwrap();
        let name = table::table_name(&SPACE, "pub-keyops");
        let mut k = Feed::new(&dev, &name, &name, &[]);
        k.o.public = true;
        k.put(&hex(&sha2_of(&root)), &hex(&root));
        w.net.seed_tail(&k.o);
        let address = table::sealed_bag_address(&SPACE, "writers");
        let item = table::seal_open_item(&SPACE, &json!({ "w": hex(&dev.verifying_key().to_bytes()), "did": other.id() }), [5; 12]);
        w.net.answer(&Io::Put { code: Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, &item)]) });
        // (This device's own entry names its account, as a page's write puts it: its acts are read.)
        let item = table::seal_open_item(&SPACE, &json!({ "w": hex(&w.member), "did": me }), [6; 12]);
        w.net.answer(&Io::Put { code: Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, &item)]) });
        if short {
            w.net.st.remove(&id(IDLOG, &other.did));
        }
        w.run();
        // (`later`: the owner's acts feed now as a later state naming none of what it named — a read of an earlier list.)
        if !later.is_empty() {
            let mut a = Feed::new(&dev, &table::table_name(&SPACE, "acts"), &blinded("acts"), &[(0, S0)]);
            for (i, act) in later.iter().enumerate() {
                a.put(&format!("o{i}"), &act.to_string());
            }
            w.net.seed_tail(&a.o);
            w.run();
        }
        // (Lost steps of its list looked for first, `keys_round::list_again`: a few wake-ups, then the word.)
        for _ in 0..8 {
            w.run();
        }
        w.said()
    };
    let said = |owners: &[serde_json::Value], mine: &[serde_json::Value], short: bool| said_then(owners, mine, short, &[]);
    let me = person(0x61).id();
    let not_listed = |s: &[String]| s.iter().filter(|x| x.starts_with("not-listed")).count();
    let s = said(&[], &[], false);
    assert_eq!(not_listed(&s), 1, "not on its list, read whole: said: {s:?}");
    let s = said(&[json!({ "act": "added", "did": me, "at": 10 })], &[], false);
    assert_eq!(not_listed(&s), 0, "control: listed — not said: {s:?}");
    let s = said(&[], &[json!({ "act": "join", "join": "code", "p": "00", "at": 12 })], false);
    assert_eq!(not_listed(&s), 0, "control: its own join there, not counted — not said: {s:?}");
    let s = with_switch(&crate::upkeep::keys_round::NO_ACTS_NAMED, || said(&[], &[json!({ "act": "join", "join": "code", "p": "00", "at": 12 })], false));
    assert_eq!(not_listed(&s), 1, "negative control (`NO_ACTS_NAMED`): the join there not looked at — said: {s:?}");
    let s = said(&[], &[], true);
    assert_eq!(not_listed(&s), 0, "control: a short picture — not said: {s:?}");
    // LISTED ONCE BY A WHOLE PICTURE, a later whole read without it (an earlier state of the list — the list drops an
    // account only by an act putting it out): never said. NEGATIVE CONTROL (`NO_LISTED_ONCE`): said.
    let notes = [json!({ "act": "note", "at": 30 }), json!({ "act": "note", "at": 31 })];
    let s = said_then(&[json!({ "act": "added", "did": me, "at": 10 })], &[], false, &notes);
    assert_eq!(not_listed(&s), 0, "listed once by a whole read: never said after: {s:?}");
    let s = with_switch(&crate::upkeep::keys_round::NO_LISTED_ONCE, || said_then(&[json!({ "act": "added", "did": me, "at": 10 })], &[], false, &notes));
    assert_eq!(not_listed(&s), 1, "negative control (`NO_LISTED_ONCE`): said: {s:?}");
}

/// RECOVERY (12-09, gate-3 run 3: a v465 page forgot both of B's spaces — "no tree (its owner's key operations read
/// empty)" — and the next build brought neither back). A space this account KNOWS OF and does not list, handed to its node
/// as `identity::MANDATE_KNOWN`: judged from the node's WHOLE picture — `listed` when its list names this account (the
/// page puts it back on that word), `not-listed` when an act put it out (a real kick: it stays out) — and nothing else
/// decided there (no tree entered). CONTROLS: the same space handed as one of its list — never `listed` (the word is the
/// known space's only); the picture short — neither said.
#[test]
fn recovery_a_known_space_is_judged_listed_only_on_the_node_s_whole_picture() {
    let other = person(0x91);
    let said = |owners: &[serde_json::Value], known: bool, short: bool| -> Vec<String> {
        let mut w = world(&[], &[]);
        let mut m = w.mandate();
        m.owner = other.id();
        if known {
            m.state = identity::MANDATE_KNOWN.to_vec();
        }
        let me = w.owner.id();
        identity::upkeep_set_mandate(&mut w.h, &w.member, &me, &[m]);
        let dev = SigningKey::from_bytes(&[0x9D; 32]);
        let cred = identity::credential(&other.did, &dev.verifying_key().to_bytes(), &other.mls_pub, &craftworks_account::owner_seed(&other.entropy).unwrap());
        other.publish_member(&mut w.net, &[cred]);
        let cat = table::table_name(&SPACE, "tables");
        let mut c = Feed::new(&dev, &cat, &cat, &[(0, S0)]);
        c.put(&table::table_name(&SPACE, "pub-keyops"), r#"{"b":1}"#);
        c.put(&table::table_name(&SPACE, "acts"), r#"{"b":1}"#);
        w.net.seed_tail(&c.o);
        let mut a = Feed::new(&dev, &table::table_name(&SPACE, "acts"), &blinded("acts"), &[(0, S0)]);
        for (i, act) in owners.iter().enumerate() {
            a.put(&format!("o{i}"), &act.to_string());
        }
        w.net.seed_tail(&a.o);
        let (_, root) = groups::Group::create(&SPACE, other.bee()).unwrap();
        let name = table::table_name(&SPACE, "pub-keyops");
        let mut k = Feed::new(&dev, &name, &name, &[]);
        k.o.public = true;
        k.put(&hex(&sha2_of(&root)), &hex(&root));
        w.net.seed_tail(&k.o);
        let address = table::sealed_bag_address(&SPACE, "writers");
        let item = table::seal_open_item(&SPACE, &json!({ "w": hex(&dev.verifying_key().to_bytes()), "did": other.id() }), [5; 12]);
        w.net.answer(&Io::Put { code: Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, &item)]) });
        let item = table::seal_open_item(&SPACE, &json!({ "w": hex(&w.member), "did": me }), [6; 12]);
        w.net.answer(&Io::Put { code: Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, &item)]) });
        if short {
            w.net.st.remove(&id(IDLOG, &other.did));
        }
        w.run();
        // (Lost steps of its list looked for first, `keys_round::list_again`: a few wake-ups, then the word.)
        for _ in 0..8 {
            w.run();
        }
        w.said()
    };
    let me = person(0x61).id();
    let n = |s: &[String], step: &str| s.iter().filter(|x| x.split(':').next() == Some(step)).count();
    let added = json!({ "act": "added", "did": me, "at": 10 });
    let s = said(&[added.clone()], true, false);
    assert_eq!(n(&s, "listed"), 1, "known of, on its list read whole: `listed` — said: {s:?}");
    assert_eq!(n(&s, "not-listed") + n(&s, "keys-reconciled"), 0, "known of: nothing else decided: {s:?}");
    let s = said(&[added.clone(), json!({ "act": "remove", "did": me, "at": 20 })], true, false);
    assert_eq!(n(&s, "listed"), 0, "control: put out by an act (a real kick) — never `listed`: {s:?}");
    assert_eq!(n(&s, "not-listed"), 1, "the kick said: {s:?}");
    let s = said(&[added.clone()], false, false);
    assert_eq!(n(&s, "listed"), 0, "control: a space of its list — the word is the known space's only: {s:?}");
    let s = said(&[added], true, true);
    assert_eq!(n(&s, "listed") + n(&s, "not-listed"), 0, "control: a short picture — neither said: {s:?}");
}
