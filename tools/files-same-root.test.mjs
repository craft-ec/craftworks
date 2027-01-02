// THE SAME FILE, THE SAME ROOT (`files.js` `store`): a fragment the network refused is replaced by a minted one, then
// asked once more; stored now, the index is the one every other upload of the file has.
// Run with no node and no page:   node --test tools/files-same-root.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { part } from "./parts.mjs";
import { createHash } from "node:crypto";

globalThis.addEventListener ??= () => {};
globalThis.dispatchEvent ??= () => true;
const FILES = process.env.FILES_JS ?? new URL("../packages/files.js", import.meta.url).href;
const sha = (...b) => createHash("sha256").update(Buffer.concat(b.map(x => Buffer.from(x)))).digest();
const hex = b => Buffer.from(b).toString("hex");
const [GEN, EXTRA, CHUNK, MOST] = [4, 2, 10, 12];

// One upload of `text`, in parts of 4 pieces and 2 more; `refuse(id, nth)`: the nth ask of that piece is refused.
// `kept`: the account's tables, for an upload that is remembered (`opts`: how it is put); `cut`: after that many asks nothing
// answers any more, as a page closed.
async function upload(text, refuse = () => false, { kept = null, opts = {}, cut = Infinity, slow = () => null } = {}) {
  const asks = new Map();
  let all = 0;
  const listed = [];
  const piece = (g, j) => [j, `${g}/${j}`, [], hex(sha(text, `${g}/${j}`))];
  const ask = async (_frames, want, what) => {
    if (++all > cut) return new Promise(() => {});
    const id = what.id;
    const nth = (asks.get(id) ?? 0) + 1;
    asks.set(id, nth);
    await slow(id);
    const x = refuse(id, nth) ? { kind: "refused" } : { kind: "put", key: id };
    return want(x) ? x : null;
  };
  const chunks = Math.ceil(text.length / CHUNK);
  const plan = { size: text.length, chunk: CHUNK, chunks, gens: Math.ceil(chunks / GEN) };
  const k = g => Math.min(GEN, chunks - g * GEN);
  const core = {
    set_sealed_code() {}, set_piece_code() {},
    file_encode: (_key, _size, g) => Array.from({ length: k(g) + EXTRA }, (_, j) => piece(g, j)),
    file_mint: (_key, _size, g, _plain, j) => piece(g, j),
    file_index: (_key, _size, stored) => (listed.push(JSON.parse(stored)), { puts: [["leaf", []], ["root", []]], root: hex(sha(stored)) }),
  };
  class FileHasher {
    h = createHash("sha256");
    update(b) { this.h.update(b); }
    finish() { return this.h.digest(); }
  }
  const glue = {
    file_constants: () => JSON.stringify({ inlineMax: 1, gen: GEN, extra: EXTRA }),
    file_plan: () => JSON.stringify(plan),
    file_key: h => sha(h),
    file_store_next: (_size, g, stored, next) => (stored >= k(g) + EXTRA ? "done" : next < MOST ? next : stored >= k(g) ? "done" : "failed"),
    file_key_row_write: (id, v) => [`k/${id}`, v],
    file_key_row: () => null,
    file_ref: (id, _in, _key, root) => JSON.stringify({ id, root }),
    FileHasher,
  };
  // (The asks are told apart by the piece: `putOne` hands its frames on, so they carry the id here.)
  const framed = f => ((f[2] = { id: f[1] }), f);
  const { file_encode, file_mint, file_index } = core;
  core.file_encode = (...a) => file_encode(...a).map(framed);
  core.file_mint = (...a) => framed(file_mint(...a));
  core.file_index = (...a) => { const i = file_index(...a); return { ...i, puts: i.puts.map(p => [p[0], { id: p[0] }]) }; };
  const node = { core, glue, WAIT: { save: 90000 }, idle: () => new Promise(() => {}), ask: (frames, want) => ask(frames, want, frames), get: async () => null, hex, bytes: h => new Uint8Array(Buffer.from(h, "hex")) };
  const parts = {
    awake: { hold: () => () => {} },
    node, storage: { table: async name => kept.table(name) }, space: { shared: () => false }, "sealed-wasm": 0, "piece-wasm": 0,
    fault: { Fault: class extends Error { constructor(kind, _w, o = {}) { super(o.message ?? kind); } }, say: String, attempt: async (_s, _w, f) => { for (let n = 0; ; n++) try { return await f(n); } catch (e) { if (n > 3) throw e; } } },
  };
  const ctx = {
    require: async n => parts[n] ?? (await part(n, ctx)),
    cache: (m, k, make) => (m.has(k) || m.set(k, Promise.resolve().then(make).catch(e => (m.delete(k), Promise.reject(e)))), m.get(k)),
    optional: (_w, p, f) => (typeof p === "function" ? p() : p).catch(f), background: (_w, p) => p, total: (_w, _e, f) => f, log() {}, failed(_w, e) { throw e; },
  };
  const files = await (await import(FILES)).start(ctx);
  const put = files.put(new File([text], "film"), { public: true, bare: !kept, ...opts });
  if (cut < Infinity) return void (await Promise.race([put, new Promise(r => setTimeout(r, 2600))]), { asks }) ?? { asks, files };
  const ref = await put;
  return { root: ref.root, listed: listed[0].map(g => g.map(x => x[0])), asks, files };
}
const TEXT = "a film long enough for three parts, the last of them shorter than the others, as it nearly always is";

test("nothing refused: the first fragments listed, each asked once", async () => {
  const { listed, asks } = await upload(TEXT);
  assert.deepEqual(listed, [[0, 1, 2, 3, 4, 5], [0, 1, 2, 3, 4, 5], [0, 1, 2, 3]].slice(0, listed.length));
  assert.ok([...asks.values()].every(n => n === 1));
});

test("some refused at first, stored when asked again: the same root as every other upload", async () => {
  const { root } = await upload(TEXT);
  const late = await upload(TEXT, (id, nth) => nth === 1 && ["0/1", "0/5", "1/3"].includes(id));
  assert.ok(late.asks.has("0/6"), "a minted one took its place meanwhile");
  assert.equal(late.root, root);
});

test("a node that takes nothing for a while: the same pieces again, no others, and the same root", async () => {
  const { root } = await upload(TEXT);
  const late = await upload(TEXT, (id, nth) => id.startsWith("0/") && nth <= 2);
  assert.ok(![...late.asks.keys()].some(id => id.startsWith("0/") && Number(id.slice(2)) > 5), "no minted one");
  assert.equal(late.root, root);
});

test("refused for good: the minted ones stay listed, and the rest is not asked for again", async () => {
  const { root } = await upload(TEXT);
  const { listed, asks, root: other } = await upload(TEXT, id => id === "0/1");
  assert.notEqual(other, root);
  assert.deepEqual(listed[0], [0, 2, 3, 4, 5, 6]);
  assert.equal(asks.get("0/1"), 2);
});

// AN UPLOAD CUT OFF, and the same file again (the account's table `uploads`; a row of it holds 64 KiB).
function tables() {
  const all = new Map();
  let most = 0;
  const table = name => {
    if (!all.has(name)) all.set(name, new Map());
    const rows = all.get(name);
    return {
      settled: Promise.resolve(),
      rows: () => [...rows].map(([key, value]) => ({ key, value })),
      put: async (k, v) => {
        most = Math.max(most, v.length);
        if (v.length > 64 * 1024) throw new Error("refused: over 64 KiB");
        rows.set(k, v);
      },
      remove: async k => rows.delete(k),
      putRows: async l => l.forEach(([k, v]) => (v === null ? rows.delete(k) : rows.set(k, v))),
      onChange() {},
    };
  };
  return { table, most: () => most };
}
const LONG = "a longer film ".repeat(400); // (140 parts: in one row, well over 64 KiB with its hashes)

test("cut off, the same file again asks only for what was not stored", async t => {
  // (Remembered every 2 seconds: here a piece takes 50 ms.)
  let now = 1e12;
  t.mock.method(Date, "now", () => (now += 50));
  const kept = tables();
  const whole = [...(await upload(LONG)).asks.values()].length;
  const { asks: first } = await upload(LONG, undefined, { kept, cut: 700 });
  const { asks: rest, files } = await upload(LONG, undefined, { kept });
  assert.equal(first.size, 700);
  assert.ok(kept.most() < 64 * 1024, `the largest row: ${kept.most()}`);
  const twice = [...first.keys()].filter(k => rest.has(k)).length;
  assert.ok(twice < 60, `${twice} of the 700 were asked for again (${whole} in all)`);
  assert.ok(rest.size >= whole - 700);
  assert.deepEqual(await files.uploads(), []);
});

// PUBLISHED BEFORE ALL OF IT IS STORED: with one more than it needs in each part (6 pieces a part here, 4 needed), the reference
// is given out; the rest is asked for in the background, and its row stays until then.
const held = (...ids) => { const open = new Set(ids); const waits = new Map(); return { of: id => (open.has(id) ? new Promise(r => waits.set(id, [...(waits.get(id) ?? []), r])) : null), free: () => (open.clear(), [...waits.values()].flat().forEach(r => r())) }; };
const soon = (p, ms = 200) => Promise.race([p.then(() => true), new Promise(r => setTimeout(r, ms, false))]);

test("one slow piece in each part: given out without them, the same root, and its row gone once they are stored", async () => {
  const { root } = await upload(TEXT);
  const slow = held("0/1", "1/3", "2/0");
  const kept = tables();
  const up = await upload(TEXT, () => false, { kept, slow: slow.of });
  assert.equal(up.root, root);
  const row = () => kept.table("uploads").rows().find(r => !r.key.includes("/"));
  await new Promise(r => setTimeout(r, 20));
  assert.equal(JSON.parse(row().value).late.root, root);
  assert.deepEqual(await up.files.uploads(), [], "not listed as an upload under way");
  slow.free();
  await new Promise(r => setTimeout(r, 50));
  assert.equal(row(), undefined);
});

test("a part with no piece to spare is waited for", async () => {
  const slow = held("0/1", "0/2");
  const p = upload(TEXT, () => false, { kept: tables(), slow: slow.of });
  assert.equal(await soon(p), false);
  slow.free();
  assert.equal(await soon(p), true);
});

test("its index not stored: not given out", async () => {
  const slow = held("0/1", "leaf");
  const p = upload(TEXT, () => false, { kept: tables(), slow: slow.of });
  assert.equal(await soon(p), false);
  slow.free();
  assert.equal(await soon(p), true);
});

test("a draft's, posted with a piece on its way: its row stays, no draft's any more; thrown away: gone", async () => {
  for (const posted of [true, false]) {
    const slow = held("0/1");
    const kept = tables();
    const { files } = await upload(TEXT, () => false, { kept, slow: slow.of, opts: { draft: "d1" } });
    await files.sent("d1", { posted });
    const rows = kept.table("uploads").rows().filter(r => !r.key.includes("/"));
    assert.equal(rows.length, posted ? 1 : 0);
    if (posted) assert.equal(JSON.parse(rows[0].value).draft, undefined);
    slow.free();
    await new Promise(r => setTimeout(r, 50));
    assert.equal(kept.table("uploads").rows().length, 0);
  }
});
