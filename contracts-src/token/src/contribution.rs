//! A CONTRIBUTION's PARAMS and numbers (TOKEN §7): what a payment's own contract (`contracts-src/contribution`) is named by.
//! Here because a token that MATCHES what contributions pay reads them ([`crate::Matched`]).

use crate::{escrow, Tok};

pub const PARAMS: u8 = 0x51;
/// Of a payment, what goes to receivers (creators 60, storers 30: the payer's page says which); the rest is Craftworks'.
pub const PAID_PCT: u128 = 90;
/// The most receivers of one payment (Craftworks' share beside them).
pub const LINES_MAX: usize = escrow::LIST_MAX - 1;
/// The most days one payment covers.
pub const DAYS_MAX: u16 = 366;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Params {
    pub token: Tok,
    /// The chain that pays: an account's, or a one-time owner of a private wallet's (§7f).
    pub payer: [u8; 32],
    /// The ACCOUNT it is given by: the one whose level it counts for — public, though its money was private. Nothing goes
    /// back to it.
    pub by: [u8; 32],
    /// Signs the splits: made for this payment alone.
    pub key: [u8; 32],
    /// CRAFTWORKS' account: an account, not a key — its keys change by its key log. (The matching token's definition names
    /// the one it must be, and a level counts no payment with another.)
    pub share: [u8; 32],
    /// The network's clock (its contract id).
    pub clock: [u8; 32],
    /// Its first day (days since 1970, UTC) and how many it covers.
    pub first: u32,
    pub days: u16,
    /// The clock's height from which it takes no split.
    pub close: u64,
}

impl Params {
    pub fn encode(&self) -> Vec<u8> {
        [&[PARAMS][..], &self.token.definition, &self.token.item, &self.payer, &self.by, &self.key, &self.share, &self.clock, &self.first.to_le_bytes(), &self.days.to_le_bytes(), &self.close.to_le_bytes()].concat()
    }
    pub fn decode(b: &[u8]) -> Option<Params> {
        let mut r = crate::R(b.strip_prefix(&[PARAMS])?);
        let p = Params { token: Tok::read(&mut r)?, payer: r.arr()?, by: r.arr()?, key: r.arr()?, share: r.arr()?, clock: r.arr()?, first: r.u32()?, days: u16::from_le_bytes(r.arr()?), close: r.u64()? };
        (r.done() && (1..=DAYS_MAX).contains(&p.days) && p.close > 0 && p.share != p.payer && p.share != p.by).then_some(p)
    }
    /// The terms its escrow carries.
    pub fn terms(&self) -> Vec<u8> {
        escrow::closing_terms(self.close)
    }
    /// The most that may have gone to receivers through day `day` (of 1..=days) of `amount`.
    pub fn most(&self, amount: u128, day: u16) -> Option<u128> {
        Some(amount.checked_mul(PAID_PCT)?.checked_mul(day as u128)? / (100 * self.days as u128))
    }
}
