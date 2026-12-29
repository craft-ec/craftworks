// DISCOVER'S LIST OF PUBLIC SPACES COSTS NOTHING ONCE READ (`packages/items.js` `opens`; 12-24: a visitor's Discover
// re-read its list about 6 times a second for as long as a public space was listed — each reading opened a new view of
// the space's key operations, a view taking its feeds in says DATA CHANGED, and the list, held, is made again on that).
// And a feed that FAILED to open is asked for again when it is given again (`storage.readOnly`, R4). The page's real
// `items`, `storage` and `runtime` over a fake node. Run with no node and no page:
//   node --test tools/discover-idle.test.mjs
// `ITEMS_JS`, `STORAGE_JS`: other copies of the files (the negative control: 361673d3's fail one test each).
import test from "node:test";
import { part } from "./parts.mjs";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const load = async (env, name) => import(process.env[env] ? pathToFileURL(process.env[env]).href : new URL(`../packages/${name}.js`, import.meta.url).href);
const page = new EventTarget();
globalThis.addEventListener = (...a) => page.addEventListener(...a);
globalThis.removeEventListener = (...a) => page.removeEventListener(...a);
globalThis.dispatchEvent = e => page.dispatchEvent(e);

const [itemsMod, storageMod, runtime, faultMod] = [await load("ITEMS_JS", "items"), await load("STORAGE_JS", "storage"), await load("", "runtime"), await load("", "fault")];
const proxied = o => new Proxy(o, { get: (t, k) => (k === "then" ? undefined : t[k] ?? (() => undefined)) });
const both = f => Object.assign(f, { strict: f });

// THE NODE: no writer's tail is there (answered so: a feed taken in all the same); `down`: whose does not open now.
const opened = [];
const down = new Set();
let signals = 0;
let dataT = null; // (as `node.js`: one signal for every view, at most once per 150 ms)
const dataChanged = () => (dataT ??= setTimeout(() => ((dataT = null), (signals += 1), dispatchEvent(new Event("craftworks:data"))), 150));
const core = proxied({
  tail_open: (_code, owner, label) => (opened.push(owner), `t-${owner}-${label}`),
  tail_public: id => {
    if (down.has(id.split("-")[1])) throw new Error("the node is away");
  },
  tail_view: id => JSON.stringify({ kind: "get-failed", id }),
  tail_raw: () => [],
  tail_seq: () => 0,
  tail_root_log: () => [],
});
const node = {
  core,
  glue: { CraftworksCore: proxied({ id_name: () => "name" }) },
  ask: async () => ({}),
  listen: () => {},
  WAIT: { hint: 40, show: 80, ask: 1000, answer: 2000 },
  within: (p, ms, dflt = undefined) => Promise.race([p, new Promise(r => setTimeout(r, ms, dflt))]),
  contract: async id => ({ kind: "get-failed", id, held: true }),
  onContract: () => () => {},
  changed: () => {},
  dataChanged,
  bytes: x => x,
  hex: x => x,
};
const SPACE = { id: "5a".repeat(32), name: "Paper", governance: { kind: "owner", owner: "did:craftec:a" } };
let reads = 0; // how often the list was read
const parts = {
  node,
  index: proxied({ spaces: both(async () => ((reads += 1), [SPACE])), pointers: both(async () => [{ w: "A" }]), watch: async () => {} }),
  roles: { ofPublic: both(async () => ({ state: { s: "present" }, settled: Promise.resolve(), isPublic: () => true, onChange: () => {} })) },
  space: proxied({ owner: both(async d => d.governance.owner), tables: { catalog: "catalog", members: "members", channel: "channel" }, tableOf: (d, n) => `x${d.id.slice(0, 12)}-${n}`, account: both(async () => null), mine: both(async () => []), me: both(async () => null) }),
  moderation: { lists: async () => null },
  kinds: proxied({ attaching: () => ["caption"] }),
  directory: { devices: both(async () => []), onDevices: () => {}, rows: () => [] },
  "feed-glue": { default: async () => {}, named_behind_feeds: () => [], merge_feeds: feeds => feeds.map(([o]) => o) },
  lifecycle: { on: () => {}, transition: () => {} },
};
const ctx = { log: () => {}, failed: () => {}, apps: [], require: async n => parts[n] ?? (await part(n, ctx)) ?? proxied({}) };
runtime.install(ctx, { handled: () => "transient", stateOf: () => "failed", theme: async () => proxied({}) });
parts.fault = await faultMod.start(ctx);
parts.fault.reportTo(() => {});
parts.storage = await storageMod.start(ctx);
const wait = ms => new Promise(r => setTimeout(r, ms));

test("the list, read and drawn again on every change, comes to rest", async () => {
  const items = await itemsMod.start(ctx);
  // A SCREEN (`ctx.view`): on every DATA CHANGE the list is asked for again.
  const ask = () => items.publicSpaces();
  addEventListener("craftworks:data", ask);
  await ask();
  await wait(1200);
  assert.ok(opened.includes("A"), "the space's key operations read from its listed writer");
  const [r, s] = [reads, signals];
  assert.ok(s > 0, "its feed arriving said DATA CHANGED");
  await wait(1500);
  removeEventListener("craftworks:data", ask);
  assert.deepEqual([reads - r, signals - s], [0, 0], "with nothing changed: no reading of the list, no signal");
});

test("a feed that failed to open is asked for again when it is given again", async () => {
  down.add("B");
  const t = parts.storage.readOnly("x-pub-keyops");
  await t.add(["B"]);
  down.delete("B");
  const before = opened.filter(o => o === "B").length;
  await t.add(["B"]);
  await wait(50);
  assert.ok(opened.filter(o => o === "B").length > before, "asked for again");
});
