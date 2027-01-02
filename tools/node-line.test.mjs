// NO MORE ON THE LINE THAN IT CARRIES (`packages/node.js` `line`, 2027-01-02): page and node with one slow line between them, everything
// in the order it was sent, as an ssh tunnel has it. Large writes handed over all at once stood on it for half a minute, and a
// question or a new connection behind them: the connection was given up after 5 s and begun anew, for minutes.
//   node --test tools/node-line.test.mjs        (`NODE_JS`: another copy of the file, the negative control: ba7b6141's fails the first two)
import test, { after } from "node:test";
import { part } from "./parts.mjs";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const load = async p => import(p.startsWith("file:") ? p : pathToFileURL(p).href);
const faultMod = await load(new URL("../packages/fault.js", import.meta.url).href);
const nodeMod = await load(process.env.NODE_JS ?? new URL("../packages/node.js", import.meta.url).href);
const back = [];
globalThis.addEventListener = (k, f) => k === "craftworks:node-back" && back.push(f);
globalThis.dispatchEvent = e => (e.type === "craftworks:node-back" && back.forEach(f => f()), true);
globalThis.CustomEvent ??= class CustomEvent {
  constructor(type, init) {
    this.type = type;
    this.detail = init?.detail;
  }
};
globalThis.location ??= { protocol: "http:", host: "127.0.0.1:1", hostname: "127.0.0.1" };
let RATE = 200; // bytes a ms
let free = 0; // when the line has carried all that is on it
const carry = n => (free = Math.max(free, Date.now()) + n / RATE) - Date.now();
const socks = [];
globalThis.WebSocket = class {
  constructor() {
    socks.push(this);
    this.timer = setTimeout(() => ((this.readyState = 1), this.onopen?.()), carry(500) + 5);
  }
  say(o) {
    if (!this.closed) this.onmessage?.({ data: new TextEncoder().encode(JSON.stringify(o)).buffer });
  }
  send(f) {
    const get = typeof f === "string" ? Buffer.from(f, "hex").toString() : null;
    setTimeout(() => this.say(get ? { kind: "got", id: f } : { kind: "put", key: f.id }), carry(f.byteLength ?? 43) + 5);
  }
  close() {
    clearTimeout(this.timer);
    this.closed = true;
    this.readyState = 3;
    this.onclose?.({ code: 1006 });
  }
};
const glue = {
  default: async () => {},
  hex_of: b => Buffer.from(b).toString("hex"),
  bytes_of: h => new Uint8Array(Buffer.from(h, "hex")),
  ws_url: () => "ws://x",
  CraftworksCore: class {
    static id_bytes(k) {
      return Buffer.from(String(k));
    }
    take(data) {
      return new TextDecoder().decode(data);
    }
    take_got() {}
    frames_get(id) {
      return [0, [Buffer.from(id).toString("hex")]];
    }
    frames_follow(id) {
      return [0, [Buffer.from(id).toString("hex")]];
    }
  },
};
const said = [];
const ctx = {
  params: new URLSearchParams(),
  log: (t, e) => said.push(`${t} ${e?.what}`),
  failed: () => {},
  background: (w, p) => Promise.resolve(p).catch(() => {}),
  optional: (w, f, fb) => Promise.resolve().then(() => (typeof f === "function" ? f() : f)).catch(() => (typeof fb === "function" ? fb() : fb)),
  require: async name => (name === "fault" ? fault : name === "core-glue" ? glue : (await part(name, ctx)) ?? new Uint8Array(0)),
};
const fault = await faultMod.start(ctx);
fault.reportTo(() => {});
const node = await nodeMod.start(ctx);
const put = (id, size) => node.ask([{ id, byteLength: size }], x => x.kind === "put" && x.key === id, id, 60000, null, { bulk: true }).then(x => x.kind, e => e.kind);
const wait = ms => new Promise(r => setTimeout(r, ms));
await node.read(new Uint8Array(Buffer.from("held")), "a contract held here");

test("large writes leave room: a question is answered soon, and no other connection is opened for a line that is only slow", async () => {
  const all = Promise.all(Array.from({ length: 16 }, (_, i) => put(`a${i}`, 350000)));
  let worst = 0;
  for (let i = 0; i < 6; i++) {
    await wait(2000);
    const t = Date.now();
    await node.get(Buffer.from(`q${i}`).toString("hex"), "a question");
    worst = Math.max(worst, Date.now() - t);
  }
  assert.ok(worst < 5500, `a question waited ${worst} ms`);
  assert.deepEqual([...new Set(await all)], ["put"]);
  assert.equal(socks.length, 1, "no side connection");
});

test("lost with large writes under way: one new connection, waited for, however long the line holds it", async () => {
  const all = Promise.all(Array.from({ length: 4 }, (_, i) => put(`b${i}`, 350000)));
  await wait(200);
  free = Math.max(free, Date.now()) + 8000; // (still on the line)
  const n = socks.length;
  node.drop();
  assert.deepEqual([...new Set(await all)], ["put"]);
  assert.equal(socks.length, n + 1, said.slice(-6).join("\n"));
  assert.ok(said.some(x => /node lost .*code 1006.*KB on the way/.test(x)), "the record says why");
});

test("a fast line is filled as before", async () => {
  RATE = 20000;
  const t = Date.now();
  await Promise.all(Array.from({ length: 60 }, (_, i) => put(`c${i}`, 350000)));
  assert.ok(Date.now() - t < 4000, `${Date.now() - t} ms for 21 MB, the line's own 1050`);
});
after(() => setTimeout(() => process.exit(), 50));
