// CONTENT REPORTED: what stands of what moderators decided, which reports wait for one, and what each reporter is told.
import { test } from "node:test";
import assert from "node:assert/strict";
import { standing } from "../packages/moderators.js";
import { folded, stateOf, isContent } from "../packages/moderation-desk.js";

const [A, B] = ["A", "B"].map(x => `did:craftec:${x.repeat(44)}`);
const ref = `${B}/t0my9wbyqq5a`;
const row = (d, r = ref) => ({ key: `post:${r}`, value: JSON.stringify(d) });

test("the newest word of anybody who may is what stands; anything else is not read", () => {
  const s = (...tails) => standing(tails).get(ref);
  assert.equal(s({ did: A, first: true, rows: [row({ act: "hide", why: "hate", at: 1 })] }, { did: B, first: false, rows: [row({ act: "open", at: 2 })] }).act, "open");
  assert.equal(s({ did: A, first: true, rows: [row({ act: "hide", why: "hate", at: 3 })] }, { did: B, first: false, rows: [row({ act: "open", at: 2 })] }).act, "hide");
  assert.equal(s({ did: A, first: true, rows: [row({ act: "delete", at: 9 }), { key: `post:${ref}`, value: "not json" }, { key: ref, value: "{}" }, row({ act: "hide" })] }), undefined);
});

test("only the first one may write in another's name", () => {
  const as = (did, first) => standing([{ did, first, rows: [row({ act: "hide", why: "hate", at: 1, by: first ? B : A })] }]).get(ref).by;
  assert.equal(as(A, true), B);
  assert.equal(as(B, false), B);
});

test("what waits: undecided, reported again after it was left, or another look asked for after it was hidden", () => {
  const r = (id, at, more = {}) => ({ id, ref, at, r: id, why: "hate", ...more });
  const open = (rs, d) => folded(rs, () => d)[0].open;
  assert.equal(open([r("1", 1)], null), true);
  assert.equal(open([r("1", 1)], { act: "dismiss", at: 2 }), false);
  assert.equal(open([r("1", 1), r("2", 3)], { act: "dismiss", at: 2 }), true);
  assert.equal(open([r("1", 1), r("2", 3)], { act: "hide", at: 2 }), false);
  assert.equal(open([r("1", 1), r("2", 3, { look: true })], { act: "hide", at: 2 }), true);
  assert.equal(open([r("1", 1), r("2", 3, { look: true })], { act: "open", at: 4 }), false);
  // (One person's two reports count once.)
  assert.equal(folded([r("1", 1, { r: "x" }), r("2", 2, { r: "x" }), r("3", 2)], () => null)[0].n, 2);
});

test("what its reporter is told", () => {
  assert.equal(stateOf({ at: 5 }, null), "waiting");
  assert.equal(stateOf({ at: 5 }, { act: "hide", at: 6 }), "hidden");
  assert.equal(stateOf({ at: 5 }, { act: "hide", at: 4 }), "hidden");
  assert.equal(stateOf({ at: 5 }, { act: "dismiss", at: 6 }), "left");
  assert.equal(stateOf({ at: 5 }, { act: "dismiss", at: 4 }), "waiting");
  assert.equal(stateOf({ at: 5, look: true }, { act: "hide", at: 4 }), "waiting");
  assert.equal(stateOf({ at: 5, look: true }, { act: "open", at: 6 }), "back");
});

test("a report names one item, and nothing else", () => {
  const ok = { k: "content", id: "0123456789abcdef", ref, at: 1 };
  assert.ok(isContent(ok) && isContent({ ...ok, ref: `space:${"a".repeat(64)}/t0my9wbyqq5a` }));
  assert.ok(!isContent({ ...ok, ref: "javascript:alert(1)" }) && !isContent({ ...ok, at: "1" }) && !isContent(null));
});
