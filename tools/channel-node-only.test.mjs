// THE ACCOUNT's CHANNEL IS ITS NODE's (G2c 3d — FOUNDATION "ACCOUNT's TREE IS THE NODE's ALONE TOO"): a page's storage
// never seals it over or flushes it on its own. Live k95-long-tree on 70109b6 (site 2379, twice): fy's page opened the
// channel, found the tree fx's node had just flushed sealed under another key than its own writes' (`rekey`) and built
// it again whole (45 blocks, seq 24, its history step seq 25), signed by fy's identity — and fy's node's picture was
// short of "seq 25 its identity signed" from then on.
// Run with no node and no page:   node --test tools/channel-node-only.test.mjs
// `STORAGE_JS`: another copy of the file (the negative control: 70109b6's — the channel is flushed by the page).
// CONTROL in the file: an own table of the same account read with a tree under another key IS sealed over (the harness
// sees a flush where one happens).
import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const load = async p => import(p.startsWith("file:") ? p : pathToFileURL(p).href);
globalThis.addEventListener = () => {};
globalThis.dispatchEvent = () => true;
globalThis.CustomEvent = class CustomEvent {
  constructor(type, init) {
    this.type = type;
    this.detail = init?.detail;
  }
};
const faultMod = await load(new URL("../packages/fault.js", import.meta.url).href);
const storageMod = await load(process.env.STORAGE_JS ?? new URL("../packages/storage.js", import.meta.url).href);

// THE CORE: every tail read holds a tree under another key than its writes' (`rekey`), 18 rows pending.
const flushed = [];
const core = new Proxy(
  {
    tail_open: (_code, owner, label) => `t-${owner}-${label}`,
    tail_view: id => JSON.stringify({ kind: "tail", id, tail: { rows: [{ key: "o/1", value: "op", id: "v1" }], seq: 23, pending: 18, rekey: true, legacy: 0 } }),
    tail_pending: () => 18,
    tail_flush: id => (flushed.push(id), { puts: [], seq: 24 }),
    tail_root_log: () => [],
  },
  { get: (o, k) => (k === "then" ? undefined : o[k] ?? (() => undefined)) },
);
const access = { key: async () => ({ key: "k" }), keyAt: async () => ({ why: "NoEpoch" }) };
const anything = new Proxy({}, { get: (o, k) => (k === "then" ? undefined : () => undefined) });
const node = {
  core,
  glue: new Proxy({ CraftworksCore: { id_name: () => "name" } }, { get: (o, k) => (k === "then" ? undefined : o[k] ?? (() => undefined)) }),
  ask: async () => ({}),
  listen: () => {},
  WAIT: { hint: 40, show: 80, ask: 1000, answer: 2000 },
  within: (p, ms, dflt = undefined) => Promise.race([p, new Promise(r => setTimeout(r, ms, dflt))]),
  contract: async id => ({ kind: "tail", id, held: true }),
  onContract: () => () => {},
  changed: () => {},
  dataChanged: () => {},
  bytes: x => (x instanceof Uint8Array ? x : String(x)),
  hex: x => x,
};
const SP = { self: "dev", shared: "acct", fresh: false };
const ctx = {
  log: () => {},
  failed: () => {},
  background: (w, p) => Promise.resolve(p).catch(() => {}),
  optional: (w, f, fb) => Promise.resolve().then(() => (typeof f === "function" ? f() : f)).catch(() => (typeof fb === "function" ? fb() : fb)),
  total: (w, fb, f) => f,
  least: states => states[0],
  require: async name => {
    if (name === "fault") return fault;
    if (name === "node") return node;
    if (name === "access") return access;
    if (name === "space") return { shared: () => false, tables: { catalog: "catalog", members: "members", channel: "channel" }, account: Object.assign(async () => SP, { strict: async () => SP }) };
    if (name === "auth") return { identity: { sign: () => new Promise(() => {}) } /* (never answered: a flush seen is recorded, nothing more) */ };
    if (name === "blocks") return { fetch: async () => {}, put: async () => {} };
    if (name === "feed-glue") return { default: async () => {} };
    if (name === "lifecycle") return { on: () => {}, transition: () => {}, job: () => ({ now: () => {} }) };
    return anything;
  },
};
const fault = await faultMod.start(ctx);
fault.reportTo(() => {});
const storage = await storageMod.start(ctx);
const sleep = ms => new Promise(r => setTimeout(r, ms));

test("the account's channel, its tree under another key than the page's writes: never sealed over or flushed by the page", async () => {
  const t = await storage.table("channel");
  await t.answer();
  await sleep(300);
  assert.deepEqual(t.rows().map(r => r.key), ["o/1"], "read: the node's rows");
  assert.deepEqual(flushed.filter(id => id.includes("channel")), [], `the page flushed the node's channel (${flushed.join(", ")})`);
});

test("CONTROL: an own table of the account, its tree under another key: sealed over by the page (a flush)", async () => {
  const t = await storage.publicTail("pins", "acct", { unlisted: true });
  await t.answer();
  await sleep(300);
  assert.ok(flushed.some(id => id.includes("pins")), `no flush seen (${flushed.join(", ")})`);
});
