//! WITNESSES (TOKEN §7a): a witness — an account whose chain holds STAKE — signs an entry of another chain it re-checked:
//! "chain C's entry at seq S is the one with hash H". Two such signatures by ONE key at one (chain, seq) naming
//! different entries are an EQUIVOCATION — the proof that burns the witness's stake (`Body::Slash`).

use crate::sig_ok;
use craftworks_clock_contract::Table;

/// "Chain `chain`'s entry at `seq` is `entry`", signed at height `at` by a witness's key (`Seat::by`). WHEN it was signed is
/// signed too: it says which table's votes it is ([`accepted`]), and valid stake (`wallet::valid_stakers`) counts only
/// signatures made before a freeze (its container takes it only near the clock's height then: [`AT_SLACK`]).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct WitnessSig {
    pub chain: [u8; 32],
    pub seq: u64,
    pub entry: [u8; 32],
    pub at: u64,
    pub sig: [u8; 64],
}

impl WitnessSig {
    pub fn message(chain: &[u8; 32], seq: u64, entry: &[u8; 32], at: u64) -> Vec<u8> {
        craftworks_identity::witness_message(chain, seq, entry, at)
    }
    pub fn signed_by(&self, key: &[u8; 32]) -> bool {
        sig_ok(key, &Self::message(&self.chain, self.seq, &self.entry, self.at), &self.sig)
    }
    pub(crate) fn put(&self, v: &mut Vec<u8>) {
        v.extend_from_slice(&self.chain);
        v.extend_from_slice(&self.seq.to_le_bytes());
        v.extend_from_slice(&self.entry);
        v.extend_from_slice(&self.at.to_le_bytes());
        v.extend_from_slice(&self.sig);
    }
    pub(crate) fn read(r: &mut crate::R) -> Option<WitnessSig> {
        Some(WitnessSig { chain: r.arr()?, seq: r.u64()?, entry: r.arr()?, at: r.u64()?, sig: r.arr()? })
    }
}

/// Two witness signatures by `key`, at one (chain, seq), naming different entries.
pub fn equivocation(key: &[u8; 32], a: &WitnessSig, b: &WitnessSig) -> bool {
    a.chain == b.chain && a.seq == b.seq && a.entry != b.entry && a.signed_by(key) && b.signed_by(key)
}

/// What a GROUP stakes together to take its two votes and its share of where trust starts (TOKEN §5b): one account at the
/// issuance's cap (2% of an epoch's pot: 1,220 $CRAFT) for 512 standing epochs, a month at the live pace — what a crowd
/// of unvouched accounts cannot have on the first day.
#[cfg(not(any(test, feature = "testlot")))]
pub const GROUP_STAKE: u128 = 625_000 * crate::UNIT;
#[cfg(any(test, feature = "testlot"))]
pub const GROUP_STAKE: u128 = 100;

/// THE VOTES (TOKEN §5b): the clock's table in force at a height — who may witness then, each by its `Seat::by` key.
/// `None`: the clock is not read, or has not started.
pub type Votes<'a> = &'a dyn Fn(u64) -> Option<Table>;

/// ACCEPTED: the votes behind it, of which table, and whether that one held votes lent to the seed (`Table::loan`) — such
/// a table's word moves what there is and mints nothing.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Accepted {
    pub votes: usize,
    pub table: u64,
    pub lent: bool,
}

/// Is entry (`chain`, `seq`, `entry`) ACCEPTED — signed by [`NEED`](craftworks_clock_contract::NEED) votes of ONE table,
/// each signature under the table in force at its `at`? (Votes of two tables never add up: a place left half signed at a
/// change is signed anew.) A signature by anyone else, for another entry, or twice, counts for nothing.
pub fn accepted(votes: Votes, chain: &[u8; 32], seq: u64, entry: &[u8; 32], sigs: &[WitnessSig]) -> Result<Accepted, crate::Why> {
    accepted_before(votes, chain, seq, entry, sigs, u64::MAX)
}

/// ACCEPTED BY HEIGHT `before` ([`accepted`], counting only signatures made below it — their signed `at`). What VALID
/// STAKE asks (`wallet::valid_stakers`, TOKEN §7a): a staker counts in claims epoch E only if its last pre-E entry was
/// accepted before E's freeze (`pointers::frozen_at`), so `V(E)` never changes once anyone read it.
pub fn accepted_before(votes: Votes, chain: &[u8; 32], seq: u64, entry: &[u8; 32], sigs: &[WitnessSig], before: u64) -> Result<Accepted, crate::Why> {
    // By table: which seats signed.
    let mut tables: Vec<(Table, Vec<bool>)> = Vec::new();
    for s in sigs.iter().filter(|s| s.chain == *chain && s.seq == seq && s.entry == *entry && s.at < before) {
        let Some(t) = votes(s.at) else { continue };
        let k = tables.iter().position(|x| x.0.n == t.n).unwrap_or_else(|| {
            let none = vec![false; t.seats.len()];
            tables.push((t, none));
            tables.len() - 1
        });
        let (t, signed) = &mut tables[k];
        if let Some(i) = (0..t.seats.len()).find(|i| !signed[*i] && s.signed_by(&t.seats[*i].by)) {
            signed[i] = true;
        }
        let n: u32 = t.seats.iter().zip(signed.iter()).filter(|x| *x.1).map(|x| x.0.votes as u32).sum();
        if n >= craftworks_clock_contract::NEED {
            return Ok(Accepted { votes: n as usize, table: t.n, lent: t.loan != 0 });
        }
    }
    Err("an entry its committee has not witnessed")
}

// ---- A PLACE'S WITNESS SIGNATURES: their own container (audit 10-11) ----
//
// They lived in a generic BAG (anyone adds, ranked by work past its caps): ~16 junk items of 16 KiB with a little more
// work than a signature's evicted every genuine one — the entry never accepted, an equivocation's proof gone. No rule
// over items alone can stop that: any well-formed item is free to make (a signature under a fresh key costs nothing).
// What bounds the items is who may sign: only a key SEATED in the clock's table in force when it signed (TOKEN §5b,
// `Seat::by`). So the update reads the CLOCK in the same round and takes a new signature only if it VERIFIES over the
// place's message and its key is seated at its `at`; each key keeps its [`PER_KEY`] lowest entries (two distinct ones
// prove an equivocation; an honest key signs one). A copy first PUT is taken without the clock: what it holds that no
// table seated goes at the next update, once the clock is well past it ([`merge`]).
//
// WHEN A SIGNATURE WAS MADE: each carries the height `at` it was signed at, under its signature. The update never takes
// `at` on trust: not above the clock's height, nor dated back across an epoch's FREEZE (`pointers::frozen_at`) by more
// than [`AT_SLACK`] ([`fresh`]) — a signature cannot be dated into the past to join an epoch's valid stake after that
// epoch froze. (Not a plain "at most AT_SLACK below the clock": copies sync by UPDATE too, so a lagging copy is sent
// signatures taken long ago elsewhere, and a delegate's round signs at the height it read when it started — those would
// be refused forever, and copies would differ on what is accepted.) Per (key, entry) the EARLIEST `at` taken is kept; a
// replay dated later never replaces it.

/// The kind tag of a place's witness-signature container (params' first byte).
pub const WITNESSES: u8 = 8;
/// The entries one key keeps signatures for at one place: enough to prove an equivocation.
pub const PER_KEY: usize = 2;
/// The most signatures a place holds. (A place is signed under a table or two, of at most 16 seats.)
pub const SIGNED_MAX: usize = 256;
/// How far back across a freeze a new signature's `at` may be dated, below the clock's height as the taking node reads
/// it: 16 steps (~16 minutes at ~60 s a step). Room for a signer's read of the clock lagging the node's and the update's trip
/// around a freeze — and small beside [`crate::pointers::LEAD`] (512 steps between an epoch's freeze and its start).
pub const AT_SLACK: u64 = 16;
const MAGIC: &[u8; 4] = b"CWW4";

/// May a signature dated `at` be taken while the clock is at `now`? Not dated ahead of it, and — unless within
/// [`AT_SLACK`] — no freeze (`pointers::frozen_at` of any epoch) between `at` and `now`: what `at` decides
/// (`accepted_before` at a freeze) is then the same as had it arrived when made.
pub fn fresh(at: u64, now: u64) -> bool {
    let period = |h: u64| h.saturating_add(crate::pointers::LEAD) / crate::supply::EPOCH; // freezes at or below h
    at <= now && (now - at <= AT_SLACK || period(at) == period(now))
}

/// A place's container PARAMS: the token code, the CLOCK (whose tables say who may sign, and when it is), and the
/// place — (chain, seq).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Params {
    pub code_hash: [u8; 32],
    pub clock: [u8; 32],
    pub chain: [u8; 32],
    pub seq: u64,
}

impl Params {
    pub fn encode(&self) -> Vec<u8> {
        [&[WITNESSES][..], &self.code_hash, &self.clock, &self.chain, &self.seq.to_le_bytes()].concat()
    }
    pub fn decode(b: &[u8]) -> Option<Params> {
        let mut r = crate::R(b);
        (r.u8()? == WITNESSES).then_some(())?;
        let p = Params { code_hash: r.arr()?, clock: r.arr()?, chain: r.arr()?, seq: r.u64()? };
        r.done().then_some(p)
    }
    pub fn id(&self) -> [u8; 32] {
        crate::id(&self.code_hash, &self.encode())
    }
    /// THE PLACE'S SIGNATURES as a state of this container holds them (none if it does not read) — the one read every
    /// reader of a place's signatures goes through.
    pub fn sigs(&self, state: &[u8]) -> Vec<WitnessSig> {
        Signatures::decode(state).map_or(vec![], |s| s.items.iter().map(|x| WitnessSig { chain: self.chain, seq: self.seq, entry: x.entry, at: x.at, sig: x.sig }).collect())
    }
    /// A state holding these signatures (each with its key): what a witness PUTs or sends as an update (its one), or a
    /// container as made empty (none).
    pub fn state(&self, sigs: &[([u8; 32], WitnessSig)]) -> Vec<u8> {
        let mut items: Vec<Signed> = sigs.iter().map(|(key, s)| Signed { key: *key, entry: s.entry, at: s.at, sig: s.sig }).collect();
        items.sort();
        items.dedup_by(|b, a| (a.key, a.entry) == (b.key, b.entry));
        Signatures { items }.encode()
    }
    fn verifies(&self, s: &Signed) -> bool {
        sig_ok(&s.key, &WitnessSig::message(&self.chain, self.seq, &s.entry, s.at), &s.sig)
    }
}

/// One signature held: `key`'s over `entry` at the container's place, signed at height `at`. (Ordered by key, then entry, then the rest: the first of
/// a (key, entry) is its earliest.)
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Signed {
    pub key: [u8; 32],
    pub entry: [u8; 32],
    pub at: u64,
    pub sig: [u8; 64],
}

/// A container's state: its signatures, sorted by (key, entry), one per pair.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Signatures {
    pub items: Vec<Signed>,
}

impl Signatures {
    pub fn encode(&self) -> Vec<u8> {
        let mut v = MAGIC.to_vec();
        v.extend_from_slice(&(self.items.len() as u32).to_le_bytes());
        for s in &self.items {
            v.extend_from_slice(&s.key);
            v.extend_from_slice(&s.entry);
            v.extend_from_slice(&s.at.to_le_bytes());
            v.extend_from_slice(&s.sig);
        }
        v
    }
    pub fn decode(b: &[u8]) -> Option<Signatures> {
        let mut r = crate::R(b.strip_prefix(MAGIC)?);
        let n = r.u32()? as usize;
        (n <= SIGNED_MAX).then_some(())?;
        let items = (0..n).map(|_| Some(Signed { key: r.arr()?, entry: r.arr()?, at: r.u64()?, sig: r.arr()? })).collect::<Option<Vec<_>>>()?;
        (r.done() && items.windows(2).all(|w| (w[0].key, w[0].entry) < (w[1].key, w[1].entry))).then_some(Signatures { items })
    }
}

/// A container's state HOLDS: every signature verifies over the place's message (its `at` included) under its key, and a
/// key keeps at most [`PER_KEY`] entries. (Whether the key was seated, and whether `at` was near the clock when taken, are
/// the update's checks: it reads the clock.)
pub fn holds(p: &Params, s: &Signatures) -> Result<(), crate::Why> {
    if s.items.len() > SIGNED_MAX || s.items.windows(PER_KEY + 1).any(|w| w.iter().all(|x| x.key == w[0].key)) {
        return Err("more witness signatures than a place keeps");
    }
    if s.items.iter().any(|x| !p.verifies(x)) {
        return Err("a witness signature that does not verify");
    }
    Ok(())
}

/// Does `given` bring anything NEW to `held` — not there with an `at` as early (a replay dated the same or later changes
/// nothing)? Then the clock is read in the same round.
pub fn news(held: &Signatures, given: &Signatures) -> bool {
    given.items.iter().any(|x| !held.items.iter().any(|h| (h.key, h.entry) == (x.key, x.entry) && h.at <= x.at))
}

/// THE MERGE — the same in every order for the same clock: the signatures HELD, and those of `given` that verify, are
/// dated near the clock's height ([`fresh`]) and whose key is SEATED at their `at` (no clock read: nothing new is taken) —
/// one per (key, entry) (the EARLIEST `at`), each key's [`PER_KEY`] lowest entries. One held that nobody seated signed
/// goes once the clock is [`LEAD`](crate::pointers::LEAD) past it — a copy that has not caught up drops nothing another
/// took — and before any seated one if there is no room.
pub fn merge(p: &Params, held: &Signatures, given: &Signatures, clock: Option<&craftworks_clock_contract::State>) -> Signatures {
    let Some(c) = clock else { return held.clone() };
    let now = c.height();
    let seated = |x: &Signed| c.table_at(x.at).is_some_and(|t| t.seats.iter().any(|s| s.by == x.key));
    let settled = |x: &Signed| x.at.abs_diff(now) > crate::pointers::LEAD;
    let mut all: Vec<Signed> = held.items.iter().filter(|x| seated(x) || !settled(x)).copied().collect();
    // (Read once each: the keys of a table are few, so a flood is refused before a signature is checked.)
    all.extend(given.items.iter().filter(|x| fresh(x.at, now) && seated(x) && !held.items.contains(x) && p.verifies(x)));
    all.sort();
    all.dedup_by(|b, a| (a.key, a.entry) == (b.key, b.entry));
    let mut out: Vec<Signed> = Vec::with_capacity(all.len());
    for x in all {
        if out.iter().rev().take_while(|y| y.key == x.key).count() < PER_KEY {
            out.push(x);
        }
    }
    if out.len() > SIGNED_MAX {
        out.sort_by_key(|x| (!seated(x), *x));
        out.truncate(SIGNED_MAX);
        out.sort();
    }
    Signatures { items: out }
}
