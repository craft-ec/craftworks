// A STANDING WAIT LOOKS RARELY (`packages/node.js` `standing`; onlyabrak, 12-30: "asking for things that have been created
// only"). A tail's next step nobody may have made is pushed here once it is; looked for only against a lost push (live k90 r5
// #2 on 8476bff): once the node is idle, then 30 s, 1, 2, 4 … 30 min after each "not there", and soon after its writer is
// seen writing (`stir`). And a piece "not there" is remembered (`get`'s `forget`), until it is put from here. No node needed:
//   node --test tools/node-copy-standing.test.mjs
// `NODE_JS`: another copy of the file (the control: 4dabdb5a's asks 7 times in the first minute, then 2 a minute for ever).
import test from "node:test";
import { part } from "./parts.mjs";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const load = async p => import(p.startsWith("file:") ? p : pathToFileURL(p).href);
const faultMod = await load(new URL("../packages/fault.js", import.meta.url).href);
const nodeMod = await load(process.env.NODE_JS ?? new URL("../packages/node.js", import.meta.url).href);
globalThis.addEventListener ??= () => {};
globalThis.dispatchEvent ??= () => true;
globalThis.CustomEvent ??= class CustomEvent {
  constructor(type, init) {
    this.type = type;
    this.detail = init?.detail;
  }
};
globalThis.location ??= { protocol: "http:", host: "127.0.0.1:1", hostname: "127.0.0.1" };
globalThis.performance ??= { now: () => Date.now() };
// THE NETWORK: each tail's next-step copy, made (answered "got") from `madeAt[copy]` on; its UPDATE answered.
const madeAt = new Map();
const sent = new Map();
const asks = copy => sent.get(copy) ?? 0;
globalThis.WebSocket = class {
  constructor() {
    setTimeout(() => this.onopen?.(), 0);
  }
  send(f) {
    const id = String(f);
    sent.set(id, (sent.get(id) ?? 0) + 1);
    const said = id.startsWith("PUT") ? { kind: "put", key: id.slice(4) } : id.startsWith("UPD") ? { kind: "updated", key: id.slice(4) } : { kind: Date.now() >= (madeAt.get(id) ?? Infinity) ? "got" : "get-failed", id };
    setTimeout(() => this.onmessage?.({ data: new TextEncoder().encode(JSON.stringify(said)).buffer }), 2);
  }
  close() {}
};
// THE CORE: tail X held at 3 until its copy (`copy(X)`) is taken; then held at 4.
const held = new Map();
const copyOf = x => x.slice(0, 2).repeat(32).replace(/^../, "cc");
const hexOf = b => Buffer.from(b).toString("hex");
const glue = {
  default: async () => {},
  hex_of: hexOf,
  bytes_of: h => new Uint8Array(Buffer.from(h, "hex")),
  ws_url: () => "ws://x",
  CraftworksCore: class {
    static id_name(b) {
      return hexOf(b);
    }
    static id_bytes(k) {
      return new Uint8Array(Buffer.from(k, "hex"));
    }
    take(data) {
      return new TextDecoder().decode(data);
    }
    frames_get(id) {
      return [0, [hexOf(id)]];
    }
    frames_follow(id) {
      return [0, [hexOf(id)]];
    }
    versioned_wanted(id, named) {
      return (held.get(hexOf(id)) ?? 3) >= named ? null : copyOf(hexOf(id));
    }
    versioned_take(id) {
      const x = hexOf(id);
      if (Date.now() < (madeAt.get(copyOf(x)) ?? Infinity)) return null;
      held.set(x, 4);
      return [`UPD ${x}`];
    }
    tail_view() {
      throw new Error("not in this test");
    }
  },
};
const ctx = {
  params: new URLSearchParams(),
  log: () => {},
  failed: () => {},
  background: (w, p) => Promise.resolve(p).catch(() => {}),
  optional: (w, f, fb) => Promise.resolve().then(() => (typeof f === "function" ? f() : f)).catch(() => (typeof fb === "function" ? fb() : fb)),
  require: async name => (name === "fault" ? fault : name === "core-glue" ? glue : (await part(name, ctx)) ?? new Uint8Array(0)),
};
const fault = await faultMod.start(ctx);
fault.reportTo(() => {});
const node = await nodeMod.start(ctx);
const sleep = ms => new Promise(r => setTimeout(r, ms));
// A waiter (`storage`'s): stands on the tail's next step until it holds step 4 (its catalog then lists the table) or
// `ended()`.
const waiter = (x, ended = () => false) => () => (ended() || (held.get(x) ?? 3) >= 4 ? null : (held.get(x) ?? 3) + 1);

test("a standing wait looks rarely while it stands — a step made later is read — and stops once read", { timeout: 120000 }, async () => {
  const X = "ab".repeat(32);
  const C = copyOf(X);
  const t0 = Date.now();
  madeAt.set(C, t0 + 40000); // made AFTER its first two looks (once idle, 30 s after), its push lost
  node.versioned(X, 4, "(test: a table not listed yet)", waiter(X));
  // (ONE wait a tail however many wait on it: a second waiter adds no ask.)
  node.versioned(X, 4, "(test: another table)", waiter(X));
  await sleep(50000);
  assert.equal(asks(C), 2, "looked for once idle and 30 s later — one wait for both waiters");
  await sleep(50000);
  assert.equal(held.get(X), 4, `the step made at 40 s is read while the wait stands (asked ${asks(C)} times)`);
  assert.equal(asks(C), 3, "the third look, a minute after the second, reads it; then nothing is asked");
});

test("its writer seen writing, it is looked for soon; another's writing, or a second sign at once, asks nothing", { timeout: 60000 }, async () => {
  const W = "a7".repeat(32);
  const C = copyOf(W);
  node.versioned(W, 4, "(test: a quiet writer)", waiter(W), "writer-1");
  await sleep(36000);
  assert.equal(asks(C), 2, "its first two looks");
  madeAt.set(C, Date.now());
  node.stir("writer-2");
  await sleep(4500);
  assert.equal(asks(C), 2, "another writer's push says nothing of it");
  node.stir("writer-1");
  node.stir("writer-1");
  await sleep(4500);
  assert.equal(held.get(W), 4, "its writer's push: looked for 2 s after, and read");
  assert.equal(asks(C), 3);
});

test("a piece not there is remembered, longer each time, and asked at once when it was put from here", { timeout: 20000 }, async () => {
  const P = "5e".repeat(32);
  const forget = n => (n < 2 ? 0 : 60000);
  for (let i = 0; i < 6; i++) assert.equal((await node.get(P, "(test: a piece)", { forget })).kind, "get-failed");
  assert.equal(asks(P), 2, "asked twice, then answered from memory");
  madeAt.set(P, Date.now());
  assert.equal((await node.get(P, "(test: a piece)", { forget })).kind, "get-failed", "still remembered: nobody said it is there");
  await node.ask([`PUT ${P}`], x => x.kind === "put", "(test: put back)");
  assert.equal((await node.get(P, "(test: a piece)", { forget })).kind, "got", "put from here: there");
});

test("a standing wait that ends asks nothing after; CONTROL: no wait, no ask", { timeout: 60000 }, async () => {
  const Y = "cd".repeat(32);
  const C = copyOf(Y);
  let over = false;
  node.versioned(Y, 4, "(test: a wait that ends)", waiter(Y, () => over));
  await sleep(4000);
  assert.equal(asks(C), 1, "looked for while it stood");
  over = true;
  await sleep(34000);
  assert.equal(asks(C), 1, "nothing asked after it ended");
  // CONTROL: a waiter that does not stand — no ask at all.
  const Z = "ef".repeat(32);
  node.versioned(Z, 4, "(test: nothing waits)", () => null);
  await sleep(3000);
  assert.equal(asks(copyOf(Z)), 0, "no wait, no ask");
});
