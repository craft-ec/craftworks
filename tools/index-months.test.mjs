// A MONTH OF PUBLIC ITEMS LARGER THAN ONE BAG (`packages/index.js` `discoverPoint`, `discoverPointers`). A bag holds
// 1,024 items and past that keeps those with the most work, whoever wrote them: a month kept in one bag lost some of
// everybody's items, and Home with them. It continues in further bags (`chained`), the first where it always was, so a
// page from before still reads and adds to it. The page's real `index` over a model of the bag contract.
// Run with no node and no page:   node --test tools/index-months.test.mjs
// `INDEX_JS`: another copy of the file (the negative control: aa44ea1a's fails the first test).
// `INDEX_BEFORE`: the page from before, read and written together with this one (default: what a page then ran, `point`
// and `pointers` on the month's own bag).
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

const load = p => import(p ? pathToFileURL(p).href : new URL("../packages/index.js", import.meta.url).href);
const [mod, beforeMod] = [await load(process.env.INDEX_JS), process.env.INDEX_BEFORE ? await load(process.env.INDEX_BEFORE) : null];

const bagsMod = await import("../packages/bags.js");

// THE BAG CONTRACT (contracts-src/bag): a union, then the most work first within its two caps. (An item's work here is
// its hash's order: which items stay is as good as drawn by lot, as with a real nonce.)
const [ITEMS_MAX, STATE_MAX, ITEM_MAX, ROOM] = [1024, 256 * 1024, 16 * 1024, 1024 - 64];
const bags = new Map(); // address → Map(payload as text → its hash)
const hashOf = (address, text) => createHash("sha256").update(`${address}|${text}`).digest("hex");
const add = (address, text) => {
  const bag = bags.get(address) ?? new Map();
  if (text) bag.set(text, hashOf(address, text));
  let size = 6;
  const kept = [...bag].sort((a, b) => (a[1] < b[1] ? -1 : 1)).filter(([t], i, all) => {
    if (i >= ITEMS_MAX || size + 12 + t.length > STATE_MAX) return false;
    size += 12 + t.length;
    return true;
  });
  bags.set(address, new Map(kept));
};
const [enc, dec] = [new TextEncoder(), new TextDecoder()];
const hex = b => Buffer.from(b).toString("hex");
let silent = false; // the node does not answer a read
let puts = 0;
let slow = 0; // ms a read takes

// A PAGE: its own copies of the bags it read (`held`), as `node.contract` keeps them.
async function page(module) {
  const held = new Map();
  const asked = new Map();
  let reads = 0; // asked of the node
  const core = {
    bag_add: (_code, address, payload) => [hex(address), { address: hex(address), text: dec.decode(payload) }, null],
    bag_payloads: (_address, id) => [...(held.get(id)?.keys() ?? [])].map(t => enc.encode(t)),
    frames_follow: () => [null, []],
  };
  const CraftworksCore = {
    inbox_address: b => b,
    notice_signed_since: () => 0,
    bag_id: (_code, address) => hex(address),
    id_name: b => hex(b),
    chained_full: items => items.length >= ROOM || items.reduce((n, i) => n + 12 + i.length, 6) + 4 * (4 + ITEM_MAX) > STATE_MAX,
  };
  const node = {
    core,
    glue: { CraftworksCore, bag_open_epoch: () => 0 },
    WAIT: { hint: 20, answer: 50 },
    ask: async frames => (slow && (await new Promise(r => setTimeout(r, puts % 5))), add(frames.address, frames.text), (puts += 1), { kind: "put" }),
    idle: async () => {},
    tellFollowers: () => {},
    within: (p, ms, dflt) => Promise.race([p, new Promise(r => setTimeout(r, ms, dflt))]),
    listen: () => {},
    onContract: () => {},
    changed: id => held.delete(id),
    contract: async id => {
      if (held.has(id)) return { held: true };
      reads += 1;
      if (silent) return { kind: "silent" };
      if (!bags.has(id)) return { kind: "get-failed" };
      // (What it holds as it is asked, one answer for all who ask meanwhile: `slow`, as a node is.)
      if (!slow) return held.set(id, new Map(bags.get(id))), { kind: "got", id };
      if (!asked.has(id)) {
        const now = new Map(bags.get(id));
        asked.set(id, new Promise(r => setTimeout(r, slow + (reads % 3) * 3)).then(() => (held.set(id, now), asked.delete(id), { kind: "got", id })));
      }
      return asked.get(id);
    },
    bytes: h => new Uint8Array(Buffer.from(h, "hex")),
    didBytes: x => x,
  };
  const parts = { node, "bag-wasm": new Uint8Array(0), health: { whose: () => {}, report: async () => true } };
  const ctx = {
    log: () => {},
    failed: () => {},
    require: async n => parts[n] ?? {},
    background: (_w, p) => Promise.resolve(p).catch(() => {}),
    optional: (_w, f, d) => Promise.resolve(typeof f === "function" ? f() : f).catch(() => d()),
    total: (_w, empty, read) => Object.assign((...a) => Promise.resolve().then(() => read(...a)).catch(empty), { strict: async (...a) => read(...a) }),
  };
  // (The one bag read and write, its own service: the page's real one too.)
  parts.bags = await bagsMod.start(ctx);
  const index = await module.start(ctx);
  // What was pushed since: its copies are the old ones.
  return { index, fresh: () => held.clear(), reads: () => reads };
}
const addressOf = async ref => new Uint8Array(createHash("sha256").update(`craftworks pointers ${ref}`).digest());
// (Every bag but the one that names the lists begun.)
const BEGUN = hex(await addressOf("lists begun"));
const others = () => [...bags.keys()].filter(a => a !== BEGUN);
const AT = Date.UTC(2026, 11, 25);
const MONTH = "2026-12";
const ptr = (who, i) => ({ ref: `did:craftec:${who.padEnd(44, "x")}/t${String(i).padStart(12, "0")}`, kind: "music", at: AT + i, did: `did:craftec:${who.padEnd(44, "x")}` });
const refs = async p => new Set((await p.index.discoverPointers("audio", [MONTH])).map(x => x.ref));
const before = async () => {
  const p = await page(beforeMod ?? mod);
  if (beforeMod) return p;
  const bag = d => `discover:${d}:${MONTH}`;
  return { ...p, index: { discoverPoint: (d, _at, x) => p.index.point(bag(d), x), discoverPointers: (d, _m) => p.index.pointers(bag(d)) } };
};

test("every item of a month with more than one bag holds is listed", async () => {
  bags.clear();
  const [mine, theirs] = [await page(mod), await page(mod)];
  for (let i = 0; i < 40; i++) await mine.index.discoverPoint("audio", AT, ptr("me", i));
  theirs.fresh();
  for (let i = 0; i < 2100; i++) await theirs.index.discoverPoint("audio", AT, ptr("them", i));
  const seen = await refs(await page(mod));
  const kept = [...Array(40).keys()].filter(i => seen.has(ptr("me", i).ref)).length;
  assert.equal(`${kept} of 40, ${seen.size} in all`, "40 of 40, 2140 in all");
});

test("an item listed again, in whichever bag, is dropped once", async () => {
  const p = await page(mod);
  const n = puts;
  await p.index.discoverPoint("audio", AT, ptr("me", 3));
  await p.index.discoverPoint("audio", AT, ptr("them", 2099));
  assert.equal(puts, n);
});

test("a page from before and this one, both writing to a month that has continued", async () => {
  bags.clear();
  const [now, then] = [await page(mod), await before()];
  for (let i = 0; i < 1000; i++) await then.index.discoverPoint("audio", AT, ptr("then", i));
  now.fresh();
  for (let i = 0; i < 60; i++) await now.index.discoverPoint("audio", AT, ptr("now", i));
  // It goes on adding to the first bag, past its cap, and reads that bag as it always did.
  for (let i = 1000; i < 1200; i++) await then.index.discoverPoint("audio", AT, ptr("then", i));
  then.fresh();
  assert.equal((await refs(then)).size, ITEMS_MAX, "a page from before reads the first bag, full");
  now.fresh();
  const seen = await refs(now);
  assert.equal([...Array(60).keys()].filter(i => seen.has(ptr("now", i).ref)).length, 60, "what this page listed is all there");
  assert.equal(seen.size, ITEMS_MAX + 60, "with all the first bag holds");
  // What the first bag dropped is listed again by its writer's page, and stays.
  const lost = [...Array(1200).keys()].map(i => ptr("then", i)).filter(x => !seen.has(x.ref));
  assert.equal(lost.length, 176);
  for (const x of lost) await now.index.discoverPoint("audio", AT, x);
  assert.equal((await refs(now)).size, 1260);
});

test("several listed at once: none goes past a bag with room", async () => {
  bags.clear();
  slow = 2;
  const p = await page(mod);
  let i = 0;
  await Promise.all(Array.from({ length: 8 }, async () => { while (i < 500) await p.index.discoverPoint("audio", AT, ptr("me", i++)); }));
  slow = 0;
  assert.equal(others().length, 1);
  assert.equal((await refs(await page(mod))).size, 500);
});

test("a node that does not answer: nothing dropped, and said", async () => {
  bags.clear();
  const p = await page(mod);
  const n = puts;
  silent = true;
  await assert.rejects(p.index.discoverPoint("audio", AT, ptr("me", 1)), e => e.kind === "not-yet");
  silent = false;
  assert.equal(puts, n);
  assert.deepEqual(await p.index.discoverPointers("audio", ["2026-11", MONTH]), []);
});

// A LONG LIST (`index.bag.long`): the same bags, read from their end.
const LIST = "catalog/1/genre/music/jazz";
const song = i => ({ ref: `did:craftec:${"a".repeat(44)}/t${String(i).padStart(12, "0")}`, kind: "music", at: AT + i });
const whole = async p => {
  const out = [];
  for (let k = null, n = 0; n < 99; n++) {
    const got = await p.index.bag.long.read(LIST, k);
    out.push(...got.items);
    if ((k = got.before) === null) return out;
  }
};
test("a long list: its newest read in a few reads, all of it kept, each item once", async () => {
  bags.clear();
  const w = await page(mod);
  await w.index.bag.long.add(LIST, Array.from({ length: 500 }, (_, i) => song(i)), { fresh: true });
  for (let at = 500; at < 5000; at += 500) await w.index.bag.long.add(LIST, Array.from({ length: 500 }, (_, i) => song(at + i)));
  const r = await page(mod);
  const got = await r.index.bag.long.read(LIST);
  assert.ok(got.items.some(x => x.at === AT + 4999), "the last one added is in what is read first");
  assert.ok(r.reads() <= 5, `${r.reads()} bags read for the newest`);
  assert.equal(new Set((await whole(r)).map(x => x.ref)).size, 5000);
});
test("a long list: marks and bags put there by somebody else hide nothing", async () => {
  const w = await page(mod);
  for (const k of [4000, 77]) await w.index.bag.add(await w.index.addressOf(`${LIST}/last`), enc.encode(JSON.stringify({ k })));
  for (const k of [4000, 3999]) await w.index.bag.add(await w.index.addressOf(`${LIST}/${k}`), enc.encode(JSON.stringify({ ref: "x", kind: "music", at: 1 })));
  const r = await page(mod);
  assert.equal(new Set((await whole(r)).map(x => x.ref).filter(x => x !== "x")).size, 5000);
  await w.index.bag.long.add(LIST, [song(9999)]);
  assert.ok((await whole(await page(mod))).some(x => x.at === AT + 9999));
});
test("a long list: its very last bags filled by somebody else: what is added after is still found", async () => {
  const w = await page(mod);
  const top = 4096;
  await w.index.bag.add(await w.index.addressOf(`${LIST}/last`), enc.encode(JSON.stringify({ k: top - 1 })));
  for (const k of [top - 2, top - 1, top]) {
    const address = await w.index.addressOf(`${LIST}/${k}`);
    for (let i = 0; i < 1024; i++) await w.index.bag.add(address, enc.encode(JSON.stringify({ ref: "x", kind: "music", at: i })));
  }
  await (await page(mod)).index.bag.long.add(LIST, [song(20000)]);
  const all = await whole(await page(mod));
  assert.ok(all.some(x => x.at === AT + 20000));
  assert.equal(new Set(all.map(x => x.ref).filter(x => x !== "x")).size, 5002);
});

// THE PUBLIC SPACES' LIST (`openSpaces`, `spaces`): its items are the owners' NODES' (`acts::listing`), its bags pages make.
test("the public spaces' list: the next bag made before the one before is full, and read past it", async () => {
  bags.clear();
  const spaceBag = async k => hex(await addressOf(`discover:spaces${k ? ` #${k}` : ""}`));
  const [first, second, third] = await Promise.all([0, 1, 2].map(spaceBag));
  const put = (address, from, n) => { for (let i = from; i < from + n; i++) add(address, JSON.stringify({ id: `s${i}` })); };
  await (await page(mod)).index.openSpaces();
  assert.deepEqual(others(), [first], "made when nobody has");
  put(first, 0, 511);
  await (await page(mod)).index.openSpaces();
  assert.equal(others().length, 1, "not yet");
  put(first, 511, 1);
  await (await page(mod)).index.openSpaces();
  assert.deepEqual(others(), [first, second], "from half of one");
  put(first, 512, 448);
  put(second, 960, 700);
  const p = await page(mod);
  assert.equal((await p.index.spaces()).length, 1660);
  await p.index.openSpaces();
  assert.ok(bags.has(third));
  // A full list whose next bag nobody made is not "no answer"; a silent node is, never a short list.
  bags.delete(second);
  assert.equal((await (await page(mod)).index.spaces()).length, 960);
  silent = true;
  await assert.rejects((await page(mod)).index.spaces.strict(), e => e.kind === "not-yet");
  silent = false;
});

// LISTS BEGUN (`bags`): a month nobody listed anything in is not looked for.
const LATER = Date.UTC(2027, 3, 2);
const said = () => [...(bags.get(BEGUN)?.keys() ?? [])].map(t => JSON.parse(t));
test("a month after the first ones named: nobody asks for it until something is listed, then everybody does", async () => {
  bags.clear();
  add(BEGUN, "");
  const [a, b] = [await page(mod), await page(mod)];
  await b.index.discoverPointers("audio", ["2026-12"]);
  const n = b.reads();
  assert.deepEqual(await b.index.discoverPointers("audio", ["2027-03", "2027-04"]), []);
  assert.equal(b.reads(), n, "not asked for");
  const r = a.reads();
  await a.index.discoverPoint("audio", LATER, ptr("me", 1));
  assert.ok(a.reads() - r <= 2, "begun without being looked for"); // (read back; the list that names it)
  assert.deepEqual(said().filter(m => !m.no), [{ l: "discover:audio:2027-04" }]);
  assert.equal((await (await page(mod)).index.discoverPointers("audio", ["2027-04"])).length, 1);
});
test("a month from before: asked for while nobody has said, named once it is found", async () => {
  bags.clear();
  const old = await before();
  await old.index.discoverPoint("audio", AT, ptr("then", 1));
  bags.delete(BEGUN);
  const p = await page(mod);
  assert.equal((await p.index.discoverPointers("audio", [MONTH])).length, 1);
  await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(said(), [{ l: `discover:audio:${MONTH}` }]);
});
test("three who looked for an old one and did not find it: not asked for, until it is begun", async () => {
  bags.clear();
  for (const no of ["a", "b"]) add(BEGUN, JSON.stringify({ l: `discover:audio:${MONTH}`, no }));
  const two = await page(mod);
  const n = two.reads();
  await two.index.discoverPointers("audio", [MONTH]);
  assert.ok(two.reads() > n, "two are not enough");
  add(BEGUN, JSON.stringify({ l: `discover:audio:${MONTH}`, no: "c" }));
  const p = await page(mod);
  await p.index.discoverPointers("audio", ["2027-03"]);
  const m = p.reads();
  await p.index.discoverPointers("audio", [MONTH]);
  assert.equal(p.reads(), m);
  await p.index.discoverPoint("audio", AT, ptr("me", 2));
  assert.equal((await refs(await page(mod))).size, 1, "named: whoever said it was not there");
});
test("the list that names them does not answer: every list is asked for as before", async () => {
  bags.clear();
  silent = true;
  const p = await page(mod);
  const n = p.reads();
  await p.index.discoverPointers("audio", ["2027-04"]);
  silent = false;
  assert.ok(p.reads() > n);
});
