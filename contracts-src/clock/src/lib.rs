//! THE CLOCK (docs/TOKEN.md §5b): who holds the network's 16 VOTES, and the time they sign. No computing work (owner
//! 12-25: "not sustainable … someone with faster machine can abuse") and no single key: the SEED starts with every vote
//! and gives them away for good.
//!
//! - **A TABLE** lists the votes: each SEAT a group, its holder's key, 1 or 2 votes. [`NEED`] of [`VOTES`] act. The next
//!   table is signed by the one before it, so any copy is checked from the first table on, trusting nobody.
//! - **THE HAND-OVER** is this contract's rule, not a decision: `given` counts the groups that took [`PER_GROUP`] votes
//!   from the seed. It never falls, rises by one a table at most, and the seed never holds more than what is left: from 3
//!   it cannot act alone, from 6 it cannot stop the others, from 8 it holds nothing. No signature brings a vote back.
//! - **A STEP** says "it is height `h`": a proposer's REVEAL (the next link of a hash chain fixed in the table) and the
//!   signatures. A holder signs none ahead of its own clock, and one a height; steps do not build on each other, so an
//!   unfinished one is skipped and nothing can fork. Heights are wall time (`Params::height_at`): after a pause the
//!   clock goes on at the right time.
//! - **THE ABSENT**: a holder that stopped signing is left out of the next table. If too few are left to sign one, no
//!   step for [`RECOVER_AFTER_MS`] lets [`RECOVER`] votes do it. Nobody is left out so who says "I am here" ([`Here`]).
//! - **THE SEED STEPS IN** (owner 12-25: "build safety where Wren can step in if certain treshold are not met"): no step
//!   for [`STEP_IN_AFTER_MS`], so even that failed — its RESERVE key and at least [`WITH_GROUPS`] groups still there sign
//!   a table that lends it up to [`LOAN`] votes: never enough alone. The loan ends by itself: nothing is lent once
//!   [`BACK`] votes are other groups' again, it never grows, each returning holder must be seated, and a table with a
//!   loan signs for two terms at most. Consumers issue nothing under one ([`Table::loan`]).
//! - **SILENCE IS CHECKED, not claimed**: such a table names the last step (`since`) and starts that long after it. One
//!   step in between, signed as usual, voids it, whenever it is seen: while [`NEED`] votes live, no key, stolen or not,
//!   steps in.
//!
//! - **WHERE TRUST STARTS IS KEPT HERE** ([`Table::trust`]): a table names the newest reputation statement its signers saw
//!   accepted. However long nobody makes statements, the next one goes on from there, never from the seed again: the
//!   named one only gets newer, and stays as it is while votes are lent.
//!
//! What it trusts: that fewer than [`NEED`] votes lie together. A key is used for one table and deleted by its holder
//! after it, so keys stolen later cannot write another past.

use ed25519_dalek::{Signature, VerifyingKey};

pub const CLOCK: u8 = 0x43;
/// The votes of a table, those that act, and those that may pass the absent ones' on.
pub const VOTES: u32 = 16;
pub const NEED: u32 = 11;
pub const RECOVER: u32 = 9;
/// The silence after which [`RECOVER`] votes pass the absent ones' on.
pub const RECOVER_AFTER_MS: u64 = 14 * 86_400_000;
/// The silence after which the seed may step in, the most votes lent to it, and the groups that must sign with it.
pub const STEP_IN_AFTER_MS: u64 = 30 * 86_400_000;
pub const LOAN: u32 = 10;
pub const WITH_GROUPS: usize = 2;
/// The other groups' votes from which nothing is lent.
pub const BACK: u32 = 12;
/// The most votes of one group (never the seed's rule: its own is what is left).
pub const PER_GROUP: u32 = 2;
/// The groups after which the seed has nothing left.
pub const GROUPS: u8 = 8;
/// Beats after a table's start in which the table before it may still sign (its last steps on their way).
pub const GRACE: u64 = 32;
/// Links of a holder's reveal chain (past them the last one repeats: the clock never stops for it).
pub const LINKS: u64 = 4096;
/// Tables a copy may hold.
pub const TABLES_MAX: usize = 16_384;

pub type Key = [u8; 32];
pub type Why = &'static str;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Params {
    /// Height 0, in ms of Unix time, and the length of one height.
    pub start_ms: u64,
    pub slot_ms: u32,
    /// Heights between two steps.
    pub beat: u32,
    /// The least heights between two tables.
    pub term: u32,
    /// Steps kept.
    pub keep: u32,
    /// The SEED: its group (an account), its first key and its reveal chain's tip.
    pub seed: Seat,
    /// The seed's first RESERVE key: what it steps in with.
    pub reserve: Key,
}

impl Params {
    pub fn encode(&self) -> Vec<u8> {
        let mut v = vec![CLOCK];
        v.extend_from_slice(&self.start_ms.to_le_bytes());
        for x in [self.slot_ms, self.beat, self.term, self.keep] {
            v.extend_from_slice(&x.to_le_bytes());
        }
        self.seed.put(&mut v);
        v.extend_from_slice(&self.reserve);
        v
    }
    pub fn decode(b: &[u8]) -> Option<Self> {
        let mut r = R(b.strip_prefix(&[CLOCK])?);
        let p = Self { start_ms: r.u64()?, slot_ms: r.u32()?, beat: r.u32()?, term: r.u32()?, keep: r.u32()?, seed: Seat::read(&mut r)?, reserve: r.arr()? };
        let sane = p.slot_ms > 0 && p.beat > 0 && p.term >= p.beat && p.term % p.beat == 0 && log::SPAN % p.beat as u64 == 0 && (1..=1024).contains(&p.keep) && p.seed.votes as u32 == VOTES;
        (r.0.is_empty() && sane).then_some(p)
    }
    /// The height at `ms` of Unix time.
    pub fn height_at(&self, ms: u64) -> u64 {
        ms.saturating_sub(self.start_ms) / self.slot_ms as u64
    }
    fn on_beat(&self, h: u64) -> bool {
        h % self.beat as u64 == 0
    }
    /// The first table: every vote the seed's.
    pub fn first(&self) -> Table {
        Table { n: 0, from: 0, prev: hash("clock seed", &[&self.encode()]), given: 0, loan: 0, reserve: self.reserve, trust: (0, [0; 32]), seats: vec![self.seed] }
    }
}

fn hash(what: &str, parts: &[&[u8]]) -> [u8; 32] {
    let mut h = blake3::Hasher::new();
    h.update(b"craftworks 2026-12-25 ");
    h.update(what.as_bytes());
    for p in parts {
        h.update(&(p.len() as u64).to_le_bytes());
        h.update(p);
    }
    *h.finalize().as_bytes()
}

/// A SEAT: `votes` of `group`. The clock and its tables are signed for with `key`, made for this table alone and deleted
/// after it; what the votes say of anything else (a payment, a statement) with `by`, its holder's own witness key — the
/// one its stake burns for. `tip`: the end of its reveal chain.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Seat {
    pub group: Key,
    pub key: Key,
    pub by: Key,
    pub votes: u8,
    pub tip: [u8; 32],
}

impl Seat {
    fn put(&self, v: &mut Vec<u8>) {
        v.extend_from_slice(&self.group);
        v.extend_from_slice(&self.key);
        v.extend_from_slice(&self.by);
        v.push(self.votes);
        v.extend_from_slice(&self.tip);
    }
    fn read(r: &mut R) -> Option<Self> {
        Some(Self { group: r.arr()?, key: r.arr()?, by: r.arr()?, votes: r.arr::<1>()?[0], tip: r.arr()? })
    }
}

/// The reveal chain of `secret`: link `i` (link [`LINKS`] is the secret's own; link 0 the tip).
pub fn link(secret: &[u8; 32], i: u64) -> [u8; 32] {
    onward(hash("clock reveal", &[secret]), LINKS - i.min(LINKS))
}
fn onward(mut x: [u8; 32], n: u64) -> [u8; 32] {
    for _ in 0..n {
        x = *blake3::hash(&x).as_bytes();
    }
    x
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Table {
    pub n: u64,
    /// The height it holds from.
    pub from: u64,
    /// The table before it.
    pub prev: [u8; 32],
    /// Groups the seed gave votes to, ever.
    pub given: u8,
    /// While votes are LENT to the seed: 1 + the table it stepped in after (whose holders may return). 0: none.
    pub loan: u64,
    /// The seed's reserve key (its holders follow the account's key log: a lost one is replaced by a usual table).
    pub reserve: Key,
    /// The reputation STATEMENT it goes by: its epoch and root (none yet: zeros).
    pub trust: Trust,
    /// By key, each once.
    pub seats: Vec<Seat>,
}

/// A statement's epoch and root.
pub type Trust = (u64, [u8; 32]);

impl Table {
    fn put(&self, v: &mut Vec<u8>) {
        v.extend_from_slice(&self.n.to_le_bytes());
        v.extend_from_slice(&self.from.to_le_bytes());
        v.extend_from_slice(&self.prev);
        v.push(self.given);
        v.extend_from_slice(&self.loan.to_le_bytes());
        v.extend_from_slice(&self.reserve);
        v.extend_from_slice(&self.trust.0.to_le_bytes());
        v.extend_from_slice(&self.trust.1);
        v.push(self.seats.len() as u8);
        for s in &self.seats {
            s.put(v);
        }
    }
    fn read(r: &mut R) -> Option<Self> {
        let (n, from, prev, given, loan, reserve, trust) = (r.u64()?, r.u64()?, r.arr()?, r.arr::<1>()?[0], r.u64()?, r.arr()?, (r.u64()?, r.arr()?));
        let k = r.arr::<1>()?[0];
        if k as u32 > VOTES {
            return None;
        }
        Some(Self { n, from, prev, given, loan, reserve, trust, seats: (0..k).map(|_| Seat::read(r)).collect::<Option<_>>()? })
    }
    pub fn hash(&self) -> [u8; 32] {
        let mut v = Vec::new();
        self.put(&mut v);
        hash("clock table", &[&v])
    }
    pub fn seat(&self, key: &Key) -> Option<&Seat> {
        self.seats.iter().find(|s| s.key == *key)
    }
    /// The votes behind `sigs` over `msg`: each key once, only keys seated here, only signatures that hold.
    pub fn votes(&self, msg: &[u8], sigs: &[Sig]) -> u32 {
        self.seats.iter().filter(|s| sigs.iter().any(|x| x.key == s.key && x.holds(msg))).map(|s| s.votes as u32).sum()
    }
    /// What a holder signs to be seated after this table: "I am here".
    pub fn here(&self) -> Vec<u8> {
        hash("clock here", &[&self.hash()]).to_vec()
    }
    /// The votes of `group`.
    pub fn of(&self, group: &Key) -> u32 {
        self.seats.iter().filter(|s| s.group == *group).map(|s| s.votes as u32).sum()
    }
    /// May this table follow `before`, made as `how`? (Its signatures: [`table_holds`].)
    pub fn follows(&self, p: &Params, before: &Table, how: How) -> Result<(), Why> {
        if self.n != before.n + 1 || self.prev != before.hash() {
            return Err("a table that does not follow the one before it");
        }
        if !p.on_beat(self.from) || before.from.checked_add(p.term as u64).is_none_or(|t| self.from < t) {
            return Err("a table too soon after the one before it");
        }
        if let Some((since, ms)) = how.silence() {
            if since.checked_add(ms.div_ceil(p.slot_ms as u64)).is_none_or(|t| self.from < t) {
                return Err("a table for a silence too short");
            }
        }
        if self.seats.windows(2).any(|w| w[0].key >= w[1].key) || self.seats.iter().any(|s| s.votes == 0) {
            return Err("seats out of order, twice, or without a vote");
        }
        if self.seats.iter().enumerate().any(|(i, s)| self.seats[..i].iter().any(|x| x.by == s.by)) {
            return Err("one witness key in two seats");
        }
        if self.seats.iter().any(|s| s.group != p.seed.group && self.of(&s.group) > PER_GROUP) {
            return Err("a group with more votes than a group may hold");
        }
        // (Never an older statement, nor another of the same epoch.)
        if self.trust != before.trust && self.trust.0 <= before.trust.0 {
            return Err("a table going by an older statement than the one before it");
        }
        let all: u32 = self.seats.iter().map(|s| s.votes as u32).sum();
        if !(NEED..=VOTES).contains(&all) {
            return Err("a table that could never act, or with too many votes");
        }
        let seed = self.of(&p.seed.group);
        let others = all - seed;
        if self.loan != 0 {
            // LENT, by stepping in or still after it: never grown, never beside groups enough without it.
            let (from, most) = match how {
                How::StepIn(_) => (if before.loan != 0 { before.loan } else { before.n + 1 }, LOAN),
                _ => (before.loan, before.of(&p.seed.group).min(LOAN)),
            };
            if self.loan != from || seed > most || others >= BACK || self.given != before.given {
                return Err("a loan nobody may give, grown, or no longer needed");
            }
            if self.reserve != before.reserve || self.trust != before.trust {
                return Err("a reserve key or a statement changed while votes are lent");
            }
            return Ok(());
        }
        // THE HAND-OVER: never back; a group a table — but passing the absent ones' votes on may finish it (the absent
        // one may be the seed).
        let most = if how == How::Usual { (before.given + 1).min(GROUPS) } else { GROUPS };
        if matches!(how, How::StepIn(_)) || self.given < before.given || self.given > most {
            return Err("votes handed over backwards, or more than a group's at once");
        }
        let given = PER_GROUP * self.given as u32;
        if seed > VOTES - given || others > given {
            return Err("the seed holding votes it gave away, or votes the seed did not give");
        }
        Ok(())
    }
}

/// How a table is made — and, but for the usual, the last step (`since`) before the silence that allows it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum How {
    /// By [`NEED`] votes.
    Usual,
    /// By [`RECOVER`] votes, the others gone.
    PassOn(u64),
    /// By the seed's reserve key and [`WITH_GROUPS`] groups, too few left for that.
    StepIn(u64),
}

impl How {
    fn silence(&self) -> Option<(u64, u64)> {
        match self {
            How::Usual => None,
            How::PassOn(s) => Some((*s, RECOVER_AFTER_MS)),
            How::StepIn(s) => Some((*s, STEP_IN_AFTER_MS)),
        }
    }
    fn bytes(&self) -> [u8; 9] {
        let (k, s) = match self {
            How::Usual => (0, 0),
            How::PassOn(s) => (1, *s),
            How::StepIn(s) => (2, *s),
        };
        let mut b = [k; 9];
        b[1..].copy_from_slice(&s.to_le_bytes());
        b
    }
    fn read(r: &mut R) -> Option<How> {
        match (r.arr::<1>()?[0], r.u64()?) {
            (0, 0) => Some(How::Usual),
            (1, s) => Some(How::PassOn(s)),
            (2, s) => Some(How::StepIn(s)),
            _ => None,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Sig {
    pub key: Key,
    pub sig: [u8; 64],
}
impl Sig {
    pub fn holds(&self, msg: &[u8]) -> bool {
        VerifyingKey::from_bytes(&self.key).is_ok_and(|k| k.verify_strict(msg, &Signature::from_bytes(&self.sig)).is_ok())
    }
}

/// A table with its signatures.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Signed {
    pub table: Table,
    pub how: How,
    pub sigs: Vec<Sig>,
}
impl Signed {
    fn message(&self) -> Vec<u8> {
        message(&self.table, self.how)
    }
}
/// What a holder signs for `table`, made as `how` (a signature for one never serves as another).
pub fn message(table: &Table, how: How) -> Vec<u8> {
    hash("clock sign table", &[&table.hash(), &how.bytes()]).to_vec()
}

/// "I am here": a holder to be seated after the table with hash `table`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Here {
    pub table: [u8; 32],
    pub sig: Sig,
}

/// A STEP: height `h`, proposed by `by` with its `reveal`, under table `n`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Step {
    pub h: u64,
    pub n: u64,
    pub by: Key,
    pub reveal: [u8; 32],
    pub sigs: Vec<Sig>,
}

impl Step {
    pub fn message(&self) -> Vec<u8> {
        hash("clock step", &[&self.h.to_le_bytes(), &self.n.to_le_bytes(), &self.by, &self.reveal]).to_vec()
    }
    /// Its OUTPUT: what nobody but its proposer knew before (who could only have let the step pass).
    pub fn out(&self) -> [u8; 32] {
        hash("clock out", &[&self.message()])
    }
    /// Which link a reveal at `h` is, under a table from `from`.
    pub fn link_at(p: &Params, from: u64, h: u64) -> u64 {
        ((h.saturating_sub(from)) / p.beat as u64 + 1).min(LINKS)
    }
}

/// The clock's STATE. Shapes every copy agrees on: [`merge`].
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct State {
    /// Heights between two steps (`Params::beat`; 0 before anything is signed).
    pub beat: u32,
    /// The first table (`Params::first`; none before anything is signed): a reader then needs the state alone.
    pub first: Option<Table>,
    /// Every table after the first, in order.
    pub tables: Vec<Signed>,
    /// The newest steps, by height.
    pub steps: Vec<Step>,
    /// The next table, signed by some: at most one begun by each holder.
    pub next: Vec<Signed>,
    pub here: Vec<Here>,
    /// Steps signed by some: the highest of each proposer.
    pub open: Vec<Step>,
}

impl State {
    /// The clock's time.
    pub fn height(&self) -> u64 {
        self.steps.last().map_or(0, |s| s.h)
    }
    /// The output at `h`: the step's that covers it (`h` rounded up to its beat). `None`: skipped, or not held.
    pub fn out(&self, h: u64) -> Option<[u8; 32]> {
        out_of(&self.steps, self.beat, h)
    }
    /// The table in force at `h`.
    pub fn table_at(&self, h: u64) -> Option<&Table> {
        self.tables.iter().rev().map(|t| &t.table).chain(&self.first).find(|t| t.from <= h)
    }
    pub fn last(&self, p: &Params) -> Table {
        self.tables.last().map_or_else(|| p.first(), |t| t.table.clone())
    }
    fn table(&self, p: &Params, n: u64) -> Option<Table> {
        if n == 0 {
            return Some(p.first());
        }
        self.tables.get(n as usize - 1).map(|t| t.table.clone())
    }
}

/// The output at `h` by `steps` (sorted), one a `beat`.
fn out_of(steps: &[Step], beat: u32, h: u64) -> Option<[u8; 32]> {
    let beat = (beat as u64).max(1);
    let b = h.div_ceil(beat) * beat;
    let s = &steps[steps.binary_search_by_key(&b, |s| s.h).ok()?];
    Some(hash("clock out at", &[&s.out(), &h.to_le_bytes()]))
}

/// Is `s` well made — on a beat, under the table in force (or the one before it, for [`GRACE`] beats), its reveal its
/// proposer's? `Ok`: the votes behind it.
fn step_votes(p: &Params, st: &State, s: &Step) -> Result<u32, Why> {
    let t = st.table(p, s.n).ok_or("a step under a table not held")?;
    if s.h == 0 || !p.on_beat(s.h) || s.h < t.from {
        return Err("a step off the beat, or before its table");
    }
    if let Some(after) = st.table(p, s.n + 1) {
        if s.h >= after.from + GRACE * p.beat as u64 {
            return Err("a step by a table that is over");
        }
    }
    if t.loan != 0 && s.h >= t.from + 2 * p.term as u64 {
        return Err("a step by a table whose loan ran out");
    }
    let seat = t.seat(&s.by).ok_or("a step proposed by nobody seated")?;
    if onward(s.reveal, Step::link_at(p, t.from, s.h)) != seat.tip {
        return Err("a reveal that is not its proposer's");
    }
    Ok(t.votes(&s.message(), &s.sigs))
}

fn sorted(sigs: &[Sig]) -> bool {
    sigs.windows(2).all(|w| w[0].key < w[1].key) && sigs.len() <= VOTES as usize
}

/// Who may sign a table made as `how` after `last`: its holders, and to step in the seed's reserve key.
fn may_sign(last: &Table, how: How, key: &Key) -> bool {
    last.seat(key).is_some() || (matches!(how, How::StepIn(_)) && *key == last.reserve)
}

/// Does `x` hold as the table after the last of `st`? (`here`: who said they are still there; `steps`: any known.)
fn table_holds(p: &Params, st: &State, x: &Signed, here: &[Here], steps: &[Step]) -> Result<(), Why> {
    let last = st.last(p);
    x.table.follows(p, &last, x.how)?;
    let msg = x.message();
    let enough = match x.how {
        How::Usual => last.votes(&msg, &x.sigs) >= NEED,
        How::PassOn(_) => last.votes(&msg, &x.sigs) >= RECOVER,
        How::StepIn(_) => {
            let mut groups: Vec<Key> = last.seats.iter().filter(|s| s.group != p.seed.group && x.sigs.iter().any(|g| g.key == s.key && g.holds(&msg))).map(|s| s.group).collect();
            groups.sort();
            groups.dedup();
            groups.len() >= WITH_GROUPS && x.sigs.iter().any(|g| g.key == last.reserve && g.holds(&msg))
        }
    };
    if !enough {
        return Err("a table too few signed");
    }
    if (x.how != How::Usual || last.loan != 0) && here.iter().filter_map(|y| returning(p, st, &last, y)).any(|g| x.table.of(&g) == 0) {
        return Err("a table without a holder who is there");
    }
    if voided(p, st, x, steps) {
        return Err("a silence that was none");
    }
    Ok(())
}

/// The group that `y` says is there: a holder of the `last` table — or, while votes are lent, of the one before them.
fn returning(p: &Params, st: &State, last: &Table, y: &Here) -> Option<Key> {
    if y.table != last.hash() {
        return None;
    }
    let before = last.loan.checked_sub(1).and_then(|n| st.table(p, n));
    let seat = last.seat(&y.sig.key).or_else(|| before.as_ref().and_then(|t| t.seat(&y.sig.key)))?;
    y.sig.holds(&last.here()).then_some(seat.group)
}

/// Was there a step in the silence `x` rests on? (`st`: the tables before it.)
fn voided(p: &Params, st: &State, x: &Signed, steps: &[Step]) -> bool {
    let Some((since, _)) = x.how.silence() else { return false };
    steps.iter().any(|s| s.h > since && s.h < x.table.from && s.n < x.table.n && step_votes(p, st, s).is_ok_and(|v| v >= NEED))
}

/// THE RULES of a state: every table from the first on, every step, and nothing in it that [`merge`] would not keep.
pub fn check(p: &Params, s: &State) -> Result<(), Why> {
    if *s == State::default() {
        return Ok(());
    }
    if s.tables.len() > TABLES_MAX || s.steps.len() > p.keep as usize {
        return Err("more than a clock keeps");
    }
    if s.tables.iter().chain(&s.next).any(|x| !sorted(&x.sigs)) || s.steps.iter().chain(&s.open).any(|x| !sorted(&x.sigs)) {
        return Err("signatures out of order, or twice");
    }
    let mut so_far = State::default();
    for t in &s.tables {
        table_holds(p, &so_far, t, &[], &s.steps)?;
        so_far.tables.push(t.clone());
    }
    if s.steps.windows(2).any(|w| w[0].h >= w[1].h) {
        return Err("steps out of order");
    }
    for x in &s.steps {
        if step_votes(p, s, x)? < NEED {
            return Err("a step too few signed");
        }
    }
    if merge(p, &State { tables: s.tables.clone(), steps: s.steps.clone(), ..State::default() }, s) != *s {
        return Err("proposals or answers a clock would not keep");
    }
    Ok(())
}

fn union(a: &mut Vec<Sig>, b: &[Sig]) {
    a.extend_from_slice(b);
    a.sort();
    a.dedup_by_key(|s| s.key);
}

/// THE MERGE of what `held` (checked) and `given` (anything) know: the union, whatever is signed enough moving from
/// proposed to done, whatever does not hold dropped. In any order the same — but for two tables signed at one place, or
/// one made against an answer, which takes votes acting falsely: then what is held stays, so a copy that saw the true
/// one never lets go of it. A table made for a silence that was none goes, with all after it, even if held.
pub fn merge(p: &Params, held: &State, given: &State) -> State {
    let mut steps: Vec<Step> = Vec::new();
    for x in held.steps.iter().chain(&held.open).chain(&given.steps).chain(&given.open).filter(|x| x.sigs.len() <= VOTES as usize) {
        match steps.iter_mut().find(|y| (y.h, y.n, y.by, y.reveal) == (x.h, x.n, x.by, x.reveal)) {
            Some(y) => union(&mut y.sigs, &x.sigs),
            None => steps.push(Step { sigs: { let mut v = Vec::new(); union(&mut v, &x.sigs); v }, ..x.clone() }),
        }
    }
    let mut s = State { beat: p.beat, first: Some(p.first()), ..State::default() };
    for t in &held.tables {
        if voided(p, &s, t, &steps) {
            break;
        }
        s.tables.push(t.clone());
    }
    let mut next: Vec<Signed> = Vec::new();
    for x in held.next.iter().chain(&given.tables).chain(&given.next).filter(|x| x.sigs.len() <= VOTES as usize) {
        match next.iter_mut().find(|y| y.table == x.table && y.how == x.how) {
            Some(y) => union(&mut y.sigs, &x.sigs),
            None => next.push(Signed { sigs: { let mut v = Vec::new(); union(&mut v, &x.sigs); v }, ..x.clone() }),
        }
    }
    let mut here: Vec<Here> = held.here.iter().chain(&given.here).copied().collect();
    here.sort();
    here.dedup();
    // Tables, as far as they are signed. (Two that hold at one place: the lower hash, so two empty copies agree.)
    while s.tables.len() < TABLES_MAX {
        let last = s.last(p);
        let Some(t) = next.iter().filter(|x| table_holds(p, &s, x, &here, &steps).is_ok()).min_by_key(|x| (x.how, x.table.hash())) else { break };
        let msg = t.message();
        s.tables.push(Signed { sigs: t.sigs.iter().filter(|g| may_sign(&last, t.how, &g.key) && g.holds(&msg)).copied().collect(), ..t.clone() });
    }
    // The table to come: what each holder began (its lowest), with the signatures that hold.
    let last = s.last(p);
    let mut begun: Vec<Signed> = next
        .into_iter()
        .filter(|x| x.table.follows(p, &last, x.how).is_ok() && !voided(p, &s, x, &steps))
        .map(|mut x| {
            let msg = x.message();
            x.sigs.retain(|g| may_sign(&last, x.how, &g.key) && g.holds(&msg));
            x
        })
        .filter(|x| !x.sigs.is_empty())
        .collect();
    // Most signed first: what is nearly done is never crowded out by what one holder began.
    begun.sort_by_key(|x| (std::cmp::Reverse(last.votes(&x.message(), &x.sigs)), x.how, x.table.hash()));
    let mut room: Vec<(Key, u8)> = Vec::new();
    for x in begun {
        let k = x.how.bytes()[0];
        if let Some(g) = x.sigs.iter().find(|g| !room.contains(&(g.key, k))) {
            room.push((g.key, k));
            s.next.push(x);
        }
    }
    s.here = here.into_iter().filter(|y| returning(p, &s, &last, y).is_some()).collect();
    // Steps.
    let mut open: Vec<Step> = Vec::new();
    for mut x in steps {
        // (A step held is held under a table held: checked already, but its new signatures.)
        let Some(t) = s.table(p, x.n) else { continue };
        let msg = x.message();
        x.sigs.retain(|g| t.seat(&g.key).is_some() && g.holds(&msg));
        match step_votes(p, &s, &x) {
            Ok(v) if v >= NEED => {
                if !s.steps.iter().any(|y| y.h == x.h) {
                    s.steps.push(x)
                }
            }
            Ok(v) if v > 0 => open.push(x),
            _ => {}
        }
    }
    s.steps.sort_by_key(|x| x.h);
    let over = s.steps.len().saturating_sub(p.keep as usize);
    s.steps.drain(..over);
    let now = s.height();
    open.retain(|x| x.h > now && x.sigs.iter().any(|g| g.key == x.by));
    open.sort_by_key(|x| (x.by, std::cmp::Reverse(x.h), x.out()));
    open.dedup_by_key(|x| x.by);
    open.sort_by_key(|x| (x.h, x.by));
    s.open = open;
    s
}

pub(crate) struct R<'a>(pub &'a [u8]);
impl R<'_> {
    fn arr<const N: usize>(&mut self) -> Option<[u8; N]> {
        let (a, b) = self.0.split_at_checked(N)?;
        self.0 = b;
        a.try_into().ok()
    }
    fn u32(&mut self) -> Option<u32> {
        self.arr().map(u32::from_le_bytes)
    }
    fn u64(&mut self) -> Option<u64> {
        self.arr().map(u64::from_le_bytes)
    }
    fn many<T>(&mut self, most: usize, one: impl Fn(&mut Self) -> Option<T>) -> Option<Vec<T>> {
        let n = self.u32()? as usize;
        if n > most {
            return None;
        }
        (0..n).map(|_| one(self)).collect()
    }
}

fn many<T>(v: &mut Vec<u8>, xs: &[T], one: impl Fn(&T, &mut Vec<u8>)) {
    v.extend_from_slice(&(xs.len() as u32).to_le_bytes());
    for x in xs {
        one(x, v);
    }
}
impl Sig {
    fn put(&self, v: &mut Vec<u8>) {
        v.extend_from_slice(&self.key);
        v.extend_from_slice(&self.sig);
    }
    fn read(r: &mut R) -> Option<Sig> {
        Some(Sig { key: r.arr()?, sig: r.arr()? })
    }
}
impl Step {
    fn put(&self, v: &mut Vec<u8>) {
        v.extend_from_slice(&self.h.to_le_bytes());
        v.extend_from_slice(&self.n.to_le_bytes());
        v.extend_from_slice(&self.by);
        v.extend_from_slice(&self.reveal);
        many(v, &self.sigs, Sig::put);
    }
    fn read(r: &mut R) -> Option<Step> {
        Some(Step { h: r.u64()?, n: r.u64()?, by: r.arr()?, reveal: r.arr()?, sigs: r.many(VOTES as usize, Sig::read)? })
    }
}

/// The state's bytes.
pub mod wire {
    use super::*;

    fn signed(x: &Signed, v: &mut Vec<u8>) {
        x.table.put(v);
        v.extend_from_slice(&x.how.bytes());
        many(v, &x.sigs, Sig::put);
    }
    pub fn encode(s: &State) -> Vec<u8> {
        let mut v = b"CWCL".to_vec();
        many(&mut v, &s.steps, Step::put);
        v.extend_from_slice(&s.beat.to_le_bytes());
        many(&mut v, s.first.as_slice(), Table::put);
        many(&mut v, &s.tables, signed);
        many(&mut v, &s.next, signed);
        many(&mut v, &s.here, |h, v| {
            v.extend_from_slice(&h.table);
            h.sig.put(v);
        });
        many(&mut v, &s.open, Step::put);
        v
    }
    fn r_signed(r: &mut R) -> Option<Signed> {
        let table = Table::read(r)?;
        let how = How::read(r)?;
        Some(Signed { table, how, sigs: r.many(VOTES as usize, Sig::read)? })
    }
    /// (Nothing: the clock before its first step.)
    pub fn decode(b: &[u8]) -> Option<State> {
        if b.is_empty() {
            return Some(State::default());
        }
        let mut r = R(b.strip_prefix(b"CWCL")?);
        let s = State {
            steps: r.many(1024, Step::read)?,
            beat: r.u32()?,
            first: r.many(1, Table::read)?.pop(),
            tables: r.many(TABLES_MAX, r_signed)?,
            next: r.many(3 * (VOTES as usize + 1), r_signed)?,
            here: r.many(4 * VOTES as usize, |r| Some(Here { table: r.arr()?, sig: Sig::read(r)? }))?,
            open: r.many(VOTES as usize * 2, Step::read)?,
        };
        r.0.is_empty().then_some(s)
    }
    /// The clock's time alone, from a state's bytes: its steps come first, its tables are not read.
    pub fn height(b: &[u8]) -> Option<u64> {
        if b.is_empty() {
            return Some(0);
        }
        Some(R(b.strip_prefix(b"CWCL")?).many(1024, Step::read)?.last().map_or(0, |s| s.h))
    }
}

pub mod log;

#[cfg(feature = "freenet-main-contract")]
mod contract {
    use super::{check, log, merge, wire, Params};
    use freenet_stdlib::prelude::*;

    pub struct Clock;

    /// An OUTPUTS LOG's update: the steps it lacks, by the clock's tables (read in the same round).
    fn log_update(params: &[u8], state: &[u8], data: Vec<UpdateData<'static>>) -> Result<UpdateModification<'static>, ContractError> {
        let p = log::Params::decode(params).ok_or(ContractError::InvalidState)?;
        let mut held = log::Log::decode(state).ok_or(ContractError::InvalidState)?;
        let mut given: Vec<log::Log> = Vec::new();
        let mut clock = None;
        for d in data {
            let b: &[u8] = match &d {
                UpdateData::State(s) => s.as_ref(),
                UpdateData::Delta(x) => x.as_ref(),
                UpdateData::StateAndDelta { state, .. } => state.as_ref(),
                UpdateData::RelatedState { related_to, state } => {
                    if related_to.as_bytes() == p.clock {
                        clock = Some(wire::decode(state.as_ref()).ok_or(ContractError::InvalidUpdate)?);
                    }
                    continue;
                }
                _ => continue,
            };
            given.push(log::Log::decode(b).ok_or(ContractError::InvalidUpdate)?);
        }
        if given.iter().any(|g| log::news(&held, g)) {
            let Some(c) = clock else {
                return UpdateModification::requires(vec![RelatedContract { contract_instance_id: ContractInstanceId::new(p.clock), mode: RelatedMode::StateOnce }]);
            };
            for g in &given {
                held = log::merge(&p, &held, g, &c);
            }
        }
        Ok(UpdateModification::valid(State::from(held.encode())))
    }

    #[contract]
    impl ContractInterface for Clock {
        fn validate_state(parameters: Parameters<'static>, state: State<'static>, related: RelatedContracts<'static>) -> Result<ValidateResult, ContractError> {
            if parameters.as_ref().first() == Some(&log::LOG) {
                let (Some(p), Some(l)) = (log::Params::decode(parameters.as_ref()), log::Log::decode(state.as_ref())) else { return Ok(ValidateResult::Invalid) };
                if l.steps.is_empty() {
                    return Ok(ValidateResult::Valid);
                }
                let Some((_, c)) = related.states().find(|(id, _)| id.as_bytes() == p.clock) else {
                    return Ok(ValidateResult::RequestRelated(vec![ContractInstanceId::new(p.clock)]));
                };
                let c = c.as_ref().and_then(|c| wire::decode(c.as_ref()));
                return Ok(if c.is_some_and(|c| log::check(&p, &l, &c).is_ok()) { ValidateResult::Valid } else { ValidateResult::Invalid });
            }
            let (Some(p), Some(s)) = (Params::decode(parameters.as_ref()), wire::decode(state.as_ref())) else { return Ok(ValidateResult::Invalid) };
            Ok(if check(&p, &s).is_ok() { ValidateResult::Valid } else { ValidateResult::Invalid })
        }

        fn update_state(parameters: Parameters<'static>, state: State<'static>, data: Vec<UpdateData<'static>>) -> Result<UpdateModification<'static>, ContractError> {
            if parameters.as_ref().first() == Some(&log::LOG) {
                return log_update(parameters.as_ref(), state.as_ref(), data);
            }
            let p = Params::decode(parameters.as_ref()).ok_or(ContractError::InvalidState)?;
            let mut held = wire::decode(state.as_ref()).ok_or(ContractError::InvalidState)?;
            for d in data {
                let b: &[u8] = match &d {
                    UpdateData::State(s) => s.as_ref(),
                    UpdateData::Delta(x) => x.as_ref(),
                    UpdateData::StateAndDelta { state, .. } => state.as_ref(),
                    _ => continue,
                };
                held = merge(&p, &held, &wire::decode(b).ok_or(ContractError::InvalidUpdate)?);
            }
            Ok(UpdateModification::valid(State::from(wire::encode(&held))))
        }

        fn summarize_state(parameters: Parameters<'static>, state: State<'static>) -> Result<StateSummary<'static>, ContractError> {
            if parameters.as_ref().first() == Some(&log::LOG) {
                return Ok(StateSummary::from(blake3::hash(state.as_ref()).as_bytes().to_vec()));
            }
            Ok(StateSummary::from(super::delta::summary(&wire::decode(state.as_ref()).ok_or(ContractError::InvalidState)?)))
        }

        fn get_state_delta(parameters: Parameters<'static>, state: State<'static>, summary: StateSummary<'static>) -> Result<StateDelta<'static>, ContractError> {
            if parameters.as_ref().first() == Some(&log::LOG) {
                return Ok(StateDelta::from(if summary.as_ref() == blake3::hash(state.as_ref()).as_bytes() { Vec::new() } else { state.as_ref().to_vec() }));
            }
            let s = wire::decode(state.as_ref()).ok_or(ContractError::InvalidState)?;
            Ok(StateDelta::from(super::delta::of(&s, summary.as_ref())))
        }
    }
}

/// WHAT ANOTHER COPY LACKS: a summary names the tables held, the steps' heights and a hash of what is open; the delta is
/// a state holding the rest (a step a minute: never the whole history again for each).
pub mod delta {
    use super::*;

    fn open(s: &State) -> [u8; 32] {
        *blake3::hash(&wire::encode(&State { next: s.next.clone(), here: s.here.clone(), open: s.open.clone(), ..State::default() })).as_bytes()
    }
    pub fn summary(s: &State) -> Vec<u8> {
        let mut v = (s.tables.len() as u64).to_le_bytes().to_vec();
        v.extend_from_slice(&open(s));
        for x in &s.steps {
            v.extend_from_slice(&x.h.to_le_bytes());
        }
        v
    }
    /// (Empty: nothing lacking.)
    pub fn of(s: &State, theirs: &[u8]) -> Vec<u8> {
        let mut r = R(theirs);
        let (n, o) = (r.u64().unwrap_or(0) as usize, r.arr::<32>().unwrap_or_default());
        let mut hs = Vec::new();
        while let Some(h) = r.u64() {
            hs.push(h);
        }
        let low = hs.first().copied().unwrap_or(0);
        let mut d = State { tables: s.tables.get(n..).unwrap_or_default().to_vec(), steps: s.steps.iter().filter(|x| x.h >= low && !hs.contains(&x.h)).cloned().collect(), ..State::default() };
        if open(s) != o {
            (d.next, d.here, d.open) = (s.next.clone(), s.here.clone(), s.open.clone());
        }
        if d == State::default() {
            return Vec::new();
        }
        wire::encode(&d)
    }
}

#[cfg(test)]
mod tests;
