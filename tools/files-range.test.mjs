// A FILM READ BY RANGE (`files.js` `range`, `generation`, `fetchState`): what is read ahead and then needed at once is ONE read
// of each piece, answered to both; only as many pieces as rebuild a part are asked, and a spare for each not there or late.
// 30 Dec, live: whoever joined a request found nothing, read a whole part again and stored its pieces "back"; films stopped.
//   node --test tools/files-range.test.mjs
// `FILES_JS`: another copy of the file (the negative control: 2b65deae's — all fail).
import test from "node:test";
import assert from "node:assert/strict";
import { part } from "./parts.mjs";

globalThis.addEventListener ??= () => {};
globalThis.dispatchEvent ??= () => true;
const FILES = process.env.FILES_JS ?? new URL("../packages/files.js", import.meta.url).href;
const wait = ms => new Promise(r => setTimeout(r, ms));
const hex = b => Buffer.from(b).toString("hex");
const bytes = h => new Uint8Array(Buffer.from(h, "hex"));
const [GEN, CHUNK] = [16, 4];

// A film of `gens` whole parts, each piece one the node answers in `ms`; `how(g, j)`: "gone", or how long it takes.
async function world(gens, how = () => 20) {
  const net = new Map(); // answered, not yet taken
  const asked = []; // `g.j`, as sent
  const puts = [];
  const gets = new Map();
  const plan = { size: gens * GEN * CHUNK, chunk: CHUNK, chunks: gens * GEN, gens };
  const chunk = i => new Uint8Array(CHUNK).fill(i % 251);
  const live = b => new Uint8Array([2, ...new Uint8Array(32), ...b]);
  // As the node's door is: whoever asks for what is on its way joins it, and all get the one answer.
  const get = (id, _what, { begun } = {}) => {
    const had = gets.get(id);
    if (had) return begun?.(), had;
    begun?.();
    const p = (async () => {
      const [, g, j] = id.split(".").map(Number);
      if (id[0] !== "p") return net.set(id, live([1])), { kind: "got", id };
      asked.push(`${g}.${j}`);
      const t = how(g, j);
      if (t === "gone") return await wait(5), { kind: "get-failed", id };
      await wait(t);
      net.set(id, live(chunk(g * GEN + j)));
      return { kind: "got", id };
    })().finally(() => gets.delete(id));
    gets.set(id, p);
    return p;
  };
  const core = {
    set_sealed_code() {}, set_piece_code() {},
    take_got: id => { const st = net.get(id); return net.delete(id), st ?? null; }, // (once, as the core does)
    file_root_id: () => "root", file_index_id: (_k, h) => `leaf ${h}`, file_fragment_id: (_k, g, j) => `p.${g}.${j}`,
    file_mint: () => new Uint8Array(1),
  };
  class FileDecoder {
    constructor(_k, _s, g) { (this.g = g), (this.has = new Set()), (this.no = new Set()); }
    static rounds = () => 3;
    k = () => GEN;
    rank = () => this.has.size;
    done = () => this.has.size >= GEN;
    missing = () => Array.from({ length: 24 }, (_, j) => j).filter(j => !this.has.has(j));
    not_there = () => [...this.no];
    none(j) { this.no.add(j); }
    add(j) { this.has.add(j); this.no.delete(j); }
    plain = () => Uint8Array.from(Array.from({ length: GEN }, (_, j) => [...chunk(this.g * GEN + j)]).flat());
  }
  const glue = {
    file_constants: () => JSON.stringify({ inlineMax: 1, gen: GEN, extra: 8 }),
    file_salt_parse: v => v,
    file_root: () => JSON.stringify({ plan, depth: 0, children: ["c"] }),
    file_leaf_of: g => [0, g],
    file_leaf: () => JSON.stringify(Array.from({ length: gens }, (_, g) => Array.from({ length: 24 }, (_, j) => [j, `${g}.${j}`]))),
    file_read_chunk: (_k, _s, _l, i, st) => (assert.equal(st[0], i % 251), chunk(i)),
    FileDecoder,
  };
  class Fault extends Error {
    constructor(kind, _w, o = {}) { super(o.message ?? kind); this.kind = kind; }
  }
  const mods = {
    node: { core, glue, hex, bytes, get, put: async () => (puts.push(1), {}), ask: async () => (puts.push(1), {}), idle: () => new Promise(() => {}) },
    storage: { table: async () => ({ rows: () => [], each: () => [], settled: Promise.resolve(), put: async () => {}, onChange: () => {} }) },
    space: { shared: () => false, tableOf: (_s, n) => n, mine: async () => [] },
    fault: { Fault, say: x => x.kind },
  };
  const ctx = {
    require: async n => mods[n] ?? (await part(n, ctx)) ?? {}, optional: async (_w, p, fb) => { try { return await (typeof p === "function" ? p() : p); } catch { return fb?.(); } },
    background: () => {}, log: () => {}, failed: () => {}, total: (_n, _f, f) => f,
    cache: (m, k, f) => (m.has(k) || m.set(k, f().catch(e => (m.delete(k), Promise.reject(e)))), m.get(k)),
  };
  const files = await (await import(FILES)).start(ctx);
  const ref = { key: "ab".repeat(32), root: "r1", size: plan.size, name: "film" };
  const size = GEN * CHUNK;
  const right = (b, from) => b.forEach((x, i) => assert.equal(x, Math.floor((from + i) / CHUNK) % 251));
  return { files, ref, asked, puts, part: size, right };
}
const once = asked => assert.equal(new Set(asked).size, asked.length, `asked twice: ${asked.filter((x, i) => asked.indexOf(x) !== i)}`);

test("read ahead, then needed at once: each piece asked once, 16 of a part's 24 and three at most beside them, none put back", async () => {
  const w = await world(2);
  const ahead = w.files.range(w.ref, 0, 2 * w.part);
  await wait(10);
  const now = await w.files.range(w.ref, 0, w.part, { urgent: true });
  w.right(now, 0);
  w.right(await ahead, 0);
  await wait(50);
  once(w.asked);
  assert.ok(w.asked.length <= 38, `${w.asked.length} asked`);
  assert.equal(w.puts.length, 0);
});
test("a few chunks alone, asked ahead and at once: both are answered, by one read", async () => {
  const w = await world(1);
  const [a, b] = await Promise.all([w.files.range(w.ref, 4, 8), w.files.range(w.ref, 4, 8, { urgent: true })]);
  (w.right(a, 4), w.right(b, 4));
  assert.deepEqual(w.asked, ["0.1", "0.2"]);
});
test("a piece that is not there, or silent: a spare is asked for each, and the part is read", async () => {
  const w = await world(1, (_g, j) => (j === 3 ? "gone" : j === 5 ? 9000 : 20));
  const t0 = Date.now();
  w.right(await w.files.range(w.ref, 0, w.part), 0);
  assert.ok(Date.now() - t0 < 3000);
  once(w.asked);
  assert.equal(w.asked.length, 18);
});
test("read ahead is not let go before it is needed, though many parts were needed since", async () => {
  const w = await world(18, () => 1);
  const read = (g, how) => w.files.range(w.ref, g * w.part, w.part, how);
  await read(17);
  for (let g = 0; g < 16; g++) await read(g, { urgent: true });
  await read(17, { urgent: true });
  once(w.asked);
});
