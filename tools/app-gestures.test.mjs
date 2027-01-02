// A FRAMED APP WRITES ONLY ON THE PERSON's CLICK (`apphost.gestures`), and a file chosen in the browser's picker is that click still.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
const { gestures } = await import(`data:text/javascript;base64,${readFileSync(new URL("../packages/apphost.js", import.meta.url)).toString("base64")}`);
const MIN = 60000;
function page() {
  const t = { now: 1e9, active: false };
  const g = gestures(() => {}, { active: () => t.active, now: () => t.now });
  const click = f => ((t.active = true), f(), (t.active = false));
  const may = () => { try { g.gesture("x"); return true; } catch (e) { assert.equal(e.kind, "refused"); return false; } };
  return { t, g, click, may };
}
test("no click, no write; one click: 16 writes, for 2 minutes", () => {
  const { t, g, click, may } = page();
  assert.equal(may(), false);
  click(g.clicked);
  assert.equal(Array.from({ length: 20 }, may).filter(Boolean).length, 16);
  click(g.clicked);
  t.now += 2 * MIN + 1;
  assert.equal(may(), false);
});
test("a file chosen after 8 minutes in the picker, read for 9: written, and still 16 writes of it", () => {
  const { t, g, click, may } = page();
  click(g.clicked); // (the press; the browser takes it away as the picker opens)
  t.now += 90;
  g.picking();
  may();
  t.now += 8 * MIN;
  assert.equal(may(), false, "the picker open: nothing");
  g.picked();
  t.now += 9 * MIN;
  assert.equal(Array.from({ length: 20 }, may).filter(Boolean).length, 15);
});
test("an app that says a file was chosen gets nothing by it: with no click, twice for one, or an hour later", () => {
  const { t, g, click, may } = page();
  g.picking(), g.picked();
  assert.equal(may(), false);
  click(g.clicked);
  t.now += 2 * MIN + 1;
  g.picking(), g.picked();
  assert.equal(may(), false);
  click(g.picking);
  g.picked();
  t.now += 11 * MIN;
  g.picked();
  assert.equal(may(), false);
  click(g.picking);
  t.now += 61 * MIN;
  g.picked();
  assert.equal(may(), false);
});
test("the time the host takes to answer a write doesn't count; an hour after the click it is over", async () => {
  const { t, g, click, may } = page();
  click(g.clicked);
  await g.during(true, async () => void (t.now += 5 * MIN));
  assert.equal(may(), true);
  await g.during(true, async () => void (t.now += 60 * MIN));
  assert.equal(may(), false);
});
