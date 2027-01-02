//! FINDING PUBLIC ROOMS: what River's "Discover rooms" shows, a list Atlas (Freenet's directory) keeps and signs. Where the list
//! is comes from Atlas's signed pointer; the list's every record is checked under Atlas's key (`atlas`, River's own reader).

use super::activity::{activity_label, most_active_first};
use super::atlas::{search, Availability, IndexParams, IndexState, RoomFilter, RoomHit, TextSource};
use super::{b32, key};
use freenet_migrate::pointer::{pointer_contract_id, pointer_params, PointerRecord};
use freenet_migrate::contract_id_from_code_hash;
use serde_json::{json, Value};

const ATLAS: &str = "430b530d2089c82db23df0b6f01e3f7d04069714ad8ee48e3732280f6f31e9f8";
const POINTER: &[u8] = b"atlas.index-contract";

fn params(atlas: &str) -> Result<IndexParams, String> {
    Ok(IndexParams { root_vk: key(&b32(atlas)?)?, slug: "default".into() })
}
/// WHERE ATLAS SAYS its list is: the pointer contract's address.
pub fn pointer() -> Result<String, String> {
    let id = pointer_contract_id(&key(&b32(ATLAS)?)?, POINTER).map_err(|e| e.to_string())?;
    Ok(hex::encode(id.as_bytes()))
}
/// THE LIST's ADDRESS, from the pointer's record, its signature checked; `None`: withdrawn.
pub fn at(record: &[u8]) -> Result<Option<String>, String> {
    let atlas = key(&b32(ATLAS)?)?;
    let p = PointerRecord::decode(record).map_err(|e| e.to_string())?;
    p.verify(&pointer_params(&atlas, POINTER).map_err(|e| e.to_string())?, &atlas).map_err(|e| e.to_string())?;
    let list = params(ATLAS)?.to_bytes();
    Ok((!p.is_tombstone()).then(|| hex::encode(contract_id_from_code_hash(&p.code_hash, &list.into()).as_bytes())))
}
/// THE ROOMS on it at `now` (Unix seconds): the ones Atlas features first, then the most active, the ones it could not reach
/// last, as River lists them; `active`: how active, in words, where Atlas measured it lately; `hidden`: there are some, but none Atlas says is fit for everyone.
pub fn listed(state: &[u8], now: u64) -> Result<Value, String> {
    read(state, &params(ATLAS)?, now)
}
pub(super) fn read(state: &[u8], p: &IndexParams, now: u64) -> Result<Value, String> {
    let s = IndexState::decode(state)?;
    s.verify(p)?;
    let mut hits = search(&s, &RoomFilter::default());
    let gone = |h: &RoomHit| h.availability == Availability::Unreachable;
    hits.sort_by(|a, b| b.featured.cmp(&a.featured).then(gone(a).cmp(&gone(b))).then_with(|| most_active_first(a.activity.as_ref(), b.activity.as_ref(), now)));
    let hidden = hits.is_empty() && !search(&s, &RoomFilter { safe_search: false, ..Default::default() }).is_empty();
    let rooms: Vec<Value> = hits
        .iter()
        .filter_map(|h| {
            let owner = super::open::address(&h.owner_key).ok()?;
            // (Who wrote the words: never the room's owner.)
            let by = match h.snippet_source {
                Some(TextSource::Curator) => "Atlas",
                Some(TextSource::Llm) => "Atlas, automatically",
                None => "",
            };
            Some(json!({ "owner": owner, "name": super::line(&h.title), "words": h.snippet, "by": by, "tags": h.tags, "active": activity_label(h.activity.as_ref(), now), "live": h.availability == Availability::Live }))
        })
        .collect();
    Ok(json!({ "rooms": rooms, "hidden": hidden }))
}
