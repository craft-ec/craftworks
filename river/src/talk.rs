//! TALKING IN A ROOM: its messages as a member reads them, and what a member writes — always a DELTA for the room's own
//! program to apply (run by the page on its copy first, then by the network), never a room written here.
//!
//! A PRIVATE room's messages and names are sealed to the room's key, which its owner changes when somebody is removed; what
//! is written goes under the newest key or not at all. Each member's record publishes the half of a key the owner seals the
//! next one to (`record`): without it they get neither that nor direct messages (`direct`).

use super::{line, state_of};
use ed25519_dalek::{SigningKey, VerifyingKey};
use river_core::ecies::{decrypt_with_symmetric_key, encrypt_with_symmetric_key, seal_bytes, unseal_bytes_with_secrets};
use river_core::invitation::{invitation_text_from_paste, Invitation};
use river_core::mention::{contains_mention_of, member_id_to_hex, member_id_to_short, render_plaintext_transformed, resolve_typed_mentions};
use river_core::pq_kem::published_kem_public_key;
use river_core::room_state::content::{DecodedContent, EVENT_TYPE_JOIN};
use river_core::room_state::dm_body::DirectMessageBody;
use river_core::room_state::identity::IdentityExport;
use river_core::room_state::member::{AuthorizedMember, Member, MemberId, MembersDelta};
use river_core::room_state::member_info::{AuthorizedMemberInfo, MemberInfo, PLACEHOLDER_NICKNAME};
use river_core::room_state::message::{AuthorizedMessageV1, MessageId, MessageV1, RoomMessageBody};
use river_core::room_state::privacy::{PrivacyMode, SealedBytes};
use river_core::room_state::{ChatRoomParametersV1, ChatRoomStateV1, ChatRoomStateV1Delta};
use river_core::SignedTime;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::time::Duration;

/// A quoted message's words carried in a reply (River's own clients: 100).
const PREVIEW: usize = 100;
/// A message a clock ahead of ours wrote is answered after it, up to this far ahead (River's clients: 30 s).
const AHEAD: Duration = Duration::from_secs(30);

fn mid(id: &MessageId) -> String {
    id.0 .0.to_string()
}
fn message_id(s: &str) -> Result<MessageId, String> {
    s.parse().map(|n| MessageId(freenet_scaffold::util::FastHash(n))).map_err(|_| "not a message".into())
}
fn millis(t: SignedTime) -> u64 {
    t.secs().saturating_mul(1000).saturating_add(u64::from(t.nanos()) / 1_000_000)
}
pub(super) fn is_private(s: &ChatRoomStateV1) -> bool {
    s.configuration.configuration.privacy_mode == PrivacyMode::Private
}

/// WHO IS WHO: the owner and each member, by the name their own newest record gives. (A name is somebody else's text.)
pub(super) fn names(s: &ChatRoomStateV1, secrets: &HashMap<u32, [u8; 32]>) -> HashMap<MemberId, String> {
    let ids: HashSet<MemberId> = s.member_info.member_info.iter().map(|i| i.member_info.member_id).collect();
    ids.into_iter()
        .filter_map(|id| {
            let b = unseal_bytes_with_secrets(&s.member_info.canonical(id)?.member_info.preferred_nickname, secrets).ok()?;
            Some((id, line(&String::from_utf8_lossy(&b)))).filter(|(_, n)| !n.is_empty())
        })
        .collect()
}
pub(super) fn named(names: &HashMap<MemberId, String>, id: MemberId) -> String {
    names.get(&id).cloned().unwrap_or_else(|| PLACEHOLDER_NICKNAME.into())
}
pub(super) fn shown(text: &str, names: &HashMap<MemberId, String>) -> String {
    // (A name put into somebody else's words makes no link of them.)
    render_plaintext_transformed(text, |r| names.iter().find(|(id, _)| r.matches(**id)).map(|(_, n)| n.clone()), |n| n.replace(['[', ']', '(', ')'], ""))
}

/// Whether there is a person behind this key: an invite's own key, there only to let its guest in, has no record.
fn is_somebody(s: &ChatRoomStateV1, id: MemberId) -> bool {
    s.member_info.member_info.iter().any(|i| i.member_info.member_id == id)
}
/// A PRIVATE ROOM's MESSAGES OPENED, in this copy alone (a message's id is its signature's: it stays). One whose key is not
/// held stays shut.
fn open(s: &mut ChatRoomStateV1, secrets: &HashMap<u32, [u8; 32]>) {
    for m in &mut s.recent_messages.messages {
        let c = &m.message.content;
        let RoomMessageBody::Private { ciphertext, nonce, secret_version, .. } = c else { continue };
        let Some(b) = secrets.get(secret_version).and_then(|k| decrypt_with_symmetric_key(k, ciphertext, nonce).ok()) else { continue };
        m.message.content = RoomMessageBody::public_raw(c.content_type(), c.content_version(), b);
    }
}
/// What is written, as the room holds it: sealed under its newest key where it is private — never in the open there, nor
/// under an older key, which somebody removed since still has.
fn sealed(s: &ChatRoomStateV1, secrets: &HashMap<u32, [u8; 32]>, content: RoomMessageBody) -> Result<RoomMessageBody, String> {
    let RoomMessageBody::Public { content_type, content_version, data } = &content else { return Ok(content) };
    if !is_private(s) || content.is_event() {
        return Ok(content);
    }
    let v = s.secrets.current_version;
    let key = secrets.get(&v).ok_or("The room has a new key, and it has not reached you yet. The owner's River gives it to you once it is online.")?;
    let (ciphertext, nonce) = encrypt_with_symmetric_key(key, data);
    Ok(RoomMessageBody::private(*content_type, *content_version, ciphertext, nonce, v))
}

/// THE ROOM READ (`ref`: how a mention names them, `@[name](rv:ref)`): `{ private, about, here, keyed, people: [{ id, ref, name, owner, deputy, vk }] (the owner, deputies, everybody else), messages: [{ id, by, name, at, kind, body, re, quote,
/// edited, me, reactions: { emoji: [id] } }] }`, the oldest first. `kind`: "message", "joined", or "other" (what a newer
/// River writes and this one does not know), or "sealed" (under a key this member does not hold). `here`: the room lists this
/// member now; `keyed`: they can write (they hold its newest key, where it has one). `kem`: a direct message can reach them.
pub fn read(token: &str, state: &[u8]) -> Result<Value, String> {
    let e = IdentityExport::from_armored_string(token.trim())?;
    let mut s = state_of(state)?;
    let me = MemberId::from(&e.signing_key.verifying_key());
    let owner = MemberId::from(&e.room_owner);
    let private = is_private(&s);
    let secrets = super::secrets(&e, &s);
    open(&mut s, &secrets);
    s.recent_messages.rebuild_actions_state();
    let names = names(&s, &secrets);
    let text = |m: &AuthorizedMessageV1| match s.recent_messages.effective_text(m) {
        Some(t) if s.recent_messages.is_edited(&m.id()) => Some(t),
        _ => match m.message.content.decode_content()? {
            DecodedContent::Text(t) => Some(t.text),
            DecodedContent::Reply(r) => Some(r.text),
            _ => None,
        },
    };
    let messages: Vec<Value> = s
        .recent_messages
        .display_messages()
        .map(|m| {
            let id = m.id();
            let body = text(m);
            let (mut kind, mut re, mut quote) = (if body.is_some() { "message" } else if m.message.content.is_private() { "sealed" } else { "other" }, None, None);
            match m.message.content.decode_content() {
                Some(DecodedContent::Event(e)) if e.event_type == EVENT_TYPE_JOIN => kind = "joined",
                Some(DecodedContent::Reply(r)) => {
                    re = Some(mid(&r.target_message_id));
                    quote = Some(json!({ "name": line(&r.target_author_name), "body": shown(&r.target_content_preview, &names) }));
                }
                _ => {}
            }
            let reactions: serde_json::Map<String, Value> = s
                .recent_messages
                .reactions(&id)
                .map(|r| r.iter().map(|(e, who)| (e.chars().take(16).collect(), json!(who.iter().map(|w| member_id_to_hex(*w)).collect::<Vec<_>>()))).collect())
                .unwrap_or_default();
            json!({
                "id": mid(&id),
                "by": member_id_to_hex(m.message.author),
                "name": named(&names, m.message.author),
                "at": millis(m.message.time),
                "kind": kind,
                "body": body.as_deref().map(|b| shown(b, &names)),
                "re": re,
                "quote": quote,
                "edited": s.recent_messages.is_edited(&id),
                "me": body.as_deref().is_some_and(|b| contains_mention_of(b, me)),
                "reactions": reactions,
            })
        })
        .collect();
    let deputies = crate::run::deputies(&s, me, owner);
    let one = |id: MemberId, vk: &VerifyingKey| json!({ "id": member_id_to_hex(id), "ref": member_id_to_short(id), "name": named(&names, id), "owner": id == owner, "deputy": id != owner && deputies.contains(&id), "named": s.member_info.deputies_of(me).contains(&id), "mayRemove": crate::run::may_remove(&s, me, owner, id), "kem": s.member_info.kem_public_key_of(id).is_some(), "vk": hex::encode(vk.as_bytes()) });
    let mut people = vec![one(owner, &e.room_owner)];
    // (An invite's own key is nobody: River's clients leave it out too.)
    people.extend(s.members.members.iter().map(|m| (m.member.id(), &m.member.member_vk)).filter(|(id, _)| *id == me || is_somebody(&s, *id)).map(|(id, vk)| one(id, vk)));
    // (NEWCOMERS, of a room anyone can join.)
    let (accept, ban) = (crate::open::may_accept(&e, &s), crate::open::may_ban(&e, &s));
    people.extend(crate::open::newcomers(&s, owner).iter().map(|(id, vk)| {
        let mut p = one(*id, vk);
        (p["newcomer"], p["kem"], p["mayAccept"], p["mayRemove"]) = (json!(true), json!(false), json!(accept && *id != me), json!(ban && *id != me));
        p
    }));
    // (WHO LOOKS LIKE THE OWNER OR A DEPUTY by name, and is somebody else: said beside the name, as River's app does.)
    let look = |id: MemberId| names.get(&id).filter(|n| crate::names::chosen(n)).and_then(|n| crate::names::Look::of(n));
    let known: Vec<_> = std::iter::once(&owner).chain(&deputies).filter_map(|id| Some((member_id_to_hex(*id), if *id == owner { "owner" } else { "deputy" }, look(*id)?))).collect();
    for p in people.iter_mut() {
        let Some(l) = p["name"].as_str().and_then(crate::names::Look::of) else { continue };
        if let Some((_, role, _)) = known.iter().find(|(id, _, k)| p["id"] != id.as_str() && k.like(&l)) {
            p["like"] = json!(role);
        }
    }
    people.sort_by_key(|p| (p["owner"] != true, p["deputy"] != true, p["newcomer"] == true));
    let here = me == owner || s.members.members.iter().any(|m| m.member.id() == me);
    let keyed = !private || secrets.contains_key(&s.secrets.current_version);
    Ok(json!({ "me": member_id_to_hex(me), "private": private, "here": here, "guest": !here && crate::open::is_guest(&e), "keyed": keyed, "mayName": crate::run::may_name(&s, me, owner), "about": crate::run::about(&e, &s), "people": people, "messages": messages }))
}

/// THE TIME of what is written now: never before the newest message here (its writer's clock may run ahead), but one far
/// ahead moves nobody (River's own rule, `send_time`).
fn when(s: &ChatRoomStateV1, now_ms: u64) -> Result<SignedTime, String> {
    let now = SignedTime::new(now_ms / 1000, (now_ms % 1000) as u32 * 1_000_000).ok_or("no such time")?;
    let cap = now.checked_add(AHEAD).unwrap_or(now);
    let newest = s.recent_messages.messages.iter().map(|m| m.message.time).filter(|t| *t <= cap).max();
    Ok(newest.and_then(|t| t.whole_millis().checked_add(Duration::from_millis(1))).map_or(now, |t| t.max(now).min(cap)))
}

/// THIS MEMBER's OWN RECORD in the room, where it is missing (or `missing`: they are, and come back) or lacks something: the
/// public half of the key that brings them a private room's next key and direct messages, or their name, once they hold the
/// room's newest key — until then a word stands for it, since somebody removed still opens what is under an older one.
pub(super) fn record(e: &IdentityExport, s: &ChatRoomStateV1, nick: &str, missing: bool) -> Option<AuthorizedMemberInfo> {
    let sk = &e.signing_key;
    let id = MemberId::from(&sk.verifying_key());
    let held = s.member_info.canonical(id);
    let (secrets, now, max) = (super::secrets(e, s), s.secrets.current_version, s.configuration.configuration.max_nickname_size);
    if held.is_some() && !missing {
        return s.member_info.kem_key_upgrade(sk).or_else(|| s.member_info.placeholder_nickname_reseal(sk, &secrets, now, max, nick));
    }
    let name = Some(nick).filter(|n| !n.is_empty() && n.len() <= max).unwrap_or(PLACEHOLDER_NICKNAME).as_bytes();
    let preferred_nickname = if !is_private(s) {
        SealedBytes::public(name.to_vec())
    } else if let Some(k) = secrets.get(&now) {
        seal_bytes(name, k, now)
    } else {
        let (v, k) = secrets.iter().max_by_key(|(v, _)| **v)?;
        seal_bytes(PLACEHOLDER_NICKNAME.as_bytes(), k, *v)
    };
    let info = MemberInfo { member_id: id, version: held.map_or(0, |i| i.member_info.version), preferred_nickname, deputies: held.map_or(vec![], |i| i.member_info.deputies.clone()), kem_public_key: published_kem_public_key(sk) };
    Some(AuthorizedMemberInfo::new_with_member_key(info, sk))
}
/// WHO WRITES, where the room has let them go (a member with no message among its newest is dropped, and comes back with
/// their next): their membership, whoever invited them that is missing too, and their record.
pub(super) fn membership(e: &IdentityExport, s: &ChatRoomStateV1, nick: &str) -> (Option<MembersDelta>, Option<Vec<AuthorizedMemberInfo>>) {
    let vk = e.signing_key.verifying_key();
    let here: HashSet<MemberId> = s.members.members.iter().map(|m| m.member.id()).collect();
    let missing = vk != e.room_owner && !here.contains(&MemberId::from(&vk));
    // (A newcomer is in no list of members: their entry goes with what they write, `open::with`.)
    if missing && crate::open::is_guest(e) {
        return (None, record(e, s, nick, false).map(|r| vec![r]));
    }
    let members = missing.then(|| MembersDelta::new(std::iter::once(&e.authorized_member).chain(e.invite_chain.iter().filter(|m| !here.contains(&m.member.id()))).cloned().collect()));
    (members, record(e, s, nick, missing).map(|r| vec![r]))
}
fn bytes(d: &ChatRoomStateV1Delta) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    ciborium::ser::into_writer(d, &mut out).map_err(|e| e.to_string())?;
    Ok(out)
}
/// THEIR RECORD PUT RIGHT with nothing written, where the room keeps them for it: any change of a room lets go whoever has
/// nothing recent in it, so one it would drop is left alone until they write. Right already, and the room theirs: the keys
/// others in it lack (`run::keys`).
pub fn mend(token: &str, state: &[u8], nick: &str, now_ms: u64) -> Result<Option<(String, Vec<u8>)>, String> {
    use freenet_scaffold::ComposableState;
    let e = IdentityExport::from_armored_string(token.trim())?;
    let s = state_of(state)?;
    let id = MemberId::from(&e.signing_key.verifying_key());
    let owner = e.signing_key.verifying_key() == e.room_owner;
    let listed = |s: &ChatRoomStateV1| owner || s.members.members.iter().any(|m| m.member.id() == id);
    let Some(r) = listed(&s).then(|| record(&e, &s, nick, false)).flatten() else { return crate::run::keys(&e, &s, now_ms)?.map(|(id, d)| Ok((id, bytes(&d)?))).transpose() };
    let said = format!("me:{}:{}", member_id_to_hex(id), r.member_info.version);
    let delta = ChatRoomStateV1Delta { member_info: Some(vec![r]), ..Default::default() };
    let mut after = s.clone();
    let took = after.apply_delta(&s, &ChatRoomParametersV1 { owner: e.room_owner }, &Some(delta.clone())).is_ok() && listed(&after);
    Ok(if took { Some((said, bytes(&delta)?)) } else { None })
}

/// WHAT IS WRITTEN: `{ do: "say", body, re? } | { do: "edit", id, body } | { do: "delete", id } | { do: "react", id, emoji,
/// on } | { do: "join" }`, or to one member: `{ do: "direct", to, body, invite? } | { do: "forget", id }` → the id of what is new (as
/// `took` looks for it) and the delta for the room.
pub fn write(token: &str, state: &[u8], nick: &str, now_ms: u64, what: &str) -> Result<(String, Vec<u8>), String> {
    let e = IdentityExport::from_armored_string(token.trim())?;
    let mut s = state_of(state)?;
    let w: Value = serde_json::from_str(what).map_err(|e| e.to_string())?;
    // (What runs the room: `run`.)
    if let Some((id, d)) = match w["do"].as_str() {
        Some("out") => Some(crate::run::out(&e, &s, nick, now_ms, w["id"].as_str().unwrap_or_default())?),
        Some("accept") => Some(crate::open::accept(&e, &s, w["id"].as_str().unwrap_or_default())?),
        Some("set") => Some(crate::run::set(&e, &s, &w)?),
        Some("name" | "deputy") => Some(crate::run::own(&e, &s, nick, &w)?),
        _ => None,
    } {
        return Ok((id, bytes(&d)?));
    }
    let secrets = super::secrets(&e, &s);
    let (members, member_info) = membership(&e, &s, nick);
    open(&mut s, &secrets);
    s.recent_messages.rebuild_actions_state();
    let me = MemberId::from(&e.signing_key.verifying_key());
    let names = names(&s, &secrets);
    let field = |k: &str| w[k].as_str().unwrap_or_default().to_string();
    // ("@Ann" as typed is Ann, where one person here has that name.)
    let body = |t: String| {
        resolve_typed_mentions(&t, |typed| {
            let mut who = names.iter().filter(|(_, n)| n.to_lowercase() == typed.to_lowercase());
            who.next().filter(|_| who.next().is_none()).map(|(id, n)| (*id, n.clone()))
        })
    };
    let find = |k: &str| -> Result<&AuthorizedMessageV1, String> {
        let id = message_id(&field(k))?;
        s.recent_messages.display_messages().find(|m| m.id() == id).ok_or_else(|| "That message is not in the room any more.".into())
    };
    let mine = |m: &AuthorizedMessageV1| (m.message.author == me).then_some(m.id()).ok_or("Only its author can change a message.");
    let direct = match w["do"].as_str() {
        Some("direct") => {
            let words = match w["invite"].as_str() {
                Some(code) => crate::run::carried(code, &field("body"))?,
                None => DirectMessageBody::Text { text: body(field("body")) },
            };
            Some(crate::direct::send(&e, &s, now_ms, &field("to"), words)?)
        }
        Some("forget") => Some(crate::direct::forget(&e, &s, &field("id"))?),
        _ => None,
    };
    if let Some((id, d)) = direct {
        return Ok((id, bytes(&ChatRoomStateV1Delta { direct_messages: Some(d), members, member_info, ..Default::default() })?));
    }
    let content = match w["do"].as_str() {
        Some("say") if w["re"].is_string() => {
            let m = find("re")?;
            let words = s.recent_messages.effective_text(m).unwrap_or_default();
            RoomMessageBody::reply(body(field("body")), m.id(), named(&names, m.message.author), words.chars().take(PREVIEW).collect())
        }
        Some("say") => RoomMessageBody::public(body(field("body"))),
        Some("edit") => RoomMessageBody::edit(mine(find("id")?)?, body(field("body"))),
        Some("delete") => RoomMessageBody::delete(mine(find("id")?)?),
        Some("react") if w["on"] == json!(true) => RoomMessageBody::reaction(find("id")?.id(), field("emoji")),
        Some("react") => RoomMessageBody::remove_reaction(find("id")?.id(), field("emoji")),
        Some("join") => RoomMessageBody::join_event(),
        _ => return Err("nothing to write".into()),
    };
    let content = sealed(&s, &secrets, content)?;
    let (size, max) = (content.content_len(), s.configuration.configuration.max_message_size);
    if size > max {
        return Err(format!("Too long for this room: {size} of at most {max} bytes."));
    }
    let message = AuthorizedMessageV1::new(MessageV1 { room_owner: MemberId::from(&e.room_owner), author: me, time: when(&s, now_ms)?, content }, &e.signing_key);
    let id = mid(&message.id());
    let provisional = crate::open::with(&e, &s, w["nonce"].as_u64())?;
    Ok((id, bytes(&ChatRoomStateV1Delta { recent_messages: Some(vec![message]), members, member_info, provisional, ..Default::default() })?))
}

/// WHAT THE ROOM's PROGRAM MADE OF A WRITE, read with nothing assumed of its version: what was written (`id`) is in it, and nobody's
/// record lost anything (12-28: River of 3 December takes a name from older code and drops that member's new key — "ok",
/// says the program). `Err`: not to be sent.
pub fn took(before: &[u8], after: &[u8], id: &str) -> Result<(), String> {
    let s = state_of(after)?;
    let is_in = if let Some(r) = id.strip_prefix("me:") {
        s.member_info.member_info.iter().any(|i| format!("{}:{}", member_id_to_hex(i.member_info.member_id), i.member_info.version) == r)
    } else if id.contains(':') {
        crate::run::is_in(&s, id).unwrap_or_else(|| crate::direct::is_in(&s, id))
    } else {
        let has = message_id(id)?;
        s.recent_messages.messages.iter().any(|m| m.id() == has)
    };
    if !is_in {
        return Err("The room does not take this message. You may have been removed from it.".into());
    }
    let records = |b: &[u8]| -> Result<HashMap<String, ciborium::Value>, String> {
        let v: ciborium::Value = ciborium::de::from_reader(b).map_err(|e| e.to_string())?;
        let list = at(&v, "member_info").and_then(|v| at(v, "member_info").cloned()).and_then(|v| v.into_array().ok()).unwrap_or_default();
        Ok(list.into_iter().filter_map(|r| at(&r, "member_info").and_then(|i| at(i, "member_id").map(|k| (format!("{k:?}"), i.clone())))).collect())
    };
    let (was, is) = (records(before)?, records(after)?);
    // (The last deputy taken off: their record names none, and has no such field.)
    let none = id.starts_with("own:") && id.ends_with(":0");
    let lost = was.iter().any(|(k, v)| is.get(k).is_some_and(|n| fields(v).iter().any(|f| !fields(n).contains(f) && !(f == "deputies" && none))));
    if lost {
        return Err("River has changed, and Craftworks needs an update before you can write here.".into());
    }
    Ok(())
}
fn at<'a>(v: &'a ciborium::Value, k: &str) -> Option<&'a ciborium::Value> {
    v.as_map()?.iter().find(|(n, _)| n.as_text() == Some(k)).map(|(_, v)| v)
}
fn fields(v: &ciborium::Value) -> Vec<String> {
    v.as_map().map(|m| m.iter().filter(|(_, v)| !v.is_null()).filter_map(|(k, _)| k.as_text().map(str::to_string)).collect()).unwrap_or_default()
}

/// AN INVITE (its link, or its code): whose room, and the room's name is not in it.
pub fn invite(text: &str) -> Result<Value, String> {
    let i = Invitation::from_encoded_string(&invitation_text_from_paste(text))?;
    Ok(json!({ "owner": hex::encode(i.room.as_bytes()) }))
}

/// JOINING BY AN INVITE: an invite carries a ready-made key, which whoever sent it has too. So that key lets in ANOTHER one
/// (`seed`: 32 random bytes), made here and held by this account alone. The identity token for it, to be kept before anything
/// is written.
pub fn accept(text: &str, seed: &[u8], nick: &str, state: &[u8]) -> Result<String, String> {
    let i = Invitation::from_encoded_string(&invitation_text_from_paste(text))?;
    let s = state_of(state)?;
    let secrets: HashMap<u32, [u8; 32]> = i.room_secrets.into_iter().collect();
    if is_private(&s) && secrets.is_empty() {
        return Err("This invite has no key to this private room. Ask for a new one.".into());
    }
    let mine = SigningKey::from_bytes(seed.try_into().map_err(|_| "not a seed")?);
    let params = ChatRoomParametersV1 { owner: i.room };
    let owner = params.owner_id();
    let mut chain = s.members.get_invite_chain(&i.invitee, &params).map_err(|_| "This invite does not work any more: whoever sent it has left the room. Ask for a new one.")?;
    let invited = i.invitee.clone();
    chain.retain(|m| m.member.id() != invited.member.id());
    chain.insert(0, invited);
    let member = Member { owner_member_id: owner, invited_by: MemberId::from(&i.invitee_signing_key.verifying_key()), member_vk: mine.verifying_key() };
    let e = IdentityExport {
        room_owner: i.room,
        authorized_member: AuthorizedMember::new(member, &i.invitee_signing_key),
        signing_key: mine,
        invite_chain: chain,
        member_info: None,
        room_name: s.configuration.configuration.display.name.as_public_bytes().map(|b| b.to_vec()).or_else(|| unseal_bytes_with_secrets(&s.configuration.configuration.display.name, &secrets).ok()).map(|b| line(&String::from_utf8_lossy(&b))),
        self_nickname: Some(line(nick)),
        invitation_secrets: secrets,
    };
    let token = e.to_armored_string();
    super::identity(&token)?;
    Ok(token)
}
