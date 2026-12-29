// MANY ROWS, FEW STEPS (`packages/storage.js` `write`, `putRows`): rows written together go out as many a step as the
// tail takes before its flush is due (`data::FLUSH_AT`), never one step a row. 12-23, upgrade gate on 67d5390: a login's
// 167 journal moves went out one step each (~0.4 s a step on fy: 63 s), past the unlock's 60 s bound; the page reloaded
// with its retirement unwritten. Run with no node and no page:   node --test tools/storage-rows.test.mjs
// `STORAGE_JS`: another copy of the file (the negative control: 67d5390's — no `putRows`; its rows put one by one,
// 167 steps — fails).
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

// THE CORE, as the real one counts: every step prepared (its rows), the tail's pending rows, a flush emptying them.
const FLUSH_AT = 32; // data::FLUSH_AT
const steps = []; // rows per step prepared
let pending = 0;
let preparing = 0;
let seq = 1;
let flushes = 0;
const prepared = n => ((preparing = n), { params: new Uint8Array(0), seq: seq + 1, valueHash: new Uint8Array(0) });
const core = new Proxy(
  {
    tail_open: (_code, owner, label) => `t-${owner}-${label}`,
    tail_view: id => JSON.stringify({ kind: "tail", id, tail: { rows: [], seq } }),
    tail_raw: () => [],
    tail_root_log: () => [],
    tail_root: () => null,
    tail_next: () => seq + 1,
    tail_pending: () => pending,
    tail_prepare: () => prepared(1),
    tail_prepare_rows: (_id, rows) => prepared(rows.length),
    tail_commit: () => (steps.push(preparing), (pending += preparing), (seq += 1), ["update", []]),
    // (A flush is a step too — of no rows: the tail emptied into the tree.)
    tail_flush: () => ((flushes += 1), (pending = 0), (preparing = 0), { puts: [], seq: seq + 1 }),
  },
  { get: (o, k) => (k === "then" ? undefined : o[k] ?? (() => undefined)) },
);
const anything = new Proxy({}, { get: (o, k) => (k === "then" ? undefined : () => undefined) });
const node = {
  core,
  glue: new Proxy({ CraftworksCore: { id_name: () => "name", flush_at: () => FLUSH_AT, flush_due: n => n >= FLUSH_AT } }, { get: (o, k) => (k === "then" ? undefined : o[k] ?? (() => undefined)) }),
  ask: async () => ({}),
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
const auth = { identity: { sign: async () => ({ signed: new Uint8Array(1) }), writing: async () => ({}) } };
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

test("167 rows written together land in ⌈167 / FLUSH_AT⌉ steps, every row in one — never a step a row", async () => {
  const t = await storage.log("moves-20261223", "owner1");
  const rows = Array.from({ length: 167 }, (_, i) => [`m${i}`, JSON.stringify({ m: "build", event: "absent", i })]);
  // (The control has no `putRows`: its rows put one by one, as its journal wrote them.)
  if (t.putRows) await t.putRows(rows, false);
  else for (const [k, v] of rows) await t.put(k, v, false);
  const rowSteps = steps.filter(n => n > 0);
  console.log(`row steps: ${rowSteps.length} (rows each: ${rowSteps.join(",")}); flushes ${flushes}; steps in all ${steps.length}`);
  assert.equal(rowSteps.reduce((a, b) => a + b, 0), 167, "every row written, once");
  assert.ok(rowSteps.length <= Math.ceil(167 / FLUSH_AT), `${rowSteps.length} row steps for 167 rows (at most ${Math.ceil(167 / FLUSH_AT)})`);
  assert.ok(steps.length <= 2 * Math.ceil(167 / FLUSH_AT), `${steps.length} steps in all, flushes included (at most ${2 * Math.ceil(167 / FLUSH_AT)})`);
  assert.ok(rowSteps.every(n => n <= FLUSH_AT), "no step past the tail's flush");
});

test("one row is one step (put): unchanged", async () => {
  const t = await storage.log("moves-20261224", "owner1");
  const before = steps.length;
  await t.put("k", "v", false);
  assert.deepEqual(steps.slice(before), [1]);
});

// (A table's quiet flush is a page timer: the file ends with its tests.)
after(() => setTimeout(() => process.exit(process.exitCode ?? 0), 0));
