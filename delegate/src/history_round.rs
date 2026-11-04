//! THE NODE ANSWERS HISTORY ASKS (FOUNDATION "Members and keys" (f), R7 — #68 live 11-03): a newcomer whose tables are
//! sealed with an epoch it was never given asks the space's members; a member's NODE answers with every page of its
//! account closed, by the one rule (`rules::history`, the page's too). Its account's inbox, as the node reads it, is
//! opened with the identity's inbox keys (`identity::inbox_open`, the page's `InboxOpen`); each ask is kept PENDING for
//! its space; the space's keys round — which reads its list — answers it (`answers`): the asker a member now, the
//! every epoch the node holds, sealed to the asker's inbox key (its card's), once for each bound.

use crate::upkeep::{id_of, Io};
use craftworks_identity::{self as identity, Host};

/// The asks this member's inbox holds, not yet answered here: `(space hex, asker, bound, at)` — a re-ask (a new `at`)
/// is a new ask, answered again (R7: the asker retries; the answerer never checks its own copy).
const PENDING: &[u8] = b"identity_history/pending2/";
/// What this member answered (or found nothing to hand for): each ask's key (`rules::history::done_key`), once.
const DONE: &[u8] = b"identity_history/done/";
/// The inbox as last opened here (its state and the keys it was opened with, hashed): unchanged, not opened again.
const SEEN: &[u8] = b"identity_history/seen/";

type Pending = Vec<(String, String, u64, u64)>;
fn pending<H: Host>(h: &H, m: &[u8; 32]) -> Pending {
    h.get_secret(&[PENDING, &m[..]].concat()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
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
fn ask_of(space: &str, from: &str, below: u64, at: u64) -> craftworks_rules::history::Ask {
    craftworks_rules::history::Ask { space: space.to_string(), from: from.to_string(), below, at }
}

/// THE ACCOUNT's INBOX as the node read it (`id`, the bag contract; `state`, its state): the member whose inbox it is,
/// its items opened, each history ask not answered yet kept pending. Each new one's (member, space): its space's keys round is
/// begun (the caller marks it).
pub fn inbox<H: Host>(h: &mut H, bag_hash: &[u8; 32], id: &[u8; 32], state: &[u8]) -> Vec<([u8; 32], [u8; 32])> {
    let Some((m, did)) = identity::upkeep_members(h).into_iter().find_map(|m| {
        let (did, _) = identity::upkeep_account(h, &m)?;
        (id_of(bag_hash, &identity::inbox_address(&did)) == *id).then_some((m, did))
    }) else {
        return Vec::new();
    };
    let address = identity::inbox_address(&did);
    // OPENED ONLY WHEN IT CHANGED — its state, or the keys it opens with (an item sealed to a key not held yet opens
    // once the key arrives) — since it was last opened here (R7, an idle account costs nothing: 11-04, v457's chain on
    // fx, its 14 history asks, each answered long before, were opened again on every wake-up).
    let mut seen = blake3::Hasher::new();
    seen.update(state);
    if let Some((k, old)) = identity::inbox_keys_tried(h, &m) {
        seen.update(&k).update(&(old as u64).to_le_bytes());
    }
    let seen = seen.finalize().as_bytes().to_vec();
    let seen_key = [SEEN, &m[..]].concat();
    if h.get_secret(&seen_key).as_deref() == Some(seen.as_slice()) {
        return Vec::new();
    }
    h.set_secret(&seen_key, &seen);
    let Some(items) = craftworks_bag_contract::read(&address, state) else { return Vec::new() };
    let payloads: Vec<Vec<u8>> = items.iter().map(|i| craftworks_bag_contract::payload(i).to_vec()).collect();
    let (mut p, d) = (pending(h, &m), done(h, &m));
    let mut new: Vec<([u8; 32], [u8; 32])> = Vec::new();
    let opened_all = identity::inbox_open(h, &m, &payloads);
    // (THE TRACE — 11-03, k68 v2: the node read C's inbox, 572 B, holding a history answer, and kept nothing; nothing said
    // whether an item opened. Each item: opened, or not — with the keys tried.)
    let keys = match identity::inbox_keys_tried(h, &m) {
        Some((k, old)) => format!("inbox key {} (+{old} replaced)", &identity::hex(&k)[..8]),
        None => "NO data key held here: nothing opens".to_string(),
    };
    let mut trace = vec![format!("inbox [{}]: {} item(s) read, {keys}", &identity::hex(&address)[..8], items.len())];
    for (i, (o, b)) in opened_all.iter().zip(&payloads).enumerate() {
        trace.push(match o {
            Some(o) => format!("inbox item {i} ({}B): opened, kind {}", b.len(), serde_json::from_slice::<serde_json::Value>(o).ok().and_then(|v| v["kind"].as_str().map(str::to_string)).unwrap_or("?".into())),
            None => format!("inbox item {i} ({}B): NOT opened with {keys}", b.len()),
        });
    }
    identity::upkeep_trace(h, &trace);
    for opened in opened_all.into_iter().flatten() {
        let Ok(v) = serde_json::from_slice::<serde_json::Value>(&opened) else { continue };
        // A HISTORY ANSWER TO THIS ACCOUNT, kept by its node (R7 — the page reads its inbox only from the copy it
        // holds, and a copy the node got fresh is not pushed to it: 11-03, k68 live, the answer sat in the inbox
        // unread). Each epoch of a space this account is in held for reading — never one held already replaced — and
        // said (`history-received`): the page reads its tables again.
        if v["kind"] == "history" {
            kept_history(h, &m, &v);
            continue;
        }
        let Some(a) = craftworks_rules::history::ask(&v) else { continue };
        if d.contains(&craftworks_rules::history::done_key(&a)) || p.iter().any(|(s, f, b, t)| *s == a.space && *f == a.from && *b == a.below && *t == a.at) {
            continue;
        }
        if let Some(sp) = identity::unhex32(&a.space) {
            if !new.contains(&(m, sp)) {
                new.push((m, sp));
            }
        }
        p.push((a.space, a.from, a.below, a.at));
    }
    if !new.is_empty() {
        set_pending(h, &m, &p);
    }
    new
}

/// A history answer in this account's inbox, kept: its space's epochs not held here yet, held for reading — for a space
/// this account is in (its mandate) — once each answer (`history-kept:<space>|<from>|<at>`, the page's key).
fn kept_history<H: Host>(h: &mut H, m: &[u8; 32], v: &serde_json::Value) {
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
    if n > 0 {
        crate::upkeep::followed(h, m, &sp, "history-received", &format!("{n} epoch(s) of its history kept by the node, handed by {}", v["from"].as_str().and_then(|f| f.get(12..20)).unwrap_or("?")));
    }
}

/// THE HISTORY STEP OF A WAKE-UP (FOUNDATION (f), R7 — its OWN step, never riding on the space's keys round: 11-03, k68
/// e1, the keys round stalled on one device lookup and the newcomer's asks sat in the inbox unanswered for the whole
/// run): every pending ask answered from what this node KEEPS — the space's list as it last read it whole
/// (`upkeep::roster_kept`) and each account's inbox key from its card (`keys_round::inbox_keys_kept`); one not on it,
/// or whose key is not read yet, left pending (the keys round's read widens both).
pub fn woke<H: Host>(h: &mut H, now_ms: u64) -> Vec<Io> {
    let mut io = Vec::new();
    for m in identity::upkeep_members(h) {
        let mut spaces: Vec<String> = pending(h, &m).into_iter().map(|(s, ..)| s).collect();
        spaces.dedup();
        for sp in spaces {
            let Some(space) = identity::unhex32(&sp) else { continue };
            let roster = crate::upkeep::roster_kept(h, &m, &space);
            let keys = crate::upkeep::keys_round::inbox_keys_kept(h, &m, &space);
            io.extend(answers(h, &m, &space, &|d| roster.iter().any(|x| x == d), &keys, now_ms));
        }
    }
    io
}

/// THE ANSWERS this member's node owes for `space`, from its keys round (`listed`: the space's list now; `inbox_keys`:
/// each account's inbox key, from its card): each pending ask of a member now answered with every epoch held (past its
/// bound too) — once; an ask of one not listed, one whose asker's inbox key is not read yet, or with no randomness drawn
/// yet, left pending (judged again each round).
pub fn answers<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], listed: &dyn Fn(&str) -> bool, inbox_keys: &[(String, [u8; 32])], now_ms: u64) -> Vec<Io> {
    let sp = identity::hex(space);
    let p = pending(h, member);
    if !p.iter().any(|(s, ..)| *s == sp) {
        return Vec::new();
    }
    let Some((did, _)) = identity::upkeep_account(h, member) else { return Vec::new() };
    let me = craftworks_account::did(&did);
    let mut keep: Pending = Vec::new();
    let mut io = Vec::new();
    // (An asker's asks of this space answered ONCE a round, by its NEWEST — the highest bound, then the latest `at`: it
    // holds every epoch a lower one asked for; the others done with it. 11-03 fx: two answered in one round carried one
    // `at`, and the asker kept one of them once: `history-kept:<space>|<from>|<at>`. A re-ask — a new `at` — is answered
    // again: the asker retries while it is not answered, R7.)
    let newest = |from: &str| p.iter().filter(|(s, f, ..)| *s == sp && f == from).map(|(_, _, b, t)| (*b, *t)).max().unwrap_or((0, 0));
    for (s, from, below, at) in p.clone() {
        if s != sp {
            keep.push((s, from, below, at));
            continue;
        }
        if (below, at) < newest(&from) {
            if listed(&from) {
                set_done(h, member, craftworks_rules::history::done_key(&ask_of(&s, &from, below, at)));
            } else {
                keep.push((s, from, below, at));
            }
            continue;
        }
        let a = ask_of(&s, &from, below, at);
        // (Not on the list now: left pending, judged again each round — never answered while it is not; dropped, the
        // inbox read next would keep it again and begin the round again, every time.)
        if !listed(&from) {
            keep.push((s, from, below, at));
            continue;
        }
        let held = identity::epochs_below(h, member, *space, u64::MAX);
        let Some(answer) = craftworks_rules::history::answer(&a, true, &held, &me, now_ms) else {
            set_done(h, member, craftworks_rules::history::done_key(&a));
            continue;
        };
        let (Some(key), Some(to)) = (inbox_keys.iter().find(|(d, _)| *d == from).map(|(_, k)| *k), craftworks_account::did_bytes(&from)) else {
            keep.push((s, from, below, at));
            continue;
        };
        let Some(eph) = identity::upkeep_random(h) else {
            keep.push((s, from, below, at));
            continue;
        };
        let sealed = identity::seal_to(&key, answer.to_string().as_bytes(), eph);
        // (ONE WRITE RULE, page `index.drop` and node: a PUT of the bag's item. Neither a PUT accepted nor an UPDATE
        // acknowledged where it was sent is delivered for sure — 11-03, measured, R7 — so delivery is the ASKER's: it
        // asks again while it is not answered, and each re-ask is answered again.)
        let address = identity::inbox_address(&to);
        io.push(Io::Put { code: crate::upkeep::Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_bag_contract::grind(&address, &sealed)]) });
        set_done(h, member, craftworks_rules::history::done_key(&a));
        let handed: Vec<String> = answer["epochs"].as_array().map(|e| e.iter().filter_map(|x| x[0].as_u64()).map(|x| x.to_string()).collect()).unwrap_or_default();
        identity::upkeep_trace(h, &[format!("history [{}]: {} epoch(s) [{}] of {} handed to {} (bound {below}), sealed to its inbox key {}", &sp[..12], handed.len(), handed.join(" "), &sp[..12], from.get(12..20).unwrap_or(&from), &identity::hex(&key)[..8])]);
    }
    // (Written only when it changed: an ask left pending — its asker not listed yet — costs nothing a wake-up, R7.)
    if keep != p {
        set_pending(h, member, &keep);
    }
    io
}
