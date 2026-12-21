//! VERSIONED COPIES, THE NODE's HALF (FOUNDATION §2 "VERSIONED COPIES", G2c 3c/3d.6; the rule and the address are
//! `data`'s, the page's too — `data::versioned_address`, `data::behind`, `data::Open::versioned`).
//!
//! - EVERY TAIL STEP THIS NODE SIGNS (`write::signed_with`, the one place a node's tail write is made) also PUTS its new
//!   whole state as `V(X, seq)` — a Sealed contract (immutable, first state stays) — sent with the step, in the same run.
//!   And the state it wrote is KEPT as its OWN COPY (`own`): an answer below it — the page's stale word, a GET its node
//!   answers from an old copy, NOT THERE for a contract this node made — is merged with it by X's own rank, never taken
//!   for less than this node wrote (live k94-keys-late, r3 on e6ff36a: a fresh account's node PUT its channel with its
//!   first 4 rows, then read it "not there" for 7 minutes — the space's create refused).
//! - A READER BEHIND (`want`): a round holding X at `held` with EVIDENCE of `named` — a record it holds naming that step
//!   (`picture`: a state read before, its own identity's signed seq, a version in another feed naming the step it
//!   replaced) — asks V(X, named): never held here, so the network answers (with a page open the door hands it to the
//!   page, which reads it plainly, as every first read). The copy got: an UPDATE of X with it (its node merges it and
//!   tells X's subscribers — its page too) and the door's copy of X merged, X's rounds begun again. Not there: asked
//!   again on a backoff (1, 2, 4 wake-ups), `data::VERSIONED_TRIES` times, then said and let go — freenet's own heal
//!   (its summary heartbeat) is then what is left.

use crate::upkeep::{Code, Io};
use craftworks_account::versioned as sets;
use craftworks_data as data;
use craftworks_identity::{self as identity, Host};
use serde::{Deserialize, Serialize};

const WANTS: &[u8] = b"versioned/wants";
const PUTS: &[u8] = b"versioned/puts";
const OWN: &[u8] = b"versioned/own/";
const OWN_IDS: &[u8] = b"versioned/own-ids";
/// This node's OWN ELEMENTS of sets (`wrote_element`): `(X, kind, params, one-element state, answered taken)`.
const OWN_ELEMS: &[u8] = b"versioned/own-elems";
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
/// At most this many OWN COPIES kept (the oldest let go: its identity's signed seq is still evidence — `want`).
pub const OWN_MAX: usize = 64;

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
}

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

/// A TAIL STEP THIS NODE SIGNED (`o` committed): its versioned copy queued to go out with the step (the run's pump), and
/// its state kept as this node's OWN COPY.
pub fn wrote<H: Host>(h: &mut H, o: &data::Open) {
    if off() {
        return;
    }
    let id = o.id_bytes();
    if !env_off("SIM_V_NO_OWN") {
        keep_own(h, &id, &o.params, &o.state());
    }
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

fn keep_own<H: Host>(h: &mut H, id: &[u8; 32], params: &[u8], state: &[u8]) {
    let mut ids: Vec<[u8; 32]> = load(h.get_secret(OWN_IDS));
    ids.retain(|x| x != id);
    ids.push(*id);
    while ids.len() > OWN_MAX {
        let old = ids.remove(0);
        h.set_secret(&[OWN, &old[..]].concat(), &[]);
    }
    h.set_secret(OWN_IDS, &bincode::serialize(&ids).expect("a list encodes"));
    h.set_secret(&[OWN, &id[..]].concat(), &bincode::serialize(&(params.to_vec(), state.to_vec(), false)).expect("a record encodes"));
}

/// THIS NODE's WRITE of `id` ANSWERED (`node::put`, `node::updated`): taken (`ok`) — its own copy stands from now on;
/// refused — let go (a step that never landed is never read back as if it had: built on, every later step of it would
/// be refused — sim long-feed seed 9, A's key change refused for good on its own copy of a step the network never took).
pub fn answered_write<H: Host>(h: &mut H, id: &[u8; 32], ok: bool) {
    // (A set's own elements of `id`: taken — they stand; refused — let go.)
    let mut own: Vec<([u8; 32], u8, Vec<u8>, Vec<u8>, bool)> = load(h.get_secret(OWN_ELEMS));
    if own.iter().any(|(x, ..)| x == id) {
        if ok {
            own.iter_mut().filter(|(x, ..)| x == id).for_each(|o| o.4 = true);
        } else {
            own.retain(|(x, ..)| x != id);
        }
        h.set_secret(OWN_ELEMS, &bincode::serialize(&own).expect("a list encodes"));
    }
    let key = [OWN, &id[..]].concat();
    let Some((params, state, _)) = h.get_secret(&key).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize::<(Vec<u8>, Vec<u8>, bool)>(&b).ok()) else { return };
    if ok {
        h.set_secret(&key, &bincode::serialize(&(params, state, true)).expect("a record encodes"));
    } else {
        h.set_secret(&key, &[]);
    }
}

/// The seq of a tail state under `params` (none: not a tail state, or empty).
pub fn seq_of(params: &[u8], state: &[u8]) -> Option<u64> {
    data::tail_state_seq(params, state)
}

/// AN ANSWER FOR `id` AGAINST THIS NODE's OWN COPY of it (none kept, or its write not answered taken: as it is): never
/// less than what this node wrote — an answer below its step (or NOT THERE) reads as its write; one at its step or past
/// it stands as answered.
pub fn own_over<H: Host>(h: &H, id: &[u8; 32], state: Option<&[u8]>) -> Option<Vec<u8>> {
    if off() {
        return state.map(|s| s.to_vec());
    }
    // (A SET this node wrote an element of, answered taken: an answer lacking it — or NOT THERE — merged with it, by X's
    // union.)
    let own: Vec<([u8; 32], u8, Vec<u8>, Vec<u8>, bool)> = load(h.get_secret(OWN_ELEMS));
    if own.iter().any(|(x, .., ok)| x == id && *ok) {
        let mut st = state.map(|s| s.to_vec());
        for (_, k, params, one, _) in own.iter().filter(|(x, .., ok)| x == id && *ok) {
            let Some(kind) = sets::Kind::of_code(*k) else { continue };
            if let Some(m) = sets::merge(kind, params, st.as_deref(), one) {
                st = Some(m);
            }
        }
        return st;
    }
    // (Only a write ANSWERED taken — `answered_write`: one still out, or refused, is not what this node holds.)
    let Some((params, own, true)) = h.get_secret(&[OWN, &id[..]].concat()).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize::<(Vec<u8>, Vec<u8>, bool)>(&b).ok()) else {
        return state.map(|s| s.to_vec());
    };
    // (BELOW its step only: an answer at its seq or past it stands as answered — another writer's step at that seq, the
    // network's, is never displaced by this node's.)
    let held = state.and_then(|s| seq_of(&params, s));
    let mine = seq_of(&params, &own);
    match (held, mine) {
        (Some(a), Some(m)) if a >= m => state.map(|s| s.to_vec()),
        (_, Some(_)) => Some(own),
        _ => state.map(|s| s.to_vec()),
    }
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
    w.retain(|e| !(e.x == *x && e.elem.is_none()));
    w.push(Want { v, x: *x, params: params.to_vec(), seq: named, tries: 0, due: 0, out: None, elem: None, stood: standing.then_some(now), decides: false });
    set_wants(h, &w);
    crate::door::content_addressed(h, &[v]);
    identity::upkeep_trace(h, &[format!("versioned: {} held at {} — {why} names seq {named}: its copy {} asked", h8(x), held.map_or("none".into(), |s| s.to_string()), h8(&v))]);
    true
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
    let e = Want { v, x: *x, params: params.to_vec(), seq: 0, tries: 0, due: 0, out: None, elem: Some((kind.code(), *element)), stood: standing.then_some(now), decides };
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
/// itself by): each element's copy queued to go out with the write, and its one-element state kept as this node's OWN
/// ELEMENT — an answer of X lacking it, once this write is answered taken, reads with it (`own_over`: never less than this
/// node wrote — sim enter seed 36: C's own listing pushed to C's node and lost, C's round never read its own feeds).
pub fn wrote_element<H: Host>(h: &mut H, x: &[u8; 32], kind: sets::Kind, params: &[u8], state: &[u8]) {
    if off() {
        return;
    }
    let mut puts: Vec<(Vec<u8>, Vec<u8>)> = load(h.get_secret(PUTS));
    for (el, one) in sets::puts(kind, params, state) {
        if !env_off("SIM_V_NO_OWN") {
            let mut own: Vec<([u8; 32], u8, Vec<u8>, Vec<u8>, bool)> = load(h.get_secret(OWN_ELEMS));
            if !own.iter().any(|(ox, _, _, o, _)| ox == x && *o == one) {
                own.push((*x, kind.code(), params.to_vec(), one.clone(), false));
                while own.len() > OWN_MAX {
                    own.remove(0);
                }
                h.set_secret(OWN_ELEMS, &bincode::serialize(&own).expect("a list encodes"));
            }
        }
        if data::versioned_fits(&one) && !env_off("SIM_V_NO_PUTS") {
            puts.push((data::versioned_address(x, &data::element_version(&el)).to_vec(), one));
        }
    }
    h.set_secret(PUTS, &bincode::serialize(&puts).expect("a list encodes"));
}

/// EVIDENCE WITH NO VERSION NAMED (an operation waiting on a predecessor no feed read here holds; this account not
/// placed by what it read): every tail the read holds, its NEXT step read from its copy — `V(X, held + 1)`: a copy not
/// there is a feed with no later step (let go after its asks, never asked again for that state).
/// A STANDING CONDITION (it holds until a step is read): the space's round marked for the next pass, so it is judged
/// again — and its copies asked again once their let-go has run out (`GONE_FOR`): a step made after the last ask is
/// read then. (Sim enter seed 9: C judged not listed at w32, A's act listing it written and its push lost at w52 — C's
/// round never ran again, nothing changed for it.)
/// `standing`: the round ENDS on it (not placed, not listed) — marked; an operation waiting mid-round is not (its round
/// may still write: run again while its write is out, it would decide on its feed without that write).
pub fn next<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], reading: &crate::table::Reading, tail: &[u8], why: &str, standing: bool) {
    if off() {
        return;
    }
    // (Only the feeds a waiting operation, a placement or a listing is WRITTEN in — key operations, acts, and the catalogs
    // listing them (`Reading::seqs_judged`): any other table's next step names none; asked, a copy no one made is a miss —
    // G2c 3c/3d.7, live k90 on 85a5de0.)
    // (A STANDING wait — the round ends on it — asks its copies while it stands, on the short backoff, never let go:
    // `data::standing_again_ms`; G2c 3c/3d.7, live k90 r5 #2 — the step waited on made just after the one ask.)
    for (id, seq) in reading.seqs_judged(tail) {
        if let Some(params) = reading.params_of(tail, &id) {
            want_in(h, &id, &params, Some(seq), seq + 1, why, standing);
        }
    }
    // (…and the CARDS read: a card's step names a member, and what its account put in an inbox — G2c 3c/3d.7, sim
    // deep-card seed 6: B "not in the tree yet" holding C's card one step behind, its push lost.)
    for (id, params, seq) in reading.cards_read.clone() {
        want_in(h, &id, &params, Some(seq), seq + 1, why, standing);
    }
    // (…and THE WRITERS BAG BEHIND — a SET's copy, G2c 3c/3d.7: a member device the bag as read here does not list, so
    // none of its feeds was asked — what is waited on may be in them. Its listing read from its copy V(bag, device).
    // Sim join seed 9 on 85a5de0: the bag's push naming B lost to C, C judged on A's feeds alone for good.)
    writers_lacked_in(h, reading, why, standing);
    if standing {
        crate::upkeep::stand(h, member, space);
    }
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
    w.retain(|e| {
        let Some(at) = e.stood else { return true };
        if e.out.is_some() {
            return true;
        }
        let held = crate::door::held(h, &e.x);
        let has = match e.elem {
            None => held.as_deref().and_then(|st| seq_of(&e.params, st)).is_some_and(|s| s >= e.seq),
            Some((k, el)) => sets::Kind::of_code(k).is_some_and(|kind| sets::holds(kind, &e.params, held.as_deref(), &el)),
        };
        !has && now <= at + STAND_GRACE
    });
    if w.len() != before {
        moved = true;
        identity::upkeep_trace(h, &[format!("versioned: {} standing wait(s) held or ended — nothing asked again", before - w.len())]);
    }
    // (An ask out and unanswered `OUT_FOR` wake-ups — let go by the door, its round gone — is a miss: asked again, counted.)
    let mut said = Vec::new();
    w.retain_mut(|e| {
        if e.out.is_some_and(|at| now >= at + OUT_FOR) {
            e.out = None;
            e.tries += 1;
            moved = true;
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
    for e in w.iter_mut().filter(|e| e.out.is_none() && now >= e.due) {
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
            identity::upkeep_trace(h, &[format!("versioned: {} {} read from its copy {} — its node's copy updated", h8(&x), what(&e), h8(id))]);
            match e.elem {
                None => crate::door::merge_copy(h, &x, &e.params, st),
                Some((k, _)) => crate::door::merge_set_copy(h, &x, sets::Kind::of_code(k).expect("a kind asked"), &e.params, st),
            }
            io.push(Io::Update { id: x, delta: st.to_vec() });
            io.extend(crate::upkeep::notified_by(h, &x));
            io.extend(crate::account_round::notified(h, &x));
            // (A DECISION's copy: the rounds it marked begin NOW, in this run — `upkeep::pass_now` — never at the next
            // wake-up's pass.)
            if e.decides {
                io.extend(crate::upkeep::pass_now(h));
            }
            // (A STANDING wait on a TAIL follows its chain at once: the step after the one taken asked now — not at the
            // next round's evidence, a wake-up later. Live k90 #5 on e6660ae: A's catalog several steps ahead of B's
            // node, its pushes lost; one step read a wake-up, B's node reached the step listing A's public acts at
            // 14:20, past the probe's check — never placed by its own page in time. Not there: the chain's end, on the
            // short backoff while the wait stands.)
            if let (None, Some(stood)) = (e.elem, e.stood) {
                let next = seq_of(&e.params, st).unwrap_or(e.seq) + 1;
                if let (Some(addr), Some(sealed)) = (data::behind(&x, Some(next - 1), next), sealed_hash(h)) {
                    let v = crate::upkeep::id_of(&sealed, &addr);
                    w.retain(|o| !(o.x == x && o.elem.is_none()));
                    w.push(Want { v, x, params: e.params.clone(), seq: next, tries: 0, due: 0, out: None, elem: None, stood: Some(stood), decides: false });
                    crate::door::content_addressed(h, &[v]);
                }
            }
        }
        None => {
            #[cfg(test)]
            GETS.with(|c| c.set((c.get().0, c.get().1 + 1)));
            e.tries += 1;
            if e.stood.is_some() {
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
    wants(h).len()
}

#[cfg(test)]
mod tests {
    //! VERSIONED COPIES, the node's half (FOUNDATION §2): each write site puts its copy; the read rule reads one only
    //! when a record names a step past what is held; an answer never goes below what this node wrote and saw taken.
    //! Each with its negative control (`NO_VERSIONED`: c32cb9e's node).
    use super::*;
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

    /// THE OWN COPY (live k94-keys-late r3): this node made X and its write was answered taken — an answer NOT THERE, or
    /// a state below it, reads as what it wrote. CONTROLS: a write not answered yet (or refused) — as answered; a later
    /// state — the later one. NEGATIVE CONTROL: c32cb9e's node takes NOT THERE.
    #[test]
    fn an_answer_below_what_this_node_wrote_and_saw_taken_reads_as_its_write() {
        let mut h = host();
        let f1 = feed(1);
        let f4 = feed(4);
        let id = f4.o.id_bytes();
        wrote(&mut h, &f4.o);
        assert_eq!(own_over(&h, &id, None), None, "control: its write not answered yet — not what this node holds");
        answered_write(&mut h, &id, true);
        assert_eq!(own_over(&h, &id, None), Some(f4.o.state()), "NOT THERE for a contract it made and saw taken");
        assert_eq!(own_over(&h, &id, Some(&f1.o.state())), Some(f4.o.state()), "a stale copy below its step");
        let f6 = feed(6);
        assert_eq!(own_over(&h, &id, Some(&f6.o.state())), Some(f6.o.state()), "control: a later state stands");
        let mut h2 = host();
        wrote(&mut h2, &f4.o);
        answered_write(&mut h2, &id, false);
        assert_eq!(own_over(&h2, &id, None), None, "control: a refused write is let go");
        NO_VERSIONED.with(|x| x.set(true));
        let old = own_over(&h, &id, None);
        NO_VERSIONED.with(|x| x.set(false));
        assert_eq!(old, None, "negative control: c32cb9e's node took NOT THERE");
    }

    /// A SET's COPIES (G2c 3c/3d.7): a writer listing itself (`wrote_writers`) puts its copy V(bag, writer) — and keeps
    /// its own element, which an answer lacking it reads with once its write is answered taken. A reader whose bag lacks
    /// that writer reads the copy (`want_element`), takes it (an UPDATE of the bag with it); a copy holding another writer
    /// — a miss. CONTROLS: held already — nothing asked. NEGATIVE CONTROL (`NO_VERSIONED`, 85a5de0's node: no set copy) —
    /// nothing put, nothing read, no own element.
    #[test]
    fn a_writers_bag_lacking_a_writer_reads_its_copy_and_a_writers_own_listing_stands() {
        use craftworks_account::versioned::Kind;
        let space = SPACE;
        let address = crate::table::sealed_bag_address(&space, "writers");
        let params = [&address[..], &space[..]].concat();
        let bag = crate::testnet::id(crate::testnet::BAG, &address);
        let item = |w: &[u8; 32], n: u8| {
            let sealed = crate::table::seal_open_item(&space, &serde_json::json!({ "w": identity::hex(w) }), [n; 12]);
            craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, &sealed)])
        };
        let (me, other) = ([0xA1u8; 32], [0xB2u8; 32]);
        let mine = item(&me, 1);
        // THE WRITE SITE: its copy goes out with the run, at V(bag, me), its one-element state.
        let mut h = host();
        wrote_writers(&mut h, &space, &address, &mine);
        let io = asks(&mut h);
        let v_me = crate::testnet::id(SEALED, &data::versioned_address(&bag, &data::element_version(&me)));
        assert!(matches!(&io[..], [Io::Put { code: Code::Sealed, params: p, state }] if crate::testnet::id(SEALED, p) == v_me && *state == mine), "{io:?}");
        // ITS OWN ELEMENT: an answer lacking it — the bag's push lost — reads with it, once the write was answered taken.
        let theirs = item(&other, 2);
        assert_eq!(own_over(&h, &bag, Some(&theirs)), Some(theirs.clone()), "control: its write not answered yet");
        answered_write(&mut h, &bag, true);
        let read = own_over(&h, &bag, Some(&theirs)).expect("a state");
        assert!(sets::holds(Kind::Writers, &params, Some(&read), &me) && sets::holds(Kind::Writers, &params, Some(&read), &other), "the answer lacking its own listing reads with it");
        // THE READ RULE: a reader holding the bag without `other` reads V(bag, other).
        let mut net = Net::default();
        net.put_set_copies(&bag, Kind::Writers, &params, &theirs);
        let mut r = host();
        assert!(!want_element(&mut r, &bag, Kind::Writers, &params, true, &other, "test"), "control: held — nothing asked");
        assert!(want_element(&mut r, &bag, Kind::Writers, &params, false, &other, "test"));
        let io = asks(&mut r);
        let v = crate::testnet::id(SEALED, &data::versioned_address(&bag, &data::element_version(&other)));
        assert_eq!(io, vec![Io::Get { id: v, subscribe: false }]);
        let out = answered(&mut r, &v, net.st.get(&v).map(|x| x.as_slice())).expect("its answer");
        assert!(out.iter().any(|x| matches!(x, Io::Update { id, delta } if *id == bag && *delta == theirs)), "{out:?}");
        // (A copy holding another writer — a miss, asked again.)
        assert!(want_element(&mut r, &bag, Kind::Writers, &params, false, &[0xC3; 32], "test"));
        let Io::Get { id: vc, .. } = asks(&mut r)[0] else { panic!() };
        assert_eq!(answered(&mut r, &vc, Some(&theirs)), Some(Vec::new()), "another writer's item is no copy of this one");
        // NEGATIVE CONTROL: 85a5de0's node — nothing put, nothing read, no own element.
        NO_VERSIONED.with(|f| f.set(true));
        let mut h2 = host();
        wrote_writers(&mut h2, &space, &address, &mine);
        let put = asks(&mut h2);
        answered_write(&mut h2, &bag, true);
        let own = own_over(&h2, &bag, Some(&theirs));
        let asked = want_element(&mut h2, &bag, Kind::Writers, &params, false, &other, "test");
        NO_VERSIONED.with(|f| f.set(false));
        assert!(put.is_empty() && own == Some(theirs) && !asked, "negative control: no set copy on 85a5de0");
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
                    let io = answered(&mut h, &id, st.as_deref()).expect("its answer");
                    if io.iter().any(|o| matches!(o, Io::Update { id, .. } if *id == x)) {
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
        let item = craftworks_bag_contract::grind(&address, b"a history ask");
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
                    if answered(&mut h, &id, st.as_deref()).is_some_and(|io| io.iter().any(|o| matches!(o, Io::Update { .. }))) {
                        read.push(s);
                    }
                }
            }
            (read, asked)
        };
        assert_eq!(run(true), (vec![4, 5, 6], vec![4, 5, 6, 7]), "the chain read in one pass, its end asked");
        assert_eq!(run(false), (vec![4], vec![4]), "control: the read rule's want reads the step named, nothing chained");
    }

    /// THE READ RULE: held at 2, a record naming 5 — V(X, 5) asked; got — X UPDATEd with it; a forged copy is a miss,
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
        let out = answered(&mut h, &v, st.as_deref()).expect("its answer");
        assert!(out.iter().any(|x2| matches!(x2, Io::Update { id, delta } if *id == x && *delta == f5.o.state())), "{out:?}");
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

