//! PUBLISH the Craftworks app on freenet, through a node's signer (the identity it already holds, or, for a rehearsal on a
//! private node, a key given by seed).
//!
//! What goes up:
//! - every PACKAGE as a PIECE SET: k data + 8 parity pieces (the SDK's `pieces::cut`), each its own immutable web
//!   container (served at `/v1/contract/web/<address>/piece`); any k rebuild it. The manifest names each piece by
//!   address and sha256, and the package by its own sha256. The loader races them: the first k to arrive win;
//! - the LOADER as its own SITE `loader` (loader.js, trace.js, and the SDK's racing parts): signed, versioned;
//! - the APP as its SITE `craftworks` (the wrapper's index.html + boot.js, and manifest.json: its layout — what fills
//!   the header and footer — its pages, and its packages).
//!
//! Sites go through page-io's one site publication (`publish_site`: read, sign the next version, PUT, read back).
//!
//! usage: publish-craftworks <ws_url> <craftworks_root>
//!   env PUBLISH_KEY_SEED=<text>  rehearsal only: provision the node's signer with a key from this seed
use anyhow::{bail, Context, Result};
use freenet_stdlib::prelude::*;
use futures::SinkExt;
use page::server::{Server, SignerFacts};
use page::{Ms, Page, Publication, PutPath};
use page_io::{Artefacts, PageIo};
use probe::live::{next_frame, now_ms};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use tokio_tungstenite::tungstenite::Message;

mod cutting;
mod packages;
mod pages;
mod sending;
mod sites;

use cutting::*;
use pages::{LOGIN_ONLY, PAGES};
use sending::*;
use sites::*;

/// A delegate build as the page addresses it: `<key>:<code hash>`, both base58.
fn delegate_id(wasm: &[u8]) -> String {
    let (_, key) = wire::delegate_from_code(wasm);
    format!("{}:{}", key.encode(), key.code_hash().encode())
}

fn read(p: &Path) -> Result<Vec<u8>> {
    std::fs::read(p).with_context(|| format!("reading {}", p.display()))
}

/// NO BUILD DROPPED (BEFORE anything is sent): every build the live version knows — its own (`identity_build`) and every
/// one it asks (`identity_prior`) — is taken into this one's history, so the LIVE MANIFEST is the one owner of which
/// builds hold members, and a tree's copied history file only adds to it. (v403, 10-18: a release worktree started from
/// the committed history and left v401's build out; 10-20: v409's build, appended only in its own release worktree, was
/// missing from main's copy, and a candidate read every v409 member's PIN as wrong.)
fn take_live_builds(contracts: &Path, built: &Path) -> Result<()> {
    let Ok(dir) = std::env::var("PREVIOUS_SITE") else { return Ok(()) };
    let this_build = delegate_id(&read(&built.join("identity.wasm"))?);
    let file = contracts.join("identity-history");
    let mut history: Vec<String> = std::fs::read_to_string(&file).unwrap_or_default().lines().map(str::to_string).filter(|l| !l.is_empty() && *l != this_build).collect();
    let live: serde_json::Value = serde_json::from_slice(&read(&Path::new(&dir).join("manifest.json"))?).context("PREVIOUS_SITE: manifest.json")?;
    // Oldest first: `identity_prior` is newest first, and the live build is the newest of all.
    let mut known: Vec<String> = live["identity_prior"].as_array().into_iter().flatten().filter_map(|v| v.as_str().map(String::from)).collect();
    known.reverse();
    known.extend(live["identity_build"].as_str().map(String::from));
    let mut taken = 0;
    for b in known {
        if b != this_build && !history.contains(&b) {
            history.push(b);
            taken += 1;
        }
    }
    std::fs::write(&file, history.join("\n") + "\n").context("writing contracts/identity-history")?;
    println!("identity: every build the live version knows is in this one's history ({taken} taken from the live manifest)");
    Ok(())
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<()> {
    let a: Vec<String> = std::env::args().skip(1).collect();
    if let [flag, wasm] = a.as_slice() {
        if flag == "--delegate-key" {
            println!("{}", delegate_id(&read(Path::new(wasm))?));
            return Ok(());
        }
    }
    // FOLLOW: a node that holds a site answers a plain GET from its copy; a GET that SUBSCRIBES has it ask the site's
    // peers and keep following it. Only GETs are sent — nothing is written — so this is the one mode allowed on the
    // owner's node, when the owner asks for it (a stale copy of their site).
    // RELAY: a site's current version, as `from` has it (its contract and signed state), PUT into `to` — for a node
    // holding an old copy that following did not bring up to date. The site contract checks the state's signature, so
    // only the real publication is taken.
    if a.first().map(String::as_str) == Some("relay") {
        let [_, from, to, sites @ ..] = a.as_slice() else { bail!("usage: publish-craftworks relay <from_ws> <to_ws> <site id>…") };
        return relay(from, to, sites).await;
    }
    if a.first().map(String::as_str) == Some("follow") {
        let [_, ws, sites @ ..] = a.as_slice() else { bail!("usage: publish-craftworks follow <ws_url> <site id>…") };
        return follow(ws, sites).await;
    }
    let [ws, root] = a.as_slice() else { bail!("usage: publish-craftworks <ws_url> <craftworks_root>") };
    probe::node::allowed_port(ws)?;
    let app = PathBuf::from(root);
    // (Before anything is sent: every build the live version knows joins this one's history.)
    take_live_builds(&app.join("contracts"), &app.join("packages/build"))?;
    let contracts = app.join("contracts");
    // The contract code and the frozen signer, exactly the bytes contracts/SHA256SUMS names: a different signer is a
    // different identity, a different contract a different address.
    // FROZEN (contracts/FROZEN): a contract whose code hash keys what it holds (the signer's identity) is published only as its pinned bytes.
    for line in std::fs::read_to_string(contracts.join("FROZEN"))?.lines().filter(|l| !l.starts_with('#') && !l.trim().is_empty()) {
        let (want, file) = line.split_once("  ").context("FROZEN: a line that is not '<sha256>  <file>'")?;
        let got = sha256_hex(&read(&contracts.join(file))?);
        if got != want {
            bail!("contracts/{file} is FROZEN at {want} but hashes to {got}: every address it keys would move (a version bump needs the owner's say)");
        }
    }
    for line in std::fs::read_to_string(contracts.join("SHA256SUMS"))?.lines() {
        let (want, file) = line.split_once("  ").context("SHA256SUMS: a line that is not '<sha256>  <file>'")?;
        let got = sha256_hex(&read(&contracts.join(file))?);
        if got != want {
            bail!("contracts/{file} hashes to {got}, SHA256SUMS says {want}");
        }
    }
    let signer_wasm = read(&contracts.join("signer.wasm"))?;
    let (webapp_code, site_code) = (read(&contracts.join("webapp.wasm"))?, read(&contracts.join("site.wasm"))?);
    let (block_code, register_code) = (read(&contracts.join("block.wasm"))?, read(&contracts.join("register.wasm"))?);

    // 1. The identity: the node's signer's, or (rehearsal) a key from a seed. SIGNER_ONLY=1 stops once the signer has
    // answered (how long it took said): the signer checked without publishing anything.
    let t0 = Instant::now();
    let as_held = || {
        let (container, signer) = wire::delegate_from_code(&signer_wasm);
        let mut io = PageIo::new(
            Server::new(Page::unstarted(engine::Params::default(), PutPath::Page, Ms(0)), SignerFacts::default()),
            Artefacts { block_code: block_code.clone(), register_code: register_code.clone(), register_params: Vec::new(), signer },
        );
        io.begin(container);
        io
    };
    let first = match std::env::var("PUBLISH_KEY_SEED") {
        Ok(seed) => {
            let sk = ed25519_dalek::SigningKey::from_bytes(blake3::hash(seed.as_bytes()).as_bytes());
            probe::page::for_key(&sk, &signer_wasm, block_code.clone(), register_code.clone())
        }
        Err(_) => as_held(),
    };
    let d = Driver::signer(&ws, first, t0).await?;
    println!("signer: answered in {} ms", t0.elapsed().as_millis());
    if std::env::var("SIGNER_ONLY").as_deref() == Ok("1") {
        return Ok(());
    }
    let loader_site = d.io.site_link(&site_code, "loader").context("no loader site for this identity")?;
    // SITE_NAME: publish the same app at another address too (a second front end over the same account data); the
    // default is the app's own site.
    let site_name = std::env::var("SITE_NAME").unwrap_or_else(|_| "craftworks".into());
    let app_site = d.io.site_link(&site_code, &site_name).context("no site of that name for this identity")?;
    println!("identity: the signer's; loader site {loader_site}, craftworks site {app_site}");
    drop(d);

    // 2. Packages, immutable.
    let built = app.join("packages/build");
    let packages = packages::list(&app, &built);
    // THE BUILD ARCHIVE (IDENTITY_ARCHIVE, a directory of `<code hash>.wasm`, outside the tree: 3.3 MB a build): every
    // build of the history whose code is there is published as its own package (`identity-wasm@<code hash>`), and
    // `identity-archive` lists them — so a page can UNREGISTER an earlier build nobody on its node uses and register it
    // again when an account it holds logs in (10-30, fz: 41 registered builds, each woken every minute, spent the
    // node's one wake-up budget and starved the current build). This build is put into the archive first. A package
    // is its bytes' hash: one already up is not sent again.
    let mut packages: Vec<(String, &str, PathBuf)> = packages.into_iter().map(|(n, k, p)| (n.to_string(), k, p)).collect();
    // (Unset: the one archive this machine keeps, ~/dev/craftworks-assets/identity-archive, when it is there.)
    let archive_dir = std::env::var("IDENTITY_ARCHIVE").ok().map(PathBuf::from).or_else(|| {
        let d = PathBuf::from(std::env::var("HOME").ok()?).join("dev/craftworks-assets/identity-archive");
        d.is_dir().then_some(d)
    });
    if let Some(dir) = archive_dir {
        std::fs::create_dir_all(&dir).context("IDENTITY_ARCHIVE")?;
        let this = read(&built.join("identity.wasm"))?;
        let this_id = delegate_id(&this);
        let file_of = |id: &str| dir.join(format!("{}.wasm", id.split(':').nth(1).unwrap_or(id)));
        if !file_of(&this_id).exists() {
            std::fs::write(file_of(&this_id), &this).context("archiving this identity build")?;
        }
        let history: Vec<String> = std::fs::read_to_string(contracts.join("identity-history")).unwrap_or_default().lines().filter(|l| !l.is_empty()).map(String::from).collect();
        let mut archived = Vec::new();
        for id in &history {
            let f = file_of(id);
            // Only code that IS that build (its name recomputed from its bytes).
            if f.exists() && delegate_id(&read(&f)?) == *id {
                packages.push((format!("identity-wasm@{}", id.split(':').nth(1).unwrap_or(id)), "bytes", f));
                archived.push(serde_json::Value::from(id.as_str()));
            }
        }
        let list = built.join("identity-archive.json");
        std::fs::write(&list, serde_json::to_vec(&archived)?).context("writing identity-archive.json")?;
        println!("identity archive: {} of {} builds in the history archived", archived.len(), history.len());
        packages.push(("identity-archive".to_string(), "bytes", list));
    } else {
        println!("identity archive: none (IDENTITY_ARCHIVE unset, ~/dev/craftworks-assets/identity-archive absent) — no earlier build can be unregistered by this release's pages");
    }
    // WHICH BUILD THIS RELEASE RUNS, as a package of its own (`<key>:<code hash>`): all the page's core needs to talk to
    // it. The 3.2 MB of code are fetched only for a node that lacks the build (packages/identity.js, `start`).
    let named = built.join("identity-build");
    std::fs::write(&named, delegate_id(&read(&built.join("identity.wasm"))?)).context("writing identity-build")?;
    packages.push(("identity-build".to_string(), "bytes", named));
    // THE COPIES DELEGATE's builds (`contracts/copies-history`, one a line, appended here when this one is new): this
    // release's first, then the earlier ones, which its page tells to let go (packages/copies.js).
    let file = contracts.join("copies-history");
    let this = delegate_id(&read(&built.join("copies.wasm"))?);
    let mut history: Vec<String> = std::fs::read_to_string(&file).unwrap_or_default().lines().filter(|l| !l.is_empty()).map(String::from).collect();
    if !history.contains(&this) {
        history.push(this.clone());
        std::fs::write(&file, history.join("\n") + "\n").context("writing contracts/copies-history")?;
    }
    let named = built.join("copies-build");
    std::fs::write(&named, [vec![this.clone()], history.into_iter().filter(|b| *b != this).collect()].concat().join("\n")).context("writing copies-build")?;
    packages.push(("copies-build".to_string(), "bytes", named));
    let ours: Vec<PathBuf> = packages.iter().map(|(_, _, p)| p.clone()).filter(|p| p.extension().is_some_and(|e| e == "js") && !p.starts_with(app.join("vendor"))).collect();
    let stripped = without_comments(&app, &ours)?;
    let code_of = |p: &Path| read(stripped.get(p).map(PathBuf::as_path).unwrap_or(p));
    let mut entries = Vec::new();
    // WHAT IS ALREADY UP: the piece addresses the live manifest names (PUBLISHED_MANIFEST, the app site's own
    // manifest.json as the node serves it). A package whose pieces are all there is not sent again.
    let published: std::collections::HashSet<String> = match std::env::var("PUBLISHED_MANIFEST") {
        // BY ITS PIECES' ADDRESSES (the entries `p/<sha16>.json` beside the manifest, as `previous-site.sh` keeps them):
        // a package is up only when every piece it is cut into is one the live site names — the same bytes under
        // another file name, or placed elsewhere, are other pieces (10-31, k91: an archived build matched by its hash
        // alone was skipped as up while none of its pieces were, and a page waited on 0 of 35).
        Ok(f) => {
            let dir = Path::new(&f).parent().map(|d| d.join("p")).unwrap_or_default();
            let mut up = std::collections::HashSet::new();
            for e in std::fs::read_dir(&dir).into_iter().flatten().flatten() {
                if let Some(v) = std::fs::read(e.path()).ok().and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok()) {
                    for p in v["pieces"].as_array().into_iter().flatten() {
                        if let Some(a) = p["address"].as_str() {
                            up.insert(a.to_string());
                        }
                    }
                }
            }
            up
        }
        Err(_) => Default::default(),
    };
    // Per package: its name, kind, cut, and whether it is up already (its pieces not sent).
    let mut cuts: Vec<(String, String, Cut, bool)> = Vec::new();
    // Each package's ENTRY (its pieces), as its own file of the site named by its hash: a page reads only the ones it
    // needs. The manifest names each by kind and hash alone. Written once every piece is PLACED (its final address).
    let mut entry_files: Vec<(String, Vec<u8>)> = Vec::new();
    let mut sources: Vec<(String, String)> = Vec::new();
    for (name, kind, path) in &packages {
        let bytes = code_of(path)?;
        // (An ARCHIVED build is bundled as `identity.wasm`, the name it was published under as `identity-wasm`: a
        // package's pieces are its bundle's, NAME included, and one "already published" is matched by its bytes' hash —
        // 10-31, k91: the archive's copy of the build before, its own file name, was skipped as up while none of its
        // pieces were, and a page waited on 0 of 35.)
        // (Both packed, this build's `identity-wasm` and its copy in the archive: one hash, one entry, one set of pieces.)
        let archived = name.starts_with("identity-wasm@");
        let packed = archived || name == "identity-wasm";
        let file = if archived { "identity.wasm" } else { path.file_name().and_then(|n| n.to_str()).context("a package file name")? };
        let cut = cut_package(&webapp_code, file, &bytes, packed)?;
        let up = !cut.pieces.is_empty() && cut.pieces.iter().all(|p| published.contains(&p.address));
        println!("package {name}: {} B as {} pieces{}", bytes.len(), cut.pieces.len(), if up { " (already published)" } else { "" });
        entries.push(format!(r#"    "{name}": {{ "kind": "{kind}", "sha256": "{}" }}"#, cut.sha));
        if *kind != "bytes" {
            sources.push((name.to_string(), String::from_utf8_lossy(&bytes).into_owned()));
        }
        cuts.push((name.to_string(), kind.to_string(), cut, up));
    }
    // THE PACKS (12-25): the code every page runs, a second time as TWO piece sets, gzipped — a page asks for ~21 pieces
    // at once instead of ~880 in a chain of ~20 waits. `pack-code`: every package of our own JavaScript (each app's too:
    // 5 pieces for all of them) and the small set-ups; new with nearly every release. `pack-wasm`: the compiled code a
    // logged-in page needs before it shows anything; the same pieces release after release while none of it changes. (Not
    // the login build's, a third of a first load: a node that holds the build needs no page to bring its code.)
    // Each package stays published by itself: what a page falls back to, and what `packages` names by hash.
    let mut packs: Vec<(String, Vec<(String, usize)>)> = Vec::new();
    const PACK_WASM: [&str; 11] = ["core-wasm", "groups-wasm", "feed-wasm", "tail-wasm", "block-wasm", "sealed-wasm", "bag-wasm", "idlog-wasm", "register-wasm", "devices-wasm", "piece-wasm"];
    for pack in ["pack-code", "pack-wasm"] {
        let mut bytes = Vec::new();
        let mut holds = Vec::new();
        for (name, kind, path) in &packages {
            let mine = if pack == "pack-code" { *kind != "bytes" || name.ends_with("-config") || name == "identity-build" } else { PACK_WASM.contains(&name.as_str()) };
            if mine {
                let b = code_of(path)?;
                holds.push((name.clone(), b.len()));
                bytes.extend(b);
            }
        }
        if pack == "pack-wasm" && holds.len() != PACK_WASM.len() {
            bail!("pack-wasm holds {} of the {} packages it names", holds.len(), PACK_WASM.len());
        }
        let cut = cut_package(&webapp_code, pack, &bytes, true)?;
        let up = cut.pieces.iter().all(|p| published.contains(&p.address));
        println!("package {pack}: {} package(s), {} B as {} pieces{}", holds.len(), bytes.len(), cut.pieces.len(), if up { " (already published)" } else { "" });
        entries.push(format!(r#"    "{pack}": {{ "kind": "pack", "sha256": "{}" }}"#, cut.sha));
        cuts.push((pack.to_string(), "pack".to_string(), cut, up));
        packs.push((pack.to_string(), holds));
    }
    // "UP" CHECKED ON THE NODE: every piece of a package judged up is asked for (a GET), and a package with any piece
    // the node does not serve is sent after all — the live entries say where pieces SHOULD be, not that they are (10-31:
    // a publish wrote entries for an archived build's pieces it had skipped, and the next one took those entries as up).
    {
        let up_refs: Vec<&Piece> = cuts.iter().filter(|c| c.3).flat_map(|c| c.2.pieces.iter()).collect();
        let asked = up_refs.len();
        let absent = not_served(&ws, &up_refs).await?;
        drop(up_refs);
        let mut resent = 0;
        for c in cuts.iter_mut().filter(|c| c.3) {
            if c.2.pieces.iter().any(|p| absent.contains(&p.address)) {
                c.3 = false;
                resent += 1;
            }
        }
        println!("already up: {} package(s) checked on the node ({} pieces), {resent} not all served — sent", cuts.iter().filter(|c| c.3).count() + resent, asked);
    }
    let sending = |cuts: &Vec<(String, String, Cut, bool)>| -> Vec<(usize, usize)> {
        cuts.iter().enumerate().filter(|(_, c)| !c.3).flat_map(|(i, c)| (0..c.2.pieces.len()).map(move |j| (i, j))).collect()
    };
    let package_of = |cuts: &[(String, String, Cut, bool)], address: &str| -> String {
        cuts.iter().find(|c| c.2.pieces.iter().any(|p| p.address == address)).map_or_else(|| "?".into(), |c| c.0.clone())
    };
    let mut following = Following::default();
    let t = Instant::now();
    let all_ix = sending(&cuts);
    let mut missing = {
        let refs: Vec<&Piece> = all_ix.iter().map(|&(i, j)| &cuts[i].2.pieces[j]).collect();
        let rebuildable = |missing: &std::collections::HashSet<String>| cuts.iter().filter(|c| !c.3).all(|c| c.2.pieces.iter().filter(|p| !missing.contains(&p.address)).count() >= c.2.k);
        put_all(&ws, &mut following, &refs, |a| package_of(&cuts, a), rebuildable).await?
    };
    println!("pieces: {} of {} accepted in {} ms", all_ix.len() - missing.len(), all_ix.len(), t.elapsed().as_millis());
    // SERVED, not only accepted: every accepted piece asked for again (a GET) — a PUT's ack can come before the node
    // serves it, and a page loaded then is answered "not found". Those put again, until each is served (or said).
    for round in 1..=3 {
        let accepted: Vec<&Piece> = all_ix.iter().map(|&(i, j)| &cuts[i].2.pieces[j]).filter(|p| !missing.contains(&p.address)).collect();
        let unserved = not_served(&ws, &accepted).await?;
        if unserved.is_empty() {
            println!("pieces: all {} accepted ones served", accepted.len());
            break;
        }
        println!("pieces: {} accepted but not served yet (round {round}): put again", unserved.len());
        let again: Vec<&Piece> = accepted.into_iter().filter(|p| unserved.contains(&p.address)).collect();
        let still = put_all(&ws, &mut following, &again, |a| package_of(&cuts, a), |_| false).await?;
        if round == 3 {
            missing.extend(still);
            missing.extend(not_served(&ws, &again).await?);
        }
    }
    // FINDABLE FROM ANOTHER NODE (FIND_WS — not the publisher's own, which serves every piece from its own store):
    // a lookup is ROUTED to the peers nearest a piece's address, never to the publisher; peers there that are full
    // refuse it or never keep it, and then nobody finds it (v401, 10-18: 219 of its pieces could not be found from
    // the owner's node while B held every one). A piece not found there is PLACED ELSEWHERE — its salt moved, its
    // address with it — put again and asked again, up to FIND_ROUNDS times (10-18: v404's auth, identity and members
    // had all 9 pieces unfindable from the owner's node hours after a 4-round release: the page ran the version before).
    if let Ok(find_ws) = std::env::var("FIND_WS") {
        const FIND_ROUNDS: u32 = 8;
        for round in 1..=FIND_ROUNDS {
            let ix: Vec<(usize, usize)> = all_ix.iter().copied().filter(|&(i, j)| !missing.contains(&cuts[i].2.pieces[j].address)).collect();
            let lost = {
                let refs: Vec<&Piece> = ix.iter().map(|&(i, j)| &cuts[i].2.pieces[j]).collect();
                not_served_within(&find_ws, &refs, Duration::from_secs(120)).await?
            };
            println!("findable from another node (round {round}): {} of {}", ix.len() - lost.len(), ix.len());
            if lost.is_empty() || round == FIND_ROUNDS {
                if !lost.is_empty() {
                    println!("pieces: {} still not findable from another node after {FIND_ROUNDS} placements", lost.len());
                }
                break;
            }
            // Each not found: placed elsewhere (its next salt), and put.
            let mut moved = Vec::new();
            for &(i, j) in &ix {
                let p = &cuts[i].2.pieces[j];
                if lost.contains(&p.address) {
                    let next = placed(&webapp_code, &p.bytes, p.salt + 1)?;
                    cuts[i].2.pieces[j] = next;
                    moved.push((i, j));
                }
            }
            let refs: Vec<&Piece> = moved.iter().map(|&(i, j)| &cuts[i].2.pieces[j]).collect();
            let refused = put_all(&ws, &mut following, &refs, |a| package_of(&cuts, a), |_| false).await?;
            missing.extend(refused);
        }
    }
    // RACING needs any k of a package's k + m pieces: a package with fewer accepted cannot be rebuilt, so nothing that
    // names it is published. One with k or more is fine; the rest are said.
    for (name, _, c, up) in &cuts {
        if *up {
            continue;
        }
        let have = c.pieces.iter().filter(|p| !missing.contains(&p.address)).count();
        if have < c.k {
            bail!("package {name}: only {have} of its {} pieces accepted, fewer than the {} that rebuild it", c.pieces.len(), c.k);
        }
        if have < c.pieces.len() {
            println!("package {name}: {have} of {} pieces accepted (any {} rebuild it)", c.pieces.len(), c.k);
        }
    }
    // The ENTRIES, at the addresses placed. One file per CONTENT: two packages with the same bytes (two configs both
    // `{}`) share it — a path twice in the site's archive makes the node refuse the whole site.
    for (_, kind, c, _) in &cuts {
        let entry_path = format!("p/{}.json", &c.sha[..16]);
        if !entry_files.iter().any(|(p, _)| *p == entry_path) {
            entry_files.push((entry_path, format!(r#"{{ "kind": "{kind}", {} }}"#, entry_fields(c)).into_bytes()));
        }
    }
    // EARLIER IDENTITY BUILDS: each build is a new delegate, and the members on a node stay in the build that made
    // them. The page asks these (newest first) to hand a member over on a PIN its own build does not know. The list
    // is contracts/identity-history, one build per line, appended here when this build is new.
    let history_file = contracts.join("identity-history");
    let this_build = delegate_id(&read(&built.join("identity.wasm"))?);
    let mut history: Vec<String> = std::fs::read_to_string(&history_file).unwrap_or_default().lines().map(str::to_string).filter(|l| !l.is_empty()).collect();
    if history.last() != Some(&this_build) {
        history.push(this_build.clone());
        std::fs::write(&history_file, history.join("\n") + "\n").context("writing contracts/identity-history")?;
    }
    // EVERY earlier build, not the newest few: builds published only to test nodes push a user's real build out of any
    // window (10-05: eight test builds hid the sites' build, and every PIN read as wrong). A build a node never ran answers
    // "missing" at once; the list restarts at a fresh start.
    let prior: Vec<String> = history.iter().rev().filter(|l| **l != this_build).map(|l| format!("\"{l}\"")).collect();
    println!("identity: {} earlier build(s) asked on a PIN it does not know, oldest {}", prior.len(), history.first().map(|l| &l[..12.min(l.len())]).unwrap_or("none"));
    // Each page's NEEDS: every package its code could ask for — its own, the layout's and the theme, and, through
    // them, every package name any of them mentions (a name in a string: over-counting costs a few small reads; missing
    // one would only cost a read later). The loader asks for them all at once when the page opens.
    let names: Vec<&str> = packages.iter().map(|(n, _, _)| n.as_str()).collect();
    let mentions = |src: &str| -> Vec<&str> { names.iter().copied().filter(|n| src.contains(&format!("\"{n}\""))).collect() };
    let mut needs = Vec::new();
    for &(route, page) in PAGES {
        let mut have: Vec<&str> = vec!["theme", "header", "places-side", "footer", page];
        let mut i = 0;
        while i < have.len() {
            if let Some((_, src)) = sources.iter().find(|(n, _)| n == have[i]) {
                for m in mentions(src) {
                    if !have.contains(&m) {
                        have.push(m);
                    }
                }
            }
            i += 1;
        }
        needs.push(format!("\"{route}\": [{}]", have.iter().map(|n| format!("\"{n}\"")).collect::<Vec<_>>().join(", ")));
    }
    let mut manifest = format!(
        "{{ \"pages\": {{ {} }},\n  \"identity_prior\": [{}],\n  \"identity_build\": \"{}\",\n  \"needs\": {{ {} }},\n  \"packages\": {{\n{}\n  }} }}",
        // (Chat keeps its own rail of spaces — Discord's — in its body: no side panel there.)
        PAGES
            .iter()
            .map(|(r, p)| {
                let mut extra = String::new();
                if LOGIN_ONLY.contains(r) {
                    extra.push_str(", \"access\": \"login\"");
                }
                if extra.is_empty() { format!("\"{r}\": [\"{p}\"]") } else { format!("\"{r}\": {{ \"body\": [\"{p}\"]{extra} }}") }
            })
            .collect::<Vec<_>>()
            .join(", "),
        prior.join(", "),
        this_build,
        needs.join(", "),
        entries.join(",\n")
    );
    // THE RUNTIME these packages are built against (`runtime.js`, in the app's own site, step 3 — its sha256): the loader runs no
    // other, a different one being "not yet" (11-03, v454: a page ran this release's packages on the runtime before it).
    {
        let made: serde_json::Map<String, serde_json::Value> = serde_json::from_str(&manifest).context("the manifest is not JSON")?;
        let mut m: serde_json::Value = serde_json::from_str(include_str!("apps.json")).context("apps.json is not JSON")?;
        for (k, v) in made {
            m[k] = v;
        }
        // (Each pack's entry in the manifest itself: read with it, not one more wait.)
        for (pack, holds) in &packs {
            let c = &cuts.iter().find(|c| c.0 == *pack).context("a pack's cut")?.2;
            let mut e: serde_json::Value = serde_json::from_str(&format!("{{ {} }}", entry_fields(c))).context("a pack's entry")?;
            e["holds"] = serde_json::to_value(holds)?;
            m["packs"][pack] = e;
        }
        m["runtime"] = serde_json::Value::String(sha256_hex(&read(&app.join("packages/runtime.js"))?));
        manifest = serde_json::to_string(&m)?;
    }

    // (No VERSION BEFORE is carried: a page runs the version served — d4e9bea removed the loader's fallback to it, and
    // its manifest and entries were carried for no reader since, 11-01. `PREVIOUS_SITE` gives the identity builds the
    // live version knows, above.)

    // 3. The loader's site, then the app's (whose wrapper names the loader's site).
    let sdk = app.join("loader/sdk");
    // The runtimes an app's site before 12-25 asks the loader's site for, by hash (packages/loader.js, "THE RUNTIME"):
    // the releases before this, and this one's. An app's site since then has its own: nothing is added there any more.
    let runtime = read(&app.join("packages/runtime.js"))?;
    let runtime_path = format!("runtime/{}.js", sha256_hex(&runtime));
    let mut runtimes = vec![(runtime_path.clone(), runtime.clone())];
    for f in std::fs::read_dir(app.join("loader/runtime"))? {
        let bytes = read(&f?.path())?;
        runtimes.push((format!("runtime/{}.js", sha256_hex(&bytes)), bytes));
    }
    runtimes.sort();
    runtimes.dedup();
    let (loader_js, trace_js) = (read(&app.join("packages/loader.js"))?, read(&app.join("packages/trace.js"))?);
    let racing: Vec<(&str, Vec<u8>)> = ["served.js", "rto.js", "instrument-vocab.js", "pieces.js", "decoder.wasm"].into_iter().map(|f| Ok((f, read(&sdk.join(f))?))).collect::<Result<_>>()?;
    let mut loader_files: Vec<(&str, &[u8])> = vec![
        ("loader.js", &loader_js),
        // THE RUNTIME's helpers: the page's loader installs them, and an app's frame the same file (FOUNDATION §3).
        ("runtime.js", &runtime),
        ("trace.js", &trace_js),
    ];
    // The racing parts, the SDK's own (tools/sdk-racing-parts.sh).
    loader_files.extend(racing.iter().map(|(p, b)| (*p, b.as_slice())));
    loader_files.extend(runtimes.iter().map(|(p, b)| (p.as_str(), b.as_slice())));
    let loader_web = wire::webapp::app_web(&loader_files).map_err(|e| anyhow::anyhow!(e))?;
    Driver::signer(&ws, as_held(), t0).await?.publish("loader", &site_code, loader_web.clone()).await?;
    // THE APP IS SWITCHED ONLY ONCE THE LOADER's SITE IS THERE: on the node published through, and on every node named in
    // CHECK_NODES (their WebSocket addresses, comma-separated; only read). (12-25, v470: the loader's site never reached
    // the owner's node, the app's did, and nothing opened there.)
    let named = std::env::var("CHECK_NODES").unwrap_or_default();
    for node in std::iter::once(ws.as_str()).chain(named.split(',').map(str::trim).filter(|n| !n.is_empty())) {
        holds(node, &loader_site, &loader_web).await.context("the app's site was NOT switched")?;
    }
    let boot = String::from_utf8(read(&app.join("wrapper/boot.js"))?)?;
    if !boot.contains("__LOADER_SITE__") {
        bail!("wrapper/boot.js has no __LOADER_SITE__ to fill in");
    }
    let boot = boot.replace("__LOADER_SITE__", &loader_site);
    let index_html = read(&app.join("wrapper/index.html"))?;
    let mut files: Vec<(&str, &[u8])> = vec![("index.html", &index_html), ("boot.js", boot.as_bytes()), ("manifest.json", manifest.as_bytes())];
    // THE RUNTIME the manifest names, in the same site as the manifest (wrapper/boot.js `get`): the two arrive together.
    files.push((&runtime_path, &runtime));
    files.extend(entry_files.iter().map(|(p, b)| (p.as_str(), b.as_slice())));
    let app_web = wire::webapp::app_web(&files).map_err(|e| anyhow::anyhow!(e))?;
    println!("manifest: {} B ({} package entries in their own files)", manifest.len(), entry_files.len());
    // (Which version this is: the server's settle.sh compares what is served with it, should this program be stopped.)
    println!("manifest sha256 {}", sha256_hex(manifest.as_bytes()));
    Driver::signer(&ws, as_held(), t0).await?.publish(&site_name, &site_code, app_web).await?;
    println!("OPEN: /v1/contract/web/{app_site}/");
    println!("SITE {app_site}");
    hand_over(&following).await;
    Ok(())
}
