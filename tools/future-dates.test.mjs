// AN ITEM'S DATE IS ITS WRITER'S WORD (`kinds.dated`): one of a day to come is not the newest. It is listed last until that
// day, takes no newer one's place, and is in no period's Hot or Top; a clock a few minutes ahead changes nothing.
// The page's real `items` over a model of a person's posts, read a page at a time.
// Run with no node and no page:   node --test tools/future-dates.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { part } from "./parts.mjs";
globalThis.addEventListener ??= () => {};
globalThis.document ??= { createElement: () => ({ append() {} }), head: { append() {} } };
const pkg = n => import(new URL(`../packages/${n}.js`, import.meta.url).href);
const [runtime, kindsMod, signalsMod, faultMod, itemsMod, yoursMod] = await Promise.all(["runtime", "kinds", "signals", "fault", "items", "yours"].map(pkg));
const [MIN, DAY] = [60e3, 86400e3];
const WHO = "did:craftec:writer";
const idAt = (at, n) => `t${Math.round(at).toString(36).padStart(9, "0")}${n}`;

// ONE PERSON's posts: `[title, at, id's time]`, the newest page first (`floor`: down to when all of them are read).
function room(posts, page) {
  const all = posts.map(([title, at, made = at], n) => ({ id: idAt(made, n), made, kind: "post", by: WHO, title, body: title, at, files: [], meta: {} })).sort((a, b) => a.made - b.made);
  let from = Math.max(0, all.length - page);
  const r = {
    reads: 0,
    list: () => all.slice(from),
    reactions: () => [],
    floor: () => (from ? all[from].made : 0),
    older: async () => void ((r.reads += 1), (from = Math.max(0, from - page))),
    since: async ms => { while (r.floor() > ms) await r.older(); },
    loadAll: async () => void (from = 0),
    settled: Promise.resolve(),
    onChange: () => {},
    state: { s: "present" },
    removedBy: () => null,
  };
  return r;
}
async function page(posts, { size = 50 } = {}) {
  const ctx = { route: "", site: "" };
  runtime.install(ctx, { handled: () => "bug", stateOf: () => "failed", theme: async () => ({}) });
  const none = { s: "absent" };
  const r = room(posts, size);
  const modules = {
    kinds: await kindsMod.start({}),
    signals: await signalsMod.start({}),
    content: { in: async () => r },
    index: { about: async () => ({ from: [], tally: [] }), spaces: async () => ctx.stated([], none), monthOf: () => "2026-12" },
    space: { me: { strict: async () => null }, account: { strict: async () => null }, mine: { strict: async () => [] }, onChange: () => {} },
    edge: { prefs: async () => new Map(), people: async () => ({ list: () => [], onChange: () => {} }) },
    roles: { mayWrite: () => true },
    node: { WAIT: { hint: 1000 }, within: p => p, dataChanged: () => {} },
    moderation: { lists: async () => ({ flagged: () => false }) },
  };
  ctx.log = ctx.failed = () => {};
  ctx.require = async n => modules[n] ?? (await part(n, ctx)) ?? {};
  modules.fault = await faultMod.start(ctx);
  const items = await itemsMod.start(ctx);
  const titles = async o => (await items.feed.strict({ person: WHO }, { kinds: "post", ...o })).map(p => p.title);
  return { titles, items, r };
}
const now = Date.now();
const some = [["old", now - 3 * DAY], ["yesterday", now - DAY], ["today", now - MIN]];

test("a post dated next year is not first in New: last, until its day", async () => {
  const { titles } = await page([...some, ["next year", now + 365 * DAY, now - 2 * MIN]]);
  assert.deepEqual(await titles({ sort: "new", count: 10 }), ["today", "yesterday", "old", "next year"]);
});
test("nor one whose reference says that day too", async () => {
  const { titles } = await page([...some, ["next year", now + 365 * DAY]]);
  assert.deepEqual(await titles({ sort: "new", count: 10 }), ["today", "yesterday", "old", "next year"]);
});
test("many of them take nobody's place on the first page, and are not read past", async () => {
  const many = Array.from({ length: 30 }, (_, i) => [`later ${i}`, now + (i + 2) * DAY, now - 2 * MIN]);
  const lots = Array.from({ length: 200 }, (_, i) => [`post ${i}`, now - (i + 1) * 3600e3]);
  const { titles, r } = await page([...lots, ...many], { size: 50 });
  assert.deepEqual(await titles({ sort: "new", count: 20 }), lots.slice(0, 20).map(x => x[0]));
  assert.equal(r.reads, 0, "one page of them holds the first twenty: no older one is asked for");
});
test("a clock a few minutes ahead: in its place, as any", async () => {
  const { titles } = await page([...some, ["a fast clock", now + 4 * MIN]]);
  assert.deepEqual(await titles({ sort: "new", count: 10 }), ["a fast clock", "today", "yesterday", "old"]);
});
test("Hot and Top of a period hold only what was made in it; all of them, everything", async () => {
  const { titles } = await page([...some, ["next year", now + 365 * DAY, now - 2 * MIN]]);
  assert.deepEqual(await titles({ sort: "hot", window: "week" }), ["today", "yesterday", "old"]);
  assert.deepEqual(await titles({ sort: "top", window: "all" }), ["today", "yesterday", "old", "next year"]);
});
test("a list ranked by the page itself (`items.rank`)", async () => {
  const { items } = await page(some);
  assert.deepEqual(items.rank([{ at: now + DAY }, { at: now - DAY }, { at: now }]).map(x => x.at), [now, now - DAY, now + DAY]);
});
test("the Home kept for next time keeps the newest, not those of a day to come", async () => {
  const rows = new Map();
  const t = { rows: () => [...rows].map(([key, value]) => ({ key, value })), decided: async () => ({ s: "present" }), putRows: async l => l.forEach(([k, v]) => (v === null ? rows.delete(k) : rows.set(k, v))) };
  const kinds = await kindsMod.start({});
  const mods = { kinds, space: { account: async () => ({}) }, storage: { table: async () => t } };
  const yours = await yoursMod.start({ require: async n => mods[n], optional: (_w, p, fb) => p.catch(fb) });
  const post = (n, at) => ({ ref: `${WHO}/${n}`, by: WHO, kind: "post", title: n, body: "", at, files: [], meta: {} });
  await yours.home.saw([post("later", now + DAY), post("today", now)], { kinds: ["post"] });
  assert.deepEqual((await yours.home.last(["post"])).map(x => x.title), ["today", "later"]);
});
