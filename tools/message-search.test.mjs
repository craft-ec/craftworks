// SEARCH IN CHAT (packages/message-search.js, and `back()` of packages/content.js): what is found, how far back it was looked, and
// what is never found. Nothing here has a node: a search that asked for anything but a place's next page would fail.
//   node --test tools/message-search.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { start } from "../packages/message-search.js";
import { start as content } from "../packages/content.js";
import * as M from "../packages/media-catalog.js";

globalThis.addEventListener ??= () => {};
const DAY = 86400000, T0 = Date.UTC(2026, 11, 1);
const idAt = (at, n = 0) => `t${at.toString(36).padStart(9, "0")}${String(n).padStart(8, "0")}`;
const wait = ms => new Promise(r => setTimeout(r, ms));

// A channel's room as `content` makes it, over `rows` read by pages; `world` changes it under the search.
async function room(rows, { hidden = new Set(), removed = [], tail = [], late = () => false, of = null } = {}) {
  const fns = [], asks = [];
  const table = {
    rows: () => tail, removed: () => removed, settled: Promise.resolve(), onChange: f => fns.push(f), admit() {},
    get state() { return { s: of?.known === false ? "unknown" : "present" }; }, get info() { return { feeds: of?.feeds ?? 1 }; }, decided: async () => of?.decide?.(),
    page: async o => {
      asks.push(o);
      if (late()) return { rows: [], next: null, gone: [], late: true };
      const of = rows.filter(x => x.key >= (o.lo ?? "") && (!o.hi || x.key < o.hi) && (!o.before || x.key < o.before)).sort((a, b) => (a.key < b.key ? 1 : -1));
      return { rows: of.slice(0, o.limit), next: of.length > o.limit ? of[o.limit - 1].key : null, gone: [], late: false };
    },
  };
  const r = { author: x => x.by, onChange() {}, allows: () => true, can: () => true };
  const parts = {
    storage: { table: async () => table, isPublicTable: () => false }, node: { newHex: () => "00" }, space: { me: { strict: async () => "did:a" } },
    moderation: { lists: async () => ({ flagged: () => false, onChange() {} }), of: async () => ({ hidden: () => hidden }) },
    roles: { of: async () => r, mayWrite: () => true, onChecked() {} },
    kinds: { all: () => [], attaching: () => [], action: () => null, of: () => false, collaborative: () => false }, signals: { byMark: () => null },
  };
  const ctx = { require: async n => parts[n], optional: (_, p, d) => Promise.resolve(p).catch(d), background: (_, p) => p };
  const c = await (await content(ctx)).in({ kind: "channel", id: "s/chat/1", messages: "m", scope: { kind: "server", id: "s" } }, { paged: true });
  await c.settled;
  return { c, asks, change: () => fns.forEach(f => f()) };
}
const row = (at, body, by = "did:b", more = {}) => ({ key: idAt(at), by, value: JSON.stringify({ kind: "message", body, at, by, ...more }) });
const place = (id, room_, more = {}) => ({ id, name: id, where: `#${id} · S`, with: null, space: "s", spaceName: "S", river: false, route: `#/s/s/chat/${id}`, room: room_, settled: true, open: async () => null, ...more });
async function searcher(places) {
  const fns = [];
  const parts = {
    activity: { talks: () => places, ready: () => true, onChange: f => fns.push(f) },
    markdown: { plain: b => String(b ?? "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1") }, "media-catalog": M,
  };
  const ctx = { require: async n => parts[n], optional: (_, p, d) => Promise.resolve(p).catch(d), background: (_, p) => p };
  return { m: await start(ctx), fire: () => fns.forEach(f => f()) };
}
const until = async f => { for (let i = 0; i < 200; i++) { if (f()) return; await wait(5); } throw new Error("not in time"); };

test("every word, whatever its case or accent, a mention by its name, a file by its name", async () => {
  const r = await room([row(T0, "The Café opens at NINE"), row(T0 + 1, "hello [@Sam](person:did:x)"), row(T0 + 2, "", "did:b", { files: [{ name: "Budget 2027.xlsx" }] }), row(T0 + 3, "nine lives")]);
  const { m } = await searcher([place("1", r.c)]);
  const ids = q => m.held(q).map(x => x.at - T0);
  assert.deepEqual(ids("cafe nine"), [0]);
  assert.deepEqual(ids("nine"), [3, 0]);
  assert.deepEqual(ids("sam"), [1]);
  assert.deepEqual(ids("person:did"), []); // (what is not shown is not found)
  assert.deepEqual(ids("budget"), [2]);
  assert.deepEqual(ids("  "), []);
});

test("goes back through everything in every place, and says how far; the room itself holds no more than before", async () => {
  const many = Array.from({ length: 1000 }, (_, i) => row(T0 + i * 60000, i === 3 ? "the red boat" : `line ${i}`));
  const a = await room(many), b = await room([row(T0 - DAY, "a red boat, earlier")]);
  const { m } = await searcher([place("1", a.c), place("2", b.c)]);
  assert.equal(m.held("red boat").length, 1); // (what is held: the newest page)
  const before = a.c.list().length;
  const s = m.search();
  s.set({ q: "red boat" });
  await until(() => !s.now().reading && s.now().back === 0);
  const now = s.now();
  assert.deepEqual(now.results.map(x => x.place.id), ["1", "2"]);
  assert.equal(now.looked, 1001);
  assert.equal(now.places, 2);
  assert.equal(a.c.list().length, before);
  // Only a place's next page was ever asked for: no word of the search.
  assert.ok(!/red|boat/.test(JSON.stringify([...a.asks, ...b.asks])));
  // Again, with other words: nothing is read twice.
  const asked = a.asks.length;
  s.set({ q: "line 7" });
  await until(() => !s.now().reading);
  assert.equal(a.asks.length, asked);
  s.close();
});

test("stops by itself once enough is found, and goes on when asked", async () => {
  const r = await room(Array.from({ length: 900 }, (_, i) => row(T0 + i * 1000, "boat")));
  const { m } = await searcher([place("1", r.c)]);
  const s = m.search();
  s.set({ q: "boat" });
  await until(() => !s.now().reading && s.now().full);
  assert.equal(s.now().results.length, 50);
  assert.ok(s.now().back > T0);
  s.further();
  await until(() => !s.now().reading);
  assert.equal(s.now().results.length, 100);
  s.close();
});

test("one taken out, hidden or changed since is found as it is now", async () => {
  const rows = Array.from({ length: 300 }, (_, i) => row(T0 + i * 1000, i >= 10 && i < 14 ? `boat ${i}` : "x"));
  const removed = [], tail = [], hidden = new Set();
  const r = await room(rows, { removed, tail, hidden });
  const { m } = await searcher([place("1", r.c)]);
  const s = m.search();
  s.set({ q: "boat" });
  await until(() => !s.now().reading);
  const has = at => s.now().results.some(x => x.at === T0 + at * 1000);
  assert.ok(has(10) && has(11) && has(12));
  removed.push({ key: rows[10].key });
  hidden.add(rows[11].key);
  tail.push(row(T0 + 12000, "ship now"));
  r.change();
  await wait(10);
  assert.deepEqual([10, 11, 12, 13].filter(has), [13]);
  s.close();
});

test("a writer who does not answer is said, and asked again when one goes on", async () => {
  let late = false;
  const r = await room(Array.from({ length: 300 }, (_, i) => row(T0 + i * 1000, i ? "x" : "boat")), { late: () => late });
  const { m } = await searcher([place("1", r.c)]);
  late = true;
  const s = m.search();
  s.set({ q: "boat" });
  await until(() => !s.now().reading && s.now().late.length);
  assert.equal(s.now().results.length, 0);
  assert.ok(s.now().back > 0); // (never "all there are")
  late = false;
  s.further();
  await until(() => !s.now().reading);
  assert.equal(s.now().results.length, 1);
  assert.equal(s.now().back, 0);
  s.close();
});

test("where: one place, a space, one's conversations, River rooms (which hold their own)", async () => {
  const at = async (id, more) => place(id, (await room([row(T0, "boat")])).c, more);
  const river = place("r", { list: () => [{ id: "9", at: T0, kind: "message", name: "Ann", body: "a boat" }], hasMore: () => false }, { space: null, river: true, route: "#/chat/river/r" });
  const { m } = await searcher([await at("1"), await at("2", { space: "z", spaceName: "Z", route: "#/s/z/chat/2" }), await at("d", { space: null, with: "did:c", route: "#/chat/d" }), river]);
  const of = where => m.held("boat", { where }).map(x => x.place.id).sort().join();
  assert.equal(of(""), "1,2,d,r");
  assert.equal(of("space:z"), "2");
  assert.equal(of("direct"), "d");
  assert.equal(of("river"), "r");
  assert.equal(of("#/s/s/chat/1"), "1");
  assert.deepEqual(m.scopes("#/chat/d").map(x => x.label), ["This conversation", "Everywhere", "Your conversations", "S", "Z", "River rooms"]);
});

test("the words found are marked in the text as it was written", async () => {
  const { m } = await searcher([]);
  const hits = (t, q) => m.parts(t, q).filter(p => p.hit).map(p => p.text);
  assert.deepEqual(hits("The Café, a CAFE", "cafe"), ["Café", "CAFE"]);
  assert.deepEqual(hits("Straße 😀 naïve", "strasse naive"), ["Straße", "naïve"]);
  assert.equal(m.parts("The Café 😀 x", "cafe").map(p => p.text).join(""), "The Café 😀 x");
});

// A page just opened: its writers are not read yet, and the newest page is empty (k205, 2027-01-02: "all there are" after 50 of 421).
test("nothing is called whole before its writers were read, nor after another one is found", async () => {
  const rows = [], of = { known: false, feeds: 1, decide: null };
  const r = await room(rows, { of });
  const { m, fire } = await searcher([place("1", r.c)]);
  let know;
  of.decide = () => new Promise(f => (know = f));
  const s = m.search();
  s.set({ q: "boat" });
  await until(() => know);
  assert.ok(s.now().back > 0 && s.now().reading);
  rows.push(...Array.from({ length: 421 }, (_, i) => row(T0 + i * 1000, i ? `line ${i}` : "the boat")));
  of.known = true;
  know();
  await until(() => !s.now().reading && s.now().back === 0);
  assert.equal(s.now().looked, 421);
  assert.equal(s.now().found, 1);
  // ANOTHER WRITER, of long ago, found later.
  rows.push(row(T0 - DAY, "a boat before", "did:c"));
  of.feeds = 2;
  assert.ok(s.now().back > 0);
  r.change();
  fire();
  await until(() => !s.now().reading && s.now().back === 0);
  assert.equal(s.now().found, 2);
  s.close();
});
