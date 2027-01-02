// A PAGE LOAD WRITES NO DEVICE LIST THAT HAS NOT CHANGED (12-25, measured: a page load sent 16-18 writes over 64 KB, most of
// them this account's devices contract and its copies, the same each time: the login was announced once per caller of
// `auth.check`, and each announcement wrote the devices again).
//   node --test tools/login-once.test.mjs
// CONTROLS: AUTH_JS / DIRECTORY_JS = an earlier auth.js / directory.js — announced 5 times; written though unchanged.
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath, pathToFileURL } from "node:url";
const pkg = n => fileURLToPath(new URL(`../packages/${n}.js`, import.meta.url));
const load = async p => (await import(pathToFileURL(p).href)).start;
const target = new EventTarget();
globalThis.addEventListener = target.addEventListener.bind(target);
globalThis.dispatchEvent = target.dispatchEvent.bind(target);
globalThis.document ??= { addEventListener() {}, visibilityState: "visible" };
const any = over => new Proxy(over, { get: (o, k) => (k === "then" ? undefined : (o[k] ?? (async () => null))) });
const context = mods => ({
  require: async n => mods[n] ?? any({}),
  optional: async (_w, p, fb) => { try { return await (typeof p === "function" ? p() : p); } catch { return fb(); } },
  background: (_w, p) => Promise.resolve(p).catch(() => {}),
  cache: (m, k, f) => (m.has(k) || m.set(k, f()), m.get(k)),
  log: () => {}, failed: (_w, e) => assert.fail(e), total: (_n, _fb, f) => f,
  route: "/", manifest: {}, params: new URLSearchParams(),
});

test("a login asked for by many at once is opened and announced once", async () => {
  let asks = 0;
  const identity = any({ who: async () => ((asks += 1), { unlocked: { did: "ab", member: "cd".repeat(8), data: "ef" } }) });
  const life = { MACHINES: { build: { events: { pin: { from: [] } } } }, state: () => ({ s: "OPEN" }), transition() {}, on() {}, job: () => ({ now() {} }), keepNow: async () => true, accountsOf: () => null };
  const auth = await (await load(process.env.AUTH_JS ?? pkg("auth")))(
    context({ identity, lifecycle: life, node: any({ glue: { did_of: () => "did:craftec:me" }, bytes: h => h }) }),
  );
  let told = 0;
  addEventListener("craftworks:auth", () => told++);
  const all = await Promise.all([1, 2, 3, 4, 5].map(() => auth.check()));
  assert.equal(asks, 1);
  assert.equal(told, 1, "one login, one announcement");
  assert.ok(all.every(a => a && a === all[0]), "every caller has the same session");
});

// The card names credential "aa"; `held`: what the devices contract, read, holds (null: not there); `members`: the
// account's devices as this device has them.
async function published({ held, members = ["aa"], marked = true }) {
  const hex = b => Buffer.from(b).toString("hex");
  const rows = [{ key: "inbox", value: "11".repeat(32) }, { key: "vouchable", value: "1" }, { key: "nodes", value: JSON.stringify(["aa"]) }, ...(marked ? [{ key: "devices", value: "1" }] : [])];
  const puts = [];
  const t = { rows: () => rows, put: async (key, value) => { puts.push(key); const r = rows.find(x => x.key === key); r ? (r.value = value) : rows.push({ key, value }); }, answer: async () => {}, tailNext: () => 2, state: { s: "present" } };
  const me = { did: "did:craftec:me", didBytes: new Uint8Array([1]) };
  const wrote = [];
  const identity = any({
    readKeyLog: async () => true, readDevices: async () => held != null, devicesMade: () => 0,
    addDevices: async (_d, creds) => wrote.push(creds.map(hex)),
  });
  const glue = { did_of: () => me.did, did_bytes: () => me.didBytes };
  const core = { devices_lacking: (_c, _i, _d, named) => ({ id: "dd", params: new Uint8Array(1), elements: held == null ? [] : Array.from(named).map(hex).filter(c => !held.includes(c)) }) };
  const directory = await (await load(process.env.DIRECTORY_JS ?? pkg("directory")))(
    context({
      auth: { check: async () => me, identity }, storage: { publicTail: async () => t },
      space: { account: { strict: async () => ({ id: me.did, shared: "k" }) } },
      keys: { mustWrite: async () => {}, ready: async () => ({ members: members.map(cred => ({ cred })) }) },
      node: any({ core, glue, hex, didBytes: () => me.didBytes, versionedElement() {}, bytes: h => new Uint8Array(Buffer.from(h, "hex")) }),
      "idlog-wasm": new Uint8Array(1), "devices-wasm": new Uint8Array(1),
    }),
  );
  await directory.publish();
  return { wrote, puts };
}
test("a device list the network holds already is not written again", async () => {
  assert.deepEqual(await published({ held: ["aa"] }), { wrote: [], puts: [] });
});
test("a device added is written, and named on the card", async () => {
  assert.deepEqual(await published({ held: ["aa"], members: ["bb", "aa"] }), { wrote: [["aa", "bb"]], puts: ["nodes"] });
});
test("a device removed is taken off the card", async () => {
  assert.deepEqual((await published({ held: ["aa"], members: ["bb"] })).puts, ["nodes"]);
});
test("a contract not there, short of a device, or not marked on the card is written though the card is right", async () => {
  assert.deepEqual((await published({ held: null })).wrote, [["aa"]]);
  assert.deepEqual((await published({ held: [] })).wrote, [["aa"]]);
  assert.deepEqual(await published({ held: ["aa"], marked: false }), { wrote: [["aa"]], puts: ["devices"] });
});
