//! THE NODE'S ANSWERS: what each one means for the op that waited on it.

use super::*;

impl Page {
    /// Something arrived.
    pub fn answer(&mut self, a: Answer, now: Ms) {
        let now = now.0;
        self.now = now;
        match a {
            Answer::NotSent { op, why } => {
                // WHICH WAIT AN OP HAS is stated once: the deadline `send`
                // recorded for it (an op alone does not say -- a head read
                // is sent for five different waits). Every wait on this op
                // ends; there is no kind for which nothing does.
                let ended: Vec<Waiting> = self.deadlines.iter().filter(|(_, d)| d.op == op).map(|(w, _)| w.clone()).collect();
                for w in &ended {
                    self.answered(w);
                }
                // A site's publication waits on nothing else: it ENDS, named (every publication ends).
                for w in &ended {
                    if let Waiting::Sign(Label::Site(app)) | Waiting::Update(Label::Site(app)) | Waiting::ReadBack(Label::Site(app)) = w {
                        self.life_on(&Label::Site(app.clone()), Ev::NodeRefused(format!("not sent: {why}")));
                    }
                }
                self.say(instrument::Site::of("page::said::not-sent"), format!("not sent: {why}"));
            }
            Answer::SiteRefused { app, said } => {
                if self.answered(&Waiting::Update(Label::Site(app.clone()))).is_some() {
                    self.life_on(&Label::Site(app), Ev::NodeRefused(format!("the node refused the site's PUT: {said}")));
                }
            }
            Answer::SiteUnreadable { app, said } => {
                if self.answered(&Waiting::ReadBack(Label::Site(app.clone()))).is_some() {
                    self.life_on(&Label::Site(app), Ev::NodeRefused(said));
                }
            }
            Answer::AppPutOk(key) => {
                if self.answered(&Waiting::PutApp(key.clone())).is_some() {
                    if let Some(p) = self.app_puts.get_mut(&key) {
                        p.0 = AppPut::Put;
                    }
                }
            }
            Answer::AppPutRefused { key, said } => {
                if self.answered(&Waiting::PutApp(key.clone())).is_some() {
                    if let Some(p) = self.app_puts.get_mut(&key) {
                        p.0 = AppPut::Refused(said);
                    }
                }
            }
            Answer::PutOk(id) => {
                if self.answered(&Waiting::Put(id)).is_none() && self.confirmed.contains(&id) {
                    return; // a second answer to a re-sent PUT
                }
                self.put_again.remove(&id);
                // A repaired block's PUT is done: it confirms nothing (the architect's (b)); it is counted put back.
                if self.repair_puts.contains(&id) {
                    self.repairs_acked.insert(id);
                    return;
                }
                match self.path {
                    PutPath::Page => self.confirm(id),
                    // An answer is not a confirmation on this path: ask.
                    PutPath::Wrapper => self.ask_held(id),
                }
            }
            Answer::Held { batch, present } => {
                let Some(Op::AskHeld { ids, .. }) = self.answered(&Waiting::Held(batch)) else { return };
                // Past the end of a SHORT answer: UNKNOWN, asked again -- never taken for absent or present. The
                // signer broke its own frame (1:1), so it is counted and recorded, and loud in debug.
                let short = ids.len().saturating_sub(present.len());
                for (i, id) in ids.into_iter().enumerate() {
                    match present.get(i) {
                        Some(true) => {
                            self.held_again.remove(&id);
                            self.confirm(id);
                        }
                        // Absent, and still waited on: asked again (the backoff). Nobody waits on it any more (a
                        // withdrawn block a batch in flight still carried): the ask ends here.
                        Some(false) if self.engine.awaits_confirmation(&id) => self.held_absent(id, now),
                        Some(false) => {
                            self.held_again.remove(&id);
                        }
                        None => {
                            self.held_asks.insert(id);
                        }
                    }
                }
                if short > 0 {
                    self.record_short_held(short);
                    debug_assert!(false, "a Held answer for batch {batch} was {short} short of its op");
                }
            }
            Answer::PutRefused { id, transient } => {
                let Some(op) = self.answered(&Waiting::Put(id)) else { return };
                if transient {
                    if let Op::Put { bytes, .. } = op {
                        self.put_again.insert(id, bytes);
                    }
                } else if self.repair_puts.remove(&id) {
                    // A REPAIR's PUT rejected (sdk#433): dropped, and counted -- never silently.
                    self.repairs_rejected += 1;
                } else {
                    // FINAL (sdk#433): the node's Block contract refused these bytes; never put again.
                    self.step(Event::PutRejected(id));
                }
            }
            Answer::Got { id, bytes } => {
                // The node SERVED this block (verified), whether or not a GET still waits on the answer: REPAIR's
                // report counts a put-back of a block the node had as a re-put, never as a repair (sdk#479). Served
                // BEFORE any repair PUT of it: a silent GET answered after the put-back landed is the repair's own
                // bytes coming back (measured live: 5 of 6 lost blocks read that way).
                if engine::read::matches_id(&id, &bytes) && !self.repair_puts.contains(&id) && !self.repairs_acked.contains(&id) {
                    self.served_seen.insert(id);
                }
                let Some(attempt) = self.answered_get(id) else { return };
                // Verified BEFORE it joins the page's memory: a block that is
                // not its id is not kept, and the engine hears a miss.
                let good = engine::read::matches_id(&id, &bytes);
                if good {
                    self.engine.blocks_mut().insert(id, &bytes);
                } else {
                    // Parked BEFORE the engine hears it: the engine re-asks
                    // inside that step, and must already see the GET pending,
                    // or the re-ask goes out at once.
                    self.park_get(id, attempt);
                }
                self.step(Event::BlockArrived { id, bytes });
            }
            Answer::GetMissed(id) => {
                if let Some(attempt) = self.answered_get(id) {
                    self.missing_seen.insert(id);
                    // A real answer: the engine hears it (a NotFound starts a
                    // repair from the block's group), and the block itself is
                    // asked again on a backoff -- a node that has not got it
                    // YET is the ordinary case, and one that lost it may have
                    // it back from a keeper or a late PUT.
                    // Parked BEFORE the engine hears it: the engine re-asks
                    // inside that step, and must already see the GET pending,
                    // or the re-ask goes out at the speed of the answers
                    // (3,001 GETs in 5 min, measured).
                    self.park_get(id, attempt);
                    self.step(Event::BlockMissed(id));
                }
            }
            Answer::Signer { id, answer: s } => {
                // THE ID decides (SG02): only the answer under the id of the
                // sign in flight is the sign's. Anything else -- another
                // verb's answer, a `Put` (UNATTRIBUTED), or a late answer to a
                // superseded ask -- is not, and must not clear the sign's
                // deadline, or the commit sits un-asked until the engine says
                // Stalled (engineer2's review of sdk#215). The SHAPE check
                // stays as a second guard: under the sign's id, only a sign's
                // kind of answer is taken.
                if !answers_a_sign(&s) {
                    return;
                }
                // Which label's sign it answers: the one whose Sign op on the wire carries this id -- DERIVED from
                // the op, the one record of it (never a stored copy).
                let Some(label) = self.deadlines.iter().find_map(|(w, d)| match (w, &d.op) {
                    (Waiting::Sign(label), Op::Sign { id: sent, .. }) if *sent == id => Some(label.clone()),
                    _ => None,
                }) else {
                    return;
                };
                if self.answered(&Waiting::Sign(label.clone())).is_none() {
                    return; // an answer to a sign request already answered
                }
                self.life_on(&label, Ev::Signer(s));
            }
            // An UPDATE answered: the read that follows decides (F56). Its read-back already done by the pushed state
            // (sdk#378 P3): the UPDATE's wait ended there, so this answer asks nothing more.
            Answer::Updated { label } => {
                if self.answered(&Waiting::Update(label.clone())).is_some() {
                    self.life_on(&label, Ev::Updated);
                }
            }
            // One register read can answer both a recovery read and a
            // read-back: a head is a head, whoever asked.
            // A SITE's read answers only its own read-back: the engine never hears a site (architect).
            Answer::Head { label: Label::Site(app), read } => {
                if self.answered(&Waiting::ReadBack(Label::Site(app.clone()))).is_some() {
                    self.life_on(&Label::Site(app), Ev::SiteRead(read.as_ref()));
                }
            }
            Answer::Head { label: Label::Head, read } => {
                // Below the published-head floor: not yet. A REAL answer (the
                // node is answering, with a copy from before the publish), so
                // it ends each head read it answers -- and adopts nothing:
                // each is PARKED at the one backoff and asked again (a GET with
                // subscribe), as a GET answered without its block is.
                if self.head_floor > 0 && read.as_ref().is_none_or(|r| r.seq < self.head_floor) {
                    let seen = read.as_ref().map(|r| r.seq);
                    let n = self.below_floor.map_or(0, |(_, n)| n);
                    self.below_floor = Some((seen, n + 1));
                    let reads = [Waiting::Warm, Waiting::RecoverHead, Waiting::ReadBack(Label::Head), Waiting::Verify, Waiting::Hint];
                    for w in reads {
                        let Some(attempt) = self.deadlines.get(&w).filter(|d| d.sent).map(|d| d.attempt) else { continue };
                        self.answered(&w);
                        self.park(w, Op::ReadHead { label: Label::Head }, attempt);
                    }
                    return;
                }
                self.last_head_at = self.now;
                let h = read.as_ref().map(|r| (r.seq, r.root()));
                self.last_head = read;
                self.answered(&Waiting::Warm);
                // S1b: the register moved past an old signer's same-seq
                // record, so it signs again.
                if let (Some(at), Some((seq, _))) = (self.old_signer_fork_at, h) {
                    if seq > at {
                        self.old_signer_fork_at = None;
                    }
                }
                if let Some((seq, _)) = h {
                    self.life_on(&Label::Head, Ev::HeadSeen(seq));
                }
                // THE ONE JUDGEMENT (sdk#396): every head read this answer ends acts on this verdict, never on `h`.
                let j = judge(self.last_head.as_ref(), &self.my_records);
                let recover_attempt = self.deadlines.get(&Waiting::RecoverHead).map(|d| d.attempt);
                if self.answered(&Waiting::RecoverHead).is_some() {
                    match &j {
                        Judged::NoHead => {
                            self.step(Event::HeadMissing);
                            self.recovered = true;
                        }
                        Judged::Head(heard) => {
                            self.adopt(*heard, Adopt::Recovery);
                            self.recovered = true;
                        }
                        // The engine's own re-read, mid-commit, shows a head THIS page's record beats: my UPDATE has
                        // not merged there yet. Not adopted (the commit would die for a head about to lose): the
                        // engine's read is asked again at the one backoff, and the read-back owns the landing.
                        Judged::MineWins { .. } => self.park(Waiting::RecoverHead, Op::ReadHead { label: Label::Head }, recover_attempt.unwrap_or(1)),
                    }
                }
                if self.answered(&Waiting::ReadBack(Label::Head)).is_some() {
                    self.head_read(ReadFrom::ReadBack, &j);
                }
                if self.answered(&Waiting::Verify).is_some() {
                    self.head_read(ReadFrom::Verify, &j);
                }
                if self.answered(&Waiting::Hint).is_some() {
                    self.head_read(ReadFrom::Hint, &j);
                }
            }
        }
    }

        /// A block is on the node: the one place `PutConfirmed` comes from.
    pub(crate) fn confirm(&mut self, id: Cid) {
        if self.confirmed.insert(id) {
            self.step(Event::PutConfirmed(id));
            self.release();
        }
    }

    /// A record the signer returned (`Signed`, or `AlreadySigned`: the one it
    /// already made for that prev, under THIS page's key): kept whole for
    /// invariant 2, and by the head it names for the tie-break.
    pub(crate) fn note_record(&mut self, state: &[u8]) {
        self.signer_records.insert(state.to_vec());
        if let Some(h) = HeadRead::from_record(state) {
            self.my_records.insert(h.seq, (h.root(), state.to_vec()));
        }
    }
}
