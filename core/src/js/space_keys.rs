//! A space's keys as rows of its tables: who adds, who reads, which step comes next.
use super::*;

/// AN ORDERED LOG's rows (`rules::ordering`, the identity delegate's too): the rows of position `n` begin with this.
#[wasm_bindgen]
pub fn ordering_position_prefix(prefix: &str, n: f64) -> String {
    craftworks_rules::ordering::position_prefix(prefix, n as u64)
}

/// …and its ENTRIES among those rows' values (JSON `[value…]`), in the one order every reader takes them
/// (`rules::ordering::order`): JSON `[value…]` — a reader takes the first valid for it.
#[wasm_bindgen]
pub fn ordering_entries(values: &str) -> String {
    let vs: Vec<String> = serde_json::from_str(values).unwrap_or_default();
    let ordered: Vec<&str> = craftworks_rules::ordering::order(vs.iter().map(|v| v.as_bytes())).into_iter().filter_map(|v| std::str::from_utf8(v).ok()).collect();
    serde_json::to_string(&ordered).unwrap_or_else(|_| "[]".into())
}

/// ON THE OWNER's BRANCH (`craftworks_rules::guards::on_branch`): `epoch` (none: not held), `owner` JSON
/// `[[epoch, fingerprint]]` newest first, `fps` JSON `{ epoch: fingerprint }` (its own, as read) — true, false, or
/// `undefined` (not known).
#[wasm_bindgen]
pub fn on_branch(epoch: Option<f64>, owner: &str, fps: &str) -> Option<bool> {
    let owner: Vec<(u64, String)> = serde_json::from_str::<Vec<(f64, String)>>(owner).unwrap_or_default().into_iter().map(|(e, f)| (e as u64, f)).collect();
    let fps: std::collections::HashMap<String, String> = serde_json::from_str(fps).unwrap_or_default();
    craftworks_rules::guards::on_branch(epoch.map(|e| e as u64), &owner, &|e| fps.get(&e.to_string()).cloned())
}
/// WHERE A DEVICE's KEYS OF A SPACE STAND (`craftworks_rules::guards::group_state`): the `group` lifecycle's event.
#[wasm_bindgen]
pub fn group_state(held: Option<f64>, owner: Option<f64>, on_branch: Option<bool>, unreadable: bool, why: bool) -> String {
    craftworks_rules::guards::group_state(held.map(|e| e as u64), owner.map(|e| e as u64), on_branch, unreadable, why).into()
}
/// Whether a device in that state enters by itself (`guards::cannot_read`).
#[wasm_bindgen]
pub fn group_cannot_read(state: &str) -> bool {
    craftworks_rules::guards::cannot_read(state)
}
/// WHETHER THIS ACCOUNT PUBLISHES an epoch's group info (`members::publishes_info` over `members::followers`, the
/// node's too): the owner always; else two followers in turn. `listed`, `in_group`: JSON DID lists.
#[wasm_bindgen]
pub fn publishes_info(me: &str, owner: &str, listed: &str, in_group: &str, epoch: f64) -> Result<bool, JsValue> {
    let l: Vec<String> = serde_json::from_str(listed).map_err(|e| JsValue::from_str(&format!("listed: {e}")))?;
    let g: Vec<String> = serde_json::from_str(in_group).map_err(|e| JsValue::from_str(&format!("in_group: {e}")))?;
    Ok(craftworks_rules::members::publishes_info(me, owner, &craftworks_rules::members::followers(&l, &g), epoch as u64))
}
/// A SALT ROW (`rules::rekey::parse_salt`, the node's too): JSON `{ s: hex, n, removals }` or undefined.
#[wasm_bindgen]
pub fn file_salt_parse(v: &str) -> Option<String> {
    craftworks_rules::rekey::parse_salt(v).map(|(s, n, removals)| json!({ "s": hex(&s), "n": n, "removals": removals }).to_string())
}
/// A KEY ROW WRITTEN (`rules::rekey::key_row_write`, the node's too): `[key, value]` for its fields (JSON).
#[wasm_bindgen]
pub fn file_key_row_write(id: &str, fields: &str, at: f64) -> Result<Vec<String>, JsValue> {
    let f = serde_json::from_str(fields).map_err(|e| err(format!("fields: {e}")))?;
    let (k, v) = craftworks_rules::rekey::key_row_write(id, &f, at as u64);
    Ok(vec![k, v])
}
/// A FILE's REFERENCE (`rules::rekey::file_ref`, the node's too): JSON.
#[wasm_bindgen]
#[allow(clippy::too_many_arguments)]
pub fn file_ref(id: &str, in_space: Option<String>, key: &[u8], root: &str, burn: &str, size: f64, name: &str, kind: &str) -> Result<String, JsValue> {
    let b = |h: &str, what: &str| craftworks_identity::unhex32(h).ok_or_else(|| err(format!("{what}: 32 bytes of hex")));
    Ok(craftworks_rules::rekey::file_ref(id, in_space.as_deref(), &b32(key)?, &b(root, "root")?, &b(burn, "burn")?, size as u64, name, kind).to_string())
}
/// A KEY ROW (`rules::rekey::parse_key_row`, the node's too): JSON of its fields with `id`, or undefined.
#[wasm_bindgen]
pub fn file_key_row(key: &str, value: &str) -> Option<String> {
    craftworks_rules::rekey::parse_key_row(key, value).map(|o| Value::Object(o).to_string())
}
/// THE FILE RE-KEY PLAN (`rules::rekey::plan`, the node's too). JSON in: `{ salt: {n, removals} | null, out: [did],
/// members: [did], gone: [did], banned: [did], rows: [{id, n, pub, app, moved}], anyone: [app], me, now }`. JSON out:
/// `{ rotate: removals | null, due: [{id, pub, rank, wait, moved}] }`.
#[wasm_bindgen]
pub fn rekey_plan(input: &str) -> Result<String, JsValue> {
    let v: Value = serde_json::from_str(input).map_err(|e| JsValue::from_str(&format!("rekey_plan: {e}")))?;
    let strs = |k: &str| -> Vec<String> { v[k].as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect()).unwrap_or_default() };
    let salt = v["salt"].as_object().map(|o| (o.get("n").and_then(Value::as_i64).unwrap_or(0), o.get("removals").and_then(Value::as_u64).unwrap_or(0) as usize));
    let rows: Vec<craftworks_rules::rekey::Row> = v["rows"].as_array().map(|a| a.iter().filter_map(|r| Some(craftworks_rules::rekey::Row { id: r["id"].as_str()?.to_string(), n: r["n"].as_i64().unwrap_or(-2), public: r["pub"].as_bool().unwrap_or(false), app: craftworks_rules::rekey::subject(r["dom"].as_str(), r["app"].as_str()), moved: r["moved"].as_u64().unwrap_or(0) })).collect()).unwrap_or_default();
    let anyone = strs("anyone");
    let p = craftworks_rules::rekey::plan(salt, &strs("out"), &strs("members"), &strs("gone"), &strs("banned"), &rows, &|app| anyone.iter().any(|a| a == app), v["me"].as_str().unwrap_or(""), v["now"].as_u64().unwrap_or(0));
    Ok(json!({ "rotate": p.rotate, "due": p.due.iter().map(|d| json!({ "id": d.id, "pub": d.public, "moved": d.moved })).collect::<Vec<_>>() }).to_string())
}
/// AN ACCOUNT's BEEKEM MEMBER from its card (`account::beekem_member`, the node's too): its DID, its data key (hex),
/// the card's `beekem` value → JSON `{ id, leaf }` (hex) or `{ why }`.
#[wasm_bindgen]
pub fn beekem_member(did: &[u8], data_key: &str, value: &str) -> String {
    let (Ok(did), Some(dk)) = (<[u8; 32]>::try_from(did), craftworks_identity::unhex32(data_key)) else { return json!({ "why": "its key log not read" }).to_string() };
    match craftworks_account::beekem_member(&did, &dk, value.as_bytes()) {
        Ok((id, leaf)) => json!({ "id": hex(&id), "leaf": hex(&leaf) }).to_string(),
        Err(why) => json!({ "why": why }).to_string(),
    }
}
/// A space's KEY OPERATIONS' rows (`members::keyop_*`, the node's too): an operation's row key (hex).
#[wasm_bindgen]
pub fn keyop_key(op: &[u8]) -> String {
    craftworks_rules::members::keyop_key(op)
}
/// A SPACE's HISTORY HANDED OVER (`rules::history`, the node's too): an inbox item's ask key — `history:<space>|<from>|
/// <below>`, each answered once — or null for an item that is not an ask.
#[wasm_bindgen]
pub fn history_ask_key(item: &str) -> Option<String> {
    let v: serde_json::Value = serde_json::from_str(item).ok()?;
    craftworks_rules::history::ask(&v).map(|a| craftworks_rules::history::done_key(&a))
}
/// …and its ANSWER (JSON), or null: the asker not a member now (`member`), or nothing held below its bound.
/// `epochs` `[[epoch, secret hex]…]` as the identity gives them; `me` the answering account; `at` ms.
#[wasm_bindgen]
pub fn history_answer(item: &str, member: bool, epochs: &str, me: &str, at: f64) -> Option<String> {
    let v: serde_json::Value = serde_json::from_str(item).ok()?;
    let a = craftworks_rules::history::ask(&v)?;
    let held: Vec<(u64, [u8; 32])> = serde_json::from_str::<Vec<(u64, String)>>(epochs)
        .ok()?
        .into_iter()
        .filter_map(|(e, s)| Some((e, unhex(&s)?.try_into().ok()?)))
        .collect();
    craftworks_rules::history::answer(&a, member, &held, me, at as u64).map(|j| j.to_string())
}
/// A MEMBER's BINDING row beside its add (#68, `members::binding_key`/`binding_member`, the node's too): its key,
/// and the member (hex) a row key names — null for a row that is not one.
#[wasm_bindgen]
pub fn binding_key(member: &[u8]) -> Result<String, JsValue> {
    Ok(craftworks_rules::members::binding_key(&b32(member)?))
}
#[wasm_bindgen]
pub fn binding_member(key: &str) -> Option<String> {
    craftworks_rules::members::binding_member(key).map(|m| hex(&m))
}
/// The DID a binding's value names (hex of its 32 bytes), whose key log is read before `beekem_bound`.
#[wasm_bindgen]
pub fn beekem_binding_did(value: &str) -> Option<String> {
    craftworks_account::beekem_binding_did(value.as_bytes()).map(|d| craftworks_account::did(&d))
}
/// Whether an operation goes in its row (else as a public file the row names).
#[wasm_bindgen]
pub fn keyop_inline(op: &[u8]) -> bool {
    craftworks_rules::members::keyop_inline(op)
}
/// A row's value: JSON `{ op: hex }` or `{ file: ref }`, or undefined (not a key operation's row).
#[wasm_bindgen]
pub fn keyop_row(value: &str) -> Option<String> {
    use craftworks_rules::members::KeyopRow;
    craftworks_rules::members::keyop_row(value).map(|r| match r {
        KeyopRow::Op(op) => json!({ "op": hex(&op) }),
        KeyopRow::File(f) => json!({ "file": f }),
    }.to_string())
}
/// A file's bytes taken as its row's operation: only when they hash to the row's key.
#[wasm_bindgen]
pub fn keyop_file_ok(key: &str, bytes: &[u8]) -> bool {
    craftworks_rules::members::keyop_file_ok(key, bytes)
}
/// AN EPOCH's DOOR ENTRIES (`members::door_entries`, the node's too): JSON items → JSON `[entry]`.
#[wasm_bindgen]
pub fn door_entries(items: &str, epoch: f64) -> String {
    let v: Vec<Value> = serde_json::from_str(items).unwrap_or_default();
    serde_json::to_string(&craftworks_rules::members::door_entries(&v, epoch as u64)).expect("a list encodes")
}
/// THE GROUP's STEPS (`rules::steps::ALL`, the node's names): JSON `[[name, quiet]…]` — the page's table built from it.
#[wasm_bindgen]
pub fn group_steps() -> String {
    serde_json::to_string(craftworks_rules::steps::ALL).expect("a list encodes")
}
/// AN ENTRY's OUTCOME (`guards::entry_outcome`, the node's too): "apply", "skip" or "defer".
#[wasm_bindgen]
pub fn guard_entry_outcome(taken: bool, whole: bool) -> String {
    format!("{:?}", craftworks_rules::guards::entry_outcome(taken, whole)).to_lowercase()
}
/// THE LIST READ WHOLE (`guards::list_whole`, the node's too): `devices` JSON `["<did>: why"…]` (listed members
/// whose devices did not read), `feeds` JSON `[[table, why]…]`, `missing` acts named and not held. `undefined`: whole.
#[wasm_bindgen]
pub fn guard_list_whole(devices: &str, feeds: &str, missing: f64) -> Result<Option<String>, JsValue> {
    let d: Vec<String> = serde_json::from_str(devices).map_err(|e| JsValue::from_str(&format!("devices: {e}")))?;
    let f: Vec<(String, String)> = serde_json::from_str(feeds).map_err(|e| JsValue::from_str(&format!("feeds: {e}")))?;
    Ok(craftworks_rules::guards::list_whole(&d, &f, missing as usize).err())
}
/// AN MLS MEMBER's CREDENTIAL read (`identity::read_credential`, its signature checked): JSON `{ did, owner, node }`
/// (the account, its owner key, the DEVICE's node key — hex), or `undefined`.
#[wasm_bindgen]
pub fn credential_parts(cred: &[u8]) -> Option<String> {
    // (`member`: the signing key it names — an account's MLS key, the same key its BeeKEM member id is.)
    craftworks_identity::read_credential(cred).map(|(did, owner, node, member)| serde_json::json!({ "did": account::did(&did), "owner": hex(&owner), "node": hex(&node), "member": hex(&member) }).to_string())
}
/// Whether an act changes who may hold a group's keys (`gov::moves_entries`): "in", "out", or undefined.
#[wasm_bindgen]
pub fn moves_entries(act: &str) -> Option<String> {
    craftworks_gov::moves_entries(act).map(|i| if i { "in" } else { "out" }.to_string())
}
/// WHOSE CARDS the keys' check needs (`gov::check_dids`, the node's too): JSON roster, the owner, JSON acts.
#[wasm_bindgen]
pub fn check_dids(roster: &str, owner: &str, acts: &str) -> Result<String, JsValue> {
    let r: Vec<String> = serde_json::from_str(roster).map_err(|e| JsValue::from_str(&format!("roster: {e}")))?;
    let a: Vec<Value> = serde_json::from_str(acts).map_err(|e| JsValue::from_str(&format!("acts: {e}")))?;
    Ok(serde_json::to_string(&craftworks_gov::check_dids(&r, owner, &a)).expect("a list encodes"))
}
/// WHOM a counted act lets in or puts out (`gov::entry_move`, the node's too): `[in?, did]`, or undefined.
#[wasm_bindgen]
pub fn entry_move(act: &str) -> Option<String> {
    let a: serde_json::Value = serde_json::from_str(act).ok()?;
    craftworks_gov::entry_move(&a).map(|(i, d)| serde_json::json!([i, d]).to_string())
}
/// AN INVITE CODE's PROOF for one DID (`gov::join_proof`): what a self-entry names in the clear.
#[wasm_bindgen]
pub fn join_proof(code: &str, did: &str) -> String {
    craftworks_gov::join_proof(code, did)
}
/// WHOSE an MLS member's credential is (`identity::read_credential`): its DID, or `undefined`.
#[wasm_bindgen]
pub fn credential_did(cred: &[u8]) -> Option<String> {
    craftworks_identity::read_credential(cred).map(|(did, ..)| account::did(&did))
}
/// THE GUARD "level reached" (`craftworks_rules::guards::level`): why not, or `undefined`.
#[wasm_bindgen]
pub fn guard_level(contrib: &str, need: &str, now: f64) -> Option<String> {
    craftworks_rules::guards::level(Some(contrib), need, now as u64).err()
}
/// THE GUARD "leads past" (`craftworks_rules::guards::leads_past`): a group its own node moved, at epoch `to`, this
/// device holding `held` — why not taken, or `undefined`.
#[wasm_bindgen]
pub fn guard_leads_past(to: f64, held: Option<f64>) -> Option<String> {
    craftworks_rules::guards::leads_past(to as u64, held.map(|h| h as u64)).err()
}
