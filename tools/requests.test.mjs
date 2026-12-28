// REQUESTS (`packages/requests.js`, `media-catalog` `askOf`/`wants`/`answers`): the same thing asked for by several is one
// line, counted by accounts whose request is there; an upload that is it answers it, unless who asked says it is not.
// Run with no node and no page:   node --test tools/requests.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
const pkg = n => import(new URL(`../packages/${n}.js`, import.meta.url).href);
const [kindsMod, mediaMod, requestsMod] = await Promise.all(["kinds", "media-catalog", "requests"].map(pkg));
const kinds = await kindsMod.start({});
const M = mediaMod.make(kinds);

let clock = 1000;
const DID = n => `did:craftec:${n}`;
const item = (by, kind, title, meta = {}, more = {}) => ({ ref: `${DID(by)}/${++clock}`, by: DID(by), at: clock, kind, title, body: "", files: [], meta, ...more });
const wish = (by, of, title, meta = {}, more = {}) => item(by, "request", title, { of, ...meta }, more);
const claim = it => ({ ref: it.ref, kind: it.kind, at: it.at, q: M.askOf(it) });
const wants = its => M.wants(its.map(claim)).map(g => g.asks.length).sort((a, b) => b - a);
const answered = (w, up) => M.answers(M.wants([claim(w)])[0], M.askOf(up));

test("the same film, as each writes it, is one; a remake is another; one that says no maker joins where only one can be meant", () => {
  const tide = { director: "Mara Voss", year: "1998" };
  assert.deepEqual(wants([wish("a", "movie", "The Long Tide", tide), wish("b", "movie", "the long tide (1998)", { director: "MARA VOSS" }), wish("c", "movie", "The Long Tide")]), [3]);
  assert.deepEqual(wants([wish("a", "movie", "The Long Tide", tide), wish("b", "movie", "The Long Tide", { director: "Ola Brand", year: "2021" }), wish("c", "movie", "The Long Tide")]), [1, 1, 1]);
  assert.deepEqual(wants([wish("a", "movie", "Salt"), wish("b", "video", "Salt")]), [1, 1]);
});
test("an album whole, a song of it, a show's season and its episode are each their own", () => {
  const whole = wish("a", "music", "Harbour Lights", { whole: true, artist: "Nell Arden", album: "Harbour Lights" });
  const song = wish("a", "music", "Harbour Lights", { artist: "Nell Arden", album: "Harbour Lights" });
  assert.deepEqual(wants([whole, song]), [1, 1]);
  const ep = (e, t = "x") => wish("a", "episode", t, { show: "The Pier", season: "1", episode: e });
  assert.deepEqual(wants([ep("3", "Low Tide"), ep("3", "low tide"), ep("4")]), [2, 1]);
  assert.equal(answered(whole, item("b", "music", "First Light", { artist: "Nell Arden", album: "harbour lights" })), true);
  assert.equal(answered(song, item("b", "music", "First Light", { artist: "Nell Arden", album: "Harbour Lights" })), false);
  assert.equal(answered(ep("3", "Low Tide"), item("b", "episode", "Whatever", { show: "The Pier", season: "1", episode: "3" })), true);
  assert.equal(answered(ep("3", "Low Tide"), item("b", "episode", "Low Tide", { show: "The Pier", season: "2", episode: "3" })), false);
  assert.equal(answered(wish("a", "episode", "", { whole: true, show: "The Pier", season: "2" }), item("b", "episode", "x", { show: "The Pier", season: "1", episode: "1" })), false);
  assert.equal(M.wantName(M.wants([claim(whole)])[0]), "Harbour Lights (the whole album)");
});
test("a book by its writer, a comic by its issue; another writer's of that name is not it", () => {
  assert.equal(answered(wish("a", "book", "Salt", { author: "Iris Lowe" }), item("b", "book", "SALT", { author: "Iris Lowe; Bo" })), true);
  assert.equal(answered(wish("a", "book", "Salt", { author: "Iris Lowe" }), item("b", "book", "Salt", { author: "Other" })), false);
  assert.equal(answered(wish("a", "comic", "Saga", { issue: "#2" }), item("b", "comic", "Saga", { issue: "2" })), true);
  assert.equal(answered(wish("a", "comic", "Saga", { issue: "2" }), item("b", "comic", "Saga", { issue: "3" })), false);
});
test("what a list says that is no request is passed over", () => {
  for (const q of [null, {}, { of: "movie" }, { of: "nothing", t: "x", f: {} }, { of: "movie", t: "", f: {} }, { of: "movie", t: 7, f: { director: {} } }]) assert.deepEqual(M.wants([{ ref: "x", at: 1, q }]), []);
});

// ---- THE SERVICE, over items and a public list
async function world(me, its, { listed = its, forged = [], known = [] } = {}) {
  const all = new Map(its.map(it => [it.ref, it]));
  const rows = new Map();
  let bell = () => [];
  let job;
  const services = {
    kinds, "media-catalog": M,
    catalog: { known: async () => known, wanted: { strict: async k => ({ claims: [...listed.map(claim), ...forged].filter(x => x.q.of === k), more: false }) }, read: async () => ({ items: [...all.values()].filter(x => x.kind !== "request") }) },
    space: { me: async () => me && DID(me), account: async () => me },
    storage: { table: async () => ({ settled: Promise.resolve(), rows: () => [...rows].map(([key, value]) => ({ key, value })), putRows: async xs => xs.forEach(([k, v]) => rows.set(k, v)) }) },
    items: {
      inPlaces: async ({ people }) => [...all.values()].filter(it => it.kind === "request" && people.includes(it.by)),
      feed: { strict: async ({ refs }) => refs.map(r => all.get(r)).filter(Boolean) },
      submit: async o => { const it = item(me, o.kind, o.title, o.meta, { body: o.body }); all.set(it.ref, it); return it.ref; },
      editItem: async (ref, body, { meta }) => void all.set(ref, { ...all.get(ref), body, meta }),
      remove: async ref => void all.delete(ref),
    },
    lifecycle: { job: (_n, o) => (job = o) },
    activity: { also: f => ((bell = f), () => {}) },
  };
  globalThis.addEventListener ??= () => {};
  const later = [];
  const r = await requestsMod.start({ require: async n => services[n], stated: (x, state) => Object.assign(x, { state }), background: (_w, p) => later.push(p), total: (_n, _d, f) => Object.assign((...a) => f(...a), { strict: f }) });
  return { r, all, look: async () => (await job.run(), bell()), done: () => Promise.all(later) };
}
const FILM = { director: "Mara Voss" };
test("the most wanted first, counted once for each account; a claim with nothing behind it counts for nothing", async () => {
  const its = [wish("a", "movie", "Tide", FILM), wish("b", "movie", "Tide", FILM), wish("b", "movie", "tide", FILM), wish("c", "movie", "Salt")];
  const forged = Array.from({ length: 9 }, (_, i) => ({ ref: `${DID(`f${i}`)}/1`, kind: "request", at: 1, q: { of: "movie", t: "Nonsense", f: {} } }));
  const { r } = await world(null, its, { forged });
  const { groups, next } = await r.list({ kinds: ["movie"], show: "most" });
  assert.deepEqual(groups.map(g => [g.name, g.n, g.wanting]), [["Tide", 2, 2], ["Salt", 1, 1]]);
  assert.equal(next, null);
});
test("a list full of made-up entries never hides what whom you know asks for", async () => {
  const forged = Array.from({ length: 2000 }, (_, i) => ({ ref: `${DID(`f${i}`)}/1`, kind: "request", at: 1, q: { of: "movie", t: `Nonsense ${i % 400}`, f: {} } }));
  const { r } = await world(null, [wish("friend", "movie", "Tide", FILM)], { forged, known: [DID("friend")] });
  assert.deepEqual((await r.list({ kinds: ["movie"], show: "most" })).groups.map(g => g.name), ["Tide"]);
});
test("many who ask are reckoned from some of them", async () => {
  const { r } = await world(null, Array.from({ length: 200 }, (_, i) => wish(`p${i}`, "movie", "Tide", FILM)));
  const [g] = (await r.list({ kinds: ["movie"], show: "most" })).groups;
  assert.deepEqual([g.n, g.about], [200, true]);
});
test("asked once by one person; an upload answers it; not this one: wanted again; taken back: gone", async () => {
  const up = item("b", "movie", "Tide", FILM);
  const { r, all, look, done } = await world("a", [wish("c", "movie", "Tide", FILM), up]);
  const same = await r.same({ of: "movie", title: "tide", meta: FILM });
  assert.deepEqual([same.group.n, same.here.map(x => x.ref)], [1, [up.ref]]);
  const ref = await r.ask({ of: "movie", title: "Tide", meta: FILM });
  assert.equal(await r.ask({ of: "movie", title: " TIDE ", meta: FILM }), ref);
  const show = async s => (await r.list({ kinds: ["movie"], show: s })).groups.map(g => [g.n, g.wanting, g.answers.length, g.mine]);
  assert.deepEqual(await show("most"), []);
  assert.deepEqual(await show("here"), [[2, 0, 1, ref]]);
  assert.equal((await look()).length, 1);
  await show("mine");
  await done();
  assert.equal((await look()).length, 0);
  await r.notThis(ref, [up.ref]);
  assert.deepEqual(await show("most"), [[2, 1, 1, ref]]);
  await r.withdraw(ref);
  assert.equal(all.has(ref), false);
  assert.deepEqual(await show("mine"), []);
});
test("an album with no title is asked for by the album's name; with no name at all, refused", async () => {
  const { r, all } = await world("a", []);
  const ref = await r.ask({ of: "music", whole: true, meta: { artist: "Nell Arden", album: "Harbour Lights", rubbish: "x" } });
  assert.equal(all.get(ref).title, "Harbour Lights (the whole album)");
  assert.equal(all.get(ref).meta.rubbish, undefined);
  await assert.rejects(r.ask({ of: "movie", title: " ", meta: {} }), /called/);
  await assert.rejects(r.ask({ of: "photo", title: "x" }), /not something/);
});
test("who of those one follows asks is told: not oneself, nor a stranger", async () => {
  const its = [wish("me", "movie", "Salt", FILM), wish("ann", "movie", "Salt", FILM), wish("x", "movie", "Salt", FILM), wish("y", "movie", "Tide", FILM)];
  const { r } = await world("me", its, { known: [DID("me"), DID("ann"), "space:s"] });
  const { groups } = await r.list({ kinds: ["movie"] });
  assert.deepEqual(groups.map(g => [g.title, g.n, g.near]), [["Salt", 3, [DID("ann")]], ["Tide", 1, []]]);
});
