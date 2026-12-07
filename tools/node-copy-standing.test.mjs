// A STANDING WAIT ASKS ITS STEP WHILE IT STANDS (`packages/node.js` `standing`, `data::standing_again_ms`, G2c 3c/3d.7 —
// live k90 r5 #2 on 8476bff: B's page asked A's catalog's next step ONCE, not there yet, let it go for 8 minutes; A
// listed its public acts in that step just after, and B was never placed by its own page). A wait on a tail's next step
// (`node.versioned(id, next, why, stands)`, `storage`'s "a writer's catalog does not list this table yet") asks its copy
// at once, then 2, 4, 8, 16, then every 30 s after each "not there" — never let go while it stands — and stops the
// moment it is read or the wait ends. Run with no node:
//   node --test tools/node-copy-standing.test.mjs
// `NODE_JS`: another copy of the file (the negative control: 8476bff's — a copy made after its four asks is never read).
import test from "node:test";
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
    const said = id.startsWith("UPD") ? { kind: "updated", key: id.slice(4) } : { kind: Date.now() >= (madeAt.get(id) ?? Infinity) ? "got" : "get-failed", id };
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
    take(data) {
      return new TextDecoder().decode(data);
    }
    frames_get(id) {
      return [0, [hexOf(id)]];
    }
    frames_follow(id) {
      return [0, [hexOf(id)]];
    }
    standing_again_ms(n) {
      return [2000, 4000, 8000, 16000, 30000][Math.min(n, 4)];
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
  require: async name => (name === "fault" ? fault : name === "core-glue" ? glue : new Uint8Array(0)),
};
const fault = await faultMod.start(ctx);
fault.reportTo(() => {});
const node = await nodeMod.start(ctx);
const sleep = ms => new Promise(r => setTimeout(r, ms));
// A waiter (`storage`'s): stands on the tail's next step until it holds step 4 (its catalog then lists the table) or
// `ended()`.
const waiter = (x, ended = () => false) => () => (ended() || (held.get(x) ?? 3) >= 4 ? null : (held.get(x) ?? 3) + 1);

test("a standing wait asks its next step while it stands — a step made after four asks is read — and stops once read", { timeout: 120000 }, async () => {
  const X = "ab".repeat(32);
  const C = copyOf(X);
  const t0 = Date.now();
  madeAt.set(C, t0 + 40000); // made AFTER the old rule's four asks (0, 5, 15, 35 s)
  const w = waiter(X);
  node.versioned(X, 4, "(test: a table not listed yet)", w);
  // (ONE wait a tail however many wait on it: a second waiter adds no ask.)
  node.versioned(X, 4, "(test: another table)", waiter(X));
  await sleep(2500);
  const early = asks(C);
  await sleep(62500 - 2500);
  assert.equal(held.get(X), 4, `the step made at 40 s is read while the wait stands (asked ${asks(C)} times)`);
  assert.equal(early, 2, "asked at once and at 2 s — one wait for both waiters");
  const n = asks(C);
  // THE COST (a count, printed): GETs of one standing wait — 0, 2, 6, 14, 30, 60 s, then 2 a minute while it stands.
  console.log(`STANDING COST: ${n} GET(s) of one wait's copy in its first 62 s (both waiters together); then 2 a minute while it stands, 0 once read or ended`);
  assert.ok(n >= 6 && n <= 7, `asks at 0, 2, 6, 14, 30, 60 s: ${n}`);
  await sleep(3000);
  assert.equal(asks(C), n, "read: nothing asked after");
});

test("a standing wait that ends asks nothing after; CONTROL: no wait, no ask", { timeout: 30000 }, async () => {
  const Y = "cd".repeat(32);
  const C = copyOf(Y);
  let over = false;
  node.versioned(Y, 4, "(test: a wait that ends)", waiter(Y, () => over));
  await sleep(2500);
  const n = asks(C);
  assert.equal(n, 2, "asked while it stood");
  over = true;
  await sleep(14000);
  assert.ok(asks(C) <= n + 1, `ended: at most the ask already due (asked ${asks(C)})`);
  const after = asks(C);
  await sleep(4000);
  assert.equal(asks(C), after, "nothing asked after it ended");
  // CONTROL: a waiter that does not stand — no ask at all.
  const Z = "ef".repeat(32);
  node.versioned(Z, 4, "(test: nothing waits)", () => null);
  await sleep(3000);
  assert.equal(asks(copyOf(Z)), 0, "no wait, no ask");
});
