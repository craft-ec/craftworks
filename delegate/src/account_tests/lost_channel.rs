//! THE ACCOUNT's KEY CHANNEL LOST (27 Dec 2026): gone from the network with no copy, written again by a device whose tree is whole.

use super::*;

fn channel_id(w: &World) -> [u8; 32] {
    let data_pub = SigningKey::from_bytes(&w.data).verifying_key().to_bytes();
    data::Open::new(TAIL, &data_pub, &account_round::channel_name(&w.did)).id_bytes()
}
fn channel_seq(w: &World) -> Option<u64> {
    let id = channel_id(w);
    w.net.st.get(&id).and_then(|st| data::tail_state_seq(&w.net.params[&id], st))
}
/// The devices A's KEPT tree places (none: this device not placed).
fn kept_members(w: &World) -> usize {
    let seed = identity::upkeep_device_seed(&w.h, &w.member).unwrap();
    let (mut g, saved) = account_round::saved_tree(&w.h, &w.member, &w.did, &seed);
    if saved && g.placed() { g.members().len() } else { 0 }
}
/// `n` wake-ups, the round run at each one that begins it: the wake-ups (from 1) at which the channel was written.
fn wakeups(w: &mut World, n: u64) -> Vec<u64> {
    let ch = channel_id(w);
    let mut wrote = Vec::new();
    for i in 1..=n {
        next_wakeup(w);
        if account_round::woke(&mut w.h).is_empty() {
            continue;
        }
        w.h.set_secret(&[account_round::ROUND, &w.member[..]].concat(), &[]);
        let sent = run(w);
        w.h.set_secret(&[account_round::ROUND, &w.member[..]].concat(), &[]);
        if sent.iter().any(|x| matches!(x, Io::Update { id, .. } if *id == ch) || matches!(x, Io::Put { code: crate::upkeep::Code::Tail, params, .. } if *params == w.net.params[&ch])) {
            wrote.push(i);
        }
    }
    wrote
}
/// What a login with the words needs of the channel: every generation A holds, its escrow opening to it.
fn words_open_every_generation(w: &World) -> bool {
    let rows = channel_rows(w);
    let held = identity::account_generations(&w.h, &w.member);
    !held.is_empty() && held.iter().all(|(n, k)| rows.get(&format!("g/{n}")).and_then(|v| identity::unhex(v)).and_then(|b| craftworks_account::escrow_open(&[0x77u8; 16], &b)) == Some(*k))
}
/// A's node with both devices placed, its channel in step.
fn placed_world() -> World {
    let mut w = world(true);
    for _ in 0..3 {
        run(&mut w);
    }
    assert_eq!(kept_members(&w), 2, "control: both devices placed");
    assert!(words_open_every_generation(&w), "control: every generation escrowed");
    w
}

/// AN EMPTIED CHANNEL NEVER TAKES THE KEPT TREE: read at a later step with no operation, it names neither the root's
/// maker nor B's leaf. The tree A keeps stays, and the channel gets its operations and escrows back in that round.
/// CONTROL (a4107765: `NO_VOUCH` and `NO_FEWER`): the kept tree replaced by one that places nobody. `NO_VOUCH` alone:
/// `fewer_by_loss` still keeps the tree, nothing decided.
#[test]
fn an_emptied_channel_never_takes_the_kept_tree() {
    let mut w = placed_world();
    let ops = |w: &World| channel_rows(w).into_iter().filter(|(k, _)| k.starts_with("o/")).collect::<Vec<_>>();
    let (before, mark) = (ops(&w), identity::account_writing_epoch(&w.h, &w.member));
    channel_with_no_operation(&mut w);
    run(&mut w);
    assert_eq!(kept_members(&w), 2, "the kept tree stays");
    assert_eq!(ops(&w), before, "every operation on the channel again, and none made");
    assert!(words_open_every_generation(&w), "every escrow too");
    run(&mut w);
    assert_eq!(identity::account_writing_epoch(&w.h, &w.member), mark, "the writing mark as it was");
    assert!(wakeups(&mut w, 5).is_empty(), "in step after: nothing more written");

    let mut c = placed_world();
    channel_with_no_operation(&mut c);
    with_switch(&account_round::NO_VOUCH, || {
        run(&mut c);
        run(&mut c);
        assert_eq!(kept_members(&c), 2, "the check from the channel alone: the bigger tree still kept");
        assert!(ops(&c).is_empty(), "…and nothing decided on it");
        with_switch(&account_round::NO_FEWER, || run(&mut c));
    });
    assert_eq!(kept_members(&c), 0, "control: the kept tree lost");
}

/// A LOST CHANNEL IS WRITTEN AGAIN by a device that keeps the account's tree: not before `LOST_FOR` wake-ups (a copy may
/// still put it back), then whole, past the last step known here. CONTROLS: put back meanwhile — nothing written;
/// `NO_WRITE_BACK` (a4107765) — never there again.
#[test]
fn a_lost_channel_is_written_again_from_the_kept_tree() {
    let mut w = placed_world();
    let ch = channel_id(&w);
    let (rows, seq, mark) = (channel_rows(&w), channel_seq(&w).unwrap(), identity::account_writing_epoch(&w.h, &w.member));
    let was = w.net.st.remove(&ch).unwrap();
    run(&mut w);
    assert!(wakeups(&mut w, account_round::LOST_FOR - 1).is_empty(), "not before the copies had their turn");
    let wrote = wakeups(&mut w, 10);
    assert_eq!(wrote.len(), 1, "written once: {wrote:?}");
    assert!(channel_seq(&w).unwrap() > seq, "past the last step known here");
    let now = channel_rows(&w);
    for k in rows.keys().filter(|k| !k.starts_with("d/")) {
        assert!(now.contains_key(k), "{k} on the channel again");
    }
    assert!(now.contains_key(&format!("d/{}", hex(&w.a.id.0.to_bytes()))), "this device's own leaf");
    assert!(words_open_every_generation(&w), "a login with the words opens every generation");
    assert_eq!((kept_members(&w), identity::account_writing_epoch(&w.h, &w.member)), (2, mark), "the tree and the mark as they were");
    assert!(wakeups(&mut w, 80).is_empty(), "there again: nothing more");

    let mut c = placed_world();
    c.net.st.remove(&ch);
    run(&mut c);
    assert!(wakeups(&mut c, 30).is_empty());
    c.net.st.insert(ch, was.clone());
    assert!(wakeups(&mut c, 90).is_empty(), "control: its copy put back meanwhile — nothing written");

    let mut c = placed_world();
    c.net.st.remove(&ch);
    with_switch(&account_round::NO_WRITE_BACK, || {
        run(&mut c);
        assert!(wakeups(&mut c, 90).is_empty());
    });
    assert!(!c.net.st.contains_key(&ch), "control (a4107765): never there again");
}

/// …and a channel whose TREE's BLOCKS are gone: its tail reads, the rest does not. What the tail holds is kept.
#[test]
fn a_channel_with_a_lost_block_is_written_again() {
    let mut w = placed_world();
    let seed = identity::upkeep_device_seed(&w.h, &w.member).unwrap();
    let (mut g, _) = account_round::saved_tree(&w.h, &w.member, &w.did, &seed);
    for i in 0..36u8 {
        g.rotate_seeded([i; 32]).expect("a key change");
    }
    account_round::keep_tree(&mut w.h, &w.member, &g);
    for _ in 0..10 {
        run(&mut w);
        next_wakeup(&mut w);
    }
    let ch = channel_id(&w);
    let st = w.net.st[&ch].clone();
    assert!(data::tail_state_root(&w.net.params[&ch], &st).is_some(), "control: flushed into a tree");
    // (A row of a kind this device can't make again — a new data seed sealed for another device — in the tail alone.)
    put_row(&mut w, "k/9/9".into(), "sealed".into());
    let rows = channel_rows(&w);
    // (Every contract but those the round reads by name: the tree's blocks and the copies.)
    let keep = [ch, id(IDLOG, &w.did), devices_id(&w), {
        let mut o = data::Open::new(TAIL, &SigningKey::from_bytes(&w.data).verifying_key().to_bytes(), "card");
        o.public = true;
        o.id_bytes()
    }];
    w.net.st.retain(|k, _| keep.contains(k));
    // (The node's own copies of those blocks let go too, as a node that dropped them.)
    let held: Vec<Vec<u8>> = w.h.0.keys().filter(|k| k.starts_with(b"door/")).cloned().collect();
    for k in held {
        w.h.set_secret(&k, &[]);
    }
    let seq = channel_seq(&w).unwrap();
    run(&mut w);
    assert!(wakeups(&mut w, account_round::LOST_FOR - 1).is_empty(), "not before its wait");
    let wrote = wakeups(&mut w, 40);
    assert!(!wrote.is_empty() && channel_seq(&w).unwrap() > seq, "written again");
    let now = channel_rows(&w);
    let missing: Vec<&String> = rows.keys().filter(|k| !k.starts_with("d/") && !now.contains_key(*k)).collect();
    assert!(missing.is_empty(), "every operation and escrow again, in as many steps as it takes ({wrote:?}): {missing:?}");
    assert!(words_open_every_generation(&w));
}

/// A NEW LOGIN BUILD keeps no tree of the build before (`HandoverKeys`: the generations alone): the channel lost before
/// the update is written again all the same — the tree made anew, every generation held escrowed to the words, B back in
/// it once its leaf is there. CONTROL: the generations not held either — nothing to write from.
#[test]
fn a_channel_lost_before_an_update_is_written_again_without_the_kept_tree() {
    let updated = |w: &mut World| {
        let ours: Vec<Vec<u8>> = w.h.0.keys().filter(|k| [&b"identity_account_tree/"[..], b"identity_picture/", b"door/", b"write/", b"versioned/", b"identity_guard/"].iter().any(|p| k.starts_with(p))).cloned().collect();
        for k in ours {
            w.h.0.remove(&k);
        }
    };
    let mut w = placed_world();
    let ch = channel_id(&w);
    let held = identity::account_generations(&w.h, &w.member);
    w.net.st.remove(&ch);
    updated(&mut w);
    run(&mut w);
    assert!(wakeups(&mut w, account_round::LOST_FOR - 1).is_empty(), "not before the copies had their turn");
    let wrote = wakeups(&mut w, 10);
    assert!(!wrote.is_empty() && channel_seq(&w).unwrap() > 1 << 20, "written, above any step it had: {wrote:?}");
    assert_eq!(kept_members(&w), 1, "a tree again, this device in it");
    let rows = channel_rows(&w);
    assert!(held.iter().all(|(n, _)| rows.contains_key(&format!("g/{n}"))), "every generation from before");
    assert!(words_open_every_generation(&w));
    // B's node writes its leaf at its next round: A's adds it.
    let (b, (l, s)) = (hex(&w.b.id.0.to_bytes()), w.b.signed_leaf());
    put_row(&mut w, format!("d/{b}"), serde_json::json!({ "leaf": hex(&l), "sig": hex(&s) }).to_string());
    run(&mut w);
    assert_eq!(kept_members(&w), 2, "both devices again");
    assert!(wakeups(&mut w, 80).is_empty(), "in step after");
}

/// A CHANNEL BEGUN AGAIN BY ANOTHER DEVICE (a words login where it was gone: its node made a tree with no earlier
/// generation): this device enters it and escrows every generation it holds, so the next words login opens them.
#[test]
fn a_device_entering_a_channel_begun_again_escrows_every_generation_it_holds() {
    let mut w = placed_world();
    let held = identity::account_generations(&w.h, &w.member);
    let ours: Vec<Vec<u8>> = w.h.0.keys().filter(|k| k.starts_with(b"identity_account_tree/") || k.starts_with(b"identity_picture/")).cloned().collect();
    for k in ours {
        w.h.0.remove(&k);
    }
    let (_, root) = Group::create(&w.did, w.b.clone()).unwrap();
    let ch = channel_id(&w);
    w.net.st.remove(&ch);
    let (l, s) = w.b.signed_leaf();
    let b = hex(&w.b.id.0.to_bytes());
    put_row(&mut w, format!("o/{}", craftworks_rules::members::keyop_key(&root)), hex(&root));
    put_row(&mut w, format!("d/{b}"), serde_json::json!({ "leaf": hex(&l), "sig": hex(&s) }).to_string());
    for _ in 0..4 {
        run(&mut w);
        next_wakeup(&mut w);
    }
    assert_eq!(kept_members(&w), 2, "entered B's tree");
    let rows = channel_rows(&w);
    assert!(held.iter().all(|(n, _)| rows.contains_key(&format!("g/{n}"))) && words_open_every_generation(&w), "every generation held, escrowed");
}
/// A NEW DEVICE (a words login: no generation held) NEVER MAKES THE CHANNEL ANEW while another of the account's devices
/// may still write it: it waits, twice as long as they do. Put back meanwhile: it enters. CONTROLS: the account's only
/// device (a registration) makes it at once; `NO_FIRST_WAIT` (a4107765) — made at once, with none of the account's keys.
#[test]
fn a_new_device_waits_for_a_lost_channel_before_it_makes_one() {
    let fresh = |both: bool| {
        let mut w = world(both);
        let ch = channel_id(&w);
        let was = w.net.st.remove(&ch).unwrap();
        (w, ch, was)
    };
    let (mut w, ch, was) = fresh(true);
    run(&mut w);
    assert!(wakeups(&mut w, 2 * account_round::LOST_FOR - 1).is_empty() && !w.net.st.contains_key(&ch), "waits for a device that holds the keys");
    assert!(!wakeups(&mut w, 10).is_empty() && channel_seq(&w).unwrap() > 1 << 20, "none came: made");
    let (mut w2, ..) = fresh(true);
    run(&mut w2);
    assert!(wakeups(&mut w2, 70).is_empty());
    w2.net.st.insert(ch, was);
    wakeups(&mut w2, 9);
    assert_eq!(kept_members(&w2), 2, "written meanwhile: its tree, both devices");
    let (mut c, ..) = fresh(false);
    run(&mut c);
    assert!(c.net.st.contains_key(&ch), "control: the only device makes it at once");
    let (mut c, ..) = fresh(true);
    with_switch(&account_round::NO_FIRST_WAIT, || run(&mut c));
    assert!(c.net.st.contains_key(&ch), "control (a4107765): made at once");
}
/// A WORDS LOGIN WHILE THE CHANNEL IS LOST gets the account's earlier generations once it is back, with no words given
/// again: the seed handed over with no escrow (`AccountEscrowsOpen`) opens them in this device's own round, and is let go
/// `ESCROWS_FOR` wake-ups later. CONTROL: no seed handed (a4107765's page) — the generation is never held.
#[test]
fn a_login_while_the_channel_is_lost_gets_the_earlier_generations_once_it_is_back() {
    let go = |handed: bool| {
        let mut w = world(true);
        let ch = channel_id(&w);
        let was = w.net.st.remove(&ch).unwrap();
        let enc = craftworks_account::enc_seed_at(&[0x77; 16], 0).unwrap();
        if handed {
            assert_eq!(identity::serve(&mut w.h, Request::AccountEscrowsOpen { enc, escrows: vec![] }, [9; 32]), identity::Answer::EscrowsHeld { n: 0 });
        }
        run(&mut w);
        wakeups(&mut w, 20);
        assert_eq!(identity::upkeep_escrows_waiting(&w.h, &w.member), handed, "kept while the channel is lost");
        w.net.st.insert(ch, was);
        // (A generation made and left behind before this device's leaf was placed: its own tree never reaches it.)
        let earlier = identity::FIRST_GENERATION + 5;
        let public = craftworks_idlog_contract::read(&w.did, &w.net.st[&id(IDLOG, &w.did)]).unwrap().head().enc;
        put_row(&mut w, format!("g/{earlier}"), hex(&craftworks_account::escrow_seal(&public, &[0x5A; 32], [4; 32])));
        wakeups(&mut w, 9);
        let held = identity::account_epoch_secret(&w.h, &w.member, earlier);
        wakeups(&mut w, identity::ESCROWS_FOR + 1);
        assert!(!identity::upkeep_escrows_waiting(&w.h, &w.member), "the seed let go");
        assert!(wakeups(&mut w, 20).is_empty(), "nothing more");
        held
    };
    assert_eq!(go(true), Some([0x5A; 32]), "opened from its escrow");
    assert_eq!(go(false), None, "control: no seed handed");
}
/// A LOSS THIS NODE's COPIES HIDE is found and mended (0.2.160, 28 Dec 2026): a round reads its channel whole from the
/// copies the door keeps, no node holding it any more. Its blocks are PUT again as kept; its tail is asked of the
/// network and, not there, put back as it was — the same step, rows only another device could write included. At most
/// every `CHECK_EVERY` wake-ups, begun with no change to begin it. CONTROLS: what the node holds is never PUT again; a
/// tail the network still has stands; `NO_MEND` (55e8a8a7) — nothing.
#[test]
fn a_channel_only_this_device_s_copies_still_hold_is_put_back_as_it_was() {
    let mut w = placed_world();
    let ch = channel_id(&w);
    let seed = identity::upkeep_device_seed(&w.h, &w.member).unwrap();
    let (mut g, _) = account_round::saved_tree(&w.h, &w.member, &w.did, &seed);
    (0..36u8).for_each(|i| drop(g.rotate_seeded([i; 32]).unwrap()));
    account_round::keep_tree(&mut w.h, &w.member, &g);
    let writes = |sent: &[Io]| sent.iter().any(|x| !matches!(x, Io::Get { .. }));
    for _ in 0..30 {
        next_wakeup(&mut w);
        if !writes(&run(&mut w)) {
            break;
        }
    }
    put_row(&mut w, "k/9/9".into(), "sealed".into());
    assert!(!writes(&run(&mut w)), "control: in step");
    let (rows, state) = (channel_rows(&w), w.net.st[&ch].clone());
    // The round driven, its copies answered (`w.net`) — the tail, once let go, by the network (`there`).
    let go = |w: &mut World, there: Option<Vec<u8>>| -> Vec<Io> {
        let (mut sent, mut asked) = (Vec::new(), 0);
        for _ in 0..3 {
            next_wakeup(w);
            let mut todo = account_round::woke(&mut w.h);
            while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
                let reply = match &io {
                    Io::Get { id, .. } if *id == ch => {
                        asked += 1;
                        super::upkeep::Reply::Got { id: ch, state: if asked == 1 { Some(state.clone()) } else { there.clone().or_else(|| sent.iter().any(|x| matches!(x, Io::Put { params, .. } if *params == w.net.params[&ch])).then(|| state.clone())) } }
                    }
                    _ => w.net.answer(&io),
                };
                sent.push(io);
                todo.extend(account_round::replied(&mut w.h, &reply));
            }
        }
        sent
    };
    let puts = |sent: &[Io]| {
        let tail = sent.iter().filter(|x| matches!(x, Io::Put { code: crate::upkeep::Code::Tail, state: s, .. } if *s == state)).count();
        let blocks: std::collections::BTreeSet<[u8; 32]> = sent.iter().filter_map(|x| if let Io::Put { code: crate::upkeep::Code::Sealed, params, .. } = x { Some(id(SEALED, params)) } else { None }).collect();
        (tail, blocks, sent.iter().filter(|x| matches!(x, Io::Update { .. })).count())
    };
    let hold = |st: Option<std::collections::HashMap<[u8; 32], Vec<u8>>>| crate::testhost::NODE.with(|n| *n.borrow_mut() = st);
    let all: std::collections::HashMap<[u8; 32], Vec<u8>> = w.net.st.iter().map(|(k, v)| (*k, v.clone())).collect();
    let later = |w: &mut World| while !(identity::upkeep_wakeups(&w.h) + 1).is_multiple_of(account_round::CHECK_EVERY) {
        next_wakeup(w);
    };

    // CONTROL: this node holds it all.
    hold(Some(all.clone()));
    later(&mut w);
    assert_eq!(puts(&go(&mut w, Some(state.clone()))), (0, Default::default(), 0), "control: held here, nothing sent");
    // One look at a time.
    hold(Some(Default::default()));
    assert!(go(&mut w, Some(state.clone())).is_empty(), "not looked at again before its time");
    // CONTROL: nothing held, the check off.
    later(&mut w);
    assert_eq!(with_switch(&account_round::NO_MEND, || puts(&go(&mut w, None))), (0, Default::default(), 0), "control (55e8a8a7): never found");
    // THE LOSS: every block, and the tail nowhere.
    later(&mut w); // (the control took this look)
    let (tail, blocks, updates) = puts(&go(&mut w, None));
    assert!(!blocks.is_empty() && blocks.iter().all(|b| all.contains_key(b)), "its tree's blocks as they were");
    assert_eq!((tail, updates), (1, 0), "the tail put back once, the same step, nothing else written");
    assert_eq!(channel_rows(&w), rows);
    // CONTROL: the network still has the tail.
    later(&mut w);
    assert_eq!(puts(&go(&mut w, Some(state.clone()))).0, 0, "control: there, it stands");
    hold(None);
}
/// One row written to the channel as another device's node would: the next step of what the network holds.
fn put_row(w: &mut World, k: String, v: String) {
    let key = SigningKey::from_bytes(&w.data);
    let name = account_round::channel_name(&w.did);
    let mut o = data::Open::new(TAIL, &key.verifying_key().to_bytes(), &name);
    o.set_table_key(identity::table_key(&w.data, &name, 0));
    if let Some(st) = w.net.st.get(&o.id_bytes()) {
        o.absorb(st);
    }
    let (seq, hh) = o.prepare_rows(&[(k.into_bytes(), v.into_bytes())]).unwrap();
    let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
    o.commit(key.sign(&p.signed_message(false, seq, &hh)).to_bytes()).unwrap();
    w.net.params.insert(o.id_bytes(), o.params.clone());
    w.net.st.insert(o.id_bytes(), o.state());
}

/// …and a channel put back at a step BELOW one read here (an old copy): ignored for good before, every picture short.
/// After its wait it is written past that step, its own rows kept.
#[test]
fn a_channel_put_back_below_a_step_read_here_is_written_past_it() {
    let mut w = world(true);
    let ch = channel_id(&w);
    let old = w.net.st[&ch].clone();
    for _ in 0..3 {
        run(&mut w);
    }
    let (rows, seq) = (channel_rows(&w), channel_seq(&w).unwrap());
    w.net.st.insert(ch, old);
    run(&mut w);
    assert!(wakeups(&mut w, account_round::LOST_FOR - 1).is_empty(), "a late read is waited out");
    assert_eq!(wakeups(&mut w, 20).len(), 1, "written once");
    assert!(channel_seq(&w).unwrap() > seq);
    let now = channel_rows(&w);
    assert!(rows.keys().all(|k| now.contains_key(k)), "every row again, B's leaf from the old copy too");
}

/// A device PUT OUT of the account never writes its channel again, though it keeps a tree that places it.
#[test]
fn a_device_put_out_never_writes_a_lost_channel_again() {
    let mut w = placed_world();
    let entropy = [0x77u8; 16];
    let owner = craftworks_account::owner_seed(&entropy).unwrap();
    let lid = id(IDLOG, &w.did);
    let log = craftworks_idlog_contract::read(&w.did, &w.net.st[&lid]).unwrap();
    let rotated = craftworks_account::rotate_data(&log, &entropy, &w.data).unwrap();
    w.net.st.insert(lid, rotated.encode());
    let before = vec![identity::credential(&w.did, &w.member, &w.a.id.0.to_bytes(), &owner), identity::credential(&w.did, &[0xB1; 32], &w.b.id.0.to_bytes(), &owner)];
    let mut creds = craftworks_account::reissue(&w.did, &rotated, &entropy, &before[1..]).unwrap();
    creds.extend(before);
    let dev = devices_id(&w);
    w.net.st.insert(dev, craftworks_devices_contract::encode(&creds));
    let ch = channel_id(&w);
    w.net.st.remove(&ch);
    run(&mut w);
    assert!(wakeups(&mut w, 90).is_empty());
    assert!(!w.net.st.contains_key(&ch));
}
