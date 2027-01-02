// A PAGE's FIRST SECONDS, the node's part (`packages/node.js`): the connection the loader opened early is taken, and the
// places for gets go to the tables in turns (12-30: at 238 ms an answer each began, or waited, half a second late).
// Run with no node and no page:
//   node --test --test-force-exit tools/node-first-seconds.test.mjs
// `NODE_JS`: another copy of the file (the negative control: ce39d71b's — the first and the last test fail).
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
// THE SOCKET: the frames sent, in order; `answer(id)`: the node answers it.
const sent = [];
let sock = null;
let made = 0;
const answer = id => sock.onmessage({ data: new TextEncoder().encode(JSON.stringify({ kind: "got", id })).buffer });
globalThis.WebSocket = class {
  readyState = 0;
  constructor(url) {
    made += 1;
    this.url = url;
    setTimeout(() => ((this.readyState = 1), this.onopen?.()), 0);
  }
  send(f) {
    sock = this;
    sent.push(String(f));
  }
  close() {}
};
const glue = {
  default: async () => {},
  hex_of: b => Buffer.from(b).toString("hex"),
  bytes_of: h => new Uint8Array(Buffer.from(h, "hex")),
  ws_url: () => "ws://x",
  CraftworksCore: class {
    take(data) {
      return new TextDecoder().decode(data);
    }
    frames_get(id) {
      return [0, [Buffer.from(id).toString("hex")]];
    }
    frames_follow(id) {
      return [0, [Buffer.from(id).toString("hex")]];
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
// (The socket's message: the JSON text the fake core's `take` hands back as it is.)
const settled = () => new Promise(r => setTimeout(r, 5));
const id = (t, n) => t + n.toString(16).padStart(63, "0");

test("the loader's connection is the one taken: open already, or still opening; none is another opened beside it", async () => {
  for (const wait of [0, 5]) {
    const early = new WebSocket("early");
    await new Promise(r => setTimeout(r, wait));
    const before = made;
    let asked = 0;
    const node = await nodeMod.start({ ...ctx, earlySocket: url => ((asked += 1), url.startsWith("ws://127.0.0.1:1/") ? early : null) });
    assert.deepEqual([asked, made - before], [1, 0]);
    const got = node.get(id("a", wait), "a read");
    await settled();
    assert.equal(sock, early, "asked on it");
    answer(id("a", wait));
    assert.equal((await got).kind, "got", "and heard on it");
  }
});

test("a loader from before opens none, one that failed is not given: the page opens its own", async () => {
  for (const earlySocket of [undefined, () => null]) {
    const before = made;
    await nodeMod.start({ ...ctx, earlySocket });
    assert.equal(made - before, 1);
  }
});

test("a few blocks of one table do not wait behind the many of another asked for before", async () => {
  const node = await nodeMod.start(ctx);
  sent.length = 0;
  const all = Array.from({ length: 80 }, (_, n) => node.get(id("b", n), "reading a big table", { urgent: true }));
  await settled();
  assert.equal(sent.length, 32, "as many at once as ever");
  const few = [0, 1].map(n => node.get(id("c", n), "reading a small table", { urgent: true }));
  await settled();
  for (const n of [0, 1, 2]) answer(id("b", n));
  await settled();
  assert.deepEqual(sent.slice(32), [id("c", 0), id("c", 1), id("b", 32)], "a free place goes to the one with the fewest under way");
  assert.equal(new Set(sent).size, 35, "none asked twice");
  // (All of them come in the end.)
  for (let n = 0; n < 80; n++) (answer(id("b", n)), await settled());
  [0, 1].forEach(n => answer(id("c", n)));
  assert.ok((await Promise.all([...all, ...few])).every(x => x.kind === "got"));
});

test("a connection that neither opens nor fails: closed after 5 s and begun anew", async t => {
  const Real = globalThis.WebSocket;
  const socks = [];
  globalThis.WebSocket = class {
    readyState = 0;
    constructor() {
      socks.push(this);
    }
    send() {}
    close() {
      this.closed = true;
    }
  };
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const turn = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
  try {
    let up = false;
    const p = nodeMod.start(ctx).then(n => ((up = true), n));
    await turn();
    assert.equal(socks.length, 1);
    t.mock.timers.tick(4999);
    assert.equal(socks.length, 1);
    t.mock.timers.tick(1);
    assert.equal(socks.length, 2);
    assert.ok(socks[0].closed, "never two at once: a browser opens one at a time to a host");
    socks[1].readyState = 1;
    socks[1].onopen();
    await p;
    assert.ok(up);
    assert.ok(socks[0].closed && !socks[1].closed);
    t.mock.timers.tick(60000);
    assert.equal(socks.length, 2, "no more begun");
    // Failed at once: said at once, as before.
    const q = nodeMod.start(ctx);
    await turn();
    socks[2].onerror();
    await assert.rejects(q, /could not connect/);
  } finally {
    globalThis.WebSocket = Real;
  }
});
