// A TREE BLOCK's RACE (`packages/blocks.js`): the block itself first; its group only when it is late or not there; and what
// is no longer needed not asked for. (12-29: ten asked for each one read kept a visitor's Home waiting for minutes.)
// Run with no node and no page:   node --test tools/blocks-race.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { start } from "../packages/blocks.js";

const HINT = 40;
const [TAIL, B, GROUP] = ["aa".repeat(32), "b0".repeat(32), ["c1", "c2", "c3", "c4"].map(x => x.repeat(32))];
// `answers`: contract → ms until it comes, or "missing" (answered not there, at once), or "silent". Any two of a group rebuild.
async function page(answers, hint = HINT) {
  const asked = [];
  const came = new Set();
  const get = (id, what, { urgent = false, wanted }) => {
    asked.push({ id, urgent, at: performance.now(), wanted });
    const a = answers[id] ?? "silent";
    if (a === "missing") return Promise.resolve({ kind: "get-failed", id });
    if (a === "silent") return new Promise(() => {});
    if (a === "late") return new Promise(r => setTimeout(() => r({ kind: "get-failed", id, waited: true }), HINT)); // (given up by the door)
    return new Promise(r => setTimeout(() => (came.add(id), r({ kind: "got", id, block: id })), a));
  };
  // (As the core does: a block's group is those of it not held yet, the block itself left out.)
  const core = { tail_group: (_, b) => GROUP.filter(g => g !== b && !came.has(g)), tail_rebuild: b => came.has(b) || GROUP.filter(g => came.has(g)).length >= 2, tail_keep_put: () => null };
  const mods = { fault: { Fault: Error }, node: { core, ask: null, get, WAIT: { hint }, bytes: x => x } };
  const blocks = await start({ require: async n => mods[n], log() {}, background: (_, p) => p });
  const t0 = performance.now();
  return { asked, read: (b = B) => blocks.fetch(TAIL, [b], "t"), took: () => performance.now() - t0, end: () => blocks.races()[0].end, ends: () => blocks.races().map(r => r.end) };
}

test("a block that comes is asked for alone, and first", async () => {
  const p = await page({ [B]: 5 });
  await p.read();
  await new Promise(r => setTimeout(r, HINT * 2));
  assert.deepEqual(p.asked.map(a => [a.id, a.urgent]), [[B, true]]);
  assert.equal(p.end(), "direct");
});
test("a late one is rebuilt from its group, asked once it is late, and then no longer wanted", async () => {
  const p = await page({ [GROUP[0]]: 5, [GROUP[1]]: 5 });
  await p.read();
  assert.ok(p.asked[1].at - p.asked[0].at >= HINT - 2);
  assert.equal(p.asked.length, 5);
  assert.ok(p.asked.slice(1).every(a => !a.urgent));
  assert.equal(p.end(), "rebuilt");
  assert.ok(p.asked.every(a => !a.wanted()));
});
test("one answered not there: its group at once", async () => {
  const p = await page({ [B]: "missing", [GROUP[2]]: 1, [GROUP[3]]: 1 });
  await p.read();
  assert.ok(p.took() < HINT);
  assert.equal(p.end(), "rebuilt");
});
test("lost, with too little of its group: said", async () => {
  const p = await page({ [B]: "missing", [GROUP[0]]: 1, [GROUP[1]]: "missing", [GROUP[2]]: "missing", [GROUP[3]]: "missing" });
  await assert.rejects(p.read(), /was not found by this node/);
});
test("not answered in time: said as that, never as not there", async () => {
  const p = await page({ [B]: "late", [GROUP[0]]: "missing", [GROUP[1]]: "late", [GROUP[2]]: "missing", [GROUP[3]]: "missing" });
  await assert.rejects(p.read(), /did not answer in time for 2 of the 5 pieces/);
});
test("a tree with a lost block on each level waits for the first alone", async () => {
  const p = await page({ [GROUP[0]]: 1, [GROUP[1]]: 1 });
  const levels = ["b1", "b2", "b3"].map(x => x.repeat(32));
  for (const b of levels) await p.read(b);
  assert.ok(p.took() < HINT * 2, `${Math.round(p.took())} ms`);
  assert.deepEqual(p.ends(), ["rebuilt", "rebuilt", "rebuilt"]);
});
// 12-29, a private space with pieces that never answer: the rest of the group was here, and the read waited 30 s.
test("enough of the group is here already, the block and the rest silent: rebuilt once it is late", async () => {
  const p = await page({ [GROUP[0]]: 1, [GROUP[1]]: 1 });
  await Promise.all([p.read(GROUP[0]), p.read(GROUP[1])]);
  await p.read();
  assert.ok(p.took() < HINT * 2, `${Math.round(p.took())} ms`);
  assert.equal(p.ends()[2], "rebuilt");
  assert.equal(p.asked.length, 3, "nothing more asked");
});
test("another read's answer completes the group of one that waits, both ways round", async () => {
  const p = await page({ [GROUP[0]]: 1, [GROUP[1]]: HINT * 3 });
  await p.read(GROUP[0]);
  const waits = p.read(); // (its own asks of the group join, or come before, the other read's)
  await p.read(GROUP[1]);
  await waits;
  assert.ok(p.took() < HINT * 4, `${Math.round(p.took())} ms`);
});
test("others' answers that were simply first do not make a tree one that needs its groups", async () => {
  const p = await page({ [B]: HINT / 2, [GROUP[0]]: 1, [GROUP[1]]: 1, ["b7".repeat(32)]: HINT / 2 });
  await Promise.all([B, GROUP[0], GROUP[1]].map(b => p.read(b)));
  const n = p.asked.length;
  await p.read("b7".repeat(32));
  assert.equal(p.asked.length, n + 1);
});
test("what is late goes by how long this node takes: soon on a fast one, WAIT.hint on a slow one", async () => {
  const some = ["d1", "d2", "d3", "d4"].map(x => x.repeat(32));
  const after = async (ms, last = ms) => {
    const p = await page({ ...Object.fromEntries(some.map((b, i) => [b, i ? ms : last])), [GROUP[0]]: 5, [GROUP[1]]: 5 }, 1000);
    for (const b of some) await p.read(b);
    const t = p.took();
    await p.read();
    return p.took() - t;
  };
  const [fast, slow, some_] = await Promise.all([after(5), after(400), after(5, 400)]);
  assert.ok(fast >= 390 && fast < 700, `fast: ${Math.round(fast)} ms`);
  assert.ok(slow >= 990, `slow: ${Math.round(slow)} ms`);
  assert.ok(some_ >= 990, `some of it here, the rest far: ${Math.round(some_)} ms`);
});
// 1-2, members on slow nodes: each of a list's 7 tries asked for the block and its whole group again, 30 s each.
test("a group that gave no answer rests: the block alone is asked again", async t => {
  const p = await page({ [B]: "late", ...Object.fromEntries(GROUP.map(g => [g, "late"])) });
  let now = 1e9;
  t.mock.method(Date, "now", () => now);
  const tries = [];
  for (let i = 0; i < 7; i++) {
    const n = p.asked.length;
    await assert.rejects(p.read(), /did not answer in time for 5 of the 5 pieces/);
    tries.push(p.asked.length - n);
    now += 32_000;
  }
  assert.deepEqual(tries, [5, 1, 5, 1, 1, 1, 5]);
});
test("one that rested is asked again once it has, and its answer counts", async t => {
  const answers = { [B]: "late", ...Object.fromEntries(GROUP.map(g => [g, "late"])) };
  const p = await page(answers);
  let now = 1e9;
  t.mock.method(Date, "now", () => now);
  await assert.rejects(p.read());
  Object.assign(answers, { [GROUP[0]]: 1, [GROUP[1]]: 1 });
  now += 61_000;
  await p.read();
  assert.equal(p.ends()[1], "rebuilt");
});
