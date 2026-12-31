// A TABLE THAT WAS MADE AND ISN'T FOUND is not written over at once; one never made is written at once (`goneGuard`, packages/storage-writers.js; on
// nodes: tools/release-probes/k186-written-past.mjs). Run with no node and no page:   node --test tools/storage-gone.test.mjs
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { start } from "../packages/storage-writers.js";
import { start as faults } from "../packages/fault.js";

globalThis.addEventListener ??= () => {};
const HOUR = 3600e3;
mock.timers.enable({ apis: ["Date"], now: 1e12 });
let marks = null; // (the account's directory: it outlives a page)
async function guard(o = {}) {
  const ctx = { optional: (_, p, f) => Promise.resolve(p).catch(f), background: (_, p) => p, require: async () => ({}), total: (_a, _b, f) => f, log() {}, failed() {} };
  const { Fault } = await faults({ ...ctx, report() {}, on() {} });
  const our = { Fault, upkeepMark: async () => marks, setUpkeepMark: async (_, v) => void (marks = v), space: {}, core: {}, glue: {}, Core: {}, feed: {}, nodeDoor: {} };
  (await start(ctx))(our);
  return our.goneGuard({ app: "t", idHex: "aa", listed: false, alone: false, ...o });
}
const held = p => assert.rejects(p, e => e.kind === "not-yet" && /not written over/.test(e.message));

test("never made: written at once, also when its page signed a few steps no node took, and was loaded again", async () => {
  marks = null;
  const g = await guard();
  g.read(true);
  await g.check();
  await g.check(3);
  assert.equal(marks, null);
});
test("listed, or signed many steps: held for an hour, over a reload; then written", async () => {
  for (const [o, step] of [[{ listed: true }, 0], [{ listed: async () => true }, 2], [{}, 9]]) {
    marks = null;
    let g = await guard(o);
    g.read(true);
    await held(g.check(step));
    mock.timers.tick(HOUR / 2);
    g = await guard(o);
    g.read(true);
    await held(g.check(step));
    mock.timers.tick(HOUR / 2 + 1);
    await g.check(step);
  }
});
test("found again: written; gone once more much later: an hour of its own", async () => {
  marks = null;
  const g = await guard({ listed: true });
  g.read(true);
  await held(g.check());
  await null;
  g.read(false);
  await g.check(5);
  await null;
  mock.timers.tick(1.5 * HOUR); // (found meanwhile: its mark went with it)
  g.read(true);
  await held(g.check());
});
test("steps this page itself saw fail as it made the table: written past at once", async () => {
  const g = await guard({ listed: false });
  g.read(true);
  g.failed(9);
  await g.check(9);
  await held(g.check(10));
});
test("an older copy put back in its place: the steps after it aren't written past", async () => {
  marks = null;
  const g = await guard({ listed: true });
  g.read(true);
  g.putBack();
  g.read(false);
  await held(g.check(4));
  mock.timers.tick(HOUR + 1);
  await g.check(4);
});
test("the directory's own: known to the page alone, nothing marked in it", async () => {
  marks = null;
  const g = await guard({ alone: true, listed: true });
  g.read(true);
  await held(g.check());
  assert.equal(marks, null);
});
