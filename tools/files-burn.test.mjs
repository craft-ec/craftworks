// WHO CAN BURN AN UPLOAD's PIECES (`files.js` `burnOf`): a space's file names a secret the uploader's account alone keeps.
// Run with no node and no page:   node --test tools/files-burn.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { part } from "./parts.mjs";
import { createHash } from "node:crypto";

globalThis.addEventListener ??= () => {};
globalThis.dispatchEvent ??= () => true;
const sha = (...b) => createHash("sha256").update(Buffer.concat(b.map(x => Buffer.from(x)))).digest();
const hex = b => Buffer.from(b).toString("hex");
const bytes = h => new Uint8Array(Buffer.from(h, "hex"));
const ZERO = "0".repeat(64);

// (`fault.attempt`, what is "not yet" asked again without the wait between.)
const again = async (_s, _w, f, { policy = {} } = {}) => {
  for (let n = 1; ; n++)
    try {
      return await f(n - 1);
    } catch (e) {
      if (n >= Math.min(60, policy["not-yet"]?.tries ?? 1)) throw e; // (a refused put is tried for ten minutes: sixty times here)
    }
};
const table = init => {
  const m = new Map(init);
  return { m, settled: Promise.resolve(), rows: () => [...m].map(([key, value]) => ({ key, value })), put: async (k, v) => void m.set(k, v), remove: async k => void m.delete(k), putRows: async l => l.forEach(([k, v]) => (v === null ? m.delete(k) : m.set(k, v))), onChange: () => {} };
};
const salt = c => ["salt", JSON.stringify({ s: c.repeat(32), n: 0 })];
// One member's page on the shared `space` table. `sent`: the burn hash each piece it put names; `refuse`: no put is stored.
async function page(space) {
  const [own, uploads] = [table([salt("aa")]), table([])];
  const w = { own, uploads, sent: new Set(), refuse: false, others: 0 };
  const piece = (what, burn) => (w.sent.add(hex(burn)), [what, "frames"]);
  const core = {
    set_sealed_code() {}, set_piece_code() {},
    file_encode: (_k, _s, _g, _p, _e, burn) => [[0, ...piece("f0", burn), "h0"]],
    file_index: (_k, _s, _stored, burn) => ({ puts: [piece("root", burn)], root: `root-of-${hex(burn).slice(0, 4)}` }),
  };
  class FileHasher {
    h = createHash("sha256");
    update(b) { this.h.update(b); }
    finish() { return this.h.digest(); }
  }
  const glue = {
    file_constants: () => JSON.stringify({ inlineMax: 1, gen: 16, extra: 0 }),
    file_salt_parse: v => v,
    file_key: (h, s) => sha(h, s),
    file_key_row: (k, v) => JSON.stringify({ ...JSON.parse(v), id: k.slice(2) }),
    file_key_row_write: (i, v) => [`k/${i}`, v],
    file_plan: size => JSON.stringify({ size, chunk: 99, chunks: 1, gens: 1 }),
    file_store_next: (_s, _g, ok) => (ok ? "done" : "failed"),
    file_ref: (id, sp, key, root, b, size, name, type) => JSON.stringify({ id, in: sp ?? null, key: hex(key), root, b, size, name, type }),
    FileHasher,
  };
  const sp = { id: "s1" };
  const mods = {
    node: { core, glue, WAIT: { save: 90000 }, idle: () => new Promise(() => {}), hex, bytes, get: async () => ({ kind: "none" }), ask: async (_f, _m, what) => ({ kind: w.refuse || (what.endsWith("its index") && w.others-- > 0) ? "refused" : "put" }) },
    storage: { table: async (n, s) => (s ? space : n === "uploads" ? uploads : own) },
    space: { shared: x => !!x, tableOf: (_s, n) => n, mine: async () => [sp] },
    fault: { Fault: Error, attempt: again, say: x => x.kind },
    auth: { identity: { decide: async () => true } },
    awake: { hold: () => () => {} },
  };
  const ctx = {
    require: async n => mods[n] ?? (await part(n, ctx)) ?? {}, optional: async (_w, p, fb) => { try { return await p; } catch { return fb(); } },
    background: (_w, p) => p, log: () => {}, failed: () => {}, total: (_n, _f, f) => f, cache: (m, k, f) => (m.has(k) || m.set(k, f()), m.get(k)),
  };
  w.files = await (await import("../packages/files.js")).start(ctx);
  w.put = (text, to = sp) => w.files.put(new File([text], "a"), { space: to });
  w.record = () => JSON.parse([...own.m].find(([k]) => k.startsWith("u/"))[1]);
  return w;
}
const only = s => (assert.equal(s.size, 1), [...s][0]);

test("a space's upload: its secret in the uploader's own files alone", async () => {
  const space = table([salt("bb")]);
  const w = await page(space);
  const ref = await w.put("the picture");
  const u = w.record();
  assert.equal(only(w.sent), hex(sha(bytes(u.x))), "its pieces name the kept secret");
  assert.equal(ref.b, only(w.sent));
  const row = JSON.parse(space.m.get(`k/${ref.id}`));
  assert.deepEqual([row.b, row.x], [ref.b, undefined], "the space's row names the hash, never the secret");
  assert.ok(![...space.m.values(), JSON.stringify(ref)].some(v => v.includes(u.x)), "nowhere the members read");
  assert.equal(w.uploads.m.size, 0, "its progress let go");
});

test("an upload that resumes, and the same content again: the same secret", async () => {
  const w = await page(table([salt("bb")]));
  w.refuse = true;
  await assert.rejects(w.put("the picture"));
  w.refuse = false;
  await w.put("the picture");
  await w.put("the picture");
  assert.equal(only(w.sent), hex(sha(bytes(w.record().x))));
});

test("refusals of other writes, met by its index: stored all the same", async () => {
  const w = await page(table([salt("bb")]));
  w.others = 40; // (more than a wave of 12-30's: each a moment after the one before)
  assert.ok((await w.put("the picture")).id);
});

test("content another member stored there: named as theirs, no secret here", async () => {
  const space = table([salt("bb")]);
  const [a, b] = [await page(space), await page(space)];
  await a.put("the picture");
  await b.put("the picture");
  assert.equal(only(b.sent), only(a.sent));
  assert.equal(b.record().x, undefined);
});

test("a person's own file: as before, its secret in its own row", async () => {
  const w = await page(table([]));
  const ref = await w.put("mine", null);
  assert.equal(hex(sha(bytes(JSON.parse(w.own.m.get(`k/${ref.id}`)).x))), only(w.sent));
});

test("a space's new copy is repaired naming nothing; one still in its place, what its reference says", async () => {
  const space = table([salt("bb")]);
  const w = await page(space);
  const ref = await w.put("the picture");
  const row = JSON.parse(space.m.get(`k/${ref.id}`));
  space.m.set(`k/${ref.id}`, JSON.stringify({ ...row, b: "cc".repeat(32) }));
  assert.equal((await w.files.current(ref)).b, ref.b);
  const next = hex(sha(bytes(row.h), bytes("dd".repeat(32))));
  space.m.set("salt/1", "dd".repeat(32));
  space.m.set(`k/${ref.id}`, JSON.stringify({ ...row, key: next, root: "r1", n: 1, b: "cc".repeat(32) }));
  const now = await w.files.current(ref);
  assert.deepEqual([now.key, now.b], [next, ZERO]);
});
