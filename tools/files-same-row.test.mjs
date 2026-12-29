// A FILE's ROW IS CHANGED OVER THE ROW AS IT STANDS WHEN WRITTEN (`files.publicity`; storage.js `writeRows`, a value that
// is a function). A file attached in a space: its row written (`adopt`, n -2), then its item's domain put on it
// (`publicity`) while the NODE re-keyed the same row in the same feed. The page's step was refused (the identity had signed
// the node's) and made again on top, with the row as read before: the old key back for good, the node holding its work for
// done. 12-28, Freenet 1.0.0, two runs of two. Run with no node and no page:   node --test tools/files-same-row.test.mjs
// `FILES_JS`, `STORAGE_JS`: other copies (the negative control: 10bb91dc's files.js — the old key back).
import test, { after } from "node:test";
import { part } from "./parts.mjs";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const load = async p => import(p.startsWith("file:") ? p : pathToFileURL(p).href);
const at = p => new URL(`../packages/${p}`, import.meta.url).href;
globalThis.addEventListener ??= () => {};
globalThis.dispatchEvent ??= () => true;
globalThis.CustomEvent ??= class CustomEvent {
  constructor(type, init) {
    this.type = type;
    this.detail = init?.detail;
  }
};
globalThis.navigator ??= {};
const [faultMod, storageMod, filesMod] = await Promise.all([load(at("fault.js")), load(process.env.STORAGE_JS ?? at("storage.js")), load(process.env.FILES_JS ?? at("files.js"))]);
const enc = new TextEncoder();
const dec = new TextDecoder();
const proxied = o => new Proxy(o, { get: (t, k) => (k === "then" ? undefined : t[k] ?? (() => undefined)) });

const CATALOG = `x${"5a".repeat(6)}-tables`;
const FILES = `x${"5a".repeat(6)}-files`;
const isFiles = id => String(id).endsWith(FILES);
// THIS WRITER's FEED of `files`, two hands on it (this page, its node): as the network has it (`net`) and as the page
// holds it (`held`): row key → its version, `{ seq, value }`. The identity signs a step number once (`signed`).
const net = { seq: 1, rows: new Map() };
let held = { seq: 1, rows: new Map() };
let signed = 1;
let nodeFirst = null; // what the node does as the page's next step reaches the identity
let next = null;
const read = () => void (held = { seq: net.seq, rows: new Map(net.rows) });
const steps = [];
const land = (who, seq, rows) => {
  steps.push(`${who} ${seq}`);
  net.seq = seq;
  for (const [k, v] of rows) net.rows.set(k, v);
};
const row = () => JSON.parse(net.rows.get("k/f1").value);
const core = proxied({
  tail_open: (_code, owner, label) => `t-${owner}-${label}`,
  tail_view: id => JSON.stringify({ kind: "tail", id, tail: { id, seq: isFiles(id) ? held.seq : 1, rows: [...(isFiles(id) ? held.rows.keys() : [])], root: null, pending: 1 } }),
  tail_raw: id => (isFiles(id) ? [...held.rows].map(([k, v]) => [enc.encode(k), enc.encode(JSON.stringify(v))]) : []),
  tail_seq: () => 0,
  tail_root_log: () => [],
  tail_next: () => held.seq + 1,
  tail_pending: () => 0,
  tail_prepare: (_id, k, v) => ((next = { seq: held.seq + 1, rows: [[dec.decode(k), JSON.parse(dec.decode(v))]] }), { params: "p", seq: next.seq, valueHash: "h" }),
  tail_commit: () => (land("page", next.seq, next.rows), read(), ["update", []]),
});
const node = {
  core,
  glue: proxied({
    CraftworksCore: proxied({ table_writers: () => "[]", reading_dids: l => l, space_writers: () => "[]", id_name: () => "name", catalog_place: () => "listed", flush_at: () => 32, flush_due: () => false }),
    file_constants: () => JSON.stringify({ inlineMax: 1, gen: 1, extra: 1 }),
    file_key_row: (k, v) => JSON.stringify({ ...JSON.parse(v), id: k.slice(2) }),
    file_key_row_write: (id, r, now) => [`k/${id}`, JSON.stringify({ ...JSON.parse(r), id: undefined, at: now })],
  }),
  ask: async () => ({ kind: "updated" }),
  listen: () => {},
  idle: () => new Promise(() => {}),
  WAIT: { hint: 40, show: 80, ask: 1000, answer: 2000 },
  within: (p, ms, dflt = undefined) => Promise.race([p, new Promise(r => setTimeout(r, ms, dflt))]),
  contract: async id => (isFiles(id) && read(), { held: true }),
  onContract: () => () => {},
  changed: () => {},
  dataChanged: () => {},
  bytes: x => x,
  hex: x => x,
};
const identity = {
  sign: async (_params, seq) => {
    nodeFirst?.();
    nodeFirst = null;
    return seq <= signed ? { refused: `WouldFork { last_seq: ${signed} }` } : ((signed = seq), { signed: "sig" });
  },
  writing: async () => ({}),
  decide: async () => ({}),
};
const versions = feeds => feeds.flatMap(([, rows]) => rows.map(([k, v]) => ({ key: k, v: JSON.parse(dec.decode(v)) }))).filter(x => x.v.value !== null);
const feed = {
  default: async () => {},
  named_behind_feeds: () => [],
  version: (_w, seq, _after, value) => enc.encode(JSON.stringify({ seq, value: value === undefined ? null : dec.decode(value) })),
  names: () => "",
  merge_feeds: feeds => versions(feeds).map(({ key, v }) => ({ key, value: enc.encode(v.value), id: String(v.seq) })),
  ranked_feeds: feeds => versions(feeds).map(({ key, v }) => ({ key, versions: [{ value: enc.encode(v.value), id: String(v.seq) }] })),
};
const ID = "5a".repeat(32);
const sp = { id: ID, idBytes: ID, kind: "server", self: "ME", name: "s", tables: { catalog: CATALOG } };
const said = [];
const mods = {
  node,
  access: { allowed: async () => true, key: async () => ({ key: "k" }), keyAt: async () => ({ epoch: 0, key: "k" }) },
  auth: { identity },
  index: { OPEN: "open", spacePointers: Object.assign(async () => [{ w: "ME", sealedAt: "open", list: true }], { strict: async () => [{ w: "ME", sealedAt: "open", list: true }] }), watchSpace: async () => {}, spacePoint: async () => {} },
  directory: { devices: Object.assign(async () => [], { strict: async () => [] }), onDevices: () => {}, rows: () => [] },
  space: { tables: { catalog: "catalog", members: "members", channel: "channel" }, tableOf: () => FILES, shared: s => !!s?.id, mine: async () => [sp], account: Object.assign(async () => null, { strict: async () => null }) },
  blocks: { fetch: async () => {}, put: async () => {} },
  "feed-glue": feed,
  lifecycle: { on: () => {}, transition: () => {}, logOnce: () => {}, state: () => undefined },
};
const ctx = {
  log: () => {},
  failed: (w, e) => said.push(`${w}: ${e?.message ?? e}`),
  say: e => String(e?.message ?? e),
  background: (_w, p) => Promise.resolve(p).catch(() => {}),
  optional: (_w, f, fb) => Promise.resolve().then(() => (typeof f === "function" ? f() : f)).catch(() => (typeof fb === "function" ? fb() : fb)),
  total: (_w, _fb, f) => f,
  least: states => states[0],
  cache: (m, k, f) => (m.has(k) ? m.get(k) : (m.set(k, f()), m.get(k))),
  require: async name => mods[name] ?? (await part(name, ctx)) ?? proxied({}),
};
mods.fault = await faultMod.start(ctx);
mods.fault.reportTo(() => {});
mods.storage = await storageMod.start(ctx);
const files = await filesMod.start(ctx);
mods.storage.setRoster(sp.id, []);

const OLD = { key: "aa", root: "r1", h: "c1", n: -2 };
const NEW = { key: "bb", root: "r2", h: "c1", n: 0 };
const start = (...rows) => {
  steps.length = 0;
  for (const r of rows) land("start", net.seq + 1, [["k/f1", { seq: net.seq + 1, value: JSON.stringify(r) }]]);
  signed = net.seq;
  read();
};
// THE NODE's RE-KEY: its step signed as the page's reaches the identity, landed a moment later.
const rekey = to => {
  const seq = (signed += 1);
  setTimeout(() => land("node", seq, [["k/f1", { seq, value: JSON.stringify(to) }]]), 60);
};
const ref = { id: "f1", in: ID, key: "aa", root: "r1", h: "c1" };

test("the node re-keys a file as its item's domain is put on its row: the new key stays, with the domain", async () => {
  start(OLD);
  await mods.storage.table(FILES, sp);
  nodeFirst = () => rekey(NEW);
  await files.publicity([ref], sp, false, "text");
  assert.deepEqual(steps.slice(-2).map(s => s.split(" ")[0]), ["node", "page"], "the page's step was made again over the node's");
  const { key, root, n, dom } = row();
  assert.deepEqual({ key, root, n, dom }, { key: "bb", root: "r2", n: 0, dom: "text" });
});

test("CONTROL: nothing else written meanwhile — the row as it was, with the new domain (both builds)", async () => {
  const was = row();
  await files.publicity([ref], sp, false, "wiki");
  const { key, root, n, dom } = row();
  assert.deepEqual({ key, root, n, dom }, { key: was.key, root: was.root, n: was.n, dom: "wiki" });
});

// (A table's quiet flush is a page timer: the file ends with its tests.)
after(() => setTimeout(() => process.exit(process.exitCode ?? 0), 0));
