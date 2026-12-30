// YOUR ITEMS, ONE PRIVATE LIST (`packages/yours.js`): an answer only once it holds every item of the kinds asked; made to
// match the places read, dropping only what was removed (not found is not removed); a write only where something differs.
//   node --test tools/yours-list.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
globalThis.addEventListener ??= () => {};
const { start } = await import(new URL("../packages/yours.js", import.meta.url));
const kinds = await (await import(new URL("../packages/kinds.js", import.meta.url))).start({});
async function made(state = "present") {
  const rows = new Map();
  const writes = [];
  let gate = null; // (the table waited for)
  const hold = () => {
    let go;
    gate = new Promise(r => (go = r));
    return () => ((gate = null), go());
  };
  const t = {
    rows: () => [...rows].map(([key, value]) => ({ key, value })),
    decided: async () => (await gate, { s: state }),
    putRows: async list => (writes.push(list), list.forEach(([k, v]) => (v === null ? rows.delete(k) : rows.set(k, v)))),
  };
  const node = { WAIT: { hint: 20 }, within: (p, ms, dflt) => Promise.race([p, new Promise(r => setTimeout(r, ms, dflt))]) };
  const mods = { kinds, node, space: { account: async () => ({}) }, storage: { table: async () => t } };
  const yours = await start({ require: async n => mods[n], optional: (_w, p, fb) => p.catch(fb) });
  return { yours, rows, writes, hold };
}
const song = (id, at, more = {}) => ({ ref: `did:me/${id}`, kind: "music", title: id, body: "", at, files: [], meta: {}, ...more });
const there = (id, at, sp) => ({ ...song(id, at), ref: `space:${sp}/${id}`, board: { id: sp, name: sp } });

test("no answer until every item of the kinds asked is listed, from then on", async () => {
  const { yours } = await made();
  await yours.note("did:me/a", song("a", 50));
  assert.equal(await yours.held(["music"], 0), null, "one item listed is not all of them");
  await yours.keep([song("a", 50)], { kinds: ["music"], since: 40, whole: true });
  assert.equal(await yours.held(["music"], 0), null, "whole from 40 on only");
  assert.deepEqual((await yours.held(["music"], 45)).map(x => x.title), ["a"]);
  assert.equal(await yours.held(["music", "podcast"], 45), null, "another kind not listed");
  assert.deepEqual((await yours.some(["music", "podcast"])).map(x => x.title), ["a"], "what is listed, whole or not");
  await yours.keep([song("a", 50)], { kinds: ["music"], since: 0, whole: true });
  assert.equal((await yours.held(["music"], 0)).length, 1);
});
test("a list not read yet is waited for, a moment", async () => {
  const { yours, rows, hold } = await made();
  await yours.keep([song("a", 50)], { kinds: ["music"], whole: true });
  const kept = [...rows];
  const late = () => (rows.clear(), hold());
  let go = late();
  setTimeout(() => (kept.forEach(([k, v]) => rows.set(k, v)), go()), 10);
  assert.deepEqual((await yours.held(["music"])).map(x => x.title), ["a"], "its rows came");
  go = late();
  assert.equal(await yours.held(["music"]), null, "control: they did not: the places are read");
  go();
});
test("dropped only where it was removed; nothing written when nothing differs", async () => {
  const { yours, writes } = await made();
  const all = [song("a", 50), there("b", 60, "S1"), there("c", 70, "S2")];
  await yours.keep(all, { kinds: ["music"], whole: true });
  const n = writes.length;
  await yours.keep(all, { kinds: ["music"], whole: true });
  assert.equal(writes.length, n, "the same again writes nothing");
  await yours.keep([song("a", 50)], { kinds: ["music"], gone: e => e.board?.id === "S1" });
  assert.deepEqual((await yours.held(["music"])).map(x => x.title).sort(), ["a", "c"], "not found in S2: its item stays");
});
test("made, changed and removed here", async () => {
  const { yours } = await made();
  await yours.keep([], { kinds: ["music"], whole: true });
  await yours.note("did:me/a", song("a", 50));
  await yours.note("did:me/a", song("a", 50, { title: "renamed" }));
  assert.deepEqual((await yours.held(["music"])).map(x => x.title), ["renamed"]);
  await yours.note("did:me/a", null);
  assert.deepEqual(await yours.held(["music"]), []);
});
test("made here: listed before its write has gone through, and gone at once when removed", async () => {
  const { yours, hold } = await made();
  await yours.keep([song("a", 50)], { kinds: ["music"], whole: true });
  const go = hold();
  const saved = yours.note("did:me/b", song("b", 60));
  const removed = yours.note("did:me/a", null);
  assert.deepEqual((await yours.held(["music"])).map(x => x.title), ["b"]);
  go();
  await Promise.all([saved, removed]);
  assert.deepEqual((await yours.held(["music"])).map(x => x.title), ["b"]);
});
test("a table not read yet writes nothing; an item too big for a row is listed cut: no cover, then a short text", async () => {
  const unread = await made("unknown");
  await unread.yours.keep([song("a", 50)], { kinds: ["music"], whole: true });
  assert.equal(unread.writes.length, 0);
  const { yours } = await made();
  const cover = { name: "a.mp3", preview: "p".repeat(12000), tags: { artist: "Nina Simone" } };
  await yours.keep([song("covered", 50, { body: "all of it", files: [cover] })], { kinds: ["music"], whole: true });
  const [c] = await yours.held(["music"]);
  assert.deepEqual([c.cut, c.body, c.files], [true, "all of it", [{ name: "a.mp3", tags: cover.tags }]], "without its cover, its text whole");
  await yours.note("did:me/covered", null);
  await yours.keep([song("a", 50, { body: "x".repeat(9000) }), song("b", 51)], { kinds: ["music"], whole: true });
  assert.deepEqual((await yours.held(["music"])).map(x => [x.title, !!x.cut, x.body?.length ?? 0]), [["a", true, 500], ["b", false, 0]]);
});

test("the feed last shown: the newest kept, others' too; one not found stays, one gone leaves; the oldest go past the most kept", async () => {
  const { yours, rows, writes } = await made();
  const post = (id, at, by = "did:x") => ({ ref: `${by}/${id}`, kind: "music", title: id, body: "", at, by, files: [], meta: {} });
  await yours.home.saw([post("b", 60), post("a", 50, "did:y")], { kinds: ["music"] });
  assert.deepEqual((await yours.home.last(["music"])).map(e => [e.title, e.by]), [["b", "did:x"], ["a", "did:y"]]);
  assert.deepEqual(await yours.home.last(["video"]), []);
  const n = writes.length;
  await yours.home.saw([post("b", 60)], { kinds: ["music"] });
  assert.equal(writes.length, n, "a not found: it stays, nothing written");
  await yours.home.saw([post("c", 70)], { kinds: ["music"], gone: e => e.title === "b" });
  assert.deepEqual((await yours.home.last(["music"])).map(e => e.title), ["c", "a"]);
  await yours.home.saw(Array.from({ length: 50 }, (_, i) => post(`n${i}`, 100 + i)), { kinds: ["music"] });
  const kept = await yours.home.last(["music"]);
  assert.deepEqual([kept.length, kept[0].title, kept.at(-1).title, rows.size], [40, "n49", "n10", 40]);
});
