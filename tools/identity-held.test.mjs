// THE NODE ASKED WHETHER IT HOLDS THIS IDENTITY BUILD (packages/identity.js `start`): the question goes as FRAMES the
// node reads (`frames_who` is `[id, frames]`), its answer is THIS ask's, and a node that holds the build is never sent a
// Register. 12-18/12-19, v466: the ask went as `[id, frames]` whole — an id and an array, nothing the node reads — every
// load waited 10 s on it, then registered (the owner's node logged no delegate request before each Register).
// Run with no node and no page:   node --test tools/identity-held.test.mjs
// NEGATIVE CONTROL: `IDENTITY_JS` = the build before (e416f06's packages/identity.js) — every test fails (the question sent unreadable).
import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const load = async p => import(p.startsWith("file:") ? p : pathToFileURL(p).href);
const IDENTITY = process.env.IDENTITY_JS ?? new URL("../packages/identity.js", import.meta.url).href;
const FAULT = new URL("../packages/fault.js", import.meta.url).href;
globalThis.addEventListener = () => {};
globalThis.dispatchEvent = () => true;
globalThis.CustomEvent = class CustomEvent {
  constructor(type, init) {
    this.type = type;
    this.detail = init?.detail;
  }
};
const KEY = "1d".repeat(16);

// THE FAKE NODE, as the real one: it reads only FRAMES (each a frame object made by the core); anything else it never
// answers (here: at once, as the page's wait running out would). `answer(frame)`: what it says to a frame it reads.
function world(answer) {
  const sent = [];
  let n = 0;
  const core = new Proxy(
    { identity_key: () => KEY, frames_register_identity: () => [{ call: "frames_register_identity", n: 0 }] },
    { get: (t, k) => t[k] ?? (String(k).startsWith("frames_") ? (...args) => ((n += 1), [n, [{ call: k, args, n }]]) : undefined) },
  );
  const node = {
    core,
    glue: {},
    hex: b => b,
    ask: async (frames, match, what) => {
      if (!Array.isArray(frames) || !frames.every(f => f && typeof f === "object" && "call" in f)) {
        sent.push({ call: "UNREADABLE", what });
        throw new Error(`${what}: no answer from the node (it read nothing it was sent)`);
      }
      for (const f of frames) sent.push({ call: f.call });
      const said = answer(frames[0]);
      if (!match(said)) throw new Error(`${what}: no answer matched (${JSON.stringify(said)})`);
      return said;
    },
    read: async () => true,
    onContract: () => () => {},
  };
  const mods = { node, "identity-archive": new Uint8Array(0) };
  const ctx = {
    log: () => {},
    failed: () => {},
    background: (_w, p) => Promise.resolve(p).catch(() => {}),
    optional: (_w, f, fb) => Promise.resolve().then(() => (typeof f === "function" ? f() : f)).catch(() => (typeof fb === "function" ? fb() : fb)),
    require: async name => {
      if (name === "fault") return (mods.fault ??= await (await load(FAULT)).start(ctx));
      return mods[name];
    },
  };
  return { ctx, sent };
}
const registered = { kind: "registered", delegate: KEY };

test("a node that holds this build answers the question, and is sent no Register", async () => {
  const w = world(f =>
    f.call === "frames_who" ? { kind: "identity", answers: [{ id: f.n, answer: { refused: "NoSession" } }] } : f.call === "frames_register_identity" ? registered : { kind: "other" },
  );
  await (await load(IDENTITY)).start(w.ctx);
  assert.deepEqual(w.sent.map(x => x.call), ["frames_who"], "the question read by the node, nothing else sent");
});

test("a node without this build says so naming it, and is sent the Register at once", async () => {
  const w = world(f => (f.call === "frames_who" ? { kind: "delegate-missing", delegate: KEY } : f.call === "frames_register_identity" ? registered : { kind: "other" }));
  await (await load(IDENTITY)).start(w.ctx);
  assert.deepEqual(w.sent.map(x => x.call), ["frames_who", "frames_register_identity"]);
});

test("another ask's answer, or another build missing, is not this question's answer", async () => {
  // (The node's frames meet every waiter: an answer to another id, or "no such delegate" for an earlier build, says
  // nothing about this one — the page registers, as when no answer came.)
  for (const other of [{ kind: "identity", answers: [{ id: 999, answer: {} }] }, { kind: "delegate-missing", delegate: "an-earlier-build" }]) {
    const w = world(f => (f.call === "frames_who" ? other : f.call === "frames_register_identity" ? registered : { kind: "other" }));
    await (await load(IDENTITY)).start(w.ctx);
    assert.deepEqual(w.sent.map(x => x.call), ["frames_who", "frames_register_identity"], JSON.stringify(other));
  }
});
