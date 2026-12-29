// THE SAME FILE, THE SAME ROOT (`files.js` `store`): a fragment the network refused is replaced by a minted one, then
// asked once more; stored now, the index is the one every other upload of the file has.
// Run with no node and no page:   node --test tools/files-same-root.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

globalThis.addEventListener ??= () => {};
globalThis.dispatchEvent ??= () => true;
const FILES = process.env.FILES_JS ?? new URL("../packages/files.js", import.meta.url).href;
const sha = (...b) => createHash("sha256").update(Buffer.concat(b.map(x => Buffer.from(x)))).digest();
const hex = b => Buffer.from(b).toString("hex");
const [GEN, EXTRA, CHUNK, MOST] = [4, 2, 10, 12];

// One upload of `text`, in parts of 4 pieces and 2 more; `refuse(id, nth)`: the nth ask of that piece is refused.
async function upload(text, refuse = () => false) {
  const asks = new Map();
  const listed = [];
  const piece = (g, j) => [j, `${g}/${j}`, [], hex(sha(text, `${g}/${j}`))];
  const ask = async (_frames, want, what) => {
    const id = what.id;
    const nth = (asks.get(id) ?? 0) + 1;
    asks.set(id, nth);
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
    file_ref: (id, _in, _key, root) => JSON.stringify({ id, root }),
    FileHasher,
  };
  // (The asks are told apart by the piece: `putOne` hands its frames on, so they carry the id here.)
  const framed = f => ((f[2] = { id: f[1] }), f);
  const { file_encode, file_mint, file_index } = core;
  core.file_encode = (...a) => file_encode(...a).map(framed);
  core.file_mint = (...a) => framed(file_mint(...a));
  core.file_index = (...a) => { const i = file_index(...a); return { ...i, puts: i.puts.map(p => [p[0], { id: p[0] }]) }; };
  const node = { core, glue, ask: (frames, want) => ask(frames, want, frames), get: async () => null, hex, bytes: h => new Uint8Array(Buffer.from(h, "hex")) };
  const parts = {
    node, storage: {}, space: { shared: () => false }, "sealed-wasm": 0, "piece-wasm": 0,
    fault: { Fault: Error, say: String },
  };
  const ctx = {
    require: async n => parts[n],
    optional: (_w, p, f) => p.catch(f), background: (_w, p) => p, total: (_w, _e, f) => f, log() {}, failed(_w, e) { throw e; },
  };
  const files = await (await import(FILES)).start(ctx);
  const ref = await files.put(new File([text], "film"), { public: true, bare: true });
  return { root: ref.root, listed: listed[0].map(g => g.map(x => x[0])), asks };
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

test("refused for good: the minted ones stay listed, and the rest is not asked for again", async () => {
  const { root } = await upload(TEXT);
  const { listed, asks, root: other } = await upload(TEXT, id => id === "0/1");
  assert.notEqual(other, root);
  assert.deepEqual(listed[0], [0, 2, 3, 4, 5, 6]);
  assert.equal(asks.get("0/1"), 2);
});
