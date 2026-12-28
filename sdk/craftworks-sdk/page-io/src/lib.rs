//! # page-io: the page executor's I/O over Freenet's client API (ruling B, part 2)
//!
//! [`page::server::Server`] answers the page ↔ engine protocol in-process and
//! emits [`page::Op`]s; this crate is the ONLY place they become client-API
//! frames (`wire`, `wire::signer`) and the node's answers become
//! [`page::Answer`]s again (main's condition 3: no other path to the node).
//! Sans-IO like everything under it: frames in, frames out, and the time.
//!
//! | op | frame |
//! |---|---|
//! | `Put { id, bytes }` | PUT of the Block contract for `id` (`wire::block`), state `kind ‖ body` |
//! | `Get { id }` | GET of that contract |
//! | `ReadHead` | GET **with subscribe** of the head Register: on a peered node a delegate-created register is not served to a bare GET (F55), and the subscription is how a head move reaches the page |
//! | `Update { state }` | the first head this page has never seen a register for → PUT of the Register contract (it CREATES it); after that, UPDATE |
//! | `Sign { id, .. }` | `wire::signer::frame_sign` under the request's own id (SG02) |
//! | `AskHeld { batch, ids }` | ONE `wire::signer::frame_held` of the blocks' contracts (1..=MAX_HELD, sdk#455) |
//!
//! | answer | becomes |
//! |---|---|
//! | `Got` of the Register | `Head(record)`; the register now exists |
//! | NotFound of the Register | `Head(None)` ONLY if the signer holds no record for it (asked once, `ask_record`); otherwise silence — re-asked on the RTO with no end, shown as "not answering for N s" (sdk#175; a peered NotFound can be false, F55) |
//! | a REFUSED GET (`ContractError::Get`) of anything | nothing: it says nothing about the contract, so it is not an answer — re-asked on the RTO (rule 7), never read as absent |
//! | `Got` of a block | `Got { id, body }` (the executor verifies it against its id) |
//! | NotFound of a block | `GetMissed` |
//! | `Ack(Put)` of a block | `PutOk` |
//! | `Ack(Put)` / `Ack(Updated)` of the Register | `Updated` (it says nothing more, F56); the register exists |
//! | a signer answer | `Signer { id, answer }`; a `Held { present }` goes back to the blocks its id asked about |
//! | `Ack(Put)` / `PutFailed` of any OTHER contract | handed back unread ([`PageIo::take_others`]): the app's own PUTs ([`PageIo::put_contract`], builder#104) are the caller's to match |
//!
//! THE FIRST-PUT RACE: two pages on one key both see no register and both
//! PUT it. The signer signs ONE record from the genesis (at most one
//! signature per prev), so the second page is answered `AlreadySigned` with
//! the FIRST record and PUTs the same bytes: an equal decision, the held
//! bytes win (F56 only ever displaced DIFFERENT roots). Neither PUT fails;
//! the loser's own commit is judged by the read-back and told `Lost`.

use freenet_prolly::Cid;
use freenet_stdlib::prelude::*;
use page::server::{Server, SignerFacts};
use page::{Answer, Ext, Label, Ms, Op, Publication};
use std::collections::BTreeMap;
use wire::{DelegateKey, Incoming};

mod opening;
mod app_publish;
mod addresses;
mod inbound;
mod outbound;
mod publishing;
mod standing;
pub use addresses::{open_pointer, site_contract, site_id_of_address, site_id_of_path, site_text, AddressRefused, PointerRefused};
#[cfg(test)]
mod seeded;
use app_publish::{AppPublishState, PublishEffect, PublishEvent};
pub use app_publish::{AppPublish, SetLine, SetProgress};
use opening::{Cell, First, HeadEffect, HeadEvent, HeadKnownState, HeadSub, HeadSubState, OpenEffect, OpenEvent, Opening, OpeningState, SubEvent, Via};

/// What the page needs to know about the platform: the Block contract's code
/// (a page PUT carries it), the head Register's code and params, and the
/// signer delegate's key.
pub struct Artefacts {
    pub block_code: Vec<u8>,
    pub register_code: Vec<u8>,
    pub register_params: Vec<u8>,
    pub signer: DelegateKey,
}

/// What the node's signer said to [`PageIo::ask`]: whose node this is.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Asked {
    /// It signs for this Register (instance id): the node holds this key.
    Register([u8; 32]),
    /// The signer is there and holds no key.
    NoKey,
    /// The node has no signer delegate at all (a node that never opened this
    /// person's tree): measured on 0.2.136, it answers the request EMPTY.
    /// In its words.
    NoSigner(String),
    /// The node or the signer refused: in their words.
    Refused(String),
}

/// What every refusal of a view says first (a reader, `PageIo::reader`).
pub const READ_ONLY: &str = "read-only: this is a view of somebody's published data, and writing needs write access";

/// MAY THIS PAGE WRITE a head ([`PageIo::may_write`]): the ONE decision
/// inputs are shown from and writes are refused by (DATA-SOURCE; the
/// architect's point 5).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MayWrite {
    Yes,
    No(String),
    /// The signer ANSWERED and did not say yes or no for this head (it
    /// refused to say, or refused the provisioning): inputs are shown
    /// DISABLED, with this reason.
    Unknown(String),
    /// NOT DECIDED YET: the signer has not answered (still asking, or silent
    /// -- rule 8, silence is not an answer). A write WAITS for the answer;
    /// inputs are shown disabled meanwhile, with this reason.
    Undecided(String),
}

/// The head subscription as page-io can honestly report it (sdk#259).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HeadSubscription {
    /// The head was read with `subscribe`.
    pub asked: bool,
    /// The node answered that read: it holds this page's subscription.
    pub answered: bool,
    /// Head moves the subscription has delivered.
    pub changes: usize,
    /// Head reads answered with a failure (no head yet, a refusal, or F55).
    pub failed: usize,
    /// Opening ended, in words: no head read is coming.
    pub ended: Option<String>,
}

/// What a page tells its app about being kept up to date (sdk#259): the
/// MAPPING from the facts above to `LiveMode`, here — beside the facts, and
/// natively testable — rather than inside the web Session, which no native
/// test can build (a mutant that made "subscribed" unreachable there survived
/// every suite).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LiveMode {
    /// `HeadSubscribed` or `Polled`.
    pub mode: &'static str,
    /// Why not, in words; empty when subscribed.
    pub why: String,
    /// Head moves the subscription has delivered.
    pub head_changes: usize,
}

impl LiveMode {
    /// A connection with no page yet.
    pub fn no_page() -> LiveMode {
        LiveMode { mode: "Polled", why: "there is no page on this connection yet".into(), head_changes: 0 }
    }
}

impl HeadSubscription {
    /// The report, in the order a reader should look: ANSWERED wins over
    /// everything (a failure counted before the head existed does not undo a
    /// subscription the node now holds); then an opening that ENDED; then
    /// head reads the node FAILED; then asked-and-unanswered; then unasked.
    pub fn live_mode(&self) -> LiveMode {
        let tick = " The tick keeps the data right meanwhile.";
        let (mode, why) = if self.answered {
            ("HeadSubscribed", String::new())
        } else if let Some(said) = &self.ended {
            ("Polled", format!("opening ended, so the head is never read: {said}"))
        } else if self.failed > 0 {
            (
                "Polled",
                format!(
                    "the node answered the head read with a failure {} time(s) — no head yet, a refusal, or a peered node's false NotFound (F55); it is asked again.{tick}",
                    self.failed
                ),
            )
        } else if self.asked {
            ("Polled", format!("the head read with subscribe has not been answered yet.{tick}"))
        } else {
            ("Polled", "the head has not been read on this connection yet".to_string())
        };
        LiveMode { mode, why, head_changes: self.changes }
    }
}

/// A site this page reads: its instance id, and WHY it holds it (one list of sites, sdk#493).
struct Site {
    id: [u8; 32],
    role: SiteRole,
}

impl Site {
    /// Its contract key, when this page PUBLISHES it (a PUT's or a change's answer names it); an audited site has none
    /// this page follows.
    fn published_key(&self) -> Option<&str> {
        match &self.role {
            SiteRole::Publishing { key, .. } => Some(key),
            SiteRole::Auditing => None,
        }
    }
}

/// Why a page holds a site. ONE read (rule 4): a site is read by the same GET whether it is published or audited;
/// only a publisher PUTs, signs and follows it.
enum SiteRole {
    /// Being published from this page (builder#117): its contract (code + relabelled params), key and web part.
    Publishing { contract: ContractContainer, key: String, web: Vec<u8> },
    /// Being AUDITED (a keeper's pass, sdk#493): read only, never put, signed or followed.
    Auditing,
}

/// Why a site cannot be published or linked yet: the node's signer has not named the Register (the key) this
/// page signs under, so there is no authority to relabel. Not a "no": it waits on the signer's answer.
pub const NO_REGISTER_YET: &str = "not yet: the node's signer has not said which key this head signs under";

/// A site this page could READ BACK (the TooLargeToSend of a site, src/writes.rs's kind): its web within
/// `wire::MAX_SITE_WEB`, so the state the node answers -- the web behind the site's signed record -- is within the
/// one bound a page reads. A larger one is refused by name, before anything is sent: its publication could never
/// be read back, and would wait for ever.
fn site_fits(app: &str, web: &[u8]) -> Result<(), String> {
    if web.len() > wire::MAX_SITE_WEB {
        return Err(format!(
            "{app}'s site is {} bytes, over the {} a site's read-back can carry (wire::MAX_SITE_WEB): it could never be read back",
            web.len(),
            wire::MAX_SITE_WEB
        ));
    }
    Ok(())
}

pub struct PageIo {
    pub server: Server,
    art: Artefacts,
    register: ContractContainer,
    register_id: [u8; 32],
    register_key: String,
    /// DOES THE HEAD EXIST (OPENING.md, Machine 2): read, "no head" said, the signer's record, or named. Changed
    /// only by [`PageIo::head`].
    head_known: HeadKnownState,
    /// THE HEAD SUBSCRIPTION, as page-io can honestly report it (sdk#259):
    /// whether the GET-with-subscribe has been SENT, whether the node has
    /// ANSWERED it, and how many head moves it has delivered. A page that
    /// believed it was being notified while it was polling is the failure
    /// `LiveMode` exists to make impossible, and on the page path the
    /// subscription is page-io's, not the Session's.
    /// Machine 3 (sdk#490): asked, and answered or proven. Its one writer is its own `step` (by type).
    head_sub: HeadSubState,
    head_changes: usize,
    /// Head reads the node answered with a FAILURE: no head yet, a refusal,
    /// or a peered node's false NotFound (F55) — page-io cannot tell which,
    /// and says so rather than guessing (sdk#259).
    head_failed: usize,
    /// Blocks in flight, by contract id and by key string (a PUT's answer
    /// names the key).
    by_contract: BTreeMap<[u8; 32], Cid>,
    by_key: BTreeMap<String, Cid>,
    /// `Held` asks in flight, by signer request id: the page's batch it answers (the ids are the batch's op's, sdk#455).
    held: BTreeMap<u32, u32>,
    next_held_id: u32,
    /// A READER's own node's signer, for `Held` ONLY (sdk#493: a keeper auditing someone else's app). By TYPE it frames
    /// nothing else, so a reader still cannot Sign, Update or provision. `None`: a plain reader, whose `Held` asks are
    /// answered "not held" here and fetched.
    held_signer: Option<wire::signer::HeldSigner>,
    frames: wire::Reassembler,
    stream: u32,
    out: Vec<Vec<u8>>,
    replies: Vec<Vec<u8>>,
    /// The lines said to the app (sdk#482): capped, drained by [`PageIo::take_unusable`], each recorded where said.
    unusable: page::unusable::Unusable,
    /// Node errors that named no op (sdk#433), counted by reason code ([`wire::Refused::code`]).
    node_errors: BTreeMap<&'static str, u64>,
    /// THE PAGE'S STANDING WITH ITS NODE'S SIGNER (OPENING.md, Machine 1): new, asking, an owner registering /
    /// querying / needing a key / provisioning / open / refused, or a reader. Changed only by [`PageIo::open`].
    opening: OpeningState,
    /// Events that landed in an IMPOSSIBLE cell of either machine (an answer to a request that state never sent):
    /// a diagnostic, never a panic (#450); the model test holds it at 0.
    impossible_cells: u64,
    /// "No head" was said and then the signer held a record (another tab or device signed first; H1's premise moved).
    no_head_contradicted: u64,
    /// Node answers about contracts that are not this page's register or
    /// blocks — the app's own PUTs — handed back unread (`take_others`).
    others: Vec<Incoming>,
    /// The app's PUTs by contract key: the exact contract and state, framed
    /// again whenever the page re-sends [`Op::PutApp`].
    app_contracts: BTreeMap<String, (ContractContainer, WrappedState)>,
    /// SITES being published (builder#117), by app: the site contract and the web part the page's record is
    /// framed around. The page owns the publication; these bytes are page-io's only while it is `Publishing`
    /// and are dropped when it ends (no app PUT entry: the site's PUT is the page's `Update`).
    sites: BTreeMap<String, Site>,
    /// APP PUBLISHES (sdk#516), by app: each one's state (one writer by type), the apps whose sets name a piece's key
    /// (the SDK's pieces are shared by every app of a build), and each app's site to send once its sets are at k.
    publishes: BTreeMap<String, AppPublishState>,
    publish_of_key: BTreeMap<String, std::collections::BTreeSet<String>>,
    publish_sites: BTreeMap<String, (Vec<u8>, Vec<u8>)>,
    /// A reader's stream-id range (`reader`), in the top byte; 0 for the
    /// person's own page, which keeps the whole space below it.
    stream_base: u32,
    /// The signer's container, framed again whenever the page re-sends its
    /// registration.
    signer_container: Option<DelegateContainer>,
}

/// A PUT of ours a node refusal names (sdk#516): the one finality rule, [`PageIo::put_refused`], decides it.
enum Refused {
    Block(Cid),
    /// An app contract's PUT (`put_contract`: a load piece, a container), by its key.
    App(String),
    /// A site's PUT (its publication, builder#117), by its app.
    Site(String),
}

/// The counter part of a reader's stream id; the top byte is its range.
const STREAM_COUNTER: u32 = 0x00FF_FFFF;

/// The id the record query goes out under.
const RECORD_QUERY_ID: u32 = (1 << 31) - 2;

/// The id the "which Register do you sign for?" query goes out under (`begin`).
const REGISTER_QUERY_ID: u32 = (1 << 31) - 3;

/// A root no node holds: the record query names it so that nothing can be
/// signed (see `ask_record`).
const UNHELD_ROOT: [u8; 32] = [0xA5; 32];

/// The id a provisioning request goes out under: far from the executor's own
/// sign ids (from 1) and from the `Held` ids (from 2³¹).
const PROVISION_ID: u32 = (1 << 31) - 1;

/// The page's I/O as the store's host (READ-STATE): a call on the server is
/// carried out at once — its node ops framed, its replies kept for the client.
impl page::server::Host for PageIo {
    fn with_server<R>(&mut self, f: impl FnOnce(&mut Server) -> R) -> R {
        let r = f(&mut self.server);
        self.pump();
        r
    }
    fn peek<R>(&self, f: impl FnOnce(&Server) -> R) -> R {
        f(&self.server)
    }
    fn client(&mut self, frame: &[u8]) {
        PageIo::client(self, frame);
    }
    fn take_replies(&mut self) -> Vec<Vec<u8>> {
        PageIo::take_replies(self)
    }
}

impl PageIo {
    pub fn new(server: Server, art: Artefacts) -> PageIo {
        PageIo::build(server, art, OpeningState::owner(), HeadKnownState::unknown())
    }

    /// The ONE constructor: each machine starts in the state its kind of page starts in (an owner's page `New` /
    /// `Unknown`, a reader `Reader` / `Named`), and from then on only its transition function changes it.
    fn build(server: Server, art: Artefacts, opening: OpeningState, head_known: HeadKnownState) -> PageIo {
        let register = ContractContainer::from(ContractWasmAPIVersion::V1(WrappedContract::new(
            std::sync::Arc::new(ContractCode::from(art.register_code.clone())),
            Parameters::from(art.register_params.clone()),
        )));
        let mut register_id = [0u8; 32];
        register_id.copy_from_slice(&register.key().id().as_bytes()[..32]);
        let register_key = register.key().to_string();
        PageIo {
            server,
            art,
            register,
            register_id,
            register_key,
            head_known,
            head_sub: HeadSubState::unasked(),
            head_changes: 0,
            head_failed: 0,
            by_contract: BTreeMap::new(),
            by_key: BTreeMap::new(),
            held: BTreeMap::new(),
            // High, so it never meets the executor's own sign ids (from 1).
            next_held_id: 1 << 31,
            held_signer: None,
            frames: wire::Reassembler::default(),
            stream: 0,
            out: Vec::new(),
            replies: Vec::new(),
            unusable: Default::default(),
            node_errors: BTreeMap::new(),
            opening,
            impossible_cells: 0,
            no_head_contradicted: 0,
            others: Vec::new(),
            app_contracts: BTreeMap::new(),
            sites: BTreeMap::new(),
            publishes: BTreeMap::new(),
            publish_of_key: BTreeMap::new(),
            publish_sites: BTreeMap::new(),
            stream_base: 0,
            signer_container: None,
        }
    }

    /// A READER of somebody's published head (sdk#239): the page reads the
    /// Register `register_id` names and the blocks under it, and can do
    /// nothing else. Published data is readable by default; writing is access
    /// control, which a reader does not have.
    ///
    /// * NO SIGNER, and nothing provisioned or registered on the node: a
    ///   reader leaves no trace on the node it reads from beyond the blocks
    ///   it caches and its subscription to the head.
    /// * The head is read by GET with subscribe (a peered node serves a bare
    ///   GET of a delegate-created register falsely, F55; and the subscription
    ///   carries the publisher's next head here).
    /// * A failed head read is SILENCE, re-asked on the RTO — never "no head":
    ///   the head was named because it was published.
    /// * `Put`, `Update` and `Sign` are never framed. `AskHeld` (is a block
    ///   local to the signer?) is answered here: not held, so it is fetched.
    ///
    /// `range` (1..=255) is this reader's stream-id range on the socket it
    /// shares: one per tree, so their chunked frames can never be joined.
    pub fn reader(server: Server, block_code: Vec<u8>, register_id: [u8; 32], range: u8) -> PageIo {
        let (_, no_signer) = wire::delegate_from_code(&[]);
        // A reader: provisioned by construction (nothing of its own to open), and its head was NAMED because it was
        // published, so a failed read of it is silence and the signer is never asked (there is none).
        let mut io = PageIo::build(
            server,
            Artefacts { block_code, register_code: Vec::new(), register_params: Vec::new(), signer: no_signer },
            OpeningState::reader(),
            HeadKnownState::named(),
        );
        io.register_id = register_id;
        io.register_key = wire::contract_id(register_id).to_string();
        io.server.page.set_read_only();
        io.stream_base = u32::from(range.max(1)) << 24;
        io.next_held_id = (1u32 << 31) | (io.stream_base >> 1);
        io.server.set_facts(SignerFacts { head_writable: false, head_id: register_id });
        io
    }

    /// A READER that may ask its OWN node's signer `Held` (sdk#493): a keeper auditing SOMEONE ELSE's app measures
    /// presence in the node it runs on, and that is a read, not a signature. By type it can ask nothing else
    /// ([`wire::signer::HeldSigner`]): it is still a reader, and cannot Sign, Update or provision.
    pub fn reader_with_held(server: Server, block_code: Vec<u8>, register_id: [u8; 32], range: u8, held: wire::signer::HeldSigner) -> PageIo {
        let mut io = PageIo::reader(server, block_code, register_id, range);
        io.held_signer = Some(held);
        io
    }

    /// Events that landed in an impossible cell of the opening tables (a diagnostic; 0 on any real node's answers).
    pub fn impossible_cells(&self) -> u64 {
        self.impossible_cells
    }

    /// Times "no head" was said and the signer then held a record (another tab or device signed first).
    pub fn no_head_contradicted(&self) -> u64 {
        self.no_head_contradicted
    }

    /// THE SEQ THIS PAGE'S HEAD IS PUBLISHED AT, as the network acknowledged
    /// it: the page's published seq, which moves only when the register's
    /// read-back shows this page's own head (`HeadConfirmed`) or a head is
    /// read from the network. A commit signed or in flight, or one that is
    /// later Lost, never moves it -- so a publisher that records it (an app's
    /// published-head floor, sdk#349) names a head that exists. 0: none.
    pub fn published_seq(&self) -> u64 {
        self.server.page.published().0
    }

    /// A reader of a named head (`reader`): nothing can be written.
    pub fn read_only(&self) -> bool {
        // THE PAGE's: the one owner of "read-only" (it makes no commit op).
        self.server.page.read_only()
    }

    /// THE SOCKET WAS REPLACED (sdk#376). Everything that belonged to the old
    /// connection is dropped or asked again, in THIS call, so the frames leave
    /// with the caller's next `take_frames`:
    /// - the reassembly of a chunked reply half-received on the old socket (its
    ///   stream ids restart; joined to the new connection's it would decode as a
    ///   message nobody sent);
    /// - the head subscription: the node held it for the old connection, so it
    ///   is not "answered" on this one until the re-sent head read is
    ///   (`Page::reconnected` re-sends it: a GET with subscribe, the one path).
    pub fn reconnected(&mut self, now: Ms) {
        self.frames = wire::Reassembler::default();
        self.sub(SubEvent::Reconnected);
        // Both tables' Reconnected columns: nothing of the opening is lost (the signer's install survives; what is
        // out is re-sent on the RTO), and the head exists or not whatever the socket did.
        self.open(OpenEvent::Reconnected);
        self.head(HeadEvent::Reconnected, now);
        self.server.page.reconnected(now);
        self.tick(now);
    }

    /// The head Register's instance id (what `Identity` reports as `head_id`).
    /// THE HEAD SUBSCRIPTION AS IT REALLY IS (sdk#259): asked, answered, and
    /// how many head moves it has delivered. The page path's `LiveMode` is
    /// built from this — the Session's own `subscribed`/`watching` belong to
    /// the delegate path, which no longer exists, so reporting from them said
    /// "Polled" on a page that was subscribed the whole time.
    pub fn head_subscription(&self) -> HeadSubscription {
        HeadSubscription {
            asked: self.head_sub.get() != HeadSub::Unasked,
            answered: self.head_sub.get() == HeadSub::Subscribed,
            changes: self.head_changes,
            failed: self.head_failed,
            // Opening ended — refused in someone's words, or its re-asks spent:
            // there is no head read coming, so no subscription either.
            ended: self.refused().map(str::to_string),
        }
    }

    pub fn register_id(&self) -> [u8; 32] {
        self.register_id
    }

    /// A client protocol frame (what `sdk::Client` would have sent a delegate).
    pub fn client(&mut self, bytes: &[u8]) {
        self.server.client(bytes);
        self.pump();
    }

    /// The page's clock.
    pub fn tick(&mut self, now: Ms) {
        self.server.tick(now);
        self.pump();
    }

    /// Opening was REFUSED — by the signer or the node, in its words.
    pub fn refused(&self) -> Option<&str> {
        match self.opening.get() {
            Opening::Refused { why, .. } => Some(why),
            Opening::New | Opening::Registering { .. } | Opening::Querying { .. } | Opening::NeedsKey { .. } | Opening::Provisioning { .. } | Opening::Open { .. } | Opening::Asking { .. } | Opening::Reader => None,
        }
    }

    /// The request that has waited longest for an answer, and for how long
    /// (ms): what a page shows as "not answering for N s" (rule 8). The
    /// page's sender keeps re-sending it; this never ends anything.
    pub fn not_answering(&self) -> Option<(String, u64)> {
        self.server.page.not_answering()
    }

    /// Still waiting on the first exchange past its first RTO.
    pub fn stalled(&self) -> bool {
        (self.server.page.ext_waiting(Ext::RegisterSigner) || self.server.page.ext_waiting(Ext::SignerFirst))
            && self.server.page.not_answering().is_some_and(|(_, ms)| ms >= page::rto::RTO_INITIAL_MS as u64)
    }

    /// Is anything still owed an answer or a re-send (`page::Page::waiting`)? `false`: at rest until something
    /// new arrives -- only the idle page's backstop read is left on its clock.
    pub fn waiting(&self) -> bool {
        self.server.page.waiting()
    }

    /// When the page's next timer falls (a host arms a one-shot for it): the
    /// page's own deadlines, which the signer's requests are among.
    pub fn next_due(&self) -> Option<Ms> {
        self.server.page.next_due()
    }

    /// Protocol replies for the client, in order.
    pub fn take_replies(&mut self) -> Vec<Vec<u8>> {
        std::mem::take(&mut self.replies)
    }

    /// Writes the engine took forced past their reads (sdk#235).
    pub fn forced_writes(&self) -> u64 {
        self.server.forced_writes()
    }

    /// Node errors that named no op, by reason code (sdk#433): the unattributed-node-error diagnostic.
    pub fn node_errors(&self) -> &BTreeMap<&'static str, u64> {
        &self.node_errors
    }

    /// A look at page-io's own lines said and not yet taken, for TESTS only (the app's one reader is
    /// [`PageIo::take_unusable`]).
    #[doc(hidden)]
    pub fn unusable(&self) -> Vec<String> {
        self.unusable.peek()
    }

    /// THE ONE READ of the lines said to the app (sdk#482), draining: page-io's own, then its page's.
    pub fn take_unusable(&mut self) -> Vec<String> {
        let mut all = self.unusable.take();
        all.extend(self.server.page.take_unusable());
        all
    }

    /// SAY `line` to the app at `site`: recorded as one `Key::Said` in the page's recording (no text), and kept.
    fn say(&mut self, site: page::unusable::Site, line: String) {
        self.server.page.record_said(site);
        self.unusable.push(line);
    }
}

use core_types::hex::encode as hex;

#[cfg(test)]
mod tests;
