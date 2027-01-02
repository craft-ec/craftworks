// A document's changes (`packages/codoc.js`) are kept until their save is answered: one refused is sent again, those after it with it, and whoever
// reads the document has all of them. With the real document core (`packages/build/craftworks_doc`), over a table that can refuse.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as glue from "../packages/build/craftworks_doc.js";
import { start } from "../packages/codoc.js";
const wasm = fs.readFileSync(new URL("../packages/build/craftworks_doc_bg.wasm", import.meta.url));
globalThis.addEventListener ??= () => {};

// A table over the shared rows `rows`, as `how` lets it save.
const table = (rows, how) => ({
  settled: Promise.resolve(),
  rows: () => [...rows].map(([key, value]) => ({ key, value })),
  onChange: () => {},
  put: async (key, value) => {
    how.tries = (how.tries ?? 0) + 1;
    if (value.length > 65536) throw new Error("over the limit for one row");
    if (how.hold) await how.hold;
    if (how.refuse) throw new Error("refused");
    rows.set(key, value);
  },
  putRows: async list => list.forEach(([key, value]) => (value ? rows.set(key, value) : rows.delete(key))),
});

// One page on the shared rows `rows` (moved, `how.place` other than "one": on `how.other`).
async function page(rows, how) {
  const at = { one: table(rows, how) };
  const it = { id: "one", kind: "doc", by: "me", title: "T", meta: {} };
  const caps = {
    items: { get: async () => it, outsideOf: async () => null, placeOf: async () => ({ place: null, table: () => how.place ?? "one" }), submit: async () => "me/one", boardOf: { strict: async () => null } },
    storage: {}, roles: {}, space: { me: { strict: async () => how.who ?? "me" } }, node: { hex: b => Buffer.from(b).toString("hex") },
    presence: { of: () => null }, "doc-glue": { ...glue, default: () => glue.default({ module_or_path: wasm }) }, "doc-wasm": wasm,
    kinds: { coedited: () => true }, content: { table: async n => (at[n] ??= table(how.other, how)) }, drafts: { holds: f => (how.holding = f) }, audience: { initialFor: async () => "private" },
  };
  return start({ require: async n => caps[n], say: e => String(e.message), background: (_, p) => void Promise.resolve(p).catch(() => {}), failed: (_, e) => (how.said ??= []).push(e.message) });
}
const read = async rows => (await (await page(rows, {})).state("me/one")).text;
const wait = ms => new Promise(r => setTimeout(r, ms));

test("a change that was refused is sent again, and nothing after it is lost", async () => {
  const rows = new Map(), how = {};
  const c = await page(rows, how);
  await c.create({ title: "T" });
  await c.splice("me/one", 0, 0, "alpha ");
  assert.equal((await c.state("me/one")).saving.left, 1, "not said to be saved before it is");
  assert.equal(how.holding(), true, "an update waits");
  await wait(500);
  assert.equal((await c.state("me/one")).saving.left, 0);
  how.refuse = true;
  await c.splice("me/one", 6, 0, "bravo ");
  await wait(500);
  const s = (await c.state("me/one")).saving;
  assert.deepEqual(s, { left: 1, how: "unsaved", why: "refused" });
  const tries = how.tries;
  await c.splice("me/one", 12, 0, "charlie ");
  await wait(600);
  assert.equal(how.tries, tries, "typing on doesn't hurry it");
  how.refuse = false;
  await wait(4500);
  assert.equal((await c.state("me/one")).saving.left, 0);
  assert.equal(how.holding(), false);
  assert.equal(await read(rows), "alpha bravo charlie ");
});

test("what is typed while a save is on its way is not said to be saved with it", async () => {
  const rows = new Map(), how = {};
  const c = await page(rows, how);
  await c.create({ title: "T" });
  let go;
  how.hold = new Promise(r => (go = r));
  await c.splice("me/one", 0, 0, "alpha ");
  await wait(450);
  await c.splice("me/one", 6, 0, "bravo ");
  assert.equal((await c.state("me/one")).saving.left, 2);
  how.hold = null;
  go();
  await wait(100);
  assert.equal((await c.state("me/one")).saving.left, 0);
  assert.equal(await read(rows), "alpha bravo ");
});

test("a long paste fits in rows, whole", async () => {
  const rows = new Map(), c = await page(rows, {});
  await c.create({ title: "T" });
  const long = Array.from({ length: 20000 }, (_, i) => String.fromCodePoint(i % 7 ? 0x4e00 + ((i * 7919) % 20000) : 0x1f600 + (i % 60))).join("");
  await c.splice("me/one", 0, 0, long);
  await c.splice("me/one", 0, 2, "x");
  await wait(600);
  assert.equal((await c.state("me/one")).saving.left, 0);
  assert.equal(await read(rows), `x${long.slice(2)}`);
});

test("a file's cells, text and marks written at once: few rows, each within the limit, all there", async () => {
  const rows = new Map(), c = await page(rows, {});
  await c.create({ title: "T" });
  const cells = Array.from({ length: 5000 }, (_, i) => [`c:A${i + 1}`, i % 9 ? `row ${i}` : "漢".repeat(300)]);
  await c.fill("me/one", { text: "alpha bravo", marks: [{ start: 0, end: 5, name: "bold", value: null }, { start: 0, end: 11, name: "block", value: "h1" }], cells });
  await c.fill("me/one", { cells: [["c:A2", null]] });
  for (let n = 0; n < 100 && (await c.state("me/one")).saving.left; n++) await wait(50);
  const s = await c.state("me/one");
  assert.equal(s.saving.left, 0);
  assert.ok(rows.size < 60, `${rows.size} rows`);
  const there = await (await page(rows, {})).state("me/one");
  assert.deepEqual(there.cells, Object.fromEntries(cells.filter(([k]) => k !== "c:A2")));
  assert.deepEqual([there.text, there.marks.map(m => m.name).sort()], ["alpha bravo", ["block", "bold"]]);
  const quiet = await c.state("me/one", { since: s.v });
  assert.equal("cells" in quiet, false, "nothing new: only how it stands");
});

test("another account logged in: nothing is written as theirs", async () => {
  const rows = new Map(), how = {}, c = await page(rows, how);
  await c.create({ title: "T" });
  const n = rows.size;
  await c.splice("me/one", 0, 0, "mine");
  how.who = "someone else";
  await wait(600);
  assert.equal(rows.size, n);
  assert.equal((await c.state("me/one")).saving.left, 1);
});

test("a long document moves whole, and where it was goes only once it is there", async () => {
  const rows = new Map(), how = { other: new Map() }, c = await page(rows, how);
  await c.create({ title: "T" });
  const long = Array.from({ length: 30000 }, (_, i) => String.fromCharCode(0x4e00 + ((i * 7919) % 20000))).join("");
  await c.splice("me/one", 0, 0, long);
  const m = await c.lift("me/one");
  assert.equal(await read(rows), long, "saved before it is lifted");
  how.place = "two";
  how.refuse = true;
  const going = m.into("me/one");
  const typed = c.splice("me/one", 0, 0, "after ");
  await wait(300);
  assert.equal(await read(rows), long, "refused in its new place: still where it was");
  how.refuse = false;
  await going;
  m.done();
  await typed;
  await wait(600);
  assert.equal(rows.size, 0);
  assert.equal(await read(how.other), `after ${long}`, "what was typed meanwhile goes where it is now");
});

test("changes that wait for one never saved: said after a minute, how many, and what they typed", async t => {
  const rows = new Map(), how = {};
  const c = await page(rows, how);
  await c.create({ title: "T" });
  let gone;
  for (const w of ["alpha ", "beta ", "gamma ", "delta "]) {
    const before = new Set(rows.keys());
    await c.splice("me/one", 0, 0, w);
    await wait(500);
    if (w === "beta ") gone = [...rows].find(([k]) => !before.has(k));
  }
  rows.delete(gone[0]);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const told = {}, d = await page(rows, told);
  const first = await d.state("me/one");
  assert.deepEqual([first.text, first.gap], ["alpha ", null]);
  t.mock.timers.tick(60_000);
  assert.deepEqual((await d.state("me/one")).gap, { changes: 2, missing: 1, text: "gamma \ndelta ", cells: {} });
  assert.deepEqual(told.said, ["2 change(s) of a doc wait for 1 that never came"]); // (never what)
});
