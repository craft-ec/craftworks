// NEVER MORE LARGE WRITES AT ONCE THAN THE NODE QUEUES (`packages/node.js` `ask`, `largeSlot`): freenet 0.2.180 runs 4 of
// a connection's PUTs over 64 KiB at a time, queues 64 and refuses the rest, naming none of them. 12-25: an upload sends up to
// 144 pieces at once; the refusals went to the first questions waiting, the refused writes were waited on for 60 s.
//   node --test tools/node-large-writes.test.mjs
// `NODE_JS`: another copy of the file (the negative control: 442a19e2's — the first two tests fail).
import test, { after } from "node:test";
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
// THE SOCKET, answering as freenet does: 4 large writes running, 64 queued, the next refused without a name.
let RUN = 4;
const QUEUE = 64;
const LARGE = 64 * 1024;
let most = 0;
let refusals = 0;
const order = [];
const silent = new Set(); // written, and never answered
// (Each connection its own 4 and its own queue, as the node counts them.)
const socks = [];
globalThis.WebSocket = class {
  constructor() {
    this.running = 0;
    this.queue = [];
    socks.push(this);
    setTimeout(() => this.onopen?.(), 0);
  }
  say(o) {
    this.onmessage?.({ data: new TextEncoder().encode(JSON.stringify(o)).buffer });
  }
  run(id) {
    this.running += 1;
    if (silent.has(id)) return;
    setTimeout(() => {
      this.running -= 1;
      order.push(id);
      if (this.queue.length) this.run(this.queue.shift());
      this.say({ kind: "put", key: id });
    }, 1);
  }
  send(f) {
    const id = f.id;
    if (f.byteLength <= LARGE) return void setTimeout(() => (order.push(id), this.say({ kind: "put", key: id })), 0);
    if (this.running < RUN) this.run(id);
    else if (this.queue.length < QUEUE) this.queue.push(id);
    else (refusals += 1), setTimeout(() => this.say({ kind: "refused" }), 0);
    most = Math.max(most, socks.reduce((n, s) => n + s.running + s.queue.length, 0));
  }
  close() {
    this.closed = true;
    this.onclose?.();
  }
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
  require: async name => (name === "fault" ? fault : name === "core-glue" ? glue : new Uint8Array(0)),
};
const fault = await faultMod.start(ctx);
fault.reportTo(() => {});
// (The socket's message: the JSON text the fake core's `take` hands back as it is.)
const node = await nodeMod.start(ctx);
const put = (id, size, opts) =>
  node.ask([{ id, byteLength: size }], x => (x.kind === "put" && x.key === id) || x.kind === "refused", id, 1000, null, opts).then(x => x.kind, e => e.kind);
const pieces = (name, n) => Array.from({ length: n }, (_, i) => put(`${name}${i}`, 90000, { bulk: true }));

test("144 pieces at once: every one stored, none refused, never more than it runs on three connections", async () => {
  const said = await Promise.all(pieces("a", 144));
  assert.deepEqual([...new Set(said)], ["put"]);
  assert.equal(refusals, 0);
  assert.ok(most <= 13, `${most} at once`);
});

test("a table made during an upload goes ahead of the pieces not sent yet", async () => {
  order.length = 0;
  const all = pieces("b", 144);
  assert.equal(await put("table", 140000), "put");
  assert.ok(order.indexOf("table") < 40, `after ${order.indexOf("table")} pieces`);
  await Promise.all(all);
});

test("a table filed when quiet waits among an upload's pieces, and goes ahead once a save waits for it (`moved`)", async () => {
  order.length = 0;
  const all = pieces("q", 100);
  let up;
  const filed = put("filed", 90000, { bulk: true, moved: f => (up = f) });
  await new Promise(r => setTimeout(r, 0));
  up();
  assert.equal(await filed, "put");
  assert.ok(order.indexOf("filed") < 40, `after ${order.indexOf("filed")} pieces`);
  await Promise.all(all);
});

test("a small write is never held", async () => {
  order.length = 0;
  const all = pieces("c", 144);
  assert.equal(await put("small", 500), "put");
  assert.ok(order.indexOf("small") <= 3 * 8, `after ${order.indexOf("small")} pieces`);
  await Promise.all(all);
});

test("one that is never answered gives its place back", async () => {
  const lostOnes = Array.from({ length: 32 }, (_, i) => node.ask([{ id: `x${i}`, byteLength: 90000 }], () => false, `x${i}`, 30).catch(e => e.kind));
  assert.equal(await put("after", 90000), "put");
  assert.deepEqual([...new Set(await Promise.all(lostOnes))], ["transient"]);
});

test("the journal's writes (`last`): two at a time, and a save made meanwhile goes ahead of them", async () => {
  order.length = 0;
  most = 0;
  const all = Array.from({ length: 30 }, (_, i) => put(`j${i}`, 90000, { last: true }));
  await new Promise(r => setTimeout(r, 0));
  assert.equal(await put("mine", 90000), "put");
  assert.ok(order.indexOf("mine") <= 4, `after ${order.indexOf("mine")} of the journal's`);
  assert.ok(most <= 3, `${most} at once`);
  assert.deepEqual([...new Set(await Promise.all(all))], ["put"]);
});

test("a save waits longer than the node waits for a silent peer (15 s and 60 s)", () => assert.ok(node.WAIT.save > 80000));

test("four silent ones hold the main connection: the next goes over a side one, two of those at most", async () => {
  const names = Array.from({ length: 11 }, (_, i) => `s${i}`);
  names.forEach(n => silent.add(n));
  const stuck = names.map(n => put(n, 90000));
  assert.equal(await put("through", 90000), "put");
  assert.equal(socks.filter(s => !s.closed).length, 3);
  assert.ok(socks.every(s => s.queue.length <= 1), "no more than one waits in the node, its clock running");
  assert.deepEqual([...new Set(await Promise.all(stuck))], ["transient"]);
});

test("a side connection that closes: what was asked on it goes on over the main one", async () => {
  silent.clear();
  const first = Array.from({ length: 4 }, (_, i) => (silent.add(`h${i}`), put(`h${i}`, 90000)));
  silent.add("moved");
  const moved = put("moved", 90000);
  await new Promise(r => setTimeout(r, 20));
  silent.delete("moved");
  socks[0].running = 0; // (the main one has room)
  socks.filter(s => s !== socks[0] && !s.closed).forEach(s => s.close());
  assert.equal(await moved, "put");
  await Promise.all(first);
});

test("a node without the bound (0.2.160): known by an answer before four older ones; then all go over the one connection", async () => {
  silent.clear();
  RUN = 1000;
  const old = Array.from({ length: 4 }, (_, i) => (silent.add(`o${i}`), put(`o${i}`, 90000)));
  await Promise.all(Array.from({ length: 12 }, (_, i) => put(`p${i}`, 90000)));
  most = 0;
  const before = socks.length;
  const more = Array.from({ length: 28 }, (_, i) => (silent.add(`q${i}`), put(`q${i}`, 90000)));
  await new Promise(r => setTimeout(r, 20));
  assert.ok(socks[0].running >= 32, `${socks[0].running} on the main one`);
  assert.equal(socks.length, before);
  await Promise.all([...old, ...more]);
});
test("a fifth is tried on the main one once one of its four is stuck: by a write nobody waits for, and at once found without the bound", async () => {
  const from = socks.length;
  const real = performance.now.bind(performance);
  let on = 0;
  performance.now = () => real() + on;
  const other = await nodeMod.start(ctx); // (a page of its own: nothing known of the node)
  const send = (id, opts) => other.ask([{ id, byteLength: 90000 }], x => x.kind === "put" && x.key === id, id, 1000, null, opts).then(x => x.kind, e => e.kind);
  const main = socks[from];
  RUN = 4;
  const four = Array.from({ length: 4 }, (_, i) => (silent.add(`s${i}`), send(`s${i}`)));
  await new Promise(r => setTimeout(r, 20));
  await send("early", { bulk: true });
  assert.deepEqual([main.running, main.queue.length], [4, 0], "nothing stuck yet: over a side one");
  on = 6000;
  await send("urgent");
  assert.equal(main.queue.length, 0, "never one a person waits for");
  const held = send("held", { bulk: true });
  await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(main.queue, ["held"], "with the bound it waits there, one alone");
  await send("next", { bulk: true });
  assert.equal(main.queue.length, 1);
  await Promise.all([...four, held]);
  // The same on a node without it.
  RUN = 1000;
  main.running = 0;
  main.queue = [];
  const again = Array.from({ length: 4 }, (_, i) => (silent.add(`t${i}`), send(`t${i}`)));
  await new Promise(r => setTimeout(r, 20));
  on = 30000;
  assert.equal(await send("found", { last: true }), "put");
  const all = Array.from({ length: 12 }, (_, i) => (silent.add(`u${i}`), send(`u${i}`)));
  await new Promise(r => setTimeout(r, 20));
  assert.equal(main.running, 16, "all over the main one from then on");
  await Promise.all([...again, ...all]);
  performance.now = real;
});
after(() => socks.slice(1).forEach(s => s.close()));
