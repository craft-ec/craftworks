//! K5 — A BEEKEM SPACE KEPT TO ITS LIST BY THE NODE, every page closed (docs/proposals/members-and-keys-beekem.md, K5).
//! The follower round read the space's acts AND its `pub-keyops` (every member's feeds); here, for a space with a tree:
//!
//!   1. THE TREE, rebuilt from the operations (nothing kept: every leaf secret of the account derives — K6).
//!   2. OUR CHECK from the replay (`gov`) and the members' cards (`Reading::beekem`): the page's `members` check.
//!   3. THE GENERATIONS reached kept as the space's epochs (`keep_generations`: held; a clean tree's current one written
//!      with): the node reads the space's new rows.
//!   4. RECONCILE, from a WHOLE read only (I6): add each listed account its card names and the tree does not place (by
//!      the latest act letting it in), remove each placed member whose account the list no longer names (by the act
//!      putting it out); then ONE key change. No turns: several nodes doing it at once merge.
//!   5. WRITTEN into this member's own `pub-keyops` (`write::rows`).

use std::collections::BTreeMap;

use craftworks_groups::{Account, Check, Group, ListCheck};
use craftworks_identity::{self as identity, Host, Mandate};
use sha2::Digest;

use super::{followed, governance, hex, keep, next_space, whole, Io, Round, Step};
use crate::rekey_round::Held;
use crate::file_io::{FileRead, FileWrite, Read, Wrote};
use crate::write::{self, Next};
use craftworks_identity::unhex32;

/// The most cards a round reads (the rest the next round): their decoding is the round's duty time.
pub(crate) const CARDS_A_ROUND: usize = 8;
/// What this node LEARNED of a space's members (`member ‖ space` → `[(DID, member id, leaf, ms read)]`): the time only
/// orders the next reads (the longest ago first). (`KNOWN_BEFORE`: kept before with no time — read first.)
const KNOWN: &[u8] = b"identity_upkeep/beekem-known2/";
const KNOWN_BEFORE: &[u8] = b"identity_upkeep/beekem-known/";

/// The accounts whose card is READ FIRST next round (`member ‖ space` → `[DID]`): those an operation waits on
/// (`MergedAll::waiting_cards` — the one who added them read it). (10-29, fz: asked once before the card had its
/// member, then held "none" ten minutes; the tree never placed them.) No time kept: a card not there is asked again the
/// next time the space's round runs — on a change (FOUNDATION §3 R7) — and a card learned is followed by the door.
const FIRST: &[u8] = b"identity_upkeep/beekem-first/";
pub(super) fn first<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> Vec<String> {
    h.get_secret(&[FIRST, &member[..], &space[..]].concat()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
fn set_first<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], dids: &[String]) {
    h.set_secret(&[FIRST, &member[..], &space[..]].concat(), &bincode::serialize(dids).expect("a list encodes"));
}

/// A member learned: its DID, member id, leaf, and when its card was read.
pub(crate) type Known = (String, [u8; 32], [u8; 32], u64);
pub(crate) fn known<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> Vec<Known> {
    if let Some(k) = h.get_secret(&[KNOWN, &member[..], &space[..]].concat()).and_then(|b| bincode::deserialize(&b).ok()) {
        return k;
    }
    let before: Vec<(String, [u8; 32], [u8; 32])> = h.get_secret(&[KNOWN_BEFORE, &member[..], &space[..]].concat()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    before.into_iter().map(|(d, id, leaf)| (d, id, leaf, 0)).collect()
}
/// The members their accounts REPLACED (K8.7), as learned from cards — KEPT (a card not read this round: its old member
/// still authors its history in every fresh merge). `(DID, member id, leaf)`, grow-only.
const SUPERSEDED: &[u8] = b"identity_keys/superseded/";
fn learn_superseded<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], read: &[(String, [u8; 32], [u8; 32])]) -> Vec<(String, [u8; 32], [u8; 32])> {
    let key = [SUPERSEDED, &member[..], &space[..]].concat();
    let mut all: Vec<(String, [u8; 32], [u8; 32])> = h.get_secret(&key).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let n = all.len();
    for x in read {
        if !all.iter().any(|k| k.1 == x.1) {
            all.push(x.clone());
        }
    }
    if all.len() != n {
        h.set_secret(&key, &bincode::serialize(&all).expect("a list encodes"));
    }
    all
}
/// Each member account's DATA KEYS as its key log named them (#68: what a binding beside an add is verified against) —
/// KEPT, grow-only (a key log not read this round still verifies a binding read now): `(DID, keys oldest first)`.
const DATA_KEYS: &[u8] = b"identity_keys/data_keys/";
fn learn_data_keys<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], read: &[(String, Vec<[u8; 32]>)]) -> Vec<(String, Vec<[u8; 32]>)> {
    let key = [DATA_KEYS, &member[..], &space[..]].concat();
    let mut all: Vec<(String, Vec<[u8; 32]>)> = h.get_secret(&key).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let before = all.clone();
    for (d, keys) in read {
        match all.iter_mut().find(|(x, _)| x == d) {
            // (A later read names every key its log ever named: the longer list, old ones kept.)
            Some((_, kept)) => {
                for k in keys {
                    if !kept.contains(k) {
                        kept.push(*k);
                    }
                }
                // (The head stays last: its order is the log's.)
                if let Some(head) = keys.last() {
                    kept.retain(|k| k != head);
                    kept.push(*head);
                }
            }
            None => all.push((d.clone(), keys.clone())),
        }
    }
    if all != before {
        h.set_secret(&key, &bincode::serialize(&all).expect("a list encodes"));
    }
    all
}
/// Each card's member VALUE as read (`{ cred, leaf }`, by member id) — KEPT, grow-only: what this node writes beside an
/// add it makes (#68), the card read in an earlier round.
const VALUES: &[u8] = b"identity_keys/values/";
fn learn_values<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], read: &[([u8; 32], Vec<u8>)]) -> Vec<([u8; 32], Vec<u8>)> {
    let key = [VALUES, &member[..], &space[..]].concat();
    let mut all: Vec<([u8; 32], Vec<u8>)> = h.get_secret(&key).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let n = all.len();
    for (id, v) in read {
        if !all.iter().any(|(x, _)| x == id) {
            all.push((*id, v.clone()));
        }
    }
    if all.len() != n {
        h.set_secret(&key, &bincode::serialize(&all).expect("a list encodes"));
    }
    all
}
/// The members this node has written a binding for, in its own feed (#68, `groups::bindings_owed`'s `mine`) — never
/// written again.
const BOUND: &[u8] = b"identity_keys/bound/";
fn bound_mine<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> Vec<[u8; 32]> {
    h.get_secret(&[BOUND, &member[..], &space[..]].concat()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
fn bound_mine_add<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], written: &[[u8; 32]]) {
    let mut all = bound_mine(h, member, space);
    let n = all.len();
    for m in written {
        if !all.contains(m) {
            all.push(*m);
        }
    }
    if all.len() != n {
        h.set_secret(&[BOUND, &member[..], &space[..]].concat(), &bincode::serialize(&all).expect("a list encodes"));
    }
}
/// THE BINDING ROWS THIS NODE OWES (#68, `groups::bindings_owed`, the page's too): for each member its tree places by an
/// add it merged — none visible yet, or one that entered by itself — the card value it read, as `b/<member>`.
fn owed_bindings(r: &Round, ops: &[Vec<u8>], placed: &[[u8; 32]], me: &[u8; 32], mine: &[[u8; 32]], values: &[([u8; 32], Vec<u8>)]) -> Vec<(Vec<u8>, Option<Vec<u8>>)> {
    let rows = r.reading.rows("pub-keyops");
    let visible = |m: &[u8; 32]| rows.contains_key(craftworks_rules::members::binding_key(m).as_bytes());
    craftworks_groups::bindings_owed(ops, placed, me, &visible, &|m| mine.contains(m))
        .into_iter()
        .filter_map(|m| values.iter().find(|(x, _)| *x == m).map(|(_, v)| (craftworks_rules::members::binding_key(&m).into_bytes(), Some(v.clone()))))
        .collect()
}
/// THE MEMBERS BOUND BY THEIR ADDS (#68): each `b/<member>` row of the key-operations feeds, verified against its
/// account's data keys as kept (`account::beekem_bound`) — `(DID, member id, leaf, current)`. A row whose account's key
/// log was never read here, or that does not verify, binds nobody.
fn bound(r: &Round, data_keys: &[(String, Vec<[u8; 32]>)]) -> Vec<(String, [u8; 32], [u8; 32], bool)> {
    let mut out = Vec::new();
    for (k, row) in r.reading.rows("pub-keyops") {
        let Some(member) = std::str::from_utf8(&k).ok().and_then(craftworks_rules::members::binding_member) else { continue };
        let Some(did) = craftworks_account::beekem_binding_did(&row.value) else { continue };
        let name = craftworks_account::did(&did);
        let Some((_, keys)) = data_keys.iter().find(|(d, _)| *d == name) else { continue };
        if let Ok((id, leaf, current)) = craftworks_account::beekem_bound(&did, keys, &row.value) {
            if id == member {
                out.push((name, id, leaf, current));
            }
        }
    }
    out
}
fn learn<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], read: &[(String, [u8; 32], [u8; 32])], now_ms: u64) -> Vec<(String, [u8; 32], [u8; 32])> {
    let mut all = known(h, member, space);
    let mut earlier = earlier_members(h, member, space);
    let n = earlier.len();
    for (d, id, leaf) in read {
        let m = (d.clone(), *id, *leaf, now_ms);
        if let Some(at) = all.iter().position(|k| k.0 == *d) {
            // (A card naming ANOTHER member now: the one it named before kept — whose it is, for every fresh merge of
            // its history and to take it out: 10-28 review, a kicked member's card rewritten left its add waiting.)
            if all[at].1 != *id && !earlier.iter().any(|e| e.1 == all[at].1) {
                earlier.push((all[at].0.clone(), all[at].1, all[at].2));
            }
            all[at] = m;
        } else {
            all.push(m);
        }
    }
    h.set_secret(&[KNOWN, &member[..], &space[..]].concat(), &bincode::serialize(&all).expect("a list encodes"));
    if earlier.len() != n {
        h.set_secret(&[EARLIER, &member[..], &space[..]].concat(), &bincode::serialize(&earlier).expect("a list encodes"));
    }
    all.into_iter().map(|(d, id, leaf, _)| (d, id, leaf)).collect()
}
/// The members a card NAMED BEFORE (`learn`): `(DID, member id, leaf)`, grow-only.
const EARLIER: &[u8] = b"identity_keys/earlier/";
fn earlier_members<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> Vec<(String, [u8; 32], [u8; 32])> {
    h.get_secret(&[EARLIER, &member[..], &space[..]].concat()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}

/// No act names the owner's own placement (its tree's first operation).


/// THE ROUND's BEEKEM STEP for this space (the follower's, after its read).
pub(super) fn reconcile<H: Host>(h: &mut H, c: &Held, r: Round, m: &Mandate, now_ms: u64) -> Vec<Io> {
    // WHAT THE HISTORY ASKS ARE ANSWERED FROM, widened by this read (FOUNDATION "Members and keys" (f)): the list now
    // (`governance` keeps it whole: `upkeep::roster_kept`), each account's inbox key from its card. An asker THIS read
    // lists first is answered HERE, by the round that lists it (`history_round::entered`, under the same cap) — never a
    // wake-up later (11-27, k68-erase on fx, 5 of 5 failures: the round that admitted C ran after its wake-up's history
    // step, the next wake-ups were skipped — the admitting round had spent the duty budget — and C's answer missed the
    // probe's 4 minutes). Every other pending ask stays the wake-up's history step's (11-26: one cap a wake-up).
    let mut io = Vec::new();
    if governance(h, &r, now_ms).is_some() {
        let keys = learn_inbox_keys(h, &r.member, &r.space, &r.reading.inbox_keys);
        io.extend(crate::history_round::entered(h, &r.member, &r.space, &keys, now_ms));
    }
    io.extend(keys_reconcile(h, c, r, m, now_ms));
    io
}
/// Each account's INBOX key as its card names it (FOUNDATION (f): where the node's history answer is sealed) — KEPT, the
/// newest read replacing what was: `(DID, key)`.
const INBOX_KEYS: &[u8] = b"identity_keys/inbox/";
/// The inbox keys KEPT for a space (what its rounds learned from cards).
pub(crate) fn inbox_keys_kept<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> Vec<(String, [u8; 32])> {
    h.get_secret(&[INBOX_KEYS, &member[..], &space[..]].concat()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
fn learn_inbox_keys<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], read: &[(String, [u8; 32])]) -> Vec<(String, [u8; 32])> {
    let key = [INBOX_KEYS, &member[..], &space[..]].concat();
    let mut all: Vec<(String, [u8; 32])> = h.get_secret(&key).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let before = all.clone();
    for (d, k) in read {
        all.retain(|(x, _)| x != d);
        all.push((d.clone(), *k));
    }
    if all != before {
        h.set_secret(&key, &bincode::serialize(&all).expect("a list encodes"));
    }
    all
}
/// A SPACE's TREE as this member's keys round last merged it (`Group::save` and whose each member is), kept per space —
/// written only when a merge took something new.
const TREE: &[u8] = b"identity_keys/tree/";
const TREE_KNOWN: &[u8] = b"identity_keys/tree-known/";
/// The saved tree (true), or an empty one (false: none saved, or one that does not load).
pub(crate) fn tree_for<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32], seed: &[u8; 32]) -> (Group, bool) {
    let key = [TREE, &member[..], &space[..]].concat();
    if let Some(mut g) = h.get_secret(&key).filter(|b| !b.is_empty()).and_then(|b| Group::load(&b, Account::of(seed)).ok()) {
        if let Some(k) = h.get_secret(&[TREE_KNOWN, &member[..], &space[..]].concat()) {
            g.take_known(&k);
        }
        return (g, true);
    }
    (Group::empty(space, Account::of(seed)), false)
}
pub(crate) fn keep_tree<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], g: &Group) {
    if let Ok(b) = g.save() {
        h.set_secret(&[TREE, &member[..], &space[..]].concat(), &b);
        h.set_secret(&[TREE_KNOWN, &member[..], &space[..]].concat(), &g.save_known());
    }
}
fn keys_reconcile<H: Host>(h: &mut H, c: &Held, r: Round, m: &Mandate, now_ms: u64) -> Vec<Io> {
    let Some(gov) = governance(h, &r, now_ms) else { return next_space(h, c, r) };
    let Some(seed) = identity::upkeep_space_member(h, &r.member) else {
        followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_NO_MEMBER, &format!("{}: the account's data key is not held here: its keys are a page's", m.name));
        return next_space(h, c, r);
    };
    // THE SPACE's TREE AS MERGED BEFORE (FOUNDATION §3 R7 — 11-04, k68: every pass merged every operation from an empty
    // tree, verifying each signature again; the keys round's compute was most of a wake-up's 200–800 ms): the saved tree
    // (`Group::save`, the page's saved trees the same) taken, and only what it does not hold merged.
    let (mut g, saved) = tree_for(h, &r.member, &r.space, &seed);
    // Every member LEARNED, this read's added (a card read now replaces what was kept).
    let members = learn(h, &r.member, &r.space, &r.reading.beekem, now_ms);
    // …and THIS NODE's OWN ACCOUNT: its member and leaf derive from its own seed — never waited on its card being read
    // (10-29, fz: "679176a0's card not read" was the node's own account: it never saw itself placed, so it took nobody
    // out and re-keyed nothing while every page was closed).
    let own: Vec<(String, [u8; 32], [u8; 32])> = identity::upkeep_account(h, &r.member)
        .map(|(did, _)| {
            let me = Account::of(&seed);
            (craftworks_account::did(&did), me.id.0.to_bytes(), me.leaf_key().to_bytes())
        })
        .into_iter()
        .collect();
    // …and the members their accounts REPLACED (K8.7): authors of their history, taken out with no act.
    let superseded = learn_superseded(h, &r.member, &r.space, &r.reading.superseded);
    // …each account's DATA KEYS and each card's member VALUE, kept (#68: a binding verified; one written beside an add).
    let data_keys = learn_data_keys(h, &r.member, &r.space, &r.reading.data_keys);
    let values = learn_values(h, &r.member, &r.space, &r.reading.beekem_values);
    // OUR CHECK (`groups::ListCheck`, the page's too): each member's leaf as published — an add is taken only with it.
    let mut list = ListCheck {
        // (Every member a card names now, its account replaced, or a card named before: whose each is.)
        by_member: earlier_members(h, &r.member, &r.space).iter().chain(&members).chain(&superseded).chain(&own).map(|(d, id, _)| (*id, d.clone())).collect(),
        leaves: earlier_members(h, &r.member, &r.space).iter().chain(&members).chain(&superseded).chain(&own).map(|(_, id, leaf)| (*id, *leaf)).collect(),
        superseded: superseded.iter().map(|(_, id, _)| *id).collect(),
        listed: gov.roster.iter().cloned().collect(),
        owner: m.owner.clone(),
        acts: gov
            .counted
            .iter()
            .filter_map(|a| Some((sha2::Sha256::digest(a.get("id")?.as_str()?.as_bytes()).into(), craftworks_gov::entry_move(a)?)))
            .collect(),
        // (An account the writers bag names unread: its acts are a missing input — what names one waits, `named_unread`.)
        short: crate::upkeep::named_unread(h, &r.member, &r.space),
        ..ListCheck::default()
    };
    // …and the members BOUND BY THEIR ADDS (#68): taken only where no card names them (`ListCheck::bind`, the page's too).
    for (d, id, leaf, current) in bound(&r, &data_keys) {
        list.bind(&d, id, leaf, current);
    }
    // 1–2. THE OPERATIONS merged through our check, in any order (one ahead of its predecessors offered again).
    // (`members::keyop_row`, the page's too: one in its row, or a large one stored as a FILE — read once by
    // `file_io::FileRead`, then kept here by its key.)
    use craftworks_rules::members::{keyop_row, KeyopRow};
    let mut ops: Vec<Vec<u8>> = Vec::new();
    let mut to_read: Vec<(String, String)> = Vec::new();
    for (k, row) in r.reading.rows("pub-keyops") {
        let (Ok(k), Ok(v)) = (std::str::from_utf8(&k), std::str::from_utf8(&row.value)) else { continue };
        match keyop_row(v) {
            Some(KeyopRow::Op(o)) => ops.push(o),
            Some(KeyopRow::File(f)) => match h.get_secret(&file_op_key(k)).filter(|o| !o.is_empty()) {
                Some(o) => ops.push(o),
                None if !r.files_unread.iter().any(|x| x == k) => to_read.push((k.to_string(), f.to_string())),
                None => {}
            },
            None => {}
        }
    }
    if !to_read.is_empty() {
        return read_file(h, c, r, m, to_read);
    }
    // (A measuring build names each operation read, by hash and issuer — 11-04: an add waited on "2 predecessor(s) on
    // no feed read here", and only this node's tree knew whose they were.)
    #[cfg(feature = "spend")]
    identity::upkeep_trace(h, &[format!(
        "keys [{}]: ops read {}",
        identity::hex(&r.space[..6]),
        ops.iter().filter_map(|o| craftworks_groups::op_info(o)).map(|(hash, kind, preds, by)| format!("{}:{kind} by {} on [{}]", identity::hex(&hash[..4]), identity::hex(&by[..4]), preds.iter().map(|p| identity::hex(&p[..4])).collect::<Vec<_>>().join(" "))).collect::<Vec<_>>().join("; ")
    )]);
    // (`Group::merge_all`: the one loop, the page's too.)
    let mut merged = g.merge_all(&ops, &list);
    // (The saved tree HOLDS what the read does not — its position is not the network's (a fork, a reorder): merged again
    // afresh, and said — from the read AND what it holds that our check admits (`Group::rebuilt`, the page's too: its
    // own key change, not read back yet, is never dropped).)
    if saved && !g.unpublished(&ops, &list).is_empty() {
        identity::upkeep_trace(h, &[format!("keys [{}]: the saved tree holds operations the read does not — merged again afresh, those held too", identity::hex(&r.space[..6]))]);
        (g, merged) = g.rebuilt(&r.space, &ops, &[], &list);
        keep_tree(h, &r.member, &r.space, &g);
    } else if merged.fresh > 0 || !saved {
        keep_tree(h, &r.member, &r.space, &g);
    }
    // (Each add waiting on a card: that account's card read next round — by the act the add names.)
    let card_now: Vec<String> = merged.waiting_cards.iter().filter_map(|a| list.acts.get(a)).filter(|(inn, _)| *inn).map(|(_, d)| d.clone()).collect();
    set_first(h, &r.member, &r.space, &card_now);
    // A SHORT LIST still MERGES what our check takes (K4 fix, the page's too): an operation taken on a short read is taken
    // on the whole one too; one it does not take waits for the whole list (DEFERRED, never refused). Its generations
    // kept; nothing reconciled — judged against a list read short, the adds of every account it missed would be
    // refused (R4). (Merging nothing deadlocked a member one generation behind: the acts sealed with the generation it
    // lacked, its list never read whole.)
    // (…and SHORT TOO while this round's writers bag names an account it did not read — `upkeep::named_unread`: its
    // acts unread, an add naming one is a missing input, never a fact; the round that reads it runs at once. 11-27,
    // k90-kick-closed on fz: the round that first named C took B out on a tree without A's add of C — refused "no act
    // allowing it", C's join act in C's own feed, unread — so its removal sat beside that add, and the round run again
    // for C, merging it, found two heads and made a SECOND key change; on fz in 1 of 3 runs, and 1 of the 2 passes too.)
    let short = whole(&r, &gov).err().or_else(|| crate::upkeep::named_unread(h, &r.member, &r.space).then(|| "the writers bag names an account this round did not read (its acts unread): the round that reads it runs now".to_string()));
    if let Some(why) = short {
        crate::account_round::keep_generations(h, &r.member, Some(r.space), &mut g, None::<&ListCheck>);
        followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_SHORT, &format!("{}: {why} — what the check takes merged, {} deferred; nothing reconciled this round{}", m.name, merged.refused.len(), if r.reading.card_says.is_empty() { String::new() } else { format!("; cards: {}", r.reading.card_says.join(", ")) }));
        return next_space(h, c, r);
    }
    let (refused, waiting) = (merged.refused.len(), merged.waiting);
    let why: Vec<String> = merged.refused.iter().take(2).map(|w| w.chars().take(80).collect()).collect();
    // 3. THE GENERATIONS: the space's epochs on this node.
    crate::account_round::keep_generations(h, &r.member, Some(r.space), &mut g, (merged.waiting == 0).then_some(&list));
    let placed = g.members();
    // 4. RECONCILE (the list read whole: checked before the merge).
    if !g.placed() {
        followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_NOT_PLACED, &format!("{}: this account is not in the tree yet ({} waiting: {}; {refused} refused: {}; {} card(s) name a member, {} operation row(s){})", m.name, waiting, merged.waits.iter().take(3).map(|w| w.chars().take(90).collect::<String>()).collect::<Vec<_>>().join(" / "), why.join(" / "), members.len(), r.reading.rows("pub-keyops").len(), if r.reading.card_says.is_empty() { String::new() } else { format!("; cards: {}", r.reading.card_says.join(", ")) }));
        return next_space(h, c, r);
    }
    // THE ONE PLAN (`Group::reconcile`, the page's too): the listed placed, the put-out taken out by their act.
    // (Each account's LATEST act letting it in / putting it out: what an add or a removal names.)
    let acts = |inn: bool| -> BTreeMap<String, [u8; 32]> {
        gov.counted
            .iter()
            .filter_map(|a| match craftworks_gov::entry_move(a)? {
                (i, did) if i == inn => Some((did, <[u8; 32]>::from(sha2::Sha256::digest(a.get("id")?.as_str()?.as_bytes())))),
                _ => None,
            })
            .collect()
    };
    let (ins, outs) = (acts(true), acts(false));
    // THIS NODE's ACCOUNT PUT OUT (`Group::put_out`, the page's too): it writes no key operation — its remover's
    // reconcile takes it out with the one key change. (Its own card read or not: its account is `own`.)
    let mine: Vec<(String, [u8; 32], [u8; 32])> = own.iter().chain(&members).cloned().collect();
    if g.put_out(&mine, &|d| list.listed(d), &outs) {
        followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_WAIT, &format!("{}: this account is put out of the space: it writes no key operation (its remover takes it out)", m.name));
        return next_space(h, c, r);
    }
    // THE BINDINGS THIS NODE OWES (#68): each member its tree places by an add it merged — none visible, or one that
    // entered by itself — bound in ITS feed too, once (`groups::bindings_owed`, the page's too).
    let my_id: [u8; 32] = Account::of(&seed).id.0.to_bytes();
    let owed = owed_bindings(&r, &ops, &placed, &my_id, &bound_mine(h, &r.member, &r.space), &values);
    // (The REPLACED members still placed: taken out with the reconcile — K8.7.)
    let retiring: Vec<[u8; 32]> = superseded.iter().map(|(_, id, _)| *id).filter(|id| placed.contains(id)).collect();
    // (`Group::due`: reconcile's own conditions, the page's too.)
    if retiring.is_empty() && !g.due(&members, &|d| list.listed(d), &outs) {
        let waits_said = if merged.waits.is_empty() { String::new() } else { format!(": {}", merged.waits.iter().take(3).map(|w| w.chars().take(90).collect::<String>()).collect::<Vec<_>>().join(" / ")) };
        let cards_said = if r.reading.card_says.is_empty() { String::new() } else { format!("; cards: {}", r.reading.card_says.join(", ")) };
        // (WHOM it reads by — the list, the members learned with their ids, this read's cards: where a card is lost, said.)
        let short = |d: &str| d.get(12..20).unwrap_or(d).to_string();
        let hex8 = |b: &[u8; 32]| b[..4].iter().map(|x| format!("{x:02x}")).collect::<String>();
        let cards_said = format!(
            "{cards_said}; listed {}; learned {}; read now {}",
            gov.roster.iter().map(|d| short(d)).collect::<Vec<_>>().join(","),
            members.iter().map(|(d, id, _)| format!("{}={}", short(d), hex8(id))).collect::<Vec<_>>().join(","),
            r.reading.beekem.iter().map(|(d, id, _)| format!("{}={}", short(d), hex8(id))).collect::<Vec<_>>().join(","),
        );
        followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_IN_STEP, &format!("{}: the tree places the list ({} placed, {} waiting{waits_said}, {refused} refused){cards_said}{}", m.name, placed.len(), waiting, if owed.is_empty() { String::new() } else { format!("; {} binding(s) written (#68)", owed.len()) }));
        // (In step, but bindings owed: written alone — no key change.)
        if !owed.is_empty() {
            let written: Vec<[u8; 32]> = owed.iter().filter_map(|(k, _)| craftworks_rules::members::binding_member(std::str::from_utf8(k).ok()?)).collect();
            bound_mine_add(h, &r.member, &r.space, &written);
            return write(h, c, r, m, "pub-keyops", owed, false);
        }
        return next_space(h, c, r);
    }
    // (A delegate has no randomness of its own: a key change draws from upkeep's pool.)
    let Some(rand) = identity::upkeep_random(h) else {
        followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_WAIT, &format!("{}: the tree is not the list — no randomness yet (a page stirs the pool)", m.name));
        return next_space(h, c, r);
    };
    let done = g.reconcile(&members, &|d| list.listed(d), &ins, &outs, rand);
    let mut ops = done.ops;
    let retired = match g.retire_superseded(&retiring, blake3::derive_key("craftworks 2026-10-27 node retire", &rand)) {
        Ok(o) => o,
        Err(why) => {
            followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_WAIT, &format!("{}: a replaced member not taken out — {why}", m.name));
            Vec::new()
        }
    };
    ops.extend(retired);
    // AN OPERATION TOO LARGE FOR A ROW is stored as a file — new contracts, which reach the network only from a page
    // (`upkeep::creates`, as a re-key's new pieces): then the change is a page's, and nothing of it is kept here (a
    // generation nobody else could ever read).
    if !crate::upkeep::creates() && ops.iter().any(|op| !inline(op)) {
        followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_WAIT, &format!("{}: the key change has an operation too large for a row: a page stores it (a contract made here stays on this node)", m.name));
        return next_space(h, c, r);
    }
    crate::account_round::keep_generations(h, &r.member, Some(r.space), &mut g, (merged.waiting == 0).then_some(&list));
    // Each operation in its row; a large one stored as a FILE first, its row naming it (`members::keyop_*`, the page's
    // too).
    let mut rows: Vec<(Vec<u8>, Option<Vec<u8>>)> = Vec::new();
    let mut large: Vec<String> = Vec::new();
    for op in &ops {
        let key = craftworks_rules::members::keyop_key(op);
        if inline(op) {
            rows.push((key.into_bytes(), Some(hex(op).into_bytes())));
        } else {
            h.set_secret(&out_op_key(&key), op);
            large.push(key);
        }
    }
    // BESIDE EACH ADD, ITS MEMBER's BINDING (#68, FOUNDATION "THE BINDING TRAVELS WITH THE ADD"): the card value this
    // node read for it (`b/<member>`), so no fresh merge waits on whose it is after its card stops naming it.
    let have: Vec<Vec<u8>> = r.reading.rows("pub-keyops").into_iter().map(|(k, _)| k).collect();
    for did in &done.added {
        for (_, id, _) in members.iter().filter(|(d, _, _)| d == did) {
            let key = craftworks_rules::members::binding_key(id).into_bytes();
            if let Some((_, v)) = values.iter().find(|(x, _)| x == id).filter(|_| !have.contains(&key)) {
                rows.push((key, Some(v.clone())));
            }
        }
    }
    // …and every binding it OWES as a merger (`owed`, above): once each.
    for row in owed {
        if !rows.iter().any(|(k, _)| *k == row.0) {
            rows.push(row);
        }
    }
    let written: Vec<[u8; 32]> = rows.iter().filter_map(|(k, _)| craftworks_rules::members::binding_member(std::str::from_utf8(k).ok()?)).collect();
    bound_mine_add(h, &r.member, &r.space, &written);
    let names = |v: &[String]| v.iter().map(|d| d.get(12..20).unwrap_or(d).to_string()).collect::<Vec<_>>().join(", ");
    followed(
        h,
        &r.member,
        &r.space,
        craftworks_rules::steps::KEYS_RECONCILED,
        &format!("{}: {} added ({}), {} removed ({}), one key change{}{}", m.name, done.added.len(), names(&done.added), done.removed.len(), names(&done.removed), if large.is_empty() { String::new() } else { format!(" — {} stored as files", large.len()) }, if done.not.is_empty() { format!(" — {}", done.not.join("; ")) } else { String::new() }),
    );
    if !large.is_empty() {
        return write_file(h, c, r, m, large, rows);
    }
    write(h, c, r, m, "pub-keyops", rows, false)
}

/// Whether an operation goes in its row (`members::keyop_inline`, the page's too) — a test may send every one to a
/// file (a large operation needs a large group).
fn inline(op: &[u8]) -> bool {
    #[cfg(test)]
    if ALL_AS_FILES.with(|f| f.get()) {
        return false;
    }
    craftworks_rules::members::keyop_inline(op)
}
#[cfg(test)]
thread_local! {
    pub(crate) static ALL_AS_FILES: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// A key operation read from its file, kept here by its key (its bytes never change: content-addressed).
fn file_op_key(key: &str) -> Vec<u8> {
    [b"identity_upkeep/keyop-file/".as_slice(), key.as_bytes()].concat()
}
/// A large operation this round made, held until its file is stored.
fn out_op_key(key: &str) -> Vec<u8> {
    [b"identity_upkeep/keyop-out/".as_slice(), key.as_bytes()].concat()
}
/// A part of the file being read.
fn part_key(g: u64) -> Vec<u8> {
    [b"identity_upkeep/keyop-read/part/".as_slice(), &g.to_be_bytes()].concat()
}
/// Where `file_io` keeps a key operation's read and write between calls.
const READ_SLOT: &[u8] = b"keyop-read/";
const WRITE_SLOT: &[u8] = b"keyop-write/";

/// The first of `files` READ (`file_io::FileRead`, from the reference its row names).
fn read_file<H: Host>(h: &mut H, c: &Held, mut r: Round, m: &Mandate, mut files: Vec<(String, String)>) -> Vec<Io> {
    while !files.is_empty() {
        let (key, f) = files.remove(0);
        let refd: serde_json::Value = serde_json::from_str(&f).unwrap_or_default();
        let (Some(fk), Some(root)) = (refd["key"].as_str().and_then(unhex32), refd["root"].as_str().and_then(unhex32)) else {
            r.files_unread.push(key);
            continue;
        };
        let (read, io) = FileRead::start(READ_SLOT, &c.piece, fk, root);
        r.step = Step::KeyFileRead { key, read, parts: 0, rest: files };
        keep(h, Some(&r));
        return io;
    }
    // Every file read (or not this round): the operations merged.
    let now = identity::upkeep_now_ms(h);
    reconcile(h, c, r, m, now)
}

/// An answer to the file read: its parts kept; whole, checked against its key (`members::keyop_file_ok`, the
/// page's too) and kept by it; then the next file.
pub(super) fn file_got<H: Host>(h: &mut H, c: &Held, mut r: Round, m: &Mandate, id: [u8; 32], state: Option<Vec<u8>>, now_ms: u64) -> Vec<Io> {
    let Step::KeyFileRead { key, mut read, mut parts, rest } = r.step.clone() else { return Vec::new() };
    if !read.wants(&id) {
        return Vec::new();
    }
    let failed = |h: &mut H, mut r: Round, why: String| {
        followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_OPS_UNREAD, &format!("{}: a key operation's file did not read — {why}", m.name));
        r.files_unread.push(key.clone());
        read_file(h, c, r, m, rest.clone())
    };
    let io = match read.got(h, &c.piece, id, state) {
        Err(why) => return failed(h, r, why),
        Ok(Read::Io(io)) => io,
        Ok(Read::Part(g, plain)) => {
            h.set_secret(&part_key(g), &plain);
            parts = g + 1;
            match read.next(h, &c.piece) {
                Err(why) => return failed(h, r, why),
                Ok(io) => io,
            }
        }
    };
    if read.done() {
        let op: Vec<u8> = (0..parts).flat_map(|g| h.get_secret(&part_key(g)).unwrap_or_default()).collect();
        for g in 0..parts {
            h.set_secret(&part_key(g), &[]);
        }
        if !craftworks_rules::members::keyop_file_ok(&key, &op) {
            return failed(h, r, "its bytes are not the operation its row names".into());
        }
        h.set_secret(&file_op_key(&key), &op);
        let _ = now_ms;
        return read_file(h, c, r, m, rest);
    }
    r.step = Step::KeyFileRead { key, read, parts, rest };
    keep(h, Some(&r));
    io
}

/// The first of the `large` operations STORED as a public file of the space (`file_io::FileWrite`, as a page's put:
/// keyed by its content alone).
fn write_file<H: Host>(h: &mut H, c: &Held, mut r: Round, m: &Mandate, mut large: Vec<String>, rows: Vec<(Vec<u8>, Option<Vec<u8>>)>) -> Vec<Io> {
    let Some(key) = (!large.is_empty()).then(|| large.remove(0)) else {
        return write(h, c, r, m, "pub-keyops", rows, false);
    };
    let op = h.get_secret(&out_op_key(&key)).unwrap_or_default();
    let fk = craftworks_files::content_key(blake3::hash(&op).as_bytes(), None);
    let mut w = FileWrite::new(WRITE_SLOT, fk, [0; 32], op.len() as u64);
    let io = w.part(h, &c.piece, 0, part_of(&op, 0));
    r.step = Step::KeyFileWrite { key, write: w, left: large, rows };
    keep(h, Some(&r));
    io
}
/// Part `g` of a file's bytes (its plan's).
fn part_of(b: &[u8], g: u64) -> &[u8] {
    let plan = craftworks_files::Plan::of(b.len() as u64);
    let per = plan.chunk * craftworks_files::GEN;
    let from = (g as usize * per).min(b.len());
    &b[from..(from + per).min(b.len())]
}

/// An answer to the file write: the next part, the index; stored, its row (`{ file: <reference> }`) and its listing
/// (`rules::rekey::file_ref` / `key_row_write`, the page's too) — then the next file.
pub(super) fn file_put<H: Host>(h: &mut H, c: &Held, mut r: Round, m: &Mandate, id: [u8; 32], ok: bool, now_ms: u64) -> Vec<Io> {
    let Step::KeyFileWrite { key, write: mut w, left, mut rows } = r.step.clone() else { return Vec::new() };
    if !w.wants(&id) {
        return Vec::new();
    }
    let op = h.get_secret(&out_op_key(&key)).unwrap_or_default();
    let step = match w.put(h, &c.piece, id, ok) {
        Ok(s) => s,
        Err(why) => {
            followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_WRITE, &format!("{}: a key operation's file was not stored — {why}", m.name));
            return next_space(h, c, r);
        }
    };
    let io = match step {
        Wrote::Io(io) => io,
        Wrote::Part(g) if (g + 1) < craftworks_files::Plan::of(w.size()).gens => w.part(h, &c.piece, g + 1, part_of(&op, g + 1)),
        Wrote::Part(_) => match w.index(&c.piece) {
            Ok(io) => io,
            Err(why) => {
                followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_WRITE, &format!("{}: a key operation's file was not stored — {why}", m.name));
                return next_space(h, c, r);
            }
        },
        Wrote::Done(root) => {
            let id = hex(root);
            let space = hex(r.space);
            let refd = craftworks_rules::rekey::file_ref(&id, Some(&space), &w.key(), &root, &[0; 32], w.size(), "file", "application/octet-stream");
            rows.push((key.clone().into_bytes(), Some(serde_json::json!({ "file": refd }).to_string().into_bytes())));
            let fields = serde_json::json!({ "key": hex(w.key()), "root": id, "b": hex([0u8; 32]), "h": hex(blake3::hash(&op).as_bytes()), "pub": true, "app": "members", "n": -1 });
            let (k, v) = craftworks_rules::rekey::key_row_write(&id, fields.as_object().expect("an object"), now_ms);
            r.listing.push((k.into_bytes(), Some(v.into_bytes())));
            h.set_secret(&out_op_key(&key), &[]);
            return write_file(h, c, r, m, left, rows);
        }
    };
    r.step = Step::KeyFileWrite { key, write: w, left, rows };
    keep(h, Some(&r));
    io
}

/// The space's `files` table read, to list the files written in it.
pub(super) fn list_files<H: Host>(h: &mut H, c: &Held, mut r: Round, m: &Mandate) -> Vec<Io> {
    let (epochs, dids) = crate::upkeep::readers(h, &r.member, m);
    let (reading, io) = crate::upkeep::members_read(h, &r.member, &c.codes(), r.space, epochs, &dids, &["files"]);
    r.reading = reading;
    r.step = Step::ListFiles;
    keep(h, Some(&r));
    io
}

/// ONE STEP of writing `rows` into this member's feed of `table` (listing first when the feed is new, a flush when
/// due — then the rows again once answered).
pub(super) fn write<H: Host>(h: &mut H, c: &Held, mut r: Round, m: &Mandate, table: &str, rows: Vec<(Vec<u8>, Option<Vec<u8>>)>, blocks_put: bool) -> Vec<Io> {
    let nonce: [u8; 12] = identity::upkeep_random(h).map(|b| b[..12].try_into().expect("12")).unwrap_or([0; 12]);
    match write::rows(h, &r.member, &c.codes(), &mut r.reading, table, &rows, nonce, blocks_put, crate::upkeep::creates()) {
        Ok(Next::Done(sent)) => {
            r.step = Step::Keys { table: table.into(), rows: Vec::new(), waiting: sent.confirm, blocks: false };
            keep(h, Some(&r));
            sent.io
        }
        Ok(Next::More(sent)) => {
            r.step = Step::Keys { table: table.into(), rows, waiting: sent.confirm, blocks: sent.blocks };
            keep(h, Some(&r));
            sent.io
        }
        Err(why) => {
            followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_WRITE, &format!("{}: the key operations were not written — {why}", m.name));
            next_space(h, c, r)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A CARD NAMING ANOTHER MEMBER NOW (a kicked member's card rewritten — 10-28 review): the one it named before KEPT,
    /// whose it is, for every fresh merge of its history and to take it out. CONTROL: the same member named again keeps
    /// nothing apart.
    #[test]
    fn a_member_a_card_named_before_is_kept() {
        let mut h = crate::testhost::Map::default();
        let (me, space) = ([1u8; 32], [2u8; 32]);
        learn(&mut h, &me, &space, &[("did:b".into(), [0xB1; 32], [0x11; 32])], 1);
        learn(&mut h, &me, &space, &[("did:b".into(), [0xB1; 32], [0x11; 32])], 2);
        assert!(earlier_members(&h, &me, &space).is_empty(), "control: the same member — nothing kept apart");
        let now = learn(&mut h, &me, &space, &[("did:b".into(), [0xB2; 32], [0x12; 32])], 3);
        assert_eq!(now, vec![("did:b".to_string(), [0xB2; 32], [0x12; 32])], "the card's member now");
        assert_eq!(earlier_members(&h, &me, &space), vec![("did:b".to_string(), [0xB1; 32], [0x11; 32])], "the one it named before, kept");
    }
}
