// A VERSIONED COPY LET GO IS NOT ASKED AGAIN AT ONCE (`packages/node.js` `copyRead`, FOUNDATION §2 "VERSIONED COPIES",
// G2c 3c/3d.7): a copy not there after its asks is said and LET GO for `COPY_GONE_MS` — evidence that stands (the
// account's writers check every 20 s naming a device its directory does not list) asks it again only after, never on a
// loop of network searches. Before (85a5de0) a let-go copy was asked again by the very next call. Run with no node:
//   node --test tools/node-copy-letgo.test.mjs
// `NODE_JS`: another copy of the file (the negative control: 85a5de0's — fails the test).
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
// THE SOCKET: every GET of the copy answered NOT THERE (a copy nobody made).
const COPY = "cc".repeat(32);
const sent = new Map();
globalThis.WebSocket = class {
  constructor() {
    setTimeout(() => this.onopen?.(), 0);
  }
  send(f) {
    const id = String(f);
    sent.set(id, (sent.get(id) ?? 0) + 1);
    setTimeout(() => this.onmessage?.({ data: new TextEncoder().encode(JSON.stringify({ kind: "get-failed", id })).buffer }), 2);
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
    // (The read rule: the tail held below the step named — its copy is COPY.)
    versioned_wanted() {
      return COPY;
    }
    versioned_take() {
      return null;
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
const X = "ab".repeat(32);

test("a copy not there after its asks is let go, and evidence that stands does not ask it again at once", { timeout: 90000 }, async () => {
  node.versioned(X, 4, "(test evidence)");
  // (Its asks on the backoff: at once, 5 s, 10 s, 20 s — then let go.)
  await new Promise(r => setTimeout(r, 37000));
  const asked = sent.get(COPY) ?? 0;
  assert.equal(asked, 4, "asked its full count, each answered not there");
  // THE EVIDENCE STILL STANDS (the next writers check): the same copy named again.
  node.versioned(X, 4, "(test evidence)");
  await new Promise(r => setTimeout(r, 500));
  assert.equal(sent.get(COPY), asked, "let go: not asked again while its let-go runs");
});
