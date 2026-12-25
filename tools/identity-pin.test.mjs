// A PIN ASK OF AN EARLIER BUILD (packages/identity.js `askPin`; owner 12-24: "why different account can't use the same
// PIN?"): for the account picked. A build that reads `ForAccount` is asked so, once. One from before (v467 and older)
// answers id 0, unreadable, and is then asked by the PIN alone: what it hands of ANOTHER account is a wrong PIN, told
// exactly as one nobody has — in the answer and in the trace.
// Run with no node and no page:   node --test tools/identity-pin.test.mjs
import test from "node:test";
import assert from "node:assert/strict";

globalThis.addEventListener = () => {};
globalThis.dispatchEvent = () => true;
globalThis.CustomEvent = class {};
const IDENTITY = process.env.IDENTITY_JS ?? new URL("../packages/identity.js", import.meta.url).href;
const FAULT = new URL("../packages/fault.js", import.meta.url).href;
const KEY = "1d".repeat(16);
const PRIOR = "earlier:code";

// `said(ask, pin, did)`: the earlier build's answer, or null — it cannot read the ask (id 0).
async function world(said) {
  const asks = [];
  const logs = [];
  let n = 0;
  const core = new Proxy({ identity_key: () => KEY }, { get: (t, k) => t[k] ?? ((...args) => ((n += 1), [n, [{ call: k, args, n }]])) });
  const node = {
    core,
    glue: { did_of: b => `did:${b}` },
    hex: b => (b instanceof Uint8Array ? Buffer.from(b).toString("hex") : b),
    bytes: b => b,
    didBytes: d => d.slice(4),
    listen: () => {},
    ask: async (frames, match) => {
      const f = frames[0];
      let s = { kind: "identity", answers: [{ id: f.n, answer: { refused: "NoSession" } }] };
      if (f.call === "frames_pin_from") {
        const [, ask, pin, did] = f.args;
        asks.push([ask, did ?? null]);
        const a = said(ask, pin, did);
        s = { kind: "identity", delegate: "earlier", answers: [a === null ? { id: 0, answer: { refused: "Unreadable" } } : { id: f.n, answer: a }] };
      }
      if (f.call === "frames_provision_from") {
        asks.push(["provision", f.args[3]]);
        s = { kind: "identity", delegate: "earlier", answers: [{ id: f.n, answer: said("provision", f.args[3]) }] };
      }
      if (!match(s)) throw new Error("no answer");
      return s;
    },
    read: async () => true,
    onContract: () => () => {},
  };
  const mods = { node, "identity-archive": new Uint8Array(0) };
  const ctx = {
    log: (k, d) => logs.push(`${k}: ${d?.what ?? ""}`),
    failed: () => {},
    background: (_w, p) => Promise.resolve(p).catch(() => {}),
    optional: (_w, f, fb) => Promise.resolve().then(() => (typeof f === "function" ? f() : f)).catch(() => (typeof fb === "function" ? fb() : fb)),
    require: async name => (name === "fault" ? (mods.fault ??= await (await import(FAULT)).start(ctx)) : mods[name]),
  };
  const id = await (await import(IDENTITY)).start(ctx);
  logs.length = 0;
  return { id, asks, logs };
}
// v467: every member by its PIN alone — A's "1111", B's "2222".
const old = (ask, pin, did) => (did ? null : pin === "1111" ? (ask === "unlock" ? { unlocked: { did: "A" } } : { handed: { did: "A" } }) : pin === "2222" ? (ask === "unlock" ? { unlocked: { did: "B" } } : { handed: { did: "B" } }) : { wrongPin: { triesLeft: 3 } });

test("a build that reads the account is asked for it, once; its count of tries passed on", async () => {
  const w = await world((_a, _p, did) => (did ? { wrongPin: { triesLeft: 3 } } : assert.fail("asked by the PIN alone")));
  assert.deepEqual(await w.id.handoverFrom(PRIOR, "1111", "did:A"), { wrongPin: { triesLeft: 3 } });
  assert.deepEqual(w.asks, [["handover", "A"]]);
});

test("a build from before: asked again by the PIN alone, and only so from then on; the account's own PIN hands it over", async () => {
  const w = await world(old);
  assert.deepEqual(await w.id.handoverFrom(PRIOR, "1111", "did:A"), { handed: { did: "A" } });
  await w.id.handoverFrom(PRIOR, "1111", "did:A");
  assert.deepEqual(w.asks, [["handover", "A"], ["handover", null], ["handover", null]]);
});

test("a build from before: another account's PIN and one nobody has are told alike, in the answer and in the trace", async () => {
  const told = async pin => {
    const w = await world(old);
    const r = [await w.id.handoverFrom(PRIOR, pin, "did:A"), await w.id.retireFrom(PRIOR, pin, "did:A")];
    return { r, asks: w.asks, logs: w.logs };
  };
  const other = await told("2222");
  assert.deepEqual(other, await told("9999"));
  assert.deepEqual(other.r[0], { wrongPin: {} });
  assert.ok(!other.r[1].retired, "the other account's member there is not retired");
  assert.ok(other.logs.length >= 2 && !/handed|unlocked/.test(other.logs.join()), other.logs.join());
});

test("a PIN set anew in an earlier build: one nobody knows first, then the new one; the new one another account's there: the first stays, and the trace is the same", async () => {
  const run = async taken => {
    const w = await world((ask, pin) => (ask === "provision" && pin === "777777" && taken ? { refused: "PinTaken" } : { unlocked: { did: "A" } }));
    const r = await w.id.replacePinFrom(PRIOR, "5eed", "did:A", "777777", "data");
    return { r, asks: w.asks, logs: w.logs };
  };
  const free = await run(false);
  const taken = await run(true);
  assert.equal(free.r.pin, "777777");
  assert.match(taken.asks[0][1], /^[0-9a-f]{64}$/);
  assert.equal(taken.r.pin, taken.asks[0][1]);
  assert.deepEqual(free.logs, taken.logs);
  assert.ok(taken.logs.length === 3 && !/refused/.test(taken.logs.join()));
});

test("…in a build that finds a member by its PIN alone: no usable PIN set there; nor in one that does not say which it is", async () => {
  for (const [says, alone] of [[old, true], [() => ({ silent: true }), false]]) {
    const w = await world((ask, pin, did) => (ask === "provision" ? { unlocked: { did: "A" } } : says(ask, pin, did)));
    const r = await w.id.replacePinFrom(PRIOR, "5eed", "did:A", "777777", "data");
    const set = w.asks.filter(a => a[0] === "provision");
    assert.equal(set.length, 1);
    assert.match(set[0][1], /^[0-9a-f]{64}$/);
    assert.deepEqual(r, { pin: set[0][1], alone });
  }
});

// THE OLD PIN THERE REPLACED BY ONE NOBODY KNOWS (FOUNDATION B11).
test("a build that finds a member by its PIN alone: the account's PIN replaced by a random one, its seeds left as held", async () => {
  const w = await world((ask, pin, did) => (ask === "provision" ? { unlocked: { did: "A" } } : old(ask, pin, did)));
  await w.id.handoverFrom(PRIOR, "1111", "did:A");
  w.asks.length = 0;
  assert.deepEqual(await w.id.closePinFrom(PRIOR, "1111", "did:A"), { replaced: true });
  const set = w.asks.filter(a => a[0] === "provision");
  assert.equal(set.length, 1);
  assert.match(set[0][1], /^[0-9a-f]{64}$/);
  assert.ok(!w.logs.join().includes(set[0][1]), "never told");
});
test("another account's PIN given there: no PIN replaced", async () => {
  const w = await world(old);
  await w.id.handoverFrom(PRIOR, "2222", "did:A");
  assert.ok((await w.id.closePinFrom(PRIOR, "2222", "did:A")).said);
  assert.ok(!w.asks.some(a => a[0] === "provision"));
});
test("a build that asks for the account keeps its PIN: the one a node goes back to", async () => {
  const w = await world((ask, _pin, did) => (did ? { handed: { did: "A" } } : null));
  await w.id.handoverFrom(PRIOR, "1111", "did:A");
  assert.deepEqual(await w.id.closePinFrom(PRIOR, "1111", "did:A"), { kept: true });
});
