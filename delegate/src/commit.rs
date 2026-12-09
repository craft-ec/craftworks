//! A RUN's WRITES COMMITTED KILL-SAFE (FOUNDATION §3 R7, "A RUN's WRITES ARE HELD AND KEPT ONCE AT ITS END"). freenet
//! 0.2.146 keeps each secret on its own (`secrets_store::store_secret`: tmp file, fsync, rename — one key whole or not
//! at all) and has no batch write; and it KILLS a run past 5 s ("WASM execution timed out … epoch backstop") — the kill
//! lands between two of the flush's host calls as readily as anywhere. Written key by key, a kill kept a PREFIX of the
//! run's keys: two keys that must agree did not (live k90 on 09084ec, 12-10: a door entry kept without the list naming
//! it; the same cut keeps `door/e/<id>` = Held before its copy `door/h/<id>` — 'e' < 'h' — and the read answers "not
//! there").
//!
//! ONE RULE, every key: A RUN COMMITS IN ONE WRITE. The JOURNAL — one secret — holds the newest value of the keys runs
//! changed lately, and it is what is read for them (`view`: the journal over the store). A run's changes go into a new
//! journal, kept in ONE host call — whole or not at all: a kill before it leaves every key's OLD value, after it the
//! NEW one. Nothing to repair, nothing to replay: the store and the journal together are always one run's state.
//!
//! The journal is bounded (`JOURNAL_MAX` bytes): past it, a run first writes out to their own keys its OLDEST entries
//! (`JOURNAL_KEEP` left, at most `OUT_A_RUN` a run — a run's work stays bounded) — each a key the journal named before
//! this run, written the value the journal says, so the state read is the same before and after each such write, and a
//! kill among them changes nothing. A key written again and again (a round's state, the door's lists) stays in the
//! journal: ONE write a run, however many keys it changed — the duty budget's cost (6–12 ms a write, FOUNDATION §3 R7)
//! paid once. THE TRACE rides in it too: a run that says what it did pays no write of its own for it.
//!
//! ITS ONE EXCEPTION, A DOOR's COPY (`copy`): a contract's state got, written once and read only through the entry that
//! names it — written to its own key before the commit, the entry in it.

use std::collections::BTreeMap;

/// The journal: `(key, value)`s, the newest value of each.
pub const JOURNAL: &[u8] = b"identity_upkeep/journal";
/// The journal's bound (bytes of keys and values): past it, its oldest entries are written out…
pub const JOURNAL_MAX: usize = 512 * 1024;
/// …until it holds at most this…
pub const JOURNAL_KEEP: usize = 384 * 1024;
/// …at most this many a run.
pub const OUT_A_RUN: usize = 32;

/// The secret store as the node keeps it (never what a run holds back).
pub trait Store {
    fn stored(&self, key: &[u8]) -> Option<Vec<u8>>;
    fn keep(&mut self, key: &[u8], value: &[u8]);
}

/// The journal as read at a run's start: each key's newest value, and when it was changed (oldest first out).
#[derive(Default, Clone, Debug, PartialEq)]
pub struct Journal {
    m: BTreeMap<Vec<u8>, (u64, Vec<u8>)>,
    at: u64,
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
    /// Oldest first.
    fn entries(&self) -> Vec<(Vec<u8>, Vec<u8>)> {
        let mut e: Vec<(&Vec<u8>, &(u64, Vec<u8>))> = self.m.iter().collect();
        e.sort_by_key(|(_, (at, _))| *at);
        e.into_iter().map(|(k, (_, v))| (k.clone(), v.clone())).collect()
    }
}

/// A DOOR's COPY of a contract (`door/h/<id>`, a state got): data, not state — it is read only through its entry
/// (`door/e/<id>` Held names it; `door::held`, `issue`, `take_answered` read nothing else), so it is written to its own
/// key BEFORE the commit — the entry, in the journal, makes it read. A kill between leaves the old entry: a copy no entry
/// names Held is never read, and one an entry already named Held is a newer state of the same contract. A copy LET GO
/// (empty) rides in the journal with its entry: written first, an entry still Held would answer it as an empty state.
/// (A copy is the bulk of what runs write — 16 KB a file piece — and is written once: through the journal it would
/// only be carried and written out again.)
fn copy(key: &[u8], value: &[u8]) -> bool {
    key.starts_with(b"door/h/") && !value.is_empty()
}

/// The journal kept (a run's first read).
pub fn load<S: Store + ?Sized>(s: &S) -> Journal {
    let e: Vec<(Vec<u8>, Vec<u8>)> = s.stored(JOURNAL).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let at = e.len() as u64;
    Journal { m: e.into_iter().enumerate().map(|(i, (k, v))| (k, (i as u64, v))).collect(), at }
}

/// A key's value as the rounds read it: the journal's, else the store's.
pub fn view<S: Store + ?Sized>(s: &S, j: &Journal, key: &[u8]) -> Option<Vec<u8>> {
    match j.get(key) {
        Some(v) => Some(v.clone()),
        None => s.stored(key),
    }
}

/// A RUN ENDS: its changes committed in one write — the journal — after writing out what the journal must let go. `j`:
/// the journal as this run read it, the new one after. The host calls made.
pub fn flush<S: Store + ?Sized>(s: &mut S, j: &mut Journal, writes: BTreeMap<Vec<u8>, Vec<u8>>) -> usize {
    let mut next = j.clone();
    let mut changed = false;
    let mut made = 0;
    for (k, v) in writes {
        if k.as_slice() == JOURNAL || view(s, j, &k).as_deref() == Some(v.as_slice()) {
            continue;
        }
        // (A DOOR's COPY, before the commit, to its own key: read only through its entry, which the commit carries.)
        if copy(&k, &v) {
            s.keep(&k, &v);
            made += 1;
            changed |= next.m.remove(&k).is_some();
        } else {
            next.at += 1;
            next.m.insert(k, (next.at, v));
            changed = true;
        }
    }
    if changed {
        // (Past its bound: its OLDEST entries written out — each a key the journal named before this run, written the
        // value it says now, so nothing read moves — until it holds `JOURNAL_KEEP`, `OUT_A_RUN` at most. Never a key this
        // run adds: that write would show before the commit.)
        let mut size = next.bytes();
        if size > JOURNAL_MAX {
            let out: Vec<(Vec<u8>, Vec<u8>)> = next.entries().into_iter().filter(|(k, _)| j.get(k).is_some()).collect();
            for (k, v) in out.into_iter().take(OUT_A_RUN) {
                if size <= JOURNAL_KEEP {
                    break;
                }
                if s.stored(&k).as_deref() != Some(v.as_slice()) {
                    s.keep(&k, &v);
                    made += 1;
                }
                size -= k.len() + v.len();
                next.m.remove(&k);
            }
        }
        // (Its order kept compact: 0.. oldest first.)
        let e = next.entries();
        s.keep(JOURNAL, &bincode::serialize(&e).expect("a journal encodes"));
        made += 1;
        next.at = e.len() as u64;
        next.m = e.into_iter().enumerate().map(|(i, (k, v))| (k, (i as u64, v))).collect();
        *j = next;
    }
    made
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
