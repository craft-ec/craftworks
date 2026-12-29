// A TAIL FULL BY BYTES BEFORE ITS ROWS ARE DUE (`packages/storage.js` `write`): 32 rows wait at most, 262,144 bytes at most.
// Saves with a small picture (9 KB and more a row) reach the bytes first. 12-25, private nodes, freenet 0.2.160 and 0.2.180:
// the 28th was refused, and every one after it, on a page opened later too. The tail is flushed and the step made again.
// Run with no node and no page:   node --test tools/storage-full.test.mjs
// `STORAGE_JS`: another copy of the file (the negative control: 83d67211's — all but the last test fail).
import test, { after } from "node:test";
import { part } from "./parts.mjs";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const load = async p => import(p.startsWith("file:") ? p : pathToFileURL(p).href);
globalThis.addEventListener ??= () => {};
globalThis.dispatchEvent ??= () => true;
globalThis.CustomEvent ??= class CustomEvent {
  constructor(type, init) {
    this.type = type;
    this.detail = init?.detail;
  }
};
globalThis.navigator ??= {};
const faultMod = await load(new URL("../packages/fault.js", import.meta.url).href);
const storageMod = await load(process.env.STORAGE_JS ?? new URL("../packages/storage.js", import.meta.url).href);

const FLUSH_AT = 32; // data::FLUSH_AT
const MAX = 262144; // tail::MAX_BODY
let seq = 1;
// THE TAIL: what waits in it and what its tree holds, as `data::Open` keeps them; `flushFails`: a flush the node refuses.
let [waiting, tree, next, flushes, flushFails] = [[], [], null, 0, false];
const size = rows => rows.reduce((n, [k, v]) => n + k.length + v.length, 0);
const step = then => ((next = then), { params: new Uint8Array(0), seq: seq + 1, valueHash: new Uint8Array(0) });
const prepare = rows => {
  if (rows.some(([, v]) => v.length > 65536)) throw new Error("the tail refuses that write: row x: over the tail's 65536-byte limit for one row");
  const over = rows.find(r => size(waiting) + size([r]) > MAX);
  if (over) throw new Error(`the tail refuses that write: row x: the tail's pending rows (${size(waiting)} bytes) and this one (${size([over])}) are over its ${MAX}-byte limit — flushed into its tree first`);
  // (Encoded, each row has its lengths beside it: some bytes the first bound does not count.)
  if (size([...waiting, ...rows]) + 8 * (waiting.length + rows.length) > MAX)
    throw `the tail refuses that write: ${rows.length > 1 ? `${rows.length} rows in one step:` : "row x: 1 operation(s) at step 23 —"} not a step the tail takes`; // (a string, as the core's errors are)
  return step(() => waiting.push(...rows));
};
const core = new Proxy(
  {
    tail_open: (_code, owner, label) => `t-${owner}-${label}`,
    tail_view: id => JSON.stringify({ kind: "tail", id, tail: { rows: [], seq } }),
    tail_raw: () => [],
    tail_root_log: () => [],
    tail_root: () => null,
    tail_next: () => seq + 1,
    tail_pending: () => waiting.length,
    tail_prepare: (_id, k, v) => prepare([[k, v]]),
    tail_prepare_rows: (_id, rows) => prepare(rows),
    tail_flush: () => {
      if (flushFails) throw new Error("the flush failed");
      return { puts: [], ...step(() => ((flushes += 1), tree.push(...waiting), (waiting = []))) };
    },
    tail_commit: () => ((seq += 1), next(), ["update", [`step ${seq}`]]),
  },
  { get: (o, k) => (k === "then" ? undefined : o[k] ?? (() => undefined)) },
);
const anything = new Proxy({}, { get: (o, k) => (k === "then" ? undefined : () => undefined) });
const node = {
  core,
  glue: new Proxy({ CraftworksCore: { id_name: () => "name", flush_at: () => FLUSH_AT, flush_due: n => n >= FLUSH_AT } }, { get: (o, k) => (k === "then" ? undefined : o[k] ?? (() => undefined)) }),
  ask: async (_frames, match) => {
    const said = { kind: "updated", key: "name" };
    assert.ok(match(said));
    return said;
  },
  listen: () => {},
  WAIT: { hint: 40, show: 80, ask: 1000, answer: 2000 },
  within: (p, ms, dflt = undefined) => Promise.race([p, new Promise(r => setTimeout(r, ms, dflt))]),
  contract: async id => ({ kind: "tail", id, tail: { rows: [], seq }, held: true }),
  onContract: () => () => {},
  changed: () => {},
  dataChanged: () => {},
  bytes: x => (x instanceof Uint8Array ? x : String(x)),
  hex: x => x,
};
const auth = { identity: { sign: async () => ({ signed: new Uint8Array(1) }), writing: async () => ({}), carryForNode: async () => {} } };
const access = { allowed: async () => true, key: async () => ({ key: "k" }), keyAt: async () => ({ epoch: 0, key: "k" }) };
const ctx = {
  log: () => {},
  failed: (w, e) => console.error(`failed: ${w}: ${e?.message ?? e}`),
  say: e => String(e?.message ?? e),
  background: (w, p) => Promise.resolve(p).catch(() => {}),
  optional: (w, f, fb) => Promise.resolve().then(() => (typeof f === "function" ? f() : f)).catch(() => (typeof fb === "function" ? fb() : fb)),
  total: (w, fb, f) => f,
  least: states => states[0],
  require: async name => {
    const p = await part(name, ctx);
    if (p) return p;
    if (name === "fault") return fault;
    if (name === "node") return node;
    if (name === "access") return access;
    if (name === "auth") return auth;
    if (name === "space") return { tables: { catalog: "catalog", members: "members", channel: "channel" }, account: Object.assign(async () => null, { strict: async () => null }) };
    if (name === "blocks") return { fetch: async () => {}, put: async () => {} };
    if (name === "feed-glue") return { default: async () => {} };
    if (name === "lifecycle") return { on: () => {}, transition: () => {}, state: () => undefined };
    return anything;
  },
};
const fault = await faultMod.start(ctx);
fault.reportTo(() => {});
const storage = await storageMod.start(ctx);

const dec = new TextDecoder();
const table = async (label, rows = []) => {
  [waiting, tree, flushes, flushFails] = [rows, [], 0, false];
  const t = await storage.log(label, "owner1");
  await t.settled;
  return t;
};
const held = () => [...tree, ...waiting].map(([k]) => (typeof k === "string" ? k : dec.decode(k)));
const names = (p, n) => Array.from({ length: n }, (_, i) => `${p}${i}`);
const pic = kb => "p".repeat(kb * 1024);

test("40 saves of 9 KB, one after another: each lands, once, in order", async () => {
  const t = await table("a");
  for (const k of names("s", 40)) await t.put(k, pic(9), false);
  assert.deepEqual(held(), names("s", 40));
  assert.equal(flushes, 1);
});

test("a tail a page left full: the next save lands, and nothing that waited is lost", async () => {
  const t = await table("b", names("old", 28).map(k => [k, pic(9)]));
  await t.put("new", pic(9), false);
  assert.deepEqual(held(), [...names("old", 28), "new"]);
});

test("full by its framing alone: flushed too", async () => {
  const t = await table("g", [...names("old", 27).map(k => [k, pic(9)]), ["last", "p".repeat(MAX - 27 * 9 * 1024 - 27 * 5 - 300)]]);
  await t.put("new", "p".repeat(200), false);
  assert.equal(flushes, 1);
  assert.equal(held().length, 29);
});

test("many rows in one step, each fitting and together not: all land, on a tail with rows and on an empty one", async () => {
  const t = await table("c", names("old", 20).map(k => [k, pic(9)]));
  await t.putRows(names("m", 12).map(k => [k, pic(9)]), false);
  assert.deepEqual(held(), [...names("old", 20), ...names("m", 12)]);
  const e = await table("d");
  await e.putRows(names("m", 31).map(k => [k, pic(20)]), false);
  assert.deepEqual(held(), names("m", 31));
});

test("a flush that fails: the save says so, and what waited still waits", async () => {
  const t = await table("e", names("old", 28).map(k => [k, pic(9)]));
  flushFails = true;
  await assert.rejects(t.put("new", pic(9), false), /the flush failed/);
  assert.deepEqual(held(), names("old", 28));
  flushFails = false;
  await t.put("new", pic(9), false);
  assert.deepEqual(held(), [...names("old", 28), "new"]);
});

test("a row no tail takes is refused at once, never flushed for", async () => {
  const t = await table("f", [["old", pic(1)]]);
  await assert.rejects(t.put("big", pic(70), false), /limit for one row/);
  assert.equal(flushes, 0);
});

// (A table's quiet flush is a page timer: the file ends with its tests.)
after(() => setTimeout(() => process.exit(process.exitCode ?? 0), 0));
