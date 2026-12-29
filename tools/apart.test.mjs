// PEOPLE ONE FOLLOWS AND STRANGERS, APART: a thread's comments (`comments.apart`) and an item's votes (`near`, `items`).
// Run with no node and no page:   node --test tools/apart.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
const { apart } = await import(new URL("../packages/comments.js", import.meta.url).href);
const c = (by, ...replies) => ({ by, replies });
const knows = (...ds) => c => ds.includes(c.by);
const who = cs => cs.map(x => x.by);

test("those one follows first, each part in the order it had", () => {
  const [near, far] = apart([c("x"), c("ann"), c("y"), c("bo")], knows("ann", "bo"));
  assert.deepEqual([who(near), who(far)], [["ann", "bo"], ["x", "y"]]);
});
test("a stranger's thread someone near answered stays whole, among the near ones", () => {
  const [near, far] = apart([c("x", c("y", c("ann"))), c("z")], knows("ann"));
  assert.deepEqual([who(near), who(far)], [["x"], ["z"]]);
  assert.equal(near[0].replies[0].replies[0].by, "ann");
});
test("nobody near, or nobody else: one part is empty", () => {
  assert.deepEqual(apart([c("x")], knows()).map(who), [[], ["x"]]);
  assert.deepEqual(apart([c("ann")], knows("ann")).map(who), [["ann"], []]);
  assert.deepEqual(apart([], knows("ann")), [[], []]);
});
