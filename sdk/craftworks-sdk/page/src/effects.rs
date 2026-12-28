//! ONE ENGINE STEP: an event in, its effects carried out, then the block store brought back under its budget.

use super::*;

impl Page {
    /// EVICT past the budget (sdk#411), at the end of a page step -- never inside one. Least recently used first,
    /// and only what [`Engine::pinned`] does not pin (the one pin rule, given the page's three facts). A block
    /// dropped here is on the node or referenced by nothing; a later need fetches it.
    pub(crate) fn evict(&mut self) {
        let budget = self.engine.params().max_page_block_bytes;
        let bytes = self.engine.blocks().bytes();
        let peak = bytes.max(self.engine.blocks().stats.peak_bytes);
        self.engine.blocks_mut().stats.peak_bytes = peak;
        if bytes <= budget.max(self.engine.blocks().rearm_at) {
            return;
        }
        let order = self.engine.blocks_mut().eviction_order();
        self.engine.blocks_mut().stats.scanned += order.len() as u64;
        // HF: every block a `Held` ask is out for -- backing off, queued for the next batch, or in a batch on the wire
        // (its ids are the batch op's, sdk#455).
        let asked: BTreeSet<Cid> = self
            .held_again
            .keys()
            .chain(self.held_asks.iter())
            .chain(self.deadlines.iter().filter_map(|(w, d)| match (w, &d.op) {
                (Waiting::Held(_), Op::AskHeld { ids, .. }) => Some(ids),
                _ => None,
            }).flatten())
            .copied()
            .collect();
        let pins = self.engine.pins(&engine::PagePins { held_asks: &asked });
        let store = self.engine.blocks();
        let mut over = bytes - budget;
        let mut drop = Vec::new();
        let mut pinned_bytes = 0usize;
        for id in order {
            let len = store.map.get(&id).map_or(0, |s| s.bytes.len());
            if pins.contains_key(&id) {
                pinned_bytes += len;
            } else if over > 0 {
                drop.push(id);
                over = over.saturating_sub(len);
            }
        }
        let blocks = self.engine.blocks_mut();
        for id in &drop {
            blocks.remove(id);
        }
        blocks.rearm_at = if blocks.bytes() > budget { blocks.bytes() + (budget / 16).max(1) } else { 0 };
        blocks.stats.peak_pinned_bytes = blocks.stats.peak_pinned_bytes.max(pinned_bytes);
    }

    pub(crate) fn step(&mut self, ev: Event) {
        // THE WITNESS (COMMIT-LIFE ⁵): a head about to be adopted says, in its
        // ledger, how far THIS page's writes are in it -- whether a commit
        // the engine is about to call dead in fact landed unheard.
        if let Event::HeadConflict { seq, root } | Event::HeadRead { seq, root, .. } = &ev {
            // No read of that head (it came some other way): nothing is
            // witnessed, which is the old rule -- not landed.
            let witness = (self.device != [0; 16])
                .then(|| self.last_read().filter(|r| (r.seq, r.root()) == (*seq, *root)).map(|r| r.witness_of(&self.device, self.engine.committing_seq())))
                .flatten();
            self.engine.set_witness(witness);
            // The §P MARK of the head about to be adopted: the engine's parity
            // scan is Done for a marked head, NotScanned for an unmarked one,
            // and the root's parity the mark lists makes it a group of one.
            let mark = self.last_read().filter(|r| (r.seq, r.root()) == (*seq, *root)).and_then(HeadRead::mark);
            self.engine.set_head_mark(mark);
        }
        // A SAME-SEQ DISPLACEMENT of this page's head: the Server may merge
        // the displaced group, so no cut is made until it has placed it (or
        // decided not to) -- set BEFORE the step that re-derives the queue.
        if let Event::HeadConflict { seq, root } = &ev {
            if self.hold_on_displace && (*seq, *root) != self.published() && *seq == self.published().0 {
                self.engine.hold_cut();
            }
        }
        // The engine has a head once it is TOLD one, whoever tells it: the
        // held writes go the moment it is, onto the tree it now stands on.
        let recovery = matches!(ev, Event::HeadRead { .. } | Event::HeadMissing);
        let fx = self.engine.step(ev);
        self.carry_out(fx);
        self.drop_dead_head();
        self.evict();
        if recovery && !self.engine_has_head {
            self.engine_has_head = true;
            self.last_head_at = self.now;
        }
    }

    pub(crate) fn carry_out(&mut self, fx: Vec<Effect>) {
        for f in fx {
            match f {
                // A VIEW makes no commit op: nothing of it is held, sent or
                // waited on. The door refuses a view's writes first, so this
                // is loud -- a commit on a view is a defect, named.
                Effect::PutBlock { .. } | Effect::UpdateHead { .. } | Effect::PutPack { .. } if self.read_only => {
                    let what = match f {
                        Effect::PutBlock { .. } => "block PUT",
                        Effect::PutPack { .. } => "pack PUT",
                        _ => "head update",
                    };
                    self.say(instrument::Site::of("page::said::read-only-commit"), format!("read-only: a commit's {what} was not made (a view writes nothing but a repair)"));
                }
                Effect::PutBlock { id, ref bytes, ref after } => {
                    // The page is the memory now: the engine keeps no bytes.
                    self.engine.blocks_mut().insert(id, bytes);
                    let after: BTreeSet<Cid> = after.iter().copied().collect();
                    self.held.push((after, f.clone()));
                }
                Effect::UpdateHead { ref after, .. } => {
                    let after: BTreeSet<Cid> = after.iter().copied().collect();
                    self.held.push((after, f.clone()));
                }
                // A queued write's warm-apply block (R-b): kept for reads of
                // the warm root, never put -- its commit puts the same bytes.
                Effect::Keep { id, ref bytes } => {
                    self.engine.blocks_mut().insert(id, bytes);
                }
                // SUPERSEDED (COMMIT-LIFE §P): a later root move re-coded the
                // group this block was in. Its PUT is WITHDRAWN -- no more
                // re-sends, not sent at all if still held back -- because
                // nobody needs it; that is not a cut-off of one somebody does.
                // NOBODY WANTS this block any more (WANTED-LIFE, OP-LIFE's engine-withdraw door 1): its GET ends --
                // queued, on the wire or waiting to re-ask -- and a late answer is not kept.
                Effect::Unwanted { id } => self.drop_get(id),
                Effect::Withdraw { id } => {
                    self.end(&Waiting::Put(id), End::Withdrawn);
                    self.attempt_of.remove(&Waiting::Put(id));
                    // Not asked again; a batch in flight still carrying it asks for its batch-mates too, and its
                    // answer for this id confirms a block nobody waits on (a no-op in the engine).
                    self.held_asks.remove(&id);
                    self.held_again.remove(&id);
                    self.put_again.remove(&id);
                    self.held.retain(|(_, f)| !matches!(f, Effect::PutBlock { id: x, .. } if *x == id));
                }
                // A FOREIGN member of a changed group (safety gap class 2): the node answers for it before BACKED_UP.
                // Known here already (a PUT answered, a Held answered): told at once, no op. Else asked, once.
                Effect::ConfirmHeld { id } => {
                    if self.confirmed.contains(&id) {
                        let more = self.engine.step(Event::PutConfirmed(id));
                        self.carry_out(more);
                    } else {
                        if !self.held_again.contains_key(&id) {
                            self.ask_held(id);
                        }
                        // Not known here: the engine counts it absent and sends more of its group's parity (sdk#416).
                        let more = self.engine.step(Event::HeldUnknown(id));
                        self.carry_out(more);
                    }
                }
                // A block rebuilt from its group goes back to the network by the commit's own PUT (send: the same
                // op, deadline and re-send), unless it is on its way or there already.
                Effect::PutRepaired { id, ref bytes } => {
                    self.engine.blocks_mut().insert(id, bytes);
                    if !self.confirmed.contains(&id) && !self.deadlines.contains_key(&Waiting::Put(id)) && !self.put_again.contains_key(&id) {
                        self.repair_puts.insert(id);
                        self.send(Waiting::Put(id), Op::Put { id, bytes: bytes.clone() });
                    }
                }
                Effect::PutPack { id, .. } => {
                    // No packs in this phase, as the shell refuses them.
                    self.say(instrument::Site::of("page::said::pack-emitted"), "a pack was emitted; packs are off in this phase".into());
                    let more = self.engine.step(Event::PutFailed(id));
                    self.carry_out(more);
                }
                Effect::FetchBlock { id, .. } => {
                    let held = self.engine.blocks().get(&id).map(<[u8]>::to_vec);
                    if let Some(bytes) = held.clone() {
                        // Held here: served from memory -- a LOCAL landing (WANTED-LIFE E2r), never the node's answer.
                        let more = self.engine.step(Event::BlockLanded { id, bytes });
                        self.carry_out(more);
                    }
                    // An AUDIT waits for the NODE's answer, held or not (W7, OP-LIFE E2): its GET still goes.
                    let node_needed = held.is_none() || self.engine.readers_of(&id).audits;
                    // ONE GET per block while one is out: its answer
                    // serves every reader, and its re-send is the RTO's
                    // (with its backoff). A second send here would reset
                    // that clock -- the engine re-asks on every tick and
                    // re-descent, so a silent block was re-sent on every
                    // one of them (2,001 GETs in 5 min, measured).
                    let out_already = self.deadlines.get(&Waiting::Get(id)).is_some_and(|d| !d.withdrawn) || self.get_queue.contains(&id);
                    if node_needed && !out_already {
                        self.send(Waiting::Get(id), Op::Get { id });
                    }
                }
                Effect::ReadHead { .. } => self.send(Waiting::RecoverHead, Op::ReadHead { label: Label::Head }),
                // The node's answer for audit passes (sdk#530): held for the audit to take ([`Page::take_audit_answers`]).
                // REPAIR's own pass (sdk#479) is the engine's, not an audit's: its answers are not handed on.
                Effect::AuditAnswered { id, passes, verdict } => {
                    let passes: Vec<engine::PassId> = passes.into_iter().filter(|p| *p != engine::REPAIR_PASS).collect();
                    if !passes.is_empty() {
                        self.audit_answers.push(AuditAnswer { id, passes, verdict });
                    }
                }
                client => self.client_fx.push(client),
            }
        }
        self.release();
        // Every engine step's effects come through here, so no GET the engine stopped needing outlives the call
        // that stopped needing it (sdk#303).
        self.end_unneeded_gets();
        // Every engine step can change who waits on a fetch: the one place promotion is checked.
        self.promote_joined();
    }

    /// Effects whose `after` set is now confirmed go out, in emitted order.
    pub(crate) fn release(&mut self) {
        let mut i = 0;
        while i < self.held.len() {
            if self.held[i].0.iter().all(|c| self.confirmed.contains(c)) {
                let (_, f) = self.held.remove(i);
                match f {
                    Effect::PutBlock { id, bytes, .. } => {
                        if self.confirmed.contains(&id) {
                            // Already on the node: the engine hears it again.
                            let more = self.engine.step(Event::PutConfirmed(id));
                            self.carry_out(more);
                        } else {
                            // A commit's own now: its answer is the commit's.
                            self.repair_puts.remove(&id);
                            self.send(Waiting::Put(id), Op::Put { id, bytes });
                        }
                    }
                    // A head held across an adopt belongs to a DEAD commit
                    // (its writes were told `Lost`): it is at or behind what
                    // the engine now publishes, and asking for it would name a
                    // prev it does not follow (the model: `NotSuccessor`).
                    Effect::UpdateHead { seq, .. } if seq <= self.engine.published_seq() => {}
                    // A head whose commit was built on a root the engine no
                    // longer publishes is DEAD: a foreign winner was adopted
                    // under it. The engine re-derives the commit on the new
                    // root and emits a new head.
                    Effect::UpdateHead { seq, base, .. } if (seq - 1, base) != self.engine_published() => {}
                    Effect::UpdateHead { seq, root, base, .. } => {
                        // The owed head this one replaces is dead (the engine published it, or adopted over it):
                        // its waits end with it, before this head's own go out under the same labels.
                        self.life_on(&Label::Head, Ev::Owe(Owed { seq, root, base }));
                    }
                    _ => unreachable!("only puts and heads are held"),
                }
                i = 0;
            } else {
                i += 1;
            }
        }
    }
}
