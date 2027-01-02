// A LIST THIS NODE HOLDS AS IT WAS BEFORE IT WAS OFF (`packages/bags.js`, `newest`): put once, empty, 30 s after it was
// read; what came is told to who follows it. Not one that was not there, not twice; again once the node was away.
// Run with no node and no page:   node --test tools/list-after-off.test.mjs
import test, { mock } from "node:test";
import assert from "node:assert/strict";
const mod = await import("../packages/bags.js");
const hex = b => Buffer.from(b).toString("hex");

async function page({ there = true, behind = true } = {}) {
  const away = [], puts = [], told = [], state = { here: ["old"], fresh: false };
  globalThis.addEventListener = (e, f) => e === "craftworks:node-back" && away.push(f);
  const node = {
    core: {
      bag_add: (_c, a, payload) => [hex(a), { payload }, null],
      bag_payloads: () => state.here,
      frames_follow: () => [null, []],
    },
    glue: { CraftworksCore: { bag_id: (_c, a) => hex(a), id_name: b => hex(b), inbox_address: b => b } },
    WAIT: { hint: 20, answer: 50, save: 50 },
    ask: async f => (puts.push(f.payload.length), behind && (state.here = ["old", "new"]), { kind: "put" }),
    within: p => p,
    contract: async id => ({ kind: there ? "got" : "get-failed", id }),
    changed: () => {},
    bytes: h => Uint8Array.from(Buffer.from(h, "hex")),
    setCopies: () => {},
    idle: async () => {},
    tellFollowers: id => told.push(id),
  };
  const ctx = { require: async n => (n === "node" ? node : new Uint8Array(1)), optional: (_w, p, or) => Promise.resolve(typeof p === "function" ? p() : p).catch(or), background: (_w, p) => void p, log: () => {}, failed: () => {}, every: (_el, ms, f) => setInterval(f, ms) };
  return { bags: await mod.start(ctx), puts, told, away: () => away.forEach(f => f()) };
}
const pass = async ms => { mock.timers.tick(ms); for (let i = 0; i < 60; i++) await Promise.resolve(); };
const A = new Uint8Array(32).fill(7), B = new Uint8Array(32).fill(8);

test("put once, empty, and its followers told", async () => {
  mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  const p = await page();
  await p.bags.read(A, "a list", { newest: true });
  await p.bags.read(A, "a list", { newest: true });
  await pass(29e3);
  assert.deepEqual(p.puts, []);
  await pass(2e3);
  assert.deepEqual(p.puts, [0]);
  assert.deepEqual(p.told, [hex(A)]);
  await pass(20e3); await pass(30e3); await pass(30e3);
  assert.equal(p.puts.length, 1);
  p.away();
  await pass(31e3);
  assert.equal(p.puts.length, 2);
  assert.equal(p.told.length, 1); // (nothing new came)
  await p.bags.read(B, "another list", { newest: true });
  await pass(2e3); // (the node long there: at once)
  assert.equal(p.puts.length, 3);
  // (The computer slept ten minutes: no timer ran, and the clock went on.)
  await pass(90e3);
  assert.equal(p.puts.length, 3);
  mock.timers.setTime(Date.now() + 600e3);
  await pass(31e3); await pass(31e3);
  assert.equal(p.puts.length, 5); // (both lists, once)
  mock.timers.reset();
});
test("not one that is not there, nor one read without `newest`", async () => {
  mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  const p = await page({ there: false });
  await p.bags.read(A, "a list", { newest: true });
  const q = await page();
  await q.bags.read(B, "a list");
  await pass(60e3);
  assert.deepEqual([p.puts, q.puts], [[], []]);
  mock.timers.reset();
});
