// A TABLE STILL OPENING IS NEVER LEFT BEHIND BY A REOPEN, and A WRITE SEALS ITS OWN TABLE (`packages/storage.js`).
// Run with no node and no page:   node --test tools/storage-reopen-opening.test.mjs
// `STORAGE_JS`: another copy of the file to test (the negative control: c2d4b87).
// 12-08, k94-keys-late #3 on c2d4b87: keys arrived while `spaces` was still opening (its key asked, not answered); the
// reopen pass took it for KEYLESS (`t.sealed` set only once its key answers) and dropped it from `live`; the page opened
// it anew. The write's caller kept the first table, and its `sealNewest(idHex)` sealed `live.get(idHex)` — the NEW one —
// so the write's own table never got the generation the node marked: "not saved, no generation to write with" for good.
import test from "node:test";
import { part } from "./parts.mjs";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const load = async p => import(p.startsWith("file:") ? p : pathToFileURL(p).href);
const listeners = new Map();
const told = [];
globalThis.addEventListener = (type, f) => listeners.set(type, [...(listeners.get(type) ?? []), f]);
globalThis.dispatchEvent = e => (told.push(e.type), (listeners.get(e.type) ?? []).forEach(f => f(e)), true);
globalThis.CustomEvent = class CustomEvent {
  constructor(type, init) {
    this.type = type;
    this.detail = init?.detail;
  }
};
const faultMod = await load(new URL("../packages/fault.js", import.meta.url).href);
const storageMod = await load(process.env.STORAGE_JS ?? new URL("../packages/storage.js", import.meta.url).href);

const viewOf = id => ({ kind: "tail", id, tail: { rows: [], seq: 1 } });
const core = new Proxy(
  { tail_open: (_code, owner, label) => `t-${owner}-${label}`, tail_view: id => JSON.stringify(viewOf(id)), tail_raw: () => [], tail_root_log: () => [] },
  { get: (o, k) => (k === "then" ? undefined : o[k] ?? (() => undefined)) },
);
// THE IDENTITY: a table's key — the OPEN's ask of a table waits on its gate (asked before the keys came, answered after);
// every later ask answers at once with what is held then. The newest generation: held from `newest` on.
const gates = new Map(); // app → { p, answer }
const keyNow = new Map(); // app → whether its key is held now
let newest = false;
const access = {
  key: async app => {
    const g = gates.get(app);
    if (g) {
      gates.delete(app);
      await g.p;
      return g.answer;
    }
    return keyNow.get(app) ? { key: `key-${app}` } : { why: "no key here" };
  },
  keyAt: async (_table, e) => (e === -1 ? (newest ? { epoch: 9, key: "k9" } : { why: "NoEpoch" }) : { epoch: e, key: "k" }),
};
const gate = (app, answer) => {
  let go;
  gates.set(app, { p: new Promise(r => (go = r)), answer });
  return go;
};
const anything = new Proxy({}, { get: (o, k) => (k === "then" ? undefined : () => undefined) });
const node = {
  core,
  glue: new Proxy({ CraftworksCore: { id_name: () => "name" } }, { get: (o, k) => (k === "then" ? undefined : o[k] ?? (() => undefined)) }),
  ask: async () => ({}),
  listen: () => {},
  WAIT: { hint: 40, show: 80, ask: 1000, answer: 2000 },
  within: (p, ms, dflt = undefined) => Promise.race([p, new Promise(r => setTimeout(r, ms, dflt))]),
  contract: async id => ({ ...viewOf(id), held: true }),
  onContract: () => () => {},
  changed: () => {},
  dataChanged: () => {},
  bytes: x => (x instanceof Uint8Array ? x : String(x)),
  hex: x => x,
};
// THE NODE MARKS a generation when asked (a write's `Decide`): from then the identity holds it.
const auth = { identity: { writing: async (_space, marked) => ((newest = true), await marked({ writing: 9 }), {}) } };
const logs = [];
const ctx = {
  log: (k, x) => logs.push(`${k}: ${x?.what ?? ""}`),
  failed: () => {},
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
    if (name === "blocks") return { fetch: async () => {} };
    if (name === "feed-glue") return { default: async () => {} };
    if (name === "lifecycle") return { on: () => {}, transition: () => {}, state: () => undefined };
    return anything;
  },
};
const fault = await faultMod.start(ctx);
fault.reportTo(() => {});
const storage = await storageMod.start(ctx);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const keys = () => dispatchEvent(new CustomEvent("craftworks:keys", { detail: {} }));
// A space's table (group-sealed: its writes wait for the generation the node marks).
const SP = { id: "sp1", idBytes: "sp1", tables: { a: "spaces", b: "board2" } };

test("keys arriving while a table is still opening: it is not left behind, and its write seals with the node's mark", async () => {
  keyNow.set("spaces", true);
  const release = gate("spaces", { key: "key-spaces" }); // the open's key ask: answered only after the keys came
  const opening = storage.log("spaces", "owner1", { space: SP });
  await sleep(5);
  keys(); // the keys arrive; the reopen pass (500 ms on) runs while the open still waits on its key
  await sleep(700);
  release();
  const t = await opening;
  await sleep(50);
  const reopened = logs.filter(l => l.startsWith("tables reopened"));
  if (reopened.length) console.log(`(said: ${reopened.join(" | ")})`);
  assert.deepEqual(reopened, [], "a table still opening is never taken for keyless: nothing left behind");
  assert.equal(await storage.log("spaces", "owner1", { space: SP }), t, "the table open is the one the caller holds");
  assert.equal(t.sealing?.epoch, -1, "opened before the node marked a generation");
  const wrote = await t.put("k", "v", false).then(() => "written", e => String(e?.message ?? e));
  assert.doesNotMatch(wrote, /no generation to write with/, `the write sealed with the node's mark (${wrote})`);
  assert.equal(t.sealing.epoch, 9, "the write's OWN table moved onto the marked generation");
});

// CONTROL: an open that ENDS keyless after a reopen pass ran during it (its key asked before the keys came, answered
// none) is still left behind and opened again with the key — never stuck keyless because the pass skipped it.
test("a table whose open ends keyless after a pass ran during it is opened again with its key", async () => {
  keyNow.set("board2", true);
  const release = gate("board2", { why: "no key here (asked before the keys)" });
  const opening = storage.log("board2", "owner1", { space: SP });
  await sleep(5);
  keys();
  await sleep(700);
  release();
  const t = await opening;
  assert.equal(!!t.sealed, false, "opened keyless");
  await sleep(700);
  assert.ok(logs.some(l => l.startsWith("tables reopened") && l.includes("board2")), `left behind once its open ended (said: ${logs.join(" | ")})`);
  const again = await storage.log("board2", "owner1", { space: SP });
  assert.notEqual(again, t);
  assert.equal(again.sealed, true, "opened again with its key");
});
