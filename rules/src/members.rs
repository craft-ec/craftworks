//! MEMBERS AND KEYS (FOUNDATION "Members and keys", the design of 10-17): every encrypted thing is a MEMBER LIST and KEYS
//! (an MLS group) that let exactly those members read. The list is the only decision; the keys follow it, by two rules
//! here — the page runs them through the core, the identity delegate natively:
//!
//! - IN, by the listed device itself: an MLS EXTERNAL COMMIT from the group's published info (`mls::enter`), its own old
//!   entry out in the same commit. Nobody answers anything; nobody else need be online.
//! - EVERY ENTRY CHECKED (`mls::entry_ok`, beside the group it checks): a reader takes a position's lowest entry that MLS applies AND the list allows —
//!   the committer listed, everyone it adds listed, an external commit taking out only the committer's own entry. An
//!   outsider's entry is skipped by every reader (it never holds a position).
//! - OUT: every member of an account the list no longer names, by whoever reconciles first (`groups::Group::reconcile`,
//!   page and node) — no turns (10-30: the MLS-era `follow` and its takeover wait removed, unused since BeeKEM).
//!
//! (Before, 10-03 → 10-16: members' nodes ANSWERED a device's posted key by re-adding it — asks, answers, windows and
//! turns; ~60 fixes and eight review rounds never closed it. MLS already lets a member enter by itself.)
use crate::admission::turn;

/// How many listed members besides the owner publish an epoch's GROUP INFO from their nodes (FOUNDATION "Members and
/// keys" 4): what a listed device with no key enters from when the owner's node is away — bounded, so a door holds a
/// few copies an epoch, never one per member.
pub const INFO_PUBLISHERS: i64 = 2;

/// Whether `me`'s node publishes epoch `epoch`'s group info: the OWNER's always; of the other members holding keys
/// (`followers`), the first `INFO_PUBLISHERS` in turn for that epoch (`admission::turn` — the same ranking everywhere).
/// AN EPOCH's DOOR ENTRIES (page and node): the opened door items that are an entry (`k: "enter"`) at that epoch,
/// each its entry text.
pub fn door_entries(items: &[serde_json::Value], epoch: u64) -> Vec<String> {
    items.iter().filter(|v| v["k"] == "enter" && v["e"].as_u64() == Some(epoch)).filter_map(|v| v["entry"].as_str().map(str::to_string)).collect()
}

/// THE FOLLOWERS: the listed accounts the group holds (page and node — who takes turns on the group's work).
pub fn followers(listed: &[String], in_group: &[String]) -> Vec<String> {
    listed.iter().filter(|d| in_group.contains(d)).cloned().collect()
}

pub fn publishes_info(me: &str, owner: &str, followers: &[String], epoch: u64) -> bool {
    if me == owner {
        return true;
    }
    let others: Vec<String> = followers.iter().filter(|d| d.as_str() != owner).cloned().collect();
    let k = turn(&format!("info|{epoch}"), &others, me);
    (0..INFO_PUBLISHERS).contains(&k)
}

/// A space's KEY OPERATIONS (`pub-keyops`, page and node one format): a row per operation, keyed by its SHA-256 (hex);
/// its value the operation (hex) — or, one too large for a row (a row holds 64 KB: a worst-case rotation from ~270
/// members), `{ "file": <ref> }`, a public file of the space whose bytes hash to the key.
pub const KEYOP_ROW: usize = 60000;
pub fn keyop_key(op: &[u8]) -> String {
    use sha2::Digest;
    craftworks_identity::hex(sha2::Sha256::digest(op))
}
/// Whether an operation goes in its row (else as a file the row names).
pub fn keyop_inline(op: &[u8]) -> bool {
    2 * op.len() <= KEYOP_ROW
}
/// A row's operation, or the file it names.
#[derive(Debug, Clone, PartialEq)]
pub enum KeyopRow {
    Op(Vec<u8>),
    File(serde_json::Value),
}
pub fn keyop_row(value: &str) -> Option<KeyopRow> {
    if value.starts_with('{') {
        let f = serde_json::from_str::<serde_json::Value>(value).ok()?.get("file")?.clone();
        return Some(KeyopRow::File(f));
    }
    craftworks_identity::unhex(value).map(KeyopRow::Op)
}
/// A MEMBER's BINDING beside its add (#68, FOUNDATION "THE BINDING TRAVELS WITH THE ADD"): the row `b/<member hex>` in
/// the adder's key-operations feed, its value the member's card value (`{ cred, leaf }`) as the adder read it. (Not an
/// operation: `keyop_row` reads none from it — older readers skip it.) `binding_member`: the member a row key names.
pub const BINDING: &str = "b/";
pub fn binding_key(member: &[u8; 32]) -> String {
    format!("{BINDING}{}", craftworks_identity::hex(member))
}
pub fn binding_member(key: &str) -> Option<[u8; 32]> {
    craftworks_identity::unhex(key.strip_prefix(BINDING)?).and_then(|b| b.try_into().ok())
}
/// A DEPARTED DEVICE's RECORD BESIDE ITS REMOVAL (G2c 3e, I-g): the row `d/<device hex>` in the remover's key-operations
/// feed, written in the SAME step as the removal, its value the `departed` row the remover records for that device
/// (`{ did, heads, at }`). The record travels with the removal: a remover away before its `departed` write leaves it to
/// its successor, who writes the same bytes. (Not an operation: `keyop_row` reads none from it — older readers skip it.)
pub const DEPARTED: &str = "d/";
pub fn departed_key(device: &[u8; 32]) -> String {
    format!("{DEPARTED}{}", craftworks_identity::hex(device))
}
pub fn departed_device(key: &str) -> Option<[u8; 32]> {
    craftworks_identity::unhex(key.strip_prefix(DEPARTED)?).and_then(|b| b.try_into().ok())
}
/// A file's bytes taken as its row's operation: only when they hash to the row's key.
pub fn keyop_file_ok(key: &str, bytes: &[u8]) -> bool {
    keyop_key(bytes) == key
}

/// THE ACCOUNT's SEALING KEYS (page and node — one derivation, 11-01: the labels were copied into both, and one side
/// changed alone would leave the other unable to open `k/` or `m/` rows): SHA-256 of the label and the generation's
/// (or MLS epoch's) secret.
/// - `data_seal_key`: the new data seed sealed for the devices that stay (K8.7, `k/<seq>/<n>`).
/// - `mls_seal_key`: a generation sealed with the account's last MLS epoch (`m/<n>/<epoch>` — that epoch's secret as
///   the identity KEEPS it: no MLS code, K8.6 6c).
pub fn data_seal_key(secret: &[u8; 32]) -> [u8; 32] {
    use sha2::Digest;
    sha2::Sha256::new().chain_update(b"craftworks 2026-10-27 account data seed, generation-sealed").chain_update(secret).finalize().into()
}
pub fn mls_seal_key(secret: &[u8; 32]) -> [u8; 32] {
    use sha2::Digest;
    sha2::Sha256::new().chain_update(b"craftworks 2026-10-26 account generation, mls-sealed").chain_update(secret).finalize().into()
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_keyop_row_is_its_op_or_the_file_it_names() {
        use super::*;
        let op = vec![1u8, 2, 3];
        assert!(keyop_inline(&op) && !keyop_inline(&vec![0; KEYOP_ROW / 2 + 1]));
        assert_eq!(keyop_row(&craftworks_identity::hex(&op)), Some(KeyopRow::Op(op.clone())));
        assert_eq!(keyop_row(r#"{"file":{"r":"x"}}"#), Some(KeyopRow::File(serde_json::json!({ "r": "x" }))));
        assert_eq!(keyop_row("zz"), None);
        assert!(keyop_file_ok(&keyop_key(&op), &op) && !keyop_file_ok(&keyop_key(&op), &[9]));
        // (A departed record beside a removal is no operation, its key no binding's.)
        assert_eq!(keyop_row(r#"{"did":"did:craftec:x","heads":{"t":3},"at":1}"#), None);
        let dev = [7u8; 32];
        assert_eq!(departed_device(&departed_key(&dev)), Some(dev));
        assert_eq!(binding_member(&departed_key(&dev)), None);
        assert_eq!(departed_device(&binding_key(&dev)), None);
    }
    use super::*;

    /// THE SEALING KEYS are the bytes they always were (rows sealed before this one rule must still open).
    #[test]
    fn the_account_sealing_keys_are_the_labels_hashed_with_the_secret() {
        use sha2::Digest;
        let s = [7u8; 32];
        let was = |label: &[u8]| -> [u8; 32] { sha2::Sha256::digest([label, &s[..]].concat()).into() };
        assert_eq!(data_seal_key(&s), was(b"craftworks 2026-10-27 account data seed, generation-sealed"));
        assert_eq!(mls_seal_key(&s), was(b"craftworks 2026-10-26 account generation, mls-sealed"));
    }

    /// THE FOLLOWERS (page and node): the listed the group holds — one listed not in the group, or in it unlisted, is not.
    #[test]
    fn door_entries_are_that_epochs_enter_items() {
        let items = [serde_json::json!({ "k": "enter", "e": 3, "entry": "x" }), serde_json::json!({ "k": "enter", "e": 4, "entry": "y" }), serde_json::json!({ "k": "info", "e": 3 }), serde_json::json!({ "k": "enter", "e": 3, "entry": 1 })];
        assert_eq!(door_entries(&items, 3), vec!["x"]);
    }
    #[test]
    fn followers_are_the_listed_the_group_holds() {
        let s = |v: &[&str]| v.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        assert_eq!(followers(&s(&["a", "b", "c"]), &s(&["b", "c", "x"])), s(&["b", "c"]));
    }

    fn s(v: &[&str]) -> Vec<String> {
        v.iter().map(|x| x.to_string()).collect()
    }




    #[test]
    fn group_info_from_the_owner_and_two_members_in_turn() {
        let f = s(&["did:o", "did:a", "did:b", "did:c", "did:d"]);
        for epoch in [1, 7, 485] {
            assert!(publishes_info("did:o", "did:o", &f, epoch), "the owner always");
            let n = f.iter().filter(|m| m.as_str() != "did:o" && publishes_info(m, "did:o", &f, epoch)).count();
            assert_eq!(n, INFO_PUBLISHERS as usize, "exactly two others, epoch {epoch}");
        }
        assert!(!publishes_info("did:x", "did:o", &f, 7), "not holding keys: never");
        // The owner away (not among those holding keys): still two members publish.
        let away = s(&["did:a", "did:b", "did:c"]);
        assert_eq!(away.iter().filter(|m| publishes_info(m, "did:o", &away, 3)).count(), 2);
    }
}
