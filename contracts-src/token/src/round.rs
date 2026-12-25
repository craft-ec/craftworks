//! A contribution ROUND's params and numbers (TOKEN §7h): what its contract (`contracts-src/round`) is named by, and the
//! terms a deposit's escrow carries. Here because a token that MATCHES what rounds pay reads them.

use crate::Tok;

pub const PARAMS: u8 = 0x53;
/// The notes of one deposit, and the parts it is counted in: nine tenths to receivers, one Craftworks' (and every note not
/// written).
pub const NOTES: u8 = 9;
pub const PARTS: u128 = 10;
/// THE NETWORK's numbers (a round's params carry them: a test's are shorter). The heights rounds are counted in — a deposit
/// goes to a round of the period it is stamped in: 28 days at 5 s. The heights its notes are written in: 30 days. The
/// different accounts that make it ready before its period ends.
pub const PERIOD: u32 = 483_840;
pub const NOTED: u32 = 518_400;
pub const PEOPLE: u8 = 32;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Params {
    /// Its own contract's code (a deposit's escrow names this round: its id).
    pub code: [u8; 32],
    /// The token paid, and what names a chain of it: the token contract's code, the clock, the key log's code.
    pub token: Tok,
    pub token_code: [u8; 32],
    pub clock: [u8; 32],
    pub idlog: [u8; 32],
    /// The code of a list of notes.
    pub notes: [u8; 32],
    /// CRAFTWORKS' account.
    pub share: [u8; 32],
    /// What every deposit is.
    pub unit: u128,
    /// [`PERIOD`], [`NOTED`], [`PEOPLE`].
    pub len: u32,
    pub noted: u32,
    pub people: u8,
    /// Which round: its period, and its number in it.
    pub period: u32,
    pub n: u32,
}

impl Params {
    pub fn encode(&self) -> Vec<u8> {
        [&[PARAMS][..], &self.code, &self.token.definition, &self.token.item, &self.token_code, &self.clock, &self.idlog, &self.notes, &self.share, &self.unit.to_le_bytes(), &self.len.to_le_bytes(), &self.noted.to_le_bytes(), &[self.people], &self.period.to_le_bytes(), &self.n.to_le_bytes()].concat()
    }
    pub fn decode(b: &[u8]) -> Option<Params> {
        let mut r = crate::R(b.strip_prefix(&[PARAMS])?);
        let p = Params { code: r.arr()?, token: Tok::read(&mut r)?, token_code: r.arr()?, clock: r.arr()?, idlog: r.arr()?, notes: r.arr()?, share: r.arr()?, unit: r.u128()?, len: r.u32()?, noted: r.u32()?, people: r.arr::<1>()?[0], period: r.u32()?, n: r.u32()? };
        // (In whole parts, and never so much that a full round overflows.)
        (r.done() && p.len > 0 && p.people > 1 && p.unit > 0 && p.unit % PARTS == 0 && p.unit <= u128::MAX >> 16).then_some(p)
    }
    pub fn id(&self) -> [u8; 32] {
        crate::id(&self.code, &self.encode())
    }
    /// The chain of `owner` in the token paid.
    pub fn chain(&self, owner: &[u8; 32]) -> crate::ChainParams {
        crate::ChainParams { code_hash: self.token_code, definition: self.token.definition, owner: *owner, beacon: self.clock, idlog: self.idlog, item: self.token.item }
    }
    /// The heights its deposits are stamped in.
    pub fn window(&self) -> (u64, u64) {
        (self.period as u64 * self.len as u64, (self.period as u64 + 1) * self.len as u64)
    }
    /// How long a deposit's money waits for its round before its owner may take it back: a round has closed, been noted
    /// and paid long before.
    pub fn hold(&self) -> u64 {
        2 * (self.len as u64 + self.noted as u64)
    }
}

const TERMS: &[u8] = b"craftworks round ";
/// A deposit's TERMS: the account it is given for (public: its level), and the key its notes are proven with.
pub fn terms(by: &[u8; 32], key: &[u8; 32]) -> Vec<u8> {
    [TERMS, by, key].concat()
}
pub fn of_terms(b: &[u8]) -> Option<([u8; 32], [u8; 32])> {
    let b: &[u8; 64] = b.strip_prefix(TERMS)?.try_into().ok()?;
    Some((b[..32].try_into().unwrap(), b[32..].try_into().unwrap()))
}

/// What a MATCH rests on, by the params of the program that paid: (the token paid, the house's account, the clock its votes are
/// read from) — a round's, or a contribution's of its own (going: TOKEN §7h).
pub fn rewarded(params: &[u8]) -> Option<(Tok, [u8; 32], [u8; 32])> {
    Params::decode(params).map(|p| (p.token, p.share, p.clock)).or_else(|| crate::contribution::Params::decode(params).map(|c| (c.token, c.share, c.clock)))
}

/// The most TRIES the votes are read at for one round's ring or verdict.
pub const TRIES: u64 = 16;

/// Where the votes sign for a round: its RING (which deposits it is of), then its VERDICT (the hash of the section that pays
/// it). A place a try: a holder signs one thing at a place, ever.
pub fn ring_place(round: &[u8; 32]) -> [u8; 32] {
    *blake3::Hasher::new_derive_key("craftworks round ring place").update(round).finalize().as_bytes()
}
pub fn verdict_place(round: &[u8; 32]) -> [u8; 32] {
    *blake3::Hasher::new_derive_key("craftworks round verdict place").update(round).finalize().as_bytes()
}
