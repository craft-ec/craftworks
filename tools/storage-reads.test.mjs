// STORAGE's READS (`packages/storage.js`, FOUNDATION.md §2 R6, §3 R7): a page already being read is not asked twice;
// a tail read again that answers the same tells nobody — run with no node and no page:
//   node --test tools/storage-reads.test.mjs
// `STORAGE_JS`: another copy of the file to test (the negative control: the build before 11-06 — a page asked again
// while the first ask was open, and a held tail read again firing its change — fails).
// The node, the core and the identity are stand-ins: the core's answers are what the test sets, and the identity's key
// for a page's epoch answers only when the test lets it (a busy identity).
import test from "node:test";
import { part } from "./parts.mjs";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const load = async p => import(p.startsWith("file:") ? p : pathToFileURL(p).href);
const faultMod = await load(new URL("../packages/fault.js", import.meta.url).href);
const storageMod = await load(process.env.STORAGE_JS ?? new URL("../packages/storage.js", import.meta.url).href);
globalThis.addEventListener ??= () => {};
globalThis.dispatchEvent ??= () => true;
globalThis.CustomEvent ??= class CustomEvent {
  constructor(type, init) {
    this.type = type;
    this.detail = init?.detail;
  }
};

// THE CORE: each tail's view (what the node holds of it), and whether a page's epoch key is held.
const views = new Map(); // tail id → its view (`{ kind: "tail", id, tail }`)
const keyed = new Set(); // tail ids whose page epoch key the core holds
const anything = new Proxy({}, { get: (o, k) => (k === "then" ? undefined : () => undefined) });
const core = new Proxy(
  {
    tail_open: (_code, owner, label) => `t-${owner}-${label}`,
    tail_view: id => JSON.stringify(views.get(id) ?? { kind: "get-failed", id }),
    tail_page: id => JSON.stringify(keyed.has(id) ? { kind: "tail-page", rows: [], next: null } : { kind: "tail-keys", id, epochs: [7] }),
    tail_epoch_key: id => keyed.add(id),
    tail_raw: () => [],
    tail_root_log: () => [],
  },
  { get: (o, k) => (k === "then" ? undefined : o[k] ?? (() => undefined)) },
);
// THE IDENTITY: every key ask counted; answered when `letKeys()` is called (until then: busy).
let keyAsks = 0;
let letKeys = () => {};
let keysGo = new Promise(r => (letKeys = r));
const access = {
  key: async () => ({}),
  keyAt: async () => {
    keyAsks += 1;
    await keysGo;
    return { epoch: 7, key: "k7" };
  },
};
const node = {
  core,
  glue: new Proxy({ CraftworksCore: { id_name: () => "name" } }, { get: (o, k) => (k === "then" ? undefined : o[k] ?? (() => undefined)) }),
  ask: async () => ({}),
  listen: () => {},
  WAIT: { hint: 40, show: 80, ask: 1000, answer: 2000 },
  within: (p, ms, dflt = undefined) => Promise.race([p, new Promise(r => setTimeout(r, ms, dflt))]),
  // THE DOOR: a held contract answers from the core's copy.
  contract: async id => ({ ...(views.get(id) ?? { kind: "get-failed", id }), held: true }),
  onContract: () => () => {},
  changed: () => {},
  dataChanged: () => {},
  bytes: x => x,
  hex: x => x,
};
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
    if (name === "space") return { tables: { catalog: "catalog", members: "members", channel: "channel" }, account: Object.assign(async () => null, { strict: async () => null }) };
    if (name === "blocks") return { fetch: async () => {} };
    if (name === "feed-glue") return { default: async () => {} };
    if (name === "lifecycle") return { on: () => {}, transition: () => {} };
    return anything;
  },
};
const fault = await faultMod.start(ctx);
fault.reportTo(() => {});
const storage = await storageMod.start(ctx);
const tick = () => new Promise(r => setTimeout(r, 0));

// A public tail (a person's card), its view as the node holds it.
async function open(owner, rows) {
  const id = `t-${owner}-card`;
  views.set(id, { kind: "tail", id, tail: { rows, seq: 1 } });
  const t = await storage.publicTail("card", owner, { unlisted: true });
  await t.answer();
  return t;
}

// 11-05, v457 (the owner's page after login): a page late past WAIT.hint told its readers to read again, and they asked
// the SAME page of the same writer while the first ask was open — each one more key ask of the identity, which was busy
// (its queue full); hundreds of identical asks, answered 10–243 s later.
test("a page already being read is joined, not asked again; another page is its own ask", async () => {
  const t = await open("pager", []);
  const before = keyAsks;
  const a = t.page({ lo: "r-a", hi: "r-b", limit: 50 });
  const b = t.page({ lo: "r-a", hi: "r-b", limit: 50 });
  const c = t.page({ lo: "r-a", hi: "r-b", limit: 50 });
  await tick();
  // (`epochKeys` names each epoch's key twice: all of them at once, then each as it fills it in. `identity.heldKey` makes the
  // two one ask; this stand-in counts both.)
  const ONE = 2;
  assert.equal(keyAsks - before, ONE, "three identical asks while the first is open: one page's key asks");
  const other = t.page({ lo: "r-c", hi: "r-d", limit: 50 });
  await tick();
  assert.equal(keyAsks - before, 2 * ONE, "another range: its own ask");
  letKeys();
  const got = await Promise.all([a, b, c, other]);
  assert.deepEqual(got[0], { rows: [], next: null });
  // ASKED AGAIN once answered: the core holds the key now — answered from it, nothing asked of the identity.
  await t.page({ lo: "r-a", hi: "r-b", limit: 50 });
  assert.equal(keyAsks - before, 2 * ONE, "a page asked after its answer: answered from what the core holds");
});

// 11-05, v457: a space's key check read a listed account's card FRESH each pass; the read of the held card fired its
// change, the card's watch asked for the check again, and it ran every ~3 s for >10 minutes with identical results.
test("a tail read again that answers the same tells nobody; a changed one tells its readers", async () => {
  const t = await open("reader", [{ key: "handle", value: "ann", id: "v1" }]);
  let told = 0;
  t.onChange(() => (told += 1));
  await t.reread();
  await t.reread();
  await tick();
  assert.equal(told, 0, "read again, the same: no change");
  views.set("t-reader-card", { kind: "tail", id: "t-reader-card", tail: { rows: [{ key: "handle", value: "ann" }, { key: "beekem", value: "m1", id: "v2" }], seq: 2 } });
  await t.reread();
  await tick();
  assert.equal(told, 1, "its member written: told once");
  assert.equal(t.rows().length, 2);
  await t.reread();
  await tick();
  assert.equal(told, 1, "and not again for the same");
});
