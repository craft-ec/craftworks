// A READ THE NODE LOST AS IT CAME (`packages/node.js` `lostRead`): a full 1.0.0 node deletes what it fetched before it hands it over,
// and says so without a key. 30 Dec, live: it went to the first question waiting, and a table's save read as refused.
//   node --test tools/node-lost-read.test.mjs
// `NODE_JS`: another copy of the file (the negative control: daa473be's — all fail).
import test, { after } from "node:test";
import { part } from "./parts.mjs";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const faultMod = await import(new URL("../packages/fault.js", import.meta.url).href);
const nodeMod = await import(process.env.NODE_JS ? pathToFileURL(process.env.NODE_JS).href : new URL("../packages/node.js", import.meta.url).href);
globalThis.addEventListener ??= () => {};
globalThis.dispatchEvent ??= () => true;
globalThis.location ??= { protocol: "http:", host: "127.0.0.1:1", hostname: "127.0.0.1" };
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const base58 = hex => { let n = BigInt(`0x${hex}`), out = ""; while (n) (out = B58[Number(n % 58n)] + out), (n /= 58n); return out; };
const socks = [];
let lose = 0; // reads the node loses before it hands one over
const asked = [];
globalThis.WebSocket = class {
  constructor() {
    socks.push(this);
    setTimeout(() => this.onopen?.(), 0);
  }
  say(o) {
    this.onmessage?.({ data: new TextEncoder().encode(JSON.stringify(o)).buffer });
  }
  send(f) {
    if (f.put) return void setTimeout(() => this.say({ kind: "put", key: f.put }), 50);
    asked.push([f, socks.indexOf(this)]);
    setTimeout(() => this.say(lose-- > 0 ? { kind: "refused", said: `operation_error`, raw: `GET succeeded on wire but local store lookup failed for ${base58(f)}` } : { kind: "got", id: f }), 0);
  }
  close() {
    this.closed = true;
  }
};
const glue = {
  default: async () => {},
  hex_of: b => Buffer.from(b).toString("hex"),
  bytes_of: h => new Uint8Array(Buffer.from(h, "hex")),
  ws_url: () => "ws://x",
  CraftworksCore: class {
    take(data) { return new TextDecoder().decode(data); }
    take_got() {}
    frames_get(id) { return [0, [Buffer.from(id).toString("hex")]]; }
    frames_follow(id) { return [0, [Buffer.from(id).toString("hex")]]; }
  },
};
const ctx = {
  params: new URLSearchParams(), log: () => {}, failed: () => {},
  background: (w, p) => Promise.resolve(p).catch(() => {}),
  optional: (w, f, fb) => Promise.resolve().then(() => (typeof f === "function" ? f() : f)).catch(() => (typeof fb === "function" ? fb() : fb)),
  require: async name => (name === "fault" ? fault : name === "core-glue" ? glue : (await part(name, ctx)) ?? new Uint8Array(0)),
};
const fault = await faultMod.start(ctx);
fault.reportTo(() => {});
const node = await nodeMod.start(ctx);
const id = c => `0${c.repeat(63)}`;

test("the read is asked again at once and answered; a save waiting before it is not refused", async () => {
  lose = 2;
  const save = node.ask([{ put: "k", byteLength: 100 }], x => (x.kind === "put" && x.key === "k") || x.kind === "refused", "a save", 1000);
  const t0 = Date.now();
  assert.equal((await node.get(id("a"), "a read")).kind, "got");
  assert.ok(Date.now() - t0 < 1500);
  assert.equal((await save).kind, "put");
});
test("one lost every time is asked five times, no more, and never said to be not there", async () => {
  lose = 1000;
  asked.length = 0;
  const said = await node.ask([id("b")], x => x.id === id("b"), "a read", 4000).catch(e => e.kind);
  assert.equal(said, "transient");
  assert.equal(asked.length, 5);
  lose = 0;
});
test("held a moment: followed over a connection of its own, closed after, those that came counted", async () => {
  asked.length = 0;
  const before = socks.length;
  let open = null;
  assert.equal(await node.holding([id("c"), id("d")], "held", async n => (open = [n, socks.at(-1).closed])), 2);
  assert.deepEqual(open, [2, undefined]);
  assert.equal(socks.length, before + 1);
  assert.equal(socks.at(-1).closed, true);
  assert.deepEqual(asked.map(a => a[1]), [before, before]);
});
after(() => setTimeout(() => process.exit(), 200).unref());
