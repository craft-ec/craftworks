//! THE NODE's DECISIONS (G2c, FOUNDATION "ONE PICTURE, ONE DECIDER"): every call of a deciding rule of `groups` — a
//! space's reconcile, whether one is due, whether this account is put out, the account tree's reconcile and its heads,
//! and the WRITING MARK — is here, and each takes the picture's proof (`picture::Proof`, `picture::Settled`): a short
//! picture has none, so no round can decide on one. HOLDING a generation needs no proof (a short picture still merges
//! and holds). `groups` stays the rule library, unchanged.
//!
//! A decision without the proof does not compile:
//!
//! ```compile_fail
//! use craftworks_delegate::decide;
//! fn short(g: &mut craftworks_groups::Group, p: &craftworks_delegate::picture::SpacePicture) {
//!     let _ = decide::reconcile(g, p, [0; 32]);
//! }
//! ```
//!
//! (CONTROL: with the proof the whole picture gave, it does.)
//!
//! ```
//! use craftworks_delegate::{decide, picture};
//! fn whole(g: &mut craftworks_groups::Group, p: &picture::SpacePicture) {
//!     if let picture::Whole::Whole(proof) = p.whole() {
//!         let _ = decide::reconcile(g, p, proof, [0; 32]);
//!     }
//! }
//! ```

use craftworks_groups::{Check, Group, Mark, Reconciled};
use craftworks_identity::{self as identity, Host};

use crate::picture::{AccountPicture, Proof, Settled, SpacePicture};

// (Tests: every decision taken, with what the picture it was taken on missed — `sim_tests` I-c and I-d.)
#[cfg(test)]
thread_local! {
    pub(crate) static DECIDED: std::cell::RefCell<Vec<(String, Vec<crate::picture::Missing>)>> = const { std::cell::RefCell::new(Vec::new()) };
}
#[allow(unused_variables)]
fn decided(what: &str) {
    #[cfg(test)]
    DECIDED.with(|d| d.borrow_mut().push((what.to_string(), crate::picture::judged())));
}

/// THE GENERATIONS ON THIS NODE (FOUNDATION "WHO RECEIVES IS DECIDED BY THE ONE WHO SEALS"; the page's
/// `keepGenerations` holds too): every one reached HELD for reading (no proof: a short picture holds too); the WRITING
/// MARK — the NODE's alone (G2c 3a: a page's `EpochWrite` is refused; a page's write asks `Decide`) — moved only from a
/// SETTLED picture (`judged`: its check and its proof — a tree stopped short of operations is never
/// marked from, 10-28 review) by the one rule, `Group::mark`: a clean tree's current generation written; not clean, the
/// mark CLEARED (nothing written with a generation one put out holds); a tree that does not place this device while the
/// list lists it — an empty or short read — judges nothing and LEAVES it (11-28: an empty read of the account's channel
/// cleared the mark a fresh page had just set, and its first space save was refused).
pub(crate) fn keep_generations<H: Host, C: Check>(h: &mut H, member: &[u8; 32], space: Option<[u8; 32]>, g: &mut Group, judged: Option<(&C, Settled)>) {
    #[cfg(test)]
    let hold = !(space.is_some() && NO_HOLD.with(|f| f.get()));
    #[cfg(not(test))]
    let hold = true;
    for (n, k) in g.generations().into_iter().filter(|_| hold) {
        identity::hold_epoch(h, member, space, n, &k);
    }
    let Some((c, _)) = judged else { return };
    #[cfg(test)]
    if NO_MARK.with(|f| f.get()) {
        return;
    }
    let w = match g.mark(c) {
        Mark::Write(n, k) => Some((n, k)),
        Mark::Leave(why) => {
            let at = space.map(|sp| sp[..6].iter().map(|b| format!("{b:02x}")).collect::<String>()).unwrap_or_else(|| "account".into());
            identity::upkeep_trace(h, &[format!("mark left [{at}]: {why}")]);
            return;
        }
        Mark::Clear(why) => {
            // (Said for the account's tree too — G2c 3a.1: live k95-long-tree had no line saying why its mark stayed none.)
            let at = space.map(|sp| sp[..6].iter().map(|b| format!("{b:02x}")).collect::<String>()).unwrap_or_else(|| "account".into());
            identity::upkeep_trace(h, &[format!("not marked clean [{at}]: {why}")]);
            None
        }
    };
    decided(if w.is_some() { "mark" } else { "mark cleared" });
    let was = match space {
        Some(sp) => identity::latest_epoch(h, member, sp),
        None => identity::account_writing_epoch(h, member),
    };
    if !identity::write_epoch(h, member, space, w.map(|(n, _)| n)) {
        identity::upkeep_trace(h, &[format!("mark not written: generation {:?} not held here", w.map(|(n, _)| n))]);
    } else if let Some((n, _)) = w.filter(|(n, _)| was != Some(*n)) {
        // (A MARK MOVED IS SAID — once, as it moves: live k94 on cf22cd6, 12-08, 244 rounds of a whole, settled account
        // picture wrote its mark and no line said so, while the page's write waited on a mark it never saw.)
        let at = space.map(|sp| sp[..6].iter().map(|b| format!("{b:02x}")).collect::<String>()).unwrap_or_else(|| "account".into());
        identity::upkeep_trace(h, &[format!("mark written [{at}]: generation {n} (was {was:?})")]);
    }
    // (A space's: WHICH ACCOUNTS the clean tree placed at that mark — the re-key's gate, `account_round::clean_at`.)
    if let (Some(sp), Some((n, _))) = (space, w) {
        let placed: Vec<String> = g.members().iter().filter_map(|m| c.account_of(m).or_else(|| g.whose(m).map(str::to_string))).collect();
        let moved = crate::account_round::clean_at(h, member, &sp).map(|(was, _)| was) != Some(n);
        crate::account_round::set_clean(h, member, &sp, n, placed);
        // (A re-key held for this, or the generation MOVED — a removal's key change: the re-key begun now, never the
        // next ten-minute round.)
        crate::rekey_round::clean_now(h, member, &sp, moved);
    }
    // (The ACCOUNT's mark MOVED — a key change: its own files' round begun where they are known here, or where a device
    // was removed — a new salt due, G2c 4a.)
    if let (None, Some((n, _))) = (space, w) {
        if was != Some(n) {
            if let Some(did) = crate::rekey_round::own_account(h, member) {
                let removed = crate::rekey_round::removals_moved(h, member);
                if removed || crate::rekey_round::own_known(h, member) {
                    crate::rekey_round::clean_now(h, member, &did, true);
                }
            }
        }
    }
}

/// THIS NODE's ACCOUNT PUT OUT of the space (`Group::put_out`): it writes no key operation — its remover takes it out.
pub fn put_out(g: &Group, p: &SpacePicture, _: Proof) -> bool {
    g.put_out(&p.mine(), &|d| p.list.listed(d), &p.outs)
}
/// THIS NODE's ACCOUNT NOT ON THE SPACE's LIST — the one judge of a space no longer this person's (G2c: the page forgot
/// a space on its OWN read — `roles.unlisted`, its list "whole" with its acts table open on 0 feeds while the writers bag
/// named 2–3 — and lost a DM it was listed in: live upgrade gate and k90 extra2, 12-02). From a WHOLE picture only (its
/// proof): not listed, not the owner, and no act there — counted or not — letting it in or putting it out (`named`: a
/// newcomer's own `join` rests on keys still to come; a removal is the page's `left`). Said as `NOT_LISTED`; the page
/// forgets the space on that word alone.
pub fn not_listed(p: &SpacePicture, _: Proof, named: bool) -> bool {
    let Some(me) = p.own.first().map(|c| c.0.as_str()) else { return false };
    !named && !p.list.listed(me) && p.list.owner != me && !p.ins.contains_key(me) && !p.outs.contains_key(me)
}
/// WHETHER A RECONCILE WOULD CHANGE ANYTHING (`Group::due`: reconcile's own conditions) — taking out only whom this
/// node is the remover of (`SpacePicture::takes_out`).
///
/// A KEY CHANGE ALONE — the tree's members the list's, only its root missing (CONCURRENT HEADS: two key changes made at
/// once, or adds with none after) — is made by the LOWEST PLACED member's node only, as the account's tree is
/// (`account_reconcile`). (G2c sim, self-enter seeds 5 and 24, 11-28: A's and C's nodes each resolved the same two heads
/// at once, making two heads again — 50 key changes in a row, until a feed's flush stopped it at two heads for good.)
///
/// …and NEVER WAITING ON ONE ABSENT NODE (G2c phase 2, FOUNDATION "CONCURRENT HEADS NEVER WAIT ON ONE NODE"): the
/// writer's node on its page's `Decide{why: write}` (`writer`: any device about to write — members.js
/// `generationToWrite`'s rule), and the next placed member after `HEADS_WAIT` of its own wake-ups a rank
/// (`resolves_heads`).
pub fn due<H: Host>(h: &mut H, member: &[u8; 32], space: &[u8; 32], g: &mut Group, p: &SpacePicture, _: Proof, writer: bool) -> bool {
    let outs = p.takes_out();
    if !g.due(&p.members, &|d| p.list.listed(d), &outs) {
        if !g.rootless() {
            heads_resolved(h, member, space);
        }
        return false;
    }
    if g.members_due(&p.members, &|d| p.list.listed(d), &outs) {
        return true;
    }
    let Some(me) = p.own.first().map(|c| c.1) else { return false };
    resolves_heads(h, member, space, true, &g.members(), &me, writer)
}

/// HOW LONG a placed member's node waited, per rank above the lowest (the control, `RANKED_HEADS`).
#[cfg(test)]
pub const HEADS_WAIT: u64 = 3;
/// When this node first saw a group's heads unresolved (`member ‖ scope` → its wake-up), cleared once it reads one
/// head again.
const HEADS_SINCE: &[u8] = b"identity_keys/heads-since/";
/// WHETHER THIS NODE MAKES THE KEY CHANGE THAT RESOLVES CONCURRENT HEADS (FOUNDATION "CONCURRENT HEADS CONVERGE WITHOUT
/// WAITING ON ONE NODE"): EVERY placed member's node, at once (owner 12-20). It is asked only of a tree with no ELIGIBLE
/// head (`Group::rootless` — a membership change concurrent with every head); every key change made after merging is
/// eligible, so key changes made at once converge on one (`Group::rootless`, its eligible head, the deepest) with none further — the
/// 11-28 storm (sim self-enter seeds 5, 24: 50 key changes in a row) was every resolution leaving the tree rootless
/// again, which an eligible head never does. (Before: the lowest placed member's node at once, rank k after k ×
/// `HEADS_WAIT` of its wake-ups — `RANKED_HEADS`, the tests' control.)
/// `space`: `scope` is a space (its round marked to run again while it waits), else the account's tree (its round).
#[allow(clippy::too_many_arguments)]
pub(crate) fn resolves_heads<H: Host>(h: &mut H, member: &[u8; 32], scope: &[u8; 32], space: bool, placed: &[[u8; 32]], me: &[u8; 32], writer: bool) -> bool {
    // (EVERY PLACED MEMBER's NODE AT ONCE — owner 12-20, no single-node dependence: a tree this is asked of has no
    // ELIGIBLE head (`Group::rootless`: a membership change concurrent with every head), and every key change made after
    // merging is eligible — so key changes made at once converge on the deepest (`Group::rootless`, its eligible head), never feeding
    // each other (the 11-28 storm needed every resolution to leave the tree rootless again). The rank's wait below is
    // the tests' control, `RANKED_HEADS`.)
    #[cfg(not(test))]
    {
        let _ = (space, placed, me, writer);
        heads_resolved(h, member, scope);
        true
    }
    #[cfg(test)]
    if !RANKED_HEADS.with(|f| f.get()) {
        heads_resolved(h, member, scope);
        return true;
    }
    #[cfg(test)]
    ranked_heads(h, member, scope, space, placed, me, writer)
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (G2c phase 2 to 12-20): the lowest placed member's node at once, the k-th's after k ×
    /// `HEADS_WAIT` of its wake-ups.
    pub(crate) static RANKED_HEADS: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
#[cfg(test)]
fn ranked_heads<H: Host>(h: &mut H, member: &[u8; 32], scope: &[u8; 32], space: bool, placed: &[[u8; 32]], me: &[u8; 32], writer: bool) -> bool {
    if writer {
        heads_resolved(h, member, scope);
        return true;
    }
    let mut sorted = placed.to_vec();
    sorted.sort();
    let Some(rank) = sorted.iter().position(|m| m == me) else { return false };
    if rank == 0 {
        return true;
    }
    #[cfg(test)]
    if NO_HEADS_FALLBACK.with(|f| f.get()) {
        return false;
    }
    let key = [HEADS_SINCE, &member[..], &scope[..]].concat();
    let w = identity::upkeep_wakeups(h);
    let since = match h.get_secret(&key).and_then(|b| b.try_into().ok()).map(u64::from_le_bytes) {
        Some(s) => s,
        None => {
            h.set_secret(&key, &w.to_le_bytes());
            w
        }
    };
    if w.saturating_sub(since) < rank as u64 * HEADS_WAIT {
        // (Waiting its turn: its round run again at the next wake-up — no change may come to run it, the heads being the
        // last one; at most `rank × HEADS_WAIT` wake-ups, on the door's copies.)
        if space {
            crate::upkeep::mark(h, vec![(*member, *scope)]);
        } else {
            crate::account_round::mark_changed(h, member);
        }
        return false;
    }
    h.set_secret(&key, &w.to_le_bytes());
    true
}
/// One head read again: the wait forgotten.
pub(crate) fn heads_resolved<H: Host>(h: &mut H, member: &[u8; 32], scope: &[u8; 32]) {
    let key = [HEADS_SINCE, &member[..], &scope[..]].concat();
    if h.get_secret(&key).is_some_and(|b| !b.is_empty()) {
        h.set_secret(&key, &[]);
    }
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL of the heads' fallback (`sim_tests`): the lowest placed member only, as before.
    pub(crate) static NO_HEADS_FALLBACK: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// The negative controls of phase 2's other decisions (`sim_tests`): each one off.
    pub(crate) static NO_CREATE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    pub(crate) static NO_ENTER: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// G2c 3a's: the node never moves the writing mark (only a page did, before 3a).
    pub(crate) static NO_MARK: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    /// G2c 3b's (each a page path deleted onto the node — members.js): the node reconciles nothing (`reconcileNow`'s
    /// `g.reconcile`), retires no replaced member (`g.retire`), holds no space generation (`keepGenerations`).
    pub(crate) static NO_RECONCILE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    pub(crate) static NO_RETIRE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    pub(crate) static NO_HOLD: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// THE TREE MADE (members.js `reconcileNow`'s "only the creator makes the tree", space.js's create — G2c phase 2: the
/// node made none, so a space whose creator's page closed before its first reconcile had no tree while every page was
/// closed): by its CREATOR's node only (`Check::creator`: its owner, else the lowest listed — one root), on a whole
/// picture whose tree places nobody and whose merge waits on nothing (an operation not merged is no proof there is
/// none), naming the act that let it in (its owner: none). The root's operation.
pub fn create(g: &mut Group, p: &SpacePicture, _: Proof, waiting: usize, space: &[u8; 32], seed: &[u8; 32]) -> Result<Option<Vec<u8>>, String> {
    use craftworks_groups::Check;
    #[cfg(test)]
    if NO_CREATE.with(|f| f.get()) {
        return Ok(None);
    }
    if waiting > 0 || g.placed() || !g.members().is_empty() {
        return Ok(None);
    }
    let Some(me) = p.own.first().map(|c| c.0.clone()) else { return Ok(None) };
    if p.list.creator().as_deref() != Some(me.as_str()) || !p.list.listed(&me) {
        return Ok(None);
    }
    let act = if me == p.list.owner { [0; 32] } else { p.ins.get(&me).copied().ok_or("the creator's act letting it in is not read")? };
    let (made, op) = Group::create_by(space, craftworks_groups::Account::of(seed), &act)?;
    *g = made;
    decided("create");
    Ok(Some(op))
}

/// ENTERED BY ITSELF (members.js `reconcileNow`, K8.6/K8.7 — G2c phase 2: the node never entered, so an account the
/// list let in whose admitter's node was not running stayed out — `KEYS_NOT_PLACED` — while every page was closed): this
/// account, listed and not put out, not placed in a tree that exists, adds ITS OWN member (its published leaf, naming
/// its latest act letting it in; the owner none) and makes one key change. Added meanwhile by another too, both adds
/// converge (`groups` `a_device_added_while_it_enters_by_itself_converges`). Its operations.
pub fn enter(g: &mut Group, p: &SpacePicture, proof: Proof, waiting: usize, rand: [u8; 32]) -> Result<Vec<Vec<u8>>, String> {
    #[cfg(test)]
    if NO_ENTER.with(|f| f.get()) {
        return Ok(Vec::new());
    }
    if g.placed() || g.members().is_empty() {
        return Ok(Vec::new());
    }
    let Some((me, id, leaf)) = p.own.first().cloned() else { return Ok(Vec::new()) };
    if !p.list.listed(&me) || put_out(g, p, proof) {
        return Ok(Vec::new());
    }
    // NEVER AGAIN, NEVER AS A REPLACED MEMBER (fx 11-29, k90's run, a space an earlier probe's rotation left: the node's
    // member was one its account had REPLACED — K8.7, its card naming a newer one — so every round it entered, its add
    // never placed it, and it entered again: an add and a key change every second wake-up): an account whose member here
    // is superseded enters nothing (its new member is added as any listed member is), and one whose own add of itself BY
    // THE SAME ACT is already on a feed and did not place it does not enter again — it waits or was refused, and another
    // add of the same changes nothing.
    // ONCE AN ACT, NEVER ONCE FOR GOOD: put out and let in again, its add names a new act, and the one before was undone by
    // the removal between (28 Dec 2026, a space of many returns: C's steps lost on the way to the others, C refused here
    // for its add of an invitation long over). Not while an operation waits: what places it may rest on that.
    if p.list.superseded.contains(&id) {
        return Err("this node's member is one its account replaced: it enters nothing".into());
    }
    let act = if me == p.list.owner { [0; 32] } else { p.ins.get(&me).copied().unwrap_or([0; 32]) };
    let own: Vec<Option<[u8; 32]>> = p.ops.iter().filter(|o| craftworks_groups::add_of(o) == Some((id, id))).map(|o| craftworks_groups::add_act(o)).collect();
    if !own.is_empty() && (act == [0; 32] || own.contains(&Some(act))) {
        return Err("its own add of itself is on a feed and did not place it: not entered again".into());
    }
    if !own.is_empty() && waiting > 0 {
        return Err("let in again, and an operation waits: not entered again before it is taken".into());
    }
    let mut ops = Vec::new();
    if let Some(add) = g.add_member_raw(&id, &leaf, &act)? {
        ops.push(add);
    }
    ops.push(g.rotate_seeded(blake3::derive_key("craftworks node enters by itself", &rand))?);
    decided("enter");
    Ok(ops)
}
/// THE ONE PLAN (`Group::reconcile`, the page's too): the listed placed, the put-out taken out by their act, one key change.
pub fn reconcile(g: &mut Group, p: &SpacePicture, _: Proof, seed: [u8; 32]) -> Reconciled {
    #[cfg(test)]
    if NO_RECONCILE.with(|f| f.get()) {
        return Reconciled::default();
    }
    let r = g.reconcile(&p.members, &|d| p.list.listed(d), &p.ins, &p.takes_out(), seed);
    if !r.ops.is_empty() {
        decided("reconcile");
    }
    r
}

/// THE MEMBERS THEIR ACCOUNTS REPLACED (K8.7) still placed, taken out with the reconcile.
pub fn retire(g: &mut Group, _: Proof, retiring: &[[u8; 32]], seed: [u8; 32]) -> Result<Vec<Vec<u8>>, String> {
    #[cfg(test)]
    if NO_RETIRE.with(|f| f.get()) {
        return Ok(Vec::new());
    }
    let ops = g.retire_superseded(retiring, seed)?;
    if !ops.is_empty() {
        decided("retire");
    }
    Ok(ops)
}

/// THE ACCOUNT TREE RECONCILED to its devices list (each current device with a signed leaf added, each placed one no
/// longer current taken out — one key change), and concurrent heads resolved by the LOWEST placed device only (two at
/// once fed each other key changes). `(what reconcile did, its operations and the heads' key change)`.
pub fn account_reconcile<H: Host>(h: &mut H, member: &[u8; 32], did: &[u8; 32], g: &mut Group, p: &AccountPicture, _: Proof, rand: [u8; 32], me: &[u8; 32], writer: bool) -> (Reconciled, Vec<Vec<u8>>) {
    let hexs = |b: &[u8; 32]| identity::hex(b);
    let cards: Vec<craftworks_groups::Card> = p.leaves.iter().map(|(m, l)| (hexs(m), *m, *l)).collect();
    let listed: Vec<String> = p.current.iter().map(hexs).collect();
    let ins: std::collections::BTreeMap<String, [u8; 32]> = p.current.iter().map(|m| (hexs(m), [0; 32])).collect();
    let outs: std::collections::BTreeMap<String, [u8; 32]> = p.leaves.keys().filter(|m| !p.current.contains(m)).map(|m| (hexs(m), [0; 32])).collect();
    let rec = g.reconcile(&cards, &|d| listed.iter().any(|l| l == d), &ins, &outs, rand);
    let mut ops = rec.ops.clone();
    // (CONCURRENT HEADS: `resolves_heads`, the spaces' rule — the lowest placed device at once, the writer's, the next
    // after its wait: an absent lowest device never leaves the account with no generation to write with.)
    if g.current_now().is_none() {
        let placed = g.members();
        if rec.ops.is_empty() && resolves_heads(h, member, did, false, &placed, me, writer) {
            if let Ok(op) = g.rotate_seeded(blake3::derive_key("craftworks account tree heads", &rand)) {
                ops.push(op);
            }
        }
    } else {
        heads_resolved(h, member, did);
    }
    if !ops.is_empty() {
        decided("account reconcile");
    }
    (rec, ops)
}

/// THE ACCOUNT's TREE MADE (members.js `account()` reconcile's root — G2c 3d: only a page made it, the node said "not
/// placed … nothing it can add" for a registration's empty channel): by THIS device, current, when the channel holds no
/// operation (read whole: an operation not merged is no proof there is none) and its tree places nobody. Two devices at
/// once both make one: the root kept is the LOWEST maker's (`AccountCheck::writers`), the other's tree dropped. NEVER
/// where this identity holds a generation of the account's tree (`held`): it had a tree — an empty read of its channel
/// is not "no tree" (the spaces' rule, `Reading::no_epochs`; the upgrade gate on v459: a fresh account's node read its
/// channel before its first operation). The root's operation.
#[allow(clippy::too_many_arguments)]
pub fn account_create(g: &mut Group, p: &AccountPicture, _: Proof, waiting: usize, held: bool, did: &[u8; 32], seed: &[u8; 32], me: &[u8; 32]) -> Result<Option<Vec<u8>>, String> {
    #[cfg(test)]
    if NO_ACCOUNT_CREATE.with(|f| f.get()) {
        return Ok(None);
    }
    if held || waiting > 0 || !p.ops.is_empty() || g.placed() || !g.members().is_empty() || !p.current.contains(me) {
        return Ok(None);
    }
    let (made, op) = Group::create(did, craftworks_groups::Account::of(seed))?;
    *g = made;
    decided("account create");
    Ok(Some(op))
}

/// THE ACCOUNT's TREE ENTERED BY THIS DEVICE (members.js `account()` reconcile's entry, K8.6 — G2c 3d: only a page did
/// it — a words login with every placed device away stayed out): this device CURRENT in the devices list, not placed in
/// a tree that exists, adds its own member (its signed leaf; no act — the account's check takes a current device) and
/// makes one key change. Added meanwhile by a placed device too, both adds converge. NEVER AGAIN while its own add of
/// itself is in the channel and did not place it (the spaces' rule, `enter`: fx 11-29, an add and a key change every
/// second wake-up). Its operations.
pub fn account_enter(g: &mut Group, p: &AccountPicture, _: Proof, seed: &[u8; 32], me: &[u8; 32], rand: [u8; 32]) -> Result<Vec<Vec<u8>>, String> {
    #[cfg(test)]
    if NO_ACCOUNT_ENTER.with(|f| f.get()) {
        return Ok(Vec::new());
    }
    if g.placed() || g.members().is_empty() || !p.current.contains(me) {
        return Ok(Vec::new());
    }
    if p.ops.iter().any(|o| craftworks_groups::add_of(o) == Some((*me, *me))) {
        return Err("its own add of itself is in the channel and did not place it: not entered again".into());
    }
    let (leaf, _) = craftworks_groups::Account::of(seed).signed_leaf();
    let mut ops = Vec::new();
    if let Some(add) = g.add_member_raw(me, &leaf, &[0; 32])? {
        ops.push(add);
    }
    ops.push(g.rotate_seeded(blake3::derive_key("craftworks node enters the account's tree by itself", &rand))?);
    decided("account enter");
    Ok(ops)
}
#[cfg(test)]
thread_local! {
    /// G2c 3d's controls: the node makes no account root (`NO_ACCOUNT_CREATE`) and never enters the account's tree by
    /// itself (`NO_ACCOUNT_ENTER`) — only a page did, before.
    pub(crate) static NO_ACCOUNT_CREATE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    pub(crate) static NO_ACCOUNT_ENTER: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// A KEY CHANGE OF THIS DEVICE's OWN LEAF ASKED BY ITS PAGE (`Decide { why: DECIDE_ROTATE }` — G2c 3d: members.js
/// `account().rotate()` made it in the page's own tree): made only on a whole picture, the tree in one head (a change
/// on heads is the heads' rule's), nothing else made this round. The operation, or none.
pub fn account_rotate(g: &mut Group, _: Proof, rand: [u8; 32]) -> Option<Vec<u8>> {
    g.current_now()?;
    let op = g.rotate_seeded(blake3::derive_key("craftworks account tree asked key change", &rand)).ok()?;
    decided("account rotate");
    Some(op)
}

/// THE DEVICES THE ACCOUNT's TREE STILL PLACES THAT ITS DEVICES LIST NO LONGER HOLDS (keys.js `rotateDataNow`'s
/// `stray` gate, G2c phase 2 — the page's alone before): a new data seed is sealed only once there are none (10-28
/// review: a page stopped after the key log, before the tree's removal, resumed and sealed the new seed with a
/// generation the removed device still reached). From a whole picture only. RECORDED as every decision is (`decided`):
/// it sets the rotation's gate — a new seed sealed with the generation it judged (G2c 3c/3d.7: unrecorded, a gate set on
/// a short picture — the devices list lacking this device's own credential, its push lost — was invisible to the
/// simulation's I-d, and `ShortDecides` was caught nowhere in `device-out`).
pub fn strays(g: &mut Group, p: &AccountPicture, _: Proof) -> Vec<[u8; 32]> {
    decided("account gate");
    g.members().into_iter().filter(|m| !p.current.contains(m)).collect()
}
