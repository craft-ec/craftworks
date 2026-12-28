// NO FILE IS KEPT (12-28, `keep.js`): the login build reads 4,096 ids for one's tables and the app; files and what one
// played filled it. Here: none of them read or handed, those handed before let go, once a build on each node.
// Run with no node and no page:   node --test tools/keep-files.test.mjs
// NEGATIVE CONTROL: `KEEP_JS` = 03c8a850's packages/keep.js — the first three fail.
import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
const KEEP = process.env.KEEP_JS ? pathToFileURL(process.env.KEEP_JS).href : new URL("../packages/keep.js", import.meta.url).href;
const KEEP_JS_GIVEN = !!process.env.KEEP_JS; // (the old one's claims fail here for want of a bag: not what is tested)
const { start } = await import(KEEP);
globalThis.addEventListener ??= () => {}; // (the page's)
const ids = (tag, n) => Array.from({ length: n }, (_, i) => `${tag}${i}`);

// The node's lists (`identity::Request::Keep`): one handed empty is dropped.
function node(lists = {}, { silentAfter = Infinity } = {}) {
  const on = new Map(Object.entries(lists));
  const asked = [];
  return { on, asked, keep: (name, l) => (asked.push(name), asked.length > silentAfter ? null : (l.length ? on.set(name, l) : on.delete(name), { kept: l.length > 0 })) };
}
async function page(n, { files = [], played = [], records = {}, build = "b1", self = "me" } = {}) {
  const table = rows => ({ settled: Promise.resolve(), rows: () => [...rows].map(([key, value]) => ({ key, value })), put: async (k, v) => void rows.set(k, v), remove: async k => void rows.delete(k), removed: () => [] });
  const strict = f => Object.assign(f, { strict: f });
  const read = [];
  let run = null;
  const keep = new Map(Object.entries(records));
  const tables = { keep: table(keep), kept: table(new Map(played.map(r => [`w/${r}`, "{}"]))) };
  const mods = {
    copies: { build: "c1", hand: async name => (n.copied?.push(name), true), look: async () => null },
    storage: { table: async t => tables[t], own: async () => [], others: async () => [], namedByOthers: async () => [], siblings: async () => [], describe: async () => {}, describeSpaces: async () => {} },
    space: { account: strict(async () => ({ idBytes: "me", self })), mine: strict(async () => []) },
    files: { rows: async () => files, keep: async (_sp, row) => (read.push(row.id), { id: row.id, at: Date.now(), gens: 1, whole: 1, ids: ids(row.id, 26) }) },
    node: { hex: x => x, didBytes: x => x, glue: { CraftworksCore: { id_bytes: a => a } } },
    identity: { build, keepOnNode: async (name, l) => n.keep(name, l), contractsOf: async () => [], contractsPut: () => [] },
    index: { inboxId: async () => "inbox", spaceBags: async () => [], pointersId: async r => r, bag: {} },
    bags: { found: () => false, wrote: () => [] },
    conversation: { members: strict(async () => []) },
    yours: { open: async () => [] },
    lifecycle: { job: (_n, o) => (run = o.run) },
    auth: { check: async () => ({ member: "aa" }) },
  };
  const failed = [];
  await start({
    require: async m => mods[m] ?? assert.fail(`asked for ${m}`),
    optional: (_w, p, d) => p.catch(d), background: (_w, p) => p, total: (_n, _d, f) => f, cache: (m, k, f) => m.get(k) ?? m.set(k, f()).get(k),
    failed: (_w, e, m) => failed.push(m ?? e.message), log: () => {}, sitePieces: async () => ids("app", 1700),
  });
  return { keep, read, failed, ticks: async t => { for (let i = 0; i < t; i++) await run(); KEEP_JS_GIVEN || assert.deepEqual(failed, []); } };
}
const OPEN = { id: "song", pub: true }, MINE = { id: "letter", pub: false, n: 0 };

test("a file is neither read nor handed, public or private; the app is", async () => {
  const n = node();
  const p = await page(n, { files: [OPEN, MINE] });
  await p.ticks(5);
  assert.deepEqual(p.read, []);
  assert.deepEqual([...n.on.keys()].filter(k => k.startsWith("f/")), []);
  assert.equal(n.on.get("app").length, 1700);
});
const HAD = { "f//song": ids("s", 26), "f//letter": ids("l", 26), "w/r1": ids("r", 26), app: ids("app", 9) };
test("what this node was handed before is let go, once a build", async () => {
  const n = node(HAD);
  const p = await page(n, { files: [OPEN, MINE], played: ["r1"], records: { "f//song": JSON.stringify({ file: "song", at: Date.now(), onNode: true, by: "b1" }), "f//letter": JSON.stringify({ file: "letter", at: Date.now(), onNode: true, by: "b1" }) } });
  await p.ticks(1);
  assert.deepEqual([...n.on.keys()].filter(k => /^[fw]\//.test(k)), []);
  assert.equal(n.on.get("app").length, 1700);
  n.asked.length = 0;
  await p.ticks(2);
  assert.deepEqual(n.asked.filter(k => /^[fw]\//.test(k)), [], "not asked again");
});
test("another node of the account lets go of its own", async () => {
  const n = node(HAD);
  const p = await page(n, { files: [OPEN, MINE], played: ["r1"], self: "phone", records: { "let/me": JSON.stringify({ by: "b1", at: 1 }) } });
  await p.ticks(1);
  assert.deepEqual([...n.on.keys()].filter(k => /^[fw]\//.test(k)), []);
});
test("no answer: the rest at a later turn", async () => {
  const n = node(HAD, { silentAfter: 1 });
  const p = await page(n, { files: [OPEN, MINE], played: ["r1"] });
  await p.ticks(1);
  assert.equal(p.keep.has("let/me"), false);
});
