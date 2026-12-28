//! A PERSON's CIRCLES KEPT BY THEIR NODES (G2c 4a — circles.js `sync`, `takeFollows`, `takeCreds`, `issue`, the page's
//! before; `.claude/g2c-plan.md` 12-20 "WHAT IS LEFT — circles.js `sync`"): their FOLLOWERS from the follow notices in
//! their inbox (by their card's follow rule), the WRITE CREDENTIALS they hand to each friend and follower, those handed
//! to them, and each circle's list (`acts::kept`, `Group::Circle`).
//!
//! DISTRIBUTED, NO TURNS: every device's node of the account decides on the same inputs — the account's `people` table
//! read whole, the notices its inbox holds, its card's follow rule — and writes the same rows at once. A credential's
//! TOKEN is DERIVED (`token`: a keyed hash under the account's names seed — it never moves with a data-key rotation — of
//! the holder, the circle and when the relation was made), never drawn: every device issues the same table, and a
//! relation made again (a new `at`) a new one.
//!
//! The NOTICES are kept by the inbox's one opening (`history_round::inbox` → `noticed`); the FOLLOW RULE by the account
//! round, which reads the card (`keep_rule`); each, changed, begins the account's own round (`rekey_round::circles_now`),
//! which reads `people` and decides (`decide`) and writes (`rekey_round`'s circles step).

use craftworks_identity::{self as identity, Host};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

/// The circles: (which, the `people` relation its members hold).
pub const AUDIENCES: [(&str, &str); 2] = [("friends", "friend"), ("followers", "follower")];
/// Which circles' credentials a rule accepts (roles.js `CIRCLES_OF`).
fn circles_of(rule: &str) -> &'static [&'static str] {
    match rule {
        "followers" => &["followers", "friends"],
        "friends" => &["friends"],
        _ => &[],
    }
}

/// A NOTICE kept from the inbox: the newest `follow`/`unfollow` of each sender (`kind` "follow" | "unfollow", `cred` the
/// credential it cites), and the newest `cred` handed by each sender for each circle (`circle`, `token`).
///
/// WHOSE A FOLLOW IS: signed by the device `node` to this account (`identity::notice_ok`, checked as it is opened), it counts
/// once that device is known to be its sender's (`own`: `judge`). Each device keeps its own slot, so no one's word takes
/// the place of another's. An unsigned one: `identity::NOTICE_SIGNED_SINCE_MS`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Notice {
    pub from: String,
    pub kind: String,
    pub at: u64,
    pub cred: Option<String>,
    pub circle: Option<String>,
    pub token: Option<String>,
    /// The device that signed it (none: unsigned), and whether its sender's account was read to have it.
    pub node: Option<[u8; 32]>,
    pub own: bool,
    /// How often its sender's devices were asked for.
    pub tries: u8,
    /// Unsigned, and opened here only after unsigned ones stopped counting: it adds no follower.
    pub late: bool,
}
const NOTICES: &[u8] = b"identity_circles/notices/";
/// At most this many notices kept (the newest).
const NOTICES_MAX: usize = 4096;
/// The account's circles WANTED here: a social notice opened, or a circle in its mandate (R7: an account with none costs
/// nothing — its own round runs only where its files or its circles are known).
const ON: &[u8] = b"identity_circles/on/";

pub(crate) fn notices<H: Host>(h: &H, m: &[u8; 32]) -> Vec<Notice> {
    h.get_secret(&[NOTICES, &m[..]].concat()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
/// Whether member `m`'s circles are kept here: a social notice was opened for it, or its mandate holds a circle.
pub(crate) fn wanted<H: Host>(h: &H, m: &[u8; 32]) -> bool {
    h.get_secret(&[ON, &m[..]].concat()).is_some_and(|b| b == [1]) || identity::upkeep_mandate(h, m).is_some_and(|(me, s)| s.iter().any(|x| x.owner == me && x.group.as_deref().is_some_and(|g| g.starts_with("circle:"))))
}
fn hex32(s: &str) -> bool {
    s.len() == 32 && s.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
fn at_of(v: &Value) -> u64 {
    v.get("at").and_then(Value::as_f64).filter(|x| *x >= 0.0).map(|x| x as u64).unwrap_or(0)
}

/// AN INBOX ITEM OPENED (`history_round::inbox`, each once): a `follow`/`unfollow`/`cred` kept (the newest of its slot);
/// any social notice (those and `friend`, `friend-yes`, `unfriend` — a friend made or undone is a page's write to
/// `people`, which the round then follows) turns the account's circles on. True: the account's own round is owed now.
pub(crate) fn noticed<H: Host>(h: &mut H, m: &[u8; 32], v: &Value) -> bool {
    let kind = v["kind"].as_str().unwrap_or("");
    let Some(from) = v["from"].as_str().filter(|f| f.starts_with("did:")) else { return false };
    if !["follow", "unfollow", "cred", "friend", "friend-yes", "unfriend"].contains(&kind) {
        return false;
    }
    let mut changed = false;
    if !h.get_secret(&[ON, &m[..]].concat()).is_some_and(|b| b == [1]) {
        h.set_secret(&[ON, &m[..]].concat(), &[1]);
        changed = true;
    }
    let n = match kind {
        "follow" | "unfollow" => {
            let since = identity::NOTICE_SIGNED_SINCE_MS;
            let (at, cred) = (at_of(v), v["cred"].as_str().map(str::to_string));
            let node = if v["sig"].is_null() {
                if at >= since {
                    return changed;
                }
                None
            } else {
                // (Its sender's word to this account, or nobody's.)
                let node = v["node"].as_str().and_then(identity::unhex32);
                let sig = v["sig"].as_str().and_then(unhex);
                let (Some(node), Some(sig), Some(me), Some(them)) = (node, sig, identity::upkeep_account(h, m).map(|a| a.0), craftworks_account::did_bytes(from)) else { return changed };
                if !identity::notice_ok(&node, &sig, &identity::notice_message(&them, &me, kind, at, cred.as_deref().unwrap_or(""))) {
                    return changed;
                }
                Some(node)
            };
            Notice { from: from.into(), kind: kind.into(), at, cred, circle: None, token: None, node, own: false, tries: 0, late: node.is_none() && identity::upkeep_now_ms(h) >= since }
        }
        "cred" => {
            let (Some(circle), Some(token)) = (v["circle"].as_str().filter(|c| AUDIENCES.iter().any(|(w, _)| w == c)), v["token"].as_str().filter(|t| hex32(t))) else { return changed };
            Notice { from: from.into(), kind: kind.into(), at: at_of(v), cred: None, circle: Some(circle.into()), token: Some(token.into()), node: None, own: false, tries: 0, late: false }
        }
        _ => return changed,
    };
    // ITS SLOT: a sender's follow/unfollow by one device, or a sender's credential for a circle — the newest kept (ties: by the whole
    // notice, so every node keeps the same one whatever order the inbox gives).
    // (One known to be its sender's stays until the newer one is known to be too: a device can have been dropped since.)
    let mut all = notices(h, m);
    if all.iter().any(|x| x.own && slot(x) == slot(&n) && order(x) >= order(&n)) {
        return changed;
    }
    let slot = |x: &Notice| (slot(x), x.own);
    match all.iter().position(|x| slot(x) == slot(&n)) {
        Some(i) if order(&all[i]) >= order(&n) => return changed,
        Some(i) => all[i] = n,
        None => all.push(n),
    }
    if all.len() > NOTICES_MAX {
        // (Those known to be their senders' first: what anyone can send never pushes them out.)
        all.sort_by_key(|x| (!x.own, std::cmp::Reverse(x.at)));
        all.truncate(NOTICES_MAX);
    }
    h.set_secret(&[NOTICES, &m[..]].concat(), &bincode::serialize(&all).expect("notices encode"));
    true
}

type Slot = (String, bool, Option<String>, Option<[u8; 32]>);
fn slot(x: &Notice) -> Slot {
    (x.from.clone(), x.kind == "cred", x.circle.clone(), x.node)
}
/// Which of a slot is kept: the newest (an unsigned one opened late, never before one opened in time).
fn order(x: &Notice) -> (bool, u64, String, Option<String>, Option<String>) {
    (!x.late, x.at, x.kind.clone(), x.cred.clone(), x.token.clone())
}
fn unhex(s: &str) -> Option<Vec<u8>> {
    (s.len() % 2 == 0 && s.is_ascii()).then(|| (0..s.len() / 2).map(|i| u8::from_str_radix(&s[2 * i..2 * i + 2], 16).ok()).collect()).flatten()
}
/// At most this many senders' devices asked in one round, and how often one is asked for at every wake-up (then only with
/// a round begun for another reason).
const SENDERS_A_ROUND: usize = 16;
const SENDER_TRIES: u8 = 5;
/// THE SENDERS whose signed notices wait for their devices to be known, the least asked first. A rule that takes nobody:
/// none.
pub(crate) fn senders_wanted(all: &[Notice], rule: Option<&str>) -> Vec<[u8; 32]> {
    if !rule.is_some_and(|r| r == "anyone" || !circles_of(r).is_empty()) {
        return Vec::new();
    }
    let mut w: Vec<(u8, &str)> = all.iter().filter(|n| n.node.is_some() && !n.own).map(|n| (n.tries, n.from.as_str())).collect();
    w.sort();
    let mut out: Vec<[u8; 32]> = Vec::new();
    for d in w.into_iter().filter_map(|(_, d)| craftworks_account::did_bytes(d)) {
        if !out.contains(&d) {
            out.push(d);
        }
    }
    out.truncate(SENDERS_A_ROUND);
    out
}
/// Whether sender `did` is worth asking for at the next wake-up.
pub(crate) fn soon(all: &[Notice], did: &[u8; 32]) -> bool {
    let d = craftworks_account::did(did);
    all.iter().any(|n| n.from == d && n.node.is_some() && !n.own && n.tries < SENDER_TRIES)
}
fn change<H: Host>(h: &mut H, m: &[u8; 32], f: impl Fn(&mut Notice)) {
    let was = notices(h, m);
    let mut all = was.clone();
    all.iter_mut().filter(|n| n.node.is_some() && !n.own).for_each(f);
    if all != was {
        // (Two of one slot now known to be theirs: the newer one kept.)
        let mut best: BTreeMap<(Slot, bool), Notice> = BTreeMap::new();
        for n in all {
            let k = (slot(&n), n.own);
            if best.get(&k).is_none_or(|b| order(b) < order(&n)) {
                best.insert(k, n);
            }
        }
        let all: Vec<Notice> = best.into_values().collect();
        h.set_secret(&[NOTICES, &m[..]].concat(), &bincode::serialize(&all).expect("notices encode"));
    }
}
/// These senders' devices asked for now.
pub(crate) fn asked<H: Host>(h: &mut H, m: &[u8; 32], dids: &[[u8; 32]]) {
    let dids: Vec<String> = dids.iter().map(craftworks_account::did).collect();
    change(h, m, |n| if dids.contains(&n.from) { n.tries = n.tries.saturating_add(1) });
}
/// THE SENDERS' DEVICES READ (`Reading::others`): each notice signed by one of its sender's is theirs from now on. One that is
/// not waits: a device just added may not be read yet.
pub(crate) fn judge<H: Host>(h: &mut H, m: &[u8; 32], read: &[(String, Vec<[u8; 32]>)]) {
    if !read.is_empty() {
        change(h, m, |n| n.own = read.iter().any(|(d, nodes)| *d == n.from && n.node.is_some_and(|x| nodes.contains(&x))));
    }
}
/// EACH SENDER's FOLLOW OR UNFOLLOW that counts: the newest of those known to be theirs; none, the unsigned one.
fn follows(all: &[Notice]) -> Vec<&Notice> {
    let mut by: BTreeMap<&str, &Notice> = BTreeMap::new();
    for n in all.iter().filter(|n| (n.kind == "follow" || n.kind == "unfollow") && (n.own || n.node.is_none())) {
        let order = |x: &Notice| (x.own, x.at, x.kind.clone(), x.cred.clone(), x.node);
        by.entry(&n.from).and_modify(|b| if order(b) < order(n) { *b = n }).or_insert(n);
    }
    by.into_values().collect()
}

/// THE FOLLOW RULE (roles.js `followable`: the card's personal policy `profile`/`follow`, walked up to the space's —
/// anyone · friends · followers · nobody/author; none set: anyone): the card's `act:*` rows and its `policy:<path>|<action>`
/// rows (acts made before anything) replayed as the page replays them (`Gov::replay`, the writer `card`).
pub fn follow_rule(did: &str, card: &BTreeMap<Vec<u8>, Vec<u8>>, now_ms: u64) -> String {
    let rows: Vec<craftworks_gov::Row> = card
        .iter()
        .filter(|(_, v)| !v.is_empty())
        .filter_map(|(k, v)| {
            let k = std::str::from_utf8(k).ok()?;
            let v = std::str::from_utf8(v).ok()?;
            let value = if k.starts_with("act:") {
                v.to_string()
            } else {
                let (path, action) = k.strip_prefix("policy:")?.rsplit_once('|')?;
                if action.is_empty() || !action.bytes().all(|b| b.is_ascii_lowercase()) {
                    return None;
                }
                serde_json::json!({ "at": 0, "act": "policy", "path": path, "action": action, "who": v }).to_string()
            };
            Some(craftworks_gov::Row { id: k.to_string(), value, writer: Some("card".into()) })
        })
        .collect();
    let writers: BTreeMap<String, String> = [("card".to_string(), did.to_string())].into();
    let g = craftworks_gov::Gov::replay(&rows, &writers, Some(did), now_ms as f64);
    let mut p = "profile".to_string();
    loop {
        if let Some(w) = g.policy_at(&p, "follow", f64::INFINITY) {
            return w.to_string();
        }
        if p.is_empty() {
            return "anyone".into();
        }
        p = p.rsplit_once('/').map(|x| x.0.to_string()).unwrap_or_default();
    }
}
const RULE: &[u8] = b"identity_circles/follow-rule/";
pub(crate) fn rule<H: Host>(h: &H, m: &[u8; 32]) -> Option<String> {
    h.get_secret(&[RULE, &m[..]].concat()).and_then(|b| String::from_utf8(b).ok())
}
/// THE CARD READ by the account round: its follow rule kept — changed, and the circles kept here, the account's own
/// round owed now (`rekey_round::circles_now`).
pub(crate) fn keep_rule<H: Host>(h: &mut H, m: &[u8; 32], did: &str, card: &BTreeMap<Vec<u8>, Vec<u8>>) {
    let now = identity::upkeep_now_ms(h);
    let r = follow_rule(did, card, now);
    if rule(h, m).as_deref() == Some(r.as_str()) {
        return;
    }
    h.set_secret(&[RULE, &m[..]].concat(), r.as_bytes());
    if wanted(h, m) {
        crate::rekey_round::circles_now(h, m);
    }
}

#[cfg(test)]
thread_local! {
    /// A MUTANT: each credential's token drawn (the page's `crypto.getRandomValues`), not derived — two devices, two.
    pub(crate) static DRAWN_TOKENS: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };
    /// THE NEGATIVE CONTROL: nothing decided by the node (circles.js `sync` the only keeper, as before).
    pub(crate) static NO_CIRCLES: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
pub(crate) fn no_circles() -> bool {
    #[cfg(test)]
    return NO_CIRCLES.with(|x| x.get());
    #[cfg(not(test))]
    false
}

/// A WRITE CREDENTIAL's TOKEN (32 hex, the name of its unlisted table): a keyed hash under the account's NAMES SEED of the
/// holder, the circle and the relation's `at` — the same on every device of the account, unguessable by anyone else.
pub fn token(names: &[u8; 32], did: &str, circle: &str, at: u64) -> String {
    #[cfg(test)]
    {
        let n = DRAWN_TOKENS.with(|x| x.get());
        if n > 0 {
            DRAWN_TOKENS.with(|x| x.set(n.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407)));
            return format!("{:016x}{:016x}", n, n.rotate_left(17));
        }
    }
    let key = blake3::derive_key("craftworks 2026-12-20 circle credential", names);
    let mut h = blake3::Hasher::new_keyed(&key);
    h.update(did.as_bytes()).update(&[0]).update(circle.as_bytes()).update(&[0]).update(&at.to_le_bytes());
    identity::hex(&h.finalize().as_bytes()[..16])
}

/// A CREDENTIAL to hand: its holder, circle, token and `at` (the relation's: the bytes every device writes).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Issue {
    pub did: String,
    pub circle: String,
    pub token: String,
    pub at: u64,
}
/// WHAT THE NODE OWES THE ACCOUNT's CIRCLES, from one whole picture.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Decided {
    /// Rows of `people` (`<relation>/<did>` → `{"at":…[,"about":…]}`; `None`: removed).
    pub people: Vec<(Vec<u8>, Option<Vec<u8>>)>,
    /// Credentials handed now: their tables written (`for`), listed in the directory, told to their holders.
    pub issue: Vec<Issue>,
    /// Credentials taken back: (holder, circle, token) — their table's `for` cleared.
    pub revoke: Vec<(String, String, String)>,
    /// Each circle's people as they should be (its list: `acts::kept`, `Group::Circle`).
    pub want: BTreeMap<String, Vec<String>>,
}

/// THE PICTURE: this account, its names seed, its `people` table read whole, its notices and its follow rule (`None`: not
/// read yet — no follower decided).
pub struct Inputs<'a> {
    pub me: &'a str,
    pub names: &'a [u8; 32],
    pub people: &'a BTreeMap<Vec<u8>, craftworks_feed::Row>,
    pub notices: &'a [Notice],
    pub rule: Option<&'a str>,
}

/// `people` as edge.js reads it: `<rel>/<did>` → `{ at, about? }`.
struct People(BTreeMap<String, Value>);
impl People {
    fn of(rows: &BTreeMap<Vec<u8>, craftworks_feed::Row>) -> People {
        People(rows.iter().filter_map(|(k, r)| Some((String::from_utf8(k.clone()).ok()?, serde_json::from_slice(&r.value).unwrap_or(Value::Null)))).collect())
    }
    fn is(&self, rel: &str, did: &str) -> bool {
        self.0.contains_key(&format!("{rel}/{did}"))
    }
    fn at(&self, rel: &str, did: &str) -> u64 {
        self.0.get(&format!("{rel}/{did}")).map(at_of).unwrap_or(0)
    }
    fn token(&self, rel: &str, did: &str) -> Option<&str> {
        self.0.get(&format!("{rel}/{did}"))?.get("about")?.get("token")?.as_str()
    }
    fn list(&self, rel: &str) -> Vec<String> {
        let p = format!("{rel}/");
        self.0.keys().filter_map(|k| k.strip_prefix(&p)).map(str::to_string).collect()
    }
    fn set(&mut self, out: &mut Vec<(Vec<u8>, Option<Vec<u8>>)>, rel: &str, did: &str, on: Option<(u64, Option<&str>)>) {
        let k = format!("{rel}/{did}");
        match on {
            Some((at, token)) => {
                // (edge.js `set`'s bytes: `JSON.stringify({ at, ...(about ? { about } : {}) })`.)
                let v = match token {
                    Some(t) => format!("{{\"at\":{at},\"about\":{{\"token\":\"{t}\"}}}}"),
                    None => format!("{{\"at\":{at}}}"),
                };
                self.0.insert(k.clone(), serde_json::from_str(&v).unwrap_or(Value::Null));
                out.push((k.into_bytes(), Some(v.into_bytes())));
            }
            None => {
                self.0.remove(&k);
                out.push((k.into_bytes(), None));
            }
        }
    }
    /// A circle's people: its relation's, never this account or one it blocks.
    fn want(&self, me: &str, relation: &str) -> Vec<String> {
        self.list(relation).into_iter().filter(|d| d != me && !self.is("block", d)).collect()
    }
}

/// THE DECISIONS (pure — circles.js `takeFollows`, `takeCreds`, `issue` and `sync`'s lists, in that order):
///  - FOLLOWERS: each sender's newest notice (`follows`: known to be theirs) — a `follow` counts where the rule lets them (anyone; nobody/author never;
///    friends/followers by the credential it cites — one of those circles' credentials HELD by them: the token their
///    `cred-<circle>` row names, or the one derived for them now); an `unfollow` never. `follower/<did>` set or removed.
///  - HELD: each sender's newest `cred` for a circle, newer than the `credin-<circle>/<from>` row, with another token.
///  - ISSUED: per circle, each of its people without a `cred-<circle>` row handed one (`token`), each row whose holder is
///    no longer one taken back.
pub fn decide(i: &Inputs) -> Decided {
    let mut out = Decided::default();
    if no_circles() {
        return out;
    }
    let mut p = People::of(i.people);
    let before = p.0.clone();
    let held = |did: &str, cred: &str, circle: &str| {
        let pb = People(before.clone());
        let rel = AUDIENCES.iter().find(|(w, _)| *w == circle).map(|x| x.1).unwrap_or("");
        pb.token(&format!("cred-{circle}"), did) == Some(cred) || (pb.want(i.me, rel).iter().any(|d| d == did) && !pb.is(&format!("cred-{circle}"), did) && token(i.names, did, circle, pb.at(rel, did)) == cred)
    };
    if let Some(rule) = i.rule {
        for n in follows(i.notices) {
            // (An unsigned one opened late: nobody added, nobody taken off on its word; the rule still holds for a follower.)
            if n.from == i.me || (n.late && (n.kind == "unfollow" || !p.is("follower", &n.from))) {
                continue;
            }
            let on = n.kind == "follow"
                && match rule {
                    "anyone" => true,
                    r => n.cred.as_deref().filter(|c| hex32(c)).is_some_and(|c| circles_of(r).iter().any(|w| held(&n.from, c, w))),
                };
            if p.is("follower", &n.from) != on {
                let mut rows = Vec::new();
                p.set(&mut rows, "follower", &n.from, on.then_some((n.at, None)));
                out.people.extend(rows);
            }
        }
    }
    for n in i.notices.iter().filter(|n| n.kind == "cred") {
        let (Some(circle), Some(t)) = (&n.circle, &n.token) else { continue };
        let rel = format!("credin-{circle}");
        if p.token(&rel, &n.from) != Some(t.as_str()) && p.at(&rel, &n.from) <= n.at {
            let mut rows = Vec::new();
            p.set(&mut rows, &rel, &n.from, Some((n.at, Some(t))));
            out.people.extend(rows);
        }
    }
    for (circle, relation) in AUDIENCES {
        let want = p.want(i.me, relation);
        let rel = format!("cred-{circle}");
        for did in &want {
            if p.is(&rel, did) {
                continue;
            }
            let at = p.at(relation, did);
            let t = token(i.names, did, circle, at);
            let mut rows = Vec::new();
            p.set(&mut rows, &rel, did, Some((at, Some(&t))));
            out.people.extend(rows);
            out.issue.push(Issue { did: did.clone(), circle: circle.into(), token: t, at });
        }
        for did in p.list(&rel) {
            if want.contains(&did) {
                continue;
            }
            if let Some(t) = p.token(&rel, &did).filter(|t| hex32(t)).map(str::to_string) {
                out.revoke.push((did.clone(), circle.into(), t));
            }
            let mut rows = Vec::new();
            p.set(&mut rows, &rel, &did, None);
            out.people.extend(rows);
        }
        out.want.insert(circle.into(), want);
    }
    out
}

/// A credential's TABLE `for` row (circles.js `issue`'s bytes: `JSON.stringify({ did, circle, at })`).
pub fn for_row(x: &Issue) -> Vec<u8> {
    format!("{{\"did\":{},\"circle\":{},\"at\":{}}}", serde_json::to_string(&x.did).unwrap_or_default(), serde_json::to_string(&x.circle).unwrap_or_default(), x.at).into_bytes()
}
/// TOLD THEIR CREDENTIAL (circles.js `issue`'s `index.send`): `{ kind: "cred", circle, token, from, at }` sealed to the
/// holder's inbox key into their inbox — the SAME bytes from every device (its seal's randomness derived under the names
/// seed: never from what anyone else knows, the token rides in it).
pub fn told(names: &[u8; 32], me: &str, x: &Issue, inbox: &[u8; 32]) -> Option<crate::upkeep::Io> {
    let item = format!("{{\"kind\":\"cred\",\"circle\":{},\"token\":\"{}\",\"from\":{},\"at\":{}}}", serde_json::to_string(&x.circle).ok()?, x.token, serde_json::to_string(me).ok()?, x.at);
    let mut k = blake3::Hasher::new_keyed(&blake3::derive_key("craftworks 2026-12-20 circle credential told", names));
    k.update(x.did.as_bytes()).update(&[0]).update(x.token.as_bytes());
    let sealed = identity::seal_to(inbox, item.as_bytes(), *k.finalize().as_bytes());
    let address = identity::inbox_address(&craftworks_account::did_bytes(&x.did)?);
    Some(crate::upkeep::Io::Put { code: crate::upkeep::Code::Bag, params: address.to_vec(), state: craftworks_bag_contract::encode(&address, &[craftworks_account::bags::grind(&address, &sealed)]) })
}

/// THE INBOX KEYS of the account's circles' people, as their cards were read here (`did` → key): whom a credential or
/// a circle's `invited` is sealed to.
const INBOX: &[u8] = b"identity_circles/inbox/";
pub(crate) fn inbox_keys<H: Host>(h: &H, m: &[u8; 32]) -> BTreeMap<String, [u8; 32]> {
    h.get_secret(&[INBOX, &m[..]].concat()).and_then(|b| bincode::deserialize(&b).ok()).unwrap_or_default()
}
pub(crate) fn keep_inbox_keys<H: Host>(h: &mut H, m: &[u8; 32], read: &[(String, [u8; 32])]) {
    let mut k = inbox_keys(h, m);
    let n = k.clone();
    for (d, key) in read {
        k.insert(d.clone(), *key);
    }
    if k != n {
        h.set_secret(&[INBOX, &m[..]].concat(), &bincode::serialize(&k).expect("keys encode"));
    }
}
/// The people whose inbox key is wanted and not known here: every holder handed a credential now, and each circle's
/// people (a circle's `added` is told).
pub fn inbox_wanted(d: &Decided, known: &BTreeMap<String, [u8; 32]>) -> Vec<String> {
    let mut w: BTreeSet<String> = d.issue.iter().map(|x| x.did.clone()).collect();
    w.extend(d.want.values().flatten().cloned());
    w.into_iter().filter(|x| !known.contains_key(x)).collect()
}

/// EACH CIRCLE's VIEW (`acts::GroupView`, kept at `member ‖ the account's DID` — the circle's "parent" is its owner):
/// `passes[which]` its people, their inbox keys.
pub fn view(d: &Decided, inbox: &BTreeMap<String, [u8; 32]>) -> crate::acts::GroupView {
    let roster: BTreeSet<String> = d.want.values().flatten().cloned().collect();
    crate::acts::GroupView {
        roster: roster.iter().cloned().collect(),
        share_anyone: false,
        passes: d.want.clone(),
        admins: Vec::new(),
        inbox: roster.iter().filter_map(|x| Some((x.clone(), identity::hex(inbox.get(x)?)))).collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const ME: &str = "did:craftec:me";
    const NAMES: [u8; 32] = [0x4E; 32];
    fn people(rows: &[(&str, &str)]) -> BTreeMap<Vec<u8>, craftworks_feed::Row> {
        rows.iter().map(|(k, v)| (k.as_bytes().to_vec(), craftworks_feed::Row { value: v.as_bytes().to_vec(), id: ([1; 32], 1) })).collect()
    }
    fn follow(from: &str, at: u64, cred: Option<&str>) -> Notice {
        Notice { from: from.into(), kind: "follow".into(), at, cred: cred.map(str::to_string), circle: None, token: None, node: None, own: false, tries: 0, late: false }
    }
    fn run(p: &BTreeMap<Vec<u8>, craftworks_feed::Row>, n: &[Notice], rule: Option<&str>) -> Decided {
        decide(&Inputs { me: ME, names: &NAMES, people: p, notices: n, rule })
    }
    fn row<'a>(d: &'a Decided, k: &str) -> Option<&'a Option<Vec<u8>>> {
        d.people.iter().find(|(x, _)| x == k.as_bytes()).map(|(_, v)| v)
    }
    fn text(v: &Option<Vec<u8>>) -> Option<String> {
        v.as_ref().map(|b| String::from_utf8(b.clone()).unwrap())
    }

    /// WHICH NOTICE OF A SENDER COUNTS (`follows`): the newest one known to be theirs, before any unsigned one; one signed by a
    /// device not known to be theirs, never, however new. An unsigned one opened late adds nobody and takes nobody off,
    /// and the rule still holds for a follower. Who waits to be known: the least asked first, none where the rule takes
    /// nobody.
    #[test]
    fn a_follow_counts_once_its_device_is_its_senders() {
        let f = "did:craftec:f";
        let by = |kind: &str, at: u64, node: Option<u8>, own: bool, late: bool| Notice { kind: kind.into(), node: node.map(|n| [n; 32]), own, late, ..follow(f, at, None) };
        let (none, had) = (people(&[]), people(&[("follower/did:craftec:f", r#"{"at":1}"#)]));
        let after = |p: &BTreeMap<Vec<u8>, craftworks_feed::Row>, n: &[Notice], rule: &str| row(&run(p, n, Some(rule)), "follower/did:craftec:f").map(|v| v.is_some());
        assert_eq!(after(&none, &[by("follow", 7, Some(1), true, false)], "anyone"), Some(true));
        assert_eq!(after(&none, &[by("follow", 7, Some(2), false, false)], "anyone"), None, "not known to be theirs");
        assert_eq!(after(&had, &[by("follow", 7, Some(1), true, false), by("unfollow", 99, Some(2), false, false), by("unfollow", 98, None, false, false)], "anyone"), None, "their own word stands");
        assert_eq!(after(&had, &[by("follow", 7, Some(1), true, false), by("unfollow", 9, Some(3), true, false)], "anyone"), Some(false), "another device of theirs, newer");
        assert_eq!(after(&none, &[by("follow", 7, None, false, true)], "anyone"), None, "late: adds nobody");
        assert_eq!(after(&had, &[by("unfollow", 7, None, false, true)], "anyone"), None, "late: takes nobody off");
        assert_eq!(after(&had, &[by("follow", 1, None, false, true)], "friends"), Some(false), "late: the rule still holds");
        let did = |b: u8| craftworks_account::did(&[b; 32]);
        let w = |b: u8, tries: u8, own: bool| Notice { from: did(b), tries, own, ..by("follow", 7, Some(1), false, false) };
        let all = [w(1, 3, false), w(2, 0, false), w(3, 0, true), w(4, SENDER_TRIES, false)];
        assert_eq!(senders_wanted(&all, Some("anyone")), [[2; 32], [1; 32], [4; 32]]);
        assert!(senders_wanted(&all, Some("nobody")).is_empty() && senders_wanted(&all, None).is_empty());
        assert!(soon(&all, &[1; 32]) && !soon(&all, &[4; 32]) && !soon(&all, &[3; 32]));
        assert_eq!(senders_wanted(&(0..40).map(|b| w(b, 0, false)).collect::<Vec<_>>(), Some("anyone")).len(), SENDERS_A_ROUND);
    }

    /// A DEVICE's NEWER NOTICE is asked about anew (it may have been dropped since), and the one known to be its sender's stands
    /// until then; once known too, the newer one alone is kept.
    #[test]
    fn a_devices_newer_follow_is_judged_anew() {
        let mut h = crate::testhost::Map::default();
        let m = [1u8; 32];
        let n = |kind: &str, at: u64, own: bool| Notice { kind: kind.into(), node: Some([7; 32]), own, ..follow("did:craftec:f", at, None) };
        let two = vec![n("follow", 7, true), n("unfollow", 9, false)];
        assert_eq!(follows(&two), [&two[0]], "the known one stands");
        h.set_secret(&[NOTICES, &m[..]].concat(), &bincode::serialize(&two).unwrap());
        judge(&mut h, &m, &[("did:craftec:f".into(), vec![[8; 32]])]);
        assert_eq!(notices(&h, &m), two, "dropped since: nothing taken from it");
        judge(&mut h, &m, &[("did:craftec:f".into(), vec![[7; 32]])]);
        assert_eq!(notices(&h, &m), [n("unfollow", 9, true)]);
    }

    /// FOLLOWERS BY THE RULE (circles.js `takeFollows` — roles.js `mayWrite` for `follow`): anyone — the follower counted
    /// (`{"at":<its notice's>}`, edge.js's bytes); nobody — not; friends — only with the friends credential they HOLD
    /// cited (the derived one handed to them, or the one their `cred-friends` row names); an `unfollow` takes them off.
    /// CONTROLS: no rule read yet decides no follower; a wrong token, none.
    #[test]
    fn followers_are_counted_by_the_follow_rule() {
        let p = people(&[]);
        let d = run(&p, &[follow("did:craftec:f", 7, None)], Some("anyone"));
        assert_eq!(row(&d, "follower/did:craftec:f").and_then(text).as_deref(), Some(r#"{"at":7}"#));
        assert!(row(&run(&p, &[follow("did:craftec:f", 7, None)], Some("nobody")), "follower/did:craftec:f").is_none(), "nobody: none");
        assert!(run(&p, &[follow("did:craftec:f", 7, None)], None).people.is_empty(), "control: no rule read — no follower decided");
        // FRIENDS ONLY: F a friend, citing the token derived for them.
        let fp = people(&[("friend/did:craftec:f", r#"{"at":100}"#)]);
        let t = token(&NAMES, "did:craftec:f", "friends", 100);
        let d = run(&fp, &[follow("did:craftec:f", 7, Some(&t))], Some("friends"));
        assert!(row(&d, "follower/did:craftec:f").is_some(), "a friend citing their credential follows: {d:?}");
        let d = run(&fp, &[follow("did:craftec:f", 7, Some(&"ab".repeat(16)))], Some("friends"));
        assert!(row(&d, "follower/did:craftec:f").is_none(), "control: a token not theirs — no follow");
        let d = run(&people(&[]), &[follow("did:craftec:f", 7, Some(&t))], Some("friends"));
        assert!(row(&d, "follower/did:craftec:f").is_none(), "control: not a friend — their old token counts for nothing");
        // (A row's own token — one handed before, by a page — counts too.)
        let old = "cd".repeat(16);
        let held = people(&[("friend/did:craftec:f", r#"{"at":100}"#), ("cred-friends/did:craftec:f", &format!(r#"{{"at":1,"about":{{"token":"{old}"}}}}"#))]);
        assert!(row(&run(&held, &[follow("did:craftec:f", 7, Some(&old))], Some("friends")), "follower/did:craftec:f").is_some());
        // UNFOLLOW.
        let was = people(&[("follower/did:craftec:f", r#"{"at":1}"#)]);
        let d = run(&was, &[Notice { kind: "unfollow".into(), ..follow("did:craftec:f", 9, None) }], Some("anyone"));
        assert_eq!(row(&d, "follower/did:craftec:f"), Some(&None), "unfollowed: off");
    }

    /// CREDENTIALS HANDED, THE SAME FROM EVERY DEVICE (circles.js `issue` drew 16 random bytes per holder — each device a
    /// table of its own): per friend and follower a `cred-<circle>` row naming the DERIVED token (`token`: the names seed,
    /// the holder, the circle, the relation's `at`), its table's `for` and the told item the same bytes on any device
    /// (two decisions on one picture: one answer); never this account or one it blocks; a holder no longer one, theirs
    /// taken back. MUTANT `DRAWN_TOKENS` (the page's draw): two devices, two tokens — caught.
    #[test]
    fn credentials_are_derived_so_every_device_issues_the_same() {
        let p = people(&[("friend/did:craftec:f", r#"{"at":100}"#), ("friend/did:craftec:b", r#"{"at":101}"#), ("block/did:craftec:b", r#"{"at":102}"#), ("friend/did:craftec:me", r#"{"at":103}"#), ("follower/did:craftec:g", r#"{"at":200}"#)]);
        let (a, b) = (run(&p, &[], Some("anyone")), run(&p, &[], Some("anyone")));
        assert_eq!(a, b, "device A's and device B's nodes: the same");
        let t = token(&NAMES, "did:craftec:f", "friends", 100);
        assert_eq!(a.issue, vec![Issue { did: "did:craftec:f".into(), circle: "friends".into(), token: t.clone(), at: 100 }, Issue { did: "did:craftec:g".into(), circle: "followers".into(), token: token(&NAMES, "did:craftec:g", "followers", 200), at: 200 }]);
        assert_eq!(row(&a, "cred-friends/did:craftec:f").and_then(text), Some(format!(r#"{{"at":100,"about":{{"token":"{t}"}}}}"#)));
        assert_eq!(for_row(&a.issue[0]), br#"{"did":"did:craftec:f","circle":"friends","at":100}"#.to_vec());
        let inbox = [0x33; 32];
        assert_eq!(told(&NAMES, ME, &a.issue[0], &inbox), told(&NAMES, ME, &b.issue[0], &inbox), "told: one item from any device");
        assert_eq!(a.want["friends"], vec!["did:craftec:f".to_string()], "never this account or one it blocks");
        assert!(token(&[0x4F; 32], "did:craftec:f", "friends", 100) != t && token(&NAMES, "did:craftec:f", "friends", 101) != t, "another account's, or the relation made again: another token");
        // TAKEN BACK: F no longer a friend.
        let gone = people(&[(&*format!("cred-friends/did:craftec:f"), &*format!(r#"{{"at":100,"about":{{"token":"{t}"}}}}"#))]);
        let d = run(&gone, &[], Some("anyone"));
        assert_eq!(d.revoke, vec![("did:craftec:f".into(), "friends".into(), t.clone())]);
        assert_eq!(row(&d, "cred-friends/did:craftec:f"), Some(&None));
        // MUTANT: drawn.
        DRAWN_TOKENS.with(|x| x.set(11));
        let a = run(&p, &[], Some("anyone"));
        DRAWN_TOKENS.with(|x| x.set(12));
        let b = run(&p, &[], Some("anyone"));
        DRAWN_TOKENS.with(|x| x.set(0));
        assert_ne!(a.issue[0].token, b.issue[0].token, "mutant `DRAWN_TOKENS`: two devices, two tokens");
    }

    /// HELD (circles.js `takeCreds`): the newest credential each sender handed for a circle, as `credin-<circle>/<from>`
    /// with its token — once; an older one never replaces it. CONTROL: one already held, nothing.
    #[test]
    fn credentials_handed_to_this_account_are_held() {
        let t = "ef".repeat(16);
        let n = Notice { from: "did:craftec:h".into(), kind: "cred".into(), at: 50, cred: None, circle: Some("friends".into()), token: Some(t.clone()), node: None, own: false, tries: 0, late: false };
        let d = run(&people(&[]), std::slice::from_ref(&n), None);
        assert_eq!(row(&d, "credin-friends/did:craftec:h").and_then(text), Some(format!(r#"{{"at":50,"about":{{"token":"{t}"}}}}"#)));
        let held = people(&[("credin-friends/did:craftec:h", &format!(r#"{{"at":50,"about":{{"token":"{t}"}}}}"#))]);
        assert!(run(&held, &[n.clone()], None).people.is_empty(), "control: held already");
        let newer = people(&[("credin-friends/did:craftec:h", r#"{"at":60,"about":{"token":"00000000000000000000000000000000"}}"#)]);
        assert!(run(&newer, &[n], None).people.is_empty(), "an older one never replaces it");
    }

    /// THE FOLLOW RULE from the card, AS THE PAGE REPLAYS IT (roles.js `followable` → `G.replay`, the one replay): a
    /// policy the replay takes is the rule (walked up from `profile`); none: anyone.
    /// FINDING (12-20): the replay takes no `follow` policy — `follow` is not in `gov::ACTIONS` — so app-settings'
    /// "Follow you" is never in force, on the page as here: every rule reads `anyone` (the node agrees with the page's
    /// `credToCite`, so a follower's page and this node never disagree). Asserted, so the day it is taken this fails.
    #[test]
    fn the_follow_rule_is_the_cards_as_the_page_replays_it() {
        let card = |rows: &[(&str, &str)]| rows.iter().map(|(k, v)| (k.as_bytes().to_vec(), v.as_bytes().to_vec())).collect::<BTreeMap<_, _>>();
        assert_eq!(follow_rule(ME, &card(&[]), 1), "anyone");
        assert_eq!(follow_rule(ME, &card(&[("policy:profile|follow", "friends")]), 1), "anyone", "FINDING: the replay takes no `follow` policy");
        assert!(!craftworks_gov::ACTIONS.contains(&"follow"));
    }
}
