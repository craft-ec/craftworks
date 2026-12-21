//! THE NODE's DOOR (FOUNDATION §3 R7): every read a round makes goes through here — read once, then followed, as the
//! page's door (§2 R6).
//!
//! - A contract that can change (`Io::Get { subscribe: true }`) is GOT and SUBSCRIBED ONCE; its state is HELD; a
//!   notification's new state replaces it (`notified`). Asked again, a held one is ANSWERED HERE — no GET.
//! - A content-addressed read (`subscribe: false`: a tree block, a file piece) is held once got; one NOT THERE is
//!   answered here until the door's one backoff (1, 2, 4, then every 8 wake-ups) is due.
//! - A contract found NOT THERE is not remembered here, and NOT ASKED AGAIN by the door: what lists it is written only
//!   once it is made (§2 R5), so its round DECIDES IT ABSENT at once and asks again only when its listing moved
//!   (`upkeep::absent_of`) — one GET per listing state.
//! - WITH A PAGE OF THIS NODE OPEN NOTHING IS READ FROM THE NETWORK HERE: every read the door would send is the PAGE's,
//!   which hands the STATE back (`page_open`, §2 "THE PAGE READS FIRST") — a delegate's GET parks it as long as the
//!   operation lasts, found or not, the page's requests queued behind. A subscription it needs then is taken at the
//!   next wake-up with no page open (`woke`).
//! - A read already asked is not asked twice: its answer reaches every round (R2).
//! - THE BUDGET: freenet 0.2.146 allows a delegate's unprompted runs 300 network operations a minute, and answers a
//!   GET it refuses as NOT THERE (`state: None`) — so the door never spends past `BUDGET` a wake-up (a GET and its
//!   SUBSCRIBE are two); the rest are kept WANTED and asked at the next wake-up (`woke`).
//!
//! Kept in the secrets: each id's entry (`door/e/<id>`), each held state (`door/h/<id>`), the wanted ids, the in-flight
//! ids, the held blocks in order (at most `BLOCKS`: the oldest let go), and this wake-up's spend.

use crate::upkeep::{Io, Reply};
use craftworks_identity::{self as identity, Host};
use serde::{Deserialize, Serialize};

/// Operations a WAKE-UP (~60 s): two wake-ups inside one of freenet's minutes still spend under its 300.
pub const BUDGET: u32 = 140;
/// Content-addressed states held at most (the oldest let go: read again when wanted).
pub const BLOCKS: usize = 2048;
/// A not-there content-addressed read: asked again after 1, 2, 4, then every `AGAIN_MAX` wake-ups.
pub const AGAIN_MAX: u64 = 8;
/// An ask unanswered this many wake-ups is let go (asked again when wanted) — `upkeep::STUCK`'s.
const LOST: u64 = crate::upkeep::STUCK;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
enum S {
    /// Known (content-addressed, said by its round), not asked yet.
    New,
    /// Asked at this wake-up, not answered yet.
    Asked(u64),
    /// Held (its state in `door/h/<id>`).
    Held,
    /// Content-addressed, not there: the last answer so at wake-up `at` (how many in a row: `Entry::misses`).
    Gone { at: u64 },
    /// A READ waiting on the page's word since wake-up `at` (THE PAGE READS FIRST: a page is open).
    Page { at: u64 },
    /// A read that waited on the page let go to the network: no page is open any more (nobody's requests wait behind it).
    Go,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
struct Entry {
    s: S,
    /// A contract that can change (got subscribed).
    follows: bool,
    /// Its subscription taken (`subscribed` ok): a held copy is current.
    subscribed: bool,
    /// Content-addressed: answers NOT THERE in a row (the backoff's step) — kept across an ask again.
    misses: u32,
    /// DECLARED content-addressed by its round (`content_addressed`: a tree block, a file piece) — never followed,
    /// whatever an ask says. Every other entry is a contract that CAN CHANGE, followed once any ask subscribes it
    /// (k95-long-tree on 81eec94: the account's key log and card, first asked unsubscribed — the member not followed yet
    /// — were held as content-addressed for good, every later `+sub` ask answered from the copy).
    fixed: bool,
    /// SAID TO CHANGE by its round (`can_change`) though read unsubscribed (a member not followed: "read, not followed"):
    /// never held as content-addressed — its copy answered only while current (a page open, nothing known to change it),
    /// read again otherwise.
    mutable: bool,
    /// What following it is WORTH (`Worth`, as its round declared it; 0 — a decision input — undeclared).
    worth: u8,
}

const E: &[u8] = b"door/e/";
const H: &[u8] = b"door/h/";
const WANTED: &[u8] = b"door/wanted";
const ASKED: &[u8] = b"door/asked";
const HELD_BLOCKS: &[u8] = b"door/blocks";
const SPENT: &[u8] = b"door/spent";
const GONE: &[u8] = b"door/gone";
/// Contracts that can change, HELD from the page's word with no subscription: subscribed at the next wake-up with no
/// page open (`woke`).
const LATER: &[u8] = identity::UPKEEP_PAGE_HELD;
// A COPY HELD FROM THE PAGE's WORD (no subscription: nothing notifies it) IS CURRENT UNTIL WHAT CHANGES IT IS KNOWN
// (G2c 3b — no count, no clock): THIS IDENTITY SIGNED A STEP OF IT (a page's `Sign` — `identity::upkeep_take_page_signed`,
// let go in the page's request: `page_signed`; the node's own write lets its copy go as it passes, `issue`); THE PAGE's
// TREE HELD A GENERATION THIS NODE DID NOT (`identity::upkeep_take_page_ahead`: the page read what the node's copies may
// lack — every page copy let go, `page_ahead`); A ROUND FOUND IT BEHIND (`picture`: behind a state this node read, or
// below a step its identity signed — read again at once, `picture::reread`); A SHORT SPACE PICTURE of it
// (`let_go_page_copies`); or THE PAGE GONE (subscribed at the next wake-up, `LATER`). Before (3a): trusted for 16 of the
// page's `Decide`s (`SAID_FOR`, a tuned number) — live k95-long-tree on 16c3391, 11-29: the page's 31 key changes asked
// no `Decide`, so the account's channel copy stayed at seq 7 below seq 77 this identity signed; read again, its flushed
// tree (a block a `Decide`) ran past the 16 and the channel was let go again mid-read, every write refused.
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (G2c 3b): nothing the page did lets a copy go (neither its signed steps nor its tree ahead).
    pub(crate) static NO_AHEAD: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (k95-long-tree on 81eec94): an entry's first ask decides for good whether it is followed —
    /// one made unsubscribed is held as content-addressed, every later `+sub` ask answered from its copy.
    pub(crate) static HELD_FOR_GOOD: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (G2c 3a.3): a page's word on a copy held from it taken for nothing (`page_changed`) — the
    /// copy current until this identity's own steps said otherwise, as on 6b53227.
    pub(crate) static NO_PAGE_FOLLOW: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (09084ec's door): a read's entry alone says it waits — listed or not.
    pub(crate) static UNLISTED_WAITS: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
fn waits_unlisted() -> bool {
    #[cfg(test)]
    return UNLISTED_WAITS.with(|f| f.get());
    #[cfg(not(test))]
    false
}
fn held_for_good() -> bool {
    #[cfg(test)]
    return HELD_FOR_GOOD.with(|f| f.get());
    #[cfg(not(test))]
    false
}
fn no_ahead() -> bool {
    #[cfg(test)]
    return NO_AHEAD.with(|f| f.get());
    #[cfg(not(test))]
    false
}
/// Whether what the page did lets copies go and begins the rounds that read them (off only in the negative control).
pub fn page_rules() -> bool {
    !no_ahead()
}
/// THE PAGE SIGNED steps of these contracts (`ids`): their copies from its word let go — read from the page again. What
/// it let go: the caller begins the rounds that read them, as a notification of a change would (`node::page_asked`).
pub fn page_signed<H: Host>(h: &mut H, ids: &[[u8; 32]]) -> Vec<[u8; 32]> {
    if no_ahead() {
        return Vec::new();
    }
    let held: Vec<[u8; 32]> = ids.iter().copied().filter(|id| entry(h, id).is_some_and(|e| e.s == S::Held && e.changes() && !e.subscribed)).collect();
    let_go_page_copies(h, &held);
    held
}
/// THE PAGE's TREE HELD A GENERATION THIS NODE DID NOT: every copy from its word let go — read from the page again. What
/// it let go (as `page_signed`).
pub fn page_ahead<H: Host>(h: &mut H) -> Vec<[u8; 32]> {
    let l: Vec<[u8; 32]> = list(h, LATER);
    page_signed(h, &l)
}

impl Entry {
    /// A contract that CAN CHANGE: followed, or said to change by its round.
    fn changes(&self) -> bool {
        !self.fixed && (self.follows || self.mutable)
    }
}
/// THESE CONTRACTS CAN CHANGE (their round says so — a member's round reading them unsubscribed, the member not
/// followed: `reads::go`): never held as content-addressed (k95-long-tree on 81eec94 — the account's key log and card,
/// first read for a member not followed yet, held for good; the node never learned the device credentialed after).
pub fn can_change<H: Host>(h: &mut H, ids: &[[u8; 32]]) {
    if held_for_good() {
        return;
    }
    for id in ids {
        match entry(h, id) {
            None => put_entry(h, id, Some(Entry { s: S::New, follows: false, subscribed: false, misses: 0, fixed: false, mutable: true, worth: 0 })),
            Some(e) if !e.fixed && !e.mutable => put_entry(h, id, Some(Entry { mutable: true, ..e })),
            _ => {}
        }
    }
}
fn key(p: &[u8], id: &[u8; 32]) -> Vec<u8> {
    [p, &id[..]].concat()
}
fn entry<H: Host>(h: &H, id: &[u8; 32]) -> Option<Entry> {
    h.get_secret(&key(E, id)).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok())
}
/// A contract's door entry, SAID — and whether the page is asked it (`first`) and whether it is out (`asked`): a stalled
/// round names what each read it waits on is waiting for (12-10, k90 on 09084ec: "1 block(s)" unanswered for nine
/// wake-ups, nothing naming which, nor whether it was out, parked on the page, or answered to no one).
pub fn entry_said<H: Host>(h: &H, id: &[u8; 32]) -> String {
    let e = entry(h, id).map(|e| format!("{:?}{}", e.s, if e.subscribed { "+sub" } else { "" })).unwrap_or_else(|| "-".into());
    let first = if identity::upkeep_first_reads(h).contains(id) { " first" } else { "" };
    let out = if list::<H, [u8; 32]>(h, ASKED).contains(id) { " asked" } else { "" };
    format!("{e}{first}{out}")
}
fn put_entry<H: Host>(h: &mut H, id: &[u8; 32], e: Option<Entry>) {
    h.set_secret(&key(E, id), &e.map(|e| bincode::serialize(&e).expect("an entry encodes")).unwrap_or_default());
}
fn list<H: Host, T: for<'a> Deserialize<'a>>(h: &H, k: &[u8]) -> Vec<T> {
    h.get_secret(k).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
fn put_list<H: Host, T: Serialize>(h: &mut H, k: &[u8], v: &[T]) {
    // (Written only when it changed: an idle wake-up's door writes nothing — R7, the cost gate.)
    let b = bincode::serialize(v).expect("a list encodes");
    if h.get_secret(k).as_deref() != Some(b.as_slice()) && !(v.is_empty() && h.get_secret(k).is_none()) {
        h.set_secret(k, &b);
    }
}
/// This wake-up's spend: what its asks cost — each GET asked at this wake-up (its entry `Asked(w)`), and its
/// subscription when it asked one — DERIVED from the asks and their entries, never a key of its own rewritten per
/// request (FOUNDATION §3 R7: `door/spent` was written in every run that asked).
fn spent<H: Host>(h: &H) -> u32 {
    let w = identity::upkeep_wakeups(h);
    list::<H, [u8; 32]>(h, ASKED)
        .iter()
        .filter_map(|id| entry(h, id))
        .filter(|e| e.s == S::Asked(w))
        .map(|e| 1 + u32::from(e.follows && !e.subscribed))
        .sum()
}
#[allow(dead_code)]
const _SPENT_WAS: &[u8] = SPENT;

/// FOLLOWED BY INTENT (FOUNDATION §3 R7): a member whose page used this node within `ACTIVE` wake-ups (handed its
/// mandate over: `upkeep_since_tick`), among the `FOLLOWED_MAX` most recent — their contracts are subscribed; a dormant
/// member's are read, not followed (a delegate holds at most 256 subscriptions: 16 members, 16 each).
pub const ACTIVE: u64 = 30 * 24 * 60;
pub const FOLLOWED_MAX: usize = 16;
pub fn follows<H: Host>(h: &H, member: &[u8; 32]) -> bool {
    let mut recent: Vec<(u64, [u8; 32])> = identity::upkeep_members(h).into_iter().map(|m| (identity::upkeep_since_tick(h, &m), m)).filter(|(since, _)| *since <= ACTIVE).collect();
    recent.sort();
    recent.iter().take(FOLLOWED_MAX).any(|(_, m)| m == member)
}

/// THE PAGE READS FIRST (FOUNDATION §2 "THE PAGE READS FIRST", 11-26, 11-27). freenet 0.2.146 parks this delegate on
/// its own GETs and SUBSCRIBEs of what its node's store lacks (`contract.rs`: a local miss parks, at most
/// `MAX_NETWORK_CONTRACT_OPS_PER_PARK`, 4, out; the park ends with them or at `PARK_WORK_BUDGET`, 75 s) — every request
/// of a page queued behind it (8 at most, the rest refused). A park lasts as long as its operation, FOUND OR NOT (11-27,
/// the owner's node on v460: 4 parks to the 75 s budget back to back, 1–2 operations out each, 3 page requests refused,
/// the page quiet until a reload — its first reads said THERE and then asked of the network). A page's reads never park
/// it. So WHILE A PAGE IS OPEN (a page of this node asked within `PAGE_AWAY` wake-ups — below) NO READ IS SENT: what the door cannot answer from its copies waits on the page (`UPKEEP_FIRST_READS`), which
/// reads it through its own node and hands its STATE back (`FirstReads`): THERE — held here as if got (`got`); NOT
/// THERE — answered as the network's "none" (its round decides it absent under its listing). A contract that can change
/// held so is answered from that copy while a page is open and SUBSCRIBED at the next wake-up with none (`woke`,
/// `LATER`) — the subscriptions already held are unchanged. No page open: asked as before (nobody's requests wait behind
/// it). A round's every read passes here, so one rule covers them all — a new build's first wake-ups, a listing that
/// moves, a block a head names, a held-back write's bag, a round a page's request begins.
///
/// A PAGE IS OPEN WHILE IT ASKS (11-28, the owner's node on v461): judged by the page's REQUESTS — any request a web app
/// of this node sent (`page_here`, at the one entry every answered request passes, `node::page_asked`) within
/// `PAGE_AWAY` wake-ups — never by the mandate alone. The mandate is one step of `upkeep.js`'s tick, which never overlaps
/// itself and on a first login runs for minutes (a 60 s not-found per read before it): the page asked its delegate
/// 79–141 times a minute while its mandate's tick aged past `PAGE_AWAY`, the door judged it away, and one run sent 4
/// GETs that parked and 2 SUBSCRIBEs refused (05:24:41.76) — 2 parks to `PARK_WORK_BUDGET` back to back, 14 of the
/// page's requests refused. Kept as the wake-up count of the last request (`PAGE`), written only when that count moved:
/// at most one write a wake-up.
pub const PAGE_AWAY: u64 = 2;
const PAGE: &[u8] = b"door/page";
pub fn page_open<H: Host>(h: &H) -> bool {
    let at = h.get_secret(PAGE).and_then(|b| b.try_into().ok()).map(u64::from_le_bytes);
    at.is_some_and(|at| identity::upkeep_wakeups(h).saturating_sub(at) < PAGE_AWAY)
}
/// A PAGE ASKED (a request from a web app of this node, answered): the page is open now.
pub fn page_here<H: Host>(h: &mut H) {
    let w = identity::upkeep_wakeups(h).to_le_bytes();
    if h.get_secret(PAGE).as_deref() != Some(&w[..]) {
        h.set_secret(PAGE, &w);
    }
}
fn wait_on_page<H: Host>(h: &mut H, ids: &[[u8; 32]]) {
    let mut w = identity::upkeep_first_reads(h);
    let n = w.len();
    for id in ids {
        if !w.contains(id) {
            w.push(*id);
        }
    }
    if w.len() != n {
        put_list(h, identity::UPKEEP_FIRST_READS, &w);
    }
}
/// WHAT THE PAGE SAID of the reads waiting on it (`identity::upkeep_take_page_said`): each marked ASKED and handed back
/// with its state (or none: not there) for the caller to answer through the rounds' own answer path (`node::got`), as
/// the network's answer would be — nothing sent. One that can change, held so with no subscription, is subscribed at
/// the next wake-up with no page open (`LATER`). A word on a read not waiting (answered meanwhile) moves nothing.
pub fn page_said<H: Host>(h: &mut H, said: Vec<([u8; 32], Option<Vec<u8>>)>) -> Vec<([u8; 32], Option<Vec<u8>>)> {
    let w = identity::upkeep_wakeups(h);
    let mut answers = Vec::new();
    let mut asked: Vec<[u8; 32]> = list(h, ASKED);
    let mut later: Vec<[u8; 32]> = list(h, LATER);
    let ids: Vec<[u8; 32]> = said.iter().map(|(id, _)| *id).collect();
    for (id, state) in said {
        let Some(e) = entry(h, &id).filter(|e| matches!(e.s, S::Page { .. })) else { continue };
        put_entry(h, &id, Some(Entry { s: S::Asked(w), ..e }));
        if !asked.contains(&id) {
            asked.push(id);
        }
        if e.changes() && !e.subscribed && state.is_some() && !later.contains(&id) {
            later.push(id);
        }
        answers.push((id, state));
    }
    put_list(h, ASKED, &asked);
    put_list(h, LATER, &later);
    let mut fr = identity::upkeep_first_reads(h);
    let n = fr.len();
    fr.retain(|x| !ids.contains(x));
    if fr.len() != n {
        put_list(h, identity::UPKEEP_FIRST_READS, &fr);
    }
    answers
}
/// THE PAGE SAID AGAIN A COPY THIS DOOR HOLDS FROM ITS WORD (G2c 3a.3 — its own follow of it pushed a change:
/// `Decided.follow`, identity.js `followForNode`): a contract that can change, held unsubscribed — its new state taken
/// as a notification would be (the copy replaced). The ids whose copy CHANGED: the caller begins the rounds that read
/// them (`node::page_said`). A copy held so is current only while the page follows it — before, it was current until
/// THIS identity's own steps or the page's tree said otherwise, and another member's change to it reached the node only
/// at a wake-up with no page open (sim `a_node_with_no_wake_ups_decides_in_its_pages_requests` under the network's
/// real model: A's copy of B's key operations never let go, two heads for good).
pub fn page_changed<H: Host>(h: &mut H, said: &[([u8; 32], Option<Vec<u8>>)]) -> Vec<[u8; 32]> {
    let mut changed = Vec::new();
    #[cfg(test)]
    if NO_PAGE_FOLLOW.with(|f| f.get()) {
        return changed;
    }
    for (id, state) in said {
        let Some(st) = state else { continue };
        if entry(h, id).is_some_and(|e| e.s == S::Held && e.changes() && !e.subscribed) && h.get_secret(&key(H, id)).as_deref() != Some(st.as_slice()) && !list::<H, [u8; 32]>(h, ASKED).contains(id) {
            h.set_secret(&key(H, id), st);
            changed.push(*id);
        }
    }
    changed
}
/// No page open any more: the reads that waited on it, asked of the network (each as it was asked).
fn page_gone<H: Host>(h: &mut H) -> Vec<Io> {
    let fr = identity::upkeep_first_reads(h);
    if fr.is_empty() {
        return Vec::new();
    }
    put_list::<H, [u8; 32]>(h, identity::UPKEEP_FIRST_READS, &[]);
    let mut io = Vec::new();
    for id in fr {
        if let Some(e) = entry(h, &id).filter(|e| matches!(e.s, S::Page { .. })) {
            put_entry(h, &id, Some(Entry { s: S::Go, ..e }));
            io.push(Io::Get { id, subscribe: e.follows });
        }
    }
    io
}

/// The contracts held from a page's word with no subscription (`LATER`): their reads with it, the list emptied — those
/// held, followed and still not subscribed.
fn subscribe_later<H: Host>(h: &mut H) -> Vec<Io> {
    let l: Vec<[u8; 32]> = list(h, LATER);
    if l.is_empty() {
        return Vec::new();
    }
    put_list::<H, [u8; 32]>(h, LATER, &[]);
    // (ONLY WHERE A SUBSCRIPTION CAN BE TAKEN — `sub_room`: past `SUBS_MAX` (or a low one past the reserve) the GET would
    // bring no subscription, only the state this copy holds already, current to the page's last word: a read for
    // nothing. Such a copy is kept as a contract that can change and is not followed (`mutable`) — read again when its
    // round next asks it, as every "read, not followed" one is. Live k68-erase on bccc310, 12-20, fx (20 members held,
    // 240 subscriptions): the first wake-up after A's page closed (w204) asked 95 of these, "49 read(s) not followed",
    // the 49 sent to the reserve (~5.1 s of a bucket that refills ~0.4 s a minute) and 46 held — then the placing
    // round's reads were held at the floor three wake-ups.)
    // (THE SLOTS COUNTED AS THEY ARE PLANNED — live k68-erase on the spend-cap build, 12-21, fx at 5 of 8 subscriptions:
    // A's page closed, "83 copy(ies) held from the page subscribed now, 3 kept unfollowed" — each checked against the 5
    // held, none against the ones planned before it: 83 GETs for 3 free slots, "46 read(s) not followed", "43 read(s)
    // held for the duty budget" w45–w48, the space round's key-log reads among them, C's history asks left pending past
    // the probe's window. The inbox first, then the decision inputs, then the low ones; what finds no slot is kept — its
    // copy the page's last word, never a decision's (`held`): read again when its round next asks.)
    let subs: Vec<[u8; 32]> = list(h, SUBS);
    let mut planned = subs.clone();
    let reserve = reserved(h);
    let inbox = identity::upkeep_inbox(h);
    let mut l = l;
    if !handover_static() {
        l.sort_by_key(|id| (Some(*id) != inbox, entry(h, id).map_or(0, |e| e.worth)));
    }
    let (mut io, mut kept) = (Vec::new(), 0usize);
    let mut kept_ids: Vec<String> = Vec::new();
    for id in l {
        let Some(e) = entry(h, &id).filter(|e| e.s == S::Held && e.follows && !e.subscribed) else { continue };
        let slot = if handover_static() { sub_free(&subs, &id, e.worth, reserve) || inbox_slot(h, &mut subs.clone(), &id) } else { inbox_slot(h, &mut planned, &id) || sub_room(&mut planned, &id, e.worth, &mut || reserve) };
        if handover_any() || slot {
            io.push(Io::Get { id, subscribe: true });
        } else {
            if !e.mutable {
                put_entry(h, &id, Some(Entry { mutable: true, ..e }));
            }
            kept += 1;
            kept_ids.push(format!("{}{}", identity::hex(&id[..4]), if e.worth > 0 { "/low" } else { "" }));
        }
    }
    if kept > 0 && is_loud() {
        identity::upkeep_trace(h, &[format!("door: hand-over — {} copy(ies) held from the page subscribed now, {kept} kept unfollowed (no subscription to take: {} held, freenet's limit kept at {SUBS_MAX}) — read when their rounds ask", io.len(), subs.len())]);
        // (WHICH — k68-erase in the b429206 chain: "83 kept unfollowed" named none; decision inputs bare, LOW ones `/low`.)
        for chunk in kept_ids.chunks(24) {
            identity::upkeep_trace(h, &[format!("door: hand-over kept unfollowed: {}", chunk.join(" "))]);
        }
    }
    // (A copy held already, its subscription taken now: LOW in the run's limit — `metered`.)
    low(io.iter().filter_map(|x| if let Io::Get { id, .. } = x { Some(*id) } else { None }));
    io
}

/// CONTENT-ADDRESSED ids (tree blocks, file pieces) — never subscribed: said by the round that asks for them, before it
/// asks.
pub fn content_addressed<H: Host>(h: &mut H, ids: &[[u8; 32]]) {
    for id in ids {
        if entry(h, id).is_none() {
            put_entry(h, id, Some(Entry { s: S::New, follows: false, subscribed: false, misses: 0, fixed: true, mutable: false, worth: 0 }));
        }
    }
}
/// The backoff's wait after `misses` answers NOT THERE in a row: 1, 2, 4, then every `AGAIN_MAX` wake-ups.
pub(crate) fn again_after(misses: u32) -> u64 {
    (1u64 << misses.saturating_sub(1).min(3)).min(AGAIN_MAX)
}

/// Whether a read of content-addressed `id` would be answered NOT THERE here now (its last answer so, its backoff not
/// due): asked now, it never reaches the network.
pub fn not_there_yet<H: Host>(h: &H, id: &[u8; 32]) -> bool {
    let w = identity::upkeep_wakeups(h);
    entry(h, id).is_some_and(|e| matches!(e.s, S::Gone { at } if w < at + again_after(e.misses)))
}

/// Whether the door FOLLOWS `id` — holds its subscription (its changes notified).
pub fn followed<H: Host>(h: &H, id: &[u8; 32]) -> bool {
    entry(h, id).is_some_and(|e| e.subscribed)
}
/// THE CURRENT state of `id` the door holds — what a decision may read. A copy is current while followed (subscribed),
/// content-addressed or never said to change, held from a page's word with a page open, or — a contract that can
/// change held UNFOLLOWED (past freenet's subscriptions: `SUBS_MAX`, and freenet 0.2.146 releases none — a delegate's
/// `UnsubscribeContractRequest` "is not implemented by this node yet (#5600)", failing its run) — got this wake-up or
/// the one before (`FRESH`). Otherwise none: its reader asks it again (`held_copy` says one is there). Live k68-erase in
/// the b429206 chain, 12-21, fx at 240 subscriptions: the inbox among 83 copies kept unfollowed at A's page's close, the
/// wake-ups read it from the page's last word and C's history asks went unseen 3 min.
pub fn held<H: Host>(h: &H, id: &[u8; 32]) -> Option<Vec<u8>> {
    let e = entry(h, id).filter(|e| e.s == S::Held)?;
    #[cfg(test)]
    let any = NO_FRESH_RULE.with(|f| f.get());
    #[cfg(not(test))]
    let any = false;
    let current = any || e.subscribed || !e.mutable || page_open(h) || fresh_now(h, id);
    current.then(|| h.get_secret(&key(H, id))).flatten()
}
/// Whether an unfollowed copy of `id` was got this wake-up or the one before (`FRESH`).
fn fresh_now<H: Host>(h: &H, id: &[u8; 32]) -> bool {
    fresh_at(h, id).is_some_and(|w| w + 1 >= identity::upkeep_wakeups(h))
}
/// Whether the door holds a copy of `id` at all, current or not (its reader then asks it again — `held`).
pub fn held_copy<H: Host>(h: &H, id: &[u8; 32]) -> bool {
    entry(h, id).is_some_and(|e| e.s == S::Held)
}
/// The copies of contracts that can change held unfollowed, and the wake-up each was last got (`held`).
const FRESH: &[u8] = b"door/fresh";
const FRESH_MAX: usize = 512;
fn fresh_at<H: Host>(h: &H, id: &[u8; 32]) -> Option<u64> {
    list::<H, ([u8; 32], u64)>(h, FRESH).into_iter().find(|(x, _)| x == id).map(|(_, w)| w)
}
fn mark_fresh<H: Host>(h: &mut H, id: &[u8; 32], w: u64) {
    let mut l: Vec<([u8; 32], u64)> = list(h, FRESH);
    if l.iter().any(|(x, at)| x == id && *at == w) {
        return;
    }
    l.retain(|(x, _)| x != id);
    l.push((*id, w));
    let over = l.len().saturating_sub(FRESH_MAX);
    l.drain(..over);
    put_list(h, FRESH, &l);
}

/// THE ROUNDS DRIVEN THROUGH THE DOOR in one call (FOUNDATION §3 R7): what they ask goes out (`issue`), what the door
/// holds is answered here (`answered`: the rounds' answer handler) and the rounds driven on — at most `PUMPS` levels a
/// call (a round that asks again what it was just answered would never end). NOTHING A ROUND ASKS IS DROPPED: past the
/// cap, what needs the network is SENT now and what the door would answer from its copies is CARRIED (`door/carry`) —
/// answered first in the next call, the pass going on where it stopped. (11-03, row 39: past the cap the rest was traced
/// and returned unsent — "left for the next event", which never sent it: a round waited 3 wake-ups on a devices lookup
/// nobody asked, and held the follower's pass.) What goes out: the network's requests.
pub const PUMPS: usize = 32;
const CARRY: &[u8] = b"door/carry";
pub fn pump<H: Host>(h: &mut H, io: Vec<Io>, answered: &mut dyn FnMut(&mut H, [u8; 32], Option<Vec<u8>>) -> Vec<Io>) -> Vec<Io> {
    let out = pump_inner(h, io, answered);
    spaced(h, out)
}

/// A WRITE IS SPACED (FOUNDATION; `data::update_wait`, the page's too): freenet 0.2.146 drops a routed UPDATE reaching a
/// peer within `data::UPDATE_GAP_MS` of the same sender's previous UPDATE of the same contract, and never repairs it. A
/// run's output leaves together — inside that gap — so ONE UPDATE OF A CONTRACT A RUN, and none within the gap of this
/// node's last one of it: a later step is HELD (`door/spaced`, in order) and sent AS ITS OWN DELTA by the first run
/// past the gap — never folded into a whole state: a whole state absorbs by RANK and would overwrite a step another
/// device wrote at that seq (live k95-long-tree on 68089d8, 12-06: whole-state sends of the account's shared card),
/// where a delta is refused and the fork read again. A contract with one UPDATE and none held: as it is (the rule adds
/// nothing). (Measured on 9d8cf1e, the sim, 20 seeds: a node's run sent two UPDATEs of one tail, device-joins seed 4.)
const SPACED: &[u8] = b"door/spaced";
/// The run's clock (ms; 0 — none known: the tests' scheduler, where a later run is past the gap), set by the delegate
/// at each run (`lib.rs`, `freenet_stdlib::time`).
static NOW_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
pub fn set_now_ms(ms: u64) {
    NOW_MS.store(ms, std::sync::atomic::Ordering::Relaxed);
}
/// The run's clock (ms; 0: none known).
pub fn now_ms() -> u64 {
    NOW_MS.load(std::sync::atomic::Ordering::Relaxed)
}

/// BACKGROUND WRITES ARE PACED (FOUNDATION §3 R7, `duty`): what a round DECLARES background (`background`: a
/// history ask asked again (never a step's versioned copy: it goes with its step); `deferrable`: a burn of old pieces) goes out of an unprompted run only
/// while the duty budget, as this node accounts it, stays at its reserve after it (a deferrable one: high) — the rest
/// HELD in order (`door/paced`) and let out by the next runs as the budget refills. A file's pieces are paced by their
/// round, a part at a time (`rekey_round::paced`). Everything else passes as it is: an answer to an ask, a round's
/// decision, never held behind it.
const PACED: &[u8] = b"door/paced";
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
enum Bg {
    Id([u8; 32]),
    Put(crate::upkeep::Code, Vec<u8>),
}
fn bg_key(x: &Io) -> Bg {
    match x {
        Io::Get { id, .. } | Io::Update { id, .. } => Bg::Id(*id),
        Io::Put { code, params, .. } => Bg::Put(*code, params.clone()),
    }
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (9ed1d7e's door): nothing paced — every background operation out with its run.
    pub(crate) static NO_PACE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
thread_local! {
    /// This run's operations declared background: `(which, deferrable)`.
    static BACKGROUND: std::cell::RefCell<Vec<(Bg, bool)>> = const { std::cell::RefCell::new(Vec::new()) };
}
/// These operations are BACKGROUND (`deferrable`: only with the budget high).
pub fn background(io: &[Io], deferrable: bool) {
    BACKGROUND.with(|b| b.borrow_mut().extend(io.iter().map(|x| (bg_key(x), deferrable))));
}
/// AN UNPROMPTED RUN's OUTPUT, PACED (`duty::admits`): the held background WRITES first, in order, then this run's own —
/// each admitted while the balance after it stays at the reserve (a deferrable one: high); what is not, held (a burn, a
/// copy, an ask again: small). What goes out now.
pub fn paced<H: Host>(h: &mut H, out: Vec<Io>) -> Vec<Io> {
    let declared = BACKGROUND.with(|b| std::mem::take(&mut *b.borrow_mut()));
    #[cfg(test)]
    if NO_PACE.with(|f| f.get()) {
        return out;
    }
    let held: Vec<(Io, bool)> = list(h, PACED);
    // (A FREE run — a page's request or a leg of one, `duty::free`: freenet never charges it — sends what was held and
    // its own, as its chain takes them: never held for the budget.)
    if crate::duty::free() {
        if held.is_empty() {
            return out;
        }
        let mut sent = Vec::new();
        let mut keep = Vec::new();
        for (x, d) in held {
            if keep.is_empty() && crate::duty::chain_takes(h, 1) {
                sent.push(x);
            } else {
                keep.push((x, d));
            }
        }
        put_list(h, PACED, &keep);
        sent.extend(out);
        return sent;
    }
    if held.is_empty() && declared.is_empty() {
        return out;
    }
    let n_held = held.len();
    let mut bal = crate::duty::balance(h);
    let (mut sent, mut keep) = (Vec::new(), Vec::new());
    // (In order within each kind: one held stops those behind it; a deferrable one never holds the rest.)
    let (mut stop, mut stop_def) = (false, false);
    let mut runs = 0usize;
    let mut fresh = Vec::new();
    for x in out {
        // (Declared twice — a round's every operation background, its burns deferrable too — the deferrable word holds.)
        let k = bg_key(&x);
        let mut ds = declared.iter().filter(|(d, _)| *d == k).map(|(_, d)| *d).peekable();
        match ds.peek() {
            Some(_) => fresh.push((x, ds.any(|d| d))),
            None => sent.push(x),
        }
    }
    for (x, d) in held.into_iter().chain(fresh) {
        // (A READ is never held here: the door marks it asked as it is issued, and the answers its rounds take together
        // wait for every ask out — a round paces its own reads, `rekey_round::paced`.)
        if matches!(x, Io::Get { .. }) {
            sent.push(x);
            continue;
        }
        // (Its answer's run commits too: past a full journal, a compaction's writes — `duty::commit_outlook`.)
        let c = crate::duty::cost(&x) + crate::duty::commit_outlook(h, runs + 1) - crate::duty::commit_outlook(h, runs);
        let blocked = if d { stop_def } else { stop };
        if !blocked && crate::duty::admits(bal, c, d) {
            bal -= c;
            runs += 1;
            sent.push(x);
        } else {
            if d { stop_def = true } else { stop = true }
            keep.push((x, d));
        }
    }
    if keep.len() != n_held || !keep.is_empty() {
        put_list(h, PACED, &keep);
    }
    if !keep.is_empty() && keep.len() > n_held && is_loud() {
        identity::upkeep_trace(h, &[format!("door: background paced — {} operation(s) held for the duty budget (balance {} ms, reserve {} ms)", keep.len(), bal / 1000, crate::duty::RESERVE_US / 1000)]);
    }
    sent
}
thread_local! {
    /// When this node last sent an UPDATE of each contract (ms; or the run it went in, with no clock), this instance.
    static LAST: std::cell::RefCell<std::collections::HashMap<[u8; 32], u64>> = std::cell::RefCell::new(std::collections::HashMap::new());
    static RUN: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (52a6536's door): what the limit queued goes first, in order, its subscriptions too.
    pub(crate) static NO_DECISIONS_FIRST: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (9d8cf1e's door): every UPDATE a run makes sent as it is, however many of one contract.
    pub(crate) static NO_SPACING: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
fn spaced<H: Host>(h: &mut H, out: Vec<Io>) -> Vec<Io> {
    #[cfg(test)]
    if NO_SPACING.with(|f| f.get()) {
        return out;
    }
    let now = NOW_MS.load(std::sync::atomic::Ordering::Relaxed);
    let run = RUN.with(|r| {
        r.set(r.get() + 1);
        r.get()
    });
    let mut held: Vec<([u8; 32], Vec<u8>)> = list(h, SPACED);
    // (An UPDATE of a contract whose earlier UPDATE the run's limit holds (`metered`): never past — it waits behind it.)
    let metering: Vec<[u8; 32]> = list::<H, Queued>(h, QUEUED).into_iter().filter_map(|q| if let Q::Update(id, _) = q.op { Some(id) } else { None }).collect();
    if held.is_empty() && out.iter().filter(|x| matches!(x, Io::Update { .. })).count() < 2 && !out.iter().any(|x| matches!(x, Io::Update { id, .. } if metering.contains(id))) {
        // (The common run: one UPDATE or none, nothing held — as it is. Its time is kept as it GOES: `metered`.)
        let _ = (now, run);
        return out;
    }
    let n = held.len();
    let mut sent: std::collections::BTreeSet<[u8; 32]> = std::collections::BTreeSet::new();
    let past = |id: &[u8; 32]| !metering.contains(id) && gap_past(id, now, run);
    let mut kept = Vec::with_capacity(out.len() + 1);
    // (HELD ones first, in order: one a contract, the gap past.)
    let mut rest = Vec::new();
    for (id, delta) in held.drain(..) {
        if !sent.contains(&id) && !rest.iter().any(|(x, _): &([u8; 32], Vec<u8>)| *x == id) && past(&id) {
            sent.insert(id);
            kept.push(Io::Update { id, delta });
        } else {
            rest.push((id, delta));
        }
    }
    let mut said = Vec::new();
    for x in out {
        let Io::Update { id, delta } = x else {
            kept.push(x);
            continue;
        };
        if sent.contains(&id) || rest.iter().any(|(x, _)| *x == id) || !past(&id) {
            said.push(id[..4].iter().map(|b| format!("{b:02x}")).collect::<String>());
            rest.push((id, delta));
        } else {
            sent.insert(id);
            kept.push(Io::Update { id, delta });
        }
    }
    if rest.len() != n || !rest.is_empty() {
        put_list(h, SPACED, &rest);
    }
    if !said.is_empty() {
        identity::upkeep_trace(h, &[format!("door: a write is spaced — held to the next run past 100 ms: {}", said.join(" "))]);
    }
    kept
}
/// A RUN's WHOLE OUTPUT made of several pumps (a page's request: what it said, then the round it asked — `node::
/// page_asked`): still ONE UPDATE OF A CONTRACT — a later one of a contract already in it HELD (`door/spaced`, in order)
/// for the next run. With the run's clock each pump's `spaced` holds it already (one `now`, inside the gap); with none
/// (the tests' scheduler) each pump counted as its own run, and a page's request sent two UPDATEs of the account's channel
/// in one output — the second dropped at the receiving peer (sim own-long-run seed 9, device-joins seed 15: I-p).
pub fn run_out<H: Host>(h: &mut H, out: Vec<Io>) -> Vec<Io> {
    let mut seen: std::collections::BTreeSet<[u8; 32]> = std::collections::BTreeSet::new();
    let mut held: Vec<([u8; 32], Vec<u8>)> = Vec::new();
    let mut kept = Vec::with_capacity(out.len());
    for x in out {
        match x {
            Io::Update { id, delta } if !seen.insert(id) => held.push((id, delta)),
            x => kept.push(x),
        }
    }
    if !held.is_empty() {
        let mut l: Vec<([u8; 32], Vec<u8>)> = list(h, SPACED);
        identity::upkeep_trace(h, &[format!("door: a write is spaced — a second of one contract in this run, held to the next: {}", held.iter().map(|(id, _)| id[..4].iter().map(|b| format!("{b:02x}")).collect::<String>()).collect::<Vec<_>>().join(" "))]);
        l.extend(held);
        put_list(h, SPACED, &l);
    }
    kept
}
/// UPDATEs held by the spacing rule (`spaced`), not sent yet — what the next run sends.
pub fn spaced_held<H: Host>(h: &H) -> usize {
    list::<H, ([u8; 32], Vec<u8>)>(h, SPACED).len()
}
/// Whether this node's last UPDATE of `id` is past the network's gap (with the run's clock; with none — the tests'
/// scheduler — a later run is past it).
fn gap_past(id: &[u8; 32], now: u64, run: u64) -> bool {
    LAST.with(|l| l.borrow().get(id).is_none_or(|t| if now > 0 { craftworks_data::update_wait(Some(*t), now).is_none() } else { *t < run }))
}

/// A RUN SENDS AT MOST `MAX_OPS_PER_RUN` NETWORK OPERATIONS (v466 check, 12-08: fy's 6EqC delegate, its first wake-up
/// after the page closed, sent ONE output of ~50 GETs — the reads that waited on the page (`page_gone`), the copies held
/// from its word subscribed (`subscribe_later`), the versioned copies (`versioned::asks`); freenet refused 6 GETs and a
/// SUBSCRIBE past its limit and answered them `state: None` — "not there" for what exists). freenet 0.2.146
/// (`contract/delegate_park.rs:235` `MAX_NETWORK_CONTRACT_OPS_PER_PARK = 4`; `contract.rs` ~1939 GET, ~2408 SUBSCRIBE,
/// ~2159 UPDATE's self-heal GET) admits 4 operations that reach the network per ITERATION of a delegate's round trip —
/// one `inbound_app_message`: a fresh wasm instance (`runtime.rs` `prepare_delegate_call` → `RunningInstance::new`) that
/// runs EVERY inbound message of the batch (`delegate/interface.rs:99`, e.g. 141 GET answers in one) — the rest REFUSED,
/// never queued. What counts: a GET or a SUBSCRIBE of a contract the node's store lacks, an UPDATE of one it lacks (its
/// self-heal GET); a PUT never (a local upsert). The delegate cannot see the store (a contract read before may have been
/// evicted since), so EVERY GET counts 1, its SUBSCRIBE 1 more, every UPDATE 1, a PUT 0 — and the count is the
/// INSTANCE's (a static: every message of the batch shares it). Past it, the rest is QUEUED IN ORDER (`door/queued`) and
/// goes out in the following runs — every operation sent is answered, and each answer's run (`node::got`, `put`,
/// `updated`, `subscribed`) takes the next ones, as a wake-up and a page's request do; NOTHING IS DROPPED. Priority: the
/// rounds' own reads and writes first, then the low ones (`low`: versioned copies and standing waits, the subscriptions
/// of copies held from a page's word), each in order. An UPDATE keeps the spacing rule: one of a contract a run, past the
/// gap from the last one sent (`LAST` stamped when it actually goes).
pub const MAX_OPS_PER_RUN: usize = 4;
const QUEUED: &[u8] = b"door/queued";
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
enum Q {
    Get([u8; 32], bool),
    Update([u8; 32], Vec<u8>),
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Queued {
    low: bool,
    op: Q,
}
thread_local! {
    /// This instance's operations sent (freenet's count is the iteration's: a fresh wasm instance each).
    static INSTANCE_OPS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
    /// The LOW reads of this run (`low`): versioned copies, standing waits, a page-held copy's subscription.
    static LOW: std::cell::RefCell<std::collections::BTreeSet<[u8; 32]>> = const { std::cell::RefCell::new(std::collections::BTreeSet::new()) };
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (a6d986e's door): a run's whole output sent as it is, however many operations.
    pub(crate) static NO_METER: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// What one operation costs against freenet's limit.
pub fn ops_of(x: &Io) -> usize {
    match x {
        Io::Get { subscribe, .. } => 1 + usize::from(*subscribe),
        Io::Update { .. } => 1,
        Io::Put { .. } => 0,
    }
}
/// These reads are LOW (copies, standing waits, a held copy's subscription): after the rounds' own, in the run's limit.
pub fn low(ids: impl IntoIterator<Item = [u8; 32]>) {
    LOW.with(|l| l.borrow_mut().extend(ids));
}
/// Operations queued by the limit, not sent yet.
pub fn queued<H: Host>(h: &H) -> usize {
    list::<H, Queued>(h, QUEUED).len()
}
/// THE RUN's OUTPUT UNDER THE LIMIT (`MAX_OPS_PER_RUN`): every entry's last step (`node::*`). What goes out now.
pub fn metered<H: Host>(h: &mut H, out: Vec<Io>) -> Vec<Io> {
    // (Natively — the tests' scheduler — each entry call is its own instance: one message a run.)
    #[cfg(not(target_family = "wasm"))]
    INSTANCE_OPS.with(|s| s.set(0));
    let low = LOW.with(|l| std::mem::take(&mut *l.borrow_mut()));
    WORTH.with(|m| m.borrow_mut().clear());
    // (What a page's run declared background is not paced — a page's run is not charged — and never outlives its run.)
    BACKGROUND.with(|b| b.borrow_mut().clear());
    #[cfg(test)]
    if NO_METER.with(|f| f.get()) {
        return out;
    }
    let queued: Vec<Queued> = list(h, QUEUED);
    if queued.is_empty() && out.iter().map(ops_of).sum::<usize>() + INSTANCE_OPS.with(|s| s.get()) <= MAX_OPS_PER_RUN {
        // (The common run: within the limit, nothing waiting — as it is; its UPDATEs stamped.)
        let now = NOW_MS.load(std::sync::atomic::Ordering::Relaxed);
        let run = RUN.with(|r| r.get());
        for x in &out {
            if let Io::Update { id, .. } = x {
                LAST.with(|l| l.borrow_mut().insert(*id, if now > 0 { now } else { run }));
            }
        }
        INSTANCE_OPS.with(|s| s.set(s.get() + out.iter().map(ops_of).sum::<usize>()));
        return out;
    }
    let now = NOW_MS.load(std::sync::atomic::Ordering::Relaxed);
    let run = RUN.with(|r| r.get());
    let n_queued = queued.len();
    let (mut sent, mut high, mut lows) = (Vec::new(), Vec::new(), Vec::new());
    // (A BURST's QUEUED SUBSCRIPTIONS go after this run's own reads — the decision reads a round asks now, an inbox's, an
    // asker's listing — never ahead of them: a burst of followed reads (a closed page's, 50 +sub at fx's w42 in live k68
    // r1 on 52a6536, "4 network operation(s) this run, 47 queued to the next runs") holds no read a decision waits on
    // behind it, four a run.)
    #[cfg(test)]
    let decisions_first = !NO_DECISIONS_FIRST.with(|f| f.get());
    #[cfg(not(test))]
    let decisions_first = true;
    let mut queued_subs = Vec::new();
    for q in queued {
        let x = match q.op {
            Q::Get(id, subscribe) => Io::Get { id, subscribe },
            Q::Update(id, delta) => Io::Update { id, delta },
        };
        if q.low {
            lows.push(x)
        } else if decisions_first && matches!(x, Io::Get { subscribe: true, .. }) {
            queued_subs.push(x)
        } else {
            high.push(x)
        }
    }
    let mut fresh = 0;
    for x in out {
        match x {
            Io::Put { .. } => sent.push(x),
            Io::Get { id, .. } if low.contains(&id) => {
                fresh += 1;
                lows.push(x)
            }
            x => {
                fresh += 1;
                high.push(x)
            }
        }
    }
    high.extend(queued_subs);
    let mut spent = INSTANCE_OPS.with(|s| s.get());
    let mut updated: std::collections::BTreeSet<[u8; 32]> = std::collections::BTreeSet::new();
    let mut held_updates: std::collections::BTreeSet<[u8; 32]> = std::collections::BTreeSet::new();
    let mut keep: Vec<Queued> = Vec::new();
    let mut full = false;
    #[cfg(test)]
    let spacing = !NO_SPACING.with(|f| f.get());
    #[cfg(not(test))]
    let spacing = true;
    for (is_low, x) in high.into_iter().map(|x| (false, x)).chain(lows.into_iter().map(|x| (true, x))) {
        let c = ops_of(&x);
        let go = !full
            && spent + c <= MAX_OPS_PER_RUN
            && match &x {
                // (One UPDATE of a contract a run, past the gap, never ahead of an earlier one held.)
                Io::Update { id, .. } => !spacing || !updated.contains(id) && !held_updates.contains(id) && gap_past(id, now, run),
                _ => true,
            };
        if go {
            spent += c;
            if let Io::Update { id, .. } = &x {
                updated.insert(*id);
                LAST.with(|l| l.borrow_mut().insert(*id, if now > 0 { now } else { run }));
            }
            sent.push(x);
            continue;
        }
        // (IN ORDER: a read that does not fit stops the reads behind it; an UPDATE held by its spacing holds only its
        // own contract's.)
        match x {
            Io::Get { id, subscribe } => {
                full = true;
                keep.push(Queued { low: is_low, op: Q::Get(id, subscribe) });
            }
            Io::Update { id, delta } => {
                if spent + c > MAX_OPS_PER_RUN {
                    full = true;
                }
                held_updates.insert(id);
                keep.push(Queued { low: is_low, op: Q::Update(id, delta) });
            }
            Io::Put { .. } => unreachable!("a PUT passes"),
        }
    }
    INSTANCE_OPS.with(|s| s.set(spent));
    if keep.len() != n_queued || !keep.is_empty() {
        put_list(h, QUEUED, &keep);
    }
    // (Said only when this run's own operations wait — a trace line is a store write.)
    let waits = keep.len().saturating_sub(n_queued.min(keep.len()));
    if fresh > 0 && waits > 0 && is_loud() {
        identity::upkeep_trace(h, &[format!("door: {} network operation(s) this run, {} queued to the next runs (freenet answers past {MAX_OPS_PER_RUN} a run as not there)", spent, keep.len())]);
    }
    sent
}

fn pump_inner<H: Host>(h: &mut H, io: Vec<Io>, answered: &mut dyn FnMut(&mut H, [u8; 32], Option<Vec<u8>>) -> Vec<Io>) -> Vec<Io> {
    let carried: Vec<([u8; 32], bool)> = list(h, CARRY);
    if !carried.is_empty() {
        put_list::<H, ([u8; 32], bool)>(h, CARRY, &[]);
    }
    // (VERSIONED COPIES — `versioned::asks`: the copies of the steps this call signed, and the copies wanted now — go out
    // with it.)
    // (Their reads are LOW in the run's limit — `metered`: after the rounds' own.)
    let copies = crate::versioned::asks(h);
    // (…but a DECISION's copy — an asker's listing its ask names, `versioned::want_element_decides` — is a round's input.)
    low(copies.iter().filter_map(|x| if let Io::Get { id, .. } = x { Some(*id) } else { None }).filter(|id| !crate::versioned::decides(h, id)).collect::<Vec<_>>());
    let mut io: Vec<Io> = carried.into_iter().map(|(id, subscribe)| Io::Get { id, subscribe }).chain(release_puts(h)).chain(copies).chain(io).collect();
    let mut out = Vec::new();
    let mut bounded = false;
    for _ in 0..PUMPS {
        let asked: Vec<([u8; 32], bool)> = io.iter().filter_map(|x| if let Io::Get { id, subscribe } = x { Some((*id, *subscribe)) } else { None }).collect();
        let (net, here) = issue(h, io);
        said(h, &net, &here);
        out.extend(net);
        if here.is_empty() {
            return out;
        }
        io = Vec::new();
        // A RUN's WORK BOUNDED BY ITS WRITES (`RUN_WRITES`): past it, the rest of what the door answered from its
        // copies is carried to the next call, as past the cap — what the answers stepped so far asks goes on below.
        let mut left = Vec::new();
        for r in here {
            if !left.is_empty() || over(h) {
                left.push(r);
                continue;
            }
            if let Reply::Got { id, state } = r {
                io.extend(answered(h, id, state));
            }
        }
        if !left.is_empty() {
            carry(h, &asked, &left);
            bounded = true;
            break;
        }
    }
    // (THE CAP, or THE BOUND: the network's requests out now; what the door answers from its copies carried to the next
    // call — each read as it was asked, followed or not.)
    let asked: Vec<([u8; 32], bool)> = io.iter().filter_map(|x| if let Io::Get { id, subscribe } = x { Some((*id, *subscribe)) } else { None }).collect();
    let (net, here) = issue(h, io);
    said(h, &net, &here);
    out.extend(net);
    let carried = carry(h, &asked, &here);
    let why = if bounded { format!("wrote {} keys in one run (bound {RUN_WRITES})", h.run_writes()) } else { format!("answered from its copies {PUMPS} times in one call") };
    identity::upkeep_trace(h, &[format!("door: {why} — {} sent, {carried} carried to the next call", out.len())]);
    out
}

/// A RUN's WRITES, BOUNDED (freenet 0.2.146 KILLS a run past 5 s — its epoch backstop — and a run's time on the node is
/// nearly all its secret writes, 6–12 ms each, FOUNDATION §3 R7): a run that has written `RUN_WRITES` keys steps no
/// more rounds — what the door would answer from its copies is CARRIED (`door/carry`), answered first by the next call.
/// (Measured 12-10, the cost gate's node of 20 accounts settling: one GET answer's run took its batch together and
/// stepped every account's round — 473 keys, 2.8–5.7 s of writes.)
pub const RUN_WRITES: usize = 120;
pub fn over<H: Host>(h: &H) -> bool {
    h.run_writes() >= RUN_WRITES
}
/// Answers the door has (`here`, from its copies) carried to the next call, each read as it was asked (`asked`: followed
/// or not; not named there — as an unfollowed read). How many are carried now.
pub fn carry<H: Host>(h: &mut H, asked: &[([u8; 32], bool)], here: &[Reply]) -> usize {
    let mut carry: Vec<([u8; 32], bool)> = list(h, CARRY);
    let n = carry.len();
    for r in here {
        if let Reply::Got { id, .. } = r {
            let subscribe = asked.iter().any(|(a, s)| a == id && *s);
            if !carry.iter().any(|(c, _)| c == id) {
                carry.push((*id, subscribe));
            }
        }
    }
    if carry.len() != n {
        put_list(h, CARRY, &carry);
    }
    carry.len()
}
/// A WRITE INTO A BAG IS MADE INTO THE BAG'S REAL COPY (FOUNDATION §3 R7). A delegate's PUT is, BY DESIGN, a local upsert
/// then a broadcast (freenet `contract.rs:1758`): into a contract its node does not hold, the upsert makes a new local
/// copy and the broadcast reaches no holder of the real one (measured 11-03 at DEBUG, 0.2.146: fx's history answer sat
/// in a 513-byte local copy while C's inbox, on fz and fw, never held it). So a delegate writes only into a bag its node
/// HOLDS — the correct use of that PUT, not a workaround. The bag held (read through the door, followed): the PUT goes —
/// an upsert that merges into the copy the network holds. Not held: kept PENDING (`door/puts`) and the bag READ (followed); sent
/// when the read lands. Read NOT THERE: never written (a bag is made by its owner — a delegate never makes one); read
/// again on a backoff (1, 2, 4, 8 wake-ups), `PUT_TRIES` times, then let go and said. (Tails, pieces and blocks are the
/// writer's OWN contracts — made by it, content-addressed or its member's feed: they pass as they are.)
const PUTS: &[u8] = b"door/puts";
pub const PUT_TRIES: u32 = 6;
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct PendingPut {
    id: [u8; 32],
    params: Vec<u8>,
    state: Vec<u8>,
    tries: u32,
    next: u64,
}
fn bag_id<H: Host>(h: &H, params: &[u8]) -> Option<[u8; 32]> {
    crate::rekey_round::Held::of(h).map(|c| crate::upkeep::id_of(&c.bag, params))
}
/// The write as it may go now: the PUT (the bag held), the bag's READ (not held: the write kept pending), or nothing
/// (pending already, its read out or not due).
fn hold_first<H: Host>(h: &mut H, params: Vec<u8>, state: Vec<u8>) -> Option<Io> {
    let Some(id) = bag_id(h, &params) else { return Some(Io::Put { code: crate::upkeep::Code::Bag, params, state }) };
    if entry(h, &id).is_some_and(|e| e.s == S::Held) {
        return Some(Io::Put { code: crate::upkeep::Code::Bag, params, state });
    }
    let mut p: Vec<PendingPut> = list(h, PUTS);
    if !p.iter().any(|x| x.id == id && x.state == state) {
        p.push(PendingPut { id, params, state, tries: 0, next: identity::upkeep_wakeups(h) });
        put_list(h, PUTS, &p);
        identity::upkeep_trace(h, &[format!("door: write into {} held back — read first (not held here)", id[..4].iter().map(|b| format!("{b:02x}")).collect::<String>())]);
    }
    Some(Io::Get { id, subscribe: true })
}
/// The bags writes are held back for (each waits on its read), as the cost gate counts them.
#[cfg(test)]
pub fn held_back_bags<H: Host>(h: &H) -> Vec<[u8; 32]> {
    list::<H, PendingPut>(h, PUTS).into_iter().map(|p| p.id).collect()
}
/// The PENDING writes, each call: a bag now held — its write sent; not held and its read due — read again (backoff);
/// past `PUT_TRIES` — let go, said.
fn release_puts<H: Host>(h: &mut H) -> Vec<Io> {
    let p: Vec<PendingPut> = list(h, PUTS);
    if p.is_empty() {
        return Vec::new();
    }
    let w = identity::upkeep_wakeups(h);
    let (mut out, mut keep) = (Vec::new(), Vec::new());
    for mut x in p {
        let e = entry(h, &x.id);
        if e.is_some_and(|e| e.s == S::Held) {
            out.push(Io::Put { code: crate::upkeep::Code::Bag, params: x.params, state: x.state });
        } else if e.is_some_and(|e| matches!(e.s, S::Asked(_) | S::Page { .. })) || w < x.next {
            keep.push(x);
        } else if x.tries + 1 >= PUT_TRIES {
            identity::upkeep_trace(h, &[format!("door: write into {} let go — the bag never read here ({} reads)", x.id[..4].iter().map(|b| format!("{b:02x}")).collect::<String>(), x.tries + 1)]);
        } else {
            x.tries += 1;
            x.next = w + (1u64 << x.tries.min(3));
            out.push(Io::Get { id: x.id, subscribe: true });
            keep.push(x);
        }
    }
    put_list(h, PUTS, &keep);
    out
}

/// The door's trace line: what went out, and what it answered from its copies (11-01: the asks alone were traced, a read
/// answered here looked like a GET to the network).
/// THE RUN's TRACE, said only where the run DRIVES (a wake-up, a page asking, the last answer out, a write's reply) —
/// FOUNDATION §3 R7: a trace line is a store write; an answer's, a push's, a subscription's own run says nothing, so it
/// writes only itself. Set by the delegate at each run.
static LOUD: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(true);
pub fn loud(on: bool) {
    LOUD.store(on, std::sync::atomic::Ordering::Relaxed);
}
pub fn is_loud() -> bool {
    LOUD.load(std::sync::atomic::Ordering::Relaxed)
}
fn said<H: Host>(h: &mut H, net: &[Io], here: &[Reply]) {
    if !is_loud() {
        return;
    }
    let h8 = |b: &[u8; 32]| b[..4].iter().map(|x| format!("{x:02x}")).collect::<String>();
    let gets: Vec<String> = net.iter().filter_map(|x| if let Io::Get { id, subscribe } = x { Some(format!("{}{}", h8(id), if *subscribe { "+sub" } else { "" })) } else { None }).collect();
    let held: Vec<String> = here.iter().filter_map(|r| if let Reply::Got { id, state } = r { Some(format!("{}{}", h8(id), if state.is_some() { "" } else { "(not there)" })) } else { None }).collect();
    if !gets.is_empty() || !held.is_empty() {
        identity::upkeep_trace(h, &[format!("door: out GET [{}]; from its copies [{}]", gets.join(" "), held.join(" "))]);
    }
}

/// THE ROUNDS' READS, through the door: what goes out (GETs within the budget, a SUBSCRIBE with the first of a contract
/// that can change) and what is ANSWERED HERE (held, or a content-addressed read not there and not due). Writes pass.
pub fn issue<H: Host>(h: &mut H, io: Vec<Io>) -> (Vec<Io>, Vec<Reply>) {
    let w = identity::upkeep_wakeups(h);
    let (mut out, mut here) = (Vec::new(), Vec::new());
    let mut wanted: Vec<([u8; 32], bool)> = list(h, WANTED);
    let mut asked: Vec<[u8; 32]> = list(h, ASKED);
    // (This wake-up's spend so far — derived — and what this call adds to it.)
    let mut used = spent(h);
    let mut subs: Vec<[u8; 32]> = list(h, SUBS);
    let mut subs_full: Vec<[u8; 32]> = Vec::new();
    let mut reserve: Option<usize> = None;
    let page = page_open(h);
    let mut first = Vec::new();
    let mut later: Vec<[u8; 32]> = Vec::new();
    // (THE DUTY BUDGET — an unprompted run's reads, `read_paced`: each admitted while the balance after it, less what
    // the asks still out will be charged, stays at the floor the next wake-ups need; the rest WANTED, a later wake-up.)
    let paced = !page && !crate::duty::free() && read_paced();
    let mut bal = if paced { (crate::duty::balance(h) - owed(h)).min(reads_shadow(h)) } else { 0 };
    let (mut held_duty, mut sent_us, mut rereads) = (0usize, 0i64, 0usize);
    #[cfg(feature = "spend")]
    let mut reread_ids: Vec<String> = Vec::new();
    // (WHICH reads were held — k68-erase in the b429206 chain: "3 read(s) held" named none, and whether the inbox was
    // among them could not be read from the trace.)
    let mut held_ids: Vec<([u8; 32], bool)> = Vec::new();
    for x in io {
        // (A write is sent as it is — its round's step — and counted: what the budget has left is the reads'. WRITTEN
        // HERE, the door's copy of that contract is the old one: read again on the next ask — as the page's door, R6.)
        // A WRITE INTO A BAG THIS NODE DOES NOT HOLD: read first (`hold_first`), the write kept pending.
        let x = match x {
            Io::Put { code: crate::upkeep::Code::Bag, params, state } => match hold_first(h, params, state) {
                Some(x) => x,
                None => continue,
            },
            x => x,
        };
        let Io::Get { id, subscribe } = x else {
            if let Io::Update { id, .. } = &x {
                if entry(h, id).is_some_and(|e| e.s == S::Held) {
                    put_entry(h, id, None);
                    h.set_secret(&key(H, id), &[]);
                }
            }
            used += 1;
            out.push(x);
            continue;
        };
        let e = entry(h, &id);
        // (CONTENT-ADDRESSED — its round SAID so, `content_addressed` — is never subscribed, whatever it asked. A contract
        // that can change is FOLLOWED once any ask subscribes it — an entry its first, unsubscribed ask made (a member
        // not followed yet: a fresh account before its mandate's first tick) is never kept as content-addressed: k95-long-
        // tree on 81eec94, fx's node held the account's key log and card from 16:48:26 for good — `+sub` asks answered
        // from that copy, never let go by what the page did — and never learned fy's device, credentialed at 16:48:49.)
        let subscribe = subscribe && e.is_none_or(|e| if held_for_good() { e.follows } else { !e.fixed });
        let worth = if WORTH.with(|m| m.borrow().contains(&id)) { Worth::Low as u8 } else { e.map_or(0, |e| e.worth) };
        match e.map(|e| e.s) {
            // HELD: answered here while it is current — a contract that can change only once its subscription is taken.
            // (…and one held UNFOLLOWED, got from the network this wake-up or the one before — `FRESH`, what `held` lets a
            // decision read: live k68-erase r3 on the spend-cap build with the re-reads paced low, 12-21, fx — the round
            // placing C re-read its 5–7 unfollowed inputs at EVERY wake-up (w20 5, w21 7, w22 6: ~0.5 s of the reads'
            // ~0.6 s a minute), and C's first reads were held at the floor w19–w22, C added at w23, past the window.)
            Some(S::Held) if e.is_some_and(|e| e.subscribed) || !subscribe && !e.is_some_and(|e| e.mutable) || held_for_good() && !subscribe || !reread_each_run() && e.is_some_and(|e| e.mutable && !e.subscribed) && fresh_now(h, &id) => {
                #[cfg(feature = "spend")]
                census_asked(&id);
                here.push(Reply::Got { id, state: h.get_secret(&key(H, &id)) });
                continue;
            }
            // HELD, NOT SUBSCRIBED, A PAGE OPEN (held from the page's word, or its subscription refused): answered from
            // its copy — CURRENT until what changes it is known (`page_signed`, `page_ahead`, a round finding it behind,
            // a short space picture: each lets it go, and it is read from the page again) — its subscription taken at the
            // next wake-up with no page open (`LATER`), never with one. (With a page open the door reads nothing itself,
            // and nothing notifies an unsubscribed copy.)
            Some(S::Held) if page => {
                // (Held from an unsubscribed ask, asked to follow now: FOLLOWED from here — what the page does lets it go.)
                if let Some(e) = e.filter(|e| !e.follows) {
                    put_entry(h, &id, Some(Entry { follows: true, ..e }));
                }
                here.push(Reply::Got { id, state: h.get_secret(&key(H, &id)) });
                later.push(id);
                continue;
            }
            // ASKED: its answer is on its way (every round sees it). WAITING ON THE PAGE: its word is. — ONLY WHILE IT IS
            // LISTED WHERE THAT ANSWER COMES FROM (the asks out; the page's first reads): the entry and its list are two
            // keys, and a run freenet KILLS MID-FLUSH keeps one without the other (its 5 s backstop: `lib.rs` writes a
            // run's keys at its end, in order — `door/e/…` before `identity_upkeep/first-reads`). Live k90 on 09084ec,
            // 12-10: C's node's page request ran past 5 s at w77 (fx.log 16:21:59, "WASM execution timed out"); a block
            // of the space's acts tree stayed waiting on the page, named in no list — never sent, never read by the
            // page, every round's ask of it swallowed here — and the round stalled from w78 to the run's end, C never
            // placed. An entry its list lost is asked again now, as a first ask is.
            Some(S::Asked(_)) if asked.contains(&id) || waits_unlisted() => continue,
            Some(S::Page { .. }) if first.contains(&id) || identity::upkeep_first_reads(h).contains(&id) || waits_unlisted() => continue,
            // NOT THERE (content-addressed), not due again yet: answered here.
            Some(S::Gone { at }) if !subscribe && w < at + again_after(e.map_or(1, |e| e.misses)) => {
                here.push(Reply::Got { id, state: None });
                continue;
            }
            // ANY READ WITH A PAGE OPEN — a first, a block a head names, a not-there due again, one let go: NOT SENT —
            // the page reads it and hands its state back (`page_open`).
            _ if page => {
                put_entry(h, &id, Some(Entry { s: S::Page { at: w }, follows: subscribe || e.is_some_and(|e| e.follows), subscribed: e.is_some_and(|e| e.subscribed), misses: e.map_or(0, |e| e.misses), fixed: e.is_some_and(|e| e.fixed), mutable: e.is_some_and(|e| e.mutable), worth }));
                first.push(id);
                continue;
            }
            _ => {}
        }
        let cost = 1 + u32::from(subscribe && !e.is_some_and(|e| e.subscribed));
        let us = crate::duty::cost(&Io::Get { id, subscribe: cost > 1 });
        // (A LOW read — a held copy's subscription, a standing wait, a read its round said is worth little — goes only
        // while the balance after it stays at the RESERVE: the band from there down to the floor is the DECISION reads'.
        // Live k68 r1 on 092b55c, 12-18: fx's first wake-up after A's page closed (w4320) sent 63 GETs (52 +sub) — the
        // page's waiting reads and its held copies' subscriptions — down to the floor, "balance 3062 ms after these,
        // floor 3100 ms"; C's join came after, and the space round that places C was held at every wake-up w4320–w4323
        // ("door: 1 read(s) held for the duty budget … 3019 ms"), one read a wake-up — C never placed in the window.)
        // (…a LOW FEED's read its round WAITS ON is a decision read here: a feed's worth is what following it is worth,
        // never whether the decision that reads it may wait — live k68 r1 on f43dc69, 12-19, fx w52–w53: the round
        // naming C read C's feeds, one "held for the duty budget" at 4284 ms and 4671 ms, under the reserve, and C was
        // never placed. …only while that round PLACES someone, `round_decides`: a routine round's low feeds stay low.)
        // (…and a RE-READ of a copy held unfollowed — past the subscriptions, freshness by reading — is LOW unless a
        // placing round waits on it: live k68-erase r3 on the spend-cap build, 12-21, fx at 8 slots + the inbox: the
        // rounds' re-reads after A's page closed ("5 + 1 + 3 + 2 + 4 read(s) not followed", w19) took the reads' band to
        // the floor, and the round placing C held its first reads w19–w22 ("held for the duty budget … 3055 ms") — C
        // added at w22, 4.5 min after its join, past the window. At the cap a decision input is still never answered
        // from a stale copy: its round waits on the re-read, paced above the reserve.)
        let reread = !reread_decision() && e.is_some_and(|e| e.s == S::Held && e.mutable && !e.subscribed) && !round_decides(h, &id);
        let low_read = (worth == Worth::Low as u8 && !round_decides(h, &id)) || LOW.with(|l| l.borrow().contains(&id)) || reread;
        let keep = if low_read && low_band() { crate::duty::RESERVE_US } else { crate::duty::FLOOR_KEEP_US };
        let mut over_duty = paced && !ADMITTED.with(|a| a.borrow_mut().remove(&id)) && bal - us < keep;
        // (…but ONE READ A WAKE-UP goes while the bucket stays above zero — freenet starts a wake-up at any positive
        // balance: a held read is never held for good where the other work keeps the balance under the floor. A
        // decision read's: a low one waits for the bucket to refill past the reserve, as it does at rest.)
        if over_duty && !(low_read && low_band()) && bal - us > 0 && progress_wake(h) < identity::upkeep_wakeups(h) {
            h.set_secret(PROGRESS_WAKE, &identity::upkeep_wakeups(h).to_le_bytes());
            over_duty = false;
        }
        if used + cost > BUDGET || over_duty {
            // (…LOW NOT kept with it: `low` is this run's word — asked again, the read is paced by what it is worth
            // (`worth`, `round_decides`). Live k68-erase on c265340, 12-21, fx: A's page closed and its held copies'
            // subscriptions went LOW (`subscribe_later`) — A's own inbox among them; kept low in WANTED, the inbox read
            // was held under the reserve w31–w34 (balance 4813, 4270, 4239, 4632 ms) while C's history ask sat in it,
            // and C was never placed in the window. A decision input's read is a decision read once its first run is
            // past.)
            if !wanted.iter().any(|(x, _)| *x == id) {
                wanted.push((id, subscribe));
            }
            // (…its WORTH kept with it: asked again from `woke`, out of the round that marked it low (`low`), a low one
            // must not take a decision input's subscription.)
            if worth != e.map_or(0, |e| e.worth) {
                put_entry(h, &id, Some(match e {
                    Some(e) => Entry { worth, ..e },
                    None => Entry { s: S::New, follows: false, subscribed: false, misses: 0, fixed: false, mutable: false, worth },
                }));
            }
            held_duty += usize::from(over_duty);
            if over_duty {
                held_ids.push((id, low_read && low_band()));
            }
            continue;
        }
        used += cost;
        if paced {
            bal -= us;
            sent_us += us;
        }
        // (THE DELEGATE's SUBSCRIPTIONS kept within `SUBS_MAX`: past it, read — not followed — and read again when
        // asked, never held as content-addressed.)
        let sub_now = subscribe && !e.is_some_and(|e| e.subscribed) && (inbox_slot(h, &mut subs, &id) || sub_room(&mut subs, &id, worth, &mut || *reserve.get_or_insert_with(|| reserved(h))));
        let over = subscribe && !e.is_some_and(|e| e.subscribed) && !sub_now;
        if over {
            subs_full.push(id);
        }
        put_entry(h, &id, Some(Entry { s: S::Asked(w), follows: subscribe || e.is_some_and(|e| e.follows), subscribed: e.is_some_and(|e| e.subscribed), misses: e.map_or(0, |e| e.misses), fixed: e.is_some_and(|e| e.fixed), mutable: e.is_some_and(|e| e.mutable) || over, worth }));
        if !asked.contains(&id) {
            asked.push(id);
        }
        // (A RE-READ of a contract that can change, held UNFOLLOWED — past the subscriptions, freshness is by reading:
        // counted, said once a run.)
        if e.is_some_and(|e| e.s == S::Held && e.mutable && !e.subscribed) {
            rereads += 1;
            #[cfg(feature = "spend")]
            reread_ids.push(format!("{}{}", identity::hex(&id[..4]), if e.is_some_and(|e| e.worth > 0) { "/low" } else { "" }));
        }
        #[cfg(feature = "spend")]
        census_asked(&id);
        out.push(Io::Get { id, subscribe: sub_now });
    }
    put_list(h, SUBS, &subs);
    if !subs_full.is_empty() && is_loud() {
        put_list(h, SUBS, &subs);
        let [d, o] = subscriptions_by_worth(h);
        identity::upkeep_trace(h, &[format!("door: {} read(s) not followed — this delegate holds {} subscriptions ({d} decision input(s), {o} low; {} reserved for decisions), freenet's limit {SUBS_LIMIT} (kept at {SUBS_MAX})", subs_full.len(), subs.len(), reserved(h))]);
    }
    if sent_us > 0 {
        reads_shadow_charge(h, sent_us);
    }
    if rereads > 0 && is_loud() {
        identity::upkeep_trace(h, &[format!("door: {rereads} re-read(s) of copies held unfollowed (subscriptions {})", list::<H, [u8; 32]>(h, SUBS).len())]);
        // (Spend builds: WHICH — per copy, so the at-cap cost scales.)
        #[cfg(feature = "spend")]
        for chunk in reread_ids.chunks(24) {
            identity::upkeep_trace(h, &[format!("door: re-read: {}", chunk.join(" "))]);
        }
    }
    #[cfg(feature = "spend")]
    census_flush(h);
    if held_duty > 0 && is_loud() {
        // (EVERY DECISION read held named, the LOW ones — held at the reserve, by design — up to 8, marked `/low`: whether
        // a decision read waits more than a wake-up is read from the trace, not inferred from the balance.)
        let low = held_ids.iter().filter(|(_, l)| *l).count();
        let mut named: Vec<String> = held_ids.iter().filter(|(_, l)| !*l).map(|(x, _)| identity::hex(&x[..4])).collect();
        named.extend(held_ids.iter().filter(|(_, l)| *l).take(8).map(|(x, _)| format!("{}/low", identity::hex(&x[..4]))));
        identity::upkeep_trace(h, &[format!("door: {held_duty} read(s) held for the duty budget to a later wake-up (balance {} ms after these, floor {} ms) [{}{}]", bal / 1000, crate::duty::FLOOR_KEEP_US / 1000, named.join(" "), if low > 8 { " …" } else { "" })]);
    }
    put_list(h, WANTED, &wanted);
    put_list(h, ASKED, &asked);
    wait_on_page(h, &first);
    if !later.is_empty() {
        let mut l: Vec<[u8; 32]> = list(h, LATER);
        let n = l.len();
        for id in later {
            if !l.contains(&id) {
                l.push(id);
            }
        }
        if l.len() != n {
            put_list(h, LATER, &l);
        }
    }
    (out, here)
}

/// A GET ANSWERED (`state`: none — not there): held, or remembered not there (content-addressed only). `false`: not
/// the door's ask (taken as it is).
pub fn got<H: Host>(h: &mut H, id: &[u8; 32], state: Option<&[u8]>) -> bool {
    let Some(e) = entry(h, id) else { return false };
    // (NEVER LESS THAN THIS NODE WROTE — `versioned::own_over`: an answer below its own step, or NOT THERE for a contract
    // it made, merged with the state it wrote.)
    let merged = crate::versioned::own_over(h, id, state);
    let state = merged.as_deref();
    let w = identity::upkeep_wakeups(h);
    // (AN ANSWER WRITES ONLY ITSELF — its copy and its entry, FOUNDATION §3 R7: the asks list and the held blocks are
    // kept when the answers are TAKEN (`take_answered`), once a batch — 11-03, a GET answer's run wrote ~10 keys, 85–225 ms,
    // and 8–31 of them a minute spent the duty budget 2–7 times over.)
    match state {
        Some(st) => {
            h.set_secret(&key(H, id), st);
            put_entry(h, id, Some(Entry { s: S::Held, misses: 0, ..e }));
            // (A contract that can change, held unfollowed: current for this wake-up and the next — `held`.)
            if e.mutable && !e.subscribed {
                mark_fresh(h, id, w);
            }
            let mut gone: Vec<[u8; 32]> = list(h, GONE);
            if gone.contains(id) {
                gone.retain(|x| x != id);
                put_list(h, GONE, &gone);
            }
        }
        None if e.changes() => {
            // (A contract not there: nothing held, never asked again here — DECIDED ABSENT by its round, asked again
            // only when its listing moved, §2 R5.)
            h.set_secret(&key(H, id), &[]);
            put_entry(h, id, None);
        }
        None => {
            put_entry(h, id, Some(Entry { s: S::Gone { at: w }, misses: e.misses + 1, ..e }));
            let mut gone: Vec<[u8; 32]> = list(h, GONE);
            if !gone.contains(id) {
                gone.push(*id);
                put_list(h, GONE, &gone);
            }
        }
    }
    true
}

// AN UNPROMPTED RUN's READS ARE PACED BY THE DUTY BUDGET (FOUNDATION §3 R7) in the one door every read passes (`issue`):
// each answer is a run freenet charges (a GET's `got`, its SUBSCRIBE's `subscribed`), and the door bounded a wake-up's
// reads only by freenet's 300 operations a minute (`BUDGET`, 140) — ~70 GET+SUBSCRIBEs, ~7 s of a 10 s bucket. Live k68
// ×3 on the spend build of db56b09 (12-14, fy): at the first wake-up after k68 r1's pages closed (w61, 23:51:43) the
// rounds' reads went out at once — got 119 runs + subscribed 85 in one minute, the ledger's model 6560 ms, freenet's
// charge as the shadow kept it 9832 ms, its bucket to 472 ms; after r2's (w68, 23:58–00:02) got 56 + subscribed 29 +
// notified 19, the shadow to −2520 ms, and freenet skipped three wake-ups (00:01:28, 00:03:17, 00:05:05). In l4 on
// db56b09 (21:44:42) the one it skipped on fx held C's history ask past k68 r2's deadline ("C's fresh tree places C"
// FAIL). A read the budget does not take now is WANTED (`woke`: asked at the next wake-up, paced again); a re-key's
// part is admitted by its round (`rekey_round::paced`, which may go at the floor) — `admitted`. Admitted down to the
// FLOOR (`duty::FLOOR_KEEP_US`: what freenet needs to start the next wake-ups), on the lower of two accounts: the
// ledger less the asks still out at their price (`owed`) — and the READS' OWN SHADOW (`reads_shadow`): every read sent
// at its calibrated price (`duty::cost`), refilled as the ledger refills. The ledger charges an answer run its own time
// after the fact, not the node's gap before it (w61 above: its model of the minute 6560 ms, freenet's charge 9832), so
// a chain of answers read it ever higher than freenet's bucket.
const READS_SHADOW: &[u8] = b"door/reads-shadow";
/// The wake-up whose one read went past the floor (`issue`): one a wake-up.
const PROGRESS_WAKE: &[u8] = b"door/progress-wake";
fn progress_wake<H: Host>(h: &H) -> u64 {
    h.get_secret(PROGRESS_WAKE).and_then(|b| b.try_into().ok()).map(u64::from_le_bytes).unwrap_or(0)
}
pub fn reads_shadow<H: Host>(h: &H) -> i64 {
    let now = crate::duty::now_ms(h);
    let (bal, at): (i64, u64) = h.get_secret(READS_SHADOW).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or((crate::duty::BURST_US, now));
    (bal + now.saturating_sub(at) as i64 * (crate::duty::REFILL_US_PER_S - crate::duty::UNASKED_US_PER_S) / 1000).min(crate::duty::BURST_US)
}
/// Reads kept for a later wake-up: WANTED (past a wake-up's operations, or held for the duty budget) and the copies
/// whose subscription waits (`LATER`).
pub fn wanted_count<H: Host>(h: &H) -> usize {
    list::<H, ([u8; 32], bool)>(h, WANTED).len() + list::<H, [u8; 32]>(h, LATER).len()
}
fn reads_shadow_charge<H: Host>(h: &mut H, us: i64) {
    let bal = (reads_shadow(h) - us).max(crate::duty::FLOOR_US);
    h.set_secret(READS_SHADOW, &bincode::serialize(&(bal, crate::duty::now_ms(h))).expect("a shadow encodes"));
}
thread_local! {
    /// This run's reads its round admitted against the budget already (a re-key's part): not paced again here.
    static ADMITTED: std::cell::RefCell<std::collections::BTreeSet<[u8; 32]>> = const { std::cell::RefCell::new(std::collections::BTreeSet::new()) };
}
/// These reads were admitted by their round against the budget (`rekey_round`): the door does not pace them again.
pub fn admitted(io: &[Io]) {
    ADMITTED.with(|a| a.borrow_mut().extend(io.iter().filter_map(|x| if let Io::Get { id, .. } = x { Some(*id) } else { None })));
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (db56b09's door): reads bounded by `BUDGET` alone.
    pub(crate) static NO_READ_PACE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (bccc310's door): a page's copies subscribed at its close whether a subscription can be
    /// taken or not.
    pub(crate) static HANDOVER_ANY: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
fn reread_each_run() -> bool {
    #[cfg(test)]
    return REREAD_EACH_RUN.with(|f| f.get());
    #[cfg(not(test))]
    false
}
fn reread_decision() -> bool {
    #[cfg(test)]
    return REREAD_DECISION.with(|f| f.get());
    #[cfg(not(test))]
    false
}
fn handover_static() -> bool {
    #[cfg(test)]
    return HANDOVER_STATIC.with(|f| f.get());
    #[cfg(not(test))]
    false
}
fn handover_any() -> bool {
    #[cfg(test)]
    return HANDOVER_ANY.with(|f| f.get());
    #[cfg(not(test))]
    false
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (b23b6ee's hand-over): each copy's slot checked against the subscriptions held, none against
    /// the ones planned before it.
    pub static HANDOVER_STATIC: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (b23b6ee's pacing): a re-read of a copy held unfollowed paced to the floor, as a decision
    /// read is.
    pub static REREAD_DECISION: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (b23b6ee's door): a copy held unfollowed read again each time its round asks, however
    /// lately got.
    pub static REREAD_EACH_RUN: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (092b55c's door): a low read paced to the floor as a decision read is.
    pub(crate) static NO_LOW_BAND: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (52a6536's band): a read of a LOW feed held to the reserve though its round waits on it.
    pub(crate) static NO_ROUND_DECIDES: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (2bcfaa5's band): every low feed a round waits on paced as a decision read — a routine round's too.
    pub(crate) static ANY_ROUND_READ: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// The reads a round waits on, said here by a test of the door alone (`upkeep::waits_on` in a running node), and
    /// whether that round places someone (`upkeep::places_now`).
    pub(crate) static ROUND_WAITS: std::cell::RefCell<std::collections::BTreeSet<[u8; 32]>> = const { std::cell::RefCell::new(std::collections::BTreeSet::new()) };
    pub(crate) static ROUND_PLACES: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// A read the follower's round waits on WHILE THAT ROUND PLACES SOMEONE (`upkeep::places_now`: an account asks its
/// space's history here, unanswered — a newcomer): paced as a decision read, whatever its feed's worth. A ROUTINE
/// round's low feeds stay low: the reserve band is the decisions'. Live k68 on 2bcfaa5 (12-19, fx, r1/r2): every low
/// feed a round waits on paced as a decision, the pass's rounds over the earlier probes' spaces spent each wake-up to
/// the floor (w51 "balance 3007 ms", 22 `+sub` reads; median 3017 ms over w50–w53, 4626 ms on e416f06) and A's inbox
/// (e18f5bc2, C's history ask) was held w51–w52. And on e6a5934 (only a FIRST read a decision, 12-19 l2 r1, fx): the
/// round placing C waited on A's own tail 77073804, PUT at w51 — known here, so low — "gave way … [77073804 Held]" at
/// w56 and w57 with "1 read(s) held … 3794 ms", C never placed.
fn round_decides<H: Host>(h: &H, id: &[u8; 32]) -> bool {
    #[cfg(test)]
    if NO_ROUND_DECIDES.with(|f| f.get()) {
        return false;
    }
    #[cfg(test)]
    if ROUND_WAITS.with(|w| w.borrow().contains(id)) {
        return ANY_ROUND_READ.with(|f| f.get()) || ROUND_PLACES.with(|f| f.get());
    }
    crate::upkeep::waits_on(h, id) && crate::upkeep::places_now(h)
}
fn low_band() -> bool {
    #[cfg(test)]
    return !NO_LOW_BAND.with(|f| f.get());
    #[cfg(not(test))]
    true
}
fn read_paced() -> bool {
    #[cfg(test)]
    return !NO_READ_PACE.with(|f| f.get());
    #[cfg(not(test))]
    true
}
/// What the asks still out will be charged when answered (each GET's answer, its SUBSCRIBE's).
fn owed<H: Host>(h: &H) -> i64 {
    list::<H, [u8; 32]>(h, ASKED)
        .iter()
        .filter_map(|id| entry(h, id).filter(|e| matches!(e.s, S::Asked(_))).map(|e| (*id, e)))
        .map(|(id, e)| crate::duty::cost(&Io::Get { id, subscribe: e.follows && !e.subscribed }))
        .sum()
}

/// AN ASK STILL OUT (sent, not answered): the rounds are driven when none is — the answers taken together.
pub fn outstanding<H: Host>(h: &H) -> bool {
    list::<H, [u8; 32]>(h, ASKED).iter().any(|id| matches!(entry(h, id).map(|e| e.s), Some(S::Asked(_))))
}
/// THE ANSWERS TAKEN (each once): every ask sent and answered since the last taking — held (its copy), or not there —
/// as the rounds' replies, in the order asked; the asks still out kept. The held blocks noted here (their cap kept),
/// so an answer's own run writes only itself.
pub fn take_answered<H: Host>(h: &mut H) -> Vec<Reply> {
    let asked: Vec<[u8; 32]> = list(h, ASKED);
    if asked.is_empty() {
        return Vec::new();
    }
    let (mut out, mut keep) = (Vec::new(), Vec::new());
    let mut blocks: Vec<[u8; 32]> = list(h, HELD_BLOCKS);
    let n = blocks.len();
    let mut moved = false;
    for id in asked {
        match entry(h, &id) {
            Some(Entry { s: S::Asked(_), .. }) => keep.push(id),
            Some(e @ Entry { s: S::Held, .. }) => {
                out.push(Reply::Got { id, state: h.get_secret(&key(H, &id)) });
                if !e.changes() {
                    blocks.retain(|x| *x != id);
                    blocks.push(id);
                    moved = true;
                }
            }
            _ => out.push(Reply::Got { id, state: None }),
        }
    }
    while blocks.len() > BLOCKS {
        let old = blocks.remove(0);
        h.set_secret(&key(H, &old), &[]);
        put_entry(h, &old, None);
    }
    if moved || blocks.len() != n {
        put_list(h, HELD_BLOCKS, &blocks);
    }
    put_list(h, ASKED, &keep);
    out
}

/// A contract WRITTEN here (a PUT answered — its id known only then; an UPDATE is let go as it is sent): the door's
/// copy is the old one — read again on the next ask.
/// A SHORT PICTURE's INPUTS held from the PAGE's word with no subscription (G2c 3a): let go — the next round reads
/// them from the page again (with a page open) or the network. Nothing else tells the door they changed: with a page
/// open it reads nothing itself, and nothing notifies a copy it holds unsubscribed (live k88-join-kick on fx/fy, 11-29:
/// A's page wrote its kick into its acts and A's node decided "the list read SHORT" from the acts copy the page had
/// said before, every round, for minutes — every write refused; before 3a the page's own mark hid it). A subscribed
/// copy stays: its changes are notified.
pub fn let_go_page_copies<H: Host>(h: &mut H, ids: &[[u8; 32]]) {
    for id in ids {
        // (AN ANSWER NOT TAKEN YET — held, on the asks list: the rounds take it first; let go then, its answer was
        // NOT THERE — `take_answered` — and its round decided it absent: sim device-joins seed 569 at 1000 seeds, the
        // devices list let go by the page's tree ahead between its answer and its taking, no devices for good.)
        if list::<H, [u8; 32]>(h, ASKED).contains(id) {
            continue;
        }
        if let Some(e) = entry(h, id).filter(|e| e.s == S::Held && e.changes() && !e.subscribed) {
            // (Let go, not forgotten: what it is — said to change, followed — kept with it.)
            put_entry(h, id, Some(Entry { s: S::New, ..e }));
            h.set_secret(&key(H, id), &[]);
        }
    }
}
pub fn written<H: Host>(h: &mut H, id: &[u8; 32]) {
    if list::<H, [u8; 32]>(h, ASKED).contains(id) {
        return;
    }
    if let Some(e) = entry(h, id).filter(|e| e.s == S::Held) {
        put_entry(h, id, Some(Entry { s: S::New, ..e }));
        h.set_secret(&key(H, id), &[]);
    }
}

/// A SUBSCRIPTION's answer: taken (a held copy is now current), or refused (asked again with the next read of it — its
/// place among `SUBS_MAX` given back).
pub fn subscribed<H: Host>(h: &mut H, id: &[u8; 32], ok: bool) {
    if let Some(e) = entry(h, id) {
        put_entry(h, id, Some(Entry { subscribed: ok, ..e }));
    }
    if !ok {
        let mut subs: Vec<[u8; 32]> = list(h, SUBS);
        let n = subs.len();
        subs.retain(|x| x != id);
        if subs.len() != n {
            put_list(h, SUBS, &subs);
        }
    }
}

/// THE DELEGATE's SUBSCRIPTIONS (freenet 0.2.146 `wasm_runtime/delegate_subscriptions.rs:178`
/// `MAX_CONTRACT_SUBSCRIPTIONS_PER_DELEGATE = 256`, durable per delegate key): past it freenet EVICTS the coldest one to
/// admit a new one and never tells the delegate (v466 check, fy 16:34:21: "Delegate at its contract-subscription cap;
/// evicted its coldest subscription") — a copy this door holds as current, then never notified again. freenet 0.2.146
/// cannot unsubscribe (`UnsubscribeContractRequest` fails the run, #5600), so a subscription once taken is held for good:
/// the door keeps the list of the ones it took (`door/subs`) and takes a new one only while it holds fewer than
/// `SUBS_MAX` — past it, a contract that can change is READ, not followed (re-read on each ask, as a dormant member's).
/// A refused subscription gives its place back (`subscribed`).
#[cfg(not(feature = "spend-cap"))]
pub const SUBS_LIMIT: usize = 256;
#[cfg(not(feature = "spend-cap"))]
pub const SUBS_MAX: usize = 240;
// (MEASURING ONLY — the `spend-cap` build reaches the cap with the release probes' few accounts: 12-21, spend +
// census on fx/fy, fx held 4 subscriptions after 5 probes and fz 13, a cap of 40 never reached. The at-cap regime,
// its re-reads and their charge, measured per copy; never published live.)
#[cfg(feature = "spend-cap")]
pub const SUBS_LIMIT: usize = 24;
#[cfg(feature = "spend-cap")]
pub const SUBS_MAX: usize = 8;
const SUBS: &[u8] = b"door/subs";
/// WHAT A SUBSCRIPTION IS WORTH — the order `SUBS_MAX`'s slots go in (12-09, live k90 r1 on 5d54195: fx at the cap, C's
/// node's re-read of A's key operations "not followed" while its slots held whatever came first). Since none is ever
/// given back, the slots the DECISION INPUTS will need are RESERVED for them from the start — `RESERVE_A_SPACE` for each
/// space a mandate here names (its writers bag, its writers' catalogs, key operations and acts, its members' cards) and
/// `RESERVE_A_MEMBER` for each member here (its account's channel, key log, card and devices), with the inbox — measured on fx 12-09 (39 spaces, 14 members: 41 key-operation feeds, 20 public
/// acts, 34 bags, 14 channels among the 240 the cap held, the key operations of 18 of its spaces not followed at all).
/// What DRIVES DECISIONS — each held space's key operations, acts, writers bag and catalogs (what lists the feeds), its
/// members' key logs, cards and devices contracts, the account's channel, directory and devices (`reads::go`), the inbox
/// — takes a slot up to `SUBS_MAX`; the LOW — rows (`files`), history tails (`keys-history`), the departed tables, every
/// other table — only while fewer than `SUBS_MAX` less the reserve are held. (Versioned copies are never subscribed.) A
/// decision input past `SUBS_MAX` is read, not followed: never answered from a copy nothing notifies — read again each
/// time its round runs (`mutable`) — and, where what the node holds is evidence of a step it lacks, read by that evidence
/// as a standing wait (`versioned::next`; `keys_round`'s "placed but not in now"). Not on every pass with no evidence:
/// measured 12-09 (cost gate at 20 accounts, past the cap) — a space round run each pass for its unfollowed inputs never
/// lets an idle node rest.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Worth {
    Decides,
    Low,
}
pub const RESERVE_A_SPACE: usize = 6;
pub const RESERVE_A_MEMBER: usize = 4;
/// The slots reserved for decision inputs: by the mandates held here (above), at most `SUBS_MAX`.
pub fn reserved<H: Host>(h: &H) -> usize {
    let ms = identity::upkeep_members(h);
    let spaces: usize = ms.iter().filter_map(|m| identity::upkeep_mandate(h, m)).map(|(_, s)| s.len()).sum();
    (1 + RESERVE_A_MEMBER * ms.len() + RESERVE_A_SPACE * spaces).min(SUBS_MAX)
}
thread_local! {
    /// The reads of this run declared LOW (`worth`).
    static WORTH: std::cell::RefCell<std::collections::BTreeSet<[u8; 32]>> = const { std::cell::RefCell::new(std::collections::BTreeSet::new()) };
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (5d54195's door): every subscription first come, first served, whatever it is worth.
    pub(crate) static NO_WORTH: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// THESE READS ARE WORTH `w` (said by the round that asks them, before it asks — as `content_addressed`): kept on their
/// entries when asked, so an ask carried to a later run keeps it.
pub fn worth(ids: impl IntoIterator<Item = [u8; 32]>, w: Worth) {
    if w != Worth::Decides {
        WORTH.with(|m| m.borrow_mut().extend(ids));
    }
}
/// THE NODE's INBOX TAKES A SUBSCRIPTION WHATEVER THE OTHERS HOLD — above `SUBS_MAX`, within freenet's `SUBS_LIMIT`: it
/// is where other nodes ASK this one (a history ask a newcomer waits on), read once a wake-up from the copy its
/// notifications keep (`node::wakeup`) — unfollowed, that copy is the page's last word and an ask in it is never seen
/// (live k68-erase in the b429206 chain, 12-21, fx at 240 subscriptions: "83 kept unfollowed" at A's page's close, the
/// inbox among them; C's asks put 13:12:36 on, opened only 13:15:31, answered after the probe's window).
fn inbox_slot<H: Host>(h: &H, subs: &mut Vec<[u8; 32]>, id: &[u8; 32]) -> bool {
    #[cfg(test)]
    if NO_INBOX_SLOT.with(|f| f.get()) {
        return false;
    }
    if identity::upkeep_inbox(h) != Some(*id) || subs.len() >= SUBS_LIMIT {
        return false;
    }
    if !subs.contains(id) {
        subs.push(*id);
    }
    true
}
fn sub_room(subs: &mut Vec<[u8; 32]>, id: &[u8; 32], worth: u8, reserve: &mut dyn FnMut() -> usize) -> bool {
    if subs.contains(id) {
        return true;
    }
    // (The reserve counted only where it can matter: a low one below `SUBS_MAX`.)
    let r = if worth > 0 && subs.len() < SUBS_MAX { reserve() } else { 0 };
    if !sub_free(subs, id, worth, r) {
        return false;
    }
    subs.push(*id);
    true
}
/// Whether `sub_room` would take a subscription of `id` (worth `worth`) now — nothing taken.
fn sub_free(subs: &[[u8; 32]], id: &[u8; 32], worth: u8, reserve: usize) -> bool {
    if subs.contains(id) {
        return true;
    }
    #[cfg(test)]
    let worth = if NO_WORTH.with(|f| f.get()) { 0 } else { worth };
    !(worth > 0 && subs.len() >= SUBS_MAX - reserve || subs.len() >= SUBS_MAX)
}
/// The subscriptions held, by worth `[decision inputs, low]`.
pub fn subscriptions_by_worth<H: Host>(h: &H) -> [usize; 2] {
    let mut n = [0; 2];
    for id in list::<H, [u8; 32]>(h, SUBS) {
        n[entry(h, &id).map_or(0, |e| e.worth.min(1) as usize)] += 1;
    }
    n
}
/// The subscriptions this delegate took (at most `SUBS_MAX`).
pub fn subscriptions<H: Host>(h: &H) -> usize {
    list::<H, [u8; 32]>(h, SUBS).len()
}

/// A CHANGE pushed: its new state held (a contract the door follows) — the rounds that read it wake on it.
pub fn notified<H: Host>(h: &mut H, id: &[u8; 32], state: &[u8]) {
    if let Some(e) = entry(h, id) {
        let merged = crate::versioned::own_over(h, id, Some(state)).unwrap_or_else(|| state.to_vec());
        h.set_secret(&key(H, id), &merged);
        put_entry(h, id, Some(Entry { s: S::Held, follows: true, subscribed: true, misses: 0, ..e }));
    }
}

/// A VERSIONED COPY GOT (`versioned::answered`): the door's HELD copy of tail `id` (`params`) moved to it — only past
/// what it holds, never back. A copy not held here (let go, never asked) is left as it is: the UPDATE of X the copy went
/// out with merges it into this node's own X first, which the next read is answered from — the door's states and
/// subscriptions are never made here (sim device-joins seed 52: an entry made held, unsubscribed, here kept a page's
/// key change waiting on the page's word).
pub fn merge_copy<H: Host>(h: &mut H, id: &[u8; 32], params: &[u8], state: &[u8]) {
    let Some(e) = entry(h, id).filter(|e| e.s == S::Held) else { return };
    // (Taken only past what is held — a verified state, by its seq: `data::tail_state_seq`.)
    let Some(got) = craftworks_data::tail_state_seq(params, state) else { return };
    let held = h.get_secret(&key(H, id)).and_then(|s| craftworks_data::tail_state_seq(params, &s));
    if held.is_some_and(|s| s >= got) {
        return;
    }
    h.set_secret(&key(H, id), state);
    put_entry(h, id, Some(Entry { misses: 0, ..e }));
}

/// A SET's VERSIONED COPY GOT (G2c 3c/3d.7, `versioned::answered`): the door's HELD copy of set `id` merged with its
/// one-element state by the set's own union (`account::versioned::merge`) — never made here (as `merge_copy`).
pub fn merge_set_copy<H: Host>(h: &mut H, id: &[u8; 32], kind: craftworks_account::versioned::Kind, params: &[u8], one: &[u8]) {
    let Some(e) = entry(h, id).filter(|e| e.s == S::Held) else { return };
    let held = h.get_secret(&key(H, id));
    let Some(m) = craftworks_account::versioned::merge(kind, params, held.as_deref(), one) else { return };
    if held.as_deref() == Some(&m[..]) {
        return;
    }
    h.set_secret(&key(H, id), &m);
    put_entry(h, id, Some(Entry { misses: 0, ..e }));
}

/// A WAKE-UP: a new budget — the WANTED reads (and the first reads a page gone left) handed back to be asked by the
/// wake-up's pump (`io`: never issued here — one issue a call), an ask that never came back let go; and the
/// content-addressed reads NOT THERE whose backoff is due now (`due`: the rounds that wanted them begin again).
pub struct Woke {
    pub io: Vec<Io>,
    pub due: Vec<[u8; 32]>,
}
pub fn woke<H: Host>(h: &mut H) -> Woke {
    let w = identity::upkeep_wakeups(h);
    let mut asked: Vec<[u8; 32]> = list(h, ASKED);
    asked.retain(|id| match entry(h, id).map(|e| e.s) {
        Some(S::Asked(at)) if w.saturating_sub(at) >= LOST => {
            put_entry(h, id, None);
            false
        }
        Some(S::Asked(_)) => true,
        _ => false,
    });
    put_list(h, ASKED, &asked);
    let wanted: Vec<([u8; 32], bool)> = list(h, WANTED);
    put_list::<H, ([u8; 32], bool)>(h, WANTED, &[]);
    // (No page open any more: what waited on its word asked of the network — nobody's requests wait behind it — and
    // what its word made held, SUBSCRIBED now: read again with its subscription, as a first read is.)
    let (gone, later) = if page_open(h) { (Vec::new(), Vec::new()) } else { (page_gone(h), subscribe_later(h)) };
    // ONE ISSUE A CALL: these are handed back as the ROUNDS' asks, NOT issued here — the wake-up's pump (`node::wakeup`)
    // issues them with every other ask, within the budget. Issued here they were marked asked, and the pump's issue then
    // took them for "asked: its answer is on its way" — never sent (11-26, v460: fz's account round and fx's inbox read
    // lost `LOST` wake-ups each, k87-three and k68-erase).
    let io = wanted.into_iter().map(|(id, subscribe)| Io::Get { id, subscribe }).chain(gone).chain(later).collect();
    let due = list::<H, [u8; 32]>(h, GONE)
        .into_iter()
        .filter(|id| matches!(entry(h, id), Some(Entry { s: S::Gone { at }, misses, .. }) if w == at + again_after(misses)))
        .collect();
    Woke { io, due }
}

// A SOLE HOLDER's WRITES ARE CARRIED BY ITS PAGE (interim — FOUNDATION §3; removed once upstream hosts a delegate's
// PUT): freenet 0.2.146 hosts what a CLIENT puts — its PUT comes back through the node's own loopback into
// `relay_put_store_locally`, `host_contract` (`operations/put/op_ctx_task.rs:2811`) and `complete_host_formation`
// (`:2873` → `operations.rs:298-305`: announced, local hosting registered) — but a DELEGATE's PUT is only stored
// (`contract.rs:1758-1786`, `upsert_contract_state_deferrable`: no PutOp, no host), and a client GET serves a local copy
// only with local interest (`client_events.rs:180-187`) — so the node's OWN pages read NotFound what its delegate put
// (measured on fy 12-14: a client PUT "NEIGHBOR_HOSTING: Added contract to locally hosted", found 1 ms later; a delegate
// PUT of the re-key's root NotFound for 5 min). Another node's fetch hosts it (the relay's local fallback): a write a
// group's OTHER device will read is served once it reads it. A write with NO OTHER HOLDER is therefore ALSO handed to
// this node's pages to PUT as a client (`page_carry`: the same bytes, the delegate's PUT still made), and what must not
// happen before it is held until the page says it put THE ONES IT DEPENDS ON (`after_page_carried`: a re-key's burn of
// the pieces it replaces waits on that re-key's new pieces only).

/// Writes carried at most (the oldest let go: nothing waits on a write no longer listed).
pub const PAGE_CARRY_MAX: usize = 512;
/// What waits on the carried writes listed now: `(the ids it waits on, what goes out then)`.
const PAGE_CARRY_HELD: &[u8] = b"door/carry-held";
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (15135a2's door): no write carried — a sole holder's PUT the delegate's alone.
    pub(crate) static NO_PAGE_CARRY: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (1c0a35c): a burn waits on EVERY write listed for carrying, its own or not.
    pub(crate) static BURN_WAITS_ALL: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (b429206's door): `held` answers any copy held, current or not.
    pub(crate) static NO_FRESH_RULE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (b429206's door): the node's inbox takes a subscription only as any other read does.
    pub(crate) static NO_INBOX_SLOT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// The page-carried kind of a PUT's code (`identity::CARRY_*`): every code the node PUTs is one the page's packages hold
/// (`tail-wasm`, `bag-wasm`, `sealed-wasm`, `piece-wasm`, `block-wasm` — the files the delegate builds in).
pub fn carry_kind(code: crate::upkeep::Code) -> Option<u8> {
    match code {
        crate::upkeep::Code::Piece => Some(identity::CARRY_PIECE),
        crate::upkeep::Code::Sealed => Some(identity::CARRY_SEALED),
        crate::upkeep::Code::Block => Some(identity::CARRY_BLOCK),
        crate::upkeep::Code::Tail => Some(identity::CARRY_TAIL),
        crate::upkeep::Code::Bag => Some(identity::CARRY_BAG),
    }
}
/// THESE PUTS HAVE NO OTHER HOLDER (`(id, the PUT)`, said by their round): each listed for this node's pages to carry —
/// a kind the page cannot put, not. Written only when the list changed (R7).
pub fn page_carry<H: Host>(h: &mut H, puts: &[([u8; 32], &Io)]) {
    #[cfg(test)]
    if NO_PAGE_CARRY.with(|f| f.get()) {
        return;
    }
    let mut all = identity::upkeep_carry(h);
    let n = all.len();
    for (id, x) in puts {
        let Io::Put { code, params, state } = x else { continue };
        let Some(kind) = carry_kind(*code) else { continue };
        if !all.iter().any(|c| c.id == *id) {
            all.push(identity::CarryPut { id: *id, kind, params: params.clone(), state: state.clone() });
        }
    }
    if all.len() == n {
        return;
    }
    let over = all.len().saturating_sub(PAGE_CARRY_MAX);
    all.drain(..over);
    h.set_secret(identity::UPKEEP_CARRY, &bincode::serialize(&all).expect("carried writes encode"));
}
/// What is listed for the pages to carry now (ids).
pub fn page_carrying<H: Host>(h: &H) -> Vec<[u8; 32]> {
    identity::upkeep_carry(h).into_iter().map(|c| c.id).collect()
}
/// `io` WAITS ON THE CARRIES IT DEPENDS ON (`deps` — a re-key's burn: that re-key's own new pieces and blocks), those of
/// them listed now: out now when none is; else held, let out once the page carried every one of THEM (`page_carried`).
/// Nothing else listed gates it — a step's copy, another round's write, a page not open: a burn is what makes a removal
/// effective (owner: within 15 min), never held behind unrelated carries. What goes out now.
pub fn after_page_carried<H: Host>(h: &mut H, io: Vec<Io>, deps: &[[u8; 32]]) -> Vec<Io> {
    let listed = page_carrying(h);
    #[cfg(test)]
    let deps: &[[u8; 32]] = if BURN_WAITS_ALL.with(|f| f.get()) { &listed } else { deps };
    let waits: Vec<[u8; 32]> = deps.iter().filter(|d| listed.contains(d)).copied().collect();
    if waits.is_empty() || io.is_empty() {
        return io;
    }
    let mut held: Vec<(Vec<[u8; 32]>, Vec<Io>)> = list(h, PAGE_CARRY_HELD);
    held.push((waits, io));
    put_list(h, PAGE_CARRY_HELD, &held);
    Vec::new()
}
/// THE PAGE SAID WHAT IT CARRIED (`identity::upkeep_take_carried`): those let go of the list, and what waited on them let
/// out — what waits on a write no longer listed (carried, or let go past `PAGE_CARRY_MAX`) waits on nothing. What goes out.
pub fn page_carried<H: Host>(h: &mut H) -> Vec<Io> {
    let done = identity::upkeep_take_carried(h);
    if !done.is_empty() {
        let mut all = identity::upkeep_carry(h);
        let n = all.len();
        all.retain(|c| !done.contains(&c.id));
        if all.len() != n {
            h.set_secret(identity::UPKEEP_CARRY, &if all.is_empty() { Vec::new() } else { bincode::serialize(&all).expect("carried writes encode") });
        }
    }
    let held: Vec<(Vec<[u8; 32]>, Vec<Io>)> = list(h, PAGE_CARRY_HELD);
    if held.is_empty() {
        return Vec::new();
    }
    let now = page_carrying(h);
    let (go, keep): (Vec<_>, Vec<_>) = held.into_iter().partition(|(waits, _)| !waits.iter().any(|w| now.contains(w)));
    if go.is_empty() {
        return Vec::new();
    }
    put_list(h, PAGE_CARRY_HELD, &keep);
    go.into_iter().flat_map(|(_, io)| io).collect()
}
/// (Tests: what waits on carried writes.)
#[cfg(test)]
pub(crate) fn page_carry_held_for_tests<H: Host>(h: &H) -> usize {
    list::<H, (Vec<[u8; 32]>, Vec<Io>)>(h, PAGE_CARRY_HELD).len()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testhost::Map;

    fn wake(h: &mut Map, n: u64) {
        h.set_secret(identity::UPKEEP_WAKEUPS, &n.to_le_bytes());
    }
    fn get(id: u8, subscribe: bool) -> Io {
        Io::Get { id: [id; 32], subscribe }
    }

    /// AN ANSWER WRITES ONLY ITSELF (FOUNDATION §3 R7 — 11-03, spend build: a GET answer's run wrote ~10 keys, 85–225 ms,
    /// and 8–31 a minute spent the duty budget 2–7 times over): its copy and its entry, nothing else; the answers TAKEN
    /// together once no ask is out — each once, in the order asked, held or not there.
    #[test]
    fn an_answer_writes_only_itself_and_the_answers_are_taken_together() {
        let mut h = Map::default();
        let (out, _) = issue(&mut h, vec![get(1, true), get(2, false), get(3, false)]);
        assert_eq!(out.len(), 3);
        let before = h.0.clone();
        assert!(got(&mut h, &[1; 32], Some(b"one")));
        let changed: Vec<Vec<u8>> = h.0.iter().filter(|(k, v)| before.get(*k) != Some(*v)).map(|(k, _)| k.clone()).collect();
        assert_eq!(changed.len(), 2, "the answer's copy and entry, nothing else: {changed:?}");
        assert!(changed.contains(&key(H, &[1; 32])) && changed.contains(&key(E, &[1; 32])));
        assert!(outstanding(&h), "two asks still out");
        assert!(got(&mut h, &[2; 32], None));
        assert!(outstanding(&h), "one still out");
        assert!(got(&mut h, &[3; 32], Some(b"three")));
        assert!(!outstanding(&h), "none out: the rounds are driven now");
        let taken = take_answered(&mut h);
        assert_eq!(taken, vec![Reply::Got { id: [1; 32], state: Some(b"one".to_vec()) }, Reply::Got { id: [2; 32], state: None }, Reply::Got { id: [3; 32], state: Some(b"three".to_vec()) }], "each once, in the order asked");
        assert!(take_answered(&mut h).is_empty(), "taken once");
    }

    /// NOTHING A ROUND ASKS IS DROPPED AT THE CAP (row 39, fx 11-03: past `PUMPS` the rest was traced and returned unsent —
    /// a round waited 3 wake-ups on a devices lookup nobody asked). A round whose asks chain through the door's copies
    /// past the cap: what needs the network at the cap is SENT in that call; what the copies answer is CARRIED and
    /// answered first in the next call, which reaches the network read beyond it.
    #[test]
    fn past_the_pump_cap_nothing_a_round_asks_is_dropped() {
        let chain = |last: u8| move |_: &mut Map, id: [u8; 32], _: Option<Vec<u8>>| if id[0] < last { vec![get(id[0] + 1, false)] } else { vec![] };
        let hold = |h: &mut Map, upto: u8| {
            for i in 1..=upto {
                issue(h, vec![get(i, false)]);
                assert!(got(h, &[i; 32], Some(b"held")));
            }
        };
        // (a) the 33rd ask needs the network: sent in the same call.
        let mut h = Map::default();
        hold(&mut h, 32);
        let out = pump(&mut h, vec![get(1, false)], &mut chain(40));
        assert_eq!(out, vec![get(33, false)], "the ask past the cap that needs the network goes out now");
        // (b) the asks past the cap answer from the copies: carried, and the next call reaches the network read.
        let mut h = Map::default();
        hold(&mut h, 40);
        let out = pump(&mut h, vec![get(1, false)], &mut chain(41));
        assert!(out.is_empty(), "nothing for the network yet: {out:?}");
        let out = pump(&mut h, vec![], &mut chain(41));
        assert_eq!(out, vec![get(41, false)], "carried, answered first in the next call, and the read beyond it sent");
        assert!(pump(&mut h, vec![], &mut chain(41)).is_empty(), "carried once, not again");
    }

    /// A contract is got and subscribed ONCE; held and subscribed, it is answered here — no second GET.
    #[test]
    fn a_followed_contract_is_read_once_then_answered_from_its_copy() {
        let mut h = Map::default();
        let (out, here) = issue(&mut h, vec![get(1, true)]);
        assert_eq!((out, here.len()), (vec![get(1, true)], 0));
        assert_eq!(issue(&mut h, vec![get(1, true)]), (vec![], vec![]), "asked: not asked twice");
        assert!(got(&mut h, &[1; 32], Some(b"v1")));
        // (Its subscription not taken yet: the copy may be old — read again, and subscribed again.)
        let (out, _) = issue(&mut h, vec![get(1, true)]);
        assert_eq!(out, vec![get(1, true)], "not subscribed yet: read again, subscribed again");
        assert!(got(&mut h, &[1; 32], Some(b"v1")));
        subscribed(&mut h, &[1; 32], true);
        assert_eq!(issue(&mut h, vec![get(1, true)]), (vec![], vec![Reply::Got { id: [1; 32], state: Some(b"v1".to_vec()) }]));
        notified(&mut h, &[1; 32], b"v2");
        assert_eq!(issue(&mut h, vec![get(1, true)]).1, vec![Reply::Got { id: [1; 32], state: Some(b"v2".to_vec()) }], "the push is the copy");
        assert_eq!(held(&h, &[1; 32]), Some(b"v2".to_vec()));
    }

    /// A content-addressed read NOT THERE is answered here until the backoff is due: 1, 2, 4, then every 8 wake-ups.
    #[test]
    fn a_block_not_there_is_asked_again_backing_off() {
        let mut h = Map::default();
        let mut gaps = Vec::new();
        let mut last = 0;
        for w in 0..60u64 {
            wake(&mut h, w);
            let (out, _) = issue(&mut h, vec![get(2, false)]);
            if !out.is_empty() {
                gaps.push(w - last);
                last = w;
                assert!(got(&mut h, &[2; 32], None));
            }
        }
        assert_eq!(&gaps[1..7], &[1, 2, 4, 8, 8, 8]);
    }

    /// A content-addressed id (said by its round) is never SUBSCRIBED; NOT THERE, the wake-up its backoff is due names it
    /// (its round begins again) — once, at that wake-up.
    #[test]
    fn a_content_addressed_read_is_not_followed_and_its_due_wake_up_names_it() {
        let mut h = Map::default();
        content_addressed(&mut h, &[[7; 32]]);
        assert_eq!(issue(&mut h, vec![get(7, true)]).0, vec![get(7, false)], "never subscribed");
        assert!(got(&mut h, &[7; 32], None));
        let due: Vec<u64> = (1..20u64).filter(|w| { wake(&mut h, *w); let d = woke(&mut h).due; if !d.is_empty() { issue(&mut h, vec![get(7, true)]); got(&mut h, &[7; 32], None); } !d.is_empty() }).collect();
        assert_eq!(&due[..4], &[1, 3, 7, 15], "1, 2, 4, then 8 wake-ups apart");
        wake(&mut h, 20);
        issue(&mut h, vec![get(7, true)]);
        assert!(got(&mut h, &[7; 32], Some(b"b")));
        wake(&mut h, 23);
        assert!(woke(&mut h).due.is_empty(), "held: never due again");
    }

    /// A contract that can change, answered NOT THERE, is NEVER ASKED AGAIN BY THE DOOR — no backoff, no due wake-up
    /// (a listing names only what is made, §2 R5: its round decides it absent). Each GET of one nobody made is a 60–75 s
    /// not-found that parks this delegate (11-05, owner's node: 6 asks each on the backoff, 11 parks in 15 min).
    #[test]
    fn a_contract_not_there_is_never_asked_again_by_the_door() {
        let mut h = Map::default();
        issue(&mut h, vec![get(8, true)]);
        assert!(got(&mut h, &[8; 32], None));
        for w in 1..60u64 {
            wake(&mut h, w);
            let woke = woke(&mut h);
            assert!(!woke.due.contains(&[8; 32]) && woke.io.is_empty(), "never due, never asked by the door ({w})");
        }
        // (Control: a content-addressed read not there IS asked again on the backoff — the due wake-up names it.)
        let mut h = Map::default();
        content_addressed(&mut h, &[[9; 32]]);
        issue(&mut h, vec![get(9, false)]);
        got(&mut h, &[9; 32], None);
        wake(&mut h, 1);
        assert!(woke(&mut h).due.contains(&[9; 32]));
    }

    /// A CONTRACT not there is not remembered: asked again (its round asks only when its listing moved).
    #[test]
    fn a_contract_not_there_goes_out_again() {
        let mut h = Map::default();
        issue(&mut h, vec![get(3, true)]);
        assert!(got(&mut h, &[3; 32], None));
        assert_eq!(issue(&mut h, vec![get(3, true)]).0, vec![get(3, true)]);
    }

    /// THE BUDGET: past it, a read is kept WANTED — never sent to be refused (a refusal reads as "not there") — and
    /// asked at the next wake-up. (freenet's operations a minute alone — the duty budget, which binds first, apart:
    /// `cost_gate_an_unprompted_run_s_reads_are_paced_by_the_duty_budget`.)
    #[test]
    fn past_the_budget_reads_wait_for_the_next_wake_up() {
        NO_READ_PACE.with(|f| f.set(true));
        let mut h = Map::default();
        wake(&mut h, 1);
        let ids: Vec<Io> = (0..200u32).map(|i| { let mut id = [0u8; 32]; id[..4].copy_from_slice(&i.to_le_bytes()); Io::Get { id, subscribe: true } }).collect();
        let (out, _) = issue(&mut h, ids);
        assert_eq!(out.len() as u32, BUDGET / 2, "a GET and its SUBSCRIBE are two");
        assert_eq!(spent(&h), BUDGET);
        wake(&mut h, 2);
        let wanted = woke(&mut h).io;
        assert_eq!(wanted.len(), 200 - BUDGET as usize / 2, "the wanted handed back, not issued: the wake-up's pump asks them");
        let (again, _) = issue(&mut h, wanted);
        assert_eq!(again.len() as u32, BUDGET / 2, "the next wake-up asks the wanted, within its budget");
        wake(&mut h, 3);
        let wanted = woke(&mut h).io;
        let (rest, _) = issue(&mut h, wanted);
        assert_eq!(rest.len(), 200 - 2 * (BUDGET as usize / 2));
    }

    /// An ask that never comes back is let go after LOST wake-ups (asked again when wanted).
    #[test]
    fn an_unanswered_ask_is_let_go() {
        let mut h = Map::default();
        issue(&mut h, vec![get(4, false)]);
        wake(&mut h, LOST);
        woke(&mut h);
        assert_eq!(issue(&mut h, vec![get(4, false)]).0, vec![get(4, false)]);
    }

    /// FOLLOWED BY INTENT: the most recent members within ACTIVE, at most FOLLOWED_MAX; one whose page has not used the
    /// node for longer is not followed.
    #[test]
    fn the_most_recent_members_are_followed() {
        let mut h = Map::default();
        let m = |i: u8| [i; 32];
        for i in 0..20u8 {
            wake(&mut h, u64::from(i));
            identity::upkeep_set_mandate(&mut h, &m(i), "did", &[]);
            identity::upkeep_set_tick(&mut h, &m(i));
        }
        wake(&mut h, 20);
        let followed: Vec<u8> = (0..20u8).filter(|i| follows(&h, &m(*i))).collect();
        assert_eq!(followed, (4..20).collect::<Vec<u8>>(), "the 16 most recent");
        wake(&mut h, 19 + ACTIVE + 1);
        assert!(!follows(&h, &m(19)), "dormant past ACTIVE");
    }

    /// A READ WAITS ONLY WHILE IT IS LISTED WHERE ITS ANSWER COMES FROM (live k90 on 09084ec, 12-10: a run killed by
    /// freenet's 5 s backstop mid-flush kept a block's entry — waiting on the page — and not the first-reads list naming
    /// it; every later ask of it was swallowed and the space's round stalled for good). The killed flush is played by
    /// dropping the list key alone. Waiting on the page: the next ask lists it again. Asked of the network: sent again.
    /// CONTROL: a listed wait is still never asked twice. NEGATIVE CONTROL (`UNLISTED_WAITS`, 09084ec's door): both
    /// swallowed, nothing listed, nothing sent.
    #[test]
    fn a_wait_its_list_lost_is_asked_again() {
        let run = |unlisted: bool| {
            UNLISTED_WAITS.with(|f| f.set(unlisted));
            let mut h = Map::default();
            wake(&mut h, 5);
            identity::upkeep_set_mandate(&mut h, &[0x11; 32], "did", &[]);
            page_here(&mut h);
            content_addressed(&mut h, &[[3; 32]]);
            assert_eq!(issue(&mut h, vec![get(3, false)]), (vec![], vec![]));
            assert_eq!(identity::upkeep_first_reads(&h), vec![[3; 32]]);
            assert_eq!(issue(&mut h, vec![get(3, false)]), (vec![], vec![]), "CONTROL: listed, waiting — not asked twice");
            assert_eq!(identity::upkeep_first_reads(&h), vec![[3; 32]], "CONTROL: not listed twice");
            // (The killed flush: the entry kept, the list not.)
            put_list::<Map, [u8; 32]>(&mut h, identity::UPKEEP_FIRST_READS, &[]);
            assert_eq!(entry_said(&h, &[3; 32]), "Page { at: 5 }");
            assert_eq!(issue(&mut h, vec![get(3, false)]), (vec![], vec![]), "a page open: never sent");
            let page = identity::upkeep_first_reads(&h);
            // No page open: a read asked of the network, its asks list lost the same way.
            wake(&mut h, 5 + PAGE_AWAY);
            assert!(!page_open(&h));
            let (out, _) = issue(&mut h, vec![get(4, false)]);
            assert_eq!(out, vec![get(4, false)]);
            assert_eq!(issue(&mut h, vec![get(4, false)]).0, vec![], "CONTROL: asked, listed — not sent twice");
            put_list::<Map, [u8; 32]>(&mut h, ASKED, &[[3; 32]]);
            let again = issue(&mut h, vec![get(4, false)]).0;
            UNLISTED_WAITS.with(|f| f.set(false));
            (page, again)
        };
        assert_eq!(run(false), (vec![[3; 32]], vec![get(4, false)]), "each asked again: listed on the page, sent to the network");
        assert_eq!(run(true), (vec![], vec![]), "NEGATIVE CONTROL: the entry alone — swallowed for good");
    }

    /// THE PAGE READS FIRST: with a page open NO read is sent — a first read, a block, a not-there due again: each waits
    /// on the page's word, which carries its STATE (held here as if got, answered through the round's answer path) or
    /// none (not there: answered as the network's "none"); a read the door holds is answered as ever, one held from the
    /// page's word with no subscription too — its subscription taken at the first wake-up with no page open. The page
    /// gone (no tick for `PAGE_AWAY` wake-ups): what still waited is sent.
    #[test]
    fn with_a_page_open_every_read_waits_on_the_page() {
        let mut h = Map::default();
        let m = [0x11; 32];
        wake(&mut h, 5);
        identity::upkeep_set_mandate(&mut h, &m, "did", &[]);
        page_here(&mut h);
        assert!(page_open(&h));
        content_addressed(&mut h, &[[3; 32]]);
        let (out, here) = issue(&mut h, vec![get(1, true), get(2, true), get(3, false)]);
        assert!(out.is_empty() && here.is_empty(), "nothing sent with a page open — a block the round named included: {out:?}");
        assert_eq!(identity::upkeep_first_reads(&h), vec![[1; 32], [2; 32], [3; 32]]);
        assert!(issue(&mut h, vec![get(1, true)]).0.is_empty(), "waiting: not sent, not listed twice");
        let answers = page_said(&mut h, vec![([1; 32], None), ([2; 32], Some(b"two".to_vec())), ([9; 32], None)]);
        assert_eq!(answers, vec![([1; 32], None), ([2; 32], Some(b"two".to_vec()))], "each as the network's answer; a word on nothing waiting moves nothing");
        assert!(got(&mut h, &[1; 32], None), "the page's NOT THERE answered as the door's own ask");
        assert!(got(&mut h, &[2; 32], Some(b"two")), "the page's STATE held as the door's own answer");
        // (The answers taken, as the node takes them once none is out — `node::got`.)
        let _ = take_answered(&mut h);
        assert_eq!(issue(&mut h, vec![get(2, true)]), (vec![], vec![Reply::Got { id: [2; 32], state: Some(b"two".to_vec()) }]), "held from the page's word: answered from its copy within the Decide it was said in, NOT sent with a page open");
        assert_eq!(identity::upkeep_first_reads(&h), vec![[3; 32]]);
        // (A SHORT picture lets it go — G2c 3a: read from the page again, never sent; said again, its new copy answers.
        // CONTROL: a subscribed copy stays.)
        // (CURRENT until what changes it is known — G2c 3b: any number of the page's Decides later, its copy answers (3a:
        // read again after 16, mid-read — k95-long-tree); the page SIGNED a step of it — read from the page again; the
        // page's tree AHEAD of the node — every copy from its word read again.)
        h.set_secret(identity::UPKEEP_DECIDES, &1000u64.to_le_bytes());
        assert_eq!(issue(&mut h, vec![get(2, true)]).1, vec![Reply::Got { id: [2; 32], state: Some(b"two".to_vec()) }], "a thousand Decides later: its copy answers");
        page_signed(&mut h, &[[7; 32]]);
        assert_eq!(issue(&mut h, vec![get(2, true)]).1.len(), 1, "control: a step of another contract signed — its copy answers");
        page_signed(&mut h, &[[2; 32]]);
        assert_eq!(issue(&mut h, vec![get(2, true)]), (vec![], vec![]), "the page signed a step of it: read from the page again");
        assert_eq!(page_said(&mut h, vec![([2; 32], Some(b"two".to_vec()))]).len(), 1);
        assert!(got(&mut h, &[2; 32], Some(b"two")));
        let _ = take_answered(&mut h);
        page_ahead(&mut h);
        assert_eq!(issue(&mut h, vec![get(2, true)]), (vec![], vec![]), "the page's tree ahead of the node: read from the page again");
        assert_eq!(page_said(&mut h, vec![([2; 32], Some(b"two".to_vec()))]).len(), 1);
        assert!(got(&mut h, &[2; 32], Some(b"two")));
        let _ = take_answered(&mut h);
        assert_eq!(identity::upkeep_first_reads(&h), vec![[3; 32]]);
        let_go_page_copies(&mut h, &[[2; 32]]);
        assert_eq!(issue(&mut h, vec![get(2, true)]), (vec![], vec![]), "let go by a short picture: the page's copy waits on the page again");
        assert_eq!(identity::upkeep_first_reads(&h), vec![[3; 32], [2; 32]]);
        assert_eq!(page_said(&mut h, vec![([2; 32], Some(b"two'".to_vec()))]), vec![([2; 32], Some(b"two'".to_vec()))]);
        assert!(got(&mut h, &[2; 32], Some(b"two'")));
        let _ = take_answered(&mut h);
        assert_eq!(issue(&mut h, vec![get(2, true)]), (vec![], vec![Reply::Got { id: [2; 32], state: Some(b"two'".to_vec()) }]), "its new copy answers");
        assert_eq!(identity::upkeep_first_reads(&h), vec![[3; 32]]);
        // (The page gone: what still waited on it is sent at the wake-up, and what its word made held is SUBSCRIBED.)
        wake(&mut h, 5 + PAGE_AWAY);
        assert!(!page_open(&h));
        let left = woke(&mut h).io;
        assert_eq!(left, vec![get(3, false), get(2, true)], "the block that waited, and the held one's subscription");
        assert!(identity::upkeep_first_reads(&h).is_empty());
        assert_eq!(issue(&mut h, left).0, vec![get(3, false), get(2, true)], "handed back unissued: the wake-up's one issue SENDS them (11-26: issued twice, they never went out)");
        assert_eq!(issue(&mut h, vec![get(4, true)]).0, vec![get(4, true)], "no page open: a first read goes out at once");
        // (CONTROL of the let-go: a SUBSCRIBED copy — its changes notified — stays.)
        assert!(got(&mut h, &[4; 32], Some(b"four")));
        let _ = take_answered(&mut h);
        notified(&mut h, &[4; 32], b"four'");
        let_go_page_copies(&mut h, &[[4; 32]]);
        assert_eq!(issue(&mut h, vec![get(4, true)]).1, vec![Reply::Got { id: [4; 32], state: Some(b"four'".to_vec()) }], "control: a subscribed copy stays");
        // (A content-addressed read NOT THERE comes due with a page open again: it waits on the page, never sent.)
        assert!(got(&mut h, &[3; 32], None));
        page_here(&mut h);
        assert!(page_open(&h));
        let due = (5 + PAGE_AWAY..5 + PAGE_AWAY + 3).find(|w| { wake(&mut h, *w); !woke(&mut h).due.is_empty() });
        assert!(due.is_some(), "its backoff came due");
        page_here(&mut h);
        assert!(issue(&mut h, vec![get(3, false)]).0.is_empty(), "due with a page open: waits on the page");
        assert_eq!(identity::upkeep_first_reads(&h), vec![[3; 32]]);
    }

    /// A CONTRACT FIRST READ UNSUBSCRIBED IS FOLLOWED ONCE ASKED TO BE (k95-long-tree on 81eec94, 11-29): fx's node read
    /// the account's key log and card at 16:48:26 for a member not followed yet (a fresh account before its mandate's
    /// first tick: `door::follows` false, its round's asks unsubscribed), and held them AS CONTENT-ADDRESSED for good —
    /// every later `+sub` ask answered from that copy, never let go by the page's tree ahead, never subscribed — so fy's
    /// device, credentialed at 16:48:49, never reached its check, and the account's tree never settled. Now: asked to
    /// subscribe, it is a followed copy — with a page open answered from it until the page's tree is ahead (then read
    /// from the page again); with none, read again and subscribed. CONTROL: a read its round DECLARED content-addressed
    /// stays held, asked `+sub` or not.
    #[test]
    fn a_contract_first_read_unsubscribed_is_followed_once_asked_to_be() {
        let mut h = Map::default();
        let m = [0x11; 32];
        wake(&mut h, 5);
        identity::upkeep_set_mandate(&mut h, &m, "did", &[]);
        // (The member not followed yet, its page open: the card read unsubscribed — from the page's word.)
        page_here(&mut h);
        assert!(issue(&mut h, vec![get(1, false)]).0.is_empty(), "with a page open: from the page");
        assert_eq!(page_said(&mut h, vec![([1; 32], Some(b"card v1".to_vec()))]).len(), 1);
        assert!(got(&mut h, &[1; 32], Some(b"card v1")));
        let _ = take_answered(&mut h);
        // (A block its round declared, held too.)
        content_addressed(&mut h, &[[3; 32]]);
        assert!(issue(&mut h, vec![get(3, false)]).0.is_empty());
        assert_eq!(page_said(&mut h, vec![([3; 32], Some(b"block".to_vec()))]).len(), 1);
        assert!(got(&mut h, &[3; 32], Some(b"block")));
        let _ = take_answered(&mut h);
        // THE MEMBER FOLLOWED NOW: its round asks `+sub`. The page's tree goes ahead (its key change): the card read from
        // the page again — its new state (fy's credential on it) taken.
        assert_eq!(issue(&mut h, vec![get(1, true)]).1, vec![Reply::Got { id: [1; 32], state: Some(b"card v1".to_vec()) }], "a page open: its copy answers");
        page_ahead(&mut h);
        assert_eq!(issue(&mut h, vec![get(1, true)]), (vec![], vec![]), "the page's tree ahead: the card read from the page again");
        assert_eq!(page_said(&mut h, vec![([1; 32], Some(b"card v2".to_vec()))]).len(), 1);
        assert!(got(&mut h, &[1; 32], Some(b"card v2")));
        let _ = take_answered(&mut h);
        assert_eq!(issue(&mut h, vec![get(1, true)]).1, vec![Reply::Got { id: [1; 32], state: Some(b"card v2".to_vec()) }], "its new state answers");
        // NO PAGE OPEN: read again from the network, subscribed (the held copy is not known current).
        wake(&mut h, 5 + PAGE_AWAY);
        let _ = woke(&mut h);
        assert_eq!(issue(&mut h, vec![get(1, true)]).0, vec![get(1, true)], "no page: read again and subscribed");
        // CONTROL: the declared block stays held, asked `+sub` or not — never read again, never subscribed.
        assert_eq!(issue(&mut h, vec![get(3, true)]), (vec![], vec![Reply::Got { id: [3; 32], state: Some(b"block".to_vec()) }]), "control: content-addressed stays held");
        // A MEMBER NEVER FOLLOWED (dormant: "read, not followed") — its round says what it reads can change
        // (`can_change`): with a page open its copy answers until the page's tree is ahead; with none, read again.
        page_here(&mut h);
        can_change(&mut h, &[[5; 32]]);
        assert!(issue(&mut h, vec![get(5, false)]).0.is_empty());
        assert_eq!(page_said(&mut h, vec![([5; 32], Some(b"log v1".to_vec()))]).len(), 1);
        assert!(got(&mut h, &[5; 32], Some(b"log v1")));
        let _ = take_answered(&mut h);
        assert_eq!(issue(&mut h, vec![get(5, false)]).1.len(), 1, "its copy answers");
        page_ahead(&mut h);
        assert_eq!(issue(&mut h, vec![get(5, false)]), (vec![], vec![]), "unfollowed, the page's tree ahead: read from the page again");
        assert_eq!(page_said(&mut h, vec![([5; 32], Some(b"log v2".to_vec()))]).len(), 1);
        assert!(got(&mut h, &[5; 32], Some(b"log v2")));
        let _ = take_answered(&mut h);
        wake(&mut h, 20);
        let _ = woke(&mut h);
        assert_eq!(issue(&mut h, vec![get(5, false)]).0, vec![get(5, false)], "unfollowed, no page: read again, not subscribed");
    }

    /// Writes pass through untouched; an answer the door did not ask is not its own.
    #[test]
    fn writes_pass_and_strays_are_not_taken() {
        let mut h = Map::default();
        let put = Io::Update { id: [5; 32], delta: vec![1] };
        assert_eq!(issue(&mut h, vec![put.clone()]).0, vec![put]);
        assert!(!got(&mut h, &[6; 32], Some(b"x")));
    }
}

// ---- THE SUBSCRIPTIONS' CENSUS (spend builds only — measurement, never shipped): the wake-up each subscribed contract
// was last asked by a round; said at each wake-up by age. Freenet 0.2.146 releases no subscription (#5600): one no round
// asks any more is a slot spent for good — counted here.
#[cfg(feature = "spend")]
thread_local! {
    static CENSUS: std::cell::RefCell<std::collections::BTreeSet<[u8; 32]>> = const { std::cell::RefCell::new(std::collections::BTreeSet::new()) };
}
#[cfg(feature = "spend")]
const CENSUS_KEY: &[u8] = b"door/census";
#[cfg(feature = "spend")]
fn census_asked(id: &[u8; 32]) {
    CENSUS.with(|c| c.borrow_mut().insert(*id));
}
#[cfg(feature = "spend")]
fn census_flush<H: Host>(h: &mut H) {
    let ids: Vec<[u8; 32]> = CENSUS.with(|c| std::mem::take(&mut *c.borrow_mut()).into_iter().collect());
    if ids.is_empty() {
        return;
    }
    let w = identity::upkeep_wakeups(h);
    let mut l: Vec<([u8; 32], u64)> = list(h, CENSUS_KEY);
    let mut changed = false;
    for id in ids {
        match l.iter_mut().find(|(x, _)| *x == id) {
            Some((_, at)) if *at == w => {}
            Some((_, at)) => {
                *at = w;
                changed = true;
            }
            None => {
                l.push((id, w));
                changed = true;
            }
        }
    }
    if changed {
        put_list(h, CENSUS_KEY, &l);
    }
}
/// The census said (spend builds, at each wake-up): the subscriptions by the age of their last ask.
#[cfg(feature = "spend")]
pub fn census_report<H: Host>(h: &mut H) {
    let subs: Vec<[u8; 32]> = list(h, SUBS);
    if subs.is_empty() {
        return;
    }
    let w = identity::upkeep_wakeups(h);
    let l: Vec<([u8; 32], u64)> = list(h, CENSUS_KEY);
    let mut by = [0usize; 4];
    let mut stale = Vec::new();
    for id in &subs {
        let age = l.iter().find(|(x, _)| x == id).map(|(_, at)| w.saturating_sub(*at));
        let b = match age {
            Some(a) if a <= 5 => 0,
            Some(a) if a <= 30 => 1,
            Some(_) => 2,
            None => 3,
        };
        by[b] += 1;
        if b >= 2 {
            stale.push(format!("{}{}", identity::hex(&id[..4]), if entry(h, id).is_some_and(|e| e.worth > 0) { "/low" } else { "" }));
        }
    }
    identity::upkeep_trace(h, &[format!("census: {} subscriptions — last asked ≤5 wake-ups ago {}, 6–30 {}, >30 {}, never since the census began {}", subs.len(), by[0], by[1], by[2], by[3])]);
    for chunk in stale.chunks(24) {
        identity::upkeep_trace(h, &[format!("census: not asked in 30 wake-ups: {}", chunk.join(" "))]);
    }
}
