// A SPACE's HISTORY IS ITS NODE's (G2c 3c, FOUNDATION "ONE PICTURE, ONE DECIDER"): the page asks no member for it, asks
// nobody again on its own clock, answers no member's ask and keeps no answer — the node's `history_round` does each
// (`gaps`/`ask`, `reasks`, `answers` from the list as last read WHOLE, `kept_history`; delegate/src/follow_tests.rs
// `g2c3c_*`, each failing with its twin off). Before 3c (87c26f2) conversation.js did all four: its history-gap listener
// sent `history-ask`s and re-asked them (`REASKS`), its inbox pass answered asks judged by `r.members()` — the list as
// the page last replayed it, with NO whole test — and kept answers with a page `EpochHold`, which, deeper than the
// node's mark, CLEARED it (live k90-kick-closed run5: "mark cleared by a page's deeper generation 55634267").
// Run with no node and no page:   node --test tools/history-asks.test.mjs
// `CONVERSATION_JS`: another copy of the file (the negative control: 87c26f2's — it asks, answers and holds).
import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const CONVERSATION = process.env.CONVERSATION_JS ?? new URL("../packages/conversation.js", import.meta.url).href;
const load = async p => import(p.startsWith("file:") ? p : pathToFileURL(p).href);
const listeners = new Map();
globalThis.addEventListener = (type, f) => listeners.set(type, [...(listeners.get(type) ?? []), f]);
globalThis.dispatchEvent = () => true;
globalThis.CustomEvent ??= class CustomEvent {
  constructor(type, init) {
    this.type = type;
    this.detail = init?.detail;
  }
};

const SP = { id: "s1", idBytes: "s1", name: "S", kind: "server", governance: { owner: "did:A" } };
function world() {
  const sent = [];
  const held = [];
  const rows = [];
  const inbox = [
    { kind: "history-ask", space: "s1", from: "did:B", below: 9, at: 1 },
    { kind: "history", space: "s1", from: "did:B", epochs: [[2 ** 24 * 5, "55".repeat(32)]], at: 2 },
  ];
  const roles = { settled: Promise.resolve(), members: () => [{ did: "did:A" }, { did: "did:B" }], isAdmin: () => false, left: false, can: () => false };
  const identity = { epochHold: async (...a) => (held.push(a), { saved: true }), epochSecrets: async () => [[2 ** 24, "11".repeat(32)]] };
  const mods = {
    space: { account: Object.assign(async () => ({ id: "did:A" }), { strict: async () => ({ id: "did:A" }) }), mine: Object.assign(async () => [SP], { strict: async () => [SP] }), tables: {} },
    directory: {},
    index: { inbox: Object.assign(async () => inbox, { strict: async () => inbox }), send: async (to, item) => sent.push([to, item]) },
    content: {},
    storage: { table: async () => ({ settled: Promise.resolve(), rows: () => rows, put: async (key, value) => rows.push({ key, value }) }) },
    node: { glue: { bag_name: () => "b", history_ask_key: it => `history-ask:${JSON.parse(it).from}`, history_answer: (it, member, h, me, at) => (member ? JSON.stringify({ kind: "history", space: "s1", from: me, epochs: JSON.parse(h), at }) : null) }, bytes: x => x, hex: x => String(x) },
    members: { group: () => ({ generationNumbers: async () => [String(2 ** 24)] }) },
    roles: { of: Object.assign(async () => roles, { strict: async () => roles }) },
    auth: { identity },
    edge: { people: async () => ({ is: () => false, list: () => [] }) },
    lifecycle: { transition: () => {}, job: () => {}, on: () => {} },
  };
  const ctx = {
    require: async n => mods[n] ?? new Proxy({}, { get: () => async () => null }),
    optional: async (_w, p, fb) => {
      try {
        return await (typeof p === "function" ? p() : p);
      } catch {
        return fb();
      }
    },
    background: (_w, p) => Promise.resolve(p).catch(() => {}),
    log: () => {},
    failed: () => {},
    total: (_n, _fb, f) => f,
  };
  return { ctx, sent, held };
}

test("a read missing a space's key sends no history ask from the page, and asks nobody again", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const w = world();
  await (await load(CONVERSATION)).start(w.ctx);
  for (const type of ["craftworks:history-gap", "craftworks:key-missing"]) for (const f of listeners.get(type) ?? []) await f({ detail: { space: "s1", below: 2 ** 24 * 5, epoch: 2 ** 24 * 5 } });
  t.mock.timers.tick(10 * 60e3);
  await new Promise(r => setImmediate(r));
  assert.deepEqual(w.sent.filter(([, it]) => it?.kind === "history-ask"), [], "no history ask sent by the page (the node's `gaps`, `reasks`)");
});

test("a member's history ask is not answered by the page, and a history answer is not kept by it", async () => {
  const w = world();
  const conversation = await (await load(CONVERSATION)).start(w.ctx);
  await conversation.accept();
  assert.deepEqual(w.sent.filter(([, it]) => it?.kind === "history"), [], "no history answer sent by the page (the node's `answers`)");
  assert.deepEqual(w.held, [], "no epoch held by the page — a page's deeper hold cleared the node's mark (the node's `kept_history`)");
});
