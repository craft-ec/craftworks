//! GROUPS kept to their space by the node: shares, audiences, circles.

use super::*;

// ---- G2c 4a: GROUPS KEPT TO THEIR SPACE BY THE NODE (`acts::kept`; share.js `keepAll`, conversation.js `keepReaders`
// before) ----

const PARENT: [u8; 32] = [0x5e; 32];
/// The world's space made a GROUP of `PARENT` (its mandate's `group`), the parent's view as its round keeps it.
fn as_group(mut w: World, group: &str, view: Option<crate::acts::GroupView>) -> World {
    let (me, mut spaces) = identity::upkeep_mandate(&w.h, &w.member).unwrap();
    spaces[0].group = Some(group.to_string());
    identity::upkeep_set_mandate(&mut w.h, &w.member, &me, &spaces);
    if let Some(v) = view {
        crate::upkeep::keys_round::set_group_view(&mut w.h, &w.member, &PARENT, &v);
    }
    w
}
pub(crate) fn view(roster: &[&str]) -> crate::acts::GroupView {
    crate::acts::GroupView { roster: roster.iter().map(|d| d.to_string()).collect(), ..Default::default() }
}

/// A SHARE KEPT TO ITS SPACE BY ITS OWNER's NODE (share.js `keepAll` every 10 minutes of an open page, before): a share of
/// a space's item (`item:<space>/<id>`), B on it, the space's list (as its round last read it whole) no longer naming B:
/// the share's owner's node writes `remove` B — keyed by B and the act that listed B — and B is out of the share's tree.
/// The next rounds: nothing more. CONTROLS: `NO_GROUP_KEEP` — B stays; the space naming B — nothing; the space sharing
/// with anyone (`share/with`) — nothing; no view of the space read yet — nothing (never a share emptied on no picture).
#[test]
fn g2c4a_a_share_is_kept_to_its_space_by_its_owners_node() {
    let b = person(0x74);
    let added = json!({ "act": "added", "did": b.id(), "at": 10 });
    let key = format!("item:{}/x1", hex(&PARENT));
    let w = bee_world(&[added.clone()], &b);
    let me = w.owner.id();
    let mut w = as_group(w, &key, Some(view(&[&me])));
    w.run();
    let got = owner_public_acts(&w);
    let k = crate::acts::key("remove", &b.id(), "a0");
    assert_eq!(got.get(&k).and_then(|a| a["act"].as_str()), Some("remove"), "B taken off, keyed by B and its listing: {got:?} {:?}", w.said());
    assert_eq!(got.get(&k).and_then(|a| a["did"].as_str()), Some(b.id().as_str()));
    for _ in 0..3 {
        w.run();
    }
    assert_eq!(owner_public_acts(&w).len(), 1, "removed once");
    let ops = owner_ops(&w);
    let (n, _) = merged(&w.owner, &ops).current_now().expect("a single head");
    assert!(!merged(&b, &ops).generations().iter().any(|(x, _)| *x == n), "B out of the share's tree: {:?}", w.said());

    // CONTROLS.
    let c = |v: Option<crate::acts::GroupView>| {
        let mut c = as_group(bee_world(&[added.clone()], &b), &key, v);
        c.run();
        owner_public_acts(&c)
    };
    let mut cw = as_group(bee_world(&[added.clone()], &b), &key, Some(view(&[&me])));
    with_flag(&crate::acts::NO_GROUP_KEEP, || cw.run());
    assert!(owner_public_acts(&cw).is_empty(), "control (`NO_GROUP_KEEP`): B stays");
    assert!(c(Some(view(&[&me, &b.id()]))).is_empty(), "control: the space naming B — nothing");
    assert!(c(Some(crate::acts::GroupView { share_anyone: true, ..view(&[&me]) })).is_empty(), "control: shared with anyone — nothing");
    assert!(c(None).is_empty(), "control: no view of its space yet — nothing");
    // (…and its space's round MARKED, to keep the view: the share kept on its next round, not on a later pass.)
    let mut cw = as_group(bee_world(&[added.clone()], &b), &key, None);
    cw.run();
    assert!(crate::upkeep::marked_now(&cw.h).contains(&(cw.member, PARENT)), "no view: its space marked");
}

/// AN AUDIENCE KEPT TO ITS SPACE BY ITS MAKER's NODE (conversation.js `keepReaders` every upkeep pass, before): an
/// audience (`audience:<space>/<who>`) whose space now passes B for its `who`: the maker's node writes `added` B (keyed by
/// B and the act that last put B out: none) and TELLS B (an `invited` item sealed to B's inbox key in B's inbox — the
/// same bytes from every node). CONTROLS: `NO_GROUP_KEEP` — nothing; B not passing — nothing; B passing but without an
/// inbox key read — added, not told.
#[test]
fn g2c4a_an_audience_is_kept_to_its_space_by_its_makers_node() {
    let b = person(0x75);
    let key = format!("audience:{}/role:editor", hex(&PARENT));
    let inbox = [0x42u8; 32];
    let passes = |dids: Vec<String>, told: bool| {
        let mut v = view(&[]);
        v.passes.insert("role:editor".into(), dids);
        if told {
            v.inbox.insert(b.id(), hex(&inbox));
        }
        v
    };
    let to = identity::inbox_address(&craftworks_account::did_bytes(&b.id()).unwrap());
    // (B's inbox, made by B's page: a write into a bag this node does not hold is read first — `door::hold_first`.)
    let with_inbox = |mut w: World| {
        w.net.st.insert(id(BAG, &to), craftworks_bag_contract::encode(&to, &[]));
        w
    };
    let w = with_inbox(bee_world(&[], &b));
    let me = w.owner.id();
    let mut w = as_group(w, &key, Some(passes(vec![me.clone(), b.id()], true)));
    let mut asked = w.run();
    asked.extend(release(&mut w));
    let got = owner_public_acts(&w);
    let k = crate::acts::key("added", &b.id(), "");
    assert_eq!(got.get(&k).and_then(|a| a["act"].as_str()), Some("added"), "B added: {got:?} {:?}", w.said());
    let told: Vec<&Io> = asked.iter().filter(|x| matches!(x, Io::Put { code: Code::Bag, params, .. } if params[..] == to[..])).collect();
    assert_eq!(told.len(), 1, "B told, once: {asked:?}");
    let (me2, spaces) = identity::upkeep_mandate(&w.h, &w.member).unwrap();
    let _ = me2;
    assert_eq!(Some(told[0].clone()), crate::acts::tell(&spaces[0], &b.id(), &inbox, &me), "the same bytes from any node");

    // CONTROLS.
    let run = |v: crate::acts::GroupView, flag: bool| {
        let mut c = as_group(with_inbox(bee_world(&[], &b)), &key, Some(v));
        let asked = if flag { with_flag(&crate::acts::NO_GROUP_KEEP, || [c.run(), release(&mut c)].concat()) } else { [c.run(), release(&mut c)].concat() };
        (owner_public_acts(&c), asked.iter().filter(|x| matches!(x, Io::Put { code: Code::Bag, params, .. } if params[..] == to[..])).count())
    };
    let (acts, told) = run(passes(vec![me.clone(), b.id()], true), true);
    assert!(acts.is_empty() && told == 0, "control (`NO_GROUP_KEEP`): nothing");
    let (acts, told) = run(passes(vec![me.clone()], true), false);
    assert!(acts.is_empty() && told == 0, "control: B not passing — nothing");
    let (acts, told) = run(passes(vec![me.clone(), b.id()], false), false);
    assert!(acts.contains_key(&k) && told == 0, "control: no inbox key read — added, not told");
}

/// EVERY ELIGIBLE NODE AT ONCE, ONE ACT (owner rule): an audience's MAKER and an ADMIN of it (one who may invite and
/// remove), deciding on the same view, write the SAME rows — B added, D (no longer passing) removed — and the maker's
/// grant of admin to C (the space's admin); the admin grants nothing. The view: the space's list read whole — its banned
/// never pass. MUTANT `DRAWN_KEYS`: two nodes, two rows.
#[test]
fn g2c4a_an_audiences_maker_and_admin_keep_it_with_one_act_each() {
    use craftworks_gov::{Gov, Row};
    let [o, a, b, c, d, x] = ["owner", "a", "b", "c", "d", "x"].map(|n| format!("did:key:{n}"));
    // THE SPACE: A its admin, B a member holding `editor`, C its admin, X banned (an editor before).
    let prow = |id: &str, v: serde_json::Value| Row { id: id.into(), value: v.to_string(), writer: Some("p0".into()) };
    let prows = vec![
        prow("p1", json!({ "act": "added", "did": a, "at": 1 })),
        prow("p2", json!({ "act": "grant", "did": a, "role": "admin", "at": 2 })),
        prow("p3", json!({ "act": "added", "did": b, "at": 3 })),
        prow("p4", json!({ "act": "role", "role": "editor", "name": "Editor", "perms": ["post"], "at": 4 })),
        prow("p5", json!({ "act": "assign", "did": b, "role": "editor", "at": 5 })),
        prow("p6", json!({ "act": "added", "did": c, "at": 6 })),
        prow("p7", json!({ "act": "grant", "did": c, "role": "admin", "at": 7 })),
        prow("p8", json!({ "act": "added", "did": x, "at": 8 })),
        prow("p9", json!({ "act": "ban", "did": x, "at": 9 })),
    ];
    let pw: BTreeMap<String, String> = [("p0".to_string(), o.clone())].into();
    let parent = Gov::replay(&prows, &pw, Some(&o), NOW as f64);
    let v = crate::acts::group_view(&parent, &["role:editor".into()], &[]);
    let passing = &v.passes["role:editor"];
    assert!(passing.contains(&b) && passing.contains(&a) && !passing.contains(&x), "editors and admins pass, never the banned: {v:?}");
    assert!(v.admins.contains(&a) && v.admins.contains(&c));
    // THE AUDIENCE: its maker the owner, A its admin, C and D members.
    let grow = |id: &str, v: serde_json::Value| Row { id: id.into(), value: v.to_string(), writer: Some("w0".into()) };
    let grows = vec![
        grow("g1", json!({ "act": "added", "did": a, "at": 1 })),
        grow("g2", json!({ "act": "grant", "did": a, "role": "admin", "at": 2 })),
        grow("g3", json!({ "act": "added", "did": c, "at": 3 })),
        grow("g4", json!({ "act": "added", "did": d, "at": 4 })),
    ];
    let gw: BTreeMap<String, String> = [("w0".to_string(), o.clone())].into();
    let g = Gov::replay(&grows, &gw, Some(&o), NOW as f64);
    let group = crate::acts::Group::Audience { parent: [0; 32], who: "role:editor".into() };
    let none = Vec::new();
    let decide = |me: &str| crate::acts::kept(&crate::acts::Inputs { gov: &g, me, sealed: &none, public: &none, writers: &[], contrib: &[], now_ms: NOW }, &group, &v, &[]);
    let (by_o, by_a) = (decide(&o), decide(&a));
    let keys = |k: &crate::acts::Kept| k.public.iter().map(|r| String::from_utf8(r.0.clone()).unwrap()).collect::<Vec<_>>();
    assert_eq!(keys(&by_o).len(), 2, "B added, D removed (C, an admin of the space, passes every role): {by_o:?}");
    assert_eq!(keys(&by_o), keys(&by_a), "one key per act from either node");
    assert_eq!(by_o.sealed.len(), 1, "the maker grants C admin");
    assert!(by_a.sealed.is_empty(), "an admin grants nothing");
    assert!(decide(&c).public.is_empty(), "a member of it keeps nothing");
    crate::acts::DRAWN_KEYS.with(|k| k.set(0x1234));
    let k1 = decide(&o);
    crate::acts::DRAWN_KEYS.with(|k| k.set(0x9876));
    let k2 = decide(&a);
    crate::acts::DRAWN_KEYS.with(|k| k.set(0));
    assert_ne!(keys(&k1), keys(&k2), "mutant (`DRAWN_KEYS`): two nodes, two rows");
}

/// THE SPACE's VIEW KEPT FOR ITS GROUPS BY ITS OWN ROUND (`keys_round::keep_group_view`): this account holding an
/// audience of the space (its mandate's `group` naming it), the space's round — its picture whole — keeps the view (its
/// list, who passes the audience's `who`) and MARKS the audience: its round keeps it at once. The next round, the view the
/// same: not marked again. CONTROL: no group of it held — no view.
#[test]
fn g2c4a_a_spaces_round_keeps_the_view_its_groups_are_kept_to() {
    let b = person(0x76);
    let g: [u8; 32] = [0x6a; 32];
    let added = json!({ "act": "added", "did": b.id(), "at": 10 });
    let mut w = bee_world(&[added.clone()], &b);
    let (me, mut spaces) = identity::upkeep_mandate(&w.h, &w.member).unwrap();
    let mut aud = spaces[0].clone();
    aud.space = g;
    aud.group = Some(format!("audience:{}/members", hex(&SPACE)));
    spaces.push(aud);
    identity::upkeep_set_mandate(&mut w.h, &w.member, &me, &spaces);
    w.run();
    let v = crate::upkeep::keys_round::group_view_kept(&w.h, &w.member, &SPACE).unwrap_or_else(|| panic!("the view kept: {:?}", w.said()));
    assert!(v.roster.contains(&b.id()) && v.roster.contains(&me), "{v:?}");
    assert!(v.passes["members"].contains(&b.id()), "B passes `members`: {v:?}");
    assert!(crate::upkeep::marked_now(&w.h).contains(&(w.member, g)), "the audience marked");

    // CONTROL: the list not read whole (an act it builds on not read: `Gov::missing`) — no view (a share kept to a list
    // short of an account would take them off).
    let mut c = bee_world(&[added.clone(), json!({ "act": "app", "app": "text", "on": true, "at": 11, "deps": ["not-read"] })], &b);
    identity::upkeep_set_mandate(&mut c.h, &c.member, &me, &spaces);
    c.run();
    assert!(crate::upkeep::keys_round::group_view_kept(&c.h, &c.member, &SPACE).is_none(), "control: a list not read whole — no view: {:?}", c.said());
    // CONTROL: no group of it held — no view.
    let mut c = bee_world(&[added], &b);
    c.run();
    assert!(crate::upkeep::keys_round::group_view_kept(&c.h, &c.member, &SPACE).is_none(), "control: no group — no view");
}

/// A CIRCLE KEPT TO ITS OWNER's PEOPLE (G2c 4a (5) — circles.js `sync`'s `groups.keep`, the page's before): a group key
/// `circle:<friends|followers>` is a circle (`acts::group_of`; any other name none); on the view its owner's own round
/// keeps (`circles::view`), the OWNER's node puts F on (`added`, told — F's inbox key in the view) and takes D off
/// (`remove`, keyed by the act that listed D), each keyed by what it is about; a member's node keeps nothing (a circle is
/// its owner's alone). CONTROL `NO_GROUP_KEEP`: nothing.
#[test]
fn g2c4a_a_circle_is_kept_to_its_owners_people() {
    use craftworks_gov::{Gov, Row};
    let [o, d, f] = ["owner", "d", "f"].map(|n| format!("did:key:{n}"));
    let grows = vec![Row { id: "g1".into(), value: json!({ "act": "added", "did": d, "at": 1 }).to_string(), writer: Some("w0".into()) }];
    let gw: BTreeMap<String, String> = [("w0".to_string(), o.clone())].into();
    let g = Gov::replay(&grows, &gw, Some(&o), NOW as f64);
    assert!(crate::acts::group_of("circle:enemies").is_none(), "no such circle");
    let group = crate::acts::group_of("circle:friends").expect("a circle");
    assert_eq!(group, crate::acts::Group::Circle { which: "friends".into() });
    let mut v = crate::acts::GroupView::default();
    v.passes.insert("friends".into(), vec![f.clone()]);
    v.passes.insert("followers".into(), vec![d.clone()]);
    v.inbox.insert(f.clone(), hex(&[0x42; 32]));
    let none = Vec::new();
    let decide = |me: &str| crate::acts::kept(&crate::acts::Inputs { gov: &g, me, sealed: &none, public: &none, writers: &[], contrib: &[], now_ms: NOW }, &group, &v, &[]);
    let k = decide(&o);
    let keys: Vec<String> = k.public.iter().map(|r| String::from_utf8(r.0.clone()).unwrap()).collect();
    assert_eq!(keys, vec![crate::acts::key("added", &f, ""), crate::acts::key("remove", &d, "g1")], "F on, D off: {k:?}");
    assert_eq!(k.told, vec![f.clone()], "F told");
    assert!(decide(&d).public.is_empty(), "a member's node keeps nothing");
    assert_eq!(with_flag(&crate::acts::NO_GROUP_KEEP, || decide(&o)), crate::acts::Kept::default(), "control (`NO_GROUP_KEEP`): nothing");
}

/// A CONTRACT THE NODE MAKES IS CARRIED BY ITS PAGES, AND ITS NEXT `Decide` SAYS SO (live k93 on bccc310, 12-20, fw: MID's
/// node made the space's `tables` catalog in a `Decide` — a delegate PUT freenet 0.2.146 hosts nowhere — MID's page
/// logged out 1.2 s later, nothing carried it, and NEW's page on the same node read it NOT THERE: the row MID wrote never
/// read on NEW). The owner's node writes a public space's `pub-acts` — a NEW feed, a PUT. Then: listed for its pages to
/// carry, the `Decide` answer says `carry`, and once the page carries what the identity hands it, the feed is on the
/// page's view (the network as its own node serves it: what was there before, and what a page PUT). CONTROL
/// (`write::NO_WRITE_CARRY`, bccc310): nothing listed, `carry` false, the feed never on the page's view.
#[test]
fn g2c4a_a_contract_the_node_makes_is_carried_by_its_page_at_once() {
    let b = person(0x72);
    let public = json!({ "act": "policy", "path": "", "action": "join", "who": "anyone", "at": 5 });
    let go = |off: bool| {
        let mut w = bee_world(&[public.clone()], &b);
        let had: std::collections::BTreeSet<[u8; 32]> = w.net.st.keys().copied().collect();
        if off {
            with_flag(&crate::write::NO_WRITE_CARRY, || w.run());
        } else {
            w.run();
        }
        let mut feed = data::Open::new(TAIL, &w.member, &table::table_name(&SPACE, "pub-acts"));
        feed.public = true;
        let feed = feed.id_bytes();
        assert!(w.net.st.contains_key(&feed) && !had.contains(&feed), "the node made the feed: {:?}", w.said());
        let identity::Answer::Decided { carry, .. } = identity::upkeep_decided_answer(&w.h, &w.member, Some(SPACE)) else { panic!("decided") };
        // (The page carries: each PUT as the identity hands it, said done, until none.)
        let mut page = had.clone();
        let mut done: Vec<[u8; 32]> = Vec::new();
        for _ in 0..64 {
            let identity::Answer::Carry { puts } = identity::serve(&mut w.h, Request::Carried { done: std::mem::take(&mut done) }, [9; 32]) else { panic!("carry answered") };
            if puts.is_empty() {
                break;
            }
            for c in puts {
                let code: &[u8] = match c.kind {
                    identity::CARRY_TAIL => TAIL,
                    identity::CARRY_BAG => BAG,
                    identity::CARRY_SEALED => SEALED,
                    identity::CARRY_PIECE => PIECE,
                    _ => BLOCK,
                };
                assert_eq!(id(code, &c.params), c.id, "the page's contract is the one the node put");
                page.insert(c.id);
                done.push(c.id);
            }
        }
        (carry, page.contains(&feed), identity::upkeep_carry_pending(&w.h))
    };
    let (carry, on_page, pending) = go(false);
    eprintln!("NODE-MADE FEED: Decide says carry {carry}; on the page's view after it carried: {on_page}; still pending {pending}");
    let control = go(true);
    eprintln!("NEGATIVE CONTROL (NO_WRITE_CARRY): carry {}, on the page's view {}", control.0, control.1);
    assert!(!control.0 && !control.1, "control: nothing listed, the feed never on the page's view ({control:?})");
    assert!(carry, "the Decide answer says the node holds writes to carry");
    assert!(on_page, "the node's new feed is on its page's view once carried");
    assert!(!pending, "nothing left to carry once said done");
}

/// A STEP's VERSIONED COPY THE NODE MAKES IS CARRIED BY ITS PAGES TOO (live k68-erase on a63345e, 12-21: the feed
/// 84d07c19's step 8 named by A's history, its copy 4535811c asked by B and C and never found — fy w81 "in GOT 4535811c
/// NOT FOUND", fz w43/w45 "4535811c(not there)"). A copy is a NEW contract — a Sealed PUT out of `versioned::asks`, a
/// delegate's PUT freenet 0.2.146 hosts nowhere (`door::page_carry`) — and `write::carried` listed the step's own PUT,
/// never its copy: a reader on another node behind the step stalls on a copy not there. The owner's node writes a
/// public space's `pub-acts` (a NEW feed: its seq-1 step and that step's copy). Then: every copy of a step the node
/// signed is on the page's view once the page carried what the identity handed it. CONTROL
/// (`versioned::NO_COPY_CARRY`): the copy is in the node's store and never on the page's view — the k68 shape.
#[test]
fn g2c_a_step_copy_the_node_makes_is_carried_by_its_page() {
    let b = person(0x73);
    let public = json!({ "act": "policy", "path": "", "action": "join", "who": "anyone", "at": 5 });
    let go = |off: bool| {
        let mut w = bee_world(&[public.clone()], &b);
        let had: std::collections::BTreeSet<[u8; 32]> = w.net.st.keys().copied().collect();
        if off {
            with_flag(&crate::versioned::NO_COPY_CARRY, || w.run());
        } else {
            w.run();
        }
        // (The run's pump, as `door::pump_inner`: the copies of the steps signed go out — `versioned::asks`.)
        let io = if off { with_flag(&crate::versioned::NO_COPY_CARRY, || crate::versioned::asks(&mut w.h)) } else { crate::versioned::asks(&mut w.h) };
        for x in io.iter().filter(|x| matches!(x, Io::Put { .. })) {
            w.net.answer(x);
        }
        let mut page = had.clone();
        let mut done: Vec<[u8; 32]> = Vec::new();
        for _ in 0..64 {
            let identity::Answer::Carry { puts } = identity::serve(&mut w.h, Request::Carried { done: std::mem::take(&mut done) }, [9; 32]) else { panic!("carry answered") };
            if puts.is_empty() {
                break;
            }
            for c in puts {
                page.insert(c.id);
                done.push(c.id);
            }
        }
        // (Every tail the node made here, and the copy of each of its steps up to 8 the node's store holds.)
        let made: Vec<[u8; 32]> = w.net.st.keys().filter(|k| !had.contains(*k)).copied().collect();
        let copies: Vec<[u8; 32]> = made
            .iter()
            .flat_map(|f| (1..=8u64).filter_map(move |s| crate::testnet::tail_copy_id(f, s)))
            .filter(|c| w.net.st.contains_key(c) && !had.contains(c))
            .collect();
        let carried = copies.iter().filter(|c| page.contains(*c)).count();
        (copies.len(), carried)
    };
    let (made, carried) = go(false);
    eprintln!("NODE-SIGNED STEPS' COPIES: {made} in the node's store, {carried} on its page's view after it carried");
    let control = go(true);
    eprintln!("NEGATIVE CONTROL (NO_COPY_CARRY): {} copies in the node's store, {} on the page's view", control.0, control.1);
    assert!(control.0 > 0 && control.1 == 0, "control: the node's copies never on the page's view ({control:?})");
    assert!(made > 0, "the node signed steps with copies");
    assert_eq!(carried, made, "every copy of a step the node signed is carried by its page");
}
