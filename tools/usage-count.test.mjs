// USE COUNTED ONCE, NEVER LOST (`packages/usage.js`): pages counting the same item at once add up, a refused write is
// written again whole, rows from before pages had their own still count, and the public total is told rarely.
import test from "node:test";
import assert from "node:assert/strict";
globalThis.addEventListener ??= () => {};
globalThis.document ??= { visibilityState: "visible", hasFocus: () => true };
const later = globalThis.setTimeout;
globalThis.setTimeout = (f, ms, ...a) => (t => (ms > 5000 && t.unref?.(), t))(later(f, ms, ...a)); // (its start-up check, 15 s on: not waited for)
const { start } = await import("../packages/usage.js");

const month = new Date().toISOString().slice(0, 7);
const day = new Date().toISOString().slice(0, 10);
// One account's table, as every page of it reads it (each page's writes seen by the others only once `sync`ed).
function account(rows = {}) {
  const shared = new Map(Object.entries(rows).map(([k, v]) => [k, JSON.stringify(v)]));
  const told = [];
  const page = async () => {
    const held = new Map(shared);
    const own = new Map();
    let refuse = 0;
    const t = {
      settled: Promise.resolve(),
      decided: async () => ({ s: "present" }),
      rows: () => [...held].map(([key, value]) => ({ key, value })),
      put: async (k, v) => {
        if (refuse-- > 0) throw new Error("the node was busy");
        held.set(k, v);
        own.set(k, v);
      },
    };
    const jobs = {};
    const parts = {
      storage: { table: async () => t },
      index: { monthOf: (at = Date.now()) => new Date(at).toISOString().slice(0, 7), monthBefore: () => "2000-01" },
      items: { used: (ref, x) => told.push({ ref, ...x }) },
      lifecycle: { job: (name, j) => (jobs[name] = j.run) },
      node: { glue: { levels: () => "[]" } },
      space: { me: { strict: async () => null }, account: async () => null },
      directory: {},
    };
    const u = await start({ require: async n => parts[n], failed: () => {}, total: (_n, _e, f) => f, background: (_n, p) => p, every: () => {} });
    const play = (ref, from, to) => {
      const m = Object.assign(new EventTarget(), { currentTime: from, paused: false, seeking: false, playbackRate: 1 });
      u.watch(m, ref, { kind: "video", title: "x" });
      for (let i = from; i <= to; i++) (m.currentTime = i), m.dispatchEvent(new Event("timeupdate"));
    };
    return { u, jobs, play, refuse: n => (refuse = n), sync: () => own.forEach((v, k) => shared.set(k, v)), seconds: async () => (await u.month(month)).map(r => [r.ref, r.s]) };
  };
  return { page, told };
}
const REF = "did:craftec:abc/t1";

test("two pages counting one item at once are added up", async () => {
  const a = account();
  const [x, y] = [await a.page(), await a.page()];
  x.play(REF, 0, 40), y.play(REF, 0, 30);
  await Promise.all([x.u.flush(), y.u.flush()]);
  x.sync(), y.sync();
  assert.deepEqual(await (await a.page()).seconds(), [[REF, 70]]);
});
test("a refused write is written again, once counted", async () => {
  const a = account();
  const x = await a.page();
  x.refuse(1);
  x.play(REF, 0, 15);
  await x.u.flush();
  x.play(REF, 0, 5);
  assert.deepEqual(await x.seconds(), [[REF, 20]]);
  assert.deepEqual(await x.seconds(), [[REF, 20]]);
});
test("a month from before pages had their own rows still counts, its days not twice", async () => {
  const old = { kind: "video", title: "x", s: 100, b: 7, n: 2 };
  const a = account({ [`m:${month}:${REF}`]: old, [`d:${day}:${REF}`]: old, [`t:${REF}`]: { s: 100, b: 7, gs: 100, gb: 7 } });
  const x = await a.page();
  x.play(REF, 0, 70);
  const [r] = await x.u.month(month);
  assert.deepEqual([r.s, r.b, r.n], [170, 7, 2]);
  await x.u.flush(true);
  assert.deepEqual(a.told, [{ ref: REF, s: 170 }]);
});
test("a long play is told a few times, not each minute", async () => {
  const a = account();
  const x = await a.page();
  for (let m = 0; m < 120; m++) x.play(REF, 0, 60), await x.u.flush();
  await x.u.flush(true);
  assert.ok(a.told.length < 10, `told ${a.told.length} times`);
  assert.ok(a.told.at(-1).s >= 7200 / 1.25);
});
test("a Short is told once it stops, from 5 seconds on; what is in the account stays exact", async () => {
  const a = account();
  const x = await a.page();
  x.play(REF, 0, 4);
  await x.u.flush(true);
  assert.deepEqual(a.told, []);
  x.play(REF, 0, 19);
  await x.u.flush();
  assert.deepEqual(a.told, [], "still playing: not told yet");
  await x.u.flush(true);
  assert.deepEqual(a.told, [{ ref: REF, s: 23 }]);
  assert.deepEqual(await x.seconds(), [[REF, 23]]);
});
test("what a closed page could not tell, the next one does, once", async () => {
  const a = account();
  const x = await a.page();
  x.play(REF, 0, 20);
  await x.u.flush(); // (written, and closed before it stopped)
  x.sync();
  const y = await a.page();
  await y.jobs["usage-told"]();
  await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(a.told, [{ ref: REF, s: 20 }]);
});
test("seconds an app's frame tells several at once all count, and never more than passed", async () => {
  const a = account(), x = await a.page(), real = Date.now;
  let t = real();
  Date.now = () => t;
  try {
    x.u.onScreen(REF, { kind: "form", title: "x" });
    t += 9000; // (the page was busy)
    for (let i = 0; i < 9; i++) x.u.onScreen(REF, { kind: "form", title: "x" });
    for (let i = 0; i < 50; i++) x.u.onScreen(REF, { kind: "form", title: "x" }); // (made up)
  } finally {
    Date.now = real;
  }
  assert.deepEqual(await x.seconds(), [[REF, 11]]);
});
test("an item's first 5 seconds are written down at the next look, not only after 30", async () => {
  const a = account(), x = await a.page();
  x.play(REF, 0, 4);
  x.jobs["usage-flush"]();
  await new Promise(r => setTimeout(r, 10));
  x.sync();
  assert.deepEqual(await (await a.page()).seconds(), []);
  x.play(REF, 0, 2);
  x.jobs["usage-flush"]();
  await new Promise(r => setTimeout(r, 10));
  x.sync();
  assert.deepEqual(await (await a.page()).seconds(), [[REF, 6]]);
});
