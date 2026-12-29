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
    auth: { identity, onJoined: f => (joined = f), onJoining: () => {}, check: Object.assign(async () => null, { strict: async () => null }) },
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
  for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r));
  assert.deepEqual(calls.filter(([c]) => c === "epochHold"), [], "no generation held by the page (the identity opens the escrows)");
  assert.deepEqual(calls.filter(([c]) => c === "accountEscrowsOpen"), [["accountEscrowsOpen", 2]], "the two escrows handed to the identity, once");
  assert.ok(!calls.some(([c]) => c === "page tree reconcile"), "no tree on the page reconciled");
  assert.ok(calls.some(([c]) => c === "decide"), "its node asked to place it");
});

// THE EPOCHS FROM BEFORE THE TREE (12-26, live: an account last used on v441 listed no space after its words login): the
// walk over the channel's `e/` escrows, each epoch's commit carrying the next one's. What was reached is kept, whether
// the last log was read or not; an identity that does not keep them never stops the login (its credential is written).
for (const [name, unread, keeps, want] of [["each epoch's, to the newest", null, true, [0, 1, 2]], ["those before a log not read", 1, true, [0, 1]], ["the login going on when none is kept", null, false, [0, 1, 2]]])
  test(`a words login opens the epochs from before the account's tree: ${name}`, async () => {
    const kept = [];
    let joined = null, credentialed = 0;
    const commits = { s0: "s1", s1: "s2" }; // (an escrow here is the secret itself)
    const identity = new Proxy(
      { deviceMember: async () => ({ deviceMember: { seed: "00" } }), readKeyLog: async () => true, onWordsChanged: () => {}, accountEpochsKeep: async e => { if (!keeps) throw new Error("no answer"); return kept.push(...e), e.length; } },
      { get: (o, k) => o[k] ?? (async () => null) },
    );
    const channel = { rows: () => [{ key: "info", value: "i" }, { key: "e/000000000000", value: "s0" }], decided: async () => ({ s: "present" }), state: { s: "present" } };
    const mods = {
      auth: { identity, onJoined: f => (joined = f), onJoining: () => {}, check: Object.assign(async () => null, { strict: async () => null }) },
      storage: { table: async () => channel, log: async (_n, owner) => ({ rows: () => (unread != null && owner === `s${unread}` ? [] : [{ key: "open", value: "{}" }]), reread: async () => {} }) },
      lifecycle: { state: () => ({ s: "UNKNOWN" }), transition: () => {}, on: () => {} },
      fault: { Fault: class extends Error {}, attempt: async (_a, _b, f) => f(0) },
      space: { tables: { channel: "ch" }, account: Object.assign(async () => null, { strict: async () => null }) },
      ordering: { open: async ({ owner }) => ({ from: () => (commits[owner] && owner !== `s${unread}` ? [{ entry: JSON.stringify({ commit: "c", next: commits[owner] }) }] : []) }) },
      node: { core: { idlog_state: () => new Uint8Array(), device_credential: () => new Uint8Array() }, glue: { epoch_log_public: s => s, CraftworksCore: { account_words_enc: () => new Uint8Array(32), account_escrow_open: (_e, blob) => blob } }, hex: x => String(x), bytes: x => x },
      "idlog-wasm": null,
      "devices-wasm": null,
      members: { deviceMember: () => "aa" },
      directory: { devicesPut: async () => void credentialed++, publish: async () => {} },
      health: { report: () => {} },
    };
    const ctx = {
      require: async n => mods[n],
      optional: async (_w, p, fb) => { try { return await (typeof p === "function" ? p() : p); } catch { return fb(); } },
      background: (_w, p) => Promise.resolve(p).catch(() => {}), log: () => {}, failed: () => {}, total: (_n, _fb, f) => f,
    };
    await (await load(KEYS)).start(ctx);
    await joined({ entropy: new Uint8Array(16), did: "did", node: "00", fresh: false });
    assert.deepEqual(kept.map(([e, s]) => [e, s]), keeps ? want.map(e => [e, `s${e}`]) : []);
    assert.equal(credentialed, 1, "this device's credential written");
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
      auth: { identity, onJoined: () => {}, onJoining: () => {}, check: Object.assign(async () => session, { strict: async () => session }), logout: async () => {} },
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

// A PAGE THAT FINDS THE KEY LOG ON ANOTHER KEY ASKS ITS NODE UNTIL ITS IDENTITY HOLDS IT, then starts again (G2c 4a unit
// 3, live k87-resume on 46f07a8 + the follow fix, 12-14): the page reopened after a removal asked once at its first read
// ("not kept here yet"), its node kept the key 70 s later, and the page wrote on the old key until the probe's end (card
// and directory writes refused NotThisKey). Here its node keeps the key at the third ask: the session starts again.
// CONTROL: `KEYS_JS` = 46f07a8's keys.js (one ask at the read) — never started again.
test("a page whose key log names another data key asks its node until it is kept, then starts again", async () => {
  const restarts = [];
  let asks = 0;
  const identity = new Proxy(
    {
      deviceMember: async () => ({ deviceMember: { seed: "00" } }),
      readKeyLog: async () => true,
      decide: async () => ((asks += 1), { why: asks >= 3 ? "the new key kept" : "moving" }),
      who: async () => ({ unlocked: { data: asks >= 3 ? "ee" : "dd" } }),
      onWordsChanged: () => {},
    },
    { get: (o, k) => o[k] ?? (async () => null) },
  );
  const life = { state: () => ({ s: "MEMBER" }), transition: () => {}, on: () => {} };
  const session = { did: "did:x", didBytes: "d", member: "aa", data: "dd" };
  class Fault extends Error {
    constructor(kind, msg) {
      super(msg);
      this.kind = kind;
    }
  }
  const attempt = async (_a, _b, f, o) => {
    const tries = o?.policy?.["not-yet"]?.tries ?? 1;
    for (let i = 0; ; i++) {
      try {
        return await f(i);
      } catch (e) {
        if (e.kind !== "not-yet" || i + 1 >= tries) throw e;
      }
    }
  };
  const mods = {
    auth: { identity, onJoined: () => {}, onJoining: () => {}, check: Object.assign(async () => session, { strict: async () => session }), restart: async why => restarts.push(why) },
    storage: { table: async () => ({ rows: () => [] }) },
    lifecycle: life,
    fault: { Fault, attempt },
    space: { tables: { channel: "ch" }, account: Object.assign(async () => null, { strict: async () => null }) },
    ordering: {},
    node: { core: { account_devices_now: () => JSON.stringify({ devices: [{ node: "aa", cred: "c1", member: "m1" }], seq: 1, data: "ee" }), account_devices_ever: () => ["aa"] }, glue: {}, hex: x => String(x), bytes: x => x },
    "idlog-wasm": null,
    "devices-wasm": null,
    directory: { devicesRead: async () => ({ creds: [], marked: true }), onDevices: () => {}, devicesPut: async () => {} },
    theme: { ask: async () => {} },
  };
  const bg = [];
  const ctx = { require: async n => mods[n], optional: async (_w, p, fb) => { try { return await (typeof p === "function" ? p() : p); } catch { return fb(); } }, background: (_w, p) => (bg.push(p), Promise.resolve(p).catch(() => {})), log: () => {}, failed: () => {}, total: (_n, _fb, f) => f };
  const keys = await (await load(KEYS)).start(ctx);
  await keys.ready();
  for (let i = 0; i < 20; i++) await Promise.allSettled(bg);
  assert.equal(asks, 3, `its node asked until the key was kept (${asks} asks)`);
  assert.equal(restarts.length, 1, "the session started again on the new key, once");
});

// WHAT ONLY THE WORDS GIVE GOES WITH THE LOGIN ITSELF (12-29: a page closed within seconds of a words login left a device
// logged in and on no account, for good): the member's seed, its credential and the words' encryption seed are asked for
// right behind it. And the page AFTER one closed so lists the device by the credential its
// identity kept, where its card does not list it and where it reads no devices at all (a registration cut short).
// CONTROL: `KEYS_JS` = 3b2341ab's keys.js (nothing goes with the login).
test("a login's credential goes with the login, and the next page lists the device by it", async () => {
  for (const cut of ["words", "registration"]) {
    let withLogin = null, listed = false;
    const puts = [], asks = [];
    const identity = new Proxy(
      { deviceMember: async () => (asks.push("member"), { deviceMember: { seed: "00" } }), deviceCredKeep: async c => void asks.push(`keep ${c}`), accountEscrowsOpen: async (_enc, rows) => (asks.push(`escrows ${rows.length}`), 0), readKeyLog: async () => true, deviceCred: async () => "c1aa", onWordsChanged: () => {} },
      { get: (o, k) => o[k] ?? (async () => null) },
    );
    const session = { did: "did:x", didBytes: "d", member: "aa", data: "dd" };
    const mods = {
      auth: { identity, onJoined: () => {}, onJoining: f => (withLogin = f), check: Object.assign(async () => session, { strict: async () => session }) },
      storage: { table: async () => ({ rows: () => [] }) },
      lifecycle: { state: () => ({ s: "MEMBER" }), transition: () => {}, on: () => {} },
      fault: { Fault: class extends Error {}, attempt: async (_a, _b, f) => f(0) },
      space: { tables: { channel: "ch" }, account: Object.assign(async () => null, { strict: async () => null }) },
      ordering: {},
      node: {
        core: {
          idlog_state: () => new Uint8Array(), device_credential: () => "c1aa",
          account_devices_now: () => (listed ? JSON.stringify({ devices: [{ node: "aa", cred: "c1", member: "m1" }], seq: 0, data: "dd" }) : cut === "words" ? JSON.stringify({ devices: [], seq: 0, data: "dd" }) : null),
          account_devices_ever: () => [],
        },
        glue: { CraftworksCore: { account_words_enc: () => new Uint8Array(32) } }, hex: x => String(x), bytes: x => x,
      },
      "idlog-wasm": null,
      "devices-wasm": null,
      members: { deviceMember: () => "aa" },
      directory: { devicesRead: async () => ({ creds: [], marked: false }), onDevices: () => {}, devicesPut: async (_d, creds) => (puts.push(...creds), (listed = true)), publish: async () => {} },
    };
    const ctx = { require: async n => mods[n], optional: async (_w, p, fb) => { try { return await (typeof p === "function" ? p() : p); } catch { return fb(); } }, background: (_w, p) => Promise.resolve(p).catch(() => {}), log: () => {}, failed: () => {}, total: (_n, _fb, f) => f };
    const keys = await (await load(KEYS)).start(ctx);
    assert.ok(withLogin, "asks go with a login");
    await new Promise(r => setImmediate(r));
    const ask = await withLogin({ entropy: new Uint8Array(16), did: "did", node: "00", fresh: cut === "registration" });
    asks.length = 0;
    ask();
    assert.deepEqual(asks, ["member", "keep c1aa", ...(cut === "words" ? ["escrows 0"] : [])], "asked at once, in this order, none waited for");
    assert.equal((await keys.ready())?.me, 0, `on its account (${cut})`);
    assert.deepEqual(puts, ["c1aa"], "listed by the credential kept, once");
  }
});
