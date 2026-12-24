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
