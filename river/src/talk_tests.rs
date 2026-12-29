use super::talk::*;
use super::*;
use ed25519_dalek::SigningKey;
use river_core::invitation::Invitation;
use river_core::room_state::configuration::{AuthorizedConfigurationV1, Configuration};
use river_core::room_state::member::{AuthorizedMember, Member};
use river_core::room_state::ChatRoomStateV1Delta;

pub(super) const NOW: u64 = 1_800_000_000_123;
pub(super) fn sk(n: u8) -> SigningKey {
    SigningKey::from_bytes(&[n; 32])
}
fn let_in(owner: &SigningKey, by: &SigningKey, who: &SigningKey) -> AuthorizedMember {
    AuthorizedMember::new(Member { owner_member_id: (&owner.verifying_key()).into(), invited_by: (&by.verifying_key()).into(), member_vk: who.verifying_key() }, by)
}
pub(super) fn bytes<T: serde::Serialize>(t: &T) -> Vec<u8> {
    let mut b = vec![];
    ciborium::ser::into_writer(t, &mut b).unwrap();
    b
}
pub(super) fn room(owner: &SigningKey) -> Vec<u8> {
    let c = Configuration { owner_member_id: (&owner.verifying_key()).into(), ..Default::default() };
    bytes(&ChatRoomStateV1 { configuration: AuthorizedConfigurationV1::new(c, owner), ..Default::default() })
}
pub(super) fn owners(o: &SigningKey) -> String {
    IdentityExport { room_owner: o.verifying_key(), signing_key: o.clone(), authorized_member: let_in(o, o, o), invite_chain: vec![], member_info: None, room_name: None, self_nickname: None, invitation_secrets: Default::default() }.to_armored_string()
}
/// As River's room program applies it, and then checks the room.
pub(super) fn apply(owner: &SigningKey, state: &[u8], delta: &[u8]) -> Vec<u8> {
    use freenet_scaffold::ComposableState;
    let mut s = state_of(state).unwrap();
    let d: ChatRoomStateV1Delta = ciborium::de::from_reader(delta).unwrap();
    let p = ChatRoomParametersV1 { owner: owner.verifying_key() };
    s.apply_delta(&s.clone(), &p, &Some(d)).unwrap();
    s.verify(&s, &p).unwrap();
    bytes(&s)
}
pub(super) fn done(o: &SigningKey, token: &str, state: &[u8], nick: &str, at: u64, what: Value) -> (String, Vec<u8>) {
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

/// A PRIVATE room, its owner's record in it, at its first key.
fn private_room(o: &SigningKey) -> Vec<u8> {
    use river_core::room_state::privacy::{PrivacyMode, RoomDisplayMetadata};
    let c = Configuration {
        owner_member_id: (&o.verifying_key()).into(),
        privacy_mode: PrivacyMode::Private,
        display: RoomDisplayMetadata { name: river_core::ecies::seal_bytes(b"Den", &[7; 32], 0), description: None },
        ..Default::default()
    };
    let info = river_core::room_state::member_info::MemberInfo { member_id: (&o.verifying_key()).into(), version: 0, preferred_nickname: river_core::ecies::seal_bytes(b"Olga", &[7; 32], 0), deputies: vec![], kem_public_key: river_core::pq_kem::published_kem_public_key(o) };
    let mut s = ChatRoomStateV1 { configuration: AuthorizedConfigurationV1::new(c, o), ..Default::default() };
    s.member_info.member_info.push(river_core::room_state::member_info::AuthorizedMemberInfo::new_with_member_key(info, o));
    rotated(o, &bytes(&s), 0, [7; 32], &[])
}
/// As its owner's River changes the room's key, for all but `without`.
fn rotated(o: &SigningKey, state: &[u8], version: u32, key: [u8; 32], without: &[&SigningKey]) -> Vec<u8> {
    use river_core::room_state::privacy::RoomCipherSpec;
    use river_core::room_state::secret::{AuthorizedSecretVersionRecord, SecretVersionRecordV1, SecretsDelta};
    let s = state_of(state).unwrap();
    let d = river_core::pq_secrets::owner_distribution(o, &s, Some((version, &key)), &without.iter().map(|k| (&k.verifying_key()).into()).collect());
    let record = SecretVersionRecordV1 { version, cipher_spec: RoomCipherSpec::Aes256Gcm, created_at: river_core::SignedTime::new(NOW / 1000, 0).unwrap() };
    let secrets = SecretsDelta { current_version: Some(version), new_versions: vec![AuthorizedSecretVersionRecord::new(record, o)], new_encrypted_secrets: vec![], new_member_key_wraps: d.wraps, new_encrypted_secrets_v2: d.blobs };
    apply(o, state, &bytes(&ChatRoomStateV1Delta { secrets: Some(secrets), ..Default::default() }))
}
fn invited(o: &SigningKey, guest: &SigningKey, room_secrets: Vec<(u32, [u8; 32])>) -> String {
    Invitation { room: o.verifying_key(), invitee_signing_key: guest.clone(), invitee: let_in(o, o, guest), room_secrets }.to_encoded_string().unwrap()
}
fn has(state: &[u8], words: &str) -> bool {
    // (River writes bytes as a list of numbers, each with its mark before it.)
    let list: Vec<u8> = words.bytes().flat_map(|b| [0x18, b]).collect();
    [words.as_bytes(), &list].iter().any(|w| state.windows(w.len()).any(|x| x == *w))
}

/// Joined, talked in, its key changed without somebody: nothing of it in the open, and each reads what was for them.
#[test]
fn a_private_room_is_talked_in_and_outlives_its_key() {
    let o = sk(1);
    let own = owners(&o);
    let (hello, s) = done(&o, &own, &private_room(&o), "Olga", NOW, json!({ "do": "say", "body": "secret hello" }));
    assert!(accept(&invited(&o, &sk(2), vec![]), &[9; 32], "Ann", &s).is_err());
    let ann = accept(&invited(&o, &sk(2), vec![(0, [7; 32])]), &[9; 32], "Annabel", &s).unwrap();
    assert_eq!(IdentityExport::from_armored_string(&ann).unwrap().room_name.as_deref(), Some("Den"));
    let (_, s) = done(&o, &ann, &s, "Annabel", NOW + 1, json!({ "do": "join" }));
    let (said, s) = done(&o, &ann, &s, "Annabel", NOW + 2, json!({ "do": "say", "body": "hidden answer @olga", "re": hello }));
    let (_, s) = done(&o, &ann, &s, "Annabel", NOW + 3, json!({ "do": "edit", "id": said, "body": "hidden change" }));
    let (_, s) = done(&o, &own, &s, "Olga", NOW + 4, json!({ "do": "react", "id": said, "emoji": "👍", "on": true }));
    let bob = accept(&invited(&o, &sk(3), vec![(0, [7; 32])]), &[8; 32], "Bob", &s).unwrap();
    let (_, s) = done(&o, &bob, &s, "Bob", NOW + 5, json!({ "do": "say", "body": "bob was here" }));
    assert!(has(&done(&o, &own, &room(&o), "Olga", NOW, json!({ "do": "say", "body": "secret hello" })).1, "secret hello"), "seen where it is in the open");
    for w in ["secret hello", "hidden answer", "hidden change", "Annabel", "Olga", "👍"] {
        assert!(!has(&s, w), "{w} in the open");
    }
    let r = read(&own, &s).unwrap();
    let m = &r["messages"][2];
    assert_eq!((&m["name"], &m["body"], &m["quote"]["body"], &m["edited"], &m["reactions"]["👍"]), (&json!("Annabel"), &json!("hidden change"), &json!("secret hello"), &json!(true), &json!([r["me"]])));
    assert_eq!((&r["keyed"], r["people"].as_array().unwrap().len()), (&json!(true), 3));

    // The key changed, not given to Bob: what is written now he cannot read, nor write.
    let s = rotated(&o, &s, 1, [5; 32], &[&SigningKey::from_bytes(&[8; 32])]);
    let (_, s) = done(&o, &ann, &s, "Annabel", NOW + 6, json!({ "do": "say", "body": "after the change" }));
    let last = |t: &str| read(t, &s).unwrap()["messages"].as_array().unwrap().last().unwrap().clone();
    assert_eq!(last(&own)["body"], "after the change");
    assert_eq!(read(&ann, &s).unwrap()["messages"][0]["body"], "secret hello", "what came before the change");
    assert_eq!((&last(&bob)["kind"], &last(&bob)["body"], &read(&bob, &s).unwrap()["keyed"]), (&json!("sealed"), &json!(null), &json!(false)));
    assert!(write(&bob, &s, "Bob", NOW + 7, r#"{"do":"say","body":"x"}"#).unwrap_err().contains("new key"));

    // Joined with an invite from before the change: a stand-in for the name, then the name once the owner gave the key.
    let cy = accept(&invited(&o, &sk(4), vec![(0, [7; 32])]), &[6; 32], "Cyril", &s).unwrap();
    let (_, s) = done(&o, &cy, &s, "Cyril", NOW + 8, json!({ "do": "join" }));
    assert_eq!((look(&cy, &s).unwrap()["nick"].clone(), read(&cy, &s).unwrap()["keyed"].clone()), (json!(null), json!(false)));
    assert!(mend(&cy, &s, "Cyril", NOW + 9).unwrap().is_none());
    let s = rotated(&o, &s, 1, [5; 32], &[&SigningKey::from_bytes(&[8; 32])]);
    let (id, d) = mend(&cy, &s, "Cyril", NOW + 9).unwrap().unwrap();
    let after = apply(&o, &s, &d);
    took(&s, &after, &id).unwrap();
    assert_eq!((look(&cy, &after).unwrap()["nick"].clone(), read(&cy, &after).unwrap()["keyed"].clone()), (json!("Cyril"), json!(true)));
    assert!(mend(&cy, &after, "Cyril", NOW + 9).unwrap().is_none(), "once");
}
/// One member to another: opened by the receiver alone, taken out by them alone; an invite in one is found.
#[test]
fn a_direct_message_is_for_one() {
    let o = sk(1);
    let own = owners(&o);
    let (_, s) = done(&o, &own, &room(&o), "Olga", NOW, json!({ "do": "say", "body": "hello" }));
    let ann = accept(&invited(&o, &sk(2), vec![]), &[9; 32], "Ann", &s).unwrap();
    let (_, s) = done(&o, &ann, &s, "Ann", NOW + 1, json!({ "do": "join" }));
    let (me, her) = (read(&own, &s).unwrap()["me"].clone(), read(&ann, &s).unwrap()["me"].clone());
    let (one, s) = done(&o, &own, &s, "Olga", NOW + 2, json!({ "do": "direct", "to": her, "body": "psst" }));
    let (two, s) = done(&o, &ann, &s, "Ann", NOW + 3, json!({ "do": "direct", "to": me, "body": "yes?" }));
    assert!(!has(&s, "psst") && one.starts_with("direct:"));
    let list = |t: &str, had: &[String]| crate::direct::read(t, &s, had).unwrap();
    let (a, b) = (list(&ann, &[]), list(&own, &[]));
    assert_eq!((&a[0]["id"], &a[0]["body"], &a[0]["mine"], &a[0]["with"], &a[0]["name"]), (&json!(one), &json!("psst"), &json!(false), &me, &json!("Olga")));
    assert_eq!((&b[0]["body"], &b[0]["mine"], &b[1]["body"], &b[1]["id"]), (&json!(null), &json!(true), &json!("yes?"), &json!(two)), "one's own is not opened");
    assert_eq!(list(&ann, &[one.clone()])[0]["body"], json!(null), "not opened twice");
    assert!(write(&own, &s, "Olga", NOW + 4, &json!({ "do": "direct", "to": me, "body": "x" }).to_string()).is_err(), "to oneself");
    assert!(write(&own, &s, "Olga", NOW + 4, &json!({ "do": "direct", "to": her, "body": "x".repeat(40000) }).to_string()).unwrap_err().contains("Too long"));
    assert!(write(&own, &s, "Olga", NOW + 4, &json!({ "do": "forget", "id": one }).to_string()).is_err(), "only its receiver takes it out");
    let (gone, s) = done(&o, &ann, &s, "Ann", NOW + 5, json!({ "do": "forget", "id": one }));
    assert_eq!((gone.starts_with("forgotten:"), crate::direct::read(&own, &s, &[]).unwrap().as_array().unwrap().len()), (true, 1));
}

/// A room made here, public and private: joined by its invite, somebody removed with whoever they let in, the key changed at
/// once, and given to who comes later.
#[test]
fn a_room_is_made_and_run() {
    use crate::run::{create, invite as guest};
    for private in [false, true] {
        let (own, s) = create(&[1; 32], "Den", "Olga", private, NOW).unwrap();
        let o = sk(1);
        let s = apply(&o, &s, &bytes(&ChatRoomStateV1Delta::default()));
        assert_eq!((look(&own, &s).unwrap()["name"].clone(), look(&own, &s).unwrap()["private"].clone(), has(&s, "Olga")), (json!("Den"), json!(private), !private));
        assert!(mend(&own, &s, "Olga", NOW).unwrap().is_none());
        let joined = |s: &[u8], by: &str, seed: u8, name: &str, at: u64| {
            let t = accept(&guest(by, s, &[seed + 100; 32]).unwrap(), &[seed; 32], name, s).unwrap();
            let (_, s) = done(&o, &t, s, name, at, json!({ "do": "join" }));
            (t, s)
        };
        let (ann, s) = joined(&s, &own, 11, "Ann", NOW + 1);
        let (bob, s) = joined(&s, &ann, 12, "Bob", NOW + 2);
        let (cy, s) = joined(&s, &own, 13, "Cy", NOW + 3);
        let id = |t: &str| IdentityExport::from_armored_string(t).map(|e| river_core::mention::member_id_to_hex((&e.signing_key.verifying_key()).into())).unwrap();
        let may = |t: &str, who: &str| read(t, &s).unwrap()["people"].as_array().unwrap().iter().find(|p| p["id"] == id(who)).unwrap()["mayRemove"] == json!(true);
        assert_eq!((may(&own, &cy), may(&ann, &bob), may(&ann, &cy), may(&cy, &own), may(&own, &own)), (true, true, false, false, false));
        assert!(write(&cy, &s, "Cy", NOW + 4, &json!({ "do": "out", "id": id(&ann) }).to_string()).is_err());

        // A deputy, named by the owner and by nobody else over everybody; and a name changed, the rest of the record kept.
        let people = |t: &str, s: &[u8]| read(t, s).unwrap()["people"].as_array().unwrap().iter().map(|p| (p["name"].as_str().unwrap().to_string(), p["deputy"] == true, p["mayRemove"] == true)).collect::<Vec<_>>();
        let row = |n: &str, d: bool, r: bool| (n.to_string(), d, r);
        assert!(write(&cy, &s, "Cy", NOW + 4, &json!({ "do": "deputy", "id": id(&ann), "on": true }).to_string()).is_err());
        let (_, named) = done(&o, &own, &s, "Olga", NOW + 4, json!({ "do": "deputy", "id": id(&cy), "on": true }));
        let (_, named) = done(&o, &own, &named, "Olga", NOW + 4, json!({ "do": "name", "name": "Olga R" }));
        let (_, named) = done(&o, &cy, &named, "Cy", NOW + 4, json!({ "do": "name", "name": "Cyril" }));
        assert_eq!((people(&bob, &named)[..2].to_vec(), has(&named, "Cyril")), (vec![row("Olga R", false, false), row("Cyril", true, false)], !private));
        assert_eq!(people(&cy, &named).iter().filter(|p| p.2).count(), 2);
        let (_, back) = done(&o, &own, &named, "Olga R", NOW + 4, json!({ "do": "deputy", "id": id(&cy), "on": false }));
        assert!(people(&cy, &back).iter().all(|p| !p.1 && !p.2));
        // (One Ann names is a deputy to whom she let in, not to others.)
        let (_, anns) = done(&o, &ann, &s, "Ann", NOW + 4, json!({ "do": "deputy", "id": id(&cy), "on": true }));
        assert_eq!([&own, &ann, &bob].map(|t| people(t, &anns).iter().any(|p| p.1)), [false, true, true]);

        // Ann out, and Bob, whom she let in.
        let (said, s) = done(&o, &own, &s, "Olga", NOW + 5, json!({ "do": "out", "id": id(&ann) }));
        assert!(said.ends_with(if private { ":1" } else { ":0" }));
        assert_eq!((look(&ann, &s).unwrap()["out"].clone(), read(&own, &s).unwrap()["people"].as_array().unwrap().len()), (json!(true), 2));
        let (_, s) = done(&o, &cy, &s, "Cy", NOW + 6, json!({ "do": "say", "body": "without them" }));
        let last = |t: &str| read(t, &s).unwrap()["messages"].as_array().unwrap().last().unwrap()["body"].clone();
        assert_eq!((last(&own), last(&ann) == json!(null), last(&bob) == json!(null)), (json!("without them"), private, private));
        assert!(write(&ann, &s, "Ann", NOW + 7, r#"{"do":"say","body":"x"}"#).map(|(id, d)| took(&s, &apply(&o, &s, &d), &id)).is_err() || !private);
        assert!(mend(&own, &s, "Olga", NOW + 7).unwrap().is_none(), "the key is changed once");

        // Who removes somebody they let in cannot make the key: the owner does, when they look.
        let (dan, s) = joined(&s, &cy, 14, "Dan", NOW + 8);
        let (_, s) = done(&o, &cy, &s, "Cy", NOW + 9, json!({ "do": "out", "id": id(&dan) }));
        let s = if private {
            let (id, d) = mend(&own, &s, "Olga", NOW + 10).unwrap().unwrap();
            let after = apply(&o, &s, &d);
            took(&s, &after, &id).unwrap();
            assert_eq!(state_of(&after).unwrap().secrets.current_version, 2);
            assert!(read(&dan, &after).unwrap()["keyed"] == json!(false) && read(&cy, &after).unwrap()["keyed"] == json!(true));
            after
        } else {
            s
        };
        assert!(mend(&own, &s, "Olga", NOW + 11).unwrap().is_none());

        // Its settings: the owner's.
        assert!(write(&cy, &s, "Cy", NOW, r#"{"do":"set","name":"Mine"}"#).is_err());
        assert!(write(&own, &s, "Olga", NOW, r#"{"do":"set","members":0}"#).is_err());
        let (_, s) = done(&o, &own, &s, "Olga", NOW + 12, json!({ "do": "set", "name": "Lair", "description": "for us", "members": 20 }));
        let a = &read(&cy, &s).unwrap()["about"];
        assert_eq!((&a["name"], &a["description"], &a["members"], &a["messages"], has(&s, "Lair")), (&json!("Lair"), &json!("for us"), &json!(20), &json!(100), !private));
        // An invite sent in a direct message.
        let code = guest(&own, &s, &[77; 32]).unwrap();
        let (_, s) = done(&o, &own, &s, "Olga", NOW + 13, json!({ "do": "direct", "to": id(&cy), "body": "come", "invite": code }));
        let m = crate::direct::read(&cy, &s, &[]).unwrap();
        assert_eq!((&m[0]["body"], &m[0]["invite"]), (&json!("come"), &json!(code)));
    }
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
/// Whoever's name reads as the owner's or a deputy's is marked, and they themselves are not.
#[test]
fn a_name_like_the_owners_is_marked() {
    let o = sk(1);
    let own = owners(&o);
    let joined = |s: &[u8], by: &str, seed: u8, name: &str, at: u64| {
        let t = accept(&run::invite(by, s, &[seed + 100; 32]).unwrap(), &[seed; 32], name, s).unwrap();
        let (_, s) = done(&o, &t, s, name, at, json!({ "do": "join" }));
        (t, s)
    };
    let (ann, s) = joined(&room(&o), &own, 11, "Ann", NOW + 1);
    let (bob, s) = joined(&s, &own, 12, "\u{41e}lga", NOW + 2);
    let (_, s) = joined(&s, &own, 13, "ANN", NOW + 3);
    let (_, s) = done(&o, &own, &s, "Olga", NOW + 4, json!({ "do": "name", "name": "Olga" }));
    let marks = |t: &str, s: &[u8]| -> Vec<(String, Value)> {
        let mut v: Vec<_> = read(t, s).unwrap()["people"].as_array().unwrap().iter().map(|p| (p["name"].as_str().unwrap().to_string(), p["like"].clone())).collect();
        v.sort_by(|a, b| a.0.cmp(&b.0));
        v
    };
    let named = |a: [(&str, Value); 4]| a.map(|(n, l)| (n.to_string(), l)).to_vec();
    assert_eq!(marks(&bob, &s), named([("ANN", json!(null)), ("Ann", json!(null)), ("Olga", json!(null)), ("\u{41e}lga", json!("owner"))]));
    let id = read(&ann, &s).unwrap()["me"].clone();
    let (_, s) = done(&o, &own, &s, "Olga", NOW + 5, json!({ "do": "deputy", "id": id, "on": true }));
    assert_eq!(marks(&bob, &s)[..2], named([("ANN", json!("deputy")), ("Ann", json!(null)), ("", json!(null)), ("", json!(null))])[..2]);
}
