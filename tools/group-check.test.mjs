// THE GROUP CHECK FAILS THE BUILD for every page decision on a space's tree that G2c 3b deleted (tools/group-check.mjs
// `SPACE_DECISIONS` and the space handle's own check): a MUTANT putting one back must fail it, naming the site.
// CONTROL: the tree as it is passes.
// Run:   node --test tools/group-check.test.mjs
// `OLD_MEMBERS_JS`: the members.js before 3b (default: e5c00fe's, from git) — every one of its space decisions caught.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const check = join(root, "tools", "group-check.mjs");
// A copy of the packages (the Rust crates are not needed: none of these mutants touch them), `mutate`d.
function run(mutate = () => {}) {
  const dir = mkdtempSync(join(tmpdir(), "group-check-"));
  try {
    cpSync(join(root, "packages"), join(dir, "packages"), { recursive: true, filter: s => !s.includes(`${join("packages", "build")}`) });
    mutate(dir);
    const r = spawnSync(process.execPath, [check, dir], { encoding: "utf8" });
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const edit = (dir, f, change) => {
  const p = join(dir, "packages", f);
  writeFileSync(p, change(readFileSync(p, "utf8")));
};

test("control: the tree as it is passes", () => {
  const r = run();
  assert.equal(r.code, 0, r.out);
});

test("a mutant bringing back the 10-minute reconcile of every space fails the build", () => {
  const r = run(d => edit(d, "members.js", s => s.replace("  return { group, account,", "  async function reconcileAll() {}\n  return { group, account,")));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /members\.js:\d+: every space reconciled by the page on a 10-minute clock/);
});

test("a mutant whose space handle holds a generation itself (the page's keepGenerations) fails the build", () => {
  const r = run(d => edit(d, "members.js", s => s.replace("    const handle = {\n      // ASKED", "    const keep = () => auth.identity.epochHold(1, \"00\", sp.idBytes);\n    const handle = {\n      // ASKED")));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /members\.js:\d+: the space's handle decides \(`epochHold\(`\)/);
});

test("a mutant entering a space's tree by itself from the page (members.js:508-528 at e5c00fe) fails the build", () => {
  const r = run(d => edit(d, "members.js", s => s.replace("    const handle = {\n      // ASKED", "    const enter = () => dispatchEvent(new CustomEvent(\"craftworks:history-gap\", { detail: { space: sp.id, below: 0, entered: true } }));\n    const handle = {\n      // ASKED")));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /a page entering a space's tree by itself/);
});

test("a mutant making a key change of a space on demand from another package fails the build", () => {
  const r = run(d => edit(d, "conversation.js", s => s.replace("ctx.require(\"members\").then(m => m.group(sp).reconcile())", "ctx.require(\"members\").then(m => m.group(sp).rotate())")));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /conversation\.js:\d+: a space's key change made on demand by a page/);
});

test("members.js as it was before 3b: every deleted space decision named", () => {
  const old = process.env.OLD_MEMBERS_JS ? readFileSync(process.env.OLD_MEMBERS_JS, "utf8") : execFileSync("git", ["-C", root, "show", "e5c00fe:packages/members.js"], { encoding: "utf8" });
  const r = run(d => writeFileSync(join(d, "packages", "members.js"), old));
  assert.equal(r.code, 1, r.out);
  for (const what of [/10-minute clock/, /waitsFollowed/, /missingNamed/, /crossBridge/, /hasTree/, /new BeeList/, /binding judged or written/, /replaced member taken out/, /entering a space's tree by itself/, /space's handle decides/])
    assert.match(r.out, what, `named: ${what}`);
});

test("a mutant writing a space's new salt from the page (file-keys `rotate`, before 3b) fails the build", () => {
  const r = run(d => edit(d, "file-keys.js", s => s.replace("  async function recordOld() {", "  async function rotate(sp, removals, secret) {\n    await files.rotate(sp, removals, secret);\n    return true;\n  }\n  async function recordOld() {")));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /file-keys\.js:\d+: a space's new salt written by a page/);
});

// ---- G2c 3e: a space's FILES RE-KEY, its DEPARTED and whose keys are current are their node's ----

test("file-keys.js, moderation.js and upkeep.js as they were before 3e (230c9c6): every deleted decision named", () => {
  const show = f => execFileSync("git", ["-C", root, "show", `230c9c6:packages/${f}`], { encoding: "utf8" });
  const r = run(d => {
    for (const f of ["file-keys.js", "moderation.js", "upkeep.js", "members.js", "files.js"]) writeFileSync(join(d, "packages", f), process.env[`OLD_${f.replace(/\W/g, "_").toUpperCase()}`] ? readFileSync(process.env[`OLD_${f.replace(/\W/g, "_").toUpperCase()}`], "utf8") : show(f));
  });
  assert.equal(r.code, 1, r.out);
  for (const what of [/file-keys\.js:\d+: a space's files re-key planned by a page/, /moderation\.js:\d+: those the acts put out judged still in the tree by a page/, /moderation\.js:\d+: a member put out recorded departed by a page/, /upkeep\.js:\d+: those the acts put out judged still in the tree by a page/, /members\.js:\d+: whose keys are current judged by a page/, /files\.js:\d+: a space's new salt written by a page/])
    assert.match(r.out, what, `named: ${what}`);
});

test("a mutant judging whose keys are current from a card again (members.js `holds`) fails the build", () => {
  const r = run(d => edit(d, "members.js", s => s.replace("        return (said?.accounts ?? []).includes(did);", "        const m = await memberOf(did);\n        return !m.why && (said?.members ?? []).some(id => norm(id) === norm(m.id));")));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /members\.js:\d+: whose keys are current judged by a page \(`memberOf\(`\)/);
});

// ---- G2c 3c / 3d: a SPACE's HISTORY and the ACCOUNT's TREE are their node's ----

test("conversation.js as it was before 3c: its history ask, answer and page hold named", () => {
  const old = process.env.OLD_CONVERSATION_JS ? readFileSync(process.env.OLD_CONVERSATION_JS, "utf8") : execFileSync("git", ["-C", root, "show", "87c26f2:packages/conversation.js"], { encoding: "utf8" });
  const r = run(d => writeFileSync(join(d, "packages", "conversation.js"), old));
  assert.equal(r.code, 1, r.out);
  for (const what of [/conversation\.js:\d+: a space's history asked or answered by a page/, /conversation\.js:\d+: a page asking, re-asking or keeping a space's history/, /conversation\.js:\d+: a generation held by a page/])
    assert.match(r.out, what, `named: ${what}`);
});

test("members.js as it was before 3d: the account's tree on the page named", () => {
  const old = process.env.OLD_MEMBERS_3D_JS ? readFileSync(process.env.OLD_MEMBERS_3D_JS, "utf8") : execFileSync("git", ["-C", root, "show", "87c26f2:packages/members.js"], { encoding: "utf8" });
  const r = run(d => writeFileSync(join(d, "packages", "members.js"), old));
  assert.equal(r.code, 1, r.out);
  for (const what of [/members\.js:\d+: the account's tree kept by a page/, /members\.js:\d+: a BeeKEM tree merged or a leaf written by a page/, /members\.js:\d+: a generation held by a page/])
    assert.match(r.out, what, `named: ${what}`);
});

test("a mutant holding the words' escrows from the page again (keys.js before 3d) fails the build", () => {
  const r = run(d => edit(d, "keys.js", s => s.replace("    // THIS DEVICE's CREDENTIAL, signed with the words.", "    await auth.identity.epochHold(1, \"00\");\n    // THIS DEVICE's CREDENTIAL, signed with the words.")));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /keys\.js:\d+: a generation held by a page/);
});

test("a mutant answering a member's history ask from the page fails the build", () => {
  const r = run(d => edit(d, "conversation.js", s => s.replace("  // This person's conversations (Messages): direct ones and groups.", "  const answerHistory = it => glueOf().history_answer(JSON.stringify(it), true, \"[]\", \"\", 0);\n  // This person's conversations (Messages): direct ones and groups.")));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /conversation\.js:\d+: a space's history asked or answered by a page/);
});

// ---- G2c 3c/3d.3: a space NOT this person's is its NODE's word (`not-listed`), never the page's own read ----

test("upkeep.js and roles.js as they were before 3c/3d.3 (e0493c5): the page's own `unlisted` judgement named", () => {
  const show = f => execFileSync("git", ["-C", root, "show", `e0493c5:packages/${f}`], { encoding: "utf8" });
  const r = run(d => {
    writeFileSync(join(d, "packages", "upkeep.js"), process.env.OLD_UPKEEP_JS ? readFileSync(process.env.OLD_UPKEEP_JS, "utf8") : show("upkeep.js"));
    writeFileSync(join(d, "packages", "roles.js"), process.env.OLD_ROLES_JS ? readFileSync(process.env.OLD_ROLES_JS, "utf8") : show("roles.js"));
  });
  assert.equal(r.code, 1, r.out);
  for (const what of [/upkeep\.js:\d+: a space judged not this person's from a page's own read/, /roles\.js:\d+: a space judged not this person's from a page's own read/]) assert.match(r.out, what, `named: ${what}`);
});

test("a mutant forgetting a space on the page's own list read again fails the build", () => {
  const r = run(d => edit(d, "upkeep.js", s => s.replace("          const said = nodeSaid.get(sp.id);", "          if (r?.unlisted) return \"gone\";\n          const said = nodeSaid.get(sp.id);")));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /upkeep\.js:\d+: a space judged not this person's from a page's own read/);
});

// ---- G2c 3c/3d.4: this account's member on its card is its NODE's write (`account_round::own_member`) ----

test("directory.js and members.js as they were before 3c/3d.4 (8750b33): the page's card member write named", () => {
  const show = f => execFileSync("git", ["-C", root, "show", `8750b33:packages/${f}`], { encoding: "utf8" });
  const r = run(d => {
    writeFileSync(join(d, "packages", "directory.js"), show("directory.js"));
    writeFileSync(join(d, "packages", "members.js"), show("members.js"));
  });
  assert.equal(r.code, 1, r.out);
  for (const what of [/directory\.js:\d+: this account's member written on its card by a page/, /members\.js:\d+: this account's member written on its card by a page/]) assert.match(r.out, what, `named: ${what}`);
});

test("a mutant putting the member row on the card from a page fails the build", () => {
  const r = run(d => edit(d, "directory.js", s => s.replace("  async function publish({ handle } = {}) {", "  async function publish({ handle } = {}) {\n    if (handle === 0) await (await storage.publicTail(CARD, null)).put(\"beekem\", \"{}\");")));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /directory\.js:\d+: this account's member written on its card by a page/);
});

// ---- G2c 3c/3d.6: VERSIONED COPIES — one read rule (`node.versioned`), one write (`storage` `step`) ----

test("node.js and storage.js as they were before 3c/3d.6 (c32cb9e): no read rule, no copy written — named", () => {
  const show = f => execFileSync("git", ["-C", root, "show", `c32cb9e:packages/${f}`], { encoding: "utf8" });
  const r = run(d => {
    writeFileSync(join(d, "packages", "node.js"), show("node.js"));
    writeFileSync(join(d, "packages", "storage-tail.js"), show("storage.js")); // (its part now)
  });
  assert.equal(r.code, 1, r.out);
  for (const what of [/node\.js: 0 sites, the one implementation is 1 — a versioned copy asked outside the one read rule/, /storage-tail\.js: 0 sites, the one implementation is 1 — a step's versioned copy put outside the one write/]) assert.match(r.out, what, `named: ${what}`);
});

test("a mutant reading a versioned copy outside the door fails the build", () => {
  const r = run(d => edit(d, "storage.js", s => s.replace("  const filedAfter", "  const sneak = id => nodeDoor.core.versioned_wanted(id, 1);\n  const filedAfter")));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /storage\.js:\d+: a versioned copy asked outside the one read rule/);
});

// G2c 4a: the page paths moved to the node — each one's mutant (the deleted site put back) fails the build.
test("members-list.js as it was before 4a (46f22aa): its tree chip judged from each member's card — named", () => {
  const old = execFileSync("git", ["-C", root, "show", "46f22aa:packages/members-list.js"], { encoding: "utf8" });
  const r = run(d => writeFileSync(join(d, "packages", "members-list.js"), old));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /members-list\.js:\d+: an account's member judged in a space's tree by a page from its card/);
});

test("files.js as it was before 4a (46f22aa): a shared space's first salt drawn by the page — named", () => {
  const old = execFileSync("git", ["-C", root, "show", "46f22aa:packages/files.js"], { encoding: "utf8" });
  const r = run(d => writeFileSync(join(d, "packages", "files.js"), old));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /files\.js:\d+: a salt written by a page/);
});

test("files.js as it was before 4a unit b (63b5e9c): the account's own first salt drawn by the page (`ownSalt`) — named", () => {
  const old = execFileSync("git", ["-C", root, "show", "63b5e9c:packages/files.js"], { encoding: "utf8" });
  const r = run(d => writeFileSync(join(d, "packages", "files.js"), old));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /files\.js:\d+: `ownSalt` — the account's own first salt drawn by a page/);
  assert.match(r.out, /files\.js:\d+: a salt written by a page/);
});

test("a mutant drawing a shared space's first salt on the page again fails the build", () => {
  const r = run(d => edit(d, "files.js", s => s.replace("  async function nodeSalt(sp, t) {\n", "  async function nodeSalt(sp, t) {\n    if (sp) await t.put(\"salt\", JSON.stringify({ s: hex(crypto.getRandomValues(new Uint8Array(32))), n: 0, removals: 0 }));\n")));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /files\.js:\d+: a salt written by a page/);
});

test("file-keys.js as it was before 4a unit c (dbd0489): `keepOwn` adopting a space's files on the page — named", () => {
  const old = execFileSync("git", ["-C", root, "show", "dbd0489:packages/file-keys.js"], { encoding: "utf8" });
  const r = run(d => writeFileSync(join(d, "packages", "file-keys.js"), old));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /file-keys\.js:\d+: an upload to a space left kept as one's own by a page \(`keepOwn`/);
  assert.match(r.out, /file-keys\.js:\d+: a file adopted into a person's own files by file-keys/);
});

test("a mutant adopting a file into one's own files from file-keys again fails the build", () => {
  const r = run(d => edit(d, "file-keys.js", s => s.replace('    await own.put("u-backfilled"', '    await files.adopt(null, null, { app: "drive" });\n    await own.put("u-backfilled"')));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /file-keys\.js:\d+: a file adopted into a person's own files by file-keys/);
});

test("file-keys.js as it was before 4a unit d (4ec8f31): its own files' re-key planned and done by the page (`pass(null)`) — named", () => {
  const old = execFileSync("git", ["-C", root, "show", "4ec8f31:packages/file-keys.js"], { encoding: "utf8" });
  const r = run(d => writeFileSync(join(d, "packages", "file-keys.js"), old));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /file-keys\.js:\d+: a files re-key planned by a page \(`rekey_plan`/);
  assert.match(r.out, /file-keys\.js:\d+: a file re-keyed by a page \(`files\.recode`/);
});

test("a mutant re-keying a file from the page again fails the build", () => {
  const r = run(d => edit(d, "file-keys.js", s => s.replace('    await own.put("u-backfilled"', '    await files.recode(null, {}, { pub: false });\n    await own.put("u-backfilled"')));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /file-keys\.js:\d+: a file re-keyed by a page \(`files\.recode`/);
});

test("moderation.js and membership.js as they were before 4a (2a8e6d5): a dropped device recorded departed by the page (`retire`) — named", () => {
  const mod = execFileSync("git", ["-C", root, "show", "2a8e6d5:packages/moderation.js"], { encoding: "utf8" });
  const mem = execFileSync("git", ["-C", root, "show", "2a8e6d5:packages/membership.js"], { encoding: "utf8" });
  const r = run(d => (writeFileSync(join(d, "packages", "moderation.js"), mod), writeFileSync(join(d, "packages", "membership.js"), mem)));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /moderation\.js:\d+: a device dropped from the account recorded departed by a page/);
  assert.match(r.out, /membership\.js:\d+: a device dropped from the account recorded departed by a page/);
});

test("a mutant reading a dropped device's heads on the page again fails the build", () => {
  const r = run(d => edit(d, "moderation.js", s => s.replace("  return { of, lists };", "  const retired = async (sp, nodes) => storage.headsOf(sp, nodes);\n  return { of, lists, retired };")));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /moderation\.js:\d+: a device dropped from the account recorded departed by a page/);
});

test("keys.js, storage.js and identity.js as they were before 4a unit 3 (94295cd): the account's tables moved and the new key kept by the page — named", () => {
  const was = f => execFileSync("git", ["-C", root, "show", `94295cd:packages/${f}`], { encoding: "utf8" });
  const r = run(d => ["keys.js", "storage.js", "identity.js"].forEach(f => writeFileSync(join(d, "packages", f), was(f))));
  assert.equal(r.code, 1, r.out);
  for (const f of ["keys", "storage", "identity"]) assert.match(r.out, new RegExp(`${f}\\.js:\\d+: the account's tables moved to a rotation's new data key, or the key kept, by a page`));
});

test("a mutant keeping the rotation's new key from the page again fails the build", () => {
  const r = run(d => edit(d, "keys.js", s => s.replace("  const rotated = (seq, seed) => adoptUntil(seq, glue.data_public(seed));", "  const rotated = async (seq, seed) => (await auth.identity.dataKeep(seed), adoptUntil(seq, glue.data_public(seed)));")));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /keys\.js:\d+: the account's tables moved to a rotation's new data key, or the key kept, by a page/);
});

test("a mutant whose page carry makes a piece itself (a byte computed on the page) fails the build", () => {
  const r = run(d => edit(d, "identity.js", s => s.replace("const [id, frames] = core.frames_carry(c.kind, c.params, c.state);", "const [, id, frames] = core.file_mint(c.params, 1, 0, c.state, 0, c.params);")));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /identity\.js:\d+: the page's carry computes \(`core\.file_mint`\)/);
});

test("conversation.js and upkeep.js as they were before 4a's acts (e416f06): the list carried over by the page (`relist`) — named", () => {
  const was = f => execFileSync("git", ["-C", root, "show", `e416f06:packages/${f}`], { encoding: "utf8" });
  const r = run(d => ["conversation.js", "upkeep.js"].forEach(f => writeFileSync(join(d, "packages", f), was(f))));
  assert.equal(r.code, 1, r.out);
  for (const f of ["conversation", "upkeep"]) assert.match(r.out, new RegExp(`${f}\\.js:\\d+: a space's list carried over by a page`));
});

test("a mutant carrying a space's list over from the page again fails the build", () => {
  const r = run(d => edit(d, "upkeep.js", s => s.replace("        const r = await roles.of(sp);\n", "        const r = await roles.of(sp);\n        await conversation.relist(sp);\n")));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /upkeep\.js:\d+: a space's list carried over by a page/);
});

test("upkeep.js and roles.js as they were before 4a's acts (e416f06): a public space's acts made public by the page (`publish`) — named", () => {
  const was = f => execFileSync("git", ["-C", root, "show", `e416f06:packages/${f}`], { encoding: "utf8" });
  const r = run(d => ["upkeep.js", "roles.js"].forEach(f => writeFileSync(join(d, "packages", f), was(f))));
  assert.equal(r.code, 1, r.out);
  for (const f of ["upkeep", "roles"]) assert.match(r.out, new RegExp(`${f}\\.js:\\d+: a public space's acts made public by a page`));
});

test("a mutant publishing a space's acts from the page again fails the build", () => {
  const r = run(d => edit(d, "upkeep.js", s => s.replace("        const r = await roles.of(sp);\n", "        const r = await roles.of(sp);\n        await r.publish();\n")));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /upkeep\.js:\d+: a public space's acts made public by a page/);
});

test("roles.js and index.js as they were before 4a's acts (e416f06): a public space listed in Discover by the page (`keepListed`) — named", () => {
  const was = f => execFileSync("git", ["-C", root, "show", `e416f06:packages/${f}`], { encoding: "utf8" });
  const r = run(d => ["roles.js", "index.js"].forEach(f => writeFileSync(join(d, "packages", f), was(f))));
  assert.equal(r.code, 1, r.out);
  for (const f of ["roles", "index"]) assert.match(r.out, new RegExp(`${f}\\.js:\\d+: a public space listed in Discover by a page`));
});

test("a mutant listing a space in Discover from the page again fails the build", () => {
  const r = run(d => edit(d, "index.js", s => s.replace("  const spaces = async () =>", "  const listSpace = desc => point(SPACES, desc);\n  const spaces = async () =>")));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /index\.js:\d+: a public space listed in Discover by a page/);
});

test("conversation.js and upkeep.js as they were before 4a's acts (e416f06): a level group's member lapsed by the page (`lapse`) — named", () => {
  const was = f => execFileSync("git", ["-C", root, "show", `e416f06:packages/${f}`], { encoding: "utf8" });
  const r = run(d => ["conversation.js", "upkeep.js"].forEach(f => writeFileSync(join(d, "packages", f), was(f))));
  assert.equal(r.code, 1, r.out);
  for (const f of ["conversation", "upkeep"]) assert.match(r.out, new RegExp(`${f}\\.js:\\d+: a level group's member lapsed by a page`));
});

test("a mutant lapsing a level group's member from the page again fails the build", () => {
  const r = run(d => edit(d, "upkeep.js", s => s.replace("        const r = await roles.of(sp);\n", "        const r = await roles.of(sp);\n        await conversation.lapse(sp);\n")));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /upkeep\.js:\d+: a level group's member lapsed by a page/);
});

test("share.js as it was before 4a's groups (5c3d5d1): a share kept to its space by the page (`keepAll`) — named", () => {
  const was = f => execFileSync("git", ["-C", root, "show", `5c3d5d1:packages/${f}`], { encoding: "utf8" });
  const r = run(d => writeFileSync(join(d, "packages", "share.js"), was("share.js")));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /share\.js:\d+: a share kept to its space by a page/);
});

test("a mutant keeping a share to its space from the page again fails the build", () => {
  const r = run(d => edit(d, "share.js", s => s.replace("  return { with: shareWith,", "  const keepAll = async () => 0;\n  return { with: shareWith,")));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /share\.js:\d+: a share kept to its space by a page/);
});

test("conversation.js and upkeep.js as they were before 4a's groups (5c3d5d1): an audience kept to its space by the page (`keepReaders`) — named", () => {
  const was = f => execFileSync("git", ["-C", root, "show", `5c3d5d1:packages/${f}`], { encoding: "utf8" });
  const r = run(d => ["conversation.js", "upkeep.js"].forEach(f => writeFileSync(join(d, "packages", f), was(f))));
  assert.equal(r.code, 1, r.out);
  for (const f of ["conversation", "upkeep"]) assert.match(r.out, new RegExp(`${f}\\.js:\\d+: an audience kept to its space by a page`));
});

test("a mutant keeping an audience to its space from the page again fails the build", () => {
  const r = run(d => edit(d, "conversation.js", s => s.replace("  function channels(server) {", "  async function keepReaders(sp) {}\n  function channels(server) {")));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /conversation\.js:\d+: an audience kept to its space by a page/);
});

test("circles.js and upkeep.js as they were before 4a's circles (fcac5ce): a person's circles kept by the page (`sync`) — named", () => {
  const was = f => execFileSync("git", ["-C", root, "show", `fcac5ce:packages/${f}`], { encoding: "utf8" });
  const r = run(d => ["circles.js", "upkeep.js"].forEach(f => writeFileSync(join(d, "packages", f), was(f))));
  assert.equal(r.code, 1, r.out);
  for (const f of ["circles", "upkeep"]) assert.match(r.out, new RegExp(`${f}\\.js:\\d+: a person's circles kept by a page`));
});

test("a mutant handing a write credential from the page again fails the build", () => {
  const r = run(d => edit(d, "circles.js", s => s.replace("  return { of, level };", "  const hand = async (me, token, v) => (await (await ctx.require(\"directory\")).credTable(me, token)).put(\"for\", v);\n  return { of, level };")));
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /circles\.js:\d+: a person's circles kept by a page/);
});

// NO BUDGET MODEL (G2c collapse P5b): the Rust crates checked too — a copy of the tree's `delegate` crate, `mutate`d.
function runRs(mutate) {
  const dir = mkdtempSync(join(tmpdir(), "group-check-rs-"));
  try {
    cpSync(join(root, "packages"), join(dir, "packages"), { recursive: true, filter: s => !s.includes(`${join("packages", "build")}`) });
    cpSync(join(root, "delegate", "src"), join(dir, "delegate", "src"), { recursive: true });
    mutate(dir);
    const r = spawnSync(process.execPath, [check, dir], { encoding: "utf8" });
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("control: the delegate's crate as it is passes the no-budget-model check", () => {
  const r = runRs(() => {});
  assert.equal(r.code, 0, r.out);
});

test("a mutant bringing the duty ledger back (a balance and its reserve) fails the build", () => {
  const r = runRs(d => {
    const p = join(d, "delegate", "src", "duty.rs");
    writeFileSync(p, `${readFileSync(p, "utf8")}\nconst LEDGER: &[u8] = b"identity_upkeep/duty";\npub const RESERVE_US: i64 = 4_800_000;\npub fn held<H: Host>(h: &H) -> bool { crate::duty::balance(h) < RESERVE_US }\n`);
  });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /duty\.rs:\d+: a duty ledger: NO BUDGET MODEL/);
  assert.equal((r.out.match(/a duty ledger/g) ?? []).length, 4, r.out);
});

test("the delegate as it was before the collapse (5856078, P5): every ledger site named", () => {
  const was = f => execFileSync("git", ["-C", root, "show", `5856078:delegate/src/${f}`], { encoding: "utf8" });
  const r = runRs(d => ["duty.rs", "door.rs", "lib.rs"].forEach(f => writeFileSync(join(d, "delegate", "src", f), was(f))));
  assert.equal(r.code, 1, r.out);
  for (const f of ["duty", "door", "lib"]) assert.match(r.out, new RegExp(`${f}\\.rs:\\d+: a duty ledger`));
});
