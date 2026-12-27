//! AN ENTRY INTO A FULL BAG (12-27, live: a space's writers list of 1,024 entries). A bag keeps the entries with the most
//! WORK, whoever wrote them: past its cap a new entry of the least work pushes one out unsaid, or is itself never kept. So
//! a writer that holds the bag gives its entry more work than the least held; one the bag holds already goes as it is
//! held, and changes nothing. One rule, the page's (`core::bag_add`) and the node's (the delegate's `door`).
use craftworks_bag_contract::{encode, payload, read, work, ITEMS_MAX, MAGIC, STATE_MAX};

/// The work given at most: 2^18 hashes, some tenths of a second. (A bag's least work rises by one as it is written twice
/// over: this is past 60,000 entries.)
pub const WORK_MOST: u32 = 18;
/// How far past the least held.
const OVER: u32 = 2;

/// `state` (the entries a write carries, for the bag at `address`) as it goes into the bag held as `held`.
pub fn over(address: &[u8], held: &[u8], state: &[u8]) -> Vec<u8> {
    let (Some(held), Some(more)) = (read(address, held), read(address, state)) else { return state.to_vec() };
    let fresh = |i: &Vec<u8>| !held.iter().any(|h| payload(h) == payload(i));
    let n = held.len() + more.iter().filter(|i| fresh(i)).count();
    let bytes = MAGIC.len() + 2 + held.iter().chain(more.iter().filter(|i| fresh(i))).map(|i| 4 + i.len()).sum::<usize>();
    let least = held.iter().map(|i| work(address, i)).min().unwrap_or(0);
    let want = if n > ITEMS_MAX || bytes > STATE_MAX { (least + OVER).min(WORK_MOST) } else { 0 };
    let items: Vec<Vec<u8>> = more
        .iter()
        .map(|i| match held.iter().find(|h| payload(h) == payload(i)) {
            Some(h) => h.clone(),
            None if work(address, i) >= want => i.clone(),
            None => ground(address, payload(i), want),
        })
        .collect();
    encode(address, &items)
}

/// An entry for `payload` with at least `want` of work.
fn ground(address: &[u8], payload: &[u8], want: u32) -> Vec<u8> {
    let mut item = [&[0u8; 8][..], payload].concat();
    for nonce in 0u64.. {
        item[..8].copy_from_slice(&nonce.to_le_bytes());
        if work(address, &item) >= want {
            break;
        }
    }
    item
}

/// THE NONCE of an entry sealed with a list's OPEN key: from what it says, so the same entry is the same bytes, page or
/// node, however often written (12-27: a random one each, a device listed again and again filled its space's list).
pub fn open_nonce(plain: &[u8]) -> [u8; 12] {
    blake3::derive_key("craftworks 2026-12-27 open list entry nonce", plain)[..12].try_into().expect("12 bytes")
}

#[cfg(test)]
mod tests {
    use super::*;
    use craftworks_bag_contract::{grind, merge};
    const A: [u8; 32] = [7; 32];

    /// A full bag of entries of the usual work: one more, written as before, is lost or not by chance, and pushes one out
    /// of the first; written over the least held, each of 40 is kept, and so are those written before them.
    #[test]
    fn an_entry_into_a_full_bag_is_kept() {
        let mut held: Vec<Vec<u8>> = Vec::new();
        for i in 0..3 * ITEMS_MAX as u32 {
            held.push(grind(&A, &[&i.to_le_bytes()[..], &[1; 100]].concat()));
        }
        let held = merge(&A, &held, &[]);
        assert_eq!(held.len(), ITEMS_MAX);
        let mine: Vec<Vec<u8>> = (0..40u8).map(|i| [&[i][..], &[2; 103]].concat()).collect();
        let write = |new: bool| {
            let mut bag = held.clone();
            for p in &mine {
                let one = encode(&A, &[grind(&A, p)]);
                let one = if new { over(&A, &encode(&A, &bag), &one) } else { one };
                bag = merge(&A, &bag, &read(&A, &one).unwrap());
            }
            mine.iter().filter(|p| bag.iter().any(|i| payload(i) == &p[..])).count()
        };
        assert!(write(false) < 30, "as before: lost ({} of 40 kept)", write(false));
        assert_eq!(write(true), 40);
    }

    /// Held already, the same entry changes nothing; a bag with room takes an entry as it is.
    #[test]
    fn an_entry_held_already_goes_as_it_is_held() {
        let held = encode(&A, &[super::ground(&A, b"one", 14)]);
        assert_eq!(over(&A, &held, &encode(&A, &[grind(&A, b"one")])), held);
        let two = encode(&A, &[grind(&A, b"two")]);
        assert_eq!(over(&A, &held, &two), two);
    }
}
