// NO FILE IS KEPT (12-28, `keep.js`): the login build reads 4,096 ids for one's tables and the app; files and what one
// played filled it. Here: none of them read or handed, those handed before let go, once a build on each node.
// Run with no node and no page:   node --test tools/keep-files.test.mjs
// NEGATIVE CONTROL: `KEEP_JS` = 03c8a850's packages/keep.js — the first three fail.
import { start as startFault } from "../packages/fault.js";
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
async function page(n, { files = [], played = [], records = {}, build = "b1", self = "me", keysGone = false, others = [], siblings = [], mine = [], left = [], more = [], room = 4096, listed = {} } = {}) {
  const table = rows => ({ settled: Promise.resolve(), rows: () => [...rows].map(([key, value]) => ({ key, value })), put: async (k, v) => void rows.set(k, v), putRows: async l => (n.writes?.push(l.length), l.forEach(([k, v]) => rows.set(k, v))), remove: async k => void rows.delete(k), removed: () => [] });
  const strict = f => Object.assign(f, { strict: f });
  const read = [];
  let run = null;
  const keep = new Map(Object.entries(records));
  const mls = { ...table(new Map()), id: CH, app: "mls", answer: async () => {}, rootNow: () => "r", blocksNow: () => ["b1", "b2"], keep: async () => ({ name: "mls", at: Date.now(), ids: [CH, "b1", "b2"] }) };
  const tables = { keep: table(keep), mls: null, kept: table(new Map(played.map(r => [`w/${r}`, "{}"]))) };
  const mods = {
    copies: { build: "c1", room, short: name => new Set(n.short?.(name) ?? []), held: async id => n.held?.(id) ?? null, has: async id => !n.lacks?.includes(id), hand: async (name, _r, l, how) => (n.copied?.push(name), n.handed?.(name, l, how), n.lists?.set(name, l), true), look: async () => n.look?.() ?? null, shorten: async (name, _r, l, how) => (await new Promise(r => setTimeout(r, n.slow ?? 0)), l.length ? n.handed?.(name, l, how) : null, l.length ? 0 : n.waits?.(name) ?? 0), letGo: async u => (n.gone?.push(...u), true) },
    storage: { table: async t => (t === "mls" ? (keysGone ? assert.fail("its tree is lost") : (tables.mls = mls)) : tables[t]), own: async () => [tables.mls, ...(n.open ? more : [])].filter(Boolean), ownAnswered: async () => ({ tables: [tables.mls, ...(n.open ? more : [])].filter(Boolean), missing: listed.missing ?? [] }), others: async () => others, namedByOthers: async () => [], siblings: async () => siblings, describe: async o => ((n.open = !!o?.all), listed.mine ?? []), has: async () => false, describeSpaces: async o => (o?.all ? listed.spaces ?? [] : []) },
    space: { tables: { channel: "mls" }, account: strict(async () => ({ idBytes: "me", self })), mine: strict(async () => mine), left: async () => new Set(left) },
    files: { rows: async () => files, keep: async (_sp, row) => (read.push(row.id), { id: row.id, at: Date.now(), gens: 1, whole: 1, ids: ids(row.id, 26) }) },
    node: { within: p => p, HOLD: 400, holding: async (l, _w, f) => (n.holding?.(l, true), await f(l.length), n.holding?.(l, false)), hex: x => x, didBytes: x => x, glue: { CraftworksCore: { id_bytes: a => a } } },
    identity: { build, keepOnNode: async (name, l) => n.keep(name, l), contractsOf: async () => [], contractsPut: () => [] },
    index: { inboxId: async () => "inbox", spaceBags: async () => [], pointersId: async r => r, bag: {} },
    bags: { found: () => false, wrote: () => [] },
    conversation: { members: strict(async () => []) },
    yours: { open: async () => [] },
    lifecycle: { job: (_n, o) => (run = o.run) },
    fault: await startFault({ log: () => {}, require: async () => ({}), background: () => {}, optional: async (_w, p, d) => Promise.resolve(p).catch(d) }),
    auth: { check: async () => ({ member: "aa" }) },
  };
  const failed = [];
  const K = await start({
    every: (_el, ms, f) => { const t = setInterval(f, ms); return () => clearInterval(t); },
    require: async m => mods[m] ?? assert.fail(`asked for ${m}`),
    optional: (_w, p, d) => p.catch(d), background: (_w, p) => p, total: (_n, _d, f) => f, cache: (m, k, f) => m.get(k) ?? m.set(k, f()).get(k),
    failed: (_w, e, m) => failed.push(m ?? e.message), log: () => {}, sitePieces: async () => ids("app", 1700),
  });
  return { keep, read, failed, now: K.now, goOn: K.goOn, onRun: K.onRun, ticks: async t => { for (let i = 0; i < t; i++) await run(); KEEP_JS_GIVEN || keysGone || assert.deepEqual(failed, []); } };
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

// EVERY TABLE (12-29): what other apps wrote and no page had open was neither kept nor copied; and where not all fits, the
// largest whole tables give way and are named. NEGATIVE CONTROL: baf88157's keep.js — both fail.
const asked = [];
const doc = (name, k, count) => { const id = k.repeat(64), ids = Array.from({ length: count }, (_, i) => `${k}${i}`); return { id, app: name, rootNow: () => "r", blocksNow: () => ids, keep: async how => (asked.push([name, how.history]), { name, at: Date.now(), blocks: count, ids: [id, ...ids] }) }; };
test("a document no page has open is opened, kept and copied: by the button, and once a week with no one asking", async () => {
  const more = [doc("doc-1", "1", 3)];
  const n = Object.assign(node(), { lists: new Map(), look: () => ({ known: 7, copies: 7, bytes: 1 }) });
  const p = await page(n, { more, listed: { mine: [{ name: "doc-1" }, { name: "locked", closed: true }], spaces: [{ space: { name: "Ann", kind: "direct" }, tables: [], failed: true }], missing: ["lost"] } });
  const out = await p.now();
  assert.deepEqual(n.lists.get(`t/${more[0].id}`), ["10", "11", "12"]);
  assert.deepEqual(out.filter(k => k.error).map(k => k.name), ["locked", "Ann", "lost"], "what did not open, or is nowhere, is named");
  assert.deepEqual(out.copies, { known: 7, copies: 7, of: 7, room: [], not: [], pieces: [], other: 0, full: false });
  const m = Object.assign(node(), { lists: new Map() });
  const q = await page(m, { more });
  await q.ticks(2);
  assert.equal(q.keep.has("every/me"), false, "not noted as done while one is still due");
  await q.ticks(3);
  assert.deepEqual(m.lists.get(`t/${more[0].id}`), ["10", "11", "12"]);
  assert.equal(q.keep.has("every/me"), true);
});
test("not all fits: the largest tables give way whole and are named; a journal is never copied, so never named", async () => {
  const more = [doc("moves-20261229", "1", 5), doc("big", "2", 60), doc("small", "3", 10), doc("middle", "4", 20), doc("x0123456789ab-tables", "5", 9)];
  const n = Object.assign(node(), { gone: [], lists: new Map([[`t/${"2".repeat(64)}`, ["20"]]]), look: () => ({ known: 50, copies: 48, bytes: 1 }), held: id => (id[0] === "4" ? new Set(["40"]) : new Set([...Array(60).keys()].flatMap(i => [1, 3, 5].map(k => `${k}${i}`)).concat("b1", "b2"))) });
  const p = await page(n, { more, room: 50 }); // (7 heads and the like, 2 + 9 of catalogs: 32 left)
  const out = await p.now();
  assert.deepEqual(n.gone.filter(u => u[2] === "2"), [`t/${"2".repeat(64)}`], "let go of, once");
  assert.deepEqual(n.lists.get(`t/${"2".repeat(64)}`), ["20"], "never handed");
  for (const [k, count] of [["3", 10], ["4", 20], ["5", 9]]) assert.equal(n.lists.get(`t/${k.repeat(64)}`).length, count);
  assert.deepEqual(out.copies.room, ["big"]);
  assert.equal(out.copies.of, 50 + 60);
  assert.equal(n.lists.has(`t/${"1".repeat(64)}`), false, "the journal's pieces are not handed");
  assert.equal(n.lists.get("heads").includes("1".repeat(64)), false, "nor its head");
  assert.deepEqual(out.copies.not, ["middle"], "one the delegate has not whole, though it was to fit");
  assert.equal(JSON.parse(p.keep.get("2".repeat(64))).room, false);
  assert.equal(JSON.parse(p.keep.get("3".repeat(64))).room, undefined);
});

// THE JOURNALS' ROOM (12-29, one node: 50 of them took most of it): those copied before are let go of, 64 pieces a question,
// each a shorter list under the same root, before any table is handed; once; and those not copied are not asked again.
test("a journal copied before is let go of in small steps, before the tables; a page after it asks nothing", async () => {
  const id = "1".repeat(64), more = [doc("moves-20261201", "1", 200), doc("moves-20261202", "2", 200), doc("doc-1", "3", 3)];
  const n = Object.assign(node(), { gone: [], copied: [], lists: new Map([[`t/${id}`, more[0].blocksNow()]]), look: () => ({ known: 7, copies: 7, bytes: 1 }) });
  n.lacks = { includes: x => x[0] === "2" }; // (nothing of the second is copied)
  const steps = [];
  n.handed = (name, l, how) => name.startsWith(`t/${id}`) ? steps.push([l.length, how.root]) : name.startsWith(`t/${"2".repeat(64)}`) ? assert.fail("handed, though none of it is copied") : null;
  const p = await page(n, { more });
  const out = await p.now();
  assert.deepEqual(steps, [[152, "r"], [104, "r"], [56, "r"], [8, "r"]]);
  assert.deepEqual(n.gone, [`t/${id}`, `t/${"2".repeat(64)}`]);
  assert.equal(n.copied.includes(`t/${id}`), false, "how its pieces are made is not asked");
  assert.deepEqual([out.copies.room, out.copies.not], [[], []]);
  assert.equal(JSON.parse(p.keep.get(id)).tree, 0);
  n.gone.length = steps.length = 0;
  await (await page(n, { more, records: Object.fromEntries(p.keep) })).now();
  assert.deepEqual([n.gone, steps], [[], []]);
});

test("a journal none of which is copied yet, but listed and waiting for a place: let go of in steps too", async () => {
  const more = [doc("moves-20261201", "1", 200)], steps = [];
  const n = Object.assign(node(), { gone: [], look: () => ({ known: 7, copies: 7, bytes: 1 }), lacks: { includes: x => x[0] === "1" }, waits: () => 64, handed: (name, l) => name.startsWith("t/1") && steps.push(l.length) });
  await (await page(n, { more })).now();
  assert.deepEqual(steps, [152, 104, 56, 8]);
});

test("the button's run and the minute's own let go of a journal together: one pass, never two at different lengths", async () => {
  const id = "1".repeat(64), more = [doc("moves-20261201", "1", 200)], steps = [];
  const n = Object.assign(node(), { gone: [], look: () => ({ known: 7, copies: 7, bytes: 1 }), handed: (name, l) => name.startsWith("t/1") && steps.push(l.length) });
  Object.assign(n, { open: true, slow: 20 });
  const p = await page(n, { more });
  await Promise.all([p.ticks(1), p.now()]);
  assert.deepEqual(steps, [152, 104, 56, 8]);
  assert.deepEqual(n.gone.filter(u => u === `t/${id}`), [`t/${id}`]);
});

// ONE RUN A PAGE, GONE ON WITH BY THE NEXT (owner 12-29: "the status doesn't show. i'm not sure if it is still in progress").
test("a run says how far it is, is joined by whoever asks again, and one a closed page left is gone on with", async () => {
  const more = [doc("doc-1", "1", 3), doc("doc-2", "2", 3)];
  const n = Object.assign(node(), { lists: new Map(), look: () => ({ known: 7, copies: 7, bytes: 1 }) });
  const at = Date.now() - 60000;
  const p = await page(n, { more, records: { "now/me": JSON.stringify({ at }), [more[0].id]: JSON.stringify({ name: "doc-1", at: at + 5, onNode: true, by: "b1", copied: "c1" }) } });
  asked.length = 0;
  const said = [];
  p.onRun(r => said.push(r));
  p.onRun(() => { throw new Error("not drawn"); }); // (whoever looks never stops it)
  assert.equal((await p.goOn()).at, at, "gone on with, not begun anew");
  const kept = await p.now();
  assert.deepEqual(asked, [["doc-2", false]], "one kept since it began is not read again");
  assert.deepEqual(n.lists.get(`t/${more[0].id}`), ["10", "11", "12"], "its pieces are handed all the same");
  assert.equal(kept.length, 3);
  assert.ok(said.some(r => r.of === 3 && r.name === "doc-2"));
  const end = JSON.parse(p.keep.get("now/me"));
  assert.deepEqual([end.at, end.of, end.bad, end.result.copies], [at, 3, [], 7]);
  const later = await page(n, { more, records: Object.fromEntries(p.keep) });
  assert.equal((await later.goOn()).end, end.end, "the next page says what it came to, and begins nothing");
});
test("a piece the node had no answer for is asked for again; one that stays so is counted, and its table named", async () => {
  const more = [doc("doc-1", "1", 3), doc("doc-2", "2", 3)];
  const n = Object.assign(node(), { copied: [], look: () => ({ known: 7, copies: 7, bytes: 1 }) });
  // (doc-1's comes at the third time of asking; doc-2's never.)
  const times = id => n.copied.filter(x => x === `t/${id.repeat(64)}`).length;
  n.short = name => (name === `t/${"1".repeat(64)}` && times("1") < 3 ? ["10"] : name === `t/${"2".repeat(64)}` ? ["21", "22"] : []);
  const out = await (await page(n, { more })).now();
  assert.equal(times("1"), 3);
  assert.deepEqual(out.copies.not, ["doc-2"]);
  assert.deepEqual([out.copies.copies, out.copies.of], [7, 9]);
});
test("a piece the node did not hold at the delegate's look: its table is read and handed again at once", async () => {
  const more = [doc("doc-1", "1", 3)];
  const n = Object.assign(node(), { copied: [] });
  const times = () => n.copied.filter(x => x === `t/${"1".repeat(64)}`).length;
  let first;
  n.look = () => ((first ??= times()), { known: 7, copies: times() > first ? 7 : 5, missing: 2 });
  n.held = id => new Set(id[0] === "1" ? (times() > first ? ["10", "11", "12"] : ["10"]) : ["b1", "b2"]);
  const out = await (await page(n, { more })).now();
  assert.equal(times(), first + 1);
  assert.deepEqual([out.copies.copies, out.copies.of, out.copies.not], [7, 7, []]);
});
// A FULL NODE (12-30): it deletes what nobody follows as it comes, so only what is HELD while the delegate looks is copied. NEGATIVE CONTROL: daa473be.
test("a piece the node never holds long enough is held for its copy, the missing ones alone", async () => {
  const more = [doc("doc-1", "1", 3)];
  const n = Object.assign(node(), { held_: [], now: new Set() });
  const has = new Set(["10"]);
  n.holding = (l, on) => (on && n.held_.push([...l]), (n.now = new Set(on ? l : [])));
  n.look = () => (n.now.forEach(id => has.add(id)), { known: 7, copies: 4 + has.size, missing: 3 - has.size });
  n.held = id => (id[0] === "1" ? new Set(has) : new Set(["b1", "b2"]));
  const out = await (await page(n, { more })).now();
  assert.deepEqual(n.held_, [["11", "12"]]);
  assert.deepEqual([out.copies.copies, out.copies.not], [7, []]);
});
test("the run's records go in one write, not one a table", async () => {
  const more = ["1", "2", "3", "4"].map(k => doc(`doc-${k}`, k, 3));
  const n = Object.assign(node(), { lists: new Map(), look: () => ({ known: 7, copies: 7, bytes: 1 }), writes: [] });
  const p = await page(n, { more });
  await p.now();
  assert.deepEqual(n.writes, [5], "the account's channel and the four");
  for (const t of more) assert.equal(JSON.parse(p.keep.get(t.id)).tree, 3);
});
test("pressed again within the day: the current pieces alone are asked for, and the daily keeping stays due", async () => {
  const more = [doc("doc-1", "1", 3)];
  const n = Object.assign(node(), { lists: new Map(), look: () => ({ known: 7, copies: 7, bytes: 1 }) });
  const full = Date.now() - 3600e3;
  const p = await page(n, { more, records: { [more[0].id]: JSON.stringify({ name: "doc-1", at: full, onNode: true, by: "b1", copied: "c1" }) } });
  asked.length = 0;
  await p.now();
  assert.deepEqual(asked, [["doc-1", false]]);
  const rec = JSON.parse(p.keep.get(more[0].id));
  assert.deepEqual([rec.full, rec.onNode, rec.ids], [full, true, undefined]);
});

test("a table that could not be asked whole is copied all the same, and named", async () => {
  const slow = { ...doc("doc-long", "1", 3), keep: async () => { throw new Error("not kept in 2 min"); } };
  const n = Object.assign(node(), { lists: new Map(), look: () => ({ known: 7, copies: 7, bytes: 1 }) });
  const p = await page(n, { more: [slow] });
  const out = await p.now();
  assert.deepEqual(n.lists.get(`t/${slow.id}`), ["10", "11", "12"]);
  assert.deepEqual(out.filter(k => k.error).map(k => k.name), ["doc-long"]);
});

test("a table that failed is tried again at the end; the button asks current trees alone, and the history stays due", async () => {
  const hows = [];
  const d = doc("doc-1", "1", 3);
  const once = { ...d, keep: async how => (hows.push(how.history), hows.length < 2 ? Promise.reject(new Error("no answer from the node in 60 s")) : d.keep(how)) };
  const n = Object.assign(node(), { lists: new Map(), look: () => ({ known: 7, copies: 7, bytes: 1 }) });
  const p = await page(n, { more: [once] });
  const said = [];
  p.onRun(r => said.push(r));
  const out = await p.now();
  assert.deepEqual(hows, [false, false]);
  assert.deepEqual(out.filter(k => k.error), []);
  assert.equal(out.length, 2, "each table counted once");
  assert.ok(said.some(r => r.again && r.name === "doc-1"));
  assert.equal(JSON.parse(p.keep.get(d.id)).full, 0);
});
test("a piece with no copy that is of no table open here is named; one of nothing here is not counted as missing", async () => {
  const n = Object.assign(node(), { lists: new Map(), lacks: ["inbox"], held: () => new Set(["b1", "b2"]), look: () => ({ known: 7, copies: 5, bytes: 1 }) });
  const { copies } = await (await page(n, {})).now();
  assert.deepEqual([copies.not, copies.pieces, copies.other, copies.of], [[], ["what your account is found by"], 0, 6]);
});
test("a head whose copy names an earlier tree is held here till its copy moves, all its pieces copied or not", async () => {
  let root = "0ld";
  const held = [];
  const d = doc("doc-1", "1", 3);
  const has = () => Object.assign(new Set([d.id, "10", "11", "12", "b1", "b2"]), { head: `aa${root}bb` });
  const n = Object.assign(node(), { lists: new Map(), held: id => (id === d.id ? has() : new Set(["b1", "b2"])), look: () => ({ known: 9, copies: root === "0ld" ? 7 : 9, bytes: 1 }), holding: (ids, on) => on && (held.push(...ids), (root = "r")) });
  const { copies } = await (await page(n, { more: [d] })).now();
  assert.deepEqual([held, copies.not, copies.of], [[d.id], [], 9]);
});
test("a table whose tree could not be read is named as not copied whole, never as an earlier version's pieces", async () => {
  const lost = { ...doc("doc-lost", "1", 3), blocksNow: () => null, keep: async () => { throw new Error("its tree did not finish loading"); } };
  const n = Object.assign(node(), { lists: new Map(), held: () => new Set(["b1", "b2"]), look: () => ({ known: 7, copies: 5, bytes: 1 }) });
  const { copies } = await (await page(n, { more: [lost] })).now();
  assert.deepEqual([copies.not, copies.pieces, copies.other], [["doc-lost"], [], 0]);
});

// SEALED WITH A KEY NOT HELD HERE (1-02, live: such a table of a space ended the whole round, every minute for days): not tried
// again, no failure said each minute, the others kept and copied; named by its own words; kept at once when the key comes.
test("a table whose key is not here stops no other, is tried once, and is kept as soon as its key comes", async () => {
  let key = false, tries = 0;
  const why = "its tree is sealed with the key of epoch 5: not held here, or held from another branch";
  const d = doc("doc-sealed", "1", 3), other = doc("doc-2", "2", 3), old = { ...doc("phone", "4", 2), blocksNow: () => null, lockedNow: () => why };
  const sealed = { ...d, lockedNow: () => (key ? null : tries ? why : null), blocksNow: () => (key ? d.blocksNow() : null), keep: how => (tries++, key ? d.keep(how) : Promise.reject(new Error(why))) };
  const n = Object.assign(node(), { lists: new Map(), look: () => ({ known: 9, copies: 7, bytes: 1 }), held: id => new Set(["b1", "b2", "20", "21", "22"]) });
  n.open = true;
  const p = await page(n, { more: [sealed, other], siblings: [old] });
  await p.ticks(6); // (fails where anything is said as failed)
  assert.equal(tries, 1);
  assert.deepEqual(n.lists.get(`t/${other.id}`), ["20", "21", "22"]);
  const out = await p.now();
  assert.deepEqual(out.filter(k => k.error).map(k => [k.name, k.locked]), [["doc-sealed", true]]);
  const noted = JSON.parse(p.keep.get("now/me"));
  assert.deepEqual([noted.bad, noted.locked, out.copies.not], [[], ["doc-sealed"], []]);
  key = true;
  await p.ticks(3);
  assert.deepEqual(n.lists.get(`t/${d.id}`), ["10", "11", "12"]);
  assert.equal(JSON.parse(p.keep.get(d.id)).locked, undefined);
});
