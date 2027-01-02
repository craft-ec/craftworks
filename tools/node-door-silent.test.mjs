// THE DOOR ASKS AGAIN A FOLLOWED READ THE NODE DID NOT ANSWER (`packages/node.js` `contract`/`again`, FOUNDATION R5 "A
// WRITER FOUND LATE", G2c 3c/3d.5): an unanswered read is UNKNOWN — never "not there" — and, while someone follows it,
// asked again on the door's one backoff (as an ABSENT one), its followers told when it answers. Before (9d8cf1e) the
// door asked again only what the node ANSWERED not there: a late writer's catalog unanswered once was never read again.
// Run with no node and no page:
//   node --test tools/node-door-silent.test.mjs
// `NODE_JS`: another copy of the file (the negative control: 9d8cf1e's — fails the first test).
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
    setTimeout(() => this.onopen?.(), 0);
  }
  send(f) {
    const id = String(f);
    sent.set(id, (sent.get(id) ?? 0) + 1);
    if (answerNext.has(id)) setTimeout(() => this.onmessage?.({ data: new TextEncoder().encode(JSON.stringify({ kind: "got", id })).buffer }), 5);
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
const node = await nodeMod.start(ctx);
const ID = "ab".repeat(32);
const ask = ms => node.contract(ID, "reading a writer's catalog", { frames: () => [ID], match: x => x.kind === "got" && x.id === ID, ms });

test("a followed read the node did not answer is asked again, and its followers told when it answers", async () => {
  await assert.rejects(ask(40), "the first ask: no answer in its wait");
  let told = null;
  node.onContract(ID, said => (told = said));
  answerNext.add(ID);
  // (The door's backoff: 5 s first.)
  await new Promise(r => setTimeout(r, 5600));
  assert.equal(sent.get(ID), 2, "asked again once, on the backoff");
  assert.equal(told?.kind, "got", "its follower told of the answer");
});

test("CONTROL: a read nobody follows is not asked again", async () => {
  const OTHER = "cd".repeat(32);
  await assert.rejects(node.contract(OTHER, "a read nobody follows", { frames: () => [OTHER], match: () => false, ms: 40 }));
  await new Promise(r => setTimeout(r, 300));
  assert.equal(sent.get(OTHER), 1, "asked once");
});

// WHAT IS KNOWN TO EXIST IS LOOKED FOR SOONER (12-30, k156 on mixed nodes: a person's key log "not there" three times was asked
// again only after 135 s, and their name was a code until then). NEGATIVE CONTROL: 2bb4f6b8's node.js — both the same.
test("a key log or card not there yet is asked again after 5, 10, 20, 40 s; what may never have been made after 5, 15, 45, 135", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const turn = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
  const times = async (id, made) => {
    const at = [];
    let clock = 0;
    node.onContract(id, () => {});
    const ask = node.contract(id, "a read", { frames: () => [id], match: x => x.id === id, ms: 30000, made });
    await turn();
    sock.onmessage({ data: new TextEncoder().encode(JSON.stringify({ kind: "get-failed", id })).buffer });
    await ask;
    for (let had = sent.get(id); clock < 210; clock++) {
      t.mock.timers.tick(1000);
      await turn();
      if (sent.get(id) === had) continue;
      had = sent.get(id);
      at.push(clock + 1);
      sock.onmessage({ data: new TextEncoder().encode(JSON.stringify({ kind: "get-failed", id })).buffer });
      await turn();
    }
    return at;
  };
  assert.deepEqual(await times("e1".repeat(32), true), [5, 15, 35, 75, 155]);
  assert.deepEqual(await times("e2".repeat(32), false), [5, 20, 65, 200]);
});
