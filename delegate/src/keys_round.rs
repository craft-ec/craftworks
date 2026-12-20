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


use craftworks_groups::{Account, Group, ListCheck};
use craftworks_identity::{self as identity, Host, Mandate};

use super::{followed, governance, hex, keep, next_space, Io, Round, Step};
use crate::picture::{learn_inbox_keys};
pub(crate) use crate::picture::{inbox_keys_kept, known};
use crate::rekey_round::Held;
use crate::file_io::{FileRead, FileWrite, Read, Wrote};
use crate::write::{self, Next};
use craftworks_identity::unhex32;

/// The most cards a round reads (the rest the next round): their decoding is the round's duty time.
pub(crate) const CARDS_A_ROUND: usize = 8;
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
/// The spaces a WHOLE picture of this node listed its account in (`member ‖ space` → [1]): never said `not-listed` after.
const LISTED_ONCE: &[u8] = b"identity_keys/listed-once/";
fn listed_once<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32]) {
    if !was_listed(h, member, space) {
        h.set_secret(&[LISTED_ONCE, &member[..], &space[..]].concat(), &[1]);
    }
}
fn was_listed<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> bool {
    #[cfg(test)]
    if NO_LISTED_ONCE.with(|f| f.get()) {
        return false;
    }
    h.get_secret(&[LISTED_ONCE, &member[..], &space[..]].concat()).is_some_and(|b| b == [1])
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL: an act there and not counted names nobody (the counted list alone).
    pub(crate) static NO_ACTS_NAMED: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL: a space this node's whole picture listed it in judged again from each read alone.
    pub(crate) static NO_LISTED_ONCE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (recovery, 12-09): a space only known of judged `listed` whatever its list says.
    pub(crate) static KNOWN_ALL_LISTED: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (d72a7cb): an operation waiting asks its feeds' next steps four times, then lets them go.
    pub(crate) static WAITING_LET_GO: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (5d54195): a tree placing a member its whole list puts out, the removal another's, asks
    /// nothing — it waits on a push.
    pub(crate) static NO_LIST_EVIDENCE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
fn no_list_evidence() -> bool {
    #[cfg(test)]
    return NO_LIST_EVIDENCE.with(|f| f.get()) || std::env::var("SIM_NO_LIST_EVIDENCE").is_ok();
    #[cfg(not(test))]
    false
}
fn waiting_let_go() -> bool {
    #[cfg(test)]
    return WAITING_LET_GO.with(|f| f.get()) || std::env::var("SIM_WAITING_LET_GO").is_ok();
    #[cfg(not(test))]
    false
}
/// WHETHER AN ACT THIS ROUND READ — counted or not — lets `did` in or puts it out (`gov::entry_move`; a row's `by` is its
/// feed's writer's account, as the replay fills it): a newcomer's own `join`, resting on keys still to come, is one.
fn acts_name(r: &Round, did: &str) -> bool {
    #[cfg(test)]
    if NO_ACTS_NAMED.with(|f| f.get()) {
        return false;
    }
    let by: std::collections::BTreeMap<String, &String> = r.reading.writer_dids.iter().map(|(n, d)| (crate::table::hex(n), d)).collect();
    r.reading.rows("acts").into_iter().chain(r.reading.rows("pub-acts")).any(|(_, row)| {
        let Ok(mut a) = serde_json::from_slice::<serde_json::Value>(&row.value) else { return false };
        if a.get("by").is_none() {
            if let (Some(o), Some(d)) = (a.as_object_mut(), by.get(&crate::table::hex(&row.id.0))) {
                o.insert("by".into(), serde_json::Value::String((*d).clone()));
            }
        }
        craftworks_gov::entry_move(&a).is_some_and(|(_, d)| d == did)
    })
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
    // (A space only KNOWN OF — `identity::MANDATE_KNOWN` — is judged, never answered or asked for: `keys_reconcile`.)
    if let Some(gov) = governance(h, &r, now_ms).filter(|_| m.state != identity::MANDATE_KNOWN) {
        let keys = learn_inbox_keys(h, &r.member, &r.space, &r.reading.inbox_keys);
        io.extend(crate::history_round::entered(h, &r.member, &r.space, &keys, now_ms));
        // (A KEY A READ HERE FOUND MISSING whose ask waited on the owner's inbox key — `history_round::gaps`: asked by
        // this round, with the keys its read learned. G2c 3c.)
        io.extend(crate::history_round::gap_ask(h, &r.member, &r.space, &gov.roster, &m.owner, &keys, now_ms));
        // (AN ASK WAITING ON ITS ASKER's INBOX KEY whose card this read found naming none: that copy let go and read
        // again — `history_round::card_without_inbox`, 12-13.)
        crate::history_round::card_without_inbox(h, &r.member, &r.space, &r.reading.cards_no_inbox, &keys);
    }
    io.extend(keys_reconcile(h, c, r, m, now_ms));
    io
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
fn keys_reconcile<H: Host>(h: &mut H, c: &Held, mut r: Round, m: &Mandate, now_ms: u64) -> Vec<Io> {
    let Some(gov) = governance(h, &r, now_ms) else { return next_space(h, c, r) };
    let Some(seed) = identity::upkeep_space_member(h, &r.member) else {
        followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_NO_MEMBER, &format!("{}: the account's data key is not held here: its keys are a page's", m.name));
        return next_space(h, c, r);
    };
    // THE SPACE's TREE AS MERGED BEFORE (FOUNDATION §3 R7 — 11-04, k68: every pass merged every operation from an empty
    // tree, verifying each signature again; the keys round's compute was most of a wake-up's 200–800 ms): the saved tree
    // (`Group::save`, the page's saved trees the same) taken, and only what it does not hold merged.
    let (mut g, saved) = tree_for(h, &r.member, &r.space, &seed);
    // THE PICTURE (`picture::space`, G2c — the one builder of the space's key inputs, and the one judge of whether they
    // are whole): our check (`groups::ListCheck`, the page's too: each member's leaf as published — an add is taken only
    // with it), the members learned from cards, this node's own account, the members their accounts replaced, the
    // members bound by their adds (#68), the operations (one large stored as a file: read first), whom the list lets in
    // and puts out.
    let pic = match crate::picture::space(h, &c.tail, &r, m, &gov, &seed, now_ms) {
        Ok(p) => p,
        Err(to_read) => return read_file(h, c, r, m, to_read),
    };
    let (list, members, ops) = (&pic.list, &pic.members, &pic.ops);
    // (A measuring build names each operation read, by hash and issuer — 11-04: an add waited on "2 predecessor(s) on
    // no feed read here", and only this node's tree knew whose they were.)
    #[cfg(feature = "spend")]
    identity::upkeep_trace(h, &[format!(
        "keys [{}]: ops read {}",
        identity::hex(&r.space[..6]),
        ops.iter().filter_map(|o| craftworks_groups::op_info(o)).map(|(hash, kind, preds, by)| format!("{}:{kind} by {} on [{}]", identity::hex(&hash[..4]), identity::hex(&by[..4]), preds.iter().map(|p| identity::hex(&p[..4])).collect::<Vec<_>>().join(" "))).collect::<Vec<_>>().join("; ")
    )]);
    // 1–2. THE OPERATIONS merged through our check, in any order (`Group::merge_all`: the one loop, the page's too).
    let mut merged = g.merge_all(ops, list);
    // (What the saved tree holds that NO FEED holds and our check admits — written again below from a whole picture,
    // its author's signature as it was: `Group::unpublished`, members.js's rule — G2c phase 2: the node merged them and
    // never wrote them, so an operation its own write lost — a fork past it — stayed on no feed while every page was
    // closed, and every operation built on it waited for good.)
    let lost: Vec<Vec<u8>> = if saved && !no_republish() { g.unpublished(ops, list) } else { Vec::new() };
    // (The saved tree HOLDS what the read does not — its position is not the network's (a fork, a reorder): merged again
    // afresh, and said — from the read AND what it holds that our check admits (`Group::rebuilt`, the page's too: its
    // own key change, not read back yet, is never dropped).)
    if !lost.is_empty() {
        identity::upkeep_trace(h, &[format!("keys [{}]: the saved tree holds operations the read does not — merged again afresh, those held too", identity::hex(&r.space[..6]))]);
        (g, merged) = g.rebuilt(&r.space, ops, &[], list);
        keep_tree(h, &r.member, &r.space, &g);
    } else if merged.fresh > 0 || !saved {
        keep_tree(h, &r.member, &r.space, &g);
    }
    // (AN OPERATION WAITING — on a predecessor no feed read here holds, or an act this read lacks: EVIDENCE that a feed
    // read here stands behind a step its writer made — VERSIONED COPIES, `versioned::next`: each feed's next step read
    // from its copy.)
    // A STANDING WAIT (G2c 3c/3d.8 — the one rule: a picture reads until it holds every version a record it holds
    // names; an operation names its predecessors): its feeds' next steps asked while it waits, never let go, the space
    // judged again at the next pass. (Sim kick+join seed 749 at 1000 seeds: D's push of A's key operations' seq 3 lost;
    // C's key change built on A's update there waited at D; the four asks of seq 3 went out before A made it, then the
    // let-go (`GONE_FOR`, 8 wake-ups) — D held "1 waiting" one step behind through the first rest. Its own write still
    // out is no reason to wait less: the picture is short for it until it is answered — `Missing::OwnWriteOut`.)
    if merged.waiting > 0 {
        crate::versioned::next(h, &r.member, &r.space, &r.reading, &c.tail, "an operation waits on what no feed read here holds", !waiting_let_go());
    }
    // (ITS HISTORY ASKED AND NOT ANSWERED — a standing picture too: an answer's name is on its answerer's card, a step
    // this read may stand behind, its push lost — G2c 3c/3d.7, sim create seed 160 at 1000 seeds: A's card naming its
    // answer to B pushed to B and lost, B waited on freenet's heal. Each card's and feed's next step read; judged again.)
    else if crate::history_round::asking_now(h, &r.member, &r.space) {
        crate::versioned::next(h, &r.member, &r.space, &r.reading, &c.tail, "its history asked and not answered", true);
    }
    // (Each add waiting on a card: that account's card read next round — by the act the add names.)
    let card_now: Vec<String> = merged.waiting_cards.iter().filter_map(|a| list.acts.get(a)).filter(|(inn, _)| *inn).map(|(_, d)| d.clone()).collect();
    set_first(h, &r.member, &r.space, &card_now);
    // A SHORT PICTURE still MERGES what our check takes (K4 fix, the page's too): an operation taken on a short read is
    // taken on the whole one too; one it does not take waits for the whole list (DEFERRED, never refused). Its generations
    // kept; nothing reconciled — judged against a list read short, the adds of every account it missed would be refused
    // (R4). (Merging nothing deadlocked a member one generation behind: the acts sealed with the generation it lacked,
    // its list never read whole.) SHORT TOO while this round's writers bag names an account it did not read
    // (`Missing::AccountNamedUnread`: its acts unread, an add naming one is a missing input, never a fact; the round that
    // reads it runs at once — 11-27, k90-kick-closed on fz: the round that first named C took B out on a tree without A's
    // add of C, refused "no act allowing it", and the round run again for C found two heads and made a SECOND key change).
    // No proof, no decision (`decide`).
    let proof = match pic.whole() {
        crate::picture::Whole::Whole(p) => p,
        crate::picture::Whole::Short(missing) => {
            crate::decide::keep_generations::<_, ListCheck>(h, &r.member, Some(r.space), &mut g, None);
            // (Its inputs held from the page's word let go: the next round reads them anew — `door::let_go_page_copies`.)
            crate::door::let_go_page_copies(h, &r.inputs);
            followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_SHORT, &format!("{}: {} — what the check takes merged, {} deferred; nothing reconciled this round{}", m.name, crate::picture::said(&missing), merged.refused.len(), if r.reading.card_says.is_empty() { String::new() } else { format!("; cards: {}", r.reading.card_says.join(", ")) }));
            return next_space(h, c, r);
        }
    };
    let (refused, waiting) = (merged.refused.len(), merged.waiting);
    let why: Vec<String> = merged.refused.iter().take(2).map(|w| w.chars().take(80).collect()).collect();
    // 3. THE GENERATIONS: the space's epochs on this node (the mark moved only from a SETTLED picture: nothing waiting).
    let settled = crate::picture::settled(proof, &merged);
    crate::decide::keep_generations(h, &r.member, Some(r.space), &mut g, settled.map(|s| (list, s)));
    // NOT ON ITS LIST, read whole (`decide::not_listed`): said — the page forgets the space on this word, never on its
    // own read — and nothing else decided here (it adds, enters, reconciles nothing).
    // (…and never of a space a whole picture of this node's LISTED it in: the list drops an account only by an act putting
    // it out — a whole read listing it no longer, with no such act, read an earlier state, never a fact.)
    let me_did = pic.own.first().map(|c| c.0.clone()).unwrap_or_default();
    let on = craftworks_groups::Check::listed(&pic.list, &me_did);
    if on {
        listed_once(h, &r.member, &r.space);
    }
    // A SPACE THIS ACCOUNT KNOWS OF AND DOES NOT LIST (`identity::MANDATE_KNOWN` — a row its list held, taken out: a v465
    // page forgot every space whose owner's key operations it read empty, 12-09 gate-3): JUDGED from this whole picture,
    // its word each round — `listed` (the page puts it back) or `not-listed` (it stays out: a real kick) — nothing else.
    if m.state == identity::MANDATE_KNOWN {
        #[cfg(test)]
        let on = on || KNOWN_ALL_LISTED.with(|f| f.get());
        let on = on || pic.list.owner == me_did;
        followed(h, &r.member, &r.space, if on { craftworks_rules::steps::LISTED } else { craftworks_rules::steps::NOT_LISTED }, &format!("{}: a space this account knows of, {} its list read whole", m.name, if on { "on" } else { "not on" }));
        return next_space(h, c, r);
    }
    if !was_listed(h, &r.member, &r.space) && crate::decide::not_listed(&pic, proof, acts_name(&r, &me_did)) {
        // (A SPACE ITS MANDATE NAMES, read whole without it: evidence an act listing it was not read here — each feed's
        // next step read from its copy, `versioned::next`.)
        crate::versioned::next(h, &r.member, &r.space, &r.reading, &c.tail, "a space its mandate names lists it not", true);
        followed(h, &r.member, &r.space, craftworks_rules::steps::NOT_LISTED, &format!("{}: this account is not on the space's list, read whole ({} listed): not this person's space", m.name, gov.roster.len()));
        return next_space(h, c, r);
    }
    // THE TREE MADE by its creator's node, or ENTERED BY ITSELF (`decide::create`, `decide::enter` — members.js
    // `reconcileNow`'s, G2c phase 2: the node did neither; with the creator's page or the admitter's node away the
    // account stayed out of the tree for good).
    let mut made: Vec<Vec<u8>> = Vec::new();
    let mut entered = false;
    if !g.placed() {
        match crate::decide::create(&mut g, &pic, proof, merged.waiting, &r.space, &seed) {
            Ok(Some(op)) => made.push(op),
            Ok(None) => {}
            Err(why) => followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_WAIT, &format!("{}: the tree not made — {why}", m.name)),
        }
        if made.is_empty() {
            if let Some(rand) = identity::upkeep_random(h) {
                match crate::decide::enter(&mut g, &pic, proof, rand) {
                    Ok(ops) => {
                        entered = !ops.is_empty();
                        made.extend(ops);
                    }
                    Err(why) => followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_WAIT, &format!("{}: not entered by itself — {why}", m.name)),
                }
            }
        }
        if !made.is_empty() {
            keep_tree(h, &r.member, &r.space, &g);
            crate::decide::keep_generations(h, &r.member, Some(r.space), &mut g, settled.map(|s| (list, s)));
            followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_RECONCILED, &format!("{}: {}", m.name, if entered { "this account, on the list, entered the space's tree by itself" } else { "the tree made by its creator" }));
        }
    }
    identity::upkeep_set_placed(h, &r.member, Some(r.space), g.placed());
    let placed = g.members();
    // (WHOM the tree places, said to a page in `Decided.members` — G2c 3b: the page shows the node's tree.)
    identity::upkeep_set_tree_members(h, &r.member, Some(r.space), &placed);
    // (…and WHOSE: each placed member's account as this whole picture's list names it — `Decided.accounts`, G2c 3e: the
    // page shows whose keys are current from this, never from a card it reads itself.)
    let accounts: Vec<String> = placed.iter().filter_map(|id| list.by_member.get(id).cloned()).collect::<std::collections::BTreeSet<_>>().into_iter().collect();
    identity::upkeep_set_tree_accounts(h, &r.member, Some(r.space), &accounts);
    // (…and THE GENERATION a new files salt is made from — `name_salt`.)
    name_salt(h, &r, &pic, &mut g);
    // THE BRIDGE CROSSED, once (`cross_bridge`, members.js `crossBridge` — G2c 3b).
    let bridged = cross_bridge(h, &r);
    if bridged > 0 {
        followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_RECONCILED, &format!("{}: {bridged} epoch(s) of its history kept from the bridge", m.name));
    }
    // 4. RECONCILE (the picture whole: its proof).
    if !g.placed() {
        // (NOT PLACED on a whole picture of a space its mandate names: evidence a step adding it was not read here.)
        crate::versioned::next(h, &r.member, &r.space, &r.reading, &c.tail, "this account is not placed in a space its mandate names", true);
        followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_NOT_PLACED, &format!("{}: this account is not in the tree yet ({} waiting: {}; {refused} refused: {}; {} card(s) name a member, {} operation row(s){})", m.name, waiting, merged.waits.iter().take(3).map(|w| w.chars().take(90).collect::<String>()).collect::<Vec<_>>().join(" / "), why.join(" / "), members.len(), r.reading.rows("pub-keyops").len(), if r.reading.card_says.is_empty() { String::new() } else { format!("; cards: {}", r.reading.card_says.join(", ")) }));
        return next_space(h, c, r);
    }
    // THIS NODE's ACCOUNT PUT OUT (`decide::put_out`, the page's too): it writes no key operation — its remover's
    // reconcile takes it out with the one key change. (Its own card read or not: its account is `own`.)
    if crate::decide::put_out(&g, &pic, proof) {
        followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_WAIT, &format!("{}: this account is put out of the space: it writes no key operation (its remover takes it out)", m.name));
        return next_space(h, c, r);
    }
    // THE BINDINGS THIS NODE OWES (#68): each member its tree places by an add it merged — none visible, or one that
    // entered by itself — bound in ITS feed too, once (`groups::bindings_owed`, the page's too).
    let my_id: [u8; 32] = Account::of(&seed).id.0.to_bytes();
    let owed = if no_bindings() { Vec::new() } else { owed_bindings(&r, ops, &placed, &my_id, &bound_mine(h, &r.member, &r.space), &pic.values) };
    // (The REPLACED members still placed: taken out with the reconcile — K8.7.)
    let retiring: Vec<[u8; 32]> = pic.superseded.iter().map(|(_, id, _)| *id).filter(|id| placed.contains(id)).collect();
    // WHAT THIS ROUND WRITES WHATEVER THE RECONCILE DOES: the tree's root or this account's own entry (its add, its key
    // change — with its member's binding, as an adder writes one), and every operation no feed holds (`lost`).
    let mut extra: Vec<(Vec<u8>, Option<Vec<u8>>)> = Vec::new();
    for op in made.iter().chain(&lost) {
        let key = craftworks_rules::members::keyop_key(op).into_bytes();
        if inline(op) && !extra.iter().any(|(k, _)| *k == key) {
            extra.push((key, Some(hex(op).into_bytes())));
        }
    }
    if entered && !no_bindings() {
        let key = craftworks_rules::members::binding_key(&my_id).into_bytes();
        if let Some((_, v)) = pic.values.iter().find(|(x, _)| *x == my_id).filter(|_| !r.reading.rows("pub-keyops").contains_key(&key)) {
            extra.push((key, Some(v.clone())));
        }
    }
    if !lost.is_empty() {
        followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_RECONCILED, &format!("{}: {} operation(s) no feed held, written again from this node's tree", m.name, lost.len()));
    }
    // …and ITS HISTORY ASKED, an account that entered by itself (FOUNDATION "Members and keys" (f), members.js's ask in
    // the same step): what the members wrote before it entered is sealed with generations it never held.
    let mut asked: Vec<Io> = Vec::new();
    if entered {
        let below = g.generations().into_iter().map(|(n, _)| n).max().map_or(0, |n| n + 1);
        asked = crate::history_round::ask(h, &r.member, &r.space, below, &gov.roster, &m.owner, &r.reading.inbox_keys, now_ms, "it entered by itself");
        // (…its asks NAMED in the entry's own step too — `history_round::named`.)
        #[cfg(test)]
        let named = !crate::history_round::NO_NAMED.with(|f| f.get());
        #[cfg(not(test))]
        let named = true;
        if named {
            crate::history_round::named(h, &r.member, &r.space, &asked);
        }
    }
    // (The names still owed this member's feed — this step's asks, or an earlier entry's not yet held: `feed_owed`.)
    extra.extend(crate::history_round::feed_owed(h, &r.member, &r.space, &r.reading.rows("pub-keyops")));

    // (A page about to write asked: a key change alone is this node's — `decide::due`.)
    let writer = crate::upkeep::take_writer(h, &r.member, &r.space);
    // (The departures this node recorded and has not written yet — a round dropped midway, a write refused: every
    // decided round of the space writes them, after its key operations — `Round::then`.)
    // (…and a removal's departed record its remover's node never wrote, this node its successor — `departed_takeover`.)
    departed_takeover(h, &r, &c.tail, &pic);
    // (…and where this account's DROPPED DEVICES stood — `retire_dropped`, moderation.js `retire` before.)
    retire_dropped(h, &r, m);
    r.then = departed_owed(h, &r.member, &r.space);
    // (…and a space's FIRST SALT its page's upload asked for — `first_salt`, G2c 4a — after them.)
    let (salt, ask) = first_salt(h, &r, m, &gov.roster, now_ms, &mut g);
    asked.extend(ask);
    if let Some(salt) = salt {
        r.then.push(salt);
    }
    // (…and THE ACTS this node owes the space's list — `acts`, G2c 4a: its roster public, a member whose level ran out
    // put out — after them; and the space in Discover's list.)
    asked.extend(owe_acts(h, &mut r, m, &gov, &me_did));
    // (`decide::due`: reconcile's own conditions, the page's too — and whose a key change alone is.)
    if retiring.is_empty() && !crate::decide::due(h, &r.member, &r.space, &mut g, &pic, proof, writer) {
        // (PLACED BUT NOT IN NOW, the removal ANOTHER's — its remover's, `SpacePicture::takes_out`: the whole list no
        // longer naming a member the tree places IS EVIDENCE a step removing it exists — a STANDING WAIT: each key-
        // operations, acts and catalog feed's next step read from its copy, the round judged again each pass until the
        // tree holds the removal. Live k90 r1 on 5d54195: A's node removed B in its key operations' seq 3; C's node held
        // them at seq 2 (the push lost, its re-read queued and not followed — the 240-subscription cap) and said "3
        // placed; listed 2" every round, asking nothing: nothing it held named seq 3.)
        let out_now = g.out_now(list);
        if !out_now.is_empty() && !no_list_evidence() {
            crate::versioned::next(h, &r.member, &r.space, &r.reading, &c.tail, "placed but not in now: its removal is its remover's", true);
            // (…JUDGED AGAIN EVERY WAKE-UP, not on a standing turn (`upkeep::stand`): this wait is BOUNDED — it ends by a
            // removal, its remover's or its successor's — and the takeover's evidence counts the wake-ups it ran
            // (`takeover`: sim kick-remover-down, a re-judge every 3 wake-ups left B placed at rest in 5 of 40 seeds).)
            crate::upkeep::mark(h, vec![(r.member, r.space)]);
        }
        // (…and ITS REMOVER's NODE AWAY BY THE EVIDENCE: its successor takes the removal over — `takeover`.)
        takeover(h, &r, &c.tail, &pic, &out_now);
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
        // (In step, but bindings owed, the tree made or entered, or operations no feed holds: written alone — no key
        // change of the reconcile's.)
        let mut rows = extra;
        for row in owed {
            if !rows.iter().any(|(k, _)| *k == row.0) {
                rows.push(row);
            }
        }
        if !rows.is_empty() {
            let written: Vec<[u8; 32]> = rows.iter().filter_map(|(k, _)| craftworks_rules::members::binding_member(std::str::from_utf8(k).ok()?)).collect();
            bound_mine_add(h, &r.member, &r.space, &written);
            asked.extend(write(h, c, r, m, "pub-keyops", rows, false));
            return asked;
        }
        asked.extend(crate::upkeep::then_next(h, c, r));
        return asked;
    }
    // (A delegate has no randomness of its own: a key change draws from upkeep's pool.)
    let Some(rand) = identity::upkeep_random(h) else {
        followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_WAIT, &format!("{}: the tree is not the list — no randomness yet (a page stirs the pool)", m.name));
        return next_space(h, c, r);
    };
    let done = crate::decide::reconcile(&mut g, &pic, proof, rand);
    let mut ops = made.clone();
    ops.extend(lost.iter().filter(|o| !inline(o)).cloned());
    ops.extend(done.ops.iter().cloned());
    let retired = match crate::decide::retire(&mut g, proof, &retiring, blake3::derive_key("craftworks 2026-10-27 node retire", &rand)) {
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
    crate::decide::keep_generations(h, &r.member, Some(r.space), &mut g, settled.map(|s| (list, s)));
    // (A removal made in this round: the salt's generation named from the tree that holds it — `name_salt`.)
    name_salt(h, &r, &pic, &mut g);
    // Each operation in its row; a large one stored as a FILE first, its row naming it (`members::keyop_*`, the page's
    // too).
    let mut rows: Vec<(Vec<u8>, Option<Vec<u8>>)> = extra.into_iter().filter(|(k, _)| !ops.iter().any(|o| craftworks_rules::members::keyop_key(o).as_bytes() == k.as_slice())).collect();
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
    for did in done.added.iter().filter(|_| !no_bindings()) {
        for (_, id, _) in members.iter().filter(|(d, _, _)| d == did) {
            let key = craftworks_rules::members::binding_key(id).into_bytes();
            if let Some((_, v)) = pic.values.iter().find(|(x, _)| x == id).filter(|_| !have.contains(&key)) {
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
    // THE DEPARTED's FEEDS AS THEY STAND (moderation.js `departed`, P43/P44 — G2c phase 2: only a page recorded them),
    // by the node that takes the account out, beside its removal: what it writes after counts for no reader
    // (`departed`, `pub-departed`: each read, then written, after the key operations — `Round::then`).
    #[cfg(test)]
    let recorded = !NO_DEPARTED.with(|x| x.get());
    #[cfg(not(test))]
    let recorded = true;
    let mut rows_beside: Vec<(Vec<u8>, Option<Vec<u8>>)> = Vec::new();
    if recorded && !done.removed.is_empty() {
        let at = identity::upkeep_now_ms(h);
        let rows = departed_rows(&r, &done.removed, at);
        if !rows.is_empty() {
            followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_RECONCILED, &format!("{}: where {} departed device(s)' feeds stand recorded", m.name, rows.len()));
            let mut owed = departed_owed(h, &r.member, &r.space);
            for t in ["departed", "pub-departed"] {
                match owed.iter_mut().find(|(x, _)| x == t) {
                    Some((_, have)) => have.extend(rows.iter().filter(|(k, _)| !have.iter().any(|(x, _)| x == k)).cloned().collect::<Vec<_>>()),
                    None => owed.push((t.to_string(), rows.clone())),
                }
            }
            set_departed_owed(h, &r.member, &r.space, &owed);
            // …AND THE RECORD TRAVELS WITH THE REMOVAL (I-g, `members::departed_key`): each device's row beside the
            // removal, in this same key-operations step — the bytes owed (a round dropped and run again keeps the first),
            // so a remover away before its `departed` write leaves the record to its successor, who writes the SAME one
            // (`departed_takeover`).
            if let Some((_, owed_rows)) = owed.iter().find(|(t, _)| t == "departed") {
                for (k, _) in &rows {
                    let Some(dev) = std::str::from_utf8(k).ok().and_then(unhex32) else { continue };
                    if let Some((_, v)) = owed_rows.iter().find(|(x, _)| x == k) {
                        rows_beside.push((craftworks_rules::members::departed_key(&dev).into_bytes(), v.clone()));
                    }
                }
            }
            // (…the first salt asked, kept after them.)
            // (…and the acts owed, after it — `owe_acts`.)
            let after: Vec<_> = r.then.iter().filter(|(t, _)| t == "files" || t == "pub-acts").cloned().collect();
            r.then = owed;
            r.then.extend(after);
        }
    }
    for row in rows_beside {
        if !rows.iter().any(|(k, _)| *k == row.0) {
            rows.push(row);
        }
    }
    if !large.is_empty() {
        asked.extend(write_file(h, c, r, m, large, rows));
        return asked;
    }
    asked.extend(write(h, c, r, m, "pub-keyops", rows, false));
    asked
}

/// THE BRIDGE CROSSED (members.js `crossBridge`, moved here — G2c 3b): the space's `keys-history` (sealed with a
/// generation of its tree) carries the MLS epochs a space had before its tree (`e<epoch>`, written before K8.6 — nothing
/// writes one since) and the generations of a tree the space no longer has (`a<n>~<tag>`, 2^24 and up): each one HELD
/// by the identity for reading (`hold_epoch`), the storage then reads the space's history with it. Once per space and
/// member, from a read of the table WHOLE (every feed opened or not there): `CROSSED` set, the table no longer read.
/// (An `a<e>~` below 2^24 — another branch's key of a forked MLS epoch, a second secret for one epoch number — is no
/// epoch the identity can hold beside the epoch's own: the page's storage reads it, `storage.alternatesOf`.)
const CROSSED: &[u8] = b"identity_keys/bridge-crossed/";
pub(crate) fn crossed<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> bool {
    h.get_secret(&[CROSSED, &member[..], &space[..]].concat()).is_some_and(|b| b == [1])
}
/// (Tests: the space's bridge not crossed yet — its `keys-history` read again, a LOW feed.)
#[cfg(test)]
pub(crate) fn uncross_for_tests<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32]) {
    h.set_secret(&[CROSSED, &member[..], &space[..]].concat(), &[]);
}
const BELOW_TREE: u64 = 1 << 24;
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (G2c 3b): the node crosses no bridge — only a page did (members.js `crossBridge`).
    pub(crate) static NO_CROSS: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (G2c 3b): no operation no feed holds written again — only a page did (members.js `syncNow`).
    pub(crate) static NO_REPUBLISH: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (G2c 3b): no binding written beside an add or owed — only a page did (members.js `bind`).
    pub(crate) static NO_BINDINGS: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
fn no_cross() -> bool {
    #[cfg(test)]
    return NO_CROSS.with(|x| x.get());
    #[cfg(not(test))]
    false
}
fn no_republish() -> bool {
    #[cfg(test)]
    return NO_REPUBLISH.with(|x| x.get());
    #[cfg(not(test))]
    false
}
fn no_bindings() -> bool {
    #[cfg(test)]
    return NO_BINDINGS.with(|x| x.get());
    #[cfg(not(test))]
    false
}
/// The epochs the bridge's rows carry that this node held now (how many).
fn cross_bridge<H: Host>(h: &mut H, r: &Round) -> usize {
    if no_cross() || crossed(h, &r.member, &r.space) || !r.reading.asks("keys-history") || !r.reading.table_whole("keys-history") {
        return 0;
    }
    let mut n = 0;
    for (k, row) in r.reading.rows("keys-history") {
        let Ok(k) = std::str::from_utf8(&k) else { continue };
        let epoch = match k.as_bytes().first() {
            Some(b'e') => k[1..].parse::<u64>().ok(),
            Some(b'a') => k[1..].split('~').next().and_then(|e| e.parse::<u64>().ok()).filter(|e| *e >= BELOW_TREE),
            _ => None,
        };
        let (Some(e), Some(secret)) = (epoch, std::str::from_utf8(&row.value).ok().and_then(unhex32)) else { continue };
        if identity::epoch_secret(h, &r.member, r.space, e).is_none() && identity::hold_epoch(h, &r.member, Some(r.space), e, &secret) {
            n += 1;
        }
    }
    h.set_secret(&[CROSSED, &r.member[..], &r.space[..]].concat(), &[1]);
    n
}

/// THE DEPARTURES RECORDED AND NOT WRITTEN YET (`member ‖ space` → `[(table, rows)]`): kept until each table's write is
/// taken (`departed_written`) — a round that recorded them and was dropped before writing (a read of `pub-departed`
/// never answered, G2c phase 2 sim kick seed 3) leaves them to the next.
const DEPARTED_OWED: &[u8] = b"identity_keys/departed-owed/";
type Owed = Vec<(String, Vec<(Vec<u8>, Option<Vec<u8>>)>)>;
pub(crate) fn departed_owed<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> Owed {
    h.get_secret(&[DEPARTED_OWED, &member[..], &space[..]].concat()).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
fn set_departed_owed<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], owed: &Owed) {
    h.set_secret(&[DEPARTED_OWED, &member[..], &space[..]].concat(), &if owed.is_empty() { Vec::new() } else { bincode::serialize(owed).expect("rows encode") });
}
/// A departed table's write TAKEN: its rows owed no more.
pub(super) fn departed_written<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], table: &str) {
    let mut owed = departed_owed(h, member, space);
    let n = owed.len();
    owed.retain(|(t, _)| t != table);
    if owed.len() != n {
        set_departed_owed(h, member, space, &owed);
    }
}

/// THE GENERATION A SPACE's NEW FILES SALT IS MADE FROM (`Group::removal_generation`, G2c 3e), as this node's last whole
/// picture named it — none: no removal in its tree, or one this member does not reach.
const SALT_GEN: &[u8] = b"identity_keys/salt-gen/";
pub(crate) fn salt_generation<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> Option<u64> {
    h.get_secret(&[SALT_GEN, &member[..], &space[..]].concat()).and_then(|b| b.try_into().ok()).map(u64::from_le_bytes)
}
/// (Named anew: the files round begun for that space — a re-key it held for the salt goes on, `rekey_round::clean_now`.)
pub(crate) fn set_salt_generation<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], n: Option<u64>) {
    if salt_generation(h, member, space) != n {
        h.set_secret(&[SALT_GEN, &member[..], &space[..]].concat(), &n.map(|n| n.to_le_bytes().to_vec()).unwrap_or_default());
        if n.is_some() {
            crate::rekey_round::clean_now(h, member, space, true);
        }
    }
}
/// THE GENERATION A NEW FILES SALT IS MADE FROM — the first key change on the latest removal (`Group::removal_generation`)
/// — named only where THIS node writes it: the removal's own rule, ONE WRITER (G2c 3e — sim kick-open seed 0: A's node
/// salted from the first key change on B's removal it had read, C's node later from an old tab's concurrent one at the
/// same depth: two salts for one removal). The writer: the latest put-out account's REMOVER's node, or the node that TOOK
/// THE REMOVAL OVER by the evidence its remover is away (`takeover`) — never a successor by the act's age alone (sim
/// kick-open seed 20: C's node, the act 17 min old and A's salt unread, wrote a second; A's own old tab, the same member,
/// had made a concurrent key change on the removal). (Named from a whole picture only.)
fn name_salt<H: Host>(h: &mut H, r: &Round, pic: &crate::picture::SpacePicture, g: &mut craftworks_groups::Group) {
    let me = pic.own.first().map(|c| c.0.clone()).unwrap_or_default();
    let latest_out = pic.outs.keys().max_by_key(|d| (pic.removed_at.get(*d).copied().unwrap_or(0), (*d).clone()));
    let writes = latest_out.is_some_and(|d| {
        pic.remover_of(d).as_deref() == Some(me.as_str()) || taken(h, &r.member, &r.space).contains(d)
    });
    let generation = g.removal_generation().map(|(n, _)| n);
    set_salt_generation(h, &r.member, &r.space, if writes { generation } else { None });
    // (…AND THE SALT's OWN TAKEOVER, G2c 3e's open item: the remover's node made the removal and went away BEFORE its
    // salt — the removal takeover covers only a member still placed, so no node wrote the salt and the space's files were
    // never re-keyed. This node the removal's SUCCESSOR (`SpacePicture::successor_of`, the same one node as the removal
    // takeover's), the member no longer placed, the first key change on the removal held here: its heir to the salt —
    // `rekey_round` takes it over by the same evidence its remover is away (`salt_takeover`). The salt the same one
    // either way: `next_salt` from the salt before and THIS generation — a late remover and its successor converge.)
    let heir = latest_out.filter(|d| {
        !writes
            && generation.is_some()
            && pic.remover_of(d).as_deref() != Some(me.as_str())
            && pic.successor_of(d).as_deref() == Some(me.as_str())
            && !pic.mine().iter().chain(&pic.superseded).any(|(x, id, _)| x == *d && g.members().contains(id))
    });
    let heir: Option<SaltHeir> = heir.map(|d| SaltHeir { out: d.clone(), remover: pic.remover_of(d).unwrap_or_default(), removed_at: pic.removed_at.get(d).copied().filter(|at| *at >= crate::picture::ACT_EPOCH_MS) });
    set_salt_heir(h, &r.member, &r.space, heir.as_ref());
}

/// THIS NODE THE HEIR TO A REMOVAL's SALT (`name_salt`): the put-out account, its remover, the act's time (ms; none: it
/// says none a page's clock gives — never taken over, as `takeover`'s age).
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub(crate) struct SaltHeir {
    pub out: String,
    pub remover: String,
    pub removed_at: Option<u64>,
}
const SALT_HEIR: &[u8] = b"identity_keys/salt-heir/";
pub(crate) fn salt_heir<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> Option<SaltHeir> {
    h.get_secret(&take_key(SALT_HEIR, member, space)).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok())
}
fn set_salt_heir<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], heir: Option<&SaltHeir>) {
    if salt_heir(h, member, space).as_ref() != heir {
        h.set_secret(&take_key(SALT_HEIR, member, space), &heir.map(|x| bincode::serialize(x).expect("an heir encodes")).unwrap_or_default());
        // (Named heir: the space's files round run — it judges the salt owed, and waits on the evidence from there. Its
        // files round may not run again by itself: nothing it reads moves while the remover is away — sim
        // kick-remover-leaves seed 27, C's files round last ran before the removal reached it.)
        if heir.is_some() {
            crate::rekey_round::salt_not_known(h, member, space);
            crate::rekey_round::clean_now(h, member, space, true);
        }
    }
}
/// A REMOVAL's SALT TAKEN OVER here (`rekey_round::salt_takeover`, by the evidence): its put-out account added to the
/// removals this node took over (`taken`) — `name_salt` names the salt's generation for it from now on, the keys round run
/// again for it.
pub(crate) fn take_salt<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], out: &str) {
    let mut t = taken(h, member, space);
    if !t.iter().any(|d| d == out) {
        t.push(out.to_string());
        h.set_secret(&take_key(TAKEN, member, space), &bincode::serialize(&t).expect("a list encodes"));
        crate::upkeep::mark(h, vec![(*member, *space)]);
    }
}

/// A REMOVAL's DEPARTED RECORD WAITS ON ITS REMOVER's NODE — UNTIL THE EVIDENCE SAYS IT IS AWAY (I-g; FOUNDATION "A
/// REMOVAL WAITS ON ITS REMOVER's NODE"). The remover writes `departed`/`pub-departed` AFTER its removal (`Round::then`);
/// away between the two, nobody wrote them. The record is no reading of the successor's own (its read of the space no
/// longer names the put-out member, so not its devices — the first attempt wrote empty rows): it is the one the remover
/// wrote BESIDE ITS REMOVAL (`members::departed_key`, the same key-operations step). THE SAME RULE as the removal's and
/// the salt's: this node the put-out account's SUCCESSOR (`SpacePicture::successor_of`), a `d/` row naming an account
/// put out and its record in neither table (nor owed here), the act `TAKEOVER_AGE_MS` old — it stands on the NEXT STEP of
/// each of the remover's devices' `departed`/`pub-departed` feeds and catalogs (read WHOLE here: a row not opened may be
/// the record), from their versioned copies, and takes the record over only once it has stood `TAKEOVER_WAKES` of its
/// own wake-ups with every such next step asked `TAKEOVER_MISSES` times and never there (a feed that MOVED begins the
/// wait again). Taken: the `d/` row's bytes added to what this node owes (`departed_owed`), each table lacking it —
/// written by `Round::then` as a remover's. A late remover writes the same bytes: one record, never two.
const DEPARTED_SINCE: &[u8] = b"identity_keys/departed-since/";
/// THIS NODE STANDS ON A REMOVAL's DEPARTED RECORD (`departed_takeover`): its space's round reads `pub-departed` too.
const DEPARTED_HEIR: &[u8] = b"identity_keys/departed-heir/";
pub(crate) fn departed_heir<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> bool {
    h.get_secret(&take_key(DEPARTED_HEIR, member, space)).is_some_and(|b| b == [1])
}
fn set_departed_heir<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], on: bool) {
    if departed_heir(h, member, space) != on {
        h.set_secret(&take_key(DEPARTED_HEIR, member, space), if on { &[1] } else { &[] });
    }
}
/// A SPACE's FIRST SALT ASKED (`Decide { why: DECIDE_SALT }` — its page about to upload, the space's `files` holding no
/// salt): its round reads `files` (`upkeep::begin`) until one reads a salt there.
const SALT_ASKED: &[u8] = b"identity_keys/salt-asked/";
pub(crate) fn salt_asked<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> bool {
    h.get_secret(&take_key(SALT_ASKED, member, space)).is_some_and(|b| b == [1])
}
pub(crate) fn set_salt_asked<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], on: bool) {
    if salt_asked(h, member, space) != on {
        h.set_secret(&take_key(SALT_ASKED, member, space), if on { &[1] } else { &[] });
    }
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (46f22aa's rule — the first salt was a page's): the node never writes a space's first salt.
    pub(crate) static NO_FIRST_SALT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (the page's draw, moved to each node): every node draws its own first salt.
    pub(crate) static RANDOM_FIRST_SALT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE NEGATIVE CONTROL (39562ea's rule): the first salt from the tree's own generations only — a member who joined
    /// after the first key change neither holds it nor asks its history for it.
    pub(crate) static NO_FIRST_SALT_HISTORY: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// A SPACE's FIRST SALT, ITS NODE's (G2c 4a — files.js `salt()` drew it at random on a page's first upload: two pages at
/// once, two salts numbered 0; a page that read the table short, a second): asked by a page (`salt_asked`), from a read
/// of `files` WHOLE (`Reading::table_read_whole`) holding no salt, the rows `rules::rekey::first_salt_rows` of the salt
/// made from the tree's FIRST KEY CHANGE (`Group::first_generation_number`) — every node that writes it writes the same
/// bytes, so no writer is chosen. A salt read there: asked no more. THAT GENERATION's SECRET from the tree, or from the
/// history this member holds by epoch (`identity::epoch_secret`); neither — a member who joined after it, the only one
/// asked (sim first-salt seeds 71/131: a joiner's page alone asked, its node never reached the first key change and no
/// member's node that does was asked) — ITS HISTORY ASKED down to that generation (`history_round::ask`: its own
/// account, the owner, the list, each answering every epoch it holds — no one holder, re-asked at `REASK_AT`); the
/// answer kept runs this round again (`upkeep::keys_came`) and the salt is written from it. `(rows, asks)`.
#[allow(clippy::type_complexity)]
fn first_salt<H: Host>(h: &mut H, r: &Round, m: &Mandate, roster: &std::collections::BTreeSet<String>, now_ms: u64, g: &mut craftworks_groups::Group) -> (Option<(String, Vec<(Vec<u8>, Option<Vec<u8>>)>)>, Vec<Io>) {
    let name = &m.name;
    if !salt_asked(h, &r.member, &r.space) || !r.reading.asks("files") {
        return (None, Vec::new());
    }
    if crate::rekey::salt(&r.reading.rows("files")).is_some() {
        set_salt_asked(h, &r.member, &r.space, false);
        return (None, Vec::new());
    }
    #[cfg(test)]
    if NO_FIRST_SALT.with(|f| f.get()) {
        return (None, Vec::new());
    }
    if !r.reading.table_read_whole("files") {
        crate::upkeep::followed_now(h, &r.member, &r.space, craftworks_rules::steps::KEYS_WAIT, &format!("{name}: its first salt waits — its files not read whole ({:?})", r.reading.feeds_unread));
        return (None, Vec::new());
    }
    let Some(n) = g.first_generation_number() else {
        crate::upkeep::followed_now(h, &r.member, &r.space, craftworks_rules::steps::KEYS_WAIT, &format!("{name}: its first salt waits — no key change in its tree yet"));
        return (None, Vec::new());
    };
    #[cfg(test)]
    let from_history = !NO_FIRST_SALT_HISTORY.with(|f| f.get());
    #[cfg(not(test))]
    let from_history = true;
    let held = g.generations().into_iter().find(|(x, _)| *x == n).map(|(_, s)| s).or_else(|| if from_history { identity::epoch_secret(h, &r.member, r.space, n) } else { None });
    let Some(secret) = held else {
        crate::upkeep::followed_now(h, &r.member, &r.space, craftworks_rules::steps::KEYS_WAIT, &format!("{name}: its first salt waits — the tree's first key change ({n}) not held here: its history asked"));
        let asks = if from_history { crate::history_round::ask(h, &r.member, &r.space, n + 1, roster, &m.owner, &r.reading.inbox_keys, now_ms, "its first salt's generation") } else { Vec::new() };
        return (None, asks);
    };
    #[cfg(test)]
    let secret = if RANDOM_FIRST_SALT.with(|f| f.get()) { blake3::derive_key("sim: a node's own first salt", &r.member) } else { secret };
    let rows = craftworks_rules::rekey::first_salt_rows(&craftworks_rules::rekey::first_salt(&secret));
    followed(h, &r.member, &r.space, craftworks_rules::steps::FILES_NEW_SALT, &format!("{name}: its first salt written (an upload asked)"));
    (Some(("files".to_string(), rows.into_iter().map(|(k, v)| (k.into_bytes(), Some(v.into_bytes()))).collect())), Vec::new())
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (0887edd): no takeover of a departed record — its remover away after the removal, nobody
    /// writes it.
    pub(crate) static NO_DEPARTED_TAKEOVER: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
fn departed_takeover<H: Host>(h: &mut H, r: &Round, tail: &[u8], pic: &crate::picture::SpacePicture) {
    #[cfg(test)]
    if NO_DEPARTED_TAKEOVER.with(|f| f.get()) {
        return;
    }
    let sk = take_key(DEPARTED_SINCE, &r.member, &r.space);
    let Some(me) = pic.own.first().map(|c| c.0.clone()) else { return };
    let tables = ["departed", "pub-departed"];
    let have: Vec<std::collections::BTreeMap<Vec<u8>, craftworks_feed::Row>> = tables.iter().map(|t| r.reading.rows(t)).collect();
    let mut owed = departed_owed(h, &r.member, &r.space);
    let in_owed = |owed: &Owed, t: &str, k: &[u8]| owed.iter().any(|(x, rows)| x == t && rows.iter().any(|(y, _)| y == k));
    // (Each record due here: its put-out account, remover, `departed` row key and bytes, the tables lacking it.)
    let mut due: Vec<(String, String, Vec<u8>, Vec<u8>, Vec<&str>)> = Vec::new();
    for (k, row) in r.reading.rows("pub-keyops") {
        let Some(dev) = std::str::from_utf8(&k).ok().and_then(craftworks_rules::members::departed_device) else { continue };
        let Some(did) = serde_json::from_slice::<serde_json::Value>(&row.value).ok().and_then(|v| v["did"].as_str().map(str::to_string)) else { continue };
        // (Put out, its removal not this node's own — as remover or by a takeover: what it owes covers it.)
        if !pic.outs.contains_key(&did) || pic.taken.contains(&did) {
            continue;
        }
        let Some(remover) = pic.remover_of(&did) else { continue };
        if remover == me || pic.successor_of(&did).as_deref() != Some(me.as_str()) {
            continue;
        }
        let key = hex(&dev).into_bytes();
        let lacking: Vec<&str> = tables.iter().zip(&have).filter(|(t, rows)| !rows.contains_key(&key) && !in_owed(&owed, t, &key)).map(|(t, _)| *t).collect();
        if !lacking.is_empty() {
            due.push((did, remover, key, row.value.clone(), lacking));
        }
    }
    set_departed_heir(h, &r.member, &r.space, !due.is_empty());
    if due.is_empty() {
        h.set_secret(&sk, &[]);
        return;
    }
    // (Its round judged again by itself — `pub-departed` read from the next one on.)
    crate::upkeep::stand(h, &r.member, &r.space);
    // (Its evidence counted from the first sighting; the record TAKEN only from a read that holds `pub-departed` too —
    // what each table lacks known. Sim kick-remover-leaves-early seed 187: counted from the read after, the wait ran past
    // the remover's whole absence by a wake-up.)
    let both_read = r.reading.asks("pub-departed");
    // (The removers' devices' departed feeds — and their catalogs: a device with no such feed lists one there first —
    // each one READ WHOLE here, each one's next step stood on from its copy.)
    let removers: Vec<&String> = due.iter().map(|d| &d.1).collect();
    let devices: Vec<[u8; 32]> = r.reading.writer_dids.iter().filter(|(_, d)| removers.contains(&d)).map(|(n, _)| *n).collect();
    if devices.is_empty() || devices.iter().any(|n| tables.iter().any(|t| !r.reading.own_whole(n, t))) {
        h.set_secret(&sk, &[]);
        return;
    }
    let feeds: Vec<([u8; 32], Vec<u8>, u64)> = devices.iter().flat_map(|n| [r.reading.steps_of(tail, n, "-departed"), r.reading.steps_of(tail, n, "-tables")].concat()).collect();
    crate::versioned::next_steps(h, &feeds, "a removal's departed record, its remover's node silent since the removal");
    let ids: Vec<[u8; 32]> = feeds.iter().map(|(id, _, _)| *id).collect();
    let (n, least) = crate::versioned::stall(h, &ids);
    let stalled = n > 0 && least >= TAKEOVER_MISSES;
    let w = identity::upkeep_wakeups(h);
    let old = due.iter().all(|(d, ..)| pic.age_of(d).is_some_and(|a| a >= TAKEOVER_AGE_MS));
    let keys: Vec<Vec<u8>> = due.iter().map(|d| d.2.clone()).collect();
    // (Its wait: the records waited on, the wake-up it began, the fewest asks seen last.)
    let was: Option<(Vec<Vec<u8>>, u64, u32)> = h.get_secret(&sk).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok());
    let now = match was {
        Some((k, since, last)) if k == keys => {
            if least < last {
                (k, w, least)
            } else if stalled && old && both_read && w >= since + TAKEOVER_WAKES {
                h.set_secret(&sk, &[]);
                for (did, remover, key, value, lacking) in &due {
                    identity::upkeep_trace(h, &[format!("keys [{}]: {} put out, where its device {} stood not recorded — its remover {}'s node away by the evidence ({} wake-ups waiting, every next step of its departed asked {}+ times and not there): the record beside its removal written here ({})", hex(&r.space[..6]), did.get(12..20).unwrap_or(did), String::from_utf8_lossy(&key[..key.len().min(8)]), remover.get(12..20).unwrap_or("?"), w - since, TAKEOVER_MISSES, lacking.join(", "))]);
                    for t in lacking {
                        match owed.iter_mut().find(|(x, _)| x == t) {
                            Some((_, rows)) => rows.push((key.clone(), Some(value.clone()))),
                            None => owed.push((t.to_string(), vec![(key.clone(), Some(value.clone()))])),
                        }
                    }
                }
                set_departed_owed(h, &r.member, &r.space, &owed);
                return;
            } else {
                (k, since, least)
            }
        }
        _ => (keys, w, least),
    };
    h.set_secret(&sk, &bincode::serialize(&now).expect("a wait encodes"));
}

/// A DEVICE DROPPED FROM THIS NODE's ACCOUNT IS RECORDED DEPARTED IN EACH SPACE IT WROTE (owner 10-16; G2c 4a —
/// moderation.js `retire`, a page's 6-hourly job and `membership.remove`'s, before): its feeds as they stand
/// (`Reading::retired_heads` — its catalog and every feed it lists, read by this round), so what it wrote stays its
/// account's, up to there, never after (a stolen device writes nothing that counts). The row is the page's one shape
/// (`<device hex>` → `{ did, heads, at }`, `departed_rows`'), owed to `departed` and `pub-departed` and written after the
/// round's key operations (`Round::then`) — once: a device a departed row caps is read as such, never as retiring.
/// A device with no feed: nothing to cap (the page's too).
fn retire_dropped<H: Host>(h: &mut H, r: &Round, m: &Mandate) {
    retire_dropped_in(h, &r.reading, &r.member, &r.space, &m.name);
}
pub(crate) fn retire_dropped_in<H: Host>(h: &mut H, reading: &crate::table::Reading, member: &[u8; 32], space: &[u8; 32], name: &str) {
    #[cfg(test)]
    if NO_RETIRE.with(|f| f.get()) {
        return;
    }
    let Some(did) = reading.retire_of.clone() else { return };
    let Some(heads) = reading.retired_heads() else { return };
    let at = identity::upkeep_now_ms(h);
    let tables = ["departed", "pub-departed"];
    let have: Vec<std::collections::BTreeMap<Vec<u8>, craftworks_feed::Row>> = tables.iter().map(|t| reading.rows(t)).collect();
    let mut owed = departed_owed(h, member, space);
    let mut n = 0;
    for (node, hd) in heads {
        if hd.is_empty() {
            continue;
        }
        let key = hex(&node).into_bytes();
        let row = serde_json::json!({ "did": did, "heads": hd, "at": at }).to_string().into_bytes();
        let mut any = false;
        for (t, rows) in tables.iter().zip(&have) {
            if rows.contains_key(&key) {
                continue;
            }
            match owed.iter_mut().find(|(x, _)| x == t) {
                Some((_, have)) if have.iter().any(|(k, _)| *k == key) => {}
                Some((_, have)) => {
                    have.push((key.clone(), Some(row.clone())));
                    any = true;
                }
                None => {
                    owed.push((t.to_string(), vec![(key.clone(), Some(row.clone()))]));
                    any = true;
                }
            }
        }
        n += usize::from(any);
    }
    if n > 0 {
        set_departed_owed(h, member, space, &owed);
        followed(h, member, space, craftworks_rules::steps::KEYS_RECONCILED, &format!("{name}: {n} device(s) dropped from this account recorded as departed"));
    }
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (G2c 4a): no departed record of a dropped device written by its node — moderation.js `retire`
    /// its only writer, as before.
    pub(crate) static NO_RETIRE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// THE DEPARTED ROWS (moderation.js `departed`, the page's one shape — `table`'s reader caps by it): for each device of
/// each account taken out, `<device hex>` → `{ did, heads: { table: its last row's seq }, at }`, from the feeds this
/// round read of it. (A device none of whose feeds this read holds: nothing to cap.)
fn departed_rows(r: &Round, removed: &[String], at: u64) -> Vec<(Vec<u8>, Option<Vec<u8>>)> {
    let mut out: Vec<(Vec<u8>, Option<Vec<u8>>)> = Vec::new();
    for did in removed {
        for (node, d) in &r.reading.writer_dids {
            if d != did || out.iter().any(|(k, _)| *k == hex(node).into_bytes()) {
                continue;
            }
            let heads = r.reading.heads_of(node);
            if heads.is_empty() {
                continue;
            }
            out.push((hex(node).into_bytes(), Some(serde_json::json!({ "did": did, "heads": heads, "at": at }).to_string().into_bytes())));
        }
    }
    out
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
    /// THE NEGATIVE CONTROL (`sim_tests`): no departure recorded by the node, as before G2c phase 2.
    pub(crate) static NO_DEPARTED: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    pub(crate) static ALL_AS_FILES: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// A key operation read from its file, kept here by its key (its bytes never change: content-addressed).
pub(crate) fn file_op_key(key: &str) -> Vec<u8> {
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
            // (Each write OUT until answered — `picture::sent`: no picture of that tail decides meanwhile.)
            crate::picture::sent(h, &r.member, &r.reading, &c.tail, &sent.confirm);
            r.step = Step::Keys { table: table.into(), rows: Vec::new(), waiting: sent.confirm, blocks: false };
            keep(h, Some(&r));
            sent.io
        }
        Ok(Next::More(sent)) => {
            crate::picture::sent(h, &r.member, &r.reading, &c.tail, &sent.confirm);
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

/// THE ACTS THIS NODE OWES THE SPACE's LIST (`acts`, G2c 4a — the page's `publish`, `lapse`, `keepListed` before), from
/// this round's whole picture: the rows owed `pub-acts` written after the key operations (`Round::then`); the space's
/// Discover item PUT now — once a day while owed (its bytes the same from every owner device; a bag keeps one).
const LISTED: &[u8] = b"identity_upkeep/listed/";
fn owe_acts<H: Host>(h: &mut H, r: &mut Round, m: &Mandate, gov: &craftworks_gov::Gov, me: &str) -> Vec<Io> {
    let now_ms = identity::upkeep_now_ms(h);
    let (sealed, public) = (r.reading.rows("acts"), r.reading.rows("pub-acts"));
    let i = crate::acts::Inputs { gov, me, sealed: &sealed, public: &public, contrib: &r.reading.card_contrib, now_ms };
    let mut rows = crate::acts::published(&i);
    let lapsed = crate::acts::lapsed(&i);
    // (…a level running out tonight by time alone: judged again soon — `acts::lapse_ends_today`.)
    if crate::acts::lapse_ends_today(&i) {
        crate::upkeep::stand(h, &r.member, &r.space);
    }
    if !rows.is_empty() || !lapsed.is_empty() {
        followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_RECONCILED, &format!("{}: acts owed — {} published, {} lapsed", m.name, rows.len(), lapsed.len()));
    }
    rows.extend(lapsed);
    // (…THIS SPACE's GROUPS kept to it — `acts::kept`: a share's, an audience's, on its parent's view — and the view
    // this space keeps for its own groups, from this whole picture: `keep_group_view`.)
    keep_group_view(h, r, gov);
    let mut sealed_rows = Vec::new();
    let mut io = Vec::new();
    if let Some(g) = m.group.as_deref().and_then(crate::acts::group_of) {
        let parent = match &g {
            crate::acts::Group::Share { parent } | crate::acts::Group::Audience { parent, .. } => *parent,
            // (A circle's "parent" is its owner: the view their own round keeps — `rekey_round::circles_step`.)
            crate::acts::Group::Circle { .. } => crate::rekey_round::own_account(h, &r.member).unwrap_or_default(),
        };
        let view = group_view_kept(h, &r.member, &parent);
        // (No view of its space kept yet — a group just made: its space's round MARKED, to keep one and mark this again.)
        if view.is_none() {
            if matches!(g, crate::acts::Group::Circle { .. }) {
                crate::rekey_round::circles_now(h, &r.member);
            } else {
                crate::upkeep::mark(h, vec![(r.member, parent)]);
            }
        }
        if let Some(view) = view {
            let k = crate::acts::kept(&i, &g, &view, &r.reading.writer_dids);
            if !k.public.is_empty() || !k.sealed.is_empty() {
                followed(h, &r.member, &r.space, craftworks_rules::steps::KEYS_RECONCILED, &format!("{}: kept to its space — {} act(s), {} told", m.name, k.public.len() + k.sealed.len(), k.told.len()));
            }
            rows.extend(k.public);
            sealed_rows = k.sealed;
            io.extend(k.told.iter().filter_map(|d| crate::acts::tell(m, d, &identity::unhex32(view.inbox.get(d)?)?, &m.owner)));
        }
    }
    if !rows.is_empty() {
        r.then.push(("pub-acts".to_string(), rows));
    }
    if !sealed_rows.is_empty() {
        r.then.push(("acts".to_string(), sealed_rows));
    }
    let Some(item) = crate::acts::listing(gov, me, m) else { return io };
    use sha2::Digest;
    let mark: Vec<u8> = sha2::Sha256::digest(&item)[..8].iter().copied().chain((now_ms / 86_400_000).to_le_bytes()).collect();
    let k = [LISTED, &r.member[..], &r.space[..]].concat();
    if h.get_secret(&k).as_deref() == Some(&mark[..]) {
        return io;
    }
    h.set_secret(&k, &mark);
    identity::upkeep_trace(h, &[format!("keys [{}]: {} listed in Discover (a public space this account owns)", hex(&r.space[..6]), m.name)]);
    io.push(crate::acts::listing_put(&item));
    io
}

/// A SPACE's VIEW FOR ITS GROUPS (`acts::GroupView`, `member ‖ parent`): kept from the parent's WHOLE picture only (a
/// short one returns before the acts owed: a share kept to a list short of an account would take them off), for the
/// groups of it this account holds (its mandate's spaces whose group key names it) — and, changed, those groups MARKED:
/// their rounds keep them to it at once (an input arrived), never on a later pass.
const GROUP_VIEW: &[u8] = b"identity_upkeep/group-view/";
pub(crate) fn group_view_kept<H: Host>(h: &H, member: &[u8; 32], parent: &[u8; 32]) -> Option<crate::acts::GroupView> {
    h.get_secret(&[GROUP_VIEW, &member[..], &parent[..]].concat()).and_then(|b| bincode::deserialize(&b).ok())
}
/// (A parent's view kept: its round's — or, a person's circles, their own round's: `rekey_round::circles_step`.)
pub(crate) fn set_group_view<H: Host>(h: &mut H, member: &[u8; 32], parent: &[u8; 32], view: &crate::acts::GroupView) {
    h.set_secret(&[GROUP_VIEW, &member[..], &parent[..]].concat(), &bincode::serialize(view).unwrap_or_default());
}
fn keep_group_view<H: Host>(h: &mut H, r: &Round, gov: &craftworks_gov::Gov) {
    let Some((_, spaces)) = identity::upkeep_mandate(h, &r.member) else { return };
    let groups: Vec<([u8; 32], crate::acts::Group)> = spaces.iter().filter_map(|s| Some((s.space, s.group.as_deref().and_then(crate::acts::group_of)?))).filter(|(_, g)| matches!(g, crate::acts::Group::Share { parent } | crate::acts::Group::Audience { parent, .. } if *parent == r.space)).collect();
    if groups.is_empty() {
        return;
    }
    let mut whos: Vec<String> = groups.iter().filter_map(|(_, g)| match g {
        crate::acts::Group::Audience { who, .. } => Some(who.clone()),
        _ => None,
    }).collect();
    whos.sort();
    whos.dedup();
    let view = crate::acts::group_view(gov, &whos, &crate::picture::inbox_keys_kept(h, &r.member, &r.space));
    if group_view_kept(h, &r.member, &r.space).as_ref() == Some(&view) {
        return;
    }
    h.set_secret(&[GROUP_VIEW, &r.member[..], &r.space[..]].concat(), &bincode::serialize(&view).unwrap_or_default());
    crate::upkeep::mark(h, groups.iter().map(|(g, _)| (r.member, *g)).collect());
}

/// A REMOVAL WAITS ON ITS REMOVER's NODE — UNTIL THE EVIDENCE SAYS IT IS AWAY (FOUNDATION §3, the audit's (3)). A put-out
/// account the tree still places is taken out by its remover alone (`SpacePicture::takes_out`); with its remover's node
/// away for good it stayed placed for good (sim, 12-10). A takeover after a WAIT was measured unsafe — two removals of one
/// member in ~110 of 200 seeds at 3 wake-ups, 6 at 10: a wait cannot tell AWAY from SLOW (the remover's removal made,
/// not in the taker's copy yet). THE EVIDENCE OF AWAY, then: the standing wait reads each key-operations, acts and
/// catalog feed's NEXT STEP from its versioned copy (`versioned::next`) — content-addressed: a step the remover made
/// answers the ask, its push lost or not. Its SUCCESSOR (`SpacePicture::successor_of`: the lowest listed account but the
/// remover and the put-out one — one node, the same on every node) takes the removal over only when (a) it has stood in
/// this wait `TAKEOVER_WAKES` of its own wake-ups and (b) every next step it waits on has been asked `TAKEOVER_MISSES`
/// times and never there (`versioned::stall`) — a feed that MOVED (a step found: its wait begins again at 0 asks, the
/// fewest asks falling) starts (a) again. A removal the remover makes
/// meanwhile answers the wait: the member no longer placed, nothing taken over. AND THE TWO NEVER OVERLAP, BY THE ACT's
/// OWN TIME (its `at`, the same on every node — sim kick-unfollowed seed 36 at 200 seeds: the remover's node ran no
/// wake-up for ~17 minutes, its successor took over, and the remover, back, removed too): the REMOVER removes at once
/// while the act is younger than `REMOVER_FRESH_MS`; older, only after its own FRESH READ of every next step over
/// `FRESH_WAKES` of its wake-ups (each asked `FRESH_WAKES` times, none there — a successor's removal would be one). It
/// never yields for good: its successor may be away too (sim kick+join-down, a "never past 10 min" rule: B left placed
/// in 24 of 200 seeds). The SUCCESSOR takes over only once the act is `TAKEOVER_AGE_MS` old.
pub const REMOVER_FRESH_MS: u64 = 5 * 60_000;
pub const FRESH_WAKES: u64 = 2;
pub const TAKEOVER_AGE_MS: u64 = 15 * 60_000;
pub const TAKEOVER_WAKES: u64 = 10;
pub const TAKEOVER_MISSES: u32 = 3;
const TAKE_SINCE: &[u8] = b"identity_keys/takeover-since/";
const TAKEN: &[u8] = b"identity_keys/taken-over/";
fn take_key(p: &[u8], member: &[u8; 32], space: &[u8; 32]) -> Vec<u8> {
    [p, &member[..], &space[..]].concat()
}
/// The put-out accounts whose removal this node took over in `space` (`SpacePicture::taken`).
pub(crate) fn taken<H: Host>(h: &H, member: &[u8; 32], space: &[u8; 32]) -> Vec<String> {
    h.get_secret(&take_key(TAKEN, member, space)).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (6adc7a6): no takeover — a removal waits on its remover's node for good.
    pub(crate) static NO_TAKEOVER: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// THE UNSAFE CONTROL (measured 12-10): a takeover after the wait alone, no evidence of away.
    pub(crate) static TAKEOVER_BY_WAIT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
fn takeover<H: Host>(h: &mut H, r: &Round, tail: &[u8], pic: &crate::picture::SpacePicture, out_now: &[[u8; 32]]) {
    #[cfg(test)]
    if NO_TAKEOVER.with(|f| f.get()) {
        return;
    }
    let Some(me) = pic.own.first().map(|c| c.0.clone()) else { return };
    // (The put-out accounts the tree still places whose removal waits on this node's evidence: its own as remover, the act
    // past `REMOVER_FRESH_MS` (a fresh read first); another's as its successor, the act past `TAKEOVER_AGE_MS`.)
    let placed = |did: &str| pic.mine().iter().chain(&pic.superseded).any(|(d, id, _)| d == did && out_now.contains(id));
    let age = |d: &str| pic.age_of(d).unwrap_or(0);
    let remover = |d: &str| pic.remover_of(d).as_deref() == Some(me.as_str());
    let mine: Vec<String> = pic
        .outs
        .keys()
        .filter(|d| placed(d))
        .filter(|d| if remover(d) { age(d) >= REMOVER_FRESH_MS } else { pic.successor_of(d).as_deref() == Some(me.as_str()) && age(d) >= TAKEOVER_AGE_MS })
        .cloned()
        .collect();
    let (sk, tk) = (take_key(TAKE_SINCE, &r.member, &r.space), take_key(TAKEN, &r.member, &r.space));
    // (Each one waited on: the wake-up its wait began, and the fewest asks of its feeds' next steps seen last.)
    let mut since: Vec<(String, u64, u32)> = h.get_secret(&sk).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default();
    let mut taken = taken(h, &r.member, &r.space);
    let (s0, t0) = (since.clone(), taken.clone());
    since.retain(|(d, ..)| mine.contains(d));
    taken.retain(|d| pic.outs.contains_key(d));
    let w = identity::upkeep_wakeups(h);
    let feeds: Vec<[u8; 32]> = r.reading.seqs_judged(tail).into_iter().map(|(id, _)| id).collect();
    #[allow(unused_mut)]
    let (n, mut least) = crate::versioned::stall(h, &feeds);
    #[allow(unused_mut)]
    let mut stalled = n > 0 && least >= TAKEOVER_MISSES;
    #[cfg(test)]
    if TAKEOVER_BY_WAIT.with(|f| f.get()) {
        (stalled, least) = (true, u32::MAX);
    }
    for d in &mine {
        if taken.contains(d) {
            continue;
        }
        match since.iter_mut().find(|(x, ..)| x == d) {
            None => since.push((d.clone(), w, least)),
            // (A feed MOVED — a step found, its wait begun again: the fewest asks fell — the wait begins again.)
            Some(e) if least < e.2 => (e.1, e.2) = (w, least),
            Some(e) if !stalled => e.2 = least,
            // (Its remover: a fresh read of every next step, none there.)
            Some(e) if remover(d) => {
                if n > 0 && least as u64 >= FRESH_WAKES && w >= e.1 + FRESH_WAKES {
                    taken.push(d.clone());
                    identity::upkeep_trace(h, &[format!("keys [{}]: {} put out {} s ago — every next step read afresh, none there: removed here", hex(&r.space[..6]), d.get(12..20).unwrap_or(d), age(d) / 1000)]);
                    crate::upkeep::mark(h, vec![(r.member, r.space)]);
                }
            }
            Some(e) if w >= e.1 + TAKEOVER_WAKES => {
                taken.push(d.clone());
                identity::upkeep_trace(h, &[format!("keys [{}]: {} put out, its remover {}'s node away by the evidence ({} wake-ups waiting, every next step asked {}+ times and not there): its removal taken over here", hex(&r.space[..6]), d.get(12..20).unwrap_or(d), pic.remover_of(d).as_deref().and_then(|x| x.get(12..20)).unwrap_or("?"), w - e.1, TAKEOVER_MISSES)]);
                crate::upkeep::mark(h, vec![(r.member, r.space)]);
            }
            Some(e) => e.2 = least,
        }
    }
    if since != s0 {
        h.set_secret(&sk, &bincode::serialize(&since).expect("a list encodes"));
    }
    if taken != t0 {
        h.set_secret(&tk, &bincode::serialize(&taken).expect("a list encodes"));
    }
}
