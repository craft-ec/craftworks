//! A SPACE's HISTORY HANDED OVER (FOUNDATION "Members and keys" (f), #68 live 11-03): ONE rule, the page's and the
//! node's — what a history ask is, when it is answered, and what the answer is.
//!
//! An ask (a member whose tables are sealed with an epoch it was never given): `{ kind: "history-ask", space, from,
//! below, at }` in a member's inbox. Answered only when the asker is a member of the space's list NOW, with every
//! epoch secret held, once for each ASK — (space, asker, bound, `at`): an ask not answered is asked again with a new
//! `at` (R7: the asker retries, the side that can see the host's copy) — each answerer answers an asker's bound once
//! (its PUT refused, again) and the other members' nodes answer the re-ask — `{ kind: "history",
//! space, from, epochs: [[epoch, secret hex]…], at }`, sealed to the asker's inbox key in its inbox; the asker keeps
//! it whoever sent it.

/// A history ask, as read from an inbox item: the space (hex), the asking account (DID), its bound and when it was
/// asked (`at`, the asker's clock; none: 0).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Ask {
    pub space: String,
    pub from: String,
    pub below: u64,
    pub at: u64,
}

/// The ask an inbox item is, if it is one (its kind, a space, an asker; a bound and an `at` read as the page writes
/// them — numbers, none: 0).
pub fn ask(item: &serde_json::Value) -> Option<Ask> {
    if item["kind"].as_str()? != "history-ask" {
        return None;
    }
    let space = item["space"].as_str()?.to_lowercase();
    let from = item["from"].as_str()?.to_string();
    if space.len() != 64 || !space.bytes().all(|b| b.is_ascii_hexdigit()) || !from.starts_with("did:craftec:") {
        return None;
    }
    let n = |k: &str| item[k].as_f64().filter(|b| b.is_finite() && *b > 0.0).map(|b| b as u64).unwrap_or(0);
    Some(Ask { space, from, below: n("below"), at: n("at") })
}

/// Each ASK is answered ONCE by each answerer: its key (`history:<space>|<from>|<below>|<at>`) — a re-ask (a new `at`)
/// is answered again.
pub fn done_key(a: &Ask) -> String {
    format!("history:{}|{}|{}|{}", a.space, a.from, a.below, a.at)
}

/// THE ANSWER, or none: the asker not a member of the list now (`member`), or nothing held. `epochs`: what the answerer
/// holds of the space — EVERY one handed, not only those below the ask's bound (11-03, k68 live: a newcomer's first
/// gap named an early epoch, its tables were then sealed with a later one, and its second ask was never answered —
/// a member of the list now is owed every generation, as its placement would give it the newest). `me`: the
/// answering account (DID).
pub fn answer(a: &Ask, member: bool, epochs: &[(u64, [u8; 32])], me: &str, at: u64) -> Option<serde_json::Value> {
    if !member {
        return None;
    }
    let hex = |s: &[u8; 32]| s.iter().map(|b| format!("{b:02x}")).collect::<String>();
    let given: Vec<serde_json::Value> = epochs.iter().map(|(e, s)| serde_json::json!([e, hex(s)])).collect();
    if given.is_empty() {
        return None;
    }
    Some(serde_json::json!({ "kind": "history", "space": a.space, "from": me, "epochs": given, "at": at }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// THE ONE RULE: an ask read; answered only for a member, with every epoch held (past its bound too); nothing to
    /// hand — no answer; one key per ask — a higher bound or a re-ask (a new `at`) answered again.
    #[test]
    fn a_history_ask_is_answered_for_a_member_with_every_epoch_once_per_ask() {
        let sp = "ab".repeat(32);
        let it = json!({ "kind": "history-ask", "space": sp, "from": "did:craftec:C", "below": 30, "at": 1 });
        let a = ask(&it).expect("an ask");
        assert_eq!(a, Ask { space: sp.clone(), from: "did:craftec:C".into(), below: 30, at: 1 });
        let held = [(10u64, [1u8; 32]), (29, [2; 32]), (30, [3; 32]), (99, [4; 32])];
        let v = answer(&a, true, &held, "did:craftec:A", 7).expect("answered");
        assert_eq!(v, json!({ "kind": "history", "space": sp, "from": "did:craftec:A", "epochs": [[10, "01".repeat(32)], [29, "02".repeat(32)], [30, "03".repeat(32)], [99, "04".repeat(32)]], "at": 7 }), "every epoch held, past the bound too");
        assert_eq!(answer(&a, false, &held, "did:craftec:A", 7), None, "not a member: none");
        assert_eq!(answer(&a, true, &[], "did:craftec:A", 7), None, "nothing held: none");
        assert_eq!(done_key(&a), format!("history:{sp}|did:craftec:C|30|1"));
        let higher = ask(&json!({ "kind": "history-ask", "space": sp, "from": "did:craftec:C", "below": 100, "at": 1 })).unwrap();
        assert_ne!(done_key(&higher), done_key(&a), "a higher bound is asked (and answered) again");
        let again = ask(&json!({ "kind": "history-ask", "space": sp, "from": "did:craftec:C", "below": 30, "at": 2 })).unwrap();
        assert_ne!(done_key(&again), done_key(&a), "a re-ask (a new at) is answered again");
        assert_eq!(ask(&json!({ "kind": "history", "space": sp, "from": "did:craftec:C" })), None, "not an ask");
        assert_eq!(ask(&json!({ "kind": "history-ask", "space": "zz", "from": "did:craftec:C" })), None, "no space");
    }
}
