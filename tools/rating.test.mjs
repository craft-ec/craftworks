// CONTENT RATINGS (`kinds.RATINGS`): kept as tags, `nsfw` for both, so a page from before 12-31 hides both; the rule of who sees what.
import test from "node:test";
import assert from "node:assert/strict";
import { start as kindsOf } from "../packages/kinds.js";
globalThis.addEventListener ??= () => {};
const { start: feedPart } = await import("../packages/items-feed.js");
const K = await kindsOf();
const it = (tags, by = "did:a") => ({ by, meta: { tags } });

test("what was marked before is Adult, and a mature one carries both tags", () => {
  assert.equal(K.ratingOf(it(["nsfw", "x"])), "adult");
  assert.deepEqual(K.rated("mature", ["x"]), ["nsfw", "nsfw-mature", "x"]);
  assert.equal(K.ratingOf(K.rated("mature", ["x"])), "mature");
  assert.deepEqual(K.rated("adult", ["nsfw", "nsfw-mature", "x"]), ["nsfw", "x"]);
  for (const none of [it(["mature"]), it(["nsfw-mature"]), it("nsfw"), {}, null]) assert.equal(K.ratingOf(none), null);
});
test("a rating is no word, and never the tag left out of twenty", () => {
  assert.deepEqual(K.wordTags(it(["nsfw", "nsfw-mature", "x"])), ["x"]);
  const many = Array.from({ length: 20 }, (_, i) => `t${i}`);
  assert.equal(K.rated("mature", many).length, 20);
  assert.equal(K.ratingOf(K.rated("mature", many)), "mature");
  assert.deepEqual(K.rated(null, ["x"]), ["x"]);
});
test("who is shown what", async () => {
  const prefs = new Map();
  let self = "did:me";
  const our = { kinds: K, moderators: { hidden: () => null }, edge: { prefs: async () => prefs }, me: async () => self, tagsOf: x => x.meta.tags };
  (await feedPart({ background() {} }))(new Proxy(our, { get: (o, k) => (k in o ? o[k] : () => {}) }));
  const [m, a, n] = [it(K.rated("mature", [])), it(K.rated("adult", [])), it(["x"])];
  const says = async () => { const r = await our.rule(); return [n, m, a].map(r); };
  assert.deepEqual(await says(), [null, null, "adult"]);
  prefs.set("mature", "hide"), prefs.set("nsfw", true);
  assert.deepEqual(await says(), [null, "mature", null]);
  prefs.delete("nsfw");
  assert.equal((await our.rule())({ ...a, by: "did:me" }), null);
  const hid = [];
  assert.deepEqual(await our.shownOf([n, m, a], {}, hid), [n]);
  assert.deepEqual(hid, [m, a]);
  self = null; // a visitor
  prefs.clear();
  assert.deepEqual(await says(), [null, null, "adult"]);
});
