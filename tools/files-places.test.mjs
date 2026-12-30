// WHERE A REFERENCE's FILE IS READ (`files.js` `judged`, `places`): a row of the space's table counts only if it is of the
// reference's content; a file read whole is checked against its hash, and the next place tried.
// Run with no node and no page:   node --test tools/files-places.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { part } from "./parts.mjs";
import { createHash } from "node:crypto";

globalThis.addEventListener ??= () => {};
globalThis.dispatchEvent ??= () => true;
const FILES = process.env.FILES_JS ?? new URL("../packages/files.js", import.meta.url).href;
const sha = (...b) => createHash("sha256").update(Buffer.concat(b.map(x => Buffer.from(x)))).digest();
const hex = b => Buffer.from(b).toString("hex");
const bytes = h => new Uint8Array(Buffer.from(h, "hex"));
const text = s => new TextEncoder().encode(s);
const SALTS = ["11", "22"].map(x => x.repeat(32));
const hashOf = s => hex(sha(text(s)));
const keyOf = (h, salt) => hex(sha(bytes(h), salt ? bytes(salt) : []));

// `each`: every writer's own rows; `merged`: the table's current ones. A file on the network: one part, its text.
async function world({ merged = [], each = merged, shared = true } = {}) {
  const net = new Map();
  const asked = [];
  const puts = [];
  const t = { rows: () => merged, each: () => each, settled: Promise.resolve(), put: async (k, v) => puts.push([k, JSON.parse(typeof v === "function" ? v(null) : v)]), onChange: () => {} };
  const id = (key, x) => `${hex(key)}/${x}`;
  const live = b => new Uint8Array([2, ...new Uint8Array(32), ...b]);
  const core = {
    set_sealed_code() {}, set_piece_code() {},
    take_got: i => (asked.push(i), net.get(i) ?? null),
    file_root_id: (k, r) => id(k, `root ${r}`),
    file_index_id: (k, h) => id(k, `leaf ${h}`),
    file_fragment_id: (k, g, j) => id(k, `part ${g} ${j}`),
  };
  class FileDecoder {
    static rounds = () => 1;
    k = () => 1;
    rank = () => (this.b ? 1 : 0);
    done = () => !!this.b;
    missing = () => (this.b ? [] : [0]);
    not_there = () => [];
    none() {}
    add(_j, b) { this.b = b; }
    plain = () => this.b;
  }
  class FileHasher {
    h = createHash("sha256");
    update(b) { this.h.update(b); }
    finish() { return this.h.digest(); }
  }
  const glue = {
    file_constants: () => JSON.stringify({ inlineMax: 1, gen: 16, extra: 1 }),
    file_salt_parse: v => v,
    file_key: (h, s) => sha(h, s),
    file_key_row: (k, v) => JSON.stringify({ ...JSON.parse(v), id: k.slice(2) }),
    file_key_row_write: (i, v) => [`k/${i}`, v],
    file_root: (_k, _r, b) => JSON.stringify({ plan: { size: b[0], chunk: 99, chunks: 1, gens: 1 }, depth: 0, children: ["c"] }),
    file_index_pieces: () => "[]",
    file_leaf_of: () => [0, 0],
    file_leaf: () => JSON.stringify([[[0, "x"]]]),
    FileDecoder, FileHasher,
  };
  class Fault extends Error {
    constructor(kind, _w, o = {}) { super(o.message ?? kind); this.kind = kind; }
  }
  const sp = { id: "s1" };
  const mods = {
    node: { core, glue, hex, bytes, get: async () => ({ kind: "none" }), idle: () => new Promise(() => {}) },
    storage: { table: async () => t },
    space: { shared: x => shared && !!x, tableOf: (_s, n) => n, mine: async () => [sp] },
    fault: { Fault, say: x => x.kind },
  };
  const ctx = {
    require: async n => mods[n] ?? (await part(n, ctx)) ?? {}, optional: async (_w, p, fb) => { try { return await p; } catch { return fb(); } },
    background: () => {}, log: () => {}, failed: () => {}, total: (_n, _f, f) => f,
    cache: (m, k, f) => (m.has(k) || m.set(k, f().catch(e => (m.delete(k), Promise.reject(e)))), m.get(k)),
  };
  const files = await (await import(FILES)).start(ctx);
  // A file of `s` stored under `key` with root `root`.
  const store = (key, root, s) => {
    const k = bytes(key);
    net.set(core.file_root_id(k, root), live([s.length]));
    net.set(core.file_index_id(k, "c"), live([1]));
    net.set(core.file_fragment_id(k, 0, 0), live(text(s)));
  };
  return { files, store, asked, puts, sp };
}
const row = (id, f) => ({ key: `k/${id}`, value: JSON.stringify(f) });
const saltRows = [{ key: "salt/0", value: SALTS[0] }, { key: "salt", value: JSON.stringify({ s: SALTS[1], n: 1 }) }];
const A = "the picture", B = "other words";
const [hA, hB] = [hashOf(A), hashOf(B)];
const ref = { id: "f", in: "s1", key: keyOf(hA, SALTS[0]), root: "r0", size: A.length, name: "a", type: "t" };
const first = row("f", { key: ref.key, root: "r0", h: hA, n: 0 });
const moved = row("f", { key: keyOf(hA, SALTS[1]), root: "r1", h: hA, n: 1 });
const other = row("f", { key: keyOf(hB, SALTS[1]), root: "r2", h: hB, n: 2 });

test("a file that got a new key is read at its new place, one place asked", async () => {
  const w = await world({ merged: [...saltRows, moved], each: [...saltRows, first, moved] });
  w.store(keyOf(hA, SALTS[1]), "r1", A);
  assert.equal(await (await w.files.get(ref)).text(), A);
  assert.equal(w.asked.filter(i => i.includes("root")).length, 1);
  assert.equal((await w.files.current(ref)).root, "r1");
});

test("a row of other content is passed over, for a reference with a hash and for one from before", async () => {
  for (const x of [ref, { ...ref, h: hA }]) {
    const w = await world({ merged: [...saltRows, other], each: [...saltRows, first, moved, other] });
    w.store(keyOf(hB, SALTS[1]), "r2", B);
    w.store(keyOf(hA, SALTS[1]), "r1", A);
    assert.equal(await (await w.files.get(x)).text(), A);
    assert.equal((await w.files.current(x)).root, "r1");
    await w.files.publicity([x], w.sp, true);
    assert.equal(w.puts[0][1].root, "r1", "what is written on names the same content");
  }
});

test("no row of its content: the reference's own place", async () => {
  const w = await world({ merged: [...saltRows, other] });
  w.store(ref.key, "r0", A);
  assert.equal(await (await w.files.get({ ...ref, h: hA })).text(), A);
});

test("bytes that are not the file's: the next place, then refused", async () => {
  const says = row("f", { key: keyOf(hA, SALTS[1]), root: "r3", h: hA, n: 1 });
  const w = await world({ merged: [...saltRows, says], each: [...saltRows, first, says] });
  w.store(keyOf(hA, SALTS[1]), "r3", B);
  await assert.rejects(w.files.get(ref), /not what was uploaded/);
  w.store(ref.key, "r0", A);
  assert.equal(await (await w.files.get(ref)).text(), A);
  assert.equal((await w.files.current(ref)).root, "r0", "the wrong place is not tried first again");
});

test("nothing to judge by (a file from another space): its row as it stands", async () => {
  const w = await world({ merged: [...saltRows, moved] });
  w.store(keyOf(hA, SALTS[1]), "r1", A);
  const from = { ...ref, key: keyOf(hA, "33".repeat(32)) };
  assert.equal(await (await w.files.get(from)).text(), A);
});

test("a person's own files, and a small file inside its reference", async () => {
  const w = await world({ merged: [moved], shared: false });
  w.store(keyOf(hA, SALTS[1]), "r1", A);
  assert.equal(await (await w.files.get({ ...ref, in: null })).text(), A);
  assert.equal(await (await w.files.get({ inline: btoa("hi"), size: 2, type: "t" })).text(), "hi");
});
