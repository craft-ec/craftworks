//! BYTES KEPT AS BYTES: serde takes a `Vec<u8>` as a sequence and bincode writes and reads it one element at a time
//! (measured 12-24, the `spend` build on k90: loading a journal of 110–330 KB took 15–35 ms of EVERY run's wall time,
//! which freenet charges). As bytes it is one copy — and the SAME encoding, byte for
//! byte (a length, then the bytes): what an earlier build kept is read, and what this one keeps an earlier one reads.

use serde::{de, Deserialize, Deserializer, Serialize, Serializer};

/// Written.
pub struct Ref<'a>(pub &'a [u8]);
impl Serialize for Ref<'_> {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_bytes(self.0)
    }
}

/// Read.
pub struct Buf(pub Vec<u8>);
impl<'de> Deserialize<'de> for Buf {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Buf, D::Error> {
        struct V;
        impl de::Visitor<'_> for V {
            type Value = Buf;
            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                f.write_str("bytes")
            }
            fn visit_bytes<E: de::Error>(self, b: &[u8]) -> Result<Buf, E> {
                Ok(Buf(b.to_vec()))
            }
            fn visit_byte_buf<E: de::Error>(self, b: Vec<u8>) -> Result<Buf, E> {
                Ok(Buf(b))
            }
        }
        d.deserialize_byte_buf(V)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// THE SAME ENCODING, both ways: a journal, a segment and a let-go key as the earlier builds wrote them.
    #[test]
    fn bytes_are_encoded_as_the_vectors_they_replace() {
        let v: Vec<(Vec<u8>, Option<Vec<u8>>)> = vec![(b"k".to_vec(), Some(vec![0, 1, 255])), (Vec::new(), None), (vec![7; 300], Some(Vec::new()))];
        let was = bincode::serialize(&(9u64, &v)).unwrap();
        let now = bincode::serialize(&(9u64, v.iter().map(|(k, x)| (Ref(k), x.as_deref().map(Ref))).collect::<Vec<_>>())).unwrap();
        assert_eq!(was, now);
        let (n, back): (u64, Vec<(Buf, Option<Buf>)>) = bincode::deserialize(&was).unwrap();
        assert_eq!((n, back.into_iter().map(|(k, x)| (k.0, x.map(|x| x.0))).collect::<Vec<_>>()), (9, v));
        assert!(bincode::deserialize::<(u64, Vec<(Buf, Option<Buf>)>)>(&was[..was.len() - 1]).is_err(), "cut short: refused, as before");
    }
}

/// Whether a KEPT LIST OF IDS (`Vec<[u8; 32]>` as bincode keeps it: its length, then the ids as they are) holds `id`,
/// looked at as bytes, never decoded: `rekey_round::wants` decoded 4,096 of them (131 KB, a byte at a time) for EVERY
/// answer of every round — 2.5 ms each in WASM, and a round of a space of 19 people takes 340 answers in one run (12-28:
/// freenet cut members' runs off at 5 s).
pub fn ids_have(kept: &[u8], id: &[u8; 32]) -> bool {
    let Some((n, ids)) = kept.split_first_chunk::<8>() else { return false };
    let Some(ids) = usize::try_from(u64::from_le_bytes(*n)).ok().and_then(|n| n.checked_mul(32)).and_then(|n| ids.get(..n)) else { return false };
    ids.chunks_exact(32).any(|x| x == id)
}

#[cfg(test)]
mod ids_tests {
    use super::ids_have;

    /// THE SAME ANSWER as the list decoded: held, not held, empty, never kept, cut short, more after it.
    #[test]
    fn a_kept_list_looked_at_as_bytes_answers_as_decoded() {
        let ids: Vec<[u8; 32]> = (0..5u8).map(|i| [i; 32]).collect();
        let kept = bincode::serialize(&ids).unwrap();
        let decoded = |b: &[u8], id: &[u8; 32]| bincode::deserialize::<Vec<[u8; 32]>>(b).unwrap_or_default().contains(id);
        // (One lying across two of them is none of them.)
        let across: [u8; 32] = kept[24..56].try_into().unwrap();
        for b in [kept.clone(), kept[..kept.len() - 1].to_vec(), [&kept[..], &[9; 32]].concat(), bincode::serialize(&Vec::<[u8; 32]>::new()).unwrap(), Vec::new(), vec![255; 8], vec![1, 2]] {
            for id in ids.iter().chain([&[9; 32], &across]) {
                assert_eq!(ids_have(&b, id), decoded(&b, id), "{} B, {id:?}", b.len());
            }
        }
        assert!(ids_have(&kept, &[4; 32]) && !ids_have(&kept, &across));
    }
}
