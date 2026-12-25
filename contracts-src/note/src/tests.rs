use super::*;

fn secret(i: u8) -> [u8; 32] {
    [i + 1; 32]
}
fn list(n: u8, list: u8) -> (Params, State) {
    let ring: Vec<_> = (0..n).map(|i| key(&secret(i)).1).collect();
    (Params { round: [7; 32], ring: ring_hash(&ring), list }, State { ring, notes: vec![] })
}
fn note(p: &Params, s: &State, who: u8, to: u8) -> Note {
    Note::make(p, &Ring::new(p, &s.ring).unwrap(), &secret(who), &[to; 32], &[who ^ to; 32]).unwrap()
}

#[test]
fn a_deposit_pays_once_in_a_list_and_nobody_else_can() {
    let (p, mut s) = list(20, 0);
    let ring = s.holds(&p).unwrap();
    let a = note(&p, &s, 3, 100);
    assert_eq!(a.proof.len(), 712);
    s.merge(&p, &ring, &[a.clone()]).unwrap();
    // To someone else, by another tag, or as it is in another list: refused.
    let why = Err("a note no deposit of the ring made");
    assert_eq!(s.clone().merge(&p, &ring, &[Note { to: [101; 32], tag: note(&p, &s, 4, 1).tag, ..a.clone() }]), why);
    let (p1, mut s1) = list(20, 1);
    let ring1 = s1.holds(&p1).unwrap();
    assert_eq!(s1.merge(&p1, &ring1, &[a.clone()]), why);
    // One who paid nothing.
    assert_eq!(Note::make(&p, &ring, &secret(30), &[1; 32], &[0; 32]), Err("a key not in the ring"));
    // The same deposit again: one note stands, the same one in either order; and its tags in two lists differ.
    let b = note(&p, &s, 3, 102);
    assert_eq!(a.tag, b.tag);
    assert_ne!(a.tag, note(&p1, &s1, 3, 100).tag);
    let mut other = State { notes: vec![], ..s.clone() };
    other.merge(&p, &ring, &[b.clone()]).unwrap();
    other.merge(&p, &ring, &[a]).unwrap();
    s.merge(&p, &ring, &[b]).unwrap();
    assert_eq!((s.notes.len(), &s), (1, &other));
}

#[test]
fn copies_agree_and_a_state_is_checked_whole() {
    let (p, empty) = list(5, 2);
    let ring = empty.holds(&p).unwrap();
    let all: Vec<Note> = (0..5).map(|i| note(&p, &empty, i, 100 + i % 2)).collect();
    let (mut x, mut y) = (empty.clone(), empty.clone());
    x.merge(&p, &ring, &all[..3]).unwrap();
    y.merge(&p, &ring, &all[2..]).unwrap();
    let (dx, dy) = (x.delta(&y.summary()), y.delta(&x.summary()));
    assert_eq!(read_delta(&dx).unwrap().len(), 2);
    x.merge(&p, &ring, &read_delta(&dy).unwrap()).unwrap();
    y.merge(&p, &ring, &read_delta(&dx).unwrap()).unwrap();
    assert_eq!(x, y);
    assert!(x.delta(&y.summary()).is_empty());
    assert_eq!(x.tally().into_values().collect::<Vec<_>>(), vec![3, 2]);
    assert_eq!(State::decode(&x.encode()).unwrap(), x);
    assert!(x.holds(&p).is_ok());
    // Another ring, notes out of order, a changed receiver.
    assert!(State { ring: x.ring[..4].to_vec(), ..x.clone() }.holds(&p).is_err());
    let mut z = x.clone();
    z.notes.swap(0, 1);
    assert!(z.holds(&p).is_err());
    let mut z = x.clone();
    z.notes[0].to = [9; 32];
    assert!(z.holds(&p).is_err());
    // The smallest ring, and keys that are none.
    let (p, s) = list(2, 0);
    assert!(hold(&p, &s.holds(&p).unwrap(), &[&note(&p, &s, 1, 5)]).is_ok());
    assert!(!key_ok(&[0; 32]) && !key_ok(&[255; 32]) && key_ok(&s.ring[0]));
}
