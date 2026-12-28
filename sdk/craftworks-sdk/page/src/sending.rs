//! THE WIRE'S QUEUE: every op's send, its deadline, its re-send, its end, and the recording of each.

use super::*;

impl Page {
    /// The socket was REPLACED (sdk#376): EVERY op on the wire went out on the
    /// socket that is gone -- block GETs, PUTs, the sign, the update, the head
    /// reads and the subscription they carry -- so each is sent again NOW, on
    /// the new one. Not a timeout: nothing was lost on the PATH, so no loss is
    /// recorded, the window is not halved, the RTO does not back off, and the
    /// attempt stays what it was (a re-send is no RTT sample, Karn). Parked
    /// ops (`sent == false`) were not on the wire and keep their backoff. With
    /// no head read among them, a page that has a head reads it now: a GET
    /// with subscribe, the one path, so the new connection is subscribed at
    /// once and not at the 120 s backstop.
    pub fn reconnected(&mut self, now: Ms) {
        self.now = now.0;
        // Re-sent in the order they first queued, and queued anew in it (sdk#390).
        let mut on_wire: Vec<(u32, Waiting)> = self.deadlines.iter().filter(|(_, d)| d.sent && !d.withdrawn).map(|(w, d)| (d.seq, w.clone())).collect();
        on_wire.sort_unstable();
        let mut head_read = false;
        for (_, w) in on_wire {
            let at = self.now + self.backoff(self.deadlines[&w].attempt);
            // The send on the old socket is WITHDRAWN (its answer cannot come), and the re-send is a new send.
            self.record_end(&w, &self.deadlines[&w], End::Withdrawn);
            let seq = self.next_send();
            let d = self.deadlines.get_mut(&w).expect("listed");
            d.at = at;
            d.armed = at;
            d.sent_at = self.now;
            d.resent = true;
            // A new node GET on the new socket: its bound starts again.
            d.silent = false;
            d.seq = seq;
            // Every label's in-flight read is re-sent (each re-subscribes its own register);
            // only an in-flight HEAD read stands in for the fallback below.
            head_read |= matches!(d.op, Op::ReadHead { label: Label::Head });
            self.out.push(d.op.clone());
            self.record_send(&w, &self.deadlines[&w]);
        }
        if !head_read && self.engine_has_head {
            self.last_head_at = self.now;
            self.send(Waiting::Hint, Op::ReadHead { label: Label::Head });
        }
    }

    /// THE ONE CLASS OF AN OP ([`Lane`]): decided here, when it is sent, and stored on its deadline -- with ONE
    /// exception, PROMOTION: an op sent as Background that an INTERACTIVE waiter then joins (an app read needing the
    /// block an audit's GET asked for) is re-classed Interactive, once, where the join is sent ([`Page::send_in`]); it
    /// is never demoted back. Everything is Interactive until background work names its waits here (the observation
    /// tree's, sdk#399; the dashboard audit's, KEEPER §7).
    ///
    /// Promotion is checked where WAITERS change -- after every engine step ([`Page::promote_joined`]) -- not only
    /// where a new send shows up: the engine de-duplicates a joining read (one wait per block), so it may emit no new
    /// fetch for it.
    ///
    /// A stated consequence (the architect): an ON-WIRE GET promoted while the interactive window is full puts the
    /// interactive count one over the window for its lifetime. Accepted: it is a GET the person is now waiting on.
    ///
    /// A WITHDRAWN op, by lane (the architect's ruling): a Background op withdrawn on the wire KEEPS the slot until its
    /// answer or deadline -- the slot is a hard bound promised to the node, which still holds it. The interactive window
    /// does NOT do this: a withdrawn interactive GET frees its window place at once -- the window is the page's
    /// congestion estimate, and every race withdraws its losers at k; holding their places would cut read concurrency,
    /// which is a measurement's decision, not this lane's.
    pub(crate) fn lane_of(&self, w: &Waiting) -> Lane {
        #[cfg(test)]
        if self.test_background.contains(w) {
            return Lane::Background;
        }
        let _ = w;
        Lane::Interactive
    }

    /// PROMOTION where waiters change: every Background op -- queued, or on the wire -- whose class is now
    /// Interactive is re-classed, once: a queued one is sent now as interactive work, an on-wire one moves to the
    /// interactive count and frees the slot. Then the slot takes the next queued Background op.
    pub(crate) fn promote_joined(&mut self) {
        let joined: Vec<Waiting> = self
            .bg_queue
            .iter()
            .map(|(w, _)| w.clone())
            .chain(self.deadlines.iter().filter(|(_, d)| d.sent && d.lane == Lane::Background && !d.withdrawn).map(|(w, _)| w.clone()))
            .filter(|w| self.lane_of(w) == Lane::Interactive)
            .collect();
        for w in joined {
            if let Some(at) = self.bg_queue.iter().position(|(q, _)| *q == w) {
                let (w, op) = self.bg_queue.remove(at).expect("found");
                self.send_in(w, op, Lane::Interactive);
            } else if let Some(d) = self.deadlines.get_mut(&w) {
                d.lane = Lane::Interactive;
            }
        }
        self.pump_background();
    }

    /// An op goes out, due again one RTO from now. A GET waits for a place
    /// in the window.
    pub(crate) fn send(&mut self, w: Waiting, op: Op) {
        let lane = self.lane_of(&w);
        self.send_in(w, op, lane);
    }

    /// Background ops on the wire (parked ones hold no slot): at most one.
    pub(crate) fn background_in_flight(&self) -> usize {
        self.deadlines.values().filter(|d| d.sent && d.lane == Lane::Background).count()
    }

    /// The next queued Background op goes out when the slot is free; one that has meanwhile turned Interactive (a
    /// waiter joined it) goes out as that.
    pub(crate) fn pump_background(&mut self) {
        while self.background_in_flight() == 0 {
            let Some((w, op)) = self.bg_queue.pop_front() else { return };
            let lane = self.lane_of(&w);
            self.send_in(w, op, lane);
        }
    }

    /// Send `w` in `lane`.
    pub(crate) fn send_in(&mut self, w: Waiting, op: Op, lane: Lane) {
        // A WITHDRAWN op wanted again: it is still on the wire, so it is waited on again -- its answer serves. Wanted
        // by an INTERACTIVE waiter, it falls through to PROMOTION below, exactly as a fresh interactive join does (the
        // architect: else an app's read waits behind background work, the case promotion exists for).
        if let Some(d) = self.deadlines.get_mut(&w).filter(|d| d.withdrawn) {
            d.withdrawn = false;
            if lane != Lane::Interactive {
                return;
            }
        }
        // PROMOTION (the one exception to "classed once"): an interactive waiter joining a Background op. Queued, it
        // leaves the background queue and is sent below as interactive work; on the wire, it moves to the
        // interactive count and frees the background slot -- its answer serves the new waiter too.
        if lane == Lane::Interactive {
            self.bg_queue.retain(|(q, _)| *q != w);
            if let Some(d) = self.deadlines.get_mut(&w).filter(|d| d.sent && d.lane == Lane::Background) {
                d.lane = Lane::Interactive;
                self.pump_background();
                return;
            }
        }
        // A send of an op that is PARKED JOINS its wait (the deadline table's (d), the architect and main): the parked
        // deadline and back-off stand, and it goes out, as this op, when that deadline comes due. The rule a GET already
        // follows (`FetchBlock` sends nothing while one is pending); a parked head read waits BECAUSE the register
        // lagged, and sending again at once would make the park's back-off a loop under a lagging register.
        if let Some(d) = self.deadlines.get_mut(&w).filter(|d| !d.sent) {
            d.op = op;
            return;
        }
        // ONE node GET per key (sdk#447): a GET already on the wire -- answered or not, silent or not -- is JOINED, never
        // sent again beside itself. The node does not dedupe client GETs; a second would be a second network fetch.
        if matches!(w, Waiting::Get(_)) && self.deadlines.contains_key(&w) {
            return;
        }
        // ONE BACKGROUND OP ON THE WIRE: behind it, in order. Never in the interactive GET window below.
        if lane == Lane::Background {
            if self.background_in_flight() >= 1 && !self.deadlines.get(&w).is_some_and(|d| d.sent) {
                if !self.bg_queue.iter().any(|(q, _)| *q == w) {
                    self.bg_queue.push_back((w, op));
                }
                return;
            }
        } else if let Waiting::Get(id) = w {
            if self.gets_in_flight() >= self.window.size() && !self.deadlines.contains_key(&w) {
                if !self.get_queue.contains(&id) {
                    self.get_queue.push_back(id);
                }
                return;
            }
        }
        let attempt = self.attempt_of.remove(&w).map_or(1, |a| a + 1);
        self.first_of.entry(w.clone()).or_insert(self.now);
        // PER-OP backoff on top of the shared RTO (TCP backs off per
        // segment): the n-th send of one op waits RTO x 2^(n-1), capped at
        // the RTO's ceiling. The shared RTO alone is pulled back down by every
        // other op's answers, so an op nobody answers was re-sent at that
        // small RTO for ever -- thousands of GETs in five minutes (measured
        // on a silent node once silence stopped ending a read).
        // A FIRST send waits its place in the node's one queue (sdk#390, F61): an RTO for each op on the wire ahead of
        // it, and one for itself. A re-send keeps its backoff.
        // A SILENT GET is no place: the node took it off its client queue when it dispatched it (sdk#447, measured).
        let ahead = self.deadlines.iter().filter(|(k, d)| d.sent && !d.silent && **k != w).count() as u64;
        let at = self.now + if attempt == 1 { queued_wait(self.rto.rto_ms(), ahead) } else { self.backoff(attempt) };
        let seq = self.next_send();
        let d = Deadline { lane, withdrawn: false, at, armed: at, op: op.clone(), sent_at: self.now, attempt, sent: true, resent: false, seq, alone: ahead == 0, silent: false };
        self.record_send(&w, &d);
        // A send still on the wire for the same op is SUPERSEDED by this one: its end is said, never overwritten.
        if let Some(old) = self.deadlines.insert(w.clone(), d) {
            self.record_end(&w, &old, End::Withdrawn);
        }
        self.out.push(op);
    }

    /// The next send's place in the page's send order (the recording's label ordinal).
    pub(crate) fn next_send(&mut self) -> u32 {
        // SATURATES, never wraps: a wrapped send order would reuse early ordinals (instrument v2, the architect).
        self.sends = self.sends.saturating_add(1);
        self.sends
    }

    /// The recording's label for a send, or `None` once the send order has outrun what a label can carry
    /// (`instrument::label::MAX_ORDINAL`): the page then stops labelling, and says so ONCE -- never wraps into
    /// another kind's range.
    pub(crate) fn send_label(&self, seq: u32) -> Option<instrument::Label> {
        let label = instrument::Label::new(instrument::Kind::Request, seq);
        if label.is_none() && !self.rec_overflowed.replace(true) {
            if let Some(rec) = &self.rec {
                use instrument::{vocab::DropReason, Entry, Event, Key, OpId, Probe};
                let entry = Entry { key: Key::DroppedMsgs, value: DropReason::TooLarge.code() };
                rec.event(Event::Counter { site: instrument::Site::of("page::recording"), op: OpId::NONE, entry });
            }
        }
        label
    }

    /// AN OP ENDS: THE one way a deadline leaves (a control counts this crate's removals). What the recording
    /// says of it is decided here, once: answered, timed out, or withdrawn.
    pub(crate) fn end(&mut self, w: &Waiting, how: End) -> Option<Deadline> {
        // A queued Background op that ends never goes out.
        self.bg_queue.retain(|(q, _)| q != w);
        // A BACKGROUND op withdrawn ON THE WIRE keeps the lane's slot: the node still holds it (the architect). It stays
        // in its ONE record, marked withdrawn, until its answer or its deadline. Nothing is recorded yet: it may be
        // wanted again, and then its real end is its end.
        if how == End::Withdrawn {
            if let Some(d) = self.deadlines.get_mut(w).filter(|d| d.sent && d.lane == Lane::Background && !d.withdrawn) {
                d.withdrawn = true;
                return Some(d.clone());
            }
        }
        let d = self.deadlines.remove(w)?;
        // ONE END PER OP, recorded when its entry LEAVES: a still-withdrawn op's (its answer, or its deadline) is the
        // withdrawal; any other op's is how it ended.
        self.record_end(w, &d, if d.withdrawn { End::Withdrawn } else { how });
        Some(d)
    }

    /// Where the recording's offsets count from: the page's clock when the recorder was attached, never 0 and
    /// never the page's own origin (the architect on instrument#14). Coarsened by the vocabulary's rule.
    pub(crate) fn offset(&self, t: u64) -> u64 {
        instrument::vocab::coarsen_ms(t.saturating_sub(self.rec_start))
    }

    /// A SEND: its Request edge, labelled by its place in the send order, and the retry clock it went out on.
    pub(crate) fn record_send(&self, w: &Waiting, d: &Deadline) {
        use instrument::{vocab::coarsen_ms, Dir, Entry, Event, Key, Probe};
        let Some(rec) = self.rec.as_ref().filter(|_| d.seq >= self.rec_from) else { return };
        let Some(id) = self.send_label(d.seq) else { return };
        let site = op_site(w);
        rec.event(Event::Edge { site, dir: Dir::Request, id });
        for entry in [
            Entry { key: Key::Attempts, value: u64::from(d.attempt) },
            Entry { key: Key::OffsetMs, value: self.offset(d.sent_at) },
            Entry { key: Key::ArmedAtMs, value: self.offset(d.at) },
            Entry { key: Key::RtoMs, value: coarsen_ms(self.rto.rto_ms()) },
        ] {
            rec.event(Event::Counter { site, op: id.op(), entry });
        }
    }

    /// An END of an op on the wire (a parked one is not on the wire: its answer was recorded when it came).
    pub(crate) fn record_end(&self, w: &Waiting, d: &Deadline, how: End) {
        use instrument::{Dir, Event, Outcome, Probe};
        let Some(rec) = self.rec.as_ref().filter(|_| d.seq >= self.rec_from) else { return };
        if !d.sent {
            return;
        }
        let Some(id) = self.send_label(d.seq) else { return };
        let site = op_site(w);
        rec.event(match how {
            End::Answered => Event::Edge { site, dir: Dir::Response, id },
            End::TimedOut => Event::Exit { site, op: id.op(), outcome: Outcome::Timeout },
            End::Withdrawn => Event::Exit { site, op: id.op(), outcome: Outcome::Withdrawn },
        });
    }

    /// A `Held` answer SHORT of its op (sdk#455): the signer broke its own frame, so it is recorded -- never silent
    /// (the recording is its one record): `ShortAnswer` at the Held op's site, once per id left unanswered.
    pub(crate) fn record_short_held(&self, short: usize) {
        use instrument::{
            vocab::{DropReason, Key},
            Entry, Event, OpId, Probe,
        };
        let Some(rec) = self.rec.as_ref() else { return };
        for _ in 0..short {
            rec.event(Event::Counter { site: op_site(&Waiting::Held(0)), op: OpId::NONE, entry: Entry { key: Key::DroppedMsgs, value: DropReason::ShortAnswer.code() } });
        }
    }

    /// The wait after the `attempt`-th send of one op: RTO x 2^(attempt-1),
    /// capped at the RTO's ceiling. THE one backoff of a sent op, silent or
    /// answered NotFound.
    pub(crate) fn backoff(&self, attempt: u32) -> u64 {
        (self.rto.rto_ms() << (attempt - 1).min(16)).min(rto::RTO_MAX_MS as u64)
    }

    /// The node ANSWERED `w`, but not with what it waits for (a GET without
    /// its block; a head below the published-head floor, sdk#349): it stays
    /// pending on its own deadline, sent again at the one backoff. PARKED --
    /// not on the wire, so coming due is no timeout: the RTO does not back
    /// off and the window does not halve, because the node IS answering.
    pub(crate) fn park(&mut self, w: Waiting, op: Op, attempt: u32) {
        // THE IMPOSSIBLE CELL (park × parked): only an op on the wire is answered, so only it is parked; a parked
        // deadline here would be an answer to something never asked (the deadline table).
        debug_assert!(self.deadlines.get(&w).is_none_or(|d| d.sent), "park of an op that is already parked: {w:?}");
        let at = self.now + self.backoff(attempt);
        self.attempt_of.insert(w.clone(), attempt);
        let lane = self.deadlines.get(&w).map_or_else(|| self.lane_of(&w), |d| d.lane);
        if let Some(old) = self.deadlines.insert(w.clone(), Deadline { lane, withdrawn: false, at, armed: at, op, sent_at: self.now, attempt, sent: false, resent: false, seq: 0, alone: false, silent: false }) {
            self.record_end(&w, &old, End::Withdrawn);
        }
    }

    /// An ANSWER for `w`: its deadline ends; the answer to a first send into an EMPTY queue is an RTT sample (Karn: a
    /// re-sent call never is; sdk#390: a queued one also times its wait), and a queued first send's answer ends the
    /// back-off without sampling; every first send still on the wire is re-armed; and a GET opens the window.
    /// `None`: nothing was waiting on it.
    pub(crate) fn answered(&mut self, w: &Waiting) -> Option<Op> {
        // The answer to a WITHDRAWN Background op: nobody waits on it -- dropped; its slot frees for the next.
        if self.deadlines.get(w).is_some_and(|d| d.withdrawn) {
            self.end(w, End::Answered);
            self.pump_background();
            return None;
        }
        let d = self.end(w, End::Answered)?;
        self.attempt_of.remove(w);
        self.first_of.remove(w);
        // A QUEUED first send answered: the path answered a call sent once, so the back-off ends (RFC 6298 §5.7) --
        // but its time is its wait in the queue too, so it is no sample (the architect's amendment to sdk#390's (a):
        // under load no op is sent alone, and without this nothing would ever clear the back-off).
        if d.sent && d.attempt == 1 && !d.resent && !d.alone && !d.silent {
            self.rto.answered_queued();
        }
        // A SILENT GET's time is the node's network fetch, not the path: never a sample (sdk#447).
        if d.sent && d.attempt == 1 && !d.resent && d.alone && !d.silent {
            let r = self.now.saturating_sub(d.sent_at);
            // IMPOSSIBLE, so loud: a round trip longer than the page has existed was dated against another clock's
            // origin -- the defect that pinned the RTO at its ceiling for a page's life (sdk#397).
            debug_assert!(r <= self.now.saturating_sub(self.born), "an RTT sample of {r} ms on a page {} ms old: a request was dated against another clock's origin", self.now.saturating_sub(self.born));
            self.rto.sample(r);
            // The sample AS COMPUTED, before anything clamps it (the architect): a wrong clock shows here.
            if let Some(rec) = self.rec.as_ref().filter(|_| d.seq >= self.rec_from) {
                use instrument::{vocab::coarsen_ms, Entry, Event, Key, Probe};
                // Past the last label nothing is recorded -- and nothing else changes: the recording never steers.
                if let Some(id) = self.send_label(d.seq) {
                    let (site, op) = (op_site(w), id.op());
                    rec.event(Event::Counter { site, op, entry: Entry { key: Key::SampleMs, value: coarsen_ms(r) } });
                    rec.event(Event::Counter { site, op, entry: Entry { key: Key::RtoMs, value: coarsen_ms(self.rto.rto_ms()) } });
                }
            }
        }
        // ANY answer re-arms (sdk#390 (b)): the queue is one shorter and the path is alive; the `min` never extends.
        if d.sent {
            self.rearm_first_sends();
        }
        if d.sent && d.lane == Lane::Interactive && matches!(w, Waiting::Get(_)) {
            self.window.opened();
            self.fill_gets();
        }
        // A Background op answered frees the slot for the next.
        if d.lane == Lane::Background {
            self.pump_background();
        }
        Some(d.op)
    }

    /// EVERY first-send sample restarts the timer of every op still on its
    /// FIRST send from THIS answer, never later than the deadline it was sent
    /// with: `min(armed, now + rto)` (sdk#378; RFC 6298 §5.3, the architect).
    ///
    /// A deadline fixed at send let an op sent while a cold phase had backed
    /// the shared RTO to its 60 s ceiling wait out the full minute though its
    /// siblings kept answering (measured: V's first save, one lost PUT re-sent
    /// at +59,999 ms, 12 siblings answered on first send within 2.1 s). Timed
    /// from the SEND instead (`sent_at + rto`), the first -- fastest -- answer
    /// of a batch the node serialises (F61, ~37 ms an op) would declare every
    /// sibling queued past a few places lost while still being answered:
    /// duplicate PUTs into the same queue. From the ANSWER, nothing is lost
    /// while its siblings keep answering within one RTO of each other; a
    /// re-arm may move a deadline later than a previous one, never past
    /// `armed`. A RE-SEND keeps its backoff, and so does a reconnect re-send.
    ///
    /// sdk#390: timed at the op's PLACE in the node's one queue now -- an RTO for each op still ahead of it, and one
    /// for itself (`queued_wait`) -- in one pass over the ops on the wire in send order: the place is counted from the
    /// deadlines, never kept.
    pub(crate) fn rearm_first_sends(&mut self) {
        use instrument::{Entry, Event, Key, Kind, Probe};
        let now = self.now;
        let rto = self.rto.rto_ms();
        let (rec, start, from) = (&self.rec, self.rec_start, self.rec_from);
        // A SILENT GET is neither re-armed nor a place ahead of the others (sdk#447).
        let mut wire: Vec<(&Waiting, &mut Deadline)> = self.deadlines.iter_mut().filter(|(_, d)| d.sent && !d.silent).collect();
        wire.sort_unstable_by_key(|(_, d)| d.seq);
        for (ahead, (w, d)) in wire.into_iter().enumerate() {
            if d.attempt == 1 && !d.resent {
                let at = d.armed.min(now + queued_wait(rto, ahead as u64));
                if at != d.at && d.seq >= from {
                    if let Some(rec) = rec {
                        // Past the last label nothing is recorded; the re-arm below happens regardless.
                        if let Some(op) = instrument::Label::new(Kind::Request, d.seq).map(|l| l.op()) {
                            let value = instrument::vocab::coarsen_ms(at.saturating_sub(start));
                            rec.event(Event::Counter { site: op_site(w), op, entry: Entry { key: Key::ReArmedAtMs, value } });
                        }
                    }
                }
                d.at = at;
            }
        }
    }

    /// When the next deadline falls (a host sets a one-shot timer for it, as
    /// the cold reads do), or `None`.
    pub fn next_due(&self) -> Option<Ms> {
        // EVERY timer the page keeps: an op's deadline, a refused sign's
        // back-off, a `Held` re-ask, a pending verify, and a PUT to repeat at
        // the next tick. A host that armed only for deadlines would sleep
        // through a back-off (the differential's RecordNotSaved case did).
        let deadlines = self.deadlines.values().map(|d| d.at);
        let sign = self.pubs.lives().filter_map(Life::due_at).min();
        let held = self.held_again.values().map(|(at, _)| *at).filter(|at| *at != u64::MAX);
        let puts = (!self.put_again.is_empty()).then_some(self.now);
        let backstop = self.engine_has_head.then_some(self.last_head_at + HEAD_BACKSTOP_MS);
        deadlines.chain(sign).chain(held).chain(puts).chain(backstop).min().map(Ms)
    }
}
