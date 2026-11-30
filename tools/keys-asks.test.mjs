// THE ACCOUNT's TREE IS ITS NODE's (G2c 3d, FOUNDATION "ONE PICTURE, ONE DECIDER"): a WORDS LOGIN (`keys` — its
// `enroll`) holds no generation from the page — the channel's `g/<n>` escrows and the words' encryption seed are handed
// to the IDENTITY (`accountEscrowsOpen`), which opens and holds each — and the device is placed by its NODE (`decide`),
// never by a tree on the page (`members.account().reconcile()`). Before 3d (87c26f2) keys.js opened every escrow itself
// and held it with a page `EpochHold` — a page hold that, deeper than the node's mark, cleared it.
// Run with no node and no page:   node --test tools/keys-asks.test.mjs
// `KEYS_JS`: another copy of the file (the negative control: 87c26f2's — it holds each escrow from the page).
import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const KEYS = process.env.KEYS_JS ?? new URL("../packages/keys.js", import.meta.url).href;
const load = async p => import(p.startsWith("file:") ? p : pathToFileURL(p).href);
globalThis.addEventListener ??= () => {};
globalThis.dispatchEvent = () => true;
globalThis.CustomEvent ??= class CustomEvent {
  constructor(type, init) {
    this.type = type;
    this.detail = init?.detail;
  }
};

test("a words login hands its escrows to the identity, holds none itself, and asks its node to place it", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const calls = [];
  let joined = null;
  const rows = [
    { key: "g/16777216", value: "e1" },
    { key: "g/16777217", value: "e2" },
    { key: "o/x", value: "op" },
  ];
  const channel = { rows: () => rows, decided: async () => ({ s: "present" }), reread: async () => {}, state: { s: "present" }, put: async () => {} };
  const identity = new Proxy(
    {
      deviceMember: async () => ({ deviceMember: { seed: "00" } }),
      readKeyLog: async () => true,
      accountEscrowsOpen: async (enc, escrows) => (calls.push(["accountEscrowsOpen", escrows.length]), escrows.length),
      epochHold: async () => (calls.push(["epochHold"]), { saved: true }),
      decide: async () => (calls.push(["decide"]), { placed: true }),
      onWordsChanged: () => {},
    },
    { get: (o, k) => o[k] ?? (async () => null) },
  );
  const life = { state: () => ({ s: "UNKNOWN" }), transition: () => {}, on: () => {} };
  const members = {
    deviceMember: () => "aa",
    me: async () => null,
    account: async () => ({ reconcile: async () => (calls.push(["page tree reconcile"]), {}) }),
  };
  const mods = {
    auth: { identity, onJoined: f => (joined = f), check: Object.assign(async () => null, { strict: async () => null }) },
    storage: { table: async () => channel },
    lifecycle: life,
    fault: { Fault: class extends Error {}, attempt: async (_a, _b, f) => f(0) },
    space: { tables: { channel: "ch" }, account: Object.assign(async () => null, { strict: async () => null }) },
    ordering: {},
    node: { core: { idlog_state: () => new Uint8Array(), device_credential: () => new Uint8Array() }, glue: { CraftworksCore: { account_words_enc: () => new Uint8Array(32), account_escrow_open: () => new Uint8Array(32) } }, hex: x => String(x), bytes: x => x },
    "idlog-wasm": null,
    "devices-wasm": null,
    members,
    directory: { devicesPut: async () => {}, publish: async () => {} },
    index: { health: () => {} },
  };
  const ctx = {
    require: async n => mods[n],
    optional: async (_w, p, fb) => {
      try {
        return await (typeof p === "function" ? p() : p);
      } catch {
        return fb();
      }
    },
    background: (_w, p) => Promise.resolve(p).catch(() => {}),
    log: () => {},
    failed: () => {},
    total: (_n, _fb, f) => f,
  };
  await (await load(KEYS)).start(ctx);
  assert.ok(joined, "keys listens for a login");
  await joined({ entropy: new Uint8Array(16), did: "did", node: "00", fresh: false });
  t.mock.timers.tick(1000);
  await new Promise(r => setImmediate(r));
  await new Promise(r => setImmediate(r));
  assert.deepEqual(calls.filter(([c]) => c === "epochHold"), [], "no generation held by the page (the identity opens the escrows)");
  assert.deepEqual(calls.filter(([c]) => c === "accountEscrowsOpen"), [["accountEscrowsOpen", 2]], "the two escrows handed to the identity, once");
  assert.ok(!calls.some(([c]) => c === "page tree reconcile"), "no tree on the page reconciled");
  assert.ok(calls.some(([c]) => c === "decide"), "its node asked to place it");
});

// A DEVICE IN THE MIDDLE OF ITS OWN ROTATION never judges itself removed (live k87-three on 2375): fy, removing fx, read
// the devices list on the key log's NEW key before its own reissued credential was read back, found itself absent, and
// FORGOT everything. With a rotation pending here (`DataPending`) it reads again instead. CONTROL: none pending — a
// device off the list, credentialed once, is removed and forgets (the rule kept for a real removal).
for (const pending of [true, false])
  test(`a device absent from its devices list ${pending ? "during its own rotation reads again" : "with no rotation of its own is removed"}`, async () => {
    const calls = [];
    const node = "aa";
    const identity = new Proxy(
      {
        deviceMember: async () => ({ deviceMember: { seed: "00" } }),
        readKeyLog: async () => true,
        dataPendingRead: async () => (pending ? { data: "11", seq: 1 } : null),
        deviceCred: async () => null,
        mlsLoad: async () => null,
        forget: async () => (calls.push("forget"), { loggedOut: false }),
        onWordsChanged: () => {},
      },
      { get: (o, k) => o[k] ?? (async () => null) },
    );
    const life = { state: () => ({ s: "MEMBER" }), transition: () => {}, on: () => {} };
    const session = { did: "did:x", didBytes: "d", member: node, data: "dd" };
    const mods = {
      auth: { identity, onJoined: () => {}, check: Object.assign(async () => session, { strict: async () => session }), logout: async () => {} },
      storage: { table: async () => ({ rows: () => [] }), refuse: () => calls.push("refuse") },
      lifecycle: life,
      fault: { Fault: class extends Error {}, attempt: async (_a, _b, f) => f(0) },
      space: { tables: { channel: "ch" }, account: Object.assign(async () => null, { strict: async () => null }) },
      ordering: {},
      node: { core: { account_devices_now: () => JSON.stringify({ devices: [], seq: 1 }), account_devices_ever: () => [node] }, glue: {}, hex: x => String(x), bytes: x => x },
      "idlog-wasm": null,
      "devices-wasm": null,
      directory: { devicesRead: async () => ({ creds: [], marked: true }), onDevices: () => {}, devicesPut: async () => {} },
      theme: { ask: async () => {} },
    };
    const ctx = { require: async n => mods[n], optional: async (_w, p, fb) => { try { return await (typeof p === "function" ? p() : p); } catch { return fb(); } }, background: (_w, p) => Promise.resolve(p).catch(() => {}), log: () => {}, failed: () => {}, total: (_n, _fb, f) => f };
    const keys = await (await load(KEYS)).start(ctx);
    await keys.ready();
    await new Promise(r => setImmediate(r));
    if (pending) assert.deepEqual(calls, [], "nothing forgotten, nothing refused: read again");
    else assert.ok(calls.includes("forget"), "control: no rotation of its own — removed, forgotten");
  });
