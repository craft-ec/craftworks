// KEYS ARRIVING AFTER A TABLE READ UNREADABLE (`packages/storage.js`, FOUNDATION.md §2 R3): the table opens in place
// — or, its open failed (R4: not kept), the page is told to open it anew (`craftworks:reopen`) — without a reload.
// Run with no node and no page:   node --test tools/storage-rekey.test.mjs
// `STORAGE_JS`: another copy of the file to test (the negative control: the build before 11-25 — a keys event coming
// while a pass still asked the identity was dropped, and a table whose open failed unreadable was never reopened).
// The core and the identity are stand-ins: the core answers "no key here" for the epoch once it was told there is none
// (as `data::Open` does — a read again alone never opens it), and the identity's key for the epoch is held from when the
// test says (`held`); its answers wait on `gate` while the test holds them (a busy identity).
import test from "node:test";
import { part } from "./parts.mjs";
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

// ---- G2c 3e: A SPACE's FILES RE-KEY IS ITS NODE's — the page writes NO SALT ----
// Live k90-kick-closed on fx (G2c 3b): C's page saw B out at once and wrote a salt 100 s before A's node wrote its own —
// two salts for one removal. `file-keys` (a removal in, the plan's rotation due, the tree clean, the table sealing with the
// node's mark: everything the page's old `rotate` waited for) writes no salt row, asks `files.rotate` never, and re-keys
// no row of the space (its node's `rekey_round`); `files` has no `rotate` at all.
// `FILE_KEYS_JS` / `FILES_JS`: another copy of either (the MUTANT CONTROL: 87c26f2^'s file-keys.js — its page wrote the
// salt through `files.rotate` — or 230c9c6's files.js, which still had `rotate`): this test FAILS on it.
const fileKeysMod = await load(process.env.FILE_KEYS_JS ?? new URL("../packages/file-keys.js", import.meta.url).href);
const filesMod = await load(process.env.FILES_JS ?? new URL("../packages/files.js", import.meta.url).href);

test("a removal in a space: the page writes no salt and re-keys no row of it (G2c 3e) — and `files` has no rotate", async () => {
  const SP = { id: "sp1", kind: "server", name: "Makers", idBytes: new Uint8Array(32) };
  let saltNow = { s: new Uint8Array(32), n: 0, removals: 0 };
  const writes = []; // [table, key] every row this page put
  const asked = []; // what `files` was asked to do
  const table = name => ({ rows: () => [], settled: Promise.resolve(), sealing: { epoch: 5 }, decided: async () => ({ s: "present" }), onChange: () => {}, put: async k => writes.push([name, k]) });
  const roles = {
    settled: Promise.resolve(),
    left: false,
    outActs: () => [{ act: "remove", did: "did:b" }],
    members: () => [{ did: "did:a" }],
    goneList: () => ["did:b"],
    bannedList: () => [],
    readsAnyone: () => false,
    onChange: () => {},
  };
  const mods = {
    space: {
      shared: sp => !!sp,
      shown: sp => sp.name,
      tableOf: (_sp, n) => n,
      me: Object.assign(async () => "did:a", { strict: async () => "did:a" }),
      mine: Object.assign(async () => [SP], { strict: async () => Object.assign([SP], { complete: true }) }),
      account: async () => ({ id: "did:a" }),
    },
    roles: { of: Object.assign(async () => roles, { strict: async () => roles }) },
    storage: { table: async n => table(n), sealNewest: async () => {} },
    files: {
      salt: async () => saltNow,
      rows: Object.assign(async sp => (sp ? [{ id: "f1", n: 0, app: "drive" }] : []), { strict: async sp => (sp ? [{ id: "f1", n: 0, app: "drive" }] : []) }),
      lastMoved: async () => 0,
      recode: async (sp, row) => asked.push(["recode", sp?.id ?? null, row.id]),
      rotate: async (sp, n) => (asked.push(["rotate", sp?.id ?? null, n]), writes.push(["files", "salt"])),
      adopt: async ref => ref,
    },
    "drive-store": { list: async () => [], add: async () => {} },
    // (The tree clean and the node's mark at the table's generation: the page's old gate passes.)
    members: { group: () => ({ holds: async () => false, writing: async () => ["5", new Uint8Array(32)] }) },
    // (The one plan: a removal in and the group moved — a new salt due; once the salt counts it, the old salt's row due.)
    node: {
      glue: {
        rekey_plan: s => {
          const i = JSON.parse(s);
          if (!i.salt) return JSON.stringify({ rotate: null, due: [] });
          return JSON.stringify(i.salt.removals < i.out.length ? { rotate: i.out.length, due: [{ id: "f1", pub: false }] } : { rotate: null, due: [{ id: "f1", pub: false }] });
        },
      },
      bytes: x => x,
    },
  };
  const fctx = {
    require: async n => mods[n] ?? anything,
    log: () => {},
    failed: (_w, e) => asked.push(["failed", String(e?.message ?? e)]),
    background: (_w, p) => Promise.resolve(p).catch(() => {}),
    optional: async (_w, p, fb) => {
      try {
        return await p;
      } catch {
        return typeof fb === "function" ? fb() : fb;
      }
    },
    total: (_n, _fb, f) => f,
  };
  const fk = await fileKeysMod.start(fctx);
  fk.kick();
  dispatchEvent(new CustomEvent("craftworks:keys", { detail: {} }));
  await sleep(100);
  assert.deepEqual(writes.filter(([, k]) => String(k).startsWith("salt")), [], `no salt row written by the page (asked: ${JSON.stringify(asked)})`);
  assert.deepEqual(asked.filter(([w]) => w === "rotate"), [], "files.rotate never asked");
  assert.deepEqual(asked.filter(([w, sp]) => w === "recode" && sp), [], "no row of the space re-keyed by the page");
  // THE NODE's NEW SALT LANDED (n 1 after the one removal): the old salt's row due — its node's to re-key, never this page's.
  saltNow = { s: new Uint8Array(32).fill(1), n: 1, removals: 1 };
  fk.kick();
  await sleep(100);
  assert.deepEqual(asked.filter(([w, sp]) => w === "recode" && sp), [], `the row due under the node's salt not re-keyed by the page (asked: ${JSON.stringify(asked)})`);
  // `files` — the page's one door to a space's salt — has no rotation at all.
  const fmods = {
    node: { core: { set_sealed_code: () => {}, set_piece_code: () => {} }, idle: () => new Promise(() => {}), glue: { file_constants: () => JSON.stringify({ inlineMax: 1, gen: 1, extra: 1 }), file_salt_parse: v => v }, hex: b => Buffer.from(b).toString("hex"), bytes: x => x },
    storage: { table: async n => table(n) },
    space: { shared: () => true, tableOf: (_sp, n) => n },
    "sealed-wasm": null,
    "piece-wasm": null,
  };
  const files = await filesMod.start({ require: async n => fmods[n] ?? (await part(n, fctx)) ?? {}, optional: fctx.optional, background: () => {}, log: () => {}, failed: () => {}, total: (_n, _fb, f) => f });
  assert.equal(files.rotate, undefined, "files has no rotate: a new salt is its node's");
});
