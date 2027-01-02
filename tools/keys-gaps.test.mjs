// A SPACE's KEY NOBODY GIVES (storage-keys.js `gapDue`): asked for and reported once, then later and later, across page
// loads — and a key that comes is used whatever was asked before.
//   node --test tools/keys-gaps.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
const { start } = await import(new URL("../packages/storage-keys.js", import.meta.url));

const SPACE = "ab".repeat(32), TAIL = "cd".repeat(32);
globalThis.CustomEvent ??= class { constructor(t, o) { this.type = t; this.detail = o?.detail; } };
const bytes = h => Uint8Array.from(h.match(/../g), x => parseInt(x, 16)), hex = b => Buffer.from(b).toString("hex");
// One page: the account's directory (`marks`) outlives it.
async function page(marks, held = {}, table = "x-tables") {
  const out = { asked: [], reports: [], given: [] };
  globalThis.addEventListener = () => {};
  globalThis.dispatchEvent = e => (e.type === "craftworks:key-missing" && out.asked.push(e.detail.epoch), true);
  const caps = {
    space: { me: async () => "did:me" }, node: { idle: async () => {}, bytes, hex },
    members: { group: () => ({ generationNumbers: async () => [], placed: () => true }) },
    access: { keyAt: async (_, e) => (held[e] ? { key: held[e] } : { why: "NoEpoch" }) },
    lifecycle: { on: () => {} },
    index: { health: async r => out.reports.push(r.why) },
  };
  const jobs = [];
  const ctx = {
    require: async n => caps[n], log: () => {}, failed: () => {},
    background: (_, p) => (jobs.push(Promise.resolve(p)), Promise.resolve(p)),
    optional: async (_, p, f) => { try { return await p; } catch { return f?.(); } },
    cache: (m, k, make) => (m.has(k) || m.set(k, Promise.resolve().then(make)), m.get(k)),
  };
  const our = {
    ctx, access: caps.access, bytes, hex, CATALOG: "tables", core: { tail_epoch_key: (_, e, k) => k.length && out.given.push(e) }, glue: {}, space: { tableOf: () => "x" },
    spaceOfTail: new Map([[TAIL, SPACE]]), unkeyed: new Map(), openTables: new Map(), waiting: new Set(), tables: new Map(), node: caps.node,
    upkeepMark: async k => structuredClone(marks[k] ?? null), setUpkeepMark: async (k, v) => void (marks[k] = structuredClone(v)),
  };
  const made = (await start(ctx))(our);
  Object.assign(our, made ?? {});
  const settle = async () => { for (let i = 0; i < 30; i++) await new Promise(r => setImmediate(r)); };
  await our.epochKeys(TAIL, [136, 169], table);
  await settle();
  out.tree = c => (Object.assign(our.core, c), our.treeNow(new Uint8Array(32)));
  out.lost = async t => our.lostIn(SPACE, t);
  return out;
}

test("asked for and reported once, then later and later; a key that came is used", async () => {
  const real = Date.now;
  let now = 1.8e12;
  Date.now = () => now;
  try {
    const marks = {};
    const a = await page(marks);
    assert.deepEqual(a.asked.sort(), [136, 169]);
    assert.equal(a.reports.length, 2);
    assert.equal(await a.lost("x-board"), false, "asked for once: it may still come");
    now += 60000;
    const b = await page(marks);
    assert.deepEqual([b.asked, b.reports], [[], []], "a visit a minute later asks nothing");
    assert.equal(await b.lost("x-board"), false);
    let asks = 0;
    for (let v = 0; v < 24 * 14; v++) (now += 3600000), (asks += (await page(marks)).asked.length ? 1 : 0); // two weeks, a visit an hour
    assert.ok(asks >= 5 && asks <= 11, `asked ${asks} times in two weeks`);
    const d = await page(marks);
    assert.equal(await d.lost("x-board"), true, "a list of tables nobody opens: any page of the space may miss something");
    const c = await page(marks, { 136: "11".repeat(32) });
    assert.deepEqual(c.given, [136], "a key that came is used at once");
    const e = await page(marks, { 136: "11".repeat(32), 169: "22".repeat(32) });
    assert.equal(await e.lost("x-board"), false, "all came: nothing is said");
    const f = await page(marks, {}, "x-old");
    assert.deepEqual([await f.lost("x-board"), await f.lost("x-old")], [false, true], "another table's key is not spoken of");
  } finally {
    Date.now = real;
  }
});

test("a tree whose key is not held is said to be locked, never thrown at whoever asks for its blocks", async () => {
  const p = await page({});
  const at = f => p.tree({ tail_root: () => "r", tail_asset: f });
  const sealed = at(() => { throw "its tree is sealed with the key of epoch 5: not held here, or held from another branch"; });
  assert.deepEqual([sealed.rootNow(), sealed.blocksNow(), /epoch 5/.test(sealed.lockedNow())], ["r", null, true]);
  const half = at(() => ({ need: ["x"] }));
  assert.deepEqual([half.blocksNow(), half.lockedNow()], [null, null]);
  const whole = at(() => ({ groups: [{ slots: [["a", "A"], ["b", "B"]] }] }));
  assert.deepEqual([whole.blocksNow(), whole.lockedNow()], [["A", "B"], null]);
});
