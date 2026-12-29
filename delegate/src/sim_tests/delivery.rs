//! DELIVERY: an ask answered, delayed, dropped or answered with an earlier state.

use super::*;

thread_local! {
    /// FREENET 1.0.0's LIMIT ON A DELEGATE's PUTs WAITING TO BE PUBLISHED (`delegate_put.rs`), when on: how many wait at
    /// most, how many a wake-up publishes; each node's waiting now; and what every PUT came to, `(taken, refused)`.
    pub(crate) static PUBLISH: std::cell::Cell<Option<(usize, usize)>> = const { std::cell::Cell::new(None) };
    pub(crate) static WAITING: std::cell::RefCell<BTreeMap<usize, usize>> = const { std::cell::RefCell::new(BTreeMap::new()) };
    pub(crate) static PUTS: std::cell::Cell<(usize, usize)> = const { std::cell::Cell::new((0, 0)) };
}
pub(crate) const ENOUGH: usize = 1_500;
/// Whether `n`'s PUT is stored there alone, freenet having too many of its waiting.
fn unpublished(n: usize, io: &Io) -> bool {
    let (Some((most, _)), Io::Put { .. }) = (PUBLISH.with(|p| p.get()), io) else { return false };
    let full = WAITING.with(|w| {
        let mut w = w.borrow_mut();
        let x = w.entry(n).or_default();
        // (Past `ENOUGH` it is a run without end: shown, and let go.)
        let full = *x >= most && PUTS.with(|p| p.get().1) < ENOUGH;
        *x += usize::from(!full);
        full
    });
    PUTS.with(|p| p.set((p.get().0 + usize::from(!full), p.get().1 + usize::from(full))));
    full
}

pub(crate) fn wake(w: &mut World, n: usize) {
    if let Some((_, some)) = PUBLISH.with(|p| p.get()) {
        WAITING.with(|w| {
            let mut w = w.borrow_mut();
            let x = w.entry(n).or_default();
            *x = x.saturating_sub(some);
        });
    }
    w.clock += 20;
    let node = &mut w.nodes[n];
    let wk = identity::upkeep_wakeups(&node.h) + 1;
    node.h.set_secret(identity::UPKEEP_WAKEUPS, &wk.to_le_bytes());
    identity::upkeep_set_clock(&mut node.h, w.clock);
    let (_, out) = crate::node::wakeup(&mut node.h);
    emit(&mut node.outbox, out);
}
pub(crate) fn notify(w: &mut World, n: usize) {
    // (WHAT IS NOTIFIED: what a node SUBSCRIBED — the network's model (G2c 3a.3: every scenario). Before, the test read
    // `subs && !HELD_ONLY || held`: every copy the door held was notified too, so a copy held unsubscribed was never
    // stale here — live k95-long-tree's mechanism could not occur, nor a page-held copy of another member's feed never
    // let go. A copy held from a page's word is followed by the PAGE (`page_follows`). `SIM_NOTIFY_UNION=1`: the old
    // union model; `SIM_NOTIFY_HELD_ONLY=1` with it: held only.)
    let held_only = std::env::var("SIM_NOTIFY_HELD_ONLY").is_ok();
    let subscribed_only = !std::env::var("SIM_NOTIFY_UNION").is_ok();
    let changed: Vec<([u8; 32], Vec<u8>)> = w.net.st.iter().filter(|(id, st)| (if subscribed_only { w.nodes[n].subs.contains(*id) } else { w.nodes[n].subs.contains(*id) && !held_only || crate::door::held(&w.nodes[n].h, id).is_some() }) && w.nodes[n].told.get(*id) != Some(*st) && (w.nf.heartbeat || w.nodes[n].lost.get(*id) != Some(*st))).map(|(id, st)| (*id, st.clone())).collect();
    for (id, st) in changed {
        // (THE FAULTS: an inbox put not seen yet — pushed later; a push DROPPED — lost for good, its copy stale.)
        if inbox_late(w, n, &id) {
            continue;
        }
        if push_dropped(w, n, &id, &st) {
            w.nf.dropped += 1;
            if TRACING.with(|t| t.get()) {
                let seq = w.net.params.get(&id).and_then(|p| crate::versioned::seq_of(p, &st));
                eprintln!("PUSH LOST to {} at w{}: {} seq {seq:?}", letter(n), identity::upkeep_wakeups(&w.nodes[n].h), hex(&id[..4]));
            }
            w.nodes[n].lost.insert(id, st);
            continue;
        }
        let node = &mut w.nodes[n];
        node.lost.remove(&id);
        node.told.insert(id, st.clone());
        if TRACING.with(|t| t.get()) {
            eprintln!("notified {} at w{}: {}", (b'A' + n as u8) as char, identity::upkeep_wakeups(&node.h), hex(&id[..4]));
        }
        let (_, out) = crate::node::notified(&mut node.h, id, &st);
        emit(&mut node.outbox, out);
    }
}
/// A PEER's STALE answer `picked` for `id` as the node's delegate sees it: merged into the node's own copy (`held`) by
/// the contract's rule (`merged`; false — the old model: as picked, the node's copy moved back to it).
fn stale_through_node(net: &Net, id: &[u8; 32], held: Option<&[u8]>, picked: Option<Vec<u8>>, merged: bool) -> Option<Vec<u8>> {
    match (held, picked) {
        (Some(held), Some(st)) if merged => net.merge_local(id, Some(held), &st).or(Some(st)),
        (Some(held), None) if merged => Some(held.to_vec()),
        (_, st) => st,
    }
}
#[test]
fn a_stale_answer_reaches_the_delegate_merged_into_its_nodes_copy() {
    // A tail at seq 1 and 2 (A's acts, say): the node holds seq 2, a peer answers seq 1.
    let mut f = crate::follow_tests::Feed::new(&SigningKey::from_bytes(&[0x51; 32]), "acts", "acts", &[]);
    f.put("k1", "v");
    let one = f.o.state();
    f.put("k2", "v");
    let two = f.o.state();
    let mut net = Net::default();
    net.seed_tail(&f.o);
    let id = f.o.id_bytes();
    let seq = |s: &Option<Vec<u8>>| s.as_deref().and_then(|s| crate::versioned::seq_of(&f.o.params, s));
    // THE RULE: never below the node's own copy — a stale state, or none.
    assert_eq!(seq(&stale_through_node(&net, &id, Some(&two), Some(one.clone()), true)), Some(2), "a stale answer merged into the node's seq 2");
    assert_eq!(seq(&stale_through_node(&net, &id, Some(&two), None, true)), Some(2), "not there over a held copy: the held copy");
    // CONTROL: an answer past the node's copy stands; a node holding nothing takes it as it is.
    assert_eq!(seq(&stale_through_node(&net, &id, Some(&one), Some(two.clone()), true)), Some(2));
    assert_eq!(seq(&stale_through_node(&net, &id, None, Some(one.clone()), true)), Some(1));
    // NEGATIVE CONTROL (d72a7cb's model, `SIM_STALE_UNMERGED`): the node's seq 2 answered as seq 1.
    assert_eq!(seq(&stale_through_node(&net, &id, Some(&two), Some(one), false)), Some(1));
}
pub(crate) fn deliver(w: &mut World, n: usize, io: Io, stale: bool, rng: &mut Rng) {
    use crate::upkeep::Reply;
    if unpublished(n, &io) {
        let mut own = Net::default();
        let Reply::Put { id, .. } = own.answer(&io) else { unreachable!() };
        crate::testhost::STORED.with(|s| s.borrow_mut().insert(id, own.st[&id].clone()));
        let node = &mut w.nodes[n];
        return emit(&mut node.outbox, crate::node::put_unpublished(&mut node.h, id).1);
    }
    let reply = match &io {
        Io::Get { id, .. } if stale => {
            let hist = w.net.history.get(id).cloned().unwrap_or_default();
            let st = if hist.len() > 1 { Some(hist[rng.below(hist.len() - 1)].clone()) } else { w.net.st.get(id).cloned() };
            // (A PEER's STALE STATE reaches the delegate through ITS NODE's copy: freenet merges an answer into what the
            // node holds by the contract's own rule (`update_state` — a tail's rank, a bag's union) and answers the
            // merge — never below what the node held. G2c 3c/3d.8, sim join 206 / long-feed 900 at 1000 seeds: C's node
            // held A's acts at seq 2 (its versioned copy's UPDATE, merged), a stale GET answered seq 1 AND moved the
            // node's own copy back to it — C judged "not on the space's list" one step behind its own node's copy, to
            // the first rest. `SIM_STALE_UNMERGED=1`: the old model.)
            Reply::Got { id: *id, state: stale_through_node(&w.net, id, w.nodes[n].told.get(id).map(|v| &v[..]), st, !STALE_UNMERGED.with(|f| f.get()) && std::env::var("SIM_STALE_UNMERGED").is_err()) }
        }
        // (A node's freenet answers what it holds — stale where a push was lost: `node_copy`.)
        Io::Get { id, .. } if w.nodes[n].lost.contains_key(id) || inbox_late(w, n, id) => Reply::Got { id: *id, state: node_copy(w, n, id) },
        _ => {
            let before: Vec<[u8; 32]> = all_ops(w, &w.net.st).iter().map(|(_, o)| hash_of(o)).collect();
            let st0 = w.net.st.clone();
            let r = w.net.answer(&io);
            for (id, st) in &w.net.st {
                if st0.get(id) != Some(st) {
                    w.nf.changed_at.insert(*id, w.clock);
                }
            }
            // (THIS node's own write moves its own copy: what it sent, MERGED INTO WHAT IT HELD — never the network's
            // newest, which it may not have — and its local subscribers, its delegate, told of the merge (freenet
            // `executor_impl.rs:2376-2414`). G2c 3c/3d.7, sim join seed 184 at 1000 seeds: B's node UPDATEd A's acts
            // with a versioned copy of seq 1; the sim took B's copy for the network's seq 2 and never pushed seq 2 to
            // it — B judged C unlisted for good.)
            let wrote = match &io {
                Io::Update { id, delta } => Some((*id, delta.clone())),
                Io::Put { state, .. } => match &r { crate::upkeep::Reply::Put { id, .. } => Some((*id, state.clone())), _ => None },
                _ => None,
            };
            if let Some((id, sent)) = wrote {
                let held = w.nodes[n].told.get(&id).cloned();
                let local = w.net.merge_local(&id, held.as_deref(), &sent).or_else(|| w.net.st.get(&id).cloned());
                if let Some(st) = local {
                    w.nodes[n].lost.remove(&id);
                    if held.as_ref() != Some(&st) {
                        w.nodes[n].told.insert(id, st.clone());
                        if w.nodes[n].subs.contains(&id) {
                            let (_, out) = crate::node::notified(&mut w.nodes[n].h, id, &st);
                            emit(&mut w.nodes[n].outbox, out);
                        }
                    }
                }
            }
            if TRACING.with(|t| t.get()) && !matches!(io, Io::Get { .. }) {
                let after: Vec<[u8; 32]> = all_ops(w, &w.net.st).iter().map(|(_, o)| hash_of(o)).collect();
                let gone: Vec<String> = before.iter().filter(|h| !after.contains(h)).map(|h| hex(&h[..4])).collect();
                let new: Vec<String> = after.iter().filter(|h| !before.contains(h)).map(|h| hex(&h[..4])).collect();
                if !gone.is_empty() || !new.is_empty() {
                    eprintln!("write by {} at w{}: {:?} new {new:?} GONE {gone:?}", (b'A' + n as u8) as char, identity::upkeep_wakeups(&w.nodes[n].h), r);
                } else if std::env::var("SIM_TRACE_WRITES").is_ok() {
                    eprintln!("wrote by {} at w{}: {:?}", (b'A' + n as u8) as char, identity::upkeep_wakeups(&w.nodes[n].h), r);
                }
            }
            r
        }
    };
    let node = &mut w.nodes[n];
    match reply {
        Reply::Got { id, state } => {
            if TRACING.with(|t| t.get()) {
                let seq = state.as_ref().and_then(|s| w.net.params.get(&id).and_then(|p| craftec_tail_contract::read(p, s)).and_then(|(_, t)| t).map(|t| t.signed.seq));
                eprintln!("got by {} at w{}: {} {} seq {seq:?}{}", (b'A' + n as u8) as char, identity::upkeep_wakeups(&node.h), hex(&id[..4]), if state.is_some() { "state" } else { "NONE" }, if stale { " (stale)" } else { "" });
            }
            if matches!(io, Io::Get { subscribe: true, .. }) {
                crate::door::subscribed(&mut node.h, &id, true);
                node.subs.insert(id);
            }
            if let Some(st) = &state {
                node.told.insert(id, st.clone());
            }
            if let Some((_, _, out)) = crate::node::got(&mut node.h, id, state) {
                emit(&mut node.outbox, out);
            }
        }
        Reply::Put { id, ok } => {
            emit(&mut node.outbox, crate::node::put(&mut node.h, id, ok).1);
            emit(&mut node.outbox, crate::node::follow(&mut node.h));
        }
        Reply::Updated { id, ok } => emit(&mut node.outbox, crate::node::updated(&mut node.h, id, ok).1),
    }
}

thread_local! {
    /// I-q: each node run's output past freenet's limit — its operations (`door::ops_of`), the most so far.
    pub(crate) static OVER_OPS: std::cell::RefCell<(usize, usize)> = const { std::cell::RefCell::new((0, 0)) };
}
/// A RUN's OUTPUT, into its node's outbox — under the network's 100 ms rule (FOUNDATION "A WRITE IS SPACED"; freenet
/// 0.2.146 `node.rs:1763-1772`): a run's output leaves together, so a SECOND UPDATE of one contract in it reaches the
/// receiving peer within 100 ms of the first and is DROPPED there — answered ok to its sender (its own node took it),
/// never applied to the network (`testnet::DROPPED`), never repaired. Always on: it is how the network is
/// (`SIM_NO_UPDATE_DROP=1`: off).
pub(crate) fn emit(outbox: &mut Vec<Io>, out: Vec<Io>) {
    let ops: usize = out.iter().map(crate::door::ops_of).sum();
    if ops > crate::door::MAX_OPS_PER_RUN {
        OVER_OPS.with(|o| {
            let mut o = o.borrow_mut();
            o.0 += 1;
            o.1 = o.1.max(ops);
        });
    }
    if std::env::var("SIM_NO_UPDATE_DROP").is_ok() {
        return outbox.extend(out);
    }
    let mut sent = BTreeSet::new();
    if TRACING.with(|t| t.get()) && std::env::var("SIM_TRACE_WRITES").is_ok() {
        for x in &out {
            match x {
                Io::Put { code, params, .. } => eprintln!("  emit PUT {code:?} {}", hex(&params[..4.min(params.len())])),
                Io::Update { id, delta } => eprintln!("  emit UPDATE {} {}B", hex(&id[..4]), delta.len()),
                Io::Get { .. } => {}
            }
        }
    }
    for x in out {
        match x {
            Io::Update { id, delta } if !sent.insert(id) => { if std::env::var("SIM_DUP_BT").is_ok() { eprintln!("DUP UPDATE {}: {}", hex(&id[..4]), std::backtrace::Backtrace::force_capture()); } outbox.push(Io::Update { id, delta: [crate::testnet::DROPPED, &delta[..]].concat() }) }
            x => outbox.push(x),
        }
    }
}

/// QUIESCENCE: every ask answered in order, no fault; every node notified and woken; until nothing moves.
pub(crate) fn settle(w: &mut World, people: &People, count: &mut Count, removals: &[[u8; 32]]) {
    let mut rng = Rng::new(7);
    // (At rest once QUIET-in-a-row passes moved nothing — past a stalled round's wake-ups and the door's letting go.)
    const QUIET: usize = 8;
    let mut quiet = 0;
    for _ in 0..120 {
        let before = w.net.st.clone();
        let mut guard = 0;
        while let Some(n) = (0..w.nodes.len()).find(|&i| !w.down.contains(&i) && !w.nodes[i].outbox.is_empty()) {
            let io = w.nodes[n].outbox.remove(0);
            deliver(w, n, io, false, &mut rng);
            check_step(w, people, count, removals);
            guard += 1;
            assert!(guard < 20_000, "quiescence ends");
        }
        for n in (0..w.nodes.len()).filter(|i| !w.down.contains(i)).collect::<Vec<_>>() {
            notify(w, n);
            wake(w, n);
        }
        if w.net.st == before {
            quiet += 1;
            if quiet == QUIET {
                return;
            }
        } else {
            quiet = 0;
        }
    }
    count.violations.push("quiescence never reached in 120 passes".into());
}
