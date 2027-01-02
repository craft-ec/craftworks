//! RIVER, for the page: what an identity token, a room's state and River's version pointer say (`packages/river.js`).
//!
//! WHAT RUNS IS RIVER's OWN: its types and its key handling (`river-core`), its pointer check (`freenet-migrate`). NOTHING
//! HERE WRITES A ROOM (`talk` makes only what is to be added to one): a room is moved to a new version by that version's own contract, run by the page — this package may
//! be older than the room, and encoding a room again would drop what it does not know (12-28, River's last five versions:
//! two of the five new rooms, encoded again by the code before them, were refused by the contract).

use ed25519_dalek::VerifyingKey;
use freenet_migrate::pointer::{pointer_contract_id, pointer_params, PointerRecord};
use river_core::ecies::unseal_bytes_with_secrets;
use river_core::migration::{contract_key_for_code_hash, LEGACY_ROOM_CONTRACT_CODE_HASHES};
use river_core::room_state::{identity::IdentityExport, member::MemberId, member_info::PLACEHOLDER_NICKNAME, ChatRoomParametersV1, ChatRoomStateV1};
use serde_json::{json, Value};
use std::collections::HashMap;

mod activity;
pub mod atlas;
pub mod direct;
pub mod find;
pub mod link;
pub mod names;
pub mod open;
pub mod qr;
pub mod run;
pub mod talk;

/// River's author key and the name of its room pointer, as its `FREENET.md` publishes them.
const AUTHOR: &str = "9Ebskq4y7NvJpTQTrF1FAxU8g6bR4Rhe4TRikXba55EJ";
const POINTER: &[u8] = b"river.room-contract";
/// The newest version this package knows: never one below it, whatever a pointer read late says.
const KNOWN: (u32, &str) = (22, "392571fc44bf854a9a809de9b938c2ec17501f4b152de3a916ff51f17e3d1bb9");
/// Versions before it that `river-core` does not list yet, the newest first: rooms left there are found too.
const SINCE: &[&str] = &["8c0379f77b65ea796445da4df0ff628d226c86f962ff8a374582b7a7d5d09bf7"];
/// The owner of River's official room: a room everybody's client reads, so the current program can be had from it.
const OFFICIAL: &str = "4uNUKFzZQCnzo4K2ecZ16cMsYEEfoaRS35z6exEsbvm4";

fn b32(s: &str) -> Result<[u8; 32], String> {
    hex::decode(s).ok().and_then(|b| b.try_into().ok()).ok_or_else(|| "not 32 bytes of hex".into())
}
fn key(b: &[u8; 32]) -> Result<VerifyingKey, String> {
    VerifyingKey::from_bytes(b).map_err(|_| "not a River key".into())
}
fn key58(s: &str) -> Result<VerifyingKey, String> {
    key(&bs58::decode(s).into_vec().ok().and_then(|b| b.try_into().ok()).ok_or("not a key")?)
}
fn state_of(b: &[u8]) -> Result<ChatRoomStateV1, String> {
    ciborium::de::from_reader(b).map_err(|e| e.to_string())
}
/// (A name is somebody else's text: one line of it, of a length a list can show.)
fn line(s: &str) -> String {
    let one = s.chars().map(|c| if c.is_control() { ' ' } else { c }).collect::<String>();
    one.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(80).collect()
}

/// AN IDENTITY TOKEN (River's "Export identity", `riverctl identity export`): whose room, which member, and the token as
/// it is kept. River's own reading of it checks the key against its membership, and each signature of the chain.
pub fn identity(token: &str) -> Result<Value, String> {
    let e = IdentityExport::from_armored_string(token.trim())?;
    let me = MemberId::from(&e.signing_key.verifying_key());
    let owner = e.room_owner == e.signing_key.verifying_key();
    // (Its chain ends at the owner: River's check passes over a member whose inviter the token does not name.)
    let guest = open::is_guest(&e);
    if !owner && !guest {
        let (mut at, top) = (e.authorized_member.member.invited_by, MemberId::from(&e.room_owner));
        for _ in 0..=e.invite_chain.len() {
            if at == top {
                break;
            }
            at = e.invite_chain.iter().find(|m| m.member.id() == at).ok_or("this identity does not say who invited it")?.member.invited_by;
        }
        if at != top {
            return Err("this identity does not lead to the room's owner".into());
        }
    }
    let nick = e.self_nickname.clone().or_else(|| e.member_info.as_ref().and_then(|i| i.member_info.preferred_nickname.as_public_bytes().map(|b| String::from_utf8_lossy(b).into_owned())));
    Ok(json!({
        "owner": hex::encode(e.room_owner.as_bytes()),
        "me": me.to_string(),
        "mine": owner,
        // (In a room anyone can join, and nobody there accepted them yet, as far as this token says.)
        "guest": guest.then_some(true),
        "name": e.room_name.as_deref().map(line).filter(|s| !s.is_empty()),
        "nick": nick.as_deref().map(line).filter(|s| !s.is_empty()),
        // (AS IT CAME: written again here, what a newer River put in it would be lost.)
        "token": token.trim(),
    }))
}

/// WHERE RIVER SAYS ITS VERSION: the pointer contract's address.
pub fn pointer() -> Result<String, String> {
    let id = pointer_contract_id(&key58(AUTHOR)?, POINTER).map_err(|e| e.to_string())?;
    Ok(hex::encode(id.as_bytes()))
}
/// WHAT THE POINTER SAYS, its signature checked: `{ version, code }`, never below `KNOWN`; `None` in `code`: withdrawn.
pub fn pointed(state: Option<&[u8]>) -> Result<Value, String> {
    let known = json!({ "version": KNOWN.0, "code": KNOWN.1 });
    let Some(state) = state else { return Ok(known) };
    let author = key58(AUTHOR)?;
    let p = PointerRecord::decode(state).map_err(|e| e.to_string())?;
    p.verify(&pointer_params(&author, POINTER).map_err(|e| e.to_string())?, &author).map_err(|e| e.to_string())?;
    if p.version <= KNOWN.0 {
        return Ok(known);
    }
    Ok(json!({ "version": p.version, "code": (!p.is_tombstone()).then(|| hex::encode(p.code_hash)) }))
}

/// A ROOM's contract under a version of River's program.
pub fn room(owner: &str, code: &str) -> Result<String, String> {
    Ok(hex::encode(contract_key_for_code_hash(&key(&b32(owner)?)?, &b32(code)?).id().as_bytes()))
}
pub fn params(owner: &str) -> Result<Vec<u8>, String> {
    let mut b = Vec::new();
    ciborium::ser::into_writer(&ChatRoomParametersV1 { owner: key(&b32(owner)?)? }, &mut b).map_err(|e| e.to_string())?;
    Ok(b)
}
/// Every version this package knows, the newest first: where a room that slept through some of them is looked for.
pub fn versions() -> Vec<String> {
    let mut v = vec![KNOWN.1.to_string()];
    v.extend(SINCE.iter().map(|h| h.to_string()));
    for h in LEGACY_ROOM_CONTRACT_CODE_HASHES.iter().rev().map(hex::encode) {
        if !v.contains(&h) {
            v.push(h);
        }
    }
    v
}
pub fn official() -> Result<String, String> {
    Ok(hex::encode(key58(OFFICIAL)?.as_bytes()))
}
/// River's licence, as the app shows it.
pub fn licence() -> String {
    [include_str!("../LGPL-3.0.txt"), include_str!("../GPL-3.0.txt")].join("\n\n")
}
pub fn code_hash(code: &[u8]) -> String {
    blake3::hash(code).to_hex().to_string()
}

/// The keys of a private room this member holds: those the room holds for them, and those their invite brought.
fn secrets(e: &IdentityExport, s: &ChatRoomStateV1) -> HashMap<u32, [u8; 32]> {
    river_core::pq_secrets::held_secrets(&e.signing_key, &e.room_owner, &s.secrets, &e.invitation_secrets)
}

/// A ROOM AS ITS MEMBER SEES IT: its name (opened, where it is private), how many people and messages, whether this
/// member was banned (`out`).
pub fn look(token: &str, state: &[u8]) -> Result<Value, String> {
    let e = IdentityExport::from_armored_string(token.trim())?;
    let s = state_of(state)?;
    let me = MemberId::from(&e.signing_key.verifying_key());
    let owner = MemberId::from(&e.room_owner);
    let secrets = secrets(&e, &s);
    let c = &s.configuration.configuration;
    let open = |b| unseal_bytes_with_secrets(b, &secrets).ok().map(|b| line(&String::from_utf8_lossy(&b))).filter(|s| !s.is_empty());
    let nick = s.member_info.member_info.iter().find(|i| i.member_info.member_id == me).and_then(|i| open(&i.member_info.preferred_nickname))
        // (What stands for a name until the room's newest key is held: `talk::record`.)
        .filter(|n| n != PLACEHOLDER_NICKNAME);
    Ok(json!({
        "name": open(&c.display.name),
        "nick": nick,
        "private": c.privacy_mode == river_core::room_state::privacy::PrivacyMode::Private,
        // (An invite's own key, there only to let its guest in, has no name and is nobody: as `talk::read` lists them.)
        "members": 1 + s.members.members.iter().map(|m| m.member.id()).filter(|id| *id == me || s.member_info.member_info.iter().any(|i| i.member_info.member_id == *id)).count(),
        "messages": s.recent_messages.messages.len(),
        "open": open::about(c).0,
        "out": me != owner && (s.bans.0.iter().any(|b| b.ban.banned_user == me) || s.provisional.bans.iter().any(|b| b.ban.target == me)),
        "bytes": state.len(),
    }))
}

#[cfg(target_arch = "wasm32")]
mod page {
    use wasm_bindgen::prelude::*;
    fn json(r: Result<serde_json::Value, String>) -> Result<String, JsError> {
        r.map(|v| v.to_string()).map_err(|e| JsError::new(&e))
    }
    fn plain<T>(r: Result<T, String>) -> Result<T, JsError> {
        r.map_err(|e| JsError::new(&e))
    }
    #[wasm_bindgen]
    pub fn identity(token: &str) -> Result<String, JsError> {
        json(super::identity(token))
    }
    #[wasm_bindgen]
    pub fn pointer() -> Result<String, JsError> {
        plain(super::pointer())
    }
    #[wasm_bindgen]
    pub fn pointed(state: Option<Vec<u8>>) -> Result<String, JsError> {
        json(super::pointed(state.as_deref()))
    }
    #[wasm_bindgen]
    pub fn room(owner: &str, code: &str) -> Result<String, JsError> {
        plain(super::room(owner, code))
    }
    #[wasm_bindgen]
    pub fn params(owner: &str) -> Result<Vec<u8>, JsError> {
        plain(super::params(owner))
    }
    #[wasm_bindgen]
    pub fn versions() -> Vec<String> {
        super::versions()
    }
    #[wasm_bindgen]
    pub fn official() -> Result<String, JsError> {
        plain(super::official())
    }
    #[wasm_bindgen]
    pub fn licence() -> String {
        super::licence()
    }
    #[wasm_bindgen]
    pub fn code_hash(code: &[u8]) -> String {
        super::code_hash(code)
    }
    #[wasm_bindgen]
    pub fn look(token: &str, state: &[u8]) -> Result<String, JsError> {
        json(super::look(token, state))
    }
    #[wasm_bindgen]
    pub fn read(token: &str, state: &[u8]) -> Result<String, JsError> {
        json(crate::talk::read(token, state))
    }
    /// `[the new message's id, the delta]`.
    #[wasm_bindgen]
    pub fn write(token: &str, state: &[u8], nick: &str, now_ms: u64, what: &str) -> Result<js_sys::Array, JsError> {
        let (id, delta) = plain(crate::talk::write(token, state, nick, now_ms, what))?;
        Ok([JsValue::from(id), js_sys::Uint8Array::from(&delta[..]).into()].into_iter().collect())
    }
    /// What this member's own record in the room lacks: `[its id, the delta]`, or nothing.
    #[wasm_bindgen]
    pub fn mend(token: &str, state: &[u8], nick: &str, now_ms: u64) -> Result<Option<js_sys::Array>, JsError> {
        Ok(plain(crate::talk::mend(token, state, nick, now_ms))?.map(|(id, delta)| [JsValue::from(id), js_sys::Uint8Array::from(&delta[..]).into()].into_iter().collect()))
    }
    /// `[the owner's identity token, the room's state]`.
    #[wasm_bindgen]
    pub fn create(seed: &[u8], name: &str, nick: &str, private: bool, now_ms: u64) -> Result<js_sys::Array, JsError> {
        let (token, state) = plain(crate::run::create(seed, name, nick, private, now_ms))?;
        Ok([JsValue::from(token), js_sys::Uint8Array::from(&state[..]).into()].into_iter().collect())
    }
    #[wasm_bindgen]
    pub fn invite_new(token: &str, state: &[u8], seed: &[u8]) -> Result<String, JsError> {
        plain(crate::run::invite(token, state, seed))
    }
    /// `opened`: the ids whose words the page has already.
    #[wasm_bindgen]
    pub fn direct(token: &str, state: &[u8], opened: Vec<String>) -> Result<String, JsError> {
        json(crate::direct::read(token, state, &opened))
    }
    #[wasm_bindgen]
    pub fn took(before: &[u8], after: &[u8], id: &str) -> Result<(), JsError> {
        plain(crate::talk::took(before, after, id))
    }
    #[wasm_bindgen]
    pub fn invite(text: &str) -> Result<String, JsError> {
        json(crate::talk::invite(text))
    }
    #[wasm_bindgen]
    pub fn accept(text: &str, seed: &[u8], nick: &str, state: &[u8]) -> Result<String, JsError> {
        plain(crate::talk::accept(text, seed, nick, state))
    }
    /// The owner's key a room's public address names.
    #[wasm_bindgen]
    pub fn address(text: &str) -> Result<String, JsError> {
        plain(crate::open::address(text))
    }
    /// A public address of the room: `room=` in River's link.
    #[wasm_bindgen]
    pub fn address_of(owner: &str) -> Result<String, JsError> {
        plain(super::b32(owner).and_then(|b| super::key(&b)).map(|k| bs58::encode(k.as_bytes()).into_string()))
    }
    #[wasm_bindgen]
    pub fn newcomer(owner: &str, seed: &[u8], nick: &str, state: &[u8]) -> Result<String, JsError> {
        plain(crate::open::newcomer(owner, seed, nick, state))
    }
    #[wasm_bindgen]
    pub fn onlooker(owner: &str, seed: &[u8], state: &[u8]) -> Result<String, JsError> {
        plain(crate::open::onlooker(owner, seed, state))
    }
    #[wasm_bindgen]
    pub fn list_pointer() -> Result<String, JsError> {
        plain(crate::find::pointer())
    }
    #[wasm_bindgen]
    pub fn list_at(pointer: &[u8]) -> Result<Option<String>, JsError> {
        plain(crate::find::at(pointer))
    }
    #[wasm_bindgen]
    pub fn listed(state: &[u8], now: u32) -> Result<String, JsError> {
        plain(crate::find::listed(state, now.into())).map(|v| v.to_string())
    }
    #[wasm_bindgen]
    pub fn settled(token: &str, state: &[u8]) -> Result<Option<String>, JsError> {
        plain(crate::open::settled(token, state))
    }
    #[wasm_bindgen]
    pub fn stand(token: &str, state: &[u8], nonce: &str, now_ms: u64) -> Result<String, JsError> {
        plain(crate::open::stand(token, state, nonce.parse().ok(), now_ms).map(str::to_string))
    }
    #[wasm_bindgen]
    pub struct Work(crate::open::Work);
    #[wasm_bindgen]
    impl Work {
        #[wasm_bindgen(constructor)]
        pub fn new(token: &str, state: &[u8]) -> Result<Work, JsError> {
            plain(crate::open::Work::new(token, state)).map(Work)
        }
        pub fn step(&mut self, budget: u32) -> Option<f64> {
            self.0.step(budget as u64).map(|n| n as f64)
        }
    }
    #[wasm_bindgen]
    pub fn qr(text: &str) -> Result<Vec<u8>, JsError> {
        plain(crate::qr::squares(text))
    }
    #[wasm_bindgen]
    pub fn link(token: &str, did: &str) -> Result<String, JsError> {
        json(crate::link::link(token, did))
    }
    #[wasm_bindgen]
    pub fn linked(owner: &str, vk: &str, did: &str, sig: &str) -> bool {
        crate::link::linked(owner, vk, did, sig)
    }
}

#[cfg(test)]
mod tests;
#[cfg(test)]
mod talk_tests;
#[cfg(test)]
mod open_tests;
#[cfg(test)]
mod find_tests;
#[cfg(test)]
mod names_tests;
