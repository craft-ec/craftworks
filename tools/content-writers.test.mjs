// WHOSE AN ITEM IS (packages/content.js): in a space's public table a row counts once its writer is known as a member's
// device, and as that member's whatever the row says; in the members' table a writer still being learned shows at once.
//   node --test tools/content-writers.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { start } from "../packages/content.js";

const [A, B, NEW] = ["a", "b", "c"].map(x => x.repeat(64));
const row = (key, writer, v) => ({ key, id: `${writer}1`, value: JSON.stringify({ kind: "post", body: key, at: 1, ...v }) });

async function room(name, rows, writers) {
  let rule = null, changed = () => {}, learned = () => {};
  const table = {
    rows: () => rows.filter(x => !rule || rule(x, [x])),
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
  const c = await (await start(ctx)).in({ kind: "board", id: "s/board", messages: name, scope: { kind: "server", id: "s" } });
  return { by: () => Object.fromEntries(c.list().map(x => [x.id, x.by])), learn: (w, did) => (writers.set(w, did), learned()) };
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
