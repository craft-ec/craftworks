// A CHANGE TO A ROW LOST TO THE NODE's OWN STEPS IS MADE AGAIN, and never over a later word on that row (`following`,
// packages/storage-merged.js). Run with no node and no page:   node --test tools/row-change-again.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { following } from "../packages/storage-merged.js";

// ONE WRITER's FEED, its rows as text, and who wrote the version each write goes over (`names`).
function feed(row = null) {
  const f = { row, over: "v1", last: new Map(), steps: 0, lose: 0, meanwhile: null };
  // (A step made: the change asked of the row as it is; `lose` of them answered as landed and gone, `meanwhile` run then.)
  f.step = make => {
    const v = make();
    f.steps += 1;
    if (f.lose > 0) return (f.lose -= 1), void f.meanwhile?.();
    f.row = v;
  };
  f.change = async fn => {
    const t = following([["k", fn]], f.last, "me", () => f.row);
    t.named(new Map([["k", f.over]]));
    const [[, make]] = t.rows;
    const go = () => (typeof make === "function" ? f.step(make) : f.step(() => make));
    go();
    return t.kept({ read: () => {}, namedBy: async () => new Map([["k", f.over]]), again: async () => go() });
  };
  return f;
}
const pub = on => now => JSON.stringify({ ...JSON.parse(now), pub: on });
const row = o => JSON.stringify(o);

test("lost to the node's re-key: made again on the row as re-keyed", async () => {
  const f = feed(row({ key: "old", pub: true }));
  (f.lose = 2), (f.meanwhile = () => (f.row = row({ key: `new${f.steps}`, pub: true })));
  assert.equal(await f.change(pub(false)), true);
  assert.deepEqual([JSON.parse(f.row), f.steps], [{ key: "new2", pub: false }, 3]);
});
test("a row this writer alone wrote, new here or not: its own newer version is no other's", async () => {
  for (const over of [undefined, "me01"]) {
    const f = feed(row({ pub: true }));
    f.over = over;
    (f.lose = 1), (f.meanwhile = () => (f.over = "me04"));
    assert.equal(await f.change(pub(false)), true);
    assert.equal(JSON.parse(f.row).pub, false);
  }
});
test("landed, and re-keyed on top before this page looked: kept as it is, no step more", async () => {
  const f = feed(row({ key: "old" }));
  const t = following([["k", pub(false)]], f.last, "me", () => f.row);
  t.named(new Map([["k", "v1"]]));
  f.step(t.rows[0][1]);
  f.row = row({ key: "new", pub: false });
  assert.equal(await t.kept({ read: () => {}, namedBy: async () => new Map(), again: () => assert.fail("written again") }), true);
});
test("never over a later choice made here", async () => {
  const f = feed(row({ pub: false }));
  (f.lose = 1), (f.meanwhile = () => (f.last.set("k", {}), (f.row = row({ pub: false, later: 1 }))));
  assert.equal(await f.change(pub(true)), false);
  assert.deepEqual([JSON.parse(f.row), f.steps], [{ pub: false, later: 1 }, 1]);
});
test("never over another device's version come since", async () => {
  const f = feed(row({ pub: false }));
  (f.lose = 1), (f.meanwhile = () => (f.over = "theirs"));
  assert.equal(await f.change(pub(true)), false);
  assert.equal(f.steps, 1);
});
test("a row taken out meanwhile is not brought back", async () => {
  const f = feed(row({ pub: false }));
  (f.lose = 1), (f.meanwhile = () => (f.row = null));
  assert.equal(await f.change(now => now ?? row({ pub: true })), false);
  assert.equal(f.row, null);
});
test("it gives up after four more, and a plain value is never written twice", async () => {
  const f = feed(row({ pub: true }));
  f.lose = 99;
  assert.equal(await f.change(pub(false)), false);
  assert.equal(f.steps, 5);
  const g = feed("a");
  g.lose = 1;
  assert.equal(await g.change("b"), false);
  assert.deepEqual([g.row, g.steps], ["a", 1]);
});
