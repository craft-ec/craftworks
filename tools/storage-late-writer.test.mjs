// A WRITER FOUND AFTER A TABLE OPENED IS GATHERED AS ONE FOUND AT OPEN (`packages/storage.js` `admit`/`gatherOne`,
// FOUNDATION R5 "A WRITER FOUND LATE", G2c 3c/3d.5): its catalog read, its listed feeds opened — and every outcome of
// that catalog read SAID; one the node did not answer is ASKED AGAIN, never taken for "not there". Live upgrade gate
// on a63fd7c (12-05): B's reloaded page found A's device after the space's tables opened ("writers-found"), A's
// catalog-listed feeds never opened, nothing logged. Run with no node and no page:
//   node --test tools/storage-late-writer.test.mjs
// `STORAGE_JS`: another copy of the file (the negative control: 9d8cf1e's — the late writer's unanswered catalog read
// taken for "not there", nothing said — fails the first test). The door's own half (an unanswered followed read asked
// again) is `tools/node-door-silent.test.mjs`.
import test from "node:test";
import { part } from "./parts.mjs";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const load = async p => import(p.startsWith("file:") ? p : pathToFileURL(p).href);
const faultMod = await load(new URL("../packages/fault.js", import.meta.url).href);
const storageMod = await load(process.env.STORAGE_JS ?? new URL("../packages/storage.js", import.meta.url).href);
const listeners = new Map();
globalThis.addEventListener ??= (t, f) => (listeners.get(t) ?? listeners.set(t, []).get(t)).push(f);
globalThis.dispatchEvent ??= e => ((listeners.get(e.type) ?? []).forEach(f => f(e)), true);
globalThis.CustomEvent ??= class CustomEvent {
  constructor(type, init) {
    this.type = type;
    this.detail = init?.detail;
  }
};

const SPACE = "5a".repeat(32);
const CATALOG = `x${"5a".repeat(6)}-tables`;
const BOARD = `x${"5a".repeat(6)}-board`;
const ACTS = `x${"5a".repeat(6)}-pub-acts`; // named by the catalogs too, opened by no test
const proxied = o => new Proxy(o, { get: (t, k) => (k === "then" ? undefined : t[k] ?? (() => undefined)) });
// THE CORE: every tail opened (owner, label); a writer's CATALOG holds one row naming the board (`merge_feeds` of its raw).
const opens = [];
const core = proxied({
  tail_open: (_code, owner, label) => (opens.push([owner, label]), `t-${owner}-${label}`),
  tail_view: id => JSON.stringify(id.endsWith(CATALOG) && answering.has(id) ? { kind: "tail", id, tail: { id, seq: 1, rows: [{ key: BOARD, value: "blinded" }], root: null, pending: 1 } } : { kind: "get-failed", id }),
  tail_raw: () => [],
  tail_seq: () => 0,
  tail_root_log: () => [],
  tail_next: () => 2,
});
// THE NODE's DOOR: a writer's catalog SILENT on its first ask (`silentFirst`: the node's answer did not come in the
// read's wait — a Fault, as `node.ask` throws), answered after; a door that, like `node.contract`, says nothing more
// of a read that was never answered (its `onContract` fires only for a contract answered NOT THERE that appears).
const silentFirst = new Set();
const answering = new Set();
const asks = new Map();
let Fault;
// (One GET for all who ask while it is under way, as the door's.)
const under = new Map();
const contract = id => under.get(id) ?? (under.set(id, oneAsk(id).finally(() => under.delete(id))), under.get(id));
const oneAsk = async id => {
  asks.set(id, (asks.get(id) ?? 0) + 1);
  if (id.endsWith(CATALOG) && silentFirst.has(id) && asks.get(id) === 1) {
    await new Promise(r => setTimeout(r, 30));
    throw new Fault("transient", "reading", { message: `${id}: no answer from the node` });
  }
  if (id.endsWith(CATALOG)) answering.add(id);
  return { held: true };
};
// THE WRITERS BAG: ME and A have catalogs; A's DEVICES unresolved at the open (its card read late), resolved after.
let items = [];
const posts = []; // what the page put into a space's bags, in order
let account = null;
const index = {
  OPEN: "open",
  spacePointers: Object.assign(async () => items, { strict: async () => items }),
  watchSpace: async () => {},
  spacePoint: async (sp, name, item) => void posts.push([sp.id, name, item]),
  workPost: async (sp, item) => void posts.push([sp.id, "work", item ?? null]),
};
const devices = new Map([["did:a", []]]);
const onDevices = [];
const directory = { devices: Object.assign(async d => devices.get(d) ?? [], { strict: async d => devices.get(d) ?? [] }), devicesSoon: Object.assign(async d => devices.get(d) ?? [], { strict: async d => devices.get(d) ?? [] }), devicesEverSoon: async () => [], onDevices: (_d, fn) => onDevices.push(fn), rows: () => [] };
const node = {
  core,
  glue: {
    CraftworksCore: proxied({
      // (The table's writers: the members' devices the bag lists — `account::table_writers`.)
      table_writers: (devs, listed, _named, _public, me) => JSON.stringify(JSON.parse(devs).filter(w => JSON.parse(listed).includes(w) && w !== me)),
      reading_dids: listed => listed,
      space_writers: () => "[]",
      id_name: () => "name",
      catalog_place: () => "listed",
    }),
  },
  ask: async () => ({}),
  listen: () => {},
  WAIT: { hint: 40, show: 80, ask: 1000, answer: 2000 },
  within: (p, ms, dflt = undefined) => Promise.race([p, new Promise(r => setTimeout(r, ms, dflt))]),
  contract,
  // (The door's word on a read it did not answer — `node.contract`: UNKNOWN, followed, asked again on its backoff; its
  // followers told when it answers. Here: at once.)
  onContract: (id, fn) => {
    if (silentFirst.has(id) && asks.get(id) === 1) setTimeout(() => (asks.set(id, 2), answering.add(id), fn({ kind: "tail", id })), 50);
    return () => {};
  },
  changed: () => {},
  dataChanged: () => {},
  bytes: x => x,
  hex: x => x,
};
const logs = [];
const anything = proxied({});
const ctx = {
  log: (step, { what } = {}) => logs.push(`${step}: ${what}`),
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
    if (name === "directory") return directory;
    if (name === "access") return { key: async () => ({}), keyAt: async () => ({}) };
    if (name === "space") return { tables: { catalog: "catalog", members: "members", channel: "channel" }, tableOf: (_sp, n) => n, shared: s => !!s?.id, account: Object.assign(async () => account, { strict: async () => account }) };
    if (name === "blocks") return { fetch: async () => {} };
    if (name === "feed-glue") return { default: async () => {}, named_behind_feeds: () => [], merge_feeds: feeds => feeds.flatMap(([o]) => (answering.has(`t-${o}-${CATALOG}`) ? [{ key: new TextEncoder().encode(BOARD), value: new TextEncoder().encode("blinded") }, { key: new TextEncoder().encode(ACTS), value: new TextEncoder().encode("blinded") }] : [])) };
    if (name === "lifecycle") return { on: () => {}, transition: () => {}, logOnce: () => {} };
    return anything;
  },
};
const fault = await faultMod.start(ctx);
Fault = fault.Fault;
fault.reportTo(() => {});
const storage = await storageMod.start(ctx);
const settle = (ms = 30) => new Promise(r => setTimeout(r, ms));
const openedFeed = w => opens.some(([o, l]) => o === w && l === BOARD);
let n = 0;

// (Each test its own space: its own tables, caches and writers.)
async function lateWriter({ silent }) {
  n += 1;
  const id = `${SPACE.slice(0, -2)}${String(n).padStart(2, "0")}`;
  const sp = { id, idBytes: id, kind: "server", self: "ME", name: `s${n}`, tables: { catalog: CATALOG } };
  const A = `A${n}`;
  items = [{ w: "ME", sealedAt: "open" }, { w: A, sealedAt: "open" }];
  devices.set("did:a", []);
  storage.setRoster(sp.id, ["did:a"]);
  if (silent) silentFirst.add(`t-${A}-${CATALOG}`);
  let failed = null;
  storage.table(BOARD, sp).catch(e => (failed = e));
  await settle();
  assert.equal(failed, null, "the table opens");
  assert.ok(!openedFeed(A), "A's devices unresolved at the open: not gathered yet");
  // A's CARD READ: its device known now — the writers check runs (`onDevices`).
  devices.set("did:a", [A]);
  for (const f of onDevices.splice(0)) f();
  return { A, sp };
}

test("a writer found late whose catalog read went UNANSWERED is asked again, said, and its listed feed opened", async () => {
  const { A } = await lateWriter({ silent: true });
  await settle(400);
  assert.ok(logs.some(l => l.startsWith("writer catalog:") && l.includes(`${A.slice(0, 8)}'s catalog not answered: asked again by the door`)), `the unanswered catalog read is said: ${logs.filter(l => l.includes("catalog")).join(" | ")}`);
  assert.ok(openedFeed(A), "asked again, answered: A's listed board feed opened");
  assert.ok(logs.some(l => l.startsWith("writer gathered:") && l.includes(A.slice(0, 8))), "the late writer's gathering is said");
});

test("CONTROL: a writer found late whose catalog answers at once — its listed feed opened (both builds)", async () => {
  const { A } = await lateWriter({ silent: false });
  await settle(200);
  assert.ok(openedFeed(A), "A's listed board feed opened");
});

// HANDED TO THE NODE TO KEEP (`keep`, 12-26): a table another writer's catalog names and nothing here opened — its address
// only, never a read.
test("a table another writer's catalog names is known by its address: not opened, nothing asked", async () => {
  const { A, sp } = await lateWriter({ silent: false });
  await settle(200);
  const id = `t-${A}-${ACTS}`;
  assert.ok((await storage.namedByOthers(sp)).includes(id), "its address");
  await settle();
  assert.equal(asks.get(id), undefined, "never asked for");
  assert.ok(!(await storage.others()).some(t => t.id === id), "not open");
});

// A SPACE FROM BEFORE WORK LISTS (v466): a node cannot make the list, and an ask on one not there is lost — a member's
// page makes it, THEN lists itself again (a node reads the list again only when the writers bag moves), once.
test("a space whose writers say no work list is there: this page makes it, then lists itself again; CONTROL: one that says so is left alone", async () => {
  account = { id: "did:me" };
  const opened = async listed => {
    n += 1;
    const sp = { id: `${SPACE.slice(0, -2)}${String(n).padStart(2, "0")}`, kind: "server", self: "ME", name: `s${n}`, tables: { catalog: CATALOG } };
    items = [{ w: "ME", did: "did:me", sealedAt: "open", ...listed }];
    storage.setRoster(sp.id, []);
    await storage.table(BOARD, sp).catch(() => {});
    await settle(100);
    return posts.filter(([id]) => id === sp.id).map(([, name, item]) => [name, item]);
  };
  assert.deepEqual(await opened({}), [["work", null], ["writers", { w: "ME", did: "did:me", list: true }]]);
  assert.deepEqual(await opened({ list: true }), []);
  account = null;
});
