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
    let r = read(&state, &p).unwrap();
    let want = g["scenarios"].as_array().unwrap().iter().find(|s| s["filter"]["safe_search"] != false && s["filter"]["query"].is_null() && s["filter"]["tags"].as_array().is_none_or(|t| t.is_empty()) && s["filter"]["only_live"] != true).unwrap();
    let names: Vec<&str> = r["rooms"].as_array().unwrap().iter().map(|h| h["name"].as_str().unwrap()).collect();
    assert_eq!(names, want["hits"].as_array().unwrap().iter().map(|h| h["title"].as_str().unwrap()).collect::<Vec<_>>());
    assert_eq!((names[0], &r["hidden"]), ("Freenet Official", &Value::Bool(false)));
    assert!(listed(&state).is_err(), "not signed by Atlas");
    let mut bad = state.clone();
    *bad.last_mut().unwrap() ^= 1;
    assert!(read(&bad, &p).is_err());
    assert_eq!(pointer().unwrap().len(), 64);
    assert!(at(&[0; 100]).is_err());
}
