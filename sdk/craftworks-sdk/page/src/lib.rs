//! # The engine library IN THE PAGE (ENGINE-SHAPE §6, sdk#213)
//!
//! The real [`engine::Engine`], run by the page, and a sans-IO EXECUTOR that
//! turns each [`Effect`] into client-API operations. It replaces what
//! engine-delegate's shell did inside a delegate: the delegate keeps only its
//! three verbs (put-with-code, read-local, sign-if-next), and the SIGNER
//! (sdk#209) is the one that owns the key.
//!
//! Sans-IO, like the engine: the page tells [`Page`] what ARRIVED ([`Answer`])
//! and what time it is, and takes back the [`Op`]s to send. Framing is not
//! here: an `Op` is turned into client-API bytes by the web layer (`wire`,
//! the signer's framing), and a node's answer is decoded there into an
//! `Answer`. So everything below is driven natively by a scripted client API
//! (`tests/model.rs`) with the REAL signer on the far side.
//!
//! ## What each effect becomes (the executor's table)
//!
//! | effect / answer | what the page does |
//! |---|---|
//! | `PutBlock` (data AND parity, §P) | the bytes join [`PageBlocks`] (the page is now the memory a node was); held until its `after` set is confirmed, then [`Op::Put`] |
//! | `PutOk` | [`PutPath::Page`]: `PutConfirmed` on the PUT's answer (a page-PUT block is served, measured 20/20; no per-block read-back). [`PutPath::Wrapper`]: asked `Held` (batched: [`Op::AskHeld`], one op per up to MAX_HELD ids, sdk#455), and `PutConfirmed` only on present; absent → asked again on a doubling backoff, the PUT again only after [`HELD_ABSENTS`] absents in a row |
//! | `PutRefused { transient }` | transient (F51's queue): the same PUT again at the next tick; permanent (the node's Block contract rejected the bytes, sdk#433): `PutRejected`, never put again -- a repair PUT's is dropped and counted |
//! | `PutPack` | refused as the shell refuses it (no packs in this phase): `PutFailed` |
//! | `ConfirmHeld { id }` (another member of a changed group, asked at the commit's start: SAVED and BACKED_UP need the node's word, sdk#416 / class 2) | already confirmed here: `PutConfirmed` at once, no op. Else `HeldUnknown` (the engine counts it absent and sends one more of its group's parity) and asked `Held` (N members of one step: ONE [`Op::AskHeld`], sdk#455); present → `PutConfirmed`; absent → asked again on a doubling backoff for as long as it takes (rule 7), put from here only if the page holds its bytes |
//! | `UpdateHead { seq, root }` | held until its `after` is confirmed, then [`Op::Sign`] from the engine's PUBLISHED head |
//! | `Signed(state)` (`signer_proto::Answer` under the in-flight sign's id, as `wire::signer::read_answer` decodes it; any other id is ignored) | [`Op::Update`] with exactly those bytes |
//! | `AlreadySigned(state)` | [`Op::Update`] with exactly those bytes (the signer's requirement 2: at most one signature per prev). If its root is another page's, the read-back shows this seq under that root: `HeadConflict` |
//! | `NotNext { current }` | NOT adopted yet (1b): the register is READ first (`Page::on_verify`) |
//! | … the register holds `current`, or a later head | `HeadConflict` onto it: the engine adopts it and reports the dead commit's writes `Lost`; the app submits them again, each checked against its READS where it lands (#218) |
//! | … the register is ONE behind (the signer's record is ahead, its UPDATE unlanded) | LAND it: Sign from the register's head with `next.seq = register.seq + 1` (any root) under a fresh id → `AlreadySigned(record)` (`signer::decide`'s `r.prev == *prev` arm; signer/tests/sign.rs `two_requests_from_one_prev_in_sequence_get_one_signature`) → [`Op::Update`] those bytes → read; adopted once the register shows it. Safe by invariant 0; two pages landing the same bytes is an equal decision, held bytes win. RESIDUAL: a page whose signer answered before ITS blocks were stored leaves holes, surfacing here |
//! | … the register is 2+ behind | a NAMED failure in [`Page::unusable`] — unrecoverable (one record per signer) and unreachable by 1b |
//! | … the register does not answer | read again on its deadline, for as long as it takes (rules 7, 8); [`Page::not_answering`] says for how long — nothing adopted |
//! | `Refused(RootNotHeld / HeadUnknown / RecordNotSaved)` | the same sign request after a doubling backoff from [`BACKOFF_MS`]; for `HeadUnknown` the register is READ first, which makes the signer's node hold it |
//! | `Refused(Forked { read, .. })` (an OLD signer: the new one answers `NotNext`, sdk#225) | the same identity never forks: as `NotNext { current: read }` — read, then adopt. If the page already stands on `read`, the old rule refuses every ask until the register passes that seq: NOT re-asked, named once in [`Page::unusable`], and asked again when a head read shows the register past it |
//! | a signer answer under any id but the in-flight sign's (SG02), or not shaped like a sign's | ignored: it does NOT clear the sign's deadline |
//! | any other `Refused(why)` | nothing more is asked; recorded in [`Page::unusable`]; the engine's own clock reports the write `Stalled` |
//! | `Updated` | a register read ([`Op::ReadHead { label: Label::Head }`]) — this commit's read-back, or a landing's verify read: an UpdateResponse carries nothing (F56). On a peered node the register is read through the head SUBSCRIPTION (F55); the web layer frames it so |
//! | `Head(Some(mine))` while a head is owed | `HeadConfirmed(seq)` — the only way a commit is Published (a pushed FULL state showing exactly mine is judged by this same row: below) |
//! | `Head(older seq)` while owed | not visible yet: the head is read again next tick, and after [`HEAD_READS`] reads the UPDATE is re-sent |
//! | `Head(newer seq, or same seq another root)` while owed | `HeadConflict` |
//! | `Head(None)` while owed | the UPDATE is re-sent |
//! | `Head(..)` for the engine's own `ReadHead` | `HeadRead` / `HeadMissing` (recovery) — kept apart from a read-back, which only judges the owed head |
//! | `HeadChanged` hint (no full state, or not this page's owed head) | a register read (`Waiting::Hint`) — unless a verify or this page's own READ-BACK is owed: that read judges whatever the register holds, so a second is only a node op on the node's one queue (sdk#378 P2, F61) |
//! | `HeadChanged` with a FULL state showing EXACTLY this page's owed (seq, root) | the read-back is done: `HeadConfirmed(seq)` through the read-back rule; the UPDATE's and read-back's waits end with no RTT sample, and the UPDATE's later answer asks nothing. Any other pushed state is the hint above; a dropped push leaves the read-back GET to its deadline (sdk#378 P3, the architect's three conditions) |
//! | `FetchBlock` | [`Op::Get`]; `Got` → verified, joins [`PageBlocks`], `BlockArrived`; `GetMissed` → `BlockMissed` |
//! | any op unanswered for its RTO ([`rto`]: RFC 6298 over this page's own completed calls, Karn, §5.5 back-off; GETs also in a congestion window) | re-sent as it was — every op here is idempotent (a block is its hash, a sign re-ask is answered AlreadySigned, a record is the same record). No fixed deadline anywhere: the 30 s budgets are give-ups, not retry timers |
//!
//! ## Invariants (each asserted by the model test, each with a mutant)
//! 0. A signer record exists only after its commit's blocks were put and
//!    confirmed: `Page::release` lets an `UpdateHead` leave only when its
//!    whole `after` set is confirmed. (What makes LAND safe.)
//! 1. A `Published` write's effect is in a head H the register was READ to
//!    hold, and every later register head descends from H through the
//!    signer's records — or a page reported the fork, LOUDLY. (A write that
//!    changes nothing is Published at the engine's published head, sdk#160,
//!    which may already be behind the register: still true.)
//!    - **1b.** The engine never ADOPTS a head (HeadConflict / HeadRead) the
//!      register has not been read to hold, and so a page signs only from
//!      such a head: the register is never 2+ behind the signer's record.
//! 2. The page UPDATEs the register only with bytes the signer returned.
//! 3. A published root is WHOLE on the node: every block it reaches was put
//!    and answered before the head was signed.
//! 4. Every write ends `Published` once the faults stop (bar a fork).
//!
//! ## Not here (next PRs)
//! * the SDK half of the read set (#148): `Db`'s own ops declaring reads;
//! * a persisted outbox / RELOAD beyond what the signer's record gives (a
//!   fresh page on the same key is answered `AlreadySigned` and lands it);
//! * the web Session over [`server::Server`], and provisioning the signer (B2);

pub mod fates;
pub mod unusable;
mod judge;
mod publication;
pub mod loader;
pub mod obs;
pub mod rto;
pub mod server;
mod answers;
mod block_store;
mod effects;
mod gets;
mod head;
mod head_read;
mod ops;
mod sending;
mod status;
mod waiting;

use engine::{ClientId, Effect, Engine, Epoch, Event, KeySource, Op as WriteOp, Params, State, WriteId};
use freenet_prolly::store::Blocks;
use freenet_prolly::Cid;
use std::collections::{BTreeMap, BTreeSet};
use judge::{judge, Heard, Judged};
use publication::{Act, Cx, Ev, Life, Owed, Pubs, ReadFrom, ReadWait};

pub use block_store::{PageBlocks, StoreStats};
pub use head_read::{beats, HeadRead};
pub use ops::{Answer, AppPut, Ext, Label, Lane, Op, Publication, PutPath, WAITING_FOR_SITE};
pub use status::{AuditAnswer, RepairReport};
use head_read::mark;
use waiting::{node_get_over_at, op_site, queued_wait, waiting_name, Deadline, End, Waiting};

/// How a judged head is told to the engine: the answer to its own recovery read (`HeadRead`), or another writer's
/// head found on a read (`HeadConflict`).
#[derive(Clone, Copy)]
enum Adopt {
    Recovery,
    Conflict,
}

/// Register reads that may still show the OLDER head after an UPDATE before
/// the UPDATE itself is re-sent. ASSUMPTION (the live run tells): a page's
/// own UPDATE is visible to its own GET within a few reads.
pub const HEAD_READS: u32 = 3;

/// [`PutPath::Wrapper`]: `Held` answers "absent" this many times before the
/// block is PUT again. The signer's own PUTs go out AFTER it answers
/// `Putting`, so an early absent can be honest (engineer2's review of
/// sdk#215); a re-PUT is harmless but re-sends the block.
pub const HELD_ABSENTS: u32 = 3;

/// The first wait before a backed-off re-ask (a `Held` absent, a retryable
/// signer refusal); it doubles each time, capped by [`rto::RTO_MAX_MS`].
pub const BACKOFF_MS: u64 = 100;

/// A time on the PAGE's clock, in MILLISECONDS. Every clock parameter of
/// [`Page`] and [`server::Server`] takes this, never a bare `u64`, so the
/// engine's clock — SECONDS, the protocol's `Tick` — cannot be handed a page
/// time by mistake (#215 did: every engine timer ran 1,000× fast).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Default)]
pub struct Ms(pub u64);

/// THE one place a page time becomes engine time: whole SECONDS.
fn engine_seconds(now: Ms) -> u64 {
    now.0 / 1_000
}

/// The only code epoch this build writes under.
const EPOCH: Epoch = Epoch(1);

/// With nothing else reading the register, a head read at least this often:
/// the subscription's renewal cadence. A `HeadChanged` from the node is a
/// hint the node may DROP (a full notification channel, an evicted
/// subscription), so an idle page must still learn of a head that moved
/// (the architect's attack on sdk#225).
pub const HEAD_BACKSTOP_MS: u64 = 120_000;

/// One page's writes: the engine, the executor state, and what to send.
pub struct Page {
    path: PutPath,
    /// This page's id in heads' `through` (COMMIT-LIFE ⁵): set once, from
    /// its first session; zeros until then.
    device: [u8; 16],
    /// Hold the engine's cut when a head displaces this page's published one
    /// at the SAME seq (review §1 on sdk#295): the Server may merge the
    /// displaced group, which must go at the front. Only a Server that
    /// releases the hold sets this.
    hold_on_displace: bool,
    /// The next signer request id this page issues: from 1, as `0` is
    /// `signer_proto::UNATTRIBUTED`.
    next_request: u32,
    engine: Engine<PageBlocks>,
    /// Blocks whose PUT was answered ok (an effect's `after` is judged here).
    confirmed: BTreeSet<Cid>,
    /// Effects held until their `after` set is confirmed, in emitted order.
    held: Vec<(BTreeSet<Cid>, Effect)>,
    /// Every label's publication (PUBLISH-LIFE, sdk#485): the head's and each SITE's `Life` (builder#117), written
    /// only by [`Pubs::on`] (private fields: the compiler holds it). A site's [`Publication`] is derived from its
    /// state; a Sign's id is never stored -- it is the one on its op on the wire.
    pubs: Pubs,
    /// [`PutPath::Wrapper`]: blocks to ask `Held` about again, when, and how
    /// many absents in a row.
    held_again: BTreeMap<Cid, (u64, u32)>,
    /// The node's answers for the assets audit's passes (`Effect::AuditAnswered`, sdk#530), until the audit takes them.
    audit_answers: Vec<AuditAnswer>,
    /// Blocks to ask `Held` about at the next flush (sdk#455): asked in BATCHES of up to MAX_HELD, one op each, when
    /// the ops leave ([`Page::take_ops`]). An id already in a batch in flight joins it there.
    held_asks: BTreeSet<Cid>,
    /// The next `Held` batch's number.
    next_held_batch: u32,
    /// Landings started, and the most UPDATEs one landing needed.
    landings: u32,
    most_landing_updates: u32,
    /// Repair PUTs the node's Block contract rejected (sdk#433): dropped, counted.
    repairs_rejected: u64,
    /// An OLD signer refused on a same-seq record while this page already
    /// stood on the register's head at that seq: the sign waits until a head
    /// read shows the register past it (sdk#225's S1b).
    old_signer_fork_at: Option<u64>,
    /// The records the signer signed for THIS page, by seq: `(root, bytes)`.
    /// What an equal-seq sighting is judged against — this page's claim at
    /// that seq, whose bytes it can land again if they win the tie-break.
    my_records: BTreeMap<u64, (Cid, Vec<u8>)>,
    /// When the register was last read (any head answer), for the backstop.
    last_head_at: u64,
    /// That read, whole: what an equal-seq tie-break hashes.
    last_head: Option<HeadRead>,
    /// A PUT to repeat at the next tick (a transient refusal).
    put_again: BTreeMap<Cid, Vec<u8>>,
    /// Blocks rebuilt from their group and PUT back (sdk#303): sent like a commit's PUT, but answered for NO
    /// commit -- an answer confirms nothing a commit or a head waits on. Left when a commit puts the same block.
    repair_puts: BTreeSet<Cid>,
    /// REPAIR's report (sdk#479): the blocks the node answered NotFound, the repair PUTs it ACKED, and the blocks it
    /// SERVED (verified bytes), each counted once. [`Page::repair_report`] derives every number from these and the
    /// engine's counts.
    missing_seen: BTreeSet<Cid>,
    repairs_acked: BTreeSet<Cid>,
    served_seen: BTreeSet<Cid>,
    /// Deadlines of the ops in flight, and each op to re-send.
    /// Every op in flight: when it is due again, the op to re-send, when it
    /// went out and on which attempt (Karn: only an attempt-1 answer samples).
    deadlines: BTreeMap<Waiting, Deadline>,
    /// The app's PUTs: where each stands, and when it was first sent (its
    /// budget runs from there).
    app_puts: BTreeMap<String, (AppPut, u64)>,
    /// The retry clock of every node call (`rto`), and the GET window.
    rto: rto::Rto,
    window: rto::Window,
    /// GETs waiting for a place in the window, in the order asked.
    get_queue: std::collections::VecDeque<Cid>,
    /// GETs LOST past the node's bound and asked again (sdk#447): when, and whether one answer has come since. The node
    /// does not dedupe, so the stalled earlier GET can still answer; a SECOND answer, arriving when nothing waits on the
    /// key, is the known overlap (the architect) -- dropped, counted, and recorded as
    /// `DroppedMsgs = DropReason::AnsweredAfterReask`. Forgotten once no earlier node GET can still be running.
    reasked: BTreeMap<Cid, (u64, bool)>,
    /// BACKGROUND ops waiting for the one background slot ([`Lane`]), in the order asked.
    bg_queue: std::collections::VecDeque<(Waiting, Op)>,
    /// Waits the in-crate tests class as Background (nothing on main is Background yet).
    #[cfg(test)]
    test_background: BTreeSet<Waiting>,
    /// The attempt a re-send continues from (set when an op times out).
    attempt_of: BTreeMap<Waiting, u32>,
    /// When each op still unanswered was FIRST sent: what "not answering for
    /// N s" counts from. Never a deadline (rule 8).
    first_of: BTreeMap<Waiting, u64>,
    /// The engine's own head read has been ANSWERED (a head, or certainly
    /// none): until then its tree is the empty one it started on, and a read
    /// answered from it would say "empty" about data that exists.
    recovered: bool,
    /// Has the engine been told its head (`HeadRead` / `HeadMissing`)?
    engine_has_head: bool,
    out: Vec<Op>,
    /// Every effect for a CLIENT (a write's state, a read's answer, a
    /// subscription's news), in the order the engine emitted them.
    client_fx: Vec<Effect>,
    /// The signer's why for each write its final refusal failed (sdk#500), said in the step that failed them and
    /// read by the `Server` with those notices ([`server::Server`]'s `keep_fates` takes it whole).
    signer_why: BTreeMap<(ClientId, WriteId), String>,
    /// Effects this executor does not act on (the read path's replies,
    /// subscriptions), for the caller.
    /// The lines said to the app (sdk#482): capped, drained by [`Page::take_unusable`], each recorded where said.
    unusable: unusable::Unusable,
    /// A VIEW (sdk#239): this page writes nothing of its own -- no commit op,
    /// ever -- and still puts back a block it REBUILT for a read (a repair
    /// restores existing content-addressed bytes: no key, no head moved).
    /// THE one owner of "read-only": page-io and the web Session ask here.
    read_only: bool,
    /// THE PUBLISHED-HEAD FLOOR (sdk#349): the seq an app was published at,
    /// or 0 for none. A head read below it is "not yet" -- the node served a
    /// copy from before the publish -- and is never adopted: it ends no wait,
    /// so the head is asked again on the RTO (a GET with subscribe). SEQ
    /// ONLY: a same-seq race may replace the published root (#225b), so seq N
    /// with any root is the published version.
    head_floor: u64,
    /// The last head read that came in BELOW the floor (`None`: missing), and
    /// how many did: what a view says while it waits.
    below_floor: Option<(Option<u64>, u32)>,
    now: u64,
    /// The clock when the page was made. No round trip can be longer than the page has existed: a sample that is
    /// was dated against another clock's origin (sdk#397), and `answered` says so.
    born: u64,
    /// THE PAGE'S RECORDING (sdk#386's instrument work), `None` until a host attaches one: every op it sends, how it
    /// ended, and the retry clock it used. Bounded (it drops and counts, never grows), and never an input: the page
    /// holds it only as a `Probe`, which returns nothing.
    rec: Option<obs::Rec>,
    /// The page's clock when the recorder was attached: where the recording's offsets count from.
    rec_start: u64,
    /// The page's clock when the current observation WINDOW began (sdk#399): its record's offsets count from here.
    obs_start: u64,
    /// Sends so far: the last send's label ordinal.
    sends: u32,
    /// The first send the recording saw: an op sent before the recorder was attached is not in it, and neither is
    /// its end (it would be an answer to a request the recording never made).
    rec_from: u32,
    /// The send order outran what a label carries, and the recording was told (once).
    rec_overflowed: std::cell::Cell<bool>,
    /// Every record the signer returned — invariant 2's evidence.
    signer_records: BTreeSet<Vec<u8>>,
}

impl Page {
    /// A page with a fresh engine. It reads its head first (`ReadHead`), as a
    /// delegate's engine did.
    /// Its clock starts at 0: a test page, whose clock the test moves from there.
    pub fn new(params: Params, path: PutPath) -> Page {
        Page::new_at(params, path, Ms(0))
    }

    /// [`Page::new`] with its clock starting at `now` (the page model varies the origin per seed, sdk#397).
    pub fn new_at(params: Params, path: PutPath, now: Ms) -> Page {
        let mut p = Page::unstarted(params, path, now);
        p.start();
        p
    }

    /// START the engine: it reads its head first. Apart from [`Page::unstarted`] so a host can attach the page's
    /// recording ([`Page::record_into`]) before the first op goes out.
    pub fn start(&mut self) {
        // The key is in the SIGNER's secret store; the engine only states
        // where its authority comes from.
        self.step(Event::Start { key: KeySource::SecretStore, epochs: vec![EPOCH] });
    }

    /// A page whose engine has not been STARTED: [`crate::server::Server`]
    /// starts it on the client's `Identity`, as the delegate's shell did.
    ///
    /// `now` is the page's clock when it is made, in the clock's own origin (a browser page's is `Date.now()`,
    /// EPOCH ms): every op is dated by it. A page whose clock started at 0 dated its first requests at 0 and took
    /// their answers as a round trip of ~1.8e12 ms -- an SRTT no later sample could bring down, the RTO pinned at
    /// its 60 s ceiling for the page's life, so a lost PUT waited a minute (V's first save, Phase 4 realnet).
    pub fn unstarted(params: Params, path: PutPath, now: Ms) -> Page {
        let engine = Engine::new(params, PageBlocks::default());
        Page {
            path,
            device: [0; 16],
            hold_on_displace: false,
            engine,
            confirmed: BTreeSet::new(),
            held: Vec::new(),
            pubs: Pubs::default(),
            held_again: BTreeMap::new(),
            audit_answers: Vec::new(),
            held_asks: BTreeSet::new(),
            next_held_batch: 0,
            landings: 0,
            most_landing_updates: 0,
            repairs_rejected: 0,
            old_signer_fork_at: None,
            my_records: BTreeMap::new(),
            last_head_at: 0,
            last_head: None,
            put_again: BTreeMap::new(),
            repair_puts: BTreeSet::new(),
            missing_seen: BTreeSet::new(),
            repairs_acked: BTreeSet::new(),
            served_seen: BTreeSet::new(),
            deadlines: BTreeMap::new(),
            app_puts: BTreeMap::new(),
            rto: rto::Rto::default(),
            window: rto::Window::default(),
            get_queue: Default::default(),
            reasked: BTreeMap::new(),
            bg_queue: Default::default(),
            #[cfg(test)]
            test_background: BTreeSet::new(),
            attempt_of: BTreeMap::new(),
            first_of: BTreeMap::new(),
            recovered: false,
            engine_has_head: false,
            out: Vec::new(),
            client_fx: Vec::new(),
            signer_why: BTreeMap::new(),
            unusable: Default::default(),
            read_only: false,
            head_floor: 0,
            below_floor: None,
            now: now.0,
            born: now.0,
            rec: None,
            rec_start: now.0,
            obs_start: now.0,
            sends: 0,
            rec_from: 1,
            rec_overflowed: std::cell::Cell::new(false),
            signer_records: BTreeSet::new(),
            next_request: 1,
        }
    }

    /// Any engine event from a client (a read, a subscription, a tick, a
    /// start), carried out like every other.
    pub fn event(&mut self, ev: Event) {
        self.client_event(ev);
    }

    /// A FORCED write (sdk#235, W8): every op key is read as `Expect::Any` — "I write
    /// this key whatever it holds" — so the engine takes it, counts it, and a
    /// `Lost` one is not re-sent. A write that depends on what was there says
    /// so with [`Page::write_reading`]; a reads-less write is refused as
    /// `Unread`, so there is no third way.
    pub fn write(&mut self, client: ClientId, write_id: WriteId, ops: Vec<(Vec<u8>, WriteOp)>) {
        let reads = ops.iter().map(|(k, _)| (k.clone(), engine::Expect::Any)).collect();
        self.write_reading(client, write_id, ops, reads);
    }

    /// A write that states what it READ (sdk#148): the engine checks each
    /// expectation against the tree the ops land on, and a read that no longer
    /// holds applies nothing and ends `Conflict`.
    pub fn write_reading(
        &mut self,
        client: ClientId,
        write_id: WriteId,
        ops: Vec<(Vec<u8>, WriteOp)>,
        reads: Vec<(Vec<u8>, engine::Expect)>,
    ) {
        self.client_event(Event::Write { client, write_id, ops, reads, deferred: false });
    }

    /// Straight to the engine, WRITES INCLUDED.
    ///
    /// A write made before the head is recovered would land on the EMPTY tree
    /// the engine starts on, and the page would sign that from the genesis
    /// over a register nobody read (1b). The page used to hold such writes
    /// itself; the ENGINE now parks one and answers `Busy` to the rest
    /// (sdk#223), which is the same rule one layer down — and, unlike the
    /// hold, it ANSWERS: a held write was invisible to the client's outbox,
    /// so nothing re-sent it and nothing reported it.
    fn client_event(&mut self, ev: Event) {
        self.step(ev);
    }

    /// The page's clock: the engine's tick, and every op past its deadline
    /// re-sent as it was.
    pub fn tick(&mut self, now: Ms) {
        let clock = now;
        let now = now.0;
        self.now = now;
        let late: Vec<Waiting> =
            self.deadlines.iter().filter(|(_, d)| now >= d.at).map(|(w, _)| w.clone()).collect();
        // A WITHDRAWN Background op whose deadline came due: its slot frees; nothing is re-sent or recorded.
        let (expired, late): (Vec<Waiting>, Vec<Waiting>) = late.into_iter().partition(|w| self.deadlines.get(w).is_some_and(|d| d.withdrawn));
        for w in expired {
            self.end(&w, End::TimedOut);
        }
        // A GET ON THE WIRE whose node GET is not over is SILENT, not lost (sdk#447): nothing is sent, the RTO does not
        // back off, the window does not halve -- the loopback lost nothing and the node is still fetching. Its deadline
        // moves to where that node GET is certainly over; only then is it a timeout (below), re-sent as a NEW node GET.
        let rto_now = self.rto.rto_ms();
        // A re-asked key's earlier node GET cannot answer once its own bound has passed again since the re-ask.
        self.reasked.retain(|_, (at, _)| now < node_get_over_at(*at, rto::RTO_MAX_MS as u64));
        let (silent, late): (Vec<Waiting>, Vec<Waiting>) = late.into_iter().partition(|w| {
            matches!(w, Waiting::Get(_)) && self.deadlines.get(w).is_some_and(|d| d.sent && now < node_get_over_at(d.sent_at, rto_now))
        });
        for w in silent {
            let d = self.deadlines.get_mut(&w).expect("listed");
            d.silent = true;
            d.at = node_get_over_at(d.sent_at, rto_now);
        }
        // RFC 6298 §5.5 — ONCE per tick, however many timed out. A PARKED GET
        // coming due timed nothing out: the node answered it.
        let timed_out = |w: &Waiting| self.deadlines.get(w).is_some_and(|d| d.sent);
        if late.iter().any(timed_out) {
            self.rto.timed_out();
        }
        // Every GET that timed out is LOST; the window decides whether that
        // begins a loss episode (`rto::Window::lost`).
        for w in &late {
            if let (Waiting::Get(_), Some(d)) = (w, self.deadlines.get(w).filter(|d| d.sent && d.lane == Lane::Interactive)) {
                self.window.lost(d.sent_at, d.attempt, now);
            }
        }
        for w in late {
            let d = self.end(&w, End::TimedOut).expect("listed");
            // A parked GET the engine no longer needs, or that the page now
            // holds (a repair rebuilt it), ends here -- held, unless an AUDIT
            // waits on it: only the node's answer serves an audit (W7, OP-LIFE
            // E2; the architect on #538).
            if let Waiting::Get(id) = w {
                let held = self.engine.blocks().get(&id).is_some();
                if !d.sent && ((held && !self.engine.readers_of(&id).audits) || !self.engine.readers_of(&id).any()) {
                    self.drop_get(id);
                    continue;
                }
            }
            let op = d.op.clone();
            self.attempt_of.insert(w.clone(), d.attempt);
            match w {
                // A GET nobody answered is SENT AGAIN on the RTO (rule 7),
                // never turned into a miss: silence is not an answer, and a
                // miss is what the engine used to count down to
                // `Unavailable` ("block … could not be had"). The attempt
                // count carries over, so "not answering for N s" counts
                // from the first send.
                // It is LOST: it left the in-flight count when its deadline
                // was removed, and its re-send QUEUES for a place like any
                // new ask (sdk#345) -- behind the GETs already waiting, and
                // never outside the window (rule 9: every byte is paced).
                Waiting::Get(id) => {
                    // A node GET LOST (past its bound): the one re-asked beside it may overlap it (sdk#447) -- in
                    // either lane.
                    if d.sent {
                        self.reasked.insert(id, (now, false));
                    }
                    // A BACKGROUND GET's re-send goes back through its lane (the slot, or behind it), never the window.
                    if d.lane == Lane::Background {
                        self.send_in(w, op, Lane::Background);
                    } else if !self.get_queue.contains(&id) {
                        self.get_queue.push_back(id);
                    }
                }
                // Rebuilt, not replayed: the published head it names as prev
                // may have moved since it was first sent.
                // A landing's request, or this commit's (or a site's): the state decides which (PUBLISH-LIFE).
                Waiting::Sign(label) => self.life_on(&label, Ev::SignLost),
                Waiting::PutApp(key) => self.send(Waiting::PutApp(key), op),
                _ => {
                    let resent = if let Waiting::Update(label) = &w { Some(label.clone()) } else { None };
                    self.send(w, op);
                    if let Some(label) = resent {
                        self.life_on(&label, Ev::UpdateResent);
                    }
                }
            }
        }
        // The lost GETs queued above take free places, in queue order.
        self.fill_gets();
        for (id, bytes) in std::mem::take(&mut self.put_again) {
            self.send(Waiting::Put(id), Op::Put { id, bytes });
        }
        // E10: the clock, to every label (its state decides: a backoff due, a verify due, a stale read-back).
        for label in self.pubs.labels() {
            self.life_on(&label, Ev::Due);
        }
        // THE BACKSTOP: a hint can be dropped, so an idle page reads the
        // register at least every HEAD_BACKSTOP_MS.
        if self.engine_has_head && !self.pubs.head().verifying() && !self.reading_head() && now.saturating_sub(self.last_head_at) >= HEAD_BACKSTOP_MS {
            self.last_head_at = now;
            self.send(Waiting::Hint, Op::ReadHead { label: Label::Head });
        }
        // A register that does not answer is asked again on the RTO for as
        // long as it takes (rules 7, 8) — the engine's own recovery read, and
        // the read that decides what a `NotNext` means — and `not_answering`
        // says for how long. Never turned into `HeadMissing` (that would open
        // an empty tree over a register merely unreachable, sdk#175), and
        // never given up.
        let due: Vec<Cid> = self.held_again.iter().filter(|(_, (at, _))| now >= *at).map(|(id, _)| *id).collect();
        for id in due {
            // Its count of absents in a row stays (HELD_ABSENTS reads it); it is not due again while this ask is out:
            // the answer sets its next time.
            if let Some(e) = self.held_again.get_mut(&id) {
                e.0 = u64::MAX;
            }
            self.ask_held(id);
        }
        // ENGINE TIME IS SECONDS: its `Tick` is the protocol's whole seconds
        // (`parity_age`, `reask_after` and the stall timer count them). The
        // page's clock is milliseconds; passed through as it was (#215), every
        // engine timer ran a thousand times fast — a put re-asked after 16 ms
        // instead of 16 s.
        self.step(Event::Tick(engine_seconds(clock)));
    }

    /// This page's device id in heads' `through` (COMMIT-LIFE ⁵). Zeros:
    /// none yet -- its heads carry no entry, and no witness is read. It MUST
    /// be unique per page LOAD (per engine): arrival numbers start again with
    /// every engine, so two engines under one id would read each other's
    /// `through` as their own and tell a write that did not land `Published`.
    /// The Server sets it from the page's first session, which a page load
    /// mints at random (one page, one session).
    pub fn set_device(&mut self, device: [u8; 16]) {
        if self.device == [0; 16] {
            self.device = device;
        }
    }

    /// THE AUDIT AS A READER (sdk#530, WANTED-LIFE W1/W7): pass `pass` wants block `id` from the NODE -- a reader of
    /// the one (block, GET) key, so no other reader's end can end the GET it waits on.
    pub fn audit_want(&mut self, id: Cid, pass: engine::PassId) {
        let fx = self.engine.step(Event::AuditWant { id, pass });
        self.carry_out(fx);
    }

    /// Pass `pass` no longer waits on `id` (replaced or ended, sdk#532): only its reader drops.
    pub fn audit_drop(&mut self, id: Cid, pass: engine::PassId) {
        let fx = self.engine.step(Event::AuditDrop { id, pass });
        self.carry_out(fx);
    }

    /// The node's answers for audit passes since the last take.
    pub fn take_audit_answers(&mut self) -> Vec<AuditAnswer> {
        std::mem::take(&mut self.audit_answers)
    }

    /// Ops to send, in order.
    /// PUT a contract the app names, by key: sent now, re-sent on the RTO
    /// until the node answers or a person cancels ([`Page::cancel_app_put`]).
    /// Asking again for a key that ENDED starts it over; one still pending is
    /// left alone.
    pub fn put_app(&mut self, key: String, now: Ms) {
        self.now = now.0;
        if matches!(self.app_puts.get(&key), Some((AppPut::Pending, _))) {
            return;
        }
        self.app_puts.insert(key.clone(), (AppPut::Pending, self.now));
        self.send(Waiting::PutApp(key.clone()), Op::PutApp { key });
    }

    /// Where the app's PUT of `key` stands; `None` if it was never asked.
    pub fn app_put(&self, key: &str) -> Option<&AppPut> {
        self.app_puts.get(key).map(|(p, _)| p)
    }

    /// A PERSON cancels a pending app PUT — the one end that is not the
    /// node's answer (rule 8), and it is named. Nothing more is sent for it.
    pub fn cancel_app_put(&mut self, key: &str) {
        if matches!(self.app_puts.get(key), Some((AppPut::Pending, _))) {
            let w = Waiting::PutApp(key.to_string());
            self.end(&w, End::Withdrawn);
            self.attempt_of.remove(&w);
            self.first_of.remove(&w);
            if let Some(p) = self.app_puts.get_mut(key) {
                p.0 = AppPut::Cancelled;
            }
        }
    }

    /// Send a page-io request ([`Ext`]) through this page's sender: its
    /// deadline, RTO and re-send are the page's, like every op's (rule 5).
    pub fn send_ext(&mut self, e: Ext, now: Ms) {
        self.now = now.0;
        self.send(Waiting::Ext(e), Op::Ext(e));
    }

    /// Its answer arrived: the deadline ends (and an attempt-1 answer is an
    /// RTO sample, as for every op).
    pub fn ext_answered(&mut self, e: Ext, now: Ms) {
        self.now = now.0;
        self.answered(&Waiting::Ext(e));
    }

    /// Is this request still waiting on an answer?
    pub fn ext_waiting(&self, e: Ext) -> bool {
        self.deadlines.contains_key(&Waiting::Ext(e))
    }

    /// Ops to send, in order. `Held` asks are batched HERE (sdk#455): the one place every op leaves, so all asked in
    /// the step go out together, one op per up to MAX_HELD ids.
    pub fn take_ops(&mut self) -> Vec<Op> {
        self.flush_held();
        std::mem::take(&mut self.out)
    }

    /// Write states the engine reported, for the app.
    pub fn take_notices(&mut self) -> Vec<(ClientId, WriteId, State)> {
        let mut out = Vec::new();
        self.client_fx.retain(|f| match f {
            Effect::Notify { client, write_id, state } => {
                out.push((*client, *write_id, *state));
                false
            }
            _ => true,
        });
        out
    }

    /// Every client-facing effect, in the order the engine emitted it.
    pub fn take_client(&mut self) -> Vec<Effect> {
        std::mem::take(&mut self.client_fx)
    }

    /// Things this page could not do, by reason.
    /// Make this page a VIEW ([`Page::read_only`]): for good, set once when
    /// the page is made a reader of somebody's head.
    pub fn set_read_only(&mut self) {
        self.read_only = true;
    }

    /// See `hold_on_displace`: the Server that merges turns it on.
    pub fn hold_on_displace(&mut self) {
        self.hold_on_displace = true;
    }

    pub fn cut_held(&self) -> bool {
        self.engine.cut_held()
    }

    /// The hold ends with nothing to merge.
    pub fn release_cut(&mut self) {
        let fx = self.engine.release_cut();
        self.carry_out(fx);
    }

    /// A merge's writes, at the FRONT of the queue (review §1 on sdk#295).
    pub fn merge_front(&mut self, client: ClientId, writes: Vec<engine::MergeWrite>) {
        let fx = self.engine.merge_front(client, writes);
        self.carry_out(fx);
    }

    /// The next write taken is a re-run that spent `tries` (ONE budget).
    pub fn carry_tries(&mut self, tries: u32) {
        self.engine.carry_tries(tries);
    }

    pub fn clear_carried_tries(&mut self) {
        self.engine.clear_carried_tries();
    }
}

/// Is this the kind of answer a SIGN request gets? `Signed`, `AlreadySigned`,
/// `NotNext`, or a refusal the sign verb gives; not `Held`, `Provisioned`,
/// `Register`, or a refusal only Held or Provision gives.
fn answers_a_sign(a: &signer_proto::Answer) -> bool {
    use signer_proto::{Answer as A, Why};
    match a {
        A::Signed(_) | A::AlreadySigned(_) | A::NotNext { .. } => true,
        A::Refused(w) => !matches!(
            w,
            Why::BlockCount { .. } | Why::KeyAlreadyProvisioned | Why::RegisterChanged
        ),
        A::Provisioned | A::Held { .. } | A::Register { .. } => false,
    }
}

#[cfg(test)]
mod tests;
