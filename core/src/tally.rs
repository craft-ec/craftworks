//! AN ITEM's TALLY (docs/REWARDS.md §3a): how many people used a public item, one entry each — THAT someone viewed it, on
//! which day, and about how long — dropped in the item's own list of pointers (a space's item: its space's), CHAINED past
//! a full bag. A reader has the counts from the list alone: nobody's profile is opened.
//!
//! WHO IS NOT SAID (owner 12-25: "can we keep out the who view because of privacy"). An entry names its viewer by a MARK
//! ([`viewer`]) made from a secret only the account's own devices hold, and the item: the same on each of their devices,
//! so a person counts once; another on every item, so no two items show the same viewer. (A plain hash of the account
//! would hide nobody: accounts are public, and anyone can hash them all.) It carries no account, device or signature, the
//! day and not the hour, and the time as a power of two. So it proves nothing either: anyone can make marks up, as they
//! could make accounts. These counts are shown, never paid.
//!
//! An entry carries running totals: of several by one mark the LARGEST stands.
//!
//! THE FORMAT IS FOR GOOD: what is dropped in a bag is never taken back, so every reader to come meets these. ROOM LEFT IN
//! IT: after its first [`LEN`] bytes an entry may carry MORE (its first byte says what: later, a proof that its viewer is
//! ONE of the accounts at a level of reputation, or of a sealed weight, never which — REWARDS §3a). A reader that does not know it counts the entry as it
//! stands. What changes the first bytes gets another version (the last byte of the magic): a reader skips one it does not
//! know (`decode`: none).

const MAGIC: &[u8; 4] = b"CWV\x01";
/// What every entry has; and the most that may follow it.
pub const LEN: usize = 4 + 16 + 16 + 2 + 1;
pub const MORE: usize = 8192;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Entry {
    /// Which item ([`about`]): a space's list holds its every item's.
    pub about: [u8; 16],
    /// Its viewer's mark on this item ([`viewer`]).
    pub viewer: [u8; 16],
    /// The day they first viewed it (since 1970, UTC).
    pub day: u16,
    /// How long, about ([`spent`]).
    pub spent: u8,
}

fn hash16(context: &str, parts: &[&[u8]]) -> [u8; 16] {
    let mut h = blake3::Hasher::new_derive_key(context);
    for p in parts {
        h.update(p);
    }
    h.finalize().as_bytes()[..16].try_into().expect("16 bytes")
}
/// An item's name in its tally.
pub fn about(item: &str) -> [u8; 16] {
    hash16("craftworks 2026-12-25 tally item", &[item.as_bytes()])
}
/// A viewer's MARK on an item: from the account's `secret` (32 bytes its devices alone hold).
pub fn viewer(secret: &[u8; 32], item: &str) -> [u8; 16] {
    hash16("craftworks 2026-12-25 tally viewer", &[secret, item.as_bytes()])
}
/// `secs` as an entry says them: 0 under a minute, else n for 2^(n−1) minutes and up to twice that.
pub fn spent(secs: u32) -> u8 {
    (32 - (secs / 60).leading_zeros()) as u8
}
/// …and back: the least it stands for, in seconds.
pub fn secs(spent: u8) -> u32 {
    if spent == 0 { 0 } else { (1u32 << (spent - 1).min(25)) * 60 }
}

impl Entry {
    pub fn encode(&self) -> Vec<u8> {
        [&MAGIC[..], &self.about, &self.viewer, &self.day.to_le_bytes(), &[self.spent]].concat()
    }
    /// `None`: not an entry (a pointer, which the same list holds). What follows its first bytes is not looked at.
    pub fn decode(b: &[u8]) -> Option<Entry> {
        let (b, more) = b.split_first_chunk::<LEN>()?;
        if more.len() > MORE {
            return None;
        }
        let b = b.strip_prefix(MAGIC)?;
        Some(Entry { about: b[..16].try_into().ok()?, viewer: b[16..32].try_into().ok()?, day: u16::from_le_bytes(b[32..34].try_into().ok()?), spent: b[34] })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_entry_round_trips_and_a_pointer_is_not_one() {
        let e = Entry { about: about("did:craftec:x/t1"), viewer: viewer(&[7; 32], "did:craftec:x/t1"), day: 20_812, spent: spent(5400) };
        assert_eq!(e.encode().len(), LEN);
        assert_eq!(Entry::decode(&e.encode()), Some(e.clone()));
        // (More after it, that this reader does not know: the entry as it stands; another version: none.)
        assert_eq!(Entry::decode(&[e.encode(), vec![1; 1200]].concat()), Some(e.clone()));
        assert_eq!(Entry::decode(&[e.encode(), vec![1; MORE + 1]].concat()), None);
        assert_eq!(Entry::decode(&e.encode()[..LEN - 1]), None);
        assert_eq!(Entry::decode(&[&b"CWV\x02"[..], &e.encode()[4..]].concat()), None);
        assert_eq!(Entry::decode(br#"{"from":"did:craftec:x"}"#), None);
        assert_eq!(Entry::decode(&[b'{'; LEN]), None);
    }
    #[test]
    fn a_viewer_is_one_on_an_item_and_another_on_the_next() {
        let (a, b) = ([7; 32], [8; 32]);
        assert_eq!(viewer(&a, "x/t1"), viewer(&a, "x/t1"));
        assert_ne!(viewer(&a, "x/t1"), viewer(&a, "x/t2"));
        assert_ne!(viewer(&a, "x/t1"), viewer(&b, "x/t1"));
    }
    #[test]
    fn time_is_said_as_a_power_of_two_never_more_than_it_was() {
        for (s, n, back) in [(0, 0, 0), (59, 0, 0), (60, 1, 60), (119, 1, 60), (120, 2, 120), (5400, 7, 3840)] {
            assert_eq!((spent(s), secs(spent(s))), (n, back));
        }
        for n in 0..=255u8 {
            assert!(secs(n) <= 60 << 25);
        }
        for s in (0..10_000_000).step_by(997).chain([u32::MAX]) {
            assert!(secs(spent(s)) <= s);
        }
    }
}
