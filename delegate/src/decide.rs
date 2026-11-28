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

/// THE GENERATIONS ON THIS NODE (FOUNDATION "WHO RECEIVES IS DECIDED BY THE ONE WHO SEALS", the page's
/// `keepGenerations` too): every one reached HELD for reading (no proof: a short picture holds too); the WRITING MARK
/// moved only from a SETTLED picture (`judged`: its check and its proof — a tree stopped short of operations is never
/// marked from, 10-28 review) by the one rule, `Group::mark`: a clean tree's current generation written; not clean, the
/// mark CLEARED (nothing written with a generation one put out holds); a tree that does not place this device while the
/// list lists it — an empty or short read — judges nothing and LEAVES it (11-28: an empty read of the account's channel
/// cleared the mark a fresh page had just set, and its first space save was refused).
pub(crate) fn keep_generations<H: Host, C: Check>(h: &mut H, member: &[u8; 32], space: Option<[u8; 32]>, g: &mut Group, judged: Option<(&C, Settled)>) {
    for (n, k) in g.generations() {
        identity::hold_epoch(h, member, space, n, &k);
    }
    let Some((c, _)) = judged else { return };
    let w = match g.mark(c) {
        Mark::Write(n, k) => Some((n, k)),
        Mark::Leave(why) => {
            let at = space.map(|sp| sp[..6].iter().map(|b| format!("{b:02x}")).collect::<String>()).unwrap_or_else(|| "account".into());
            identity::upkeep_trace(h, &[format!("mark left [{at}]: {why}")]);
            return;
        }
        Mark::Clear(why) => {
            if let Some(sp) = space {
                identity::upkeep_trace(h, &[format!("not marked clean [{}]: {why}", sp[..6].iter().map(|b| format!("{b:02x}")).collect::<String>())]);
            }
            None
        }
    };
    decided(if w.is_some() { "mark" } else { "mark cleared" });
    identity::write_epoch(h, member, space, w.map(|(n, _)| n));
    // (A space's: WHICH ACCOUNTS the clean tree placed at that mark — the re-key's gate, `account_round::clean_at`.)
    if let (Some(sp), Some((n, _))) = (space, w) {
        let placed: Vec<String> = g.members().iter().filter_map(|m| c.account_of(m).or_else(|| g.whose(m).map(str::to_string))).collect();
        let moved = crate::account_round::clean_at(h, member, &sp).map(|(was, _)| was) != Some(n);
        crate::account_round::set_clean(h, member, &sp, n, placed);
        // (A re-key held for this, or the generation MOVED — a removal's key change: the re-key begun now, never the
        // next ten-minute round.)
        crate::rekey_round::clean_now(h, member, &sp, moved);
    }
}

/// THIS NODE's ACCOUNT PUT OUT of the space (`Group::put_out`): it writes no key operation — its remover takes it out.
pub fn put_out(g: &Group, p: &SpacePicture, _: Proof) -> bool {
    g.put_out(&p.mine(), &|d| p.list.listed(d), &p.outs)
}
/// WHETHER A RECONCILE WOULD CHANGE ANYTHING (`Group::due`: reconcile's own conditions) — taking out only whom this
/// node is the remover of (`SpacePicture::takes_out`).
///
/// A KEY CHANGE ALONE — the tree's members the list's, only its root missing (CONCURRENT HEADS: two key changes made at
/// once, or adds with none after) — is made by the LOWEST PLACED member's node only, as the account's tree is
/// (`account_reconcile`). (G2c sim, self-enter seeds 5 and 24, 11-28: A's and C's nodes each resolved the same two heads
/// at once, making two heads again — 50 key changes in a row, until a feed's flush stopped it at two heads for good.)
pub fn due(g: &mut Group, p: &SpacePicture, _: Proof) -> bool {
    let outs = p.takes_out();
    if !g.due(&p.members, &|d| p.list.listed(d), &outs) {
        return false;
    }
    g.members_due(&p.members, &|d| p.list.listed(d), &outs) || g.members().into_iter().min().is_some_and(|m| p.own.iter().any(|c| c.1 == m))
}
/// THE ONE PLAN (`Group::reconcile`, the page's too): the listed placed, the put-out taken out by their act, one key change.
pub fn reconcile(g: &mut Group, p: &SpacePicture, _: Proof, seed: [u8; 32]) -> Reconciled {
    let r = g.reconcile(&p.members, &|d| p.list.listed(d), &p.ins, &p.takes_out(), seed);
    if !r.ops.is_empty() {
        decided("reconcile");
    }
    r
}

/// THE MEMBERS THEIR ACCOUNTS REPLACED (K8.7) still placed, taken out with the reconcile.
pub fn retire(g: &mut Group, _: Proof, retiring: &[[u8; 32]], seed: [u8; 32]) -> Result<Vec<Vec<u8>>, String> {
    let ops = g.retire_superseded(retiring, seed)?;
    if !ops.is_empty() {
        decided("retire");
    }
    Ok(ops)
}

/// THE ACCOUNT TREE RECONCILED to its devices list (each current device with a signed leaf added, each placed one no
/// longer current taken out — one key change), and concurrent heads resolved by the LOWEST placed device only (two at
/// once fed each other key changes). `(what reconcile did, its operations and the heads' key change)`.
pub fn account_reconcile(g: &mut Group, p: &AccountPicture, _: Proof, rand: [u8; 32], me: &[u8; 32]) -> (Reconciled, Vec<Vec<u8>>) {
    let hexs = |b: &[u8; 32]| identity::hex(b);
    let cards: Vec<craftworks_groups::Card> = p.leaves.iter().map(|(m, l)| (hexs(m), *m, *l)).collect();
    let listed: Vec<String> = p.current.iter().map(hexs).collect();
    let ins: std::collections::BTreeMap<String, [u8; 32]> = p.current.iter().map(|m| (hexs(m), [0; 32])).collect();
    let outs: std::collections::BTreeMap<String, [u8; 32]> = p.leaves.keys().filter(|m| !p.current.contains(m)).map(|m| (hexs(m), [0; 32])).collect();
    let rec = g.reconcile(&cards, &|d| listed.iter().any(|l| l == d), &ins, &outs, rand);
    let mut ops = rec.ops.clone();
    if g.members().into_iter().min() == Some(*me) && g.current_now().is_none() {
        if let Ok(op) = g.rotate_seeded(blake3::derive_key("craftworks account tree heads", &rand)) {
            ops.push(op);
        }
    }
    if !ops.is_empty() {
        decided("account reconcile");
    }
    (rec, ops)
}
