//! # The IDENTITY delegate (ARCHITECTURE §4)
//!
//! One per node. It holds the MEMBERS on this node and signs records for them. Nothing else holds a key: a page
//! asks, and gets a signature back. The DID is the account (its owner's public key, derived from the recovery words);
//! a member is one node's key admitted to it, opened here by a PIN.
//!
//! - **One gate.** Every request comes from a web app the node names (`MessageOrigin::WebApp`); anything else, an
//!   unattested caller or another delegate, is refused before any request is read (the delegate entry). So everything
//!   below knows which APP asks.
//! - **Members, chosen by PIN** (a shared computer): each member is a key, the DID it belongs to, the app that made
//!   it (its HOME) and the account's data key. "Register with this node" / "log in with recovery words" (`Provision`)
//!   make one, with the PIN the person sets; no two members share a PIN. The same node and the same PIN (`Unlock`)
//!   open the same member. Several members on one node may belong to one DID or to different people's.
//! - **Wrong PINs:** five in a row, by anyone, lock PIN unlock on this node (a new member refused for a taken PIN
//!   counts too: it reveals that PIN opens a member). A good unlock clears the count. A locked node is opened by the
//!   account's WORDS (or its passphrase, which carries them): `Provision` of a new member of an account that has a
//!   member here, with that account's data key — which only the words give — clears the lock. (A member's own key
//!   again, from a handover, sets its PIN anew too.)
//! - **Sessions:** an unlock opens a session for that APP on this node, naming one member, kept here until the app
//!   logs out (a reload, another tab or another browser on the node is still logged in). One app's session is never
//!   another's. Who and Sign go through it. (No key file: a member's key never leaves.)
//! - **No recovery words here.** The words are the account's owner: a node that kept them would lose the account to
//!   anyone who copied its disk, and an owner cannot be rotated away. Shown once at registration, typed when needed.
//! - **The account's data key:** each member keeps its account's DATA key (derived from the words, the same on every
//!   node of the account), so any of the account's nodes signs the account's data. `Unlocked` names its public key.
//! - **The account's data is the account's, not a site's.** Its TABLES (notes, pins, labels, …) are tails under the
//!   data key, labelled `t/<table>`, and any site the person allows reads and writes them: another developer's front
//!   end over the same notes, or a second address for the same app. A site may WRITE a table only with a GRANT: the
//!   first time it asks (`Grant`), the node itself prompts the person ("Delegate says: allow … ?", naming the asking
//!   app from its own records, never from anything a site sent). A site cannot fake that answer. Grants are per member
//!   (so per person on a shared node), per site, per table; the home app (the site the member was made with, the
//!   person's own choice of app) is granted without a prompt, and lists and revokes them.
//! - **Sign:** the Register's one signed message (`Params::signed_message`, non-terminal). A tail signs the same
//!   message over its body hash, so one verb covers both. Rules, in order:
//!   0. an open session names the member;
//!   1. the params name ONE key, and it is the account's data key;
//!   2. the label is `t/<table>`, and the asking site holds this member's grant for that table;
//!   3. SEQ GUARD: never two different values at one seq, and never a seq below the last one signed for that record
//!      (an identical re-ask gets the same signature back);
//!   4. the guard is saved BEFORE the signature is returned (the node syncs a secret to disk before `set_secret`
//!      returns), so a crash can lose a signature nobody received, never sign twice.
//! - **Handover** (the next version of this delegate): a new build is a new delegate key, and a delegate's secrets
//!   stay with its key; freenet does not carry them over (freenet-agent-skills, "Delegate WASM Upgrade & Secret
//!   Migration"). So this build ANSWERS its successor: `Handover { pin }` returns the member that PIN opens, to that
//!   member's home app, counted as an unlock try. The successor's page asks here on a PIN its own delegate does not
//!   know, and provisions what comes back. Person by person, on their next login; the PIN still keeps people on one
//!   node apart. Forward-only: builds before this one cannot answer.
//!
//! The PIN is a check this delegate makes with a try limit, never a key: whoever can read the node's secret store
//! can read the keys beside it anyway.
//!
//! [`serve`] is the whole request over a [`Host`] (just the secret store), so every rule is tested natively with a
//! map. `delegate` (the entry the node calls) is the gate, then `serve` over the real context.

use craftec_register_contract::wire::{Authority, Params, HASH_LEN, KEY_LEN};
use ed25519_dalek::{Signer, SigningKey};
use serde::{Deserialize, Serialize};



/// What every TOKEN CHAIN ENTRY's signed message begins with (the token's `ENTRY_DOMAIN`): a member's key signs other
/// things too, and `TokenSign` signs only messages that begin with this.
pub const TOKEN_ENTRY_DOMAIN: &[u8] = b"craftworks token entry 2026-10-10\0";
/// What every VOUCH's signed message begins with (docs/REPUTATION.md: a vouch is signed by the voucher's device, so
/// anyone can relay it into the epoch's vouch registry).
pub const VOUCH_DOMAIN: &[u8] = b"craftworks vouch 2026-10-10\0";
/// What every STANDING RECORD's signed message begins with (TOKEN §7a: a keeper node's holdings, its answers to the
/// beacon's challenges, its binding and its attestations of peers — signed by the node's member key, which the account
/// credentialed: what keeper issuance is paid on).
pub const STANDING_DOMAIN: &[u8] = b"craftworks standing 2026-10-10\0";
/// What every STAKE CLAIM's signed message begins with (TOKEN §7a: "I stake this much of the pool in this epoch, my
/// witness key this one" — a claim cannot equivocate: one per staker per epoch, settled by the registry's merge).
pub const CLAIM_DOMAIN: &[u8] = b"craftworks stake claim 2026-10-11\0";
/// What every WITNESS SIGNATURE's message begins with (a chain entry's, or an epoch statement's root). NOT one of
/// [`SIGN_DOMAINS`]: signing two entries at one place is the equivocation that burns the witness's stake, so only
/// `WitnessSign` signs it — after recording the place durably, never a second entry there.
pub const WITNESS_DOMAIN: &[u8] = b"craftworks witness 2026-10-11\0";
/// The domains `TokenSign` signs under — and nothing else (a member's key signs its tables too).
pub const SIGN_DOMAINS: &[&[u8]] = &[TOKEN_ENTRY_DOMAIN, VOUCH_DOMAIN, STANDING_DOMAIN, CLAIM_DOMAIN];

/// A STAKE CLAIM's message (the one form: the token's `StakeClaim` signs this).
pub fn claim_message(definition: &[u8; 32], owner: &[u8; 32], amount: u128, epoch: u64, key: &[u8; 32]) -> Vec<u8> {
    [CLAIM_DOMAIN, definition, owner, &amount.to_le_bytes(), &epoch.to_le_bytes(), key].concat()
}
/// A WITNESS SIGNATURE's message: the entry `entry` (its hash, or a statement's root) at place (`chain`, `seq`), signed
/// at beacon height `at` (TOKEN §7a: WHEN it was signed is part of what is signed — a claims epoch's valid stake counts
/// only what was accepted before the epoch's registry froze) — the one form: the token's `WitnessSig` signs this.
pub fn witness_message(chain: &[u8; 32], seq: u64, entry: &[u8; 32], at: u64) -> Vec<u8> {
    [WITNESS_DOMAIN, chain, &seq.to_le_bytes(), entry, &at.to_le_bytes()].concat()
}
/// Where a member's WITNESSED places are kept (`WitnessSign`'s guard): `<prefix><member key><chain><seq>` → the entry.
const WITNESSED: &[u8] = b"identity/witnessed/";
/// Where a member's WITNESS MANDATE is kept.
const WITNESS_MANDATE: &[u8] = b"identity/witness-mandate/";

/// THE WITNESS GUARD (page and upkeep alike): member `member` may sign `entry` at (`chain`, `seq`) — never another
/// entry at a place it signed; the place saved BEFORE any signature is made.
fn witnessed<H: Host>(h: &mut H, member: &[u8], chain: &[u8; 32], seq: u64, entry: &[u8; 32]) -> Result<(), Why> {
    let place = [WITNESSED, member, &chain[..], &seq.to_le_bytes()].concat();
    match h.get_secret(&place) {
        Some(had) if had != entry => Err(Why::Equivocation),
        Some(_) => Ok(()),
        None if h.set_secret(&place, entry) && index_witnessed(h, member, chain, seq) => Ok(()),
        None => Err(Why::NotSaved),
    }
}
/// The places a member signed, newest last (the newest `WITNESSED_KEPT`: older ones are past any entry a witness
/// still signs) — what a member's next build is handed (`HandoverWitnessed`), so the two never sign one place twice.
const WITNESSED_INDEX: &[u8] = b"identity/witnessed-index/";
const WITNESSED_KEPT: usize = 4096;
fn witnessed_places<H: Host>(h: &H, member: &[u8]) -> Vec<([u8; 32], u64)> {
    h.get_secret(&[WITNESSED_INDEX, member].concat()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
fn index_witnessed<H: Host>(h: &mut H, member: &[u8], chain: &[u8; 32], seq: u64) -> bool {
    let mut all = witnessed_places(h, member);
    all.push((*chain, seq));
    if all.len() > WITNESSED_KEPT {
        all.drain(..all.len() - WITNESSED_KEPT);
    }
    h.set_secret(&[WITNESSED_INDEX, member].concat(), &bincode::serialize(&all).expect("places encode"))
}

/// UPKEEP WITNESSES with no page open: member `member`'s key signs `entry` at (`chain`, `seq`) through the SAME guard
/// as `WitnessSign` (neither ever signs an entry the other signed differently there), at beacon height `at`.
pub fn upkeep_witness_sign<H: Host>(h: &mut H, m: &[u8; KEY_LEN], chain: &[u8; 32], seq: u64, entry: &[u8; 32], at: u64) -> Result<[u8; 64], Why> {
    let key = member(h, m).ok_or(Why::NoSession)?.key();
    witnessed(h, &m[..], chain, seq, entry)?;
    Ok(key.sign(&witness_message(chain, seq, entry, at)).to_bytes())
}

/// Where a member's KEEPER MANDATE is kept.
const KEEPER_MANDATE: &[u8] = b"identity/keeper-mandate/";

/// A MANDATE handed over by the session's HOME site (`bytes` under `prefix` + its member key), its member listed for
/// upkeep and ticked (its page is here now).
fn keep_mandate<H: Host>(h: &mut H, app: [u8; 32], prefix: &[u8], bytes: &[u8]) -> Result<(), Why> {
    let a = session(h, &app).ok_or(Why::NoSession)?;
    if a.home != app {
        return Err(Why::NotHome);
    }
    let m = a.public();
    (h.set_secret(&[prefix, &m[..]].concat(), bytes) && upkeep_enlist(h, &m) && upkeep_set_tick(h, &m)).then_some(()).ok_or(Why::NotSaved)
}

/// A member's KEEPER MANDATE (`None`: no page handed one over).
pub fn upkeep_keeper_mandate<H: Host>(h: &H, member: &[u8; KEY_LEN]) -> Option<KeeperMandate> {
    bincode::deserialize(&h.get_secret(&[KEEPER_MANDATE, &member[..]].concat())?).ok()
}
/// The keeper round moved the mandate on (an epoch it opened with no page open).
pub fn upkeep_set_keeper_mandate<H: Host>(h: &mut H, member: &[u8; KEY_LEN], m: &KeeperMandate) -> bool {
    h.set_secret(&[KEEPER_MANDATE, &member[..]].concat(), &bincode::serialize(m).expect("a mandate encodes"))
}
/// UPKEEP CLAIMS with no page open: member `m`'s key signs a token entry or a stake claim — the domains `TokenSign`
/// signs for the page (`SIGN_DOMAINS`), nothing else; through the same place window.
pub fn upkeep_token_sign<H: Host>(h: &mut H, m: &[u8; KEY_LEN], message: &[u8]) -> Result<[u8; 64], Why> {
    if !SIGN_DOMAINS.iter().any(|d| message.starts_with(d)) {
        return Err(Why::NotAnEntry);
    }
    let key = member(h, m).ok_or(Why::NoSession)?.key();
    token_place(h, m, message)?;
    Ok(key.sign(message).to_bytes())
}
/// THE PLACE WINDOW (audit 10-11): two token entries the owner signs at one chain place (its seq and the hash before
/// it) are an equivocation that freezes the chain. Two tabs — or a page and its delegate — racing one account's chain
/// would build exactly that. A token entry's place is kept with the wake-up it was signed at; ANOTHER entry there is
/// refused for `PLACE_WINDOW` wake-ups (the racer reads the chain again and builds the next one). After it, an entry
/// that never went out does not wedge the wallet.
const TOKEN_PLACE: &[u8] = b"identity/token-place/";
const PLACE_WINDOW: u64 = 2;
fn token_place<H: Host>(h: &mut H, m: &[u8], message: &[u8]) -> Result<(), Why> {
    let Some(content) = message.strip_prefix(TOKEN_ENTRY_DOMAIN) else { return Ok(()) };
    let Some(place) = content.get(..8 + 32) else { return Err(Why::NotAnEntry) };
    let key = [TOKEN_PLACE, m, place].concat();
    let hash = *blake3::hash(message).as_bytes();
    let now = u64_of(h.get_secret(UPKEEP_WAKEUPS)).unwrap_or(0);
    if let Some(held) = h.get_secret(&key).filter(|b| b.len() == 40) {
        let at = u64::from_le_bytes(held[32..40].try_into().expect("8 bytes"));
        if held[..32] != hash && now.saturating_sub(at) < PLACE_WINDOW {
            return Err(Why::PlaceBusy);
        }
    }
    h.set_secret(&key, &[&hash[..], &now.to_le_bytes()].concat()).then_some(()).ok_or(Why::NotSaved)
}
/// UPKEEP KEEPS with no page open: member `member`'s key signs a STANDING record message (its binding, holdings or an
/// answer) — that domain only, as `TokenSign` would for the page.
pub fn upkeep_standing_sign<H: Host>(h: &mut H, m: &[u8; KEY_LEN], message: &[u8]) -> Result<[u8; 64], Why> {
    if !message.starts_with(STANDING_DOMAIN) {
        return Err(Why::NotAnEntry);
    }
    Ok(member(h, m).ok_or(Why::NoSession)?.key().sign(message).to_bytes())
}

/// A member's WITNESS MANDATE (`None`: no page handed one over).
/// Handed over by the member's home page (`Request::WitnessMandate`), which also lists them for upkeep and ticks.
pub fn upkeep_witness_mandate<H: Host>(h: &H, member: &[u8; KEY_LEN]) -> Option<WitnessMandate> {
    bincode::deserialize(&h.get_secret(&[WITNESS_MANDATE, &member[..]].concat())?).ok()
}

/// Every identity message starts with this, so a page tells an identity answer from any other delegate's.
pub const MAGIC: &[u8; 4] = b"ID01";

/// What a page asks. `id` is the page's own, returned with the answer. The session is the asking app's (the node
/// names the app), so no request carries one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum Request {
    /// A new member: a 32-byte ed25519 seed the page minted, the DID (the owner's public key) it belongs to, a PIN no
    /// other member on this node has, and the account's data key seed (32 bytes, or empty). A member's own key again
    /// (a key file, or a handover) sets its PIN anew. Opens a session on it.
    Provision { seed: [u8; 32], did: [u8; 32], pin: String, data: Vec<u8> },
    /// Open a session on the member this PIN belongs to.
    Unlock { pin: String },
    /// Close this app's session.
    Lock,
    /// The session's member.
    Who,
    /// Sign `params.signed_message(false, seq, value_hash)` with the session's member, the account's data key, or the
    /// key of an epoch's log of `space` (`None`: the account).
    /// `table`: the table's NAME, for a tail whose label is blinded (`blind_name`): checked against the label, and the
    /// grant is the name's.
    Sign { params: Vec<u8>, seq: u64, value_hash: [u8; HASH_LEN], space: Option<[u8; 32]>, table: Option<String> },
    /// For the next version of this delegate: the member this PIN opens, to its home app. Counted as an unlock try.
    Handover { pin: String },
    /// Leave to write these tables of the session member's account: ONE prompt for all the ones not yet held (an app
    /// asks for every table it uses at once). Answered at once if all are held; otherwise the node prompts the person,
    /// and the answer comes when they choose (or after the node's timeout, as a denial).
    Grant { tables: Vec<String> },
    /// The grants the session member gave: all of them to its home app, or the asking site's own.
    Grants,
    /// Withdraw one: the home app withdraws any, a site its own.
    Revoke { app: [u8; 32], table: String },
    /// The KEY that seals table `table` of the session member's account (generation `gen`): given only to a site the
    /// person allowed that table (its home app always), because with it a site READS the table. Derived here from the
    /// account's data key, which never leaves.
    TableKey { table: String, gen: u8 },
    /// KEEP this member's MLS state of a SPACE's group (`None`: the account's; run by the page) and the secret of its
    /// current epoch. The home site only: whoever holds the state can act in the group.
    MlsSave { space: Option<[u8; 32]>, state: Vec<u8>, epoch: u64, secret: [u8; 32] },
    /// The member's MLS state of a space's group, to the home site only.
    MlsLoad { space: Option<[u8; 32]> },
    /// The key of table `table` in MLS epoch `epoch` (`None`: the newest this member holds) of a space's group: from
    /// that epoch's secret, kept here; the account's to a site allowed that table, another space's to the home site.
    TableKeyAt { table: String, epoch: Option<u64>, space: Option<[u8; 32]> },
    /// KEEP an earlier epoch's secret of a space's group (recovered from escrow, or walked): the home site only.
    EpochKeep { space: Option<[u8; 32]>, epoch: u64, secret: [u8; 32] },
    /// FORGET the session's member: its key, PIN, grants, MLS state and every epoch's secret — for a node REMOVED
    /// from the account (its group told it so), so what it held can no longer be taken from it. The home site only.
    /// The account is untouched: its recovery words make this node a new member again.
    Forget,
    /// With `Handover`, to the next build: the member's KEYS on the right PIN — its MLS state and every epoch's
    /// secret it holds — so an update never costs a member its place in the account's group, or what it could read.
    /// Its home only.
    HandoverKeys { pin: String },
    /// The public half of the account's INBOX key (for its card): what is sealed to it only the account's nodes open.
    InboxKey,
    /// OPEN items sealed to the account's inbox key: each opened, or `None` (not sealed to it). The home site only: the
    /// inbox is the person's, not a site's.
    InboxOpen { items: Vec<Vec<u8>> },
    /// With `HandoverKeys`, to the next build: the member's SPACES on the right PIN — each space's group state and every
    /// epoch's secret it holds — so an update never costs a member a server or a conversation. Its home only.
    HandoverSpaces { pin: String },
    /// The DID's MEMBER for spaces (the same on every device): its MLS signing key's seed and public key, its
    /// credential (signed by the data key), and its feed key. The home site only.
    SpaceMember,
    /// UPKEEP with no page open (the node wakes this delegate: its manifest's `upkeep`): the contract the session
    /// account's INBOX is (a bag's instance id, the page computes it) — watched and read at each wake-up; with the
    /// page's RANDOMNESS (stirred into upkeep's pool) and TIME in seconds (upkeep's clock). Home only.
    UpkeepWatch { inbox: [u8; 32], seed: [u8; 32], now: u64 },
    /// What upkeep did: the wake-ups run, and the inbox as last read (its state's length; `None`: not read yet).
    UpkeepStatus,
    /// The contracts upkeep writes (their CODE: a PUT needs it) — the bag (inboxes, invite requests) and the tail
    /// (epoch logs) — and the key log's code HASH (it only reads those). Home only; once per build.
    /// The contracts upkeep writes and reads: the Bag's and Tail's code, the key log's hash — and for RE-KEYS (no page
    /// open) the Sealed and Piece codes and the Block code's hash.
    UpkeepCodes { bag: Vec<u8>, tail: Vec<u8>, idlog: [u8; 32], sealed: Vec<u8>, piece: Vec<u8>, block: [u8; 32], devices: [u8; 32] },
    /// The MANDATE: every space this person is in, named, with its MLS group as the page holds it — what the node's
    /// follower takes the unlisted out of while no page runs (FOUNDATION "Members and keys"). A space's mandate older
    /// than the group upkeep itself moved is not taken (answered in `stale`): the page loads upkeep's newer group first.
    /// Home only. `spent`: RETIRED (key packages are no longer used: nobody adds anyone) — always empty, kept in the WIRE
    /// FORMAT because an earlier build is retired by an empty mandate it must still decode (`frames_retire_upkeep_from`).
    UpkeepMandate { me: String, spaces: Vec<Mandate>, spent: Vec<[u8; 16]> },
    /// The groups the page has loaded (`groups`: their spaces): no longer reported as moved. (Its DECISIONS are kept —
    /// the newest 128 — and the page records each once: its journal says which it has.)
    UpkeepAck { groups: Vec<[u8; 32]> },
    /// The secrets this member holds of a space's EARLIER epochs (below `below`): handed to a member let in later (a
    /// welcome, or their ask), so they read the space's whole history without walking its logs. The home site only.
    EpochSecrets { space: [u8; 32], below: u64 },
    /// Sign a TOKEN CHAIN ENTRY or a VOUCH (TOKEN §7c, REPUTATION.md: this node is the account's device) with the
    /// session's member key: only a message under one of [`SIGN_DOMAINS`], and only for the home site (another site
    /// never spends the person's money or vouches in their name).
    TokenSign { message: Vec<u8> },
    /// WITNESS with the session's member key (TOKEN §7a: a witness seated by lot): sign [`witness_message`] for the
    /// entry `entry` at place (`chain`, `seq`), at the beacon height `at` the page reads now — only for the home site, and never a DIFFERENT entry at a place this
    /// member signed already (the same one again: the same signature). The place is saved BEFORE the signature is
    /// returned, so a crash can lose a signature nobody received, never sign twice.
    WitnessSign { chain: [u8; 32], seq: u64, entry: [u8; 32], at: u64 },
    /// WITNESS WITH NO PAGE OPEN (TOKEN §7a): what the delegate's witness round needs, handed over by the home site —
    /// the codes' hashes (token, key log, bag, beacon), the beacon, the stake pool. Kept per member; the round then
    /// witnesses what this member's stake is drawn for on every wake-up.
    WitnessMandate { mandate: WitnessMandate },
    /// KEEP WITH NO PAGE OPEN (TOKEN §7a): what the delegate's keeper round needs, handed over by the home site once it
    /// opened a standing epoch — the codes' hashes (standing, beacon), the beacon, the epoch and what this node hosts.
    /// Kept per member; the round then answers the beacon's challenges on every wake-up the page is away.
    KeeperMandate { mandate: KeeperMandate },
    /// The PLACES this member signed as a witness (an earlier build asked by the next, after its upkeep is retired):
    /// carried over so the two builds — one key — never sign one place twice (audit 10-11: the old build kept its own
    /// guard and, woken with a stale mandate, could sign another entry where the new one had: a burn).
    HandoverWitnessed { pin: String },
    /// Places signed by this member's earlier build, kept in this one's guard (home site only; a place held stays —
    /// keeping one only ever restricts signing).
    WitnessedKeep { places: Vec<([u8; 32], u64, [u8; 32])> },
    // (NEW VARIANTS GO LAST: a request's bincode index is its place — an earlier build decodes by it.)
    /// THE FOLLOWER NOW: the node runs its round at once (`upkeep_take_now`, taken by the delegate after it answers) —
    /// a page saw a request or a key; the node's wake-up would come within a minute anyway. Home only. `now`: the page's
    /// time (seconds) — the delegate has no clock of its own: an MLS key made "now" by another device is checked against
    /// it (10-16 on fx: a clock left at login time refused every fresh key, "not valid yet").
    FollowNow { now: u64 },
    /// THIS DEVICE's MEMBER in the account's BeeKEM tree (K8.6): its seed — kept here; `fresh`, bytes the page drew, kept
    /// as it the first time (a device with an account MLS state keeps its signer's: its credential names that key).
    DeviceMember { fresh: [u8; 32] },
    /// THIS DEVICE's MEMBER SEED carried from the EARLIER build it moved from (its `DeviceMember`, asked there at the
    /// handover): kept as this device's — the seed its credential names — unless another is kept here already (10-27: an
    /// account registered on v450 held a fresh seed only that build's delegate kept; the next build minted another, the
    /// credential named neither, and the device was never placed again). Answered `DeviceMember` with the seed kept.
    DeviceSeedKeep { seed: [u8; 32] },
    /// The account's NAMES seed, to the next build on the right PIN (K8.7: after a rotation it is not the data seed —
    /// `Handover`'s answer, fixed since before, carries the data seed alone). Its home only.
    HandoverNames { pin: String },
    /// THE ACCOUNT's NEW DATA SEED (K8.7: a removal rotated it — the remover's, or read from the account's channel by a
    /// device that stays): kept as this member's data seed; its names seed stays (the old data seed, where it had none
    /// apart); the seeds it replaces kept (`DATA_OLD`) to open what was sealed to them. Answered `Unlocked`. Home only.
    DataKeep { data: [u8; 32] },
    /// The data seeds an EARLIER build kept as replaced (`HandedNames`'s `old`), kept here too: what was sealed to them
    /// still opens after an update. Home only.
    DataOldKeep { old: Vec<[u8; 32]> },
    /// A ROTATION BEGUN here (K8.7): the new data seed and the key log seq that names it, kept BEFORE the key log is put
    /// — a page that stops midway finishes it on its next load (`DataPendingRead`); `DataKeep` clears it. Home only.
    DataPending { data: [u8; 32], seq: u32 },
    /// The rotation begun here and not finished, if any.
    DataPendingRead,
    /// A GENERATION KEPT FOR READING ONLY (FOUNDATION "WHO RECEIVES IS DECIDED BY THE ONE WHO SEALS"): its secret kept,
    /// the WRITING mark untouched — a generation reached while the tree placed one the list puts out is never written
    /// with. Answered `MlsSaved`. Home only.
    EpochHold { space: Option<[u8; 32]>, epoch: u64, secret: [u8; 32] },
    /// THE GENERATION TO WRITE WITH — the NODE's to set (G2c phase 3a, FOUNDATION "ONE PICTURE, ONE DECIDER": its
    /// rounds' `decide::keep_generations`, through `write_epoch`). Asked by a page it is REFUSED (`Why::NodeOnly`), the
    /// mark untouched: a page asks `Decide { why: write }` and seals with what the identity then holds. (Kept for its
    /// index: every later variant's place.)
    EpochWrite { space: Option<[u8; 32]>, epoch: Option<u64> },
    /// THE NODE's DEBUG TRACE (`upkeep_trace`): its last lines. Answered `Trace`. (Appended LAST: indices kept.)
    UpkeepTrace,
    /// THE ACCOUNTS this build holds (their DIDs) — no PIN: what a login lists to choose from, so a PIN goes only to
    /// the build holding the account chosen (10-30, measured on fy: one login asked ~30 earlier builds with its PIN,
    /// each holding another account counting a wrong try, most locked). Answered `Accounts`. (Appended LAST.)
    Accounts,
    /// AN EARLIER BUILD's ACCOUNTS, kept here before a page UNREGISTERS it (`prior`: its `<key>:<code hash>`; replaced
    /// for that build): the login still lists them, and the build is registered again when one is chosen (10-31).
    /// Answered `Parked`. (Appended LAST.)
    /// (`dids` None: it CANNOT SAY whom it holds — a build from before `Accounts`: a PIN may still go to it, FOUNDATION B1.)
    Park { prior: String, dids: Option<Vec<[u8; 32]>> },
    /// The earlier builds' accounts kept (`Park`), each with its build. Answered `Parked`. (Appended LAST.)
    ParkedAccounts,
    /// AN EARLIER BUILD IN USE by a login on this node (`prior`): the sweep leaves it registered for `IN_USE_WAKEUPS`
    /// wake-ups (FOUNDATION B3). Answered `InUse`. (Appended LAST.)
    Using { prior: String },
    /// The earlier builds in use now (`Using`). Answered `InUse`. (Appended LAST.)
    InUseBuilds,
    /// THE ACCOUNT's PRE-TREE EPOCHS this member keeps (its own group's, not a space's): every MLS epoch below `below`
    /// with its secret — what the `m/` copies of the tree's generations are sealed and opened with (K8.6 6c: the
    /// account's last MLS epoch from what is KEPT, no MLS code). Home only. Answered `EpochSecrets`. (Appended LAST.)
    AccountEpochSecrets { below: u64 },
    /// THIS DEVICE's OWN CREDENTIAL (K8.6: its node key and its member, signed with the account's words) kept here — its
    /// `did` the session's, its node this member's key, its signature holding; else `Refused(NotThisKey)`. What a page
    /// that finds its account's card unmarked, or not listing it, lists it again by (the card's `devices` mark, through
    /// `directory.devicesPut`) — the device KNOWS it holds a credential, so its devices contract is never read "in case"
    /// (11-06). Replaced by a newer one (a rotation credentials it again). Home only. Answered `DeviceCred`. (Appended LAST.)
    DeviceCredKeep { cred: Vec<u8> },
    /// This device's credential kept here (`DeviceCredKeep`), if any. Home only. Answered `DeviceCred`. (Appended LAST.)
    DeviceCred,
    /// THE PAGE ASKS THE NETWORK (12-25, `delegate::first`): what this page got for its delegate, each only THERE (some
    /// bytes, not taken: the node's own copy is read — FOUNDATION §3 ONE READ PATH) or NOT THERE (none); answered
    /// `FirstReads`. Asked every few seconds by an open page: what says that one reads for the delegate. Home only.
    /// (Appended LAST.)
    FirstReads { said: Vec<([u8; 32], Option<Vec<u8>>)> },
    /// THE NODE DECIDES, IN THIS REQUEST (G2c, FOUNDATION "ONE PICTURE, ONE DECIDER"): the round of `space` (`None`:
    /// the account's tree) run at once by the delegate after it answers (`upkeep_take_decide`) — its picture, its
    /// decisions, from the inputs it holds and the reads the page answers (`wanted`) — so a node with no wake-ups still
    /// decides while a page is open. `stir`: the page's randomness, stirred into upkeep's pool (a key change never waits
    /// on one). `why`: `DECIDE_LOOK` (entering, a change seen, showing), `DECIDE_WRITE` (this device is about to write: a
    /// key change alone — concurrent heads — is THIS node's to make, members.js `generationToWrite`'s rule). Answered
    /// `Decided` — the state as of the last round. Home only. (Appended LAST.)
    Decide { space: Option<[u8; 32]>, stir: [u8; 32], why: u8 },
    /// A WORDS LOGIN's ACCOUNT ESCROWS OPENED BY THE IDENTITY (G2c 3d — keys.js `enroll` opened each `g/<n>` itself and
    /// held it with a page `EpochHold`): `enc`, the words' encryption seed (index 0: what `account::escrow_open` opens
    /// with — the page holds the words, the identity's crate cannot derive it), `escrows` the channel's `g/<n>` rows as
    /// read; each opening to a secret is HELD for reading (`hold_epoch`: a generation of the account's tree, numbered from
    /// `FIRST_GENERATION`) — the writing mark untouched. Answered `EscrowsHeld`. Home only. (Appended LAST.)
    AccountEscrowsOpen { enc: [u8; 32], escrows: Vec<(u64, Vec<u8>)> },
    /// THE ACCOUNT's CHANNEL AS IT GOES TO ITS NEW ADDRESS (K8.7, a removal's rotation — G2c 3d: members.js
    /// `cleanChannel` judged it on the page from its own tree): `rows` as read from the old address; answered by the
    /// DELEGATE (`account_round::clean_channel` — it holds the groups' leaf check and the generations): only what the
    /// remover vouches for, each generation's escrow made again to the key log's (`log`) encryption key, and the new
    /// seed `seed` sealed for the devices that stay (`k/<seq>/<n>`, the node's mark) — refused while the node's tree still
    /// places a device the list put out. `stir`: the page's randomness. Answered `ChannelCleaned`. Home only. (Appended
    /// LAST.)
    AccountChannelClean { rows: Vec<(String, String)>, seq: u32, seed: [u8; 32], log: Vec<u8>, stir: [u8; 32] },
    /// THE PAGE CARRIES ITS NODE's WRITES (interim — FOUNDATION §3 "A SOLE HOLDER's WRITES ARE CARRIED BY ITS PAGE"):
    /// `done`, the contracts this page PUT for its node since it last asked (each acknowledged by its node) — kept for the
    /// delegate (`upkeep_take_carried`), which lets go what waited on them (a burn of the old pieces). Answered `Carry`
    /// with what it still asks the page to PUT. Home only. (Appended LAST.)
    Carried { done: Vec<[u8; 32]> },
    /// A PIN ASK FOR THE ACCOUNT THE PERSON PICKED (`did`; owner 12-24: "why different account can't use the same PIN?"):
    /// `ask` with `pin`, opening a member of THAT account alone. A PIN is one account's: two accounts here may have the
    /// same one, and a PIN that opens another account is a wrong PIN like any — counted against the account picked,
    /// nothing said of the other. Answered as the ask itself (`Unlock`, `Handover`…: the forms an earlier build reads,
    /// which name no account). (Appended LAST.)
    ForAccount { did: [u8; 32], ask: PinAsk, pin: String },
    /// THE ACCOUNT's MEMBER HERE, HANDED ON ITS WORDS (12-24: a PIN set anew cancels the old one in the earlier builds'
    /// data too): `data`, the account's seeds as `Provision` takes them (its words give them) — `Handed`, as
    /// `Handover` answers a PIN; else `Refused(NotTheAccount)`. Home only. (Appended LAST.)
    MemberByWords { did: [u8; 32], data: Vec<u8> },
    /// KEEP THESE ON THIS NODE (`keep.js`; 12-24): `ids`, the content-addressed contracts of one thing this person keeps
    /// (`name`: a table, a file, the app itself), the whole list each time — none: kept no longer. The delegate reads each
    /// once a day with no page open (`delegate::kept`): freenet lets go first what was read least (since 0.2.175 at most
    /// 8,192 contracts nobody subscribes to are kept), and again after its node starts: the list `app`'s first two — the
    /// sites, followed too — then `catalogs` (followed too), `heads` and the first of each `t/…` (a table's head), the rest of `t/…`, the others, the
    /// rest of `app`. Answered `Kept`. Home only. (Appended LAST.)
    Keep { name: String, ids: Vec<[u8; 32]> },
}

/// What a PIN is given for (`Request::ForAccount`), each as the request of its name.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum PinAsk {
    Unlock,
    Handover,
    HandoverKeys,
    HandoverSpaces,
    HandoverNames,
    HandoverWitnessed,
}

impl PinAsk {
    /// The request of this name, naming no account: what an earlier build reads.
    pub fn unnamed(self, pin: String) -> Request {
        match self {
            PinAsk::Unlock => Request::Unlock { pin },
            PinAsk::Handover => Request::Handover { pin },
            PinAsk::HandoverKeys => Request::HandoverKeys { pin },
            PinAsk::HandoverSpaces => Request::HandoverSpaces { pin },
            PinAsk::HandoverNames => Request::HandoverNames { pin },
            PinAsk::HandoverWitnessed => Request::HandoverWitnessed { pin },
        }
    }
}

/// `Request::Decide`'s `why`: entering, a change seen, showing.
pub const DECIDE_LOOK: u8 = 0;
/// `Request::Decide`'s `why`: this device is about to WRITE (its node resolves concurrent heads now).
pub const DECIDE_WRITE: u8 = 1;
/// `Request::Decide`'s `why` (the ACCOUNT's tree only): a key change of THIS DEVICE's own leaf, made by its node's round
/// from a whole, settled picture (G2c 3d — the page's `account().rotate()` made one in its own tree; a probe drives a
/// long-lived tree with it).
pub const DECIDE_ROTATE: u8 = 2;
/// `Request::Decide`'s `why` (a SPACE): its page is about to UPLOAD and the space's `files` hold no salt — its node writes
/// the FIRST SALT (`rules::rekey::first_salt`, G2c 4a: before, the page drew one at random), its round reading `files`.
pub const DECIDE_SALT: u8 = 3;
/// `Decided`'s `why` for a space the node is NOT HANDED (its mandate does not name it): no round runs for it — the page
/// hands the mandate (`upkeep.js`, `craftworks:mandate`). (Its prefix is what the page reads.)
pub const DECIDE_UNMANDATED: &str = "unmandated: this node's mandate does not name the space yet";

/// What the delegate's WITNESS round needs (handed over by a page: `Request::WitnessMandate`): the codes' hashes
/// (token, key log, bag, beacon), the beacon's and the $CRAFT pool's ids — and, for the EPOCH STATEMENT it builds and
/// signs as the page does (`rules::statement::build`), the standing contract's code hash (keepers' records) and the
/// Block contract's (the previous statement's lines, read from its tree's blocks).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WitnessMandate {
    pub token: [u8; 32],
    pub idlog: [u8; 32],
    pub bag: [u8; 32],
    pub beacon_code: [u8; 32],
    pub beacon: [u8; 32],
    pub pool: [u8; 32],
    pub standing: [u8; 32],
    pub block: [u8; 32],
}

/// What the delegate's KEEPER round needs (handed over by a page: `Request::KeeperMandate`): where the node's standing
/// record is (the standing contract's code hash, the beacon's code hash and id), the standing epoch the page opened and
/// the pieces it committed (`hosted`: id, size) — the round opens the epochs after it on the same.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct KeeperMandate {
    pub standing: [u8; 32],
    pub beacon_code: [u8; 32],
    pub beacon: [u8; 32],
    pub epoch: u64,
    pub hosted: Vec<([u8; 32], u64)>,
    /// THE ACCOUNT on this node (audit 10-11: listing and claiming were the open page's only — a node whose page was
    /// closed for an epoch earned nothing though its delegate answered): its DID, this device's credential and key seq,
    /// the codes' hashes (token, key log, bag) — what its listing in the keepers registry and its stake claim need —
    /// and whether this node holds the account's witness SEAT (only that node claims).
    pub did: [u8; 32],
    pub credential: Vec<u8>,
    pub key_seq: u32,
    pub token: [u8; 32],
    pub idlog: [u8; 32],
    pub bag: [u8; 32],
    pub seat: bool,
}

/// A space as the node follows it: what NAMES the space and its group — never a page-computed copy of its member list
/// (who is in, the codes, the bans, who may let in: the node reads them from the space's acts itself).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Mandate {
    pub space: [u8; 32],
    pub name: String,
    pub kind: String,
    /// Its governance, as the welcome names it: the owner's DID and the nonce.
    pub owner: String,
    pub nonce: Option<String>,
    /// The table its epoch logs are named by (the space's channel).
    pub channel: String,
    /// The group: its epoch and its MLS state — or `MANDATE_KNOWN`.
    pub epoch: u64,
    pub state: Vec<u8>,
    /// Its GROUP KEY when the space is a group of another (`space.group`: `audience:<space>/<who>`, `item:<space>/<id>`
    /// a share; `circle:<which>` a circle) — what a node keeps its list by (`acts`, G2c 4a). None: a space of its own.
    #[serde(default)]
    pub group: Option<String>,
}
/// A space this account KNOWS OF (a row its list held, taken out) and does not list: its node only JUDGES it from a whole
/// picture — `listed` or `not-listed` — and decides nothing else there (the page puts it back on `listed`).
pub const MANDATE_KNOWN: &[u8] = b"known";

/// What the identity answers.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum Answer {
    /// The session is open on this member: its key, its DID (the owner's public key), and the public key of the
    /// account's data key when this node holds it.
    Unlocked { public: [u8; KEY_LEN], did: [u8; 32], data: Option<[u8; KEY_LEN]> },
    /// The account has no member with this PIN here (whether another account has is never said).
    WrongPin { tries_left: u8 },
    /// Too many wrong PINs for this account: only its words (a new member with its data key) open it here again.
    Locked,
    /// The session is closed.
    LoggedOut,
    /// The 64-byte ed25519 signature.
    Signed { sig: Vec<u8> },
    /// A member, handed to the next version of this delegate.
    Handed { seed: [u8; 32], did: [u8; 32], data: Option<[u8; 32]> },
    Granted { tables: Vec<String> },
    Grants { list: Vec<([u8; 32], String)> },
    Revoked,
    Refused(Why),
    TableKey { key: [u8; 32] },
    MlsSaved,
    MlsState { state: Option<Vec<u8>> },
    TableKeyAt { epoch: u64, key: [u8; 32] },
    /// A member's keys, handed to the next build.
    HandedKeys { mls: Option<Vec<u8>>, epochs: Vec<(u64, [u8; 32])> },
    InboxKey { public: [u8; 32] },
    Opened { items: Vec<Option<Vec<u8>>> },
    /// A member's spaces, handed to the next build: `(space id, its group state, its epochs' secrets)`.
    HandedSpaces { spaces: Vec<([u8; 32], Option<Vec<u8>>, Vec<(u64, [u8; 32])>)> },
    SpaceMember { seed: [u8; 32], public: [u8; 32], credential: Vec<u8> },
    /// Upkeep so far: wake-ups run, the watched inbox (if set) and its state's length when last read.
    Upkeep {
        wakeups: u64,
        inbox: Option<[u8; 32]>,
        inbox_len: Option<u64>,
        now: Option<u64>,
        /// The codes' hash upkeep holds (`upkeep_codes_hash`), if any.
        codes: Option<[u8; 32]>,
        /// Each space whose group it moved, not yet loaded by a page: `(space, epoch, state)`.
        groups: Vec<([u8; 32], u64, Vec<u8>)>,
        /// Spaces of the last mandate not taken (upkeep's group is newer); what upkeep last did or met.
        stale: Vec<[u8; 32]>,
        /// What it DECIDED about each request (the `member` lifecycle's moves, by the node): the page moves the machine.
        decided: Vec<Decided>,
        /// The wake-up its last admission round for this member began at (None: never).
        round_at: Option<u64>,
        /// When this member's follower next has its turn (ms, the node's clock): a page asks it to run then.
        next: Option<u64>,
        /// THE ACCOUNT TREE's ROUND as it last went for this member (K8.5): the wake-up and what it did or why it did not
        /// start — every wake-up, so a round that never runs is seen.
        #[serde(default)]
        account_tree: Option<String>,
        /// THE STEPS ITS LIMIT DROPPED (`upkeep_decide`: the newest 128 kept): their sequence numbers, the newest 128 —
        /// a page says those past what it read as lost, never guesses a loss from a gap (a case recorded again is
        /// re-numbered: its old number is a gap with nothing lost — 12-19, a false "2 of the node's steps dropped").
        #[serde(default)]
        dropped: Vec<u64>,
    },
    EpochSecrets { epochs: Vec<(u64, [u8; 32])> },
    /// The witness mandate is kept (`Request::WitnessMandate`).
    WitnessMandated,
    /// The keeper mandate is kept (`Request::KeeperMandate`).
    KeeperMandated,
    /// The places this member signed (`HandoverWitnessed`): (chain, seq, entry).
    HandedWitnessed { places: Vec<([u8; 32], u64, [u8; 32])> },
    /// Places kept (`WitnessedKeep`): how many were new here.
    WitnessedKept { kept: u32 },
    // (NEW VARIANTS GO LAST — see `Request`.)
    /// This device's member seed in the account's tree (`Request::DeviceMember`).
    DeviceMember { seed: [u8; 32] },
    /// The account's names seed (`HandoverNames`), when it is not the data seed; and the data seeds it replaced.
    HandedNames { names: Option<[u8; 32]>, old: Vec<[u8; 32]> },
    /// A rotation begun and not finished (`DataPendingRead`): its new seed and seq.
    DataPendingIs { pending: Option<([u8; 32], u32)> },
    /// The node's debug trace (`UpkeepTrace`), oldest first. (Appended LAST: indices kept.)
    Trace { lines: Vec<String> },
    /// The accounts held (`Accounts`): their DIDs. (Appended LAST: indices kept.)
    Accounts { dids: Vec<[u8; 32]> },
    /// The earlier builds' accounts kept (`Park`, `ParkedAccounts`): each build with its DIDs. (Appended LAST.)
    Parked { builds: Vec<(String, Option<Vec<[u8; 32]>>)> },
    /// The earlier builds a login is using now (`Using`, `InUseBuilds`). (Appended LAST.)
    InUse { priors: Vec<String> },
    /// This device's own credential kept here (`DeviceCredKeep`, `DeviceCred`). (Appended LAST.)
    DeviceCred { cred: Option<Vec<u8>> },
    /// The contracts this node lacks that its delegate waits for the page to get (`Request::FirstReads`); also sent
    /// unasked, under `FIRST_ID`, with the answer of the run that wanted them. (Appended LAST.)
    FirstReads { wanted: Vec<[u8; 32]> },
    /// What the node decided for a space (`Decide`; the account's: `space` none), as of its last round: `seq`, that
    /// decision's place in its order (0: none yet); `placed`, whether its last WHOLE picture placed this device; `writing`,
    /// the generation the identity writes with (none: nothing written now); `why`, the last step said (`<step>: <why>`);
    /// `wanted`: what the delegate waits for the page to get (`FirstReads`): asked again once it has. `follow`: RETIRED
    /// (no copy is held from a page's word), always empty, kept on the wire. (Appended LAST.)
    /// `accounts`: the ACCOUNTS (DIDs) the tree places, as the node's last whole picture named each placed member's
    /// account (G2c 3e — the page shows whose keys are current from this, never from a card it reads itself).
    /// `carry`: the node holds writes for its pages to carry (`UPKEEP_CARRY`, not all said carried) — the page carries
    /// them NOW, in the request's wake, never only at its next carry tick (live k93 on bccc310: the node made the
    /// space's catalog in a `Decide`, its page logged out 1.2 s later, the carry tick 30 s away — nothing carried it).
    /// (Appended LAST.)
    Decided { seq: u64, placed: bool, writing: Option<u64>, why: String, wanted: Vec<[u8; 32]>, follow: Vec<[u8; 32]>, members: Vec<[u8; 32]>, generations: Vec<u64>, accounts: Vec<String>, carry: bool },
    /// `AccountEscrowsOpen`: how many generations were held. (Appended LAST.)
    EscrowsHeld { n: u32 },
    /// `AccountChannelClean`: the rows the new address takes — none, with `why`, while it may not move yet. (Appended
    /// LAST.)
    ChannelCleaned { rows: Vec<(String, String)>, why: String },
    /// `Carried`: the writes the node asks this page to PUT (`Carry`: each its contract's kind, parameters and state —
    /// the node's bytes, as it put them). A bounded batch (`CARRY_ANSWER_MAX`): asked again until none. (Appended LAST.)
    Carry { puts: Vec<CarryPut> },
    /// `Keep`: how many ids this node keeps in all, and the most it does (`KEPT_MAX`); `kept`: whether this list is among
    /// them (past the most it is not). (Appended LAST.)
    Kept { kept: bool, all: u32, most: u32 },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum Why {
    /// RETIRED (owner 12-24: it told whoever asked that the PIN opens somebody's account): never answered — two accounts
    /// may have one PIN. Kept for its index, and for an earlier build's answer.
    PinTaken,
    /// This key's member belongs to another DID.
    OtherDid,
    /// Asked by an app that is not the member's home.
    NotHome,
    /// This app has no open session on this node: ask for the PIN.
    NoSession,
    /// A PIN must be 6 to 64 characters.
    BadPin,
    /// A data key seed is 32 bytes.
    BadDataKey,
    /// The bytes are not one Register's params.
    BadParams,
    /// The params name a quorum or another key.
    NotThisKey,
    /// The label does not begin with the asking app's contract id.
    NotYourRecord,
    /// A different value at a seq already signed, or a seq below the last one.
    WouldFork { last_seq: u64 },
    /// A secret could not be saved, so nothing changed.
    NotSaved,
    /// The caller is not a web app the node names (unattested, or another delegate): nothing is answered to it.
    NotAttested,
    /// A table name is 1 to 32 of a-z, 0-9, `-`, `_`; a grant names 1 to `MAX_GRANT` of them.
    BadTable,
    /// The params are not one of the account's tables (`t/<table>` under its data key).
    NotATable,
    /// This site has no grant for that table: ask for one (`Grant`).
    NotGranted { table: String },
    /// The person said no (or did not answer).
    Denied,
    /// This node holds no data key for the member.
    NoDataKey,
    /// Not a request this identity reads.
    Unreadable,
    /// No MLS epoch secret is held here (for that epoch, or at all yet).
    NoEpoch,
    /// Not a token chain entry's message.
    NotAnEntry,
    /// This member witnessed ANOTHER entry at that place already: signing this one too would be an equivocation.
    Equivocation,
    /// This member signed ANOTHER token entry at that chain place moments ago (another tab, another round): read the
    /// chain again and build the next entry.
    PlaceBusy,
    /// Only the node sets this (the writing mark, G2c phase 3a): a page asks `Decide`. (Appended LAST.)
    NodeOnly,
    /// A PIN with no account named, and several accounts are here: whose it is, is not said (`ForAccount` names one). No
    /// try counted. (Appended LAST.)
    NameTheAccount,
    /// A new member of an account that is here already, without that account's data key (its words give it). (Appended
    /// LAST.)
    NotTheAccount,
}

/// The most tables one grant names (an app's `uses`, asked in one prompt).
pub const MAX_GRANT: usize = 32;

/// Wrong PINs in a row allowed for ONE ACCOUNT before its PIN is locked on this node.
pub const MAX_TRIES: u8 = 5;

pub fn encode_request(id: u32, r: &Request) -> Vec<u8> {
    [&MAGIC[..], &bincode::serialize(&(id, r)).expect("a request encodes")].concat()
}

pub fn decode_request(b: &[u8]) -> Option<(u32, Request)> {
    bincode::deserialize(b.strip_prefix(MAGIC)?).ok()
}

pub fn encode_answer(id: u32, a: &Answer) -> Vec<u8> {
    [&MAGIC[..], &bincode::serialize(&(id, a)).expect("an answer encodes")].concat()
}

pub fn decode_answer(b: &[u8]) -> Option<(u32, Answer)> {
    bincode::deserialize(b.strip_prefix(MAGIC)?).ok()
}

/// What the identity reaches: its secret store, nothing more.
pub trait Host {
    fn get_secret(&self, key: &[u8]) -> Option<Vec<u8>>;
    fn set_secret(&mut self, key: &[u8], value: &[u8]) -> bool;
    /// The keys THIS RUN has written so far, where a host holds a run's writes to its end (the node's delegate: each a
    /// secret write at the end — what a run's time is made of). 0: not counted here.
    fn run_writes(&self) -> usize {
        0
    }
    /// WHAT THE NODE HOLDS of a contract AT THIS MOMENT (`Some(None)`: nothing) — read from its own store, no request, no
    /// wait. `None`: this host cannot say (a test's).
    fn node_holds(&self, _id: &[u8; 32]) -> Option<Option<Vec<u8>>> {
        None
    }
}

/// UPKEEP's own record (no page open: the node wakes this delegate): the inbox contract to watch, how many wake-ups
/// ran, and the inbox's state length when last read.
pub const UPKEEP_INBOX: &[u8] = b"identity_upkeep/inbox";
pub const UPKEEP_WAKEUPS: &[u8] = b"identity_upkeep/wakeups";
/// A page asked the follower to run now (`Request::FollowNow`): taken once by the delegate (`upkeep_take_now`).
pub const UPKEEP_NOW: &[u8] = b"identity_upkeep/now";
/// The member whose page asked the follower to run now (theirs is the round to run) — and the ask taken.
pub fn upkeep_take_now<H: Host>(h: &mut H) -> Option<[u8; KEY_LEN]> {
    let asked: Option<[u8; KEY_LEN]> = h.get_secret(UPKEEP_NOW).and_then(|b| b.try_into().ok());
    if asked.is_some() {
        h.set_secret(UPKEEP_NOW, &[]);
    }
    asked
}
/// A PAGE ASKED THE NODE TO DECIDE (`Request::Decide`): `(member, space — none: the account —, why)`, taken once by the
/// delegate after it answers (`upkeep_take_decide`): that round run at once (G2c).
pub const UPKEEP_DECIDE: &[u8] = b"identity_upkeep/decide";
/// HOW MANY `Decide`s a page has asked here (G2c 3a): with the wake-ups, WHEN a round may read a stale copy again at once
/// (`picture::reread`: once a `Decide` or a wake-up).
pub const UPKEEP_DECIDES: &[u8] = b"identity_upkeep/decides";
/// THE ANSWER TO A `Decide` (`space`: none — the account's): what the node decided for it, as of its LAST round — the
/// delegate's entry answers it again AFTER the round the request ran (`node::decided_answer`), so a page is told what
/// THIS request decided and the reads it waits on now. A space the node is NOT HANDED (its mandate does not name it: no round
/// runs for it) is said, so the page hands the mandate at once — a space made a moment ago, its first write waiting on
/// the node's mark.
pub fn decided_for<H: Host>(h: &H, m: &[u8; KEY_LEN], space: Option<[u8; 32]>) -> Answer {
    let handed = space.is_none_or(|sp| upkeep_mandate(h, m).is_some_and(|(_, all)| all.iter().any(|x| x.space == sp)));
    match upkeep_decided_answer(h, m, space) {
        Answer::Decided { seq, placed, writing, wanted, follow, members, generations, accounts, carry, .. } if !handed => Answer::Decided { seq, placed, writing, why: DECIDE_UNMANDATED.into(), wanted, follow, members, generations, accounts, carry },
        a => a,
    }
}
/// THE CONTRACTS THE PAGE GETS FOR ITS DELEGATE (`delegate::first`): the ids waited for; what a page said of some,
/// taken by the run that answers it.
const UPKEEP_FIRST: &[u8] = b"identity_upkeep/first";
const UPKEEP_FIRST_SAID: &[u8] = b"identity_upkeep/first-said";
/// The id an unasked `FirstReads` is answered under: no question's (they count up from 1; 0 is an unreadable one's).
pub const FIRST_ID: u32 = u32::MAX;
pub fn upkeep_first<H: Host>(h: &H) -> Vec<[u8; 32]> {
    h.get_secret(UPKEEP_FIRST).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
pub fn upkeep_set_first<H: Host>(h: &mut H, ids: &[[u8; 32]]) {
    h.set_secret(UPKEEP_FIRST, &if ids.is_empty() { Vec::new() } else { bincode::serialize(ids).expect("a list encodes") });
}
pub fn upkeep_take_first_said<H: Host>(h: &mut H) -> Vec<([u8; 32], bool)> {
    let said = h.get_secret(UPKEEP_FIRST_SAID).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    if !Vec::is_empty(&said) {
        h.set_secret(UPKEEP_FIRST_SAID, &[]);
    }
    said
}
/// A SPACE's EPOCH A PAGE's READ FOUND NO KEY FOR (G2c 3c — `Request::TableKeyAt` of that epoch answered `NoEpoch`): kept
/// per member, `(space, the highest such epoch)`, until the node's history step asks the space's members for it
/// (`history_round::gaps`, taken there) — the page asks nothing itself (conversation.js's history-gap listener and its
/// re-asks, deleted). The newest `KEY_MISSING_KEPT` spaces.
pub const KEY_MISSING: &[u8] = b"identity_upkeep/key-missing/";
pub const KEY_MISSING_KEPT: usize = 64;
pub fn upkeep_key_missing<H: Host>(h: &H, m: &[u8; KEY_LEN]) -> Vec<([u8; 32], u64)> {
    h.get_secret(&[KEY_MISSING, &m[..]].concat()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
pub fn upkeep_set_key_missing<H: Host>(h: &mut H, m: &[u8; KEY_LEN], all: &[([u8; 32], u64)]) {
    let from = all.len().saturating_sub(KEY_MISSING_KEPT);
    h.set_secret(&[KEY_MISSING, &m[..]].concat(), &bincode::serialize(&all[from..]).expect("a list encodes"));
}
/// One noted (written only when it changes the record: a page asks the same key again and again).
fn note_key_missing<H: Host>(h: &mut H, m: &[u8; KEY_LEN], space: [u8; 32], epoch: u64) {
    let mut all = upkeep_key_missing(h, m);
    match all.iter_mut().find(|(s, _)| *s == space) {
        Some((_, e)) if *e >= epoch => return,
        Some((_, e)) => *e = epoch,
        None => all.push((space, epoch)),
    }
    upkeep_set_key_missing(h, m, &all);
}

/// THE TAILS THIS IDENTITY SIGNED A STEP OF FOR A PAGE (`Request::Sign`: their params), since the delegate last took
/// them — a SIGNAL only (ONE READ PATH): the delegate begins those tails' rounds again (`node::page_asked`), reading
/// them itself; no copy is taken from the page.
pub const UPKEEP_PAGE_SIGNED: &[u8] = b"identity_upkeep/page-signed";
fn note_page_signed<H: Host>(h: &mut H, params: &[u8]) {
    let mut all: Vec<Vec<u8>> = h.get_secret(UPKEEP_PAGE_SIGNED).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    if !all.iter().any(|p| p == params) {
        all.push(params.to_vec());
        h.set_secret(UPKEEP_PAGE_SIGNED, &bincode::serialize(&all).expect("params encode"));
    }
}
pub fn upkeep_take_page_signed<H: Host>(h: &mut H) -> Vec<Vec<u8>> {
    let all: Vec<Vec<u8>> = h.get_secret(UPKEEP_PAGE_SIGNED).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    if !all.is_empty() {
        h.set_secret(UPKEEP_PAGE_SIGNED, &[]);
    }
    all
}
pub fn upkeep_decides<H: Host>(h: &H) -> u64 {
    h.get_secret(UPKEEP_DECIDES).and_then(|b| b.try_into().ok()).map(u64::from_le_bytes).unwrap_or(0)
}
pub fn upkeep_take_decide<H: Host>(h: &mut H) -> Option<([u8; KEY_LEN], Option<[u8; 32]>, u8)> {
    let asked = h.get_secret(UPKEEP_DECIDE).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok());
    if asked.is_some() {
        h.set_secret(UPKEEP_DECIDE, &[]);
    }
    asked
}
/// WHETHER THE LAST WHOLE PICTURE OF A GROUP PLACED THIS DEVICE (`scope`: a space, none: the account's tree) — written
/// by the delegate's rounds, said in `Decided`.
const UPKEEP_PLACED: &[u8] = b"identity_upkeep/placed/";
fn placed_key(m: &[u8; KEY_LEN], scope: Option<[u8; 32]>) -> Vec<u8> {
    [UPKEEP_PLACED, &m[..], &scope.unwrap_or([0; 32])[..]].concat()
}
pub fn upkeep_set_placed<H: Host>(h: &mut H, m: &[u8; KEY_LEN], scope: Option<[u8; 32]>, placed: bool) {
    if upkeep_placed(h, m, scope) != Some(placed) {
        h.set_secret(&placed_key(m, scope), &[u8::from(placed)]);
    }
}
pub fn upkeep_placed<H: Host>(h: &H, m: &[u8; KEY_LEN], scope: Option<[u8; 32]>) -> Option<bool> {
    h.get_secret(&placed_key(m, scope)).and_then(|b| b.first().map(|x| *x == 1))
}
/// THE MEMBERS THE GROUP's TREE PLACES as the node's last round left it (`scope`: a space, none: the account's tree) —
/// written by the delegate's rounds, said in `Decided.members` (G2c 3b: the page shows the node's tree, never its own).
const UPKEEP_TREE_MEMBERS: &[u8] = b"identity_upkeep/tree-members/";
fn tree_members_key(m: &[u8; KEY_LEN], scope: Option<[u8; 32]>) -> Vec<u8> {
    [UPKEEP_TREE_MEMBERS, &m[..], &scope.unwrap_or([0; 32])[..]].concat()
}
pub fn upkeep_set_tree_members<H: Host>(h: &mut H, m: &[u8; KEY_LEN], scope: Option<[u8; 32]>, members: &[[u8; 32]]) {
    if upkeep_tree_members(h, m, scope) != members {
        h.set_secret(&tree_members_key(m, scope), &bincode::serialize(members).expect("ids encode"));
    }
}
pub fn upkeep_tree_members<H: Host>(h: &H, m: &[u8; KEY_LEN], scope: Option<[u8; 32]>) -> Vec<[u8; 32]> {
    h.get_secret(&tree_members_key(m, scope)).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
/// THE ACCOUNTS THE GROUP's TREE PLACES (DIDs), as the node's last WHOLE picture named each placed member's account —
/// said in `Decided.accounts` (G2c 3e: a page shows whose keys are current from the node's word alone).
const UPKEEP_TREE_ACCOUNTS: &[u8] = b"identity_upkeep/tree-accounts/";
fn tree_accounts_key(m: &[u8; KEY_LEN], scope: Option<[u8; 32]>) -> Vec<u8> {
    [UPKEEP_TREE_ACCOUNTS, &m[..], &scope.unwrap_or([0; 32])[..]].concat()
}
pub fn upkeep_set_tree_accounts<H: Host>(h: &mut H, m: &[u8; KEY_LEN], scope: Option<[u8; 32]>, accounts: &[String]) {
    if upkeep_tree_accounts(h, m, scope) != accounts {
        h.set_secret(&tree_accounts_key(m, scope), &bincode::serialize(accounts).expect("ids encode"));
    }
}
pub fn upkeep_tree_accounts<H: Host>(h: &H, m: &[u8; KEY_LEN], scope: Option<[u8; 32]>) -> Vec<String> {
    h.get_secret(&tree_accounts_key(m, scope)).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
/// `Decided` for a group (`scope`: a space, none: the account's tree), as of its last round.
pub fn upkeep_decided_answer<H: Host>(h: &H, m: &[u8; KEY_LEN], scope: Option<[u8; 32]>) -> Answer {
    let at = scope.unwrap_or([0; 32]);
    // (The re-key's idle record is said under the account's scope — no space — but it is no case of the account's
    // TREE: never what a write's `Decide` is answered by (live k95-long-tree on 3a.2's first build, 11-30: once a case
    // recorded again became the latest, every answer said "rekey-idle: no spaces to re-key").)
    let last = upkeep_decided(h, m).into_iter().filter(|d| d.space == at && !(scope.is_none() && d.step == "rekey-idle")).max_by_key(|d| d.seq);
    Answer::Decided {
        seq: last.as_ref().map(|d| d.seq).unwrap_or(0),
        placed: upkeep_placed(h, m, scope).unwrap_or(false),
        writing: latest_in(h, m, &scope),
        why: last.map(|d| format!("{}: {}", d.step, d.why)).unwrap_or_default(),
        // (No read waits on the page, no copy is followed for the node: ONE READ PATH — kept on the wire, always empty.)
        wanted: Vec::new(),
        follow: Vec::new(),
        members: upkeep_tree_members(h, m, scope),
        // (The generations of its tree this identity holds — numbers only: what a page shows.)
        generations: kept_epochs(h, m, &scope).into_iter().filter(|e| *e >= FIRST_GENERATION).collect(),
        accounts: upkeep_tree_accounts(h, m, scope),
        carry: upkeep_carry_pending(h),
    }
}
/// Whether the node holds writes its pages have not said carried (`Decided.carry`).
pub fn upkeep_carry_pending<H: Host>(h: &H) -> bool {
    let carried: Vec<[u8; 32]> = h.get_secret(UPKEEP_CARRIED).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    upkeep_carry(h).iter().any(|c| !carried.contains(&c.id))
}
/// THE NODE's WRITES ITS PAGE CARRIES (interim, `Request::Carried` — FOUNDATION §3 "A SOLE HOLDER's WRITES ARE CARRIED BY
/// ITS PAGE"): freenet 0.2.146 hosts a contract a CLIENT puts (its PUT comes back through the node's own loopback and
/// forms a host, `operations/put/op_ctx_task.rs:2811`/`:2873`) but not one a DELEGATE puts (`contract.rs:1758-1786`:
/// stored only — no host, so the node's own pages' GETs of it answer NotFound, `client_events.rs:180-187`). A write with
/// NO OTHER HOLDER (no other device of the group to fetch it, whose fetch would host it here) is listed here by the
/// delegate's door (`door::page_carry`) — written by the delegate, read by the identity's `Carried`, taken off once the page
/// says it put it (`UPKEEP_CARRIED`, taken by the delegate). Removed once upstream hosts a delegate's PUT.
pub const UPKEEP_CARRY: &[u8] = b"identity_upkeep/carry";
pub const UPKEEP_CARRIED: &[u8] = b"identity_upkeep/carried";
/// The kinds of contract a page carries (its code: the page's own — `core.frames_carry`).
pub const CARRY_PIECE: u8 = 0;
pub const CARRY_SEALED: u8 = 1;
pub const CARRY_BLOCK: u8 = 2;
/// A feed's tail (the site's `tail-wasm`) and a writers bag (`bag-wasm`): the same `contracts/*.wasm` the delegate builds
/// in (`delegate::codes`) — a page and its delegate are one release, so the page holds their code and only the kind is
/// listed.
pub const CARRY_TAIL: u8 = 3;
pub const CARRY_BAG: u8 = 4;
/// A `Carry` answer's bytes at most (states summed; one at least): the page asks again until none.
pub const CARRY_ANSWER_MAX: usize = 1 << 20;
/// One write a page carries: its contract `id`, `kind` (`CARRY_*`), parameters and state.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CarryPut {
    pub id: [u8; 32],
    pub kind: u8,
    pub params: Vec<u8>,
    pub state: Vec<u8>,
}
/// What the door asks its pages to carry: the LIST — each `state` empty, its bytes under a key of their own
/// (`upkeep_carry_state`), so that listing one more write, or asking what is listed, never moves every other's bytes.
pub fn upkeep_carry<H: Host>(h: &H) -> Vec<CarryPut> {
    h.get_secret(UPKEEP_CARRY).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
/// The key a listed write's state is kept under, while it is listed.
pub fn upkeep_carry_state(id: &[u8; 32]) -> Vec<u8> {
    [UPKEEP_CARRY, b"/", &id[..]].concat()
}
/// What the page said it carried since the delegate last took it — and taken.
pub fn upkeep_take_carried<H: Host>(h: &mut H) -> Vec<[u8; 32]> {
    let done: Vec<[u8; 32]> = h.get_secret(UPKEEP_CARRIED).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    if !done.is_empty() {
        h.set_secret(UPKEEP_CARRIED, &[]);
    }
    done
}
pub const UPKEEP_INBOX_LEN: &[u8] = b"identity_upkeep/inbox_len";
fn u64_of(v: Option<Vec<u8>>) -> Option<u64> {
    v.and_then(|b| b.try_into().ok()).map(u64::from_le_bytes)
}
/// Upkeep's status; its mandate, admissions and groups are the member's (`m`: the session's), none without one.
pub fn upkeep_status<H: Host>(h: &H, m: Option<&[u8; KEY_LEN]>) -> Answer {
    let mine = |f: &dyn Fn(&[u8; KEY_LEN]) -> Option<Vec<u8>>| m.and_then(f);
    Answer::Upkeep {
        wakeups: u64_of(h.get_secret(UPKEEP_WAKEUPS)).unwrap_or(0),
        inbox: h.get_secret(UPKEEP_INBOX).and_then(|b| b.try_into().ok()),
        inbox_len: u64_of(h.get_secret(UPKEEP_INBOX_LEN)),
        now: upkeep_now(h),
        codes: h.get_secret(UPKEEP_CODES_HASH).and_then(|b| b.try_into().ok()),
        groups: m
            .and_then(|m| upkeep_mandate(h, m).map(|(_, ms)| ms.into_iter().filter(|x| upkeep_moved(h, m, &x.space)).map(|x| (x.space, x.epoch, x.state)).collect()))
            .unwrap_or_default(),
        stale: mine(&|m| h.get_secret(&of(UPKEEP_STALE, m))).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default(),
        decided: m.map(|m| upkeep_decided(h, m)).unwrap_or_default(),
        round_at: m.and_then(|m| upkeep_round_at(h, m)),
        next: m.and_then(|m| u64_of(h.get_secret(&of(UPKEEP_NEXT, m)))).filter(|n| *n > 0),
        // (…and, once the node adopted a rotated data key itself — K8.7 — when: said beside every round's word.)
        account_tree: m.and_then(|m| h.get_secret(&of(ACCOUNT_TREE_LAST, m))).and_then(|b| String::from_utf8(b).ok()).map(|t| match m.and_then(|m| h.get_secret(&of(DATA_ADOPTED, m))).and_then(|b| String::from_utf8(b).ok()) {
            Some(a) => format!("{t} · {a}"),
            None => t,
        }),
        dropped: m.map(|m| upkeep_decided_dropped(h, m)).unwrap_or_default(),
    }
}

/// UPKEEP's MANDATES and what it did (see `Request::UpkeepMandate`), PER MEMBER (a household shares a node: each
/// person's page hands over their own): the members with a mandate, each one's mandate, admissions, the spaces whose
/// group it moved, when their page last ticked. The contracts' code is the node's.
pub const UPKEEP_MEMBERS: &[u8] = b"identity_upkeep/members";
pub const UPKEEP_BAG: &[u8] = b"identity_upkeep/bag";
pub const UPKEEP_TAIL: &[u8] = b"identity_upkeep/tail";
pub const UPKEEP_IDLOG: &[u8] = b"identity_upkeep/idlog";
/// The Sealed contract's code (a table's tree blocks) and the Piece contract's (a file's pieces): upkeep RE-KEYS.
pub const UPKEEP_SEALED: &[u8] = b"identity_upkeep/sealed";
pub const UPKEEP_PIECE: &[u8] = b"identity_upkeep/piece";
/// The Block contract's code HASH (a public table's tree blocks, read).
pub const UPKEEP_BLOCK: &[u8] = b"identity_upkeep/block";
/// The Devices contract's code hash: a member's devices are read there (owner 10-09), its card only until it has one.
pub const UPKEEP_DEVICES: &[u8] = b"identity_upkeep/devices";
pub const UPKEEP_CODES_HASH: &[u8] = b"identity_upkeep/codes";
pub const UPKEEP_MANDATE: &[u8] = b"identity_upkeep/mandate/";
pub const UPKEEP_MOVED: &[u8] = b"identity_upkeep/moved/";
pub const UPKEEP_STALE: &[u8] = b"identity_upkeep/stale/";
pub const UPKEEP_DECIDED: &[u8] = b"identity_upkeep/decided/";
/// The wake-up the member's last admission round began at (said in the status: a member never served shows).
pub const UPKEEP_ROUND_AT: &[u8] = b"identity_upkeep/round-at/";
pub fn upkeep_round_at<H: Host>(h: &H, m: &[u8; KEY_LEN]) -> Option<u64> {
    u64_of(h.get_secret(&of(UPKEEP_ROUND_AT, m)))
}
pub fn upkeep_set_round_at<H: Host>(h: &mut H, m: &[u8; KEY_LEN], wakeup: u64) -> bool {
    h.set_secret(&of(UPKEEP_ROUND_AT, m), &wakeup.to_le_bytes())
}
/// WHEN THE FOLLOWER's TURN NEXT COMES for a member (ms): set by its round (the soonest over its spaces; 0 at a round's
/// start: none) — read by a page, which asks the node to run then (wake-ups may not come: a node out of background
/// slots, measured 10-16).
pub const UPKEEP_NEXT: &[u8] = b"identity_upkeep/next";
pub fn upkeep_set_next<H: Host>(h: &mut H, m: &[u8; KEY_LEN], at: u64) {
    let was = u64_of(h.get_secret(&of(UPKEEP_NEXT, m))).unwrap_or(0);
    let next = if at == 0 || was == 0 { at } else { was.min(at) };
    h.set_secret(&of(UPKEEP_NEXT, m), &next.to_le_bytes());
}

/// A REQUEST's step, as the node took it (owner 10-14: what another user faces is read in the health reports — the
/// node's decisions are the `member` lifecycle's moves too, `by: node`; a page moves the machine from them): `q` its
/// key's tag (zeros: a request with no key), `step` the machine's event (`skip`, `welcomed`, `fail`), and why.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Decided {
    pub space: [u8; 32],
    pub did: String,
    pub q: [u8; 16],
    pub at: u64,
    pub step: String,
    pub why: String,
    /// Its place in the node's ORDER of decisions (a counter, never a clock: I5) — what a page has read up to.
    pub seq: u64,
}
/// The sequence numbers of a member's decisions its limit dropped (the newest 128 of them).
pub const UPKEEP_DECIDED_DROPPED: &[u8] = b"identity_upkeep/decided-dropped/";
pub fn upkeep_decided_dropped<H: Host>(h: &H, m: &[u8; KEY_LEN]) -> Vec<u64> {
    h.get_secret(&of(UPKEEP_DECIDED_DROPPED, m)).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
/// The last sequence number given to a member's decisions.
pub const UPKEEP_DECIDED_SEQ: &[u8] = b"identity_upkeep/decided-seq/";
/// The node's wake-up count (the one reader).
pub fn upkeep_wakeups<H: Host>(h: &H) -> u64 {
    u64_of(h.get_secret(UPKEEP_WAKEUPS)).unwrap_or(0)
}
pub fn upkeep_decided<H: Host>(h: &H, m: &[u8; KEY_LEN]) -> Vec<Decided> {
    h.get_secret(&of(UPKEEP_DECIDED, m)).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
/// One more step recorded — once per (request, step, why): a round reading the same request again adds nothing — the
/// last 128 kept.
pub fn upkeep_decide<H: Host>(h: &mut H, m: &[u8; KEY_LEN], d: Decided) {
    let mut all = upkeep_decided(h, m);
    // THE SAME CASE AGAIN: kept once — but as the LATEST of its scope, so a `Decide` is answered by the case its round
    // has NOW (`upkeep_decided_answer`: the newest record). Before, a case already recorded was skipped wherever it
    // stood, and the answer named whatever came after it — a case of a round before (live k95-long-tree on 81eec94: the
    // write's answers said "its own feed read at seq 30, below seq 31" for minutes while its rounds had moved on).
    let same = |x: &Decided| x.space == d.space && x.did == d.did && x.q == d.q && x.step == d.step && x.why == d.why;
    let latest = all.iter().filter(|x| x.space == d.space).max_by_key(|x| x.seq);
    if latest.is_some_and(same) {
        return;
    }
    all.retain(|x| !same(x));
    let seq = all.iter().map(|x| x.seq).max().unwrap_or(0).max(u64_of(h.get_secret(&of(UPKEEP_DECIDED_SEQ, m))).unwrap_or(0)) + 1;
    h.set_secret(&of(UPKEEP_DECIDED_SEQ, m), &seq.to_le_bytes());
    all.push(Decided { seq, ..d });
    let over = all.len().saturating_sub(128);
    // (What the limit drops is SAID — its numbers kept — never only missing: `Answer::Upkeep::dropped`.)
    if over > 0 {
        let mut dropped = upkeep_decided_dropped(h, m);
        dropped.extend(all.drain(..over).map(|x| x.seq));
        let past = dropped.len().saturating_sub(128);
        dropped.drain(..past);
        h.set_secret(&of(UPKEEP_DECIDED_DROPPED, m), &bincode::serialize(&dropped).expect("numbers encode"));
    }
    h.set_secret(&of(UPKEEP_DECIDED, m), &bincode::serialize(&all).expect("decisions encode"));
}
/// When the member's page last handed the mandate over (the wake-up count then): a page that ticks keeps upkeep out
/// of its way.
pub const UPKEEP_TICK: &[u8] = b"identity_upkeep/tick/";
fn of(prefix: &[u8], m: &[u8; KEY_LEN]) -> Vec<u8> {
    [prefix, &m[..]].concat()
}

pub fn upkeep_codes_hash(bag: &[u8], tail: &[u8], idlog: &[u8; 32], sealed: &[u8], piece: &[u8], block: &[u8; 32], devices: &[u8; 32]) -> [u8; 32] {
    let mut h = blake3::Hasher::new_derive_key("craftworks identity upkeep codes");
    h.update(blake3::hash(bag).as_bytes()).update(blake3::hash(tail).as_bytes()).update(idlog);
    h.update(blake3::hash(sealed).as_bytes()).update(blake3::hash(piece).as_bytes()).update(block).update(devices);
    *h.finalize().as_bytes()
}
/// The members with a mandate here.
pub fn upkeep_members<H: Host>(h: &H) -> Vec<[u8; KEY_LEN]> {
    h.get_secret(UPKEEP_MEMBERS).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
/// A member's mandate: `(their DID, spaces)`.
pub fn upkeep_mandate<H: Host>(h: &H, m: &[u8; KEY_LEN]) -> Option<(String, Vec<Mandate>)> {
    h.get_secret(&of(UPKEEP_MANDATE, m)).and_then(|b| bincode::deserialize(&b).ok())
}
/// Member `m` listed among the members upkeep serves (a space mandate or a witness mandate puts them there).
fn upkeep_enlist<H: Host>(h: &mut H, m: &[u8; KEY_LEN]) -> bool {
    let mut all = upkeep_members(h);
    all.contains(m) || {
        all.push(*m);
        h.set_secret(UPKEEP_MEMBERS, &bincode::serialize(&all).expect("members encode"))
    }
}
pub fn upkeep_set_mandate<H: Host>(h: &mut H, m: &[u8; KEY_LEN], me: &str, spaces: &[Mandate]) -> bool {
    upkeep_enlist(h, m) && h.set_secret(&of(UPKEEP_MANDATE, m), &bincode::serialize(&(me, spaces)).expect("a mandate encodes"))
}
/// Whether upkeep moved this space's group (for this member) since their page last handed it over.
pub fn upkeep_moved<H: Host>(h: &H, m: &[u8; KEY_LEN], space: &[u8; 32]) -> bool {
    h.get_secret(&[UPKEEP_MOVED, &m[..], &space[..]].concat()).is_some_and(|b| b == [1])
}
pub fn upkeep_set_moved<H: Host>(h: &mut H, m: &[u8; KEY_LEN], space: &[u8; 32], moved: bool) -> bool {
    h.set_secret(&[UPKEEP_MOVED, &m[..], &space[..]].concat(), &[u8::from(moved)])
}
/// Wake-ups since the member's page last handed the mandate over.
pub fn upkeep_since_tick<H: Host>(h: &H, m: &[u8; KEY_LEN]) -> u64 {
    let now = u64_of(h.get_secret(UPKEEP_WAKEUPS)).unwrap_or(0);
    now.saturating_sub(u64_of(h.get_secret(&of(UPKEEP_TICK, m))).unwrap_or(0))
}
pub fn upkeep_set_tick<H: Host>(h: &mut H, m: &[u8; KEY_LEN]) -> bool {
    let now = u64_of(h.get_secret(UPKEEP_WAKEUPS)).unwrap_or(0);
    h.set_secret(&of(UPKEEP_TICK, m), &now.to_le_bytes())
}

/// A space's EPOCH SECRET this member holds, and keeping one (upkeep moves a group while no page runs).
/// The ACCOUNT's epoch `epoch` as kept for the member (no space: its own group's — an MLS epoch or, K8.5, a generation
/// of its tree).
pub fn account_epoch_secret<H: Host>(h: &H, m: &[u8; KEY_LEN], epoch: u64) -> Option<[u8; 32]> {
    secret_in(h, m, &None, epoch)
}
pub fn epoch_secret<H: Host>(h: &H, m: &[u8; KEY_LEN], space: [u8; 32], epoch: u64) -> Option<[u8; 32]> {
    secret_in(h, m, &Some(space), epoch)
}
/// The newest epoch of a space the member holds the secret of (the group may have moved past what a mandate says).
pub fn latest_epoch<H: Host>(h: &H, m: &[u8; KEY_LEN], space: [u8; 32]) -> Option<u64> {
    latest_in(h, m, &Some(space))
}
/// THE ACCOUNT's generation WRITTEN WITH (its writing mark; none: nothing written).
/// A ROTATION THIS MEMBER BEGAN and has not finished (`Request::DataPending`, K8.7): `(new data seed, key log seq)`.
pub fn data_pending<H: Host>(h: &H, m: &[u8; KEY_LEN]) -> Option<([u8; 32], u32)> {
    h.get_secret(&of(DATA_PENDING, m)).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok())
}
/// The member a HOME page's session is (none: no session, or a site not its home) — what the delegate serves a request
/// it answers itself as (`AccountChannelClean`).
pub fn home_member<H: Host>(h: &H, app: &[u8; 32]) -> Option<[u8; KEY_LEN]> {
    session(h, app).filter(|a| a.home == *app).map(|a| a.public())
}
/// The account tree's GENERATIONS this member holds (numbered from `FIRST_GENERATION`), with their secrets, oldest first.
pub fn account_generations<H: Host>(h: &H, m: &[u8; KEY_LEN]) -> Vec<(u64, [u8; 32])> {
    kept_epochs(h, m, &None).into_iter().filter(|e| *e >= FIRST_GENERATION).filter_map(|e| secret_in(h, m, &None, e).map(|s| (e, s))).collect()
}
pub fn account_writing_epoch<H: Host>(h: &H, m: &[u8; KEY_LEN]) -> Option<u64> {
    latest_in(h, m, &None)
}
/// The epochs a member's secrets are looked for in, newest `latest`: at most `EPOCHS_BACK` of them (audit 10-11: a
/// site keeping an epoch of `u64::MAX` made every walk from 0 hang the delegate). A group moves one epoch a commit.
pub const EPOCHS_BACK: u64 = 4096;
fn epochs_back(latest: u64) -> std::ops::RangeInclusive<u64> {
    latest.saturating_sub(EPOCHS_BACK)..=latest
}

/// Every epoch of a space (`None`: the account's) whose secret this member KEEPS: its index (each kept epoch named as
/// it is kept) and, for what was kept before the index, the old ranges — below the latest, and from 0. (A walk of
/// the numbers below the latest alone lost every key a handover should have carried once epochs became BeeKEM
/// generations — sparse numbers far above an MLS epoch: v401 → v403, 10-18, a channel unreadable after the PIN.)
/// (The old ranges are walked ONCE (`walk_epochs`), into the index: walked every call they cost ~8,000 secret reads —
/// generation numbers sit far above 4096 — and the node's rounds timed out on them, 54–87 an hour on a test node,
/// 10-29.)
pub fn kept_epochs<H: Host>(h: &H, m: &[u8; KEY_LEN], space: &Option<[u8; 32]>) -> Vec<u64> {
    let mut all: Vec<u64> = h.get_secret(&in_space(EPOCH_INDEX, m, space)).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    if walked(h, m, space) {
        all.sort_unstable();
        all.dedup();
        return all;
    }
    if let Some(l) = latest_in(h, m, space) {
        all.extend(epochs_back(l).filter(|e| secret_in(h, m, space, *e).is_some()));
        all.extend((0..l.min(EPOCHS_BACK)).filter(|e| secret_in(h, m, space, *e).is_some()));
    }
    all.sort_unstable();
    all.dedup();
    all
}
/// `EPOCH_WALKED ‖ member ‖ space`: the old ranges walked into the index (`walk_epochs`).
const EPOCH_WALKED: &[u8] = b"identity_epoch_walked/";
fn walked<H: Host>(h: &H, m: &[u8; KEY_LEN], space: &Option<[u8; 32]>) -> bool {
    h.get_secret(&in_space(EPOCH_WALKED, m, space)).is_some_and(|b| b == [1])
}
/// THE OLD RANGES WALKED ONCE: every epoch kept before the index, put in it; then `kept_epochs` reads the index alone.
/// On every path that can write (a session opened, an epoch kept or held).
pub fn walk_epochs<H: Host>(h: &mut H, m: &[u8; KEY_LEN], space: &Option<[u8; 32]>) -> bool {
    if walked(h, m, space) {
        return true;
    }
    let all = kept_epochs(h, m, space);
    h.set_secret(&in_space(EPOCH_INDEX, m, space), &bincode::serialize(&all).expect("a list encodes")) && h.set_secret(&in_space(EPOCH_WALKED, m, space), &[1])
}
/// A generation's secret KEPT FOR READING (`Request::EpochHold`): indexed, the writing mark untouched.
pub fn hold_epoch<H: Host>(h: &mut H, m: &[u8; KEY_LEN], space: Option<[u8; 32]>, epoch: u64, secret: &[u8; 32]) -> bool {
    walk_epochs(h, m, &space);
    let mut index: Vec<u64> = h.get_secret(&in_space(EPOCH_INDEX, m, &space)).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let new = !index.contains(&epoch);
    if new {
        index.push(epoch);
    }
    note_space(h, m, &space) && h.set_secret(&[in_space(EPOCH, m, &space), epoch.to_be_bytes().to_vec()].concat(), secret) && (!new || h.set_secret(&in_space(EPOCH_INDEX, m, &space), &bincode::serialize(&index).expect("a list encodes")))
}
/// THE WRITING MARK set to a generation HELD here (`Request::EpochWrite`: a clean tree's current one — it may be below a
/// generation held for reading). Not held: false.
/// `None`: the mark CLEARED — nothing written with any generation until a clean one is named.
pub fn write_epoch<H: Host>(h: &mut H, m: &[u8; KEY_LEN], space: Option<[u8; 32]>, epoch: Option<u64>) -> bool {
    match epoch {
        Some(e) => secret_in(h, m, &space, e).is_some() && h.set_secret(&in_space(EPOCH_LATEST, m, &space), &e.to_be_bytes()),
        None => h.set_secret(&in_space(EPOCH_LATEST, m, &space), &[]),
    }
}
pub fn keep_epoch<H: Host>(h: &mut H, m: &[u8; KEY_LEN], space: Option<[u8; 32]>, epoch: u64, secret: &[u8; 32]) -> bool {
    walk_epochs(h, m, &space);
    let latest = latest_in(h, m, &space);
    // The secret, then the newest mark if this epoch is newer (a node joining with the words keeps the epochs it
    // walks before its group's state exists: it signs the log of the one it joins at).
    let mut index: Vec<u64> = h.get_secret(&in_space(EPOCH_INDEX, m, &space)).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let new = !index.contains(&epoch);
    if new {
        index.push(epoch);
    }
    note_space(h, m, &space)
        && h.set_secret(&[in_space(EPOCH, m, &space), epoch.to_be_bytes().to_vec()].concat(), secret)
        && (!new || h.set_secret(&in_space(EPOCH_INDEX, m, &space), &bincode::serialize(&index).expect("a list encodes")))
        && (latest.is_some_and(|l| epoch <= l) || h.set_secret(&in_space(EPOCH_LATEST, m, &space), &epoch.to_be_bytes()))
}

/// The address of an INVITE CODE's bag (its requests): the inbox derivation over the code's hash — no DID is 32 bytes
/// of a hash of text. `open <space id>`: an open space's.
pub fn invite_address(code: &str) -> [u8; 32] {
    use sha2::Digest;
    let h: [u8; 32] = sha2::Sha256::digest(format!("craftworks invite {}", code.trim().to_lowercase()).as_bytes()).into();
    inbox_address(&h)
}
/// The address of an account's INBOX (a bag): from its DID.
pub fn inbox_address(did: &[u8; 32]) -> [u8; 32] {
    blake3::derive_key("craftworks 2026-09-28 inbox address", did)
}
/// A WAKE-UP: counted; the inbox to read (and watch), if one is set.
pub fn upkeep_woke<H: Host>(h: &mut H) -> Option<[u8; 32]> {
    let n = u64_of(h.get_secret(UPKEEP_WAKEUPS)).unwrap_or(0) + 1;
    h.set_secret(UPKEEP_WAKEUPS, &n.to_le_bytes());
    // A build every member LEFT reads nothing: it still wakes every minute (the node wakes every build of the app it
    // ever registered, all charged to one node-wide budget), so it must cost as little as a wake-up can.
    if upkeep_members(h).iter().all(|m| upkeep_retired(h, m)) {
        return None;
    }
    h.get_secret(UPKEEP_INBOX).and_then(|b| b.try_into().ok())
}
/// Member `m` RETIRED here: their page moved to a newer build and left this one an empty mandate.
pub fn upkeep_retired<H: Host>(h: &H, m: &[u8; KEY_LEN]) -> bool {
    upkeep_mandate(h, m).is_some_and(|(me, spaces)| me.is_empty() && spaces.is_empty())
}
/// The inbox upkeep watches, if one was handed over.
pub fn upkeep_inbox<H: Host>(h: &H) -> Option<[u8; 32]> {
    h.get_secret(UPKEEP_INBOX).and_then(|b| b.try_into().ok())
}
/// The inbox as read at a wake-up: its state's length kept (what the page reads back).
pub fn upkeep_read<H: Host>(h: &mut H, len: u64) {
    h.set_secret(UPKEEP_INBOX_LEN, &len.to_le_bytes());
}

/// RANDOMNESS for upkeep (a delegate has none of its own): a POOL the page stirs with the browser's (`UpkeepWatch`'s
/// seed), ratcheted on every draw — the next pool is stored BEFORE the draw is returned, so no draw ever repeats, even
/// across a crash. Nothing is drawn before a page has stirred it.
pub const UPKEEP_POOL: &[u8] = b"identity_upkeep/pool";
/// The CLOCK (a delegate has none either): `now ‖ wake-ups then`, the page's time when it last handed it over.
pub const UPKEEP_CLOCK: &[u8] = b"identity_upkeep/clock";
/// Wake-ups come every `UPKEEP_EVERY` seconds at the soonest (the manifest's `upkeep = 60`).
pub const UPKEEP_EVERY: u64 = 60;
pub fn upkeep_stir<H: Host>(h: &mut H, seed: &[u8; 32]) {
    let mut x = h.get_secret(UPKEEP_POOL).unwrap_or_default();
    x.extend_from_slice(seed);
    h.set_secret(UPKEEP_POOL, &blake3::derive_key("craftworks identity upkeep pool", &x));
}
pub fn upkeep_random<H: Host>(h: &mut H) -> Option<[u8; 32]> {
    let pool: [u8; 32] = h.get_secret(UPKEEP_POOL)?.try_into().ok()?;
    if !h.set_secret(UPKEEP_POOL, &blake3::derive_key("craftworks identity upkeep next", &pool)) {
        return None;
    }
    Some(blake3::derive_key("craftworks identity upkeep draw", &pool))
}
/// The UPKEEP SITE (audit 10-11): the node-wide upkeep settings (contract codes, clock, inbox) are the site's that first
/// handed them over — the site that installed this delegate. Any site can make itself the home of a member of its own,
/// and must not rewrite where every member's upkeep puts its writes. `true`: `app` is it (or the first).
const UPKEEP_SITE: &[u8] = b"identity_upkeep/site";
fn upkeep_site<H: Host>(h: &mut H, app: &[u8; 32]) -> bool {
    match h.get_secret(UPKEEP_SITE) {
        Some(s) if !s.is_empty() => s == app,
        _ => h.set_secret(UPKEEP_SITE, app),
    }
}
pub fn upkeep_set_clock<H: Host>(h: &mut H, now: u64) {
    let wakeups = u64_of(h.get_secret(UPKEEP_WAKEUPS)).unwrap_or(0);
    h.set_secret(UPKEEP_CLOCK, &[now.to_le_bytes(), wakeups.to_le_bytes()].concat());
}
/// Now, in seconds, ROUGHLY: the page's last time plus a minute per wake-up since. The node fires a little early at times
/// (measured: +12 s over 3 wake-ups) and not at all while it sleeps (slow): good for MLS lifetimes (days), not for
/// ordering. None before a page has handed one over.
/// THE NODE's DEBUG TRACE (owner 10-29: "why don't you log to debug?"): every request the delegate sends, every answer it
/// gets, every decision — the last `TRACE_CAP` lines, each stamped with the wake-up and the node's clock. Read by a page
/// (`UpkeepTrace`); a failure is READ from it, never guessed at.
pub const UPKEEP_TRACE: &[u8] = b"identity_upkeep/trace";
pub const TRACE_CAP: usize = 3000;
/// THE TRACE as a RING of chunks (`TRACE_CHUNKS` of `TRACE_CHUNK` lines, `TRACE_CAP` in all): each message reads and
/// writes only the chunk it adds to (11-01 audit: the whole 3000 lines were read and written again on every message, in
/// the delegate's duty budget). `trace/at`: the chunk written now.
const TRACE_CHUNK: usize = 250;
// (One chunk more than the cap holds: the oldest is trimmed as it is read — the cap exact.)
const TRACE_CHUNKS: u64 = (TRACE_CAP / TRACE_CHUNK) as u64 + 1;
fn trace_chunk_key(n: u64) -> Vec<u8> {
    [UPKEEP_TRACE, b"/", &(n % TRACE_CHUNKS).to_le_bytes()[..]].concat()
}
pub fn upkeep_trace<H: Host>(h: &mut H, lines: &[String]) {
    if lines.is_empty() {
        return;
    }
    let at_key = [UPKEEP_TRACE, b"/at"].concat();
    let mut n = u64_of(h.get_secret(&at_key)).unwrap_or(0);
    let mut cur: Vec<String> = h.get_secret(&trace_chunk_key(n)).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let (w, now) = (u64_of(h.get_secret(UPKEEP_WAKEUPS)).unwrap_or(0), upkeep_now(h).unwrap_or(0));
    for l in lines {
        if cur.len() >= TRACE_CHUNK {
            h.set_secret(&trace_chunk_key(n), &bincode::serialize(&cur).expect("lines encode"));
            n += 1;
            cur = Vec::new();
        }
        cur.push(format!("w{w} t{now} {l}"));
    }
    h.set_secret(&trace_chunk_key(n), &bincode::serialize(&cur).expect("lines encode"));
    h.set_secret(&at_key, &n.to_le_bytes());
}
/// The trace, oldest first (the ring's chunks in order).
pub fn upkeep_trace_lines<H: Host>(h: &H) -> Vec<String> {
    let n = u64_of(h.get_secret(&[UPKEEP_TRACE, b"/at"].concat())).unwrap_or(0);
    let mut all: Vec<String> = (n.saturating_sub(TRACE_CHUNKS - 1)..=n).flat_map(|k| h.get_secret(&trace_chunk_key(k)).and_then(|b| bincode::deserialize::<Vec<String>>(&b).ok()).unwrap_or_default()).collect();
    if all.len() > TRACE_CAP {
        all.drain(..all.len() - TRACE_CAP);
    }
    all
}
pub fn upkeep_now<H: Host>(h: &H) -> Option<u64> {
    let c = h.get_secret(UPKEEP_CLOCK)?;
    let (then, at) = (u64_of(Some(c.get(..8)?.to_vec()))?, u64_of(Some(c.get(8..16)?.to_vec()))?);
    let wakeups = u64_of(h.get_secret(UPKEEP_WAKEUPS)).unwrap_or(0);
    Some(then.saturating_add(wakeups.saturating_sub(at).saturating_mul(UPKEEP_EVERY)))
}

/// WHAT THIS NODE KEEPS BY READING IT (`Request::Keep`): the lists, `(member, name, ids)` — each list's ids under keys of
/// their own, `KEPT_CHUNK` a key (`upkeep_kept_chunk`), so a wake-up reads only the few it asks.
pub const UPKEEP_KEPT: &[u8] = b"identity_upkeep/kept";
pub const KEPT_CHUNK: usize = 256;
/// The ids kept at most, every list together: half of what freenet keeps unsubscribed (8,192 since 0.2.175), and within
/// what a day's idle wake-ups read.
pub const KEPT_MAX: usize = 4096;
/// The lists of SINGLE CONTRACTS, each with one state nothing makes again (`keep.js`), and the most of each, beside
/// `KEPT_MAX`: a large file never costs one of these. CATALOGS: what an account is found by (its directory, devices, key
/// log and inbox, its spaces' catalogs). HEADS: every table's. BAGS: comments, votes, lists — NOTED, never replaced: what is
/// handed is put before what was, the oldest let go past the most (no page knows them all).
pub const KEPT_CATALOGS: &str = "catalogs";
pub const KEPT_HEADS: &str = "heads";
pub const KEPT_BAGS: &str = "bags";
fn kept_heads(name: &str) -> bool {
    [KEPT_HEADS, KEPT_CATALOGS, KEPT_BAGS].contains(&name)
}
pub const KEPT_HEADS_MAX: usize = 1024;
/// A list's name at most.
const KEPT_NAME: usize = 100;
pub type KeptLists = Vec<([u8; KEY_LEN], String, u32)>;
pub fn upkeep_kept<H: Host>(h: &H) -> KeptLists {
    h.get_secret(UPKEEP_KEPT).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
fn kept_key(m: &[u8; KEY_LEN], name: &str, chunk: usize) -> Vec<u8> {
    [UPKEEP_KEPT, b"/", hex(m).as_bytes(), b"/", chunk.to_string().as_bytes(), b"/", name.as_bytes()].concat()
}
/// One key's ids of a list: its `chunk`th `KEPT_CHUNK`.
pub fn upkeep_kept_chunk<H: Host>(h: &H, m: &[u8; KEY_LEN], name: &str, chunk: usize) -> Vec<[u8; 32]> {
    h.get_secret(&kept_key(m, name, chunk)).unwrap_or_default().chunks_exact(32).map(|b| b.try_into().expect("32")).collect()
}

/// The node's time in MS (0 before its clock is known) — the one form every round's `moved_ms`, `at` and `stuck` read.
pub fn upkeep_now_ms<H: Host>(h: &H) -> u64 {
    upkeep_now(h).unwrap_or(0) * 1000
}

/// `MEMBER ‖ public key` → the member (seed, DID, PIN hash, home, data key): one secret, one write.
pub const MEMBER: &[u8] = b"identity_member/";
/// `PIN ‖ DID` → the public key of the member the account's PIN opens here (empty: none). ONE for each account: the PIN
/// it was given LAST (12-24: a PIN is set anew because someone may know the old one). Found by the account, never by a PIN.
pub const PIN: &[u8] = b"identity_pin/";
/// `TRIES ‖ DID` → wrong PINs in a row for that account on this node (one byte). Each account its own: a member's own
/// right PIN never buys a guess at another's, and guesses at one never lock another out.
pub const TRIES: &[u8] = b"identity_tries";
/// The ACCOUNTS held here (DIDs, each once): kept as each is provisioned — registered, moved in, a device joined.
pub const ACCOUNTS: &[u8] = b"identity_accounts";
pub fn accounts<H: Host>(h: &H) -> Vec<[u8; 32]> {
    h.get_secret(ACCOUNTS).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
fn note_account<H: Host>(h: &mut H, did: &[u8; 32]) -> bool {
    let mut all = accounts(h);
    if all.contains(did) {
        return true;
    }
    all.push(*did);
    h.set_secret(ACCOUNTS, &bincode::serialize(&all).expect("dids encode"))
}
/// The ACCOUNTS of earlier builds unregistered from this node (`Request::Park`): `(build, DIDs)`, one entry a build.
pub const PARKED: &[u8] = b"identity_parked";
pub fn parked<H: Host>(h: &H) -> Vec<(String, Option<Vec<[u8; 32]>>)> {
    h.get_secret(PARKED).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
fn park<H: Host>(h: &mut H, prior: String, dids: Option<Vec<[u8; 32]>>) -> bool {
    let mut all = parked(h);
    all.retain(|(p, _)| *p != prior);
    all.push((prior, dids));
    h.set_secret(PARKED, &bincode::serialize(&all).expect("parked encode"))
}
/// The earlier builds a LOGIN is using (`Request::Using`): `(build, the wake-up it was marked at)`, in use for
/// `IN_USE_WAKEUPS` wake-ups after.
pub const IN_USE: &[u8] = b"identity_prior_in_use";
pub const IN_USE_WAKEUPS: u64 = 10;
fn in_use<H: Host>(h: &H) -> Vec<String> {
    let now = upkeep_wakeups(h);
    let all: Vec<(String, u64)> = h.get_secret(IN_USE).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    all.into_iter().filter(|(_, at)| now.saturating_sub(*at) < IN_USE_WAKEUPS).map(|(p, _)| p).collect()
}
fn mark_in_use<H: Host>(h: &mut H, prior: String) -> bool {
    let now = upkeep_wakeups(h);
    let mut all: Vec<(String, u64)> = h.get_secret(IN_USE).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    all.retain(|(p, at)| *p != prior && now.saturating_sub(*at) < IN_USE_WAKEUPS);
    all.push((prior, now));
    h.set_secret(IN_USE, &bincode::serialize(&all).expect("in-use encode"))
}
/// `SESSION ‖ app contract id` → the public key of the member it opened (empty: closed).
pub const SESSION: &[u8] = b"identity_session/";
/// `GUARD ‖ params hash` → `seq ‖ value hash` of the last signature for that record.
pub const GUARD: &[u8] = b"identity_guard/";
/// `GRANT ‖ member ‖ app ‖ table` → `[1]` (empty: none).
pub const GRANT: &[u8] = b"identity_grant/";
/// `GRANTS ‖ member` → the member's grants, each `app ‖ len ‖ table` (the list the home app shows).
pub const GRANTS: &[u8] = b"identity_grants/";
/// `PENDING ‖ prompt id` → `page id ‖ member ‖ app ‖ table`: a grant waiting on the person.
pub const PENDING: &[u8] = b"identity_pending/";
/// The last prompt id used (u32).
pub const PROMPTS: &[u8] = b"identity_prompts";
/// A table's label prefix.
pub const TABLE: &[u8] = b"t/";
/// The account's CATALOG: the table listing its tables, so a page reads only tables that exist and creates the rest.
/// Written by the member's home site, or by any site the person allowed some table: listing a table is part of using
/// it.
pub const CATALOG: &str = "tables";
/// The account's MEMBERS table: every node's credentials and the removals it made, gossiped in its own feed. Read with
/// any grant (whose feeds count is part of reading any table); written by the home site only (where the group runs).
pub const MEMBERS: &str = "members";
/// The DID's MEMBER in every space other than the account (ARCHITECTURE: a DID is the member, a device only signs in):
/// its MLS key and the key its feeds are written under, both from the account's data seed — the same on every device
/// of the account. The MLS key goes to the page (MLS runs there); the feed key signs only here.
pub fn space_member_seed(data_seed: &[u8; 32]) -> [u8; 32] {
    blake3::derive_key("craftworks 2026-09-28 space member mls", data_seed)
}
pub fn space_writer(data_seed: &[u8; 32]) -> SigningKey {
    SigningKey::from_bytes(&blake3::derive_key("craftworks 2026-09-28 space member writer", data_seed))
}
/// The DID's member credential: its writer and MLS keys, signed by the account's data key.
pub fn space_member_credential(did: &[u8; 32], data_seed: &[u8; 32], mls_pub: &[u8]) -> Vec<u8> {
    credential(did, &space_writer(data_seed).verifying_key().to_bytes(), mls_pub, data_seed)
}

/// A member's CREDENTIAL (self-certifying): its account, a key it writes with, its MLS signing key, and a signature over
/// them by a key the account's key log names — `CWMB ‖ did ‖ signer ‖ writer ‖ MLS key ‖ signature`. A NODE of the
/// account: signed by an owner key, `writer` its node key. A DID's MEMBER in a space: signed by the account's DATA key,
/// `writer` the key its feeds in that space are written under. Anyone checks the signer against the key log.
const CRED: &[u8; 4] = b"CWMB";

pub fn credential(did: &[u8; 32], node: &[u8; 32], signing_pub: &[u8], owner_seed: &[u8; 32]) -> Vec<u8> {
    let owner = SigningKey::from_bytes(owner_seed);
    let sig = owner.sign(&cred_message(did, node, signing_pub)).to_bytes();
    [&CRED[..], did, &owner.verifying_key().to_bytes(), node, signing_pub, &sig].concat()
}

fn cred_message(did: &[u8; 32], node: &[u8; 32], signing_pub: &[u8]) -> Vec<u8> {
    [b"craftworks mls member".as_slice(), did, node, signing_pub].concat()
}

/// Why a credential does not make `node` a device of `did` ([`credential_node`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CredFault {
    /// Not a credential whose owner signature holds.
    Unreadable,
    /// A credential of another account.
    OtherAccount,
    /// Not signed by the account's key at the seq it names.
    NotThatKey,
}

/// THE CREDENTIAL RULE (the one place it is written): `cred` makes its node key a DEVICE of `did` — its owner signature
/// holds, it names `did`, and its owner key is the account's key at the seq it is used under (`key_at_seq`: the key
/// log's key there; `None`: the log has no such seq). Returns the node key. Every chain writer, keeper mint and signed
/// vouch is checked by this.
pub fn credential_node(cred: &[u8], did: &[u8; 32], key_at_seq: Option<[u8; 32]>) -> Result<[u8; 32], CredFault> {
    let (d, owner, node, _) = read_credential(cred).ok_or(CredFault::Unreadable)?;
    if d != *did {
        return Err(CredFault::OtherAccount);
    }
    if key_at_seq != Some(owner) {
        return Err(CredFault::NotThatKey);
    }
    Ok(node)
}

/// `(did, owner key, node key, signing key)` of a credential whose owner signature holds.
pub fn read_credential(b: &[u8]) -> Option<([u8; 32], [u8; 32], [u8; 32], Vec<u8>)> {
    let rest = b.strip_prefix(CRED)?;
    let (did, rest) = rest.split_at_checked(32)?;
    let (owner, rest) = rest.split_at_checked(32)?;
    let (node, rest) = rest.split_at_checked(32)?;
    let (sp, sig) = rest.split_at_checked(rest.len().checked_sub(64)?)?;
    let did: [u8; 32] = did.try_into().ok()?;
    let node: [u8; 32] = node.try_into().ok()?;
    let vk = ed25519_dalek::VerifyingKey::from_bytes(owner.try_into().ok()?).ok()?;
    ed25519_dalek::Verifier::verify(&vk, &cred_message(&did, &node, sp), &ed25519_dalek::Signature::from_slice(sig).ok()?).ok()?;
    Some((did, owner.try_into().ok()?, node, sp.to_vec()))
}

/// The account's CHANNEL: its shared tail (the account's data key) — the pointer to its group's first epoch, and its
/// commits until they move onto the epoch logs.
pub const CHANNEL: &str = "mls";
/// A table whose key comes with ANY grant of the site.
fn with_any_grant(table: &str) -> bool {
    table == CATALOG || table == MEMBERS
}

/// The key that seals a table: from the account's data key, the table's name and its generation. The same on every node
/// of the account; a new generation is a new key (what a revoked site held does not open what is written after).
/// A table's key in an MLS epoch: from the epoch's secret and the table's name. The ONE derivation (the core's `mls` uses
/// this).
pub fn epoch_table_key(epoch_secret: &[u8; 32], table: &str) -> [u8; 32] {
    let mut h = blake3::Hasher::new_derive_key("craftworks 2026-09-28 mls table key");
    h.update(epoch_secret);
    h.update(table.as_bytes());
    *h.finalize().as_bytes()
}

/// SEALED TO A PUBLIC KEY (X25519): a one-time key (`eph_seed`, fresh randomness from the caller), the shared secret,
/// then XChaCha20-Poly1305 — `one-time public ‖ nonce ‖ sealed`. Only the holder of the secret for `public` opens it.
/// The ONE definition: the escrow of epoch secrets (to the words' key) and the inbox (to the account's inbox key).
pub fn seal_to(public: &[u8; 32], data: &[u8], eph_seed: [u8; 32]) -> Vec<u8> {
    use chacha20poly1305::{aead::Aead, KeyInit, XChaCha20Poly1305, XNonce};
    let eph = x25519_dalek::StaticSecret::from(eph_seed);
    let eph_pub = x25519_dalek::PublicKey::from(&eph).to_bytes();
    let shared = eph.diffie_hellman(&x25519_dalek::PublicKey::from(*public));
    let key = sealed_key(shared.as_bytes(), &eph_pub, public);
    let n = blake3::keyed_hash(&key, b"nonce");
    let nonce = XNonce::from_slice(&n.as_bytes()[..24]);
    let ct = XChaCha20Poly1305::new((&key).into()).encrypt(nonce, data).expect("sealing cannot fail");
    [&eph_pub[..], &n.as_bytes()[..24], &ct].concat()
}

/// Open what was sealed to the public key of `secret_seed`.
pub fn open_with(secret_seed: &[u8; 32], blob: &[u8]) -> Option<Vec<u8>> {
    use chacha20poly1305::{aead::Aead, KeyInit, XChaCha20Poly1305, XNonce};
    let (eph_pub, rest) = blob.split_at_checked(32)?;
    let (n, ct) = rest.split_at_checked(24)?;
    let secret = x25519_dalek::StaticSecret::from(*secret_seed);
    let public = x25519_dalek::PublicKey::from(&secret).to_bytes();
    let eph_pub: [u8; 32] = eph_pub.try_into().ok()?;
    let shared = secret.diffie_hellman(&x25519_dalek::PublicKey::from(eph_pub));
    let key = sealed_key(shared.as_bytes(), &eph_pub, &public);
    XChaCha20Poly1305::new((&key).into()).decrypt(XNonce::from_slice(n), ct).ok()
}

fn sealed_key(shared: &[u8; 32], eph_pub: &[u8; 32], public: &[u8; 32]) -> [u8; 32] {
    // (The escrow's derivation name, kept: escrows sealed before it was general still open.)
    let mut h = blake3::Hasher::new_derive_key("craftworks 2026-09-28 escrow key");
    h.update(shared);
    h.update(eph_pub);
    h.update(public);
    *h.finalize().as_bytes()
}

/// The account's INBOX key: from its data key's seed, so every node of the account holds it (in this delegate) and
/// nothing else does. Its public half is on the account's card; what is sealed to it only the account's nodes open.
pub fn inbox_seed(data_seed: &[u8; 32]) -> [u8; 32] {
    blake3::derive_key("craftworks 2026-09-28 inbox key", data_seed)
}

pub fn inbox_public(data_seed: &[u8; 32]) -> [u8; 32] {
    x25519_dalek::PublicKey::from(&x25519_dalek::StaticSecret::from(inbox_seed(data_seed))).to_bytes()
}

/// A space's SEALED BAG items (page and node, one format): `epoch (u32, big-endian) ‖ nonce (12) ‖ AES-256-GCM(JSON)`
/// under the bag's key for that epoch — or, an OPEN bag's (`bag_is_open`), the space's own (`bag_open_key`), sealed
/// `BAG_OPEN`: every member reads it whatever epochs they hold.
pub const BAG_OPEN: u32 = 0xffff_ffff;
/// The OPEN bags: a space's writers list and each epoch's door.
pub fn bag_is_open(name: &str) -> bool {
    name == "writers" || name.starts_with("door-")
}
/// An open bag's key: the space's own, from its id.
pub fn bag_open_key(space: &[u8; 32]) -> [u8; 32] {
    space_table_key(space, "bag-writers-open")
}
/// An item SEALED: `plain` under `key`, marked with the `epoch` it was sealed at.
pub fn bag_seal(key: &[u8; 32], epoch: u32, plain: &[u8], nonce: [u8; 12]) -> Vec<u8> {
    use aes_gcm::aead::{Aead, KeyInit};
    let ct = aes_gcm::Aes256Gcm::new(key.into()).encrypt(aes_gcm::Nonce::from_slice(&nonce), plain).expect("sealing never fails");
    [epoch.to_be_bytes().as_slice(), &nonce, &ct].concat()
}
/// The epoch an item says it was sealed at (None: too short to be an item).
pub fn bag_item_epoch(item: &[u8]) -> Option<u32> {
    (item.len() >= 17).then(|| u32::from_be_bytes(item[..4].try_into().expect("4 bytes")))
}
/// An item OPENED with `key` (None: not an item, or not this key's).
pub fn bag_open(key: &[u8; 32], item: &[u8]) -> Option<Vec<u8>> {
    use aes_gcm::aead::{Aead, KeyInit};
    bag_item_epoch(item)?;
    aes_gcm::Aes256Gcm::new(key.into()).decrypt(aes_gcm::Nonce::from_slice(&item[4..16]), &item[16..]).ok()
}

/// HEX — one implementation (the `hex` crate) for every crate of the page's and the node's: lower case out; in, only
/// whole bytes of hex digits (an odd digit, a sign, anything else: none).
pub fn hex(b: impl AsRef<[u8]>) -> String {
    ::hex::encode(b)
}
pub fn unhex(s: impl AsRef<[u8]>) -> Option<Vec<u8>> {
    ::hex::decode(s).ok()
}
pub fn unhex32(s: impl AsRef<[u8]>) -> Option<[u8; 32]> {
    <[u8; 32] as ::hex::FromHex>::from_hex(s).ok()
}

/// The ADDRESS key of a space's table (where its sealed tree blocks live, and the key its tail is opened under): from the
/// space's id and the table, so every member names the same blocks. Its rows and blocks are sealed with the space's
/// epoch keys, never with this. The ONE derivation.
pub fn space_table_key(space: &[u8; 32], table: &str) -> [u8; 32] {
    let mut h = blake3::Hasher::new_derive_key("craftworks 2026-09-28 space table key");
    h.update(space);
    h.update(table.as_bytes());
    *h.finalize().as_bytes()
}

/// The signing key of an epoch's LOG (the account's MLS commits: one tail per epoch): from the epoch's secret, so only
/// the nodes in the group at that epoch can write it — a removed node writes no later epoch's. The ONE derivation.
pub fn epoch_log_key(epoch_secret: &[u8; 32]) -> SigningKey {
    SigningKey::from_bytes(blake3::Hasher::new_derive_key("craftworks 2026-09-28 epoch log key").update(epoch_secret).finalize().as_bytes())
}

/// `MLS ‖ member` → this member's MLS state; `EPOCH ‖ member ‖ epoch (u64 BE)` → that epoch's secret;
/// THE KEY STORE: the account table the saved key trees live in — keyed by the DATA seed (`Request::TableKey`).
pub const KEYSTORE: &str = "beekem";
/// `EPOCH_LATEST ‖ member` → the WRITING mark: the generation written with (u64 BE; empty: none).
pub const MLS: &[u8] = b"identity_mls/";
pub const EPOCH: &[u8] = b"identity_epoch/";
pub const EPOCH_LATEST: &[u8] = b"identity_epoch_latest/";
/// Every epoch kept, per space (`kept_epochs`): what a handover hands and a forget clears.
pub const EPOCH_INDEX: &[u8] = b"identity_epoch_index/";
/// `SPACES ‖ member` → the ids (32 bytes each) of the spaces other than the account whose group this member keeps.
pub const SPACES: &[u8] = b"identity_spaces/";

/// Where a member keeps something of a SPACE's group: the account's (`None`) under the keys it always had; another
/// space's with the space's id after the member.
fn in_space(prefix: &[u8], m: &[u8; KEY_LEN], space: &Option<[u8; 32]>) -> Vec<u8> {
    let mut k = [prefix, &m[..]].concat();
    if let Some(sp) = space {
        k.extend_from_slice(sp);
    }
    k
}

fn spaces_of<H: Host>(h: &H, m: &[u8; KEY_LEN]) -> Vec<[u8; 32]> {
    h.get_secret(&[SPACES, &m[..]].concat()).unwrap_or_default().chunks_exact(32).map(|c| c.try_into().expect("32")).collect()
}

/// Note a space among the member's (once).
fn note_space<H: Host>(h: &mut H, m: &[u8; KEY_LEN], space: &Option<[u8; 32]>) -> bool {
    let Some(sp) = space else { return true };
    let mut all = spaces_of(h, m);
    if all.contains(sp) {
        return true;
    }
    all.push(*sp);
    h.set_secret(&[SPACES, &m[..]].concat(), &all.concat())
}

fn latest_in<H: Host>(h: &H, m: &[u8; KEY_LEN], space: &Option<[u8; 32]>) -> Option<u64> {
    h.get_secret(&in_space(EPOCH_LATEST, m, space)).and_then(|b| b.try_into().ok()).map(u64::from_be_bytes)
}

/// A space's EARLIER epochs' secrets held here (below `below`): what a member that entered later asks for
/// (`Request::EpochSecrets`: its history).
pub fn epochs_below<H: Host>(h: &H, m: &[u8; KEY_LEN], space: [u8; 32], below: u64) -> Vec<(u64, [u8; 32])> {
    let space = Some(space);
    kept_epochs(h, m, &space).into_iter().filter(|e| *e < below).filter_map(|e| secret_in(h, m, &space, e).map(|s| (e, s))).collect()
}

/// ITEMS SEALED TO THE ACCOUNT's INBOX, opened (the page's `InboxOpen` and the node's history answers — one
/// implementation): the current data seed's inbox key, then each one it replaced (K8.7: what was sealed before a
/// rotation). None per item that does not open; all none where the data key is not held here.
pub fn inbox_open<H: Host>(h: &H, m: &[u8; KEY_LEN], items: &[Vec<u8>]) -> Vec<Option<Vec<u8>>> {
    let Some(data) = member_(h, m).and_then(|x| x.data) else { return items.iter().map(|_| None).collect() };
    let old: Vec<[u8; 32]> = h.get_secret(&of(DATA_OLD, m)).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let seeds: Vec<[u8; 32]> = std::iter::once(data).chain(old.into_iter().rev()).map(|d| inbox_seed(&d)).collect();
    items.iter().map(|b| seeds.iter().find_map(|s| open_with(s, b))).collect()
}
/// (The trace's: the inbox keys `inbox_open` tries for this member — the current one's public key, and how many it
/// replaced — none where the data key is not held here.)
pub fn inbox_keys_tried<H: Host>(h: &H, m: &[u8; KEY_LEN]) -> Option<([u8; 32], usize)> {
    let data = member_(h, m).and_then(|x| x.data)?;
    let old: Vec<[u8; 32]> = h.get_secret(&of(DATA_OLD, m)).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    Some((inbox_public(&data), old.len()))
}

/// THE ACCOUNT's PRE-TREE (MLS) EPOCHS this member keeps, oldest first, each with its secret: the account's own kept
/// epochs below the first tree generation (`groups::FIRST_GENERATION`, 2^24 — every generation is at or above it,
/// every MLS epoch below). The LAST is what the `m/` copies are sealed with (page and node, one source).
pub const FIRST_GENERATION: u64 = 1 << 24;
pub fn account_mls_epochs<H: Host>(h: &H, m: &[u8; KEY_LEN]) -> Vec<(u64, [u8; 32])> {
    kept_epochs(h, m, &None).into_iter().filter(|e| *e < FIRST_GENERATION).filter_map(|e| secret_in(h, m, &None, e).map(|s| (e, s))).collect()
}

fn secret_in<H: Host>(h: &H, m: &[u8; KEY_LEN], space: &Option<[u8; 32]>, epoch: u64) -> Option<[u8; 32]> {
    h.get_secret(&[in_space(EPOCH, m, space), epoch.to_be_bytes().to_vec()].concat()).and_then(|b| b.try_into().ok())
}

pub fn table_key(data_seed: &[u8; 32], table: &str, gen: u8) -> [u8; 32] {
    let mut h = blake3::Hasher::new_derive_key("craftworks 2026-09-28 table key");
    h.update(data_seed);
    h.update(&[gen]);
    h.update(table.as_bytes());
    *h.finalize().as_bytes()
}

/// A table's BLINDED NAME (phase 4, Lifecycle): what its tail's label carries instead of the name — a keyed hash of the
/// name under the table's own key, so only who holds the key (who reads the table) can tell which table a tail is, or
/// link a space's tables by their names. `~` and 30 hex (120 bits; a table's name is at most 32 bytes).
pub fn blind_name(table_key: &[u8; 32], table: &str) -> String {
    let mut h = blake3::Hasher::new_keyed(table_key);
    h.update(b"craftworks 2026-09-30 blinded table name ");
    h.update(table.as_bytes());
    let b = h.finalize();
    format!("~{}", b.as_bytes()[..15].iter().map(|x| format!("{x:02x}")).collect::<String>())
}

fn table_ok(t: &str) -> bool {
    (1..=32).contains(&t.len()) && t.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_')
}

fn grant_key(member: &[u8; KEY_LEN], app: &[u8; 32], table: &str) -> Vec<u8> {
    [GRANT, &member[..], &app[..], table.as_bytes()].concat()
}

fn granted<H: Host>(h: &H, member: &[u8; KEY_LEN], app: &[u8; 32], table: &str) -> bool {
    h.get_secret(&grant_key(member, app, table)).is_some_and(|v| v == [1])
}

fn grants<H: Host>(h: &H, member: &[u8; KEY_LEN]) -> Vec<([u8; 32], String)> {
    let mut out = Vec::new();
    let Some(b) = h.get_secret(&[GRANTS, &member[..]].concat()) else { return out };
    let mut r = &b[..];
    while let Some((app, rest)) = r.split_at_checked(32) {
        let Some((&n, rest)) = rest.split_first() else { break };
        let Some((t, rest)) = rest.split_at_checked(n as usize) else { break };
        out.push((app.try_into().expect("32"), String::from_utf8_lossy(t).into_owned()));
        r = rest;
    }
    out
}

fn set_grants<H: Host>(h: &mut H, member: &[u8; KEY_LEN], list: &[([u8; 32], String)]) -> bool {
    let mut b = Vec::new();
    for (app, t) in list {
        b.extend_from_slice(app);
        b.push(t.len() as u8);
        b.extend_from_slice(t.as_bytes());
    }
    h.set_secret(&[GRANTS, &member[..]].concat(), &b)
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Member {
    seed: [u8; 32],
    did: [u8; 32],
    pin: [u8; 32],
    /// The app that made it.
    home: [u8; 32],
    /// The account's data key seed, if this node holds it.
    data: Option<[u8; 32]>,
    /// The account's NAMES seed (K8.7: the inception's data seed, never rotating — private tables' labels and base keys,
    /// the account check), when it is not the data seed (`None`: one seed, as before any rotation).
    names: Option<[u8; 32]>,
}

/// The PIN of an account's member: the same PIN of two accounts hashes apart, so nothing kept here shows they share it.
fn pin_hash(did: &[u8; 32], pin: &str) -> [u8; 32] {
    *blake3::Hasher::new().update(b"ID02-pin").update(did).update(pin.as_bytes()).finalize().as_bytes()
}

impl Member {
    /// `seed ‖ did ‖ pin hash ‖ home ‖ 0 | 1 ‖ data | 2 ‖ names ‖ data`.
    fn encode(&self) -> Vec<u8> {
        let mut out = [&self.seed[..], &self.did, &self.pin, &self.home].concat();
        match (self.data, self.names.filter(|n| Some(*n) != self.data)) {
            (None, _) => out.push(0),
            (Some(d), None) => {
                out.push(1);
                out.extend_from_slice(&d);
            }
            (Some(d), Some(n)) => {
                out.push(2);
                out.extend_from_slice(&n);
                out.extend_from_slice(&d);
            }
        }
        out
    }

    fn decode(b: &[u8]) -> Option<Member> {
        let (seed, rest) = b.split_at_checked(32)?;
        let (did, rest) = rest.split_at_checked(32)?;
        let (pin, rest) = rest.split_at_checked(32)?;
        let (home, rest) = rest.split_at_checked(32)?;
        let (data, names) = match rest {
            [0] => (None, None),
            [1, d @ ..] if d.len() == 32 => (Some(d.try_into().ok()?), None),
            [2, nd @ ..] if nd.len() == 64 => (Some(nd[32..].try_into().ok()?), Some(nd[..32].try_into().ok()?)),
            _ => return None,
        };
        Some(Member {
            seed: seed.try_into().ok()?,
            did: did.try_into().ok()?,
            pin: pin.try_into().ok()?,
            home: home.try_into().ok()?,
            data,
            names,
        })
    }

    fn key(&self) -> SigningKey {
        SigningKey::from_bytes(&self.seed)
    }

    fn public(&self) -> [u8; KEY_LEN] {
        self.key().verifying_key().to_bytes()
    }

    fn data_key(&self) -> Option<SigningKey> {
        self.data.map(|d| SigningKey::from_bytes(&d))
    }

    /// The NAMES seed (K8.7): what names and finds the account's private tables — the data seed until a rotation.
    fn names_seed(&self) -> Option<[u8; 32]> {
        self.names.or(self.data)
    }
    /// THE SEED a table's key comes from (`TableKey`, and the blinded label a write is signed under — one rule): the
    /// key store's the DATA seed's (`KEYSTORE`), every other table's the names seed's.
    fn table_seed(&self, table: &str) -> Option<[u8; 32]> {
        if table == KEYSTORE { self.data } else { self.names_seed() }
    }

    fn unlocked(&self) -> Answer {
        Answer::Unlocked { public: self.public(), did: self.did, data: self.data_key().map(|k| k.verifying_key().to_bytes()) }
    }
}

/// `ACCOUNT_CHECK ‖ DID` → a one-way check of the account's data key: a new member bringing that key proves the
/// account's words (they alone give it), which is what opens a node locked by wrong PINs.
pub const ACCOUNT_CHECK: &[u8] = b"identity_account_check/";
/// `DATA_PENDING ‖ member` → a rotation this member began and has not finished (K8.7): `(new seed, key log seq)`.
pub const DATA_PENDING: &[u8] = b"identity_data_pending/";
/// `DATA_OLD ‖ member` → the data seeds this member held before each rotation (K8.7), oldest first.
pub const DATA_OLD: &[u8] = b"identity_data_old/";
/// `DEVICE_CRED ‖ member` → this device's own credential (`Request::DeviceCredKeep`).
pub const DEVICE_CRED: &[u8] = b"identity_device_cred/";
fn account_check(data: &[u8; 32]) -> [u8; 32] {
    blake3::derive_key("craftworks identity account check", data)
}
fn owns_account<H: Host>(h: &H, did: &[u8; 32], data: &[u8; 32]) -> bool {
    h.get_secret(&[ACCOUNT_CHECK, &did[..]].concat()).is_some_and(|c| c == account_check(data))
}

fn member<H: Host>(h: &H, public: &[u8]) -> Option<Member> {
    h.get_secret(&[MEMBER, public].concat()).and_then(|b| Member::decode(&b))
}

/// The member the account's PIN opens here (`PIN`): the one given its PIN last.
fn current<H: Host>(h: &H, did: &[u8; 32]) -> Option<Member> {
    let public = h.get_secret(&[PIN, &did[..]].concat()).filter(|p| p.len() == KEY_LEN)?;
    member(h, &public).filter(|a| a.did == *did)
}
fn is_current<H: Host>(h: &H, a: &Member) -> bool {
    current(h, &a.did).is_some_and(|b| b.public() == a.public())
}

fn tries_key(did: &[u8; 32]) -> Vec<u8> {
    [TRIES, &did[..]].concat()
}
fn tries<H: Host>(h: &H, did: &[u8; 32]) -> u8 {
    h.get_secret(&tries_key(did)).and_then(|b| b.first().copied()).unwrap_or(0)
}

fn session_name(app: &[u8; 32]) -> Vec<u8> {
    [SESSION, &app[..]].concat()
}

/// The member `app`'s session opened, if it is still open — on every site closed once the account's PIN is another
/// member's (its words set it anew here: whoever logged in with the old one is out).
fn session<H: Host>(h: &H, app: &[u8; 32]) -> Option<Member> {
    member(h, &h.get_secret(&session_name(app))?).filter(|a| is_current(h, a))
}

/// A right PIN takes ONE of ITS ACCOUNT's tries back, never all (audit 10-11), and never another account's (12-24: with
/// one count for the node, someone with an account here logged in to it between guesses at another's, and never locked).
/// A person's odd mistype still wears off.
fn try_back<H: Host>(h: &mut H, did: &[u8; 32]) -> bool {
    let left = tries(h, did).saturating_sub(1);
    h.set_secret(&tries_key(did), &[left])
}

/// Open `app`'s session on `a`, and take a try back.
fn open<H: Host>(h: &mut H, app: &[u8; 32], a: &Member) -> Answer {
    if !h.set_secret(&session_name(app), &a.public()) || !try_back(h, &a.did) {
        return Answer::Refused(Why::NotSaved);
    }
    // (Its epochs' old ranges walked into the index, once — the account's and every space's: `walk_epochs`.)
    let m = a.public();
    // SERVED BY UPKEEP FROM ITS FIRST SESSION, on its home site (10-30, k87-three: a page logged in and closed before its
    // upkeep job handed anything over — the node never knew the member, and adopted nothing with the page closed).
    // (Said in the node's trace either way — 10-30, k87-three: a session's member the node never served, and nothing
    // said whether it was ever enlisted.)
    let short = m[..6].iter().map(|b| format!("{b:02x}")).collect::<String>();
    if a.home != *app {
        upkeep_trace(h, &[format!("session [{short}]: not enlisted — another app's session (its home is another site)")]);
    } else if !upkeep_site(h, app) {
        upkeep_trace(h, &[format!("session [{short}]: not enlisted — this site is not the node's upkeep site")]);
    } else if upkeep_enlist(h, &m) {
        upkeep_trace(h, &[format!("session [{short}]: enlisted for upkeep")]);
    } else {
        return Answer::Refused(Why::NotSaved);
    }
    for sp in std::iter::once(None).chain(spaces_of(h, &m).into_iter().map(Some)) {
        walk_epochs(h, &m, &sp);
    }
    a.unlocked()
}

fn pin_ok(pin: &str) -> bool {
    (6..=64).contains(&pin.chars().count())
}

/// The member a PIN opens in the account named (`did`), counting a wrong PIN as a try at that account (before the answer
/// leaves: a crash never gives a free guess). `Err` is the answer to give instead.
/// NONE NAMED (the unnamed asks: a page that knows no `ForAccount`): the one account here, or no answer — which of several
/// a PIN is of is never said.
fn try_pin<H: Host>(h: &mut H, pin: &str, did: Option<[u8; 32]>) -> Result<Member, Answer> {
    let here = accounts(h);
    let did = match (did, &here[..]) {
        (Some(d), _) => d,
        (None, [one]) => *one,
        // Nothing held here yet: not a guess at anything (the page asks the earlier builds next).
        (None, []) => return Err(Answer::WrongPin { tries_left: MAX_TRIES }),
        (None, _) => return Err(Answer::Refused(Why::NameTheAccount)),
    };
    // (An account not held here — `Accounts` lists those that are: nothing to guess, nothing counted.)
    if !here.contains(&did) {
        return Err(Answer::WrongPin { tries_left: MAX_TRIES });
    }
    let t = tries(h, &did);
    if t >= MAX_TRIES {
        return Err(Answer::Locked);
    }
    match current(h, &did).filter(|a| a.pin == pin_hash(&did, pin)) {
        Some(a) => Ok(a),
        None => {
            if !h.set_secret(&tries_key(&did), &[t + 1]) {
                return Err(Answer::Refused(Why::NotSaved));
            }
            Err(if t + 1 >= MAX_TRIES { Answer::Locked } else { Answer::WrongPin { tries_left: MAX_TRIES - t - 1 } })
        }
    }
}

/// The account's seeds as a page brings them: `data`, or `names ‖ data` after a rotation (K8.7), or none. → `(data, names)`.
fn seeds_of(b: &[u8]) -> Option<(Option<[u8; 32]>, Option<[u8; 32]>)> {
    match b.len() {
        0 => Some((None, None)),
        32 => Some((b.try_into().ok(), None)),
        64 => Some((b[32..].try_into().ok(), b[..32].try_into().ok())),
        _ => None,
    }
}

/// One request from the web app `app` (the node's attested origin), answered. Pure over the host.
pub fn serve<H: Host>(h: &mut H, req: Request, app: [u8; 32]) -> Answer {
    match req {
        Request::ForAccount { did, ask, pin } => serve_for(h, ask.unnamed(pin), app, Some(did)),
        req => serve_for(h, req, app, None),
    }
}

/// `serve`, a PIN in it given for the account `picked` (`Request::ForAccount`; `None`: an ask that names none).
fn serve_for<H: Host>(h: &mut H, req: Request, app: [u8; 32], picked: Option<[u8; 32]>) -> Answer {
    use Answer::*;
    match req {
        Request::ForAccount { .. } => Refused(Why::Unreadable),
        Request::Provision { seed, did, pin, data } => {
            if !pin_ok(&pin) {
                return Refused(Why::BadPin);
            }
            // (`names ‖ data` — 64 bytes — after a rotation, K8.7; the one seed before.)
            let Some((data, names)) = seeds_of(&data) else { return Refused(Why::BadDataKey) };
            let pin = pin_hash(&did, &pin);
            let public = SigningKey::from_bytes(&seed).verifying_key().to_bytes();
            let existing = member(h, &public);
            // A NEW MEMBER OF AN ACCOUNT ALREADY HERE brings that account's data key (only its words give it), locked or
            // not: anyone else's would open under this account's name with a PIN of their own, and take its tries back.
            // (Nothing is said of the PIN: another account may have it — 12-24.)
            if existing.is_none() && h.get_secret(&[ACCOUNT_CHECK, &did[..]].concat()).is_some() && !names.or(data).is_some_and(|d| owns_account(h, &did, &d)) {
                return Refused(Why::NotTheAccount);
            }
            let a = match existing {
                // The key of a member here: a new PIN, the same DID and home.
                Some(a) if a.did != did => return Refused(Why::OtherDid),
                Some(a) => {
                    // A key file may bring no data key; one already held stays (and its names seed with it).
                    // (A 32-byte seed brings no names seed: the one held stays — 10-28 review.)
                    let (data, names) = if data.is_some() { (data, names.or(a.names)) } else { (a.data, a.names) };
                    Member { pin, data, names, ..a }
                }
                None => Member { seed, did, pin, home: app, data, names },
            };
            // The member before its PIN entry (which it takes from the account's member before it, whose PIN opens nothing
            // from then on): a crash between leaves the old PIN, never one that points at nothing. And the account's check: what its words prove on a locked node.
            if !h.set_secret(&[MEMBER, &public[..]].concat(), &a.encode())
                || !h.set_secret(&[PIN, &did[..]].concat(), &public)
                || !note_account(h, &a.did)
                || a.names_seed().is_some_and(|d| !h.set_secret(&[ACCOUNT_CHECK, &a.did[..]].concat(), &account_check(&d)))
            {
                return Refused(Why::NotSaved);
            }
            // (Its own key, or its account's words: this account's count starts again.)
            if !h.set_secret(&tries_key(&a.did), &[0]) {
                return Refused(Why::NotSaved);
            }
            open(h, &app, &a)
        }
        Request::MemberByWords { did, data } => {
            let proven = seeds_of(&data).and_then(|(data, names)| names.or(data)).is_some_and(|d| owns_account(h, &did, &d));
            match current(h, &did) {
                Some(a) if proven && a.home != app => Refused(Why::NotHome),
                Some(a) if proven => Handed { seed: a.seed, did: a.did, data: a.data },
                _ => Refused(Why::NotTheAccount),
            }
        }
        Request::Unlock { pin } => match try_pin(h, &pin, picked) {
            Ok(a) => open(h, &app, &a),
            Err(answer) => answer,
        },
        Request::Lock => {
            if h.set_secret(&session_name(&app), &[]) {
                LoggedOut
            } else {
                Refused(Why::NotSaved)
            }
        }
        Request::Who => match session(h, &app) {
            Some(a) => a.unlocked(),
            None => Refused(Why::NoSession),
        },
        Request::Handover { pin } => match try_pin(h, &pin, picked) {
            Err(answer) => answer,
            // The right PIN from another app is not a handover: that app never held this member.
            Ok(a) if a.home != app => Refused(Why::NotHome),
            Ok(a) => {
                if !try_back(h, &a.did) {
                    return Refused(Why::NotSaved);
                }
                Handed { seed: a.seed, did: a.did, data: a.data }
            }
        },
        // A Grant that needs the person goes through `serve_bytes` (a prompt); here only its immediate answers.
        Request::Grant { tables } => match grant(h, 0, &tables, app) {
            Ok(answer) => answer,
            Err(p) => {
                // Only `serve_bytes` can ask the person; a prompt made here is dropped with its pending record.
                h.set_secret(&[PENDING, &p.id.to_le_bytes()[..]].concat(), &[]);
                Refused(Why::NotGranted { table: tables.join(",") })
            }
        },
        Request::Grants => match session(h, &app) {
            None => Refused(Why::NoSession),
            Some(a) => Grants { list: grants(h, &a.public()).into_iter().filter(|(g, _)| a.home == app || *g == app).collect() },
        },
        Request::Revoke { app: whose, table } => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if a.home != app && whose != app {
                return Refused(Why::NotHome);
            }
            let member = a.public();
            let list: Vec<_> = grants(h, &member).into_iter().filter(|(g, t)| !(*g == whose && *t == table)).collect();
            if !h.set_secret(&grant_key(&member, &whose, &table), &[]) || !set_grants(h, &member, &list) {
                return Refused(Why::NotSaved);
            }
            Revoked
        }
        Request::MlsSave { space, state, epoch, secret } => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if a.home != app {
                return Refused(Why::NotHome);
            }
            let m = a.public();
            // Epoch secret first (held: indexed), then the state — the WRITING mark untouched (it moves only by
            // `EpochWrite`: a clean tree's generation — FOUNDATION "WHO RECEIVES IS DECIDED BY THE ONE WHO SEALS").
            if !hold_epoch(h, &m, space, epoch, &secret) || !h.set_secret(&in_space(MLS, &m, &space), &state) {
                return Refused(Why::NotSaved);
            }
            MlsSaved
        }
        Request::EpochKeep { space, epoch, secret } => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if a.home != app {
                return Refused(Why::NotHome);
            }
            // (HELD only — an earlier build's request kept answering: the writing mark moves by `EpochWrite` alone.)
            if !hold_epoch(h, &a.public(), space, epoch, &secret) {
                return Refused(Why::NotSaved);
            }
            MlsSaved
        }
        // A GENERATION IS HELD BY THE NODE ALONE (G2c 3c/3d, FOUNDATION "ONE PICTURE, ONE DECIDER"): a page holds none —
        // its space trees (3b), its history's keeping (3c: conversation.js `keepHistory`) and its account tree (3d:
        // members.js `keepGenerations`, `openMlsSealed`, keys.js's words escrows — now `AccountEscrowsOpen`) are gone.
        // REFUSED, held nothing, the mark untouched: a page's hold of a generation DEEPER than the mark cleared it (3a's
        // rule for a page's own key change), and the last page that held one — its history's — cleared the node's mark
        // for epochs the node held already (live k90-kick-closed run5, 11-30: "mark cleared by a page's deeper generation
        // 55634267"). (Kept for its index: every later variant's place. An earlier build's page sends it to its OWN build.)
        Request::EpochHold { .. } => Refused(Why::NodeOnly),
        // THE WORDS LOGIN's ESCROWS, opened and held by the identity (G2c 3d): each `g/<n>` of the account's tree that
        // opens with the words' encryption seed — the page hands the rows it read and the seed; it holds nothing itself.
        Request::AccountEscrowsOpen { enc, escrows } => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if a.home != app {
                return Refused(Why::NotHome);
            }
            let m = a.public();
            let mut n = 0u32;
            for (num, blob) in escrows {
                if num < FIRST_GENERATION {
                    continue;
                }
                let Some(secret) = open_with(&enc, &blob).and_then(|s| <[u8; 32]>::try_from(s).ok()) else { continue };
                if secret_in(h, &m, &None, num).is_none() {
                    if !hold_epoch(h, &m, None, num, &secret) {
                        return Refused(Why::NotSaved);
                    }
                    n += 1;
                }
            }
            EscrowsHeld { n }
        }
        // (Answered by the DELEGATE — `account_round::clean_channel`: it holds the groups' leaf check; the identity's
        // crate alone cannot judge it.)
        Request::AccountChannelClean { .. } => Refused(Why::NodeOnly),
        Request::Carried { done } => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if a.home != app {
                return Refused(Why::NotHome);
            }
            // (Only what the door asks carried is kept: a word on anything else is not this delegate's to take.)
            let carry = upkeep_carry(h);
            let mut kept: Vec<[u8; 32]> = h.get_secret(UPKEEP_CARRIED).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
            let n = kept.len();
            for id in done {
                if carry.iter().any(|c| c.id == id) && !kept.contains(&id) {
                    kept.push(id);
                }
            }
            if kept.len() != n && !h.set_secret(UPKEEP_CARRIED, &bincode::serialize(&kept).expect("ids encode")) {
                return Refused(Why::NotSaved);
            }
            let mut puts = Vec::new();
            let mut size = 0;
            for mut c in carry.into_iter().filter(|c| !kept.contains(&c.id)) {
                let Some(state) = h.get_secret(&upkeep_carry_state(&c.id)).filter(|s| !s.is_empty()) else { continue };
                c.state = state;
                if !puts.is_empty() && size + c.state.len() > CARRY_ANSWER_MAX {
                    break;
                }
                size += c.state.len();
                puts.push(c);
            }
            Carry { puts }
        }
        // THE WRITING MARK IS THE NODE's (G2c phase 3a): a page never sets it — refused, the mark as it was. (An earlier
        // build's page sends it to its OWN build, never this one: each build is its own delegate.)
        Request::EpochWrite { .. } => Refused(Why::NodeOnly),
        Request::Forget => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if a.home != app {
                return Refused(Why::NotHome);
            }
            let m = a.public();
            let latest = h.get_secret(&[EPOCH_LATEST, &m[..]].concat()).and_then(|b| b.try_into().ok()).map(u64::from_be_bytes);
            // The secrets first and the member last: a crash between leaves a member holding less, never keys nobody
            // can reach to forget.
            let mut ok = true;
            let _ = latest;
            for e in kept_epochs(h, &m, &None) {
                ok &= h.set_secret(&[EPOCH, &m[..], &e.to_be_bytes()].concat(), &[]);
            }
            ok &= h.set_secret(&in_space(EPOCH_INDEX, &m, &None), &[]) && h.set_secret(&in_space(EPOCH_WALKED, &m, &None), &[]);
            // Every other space's group too: its state and every epoch's secret.
            for sp in spaces_of(h, &m).into_iter().map(Some) {
                for e in kept_epochs(h, &m, &sp) {
                    ok &= h.set_secret(&[in_space(EPOCH, &m, &sp), e.to_be_bytes().to_vec()].concat(), &[]);
                }
                ok &= h.set_secret(&in_space(EPOCH_INDEX, &m, &sp), &[]) && h.set_secret(&in_space(EPOCH_WALKED, &m, &sp), &[]);
                ok &= h.set_secret(&in_space(EPOCH_LATEST, &m, &sp), &[]) && h.set_secret(&in_space(MLS, &m, &sp), &[]);
            }
            ok &= h.set_secret(&[SPACES, &m[..]].concat(), &[]);
            // Its UPKEEP too (audit 10-11: a forgotten member's rounds kept running): out of the members upkeep serves,
            // its space, witness and keeper mandates cleared.
            let rest: Vec<[u8; KEY_LEN]> = upkeep_members(h).into_iter().filter(|x| *x != m).collect();
            ok &= h.set_secret(UPKEEP_MEMBERS, &bincode::serialize(&rest).expect("members encode"))
                && h.set_secret(&of(UPKEEP_MANDATE, &m), &[])
                && h.set_secret(&[WITNESS_MANDATE, &m[..]].concat(), &[])
                && h.set_secret(&[KEEPER_MANDATE, &m[..]].concat(), &[]);
            for (g, t) in grants(h, &m) {
                ok &= h.set_secret(&grant_key(&m, &g, &t), &[]);
            }
            ok = ok
                && set_grants(h, &m, &[])
                && h.set_secret(&[EPOCH_LATEST, &m[..]].concat(), &[])
                && h.set_secret(&[MLS, &m[..]].concat(), &[])
                && h.set_secret(&[PIN, &a.did[..]].concat(), &[])
                && h.set_secret(&[MEMBER, &m[..]].concat(), &[])
                && h.set_secret(&session_name(&app), &[]);
            if ok {
                LoggedOut
            } else {
                Refused(Why::NotSaved)
            }
        }
        Request::HandoverKeys { pin } => match try_pin(h, &pin, picked) {
            Err(answer) => answer,
            Ok(a) if a.home != app => Refused(Why::NotHome),
            Ok(a) => {
                if !try_back(h, &a.did) {
                    return Refused(Why::NotSaved);
                }
                let m = a.public();
                let latest = h.get_secret(&[EPOCH_LATEST, &m[..]].concat()).and_then(|b| b.try_into().ok()).map(u64::from_be_bytes);
                let _ = latest;
                let epochs = kept_epochs(h, &m, &None)
                    .into_iter()
                    .filter_map(|e| Some((e, h.get_secret(&[EPOCH, &m[..], &e.to_be_bytes()].concat())?.try_into().ok()?)))
                    .collect();
                HandedKeys { mls: h.get_secret(&[MLS, &m[..]].concat()).filter(|s| !s.is_empty()), epochs }
            }
        },
        Request::HandoverSpaces { pin } => match try_pin(h, &pin, picked) {
            Err(answer) => answer,
            Ok(a) if a.home != app => Refused(Why::NotHome),
            Ok(a) => {
                if !try_back(h, &a.did) {
                    return Refused(Why::NotSaved);
                }
                let m = a.public();
                let spaces = spaces_of(h, &m)
                    .into_iter()
                    .map(|id| {
                        let sp = Some(id);
                        let epochs = kept_epochs(h, &m, &sp).into_iter().filter_map(|e| Some((e, secret_in(h, &m, &sp, e)?))).collect();
                        (id, h.get_secret(&in_space(MLS, &m, &sp)).filter(|s| !s.is_empty()), epochs)
                    })
                    .collect();
                HandedSpaces { spaces }
            }
        },
        Request::SpaceMember => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if a.home != app {
                return Refused(Why::NotHome);
            }
            let Some(data) = a.data else { return Refused(Why::NoDataKey) };
            let seed = space_member_seed(&data);
            let public = SigningKey::from_bytes(&seed).verifying_key().to_bytes();
            SpaceMember { seed, public, credential: space_member_credential(&a.did, &data, &public) }
        }
        Request::DeviceMember { fresh } => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if a.home != app {
                return Refused(Why::NotHome);
            }
            match device_seed(h, &a.public(), Some(fresh)) {
                Some(seed) => DeviceMember { seed },
                None => Refused(Why::NotSaved),
            }
        }
        Request::DataKeep { data } => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if a.home != app {
                return Refused(Why::NotHome);
            }
            if a.data.is_none() {
                return Refused(Why::NoDataKey);
            }
            match data_keep(h, a, data) {
                Some(b) => b.unlocked(),
                None => Refused(Why::NotSaved),
            }
        }
        Request::DataPending { data, seq } => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if a.home != app {
                return Refused(Why::NotHome);
            }
            if !h.set_secret(&of(DATA_PENDING, &a.public()), &bincode::serialize(&(data, seq)).expect("a pair encodes")) {
                return Refused(Why::NotSaved);
            }
            DataPendingIs { pending: Some((data, seq)) }
        }
        Request::DeviceCredKeep { cred } => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if a.home != app {
                return Refused(Why::NotHome);
            }
            match read_credential(&cred) {
                Some((did, _, node, _)) if did == a.did && node == a.public() => {}
                _ => return Refused(Why::NotThisKey),
            }
            let k = of(DEVICE_CRED, &a.public());
            if h.get_secret(&k).as_deref() != Some(&cred[..]) && !h.set_secret(&k, &cred) {
                return Refused(Why::NotSaved);
            }
            DeviceCred { cred: Some(cred) }
        }
        Request::DeviceCred => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if a.home != app {
                return Refused(Why::NotHome);
            }
            DeviceCred { cred: h.get_secret(&of(DEVICE_CRED, &a.public())).filter(|b| !b.is_empty()) }
        }
        Request::DataPendingRead => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if a.home != app {
                return Refused(Why::NotHome);
            }
            DataPendingIs { pending: h.get_secret(&of(DATA_PENDING, &a.public())).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok()) }
        }
        Request::DataOldKeep { old } => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if a.home != app {
                return Refused(Why::NotHome);
            }
            let m = a.public();
            let mut held: Vec<[u8; 32]> = h.get_secret(&of(DATA_OLD, &m)).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
            for s in old {
                if !held.contains(&s) && Some(s) != a.data {
                    held.push(s);
                }
            }
            if !h.set_secret(&of(DATA_OLD, &m), &bincode::serialize(&held).expect("seeds encode")) {
                return Refused(Why::NotSaved);
            }
            a.unlocked()
        }
        Request::HandoverNames { pin } => match try_pin(h, &pin, picked) {
            Err(answer) => answer,
            Ok(a) if a.home != app => Refused(Why::NotHome),
            Ok(a) => {
                if !try_back(h, &a.did) {
                    return Refused(Why::NotSaved);
                }
                let old: Vec<[u8; 32]> = h.get_secret(&of(DATA_OLD, &a.public())).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
                HandedNames { names: a.names.filter(|n| Some(*n) != a.data), old }
            }
        },
        Request::DeviceSeedKeep { seed } => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if a.home != app {
                return Refused(Why::NotHome);
            }
            // (A seed MINTED here — a page asked before the hand-over carried this one — gives way to it; one carried
            // before never does.)
            let m = a.public();
            let minted = h.get_secret(&of(DEVICE_MINTED, &m)).is_some_and(|b| b == [1]);
            match h.get_secret(&of(DEVICE, &m)).and_then(|b| <[u8; 32]>::try_from(b).ok()) {
                Some(kept) if kept != seed && !minted => Refused(Why::NotThisKey),
                Some(kept) if kept == seed => DeviceMember { seed: kept },
                _ if h.set_secret(&of(DEVICE, &m), &seed) && h.set_secret(&of(DEVICE_MINTED, &m), &[]) => DeviceMember { seed },
                _ => Refused(Why::NotSaved),
            }
        }
        Request::UpkeepWatch { inbox, seed, now } => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if a.home != app {
                return Refused(Why::NotHome);
            }
            if !upkeep_site(h, &app) {
                return Refused(Why::NotHome);
            }
            h.set_secret(UPKEEP_INBOX, &inbox);
            upkeep_stir(h, &seed);
            upkeep_set_clock(h, now);
            // SERVED by upkeep from its first page (K8.5: the account's tree is kept by the node whatever spaces it is in —
            // fx 10-27, an account in no space was never enlisted, and its node never placed a device).
            upkeep_enlist(h, &a.public());
            upkeep_status(h, Some(&a.public()))
        }
        Request::UpkeepCodes { bag, tail, idlog, sealed, piece, block, devices } => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if a.home != app {
                return Refused(Why::NotHome);
            }
            // The node-wide codes: the UPKEEP SITE's (another site may hand over the same codes, never others).
            let same = h.get_secret(UPKEEP_CODES_HASH).is_some_and(|x| x == upkeep_codes_hash(&bag, &tail, &idlog, &sealed, &piece, &block, &devices));
            if !same && !upkeep_site(h, &app) {
                return Refused(Why::NotHome);
            }
            let saved = h.set_secret(UPKEEP_BAG, &bag)
                && h.set_secret(UPKEEP_TAIL, &tail)
                && h.set_secret(UPKEEP_IDLOG, &idlog)
                && h.set_secret(UPKEEP_SEALED, &sealed)
                && h.set_secret(UPKEEP_PIECE, &piece)
                && h.set_secret(UPKEEP_BLOCK, &block)
                && h.set_secret(UPKEEP_DEVICES, &devices);
            if !saved {
                return Refused(Why::NotSaved);
            }
            h.set_secret(UPKEEP_CODES_HASH, &upkeep_codes_hash(&bag, &tail, &idlog, &sealed, &piece, &block, &devices));
            upkeep_status(h, Some(&a.public()))
        }
        Request::UpkeepMandate { me, spaces, spent: _ } => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if a.home != app {
                return Refused(Why::NotHome);
            }
            let m = a.public();
            // RETIRED (an empty mandate: the member moved to a newer build): its witness and keeper mandates cleared
            // too — this build never witnesses or keeps for it again (audit 10-11).
            if me.is_empty() && spaces.is_empty() && !(h.set_secret(&[WITNESS_MANDATE, &m[..]].concat(), &[]) && h.set_secret(&[KEEPER_MANDATE, &m[..]].concat(), &[])) {
                return Refused(Why::NotSaved);
            }
            // A space whose group upkeep moved since keeps upkeep's (newer) group until the page loads it.
            let held = upkeep_mandate(h, &m).map(|(_, s)| s).unwrap_or_default();
            let mut stale = Vec::new();
            let spaces: Vec<Mandate> = spaces
                .into_iter()
                .map(|m| match held.iter().find(|x| x.space == m.space) {
                    Some(x) if x.epoch > m.epoch => {
                        stale.push(m.space);
                        x.clone()
                    }
                    _ => m,
                })
                .collect();
            if !(upkeep_set_mandate(h, &m, &me, &spaces)
                && h.set_secret(&of(UPKEEP_STALE, &m), &bincode::serialize(&stale).expect("ids encode"))
                && upkeep_set_tick(h, &m))
            {
                return Refused(Why::NotSaved);
            }
            upkeep_status(h, Some(&m))
        }
        Request::AccountEpochSecrets { below } => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if a.home != app {
                return Refused(Why::NotHome);
            }
            EpochSecrets { epochs: account_mls_epochs(h, &a.public()).into_iter().filter(|(e, _)| *e < below).collect() }
        }
        Request::EpochSecrets { space, below } => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if a.home != app {
                return Refused(Why::NotHome);
            }
            EpochSecrets { epochs: epochs_below(h, &a.public(), space, below) }
        }
        Request::UpkeepAck { groups } => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if a.home != app {
                return Refused(Why::NotHome);
            }
            let m = a.public();
            for s in &groups {
                upkeep_set_moved(h, &m, s, false);
            }
            upkeep_status(h, Some(&m))
        }
        Request::Keep { name, ids } => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if a.home != app {
                return Refused(Why::NotHome);
            }
            if name.is_empty() || name.len() > KEPT_NAME {
                return Refused(Why::BadTable);
            }
            let m = a.public();
            let mut lists = upkeep_kept(h);
            let was = lists.iter().position(|(x, n, _)| *x == m && *n == name);
            let had = was.map_or(0, |i| lists[i].2 as usize);
            let heads = kept_heads(&name);
            let mut ids = ids;
            if name == KEPT_BAGS && !ids.is_empty() {
                let mut seen = std::collections::HashSet::new();
                ids.extend((0..had.div_ceil(KEPT_CHUNK)).flat_map(|i| upkeep_kept_chunk(h, &m, &name, i)));
                ids.retain(|id| seen.insert(*id));
                ids.truncate(KEPT_HEADS_MAX);
            }
            let others = lists.iter().filter(|l| !kept_heads(&l.1)).map(|l| l.2 as usize).sum::<usize>() - if heads { 0 } else { had };
            // (A list is kept whole or not at all: half a file kept is a file lost. One that no longer fits is let go.)
            let kept = !ids.is_empty() && if heads { ids.len() <= KEPT_HEADS_MAX } else { others + ids.len() <= KEPT_MAX };
            let ids = if kept { ids } else { Vec::new() };
            match was {
                Some(i) if !kept => drop(lists.remove(i)),
                Some(i) => lists[i].2 = ids.len() as u32,
                None if kept => lists.push((m, name.clone(), ids.len() as u32)),
                None => {}
            }
            // (The ids first, the list naming them last. Written only where they changed: a table kept again a day later
            // is mostly the same.)
            let n = ids.len().div_ceil(KEPT_CHUNK);
            for i in 0..n.max(had.div_ceil(KEPT_CHUNK)) {
                let part = ids[(i * KEPT_CHUNK).min(ids.len())..((i + 1) * KEPT_CHUNK).min(ids.len())].concat();
                let k = kept_key(&m, &name, i);
                if h.get_secret(&k).unwrap_or_default() != part && !h.set_secret(&k, &part) {
                    return Refused(Why::NotSaved);
                }
            }
            let b = bincode::serialize(&lists).expect("lists encode");
            if h.get_secret(UPKEEP_KEPT).as_deref() != Some(&b[..]) && !h.set_secret(UPKEEP_KEPT, &b) {
                return Refused(Why::NotSaved);
            }
            Kept { kept, all: (others + ids.len()) as u32, most: KEPT_MAX as u32 }
        }
        Request::FollowNow { now } => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if a.home != app {
                return Refused(Why::NotHome);
            }
            upkeep_set_clock(h, now);
            h.set_secret(UPKEEP_NOW, &a.public());
            upkeep_status(h, Some(&a.public()))
        }
        Request::FirstReads { said } => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if a.home != app {
                return Refused(Why::NotHome);
            }
            let mut wanted = upkeep_first(h);
            let said: Vec<([u8; 32], bool)> = said.into_iter().map(|(id, there)| (id, there.is_some())).filter(|(id, _)| wanted.contains(id)).collect();
            if !said.is_empty() {
                wanted.retain(|id| !said.iter().any(|(s, _)| s == id));
                upkeep_set_first(h, &wanted);
                h.set_secret(UPKEEP_FIRST_SAID, &bincode::serialize(&said).expect("a list encodes"));
            }
            FirstReads { wanted }
        }
        Request::Decide { space, stir, why } => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if a.home != app {
                return Refused(Why::NotHome);
            }
            let m = a.public();
            upkeep_stir(h, &stir);
            if !h.set_secret(UPKEEP_DECIDES, &(upkeep_decides(h) + 1).to_le_bytes()) || !h.set_secret(UPKEEP_DECIDE, &bincode::serialize(&(m, space, why)).expect("a decide encodes")) {
                return Refused(Why::NotSaved);
            }
            decided_for(h, &m, space)
        }
        Request::UpkeepStatus => upkeep_status(h, session(h, &app).map(|a| a.public()).as_ref()),
        Request::Accounts => Accounts { dids: accounts(h) },
        Request::Park { prior, dids } => {
            if park(h, prior, dids) {
                Parked { builds: parked(h) }
            } else {
                Refused(Why::NotSaved)
            }
        }
        Request::ParkedAccounts => Parked { builds: parked(h) },
        Request::Using { prior } => {
            if mark_in_use(h, prior) {
                InUse { priors: in_use(h) }
            } else {
                Refused(Why::NotSaved)
            }
        }
        Request::InUseBuilds => InUse { priors: in_use(h) },
        Request::UpkeepTrace => Trace { lines: upkeep_trace_lines(h) },
        Request::TokenSign { message } => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if a.home != app {
                return Refused(Why::NotHome);
            }
            if !SIGN_DOMAINS.iter().any(|d| message.starts_with(d)) {
                return Refused(Why::NotAnEntry);
            }
            if let Err(w) = token_place(h, &a.public(), &message) {
                return Refused(w);
            }
            Signed { sig: a.key().sign(&message).to_bytes().to_vec() }
        }
        Request::WitnessSign { chain, seq, entry, at } => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if a.home != app {
                return Refused(Why::NotHome);
            }
            if let Err(w) = witnessed(h, &a.public(), &chain, seq, &entry) {
                return Refused(w);
            }
            Signed { sig: a.key().sign(&witness_message(&chain, seq, &entry, at)).to_bytes().to_vec() }
        }
        Request::WitnessMandate { mandate } => match keep_mandate(h, app, WITNESS_MANDATE, &bincode::serialize(&mandate).expect("a mandate encodes")) {
            Ok(()) => WitnessMandated,
            Err(w) => Refused(w),
        },
        Request::HandoverWitnessed { pin } => match try_pin(h, &pin, picked) {
            Err(answer) => answer,
            Ok(a) if a.home != app => Refused(Why::NotHome),
            Ok(a) => {
                if !try_back(h, &a.did) {
                    return Refused(Why::NotSaved);
                }
                let m = a.public();
                let places = witnessed_places(h, &m)
                    .into_iter()
                    .filter_map(|(c, q)| {
                        let e: [u8; 32] = h.get_secret(&[WITNESSED, &m[..], &c[..], &q.to_le_bytes()].concat())?.try_into().ok()?;
                        Some((c, q, e))
                    })
                    .collect();
                HandedWitnessed { places }
            }
        },
        Request::WitnessedKeep { places } => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if a.home != app {
                return Refused(Why::NotHome);
            }
            let m = a.public();
            let mut kept = 0u32;
            for (c, q, e) in places.into_iter().take(WITNESSED_KEPT) {
                match witnessed(h, &m[..], &c, q, &e) {
                    Ok(()) => kept += 1,
                    // A place this build signed differently stays as it is.
                    Err(Why::Equivocation) => {}
                    Err(w) => return Refused(w),
                }
            }
            WitnessedKept { kept }
        }
        Request::KeeperMandate { mandate } => match keep_mandate(h, app, KEEPER_MANDATE, &bincode::serialize(&mandate).expect("a mandate encodes")) {
            Ok(()) => KeeperMandated,
            Err(w) => Refused(w),
        },
        Request::InboxKey => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            let Some(data) = a.data else { return Refused(Why::NoDataKey) };
            InboxKey { public: inbox_public(&data) }
        }
        Request::InboxOpen { items } => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if a.home != app {
                return Refused(Why::NotHome);
            }
            if a.data.is_none() {
                return Refused(Why::NoDataKey);
            }
            Opened { items: inbox_open(h, &a.public(), &items) }
        }
        Request::MlsLoad { space } => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if a.home != app {
                return Refused(Why::NotHome);
            }
            MlsState { state: h.get_secret(&in_space(MLS, &a.public(), &space)).filter(|s| !s.is_empty()) }
        }
        Request::TableKeyAt { table, epoch, space } => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if !table_ok(&table) {
                return Refused(Why::BadTable);
            }
            let m = a.public();
            // Another space's tables: the home site (spaces are the person's, not a site's, and not granted per table).
            let may = if space.is_some() {
                a.home == app
            } else {
                a.home == app || granted(h, &m, &app, &table) || (with_any_grant(&table) && grants(h, &m).iter().any(|(g, _)| *g == app))
            };
            if !may {
                return Refused(Why::NotGranted { table });
            }
            let asked = epoch;
            let epoch = match epoch.or_else(|| latest_in(h, &m, &space)) {
                Some(e) => e,
                None => return Refused(Why::NoEpoch),
            };
            match secret_in(h, &m, &space, epoch) {
                Some(secret) => TableKeyAt { epoch, key: epoch_table_key(&secret, &table) },
                None => {
                    // (A SPACE's epoch this member was never given — its HISTORY: noted for the node's history step,
                    // which asks the space's members for it. G2c 3c: the page asked, re-asked and kept it itself.)
                    if let (Some(sp), Some(e)) = (space, asked) {
                        note_key_missing(h, &m, sp, e);
                    }
                    Refused(Why::NoEpoch)
                }
            }
        }
        Request::TableKey { table, gen } => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            if !table_ok(&table) {
                return Refused(Why::BadTable);
            }
            let member = a.public();
            let may = a.home == app
                || granted(h, &member, &app, &table)
                || (with_any_grant(&table) && grants(h, &member).iter().any(|(g, _)| *g == app));
            if !may {
                return Refused(Why::NotGranted { table });
            }
            // Every table's key is the NAMES seed's: it never moves (K8.7 — the account's channel too: what is secret in it
            // is sealed row by row — escrows to the words, `k/` to a generation — and a rotation in the middle must still
            // open the channel it is moving). THE KEY STORE (`KEYSTORE`: the saved trees, their leaf secrets) the DATA
            // seed's: it is what a group's own state is saved in, so it cannot wait on a generation, and a device removed
            // — holding the names seed for ever — reads nothing saved after (10-28 review).
            let Some(seed) = a.table_seed(&table) else { return Refused(Why::NoDataKey) };
            TableKey { key: table_key(&seed, &table, gen) }
        }
        Request::Sign { params, seq, value_hash, space, table: named } => {
            let Some(a) = session(h, &app) else { return Refused(Why::NoSession) };
            let Some(p) = Params::parse(&params) else { return Refused(Why::BadParams) };
            // One of the account's tables, by a site the person allowed: this node's own FEED of it (the member's key),
            // or the account's shared tail (its data key; the account's ordering until it moves onto the feeds).
            let own = a.key();
            // An EPOCH's log, by the home site: signed with the key of an epoch whose secret this member holds.
            let epoch_log = || -> Option<SigningKey> {
                if a.home != app {
                    return None;
                }
                let m = a.public();
                kept_epochs(h, &m, &space).into_iter().rev().find_map(|e| {
                    let secret = secret_in(h, &m, &space, e)?;
                    let k = epoch_log_key(&secret);
                    matches!(&p.authority, Authority::One(v) if *v == k.verifying_key()).then_some(k)
                })
            };
            // A ROTATION under way here (K8.7): its new data key signs the tables it moves, before it is kept.
            let pending = h.get_secret(&of(DATA_PENDING, &a.public())).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize::<([u8; 32], u32)>(&b).ok()).map(|(d, _)| SigningKey::from_bytes(&d));
            let key = match &p.authority {
                Authority::One(v) if *v == own.verifying_key() => own,
                Authority::One(v) if a.home == app && pending.as_ref().is_some_and(|k| k.verifying_key() == *v) => pending.expect("checked"),
                // A space's feed: the DID's writer (the same on every device of the account).
                Authority::One(v) if space.is_some() && a.data.is_some_and(|d| space_writer(&d).verifying_key() == *v) => space_writer(&a.data.expect("checked")),
                Authority::One(v) if a.data_key().is_some_and(|d| d.verifying_key() == *v) => a.data_key().expect("checked"),
                _ => match epoch_log() {
                    Some(k) => k,
                    None => return Refused(if a.data_key().is_none() { Why::NoDataKey } else { Why::NotThisKey }),
                },
            };
            let Some(label) = p.label.strip_prefix(TABLE).and_then(|t| std::str::from_utf8(t).ok()) else {
                return Refused(Why::NotATable);
            };
            // A BLINDED label (`~…`): the name it stands for, given, must blind to it under the table's key (a space's
            // from its id; the account's from its data key) — then the grant is the name's.
            let table: &str = if label.starts_with('~') {
                let Some(name) = named.as_deref().filter(|t| table_ok(t)) else { return Refused(Why::NotATable) };
                let tk = match space {
                    Some(sp) => space_table_key(&sp, name),
                    // (The seed its key comes from — `table_seed`, `TableKey`'s: the key store's the data seed's.)
                    None => match a.table_seed(name) {
                        Some(d) => table_key(&d, name, 0),
                        None => return Refused(Why::NoDataKey),
                    },
                };
                if blind_name(&tk, name) != label {
                    return Refused(Why::NotATable);
                }
                name
            } else if table_ok(label) {
                label
            } else {
                return Refused(Why::NotATable);
            };
            let member = a.public();
            let may = if table == CATALOG {
                a.home == app || grants(h, &member).iter().any(|(g, _)| *g == app)
            } else if table == MEMBERS || space.is_some() {
                // The account's members, and another space's tables: the home site.
                a.home == app
            } else {
                granted(h, &member, &app, table)
            };
            if !may {
                return Refused(Why::NotGranted { table: table.into() });
            }
            match guarded(h, &p.hash, seq, &value_hash) {
                Ok(()) => {
                    // (A STEP THIS IDENTITY SIGNED for a page: the node's copy of that contract, held from the page's
                    // word, is behind it — let go in this request, `upkeep_take_page_signed`; G2c 3b.)
                    note_page_signed(h, &params);
                    Signed { sig: key.sign(&p.signed_message(false, seq, &value_hash)).to_bytes().to_vec() }
                }
                Err(why) => Refused(why),
            }
        }
    }
}

/// THE FORK GUARD of a tail (`GUARD ‖ its params' hash` → the last step signed: `seq ‖ value hash`): a step at or below
/// it is signed only if it is that same step — never two different steps at one place, by a page or by upkeep.
fn guarded<H: Host>(h: &mut H, params_hash: &[u8], seq: u64, value_hash: &[u8]) -> Result<(), Why> {
    let guard = [GUARD, params_hash].concat();
    if let Some(g) = h.get_secret(&guard) {
        // Only this code writes a guard; one it cannot read signs nothing (u64::MAX: nothing is above it).
        let (last_seq, last_hash) = match g.split_at_checked(8) {
            Some((s, v)) if v.len() == HASH_LEN => (u64::from_le_bytes(s.try_into().unwrap_or([0xff; 8])), v),
            _ => (u64::MAX, &[][..]),
        };
        let same = seq == last_seq && last_hash == value_hash;
        if !same && seq <= last_seq {
            return Err(Why::WouldFork { last_seq });
        }
    }
    let mut g = seq.to_le_bytes().to_vec();
    g.extend_from_slice(value_hash);
    if !h.set_secret(&guard, &g) {
        return Err(Why::NotSaved);
    }
    Ok(())
}

/// THE LAST STEP THIS IDENTITY SIGNED of a tail (`params`): its seq — by a page or by upkeep (the fork guard's record).
/// `None`: none signed here. (The node's picture: its own feed read below it holds less than this identity wrote.)
pub fn signed_seq<H: Host>(h: &H, params: &[u8]) -> Option<u64> {
    let p = Params::parse(params)?;
    let g = h.get_secret(&[GUARD, &p.hash[..]].concat())?;
    Some(u64::from_le_bytes(g.get(..8)?.try_into().ok()?))
}

/// …and that step as the fork guard records it: `seq ‖ value hash` (the tail's summary of it — `tail::landed`).
pub fn signed_summary<H: Host>(h: &H, params: &[u8]) -> Option<Vec<u8>> {
    let p = Params::parse(params)?;
    h.get_secret(&[GUARD, &p.hash[..]].concat()).filter(|g| g.len() > 8)
}

/// UPKEEP's BEEKEM MEMBER for a member held here: its account's space member seed (`space_member_seed`, the page's
/// `SpaceMember` too) — `None`: the account's data key is not held on this node.
pub fn upkeep_space_member<H: Host>(h: &H, member: &[u8; KEY_LEN]) -> Option<[u8; 32]> {
    Some(space_member_seed(&member_(h, member)?.data?))
}

/// UPKEEP's KEY in a space: the member's own (a page writes a space's feeds under it: `space.self`) — `None`: no such
/// member held here.
pub fn upkeep_space_writer<H: Host>(h: &H, member: &[u8; KEY_LEN]) -> Option<[u8; 32]> {
    Some(member_(h, member)?.public())
}
fn member_<H: Host>(h: &H, public: &[u8]) -> Option<Member> {
    member(h, public)
}

/// UPKEEP SIGNS a step of one of the member's SPACE feeds with no page open: the member's own key, through the
/// same fork guard as a page's signing (neither ever signs a step the other signed differently).
pub fn upkeep_sign_space<H: Host>(h: &mut H, member: &[u8; KEY_LEN], params: &[u8], seq: u64, value_hash: &[u8; 32]) -> Result<[u8; 64], String> {
    // The member's own key: what a page signs a space's feed with (`Request::Sign`: `own`).
    let key = member_(h, member).ok_or("no such member held here")?.key();
    let p = Params::parse(params).ok_or("not a tail's params")?;
    if !matches!(&p.authority, Authority::One(v) if *v == key.verifying_key()) {
        return Err("not one of the member's space feeds".into());
    }
    guarded(h, &p.hash, seq, value_hash).map_err(|w| format!("{w:?}"))?;
    Ok(key.sign(&p.signed_message(false, seq, value_hash)).to_bytes())
}

/// UPKEEP's ACCOUNT (K8.5): the member's DID and its account's DATA seed — what the account's channel is opened and
/// signed with. `None`: no such member, or the data key not held here.
pub fn upkeep_account<H: Host>(h: &H, member: &[u8; KEY_LEN]) -> Option<([u8; 32], [u8; 32])> {
    let m = member_(h, member)?;
    Some((m.did, m.data?))
}

/// THE PRE-TREE HISTORY (K8.6 keeps it — migration needs it, and it needs no MLS code): a device's SIGNER SEED read
/// from a saved MLS state (`CWMS`, then the signer's secret, length-prefixed) — the key its credential names.
pub fn mls_signer_seed(state: &[u8]) -> Option<[u8; 32]> {
    mls_state_field(state, 0)?.get(..32)?.try_into().ok()
}
/// …and its CREDENTIAL (the third field: the one the devices contract takes — its node, its signer's key, signed by
/// an owner key): what a device from before the tree carries into the devices list (`keys.ready`). None for a state
/// that says it was REMOVED from the group (the byte after the four fields): a device put out never carries itself back.
pub fn mls_credential(state: &[u8]) -> Option<Vec<u8>> {
    let removed = mls_state_rest(state, 4)?.first() == Some(&1);
    mls_state_field(state, 2).map(<[u8]>::to_vec).filter(|c| !c.is_empty() && !removed)
}
/// The `i`th length-prefixed field of a saved MLS state (`CWMS`: signer secret, signer public, credential, store; then
/// the removed byte and the key packages).
fn mls_state_field(state: &[u8], i: usize) -> Option<&[u8]> {
    let b = mls_state_rest(state, i)?;
    let (n, r) = b.split_at_checked(4)?;
    r.get(..u32::from_le_bytes(n.try_into().ok()?) as usize)
}
/// What follows the first `i` length-prefixed fields of a saved MLS state.
fn mls_state_rest(state: &[u8], i: usize) -> Option<&[u8]> {
    let mut b = state.strip_prefix(b"CWMS")?;
    for _ in 0..i {
        let (n, r) = b.split_at_checked(4)?;
        b = r.get(u32::from_le_bytes(n.try_into().ok()?) as usize..)?;
    }
    Some(b)
}
/// THIS DEVICE's MEMBER SEED in the account's tree (K8.6), kept per member: its account MLS state's signer FIRST, where
/// it holds one (its credential names that key); else the one kept here; else `fresh`, kept as it — MINTED (marked:
/// `DeviceSeedKeep` replaces a minted one with the seed the member moved from). None given: none.
/// (10-29, live v452: the owner's MLS-era device was asked for its seed on a new build before the hand-over carried its
/// MLS state; a fresh seed was kept and won over the signer's — never placed again, every account write refused.)
const DEVICE: &[u8] = b"identity_device/";
const DEVICE_MINTED: &[u8] = b"identity_device_minted/";
fn device_seed<H: Host>(h: &mut H, m: &[u8; KEY_LEN], fresh: Option<[u8; 32]>) -> Option<[u8; 32]> {
    if let Some(s) = upkeep_device_seed(h, m) {
        return Some(s);
    }
    let s = fresh?;
    (h.set_secret(&of(DEVICE, m), &s) && h.set_secret(&of(DEVICE_MINTED, m), &[1])).then_some(s)
}
/// UPKEEP's DEVICE SEED (K8.6): as a page's `DeviceMember` gives it, never minting one.
pub fn upkeep_device_seed<H: Host>(h: &H, m: &[u8; KEY_LEN]) -> Option<[u8; 32]> {
    h.get_secret(&in_space(MLS, m, &None))
        .filter(|s| !s.is_empty())
        .and_then(|st| mls_signer_seed(&st))
        .or_else(|| h.get_secret(&of(DEVICE, m)).and_then(|b| <[u8; 32]>::try_from(b).ok()))
}

/// THE NEW DATA SEED kept for a member (K8.7 — `DataKeep`, the page's; `upkeep_data_keep`, the node's): its names seed
/// stays, the seed replaced is kept (`DATA_OLD`). `None`: not saved.
fn data_keep<H: Host>(h: &mut H, a: Member, data: [u8; 32]) -> Option<Member> {
    let Some(was) = a.data else { return Some(a) };
    if was == data {
        return Some(a);
    }
    let m = a.public();
    let mut old: Vec<[u8; 32]> = h.get_secret(&of(DATA_OLD, &m)).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    old.push(was);
    let b = Member { data: Some(data), names: a.names_seed(), ..a };
    // (A rotation begun here is finished: kept last — `DataKeep` is its commit — no longer pending.)
    (h.set_secret(&of(DATA_OLD, &m), &bincode::serialize(&old).expect("seeds encode")) && h.set_secret(&[MEMBER, &m[..]].concat(), &b.encode()) && h.set_secret(&of(DATA_PENDING, &m), &[])).then_some(b)
}
/// UPKEEP's NAMES SEED (K8.7: every table's key — the account's channel's too).
pub fn upkeep_names<H: Host>(h: &H, m: &[u8; KEY_LEN]) -> Option<[u8; 32]> {
    member_(h, m)?.names_seed()
}
/// UPKEEP's DATA SEED moved (K8.7: the node read the rotated seed from the account's channel, with every page closed).
pub fn upkeep_data_keep<H: Host>(h: &mut H, m: &[u8; KEY_LEN], data: [u8; 32]) -> bool {
    let w = upkeep_wakeups(h);
    member_(h, m).is_some_and(|a| data_keep(h, a, data).is_some()) && h.set_secret(&of(DATA_ADOPTED, m), format!("data key adopted by the node at wake-up {w}").as_bytes())
}
/// `DATA_ADOPTED ‖ member` → when the NODE adopted a rotated data key itself (K8.7), every page closed.
pub const DATA_ADOPTED: &[u8] = b"identity_data_adopted/";

/// The account tree's round as it last went for a member (`upkeep_status`'s `account_tree`).
pub const ACCOUNT_TREE_LAST: &[u8] = b"identity_account_tree/last/";
pub fn upkeep_account_tree_said<H: Host>(h: &mut H, m: &[u8; KEY_LEN], said: &str) {
    // (The SAME reason again — a member whose round cannot start, asked every wake-up — said once, not written every
    // wake-up: R7, an idle account costs nothing. 11-04, the cost gate: 10 accounts, 10 writes and 10 trace lines a
    // wake-up for nothing that changed.)
    if h.get_secret(&of(ACCOUNT_TREE_LAST, m)).is_some_and(|v| v.ends_with(format!(": {said}").as_bytes())) {
        return;
    }
    let w = upkeep_wakeups(h);
    h.set_secret(&of(ACCOUNT_TREE_LAST, m), format!("wake-up {w}: {said}").as_bytes());
    // (In the node's debug trace too, by member — 10-30: the account round's every word lived only in this one slot.)
    upkeep_trace(h, &[format!("account [{}]: {said}", m[..6].iter().map(|b| format!("{b:02x}")).collect::<String>())]);
}

/// UPKEEP SIGNS a step of the ACCOUNT's CHANNEL with no page open (K8.5: its tree's operations, leaves and escrows):
/// the account's DATA key — what a page signs the channel with — through the same fork guard as every signing. Only a
/// tail whose authority is that key.
pub fn upkeep_sign_channel<H: Host>(h: &mut H, member: &[u8; KEY_LEN], params: &[u8], seq: u64, value_hash: &[u8; 32]) -> Result<[u8; 64], String> {
    let key = member_(h, member).ok_or("no such member held here")?.data_key().ok_or("the account's data key is not held here")?;
    let p = Params::parse(params).ok_or("not a tail's params")?;
    if !matches!(&p.authority, Authority::One(v) if *v == key.verifying_key()) {
        return Err("not the account's channel".into());
    }
    guarded(h, &p.hash, seq, value_hash).map_err(|w| format!("{w:?}"))?;
    Ok(key.sign(&p.signed_message(false, seq, value_hash)).to_bytes())
}
/// UPKEEP SIGNS a step of a table MOVED TO A ROTATION's NEW DATA KEY (K8.7 — the node's mover, `account_round::
/// move_shared`; a page's `Sign` with the pending key before): the seed this member's rotation holds PENDING here
/// (`DataPending`), through the same fork guard. Only a tail whose authority is that key.
pub fn upkeep_sign_pending<H: Host>(h: &mut H, member: &[u8; KEY_LEN], params: &[u8], seq: u64, value_hash: &[u8; 32]) -> Result<[u8; 64], String> {
    let (seed, _) = data_pending(h, member).ok_or("no rotation pending here")?;
    let key = SigningKey::from_bytes(&seed);
    let p = Params::parse(params).ok_or("not a tail's params")?;
    if !matches!(&p.authority, Authority::One(v) if *v == key.verifying_key()) {
        return Err("not a table of the rotation's new key".into());
    }
    guarded(h, &p.hash, seq, value_hash).map_err(|w| format!("{w:?}"))?;
    Ok(key.sign(&p.signed_message(false, seq, value_hash)).to_bytes())
}

/// A question for the person, which the node itself shows (the delegate entry turns it into `RequestUserInput`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Prompt {
    pub id: u32,
    pub message: String,
    pub choices: Vec<String>,
}

/// What a message comes to: an answer for the page now, or a question for the person first.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Out {
    Answer(Vec<u8>),
    Ask(Prompt),
}

pub const ALLOW: &str = "Allow";
pub const DENY: &str = "Don't allow";

/// A grant: answered at once (all held already, or refused), or `Err(prompt)` naming the ones not held, with the
/// request kept until the answer.
fn grant<H: Host>(h: &mut H, page_id: u32, tables: &[String], app: [u8; 32]) -> Result<Answer, Prompt> {
    let Some(a) = session(h, &app) else { return Ok(Answer::Refused(Why::NoSession)) };
    if tables.is_empty() || tables.len() > MAX_GRANT || !tables.iter().all(|t| table_ok(t)) {
        return Ok(Answer::Refused(Why::BadTable));
    }
    let member = a.public();
    let missing: Vec<String> = tables.iter().filter(|t| !granted(h, &member, &app, t)).cloned().collect();
    if missing.is_empty() {
        return Ok(Answer::Granted { tables: tables.to_vec() });
    }
    // The site the person made this member with (its home) is their own choice of app: granted without a prompt.
    if a.home == app {
        return Ok(record_grants(h, &member, app, &missing, tables));
    }
    let id = h.get_secret(PROMPTS).and_then(|b| b.try_into().ok()).map_or(0, u32::from_le_bytes).wrapping_add(1);
    let pending = [&page_id.to_le_bytes()[..], &member, &app, missing.join(",").as_bytes()].concat();
    if !h.set_secret(PROMPTS, &id.to_le_bytes()) || !h.set_secret(&[PENDING, &id.to_le_bytes()[..]].concat(), &pending) {
        return Ok(Answer::Refused(Why::NotSaved));
    }
    Err(Prompt {
        id,
        message: format!(
            "Allow this app to read and write your {} on this node? It is your account’s data, the same in every app you allow.",
            names(&missing)
        ),
        choices: vec![ALLOW.into(), DENY.into()],
    })
}

/// "“notes”", "“notes” and “pins”", "“a”, “b” and “c”".
fn names(tables: &[String]) -> String {
    let quoted: Vec<String> = tables.iter().map(|t| format!("“{t}”")).collect();
    match quoted.split_last() {
        Some((last, [])) => last.clone(),
        Some((last, rest)) => format!("{} and {last}", rest.join(", ")),
        None => String::new(),
    }
}

/// Record `missing` as granted; answer with all of `asked`.
fn record_grants<H: Host>(h: &mut H, member: &[u8; KEY_LEN], app: [u8; 32], missing: &[String], asked: &[String]) -> Answer {
    for t in missing {
        if let Answer::Refused(why) = record_grant(h, member, app, t) {
            return Answer::Refused(why);
        }
    }
    Answer::Granted { tables: asked.to_vec() }
}

fn record_grant<H: Host>(h: &mut H, member: &[u8; KEY_LEN], app: [u8; 32], table: &str) -> Answer {
    let mut list = grants(h, member);
    if !list.iter().any(|(g, t)| *g == app && t == table) {
        list.push((app, table.into()));
    }
    if h.set_secret(&grant_key(member, &app, table), &[1]) && set_grants(h, member, &list) {
        Answer::Granted { tables: vec![table.into()] }
    } else {
        Answer::Refused(Why::NotSaved)
    }
}

/// The person's answer to prompt `id`: the grant is recorded on "Allow", and the page that asked is answered (under
/// its own request id). A prompt nobody is waiting on is ignored.
pub fn serve_answer<H: Host>(h: &mut H, id: u32, choice: &[u8]) -> Option<Vec<u8>> {
    let name = [PENDING, &id.to_le_bytes()[..]].concat();
    let p = h.get_secret(&name).filter(|p| p.len() > 4 + KEY_LEN + 32)?;
    h.set_secret(&name, &[]);
    let page_id = u32::from_le_bytes(p[..4].try_into().ok()?);
    let member: [u8; KEY_LEN] = p[4..4 + KEY_LEN].try_into().ok()?;
    let app: [u8; 32] = p[4 + KEY_LEN..4 + KEY_LEN + 32].try_into().ok()?;
    let tables: Vec<String> = String::from_utf8(p[4 + KEY_LEN + 32..].to_vec()).ok()?.split(',').map(String::from).collect();
    let answer = if choice == ALLOW.as_bytes() {
        record_grants(h, &member, app, &tables, &tables)
    } else {
        Answer::Refused(Why::Denied)
    };
    Some(encode_answer(page_id, &answer))
}

/// THE GATE, then the whole message: `app` is the web app the node attests, or `None` for any caller it does not
/// (unattested, or another delegate), which is answered nothing but a refusal. An unreadable request is answered under
/// id 0.
pub fn serve_bytes<H: Host>(h: &mut H, payload: &[u8], app: Option<[u8; 32]>) -> Out {
    Out::Answer(match (decode_request(payload), app) {
        // THE NODE's DEBUG TRACE to a client with no app origin — a tool on the node's own (local) socket: read-only lines
        // of what the node did (10-30: read without a page, whose opening would itself change what is traced).
        (Some((id, Request::UpkeepTrace)), None) => encode_answer(id, &serve(h, Request::UpkeepTrace, [0; 32])),
        (Some((id, _)), None) => encode_answer(id, &Answer::Refused(Why::NotAttested)),
        (None, _) => encode_answer(0, &Answer::Refused(Why::Unreadable)),
        (Some((id, Request::Grant { tables })), Some(app)) => match grant(h, id, &tables, app) {
            Ok(answer) => encode_answer(id, &answer),
            Err(prompt) => return Out::Ask(prompt),
        },
        (Some((id, req)), Some(app)) => encode_answer(id, &serve(h, req, app)),
    })
}

#[cfg(test)]
mod tests;
