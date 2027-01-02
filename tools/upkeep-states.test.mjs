// WHERE EACH SPACE STANDS IS ASKED AT ONCE (`upkeep.tick`): never one space after another behind `node.idle`, whose cap is
// 30 s on a page still opening (12-28, live v493: 68 to 364 s from a login to the last space's word).
// Run with no node and no page:   node --test tools/upkeep-states.test.mjs
// NEGATIVE CONTROL: `UPKEEP_JS` = c9bc7ccd's packages/upkeep.js — both tests fail.
import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

globalThis.addEventListener = () => {};
globalThis.dispatchEvent = () => true;
const UPKEEP = process.env.UPKEEP_JS ? pathToFileURL(process.env.UPKEEP_JS).href : new URL("../packages/upkeep.js", import.meta.url).href;

// One tick over `spaces` on a node never idle (each `idle` takes its whole cap, 1/100 of its time here); `states`: id →
// what the space's state is, `hang`: one whose node never answers. The moves of the `group` machine, with their time.
async function tick(states, { hang = null, left = null } = {}) {
  const t0 = performance.now();
  const moves = [], unread = {};
  let run = null, busy = 0, most = 0;
  const nop = async () => {};
  const wait = ms => new Promise(r => setTimeout(r, ms / 100));
  const mods = {
    space: { account: { strict: async () => ({ id: "did:A" }) }, mine: { strict: async () => Object.keys(states).map(id => ({ id, name: id, kind: "server", governance: {}, tables: {} })) }, forget: nop },
    conversation: {
      accept: async () => [],
      reportReads: nop,
      observe: nop,
      selfState: async sp => {
        most = Math.max(most, ++busy);
        if (sp.id === hang) await wait(100000);
        await wait(300);
        busy--;
        return states[sp.id];
      },
    },
    roles: { of: async sp => ({ left: sp.id === left }) },
    keys: { writable: async () => true },
    auth: { check: async () => ({ member: "ab" }), identity: { upkeepStatus: async () => ({ upkeep: { decided: [] } }), upkeepMandate: async () => ({}), followNow: nop, callCounts: () => ({}), upkeepWatch: async () => ({}), carryForNode: nop, keysMoved: () => {} } },
    index: { health: nop },
    lifecycle: { job: (name, o) => ((run ??= o.run), { now: () => {} }), become: (m, key, event) => moves.push([key, event, (performance.now() - t0) * 100]), transition: nop, journal: async () => [], logOnce: () => {}, MACHINES: { group: { events: {} } } },
    node: { idle: (_, cap = 30000) => wait(cap), within: (p, ms, d) => Promise.race([p, wait(ms).then(() => d)]) },
    activity: { looked: async () => void (unread.at ??= (performance.now() - t0) * 100) },
    directory: { publish: nop },
    "blog-press": { publishDue: nop },
    items: { syncPublic: nop, settleAll: nop, settleLists: nop },
    storage: { listPublicTables: nop },
  };
  const ctx = { space: null, require: async n => mods[n] ?? {}, background: (n, p) => Promise.resolve(p).catch(() => {}), optional: (n, p, fb) => Promise.resolve(p).catch(fb), failed: () => {}, log: () => {} };
  const { start } = await import(`${UPKEEP}?${Math.random()}`);
  await start(ctx);
  await run();
  return { moves, unread: unread.at, most };
}
const ok = { placed: true, u: [] };

test("eight spaces on a page never idle: every one said within ten seconds, one asked at a time", async () => {
  const { moves, most } = await tick(Object.fromEntries("abcdefgh".split("").map(x => [x, ok])));
  const first = new Map();
  for (const [k, e, at] of moves) if (!first.has(k)) first.set(k, [e, at]);
  assert.equal(first.size, 8);
  for (const [k, [e, at]] of first) assert.ok(e === "held" && at < 10000, `${k}: ${e} at ${Math.round(at)} ms`);
  assert.equal(most, 1);
});

test("a space whose node does not answer holds up neither the others nor what is unread; one put out is never said not held", async () => {
  const { moves, unread } = await tick({ a: ok, slow: ok, b: ok, out: { placed: false }, c: { placed: true, u: ["x"] } }, { hang: "slow", left: "out" });
  const of = k => moves.filter(m => m[0] === k).map(m => m[1]);
  assert.deepEqual([of("a")[0], of("b")[0], of("c")[0], of("out")], ["held", "held", "unreadable", ["removed"]]);
  assert.ok(moves.find(m => m[0] === "c")[2] < 15000);
  assert.ok(unread < 30000, `unread looked at after ${Math.round(unread)} ms`);
});
