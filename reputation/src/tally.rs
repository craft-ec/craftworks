//! AN ITEM's TALLY (docs/REWARDS.md §3a): who used a public item, one signed entry each — their view, and the time and
//! data they had spent on it when it was written — dropped in the item's own list of pointers (a space's item: its
//! space's), CHAINED past a full bag. A reader has the counts from the list alone: nobody's profile is opened.
//!
//! An entry carries running totals: of several by one account the LARGEST stands. Nothing here says the use was real
//! (accounts are free: what is counted is shown, never paid); the signature lets a reader who asks (`signed`, and the
//! account's devices) know the entry is that account's — what a count of QUALIFIED accounts rests on.
//!
//! THE FORMAT IS FOR GOOD: what is dropped in a bag is never taken back, so every reader to come meets these. Another one
//! gets another magic and domain; a reader skips what it does not know (`decode`: none).
use crate::Did;
use ed25519_dalek::{Signature, Verifier, VerifyingKey};

const MAGIC: &[u8; 4] = b"CWTL";
/// An entry's size: the bytes every one of them has.
pub const LEN: usize = 4 + 16 + 32 + 32 + 4 + 8 + 4 + 64;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Entry {
    /// Which item ([`about`]): a space's list holds its every item's.
    pub about: [u8; 16],
    pub did: Did,
    /// The account's device that signed it (its node key).
    pub key: [u8; 32],
    pub secs: u32,
    pub bytes: u64,
    /// When, in minutes since 1970 (its writer's word; index.js writes the hour).
    pub at: u32,
    pub sig: [u8; 64],
}

/// An item's name in its tally.
pub fn about(item: &str) -> [u8; 16] {
    let h = blake3::Hasher::new_derive_key("craftworks 2026-12-25 tally item").update(item.as_bytes()).finalize();
    h.as_bytes()[..16].try_into().expect("16 bytes")
}

/// What the device signs: under the identity's tally domain.
pub fn message(about: &[u8; 16], did: &Did, secs: u32, bytes: u64, at: u32) -> Vec<u8> {
    [craftworks_identity::TALLY_DOMAIN, about, did, &secs.to_le_bytes(), &bytes.to_le_bytes(), &at.to_le_bytes()].concat()
}

impl Entry {
    pub fn encode(&self) -> Vec<u8> {
        [&MAGIC[..], &self.about, &self.did, &self.key, &self.secs.to_le_bytes(), &self.bytes.to_le_bytes(), &self.at.to_le_bytes(), &self.sig].concat()
    }
    /// `None`: not an entry (a pointer, which the same list holds).
    pub fn decode(b: &[u8]) -> Option<Entry> {
        let b: &[u8; LEN] = b.try_into().ok()?;
        let mut rest = b.strip_prefix(MAGIC)?;
        let mut take = |n: usize| {
            let (a, r) = rest.split_at(n);
            rest = r;
            a
        };
        Some(Entry {
            about: take(16).try_into().ok()?,
            did: take(32).try_into().ok()?,
            key: take(32).try_into().ok()?,
            secs: u32::from_le_bytes(take(4).try_into().ok()?),
            bytes: u64::from_le_bytes(take(8).try_into().ok()?),
            at: u32::from_le_bytes(take(4).try_into().ok()?),
            sig: take(64).try_into().ok()?,
        })
    }
    /// Signed by the key it names. (Whose device that key is, the account's own card and key log say.)
    pub fn signed(&self) -> bool {
        let (Ok(vk), Ok(sig)) = (VerifyingKey::from_bytes(&self.key), Signature::from_slice(&self.sig)) else { return false };
        vk.verify(&message(&self.about, &self.did, self.secs, self.bytes, self.at), &sig).is_ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};

    fn entry() -> Entry {
        let dev = SigningKey::from_bytes(&[7; 32]);
        let (about, did) = (about("did:craftec:x/t1"), [9; 32]);
        Entry { about, did, key: dev.verifying_key().to_bytes(), secs: 90, bytes: 5_000_000_000, at: 30_000_000, sig: dev.sign(&message(&about, &did, 90, 5_000_000_000, 30_000_000)).to_bytes() }
    }
    #[test]
    fn an_entry_round_trips_and_a_pointer_is_not_one() {
        let e = entry();
        assert_eq!(e.encode().len(), LEN);
        assert_eq!(Entry::decode(&e.encode()), Some(e));
        assert_eq!(Entry::decode(br#"{"from":"did:craftec:x"}"#), None);
    }
    #[test]
    fn an_entry_changed_after_it_was_signed_does_not_hold() {
        assert!(entry().signed());
        for f in [|e: &mut Entry| e.did[0] ^= 1, |e: &mut Entry| e.secs += 1, |e: &mut Entry| e.about = about("another"), |e: &mut Entry| e.key = [3; 32]] {
            let mut e = entry();
            f(&mut e);
            assert!(!e.signed());
        }
    }
}
