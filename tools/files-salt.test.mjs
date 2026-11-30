// A SPACE's FILE SALT IS MADE ONLY FROM ITS TABLE READ WHOLE (live k90-kick-closed on 2373): newcomer C's page asked for
// the salt while the owner's feed of `files` was sealed with an epoch C did not hold yet — no salt row seen — and made a
// SECOND salt (n 0, its own secret) in its own feed; the owner's node's new salt after the kick (n 1) then merged under
// it, and C read n 0 for good ("the file is re-keyed under a new salt" FAILED). A table that did not read whole makes
// none (refused, asked again later); one read whole with no salt makes it (CONTROL), one holding a salt returns it.
// Run with no node and no page:   node --test tools/files-salt.test.mjs
// `FILES_JS`: another copy of the file (the negative control: 87c26f2's — it makes a salt from what it saw).
import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const FILES = process.env.FILES_JS ?? new URL("../packages/files.js", import.meta.url).href;
const load = async p => import(p.startsWith("file:") ? p : pathToFileURL(p).href);
globalThis.addEventListener ??= () => {};
globalThis.dispatchEvent ??= () => true;

async function filesWith(state) {
  const puts = [];
  const t = { rows: () => [], settled: Promise.resolve(), decided: async () => state, put: async (k, v) => puts.push([k, v]), onChange: () => {} };
  const glue = { file_constants: () => JSON.stringify({ inlineMax: 1, gen: 1, extra: 1 }), file_salt_parse: v => v };
  const mods = {
    node: { core: { set_sealed_code: () => {}, set_piece_code: () => {} }, glue, hex: b => Buffer.from(b).toString("hex"), bytes: x => x },
    storage: { table: async () => t },
    space: { shared: () => true, tableOf: (_sp, n) => n },
    "sealed-wasm": null,
    "piece-wasm": null,
  };
  const ctx = { require: async n => mods[n] ?? {}, optional: async (_w, p, fb) => { try { return await p; } catch { return fb(); } }, background: () => {}, log: () => {}, failed: () => {}, total: (_n, _fb, f) => f };
  return { files: await (await load(FILES)).start(ctx), puts };
}

test("a files table not read whole makes no salt; one read whole makes it", async () => {
  const short = await filesWith({ s: "unreadable", why: "a writer's feed sealed here" });
  await assert.rejects(short.files.salt({ id: "s1" }), /did not read whole/, "refused while a writer's feed is sealed here");
  assert.deepEqual(short.puts, [], "no salt row written");
  const whole = await filesWith({ s: "present" });
  const made = await whole.files.salt({ id: "s1" });
  assert.equal(made.n, 0, "control: read whole, none there — made");
  assert.deepEqual(whole.puts.map(([k]) => k), ["salt/0", "salt"]);
});
