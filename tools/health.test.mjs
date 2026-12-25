// A PAGE's REPORTS (`packages/health.js`) with no node: sent while the login never answers, tried again when the node does
// not take them, the repeats counted — and the node's own account of its answers and refusals (`node.answers`).
//   node --test tools/health.test.mjs
import test from "node:test";
import assert from "node:assert/strict";

globalThis.addEventListener ??= () => {};

const load = p => import(new URL(`../packages/${p}.js`, import.meta.url).href);
const [healthMod, nodeMod, faultMod] = [await load("health"), await load("node"), await load("fault")];

function page({ takes = () => true } = {}) {
  const got = [];
  let tries = 0;
  const required = [];
  const ctx = {
    siteV: "abc",
    log: () => {},
    background: (w, p) => Promise.resolve(p).catch(() => {}),
    optional: (w, f, fb) => Promise.resolve().then(() => (typeof f === "function" ? f() : f)).catch(() => (typeof fb === "function" ? fb() : fb)),
    require: async n => {
      required.push(n);
      if (n === "node")
        return {
          glue: { CraftworksCore: { seal_to: (_to, data) => data } },
          bytes: h => new Uint8Array(Buffer.from(h, "hex")),
          within: (p, ms, d) => Promise.race([p, new Promise(r => setTimeout(r, ms, d))]),
          WAIT: { hint: 20 },
        };
      if (n === "support-config") return new TextEncoder().encode(JSON.stringify({ support: "ab".repeat(32) }));
      if (n === "bags")
        return {
          refAddress: async r => r,
          chained: async (at, day, item) => {
            if (!takes(++tries)) throw new Error("no answer from the node in 60 s");
            got.push([await at(day, 0), JSON.parse(new TextDecoder().decode(item))]);
          },
        };
      throw new Error(`no ${n}`);
    },
  };
  return { ctx, got, required };
}

// What was reported is sent together a few seconds later: the clock moved on, and what follows from it let run.
const clock = t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  return async ms => {
    for (const step of [0, ms, 50, 50]) {
      t.mock.timers.tick(step);
      for (let i = 0; i < 40; i++) await new Promise(r => setImmediate(r));
    }
  };
};
const sent = p => p.got.flatMap(([, x]) => x.list.map(i => ({ ...i, r: x.r, v: x.v })));

test("a report goes while the login never answers, saying nobody's name", async t => {
  const pass = clock(t);
  const p = page();
  const h = await healthMod.start(p.ctx);
  h.whose(() => new Promise(() => {}));
  const said = h.report({ k: "stuck", s: "/chat", why: "x" });
  await pass(4000);
  assert.equal(await said, true);
  assert.equal(p.got[0][0], `health ${new Date().toISOString().slice(0, 10)}`);
  const [item] = sent(p);
  assert.deepEqual([item.k, item.r, item.v], ["stuck", null, "abc"]);
  assert.ok(!p.required.some(n => ["auth", "space", "index", "identity"].includes(n)), p.required.join());
});

test("what is reported within seconds goes as one item, an account as its first 8 hex; too much for one, as two", async t => {
  const pass = clock(t);
  const p = page();
  const h = await healthMod.start(p.ctx);
  h.whose(async () => ({ id: `did:craftec:${"12345678".repeat(8)}` }));
  for (const k of ["seen", "visit", "stuck"]) h.report({ k });
  await pass(4000);
  assert.equal(p.got.length, 1);
  assert.deepEqual(sent(p).map(x => [x.k, x.r]), [["seen", "12345678"], ["visit", "12345678"], ["stuck", "12345678"]]);
  for (let i = 0; i < 4; i++) h.report({ k: "big", why: String(i), d: "x".repeat(5000) });
  await pass(4000);
  assert.equal(p.got.length, 3);
  assert.equal(sent(p).length, 7);
});

test("the same report again in the hour is counted, not sent", async t => {
  const pass = clock(t);
  const p = page();
  const h = await healthMod.start(p.ctx);
  for (let i = 0; i < 34; i++) h.report({ k: "lifecycle-save", s: "music", why: "refused" });
  h.report({ k: "lifecycle-save", s: "music", why: "another reason" });
  await pass(4000);
  assert.equal(sent(p).length, 2);
  assert.deepEqual(h.repeats(), { "lifecycle-save": 33 });
});

test("a report the node did not take is tried again, with the time it happened", async t => {
  const pass = clock(t);
  const p = page({ takes: n => n > 2 });
  const h = await healthMod.start(p.ctx);
  const before = Date.now();
  const one = h.report({ k: "stuck" });
  await pass(4000);
  assert.equal(await one, false);
  assert.deepEqual([h.sent().waiting, h.sent().written], [1, 0]);
  await pass(30000);
  await pass(4000);
  assert.equal(p.got.length, 0);
  await pass(60000);
  await pass(4000);
  assert.ok(Math.abs(sent(p)[0].at - before) < 3000);
  assert.deepEqual([h.sent().waiting, h.sent().written, h.sent().lost], [0, 1, 0]);
});

test("the node's answers by how long they took, its refusals by their words, ids taken out", async () => {
  let socket;
  globalThis.location ??= { protocol: "http:", host: "x", hostname: "x" };
  globalThis.WebSocket = class {
    constructor() {
      socket = this;
      setTimeout(() => this.onopen(), 0);
    }
    send() {}
    say(o) {
      this.onmessage({ data: new TextEncoder().encode(JSON.stringify(o)).buffer });
    }
  };
  const base = { params: new URLSearchParams(), log: () => {} };
  const fault = await faultMod.start(base);
  const glue = { default: async () => {}, CraftworksCore: class { take(d) { return new TextDecoder().decode(d); } } };
  const node = await nodeMod.start({ ...base, require: async n => (n === "fault" ? fault : n === "core-glue" ? glue : new Uint8Array(0)) });
  const id = "EckhKsQWCG6hSJqhRvxXqBEkFMBCm41YHTKnKRmMznpJ";
  const a = node.ask([], s => s.kind === "refused", `writing ${id}`);
  const b = node.ask([], s => s.kind === "put", "saving");
  socket.say({ kind: "refused", said: `too many large writes for ${id}` });
  socket.say({ kind: "put" });
  await Promise.all([a, b]);
  await assert.rejects(node.ask([], () => false, "a key", 10));
  socket.say({ kind: "refused", said: 'Refused { said: "queue full", code: "operation_error" }' });
  const x = node.answers();
  assert.deepEqual(x.lat, [2, 0, 0, 0, 0, 0, 0]);
  assert.equal(x.unanswered, 1);
  assert.deepEqual(x.refused, { "too many large writes for … | writing …": 1, "queue full (operation_error) | (no question waiting for it)": 1 });
});

test("the trace: what is a problem, what is slow, the same line counted", async () => {
  const { lineOf, folded } = await load("trace");
  const bad = e => lineOf(e).bad;
  assert.ok(bad({ step: "write refused" }) && bad({ step: "page failed" }) && bad({ step: "video-studio", bad: true }));
  assert.ok(bad({ step: "lifecycle save", what: "notes#3: OWED → REFUSED (refuse)" }));
  assert.ok(!bad({ step: "lifecycle session", what: "this: OPENING → OPEN (open)" }) && !bad({ step: "loaded", what: "failed-look" }));
  assert.ok(lineOf({ step: "mounted", ms: 4000 }).slow && !lineOf({ step: "mounted", ms: 40 }).slow);
  const f = folded([{ t: 1, step: "waiting", what: "x (try 1)" }, { t: 2, step: "waiting", what: "x (try 2)" }, { t: 3, step: "page" }, { t: 4, step: "waiting", what: "x (try 3)" }]);
  assert.deepEqual(f.map(x => [x.n, x.from.t, x.e.t]), [[2, 1, 2], [1, 3, 3], [1, 4, 4]]);
});
