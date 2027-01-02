// WHAT A WAIT SAYS (`packages/step-words.js`): a question to the node in a person's words, never an id or a table's name of ours,
// and the page's own housekeeping said as nothing.      node --test tools/step-words.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
const w = await (await import(new URL("../packages/step-words.js", import.meta.url))).start();
const SPACE = "0123456789abcdef";

test("a table by what it holds, a space as this one or another", () => {
  assert.equal(w.asked("reading x0123456789ab-posts", { space: SPACE }), "this space's posts");
  assert.equal(w.asked("reading x0123456789ab-posts", { space: null }), "another space's posts");
  assert.equal(w.asked("reading spaces"), "your list of spaces");
  assert.equal(w.asked("reading tables's tree"), "the index of the lists");
  assert.equal(w.asked("saving to pins"), "to keep your pins and preferences");
});
test("a public list by its month", () => assert.equal(w.asked("the bag of discover:text:2026-12"), "the public list of December 2026"));
test("the page's own housekeeping is never what a person waits for", () => {
  for (const q of ["reporting health", "reading moves-20270102's tree", "saving to moves-20270102", "getting the newest"]) assert.equal(w.asked(q), null, q);
});
test("a question with no words is told from housekeeping", () => assert.equal(w.asked("zzz qqq"), undefined));
test("no id reaches a person", () => {
  for (const q of ["reading x0123456789ab-posts", "the key of “x0123456789ab-channels”", "the bag of vouches for did:craftec:BMMsuFm8"]) assert.doesNotMatch(w.asked(q), /0123456789ab|did:/, q);
});
test("a part of the app by what it is for", () => {
  assert.equal(w.part("mediabunny-ac3"), "the Dolby sound reader");
  assert.equal(w.part("foo-bar-wasm"), "“foo bar”");
});
