use super::*;
use ed25519_dalek::SigningKey;
use river_core::room_state::member::{AuthorizedMember, Member};

fn sk(n: u8) -> SigningKey {
    SigningKey::from_bytes(&[n; 32])
}
fn let_in(owner: &SigningKey, by: &SigningKey, who: &SigningKey) -> AuthorizedMember {
    AuthorizedMember::new(Member { owner_member_id: (&owner.verifying_key()).into(), invited_by: (&by.verifying_key()).into(), member_vk: who.verifying_key() }, by)
}
fn token(owner: &SigningKey, by: &SigningKey, who: &SigningKey, chain: Vec<AuthorizedMember>) -> IdentityExport {
    IdentityExport {
        room_owner: owner.verifying_key(),
        signing_key: who.clone(),
        authorized_member: let_in(owner, by, who),
        invite_chain: chain,
        member_info: None,
        room_name: Some("A\nroom".into()),
        self_nickname: Some("Ann".into()),
        invitation_secrets: Default::default(),
    }
}

/// The owner's and a member's token are read as whose they are, and kept as River reads them back.
#[test]
fn a_token_says_whose_room_and_who() {
    let (o, a, b) = (sk(1), sk(2), sk(3));
    let own = identity(&token(&o, &o, &o, vec![]).to_armored_string()).unwrap();
    assert_eq!((&own["mine"], &own["name"], &own["nick"]), (&json!(true), &json!("A room"), &json!("Ann")));
    let m = identity(&format!("  {}\n", token(&o, &a, &b, vec![let_in(&o, &o, &a)]).to_armored_string())).unwrap();
    assert_eq!((&m["mine"], &m["owner"]), (&json!(false), &own["owner"]));
    assert_eq!(identity(m["token"].as_str().unwrap()).unwrap(), m);
}
/// A token that leads nowhere, is cut, or is no token: refused with a reason.
#[test]
fn a_token_that_does_not_hold_is_refused() {
    let (o, a, b) = (sk(1), sk(2), sk(3));
    assert!(identity(&token(&o, &a, &b, vec![]).to_armored_string()).unwrap_err().contains("invited"));
    let t = token(&o, &o, &a, vec![]).to_armored_string();
    assert!(identity(&t[..t.len() / 2]).is_err());
    assert!(identity("").is_err() && identity("hello").is_err());
    let mut forged = token(&o, &o, &a, vec![]);
    forged.authorized_member = let_in(&o, &b, &a);
    forged.authorized_member.member.invited_by = (&o.verifying_key()).into();
    assert!(identity(&forged.to_armored_string()).is_err());
}
/// River's own published records (its repository, 7b771b2, d49e03e, f0f8069 and a73f52d2): the pointer's address, the newest taken, an older
/// one never below what is known, one changed refused.
#[test]
fn rivers_pointer_is_checked_and_never_goes_back() {
    let now = hex::decode("000000158c0379f77b65ea796445da4df0ff628d226c86f962ff8a374582b7a7d5d09bf7a477f54657572eb3fc1e0e316ed9fa59e36eaaf66cf3a938d7e6c597296aa414884004f7252855506dbfa98d5d4969e36bb5b7480fd860adb211775307d35b05").unwrap();
    let before = hex::decode("000000111790925b248875123f8948d29a5abf472a17c143eec1f4f5db1f9dd28c1a0fda3402048679e8f97a0785bf74ee7f787593fa5f1035ceef48098057ea0b68399326bb47fa17187ad2444af3c5ced3a7eb9dcd615acafbde67f00b11f53165ad00").unwrap();
    let id = bs58::encode(hex::decode(pointer().unwrap()).unwrap()).into_string();
    assert_eq!(id, "Ai4VLoC2jGdhpcB2UU8VPo3efUoxjm1Ju9VKXqRC63Az");
    let known = json!({ "version": 22, "code": KNOWN.1 });
    assert_eq!(pointed(Some(&hex::decode("00000016392571fc44bf854a9a809de9b938c2ec17501f4b152de3a916ff51f17e3d1bb9570c477707410e8d057433bb719bb92bced0c2c41f4419982cf88c0f1786f43e238bddd2fc6d2a40012e508e43d8c5f3b6633097b5cb0d35226a10ae64588209").unwrap())).unwrap(), known);
    let next = hex::decode("000000198f3e4594c89b2966f0dfb865fedf06b2d9649f379f7691ccde5dbb726e16f88c76a994cae47feb8245127f0141c21e9f5c43b80568f762851deec6afe8ef0fc23898b0aa0599f510a5506bcf62117b3aac8ab0eb160521264249d42a3107c509").unwrap();
    assert_eq!(pointed(Some(&next)).unwrap(), json!({ "version": 25, "code": "8f3e4594c89b2966f0dfb865fedf06b2d9649f379f7691ccde5dbb726e16f88c" }));
    assert_eq!(pointed(Some(&now)).unwrap(), known);
    assert_eq!(pointed(Some(&before)).unwrap(), known, "never back");
    assert_eq!(pointed(None).unwrap(), known);
    let mut other = now.clone();
    other[3] = 23;
    assert!(pointed(Some(&other)).is_err());
}
/// A room's address is River's (measured on a private node, 12-28), and the versions are the newest first.
#[test]
fn a_rooms_address_is_rivers() {
    let owner = hex::encode(sk(11).verifying_key().as_bytes());
    let at = |code: &str| bs58::encode(hex::decode(room(&owner, code).unwrap()).unwrap()).into_string();
    let v = versions();
    assert_eq!(at(&v[1]), "BKfPSL6kKxCNJW7aLXJNxX2WFXGL2qcVy2ysxjEHxxSD");
    assert_eq!(at(&v[2]), "6LzRUACRK3KqyZXFK1epLxzHJmBm8nak5Te28FDwaMHv");
    assert!(v.len() > 20 && room("00", &v[0]).is_err());
}
