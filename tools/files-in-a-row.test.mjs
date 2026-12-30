// WHAT ONE ROW HOLDS: an item's small files and previews, with room left for its words (12-30: files of 48 to 64 KiB were refused).
import { test } from "node:test";
import assert from "node:assert/strict";
import { ROOM, SEALED_ROOM, rides, light } from "../packages/attachments.js";

const LIMIT = 65536;
const ref = (size, preview = 0) => ({ inline: "a".repeat(Math.ceil(size / 3) * 4), size, name: "a.jpg", type: "image/jpeg", ...(preview ? { preview: "p".repeat(preview) } : {}) });
const coded = (preview = 0) => ({ id: "f".repeat(64), key: "f".repeat(64), root: "f".repeat(64), b: "f".repeat(64), h: "f".repeat(64), size: 1e6, name: "a.jpg", type: "image/jpeg", ...(preview ? { preview: "p".repeat(preview) } : {}) });
// What a picker makes of files of these sizes: each rides, or is stored by itself.
const picked = (list, room) => {
  const held = [];
  return light(list.map(([size, preview]) => (size <= 16000 && rides(held, size, room) ? (held.push(size), ref(size, preview)) : coded(preview))), room);
};

test("one small file rides, and as many as fit; the next is stored by itself", () => {
  assert.equal(rides([], 16000), true);
  assert.equal(rides([16000], 16000), false);
  assert.equal(rides([4000, 4000], 4000), true);
  assert.equal(rides([], 1, 0), false);
});
for (const [what, list] of [
  ["twenty files of 16,000 bytes", Array(20).fill([16000, 0])],
  ["twenty small pictures with previews of 30 KB", Array(20).fill([8000, 40000])],
  ["four photos with previews of 20 KB", Array(4).fill([3e6, 20000])],
  ["one file at the limit with the largest preview", [[16000, 40000]]],
])
  test(`${what}: one row, with 10,000 characters of words; a sealed mail too, with 2,000`, () => {
    const row = JSON.stringify({ body: "w".repeat(10000), files: picked(list) }).length;
    assert.ok(row + 100 <= LIMIT, `${row}`);
    const mail = 2 * JSON.stringify({ body: "w".repeat(2000), files: picked(list.slice(0, 5), SEALED_ROOM) }).length;
    assert.ok(mail + 500 <= LIMIT, `${mail}`);
  });
test("previews are kept in order while there is room, and nothing else is taken off", () => {
  const got = light([coded(20000), coded(20000), coded(5000)]);
  assert.deepEqual(light([coded(30000), coded(20000), coded(5000)]).map(r => r.preview?.length ?? 0), [30000, 0, 5000]);
  assert.deepEqual(got.map(r => r.preview?.length ?? 0), [20000, 20000, 0]);
  assert.equal(got[2].id, coded().id);
  assert.ok(ROOM < LIMIT);
});
