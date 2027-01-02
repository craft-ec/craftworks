// HOW OFTEN WHAT IS STORED OF AN UPLOAD IS WRITTEN DOWN (`packages/files-notes.js`; 2027-01-02: 281 saves in 19 minutes beside a film's pieces):
// 2 s apart at first, half a minute at most; at once when the page is put away; each one save, whatever it changes.
//   node --test tools/files-notes.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { part } from "./parts.mjs";

const on = {};
globalThis.addEventListener = (k, f) => (on[k] = f);
globalThis.document = { visibilityState: "visible", addEventListener: (k, f) => (on[k] = f) };
const rows = new Map();
let saves = 0;
const ups = { settled: Promise.resolve(), rows: () => [...rows].map(([key, value]) => ({ key, value })), putRows: async l => ((saves += 1), l.forEach(([k, v]) => (v === null ? rows.delete(k) : rows.set(k, v)))) };
const notes = (await part("files-notes", { background: (_w, p) => p }))({ storage: { table: async () => ups }, over: new Set(), noting: new Map() });
const settle = () => new Promise(r => setImmediate(r));

test("a film of 40 minutes, a piece every second: some 90 saves, never more than 30 s unsaid, and what is read back is what was said", async t => {
  t.mock.timers.enable({ apis: ["Date"] });
  const u = { keyHex: "k", name: "film", size: 1, type: "", stored: [], extra: {}, prog: await notes.uploadsProgress("k") };
  const n = notes.notesOf(u);
  notes.going.add(n);
  let [most, last] = [0, 0];
  for (let s = 1; s <= 2400; s++) {
    t.mock.timers.tick(1000);
    (u.stored[Math.floor(s / 32)] ??= []).push([s, "x"]);
    const before = saves;
    n.now();
    await settle();
    if (saves > before) last = s;
    most = Math.max(most, s - last);
  }
  assert.ok(saves > 60 && saves < 130, `${saves} saves`);
  assert.ok(most <= 31, `${most} s unsaid`);
  // Put away: the rest said at once, and once.
  const before = saves;
  n.now();
  globalThis.document.visibilityState = "hidden";
  on.visibilitychange();
  await settle();
  assert.equal(saves, before + 1);
  on.pagehide();
  await settle();
  assert.equal(saves, before + 1, "nothing new: nothing said");
  assert.deepEqual(JSON.parse((await notes.uploadsProgress("k")).read()).stored, u.stored);
});
