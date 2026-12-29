//! Levels, and a space's governance: who may do what, by replaying its acts.
use super::*;

/// A LEVEL GROUP's level from its join policy (`craftworks_gov::level_of`: `level:pro` → `pro`), or `undefined`.
#[wasm_bindgen]
pub fn level_of_policy(policy: &str) -> Option<String> {
    craftworks_gov::level_of(policy).map(str::to_string)
}

/// A person's LEVEL now from their card's contributions (`craftworks_gov::level_from`, the one rule: the identity
/// delegate admits into a level group by it too): JSON `{ id, perMonth }`.
#[wasm_bindgen]
pub fn level_from(contrib: &str, now: f64) -> String {
    let (id, per_month) = craftworks_gov::level_from(contrib, now);
    serde_json::json!({ "id": id, "perMonth": per_month }).to_string()
}

/// Whether level `have` reaches `need` (`craftworks_gov::level_reaches`).
#[wasm_bindgen]
pub fn level_reaches(have: &str, need: &str) -> bool {
    craftworks_gov::level_reaches(have, need)
}

/// THE LEVELS' thresholds (`craftworks_gov::LEVELS`): JSON `[[id, per month at least]]`, highest first.
#[wasm_bindgen]
pub fn levels() -> String {
    serde_json::to_string(&craftworks_gov::LEVELS).unwrap_or_default()
}

/// A space's GOVERNANCE (`craftworks_gov`, the one replay: the identity delegate reads a space by it too).
#[wasm_bindgen]
pub struct Governance(craftworks_gov::Gov);

#[wasm_bindgen]
impl Governance {
    /// Replay acts: `rows` JSON `[[id, value, writer | null]]`, `writers` JSON `{ node: did }`, the first owner,
    /// now (ms).
    pub fn replay(
        rows: &str,
        writers: &str,
        first: Option<String>,
        now: f64,
    ) -> Result<Governance, JsValue> {
        let rows: Vec<(String, String, Option<String>)> =
            serde_json::from_str(rows).map_err(|e| err(e.to_string()))?;
        let writers: std::collections::BTreeMap<String, String> =
            serde_json::from_str(writers).map_err(|e| err(e.to_string()))?;
        let rows: Vec<craftworks_gov::Row> = rows
            .into_iter()
            .map(|(id, value, writer)| craftworks_gov::Row { id, value, writer })
            .collect();
        Ok(Governance(craftworks_gov::Gov::replay(
            &rows,
            &writers,
            first.as_deref(),
            now,
        )))
    }
    pub fn owner(&self) -> Option<String> {
        self.0.owner.clone()
    }
    /// By the acts (null: removed), else a member if the group has them.
    pub fn role(&self, did: &str, in_group: bool) -> Option<String> {
        self.0.role(did, in_group)
    }
    /// A valid policy `who` (`gov::valid_who`: the built-in ones, a composed role, a list, a level).
    pub fn valid_who(who: &str) -> bool {
        craftworks_gov::valid_who(who)
    }
    /// The actions a policy names.
    pub fn actions() -> Vec<String> {
        craftworks_gov::ACTIONS
            .iter()
            .map(|a| a.to_string())
            .collect()
    }
    /// The acts that put someone OUT (`Gov::out_acts`), JSON, in order.
    pub fn out_acts(&self) -> String {
        serde_json::Value::Array(self.0.out_acts().into_iter().cloned().collect()).to_string()
    }
    /// WHO MAY LET PEOPLE IN: the replay's own invite rule (`Gov::may_invite` — what its `admitted` acts are judged by;
    /// the node's follower ranks admitters by it). `role`: the person's role as known.
    pub fn may_invite(&self, role: Option<String>, at: f64) -> bool {
        self.0.may_invite(role.as_deref(), at)
    }
    /// THE GUARD "may list" (`craftworks_rules::guards::may_list`): why `did` may not be put on the list, or
    /// `undefined`.
    pub fn may_list(&self, did: &str) -> Option<String> {
        craftworks_rules::guards::may_list(&self.0, did).err()
    }
    /// THE PERMISSION an act needs (`gov::act_need`, the replay's one table): `grant` (the owner's), `remove`,
    /// `moderate`, `apps`, `roles`, `invite` — or `undefined` (a person's own act).
    pub fn act_need(&self, act: &str) -> Option<String> {
        craftworks_gov::act_need(&serde_json::from_str(act).unwrap_or_default()).map(str::to_string)
    }
    /// MAY `by` TAKE `did` OUT (`Gov::may_take_out`: the replay's remove rule).
    pub fn may_take_out(&self, by: &str, did: &str) -> bool {
        self.0.may_take_out(by, did)
    }
    /// The BASE ROLE `did` held at `at` (`Gov::role_at`): "owner", "admin", "member", or `undefined`.
    pub fn role_at(&self, did: &str, at: f64) -> Option<String> {
        self.0.role_at(did, at).map(str::to_string)
    }
    /// THE LIST an MLS entry is judged by (`mls::List`; the node's `GovList`): EVER on the list and not banned.
    pub fn entry_listed(&self, did: &str) -> bool {
        self.0.entry_listed(did)
    }
    /// …a self-entry's proof (JSON) by the list's rule now (`Gov::entry_admits`, the node's too).
    pub fn entry_admits(&self, did: &str, proof: &str, at: f64) -> bool {
        self.0.entry_admits(did, proof.as_bytes(), at)
    }
    /// …and whether a member's commit may take `did` out (`Gov::may_be_taken_out`).
    pub fn may_be_taken_out(&self, did: &str) -> bool {
        self.0.may_be_taken_out(did)
    }
    /// MAY `did` ENTER BY ITSELF with this proof (JSON: `{ join: "code", p } | { join: "open" } | { join: "level" }`)
    /// — `Gov::admits`, the replay's and every reader's: why not, or `undefined`.
    pub fn admits(&self, did: &str, proof: &str, at: f64) -> Option<String> {
        let v: serde_json::Value = serde_json::from_str(proof).unwrap_or_default();
        self.0.admits(did, &v, at).err()
    }
    /// THE GUARD "in standing" (`craftworks_rules::guards::standing`, the delegate's too): why `did`, asking at `at`,
    /// is not let in by a request — or `undefined`.
    pub fn standing(&self, did: &str, at: f64) -> Option<String> {
        craftworks_rules::guards::standing(&self.0, did, at as u64).err()
    }
    /// THE ONE STAMP of an act to write (`Gov::stamp`): the act (JSON) with its `deps` and `at`.
    pub fn stamp(&self, act: &str, now: f64) -> Result<String, JsValue> {
        let v: serde_json::Value = serde_json::from_str(act).map_err(|e| err(e.to_string()))?;
        Ok(self.0.stamp(v, now).to_string())
    }
    /// The ids counted acts name that are not among `have` (JSON [id]): `Gov::missing`.
    pub fn missing(&self, have: &str) -> Result<String, JsValue> {
        let have: std::collections::BTreeSet<String> = serde_json::from_str(have).map_err(|e| err(e.to_string()))?;
        Ok(serde_json::to_string(&self.0.missing(&have)).unwrap_or_default())
    }
    /// The acts that counted (JSON), all or of one kind.
    pub fn counted(&self, kind: Option<String>) -> String {
        serde_json::Value::Array(
            self.0
                .counted
                .iter()
                .filter(|a| {
                    kind.as_deref()
                        .is_none_or(|k| a.get("act").and_then(|x| x.as_str()) == Some(k))
                })
                .cloned()
                .collect(),
        )
        .to_string()
    }
    /// The invite codes in force at `now` (JSON: `[{ code, by, at, expires, uses, admitted }]`).
    pub fn invites(&self, now: f64) -> String {
        serde_json::Value::Array(
            self.0
                .live_invites(now)
                .iter()
                .map(|i| serde_json::json!({ "code": i.code, "by": i.by, "at": i.at, "expires": i.expires, "uses": i.uses, "admitted": i.admitted }))
                .collect(),
        )
        .to_string()
    }
    /// The LISTS of named people (JSON `{ id: { by, people } }`): audiences by name.
    pub fn lists(&self) -> String {
        serde_json::Value::Object(
            self.0.lists.iter().map(|(id, (by, people))| (id.clone(), serde_json::json!({ "by": by, "people": people }))).collect(),
        )
        .to_string()
    }
    /// The apps the space uses: every one its acts turned on (and not off since), by name.
    pub fn apps(&self) -> Vec<String> {
        let mut on: Vec<String> = self.0.apps.iter().filter(|(_, v)| **v).map(|(k, _)| k.clone()).collect();
        on.sort();
        on
    }
    /// An app's content setting (JSON), or none.
    pub fn config(&self, app: &str, key: &str) -> Option<String> {
        self.0
            .configs
            .get(&format!("{app}/{key}"))
            .map(|v| v.to_string())
    }
    pub fn effective(&self, path: &str, action: &str, at: f64) -> String {
        self.0.effective(path, action, at).to_string()
    }
    pub fn policy_at(&self, path: &str, action: &str, at: f64) -> Option<String> {
        self.0.policy_at(path, action, at).map(str::to_string)
    }
    pub fn banned(&self, did: &str) -> bool {
        self.0.bans.contains(did)
    }
    pub fn bans(&self) -> Vec<String> {
        self.0.bans.iter().cloned().collect()
    }
    /// Out by the acts (removed, banned, left) and not added back.
    pub fn gone(&self) -> Vec<String> {
        self.0.gone.iter().cloned().collect()
    }
    pub fn roster(&self) -> Vec<String> {
        self.0.roster.iter().cloned().collect()
    }
    pub fn is_public(&self) -> bool {
        self.0.is_public()
    }
    /// Node → DID learned from removals (JSON `[[node, did]]`).
    pub fn learned(&self) -> String {
        serde_json::to_string(&self.0.learned).expect("strings")
    }
    pub fn passes(who: &str, role: Option<String>) -> bool {
        craftworks_gov::passes(who, role.as_deref())
    }
    /// What a person may: their base role's and every composed role's they hold.
    pub fn may(&self, did: &str, in_group: bool, what: &str) -> bool {
        let r = self.0.role(did, in_group);
        self.0.may(did, r.as_deref(), what)
    }
    /// Does a person pass a policy's `who` (a composed role: by holding it; the owner and admins always).
    pub fn passes_did(&self, who: &str, did: &str, in_group: bool) -> bool {
        let r = self.0.role(did, in_group);
        self.0.passes_did(who, did, r.as_deref())
    }
    /// …AS IT WAS at `at` (`Gov::passes_did_at`: the base and composed roles held then).
    pub fn passes_did_at(&self, who: &str, did: &str, at: f64) -> bool {
        self.0.passes_did_at(who, did, at)
    }
    /// …AS THEY STOOD when put out, for one who is out now (`Gov::passes_did_stood`).
    pub fn passes_did_stood(&self, who: &str, did: &str) -> bool {
        self.0.passes_did_stood(who, did)
    }
    /// The composed roles (JSON `[{ id, name, perms }]`), and who holds which (JSON `{ did: [id] }`).
    pub fn roles_defined(&self) -> String {
        serde_json::Value::Array(
            self.0
                .defined
                .iter()
                .map(
                    |(id, r)| serde_json::json!({ "id": id, "name": r.name, "perms": r.perms }),
                )
                .collect(),
        )
        .to_string()
    }
    pub fn roles_held(&self) -> String {
        serde_json::to_string(&self.0.held).expect("strings")
    }
    /// What a composed role may carry.
    pub fn perms() -> Vec<String> {
        craftworks_gov::PERMS
            .iter()
            .map(|p| p.to_string())
            .collect()
    }
    pub fn can_role(role: Option<String>, what: &str) -> bool {
        craftworks_gov::can_role(role.as_deref(), what)
    }
}
