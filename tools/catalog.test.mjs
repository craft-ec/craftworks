// THE PUBLIC CATALOGS (`packages/catalog.js`) over a model of `index`'s long lists: an item is in every list its schema names,
// and stays findable — a bag the nodes let go is written again, one whose author never came back is listed by somebody else.
// Run with no node and no page:   node --test tools/catalog.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
const pkg = n => import(new URL(`../packages/${n}.js`, import.meta.url).href);
const [kindsMod, mediaMod, catalogMod] = await Promise.all(["kinds", "media-catalog", "catalog"].map(pkg));
const kinds = await kindsMod.start({});
const SIZE = 4; // a bag's items, here
const DAY = 86400000;

// THE NETWORK: every list's bags, and every public item, seen by all.
function network() {
  const lists = new Map(); // name → [bag, …]
  const items = new Map(); // ref → item
  const log = [];
  const of = name => lists.get(name) ?? lists.set(name, [[]]).get(name);
  const long = {
    add: async (name, xs) =>
      xs.map(x => {
        const bags = of(name);
        if (bags.at(-1).length >= SIZE) bags.push([]);
        const same = bags.at(-1).some(y => JSON.stringify(y) === JSON.stringify(x));
        if (!same) bags.at(-1).push(x), log.push(name);
        return bags.length - 1;
      }),
    read: async (name, k) => ((k ??= of(name).length - 1), { items: of(name)[k] ?? [], k, before: k ? k - 1 : null }),
    bag: async (name, k) => of(name)[k] ?? [],
    ids: async (name, k) => [`${name}/${k}`],
  };
  return { lists, items, log, long, all: name => of(name).flat() };
}
async function person(net, did, { follows = [], fault = false, gone = false } = {}) {
  const rows = new Map();
  const keeps = [];
  let job = null;
  const M = mediaMod.make ? mediaMod.make(kinds) : await mediaMod.start({ require: async () => kinds });
  const pub = it => !it.private && !it.meta?.unlisted;
  let followed = null;
  const services = {
    kinds,
    "media-catalog": M,
    bags: { begun: async () => "begun", mark: async () => {}, settle: async () => {} },
    index: { bag: { long: net.long }, monthOf: () => "2026-12", monthBefore: () => "2026-12", monthsKept: () => 4, discoverPointers: async d => [...net.items.values()].filter(it => pub(it) && kinds.policyDomain(it.kind) === d).map(({ ref, kind, at }) => ({ ref, kind, at })) },
    space: { me: async () => did, account: async () => ({}), mine: async () => [] },
    storage: { table: async () => gone ? Promise.reject(new Error("reading catalogued's tree: block x is not on the network, and too little of its group is to rebuild it")) : ({ decided: async () => ({ s: "present" }), rows: () => [...rows].map(([key, value]) => ({ key, value })), putRows: async xs => xs.forEach(([k, v]) => rows.set(k, v)) }) },
    items: { following: async () => follows, yoursWhole: async () => [...net.items.values()].filter(it => it.by === did).map(({ by, ...it }) => it), feed: { strict: async ({ refs }) => fault ? Promise.reject(Object.assign(new Error("still arriving"), { kind: "not-yet" })) : refs.map(r => net.items.get(r)).filter(it => it && pub(it)) } },
    edge: { people: async () => ({ onChange: f => void (followed = f) }) },
    identity: { keepOnNode: async (name, ids) => (keeps.push(ids), { kept: true, all: ids.length, most: 4096 }) },
    lifecycle: { job: (_n, o) => (job = o) },
  };
  const ctx = {
    require: async n => services[n],
    cache: (m, k, f) => m.get(k) ?? m.set(k, f()).get(k),
    optional: (_w, p, d) => p.catch(d),
    background: (_w, p) => p,
    log: () => {},
    stated: (x, state) => Object.assign(x, { state }),
    total: (_n, _d, f) => Object.assign((...a) => f(...a), { strict: f }),
  };
  const catalog = await catalogMod.start(ctx);
  return { catalog, follow: who => (follows.push(who), followed?.()), run: () => job.run(), rows, keeps, M, tomorrow: () => rows.set("~checked", JSON.stringify(Date.now() - DAY - 1)) };
}
let n = 0;
const publish = (net, by, kind, title, meta = {}, more = {}) => {
  const it = { ref: `${by}/${++n}`, by, kind, title, meta, at: n, files: [], ...more };
  net.items.set(it.ref, it);
  return it;
};
const missing = (net, p, its) => its.flatMap(it => p.M.placesOf(it).filter(pl => !net.all(`catalog/1/${pl.by}/${pl.key}`).concat(net.all(`catalog/1/${pl.by}/${pl.key}\n${it.kind}`)).some(x => x.ref === it.ref)).map(pl => `${it.title}: ${pl.by}`));

test("an item is in every list its schema names; one private or unlisted in none", async () => {
  const net = network();
  const a = await person(net, "did:a");
  const song = publish(net, "did:a", "music", "Song", { artist: "Ada; Bo", album: "One", genre: "Folk", year: "2020" });
  const book = publish(net, "did:a", "book", "Book", { author: "Ada", publisher: "Press", year: "2020" });
  publish(net, "did:a", "music", "Kept", { artist: "Secret" }, { private: true });
  publish(net, "did:a", "music", "Unlisted", { artist: "Secret" , unlisted: true });
  await a.run();
  assert.deepEqual(missing(net, a, [song, book]), []);
  assert.ok(![...net.lists.keys()].some(x => /secret/i.test(x)) && !JSON.stringify([...net.lists.values()]).includes("Secret"));
  assert.deepEqual(Object.keys(net.all("catalog/1/artist/ada")[0]).sort(), ["at", "kind", "ref"]);
});
test("nothing is written twice, and a list that was lost is written again within a day, its name and part too", async () => {
  const net = network();
  const a = await person(net, "did:a");
  const songs = Array.from({ length: 11 }, (_, i) => publish(net, "did:a", "music", `Song ${i}`, { artist: "Ada", genre: "Folk", year: "2020" }));
  await a.run();
  const wrote = net.log.length;
  await a.run();
  a.tomorrow();
  await a.run();
  assert.equal(net.log.length, wrote, "all there: nothing written");
  for (const [name] of [...net.lists]) if (/artist|genre/.test(name)) net.lists.delete(name); // (let go by every node)
  await a.run();
  assert.notDeepEqual(missing(net, a, songs), [], "the same day: not looked at");
  a.tomorrow();
  await a.run();
  assert.deepEqual(missing(net, a, songs), []);
  assert.deepEqual((await a.catalog.names.strict("artist", "audio")).names, [["Ada"]]);
  const got = new Set();
  for (let from = null; ; ) {
    const page = await a.catalog.read.strict("genre", ["Folk"], { kinds: ["music"], n: 5, from });
    page.items.forEach(it => got.add(it.ref));
    if (!(from = page.next)) break;
  }
  assert.equal(got.size, 11);
});
test("one entry pushed out of its bag is written again, the others left as they are", async () => {
  const net = network();
  const a = await person(net, "did:a");
  const songs = Array.from({ length: 9 }, (_, i) => publish(net, "did:a", "music", `S${i}`, { artist: "Ada" }));
  await a.run();
  net.lists.get("catalog/1/artist/ada")[0].splice(1, 1);
  a.tomorrow();
  const wrote = net.log.length;
  await a.run();
  assert.deepEqual(missing(net, a, songs), []);
  assert.equal(net.log.length, wrote + 1);
});
test("an item whose author has not come back is listed by somebody else, once", async () => {
  const net = network();
  const old = Array.from({ length: 30 }, (_, i) => publish(net, "did:gone", "music", `Old ${i}`, { artist: "Ada", genre: "Folk" }));
  const [b, c] = [await person(net, "did:b"), await person(net, "did:c")];
  for (let i = 0; i < 20; i++) publish(net, `did:here${i}`, "music", `Here ${i}`, { artist: `Here ${i}` });
  for (let i = 0; i < 20; i++) await (await person(net, `did:here${i}`)).run();
  const [before] = [net.log.length, net.lists.clear, old.forEach(it => net.lists.forEach(bags => bags.forEach((xs, i) => (bags[i] = xs.filter(x => x.ref !== it.ref)))))];
  assert.ok(before && missing(net, b, old).length === 60);
  for (let i = 0; i < 5; i++) await b.run();
  assert.deepEqual(missing(net, b, old), []);
  assert.equal(b.rows.size - 1, 0, "nothing of others' kept in the table");
  const wrote = net.log.length;
  await c.run();
  assert.equal(net.log.length, wrote);
});
test("a name in any script and case is one, in one part, and every part is found", async () => {
  const net = network();
  const a = await person(net, "did:a");
  const pairs = [["Beyoncé", "BEYONCE"], ["Straße", "STRASSE"], ["ΟΔΟΣ", "οδός"], ["İstanbul", "istanbul"], ["ＹＯＡＳＯＢＩ", "yoasobi"], ["ガンダム", "ｶﾞﾝﾀﾞﾑ"], ["한글", "한글".normalize("NFD")], ["Ёлка", "ёлка"], ["Jay–Z", "Jay-Z"], ["Guns N’ Roses", "guns n' roses"], ["10cc", "10CC"], ["!!!", "!!!"], ["😀 Band", "😀 BAND"], ["AC/DC", "ac/dc"]];
  const apart = ["バンド", "ハント", "कि", "का", "สี", "สา", "كتاب", "כתב", "周杰倫", "Øye", "Đen"];
  const its = [...pairs.flat(), ...apart].map((name, i) => publish(net, "did:a", "music", `T${i}`, { artist: name }));
  await a.run();
  assert.deepEqual(missing(net, a, its), []);
  const { parts } = await a.catalog.names.strict("artist", "audio");
  const names = (await Promise.all(parts.map(part => a.catalog.names.strict("artist", "audio", { part })))).flatMap(x => x.names);
  assert.equal(names.length, pairs.length + apart.length);
  for (const [x, y] of pairs) for (const name of [x, y]) assert.equal((await a.catalog.read.strict("artist", [name], { kinds: ["music"] })).items.length, 2, name);
  for (const name of apart) assert.equal((await a.catalog.read.strict("artist", [name], { kinds: ["music"] })).items.length, 1, name);
});
test("private, then public again: hidden, then shown, and in its lists once", async () => {
  const net = network();
  const a = await person(net, "did:a");
  const it = publish(net, "did:a", "music", "Song", { artist: "Ada" });
  const shown = async () => (await a.catalog.read.strict("artist", ["Ada"], { kinds: ["music"] })).items.length;
  await a.run();
  it.private = true;
  await a.run();
  assert.equal(await shown(), 0);
  a.tomorrow();
  await a.run();
  it.private = false;
  a.tomorrow();
  await a.run();
  assert.equal(await shown(), 1);
  assert.equal(net.all("catalog/1/artist/ada").length, 1);
});
test("this node is told what to keep: the names' lists and this person's", async () => {
  const net = network();
  const a = await person(net, "did:a");
  publish(net, "did:a", "music", "Song", { artist: "Ada", genre: "Folk" });
  await a.run();
  for (const x of ["catalog/1/artist/ada/0", "catalog/1/names/artist/0", "catalog/1/names/artist\naudio/a/0", "catalog/1/genre/folk/0", "catalog/1/genre/folk\nmusic/0"]) assert.ok(a.keeps[0].includes(x), x);
});
test("a list flooded with entries of nothing: what is real is still found, what those followed made at once", async () => {
  const net = network();
  const [a, b, reader] = [await person(net, "did:a"), await person(net, "did:b"), await person(net, "did:r", { follows: ["did:b"] })];
  const one = publish(net, "did:a", "music", "One", { artist: "Ada" });
  const two = publish(net, "did:b", "music", "Two", { artist: "Ada" });
  await a.run();
  await b.run();
  await net.long.add("catalog/1/artist/ada", Array.from({ length: 12 }, (_, i) => ({ ref: `did:nobody${i}/x`, kind: "music", at: Date.now() + (i % 2) * 1e12 })));
  const got = (await a.catalog.read.strict("artist", ["Ada"], { kinds: ["music"], n: 8 })).items.map(x => x.ref);
  assert.deepEqual(got.sort(), [one.ref, two.ref].sort());
  net.lists.set("catalog/1/artist/ada", [net.all("catalog/1/artist/ada")]); // (one bag)
  assert.deepEqual((await reader.catalog.read.strict("artist", ["Ada"], { kinds: ["music"], n: 2 })).items.map(x => x.ref), [two.ref]);
});
test("someone followed just now is known, on the page already open", async () => {
  const r = await person(network(), "did:r", { follows: ["did:b"] });
  assert.deepEqual(await r.catalog.known(), ["did:r", "did:b"]);
  r.follow("did:c");
  assert.deepEqual(await r.catalog.known(), ["did:r", "did:b", "did:c"]);
});
test("what was listed cannot be read any more: one's own are listed all the same, once", async () => {
  const net = network();
  const a = await person(net, "did:a", { gone: true });
  const it = publish(net, "did:a", "music", "One", { artist: "Ada" });
  await a.run();
  assert.deepEqual(missing(net, a, [it]), []);
  assert.equal(await a.run(), 0);
});
test("made-up items in the month's list: one's own are listed all the same", async () => {
  const net = network();
  const a = await person(net, "did:a", { fault: true });
  const it = publish(net, "did:a", "music", "One", { artist: "Ada" });
  publish(net, "did:nobody", "music", "Two", { artist: "Eve" });
  await a.run();
  assert.deepEqual(missing(net, a, [it]), []);
});
test("what is asked for is listed by its kind, with what it asks; an upload that is it joins it, one that is not does not", async () => {
  const net = network();
  const [a, b] = [await person(net, "did:a"), await person(net, "did:b")];
  const wish = publish(net, "did:a", "request", "The Tide", { of: "movie", director: "Mara Voss" });
  const other = publish(net, "did:b", "movie", "Salt", {});
  await b.run();
  assert.deepEqual(await b.catalog.wanted.strict("movie"), { claims: [], more: false });
  await a.run();
  const refs = async () => (await b.catalog.wanted.strict("movie")).claims.map(x => [x.ref, x.kind, x.q.t]);
  assert.deepEqual(await refs(), [[wish.ref, "request", "The Tide"]]);
  const it = publish(net, "did:b", "movie", "the tide", { director: "MARA VOSS", year: "1998" });
  await b.run();
  assert.deepEqual((await refs()).sort(), [[wish.ref, "request", "The Tide"], [it.ref, "movie", "the tide"]].sort());
  assert.ok(!(await refs()).some(x => x[0] === other.ref));
  assert.deepEqual((await b.catalog.wanted.strict("book")).claims, []);
  // (Taken from its bag: put back within a day, as any other list's.)
  net.lists.set("catalog/1/wanted/movie", [[]]);
  for (const p of [a, b]) p.tomorrow(), await p.run();
  assert.equal((await refs()).length, 2);
});

// TAGS (12-27): a tag's list is a catalog as a genre's, for every kind; adult, private and dropped tags are never found.
test("a tag's list: posts and videos by kind; an adult or private item's tags nowhere; one dropped is not shown", async () => {
  const net = network();
  const ann = await person(net, "did:ann");
  const post = publish(net, "did:ann", "post", "Soup", { tags: ["cooking", "烹饪"] });
  const video = publish(net, "did:ann", "video", "Bread", { tags: ["cooking"] });
  publish(net, "did:ann", "post", "Adult", { tags: ["nsfw", "secretone"] });
  publish(net, "did:ann", "post", "Mine alone", { tags: ["secrettwo"] }, { private: true });
  await ann.run();
  const bob = await person(net, "did:bob");
  const page = async (tag, kinds) => (await bob.catalog.read("tag", [tag], kinds ? { kinds } : {})).items.map(it => it.title);
  assert.deepEqual(await page("cooking"), ["Bread", "Soup"]);
  assert.deepEqual(await page("cooking", ["post"]), ["Soup"]);
  assert.deepEqual(await page("烹饪"), ["Soup"]);
  assert.ok(!JSON.stringify([...net.lists]).includes("secret"));
  // Edited to say it no more; made private; made adult: each gone from the tag's page at once, whatever its list holds.
  post.meta = { tags: ["烹饪"] };
  assert.deepEqual(await page("cooking"), ["Bread"]);
  video.meta = { tags: ["nsfw", "cooking"] };
  assert.deepEqual(await page("cooking"), []);
  post.private = true;
  assert.deepEqual(await page("烹饪"), []);
});
test("a post made before there were tag lists is listed when its author next opens the app", async () => {
  const net = network();
  const ann = await person(net, "did:ann");
  // (As the version before saw it: written to its genre's list, its tags not known as lists.)
  const old = publish(net, "did:ann", "video", "Old", { genre: "Documentary" });
  await ann.run();
  assert.ok(ann.rows.has(old.ref) && ![...net.lists.keys()].some(x => /\/tag/.test(x)));
  old.meta = { ...old.meta, tags: ["travel"] };
  await ann.run();
  assert.deepEqual((await (await person(net, "did:bob")).catalog.read("tag", ["travel"])).items.map(it => it.title), ["Old"]);
});
test("a tag used far more than a bag holds: page after page, every item once; its names suggested by how they begin", async () => {
  const net = network();
  const ann = await person(net, "did:ann");
  for (let i = 0; i < 3 * SIZE + 1; i++) publish(net, "did:ann", "post", `P${i}`, { tags: ["common"] });
  await ann.run();
  const bob = await person(net, "did:bob");
  const got = [];
  for (let from = null, i = 0; i < 20; i++) {
    const p = await bob.catalog.read("tag", ["common"], { n: 3, from });
    got.push(...p.items.map(it => it.title));
    if (!(from = p.next)) break;
  }
  assert.equal(new Set(got).size, 3 * SIZE + 1);
  assert.equal(got.length, 3 * SIZE + 1);
  assert.deepEqual((await bob.catalog.names("tag", "text", { at: "com" })).names, [["common"]]);
  assert.deepEqual((await bob.catalog.names("tag", "text", { at: "zoo" })).names, []);
});
