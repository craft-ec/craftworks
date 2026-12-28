//! DIRECT MESSAGES: one member to another, in the room both are in, sealed to the receiver's own key. River lets ONLY the
//! receiver open one: what was sent is said here without its words (the page keeps those with the account), and only the
//! receiver can take one out of the room.

use super::talk::{named, names, shown};
use super::{line, state_of};
use river_core::invitation::Invitation;
use river_core::mention::member_id_to_hex;
use river_core::room_state::direct_messages::{advance_recipient_purges, compose_direct_message, open_direct_message_in, DirectMessagesDelta, PurgeToken};
use river_core::room_state::dm_body::{decode_body, encode_body, DirectMessageBody};
use river_core::room_state::identity::IdentityExport;
use river_core::room_state::member::MemberId;
use river_core::room_state::ChatRoomStateV1;
use serde_json::{json, Value};

fn id_of(t: PurgeToken) -> String {
    format!("direct:{}", hex::encode(t.0))
}

/// EACH ONE of this member's: `[{ id, with, name, mine, at, body, invite }]`, the oldest first. `body` is null where it was
/// sent, could not be opened, or is `opened` already; `invite`: the code of an invite to another room, sent in it.
pub fn read(token: &str, state: &[u8], opened: &[String]) -> Result<Value, String> {
    let e = IdentityExport::from_armored_string(token.trim())?;
    let s = state_of(state)?;
    let me = MemberId::from(&e.signing_key.verifying_key());
    let names = names(&s, &super::secrets(&e, &s));
    let mut all: Vec<_> = s.direct_messages.messages.iter().filter(|m| m.message.sender == me || m.message.recipient == me).collect();
    all.sort_by_key(|m| (m.message.timestamp, m.purge_token()));
    let one = |m: &&river_core::room_state::direct_messages::AuthorizedDirectMessage| {
        let (id, mine) = (id_of(m.purge_token()), m.message.sender == me);
        let with = if mine { m.message.recipient } else { m.message.sender };
        let words = (!mine && !opened.contains(&id)).then(|| open_direct_message_in(&s, &e.room_owner, &e.signing_key, m).and_then(|b| decode_body(&b)).ok()).flatten();
        let (body, invite) = match words {
            Some(DirectMessageBody::Text { text }) => (Some(text), None),
            Some(DirectMessageBody::Invite(i)) => {
                // (One for another room than it says is not passed on.)
                let code = ciborium::de::from_reader::<Invitation, _>(&i.invitation_payload[..]).ok().filter(|v| v.room == i.room_owner_vk).and_then(|v| v.to_encoded_string().ok());
                (Some(i.personal_message.unwrap_or_default()), code)
            }
            None => (None, None),
        };
        json!({ "id": id, "with": member_id_to_hex(with), "name": line(&named(&names, with)), "mine": mine, "at": m.message.timestamp.saturating_mul(1000), "body": body.map(|b| shown(&b, &names)), "invite": invite })
    };
    Ok(all.iter().map(one).collect::<Vec<_>>().into())
}

pub fn send(e: &IdentityExport, s: &ChatRoomStateV1, now_ms: u64, to: &str, body: String) -> Result<(String, DirectMessagesDelta), String> {
    let members = s.members.members.iter().map(|m| m.member.member_vk).chain([e.room_owner]);
    let vk = members.into_iter().find(|vk| member_id_to_hex(vk.into()) == to).ok_or("They are not in the room any more, so a message cannot reach them.")?;
    let key = s.member_info.kem_public_key_of((&vk).into()).ok_or("River needs a newer version on their side before they can get direct messages. They get it by opening the room in River again.")?;
    // (After what is there between the two: River tells these apart by the second alone.)
    let me = MemberId::from(&e.signing_key.verifying_key());
    let last = s.direct_messages.messages.iter().filter(|m| [m.message.sender, m.message.recipient] == [me, (&vk).into()] || [m.message.recipient, m.message.sender] == [me, (&vk).into()]).map(|m| m.message.timestamp).max();
    let now = now_ms / 1000;
    let at = last.map_or(now, |t| now.max(t.saturating_add(1)).min(now + 30));
    let m = compose_direct_message(&e.signing_key, &vk, Some(key), &e.room_owner, at, now, &encode_body(&DirectMessageBody::Text { text: body })?)
        .map_err(|e| if e.contains("exceeds") || e.contains("too large") { "Too long for a direct message.".to_string() } else { e })?;
    Ok((id_of(m.purge_token()), DirectMessagesDelta { new_messages: vec![m], advanced_purges: vec![] }))
}

/// One RECEIVED taken out of the room, for both.
pub fn forget(e: &IdentityExport, s: &ChatRoomStateV1, id: &str) -> Result<(String, DirectMessagesDelta), String> {
    let me = MemberId::from(&e.signing_key.verifying_key());
    let m = s.direct_messages.messages.iter().find(|m| m.message.recipient == me && id_of(m.purge_token()) == id).ok_or("That message is not in the room any more.")?;
    let mine = s.direct_messages.purges.iter().find(|p| p.recipient_id == me);
    // (Tombstones of what the room no longer holds stay: an older copy of the room may still bring it.)
    let p = advance_recipient_purges(&e.signing_key, &e.room_owner, mine, [m.purge_token()])?;
    Ok((id.replace("direct:", "forgotten:"), DirectMessagesDelta { new_messages: vec![], advanced_purges: vec![p] }))
}

pub(super) fn is_in(s: &ChatRoomStateV1, id: &str) -> bool {
    let has = |id: &str| s.direct_messages.messages.iter().any(|m| id_of(m.purge_token()) == id);
    match id.strip_prefix("forgotten:") {
        Some(t) => !has(&format!("direct:{t}")),
        None => has(id),
    }
}
