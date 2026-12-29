//! A PUT FREENET REFUSED TO PUBLISH IS PUT AGAIN HERE, LATER. Freenet 1.0.0 publishes a delegate's PUTs four at a time and
//! keeps 256 a delegate waiting; one past that it stores on its own node and answers "not published … too many contracts
//! are waiting". To a round that was a write refused: its space marked, its round begun again in the same run, all of its
//! writes sent again — for EVERY refused answer. The answers of one call are one request to freenet, which takes 4,096
//! messages of it and past that throws away all the call did, to begin again (29 Dec 2026, a private 1.0.0 node: 4,118
//! messages, every 1 to 3 minutes, no answer to its page meanwhile).
//!
//! So the rounds are told nothing yet (they wait, as for any answer), and the door sends the same PUT again: a few at
//! once, the next few when those are taken, a longer pause each time freenet refuses again. Past `TRIES` the round hears
//! the refusal.
//!
//! …AND ONE CALL NEVER SENDS MORE THAN `CALL_PUTS`: what is past it is kept here and sent the same way.
use super::*;
use crate::upkeep::Code;

/// The PUTs sent lately: what a refusal names by its contract alone.
const SENT: &[u8] = b"door/put-sent";
const SENT_MAX: usize = 1024;
const LATER: &[u8] = b"door/put-later";
/// `LATER ‖ hash`: a PUT kept back before it was ever sent (its node holds no state of it).
const KEPT: &[u8] = b"door/put-kept/";
/// Sent again at once.
pub const AT_ONCE: usize = 16;
pub const TRIES: u32 = 8;
const PAUSE_MS: u64 = 5_000;
const PAUSE_MAX_MS: u64 = 60_000;
/// PUTs of one call (freenet's request: every answer it hands over together): what freenet keeps waiting for a delegate,
/// far below its 4,096 messages…
pub const CALL_PUTS: usize = 256;
/// …and their bytes, each with its contract's code (`CODE_BYTES`, at most): freenet takes 256 MiB of a request.
pub const CALL_BYTES: usize = 96 << 20;
const CODE_BYTES: usize = 160 << 10;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Put {
    id: [u8; 32],
    code: u8,
    params: Vec<u8>,
    tries: u32,
    /// Sent again at (ms), not answered yet.
    out: Option<u64>,
    /// Kept back, never sent: its state's key.
    kept: Option<[u8; 32]>,
}
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct Later {
    puts: Vec<Put>,
    /// Nothing goes before (ms); `pauses`: refused in a row.
    until: u64,
    pauses: u32,
}
fn later<H: Host>(h: &H) -> Later {
    h.get_secret(LATER).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
fn put_later<H: Host>(h: &mut H, l: &Later) {
    h.set_secret(LATER, &if l.puts.is_empty() { Vec::new() } else { bincode::serialize(l).expect("puts encode") });
}
/// The run's clock; none known: a minute a wake-up.
fn clock<H: Host>(h: &H) -> u64 {
    match now_ms() {
        0 => identity::upkeep_wakeups(h) * 60_000,
        now => now,
    }
}
fn kept_key(k: &[u8; 32]) -> Vec<u8> {
    [KEPT, &k[..]].concat()
}
thread_local! {
    /// PUTs this call sent, and their bytes (an instance is one call, as `INSTANCE_OPS`).
    static CALL: std::cell::Cell<(usize, usize)> = const { std::cell::Cell::new((0, 0)) };
    /// Whether this call told a round of a refusal: one a call — each may begin a round's whole write again.
    static SAID: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (4e19df99's door): a refusal to publish told to the rounds as a write refused.
    pub(crate) static TOLD: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// A call begins (natively every entry is one, `metered`; `ONE_CALL`: the test says when).
#[cfg(not(target_family = "wasm"))]
pub(crate) fn new_call() {
    #[cfg(test)]
    if ONE_CALL.with(|f| f.get()) {
        return;
    }
    CALL.with(|c| c.set((0, 0)));
    SAID.with(|s| s.set(false));
}
#[cfg(test)]
thread_local!(pub(crate) static ONE_CALL: std::cell::Cell<bool> = const { std::cell::Cell::new(false) });

fn id_of<H: Host>(h: &H, code: u8, params: &[u8]) -> Option<[u8; 32]> {
    let hash = crate::codes::hash(h, match code_of(code)? {
        Code::Tail => identity::UPKEEP_TAIL,
        Code::Bag => identity::UPKEEP_BAG,
        Code::Sealed => identity::UPKEEP_SEALED,
        Code::Block => identity::UPKEEP_BLOCK,
        Code::Piece => identity::UPKEEP_PIECE,
    })?;
    Some(crate::upkeep::id_of(&hash, params))
}
fn code_no(c: &Code) -> u8 {
    match c {
        Code::Bag => 0,
        Code::Tail => 1,
        Code::Sealed => 2,
        Code::Piece => 3,
        Code::Block => 4,
    }
}
fn code_of(n: u8) -> Option<Code> {
    [Code::Bag, Code::Tail, Code::Sealed, Code::Piece, Code::Block].into_iter().nth(n as usize)
}

/// WHAT A RUN SENDS (`metered`'s last step): its PUTs noted, those past the call's share kept for later.
pub(super) fn leaves<H: Host>(h: &mut H, out: Vec<Io>) -> Vec<Io> {
    if !out.iter().any(|x| matches!(x, Io::Put { .. })) {
        return out;
    }
    let mut sent: Vec<([u8; 32], u8, Vec<u8>)> = list(h, SENT);
    let mut back: Vec<Put> = Vec::new();
    let mut go = Vec::with_capacity(out.len());
    for x in out {
        let Io::Put { code, params, state } = &x else {
            go.push(x);
            continue;
        };
        let no = code_no(code);
        let Some(id) = id_of(h, no, params) else {
            go.push(x);
            continue;
        };
        let (n, bytes) = CALL.with(|c| c.get());
        let bytes = bytes + state.len() + CODE_BYTES;
        if n >= CALL_PUTS || bytes > CALL_BYTES {
            let k = *blake3::Hasher::new().update(&id).update(state).finalize().as_bytes();
            h.set_secret(&kept_key(&k), state);
            back.push(Put { id, code: no, params: params.clone(), tries: 0, out: None, kept: Some(k) });
            continue;
        }
        CALL.with(|c| c.set((n + 1, bytes)));
        if !sent.iter().any(|(s, ..)| *s == id) {
            sent.push((id, no, params.clone()));
        }
        go.push(x);
    }
    let over = sent.len().saturating_sub(SENT_MAX);
    sent.drain(..over);
    put_list(h, SENT, &sent);
    if !back.is_empty() {
        let n = back.len();
        let mut l = later(h);
        for p in back {
            if !l.puts.iter().any(|x| x.kept.is_some() && x.kept == p.kept) {
                l.puts.push(p);
            }
        }
        put_later(h, &l);
        identity::upkeep_trace(h, &[format!("door: {n} write(s) past one call's share, kept for the next ones")]);
    }
    go
}

/// FREENET STORED THIS PUT AND WOULD NOT PUBLISH IT. `true`: put again from here, the rounds not told.
pub fn refused<H: Host>(h: &mut H, id: &[u8; 32]) -> bool {
    #[cfg(test)]
    if TOLD.with(|f| f.get()) {
        return false;
    }
    let mut l = later(h);
    let now = clock(h);
    match l.puts.iter().position(|p| p.id == *id && (p.kept.is_none() || p.out.is_some())) {
        Some(at) => {
            // (An answer to an earlier PUT of it, this one not sent again since: no try.)
            if l.puts[at].out.take().is_some() {
                l.puts[at].tries += 1;
            }
            // (One told a call: the rest are put once more.)
            if l.puts[at].tries >= TRIES && !SAID.with(|s| s.replace(true)) {
                let p = l.puts.remove(at);
                if let Some(k) = p.kept {
                    h.set_secret(&kept_key(&k), &[]);
                }
                put_later(h, &l);
                return false;
            }
        }
        None => {
            let sent: Vec<([u8; 32], u8, Vec<u8>)> = list(h, SENT);
            let Some((_, code, params)) = sent.into_iter().find(|(s, ..)| s == id) else { return false };
            if h.node_holds(id).flatten().is_none() {
                return false;
            }
            l.puts.push(Put { id: *id, code, params, tries: 0, out: None, kept: None });
        }
    }
    if now >= l.until {
        l.until = now + (PAUSE_MS << l.pauses.min(4)).min(PAUSE_MAX_MS);
        l.pauses += 1;
        let n = l.puts.len();
        identity::upkeep_trace(h, &[format!("door: freenet has too many writes waiting — {n} to be put again in {} s", (l.until - now) / 1000)]);
    }
    put_later(h, &l);
    true
}

/// A PUT TAKEN: no longer sent again.
pub fn taken<H: Host>(h: &mut H, id: &[u8; 32]) {
    let mut l = later(h);
    // (One kept back and not sent yet is another write of that contract: it stays.)
    let Some(at) = l.puts.iter().position(|p| p.id == *id && (p.kept.is_none() || p.out.is_some())) else { return };
    let p = l.puts.remove(at);
    if let Some(k) = p.kept {
        h.set_secret(&kept_key(&k), &[]);
    }
    l.pauses = 0;
    put_later(h, &l);
}

/// WHAT IS PUT AGAIN NOW (each call): the next few, none of the last few still out.
pub(super) fn again<H: Host>(h: &mut H) -> Vec<Io> {
    let mut l = later(h);
    let now = clock(h);
    if l.puts.is_empty() || now < l.until || chain_ends() {
        return Vec::new();
    }
    // (An answer lost: after a minute it is not waited on.)
    if l.puts.iter().any(|p| p.out.is_some_and(|at| now >= at && now - at < PAUSE_MAX_MS)) {
        return Vec::new();
    }
    let (mut n, mut bytes) = CALL.with(|c| c.get());
    let (mut io, mut gone) = (Vec::new(), Vec::new());
    for (i, p) in l.puts.iter_mut().enumerate() {
        if io.len() >= AT_ONCE {
            break;
        }
        let state = match &p.kept {
            Some(k) => h.get_secret(&kept_key(k)).filter(|b| !b.is_empty()),
            None => h.node_holds(&p.id).flatten(),
        };
        let (Some(code), Some(state)) = (code_of(p.code), state) else {
            gone.push(i);
            continue;
        };
        n += 1;
        bytes += state.len() + CODE_BYTES;
        if n > CALL_PUTS || bytes > CALL_BYTES {
            break;
        }
        p.out = Some(now);
        io.push(Io::Put { code, params: p.params.clone(), state });
    }
    for i in gone.into_iter().rev() {
        l.puts.remove(i);
    }
    put_later(h, &l);
    io
}

/// Whether one of a round's writes (`waits`) is to be put again: that round waits, it is not stuck.
pub(crate) fn holds_up<H: Host>(h: &H, waits: &dyn Fn(&[u8; 32]) -> bool) -> bool {
    later(h).puts.iter().any(|p| waits(&p.id))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testhost::{Map, STORED};

    fn host() -> Map {
        let mut h = Map::default();
        h.set_secret(identity::UPKEEP_SEALED, &[7; 32]);
        ONE_CALL.with(|f| f.set(true));
        next_call();
        h
    }
    fn next_call() {
        CALL.with(|c| c.set((0, 0)));
        SAID.with(|s| s.set(false));
    }
    fn puts(n: usize, len: usize) -> Vec<Io> {
        (0..n).map(|i| Io::Put { code: Code::Sealed, params: (i as u64).to_le_bytes().to_vec(), state: vec![i as u8; len] }).collect()
    }
    fn params(io: &[Io]) -> Vec<Vec<u8>> {
        io.iter().map(|x| if let Io::Put { params, .. } = x { params.clone() } else { panic!("a PUT") }).collect()
    }
    /// `out` taken by freenet, or refused (`ok` false): which of them were told to the rounds.
    fn answer(h: &mut Map, out: &[Io], ok: bool) -> usize {
        let mut told = 0;
        for p in params(out) {
            let id = id_of(h, 2, &p).expect("an id");
            if ok {
                taken(h, &id);
            } else {
                STORED.with(|s| s.borrow_mut().insert(id, vec![1]));
                told += usize::from(!refused(h, &id));
            }
        }
        told
    }

    /// ONE CALL SENDS ITS SHARE, however much its runs ask — in number and in bytes; the rest goes a few at a time in the
    /// next calls, each once.
    #[test]
    fn a_call_sends_its_share_of_puts_and_the_rest_later_each_once() {
        for (n, len, share) in [(5_000, 10, CALL_PUTS), (300, 1 << 20, CALL_BYTES / ((1 << 20) + CODE_BYTES))] {
            let mut h = host();
            let all = puts(n, len);
            // (Its runs: a hundred each.)
            let mut out: Vec<Io> = Vec::new();
            for run in all.chunks(100) {
                out.extend(leaves(&mut h, run.to_vec()));
            }
            assert_eq!(out.len(), share);
            assert!(again(&mut h).is_empty(), "nothing more in this call");
            let mut calls = 0;
            while out.len() < n {
                next_call();
                calls += 1;
                let some = again(&mut h);
                let some = leaves(&mut h, some);
                assert!(!some.is_empty() && some.len() <= AT_ONCE, "call {calls}: {}", some.len());
                assert!(again(&mut h).is_empty(), "the next few only when these are answered");
                answer(&mut h, &some, true);
                out.extend(some);
            }
            assert_eq!(out, all, "each once, in order, its state as it was");
            assert!(later(&h).puts.is_empty());
            assert!(!h.0.iter().any(|(k, v)| k.starts_with(KEPT) && !v.is_empty()), "nothing kept behind");
        }
    }

    /// A WHOLE KEY CHANGE REFUSED (142 writes, 29 Dec 2026): no round is told, sixteen go again after a pause that grows;
    /// refused to the end, ONE is told a call.
    #[test]
    fn refused_writes_go_again_after_a_growing_pause_and_one_is_told_a_call() {
        let mut h = host();
        let mut t = 1_000_000;
        set_now_ms(t);
        let all = puts(142, 10);
        let out = leaves(&mut h, all.clone());
        assert_eq!(answer(&mut h, &out, false), 0);
        assert!(holds_up(&h, &|_| true));
        assert!(again(&mut h).is_empty(), "not at once");
        let (mut pauses, mut told, mut sent) = (Vec::new(), 0, 0);
        while told == 0 {
            let until = later(&h).until;
            pauses.push((until - t) / 1000);
            t = until;
            set_now_ms(t);
            next_call();
            let some = again(&mut h);
            assert_eq!(some.len(), AT_ONCE);
            sent += some.len();
            told = answer(&mut h, &some, false);
        }
        assert_eq!(pauses, [5, 10, 20, 40, 60, 60, 60, 60]);
        assert_eq!((told, sent), (1, AT_ONCE * TRIES as usize), "one told, the others put again");
        assert_eq!(later(&h).puts.len(), 141);
        // (Room again: all go, sixteen a call.)
        t += 60_000;
        set_now_ms(t);
        let mut calls = 0;
        while !later(&h).puts.is_empty() {
            next_call();
            calls += 1;
            let some = again(&mut h);
            assert_eq!(answer(&mut h, &some, true), 0);
        }
        assert_eq!(calls, 9);
        set_now_ms(0);
    }
}
