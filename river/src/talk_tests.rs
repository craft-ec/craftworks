use super::talk::*;
use super::*;
use ed25519_dalek::SigningKey;
use river_core::invitation::Invitation;
use river_core::room_state::configuration::{AuthorizedConfigurationV1, Configuration};
use river_core::room_state::member::{AuthorizedMember, Member};
use river_core::room_state::ChatRoomStateV1Delta;

const NOW: u64 = 1_800_000_000_123;
fn sk(n: u8) -> SigningKey {
    SigningKey::from_bytes(&[n; 32])
}
fn let_in(owner: &SigningKey, by: &SigningKey, who: &SigningKey) -> AuthorizedMember {
    AuthorizedMember::new(Member { owner_member_id: (&owner.verifying_key()).into(), invited_by: (&by.verifying_key()).into(), member_vk: who.verifying_key() }, by)
}
fn bytes<T: serde::Serialize>(t: &T) -> Vec<u8> {
    let mut b = vec![];
    ciborium::ser::into_writer(t, &mut b).unwrap();
    b
}
fn room(owner: &SigningKey) -> Vec<u8> {
    let c = Configuration { owner_member_id: (&owner.verifying_key()).into(), ..Default::default() };
    bytes(&ChatRoomStateV1 { configuration: AuthorizedConfigurationV1::new(c, owner), ..Default::default() })
}
fn owners(o: &SigningKey) -> String {
    IdentityExport { room_owner: o.verifying_key(), signing_key: o.clone(), authorized_member: let_in(o, o, o), invite_chain: vec![], member_info: None, room_name: None, self_nickname: None, invitation_secrets: Default::default() }.to_armored_string()
}
/// As River's room program applies it, and then checks the room.
fn apply(owner: &SigningKey, state: &[u8], delta: &[u8]) -> Vec<u8> {
    use freenet_scaffold::ComposableState;
    let mut s = state_of(state).unwrap();
    let d: ChatRoomStateV1Delta = ciborium::de::from_reader(delta).unwrap();
    let p = ChatRoomParametersV1 { owner: owner.verifying_key() };
    s.apply_delta(&s.clone(), &p, &Some(d)).unwrap();
    s.verify(&s, &p).unwrap();
    bytes(&s)
}
fn done(o: &SigningKey, token: &str, state: &[u8], nick: &str, at: u64, what: Value) -> (String, Vec<u8>) {
    let (id, d) = write(token, state, nick, at, &what.to_string()).unwrap();
    let after = apply(o, state, &d);
    took(state, &after, &id).unwrap();
    (id, after)
}

/// Joined by an invite with a key the invite does not hold; said, answered, mentioned, reacted to, edited, deleted.
#[test]
fn a_room_is_joined_and_talked_in() {
    let o = sk(1);
    let own = owners(&o);
    let (_, s) = done(&o, &own, &room(&o), "Olga", NOW, json!({ "do": "say", "body": "hello" }));
    let inv = Invitation { room: o.verifying_key(), invitee_signing_key: sk(2), invitee: let_in(&o, &o, &sk(2)), room_secrets: vec![] };
    let link = format!("http://127.0.0.1/x/?invitation={}", inv.to_encoded_string().unwrap());
    assert_eq!(invite(&link).unwrap()["owner"], hex::encode(o.verifying_key().as_bytes()));
    let mine = accept(&link, &[9; 32], "Ann", &s).unwrap();
    assert_ne!(IdentityExport::from_armored_string(&mine).unwrap().signing_key.to_bytes(), sk(2).to_bytes());
    let (_, s) = done(&o, &mine, &s, "Ann", NOW + 1, json!({ "do": "join" }));

    // A clock far behind the room's newest message: still after it.
    let hello = read(&own, &s).unwrap()["messages"][0]["id"].clone();
    let (answer, s) = done(&o, &mine, &s, "Ann", NOW - 5000, json!({ "do": "say", "body": "hi @olga!", "re": hello }));
    let (_, s) = done(&o, &own, &s, "Olga", NOW + 9, json!({ "do": "react", "id": answer, "emoji": "👍", "on": true }));
    let (_, s) = done(&o, &mine, &s, "Ann", NOW + 10, json!({ "do": "edit", "id": answer, "body": "hi @olga, all" }));
    let r = read(&own, &s).unwrap();
    let last = r["messages"].as_array().unwrap().last().unwrap().clone();
    assert_eq!((&last["name"], &last["body"], &last["re"], &last["edited"], &last["me"]), (&json!("Ann"), &json!("hi @Olga, all"), &hello, &json!(true), &json!(true)));
    assert_eq!(last["quote"], json!({ "name": "Olga", "body": "hello" }));
    assert_eq!(last["reactions"], json!({ "👍": [r["me"]] }));
    assert_eq!(r["messages"][1]["kind"], "joined");
    // (Olga and Ann: the invite's own key has no name and is nobody.)
    assert_eq!(r["people"].as_array().unwrap().len(), 2);

    let (_, s) = done(&o, &own, &s, "Olga", NOW + 11, json!({ "do": "react", "id": answer, "emoji": "👍", "on": false }));
    assert_eq!(read(&own, &s).unwrap()["messages"][2]["reactions"], json!({}));
    assert!(write(&own, &s, "Olga", NOW, &json!({ "do": "delete", "id": answer }).to_string()).is_err(), "another's message");
    let (_, s) = done(&o, &mine, &s, "Ann", NOW + 12, json!({ "do": "delete", "id": answer }));
    assert_eq!(read(&own, &s).unwrap()["messages"].as_array().unwrap().len(), 2);
    assert!(write(&mine, &s, "Ann", NOW, &json!({ "do": "say", "body": "x".repeat(2000) }).to_string()).unwrap_err().contains("Too long"));
}
/// A member the room let go for silence is back with their next message, by their own name.
#[test]
fn a_member_dropped_for_silence_comes_back() {
    let o = sk(1);
    let mut e = IdentityExport::from_armored_string(&owners(&o)).unwrap();
    (e.signing_key, e.authorized_member) = (sk(3), let_in(&o, &sk(2), &sk(3)));
    e.invite_chain = vec![let_in(&o, &o, &sk(2))];
    let (_, s) = done(&o, &e.to_armored_string(), &room(&o), "Bo", NOW, json!({ "do": "say", "body": "back" }));
    let r = read(&owners(&o), &s).unwrap();
    assert_eq!(state_of(&s).unwrap().members.members.len(), 2, "with whoever let them in");
    assert_eq!((r["people"].as_array().unwrap().len(), &r["messages"][0]["name"]), (2, &json!("Bo")));
}
/// A write the room dropped, or that cost somebody's record a field, is not sent.
#[test]
fn what_the_room_did_not_take_is_seen() {
    let o = sk(1);
    let (id, s) = done(&o, &owners(&o), &room(&o), "Olga", NOW, json!({ "do": "say", "body": "x" }));
    assert!(took(&s, &room(&o), &id).is_err());
    let mut newer: ciborium::Value = ciborium::de::from_reader(&s[..]).unwrap();
    fn add(v: &mut ciborium::Value) {
        match v {
            ciborium::Value::Map(m) => {
                if m.iter().any(|(k, _)| k.as_text() == Some("preferred_nickname")) {
                    m.push((ciborium::Value::Text("newer".into()), ciborium::Value::Bool(true)));
                }
                m.iter_mut().for_each(|(_, v)| add(v));
            }
            ciborium::Value::Array(a) => a.iter_mut().for_each(add),
            _ => {}
        }
    }
    add(&mut newer);
    assert!(took(&bytes(&newer), &s, &id).unwrap_err().contains("update"));
    took(&s, &bytes(&newer), &id).unwrap();
}
/// A link stands for the key, the account and the room it was made for, and for no other of them.
#[test]
fn a_link_is_one_keys_word_for_one_account_in_one_room() {
    let (o, me) = (sk(1), "did:craftec:ann");
    let l = crate::link::link(&owners(&o), me).unwrap();
    let hex_of = |k: &SigningKey| hex::encode(k.verifying_key().as_bytes());
    let (vk, sig) = (l["vk"].as_str().unwrap(), l["sig"].as_str().unwrap());
    let ok = crate::link::linked;
    assert_eq!(vk, hex_of(&o));
    assert!(ok(&hex_of(&o), vk, me, sig));
    assert!(!ok(&hex_of(&o), vk, "did:craftec:eve", sig), "another account");
    assert!(!ok(&hex_of(&sk(2)), vk, me, sig), "another room");
    assert!(!ok(&hex_of(&o), &hex_of(&sk(2)), me, sig), "another key");
    assert!(!ok(&hex_of(&o), vk, me, "00"));
}
/// A member's name, put where somebody else mentioned them, is words: it makes no link of the other's.
#[test]
fn a_name_in_anothers_words_is_no_link() {
    let o = sk(1);
    let own = owners(&o);
    let (_, s) = done(&o, &own, &room(&o), "[Ann](https://x.example)", NOW, json!({ "do": "say", "body": "hello" }));
    let me = MemberId::from(&o.verifying_key());
    let body = format!("ask {}", river_core::mention::encode_mention(me, "Ann"));
    let (_, s) = done(&o, &own, &s, "", NOW + 1, json!({ "do": "say", "body": body }));
    assert_eq!(read(&own, &s).unwrap()["messages"][1]["body"], "ask @Annhttps://x.example");
}
