//! ROOMS ANYONE CAN JOIN (River's `public_admission`): no invite, a key of one's own and a little work done by the browser,
//! bound to that key and this room. A NEWCOMER is in no list of members: the room keeps their entry only while it holds one
//! of their messages, the newest two of them, and as many newcomers as its owner allows. Whoever is a member may ACCEPT one
//! (River: sponsor), which makes them an ordinary member, invited by that one. The owner, or a deputy of theirs, may ban one.
//!
//! A newcomer's identity token names nobody who let them in: its membership is their own word (`is_guest`), never sent, and
//! replaced by the room's record of them once somebody accepts them (`settled`).

use super::talk::is_private;
use super::{key58, line, state_of};
use ed25519_dalek::{SigningKey, VerifyingKey};
use river_core::mention::member_id_to_hex;
use river_core::room_state::admission::{admission_requirements, admission_status, AdmissionRequirements, AdmissionStatus, NeedsAdmissionReason, PowRequirement, PowSolver, PowStep};
use river_core::room_state::configuration::Configuration;
use river_core::room_state::identity::IdentityExport;
use river_core::room_state::member::{AuthorizedMember, Member, MemberId, MembersDelta};
use river_core::room_state::provisional::{active_policy, AdmissionEvidence, AuthorizedProvisionalBan, AuthorizedProvisionalMember, PowPolicy, ProvisionalBan, ProvisionalDelta, ProvisionalMember, PublicRoomPolicy};
use river_core::room_state::{ChatRoomParametersV1, ChatRoomStateV1, ChatRoomStateV1Delta};
use river_core::SignedTime;
use serde_json::{json, Value};

/// What River's app and `riverctl` open a room with (`ui/src/util/open_admission.rs`).
const BITS: u8 = 20;
const NEWCOMERS: u32 = 8;
const BANS: u32 = 16;
const USER_BANS: usize = 100;

pub(super) fn is_guest(e: &IdentityExport) -> bool {
    let m = &e.authorized_member.member;
    m.member_vk != e.room_owner && m.invited_by == m.id()
}
fn is_member(s: &ChatRoomStateV1, vk: &VerifyingKey) -> bool {
    s.members.members.iter().any(|m| m.member.member_vk == *vk)
}

/// WHOSE ROOM a public address names: River's link (`…/?room=KEY`), or the key alone.
pub fn address(text: &str) -> Result<String, String> {
    let t = text.trim();
    let at = t.rsplit_once("room=").map_or(t, |(_, k)| k);
    let end = at.find(|c: char| !c.is_ascii_alphanumeric()).unwrap_or(at.len());
    if t.contains("room=") || end == at.len() {
        return Ok(hex::encode(key58(&at[..end])?.as_bytes()));
    }
    Err("not a room's address".into())
}

/// A NEWCOMER's IDENTITY (`seed`: 32 random bytes), to be kept before anything is written. `Err`: why nobody comes in so.
pub fn newcomer(owner: &str, seed: &[u8], nick: &str, state: &[u8]) -> Result<String, String> {
    let s = state_of(state)?;
    let c = &s.configuration.configuration;
    if is_private(&s) {
        return Err("This is a private room. You need an invite from one of its members.".into());
    }
    if requirement(c).is_none() {
        return Err("This room takes only people with an invite. Ask one of its members for one.".into());
    }
    let nick = line(nick);
    if nick.is_empty() || nick.len() > c.max_nickname_size {
        return Err(format!("Choose a name of at most {} letters.", c.max_nickname_size));
    }
    token(owner, seed, Some(nick), &s)
}
/// ACCEPTED: their token as a member's, with who let them in, which River takes too. `None`: a newcomer still, or never one.
pub fn settled(token: &str, state: &[u8]) -> Result<Option<String>, String> {
    let e = IdentityExport::from_armored_string(token.trim())?;
    let s = state_of(state)?;
    let vk = e.signing_key.verifying_key();
    let Some(m) = is_guest(&e).then(|| s.members.members.iter().find(|m| m.member.member_vk == vk)).flatten() else { return Ok(None) };
    let chain = s.members.get_invite_chain(m, &ChatRoomParametersV1 { owner: e.room_owner })?;
    let me = m.member.id();
    let t = IdentityExport { authorized_member: m.clone(), invite_chain: chain.into_iter().filter(|c| c.member.id() != me).collect(), ..e }.to_armored_string();
    super::identity(&t)?;
    Ok(Some(t))
}

fn requirement(c: &Configuration) -> Option<PowRequirement> {
    match admission_requirements(c) {
        AdmissionRequirements::Open { pow, quota, .. } if quota > 0 => pow,
        _ => None,
    }
}
fn entry(e: &IdentityExport, nonce: u64) -> AuthorizedProvisionalMember {
    AuthorizedProvisionalMember::new(&e.room_owner, ProvisionalMember { member_vk: e.signing_key.verifying_key(), evidence: AdmissionEvidence::Pow { nonce } }, &e.signing_key)
}
/// WHERE THIS NEWCOMER STANDS, with the work they did (`nonce`): "in" (they can write), "work" (to be done, or done again: the
/// room changed what it asks); `Err`: they cannot come in now, and why.
pub fn stand(token: &str, state: &[u8], nonce: Option<u64>, now_ms: u64) -> Result<&'static str, String> {
    let e = IdentityExport::from_armored_string(token.trim())?;
    let s = state_of(state)?;
    let at = SignedTime::new(now_ms / 1000, 0).ok_or("no such time")?;
    let proof = nonce.map(|n| entry(&e, n));
    let status = admission_status(&s, &ChatRoomParametersV1 { owner: e.room_owner }, &e.signing_key.verifying_key(), proof.as_ref(), at.into());
    let AdmissionStatus::NeedsAdmission { reason, .. } = status else {
        return if status == AdmissionStatus::Banned { Err("You were removed from this room.".into()) } else { Ok("in") };
    };
    if requirement(&s.configuration.configuration).is_none() {
        return Err("This room no longer takes people without an invite. Ask one of its members for one.".into());
    }
    match reason {
        NeedsAdmissionReason::Pruned => Ok("in"),
        NeedsAdmissionReason::NeverAdmitted | NeedsAdmissionReason::PolicyChanged(_) => Ok("work"),
        NeedsAdmissionReason::RoomFull => Err("The room has no free place for a newcomer right now. Try again later, or ask a member for an invite.".into()),
        NeedsAdmissionReason::Shadowed => Err("Somebody in this room has the same number as you. Remove the room here and join again.".into()),
    }
}
/// THE WORK, a slice at a time.
pub struct Work(PowSolver);
impl Work {
    pub fn new(token: &str, state: &[u8]) -> Result<Work, String> {
        let e = IdentityExport::from_armored_string(token.trim())?;
        let ask = requirement(&state_of(state)?.configuration.configuration).ok_or("This room no longer takes people without an invite.")?;
        Ok(Work(PowSolver::new(&e.room_owner, &e.signing_key.verifying_key(), &ask, ask.difficulty_bits)))
    }
    /// `budget` more tries: the number that does it, once found.
    pub fn step(&mut self, budget: u64) -> Option<u64> {
        match self.0.step(budget) {
            PowStep::Found { nonce, .. } => Some(nonce),
            PowStep::Progress { .. } => None,
        }
    }
}
/// What goes with a newcomer's write: their entry, where the room does not hold it (it left with their last message).
pub(super) fn with(e: &IdentityExport, s: &ChatRoomStateV1, nonce: Option<u64>) -> Result<Option<ProvisionalDelta>, String> {
    let vk = e.signing_key.verifying_key();
    if !is_guest(e) || is_member(s, &vk) || s.provisional.entries.iter().any(|x| x.provisional.member_vk == vk) {
        return Ok(None);
    }
    Ok(Some(ProvisionalDelta { entries: vec![entry(e, nonce.ok_or("Your browser has not done the room's puzzle yet. Try again.")?)], bans: vec![] }))
}

/// THE NEWCOMERS here: in no list of members, not banned.
pub(super) fn newcomers(s: &ChatRoomStateV1, owner: MemberId) -> Vec<(MemberId, VerifyingKey)> {
    s.provisional.entries.iter().map(|x| (x.member_id(), x.provisional.member_vk)).filter(|(id, _)| *id != owner && !s.members.members.iter().any(|m| m.member.id() == *id) && !s.provisional.bans.iter().any(|b| b.ban.target == *id)).collect()
}
/// Whether `me` may accept a newcomer: a member, while the room is not nearly full (River keeps the last tenth for invites).
pub(super) fn may_accept(e: &IdentityExport, s: &ChatRoomStateV1) -> bool {
    let vk = e.signing_key.verifying_key();
    (vk == e.room_owner || is_member(s, &vk)) && s.members.members.len() * 10 < s.configuration.configuration.max_members * 9
}
/// Whether `me` may ban one: the owner, or whom the owner named.
pub(super) fn may_ban(e: &IdentityExport, s: &ChatRoomStateV1) -> bool {
    let vk = e.signing_key.verifying_key();
    vk == e.room_owner || (is_member(s, &vk) && s.member_info.deputies_of(MemberId::from(&e.room_owner)).contains(&MemberId::from(&vk)))
}
fn one(s: &ChatRoomStateV1, owner: MemberId, who: &str) -> Option<(MemberId, VerifyingKey)> {
    let mut all = newcomers(s, owner).into_iter().filter(|(id, _)| member_id_to_hex(*id) == who);
    all.next().filter(|_| all.next().is_none())
}
/// `{ do: "accept", id }`.
pub(super) fn accept(e: &IdentityExport, s: &ChatRoomStateV1, who: &str) -> Result<(String, ChatRoomStateV1Delta), String> {
    let owner = MemberId::from(&e.room_owner);
    let (_, vk) = one(s, owner, who).ok_or("They are not a newcomer in this room any more.")?;
    if !may_accept(e, s) {
        return Err("Only a member can accept a newcomer, and only while the room is not nearly full. If the room let you go for not writing, write something first.".into());
    }
    let member = Member { owner_member_id: owner, invited_by: MemberId::from(&e.signing_key.verifying_key()), member_vk: vk };
    Ok((format!("in:{who}:0"), ChatRoomStateV1Delta { members: Some(MembersDelta::new(vec![AuthorizedMember::new(member, &e.signing_key)])), ..Default::default() }))
}
/// `{ do: "out", id }` of a newcomer: banned, their messages gone. `None`: not a newcomer.
pub(super) fn out(e: &IdentityExport, s: &ChatRoomStateV1, now: SignedTime, who: &str) -> Option<Result<(String, ChatRoomStateV1Delta), String>> {
    let (target, _) = one(s, MemberId::from(&e.room_owner), who)?;
    if !may_ban(e, s) {
        return Some(Err("Only the room's owner, or a deputy of theirs, can remove a newcomer.".into()));
    }
    let ban = AuthorizedProvisionalBan::new(&e.room_owner, ProvisionalBan { banned_by: MemberId::from(&e.signing_key.verifying_key()), banned_at: now, target }, &e.signing_key);
    Some(Ok((format!("ban:{who}:0"), ChatRoomStateV1Delta { provisional: Some(ProvisionalDelta { entries: vec![], bans: vec![ban] }), ..Default::default() })))
}
/// `talk::took`, of these.
pub(super) fn is_in(s: &ChatRoomStateV1, what: &str, who: &str) -> Option<bool> {
    match what {
        "in" => Some(s.members.members.iter().any(|m| member_id_to_hex(m.member.id()) == who)),
        "ban" => Some(s.provisional.bans.iter().any(|b| member_id_to_hex(b.ban.target) == who)),
        _ => None,
    }
}
/// THE ROOM OPENED to anyone, or closed, by its owner. `epoch`: a new number nobody could work ahead for.
pub(super) fn set(c: &mut Configuration, on: bool, epoch: u32) -> Result<(), String> {
    if on == c.public_admission.is_some() {
        return Ok(());
    }
    if on && c.privacy_mode == river_core::room_state::privacy::PrivacyMode::Private {
        return Err("A private room is only for people with an invite.".into());
    }
    c.public_admission = on.then(|| PublicRoomPolicy { listed: false, max_provisional: NEWCOMERS, max_provisional_messages: (c.max_recent_messages / 10).clamp(1, 500) as u32, max_provisional_bans: BANS, pow: Some(PowPolicy { difficulty_bits: BITS, epoch }) });
    if on {
        c.max_user_bans = c.max_user_bans.max(USER_BANS);
    }
    Ok(())
}
/// ASKED TO BE LISTED (River: "List in Discover"), or no longer: Atlas lists a room that says so once it comes upon its link.
pub(super) fn list(c: &mut Configuration, on: bool) -> Result<(), String> {
    match &mut c.public_admission {
        Some(p) => p.listed = on,
        None if on => return Err("Only a room anyone can join can be listed.".into()),
        None => {}
    }
    Ok(())
}
/// What a room says of it: whether anyone can come in, whether it asks to be listed.
pub(super) fn about(c: &Configuration) -> (Value, Value) {
    (json!(active_policy(c).is_some() && requirement(c).is_some()), json!(c.public_admission.as_ref().is_some_and(|p| p.listed)))
}

/// SOMEBODY LOOKING AT A PUBLIC ROOM they are not in: a token to read it with, by a key nobody keeps.
pub fn onlooker(owner: &str, seed: &[u8], state: &[u8]) -> Result<String, String> {
    let s = state_of(state)?;
    if is_private(&s) {
        return Err("This is a private room. You need an invite from one of its members.".into());
    }
    token(owner, seed, None, &s)
}
fn token(owner: &str, seed: &[u8], nick: Option<String>, s: &ChatRoomStateV1) -> Result<String, String> {
    let vk = super::key(&super::b32(owner)?)?;
    let sk = SigningKey::from_bytes(seed.try_into().map_err(|_| "not a seed")?);
    let e = IdentityExport {
        room_owner: vk,
        authorized_member: AuthorizedMember::new(Member { owner_member_id: MemberId::from(&vk), invited_by: MemberId::from(&sk.verifying_key()), member_vk: sk.verifying_key() }, &sk),
        signing_key: sk,
        invite_chain: vec![],
        member_info: None,
        room_name: s.configuration.configuration.display.name.as_public_bytes().map(|b| line(&String::from_utf8_lossy(b))),
        self_nickname: nick,
        invitation_secrets: Default::default(),
    };
    Ok(e.to_armored_string())
}
