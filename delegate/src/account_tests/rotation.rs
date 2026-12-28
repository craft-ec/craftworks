//! The account's tables MOVED to a rotation's new key.

use super::*;

/// A table at `owner`'s address under `label` (`key`: its table key; none: public), as a page reads it: its rows, or
/// None — not there.
fn table_at(net: &Net, owner: &[u8; 32], label: &str, key: Option<[u8; 32]>) -> Option<std::collections::BTreeMap<String, String>> {
    let mut o = data::Open::new(TAIL, owner, label);
    match key {
        Some(k) => o.set_table_key(k),
        None => o.public = true,
    }
    o.absorb(net.st.get(&o.id_bytes())?);
    let rows = loop {
        match o.opened() {
            Ok(data::Step::Ready(rows)) => break rows,
            Ok(data::Step::Need(cids)) => {
                for cid in cids {
                    let bid = crate::table::block_id(&o, &cid, &contract_keys::code_hash(SEALED), &contract_keys::code_hash(BLOCK)).expect("a block's place");
                    assert!(o.absorb_block(&cid, net.st.get(&bid)?), "a block absorbed");
                }
            }
            other => panic!("{label} opens: {}", other.err().unwrap_or_else(|| "not whole".into())),
        }
    };
    Some(rows.into_iter().map(|(k, v)| (String::from_utf8(k).unwrap(), String::from_utf8(v).unwrap())).collect())
}
/// A tail as a page writes it, signed with `seed`'s key, at `label` (`key`: its table key; none: public).
fn page_table(net: &mut Net, seed: &[u8; 32], label: &str, key: Option<[u8; 32]>, rows: &[(String, String)]) {
    let k = SigningKey::from_bytes(seed);
    let mut o = data::Open::new(TAIL, &k.verifying_key().to_bytes(), label);
    match key {
        Some(t) => o.set_table_key(t),
        None => o.public = true,
    }
    let rows: Vec<(Vec<u8>, Vec<u8>)> = rows.iter().map(|(a, b)| (a.clone().into_bytes(), b.clone().into_bytes())).collect();
    let (seq, hh) = o.prepare_rows(&rows).unwrap();
    let p = craftec_register_contract::wire::Params::parse(&o.params).unwrap();
    o.commit(k.sign(&p.signed_message(false, seq, &hh)).to_bytes()).unwrap();
    net.seed_tail(&o);
}
/// One account round driven to its end, a move's PUT answers handed as `node::put` hands them (`deliver`: false — the
/// run's PUTs lost, as a run killed after its commit loses what it sent). Every PUT of the move sent.
fn run_moving(w: &mut World, deliver: bool) -> Vec<Io> {
    let mut puts = Vec::new();
    let mut todo = account_round::start(&mut w.h, w.member);
    while let Some(io) = (!todo.is_empty()).then(|| todo.remove(0)) {
        if matches!(io, Io::Put { .. }) && account_round::moving_puts(&w.h, &w.member).contains(&io) {
            puts.push(io.clone());
            if !deliver {
                continue;
            }
        }
        let reply = w.net.answer(&io);
        if let crate::upkeep::Reply::Put { id, ok } | crate::upkeep::Reply::Updated { id, ok } = &reply {
            crate::picture::written(&mut w.h, id, *ok);
        }
        if let crate::upkeep::Reply::Put { id, ok } = &reply {
            account_round::block_put(&mut w.h, id, *ok);
            account_round::move_put(&mut w.h, id, *ok);
        }
        todo.extend(account_round::replied(&mut w.h, &reply));
    }
    puts
}
/// The page carries what the node listed (asked until none) and says it done. How many.
fn page_carries(w: &mut World) -> usize {
    let mut n = 0;
    let mut done: Vec<[u8; 32]> = Vec::new();
    for _ in 0..64 {
        let identity::Answer::Carry { puts } = identity::serve(&mut w.h, Request::Carried { done: std::mem::take(&mut done) }, [9; 32]) else { panic!("carry answered") };
        if puts.is_empty() {
            break;
        }
        n += puts.len();
        done.extend(puts.iter().map(|c| c.id));
    }
    let _ = crate::door::page_carried(&mut w.h);
    n
}

/// G2c 4a UNIT 3 — THE REMOVER's NODE MOVES THE ACCOUNT's TABLES TO THE ROTATION's NEW DATA KEY (keys.js `rotateDataNow`
/// + storage.js `moveShared` before, the page's): the account's directory (sealed, its table key), its card (public; its
/// member kept as `beekem-was/<seq>`), its channel (cleaned: the new seed sealed for the devices that stay), a public
/// table the card lists (40 rows: written as a tree, its blocks first) and a write-credential table the directory names
/// — each read under the old key and written at the new address, signed with the PENDING key; the page carries every
/// write; the new key KEPT only once every write is taken and carried (never before: checked after the first round).
/// RESUMABLE: the first round's writes LOST (a run killed after its commit) — the next wake-up sends the SAME bytes again
/// (nothing signed anew) and the move ends. CONTROL (`NO_MOVE`): nothing at the new address, the key never kept.
#[test]
fn g2c4a_the_remover_s_node_moves_the_account_s_tables_to_the_rotation_s_new_key() {
    let go = |off: bool| {
        let mut w = world(true);
        run(&mut w);
        run(&mut w);
        let a = w.a.id.0.to_bytes();
        let old = SigningKey::from_bytes(&w.data).verifying_key().to_bytes();
        let names = w.data;
        let cred = "0123456789abcdef0123456789abcdef".to_string();
        let dir_rows = vec![(format!("node:{}", hex(&w.member)), "1".to_string()), (cred.clone(), "{\"at\":1}".to_string()), ("spaces".into(), "{\"at\":2,\"b\":1}".into())];
        page_table(&mut w.net, &w.data, identity::CATALOG, Some(identity::table_key(&names, identity::CATALOG, 0)), &dir_rows);
        let notes: Vec<(String, String)> = (0..40).map(|i| (format!("n{i:02}"), format!("note {i}"))).collect();
        page_table(&mut w.net, &w.data, "pub-notes", None, &notes);
        page_table(&mut w.net, &w.data, &cred, None, &[("w".into(), "a credential".into())]);
        put_card(&mut w.net, &w.did, &w.data, &[("devices", "1".into()), ("pub-notes", "{\"at\":1}".into()), ("handle", "ann".into())]);
        run(&mut w);
        // THE REMOVAL (membership.remove, identity.removeDevice): the key log rotated to a new data key, A credentialed
        // again on it, the new seed pending HERE (as `g2c3d_the_remover_s_node_takes_the_removed_device_out…`).
        let new = [0x6F; 32];
        let lid = id(IDLOG, &w.did);
        let log = craftworks_idlog_contract::read(&w.did, &w.net.st[&lid]).unwrap();
        let rotated = craftworks_account::rotate_data(&log, &[0x77; 16], &new).unwrap();
        let seq = rotated.head().seq;
        w.net.st.insert(lid, rotated.encode());
        let owner = craftworks_account::owner_seed(&[0x77; 16]).unwrap();
        let again = craftworks_account::reissue(&w.did, &rotated, &[0x77; 16], &[identity::credential(&w.did, &w.member, &a, &owner)]).expect("A credentialed again");
        let mut all = craftworks_devices_contract::decode(&w.net.st[&devices_id(&w)]).unwrap();
        all.extend(again);
        w.net.st.insert(devices_id(&w), craftworks_devices_contract::encode(&all));
        assert!(matches!(identity::serve(&mut w.h, Request::DataPending { data: new, seq }, [9; 32]), identity::Answer::DataPendingIs { pending: Some(_) }));
        let step = |w: &mut World, deliver: bool| if off { with_switch(&account_round::NO_MOVE, || run_moving(w, deliver)) } else { run_moving(w, deliver) };
        // The removal taken out on the old channel, its tree judged on the new head — THE MOVE's FIRST ROUND: its
        // writes LOST.
        let mut first = Vec::new();
        for _ in 0..4 {
            first = step(&mut w, false);
            if !first.is_empty() {
                break;
            }
        }
        let kept_early = identity::upkeep_account(&w.h, &w.member).map(|(_, d)| d) == Some(new);
        // THE NEXT WAKE-UPS: sent again, taken, carried — the new key kept.
        let mut resent = Vec::new();
        for _ in 0..6 {
            next_wakeup(&mut w);
            let sent = step(&mut w, true);
            if resent.is_empty() {
                resent = sent;
            }
            page_carries(&mut w);
        }
        let said = identity::upkeep_decided(&w.h, &w.member).into_iter().map(|d| d.why).collect::<Vec<_>>();
        let kept = identity::upkeep_account(&w.h, &w.member).map(|(_, d)| d) == Some(new);
        let newp = SigningKey::from_bytes(&new).verifying_key().to_bytes();
        let at_new = (
            table_at(&w.net, &newp, identity::CATALOG, Some(identity::table_key(&names, identity::CATALOG, 0))),
            table_at(&w.net, &newp, "card", None),
            table_at(&w.net, &newp, identity::CHANNEL, Some(identity::table_key(&names, identity::CHANNEL, 0))),
            table_at(&w.net, &newp, "pub-notes", None),
            table_at(&w.net, &newp, &cred, None),
        );
        let at_old = table_at(&w.net, &old, "pub-notes", None);
        (kept_early, kept, first, resent, at_new, at_old, dir_rows, notes, seq, said)
    };
    let (kept_early, kept, first, resent, (dir, card, ch, notes_new, cred_new), at_old, dir_rows, notes, seq, said) = go(false);
    assert!(!first.is_empty(), "the move signed and sent its writes: {said:?}");
    assert!(!kept_early, "the new key NOT kept while its writes are not taken: {said:?}");
    let states = |x: &[Io]| x.iter().map(|i| format!("{i:?}")).collect::<std::collections::BTreeSet<_>>();
    assert_eq!(states(&resent), states(&first), "resumed: the SAME writes sent again — nothing signed anew");
    assert!(kept, "every write taken and carried: the new key kept: {said:?}");
    assert_eq!(dir.expect("the directory at the new address"), dir_rows.into_iter().collect(), "the directory moved whole");
    let card = card.expect("the card at the new address");
    // (Its member kept as replaced; the account's member on the new key written by its round once the key is kept.)
    let was = card.get(&format!("beekem-was/{seq}"));
    assert!(was.is_some() && card.get("beekem") != was && card["handle"] == "ann", "the card moved, its member kept as replaced: {card:?}");
    let ch = ch.expect("the channel at the new address");
    assert!(ch.keys().any(|k| k.starts_with(&format!("k/{seq}/"))), "the new seed sealed in the moved channel: {:?}", ch.keys().collect::<Vec<_>>());
    assert_eq!(notes_new.expect("the listed public table at the new address (a tree)"), notes.into_iter().collect(), "40 rows moved whole");
    assert_eq!(cred_new.expect("the credential table at the new address")["w"], "a credential");
    assert!(at_old.is_some(), "the old address left as it was");
    let (kept_early, kept, first, _, (dir, card, ch, notes_new, cred_new), ..) = go(true);
    assert!(!kept_early && !kept && first.is_empty(), "control (`NO_MOVE`): nothing moved, the key never kept");
    assert!(dir.is_none() && card.is_none() && ch.is_none() && notes_new.is_none() && cred_new.is_none(), "control: nothing at the new address");
}

// ---- G2c 4a: A PERSON's CIRCLES, THEIR NODES' (`circles`, `rekey_round::circles_step`) — circles.js `sync`,
// `takeFollows`, `takeCreds`, `issue` before.
