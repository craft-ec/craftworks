//! PAGES: an old build's that still decides, and this build's that asks its node.

use super::*;

/// AN OLD-BUILD PAGE (v462) of account `i` decides on its OWN picture — the network now, or a stale view of it — and
/// writes what it decided into its device's key operations: the reconcile (adds, removals, entering by itself, one key
/// change), or now and then a key change of its own. Valid operations: signed by its member, each add and removal by
/// its act. A put-out account's page writes nothing.
fn old_page(w: &mut World, people: &People, rng: &mut Rng, i: usize) {
    let list = roster(w, people);
    if !list.contains(&people.did(i)) {
        return;
    }
    // (Its view: the network now, or as it stood a while ago.)
    let mut view = w.net.st.clone();
    if rng.chance(40) {
        for (id, hist) in &w.net.history {
            if hist.len() > 1 {
                view.insert(*id, hist[rng.below(hist.len())].clone());
            }
        }
    }
    let check = truth(w, people);
    let mut g = groups::Group::empty(&SPACE, people.0[i].bee());
    let ops: Vec<Vec<u8>> = all_ops(w, &view).into_iter().map(|(_, o)| o).collect();
    g.merge_all(&ops, &check);
    let cards: Vec<groups::Card> = (0..4).map(|j| (people.did(j), people.member(j), people.0[j].bee().leaf_key().to_bytes())).collect();
    let (ins, outs) = (acts_of(w, true), acts_of(w, false));
    let listed = |d: &str| list.iter().any(|x| x == d);
    if g.put_out(&cards, &listed, &outs) {
        return;
    }
    // (ITS WRITE PATH SENDS ITS OWN MARK — a v463/v464 page's `generationToWrite`: a generation its own tree reaches,
    // here the oldest, as if it reached this build's identity. Refused (`NodeOnly`), the mark untouched — I-h.)
    if let Some((n, _)) = g.generations().first().copied() {
        old_page_marks(w, i, n);
    }
    let seed: [u8; 32] = blake3::derive_key("sim old page", &rng.next().to_le_bytes());
    let mut new = g.reconcile(&cards, &listed, &ins, &outs, seed).ops;
    if new.is_empty() && g.placed() && rng.chance(30) {
        if let Ok(op) = g.rotate_seeded(seed) {
            new.push(op);
        }
    }
    if new.is_empty() {
        return;
    }
    page_write(w, i, &new);
}
/// AN OLD PAGE SENDS ITS MARK (`Request::EpochWrite`, generation `n`) to its node's identity: refused, the mark as it was
/// — else recorded (I-h). (The negative control `PageMarks`: the identity before 3a, which took it — `write_epoch`.)
fn old_page_marks(w: &mut World, i: usize, n: u64) {
    let node = &mut w.nodes[i];
    let before = identity::latest_epoch(&node.h, &node.member, SPACE);
    let a = identity::serve(&mut node.h, Request::EpochWrite { space: Some(SPACE), epoch: Some(n) }, [9u8; 32]);
    if CONTROL.with(|c| c.get()) == Control::PageMarks {
        identity::write_epoch(&mut node.h, &node.member, Some(SPACE), Some(n));
    }
    let after = identity::latest_epoch(&node.h, &node.member, SPACE);
    if after != before || a != identity::Answer::Refused(identity::Why::NodeOnly) {
        w.page_marks_moved.push(format!("{}'s page sent mark {n}: answered {a:?}, the mark {before:?} → {after:?}", letter(i)));
    }
}
/// A PAGE's WRITE of key operations (`new`) into its device's feed — the one its node writes — absorbing that feed as it
/// is now on the network, signed through its identity's fork guard as `Request::Sign` signs a page's step (past a step
/// the guard signed and the feed does not hold: `tail_skip`, a whole state). Whether it was written.
pub(crate) fn page_write(w: &mut World, i: usize, new: &[Vec<u8>]) -> bool {
    let name = table::table_name(&SPACE, "pub-keyops");
    let member = w.nodes[i].member;
    let mut o = data::Open::new(TAIL, &member, &name);
    o.public = true;
    assert!(o.absorb(&w.net.st[&o.id_bytes()]));
    o.on_network = true;
    let rows: Vec<(Vec<u8>, Vec<u8>)> = new.iter().enumerate().map(|(n, op)| (craftworks_rules::members::keyop_key(op).into_bytes(), craftworks_feed::envelope((member, o.writer.seq() + 1 + n as u64), None, Some(hex(op).as_bytes())))).collect();
    let step = o.prepare_rows(&rows).unwrap();
    let Ok(io) = crate::write::signed_with(&mut w.nodes[i].h, &member, &mut o, step, identity::upkeep_sign_space) else { return false };
    w.net.answer(&io);
    // (ITS COPY PUT BESIDE IT, by the page — storage's `step`, at once: never left to its node's next run.)
    w.net.put_tail_copy(&o);
    page_lands(w, i, &o.id_bytes());
    // (A STEP ITS IDENTITY SIGNED FOR A PAGE — `Request::Sign` notes it, and the page's next request hands it to the node
    // (`node::page_asked`: its copy let go, the rounds that read it begun again, G2c 3b). This path signs through the
    // node's signer, so it says the same here. Sim re-key seed 192 at 1000 seeds, G2c 3c/3d.7: an old tab's key change
    // of A's own feed, unsubscribed there, never began A's round again — A never held the generation it made.)
    {
        let id = o.id_bytes();
        let h = &mut w.nodes[i].h;
        let mut io = crate::upkeep::notified_by(h, &id);
        io.extend(crate::account_round::notified(h, &id));
        let out = crate::node::pump(h, io);
        let out = crate::door::metered(h, out);
        emit(&mut w.nodes[i].outbox, out);
    }
    for op in new {
        w.page_ops.insert(hash_of(op));
    }
    true
}

/// A PAGE's WRITE LANDS ON ITS OWN NODE FIRST (node `i`'s page wrote `id`): a client UPDATE or PUT is merged by that node
/// and tells its local subscribers, its delegate among them (`executor_impl.rs:2376-2414`) — never a push lost THERE
/// (the faults' drops are pushes between nodes). (Sim re-key seed 461, join seed 129 at 1000 seeds, G2c 3c/3d.7: A's node
/// held its own feed — its acts — below the step its own page wrote, "pushed" to it and dropped; nothing ran its round
/// again at rest.)
pub(crate) fn page_lands(w: &mut World, i: usize, id: &[u8; 32]) {
    let Some(st) = w.net.st.get(id).cloned() else { return };
    let node = &mut w.nodes[i];
    node.lost.remove(id);
    if node.subs.contains(id) && node.told.get(id) != Some(&st) {
        node.told.insert(*id, st.clone());
        let (_, out) = crate::node::notified(&mut node.h, *id, &st);
        emit(&mut node.outbox, out);
    }
}

/// What a run counted.
#[derive(Default)]
pub(crate) struct Count {
    pub(crate) steps: usize,
    pub(crate) checks: usize,
    pub(crate) violations: Vec<String>,
    /// The invariants already found violated in this run (each said once, at its first step).
    pub(crate) found: BTreeSet<&'static str>,
}
impl Count {
    pub(crate) fn once(&mut self, inv: &'static str, v: String) {
        if self.found.insert(inv) {
            self.violations.push(v);
        }
    }
}

/// ONE ACTION of the scheduler on node `n`'s outbox, or a wake-up, a notification, an old page's decision.
pub(crate) fn act(w: &mut World, people: &People, rng: &mut Rng, faults: bool) {
    let r = rng.below(100);
    let up: Vec<usize> = (0..w.nodes.len()).filter(|i| !w.down.contains(i)).collect();
    let pending: Vec<usize> = up.iter().copied().filter(|&i| !w.nodes[i].outbox.is_empty()).collect();
    if r < 10 || pending.is_empty() && r < 70 {
        wake(w, up[rng.below(up.len())]);
    } else if r < 22 || pending.is_empty() {
        notify(w, up[rng.below(up.len())]);
    } else if r < 28 {
        let open: Vec<usize> = up.iter().copied().filter(|&i| w.pages_open[i]).collect();
        if !open.is_empty() {
            let i = open[rng.below(open.len())];
            // (An open page: THIS build's asks its node to decide in its request (`Request::Decide`) and answers the reads
            // it waits on — it decides nothing (G2c 3b); an OLD BUILD's (v465 and before, during the rollout) decides beside
            // its node on its own picture.)
            if w.old_build[i] {
                old_page(w, people, rng, i);
            } else {
                let before = w.net.st.clone();
                page_decides(w, rng, i);
                if w.net.st != before {
                    let changed = w.net.st.iter().filter(|(id, st)| before.get(*id) != Some(*st)).count() + before.keys().filter(|id| !w.net.st.contains_key(*id)).count();
                    w.stub_wrote.push(format!("{}'s page (this build) changed {changed} contract(s) itself", letter(i)));
                }
            }
        }
    } else {
        let n = pending[rng.below(pending.len())];
        let k = rng.below(w.nodes[n].outbox.len());
        let f = if faults { rng.below(100) } else { 0 };
        if w.slow_files == Some(n) && files_write(w, n, &w.nodes[n].outbox[k]) {
            // SLOW: its files' writes to the back, every time (`World::slow_files`).
            let io = w.nodes[n].outbox.remove(k);
            w.nodes[n].outbox.push(io);
        } else if f >= 65 && f < 80 {
            // DELAYED: to the back.
            let io = w.nodes[n].outbox.remove(k);
            w.nodes[n].outbox.push(io);
        } else if f >= 80 && f < 87 && matches!(w.nodes[n].outbox[k], Io::Get { .. }) {
            // A READ DROPPED: never answered (the door lets it go after its wake-ups; the stalled round runs again). A
            // write is never dropped here — delayed, it lands late (the plan's scheduler: the door's backoff asks a read
            // again; a write's answer is the host's).
            w.nodes[n].outbox.remove(k);
        } else {
            let io = w.nodes[n].outbox.remove(k);
            deliver(w, n, io, f >= 87, rng);
        }
    }
}
/// A PAGE ASKS ITS NODE TO DECIDE (`Request::Decide`, in its request — G2c phase 2), now and then as about to write —
/// the node reads for its round itself (ONE READ PATH).
pub(crate) fn page_decides(w: &mut World, rng: &mut Rng, n: usize) {
    // (An UPLOAD into a space whose files hold no salt yet — G2c 4a: the page asks its node for the first; this build's
    // pages only.)
    let salt = w.unsalted && !w.old_build[n] && w.salt_asker.is_none_or(|a| a == n) && rng.chance(25);
    let why = if salt { identity::DECIDE_SALT } else if rng.chance(40) { identity::DECIDE_WRITE } else { identity::DECIDE_LOOK };
    w.salt_asked |= salt;
    let stir: [u8; 32] = blake3::derive_key("sim page stir", &rng.next().to_le_bytes());
    let app = [9u8; 32];
    let node = &mut w.nodes[n];
    let a = identity::serve(&mut node.h, Request::Decide { space: Some(SPACE), stir, why }, app);
    assert!(matches!(a, identity::Answer::Decided { .. }), "a page's Decide is answered Decided: {a:?}");
    let out = crate::node::page_asked(&mut node.h);
    emit(&mut node.outbox, out);
    // (A WRITE: sealed with what the identity holds now — the node's mark; the page computes and sends none. None: the
    // write refused for now, as `storage` refuses it.)
    if why == identity::DECIDE_WRITE {
        let node = &w.nodes[n];
        w.page_writes.0 += 1;
        if identity::latest_epoch(&node.h, &node.member, SPACE).is_some() {
            w.page_writes.1 += 1;
        }
    }
}
/// A page asking its node to decide, LOOKING (no write).
pub(crate) fn page_looks(w: &mut World, n: usize) {
    let app = [9u8; 32];
    let node = &mut w.nodes[n];
    let a = identity::serve(&mut node.h, Request::Decide { space: Some(SPACE), stir: [0x5A; 32], why: identity::DECIDE_LOOK }, app);
    assert!(matches!(a, identity::Answer::Decided { .. }), "a page's Decide is answered Decided: {a:?}");
    let out = crate::node::page_asked(&mut node.h);
    emit(&mut node.outbox, out);
}
/// I-r: each node up, since `since` (its sequence when the space became one it only knows of): its latest word `listed`
/// where the list names its account (the owner's too), and never `listed` where it does not.
pub(crate) fn known_judged(w: &World, people: &People, since: &[u64]) -> Option<String> {
    let listed = roster(w, people);
    for (i, n) in w.nodes.iter().enumerate().filter(|(i, _)| !w.down.contains(i)) {
        let words: Vec<_> = identity::upkeep_decided(&n.h, &n.member).into_iter().filter(|d| d.space == SPACE && d.seq > since[i] && [craftworks_rules::steps::LISTED, craftworks_rules::steps::NOT_LISTED].contains(&d.step.as_str())).collect();
        let last = words.iter().max_by_key(|d| d.seq).map(|d| d.step.clone());
        if i == 0 || listed.contains(&people.did(i)) {
            if last.as_deref() != Some(craftworks_rules::steps::LISTED) {
                return Some(format!("node {} — its account on the list — said {last:?}, not `listed`", letter(i)));
            }
        } else if words.iter().any(|d| d.step == craftworks_rules::steps::LISTED) {
            return Some(format!("node {} — its account not on the list — said `listed`", letter(i)));
        }
    }
    None
}
