//! SUPPORT's KEY and what it opens: shared by both tools here (`health-watch`: the pages' own reports; `reports`: what
//! people report).
use anyhow::{bail, Context, Result};
use sha2::Digest;

/// The bag a page's `index.point(ref)` writes: `inbox_address(sha256("craftworks pointers " + ref))`.
pub fn pointer_address(r: &str) -> [u8; 32] {
    let h: [u8; 32] = sha2::Sha256::digest(format!("craftworks pointers {r}").as_bytes()).into();
    craftworks_identity::inbox_address(&h)
}

/// The support key file: the one given, else HEALTH_KEY, else ~/.config/craftworks/health.key.
pub fn key_path(given: Option<&str>) -> std::path::PathBuf {
    given
        .map(std::path::PathBuf::from)
        .or_else(|| std::env::var_os("HEALTH_KEY").map(std::path::PathBuf::from))
        .unwrap_or_else(|| std::path::PathBuf::from(std::env::var("HOME").unwrap_or_default()).join(".config/craftworks/health.key"))
}
pub fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}
/// The support key's secret seed, from its file (64 hex).
pub fn read_key(path: &std::path::Path) -> Result<[u8; 32]> {
    let t = std::fs::read_to_string(path).with_context(|| format!("the support key {} (HEALTH_KEY; `health-watch keygen` makes one)", path.display()))?;
    let t = t.trim();
    if t.len() != 64 || !t.is_ascii() {
        bail!("the support key {}: not 64 hex", path.display());
    }
    let mut k = [0u8; 32];
    for (i, b) in k.iter_mut().enumerate() {
        *b = u8::from_str_radix(&t[2 * i..2 * i + 2], 16).with_context(|| format!("the support key {}: not hex", path.display()))?;
    }
    Ok(k)
}
/// The keys that open the PAGES' OWN reports: the one made for them alone (AUTO_KEY, else ~/.config/craftworks/auto.key;
/// `support-config`'s `health`), and the support key, which they were sealed to before it. Whichever are here; none: said.
#[allow(dead_code)]
pub fn health_seeds() -> Result<Vec<[u8; 32]>> {
    let auto = std::env::var_os("AUTO_KEY")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| std::path::PathBuf::from(std::env::var("HOME").unwrap_or_default()).join(".config/craftworks/auto.key"));
    let here: Vec<_> = [auto.clone(), key_path(None)].into_iter().filter(|p| p.exists()).collect();
    if here.is_empty() {
        bail!("no key opens the pages' reports here: neither {} nor {}", auto.display(), key_path(None).display());
    }
    here.iter().map(|p| read_key(p)).collect()
}
/// A CHAIN of bags read whole (`<name>`, `<name> #1`, …): its items' payloads. `None`: its first is not there, or no answer.
#[allow(dead_code)]
pub async fn chain(ws: &str, code: &[u8], name: &str) -> Result<Option<Vec<Vec<u8>>>> {
    let mut out: Option<Vec<Vec<u8>>> = None;
    for k in 0..64 {
        let address = pointer_address(&if k == 0 { name.to_string() } else { format!("{name} #{k}") });
        let (_, c, _) = wire::puts::contract(code, &address, &[]);
        let id: [u8; 32] = c.key().id().as_bytes()[..32].try_into().unwrap();
        let Some(state) = node_io::get(ws, id).await? else { break };
        let these: Vec<Vec<u8>> = craftworks_bag_contract::read(&address, &state).unwrap_or_default().iter().map(|i| craftworks_bag_contract::payload(i).to_vec()).collect();
        let full = craftworks_bag_contract::chained::full(these.iter().map(Vec::len));
        out.get_or_insert_with(Vec::new).extend(these);
        if !full {
            break;
        }
    }
    Ok(out)
}
/// The reports an item holds: one, or MANY sent together (`packages/health.js`: `{ k: "many", r, v, list }`), each given
/// whose it is and its version.
#[allow(dead_code)]
pub fn each(v: serde_json::Value) -> Vec<serde_json::Value> {
    let (true, Some(list)) = (v["k"] == "many", v["list"].as_array()) else { return vec![v] };
    list.iter()
        .filter(|x| x.is_object())
        .map(|x| {
            let mut x = x.clone();
            x["r"] = v["r"].clone();
            x["v"] = v["v"].clone();
            x
        })
        .collect()
}
/// The PUBLIC half of a support key (what pages seal reports to: `support-config`'s `support`).
pub fn public_of(seed: &[u8; 32]) -> [u8; 32] {
    x25519_dalek::PublicKey::from(&x25519_dalek::StaticSecret::from(*seed)).to_bytes()
}
pub fn random32() -> Result<[u8; 32]> {
    use std::io::Read;
    let mut b = [0u8; 32];
    std::fs::File::open("/dev/urandom")?.read_exact(&mut b)?;
    Ok(b)
}
/// One bag item OPENED with the support key: its report, or `None` (not sealed to this key, or not a report).
pub fn open_report(seed: &[u8; 32], payload: &[u8]) -> Option<serde_json::Value> {
    serde_json::from_slice(&craftworks_identity::open_with(seed, payload)?).ok()
}
/// What a PERSON reported (packages/report.js `letterOf`): `LOCK ‖ body` — the lock, sealed to this key, holds the secret
/// the body opens with, which the reporter holds too. One from before 12-26 is sealed to this key whole.
#[allow(dead_code)]
pub fn open_letter(seed: &[u8; 32], payload: &[u8]) -> Option<serde_json::Value> {
    const LOCK: usize = 32 + 24 + 32 + 16;
    open_report(seed, payload).or_else(|| {
        let (lock, body) = payload.split_at_checked(LOCK)?;
        open_report(&craftworks_identity::open_with(seed, lock)?.try_into().ok()?, body)
    })
}
