// A NODE THAT WAS SILENT IS ASKED AGAIN, WHATEVER CAME BETWEEN (`packages/node.js` `standing`, 2027-01-02): its connection lost after it
// was called silent and opened again, or nothing of it held here to ask "are you there" with. Before, the page asked nothing more until a reload.
//   node --test tools/node-silent-back.test.mjs      (`NODE_JS`: another copy of the file; 270e52ef's fails both). 50 s.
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
// THE SOCKET: every frame sent counted, by id; `answer(id)` makes the node answer the NEXT ask of that id.
const sent = new Map();
const answerNext = new Set();
let sock = null;
globalThis.WebSocket = class {
  constructor() {
    sock = this;
    this.readyState = 1;
    setTimeout(() => this.onopen?.(), 0);
  }
  send(f) {
    const id = String(f);
    sent.set(id, (sent.get(id) ?? 0) + 1);
    if (answerNext.has(id)) setTimeout(() => this.onmessage?.({ data: new TextEncoder().encode(JSON.stringify({ kind: "got", id })).buffer }), 5);
  }
  close() {
    this.onclose?.({ code: 1006 });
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
const A = "ab".repeat(32);
const B = "cd".repeat(32);
const ask = id => node.ask([id], x => x.kind === "got" && x.id === id, "a question", 200000).then(x => x.kind, e => e.kind);
const until = async (f, s) => {
  for (let i = 0; i < s * 10 && !f(); i++) await new Promise(r => setTimeout(r, 100));
  return f();
};

test("nothing held here, and no answer: the question that waits is sent again, and one answer ends the silence", { timeout: 120000 }, async () => {
  const a = ask(A);
  assert.ok(await until(() => node.standing().s === "silent", 50), "called silent");
  answerNext.add(A);
  assert.equal(await Promise.race([a, until(() => false, 15)]), "got");
  assert.equal(node.standing().s, "ok");
});

test("silent, its connection lost, and open again: what waits is sent at once", { timeout: 120000 }, async () => {
  answerNext.add(Buffer.from(Buffer.from("held")).toString("hex"));
  await node.read(new Uint8Array(Buffer.from("held")), "a contract held here").catch(() => null);
  answerNext.clear();
  const b = ask(B);
  assert.ok(await until(() => node.standing().s === "silent", 50), "called silent");
  answerNext.add(B);
  sock.close();
  assert.equal(node.standing().s, "lost");
  assert.equal(await Promise.race([b, until(() => false, 5)]), "got");
  assert.equal(node.standing().s, "ok");
});
