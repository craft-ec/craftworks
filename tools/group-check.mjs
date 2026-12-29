// GROUP CHECK (the build's): KEYS FOLLOW THE LIST ONE WAY (FOUNDATION "Members and keys", the design of 10-17). A space's
// keys are its BeeKEM tree (`members`), which follows its list — K8.6: there is NO MLS group and no MLS code at all
// (6c: banned below, page and crates). NOBODY ADDS ANYONE by asking: no key package,
// no welcome, no request for keys — the ask/answer layer that ran ~60 fixes (10-03 → 10-16) cannot come back. One turn
// (`rules::admission::turn`), one order of a position's entries (`rules::ordering`). Fails the build, naming each site.
//
//   node tools/group-check.mjs [repo dir]
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const root = process.argv[2] ?? new URL("..", import.meta.url).pathname;
const pkgs = join(root, "packages");
const bad = [];
const lineOf = (src, i) => src.slice(0, i).split("\n").length;
// [pattern, the one file it may be in, how many times there, what it is]
const ONE = [
  [/\bglue\.ordering_entries\(/g, "ordering.js", 1, "a position's entries in the one order: `ordering` (`rules::ordering::order`)"],
  // VERSIONED COPIES (FOUNDATION §2, G2c 3c/3d.6): ONE READ RULE on a page — a copy asked and taken only by the door
  // (`node.versioned`); ONE WRITE — a step's copy put only by the one step (`storage`'s `step`).
  [/\.versioned_wanted\(/g, "node.js", 1, "a versioned copy asked outside the one read rule (`node.versioned`)"],
  [/\.versioned_take\(/g, "node.js", 1, "a versioned copy taken outside the one read rule (`node.versioned`)"],
  [/\.tail_versioned_put\(/g, "storage-tail.js", 1, "a step's versioned copy put outside the one write (`storage` `step`)"],
  [/\.named_behind_feeds\(/g, "storage-merged.js", 1, "a feed judged behind outside the merge (`storage` `remerge`, `feed::named_behind`)"],
  // …and of SETS and BAGS (G2c 3c/3d.7): asked and taken only by the door (`node.versionedElement`), put only by the
  // door's one set write (`node.setCopies`).
  [/\.versioned_wanted_element\(/g, "node.js", 1, "a set's versioned copy asked outside the one read rule (`node.versionedElement`)"],
  [/\.versioned_take_element\(/g, "node.js", 1, "a set's versioned copy taken outside the one read rule (`node.versionedElement`)"],
  [/\.set_versioned_puts\(/g, "node.js", 1, "a set write's versioned copies put outside the one write (`node.setCopies`)"],
];
// The PAGE never adds, welcomes, asks for keys or takes anyone out of a space's group.
const BANNED = [
  [/\.enter\(sp\.idBytes,|\.apply_checked\(/g, "an MLS space entry: K8.6 — a space's keys are its BeeKEM tree (`members`), which follows its list"],
  [/2166136261/g, "a turn ranking of its own: `ordering.turn` (the core's `rules::admission::turn`)"],
  [/\.key_package\(|\bkeyPackages\(|SpaceMember\([^)]*,[^)]*,[^)]*\)/g, "a key package: nobody adds anyone — a listed device enters by itself"],
  [/\bjoin_space\(|\bwelcome_message\(|kind:\s*"welcome"/g, "a welcome: nobody adds anyone — a listed device enters by itself"],
  [/\.readd\(|\bm\.add\(|\bg\.add\(/g, "an add of another's key: nobody adds anyone — a listed device enters by itself"],
  [/kind:\s*"key"|memberBag\(|askAgainIn\(|myKey\(/g, "a request for keys (\"my key\"): retired — the device enters by itself"],
  [/admission_decide\(|guard_post_key\(|guard_join_key_of_listed\(/g, "the retired ask/answer rules: the list decides, the device enters"],
  [/`c\/\$\{/g, "an ordered log's row built by hand: `rules::ordering` (`ordering_position_prefix`) — 10-15, a bare `c/<n>` no reader took"],
  [/\.remove\(\s*nodes\.map/g, "a member taken out of a space's group by a page: the node's follower does it (the acts decide)"],
];
// EVERY PAGE DECISION ON A SPACE's TREE THAT G2c 3b DELETED (members.js at e5c00fe; each one's node twin with an offline
// test that the node alone reaches its result — delegate/src/follow_tests.rs `g2c3b_*`, sim_tests):
const SPACE_DECISIONS = [
  [/\breconcileAll\b|"members reconcile"/g, "every space reconciled by the page on a 10-minute clock (`reconcileAll`)"],
  [/\bwaitsFollowed\b|\bmergeAgain\b|\bwatchCard\b/g, "a page following a space's inputs to merge or reconcile again (`waitsFollowed`/`watchCard`)"],
  [/\bmissingNamed\b/g, "a page reading every writer's key operations for a wait (`missingNamed`)"],
  [/\bcrossBridge\b|\bbridge\(\)/g, "the bridge written or crossed by a page (`bridge`/`crossBridge`: the node's `cross_bridge`)"],
  [/\bhasTree\b/g, "a space judged to have no tree from a page's own read (`hasTree`: the node's `not-migrated`)"],
  [/\bnew (?:G\.)?BeeList\(/g, "a space's check assembled by a page (`new BeeList`: the node's `picture::space`)"],
  [/\bbeekem_bindings_owed\b|\bglue\.binding_key\(|\bbeekem_bound\(/g, "a member's binding judged or written by a page (`bind`: the node's)"],
  [/\b(?:g|tree)\.retire\(/g, "a replaced member taken out by a page (`retire`: the node's `decide::retire`)"],
  [/\.group\([^)]*\)\.(?:create|add|remove|rotate|absorbOps|diagnose)\(/g, "a space's key change made on demand by a page"],
  [/craftworks:history-gap[^\n]*entered:\s*true|\bentered:\s*true\b[^\n]*history-gap/g, "a page entering a space's tree by itself and asking its history (the node's `decide::enter` + `history_round::ask`)"],
  [/\bfiles\.rotate\(/g, "a space's new salt written by a page (its node's `rekey_round`: live k90-kick-closed, two salts for one removal)"],
];
// EVERY PAGE DECISION G2c 3c (a space's HISTORY: conversation.js at 87c26f2) AND 3d (the ACCOUNT's TREE: members.js
// `accountTreeOf`/`account()`, keys.js's reconciles, its `stray` gate, the words' escrows held by the page) DELETED — each
// one's node twin with an offline test that the node alone reaches its result (follow_tests `g2c3c_*`, account_tests
// `g2c3d_*`); a site restoring one fails the build. Every package, `members.js` included.
const NODE_DECISIONS = [
  [/\bkind:\s*"history(?:-ask)?"|\bhistory_answer\(|\bhistory_ask_key\(/g, "a space's history asked or answered by a page (G2c 3c: the node's `history_round` — `gaps`/`ask`, `answers` from the list read WHOLE)"],
  [/\bkeepHistory\b|\bREASKS\b|\baskAgainLater\b|craftworks:history-gap/g, "a page asking, re-asking or keeping a space's history (G2c 3c: `gaps`, `reasks`, `kept_history`)"],
  [/\bepochHold\b|\bframes_epoch_hold\b/g, "a generation held by a page (G2c 3c/3d: `EpochHold` is refused — the node's rounds hold, its history step keeps, the identity opens a words login's escrows)"],
  [/\baccountTreeOf\b|\bcleanChannel\b|\bopenMlsSealed\b|\bopenData\b|\baccountKept\b|"members: the account's tree"/g, "the account's tree kept by a page (G2c 3d: the node's account round — `account_round`, `clean_channel`)"],
  [/\bBeeGroup\b|\.merge_all\(|\bBeeList\b|\bbeekem_signed_leaf\b|\bbeekem_account_inputs\b|\bbeekem_held_ops\b/g, "a BeeKEM tree merged or a leaf written by a page (G2c 3b/3d: every group's tree is its node's)"],
  [/\bget unlisted\(\)|(?<!meta\??)\.unlisted\b|\bunlisted \(list of/g, "a space judged not this person's from a page's own read of its list (`unlisted`: G2c 3c/3d.3 — the node's `not-listed`, from its WHOLE picture; live upgrade gate 12-02, a DM forgotten on an acts table open on 0 feeds)"],
  [/\bsetMember\b|\.put\(\s*["'`]beekem["'`]/g, "this account's member written on its card by a page (G2c 3c/3d.4: its node's `account_round::own_member`, in the round that reads the card without it — live k92 on 8750b33, the page's write skipped behind a refused publish, B's card named no member in 5 of 6 runs)"],
];
// EVERY PAGE DECISION G2c 3e DELETED (a space's FILES RE-KEY, its DEPARTED, whose keys are current: file-keys.js,
// moderation.js, upkeep.js, members.js `holds` at 230c9c6) — each one's node twin with an offline test that the node
// alone reaches its result (sim I-a's salts, `one_salt_per_removal_*`; I-g; `Decided.accounts`). Every package.
const FILES_DECISIONS = [
  [/\bfiles\.rotate\(|\bfile_rotation\(/g, "a space's new salt written by a page (G2c 3e: its node's `rekey_round` alone — live k90-kick-closed, two salts for one removal)"],
  [/\bplan\.rotate\b|\.outActs\(\)[^\n]*\brekey_plan\b|\brekey_plan\([^\n]*\bsalt:\s*(?!null\b)/g, "a space's files re-key planned by a page (G2c 3e: its node's `rekey_round` — `rules::rekey::plan` over its whole read)"],
  [/\bholdsKeys\b|\bm\.enforce\(|\benforce:\s*async\b/g, "those the acts put out judged still in the tree by a page (G2c 3e: its node's keys round takes them out)"],
  [/\bdeparted\(\s*r\.space\b|\brecorded\(\s*r\.space\b/g, "a member put out recorded departed by a page (G2c 3e: its node's keys round, beside the removal — `departed_rows`)"],
];
// EVERY PAGE DECISION G2c 4a DELETED (`.claude/g2c-plan.md` Phase 4a: what 3e left on the page) — each one's node twin
// with an offline test that the node alone reaches its result. Every package, `members.js` included.
const PHASE4A_DECISIONS = [
  [/\bmemberOf(?:Now)?\(/g, "an account's member judged in a space's tree by a page from its card (`memberOf`: G2c 4a — the node's word, `members.group(sp).holds` / `Decided.accounts`)"],
  [/\bkeepOwn\b/g, "an upload to a space left kept as one's own by a page (`keepOwn`: G2c 4a unit c — the node's, `rekey_round::keep_own`, from the `u/<id>` record `files.uploaded` writes)"],
  [/\brekey_plan\(/g, "a files re-key planned by a page (`rekey_plan`: G2c 4a unit d — a person's own files' too are their nodes', `rekey_round::plan_own`; file-keys.js `pass(null)` before)"],
  [/\bfiles\.recode\(/g, "a file re-keyed by a page (`files.recode`: G2c 4a unit d — every re-key is a node's, `rekey_round`)"],
  [/\bstorage\.headsOf\(|["']moderation["']\)\)\.retire\(|\basync function retire\(/g, "a device dropped from the account recorded departed by a page (`retire`: G2c 4a — its node's, `keys_round::retire_dropped`, from the dropped device's feeds as its space round reads them)"],
  [/\brotateDataNow\b|\bmoveShared\b|\bmovedOn\b|\baccountChannelClean\b|\bframes_account_channel_clean\b|\bdataKeep\b|\bframes_data_keep\b/g, "the account's tables moved to a rotation's new data key, or the key kept, by a page (`rotateDataNow`/`moveShared`/`dataKeep`: G2c 4a — its node's, `account_round::move_shared`; the page asks `identity.decide` and starts again once its identity holds the new key)"],
  [/\brelist\b/g, "a space's list carried over by a page (`relist`: G2c 4a — dead since K8.1/10-24: `roles` members ARE the list, so only an MLS-era member no act lists was ever put on it, and such a space is not migrated — its node says `not-listed`; a never-listed account the tree places is a stray the list takes out, `Gov::may_be_taken_out`)"],
  [/\basync publish\(\)|\bpublished\.add\(|\br\.publish\(\)/g, "a public space's acts made public by a page (`r.publish()`: G2c 4a — its owner's node's, `acts::published`, from its whole picture)"],
  [/\bkeepListed\b|\blistSpace\b|["']public spaces listed["']/g, "a public space listed in Discover by a page (`keepListed`/`listSpace`: G2c 4a — its owner's node's, `acts::listing`, the same item bytes)"],
  [/\bfunction lapse\(|\.lapse\(|\blevelWhy\b/g, "a level group's member lapsed by a page (`lapse`: G2c 4a — any listed member's node's, at once, `acts::lapsed`, from the cards its round read)"],
  [/\bkeepAll\b|["']share keep["']/g, "a share kept to its space by a page (`keepAll`: G2c 4a — its owner's node's, `acts::kept`, on the view its space's round keeps; the mandate carries the share's group key)"],
  [/\bkeepReaders\b|\bgroups\.keep\(\s*g\s*,\s*want\b/g, "an audience kept to its space by a page (`keepReaders`, its `grant` of admin: G2c 4a — its maker's node's and its admins' at once, `acts::kept`, on the view its space's round keeps; the member put in told by the node)"],
  [/\btakeFollows\b|\btakeCreds\b|["']circles["']\)\)\.sync\(|\bcredTable\([^\n]*\.(?:put|remove)\(|`cred-\$\{/g, "a person's circles kept by a page (circles.js `sync`/`takeFollows`/`takeCreds`/`issue`: G2c 4a — their nodes', at once: followers and held credentials from the inbox's notices, credentials DERIVED and written, `circles` + `rekey_round::circles_step`; each circle's list, `acts::kept` `Group::Circle`)"],
];
// …and in file-keys.js no file ADOPTED at all (its `keepOwn` did; a person's own save to Drive — attachments.js — is
// theirs to make, not a decision).
const FILE_KEYS_DECISIONS = [[/\bfiles\.adopt\(/g, "a file adopted into a person's own files by file-keys (G2c 4a unit c — kept as theirs by the node, `rekey_round::keep_own`)"]];
// Comments (a line's `//` on) are prose, not sites: blanked, lines kept.
const code = src => src.replace(/(^|[^:"'`\\])\/\/[^\n]*/g, (m, a) => a + " ".repeat(m.length - a.length));
for (const f of readdirSync(pkgs).filter(f => f.endsWith(".js"))) {
  if (f.startsWith("craftworks_core")) continue;
  const src = code(readFileSync(join(pkgs, f), "utf8"));
  // NO MLS CODE on a page (K8.6 6c): its package is gone — the pre-tree history is read with none.
  for (const m of src.matchAll(/"mls-glue"|"mls-wasm"|\bmlsGlue\b/g)) bad.push(`packages/${f}:${lineOf(src, m.index)}: MLS code on a page: K8.6 6c removed it — the pre-tree history needs none (\`identity::mls_credential\`, kept epochs, the words walk)`);
  for (const [re, home, n, what] of ONE) {
    const hits = [...src.matchAll(re)];
    if (f !== home) for (const m of hits) bad.push(`packages/${f}:${lineOf(src, m.index)}: ${what}`);
    else if (hits.length !== n) bad.push(`packages/${f}: ${hits.length} sites, the one implementation is ${n} — ${what}${hits.length ? ` (lines ${hits.map(m => lineOf(src, m.index)).join(", ")})` : ""}`);
  }
  // THE WRITING MARK IS THE NODE's (G2c phase 3a): no page judges it (`.mark(` of a tree) or sends it (`epochWrite`) —
  // a write asks `identity.writing` (`Decide { why: write }`). Every package, `members.js` included.
  for (const m of src.matchAll(/\bepochWrite\b|\bframes_epoch_write\b|\b(?:g|tree)\.mark\(/g)) bad.push(`packages/${f}:${lineOf(src, m.index)}: the writing mark judged or sent by a page: the node's alone (G2c 3a — a write asks \`identity.writing\`)`);
  // A SPACE's KEYS ARE ITS NODE's (G2c 3b, FOUNDATION "ONE PICTURE, ONE DECIDER"): no page reconciles a space —
  // every decision the page took on a space's tree (members.js at e5c00fe) is the node's alone; a site restoring one
  // fails the build. Every package, `members.js` included.
  for (const [re, what] of SPACE_DECISIONS) for (const m of src.matchAll(re)) bad.push(`packages/${f}:${lineOf(src, m.index)}: ${what} — a space's keys are its node's (G2c 3b: the page asks \`identity.decide\` and shows what it says)`);
  // A SPACE's HISTORY AND THE ACCOUNT's TREE ARE THEIR NODE's (G2c 3c, 3d): no page asks, answers or keeps a history,
  // holds a generation, or keeps the account's tree.
  for (const [re, what] of NODE_DECISIONS) for (const m of src.matchAll(re)) bad.push(`packages/${f}:${lineOf(src, m.index)}: ${what}`);
  // A SPACE's FILES RE-KEY AND ITS DEPARTED ARE THEIR NODE's (G2c 3e).
  for (const [re, what] of FILES_DECISIONS) for (const m of src.matchAll(re)) bad.push(`packages/${f}:${lineOf(src, m.index)}: ${what}`);
  // …and what G2c 4a moved to the node.
  for (const [re, what] of PHASE4A_DECISIONS) for (const m of src.matchAll(re)) bad.push(`packages/${f}:${lineOf(src, m.index)}: ${what}`);
  if (f === "file-keys.js") for (const [re, what] of FILE_KEYS_DECISIONS) for (const m of src.matchAll(re)) bad.push(`packages/${f}:${lineOf(src, m.index)}: ${what}`);
  // EVERY FIRST SALT IS ITS NODE's (G2c 4a): a shared space's (`keys_round::first_salt`, asked by `Decide { why: salt }`)
  // and the ACCOUNT's own files' (`rekey_round::plan_own`, asked by `Decide` with no space — `files.js` `ownSalt` drew
  // it here before, deleted); a removal's, `rekey_round`. No page writes a salt row.
  for (const m of src.matchAll(/\.put\(\s*["'`]salt\b/g)) bad.push(`packages/${f}:${lineOf(src, m.index)}: a salt written by a page (G2c 4a: every first salt is its node's — a space's \`keys_round::first_salt\`, the account's own files' \`rekey_round::plan_own\`, asked by \`identity.decide(…, { salt: true })\`; a removal's, \`rekey_round\`)`);
  if (f === "files.js") for (const m of src.matchAll(/\bownSalt\b/g)) bad.push(`packages/files.js:${lineOf(src, m.index)}: \`ownSalt\` — the account's own first salt drawn by a page (G2c 4a: its node's, \`rekey_round::plan_own\`)`);
  // THE PAGE's CARRY IS PURE IO (interim — FOUNDATION §3 "A SOLE HOLDER's WRITES ARE CARRIED BY ITS PAGE"): it PUTs the
  // node's bytes as given (`core.frames_carry`) and says them done (`core.frames_carried`) — no byte made, no key, no
  // salt, no re-key on the page.
  if (f === "identity.js") {
    const at = src.search(/\n  const carryForNode = /);
    const end = at < 0 ? -1 : src.indexOf("(carrying = null)));", at + 1);
    if (at < 0 || end < 0) bad.push(`packages/identity.js: the page's carry \`carryForNode\` not found — the carry's pure IO is checked there`);
    else for (const m of src.slice(at, end).matchAll(/\bcore\.(?!frames_carr(?:y|ied)\b|set_(?:piece|sealed|block|tail|bag)_code\b)\w+|\bglue\.\w+|\bfile_\w+|\bsalt\b|\brekey\w*|\brecode\w*/gi)) bad.push(`packages/identity.js:${lineOf(src, at + m.index)}: the page's carry computes (\`${m[0]}\`): it PUTs the node's bytes as given and says them done (interim carry, FOUNDATION §3)`);
  }
  // …and whose keys are current is the NODE's word (`Decided.accounts`): the space's handle reads no card to judge it.
  if (f === "members.js") {
    const at = src.search(/\n {6}holds: async did => \{/);
    const end = at < 0 ? -1 : src.indexOf("\n      },", at + 1);
    if (at < 0 || end < 0) bad.push(`packages/members.js: the space handle's \`holds\` not found — G2c 3e checks it is the node's word`);
    else for (const m of src.slice(at, end).matchAll(/\bmemberOf\(|\bmemberOfNow\(|\bsaid\??\.members\b/g)) bad.push(`packages/members.js:${lineOf(src, at + m.index)}: whose keys are current judged by a page (\`${m[0]}\`): the node's word, \`Decided.accounts\` (G2c 3e)`);
  }
  // …and the SPACE's handle (`members.group(sp)`) holds no tree of its own: no BeeKEM, no write, no generation held.
  if (f === "members.js") {
    const at = src.search(/\n  function group\(sp[,)]/);
    const end = at < 0 ? -1 : src.indexOf("\n  }\n", at + 1);
    if (at < 0 || end < 0) bad.push(`packages/members.js: the space's handle \`function group(sp)\` not found — G2c 3b checks it holds no tree`);
    else for (const m of src.slice(at, end).matchAll(/\bG\.|\.merge_all\(|\.reconcile\(c|\bepochHold\(|\.put\(|\bBeeGroup\b|\bBeeList\b/g)) bad.push(`packages/members.js:${lineOf(src, at + m.index)}: the space's handle decides (\`${m[0]}\`): it asks its node and shows what it says (G2c 3b)`);
  }
  // (`members.js` is the BeeKEM door: a member ADDS who the list names there, by design — the MLS layer's bans are not
  // its rules.)
  if (f !== "members.js") for (const [re, what] of BANNED) for (const m of src.matchAll(re)) bad.push(`packages/${f}:${lineOf(src, m.index)}: ${what}`);
  // ONE DOOR TO BEEKEM on a page: its package loaded only by `members` (our check before it).
  if (f !== "members.js") for (const m of src.matchAll(/"groups-glue"|"groups-wasm"|\bBeeGroup\b/g)) bad.push(`packages/${f}:${lineOf(src, m.index)}: BeeKEM used outside its one door on a page: \`members\``);
}
// The Rust crates.
const rs = [];
const walk = d => {
  for (const e of readdirSync(d)) {
    if (e.startsWith(".") || ["target", "vendor", "node_modules", "pkg", "sdk"].includes(e)) continue;
    const p = join(d, e);
    const s = statSync(p);
    if (s.isDirectory()) walk(p);
    else if (e.endsWith(".rs")) rs.push(p);
  }
};
walk(root);
for (const p of rs) {
  const rel = relative(root, p);
  const src = readFileSync(p, "utf8");
  if (rel !== join("rules", "src", "admission.rs")) for (const m of src.matchAll(/2166136261/g)) bad.push(`${rel}:${lineOf(src, m.index)}: a turn ranking of its own: \`craftworks_rules::admission::turn\``);
  if (rel !== join("rules", "src", "ordering.rs")) for (const m of src.matchAll(/"c\/\{:012\}"/g)) bad.push(`${rel}:${lineOf(src, m.index)}: an ordered log's row built by hand: \`craftworks_rules::ordering\``);
  // NO MLS CODE (K8.6 6c: the `mls` crate and mls-rs are gone): no crate links or calls it — and so nobody adds anyone
  // through it. The BeeKEM layer (`groups/`, docs/proposals/members-and-keys-beekem.md, owner 10-17) ADDS — by design: a
  // member adds who the list names — through its one door.
  const inGroups = rel.startsWith(`groups${sep}`);
  for (const m of src.matchAll(/\bcraftworks_mls\b|\bmls_rs(_core|_crypto_rustcrypto)?::|external_commit_builder\(/g)) bad.push(`${rel}:${lineOf(src, m.index)}: MLS code: K8.6 6c removed it — the pre-tree history needs none (\`identity::mls_signer_seed\`/\`mls_credential\`, kept epochs, the words walk)`);
  if (!inGroups) for (const m of src.matchAll(/\.add_member\(|\.join_group\(|welcome_messages/g)) bad.push(`${rel}:${lineOf(src, m.index)}: an add or welcome outside the BeeKEM door: nobody adds anyone — a listed device enters by itself`);
  // VERSIONED COPIES: the address derived only by the one rule (`data`), read only by the node's door
  // (`delegate/src/versioned.rs`) and the page's core (`core`); a GET of a copy built anywhere else bypasses the read rule.
  if (![join("data", "src", "lib.rs"), join("delegate", "src", "versioned.rs"), join("core", "src", "tails.rs"), join("core", "src", "tests.rs"), join("delegate", "src", "testnet.rs")].includes(rel)) for (const m of src.matchAll(/\bversioned_address\(|\bdata::behind\(|\bbehind_element\(|\.versioned\(\)/g)) bad.push(`${rel}:${lineOf(src, m.index)}: a versioned copy named or read outside the one rule (\`data::behind\`, the node's \`versioned\`, the page's core) — FOUNDATION "VERSIONED COPIES"`);
  // NO BUDGET MODEL (owner; G2c collapse P5b): the delegate keeps no model of freenet's bucket — no balance, reserve,
  // floor, price of a run or its commit, read shadow — only a fixed cap of network operations a wake-up (`duty::CAP`,
  // sized under the refill from the measured costs). A ledger brought back is a second account of what freenet keeps.
  for (const m of src.matchAll(/\bduty::(balance|charge|ran|admits|admits_floor|commit_charge|commit_outlook|commit_price|may_write_out|cost|run_us)\(|\b(RESERVE_US|FLOOR_KEEP_US|HIGH_US|UNASKED_US_PER_S|WRITE_OUT_US)\b|\breads_shadow\b|b"identity_upkeep\/duty"/g)) bad.push(`${rel}:${lineOf(src, m.index)}: a duty ledger: NO BUDGET MODEL — a wake-up's work is capped (\`duty::CAP\`), never priced`);
  // ONE DOOR TO BEEKEM: the tree, its operations and its content API only through `groups` (our check before it).
  if (!inGroups) for (const m of src.matchAll(/\bbeekem::|\bCgka\b/g)) bad.push(`${rel}:${lineOf(src, m.index)}: BeeKEM used outside its one door: \`craftworks_groups\` (our check before it)`);
}
if (bad.length) {
  console.error(`group-check: ${bad.length} site(s) outside the one way keys follow the list\n${bad.join("\n")}`);
  process.exit(1);
}
console.log("group-check: ok");
