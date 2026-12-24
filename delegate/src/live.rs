//! A ROUND's STATE HELD WHILE ITS ANSWERS ARE STEPPED (12-24): a change to one input runs its round again from the door's
//! copies, a step an answer — ~17 in one run — and each step read the round's whole state from its bytes and wrote it back
//! (measured on k90 with the `spend` build: 584 steps in a minute's 35 notifications, 68–110 ms of each one's 118–180,
//! which freenet charges). Between `begin` and `end` (one `node::pump`) it is kept as it is, and encoded ONCE, at `end`:
//! outside them nothing is held, so what is stored after a run is what was stored before this.

use craftworks_identity::Host;
use serde::{de::DeserializeOwned, Serialize};
use std::cell::RefCell;

pub struct Live<T> {
    on: bool,
    /// The state, once read or kept in this pump.
    at: Option<Option<T>>,
    dirty: bool,
}
impl<T> Live<T> {
    pub const fn new() -> RefCell<Live<T>> {
        RefCell::new(Live { on: false, at: None, dirty: false })
    }
}

fn read<H: Host, T: DeserializeOwned>(h: &H, key: &[u8]) -> Option<T> {
    h.get_secret(key).filter(|b| !b.is_empty()).and_then(|b| bincode::deserialize(&b).ok())
}
fn write<H: Host, T: Serialize>(h: &mut H, key: &[u8], v: Option<&T>) {
    h.set_secret(key, &v.map(|v| bincode::serialize(v).expect("a round encodes")).unwrap_or_default());
}

pub fn get<H: Host, T: DeserializeOwned + Clone>(l: &RefCell<Live<T>>, h: &H, key: &[u8]) -> Option<T> {
    with(l, h, key, |t| t.cloned())
}
/// Looked at, not copied.
pub fn with<H: Host, T: DeserializeOwned, R>(l: &RefCell<Live<T>>, h: &H, key: &[u8], f: impl FnOnce(Option<&T>) -> R) -> R {
    let mut l = l.borrow_mut();
    if !l.on {
        return f(read(h, key).as_ref());
    }
    f(l.at.get_or_insert_with(|| read(h, key)).as_ref())
}
pub fn keep<H: Host, T: Serialize + Clone>(l: &RefCell<Live<T>>, h: &mut H, key: &[u8], v: Option<&T>) {
    let mut l = l.borrow_mut();
    if !l.on {
        return write(h, key, v);
    }
    (l.at, l.dirty) = (Some(v.cloned()), true);
}
/// Whether it began here (never one inside another).
pub fn begin<T>(l: &RefCell<Live<T>>) -> bool {
    let mut l = l.borrow_mut();
    if l.on {
        return false;
    }
    *l = Live { on: true, at: None, dirty: false };
    true
}
pub fn end<H: Host, T: Serialize>(l: &RefCell<Live<T>>, h: &mut H, key: &[u8]) {
    let was = std::mem::replace(&mut *l.borrow_mut(), Live { on: false, at: None, dirty: false });
    if let (true, Some(v)) = (was.dirty, was.at) {
        write(h, key, v.as_ref());
    }
}
/// A RUN BEGINS: nothing held (what a call the node cut short left, were its memory ever used again).
pub fn drop<T>(l: &RefCell<Live<T>>) {
    *l.borrow_mut() = Live { on: false, at: None, dirty: false };
}

#[cfg(test)]
mod tests {
    use super::*;

    /// WHAT IS STORED AFTER A RUN IS WHAT WAS STORED BEFORE THIS: written once, at the end, the same bytes; let go is let
    /// go; nothing kept is nothing written; and what a run cut short held is never the next one's.
    #[test]
    fn a_held_round_is_stored_once_as_each_step_stored_it() {
        let l: RefCell<Live<Vec<u64>>> = Live::new();
        let (mut h, k) = (crate::testhost::Map::default(), b"k".as_slice());
        keep(&l, &mut h, k, Some(&vec![1]));
        let stored = h.get_secret(k);
        assert!(begin(&l) && !begin(&l), "one inside another holds nothing of its own");
        assert_eq!(get(&l, &h, k), Some(vec![1]));
        keep(&l, &mut h, k, Some(&vec![1, 2]));
        assert_eq!((get(&l, &h, k), h.get_secret(k)), (Some(vec![1, 2]), stored.clone()), "read as kept, not yet written");
        end(&l, &mut h, k);
        assert_eq!(h.get_secret(k), Some(bincode::serialize(&vec![1u64, 2]).unwrap()));
        begin(&l);
        keep(&l, &mut h, k, None);
        assert_eq!(get(&l, &h, k), None);
        end(&l, &mut h, k);
        assert_eq!((get(&l, &h, k), h.get_secret(k)), (None, Some(Vec::new())), "let go: empty, as a step wrote it");
        // (Cut short.)
        begin(&l);
        keep(&l, &mut h, k, Some(&vec![9]));
        drop(&l);
        assert_eq!(get(&l, &h, k), None);
    }
}
