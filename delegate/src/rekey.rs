//! WHAT TO RE-KEY with no page open (R4c) — `file-keys.js`'s decisions, from a space read (`table::Reading`):
//!
//! - A REMOVAL in the merged key tree: a NEW SALT (`salt/<n+1>`, the `salt` row naming it, the old ones kept for
//!   burning), the same bytes from every node (`canonical`, 12-20 — before, from the acts' count, one writer). Every row
//!   keyed under an older salt is then due, and one keyed under a salt for this number that lost to the merge (`stale`).
//! - A row keyed PUBLIC whose app no longer reads in public: due (sealed for the members).
//! - A row ADOPTED from another space (`n` -2): due (copied under this space's salt).
//!
//! WHO DOES A ROW: EVERY member's node, at once (owner 12-20; before, a rank per row — the k-th's node only after
//! k × 60 s, `rekey_round::SHARED`, the tests' control). Rows only move forward, so a member on an older view never
//! undoes one, and two doing one make the same pieces (the key is derived).

use std::collections::BTreeMap;

use serde_json::Value;

use crate::table::Reading;


/// A space's SALT (`files`' `salt` row): the secret, how many it has had, the removals it was made after.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Salt {
    pub s: [u8; 32],
    pub n: i64,
    pub removals: usize,
}

/// A key row (`k/<id>` of `files`): what a re-key reads and changes.
#[derive(Debug, Clone, PartialEq)]
pub struct KeyRow {
    pub id: String,
    pub v: serde_json::Map<String, Value>,
}
impl KeyRow {
    pub fn n(&self) -> i64 {
        self.v.get("n").and_then(Value::as_i64).unwrap_or(-2)
    }
    pub fn at(&self) -> u64 {
        self.v.get("at").and_then(Value::as_u64).unwrap_or(0)
    }
    pub fn app(&self) -> &str {
        self.v.get("app").and_then(Value::as_str).unwrap_or("drive")
    }
    /// What the space's policy is asked about for it (`rules::rekey::subject`: its item's domain, else its app).
    pub fn subject(&self) -> String {
        craftworks_rules::rekey::subject(self.v.get("dom").and_then(Value::as_str), self.v.get("app").and_then(Value::as_str))
    }
    pub fn public(&self) -> bool {
        self.v.get("pub").and_then(Value::as_bool).unwrap_or(false)
    }
}

/// One row due, and what it is due to become (public, or sealed under the salt now).
#[derive(Debug, Clone, PartialEq)]
pub struct Due {
    pub row: KeyRow,
    pub public: bool,
    pub moved: u64,
    /// This member's turn for it (`rules::rekey::Due::turn`: 0 — its own share).
    pub turn: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Plan {
    pub due: Vec<Due>,
}

/// `files`' salt row (the first shape: the secret's hex alone).
pub fn salt(files: &BTreeMap<Vec<u8>, craftworks_feed::Row>) -> Option<Salt> {
    // (`rules::rekey::parse_salt`, the page's too.)
    let (s, n, removals) = craftworks_rules::rekey::parse_salt(std::str::from_utf8(&files.get(b"salt".as_slice())?.value).ok()?)?;
    Some(Salt { s, n, removals })
}

pub fn key_rows(files: &BTreeMap<Vec<u8>, craftworks_feed::Row>) -> Vec<KeyRow> {
    files
        .iter()
        // (`rules::rekey::parse_key_row`, the page's too.)
        .filter_map(|(k, r)| {
            let o = craftworks_rules::rekey::parse_key_row(std::str::from_utf8(k).ok()?, std::str::from_utf8(&r.value).ok()?)?;
            Some(KeyRow { id: o["id"].as_str()?.to_string(), v: o })
        })
        .collect()
}

/// The space's acts as read, each writer's own (`gov::Row`): of its sealed `acts` or its public `pub-acts`.
pub fn acts(r: &Reading, name: &str) -> Vec<craftworks_gov::Row> {
    r.rows_each(name)
        .into_iter()
        .map(|(k, row)| craftworks_gov::Row {
            id: String::from_utf8_lossy(&k).into_owned(),
            value: String::from_utf8_lossy(&row.value).into_owned(),
            writer: Some(crate::table::hex(&row.id.0)),
        })
        .collect()
}
/// The space's acts REPLAYED (`gov`): its sealed `acts`, then its public `pub-acts` (the same act in both counts once),
/// each act's writer → DID from the roster (`writers`: writer key → DID).
pub fn governance(r: &Reading, writers: &[([u8; 32], String)], owner: &str, now_ms: u64) -> craftworks_gov::Gov {
    let gov_rows: Vec<craftworks_gov::Row> = acts(r, "acts").into_iter().chain(acts(r, "pub-acts")).collect();
    let map: BTreeMap<String, String> = writers.iter().map(|(w, d)| (crate::table::hex(w), d.clone())).collect();
    craftworks_gov::Gov::replay(&gov_rows, &map, Some(owner), now_ms as f64)
}


/// THE PLAN for a space now: whether a new salt is due, and the rows due with this member's turn for each.
/// `members`: the group's DIDs now (who a removal must have taken out); `me`: this member's DID.
pub fn plan(r: &Reading, g: &craftworks_gov::Gov, members: &[String], me: &str, now_ms: u64) -> Plan {
    // THE ONE PLAN (`rules::rekey::plan`, the page's too): here only what it reads — the salt, the removals, the rows.
    let files = r.rows("files");
    let out: Vec<String> = g.out_acts().iter().filter_map(|a| a["did"].as_str().or_else(|| a["by"].as_str()).map(str::to_string)).collect();
    let rows = key_rows(&files);
    let progress = |id: &str| files.get(format!("p/{id}").as_bytes()).and_then(|p| serde_json::from_slice::<Value>(&p.value).ok()).and_then(|v| v["at"].as_u64()).unwrap_or(0);
    let input: Vec<craftworks_rules::rekey::Row> = rows.iter().map(|k| craftworks_rules::rekey::Row { id: k.id.clone(), n: k.n(), public: k.public(), app: k.subject(), moved: k.at().max(progress(&k.id)) }).collect();
    let reads_anyone = |app: &str| g.effective(app, "read", f64::INFINITY) == "anyone";
    let (gone, bans): (Vec<String>, Vec<String>) = (g.gone.iter().cloned().collect(), g.bans.iter().cloned().collect());
    // (A NEW SALT is no longer the acts' count's — `canonical`, from the merged tree: the plan's rotation is never asked for
    // here, its `removals` past any count.)
    let p = craftworks_rules::rekey::plan(salt(&files).map(|s| (s.n, usize::MAX)), &out, members, &gone, &bans, &input, &reads_anyone, me, now_ms);
    let mut due: Vec<Due> = p.due.into_iter().filter_map(|d| Some(Due { row: rows.iter().find(|k| k.id == d.id)?.clone(), public: d.public, moved: d.moved, turn: d.turn })).collect();
    due.extend(stale(&files, &rows, &due));
    Plan { due }
}

/// ROWS KEYED UNDER A LOSING SALT (12-20, `canonical`): a row whose number is the current salt's but whose key is not
/// the one the current salt gives its content (`files::content_key(h, s)`): written under a salt for that number that
/// lost to the merged graph's (two nodes salted one removal from what each had read). Due again — sealed under the
/// salt now, as a row under an older one is. (A row numbered past the salt read here is left: its salt not merged here
/// yet — re-keyed down, it would only move up again. A row with no content hash is a page's to hash first.)
pub fn stale(files: &BTreeMap<Vec<u8>, craftworks_feed::Row>, rows: &[KeyRow], already: &[Due]) -> Vec<Due> {
    let Some(st) = salt(files) else { return Vec::new() };
    let progress = |id: &str| files.get(format!("p/{id}").as_bytes()).and_then(|p| serde_json::from_slice::<Value>(&p.value).ok()).and_then(|v| v["at"].as_u64()).unwrap_or(0);
    #[cfg(test)]
    if LOSING_SALT_KEPT.with(|f| f.get()) {
        return Vec::new();
    }
    rows.iter()
        .filter(|k| !already.iter().any(|d| d.row.id == k.id))
        .filter(|k| {
            let Some(h) = k.v.get("h").and_then(Value::as_str).and_then(craftworks_identity::unhex32) else { return false };
            let under = k.v.get("key").and_then(Value::as_str).and_then(craftworks_identity::unhex32);
            k.n() == st.n && under != Some(craftworks_files::content_key(&h, Some(&st.s)))
        })
        .map(|k| Due { row: k.clone(), public: false, moved: k.at().max(progress(&k.id)), turn: 0 })
        .collect()
}
#[cfg(test)]
thread_local! {
    /// THE NEGATIVE CONTROL (fc59ff0's plan): a row is due only under an OLDER salt's number — one keyed under a losing
    /// salt of the current number is left there.
    pub(crate) static LOSING_SALT_KEPT: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// THE SALTS THE MERGED GRAPH GIVES (12-20, FOUNDATION "ONE SALT PER REMOVAL, FROM THE MERGED GRAPH"): defined by
/// induction — the first salt (`salt/0`), then for the k-th removal after the ones it was made after (`c0`, its row's
/// `removals` less its `n`) `next_salt(salt k-1, k-1, the secret of the generation holding removals 1..k)`
/// (`Group::removal_chain`). Whoever computes it computes the same salts, so EVERY node that holds those generations
/// writes them at once — no one writer — and a node that wrote from a partial view (two nodes removing one member at
/// once, each its own key change first; nodes that saw different removals first) writes the merged graph's over its own
/// once it reads the merge. `chain`: the removals counted and the generations of the salts (`removal_chain`);
/// `secret_of`: a generation's secret held here.
#[derive(Debug, Clone, PartialEq)]
pub enum Canon {
    /// The table holds the merged graph's salts (or none is due) — the current salt.
    Settled(Option<Salt>),
    /// These rows differ from the merged graph's: written, the salt they make.
    Write(Vec<(Vec<u8>, Option<Vec<u8>>)>, Salt),
    /// Not computable here yet: why.
    Wait(String),
}
pub fn canonical(files: &BTreeMap<Vec<u8>, craftworks_feed::Row>, chain: &(usize, Vec<u64>), secret_of: &dyn Fn(u64) -> Option<[u8; 32]>) -> Canon {
    let Some(st) = salt(files) else { return Canon::Settled(None) };
    let (removals, gens) = chain;
    let c0 = st.removals.saturating_sub(st.n.max(0) as usize);
    let k = removals.saturating_sub(c0);
    let hex = craftworks_identity::hex;
    let row = |key: &str| files.get(key.as_bytes()).and_then(|r| std::str::from_utf8(&r.value).ok().map(str::to_string));
    let base = row("salt/0").and_then(|v| craftworks_identity::unhex32(&v)).or((st.n == 0).then_some(st.s));
    // (Trusted where it cannot be computed here — a newcomer not holding a removal's generation — when it is numbered
    // for every removal; else waited on.)
    let trust = |why: String| if st.n == k as i64 { Canon::Settled(Some(st.clone())) } else { Canon::Wait(why) };
    // (Never back: a salt numbered past what this tree counts was made from removals this node has not merged yet.)
    if (k as i64) <= st.n && (k == 0 || *removals < st.removals) {
        return Canon::Settled(Some(st));
    }
    let Some(s0) = base else { return trust("no first salt (`salt/0`) to make the chain from".to_string()) };
    if gens.len() < c0 + k {
        return Canon::Wait(format!("removal {} of {removals}: no key change holds it yet", gens.len() + 1));
    }
    let mut s = s0;
    let mut salts = vec![s0];
    for (i, g) in gens[c0..c0 + k].iter().enumerate() {
        let Some(secret) = secret_of(*g) else { return trust(format!("generation {g} (removal {}) not held here", c0 + i + 1)) };
        s = craftworks_rules::rekey::next_salt(&s, i as i64, &secret);
        salts.push(s);
    }
    let now = Salt { s, n: k as i64, removals: c0 + k };
    let mut rows: Vec<(Vec<u8>, Option<Vec<u8>>)> = Vec::new();
    for (i, x) in salts.iter().enumerate() {
        let key = format!("salt/{i}");
        if row(&key).and_then(|v| craftworks_identity::unhex32(&v)) != Some(*x) {
            rows.push((key.into_bytes(), Some(hex(x).into_bytes())));
        }
    }
    if st != now {
        rows.push((b"salt".to_vec(), Some(serde_json::json!({ "s": hex(&now.s), "n": now.n, "removals": now.removals }).to_string().into_bytes())));
    }
    if rows.is_empty() {
        Canon::Settled(Some(now))
    } else {
        Canon::Write(rows, now)
    }
}

