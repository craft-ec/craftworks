// TASKS IN WORDS (`packages/tasks.js`): a save named by what it is, plumbing not named, a failure kept until mended.
import test from "node:test";
import assert from "node:assert/strict";
import { deleteOf, nounOf, start } from "../packages/tasks.js";
import { rootFirst, rowFacts } from "../packages/storage.js";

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
  for (const [t, k, v] of [[`${S}about`, "did:me", { name: "Harbour Club" }], ["reads", "a", { at: 1 }], ["drafts", "a", { v: "x" }], ["keypacks", "a", "1"], ["posts", "r-t1-1f441-me", { kind: "reaction", emoji: "👁" }], ["journal", "t1", null]]) assert.equal(noun(t, [k, v]), null, t);
});
test("a delete names what it is of, and changes its words as it ends", () => {
  const of = (s, what, about) => deleteOf(s, what, about, names);
  assert.deepEqual(["doing", "done", "failed"].map(s => of(s, "item", { kind: "post", title: "Old sails" })), ["Deleting the post “Old sails”", "Deleted the post “Old sails”", "Not deleted: the post “Old sails”"]);
  assert.equal(of("done", "item", { kind: "comment", text: "See you" }), "Deleted the comment “See you”");
  assert.equal(of("done", "item", undefined), "Deleted an item");
  assert.equal(of("done", "space", { title: "Harbour Club" }), "Removed the space “Harbour Club” from your list");
  assert.equal(of("failed", "device", undefined), "Not removed: a device from your account");
});
test("a failure stays until the same thing is saved; a document's change is each its own", async () => {
  globalThis.addEventListener ??= () => {};
  let procs = [];
  const mods = { lifecycle: { procs: () => procs, putAway: ids => (procs = procs.filter(p => !ids.includes(p.id))) }, signals: { byMark: e => ({ id: names.signalOf(e) }) }, kinds: { of: k => ({ label: names.labelOf(k) }) }, space: { mine: async () => [], account: async () => null, shown: s => s.name }, items: { get: async () => null }, auth: { current: () => null }, awake: { hold: () => () => {}, words: () => "" } };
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
  // DELETES: done in words for it, never the ones it was under way with; refused, with why.
  procs = [{ id: "delete|a", machine: "delete", s: "done", at: 1, after: 0, text: "Deleting item…", why: "", detail: { what: "item" }, about: { kind: "post", title: "Old sails", pub: true } }, { id: "delete|b", machine: "delete", s: "failed", at: 1, after: 0, text: "Not deleted: item", why: "raw", detail: { what: "item" }, about: { kind: "note", title: "Rope", why: "Only its author removes it" } }];
  assert.deepEqual((await T.list()).map(x => [x.what, x.where, x.why]), [["Not deleted: the note “Rope”", "In your account", "Only its author removes it"], ["Deleted the post “Old sails”", "On your public page", null]]);
  // OPENED: its steps, the store's own words with no table's name, its lines in the trace; again only where one row is all.
  const refused = (table, row) => ({ ...save(7, "failed", table, row, 9000), began: 5000, steps: [{ what: "Sending it", at: 6000 }], said: `${table}: not saved — its keys are not ready to write with (unmandated)`, about: { again: () => "again" } });
  procs = [refused(`${S}channels`, { key: "general" })];
  const [x] = await T.list();
  assert.deepEqual([x.what, x.said, x.steps, x.log, x.again()], ["Not saved: this space's channels", "Its keys are not ready to write with (unmandated)", [{ what: "Sending it", at: 6000 }], { from: 5000, to: 9000, find: `${S}channels` }, "again"]);
  procs = [refused("posts", post)];
  assert.equal((await T.list())[0].again, null, "a post is more than one row: never saved again by itself");
  procs = [];
  // A PAGE'S OWN: one row, standing for the saves of its item; a call from a replaced one moves nothing.
  const a = T.add({ id: "p", what: "Uploading “Hello”", where: "In Club", title: "Hello" });
  a.update({ p: 0.42, step: "Encoding" });
  a.update({ p: 0.42, step: "Encoding" });
  assert.deepEqual((await T.list())[0].steps.map(s => s.what), ["Encoding"]);
  assert.deepEqual((await T.list()).map(x => [x.what, x.where]), [["Uploading “Hello”", "In Club · 42%"]]);
  a.fail("no answer", { what: "Not published: “Hello”", retry: () => {} });
  assert.deepEqual((await T.list()).map(x => [x.s, x.why, typeof x.again]), [["failed", "no answer", "function"]]);
  const b = T.add({ id: "p", what: "Uploading “Hello”", title: "Hello" });
  a.done({ what: "wrong" });
  assert.equal((await T.list())[0].s, "doing");
  b.done({ what: "Published “Hello”", href: "#/y" });
  assert.deepEqual((await T.list()).map(x => [x.s, x.what, x.href]), [["done", "Published “Hello”", "#/y"]]);
});

test("a report of a keys wait says its root before it is cut", () => {
  const said = "x0-about: not saved (keys-in-step: Harbour: the tree places the list (6 placed, 3 waiting: key change by 11: on a waiting operation 22 / add 33 by 44: 1 predecessor(s) on no feed read here [55] / key change by 66: on a waiting operation 77, 0 refused); listed a,b)";
  assert.ok(rootFirst(said).startsWith("waits at the root on add 33 by 44: 1 predecessor(s) on no feed read here [55] — x0-about"));
  assert.equal(rootFirst("no answer"), "no answer");
});
