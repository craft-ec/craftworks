// YOUR ITEMS, ONE PRIVATE LIST (`packages/yours.js`): an answer only once it holds every item of the kinds asked; made to
// match the places read, dropping only what a place read shows gone; a write only where something differs.
//   node --test tools/yours-list.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
globalThis.addEventListener ??= () => {};
const { start } = await import(new URL("../packages/yours.js", import.meta.url));
async function made(state = "present") {
  const rows = new Map();
  const writes = [];
  const t = {
    rows: () => [...rows].map(([key, value]) => ({ key, value })),
    decided: async () => ({ s: state }),
    putRows: async list => (writes.push(list), list.forEach(([k, v]) => (v === null ? rows.delete(k) : rows.set(k, v)))),
  };
  const mods = { space: { account: async () => ({}) }, storage: { table: async () => t } };
  const yours = await start({ require: async n => mods[n], optional: (_w, p, fb) => p.catch(fb) });
  return { yours, rows, writes };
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
  await yours.keep([song("a", 50)], { kinds: ["music"], since: 0, whole: true });
  assert.equal((await yours.held(["music"], 0)).length, 1);
});
test("dropped only where its place was read; nothing written when nothing differs", async () => {
  const { yours, writes } = await made();
  const all = [song("a", 50), there("b", 60, "S1"), there("c", 70, "S2")];
  await yours.keep(all, { kinds: ["music"], whole: true });
  const n = writes.length;
  await yours.keep(all, { kinds: ["music"], whole: true });
  assert.equal(writes.length, n, "the same again writes nothing");
  await yours.keep([song("a", 50)], { kinds: ["music"], gone: e => e.board?.id === "S1" });
  assert.deepEqual((await yours.held(["music"])).map(x => x.title).sort(), ["a", "c"], "S2 was not read: its item stays");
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
test("a table not read yet writes nothing; an item too big for a row is listed without its text and pictures", async () => {
  const unread = await made("unknown");
  await unread.yours.keep([song("a", 50)], { kinds: ["music"], whole: true });
  assert.equal(unread.writes.length, 0);
  const { yours } = await made();
  const cover = [{ key: "f", tags: { artist: "A" }, preview: "p".repeat(12000) }];
  await yours.keep([song("a", 50, { body: "x".repeat(9000) }), song("b", 51), song("c", 52, { files: cover, meta: { album: "B" } })], { kinds: ["music"], whole: true });
  const [a, b, c] = await yours.held(["music"]);
  assert.deepEqual([a.title, a.cut, b.cut, c.cut, c.files, c.meta], ["a", true, undefined, true, [{ key: "f", tags: { artist: "A" } }], { album: "B" }]);
});
