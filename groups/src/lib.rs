//! MEMBERS AND KEYS ON BEEKEM (docs/proposals/members-and-keys-beekem.md). One group per space (and per chat, audience,
//! circle, level group): its KEYS are a BeeKEM tree; who should hold them is the list (the acts, `gov`). This crate is
//! the one door to BeeKEM, the page's core and the identity delegate alike:
//!
//! - ONE MEMBER PER ACCOUNT: its signing key and first leaf key derived from the account's data key, the same on every
//!   device of the account (`Account::of`).
//! - OUR CHECK BEFORE BEEKEM (BeeKEM merges what it is given — authorization is the layer above): an operation is
//!   merged only when its signer is a member the list names, and an add or remove names, as its authorization, the hash
//!   of an act that allows exactly that (`Check`).
//! - OPERATIONS AS BYTES, merged in causal order (one whose predecessors are not held yet: `Merged::Waiting`).
//! - CONTENT through BeeKEM's content API: sealed under a NAMED update's secret, opened by deriving that update's —
//!   never the tree's live root (which can differ by arrival order).
use beekem::{
    cgka::Cgka,
    encrypted::EncryptedContent,
    error::CgkaError,
    id::{MemberId, TreeId},
    keys::ShareKeyMap,
    operation::{CgkaAuthorization, CgkaOperation},
};
use future_form::Local;
use keyhive_crypto::{digest::Digest, share_key::{ShareKey, ShareSecretKey}, signed::Signed, signer::memory::MemorySigner};
use std::sync::Arc;

/// The HELD form's mark (`Group::save_held`): what a whole tree's bytes (`Group::save`, its tree id first) never begin with.
const HELD_FORM: &[u8] = b"craftworks beekem held 1\0";

/// A space's TREE ID: a key derived from the space's id (BeeKEM names a tree by a verifying key).
pub fn tree_id(space: &[u8; 32]) -> TreeId {
    TreeId(ed25519_dalek::SigningKey::from_bytes(&blake3::derive_key("craftworks 2026-10-17 beekem tree", space)).verifying_key())
}

/// AN ACCOUNT's one member (open question 1, decided: one slot per account): its signer (the account's space member
/// key — `craftworks_identity::space_member_seed`), its member id (that key's public half), its first leaf secret.
#[derive(Clone)]
pub struct Account {
    seed: [u8; 32],
    pub signer: MemorySigner,
    pub id: MemberId,
    pub leaf: ShareSecretKey,
}

impl Account {
    /// From the account's space member seed (every device of the account derives the same).
    pub fn of(member_seed: &[u8; 32]) -> Account {
        let key = ed25519_dalek::SigningKey::from_bytes(member_seed);
        let leaf = ShareSecretKey::from(x25519_dalek::StaticSecret::from(blake3::derive_key("craftworks 2026-10-17 beekem leaf", member_seed)));
        Account { seed: *member_seed, id: MemberId(key.verifying_key()), signer: MemorySigner::from(key), leaf }
    }
    /// THE LEAF SECRET of a key change made after `heads` (K5/K6): derived from the account's seed and what it follows,
    /// never drawn — so every device of the account, and its node, derives the leaf secret of any change the account
    /// made, and nothing is handed between them.
    fn leaf_after(&self, heads: &[keyhive_crypto::digest::Digest<Signed<CgkaOperation>>]) -> ShareSecretKey {
        let mut h = blake3::Hasher::new_derive_key("craftworks 2026-10-17 beekem rotation");
        h.update(&self.seed);
        for d in heads {
            h.update(d.as_slice());
        }
        ShareSecretKey::from(x25519_dalek::StaticSecret::from(*h.finalize().as_bytes()))
    }
    pub fn leaf_key(&self) -> ShareKey {
        self.leaf.share_key()
    }
    /// ITS LEAF, SIGNED by this member (K8.5: a device's leaf in the account's channel, `d/<member>`) — what an add
    /// encrypts to, so no other holder of the channel's key can put a leaf of its own in a device's place.
    pub fn signed_leaf(&self) -> ([u8; 32], [u8; 64]) {
        use ed25519_dalek::Signer;
        let leaf = self.leaf_key().to_bytes();
        let sig = ed25519_dalek::SigningKey::from_bytes(&self.seed).sign(&[LEAF_SIGNED, &leaf[..]].concat());
        (leaf, sig.to_bytes())
    }
}
const LEAF_SIGNED: &[u8] = b"craftworks 2026-10-26 account leaf";
/// A LEAF taken only when its member signed it (`Account::signed_leaf`).
pub fn leaf_checks(member: &[u8; 32], leaf: &[u8; 32], sig: &[u8; 64]) -> bool {
    use ed25519_dalek::Verifier;
    let Ok(k) = ed25519_dalek::VerifyingKey::from_bytes(member) else { return false };
    k.verify(&[LEAF_SIGNED, &leaf[..]].concat(), &ed25519_dalek::Signature::from_bytes(sig)).is_ok()
}

/// OUR CHECK, the list's: who a member id is (its account), whether the list names it now, and whether an act allows
/// an add or a remove of a member. ADMISSION judges FIXED FACTS only; WHO RECEIVES is decided by the one who seals
/// (`Group::writable` — FOUNDATION "WHO RECEIVES IS DECIDED BY THE ONE WHO SEALS").
pub trait Check {
    /// The account (DID) a member id belongs to — from its published credential; `None`: unknown.
    fn account_of(&self, member: &[u8; 32]) -> Option<String>;
    /// Whether the list names this account NOW.
    fn listed(&self, did: &str) -> bool;
    /// Whether the act whose hash is `act` allows ADDING (`add`) or REMOVING the member `target` — a fixed fact (the acts
    /// only grow): an add stays valid after its member leaves.
    fn allows(&self, act: &[u8; 32], add: bool, target: &[u8; 32]) -> bool;
    /// Whether an account was EVER let in (a fixed fact): an operation's SIGNER counts by it, never by who is listed now
    /// (10-28 re-review: judged by "now", a member kicked made every operation it ever wrote unauthorized on later fresh
    /// merges — the removal and everything after waited on them, and the tree forked).
    fn ever_in(&self, did: &str) -> bool {
        self.listed(did)
    }
    /// Whether a PLACED member is IN NOW (a space: its account listed, its member not one its account replaced; the
    /// account's tree: a current device): a tree placing one who is not is never written with (`Group::writable`).
    fn in_now(&self, member: &[u8; 32]) -> bool {
        !self.superseded(member) && self.account_of(member).is_some_and(|d| self.listed(&d))
    }
    /// Whether this check can JUDGE at all: the account's tree with NO current device — its key log moved and the devices
    /// that stay not credentialed on the new key yet (`removeDevice` puts the log, then the devices) — judges nothing:
    /// every operation WAITS (none refused for a window; page and node alike).
    fn whole(&self) -> bool {
        true
    }
    /// THE ONE ACCOUNT that may make the space's tree: its owner (a space with none: the lowest listed DID). `None`:
    /// not known yet — no root is taken.
    fn creator(&self) -> Option<String>;
    /// The LEAF KEY a member PUBLISHED (its card's, a device's signed leaf): an add is taken only with it (10-27: an add
    /// carried any leaf — a member could plant a leaf it held in another's place and read on after its own removal).
    /// `None`: not known yet — an add of it waits.
    fn leaf_of(&self, member: &[u8; 32]) -> Option<[u8; 32]>;
    /// A member id its account REPLACED (K8.7: its data seed rotated — a new member on its card): still the author of
    /// what it wrote, and taken out with no act.
    fn superseded(&self, _member: &[u8; 32]) -> bool {
        false
    }
    /// An act this check does NOT HOLD YET — its list read short (`ListCheck::short`): an add or a removal naming it
    /// WAITS for it, never refused (a missing input waits; only a fact read refuses — 11-26, k68 on fz: newcomer C,
    /// its list short until a member handed its history, REFUSED A's add of B "no act allowing it", and A's removal of
    /// B and every key change after were said to wait "for good" on it).
    fn act_unread(&self, _act: &[u8; 32]) -> bool {
        false
    }
    /// The `creator` WHERE IT IS A FIXED FACT — a space's owner, whom its id names: a root by another is refused for good,
    /// and what is built on it SET ASIDE (`refused_for_good`). `None`: the creator moves with what is read (a space with no
    /// owner, the account's tree).
    fn root_maker(&self) -> Option<String> {
        None
    }
}

/// A card's member the tree should PLACE: listed, not placed. One the tree should TAKE OUT: not listed, and an act put
/// them out (none: left — nothing decided without the act). (`reconcile` and `due`, the one pair of conditions.)
fn wants_in(placed: &[[u8; 32]], id: &[u8; 32], did: &str, listed: &dyn Fn(&str) -> bool) -> bool {
    !placed.contains(id) && listed(did)
}
fn wants_out(did: &str, listed: &dyn Fn(&str) -> bool, outs: &std::collections::BTreeMap<String, [u8; 32]>) -> bool {
    !listed(did) && outs.contains_key(did)
}

/// OUR CHECK FROM THE LIST (page and node, one implementation): whose each member id is (`by_member`, from their cards),
/// who is listed (and the owner), and which act lets whom in or out (`acts`: sha256 of the act's id → (in?, DID)). A
/// refusal is kept with what it saw (`misses`). 10-19: the page built this in JavaScript, the node as its own `List`.
#[derive(Debug, Default)]
pub struct ListCheck {
    pub by_member: std::collections::BTreeMap<[u8; 32], String>,
    /// Each member's published leaf key (its card's).
    pub leaves: std::collections::BTreeMap<[u8; 32], [u8; 32]>,
    /// Member ids their accounts replaced (K8.7) — in `by_member` too: the authors of what they wrote.
    pub superseded: std::collections::BTreeSet<[u8; 32]>,
    pub listed: Vec<String>,
    pub owner: String,
    pub acts: std::collections::BTreeMap<[u8; 32], (bool, String)>,
    pub misses: core::cell::RefCell<Vec<String>>,
    /// The list read SHORT (an act named and not held here — sealed with a generation this reader lacks): an act it
    /// does not hold is NOT READ YET, never "no act allowing it" — what names it WAITS (`Check::act_unread`).
    pub short: bool,
}
impl ListCheck {
    /// A member BOUND BY ITS ADD (#68, FOUNDATION "THE BINDING TRAVELS WITH THE ADD"): whose it is and its leaf, from the
    /// binding its adder wrote beside the add — already verified against its account's key log
    /// (`account::beekem_bound`; `current` false: a member its account replaced). Taken only for a member no card names
    /// here: a card read wins. Page and node, one implementation.
    pub fn bind(&mut self, did: &str, member: [u8; 32], leaf: [u8; 32], current: bool) {
        if self.by_member.contains_key(&member) {
            return;
        }
        self.by_member.insert(member, did.to_string());
        self.leaves.insert(member, leaf);
        if !current {
            self.superseded.insert(member);
        }
    }
}
impl Check for ListCheck {
    fn account_of(&self, member: &[u8; 32]) -> Option<String> {
        self.by_member.get(member).cloned()
    }
    /// Listed NOW: the roster (the governance's — its owner on it as any member; the space's founder is no exception:
    /// put out after handing the space on, they are out — 10-28 re-review).
    fn listed(&self, did: &str) -> bool {
        self.listed.iter().any(|d| d == did)
    }
    /// EVER let in: by an act, or the founder (its tree's first placement, by no act).
    fn ever_in(&self, did: &str) -> bool {
        did == self.owner || self.listed(did) || self.acts.values().any(|(i, d)| *i && d == did)
    }
    fn allows(&self, act: &[u8; 32], add: bool, target: &[u8; 32]) -> bool {
        let t = self.by_member.get(target);
        let ok = if *act == [0; 32] { add && t.is_some_and(|t| *t == self.owner) } else { self.acts.get(act).is_some_and(|(i, d)| *i == add && Some(d) == t) };
        if !ok {
            let hex8 = |b: &[u8]| b.iter().take(4).map(|x| format!("{x:02x}")).collect::<String>();
            self.misses.borrow_mut().push(format!("act {} {} ({} acts), {} {}", hex8(act), if self.acts.contains_key(act) { "known" } else { "unknown" }, self.acts.len(), if add { "add" } else { "remove" }, t.map(|d| d.get(12..20).unwrap_or(d).to_string()).unwrap_or_else(|| format!("unmapped {}", hex8(target)))));
        }
        ok
    }
    fn creator(&self) -> Option<String> {
        if !self.owner.is_empty() {
            return Some(self.owner.clone());
        }
        self.listed.iter().min().cloned()
    }
    fn leaf_of(&self, member: &[u8; 32]) -> Option<[u8; 32]> {
        self.leaves.get(member).copied()
    }
    fn superseded(&self, member: &[u8; 32]) -> bool {
        self.superseded.contains(member)
    }
    fn act_unread(&self, act: &[u8; 32]) -> bool {
        self.short && *act != [0; 32] && !self.acts.contains_key(act)
    }
    fn root_maker(&self) -> Option<String> {
        (!self.owner.is_empty()).then(|| self.owner.clone())
    }
}

/// A LIST READ SHORT, FOR READING ONLY (`Group::readable`): what this read HOLDS judged as ever; an act it does not hold
/// taken as the operation says. Never a tree kept, marked or written from.
struct ActsAsSaid<'a>(&'a ListCheck);
impl Check for ActsAsSaid<'_> {
    fn account_of(&self, member: &[u8; 32]) -> Option<String> {
        self.0.account_of(member)
    }
    fn listed(&self, did: &str) -> bool {
        self.0.listed(did)
    }
    // (Whose act let it in is among those not held: any account a card or a binding names.)
    fn ever_in(&self, _did: &str) -> bool {
        true
    }
    fn allows(&self, act: &[u8; 32], add: bool, target: &[u8; 32]) -> bool {
        if *act != [0; 32] && !self.0.acts.contains_key(act) {
            return true;
        }
        self.0.allows(act, add, target)
    }
    fn creator(&self) -> Option<String> {
        self.0.creator()
    }
    fn leaf_of(&self, member: &[u8; 32]) -> Option<[u8; 32]> {
        self.0.leaf_of(member)
    }
    fn superseded(&self, member: &[u8; 32]) -> bool {
        self.0.superseded(member)
    }
    fn root_maker(&self) -> Option<String> {
        self.0.root_maker()
    }
}

/// THE ACCOUNT's CHECK (K8.5, FOUNDATION "THE ACCOUNT's GROUP ON BEEKEM"): the account's own tree, whose members are
/// its DEVICES (each device's member: the group key its credential names), and WHO IS IN IS THE DEVICES LIST —
/// `current`: the members its devices contract credentials under its key log's current key (`account::device_members`).
/// An operation's AUTHOR, and an add's target, count when the device was EVER the account's (`ever`: credentialed under
/// any key its key log has had — a fixed fact: a device removed since still made the root and the adds before; fx/fy
/// 10-26, judged by the current list alone every earlier operation went unauthorized and the removal never landed). A
/// removal: of one no longer current (no act: the devices list is the word). IN NOW (`Group::writable`): a current
/// device. The ROOT is the lowest member ever the account's among the authors of the root operations in the account's
/// channel (`writers`) — never a second tree from two makers.
#[derive(Debug, Default)]
pub struct AccountCheck {
    pub current: Vec<[u8; 32]>,
    pub ever: Vec<[u8; 32]>,
    pub writers: Vec<[u8; 32]>,
    /// Each device's SIGNED leaf (`d/<member>` in the account's channel, `leaf_checks`): an add is taken only with it.
    pub leaves: std::collections::BTreeMap<[u8; 32], [u8; 32]>,
}
fn hex32(b: &[u8; 32]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}
impl Check for AccountCheck {
    fn account_of(&self, member: &[u8; 32]) -> Option<String> {
        Some(hex32(member))
    }
    fn listed(&self, device: &str) -> bool {
        self.current.iter().chain(&self.ever).any(|c| hex32(c) == device)
    }
    fn allows(&self, _act: &[u8; 32], add: bool, target: &[u8; 32]) -> bool {
        if add { self.listed(&hex32(target)) } else { !self.current.contains(target) }
    }
    fn in_now(&self, member: &[u8; 32]) -> bool {
        self.current.contains(member)
    }
    fn whole(&self) -> bool {
        !self.current.is_empty()
    }
    fn creator(&self) -> Option<String> {
        self.current.iter().chain(&self.ever).filter(|c| self.writers.contains(c)).min().map(hex32)
    }
    fn leaf_of(&self, member: &[u8; 32]) -> Option<[u8; 32]> {
        self.leaves.get(member).copied()
    }
}

/// AN OPERATION described: its hash, its kind (`add`, `remove`, `update`), the hashes it builds on, and its AUTHOR (the
/// member that signed it) — the account tree's root maker is read from it (K8.5). `None`: bytes that are not one.
/// AN ACCOUNT TREE's INPUTS from its channel (page and node — one reading, 11-01 audit: each side parsed and checked
/// them itself): each device's SIGNED leaf from its `d/<member hex>` row (`{ leaf, sig }`, kept only where
/// `leaf_checks`), and the ROOT's makers — the authors of an add with no predecessor among `ops`. `(leaves, writers)`.
pub fn account_inputs(ops: &[Vec<u8>], d_rows: &[(String, String)]) -> (Vec<([u8; 32], [u8; 32])>, Vec<[u8; 32]>) {
    let unhex32 = |s: &str| ::hex::decode(s).ok().and_then(|b| <[u8; 32]>::try_from(b).ok());
    let mut leaves: Vec<([u8; 32], [u8; 32])> = Vec::new();
    for (k, v) in d_rows {
        let Some(m) = k.strip_prefix("d/").and_then(unhex32) else { continue };
        let l: serde_json::Value = serde_json::from_str(v).unwrap_or_default();
        let (Some(leaf), Some(sig)) = (l["leaf"].as_str().and_then(unhex32), l["sig"].as_str().and_then(|s| ::hex::decode(s).ok()).and_then(|s| <[u8; 64]>::try_from(s).ok())) else { continue };
        if leaf_checks(&m, &leaf, &sig) && !leaves.iter().any(|(x, _)| *x == m) {
            leaves.push((m, leaf));
        }
    }
    let mut writers: Vec<[u8; 32]> = Vec::new();
    for (_, kind, preds, by) in ops.iter().filter_map(|op| op_info(op)) {
        if kind == "add" && preds.is_empty() && !writers.contains(&by) {
            writers.push(by);
        }
    }
    (leaves, writers)
}

pub fn op_info(op: &[u8]) -> Option<([u8; 32], &'static str, Vec<[u8; 32]>, [u8; 32])> {
    let op = bincode::deserialize::<Signed<CgkaOperation>>(op).ok()?;
    let h = keyhive_crypto::digest::Digest::hash(&op);
    let kind = match &op.payload {
        CgkaOperation::Add { .. } => "add",
        CgkaOperation::Remove { .. } => "remove",
        CgkaOperation::Update { .. } => "update",
    };
    let preds = op.payload.predecessors().iter().filter_map(|d| <[u8; 32]>::try_from(d.as_slice()).ok()).collect();
    Some((<[u8; 32]>::try_from(h.as_slice()).ok()?, kind, preds, op.issuer.to_bytes()))
}

/// A REMOVE's removed member and its signer (`None`: not a remove).
pub fn remove_of(op: &[u8]) -> Option<([u8; 32], [u8; 32])> {
    let op = bincode::deserialize::<Signed<CgkaOperation>>(op).ok()?;
    match &op.payload {
        CgkaOperation::Remove { id, .. } => Some((id.0.to_bytes(), op.issuer.to_bytes())),
        _ => None,
    }
}
/// AN ADD's target member and its signer (`None`: not an add). An add whose signer IS its target is a member that
/// ENTERED BY ITSELF.
pub fn add_of(op: &[u8]) -> Option<([u8; 32], [u8; 32])> {
    let op = bincode::deserialize::<Signed<CgkaOperation>>(op).ok()?;
    match &op.payload {
        CgkaOperation::Add { added_id, .. } => Some((added_id.0.to_bytes(), op.issuer.to_bytes())),
        _ => None,
    }
}
/// AN ADD's authorization: the act letting its target in (`None`: not an add, or authorized by no act).
pub fn add_act(op: &[u8]) -> Option<[u8; 32]> {
    let op = bincode::deserialize::<Signed<CgkaOperation>>(op).ok()?;
    match &op.payload {
        CgkaOperation::Add { authorization: CgkaAuthorization::Delegation(act), .. } => Some(*act),
        _ => None,
    }
}
/// THE BINDINGS A MERGER OWES (#68, FOUNDATION "THE BINDING TRAVELS WITH THE ADD"; page and node one rule): for each
/// member its tree PLACES (`placed`) by an add in `ops` — never itself (`me`) — a `b/<member>` row in its OWN feed
/// when no binding for it is visible yet (`visible`), or when the member ENTERED BY ITSELF and this merger has not
/// written one (`mine`): a member's own binding is in its own feed, which it can rewrite once kicked; another's it
/// cannot. Bounded: one per merger and member, never again once written.
pub fn bindings_owed(ops: &[Vec<u8>], placed: &[[u8; 32]], me: &[u8; 32], visible: &dyn Fn(&[u8; 32]) -> bool, mine: &dyn Fn(&[u8; 32]) -> bool) -> Vec<[u8; 32]> {
    let mut out: Vec<[u8; 32]> = Vec::new();
    for (target, by) in ops.iter().filter_map(|op| add_of(op)) {
        if target == *me || !placed.contains(&target) || out.contains(&target) || mine(&target) {
            continue;
        }
        if !visible(&target) || by == target {
            out.push(target);
        }
    }
    out
}

/// What merging every operation did (`merge_all`).
#[derive(Debug, Default, PartialEq, Eq)]
pub struct MergedAll {
    pub applied: usize,
    /// Those that may still be merged, once what they wait on arrives — never the ones set aside.
    pub waiting: usize,
    pub refused: Vec<String>,
    /// THOSE SET ASIDE FOR GOOD, why each: built — directly, or through others — on an operation REFUSED for good
    /// (`refused_for_good`). No arrival ever merges them, so they are no more a reason to wait than the refused one is.
    /// (12-25, live: three of an owner's operations on a member's stray root counted as waiting; the merge was never
    /// settled, no generation marked, and every save in the space refused.)
    pub aside: Vec<String>,
    /// WHY each still waits (`waiting_why`): what it waits on, said — a count alone named nothing (10-28: 3 of 6 waited on
    /// both devices, for good, and nothing said which or on what).
    pub waits: Vec<String>,
    /// …and each itself: its hash, the member that signed it, the operations it is built on.
    pub held: Vec<([u8; 32], [u8; 32], Vec<[u8; 32]>)>,
    /// The ACTS named by adds that wait on their member's CARD (not read here): whose card to read NOW — the one who
    /// added them read it (10-29, fz: a node asked a new member's card once before it was written, then waited 10 min
    /// to ask again, and its tree never placed them).
    pub waiting_cards: Vec<[u8; 32]>,
    /// EACH operation's outcome, by its place in what was given: "applied", "refused: why", or why it waits
    /// (`waiting_why`) — what the page's diagnostics show (11-01 audit: it ran a merge loop of its own to say so).
    pub results: Vec<String>,
    /// How many of them this tree MERGED now (not held already): a saved tree's pass merges only what is new.
    pub fresh: usize,
}

/// What merging an operation did.
#[derive(Debug, PartialEq, Eq)]
pub enum Merged {
    /// Taken (or held already).
    Applied,
    /// Its predecessors are not held yet: kept by the caller and offered again later (causal order).
    Waiting,
    /// Refused by our check (why) — never merged.
    Refused(String),
}

/// ONE GROUP: the BeeKEM tree as this account's device holds it.
/// The writing mark as a tree judges it (`Group::mark`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Mark {
    /// Set to this generation (a clean tree's current one).
    Write(u64, [u8; 32]),
    /// Cleared: nothing written until a clean tree names one.
    Clear(String),
    /// Left as it is: this tree judges nothing.
    Leave(String),
}

pub struct Group {
    cgka: Cgka,
    account: Account,
    /// WHOSE each member is, as our check said when its add was TAKEN (10-28 review: a kicked member rewrote its card
    /// without its member — no card named it, nothing could take it out, and the tree was never clean again). Saved
    /// BESIDE the tree (`save_known`: the tree's own save stays what every build reads — 10-28 review: a new format broke
    /// a device of the same account still on the build before, and any rollback); a card that names it still decides.
    known: std::collections::BTreeMap<[u8; 32], String>,
    /// How many operations this tree MERGED (verified and applied — never one it held): what a saved tree spares a pass
    /// (FOUNDATION §3 R7 — 11-04: the node's keys round merged every operation of a space from an empty tree each pass).
    fresh: usize,
}


/// BeeKEM's operations finish at once with an in-memory signer: poll once; a future that would wait is a fault here.
fn now<T>(f: impl core::future::Future<Output = T>) -> T {
    use core::task::{Context, Poll, RawWaker, RawWakerVTable, Waker};
    fn noop(_: *const ()) {}
    fn clone(_: *const ()) -> RawWaker {
        RawWaker::new(core::ptr::null(), &VTABLE)
    }
    static VTABLE: RawWakerVTable = RawWakerVTable::new(clone, noop, noop, noop);
    let waker = unsafe { Waker::from_raw(RawWaker::new(core::ptr::null(), &VTABLE)) };
    let mut f = core::pin::pin!(f);
    match f.as_mut().poll(&mut Context::from_waker(&waker)) {
        Poll::Ready(v) => v,
        Poll::Pending => panic!("a BeeKEM operation waited: none should (in-memory signer)"),
    }
}

fn e(x: CgkaError) -> String {
    format!("{x:?}")
}

impl Group {
    /// A NEW group for `space`, made by `account` (placed as its first member).
    pub fn create(space: &[u8; 32], account: Account) -> Result<(Group, Vec<u8>), String> {
        Group::create_by(space, account, &[0; 32])
    }
    /// A NEW tree made by a listed member placing itself, naming the act that let it in (K7: an existing space's tree,
    /// made by whichever listed member opens it first — its owner names none).
    pub fn create_by(space: &[u8; 32], account: Account, act: &[u8; 32]) -> Result<(Group, Vec<u8>), String> {
        let mut g = Group::empty(space, account);
        let op = g.add_member(&g.account.id.0.to_bytes(), &g.account.leaf_key(), act)?.ok_or("the maker could not place itself")?;
        Ok((g, op))
    }
    /// An empty replica of `space`'s group for `account` (it learns the tree from the group's operations).
    pub fn empty(space: &[u8; 32], account: Account) -> Group {
        let mut sks = ShareKeyMap::new();
        sks.insert(account.leaf_key(), account.leaf);
        Group { cgka: Cgka::new(tree_id(space), account.id, sks), account, known: Default::default(), fresh: 0 }
    }
    pub fn save(&self) -> Result<Vec<u8>, String> {
        bincode::serialize(&self.cgka).map_err(|x| x.to_string())
    }
    /// WHOSE each member is (`known`), saved beside the tree.
    pub fn save_known(&self) -> Vec<u8> {
        bincode::serialize(&self.known).unwrap_or_default()
    }
    /// …taken back (a save that does not read: none — learned again as operations are taken).
    pub fn take_known(&mut self, bytes: &[u8]) {
        if let Ok(k) = bincode::deserialize::<std::collections::BTreeMap<[u8; 32], String>>(bytes) {
            self.known.extend(k);
        }
    }
    pub fn load(bytes: &[u8], account: Account) -> Result<Group, String> {
        let cgka: Cgka = bincode::deserialize(bytes).map_err(|x| x.to_string())?;
        let known = std::collections::BTreeMap::new();
        // SAVED BY ANOTHER MEMBER of this account (K8.7: its data key rotated — a new member): the operations kept, the
        // owner this one, with its own leaf only — the old member's keys never used again; it is placed once it enters
        // (fx 10-28: the old owner loaded with the new signer, "Identifier not found" on every change).
        if cgka.owner_id != account.id {
            let mut sks = ShareKeyMap::new();
            sks.insert(account.leaf_key(), account.leaf.clone());
            return Ok(Group { cgka: cgka.with_new_owner(account.id, sks).map_err(e)?, account, known, fresh: 0 });
        }
        Ok(Group { cgka, account, known, fresh: 0 })
    }
    /// THE SAVED FORM IN A ROW (FOUNDATION "A SAVED TREE HOLDS WHAT NO FEED HOLDS", 11-26): never the whole tree — only
    /// the operations this tree holds that `published` (every operation read on, or written to, the group's feeds) lacks,
    /// and `carry` (those a restore handed back, not on a feed yet). Everything else is the network's: the tree is what
    /// our check makes of the operations, rebuilt from them and this account's seed (`restore`). The whole tree grew
    /// ~1.4 KB an operation (its operations graph, 86%) and passed the tail's one-row limit at ~25 operations of a
    /// 3-device account (measured here; a87 ~21 live) — every later save refused. This form is as large as what no feed holds: a few operations.
    pub fn save_held(&self, published: &[Vec<u8>], carry: &[Vec<u8>]) -> Vec<u8> {
        let digest = |o: &[u8]| bincode::deserialize::<Signed<CgkaOperation>>(o).ok().map(|s| Digest::hash(&s).as_slice().to_vec());
        let mut seen: std::collections::BTreeSet<Vec<u8>> = published.iter().filter_map(|o| digest(o)).collect();
        let mine = self.cgka.ops().map(|b| b.into_iter().flat_map(|b| b.into_iter()).filter_map(|op| bincode::serialize(op.as_ref()).ok()).collect::<Vec<_>>()).unwrap_or_default();
        let mut held = Vec::new();
        for op in mine.iter().chain(carry) {
            if digest(op).is_some_and(|d| seen.insert(d)) {
                held.push(op.clone());
            }
        }
        [HELD_FORM, &bincode::serialize(&held).unwrap_or_default()[..]].concat()
    }
    /// Whether saved bytes are the held form (`save_held`) — else a whole tree saved before it (`save`).
    pub fn is_held_form(bytes: &[u8]) -> bool {
        bytes.starts_with(HELD_FORM)
    }
    /// The operations a held form keeps (none: not one).
    pub fn held_ops(bytes: &[u8]) -> Vec<Vec<u8>> {
        bytes.strip_prefix(HELD_FORM).and_then(|b| bincode::deserialize(b).ok()).unwrap_or_default()
    }
    /// A SAVED TREE TAKEN BACK, either form: the held form (`save_held`) — the tree made afresh from `published` and the
    /// operations it holds, through our check (`rebuilt`'s merge: one tree on every device); a WHOLE tree saved before
    /// (any size — an account past the row limit kept its last whole row) — loaded as it was (`load`), and saved in the
    /// held form next. `(tree, what the merge said, the operations held: carried by the next save until a feed holds them)`.
    pub fn restore(space: &[u8; 32], bytes: &[u8], account: Account, published: &[Vec<u8>], check: &impl Check) -> Result<(Group, MergedAll, Vec<Vec<u8>>), String> {
        if !Group::is_held_form(bytes) {
            return Ok((Group::load(bytes, account)?, MergedAll::default(), Vec::new()));
        }
        let held = Group::held_ops(bytes);
        let (g, said) = Group::empty(space, account).rebuilt(space, published, &held, check);
        Ok((g, said, held))
    }
    /// The operations a saved value (either form) holds that `published` lacks and our check admits — what is written
    /// again (`unpublished`; 10-24: a root on no feed, held only in a device's saved tree).
    pub fn saved_unpublished(bytes: &[u8], account: Account, published: &[Vec<u8>], check: &impl Check) -> Vec<Vec<u8>> {
        if Group::is_held_form(bytes) {
            let have: std::collections::BTreeSet<Vec<u8>> = published.iter().filter_map(|o| bincode::deserialize::<Signed<CgkaOperation>>(o).ok()).map(|o| Digest::hash(&o).as_slice().to_vec()).collect();
            return Group::held_ops(bytes)
                .into_iter()
                .filter(|o| bincode::deserialize::<Signed<CgkaOperation>>(o).is_ok_and(|s| !have.contains(Digest::hash(&s).as_slice()) && admitted(&s, check).is_ok()))
                .collect();
        }
        Group::load(bytes, account).map(|g| g.unpublished(published, check)).unwrap_or_default()
    }
    /// Whether this account is in the tree (its view).
    pub fn placed(&mut self) -> bool {
        // (Its pending concurrent operations replayed first — read alone, `placed` could be stale: 10-28 review.)
        let _ = self.members();
        self.cgka.owner_leaf_key().is_some()
    }
    /// The member ids the tree places (its view).
    pub fn members(&mut self) -> Vec<[u8; 32]> {
        self.cgka.member_ids().map(|it| it.map(|m| m.0.to_bytes()).collect()).unwrap_or_default()
    }

    /// MERGE another's operation — through OUR CHECK first (fixed facts only: `admitted`).
    pub fn merge(&mut self, op: &[u8], check: &impl Check) -> Merged {
        let Ok(op) = bincode::deserialize::<Signed<CgkaOperation>>(op) else { return Merged::Refused("not an operation".into()) };
        // (WHOSE an added member is, while a card names it — recorded for every add offered, one held too: the adder's
        // own add comes back held, and was never judged here — 10-28 review.)
        if let CgkaOperation::Add { added_id, .. } = &op.payload {
            if let Some(d) = check.account_of(&added_id.0.to_bytes()) {
                self.known.insert(added_id.0.to_bytes(), d);
            }
        }
        // HELD already: judged and verified when it was taken — nothing again (each operation checked once per device).
        let held: beekem::collections::Set<_> = [Digest::hash(&op)].into_iter().collect();
        if self.cgka.contains_predecessors(&held) {
            return Merged::Applied;
        }
        // AUTHENTIC: signed by the member it names (10-27: nothing verified it — our check judged the signer an operation
        // NAMES, so whoever could write where we read could write a key change in another member's name).
        if op.try_verify().is_err() {
            return Merged::Refused("its signature does not verify".into());
        }
        // NOTHING JUDGED YET: a check that cannot judge (`Check::whole`) — it waits.
        if !check.whole() {
            return Merged::Waiting;
        }
        match admitted(&op, check) {
            Ok(()) => {}
            Err(None) => return Merged::Waiting,
            Err(Some(why)) => return Merged::Refused(why),
        }
        // THIS ACCOUNT's own key change, made on another device or its node: its leaf secret derived here (K6).
        if let CgkaOperation::Update { id, new_path, predecessors, .. } = &op.payload {
            if *id == self.account.id {
                let mut heads = predecessors.clone();
                heads.sort();
                let sk = self.account.leaf_after(&heads);
                if matches!(&new_path.leaf_pk, beekem::keys::NodeKey::ShareKey(pk) if *pk == sk.share_key()) {
                    self.cgka.owner_sks.insert(sk.share_key(), sk);
                }
            }
        }
        match self.cgka.merge_concurrent_operation(Arc::new(op)) {
            Ok(_) => {
                self.fresh += 1;
                Merged::Applied
            }
            Err(CgkaError::OutOfOrderOperation) => Merged::Waiting,
            Err(x) => Merged::Refused(e(x)),
        }
    }

    /// THE GENERATION TO SEAL WITH (FOUNDATION "WHO RECEIVES IS DECIDED BY THE ONE WHO SEALS"): the current one, only
    /// when the tree places nobody the list puts out NOW (`Check::in_now`) and has one current (no concurrent heads).
    /// `None`: not clean — the reconcile takes them out first (its removal, then a key change); writes stay on the last
    /// clean generation meanwhile. Every other generation reached is for READING only.
    pub fn writable(&mut self, check: &impl Check) -> Option<(u64, [u8; 32])> {
        self.writable_why(check).ok()
    }
    /// WHAT THIS TREE SAYS OF THE WRITING MARK (page and node, one rule — FOUNDATION "WHO RECEIVES IS DECIDED BY THE ONE
    /// WHO SEALS"): `Write` a clean tree's current generation; `Clear` only from a tree that JUDGES and finds the list
    /// puts out someone it reaches — a member it places (or this device itself), or a generation one put out held (no
    /// current root: a removal not yet followed by its key change, or concurrent heads); `Leave` from a tree that judges
    /// NOTHING — a check that cannot judge (no current device), or a tree that does not place this device while the list
    /// still lists it: an empty or short read (11-28, upgrade gate on v459: the node's account round read the account's
    /// channel with no operation yet, built an empty tree and CLEARED the mark the page had just set; the page's next
    /// space save found no generation to write with and was refused).
    pub fn mark(&mut self, check: &impl Check) -> Mark {
        if !check.whole() {
            return Mark::Leave("the check judges nothing (no current device)".into());
        }
        if !self.placed() {
            let me = self.account.id.0.to_bytes();
            let n = self.members().len();
            return if self.in_now(check, &me) {
                Mark::Leave(format!("the tree does not place this device ({n} member(s)), which the list still lists: a short read judges nothing"))
            } else {
                Mark::Clear(format!("this device is not placed and the list puts it out ({n} member(s))"))
            };
        }
        match self.writable_why(check) {
            Ok((n, k)) => Mark::Write(n, k),
            Err(why) => Mark::Clear(why),
        }
    }
    /// `writable`, or WHY NOT (the node's trace says it — 10-29: a re-key held on a mark never written, cause unread).
    pub fn writable_why(&mut self, check: &impl Check) -> Result<(u64, [u8; 32]), String> {
        if !check.whole() {
            return Err("the check judges nothing (no current device)".into());
        }
        let out: Vec<String> = self.out_now(check).iter().map(|m| ::hex::encode(&m[..4])).collect();
        if !out.is_empty() {
            return Err(format!("placed but not in now: {}", out.join(",")));
        }
        let (h, k) = match self.cgka.current_generation_why() {
            Ok(x) => x,
            // (CONCURRENT HEADS, one ELIGIBLE — `eligible_head`: the one every member names, its secret reached here.)
            Err(e) => self.eligible_generation().ok_or_else(|| format!("no current generation: {e}"))?,
        };
        Ok((self.number(&h), k.0.to_bytes()))
    }
    /// THE MEMBERS THIS TREE PLACES THAT THE LIST PUTS OUT NOW ("placed but not in now"): a removal the list says exists
    /// and the tree does not hold yet.
    pub fn out_now(&mut self, check: &impl Check) -> Vec<[u8; 32]> {
        self.members().into_iter().filter(|m| !self.in_now(check, m)).collect()
    }
    /// IN NOW (`Check::in_now`) — a member no card names any more judged by WHOSE it was when taken (`known`): listed now,
    /// or not (then out — the reconcile takes it out by its account's act).
    fn in_now(&self, check: &impl Check, m: &[u8; 32]) -> bool {
        match check.account_of(m) {
            Some(_) => check.in_now(m),
            None => !check.superseded(m) && self.known.get(m).is_some_and(|d| check.listed(d)),
        }
    }
    /// WHOSE a placed member is: its card's account, else the one it was taken as (`known`).
    pub fn whose(&self, m: &[u8; 32]) -> Option<&str> {
        self.known.get(m).map(String::as_str)
    }
    /// MERGE EVERY operation, in any order (page and node, one loop): each offered again while its predecessors arrive,
    /// up to 64 rounds. How many applied, the ones still waiting, why each refused.
    pub fn merge_all(&mut self, ops: &[Vec<u8>], check: &impl Check) -> MergedAll {
        let mut out = MergedAll { results: vec![String::new(); ops.len()], ..MergedAll::default() };
        let fresh0 = self.fresh;
        let mut pending: Vec<usize> = (0..ops.len()).collect();
        // (The operations REFUSED, by hash: an operation built on one waits forever — said so, not as "not held".)
        let mut refused = std::collections::BTreeSet::new();
        // EACH OPERATION OFFERED ONCE, AND ONCE MORE WHEN THE LAST OF ITS PREDECESSORS IS HELD: what it waits on
        // is nothing else here — the check is the same for every pass. (12-28: every pass offered every waiting operation
        // again, decoded, hashed and its signature verified each time; a device joining a space of 205 operations, read
        // feed by feed and so in another order than they were made, verified about 17,000 signatures — 6 s in one step,
        // which freenet kills at 5 s, and the next run began the same.)
        let mut waits_on: std::collections::BTreeMap<usize, beekem::collections::Set<Digest<Signed<CgkaOperation>>>> = Default::default();
        let mut first = true;
        loop {
            let before = pending.len();
            pending.retain(|&i| {
                if !first && !waits_on.get(&i).is_some_and(|p| self.cgka.contains_predecessors(p)) {
                    return true;
                }
                match self.merge(&ops[i], check) {
                    Merged::Applied => (out.applied += 1, out.results[i] = "applied".into(), false).2,
                    Merged::Waiting => {
                        // (Its predecessors held already: it waits on the check, whose word does not change here.)
                        waits_on.remove(&i);
                        let preds = bincode::deserialize::<Signed<CgkaOperation>>(&ops[i]).map(|op| op.payload.predecessors()).unwrap_or_default();
                        if !self.cgka.contains_predecessors(&preds) {
                            waits_on.insert(i, preds);
                        }
                        true
                    }
                    Merged::Refused(w) => {
                        if let Some((h, ..)) = op_info(&ops[i]) {
                            refused.insert(h);
                        }
                        out.results[i] = format!("refused: {w}");
                        (out.refused.push(w), false).1
                    }
                }
            });
            first = false;
            if pending.is_empty() || pending.len() == before {
                break;
            }
        }
        // (Those refused FOR GOOD…)
        let rooted = ops.iter().zip(&out.results).any(|(op, said)| said == "applied" && op_info(op).is_some_and(|(_, _, preds, _)| preds.is_empty()));
        let mut ended: std::collections::BTreeSet<[u8; 32]> =
            ops.iter().zip(&out.results).filter(|(op, said)| said.starts_with("refused") && refused_for_good(op, check, rooted)).filter_map(|(op, _)| op_info(op).map(|x| x.0)).collect();
        // SET ASIDE: each one built on an operation refused for good, or on one set aside — through one refused for ANOTHER
        // reason too (an add no act here allows, on a stray root: a read may bring its act, never its root) — until a
        // pass finds no more.
        let mut rest: Vec<usize> = (0..ops.len()).filter(|&i| pending.contains(&i) || out.results[i].starts_with("refused")).collect();
        loop {
            let before = rest.len();
            rest.retain(|&i| {
                let Some((h, _, preds, _)) = op_info(&ops[i]) else { return false };
                let on: Vec<String> = preds.iter().filter(|p| ended.contains(*p)).map(|p| ::hex::encode(&p[..4])).collect();
                if on.is_empty() {
                    return true;
                }
                ended.insert(h);
                if pending.contains(&i) {
                    let why = format!("built on {}, refused for good", on.join(", "));
                    out.results[i] = format!("set aside: {why}");
                    out.aside.push(why);
                }
                false
            });
            if rest.len() == before {
                break;
            }
        }
        pending.retain(|&i| !out.results[i].starts_with("set aside"));
        out.waiting = pending.len();
        out.fresh = self.fresh - fresh0;
        let waiting: std::collections::BTreeSet<[u8; 32]> = pending.iter().filter_map(|&i| op_info(&ops[i]).map(|x| x.0)).collect();
        out.waits = pending.iter().map(|&i| waiting_why(&ops[i], check, &refused, &waiting)).collect();
        for (&i, why) in pending.iter().zip(out.waits.iter()) {
            out.results[i] = format!("waiting: {why}");
        }
        out.held = pending.iter().filter_map(|&i| op_info(&ops[i])).map(|(op, _, preds, by)| (op, by, preds)).collect();
        let pending: Vec<&Vec<u8>> = pending.iter().map(|&i| &ops[i]).collect();
        out.waiting_cards = pending
            .iter()
            .filter_map(|op| bincode::deserialize::<Signed<CgkaOperation>>(op).ok())
            .filter_map(|op| match op.payload {
                CgkaOperation::Add { added_id, authorization: CgkaAuthorization::Delegation(act), .. } if check.account_of(&added_id.0.to_bytes()).is_none() && act != [0; 32] => Some(act),
                _ => None,
            })
            .collect();
        out
    }

    /// The operations this tree HOLDS that `published` lacks and our check admits (10-24, live: the Ivvor DM's root was on
    /// no feed — the owner's own operations waited on it everywhere, Ivvor never placed — while the owner's saved tree
    /// held it). Written again by a device that holds them, their authors' signatures as they were.
    pub fn unpublished(&self, published: &[Vec<u8>], check: &impl Check) -> Vec<Vec<u8>> {
        self.beyond(published).into_iter().filter(|op| admitted(op, check).is_ok()).filter_map(|op| bincode::serialize(&op).ok()).collect()
    }
    /// Every operation this tree HOLDS that `published` lacks, judged by nothing.
    fn beyond(&self, published: &[Vec<u8>]) -> Vec<Signed<CgkaOperation>> {
        let have: std::collections::BTreeSet<Vec<u8>> = published.iter().filter_map(|o| bincode::deserialize::<Signed<CgkaOperation>>(o).ok()).map(|o| Digest::hash(&o).as_slice().to_vec()).collect();
        let Ok(batches) = self.cgka.ops() else { return Vec::new() };
        batches.into_iter().flat_map(|b| b.into_iter()).filter(|op| !have.contains(Digest::hash(op.as_ref()).as_slice())).map(|op| op.as_ref().clone()).collect()
    }
    /// AN ACCOUNT's CHECK GIVEN WHAT THIS TREE KNOWS, where its channel (`published`) LACKS operations this tree holds:
    /// who made its root and each added device's leaf, beside the channel's own (which stand). Each was judged by the
    /// channel's rows when it was merged here. A channel that lost its rows names neither: judged by it alone, the
    /// root this tree holds was refused, and the tree made again without it placed nobody (28 Dec 2026). `false`: the
    /// channel lacks nothing, the check left as it is.
    pub fn vouch(&self, published: &[Vec<u8>], check: &mut AccountCheck) -> bool {
        if self.beyond(published).is_empty() {
            return false;
        }
        for op in self.beyond(&[]) {
            let CgkaOperation::Add { added_id, pk, .. } = &op.payload else { continue };
            let by = op.issuer().to_bytes();
            if op.payload.predecessors().is_empty() && !check.writers.contains(&by) {
                check.writers.push(by);
            }
            check.leaves.entry(added_id.0.to_bytes()).or_insert_with(|| pk.to_bytes());
        }
        true
    }
    /// WHETHER `made`, this tree made again from `published`, places FEWER members only because operations are missing: a
    /// member gone from it that no published operation removes, with no root published that this tree lacks (a lower
    /// maker's tree replaces this one by the check's rule). Such a tree never replaces this one.
    pub fn fewer_by_loss(&mut self, made: &mut Group, published: &[Vec<u8>]) -> bool {
        let (before, after) = (self.members(), made.members());
        let ops: Vec<Signed<CgkaOperation>> = published.iter().filter_map(|o| bincode::deserialize(o).ok()).collect();
        let held: std::collections::BTreeSet<Vec<u8>> = self.beyond(&[]).iter().map(|o| Digest::hash(o).as_slice().to_vec()).collect();
        let another = ops.iter().any(|o| o.payload.predecessors().is_empty() && !held.contains(Digest::hash(o).as_slice()));
        let removed = |m: &[u8; 32]| ops.iter().any(|o| matches!(&o.payload, CgkaOperation::Remove { id, .. } if id.0.to_bytes() == *m));
        !another && before.iter().any(|m| !after.contains(m) && !removed(m))
    }

    /// THE TREE AFRESH (FOUNDATION "THE TREE IS WHAT THE CHECK MAKES OF THE OPERATIONS"; page and node, one rule): a new
    /// tree for this account from `published` (the network's) AND every operation HELD here that no feed holds yet and
    /// our check admits — this tree's own (`unpublished`) and `also` (another saved version's) — never from the network's
    /// alone. A device's own key change is held the moment it is made, and the feed it reads back may not hold it yet: a
    /// merge of the network's alone dropped this device's newest generation as "a branch the check refuses" (11-26,
    /// k87-three on fy: its removal's key change, 249612588, dropped 46 ms after it was made; every rebuild on its page
    /// followed its own operations being written again). What our check refuses is never held over: it is dropped.
    /// Whose each member is (`known`) carried over.
    pub fn rebuilt(&self, space: &[u8; 32], published: &[Vec<u8>], also: &[Vec<u8>], check: &impl Check) -> (Group, MergedAll) {
        let mut seen = std::collections::BTreeSet::new();
        let mut ops: Vec<Vec<u8>> = Vec::new();
        let held = self.unpublished(published, check);
        let also: Vec<&Vec<u8>> = also.iter().filter(|o| bincode::deserialize::<Signed<CgkaOperation>>(o).is_ok_and(|op| admitted(&op, check).is_ok())).collect();
        for op in published.iter().chain(held.iter()).chain(also) {
            let Ok(s) = bincode::deserialize::<Signed<CgkaOperation>>(op) else {
                ops.push(op.clone());
                continue;
            };
            if seen.insert(Digest::hash(&s).as_slice().to_vec()) {
                ops.push(op.clone());
            }
        }
        let mut g = Group::empty(space, self.account.clone());
        g.known = self.known.clone();
        let said = g.merge_all(&ops, check);
        (g, said)
    }

    /// THE GENERATIONS THIS MEMBER REACHES WHILE ITS LIST READS SHORT, FOR READING ONLY (FOUNDATION "A SHORT LIST STILL
    /// READS"): the operations merged in a tree of their own, thrown away after, an act not held here taken as the
    /// operation naming it says (`ActsAsSaid`). An act may be sealed with a generation MADE BY the very operation that
    /// names it (a member's `join`, written again with the keys of the change that placed them): no judged merge gets
    /// past it, on a device that starts from the words. What is reached gives this member nothing it could not open —
    /// each secret comes through its own leaf — and decides nothing: held for reading, never marked, the list then
    /// judged whole by the acts it opens.
    pub fn readable(&self, space: &[u8; 32], ops: &[Vec<u8>], list: &ListCheck) -> Vec<(u64, [u8; 32])> {
        let mut g = Group::empty(space, self.account.clone());
        g.merge_all(ops, &ActsAsSaid(list));
        g.generations()
    }

    /// ADD a member (its id, its first leaf key), authorized by the act `act`: the operation's bytes, or `None` if the
    /// tree places it already.
    pub fn add_member(&mut self, member: &[u8; 32], leaf: &ShareKey, act: &[u8; 32]) -> Result<Option<Vec<u8>>, String> {
        let id = MemberId(ed25519_dalek::VerifyingKey::from_bytes(member).map_err(|x| x.to_string())?);
        let op = now(self.cgka.add::<Local, _>(id, *leaf, CgkaAuthorization::Delegation(*act), &self.account.signer)).map_err(e)?;
        op.map(|o| bincode::serialize(&o).map_err(|x| x.to_string())).transpose()
    }
    /// ADD by a card's raw leaf key (32 bytes) — the node's (K5).
    pub fn add_member_raw(&mut self, member: &[u8; 32], leaf: &[u8; 32], act: &[u8; 32]) -> Result<Option<Vec<u8>>, String> {
        self.add_member(member, &ShareKey::from(x25519_dalek::PublicKey::from(*leaf)), act)
    }
    /// A KEY CHANGE drawing from `seed` (the node's randomness: upkeep's pool — K5).
    /// NO CURRENT ROOT here (after a pending replay): a removal blanked it, or the heads are concurrent — a key change due.
    /// …NOT when the heads are concurrent but one is ELIGIBLE (`eligible_head`, 12-20: every member writes with it — no
    /// key change, so concurrent ones made at once never feed each other).
    pub fn rootless(&mut self) -> bool {
        self.cgka.current_heads();
        !self.cgka.has_tree_root_secret() && !self.eligible_heads()
    }
    /// Concurrent heads, one of them ELIGIBLE (`Cgka::eligible_head`) AND ITS SECRET REACHED HERE — and not the control's
    /// tree (`NO_ELIGIBLE`). An eligible head this member cannot open (its path encrypted to a node this member's own
    /// concurrent key change replaced — sim kick+join seeds 86, 148, first-salt 43: "2 heads" at rest, nobody resolving)
    /// is rootless HERE: this node makes a key change on the merged tree, deeper, which every member opens — the deepest
    /// wins, so the others move to it.
    fn eligible_heads(&mut self) -> bool {
        self.eligible_generation().is_some()
    }
    fn eligible_generation(&mut self) -> Option<(keyhive_crypto::digest::Digest<Signed<CgkaOperation>>, beekem::pcs_key::PcsKey)> {
        #[cfg(any(test, feature = "controls"))]
        if NO_ELIGIBLE.with(|f| f.get()) {
            return None;
        }
        self.cgka.eligible_generation()
    }
    pub fn rotate_seeded(&mut self, seed: [u8; 32]) -> Result<Vec<u8>, String> {
        use rand::SeedableRng;
        Ok(self.rotate(&mut rand::rngs::StdRng::from_seed(seed))?.0)
    }
    /// THE MEMBERS THEIR ACCOUNTS REPLACED (K8.7), taken out — each placed one in `superseded` — and one key change:
    /// the operations (none: none placed). The account's new member is added as any listed member is (`reconcile`).
    pub fn retire_superseded(&mut self, superseded: &[[u8; 32]], seed: [u8; 32]) -> Result<Vec<Vec<u8>>, String> {
        let placed = self.members();
        let mut ops = Vec::new();
        for id in superseded.iter().filter(|id| placed.contains(id)) {
            if let Some(op) = self.remove_member(id, &[0; 32])? {
                ops.push(op);
            }
        }
        if !ops.is_empty() {
            ops.push(self.rotate_seeded(seed)?);
        }
        Ok(ops)
    }
    /// REMOVE a member, authorized by the act `act`: the operation's bytes, or `None` if not placed.
    pub fn remove_member(&mut self, member: &[u8; 32], act: &[u8; 32]) -> Result<Option<Vec<u8>>, String> {
        let id = MemberId(ed25519_dalek::VerifyingKey::from_bytes(member).map_err(|x| x.to_string())?);
        let op = now(self.cgka.remove::<Local, _>(id, CgkaAuthorization::Revocation(*act), &self.account.signer)).map_err(e)?;
        op.map(|o| bincode::serialize(&o).map_err(|x| x.to_string())).transpose()
    }
    /// ROTATE this account's leaf (after an add or a remove; when the root is unresolved): the operation, and the new
    /// leaf secret — which the ACCOUNT hands to its other devices.
    pub fn rotate<R: rand::CryptoRng + rand::RngCore>(&mut self, rng: &mut R) -> Result<(Vec<u8>, ShareSecretKey), String> {
        let sk = self.account.leaf_after(&self.cgka.current_heads());
        let (_, op, _) = now(self.cgka.update::<Local, _, R>(sk.share_key(), sk, &self.account.signer, rng)).map_err(e)?;
        Ok((bincode::serialize(&op).map_err(|x| x.to_string())?, sk))
    }
    /// THE GENERATION TO WRITE WITH (K4: a generation is the storage's epoch): `(number, secret, operation)` — a key
    /// change made first (its operation to send) when the group has concurrent heads or no root secret here.
    pub fn current<R: rand::CryptoRng + rand::RngCore>(&mut self, rng: &mut R) -> Result<(u64, [u8; 32], Option<Vec<u8>>), String> {
        if let Some((h, k)) = self.cgka.current_generation().or_else(|| self.eligible_generation()) {
            return Ok((self.number(&h), k.0.to_bytes(), None));
        }
        let (op, _) = self.rotate(rng)?;
        let (h, k) = self.cgka.current_generation().ok_or("no generation after a key change")?;
        Ok((self.number(&h), k.0.to_bytes(), Some(op)))
    }
    /// The current generation, if there is one with no key change (a single head, its root reached here).
    pub fn current_now(&mut self) -> Option<(u64, [u8; 32])> {
        let (h, k) = self.cgka.current_generation().or_else(|| self.eligible_generation())?;
        Some((self.number(&h), k.0.to_bytes()))
    }
    /// The current generation's NUMBER by the graph alone (one head, one nearest update), whether or not its root
    /// decrypts for this member here — an observer's (the sim's checks: whether each NODE holds it is judged on the node).
    pub fn current_number(&mut self) -> Result<u64, String> {
        let h = match self.cgka.current_update() {
            Ok(h) => h,
            Err(e) => {
                #[cfg(any(test, feature = "controls"))]
                if NO_ELIGIBLE.with(|f| f.get()) {
                    return Err(e);
                }
                self.cgka.eligible_head().ok_or(e)?
            }
        };
        Ok(self.number(&h))
    }
    /// EVERY GENERATION this member reaches (reading: history included): `(number, secret)`.
    pub fn generations(&mut self) -> Vec<(u64, [u8; 32])> {
        self.cgka.reachable_generations().into_iter().map(|(h, k)| (self.number(&h), k.0.to_bytes())).collect()
    }
    /// THE GENERATION A SPACE's NEW FILES SALT IS MADE FROM (G2c 3e, `rules::rekey::next_salt`): the first key change on
    /// the latest removal — the same for every member who stays whatever key changes came after it (before: the
    /// generation each writer wrote with, and two nodes a few key changes apart wrote two salts for one removal — sim
    /// I-a's salts, re-key seed 14). `None`: no removal, or this member does not reach that generation (it joined after).
    pub fn removal_generation(&mut self) -> Option<(u64, [u8; 32])> {
        let h = self.cgka.first_update_on_last_removal()?;
        let n = self.number(&h);
        self.generations().into_iter().find(|(x, _)| *x == n)
    }
    /// HOW MANY REMOVALS the tree's graph holds — ONE PER MEMBER REMOVED, however many nodes removed it at once
    /// (`removal_chain`; before 12-20 each Remove operation counted, so two nodes removing one device made two salts).
    pub fn removals(&self) -> usize {
        self.cgka.canonical_removals(&|_| true).len()
    }
    /// THE REMOVAL CHAIN a files salt is made by (12-20, FOUNDATION "ONE SALT PER REMOVAL, FROM THE MERGED GRAPH"): the
    /// removals counted (`counts`: by the removed member — a space counts none its account replaced), one per member
    /// removed (concurrent Remove operations of one member count once), in one order; and for the k-th, the GENERATION its
    /// salt is made from — the first key change holding removals 1..k (`Cgka::updates_holding`), which none of them
    /// reaches. `(removals, generations)` — the generations stop at the first removal no key change holds yet. Every member
    /// reading the same graph names the same chain, whatever order it read it in: two nodes that removed one member at
    /// once, or saw different removals first, derive the same salts once their graphs merge.
    pub fn removal_chain(&self, counts: &dyn Fn(&[u8; 32]) -> bool) -> (usize, Vec<u64>) {
        let removals = self.cgka.canonical_removals(&|id| counts(&id.0.to_bytes()));
        let gens = self.cgka.updates_holding(&removals).iter().map(|h| self.number(h)).collect();
        (removals.len(), gens)
    }
    /// THE GENERATION A SPACE's FIRST FILES SALT IS MADE FROM (G2c 4a, `rules::rekey::first_salt`): the tree's first key
    /// change — the same for every member who reaches it, so every node that writes the first salt writes the same one
    /// (before: a page drew it at random on its first upload — two pages, two salts numbered 0). `None`: this member
    /// does not reach it (it joined after, its history not held yet).
    pub fn first_generation(&mut self) -> Option<(u64, [u8; 32])> {
        let n = self.first_generation_number()?;
        self.generations().into_iter().find(|(x, _)| *x == n)
    }
    /// …ITS NUMBER, from the graph alone — named by every member who reads the same operations, whether or not it reaches
    /// that generation's secret (a member who joined after: its history, kept by epoch, holds it once asked). `None`: no
    /// key change in the tree yet.
    pub fn first_generation_number(&self) -> Option<u64> {
        let h = self.cgka.first_update()?;
        Some(self.number(&h))
    }
    fn number(&self, h: &keyhive_crypto::digest::Digest<Signed<CgkaOperation>>) -> u64 {
        generation_number(self.cgka.ops_graph_depth(h), h)
    }

    /// A leaf secret this account's other device made (handed through the account).
    pub fn take_leaf(&mut self, sk: ShareSecretKey) {
        self.cgka.owner_sks.insert(sk.share_key(), sk);
    }

    /// SEAL `plaintext` (content `reference`): the sealed bytes, and an operation to send when a key change was needed
    /// first (concurrent heads).
    pub fn seal<R: rand::CryptoRng + rand::RngCore>(&mut self, reference: [u8; 32], plaintext: &[u8], rng: &mut R) -> Result<(Vec<u8>, Option<Vec<u8>>), String> {
        let (secret, op, _) = now(self.cgka.new_app_secret_for::<Local, _, [u8; 32], R>(&reference, plaintext, &Vec::new(), &self.account.signer, rng)).map_err(e)?;
        let sealed: EncryptedContent<Vec<u8>, [u8; 32]> = secret.try_encrypt(plaintext).map_err(|x| x.to_string())?;
        Ok((bincode::serialize(&sealed).map_err(|x| x.to_string())?, op.map(|o| bincode::serialize(&o)).transpose().map_err(|x| x.to_string())?))
    }
    /// OPEN sealed bytes: the plaintext — by the named update's secret.
    pub fn open(&mut self, sealed: &[u8]) -> Result<Vec<u8>, String> {
        let sealed: EncryptedContent<Vec<u8>, [u8; 32]> = bincode::deserialize(sealed).map_err(|x| x.to_string())?;
        let key = self.cgka.decryption_key_for(&sealed).map_err(e)?;
        sealed.try_decrypt(key).map_err(|x| x.to_string())
    }
}

/// A LISTED ACCOUNT's member, from its card: `(DID, member id, first leaf key)`.
pub type Card = (String, [u8; 32], [u8; 32]);

/// WHAT RECONCILING DID (K7: page and node, the one plan): the accounts added, those removed (by the act putting them
/// out), and the operations to send (one key change after them).
#[derive(Debug, Default)]
pub struct Reconciled {
    pub added: Vec<String>,
    pub removed: Vec<String>,
    pub ops: Vec<Vec<u8>>,
    /// Why one was not added or removed (the operation would not build).
    pub not: Vec<String>,
    /// THIS member is put out (`Group::put_out`): nothing done, and no key change may be made by it either.
    pub out: bool,
}

impl Group {
    /// THIS MEMBER PUT OUT (page and node, one rule — 11-27): its own account (its card's, else the one it was taken as)
    /// is off the list and an act put it out. It WRITES NO KEY OPERATION — no removal of itself, no key change, no add:
    /// its remover's reconcile takes it out with the one key change. What it writes after it left counts only up to
    /// where its feeds stood when its remover recorded its departure (`departed`), so an operation of its own written
    /// after counts for one reader and not another — and a key change built on it waits for good wherever it does not
    /// (k90-kick-closed, 11-27 on fz: kicked B's page took itself out 3 s after the kick, past the cap A's page recorded
    /// on B's key operations; A's node built its key change on that removal — the new salt sealed with it — and C,
    /// reading B's feed to its cap, never placed it: the file unreadable).
    pub fn put_out(&self, cards: &[Card], listed: &dyn Fn(&str) -> bool, outs: &std::collections::BTreeMap<String, [u8; 32]>) -> bool {
        let me = self.account.id.0.to_bytes();
        cards.iter().find(|c| c.1 == me).map(|c| c.0.clone()).or_else(|| self.known.get(&me).cloned()).is_some_and(|did| wants_out(&did, listed, outs))
    }

    /// RECONCILE the tree to the list (K7, the one plan — `members.reconcile` on a page, `keys_round` on a node): ADD each
    /// card's member whose account is `listed` and the tree does not place, NAMING the act that let it in (`ins`: so the
    /// add stays valid when a later act puts it out — every replay judges it by that act); REMOVE each placed member
    /// whose account is not, by the act `outs` names (none: left — nothing decided without the act); then ONE key change
    /// (`seed`: its randomness). Only from a WHOLE read of the list: the caller's guard.
    /// WHETHER A RECONCILE WOULD CHANGE ANYTHING (page and node — before drawing randomness): a listed card's member the
    /// tree does not place, or a placed one no longer listed that an act put out. `reconcile`'s own conditions.
    /// (And a tree with NO CURRENT ROOT — a removal blanked it, or concurrent heads — is due its one key change: the
    /// removed one cannot make it, and none in step would; 10-29, fz: a self-leave left it rootless, the re-key held
    /// forever on the clean mark only a root gives. `current`'s rule, page and node.)
    pub fn due(&mut self, cards: &[Card], listed: &dyn Fn(&str) -> bool, outs: &std::collections::BTreeMap<String, [u8; 32]>) -> bool {
        if self.put_out(cards, listed, outs) {
            return false;
        }
        if self.rootless() {
            return true;
        }
        self.members_due(cards, listed, outs)
    }
    /// WHETHER THE MEMBERS ARE NOT THE LIST'S (`due` without the key-change half): a card the list lets in not placed, or
    /// one placed the list puts out — `due` true for no other reason than a tree with no root (concurrent heads, or none
    /// yet) is a KEY CHANGE ALONE (whose to make: the caller's rule — the node's, the lowest placed member).
    pub fn members_due(&mut self, cards: &[Card], listed: &dyn Fn(&str) -> bool, outs: &std::collections::BTreeMap<String, [u8; 32]>) -> bool {
        let placed = self.members();
        cards.iter().any(|(did, id, _)| wants_in(&placed, id, did, listed)) || placed.iter().any(|id| cards.iter().find(|c| c.1 == *id).map(|c| c.0.clone()).or_else(|| self.known.get(id).cloned()).is_some_and(|did| wants_out(&did, listed, outs)))
    }

    pub fn reconcile(&mut self, cards: &[Card], listed: &dyn Fn(&str) -> bool, ins: &std::collections::BTreeMap<String, [u8; 32]>, outs: &std::collections::BTreeMap<String, [u8; 32]>, seed: [u8; 32]) -> Reconciled {
        let placed = self.members();
        let mut r = Reconciled::default();
        if self.put_out(cards, listed, outs) {
            r.out = true;
            return r;
        }
        for (did, id, leaf) in cards {
            if !wants_in(&placed, id, did, listed) || r.added.contains(did) {
                continue;
            }
            match self.add_member_raw(id, leaf, ins.get(did).unwrap_or(&[0; 32])) {
                Ok(Some(op)) => (r.ops.push(op), r.added.push(did.clone())).1,
                Ok(None) => {}
                Err(why) => r.not.push(format!("{did}: not added — {why}")),
            }
        }
        for id in &placed {
            // (Its card's account; no card names it any more: the one it was taken as — `known`.)
            let Some(did) = cards.iter().find(|c| c.1 == *id).map(|c| c.0.clone()).or_else(|| self.known.get(id).cloned()) else { continue };
            let did = &did;
            if !wants_out(did, listed, outs) {
                continue;
            }
            let Some(act) = outs.get(did) else { continue };
            match self.remove_member(id, act) {
                Ok(Some(op)) => (r.ops.push(op), r.removed.push(did.clone())).1,
                Ok(None) => {}
                Err(why) => r.not.push(format!("{did}: not removed — {why}")),
            }
        }
        if !r.ops.is_empty() || self.rootless() {
            match self.rotate_seeded(seed) {
                Ok(op) => r.ops.push(op),
                Err(why) => r.not.push(format!("no key change — {why}")),
            }
        }
        r
    }
}

/// The lowest generation NUMBER (depth 1): every generation is at or above it, every MLS epoch below — a key held at
/// one says the space is on BeeKEM.
pub const FIRST_GENERATION: u64 = 1 << 24;

#[cfg(any(test, feature = "controls"))]
thread_local! {
    /// THE NEGATIVE CONTROL (before 12-20): concurrent heads are rootless whatever they are — a key change due, made by
    /// the heads' rule's one node.
    pub static NO_ELIGIBLE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// A generation's NUMBER (the storage's epoch, whose NEWEST — the highest — is written with): its update's DEPTH in the
/// operations (a later generation is always deeper), and 3 bytes of its hash below it (concurrent ones at one depth).
fn generation_number(depth: u64, h: &keyhive_crypto::digest::Digest<Signed<CgkaOperation>>) -> u64 {
    let low = u64::from(h.as_slice()[0]) << 16 | u64::from(h.as_slice()[1]) << 8 | u64::from(h.as_slice()[2]);
    depth << 24 | low
}

/// OUR CHECK (the list's): the signer listed; an add or a remove authorized by an act that allows exactly that.
/// WHAT an operation WAITS on (`merge_all`'s `waits`): the check not whole, its added member's card or published leaf
/// not read, else a predecessor — REFUSED but not for good (`refused_for_good`), itself waiting, or on
/// no feed read here — and whose operation, which kind. (10-29: "not held" was said of a refused predecessor too, and
/// read as a lost one — Craftworks' three were built on a stray root the creator rule refuses.)
fn waiting_why(op: &[u8], check: &impl Check, refused: &std::collections::BTreeSet<[u8; 32]>, waiting: &std::collections::BTreeSet<[u8; 32]>) -> String {
    let Ok(op) = bincode::deserialize::<Signed<CgkaOperation>>(op) else { return "not an operation".into() };
    let short = |b: &[u8]| ::hex::encode(&b[..4]);
    let (kind, target) = match &op.payload {
        CgkaOperation::Add { added_id, .. } => ("add", Some(added_id.0.to_bytes())),
        CgkaOperation::Remove { id, .. } => ("remove", Some(id.0.to_bytes())),
        _ => ("key change", None),
    };
    let on = if !check.whole() {
        "the check not whole".to_string()
    } else if let Some(t) = target.filter(|t| kind == "add" && check.account_of(t).is_none()) {
        format!("{}'s card not read", short(&t))
    } else if let Some(t) = target.filter(|t| kind == "add" && check.leaf_of(t).is_none()) {
        format!("{}'s published leaf not read", short(&t))
    } else if let Some(act) = match &op.payload {
        CgkaOperation::Add { authorization: CgkaAuthorization::Delegation(a), .. } | CgkaOperation::Remove { authorization: CgkaAuthorization::Revocation(a), .. } => Some(*a).filter(|a| check.act_unread(a)),
        _ => None,
    } {
        format!("its act {} not read yet (the list read short)", short(&act))
    } else {
        let preds: Vec<[u8; 32]> = op.payload.predecessors().iter().filter_map(|d| <[u8; 32]>::try_from(d.as_slice()).ok()).collect();
        let named = |set: &std::collections::BTreeSet<[u8; 32]>| preds.iter().filter(|p| set.contains(*p)).map(|p| short(p)).collect::<Vec<_>>().join(", ");
        if preds.iter().any(|p| refused.contains(p)) {
            format!("built on a REFUSED operation {}", named(refused))
        } else if preds.iter().any(|p| waiting.contains(p)) {
            format!("on a waiting operation {}", named(waiting))
        } else {
            // (WHICH — 11-04, k68: "2 predecessor(s) on no feed read here" twice, nothing naming them to find on whose feed
            // they are.)
            format!("{} predecessor(s) on no feed read here [{}]", preds.len(), preds.iter().map(|p| short(p)).collect::<Vec<_>>().join(" "))
        }
    };
    format!("{kind}{} by {}: {on}", target.map(|t| format!(" {}", short(&t))).unwrap_or_default(), short(&op.issuer().to_bytes()))
}

/// WHETHER A REFUSED OPERATION IS REFUSED FOR GOOD — nothing read later changes it: its signature does not verify, or it is
/// a key change that is not its signer's own (`own_key_change`), or
/// a tree's root not the space's owner's (`Check::root_maker`): by another account, or by a member no card names where the
/// tree has its root (`rooted`) — a tree has one. Every other refusal rests on what
/// was READ (an author no card names, an act or a device no read here holds): a push lost makes it, and the next read
/// mends it — what is built on it WAITS, its feeds' next steps asked (`a_device_credentialed_while_the_page_writes…`).
fn refused_for_good(op: &[u8], check: &impl Check, rooted: bool) -> bool {
    let Ok(op) = bincode::deserialize::<Signed<CgkaOperation>>(op) else { return false };
    if op.try_verify().is_err() || !own_key_change(&op) {
        return true;
    }
    let Some(owner) = check.root_maker().filter(|_| op.payload.predecessors().is_empty()) else { return false };
    check.account_of(&op.issuer().to_bytes()).map_or(rooted, |did| did != owner)
}

/// A KEY CHANGE IS ITS SIGNER's OWN: the member it names, and the leaf its path begins at, are the one that signed it
/// (every honest one is: a member changes the key at its own leaf). An add or a removal is judged by its act instead.
fn own_key_change(op: &Signed<CgkaOperation>) -> bool {
    let signer = op.issuer().to_bytes();
    match &op.payload {
        CgkaOperation::Update { id, new_path, .. } => id.0.to_bytes() == signer && new_path.leaf_id.0.to_bytes() == signer,
        CgkaOperation::Add { .. } | CgkaOperation::Remove { .. } => true,
    }
}

/// `Err(None)`: not judged yet — WAITS (its added member's card not read: its account or its published leaf unknown).
fn admitted(op: &Signed<CgkaOperation>, check: &impl Check) -> Result<(), Option<String>> {
    let signer = op.issuer().to_bytes();
    let did = check.account_of(&signer).ok_or(Some("signed by a member id no listed account publishes".to_string()))?;
    // (EVER let in — never "listed now": one put out since is not WRITTEN for — `Group::writable`.)
    if !check.ever_in(&did) {
        return Err(Some(format!("signed by {did}, never on the list")));
    }
    // A TREE's ROOT (no predecessors) only by its creator: two members each making a tree — each page seeing none yet
    // — forked a space into two (10-19, live: Craftworks' tree made by a member, the owner's own operations left
    // waiting forever on a root that lost; nobody was ever added). One account may make it, so there is one root.
    if op.payload.predecessors().is_empty() && check.creator().as_deref() != Some(did.as_str()) {
        return Err(Some(format!("a tree's root signed by {did}, not the space's creator")));
    }
    match &op.payload {
        // AN ADD: by the act it NAMES (a space: the act letting that account in — the owner's own placement, none; the
        // account's tree: a device the account ever credentialed) — never by who is listed NOW (10-28 re-review: an add
        // judged by the list of the day went unauthorized once its member was kicked, and every later fresh merge left
        // the kick waiting on it — the tree forked between those who merged before and after).
        CgkaOperation::Add { added_id, pk, authorization, .. } => {
            let target = added_id.0.to_bytes();
            // (Whose it is not known yet — its card not read: it waits.)
            if check.account_of(&target).is_none() {
                return Err(None);
            }
            if !matches!(authorization, CgkaAuthorization::Delegation(act) if check.allows(act, true, &target)) {
                // (Its act not read yet — the list short: it waits, never refused.)
                if matches!(authorization, CgkaAuthorization::Delegation(act) if check.act_unread(act)) {
                    return Err(None);
                }
                return Err(Some("an add of an account not listed, no act allowing it".into()));
            }
            // ITS LEAF: the one the added member published, never one the adder chose (not read yet: it waits).
            match check.leaf_of(&target) {
                Some(l) if l == pk.to_bytes() => Ok(()),
                Some(_) => Err(Some("an add with a leaf its member did not publish".into())),
                None => Err(None),
            }
        }
        CgkaOperation::Remove { id, authorization, .. } => match authorization {
            // A member its account REPLACED (K8.7): out with no act — the tree holds each account's current member.
            _ if check.superseded(&id.0.to_bytes()) => Ok(()),
            CgkaAuthorization::Revocation(act) if check.allows(act, false, &id.0.to_bytes()) => Ok(()),
            CgkaAuthorization::Revocation(act) if check.act_unread(act) => Err(None),
            _ => Err(Some("a removal no act allows".into())),
        },
        CgkaOperation::Update { .. } if own_key_change(op) => Ok(()),
        CgkaOperation::Update { .. } => Err(Some("a key change its member did not sign".into())),
    }
}

#[cfg(test)]
mod tests;

/// THE PAGE's bindings (the `page` feature: this crate as its own package, as MLS's). Bytes in and out; our check as
/// three JS functions (`accountOf(memberHex)` → DID or null, `listed(did)`, `allows(actHex, add, targetHex)`).
#[cfg(all(target_arch = "wasm32", feature = "page"))]
mod page {
    use super::*;
    use wasm_bindgen::prelude::*;

    use ::hex::encode as hex;
    fn err(x: impl core::fmt::Display) -> JsValue {
        JsValue::from_str(&x.to_string())
    }
    fn b32(b: &[u8]) -> Result<[u8; 32], JsValue> {
        b.try_into().map_err(|_| err("32 bytes expected"))
    }
    fn bytes(v: Option<Vec<u8>>) -> JsValue {
        v.map(|b| js_sys::Uint8Array::from(&b[..]).into()).unwrap_or(JsValue::NULL)
    }
    /// An array of byte arrays (operations).
    fn arr(a: &js_sys::Array) -> Vec<Vec<u8>> {
        a.iter().map(|o| js_sys::Uint8Array::new(&o).to_vec()).collect()
    }
    /// `[[did, member, leaf]…]` as `Card`s (malformed ones dropped).
    fn js_cards(cards: &js_sys::Array) -> Vec<Card> {
        cards
            .iter()
            .filter_map(|c| {
                let c = js_sys::Array::from(&c);
                Some((c.get(0).as_string()?, b32(&js_sys::Uint8Array::new(&c.get(1)).to_vec()).ok()?, b32(&js_sys::Uint8Array::new(&c.get(2)).to_vec()).ok()?))
            })
            .collect()
    }
    fn js_listed(listed: &js_sys::Array) -> Vec<String> {
        listed.iter().filter_map(|d| d.as_string()).collect()
    }
    /// `{ did: act }` (32 bytes each).
    fn js_acts(o: &js_sys::Object) -> std::collections::BTreeMap<String, [u8; 32]> {
        js_sys::Object::entries(o)
            .iter()
            .filter_map(|e| {
                let e = js_sys::Array::from(&e);
                Some((e.get(0).as_string()?, b32(&js_sys::Uint8Array::new(&e.get(1)).to_vec()).ok()?))
            })
            .collect()
    }
    /// OUR CHECK (`ListCheck`, the node's too), built from the list: `byMember` `[[member hex, did]…]`, `listed` `[did…]`,
    /// the owner, `acts` `[[act hash hex, in?, did]…]`.
    #[wasm_bindgen]
    pub struct BeeList(Chk);
    /// The check a group is merged under: a space's list, or the account's devices list (K8.5).
    enum Chk {
        List(ListCheck),
        Account(AccountCheck),
    }
    impl Check for Chk {
        fn account_of(&self, m: &[u8; 32]) -> Option<String> {
            match self { Chk::List(c) => c.account_of(m), Chk::Account(c) => c.account_of(m) }
        }
        fn listed(&self, d: &str) -> bool {
            match self { Chk::List(c) => c.listed(d), Chk::Account(c) => c.listed(d) }
        }
        fn allows(&self, act: &[u8; 32], add: bool, t: &[u8; 32]) -> bool {
            match self { Chk::List(c) => c.allows(act, add, t), Chk::Account(c) => c.allows(act, add, t) }
        }
        fn creator(&self) -> Option<String> {
            match self { Chk::List(c) => c.creator(), Chk::Account(c) => c.creator() }
        }
        fn leaf_of(&self, m: &[u8; 32]) -> Option<[u8; 32]> {
            match self { Chk::List(c) => c.leaf_of(m), Chk::Account(c) => c.leaf_of(m) }
        }
        fn superseded(&self, m: &[u8; 32]) -> bool {
            match self { Chk::List(c) => c.superseded(m), Chk::Account(c) => c.superseded(m) }
        }
        fn ever_in(&self, d: &str) -> bool {
            match self { Chk::List(c) => c.ever_in(d), Chk::Account(c) => c.ever_in(d) }
        }
        fn act_unread(&self, a: &[u8; 32]) -> bool {
            match self { Chk::List(c) => c.act_unread(a), Chk::Account(c) => c.act_unread(a) }
        }
        fn in_now(&self, m: &[u8; 32]) -> bool {
            match self { Chk::List(c) => c.in_now(m), Chk::Account(c) => c.in_now(m) }
        }
        fn whole(&self) -> bool {
            match self { Chk::List(c) => c.whole(), Chk::Account(c) => c.whole() }
        }
        fn root_maker(&self) -> Option<String> {
            match self { Chk::List(c) => c.root_maker(), Chk::Account(c) => c.root_maker() }
        }

    }
    #[wasm_bindgen]
    impl BeeList {
        #[wasm_bindgen(constructor)]
        /// `by_member` `[[member hex, did, leaf hex]…]` (each card's member and published leaf); `superseded` the same for
        /// the members their accounts replaced (K8.7: still their history's authors, taken out with no act).
        /// `bound` `[[member hex, did, leaf hex, current]…]`: members BOUND BY THEIR ADDS (#68 — each already verified
        /// against its account's key log, `account::beekem_bound`), taken only where no card names them (`ListCheck::bind`).
        pub fn new(by_member: js_sys::Array, listed: js_sys::Array, owner: String, acts: js_sys::Array, superseded: Option<js_sys::Array>, bound: Option<js_sys::Array>) -> Result<BeeList, JsValue> {
            let h32 = |v: JsValue| -> Result<[u8; 32], JsValue> {
                let s = v.as_string().ok_or_else(|| err("a hex string"))?;
                let b: Option<Vec<u8>> = (0..s.len() / 2).map(|i| u8::from_str_radix(s.get(2 * i..2 * i + 2)?, 16).ok()).collect();
                b32(&b.ok_or_else(|| err("hex"))?)
            };
            let mut l = ListCheck { owner, ..ListCheck::default() };
            for e in by_member.iter() {
                let e = js_sys::Array::from(&e);
                let m = h32(e.get(0))?;
                l.by_member.insert(m, e.get(1).as_string().unwrap_or_default());
                if let Ok(leaf) = h32(e.get(2)) {
                    l.leaves.insert(m, leaf);
                }
            }
            for e in superseded.map(|a| a.iter().collect::<Vec<_>>()).unwrap_or_default() {
                let e = js_sys::Array::from(&e);
                let m = h32(e.get(0))?;
                l.by_member.insert(m, e.get(1).as_string().unwrap_or_default());
                if let Ok(leaf) = h32(e.get(2)) {
                    l.leaves.insert(m, leaf);
                }
                l.superseded.insert(m);
            }
            for e in bound.map(|a| a.iter().collect::<Vec<_>>()).unwrap_or_default() {
                let e = js_sys::Array::from(&e);
                l.bind(&e.get(1).as_string().unwrap_or_default(), h32(e.get(0))?, h32(e.get(2))?, e.get(3).as_bool().unwrap_or(false));
            }
            l.listed = listed.iter().filter_map(|d| d.as_string()).collect();
            let acts = acts
                .iter()
                .map(|e| {
                    let e = js_sys::Array::from(&e);
                    Ok((h32(e.get(0))?, (e.get(1).as_bool().unwrap_or(false), e.get(2).as_string().unwrap_or_default())))
                })
                .collect::<Result<Vec<_>, JsValue>>()?;
            l.acts.extend(acts);
            Ok(BeeList(Chk::List(l)))
        }
        /// The list read SHORT (`ListCheck::short`): an act not held here is not read yet — what names it waits.
        pub fn set_short(&mut self, short: bool) {
            if let Chk::List(l) = &mut self.0 {
                l.short = short;
            }
        }
        /// THE ACCOUNT's CHECK (`AccountCheck`): `current` `[member hex…]` — the group keys of its devices' credentials
        /// on its key log's current key; `writers` `[member hex…]` — the devices whose `account-keyops` the directory lists.
        /// … `leaves` `[[member hex, leaf hex]…]` — each device's signed leaf (an add is taken only with it).
        pub fn account(current: js_sys::Array, ever: js_sys::Array, writers: js_sys::Array, leaves: js_sys::Array) -> Result<BeeList, JsValue> {
            let h32 = |v: JsValue| -> Result<[u8; 32], JsValue> {
                let s = v.as_string().ok_or_else(|| err("a hex string"))?;
                let b: Option<Vec<u8>> = (0..s.len() / 2).map(|i| u8::from_str_radix(s.get(2 * i..2 * i + 2)?, 16).ok()).collect();
                b32(&b.ok_or_else(|| err("hex"))?)
            };
            let mut lv = std::collections::BTreeMap::new();
            for e in leaves.iter() {
                let e = js_sys::Array::from(&e);
                lv.insert(h32(e.get(0))?, h32(e.get(1))?);
            }
            Ok(BeeList(Chk::Account(AccountCheck { current: current.iter().map(h32).collect::<Result<_, _>>()?, ever: ever.iter().map(h32).collect::<Result<_, _>>()?, writers: writers.iter().map(h32).collect::<Result<_, _>>()?, leaves: lv })))
        }
    }

    /// THE BINDINGS THIS MERGER OWES (`bindings_owed`, the node's too): `ops` the operations merged, `placed` the tree's
    /// members (hex), `me` this merger's member (hex), `visible` the members with a binding row in the merged feeds,
    /// `mine` those this merger has written one for. → `[member hex…]`.
    #[wasm_bindgen]
    pub fn beekem_bindings_owed(ops: js_sys::Array, placed: js_sys::Array, me: &str, visible: js_sys::Array, mine: js_sys::Array) -> js_sys::Array {
        let ops: Vec<Vec<u8>> = ops.iter().map(|o| js_sys::Uint8Array::new(&o).to_vec()).collect();
        let h32 = |s: &str| -> Option<[u8; 32]> { ::hex::decode(s).ok()?.try_into().ok() };
        let set = |a: js_sys::Array| -> Vec<[u8; 32]> { a.iter().filter_map(|v| v.as_string()).filter_map(|s| h32(&s.to_lowercase())).collect() };
        let (placed, visible, mine) = (set(placed), set(visible), set(mine));
        let Some(me) = h32(&me.to_lowercase()) else { return js_sys::Array::new() };
        bindings_owed(&ops, &placed, &me, &|m| visible.contains(m), &|m| mine.contains(m)).iter().map(|m| JsValue::from(hex(m))).collect()
    }
    /// The operations a held form keeps (`Group::held_ops`; none: not one).
    #[wasm_bindgen]
    pub fn beekem_held_ops(saved: &[u8]) -> js_sys::Array {
        Group::held_ops(saved).iter().map(|o| JsValue::from(js_sys::Uint8Array::from(o.as_slice()))).collect()
    }
    /// AN OPERATION described (diagnostics, 10-23): its hash, its kind and the hashes of the operations it builds on —
    /// `[hash hex, kind, [predecessor hex…]]`, or null for bytes that are not one.
    #[wasm_bindgen]
    pub fn beekem_op_info(op: &[u8]) -> JsValue {
        let Some((h, kind, preds, issuer)) = op_info(op) else { return JsValue::NULL };
        let preds: js_sys::Array = preds.iter().map(|d| JsValue::from(hex(d))).collect();
        // (Its AUTHOR — the member that signed it: the account tree's root maker is read from it, K8.5.)
        [JsValue::from(hex(&h)), JsValue::from(kind), preds.into(), JsValue::from(hex(&issuer))].into_iter().collect::<js_sys::Array>().into()
    }


    /// A DEVICE's LEAF, SIGNED by its member (K8.5, `Account::signed_leaf`): `[leaf, signature]`.
    #[wasm_bindgen]
    pub fn beekem_signed_leaf(member_seed: &[u8]) -> Result<js_sys::Array, JsValue> {
        let (leaf, sig) = Account::of(&b32(member_seed)?).signed_leaf();
        Ok([js_sys::Uint8Array::from(&leaf[..]), js_sys::Uint8Array::from(&sig[..])].into_iter().map(JsValue::from).collect())
    }
    /// AN ACCOUNT TREE's INPUTS (`account_inputs`, the node's too): `ops` (bytes), `d_rows` JSON `[[key, value]…]` →
    /// `{ leaves: [[member hex, leaf hex]…], writers: [hex…] }`.
    #[wasm_bindgen]
    pub fn beekem_account_inputs(ops: js_sys::Array, d_rows: &str) -> Result<JsValue, JsValue> {
        let ops: Vec<Vec<u8>> = ops.iter().map(|o| js_sys::Uint8Array::new(&o).to_vec()).collect();
        let rows: Vec<(String, String)> = serde_json::from_str(d_rows).map_err(|e| JsValue::from_str(&format!("d_rows: {e}")))?;
        let (leaves, writers) = account_inputs(&ops, &rows);
        Ok(JsValue::from_str(&serde_json::json!({ "leaves": leaves.iter().map(|(m, l)| [hex(m), hex(l)]).collect::<Vec<_>>(), "writers": writers.iter().map(|w| hex(w)).collect::<Vec<_>>() }).to_string()))
    }
    /// Whether a device's leaf is signed by its member (`leaf_checks`).
    #[wasm_bindgen]
    pub fn beekem_leaf_checks(member: &[u8], leaf: &[u8], sig: &[u8]) -> bool {
        let (Ok(m), Ok(l), Ok(s)) = (b32(member), b32(leaf), <[u8; 64]>::try_from(sig)) else { return false };
        leaf_checks(&m, &l, &s)
    }

    /// An account's member id (hex) and first leaf key, from its space member seed.
    #[wasm_bindgen]
    pub fn beekem_member(member_seed: &[u8]) -> Result<js_sys::Array, JsValue> {
        let a = Account::of(&b32(member_seed)?);
        Ok([JsValue::from(hex(&a.id.0.to_bytes())), js_sys::Uint8Array::from(&a.leaf_key().to_bytes()[..]).into()].into_iter().collect())
    }

    #[wasm_bindgen]
    pub struct BeeGroup(Group);

    /// What a merge did, for the page: `{ applied, waiting, refused: [why], waits, results, misses: [what a refusal saw] }`.
    fn said_js(r: &MergedAll, list: &BeeList) -> Result<JsValue, JsValue> {
        let out = js_sys::Object::new();
        js_sys::Reflect::set(&out, &"applied".into(), &(r.applied as f64).into())?;
        js_sys::Reflect::set(&out, &"waiting".into(), &(r.waiting as f64).into())?;
        js_sys::Reflect::set(&out, &"refused".into(), &r.refused.iter().map(|w| JsValue::from_str(w)).collect::<js_sys::Array>())?;
        js_sys::Reflect::set(&out, &"waits".into(), &r.waits.iter().map(|w| JsValue::from_str(w)).collect::<js_sys::Array>())?;
        js_sys::Reflect::set(&out, &"results".into(), &r.results.iter().map(|w| JsValue::from_str(w)).collect::<js_sys::Array>())?;
        let misses: Vec<String> = match &list.0 { Chk::List(l) => l.misses.borrow().clone(), Chk::Account(_) => Vec::new() };
        js_sys::Reflect::set(&out, &"misses".into(), &misses.iter().map(|w| JsValue::from_str(w)).collect::<js_sys::Array>())?;
        Ok(out.into())
    }

    #[wasm_bindgen]
    impl BeeGroup {
        /// A new group for `space` made by this account: `[group, its first operation]`.
        pub fn create(space: &[u8], member_seed: &[u8], act: Option<Vec<u8>>) -> Result<js_sys::Array, JsValue> {
            let act = act.map(|a| b32(&a)).transpose()?.unwrap_or([0; 32]);
            let (g, op) = Group::create_by(&b32(space)?, Account::of(&b32(member_seed)?), &act).map_err(err)?;
            Ok([JsValue::from(BeeGroup(g)), js_sys::Uint8Array::from(&op[..]).into()].into_iter().collect())
        }
        /// An empty replica of `space`'s group for this account.
        pub fn empty(space: &[u8], member_seed: &[u8]) -> Result<BeeGroup, JsValue> {
            Ok(BeeGroup(Group::empty(&b32(space)?, Account::of(&b32(member_seed)?))))
        }
        pub fn load(bytes: &[u8], member_seed: &[u8]) -> Result<BeeGroup, JsValue> {
            Ok(BeeGroup(Group::load(bytes, Account::of(&b32(member_seed)?)).map_err(err)?))
        }
        pub fn save(&self) -> Result<js_sys::Uint8Array, JsValue> {
            Ok(js_sys::Uint8Array::from(&self.0.save().map_err(err)?[..]))
        }
        /// THE SAVED FORM IN A ROW (`Group::save_held`): the operations this tree holds that `published` lacks, and
        /// `carry` — never the whole tree.
        pub fn save_held(&self, published: js_sys::Array, carry: js_sys::Array) -> js_sys::Uint8Array {
            js_sys::Uint8Array::from(&self.0.save_held(&arr(&published), &arr(&carry))[..])
        }
        /// A SAVED TREE TAKEN BACK, either form (`Group::restore`): `[tree, said, held operations]`.
        pub fn restore(space: &[u8], bytes: &[u8], member_seed: &[u8], published: js_sys::Array, list: &BeeList) -> Result<js_sys::Array, JsValue> {
            let (g, said, held) = Group::restore(&b32(space)?, bytes, Account::of(&b32(member_seed)?), &arr(&published), &list.0).map_err(err)?;
            let held: js_sys::Array = held.iter().map(|o| JsValue::from(js_sys::Uint8Array::from(o.as_slice()))).collect();
            Ok([JsValue::from(BeeGroup(g)), said_js(&said, list)?, held.into()].into_iter().collect())
        }
        /// The operations a saved value (either form) holds that `published` lacks and our check admits.
        pub fn saved_unpublished(bytes: &[u8], member_seed: &[u8], published: js_sys::Array, list: &BeeList) -> Result<js_sys::Array, JsValue> {
            Ok(Group::saved_unpublished(bytes, Account::of(&b32(member_seed)?), &arr(&published), &list.0).iter().map(|o| JsValue::from(js_sys::Uint8Array::from(o.as_slice()))).collect())
        }
        /// WHOSE each member is (`Group::save_known`), saved beside the tree.
        pub fn save_known(&self) -> js_sys::Uint8Array {
            js_sys::Uint8Array::from(&self.0.save_known()[..])
        }
        pub fn take_known(&mut self, bytes: &[u8]) {
            self.0.take_known(bytes);
        }
        pub fn placed(&mut self) -> bool {
            self.0.placed()
        }
        /// The member ids placed (hex).
        pub fn members(&mut self) -> js_sys::Array {
            self.0.members().iter().map(|m| JsValue::from(hex(m))).collect()
        }
        /// MERGE EVERY operation (`Group::merge_all`, the node's too) through OUR CHECK (`BeeList`, the node's too):
        /// `{ applied, waiting, refused: [why], misses: [what a refusal saw] }`.
        pub fn merge_all(&mut self, ops: js_sys::Array, list: &BeeList) -> Result<JsValue, JsValue> {
            let ops: Vec<Vec<u8>> = ops.iter().map(|o| js_sys::Uint8Array::new(&o).to_vec()).collect();
            let r = self.0.merge_all(&ops, &list.0);
            said_js(&r, list)
        }
        /// THE TREE AFRESH (`Group::rebuilt`, the node's too): `[tree, said]` — from the network's operations `ops` and
        /// every one held here no feed holds yet that our check admits (this tree's, and `also`: another saved version's).
        pub fn rebuilt(&self, space: &[u8], ops: js_sys::Array, also: js_sys::Array, list: &BeeList) -> Result<js_sys::Array, JsValue> {
            let ops: Vec<Vec<u8>> = ops.iter().map(|o| js_sys::Uint8Array::new(&o).to_vec()).collect();
            let also: Vec<Vec<u8>> = also.iter().map(|o| js_sys::Uint8Array::new(&o).to_vec()).collect();
            let (g, r) = self.0.rebuilt(&b32(space)?, &ops, &also, &list.0);
            Ok([JsValue::from(BeeGroup(g)), said_js(&r, list)?].into_iter().collect())
        }
        /// The operations this tree holds that `ops` (the network's) lacks and our check admits (`Group::unpublished`).
        pub fn unpublished(&self, ops: js_sys::Array, list: &BeeList) -> js_sys::Array {
            let ops: Vec<Vec<u8>> = ops.iter().map(|o| js_sys::Uint8Array::new(&o).to_vec()).collect();
            self.0.unpublished(&ops, &list.0).iter().map(|o| JsValue::from(js_sys::Uint8Array::from(o.as_slice()))).collect()
        }
        /// MERGE an operation through our check (`BeeList`): "applied", "waiting", or "refused: why".
        pub fn merge(&mut self, op: &[u8], list: &BeeList) -> String {
            match self.0.merge(op, &list.0) {
                Merged::Applied => "applied".into(),
                Merged::Waiting => "waiting".into(),
                Merged::Refused(why) => format!("refused: {why}"),
            }
        }
        /// ADD a member (id, first leaf key), authorized by an act's hash: the operation, or null (placed already).
        pub fn add(&mut self, member: &[u8], leaf: &[u8], act: &[u8]) -> Result<JsValue, JsValue> {
            let leaf = keyhive_crypto::share_key::ShareKey::from(x25519_dalek::PublicKey::from(b32(leaf)?));
            Ok(bytes(self.0.add_member(&b32(member)?, &leaf, &b32(act)?).map_err(err)?))
        }
        /// REMOVE a member, authorized by an act's hash: the operation, or null (not placed).
        pub fn remove(&mut self, member: &[u8], act: &[u8]) -> Result<JsValue, JsValue> {
            Ok(bytes(self.0.remove_member(&b32(member)?, &b32(act)?).map_err(err)?))
        }
        /// THE MEMBERS THEIR ACCOUNTS REPLACED taken out (K8.7, `Group::retire_superseded`): `superseded` `[member hex…]`
        /// → the operations to send.
        pub fn retire(&mut self, superseded: js_sys::Array) -> Result<js_sys::Array, JsValue> {
            let ids: Vec<[u8; 32]> = superseded
                .iter()
                .filter_map(|v| v.as_string())
                .filter_map(|s| (0..s.len() / 2).map(|i| u8::from_str_radix(s.get(2 * i..2 * i + 2)?, 16).ok()).collect::<Option<Vec<u8>>>())
                .filter_map(|b| b.try_into().ok())
                .collect();
            let mut seed = [0u8; 32];
            rand::RngCore::fill_bytes(&mut rand::rngs::OsRng, &mut seed);
            let ops = self.0.retire_superseded(&ids, seed).map_err(err)?;
            Ok(ops.iter().map(|o| JsValue::from(js_sys::Uint8Array::from(&o[..]))).collect())
        }
        /// ROTATE this account's leaf: `[operation, the new leaf secret]` (the account hands the secret to its devices).
        pub fn rotate(&mut self) -> Result<js_sys::Array, JsValue> {
            let (op, sk) = self.0.rotate(&mut rand::rngs::OsRng).map_err(err)?;
            Ok([js_sys::Uint8Array::from(&op[..]), js_sys::Uint8Array::from(&sk.to_bytes()[..])].into_iter().map(JsValue::from).collect())
        }
        /// A leaf secret another device of this account made.
        pub fn take_leaf(&mut self, secret: &[u8]) -> Result<(), JsValue> {
            self.0.take_leaf(ShareSecretKey::from(x25519_dalek::StaticSecret::from(b32(secret)?)));
            Ok(())
        }
        /// SEAL: `[sealed, operation or null]` (a key change first when the group has concurrent heads).
        pub fn seal(&mut self, reference: &[u8], plaintext: &[u8]) -> Result<js_sys::Array, JsValue> {
            let (sealed, op) = self.0.seal(b32(reference)?, plaintext, &mut rand::rngs::OsRng).map_err(err)?;
            Ok([JsValue::from(js_sys::Uint8Array::from(&sealed[..])), bytes(op)].into_iter().collect())
        }
        /// RECONCILE to the list (`Group::reconcile`, the node's too): `cards` `[[did, member, leaf]…]`, `listed` the DIDs
        /// listed now, `ins`/`outs` `{ did: act }` (32 bytes each). `{ added, removed, ops, not }`.
        pub fn reconcile(&mut self, cards: js_sys::Array, listed: js_sys::Array, ins: js_sys::Object, outs: js_sys::Object) -> Result<JsValue, JsValue> {
            let (cards, listed) = (js_cards(&cards), js_listed(&listed));
            let mut seed = [0u8; 32];
            rand::RngCore::fill_bytes(&mut rand::rngs::OsRng, &mut seed);
            let r = self.0.reconcile(&cards, &|d| listed.iter().any(|l| l == d), &js_acts(&ins), &js_acts(&outs), seed);
            let strs = |v: &[String]| -> js_sys::Array { v.iter().map(|s| JsValue::from(s.as_str())).collect() };
            let out = js_sys::Object::new();
            js_sys::Reflect::set(&out, &"added".into(), &strs(&r.added))?;
            js_sys::Reflect::set(&out, &"removed".into(), &strs(&r.removed))?;
            js_sys::Reflect::set(&out, &"not".into(), &strs(&r.not))?;
            js_sys::Reflect::set(&out, &"out".into(), &JsValue::from(r.out))?;
            js_sys::Reflect::set(&out, &"ops".into(), &r.ops.iter().map(|o| JsValue::from(js_sys::Uint8Array::from(&o[..]))).collect::<js_sys::Array>())?;
            Ok(out.into())
        }
        /// THIS MEMBER PUT OUT (`Group::put_out`, the node's too): `cards`, `listed`, `outs` as `reconcile` takes them —
        /// it then writes no key operation (no key change to write with either).
        pub fn put_out(&self, cards: js_sys::Array, listed: js_sys::Array, outs: js_sys::Object) -> bool {
            let listed = js_listed(&listed);
            self.0.put_out(&js_cards(&cards), &|d| listed.iter().any(|l| l == d), &js_acts(&outs))
        }
        /// THE GENERATION TO WRITE WITH: `[number (decimal string), secret, operation or null]`.
        pub fn current(&mut self) -> Result<js_sys::Array, JsValue> {
            let (n, k, op) = self.0.current(&mut rand::rngs::OsRng).map_err(err)?;
            Ok([JsValue::from(n.to_string()), js_sys::Uint8Array::from(&k[..]).into(), bytes(op)].into_iter().collect())
        }
        /// THE GENERATION TO SEAL WITH (`Group::writable`): `[number (decimal string), secret]`, or null (not clean: the
        /// reconcile first).
        pub fn writable(&mut self, list: &BeeList) -> JsValue {
            match self.0.writable(&list.0) {
                Some((n, k)) => [JsValue::from(n.to_string()), js_sys::Uint8Array::from(&k[..]).into()].into_iter().collect::<js_sys::Array>().into(),
                None => JsValue::NULL,
            }
        }
        /// THE WRITING MARK as this tree judges it (`Group::mark`, the node's one rule): `{ write: [number, secret] }`,
        /// `{ clear: why }` or `{ leave: why }` — a tree that judges nothing leaves the mark as it is.
        pub fn mark(&mut self, list: &BeeList) -> Result<JsValue, JsValue> {
            let out = js_sys::Object::new();
            match self.0.mark(&list.0) {
                Mark::Write(n, k) => js_sys::Reflect::set(&out, &"write".into(), &[JsValue::from(n.to_string()), js_sys::Uint8Array::from(&k[..]).into()].into_iter().collect::<js_sys::Array>())?,
                Mark::Clear(why) => js_sys::Reflect::set(&out, &"clear".into(), &JsValue::from(why))?,
                Mark::Leave(why) => js_sys::Reflect::set(&out, &"leave".into(), &JsValue::from(why))?,
            };
            Ok(out.into())
        }
        /// EVERY GENERATION reached: `[[number (decimal string), secret]…]`.
        pub fn generations(&mut self) -> js_sys::Array {
            self.0.generations().into_iter().map(|(n, k)| -> JsValue { [JsValue::from(n.to_string()), js_sys::Uint8Array::from(&k[..]).into()].into_iter().collect::<js_sys::Array>().into() }).collect()
        }
        /// OPEN sealed bytes.
        pub fn open(&mut self, sealed: &[u8]) -> Result<js_sys::Uint8Array, JsValue> {
            Ok(js_sys::Uint8Array::from(&self.0.open(sealed).map_err(err)?[..]))
        }
    }
}

