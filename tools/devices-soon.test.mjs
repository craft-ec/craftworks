// A MEMBER's DEVICES, NEVER WAITED FOR WHERE THEIR CARD NAMES THEM (`directory.devicesSoon`; 12-30, live: one member's
// devices contract unanswered held every table of a space for 30 s): the card's at once, the contract read behind; it says
// another set, those who watch are told, one who began watching later too.
//   node --test tools/devices-soon.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
const { start } = await import(new URL("../packages/directory.js", import.meta.url));
const wait = ms => new Promise(r => setTimeout(r, ms));

// `contract`: what the devices contract holds when `answer()` is called (null: not there; an Error: never answered).
async function made({ card = ["d1"], marked = true, change = () => {} } = {}) {
  let held = null, answer;
  const asked = [];
  const rows = [{ key: "nodes", value: JSON.stringify(card) }, ...(marked ? [{ key: "devices", value: "1" }] : [])];
  const read = () => (asked.push(1), new Promise((ok, no) => (answer = x => (x instanceof Error ? no(x) : ((held = x), ok(!!x))))));
  const log = new Set();
  const mods = {
    auth: { identity: { readKeyLog: async () => true, devicesMade: () => 0, readDevices: read, keyLogId: async () => "log" } },
    storage: { publicTail: async () => ({ rows: () => rows, answer: async () => {}, state: { s: "present" }, tailNext: () => 1, onChange: () => {} }), empty: () => null },
    space: { account: Object.assign(async () => null, { strict: async () => ({ id: "did:me" }) }), tables: {} },
    node: {
      core: {
        idlog_keys: () => ({ data: "k" }),
        account_devices_step: (_c, _l, _d, creds, listed) => JSON.stringify({ devices: (listed && held?.length ? held : creds) ?? [], unread: null }),
        account_devices_ever: () => held ?? [],
        devices_lacking: () => null,
      },
      glue: { did_of: x => x }, bytes: x => x, hex: x => x, didBytes: x => x,
      WAIT: { hint: 30 },
      within: (p, ms, dflt) => Promise.race([p, new Promise(r => setTimeout(r, ms, dflt))]),
      onContract: () => () => {},
    },
    fault: { Fault: class extends Error {} },
  };
  change(mods);
  const ctx = {
    require: async n => mods[n] ?? {},
    log: (_s, x) => log.add(x?.what),
    background: (_w, p) => Promise.resolve(p).catch(() => {}),
    optional: (_w, f, fb) => Promise.resolve().then(() => (typeof f === "function" ? f() : f)).catch(fb),
    cache: (m, k, f) => (m.has(k) ? m.get(k) : (m.set(k, f()), m.get(k))),
    total: (_w, empty, f) => Object.assign((...a) => Promise.resolve().then(() => f(...a)).catch(empty), { strict: f }),
  };
  globalThis.addEventListener ??= () => {};
  return { d: await start(ctx), answer: x => answer(x), asked };
}

test("the card's devices at once; the contract says the same: nobody told", async () => {
  const { d, answer } = await made();
  let told = 0;
  d.onDevices("a", () => (told += 1));
  assert.deepEqual(await Promise.race([d.devicesSoon("a"), wait(200).then(() => "waited")]), ["d1"]);
  answer(["d1"]);
  await wait(20);
  assert.equal(told, 0);
});

test("the contract names another device: those who watch are told, then and later, and it is given", async () => {
  const { d, answer, asked } = await made();
  const told = [];
  d.onDevices("a", () => told.push("first"));
  await d.devicesSoon("a");
  await d.devicesSoon("a");
  answer(["d1", "d2"]);
  await wait(20);
  assert.deepEqual(told, ["first"]);
  d.onDevices("a", () => told.push("later"));
  assert.deepEqual(told, ["first", "later"]);
  assert.deepEqual(await d.devicesSoon("a"), ["d1", "d2"]);
  assert.equal(asked.length, 1, "read once");
});

test("never answered: the card's still, and what waits for the whole answer says it was not read", async () => {
  const { d, answer } = await made();
  await d.devicesSoon("a");
  answer(new Error("no answer in 30 s"));
  await wait(20);
  assert.deepEqual(await d.devicesSoon("a"), ["d1"]);
  answer(new Error("no answer in 30 s"));
  await wait(20);
  assert.match(d.devicesWhy("a"), /no answer/);
});

test("a card naming none: the contract is waited for", async () => {
  const { d, answer } = await made({ card: [] });
  const p = d.devicesSoon("a");
  assert.equal(await Promise.race([p, wait(50).then(() => "waited")]), "waited");
  answer(["d2"]);
  assert.deepEqual(await p, ["d2"]);
});

test("every device they had: a moment waited at most, those who watch told when it is read", async () => {
  const { d, answer } = await made();
  let told = 0;
  d.onDevices("a", () => (told += 1));
  assert.deepEqual(await Promise.race([d.devicesEverSoon("a"), wait(300).then(() => "waited")]), []);
  answer(["d0", "d1"]);
  await wait(20);
  assert.equal(told, 1);
  assert.deepEqual(await d.devicesEverSoon("a"), ["d0", "d1"]);
});

// A PERSON NOT FOUND AT THE FIRST ASK is looked for until found, and those who show their name are told (12-30, k156: someone
// met just now was shown by their code for good). NEGATIVE CONTROL: 2bb4f6b8's directory.js follows nothing.
test("a name not known yet: their key log is followed, and it is told once when it is there", async () => {
  let there = false, arrived = null, data = 0;
  const { d } = await made({
    card: [],
    change: mods => {
      mods.auth.identity.readKeyLog = async () => there;
      mods.storage.publicTail = async () => ({ rows: () => [{ key: "handle", value: "Bob" }], answer: async () => {}, state: { s: "present" }, tailNext: () => 1, onChange: () => {} });
      mods.node.onContract = (_id, f) => ((arrived = f), () => {});
      mods.node.dataChanged = () => (data += 1);
    },
  });
  assert.match(await d.name("did:craftec:bobbob99"), /^#/);
  let told = 0;
  d.onName("did:craftec:bobbob99", () => (told += 1));
  await wait(20);
  assert.ok(arrived, "their key log followed");
  there = true;
  arrived();
  await wait(20);
  assert.deepEqual([told, data], [1, 1]);
  assert.match(await d.name("did:craftec:bobbob99"), /^Bob#/);
  d.onName("did:craftec:bobbob99", () => (told += 1));
  assert.equal(told, 2, "known already: at once");
});
