//! WALLET VERIFICATION (docs/TOKEN.md §5b, §7a, foundation 6): what makes a balance VALUE. An entry is value once it is
//! ACCEPTED — 11 of the clock's 16 votes signed it ([`crate::witness::accepted`]). A witness signs only by INDUCTION
//! ([`may_witness`]): the chain holds as written, the entry before it is accepted, and every entry it cites (the send a
//! receive credits, the lock a fill names, the lock and fill a claim names) is accepted. So an accepted entry stands on
//! an accepted past, and a wallet checks ONE entry — the one paying it — and walks nothing.

use crate::witness::{self, Accepted, WitnessSig};
use crate::{supply, timed, Body, ChainParams, Definition, Entry, State, Tok, Why};

/// How far behind the clock a witness still signs an entry's stamp: one epoch. (One it never reached — its witnesses away
/// — is not stuck: its owner SUPERSEDES it, TOKEN §3d, `crate::may_supersede`.)
pub const FRESH: u64 = supply::EPOCH;
/// The heights at a table's start in which its holders witness nothing: the last signatures of the table before are on
/// their way, and must not meet another entry accepted at the same place.
pub const SETTLE: u64 = 3;

/// Where a wallet (or a witness) reads from: the clock's VOTES (whose signature counts when), the witness signatures held
/// for a place (chain id, seq), and what the entries name.
pub struct Source<'a> {
    pub votes: witness::Votes<'a>,
    pub sigs: Sigs<'a>,
    /// A PROGRAM's state by its contract id (an escrow's release and payouts are checked against it).
    pub program: &'a dyn Fn(&[u8; 32]) -> Option<Vec<u8>>,
    /// A token's FREEZE LIST, by its definition (a debit of a frozen — or paused — account is never signed).
    pub freeze: &'a dyn Fn(&[u8; 32]) -> Option<crate::freeze::List>,
    /// An account's KEY LOG, by its DID (an owner entry is signed only on the account's current key).
    pub keys: &'a dyn Fn(&[u8; 32]) -> Option<craftworks_idlog_contract::Log>,
    /// A chain WHOLE — its history read back from its cut's blocks (`cut::whole`), where its live copy starts at a cut:
    /// an escrow, its release or a sale behind a cut is still found (audit 10-10: a seller's cut hid its escrow from
    /// the buyer's payout).
    pub history: &'a dyn Fn(&Tok, &[u8; 32]) -> Option<State>,
}

/// A place's SIGNATURES as read: (chain id, seq) → those its container holds.
pub type Sigs<'a> = &'a dyn Fn(&[u8; 32], u64) -> Vec<WitnessSig>;

/// A chain to find an entry `nonce` in: its live copy, or — the entry not there and the copy starting at a cut — its
/// whole history.
fn holding(src: &Source, chain: &dyn Fn(&Tok, &[u8; 32]) -> Option<State>, t: &Tok, o: &[u8; 32], has: &dyn Fn(&State) -> bool) -> Option<State> {
    let live = chain(t, o)?;
    if has(&live) || !live.entries.first().is_some_and(|e| matches!(e.body, Body::Cut { .. })) {
        return Some(live);
    }
    (src.history)(t, o).filter(|h| has(h)).or(Some(live))
}

/// Is `e` of `chain` ACCEPTED? `Ok`: the votes behind it.
pub fn accept(src: &Source, chain: &ChainParams, e: &Entry) -> Result<Accepted, Why> {
    let id = chain.id();
    witness::accepted(src.votes, &id, e.seq, &e.hash(), &(src.sigs)(&id, e.seq))
}

/// Is standing epoch `epoch`'s STATEMENT root `root` ACCEPTED — signed at its `statement::witness_place` (seq 0) by the
/// votes of a table that lent none ([`payable`])? What a payout by a statement rests on: a root
/// anyone may post, value only once witnessed.
pub fn statement_accept(src: &Source, epoch: u64, root: &[u8; 32]) -> Result<Accepted, Why> {
    let place = craftworks_reputation::statement::witness_place(epoch);
    payable(witness::accepted(src.votes, &place, 0, root, &(src.sigs)(&place, 0))?)
}

/// NOTHING NEW UNDER A LOAN (TOKEN §5b): while votes are lent to the seed, what there is moves, and nothing is issued.
pub fn payable(a: Accepted) -> Result<Accepted, Why> {
    if a.lent {
        return Err("a statement accepted while votes are lent to the seed");
    }
    Ok(a)
}

/// The entries `e` (of `p`'s chain) CITES in other chains, found in them as `chain` reads them: a receive's send; a
/// vesting step's vest. A mint cites its supply shard (signed by the mint authority, not witnessed); an escrow's
/// release and payouts, its program (checked by `program_entry`). `Err`: a cited entry not found.
pub fn cited(p: &ChainParams, e: &Entry, chain: &dyn Fn(&Tok, &[u8; 32]) -> Option<State>) -> Result<Vec<(ChainParams, Entry)>, Why> {
    let find = |t: Tok, owner: [u8; 32], pick: &dyn Fn(&Entry) -> bool| -> Result<(ChainParams, Entry), Why> {
        let c = p.at(t, owner);
        let held = chain(&t, &owner).ok_or("a cited chain not held")?;
        let i = held.entries.iter().position(pick).ok_or("a cited entry not held")?;
        // Never on an entry its owner SUPERSEDED (TOKEN §3d): it was never value, and never will be.
        if crate::is_superseded(&held, held.entries[i].seq) {
            return Err("a cited entry its owner superseded");
        }
        Ok((c, held.entries[i].clone()))
    };
    Ok(match &e.body {
        Body::Receive { from, .. } | Body::Vested { from, .. } | Body::FeeClaim { from, .. } => vec![find(p.tok(), *from, &|x| crate::debit_for(x, &p.owner, e))?],
        // A holders' share: the claimant's chain of the copy — the entry that says it HELD the copy at the sale (its
        // last stamped at or before it) accepted.
        Body::HolderPayout { sold, copy, at, .. } => {
            let t = Tok { definition: sold.0.definition, item: crate::numbered_item(&sold.0.definition, *copy) };
            let held = chain(&t, &p.owner).ok_or("a cited chain not held")?;
            let i = held.entries.iter().rposition(|x| x.stamp <= *at).ok_or("a cited entry not held")?;
            vec![(p.at(t, p.owner), held.entries[i].clone())]
        }
        _ => vec![],
    })
}

/// THE WITNESS RULE: may a holder of votes sign `p`'s entry at `seq` (of token `d`)? The chain UP TO that entry holds — `holds`, the
/// contract's check from scratch, run on that prefix so the entry is among the last the contract checks in full (its
/// citations against what they cite, not only their names); for a CUT, also the history it summarises read whole and audited (`cut::whole`,
/// `cut::audit` — a holder that never had the prefix takes a cut as given) — and is not forked; the entry before it is
/// accepted; every entry it cites is accepted; the TIMED rules hold at its own stamp ([`timed`]: a refund, a release, a
/// fill, a citation — append rules a first copy skips); and it is stamped neither ahead of the beacon nor more than
/// [`FRESH`] behind it (`now`: the beacon's height as
/// the witness reads it — a first copy is taken by a node without the append rules, so a stamp from the future, which
/// would let a timed entry such as a vesting step or a refund come early, is refused here). `Ok`: the entry's hash, what
/// the witness signs. (Never sign two entries
/// at one seq: that is the equivocation that burns the witness's stake — the witness's own memory.)
#[allow(clippy::too_many_arguments)]
pub fn may_witness(src: &Source, p: &ChainParams, d: &Definition, s: &State, seq: u64, now: u64, holds: &dyn Fn(&State) -> Result<(), Why>, chain: &dyn Fn(&Tok, &[u8; 32]) -> Option<State>) -> Result<[u8; 32], Why> {
    // A table's holders let the one before it finish first ([`SETTLE`]).
    if (src.votes)(now).is_some_and(|t| t.n > 0 && now < t.from + SETTLE) {
        return Err("a table that only just began");
    }
    if s.fork.is_some() {
        return Err("a forked chain");
    }
    let i = s.entries.iter().position(|e| e.seq == seq).ok_or("an entry not held")?;
    // A SUPERSEDED entry is void (TOKEN §3d): never signed, whatever its stamp.
    if crate::is_superseded(s, seq) {
        return Err("an entry its owner superseded");
    }
    let prefix = State { entries: s.entries[..=i].to_vec(), fork: None };
    holds(&prefix)?;
    let e = &s.entries[i];
    if e.stamp > now {
        return Err("an entry stamped ahead of the beacon");
    }
    if e.stamp.saturating_add(FRESH) < now {
        return Err("an entry stamped too long ago");
    }
    // A SPEND (an allowance's or an operator's) is witnessed within the margin of its stamp, as an append takes it — a
    // spender whose permission was turned off cannot date one back to before (audit 10-10: up to an epoch back).
    if matches!(e.body, Body::Spend { .. }) && e.stamp.saturating_add(d.margin) < now {
        return Err("a spend stamped too long ago");
    }
    timed(d, e.stamp, &prefix, e)?;
    // FROZEN or PAUSED (TOKEN §2): a debit of an account its freeze list said frozen at the entry's stamp — the append
    // rule a first copy skips (audit 10-10).
    // (A supersede moves no value: what it takes back never was.)
    let debit = !matches!(e.body, Body::Supersede { .. }) && e.balance < i.checked_sub(1).map_or(0, |j| s.entries[j].balance);
    if d.freeze.is_some() && debit {
        let list = (src.freeze)(&p.definition).ok_or("the freeze list not read")?;
        if list.frozen_at(&p.owner, e.stamp) {
            return Err("a debit of a frozen account");
        }
    }
    // A place already TAKEN: another entry at this seq accepted (an owner's later outranking entry, or a fork shown to
    // another committee) — never a second one (audit 10-10).
    taken(src, p, e)?;
    // A RELEASE or PAYOUT of a program: the program BACKED by real, accepted escrows to it.
    program_entry(src, p, s, i, chain)?;
    // NOTHING NEW UNDER A LOAN (TOKEN §5b).
    if matches!(e.body, Body::Match { .. }) && (src.votes)(now).is_none_or(|t| t.loan != 0) {
        return Err("a match while votes are lent to the seed");
    }
    match (&e.body, i.checked_sub(1)) {
        // A SUPERSEDE stands on the entry before what it voids, not on its (void) predecessor (TOKEN §3d).
        (Body::Supersede { from }, _) => supersede_rests(src, p, s, i, *from)?,
        (_, Some(j)) => {
            accept(src, p, &s.entries[j])?;
        }
        (_, None) if seq != 0 => return Err("an entry whose predecessor is not held"),
        (_, None) => {}
    }
    // On the account's CURRENT key (the append rule a first copy skips): a device stolen before a rotation signs
    // nothing a witness takes.
    crate::on_current_key(s, i, (src.keys)(&p.owner).as_ref())?;
    for (c, x) in cited(p, e, chain)? {
        accept(src, &c, &x)?;
    }
    Ok(e.hash())
}

/// What a SUPERSEDE (entry `i` of `s`, voiding seqs `from` on) stands on (TOKEN §3d): the entry before `from` ACCEPTED
/// (so it voids only an unaccepted tail), and NO witness signature at any place it voids. What the contract already holds it to (`walk`): a tail stamped so long ago that no
/// witness signs it, nor any container takes a signature of it, again (`may_supersede`). So nothing anyone was credited
/// by — nor anything a committee began to sign — is ever voided; and a voided entry can never become value after.
pub fn supersede_rests(src: &Source, p: &ChainParams, s: &State, i: usize, from: u64) -> Result<(), Why> {
    let id = p.id();
    let j = s.entries[..i].iter().position(|x| x.seq == from).ok_or("a supersede of nothing held")?;
    match j.checked_sub(1) {
        Some(k) => {
            accept(src, p, &s.entries[k])?;
        }
        None if from != 0 => return Err("an entry whose predecessor is not held"),
        None => {}
    }
    for x in &s.entries[j..i] {
        if (src.sigs)(&id, x.seq).iter().any(|w| w.chain == id && w.seq == x.seq) {
            return Err("a supersede of an entry a witness signed");
        }
    }
    Ok(())
}

/// A program's section BACKED (TOKEN §5): it holds (conservation per token), and every escrow it lists is an `Escrow`
/// to THIS program, of that amount, in the chain it names, and ACCEPTED. What a program pays out is then only ever
/// what real escrows put in — whatever the program does.
pub fn program_backed(src: &Source, base: &ChainParams, prog: &[u8; 32], chain: &dyn Fn(&Tok, &[u8; 32]) -> Option<State>) -> Result<crate::escrow::Section, Why> {
    let b = (src.program)(prog).ok_or("the program is not read")?;
    let (sec, rest) = crate::escrow::Section::decode_prefix(&b).ok_or("a program with no escrow section")?;
    sec.holds()?;
    let mut rooted: Option<u64> = None;
    for ((tok, owner, nonce), amount, th) in &sec.escrows {
        let c = holding(src, chain, tok, owner, &|c: &State| c.entries.iter().any(|x| &x.nonce == nonce)).ok_or("an escrow's chain not read")?;
        let i = c.entries.iter().position(|x| &x.nonce == nonce).ok_or("a program listing an escrow that is not there")?;
        let x = &c.entries[i];
        let Body::Escrow { program, amount: a, terms, .. } = &x.body else { return Err("a program listing an escrow that is not there") };
        if program != prog || a != amount || crate::escrow::terms_hash(terms) != *th {
            return Err("a program listing an escrow that is not there");
        }
        // STATEMENT-ROOTED (the allowance): every such escrow names one epoch.
        if let Some(e) = crate::escrow::statement_epoch(terms) {
            if rooted.is_some_and(|r| r != e) {
                return Err("a program listing escrows for two epochs");
            }
            rooted = Some(e);
        }
        // Reclaimed by its owner (the program never took it in time): nothing of this program is signed on.
        if c.entries[i..].iter().any(|y| matches!(&y.body, Body::Reclaim { escrow } if escrow == nonce)) {
            return Err("a program listing an escrow reclaimed");
        }
        accept(src, &base.at(*tok, *owner), x)?;
    }
    // Its verdict's ROOT (right after its section) the one ACCEPTED for the epoch — a verdict under any other root backs
    // nothing (and its escrows are reclaimable).
    if let Some(e) = rooted {
        if !sec.refunds.is_empty() || !sec.pays.is_empty() {
            let root: [u8; 32] = rest.get(..32).and_then(|r| r.try_into().ok()).ok_or("a statement-rooted verdict with no root")?;
            statement_accept(src, e, &root)?;
        }
    }
    Ok(sec)
}

/// The witness rule for an `Unescrow` / `Payout` (entry `i` of `s`): its program backed, and the entry its verdict.
pub(crate) fn program_entry(src: &Source, p: &ChainParams, s: &State, i: usize, chain: &dyn Fn(&Tok, &[u8; 32]) -> Option<State>) -> Result<(), Why> {
    let e = &s.entries[i];
    match &e.body {
        Body::Unescrow { escrow, refund, verdict } => {
            let (prog, closes) = s.entries[..i]
                .iter()
                .find_map(|x| match &x.body {
                    Body::Escrow { program, terms, .. } if &x.nonce == escrow => Some((*program, crate::escrow::closes_at(terms))),
                    _ => None,
                })
                .ok_or("a release of no escrow held")?;
            // (Past the close and SETTLE heights more: every copy holds the split that stands.)
            if closes.is_some_and(|h| h.checked_add(SETTLE).is_none_or(|h| e.stamp < h)) {
                return Err("a release before its program closes");
            }
            let sec = program_backed(src, p, &prog, chain)?;
            (sec.refund_of(&(p.tok(), p.owner, *escrow)) == Some(*refund) && sec.hash() == *verdict).then_some(()).ok_or("a release that is not its program's verdict")
        }
        // (A match rests on the very payout it matches.)
        Body::Match { program, params, key, amount, verdict, .. } => {
            let c = crate::contribution::Params::decode(params).ok_or("a match of what is no contribution")?;
            let sec = program_backed(src, p, program, chain)?;
            (sec.pay(key) == Some((c.token, p.owner, *amount)) && sec.hash() == *verdict).then_some(()).ok_or("a match that is not its contribution's verdict")?;
            released_under(src, p, &sec, chain)
        }
        Body::Payout { program, key, amount, verdict, .. } => {
            let sec = program_backed(src, p, program, chain)?;
            (sec.pay(key) == Some((p.tok(), p.owner, *amount)) && sec.hash() == *verdict).then_some(()).ok_or("a payout that is not its program's verdict")?;
            released_under(src, p, &sec, chain)
        }
        // A reclaim: its program has NOT taken the escrow — as this witness reads it (not there, or not listing it).
        Body::Reclaim { escrow } => {
            let prog = s.entries[..i]
                .iter()
                .find_map(|x| match &x.body {
                    Body::Escrow { program, .. } if &x.nonce == escrow => Some(*program),
                    _ => None,
                })
                .ok_or("a release of no escrow held")?;
            // (A program whose listing is not backed — an escrow in it fake or reclaimed — took nothing: its verdict
            // is never paid out, so its escrows come back.)
            let listed = (src.program)(&prog).and_then(|b| crate::escrow::Section::decode_prefix(&b).map(|x| x.0)).is_some_and(|sec| sec.escrows.iter().any(|(r, ..)| *r == (p.tok(), p.owner, *escrow)));
            // (Judged on this chain as it stood BEFORE the reclaim — else the reclaim itself would unback the program.)
            let before = State { entries: s.entries[..i].to_vec(), fork: s.fork.clone() };
            let upto = |t: &Tok, o: &[u8; 32]| if *t == p.tok() && *o == p.owner { Some(before.clone()) } else { chain(t, o) };
            let took = listed && program_backed(src, p, &prog, &upto).is_ok();
            (!took).then_some(()).ok_or("a reclaim of an escrow its program took")
        }
        Body::HolderPayout { program, sold, at, verdict, .. } => {
            // The sale's time is the sold copy's ESCROW's stamp (one holder of each copy then): `at` must be it.
            let c = holding(src, chain, &sold.0, &sold.1, &|c: &State| sale_at(c, &sold.2).is_some()).ok_or("an escrow's chain not read")?;
            if sale_at(&c, &sold.2) != Some(*at) {
                return Err("a holders' share dated other than its sale");
            }
            let sec = program_backed(src, p, program, chain)?;
            if sec.hash() != *verdict {
                return Err("a holders' share that is not its program's verdict");
            }
            sec.pay(&crate::escrow::fee_key(sold)).filter(|(t, to, _)| *t == p.tok() && *to == crate::HOLDERS).ok_or("a holders' share that is not its program's verdict")?;
            released_under(src, p, &sec, chain)
        }
        _ => Ok(()),
    }
}

/// Is `e`'s place already TAKEN by a DIFFERENT entry accepted there — under whichever table?
fn taken(src: &Source, p: &ChainParams, e: &Entry) -> Result<(), Why> {
    let id = p.id();
    let sigs = (src.sigs)(&id, e.seq);
    let mut others: Vec<[u8; 32]> = sigs.iter().map(|x| x.entry).filter(|x| *x != e.hash()).collect();
    others.sort();
    others.dedup();
    if others.iter().any(|o| witness::accepted(src.votes, &id, e.seq, o, &sigs).is_ok()) {
        return Err("a place another entry was accepted at");
    }
    Ok(())
}

/// ONE VERDICT PER PROGRAM (TOKEN §4): a payout is signed only once EVERY escrow its program lists was released under
/// THIS section — an accepted `Unescrow` naming its hash in the escrow's chain. An escrow is released once, so of two
/// verdicts a program's copies might hold (a crossing and a refund; two order sets), only one is ever paid out.
fn released_under(src: &Source, p: &ChainParams, sec: &crate::escrow::Section, chain: &dyn Fn(&Tok, &[u8; 32]) -> Option<State>) -> Result<(), Why> {
    let h = sec.hash();
    for ((tok, owner, nonce), ..) in &sec.escrows {
        let released = |c: &State| c.entries.iter().any(|x| matches!(&x.body, Body::Unescrow { escrow, verdict, .. } if escrow == nonce && *verdict == h));
        let c = holding(src, chain, tok, owner, &released).ok_or("an escrow's chain not read")?;
        let i = c.entries.iter().position(|x| matches!(&x.body, Body::Unescrow { escrow, verdict, .. } if escrow == nonce && *verdict == h)).ok_or("a payout before every escrow of its verdict is released")?;
        accept(src, &p.at(*tok, *owner), &c.entries[i])?;
    }
    Ok(())
}

/// When a copy was SOLD (TOKEN §1c): the stamp of its escrow `nonce` in its seller's chain — the moment its edition's
/// holders' shares are of.
pub fn sale_at(seller: &State, nonce: &[u8; 16]) -> Option<u64> {
    seller.entries.iter().find(|x| &x.nonce == nonce && matches!(x.body, Body::Escrow { .. })).map(|x| x.stamp)
}

/// THE WATCH (TOKEN §7a): the EQUIVOCATIONS in one place's witness signatures (`sigs`: its container) by `holders` — each
/// an account and the key it witnesses with (its device's: the seats' `by`): a key that signed two different entries at
/// that (chain, seq). Each: (its account, the burn to append to its chain of the staked token — anyone may, with work).
/// One per account.
pub fn equivocations(sigs: &[WitnessSig], holders: &[([u8; 32], [u8; 32])]) -> Vec<([u8; 32], Body)> {
    let mut out: Vec<([u8; 32], Body)> = Vec::new();
    for (owner, key) in holders {
        if out.iter().any(|(o, _)| o == owner) {
            continue;
        }
        let mine: Vec<&WitnessSig> = sigs.iter().filter(|s| s.signed_by(key)).collect();
        if let Some((a, b)) = mine.iter().flat_map(|a| mine.iter().map(move |b| (*a, *b))).find(|(a, b)| witness::equivocation(key, a, b)) {
            out.push((*owner, Body::Slash { key: *key, a: a.clone(), b: b.clone() }));
        }
    }
    out
}
