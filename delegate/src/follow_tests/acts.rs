//! THE NODE WRITES ACTS: Discover's listings, lapsed members, levels.

use super::*;

// ---- G2c 4a: THE NODE WRITES ACTS (`acts`; the page's `publish`, `keepListed`, `lapse` before) ----

/// The owner device's `pub-acts` rows, as a reader outside takes them: key → act.
pub(crate) fn owner_public_acts(w: &World) -> BTreeMap<String, serde_json::Value> {
    let name = table::table_name(&SPACE, "pub-acts");
    let mut o = data::Open::new(TAIL, &w.member, &name);
    o.public = true;
    let Some(st) = w.net.st.get(&o.id_bytes()) else { return BTreeMap::new() };
    o.absorb(st);
    let Ok(data::Step::Ready(rows)) = o.opened() else { panic!("the feed reads") };
    rows.iter()
        .filter_map(|(k, env)| Some((String::from_utf8(k.clone()).ok()?, serde_json::from_slice(&craftworks_feed::open(env)?.value?).ok()?)))
        .collect()
}
pub(crate) fn with_flag<T>(flag: &'static std::thread::LocalKey<std::cell::Cell<bool>>, f: impl FnOnce() -> T) -> T {
    flag.with(|x| x.set(true));
    let out = f();
    flag.with(|x| x.set(false));
    out
}
/// The Discover item PUT (index.js `listSpace`'s bag): its payloads, as asked.
/// …and Discover's bag there (made by a page: `index.openPointers`) — a write into a bag this node does not hold is read
/// first (`door::hold_first`).
fn with_discover(mut w: World) -> World {
    let address = crate::acts::pointers_address("discover:spaces");
    w.net.st.insert(id(BAG, &address), craftworks_bag_contract::encode(&address, &[]));
    w
}
/// The door's held-back bag writes released (`door::pump`, `lib.rs`'s each run: the bag read since).
pub(crate) fn release(w: &mut World) -> Vec<Io> {
    let none = &mut |_: &mut Secrets, _: [u8; 32], _: Option<Vec<u8>>| Vec::<Io>::new();
    crate::door::pump(&mut w.h, Vec::new(), none)
}
fn discover_puts(asked: &[Io]) -> Vec<Io> {
    let address = crate::acts::pointers_address("discover:spaces");
    asked.iter().filter(|x| matches!(x, Io::Put { code: Code::Bag, params, .. } if params[..] == address[..])).cloned().collect()
}

/// THE ROSTER PUBLIC AND THE SPACE IN DISCOVER, BY THE OWNER's NODE (G2c 4a — upkeep.js `r.publish()` once a page and
/// roles.js `keepListed` hourly, before: with no page open, a space made public on another device stayed unlisted and its
/// roster sealed). The owner's acts — the space made public (`policy join anyone`) and B added — in its SEALED acts: its
/// node copies both into its PUBLIC acts (each with its own key and bytes), and PUTs the space's Discover item (the page's
/// bytes). The next round: nothing more (what it wrote counts; the item already put today). CONTROLS: `NO_PUBLISH` —
/// nothing public; `NO_LISTING` — no Discover PUT; a space NOT public — neither.
#[test]
fn g2c4a_a_public_spaces_roster_and_listing_are_its_owners_nodes() {
    let b = person(0x71);
    let public = json!({ "act": "policy", "path": "", "action": "join", "who": "anyone", "at": 5 });
    let added = json!({ "act": "added", "did": b.id(), "at": 10 });
    let mut w = with_discover(bee_world(&[public.clone(), added.clone()], &b));
    let mut asked = w.run();
    let got = owner_public_acts(&w);
    // (A list this node has not read yet is read first — which of its bags has room — and written on the next round; once
    // read, the bag stays held: a later listing goes at once.)
    assert!(discover_puts(&asked).is_empty(), "read before it is written");
    asked.extend([w.run(), release(&mut w)].concat());
    assert_eq!(got.get("a0"), Some(&public), "the policy act copied with its key and bytes: {got:?} {:?}", w.said());
    assert_eq!(got.get("a1"), Some(&added), "B's add copied: {got:?}");
    let puts = discover_puts(&asked);
    assert_eq!(puts.len(), 1, "the space listed in Discover once");
    let Io::Put { state, .. } = &puts[0] else { unreachable!() };
    let want = format!("{{\"id\":\"{}\",\"name\":\"Makers\",\"kind\":\"server\",\"governance\":{{\"owner\":\"{}\",\"nonce\":null}}}}", hex(&SPACE), w.owner.id());
    assert!(state.windows(want.len()).any(|x| x == want.as_bytes()), "index.js listSpace's bytes");
    w.net.answer(&puts[0]);
    let again = [w.run(), release(&mut w)].concat();
    assert_eq!(owner_public_acts(&w).len(), 2, "nothing more published");
    assert!(discover_puts(&again).is_empty(), "there: not sent again that day");
    assert!(!again.iter().any(|x| matches!(x, Io::Update { .. } | Io::Put { code: Code::Tail, .. })), "no write the next round: {again:?}");

    // CONTROLS.
    let mut c = with_discover(bee_world(&[public.clone(), added.clone()], &b));
    let asked = with_flag(&crate::acts::NO_PUBLISH, || [c.run(), c.run(), release(&mut c)].concat());
    assert!(owner_public_acts(&c).is_empty(), "control (`NO_PUBLISH`): nothing public");
    assert_eq!(discover_puts(&asked).len(), 1);
    let mut c = with_discover(bee_world(&[public, added.clone()], &b));
    let asked = with_flag(&crate::acts::NO_LISTING, || [c.run(), c.run(), release(&mut c)].concat());
    assert!(discover_puts(&asked).is_empty(), "control (`NO_LISTING`): not listed");
    let mut c = with_discover(bee_world(&[added], &b));
    let asked = [c.run(), c.run(), release(&mut c)].concat();
    assert!(owner_public_acts(&c).is_empty() && discover_puts(&asked).is_empty(), "control: a space not public — neither");
}

/// ONE WHO JOINED BY A CODE, FOR A READER OUTSIDE (12-24, Blog's visitor saw the owner's articles alone): C's `join`
/// counts here by its invite, which is never public. The owner's node vouches for it beside its copies; the replay of
/// what a reader outside has — the public acts, their writers — lists C, and nothing public names the code. The next
/// round: nothing more. A space from before the upgrade is this test's own: C joined, nothing vouched, nobody joins
/// again. CONTROLS: `NO_VOUCH` — C not listed; a space NOT public — nothing written.
#[test]
fn a_joiner_by_code_is_vouched_for_by_its_owners_node() {
    const CODE: &str = "abcd-efgh-1234-5678";
    let run = |public: bool| {
        let (b, c) = (person(0x71), person(0x76));
        let mut acts = vec![json!({ "act": "added", "did": b.id(), "at": 10 }), json!({ "act": "invite", "code": CODE, "uses": 1, "at": 11 })];
        if public {
            acts.push(json!({ "act": "policy", "path": "text", "action": "read", "who": "anyone", "at": 5 }));
        }
        let mut w = bee_world(&acts, &b);
        let dev = SigningKey::from_bytes(&[0xC5; 32]);
        let cred = identity::credential(&c.did, &dev.verifying_key().to_bytes(), &c.mls_pub, &craftworks_account::owner_seed(&c.entropy).unwrap());
        c.publish_member(&mut w.net, &[cred]);
        let ep = [(0u64, S0)];
        let cat = table::table_name(&SPACE, "tables");
        let mut cc = Feed::new(&dev, &cat, &cat, &ep);
        cc.put(&table::table_name(&SPACE, "acts"), r#"{"b":1}"#);
        w.net.seed_tail(&cc.o);
        let mut ca = Feed::new(&dev, &table::table_name(&SPACE, "acts"), &blinded("acts"), &ep);
        ca.put("j0", &json!({ "act": "join", "join": "code", "p": craftworks_gov::join_proof(CODE, &c.id()), "at": 12 }).to_string());
        w.net.seed_tail(&ca.o);
        let address = table::sealed_bag_address(&SPACE, "writers");
        let item = table::seal_open_item(&SPACE, &json!({ "w": hex(&dev.verifying_key().to_bytes()), "did": c.id() }), [3; 12]);
        w.net.answer(&Io::Put { code: Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, &item)]) });
        for _ in 0..3 {
            w.run();
        }
        let first = owner_public_acts(&w);
        w.run();
        assert_eq!(owner_public_acts(&w), first, "vouched once");
        (first, w.owner.id(), c.id(), w.said())
    };
    // (Outside: only the owner's device is known, as the space's id proves it.)
    let outside = |got: &BTreeMap<String, serde_json::Value>, owner: &str| {
        let rows: Vec<craftworks_gov::Row> = got.iter().map(|(k, v)| craftworks_gov::Row { id: k.clone(), value: v.to_string(), writer: Some("w0".into()) }).collect();
        craftworks_gov::Gov::replay(&rows, &[("w0".to_string(), owner.to_string())].into_iter().collect(), Some(owner), NOW as f64).roster
    };
    let (got, owner, c, said) = run(true);
    assert!(outside(&got, &owner).contains(&c), "C listed outside: {got:?} {said:?}");
    assert!(!format!("{got:?}").contains(CODE) && !got.values().any(|a| a["act"] == "invite"), "no code, no invite: {got:?}");
    let (got, owner, c, _) = with_flag(&crate::acts::NO_VOUCH, || run(true));
    assert!(got.len() >= 2 && !outside(&got, &owner).contains(&c), "control (`NO_VOUCH`): {got:?}");
    let (got, ..) = run(false);
    assert!(got.is_empty(), "control: a space not public — nothing: {got:?}");
}

/// A DISCOVER ITEM THAT DID NOT LAND IS SENT AGAIN (12-24: marked listed when sent; the write was lost and the space was
/// in no Discover till the next day). Its PUT lost: sent again within a few wake-ups, less and less often; landed: seen,
/// and never again that day. The same with the bag NOT THERE at first (a new network — a page makes it). CONTROL
/// (`LISTED_ONCE_SENT`): once, then nothing.
#[test]
fn a_discover_item_that_did_not_land_is_sent_again() {
    let b = person(0x71);
    let public = json!({ "act": "policy", "path": "", "action": "join", "who": "anyone", "at": 5 });
    // (`lands`: the first of its PUTs that reaches the network; none before it.)
    let sent = |bag_from: usize, lands: usize| {
        let mut w = bee_world(&[public.clone()], &b);
        let mut puts = Vec::new();
        for i in 0..60 {
            if i == bag_from {
                w = with_discover(w);
            }
            // (`run` answers every PUT; one that is LOST leaves the bag on the network as it was.)
            let bag = id(BAG, &crate::acts::pointers_address("discover:spaces"));
            let before = w.net.st.get(&bag).cloned();
            let asked = [w.run(), release(&mut w)].concat();
            for x in discover_puts(&asked) {
                puts.push(i);
                match &before {
                    Some(st) if puts.len() < lands => drop(w.net.st.insert(bag, st.clone())),
                    _ => drop(w.net.answer(&x)),
                }
            }
        }
        puts
    };
    let lost = sent(0, 3);
    assert_eq!(lost.len(), 3, "sent until it landed, then no more: {lost:?}");
    assert!(lost[2] <= 10, "soon: {lost:?}");
    // (Each `run` here is 10 wake-ups: 60 of them, 10 hours.)
    let never = sent(0, usize::MAX);
    assert!((8..=16).contains(&never.len()) && never.windows(2).skip(4).all(|w| w[1] - w[0] >= 6), "never landing: less and less often: {never:?}");
    let late = sent(30, 1);
    assert!(!late.is_empty() && late[0] >= 30, "the bag there late: {late:?}");
    let once = with_flag(&crate::acts::LISTED_ONCE_SENT, || sent(0, 3));
    assert_eq!(once.len(), 1, "control (`LISTED_ONCE_SENT`): {once:?}");
}

/// DISCOVER's LIST PAST ONE BAG (12-25: a bag keeps 1,024 items, the most-worked, whoever's: past that a space's item was
/// taken in and dropped again, or put another's out). Its first bag FULL: this space's item goes to the next — once that
/// is there (a page makes it) — and nothing of the first is put out; in it, it is seen and not sent again that day. In a
/// FULL first bag already: found there, never sent to the next. CONTROL (`ONE_LISTING_BAG`): sent into the full one.
#[test]
fn a_space_is_listed_past_a_full_discover_bag() {
    let b = person(0x71);
    let public = json!({ "act": "policy", "path": "", "action": "join", "who": "anyone", "at": 5 });
    let addr = crate::acts::listing_address;
    let bag_puts = |asked: &[Io], k: u32| asked.iter().filter(|x| matches!(x, Io::Put { code: Code::Bag, params, .. } if params[..] == addr(k)[..])).count();
    let others = |n: usize| -> Vec<Vec<u8>> { (0..n).map(|i| craftworks_bag_contract::grind(&addr(0), format!("other space {i}").as_bytes())).collect() };
    let full = others(craftworks_bag_contract::ITEMS_MAX);
    // → the PUTs into the first bag and the second, and the first bag after.
    let run = |first: &[Vec<u8>], second_from: usize| {
        let mut w = bee_world(&[public.clone()], &b);
        w.net.st.insert(id(BAG, &addr(0)), craftworks_bag_contract::encode(&addr(0), first));
        let (mut zero, mut one) = (Vec::new(), Vec::new());
        for i in 0..20 {
            if i == second_from {
                w.net.st.insert(id(BAG, &addr(1)), craftworks_bag_contract::encode(&addr(1), &[]));
            }
            let asked = [w.run(), release(&mut w)].concat();
            zero.extend(vec![i; bag_puts(&asked, 0)]);
            one.extend(vec![i; bag_puts(&asked, 1)]);
            for x in asked.iter().filter(|x| matches!(x, Io::Put { code: Code::Bag, .. })) {
                w.net.answer(x);
            }
        }
        (zero, one, w.net.st[&id(BAG, &addr(0))].clone())
    };
    let kept = |st: &[u8]| craftworks_bag_contract::read(&addr(0), st).unwrap().iter().filter(|x| full.contains(x)).count();
    let (zero, one, st) = run(&full, 0);
    assert!(zero.is_empty() && one.len() == 1, "in the second bag, once: {zero:?} {one:?}");
    assert_eq!(kept(&st), full.len(), "nobody put out of the first");
    let (zero, one, _) = run(&full, 8);
    assert!(zero.is_empty() && one.len() == 1 && one[0] >= 8, "the second made late: {zero:?} {one:?}");
    // (Its own item, as its node writes it, among a full bag's: sent once there, as each day's is.)
    let mine = {
        let mut w = with_discover(bee_world(&[public.clone()], &b));
        let asked = [w.run(), w.run(), release(&mut w)].concat();
        let Io::Put { state, .. } = &discover_puts(&asked)[0] else { unreachable!() };
        craftworks_bag_contract::read(&addr(0), state).unwrap().remove(0)
    };
    let with_mine: Vec<_> = others(craftworks_bag_contract::ITEMS_MAX - 1).into_iter().chain([mine]).collect();
    let (zero, one, _) = run(&with_mine, 0);
    assert!(zero.len() == 1 && one.is_empty(), "listed there already: {zero:?} {one:?}");
    let (zero, one, _) = with_flag(&crate::acts::ONE_LISTING_BAG, || run(&full, 0));
    assert!(!zero.is_empty() && one.is_empty(), "control (`ONE_LISTING_BAG`): {zero:?} {one:?}");
}

/// A LEVEL GROUP's LAPSED MEMBER PUT OUT BY A MEMBER's NODE (G2c 4a — conversation.js `lapse`, every upkeep pass of an
/// open page, before): a level group (`policy join level:pro`), B listed, B's card read naming no contribution (free):
/// the node writes `lapsed` B — keyed by B and the act that listed B (`acts::key`) — and B is out of the list; the next
/// rounds take B out of the tree (its remover the lapse's author). CONTROLS: `NO_LAPSE` — nothing; B's card reaching the
/// level — nothing.
#[test]
fn g2c4a_a_level_groups_lapsed_member_is_put_out_by_a_members_node() {
    let b = person(0x72);
    let level = json!({ "act": "policy", "path": "", "action": "join", "who": "level:pro", "at": 5 });
    let added = json!({ "act": "added", "did": b.id(), "at": 10 });
    let mut w = bee_world(&[level.clone(), added.clone()], &b);
    w.run();
    let got = owner_public_acts(&w);
    let k = crate::acts::key("lapsed", &b.id(), "a1");
    assert_eq!(got.get(&k).and_then(|a| a["act"].as_str()), Some("lapsed"), "B lapsed, keyed by B and its listing: {got:?} {:?}", w.said());
    assert_eq!(got.get(&k).and_then(|a| a["did"].as_str()), Some(b.id().as_str()));
    assert_eq!(got.len(), 1, "one act (a level group is not public: nothing else published)");
    for _ in 0..3 {
        w.run();
    }
    assert_eq!(owner_public_acts(&w).len(), 1, "lapsed once");
    let ops = owner_ops(&w);
    let (n, _) = merged(&w.owner, &ops).current_now().expect("a single head");
    assert!(!merged(&b, &ops).generations().iter().any(|(x, _)| *x == n), "B out of the tree: {:?}", w.said());

    // CONTROLS.
    let mut c = bee_world(&[level.clone(), added.clone()], &b);
    with_flag(&crate::acts::NO_LAPSE, || c.run());
    assert!(owner_public_acts(&c).is_empty(), "control (`NO_LAPSE`): B stays");
    let rich = person(0x73);
    let mut c = bee_world(&[level, json!({ "act": "added", "did": rich.id(), "at": 10 })], &rich);
    // (Its card with a running contribution of 1000 over 30 days, made today: VIP, past PRO.)
    let key = SigningKey::from_bytes(&rich.data);
    let mut o = data::Open::new(TAIL, &key.verifying_key().to_bytes(), "card");
    o.public = true;
    assert!(o.absorb(&c.net.st[&o.id_bytes()]));
    let (seq, h) = o.prepare(vec![tail::Op::Set { key: b"contrib".to_vec(), value: json!([{ "at": NOW, "amount": 1000, "days": 30 }]).to_string().into_bytes() }]).unwrap();
    let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
    o.commit(key.sign(&p.signed_message(false, seq, &h)).to_bytes()).unwrap();
    c.net.seed_tail(&o);
    c.run();
    assert!(owner_public_acts(&c).is_empty(), "control: a card reaching the level — nobody lapsed: {:?}", c.said());
}

/// EVERY ELIGIBLE NODE AT ONCE, ONE ACT (owner rule: no rank or turn; outputs converge): the owner's node and member C's,
/// deciding on the same picture, write the SAME row key for B's lapse — merged, one act; the replay of both counts one.
/// MUTANT `DRAWN_KEYS` (a page's `newId`): two keys — two rows.
#[test]
fn g2c4a_two_members_nodes_lapsing_one_member_write_one_act() {
    use craftworks_gov::{Gov, Row};
    let (o, b, c) = ("did:key:owner".to_string(), "did:key:b".to_string(), "did:key:c".to_string());
    let rows = vec![
        Row { id: "a0".into(), value: json!({ "act": "policy", "path": "", "action": "join", "who": "level:pro", "at": 5 }).to_string(), writer: Some("w0".into()) },
        Row { id: "a1".into(), value: json!({ "act": "added", "did": b, "at": 10 }).to_string(), writer: Some("w0".into()) },
        Row { id: "a2".into(), value: json!({ "act": "added", "did": c, "at": 11 }).to_string(), writer: Some("w0".into()) },
    ];
    let writers: BTreeMap<String, String> = [("w0", &o), ("w1", &b), ("w2", &c)].into_iter().map(|(w, d)| (w.to_string(), d.clone())).collect();
    let gov = Gov::replay(&rows, &writers, Some(&o), NOW as f64);
    let rich = Some(json!([{ "at": NOW, "amount": 1000, "days": 30 }]).to_string().into_bytes());
    let contrib = vec![(b.clone(), None), (c.clone(), rich)];
    let none = Vec::new();
    let decide = |me: &str| crate::acts::lapsed(&crate::acts::Inputs { gov: &gov, me, sealed: &none, public: &none, writers: &[], contrib: &contrib, now_ms: NOW });
    let (by_owner, by_c) = (decide(&o), decide(&c));
    assert_eq!(by_owner.len(), 1, "B lapsed (C reaches the level)");
    assert_eq!(by_owner.iter().map(|x| &x.0).collect::<Vec<_>>(), by_c.iter().map(|x| &x.0).collect::<Vec<_>>(), "one key from either node");
    let replay = |acts: &[(Vec<u8>, Option<Vec<u8>>, &str)]| {
        let mut all = rows.clone();
        let mut seen = std::collections::BTreeSet::new();
        for (k, v, w) in acts {
            if seen.insert(k.clone()) {
                all.push(Row { id: String::from_utf8(k.clone()).unwrap(), value: String::from_utf8(v.clone().unwrap()).unwrap(), writer: Some(w.to_string()) });
            }
        }
        Gov::replay(&all, &writers, Some(&o), NOW as f64)
    };
    let both = [(by_owner[0].0.clone(), by_owner[0].1.clone(), "w0"), (by_c[0].0.clone(), by_c[0].1.clone(), "w2")];
    let g = replay(&both);
    assert!(!g.roster.contains(&b) && g.counted.iter().filter(|a| a["act"] == "lapsed").count() == 1, "one lapse counts, B out");
    // MUTANT: drawn keys — two rows.
    crate::acts::DRAWN_KEYS.with(|x| x.set(0x1234));
    let k1 = decide(&o);
    crate::acts::DRAWN_KEYS.with(|x| x.set(0x9876));
    let k2 = decide(&c);
    crate::acts::DRAWN_KEYS.with(|x| x.set(0));
    assert_ne!(k1[0].0, k2[0].0, "mutant (`DRAWN_KEYS`): two nodes, two rows");
}

/// A LEVEL RUNNING OUT BY TIME ALONE IS JUDGED AGAIN (G2c 4a — the page's `lapse` ran on every pass of an open page; a
/// node's round runs on a changed input, and a contribution's last day passing changes none): B's only contribution
/// ends TODAY — the space is judged again soon (`acts::lapse_ends_today` → `upkeep::stand`); TOMORROW B's card no longer
/// reaches the level and B lapses. CONTROLS: a contribution ending tomorrow — not yet; one ending today in a group that is
/// not a level group — nothing.
#[test]
fn g2c4a_a_level_running_out_by_time_alone_is_judged_again() {
    use craftworks_gov::{Gov, Row};
    let (o, b) = ("did:key:owner".to_string(), "did:key:b".to_string());
    let rows = |who: &str| {
        vec![
            Row { id: "a0".into(), value: json!({ "act": "policy", "path": "", "action": "join", "who": who, "at": 5 }).to_string(), writer: Some("w0".into()) },
            Row { id: "a1".into(), value: json!({ "act": "added", "did": b, "at": 10 }).to_string(), writer: Some("w0".into()) },
        ]
    };
    let writers: BTreeMap<String, String> = [("w0", &o), ("w1", &b)].into_iter().map(|(w, d)| (w.to_string(), d.clone())).collect();
    const DAY: u64 = 86_400_000;
    let today = NOW / DAY * DAY;
    // (1000 over 30 days from 29 days ago: its last day is today.)
    let ending = |days_ago: u64| vec![(b.clone(), Some(json!([{ "at": today - days_ago * DAY, "amount": 1000, "days": 30 }]).to_string().into_bytes()))];
    let none = Vec::new();
    let at = |who: &str, contrib: &[(String, Option<Vec<u8>>)], now: u64| {
        let gov = Gov::replay(&rows(who), &writers, Some(&o), now as f64);
        let i = crate::acts::Inputs { gov: &gov, me: &o, sealed: &none, public: &none, writers: &[], contrib, now_ms: now };
        (crate::acts::lapse_ends_today(&i), crate::acts::lapsed(&i).len())
    };
    assert_eq!(at("level:pro", &ending(29), NOW), (true, 0), "ends today: judged again, not lapsed yet");
    assert_eq!(at("level:pro", &ending(29), NOW + DAY), (false, 1), "tomorrow: lapsed");
    assert_eq!(at("level:pro", &ending(28), NOW), (false, 0), "control: ends tomorrow — not yet");
    assert_eq!(at("anyone", &ending(29), NOW), (false, 0), "control: not a level group — nothing");
}
