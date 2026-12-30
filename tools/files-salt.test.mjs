// A SPACE's FILE SALT IS ABSENT ONLY FROM ITS TABLE READ WHOLE (live k90-kick-closed on 2373): newcomer C's page asked for
// the salt while the owner's feed of `files` was sealed with an epoch C did not hold yet — no salt row seen — and made a
// SECOND salt (n 0, its own secret) in its own feed. A table that did not read whole asks for none (refused, asked again
// later). G2c 4a: a SHARED space's first salt is its NODE's (`keys_round::first_salt`) — read whole with no salt, the page
// ASKS its node (`identity.decide(sp, { salt: true })`) and takes the salt the node writes, writing none itself; THE
// ACCOUNT's own files (no space) the same (G2c 4a unit b: `identity.decide()` with no space — `rekey_round::plan_own`;
// `ownSalt` drew them here before).
// Run with no node and no page:   node --test tools/files-salt.test.mjs
// `FILES_JS`: another copy of the file (the negative controls: 46f22aa's — the page draws a shared space's first salt;
// 63b5e9c's — it draws the account's own).
import test from "node:test";
import assert from "node:assert/strict";
import { part } from "./parts.mjs";
import { pathToFileURL } from "node:url";

const FILES = process.env.FILES_JS ?? new URL("../packages/files.js", import.meta.url).href;
const load = async p => import(p.startsWith("file:") ? p : pathToFileURL(p).href);
globalThis.addEventListener ??= () => {};
globalThis.dispatchEvent ??= () => true;

// `node`: what the node does when asked — `(rows, fire)` it may write the salt row into the table's rows and tell it.
async function filesWith(state, { shared = true, node = () => {}, rows = [] } = {}) {
  const puts = [];
  const asked = [];
  const changed = [];
  const t = { rows: () => rows, settled: Promise.resolve(), decided: async () => state, put: async (k, v) => puts.push([k, v]), onChange: f => changed.push(f) };
  const glue = { file_constants: () => JSON.stringify({ inlineMax: 1, gen: 1, extra: 1 }), file_salt_parse: v => v, file_key_row: (k, v) => JSON.stringify({ ...JSON.parse(v), id: k.slice(2) }), file_key_row_write: (id, v) => [`k/${id}`, v] };
  class Fault extends Error {
    constructor(kind, what, o = {}) {
      super(o.message ?? what);
      this.kind = kind;
    }
  }
  const identity = {
    decide: async (sp, o) => {
      asked.push(sp === undefined ? { ...o, own: true } : o);
      setTimeout(() => node(rows, () => changed.forEach(f => f())), 5);
      return { why: "asked" };
    },
  };
  const mods = {
    node: { core: { set_sealed_code: () => {}, set_piece_code: () => {} }, idle: () => new Promise(() => {}), glue, hex: b => Buffer.from(b).toString("hex"), bytes: x => x },
    storage: { table: async () => t },
    space: { shared: () => shared, tableOf: (_sp, n) => n },
    fault: { Fault },
    auth: { identity },
    "sealed-wasm": null,
    "piece-wasm": null,
  };
  const ctx = { require: async n => mods[n] ?? (await part(n, ctx)) ?? {}, optional: async (_w, p, fb) => { try { return await p; } catch { return fb(); } }, background: () => {}, log: () => {}, failed: () => {}, total: (_n, _fb, f) => f };
  return { files: await (await load(FILES)).start(ctx), puts, asked };
}
const SALT = JSON.stringify({ s: "11".repeat(32), n: 0, removals: 0 });

test("a files table not read whole asks for no salt", async () => {
  const short = await filesWith({ s: "unreadable", why: "a writer's feed sealed here" });
  await assert.rejects(short.files.salt({ id: "s1", idBytes: new Uint8Array(32) }), /did not read whole/, "refused while a writer's feed is sealed here");
  assert.deepEqual(short.puts, [], "no salt row written");
  assert.deepEqual(short.asked, [], "its node not asked");
});

test("a shared space's first salt: read whole with none, its node asked — the page writes none and takes the node's", async () => {
  const whole = await filesWith({ s: "absent" }, { node: (rows, fire) => (rows.push({ key: "salt", value: SALT }), fire()) });
  const got = await whole.files.salt({ id: "s1", idBytes: new Uint8Array(32) });
  assert.deepEqual(whole.puts, [], "the page writes no salt row in a shared space");
  assert.deepEqual(whole.asked, [{ salt: true }], "its node asked for the salt, once");
  assert.equal(got.n, 0, "the node's salt taken");
  assert.equal(got.s, "11".repeat(32));
});

test("the account's own files (no space): read whole with none, the node asked with no space — the page writes none", async () => {
  const own = await filesWith({ s: "absent" }, { shared: false, node: (rows, fire) => (rows.push({ key: "salt", value: SALT }), fire()) });
  const got = await own.files.salt(null);
  assert.deepEqual(own.puts, [], "the page writes no salt row for its own files");
  assert.deepEqual(own.asked, [{ salt: true, own: true }], "the node asked once, for the account (no space)");
  assert.equal(got.n, 0, "the node's salt taken");
  assert.equal(got.s, "11".repeat(32));
});

// G2c 4a unit c: an upload to a space is RECORDED in the person's own files (`u/<id>`) — what their node keeps as theirs
// once they leave it (`rekey_round::keep_own`) — and their own salt asked with it; written once.
test("an upload to a space is recorded in the person's own files, once, and their own salt asked", async () => {
  const f = await filesWith({ s: "absent" }, { node: (rows, fire) => (rows.push({ key: "salt", value: SALT }), fire()) });
  const sp = { id: "ab".repeat(32), idBytes: new Uint8Array(32) };
  await f.files.uploaded(sp, { id: "r1", key: "aa", root: "bb", app: "drive" });
  const [[k, v]] = f.puts;
  assert.equal(k, "u/r1");
  assert.equal(JSON.parse(v).in, sp.id, "the space it went to");
  assert.deepEqual(f.asked, [{ salt: true, own: true }], "the own salt asked of the node");
});

// G2c 4a: THE ACCOUNT's OWN FILES HELD ARE SAID TO THIS DEVICE's NODE — a page reading its own files with a salt there
// asks the node (no space) once: from then on it reads them and TAKES what another device's node re-keyed (live k87-rot
// 12-14: fz, logged in by the words after fy's re-key, never read them). CONTROL (`FILES_JS` at 2f20f56): never said.
test("own files read with a salt there are said to the node, once a page", async () => {
  const f = await filesWith({ s: "present" }, { shared: false, rows: [{ key: "salt", value: SALT }] });
  await f.files.rowOf(null, "x1");
  await f.files.rowOf(null, "x2");
  await new Promise(r => setTimeout(r, 10));
  assert.deepEqual(f.asked, [{ salt: true, own: true }], "the node told once");
  const none = await filesWith({ s: "absent" }, { shared: false });
  await none.files.rowOf(null, "x1");
  await new Promise(r => setTimeout(r, 10));
  assert.deepEqual(none.asked, [], "no own files: nothing said");
});

// A FILE ATTACHED FROM ANOTHER SPACE is copied under this one's salt: asked with it, or a space where nothing was ever
// uploaded has none and the copy is never made. A public copy has no salt: none asked.
test("a file attached in a shared space asks its node for the space's first salt, a public copy for none", async () => {
  const sp = { id: "ab".repeat(32), idBytes: new Uint8Array(32) };
  const ref = { key: "aa", root: "bb", name: "a", size: 9 };
  for (const pub of [false, true]) {
    const f = await filesWith({ s: "absent" });
    const got = await f.files.adopt(ref, sp, { app: "drive", pub });
    await new Promise(r => setTimeout(r, 10));
    assert.equal(got.in, sp.id);
    const said = f.puts[0][1](null);
    assert.equal(f.puts[0][1]("its node's"), "its node's", "re-keyed meanwhile: left as it is");
    assert.deepEqual([f.puts[0][0], JSON.parse(said).n], ["k/bb", -2], "listed, its copy due");
    assert.deepEqual(f.asked, pub ? [] : [{ salt: true }], `public ${pub}`);
  }
  const has = await filesWith({ s: "present" }, { rows: [{ key: "salt", value: SALT }] });
  await has.files.adopt(ref, sp);
  await new Promise(r => setTimeout(r, 10));
  assert.deepEqual(has.asked, [], "control: a salt there already");
});
