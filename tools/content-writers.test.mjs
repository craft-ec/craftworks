// WHOSE AN ITEM IS (packages/content.js): in a space's public table a row counts once its writer is known as a member's
// device, and as that member's whatever the row says; in the members' table a writer still being learned shows at once.
//   node --test tools/content-writers.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { start } from "../packages/content.js";

const [A, B, NEW] = ["a", "b", "c"].map(x => x.repeat(64));
const row = (key, writer, v) => ({ key, id: `${writer}1`, value: JSON.stringify({ kind: "post", body: key, at: 1, ...v }) });

// `page`: the table read by pages (`content.in(…, { paged: true })`) through this.
async function room(name, rows, writers, page = null) {
  let rule = null, changed = () => {}, learned = () => {};
  const table = {
    rows: () => (page ? [] : rows.filter(x => !rule || rule(x, [x]))),
    page,
    admit: f => ((rule = f), changed()),
    onChange: f => (changed = f),
    settled: Promise.resolve(),
  };
  const r = { author: x => writers.get(x.id.slice(0, 64)) ?? null, onChange() {}, onWriters: f => (learned = f), can: () => true, allows: () => true };
  const parts = {
    storage: { table: async () => table, isPublicTable: n => /^x[0-9a-f]{12}-pub-/.test(n) },
    node: { newHex: () => "00" },
    space: { me: { strict: async () => "did:a" } },
    moderation: { lists: async () => ({ flagged: () => false, onChange() {} }), of: async () => ({ hidden: () => new Set(), onChange() {} }) },
    roles: { of: async () => r, mayWrite: () => true, onChecked() {} },
    kinds: { all: () => ["post"], attaching: () => ["comment"], action: () => null, of: k => k === "post", collaborative: () => false },
    signals: { byMark: () => null },
  };
  const ctx = { require: async n => parts[n], optional: (_, p, d) => Promise.resolve(p).catch(d), background: (_, p) => p, least: x => x[0], view() {} };
  const c = await (await start(ctx)).in({ kind: "board", id: "s/board", messages: name, scope: { kind: "server", id: "s" } }, { paged: !!page });
  return { c, change: () => changed(), by: () => Object.fromEntries(c.list().map(x => [x.id, x.by])), learn: (w, did) => (writers.set(w, did), learned()) };
}

test("a public table: a writer not known there waits, then counts as whose device it is", async () => {
  const r = await room("x0123456789ab-pub-board", [row("t1", A, { by: "did:a" }), row("t2", NEW, { by: "did:b" }), row("t3", NEW, {})], new Map([[A, "did:a"], [B, "did:b"]]));
  assert.deepEqual(r.by(), { t1: "did:a" });
  r.learn(NEW, "did:b");
  assert.deepEqual(r.by(), { t1: "did:a", t2: "did:b", t3: "did:b" });
});

test("the members' table: a writer still being learned shows at once", async () => {
  const r = await room("x0123456789ab-board", [row("t1", A, { by: "did:a" }), row("t2", NEW, { by: "did:b" })], new Map([[A, "did:a"]]));
  assert.deepEqual(r.by(), { t1: "did:a", t2: "did:b" });
});

// 12-29: a writer's page that came late (its blocks silent) was taken for "nothing there": 48 of 60 posts until a reopen.
test("read by pages: a time window read while a writer's page was late is read again whole when it comes", async () => {
  const at = Date.now() - 60 * 60000;
  const rows = Array.from({ length: 60 }, (_, i) => row(`t${(at + i * 1000).toString(36).padStart(9, "0")}${"0".repeat(8)}`, A, { by: "did:a" }));
  let late = true;
  const page = async ({ lo = "", hi = "", before = "", limit }) => {
    if (late) return { rows: [], next: null, gone: [], late: true };
    const of = rows.filter(x => x.key >= lo && (!hi || x.key < hi) && (!before || x.key < before)).reverse();
    return { rows: of.slice(0, limit), next: of.length > limit ? of[limit - 1].key : null, gone: [], late: false };
  };
  const r = await room("x0123456789ab-board", rows, new Map([[A, "did:a"]]), page);
  await r.c.since(at - 1000);
  assert.equal(r.c.list().length, 0);
  late = false;
  r.change();
  await new Promise(f => setTimeout(f, 20));
  assert.equal(r.c.list().length, 60);
});
