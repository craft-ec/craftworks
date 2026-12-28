//! THE INVARIANTS checked after every step and at rest (`sim_tests.rs` lists them).

use super::*;

/// THE INVARIANTS after a step (I-a's "at most", I-c, I-d).
pub(crate) fn check_step(w: &World, people: &People, count: &mut Count, removals: &[[u8; 32]]) {
    count.checks += 1;
    let decided = crate::decide::DECIDED.with(|d| std::mem::take(&mut *d.borrow_mut()));
    for (what, missing) in decided {
        if !missing.is_empty() {
            let inv = if what == "mark cleared" { "I-c" } else { "I-d" };
            count.once(inv, format!("step {}: {inv} — {what} on a picture missing {}", count.steps, crate::picture::said(&missing)));
        }
    }
    let _ = people;
    if let Some(v) = w.page_marks_moved.first() {
        count.once("I-h", format!("step {}: I-h — {v}", count.steps));
    }
    if let Some(v) = w.stub_wrote.first() {
        count.once("I-e", format!("step {}: I-e — {v}", count.steps));
    }
    if let Some(v) = one_key_change(w, removals, false) {
        count.once("I-a", format!("step {}: I-a — {v}", count.steps));
    }
    if let Some(v) = one_salt(w, people, removals.len(), false) {
        count.once("I-a", format!("step {}: I-a — {v}", count.steps));
    }
    {
        let mut by_n: BTreeMap<i64, BTreeSet<String>> = BTreeMap::new();
        for (_, n, sec) in salts(w) {
            by_n.entry(n).or_default().insert(sec);
        }
        if by_n.values().any(|x| x.len() > 1) {
            SEED_SALTS_DIVERGED.with(|f| f.set(true));
        }
    }
    dropped_update(w, count);
    over_ops(count);
}
/// I-q NO RUN SENDS MORE THAN freenet's LIMIT (v466 check, 12-08 — freenet 0.2.146 `MAX_NETWORK_CONTRACT_OPS_PER_PARK`,
/// 4 a run: the rest answered "not there"): every node run's output holds at most `door::MAX_OPS_PER_RUN` network
/// operations (a GET 1, its SUBSCRIBE 1 more, an UPDATE 1). (On a6d986e: a wake-up after the page closed sent ~50.)
fn over_ops(count: &mut Count) {
    let (n, most) = OVER_OPS.with(|o| *o.borrow());
    if n > 0 {
        count.once("I-q", format!("step {}: I-q — {n} run(s) sent more than {} network operations (the most: {most})", count.steps, crate::door::MAX_OPS_PER_RUN));
    }
}
/// I-p EVERY UPDATE A NODE SENDS LANDS (G2c 3c/3d.5, FOUNDATION "A WRITE IS SPACED"): none is dropped at the receiving peer
/// by freenet's 100 ms rule (`emit`) — a node's run sends at most one UPDATE of a contract. (On 9d8cf1e: a node's run
/// stepped its own feed twice and sent both.)
pub(crate) fn dropped_update(w: &World, count: &mut Count) {
    if let Some(id) = w.net.dropped.first() {
        count.once("I-p", format!("step {}: I-p — an UPDATE of {} dropped at the receiving peer: a second of that contract in one run ({} dropped so far)", count.steps, hex(&id[..4]), w.net.dropped.len()));
    }
}
/// I-n A LISTED ACCOUNT's SPACE IS NEVER SAID NOT ITS OWN (G2c 3c/3d.3 — live upgrade gate, 12-02: a page forgot a DM it
/// was listed in on its own read): no node of an account in `listed` (listed before the run and still: every node read it
/// whole before) has `not-listed` as its latest word on the space — its page would forget it. (Its rule's negative
/// control is follow_tests `g2c3cd3_*`'s `NO_LISTED_ONCE`: in the sim a stale answer of a feed read before is caught by
/// `picture::behind` first — measured 12-02, `NO_LISTED_ONCE` on, 20 seeds, every scenario: no I-n.)
pub(crate) fn not_listed_said(w: &World, people: &People, listed: &[String]) -> Option<String> {
    for (i, n) in w.nodes.iter().enumerate() {
        if !listed.contains(&people.did(i)) {
            continue;
        }
        let last = identity::upkeep_decided(&n.h, &n.member).into_iter().filter(|d| d.space == SPACE).max_by_key(|d| d.seq);
        if let Some(d) = last.filter(|d| d.step == craftworks_rules::steps::NOT_LISTED) {
            return Some(format!("node {} said its listed account's space is not its own: {}", (b'A' + i as u8) as char, d.why));
        }
    }
    None
}
/// The SALT of the space's files the owner's first upload made (n 0).
pub(crate) const SALT0: [u8; 32] = [0x55; 32];
/// EVERY SALT ANY DEVICE's `files` HOLDS: `(device, n, secret hex)` — its `salt` row and each `salt/<n>` kept — read with
/// every generation any node holds (a rotation is sealed with the generation its writer wrote with).
pub(crate) fn salts(w: &World) -> Vec<(usize, i64, String)> {
    let name = table::table_name(&SPACE, "files");
    let mut keys: BTreeMap<u64, [u8; 32]> = [(0, S0)].into_iter().collect();
    for n in &w.nodes {
        for e in identity::kept_epochs(&n.h, &n.member, &Some(SPACE)) {
            if let Some(sec) = identity::epoch_secret(&n.h, &n.member, SPACE, e) {
                keys.insert(e, sec);
            }
        }
    }
    let mut out = Vec::new();
    for (i, node) in w.nodes.iter().enumerate() {
        let mut o = data::Open::new(TAIL, &node.member, &blinded("files"));
        o.set_table_key(identity::space_table_key(&SPACE, &name));
        for (e, sec) in &keys {
            o.epoch_key(*e, Some(identity::epoch_table_key(sec, &name)), false);
        }
        let Some(st) = w.net.st.get(&o.id_bytes()) else { continue };
        o.absorb(st);
        let rows = loop {
            match o.opened() {
                Ok(data::Step::Ready(rows)) => break rows,
                Ok(data::Step::Need(cids)) => {
                    let mut fed = false;
                    for cid in cids {
                        for code in [BLOCK, SEALED] {
                            if let Some(b) = w.net.st.get(&crate::testnet::id(code, &cid)) {
                                fed |= o.absorb_block(&cid, b);
                            }
                        }
                    }
                    if !fed {
                        break Default::default();
                    }
                }
                _ => break Default::default(),
            }
        };
        for (k, env) in rows {
            let Some(v) = craftworks_feed::open(&env).and_then(|r| r.value) else { continue };
            let (Ok(k), Ok(v)) = (String::from_utf8(k), String::from_utf8(v)) else { continue };
            if k == "salt" {
                if let Some((sec, n, _)) = craftworks_rules::rekey::parse_salt(&v) {
                    out.push((i, n, hex(sec)));
                }
            } else if let Some(n) = k.strip_prefix("salt/").and_then(|n| n.parse::<i64>().ok()) {
                out.push((i, n, v));
            }
        }
    }
    out
}
/// A WRITE of node `i`'s FILES feed (`Scenario::leaves`): its UPDATE, its first PUT, or its versioned copy (a Sealed put
/// whose state is a step of that feed).
pub(crate) fn files_write(w: &World, i: usize, io: &Io) -> bool {
    let o = data::Open::new(TAIL, &w.nodes[i].member, &blinded("files"));
    let id = o.id_bytes();
    match io {
        Io::Update { id: x, .. } => *x == id,
        Io::Put { params, state, .. } => {
            if crate::testnet::id(TAIL, params) == id {
                return true;
            }
            let mut f = data::Open::new(TAIL, &w.nodes[i].member, &blinded("files"));
            f.set_table_key(identity::space_table_key(&SPACE, &table::table_name(&SPACE, "files")));
            f.absorb(state)
        }
        Io::Get { .. } => false,
    }
}
/// A WRITE of node `i`'s `departed` or `pub-departed` feed (`Scenario::early`): its UPDATE, its first PUT, or its
/// versioned copy.
pub(crate) fn departed_write(w: &World, i: usize, io: &Io) -> bool {
    let feeds = || {
        let d = {
            let mut o = data::Open::new(TAIL, &w.nodes[i].member, &blinded("departed"));
            o.set_table_key(identity::space_table_key(&SPACE, &table::table_name(&SPACE, "departed")));
            o
        };
        let mut p = data::Open::new(TAIL, &w.nodes[i].member, &table::table_name(&SPACE, "pub-departed"));
        p.public = true;
        [d, p]
    };
    match io {
        Io::Update { id: x, .. } => feeds().iter().any(|o| o.id_bytes() == *x),
        Io::Put { params, state, .. } => {
            let id = crate::testnet::id(TAIL, params);
            feeds().iter().any(|o| o.id_bytes() == id) || feeds().into_iter().any(|mut o| o.absorb(state))
        }
        Io::Get { .. } => false,
    }
}
/// THE SPACE's `files` AS ITS READERS MERGE IT: every listed account's device's feed, merged (`feed::merge` — the
/// longest chain, then the highest id: the same on every node that reads them).
fn merged_files(w: &World, people: &People) -> BTreeMap<Vec<u8>, craftworks_feed::Row> {
    let name = table::table_name(&SPACE, "files");
    let mut keys: BTreeMap<u64, [u8; 32]> = [(0, S0)].into_iter().collect();
    for n in &w.nodes {
        for e in identity::kept_epochs(&n.h, &n.member, &Some(SPACE)) {
            if let Some(sec) = identity::epoch_secret(&n.h, &n.member, SPACE, e) {
                keys.insert(e, sec);
            }
        }
    }
    let listed = roster(w, people);
    let mut feeds: Vec<([u8; 32], BTreeMap<Vec<u8>, Vec<u8>>)> = Vec::new();
    for (i, node) in w.nodes.iter().enumerate().filter(|(i, _)| listed.contains(&people.did(*i))) {
        let mut o = data::Open::new(TAIL, &node.member, &blinded("files"));
        o.set_table_key(identity::space_table_key(&SPACE, &name));
        for (e, sec) in &keys {
            o.epoch_key(*e, Some(identity::epoch_table_key(sec, &name)), false);
        }
        let Some(st) = w.net.st.get(&o.id_bytes()) else { continue };
        o.absorb(st);
        let Ok(data::Step::Ready(rows)) = o.opened() else { continue };
        let rows: BTreeMap<Vec<u8>, Vec<u8>> = rows.into_iter().collect();
        let Some(writer) = rows.values().find_map(|e| craftworks_feed::open(e)).map(|v| v.id.0) else { continue };
        let _ = i;
        feeds.push((writer, rows));
    }
    let refs: Vec<([u8; 32], &BTreeMap<Vec<u8>, Vec<u8>>)> = feeds.iter().map(|(w, r)| (*w, r)).collect();
    craftworks_feed::merge(&refs)
}
/// I-a's SALTS (12-20, FOUNDATION "ONE SALT PER REMOVAL, FROM THE MERGED GRAPH"): no salt anywhere numbered past the
/// removals; `done` (at quiescence, a world with files): the space's salts AS ITS READERS MERGE THEM are the merged key
/// tree's (`rekey::canonical` over every operation on the network: one per removal, from the generation holding it) —
/// whichever nodes wrote, whatever each read first — and numbered the removals' count. (Before 12-20 every feed's salt
/// for a number had to be the same bytes at EVERY step: one writer per removal.)
pub(crate) fn one_salt(w: &World, people: &People, removals: usize, done: bool) -> Option<String> {
    let all = salts(w);
    if all.is_empty() {
        return None;
    }
    let top = all.iter().map(|(_, n, _)| *n).max().unwrap_or(0);
    if top > removals as i64 {
        return Some(format!("a salt numbered {top} for {removals} removal(s)"));
    }
    // (THE FIRST SALT is never derived again — from the tree's first key change, the same on every node: one secret
    // numbered 0 at EVERY step, in every feed.)
    let zero: BTreeSet<&String> = all.iter().filter(|(_, n, _)| *n == 0).map(|(_, _, s)| s).collect();
    if zero.len() > 1 {
        let who: Vec<String> = all.iter().filter(|(_, n, _)| *n == 0).map(|(i, _, sec)| format!("{} {}", letter(*i), &sec[..8])).collect();
        return Some(format!("{} different salts numbered 0 ({}) — two first salts", zero.len(), who.join(", ")));
    }
    if !done {
        return None;
    }
    let merged = merged_files(w, people);
    let mut seen = BTreeSet::new();
    let ops: Vec<Vec<u8>> = all_ops(w, &w.net.st).into_iter().map(|(_, o)| o).filter(|o| seen.insert(hash_of(o))).collect();
    let mut g = groups::Group::empty(&SPACE, people.0[0].bee());
    g.merge_all(&ops, &truth(w, people));
    let chain = g.removal_chain(&|_| true);
    let mut secrets: BTreeMap<u64, [u8; 32]> = [(0, S0)].into_iter().collect();
    for n in &w.nodes {
        for e in identity::kept_epochs(&n.h, &n.member, &Some(SPACE)) {
            if let Some(sec) = identity::epoch_secret(&n.h, &n.member, SPACE, e) {
                secrets.insert(e, sec);
            }
        }
    }
    match crate::rekey::canonical(&merged, &chain, &|n| secrets.get(&n).copied()) {
        crate::rekey::Canon::Settled(Some(st)) if st.n == removals as i64 => None,
        crate::rekey::Canon::Settled(st) => Some(format!("{removals} removal(s), the merged salt numbered {:?} at quiescence", st.map(|s| s.n))),
        crate::rekey::Canon::Write(rows, now) => {
            let held: Vec<String> = all.iter().map(|(i, n, sec)| format!("{} {n} {}", letter(*i), &sec[..8])).collect();
            Some(format!("the merged salts are not the merged tree's: {} row(s) differ ({}), the tree's salt {} {} — held {}", rows.len(), rows.iter().map(|(k, _)| String::from_utf8_lossy(k).to_string()).collect::<Vec<_>>().join(","), now.n, &hex(now.s)[..8], held.join(", ")))
        }
        crate::rekey::Canon::Wait(why) => Some(format!("the merged tree's salts not computable at quiescence: {why}")),
    }
}
/// I-a: the nodes' removals of each put-out member — at most ONE PER NODE (12-20: every eligible node removes it at
/// once; the tree merges them), none of a member not put out; `done`: at least one unless an old page removed it — and
/// the key changes the nodes built on each removal (at most one).
pub(crate) fn one_key_change(w: &World, removals: &[[u8; 32]], done: bool) -> Option<String> {
    // (Each operation once, whatever feeds hold it — a node writes again what no feed held, `Group::unpublished`.)
    let mut seen = BTreeSet::new();
    let ops: Vec<(usize, Vec<u8>)> = all_ops(w, &w.net.st).into_iter().filter(|(_, o)| seen.insert(hash_of(o))).collect();
    let removes: Vec<&Vec<u8>> = ops.iter().map(|(_, o)| o).filter(|o| groups::op_info(o).is_some_and(|x| x.1 == "remove")).collect();
    let node_removes: Vec<&&Vec<u8>> = removes.iter().filter(|o| !w.page_ops.contains(&hash_of(o))).collect();
    let mut by: BTreeMap<([u8; 32], [u8; 32]), usize> = BTreeMap::new();
    for o in &node_removes {
        let Some((out, issuer)) = groups::remove_of(o) else { continue };
        if !removals.contains(&out) {
            return Some(format!("a node removed {}, never put out", hex(&out[..4])));
        }
        *by.entry((out, issuer)).or_default() += 1;
    }
    if let Some(((out, issuer), n)) = by.iter().find(|(_, n)| **n > 1) {
        return Some(format!("{n} removals of {} by one node ({})", hex(&out[..4]), hex(&issuer[..4])));
    }
    for r in &removes {
        let h = hash_of(r);
        let on: usize = ops.iter().filter(|(_, o)| !w.page_ops.contains(&hash_of(o)) && groups::op_info(o).is_some_and(|x| x.1 == "update" && x.2.contains(&h))).count();
        if on > 1 {
            return Some(format!("{on} key changes by the nodes built on one removal"));
        }
    }
    if done {
        let removed: BTreeSet<[u8; 32]> = removes.iter().filter_map(|o| groups::remove_of(o).map(|x| x.0)).collect();
        if let Some(m) = removals.iter().find(|m| !removed.contains(*m)) {
            return Some(format!("{} put out, {} not removed at quiescence", removals.len(), hex(&m[..4])));
        }
    }
    None
}
/// I-b at quiescence.
/// I-v EVERY VERSION A RECORD NAMES IS HELD (G2c 3c/3d.6, VERSIONED COPIES), at rest — within the settle's passes, no
/// heartbeat: no node's copy of a tail it reads stands below a step a record it holds names — its own identity's signed
/// step (its own write), a state it read before (`picture` seen) — and no versioned copy it wants is left unread. What
/// a node HOLDS of X is what its rounds read (`versioned::held`: the door's copy, or — short of a step its evidence named
/// — that step's copy, ONE READ PATH: nothing merged into X's copy).
pub(crate) fn versions_held(w: &World, people: &People) -> Option<String> {
    let listed = roster(w, people);
    // (A REMOVAL ON THE NETWORK A LISTED NODE's TREE LACKS WHILE ITS OWN LIST PUTS THE MEMBER OUT — its last round's
    // whole list (`listed …` of its in-step word) does not name the member, the network's tree no longer places it, and
    // this node's tree still does: its list was evidence of a step it never read. A node whose own list still names the
    // member — its acts' push lost too, nothing it holds naming their step — is freenet's heal's (kick+join seeds 14, 27:
    // C's acts' push lost with the key operations').)
    {
        let ops: Vec<Vec<u8>> = all_ops(w, &w.net.st).into_iter().map(|(_, o)| o).collect();
        let mut g = groups::Group::empty(&SPACE, people.0[0].bee());
        g.merge_all(&ops, &truth(w, people));
        let net = g.members();
        for (i, node) in w.nodes.iter().enumerate().filter(|(i, _)| !w.down.contains(i) && listed.contains(&people.did(*i))) {
            let placed = identity::upkeep_tree_members(&node.h, &node.member, Some(SPACE));
            let last = identity::upkeep_decided(&node.h, &node.member).into_iter().filter(|d| d.space == SPACE).max_by_key(|d| d.seq);
            // (Its own list as its last in-step word said it — `listed` by each account's short name.)
            let Some(own) = last.as_ref().filter(|d| d.step == craftworks_rules::steps::KEYS_IN_STEP).and_then(|d| d.why.split("; listed ").nth(1)).map(|l| l.split(';').next().unwrap_or("").split(',').map(str::to_string).collect::<Vec<_>>()) else { continue };
            let short = |d: String| d.get(12..20).map(str::to_string).unwrap_or(d);
            if let Some(j) = (0..4).find(|&j| !listed.contains(&people.did(j)) && !own.contains(&short(people.did(j))) && !net.contains(&people.member(j)) && placed.contains(&people.member(j))) {
                return Some(format!("{}'s node's tree places {}, whom its list puts out and the network's tree removed; {} push(es) lost this run", letter(i), letter(j), w.nf.dropped));
            }
        }
    }
    for (i, node) in w.nodes.iter().enumerate() {
        if w.down.contains(&i) {
            continue;
        }
        // (ITS OWN PICTURE NAMES A STEP IT LACKS — an operation waiting on a predecessor no feed read there holds, or its
        // listed account not placed / not listed — while a tail it reads stands behind the network: that step was there
        // to read.)
        let last = identity::upkeep_decided(&node.h, &node.member).into_iter().filter(|d| d.space == SPACE).max_by_key(|d| d.seq);
        let named = last.as_ref().is_some_and(|d| {
            d.step == craftworks_rules::steps::KEYS_NOT_PLACED && listed.contains(&people.did(i))
                || d.step == craftworks_rules::steps::NOT_LISTED && listed.contains(&people.did(i))
                // (A count of none — " 0 waiting" or "(0 waiting", as "not in the tree yet (0 waiting: …" says it — names
                // nothing: kick-two seeds 24/86, a put-out C's word read as a step it lacked.)
                || d.why.contains(" waiting") && !d.why.contains(" 0 waiting") && !d.why.contains("(0 waiting")
        });
        if named {
            let behind: Vec<String> = crate::upkeep::inputs_of(&node.h, &node.member, &SPACE)
                .iter()
                .filter_map(|id| {
                    let p = w.net.params.get(id)?;
                    let have = crate::versioned::held(&node.h, id).and_then(|st| crate::versioned::seq_of(p, &st)).unwrap_or(0);
                    let net = w.net.st.get(id).and_then(|st| crate::versioned::seq_of(p, st)).unwrap_or(0);
                    (net > have).then(|| format!("{} at {have} (network {net})", hex(&id[..4])))
                })
                .collect();
            if !behind.is_empty() {
                return Some(format!("{}'s node said \"{}\" holding {}; {} push(es) lost this run", letter(i), last.map(|d| d.why.chars().take(100).collect::<String>()).unwrap_or_default(), behind.join(", "), w.nf.dropped));
            }
        }
        for (id, params) in &w.net.params {
            let Some(held) = crate::versioned::held(&node.h, id) else { continue };
            let Some(have) = crate::versioned::seq_of(params, &held) else { continue };
            // (A STATE IT READ BEFORE — `picture` seen: its record that the step exists.)
            let seen = crate::picture::seen_seq(&node.h, &node.member, id);
            if seen > have {
                return Some(format!("{}'s node holds {} at seq {have}, behind seq {seen} it read before; {} push(es) lost this run", letter(i), hex(&id[..4]), w.nf.dropped));
            }
            if let Some(signed) = identity::signed_seq(&node.h, params).filter(|s| *s > have) {
                // (A step signed whose write never landed is no version anyone holds: only one the network holds counts.)
                let net = w.net.st.get(id).and_then(|st| crate::versioned::seq_of(params, st)).unwrap_or(0);
                if net >= signed {
                    return Some(format!("{}'s node holds {} at seq {have}, its identity signed seq {signed} (the network at {net}); {} push(es) lost this run", letter(i), hex(&id[..4]), w.nf.dropped));
                }
            }
        }
        // (EVERY INBOX ITEM A MEMBER's STEP NAMES IS HELD — G2c 3c/3d.7: its push lost or late, the inbox's owner reads
        // it from its copy, at the first rest, not on freenet's heal.)
        if let Some(inbox) = identity::upkeep_inbox(&node.h) {
            let address = identity::inbox_address(&people.0[i].did);
            let held = crate::versioned::held(&node.h, &inbox);
            let missing: Vec<String> = inbox_named(w, people, i).into_iter().filter(|e| !craftworks_account::versioned::holds(craftworks_account::versioned::Kind::Bag, &address, held.as_deref(), e)).map(|e| hex(&e[..4])).collect();
            if !missing.is_empty() {
                return Some(format!("{}'s node's inbox lacks item(s) [{}] a member's step names; {} push(es) lost this run", letter(i), missing.join(" "), w.nf.dropped));
            }
        }
        // (A copy still wanted at rest is judged by what it names — the checks above — never by the want itself: one asked
        // speculatively, `versioned::next`, may be for a step nobody made, let go on its backoff.)
    }
    None
}
/// A DEVICE's KEY OPERATIONS feed (its `pub-keyops` tail's contract id).
pub(crate) fn keyops_of(w: &World, i: usize) -> [u8; 32] {
    let name = table::table_name(&SPACE, "pub-keyops");
    data::Open::new(TAIL, &w.nodes[i].member, &name).id_bytes()
}
/// THE CURRENT GENERATION AS THE CHECKS OBSERVE IT (I-b, I-h): the network's tree read with A's account — clean (every
/// placed member in now) and one head, one nearest update. When that root does not decrypt for the OBSERVER only — a
/// leaf secret it never held, a node's own (G2c 3c/3d.7, sim deep-card seed 37: A's node resolved its old tab's two
/// heads with an update of its own; C's node resolved that against C's old tab's concurrent one and sealed the root to
/// A's leaf as A's node left it — A's and C's nodes in step and clean, the observer "SecretKey not found") — its number
/// by the graph: whether each listed NODE holds it is what I-b and I-h then judge.
fn observed_generation(g: &mut groups::Group, check: &impl groups::Check) -> Option<u64> {
    match g.writable_why(check) {
        Ok((n, _)) => Some(n),
        Err(why) if why.starts_with("no current generation: the root does not decrypt here") && std::env::var("SIM_OBSERVER_DECRYPTS").is_err() => g.current_number().ok(),
        // (Concurrent heads, one ELIGIBLE — 12-20: the observer, a tree merged fresh from the operations, may not open
        // it, as above; its number stands, and every listed node is checked to HOLD it below. None eligible: rootless.)
        Err(why) if why.ends_with(" heads") && std::env::var("SIM_OBSERVER_DECRYPTS").is_err() => g.current_number().ok(),
        Err(_) => None,
    }
}
pub(crate) fn holds_its_keys(w: &World, people: &People) -> Option<String> {
    let ops: Vec<Vec<u8>> = all_ops(w, &w.net.st).into_iter().map(|(_, o)| o).collect();
    let check = truth(w, people);
    let mut g = groups::Group::empty(&SPACE, people.0[0].bee());
    let m = g.merge_all(&ops, &check);
    if m.waiting > 0 {
        return Some(format!("{} operation(s) still waiting at quiescence: {:?}", m.waiting, m.waits));
    }
    let Some(n) = observed_generation(&mut g, &check) else { return Some(format!("no clean single head at quiescence ({} member(s), current {:?}: {:?})", g.members().len(), g.current_now().is_some(), g.writable_why(&check).err())) };
    let list = roster(w, people);
    for i in (0..4).filter(|i| !w.down.contains(i)) {
        let node = &w.nodes[i];
        let holds = identity::epoch_secret(&node.h, &node.member, SPACE, n).is_some();
        if list.contains(&people.did(i)) {
            if !g.members().contains(&people.member(i)) {
                return Some(format!("listed {} not placed at quiescence", (b'A' + i as u8) as char));
            }
            if !holds {
                return Some(format!("listed {} does not hold the current generation {n}", (b'A' + i as u8) as char));
            }
        } else if holds && w.acts.iter().any(|(_, a)| a["did"] == people.did(i)) {
            return Some(format!("put-out {} holds the current generation {n}", (b'A' + i as u8) as char));
        }
    }
    None
}

/// I-h at quiescence: every listed node that is up MARKS the current generation — what its page's write seals with
/// (`Decide { why: write }`, then the identity's mark).
pub(crate) fn marks_at_rest(w: &World, people: &People) -> Option<String> {
    let ops: Vec<Vec<u8>> = all_ops(w, &w.net.st).into_iter().map(|(_, o)| o).collect();
    let check = truth(w, people);
    let mut g = groups::Group::empty(&SPACE, people.0[0].bee());
    g.merge_all(&ops, &check);
    let n = observed_generation(&mut g, &check)?;
    let list = roster(w, people);
    for i in (0..4).filter(|i| !w.down.contains(i) && list.contains(&people.did(*i))) {
        let node = &w.nodes[i];
        let mark = identity::latest_epoch(&node.h, &node.member, SPACE);
        if mark != Some(n) {
            return Some(format!("listed {}'s node marks {mark:?}, the current generation is {n}: its page's write would not seal with it", letter(i)));
        }
    }
    None
}

pub(crate) fn letter(i: usize) -> char {
    (b'A' + i as u8) as char
}
/// I-f AT REST (G2c phase 2, FOUNDATION "Members and keys" (f)): every member that ENTERED BY ITSELF through its node (its
/// own add of itself, no page's) holds every generation BELOW its entry — those its add was built on, as the owner's
/// tree reaches them: asked for in its entering step, answered by a member that holds them.
pub(crate) fn holds_its_history(w: &World, people: &People) -> Option<String> {
    let mut seen = BTreeSet::new();
    let ops: Vec<Vec<u8>> = all_ops(w, &w.net.st).into_iter().map(|(_, o)| o).filter(|o| seen.insert(hash_of(o))).collect();
    let by_hash: BTreeMap<[u8; 32], &Vec<u8>> = ops.iter().map(|o| (hash_of(o), o)).collect();
    let list = roster(w, people);
    for i in (0..4).filter(|i| !w.down.contains(i) && list.contains(&people.did(*i))) {
        let me = people.member(i);
        for op in &ops {
            let Some((target, by)) = groups::add_of(op) else { continue };
            if target != me || by != me || w.page_ops.contains(&hash_of(op)) {
                continue;
            }
            let mut below = BTreeSet::new();
            let mut todo = groups::op_info(op).map(|x| x.2).unwrap_or_default();
            while let Some(h) = todo.pop() {
                if below.insert(h) {
                    if let Some(o) = by_hash.get(&h) {
                        todo.extend(groups::op_info(o).map(|x| x.2).unwrap_or_default());
                    }
                }
            }
            let below: Vec<Vec<u8>> = below.iter().filter_map(|h| by_hash.get(h).map(|o| (*o).clone())).collect();
            let mut g = groups::Group::empty(&SPACE, people.0[0].bee());
            g.merge_all(&below, &truth(w, people));
            for (n, _) in g.generations() {
                if identity::epoch_secret(&w.nodes[i].h, &w.nodes[i].member, SPACE, n).is_none() {
                    return Some(format!("{} entered by itself and does not hold generation {n} below its entry", letter(i)));
                }
            }
        }
    }
    None
}
/// I-g AT REST (G2c phase 2, moderation.js `departed`): for every account put out that a NODE took out, where its feeds
/// stood is recorded — a `pub-departed` row naming it in some member's feed.
pub(crate) fn departures_recorded(w: &World, people: &People, put_out: &[usize]) -> Option<String> {
    let mut seen = BTreeSet::new();
    let ops: Vec<Vec<u8>> = all_ops(w, &w.net.st).into_iter().map(|(_, o)| o).filter(|o| seen.insert(hash_of(o))).collect();
    let name = table::table_name(&SPACE, "pub-departed");
    for &j in put_out {
        let by_node = ops.iter().any(|o| !w.page_ops.contains(&hash_of(o)) && groups::op_info(o).is_some_and(|x| x.1 == "remove"));
        if !by_node {
            continue;
        }
        let named = (0..4).any(|i| {
            let mut o = data::Open::new(TAIL, &w.nodes[i].member, &name);
            o.public = true;
            let Some(st) = w.net.st.get(&o.id_bytes()) else { return false };
            o.absorb(st);
            let Ok(data::Step::Ready(rows)) = o.opened() else { return false };
            rows.iter().filter_map(|(_, env)| craftworks_feed::open(env).and_then(|r| r.value)).any(|v| serde_json::from_slice::<serde_json::Value>(&v).is_ok_and(|v| v["did"] == people.did(j)))
        });
        if !named {
            return Some(format!("{} taken out by a node, where its feeds stood recorded nowhere", letter(j)));
        }
    }
    None
}

/// I-g's RECORD (12-20): where a put-out account's devices' feeds stood is ONE record per device AS ITS READERS MERGE IT —
/// the merged `pub-departed` row and the merged record beside the removals (`members::departed_key`, every remover's)
/// the same bytes, whichever nodes removed it at once and whatever each read — and its devices are exactly that
/// account's (each with where its feeds stood: heads named), never empty rows. (Before 12-20 every row in every feed
/// had to be the same bytes: one remover wrote it.)
pub(crate) fn departures_one_record(w: &World, people: &People, put_out: &[usize]) -> Option<String> {
    let listed = roster(w, people);
    let mut merged: BTreeMap<&str, BTreeMap<Vec<u8>, craftworks_feed::Row>> = BTreeMap::new();
    for t in ["pub-departed", "pub-keyops"] {
        let name = table::table_name(&SPACE, t);
        let mut feeds: Vec<([u8; 32], BTreeMap<Vec<u8>, Vec<u8>>)> = Vec::new();
        for i in 0..4 {
            // (A put-out account's feeds: not read for its own record — every reader's cap.)
            if put_out.contains(&i) && !listed.contains(&people.did(i)) {
                continue;
            }
            let mut o = data::Open::new(TAIL, &w.nodes[i].member, &name);
            o.public = true;
            let Some(st) = w.net.st.get(&o.id_bytes()) else { continue };
            o.absorb(st);
            let Ok(data::Step::Ready(rows)) = o.opened() else { continue };
            let rows: BTreeMap<Vec<u8>, Vec<u8>> = rows.into_iter().filter(|(k, _)| t == "pub-departed" || std::str::from_utf8(k).ok().and_then(craftworks_rules::members::departed_device).is_some()).collect();
            let Some(writer) = rows.values().find_map(|e| craftworks_feed::open(e)).map(|v| v.id.0) else { continue };
            feeds.push((writer, rows));
        }
        let refs: Vec<([u8; 32], &BTreeMap<Vec<u8>, Vec<u8>>)> = feeds.iter().map(|(w, r)| (*w, r)).collect();
        let m = craftworks_feed::merge(&refs)
            .into_iter()
            .filter_map(|(k, r)| {
                let key = if t == "pub-keyops" { hex(&craftworks_rules::members::departed_device(std::str::from_utf8(&k).ok()?)?).into_bytes() } else { k };
                Some((key, r))
            })
            .collect();
        merged.insert(t, m);
    }
    for &j in put_out {
        let did = people.did(j);
        let devices: BTreeSet<Vec<u8>> = [hex(&w.nodes[j].member).into_bytes()].into_iter().collect();
        let mut by_key: BTreeMap<Vec<u8>, BTreeSet<Vec<u8>>> = BTreeMap::new();
        for m in merged.values() {
            for (k, r) in m {
                let Ok(x) = serde_json::from_slice::<serde_json::Value>(&r.value) else { continue };
                if x["did"] != did {
                    continue;
                }
                if x["heads"].as_object().is_none_or(|h| h.is_empty()) {
                    return Some(format!("{} recorded departed with no heads: {}", letter(j), String::from_utf8_lossy(&r.value)));
                }
                by_key.entry(k.clone()).or_default().insert(r.value.clone());
            }
        }
        if by_key.is_empty() {
            continue;
        }
        let keys: BTreeSet<Vec<u8>> = by_key.keys().cloned().collect();
        let short = |k: &Vec<u8>| String::from_utf8_lossy(&k[..k.len().min(8)]).to_string();
        if keys != devices {
            return Some(format!("{} recorded departed for devices {:?}, its devices {:?}", letter(j), keys.iter().map(short).collect::<Vec<_>>(), devices.iter().map(short).collect::<Vec<_>>()));
        }
        if let Some((k, vs)) = by_key.iter().find(|(_, vs)| vs.len() > 1) {
            return Some(format!("{} recorded departed {} different ways for device {}", letter(j), vs.len(), short(k)));
        }
    }
    None
}
