//! A RUN's WRITES COMMITTED KILL-SAFE (FOUNDATION §3 R7, "A RUN's WRITES ARE HELD AND KEPT ONCE AT ITS END"). freenet
//! 0.2.146 keeps each secret on its own (`secrets_store::store_secret`: tmp file, fsync, rename — one key whole or not
//! at all) and has no batch write; and it KILLS a run past 5 s ("WASM execution timed out … epoch backstop") — the kill
//! lands between two of the flush's host calls as readily as anywhere. Written key by key, a kill kept a PREFIX of the
//! run's keys: two keys that must agree did not (live k90 on 09084ec, 12-10: a door entry kept without the list naming
//! it; the same cut keeps `door/e/<id>` = Held before its copy `door/h/<id>` — 'e' < 'h' — and the read answers "not
//! there").
//!
//! ONE RULE, every key: A RUN COMMITS IN ONE WRITE. The JOURNAL holds the newest value of the keys runs changed lately,
//! and it is what is read for them (`view`: the journal over the store). A run's changes are kept in ONE host call —
//! whole or not at all: a kill before it leaves every key's OLD value, after it the NEW one. Nothing to repair, nothing
//! to replay: the store and the journal together are always one run's state.
//!
//! THE WRITE IS THE RUN's CHANGES, NOT THE JOURNAL (12-10, fz: the whole journal — ~50 KB — rewritten by every run was
//! 66–76% of a file piece's run). The journal is a BASE (one secret, `JOURNAL`) and the SEGMENTS after it (`SEG` + a
//! number): a run's commit is ONE NEW SEGMENT holding only what it changed; a run reads the base, then each segment in
//! order up to the first not there. A segment written is the commit; one not written, nothing. Every `SEG_SOFT` segments
//! when the run may spend (a page's leg: freenet never charges it), every `SEG_HARD` whatever
//! it is, a run COMPACTS instead: the base written anew — the whole journal with this run's changes, naming the next
//! segment — in one write (the commit); the segments it folded in are past the base's `NEXT`: never read again, their
//! slots written over by the next.
//!
//! The journal is bounded (`JOURNAL_MAX` bytes): past it, a compaction first writes out to their own keys its OLDEST
//! entries (`JOURNAL_KEEP` left, at most `OUT_A_RUN` a run — a run's work stays bounded) — by a run with the room for
//! it (`write_out`: a free run's), or, past `JOURNAL_HARD`, by any. (Each is a write freenet charges: ~33 a run,
//! ~400 ms — a re-key's burst on a full journal compacted in every run and freenet refused 4 wake-ups, aa96.) Each a
//! key the journal named
//! before this run, written the value the journal says, so the state read is the same before and after each such write,
//! and a kill among them changes nothing. THE TRACE rides in it too: a run that says what it did pays no write of its
//! own for it.
//!
//! ITS ONE EXCEPTION, A DOOR's COPY (`copy`): a contract's state got, written once and read only through the entry that
//! names it — written to its own key before the commit, the entry in it.

use crate::bytes::{Buf, Ref};
use std::collections::BTreeMap;

/// THE BASE: `(key, value)`s, the newest value of each as of its last compaction — and, first among them, `NEXT`: the
/// first SEGMENT after it.
pub const JOURNAL: &[u8] = b"identity_upkeep/journal";
/// (In the base: the first segment after it, `u64` LE. Absent — a base written before segments: 0.)
const NEXT: &[u8] = b"identity_upkeep/journal/next";
/// A RUN's SEGMENT: `(its number, that run's changes — a key's new value, or `None`: let go from the journal, read from
/// the store again)`, one write — read in order over the base. Kept in a RING of
/// `SEG_HARD` slots (`SEG` + number mod `SEG_HARD`): freenet 0.2.146 records every NEW secret key in its index (a redb
/// transaction, `secrets_store/store.rs` `add_to_index`) and every removed one out of it, so a slot is written over —
/// never a key made or let go a run. A slot whose number is not the one looked for is an older segment: the end.
const SEG: &[u8] = b"identity_upkeep/journal/s/";
/// Whether `key` is the journal's own (its base or a segment): never a round's key.
pub fn is_journal(key: &[u8]) -> bool {
    key.starts_with(JOURNAL)
}
fn seg_key(n: u64) -> Vec<u8> {
    [SEG, &[(n % SEG_HARD) as u8][..]].concat()
}
/// The journal's bound (bytes of keys and values): past it, a compaction writes its oldest entries out…
pub const JOURNAL_MAX: usize = 512 * 1024;
/// …until it holds at most this…
pub const JOURNAL_KEEP: usize = 384 * 1024;
/// …at most this many a run.
pub const OUT_A_RUN: usize = 32;
/// Past this, a compaction writes entries out whatever the run (else only one with `write_out` does): the bound a node short of
/// budget keeps — its runs read the base, `load`.
pub const JOURNAL_HARD: usize = 1024 * 1024;
/// SEGMENTS before a COMPACTION: at `SEG_SOFT` when the run may spend (`flush`'s `spare`), at `SEG_HARD` whatever it is
/// (a run's reads stay bounded: one read a segment, ~0.02 ms).
pub const SEG_SOFT: u64 = 8;
pub const SEG_HARD: u64 = 24;

/// The secret store as the node keeps it (never what a run holds back).
pub trait Store {
    fn stored(&self, key: &[u8]) -> Option<Vec<u8>>;
    /// (An empty value of a `bulk` key: the key removed.)
    fn keep(&mut self, key: &[u8], value: &[u8]);
}

/// The journal as read at a run's start: each key's newest value, and when it was changed (oldest first out); and its
/// segments `[base, next)` (fewer than `SEG_HARD`: the ring never laps one still read).
#[derive(Default, Clone, Debug, PartialEq)]
pub struct Journal {
    m: BTreeMap<Vec<u8>, (u64, Vec<u8>)>,
    at: u64,
    base: u64,
    next: u64,
}
impl Journal {
    pub fn get(&self, key: &[u8]) -> Option<&Vec<u8>> {
        self.m.get(key).map(|(_, v)| v)
    }
    pub fn len(&self) -> usize {
        self.m.len()
    }
    pub fn is_empty(&self) -> bool {
        self.m.is_empty()
    }
    pub fn keys(&self) -> impl Iterator<Item = &Vec<u8>> {
        self.m.keys()
    }
    pub fn bytes(&self) -> usize {
        self.m.iter().map(|(k, (_, v))| k.len() + v.len()).sum()
    }
    /// Each entry's bytes (key and value), oldest first: what a compaction past `JOURNAL_MAX` writes out, in order.
    pub fn sizes_oldest_first(&self) -> Vec<usize> {
        let mut e: Vec<(u64, usize)> = self.m.iter().map(|(k, (at, v))| (*at, k.len() + v.len())).collect();
        e.sort_by_key(|(at, _)| *at);
        e.into_iter().map(|(_, n)| n).collect()
    }
    /// The segments written since the base.
    pub fn segments(&self) -> u64 {
        self.next - self.base
    }
    /// Oldest first.
    fn entries(&self) -> Vec<(Vec<u8>, Vec<u8>)> {
        let mut e: Vec<(&Vec<u8>, &(u64, Vec<u8>))> = self.m.iter().collect();
        e.sort_by_key(|(_, (at, _))| *at);
        e.into_iter().map(|(k, (_, v))| (k.clone(), v.clone())).collect()
    }
    fn put(&mut self, k: Vec<u8>, v: Vec<u8>) {
        self.at += 1;
        self.m.insert(k, (self.at, v));
    }
    fn apply(&mut self, k: Vec<u8>, v: Option<Vec<u8>>) {
        match v {
            Some(v) => self.put(k, v),
            None => {
                self.m.remove(&k);
            }
        }
    }
}

/// A DOOR's COPY of a contract (`door/h/<id>`, a state got): data, not state — it is read only through its entry
/// (`door/e/<id>` Held names it; `door::held`, `issue`, `take_answered` read nothing else), so it is written to its own
/// key BEFORE the commit — the entry, in the journal, makes it read. A kill between leaves the old entry: a copy no entry
/// names Held is never read, and one an entry already named Held is a newer state of the same contract. A copy LET GO
/// (empty) rides in the journal with its entry: written first, an entry still Held would answer it as an empty state.
/// (A copy is the bulk of what runs write — 16 KB a file piece — and is written once: through the journal it would
/// only be carried and written out again.) A copy whose key the journal holds is let go from it by the commit (a
/// segment's `None`): read from its own key from then on.
///
/// …AND WHAT A FILE's READ OR WRITE HOLDS between its answers (`file_io`: a piece of the part read, the part stored), up to
/// 4 MiB each: the same rule, its round's state in the journal naming it. (A piece of another part is refused by its
/// hash, another part's bytes by what they begin with.)
///
/// …AND THE WRITES A PAGE CARRIES (`identity::upkeep_carry_state`), read only as their list, in the journal, names them.
///
/// LET GO, such a value is REMOVED from the store, after the commit: freenet keeps the last value a key had beside an
/// empty one, counts it against the 64 MiB a delegate has, and lets it go only with its key.
pub fn bulk(key: &[u8]) -> bool {
    key.starts_with(b"door/h/") || key.starts_with(CARRY) || crate::file_io::bulk(key)
}
const CARRY: &[u8] = b"identity_upkeep/carry/";
fn copy(key: &[u8], value: &[u8]) -> bool {
    bulk(key) && !value.is_empty()
}

/// The journal kept (a run's first read): the base, then each segment after it in order, up to the first not there.
pub fn load<S: Store + ?Sized>(s: &S) -> Journal {
    let e: Vec<(Buf, Buf)> = s.stored(JOURNAL).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let mut j = Journal::default();
    for (Buf(k), Buf(v)) in e {
        if k.as_slice() == NEXT {
            j.base = v.try_into().ok().map(u64::from_le_bytes).unwrap_or(0);
            continue;
        }
        j.put(k, v);
    }
    j.next = j.base;
    while let Some((_, e)) = s.stored(&seg_key(j.next)).and_then(|b| bincode::deserialize::<(u64, Vec<(Buf, Option<Buf>)>)>(&b).ok()).filter(|(n, _)| *n == j.next) {
        for (Buf(k), v) in e {
            j.apply(k, v.map(|v| v.0));
        }
        j.next += 1;
    }
    j
}

/// A key's value as the rounds read it: the journal's, else the store's.
pub fn view<S: Store + ?Sized>(s: &S, j: &Journal, key: &[u8]) -> Option<Vec<u8>> {
    match j.get(key) {
        Some(v) => Some(v.clone()),
        None => s.stored(key),
    }
}

/// A RUN ENDS: its changes committed in ONE write — a new segment of only them; or, a compaction due (`SEG_SOFT` with
/// `spare`, `SEG_HARD`, or past `JOURNAL_MAX` with `write_out` — past `JOURNAL_HARD` without), the base — after writing out what the journal must let go. `j`: the
/// journal as this run read it, the new one after. The host calls made. (Its writes are `plan`'s, in its order: what a
/// run's commit will cost is known before it is made.)
pub fn flush<S: Store + ?Sized>(s: &mut S, j: &mut Journal, writes: BTreeMap<Vec<u8>, Vec<u8>>, spare: bool, write_out: bool) -> usize {
    let p = plan(s, j, &writes, spare, write_out);
    for (k, v) in &p.writes {
        s.keep(k, v);
    }
    *j = p.next;
    p.writes.len()
}

/// A COMMIT PLANNED: every host write `flush` makes for a run, in order — its door copies, the journal's oldest entries
/// written out, the commit (a segment, or a compaction's base) — and the journal after it.
pub struct Plan {
    pub writes: Vec<(Vec<u8>, Vec<u8>)>,
    next: Journal,
}
impl Plan {
    /// Each write's bytes (its value: what the node encrypts, keeps and syncs).
    pub fn sizes(&self) -> Vec<usize> {
        self.writes.iter().map(|(_, v)| v.len()).collect()
    }
}
/// What `flush` WILL write for `writes` (nothing written here; the same decisions, read from the same store).
pub fn plan<S: Store + ?Sized>(s: &S, j: &Journal, writes: &BTreeMap<Vec<u8>, Vec<u8>>, spare: bool, write_out: bool) -> Plan {
    let mut out: Vec<(Vec<u8>, Vec<u8>)> = Vec::new();
    let mut go: Vec<(Vec<u8>, Vec<u8>)> = Vec::new();
    let mut changes: Vec<(Vec<u8>, Option<Vec<u8>>)> = Vec::new();
    for (k, v) in writes {
        if is_journal(k) || view(s, j, k).as_deref() == Some(v.as_slice()) {
            continue;
        }
        // (A DOOR's COPY, before the commit, to its own key: read only through its entry, which the commit carries — and
        // the journal's word on it let go by the commit.)
        if copy(k, v) {
            out.push((k.clone(), v.clone()));
            if j.get(k).is_some() {
                changes.push((k.clone(), None));
            }
        } else {
            if bulk(k) && s.stored(k).is_some_and(|b| !b.is_empty()) {
                go.push((k.clone(), Vec::new()));
            }
            changes.push((k.clone(), Some(v.clone())));
        }
    }
    if changes.is_empty() {
        return Plan { writes: out, next: j.clone() };
    }
    let mut next = j.clone();
    for (k, v) in &changes {
        next.apply(k.clone(), v.clone());
    }
    let mut size = next.bytes();
    // (Past its bound the journal is written out by a run with the room (`write_out`) — or by any, past `JOURNAL_HARD`.)
    let out_due = size > JOURNAL_MAX && (write_out || size > JOURNAL_HARD);
    let compact = out_due || j.segments() + 1 >= SEG_HARD || (spare && j.segments() + 1 >= SEG_SOFT);
    if !compact {
        // (THE COMMIT: one segment, this run's changes only.)
        let seg: Vec<(Ref, Option<Ref>)> = changes.iter().map(|(k, v)| (Ref(k), v.as_deref().map(Ref))).collect();
        out.push((seg_key(j.next), bincode::serialize(&(j.next, seg)).expect("a segment encodes")));
        next.next += 1;
        out.extend(go);
        return Plan { writes: out, next };
    }
    // (Past its bound: its OLDEST entries written out — each a key the journal named before this run, written the value
    // it says now, so nothing read moves — until it holds `JOURNAL_KEEP`, `OUT_A_RUN` at most. Never a key this run
    // changes: that write would show before the commit.)
    if out_due {
        let ours: std::collections::BTreeSet<&Vec<u8>> = changes.iter().map(|(k, _)| k).collect();
        // (A key this run let go is not in `next`.)
        let gone: Vec<(Vec<u8>, Vec<u8>)> = next.entries().into_iter().filter(|(k, _)| j.get(k).is_some() && !ours.contains(k)).collect();
        for (k, v) in gone.into_iter().take(OUT_A_RUN) {
            if size <= JOURNAL_KEEP {
                break;
            }
            size -= k.len() + v.len();
            next.m.remove(&k);
            let had = s.stored(&k);
            if had.as_deref() != Some(v.as_slice()) && !(bulk(&k) && v.is_empty() && had.is_none()) {
                out.push((k, v));
            }
        }
    }
    // (THE COMMIT: the base, naming the next segment — its order kept compact: 0.. oldest first.)
    let e = next.entries();
    let mut base: Vec<(Vec<u8>, Vec<u8>)> = vec![(NEXT.to_vec(), j.next.to_le_bytes().to_vec())];
    base.extend(e.iter().cloned());
    let base: Vec<(Ref, Ref)> = base.iter().map(|(k, v)| (Ref(k), Ref(v))).collect();
    out.push((JOURNAL.to_vec(), bincode::serialize(&base).expect("a journal encodes")));
    out.extend(go);
    next.at = e.len() as u64;
    next.m = e.into_iter().enumerate().map(|(i, (k, v))| (k, (i as u64, v))).collect();
    next.base = j.next;
    next.next = j.next;
    Plan { writes: out, next }
}

/// (Tests: the flush as it was before — each changed key in key order, no journal: what a kill mid-flush cut.)
#[cfg(test)]
pub(crate) fn flush_unjournaled<S: Store + ?Sized>(s: &mut S, writes: BTreeMap<Vec<u8>, Vec<u8>>) -> usize {
    let mut n = 0;
    for (k, v) in writes {
        if s.stored(&k).as_deref() != Some(v.as_slice()) {
            s.keep(&k, &v);
            n += 1;
        }
    }
    n
}

/// (Tests: the commit as it was at 6adc7a6 — the WHOLE journal rewritten each run: the negative control of the
/// segment's cost.)
#[cfg(test)]
pub(crate) fn whole_journal_bytes(j: &Journal) -> usize {
    bincode::serialize(&j.entries()).map(|b| b.len()).unwrap_or(0)
}
