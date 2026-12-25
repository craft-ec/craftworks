//! THE OUTPUTS LOG (TOKEN §5a): the clock's state keeps only its newest steps, but what was drawn long ago must still be
//! checkable (what a peer had to show it kept, a week back). So each step is recorded here with its signatures, one
//! contract per [`SPAN`] of heights (params [`Params`]). It is checked against the clock's tables, which are kept for good:
//! anyone fills it, at any time, and no first copy can say what was not signed.

use crate::{many, State, Step, Why, NEED, R};

pub const LOG: u8 = 0x4c;
/// Heights per log. (Every beat divides it, so the step that covers a height is in that height's log.)
pub const SPAN: u64 = 1024;

/// A log's PARAMS: the clock (its contract id) and the span: heights `index·SPAN + 1 ..= (index + 1)·SPAN`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Params {
    pub clock: [u8; 32],
    pub index: u64,
}

impl Params {
    pub fn encode(&self) -> Vec<u8> {
        [&[LOG][..], &self.clock, &self.index.to_le_bytes()].concat()
    }
    pub fn decode(b: &[u8]) -> Option<Params> {
        let mut r = R(b.strip_prefix(&[LOG])?);
        let p = Params { clock: r.arr()?, index: r.u64()? };
        r.0.is_empty().then_some(p)
    }
    /// The log a height is in.
    pub fn of(clock: [u8; 32], height: u64) -> Params {
        Params { clock, index: height.saturating_sub(1) / SPAN }
    }
}

/// A log: the clock's beat, and steps by height, each at most once.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Log {
    pub beat: u32,
    pub steps: Vec<Step>,
}

impl Log {
    pub fn encode(&self) -> Vec<u8> {
        let mut v = b"CWOL".to_vec();
        v.extend_from_slice(&self.beat.to_le_bytes());
        many(&mut v, &self.steps, Step::put);
        v
    }
    /// (Nothing: a log before its first step.)
    pub fn decode(b: &[u8]) -> Option<Log> {
        if b.is_empty() {
            return Some(Log::default());
        }
        let mut r = R(b.strip_prefix(b"CWOL")?);
        let l = Log { beat: r.u32()?, steps: r.many(SPAN as usize, Step::read)? };
        (r.0.is_empty() && l.steps.windows(2).all(|w| w[0].h < w[1].h)).then_some(l)
    }
    /// The output at `h`, as [`State::out`].
    pub fn out(&self, h: u64) -> Option<[u8; 32]> {
        crate::out_of(&self.steps, self.beat, h)
    }
}

/// Is `x` a step of the clock `c` in the span — on its beat, under a table it holds, signed enough? (Whose reveal it is
/// those who signed it checked.)
fn stands(p: &Params, c: &State, x: &Step) -> bool {
    let t = if x.n == 0 { c.first.as_ref() } else { c.tables.get(x.n as usize - 1).map(|t| &t.table) };
    x.h > 0 && x.h.is_multiple_of((c.beat as u64).max(1)) && Params::of(p.clock, x.h) == *p && t.is_some_and(|t| x.h >= t.from && t.votes(&x.message(), &x.sigs) >= NEED)
}

pub fn check(p: &Params, l: &Log, c: &State) -> Result<(), Why> {
    if *l == Log::default() {
        return Ok(());
    }
    if l.beat != c.beat || !l.steps.iter().all(|x| stands(p, c, x)) {
        return Err("a step that is not the clock's");
    }
    Ok(())
}

/// What the clock holds in the span: what anyone records.
pub fn record(p: &Params, c: &State) -> Log {
    Log { beat: c.beat, steps: c.steps.iter().filter(|x| stands(p, c, x)).cloned().collect() }
}

/// `held` (checked) with the steps of `given` it lacks, those that stand. (Two at one height take votes acting falsely:
/// the lower output, so that every copy ends with the same.)
pub fn merge(p: &Params, held: &Log, given: &Log, c: &State) -> Log {
    let mut out = Log { beat: c.beat, steps: held.steps.clone() };
    for x in &given.steps {
        match out.steps.binary_search_by_key(&x.h, |y| y.h) {
            Ok(i) if x.out() < out.steps[i].out() && stands(p, c, x) => out.steps[i] = x.clone(),
            Err(i) if stands(p, c, x) => out.steps.insert(i, x.clone()),
            _ => {}
        }
    }
    out
}
/// Does `given` say anything `held` does not?
pub fn news(held: &Log, given: &Log) -> bool {
    given.steps.iter().any(|x| held.steps.binary_search_by_key(&x.h, |y| y.h).map_or(true, |i| x.out() < held.steps[i].out()))
}
