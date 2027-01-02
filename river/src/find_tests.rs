use super::atlas::IndexParams;
use super::find::*;
use serde_json::Value;

/// A list made by Atlas's own code (River's test data, keys of its own): read, in its order; a changed one refused.
#[test]
fn atlas_list_is_read_and_checked() {
    let g: Value = serde_json::from_str(include_str!("../testdata/atlas_index_golden.json")).unwrap();
    let hex = |k: &str| hex::decode(g[k].as_str().unwrap()).unwrap();
    let p = IndexParams { root_vk: super::key(&hex("root_vk_hex").try_into().unwrap()).unwrap(), slug: g["slug"].as_str().unwrap().into() };
    let state = hex("state_hex");
    let r = read(&state, &p, 0).unwrap();
    let want = g["scenarios"].as_array().unwrap().iter().find(|s| s["filter"]["safe_search"] != false && s["filter"]["query"].is_null() && s["filter"]["tags"].as_array().is_none_or(|t| t.is_empty()) && s["filter"]["only_live"] != true).unwrap();
    let names: Vec<&str> = r["rooms"].as_array().unwrap().iter().map(|h| h["name"].as_str().unwrap()).collect();
    assert_eq!(names, want["hits"].as_array().unwrap().iter().map(|h| h["title"].as_str().unwrap()).collect::<Vec<_>>());
    assert_eq!((names[0], &r["hidden"]), ("Freenet Official", &Value::Bool(false)));
    assert!(listed(&state, 0).is_err(), "not signed by Atlas");
    let mut bad = state.clone();
    *bad.last_mut().unwrap() ^= 1;
    assert!(read(&bad, &p, 0).is_err());
    assert_eq!(pointer().unwrap().len(), 64);
    assert!(at(&[0; 100]).is_err());
}
/// How active a room is, in River's words, and the most active first: one measured long ago says nothing, and stands above a
/// quiet one.
#[test]
fn the_most_active_come_first() {
    use super::activity::*;
    let (now, day) = (1_800_000_000u64, 86_400);
    let at = |ago: u64, people: u32| Activity::decode(&format!("{now}.{}.{people}", now - ago));
    let says = |a: Option<Activity>, now| activity_label(a.as_ref(), now);
    assert_eq!(says(at(60, 27), now).unwrap(), "Active today · 20+ people this week");
    assert_eq!(says(at(3 * day, 1), now).unwrap(), "Active this week");
    assert_eq!(says(at(60 * day, 0), now).unwrap(), "No recent messages");
    assert_eq!((says(at(60, 27), now + 3 * day), says(None, now), Activity::decode("5.6.1")), (None, None, None));
    let order = [at(60, 20), at(3600, 2), at(3 * day, 50), None, at(10 * day, 0), at(60 * day, 0)];
    let mut got = order;
    got.reverse();
    got.sort_by(|a, b| most_active_first(a.as_ref(), b.as_ref(), now));
    assert_eq!(got, order);
}
