//! ROUNDS OF CONTRIBUTIONS (TOKEN §7h) in the page's core and the delegate's witness round: a payment as DEPOSITS into a round,
//! its NOTES, what the votes sign of a round (its RING, then its VERDICT) and its SETTLING, by anyone. Pure, over `got`; the
//! contracts and the witness rule hold every rule but one: a holder of votes signs only what it found itself, here.

use crate::contribution::{collect, held, pay_out, put, Settled};
use crate::tokens::{accepted, clock_of, on_our_clock, there, witness_at, Ctx, Got, Put, Step};
use crate::wallet::{definition_of, out_of_private, stealth_chains};
use crate::witness::{seated, Verdict};
use craftworks_clock_contract as C;
use craftworks_note_contract as N;
use craftworks_round_contract as K;
use craftworks_token_contract as t;
use craftworks_wallet::stealth;
use t::{round, witness::Signatures, Body, State};

pub use K::Params;

type Id = [u8; 32];

/// The network's rounds: what every one of them has alike.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rounds {
    /// The round's and the list's contract codes (hashes).
    pub code: Id,
    pub notes: Id,
    /// The token paid, Craftworks' account, what a deposit is.
    pub token: Id,
    pub share: Id,
    pub unit: u128,
    pub len: u32,
    pub noted: u32,
    pub people: u8,
}

impl Rounds {
    /// A network's, from its two contract codes (hashes) and its set-up (`{ unit, len, noted, people }`, each with its default: a
    /// test network's are smaller).
    pub fn set_up(code: Id, notes: Id, token: Id, share: Id, cfg: &serde_json::Value) -> Self {
        let n = |k: &str, d: u64| cfg.get(k).and_then(|x| x.as_u64()).unwrap_or(d);
        Rounds { code, notes, token, share, unit: n("unit", 5 * 10u64.pow(t::DECIMALS as u32)) as u128, len: n("len", round::PERIOD as u64).max(1) as u32, noted: n("noted", round::NOTED as u64) as u32, people: n("people", round::PEOPLE as u64) as u8 }
    }
    pub fn at(&self, ctx: &Ctx, period: u32, n: u32) -> Params {
        Params { code: self.code, token: t::Tok { definition: self.token, item: [0; 32] }, token_code: ctx.code_hash, clock: ctx.beacon, idlog: ctx.idlog, notes: self.notes, share: self.share, unit: self.unit, len: self.len, noted: self.noted, people: self.people, period, n }
    }
    /// Is `p` one of these? (A round by its params alone could name another clock, and so votes of its own.)
    pub fn ours(&self, ctx: &Ctx, p: &Params) -> bool {
        self.at(ctx, p.period, p.n) == *p
    }
    /// The rounds of `period` as read, in order, up to the first not there.
    pub fn of(&self, ctx: &Ctx, got: Got, period: u32) -> Step<Vec<(Params, K::State)>> {
        let mut out = Vec::new();
        for n in 0.. {
            let p = self.at(ctx, period, n);
            match there(got, &p.id()) {
                Err(w) => return Step::Want(vec![w]),
                Ok(b) => match b.and_then(|b| K::State::decode(&p, &b)) {
                    Some(s) => out.push((p, s)),
                    None => break,
                },
            }
        }
        Step::Done(out)
    }
    /// WHERE A PAYMENT GOES at height `now`: the period's first round still open with room (a few places kept for those on
    /// their way), else a new one.
    pub fn open(&self, ctx: &Ctx, got: Got, now: u64) -> Step<Params> {
        let period = (now / self.len as u64) as u32;
        self.of(ctx, got, period).map(|all| all.iter().find(|(_, s)| s.ring.is_none() && s.deposits.len() + 16 <= N::RING_MAX).map_or_else(|| self.at(ctx, period, all.len() as u32), |x| x.0))
    }
}

/// A round as read (`None`: not there).
pub fn read(got: Got, p: &Params) -> Step<Option<K::State>> {
    match there(got, &p.id()) {
        Err(w) => Step::Want(vec![w]),
        Ok(b) => Step::Done(b.and_then(|b| K::State::decode(p, &b))),
    }
}

/// The SECRET of a payment's deposit `i`: what its key and its notes are made from.
pub fn secret(of: &Id, i: u32) -> Id {
    *blake3::Hasher::new_derive_key("craftworks round deposit").update(of).update(&i.to_le_bytes()).finalize().as_bytes()
}

/// A payment MADE: its deposits (whose chain, which entry), the chains to put, their rest on a fresh address (a private
/// send's).
#[derive(Debug, Clone, PartialEq)]
pub struct Given {
    pub deposits: Vec<(Id, [u8; 16])>,
    pub puts: Vec<Put>,
    pub rest: Vec<stealth::Announce>,
}

/// GIVE `units` deposits to the round `p`, for the account `by` (public: its level), out of ONE stealth chain of this wallet
/// (`seed`, `mine`, `rand`: as `wallet::send_private`), at `now`. `IN_PIECES`: it holds enough, but in no one chain: it is sent
/// to itself first.
pub const IN_PIECES: &str = "the money is in pieces";
#[allow(clippy::too_many_arguments)]
pub fn give(ctx: &Ctx, got: Got, p: &Params, by: &Id, units: u32, of: &Id, seed: &Id, mine: &[(Id, Id)], rand: &Id, now: u64) -> Result<Step<Given>, String> {
    let d = match definition_of(got, &p.token.definition)? {
        Err(w) => return Ok(Step::Want(vec![w])),
        Ok(d) => d,
    };
    on_our_clock(ctx, &d)?;
    let (from, to) = p.window();
    if units == 0 || !(from..to).contains(&now) {
        return Err("no deposit of this round".into());
    }
    let amount = p.unit * units as u128;
    let owners: Vec<Id> = mine.iter().map(|m| m.1).collect();
    let chains = match stealth_chains(ctx, got, &d, &p.token.definition, &owners)? {
        Err(w) => return Ok(Step::Want(w)),
        Ok(c) => c,
    };
    let needs = |o: &Id| p.unit.saturating_add(t::transfer_fee(&d, o, p.unit)).saturating_mul(units as u128);
    // (The smallest that does: the large ones stay whole.)
    let Some((c, _)) = chains.iter().filter(|(c, s)| s.balance() >= needs(&c.owner)).min_by_key(|(_, s)| s.balance()) else {
        let all: u128 = chains.iter().map(|x| x.1.balance()).sum();
        return Err(if all >= amount { IN_PIECES.into() } else { format!("not enough: {} short", amount - all) });
    };
    let mine: Vec<(Id, Id)> = mine.iter().filter(|m| m.1 == c.owner).copied().collect();
    let until = now + p.hold();
    let step = out_of_private(ctx, got, &p.token.definition, seed, &mine, amount, rand, now, &mut |_, _, _| {
        Ok((0..units).map(|i| (Body::Escrow { program: p.id(), terms: round::terms(by, &N::key(&secret(of, i)).1), amount: p.unit, until }, p.unit)).collect())
    })?;
    Ok(step.map(|o| Given { deposits: o.debits.iter().map(|x| (x.0, x.1)).collect(), puts: o.puts, rest: o.rest }))
}

/// Enough votes for `entry` among a place's signatures: of one table, one a holder, none before `after`. (As few as do.)
fn enough(clock: &C::State, held: &Signatures, entry: &Id, after: u64) -> Option<Vec<K::Sig>> {
    let mut tables: Vec<(C::Table, u32, Vec<K::Sig>)> = Vec::new();
    for s in held.items.iter().filter(|s| s.entry == *entry && s.at >= after) {
        let Some(t) = clock.table_at(s.at) else { continue };
        let Some(seat) = t.seats.iter().find(|x| x.by == s.key) else { continue };
        let i = tables.iter().position(|x| x.0.n == t.n).unwrap_or_else(|| {
            tables.push((t.clone(), 0, vec![]));
            tables.len() - 1
        });
        tables[i].1 += seat.votes as u32;
        tables[i].2.push(K::Sig { key: s.key, at: s.at, sig: s.sig });
        if tables[i].1 >= C::NEED {
            return Some(tables.swap_remove(i).2);
        }
    }
    None
}
fn signatures(ctx: &Ctx, got: Got, place: &Id, seq: u64) -> Result<Signatures, Id> {
    Ok(there(got, &witness_at(ctx.code_hash, ctx.beacon, place, seq).id())?.and_then(|b| Signatures::decode(&b)).unwrap_or_default())
}

/// A deposit SHOWN to its round, by anyone, once its escrow is accepted. `Err(why)`: not yet, or no more.
pub fn show(ctx: &Ctx, got: Got, p: &Params, owner: &Id, nonce: &[u8; 16]) -> Result<Step<Result<Option<Put>, String>>, String> {
    let c = p.chain(owner);
    let (b, r) = match (there(got, &c.id()), read(got, p)) {
        (Ok(b), Step::Done(r)) => (b, r),
        (b, r) => return Ok(Step::Want(b.err().into_iter().chain(if let Step::Want(w) = r { w } else { vec![] }).collect())),
    };
    let r = r.unwrap_or_default();
    if r.deposits.iter().any(|d| d.owner == *owner && d.entry.nonce == *nonce) {
        return Ok(Step::Done(Ok(None)));
    }
    if r.ring.is_some() {
        return Ok(Step::Done(Err("the round closed without it".into())));
    }
    let s = b.and_then(|b| State::decode(&b)).unwrap_or_default();
    let Some(e) = s.entries.iter().find(|e| e.nonce == *nonce && matches!(e.body, Body::Escrow { .. })) else { return Ok(Step::Done(Err("its money is not there".into()))) };
    let (clock, sigs) = match (clock_of(got, &ctx.beacon), signatures(ctx, got, &c.id(), e.seq)) {
        (Ok(c), Ok(s)) => (c.unwrap_or_default(), s),
        (c, s) => return Ok(Step::Want(c.err().into_iter().chain(s.err()).collect())),
    };
    let Some(sigs) = enough(&clock, &sigs, &e.hash(), e.stamp) else { return Ok(Step::Done(Err("not accepted yet".into()))) };
    let d = K::Deposit { owner: *owner, entry: e.clone(), sigs };
    d.holds(p, &clock)?;
    Ok(Step::Done(Ok(Some(Put { params: p.encode(), state: K::State { deposits: vec![d], ..Default::default() }.encode(p) }))))
}

/// The NOTE of the deposit `secret` in list `list` of the round `p`, to `to`. `None`: written already. (`rand`: 32 fresh bytes.)
pub fn note(got: Got, p: &Params, secret: &Id, list: u8, to: &Id, rand: &Id) -> Result<Step<Option<Put>>, String> {
    let s = match read(got, p) {
        Step::Done(s) => s.filter(|s| s.ring.is_some()).ok_or("a round with no ring yet")?,
        Step::Want(w) => return Ok(Step::Want(w)),
        Step::Sign(m) => return Ok(Step::Sign(m)),
    };
    let l = *K::lists(p, &s.deposits).get(list as usize).ok_or("no such list")?;
    let held = match there(got, &t::id(&p.notes, &l.encode())) {
        Err(w) => return Ok(Step::Want(vec![w])),
        Ok(b) => b.and_then(|b| N::State::decode(&b)).unwrap_or_default(),
    };
    let keys = K::keys(&s.deposits);
    let n = N::Note::make(&l, &N::Ring::new(&l, &keys)?, secret, to, rand)?;
    // (One stands a deposit: a second would only fight the first.)
    if held.notes.iter().any(|x| x.tag == n.tag) {
        return Ok(Step::Done(None));
    }
    Ok(Step::Done(Some(Put { params: l.encode(), state: N::State { ring: keys, notes: vec![n] }.encode() })))
}

/// WHICH TRY a holder (`me`) signs at `place` now: the first where it has signed nothing and something can still reach
/// [`C::NEED`]. `None`: none now — it signed where it still may, so it waits. A holder signs one thing at a place, ever, so a
/// place where too few are left for any entry is dead for good, and only then is the next begun: never two decided.
fn next_try(ctx: &Ctx, got: Got, table: &C::Table, place: &Id, me: &Id) -> Result<Option<u64>, Id> {
    for k in 0..round::TRIES {
        let sigs = signatures(ctx, got, place, k)?.items;
        let signed = |by: &Id| sigs.iter().any(|s| s.key == *by);
        let free: u32 = table.seats.iter().filter(|s| !signed(&s.by)).map(|s| s.votes as u32).sum();
        let of = |e: &Id| -> u32 { table.seats.iter().filter(|x| sigs.iter().any(|s| s.key == x.by && s.entry == *e && s.at >= table.from)).map(|x| x.votes as u32).sum() };
        let best = sigs.iter().map(|s| of(&s.entry)).max().unwrap_or(0);
        if best + free >= C::NEED {
            return Ok((!signed(me)).then_some(k));
        }
    }
    Ok(None)
}

/// What a round waits for its votes to sign now (`ring`, or its verdict), if anything.
enum Due {
    Ring(K::State),
    Verdict(K::State, Vec<(Id, u32)>),
    Nothing(&'static str),
}

fn due(got: Got, p: &Params, now: u64) -> Result<Step<Due>, String> {
    let s = match read(got, p) {
        Step::Done(s) => s.unwrap_or_default(),
        Step::Want(w) => return Ok(Step::Want(w)),
        Step::Sign(m) => return Ok(Step::Sign(m)),
    };
    if s.tally.is_some() {
        return Ok(Step::Done(Due::Nothing("paid out already")));
    }
    let Some(ring) = &s.ring else {
        if !K::ready(p, &s.deposits, now) || now < p.window().1.min(s.deposits.iter().map(|d| d.entry.stamp).max().unwrap_or(0) + t::MARGIN) {
            return Ok(Step::Done(Due::Nothing("a round still open")));
        }
        // Each deposit AS IT STANDS IN ITS CHAIN: there, never voided, not taken back, accepted under the clock read here
        // (the round's own copy of its signatures could be anyone's first put). One that is not is left out, not waited for.
        let mut want = Vec::new();
        let mut good = Vec::new();
        for d in &s.deposits {
            let c = p.chain(&d.owner);
            let st = match there(got, &c.id()) {
                Ok(b) => b.and_then(|b| State::decode(&b)).unwrap_or_default(),
                Err(w) => {
                    want.push(w);
                    continue;
                }
            };
            let stands = st.entries.contains(&d.entry) && !t::is_superseded(&st, d.entry.seq) && !st.entries.iter().any(|e| matches!(&e.body, Body::Reclaim { escrow } if *escrow == d.entry.nonce));
            if !stands {
                continue;
            }
            match accepted(got, &c, &st, d.entry.seq)? {
                Step::Want(w) => want.extend(w),
                Step::Done(Ok(_)) => good.push(d.clone()),
                _ => {}
            }
        }
        if !want.is_empty() {
            return Ok(Step::Want(want));
        }
        let good = K::State { deposits: good, ..Default::default() };
        return Ok(Step::Done(if K::ready(p, &good.deposits, now) { Due::Ring(good) } else { Due::Nothing("a round still open") }));
    };
    if now < ring.sigs.iter().map(|x| x.at).max().unwrap_or(0) + p.noted as u64 {
        return Ok(Step::Done(Due::Nothing("its notes are still being written")));
    }
    let lists = K::lists(p, &s.deposits);
    let (mut want, mut read) = (Vec::new(), Vec::new());
    for l in &lists {
        match there(got, &t::id(&p.notes, &l.encode())) {
            Ok(b) => read.push(b.and_then(|b| N::State::decode(&b))),
            Err(w) => want.push(w),
        }
    }
    if !want.is_empty() {
        return Ok(Step::Want(want));
    }
    let tally = K::tally(p, &s.deposits, &|l| read[l.list as usize].clone());
    Ok(Step::Done(Due::Verdict(s, tally)))
}
impl Due {
    /// Where it is signed, and what.
    fn says(&self, p: &Params) -> Option<(Id, Id, u64)> {
        match self {
            Due::Ring(s) => Some((round::ring_place(&p.id()), K::ring_entry(&s.deposits), s.deposits.iter().map(|d| d.entry.stamp).max().unwrap_or(0))),
            Due::Verdict(s, tally) => Some((round::verdict_place(&p.id()), K::section(p, &s.deposits, Some(tally)).hash(), s.ring.iter().flat_map(|r| &r.sigs).map(|x| x.at).max().unwrap_or(0))),
            Due::Nothing(_) => None,
        }
    }
}

/// THE VERDICT on round `p` for witness key `me` (as `witness::entry`'s on a queued entry): its ring signed once it is ready, over the
/// deposits this node found to stand; its section once its notes are written, over the tally this node added up. Never what
/// somebody else says either is.
pub fn sign(rounds: &Rounds, ctx: &Ctx, got: Got, p: &Params, me: &Id, now: u64) -> Result<Step<Verdict>, String> {
    match seated(got, &ctx.beacon, now, me) {
        Err(w) => return Ok(Step::Want(vec![w])),
        Ok(None) => return Ok(Step::Done(Verdict::Later("its clock is not there"))),
        Ok(Some(false)) => return Ok(Step::Done(Verdict::NotSeated)),
        Ok(Some(true)) => {}
    }
    if !rounds.ours(ctx, p) {
        return Ok(Step::Done(Verdict::Refused("a round that is not this network's".into())));
    }
    let table = clock_of(got, &ctx.beacon).ok().flatten().and_then(|c| c.table_at(now).cloned()).ok_or("no table")?;
    if table.n > 0 && now < table.from + t::wallet::SETTLE {
        return Ok(Step::Done(Verdict::Later("a table that only just began")));
    }
    let due = match due(got, p, now)? {
        Step::Done(d) => d,
        Step::Want(w) => return Ok(Step::Want(w)),
        Step::Sign(m) => return Ok(Step::Sign(m)),
    };
    let Some((place, entry, _)) = due.says(p) else {
        return Ok(Step::Done(Verdict::Later(if let Due::Nothing(why) = due { why } else { "" })));
    };
    Ok(match next_try(ctx, got, &table, &place, me) {
        Err(w) => Step::Want(vec![w]),
        Ok(None) => Step::Done(Verdict::Later("signed already")),
        Ok(Some(k)) => Step::Done(Verdict::Sign { at: witness_at(ctx.code_hash, ctx.beacon, &place, k), entry }),
    })
}

/// What the votes SIGNED, put into the round, by anyone: its ring, then its tally. `None`: nothing (yet).
pub fn seal(ctx: &Ctx, got: Got, p: &Params, now: u64) -> Result<Step<Option<Put>>, String> {
    let due = match due(got, p, now)? {
        Step::Done(d) => d,
        Step::Want(w) => return Ok(Step::Want(w)),
        Step::Sign(m) => return Ok(Step::Sign(m)),
    };
    let Some((place, entry, after)) = due.says(p) else { return Ok(Step::Done(None)) };
    let clock = match clock_of(got, &ctx.beacon) {
        Ok(c) => c.unwrap_or_default(),
        Err(w) => return Ok(Step::Want(vec![w])),
    };
    for k in 0..round::TRIES {
        let held = match signatures(ctx, got, &place, k) {
            Ok(h) => h,
            Err(w) => return Ok(Step::Want(vec![w])),
        };
        if held.items.is_empty() {
            break;
        }
        let Some(sigs) = enough(&clock, &held, &entry, after) else { continue };
        let seal = K::Seal { t: k as u32, sigs };
        let s = match due {
            Due::Ring(s) => K::State { ring: Some(seal), ..s },
            Due::Verdict(s, tally) => K::State { tally: Some((tally, seal)), ..s },
            Due::Nothing(_) => unreachable!("it says something"),
        };
        return Ok(Step::Done(Some(Put { params: p.encode(), state: s.encode(p) })));
    }
    Ok(Step::Done(None))
}

/// SETTLE the round, by anyone, for the receivers `who` (`craft`: $CRAFT's id, its matches with it): every deposit RELEASED, then —
/// all of that accepted — each one's PAYOUT and MATCH, on their own public chains. Run again until nothing is `left`.
pub fn settle(ctx: &Ctx, got: Got, p: &Params, who: &[Id], craft: Option<&Id>, now: u64) -> Result<Step<Settled>, String> {
    let s = match read(got, p) {
        Step::Done(s) => s.unwrap_or_default(),
        Step::Want(w) => return Ok(Step::Want(w)),
        Step::Sign(m) => return Ok(Step::Sign(m)),
    };
    let mut out = Settled::default();
    if s.tally.is_none() {
        out.left.push("its verdict".into());
        return Ok(Step::Done(out));
    }
    let (id, state, verdict) = (p.id(), s.encode(p), s.section(p).hash());
    let mut owners: Vec<Id> = s.deposits.iter().map(|d| d.owner).collect();
    owners.sort();
    owners.dedup();
    let mut want = Vec::new();
    for o in &owners {
        let (h, keys) = match held(ctx, got, &p.token.definition, o)? {
            Step::Done(x) => x,
            Step::Want(w) => {
                want.extend(w);
                continue;
            }
            Step::Sign(m) => return Ok(Step::Sign(m)),
        };
        let release = |nonce: &[u8; 16]| h.state.entries.iter().find_map(|e| match &e.body {
            Body::Unescrow { escrow, verdict, .. } if escrow == nonce && !t::is_superseded(&h.state, e.seq) => Some((e.seq, *verdict)),
            _ => None,
        });
        let all: Vec<_> = s.deposits.iter().filter(|d| d.owner == *o).map(|d| release(&d.entry.nonce)).collect();
        if all.iter().any(|r| r.is_none()) {
            let more = collect(&id, &state, &h, &keys, now)?;
            if !more.is_empty() {
                out.puts.push(put(&h, more));
            }
            out.left.push("a release, just made".into());
            continue;
        }
        for (seq, v) in all.into_iter().flatten() {
            if v != verdict {
                return Err("released under another verdict".into());
            }
            match accepted(got, &h.params, &h.state, seq)? {
                Step::Want(w) => want.extend(w),
                Step::Done(Err(why)) => out.left.push(format!("a release: {why}")),
                _ => {}
            }
        }
    }
    if !want.is_empty() {
        return Ok(Step::Want(want));
    }
    if !out.left.is_empty() {
        return Ok(Step::Done(out));
    }
    pay_out(ctx, got, &id, &p.encode(), &state, who, craft, now, out)
}

/// A deposit its round closed WITHOUT, taken back by its owner's wallet once its time came (`until`). `None`: nothing to
/// take back (not yet, or the round has it).
pub fn take_back(ctx: &Ctx, got: Got, p: &Params, owner: &Id, now: u64) -> Result<Step<Option<Put>>, String> {
    let s = match read(got, p) {
        Step::Done(s) => s.unwrap_or_default(),
        Step::Want(w) => return Ok(Step::Want(w)),
        Step::Sign(m) => return Ok(Step::Sign(m)),
    };
    let (h, keys) = match held(ctx, got, &p.token.definition, owner)? {
        Step::Done(x) => x,
        Step::Want(w) => return Ok(Step::Want(w)),
        Step::Sign(m) => return Ok(Step::Sign(m)),
    };
    let more = collect(&p.id(), &s.encode(p), &h, &keys, now)?;
    Ok(Step::Done((!more.is_empty()).then(|| put(&h, more))))
}

/// WHEN a deposit's note of each list is written, and for WHICH POINT of its receivers' shares: a pure function of its
/// secret, so every device of the account writes the same note. `(blocks after the ring, point)`, by list: the times anywhere in
/// the first seven eighths of the notes' time; the points a ninth of the whole apart, from one random start, in random order.
pub fn plan(p: &Params, secret: &Id) -> Vec<(u64, u64)> {
    let mut r = blake3::Hasher::new_derive_key("craftworks round note plan").update(secret).finalize_xof();
    let mut next = || {
        let mut b = [0; 8];
        r.fill(&mut b);
        u64::from_le_bytes(b)
    };
    let start = next() >> 32;
    let mut order: Vec<u64> = (0..round::NOTES as u64).collect();
    for i in (1..order.len()).rev() {
        order.swap(i, (next() % (i as u64 + 1)) as usize);
    }
    order.into_iter().map(|x| (next() % (p.noted as u64 * 7 / 8).max(1), (x << 32) | start)).collect()
}
/// WHO a point falls on: `shares` laid end to end over `whole` (what they would be were nothing left over). `None`: on what
/// is nobody's, so Craftworks'.
pub fn pick(point: u64, whole: u128, shares: &[(Id, u128)]) -> Option<Id> {
    let at = (point as u128 * whole) / ((round::NOTES as u128) << 32);
    let mut sum = 0;
    shares.iter().find(|x| {
        sum += x.1;
        at < sum
    }).map(|x| x.0)
}

/// The LEVEL's word: the deposits the account `by` has in the round `p`, each accepted (`units`), and what they are together.
/// (A chain it names is read by whoever wants more than the round's own copy: `due` does.)
pub fn given(s: &K::State, p: &Params, by: &Id) -> u128 {
    s.deposits.iter().filter(|d| d.terms().is_some_and(|x| x.0 == *by)).count() as u128 * p.unit
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tokens::testlot::{self, done, Votes, TOP};
    use craftworks_wallet::queue::Queued;
    use ed25519_dalek::{Signer, SigningKey};
    use std::collections::HashMap;
    use t::Definition;

    const HOUSE: Id = [90; 32];
    const BY: Id = [91; 32];
    const SEED: Id = [21; 32];
    const OF: Id = [33; 32];

    struct World {
        ctx: Ctx,
        got: HashMap<Id, Vec<u8>>,
        rounds: Rounds,
        craft: Id,
        mine: Vec<(Id, Id)>,
        lot: Votes,
    }
    impl World {
        /// `entry` signed at (`chain`, `seq`) by the holders `who`, at height `at`, beside what is there.
        fn vote(&mut self, chain: &Id, seq: u64, entry: &Id, who: std::ops::Range<usize>, at: u64) {
            let p = witness_at(self.ctx.code_hash, self.ctx.beacon, chain, seq);
            let mut all = self.got.get(&p.id()).and_then(|b| Signatures::decode(b)).unwrap_or_default();
            for k in &self.lot.keys[who] {
                let key = k.verifying_key().to_bytes();
                all.items.retain(|x| (x.key, x.entry) != (key, *entry));
                all.items.push(t::witness::Signed { key, entry: *entry, at, sig: k.sign(&t::witness::WitnessSig::message(chain, seq, entry, at)).to_bytes() });
            }
            all.items.sort();
            self.got.insert(p.id(), all.encode());
        }
        /// PUT a chain, every entry of it accepted at `at`.
        fn take(&mut self, put: &Put, at: u64) {
            let (p, s) = (t::ChainParams::decode(&put.params).unwrap(), State::decode(&put.state).unwrap());
            self.got.insert(p.id(), put.state.clone());
            for e in &s.entries {
                if signatures(&self.ctx, &|x| Some(self.got.get(x).cloned().unwrap_or_default()), &p.id(), e.seq).unwrap().items.is_empty() {
                    self.vote(&p.id(), e.seq, &e.hash(), 0..11, at.max(e.stamp));
                }
            }
        }
        fn round(&mut self, put: &Put) -> K::State {
            let p = Params::decode(&put.params).unwrap();
            let clock = clock_of(&|x| self.got.get(x).cloned(), &self.ctx.beacon).unwrap().unwrap();
            let held = self.got.get(&p.id()).and_then(|b| K::State::decode(&p, b)).unwrap_or_default();
            let s = K::merge(&p, &held, &K::State::decode(&p, &put.state).unwrap(), &clock).unwrap();
            self.got.insert(p.id(), s.encode(&p));
            s
        }
        fn me(&self, i: usize) -> Id {
            self.lot.keys[i].verifying_key().to_bytes()
        }
        fn sign(&self, p: &Params, i: usize, now: u64) -> Verdict {
            done(&|g| sign(&self.rounds, &self.ctx, g, p, &self.me(i), now), &self.got).unwrap()
        }
    }

    /// A wallet holding 700 and 300 at two one-time addresses.
    fn world() -> World {
        let ctx = Ctx { code_hash: [9; 32], beacon: [7; 32], idlog: [6; 32] };
        let mut got = HashMap::new();
        let lot = testlot::votes(&ctx, &mut got);
        let maker = SigningKey::from_bytes(&[12; 32]);
        let next = SigningKey::from_bytes(&[151; 32]).verifying_key().to_bytes();
        let ev = craftworks_idlog_contract::Event::signed(0, [0; 32], &[101; 32], craftworks_idlog_contract::commit(&next), [1; 32], [1; 32], vec![]).unwrap();
        let log = craftworks_idlog_contract::Log { events: vec![ev] };
        let a = log.events[0].id();
        let d = Definition { code_hash: ctx.code_hash, decimals: 0, min_send: 1, genesis_owner: a, genesis_amount: 1_000, name: b"W".to_vec(), nonce: [1; 16], beacon: ctx.beacon, margin: 2, idlog: ctx.idlog, mint: None, freeze: None, ids: t::Ids::None, royalty: None, cap: 0, item: [0; 32], version: [0; 32], soulbound: false, transfer_fee: None, sale: None, matched: None };
        let id = t::id(&ctx.code_hash, &d.encode());
        let rounds = Rounds { code: [4; 32], notes: [5; 32], token: id, share: HOUSE, unit: 100, len: 4096, noted: 100, people: 2 };
        let cd = craftworks_wallet::craft::definition(ctx.code_hash, ctx.beacon, ctx.idlog, t::Matched { paid: id, program: rounds.code, share: HOUSE });
        let craft = t::id(&ctx.code_hash, &cd.encode());
        got.insert(id, d.encode());
        got.insert(craft, cd.encode());
        got.insert(crate::tokens::chain(&ctx, &d, &id, &a, [0; 32]).keys_id(), log.encode());
        let pk = maker.verifying_key().to_bytes();
        let mut dev = crate::tokens::device(pk, &[craftworks_identity::credential(&a, &pk, &[7; 32], &[101; 32])], &log, vec![]).unwrap();
        let mut w = World { ctx, got, rounds, craft, mine: vec![], lot };
        for (n, r) in [(700u128, 1u8), (300, 2)] {
            let to = stealth::pay(&stealth::Keys::from_seed(&SEED).public(), &[r; 32]).unwrap();
            let sent = loop {
                let g = |x: &Id| Some(w.got.get(x).cloned().unwrap_or_default());
                match crate::wallet::send(&w.ctx, &g, &id, &a, &to.to, n, TOP - 100, &dev).unwrap() {
                    Step::Sign(m) => dev.sigs.push((m.clone(), maker.sign(&m).to_bytes())),
                    Step::Done(s) => break s,
                    Step::Want(_) => panic!(),
                }
            };
            w.take(&sent.put, TOP);
            let ann = stealth::Announce { token: id, from: a, nonce: sent.nonce, to: to.to, r: to.r };
            let r = done(&|g| crate::wallet::receive_private(&w.ctx, g, &ann, TOP - 90), &w.got).unwrap();
            w.take(&r.put.unwrap(), TOP);
            w.mine.push((to.r, to.to));
        }
        w
    }

    fn world_params() -> Params {
        let w = world();
        w.rounds.at(&w.ctx, 3, 0)
    }
    /// Two payments, for two accounts, in the network's first round: 2 deposits and 1.
    fn paid(w: &mut World) -> Params {
        let p = done(&|g| Ok(w.rounds.open(&w.ctx, g, TOP)), &w.got).unwrap();
        assert_eq!((p.period, p.n), (3, 0));
        let give = |w: &World, by: &Id, units, mine: &[(Id, Id)], of: &Id| done(&|g| super::give(&w.ctx, g, &p, by, units, of, &SEED, mine, &[5; 32], TOP), &w.got);
        assert_eq!(give(w, &BY, 8, &w.mine, &OF), Err(IN_PIECES.into()));
        assert_eq!(give(w, &BY, 11, &w.mine, &OF), Err("not enough: 100 short".into()));
        for (by, units, chain, of) in [(BY, 2, 1, OF), ([92; 32], 1, 0, [34; 32])] {
            let g = give(w, &by, units, &w.mine[chain..chain + 1], &of).unwrap();
            assert_eq!((g.deposits.len(), g.puts.len(), g.rest.len()), (units as usize, 1, 1));
            let show = |w: &World, d: &(Id, [u8; 16])| done(&|x| super::show(&w.ctx, x, &p, &d.0, &d.1), &w.got).unwrap();
            assert_eq!(show(w, &g.deposits[0]), Err("its money is not there".into()));
            let c = t::ChainParams::decode(&g.puts[0].params).unwrap();
            w.got.insert(c.id(), g.puts[0].state.clone());
            assert_eq!(show(w, &g.deposits[0]), Err("not accepted yet".into()));
            w.take(&g.puts[0], TOP + 1);
            for d in &g.deposits {
                let put = show(w, d).unwrap().unwrap();
                w.round(&put);
                assert_eq!(show(w, d), Ok(None), "there already");
            }
        }
        p
    }
    fn sealed(w: &mut World, p: &Params, now: u64) -> Option<K::State> {
        let put = done(&|g| seal(&w.ctx, g, p, now), &w.got).unwrap()?;
        Some(w.round(&put))
    }

    #[test]
    fn a_payment_goes_through_a_round_and_nobody_signs_what_it_did_not_find() {
        let mut w = world();
        let p = paid(&mut w);
        let now = TOP + 30;
        // THE RING: refused of a round that is not this network's; signed by who holds votes, once.
        assert!(matches!(w.sign(&Params { clock: [8; 32], ..p }, 0, now), Verdict::Refused(_)));
        assert_eq!(done(&|g| sign(&w.rounds, &w.ctx, g, &p, &[1; 32], now), &w.got).unwrap(), Verdict::NotSeated);
        let Verdict::Sign { at, entry } = w.sign(&p, 0, now) else { panic!() };
        w.vote(&at.chain, at.seq, &entry, 0..10, now);
        assert_eq!(w.sign(&p, 0, now), Verdict::Later("signed already"));
        assert_eq!(sealed(&mut w, &p, now), None, "one vote short");
        assert_eq!(w.sign(&p, 10, now), Verdict::Sign { at, entry });
        w.vote(&at.chain, at.seq, &entry, 10..11, now);
        let s = sealed(&mut w, &p, now).unwrap();
        assert_eq!((s.deposits.len(), given(&s, &p, &BY)), (3, 200));
        assert_eq!(done(&|g| Ok(w.rounds.open(&w.ctx, g, TOP)), &w.got).unwrap().n, 1, "the next payment goes to the next round");

        // NOTES: 9 of the first deposit, 9 of the second, 4 of the third.
        let (ann, bob) = ([71; 32], [72; 32]);
        for (secret, lists, to) in [(secret(&OF, 0), 9, ann), (secret(&OF, 1), 9, bob), (secret(&[34; 32], 0), 4, ann)] {
            for l in 0..lists {
                let write = |w: &World| done(&|g| note(g, &p, &secret, l, &to, &[l; 32]), &w.got).unwrap();
                let put = write(&w).unwrap();
                let (lp, n) = (N::Params::decode(&put.params).unwrap(), N::State::decode(&put.state).unwrap());
                let id = t::id(&p.notes, &put.params);
                let mut held = w.got.get(&id).and_then(|b| N::State::decode(b)).unwrap_or(N::State { ring: n.ring.clone(), notes: vec![] });
                let ring = N::Ring::new(&lp, &n.ring).unwrap();
                held.merge(&lp, &ring, &n.notes).unwrap();
                w.got.insert(id, held.encode());
                assert_eq!(write(&w), None, "written already");
            }
        }

        // ITS VERDICT: not before the notes' time; then what each holder adds up itself.
        assert_eq!(w.sign(&p, 0, now + 99), Verdict::Later("its notes are still being written"));
        let end = now + 100;
        let Verdict::Sign { at, entry } = w.sign(&p, 0, end) else { panic!() };
        // Six sign another (a copy behind): nothing can reach enough there, and all go to the next try.
        w.vote(&at.chain, 0, &entry, 0..5, end);
        w.vote(&at.chain, 0, &[1; 32], 5..11, end);
        assert_eq!(w.sign(&p, 11, end), Verdict::Sign { at, entry }, "still open: 6 and the 5 left could be enough");
        w.vote(&at.chain, 0, &entry, 11..12, end);
        let Verdict::Sign { at: next, entry: same } = w.sign(&p, 0, end) else { panic!() };
        assert_eq!((next.seq, same), (1, entry));
        w.vote(&next.chain, 1, &entry, 0..11, end);
        let s = sealed(&mut w, &p, end).unwrap();
        assert_eq!(s.tally.as_ref().unwrap().0, vec![(ann, 13), (bob, 9)]);

        // SETTLED by anyone. Its release is signed only under the verdict THE VOTES' own container holds.
        let settle = |w: &World, at: u64| done(&|g| super::settle(&w.ctx, g, &p, &[ann, bob, HOUSE], Some(&w.craft), at), &w.got).unwrap();
        let r = settle(&w, end);
        assert_eq!(r.puts.len(), 2);
        for x in &r.puts {
            w.got.insert(t::ChainParams::decode(&x.params).unwrap().id(), x.state.clone());
        }
        let c = t::ChainParams::decode(&r.puts[0].params).unwrap();
        let st = State::decode(&r.puts[0].state).unwrap();
        let e = st.entries.iter().find(|e| matches!(e.body, Body::Unescrow { .. })).unwrap();
        let q = Queued { token: p.token, owner: c.owner, seq: e.seq };
        let ask = |w: &World, got: &HashMap<Id, Vec<u8>>| done(&|g| crate::witness::entry(&w.ctx, g, &q, &w.me(3), end + 1), got).unwrap();
        assert!(matches!(ask(&w, &w.got), Verdict::Sign { .. }), "{:?}", ask(&w, &w.got));
        let mut without = w.got.clone();
        without.remove(&next.id());
        assert_eq!(ask(&w, &without), Verdict::Refused("a round's release under a verdict the votes did not sign".into()));
        for x in &r.puts {
            w.take(x, end + 1);
        }
        let r = settle(&w, end + 40);
        assert_eq!(r.puts.len(), 6);
        for x in &r.puts {
            w.take(x, end + 41);
        }
        assert_eq!(settle(&w, end + 80), Settled::default());
        for (o, n) in [(ann, 130), (bob, 90), (HOUSE, 80)] {
            for tok in [w.rounds.token, w.craft] {
                let (h, _) = done(&|g| held(&w.ctx, g, &tok, &o), &w.got).unwrap();
                let k = t::walk(&h.params, &h.definition, &h.state, &|_, _| None, &|_| None, None, 0, usize::MAX, &t::Extra::NONE).unwrap();
                assert_eq!(h.state.balance() + k.staked, n);
            }
        }
    }

    #[test]
    fn money_in_pieces_is_brought_to_one_address_and_then_given() {
        let mut w = world();
        let p = w.rounds.at(&w.ctx, 3, 0);
        let give = |w: &World, mine: &[(Id, Id)]| done(&|g| super::give(&w.ctx, g, &p, &BY, 8, &OF, &SEED, mine, &[5; 32], TOP), &w.got);
        assert_eq!(give(&w, &w.mine), Err(IN_PIECES.into()));
        let own = stealth::Keys::from_seed(&SEED).public();
        let s = done(&|g| crate::wallet::send_private(&w.ctx, g, &w.rounds.token, &SEED, &w.mine, &own, 800, true, &[6; 32], TOP), &w.got).unwrap();
        assert!(s.announces.len() == 2 && s.announces[0].to == s.announces[1].to);
        for x in &s.puts {
            w.take(x, TOP + 1);
        }
        for a in &s.announces {
            let r = done(&|g| crate::wallet::receive_private(&w.ctx, g, a, TOP + 10), &w.got).unwrap();
            w.take(&r.put.unwrap(), TOP + 10);
        }
        assert_eq!(give(&w, &[(s.announces[0].r, s.announces[0].to)]).unwrap().deposits.len(), 8);
    }

    #[test]
    fn notes_go_to_each_by_its_share_at_times_of_their_own() {
        let p = Params { noted: 800, ..world_params() };
        let (shares, mut got) = ([([1; 32], 45), ([2; 32], 30), ([3; 32], 5)], HashMap::new());
        for i in 0..2_000u32 {
            let l = plan(&p, &secret(&OF, i));
            assert!(l.len() == 9 && l.iter().all(|x| x.0 < 700));
            for x in &l {
                *got.entry(pick(x.1, 90, &shares)).or_insert(0) += 1;
            }
        }
        // (Of 18,000 notes: 9,000, 6,000 and 1,000; 2,000 nobody's.)
        for (who, n) in [(Some([1; 32]), 9_000), (Some([2; 32]), 6_000), (Some([3; 32]), 1_000), (None, 2_000)] {
            assert!((got[&who] as i32 - n).abs() < 150, "{who:?}: {} of {n}", got[&who]);
        }
        assert_eq!(plan(&p, &OF), plan(&p, &OF));
    }

    #[test]
    fn what_a_round_closed_without_comes_back_in_time() {
        let mut w = world();
        let p = paid(&mut w);
        let s = K::State::decode(&p, &w.got[&p.id()]).unwrap();
        let o = s.deposits[0].owner;
        let back = |w: &World, at| done(&|g| take_back(&w.ctx, g, &p, &o, at), &w.got).unwrap();
        let late = TOP + p.hold() + 1;
        assert_eq!(back(&w, late), None, "the round has it");
        w.got.insert(p.id(), K::State::default().encode(&p));
        assert_eq!(back(&w, late - 2), None, "too early");
        let st = State::decode(&back(&w, late).unwrap().state).unwrap();
        assert!(matches!(st.entries.last().unwrap().body, Body::Reclaim { .. }));
    }

    #[test]
    fn a_deposit_that_does_not_stand_is_left_out_of_the_ring() {
        let mut w = world();
        let p = paid(&mut w);
        let clean = w.sign(&p, 0, TOP + 30);
        // The other account's money is no more there as its chain is read: too few people are left, the round stays open;
        // once its period is over, it closes over the rest.
        let s = K::State::decode(&p, &w.got[&p.id()]).unwrap();
        let other = s.deposits.iter().find(|d| d.terms().unwrap().0 != BY).unwrap();
        w.got.remove(&p.chain(&other.owner).id());
        assert_eq!(w.sign(&p, 0, TOP + 30), Verdict::Later("a round still open"));
        let Verdict::Sign { entry, .. } = w.sign(&p, 0, p.window().1) else { panic!() };
        let rest: Vec<K::Deposit> = s.deposits.iter().filter(|d| d.owner != other.owner).cloned().collect();
        assert_eq!(entry, K::ring_entry(&rest));
        assert!(matches!(clean, Verdict::Sign { entry: e, .. } if e != entry));
    }
}
