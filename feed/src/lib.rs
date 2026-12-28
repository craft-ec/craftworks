//! FEEDS (ARCHITECTURE: every writer its own feed; versions are causal). A table is read from several writers' feeds —
//! each a tail under its writer's own key — and MERGED here.
//!
//! Every row a feed writes is a VERSION: its id (the writer, and the feed's sequence it was written at), the id of the
//! version it replaces (`after`: the one its writer saw as current), and its value, or none (a delete is a version
//! too, so it wins over what it replaced in every other feed). Versions of one row form chains through `after`; the
//! current one is a HEAD — a version nothing replaces — and of several heads (two writers, at the same time) every
//! reader picks the same: the longer chain, then the higher id. No clock is involved.

use std::collections::{BTreeMap, HashMap};

/// A version's id: its writer's key and the feed's sequence it was written at.
pub type Id = ([u8; 32], u64);

const MAGIC: [u8; 2] = [0xCF, 0x01];

/// A row's value as its feed stores it (before sealing).
pub fn envelope(id: Id, after: Option<Id>, value: Option<&[u8]>) -> Vec<u8> {
    let mut b = MAGIC.to_vec();
    b.extend_from_slice(&id.0);
    b.extend_from_slice(&id.1.to_be_bytes());
    b.push(u8::from(after.is_some()) | (u8::from(value.is_none()) << 1));
    if let Some((w, s)) = after {
        b.extend_from_slice(&w);
        b.extend_from_slice(&s.to_be_bytes());
    }
    b.extend_from_slice(value.unwrap_or_default());
    b
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Version {
    pub id: Id,
    pub after: Option<Id>,
    /// `None`: deleted.
    pub value: Option<Vec<u8>>,
}

/// A stored value read back: `None` if it is not a version's envelope.
/// WITHIN A CAP (page and node): a stored value that is a version at sequence ≤ `cap` (a departed writer's rows count up
/// to where they stood; anything not a version, never).
pub fn within_cap(b: &[u8], cap: u64) -> bool {
    seq_of(b).is_some_and(|s| s <= cap)
}
/// A stored value's SEQUENCE in its writer's feed (a version's), or None.
pub fn seq_of(b: &[u8]) -> Option<u64> {
    open(b).map(|v| v.id.1)
}

pub fn open(b: &[u8]) -> Option<Version> {
    let rest = b.strip_prefix(&MAGIC)?;
    let (w, rest) = rest.split_first_chunk::<32>()?;
    let (s, rest) = rest.split_first_chunk::<8>()?;
    let (&flags, mut rest) = rest.split_first()?;
    if flags & !3 != 0 {
        return None;
    }
    let after = if flags & 1 == 1 {
        let (aw, r) = rest.split_first_chunk::<32>()?;
        let (asq, r) = r.split_first_chunk::<8>()?;
        rest = r;
        Some((*aw, u64::from_be_bytes(*asq)))
    } else {
        None
    };
    let value = (flags & 2 == 0).then(|| rest.to_vec());
    if value.is_none() && !rest.is_empty() {
        return None;
    }
    Some(Version { id: (*w, u64::from_be_bytes(*s)), after, value })
}

/// One row of the merged table: its value and the id of the version that holds it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Row {
    pub value: Vec<u8>,
    pub id: Id,
}

/// MERGE the rows of several feeds, each `(its writer's key, its rows: key -> stored value)`. A version whose id names
/// another writer than the feed it is in is not taken (a writer speaks only for itself), nor is a value that is not a
/// version. Rows whose current version is a delete are absent.
pub fn merge(feeds: &[([u8; 32], &BTreeMap<Vec<u8>, Vec<u8>>)]) -> BTreeMap<Vec<u8>, Row> {
    let mut versions: BTreeMap<&[u8], Vec<Version>> = BTreeMap::new();
    for (writer, rows) in feeds {
        for (k, v) in rows.iter() {
            if let Some(ver) = open(v).filter(|ver| ver.id.0 == *writer) {
                versions.entry(k).or_default().push(ver);
            }
        }
    }
    let mut out = BTreeMap::new();
    for (k, vs) in versions {
        if let Some(head) = current(&vs) {
            if let Some(value) = &head.value {
                out.insert(k.to_vec(), Row { value: value.clone(), id: head.id });
            }
        }
    }
    out
}

/// EVIDENCE OF A FEED BEHIND (FOUNDATION §2 "VERSIONED COPIES" — the one rule, page and node): every version names the
/// one it replaced (`after`: its writer and the seq of THAT writer's feed it was written at). A version in any feed here
/// naming `(w, s)` while `w`'s feed is held at a seq below `s` says `w`'s feed here is behind — the step at `s` exists.
/// `feeds`: `(writer, its rows, the seq its feed is held at)`. Each writer behind once, with the highest seq named.
/// (A writer not among `feeds` is not judged here: whose feeds a table reads is its listing's.)
pub fn named_behind(feeds: &[([u8; 32], &BTreeMap<Vec<u8>, Vec<u8>>, u64)]) -> Vec<([u8; 32], u64)> {
    let held: HashMap<[u8; 32], u64> = feeds.iter().map(|(w, _, s)| (*w, *s)).collect();
    let mut out: BTreeMap<[u8; 32], u64> = BTreeMap::new();
    for (writer, rows, _) in feeds {
        for v in rows.values() {
            let Some(ver) = open(v).filter(|ver| ver.id.0 == *writer) else { continue };
            if let Some((w, s)) = ver.after {
                if held.get(&w).is_some_and(|h| *h < s) {
                    let e = out.entry(w).or_insert(s);
                    *e = (*e).max(s);
                }
            }
        }
    }
    out.into_iter().collect()
}

/// EVERY VERSION of each row, best first — the order `merge` picks by (the longest chain, then the highest id), so the
/// first is its current version. For a READER that refuses some (content's: an edit by one who may not edit, a version
/// claiming another's item): the first version it admits is the row — a refused version never displaces the one it
/// names (10-20: a viewer's edit replaced a shared note, and an edit outside the rules re-attributed to its writer won
/// the merge). A delete is a version with no value. The same rule as `merge`, for page and node.
pub fn ranked(feeds: &[([u8; 32], &BTreeMap<Vec<u8>, Vec<u8>>)]) -> BTreeMap<Vec<u8>, Vec<Version>> {
    let mut versions: BTreeMap<&[u8], Vec<Version>> = BTreeMap::new();
    for (writer, rows) in feeds {
        for (k, v) in rows.iter() {
            if let Some(ver) = open(v).filter(|ver| ver.id.0 == *writer) {
                versions.entry(k).or_default().push(ver);
            }
        }
    }
    versions.into_iter().map(|(k, vs)| (k.to_vec(), best_first(vs))).collect()
}

/// A row's versions, best first: by the length of the chain each ends (`after` walked back through what is known),
/// then by id.
fn best_first(vs: Vec<Version>) -> Vec<Version> {
    let by_id: HashMap<Id, Option<Id>> = vs.iter().map(|v| (v.id, v.after)).collect();
    let depth = |id: Id| -> u64 {
        let mut n = 0;
        let mut seen = std::collections::HashSet::new();
        let mut at = Some(id);
        while let Some(i) = at {
            if !by_id.contains_key(&i) {
                // (A PREDECESSOR NOT STORED counts: it was replaced — `unseen_counts`.)
                n += u64::from(unseen_counts());
                break;
            }
            if !seen.insert(i) {
                break;
            }
            n += 1;
            at = by_id[&i];
        }
        n
    };
    let mut ranked: Vec<(u64, Version)> = vs.into_iter().map(|v| (depth(v.id), v)).collect();
    ranked.sort_by(|(da, a), (db, b)| db.cmp(da).then(b.id.cmp(&a.id)));
    ranked.into_iter().map(|(_, v)| v).collect()
}

/// A PREDECESSOR NOT STORED COUNTS IN ITS CHAIN (G2c 3c/3d.6, live k90-kick-closed r1 on 82a575a, 12-06): a feed keeps ONE
/// value per key, so a writer that replaces its OWN row drops the version it replaced — and its new version, naming a
/// predecessor no feed stores any more, counted a chain of 1, tied with another writer's FIRST version of the row (`after`
/// none) and lost to it by id. C's page made a salt (n 0) in its own feed; A's node re-keyed (n 1, replacing A's n 0 in
/// A's feed); C read the re-keyed file row (only in A's feed: n 1) beside the salt n 0 — C's key the higher — for good.
/// A version that names a predecessor replaced something: it counts that one (a chain of at least 2) — whatever it named
/// is gone from view, never "nothing". Every reader stores the same feeds, so every reader picks the same.
fn unseen_counts() -> bool {
    #[cfg(test)]
    if OLD_DEPTH.with(|f| f.get()) {
        return false;
    }
    true
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL: a predecessor not stored counts nothing (the rule before 3c/3d.6).
    static OLD_DEPTH: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// The current version of one row: of the heads (versions nothing replaces), the longest chain, then the highest id.
fn current(vs: &[Version]) -> Option<&Version> {
    let by_id: HashMap<Id, &Version> = vs.iter().map(|v| (v.id, v)).collect();
    let replaced: std::collections::HashSet<Id> = vs.iter().filter_map(|v| v.after).collect();
    let mut depth: HashMap<Id, u64> = HashMap::new();
    let depth_of = |id: Id, depth: &mut HashMap<Id, u64>| -> u64 {
        // Walk back to what is known, then count forward; a cycle (a writer lying about `after`) ends the walk.
        let mut chain = Vec::new();
        let mut at = Some(id);
        let mut seen = std::collections::HashSet::new();
        while let Some(i) = at {
            if let Some(d) = depth.get(&i) {
                let mut d = *d;
                for c in chain.iter().rev() {
                    d += 1;
                    depth.insert(*c, d);
                }
                return depth[&id];
            }
            if !seen.insert(i) {
                break;
            }
            chain.push(i);
            at = by_id.get(&i).and_then(|v| v.after).filter(|a| by_id.contains_key(a));
        }
        // (The oldest version known: 1, and 1 more when it names a predecessor not stored — `unseen_counts`.)
        let base = chain.last().map_or(0, |o| u64::from(unseen_counts() && by_id.get(o).and_then(|v| v.after).is_some_and(|a| !by_id.contains_key(&a))));
        for (n, c) in chain.iter().rev().enumerate() {
            depth.insert(*c, base + n as u64 + 1);
        }
        depth[&id]
    };
    vs.iter()
        .filter(|v| !replaced.contains(&v.id))
        .map(|v| (depth_of(v.id, &mut depth), v))
        .max_by(|(da, a), (db, b)| da.cmp(db).then(a.id.cmp(&b.id)))
        .map(|(_, v)| v)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A departed writer's rows count up to its cap (page and node, `within_cap`): its versions at or below it; anything
    /// not a version never.
    #[test]
    fn within_cap_counts_versions_up_to_the_cap() {
        let v = envelope(([1; 32], 5), None, Some(b"x"));
        assert_eq!(seq_of(&v), Some(5));
        assert!(within_cap(&v, 5) && !within_cap(&v, 4));
        assert!(!within_cap(b"not a version", u64::MAX) && seq_of(b"not a version").is_none());
    }

    const A: [u8; 32] = [0xA; 32];
    const B: [u8; 32] = [0xB; 32];

    fn feed(rows: &[(&str, Vec<u8>)]) -> BTreeMap<Vec<u8>, Vec<u8>> {
        rows.iter().map(|(k, v)| (k.as_bytes().to_vec(), v.clone())).collect()
    }

    fn values(m: &BTreeMap<Vec<u8>, Row>) -> Vec<String> {
        m.iter().map(|(k, r)| format!("{}={}", String::from_utf8_lossy(k), String::from_utf8_lossy(&r.value))).collect()
    }

    #[test]
    fn ranked_starts_with_the_merged_version_and_a_refused_head_falls_back_to_what_it_names() {
        // a writes n; b replaces it; a replaces b's; b, concurrently, a second head on a's first.
        let fa = feed(&[("n", envelope((A, 1), None, Some(b"a1"))), ("m", envelope((A, 2), None, Some(b"m")))]);
        let fb = feed(&[("n", envelope((B, 1), Some((A, 1)), Some(b"b1")))]);
        let fa2 = feed(&[("n", envelope((A, 3), Some((B, 1)), Some(b"a2"))), ("m", envelope((A, 2), None, Some(b"m")))]);
        for (x, y) in [(&fa, &fb), (&fa2, &fb)] {
            let feeds = [(A, x), (B, y)];
            let merged = merge(&feeds);
            let r = ranked(&feeds);
            for (k, row) in &merged {
                assert_eq!(r[k][0].id, row.id, "ranked's first is merge's current");
            }
        }
        // b's edit refused by the reader: the row is a's version b's named.
        let r = ranked(&[(A, &fa), (B, &fb)]);
        let first_admitted = r[&b"n".to_vec()].iter().find(|v| v.id.0 != B).unwrap();
        assert_eq!(first_admitted.value.as_deref(), Some(&b"a1"[..]));
        assert_eq!(r[&b"n".to_vec()][0].value.as_deref(), Some(&b"b1"[..]), "unrefused, b's edit is current");
    }

    #[test]
    fn an_envelope_reads_back_and_anything_else_is_not_one() {
        let v = envelope((A, 7), Some((B, 3)), Some(b"x"));
        assert_eq!(open(&v), Some(Version { id: (A, 7), after: Some((B, 3)), value: Some(b"x".to_vec()) }));
        let d = envelope((A, 8), None, None);
        assert_eq!(open(&d), Some(Version { id: (A, 8), after: None, value: None }));
        assert_eq!(open(br#"{"title":"a plain row"}"#), None);
        assert_eq!(open(&[0xCF, 0x01, 1]), None, "cut short");
        assert_eq!(open(&[&d[..], b"x"].concat()), None, "a delete carries no value");
    }

    #[test]
    fn a_version_replaces_what_it_names_across_feeds_and_a_delete_is_a_version() {
        let a = feed(&[("n", envelope((A, 1), None, Some(b"one")))]);
        let b = feed(&[("n", envelope((B, 1), Some((A, 1)), Some(b"two")))]);
        let m = merge(&[(A, &a), (B, &b)]);
        assert_eq!(values(&m), ["n=two"]);
        assert_eq!(m[&b"n".to_vec()].id, (B, 1));
        // A deletes after seeing two: gone everywhere.
        let a2 = feed(&[("n", envelope((A, 2), Some((B, 1)), None))]);
        assert!(merge(&[(A, &a2), (B, &b)]).is_empty());
        // Control: A deleting what IT saw (one) while B wrote two: concurrent, equal chains, the higher id (B) wins.
        let a3 = feed(&[("n", envelope((A, 2), Some((A, 1)), None))]);
        assert_eq!(values(&merge(&[(A, &a3), (B, &b)])), ["n=two"]);
    }

    #[test]
    fn concurrent_versions_are_settled_the_same_way_whatever_the_order() {
        let a = feed(&[("n", envelope((A, 2), Some((A, 1)), Some(b"from a")))]);
        let b = feed(&[("n", envelope((B, 5), Some((A, 1)), Some(b"from b")))]);
        let x = merge(&[(A, &a), (B, &b)]);
        assert_eq!(x, merge(&[(B, &b), (A, &a)]));
        // Equal chains: the higher id (B's key) wins.
        assert_eq!(x[&b"n".to_vec()].value, b"from b");
        // A longer chain wins over a higher id: 1-2-3 beats 1-5.
        let a3 = feed(&[("n", envelope((A, 3), Some((A, 2)), Some(b"a again")))]);
        let z = merge(&[(A, &a3), (A, &a), (B, &b)]);
        assert_eq!(z[&b"n".to_vec()].value, b"a again");
    }

    #[test]
    fn a_writer_speaks_only_for_itself_and_a_value_that_is_no_version_is_not_taken() {
        let a = feed(&[("n", envelope((A, 1), None, Some(b"new"))), ("p", b"plain".to_vec())]);
        assert_eq!(values(&merge(&[(A, &a)])), ["n=new"]);
        // A version claiming B's id, in A's feed: not taken (the control: B's own is).
        let forged = feed(&[("k", envelope((B, 9), None, Some(b"forged")))]);
        assert!(merge(&[(A, &forged)]).is_empty());
        assert_eq!(values(&merge(&[(B, &forged)])), ["k=forged"]);
    }

    /// 3c/3d.6 (live k90-kick-closed r1): A replaced its own salt (its feed stores only the new version, naming the old);
    /// C, its key HIGHER, wrote a first salt of its own. The merge takes A's: it replaced one. CONTROL: a version naming
    /// nothing against C's — C wins by id, as before; NEGATIVE CONTROL `OLD_DEPTH` — C's (n 0) wins.
    #[test]
    fn a_version_whose_predecessor_is_not_stored_outranks_a_first_version() {
        let (a, c) = ([0x66; 32], [0xAE; 32]);
        let fa = feed(&[("salt", envelope((a, 5), Some((a, 2)), Some(b"n1")))]);
        let fc = feed(&[("salt", envelope((c, 2), None, Some(b"n0")))]);
        let m = merge(&[(a, &fa), (c, &fc)]);
        assert_eq!(m[b"salt".as_slice()].value, b"n1");
        assert_eq!(ranked(&[(a, &fa), (c, &fc)])[b"salt".as_slice()][0].value.as_deref(), Some(b"n1".as_slice()));
        let fa0 = feed(&[("salt", envelope((a, 5), None, Some(b"n1")))]);
        assert_eq!(merge(&[(a, &fa0), (c, &fc)])[b"salt".as_slice()].value, b"n0", "control: two first versions, by id");
        OLD_DEPTH.with(|f| f.set(true));
        let old = merge(&[(a, &fa), (c, &fc)])[b"salt".as_slice()].value.clone();
        OLD_DEPTH.with(|f| f.set(false));
        assert_eq!(old, b"n0", "negative control: the rule before reads C's salt");
    }

    /// EVIDENCE OF A FEED BEHIND: B's version replaces A's at seq 7 while A's feed is held at 5 — A behind, 7; held at 7:
    /// nothing. A version in its own feed names nothing of another's; a writer not read is not judged.
    #[test]
    fn a_version_naming_a_step_past_its_writers_feed_held_here_says_that_feed_is_behind() {
        let fa = feed(&[("k", envelope((A, 5), None, Some(b"a")))]);
        let fb = feed(&[("k", envelope((B, 2), Some((A, 7)), Some(b"b"))), ("j", envelope((B, 1), Some(([0xC; 32], 9)), Some(b"c")))]);
        assert_eq!(named_behind(&[(A, &fa, 5), (B, &fb, 2)]), vec![(A, 7)]);
        assert_eq!(named_behind(&[(A, &fa, 7), (B, &fb, 2)]), vec![], "held at the step named");
        assert_eq!(named_behind(&[(A, &fa, 5)]), vec![], "control: no version names a step of another");
    }

    #[test]
    fn a_writer_lying_about_after_neither_hangs_nor_wins() {
        // Two versions naming each other: a cycle, so neither is a head.
        let x = feed(&[("n", envelope((A, 1), Some((A, 2)), Some(b"x")))]);
        let y = feed(&[("n", envelope((A, 2), Some((A, 1)), Some(b"y")))]);
        assert!(merge(&[(A, &x), (A, &y)]).is_empty());
        // Control: an honest version beside the cycle is the row.
        let z = feed(&[("n", envelope((B, 1), None, Some(b"z")))]);
        assert_eq!(values(&merge(&[(A, &x), (A, &y), (B, &z)])), ["n=z"]);
    }
}

/// The page's side of this package (the `storage` capability composes it with the core, which stores and seals).
#[cfg(all(target_arch = "wasm32", feature = "js"))]
mod js {
    use super::*;
    use wasm_bindgen::prelude::*;

    fn id_hex((w, s): Id) -> String {
        let mut h: String = w.iter().map(|b| format!("{b:02x}")).collect();
        h.push_str(&format!("{s:016x}"));
        h
    }

    fn id_of(h: &str) -> Result<Id, JsValue> {
        let b = (h.len() == 80).then(|| (0..40).map(|i| u8::from_str_radix(&h[2 * i..2 * i + 2], 16).ok()).collect::<Option<Vec<u8>>>()).flatten();
        let b = b.ok_or_else(|| JsValue::from_str(&format!("not a version id: {h}")))?;
        Ok((b[..32].try_into().expect("32"), u64::from_be_bytes(b[32..].try_into().expect("8"))))
    }

    fn key32(b: &[u8]) -> Result<[u8; 32], JsValue> {
        b.try_into().map_err(|_| JsValue::from_str("a writer is a 32-byte key"))
    }

    /// A row's value as a version: writer `writer` at its feed's sequence `seq`, replacing `after` (an id; empty:
    /// none); `value` undefined: a delete.
    #[wasm_bindgen]
    pub fn version(writer: &[u8], seq: f64, after: &str, value: Option<Vec<u8>>) -> Result<Vec<u8>, JsValue> {
        let after = if after.is_empty() { None } else { Some(id_of(after)?) };
        Ok(envelope((key32(writer)?, seq as u64), after, value.as_deref()))
    }

    /// WITHIN A CAP (`within_cap`, the node's too).
    #[wasm_bindgen]
    pub fn within_cap(b: &[u8], cap: f64) -> bool {
        super::within_cap(b, cap as u64)
    }
    /// A stored value's SEQUENCE (`seq_of`): a number, or NaN when it is not a version.
    #[wasm_bindgen]
    pub fn seq_of(b: &[u8]) -> f64 {
        super::seq_of(b).map(|s| s as f64).unwrap_or(f64::NAN)
    }

    /// `feeds` as JS gives them: `[[writer, [[key, value], …]], …]` (bytes, as each feed stores them).
    fn feeds_of(feeds: &js_sys::Array) -> Result<Vec<([u8; 32], BTreeMap<Vec<u8>, Vec<u8>>)>, JsValue> {
        let mut owned = Vec::new();
        for f in feeds.iter() {
            let f = js_sys::Array::from(&f);
            let writer = key32(&js_sys::Uint8Array::new(&f.get(0)).to_vec())?;
            let rows: BTreeMap<Vec<u8>, Vec<u8>> = js_sys::Array::from(&f.get(1))
                .iter()
                .map(|r| {
                    let r = js_sys::Array::from(&r);
                    (js_sys::Uint8Array::new(&r.get(0)).to_vec(), js_sys::Uint8Array::new(&r.get(1)).to_vec())
                })
                .collect();
            owned.push((writer, rows));
        }
        Ok(owned)
    }

    /// MERGE: `feeds` (`feeds_of`). Returns the table's rows `[{ key, value, id }]` (bytes).
    #[wasm_bindgen]
    pub fn merge_feeds(feeds: js_sys::Array) -> Result<js_sys::Array, JsValue> {
        let owned = feeds_of(&feeds)?;
        let refs: Vec<_> = owned.iter().map(|(w, r)| (*w, r)).collect();
        let out = js_sys::Array::new();
        for (k, row) in merge(&refs) {
            let o = js_sys::Object::new();
            js_sys::Reflect::set(&o, &"key".into(), &js_sys::Uint8Array::from(&k[..]).into())?;
            js_sys::Reflect::set(&o, &"value".into(), &js_sys::Uint8Array::from(&row.value[..]).into())?;
            js_sys::Reflect::set(&o, &"id".into(), &JsValue::from(id_hex(row.id)))?;
            out.push(&o);
        }
        Ok(out)
    }

    /// EVIDENCE OF A FEED BEHIND (`named_behind`, the node's too): `feeds` — `[writer, rows, the seq its feed is held at]`
    /// each. Returns `[[writer hex, seq named]]`: each writer whose feed here stands below a step another version names.
    #[wasm_bindgen]
    pub fn named_behind_feeds(feeds: js_sys::Array) -> Result<js_sys::Array, JsValue> {
        let owned = feeds_of(&feeds)?;
        let seqs: Vec<u64> = feeds.iter().map(|f| js_sys::Array::from(&f).get(2).as_f64().unwrap_or(0.0) as u64).collect();
        let refs: Vec<_> = owned.iter().zip(seqs).map(|((w, r), s)| (*w, r, s)).collect();
        let out = js_sys::Array::new();
        for (w, s) in named_behind(&refs) {
            out.push(&[JsValue::from(w.iter().map(|b| format!("{b:02x}")).collect::<String>()), JsValue::from(s as f64)].into_iter().collect::<js_sys::Array>());
        }
        Ok(out)
    }

    /// EVERY VERSION, best first (`ranked`): `[{ key, versions: [{ value (bytes, or null: a delete), id }] }]` — for a
    /// reader that admits versions (`storage`'s `admit`).
    #[wasm_bindgen]
    pub fn ranked_feeds(feeds: js_sys::Array) -> Result<js_sys::Array, JsValue> {
        let owned = feeds_of(&feeds)?;
        let refs: Vec<_> = owned.iter().map(|(w, r)| (*w, r)).collect();
        let out = js_sys::Array::new();
        for (k, vs) in ranked(&refs) {
            let o = js_sys::Object::new();
            js_sys::Reflect::set(&o, &"key".into(), &js_sys::Uint8Array::from(&k[..]).into())?;
            let list = js_sys::Array::new();
            for v in vs {
                let x = js_sys::Object::new();
                let value = v.value.as_ref().map(|b| JsValue::from(js_sys::Uint8Array::from(&b[..]))).unwrap_or(JsValue::NULL);
                js_sys::Reflect::set(&x, &"value".into(), &value)?;
                js_sys::Reflect::set(&x, &"id".into(), &JsValue::from(id_hex(v.id)))?;
                list.push(&x);
            }
            js_sys::Reflect::set(&o, &"versions".into(), &list)?;
            out.push(&o);
        }
        Ok(out)
    }

    /// WHAT A WRITE NAMES (`names`): `current`, the version it goes over, and its value as that writer's feed stores it.
    #[wasm_bindgen]
    pub fn names(writer: &[u8], current: &str, stored: Option<Vec<u8>>) -> Result<String, JsValue> {
        Ok(id_hex(super::names(&key32(writer)?, id_of(current)?, stored.as_deref())))
    }
}

/// WHAT A NEW VERSION BY `me` NAMES as the one it replaces, `current` being the row's now (a delete too). Another writer's:
/// that one. ITS OWN: what its own named — a feed keeps ONE value per key, so the version it replaces is stored nowhere
/// once it is written, and naming it cut the chain there. (12-28, private nodes, every second try of five: one device had
/// written a row twice, another edited it — a chain of 3, shown — and edited it again: its version named the one it had
/// just dropped, a chain of 2, no longer than the first device's, whose OLDER text came back by the higher id.) Named so,
/// a writer's next version stands exactly where its last one stood.
/// `stored`: `current` as its writer's feed stores it.
pub fn names(me: &[u8; 32], current: Id, stored: Option<&[u8]>) -> Id {
    if current.0 != *me {
        return current;
    }
    stored.and_then(open).filter(|v| v.id == current).and_then(|v| v.after).unwrap_or(current)
}

#[cfg(test)]
mod names_tests {
    use super::*;

    const A: [u8; 32] = [0xA; 32];
    const B: [u8; 32] = [0xB; 32];

    /// Two devices edit one row, each several times running, by turns: what is shown is always what was written last,
    /// whichever device has the higher id. `named`: how a write names what it replaces.
    fn last_written_is_shown(named: impl Fn(&[u8; 32], Id, Option<&[u8]>) -> Id) -> bool {
        let mut feeds: [([u8; 32], BTreeMap<Vec<u8>, Vec<u8>>, u64); 2] = [(A, BTreeMap::new(), 0), (B, BTreeMap::new(), 0)];
        let mut all = true;
        for (n, w) in [0, 0, 0, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0].into_iter().enumerate() {
            let best = |feeds: &[([u8; 32], BTreeMap<Vec<u8>, Vec<u8>>, u64); 2]| {
                ranked(&[(A, &feeds[0].1), (B, &feeds[1].1)]).remove(&b"n"[..]).map(|vs| vs[0].clone())
            };
            let now = best(&feeds);
            let (me, rows, seq) = &mut feeds[w];
            *seq += 1;
            let after = now.map(|v| named(me, v.id, rows.get(&b"n"[..]).map(|b| &b[..])));
            // (The fifth is a delete: a version too, and what is written after it is shown.)
            let value = (n != 4).then(|| format!("{n}").into_bytes());
            rows.insert(b"n".to_vec(), envelope((*me, *seq), after, value.as_deref()));
            all &= best(&feeds).is_some_and(|v| v.value == value);
        }
        all
    }

    #[test]
    fn what_was_written_last_is_shown_however_often_each_device_wrote() {
        assert!(last_written_is_shown(names));
        // THE CONTROL: naming one's own dropped version — an older one of the other device comes back.
        assert!(!last_written_is_shown(|_, current, _| current));
    }
}
