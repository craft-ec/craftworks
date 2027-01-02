//! Vouches and tallies: made, read and counted.
use super::*;

#[wasm_bindgen]
impl CraftworksCore {
    /// The reputation's STARTING ROOTS (DID texts).
    pub fn reputation_roots() -> js_sys::Array {
        craftworks_reputation::ROOTS.iter().map(|d| JsValue::from(account::did(d))).collect()
    }
    /// A VOUCH's message to sign (`TokenSign`, the vouch domain): `from` vouches for (`on`) or withdraws from `to`, at
    /// beacon height `at`.
    pub fn vouch_message(from: &[u8], to: &[u8], at: f64, on: bool) -> Result<js_sys::Uint8Array, JsValue> {
        Ok(js_sys::Uint8Array::from(&craftworks_reputation::item::Item::message(&b32(from)?, &b32(to)?, at as u64, on)[..]))
    }
    /// A NOTICE's message to sign (`VouchSign`): `identity::notice_message`. And whether `sig` is it, by the device
    /// `node`.
    pub fn notice_message(from: &[u8], to: &[u8], kind: &str, at: f64, cred: &str) -> Result<js_sys::Uint8Array, JsValue> {
        Ok(js_sys::Uint8Array::from(&craftworks_identity::notice_message(&b32(from)?, &b32(to)?, kind, at as u64, cred)[..]))
    }
    pub fn notice_signed_since() -> f64 {
        craftworks_identity::NOTICE_SIGNED_SINCE_MS as f64
    }
    pub fn notice_ok(node: &[u8], sig: &[u8], message: &[u8]) -> bool {
        b32(node).is_ok_and(|n| craftworks_identity::notice_ok(&n, sig, message))
    }
    /// AN ITEM's name in its tally (`core::tally`), hex.
    pub fn tally_about(item: &str) -> String {
        hex(&crate::tally::about(item))
    }
    /// A viewer's MARK on `item`, hex (`secret`: 32 bytes only their account's devices hold).
    pub fn tally_viewer(secret: &[u8], item: &str) -> Result<String, JsValue> {
        Ok(hex(&crate::tally::viewer(&b32(secret)?, item)))
    }
    /// The time as an entry says it (seconds, rounded down): what a time told anywhere in public is.
    pub fn tally_round(secs: f64) -> f64 {
        f64::from(crate::tally::round(secs as u32))
    }
    /// A TALLY ENTRY: the viewer `secret` marks viewed `item` first on `day` (since 1970), for `secs` in all.
    pub fn tally_entry(item: &str, secret: &[u8], day: u16, secs: f64) -> Result<js_sys::Uint8Array, JsValue> {
        use crate::tally as T;
        let e = T::Entry { about: T::about(item), viewer: T::viewer(&b32(secret)?, item), day, secs: T::round(secs as u32) };
        Ok(js_sys::Uint8Array::from(&e.encode()[..]))
    }
    /// THE TALLY of a list's items (what is not an entry left out): `[{ about, viewer, s, day }]`, one per item and
    /// mark — the largest time it says, at least (seconds), and its first day.
    pub fn tally_read(items: js_sys::Array) -> Result<JsValue, JsValue> {
        use crate::tally as T;
        let mut out: std::collections::BTreeMap<([u8; 16], [u8; 16]), (u32, u16)> = std::collections::BTreeMap::new();
        for e in items.iter().filter_map(|i| T::Entry::decode(&js_sys::Uint8Array::new(&i).to_vec())) {
            let o = out.entry((e.about, e.viewer)).or_insert((0, e.day));
            *o = (o.0.max(e.secs), o.1.min(e.day));
        }
        let list: Vec<_> = out.iter().map(|((about, viewer), (secs, day))| json!({ "about": hex(about), "viewer": hex(viewer), "s": secs, "day": day })).collect();
        js_sys::JSON::parse(&serde_json::Value::from(list).to_string())
    }
    /// The SIGNED VOUCH item (`reputation::item`): this node's credential and key seq picked from the account's
    /// credentials (the key log read: `{ want }` otherwise), the device's signature `sig` of `vouch_message`.
    /// `{ item: bytes }`.
    #[allow(clippy::too_many_arguments)]
    pub fn vouch_item(&self, idlog_code: &[u8], from: &[u8], to: &[u8], at: f64, on: bool, public: &[u8], creds: js_sys::Array, sig: &[u8]) -> Result<JsValue, JsValue> {
        let from = b32(from)?;
        let Some(dev) = account_device(&self.0, idlog_code, &from, public, &creds)? else { return want_log(idlog_code, &from) };
        let sig: [u8; 64] = sig.try_into().map_err(|_| err("a signature is 64 bytes".into()))?;
        let item = craftworks_reputation::item::Item { from, to: b32(to)?, at: at as u64, on, cred: dev.credential, key_seq: dev.key_seq, sig };
        Ok(js_obj(&[("item", js_sys::Uint8Array::from(&item.encode()[..]).into())]))
    }
    /// A signed vouch item's `{ from, to, at, on }` (DID texts), or null.
    pub fn vouch_item_read(item: &[u8]) -> JsValue {
        match craftworks_reputation::item::Item::decode(item) {
            Some(i) => js_obj(&[("from", account::did(&i.from).into()), ("to", account::did(&i.to).into()), ("at", JsValue::from(i.at as f64)), ("on", JsValue::from(i.on))]),
            None => JsValue::NULL,
        }
    }
    /// WHERE EVERYONE STANDS from SIGNED vouch items (`reputation::item::standing` — each verified against its voucher's
    /// key log, read into the core: `{ want: [hex] }` first) dated by `now` at the latest, trust starting at `roots`
    /// (DID texts): `{ groups: { did: n } }` — everyone linked, and how many groups vouch for them (`vouching`).
    pub fn vouch_groups(&self, idlog_code: &[u8], items: js_sys::Array, roots: js_sys::Array, now: f64) -> Result<JsValue, JsValue> {
        use craftworks_reputation as R;
        let items: Vec<R::item::Item> = bytes_list(&items).iter().filter_map(|b| R::item::Item::decode(b)).collect();
        let log_id = |d: &R::Did| account::idlog_put(idlog_code, d, None).id_bytes;
        let want: std::collections::BTreeSet<String> = items.iter().map(|i| log_id(&i.from)).filter(|id| self.0.got(id).is_none()).map(|id| hex(&id)).collect();
        if !want.is_empty() {
            return js_sys::JSON::parse(&json!({ "want": want }).to_string());
        }
        let log_of = |d: &R::Did| self.0.got(&log_id(d)).filter(|b| !b.is_empty()).and_then(|b| craftworks_idlog_contract::read(d, b));
        let roots: Vec<R::Did> = roots.iter().filter_map(|r| r.as_string()).filter_map(|r| account::did_bytes(&r)).collect();
        let at = super::vouching::groups(&roots, &R::item::standing(&items, now as u64, &log_of));
        js_sys::JSON::parse(&json!({ "groups": at.iter().map(|(d, n)| (account::did(d), json!(n))).collect::<serde_json::Map<String, Value>>() }).to_string())
    }
}

pub(crate) fn js_obj(kv: &[(&str, JsValue)]) -> JsValue {
    let o = js_sys::Object::new();
    for (k, v) in kv {
        let _ = js_sys::Reflect::set(&o, &(*k).into(), v);
    }
    o.into()
}
/// This node as the account's DEVICE (`rules::device`: a vouch's signer), by the account's key log as read (`did`'s).
/// `None`: the key log not read.
pub(crate) fn account_device(core: &Core, idlog_code: &[u8], did: &[u8; 32], public: &[u8], creds: &js_sys::Array) -> Result<Option<craftworks_rules::device::Device>, JsValue> {
    let id = account::idlog_put(idlog_code, did, None).id_bytes;
    let Some(st) = core.got(&id).filter(|b| !b.is_empty()) else { return Ok(None) };
    let log = craftworks_idlog_contract::read(did, st).ok_or_else(|| err("the account's key log does not verify".into()))?;
    craftworks_rules::device::device(b32(public)?, &bytes_list(creds), &log).map(Some).map_err(|e| err(e.into()))
}
/// `{ want: [the key log] }` — asked before a device can be made.
pub(crate) fn want_log(idlog_code: &[u8], did: &[u8; 32]) -> Result<JsValue, JsValue> {
    js_sys::JSON::parse(&json!({ "want": [hex(&account::idlog_put(idlog_code, did, None).id_bytes)] }).to_string())
}
