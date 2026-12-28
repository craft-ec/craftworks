//! BLOCKS ASKED FOR: the GET queue and its window, blocks asked `Held`, and GETs nobody needs any more.

use super::*;

impl Page {
    /// Ask `Held` about `id` at the next flush (sdk#455). One already in a batch in flight joins it there.
    pub(crate) fn ask_held(&mut self, id: Cid) {
        self.held_asks.insert(id);
    }

    /// Is `id` in a `Held` batch on the wire? Read from the batches' own ops: the one record of their ids.
    pub(crate) fn held_in_flight(&self, id: &Cid) -> bool {
        self.deadlines.iter().any(|(w, d)| matches!(w, Waiting::Held(_)) && matches!(&d.op, Op::AskHeld { ids, .. } if ids.contains(id)))
    }

    /// THE HELD FLUSH (sdk#455): every id asked since the last one goes out in batches of up to
    /// `signer_proto::MAX_HELD`, ONE op each, through `send` (its deadline, backoff and re-send: rules 5 and 7). An id
    /// a batch in flight already asks JOINS it (the one check): that batch's answer is its answer.
    pub(crate) fn flush_held(&mut self) {
        let asks: Vec<Cid> = std::mem::take(&mut self.held_asks).into_iter().filter(|id| !self.held_in_flight(id)).collect();
        for ids in asks.chunks(signer_proto::MAX_HELD) {
            self.next_held_batch = self.next_held_batch.wrapping_add(1);
            let batch = self.next_held_batch;
            self.send(Waiting::Held(batch), Op::AskHeld { batch, ids: ids.to_vec() });
        }
    }

    /// Not there YET is the ordinary answer to an early ask: ask again on a doubling backoff, and only after
    /// HELD_ABSENTS in a row put it again -- never at the speed of the answers.
    pub(crate) fn held_absent(&mut self, id: Cid, now: u64) {
        let absents = self.held_again.get(&id).map_or(0, |(_, n)| *n) + 1;
        // Read (and, gone, counted) only when it is due to be put again: the one re-PUT from page memory (sdk#411).
        let bytes = if absents >= HELD_ABSENTS { self.engine.reput_bytes(&id) } else { None };
        if let (true, Some(bytes)) = (absents >= HELD_ABSENTS, bytes) {
            self.held_again.remove(&id);
            self.put_again.insert(id, bytes);
        } else {
            // A block this page has no bytes for (a FOREIGN member it only asks about, safety gap class 2)
            // is never put from here: it is asked again, for as long as it takes (rule 7).
            let wait = (BACKOFF_MS << absents.min(16)).min(rto::RTO_MAX_MS as u64);
            self.held_again.insert(id, (now + wait, absents));
        }
    }

    /// GETs on the wire (parked ones are not).
    pub(crate) fn gets_in_flight(&self) -> usize {
        self.deadlines.iter().filter(|(k, d)| matches!(k, Waiting::Get(_)) && d.sent && d.lane == Lane::Interactive).count()
    }

    /// A GET's answer: [`Page::answered`], and which attempt it answered.
    /// A LOST GET (timed out, its re-send queued for a place: sdk#345) is
    /// still asked: a late answer to an earlier send answers it, and its
    /// queued re-send is dropped. It held no place and is no RTO sample.
    pub(crate) fn answered_get(&mut self, id: Cid) -> Option<u32> {
        // The key's first answer since a re-ask past B: a later one, when nothing waits, is the overlap's.
        let waited = self.deadlines.contains_key(&Waiting::Get(id)) || self.get_queue.contains(&id);
        match self.reasked.get_mut(&id) {
            Some((_, once)) if waited => *once = true,
            Some((_, true)) => {
                self.reasked.remove(&id);
                self.answer_after_reask(id);
                return None;
            }
            _ => {}
        }
        if let Some(d) = self.deadlines.get(&Waiting::Get(id)) {
            // On the wire: `answered` takes the Karn sample and opens the
            // window, which a queued GET must not do.
            let attempt = d.attempt;
            self.answered(&Waiting::Get(id))?;
            self.drop_get(id);
            return Some(attempt);
        }
        let attempt = self.get_queue.contains(&id).then(|| self.attempt_of.get(&Waiting::Get(id)).copied()).flatten()?;
        self.drop_get(id);
        Some(attempt)
    }

    /// A SECOND answer for a GET re-asked past the node's bound, when nothing waits on its key (sdk#447): the stalled
    /// earlier node GET answered too. Dropped, and counted -- the observable that moves B if it is ever non-trivial.
    pub(crate) fn answer_after_reask(&self, id: Cid) {
        if let Some(rec) = &self.rec {
            use instrument::{vocab::DropReason, Entry, Event, Key, OpId, Probe};
            let entry = Entry { key: Key::DroppedMsgs, value: DropReason::AnsweredAfterReask.code() };
            rec.event(Event::Counter { site: op_site(&Waiting::Get(id)), op: OpId::NONE, entry });
        }
    }

    /// A GET ENDS: THE one definition of that. It leaves every holder a GET
    /// has -- its deadline (on the wire or parked), the attempt its re-send
    /// would continue from, and its place in the window's queue. An answer,
    /// a withdrawal and a block the page already holds all end a GET here.
    pub(crate) fn drop_get(&mut self, id: Cid) {
        let ended = self.end(&Waiting::Get(id), End::Withdrawn);
        self.attempt_of.remove(&Waiting::Get(id));
        self.get_queue.retain(|q| *q != id);
        // A GET ended while ON THE WIRE held a place in the window: the next
        // queued GET takes it. Only an ANSWER grows the window (`answered`);
        // an end frees the place it held. Without this a read whose silent
        // block was rebuilt from its group ended that GET and left the GETs
        // queued behind it stranded, with nothing in flight to free a place
        // (sdk#321: at m = 8 a race queues past the window).
        if ended.is_some_and(|d| d.sent) {
            self.fill_gets();
        }
    }

    /// The node ANSWERED a GET without the block (NotFound, or bytes that are
    /// not its id): the GET stays pending on its own deadline, sent again at
    /// the same backoff a silent one would be (rule 7: retry until answered),
    /// never at the speed of the answers.
    pub(crate) fn park_get(&mut self, id: Cid, attempt: u32) {
        self.park(Waiting::Get(id), Op::Get { id }, attempt);
    }

    /// GETs waiting on the window take the places that are free.
    pub(crate) fn fill_gets(&mut self) {
        while let Some(id) = self.get_queue.front().copied() {
            if self.gets_in_flight() >= self.window.size() {
                break;
            }
            self.get_queue.pop_front();
            self.send(Waiting::Get(id), Op::Get { id });
        }
    }

    /// Supersede the engine's read `req` if it has made no progress
    /// ([`engine::Engine::supersede_read`]); the GETs only it needed end with
    /// it. Whether it was.
    pub fn supersede_read(&mut self, req: engine::read::ReqId) -> bool {
        match self.engine.supersede_read(req) {
            // Its effects are the engine's net withdrawal (`Effect::Unwanted`), carried like any step's (W6).
            Some(fx) => {
                self.carry_out(fx);
                self.end_unneeded_gets();
                true
            }
            None => false,
        }
    }

    /// A GET for a block the page now HOLDS ends at once -- its deadline, its re-ask backoff and the engine's entry go
    /// together -- rather than being re-sent at its next timeout for ever (sdk#303): a member rebuilt from its group,
    /// which the node never answered. (A GET the engine WITHDREW ends where its `Effect::Unwanted` is carried out:
    /// OP-LIFE's engine-withdraw, door 1; this is door 2.)
    ///
    /// A GET still in `deadlines` would also keep `waiting()` true and count as "not answering". An answer that
    /// comes later answers no GET and is ignored, like any answer to a wait that has ended.
    pub(crate) fn end_unneeded_gets(&mut self) {
        let ended: Vec<Cid> = self
            .deadlines
                .keys()
                .filter_map(|w| match w {
                    Waiting::Get(id) => Some(*id),
                    _ => None,
                })
                .chain(self.get_queue.iter().copied())
                .chain(self.bg_queue.iter().filter_map(|(w, _)| match w {
                    Waiting::Get(id) => Some(*id),
                    _ => None,
                }))
                // A held block's GET ends -- unless an AUDIT waits on it: only the node's answer serves an audit (W7).
                .filter(|id| self.engine.blocks().get(id).is_some() && !self.engine.readers_of(id).audits)
            .collect();
        for id in ended {
            self.drop_get(id);
            // Its readers are SERVED from the held bytes, as the FetchBlock arm serves them (a LOCAL landing): ending the
            // GET alone left a read that began waiting on the block after it was rebuilt parked for ever (sdk#479: a
            // whole-tree read over a tree with lost blocks stalled on the member it had just rebuilt).
            if self.engine.readers_of(&id).any() {
                if let Some(bytes) = self.engine.blocks().get(&id).map(<[u8]>::to_vec) {
                    let more = self.engine.step(Event::BlockLanded { id, bytes });
                    self.carry_out(more);
                }
            }
        }
    }
}
