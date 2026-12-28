//! AN OP IN FLIGHT: what the page waits on, until when, and how the wait ended.

use super::*;

/// What a waiting request is, in words a page can show.
pub(crate) fn waiting_name(w: &Waiting) -> String {
    match w {
        Waiting::Put(_) => "a block's save".into(),
        Waiting::Held(_) => "a block check".into(),
        Waiting::Get(_) => "a block read".into(),
        Waiting::Sign(Label::Head) => "the signer".into(),
        Waiting::Update(Label::Head) => "the head's update".into(),
        Waiting::Warm | Waiting::RecoverHead | Waiting::Verify | Waiting::ReadBack(Label::Head) | Waiting::Hint => "the head read".into(),
        Waiting::Sign(Label::Site(app)) => format!("the signer (site {app})"),
        Waiting::Update(Label::Site(app)) => format!("site {app}'s publication"),
        Waiting::ReadBack(Label::Site(app)) => format!("site {app}'s read"),
        Waiting::PutApp(_) => "the app's publication".into(),
        Waiting::Ext(Ext::RegisterSigner) => "the signer's registration".into(),
        Waiting::Ext(Ext::SignerFirst) => "the signer".into(),
        Waiting::Ext(Ext::AskRecord) => "the signer's record".into(),
    }
}

/// An op in flight.
#[derive(Debug, Clone)]
pub(crate) struct Deadline {
    /// Its LANE, classed once when it went out ([`Page::lane_of`]); only ever PROMOTED to Interactive after.
    pub(crate) lane: Lane,
    /// A BACKGROUND op WITHDRAWN while on the wire (the architect, engineer2's finding on step 2): the page no longer
    /// waits on it, but the node still holds it, so it keeps the lane's ONE slot until its answer comes (dropped) or
    /// its deadline comes due, whichever is first. Never re-sent; its end was recorded once, at withdraw.
    pub(crate) withdrawn: bool,
    pub(crate) at: u64,
    /// The deadline it was given when SENT: a re-arm never moves it past this
    /// (sdk#378).
    pub(crate) armed: u64,
    pub(crate) op: Op,
    pub(crate) sent_at: u64,
    pub(crate) attempt: u32,
    /// `false`: PARKED -- a GET the node answered NotFound (or with bytes
    /// that are not its id), due to be sent again at `at` on the same
    /// per-op backoff as a silent one. Not on the wire: it holds no window
    /// place, and coming due is not a timeout.
    pub(crate) sent: bool,
    /// Re-sent on a NEW socket after a reconnect (sdk#376): its answer can only
    /// be to that re-send, but it is still not a first send, so (Karn) its
    /// answer is no RTT sample.
    pub(crate) resent: bool,
    /// The send this deadline is for, in the page's own SEND ORDER: the recording's label for it
    /// (`Label { Request, ordinal }`). A re-send is a new send. Never the op's block id (a foreign id).
    /// Also its place in the node's ONE queue for this client (F61, sdk#390): the order it went on the wire.
    pub(crate) seq: u32,
    /// Sent into an EMPTY queue: nothing was on the wire ahead of it, so its answer times the node's service plus the
    /// path -- the only answer that is an RTT sample (sdk#390). A queued op's answer also times its wait.
    pub(crate) alone: bool,
    /// A GET whose deadline passed while the node's OWN GET for it may still be running (sdk#447, the architect): the
    /// page→node socket is loopback and the node does not dedupe client GETs, so a re-send would only add another
    /// network GET of the same key. It stays on the wire and keeps its window place (rule 9's backpressure), but it has
    /// left the node's one client queue: it is no place in `ahead`, never re-armed, and its answer is no sample.
    pub(crate) silent: bool,
}

/// When the node's own GET for a send made at `sent_at` is certainly over: its bound on a GET against silent peers
/// ([`rto::NODE_GET_BOUND_MS`], F64) plus ONE RTO of margin, here at the use site (the architect). Until then a GET
/// the node has not answered is SILENT, never lost.
pub(crate) fn node_get_over_at(sent_at: u64, rto: u64) -> u64 {
    sent_at.saturating_add(rto::NODE_GET_BOUND_MS as u64).saturating_add(rto)
}

/// The wait of a FIRST send with `ahead` ops on the wire before it, at an RTO of `rto`: the node answers one client's
/// ops in one sequence (F61), so each op ahead is one more RTO, capped at the RTO's ceiling (sdk#390, the architect).
/// THE one arming formula: at the send, and at every re-arm.
pub(crate) fn queued_wait(rto: u64, ahead: u64) -> u64 {
    rto.saturating_mul(1 + ahead).min(rto::RTO_MAX_MS as u64)
}

/// How an op on the wire ENDED, as the page's recording says it (sdk#386's instrument work).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum End {
    /// The node answered it.
    Answered,
    /// Its deadline passed unanswered: it is sent again (rule 7).
    TimedOut,
    /// Nobody needs it any more (superseded, cancelled, stood in for by a push, the socket replaced).
    Withdrawn,
}

/// The recording's SITE for an op: its kind, a compile-time name, and nothing of what it is about.
pub(crate) fn op_site(w: &Waiting) -> instrument::Site {
    use instrument::Site;
    match w {
        Waiting::Put(_) => Site::of("page::op::put"),
        Waiting::Held(_) => Site::of("page::op::held"),
        Waiting::Get(_) => Site::of("page::op::get"),
        Waiting::Sign(_) => Site::of("page::op::sign"),
        Waiting::Update(_) => Site::of("page::op::update"),
        Waiting::Warm => Site::of("page::op::warm"),
        Waiting::RecoverHead => Site::of("page::op::recover-head"),
        Waiting::Verify => Site::of("page::op::verify"),
        Waiting::ReadBack(_) => Site::of("page::op::read-back"),
        Waiting::Hint => Site::of("page::op::hint"),
        Waiting::PutApp(_) => Site::of("page::op::put-app"),
        Waiting::Ext(_) => Site::of("page::op::ext"),
    }
}

/// Which op a deadline is for.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum Waiting {
    Put(Cid),
    /// An [`Op::AskHeld`] batch, by its number; its ids are its op's.
    Held(u32),
    Get(Cid),
    Sign(Label),
    Update(Label),
    /// A register read whose answer nobody judges: it only makes the node
    /// hold the register, so the signer's synchronous read can see a head
    /// (`Refused(HeadUnknown)`).
    Warm,
    /// The engine's own head read (recovery, `Effect::ReadHead`).
    RecoverHead,
    /// A register read that decides what a `NotNext` means (invariant 1b).
    Verify,
    /// The read-back after an UPDATE (a site's: also its first read, before it signs).
    ReadBack(Label),
    /// A register read on the node's `HeadChanged` hint, or the idle
    /// backstop ([`HEAD_BACKSTOP_MS`]): is there a head this page has not
    /// adopted?
    Hint,
    /// An app's PUT of this contract key ([`Op::PutApp`]).
    PutApp(String),
    /// A page-io request ([`Op::Ext`]).
    Ext(Ext),
}
