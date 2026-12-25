//! THE PAGE'S WITNESS (TOKEN §5b, §7a): a node that holds votes of the clock's table checks each queued entry by THE WITNESS
//! RULE (`wallet::may_witness`) over what it read, and — if it holds — names the hash its member key signs through the
//! identity delegate (`WitnessSign`: the delegate records the place first and never signs another entry there). Pure over
//! `got`: a step answers what to READ first, then its verdict.

use crate::tokens::{clock_of, there, Ctx, Got, Step};
use craftworks_clock_contract as C;
use craftworks_token_contract as t;
use craftworks_wallet::queue::Queued;
use std::cell::RefCell;
use t::{supply, wallet, ChainParams, Definition, State};

/// The CLOCK's output at height `h` (clock `clock`, its outputs logs under `clock_code`): from its state while it holds
/// that step, else its log. `Err(id)`: read that first; `Ok(Err(why))`: not there yet, or no step was signed for it.
pub fn clock_out(clock_code: &[u8; 32], got: Got, clock: &[u8; 32], h: u64) -> Result<Result<[u8; 32], &'static str>, [u8; 32]> {
    let c = clock_of(got, clock)?.unwrap_or_default();
    if let Some(o) = c.out(h) {
        return Ok(Ok(o));
    }
    if c.height() < h {
        return Ok(Err("the clock is not there yet"));
    }
    let log = t::id(clock_code, &C::log::Params::of(*clock, h).encode());
    Ok(there(got, &log)?.and_then(|b| C::log::Log::decode(&b)).and_then(|l| l.out(h)).ok_or("no step was signed for it"))
}

/// A LOT: the output of the first step signed at or after height `h` — nobody knew it before, and a height the clock passed
/// over does not leave it undrawn. As [`clock_out`].
pub fn lot_out(clock_code: &[u8; 32], got: Got, clock: &[u8; 32], h: u64) -> Result<Result<[u8; 32], &'static str>, [u8; 32]> {
    let c = clock_of(got, clock)?.unwrap_or_default();
    let first = |steps: &[C::Step]| steps.iter().find(|s| s.h >= h).map(|s| s.out());
    if c.height() < h {
        return Ok(Err("the clock is not there yet"));
    }
    if c.steps.first().is_some_and(|s| s.h <= h) {
        return Ok(first(&c.steps).ok_or("no step"));
    }
    for index in C::log::Params::of(*clock, h).index..=C::log::Params::of(*clock, c.height()).index {
        let log = t::id(clock_code, &C::log::Params { clock: *clock, index }.encode());
        if let Some(o) = there(got, &log)?.and_then(|b| C::log::Log::decode(&b)).and_then(|l| first(&l.steps)) {
            return Ok(Ok(o));
        }
    }
    Ok(first(&c.steps).ok_or("no step"))
}

/// What this node does about one queued entry.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Verdict {
    /// It holds no votes now: nothing to do.
    NotSeated,
    /// NOT YET decidable (audit 10-11: these were `NotSeated`, and a delegate settled them for good): its token or chain
    /// not readable here, the entry not in the chain as read — asked again later.
    Later(&'static str),
    /// Seated, and the rule refuses it (why): not signed.
    Refused(String),
    /// Seated, and the rule takes it: sign this entry hash at (chain, seq) — `at`, the place's signatures container (where
    /// the signature goes; `at.chain`, `at.seq` its place).
    Sign { at: t::witness::Params, entry: [u8; 32] },
}

/// Does witness key `me` hold VOTES of the clock `clock` at height `now`? (`None`: no clock there.)
pub fn seated(got: Got, clock: &[u8; 32], now: u64, me: &[u8; 32]) -> Result<Option<bool>, [u8; 32]> {
    Ok(clock_of(got, clock)?.and_then(|c| c.table_at(now).map(|t| t.seats.iter().any(|s| s.by == *me))))
}

/// The VERDICT on queued entry `q` for the witness key `me` (this node's member key), at clock height `now`.
pub fn entry(ctx: &Ctx, got: Got, q: &Queued, me: &[u8; 32], now: u64) -> Result<Step<Verdict>, String> {
    let want: RefCell<Vec<[u8; 32]>> = RefCell::new(Vec::new());
    let read = |id: [u8; 32]| -> Option<Vec<u8>> {
        there(got, &id).unwrap_or_else(|w| {
            want.borrow_mut().push(w);
            None
        })
    };
    let wanted = || {
        let mut w = want.borrow().clone();
        w.sort();
        w.dedup();
        Step::Want(w)
    };
    let unread = "its token or chain is not readable here";
    let definition = |tid: &[u8; 32]| read(*tid).and_then(|b| Definition::decode(&b));
    let Some(d) = definition(&q.token.definition) else {
        return Ok(if want.borrow().is_empty() { Step::Done(Verdict::Later(unread)) } else { wanted() });
    };
    match seated(got, &d.beacon, now, me) {
        Err(w) => return Ok(Step::Want(vec![w])),
        Ok(None) => return Ok(Step::Done(Verdict::Later("its clock is not there"))),
        Ok(Some(false)) => return Ok(Step::Done(Verdict::NotSeated)),
        Ok(Some(true)) => {}
    }
    let clock = clock_of(got, &d.beacon).ok().flatten().unwrap_or_default();
    let params = |tok: &t::Tok, owner: &[u8; 32], d: &Definition| ChainParams { code_hash: ctx.code_hash, definition: tok.definition, owner: *owner, beacon: d.beacon, idlog: d.idlog, item: tok.item };
    let p = params(&q.token, &q.owner, &d);
    let Some(s) = read(p.id()).and_then(|b| State::decode(&b)) else {
        return Ok(if want.borrow().is_empty() { Step::Done(Verdict::Later(unread)) } else { wanted() });
    };
    if !s.entries.iter().any(|e| e.seq == q.seq) {
        return Ok(Step::Done(Verdict::Later("the entry is not in its chain as read")));
    }
    // THE RULE, over what is read here (each read missing is asked for, then the rule run again).
    let sigs = |c: &[u8; 32], sq: u64| crate::tokens::witness_sigs(&read, &crate::tokens::witness_at(ctx.code_hash, d.beacon, c, sq));
    let program = |id: &[u8; 32]| read(*id);
    let freeze = |tid: &[u8; 32]| {
        let td = definition(tid)?;
        read(t::freeze::Params { code_hash: ctx.code_hash, definition: *tid, beacon: td.beacon }.id()).and_then(|b| t::freeze::List::decode(&b))
    };
    let keys = |o: &[u8; 32]| read(t::id(&d.idlog, o)).and_then(|b| craftworks_idlog_contract::read(o, &b));
    let src = wallet::Source { votes: &|h| clock.table_at(h).cloned(), sigs: &sigs, program: &program, freeze: &freeze, keys: &keys, history: &|_, _| None };
    let cited = |tok: &t::Tok, o: &[u8; 32]| {
        let td = definition(&tok.definition)?;
        read(params(tok, o, &td).id()).and_then(|b| State::decode(&b))
    };
    let shard = |k: u64| read(supply::Params { code_hash: ctx.code_hash, definition: q.token.definition, beacon: d.beacon, epoch: k }.id()).and_then(|b| supply::Shard::decode(&b));
    let owner_keys = keys(&q.owner);
    let holds = |st: &State| t::check(&p, &d, st, &cited, &shard, owner_keys.as_ref(), &t::Extra { ops: None, program: Some(&program) });
    let r = wallet::may_witness(&src, &p, &d, &s, q.seq, now, &holds, &cited);
    if !want.borrow().is_empty() {
        return Ok(wanted());
    }
    Ok(Step::Done(match r {
        Ok(entry) => Verdict::Sign { at: crate::tokens::witness_at(ctx.code_hash, d.beacon, &p.id(), q.seq), entry },
        Err(why) => Verdict::Refused(why.to_string()),
    }))
}

/// The SIGNATURES CONTAINER of epoch `epoch`'s statement (its witness place, seq 0): where every holder's signature on a root
/// goes — made (empty) by whoever posts a root, so a holder with no page open (the identity delegate: it cannot create a
/// contract) only adds to it.
pub fn statement_at(ctx: &Ctx, epoch: u64) -> t::witness::Params {
    crate::tokens::witness_at(ctx.code_hash, ctx.beacon, &craftworks_reputation::statement::witness_place(epoch), 0)
}

/// An EPOCH STATEMENT's verdict for witness key `me` at clock height `now`: the root this node computed for `epoch`
/// (`root`: its own build, never a posted one it did not compute) signed at the statement's place while `me` holds votes.
pub fn statement(ctx: &Ctx, got: Got, epoch: u64, root: &[u8; 32], me: &[u8; 32], now: u64) -> Step<Verdict> {
    match seated(got, &ctx.beacon, now, me) {
        Err(w) => Step::Want(vec![w]),
        Ok(None) => Step::Done(Verdict::Later("the clock is not there")),
        Ok(Some(false)) => Step::Done(Verdict::NotSeated),
        Ok(Some(true)) => Step::Done(Verdict::Sign { at: statement_at(ctx, epoch), entry: *root }),
    }
}

/// Which of `roots` (posted for `epoch`) is ACCEPTED (`tokens::statement_accepted`), the lowest first. `Want`: read these.
pub fn accepted_statement(ctx: &Ctx, got: Got, epoch: u64, roots: &[[u8; 32]]) -> Result<Step<Option<[u8; 32]>>, String> {
    let mut roots = roots.to_vec();
    roots.sort();
    for r in roots {
        match crate::tokens::statement_accepted(got, ctx.code_hash, ctx.beacon, epoch, &r)? {
            Step::Done(Ok(_)) => return Ok(Step::Done(Some(r))),
            Step::Done(Err(_)) => {}
            Step::Want(w) => return Ok(Step::Want(w)),
            Step::Sign(m) => return Ok(Step::Sign(m)),
        }
    }
    Ok(Step::Done(None))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tokens::testlot;
    use std::collections::HashMap;

    /// Who holds votes signs what the rule takes; nobody else signs anything; a height passed over still draws a lot.
    #[test]
    fn a_holder_of_votes_signs_what_the_rule_takes_and_nobody_else_does() {
        let ctx = Ctx { code_hash: [9; 32], beacon: [7; 32], idlog: [6; 32] };
        let mut got = HashMap::new();
        let v = testlot::votes(&ctx, &mut got);
        let (q, p, s) = testlot::genesis(&ctx, &mut got, 12);
        let me = v.keys[3].verifying_key().to_bytes();
        let ask = |got: &HashMap<_, _>, q: &Queued, me: &[u8; 32], now| testlot::done(&|g| entry(&ctx, g, q, me, now), got).unwrap();
        let at = crate::tokens::witness_at(ctx.code_hash, ctx.beacon, &p.id(), q.seq);
        assert_eq!(ask(&got, &q, &me, 20), Verdict::Sign { at, entry: s.entries[0].hash() });
        assert_eq!(ask(&got, &q, &[1; 32], 20), Verdict::NotSeated);
        assert!(matches!(ask(&got, &q, &me, 11), Verdict::Refused(_)), "stamped ahead of the clock");
        // The next entry only once this one is accepted.
        let second = Queued { seq: s.entries[1].seq, ..q };
        assert_eq!(ask(&got, &second, &me, 20), Verdict::Refused("an entry its committee has not witnessed".into()));
        testlot::witness(&v, &mut got, &p, &s, q.seq, testlot::ENOUGH);
        assert!(matches!(ask(&got, &second, &me, 20), Verdict::Sign { .. }));
        assert_eq!(ask(&got, &Queued { seq: 9, ..q }, &me, 20), Verdict::Later("the entry is not in its chain as read"));
        got.remove(&ctx.beacon);
        assert_eq!(ask(&got, &q, &me, 20), Verdict::Later("its clock is not there"));
    }

    #[test]
    fn an_output_is_the_clocks_or_its_logs_and_a_lot_the_first_step_from_its_height() {
        let (code, clock) = ([3u8; 32], [7u8; 32]);
        let v = testlot::Votes { keys: vec![] };
        let all = testlot::state(&v, false, [100, 200, 1500, 5000, 5001].into_iter());
        let mut got: HashMap<[u8; 32], Vec<u8>> = HashMap::new();
        got.insert(clock, C::wire::encode(&C::State { steps: all.steps[3..].to_vec(), ..all.clone() }));
        for index in 0..5 {
            let lp = C::log::Params { clock, index };
            let steps: Vec<_> = all.steps.iter().filter(|s| C::log::Params::of(clock, s.h) == lp).cloned().collect();
            got.insert(t::id(&code, &lp.encode()), if steps.is_empty() { vec![] } else { C::log::Log { beat: 1, steps }.encode() });
        }
        let g = |x: &[u8; 32]| got.get(x).cloned();
        let at = |h| clock_out(&code, &g, &clock, h).unwrap();
        assert_eq!((at(5000), at(100)), (Ok(all.out(5000).unwrap()), Ok(all.out(100).unwrap())));
        assert_eq!((at(101), at(5002)), (Err("no step was signed for it"), Err("the clock is not there yet")));
        let lot = |h| lot_out(&code, &g, &clock, h).unwrap();
        let of = |i: usize| Ok(all.steps[i].out());
        assert_eq!([lot(1), lot(101), lot(201), lot(1501), lot(5001)], [of(0), of(1), of(2), of(3), of(4)]);
        assert_eq!(lot(5002), Err("the clock is not there yet"));
        got.remove(&t::id(&code, &C::log::Params { clock, index: 1 }.encode()));
        assert!(lot_out(&code, &|x| got.get(x).cloned(), &clock, 201).is_err(), "a log not read is asked for");
    }
}
