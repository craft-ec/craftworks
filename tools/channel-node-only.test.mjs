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
import { part } from "./parts.mjs";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const load = async p => import(p.startsWith("file:") ? p : pathToFileURL(p).href);
let pushed = null; // the storage's listener: what the node pushes
const heard = []; // [event, fn]
globalThis.addEventListener = (type, fn) => heard.push([type, fn]);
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
const short = new Set(); // tails whose tree lacks a block
let seqNow = 23;
let blockThere = false; // …and whether it is where a page reads it
const core = new Proxy(
  {
    tail_open: (_code, owner, label) => `t-${owner}-${label}`,
    tail_view: id => short.has(id) ? JSON.stringify({ kind: "tail-need", id, blocks: ["b1"] }) : JSON.stringify({ kind: "tail", id, tail: { rows: [{ key: "o/1", value: "op", id: "v1" }], seq: seqNow, pending: 18, rekey: true, legacy: 0 } }),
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
  listen: fn => (pushed = fn),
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
    const p = await part(name, ctx);
    if (p) return p;
    if (name === "fault") return fault;
    if (name === "node") return node;
    if (name === "access") return access;
    if (name === "space") return { shared: () => false, tables: { catalog: "catalog", members: "members", channel: "channel" }, account: Object.assign(async () => SP, { strict: async () => SP }) };
    if (name === "auth") return { identity: { sign: () => new Promise(() => {}) } /* (never answered: a flush seen is recorded, nothing more) */ };
    if (name === "blocks") return {
      put: async () => {},
      // (As `blocks.js`: a "not there" is remembered, so only a fetch AFRESH sees a block that came after.)
      fetch: async (id, _b, _what, o = {}) => {
        if (!short.has(id)) return;
        if (!blockThere || !o.afresh) throw new Error("block b1 is not on the network");
        short.delete(id);
      },
    };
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

// THE PAGE THAT REGISTERED (12-23, k95-long-tree on c5842068): the channel cannot exist yet, so it is not looked for;
// its node makes it, and the page reads it from the node's first decision on the account.
// (Negative control: c5842068's file, `STORAGE_JS` — never read until the page is loaded again.)
test("a registration's channel: not looked for, then read once its node has decided on the account", async () => {
  await storage.upkeepMark("none").catch(() => null); // (the directory open already: only the channel is judged here)
  Object.assign(SP, { shared: "acct-new", fresh: true });
  const t = await storage.table("channel");
  assert.equal((await t.decided()).s, "absent", "known absent: not looked for");
  assert.deepEqual(t.rows(), []);
  const decided = space => heard.filter(([type]) => type === "craftworks:node-decided").forEach(([, fn]) => fn({ detail: { space } }));
  decided("ab".repeat(32));
  await sleep(50);
  assert.equal(t.state.s, "absent", "a space's decision says nothing of the account's channel");
  decided("0".repeat(64));
  await sleep(50);
  assert.deepEqual(t.rows().map(r => r.key), ["o/1"], "read: the node's rows");
});

// A FLUSH's BLOCKS STILL ON THEIR WAY (12-23, k95-long-tree: the page told of the new root before its blocks were where
// a page reads them kept "not there" and asked no more — the table stood still until the page was loaded again).
// (Negative control: c5842068's file, `STORAGE_JS` — never told.)
test("a pushed step whose tree is not all here yet: read once its blocks come, its readers told", async () => {
  const t = await storage.table("channel");
  let told = 0;
  t.onChange(() => told++);
  short.add(t.id);
  seqNow = 24;
  pushed({ kind: "tail-need", id: t.id, blocks: ["b1"] });
  await sleep(100);
  assert.equal(told, 0, "its block not there: nothing to tell yet");
  blockThere = true;
  await sleep(2500);
  assert.ok(!short.has(t.id), "asked again afresh");
  assert.ok(told >= 1, "its readers told");
});
