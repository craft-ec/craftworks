// WHETHER A FILE IS STILL THERE, and what is gone put back (`files-mend`): a place is told from a few reads, a piece counts as
// gone only when asked for three times, what too few are left of is said so, and a silent node says nothing of any.
// Run with no node and no page:   node --test tools/files-mend.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { start } from "../packages/files-mend.js";

const [GEN, EXTRA, CHUNK, GENS] = [4, 2, 10, 20];
const real = globalThis.setTimeout;
globalThis.setTimeout = (f, _ms, ...a) => real(f, 0, ...a);
// A file of GENS places; `gone`: the ids its network lacks; `late(id, nth)`: not there this time; `dark`: no answer.
async function one({ gone = new Set(), late = () => false, dark = new Set(), open = null, b = "bb" } = {}) {
  const asked = new Map();
  const minted = [];
  const silent = { has: id => dark.has(id) };
  const our = {
    core: { file_fragment_id: (_k, g, j) => `${g}/${j}`, file_mint: (_k, _s, g, plain, j) => (assert.equal(plain, `plain ${g}`), `${g}/${j}`) },
    glue: { FileDecoder: class { got = new Set(); constructor(_k, _s, g) { this.g = g; } add(j) { return this.got.add(j), "ok"; } done() { return this.got.size >= GEN; } plain() { return `plain ${this.g}`; } }, file_plan: () => JSON.stringify({ chunks: GENS * GEN, gens: GENS }), file_key: h => h, FileHasher: class { h = createHash("sha256"); update(x) { this.h.update(x); } finish() { return this.h.digest(); } } },
    storage: {}, silent, GEN, EXTRA, SLICE: 7,
    places: async () => [{ key: "kk", name: "film", b }],
    open: open ?? (async () => ({
      key: "K", plan: { size: GENS * GEN * CHUNK, chunk: CHUNK, chunks: GENS * GEN, gens: GENS },
      listed: async g => Array.from({ length: GEN + EXTRA }, (_, j) => [j, `h${g}/${j}`]),
    })),
    fetchState: async id => {
      const n = (asked.get(id) ?? 0) + 1;
      asked.set(id, n);
      return gone.has(id) || dark.has(id) || late(id, n) ? null : id;
    },
    putOne: async id => (minted.push(id), gone.delete(id), true),
    hex: x => Buffer.from(x).toString("hex"), bytes: h => Buffer.from(h, "hex"),
  };
  const ctx = { log() {}, optional: (_w, p, or) => Promise.resolve().then(p).catch(() => or()) };
  return { ...(await start(ctx))(our), asked, minted, gone };
}
const ids = (g, js) => js.map(j => `${g}/${j}`);
const all = f => new Set(Array.from({ length: GENS }, (_, g) => f(g)).flat());

test("a file that is there: a few reads say so", async () => {
  const f = await one();
  assert.equal((await f.look({ root: "r" })).s, "whole");
  assert.ok(f.asked.size <= 8, `${f.asked.size} read`);
});
test("one read not answered with it is not a loss", async () => {
  const f = await one({ late: (_id, n) => n < 3 });
  assert.equal((await f.look({ root: "r" })).s, "whole");
  const got = await f.mend({ root: "r" });
  assert.deepEqual([got.s, got.back], ["whole", 0]);
});
test("pieces gone, enough left: each is put back", async () => {
  const gone = all(g => ids(g, [1, 5]));
  const f = await one({ gone });
  assert.ok(["thin", "whole"].includes((await f.look({ root: "r" })).s));
  const got = await f.mend({ root: "r" });
  assert.deepEqual([got.s, got.back, f.gone.size], ["whole", 2 * GENS, 0]);
  assert.equal((await f.mend({ root: "r" })).back, 0);
});
test("too little left in some places: said, the others mended, what is there told", async () => {
  const gone = new Set([...ids(3, [0, 1, 2]), ...ids(4, [0])]);
  const f = await one({ gone });
  const got = await f.mend({ root: "r" });
  assert.deepEqual([got.s, got.lost, got.back], ["part", 1, 1]);
  assert.deepEqual(got.from.stored[3].map(x => x[0]), [3, 4, 5]);
  assert.equal(got.from.stored[4].length, GEN + EXTRA);
});
test("all of it gone: known without asking for every piece", async () => {
  const f = await one({ gone: all(g => ids(g, [0, 1, 2, 3, 4, 5])) });
  assert.equal((await f.look({ root: "r" })).s, "gone");
  const got = await f.mend({ root: "r" });
  assert.notEqual(got.s, "whole");
  assert.equal(got.back, 0);
});
test("a silent node says nothing of it", async () => {
  const f = await one({ dark: all(g => ids(g, [0, 1, 2, 3, 4, 5])) });
  assert.equal((await f.look({ root: "r" })).s, "unknown");
  assert.equal((await f.mend({ root: "r" })).s, "unknown");
  const g = await one({ open: async () => { throw Object.assign(new Error("x"), { kind: "gone" }); } });
  assert.equal((await g.look({ root: "r" })).s, "gone");
});
test("no burn hash known: nothing made up is put", async () => {
  const f = await one({ gone: new Set(["2/2"]), b: null });
  assert.deepEqual([(await f.mend({ root: "r" })).s, f.minted.length], ["unknown", 0]);
});
test("whether it is the file: to the last byte", async () => {
  const f = await one();
  const h = createHash("sha256").update("the same film").digest("hex");
  assert.equal(await f.isFile({ size: 13, h }, new File(["the same film"], "a")), true);
  assert.equal(await f.isFile({ size: 13, h }, new File(["the same filn"], "a")), false);
  assert.equal(await f.isFile({ size: 13, key: h }, new File(["the same film"], "a"), { public: true }), true);
});
