// KEYS ARRIVING AFTER A TABLE READ UNREADABLE (`packages/storage.js`, FOUNDATION.md §2 R3): the table opens in place
// — or, its open failed (R4: not kept), the page is told to open it anew (`craftworks:reopen`) — without a reload.
// Run with no node and no page:   node --test tools/storage-rekey.test.mjs
// `STORAGE_JS`: another copy of the file to test (the negative control: the build before 11-25 — a keys event coming
// while a pass still asked the identity was dropped, and a table whose open failed unreadable was never reopened).
// The core and the identity are stand-ins: the core answers "no key here" for the epoch once it was told there is none
// (as `data::Open` does — a read again alone never opens it), and the identity's key for the epoch is held from when the
// test says (`held`); its answers wait on `gate` while the test holds them (a busy identity).
import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const load = async p => import(p.startsWith("file:") ? p : pathToFileURL(p).href);
// THE PAGE's events: every listener kept, every event dispatched to them (the real ones the storage listens on).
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

// THE CORE: per tail, whether its epoch-7 key was given (`keyed`) or said absent (`noKey`).
const keyed = new Set();
const noKey = new Set();
const ROWS = [{ key: "title", value: "Craftworks", id: "v1" }];
const rawRows = new Map();
const rawSealed = new Set();
const viewOf = id =>
  keyed.has(id) ? { kind: "tail", id, tail: { rows: ROWS, seq: 3 } }
  : noKey.has(id) ? { kind: "tail-unreadable", id, said: "its tree is sealed with a key this page does not hold (epoch 7: no key here; held none)" }
  : { kind: "tail-keys", id, epochs: [7] };
const core = new Proxy(
  {
    tail_open: (_code, owner, label) => `t-${owner}-${label}`,
    tail_view: id => JSON.stringify(viewOf(id)),
    tail_epoch_key: (id, _e, key) => (key.length ? (keyed.add(id), noKey.delete(id)) : noKey.add(id)),
    // (Its rows AS STORED: `rawSealed` — a tree turned unreadable here — answered as the core does, a bare string thrown.)
    tail_raw: id => {
      if (rawSealed.has(id)) throw "its tree is sealed with a key this page does not hold (epoch 9: no key here; held [7])";
      return rawRows.get(id) ?? [];
    },
    tail_root_log: () => [],
  },
  { get: (o, k) => (k === "then" ? undefined : o[k] ?? (() => undefined)) },
);
// THE IDENTITY: the epoch's key held from `held` on (as it was when ASKED); each answer waits on `gate`.
let held = false;
let newest = false;
const newestAsks = [];
let gate = Promise.resolve();
const access = {
  key: async () => ({}),
  keyAt: async (table, e) => {
    // (THE GENERATION TO WRITE WITH — `sealNewest`'s ask: the newest key, held from `newest` on, as when asked.)
    if (e === -1) {
      const has = newest;
      newestAsks.push(table);
      await gate;
      return has ? { epoch: 9, key: "k9" } : { why: "NoEpoch" };
    }
    const has = held;
    await gate;
    return has ? { epoch: 7, key: "k7" } : { why: "no key here" };
  },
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
const sleep = ms => new Promise(r => setTimeout(r, ms));
const keys = () => dispatchEvent(new CustomEvent("craftworks:keys", { detail: {} }));
const hold = () => {
  let go;
  gate = new Promise(r => (go = r));
  return () => ((gate = Promise.resolve()), go());
};

test("keys arriving while a pass still asks the identity: the table read unreadable opens in place", async () => {
  // Its first read waits on the busy identity past WAIT.hint (shown before its answer), then: no key — unreadable.
  let release = hold();
  const t = await storage.publicTail("tables", "space1", { unlisted: true });
  release();
  await t.answer().catch(() => {});
  assert.equal(t.state.s, "unreadable", "read unreadable: no key for epoch 7");
  let changes = 0;
  t.onChange(() => (changes += 1));
  // A first keys event (another space's keys): its pass asks the busy identity, which does not hold this one yet.
  release = hold();
  keys();
  await sleep(5);
  // THE SPACE's KEYS arrive while that pass is still waiting, and are told.
  held = true;
  keys();
  release();
  await sleep(800);
  assert.equal(t.state.s, "present", `opened in place with the key (state ${JSON.stringify(t.state)})`);
  assert.deepEqual(t.rows().map(r => r.value), ["Craftworks"]);
  assert.ok(changes >= 1, "its readers told");
});

test("a table whose open failed unreadable (not kept) is opened anew by the page once its key arrives", async () => {
  held = false;
  told.length = 0;
  // (Answered at once — within WAIT.hint: the open itself fails, R4.)
  const opened = await storage.publicTail("tables", "space2", { unlisted: true }).then(() => "opened", e => `failed: ${e.message}`);
  assert.match(opened, /^failed/, "the open failed unreadable");
  held = true;
  keys();
  await sleep(800);
  assert.ok(told.includes("craftworks:reopen"), `the page told to open it anew (told: ${told.join(", ")})`);
  const again = await storage.publicTail("tables", "space2", { unlisted: true });
  await again.answer();
  assert.equal(again.state.s, "present", "opened anew: readable");
});

// 11-25, k94 on fz: the account's tree made while a pass of `sealNewest` was in flight — the pass had asked some tables
// before, and the keys event JOINED that pass; those tables kept "no generation to write with" and every write to them
// was refused ("someone put out is still in its tree").
test("keys arriving while a seal pass is in flight: one more pass after it — every table gets the generation to write with", async () => {
  // Two open tables waiting for a generation to write with (their sealing state as an open leaves it: none yet).
  const a = await storage.publicTail("first", "sealer", { unlisted: true });
  const b = await storage.publicTail("second", "sealer", { unlisted: true });
  a.sealing = { app: "first", epoch: -1, key: null };
  b.sealing = { app: "second", epoch: -1, key: null };
  newest = false;
  newestAsks.length = 0;
  const release = hold();
  const pass = storage.sealNewest(); // (a keys event: its pass asks "first" while the tree is not made yet)
  await sleep(5);
  newest = true; // THE TREE MADE…
  const joined = storage.sealNewest(); // …and the page told, mid-pass
  release();
  await pass;
  await joined;
  await sleep(50);
  assert.equal(a.sealing.epoch, 9, `the table asked before the tree was made writes with its generation (asked: ${newestAsks.join(", ")})`);
  assert.equal(b.sealing.epoch, 9);
  assert.equal(newestAsks.filter(t => t === "first").length, 2, "one more pass, not one per event");
});

// 11-26, k88 on v459: B, kicked, wrote to its old space's board. A's feed there had just moved past the keys B holds
// (sealed with the generation after the kick): its `raw()` threw (the core's bare string), the board's merge threw with
// it, and B's own write resolved with the board's rows as they were — on no board, B's own included, and nothing said.
test("a feed whose tree turns unreadable here answers its rows as last read — the merge it is in never throws", async () => {
  const t = await storage.publicTail("board", "writerA", { unlisted: true });
  const id = "t-writerA-board";
  const row = [new Uint8Array([1]), new Uint8Array([2])];
  rawRows.set(id, [row]);
  assert.deepEqual(t.raw(), [row], "read: its rows");
  // A's next step sealed with an epoch this page does not hold.
  rawSealed.add(id);
  let got;
  assert.doesNotThrow(() => (got = t.raw()), "an unreadable tree never throws out of raw()");
  assert.deepEqual(got, [row], "its rows as last read, kept");
  // Readable again (the key arrived): its rows as read now.
  rawSealed.delete(id);
  rawRows.set(id, []);
  assert.deepEqual(t.raw(), []);
});
