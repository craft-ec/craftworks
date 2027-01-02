// Who else has a document open (`packages/presence.js`), and `codoc`'s part of it: what is said, and how seldom.
import test from "node:test";
import assert from "node:assert/strict";
import { of, BEAT, GONE, MOVE, STAY, LINGER } from "../packages/presence.js";

const dev = n => String(n).repeat(64);
// Pages on one document, each with its clock off by `skew`; a word reaches the others at once.
function world() {
  let t = 1_800_000_000_000;
  const pages = [], words = new Map();
  const page = (n, { skew = 0, mute = false, may = () => true, who = `p${n}` } = {}) => {
    const x = { n, said: [], on: true };
    x.p = of({
      doc: "d", device: dev(n), me: who, now: () => t + skew, may,
      author: id => pages.find(q => dev(q.n) === id.slice(0, 64))?.who ?? null,
      say: mute ? null : w => {
        x.said.push(w);
        const row = { id: dev(n) + x.said.length, ...w };
        words.set(n, row);
        for (const q of pages) q.on && x.on && q.p.saw([row]);
      },
    });
    x.who = who;
    x.p.saw([...words.values()], true);
    pages.push(x);
    return x;
  };
  const run = (ms, at = {}) => {
    for (const end = t + ms; t < end; t += 1000) for (const x of pages) if (!x.gone) x.sees = x.p.here(at[x.n] ?? "");
  };
  return { page, run, now: () => t, skip: ms => (t += ms) };
}

test("alone, a document is said open once, and nothing after it", () => {
  const w = world(), a = w.page(1);
  w.run(STAY - 1000);
  assert.equal(a.said.length, 0, "one only glanced at is not said");
  w.run(3_600_000, { 1: "5" });
  assert.equal(a.said.length, 1);
});

test("two see each other at once, where each is, and seldom say more than that", () => {
  const w = world(), a = w.page(1, { skew: 200_000 });
  w.run(600_000);
  const b = w.page(2);
  w.run(8000, { 1: "7" });
  assert.deepEqual(b.sees.map(x => [x.who, x.at]), [["p1", "7"]]);
  assert.deepEqual(a.sees.map(x => x.who), ["p2"]);
  const n = a.said.length;
  w.run(400_000, { 1: "7" });
  assert.ok(a.said.length - n <= 400_000 / BEAT + 1, `${a.said.length - n} words in 400 s`);
  assert.equal(b.sees.length, 1);
  for (let i = 0; i < 60; i++) w.run(1000, { 1: String(i) });
  assert.ok(a.said.length - n <= 400_000 / BEAT + 1 + 60_000 / MOVE + 1, "a moving cursor is said every few seconds");
});

test("one who closes it is gone at once, one who vanishes after a while", () => {
  const w = world(), a = w.page(1), b = w.page(2), c = w.page(3);
  w.run(10_000);
  assert.equal(a.sees.length, 2);
  b.p.left(), (b.gone = true), (c.gone = true);
  w.run(1000);
  assert.deepEqual(a.sees.map(x => x.who), ["p3"]);
  w.run(GONE + BEAT);
  assert.equal(a.sees.length, 0);
});

test("after an outage they find each other again", () => {
  const w = world(), a = w.page(1), b = w.page(2);
  w.run(10_000);
  a.on = false;
  w.run(GONE + 60_000);
  assert.equal(a.sees.length + b.sees.length, 0);
  a.on = true;
  w.run(BEAT + 5000);
  assert.equal(a.sees.length, 1);
  assert.equal(b.sees.length, 1);
  a.gone = true;
  const n = b.said.length;
  w.run(LINGER * 10);
  assert.ok(b.said.length - n <= LINGER / BEAT + 3, "and one left alone falls silent");
});

test("an edit says where its writer is; nobody is taken for another, nor shown who may not edit", () => {
  const w = world(), a = w.page(1), b = w.page(2, { mute: true }), c = w.page(3, { who: "p1" });
  a.p.saw([{ id: dev(2) + "9", at: w.now(), p: "3" }]);
  assert.deepEqual(a.p.others().map(x => [x.who, x.at]), [["p2", "3"]]);
  a.p.saw([{ id: dev(2) + "8", at: w.now() - 5000, p: "1" }]);
  assert.equal(a.p.others()[0].at, "3", "an older one that came late changes nothing");
  a.p.saw([{ id: dev(3) + "1", at: w.now() }]);
  assert.equal(a.p.others().length, 1, "another device of one's own is not another person");
  a.p.saw([{ id: dev(9) + "1", at: w.now() }]);
  assert.equal(a.p.others().length, 1, "a writer nobody knows");
  a.p.saw([{ id: dev(2) + "7", at: w.now() + 1, p: "x".repeat(5000) }]);
  assert.equal(a.p.others()[0].at, null);
  const r = w.page(4, { may: () => false });
  r.p.saw([{ id: dev(2) + "9", at: w.now(), p: "3" }]);
  assert.equal(r.p.others().length, 0);
  const late = w.page(5);
  late.p.saw([{ id: dev(2) + "9", at: w.now() - GONE, p: "3" }], true);
  assert.equal(late.p.others().length, 0, "what stood there from before is no sign of anyone");
  void b, c;
});

// `codoc` with the real document core: two pages on one document in a space, its tables shared between them.
test("codoc: each sees where the other is, in the text as it is now; outside a space, and in a public one, nothing is said", async () => {
  const fs = await import("node:fs");
  const glue = await import("../packages/build/craftworks_doc.js");
  const { start } = await import("../packages/codoc.js");
  const wasm = fs.readFileSync(new URL("../packages/build/craftworks_doc_bg.wasm", import.meta.url));
  globalThis.addEventListener ??= () => {};
  globalThis.document ??= { hidden: false };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const net = { doc: new Map(), here: new Map() }, told = [], asked = [];
  let [pub, own] = [false, false];
  const table = (name, n) => ({
    settled: Promise.resolve(),
    rows: () => [...net[name]].map(([key, x]) => ({ key, ...x })),
    onChange: f => told.push(f),
    put: async (key, value) => (net[name].set(key, own ? { value } : { value, id: dev(n) + "1" }), told.forEach(f => f())),
  });
  const page = n => {
    const it = { ref: "x", id: "one", kind: "doc", by: "p1", title: "T", meta: {} };
    const r = { settled: null, author: row => `p${row.id[0]}`, members: () => [1, 2] };
    const caps = {
      items: { get: async () => it, outsideOf: async () => null, placeOf: async () => ({ place: own ? null : { id: "s", self: dev(n) }, public: pub, table: () => "doc" }), submit: async () => "x", boardOf: { strict: async () => null } },
      storage: { table: async name => (asked.push(name), table(name, n)) }, roles: { of: { strict: async () => r }, mayWrite: () => true }, space: { me: { strict: async () => `p${n}` } }, node: { hex: b => Buffer.from(b).toString("hex") },
      presence: { of }, "doc-glue": { ...glue, default: () => glue.default({ module_or_path: wasm }) }, "doc-wasm": wasm,
      kinds: { coedited: () => true }, content: { table: async () => table("doc", n) }, drafts: { holds: () => {} }, audience: { initialFor: async () => "members" },
    };
    return start({ require: async k => caps[k], say: e => String(e.message), background: (_, p) => Promise.resolve(p).catch(e => asked.push(String(e))), failed: () => {} });
  };
  const [a, b] = [await page(1), await page(2)];
  await a.create({ title: "T" });
  await a.splice("x", 0, 0, "hello world");
  await wait(450);
  assert.deepEqual((await b.here("x", "0")).map(x => [x.who, x.at]), [["p1", "11"]], "its edit says where it is");
  await a.here("x", "5");
  await b.here("x", "0");
  await wait(STAY + 100);
  await b.here("x", "0");
  await wait(MOVE);
  await a.here("x", "3-5");
  await wait(50);
  await b.splice("x", 0, 0, "so: ");
  assert.deepEqual((await b.here("x", "4")).map(x => [x.who, x.at]), [["p1", "7-9"]], "moved by what was written before it");
  await wait(450);
  assert.deepEqual((await a.here("x", "7")).map(x => [x.who, x.at]), [["p2", "4"]]);
  assert.ok(net.here.size === 2, "one row a device");
  await b.here("x", false);
  await wait(50);
  assert.deepEqual(await a.here("x", "7"), []);
  pub = true;
  const before = asked.length;
  const c = await page(1);
  await c.here("x", "1"), await wait(STAY + 100), await c.here("x", "1");
  assert.deepEqual(asked.slice(before), [], "a public document: no table of words read or written");
  // A person's own place, no space: public, a reader sees them where they type; private, there is nobody.
  for (const [open, sees] of [[true, [["p1", "3"]]], [false, []]]) {
    [pub, own] = [open, true], net.doc.clear();
    const [w, r] = [await page(1), await page(2)];
    await w.create({ title: "T" }), await w.splice("x", 0, 0, "abc");
    await wait(450);
    assert.deepEqual((await r.here("x", "0")).map(x => [x.who, x.at]), sees, open ? "their public one" : "their private one");
  }
});
