//! THE PAGE'S SIDE of the core: what JavaScript calls (`packages/build/craftworks_core.js`), a file per topic. Each reads
//! what the page gave, asks `Core` or a crate, and answers in JavaScript's values; none decides anything.
use super::*;
use wasm_bindgen::prelude::*;

mod account_log;
mod bags;
mod contracts;
mod devices;
mod files;
mod governance;
mod identity;
mod identity_keys;
mod keys;
mod reputation;
mod space_keys;
mod tails;
mod tree;

fn frames(v: Vec<Vec<u8>>) -> js_sys::Array {
    v.into_iter()
        .map(|f| JsValue::from(js_sys::Uint8Array::from(&f[..])))
        .collect()
}

fn err(e: String) -> JsValue {
    JsValue::from_str(&e)
}

/// A space's id from the page: 32 bytes, or empty for the account.
fn space_of(b: &[u8]) -> Result<Option<[u8; 32]>, JsValue> {
    if b.is_empty() {
        Ok(None)
    } else {
        b32(b).map(Some)
    }
}

/// A list of byte arrays from the page.
fn bytes_list(a: &js_sys::Array) -> Vec<Vec<u8>> {
    a.iter().map(|c| js_sys::Uint8Array::new(&c).to_vec()).collect()
}
fn b32(v: &[u8]) -> Result<[u8; 32], JsValue> {
    v.try_into().map_err(|_| err("expected 32 bytes".into()))
}

fn set(o: &js_sys::Object, k: &str, v: impl AsRef<JsValue>) -> Result<(), JsValue> {
    js_sys::Reflect::set(o, &k.into(), v.as_ref()).map(|_| ())
}
fn strings(v: Vec<String>) -> js_sys::Array {
    v.into_iter().map(JsValue::from).collect()
}
fn epochs(v: Vec<u64>) -> js_sys::Array {
    v.into_iter().map(|e| JsValue::from(e as f64)).collect()
}
/// An asset's groups: `[{ k, slots: [[block, contract]] }]`.
fn asset_groups(groups: Vec<(usize, Vec<(String, String)>)>) -> Result<js_sys::Array, JsValue> {
    let out = js_sys::Array::new();
    for (k, slots) in groups {
        let g = js_sys::Object::new();
        set(&g, "k", &JsValue::from(k as f64))?;
        let slots: js_sys::Array = slots.into_iter().map(|(b, c)| -> JsValue { strings(vec![b, c]).into() }).collect();
        set(&g, "slots", &slots)?;
        out.push(&g);
    }
    Ok(out)
}

#[wasm_bindgen]
pub struct CraftworksCore(Core);

/// The step a tail is to sign: its parameters, its number and its value's hash.
fn prepared(
    params: &[u8],
    seq: u64,
    hash: [u8; 32],
) -> Result<js_sys::Object, JsValue> {
    let out = js_sys::Object::new();
    js_sys::Reflect::set(
        &out,
        &"params".into(),
        &js_sys::Uint8Array::from(params).into(),
    )?;
    js_sys::Reflect::set(
        &out,
        &"seq".into(),
        &JsValue::from(seq as f64),
    )?;
    js_sys::Reflect::set(
        &out,
        &"valueHash".into(),
        &js_sys::Uint8Array::from(&hash[..]).into(),
    )?;
    Ok(out)
}

#[wasm_bindgen]
impl CraftworksCore {
    #[wasm_bindgen(constructor)]
    /// `identity`: this release's build of the identity delegate, by its name (the package `identity-build`).
    pub fn new(identity: &str) -> Result<CraftworksCore, JsValue> {
        Ok(CraftworksCore(Core::new(crate::build_named(identity).map_err(err)?)))
    }
    pub fn identity_key(&self) -> String {
        self.0.identity_key()
    }
    pub fn frames_register_identity(&mut self, code: &[u8]) -> Result<js_sys::Array, JsValue> {
        self.0.frames_register_identity(code).map(frames).map_err(err)
    }

    /// What a frame from the node says, as JSON text.
    pub fn take(&mut self, bytes: &[u8]) -> String {
        self.0.take(bytes).to_string()
    }
}
