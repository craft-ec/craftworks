//! THE NODE ANSWERS HISTORY ASKS (FOUNDATION "Members and keys" (f), R7 — #68 live 11-03): a newcomer whose tables are
//! sealed with an epoch it was never given asks the space's members; a member's NODE answers with every page of its
//! account closed, by the one rule (`rules::history`, the page's too). Its account's inbox, as the node reads it, is
//! opened with the identity's inbox keys (`identity::inbox_open`, the page's `InboxOpen`) ONCE A WAKE-UP, each item
//! once; each ask is kept PENDING — one an asker a space, its newest; the wake-up's history step answers it (`woke` →
//! `answers`) — or, for an asker a round's read lists FIRST, that round (`listed` → `entered`, 11-27): the asker a
//! member now, every epoch the node holds, sealed to the asker's inbox key (its card's) — at most `ANSWERS_A_WAKEUP` a
//! wake-up, the rest carried (the duty budget: 11-25, fx k68-erase).

use crate::upkeep::{id_of, Io};
use craftworks_identity::{self as identity, Host};

/// The asks this member's inbox holds, not yet answered here: `(space hex, asker, bound, at)` — a re-ask (a new `at`)
/// is a new ask — answered here only if its bound was not (`answered_key`).
const PENDING: &[u8] = b"identity_history/pending2/";
/// What this member answered (or found nothing to hand for): each ask's key (`rules::history::done_key`), once.
const DONE: &[u8] = b"identity_history/done/";
/// The inbox's items as last opened here — the keys they were opened with (hashed) and each item's digest: an item
/// opened once is never opened again while those keys stand (11-25, fx k68-erase: every change of the inbox opened
/// EVERY item again — 9 asks arriving one by one, 45 openings).
/// (`seen3`, G2c 4a circles: every item opened once more, so the follow/cred notices opened before are kept.)
const SEEN: &[u8] = b"identity_history/seen3/";
/// AT MOST this many answers a wake-up (FOUNDATION §3 R7, the duty budget): the rest stay pending — carried, never
/// dropped — and are answered at the next (each answer is a PUT through the door: its GET of the asker's inbox, its
/// PUT, and their answers' runs).
pub const ANSWERS_A_WAKEUP: usize = 3;

type Seen = ([u8; 32], Vec<[u8; 8]>);
fn digest(item: &[u8]) -> [u8; 8] {
    blake3::hash(item).as_bytes()[..8].try_into().expect("8 bytes")
}

type Pending = Vec<(String, String, u64, u64)>;
fn pending<H: Host>(h: &H, m: &[u8; 32]) -> Pending {
    h.get_secret(&[PENDING, &m[..]].concat()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
/// Every ask kept pending here, of every account.
pub fn asks_pending<H: Host>(h: &H) -> Pending {
    identity::upkeep_members(h).iter().flat_map(|m| pending(h, m)).collect()
}
fn set_pending<H: Host>(h: &mut H, m: &[u8; 32], p: &Pending) {
    h.set_secret(&[PENDING, &m[..]].concat(), &bincode::serialize(p).expect("a list encodes"));
}
fn done<H: Host>(h: &H, m: &[u8; 32]) -> Vec<String> {
    h.get_secret(&[DONE, &m[..]].concat()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
fn set_done<H: Host>(h: &mut H, m: &[u8; 32], key: String) {
    let mut d = done(h, m);
    if !d.contains(&key) {
        d.push(key);
        h.set_secret(&[DONE, &m[..]].concat(), &bincode::serialize(&d).expect("a list encodes"));
    }
}
/// AN ASKER's ASK OF A BOUND ANSWERED HERE — whatever its `at` (owner 12-22: "answer each asker's ask once"): its re-asks
/// of that bound, while the answer is held to go out or once it went, are not answered again. A refused answer
/// (`answer_refused`) takes the mark back. (Measured 12-22, the cost gate's burst of 9: opened at arrival, every re-ask
/// of an asker answered before was sealed and PUT again — the listed askers answered by wake-up 7, against 4 opened at
/// the wake-up.)
fn answered_key(space: &str, from: &str, below: u64) -> String {
    format!("answered:{space}|{from}|{below}")
}
/// …AND WHICH KEYS an asker was handed here (the same mark, by the epochs of the answer: taken back with it).
fn same_key(space: &str, from: &str, held: &[(u64, [u8; 32])]) -> String {
    let all: Vec<u64> = held.iter().map(|(e, _)| *e).collect();
    format!("answered:{space}|{from}|={}", identity::hex(&blake3::hash(&bincode::serialize(&all).expect("numbers encode")).as_bytes()[..8]))
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (12-29): the same keys handed again for each bound.
    pub(crate) static SAME_AGAIN: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
fn same_again() -> bool {
    #[cfg(test)]
    return SAME_AGAIN.with(|f| f.get());
    #[cfg(not(test))]
    false
}
fn answered_once(d: &[String], a: &craftworks_rules::history::Ask) -> bool {
    #[cfg(test)]
    if REANSWER.with(|f| f.get()) {
        return false;
    }
    d.contains(&answered_key(&a.space, &a.from, a.below))
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (a96c5da): every re-ask (a new `at`) answered again.
    pub(crate) static REANSWER: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// A HISTORY ANSWER's PUT REFUSED (`id`, an asker's inbox bag): its asker's answered marks taken back — its next re-ask
/// answered again.
pub fn answer_refused<H: Host>(h: &mut H, bag_hash: &[u8; 32], id: &[u8; 32]) {
    for m in identity::upkeep_members(h) {
        let d = done(h, &m);
        let keep: Vec<String> = d.iter().filter(|k| {
            let Some(from) = k.strip_prefix("answered:").and_then(|r| r.split('|').nth(1)) else { return true };
            craftworks_account::did_bytes(from).is_none_or(|to| id_of(bag_hash, &identity::inbox_address(&to)) != *id)
        }).cloned().collect();
        if keep.len() != d.len() {
            h.set_secret(&[DONE, &m[..]].concat(), &bincode::serialize(&keep).expect("a list encodes"));
        }
    }
}
fn ask_of(space: &str, from: &str, below: u64, at: u64) -> craftworks_rules::history::Ask {
    craftworks_rules::history::Ask { space: space.to_string(), from: from.to_string(), below, at }
}

/// THE ACCOUNT's INBOX as the node read it (`id`, the bag contract; `state`, its state): the member whose inbox it is,
/// its NEW items opened, each history ask not answered yet kept pending. Each new asker's (member, space) that what the
/// node keeps cannot answer: its space's keys round is begun (the caller marks it).
pub fn inbox<H: Host>(h: &mut H, bag_hash: &[u8; 32], id: &[u8; 32], state: &[u8]) -> Vec<([u8; 32], [u8; 32])> {
    let Some((m, did)) = identity::upkeep_members(h).into_iter().find_map(|m| {
        let (did, _) = identity::upkeep_account(h, &m)?;
        (id_of(bag_hash, &identity::inbox_address(&did)) == *id).then_some((m, did))
    }) else {
        return Vec::new();
    };
    let address = identity::inbox_address(&did);
    // EACH ITEM OPENED ONCE — while the keys it opens with stand (an item sealed to a key not held yet opens once the key
    // arrives: a new key, every item opened again) — R7, an idle account costs nothing (11-04, v457's chain on fx: its 14
    // history asks, each answered long before, opened again on every wake-up) and a burst costs what arrived (11-25, fx
    // k68-erase: 9 asks arriving one by one opened 45 items).
    let mut keys_now = blake3::Hasher::new();
    if let Some((k, old)) = identity::inbox_keys_tried(h, &m) {
        keys_now.update(&k).update(&(old as u64).to_le_bytes());
    }
    let keys_now = *keys_now.finalize().as_bytes();
    let seen_key = [SEEN, &m[..]].concat();
    let seen: Seen = h.get_secret(&seen_key).and_then(|b| bincode::deserialize(&b).ok()).filter(|(k, _): &Seen| *k == keys_now).unwrap_or((keys_now, Vec::new()));
    let Some(items) = craftworks_bag_contract::read(&address, state) else { return Vec::new() };
    let now: Vec<[u8; 8]> = items.iter().map(|i| digest(i)).collect();
    let fresh: Vec<(usize, Vec<u8>)> = items.iter().enumerate().filter(|(i, _)| !seen.1.contains(&now[*i])).map(|(i, it)| (i, craftworks_bag_contract::payload(it).to_vec())).collect();
    if fresh.is_empty() {
        return Vec::new();
    }
    // (What is kept: the items in the inbox now — one gone is forgotten.)
    h.set_secret(&seen_key, &bincode::serialize(&(keys_now, now)).expect("digests encode"));
    let payloads: Vec<Vec<u8>> = fresh.iter().map(|(_, b)| b.clone()).collect();
    let (mut p, d) = (pending(h, &m), done(h, &m));
    let p0 = p.clone();
    let mut new: Vec<([u8; 32], [u8; 32])> = Vec::new();
    let opened_all = identity::inbox_open(h, &m, &payloads);
    // (THE TRACE — 11-03, k68 v2: the node read C's inbox, 572 B, holding a history answer, and kept nothing; nothing said
    // whether an item opened. Each NEW item: opened, or not — with the keys tried; an ask, whose and for what — 11-25:
    // "kind history-ask" alone left unknown whose asks sat pending.)
    let keys = match identity::inbox_keys_tried(h, &m) {
        Some((k, old)) => format!("inbox key {} (+{old} replaced)", &identity::hex(&k)[..8]),
        None => "NO data key held here: nothing opens".to_string(),
    };
    let mut trace = vec![format!("inbox [{}]: {} item(s), {} new, {keys}", &identity::hex(&address)[..8], items.len(), fresh.len())];
    for ((i, b), o) in fresh.iter().zip(&opened_all) {
        let v = o.as_ref().and_then(|o| serde_json::from_slice::<serde_json::Value>(o).ok());
        trace.push(match (o, v.as_ref().and_then(craftworks_rules::history::ask)) {
            (Some(_), Some(a)) => format!("inbox item {i} ({}B): opened, history-ask [{}] from {} bound {} at {}", b.len(), a.space.get(..12).unwrap_or(""), a.from.get(12..20).unwrap_or(&a.from), a.below, a.at),
            (Some(_), None) => format!("inbox item {i} ({}B): opened, kind {}", b.len(), v.as_ref().and_then(|v| v["kind"].as_str().map(str::to_string)).unwrap_or("?".into())),
            (None, _) => format!("inbox item {i} ({}B): NOT opened with {keys}", b.len()),
        });
    }
    identity::upkeep_trace(h, &trace);
    let mut circles = false;
    let mut trace_pending: Vec<String> = Vec::new();
    for opened in opened_all.into_iter().flatten() {
        let Ok(v) = serde_json::from_slice::<serde_json::Value>(&opened) else { continue };
        // A SOCIAL NOTICE (a follow, a credential handed, a friend made): kept, and the account's own round owed now
        // (`circles`).
        if crate::circles::noticed(h, &m, &v) {
            circles = true;
            continue;
        }
        // A HISTORY ANSWER TO THIS ACCOUNT, kept by its node (R7 — the page reads its inbox only from the copy it
        // holds, and a copy the node got fresh is not pushed to it: 11-03, k68 live, the answer sat in the inbox
        // unread). Each epoch of a space this account is in held for reading — never one held already replaced — and
        // said (`history-received`): the page reads its tables again.
        if v["kind"] == "history" {
            kept_history(h, &m, &v);
            continue;
        }
        let Some(a) = craftworks_rules::history::ask(&v) else { continue };
        take_ask(h, bag_hash, &m, &v, &a, &d, &mut p, &mut new, &mut trace_pending, true);
    }
    if p != p0 {
        set_pending(h, &m, &p);
    }
    identity::upkeep_trace(h, &trace_pending);
    if circles {
        crate::rekey_round::circles_now(h, &m);
    }
    new
}

/// AN ASK TAKEN — from the inbox (`inbox`) or the space's work list (`work_asks`): kept pending (one an asker a space,
/// its newest), its space's round begun when what is kept cannot answer it (`new`).
#[allow(clippy::too_many_arguments)]
fn take_ask<H: Host>(h: &mut H, bag_hash: &[u8; 32], m: &[u8; 32], v: &serde_json::Value, a: &craftworks_rules::history::Ask, d: &[String], p: &mut Pending, new: &mut Vec<([u8; 32], [u8; 32])>, trace_pending: &mut Vec<String>, say: bool) {
    if d.contains(&craftworks_rules::history::done_key(&a)) {
        if say {
            trace_pending.push(format!("history [{}]: {}'s ask (bound {}) — answered here already (its done kept): not again", a.space.get(..12).unwrap_or(""), a.from.get(12..20).unwrap_or(&a.from), a.below));
        }
        return;
    }
    if v["again"] != true && answered_once(&d, &a) {
        trace_pending.push(format!("history [{}]: {}'s re-ask (bound {}) read at run clock {} — answered here before: not again", a.space.get(..12).unwrap_or(""), a.from.get(12..20).unwrap_or(&a.from), a.below, crate::door::now_ms()));
        return;
    }
    // AN ASKER NEITHER THE LIST AS KEPT HERE NOR THE WRITERS BAG AS READ HERE NAMES (VERSIONED COPIES of a bag, G2c
    // 3c/3d.7): a self-joiner lists its device in the space's writers bag BEFORE it asks, so a bag read here without
    // it is behind — its `join` act, in its own feed, is never read and it is never placed. Its listing read from
    // its copy V(bag, device), the device its ask names (`w`), on the first ask and each re-ask while it lacks it;
    // taken, the rounds that read the bag begin again. (12-11, probes106 k92-react: B's listing pushed from fy
    // at 15:59:26 reached fx's copy at 16:04:21; A's node opened B's ask and 3 re-asks at w224–w228 and judged
    // "listed 23x3CWQN" from the stale copy each time — B placed at 16:07, past CROSS_DEVICE_MS.)
    if let Some((sp, w)) = identity::unhex32(&a.space).zip(v["w"].as_str().and_then(identity::unhex32)) {
        // (Only a space this account is in — its mandate: an ask naming any other wants nothing.)
        let mandated = identity::upkeep_mandate(h, m).is_some_and(|(_, s)| s.iter().any(|x| x.space == sp));
        if mandated && !crate::upkeep::roster_kept(h, m, &sp).contains(&a.from) && !crate::upkeep::bag_named(h, m, &sp).contains(&a.from) {
            let address = crate::table::sealed_bag_address(&sp, "writers");
            let x = id_of(bag_hash, &address);
            crate::versioned::want_element_decides(h, &x, craftworks_account::versioned::Kind::Writers, &[&address[..], &sp[..]].concat(), false, &w, "an asker the list and the bag do not name: its ask names its device");
        }
    }
    // ONE PENDING ASK AN ASKER A SPACE — its newest (the highest bound, then the latest `at`): a re-ask REPLACES the
    // one it follows, never queues beside it, so a burst of re-asks costs one answer (R7: answered once a wake-up,
    // by the newest — it holds every epoch a lower bound asked for; a bound answered here not again, `answered_once`).
    match p.iter().position(|(s, f, ..)| *s == a.space && *f == a.from) {
        Some(i) if (p[i].2, p[i].3) >= (a.below, a.at) => {
            if say {
                trace_pending.push(format!("history [{}]: {}'s ask (bound {}) — already pending here (bound {}): answered with it", a.space.get(..12).unwrap_or(""), a.from.get(12..20).unwrap_or(&a.from), a.below, p[i].2));
            }
            return;
        }
        // (A re-ask of one already pending: its round was begun for the first — a change to the list begins it
        // again by its own input, never the re-ask.)
        Some(i) => {
            trace_pending.push(format!("history [{}]: {}'s re-ask (bound {}) read at run clock {} — replaces its pending ask (bound {}), answered with it", a.space.get(..12).unwrap_or(""), a.from.get(12..20).unwrap_or(&a.from), a.below, crate::door::now_ms(), p[i].2));
            p[i] = (a.space.clone(), a.from.clone(), a.below, a.at);
            return;
        }
        None => p.push((a.space.clone(), a.from.clone(), a.below, a.at)),
    }
    // (Its space's keys round begun only when what the node keeps cannot answer it — the asker not on the list as
    // last read whole, or its inbox key not read: the round's read widens both. Kept, the wake-up's history step
    // answers it with no round — 11-25: every ask began one.)
    let Some(sp) = identity::unhex32(&a.space) else { return };
    let listed = crate::upkeep::roster_kept(h, m, &sp).contains(&a.from);
    let keyed = crate::upkeep::keys_round::inbox_keys_kept(h, m, &sp).iter().any(|(d, _)| *d == a.from);
    // (READ, NOT ANSWERED IN THIS RUN — said with the run's own clock (`door::now_ms`; a trace line's `t` is the last
    // wake-up's) and why: 12-22, k68 p4, A read B's first ask and answered only its second, a minute on, and nothing
    // said when the first was read or what it waited on.)
    let why = match (listed, keyed) {
        (true, true) => "answerable from what is kept: answered after it in this run, within the caps (`answer_pending`)".to_string(),
        (l, k) => format!("its space's round begun ({}{})", if l { "" } else { "the asker not on the list kept here; " }, if k { "" } else { "its inbox key not read here" }),
    };
    trace_pending.push(format!("history [{}]: {}'s ask (bound {}) read at run clock {} — not answered in this run: {why}", a.space.get(..12).unwrap_or(""), a.from.get(12..20).unwrap_or(&a.from), a.below, crate::door::now_ms()));
    if !(listed && keyed) && !new.contains(&(*m, sp)) {
        new.push((*m, sp));
    }
}

// ---- THE SPACE's WORK LIST (FOUNDATION §3 "Work lists"): history asks and admits posted there, not to named inboxes ----

/// The work-list items this member TOOK as asks: `(space hex, asker, bound, item id)` — its answer closes the item.
const WORK_ASKS: &[u8] = b"identity_history/work-asks/";
type WorkAsks = Vec<(String, String, u64, [u8; 32])>;
fn work_asks<H: Host>(h: &H, m: &[u8; 32]) -> WorkAsks {
    h.get_secret(&[WORK_ASKS, &m[..]].concat()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
/// A history ask's item (`kind` "history-ask", `target` "<asker>|<bound>|<its device, hex>"): the same ask, the same item.
pub fn ask_item(from: &str, below: u64, w: Option<&[u8; 32]>) -> crate::work::Item {
    crate::work::Item::new("history-ask", &format!("{from}|{below}|{}", w.map(identity::hex).unwrap_or_default()), &[])
}
/// The same ask made again, its `n`-th time, no answer to it having come (`…|<n>`): an item of its own.
pub fn ask_again_item(from: &str, below: u64, w: Option<&[u8; 32]>, n: u32) -> crate::work::Item {
    let first = ask_item(from, below, w);
    crate::work::Item::new(&first.kind, &format!("{}|{n}", first.target), &[])
}
/// An admit's item (`kind` "admit", `target` "<asker>|<its device, hex>") — the joiner's page posts it as it lists itself.
pub fn admit_item(from: &str, w: &[u8; 32]) -> crate::work::Item {
    crate::work::Item::new("admit", &format!("{from}|{}", identity::hex(w)), &[])
}
/// THE DONE of `item`, posted once by this member, sealed at the newest epoch it holds (`work::post_sealed`).
fn post_done<H: Host>(h: &mut H, m: &[u8; 32], space: &[u8; 32], item: [u8; 32], result: [u8; 32], gave: Vec<u64>) -> Option<Io> {
    let io = crate::work::post_sealed(h, m, space, vec![crate::work::Entry::Done { item, result, gave }])?;
    identity::upkeep_trace(h, &[format!("work list [{}]: item {} done here", &identity::hex(space)[..12], &identity::hex(item)[..8])]);
    Some(io)
}
/// WHETHER AN ASK's `target` ("<asker>|<bound>|<its device>…") IS THIS NODE's OWN: this account's, and this device's —
/// or naming none (never taken here: the asker cannot answer itself; live k68 on d068372, B's node took its own ask
/// and began its space's round for it).
fn asked_here(target: &str, me: &str, mine: Option<&str>) -> bool {
    #[cfg(test)]
    if OWN_ACCOUNT_SKIPPED.with(|f| f.get()) {
        return target.split('|').next() == Some(me);
    }
    let mut t = target.split('|');
    t.next() == Some(me) && t.nth(1).filter(|w| !w.is_empty()).is_none_or(|w| mine.is_none_or(|x| x == w))
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (d4406eef's rule): an ask of this account's OTHER device never taken.
    pub(crate) static OWN_ACCOUNT_SKIPPED: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// THE SPACE's WORK LIST AS READ (`work::taken`): each open HISTORY ASK taken as an inbox's is (`take_ask`); an ask a
/// done names — another member answered it with all this one holds (`Listed::covered`) — dropped; each open ADMIT whose asker the list kept here names, closed.
/// What goes out (dones).
/// `say`: the list moved since it was last read here — every item NOT TAKEN is said, with why (once a change).
pub fn work_listed<H: Host>(h: &mut H, m: &[u8; 32], space: &[u8; 32], l: &crate::work::Listed, say: bool) -> Vec<Io> {
    let Some(bag_hash) = crate::rekey_round::Held::of(h).map(|x| x.bag) else { return Vec::new() };
    let sp = identity::hex(space);
    let (mut p, d) = (pending(h, m), done(h, m));
    let p0 = p.clone();
    let mut asks = work_asks(h, m);
    let a0 = asks.len();
    let mut new = Vec::new();
    let mut trace = Vec::new();
    let mut io = Vec::new();
    let roster = crate::upkeep::roster_kept(h, m, space);
    let mine = identity::upkeep_space_writer(h, m).map(|w| identity::hex(&w));
    let me = identity::upkeep_account(h, m).map(|(did, _)| craftworks_account::did(&did));
    // (THE ANSWERS TO THIS ACCOUNT on it, each opened once: kept as its inbox's are.)
    for (id, to, sealed) in &l.answers {
        let key = format!("list-answer:{}", identity::hex(id));
        if me.as_deref() != Some(to.as_str()) || d.contains(&key) {
            continue;
        }
        let Some(v) = identity::inbox_open(h, m, std::slice::from_ref(sealed)).pop().flatten().and_then(|o| serde_json::from_slice::<serde_json::Value>(&o).ok()) else {
            if say {
                trace.push(format!("work list [{}]: an answer to this account does not open with its inbox keys here", &sp[..12]));
            }
            continue;
        };
        set_done(h, m, key);
        if v["kind"] == "history" && v["space"].as_str() == Some(sp.as_str()) {
            kept_history(h, m, &v);
        }
    }
    // (…and each history ask closed with less than this member holds: open to it still.)
    let held = identity::epochs_below(h, m, *space, u64::MAX);
    let bound = |i: &crate::work::Item| i.target.split('|').nth(1).and_then(|b| b.parse::<u64>().ok()).unwrap_or(0);
    let short = l.closed.iter().filter(|(id, i)| i.kind == "history-ask" && !l.covered(id, bound(i), &held));
    for (id, item) in l.open.iter().chain(short) {
        let not_taken = |why: &str| format!("work list [{}]: item {} ({}) not taken — {why}", &sp[..12], &identity::hex(id)[..8], item.kind);
        // (THIS NODE's OWN ASK, by the device it names: its account's OTHER devices answer it as any member's node does — a
        // new device's space whose other members are out or away has no one else.)
        if item.kind == "history-ask" && me.as_deref().is_some_and(|me| asked_here(&item.target, me, mine.as_deref())) {
            if say {
                trace.push(not_taken("this device's own ask"));
            }
            continue;
        }
        let mut t = item.target.split('|');
        match item.kind.as_str() {
            "history-ask" => {
                let (Some(from), Some(below)) = (t.next(), t.next().and_then(|b| b.parse::<u64>().ok())) else {
                    if say {
                        trace.push(not_taken(&format!("its target does not parse ({})", item.target)));
                    }
                    continue;
                };
                let w = t.next().filter(|w| !w.is_empty());
                // (ASKED AGAIN, nothing having come: which re-ask it is — another item, answered into the inbox.)
                let again = t.next().and_then(|n| n.parse::<u64>().ok()).unwrap_or(0);
                let mut v = serde_json::json!({ "kind": "history-ask", "space": sp, "from": from, "below": below, "at": again });
                if let Some(w) = w {
                    v["w"] = w.into();
                }
                let a = ask_of(&sp, from, below, again);
                if again > 0 {
                    v["again"] = true.into();
                }
                if !asks.iter().any(|x| x.3 == *id) {
                    asks.push((sp.clone(), from.to_string(), below, *id));
                }
                take_ask(h, &bag_hash, m, &v, &a, &d, &mut p, &mut new, &mut trace, say);
            }
            "admit" => {
                if t.next().is_some_and(|from| roster.iter().any(|x| x == from)) {
                    // (NOT WHILE DONES HERE ARE UNREAD: a new device, its history still coming, sees every admit others
                    // closed as open and closes each again, one write each — 12-27, the likely cause of Wren's refused writes.)
                    if l.unread {
                        continue;
                    }
                    io.extend(post_done(h, m, space, *id, *blake3::hash(item.target.as_bytes()).as_bytes(), Vec::new()));
                } else if !new.contains(&(*m, *space)) {
                    new.push((*m, *space));
                }
            }
            crate::upkeep::keys_round::STEP_ITEM => {
                if let (Err(why), true) = (crate::upkeep::keys_round::step_named(h, space, &item.target), say) {
                    trace.push(not_taken(why));
                }
            }
            k if say => trace.push(not_taken(&format!("no work of kind {k} is done here"))),
            _ => {}
        }
    }
    // (ANSWERED BY ANOTHER MEMBER — its done read: the ask dropped here.)
    let gone: Vec<(String, String, u64)> = asks.iter().filter(|x| x.0 == sp && l.covered(&x.3, x.2, &held)).map(|x| (x.0.clone(), x.1.clone(), x.2)).collect();
    if !gone.is_empty() {
        p.retain(|(s, f, b, _)| !gone.iter().any(|(gs, gf, gb)| gs == s && gf == f && gb == b));
        asks.retain(|x| x.0 != sp || !l.covered(&x.3, x.2, &held));
        trace.push(format!("work list [{}]: {} ask(s) answered by another member — dropped here", &sp[..12], gone.len()));
    }
    if p != p0 {
        set_pending(h, m, &p);
    }
    if asks.len() != a0 || !gone.is_empty() {
        h.set_secret(&[WORK_ASKS, &m[..]].concat(), &bincode::serialize(&asks).expect("a list encodes"));
    }
    identity::upkeep_trace(h, &trace);
    if !new.is_empty() {
        crate::upkeep::mark(h, new);
    }
    // (ONE WRITE, however many: freenet refuses a contract's writes past 60 a minute from a background run.)
    crate::work::one_put(&crate::work::list_address(space), io)
}

/// A history answer in this account's inbox, kept: its space's epochs not held here yet, held for reading — for a space
/// this account is in (its mandate) — once each answer (`history-kept:<space>|<from>|<at>`, the page's key).
fn kept_history<H: Host>(h: &mut H, m: &[u8; 32], v: &serde_json::Value) {
    #[cfg(test)]
    if NO_KEEP.with(|f| f.get()) {
        return;
    }
    let (Some(sp), Some(epochs)) = (v["space"].as_str().and_then(identity::unhex32), v["epochs"].as_array()) else {
        identity::upkeep_trace(h, &["history answer: no space or epochs in it".to_string()]);
        return;
    };
    let key = format!("history-kept:{}|{}|{}", identity::hex(sp), v["from"].as_str().unwrap_or(""), v["at"]);
    let head = format!("history answer [{}] from {} at {}", &identity::hex(sp)[..12], v["from"].as_str().and_then(|f| f.get(12..20)).unwrap_or("?"), v["at"]);
    if done(h, m).contains(&key) {
        identity::upkeep_trace(h, &[format!("{head}: kept before")]);
        return;
    }
    if !identity::upkeep_mandate(h, m).is_some_and(|(_, spaces)| spaces.iter().any(|x| x.space == sp)) {
        identity::upkeep_trace(h, &[format!("{head}: its space is NOT in this member's mandate — kept nowhere")]);
        return;
    }
    let mut n = 0;
    let mut each = Vec::new();
    for e in epochs {
        let (Some(epoch), Some(secret)) = (e[0].as_u64(), e[1].as_str().and_then(identity::unhex32)) else {
            each.push(format!("{e}: unreadable"));
            continue;
        };
        if identity::epoch_secret(h, m, sp, epoch).is_some() {
            each.push(format!("{epoch}: held already"));
        } else if identity::hold_epoch(h, m, Some(sp), epoch, &secret) {
            each.push(format!("{epoch}: held now"));
            n += 1;
        } else {
            each.push(format!("{epoch}: hold REFUSED"));
        }
    }
    identity::upkeep_trace(h, &[format!("{head}: {} epoch(s) — {}", epochs.len(), each.join(", "))]);
    set_done(h, m, key);
    if asking(h, m, &sp).is_some() {
        h.set_secret(&[HEARD, &m[..], &sp[..]].concat(), b"1");
    }
    // (ITS OWN ASK ANSWERED WITH NOTHING NEW by another account: asked no more — `ask`. An answer bringing epochs not held
    // here keeps it asked at its next re-ask: its answerer may not have read every generation below the bound yet — a
    // member's node answers from what it KEEPS at its wake-up, before its keys round reads (G2c phase 2, sim `enter`: the
    // owner's node back after an absence answered with the generations it held before it).)
    let me = identity::upkeep_account(h, m).map(|(d, _)| craftworks_account::did(&d));
    if n == 0 && !epochs.is_empty() && v["from"].as_str() != me.as_deref() {
        let k = asking_key(m, &sp);
        if h.get_secret(&k).is_some_and(|b| !b.is_empty()) {
            h.set_secret(&k, &[]);
        }
    }
    if n > 0 {
        // (Its round, reading with the epochs it began with, read again with these — `upkeep::keys_came`.)
        crate::upkeep::keys_came(h, m, &sp);
        crate::upkeep::followed(h, m, &sp, "history-received",&format!("{n} epoch(s) of its history kept by the node, handed by {}", v["from"].as_str().and_then(|f| f.get(12..20)).unwrap_or("?")));
    }
}

/// THE HISTORY STEP OF A WAKE-UP (FOUNDATION (f), R7 — its OWN step, never riding on the space's keys round: 11-03, k68
/// e1, the keys round stalled on one device lookup and the newcomer's asks sat in the inbox unanswered for the whole
/// run): every pending ask answered from what this node KEEPS — the space's list as it last read it whole
/// (`upkeep::roster_kept`) and each account's inbox key from its card (`keys_round::inbox_keys_kept`); one not on it,
/// or whose key is not read yet, left pending (the keys round's read widens both).
/// At most `ANSWERS_A_WAKEUP` answers in all; the rest carried, pending, oldest first at the next.
pub fn woke<H: Host>(h: &mut H, now_ms: u64) -> Vec<Io> {
    // (THIS NODE's OWN ASKS not answered: asked again — `reasks`; and a space's epoch a page's read found no key for,
    // asked — `gaps`.)
    let mut re = reasks(h, now_ms);
    re.extend(gaps(h, now_ms));
    // (Names still owed — the card not held when the item went out: written now.)
    for m in identity::upkeep_members(h) {
        re.extend(card_step(h, &m));
    }
    let mut io = answer_pending(h, now_ms);
    io.extend(re);
    io
}

/// AN ASK ANSWERED IN THE RUN IT ARRIVES (`node::notified`, the inbox's change): the pending asks answered from what this
/// node keeps — `woke`'s answers, never a wake-up later (owner 12-22: "GET/PUT take seconds; the minutes are ours" —
/// live k68, an ask opened at its node's next tick). Under the same caps: `ANSWERS_A_WAKEUP` and the wake-up period's
/// `duty::CAP`.
pub fn answer_pending<H: Host>(h: &mut H, now_ms: u64) -> Vec<Io> {
    let mut io = Vec::new();
    let mut given = 0;
    for m in identity::upkeep_members(h) {
        let mut spaces: Vec<String> = Vec::new();
        for (s, ..) in pending(h, &m) {
            if !spaces.contains(&s) {
                spaces.push(s);
            }
        }
        for sp in spaces {
            // (Answers counted — a card step naming them, a work list's done are not one.)
            let left = ANSWERS_A_WAKEUP.saturating_sub(given);
            if left == 0 {
                return io;
            }
            let Some(space) = identity::unhex32(&sp) else { continue };
            // (The list as a WHOLE picture last had it — `picture::roster`: answered against nothing else.)
            let roster = crate::picture::roster(h, &m, &space);
            let keys = crate::upkeep::keys_round::inbox_keys_kept(h, &m, &space);
            let (out, n) = answers_by(h, &m, &space, &roster, &keys, now_ms, left, true);
            io.extend(out);
            given += n;
        }
    }
    io
}

/// The askers a space's read LISTED FIRST, each with an ask pending (`listed`, from `upkeep::governance`): answered by
/// that round (`entered`), its run — written only when one is (an admission: R7, an idle space costs nothing).
const ENTERED: &[u8] = b"identity_history/entered/";
fn entered_key(m: &[u8; 32], space: &[u8; 32]) -> Vec<u8> {
    [ENTERED, &m[..], &space[..]].concat()
}
fn entered_kept<H: Host>(h: &H, m: &[u8; 32], space: &[u8; 32]) -> Vec<String> {
    h.get_secret(&entered_key(m, space)).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
/// A read of `space`'s list, whole, that lists `entered` FIRST (not on the list as kept before it): those with an ask
/// pending are this round's to answer (`entered`).
pub(crate) fn listed<H: Host>(h: &mut H, m: &[u8; 32], space: &[u8; 32], entered: &[String]) {
    let sp = identity::hex(space);
    let p = pending(h, m);
    let mut e = entered_kept(h, m, space);
    let n = e.len();
    for d in entered {
        if p.iter().any(|(s, f, ..)| *s == sp && f == d) && !e.contains(d) {
            e.push(d.clone());
        }
    }
    if e.len() != n {
        h.set_secret(&entered_key(m, space), &bincode::serialize(&e).expect("a list encodes"));
    }
}
/// AN ASK ANSWERED BY THE ROUND THAT LISTS ITS ASKER (FOUNDATION "Members and keys" (f) — 11-27, k68-erase on fx, 5 of 5
/// failures: the round that admitted newcomer C ran AFTER its wake-up's history step, so C's answer waited for the
/// next wake-up — and the wake-ups after an admitting round are the ones freenet skips, its duty budget spent by that
/// round; C was answered 3 to 5 min after its join). The askers this round's read listed first (`listed`), with their
/// inbox keys as this read learned them: answered now, at most `ANSWERS_A_WAKEUP`; one not answerable yet (no inbox key
/// read, past the cap) stays pending, the wake-up's history step's. Asks of askers listed before are never this
/// round's: they stay the step's, under its one cap a wake-up (11-26).
pub(crate) fn entered<H: Host>(h: &mut H, m: &[u8; 32], space: &[u8; 32], inbox_keys: &[(String, [u8; 32])], now_ms: u64) -> Vec<Io> {
    // (Those a WHOLE picture listed first — `picture::entered`, the one judge's.)
    let e = crate::picture::entered(h, m, space);
    if e.dids().is_empty() {
        return Vec::new();
    }
    answers_by(h, m, space, &e, inbox_keys, now_ms, ANSWERS_A_WAKEUP, false).0
}
/// The askers a whole read listed first, TAKEN (`picture::entered` wraps them: only a whole picture lists).
pub(crate) fn take_entered<H: Host>(h: &mut H, m: &[u8; 32], space: &[u8; 32]) -> Vec<String> {
    let e = entered_kept(h, m, space);
    if !e.is_empty() {
        h.set_secret(&entered_key(m, space), &bincode::serialize(&Vec::<String>::new()).expect("a list encodes"));
    }
    e
}

/// EVERY MEMBER's NODE ANSWERS A HISTORY ASK AT ONCE (owner 12-20: no single-node dependence — FOUNDATION "NOTHING A
/// NEWCOMER's PLACEMENT NEEDS WAITS ON ONE NODE"): an answer hands the epochs its node holds, the same secret for an
/// epoch whoever hands it, and the asker keeps each epoch once (`kept_history`: "held already") — so answers from every
/// node converge, and none waits on another's rank. (Before, 12-10 to 12-20: a FIRST RESPONDER — the members ranked for
/// each ask, the k-th answering only after `k × 45 s` — kept here only as the test's control, `RANKED`.)
#[cfg(test)]
pub const ANSWER_TAKEOVER_MS: u64 = 45_000;
#[cfg(test)]
const FIRST: &[u8] = b"identity_history/first/";
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (the first-responder rule, 12-10 to 12-20): the k-th ranked member answers after `k × 45 s`.
    pub(crate) static RANKED: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
#[cfg(test)]
fn first_responder<H: Host>(h: &mut H, member: &[u8; 32], me: &str, roster: &crate::picture::Roster, a: &craftworks_rules::history::Ask, now_ms: u64) -> bool {
    if !RANKED.with(|f| f.get()) {
        return true;
    }
    let asking: Vec<String> = pending(h, member).into_iter().filter(|(s, ..)| *s == a.space).map(|(_, f, ..)| f).collect();
    let others: Vec<String> = roster.dids().iter().filter(|d| **d != a.from && !asking.contains(d)).cloned().collect();
    let turn = craftworks_rules::admission::turn(&format!("history:{}|{}", a.space, a.from), &others, me);
    if turn <= 0 {
        return true;
    }
    let key = [FIRST, &member[..]].concat();
    let mut first: Vec<(String, String, u64)> = h.get_secret(&key).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let since = match first.iter().find(|(s, f, _)| *s == a.space && *f == a.from) {
        Some(x) => x.2,
        None => {
            first.push((a.space.clone(), a.from.clone(), now_ms));
            h.set_secret(&key, &bincode::serialize(&first).expect("a list encodes"));
            now_ms
        }
    };
    now_ms.saturating_sub(since) >= turn as u64 * ANSWER_TAKEOVER_MS
}
#[cfg(not(test))]
fn first_responder<H: Host>(_: &mut H, _: &[u8; 32], _: &str, _: &crate::picture::Roster, _: &craftworks_rules::history::Ask, _: u64) -> bool {
    true
}

/// WHY AN ASK STAYS PENDING, said once per change (12-13, live k90-kick-closed run 1 on d547f8c: A's node opened C's
/// asks at w192–w195 and answered B's each wake-up, C's only at w196 — no line said which rule held C's: not on the
/// list kept here, its inbox key not read, a rank's wait, the cap). `(space, asker)` → the reason last said.
const LEFT: &[u8] = b"identity_history/left/";
/// THE ASKERS WAITING ON THEIR INBOX KEY here (an ask of a listed member left pending "its inbox key not read here"),
/// per member and space — kept bounded (the newest 32): what `card_without_inbox` reads a card again for.
const WANTS_INBOX: &[u8] = b"identity_history/wants-inbox/";
fn wants_inbox<H: Host>(h: &mut H, m: &[u8; 32], space: &[u8; 32], from: &str) {
    let key = [WANTS_INBOX, &m[..], &space[..]].concat();
    let mut w: Vec<String> = h.get_secret(&key).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    if w.iter().any(|x| x == from) {
        return;
    }
    if w.len() >= 32 {
        w.remove(0);
    }
    w.push(from.to_string());
    h.set_secret(&key, &bincode::serialize(&w).expect("a list encodes"));
}
/// AN ASKER's CARD READ WITHOUT ITS INBOX KEY, ITS ASK WAITING ON IT: the copy that read so LET GO (`door::written`) and
/// the space's round run again (`picture::stale_again`) — ONCE A WAKE-UP per card and seq. A card's copy held from a
/// page's word with no subscription is answered from that copy while a page is open, and nothing notifies it (`door`
/// `issue`); its inbox row, written by its page after the copy was taken, was never read. (Live k90-kick-closed run 4,
/// 12-13, fz: A's node read C's card "from its copies" w25–w31, C's member on it, no inbox key; C's history ask left
/// pending "its inbox key not read here" from w27 to w31 while C's card named it since seq 4 — C placed past
/// CROSS_DEVICE_MS.) Nothing is read for a member whose ask does not wait on it, nor for a key already kept.
pub(crate) fn card_without_inbox<H: Host>(h: &mut H, m: &[u8; 32], space: &[u8; 32], cards: &[(String, [u8; 32], u64)], keys: &[(String, [u8; 32])]) {
    #[cfg(test)]
    if NO_INBOX_REREAD.with(|f| f.get()) {
        return;
    }
    if cards.is_empty() {
        return;
    }
    let wants: Vec<String> = h.get_secret(&[WANTS_INBOX, &m[..], &space[..]].concat()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let now = identity::upkeep_wakeups(h);
    let key = [INBOX_REREAD, &m[..], &space[..]].concat();
    let mut done: Vec<(String, u64, u64)> = h.get_secret(&key).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let n = done.len();
    let sp = identity::hex(space);
    let mut again = false;
    for (did, id, seq) in cards {
        if !wants.contains(did) || keys.iter().any(|(d, _)| d == did) || done.iter().any(|(d, s, w)| d == did && s == seq && *w == now) {
            continue;
        }
        done.retain(|(d, ..)| d != did);
        done.push((did.clone(), *seq, now));
        crate::door::written(h, id);
        again = true;
        identity::upkeep_trace(h, &[format!("history [{}]: {}'s ask waits on its inbox key; its card read at seq {seq} names none — that copy let go, read again", &sp[..12], did.get(12..20).unwrap_or(did))]);
    }
    if done.len() != n || again {
        while done.len() > 32 {
            done.remove(0);
        }
        h.set_secret(&key, &bincode::serialize(&done).expect("a list encodes"));
    }
    if again {
        crate::picture::stale_again(h, m, space);
    }
}
const INBOX_REREAD: &[u8] = b"identity_history/inbox-reread/";

fn left_pending<H: Host>(h: &mut H, m: &[u8; 32], sp: &str, from: &str, below: u64, why: String) {
    let key = [LEFT, &m[..]].concat();
    let mut said: Vec<(String, String, String)> = h.get_secret(&key).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    if said.iter().any(|(s, f, w)| s == sp && f == from && *w == why) {
        return;
    }
    said.retain(|(s, f, _)| !(s == sp && f == from));
    // (Kept bounded: the newest 64.)
    if said.len() >= 64 {
        said.remove(0);
    }
    said.push((sp.to_string(), from.to_string(), why.clone()));
    h.set_secret(&key, &bincode::serialize(&said).expect("a list encodes"));
    identity::upkeep_trace(h, &[format!("history [{}]: {}'s ask (bound {below}) left pending — {why}", sp.get(..12).unwrap_or(sp), from.get(12..20).unwrap_or(from))]);
}

/// THE ANSWERS this member's node owes for `space`, from its keys round (`listed`: the space's list now; `inbox_keys`:
/// each account's inbox key, from its card): each pending ask of a member now answered with every epoch held (past its
/// bound too) — once; an ask of one not listed, one whose asker's inbox key is not read yet, or with no randomness drawn
/// yet, left pending (judged again each round). At most `limit` answers; past it, left pending — carried, in order.
pub fn answers<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], roster: &crate::picture::Roster, inbox_keys: &[(String, [u8; 32])], now_ms: u64, limit: usize) -> Vec<Io> {
    answers_by(h, member, space, roster, inbox_keys, now_ms, limit, true).0
}
/// `answers`, and how many were given; `ranked`: the test's control of the first-responder rule (`first_responder`, `RANKED`) applies — never to
/// the ADMITTING round's (`entered`: the newcomer it lists first is answered in its run — 11-27).
#[allow(clippy::too_many_arguments)]
fn answers_by<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], roster: &crate::picture::Roster, inbox_keys: &[(String, [u8; 32])], now_ms: u64, limit: usize, ranked: bool) -> (Vec<Io>, usize) {
    #[cfg(test)]
    if NO_ANSWER.with(|f| f.get()) {
        return (Vec::new(), 0);
    }
    // (…and no more than the wake-up's cap leaves room for, `duty::CAP`: an answer past it stays pending, SEALED AGAIN
    // by a later wake-up from what is kept — never held as a PUT.)
    let limit = limit.min(crate::duty::room(h));
    let sp = identity::hex(space);
    let p = pending(h, member);
    if !p.iter().any(|(s, ..)| *s == sp) {
        return (Vec::new(), 0);
    }
    let Some((did, _)) = identity::upkeep_account(h, member) else { return (Vec::new(), 0) };
    let me = craftworks_account::did(&did);
    let mut keep: Pending = Vec::new();
    let mut io = Vec::new();
    let mut given = 0;
    // (An asker's asks of this space answered ONCE a round, by its NEWEST — the highest bound, then the latest `at`: it
    // holds every epoch a lower one asked for; the others done with it. 11-03 fx: two answered in one round carried one
    // `at`, and the asker kept one of them once: `history-kept:<space>|<from>|<at>`. A re-ask — a new `at` — of a bound
    // answered here is not answered again: `answered_once`.)
    let newest = |from: &str| p.iter().filter(|(s, f, ..)| *s == sp && f == from).map(|(_, _, b, t)| (*b, *t)).max().unwrap_or((0, 0));
    for (s, from, below, at) in p.clone() {
        if s != sp {
            keep.push((s, from, below, at));
            continue;
        }
        // (One replaced by its asker's newer ask: gone — the newest stands for it. Each inbox item is opened once, so it is
        // never kept again.)
        if (below, at) < newest(&from) {
            if roster.lists(&from) {
                set_done(h, member, craftworks_rules::history::done_key(&ask_of(&s, &from, below, at)));
            }
            continue;
        }
        let a = ask_of(&s, &from, below, at);
        // (THIS NODE's OWN ASK, read back from its own account's inbox: its other devices answer it, never itself — it
        // holds none of what it asks.)
        if from == me && asking(h, member, space).is_some() {
            set_done(h, member, craftworks_rules::history::done_key(&a));
            continue;
        }
        // (Not on the list now: left pending, judged again each round — never answered while it is not.)
        if !roster.lists(&from) {
            let why = format!("not on the list kept here ({} kept: {})", roster.dids().len(), roster.dids().iter().map(|d| d.get(12..20).unwrap_or(d)).collect::<Vec<_>>().join(","));
            left_pending(h, member, &sp, &from, below, why);
            keep.push((s, from, below, at));
            continue;
        }
        // (EVERY MEMBER's NODE AT ONCE — `first_responder`: answers converge, an epoch kept once whoever hands it.)
        if ranked && !first_responder(h, member, &me, roster, &a, now_ms) {
            left_pending(h, member, &sp, &from, below, "another member answers first (its rank's wait)".into());
            keep.push((s, from, below, at));
            continue;
        }
        // (THE CAP: past it, carried to the next wake-up — never dropped.)
        if given >= limit {
            left_pending(h, member, &sp, &from, below, format!("past the cap ({limit} answers this run: `ANSWERS_A_WAKEUP` or the wake-up's `duty::CAP`)"));
            keep.push((s, from, below, at));
            continue;
        }
        let held = identity::epochs_below(h, member, *space, u64::MAX);
        let Some(answer) = craftworks_rules::history::answer(&a, true, &held, &me, now_ms) else {
            set_done(h, member, craftworks_rules::history::done_key(&a));
            continue;
        };
        // (THE SAME KEYS HANDED TO THIS ASKER ALREADY, for another bound of its asks: an answer holds every epoch here,
        // so one more says nothing new — an answer lost is asked for `again`, and a refused one's mark is taken back.
        // 12-29, a space of 203 epochs after its four accounts moved to a new build at once: each page's reads asked bound
        // after bound, every node answered each with the same 16 KB, and their inboxes filled up for good.)
        let same = same_key(&s, &from, &held);
        if at == 0 && !same_again() && done(h, member).contains(&same) {
            set_done(h, member, craftworks_rules::history::done_key(&a));
            identity::upkeep_trace(h, &[format!("history [{}]: {}'s ask (bound {below}) — these {} epoch(s) handed to it already: not again", &sp[..12], from.get(12..20).unwrap_or(&from), held.len())]);
            continue;
        }
        let (Some(key), Some(to)) = (inbox_keys.iter().find(|(d, _)| *d == from).map(|(_, k)| *k), craftworks_account::did_bytes(&from)) else {
            let why = format!("its inbox key not read here ({} key(s) kept: {})", inbox_keys.len(), inbox_keys.iter().map(|(d, _)| d.get(12..20).unwrap_or(d)).collect::<Vec<_>>().join(","));
            left_pending(h, member, &sp, &from, below, why);
            wants_inbox(h, member, space, &from);
            keep.push((s, from, below, at));
            continue;
        };
        let Some(eph) = identity::upkeep_random(h) else {
            left_pending(h, member, &sp, &from, below, "no randomness drawn yet".into());
            keep.push((s, from, below, at));
            continue;
        };
        let sealed = identity::seal_to(&key, answer.to_string().as_bytes(), eph);
        // (The newest of its items this ask stands for.)
        let item = work_asks(h, member).iter().rev().find(|x| x.0 == s && x.1 == from && x.2 <= below).map(|x| x.3);
        // (AN ASK TAKEN OFF THE SPACE's LIST IS ANSWERED ON IT — FOUNDATION §3 "Work lists", 12-23: one write into a
        // contract both nodes follow, with the item's done. Into the asker's inbox it cost this node six operations more:
        // the inbox read and followed, the answer put, its copy put, its name on the card — live k68 on 0d5a12b, the
        // period's 13 spent on them and the read held to the next wake-up, C's keys 52 s late. An ask it says was not
        // answered there (`again`: its `at`), and an answer too long for the list, go to the inbox as before.)
        let on_list = item.filter(|_| at == 0 && sealed.len() <= LIST_ANSWER_MAX && !to_inbox());
        // (ONE WRITE RULE, page `index.drop` and node: a PUT of the bag's item. Neither a PUT accepted nor an UPDATE
        // acknowledged where it was sent is delivered for sure — 11-03, measured, R7 — so delivery is the ASKER's: it
        // asks again while it is not answered; this node answers its bound once (`answered_key`, taken back if the PUT is
        // refused), the other members' nodes the re-ask.)
        if let Some(item) = on_list {
            // (Open-sealed: the asker holds no key of what it asks. What it carries only the asker's inbox key opens.)
            let e = crate::work::Entry::Answer { item, to: from.clone(), sealed: sealed.clone() };
            io.push(crate::work::post(&crate::work::list_address(space), &e, crate::work::Seal::Open(space)));
        } else {
            let address = identity::inbox_address(&to);
            io.push(Io::Put { code: crate::upkeep::Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_account::bags::grind(&address, &sealed)]) });
            // (NAMED where the asker reads — its first answer from here, and copied: `owe`, `card_step`.)
            if let Some(x) = io.last().cloned() {
                owe(h, member, space, &x);
            }
        }
        given += 1;
        set_done(h, member, craftworks_rules::history::done_key(&a));
        set_done(h, member, answered_key(&s, &from, below));
        set_done(h, member, same);
        // (Its work-list item closed: the other members skip it — `work_listed`.)
        if let Some(item) = item {
            // (Its result: the generations handed — two nodes that hand the same post one done.)
            let gave: Vec<u64> = held.iter().map(|(e, _)| *e).collect();
            let result = *blake3::hash(&bincode::serialize(&gave).expect("numbers encode")).as_bytes();
            if let Some(d) = post_done(h, member, space, item, result, gave) {
                io.push(d);
            }
        }
        let handed: Vec<String> = answer["epochs"].as_array().map(|e| e.iter().filter_map(|x| x[0].as_u64()).map(|x| x.to_string()).collect()).unwrap_or_default();
        identity::upkeep_trace(h, &[format!("history [{}]: {} epoch(s) [{}] of {} handed to {} (bound {below}), sealed to its inbox key {}", &sp[..12], handed.len(), handed.join(" "), &sp[..12], from.get(12..20).unwrap_or(&from), &identity::hex(&key)[..8])]);
    }
    // (Written only when it changed: an ask left pending — its asker not listed yet — costs nothing a wake-up, R7.)
    if keep != p {
        set_pending(h, member, &keep);
    }
    // (The answers' names, one card step for them all, in this run — `card_step`.)
    io.extend(card_step(h, member));
    (crate::work::one_put(&crate::work::list_address(space), io), given)
}
/// The longest answer (sealed) put on a space's list: about 45 epochs. The list is every member's to read whole.
const LIST_ANSWER_MAX: usize = 4096;
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (0d5a12b's rule): an ask on the list answered into its asker's inbox.
    pub(crate) static TO_INBOX: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
fn to_inbox() -> bool {
    #[cfg(test)]
    return TO_INBOX.with(|f| f.get());
    #[cfg(not(test))]
    false
}

// ---- AN ASK NAMED WHERE ITS ANSWERER READS (VERSIONED COPIES of a bag, G2c 3c/3d.7) ----

/// THE ROW naming an item this account put into another's INBOX, on its own CARD (the account's public tail — what every
/// member's round of every space reads of each listed account, writers bag or not; no new lookup):
/// `inbox/<the inbox's address, hex>/<the item's hash, hex>` → `1` (a key per item). The inbox's owner, reading it, holds
/// that item or reads it from its copy `V(inbox, item)` — a history ask whose push to the owner's node was lost (live k92
/// #3 on 9d8cf1e: B's asks in A's inbox unseen by A's node for 328 s) is answered within a round, never on freenet's
/// heartbeat. (First on the key operations' feed — sim long-feed seed 358 at 1000 seeds: the owner's writers bag lacked
/// the asker, its feed never read, the name unseen; the card is read whatever the bag says.)
pub const ASK_ROW: &str = "inbox/";

/// ITEMS OWED A NAME on this member's card (`member` → `[(the inbox's address, the row's key)]`) — written by
/// `card_step` in the run that puts the item (and at each wake-up while the card is not held), dropped once it holds them; and the inboxes NAMED ONCE
/// (`NAMED_TO`, per space): one item named per inbox is enough — an entry's first ask, the first answer — its copy heals a
/// lost push.
const OWED: &[u8] = b"identity_history/named-owed2/";
const NAMED_TO: &[u8] = b"identity_history/named-to/";
type Owed = Vec<([u8; 32], Vec<u8>)>;
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (85a5de0's rule): an inbox item named nowhere, copied nowhere — healed only by freenet.
    pub(crate) static NO_NAMED: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// A PUT INTO ANOTHER's INBOX (an entry's ask, an answer — `ask`, `answers`) NAMED: its copy `V(inbox, item)` beside it
/// (`versioned::wrote_element`), and — the first to that inbox for this space — its row owed to this member's card
/// (`card_step`, in the same run — G2c 3c/3d.7: an answer's push lost is healed as an ask's — the asker reads the
/// answerer's card).
fn owe<H: Host>(h: &mut H, m: &[u8; 32], space: &[u8; 32], x: &Io) {
    #[cfg(test)]
    if NO_NAMED.with(|f| f.get()) {
        return;
    }
    let Io::Put { code: crate::upkeep::Code::Bag, params, state } = x else { return };
    let Some(bag) = crate::rekey_round::Held::of(h).map(|c| c.bag) else { return };
    let (Ok(address), Some(items)) = (<[u8; 32]>::try_from(params.as_slice()), craftworks_bag_contract::read(params, state)) else { return };
    crate::versioned::wrote_element(h, &id_of(&bag, params), craftworks_account::versioned::Kind::Bag, params, state);
    let to_key = [NAMED_TO, &m[..], &space[..]].concat();
    let mut named_to: Vec<[u8; 32]> = h.get_secret(&to_key).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    if named_to.contains(&address) {
        return;
    }
    named_to.push(address);
    while named_to.len() > 64 {
        named_to.remove(0);
    }
    h.set_secret(&to_key, &bincode::serialize(&named_to).expect("a list encodes"));
    let key = [OWED, &m[..]].concat();
    let mut owed: Owed = h.get_secret(&key).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    for i in items {
        owed.push((address, format!("{ASK_ROW}{}/{}", identity::hex(address), identity::hex(craftworks_bag_contract::hash(params, &i))).into_bytes()));
    }
    h.set_secret(&key, &bincode::serialize(&owed).expect("a list encodes"));
}
/// THE NAMES OWED WRITTEN on this member's CARD — one step, sent in this run (FOUNDATION "A NODE's OWN WRITE GOES OUT IN
/// THE RUN THAT DECIDES IT"): the rows owed (`owe`) its card as this node's door holds it lacks; those it holds let go.
/// Nothing while the card is not held here (asked again at each wake-up — `woke`) or due a flush (its page flushes it).
pub fn card_step<H: Host>(h: &mut H, m: &[u8; 32]) -> Option<Io> {
    let key = [OWED, &m[..]].concat();
    let owed: Owed = h.get_secret(&key).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    if owed.is_empty() {
        return None;
    }
    let (_, data) = identity::upkeep_account(h, m)?;
    let held = crate::rekey_round::Held::of(h)?;
    let data_pub = ed25519_dalek::SigningKey::from_bytes(&data).verifying_key().to_bytes();
    let mut o = craftworks_data::Open::new(held.codes().tail, &data_pub, "card");
    o.public = true;
    // (Its state as held here — a card with a tree (`deep` cards) included: a step adds rows to its pending ones, no
    // block read.)
    // (…CURRENT — `door::held`: a copy held unfollowed and not got lately is read again first, the names written at the
    // wake-up after its answer; a step on a stale card would be refused.)
    let Some(st) = crate::door::held(h, &o.id_bytes()) else {
        return crate::door::held_copy(h, &o.id_bytes()).then(|| Io::Get { id: o.id_bytes(), subscribe: true });
    };
    if !o.absorb(&st) || craftworks_data::flush_due(o.pending_rows(), owed.len()) {
        return None;
    }
    // (UNDER THE WAKE-UP PERIOD's CAP — its step and its versioned copy, two operations that go out together
    // (`versioned::asks`): owed, written in a period with room for both. 12-22, the burst gate: a notification's run
    // signed the card past the cap — its UPDATE queued, its copy's PUT sent, the period at 11.)
    if crate::duty::room(h) < 2 {
        return None;
    }
    let step = o.prepare_rows(&owed.iter().map(|(_, k)| (k.clone(), b"1".to_vec())).collect::<Vec<_>>())?;
    match crate::write::signed_with(h, m, &mut o, step, identity::upkeep_sign_channel) {
        Ok(io) => {
            // (Sent: let go — a re-ask is asked again, and the entry's own step names its asks too: `named`.)
            h.set_secret(&key, &[]);
            identity::upkeep_trace(h, &[format!("history: {} put(s) into others' inboxes named on this account's card (seq {})", owed.len(), o.seq())]);
            Some(io)
        }
        Err(why) => {
            identity::upkeep_trace(h, &[format!("history: puts into others' inboxes NOT named on this account's card: {why}")]);
            None
        }
    }
}

/// AN ENTRY's ASKS NAMED IN THE ENTRY's OWN STEP too (its key operations — `keys_round`): a reader that sees the entry
/// sees its asks' names in the same state; the card's name (`card_step`) reaches one that reads the card (its writers bag
/// lacking the entrant). (Sim heads-down seed 12: the card's push naming D's ask lost to A.) KEPT until this member's
/// feed holds them (`feed_owed`): an entry written again later — its first write refused — carries them too (sim
/// long-feed seed 862 at 1000 seeds).
const FEED_OWED: &[u8] = b"identity_history/feed-owed/";
pub fn named<H: Host>(h: &mut H, m: &[u8; 32], space: &[u8; 32], asked: &[Io]) {
    let rows = named_rows(asked);
    if rows.is_empty() {
        return;
    }
    let key = [FEED_OWED, &m[..], &space[..]].concat();
    let mut owed: Vec<Vec<u8>> = h.get_secret(&key).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    owed.extend(rows.into_iter().map(|(k, _)| k));
    owed.sort();
    owed.dedup();
    h.set_secret(&key, &bincode::serialize(&owed).expect("a list encodes"));
}
/// The names still owed this member's key operations of `space` (`rows`: as read, merged — each item's key only its
/// writer's): for the keys round's step; those its feed holds, let go.
pub fn feed_owed<H: Host>(h: &mut H, m: &[u8; 32], space: &[u8; 32], rows: &std::collections::BTreeMap<Vec<u8>, craftworks_feed::Row>) -> Vec<(Vec<u8>, Option<Vec<u8>>)> {
    let key = [FEED_OWED, &m[..], &space[..]].concat();
    let owed: Vec<Vec<u8>> = h.get_secret(&key).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    if owed.is_empty() {
        return Vec::new();
    }
    let left: Vec<Vec<u8>> = owed.iter().filter(|k| !rows.contains_key(*k)).cloned().collect();
    if left.len() != owed.len() {
        h.set_secret(&key, &bincode::serialize(&left).expect("a list encodes"));
    }
    left.into_iter().map(|k| (k, Some(b"1".to_vec()))).collect()
}
fn named_rows(asked: &[Io]) -> Vec<(Vec<u8>, Option<Vec<u8>>)> {
    let mut rows = Vec::new();
    for x in asked {
        let Io::Put { code: crate::upkeep::Code::Bag, params, state } = x else { continue };
        for i in craftworks_bag_contract::read(params, state).unwrap_or_default() {
            rows.push((format!("{ASK_ROW}{}/{}", identity::hex(params), identity::hex(craftworks_bag_contract::hash(params, &i))).into_bytes(), Some(b"1".to_vec())));
        }
    }
    rows
}

/// THE ITEMS OTHERS NAMED IN THIS ACCOUNT's INBOX (`ASK_ROW` keys of the cards a round read — `Reading::card_named`): its
/// inbox's contract id, its address, and each item's hash — the owner's evidence (`picture::space`).
pub fn named_in_mine<H: Host>(h: &H, member: &[u8; 32], keys: &[Vec<u8>]) -> Option<([u8; 32], [u8; 32], Vec<[u8; 32]>)> {
    let (did, _) = identity::upkeep_account(h, member)?;
    let address = identity::inbox_address(&did);
    let bag = crate::rekey_round::Held::of(h)?.bag;
    let prefix = format!("{ASK_ROW}{}/", identity::hex(address)).into_bytes();
    let items: Vec<[u8; 32]> = keys.iter().filter_map(|k| k.strip_prefix(prefix.as_slice())).filter_map(|v| identity::unhex(std::str::from_utf8(v).ok()?)?.try_into().ok()).collect();
    (!items.is_empty()).then(|| (id_of(&bag, &address), address, items))
}

// ---- THIS NODE's OWN ASKS (G2c phase 2: only a page asked — conversation.js's history-gap listener and `REASKS`) ----

/// What this member's node ASKED for a space and has not been answered for: `(bound, the wake-up it asked at, re-asks
/// made, whom: (DID, inbox key))`.
const ASKING: &[u8] = b"identity_history/asking/";
type Asking = (u64, u64, u32, Vec<(String, [u8; 32])>);
/// An answer to what this member asks now HAS COME (`kept_history`): its answerers reach it on the list, and it asks
/// again there as before — never the inbox's way (`reasks`).
const HEARD: &[u8] = b"identity_history/heard/";
fn asking_key(m: &[u8; 32], space: &[u8; 32]) -> Vec<u8> {
    [ASKING, &m[..], &space[..]].concat()
}
/// Whether this member's node asked `space`'s history and holds no answer yet (`asking`).
pub fn asking_now<H: Host>(h: &H, m: &[u8; 32], space: &[u8; 32]) -> bool {
    asking(h, m, space).is_some()
}
fn asking<H: Host>(h: &H, m: &[u8; 32], space: &[u8; 32]) -> Option<Asking> {
    h.get_secret(&asking_key(m, space)).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok())
}
/// AN ASK NOT ANSWERED IS ASKED AGAIN (FOUNDATION §3 R7: the asker retries — the side that sees whether an answer came;
/// conversation.js `REASKS`, 15 s → 120 s, six times): at these wake-ups after the ask (each a minute at most apart, a
/// live node's: the same reach), a new `at` each time — each answerer answers each ask once.
pub const REASK_AT: [u64; 6] = [1, 2, 4, 6, 8, 10];
/// The most members asked (the page's: twelve).
pub const ASKED_AT_MOST: usize = 12;

/// THIS ACCOUNT's HISTORY OF `space` ASKED (FOUNDATION "Members and keys" (f): a member that ENTERS a space's tree by
/// itself asks for the history below its entry in that same step — `below`, past every generation its tree reaches):
/// `{ kind: "history-ask", space, from, below, at }` sealed to each one's inbox key and dropped in its inbox — this
/// account's own first (its other devices hold the space's whole history), then the owner, then the list — as the
/// page's `conversation` does; asked again at `REASK_AT` while no answer is kept here, a higher bound replacing it. A
/// bound at or below one asked already is covered by it. What goes out.
#[allow(clippy::too_many_arguments)]
pub fn ask<H: Host>(h: &mut H, m: &[u8; 32], space: &[u8; 32], below: u64, roster: &std::collections::BTreeSet<String>, owner: &str, inbox_keys: &[(String, [u8; 32])], now_ms: u64, why: &str) -> Vec<Io> {
    #[cfg(test)]
    if NO_ASK.with(|f| f.get()) {
        return Vec::new();
    }
    if asking(h, m, space).is_some_and(|(b, ..)| b >= below) {
        return Vec::new();
    }
    let Some((did, data)) = identity::upkeep_account(h, m) else { return Vec::new() };
    let me = craftworks_account::did(&did);
    let kept: Vec<(String, [u8; 32])> = crate::picture::learn_inbox_keys(h, m, space, inbox_keys);
    let mut to: Vec<(String, [u8; 32])> = vec![(me.clone(), identity::inbox_public(&data))];
    for d in std::iter::once(owner.to_string()).chain(roster.iter().cloned()) {
        if to.len() >= ASKED_AT_MOST || to.iter().any(|(x, _)| *x == d) {
            continue;
        }
        if let Some((_, k)) = kept.iter().find(|(x, _)| *x == d) {
            to.push((d, *k));
        }
    }
    let w = identity::upkeep_wakeups(h);
    h.set_secret(&asking_key(m, space), &bincode::serialize(&(below, w, 0u32, to.clone())).expect("an ask encodes"));
    identity::upkeep_trace(h, &[format!("history [{}]: asked on its work list (bound {below}) — {why}", &identity::hex(space)[..12])]);
    let _ = (to, now_ms);
    let heard = [HEARD, &m[..], &space[..]].concat();
    if h.get_secret(&heard).is_some_and(|b| !b.is_empty()) {
        h.set_secret(&heard, &[]);
    }
    vec![first_ask(h, m, &me, space, below)]
}

/// A SPACE's EPOCH A PAGE's READ FOUND NO KEY FOR (`identity::KEY_MISSING`, noted by `Request::TableKeyAt` — G2c 3c:
/// conversation.js's history-gap listener asked the members itself, re-asked on its own clock and kept the answer with
/// a page `EpochHold`, which cleared the node's mark — live k90-kick-closed run5): THE NODE ASKS, as `ask` does for an
/// entry — its own account first, the owner, the list as last read whole, each whose inbox key it read — for every
/// epoch below the one missing and past the newest it holds; re-asked at `REASK_AT`; the answer kept by `kept_history`.
/// Taken once asked (a later read missing a key notes it again); one held by now, or of a space not in the mandate:
/// dropped. What goes out.
pub fn gaps<H: Host>(h: &mut H, now_ms: u64) -> Vec<Io> {
    #[cfg(test)]
    if NO_GAP_ASK.with(|f| f.get()) {
        return Vec::new();
    }
    let mut io = Vec::new();
    for m in identity::upkeep_members(h) {
        let missing = identity::upkeep_key_missing(h, &m);
        if missing.is_empty() {
            continue;
        }
        let spaces = identity::upkeep_mandate(h, &m).map(|(_, s)| s).unwrap_or_default();
        let me = identity::upkeep_account(h, &m).map(|(d, _)| craftworks_account::did(&d)).unwrap_or_default();
        let mut left = Vec::new();
        for (space, e) in &missing {
            let Some(sp) = spaces.iter().find(|s| s.space == *space) else { continue };
            if identity::epoch_secret(h, &m, *space, *e).is_some() {
                continue;
            }
            // (THE OWNER's INBOX KEY NOT READ HERE YET — a newcomer's rounds short, the owner's card never kept: its
            // ask would reach its own account alone, live k68-erase on 2373, C's asks never in A's inbox. The SPACE's
            // ROUND asks it instead, with the inbox keys its read learns — `gap_ask`; the space marked for it.)
            let keys = crate::picture::inbox_keys_kept(h, &m, space);
            if sp.owner != me && !keys.iter().any(|(d, _)| *d == sp.owner) {
                crate::upkeep::mark(h, vec![(m, *space)]);
                left.push((*space, *e));
                continue;
            }
            let roster: std::collections::BTreeSet<String> = crate::picture::roster(h, &m, space).dids().iter().cloned().collect();
            io.extend(ask_for(h, &m, space, *e, &roster, &sp.owner, &keys, now_ms));
        }
        if left != missing {
            identity::upkeep_set_key_missing(h, &m, &left);
        }
    }
    io
}
/// The ask for a key missing (`gaps`): every epoch below it and past the newest held.
#[allow(clippy::too_many_arguments)]
fn ask_for<H: Host>(h: &mut H, m: &[u8; 32], space: &[u8; 32], e: u64, roster: &std::collections::BTreeSet<String>, owner: &str, keys: &[(String, [u8; 32])], now_ms: u64) -> Vec<Io> {
    let newest = identity::epochs_below(h, m, *space, u64::MAX).last().map_or(0, |(n, _)| n + 1);
    ask(h, m, space, (e + 1).max(newest), roster, owner, keys, now_ms, "a read here found no key for its epoch")
}
/// A KEY MISSING ASKED BY THE SPACE's ROUND (`gaps` marked it: the owner's inbox key was not kept): with the list as this
/// round read it and the inbox keys its read learned (the owner's card among them — `account::reading_dids`), the record
/// for this space taken.
#[allow(clippy::too_many_arguments)]
pub(crate) fn gap_ask<H: Host>(h: &mut H, m: &[u8; 32], space: &[u8; 32], roster: &std::collections::BTreeSet<String>, owner: &str, keys: &[(String, [u8; 32])], now_ms: u64) -> Vec<Io> {
    #[cfg(test)]
    if NO_GAP_ASK.with(|f| f.get()) {
        return Vec::new();
    }
    let missing = identity::upkeep_key_missing(h, m);
    let Some((_, e)) = missing.iter().find(|(s, _)| s == space).copied() else { return Vec::new() };
    identity::upkeep_set_key_missing(h, m, &missing.into_iter().filter(|(s, _)| s != space).collect::<Vec<_>>());
    if identity::epoch_secret(h, m, *space, e).is_some() {
        return Vec::new();
    }
    ask_for(h, m, space, e, roster, owner, keys, now_ms)
}
/// THE ASK POSTED on the space's WORK LIST (FOUNDATION §3 "Work lists" — before, sealed to named members' inboxes,
/// `asked of N`): open-sealed (the asker holds no key of what it asks), naming this node's DEVICE in the space (`w`, what
/// it listed in the writers bag) — every member's node follows the list; the same ask, the same item, a re-ask included —
/// but one made `again` (its count) with nothing heard is another item, its answer healed the inbox's way (`owe`).
fn list_ask<H: Host>(h: &mut H, m: &[u8; 32], me: &str, space: &[u8; 32], below: u64, again: u32) -> Io {
    let w = identity::upkeep_space_writer(h, m);
    let item = if again == 0 { ask_item(me, below, w.as_ref()) } else { ask_again_item(me, below, w.as_ref(), again) };
    crate::work::post(&crate::work::list_address(space), &crate::work::Entry::Item(item), crate::work::Seal::Open(space))
}
/// Asks just made, `(member, space, when: ms)`, until answered or asked once more (`soon`).
const SOON: &[u8] = b"identity_history/soon";
const SOON_MS: u64 = 6_000;
type Soon = Vec<([u8; 32], [u8; 32], u64)>;
fn soon_list<H: Host>(h: &H) -> Soon {
    h.get_secret(SOON).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
fn first_ask<H: Host>(h: &mut H, m: &[u8; 32], me: &str, space: &[u8; 32], below: u64) -> Io {
    let mut l = soon_list(h);
    l.retain(|(a, s, _)| (a, s) != (m, space));
    l.push((*m, *space, crate::door::now_ms()));
    h.set_secret(SOON, &bincode::serialize(&l).expect("a list encodes"));
    list_ask(h, m, me, space, below, 0)
}
/// ASKED ONCE MORE SECONDS LATER, in a request of this node's page (12-26): a member's node whose page closed a moment
/// before the ask learns it by its silence (`first::tells`), in the run AFTER the one that asked it — this is that run,
/// not its next wake-up. The item is the one `reasks` posts second: no more items than before.
pub fn soon<H: Host>(h: &mut H) -> Vec<Io> {
    let was = soon_list(h);
    if was.is_empty() {
        return Vec::new();
    }
    let now = crate::door::now_ms();
    let (due, left): (Soon, Soon) = was.iter().copied().filter(|(m, s, _)| asking_now(h, m, s)).partition(|(.., at)| now.saturating_sub(*at) >= SOON_MS);
    if left != was {
        h.set_secret(SOON, &if left.is_empty() { Vec::new() } else { bincode::serialize(&left).expect("a list encodes") });
    }
    let mut io = Vec::new();
    for (m, space, _) in due {
        let (Some((below, ..)), Some((did, _))) = (asking(h, &m, &space), identity::upkeep_account(h, &m)) else { continue };
        io.push(list_ask(h, &m, &craftworks_account::did(&did), &space, below, 1));
    }
    io
}
/// This node's unanswered asks whose re-ask is due, asked again (each once at each of `REASK_AT`; past the last, given
/// up — a later gap or entry asks anew).
fn reasks<H: Host>(h: &mut H, now_ms: u64) -> Vec<Io> {
    #[cfg(test)]
    if NO_REASK.with(|f| f.get()) {
        return Vec::new();
    }
    let mut io = Vec::new();
    let w = identity::upkeep_wakeups(h);
    for m in identity::upkeep_members(h) {
        let Some((did, _)) = identity::upkeep_account(h, &m) else { continue };
        let me = craftworks_account::did(&did);
        for sp in identity::upkeep_mandate(h, &m).map(|(_, s)| s).unwrap_or_default() {
            let Some((below, at, tries, to)) = asking(h, &m, &sp.space) else { continue };
            let Some(due) = REASK_AT.get(tries as usize) else {
                h.set_secret(&asking_key(&m, &sp.space), &[]);
                continue;
            };
            if w < at + due {
                continue;
            }
            // (ASKED AGAIN OF MORE: every member on the list as kept here whose inbox key is known NOW — an ask's first
            // recipients may all be away (its owner's node down for good, G2c sim `kick+join-down`: the newcomer's first
            // ask reached its own account and the owner alone); nothing a newcomer needs waits on one node.)
            let mut to = to;
            let roster = crate::upkeep::roster_kept(h, &m, &sp.space);
            for (d, k) in crate::upkeep::keys_round::inbox_keys_kept(h, &m, &sp.space) {
                if to.len() < ASKED_AT_MOST && d != me && roster.contains(&d) && !to.iter().any(|(x, _)| *x == d) {
                    to.push((d, k));
                }
            }
            h.set_secret(&asking_key(&m, &sp.space), &bincode::serialize(&(below, at, tries + 1, to.clone())).expect("an ask encodes"));
            identity::upkeep_trace(h, &[format!("history [{}]: not answered — asked again on its work list ({} of {})", &identity::hex(&sp.space)[..12], tries + 1, REASK_AT.len())]);
            let _ = now_ms;
            // (The first re-ask posts the same item; from the second, nothing heard, a new one.)
            let heard = h.get_secret(&[HEARD, &m[..], &sp.space[..]].concat()).is_some_and(|b| !b.is_empty());
            io.push(list_ask(h, &m, &me, &sp.space, below, if heard { 0 } else { tries }));
        }
    }
    io
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (`sim_tests`): a node that enters by itself asks nothing — the rule before phase 2.
    pub(crate) static NO_ASK: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// G2c 3c's controls — each the node as it was while only a page did it: a key missing on a read asks nothing
    /// (`NO_GAP_ASK`); an ask not answered is never asked again (`NO_REASK`); a member's ask is never answered
    /// (`NO_ANSWER`); a history answer is never kept (`NO_KEEP`).
    pub(crate) static NO_GAP_ASK: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    pub(crate) static NO_REASK: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    pub(crate) static NO_ANSWER: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (12-13): an asker's card copy without its inbox key stands — never read again for it.
    pub(crate) static NO_INBOX_REREAD: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    pub(crate) static NO_KEEP: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

#[cfg(test)]
mod first_responder_tests {
    use super::*;

    /// EVERY MEMBER's NODE ANSWERS AT ONCE, AND THE ANSWERS CONVERGE (owner 12-20): three members hold a space's history;
    /// each answers C's ask the moment it reads it (t = 0); C keeps all three — every epoch once, the same secret
    /// whoever handed it, nothing kept twice. CONTROL (`RANKED`, the first-responder rule): one at once, the others
    /// 45 s and 90 s after — the wait the newcomer's placement stood behind.
    #[test]
    fn every_member_answers_a_history_ask_at_once_and_the_answers_converge() {
        let did = |b: u8| craftworks_account::did(&[b; 32]);
        let (a, b, c, asker, other_asker) = (did(0x31), did(0x32), did(0x33), did(0x34), did(0x35));
        let roster = crate::picture::Roster::for_tests(vec![a.clone(), b.clone(), c.clone(), asker.clone(), other_asker.clone()]);
        let ask = craftworks_rules::history::Ask { space: "5a".repeat(32), from: asker.clone(), below: 3, at: 1 };
        let m = [7u8; 32];
        let t0 = 1_800_000_000_000u64;
        let answers_at = |ranked: bool| -> Vec<Option<u64>> {
            RANKED.with(|f| f.set(ranked));
            let out = [&a, &b, &c]
                .iter()
                .map(|me| {
                    let mut h = crate::testhost::Map::default();
                    set_pending(&mut h, &m, &vec![(ask.space.clone(), other_asker.clone(), 3, 1)]);
                    (0..10u64).map(|k| t0 + k * 15_000).find(|t| first_responder(&mut h, &m, me, &roster, &ask, *t)).map(|t| t - t0)
                })
                .collect();
            RANKED.with(|f| f.set(false));
            out
        };
        let now = answers_at(false);
        eprintln!("EVERY MEMBER AT ONCE: each answers after {now:?} ms");
        let mut ranked = answers_at(true);
        ranked.sort();
        eprintln!("NEGATIVE CONTROL (first responder): each answers after {ranked:?} ms");
        assert_eq!(now, vec![Some(0); 3], "every member's node answers at once");
        assert_eq!(ranked, vec![Some(0), Some(ANSWER_TAKEOVER_MS), Some(2 * ANSWER_TAKEOVER_MS)], "control: the ranks' wait");
        // THE ANSWERS CONVERGE: each node's answer from what it holds (one generation the same everywhere, one held by
        // two only); kept together, every epoch once with the one secret.
        let held = |extra: bool| -> Vec<(u64, [u8; 32])> { if extra { vec![(10, [1; 32]), (11, [2; 32])] } else { vec![(10, [1; 32])] } };
        let given: Vec<serde_json::Value> = [(&a, true), (&b, true), (&c, false)].iter().map(|(me, x)| craftworks_rules::history::answer(&ask, true, &held(*x), me, t0).expect("answered")).collect();
        let mut kept: std::collections::BTreeMap<u64, String> = std::collections::BTreeMap::new();
        let mut twice = 0;
        for v in &given {
            for e in v["epochs"].as_array().unwrap() {
                let (n, s) = (e[0].as_u64().unwrap(), e[1].as_str().unwrap().to_string());
                match kept.get(&n) {
                    Some(was) => {
                        assert_eq!(*was, s, "one secret for epoch {n} whoever handed it");
                        twice += 1;
                    }
                    None => {
                        kept.insert(n, s);
                    }
                }
            }
        }
        eprintln!("CONVERGED: {} epoch(s) kept from {} answers, {twice} handed again (held already)", kept.len(), given.len());
        assert_eq!(kept.keys().copied().collect::<Vec<_>>(), vec![10, 11]);
    }
}
