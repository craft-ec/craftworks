// AN UPLOAD NOT PUBLISHED YET, kept and read back (`upload-drafts`), in rows of at most 64 KiB.
// Run with no node and no page:   node --test tools/upload-drafts.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { start, inPieces, markOf } from "../packages/upload-drafts.js";

const rows = new Map();
let writes = 0;
const table = {
  settled: Promise.resolve(),
  rows: () => [...rows].map(([key, value]) => ({ key, value })),
  put: async (k, v) => (assert.ok(Buffer.byteLength(v) <= 64 * 1024, `${k}: ${Buffer.byteLength(v)}`), writes++, rows.set(k, v)),
  remove: async k => rows.delete(k),
  putRows: async l => l.forEach(([k, v]) => (v === null ? rows.delete(k) : rows.set(k, v))),
};
const gone = [];
let ups = [{ draft: "a", size: 9, done: 0.4, at: 1 }];
const parts = { storage: { table: async () => table }, space: { account: async () => ({ id: "me" }) }, files: { uploads: async () => ups, sent: async id => gone.push(id) } };
const kept = await start({ require: async n => parts[n] });
const film = (text, name = "film.mp4") => new File([text], name, { type: "video/mp4", lastModified: 5 });
const job = { file: film("x".repeat(5000)), domain: "video", kind: "movie", title: "Boats", body: "long ".repeat(20000), cover: `data:${"c".repeat(90000)}`, meta: { year: "2026", tags: ["sea"] }, audience: "members", write: { comment: "author" }, space: { id: "s1", name: "Club", more: 1 }, subtitles: [new File(["WEBVTT\n" + "日".repeat(70000)], "en.vtt")], keepOriginal: true };

test("all of it comes back, however long", async () => {
  await kept.keep("a", job, { begun: true });
  const d = await kept.one("a");
  for (const k of ["title", "body", "cover", "meta", "audience", "write", "keepOriginal"]) assert.deepEqual(d[k], job[k], k);
  assert.deepEqual(d.space, { id: "s1", name: "Club" });
  assert.equal(await d.subtitles[0].text(), await job.subtitles[0].text());
  assert.equal(d.sent, 0.4);
  assert.equal(d.begun, true);
});
test("kept again as it is, nothing is written; a changed title writes one row, and it stays begun", async () => {
  const n = writes;
  await kept.keep("a", job);
  assert.equal(writes, n);
  await kept.keep("a", { ...job, title: "Boats at sunset" });
  assert.equal(writes, n + 1);
  assert.equal((await kept.one("a")).begun, true);
});
test("a shorter text leaves no row of the longer one", async () => {
  await kept.keep("a", { ...job, body: "short", cover: null, subtitles: [] });
  assert.deepEqual([...rows.keys()].sort(), ["d/a", "d/a/body/0"]);
});
test("its file is known again by its bytes, not its name; another of the same size is not it", async () => {
  assert.equal(await kept.check("a", film("x".repeat(5000), "renamed.mp4")), true);
  assert.equal(await kept.check("a", film("y".repeat(5000))), false);
  assert.equal(await kept.check(null, film("x".repeat(5000))), "a");
  assert.equal(await kept.check(null, film("x".repeat(5000)), id => id === "a"), null);
  const big = "z".repeat(4 << 20);
  assert.notEqual(await markOf(new Blob([big])), await markOf(new Blob([big.slice(0, -1), "y"])));
});
test("dropped, nothing of it stays", async () => {
  await kept.drop("a");
  assert.equal(rows.size, 0);
  assert.deepEqual(gone, ["a"]);
  assert.equal(await kept.one("a"), null);
});
test("who sees it changed to another place: nothing of what was sent counts, and it counts again when changed back", async () => {
  ups = [{ draft: "b", place: "own", size: 9, done: 0.4, at: 1 }];
  await kept.keep("b", { ...job, space: null, audience: "friends" }, { begun: true });
  assert.equal((await kept.one("b")).sent, 0.4);
  for (const [audience, sent] of [["private", 0.4], ["public", 0], ["friends", 0.4]]) {
    const { stands } = await kept.one("b");
    await kept.keep("b", { ...job, file: stands, space: null, audience });
    const d = await kept.one("b");
    assert.deepEqual([d.audience, d.sent, d.begun], [audience, sent, true]);
  }
  assert.equal(await kept.check("b", film("x".repeat(5000))), true);
  await kept.drop("b");
});
test("opened before its save has landed, or after one that failed: the newest choice is read, never the one before", async () => {
  const at = { ...job, space: null };
  await kept.keep("c", { ...at, audience: "public" }, { begun: true });
  const put = table.put;
  let land;
  table.put = async (k, v) => (await new Promise(r => (land = r)), put(k, v));
  const saved = kept.keep("c", { ...at, audience: "private", who: "Only you", title: "Mine", body: "short", cover: null, subtitles: [] });
  assert.equal(kept.saving(), true);
  const d = await kept.one("c");
  assert.deepEqual([d.audience, d.title, d.body, d.cover, d.subtitles.length, d.begun], ["private", "Mine", "short", null, 0, true]);
  assert.deepEqual((await kept.list()).map(x => [x.id, x.title, x.who]), [["c", "Mine", "Only you"]]);
  assert.equal(await kept.check("c", film("x".repeat(5000))), true);
  while (kept.saving()) land?.(), await new Promise(r => setTimeout(r));
  await saved;
  assert.equal((await kept.one("c")).audience, "private");
  table.put = async () => { throw new Error("refused"); };
  await assert.rejects(kept.keep("c", { ...at, audience: "friends" }));
  assert.equal((await kept.one("c")).audience, "friends");
  table.put = put;
  await kept.drop("c");
  assert.equal(await kept.one("c"), null);
  assert.equal(kept.saving(), false);
});
test("pieces joined are the text", () => assert.equal(inPieces("ab".repeat(50000)).join(""), "ab".repeat(50000)));
