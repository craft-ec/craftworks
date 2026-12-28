//! THE HEAD: signing it, landing it, reading it back, adopting another's, and publishing a site's record.

use super::*;

impl Page {
    /// THE ONE DOOR to a label's publication (PUBLISH-LIFE, sdk#485): the event goes to [`Pubs::on`], the one
    /// writer, and what it returns is carried out here, in order.
    pub(crate) fn life_on(&mut self, label: &Label, ev: Ev<'_>) {
        let cx = Cx { now: self.now, published: self.engine_published(), engine_has_head: self.engine_has_head };
        let acts = self.pubs.on(label, ev, &cx);
        for act in acts {
            self.carry_act(label, act);
        }
    }

    /// One [`Act`] of a label's transition.
    pub(crate) fn carry_act(&mut self, label: &Label, act: Act) {
        match act {
            Act::Sign { prev_seq, prev_root, seq, root } => self.ask_sign(label, prev_seq, prev_root, seq, root),
            Act::Update(state) => self.send(Waiting::Update(label.clone()), Op::Update { label: label.clone(), state }),
            // RootNotHeld (E6): the ROOT again, from page memory, unless its PUT is already on its way -- the one
            // re-PUT path (`reput_bytes`, sdk#411), as `held_absent` takes it.
            Act::Reput(id) => {
                if !self.put_waiting(&id) {
                    match self.engine.reput_bytes(&id) {
                        Some(bytes) => {
                            self.put_again.insert(id, bytes);
                        }
                        // The page no longer holds it (the pin rule says it must: `reput_missing` counts it): the
                        // head can never be signed, so it is SAID, never silent (the architect on #566).
                        None => self.say(
                            instrument::Site::of("page::said::root-lost"),
                            format!("the node lost this commit's root {} and this page no longer holds it: the commit cannot be signed", engine::short_id(&id)),
                        ),
                    }
                }
            }
            Act::Read(wait) => {
                let w = self.read_wait(label, wait);
                self.send(w, Op::ReadHead { label: label.clone() });
            }
            Act::ReadIfIdle(wait) => {
                let w = self.read_wait(label, wait);
                if !self.deadlines.contains_key(&w) {
                    self.send(w, Op::ReadHead { label: label.clone() });
                }
            }
            Act::EndWaits => {
                let reads = match label {
                    Label::Head => vec![Waiting::ReadBack(Label::Head), Waiting::Verify],
                    Label::Site(_) => vec![Waiting::ReadBack(label.clone())],
                };
                for w in [Waiting::Sign(label.clone()), Waiting::Update(label.clone())].into_iter().chain(reads) {
                    self.end(&w, End::Withdrawn);
                    self.attempt_of.remove(&w);
                }
            }
            Act::Adopt(heard) => self.adopt(heard, Adopt::Conflict),
            Act::Confirmed(seq) => self.step(Event::HeadConfirmed(seq)),
            // ⁵: a FINAL end of the owed commit. The engine fails its writes at once (`SignerRefused`); the signer's
            // why is said ONCE, naming them, here, and rides beside each write's notice (sdk#500).
            Act::Refused { seq, why } => {
                let from = self.client_fx.len();
                self.step(Event::HeadRefused { seq });
                let failed: Vec<(ClientId, WriteId)> = self.client_fx[from.min(self.client_fx.len())..]
                    .iter()
                    .filter_map(|f| match f {
                        Effect::Notify { client, write_id, state: State::Failed { why: engine::FailWhy::SignerRefused } } => Some((*client, *write_id)),
                        _ => None,
                    })
                    .collect();
                for w in &failed {
                    self.signer_why.insert(*w, why.clone());
                }
                let failed: Vec<String> = failed.iter().map(|(_, w)| w.0.to_string()).collect();
                self.say(instrument::Site::of("page::said::head-refused"), format!("the signer refused commit seq {seq} (writes {}): {why}", failed.join(", ")));
            }
            Act::Note(state) => self.note_record(&state),
            Act::Forked(seq) => {
                if self.old_signer_fork_at != Some(seq) {
                    self.old_signer_fork_at = Some(seq);
                    self.say(instrument::Site::of("page::said::old-signer-fork"), format!(
                        "SIGNER UPGRADE NEEDED: this signer predates the same-identity rule (sdk#225) and refuses every sign while its record and the register differ at seq {seq}; load the current version (its signer ships with the page). It signs again once the register moves past that seq"
                    ));
                }
            }
            Act::Landing => self.landings += 1,
            Act::LandingUpdates(n) => self.most_landing_updates = self.most_landing_updates.max(n),
        }
    }

    /// The wait a label's register read is for.
    pub(crate) fn read_wait(&self, label: &Label, wait: ReadWait) -> Waiting {
        match (label, wait) {
            (_, ReadWait::ReadBack) => Waiting::ReadBack(label.clone()),
            (Label::Head, ReadWait::Verify) => Waiting::Verify,
            (Label::Head, ReadWait::Warm) => Waiting::Warm,
            // A site has no verify and no warm read: its reads are its own read-back (⁸).
            (Label::Site(_), ReadWait::Verify | ReadWait::Warm) => Waiting::ReadBack(label.clone()),
        }
    }

    /// E9 for the head: a register read, judged by the ONE judgement, with whether it CONFIRMS this page's commit.
    pub(crate) fn head_read(&mut self, from: ReadFrom, j: &Judged) {
        let confirms = self.last_head.as_ref().is_some_and(|read| self.confirms(read));
        self.life_on(&Label::Head, Ev::Read { from, j, confirms });
    }

    /// The node said the head register changed (`HeadChanged`, a HINT a node
    /// can fabricate or drop): read it. ALWAYS — owed parity, an owed head
    /// or idle alike (the architect's #5) — except while a read of the same
    /// register is already owed: a verify in progress, or this page's own
    /// READ-BACK (sdk#378 P2: its UPDATE is out, and the read-back that
    /// follows its answer reads the register and judges whatever it holds —
    /// this page's head, a newer one, a same-seq winner — so a second read
    /// adds nothing but a node op on the node's one queue, F61).
    pub fn head_hint(&mut self) {
        if !self.pubs.head().verifying() && !self.read_back_owed() && !self.deadlines.contains_key(&Waiting::Hint) {
            self.send(Waiting::Hint, Op::ReadHead { label: Label::Head });
        }
    }

    /// Is this page's own read-back owed: a head signed, its UPDATE sent, not yet confirmed (sdk#378)?
    pub(crate) fn read_back_owed(&self) -> bool {
        matches!(self.pubs.head(), Life::Written { .. })
    }

    /// The node pushed the head register's FULL state (sdk#378 P3, the
    /// architect's three conditions): (1) only a full state gets here
    /// (`wire`'s `HeadChanged.state`); (2) it is judged by the ONE read-back
    /// rule, and only as THIS page's own owed head -- exactly the owed seq and
    /// root confirms it, as a read-back GET showing it would; anything else is
    /// the hint it always was, answered by a real register read; (3) a dropped
    /// push changes nothing: the read-back GET after the UPDATE's answer does
    /// the job on its deadline. Nothing is ever ADOPTED from a push.
    pub fn head_pushed(&mut self, read: HeadRead) {
        let confirms = !self.pubs.head().verifying() && self.confirms(&read);
        if !confirms {
            // ALREADY KNOWN (the architect's done x E1 cell, #378): a full state that IS the head this page last
            // read -- the whole value, not only (seq, root) -- and the engine stands on, is news to nobody. No
            // read (one op on the node's one queue, F61); the backstop's clock restarts, as for a read. A DELTA
            // push carries no state and never gets here (`head_hint`, one read), nor does any other head.
            let known = self.last_head.as_ref().is_some_and(|h| h.seq == read.seq && h.value() == read.value());
            if known && (read.seq, read.root()) == self.published() {
                self.last_head_at = self.now;
                return;
            }
            return self.head_hint();
        }
        self.last_head_at = self.now;
        self.last_head = Some(read);
        // Whatever is still on the wire for the read-back this push stands in for -- the UPDATE whose answer would
        // ask it, or the GET itself -- ends with the owed head, in `drop_dead_head`, once the engine has published
        // its seq (COMMIT-LIFE ⁹): no RTT sample (a push is not an answer to either request).
        let j = judge(self.last_head.as_ref(), &self.my_records);
        self.head_read(ReadFrom::ReadBack, &j);
    }

    /// Is a register read already in flight?
    pub(crate) fn reading_head(&self) -> bool {
        [Waiting::Warm, Waiting::RecoverHead, Waiting::Verify, Waiting::ReadBack(Label::Head), Waiting::Hint]
            .iter()
            .any(|w| self.deadlines.contains_key(w))
    }

    /// Does `read` CONFIRM this page's commit? Exactly the owed head's (seq, root), once signed -- or, the owed head
    /// gone, exactly the head the engine already published, as THIS page's own record, whole (the Register's
    /// tie-break is over values: the same (seq, root) under another ledger is not it): the SECOND of a commit's two
    /// confirmations (E1 and E4, either order). Both go to the engine, which alone decides (COMMIT-LIFE ⁹, sdk#414):
    /// its `pending` take makes the second a no-op. The root is part of it: a record another page of this key made at
    /// the same seq is not this commit (`AlreadySigned`), and the engine's take checks the seq only.
    pub(crate) fn confirms(&self, read: &HeadRead) -> bool {
        let pair = (read.seq, read.root());
        match (self.pubs.head(), self.pubs.head().owed()) {
            (Life::Written { owed, .. }, _) => (owed.seq, owed.root) == pair,
            (_, Some(_)) => false,
            (_, None) => {
                pair == self.engine_published()
                    && self.my_records.get(&read.seq).and_then(|(_, record)| HeadRead::from_record(record)).is_some_and(|mine| mine.value() == read.value())
            }
        }
    }

    /// THE sign request, for any label, under a fresh id (SG02). A head's value carries its ledger; a site's is the
    /// bundle hash alone. The prev is the one the transition names (P2: a commit's BASE, never "whatever the engine
    /// publishes now" -- signed after a foreign winner was adopted, that would name the winner as prev of a root
    /// built without it; a landing's is the register's own head, `next.seq = register.seq + 1`).
    pub(crate) fn ask_sign(&mut self, label: &Label, prev_seq: u64, prev_root: Cid, seq: u64, root: Cid) {
        let id = self.next_request;
        self.next_request = self.next_request.checked_add(1).unwrap_or(1);
        let ledger = match label {
            Label::Head => self.sign_ledger_of(prev_seq, prev_root, seq, root),
            Label::Site(_) => Vec::new(),
        };
        let op = Op::Sign { id, prev_seq, prev_root, seq, root, ledger, label: label.clone() };
        self.send(Waiting::Sign(label.clone()), op);
    }

    /// PUBLISH A SITE (builder#117): `value` is blake3 of its web part, which page-io holds and frames. First the
    /// site is READ -- NotFound is no site yet (the genesis), a record is where the next version follows from, a
    /// refused read is silence re-asked on the RTO -- then it is signed, written and read back as the head is.
    /// Publishing again while one is in flight starts over with the new bundle.
    pub fn publish_site(&mut self, app: &str, value: Cid, now: Ms) {
        self.now = now.0;
        self.life_on(&Label::Site(app.to_string()), Ev::Publish(value));
    }

    /// How a site's publication stands (builder#117), DERIVED from its `Life`, the one owner. `None`: never asked.
    pub fn publication(&self, app: &str) -> Option<Publication> {
        self.pubs.site(app).and_then(Life::publication)
    }

    /// The person CANCELS a site's publication: every wait of it ends, and it says so.
    pub fn cancel_site(&mut self, app: &str) {
        self.life_on(&Label::Site(app.to_string()), Ev::Cancel);
    }

    /// Step the engine and carry out what it decided.
    /// The ledger a head this page signs carries (COMMIT-LIFE ⁵): its PREV,
    /// and every page's `through` copied forward from the prev head -- so a
    /// head built on another page's commit still WITNESSES that it landed --
    /// with this page's own entry set to the last arrival its commit carries.
    pub fn sign_ledger_of(&self, prev_seq: u64, prev_root: Cid, seq: u64, root: Cid) -> Vec<u8> {
        use signer_proto::head::{value, Ledger, Through};
        let prev = (prev_seq > 0).then_some(signer_proto::Head { seq: prev_seq, root: prev_root });
        let mut through: Vec<Through> =
            self.last_read().filter(|r| (r.seq, r.root()) == (prev_seq, prev_root)).map(|r| r.through()).unwrap_or_default();
        if self.device != [0; 16] {
            if let Some(t) = self.engine.committing_through() {
                through.retain(|e| e.device != self.device);
                through.push(Through { device: self.device, seq: t, last: seq });
            }
        }
        value(&root, &Ledger { prev, through, parity: Some(mark(&self.engine.root_parity_of(&root))) })[32..].to_vec()
    }

    /// THE ONLY WAY a head read from the register is adopted (sdk#396): from a [`Heard`], which only the one
    /// judgement makes -- so no answer path can adopt a head this page's own record beats.
    pub(crate) fn adopt(&mut self, heard: Heard, how: Adopt) {
        let (seq, root) = heard.pair();
        match how {
            Adopt::Recovery => self.step(Event::HeadRead { epoch: EPOCH, seq, root }),
            Adopt::Conflict => self.step(Event::HeadConflict { seq, root }),
        }
    }

    /// What the engine publishes now, as a head.
    pub(crate) fn engine_published(&self) -> (u64, Cid) {
        (self.engine.published_seq(), self.engine.published_root())
    }

    /// An owed head is LIVE only while it is ahead of what the engine has
    /// published. The ONE consequence of the engine's decisions on the page's
    /// owed head (COMMIT-LIFE ⁹): once the engine publishes its seq (it was
    /// CONFIRMED -- the engine's `pending` take decided that, not the page), it
    /// is owed no more, and its sign, UPDATE and read-back waits end here. Once
    /// the engine adopts another head (a conflict, a recovery
    /// read), the commit that owed it is dead — its writes were told `Lost` —
    /// and nothing more is asked or sent for it. Without this the page went on
    /// asking the signer for a dead commit from a stale prev (the model found
    /// it: `NotSuccessor`, hidden behind the retries that got round it).
    pub(crate) fn drop_dead_head(&mut self) {
        // Also dead: a head whose commit was built on a root the engine no
        // longer publishes (a foreign winner adopted under it). E11: the table decides.
        self.life_on(&Label::Head, Ev::Dead);
    }

    /// THE PUBLISHED-HEAD FLOOR (sdk#349): no head below `seq` is adopted.
    /// Set before the first head read; 0 is none.
    pub fn set_head_floor(&mut self, seq: u64) {
        self.head_floor = seq;
    }

    /// What this page WAITS on because of its floor: `(floor, last seq the
    /// node answered, how many answers were below it)` while the adopted head
    /// is below the floor; `None` once a head at or above it is adopted, or
    /// with no floor.
    pub fn head_floor_wait(&self) -> Option<(u64, Option<u64>, u32)> {
        if self.head_floor == 0 || self.published_seq_at_least(self.head_floor) {
            return None;
        }
        self.below_floor.map(|(seen, n)| (self.head_floor, seen, n)).or(Some((self.head_floor, None, 0)))
    }

    pub(crate) fn published_seq_at_least(&self, seq: u64) -> bool {
        self.recovered && self.engine.published_seq() >= seq
    }
}
