//! WHAT GOES OUT AND WHAT COMES BACK: the operations a page asks its web layer to send, and the answers it is told.

use super::*;

/// Where a block's PUT goes, and so what CONFIRMS it (`PutConfirmed`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PutPath {
    /// The page PUTs to its OWN node through the client API. The PUT's answer
    /// confirms it (main's ruling for sdk#213: a page-PUT block is served,
    /// measured 20/20).
    Page,
    /// The signer puts it (put-with-code, the wrapper path). No PUT answer
    /// reaches the page's connection (sdk#214: 0 in 5 s), and a client GET of
    /// a delegate-put block on a peered node is NotFound (F55). So a put's
    /// answer confirms NOTHING: the page asks the signer's read-local verb
    /// ([`Op::AskHeld`]) and only `Held { present: true }` confirms.
    Wrapper,
}

/// A client-API operation for the web layer to frame and send.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Op {
    /// PUT the Block contract for `id` with these bytes (the block's body).
    Put { id: Cid, bytes: Vec<u8> },
    /// GET the Block contract for `id`.
    Get { id: Cid },
    /// Ask the signer to sign `(prev → seq, root)`, as signer request `id`
    /// (SG02): the answer carries it back, and only the answer under the id of
    /// the sign in flight is taken as its answer. A fresh id per ask.
    /// `ledger`: the bytes after the root in the value to sign (its PREV and
    /// every page's `through`, this page's updated: [`Page::sign_ledger_of`]).
    Sign { id: u32, prev_seq: u64, prev_root: Cid, seq: u64, root: Cid, ledger: Vec<u8>, label: Label },
    /// UPDATE the label's record with exactly these bytes (a signed record): the head Register's UPDATE, or a
    /// site's PUT of its framing around them (builder#117; page-io holds the web part).
    Update { label: Label, state: Vec<u8> },
    /// GET the label's record: the head Register, or a site contract (GET with subscribe either way).
    ReadHead { label: Label },
    /// Ask the signer's read-local verb whether the node holds these blocks now: 1..=[`signer_proto::MAX_HELD`]
    /// ids in ONE op (sdk#455; KEEPER §7: one op for 39 blocks took 21–23 ms, one per block ~22.5 ms each). `batch`
    /// names the op, as `Sign`'s id does: its answer carries it back. The ids live here and nowhere else.
    AskHeld { batch: u32, ids: Vec<Cid> },
    /// PUT a contract the APP names (a published web container, builder#104),
    /// by its key. The bytes stay with the web layer, which frames the same
    /// PUT again at every deadline; the PAGE owns the deadline, the re-send
    /// and the end ([`AppPut`]), as for every other op.
    PutApp { key: String },
    /// A request page-io frames ([`Ext`]); the page owns its deadline.
    Ext(Ext),
}

/// What arrived, as the web layer decoded it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Answer {
    PutOk(Cid),
    PutRefused { id: Cid, transient: bool },
    Got { id: Cid, bytes: Vec<u8> },
    GetMissed(Cid),
    /// A signer answer and the id of the request it answers, as
    /// `wire::signer::read_answer` decoded it (SG02) — the merged type, not a
    /// copy of it.
    Signer { id: u32, answer: signer_proto::Answer },
    /// The label's UPDATE (a site's PUT) was answered. It says NOTHING about
    /// which record the node kept (F56).
    Updated { label: Label },
    /// The label's record as read: its seq and whole VALUE ([`HeadRead`]), or
    /// `None` if there is none (a NotFound: the GetFail split).
    Head { label: Label, read: Option<HeadRead> },
    /// The signer's synchronous local read of an [`Op::AskHeld`]'s blocks: `present[i]` answers the op's `ids[i]`
    /// (the signer's own frame, 1:1). A short answer leaves the rest UNKNOWN: asked again, counted, loud in debug.
    Held { batch: u32, present: Vec<bool> },
    /// The node acknowledged the app's PUT of this contract key.
    AppPutOk(String),
    /// The node refused the app's PUT of this contract key, in its words.
    AppPutRefused { key: String, said: String },
    /// An op this page sent that its HOST will not send (a read-only page's
    /// `Update` or `Sign`: never produced, so this is loud), in the host's
    /// words. It ENDS every wait on that op -- nothing waits on a frame that
    /// never left. (An app's PUT has its own: [`Answer::AppPutRefused`].)
    NotSent { op: Op, why: String },
    /// The node refused a site's PUT, in its words (builder#117): the publication ENDS `Refused`.
    SiteRefused { app: String, said: String },
    /// The node ANSWERED a site's read-back with a state this page cannot read (bigger than it reads, `wire`'s one
    /// bound), in words: an answer (rule 8), so the publication ENDS `Refused` and the read is not asked again --
    /// never a silence re-asked for ever.
    SiteUnreadable { app: String, said: String },
}

/// Where an app's PUT ([`Op::PutApp`]) stands. It is re-sent on the RTO
/// until the node ANSWERS (rule 7) — acknowledged, or refused in the node's
/// words — or a person CANCELS it: no time ends it (rule 8). While it waits,
/// [`Page::not_answering`] says for how long.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AppPut {
    Pending,
    Put,
    Refused(String),
    Cancelled,
}

/// A request page-io frames that is not an engine op — the signer's
/// registration, its first request, the record query — sent, re-sent and
/// answered through THIS page's sender like every op (rule 5): one deadline,
/// one RTO, no timer of page-io's own.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Ext {
    /// Register the signer delegate.
    RegisterSigner,
    /// The signer's first request: which Register it signs for, or provision.
    SignerFirst,
    /// Ask the signer whether it holds a record for this register.
    AskRecord,
}

/// WHICH WORK AN OP IS (KEEPER §7, OBSERVABILITY §3): the person's INTERACTIVE work, or BACKGROUND work -- an
/// audit, an observation commit -- that the page keeps to ONE op on the node's one queue, outside the interactive GET
/// window, so interactive work waits behind at most one background op. One lane for all background work: two lanes
/// would put two background ops on the node's queue.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Lane {
    Interactive,
    Background,
}

/// WHICH RECORD a publication is (builder#117): the person's data HEAD, or one of their SITES by app id. ONE
/// sequence -- read, sign, write, read back -- keyed by it; what differs per row is a stated label fact (the module
/// table). The engine's events are the Head's only.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Label {
    Head,
    Site(String),
}

/// What a site publication waits on while the signer answers `HeadUnknown` (builder#117).
pub const WAITING_FOR_SITE: &str = "waiting for this node to fetch the site";

/// A SITE's publication (builder#117): how it ended, or that it has not -- the ONE owner of that fact.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Publication {
    /// In flight. `waiting_for`: what it waits on when that is not the node's silence -- the signer said
    /// `HeadUnknown` (a record ahead of anything its node holds: this node has not fetched the site yet), re-asked
    /// on the backoff with no end (rule 8). `None` while it is simply out.
    Publishing { waiting_for: Option<&'static str> },
    /// The site record read back is this publication's: `version` is live.
    Published { version: u64 },
    /// Another publication is live at `version` (another device, or a later one): reported, never overwritten
    /// (the architect's Q2); publishing again is the person's act.
    Superseded { version: u64 },
    /// The signer or the node refused, in its words (`FromApp`, `BadLabel`, ...).
    Refused(String),
    /// The person cancelled it (the one end that is not an answer: rule 8).
    Cancelled,
}
