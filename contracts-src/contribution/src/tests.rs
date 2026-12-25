use super::*;
use craftworks_token_contract::Tok;

fn d(n: u8) -> Did {
    [n; 32]
}
fn key(n: u8) -> SigningKey {
    SigningKey::from_bytes(&[n; 32])
}
fn p() -> Params {
    Params { token: Tok { definition: [7; 32], item: [0; 32] }, payer: d(1), by: d(11), key: key(5).verifying_key().to_bytes(), share: d(9), clock: [8; 32], first: 20_000, days: 30, close: 900 }
}
const E: [u8; 16] = [3; 16];

#[test]
fn a_payment_goes_to_its_receivers_and_the_rest_to_craftworks() {
    let p = p();
    assert_eq!(Params::decode(&p.encode()), Some(p));
    let s = Split::sign(&p, E, 100, 1, 30, &[(d(3), 30), (d(2), 60), (d(4), 0)], &key(5)).unwrap();
    let sec = s.section(&p);
    assert_eq!(sec.holds(), Ok(()));
    assert_eq!((sec.pay(&pay_key(&d(2))), sec.pay(&pay_key(&d(3)))), (Some((p.token, d(2), 60)), Some((p.token, d(3), 30))));
    assert_eq!(sec.pay(&SHARE_KEY), Some((p.token, d(9), 10)));
    // The one signed as the payment is made: nothing used, all of it Craftworks'.
    assert_eq!(Split::sign(&p, E, 100, 0, 1, &[], &key(5)).unwrap().section(&p).pay(&SHARE_KEY), Some((p.token, d(9), 100)));
    assert_eq!(sec.refund_of(&(p.token, d(1), E)), Some(0), "nothing comes back");
    let st = State(Some(s));
    assert_eq!(State::decode(&p, &st.encode(&p)), Ok(st));
    assert_eq!(State::decode(&p, &State(None).encode(&p)), Ok(State(None)));
}

#[test]
fn a_split_past_its_share_to_its_payer_or_by_another_key_is_refused() {
    let p = p();
    let e = |day, t: &[(Did, u128)], k| Split::sign(&p, E, 100, 1, day, t, &key(k)).err();
    assert_eq!(e(30, &[(d(2), 91)], 5), Some("more than its days' share"));
    assert_eq!(e(10, &[(d(2), 30)], 5), None, "ten of thirty days: 30 of 90");
    assert_eq!(e(10, &[(d(2), 31)], 5), Some("more than its days' share"));
    assert_eq!(e(30, &[(d(1), 1)], 5), Some("a payer paying itself"));
    assert_eq!(e(30, &[(d(2), 1), (d(2), 1)], 5), Some("receivers out of order, twice, too many, or of nothing"));
    assert_eq!(e(31, &[(d(2), 1)], 5), Some("a split of nothing, or of a day that is not its payment's"));
    assert_eq!(e(30, &[(d(2), 1)], 6), Some("a split its payer did not sign"));
    assert_eq!(e(30, &[(d(2), u128::MAX), (d(3), 1)], 5), Some("an overflow"));
    // One payment's split never serves another's.
    let s = Split::sign(&p, E, 100, 1, 30, &[(d(2), 60)], &key(5)).unwrap();
    assert!(s.holds(&Params { first: 20_030, ..p }).is_err());
    // A section that is not the split's: another amount paid, or one nobody signed.
    let mut sec = s.section(&p);
    sec.pays[0].3 = 61;
    assert_eq!(State::decode(&p, &[sec.encode(), s.body(), s.sig.to_vec()].concat()), Err("a verdict that is not its split's"));
    assert_eq!(State::decode(&p, &sec.encode()), Err("a verdict nobody signed"));
}

#[test]
fn the_latest_split_stands_until_it_closes() {
    let p = p();
    let s = |n, a| State(Some(Split::sign(&p, E, 1000, n, 2, &[(d(2), a)], &key(5)).unwrap()));
    let (one, two, other) = (s(1, 30), s(2, 60), s(2, 59));
    assert_eq!(merge(&p, one.clone(), two.clone(), 10), two);
    assert_eq!(merge(&p, two.clone(), one.clone(), 10), two);
    // Two devices at once: the same one in any order.
    assert_eq!(merge(&p, two.clone(), other.clone(), 10), merge(&p, other.clone(), two.clone(), 10));
    // Closed: what is held stays; a copy that holds nothing takes what another does.
    assert_eq!(merge(&p, one.clone(), two.clone(), p.close), one);
    assert_eq!(merge(&p, State(None), one.clone(), p.close), one);
}

/// The price at which paying oneself starts to pay: Craftworks' share over the units matched.
#[test]
fn what_paying_oneself_costs() {
    let paid = p().most(1_000_000, 30).unwrap();
    assert_eq!((1_000_000 - paid) * 1000 / paid, 111, "0.111 of a unit for each matching one");
}
