// AN ITEM'S WRITE RULE, stored and changed after (`audience`): a rule with any choice is kept, "anyone" included (10-11,
// measured on fx: dropped as "the default", a public form followed its maker's own policy and refused every answer); one
// changed later keeps what held before beside it, so what was written then stays (12-29: comments turned off).
import test from "node:test";
import assert from "node:assert/strict";
const A = await import(process.env.AUDIENCE_JS ?? new URL("../packages/audience.js", import.meta.url));

test("a rule is stored, \"anyone\" too; none stores nothing", () => {
  assert.deepEqual(A.withWrite({ fields: 1 }, { comment: "anyone" }), { fields: 1, write: { comment: "anyone" } });
  assert.deepEqual(A.withWrite({ fields: 1 }, null), { fields: 1 });
});
test("changed: the new one, and the old one until then", () => {
  const off = A.rewrite({ fields: 1, write: { comment: "anyone", vote: "anyone" } }, { comment: "nobody", vote: "anyone" }, 100);
  assert.deepEqual(off, { fields: 1, write: { comment: "nobody", vote: "anyone" }, writeWas: [{ until: 100, write: { comment: "anyone", vote: "anyone" } }] });
  const on = A.rewrite(off, { comment: "anyone", vote: "anyone" }, 200);
  assert.deepEqual(on.writeWas.map(x => [x.until, x.write.comment]), [[100, "anyone"], [200, "nobody"]]);
});
test("one with no rule of its own: that it had none is kept (its place's rule held)", () => {
  assert.deepEqual(A.rewrite({}, { comment: "nobody" }, 5), { write: { comment: "nobody" }, writeWas: [{ until: 5, write: null }] });
  assert.deepEqual(A.rewrite({ write: { comment: "nobody" } }, null, 5), { writeWas: [{ until: 5, write: { comment: "nobody" } }] });
});
test("not changed: nothing more is kept; only the last six are", () => {
  assert.deepEqual(A.rewrite({ write: { vote: "friends" } }, { vote: "friends" }, 5), { write: { vote: "friends" } });
  let m = {};
  for (let i = 1; i <= 9; i++) m = A.rewrite(m, { comment: i % 2 ? "nobody" : "anyone" }, i);
  assert.deepEqual(m.writeWas.map(x => x.until), [4, 5, 6, 7, 8, 9]);
});
