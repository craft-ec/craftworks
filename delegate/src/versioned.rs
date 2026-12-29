//! VERSIONED COPIES, THE NODE's HALF (FOUNDATION §2 "VERSIONED COPIES", G2c 3c/3d.6; the rule and the address are
//! `data`'s, the page's too — `data::versioned_address`, `data::behind`, `data::Open::versioned`).
//!
//! - EVERY TAIL STEP THIS NODE SIGNS (`write::signed_with`, the one place a node's tail write is made) also PUTS its new
//!   whole state as `V(X, seq)` — a Sealed contract (immutable, first state stays) — sent with the step, in the same run.
//!   What it wrote is never read back as held: ANSWERED IS NOT LANDED (`tail::Writer::landed`, the page's rule —
//!   `picture::landed`): its step not in X as read after the answer, it builds again on what the network has.
//! - A READER BEHIND (`want`): a round holding X at `held` with EVIDENCE of `named` — a record it holds naming that step
//!   (`picture`: a state read before, its own identity's signed seq, a version in another feed naming the step it
//!   replaced) — asks V(X, named), a CONTENT-ADDRESSED read through the door like any other. Got: kept by the door as
//!   any immutable read, and X's rounds begun again. Not there: asked again on a backoff (1, 2, 4 wake-ups),
//!   `data::VERSIONED_TRIES` times, then said and let go — freenet's own heal (its summary heartbeat) is then what is
//!   left.
//! - ONE READ PATH (FOUNDATION §3): the door stores only what the network answered. A round with evidence of a step
//!   reads X through `read`: X, or — X short of the step its evidence named — V(X, n), a content-addressed read the
//!   door keeps by the one read rule. Nothing merged into X's copy, no UPDATE of X sent with a copy, no index.

use crate::upkeep::{Code, Io};
use craftworks_account::versioned as sets;
use craftworks_data as data;
use craftworks_identity::{self as identity, Host};
use serde::{Deserialize, Serialize};

const WANTS: &[u8] = b"versioned/wants";
const PUTS: &[u8] = b"versioned/puts";
/// Copies LET GO (asked `VERSIONED_TRIES` times, not there): `(X, seq, the wake-up let go)` — not wanted again for
/// `GONE_FOR` wake-ups (a step nobody had made when it was asked may be made later; the last `GONE_MAX`).
const GONE: &[u8] = b"versioned/gone2";
const GONE_MAX: usize = 256;
pub const GONE_FOR: u64 = 8;
/// An ask of a copy out this many wake-ups unanswered: a miss (`asks`).
pub const OUT_FOR: u64 = 3;
/// A node's wake-up, nominally (its only clock: a standing wait's re-ask in wake-ups, `data::standing_again_wakeups`).
pub const WAKE_MS: u64 = 60_000;
/// A STANDING WAIT's SPACE IS JUDGED AGAIN this many wake-ups after its round last stood on it — not every wake-up
/// (`upkeep::stand`; 12-11, fy on 86237ec: two spaces whose account's add was refused for good stood every pass, their
/// rounds re-run each wake-up from unchanged copies — the delegate's duty budget spent at rest, its wake-ups skipped
/// through k68, k92 and the three-hop gate, and once with nothing else running). What can MOVE such a round comes by
/// itself and begins it at once: a push of what it read (`notified_by`), a wanted copy answered (`answered`), a read
/// not there coming due (`door::woke`). Its copies are asked on their own backoff meanwhile (`asks`).
pub const STAND_EVERY: u64 = 3;
/// A standing wait not stood again (its round no longer ends on it) for this many wake-ups: ended, nothing asked again
/// (past `STAND_EVERY`, the round's re-judging, with room for a pass begun late).
pub const STAND_GRACE: u64 = STAND_EVERY + 3;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Want {
    /// V's contract id.
    v: [u8; 32],
    /// X: its contract id and params.
    x: [u8; 32],
    params: Vec<u8>,
    seq: u64,
    tries: u32,
    /// The wake-up it may be asked (again) at.
    due: u64,
    /// The wake-up it was asked at (out, not answered yet): an ask unanswered `OUT_FOR` wake-ups is a miss.
    #[serde(default)]
    out: Option<u64>,
    /// A SET's copy (G2c 3c/3d.7): its kind (`account::versioned::Kind::code`) and the element named — none: a tail's,
    /// by `seq`.
    #[serde(default)]
    elem: Option<(u8, [u8; 32])>,
    /// A STANDING WAIT's (`next` with `standing`, `data::standing_again_ms`): the wake-up it last stood — asked again on
    /// the short backoff while it stands, never let go; not stood again past `STAND_GRACE` wake-ups: the wait ended.
    #[serde(default)]
    stood: Option<u64>,
    /// A DECISION's copy (`want_element_decides`): what a round waits on to decide — an asker's listing its ask names.
    /// Not LOW in the run's limit or the duty band (`door::low`), and its answer begins the rounds it marks at once
    /// (`answered`), never at the next wake-up's pass.
    #[serde(default)]
    decides: bool,
    /// ITS COPY GOT (held by the door, content-addressed): no longer asked — `read` hands it to X's readers while X is
    /// short of it; X itself holding the step, the want ends (`asks`).
    #[serde(default)]
    got: bool,
    /// A LOST STEP LOOKED FOR (`repair`, `named_step`): what is got is PUT as X itself, for every node behind. `GUESS`: no
    /// record names it — asked once, the step after each one got asked at once, and the newest put at the chain's end.
    #[serde(default)]
    repair: u8,
}
const NAMED: u8 = 1;
const GUESS: u8 = 2;

fn load<T: for<'a> Deserialize<'a>>(b: Option<Vec<u8>>) -> Vec<T> {
    b.and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
fn wants<H: Host>(h: &H) -> Vec<Want> {
    load(h.get_secret(WANTS))
}
fn set_wants<H: Host>(h: &mut H, w: &[Want]) {
    h.set_secret(WANTS, &bincode::serialize(w).expect("a list encodes"));
}
fn sealed_hash<H: Host>(h: &H) -> Option<[u8; 32]> {
    crate::rekey_round::Held::of(h).map(|x| x.codes().sealed_hash)
}
/// The copies this run puts, listed for this node's pages to carry (`door::page_carry`), each by its contract id.
fn carry_copies<H: Host>(h: &mut H, copies: &[Io]) {
    #[cfg(test)]
    if NO_COPY_CARRY.with(|f| f.get()) {
        return;
    }
    let Some(sealed) = sealed_hash(h) else { return };
    let puts: Vec<([u8; 32], &Io)> = copies.iter().filter_map(|x| if let Io::Put { params, .. } = x { Some((crate::upkeep::id_of(&sealed, params), x)) } else { None }).collect();
    crate::door::page_carry(h, &puts);
}
fn h8(id: &[u8; 32]) -> String {
    identity::hex(&id[..4])
}
#[cfg(test)]
thread_local! {
    /// THE COST GATE's count of the copies put (how many, their bytes) on this thread.
    pub(crate) static PUT_BYTES: std::cell::Cell<(usize, usize)> = const { std::cell::Cell::new((0, 0)) };
    /// …and of the copies READ (GETs of a V asked — `asks`) and how many answered NOT THERE (a miss).
    pub(crate) static GETS: std::cell::Cell<(usize, usize)> = const { std::cell::Cell::new((0, 0)) };
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (c32cb9e): no versioned copy written, none read, no own copy kept — a reader behind waits on
    /// freenet's heartbeat.
    pub(crate) static NO_VERSIONED: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (d72a7cb): an inbox item a held record names, its copy let go after its asks.
    pub(crate) static NAMED_LET_GO: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (k68-erase on a63345e): a copy the node puts is never listed for its pages to carry.
    pub(crate) static NO_COPY_CARRY: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
#[cfg(test)]
fn env_off(k: &str) -> bool {
    std::env::var(k).is_ok()
}
#[cfg(not(test))]
fn env_off(_: &str) -> bool {
    false
}
fn off() -> bool {
    #[cfg(test)]
    if NO_VERSIONED.with(|f| f.get()) {
        return true;
    }
    false
}

/// A TAIL STEP THIS NODE SIGNED (`o` committed): its versioned copy queued to go out with the step (the run's pump).
pub fn wrote<H: Host>(h: &mut H, o: &data::Open) {
    if off() {
        return;
    }
    let id = o.id_bytes();
    if let Some((params, state)) = o.versioned().filter(|_| !env_off("SIM_V_NO_PUTS")) {
        // (SAID: the step and its copy — which node made a copy, of what, is read from the trace: k68-erase on a63345e
        // asked 4535811c and no line said who made it.)
        if let Some(v) = sealed_hash(h).map(|s| crate::upkeep::id_of(&s, &params)) {
            identity::upkeep_trace(h, &[format!("versioned: {} seq {} signed here — its copy {} put, listed for its pages to carry", h8(&id), o.seq(), h8(&v))]);
        }
        let mut puts: Vec<(Vec<u8>, Vec<u8>)> = load(h.get_secret(PUTS));
        puts.push((params.to_vec(), state));
        h.set_secret(PUTS, &bincode::serialize(&puts).expect("a list encodes"));
    }
}

/// The seq of a tail state under `params` (none: not a tail state, or empty).
pub fn seq_of(params: &[u8], state: &[u8]) -> Option<u64> {
    data::tail_state_seq(params, state)
}

/// THE ONE READ OF A STEP (`read(x, n)`): X as the door answered it (`state`) — and, X SHORT of step `n` a round's
/// evidence named (`want`, the round's own declaration: a tail's seq, a set's element), V(X, n) read instead: a
/// content-addressed read the door keeps by the one read rule (a tail's copy is X's whole state at `n`; a set's, the one
/// element, taken by X's own union). A copy the door no longer holds is asked again (`asks`). Called by the rounds that
/// read X with evidence (`upkeep::read_got`, `account_round::replied`, the inbox read) — nothing stored, no index.
pub fn read<H: Host>(h: &mut H, x: &[u8; 32], state: Option<Vec<u8>>) -> Option<Vec<u8>> {
    let (st, lost) = read_as(h, x, state);
    if !lost.is_empty() {
        let mut w = wants(h);
        for e in w.iter_mut().filter(|e| lost.contains(&e.v)) {
            (e.got, e.due, e.out) = (false, 0, None);
        }
        set_wants(h, &w);
    }
    st
}
/// `read`, without asking again: `(what is read, the copies the door no longer holds)`.
fn read_as<H: Host>(h: &H, x: &[u8; 32], state: Option<Vec<u8>>) -> (Option<Vec<u8>>, Vec<[u8; 32]>) {
    let (mut st, mut lost) = (state, Vec::new());
    if off() {
        return (st, lost);
    }
    for e in wants(h).iter().filter(|e| e.x == *x && e.got) {
        let Some(vs) = crate::door::held(h, &e.v) else {
            lost.push(e.v);
            continue;
        };
        match e.elem {
            None => {
                if seq_of(&e.params, &vs) > st.as_deref().and_then(|s| seq_of(&e.params, s)) {
                    st = Some(vs);
                }
            }
            Some((k, el)) => {
                let Some(kind) = sets::Kind::of_code(k) else { continue };
                if let Some(m) = sets::take(kind, &e.params, &vs, &el).and_then(|one| sets::merge(kind, &e.params, st.as_deref(), &one)) {
                    st = Some(m);
                }
            }
        }
    }
    (st, lost)
}
/// WHAT THIS NODE's ROUNDS READ OF X now (`read` of the door's copy) — the sim's I-v.
#[cfg(test)]
pub(crate) fn held<H: Host>(h: &H, x: &[u8; 32]) -> Option<Vec<u8>> {
    read_as(h, x, crate::door::held(h, x)).0
}

/// THE READ RULE on the node (`data::behind`): X held at `held`, a record naming `named` — V(X, named) asked (once:
/// a higher version named replaces a lower one wanted). `why`: what named it, said. `true`: its copy is wanted (asked or
/// to be) — `false`: nothing behind, or that copy was let go (not there after its asks: freenet's heal is left).
pub fn want<H: Host>(h: &mut H, x: &[u8; 32], params: &[u8], held: Option<u64>, named: u64, why: &str) -> bool {
    want_in(h, x, params, held, named, why, false)
}

/// `want`, for a STANDING WAIT (`standing`): never refused by a let-go, the wait stood again each call — its copy asked
/// on the short backoff while it stands (`data::standing_again_ms`).
fn want_in<H: Host>(h: &mut H, x: &[u8; 32], params: &[u8], held: Option<u64>, named: u64, why: &str, standing: bool) -> bool {
    // (`SIM_V_NO_STANDING`: the one-ask rule before — 8476bff's node, a trace's comparison.)
    let standing = standing && !env_off("SIM_V_NO_STANDING");

    if off() {
        return false;
    }
    if env_off("SIM_V_NO_WANTS") {
        return false;
    }
    let Some(addr) = data::behind(x, held, named) else { return false };
    let Some(sealed) = sealed_hash(h) else { return false };
    let v = crate::upkeep::id_of(&sealed, &addr);
    let gone: Vec<([u8; 32], u64, u64)> = load(h.get_secret(GONE));
    let now = identity::upkeep_wakeups(h);
    if !standing && gone.iter().any(|(g, s, at)| g == x && *s == named && now < at + GONE_FOR) {
        return false;
    }
    let mut w = wants(h);
    if let Some(e) = w.iter_mut().find(|e| e.x == *x && e.elem.is_none() && e.seq >= named) {
        if standing && e.stood != Some(now) {
            e.stood = Some(now);
            set_wants(h, &w);
        }
        return true;
    }
    w.retain(|e| !(e.x == *x && e.elem.is_none() && !e.got));
    w.push(Want { v, x: *x, params: params.to_vec(), seq: named, tries: 0, due: 0, out: None, elem: None, stood: standing.then_some(now), decides: false, got: false, repair: 0 });
    set_wants(h, &w);
    crate::door::content_addressed(h, &[v]);
    identity::upkeep_trace(h, &[format!("versioned: {} held at {} — {why} names seq {named}: its copy {} asked", h8(x), held.map_or("none".into(), |s| s.to_string()), h8(&v))]);
    true
}

/// THE STEP AFTER `held` OF X LOOKED FOR, no record naming one (`keys_round::feeds_again`): a tail takes a delta only as
/// its exact next step, so one step lost on the way (freenet's broadcast queue full) leaves a node behind for good — its
/// renewals compare no states, and a PUT of the copy it holds changes nothing (28 Dec 2026, private nodes). Each step's
/// own copy is a contract of its own, not held here: its GET goes out to the network (there: 13 to 77 ms). Asked ONCE,
/// never re-asked: its caller's turns are the backoff.
pub fn repair<H: Host>(h: &mut H, x: &[u8; 32], params: &[u8], held: u64) {
    look_for(h, x, params, held, held + 1, "looked for a lost step", GUESS);
}
/// A STEP OF X ITS WRITER NAMED on the space's work list (`keys_round::step_item`): its copy asked as any named one is.
pub fn named_step<H: Host>(h: &mut H, x: &[u8; 32], params: &[u8], named: u64) {
    let held = crate::door::held(h, x);
    let held = read_as(h, x, held).0.and_then(|s| seq_of(params, &s)).unwrap_or(0);
    look_for(h, x, params, held, named, "its writer, not placed,", NAMED);
}
fn look_for<H: Host>(h: &mut H, x: &[u8; 32], params: &[u8], held: u64, named: u64, why: &str, repair: u8) {
    if repair == GUESS && wants(h).iter().any(|e| e.x == *x && e.elem.is_none() && !e.got) || !want_in(h, x, params, Some(held), named, why, false) {
        return;
    }
    let mut w = wants(h);
    if let Some(e) = w.iter_mut().find(|e| e.x == *x && e.elem.is_none() && !e.got && e.seq == named && e.repair != repair) {
        e.repair = repair;
        set_wants(h, &w);
    }
}
/// THE NEWEST COPY GOT of X, PUT AS X where X here is still short of it: this node's copy changes, and freenet passes a
/// change on — every follower behind takes it (a whole state wins by its step).
fn put_newest<H: Host>(h: &mut H, w: &[Want], x: &[u8; 32]) -> Option<Io> {
    let e = w.iter().filter(|e| e.x == *x && e.elem.is_none() && e.got).max_by_key(|e| e.seq)?;
    let state = crate::door::held(h, &e.v)?;
    let step = seq_of(&e.params, &state)?;
    if crate::door::held(h, x).and_then(|s| seq_of(&e.params, &s)).is_some_and(|s| s >= step) {
        return None;
    }
    identity::upkeep_trace(h, &[format!("versioned: {} seq {step}: a step that was lost, put again for every node behind", h8(x))]);
    Some(Io::Put { code: Code::Tail, params: e.params.clone(), state })
}

/// A let-go copy's key in `GONE`: a tail's seq; a set's element folded to 8 bytes (its high bit set: never a seq).
fn gone_key(e: &Want) -> u64 {
    match e.elem {
        None => e.seq,
        Some((k, el)) => u64::from_le_bytes(el[..8].try_into().expect("8")) | (1 << 63) | (k as u64) << 56,
    }
}

/// THE READ RULE FOR A SET (`data::behind_element`, the page's too — G2c 3c/3d.7): X (a `kind` set, `params`) as held
/// here LACKS `element` (`held_has` false), which a record this node holds names — V(X, element)
/// asked. `true`: its copy is wanted (asked or to be) — `false`: held already, or that copy let go.
#[allow(clippy::too_many_arguments)]
pub fn want_element<H: Host>(h: &mut H, x: &[u8; 32], kind: sets::Kind, params: &[u8], held_has: bool, element: &[u8; 32], why: &str) -> bool {
    want_element_in(h, x, kind, params, held_has, element, why, false)
}
/// `want_element`, for a STANDING WAIT (a held record names the element; the reader holds the set without it): never
/// refused by a let-go, asked on the short backoff while it stands. `true`: wanted.
#[allow(clippy::too_many_arguments)]
pub fn want_element_standing<H: Host>(h: &mut H, x: &[u8; 32], kind: sets::Kind, params: &[u8], held_has: bool, element: &[u8; 32], why: &str) -> bool {
    #[cfg(test)]
    let standing = !NAMED_LET_GO.with(|f| f.get());
    #[cfg(not(test))]
    let standing = true;
    want_element_in(h, x, kind, params, held_has, element, why, standing) && standing
}
/// `want_element`, for what a round DECIDES on (an asker's listing its ask names — `history_round::inbox`): its copy
/// asked in the run that wants it, never held as a LOW read (`decides`), and its answer begins the round it marks then.
/// (Live k68 r1 on 52a6536, 12-18, fx: C's ask opened at w43, "its copy d8d59d33 asked", then "1 read(s) held for the
/// duty budget … balance 4423 ms" — a versioned copy is LOW, held to the 4.8 s reserve; got at w44, the bag's copy
/// updated, nothing ran; the pass that placed C at w45 — two wake-ups, C placed 48 s before the probe's end. r2 the
/// same: w51 asked and held at 4827 ms, w52 got, w54 placed.)
#[allow(clippy::too_many_arguments)]
pub fn want_element_decides<H: Host>(h: &mut H, x: &[u8; 32], kind: sets::Kind, params: &[u8], held_has: bool, element: &[u8; 32], why: &str) -> bool {
    #[cfg(test)]
    let decides = !NO_DECIDES.with(|f| f.get());
    #[cfg(not(test))]
    let decides = true;
    want_element_as(h, x, kind, params, held_has, element, why, false, decides)
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (52a6536's rule): an asker's listing wanted as every copy is — LOW, its answer only marking.
    pub(crate) static NO_DECIDES: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// Whether `id` is a DECISION's copy wanted here (`want_element_decides`): not LOW in the door.
pub fn decides<H: Host>(h: &H, id: &[u8; 32]) -> bool {
    wants(h).iter().any(|e| e.v == *id && e.decides)
}
#[allow(clippy::too_many_arguments)]
fn want_element_in<H: Host>(h: &mut H, x: &[u8; 32], kind: sets::Kind, params: &[u8], held_has: bool, element: &[u8; 32], why: &str, standing: bool) -> bool {
    want_element_as(h, x, kind, params, held_has, element, why, standing, false)
}
#[allow(clippy::too_many_arguments)]
fn want_element_as<H: Host>(h: &mut H, x: &[u8; 32], kind: sets::Kind, params: &[u8], held_has: bool, element: &[u8; 32], why: &str, standing: bool, decides: bool) -> bool {
    let standing = standing && !env_off("SIM_V_NO_STANDING");

    if off() || env_off("SIM_V_NO_WANTS") {
        return false;
    }
    let Some(addr) = data::behind_element(x, held_has, element) else { return false };
    let Some(sealed) = sealed_hash(h) else { return false };
    let v = crate::upkeep::id_of(&sealed, &addr);
    let now = identity::upkeep_wakeups(h);
    let e = Want { v, x: *x, params: params.to_vec(), seq: 0, tries: 0, due: 0, out: None, elem: Some((kind.code(), *element)), stood: standing.then_some(now), decides, got: false, repair: 0 };
    let gone: Vec<([u8; 32], u64, u64)> = load(h.get_secret(GONE));
    let g = gone_key(&e);
    if !standing && gone.iter().any(|(gx, s, at)| gx == x && *s == g && now < at + GONE_FOR) {
        return false;
    }
    let mut w = wants(h);
    if let Some(o) = w.iter_mut().find(|o| o.v == v) {
        if (standing && o.stood != Some(now)) || (decides && !o.decides) {
            if standing {
                o.stood = Some(now);
            }
            o.decides |= decides;
            set_wants(h, &w);
        }
        return true;
    }
    w.push(e);
    set_wants(h, &w);
    crate::door::content_addressed(h, &[v]);
    identity::upkeep_trace(h, &[format!("versioned: {} lacks {} — {why}: its copy {} asked", h8(x), h8(element), h8(&v))]);
    true
}

/// A SET WRITE THIS NODE MADE (`kind` X under `params`, the state its PUT carries — the writers bag item a writer lists
/// itself by): each element's copy queued to go out with the write.
pub fn wrote_element<H: Host>(h: &mut H, x: &[u8; 32], kind: sets::Kind, params: &[u8], state: &[u8]) {
    if off() {
        return;
    }
    let mut puts: Vec<(Vec<u8>, Vec<u8>)> = load(h.get_secret(PUTS));
    for (el, one) in sets::puts(kind, params, state) {
        if data::versioned_fits(&one) && !env_off("SIM_V_NO_PUTS") {
            puts.push((data::versioned_address(x, &data::element_version(&el)).to_vec(), one));
        }
    }
    h.set_secret(PUTS, &bincode::serialize(&puts).expect("a list encodes"));
}

/// EVIDENCE WITH NO VERSION NAMED (an operation waiting on a predecessor no feed read here holds; this account not
/// placed by what it read): NO copy GUESSED. A step no record names is learned from its feed's ARRIVAL — a followed
/// feed's notification, a work list's item — never by asking `V(X, held + 1)` of every feed read (12-23, k68 in chain 108
/// on 680e8fb, fz: "versioned: d6a7b4e6 held at 3 — an operation waits on what no feed read here holds names seq 4: its
/// copy 066bd101 asked", 12 such copies NOT FOUND, asked again on their backoff, C's wake-up cap spent on them).
/// What it keeps: the WRITERS BAG BEHIND — a member device the list names and the bag as read here lacks (its element's
/// copy, the device named); and a STANDING CONDITION (the round ends on it) marks the space's round for the next pass.
/// `standing`: the round ENDS on it (not placed, not listed) — marked; an operation waiting mid-round is not (its round
/// may still write: run again while its write is out, it would decide on its feed without that write).
pub fn next<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], reading: &crate::table::Reading, tail: &[u8], why: &str, standing: bool) {
    if off() {
        return;
    }
    #[cfg(test)]
    if GUESS_NEXT.with(|f| f.get()) {
        // THE NEGATIVE CONTROL (12-23): every judged feed's and card's next step guessed from its copy.
        for (id, seq) in reading.seqs_judged(tail) {
            if let Some(params) = reading.params_of(tail, &id) {
                want_in(h, &id, &params, Some(seq), seq + 1, why, standing);
            }
        }
        for (id, params, seq) in reading.cards_read.clone() {
            want_in(h, &id, &params, Some(seq), seq + 1, why, standing);
        }
    }
    #[cfg(not(test))]
    let _ = tail;
    writers_lacked_in(h, reading, why, standing);
    if standing {
        crate::upkeep::stand(h, member, space);
    }
}
#[cfg(test)]
thread_local! {
    pub(crate) static GUESS_NEXT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// THE WRITERS BAG LACKING A MEMBER DEVICE (`Reading::writers_bag_lacks`): each one's listing read from its copy.
/// `true`: one is wanted (the picture is short while it is).
pub fn writers_lacked<H: Host>(h: &mut H, reading: &crate::table::Reading, why: &str) -> bool {
    writers_lacked_in(h, reading, why, false)
}
fn writers_lacked_in<H: Host>(h: &mut H, reading: &crate::table::Reading, why: &str, standing: bool) -> bool {
    let Some((bag, params, lacks)) = reading.writers_bag_lacks() else { return false };
    let mut any = false;
    for w in lacks {
        any |= want_element_in(h, &bag, sets::Kind::Writers, &params, false, &w, why, standing);
    }
    any
}

/// A WRITER LISTING ITSELF in a space's writers bag (`write::rows`' one bag item, the PUT `address`/`state`): its copy
/// V(bag, writer) and its own element (`wrote_element`).
pub fn wrote_writers<H: Host>(h: &mut H, space: &[u8; 32], address: &[u8], state: &[u8]) {
    let Some(bag) = crate::rekey_round::Held::of(h).map(|c| c.bag) else { return };
    let x = crate::upkeep::id_of(&bag, address);
    wrote_element(h, &x, sets::Kind::Writers, &[address, &space[..]].concat(), state);
}

/// A WAKE-UP: each copy whose let-go (`GONE_FOR`) ran out forgotten, and its contract X returned — the rounds that read X
/// judge again (`node::wakeup` marks them): evidence that still stands asks it again. Before (G2c 3c/3d.7, sim self-enter
/// seed 305 at 1000 seeds): a copy let go after 4 asks left unanswered — while a step was waited on mid-round, a picture
/// that marks nothing — was never asked again: the node held A's key operations one step behind at rest.
pub fn woke<H: Host>(h: &mut H) -> Vec<[u8; 32]> {
    let gone: Vec<([u8; 32], u64, u64)> = load(h.get_secret(GONE));
    if gone.is_empty() {
        return Vec::new();
    }
    let now = identity::upkeep_wakeups(h);
    let (out, keep): (Vec<_>, Vec<_>) = gone.into_iter().partition(|(_, _, at)| now >= at + GONE_FOR);
    if out.is_empty() {
        return Vec::new();
    }
    h.set_secret(GONE, &bincode::serialize(&keep).expect("a list encodes"));
    let mut ids: Vec<[u8; 32]> = out.into_iter().map(|(x, _, _)| x).collect();
    ids.sort();
    ids.dedup();
    ids
}

/// WHAT GOES OUT NOW (the door's pump, every call): the versioned copies of the steps signed, and the copies wanted that
/// are due.
pub fn asks<H: Host>(h: &mut H) -> Vec<Io> {
    let mut io = Vec::new();
    let puts: Vec<(Vec<u8>, Vec<u8>)> = load(h.get_secret(PUTS));
    if !puts.is_empty() {
        h.set_secret(PUTS, &[]);
        #[cfg(test)]
        PUT_BYTES.with(|c| c.set((c.get().0 + puts.len(), c.get().1 + puts.iter().map(|(p, s)| p.len() + s.len()).sum::<usize>())));
        let copies: Vec<Io> = puts.into_iter().map(|(params, state)| Io::Put { code: Code::Sealed, params, state }).collect();
        // (A COPY IS A NEW CONTRACT this node alone holds — a delegate's PUT freenet 0.2.146 hosts nowhere
        // (`door::page_carry`): listed for its pages to carry too, as every contract a node's write makes
        // (`write::carried`). Live k68-erase on a63345e, 12-21: the feed 84d07c19's step 8 named by A's history, its copy
        // 4535811c asked by B's node and C's and never found — fy w81 "in GOT 4535811c NOT FOUND", fz w43/w45
        // "4535811c(not there)" — C's merge waited on it to the probe's end.)
        carry_copies(h, &copies);
        io.extend(copies);
        // (A step's VERSIONED COPY goes WITH its step, never paced: a reader that finds the step names it — G2c sim
        // heads-down I-v at 10 seeds with it paced, 12-10.)
    }
    let mut w = wants(h);
    if w.is_empty() {
        return io;
    }
    let now = identity::upkeep_wakeups(h);
    let mut moved = false;
    // (A STANDING wait SATISFIED — the step it waits on held here (a push, another read) — or ENDED — not stood again
    // `STAND_GRACE` wake-ups, its round no longer ends on it: nothing asked again. Never one whose ask is out: its answer
    // would find no want. (Sim kick seed 13 at 200 seeds: the wake-up count steps 2 a pass, a grace of 1 dropped all ten
    // wants each pass before its GET went out — 44 GETs, B held A's tables behind at rest.))
    let before = w.len();
    let x_has = |h: &H, e: &Want| {
        let held = crate::door::held(h, &e.x);
        match e.elem {
            None => held.as_deref().and_then(|st| seq_of(&e.params, st)).is_some_and(|s| s >= e.seq),
            Some((k, el)) => sets::Kind::of_code(k).is_some_and(|kind| sets::holds(kind, &e.params, held.as_deref(), &el)),
        }
    };
    // (A copy GOT is read by `read` until X ITSELF holds its step — then it ends; a tail's lower one under a higher got.)
    let tops: Vec<([u8; 32], u64)> = w.iter().filter(|e| e.got && e.elem.is_none()).map(|e| (e.x, e.seq)).collect();
    w.retain(|e| !e.got || !(x_has(h, e) || e.elem.is_none() && tops.iter().any(|(x, s)| *x == e.x && *s > e.seq)));
    w.retain(|e| {
        let Some(at) = e.stood else { return true };
        if e.out.is_some() || e.got {
            return true;
        }
        !x_has(h, e) && now <= at + STAND_GRACE
    });
    if w.len() != before {
        moved = true;
        identity::upkeep_trace(h, &[format!("versioned: {} standing wait(s) held or ended — nothing asked again", before - w.len())]);
    }
    // (An ask out and unanswered `OUT_FOR` wake-ups — let go by the door, its round gone — is a miss: asked again, counted.)
    let mut said = Vec::new();
    let mut ended: Vec<[u8; 32]> = Vec::new();
    w.retain_mut(|e| {
        if e.out.is_some_and(|at| now >= at + OUT_FOR) {
            e.out = None;
            e.tries += 1;
            moved = true;
            if e.repair == GUESS {
                ended.push(e.x);
                return false;
            }
            if e.stood.is_some() {
                e.due = now + data::standing_again_wakeups(e.tries - 1, WAKE_MS);
                return true;
            }
            if e.tries >= data::VERSIONED_TRIES {
                said.push(format!("versioned: {} {}: its copy {} unanswered after {} asks — left to freenet's own heal", h8(&e.x), match e.elem { None => format!("seq {}", e.seq), Some((_, el)) => format!("element {}", h8(&el)) }, h8(&e.v), e.tries));
                let mut gone: Vec<([u8; 32], u64, u64)> = load(h.get_secret(GONE));
                gone.push((e.x, gone_key(e), now));
                if gone.len() > GONE_MAX {
                    gone.remove(0);
                }
                h.set_secret(GONE, &bincode::serialize(&gone).expect("a list encodes"));
                return false;
            }
        }
        true
    });
    for x in ended {
        io.extend(put_newest(h, &w, &x));
    }
    for e in w.iter_mut().filter(|e| !e.got && e.out.is_none() && now >= e.due) {
        e.out = Some(now);
        moved = true;
        #[cfg(test)]
        GETS.with(|c| c.set((c.get().0 + 1, c.get().1)));
        io.push(Io::Get { id: e.v, subscribe: false });
    }
    if moved {
        set_wants(h, &w);
    }
    if !said.is_empty() {
        identity::upkeep_trace(h, &said);
    }
    io
}

/// AN ANSWER: a versioned copy wanted (`id` V's) — got: X UPDATEd with it, the door's copy of X merged, X's rounds begun
/// again; not there: asked again on its backoff, or let go and said. `None`: not a copy this node wanted.
pub fn answered<H: Host>(h: &mut H, id: &[u8; 32], state: Option<&[u8]>) -> Option<Vec<Io>> {
    let mut w = wants(h);
    let i = w.iter().position(|e| e.v == *id)?;
    let mut e = w.remove(i);
    let x = e.x;
    let mut io = Vec::new();
    // (Taken only if it reads as X's state at the step named or past it — X's own check; anything else is a miss. A
    // SET's: a state of X holding the element named — its one-element state, merged by X's union.)
    let taken: Option<Vec<u8>> = match e.elem {
        None => state.filter(|st| seq_of(&e.params, st).is_some_and(|s| s >= e.seq)).map(|st| st.to_vec()),
        Some((k, el)) => state.and_then(|st| sets::take(sets::Kind::of_code(k)?, &e.params, st, &el)),
    };
    let what = |e: &Want| match e.elem {
        None => format!("seq {}", e.seq),
        Some((_, el)) => format!("element {}", h8(&el)),
    };
    match taken.as_deref() {
        Some(st) => {
            identity::upkeep_trace(h, &[format!("versioned: {} {} read from its copy {}", h8(&x), what(&e), h8(id))]);
            // (ONE READ PATH: the copy is a content-addressed read the door holds; X's rounds read it through `read`
            // while X is short of it — nothing merged into X's copy, no UPDATE of X sent.)
            let (stood, params) = (e.stood, e.params.clone());
            (e.got, e.out) = (true, None);
            w.push(e.clone());
            // (A STANDING wait on a TAIL follows its chain at once: the step after the one taken asked now — not at the
            // next round's evidence, a wake-up later. Live k90 #5 on e6660ae: A's catalog several steps ahead of B's
            // node, its pushes lost; one step read a wake-up, B's node reached the step listing A's public acts at
            // 14:20, past the probe's check — never placed by its own page in time. Not there: the chain's end, on the
            // short backoff while the wait stands.)
            if let (None, Some(stood)) = (e.elem, stood) {
                let next = seq_of(&params, st).unwrap_or(e.seq) + 1;
                if let (Some(addr), Some(sealed)) = (data::behind(&x, Some(next - 1), next), sealed_hash(h)) {
                    let v = crate::upkeep::id_of(&sealed, &addr);
                    w.retain(|o| !(o.x == x && o.elem.is_none() && !o.got));
                    w.push(Want { v, x, params, seq: next, tries: 0, due: 0, out: None, elem: None, stood: Some(stood), decides: false, got: false, repair: 0 });
                    crate::door::content_addressed(h, &[v]);
                }
            }
            // (A LOST STEP LOOKED FOR, found: the one after it asked now, the newest put once there is no more — `repair`.
            // One its writer named is its newest: put now.)
            if e.repair == GUESS {
                let next = seq_of(&e.params, st).unwrap_or(e.seq) + 1;
                if let (Some(addr), Some(sealed)) = (data::behind(&x, Some(next - 1), next), sealed_hash(h)) {
                    let v = crate::upkeep::id_of(&sealed, &addr);
                    w.push(Want { v, x, params: e.params.clone(), seq: next, tries: 0, due: 0, out: None, elem: None, stood: None, decides: false, got: false, repair: GUESS });
                    crate::door::content_addressed(h, &[v]);
                }
            } else if e.repair == NAMED {
                io.extend(put_newest(h, &w, &x));
            }
            // (Kept before X's rounds begin — a round begun now reads the copy through `read`.)
            set_wants(h, &w);
            io.extend(crate::upkeep::notified_by(h, &x));
            io.extend(crate::account_round::notified(h, &x));
            // (A DECISION's copy: the rounds it marked begin NOW, in this run — `upkeep::pass_now` — never at the next
            // wake-up's pass.)
            if e.decides {
                io.extend(crate::upkeep::pass_now(h));
            }
            return Some(io);
        }
        None => {
            #[cfg(test)]
            GETS.with(|c| c.set((c.get().0, c.get().1 + 1)));
            e.tries += 1;
            if e.repair == GUESS {
                // (The chain's end, or nothing lost: nothing asked again.)
                io.extend(put_newest(h, &w, &x));
            } else if e.stood.is_some() {
                // (A STANDING wait's: asked again on the short backoff while it stands — never let go.)
                e.due = identity::upkeep_wakeups(h) + data::standing_again_wakeups(e.tries - 1, WAKE_MS);
                e.out = None;
                w.push(e);
            } else if e.tries >= data::VERSIONED_TRIES {
                identity::upkeep_trace(h, &[format!("versioned: {} {}: its copy {} not there after {} asks — left to freenet's own heal", h8(&x), what(&e), h8(id), e.tries)]);
                let mut gone: Vec<([u8; 32], u64, u64)> = load(h.get_secret(GONE));
                let g_seq = gone_key(&e);
                gone.retain(|(g, s, _)| !(*g == x && *s == g_seq));
                gone.push((x, g_seq, identity::upkeep_wakeups(h)));
                if gone.len() > GONE_MAX {
                    gone.remove(0);
                }
                h.set_secret(GONE, &bincode::serialize(&gone).expect("a list encodes"));
            } else {
                e.due = identity::upkeep_wakeups(h) + (1u64 << (e.tries - 1));
                e.out = None;
                w.push(e);
            }
        }
    }
    set_wants(h, &w);
    Some(io)
}

/// Copies wanted and not got yet (a test's, a status line's).
pub fn wanted<H: Host>(h: &H) -> usize {
    wants(h).iter().filter(|e| !e.got).count()
}

#[cfg(test)]
mod tests {
    //! VERSIONED COPIES, the node's half (FOUNDATION §2): each write site puts its copy; the read rule reads one only
    //! when a record names a step past what is held; a round with that evidence reads X through `read`.
    //! Each with its negative control (`NO_VERSIONED`: c32cb9e's node).
    use super::*;
    /// A copy's answer as the pump gives it: stored by the door (a content-addressed read), then to `answered`.
    fn answer<H: Host>(h: &mut H, id: &[u8; 32], st: Option<&[u8]>) -> Option<Vec<Io>> {
        crate::door::got(h, id, st);
        answered(h, id, st)
    }
    /// What a round with evidence reads of X (`read`): X as the door holds it, or the copy its evidence named.
    fn read_x<H: Host>(h: &mut H, x: &[u8; 32]) -> Option<Vec<u8>> {
        let held = crate::door::held(h, x);
        read(h, x, held)
    }
    use crate::follow_tests::{Feed, SPACE};
    use crate::testnet::{Net, SEALED, TAIL};
    use ed25519_dalek::SigningKey;

    fn host() -> crate::testhost::Map {
        let mut h = crate::testhost::Map::default();
        for (k, v) in [(identity::UPKEEP_TAIL, TAIL), (identity::UPKEEP_BAG, crate::testnet::BAG), (identity::UPKEEP_SEALED, SEALED), (identity::UPKEEP_PIECE, crate::testnet::PIECE)] {
            h.set_secret(k, v);
        }
        h.set_secret(identity::UPKEEP_BLOCK, &contract_keys::code_hash(crate::testnet::BLOCK));
        h.set_secret(identity::UPKEEP_DEVICES, &contract_keys::code_hash(crate::testnet::DEVICES));
        h.set_secret(identity::UPKEEP_IDLOG, &contract_keys::code_hash(crate::testnet::IDLOG));
        h
    }
    fn feed(steps: usize) -> Feed {
        let name = crate::table::table_name(&SPACE, "pub-keyops");
        let mut f = Feed::new(&SigningKey::from_bytes(&[0x42; 32]), &name, &name, &[]);
        f.o.public = true;
        for i in 0..steps {
            f.put(&format!("k{i}"), "v");
        }
        f
    }

    /// A WRITE SITE (`write::signed_with` → `wrote`): its copy goes out with the run (`asks`), at V(X, seq), whole.
    /// NEGATIVE CONTROL (`NO_VERSIONED`): nothing.
    #[test]
    fn a_step_signed_here_puts_its_copy_at_its_version() {
        let mut h = host();
        let f = feed(3);
        wrote(&mut h, &f.o);
        let io = asks(&mut h);
        let addr = data::versioned_address(&f.o.id_bytes(), &data::tail_version(3));
        assert!(matches!(&io[..], [Io::Put { code: Code::Sealed, params, state }] if params[..] == addr[..] && *state == f.o.state()), "{io:?}");
        assert!(asks(&mut h).is_empty(), "sent once");
        NO_VERSIONED.with(|x| x.set(true));
        let mut h2 = host();
        wrote(&mut h2, &f.o);
        let none = asks(&mut h2);
        NO_VERSIONED.with(|x| x.set(false));
        assert!(none.is_empty(), "negative control: c32cb9e's node puts no copy");
    }

    /// A SET's COPIES (G2c 3c/3d.7): a writer listing itself (`wrote_writers`) puts its copy V(bag, writer). A reader
    /// whose bag lacks that writer reads the copy (`want_element`) and reads the bag through `read` with it; a copy holding
    /// another writer — a miss. CONTROLS: held already — nothing asked. NEGATIVE CONTROL (`NO_VERSIONED`, 85a5de0's node:
    /// no set copy) — nothing put, nothing read.
    #[test]
    fn a_writers_bag_lacking_a_writer_reads_its_copy() {
        use craftworks_account::versioned::Kind;
        let space = SPACE;
        let address = crate::table::sealed_bag_address(&space, "writers");
        let params = [&address[..], &space[..]].concat();
        let bag = crate::testnet::id(crate::testnet::BAG, &address);
        let item = |w: &[u8; 32], n: u8| {
            let sealed = crate::table::seal_open_item(&space, &serde_json::json!({ "w": identity::hex(w) }), [n; 12]);
            craftworks_bag_contract::encode(&address, &[craftworks_account::bags::grind(&address, &sealed)])
        };
        let (me, other) = ([0xA1u8; 32], [0xB2u8; 32]);
        let mine = item(&me, 1);
        // THE WRITE SITE: its copy goes out with the run, at V(bag, me), its one-element state.
        let mut h = host();
        wrote_writers(&mut h, &space, &address, &mine);
        let io = asks(&mut h);
        let v_me = crate::testnet::id(SEALED, &data::versioned_address(&bag, &data::element_version(&me)));
        assert!(matches!(&io[..], [Io::Put { code: Code::Sealed, params: p, state }] if crate::testnet::id(SEALED, p) == v_me && *state == mine), "{io:?}");
        let theirs = item(&other, 2);
        // THE READ RULE: a reader holding the bag without `other` reads V(bag, other).
        let mut net = Net::default();
        net.put_set_copies(&bag, Kind::Writers, &params, &theirs);
        let mut r = host();
        assert!(!want_element(&mut r, &bag, Kind::Writers, &params, true, &other, "test"), "control: held — nothing asked");
        assert!(want_element(&mut r, &bag, Kind::Writers, &params, false, &other, "test"));
        let io = asks(&mut r);
        let v = crate::testnet::id(SEALED, &data::versioned_address(&bag, &data::element_version(&other)));
        assert_eq!(io, vec![Io::Get { id: v, subscribe: false }]);
        assert!(!sets::holds(Kind::Writers, &params, read_x(&mut r, &bag).as_deref(), &other), "control: before its copy, the reader lacks it");
        answer(&mut r, &v, net.st.get(&v).map(|x| x.as_slice())).expect("its answer");
        assert!(sets::holds(Kind::Writers, &params, read_x(&mut r, &bag).as_deref(), &other), "a reader of the bag reads it with its copy");
        // (A copy holding another writer — a miss, asked again.)
        assert!(want_element(&mut r, &bag, Kind::Writers, &params, false, &[0xC3; 32], "test"));
        let Io::Get { id: vc, .. } = asks(&mut r)[0] else { panic!() };
        assert_eq!(answered(&mut r, &vc, Some(&theirs)), Some(Vec::new()), "another writer's item is no copy of this one");
        // NEGATIVE CONTROL: 85a5de0's node — nothing put, nothing read.
        NO_VERSIONED.with(|f| f.set(true));
        let mut h2 = host();
        wrote_writers(&mut h2, &space, &address, &mine);
        let put = asks(&mut h2);
        let asked = want_element(&mut h2, &bag, Kind::Writers, &params, false, &other, "test");
        NO_VERSIONED.with(|f| f.set(false));
        assert!(put.is_empty() && !asked, "negative control: no set copy on 85a5de0");
    }

    /// A WAITING OPERATION GUESSES NO STEP (12-23, k68 in chain 108 on 680e8fb, fz: 12 guessed copies NOT FOUND, asked
    /// again on their backoff, C's wake-up cap spent on them): an operation waiting with a followed card held at 3 — `next`
    /// asks no copy; the step arrives by the card's notification and is read. NEGATIVE CONTROL (`GUESS_NEXT`, the rule
    /// before): V(card, 4) asked.
    #[test]
    fn a_waiting_operation_asks_no_guessed_step_and_reads_it_on_arrival() {
        let run = |guess: bool| {
            let mut h = host();
            let f4 = feed(4);
            let x = f4.o.id_bytes();
            let v4 = crate::testnet::id(SEALED, &data::versioned_address(&x, &data::tail_version(4)));
            // (The card followed here, held at 3.)
            crate::door::issue(&mut h, vec![Io::Get { id: x, subscribe: true }]);
            assert!(crate::door::got(&mut h, &x, Some(&feed(3).o.state())));
            let codes = crate::table::Codes { tail: TAIL, tail_hash: contract_keys::code_hash(TAIL), bag_hash: contract_keys::code_hash(crate::testnet::BAG), sealed_hash: contract_keys::code_hash(SEALED), block_hash: contract_keys::code_hash(crate::testnet::BLOCK), idlog_hash: contract_keys::code_hash(crate::testnet::IDLOG), devices_hash: contract_keys::code_hash(crate::testnet::DEVICES) };
            let (mut r, _) = crate::table::Reading::new(&codes, SPACE, Default::default(), vec![], &[]);
            r.cards_read = vec![(x, f4.o.params.clone(), 3)];
            GUESS_NEXT.with(|f| f.set(guess));
            let mut gets = 0;
            for _ in 0..4 {
                next(&mut h, &[7; 32], &SPACE, &r, TAIL, "test", false);
                gets += asks(&mut h).iter().filter(|io| matches!(io, Io::Get { id, .. } if *id == v4)).count();
            }
            GUESS_NEXT.with(|f| f.set(false));
            // (The step arrives: the followed card's notification.)
            crate::door::notified(&mut h, &x, &f4.o.state());
            let read = read_x(&mut h, &x).and_then(|s| seq_of(&f4.o.params, &s));
            (gets, read)
        };
        let (gets, read) = run(false);
        assert_eq!((gets, read), (0, Some(4)), "no guessed copy asked; the step read when it arrives");
        let (gets, _) = run(true);
        assert!(gets > 0, "negative control: the next step's copy guessed and asked");
    }

    /// A STANDING WAIT (G2c 3c/3d.7, live k90 r5 #2 on 8476bff — `data::standing_again_ms`): X held at 3, a round ending
    /// on its next step (not placed, not listed) — V(X, 4) asked each wake-up the wait stands, NEVER let go; the writer
    /// makes step 4 at wake-up 8 (after the old rule's four asks): read at wake-up 8, nothing asked after. The wait ended
    /// (not stood again): nothing asked. CONTROL: nothing standing — no ask. NEGATIVE CONTROL (the one-ask rule, `want`:
    /// 8476bff's): four asks, let go at wake-up 7 for `GONE_FOR` — step 4 not read by wake-up 14.
    #[test]
    fn a_standing_wait_asks_its_next_step_while_it_stands_and_stops_when_read_or_ended() {
        let f4 = feed(4);
        let x = f4.o.id_bytes();
        let v4 = crate::testnet::id(SEALED, &data::versioned_address(&x, &data::tail_version(4)));
        let at = |h: &mut crate::testhost::Map, n: u64| h.set_secret(identity::UPKEEP_WAKEUPS, &n.to_le_bytes());
        // Passes 0..16 + STAND_GRACE as the node runs them — the chain's next want, asked once step 4 is read, ended by
        // its grace before the last (the wake-up count stepping `step` a pass): the network's answers to the last pass's
        // GETs, then the pump (`asks`), then the round — which stands again until pass `ends` (its wants go out
        // at the NEXT pass's pump). The copy made at pass 14 (past the old rule's four asks); `pushed`: step 4 reaches this node by its push at that pass.
        // → (the passes a GET went out at, the pass step 4 was read at, wants left).
        let run = |standing: bool, ends: u64, step: u64, pushed: Option<u64>| {
            let mut h = host();
            // (X held here at 3, followed — the door's copy.)
            crate::door::issue(&mut h, vec![Io::Get { id: x, subscribe: true }]);
            assert!(crate::door::got(&mut h, &x, Some(&feed(3).o.state())));
            let (mut asked, mut read, mut out) = (Vec::new(), None, Vec::new());
            for k in 0..16 + STAND_GRACE {
                at(&mut h, k * step);
                if pushed == Some(k) {
                    crate::door::notified(&mut h, &x, &f4.o.state());
                    read = Some(k);
                }
                for id in std::mem::take(&mut out) {
                    let st = (id == v4 && k >= 14).then(|| f4.o.state());
                    answer(&mut h, &id, st.as_deref()).expect("its answer");
                    if read.is_none() && read_x(&mut h, &x).is_some_and(|s| seq_of(&f4.o.params, &s) == Some(4)) {
                        read = Some(k);
                    }
                }
                for io in asks(&mut h) {
                    let Io::Get { id, .. } = io else { continue };
                    if id == v4 {
                        asked.push(k);
                    }
                    out.push(id);
                }
                if read.is_none() && k < ends {
                    want_in(&mut h, &x, &f4.o.params, Some(3), 4, "test", standing);
                }
            }
            (asked, read, wanted(&h))
        };
        // (Whatever the wake-up count steps a pass — sim kick seed 13 at 200 seeds: 2, and a grace of 1 dropped every
        // standing want before its GET went out: none ever read.)
        for step in [1, 2] {
            let (asked, read, left) = run(true, u64::MAX, step, None);
            assert_eq!(read, Some(14), "step {step}: the step made at pass 14 read at the answer to the ask out then: {asked:?}");
            assert_eq!(asked, vec![1, 3, 5, 7, 9, 11, 13], "step {step}: asked while it stood, on the short backoff — never let go");
            assert_eq!(left, 0, "read: nothing wanted after");
        }
        // THE WAIT ENDED after pass 2 (its round no longer ends on it): nothing asked past its grace.
        let (asked, read, left) = run(true, 3, 1, None);
        assert_eq!((read, left), (None, 0), "{asked:?}");
        assert!(!asked.is_empty() && asked.iter().all(|&k| k <= 3 + STAND_GRACE), "nothing asked once the wait ended and its grace ran: {asked:?}");
        // SATISFIED by a push at pass 5: nothing asked from then.
        let (asked, _, left) = run(true, u64::MAX, 1, Some(5));
        assert!(!asked.is_empty() && asked.iter().all(|&k| k < 5) && left == 0, "held — nothing asked again: {asked:?}, {left} left");
        // CONTROL: nothing standing — nothing asked.
        let mut h = host();
        for n in 0..5 {
            at(&mut h, n);
            assert!(asks(&mut h).is_empty(), "no wait, no ask");
        }
        // NEGATIVE CONTROL: the one-ask rule (8476bff) — four asks, let go: the step made at pass 14 never read here.
        let (asked, read, _) = run(false, u64::MAX, 1, None);
        assert_eq!(asked.iter().filter(|&&k| k < 20).count(), data::VERSIONED_TRIES as usize, "the old rule's four asks by pass 19 (then let go for `GONE_FOR`): {asked:?}");
        assert_eq!(read, None, "negative control: let go, the step made at pass 14 not read by the last pass: {asked:?}");
    }

    /// AN INBOX ITEM A HELD RECORD NAMES IS READ WHILE THE NAME STANDS (G2c 3c/3d.8, sim self-enter seed 522): the inbox
    /// held without the item, its copy V(inbox, item) made only at pass 14 (the name reached here first) — asked on the
    /// short backoff and read at 14. CONTROL: nothing named — no ask. NEGATIVE CONTROL (`NAMED_LET_GO`, d72a7cb's rule):
    /// four asks, let go — the copy made at 14 never read.
    #[test]
    fn an_inbox_item_a_record_names_is_read_while_the_name_stands() {
        let address = [7u8; 32];
        let item = craftworks_account::bags::grind(&address, b"a history ask");
        let full = craftworks_bag_contract::encode(&address, &[item]);
        let (el, one) = sets::puts(sets::Kind::Bag, &address, &full).into_iter().next().expect("one element");
        let x = [9u8; 32];
        let v = crate::testnet::id(SEALED, &data::versioned_address(&x, &data::element_version(&el)));
        let at = |h: &mut crate::testhost::Map, n: u64| h.set_secret(identity::UPKEEP_WAKEUPS, &n.to_le_bytes());
        let run = |named: bool, let_go: bool| {
            NAMED_LET_GO.with(|f| f.set(let_go));
            let mut h = host();
            crate::door::issue(&mut h, vec![Io::Get { id: x, subscribe: true }]);
            assert!(crate::door::got(&mut h, &x, Some(&craftworks_bag_contract::encode(&address, &[]))));
            let (mut asked, mut read, mut out) = (Vec::new(), None, Vec::new());
            for k in 0..20u64 {
                at(&mut h, k);
                for id in std::mem::take(&mut out) {
                    let st = (id == v && k >= 14).then(|| one.clone());
                    if answered(&mut h, &id, st.as_deref()).is_some() && st.is_some() && read.is_none() {
                        read = Some(k);
                    }
                }
                for io in asks(&mut h) {
                    let Io::Get { id, .. } = io else { continue };
                    if id == v {
                        asked.push(k);
                    }
                    out.push(id);
                }
                // (The picture each pass: the name held, the inbox lacking the item — as `picture::space` judges it.)
                let has = sets::holds(sets::Kind::Bag, &address, crate::door::held(&h, &x).as_deref(), &el);
                if named && read.is_none() {
                    want_element_standing(&mut h, &x, sets::Kind::Bag, &address, has, &el, "test");
                }
            }
            NAMED_LET_GO.with(|f| f.set(false));
            (asked, read)
        };
        let (asked, read) = run(true, false);
        assert_eq!(read, Some(14), "the item copied at pass 14 read then: {asked:?}");
        assert!(asked.len() > data::VERSIONED_TRIES as usize, "asked past the old four, never let go: {asked:?}");
        // CONTROL: nothing named, nothing asked.
        assert_eq!(run(false, false), (vec![], None));
        // NEGATIVE CONTROL: the old rule — four asks, let go, the copy made at 14 never read.
        let (asked, read) = run(true, true);
        assert_eq!((asked.len(), read), (data::VERSIONED_TRIES as usize, None), "negative control: {asked:?}");
    }

    /// A STANDING WAIT FOLLOWS ITS CHAIN (live k90 #5 on e6660ae): X held at 3, the network three steps ahead (4, 5, 6 made,
    /// pushes lost) — each step taken asks the next at once: 4, 5 and 6 read on consecutive pumps of ONE pass, 7 asked
    /// (not there: the chain's end). CONTROL (a non-standing want, the read rule's): 4 read, nothing chained.
    #[test]
    fn a_standing_wait_on_a_tail_reads_its_chain_at_once() {
        let feeds: Vec<Feed> = (4..=6).map(feed).collect();
        let x = feeds[0].o.id_bytes();
        let v = |s: u64| crate::testnet::id(SEALED, &data::versioned_address(&x, &data::tail_version(s)));
        let run = |standing: bool| {
            let mut h = host();
            crate::door::issue(&mut h, vec![Io::Get { id: x, subscribe: true }]);
            assert!(crate::door::got(&mut h, &x, Some(&feed(3).o.state())));
            want_in(&mut h, &x, &feeds[0].o.params, Some(3), 4, "test", standing);
            let (mut read, mut asked) = (Vec::new(), Vec::new());
            // (ONE pass: pumped until nothing more goes out.)
            for _ in 0..8 {
                let gets: Vec<[u8; 32]> = asks(&mut h).into_iter().filter_map(|io| if let Io::Get { id, .. } = io { Some(id) } else { None }).collect();
                if gets.is_empty() {
                    break;
                }
                for id in gets {
                    let s = (4..=7).find(|s| v(*s) == id).expect("a copy of X");
                    asked.push(s);
                    let st = feeds.iter().find(|f| f.o.seq() == s).map(|f| f.o.state());
                    answer(&mut h, &id, st.as_deref());
                    if read_x(&mut h, &x).is_some_and(|r| seq_of(&feeds[0].o.params, &r) == Some(s)) {
                        read.push(s);
                    }
                }
            }
            (read, asked)
        };
        assert_eq!(run(true), (vec![4, 5, 6], vec![4, 5, 6, 7]), "the chain read in one pass, its end asked");
        assert_eq!(run(false), (vec![4], vec![4]), "control: the read rule's want reads the step named, nothing chained");
    }

    /// THE READ RULE: held at 2, a record naming 5 — V(X, 5) asked; got — a reader of X reads it (`over`); a forged copy is a miss,
    /// asked again on its backoff. CONTROLS: held at 5 — nothing asked; NEGATIVE CONTROL — nothing asked.
    #[test]
    fn a_reader_behind_a_named_step_reads_its_copy_and_updates_its_node() {
        let mut net = Net::default();
        let f5 = feed(5);
        net.seed_tail(&f5.o);
        let x = f5.o.id_bytes();
        let mut h = host();
        assert!(!want(&mut h, &x, &f5.o.params, Some(5), 5, "test"), "control: held at the step named — nothing");
        assert!(want(&mut h, &x, &f5.o.params, Some(2), 5, "test"));
        let io = asks(&mut h);
        let v = crate::testnet::id(SEALED, &data::versioned_address(&x, &data::tail_version(5)));
        assert_eq!(io, vec![Io::Get { id: v, subscribe: false }]);
        let st = net.st.get(&v).cloned();
        assert!(st.is_some(), "the writer's copy is on the network");
        assert_eq!(read_x(&mut h, &x), None, "control: before its copy, nothing read");
        let out = answer(&mut h, &v, st.as_deref()).expect("its answer");
        assert_eq!(read_x(&mut h, &x), Some(f5.o.state()), "a reader of X reads its copy");
        assert!(!out.iter().any(|o| matches!(o, Io::Update { .. })), "ONE WRITE PATH: no UPDATE of X sent with a copy: {out:?}");
        assert_eq!(wanted(&h), 0);
        // (A forged copy: bytes that are no state of X — a miss, asked again.)
        assert!(want(&mut h, &x, &f5.o.params, Some(2), 6, "test"));
        let io = asks(&mut h);
        let Io::Get { id: v6, .. } = io[0] else { panic!("{io:?}") };
        assert_eq!(answered(&mut h, &v6, Some(b"not a state of X at all, padded past the minimum size of a copy")), Some(Vec::new()), "a forged copy is a miss");
        assert_eq!(wanted(&h), 1, "asked again on its backoff");
        NO_VERSIONED.with(|f| f.set(true));
        let mut h2 = host();
        let asked = want(&mut h2, &x, &f5.o.params, Some(2), 5, "test");
        NO_VERSIONED.with(|f| f.set(false));
        assert!(!asked, "negative control: c32cb9e's node reads no copy");
    }
}

