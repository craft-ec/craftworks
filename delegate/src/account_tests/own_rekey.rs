//! The account's own files RE-KEYED by its nodes after a removal.

use super::*;

/// A file's pieces stored on the network under `key` (a reader's `[2, burn, piece]`); its root.
fn own_store(net: &mut Net, key: &[u8; 32], content: &[u8]) -> [u8; 32] {
    use craftworks_files as files;
    let plan = files::Plan::of(content.len() as u64);
    let mut stored = Vec::new();
    for g in 0..plan.gens {
        let (a, b) = plan.range(g);
        let mut listed = Vec::new();
        for (j, p) in files::encode(key, &plan, g, &content[a as usize..b as usize], files::EXTRA) {
            listed.push((j, p.hash()));
            net.st.insert(id(PIECE, &p.address), [&[2u8][..], &[0u8; 32], &p.state].concat());
        }
        stored.push(listed);
    }
    let (pieces, root) = files::index_hashed(key, &plan, &stored);
    for p in pieces {
        net.st.insert(id(PIECE, &p.address), [&[2u8][..], &[0u8; 32], &p.state].concat());
    }
    root
}
fn own_piece(net: &Net, address: &[u8; 32]) -> Option<Vec<u8>> {
    let st = net.st.get(&id(PIECE, address))?;
    (st.first() == Some(&2) && st.len() > 33).then(|| st[33..].to_vec())
}
/// The file read back whole by a reader holding `key` and `root`.
fn own_read(net: &Net, key: &[u8; 32], root: &[u8; 32]) -> Option<Vec<u8>> {
    use craftworks_files as files;
    let r = files::Root::open(key, root, &own_piece(net, &files::hashed_address(key, root))?).ok()?;
    let plan = r.plan;
    let mut out = Vec::new();
    for (n, leaf) in r.children.iter().enumerate() {
        let gens = files::open_leaf(key, &plan, n as u64, leaf, &own_piece(net, &files::hashed_address(key, leaf))?).ok()?;
        for (i, listed) in gens.into_iter().enumerate() {
            let g = (n * files::GENS_PER_LEAF + i) as u64;
            let mut d = files::Decoder::new(key, &plan, g, listed.clone());
            for (j, _) in &listed {
                if let Some(st) = own_piece(net, &files::fragment_address(key, g, *j)) {
                    let _ = d.add(*j, &st);
                }
            }
            out.extend(d.plain().ok()?);
        }
    }
    Some(out)
}
/// Wake-ups until the files round rests (the duty budget lets a re-key's parts out a wake-up at a time).
fn own_rest(w: &mut World) {
    for i in 0..40u64 {
        let wk = identity::upkeep_wakeups(&w.h) + 1;
        w.h.set_secret(identity::UPKEEP_WAKEUPS, &wk.to_le_bytes());
        identity::upkeep_set_clock(&mut w.h, 1_800_000_000 + 60 * (i + 1));
        let first = crate::rekey_round::woke(&mut w.h);
        own_round(w, first);
    }
}

/// THE ACCOUNT's OWN FILES ARE RE-KEYED BY ITS NODES (G2c 4a unit d — file-keys.js `pass(null)` + `files.recode`, the
/// page's before): a file ADOPTED into their own files (`n` -2, keyed under a space's salt) is copied under their own
/// first salt (written for it, not asked); then a device REMOVED — the new salt from the removal's key change — and the
/// file copied AGAIN, under it: `n` 1, its key `content_key(h, salt 1)`, whole under that key — never left under salt 0,
/// which the removed device holds. CONTROL (`OWN_NO_ROTATE`): left under salt 0.
#[test]
fn g2c4a_an_own_file_is_re_keyed_by_the_node_under_the_salt_after_a_removal() {
    let go = |off: bool| {
        let mut w = world(true);
        run(&mut w);
        own_catalog(&mut w);
        let content: Vec<u8> = (0..300_000u32).map(|i| (i.wrapping_mul(2654435761) >> 11) as u8).collect();
        let h = *blake3::hash(&content).as_bytes();
        let key0 = craftworks_files::content_key(&h, Some(&[0x77; 32]));
        let root0 = own_store(&mut w.net, &key0, &content);
        // ADOPTED (a save to Drive from a space — `files.adopt(ref, null)`): its row in their own files, then the salt
        // asked as `adopt` does.
        let v = serde_json::json!({ "key": hex(&key0), "root": hex(&root0), "b": hex(&[0u8; 32]), "h": hex(&h), "pub": false, "app": "drive", "n": -2, "at": 1 }).to_string();
        own_row(&mut w, "k/f1", &v);
        let io = crate::upkeep::decide_now(&mut w.h, w.member, None, identity::DECIDE_SALT, 1_800_000_000_000);
        own_round(&mut w, io);
        own_rest(&mut w);
        let rows = own_files(&w);
        let k: serde_json::Value = serde_json::from_str(&rows["k/f1"]).unwrap();
        let s0 = identity::unhex32(&rows["salt/0"]).expect("the first salt");
        assert_eq!((k["n"].as_i64(), k["key"].as_str()), (Some(0), Some(hex(&craftworks_files::content_key(&h, Some(&s0))).as_str())), "copied under the first salt: {:?}", identity::upkeep_decided(&w.h, &w.member).into_iter().map(|d| d.why).collect::<Vec<_>>());
        own_remove_b(&mut w);
        if off { with_switch(&crate::rekey_round::OWN_NO_ROTATE, || own_rest(&mut w)) } else { own_rest(&mut w) };
        let rows = own_files(&w);
        let k: serde_json::Value = serde_json::from_str(&rows["k/f1"]).unwrap();
        let said = identity::upkeep_decided(&w.h, &w.member).into_iter().map(|d| d.why).collect::<Vec<_>>();
        (w, rows, k, h, content, s0, said)
    };
    let (w, rows, k, h, content, s0, said) = go(false);
    let s1 = identity::unhex32(rows.get("salt/1").map(String::as_str).unwrap_or("")).unwrap_or_else(|| panic!("a salt after the removal: {said:?}"));
    let key1 = craftworks_files::content_key(&h, Some(&s1));
    assert_eq!((k["n"].as_i64(), k["key"].as_str()), (Some(1), Some(hex(&key1).as_str())), "re-keyed under the salt after the removal: {said:?}");
    let root1 = identity::unhex32(k["root"].as_str().unwrap()).unwrap();
    assert_eq!(own_read(&w.net, &key1, &root1).as_deref(), Some(content.as_slice()), "whole under its new key");
    assert_ne!(k["key"].as_str(), Some(hex(&craftworks_files::content_key(&h, Some(&s0))).as_str()), "not under salt 0 (the removed device's)");
    let (_, _, k, h, _, s0, _) = go(true);
    assert_eq!((k["n"].as_i64(), k["key"].as_str()), (Some(0), Some(hex(&craftworks_files::content_key(&h, Some(&s0))).as_str())), "control (`OWN_NO_ROTATE`): left under salt 0");
}

/// B REMOVED (as `g2c4a_the_accounts_own_salt_rotates_when_a_device_is_removed`): the data key rotated, the devices
/// reissued for A alone, the account's round run on it.
fn own_remove_b(w: &mut World) {
    let a = w.a.id.0.to_bytes();
    let new = [0x6F; 32];
    let lid = id(IDLOG, &w.did);
    let log = craftworks_idlog_contract::read(&w.did, &w.net.st[&lid]).unwrap();
    let rotated = craftworks_account::rotate_data(&log, &[0x77; 16], &new).unwrap();
    w.net.st.insert(lid, rotated.encode());
    let owner = craftworks_account::owner_seed(&[0x77; 16]).unwrap();
    let again = craftworks_account::reissue(&w.did, &rotated, &[0x77; 16], &[identity::credential(&w.did, &w.member, &a, &owner)]).unwrap();
    let mut all = craftworks_devices_contract::decode(&w.net.st[&devices_id(w)]).unwrap();
    all.extend(again);
    w.net.st.insert(devices_id(w), craftworks_devices_contract::encode(&all));
    put_card(&mut w.net, &w.did, &new, &[("devices", "1".into())]);
    own_directory(w, &new, true);
    identity::serve(&mut w.h, Request::DataPending { data: new, seq: rotated.head().seq }, [9; 32]);
    run(w);
    run(w);
}

/// A SOLE DEVICE's RE-KEYED OWN FILE IS CARRIED BY ITS PAGE, AND ITS BURN WAITS FOR IT (interim — FOUNDATION §3 "A SOLE
/// HOLDER's WRITES ARE CARRIED BY ITS PAGE"; live k87-rot 12-14: fy, the account's one device after fx's removal,
/// re-keyed its own file and its pages read the new root NotFound — freenet 0.2.146 hosts no delegate PUT). THE MODEL:
/// what the node PUT is not served to its own page (`page`: the network as it was, plus what a page put). After the
/// removal the node's re-key LISTS its new pieces for the page (`Carried` answered `Carry`: the node's bytes), the old
/// pieces NOT burned while any is listed; the page PUTs them (as a client) and says so — the file whole on the page's
/// view, and the old pieces burned only then. CONTROL (`NO_PAGE_CARRY`, 15135a2's door): nothing listed — the new file
/// never on the page's view, and the old burned at once: the file unreadable by its own pages.
#[test]
fn g2c4a_a_sole_devices_re_keyed_pieces_are_carried_by_its_page_and_burns_wait() {
    let go = |off: bool| {
        crate::door::NO_FOLLOW_MADE.with(|f| f.set(false));
        let mut w = world(true);
        run(&mut w);
        own_catalog(&mut w);
        let content: Vec<u8> = (0..300_000u32).map(|i| (i.wrapping_mul(2654435761) >> 11) as u8).collect();
        let h = *blake3::hash(&content).as_bytes();
        let key0 = craftworks_files::content_key(&h, Some(&[0x77; 32]));
        let root0 = own_store(&mut w.net, &key0, &content);
        let v = serde_json::json!({ "key": hex(&key0), "root": hex(&root0), "b": hex(&[0u8; 32]), "h": hex(&h), "pub": false, "app": "drive", "n": -2, "at": 1 }).to_string();
        own_row(&mut w, "k/f1", &v);
        let io = crate::upkeep::decide_now(&mut w.h, w.member, None, identity::DECIDE_SALT, 1_800_000_000_000);
        own_round(&mut w, io);
        own_rest(&mut w);
        let k: serde_json::Value = serde_json::from_str(&own_files(&w)["k/f1"]).unwrap();
        let (old_key, old_root) = (identity::unhex32(k["key"].as_str().unwrap()).unwrap(), identity::unhex32(k["root"].as_str().unwrap()).unwrap());
        // (The first re-key's new pieces: carried by its page before the removal.)
        let listed = crate::door::page_carrying(&w.h);
        w.h.set_secret(identity::UPKEEP_CARRIED, &bincode::serialize(&listed).unwrap());
        let released = crate::door::page_carried(&mut w.h);
        own_round(&mut w, released);
        assert!(crate::door::page_carrying(&w.h).is_empty(), "nothing listed before the removal");
        // (No place to follow them from here on: the page's carry alone — `door::MADE_MAX`.)
        crate::door::NO_FOLLOW_MADE.with(|f| f.set(true));
        if off { with_switch(&crate::door::NO_PAGE_CARRY, || own_remove_b(&mut w)) } else { own_remove_b(&mut w) };
        assert_eq!(identity::upkeep_tree_members(&w.h, &w.member, None).len(), 1, "the account's tree places this device alone");
        // THE PAGE's VIEW: the network as it was — what the node PUTs from here on is not served to its page.
        let mut page = w.net.clone();
        if off { with_switch(&crate::door::NO_PAGE_CARRY, || own_rest(&mut w)) } else { own_rest(&mut w) };
        let said = identity::upkeep_decided(&w.h, &w.member).into_iter().map(|d| d.why).collect::<Vec<_>>();
        let k: serde_json::Value = serde_json::from_str(&own_files(&w)["k/f1"]).unwrap();
        let (key1, root1) = (identity::unhex32(k["key"].as_str().unwrap()).unwrap(), identity::unhex32(k["root"].as_str().unwrap()).unwrap());
        assert_ne!(key1, old_key, "re-keyed after the removal: {said:?}");
        assert_eq!(own_read(&w.net, &key1, &root1).as_deref(), Some(content.as_slice()), "whole on the node");
        let old_root_id = id(PIECE, &craftworks_files::hashed_address(&old_key, &old_root));
        let old_live = |net: &Net| net.st.get(&old_root_id).and_then(|s| s.first().copied()) == Some(2);
        let before_carry = (own_read(&page, &key1, &root1).is_some(), old_live(&w.net), crate::door::page_carry_held_for_tests(&w.h));
        // THE PAGE CARRIES: asks, PUTs each as it is, says them done — asked again until none.
        let mut carried = 0;
        let mut done: Vec<[u8; 32]> = Vec::new();
        for _ in 0..64 {
            let identity::Answer::Carry { puts } = identity::serve(&mut w.h, Request::Carried { done: std::mem::take(&mut done) }, [9; 32]) else { panic!("carry answered") };
            if puts.is_empty() {
                break;
            }
            for c in puts {
                page.st.insert(c.id, c.state.clone());
                done.push(c.id);
                // (The re-key's pieces counted: the removal's move of the account's tables — `move_shared` — is carried
                // too.)
                carried += usize::from(c.kind == identity::CARRY_PIECE);
            }
        }
        // (Its request answered: what waited let out — `node::page_asked`'s `door::page_carried`.)
        let released = crate::door::page_carried(&mut w.h);
        own_round(&mut w, released);
        (before_carry, carried, own_read(&page, &key1, &root1) == Some(content.clone()), old_live(&w.net), said)
    };
    let ((on_page, old_kept, held), carried, whole, old_after, said) = go(false);
    assert!(!on_page, "before the page carries, the new file is not on its page's view (the model)");
    assert!(carried > 0, "the re-key's new pieces listed for the page: {said:?}");
    assert!(old_kept && held >= 1, "the old pieces NOT burned while the new are listed ({held} held)");
    assert!(whole, "carried: the file whole on the page's view");
    assert!(!old_after, "the old pieces burned once the page said it carried them");
    let ((on_page, old_kept, _), carried, whole, _, _) = go(true);
    assert!(carried == 0 && !on_page && !whole, "control (`NO_PAGE_CARRY`): nothing listed, the new file never on the page's view ({carried} carried, on page {on_page}, whole {whole})");
    assert!(!old_kept, "control: the old pieces burned at once — the file unreadable by its own pages");
}

/// A RE-KEY's BURN WAITS ONLY ON ITS OWN NEW PIECES' CARRY (owner 12-21: the burn of the replaced pieces is what makes a
/// removal effective, within 15 min — it never waits behind unrelated carries or on a page opening). As above (a sole
/// device's re-key after a removal), with an UNRELATED write listed for carrying too (a step's versioned copy —
/// 1c0a35c lists every copy the node puts) that the page does NOT carry: once the page carried the re-key's own new
/// writes, the old pieces are burned, the unrelated copy still listed. CONTROL (`door::BURN_WAITS_ALL`, 1c0a35c's door:
/// a burn waits on everything listed): the burn held behind the copy.
#[test]
fn g2c4a_a_rekeys_burn_waits_only_on_its_own_new_pieces_carry() {
    let go = |all: bool| {
        let mut w = world(true);
        run(&mut w);
        own_catalog(&mut w);
        let content: Vec<u8> = (0..300_000u32).map(|i| (i.wrapping_mul(2654435761) >> 11) as u8).collect();
        let h = *blake3::hash(&content).as_bytes();
        let key0 = craftworks_files::content_key(&h, Some(&[0x77; 32]));
        let root0 = own_store(&mut w.net, &key0, &content);
        let v = serde_json::json!({ "key": hex(&key0), "root": hex(&root0), "b": hex(&[0u8; 32]), "h": hex(&h), "pub": false, "app": "drive", "n": -2, "at": 1 }).to_string();
        own_row(&mut w, "k/f1", &v);
        let io = crate::upkeep::decide_now(&mut w.h, w.member, None, identity::DECIDE_SALT, 1_800_000_000_000);
        own_round(&mut w, io);
        own_rest(&mut w);
        let k: serde_json::Value = serde_json::from_str(&own_files(&w)["k/f1"]).unwrap();
        let (old_key, old_root) = (identity::unhex32(k["key"].as_str().unwrap()).unwrap(), identity::unhex32(k["root"].as_str().unwrap()).unwrap());
        own_remove_b(&mut w);
        // (AN UNRELATED CARRY listed: a step's copy the node put — never carried by the page in this test.)
        let copy = Io::Put { code: crate::upkeep::Code::Sealed, params: vec![0xC0; 32], state: vec![1, 2, 3] };
        let copy_id = [0xC0; 32];
        crate::door::page_carry(&mut w.h, &[(copy_id, &copy)]);
        let flag = |w: &mut World, f: &dyn Fn(&mut World)| if all { with_switch(&crate::door::BURN_WAITS_ALL, || f(w)) } else { f(w) };
        flag(&mut w, &|w| own_rest(w));
        let k: serde_json::Value = serde_json::from_str(&own_files(&w)["k/f1"]).unwrap();
        assert_ne!(identity::unhex32(k["key"].as_str().unwrap()).unwrap(), old_key, "re-keyed after the removal");
        let old_root_id = id(PIECE, &craftworks_files::hashed_address(&old_key, &old_root));
        let old_live = |net: &Net| net.st.get(&old_root_id).and_then(|s| s.first().copied()) == Some(2);
        // THE PAGE CARRIES all but the unrelated copy.
        let mut done: Vec<[u8; 32]> = Vec::new();
        let mut pieces = 0;
        for _ in 0..64 {
            let identity::Answer::Carry { puts } = identity::serve(&mut w.h, Request::Carried { done: std::mem::take(&mut done) }, [9; 32]) else { panic!("carry answered") };
            let puts: Vec<_> = puts.into_iter().filter(|c| c.id != copy_id).collect();
            if puts.is_empty() {
                break;
            }
            for c in puts {
                pieces += usize::from(c.kind == identity::CARRY_PIECE);
                done.push(c.id);
            }
        }
        let _ = identity::serve(&mut w.h, Request::Carried { done }, [9; 32]);
        let released = crate::door::page_carried(&mut w.h);
        own_round(&mut w, released);
        (pieces, crate::door::page_carrying(&w.h).contains(&copy_id), old_live(&w.net))
    };
    let (pieces, copy_listed, old_after) = go(false);
    eprintln!("BURN vs UNRELATED CARRY: {pieces} new piece(s) carried, the copy still listed {copy_listed}, old pieces live after {old_after}");
    let control = go(true);
    eprintln!("NEGATIVE CONTROL (BURN_WAITS_ALL): {control:?}");
    assert!(control.1 && control.2, "control: the burn held behind the unrelated copy ({control:?})");
    assert!(pieces > 0 && copy_listed, "the re-key's pieces carried, the unrelated copy still listed");
    assert!(!old_after, "the old pieces burned once the re-key's own new pieces were carried");
}

/// A SOLE DEVICE's NEW FEED IS CARRIED BY ITS PAGE (interim carry, G2c 4a — 2a8e6d5 carried pieces, sealed and blocks
/// only: a TAIL or BAG PUT was skipped "the page lacks its code", so a sole holder's first own-files write — the feed
/// itself, a delegate PUT freenet 0.2.146 does not host — was never on its own page's view). The account's tree places
/// this device alone; the page asks its first own salt; the node makes this device's own `files` feed (a TAIL PUT) and
/// LISTS it (`CARRY_TAIL`, its parameters and state as put); the page PUTs it under its own `tail-wasm` (the code the
/// delegate builds in — one release) and says it done: the salt then read on the page's view. CONTROL (`NO_PAGE_CARRY`):
/// nothing listed — the feed never on the page's view.
#[test]
fn g2c4a_a_sole_devices_new_feed_is_carried_by_its_page() {
    let go = |off: bool| {
        let mut w = world(false);
        run(&mut w);
        run(&mut w);
        own_catalog(&mut w);
        assert_eq!(identity::upkeep_tree_members(&w.h, &w.member, None).len(), 1, "the account's tree places this device alone");
        // THE PAGE's VIEW: what the node UPDATES of a contract its page made is served (hosted by the page's PUT); what the
        // node PUTs new is not — the network after the round, less every contract that was not there before it.
        let had: std::collections::BTreeSet<[u8; 32]> = w.net.st.keys().copied().collect();
        let ask = |w: &mut World| crate::upkeep::decide_now(&mut w.h, w.member, None, identity::DECIDE_SALT, 1_800_000_000_000);
        if off {
            with_switch(&crate::door::NO_PAGE_CARRY, || {
                let io = ask(&mut w);
                own_round(&mut w, io)
            });
        } else {
            let io = ask(&mut w);
            own_round(&mut w, io);
        }
        let said = identity::upkeep_decided(&w.h, &w.member).into_iter().map(|d| d.why).collect::<Vec<_>>();
        let on_node = own_files(&w).get("salt/0").cloned();
        assert!(on_node.is_some(), "the node wrote its first own salt: {said:?}");
        let view = |w: &World, net: &Net| {
            let mut v = world(false);
            v.net = net.clone();
            v.h = w.h.clone();
            own_files(&v).get("salt/0").cloned()
        };
        let mut page = w.net.clone();
        page.st.retain(|k, _| had.contains(k));
        let before = view(&w, &page);
        let mut kinds = Vec::new();
        let mut done: Vec<[u8; 32]> = Vec::new();
        for _ in 0..64 {
            let identity::Answer::Carry { puts } = identity::serve(&mut w.h, Request::Carried { done: std::mem::take(&mut done) }, [9; 32]) else { panic!("carry answered") };
            if puts.is_empty() {
                break;
            }
            for c in puts {
                // (The page's PUT: the kind's code — its own package — over the node's parameters; the id the node named.)
                let code: &[u8] = match c.kind {
                    identity::CARRY_TAIL => TAIL,
                    identity::CARRY_BAG => BAG,
                    identity::CARRY_SEALED => SEALED,
                    identity::CARRY_PIECE => PIECE,
                    _ => BLOCK,
                };
                assert_eq!(id(code, &c.params), c.id, "the page's contract is the one the node put");
                page.st.insert(c.id, c.state.clone());
                kinds.push(c.kind);
                done.push(c.id);
            }
        }
        (before, kinds, view(&w, &page), on_node)
    };
    let (before, kinds, on_page, on_node) = go(false);
    assert!(before.is_none(), "before the page carries, the new feed is not on its page's view (the model)");
    assert!(kinds.contains(&identity::CARRY_TAIL), "the new feed listed for the page as a TAIL: {kinds:?}");
    assert!(on_page.is_some() && on_page == on_node, "carried: the first salt read on the page's view ({on_page:?} vs {on_node:?})");
    let (_, kinds, on_page, _) = go(true);
    assert!(kinds.is_empty() && on_page.is_none(), "control (`NO_PAGE_CARRY`): nothing listed, the feed never on the page's view ({kinds:?})");
}

/// A READ OF THE OWN FILES WITHOUT ITS ROWS DECIDES NOTHING AND IS READ AGAIN (live k87-rot 12-14 on 7019c74): the
/// removal's key change marked the own files while the account's directory listed none of its devices' catalogs — the
/// read whole by every feed it asked, and EMPTY: no salt where one was seen. The round reads again at each wake-up until
/// the catalogs are listed, then writes the removal's salt. CONTROL (`OWN_NO_REREAD`, 7019c74): the round over on the
/// empty read, never read again — no salt after the removal.
#[test]
fn g2c4a_an_own_files_read_without_its_rows_is_read_again() {
    let go = |off: bool| {
        let mut w = world(true);
        run(&mut w);
        own_catalog(&mut w);
        let io = crate::upkeep::decide_now(&mut w.h, w.member, None, identity::DECIDE_SALT, 1_800_000_000_000);
        own_round(&mut w, io);
        own_rest(&mut w);
        assert!(own_files(&w).contains_key("salt/0"), "the first salt");
        let old = w.data;
        let new = [0x6F; 32];
        // THE DIRECTORY LISTS NO DEVICE (under either data key).
        own_directory(&mut w, &old, false);
        own_directory(&mut w, &new, false);
        let a = w.a.id.0.to_bytes();
        let lid = id(IDLOG, &w.did);
        let log = craftworks_idlog_contract::read(&w.did, &w.net.st[&lid]).unwrap();
        let rotated = craftworks_account::rotate_data(&log, &[0x77; 16], &new).unwrap();
        w.net.st.insert(lid, rotated.encode());
        let owner = craftworks_account::owner_seed(&[0x77; 16]).unwrap();
        let again = craftworks_account::reissue(&w.did, &rotated, &[0x77; 16], &[identity::credential(&w.did, &w.member, &a, &owner)]).unwrap();
        let mut all = craftworks_devices_contract::decode(&w.net.st[&devices_id(&w)]).unwrap();
        all.extend(again);
        w.net.st.insert(devices_id(&w), craftworks_devices_contract::encode(&all));
        put_card(&mut w.net, &w.did, &new, &[("devices", "1".into())]);
        identity::serve(&mut w.h, Request::DataPending { data: new, seq: rotated.head().seq }, [9; 32]);
        run(&mut w);
        run(&mut w);
        if off { with_switch(&crate::rekey_round::OWN_NO_REREAD, || own_rest(&mut w)) } else { own_rest(&mut w) };
        let said = identity::upkeep_decided(&w.h, &w.member).into_iter().map(|d| d.why).collect::<Vec<_>>();
        assert!(!own_files(&w).contains_key("salt/1"), "no salt from an empty read: {said:?}");
        // THE DEVICES LISTED AGAIN.
        own_directory(&mut w, &old, true);
        own_directory(&mut w, &new, true);
        if off { with_switch(&crate::rekey_round::OWN_NO_REREAD, || own_rest(&mut w)) } else { own_rest(&mut w) };
        let said = identity::upkeep_decided(&w.h, &w.member).into_iter().map(|d| d.why).collect::<Vec<_>>();
        (own_files(&w).get("salt/1").cloned(), said)
    };
    let (s1, said) = go(false);
    assert!(s1.is_some(), "read again once its devices are listed: the removal's salt — {said:?}");
    let (s1, said) = go(true);
    assert!(s1.is_none(), "control (`OWN_NO_REREAD`): never read again, no salt after the removal — {said:?}");
}
