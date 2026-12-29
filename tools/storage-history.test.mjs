// A TABLE'S HISTORY KEPT PAST A LOSS (`packages/storage.js` `keep`): an old block that is not there is passed over and
// counted, the rest of the history kept; a version under an earlier key asks for that key. And a REFUSED SAVE reports its
// fault's own words, beside the ones a person reads. 12-24, v467: one lost block of an old tree stopped a table's whole
// history being kept, and a save refused ×12 was reported with nothing of why.
// Run with no node and no page:   node --test tools/storage-history.test.mjs
import test, { after } from "node:test";
import { part } from "./parts.mjs";
import assert from "node:assert/strict";

globalThis.addEventListener ??= () => {};
globalThis.dispatchEvent ??= () => true;
globalThis.CustomEvent ??= class CustomEvent {
  constructor(type, init) {
    this.type = type;
    this.detail = init?.detail;
  }
};
globalThis.navigator ??= {};
const faultMod = await import(new URL("../packages/fault.js", import.meta.url).href);
const storageMod = await import(new URL("../packages/storage.js", import.meta.url).href);

// THE CORE: a table with a current tree of one block and a history of two versions — one's root lost.
const asked = []; // each history ask: (since, lost)
const keysAsked = [];
const puts = [];
const probes = [];
let seq = 1;
let refuse = null;
const core = new Proxy(
  {
    tail_open: (_code, owner, label) => `t-${owner}-${label}`,
    tail_view: id => JSON.stringify({ kind: "tail", id, tail: { rows: [], seq } }),
    tail_raw: () => [],
    tail_root_log: () => [],
    tail_root: () => null,
    tail_next: () => seq + 1,
    tail_pending: () => 0,
    tail_prepare: () => {
      if (refuse) throw refuse;
      return { params: new Uint8Array(0), seq: seq + 1, valueHash: new Uint8Array(0) };
    },
    tail_commit: () => ((seq += 1), ["update", []]),
    tail_asset: () => ({ groups: [{ k: 1, slots: [["now", "now@"]] }] }),
    tail_history_asset: (_id, since, lost) => {
      asked.push({ since, lost });
      if (asked.length === 1) return { keys: [1] };
      if (!lost.length) return { need: ["gone@", "old@"] };
      return { groups: [{ k: 1, slots: [["old@", "old@"], ["copy@", "copy@"]] }], lost: 1, expired: 3, unkeyed: 0 };
    },
    tail_epoch_key: (_id, e) => keysAsked.push(e),
    tail_keep_put: (_id, b) => [b, []],
    tail_keep_state: () => [],
  },
  { get: (o, k) => (k === "then" ? undefined : o[k] ?? (() => undefined)) },
);
const anything = new Proxy({}, { get: (o, k) => (k === "then" ? undefined : () => undefined) });
const node = {
  core,
  glue: new Proxy({ CraftworksCore: { id_name: () => "name", flush_at: () => 32, flush_due: n => n >= 32 } }, { get: (o, k) => (k === "then" ? undefined : o[k] ?? (() => undefined)) }),
  ask: async () => ({ kind: "put", key: "name" }),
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
const blocks = {
  fetch: async (_id, ids) => {
    if (ids.includes("gone@")) throw new Error("is not on the network, and too little of its group is to rebuild it");
  },
  probe: async c => (probes.push(c), c !== "copy@"),
  put: async ps => void puts.push(...ps.map(p => p[0])),
};
const failures = [];
const moves = [];
const ctx = {
  log: () => {},
  failed: (_w, e) => failures.push(String(e?.message ?? e)),
  say: e => fault.say(e),
  background: (w, p) => Promise.resolve(p).catch(() => {}),
  optional: (w, f, fb) => Promise.resolve().then(() => (typeof f === "function" ? f() : f)).catch(() => (typeof fb === "function" ? fb() : fb)),
  total: (w, fb, f) => f,
  least: states => states[0],
  require: async name => {
    const p = await part(name, ctx);
    if (p) return p;
    if (name === "fault") return fault;
    if (name === "node") return node;
    if (name === "access") return { allowed: async () => true, key: async () => ({ key: "k" }), keyAt: async () => ({ epoch: 1, key: "k" }) };
    if (name === "auth") return { identity: { sign: async () => ({ signed: new Uint8Array(1) }), writing: async () => ({}) } };
    if (name === "space") return { tables: { catalog: "catalog", members: "members", channel: "channel" }, account: Object.assign(async () => null, { strict: async () => null }) };
    if (name === "blocks") return blocks;
    if (name === "feed-glue") return { default: async () => {} };
    if (name === "lifecycle") return { on: () => {}, transition: (...a) => void moves.push(a), state: () => undefined };
    return anything;
  },
};
const fault = await faultMod.start(ctx);
fault.reportTo(() => {});
const storage = await storageMod.start(ctx);

test("a lost old block is counted; the rest of the history is asked for and put again", async () => {
  const t = await storage.log("notes", "owner1");
  const before = keysAsked.length;
  const out = await t.keep();
  assert.ok(out, "kept");
  assert.deepEqual(keysAsked.slice(before), [1], "the key its old trees are under is asked for");
  assert.deepEqual(asked.map(a => a.lost), [[], [], ["gone@"]], "then its blocks, then the rest without the lost one");
  const week = 7 * 86400e3;
  assert.ok(Math.abs(Date.now() - week - asked[0].since) < 60e3, "only what the retention keeps");
  assert.deepEqual(probes, ["now@", "old@", "copy@"]);
  assert.deepEqual(puts, ["copy@"], "the old version's missing copy is put again");
  assert.deepEqual([out.history, out.lost, out.expired, out.unkeyed], [1, 1, 3, 0]);
  assert.ok(failures.some(f => /1 old block\(s\) not there/.test(f)), `the loss is reported: ${failures.join(" | ")}`);
});

test("a refused save says why: the person's words, and the fault's own", async () => {
  const t = await storage.log("about", "owner1");
  refuse = new fault.Fault("transient", "not written", { message: "about: the step was not signed in 60 s", cause: new Error("no answer from the identity") });
  await assert.rejects(t.put("k", "v", false));
  refuse = null;
  const d = moves.find(m => m[2] === "refuse")?.[3];
  assert.equal(d?.why, "Your node did not answer in time — try again in a moment.");
  assert.equal(d?.said, "about: the step was not signed in 60 s ← no answer from the identity");
});

after(() => setTimeout(() => process.exit(process.exitCode ?? 0), 0));
