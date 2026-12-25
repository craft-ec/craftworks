//! THE WALLET APP's core (TOKEN §7c): see a token's balance, SEND, and RECEIVE (tokens are made by their issuers' tools,
//! not here: a page that made them would let anyone flood the network with tokens) — pure, over `got` (a
//! contract's state as read; `Some(empty)`: read and NOT THERE), in the steps every token action takes (`tokens::Step`:
//! read these, have the delegate sign this, done). The wallet core (`craftworks_wallet`) builds every entry; nothing
//! here decides a token rule.

use crate::tokens::{begin, device_of, holding, on_our_clock, there, Ctx, Device, Got, Put, Step};
use craftworks_token_contract as t;
use craftworks_wallet::{Sources, Wallet};
use t::{Body, Definition, State};

/// A token as this account sees it.
#[derive(Debug, Clone, PartialEq)]
pub struct View {
    pub definition: Definition,
    /// What this account holds (its chain's balance; 0 when it has none — or, as the creator, its genesis not begun).
    pub balance: u128,
    /// Its chain is there (a creator's not begun: false, its genesis still to come with its first send).
    pub begun: bool,
    /// LOCKED as stake (a keeper mint's, a stake): not spendable, the weight of its witness lot (TOKEN §7a).
    pub staked: u128,
    /// Its ISSUANCE MINTS: (standing epoch, keeper amount (locked), witness fee (spendable), the entry's stamp), oldest
    /// first.
    pub mints: Vec<(u64, u128, u128, u64)>,
}

/// What a send built: the sender's chain to put, and the debit's name (what the receiver's credit cites).
#[derive(Debug, Clone, PartialEq)]
pub struct Sent {
    pub put: Put,
    pub nonce: [u8; 16],
}

/// What a receive built: the account's chain to put (`None`: nothing to take now), what it took, how many sends to it
/// are PENDING (inside their margin: takeable once the beacon passes it — ask again then), and how many are UNWITNESSED
/// (past it, but their debit not yet ACCEPTED by its committee: not value yet — ask again later).
#[derive(Debug, Clone, PartialEq)]
pub struct Received {
    pub put: Option<Put>,
    pub amount: u128,
    pub pending: u32,
    pub unwitnessed: u32,
    /// Why not accepted yet (its acceptance's answer), when unwitnessed.
    pub why: Option<String>,
}

fn token(id: &[u8; 32]) -> t::Tok {
    t::Tok { definition: *id, item: [0; 32] }
}

/// The token `id` as `owner` holds it.
pub fn view(ctx: &Ctx, got: Got, id: &[u8; 32], owner: &[u8; 32]) -> Result<Step<View>, String> {
    Ok(match holding(ctx, got, &token(id), owner)? {
        Step::Want(w) => Step::Want(w),
        Step::Sign(m) => Step::Sign(m),
        Step::Done(Some((h, keys))) => {
            let staked = t::walk(&h.params, &h.definition, &h.state, &|_, _| None, &|_| None, Some(&keys), 0, usize::MAX, &t::Extra::NONE).map_or(0, |w| w.staked);
            let mints = h.state.entries.iter().filter_map(|e| match e.body {
                t::Body::KeeperMint { epoch, amount, fee, .. } => Some((epoch, amount, fee, e.stamp)),
                _ => None,
            }).collect();
            Step::Done(View { begun: !h.state.entries.is_empty(), balance: h.state.balance(), staked, mints, definition: h.definition })
        }
        Step::Done(None) => {
            let Some(b) = got(id) else { return Ok(Step::Want(vec![*id])) };
            Step::Done(View { definition: Definition::decode(&b).ok_or("not a token definition")?, balance: 0, begun: false, staked: 0, mints: vec![] })
        }
    })
}

/// SEND `amount` of the token `id` from `from` to `to`, stamped `now` (the beacon's height): the creator's genesis
/// first when its chain is not begun, then the debit — signed by this node's device.
#[allow(clippy::too_many_arguments)]
pub fn send(ctx: &Ctx, got: Got, id: &[u8; 32], from: &[u8; 32], to: &[u8; 32], amount: u128, now: u64, dev: &Device) -> Result<Step<Sent>, String> {
    if from == to {
        return Err("a send to yourself".into());
    }
    let (mut held, keys) = match holding(ctx, got, &token(id), from)? {
        Step::Done(Some(h)) => h,
        Step::Done(None) => return Err("you hold none of this token".into()),
        Step::Want(w) => return Ok(Step::Want(w)),
        Step::Sign(m) => return Ok(Step::Sign(m)),
    };
    on_our_clock(ctx, &held.definition)?;
    let asking = device_of(dev);
    let w = Wallet { device: &asking, keys: &keys };
    if let Some(m) = begin(&w, &asking, &mut held, now)? {
        return Ok(Step::Sign(m));
    }
    let built = w.debit(&held, Body::Send { to: *to, amount }, now);
    if let Some(m) = asking.next() {
        return Ok(Step::Sign(m));
    }
    let entries = built.map_err(String::from)?;
    let nonce = entries.last().expect("a debit").nonce;
    let mut s = held.state;
    s.entries.extend(entries);
    Ok(Step::Done(Sent { put: Put { params: held.params.encode(), state: s.encode() }, nonce }))
}

/// STEALTH HOLDINGS (TOKEN §7f): a token's chains this wallet found (each a one-time owner) and their balances.
#[derive(Debug, Clone, PartialEq)]
pub struct Private {
    pub definition: Definition,
    /// Each found chain's owner and balance (0: announced, not yet received).
    pub chains: Vec<([u8; 32], u128)>,
}

impl Private {
    pub fn balance(&self) -> u128 {
        self.chains.iter().map(|c| c.1).sum()
    }
}

/// What a private send built: the chains to put, each payment's announcement (for the payments bags), and each REST
/// moved to a fresh address of this wallet's own (its announcement: this wallet keeps it found; announced too, so its
/// other devices find it).
#[derive(Debug, Clone, PartialEq)]
pub struct SentPrivately {
    pub puts: Vec<Put>,
    pub announces: Vec<stealth::Announce>,
    pub rest: Vec<stealth::Announce>,
}

use craftworks_wallet::stealth;

fn definition_of(got: Got, id: &[u8; 32]) -> Result<Result<Definition, [u8; 32]>, String> {
    match got(id) {
        None => Ok(Err(*id)),
        Some(b) if b.is_empty() => Err("the token is not there".into()),
        Some(b) => Ok(Ok(Definition::decode(&b).ok_or("not a token definition")?)),
    }
}

/// The chains `owners` (one-time owners this wallet found) of the token `id`, as read: (params, state — empty when
/// not there yet).
fn stealth_chains(ctx: &Ctx, got: Got, d: &Definition, id: &[u8; 32], owners: &[[u8; 32]]) -> Result<Result<Vec<(t::ChainParams, State)>, Vec<[u8; 32]>>, String> {
    let mut want = Vec::new();
    let mut out = Vec::new();
    for o in owners {
        let p = crate::tokens::chain(ctx, d, id, o, [0; 32]);
        match got(&p.id()) {
            None => want.push(p.id()),
            Some(b) if b.is_empty() => out.push((p, State::default())),
            Some(b) => out.push((p, State::decode(&b).ok_or("a chain that does not read")?)),
        }
    }
    Ok(if want.is_empty() { Ok(out) } else { Err(want) })
}

/// This wallet's PRIVATE holdings of the token `id`: the chains of the one-time owners it found.
pub fn private(ctx: &Ctx, got: Got, id: &[u8; 32], owners: &[[u8; 32]]) -> Result<Step<Private>, String> {
    let d = match definition_of(got, id)? {
        Err(w) => return Ok(Step::Want(vec![w])),
        Ok(d) => d,
    };
    Ok(match stealth_chains(ctx, got, &d, id, owners)? {
        Err(w) => Step::Want(w),
        Ok(cs) => Step::Done(Private { chains: cs.iter().map(|(p, s)| (p.owner, s.balance())).collect(), definition: d }),
    })
}

/// SEND `amount` of the token `id` PRIVATELY to the wallet whose card keys are `to`, from this wallet's stealth chains
/// (`mine`: each found chain's announcement — its R and owner), stamped `now`: from as FEW chains as can pay it (the
/// largest first), each debit to a fresh one-time owner of the recipient's (`rand`: fresh randomness, 32 bytes a
/// debit) and announced. Signed by the one-time keys (`seed`: this wallet's) — no delegate, no DID.
#[allow(clippy::too_many_arguments)]
pub fn send_private(ctx: &Ctx, got: Got, id: &[u8; 32], seed: &[u8; 32], mine: &[([u8; 32], [u8; 32])], to: &stealth::Public, amount: u128, rand: &[u8; 32], now: u64) -> Result<Step<SentPrivately>, String> {
    let d = match definition_of(got, id)? {
        Err(w) => return Ok(Step::Want(vec![w])),
        Ok(d) => d,
    };
    on_our_clock(ctx, &d)?;
    let owners: Vec<[u8; 32]> = mine.iter().map(|m| m.1).collect();
    let mut chains = match stealth_chains(ctx, got, &d, id, &owners)? {
        Err(w) => return Ok(Step::Want(w)),
        Ok(cs) => cs,
    };
    chains.sort_by_key(|(_, s)| std::cmp::Reverse(s.balance()));
    let keys = stealth::Keys::from_seed(seed);
    let none = craftworks_idlog_contract::Log { events: vec![] };
    let mut left = amount;
    let mut out = SentPrivately { puts: vec![], announces: vec![], rest: vec![] };
    for (i, (p, st)) in chains.into_iter().enumerate() {
        if left == 0 {
            break;
        }
        let have = st.balance();
        // What this chain sends: all it can (its transfer fee on top), at most what is left.
        let fee = |x: u128| x + t::transfer_fee(&d, &p.owner, x);
        let mut part = left.min(have);
        while part > 0 && fee(part) > have {
            part -= 1;
        }
        if part == 0 {
            continue;
        }
        let r = mine.iter().find(|m| m.1 == p.owner).map(|m| m.0).ok_or("a chain this wallet did not find")?;
        let one = keys.find(&r, &p.owner).ok_or("a chain that is not this wallet's")?;
        let paid = stealth::pay(to, blake3::Hasher::new_derive_key("craftworks wallet private send").update(rand).update(&(i as u32).to_le_bytes()).finalize().as_bytes()).ok_or("the recipient's card keys are not keys")?;
        let held = craftworks_wallet::Held { params: p, definition: d.clone(), state: st, blocks: Default::default() };
        let w = Wallet { device: &one, keys: &none };
        let entries = w.debit(&held, Body::Send { to: paid.to, amount: part }, now).map_err(String::from)?;
        let nonce = entries.last().expect("a debit").nonce;
        let mut held = held;
        held.state.entries.extend(entries);
        out.announces.push(stealth::Announce { token: *id, from: held.params.owner, nonce, to: paid.to, r: paid.r });
        // THE REST to a fresh address of this wallet's own (owner 10-10: a chain pays once — whoever it paid learns an
        // address that pays nobody else): the most that leaves its fee room, if at least the token's smallest send.
        let left_here = held.state.balance();
        let mut rest = left_here;
        while rest > 0 && fee(rest) > left_here {
            rest -= 1;
        }
        if rest >= d.min_send.max(1) {
            let own = stealth::pay(&keys.public(), blake3::Hasher::new_derive_key("craftworks wallet private rest").update(rand).update(&(i as u32).to_le_bytes()).finalize().as_bytes()).ok_or("this wallet's keys are not keys")?;
            let more = w.debit(&held, Body::Send { to: own.to, amount: rest }, now).map_err(String::from)?;
            let n2 = more.last().expect("a debit").nonce;
            held.state.entries.extend(more);
            out.rest.push(stealth::Announce { token: *id, from: held.params.owner, nonce: n2, to: own.to, r: own.r });
        }
        out.puts.push(Put { params: held.params.encode(), state: held.state.encode() });
        left -= part;
    }
    if left > 0 {
        return Err(format!("not enough: {} short", left));
    }
    Ok(Step::Done(out))
}

/// RECEIVE a payment this wallet found (`a`, its announcement) into its one-time chain: the credit from the paying
/// chain once its margin has passed — worked, no signature.
/// Taken only once the paying DEBIT is ACCEPTED (TOKEN §7a: `tokens::accepted` over `lot`) — a chain proves shape, its
/// witnesses that the money is real.
pub fn receive_private(ctx: &Ctx, lot: &crate::tokens::Lot, got: Got, a: &stealth::Announce, now: u64) -> Result<Step<Received>, String> {
    let d = match definition_of(got, &a.token)? {
        Err(w) => return Ok(Step::Want(vec![w])),
        Ok(d) => d,
    };
    on_our_clock(ctx, &d)?;
    let (mine, from) = match stealth_chains(ctx, got, &d, &a.token, &[a.to, a.from])? {
        Err(w) => return Ok(Step::Want(w)),
        Ok(mut cs) => (cs.remove(0), cs.remove(0)),
    };
    // A debit its sender SUPERSEDED (TOKEN §3d) was never value: nothing to take, ever — done with.
    if from.1.entries.iter().find(|e| e.nonce == a.nonce).is_some_and(|e| t::is_superseded(&from.1, e.seq)) {
        return Ok(Step::Done(Received { put: None, amount: 0, pending: 0, unwitnessed: 0, why: Some("its sender superseded it: never value".into()) }));
    }
    let pending = from.1.entries.iter().filter(|e| e.nonce == a.nonce && e.stamp.saturating_add(d.margin) > now).count() as u32;
    // Final: its debit ACCEPTED, or nothing is taken yet.
    if pending == 0 {
        if let Some(debit) = from.1.entries.iter().find(|e| e.nonce == a.nonce) {
            match crate::tokens::accepted(lot, got, &from.0, &d, &from.1, debit.seq)? {
                Step::Want(w) => return Ok(Step::Want(w)),
                Step::Sign(m) => return Ok(Step::Sign(m)),
                Step::Done(Err(why)) => return Ok(Step::Done(Received { put: None, amount: 0, pending: 0, unwitnessed: 1, why: Some(why) })),
                Step::Done(Ok(_)) => {}
            }
        }
    }
    let none = craftworks_idlog_contract::Log { events: vec![] };
    // Credits are worked: the collecting needs no key — any device stands in.
    let anyone = craftworks_wallet::Asking::new([0; 32], vec![], 0, vec![]);
    let held = craftworks_wallet::Held { params: mine.0, definition: d, state: mine.1, blocks: Default::default() };
    let chains = [(a.from, from.1)];
    let entries = Wallet { device: &anyone, keys: &none }.collect(&held, &Sources { chains: &chains, blocks: &Default::default(), programs: &[], shards: &[] }, now).map_err(String::from)?;
    let amount: u128 = entries.iter().map(|e| if let Body::Receive { amount, .. } = e.body { amount } else { 0 }).sum();
    let mut s = held.state;
    s.entries.extend(entries);
    Ok(Step::Done(Received { put: (amount > 0).then(|| Put { params: held.params.encode(), state: s.encode() }), amount, pending, unwitnessed: 0, why: None }))
}

/// A PAYMENT's STATUS (for the Wallet's history): its amount and stamp as its debit says, and its STAGE.
#[derive(Debug, Clone, PartialEq)]
pub struct Status {
    pub amount: u128,
    pub stamp: u64,
    pub stage: Stage,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Stage {
    /// Inside its margin: not final yet.
    Settling,
    /// Final, its committee has not accepted it yet (why).
    Unwitnessed(String),
    /// Accepted: this many of its committee signed.
    Accepted(usize),
    /// NOT SEEN, and why (a report carries its diagnosis): its chain is not on the network, or holds no such entry.
    Missing(String),
    /// SUPERSEDED by its sender (TOKEN §3d): its witnesses never signed it and never could — never value; its money
    /// went back to the sender.
    Superseded,
}

/// The STATUS of the payment `a` announces (sent or received alike): `None` when its debit is not in the paying chain
/// as read (not there yet, or not this payment).
pub fn status(ctx: &Ctx, lot: &crate::tokens::Lot, got: Got, a: &stealth::Announce, now: u64) -> Result<Step<Option<Status>>, String> {
    let d = match definition_of(got, &a.token)? {
        Err(w) => return Ok(Step::Want(vec![w])),
        Ok(d) => d,
    };
    let (p, s) = match stealth_chains(ctx, got, &d, &a.token, &[a.from])? {
        Err(w) => return Ok(Step::Want(w)),
        Ok(mut cs) => cs.remove(0),
    };
    let missing = |why: String| Ok(Step::Done(Some(Status { amount: 0, stamp: 0, stage: Stage::Missing(why) })));
    let Some(e) = s.entries.iter().find(|e| e.nonce == a.nonce) else {
        return missing(if s.entries.is_empty() {
            format!("its chain ({}…) is not on the network", p.id().iter().take(6).map(|b| format!("{b:02x}")).collect::<String>())
        } else {
            format!("its chain holds {} entr(ies), none this payment", s.entries.len())
        });
    };
    let amount = match e.body {
        Body::Send { amount, .. } | Body::Spend { amount, .. } => amount,
        _ => return Ok(Step::Done(None)),
    };
    if t::is_superseded(&s, e.seq) {
        return Ok(Step::Done(Some(Status { amount, stamp: e.stamp, stage: Stage::Superseded })));
    }
    if e.stamp.saturating_add(d.margin) > now {
        return Ok(Step::Done(Some(Status { amount, stamp: e.stamp, stage: Stage::Settling })));
    }
    Ok(match crate::tokens::accepted(lot, got, &p, &d, &s, e.seq)? {
        Step::Want(w) => Step::Want(w),
        Step::Sign(m) => Step::Sign(m),
        Step::Done(r) => Step::Done(Some(Status { amount, stamp: e.stamp, stage: match r {
            Ok(n) => Stage::Accepted(n),
            Err(why) => Stage::Unwitnessed(why),
        } })),
    })
}

/// What a SUPERSEDE built (TOKEN §3d): the chain to put, and the seqs it voided — `from` up to `to` (the supersede's own).
#[derive(Debug, Clone, PartialEq)]
pub struct Superseded {
    pub put: Put,
    pub from: u64,
    pub to: u64,
    /// The first voided entry's stamp (credits owed since then are collected again: the allowance's payouts).
    pub stamp: u64,
    /// The standing epochs whose KEEPER MINTS it voided (minted again: their lines are still owed).
    pub keeper_epochs: Vec<u64>,
}

/// SUPERSEDE the WEDGED tail of `h` (TOKEN §3d) that holds its entry `seq` — one the caller saw not accepted (the
/// page's witness queue, as an entry ages out): the tail runs from the first entry after the last ACCEPTED one; it is
/// superseded only once no witness can ever sign it (`may_supersede` at `now`) and no witness signed any of it (each
/// place's container, under its own lot). Built and signed by `w` (`asking`: the page's device, which signs by asking).
/// `Done(Err(why))`: not superseded — accepted, still signable, a witness signed, already superseded.
pub fn supersede_held(lot: &crate::tokens::Lot, got: Got, w: &Wallet, asking: Option<&craftworks_wallet::Asking>, h: &craftworks_wallet::Held, seq: u64, now: u64) -> Result<Step<Result<Superseded, String>>, String> {
    let s = &h.state;
    let (p, d) = (&h.params, &h.definition);
    if s.fork.is_some() {
        return Ok(Step::Done(Err("a forked chain".into())));
    }
    if t::is_superseded(s, seq) {
        return Ok(Step::Done(Err("already superseded".into())));
    }
    let Some(i) = s.entries.iter().position(|e| e.seq == seq) else { return Ok(Step::Done(Err("its chain holds no such entry".into()))) };
    // The tail: back from `seq` to the last accepted entry.
    let mut j = i + 1;
    while j > 0 {
        match crate::tokens::accepted(lot, got, p, d, s, s.entries[j - 1].seq)? {
            Step::Want(x) => return Ok(Step::Want(x)),
            Step::Sign(m) => return Ok(Step::Sign(m)),
            Step::Done(Ok(_)) if j == i + 1 => return Ok(Step::Done(Err("accepted".into()))),
            Step::Done(Ok(_)) => break,
            Step::Done(Err(_)) => j -= 1,
        }
    }
    let first = &s.entries[j];
    let stamp = now.max(s.entries.last().map_or(0, |e| e.stamp));
    if !t::may_supersede(first.stamp, stamp) {
        return Ok(Step::Done(Err(format!("its witnesses may still sign entry {} (stamped {}, now {})", first.seq, first.stamp, stamp))));
    }
    // No witness signed any of it (a signature at a place is the committee's to finish, never the owner's to void).
    let mut want = Vec::new();
    for k in j..s.entries.len() {
        let x = &s.entries[k];
        let (ep, _) = t::wallet::lot_of(x, k.checked_sub(1).map(|m| &s.entries[m]), d.margin).map_err(String::from)?;
        let wp = crate::tokens::witness_at(p.code_hash, lot, d.beacon, &p.id(), x.seq, ep);
        match there(got, &wp.id()) {
            Err(x) => want.push(x),
            Ok(Some(b)) if !wp.sigs(&b).is_empty() => return Ok(Step::Done(Err(format!("a witness signed entry {}: it is its committee's to finish", x.seq)))),
            Ok(_) => {}
        }
    }
    if !want.is_empty() {
        return Ok(Step::Want(want));
    }
    let built = w.supersede(h, first.seq, stamp);
    if let Some(m) = asking.and_then(|a| a.next()) {
        return Ok(Step::Sign(m));
    }
    let entries = built.map_err(String::from)?;
    let to = entries.last().expect("a supersede").seq;
    let keeper_epochs = s.entries[j..].iter().filter_map(|e| match e.body {
        Body::KeeperMint { epoch, .. } => Some(epoch),
        _ => None,
    }).collect();
    let mut st = s.clone();
    st.entries.extend(entries);
    Ok(Step::Done(Ok(Superseded { put: Put { params: p.encode(), state: st.encode() }, from: first.seq, to, stamp: first.stamp, keeper_epochs })))
}

/// SUPERSEDE the wedged tail of `owner`'s DID chain of the token `id` holding entry `seq` (`supersede_held`), signed by
/// this node's device (`dev`, through its delegate).
#[allow(clippy::too_many_arguments)]
pub fn supersede(ctx: &Ctx, lot: &crate::tokens::Lot, got: Got, id: &[u8; 32], owner: &[u8; 32], seq: u64, now: u64, dev: &Device) -> Result<Step<Result<Superseded, String>>, String> {
    let (held, keys) = match holding(ctx, got, &token(id), owner)? {
        Step::Done(Some(h)) => h,
        Step::Done(None) => return Ok(Step::Done(Err("its chain is not on the network".into()))),
        Step::Want(w) => return Ok(Step::Want(w)),
        Step::Sign(m) => return Ok(Step::Sign(m)),
    };
    on_our_clock(ctx, &held.definition)?;
    let asking = device_of(dev);
    let w = Wallet { device: &asking, keys: &keys };
    supersede_held(lot, got, &w, Some(&asking), &held, seq, now)
}

/// SUPERSEDE the wedged tail of this wallet's STEALTH chain `a.to` (`a`: the announcement it was found by — its R;
/// `seed`: the wallet's) of the token `a.token`, holding entry `seq` — signed by its one-time key.
pub fn supersede_private(ctx: &Ctx, lot: &crate::tokens::Lot, got: Got, a: &stealth::Announce, seed: &[u8; 32], seq: u64, now: u64) -> Result<Step<Result<Superseded, String>>, String> {
    let d = match definition_of(got, &a.token)? {
        Err(w) => return Ok(Step::Want(vec![w])),
        Ok(d) => d,
    };
    on_our_clock(ctx, &d)?;
    let (p, st) = match stealth_chains(ctx, got, &d, &a.token, &[a.to])? {
        Err(w) => return Ok(Step::Want(w)),
        Ok(mut cs) => cs.remove(0),
    };
    let one = stealth::Keys::from_seed(seed).find(&a.r, &a.to).ok_or("a chain that is not this wallet's")?;
    let none = craftworks_idlog_contract::Log { events: vec![] };
    let held = craftworks_wallet::Held { params: p, definition: d, state: st, blocks: Default::default() };
    supersede_held(lot, got, &Wallet { device: &one, keys: &none }, None, &held, seq, now)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tokens::{chain, device};
    use ed25519_dalek::{Signer as _, SigningKey};
    use std::collections::HashMap;

    const IDLOG: [u8; 32] = [6; 32];

    fn log(owner_seed: u8, next: u8) -> craftworks_idlog_contract::Log {
        let next = SigningKey::from_bytes(&[next; 32]).verifying_key().to_bytes();
        let e = craftworks_idlog_contract::Event::signed(0, [0; 32], &[owner_seed; 32], craftworks_idlog_contract::commit(&next), [1; 32], [1; 32], vec![]).unwrap();
        craftworks_idlog_contract::Log { events: vec![e] }
    }

    /// The page's loop: step, and on `Sign` have the "delegate" (the node key `node`) sign and step again.
    fn run<T>(node: u8, dev: &mut Device, step: &mut dyn FnMut(&Device) -> Result<Step<T>, String>) -> Result<T, String> {
        for _ in 0..8 {
            match step(dev)? {
                Step::Done(x) => return Ok(x),
                Step::Sign(m) => {
                    assert!(m.starts_with(t::ENTRY_DOMAIN));
                    dev.sigs.push((m.clone(), SigningKey::from_bytes(&[node; 32]).sign(&m).to_bytes()));
                }
                Step::Want(w) => panic!("wants {:?}", w.iter().map(|x| x[0]).collect::<Vec<_>>()),
            }
        }
        panic!("no end")
    }

    #[test]
    fn send_from_an_id_receive_privately_once_witnessed() {
        let ctx = Ctx { code_hash: [9; 32], beacon: [7; 32], idlog: IDLOG };
        let (la, lb) = (log(101, 151), log(102, 152));
        let (a, b) = (la.events[0].id(), lb.events[0].id());
        let (na, nb) = (SigningKey::from_bytes(&[12; 32]).verifying_key().to_bytes(), SigningKey::from_bytes(&[13; 32]).verifying_key().to_bytes());
        let mut da = device(na, &[craftworks_identity::credential(&a, &na, &[7; 32], &[101; 32])], &la, vec![]).unwrap();
        let db = device(nb, &[craftworks_identity::credential(&b, &nb, &[7; 32], &[102; 32])], &lb, vec![]).unwrap();
        // A token of A's: its whole supply A's, no mint authority.
        let d = Definition { code_hash: ctx.code_hash, decimals: 2, min_send: 1, genesis_owner: a, genesis_amount: 100_000, name: b"W".to_vec(), nonce: [1; 16], beacon: ctx.beacon, margin: 2, idlog: IDLOG, mint: None, freeze: None, ids: t::Ids::None, royalty: None, cap: 0, item: [0; 32], version: [0; 32], soulbound: false, transfer_fee: None, sale: None, keepers: None };
        let id = t::id(&ctx.code_hash, &d.encode());
        let (pa, pb) = (chain(&ctx, &d, &id, &a, [0; 32]), chain(&ctx, &d, &id, &b, [0; 32]));
        let mut got: HashMap<[u8; 32], Vec<u8>> = HashMap::new();
        got.insert(id, d.encode());
        // Nothing read yet: the chain and key log are wanted.
        let g = got.clone();
        assert_eq!(view(&ctx, &|x| g.get(x).cloned(), &id, &a), Ok(Step::Want(vec![pa.id(), pa.keys_id()])));
        for (k, v) in [(pa.id(), vec![]), (pa.keys_id(), la.encode()), (pb.id(), vec![]), (pb.keys_id(), lb.encode())] {
            got.insert(k, v);
        }
        let g = got.clone();
        // The creator, not begun: its whole supply to come; anyone else none.
        assert_eq!(view(&ctx, &|x| g.get(x).cloned(), &id, &a).map(|s| match s { Step::Done(v) => (v.balance, v.begun), _ => panic!() }), Ok((0, false)));
        assert_eq!(view(&ctx, &|x| g.get(x).cloned(), &id, &b).map(|s| match s { Step::Done(v) => (v.balance, v.begun), _ => panic!() }), Ok((0, false)));
        assert_eq!(send(&ctx, &|x| g.get(x).cloned(), &id, &b, &a, 1, 5, &db), Err("you hold none of this token".into()));
        assert_eq!(send(&ctx, &|x| g.get(x).cloned(), &id, &a, &a, 1, 5, &da), Err("a send to yourself".into()));
        // SEND 250 from the creator at height 5: its genesis first, then the debit — a chain the token takes.
        let sent = run(12, &mut da, &mut |dv| send(&ctx, &|x| g.get(x).cloned(), &id, &a, &b, 250, 5, dv)).unwrap();
        let ca = State::decode(&sent.put.state).unwrap();
        assert_eq!((ca.balance(), ca.entries.last().unwrap().nonce), (100_000 - 250, sent.nonce));
        assert_eq!(t::check(&pa, &d, &ca, &|_, _| None, &|_| None, Some(&la), &t::Extra::NONE), Ok(()));
        // Over the balance: refused.
        got.insert(pa.id(), sent.put.state.clone());
        let g = got.clone();
        assert_eq!(run(12, &mut da, &mut |dv| send(&ctx, &|x| g.get(x).cloned(), &id, &a, &b, 1_000_000, 6, dv)), Err("a debit over the balance".into()));
        // A token on ANOTHER beacon: read (its chains are its own beacon's), never written here.
        let far = Definition { beacon: [8; 32], ..d.clone() };
        let fid = t::id(&ctx.code_hash, &far.encode());
        let mut g2 = got.clone();
        g2.insert(fid, far.encode());
        g2.insert(chain(&ctx, &far, &fid, &a, [0; 32]).id(), vec![]);
        g2.insert(chain(&ctx, &far, &fid, &a, [0; 32]).keys_id(), la.encode());
        assert_eq!(chain(&ctx, &far, &fid, &a, [0; 32]).beacon, [8; 32]);
        assert_eq!(send(&ctx, &|x| g2.get(x).cloned(), &fid, &a, &b, 1, 9, &da), Err(format!("this token runs on another clock (beacon {}), not this site's", crate::tokens::short(&[8; 32]))));
        // PRIVATELY, in epoch 1 (where the test's stakers stand): A (its DID chain) pays B's card — a fresh one-time owner,
        // announced; B finds it by scanning and receives it — inside the margin pending, past it UNWITNESSED until its
        // committee signs the debit, then taken — and pays A's card back from that stealth chain; A takes it the same way.
        let tl = crate::tokens::testlot::stakers(&ctx, &mut got);
        let e1 = crate::tokens::testlot::E1;
        let (kb, ka) = (stealth::Keys::from_seed(&[22; 32]), stealth::Keys::from_seed(&[21; 32]));
        let paid = stealth::pay(&kb.public(), &[1; 32]).unwrap();
        let g = got.clone();
        let sent = run(12, &mut da, &mut |dv| send(&ctx, &|x| g.get(x).cloned(), &id, &a, &paid.to, 100, e1 + 12, dv)).unwrap();
        got.insert(pa.id(), sent.put.state.clone());
        let ann = stealth::Announce { token: id, from: a, nonce: sent.nonce, to: paid.to, r: paid.r };
        let found = kb.scan([&ann]);
        assert_eq!(found.len(), 1);
        assert!(ka.scan([&ann]).is_empty());
        let pb2 = chain(&ctx, &d, &id, &paid.to, [0; 32]);
        got.insert(pb2.id(), vec![]);
        let take = |a: &stealth::Announce, now: u64, got: &HashMap<[u8; 32], Vec<u8>>| crate::tokens::testlot::done(&|g| receive_private(&ctx, &tl.lot, g, a, now), got);
        assert_eq!(take(&ann, e1 + 13, &got), Ok(Received { put: None, amount: 0, pending: 1, unwitnessed: 0, why: None }));
        let unwitnessed = Received { put: None, amount: 0, pending: 0, unwitnessed: 1, why: Some("an entry its committee has not witnessed".into()) };
        assert_eq!(take(&ann, e1 + 14, &got), Ok(unwitnessed.clone()), "not value before its witnesses");
        let debit = State::decode(&got[&pa.id()]).unwrap();
        crate::tokens::testlot::witness(&tl, &mut got, &pa, &d, &debit, debit.entries.last().unwrap().seq, crate::tokens::testlot::SHORT);
        assert_eq!(take(&ann, e1 + 14, &got), Ok(unwitnessed), "ten of sixteen seats: short");
        crate::tokens::testlot::witness(&tl, &mut got, &pa, &d, &debit, debit.entries.last().unwrap().seq, crate::tokens::testlot::ENOUGH);
        // WITNESS FEES' COUNT (`wallet::fees`): the seats of those who signed, to their claimants; a signature by an
        // unseated key, or over another entry, counts nothing.
        {
            let dseq = debit.entries.last().unwrap().seq;
            let q = craftworks_wallet::queue::Queued { token: t::Tok { definition: id, item: [0; 32] }, owner: a, seq: dseq };
            let di = debit.entries.len() - 1;
            let (lot_epoch, _) = t::wallet::lot_of(&debit.entries[di], di.checked_sub(1).map(|j| &debit.entries[j]), d.margin).unwrap();
            let wp = crate::tokens::witness_at(ctx.code_hash, &tl.lot, d.beacon, &pa.id(), dseq, lot_epoch);
            let mut g4 = got.clone();
            let mut items = t::witness::Signatures::decode(&g4[&wp.id()]).unwrap().items;
            let stranger = SigningKey::from_bytes(&[99; 32]);
            let other = [5u8; 32];
            for (k, e) in [(&stranger, debit.entries.last().unwrap().hash()), (&tl.keys[0], other)] {
                items.push(t::witness::Signed { key: k.verifying_key().to_bytes(), owner: [0; 32], entry: e, at: 0, sig: k.sign(&t::witness::WitnessSig::message(&pa.id(), dseq, &e, 0)).to_bytes() });
            }
            items.sort();
            g4.insert(wp.id(), t::witness::Signatures { items }.encode());
            let entry = |q: &craftworks_wallet::queue::Queued| {
                let st = State::decode(&g4[&pa.id()])?;
                let i = st.entries.iter().position(|e| e.seq == q.seq)?;
                Some((pa.id(), st.entries[i].clone(), i.checked_sub(1).map(|j| st.entries[j].clone()), d.margin))
            };
            let claims = |ep: u64| crate::tokens::testlot::seats(&tl, &g4, ctx.code_hash, d.beacon, ep);
            let out = |h: u64| Some(*blake3::hash(&h.to_le_bytes()).as_bytes());
            let sigs = |c: &[u8; 32], sq: u64, ep: u64| crate::tokens::witness_sigs(&|id| g4.get(&id).cloned(), &crate::tokens::witness_at(ctx.code_hash, &tl.lot, d.beacon, c, sq, ep));
            let counts = craftworks_wallet::fees::count(&[q, q], &[], &craftworks_wallet::fees::Reads { pool: tl.lot.pool, entry: &entry, claims: &claims, out: &out, sigs: &sigs });
            let total = counts.values().sum::<u64>() as usize;
            assert!((t::wallet::NEED..=t::wallet::COMMITTEE).contains(&total) && counts.len() < 7, "each seat once, however often queued: {counts:?}");
        }
        let r = take(&ann, e1 + 14, &got).unwrap();
        assert_eq!((r.amount, r.pending, r.unwitnessed), (100, 0, 0));
        // THE PAGE'S WITNESS (S3): B's receive (its chain's first entry, citing A's witnessed debit), queued — each
        // staker drawn signs exactly its hash; a key with no claim is not seated.
        {
            let mut g3 = got.clone();
            let recv = State::decode(&r.put.as_ref().unwrap().state).unwrap();
            g3.insert(pb2.id(), recv.encode());
            let q = craftworks_wallet::queue::Queued { token: t::Tok { definition: id, item: [0; 32] }, owner: paid.to, seq: recv.entries[0].seq };
            let verdict = |me: [u8; 32]| crate::tokens::testlot::done(&|g| crate::witness::entry(&ctx, &tl.lot, g, &q, &me, e1 + 14, &[43; 32]), &g3).unwrap();
            let signs: Vec<crate::witness::Verdict> = tl.keys.iter().map(|k| verdict(k.verifying_key().to_bytes())).collect();
            let (lot_epoch, _) = t::wallet::lot_of(&recv.entries[0], None, d.margin).unwrap();
            let at = crate::tokens::witness_at(ctx.code_hash, &tl.lot, d.beacon, &pb2.id(), recv.entries[0].seq, lot_epoch);
            let (seated, not): (Vec<_>, Vec<_>) = signs.iter().zip(&tl.staked).partition(|(v, _)| **v != crate::witness::Verdict::NotSeated);
            assert!(seated.len() > not.len() && seated.iter().all(|(v, (cp, _))| **v == crate::witness::Verdict::Sign { at, entry: recv.entries[0].hash(), owner: cp.owner }), "{signs:?}");
            assert_eq!(verdict([77; 32]), crate::witness::Verdict::NotSeated);
        }
        // Its STATUS at each stage (what the history shows), from the same announcement.
        let st = |now: u64, got: &HashMap<[u8; 32], Vec<u8>>| crate::tokens::testlot::done(&|g| status(&ctx, &tl.lot, g, &ann, now), got).unwrap().map(|s| (s.amount, s.stage));
        assert_eq!(st(e1 + 13, &got), Some((100, Stage::Settling)));
        assert_eq!(st(e1 + 14, &got), Some((100, Stage::Accepted(t::wallet::NEED))));
        let mut unsigned = got.clone();
        crate::tokens::testlot::witness(&tl, &mut unsigned, &pa, &d, &debit, debit.entries.last().unwrap().seq, 0);
        assert_eq!(st(e1 + 14, &unsigned), Some((100, Stage::Unwitnessed("an entry its committee has not witnessed".into()))));
        let other = crate::tokens::testlot::done(&|g| status(&ctx, &tl.lot, g, &stealth::Announce { nonce: [0; 16], ..ann }, e1 + 14), &got).unwrap().unwrap();
        assert!(matches!(other.stage, Stage::Missing(ref w) if w.contains("none this payment")), "{:?}", other.stage);
        got.insert(pb2.id(), r.put.unwrap().state);
        let g = got.clone();
        let mine = [(paid.r, paid.to)];
        let Ok(Step::Done(v)) = private(&ctx, &|x| g.get(x).cloned(), &id, &[paid.to]) else { panic!("private") };
        assert_eq!(v.balance(), 100);
        assert_eq!(send_private(&ctx, &|x| g.get(x).cloned(), &id, &[22; 32], &mine, &ka.public(), 101, &[2; 32], e1 + 15), Err("not enough: 1 short".into()));
        assert_eq!(send_private(&ctx, &|x| g.get(x).cloned(), &id, &[21; 32], &mine, &ka.public(), 10, &[2; 32], e1 + 15), Err("a chain that is not this wallet's".into()));
        let Ok(Step::Done(back)) = send_private(&ctx, &|x| g.get(x).cloned(), &id, &[22; 32], &mine, &ka.public(), 30, &[2; 32], e1 + 15) else { panic!("sent") };
        assert_eq!((back.puts.len(), back.announces.len(), back.rest.len()), (1, 1, 1));
        let sb2 = State::decode(&back.puts[0].state).unwrap();
        let alice_chain = State::decode(&got[&pa.id()]).unwrap();
        assert_eq!(t::check(&pb2, &d, &sb2, &|_, o| (o == &a).then(|| alice_chain.clone()), &|_| None, None, &t::Extra::NONE), Ok(()));
        // THE CHAIN PAYS ONCE: 30 to A, the other 70 to a fresh address of B's own — the chain left empty; only B's scan
        // finds that address, and it is not the one A was paid at.
        assert_eq!(sb2.balance(), 0);
        let rest = back.rest[0];
        assert_eq!((rest.from, kb.scan([&rest]).len(), ka.scan([&rest]).len()), (paid.to, 1, 0));
        assert_ne!(rest.to, back.announces[0].to);
        assert!(matches!(sb2.entries.last().unwrap().body, Body::Send { amount: 70, .. }));
        let back_ann = back.announces[0];
        assert_eq!(back_ann.from, paid.to);
        let found = ka.scan([&back_ann]);
        assert_eq!(found.len(), 1);
        got.insert(pb2.id(), back.puts[0].state.clone());
        got.insert(chain(&ctx, &d, &id, &back_ann.to, [0; 32]).id(), vec![]);
        let paid_seq = sb2.entries.iter().find(|e| e.nonce == back_ann.nonce).unwrap().seq;
        crate::tokens::testlot::witness(&tl, &mut got, &pb2, &d, &sb2, paid_seq, crate::tokens::testlot::ALL);
        assert_eq!(take(&back_ann, e1 + 18, &got).map(|r| r.amount), Ok(30));
        // Neither stealth chain names a DID: their owners are one-time keys' sets.
        assert!(![pb2.owner, back_ann.to].contains(&a) && ![pb2.owner, back_ann.to].contains(&b));
    }

    /// TOKEN §3d, the page's rule: A's DID chain pays B's card at e1 + 12 and no witness ever signs the payment. Until no
    /// witness can sign it, nothing is superseded; once none can (and none did), A's device supersedes it — the 100
    /// back with A, the payment's status SUPERSEDED, B's wallet done with it. Where any witness signed: refused.
    #[test]
    fn a_wedged_payment_is_superseded_by_its_sender_only_once_no_witness_can_sign_it() {
        let ctx = Ctx { code_hash: [9; 32], beacon: [7; 32], idlog: IDLOG };
        let la = log(101, 151);
        let a = la.events[0].id();
        let na = SigningKey::from_bytes(&[12; 32]).verifying_key().to_bytes();
        let mut da = device(na, &[craftworks_identity::credential(&a, &na, &[7; 32], &[101; 32])], &la, vec![]).unwrap();
        let d = Definition { code_hash: ctx.code_hash, decimals: 2, min_send: 1, genesis_owner: a, genesis_amount: 100_000, name: b"W".to_vec(), nonce: [1; 16], beacon: ctx.beacon, margin: 2, idlog: IDLOG, mint: None, freeze: None, ids: t::Ids::None, royalty: None, cap: 0, item: [0; 32], version: [0; 32], soulbound: false, transfer_fee: None, sale: None, keepers: None };
        let id = t::id(&ctx.code_hash, &d.encode());
        let pa = chain(&ctx, &d, &id, &a, [0; 32]);
        let mut got: HashMap<[u8; 32], Vec<u8>> = HashMap::new();
        got.insert(id, d.encode());
        got.insert(pa.id(), vec![]);
        got.insert(pa.keys_id(), la.encode());
        let tl = crate::tokens::testlot::stakers(&ctx, &mut got);
        let e1 = crate::tokens::testlot::E1;
        let kb = stealth::Keys::from_seed(&[22; 32]);
        let paid = stealth::pay(&kb.public(), &[1; 32]).unwrap();
        let g = got.clone();
        let sent = run(12, &mut da, &mut |dv| send(&ctx, &|x| g.get(x).cloned(), &id, &a, &paid.to, 100, e1 + 12, dv)).unwrap();
        got.insert(pa.id(), sent.put.state.clone());
        got.insert(chain(&ctx, &d, &id, &paid.to, [0; 32]).id(), vec![]);
        let s = State::decode(&sent.put.state).unwrap();
        let seq = s.entries.last().unwrap().seq;
        // Its writer and genesis accepted; the payment never signed.
        for k in 0..seq {
            crate::tokens::testlot::witness(&tl, &mut got, &pa, &d, &s, k, crate::tokens::testlot::ALL);
        }
        crate::tokens::testlot::witness(&tl, &mut got, &pa, &d, &s, seq, 0);
        let ann = stealth::Announce { token: id, from: a, nonce: sent.nonce, to: paid.to, r: paid.r };
        // The page's loop: read what it wants (not there: read and NOT THERE), have the delegate sign what it asks.
        let sup = |now: u64, got: &HashMap<[u8; 32], Vec<u8>>, da: &mut Device| -> Result<Result<Superseded, String>, String> {
            let mut g = got.clone();
            for _ in 0..32 {
                let gg = g.clone();
                match supersede(&ctx, &tl.lot, &|x| gg.get(x).cloned(), &id, &a, seq, now, da)? {
                    Step::Done(r) => return Ok(r),
                    Step::Want(w) => w.into_iter().for_each(|x| {
                        g.entry(x).or_default();
                    }),
                    Step::Sign(m) => da.sigs.push((m.clone(), SigningKey::from_bytes(&[12; 32]).sign(&m).to_bytes())),
                }
            }
            Err("no end".into())
        };
        // Its witnesses may still sign it: waits.
        let early = sup(e1 + 20, &got, &mut da).unwrap();
        assert!(matches!(&early, Err(w) if w.starts_with("its witnesses may still sign")), "{early:?}");
        // Late enough — but some witnesses signed it: its committee's to finish, never the owner's to void.
        let late = 3 * e1 - 512;
        let mut signed = got.clone();
        crate::tokens::testlot::witness(&tl, &mut signed, &pa, &d, &s, seq, crate::tokens::testlot::SHORT);
        let refused = sup(late, &signed, &mut da).unwrap();
        assert!(matches!(&refused, Err(w) if w.starts_with("a witness signed entry")), "{refused:?}");
        // ACCEPTED: nothing to supersede.
        let mut accepted = got.clone();
        crate::tokens::testlot::witness(&tl, &mut accepted, &pa, &d, &s, seq, crate::tokens::testlot::ENOUGH);
        assert_eq!(sup(late, &accepted, &mut da).unwrap(), Err("accepted".into()));
        // None signed, none can: superseded — the 100 back.
        let done = sup(late, &got, &mut da).unwrap().unwrap();
        assert_eq!((done.from, done.to), (seq, seq + 1));
        let after = State::decode(&done.put.state).unwrap();
        assert_eq!(after.balance(), 100_000);
        assert_eq!(t::check(&pa, &d, &after, &|_, _| None, &|_| None, Some(&la), &t::Extra::NONE), Ok(()));
        got.insert(pa.id(), done.put.state.clone());
        // The payment: SUPERSEDED; B's wallet takes nothing and is done with it.
        let st = crate::tokens::testlot::done(&|g| status(&ctx, &tl.lot, g, &ann, late), &got).unwrap().unwrap();
        assert_eq!(st.stage, Stage::Superseded);
        let r = crate::tokens::testlot::done(&|g| receive_private(&ctx, &tl.lot, g, &ann, late), &got).unwrap();
        assert_eq!((r.put.is_none(), r.pending, r.unwitnessed), (true, 0, 0));
        // Asked again: already superseded.
        assert_eq!(sup(late, &got, &mut da).unwrap(), Err("already superseded".into()));
    }
}
