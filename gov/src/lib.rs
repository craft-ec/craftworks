//! GOVERNANCE: who holds what authority IN A SPACE, from its ACTS (the space's `acts` and `pub-acts` tables). Every
//! reader replays the acts in one order (when made, then id) from the owner, keeping an act only if its signer's role
//! allowed it at that point: the same answer on every node. The signer of an act is its row's WRITER (a node key),
//! whose DID the caller knows (the space's group and the members' cards); a `remove` act names the removed member's
//! nodes, so their rows stay theirs.
//!
//! ACCESS is POLICIES `{ path, action, who }`, INHERITED along the path (`board/p/<id>` → `board` → the space "") —
//! the most specific wins, else the default (members) — and TIME-AWARE: judged as they were when something was made.
//! Pure: no clock (a caller passes `now`), no network.
//!
//! ROLES are COMPOSED by whoever may (`roles`: the owner and admins, built in): a `role` act names one (`role`: its id) and its
//! PERMISSIONS (never more than its maker holds), an `assign` act gives it to a member or takes it back (only by one who
//! holds every permission it carries). A member may what their base role (owner, admin, member) may, and what every
//! role they hold may. Any policy may name a role (`role:<id>`): its holders pass it — and the owner and admins.

use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

/// A clock ahead by more than this is not followed by `Gov::stamp`.
pub const AHEAD_MS: f64 = 3_600_000.0;
/// How many acts a new one names (`deps`).
pub const DEPS: usize = 8;

/// How many acts of one person an act that takes a role from them names (`Gov::stood`): past it, none — 26 bytes each, in
/// a row of at most 64 KB.
pub const STOOD_MAX: usize = 1200;

/// The acts that change WHO MAY HOLD A GROUP's KEYS (who is listed, who is put out): PUBLIC, as Matrix's membership
/// state is (docs/proposals/members-and-keys-beekem.md) — every member, joined whenever, and one being added, checks an
/// add or a removal against them (`craftworks_groups`' check). `Some(true)`: it lets its target in; `Some(false)`: puts it
/// out; `None`: not such an act. (Its target: `did`, or its writer for `join` / `leave`.)
/// WHOM a counted act lets in or puts out (`moves_entries`): `(in?, the account)` — the actor itself for a `join` or a
/// `leave`, the act's `did` otherwise. The page's and the node's one reading of an act for the keys (`members`).
pub fn entry_move(a: &Value) -> Option<(bool, String)> {
    let act = a.get("act")?.as_str()?;
    let moves = moves_entries(act)?;
    let target = if act == "join" || act == "leave" { a.get("by") } else { a.get("did") };
    Some((moves, target?.as_str()?.to_string()))
}

/// WHOSE CARDS the keys' check needs (page and node): the listed, the owner, and everyone an act let in or put out —
/// whom to take out is found by their card too (10-19: the node read only the listed and the owner, so it could not take
/// out an account it never learned).
pub fn check_dids(roster: &[String], owner: &str, acts: &[Value]) -> Vec<String> {
    let mut out: Vec<String> = roster.iter().cloned().chain((!owner.is_empty()).then(|| owner.to_string())).chain(acts.iter().filter_map(|a| entry_move(a).map(|(_, d)| d))).collect();
    out.sort();
    out.dedup();
    out
}

pub fn moves_entries(act: &str) -> Option<bool> {
    match act {
        "added" | "admitted" | "member" | "join" | "transfer" => Some(true),
        "remove" | "ban" | "lapsed" | "leave" => Some(false),
        _ => None,
    }
}

/// AN ACT's MARK (24 hex): of its key and its value as written — it names that act and no other, nor the same key
/// written again.
fn mark(id: &str, written: &str) -> String {
    let mut h = blake3::Hasher::new_derive_key("craftworks 2026-12-28 act mark");
    h.update(id.as_bytes());
    h.update(&[0]);
    h.update(written.as_bytes());
    h.finalize().to_hex()[..24].to_string()
}
/// Whether an act rests on what its writer may do (so on when it was written): every one that needs a permission, and a
/// lapse. A person's own join, leave or list does not.
fn rests_on_role(a: &Value) -> bool {
    act_need(a).is_some() || s(a, "act") == Some("lapsed")
}
/// WHERE A PERSON'S ACTS STOOD when a role was taken from them, as the act that took it says (`stood`): the acts of theirs
/// that counted then, by their marks.
struct Stood {
    /// The act that says so: its key, its writer, its time.
    id: String,
    by: String,
    at: f64,
    did: String,
    marks: BTreeSet<String>,
}
fn stood_of(a: &Value) -> Vec<Stood> {
    let (Some(id), Some(by), Some(o)) = (s(a, "id"), s(a, "by"), a.get("stood").and_then(Value::as_object)) else { return Vec::new() };
    o.iter()
        .filter_map(|(did, marks)| {
            let marks = marks.as_array()?.iter().filter_map(Value::as_str).map(str::to_string).collect();
            Some(Stood { id: id.into(), by: by.into(), at: num(a.get("at")), did: did.clone(), marks })
        })
        .collect()
}

fn deps_of(e: &Value) -> impl Iterator<Item = &str> {
    e.get("deps").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str)
}

/// An APP's name as an act names it: the app's route (`chat`, `note`, `mail`…) — the apps themselves are the manifest's,
/// never a second list here (one went stale when apps were renamed, and acts adding them were refused).
pub fn app_name(x: &str) -> bool {
    (1..=24).contains(&x.len()) && x.bytes().all(|b| b.is_ascii_lowercase() || b == b'-')
}
/// The actions a policy names. The last four are SIGNALS' own (`packages/signals.js`: react, save, share, tag) — each,
/// where nothing is set, as its parent (the page's `roles`: save and share as `read`, react and tag as `vote`).
pub const ACTIONS: [&str; 11] = ["read", "post", "comment", "vote", "edit", "join", "invite", "react", "save", "share", "tag"];
pub const WHO: [&str; 10] = ["anyone", "members", "admins", "owner", "nobody", "inherit", "followers", "friends", "author", "ask"];
/// A PERSONAL space's groups (its owner's followers, friends, or the item's author alone): checked by credential
/// (`roles.mayWrite`), never by a space role — no role passes one.
pub const PERSONAL_WHO: [&str; 3] = ["followers", "friends", "author"];
/// What a composed role may carry (granting the admin role stays the owner's alone).
pub const PERMS: [&str; 7] = ["post", "invite", "channels", "moderate", "remove", "apps", "roles"];

/// What a BASE role may do (inviting is the space's `invite` policy, not a role's: see [`Gov::may_invite`]).
pub fn can_role(role: Option<&str>, what: &str) -> bool {
    let set: &[&str] = match role {
        Some("owner") => &["post", "invite", "channels", "moderate", "remove", "grant", "apps", "roles"],
        Some("admin") => &["post", "invite", "channels", "moderate", "remove", "apps", "roles"],
        Some("member") => &["post", "invite"],
        _ => &[],
    };
    set.contains(&what)
}
/// THE PERMISSION AN ACT NEEDS (the one table: the replay's own arms, `roles.act`'s refusal before writing, a vote's
/// outcome): `grant` — the owner's alone (a grant, a transfer, who may READ); `remove`, `moderate`, `apps`, `roles`;
/// `invite` (the space's invite policy: `Gov::may_invite`). None: an act a person makes for themselves (leave, a list,
/// a lapse, their own join) — its own rule in the replay.
pub fn act_need(a: &Value) -> Option<&'static str> {
    Some(match s(a, "act")? {
        "grant" | "transfer" => "grant",
        "policy" if s(a, "action") == Some("read") => "grant",
        "remove" | "ban" | "unban" => "remove",
        "hide" => "moderate",
        "app" | "config" | "policy" => "apps",
        "role" | "assign" => "roles",
        "invite" | "revoke-invite" | "admitted" | "added" | "member" | "reject" => "invite",
        _ => return None,
    })
}

/// A policy's `who` naming a composed role: its id.
pub fn role_of(who: &str) -> Option<&str> {
    who.strip_prefix("role:").filter(|id| !id.is_empty() && id.len() <= 40)
}
/// A valid `who`: one of the built-in ones, or a composed role.
pub fn valid_who(who: &str) -> bool {
    WHO.contains(&who) || role_of(who).is_some() || list_of(who).is_some() || level_of(who).is_some()
}
/// A contribution LEVEL (`level:pro`, `level:vip`: rewards §5a) — a level group's JOIN policy: who asks with that level
/// on their public card is admitted by any member (the honor system: members check the card, not this replay).
pub fn level_of(who: &str) -> Option<&str> {
    who.strip_prefix("level:").filter(|l| matches!(*l, "pro" | "vip"))
}
/// THE LEVELS (rewards §5a) — the ONE rule, for pages (the core's `level_from`) and the identity delegate (admitting
/// into a level group with no page open): what a person gives NOW, as a month — each running contribution's daily
/// share (its amount over its days, from the UTC day it was made, for its days) on today, times 30, to the cent.
/// `(id, at least per month)`, highest first; below the last: "free".
pub const LEVELS: [(&str, f64); 2] = [("vip", 20.0), ("pro", 5.0)];
const DAY_MS: f64 = 86_400_000.0;
/// A person's level now from their card's `contrib` (JSON `[{ at, amount, days }]`): `(id, per month)`.
pub fn level_from(contrib: &str, now_ms: f64) -> (&'static str, f64) {
    let cs: Vec<Value> = serde_json::from_str(contrib).unwrap_or_default();
    let today = (now_ms / DAY_MS).floor();
    let share: f64 = cs
        .iter()
        .filter_map(|c| {
            let (at, amount, days) = (c.get("at")?.as_f64()?, c.get("amount")?.as_f64()?, c.get("days")?.as_f64()?.round());
            let from = (at / DAY_MS).floor();
            (amount > 0.0 && days >= 1.0 && today >= from && today <= from + days - 1.0).then_some(amount / days)
        })
        .sum();
    let per_month = (share * 30.0 * 100.0).round() / 100.0;
    (LEVELS.iter().find(|(_, min)| per_month >= *min).map(|(id, _)| *id).unwrap_or("free"), per_month)
}
/// Whether level `have` reaches `need` (free < pro < vip).
/// An unknown `need` is reached by nobody.
pub fn level_reaches(have: &str, need: &str) -> bool {
    let rank = |l: &str| LEVELS.iter().rev().position(|(id, _)| *id == l).map(|i| i + 1);
    match (rank(have), rank(need)) {
        (_, None) => false,
        (h, Some(n)) => h.unwrap_or(0) >= n,
    }
}
/// A LIST of named people (`list:<id>`): an audience by name, not by role — any member makes one.
/// AN INVITE CODE's PROOF for one DID (hex): what a self-entry names in the clear — bound to that DID, so whoever reads
/// it cannot enter with it.
pub fn join_proof(code: &str, did: &str) -> String {
    let mut h = blake3::Hasher::new_derive_key("craftworks 2026-10-17 join proof");
    h.update(code.as_bytes());
    h.update(&[0]);
    h.update(did.as_bytes());
    h.finalize().to_hex().to_string()
}

/// A join VOUCHED FOR: `{ act, did, join, at }` — the space's owner saying that the `join` act `join`, `did`'s own,
/// counted. A join by a code is judged by its invite, and an invite is never public: a reader outside a public space
/// could not judge it (nor whose device wrote it), so nobody who came in by a code was on the list they read. It names
/// neither the code nor the invite. Members judge the join itself, as before.
pub const VOUCHED: &str = "vouched";
/// The vouch for a counted `join` act: at the join's own time (what came before and after it stays so).
pub fn vouch(join: &Value) -> Option<Value> {
    if s(join, "act") != Some("join") {
        return None;
    }
    let id = s(join, "id")?;
    Some(serde_json::json!({ "act": VOUCHED, "did": s(join, "by")?, "join": id, "at": num(join.get("at")), "deps": [id] }))
}

pub fn list_of(who: &str) -> Option<&str> {
    who.strip_prefix("list:").filter(|id| !id.is_empty() && id.len() <= 40)
}

/// A COMPOSED role: its name and what it may.
#[derive(Clone, Debug, PartialEq)]
pub struct Role {
    pub name: String,
    pub perms: BTreeSet<String>,
}
pub fn rank(role: Option<&str>) -> u8 {
    match role {
        Some("owner") => 3,
        Some("admin") => 2,
        Some("member") => 1,
        _ => 0,
    }
}
/// Does a role pass a policy's `who` (anyone, here, is any member: only members act in a space).
pub fn passes(who: &str, role: Option<&str>) -> bool {
    if PERSONAL_WHO.contains(&who) {
        return false;
    }
    match (who, role) {
        // "ask": a JOIN mode (a request a member decides — `conversation`), never a role that passes.
        ("nobody" | "ask", _) | (_, None) => false,
        ("owner", r) => r == Some("owner"),
        ("admins", r) => rank(r) >= 2,
        _ => true,
    }
}

#[derive(Clone)]
/// An act's row: its key (the act's id), its value (the act, JSON), its writer (a node key, hex).
/// EACH WRITER's OWN ROW of a key, never the key's merged one: an act is its writer's word, so another's row under its key
/// is another act, judged as theirs, and stands in for nobody's. The sealed acts first, then the public ones.
pub struct Row {
    pub id: String,
    pub value: String,
    pub writer: Option<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Invite {
    pub code: String,
    pub by: String,
    pub at: f64,
    pub expires: f64,
    pub uses: f64,
    pub revoked: bool,
    pub admitted: Vec<String>,
}
impl Invite {
    /// In force at `at`: not revoked, not expired, uses left (0: no limit).
    pub fn live(&self, at: f64) -> bool {
        !self.revoked && (self.expires == 0.0 || at < self.expires) && (self.uses == 0.0 || (self.admitted.len() as f64) < self.uses)
    }
}

/// A space's governance as its acts have it.
#[derive(Default)]
pub struct Gov {
    pub owner: Option<String>,
    /// Roles set by acts: `Some(role)`, or `None` for one removed (or banned).
    pub roles: BTreeMap<String, Option<String>>,
    pub invites: BTreeMap<String, Invite>,
    /// Insertion order kept: `invites()` lists them as made.
    invite_order: Vec<String>,
    pub apps: BTreeMap<String, bool>,
    pub configs: BTreeMap<String, Value>,
    /// `path|action` → [(at, who)], in the order they counted; `None`: inherit.
    history: BTreeMap<String, Vec<(f64, Option<String>)>>,
    /// The DIDs the acts name as members (the owner, added, admitted, rostered), less the removed.
    pub roster: BTreeSet<String>,
    pub bans: BTreeSet<String>,
    /// Out of the space by the acts — removed, banned or left — and not added back since: their nodes are taken out of
    /// the group by whoever may remove (a leaver cannot commit their own removal).
    pub gone: BTreeSet<String>,
    /// Composed roles (id → role), and who holds which (DID → role ids).
    pub defined: BTreeMap<String, Role>,
    pub held: BTreeMap<String, BTreeSet<String>>,
    /// Lists of named people (id → (who made it, its people)): `list:<id>` passes them and its maker.
    pub lists: BTreeMap<String, (String, BTreeSet<String>)>,
    /// The acts that counted, in order: each with `id` and `by` set. The same act twice (a public copy) counts once.
    pub counted: Vec<Value>,
    /// Each of them as it is written (its row's value), in the same order.
    pub written: Vec<String>,
    /// Whether an act named by another (`deps`) is not among the rows given: what counted here may not be all there is.
    short: bool,
    /// Which of the acts' `stood` hold: said by a counted act that took a role from the person it is about. And whether
    /// that is all of them.
    stood: BTreeSet<usize>,
    stood_all: bool,
    /// Node → DID learned from `remove` acts (their nodes' rows stay theirs).
    pub learned: Vec<(String, String)>,
    /// EVER on the list (the owner, every `added` / `admitted` / `member` / `join` that counted) and EVER put out (every
    /// counted `remove` / `ban` / `leave` / `lapsed`): what an MLS entry is judged by (`entry_ok`) — acts only grow, so
    /// a verdict never changes as more are read (I5: every reader alike, whenever it reads).
    pub ever_listed: BTreeSet<String>,
    pub ever_out: BTreeSet<String>,
    /// Each counted change of a BASE ROLE, in order: `(at, did, role)` (None: out) — the owner's first (its time 0), each
    /// grant, transfer, removal: WHO HELD WHAT WHEN (`role_at`: a vote finalized then judged by the roles then).
    pub role_history: Vec<(f64, String, Option<String>)>,
    /// WHO HELD WHICH COMPOSED ROLE WHEN: each `assign` (`(at, did, role, on)`), and a role deleted (`did` "*": held by
    /// nobody from then) — what `held_at` replays, as `role_history` the base roles.
    pub held_history: Vec<(f64, String, String, bool)>,
}

/// JavaScript's `Number(v) || 0` for what acts carry.
fn num(v: Option<&Value>) -> f64 {
    let n = match v {
        Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0),
        Some(Value::String(s)) => {
            let t = s.trim();
            if t.is_empty() { 0.0 } else { t.parse().unwrap_or(0.0) }
        }
        Some(Value::Bool(true)) => 1.0,
        _ => 0.0,
    };
    if n.is_nan() { 0.0 } else { n }
}
/// An act's time where a missing one means "any time" (a default of the caller's).
fn at_or(v: &Value, dflt: f64) -> f64 {
    match v.get("at") {
        None | Some(Value::Null) => dflt,
        x => num(x),
    }
}
fn truthy(v: Option<&Value>) -> bool {
    match v {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().is_some_and(|f| f != 0.0 && !f.is_nan()),
        Some(Value::String(s)) => !s.is_empty(),
        _ => true,
    }
}
fn s<'a>(v: &'a Value, k: &str) -> Option<&'a str> {
    v.get(k).and_then(Value::as_str)
}
/// A non-empty string field.
fn some_s<'a>(v: &'a Value, k: &str) -> Option<&'a str> {
    s(v, k).filter(|x| !x.is_empty())
}
fn js_len(x: &str) -> usize {
    x.encode_utf16().count()
}
fn parent(path: &str) -> Vec<String> {
    let parts: Vec<&str> = path.split('/').filter(|p| !p.is_empty()).collect();
    (0..=parts.len()).rev().map(|i| parts[..i].join("/")).collect()
}

impl Gov {
    /// A policy set at exactly this path, as it was at `at` (`None`: none, or inherit).
    pub fn policy_at(&self, path: &str, action: &str, at: f64) -> Option<&str> {
        self.history.get(&format!("{path}|{action}"))?.iter().filter(|(t, _)| *t <= at).last()?.1.as_deref()
    }
    /// The EFFECTIVE policy: walked up the path to the space; else members.
    pub fn effective(&self, path: &str, action: &str, at: f64) -> &str {
        parent(path).iter().find_map(|p| self.policy_at(p, action, at)).unwrap_or("members")
    }
    /// Inviting (codes, adding by id, letting askers in): the space's `invite` policy as it was then.
    pub fn may_invite(&self, role: Option<&str>, at: f64) -> bool {
        passes(self.effective("", "invite", at), role)
    }
    /// The paths that have a policy for an action (any time).
    pub fn paths_with(&self, action: &str) -> Vec<String> {
        let tail = format!("|{action}");
        self.history.keys().filter_map(|k| k.strip_suffix(&tail).map(str::to_string)).collect()
    }
    /// The invite codes in force at `now`, as made.
    pub fn live_invites(&self, now: f64) -> Vec<&Invite> {
        self.invite_order.iter().filter_map(|c| self.invites.get(c)).filter(|i| i.live(now)).collect()
    }
    /// PUBLIC: joining is open to anyone, or an app reads in public.
    pub fn is_public(&self) -> bool {
        matches!(self.policy_at("", "join", f64::INFINITY), Some("anyone" | "ask"))
            || self.paths_with("read").iter().any(|p| self.policy_at(p, "read", f64::INFINITY) == Some("anyone"))
    }
    /// What a person may (their base role's, and every composed role they hold): `role` their base role as known.
    pub fn may(&self, did: &str, role: Option<&str>, what: &str) -> bool {
        role.is_some() && (can_role(role, what) || self.held.get(did).is_some_and(|hs| hs.iter().any(|h| self.defined.get(h).is_some_and(|r| r.perms.contains(what)))))
    }
    /// Does a person pass a policy's `who`: a built-in one by their base role; a composed role by holding it (the owner
    /// and admins always).
    /// The composed roles `did` held at `at` (`held_history` replayed).
    pub fn held_at(&self, did: &str, at: f64) -> BTreeSet<String> {
        let mut hs = BTreeSet::new();
        for (_, d, r, on) in self.held_history.iter().filter(|(t, ..)| *t <= at) {
            if d == "*" {
                hs.remove(r);
            } else if d == did && *on {
                hs.insert(r.clone());
            } else if d == did {
                hs.remove(r);
            }
        }
        hs
    }
    /// `passes_did` AS IT WAS at `at`: by the base role and the composed roles held then (10-20: an editor's edit made
    /// while they held the role stands after it is taken back).
    pub fn passes_did_at(&self, who: &str, did: &str, at: f64) -> bool {
        let role = self.role_at(did, at);
        if let Some(id) = list_of(who) {
            return role.is_some() && self.lists.get(id).is_some_and(|(by, people)| by == did || people.contains(did));
        }
        match role_of(who) {
            Some(id) => rank(role) >= 2 || (role.is_some() && self.held_at(did, at).contains(id)),
            None => passes(who, role),
        }
    }
    /// `passes_did` AS THEY STOOD WHEN PUT OUT, for one who is OUT now (`out_act`) — what they wrote while in stays
    /// (12-25, FOUNDATION "A DEPARTURE's RECORD IS WHOLE": which rows are from then, their departed record says): by the
    /// last base role they held, and the composed roles held just before that act. Anyone else: false.
    pub fn passes_did_stood(&self, who: &str, did: &str) -> bool {
        let Some((_, out)) = self.out_act(did) else { return false };
        let role = self.role_history.iter().rev().find_map(|(_, d, r)| if d == did { r.as_deref() } else { None }).unwrap_or("member");
        if let Some(id) = list_of(who) {
            return self.lists.get(id).is_some_and(|(by, people)| by == did || people.contains(did));
        }
        match role_of(who) {
            Some(id) => rank(Some(role)) >= 2 || self.held_at(did, out - 0.5).contains(id),
            None => passes(who, Some(role)),
        }
    }
    pub fn passes_did(&self, who: &str, did: &str, role: Option<&str>) -> bool {
        if let Some(id) = list_of(who) {
            return role.is_some() && self.lists.get(id).is_some_and(|(by, people)| by == did || people.contains(did));
        }
        match role_of(who) {
            Some(id) => rank(role) >= 2 || (role.is_some() && self.held.get(did).is_some_and(|hs| hs.contains(id))),
            None => passes(who, role),
        }
    }
    /// Standing, for removing: the base role's — a member holding a composed `remove` above plain members.
    /// MAY `by` TAKE `did` OUT (a `remove` or `ban`): the replay's own rule — may remove, and standing above them (a
    /// page's Remove button asks this, never a rank table of its own).
    pub fn may_take_out(&self, by: &str, did: &str) -> bool {
        let r = self.role(by, true);
        let t = self.role(did, true);
        by != did && self.may(by, r.as_deref(), "remove") && self.standing(by, r.as_deref()) > self.standing(did, t.as_deref().or(Some("member")))
    }
    fn standing(&self, did: &str, role: Option<&str>) -> u8 {
        rank(role) * 2 + u8::from(rank(role) == 1 && self.may(did, role, "remove"))
    }
    /// A person's role: by the acts (`None` inside: removed), else a member if the group has them.
    pub fn role(&self, did: &str, in_group: bool) -> Option<String> {
        match self.roles.get(did) {
            Some(r) => r.clone(),
            None => in_group.then(|| "member".to_string()),
        }
    }
    fn set_policy(&mut self, path: &str, action: &str, who: Option<String>, at: f64) {
        self.history.entry(format!("{path}|{action}")).or_default().push((at, who));
    }

    /// WHAT PUT `did` OUT, by the replay: the last counted `remove` / `ban` / `leave` / `lapsed` naming them, with its
    /// time — only while they are out (`gone`: added back since, none).
    pub fn out_act(&self, did: &str) -> Option<(&str, f64)> {
        if !self.gone.contains(did) && !self.bans.contains(did) {
            return None;
        }
        self.out_acts()
            .into_iter()
            .filter(|a| s(a, "did").or_else(|| s(a, "by")) == Some(did))
            .last()
            .map(|a| (s(a, "act").unwrap_or_default(), a.get("at").and_then(Value::as_f64).unwrap_or(f64::INFINITY)))
    }
    /// The counted acts that put someone OUT (`remove`, `ban`, `leave`, `lapsed`), in order — the one list.
    pub fn out_acts(&self) -> Vec<&Value> {
        self.counted.iter().filter(|a| matches!(s(a, "act"), Some("remove" | "ban" | "leave" | "lapsed"))).collect()
    }
    /// When the list last put anyone out (the newest out-act's time; 0: never).
    pub fn out_since(&self) -> f64 {
        self.out_acts().iter().filter_map(|a| a.get("at").and_then(Value::as_f64)).fold(0.0, f64::max)
    }
    /// May `did` be put on the list (an `added`)? Never the banned — the replay's own rule for that act.
    pub fn may_be_added(&self, did: &str) -> bool {
        !self.bans.contains(did)
    }

    /// MAY `did` ENTER BY ITSELF with `proof` (FOUNDATION "Members and keys" 2) — the replay's own rule for a `join` act,
    /// and every reader's for a self-entry's commit (`mls::entry_ok`): never the banned; an invite CODE in force at `at`
    /// (the proof names it bound to the DID: `join_proof` — seen in the clear, it lets nobody else in); the OPEN door;
    /// a LEVEL group (the honor system: a member's `lapsed` takes out one whose card falls short).
    pub fn admits(&self, did: &str, proof: &Value, at: f64) -> Result<(), String> {
        if self.bans.contains(did) {
            return Err("banned here".into());
        }
        // IN STANDING: one REMOVED comes back only by an invite (an `added`); one who left or lapsed may enter again.
        if self.out_act(did).is_some_and(|(act, _)| act == "remove") {
            return Err("removed here: back only by an invite".into());
        }
        let join = self.policy_at("", "join", f64::INFINITY);
        match s(proof, "join") {
            Some("code") => {
                let p = some_s(proof, "p").ok_or("no code proof")?;
                if self.invites.values().any(|i| i.live(at) && join_proof(&i.code, did) == p) {
                    Ok(())
                } else {
                    Err("no invite in force answers that proof".into())
                }
            }
            Some("open") if join == Some("anyone") => Ok(()),
            Some("level") if join.is_some_and(|w| level_of(w).is_some()) => Ok(()),
            Some(x) => Err(format!("this space does not let people in by \"{x}\"")),
            None => Err("no proof".into()),
        }
    }

    /// Whether this replay can judge `did`'s `join` act by itself: it counts by the acts here, or it names a code whose
    /// invite is here (then the invite decides, whatever anyone vouches).
    fn judges_join(&self, did: &str, join: &Value, now: f64) -> bool {
        let known = s(join, "join") == Some("code") && some_s(join, "p").is_some_and(|p| self.invites.values().any(|i| join_proof(&i.code, did) == p));
        known || (s(join, "by") == Some(did) && self.admits(did, join, at_or(join, now)).is_ok())
    }

    /// The BASE ROLE `did` held at `at` (by the counted grants, transfers and removals before it): "owner", "admin", or
    /// "member" for one listed then with no grant — None: not listed then.
    pub fn role_at(&self, did: &str, at: f64) -> Option<&str> {
        let set = self.role_history.iter().filter(|(t, d, _)| *t <= at && d == did).last().map(|(_, _, r)| r.as_deref());
        match set {
            Some(r) => r,
            None => self.counted.iter().any(|a| a.get("at").and_then(Value::as_f64).unwrap_or(0.0) <= at && matches!(s(a, "act"), Some("added" | "admitted" | "member" | VOUCHED)) && s(a, "did") == Some(did) || (s(a, "act") == Some("join") && s(a, "by") == Some(did))).then_some("member"),
        }
    }

    /// MAY AN ENTRY TAKE `did` OUT (a member's commit): only one the acts ever put out, or never listed (a stray) — no
    /// member removes a listed account on its own (the list decides).
    /// THE LIST an ENTRY is judged by (page and node, `mls::List`): EVER listed and not banned — an answer that never
    /// changes as more acts are read.
    pub fn entry_listed(&self, did: &str) -> bool {
        self.ever_listed.contains(did) && !self.bans.contains(did)
    }
    /// …a self-entry's PROOF by the list's rule now (`admits`).
    pub fn entry_admits(&self, did: &str, proof: &[u8], at: f64) -> bool {
        serde_json::from_slice::<Value>(proof).is_ok_and(|p| self.admits(did, &p, at).is_ok())
    }
    pub fn may_be_taken_out(&self, did: &str) -> bool {
        self.ever_out.contains(did) || !self.ever_listed.contains(did)
    }

    /// THE ONE STAMP of an act to write (the page's `roles.act` and the node's alike): `deps`, the acts it builds on —
    /// the newest DEPS of the counted acts no other names — and `at` (kept when the act carries one: when it happened),
    /// else now, or just past the latest counted time (a clock more than AHEAD_MS ahead is not followed: one writer's
    /// wrong clock would push every later act — and when policies take effect — into the future). Only counted acts
    /// count (a refused act moves nobody's clock).
    pub fn stamp(&self, mut act: Value, now: f64) -> Value {
        let at = |e: &Value| e.get("at").and_then(Value::as_f64).filter(|x| x.is_finite()).unwrap_or(0.0);
        let named: std::collections::BTreeSet<&str> = self.counted.iter().flat_map(|e| deps_of(e)).collect();
        let latest = self.counted.iter().map(at).filter(|t| *t <= now + AHEAD_MS).fold(0.0, f64::max);
        let mut heads: Vec<&Value> = self.counted.iter().filter(|e| s(e, "id").is_some_and(|id| !named.contains(id))).collect();
        heads.sort_by(|a, b| at(b).partial_cmp(&at(a)).unwrap_or(std::cmp::Ordering::Equal).then_with(|| s(a, "id").cmp(&s(b, "id"))));
        let deps: Vec<Value> = heads.iter().take(DEPS).filter_map(|e| s(e, "id")).map(|id| Value::String(id.to_string())).collect();
        if let Some(o) = act.as_object_mut() {
            if o.get("at").is_none_or(Value::is_null) {
                o.insert("at".into(), serde_json::json!(now.max(latest + 1.0)));
            }
            o.insert("deps".into(), Value::Array(deps));
        }
        if let Some(stood) = self.stood(&act).filter(|_| !self.short) {
            act["stood"] = stood;
        }
        act
    }

    /// WHOM an act takes a role from, as things stand here: a remove or ban its person; a grant back to member, an admin;
    /// a role taken back, its holder; a role deleted or changed, all who hold it; a transfer, the owner handing on.
    fn loses(&self, a: &Value, by: Option<&str>) -> Vec<String> {
        let did = some_s(a, "did").map(str::to_string);
        let off = a.get("on").is_some() && !truthy(a.get("on"));
        let holds = |d: &String| some_s(a, "role").is_some_and(|r| self.held.get(d).is_some_and(|hs| hs.contains(r)));
        match s(a, "act") {
            Some("remove" | "ban") => did.into_iter().collect(),
            Some("grant") if s(a, "role") != Some("admin") => did.filter(|d| self.roles.get(d).is_some_and(|r| r.as_deref() == Some("admin"))).into_iter().collect(),
            Some("assign") if off => did.filter(|d| holds(d)).into_iter().collect(),
            Some("role") => self.held.keys().filter(|d| Some(d.as_str()) != by && holds(d)).cloned().collect(),
            Some("transfer") => by.map(str::to_string).into_iter().collect(),
            _ => Vec::new(),
        }
    }
    /// `stood` for an act about to be written: per person it takes a role from, the marks of their acts that count now. An
    /// act of theirs not among them was not there yet, whatever time it gives (`replay`). (A transfer is written by the
    /// owner. More than `STOOD_MAX`: not said of that person — their acts are judged by the times they give.)
    fn stood(&self, act: &Value) -> Option<Value> {
        let out: serde_json::Map<String, Value> = self
            .loses(act, self.owner.as_deref())
            .into_iter()
            .filter_map(|did| {
                let theirs = self.counted.iter().zip(&self.written).filter(|(a, _)| s(a, "by") == Some(did.as_str()) && rests_on_role(a));
                let marks: Vec<Value> = theirs.filter_map(|(a, w)| Some(Value::String(mark(s(a, "id")?, w)))).collect();
                (marks.len() <= STOOD_MAX).then_some((did, Value::Array(marks)))
            })
            .collect();
        (!out.is_empty()).then_some(Value::Object(out))
    }

    /// The ids counted acts name that are not among `have` (every id written, counted or not): this reader's view is
    /// short.
    pub fn missing(&self, have: &BTreeSet<String>) -> Vec<String> {
        let named: BTreeSet<&str> = self.counted.iter().flat_map(|e| deps_of(e)).collect();
        named.into_iter().filter(|id| !have.contains(*id)).map(str::to_string).collect()
    }

    /// THE REPLAY. `first`: the space's first owner (its id proves it). `writers`: node key → DID. `now`: the time an
    /// admission carrying none is judged at (the caller's clock).
    pub fn replay(rows: &[Row], writers: &BTreeMap<String, String>, first: Option<&str>, now: f64) -> Gov {
        let g = Gov::replay_by(rows, writers, first, now, &BTreeSet::new());
        // THE SPACE HANDED ON: its owner vouches for joins from before it was theirs too — who came to own it is known
        // only once replayed (a vouch moves no ownership), so its vouches are judged in a second pass.
        let later: BTreeSet<String> = g.role_history.iter().filter(|(_, d, r)| r.as_deref() == Some("owner") && Some(d.as_str()) != first).map(|(_, d, _)| d.clone()).collect();
        if later.is_empty() || !rows.iter().any(|r| r.value.contains(VOUCHED)) {
            return g;
        }
        Gov::replay_by(rows, writers, first, now, &later)
    }
    /// The replay, `later` the accounts known to own the space further on (`replay`).
    /// WHERE ACTS STOOD (`stood`): every one said is taken to hold, then only those that turn out to (said by an act that
    /// counts, of one it took a role from), until the same do — most often at once.
    fn replay_by(rows: &[Row], writers: &BTreeMap<String, String>, first: Option<&str>, now: f64, later: &BTreeSet<String>) -> Gov {
        let mut g = Gov::replay_held(rows, writers, first, now, later, None);
        let mut held: Option<BTreeSet<usize>> = None;
        for _ in 0..4 {
            if held.as_ref().is_some_and(|h| *h == g.stood) || (held.is_none() && g.stood_all) {
                break;
            }
            held = Some(g.stood.clone());
            g = Gov::replay_held(rows, writers, first, now, later, held.as_ref());
        }
        g
    }
    /// …`held`: which of the `stood` hold (`None`: all said).
    fn replay_held(rows: &[Row], writers: &BTreeMap<String, String>, first: Option<&str>, now: f64, later: &BTreeSet<String>, held: Option<&BTreeSet<usize>>) -> Gov {
        let mut g = Gov { owner: first.map(str::to_string), ..Gov::default() };
        let parsed: Vec<(&Row, Value)> = rows.iter().filter_map(|r| Some((r, serde_json::from_str::<Value>(&r.value).ok().filter(Value::is_object)?))).collect();
        // Removed, banned and leaving members' nodes, as their act names them: theirs (what they wrote still counts as
        // theirs once they are out of the group). A leave names its own writer.
        let mut writers = writers.clone();
        for (row, v) in &parsed {
            let act = s(v, "act");
            let did = match act {
                Some("remove" | "ban") => some_s(v, "did").map(str::to_string),
                // Self-certifying: written by one of the nodes it names (a node already known stays whose it is).
                Some("leave") => some_s(v, "did")
                    .filter(|_| row.writer.as_deref().is_some_and(|w| v.get("nodes").and_then(Value::as_array).is_some_and(|ns| ns.iter().any(|n| n.as_str() == Some(w)))))
                    .map(str::to_string),
                _ => None,
            };
            if let (Some(did), Some(nodes)) = (did.as_deref(), v.get("nodes").and_then(Value::as_array)) {
                for n in nodes.iter().filter_map(Value::as_str) {
                    if !writers.contains_key(n) {
                        writers.insert(n.to_string(), did.to_string());
                        g.learned.push((n.to_string(), did.to_string()));
                    }
                }
            }
        }
        let acts: Vec<(Value, &str)> = parsed
            .into_iter()
            .map(|(r, mut v)| {
                let by = r.writer.as_ref().and_then(|w| writers.get(w.get(..64).unwrap_or(w))).cloned();
                v["id"] = Value::String(r.id.clone());
                v["by"] = by.map(Value::String).unwrap_or(Value::Null);
                (v, r.value.as_str())
            })
            .collect();
        // The `join` acts by id and whose they are, for the vouches that name them.
        let joins: BTreeMap<(String, String), Value> =
            acts.iter().filter(|(a, _)| s(a, "act") == Some("join")).filter_map(|(a, _)| Some(((s(a, "id")?.to_string(), s(a, "by")?.to_string()), a.clone()))).collect();
        // AN ACT NOT THERE YET when a role was taken from its writer (`Stood`) comes after that, whatever time it gives: it
        // is judged by what its writer may do since.
        let mut stood: Vec<(usize, Stood)> = acts.iter().flat_map(|(a, _)| stood_of(a)).enumerate().collect();
        let said = stood.len();
        stood.sort_by(|(_, a), (_, b)| a.at.total_cmp(&b.at).then_with(|| a.id.cmp(&b.id)));
        let mut acts: Vec<(Value, &str, bool)> = acts
            .into_iter()
            .map(|(mut a, text)| {
                let mut after = false;
                if rests_on_role(&a) && !stood.is_empty() {
                    let m = mark(s(&a, "id").unwrap_or_default(), text);
                    for (n, st) in &stood {
                        let its = s(&a, "by") == Some(st.did.as_str()) && !(s(&a, "id") == Some(st.id.as_str()) && s(&a, "by") == Some(st.by.as_str()));
                        if its && held.is_none_or(|h| h.contains(n)) && num(a.get("at")) <= st.at && !st.marks.contains(&m) {
                            a["at"] = serde_json::json!(st.at);
                            after = true;
                        }
                    }
                }
                (a, text, after)
            })
            .collect();
        // (Stable: of one act written twice, the first given is judged first.)
        acts.sort_by(|(a, x, p), (b, y, q)| num(a.get("at")).total_cmp(&num(b.get("at"))).then(p.cmp(q)).then_with(|| s(a, "id").cmp(&s(b, "id"))).then_with(|| x.cmp(y)));

        if let Some(o) = first {
            g.roles.insert(o.to_string(), Some("owner".into()));
            g.roster.insert(o.to_string());
            g.ever_listed.insert(o.to_string());
            g.role_history.push((0.0, o.to_string(), Some("owner".into())));
        }
        let mut removed: BTreeSet<String> = BTreeSet::new();
        for (a, text, _) in acts {
            // THE SAME ACT AGAIN (its public copy, or another device's row of it): counted already.
            if g.counted.iter().rev().zip(g.written.iter().rev()).take_while(|(c, _)| num(c.get("at")) == num(a.get("at"))).any(|(c, w)| w == text && s(c, "id") == s(&a, "id")) {
                continue;
            }
            let Some(by) = s(&a, "by").map(str::to_string) else { continue };
            if removed.contains(&by) {
                continue;
            }
            let role_at = |g: &Gov, removed: &BTreeSet<String>, d: &str| -> Option<String> {
                if removed.contains(d) { None } else { Some(g.roles.get(d).cloned().flatten().unwrap_or_else(|| "member".into())) }
            };
            let r = role_at(&g, &removed, &by);
            let r = r.as_deref();
            let act = s(&a, "act").unwrap_or("");
            let need = act_need(&a).unwrap_or("");
            let did = some_s(&a, "did");
            let code = some_s(&a, "code");
            let inv_exists = code.is_some_and(|c| g.invites.contains_key(c));
            let at_inf = at_or(&a, f64::INFINITY);
            let invite_ok = g.may_invite(r, at_inf);
            let banned_did = did.is_some_and(|d| g.bans.contains(d));
            let ok = match act {
                "grant" => g.may(&by, r, need) && did.is_some() && did != g.owner.as_deref() && matches!(s(&a, "role"), Some("admin" | "member")),
                "remove" | "ban" => {
                    did.is_some_and(|d| d != by && g.standing(&by, r) > g.standing(d, role_at(&g, &removed, d).as_deref().or(Some("member")))) && g.may(&by, r, need)
                }
                "unban" => g.may(&by, r, need) && banned_did,
                // LAPSED (a level group, rewards §5a): any member takes out another whose level ran out — never the owner,
                // never a ban: they ask again and are admitted when they contribute again. Honor system.
                // Only in a LEVEL GROUP (its join policy a level), and never the owner or an admin (review 10-07: anywhere,
                // a plain member could have put an admin out).
                "lapsed" => {
                    g.policy_at("", "join", f64::INFINITY).is_some_and(|w| level_of(w).is_some())
                        && g.roster.contains(&by)
                        && did.is_some_and(|d| {
                            d != by && Some(d) != g.owner.as_deref() && !removed.contains(d) && g.roster.contains(d) && rank(role_at(&g, &removed, d).as_deref()) < 2
                        })
                }
                // LEAVING: a member's own act (the owner hands the space on first).
                "leave" => r.is_some() && r != Some("owner") && did.is_none_or(|d| d == by),
                "added" | "member" => invite_ok && did.is_some() && !banned_did,
                // A REQUEST REJECTED (by one who may invite): a record only — the request ended.
                "reject" => invite_ok && did.is_some(),
                // ENTERED BY ITSELF (a code, the open door, a level): its own act, by the replay's own rule.
                "join" => did.is_none_or(|d| d == by) && g.admits(&by, &a, at_or(&a, now)).is_ok(),
                // VOUCHED (`vouch`): the owner's word that `did`'s own `join` counted — for a reader who cannot judge it. The
                // owner's then, or a later owner's; never one's who has handed the space on. It lets back in nobody put
                // out, and says nothing to a reader who judges the join itself: the join counts, or its code is known here.
                VOUCHED => {
                    let owned = g.role_history.iter().any(|(_, d, w)| *d == by && w.as_deref() == Some("owner"));
                    let join = some_s(&a, "join");
                    (g.owner.as_deref() == Some(by.as_str()) || (!owned && later.contains(&by)))
                        && join.is_some()
                        && !banned_did
                        && did.is_some_and(|d| !removed.contains(d) && !join.and_then(|j| joins.get(&(j.to_string(), d.to_string()))).is_some_and(|j| g.judges_join(d, j, now)))
                }
                "hide" => g.may(&by, r, need),
                "transfer" => g.may(&by, r, need) && did.is_some_and(|d| d != by && !removed.contains(d)),
                "invite" => invite_ok && code.is_some() && !inv_exists,
                "revoke-invite" => inv_exists && (g.invites[code.unwrap()].by == by || g.may(&by, r, "moderate")),
                "admitted" => {
                    // In force when admitted (an act with no time: now).
                    let by_code = inv_exists && g.invites[code.unwrap()].live(at_or(&a, now));
                    let join = g.policy_at("", "join", f64::INFINITY);
                    invite_ok
                        && did.is_some()
                        && !banned_did
                        && (by_code || (code == Some("open") && join == Some("anyone")) || (code == Some("level") && join.is_some_and(|w| level_of(w).is_some())))
                }
                "app" => g.may(&by, r, need) && s(&a, "app").is_some_and(app_name),
                "config" => {
                    g.may(&by, r, need)
                        && s(&a, "app").is_some_and(app_name)
                        && s(&a, "key").is_some_and(|k| js_len(k) <= 32 && (k != "read" || r == Some("owner")))
                }
                "policy" => {
                    g.may(&by, r, need)
                        && s(&a, "path").is_some_and(|p| js_len(p) <= 120)
                        && s(&a, "action").is_some_and(|x| ACTIONS.contains(&x))
                        && s(&a, "who").is_some_and(valid_who)
                }
                // A ROLE made, changed or deleted: by one who may (`roles`), carrying only what they may themselves.
                "role" => {
                    g.may(&by, r, need)
                        && some_s(&a, "role").is_some_and(|x| js_len(x) <= 40)
                        && (!truthy(a.get("on")) && a.get("on").is_some()
                            || some_s(&a, "name").is_some_and(|x| js_len(x) <= 40)
                                && a.get("perms").and_then(Value::as_array).is_some_and(|ps| {
                                    ps.iter().all(|p| p.as_str().is_some_and(|p| PERMS.contains(&p) && g.may(&by, r, p)))
                                }))
                }
                // A LIST of named people: any member makes one (1 to 50 DIDs); only its maker changes it.
                "list" => {
                    r.is_some()
                        && some_s(&a, "list").is_some_and(|x| js_len(x) <= 40 && g.lists.get(x).is_none_or(|(b, _)| *b == by))
                        && a.get("people").and_then(Value::as_array).is_some_and(|ps| {
                            (1..=50).contains(&ps.len()) && ps.iter().all(|p| p.as_str().is_some_and(|d| d.starts_with("did:") && js_len(d) <= 80))
                        })
                }
                // A role GIVEN or taken back: by one who may (`roles`) and holds all it carries; never the owner's.
                "assign" => {
                    let rid = some_s(&a, "role");
                    g.may(&by, r, need)
                        && did.is_some_and(|d| Some(d) != g.owner.as_deref() && !removed.contains(d))
                        && rid.and_then(|x| g.defined.get(x)).is_some_and(|role| role.perms.iter().all(|p| g.may(&by, r, p)))
                }
                _ => false,
            };
            if !ok {
                continue;
            }
            if a.get("stood").is_some() {
                let lost = g.loses(&a, Some(&by));
                let holds = stood.iter().filter(|(_, st)| Some(st.id.as_str()) == s(&a, "id") && st.by == by && st.at == num(a.get("at")) && lost.contains(&st.did));
                g.stood.extend(holds.map(|(n, _)| *n));
            }
            let at0 = num(a.get("at"));
            match act {
                "grant" => {
                    g.roles.insert(did.unwrap().into(), s(&a, "role").map(str::to_string));
                }
                "remove" | "ban" => {
                    let d = did.unwrap().to_string();
                    removed.insert(d.clone());
                    g.roles.remove(&d);
                    g.held.remove(&d);
                    if act == "ban" {
                        g.bans.insert(d);
                    }
                }
                "unban" => {
                    g.bans.remove(did.unwrap());
                }
                "lapsed" => {
                    let d = did.unwrap().to_string();
                    removed.insert(d.clone());
                    g.roles.remove(&d);
                    g.held.remove(&d);
                }
                "leave" => {
                    removed.insert(by.clone());
                    g.roles.remove(&by);
                    g.held.remove(&by);
                }
                "transfer" => {
                    if let Some(o) = g.owner.clone() {
                        g.roles.insert(o, Some("admin".into()));
                    }
                    g.owner = did.map(str::to_string);
                    g.roles.insert(did.unwrap().into(), Some("owner".into()));
                }
                "invite" => {
                    let c = code.unwrap().to_string();
                    g.invite_order.push(c.clone());
                    g.invites.insert(c.clone(), Invite { code: c, by: by.clone(), at: at0, expires: num(a.get("expires")), uses: num(a.get("uses")), revoked: false, admitted: vec![] });
                }
                "revoke-invite" => {
                    // As JavaScript had it: revoked by a truthy time.
                    g.invites.get_mut(code.unwrap()).unwrap().revoked = truthy(a.get("at"));
                }
                "app" => {
                    g.apps.insert(s(&a, "app").unwrap().into(), truthy(a.get("on")));
                }
                "config" => {
                    let (app, key) = (s(&a, "app").unwrap(), s(&a, "key").unwrap());
                    let value = a.get("value").cloned().unwrap_or(Value::Null);
                    g.configs.insert(format!("{app}/{key}"), value);
                }
                "policy" => {
                    let who = s(&a, "who").filter(|w| *w != "inherit").map(str::to_string);
                    g.set_policy(s(&a, "path").unwrap(), s(&a, "action").unwrap(), who, at0);
                }
                "role" => {
                    let id = s(&a, "role").unwrap().to_string();
                    if a.get("on").is_some() && !truthy(a.get("on")) {
                        g.defined.remove(&id);
                        for hs in g.held.values_mut() {
                            hs.remove(&id);
                        }
                        g.held_history.push((at0, "*".into(), id.clone(), false));
                    } else {
                        let perms = a["perms"].as_array().unwrap().iter().filter_map(Value::as_str).map(str::to_string).collect();
                        g.defined.insert(id, Role { name: s(&a, "name").unwrap().to_string(), perms });
                    }
                }
                "list" => {
                    let people = a["people"].as_array().unwrap().iter().filter_map(Value::as_str).map(str::to_string).collect();
                    g.lists.insert(s(&a, "list").unwrap().to_string(), (by.clone(), people));
                }
                "assign" => {
                    let (d, rid) = (did.unwrap().to_string(), s(&a, "role").unwrap().to_string());
                    let on = !(a.get("on").is_some() && !truthy(a.get("on")));
                    g.held_history.push((at0, d.clone(), rid.clone(), on));
                    let hs = g.held.entry(d).or_default();
                    if on {
                        hs.insert(rid);
                    } else {
                        hs.remove(&rid);
                    }
                }
                _ => {}
            }
            if act == "admitted" {
                if let Some(inv) = code.and_then(|c| g.invites.get_mut(c)) {
                    let d = did.unwrap().to_string();
                    if !inv.admitted.contains(&d) {
                        inv.admitted.push(d);
                    }
                }
            }
            if act == "join" && s(&a, "join") == Some("code") {
                let p = some_s(&a, "p").unwrap_or_default().to_string();
                if let Some(inv) = g.invites.values_mut().find(|i| join_proof(&i.code, &by) == p) {
                    if !inv.admitted.contains(&by) {
                        inv.admitted.push(by.clone());
                    }
                }
            }
            if matches!(act, "added" | "admitted" | "member" | VOUCHED) {
                removed.remove(did.unwrap());
                g.roster.insert(did.unwrap().into());
                g.ever_listed.insert(did.unwrap().into());
            }
            if act == "join" {
                removed.remove(&by);
                g.roster.insert(by.clone());
                g.ever_listed.insert(by.clone());
            }
            if matches!(act, "remove" | "ban" | "lapsed") {
                g.ever_out.insert(did.unwrap().into());
            }
            if act == "leave" {
                g.ever_out.insert(by.clone());
            }
            if act == "transfer" {
                g.ever_listed.insert(did.unwrap().into());
                g.role_history.push((at0, by.clone(), Some("admin".into())));
                g.role_history.push((at0, did.unwrap().into(), Some("owner".into())));
            }
            if act == "grant" {
                g.role_history.push((at0, did.unwrap().into(), s(&a, "role").map(str::to_string)));
            }
            if matches!(act, "remove" | "ban" | "lapsed") {
                g.role_history.push((at0, did.unwrap().into(), None));
            }
            if act == "leave" {
                g.role_history.push((at0, by.clone(), None));
            }
            g.counted.push(a);
            g.written.push(text.to_string());
        }
        for d in &removed {
            g.roles.insert(d.clone(), None);
            g.roster.remove(d);
            g.held.remove(d);
        }
        g.gone = removed;
        g.stood_all = g.stood.len() == said;
        g.short = !g.missing(&rows.iter().map(|r| r.id.clone()).collect()).is_empty();
        g
    }
}

#[cfg(test)]
mod tests;
