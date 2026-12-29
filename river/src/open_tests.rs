use super::open::*;
use super::talk::{read, write};
use super::talk_tests::{apply, done, owners, room, sk, NOW};
use super::{identity, look, talk};
use serde_json::{json, Value};

fn worked(token: &str, s: &[u8]) -> u64 {
    let mut w = Work::new(token, s).unwrap();
    std::iter::from_fn(|| Some(w.step(10_000))).flatten().next().unwrap()
}
fn who(r: &Value, name: &str) -> Value {
    r["people"].as_array().unwrap().iter().find(|p| p["name"] == name).cloned().unwrap_or(Value::Null)
}

/// Opened by its owner; a stranger comes in with work alone, is accepted, and is then a member like any other, by the same key.
#[test]
fn a_stranger_comes_in_and_is_accepted() {
    let (o, seed) = (sk(1), [7u8; 32]);
    let own = owners(&o);
    let hex = hex::encode(o.verifying_key().as_bytes());
    let (_, shut) = done(&o, &own, &room(&o), "Olga", NOW, json!({ "do": "say", "body": "hello" }));
    assert!(newcomer(&hex, &seed, "Ann", &shut).unwrap_err().contains("invite"));
    let (_, s) = done(&o, &own, &shut, "Olga", NOW, json!({ "do": "set", "open": true, "epoch": 77 }));
    assert_eq!((look(&own, &s).unwrap()["open"].clone(), look(&own, &shut).unwrap()["open"].clone()), (json!(true), json!(false)));

    let b58 = bs58::encode(o.verifying_key().as_bytes()).into_string();
    for t in [b58.clone(), format!("https://freenet.org/open#raAq/?room={b58}"), format!("http://127.0.0.1:7509/x/?room={b58}&a=1")] {
        assert_eq!(address(&t).unwrap(), hex);
    }
    assert!(address("https://example.org/").is_err() && address("https://freenet.org/open#raAq/?room=8chars12").is_err());

    // Looked at from outside, whether anyone can join or not; asked to be listed only while they can.
    for room in [&shut, &s] {
        let eye = onlooker(&hex, &[8; 32], room).unwrap();
        assert_eq!((read(&eye, room).unwrap()["messages"][0]["body"].clone(), read(&eye, room).unwrap()["here"].clone()), (json!("hello"), json!(false)));
    }
    assert!(write(&own, &shut, "Olga", NOW, r#"{"do":"set","listed":true}"#).is_err());
    let (_, l) = done(&o, &own, &s, "Olga", NOW + 1, json!({ "do": "set", "listed": true }));
    assert_eq!((read(&own, &l).unwrap()["about"]["listed"].clone(), read(&own, &s).unwrap()["about"]["listed"].clone()), (json!(true), json!(false)));

    let ann = newcomer(&hex, &seed, "Ann", &s).unwrap();
    assert_eq!(identity(&ann).unwrap()["guest"], true);
    assert_eq!(stand(&ann, &s, None, NOW).unwrap(), "work");
    // (Read before a word is said, and nothing changed by that.)
    let r = read(&ann, &s).unwrap();
    assert_eq!((&r["here"], &r["guest"], &r["messages"][0]["body"]), (&json!(false), &json!(true), &json!("hello")));
    assert!(talk::mend(&ann, &s, "Ann", NOW).unwrap().is_none());
    assert!(write(&ann, &s, "Ann", NOW, r#"{"do":"say","body":"hi"}"#).is_err(), "without the work");
    let n = worked(&ann, &s);
    assert_eq!(stand(&ann, &s, Some(n), NOW).unwrap(), "in");
    let (_, s1) = done(&o, &ann, &s, "Ann", NOW + 1, json!({ "do": "say", "body": "hi", "nonce": n }));
    let r = read(&own, &s1).unwrap();
    let a = who(&r, "Ann");
    assert_eq!((&a["newcomer"], &a["mayAccept"], &a["mayRemove"], &a["kem"]), (&json!(true), &json!(true), &json!(true), &json!(false)));
    assert_eq!(read(&ann, &s1).unwrap()["people"].as_array().unwrap().iter().filter(|p| p["mayAccept"] == true || p["mayRemove"] == true).count(), 0);
    // Two of a newcomer's messages stay.
    let (_, s2) = done(&o, &ann, &s1, "Ann", NOW + 2, json!({ "do": "say", "body": "two", "nonce": n }));
    let (_, s2) = done(&o, &ann, &s2, "Ann", NOW + 3, json!({ "do": "say", "body": "three", "nonce": n }));
    let said: Vec<_> = read(&own, &s2).unwrap()["messages"].as_array().unwrap().iter().map(|m| m["body"].clone()).collect();
    assert_eq!(said, ["hello", "two", "three"]);

    assert_eq!(settled(&ann, &s2).unwrap(), None);
    let (_, s3) = done(&o, &own, &s2, "Olga", NOW + 4, json!({ "do": "accept", "id": a["id"] }));
    let full = settled(&ann, &s3).unwrap().unwrap();
    let it = identity(&full).unwrap();
    assert_eq!((&it["guest"], &it["me"], &it["nick"]), (&Value::Null, &identity(&ann).unwrap()["me"], &json!("Ann")));
    assert_eq!(settled(&full, &s3).unwrap(), None);
    let (_, s4) = done(&o, &full, &s3, "Ann", NOW + 5, json!({ "do": "say", "body": "four" }));
    let r = read(&own, &s4).unwrap();
    assert_eq!((&who(&r, "Ann")["newcomer"], r["messages"].as_array().unwrap().len()), (&Value::Null, 4));
    // The token before still writes, till it is replaced.
    done(&o, &ann, &s3, "Ann", NOW + 5, json!({ "do": "say", "body": "four", "nonce": n }));
}

/// Banned: out, with what they wrote, and not in again. New work asked: done again. Closed: no newcomers.
#[test]
fn a_newcomer_is_banned_and_a_room_closed() {
    let o = sk(1);
    let own = owners(&o);
    let hex = hex::encode(o.verifying_key().as_bytes());
    let (_, s) = done(&o, &own, &room(&o), "Olga", NOW, json!({ "do": "set", "open": true, "epoch": 1 }));
    let ann = newcomer(&hex, &[7; 32], "Ann", &s).unwrap();
    let n = worked(&ann, &s);
    let (_, s1) = done(&o, &ann, &s, "Ann", NOW + 1, json!({ "do": "say", "body": "spam", "nonce": n }));
    let id = who(&read(&own, &s1).unwrap(), "Ann")["id"].clone();
    let (_, s2) = done(&o, &own, &s1, "Olga", NOW + 2, json!({ "do": "out", "id": id }));
    let r = read(&own, &s2).unwrap();
    assert_eq!((who(&r, "Ann"), r["messages"].as_array().unwrap().len()), (Value::Null, 0));
    assert_eq!(look(&ann, &s2).unwrap()["out"], true);
    assert!(stand(&ann, &s2, Some(n), NOW + 3).is_err());
    // Her work sent again, past our own check, is not taken by the room, nor is work done for another room.
    let (_, again) = write(&ann, &s, "Ann", NOW + 4, &json!({ "do": "say", "body": "spam again", "nonce": n }).to_string()).unwrap();
    let r = read(&own, &apply(&o, &s2, &again)).unwrap();
    assert_eq!((who(&r, "Ann"), r["messages"].as_array().unwrap().len()), (Value::Null, 0));
    let other = sk(5);
    let (_, t) = done(&other, &owners(&other), &room(&other), "Otto", NOW, json!({ "do": "set", "open": true, "epoch": 1 }));
    let ann_there = newcomer(&hex::encode(other.verifying_key().as_bytes()), &[7; 32], "Ann", &t).unwrap();
    assert_eq!(stand(&ann_there, &t, Some(n), NOW + 4).unwrap(), "work");

    let (_, shut) = done(&o, &own, &s1, "Olga", NOW + 2, json!({ "do": "set", "open": false, "epoch": 0 }));
    assert_eq!(read(&own, &shut).unwrap()["messages"].as_array().unwrap().len(), 0);
    assert!(stand(&ann, &shut, Some(n), NOW + 3).unwrap_err().contains("invite"));
    let (_, again) = done(&o, &own, &shut, "Olga", NOW + 4, json!({ "do": "set", "open": true, "epoch": 2 }));
    assert_eq!(stand(&ann, &again, Some(n), NOW + 5).unwrap(), "work");
}
