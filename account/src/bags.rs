//! AN ENTRY INTO A FULL BAG (12-27, live: a space's writers list of 1,024 entries). A bag keeps the entries with the most
//! WORK, whoever wrote them: past its cap a new entry of the least work pushes one out unsaid, or is itself never kept. So
//! a writer that holds the bag gives its entry more work than the least held; one the bag holds already goes as it is
//! held, and changes nothing. One rule, the page's (`core::bag_add`) and the node's (the delegate's `door`).
use blake3::hazmat::{hash_derive_key_context, left_subtree_len, merge_subtrees_non_root, merge_subtrees_root, ChainingValue, ContextKey, HasherExt, Mode};
use blake3::CHUNK_LEN;
use craftworks_bag_contract::{encode, payload, read, work, ITEMS_MAX, ITEM_MAX, MAGIC, MIN_WORK, STATE_MAX};

/// The context an entry is hashed under (the contract's `hash`).
const ITEM_CONTEXT: &str = "craftworks 2026-09-28 bag item";

/// The work given at most: 2^18 tries. (A bag's least work rises by one as it is written twice over: this is past 60,000
/// entries.) What a try costs grows with the entry (`Tries`): for one of 10 KB, seconds — the node finds it in parts.
pub const WORK_MOST: u32 = 18;
/// …a page's SHORT entry (an invite, a notice: under `SHORT` bytes) into a bag FULL BY ITS BYTES or nearly: past every
/// long one's, those still to come too. (12-29: an inbox filled by long history answers, each two past the least held,
/// comes to rest with all of them at `WORK_MOST` — nothing more got in but by luck, an invite neither; and one that got
/// in while there was room was pushed out by the next.) The node's own writes keep to `WORK_MOST`: it makes many.
pub const WORK_SHORT: u32 = 20;
const SHORT: usize = 2048;
/// How far past the least held.
const OVER: u32 = 2;

/// `state` (the entries a write carries, for the bag at `address`) as it goes into the bag held as `held` — a page's.
pub fn over(address: &[u8], held: &[u8], state: &[u8]) -> Vec<u8> {
    let near = |p: &[u8]| p.len() < SHORT && held.len() + 4 * (4 + ITEM_MAX) > STATE_MAX;
    let least = || read(address, held).and_then(|h| h.iter().map(|i| work(address, i)).min()).unwrap_or(0);
    let state = match read(address, state) {
        Some(more) if more.iter().any(|i| near(payload(i))) => {
            let want = (least() + OVER).clamp(WORK_MOST + 1, WORK_SHORT);
            let had = read(address, held).unwrap_or_default();
            encode(address, &more.iter().map(|i| if near(payload(i)) && work(address, i) < want && !had.iter().any(|h| payload(h) == payload(i)) { ground(address, payload(i), want) } else { i.clone() }).collect::<Vec<_>>())
        }
        _ => state.to_vec(),
    };
    over_by(address, held, &state, &mut |p, want| Some(ground(address, p, want))).expect("each found")
}
/// `over`, each entry's work found by `find` (its payload, the work wanted): `None` where one is not found yet.
pub fn over_by(address: &[u8], held: &[u8], state: &[u8], find: &mut dyn FnMut(&[u8], u32) -> Option<Vec<u8>>) -> Option<Vec<u8>> {
    let (Some(held), Some(more)) = (read(address, held), read(address, state)) else { return Some(state.to_vec()) };
    let fresh = |i: &Vec<u8>| !held.iter().any(|h| payload(h) == payload(i));
    let n = held.len() + more.iter().filter(|i| fresh(i)).count();
    let bytes = MAGIC.len() + 2 + held.iter().chain(more.iter().filter(|i| fresh(i))).map(|i| 4 + i.len()).sum::<usize>();
    let want = if n > ITEMS_MAX || bytes > STATE_MAX { (held.iter().map(|i| work(address, i)).min().unwrap_or(0) + OVER).min(WORK_MOST) } else { 0 };
    let items: Vec<Vec<u8>> = more
        .iter()
        .map(|i| match held.iter().find(|h| payload(h) == payload(i)) {
            Some(h) => Some(h.clone()),
            None if want == 0 || work(address, i) >= want => Some(i.clone()),
            None => find(payload(i), want),
        })
        .collect::<Option<_>>()?;
    Some(encode(address, &items))
}

/// An entry for `payload` with the work every bag asks (`MIN_WORK`): the contract's `grind`, byte for byte.
pub fn grind(address: &[u8], payload: &[u8]) -> Vec<u8> {
    ground(address, payload, MIN_WORK)
}
/// An entry for `payload` with at least `want` of work.
fn ground(address: &[u8], payload: &[u8], want: u32) -> Vec<u8> {
    let mut t = Tries::new(address, payload);
    (0u64..).find(|n| t.work(*n) >= want).map(|n| entry(n, payload)).expect("found")
}
/// The entry carrying `payload` with this nonce.
pub fn entry(nonce: u64, payload: &[u8]) -> Vec<u8> {
    [&nonce.to_le_bytes()[..], payload].concat()
}

/// THE WORK OF ONE ENTRY's NONCES, tried one after another. The hash is over all of (address ‖ nonce ‖ payload), but BLAKE3
/// is a tree of 1 KB chunks and the nonce is in the first: the rest is hashed once, and a try is the first chunk and the
/// way up from it. (28 Dec 2026, a node whose person had just moved: two answers of 10 KB into two full inboxes, 2^16
/// tries each, hashed whole each time — 5.8 s, past what freenet gives a run, and the next run began at the first nonce
/// again: every request of its page was cut off, for as long as those inboxes did not change.)
pub struct Tries {
    key: ContextKey,
    /// Its first chunk (all of it, if it is no longer than one), the nonce in it.
    first: Vec<u8>,
    at: usize,
    /// What its first chunk is joined with on the way up, the last at the root.
    rest: Vec<ChainingValue>,
}
impl Tries {
    pub fn new(address: &[u8], payload: &[u8]) -> Tries {
        let key = hash_derive_key_context(ITEM_CONTEXT);
        let all = [address, &[0u8; 8][..], payload].concat();
        let (mut len, mut rest) = (all.len(), Vec::new());
        // (An address is 32 bytes: the nonce is in the first chunk.)
        assert!(address.len() + 8 <= CHUNK_LEN, "the nonce in the first chunk");
        while len > CHUNK_LEN {
            let left = left_subtree_len(len as u64) as usize;
            rest.push(blake3::Hasher::new_from_context_key(&key).set_input_offset(left as u64).update(&all[left..len]).finalize_non_root());
            len = left;
        }
        rest.reverse();
        Tries { key, first: all[..len].to_vec(), at: address.len(), rest }
    }
    /// What one try costs, in BLAKE3's blocks of 64 bytes.
    pub fn cost(&self) -> u64 {
        (self.first.len().div_ceil(64) + self.rest.len()) as u64
    }
    /// The work of the entry with this nonce (the contract's `work`).
    pub fn work(&mut self, nonce: u64) -> u32 {
        self.first[self.at..self.at + 8].copy_from_slice(&nonce.to_le_bytes());
        let mut h = blake3::Hasher::new_from_context_key(&self.key);
        h.update(&self.first);
        let hash = match self.rest.split_last() {
            None => h.finalize(),
            Some((root, up)) => {
                let mode = Mode::DeriveKeyMaterial(&self.key);
                let left = up.iter().fold(h.finalize_non_root(), |l, r| merge_subtrees_non_root(&l, r, mode));
                merge_subtrees_root(&left, root, mode)
            }
        };
        let b = hash.as_bytes();
        let zeros = b.iter().take_while(|x| **x == 0).count();
        zeros as u32 * 8 + b.get(zeros).map_or(0, |x| x.leading_zeros())
    }
}

/// THE NONCE of an entry sealed with a list's OPEN key: from what it says, so the same entry is the same bytes, page or
/// node, however often written (12-27: a random one each, a device listed again and again filled its space's list).
pub fn open_nonce(plain: &[u8]) -> [u8; 12] {
    blake3::derive_key("craftworks 2026-12-27 open list entry nonce", plain)[..12].try_into().expect("12 bytes")
}

#[cfg(test)]
mod tests {
    use super::*;
    use craftworks_bag_contract::merge;
    const A: [u8; 32] = [7; 32];

    /// AN INBOX FULL OF LONG ANSWERS at the most work they are given (12-29): a page's short entry — an invite — is kept,
    /// and still there after more long answers; one put in while there is a little room too. CONTROL: with the least work
    /// it is lost.
    #[test]
    fn a_short_entry_stays_in_a_bag_full_of_long_ones() {
        let long = |n: u8, len: usize| ground(&A, &vec![n; len], WORK_MOST);
        let many: Vec<Vec<u8>> = (0..16u8).map(|n| long(n, 16_000)).collect();
        // (`last`: bytes of one more long entry — what is left after it: 328 or 1,928.)
        for last in [5_600, 4_000] {
            let held = merge(&A, &many, &[long(99, last)]);
            let state = encode(&A, &held);
            let after = |one: &[u8]| {
                let mine = read(&A, one).unwrap().remove(0);
                let mut now = merge(&A, &held, &[mine.clone()]);
                // MORE ANSWERS, as the node writes them.
                for n in 100..104u8 {
                    let more = over_by(&A, &encode(&A, &now), &encode(&A, &[grind(&A, &vec![n; 1_700])]), &mut |p, want| Some(ground(&A, p, want))).unwrap();
                    now = merge(&A, &now, &read(&A, &more).unwrap());
                }
                now.contains(&mine)
            };
            let mut lost = 0;
            for i in 0..3u8 {
                let one = encode(&A, &[grind(&A, &[i ^ 0x55; 400])]);
                assert!(after(&over(&A, &state, &one)), "the invite is kept ({last})");
                lost += usize::from(!after(&encode(&A, &[ground(&A, &[i ^ 0x55; 400], MIN_WORK)])));
            }
            assert!(lost > 0, "control: with the least work it is not ({last})");
        }
    }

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

    /// A try finds the work the CONTRACT counts, whatever the entry's length (each shape of BLAKE3's tree up to the longest
    /// entry), and the entry written is the contract's own; what a try costs stops growing with it.
    #[test]
    fn a_try_counts_what_the_contract_counts() {
        for len in [1usize, 40, 983, 984, 985, 2007, 2008, 2009, 3000, 4056, 4057, 8152, 8153, 10_334, 13_000, 16_376] {
            let p: Vec<u8> = (0..len).map(|i| (i * 7 + len) as u8).collect();
            let mut t = Tries::new(&A, &p);
            for n in [0u64, 1, 77, 1 << 40, u64::MAX] {
                assert_eq!(t.work(n), work(&A, &entry(n, &p)), "{len} bytes, nonce {n}");
            }
            assert!(t.cost() <= 16 + 5, "{len} bytes: {} blocks a try", t.cost());
            assert_eq!(grind(&A, &p), craftworks_bag_contract::grind(&A, &p), "{len} bytes");
        }
    }
}
