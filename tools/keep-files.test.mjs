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
async function page(n, { files = [], played = [], records = {}, build = "b1", self = "me", keysGone = false, others = [], siblings = [], mine = [], left = [] } = {}) {
  const table = rows => ({ settled: Promise.resolve(), rows: () => [...rows].map(([key, value]) => ({ key, value })), put: async (k, v) => void rows.set(k, v), remove: async k => void rows.delete(k), removed: () => [] });
  const strict = f => Object.assign(f, { strict: f });
  const read = [];
  let run = null;
  const keep = new Map(Object.entries(records));
  const mls = { ...table(new Map()), id: CH, app: "mls", answer: async () => {}, rootNow: () => "r", blocksNow: () => ["b1", "b2"], keep: async () => ({ name: "mls", at: Date.now(), ids: [CH, "b1", "b2"] }) };
  const tables = { keep: table(keep), mls: null, kept: table(new Map(played.map(r => [`w/${r}`, "{}"]))) };
  const mods = {
    copies: { build: "c1", hand: async (name, _r, l) => (n.copied?.push(name), n.lists?.set(name, l), true), look: async () => null, letGo: async u => (n.gone?.push(...u), true) },
    storage: { table: async t => (t === "mls" ? (keysGone ? assert.fail("its tree is lost") : (tables.mls = mls)) : tables[t]), own: async () => [tables.mls].filter(Boolean), others: async () => others, namedByOthers: async () => [], siblings: async () => siblings, describe: async () => {}, describeSpaces: async () => {} },
    space: { tables: { channel: "mls" }, account: strict(async () => ({ idBytes: "me", self })), mine: strict(async () => mine), left: async () => new Set(left) },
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
  const K = await start({
    require: async m => mods[m] ?? assert.fail(`asked for ${m}`),
    optional: (_w, p, d) => p.catch(d), background: (_w, p) => p, total: (_n, _d, f) => f, cache: (m, k, f) => m.get(k) ?? m.set(k, f()).get(k),
    failed: (_w, e, m) => failed.push(m ?? e.message), log: () => {}, sitePieces: async () => ids("app", 1700),
  });
  return { keep, read, failed, now: K.now, ticks: async t => { for (let i = 0; i < t; i++) await run(); KEEP_JS_GIVEN || keysGone || assert.deepEqual(failed, []); } };
}
const CH = "ab".repeat(32); // (a contract's id: the records are read by them)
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

// THE ACCOUNT's KEY CHANNEL (12-28): no page opened it, so it was neither kept nor copied. And a page that finds it gone
// still names it: a list handed without it lets go of its copy just when it is needed.
test("the account's key channel is copied, and still named by a page that cannot open it", async () => {
  const n = Object.assign(node(), { lists: new Map() });
  const p = await page(n, {});
  await p.ticks(1);
  assert.ok(n.lists.get("catalogs").includes(CH), "its head is copied");
  assert.deepEqual(n.lists.get(`t/${CH}`), ["b1", "b2"], "and its tree");
  n.lists.clear();
  const later = await page(n, { records: Object.fromEntries(p.keep), keysGone: true });
  await later.ticks(1);
  assert.ok(n.lists.get("catalogs").includes(CH), "gone, and named all the same");
  await later.now(); // ("keep now" goes on without it)
});

// A SHARE OF WHAT OTHERS WROTE (12-28): in one's own spaces alone, a table a turn, under its space's name; let go when left.
test("others' tables in one's spaces are handed last, under their space, and let go with it", async () => {
  const t = (id, spaceId, root = "r1", blocks = [`${id}-b`]) => ({ id, app: "x", spaceId, rootNow: () => root, blocksNow: () => blocks });
  const n = Object.assign(node(), { lists: new Map(), copied: [], gone: [] });
  const phone = t("phone", "sp1");
  const others = [phone, t("ann", "sp1"), t("bob", "sp1"), t("half", "sp1", "r1", null), t("stranger", "sp9"), t("friend", null)];
  const p = await page(n, { others, siblings: [phone], mine: [{ id: "sp1", idBytes: "sp1", kind: "server" }], left: ["sp2"] });
  const handed = () => n.copied.filter(k => k.startsWith("o/"));
  await p.ticks(1);
  assert.deepEqual(handed(), ["o/sp1/t/ann"], "one a turn");
  assert.deepEqual(n.lists.get("o/sp1/t/ann"), ["ann", "ann-b"]);
  assert.ok(n.copied.indexOf("o/sp1/t/ann") > n.copied.indexOf(`t/${CH}`), "one's own first");
  await p.ticks(3);
  assert.deepEqual(handed(), ["o/sp1/t/ann", "o/sp1/t/bob"], "each once while it stands; no other space's, none half here");
  assert.deepEqual(n.gone, ["o/sp2/"], "the space left, once");
});
