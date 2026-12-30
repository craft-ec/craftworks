// A SPACE's PUBLIC TABLE READ BY ITS NAME ONLY WHERE IT IS NAMED (`packages/storage.js` `gatherOne`, FOUNDATION §2
// NO READ "IN CASE"): another writer's `pub-…` table is opened by its name where the space's OPEN writers list names
// it (or its catalog lists it) — never for every writer the bag lists. A writer named LATER (the bag's push) is opened
// then. Run with no node and no page:
//   node --test tools/storage-public-reads.test.mjs
// `STORAGE_JS`: another copy of the file (the negative control: 4abc5ed's — every bag writer's public table read by
// name, named or not — fails the first test).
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

const SPACE = "5a".repeat(32);
const PUB = `x${"5a".repeat(6)}-pub-keyops`;
// THE CORE: every tail opened (owner, label) — what a GET of it would be; none is on the network (all "not found").
const opens = [];
const proxied = o => new Proxy(o, { get: (t, k) => (k === "then" ? undefined : t[k] ?? (() => undefined)) });
const core = proxied({
  tail_open: (_code, owner, label) => (opens.push([owner, label]), `t-${owner}-${label}`),
  tail_view: id => JSON.stringify({ kind: "get-failed", id }),
  tail_raw: () => [],
  tail_seq: () => 0,
  tail_root_log: () => [],
});
// THE WRITERS BAG: who has a catalog here, and (`pub`) the public tables each named in the open list.
let items = [];
let push = null; // the bag's follow: a change pushed
const index = {
  OPEN: "open",
  spacePointers: Object.assign(async () => items, { strict: async () => items }),
  watchSpace: async (_sp, _name, fn) => void (push = fn),
  spacePoint: async () => {},
};
const node = {
  core,
  glue: {
    CraftworksCore: proxied({
      // (Every bag writer is a writer of the table: the question here is only which public tables are read by name.)
      table_writers: (_devices, listed, _named, _public, me) => JSON.stringify(JSON.parse(listed).filter(w => w !== me)),
      reading_dids: () => "[]",
      space_writers: () => "[]",
      id_name: () => "name",
    }),
  },
  ask: async () => ({}),
  listen: () => {},
  WAIT: { hint: 40, show: 80, ask: 1000, answer: 2000 },
  within: (p, ms, dflt = undefined) => Promise.race([p, new Promise(r => setTimeout(r, ms, dflt))]),
  contract: async id => ({ kind: "get-failed", id, held: true }),
  onContract: () => () => {},
  changed: () => {},
  dataChanged: () => {},
  bytes: x => x,
  hex: x => x,
};
const anything = proxied({});
const ctx = {
  log: () => {},
  failed: () => {},
  background: (w, p) => Promise.resolve(p).catch(() => {}),
  optional: (w, f, fb) => Promise.resolve().then(() => (typeof f === "function" ? f() : f)).catch(() => (typeof fb === "function" ? fb() : fb)),
  total: (w, fb, f) => f,
  least: states => states[0],
  cache: (m, k, f) => (m.has(k) ? m.get(k) : (m.set(k, f()), m.get(k))),
  require: async name => {
    const p = await part(name, ctx);
    if (p) return p;
    if (name === "fault") return fault;
    if (name === "node") return node;
    if (name === "index") return index;
    if (name === "access") return { key: async () => ({}), keyAt: async () => ({}) };
    if (name === "space") return { tables: { catalog: "catalog", members: "members", channel: "channel" }, tableOf: (_sp, n) => n, shared: s => !!s?.id, account: Object.assign(async () => null, { strict: async () => null }) };
    if (name === "directory") return { devices: Object.assign(async () => [], { strict: async () => [] }), devicesSoon: Object.assign(async () => [], { strict: async () => [] }), devicesEverSoon: async () => [], onDevices: () => {}, rows: () => [] };
    if (name === "blocks") return { fetch: async () => {} };
    if (name === "feed-glue") return { default: async () => {}, named_behind_feeds: () => [], merge_feeds: () => [] };
    if (name === "lifecycle") return { on: () => {}, transition: () => {} };
    return anything;
  },
};
const fault = await faultMod.start(ctx);
fault.reportTo(() => {});
const storage = await storageMod.start(ctx);
const settle = () => new Promise(r => setTimeout(r, 30));
const readByName = w => opens.some(([o, l]) => o === w && l === PUB);

const sp = { id: SPACE, kind: "server", self: "ME", name: "s", tables: { catalog: `x${"5a".repeat(6)}-tables` } };

test("a public table is read by name only where the open writers list names it; one named later, on the push", async () => {
  // NAMED: its writer listed it in the open list. NOT NAMED: listed in the bag, its public table never named (and its
  // catalog not there) — nobody made it.
  items = [
    { w: "NAMED", pub: PUB, sealedAt: "open" },
    { w: "NAMED", sealedAt: "open" },
    { w: "LATER", sealedAt: "open" },
  ];
  let failed = null;
  storage.table(PUB, sp).catch(e => (failed = e));
  await settle();
  assert.equal(failed, null, "the table opens");
  assert.ok(readByName("NAMED"), "the named writer's public table read by its name");
  assert.ok(!readByName("LATER"), "a writer the open list does not name: its public table never asked for");
  // NAMED NOW (its listing landed after the reader's first read): the bag's push opens it.
  items = [...items, { w: "LATER", pub: PUB, sealedAt: "open" }];
  await push?.();
  await settle();
  assert.ok(readByName("LATER"), "named by the pushed list: read by its name");
});
