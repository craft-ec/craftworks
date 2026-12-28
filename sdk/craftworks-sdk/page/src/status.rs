//! WHAT A CALLER CAN ASK OF A PAGE: its state, its counts, its recording. Nothing here sends an op.

use super::*;

/// REPAIR's numbers (sdk#479): [`Page::repair_report`].
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct RepairReport {
    /// Distinct blocks the node did not serve: answered NotFound, or never served and rebuilt or put back (a real node
    /// answers a block it lacks with silence as often as NotFound). Members and parity. A CHECK pass counts the same.
    pub missing: u64,
    /// Blocks the node never served and then ACKED a repair PUT of: members rebuilt from their group, parity
    /// re-encoded (each block once). Only what was LOST counts here.
    pub put_back: u64,
    /// Repair PUTs acked of blocks the node DID serve (verified bytes): a race rebuilt a member before its own answer
    /// came. Counted apart, so a rebuild never passes for a repair.
    pub reput: u64,
    /// Repair PUTs the node's Block contract refused, finally.
    pub rejected: u64,
    /// Groups a read could not solve (fewer than `k` anywhere).
    pub given_up: u64,
    /// Parity re-encoded to an id its parent does not list: never PUT.
    pub parity_mismatched: u64,
    /// Repair PUTs sent and not answered yet (the node's word still owed).
    pub pending: u64,
    /// Why the last group was given up.
    pub why: Option<String>,
}

/// The NODE's answer to a block an audit pass asked (sdk#530): which passes it answers, and its verdict.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AuditAnswer {
    pub id: Cid,
    pub passes: Vec<engine::PassId>,
    pub verdict: engine::AuditVerdict,
}

impl Page {
    /// The register as this page last READ it (any head answer), whole —
    /// what a merge reads a winner's `prev` from (sdk#225b).
    pub fn last_read(&self) -> Option<&HeadRead> {
        self.last_head.as_ref()
    }

    /// Has the engine recovered its head (its own head read answered)? A read
    /// before this would be answered from the empty tree it started on.
    pub fn recovered(&self) -> bool {
        self.recovered
    }

    /// The page's clock: the last time it was told.
    pub fn now(&self) -> Ms {
        Ms(self.now)
    }

    /// Ops on the wire now that the recording saw go out (sent since it was attached, unanswered, not parked): what
    /// its open Requests must equal.
    #[doc(hidden)]
    pub fn ops_on_wire(&self) -> usize {
        self.deadlines.values().filter(|d| d.sent && d.seq >= self.rec_from).count()
    }

    /// Attach the page's recording: `capacity` events, then it DROPS and counts (never grows, never panics). Its
    /// offsets count from now. Ops sent before this are not in it.
    pub fn record_into(&mut self, capacity: usize) {
        self.rec = Some(obs::Rec::new(capacity));
        self.rec_start = self.now;
        self.obs_start = self.now;
        self.rec_from = self.sends.wrapping_add(1);
    }

    /// Attach the page's recording with the LOADER's segment as its opening (sdk#386's instrument work): the fetch
    /// rounds that loaded the SDK, then this page's ops, in one recording with ONE origin -- the loader's start (the
    /// same `Date.now()` clock), so both segments' offsets count from one zero. Every loader event is validated
    /// against closed code lists and re-coarsened ([`loader::decode`]); anything unknown is refused and counted.
    pub fn record_into_after(&mut self, capacity: usize, seg: &loader::Segment) {
        use instrument::Probe;
        self.record_into(capacity);
        self.rec_start = seg.start_ms;
        // The loader's rounds are in the page's first window.
        self.obs_start = seg.start_ms;
        if let Some(rec) = &self.rec {
            for e in loader::events(seg) {
                rec.event(e);
            }
        }
    }

    /// The recording, for a test or a local dump: a SEPARATE read handle -- the page itself only ever writes.
    pub fn recording(&self) -> Option<instrument::Recording<'_>> {
        self.rec.as_ref().map(|r| r.recording())
    }

    /// CLOSE THE OBSERVATION WINDOW (sdk#399, craftworks-docs OBSERVABILITY §1-§2): this window's detail record for app
    /// `site` at `minute`, as `(key, value)` for the observation tree -- the key [`obs::detail_key`], the value the ONE
    /// publish filter's output over THIS window's events alone (the window recorder is taken and a fresh one takes its
    /// place: the drain). `header` is the build header, for the page's first window. `None` with no recording attached.
    /// The next window starts now.
    pub fn close_obs_window(&mut self, site: &[u8; 32], minute: u64, header: Option<instrument::publish::Header>) -> Option<(Vec<u8>, Vec<u8>)> {
        let rec = self.rec.as_ref()?;
        let taken = rec.take_window();
        let window = instrument::publish::Window { minute, start_ms: self.obs_start.saturating_sub(self.rec_start), dropped_at_start: 0, lost_before: 0 };
        let record = instrument::publish::publish(&taken.recording(), window, header);
        self.obs_start = self.now;
        Some((obs::detail_key(site, minute), record.encode()))
    }

    /// The tail of the recording, rendered in the instrument's vocabulary (no user content can be in it: the
    /// events carry sites, labels by send order, and numbers from the reviewed keys). Read locally, never published.
    pub fn dump(&self, last: usize) -> String {
        match &self.rec {
            Some(r) => instrument::dump::render(&r.recording(), "page ops", last),
            None => "no page recording attached\n".into(),
        }
    }

    /// The retry clock now: `(RTO ms, SRTT ms, GET window)`.
    pub fn clock(&self) -> (u64, Option<f64>, usize) {
        (self.rto.rto_ms(), self.rto.srtt_ms(), self.window.size())
    }

    /// How many parity groups the engine owes right now (what a Tick past
    /// `parity_age`, or a Flush, is for).
    /// Writes the engine took forced past their reads (`Expect::Any`,
    /// sdk#235): shown to a person, so the transitional form is a number
    /// someone can act on.
    pub fn forced_writes(&self) -> u64 {
        self.engine.forced_writes()
    }

    /// The engine's asks so far, `(wanted, raced)` (sdk#303): a read's cap counts the wanted.
    pub fn fetch_counts(&self) -> (usize, usize) {
        self.engine.fetch_counts()
    }

    /// Read repairs through parity: `(started, rebuilt, given up)`.
    pub fn repair_counts(&self) -> (u64, u64, u64) {
        self.engine.repair_counts()
    }

    /// Reads waiting on a block of a DAMAGED group, as this reader sees it (sdk#524, `Engine::damaged`).
    pub fn damaged(&self) -> Vec<engine::Damaged> {
        self.engine.damaged()
    }

    /// Why the last read repair was given up, if one was.
    pub fn repair_failed(&self) -> Option<&str> {
        self.engine.repair_failed()
    }

    pub fn owed_groups(&self) -> usize {
        self.engine.owed_groups()
    }

    /// Is anything still owed an answer or a re-send — an op in flight, a
    /// backed-off retry? `false` means this page is at rest until something
    /// new arrives.
    pub fn waiting(&self) -> bool {
        !self.deadlines.is_empty()
            || !self.put_again.is_empty()
            || self.pubs.lives().any(|l| l.due_at().is_some())
            || !self.held_again.is_empty()
            || !self.held_asks.is_empty()
    }

    /// NOT ANSWERING FOR N s: the request that has waited longest for an
    /// answer, and for how long (ms) — what a page shows while the node is
    /// slow ("not answering for N s", rule 8). Never an end: the request is
    /// still being re-sent. `None` when nothing waits.
    pub fn not_answering(&self) -> Option<(String, u64)> {
        self.not_answering_in(Lane::Interactive)
    }

    /// [`Page::not_answering`] for one LANE: the person's interactive work (what an app shows), or the background
    /// work's (sdk#472's Assets tab: "not answering the assets audit for N s"). ONE derivation of the waits; a
    /// withdrawn op waits on nobody and is never named.
    pub fn not_answering_in(&self, lane: Lane) -> Option<(String, u64)> {
        self.first_of
            .iter()
            .filter(|(w, _)| self.deadlines.get(*w).is_some_and(|d| d.lane == lane && !d.withdrawn))
            .min_by_key(|(_, at)| **at)
            .map(|(w, at)| (waiting_name(w), self.now.saturating_sub(*at)))
    }

    /// Is this page a VIEW: it makes no commit op, only repair PUTs.
    pub fn read_only(&self) -> bool {
        self.read_only
    }

    /// A look at the lines said and not yet taken, for TESTS only (the app's one reader is [`Page::take_unusable`]).
    #[doc(hidden)]
    pub fn unusable(&self) -> Vec<String> {
        self.unusable.peek()
    }

    /// THE ONE READ of the lines said to the app (sdk#482): drains them (page-io's `take_unusable` reads it).
    pub fn take_unusable(&mut self) -> Vec<String> {
        self.unusable.take()
    }

    /// SAY `line` to the app at `site`: recorded as one `Key::Said` at the site (no text), and kept for the app.
    pub(crate) fn say(&mut self, site: instrument::Site, line: String) {
        self.record_said(site);
        self.unusable.push(line);
    }

    /// Record one line said at `site` into the page's recording (page-io and the session say theirs through here).
    pub fn record_said(&self, site: instrument::Site) {
        if let Some(rec) = &self.rec {
            use instrument::{Entry, Event, Key, OpId, Probe};
            rec.event(Event::Counter { site, op: OpId::NONE, entry: Entry { key: Key::Said, value: 1 } });
        }
    }

    /// The head the engine last saw published.
    pub fn published(&self) -> (u64, Cid) {
        (self.engine.published_seq(), self.engine.published_root())
    }

    /// Whether this page's owed parity covers the whole published tree
    /// (craftworks-sdk#119). The surface every redundancy report reads: a
    /// page that opened on a non-empty head says `NotScanned` — its "0 owed"
    /// means it never looked — until sdk#119's probe re-derives it.
    pub fn parity_scan(&self) -> &engine::ParityScan {
        self.engine.parity_scan()
    }

    /// Is this page's PUT of `id` on the wire, or waiting to be sent again (sdk#433: what a node's text-named
    /// refusal may be attributed to)?
    pub fn put_waiting(&self, id: &Cid) -> bool {
        self.deadlines.contains_key(&Waiting::Put(*id)) || self.put_again.contains_key(id)
    }

    /// Repair PUTs the node's Block contract rejected (sdk#433), dropped.
    pub fn repairs_rejected(&self) -> u64 {
        self.repairs_rejected
    }

    /// REPAIR mode (sdk#479, [`engine::Engine::set_repair_pass`]): a whole-tree read turns it on; `put_back` false makes
    /// it a CHECK -- everything counted, nothing PUT ([`engine::Engine::set_put_back`]).
    pub fn set_repair_pass(&mut self, on: bool, put_back: bool) {
        self.engine.set_repair_pass(on);
        self.engine.set_put_back(put_back);
    }

    /// REPAIR's numbers (sdk#479), since this page opened: what its reads found missing on the node, what it put back
    /// (members rebuilt from their group, parity re-encoded) and the node acked, what the node refused, and the groups
    /// no read could solve. Derived, never stored twice: the page's two sets and the engine's counts.
    pub fn repair_report(&self) -> RepairReport {
        RepairReport {
            // A real node answers a block it lacks with SILENCE as often as NotFound (measured live, sdk#479): what the
            // node never SERVED and a repair had to put back is missing too.
            // And what a CHECK pass found lost without putting it back (the engine's `lost`: rebuilt, or parity NotFound).
            missing: self
                .missing_seen
                .iter()
                .chain(self.repair_puts.iter())
                .chain(self.repairs_acked.iter())
                .chain(self.engine.lost().iter())
                .filter(|id| !self.served_seen.contains(*id))
                .collect::<BTreeSet<_>>()
                .len() as u64,
            put_back: self.repairs_acked.difference(&self.served_seen).count() as u64,
            reput: self.repairs_acked.intersection(&self.served_seen).count() as u64,
            rejected: self.repairs_rejected,
            given_up: self.engine.repair_counts().2,
            parity_mismatched: self.engine.parity_counts().2,
            pending: self.repair_puts.iter().filter(|id| !self.repairs_acked.contains(*id)).count() as u64,
            why: self.engine.repair_failed().map(str::to_string),
        }
    }

    /// Blocks the node's Block contract rejected (sdk#433): damaged, for the assets dashboard.
    pub fn rejected_blocks(&self) -> &std::collections::BTreeSet<Cid> {
        self.engine.rejected_blocks()
    }

    /// Landings of a signer's record this page started, and the most UPDATEs
    /// one of them needed (a lost UPDATE is re-sent at its deadline).
    pub fn landings(&self) -> (u32, u32) {
        (self.landings, self.most_landing_updates)
    }

    /// Every record the signer returned (invariant 2's evidence).
    pub fn signer_records(&self) -> &BTreeSet<Vec<u8>> {
        &self.signer_records
    }

    /// Every write in the engine's queue with its stage (R-b).
    pub fn queue_stages(&self) -> Vec<(engine::ClientId, engine::WriteId, engine::Stage)> {
        self.engine.queue_stages().collect()
    }

    /// Does a write still applying write a key in `[lo, hi)`?
    pub fn applying_touches(&self, lo: &[u8], hi: &[u8]) -> bool {
        self.engine.applying_touches(lo, hi)
    }

    /// The stage of the last queued write that writes `key`.
    pub fn stage_of_key(&self, key: &[u8]) -> Option<engine::Stage> {
        self.engine.stage_of_key(key)
    }

    /// Writes queued and their bytes (what `QueueFull` measures; a held
    /// deferred write takes room like any other).
    pub fn queue_load(&self) -> (usize, usize) {
        self.engine.queue_load()
    }

    /// WHAT IS UNSAVED (sdk#350), its one owner the engine: writes taken
    /// and not published, a held DEFERRED write not among them. What a
    /// session's "unsaved changes" is derived from, never a tally of its own.
    pub fn unsaved_writes(&self) -> usize {
        self.engine.unsaved_writes()
    }

    /// The client of every unsaved write (the engine's rule, per write).
    pub fn unsaved_clients(&self) -> Vec<engine::ClientId> {
        self.engine.unsaved_clients().collect()
    }

    /// Own commits published and the queued writes they carried (K9: writes
    /// per commit, what group commit is measured by).
    pub fn commits_and_writes(&self) -> (u64, u64) {
        self.engine.commits_and_writes()
    }

    /// Writes told `Published` because a head's ledger witnessed their group
    /// landed unheard (COMMIT-LIFE ⁵).
    pub fn landed_by_witness(&self) -> u64 {
        self.engine.landed_by_witness()
    }

    /// Writes told `Published` by a no-op group: the tree already held them.
    pub fn noop_published(&self) -> u64 {
        self.engine.noop_published()
    }

    pub fn max_write_tries(&self) -> u32 {
        self.engine.max_write_tries()
    }

    /// The seq the commit in flight would land at (`None`: none in flight).
    pub fn committing_seq(&self) -> Option<u64> {
        self.engine.committing_seq()
    }

    /// The engine's own counts the model reads (R-b): K9 rebuilds that
    /// differed, re-derivations on own publish, impossible stage moves.
    pub fn queue_counts(&self) -> (u64, u64, u64) {
        (self.engine.rebuild_differs(), self.engine.own_publish_rederived(), self.engine.impossible_transitions())
    }

    /// The WARM root: this page's accepted writes applied, published or not
    /// (READ-STATE, design B). What an own-tree walk reads.
    pub fn warm_root(&self) -> Cid {
        self.engine.root()
    }

    /// Walk the tree at `root` over the blocks this page holds, now
    /// (`engine::Engine::walk`).
    pub fn walk(&self, root: &Cid, walk: &engine::read::Walk) -> engine::read::Walked {
        self.engine.walk(root, walk)
    }

    /// The blocks the page holds.
    /// Re-puts that found their block's bytes gone (sdk#411): 0 while the pin rule holds.
    pub fn reput_missing(&self) -> u64 {
        self.engine.reput_missing()
    }

    /// Whether the engine's parked write, if any, still has its owner (sdk#411's "no pin outlives its owner").
    pub fn parked_write_is_live(&self) -> bool {
        self.engine.parked_write_is_live()
    }

    pub fn blocks(&self) -> &PageBlocks {
        self.engine.blocks()
    }
}
