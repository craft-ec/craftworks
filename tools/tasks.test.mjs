// TASKS IN WORDS (`packages/tasks.js`): a save named by what it is, plumbing not named, a failure kept until mended.
import test from "node:test";
import assert from "node:assert/strict";
import { nounOf, start } from "../packages/tasks.js";
import { rowFacts } from "../packages/storage.js";

const S = "x0123456789ab-";
const names = { signalOf: e => ({ "▲": "vote", "★": "save", "👁": "view" })[e] ?? null, labelOf: k => ({ post: "Post", note: "Note", episode: "TV episode" })[k] ?? null };
const noun = (table, ...rows) => nounOf(table, rowFacts(rows.map(([k, v]) => [k, typeof v === "object" && v ? JSON.stringify(v) : v])), names)?.noun ?? null;

test("a save is named by what it is", () => {
  assert.equal(noun("journal", ["t1", { kind: "note", title: "Boat ideas", body: "x" }]), "your note “Boat ideas”");
  assert.equal(noun(`${S}pub-board`, ["t1", { kind: "episode", title: "One" }]), "your TV episode “One”");
  assert.equal(noun(`${S}general`, ["t1", { kind: "message", body: "See you at the pier" }]), "your message “See you at the pier”");
  assert.equal(noun(`${S}board`, ["r-t1-25b2-me", { kind: "reaction", emoji: "▲" }]), "your vote");
  assert.equal(noun(`${S}acts`, ["a", { act: "policy" }]), "this space's settings");
  assert.equal(noun("doc-t1", ["k", { c: "AA" }]), "your changes");
});
test("what a person never asked for is not named", () => {
  for (const [t, k, v] of [["reads", "a", { at: 1 }], ["drafts", "a", { v: "x" }], ["keypacks", "a", "1"], ["posts", "r-t1-1f441-me", { kind: "reaction", emoji: "👁" }], ["journal", "t1", null]]) assert.equal(noun(t, [k, v]), null, t);
});
test("a failure stays until the same thing is saved; a document's change is each its own", async () => {
  globalThis.addEventListener ??= () => {};
  let procs = [];
  const mods = { lifecycle: { procs: () => procs, putAway: ids => (procs = procs.filter(p => !ids.includes(p.id))) }, signals: { byMark: e => ({ id: names.signalOf(e) }) }, kinds: { of: k => ({ label: names.labelOf(k) }) }, space: { mine: async () => [], account: async () => null, shown: s => s.name }, items: { get: async () => null }, auth: { current: () => null } };
  const ctx = { require: async n => mods[n], optional: (_, p, f) => Promise.resolve(p).catch(f), background: (_, p) => p, cache: (m, k, f) => f() };
  const realTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (f, ms) => { const t = realTimeout(f, ms); t.unref?.(); return t; };
  const T = await start(ctx);
  const save = (n, s, table, row, at) => ({ id: `save|${n}`, machine: "save", s, at, after: 600, why: s === "failed" ? "no answer" : "", href: "#/x", detail: { what: table, rows: [row] } });
  const post = { key: "t1", kind: "post", title: "Hello" };
  procs = [save(1, "failed", "posts", post, 1)];
  assert.deepEqual((await T.list()).map(x => [x.s, x.what, x.why]), [["failed", "Not saved: your post “Hello”", "No answer"]]);
  procs.push(save(2, "done", "posts", { ...post, key: "t2" }, 2));
  assert.deepEqual((await T.list()).map(x => x.s), ["done"], "posted again: mended");
  procs = [save(3, "failed", "doc-a", { key: "k1" }, 1), save(4, "done", "doc-a", { key: "k2" }, 2)];
  assert.deepEqual((await T.list()).map(x => x.s), ["failed", "done"]);
  await T.putAway((await T.list())[0].id);
  assert.deepEqual((await T.list()).map(x => x.s), ["done"]);
  procs = [save(5, "doing", "posts", post, Date.now())];
  assert.deepEqual(await T.list(), [], "a quick save never flickers");
  procs = [save(5, "doing", "posts", post, Date.now() - 700)];
  assert.equal((await T.list())[0].what, "Saving your post “Hello”");
  // A PAGE'S OWN: one row, standing for the saves of its item; a call from a replaced one moves nothing.
  const a = T.add({ id: "p", what: "Uploading “Hello”", where: "In Club", title: "Hello" });
  a.update({ p: 0.42 });
  assert.deepEqual((await T.list()).map(x => [x.what, x.where]), [["Uploading “Hello”", "In Club · 42%"]]);
  a.fail("no answer", { what: "Not published: “Hello”", retry: () => {} });
  assert.deepEqual((await T.list()).map(x => [x.s, x.why, typeof x.retry]), [["failed", "no answer", "function"]]);
  const b = T.add({ id: "p", what: "Uploading “Hello”", title: "Hello" });
  a.done({ what: "wrong" });
  assert.equal((await T.list())[0].s, "doing");
  b.done({ what: "Published “Hello”", href: "#/y" });
  assert.deepEqual((await T.list()).map(x => [x.s, x.what, x.href]), [["done", "Published “Hello”", "#/y"]]);
});
