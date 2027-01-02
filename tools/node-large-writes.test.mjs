// NEVER MORE LARGE WRITES AT ONCE THAN THE NODE QUEUES (`packages/node.js` `ask`, `largeSlot`): freenet 0.2.180 runs 4 of
// a connection's PUTs over 64 KiB at a time, queues 64 and refuses the rest, naming none of them. 12-25: an upload sends up to
// 144 pieces at once; the refusals went to the first questions waiting, the refused writes were waited on for 60 s.
//   node --test tools/node-large-writes.test.mjs
// `NODE_JS`: another copy of the file (the negative control: 442a19e2's — the first two tests fail).
import test, { after } from "node:test";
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
const here = new Set(); // (what this node has, asked with a GET)
const deaths = []; // (what the next ones opened are)
globalThis.WebSocket = class {
  constructor() {
    this.running = 0;
    this.queue = [];
    this.dead = deaths.shift() ?? null; // ("opening": never opens; "open": opens, and takes everything without a word; "mute": all it is sent arrives, its answers do not)
    this.got = [];
    socks.push(this);
    if (this.dead !== "opening") setTimeout(() => this.onopen?.(), 0);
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
    this.got.push(id);
    if (this.dead === "mute") for (const k of f.byteLength ? [id] : []) here.add(k);
    if (this.dead) return;
    if (typeof f === "string") {
      const name = Buffer.from(f, "hex").toString();
      return void (here.has(name) && setTimeout(() => this.say({ kind: "state", id: name }), 0));
    }
    here.add(id);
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
  require: async name => (name === "fault" ? fault : name === "core-glue" ? glue : (await part(name, ctx)) ?? new Uint8Array(0)),
};
const fault = await faultMod.start(ctx);
fault.reportTo(() => {});
// (The socket's message: the JSON text the fake core's `take` hands back as it is.)
const node = await nodeMod.start(ctx);
const put = (id, size, opts, ms = 1000) =>
  node.ask([{ id, byteLength: size }], x => (x.kind === "put" && x.key === id) || x.kind === "refused", id, ms, null, opts).then(x => x.kind, e => e.kind);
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
  const stuck = names.map(n => put(n, 90000, {}, 5000));
  await new Promise(r => setTimeout(r, 20));
  assert.equal(socks.filter(s => !s.closed).length, 1, "none stuck yet: nothing but the main one");
  assert.deepEqual([socks[0].running, socks[0].queue.length], [4, 0]);
  assert.equal(await put("through", 90000, {}, 5000), "put");
  assert.equal(socks.filter(s => !s.closed).length, 3);
  assert.ok(socks.every(s => s.queue.length <= 1), "no more than one waits in the node, its clock running");
  assert.deepEqual([...new Set(await Promise.all(stuck))], ["transient"]);
});

test("a side connection that closes: what was asked on it goes on over the main one", async () => {
  silent.clear();
  const first = Array.from({ length: 4 }, (_, i) => (silent.add(`h${i}`), put(`h${i}`, 90000, {}, 5000)));
  silent.add("moved");
  const moved = put("moved", 90000, {}, 8000);
  await new Promise(r => setTimeout(r, 3200));
  silent.delete("moved");
  socks[0].running = 0; // (the main one has room)
  socks.filter(s => s !== socks[0] && !s.closed).forEach(s => s.close());
  assert.equal(await moved, "put");
  await Promise.all(first);
});

test("a node without the bound (0.2.160): known by an answer before four older ones; then all go over the one connection", async () => {
  silent.clear();
  RUN = 1000;
  const old = Array.from({ length: 4 }, (_, i) => (silent.add(`o${i}`), put(`o${i}`, 90000, {}, 11000)));
  await new Promise(r => setTimeout(r, 1100));
  await Promise.all(Array.from({ length: 12 }, (_, i) => put(`p${i}`, 90000, { block: true }, 5000)));
  await new Promise(r => setTimeout(r, 4500)); // (over side ones until the last block, sent again, is answered, and the four still wait)
  most = 0;
  const before = socks.length;
  const more = Array.from({ length: 28 }, (_, i) => (silent.add(`q${i}`), put(`q${i}`, 90000)));
  await new Promise(r => setTimeout(r, 20));
  assert.ok(socks[0].running >= 32, `${socks[0].running} on the main one`);
  assert.equal(socks.length, before);
  await Promise.all([...old, ...more]);
});
test("four stuck: the last block answered is sent there again, one alone, and a node without the bound is found by it", async () => {
  for (const run of [4, 1000]) {
    const from = socks.length;
    RUN = run;
    const other = await nodeMod.start(ctx); // (a page of its own: nothing known of the node)
    const send = (id, opts) => other.ask([{ id, byteLength: 90000 }], x => x.kind === "put" && x.key === id, id, 9000, null, opts).then(x => x.kind, e => e.kind);
    const main = socks[from];
    assert.equal(await send("known", { block: true }), "put");
    const four = Array.from({ length: 4 }, (_, i) => (silent.add(`s${run}-${i}`), send(`s${run}-${i}`)));
    await new Promise(r => setTimeout(r, 4900));
    assert.deepEqual([main.running, main.queue.length], [4, 0]);
    await new Promise(r => setTimeout(r, 300));
    assert.deepEqual(main.queue, run === 4 ? ["known"] : []);
    await new Promise(r => setTimeout(r, 2000));
    const all = Array.from({ length: 20 }, (_, i) => (silent.add(`u${run}-${i}`), send(`u${run}-${i}`)));
    await new Promise(r => setTimeout(r, 20));
    assert.deepEqual([main.running, main.queue.length], run === 4 ? [4, 1] : [24, 0], "with the bound over the side ones, the rest kept here; without it all over the main one");
    if (run === 4) assert.deepEqual(socks.slice(from + 1).map(s => [s.running, s.queue.length]), [[4, 0], [4, 0]]);
    await Promise.all([...four, ...all]);
  }
});
test("one a side connection answered while the main one is stuck is sent there at once: known 2 s later without the bound", async () => {
  for (const run of [4, 1000]) {
    const from = socks.length;
    RUN = run;
    const other = await nodeMod.start(ctx);
    const send = (id, opts) => other.ask([{ id, byteLength: 90000 }], x => x.kind === "put" && x.key === id, id, 9000, null, opts).then(x => x.kind, e => e.kind);
    const main = socks[from];
    const four = Array.from({ length: 4 }, (_, i) => (silent.add(`aa${run}-${i}`), send(`aa${run}-${i}`)));
    await new Promise(r => setTimeout(r, 3200));
    assert.equal(await send("aside", { block: true }), "put");
    await new Promise(r => setTimeout(r, 100));
    assert.deepEqual(main.queue, run === 4 ? ["aside"] : []);
    await new Promise(r => setTimeout(r, 2100));
    const all = Array.from({ length: 12 }, (_, i) => (silent.add(`v${run}-${i}`), send(`v${run}-${i}`)));
    await new Promise(r => setTimeout(r, 20));
    assert.equal(main.running, run === 4 ? 4 : 16);
    await Promise.all([...four, ...all]);
  }
});
test("four given up in one moment, the next one's answer before theirs: no sign of a node without the bound", async () => {
  RUN = 4;
  const from = socks.length;
  const other = await nodeMod.start(ctx);
  const send = (id, opts) => other.ask([{ id, byteLength: 90000 }], x => x.kind === "put" && x.key === id, id, 12000, null, opts).then(x => x.kind, e => e.kind);
  const main = socks[from];
  await send("known", { block: true });
  const four = Array.from({ length: 4 }, (_, i) => (silent.add(`g${i}`), send(`g${i}`)));
  await new Promise(r => setTimeout(r, 5200));
  assert.deepEqual(main.queue, ["known"]);
  main.running = 0;
  main.run(main.queue.shift());
  setTimeout(() => four.forEach((_, i) => main.say({ kind: "put", key: `g${i}` })), 700);
  assert.deepEqual([...new Set(await Promise.all(four))], ["put"]);
  await new Promise(r => setTimeout(r, 1800));
  const all = Array.from({ length: 6 }, (_, i) => (silent.add(`z${i}`), send(`z${i}`)));
  await new Promise(r => setTimeout(r, 50));
  assert.deepEqual([main.running, main.queue.length], [4, 0]);
  await Promise.all(all);
});
test("handed over together, begun in another order: no sign of it either", async () => {
  RUN = 4;
  const from = socks.length;
  const other = await nodeMod.start(ctx);
  const send = id => other.ask([{ id, byteLength: 90000 }], x => x.kind === "put" && x.key === id, id, 6000, null, { bulk: true }).then(x => x.kind, e => e.kind);
  const main = socks[from];
  const eight = Array.from({ length: 8 }, (_, i) => (silent.add(`t${i}`), send(`t${i}`)));
  await new Promise(r => setTimeout(r, 1500));
  main.say({ kind: "put", key: "t6" }); // (seven sent before it still wait, two of them not begun)
  assert.equal(await eight[6], "put");
  await new Promise(r => setTimeout(r, 2100));
  const all = Array.from({ length: 20 }, (_, i) => (silent.add(`r${i}`), send(`r${i}`)));
  await new Promise(r => setTimeout(r, 20));
  assert.ok(main.running + main.queue.length <= 9, `${main.running + main.queue.length} on the main one`);
  await Promise.all([...eight, ...all]);
});
test("asked again after its deadline, the answer to the first asking: no sign of it", async () => {
  RUN = 4;
  const from = socks.length;
  const other = await nodeMod.start(ctx);
  const send = (id, ms) => other.ask([{ id, byteLength: 90000 }], x => x.kind === "put" && x.key === id, id, ms, null, { bulk: true }).then(x => x.kind, e => e.kind);
  const main = socks[from];
  const four = Array.from({ length: 4 }, (_, i) => (silent.add(`k${i}`), send(`k${i}`, 7000)));
  silent.add("twice");
  assert.equal(await send("twice", 500), "transient");
  await new Promise(r => setTimeout(r, 1000));
  const second = send("twice", 7000);
  await new Promise(r => setTimeout(r, 200));
  main.say({ kind: "put", key: "twice" });
  assert.equal(await second, "put");
  await new Promise(r => setTimeout(r, 2100));
  const all = Array.from({ length: 20 }, (_, i) => (silent.add(`j${i}`), send(`j${i}`, 1000)));
  await new Promise(r => setTimeout(r, 20));
  assert.ok(main.running + main.queue.length <= 9, `${main.running + main.queue.length} on the main one`);
  await Promise.all([...four, ...all]);
});
test("...and at once by a page's first writes, nothing stuck; with the bound, no more than it runs once that is known", async () => {
  for (const [run, found] of [[4, false], [1000, true]]) {
    RUN = run;
    const from = socks.length;
    const other = await nodeMod.start(ctx);
    const send = (id, ms = 1000) => other.ask([{ id, byteLength: 90000 }], x => x.kind === "put" && x.key === id, id, ms, null, { bulk: true }).then(x => x.kind, e => e.kind);
    const main = socks[from];
    const four = found ? Array.from({ length: 4 }, (_, i) => (silent.add(`v${i}`), send(`v${i}`, 6000))) : [];
    await new Promise(r => setTimeout(r, 1100));
    await Promise.all(Array.from({ length: 40 }, (_, i) => send(`w${run}-${i}`)));
    await new Promise(r => setTimeout(r, 2100));
    const all = Array.from({ length: 12 }, (_, i) => (silent.add(`y${run}-${i}`), send(`y${run}-${i}`)));
    await new Promise(r => setTimeout(r, 20));
    assert.deepEqual([main.running, main.queue.length], found ? [16, 0] : [4, 0]);
    if (!found) assert.equal(socks.length, from + 1);
    await Promise.all([...four, ...all]);
  }
});
// 12-30, live (0.2.160 behind a tunnel): one side connection was dead, each stop of the main one gave it four more writes, each waited out its
// 90 s, and the four filled all the places there were: nothing went over the main one meanwhile. Control: 4dabdb5a's node.js fails both.
test("a side connection that is dead, opened, never open or its answers lost: its writes go over the main one, which is not held by them, and it is not used again", async () => {
  for (const how of ["opening", "open", "mute"]) {
    RUN = 4;
    const from = socks.length;
    const other = await nodeMod.start(ctx);
    const send = (id, ms = 30000) => other.ask([{ id, byteLength: 90000 }], x => x.kind === "put" && x.key === id, id, ms, null, { block: true, own: id }).then(x => x.kind, e => e.kind);
    const main = socks[from];
    const n = x => `${how}-${x}`;
    const four = Array.from({ length: 4 }, (_, i) => (silent.add(n(`m${i}`)), send(n(`m${i}`))));
    await new Promise(r => setTimeout(r, 3100));
    deaths.push(how);
    const t0 = performance.now();
    const lost = Array.from({ length: 4 }, (_, i) => send(n(`l${i}`)));
    await new Promise(r => setTimeout(r, 50));
    const gone = socks[from + 1];
    if (how !== "opening") assert.equal(gone.got.length, 4);
    // The main one is free again: what comes now goes there at once.
    main.running = 0;
    for (let i = 0; i < 4; i++) main.say({ kind: "put", key: n(`m${i}`) });
    await Promise.all(four);
    const t1 = performance.now();
    assert.deepEqual([...new Set(await Promise.all(Array.from({ length: 12 }, (_, i) => send(n(`f${i}`)))))], ["put"]);
    assert.ok(performance.now() - t1 < 1000, "the main one's places are its own");
    assert.deepEqual([...new Set(await Promise.all(lost))], ["put"]);
    const took = performance.now() - t0;
    assert.ok(took < (how === "opening" ? 6000 : 17500), `${took | 0} ms until they were sent again`);
    assert.ok(gone.closed, "closed");
    // The next stop: a new one, not that.
    const again = Array.from({ length: 4 }, (_, i) => (silent.add(n(`s${i}`)), send(n(`s${i}`), 6000)));
    await new Promise(r => setTimeout(r, 3100));
    assert.equal(await send(n("through")), "put");
    await Promise.all(again);
  }
});
test("a side connection answering, one write of it silent: it stays", async () => {
  RUN = 4;
  const from = socks.length;
  const other = await nodeMod.start(ctx);
  const send = (id, ms) => other.ask([{ id, byteLength: 90000 }], x => x.kind === "put" && x.key === id, id, ms, null, { block: true, own: id }).then(x => x.kind, e => e.kind);
  const four = Array.from({ length: 4 }, (_, i) => (silent.add(`st${i}`), send(`st${i}`, 18000)));
  await new Promise(r => setTimeout(r, 3100));
  silent.add("slow");
  const slow = send("slow", 14000);
  await new Promise(r => setTimeout(r, 100));
  assert.equal(await send("quick", 5000), "put");
  await slow;
  assert.ok(!socks[from + 1].closed);
  await Promise.all(four);
});
after(() => socks.slice(1).forEach(s => s.close()));
