//! RUNNING A ROOM: made, its guests let in, somebody removed, its settings. River's program decides what each may do; here
//! is only what they sign.
//!
//! REMOVED FROM A PRIVATE ROOM, a person still holds its key, so its owner makes the next one IN THE SAME DELTA, and gives it
//! to whoever is left. (River derives it from the owner's key and its number: two devices of theirs make the same one.)
//! Somebody else who may remove people cannot make it: the owner's next look at the room does (`keys`).

use super::talk::{is_private, membership, record};
use super::{line, state_of};
use ed25519_dalek::SigningKey;
use freenet_scaffold::ComposableState;
use river_core::ecies::{generate_room_secret, seal_bytes, unseal_bytes_with_secrets};
use river_core::invitation::Invitation;
use river_core::key_derivation::derive_room_secret;
use river_core::mention::member_id_to_hex;
use river_core::room_state::member_info::MAX_DEPUTIES;
use river_core::pq_kem::published_kem_public_key;
use river_core::pq_secrets::{owner_distribution, owner_holds_key};
use river_core::room_state::ban::{AuthorizedUserBan, UserBan};
use river_core::room_state::configuration::{AuthorizedConfigurationV1, Configuration};
use river_core::room_state::identity::IdentityExport;
use river_core::room_state::member::{AuthorizedMember, Member, MemberId, MembersV1};
use river_core::room_state::member_info::{AuthorizedMemberInfo, MemberInfo};
use river_core::room_state::privacy::{PrivacyMode, RoomCipherSpec, RoomDisplayMetadata, SealedBytes};
use river_core::room_state::secret::{AuthorizedSecretVersionRecord, SecretVersionRecordV1, SecretsDelta};
use river_core::room_state::{ChatRoomParametersV1, ChatRoomStateV1, ChatRoomStateV1Delta};
use river_core::SignedTime;
use serde_json::{json, Value};
use std::collections::BTreeSet;

fn mine(e: &IdentityExport) -> bool {
    e.signing_key.verifying_key() == e.room_owner
}
fn time(now_ms: u64) -> Result<SignedTime, String> {
    SignedTime::new(now_ms / 1000, (now_ms % 1000) as u32 * 1_000_000).ok_or_else(|| "no such time".into())
}
fn fits(what: &str, text: &str, max: usize) -> Result<(), String> {
    if text.len() > max {
        return Err(format!("{what} is too long: {} of at most {max} bytes.", text.len()));
    }
    Ok(())
}

/// A NEW ROOM and its owner's identity token (`seed`: 32 random bytes, the room's own key: whoever has it runs the room).
pub fn create(seed: &[u8], name: &str, nick: &str, private: bool, now_ms: u64) -> Result<(String, Vec<u8>), String> {
    let (name, nick) = (line(name), line(nick));
    if name.is_empty() || nick.is_empty() {
        return Err("A room needs a name, and so do you in it.".into());
    }
    let sk = SigningKey::from_bytes(seed.try_into().map_err(|_| "not a seed")?);
    let vk = sk.verifying_key();
    let id = MemberId::from(&vk);
    let secret = private.then(generate_room_secret);
    let seal = |t: &str| secret.map_or_else(|| SealedBytes::public(t.as_bytes().to_vec()), |k| seal_bytes(t.as_bytes(), &k, 0));
    let c = Configuration { owner_member_id: id, privacy_mode: if private { PrivacyMode::Private } else { PrivacyMode::Public }, display: RoomDisplayMetadata { name: seal(&name), description: None }, ..Default::default() };
    fits("The name", &name, c.max_room_name)?;
    fits("Your name", &nick, c.max_nickname_size)?;
    let mut s = ChatRoomStateV1 { configuration: AuthorizedConfigurationV1::new(c, &sk), ..Default::default() };
    let info = MemberInfo { member_id: id, version: 0, preferred_nickname: seal(&nick), deputies: vec![], kem_public_key: published_kem_public_key(&sk) };
    s.member_info.member_info.push(AuthorizedMemberInfo::new_with_member_key(info, &sk));
    if let Some(k) = secret {
        let d = secrets(&sk, &s, 0, k, time(now_ms)?);
        s.secrets.versions = d.new_versions;
        s.secrets.member_key_wraps = d.new_member_key_wraps;
        s.secrets.encrypted_secrets_v2 = d.new_encrypted_secrets_v2;
    }
    let e = IdentityExport {
        room_owner: vk,
        authorized_member: AuthorizedMember::new(Member { owner_member_id: id, invited_by: id, member_vk: vk }, &sk),
        signing_key: sk,
        invite_chain: vec![],
        member_info: None,
        room_name: Some(name),
        self_nickname: Some(nick),
        invitation_secrets: secret.map(|k| (0, k)).into_iter().collect(),
    };
    let mut out = Vec::new();
    ciborium::ser::into_writer(&s, &mut out).map_err(|e| e.to_string())?;
    Ok((e.to_armored_string(), out))
}
fn secrets(sk: &SigningKey, s: &ChatRoomStateV1, version: u32, key: [u8; 32], at: SignedTime) -> SecretsDelta {
    let d = owner_distribution(sk, s, Some((version, &key)), &BTreeSet::new());
    let r = SecretVersionRecordV1 { version, cipher_spec: RoomCipherSpec::Aes256Gcm, created_at: at };
    SecretsDelta { current_version: Some(version), new_versions: vec![AuthorizedSecretVersionRecord::new(r, sk)], new_encrypted_secrets: vec![], new_member_key_wraps: d.wraps, new_encrypted_secrets_v2: d.blobs }
}

/// AN INVITE: a key of its own that whoever holds it comes in with, and the room's keys, so they read it at once.
pub fn invite(token: &str, state: &[u8], seed: &[u8]) -> Result<String, String> {
    let e = IdentityExport::from_armored_string(token.trim())?;
    let s = state_of(state)?;
    let me = MemberId::from(&e.signing_key.verifying_key());
    if !mine(&e) && !s.members.members.iter().any(|m| m.member.id() == me) {
        if crate::open::is_guest(&e) {
            return Err("You are a newcomer here. You can invite others once a member has accepted you.".into());
        }
        return Err("The room let you go because you had not written for a while. Write something there first, then invite.".into());
    }
    let keys = super::secrets(&e, &s);
    if is_private(&s) && !keys.contains_key(&s.secrets.current_version) {
        return Err("The room has a new key, and it has not reached you yet. Invite once you have it.".into());
    }
    let guest = SigningKey::from_bytes(seed.try_into().map_err(|_| "not a seed")?);
    let member = Member { owner_member_id: MemberId::from(&e.room_owner), invited_by: me, member_vk: guest.verifying_key() };
    let mut room_secrets: Vec<_> = if is_private(&s) { keys.into_iter().collect() } else { vec![] };
    room_secrets.sort();
    Invitation { room: e.room_owner, invitee: AuthorizedMember::new(member, &e.signing_key), invitee_signing_key: guest, room_secrets }.to_encoded_string()
}

/// THE DEPUTIES here, as River's app marks them for `me`: whom the owner named, `me` did, or whoever stands above `me` in the
/// line of invites (theirs may remove `me`). Naming oneself is nothing: a record is its writer's word.
pub(super) fn deputies(s: &ChatRoomStateV1, me: MemberId, owner: MemberId) -> BTreeSet<MemberId> {
    let by_id = s.members.members_by_member_id();
    let mut above = BTreeSet::from([owner, me]);
    let mut at = me;
    while let Some(m) = by_id.get(&at) {
        at = m.member.invited_by;
        if !above.insert(at) {
            break;
        }
    }
    above.iter().flat_map(|a| s.member_info.deputies_of(*a).iter().filter(move |d| *d != a)).copied().collect()
}

/// Whether `me` may remove `who`, by River's own rule: its owner anybody, a member those they let in, and whom either named.
pub(super) fn may_remove(s: &ChatRoomStateV1, me: MemberId, owner: MemberId, who: MemberId) -> bool {
    who != owner && who != me && (me == owner || MembersV1::is_ban_authorized(me, who, &s.members.members_by_member_id(), &s.member_info, owner))
}

/// Whether `me` has anybody to name a deputy over: the owner, or whoever let somebody in.
pub(super) fn may_name(s: &ChatRoomStateV1, me: MemberId, owner: MemberId) -> bool {
    me == owner || s.members.members.iter().any(|m| m.member.invited_by == me)
}

/// THIS MEMBER's OWN RECORD CHANGED: `{ do: "name", name }`, their name here; `{ do: "deputy", id, on }`, somebody who may
/// remove whom they may (the owner's: anybody), or no longer. The rest of the record stays as the room has it.
pub(super) fn own(e: &IdentityExport, s: &ChatRoomStateV1, nick: &str, w: &Value) -> Result<(String, ChatRoomStateV1Delta), String> {
    let (me, owner) = (MemberId::from(&e.signing_key.verifying_key()), MemberId::from(&e.room_owner));
    let (members, given) = membership(e, s, nick);
    // (What `membership` sends with a write is theirs too: changed on top of it, one record goes.)
    let held = given.as_ref().and_then(|g| g.iter().find(|i| i.member_info.member_id == me)).or_else(|| s.member_info.canonical(me));
    let mut info = held.ok_or("You have no name in this room yet. Write something first.")?.member_info.clone();
    info.version = info.version.checked_add(1).ok_or("no more versions")?;
    if w["do"] == "name" {
        let name = line(w["name"].as_str().unwrap_or_default());
        if name.is_empty() {
            return Err("Type a name.".into());
        }
        fits("The name", &name, s.configuration.configuration.max_nickname_size)?;
        let v = s.secrets.current_version;
        info.preferred_nickname = if !is_private(s) {
            SealedBytes::public(name.into_bytes())
        } else {
            seal_bytes(name.as_bytes(), super::secrets(e, s).get(&v).ok_or("The room has a new key, and it has not reached you yet.")?, v)
        };
    } else {
        let who = w["id"].as_str().unwrap_or_default();
        let id = s.members.members.iter().map(|m| m.member.id()).find(|id| member_id_to_hex(*id) == who).ok_or("They are not in the room any more.")?;
        info.deputies.retain(|d| *d != id);
        if w["on"] == true {
            if id == me || !may_name(s, me, owner) {
                return Err("Only the room's owner, or somebody who invited others, can name a deputy.".into());
            }
            if info.deputies.len() >= MAX_DEPUTIES {
                return Err(format!("At most {MAX_DEPUTIES} deputies."));
            }
            info.deputies.push(id);
        }
    }
    let id = format!("own:{}:{}:{}", member_id_to_hex(me), info.version, info.deputies.len());
    Ok((id, ChatRoomStateV1Delta { members, member_info: Some(vec![AuthorizedMemberInfo::new_with_member_key(info, &e.signing_key)]), ..Default::default() }))
}

/// `{ do: "out", id }`: SOMEBODY REMOVED, with whoever they let in, and not to come back with that key.
pub(super) fn out(e: &IdentityExport, s: &ChatRoomStateV1, nick: &str, now_ms: u64, who: &str) -> Result<(String, ChatRoomStateV1Delta), String> {
    let (me, owner) = (MemberId::from(&e.signing_key.verifying_key()), MemberId::from(&e.room_owner));
    if let Some(r) = crate::open::out(e, s, time(now_ms)?, who) {
        return r;
    }
    let id = s.members.members.iter().map(|m| m.member.id()).find(|id| member_id_to_hex(*id) == who).ok_or("They are not in the room any more.")?;
    if !may_remove(s, me, owner, id) {
        return Err("Only the room's owner, or whoever let them in, can remove them.".into());
    }
    let ban = UserBan { owner_member_id: owner, banned_at: time(now_ms)?, banned_user: id };
    let (members, member_info) = membership(e, s, nick);
    let mut d = ChatRoomStateV1Delta { bans: Some(vec![AuthorizedUserBan::new(ban, me, &e.signing_key)]), members, member_info, ..Default::default() };
    if mine(e) && is_private(s) {
        let mut left = s.clone();
        left.apply_delta(s, &ChatRoomParametersV1 { owner: e.room_owner }, &Some(d.clone()))?;
        d.secrets = Some(next(e, &left, now_ms)?);
    }
    let version = d.secrets.as_ref().and_then(|x| x.current_version).unwrap_or(s.secrets.current_version);
    Ok((format!("out:{who}:{version}"), d))
}
/// The room's NEXT KEY, for whoever is in it now.
fn next(e: &IdentityExport, s: &ChatRoomStateV1, now_ms: u64) -> Result<SecretsDelta, String> {
    if !owner_holds_key(&e.signing_key, s) {
        return Err("The room's key could not be changed. Try again in a moment.".into());
    }
    let v = s.secrets.current_version.checked_add(1).ok_or("no more keys")?;
    // (Never dated before the removal it answers: `keys` would make another.)
    let at = s.bans.0.iter().map(|b| b.ban.banned_at).chain([time(now_ms)?]).max().expect("one");
    Ok(secrets(&e.signing_key, s, v, derive_room_secret(&e.signing_key.to_bytes(), &e.room_owner, v), at))
}
/// THE OWNER's SHARE, whenever they look at a private room: its next key, where somebody was removed since the newest was
/// made (by a deputy, or a client that does not); else each key somebody in it lacks (who joined by an older invite, or
/// published their half late). Nothing to give: `None`.
pub(super) fn keys(e: &IdentityExport, s: &ChatRoomStateV1, now_ms: u64) -> Result<Option<(String, ChatRoomStateV1Delta)>, String> {
    if !mine(e) || !is_private(s) || !owner_holds_key(&e.signing_key, s) {
        return Ok(None);
    }
    let owner = MemberId::from(&e.room_owner);
    let here = s.members.members_by_member_id();
    let made = s.secrets.versions.iter().filter(|v| v.record.version == s.secrets.current_version).map(|v| v.record.created_at).max();
    let removed = |b: &AuthorizedUserBan| !here.contains_key(&b.ban.banned_user) && (b.banned_by == owner || here.contains_key(&b.banned_by));
    let secrets = if s.bans.0.iter().any(|b| removed(b) && made.is_none_or(|m| b.ban.banned_at > m)) {
        next(e, s, now_ms)?
    } else {
        let d = owner_distribution(&e.signing_key, s, None, &BTreeSet::new());
        if d.wraps.is_empty() && d.blobs.is_empty() {
            return Ok(None);
        }
        SecretsDelta { current_version: None, new_versions: vec![], new_encrypted_secrets: vec![], new_member_key_wraps: d.wraps, new_encrypted_secrets_v2: d.blobs }
    };
    let id = secrets.new_encrypted_secrets_v2.last().map(|b| format!("key:{}:{}", member_id_to_hex(b.secret.member_id), b.secret.secret_version));
    Ok(id.map(|id| (id, ChatRoomStateV1Delta { secrets: Some(secrets), ..Default::default() })))
}

/// What the room says of itself, and its limits.
pub(super) fn about(e: &IdentityExport, s: &ChatRoomStateV1) -> Value {
    let c = &s.configuration.configuration;
    let open = |b: &SealedBytes| unseal_bytes_with_secrets(b, &super::secrets(e, s)).ok().map(|b| String::from_utf8_lossy(&b).trim().chars().take(2000).collect::<String>());
    json!({ "name": open(&c.display.name).map(|n| line(&n)), "description": c.display.description.as_ref().and_then(open), "members": c.max_members, "messages": c.max_recent_messages, "size": c.max_message_size, "open": crate::open::about(c).0, "listed": crate::open::about(c).1 })
}
/// `{ do: "set", name?, description?, members?, messages?, size? }`: THE ROOM's SETTINGS, its owner's alone.
pub(super) fn set(e: &IdentityExport, s: &ChatRoomStateV1, w: &Value) -> Result<(String, ChatRoomStateV1Delta), String> {
    if !mine(e) {
        return Err("Only the room's owner changes its settings.".into());
    }
    let held = &s.configuration.configuration;
    let v = s.secrets.current_version;
    let key = super::secrets(e, s).get(&v).copied();
    let seal = |t: &str| match key {
        _ if !is_private(s) => Ok(SealedBytes::public(t.as_bytes().to_vec())),
        Some(k) => Ok(seal_bytes(t.as_bytes(), &k, v)),
        None => Err("The room's key is not here, so its settings cannot be changed."),
    };
    let mut c = held.clone();
    c.configuration_version = held.configuration_version.checked_add(1).ok_or("no more versions")?;
    if let Some(n) = w["name"].as_str().map(line) {
        if n.is_empty() {
            return Err("A room needs a name.".into());
        }
        fits("The name", &n, c.max_room_name)?;
        c.display.name = seal(&n)?;
    }
    if let Some(d) = w["description"].as_str().map(str::trim) {
        fits("The description", d, c.max_room_description)?;
        c.display.description = if d.is_empty() { None } else { Some(seal(d)?) };
    }
    if let Some(on) = w["open"].as_bool() {
        crate::open::set(&mut c, on, w["epoch"].as_u64().ok_or("no epoch")? as u32)?;
    }
    if let Some(on) = w["listed"].as_bool() {
        crate::open::list(&mut c, on)?;
    }
    // (Within what a room can carry: its whole state goes to every member at each change.)
    for (k, name, at, range) in [("members", "Members", &mut c.max_members, 1..=1000), ("messages", "Messages kept", &mut c.max_recent_messages, 10..=1000), ("size", "The longest message", &mut c.max_message_size, 100..=10_000)] {
        let Some(n) = w[k].as_u64() else { continue };
        let n = n as usize;
        if n != *at && !range.contains(&n) {
            return Err(format!("{name}: from {} to {}.", range.start(), range.end()));
        }
        *at = n;
    }
    let p = ChatRoomParametersV1 { owner: e.room_owner };
    c.normalize_for_signing(held, &p);
    if let Some(why) = c.signing_refusal(&p) {
        return Err(why);
    }
    let a = AuthorizedConfigurationV1::new(c, &e.signing_key);
    Ok((set_id(&a), ChatRoomStateV1Delta { configuration: Some(a), member_info: record(e, s, "", false).map(|r| vec![r]), ..Default::default() }))
}
fn set_id(c: &AuthorizedConfigurationV1) -> String {
    format!("set:{}", hex::encode(&c.signature.to_bytes()[..12]))
}

/// `talk::took`, of these.
pub(super) fn is_in(s: &ChatRoomStateV1, id: &str) -> Option<bool> {
    let mut p = id.split(':');
    let (what, who, v) = (p.next()?, p.next()?, p.next().and_then(|v| v.parse::<u32>().ok()));
    match what {
        "out" => Some(!s.members.members.iter().any(|m| member_id_to_hex(m.member.id()) == who) && s.secrets.current_version >= v?),
        "key" => Some(s.secrets.encrypted_secrets_v2.iter().any(|b| member_id_to_hex(b.secret.member_id) == who && Some(b.secret.secret_version) == v)),
        "own" => Some(s.member_info.member_info.iter().map(|i| &i.member_info).any(|i| format!("own:{}:{}:{}", member_id_to_hex(i.member_id), i.version, i.deputies.len()) == id)),
        "set" => Some(set_id(&s.configuration) == id),
        _ => crate::open::is_in(s, what, who),
    }
}

/// The room whose invite this is, as a direct message carries it.
pub(super) fn carried(code: &str, note: &str) -> Result<river_core::room_state::dm_body::DirectMessageBody, String> {
    let i = Invitation::from_encoded_string(code)?;
    let mut b = Vec::new();
    ciborium::ser::into_writer(&i, &mut b).map_err(|e| e.to_string())?;
    let note = Some(note.trim().to_string()).filter(|n| !n.is_empty());
    Ok(river_core::room_state::dm_body::DirectMessageBody::Invite(Box::new(river_core::room_state::dm_body::InvitePayload { room_owner_vk: i.room, invitation_payload: b, personal_message: note })))
}
