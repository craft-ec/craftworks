// UPRIGHT FILMS (`kinds`): what is one, what is a Short, and by which side its quality is said.
// Run with no node and no page:   node --test tools/upright-films.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { start } from "../packages/kinds.js";
const kinds = await start();
const film = (kind, width, height, duration) => ({ kind, files: [{ width, height, duration }] });

test("a Short: what is called one, or a plain upright video of three minutes at most", () => {
  assert.ok(kinds.isShort({ kind: "short", files: [] }));
  assert.ok(kinds.isShort(film("video", 1080, 1920, 180.4)));
  assert.ok(!kinds.isShort(film("video", 1080, 1920, 200)));
  assert.ok(!kinds.isShort(film("video", 1920, 1080, 20)));
  assert.ok(!kinds.isShort(film("movie", 1080, 1920, 20)));
  assert.ok(!kinds.isShort({ kind: "video", files: [{ duration: 20 }] }));
});
test("its quality is its shorter side, lying or upright", () => {
  assert.equal(kinds.linesOf({ width: 1080, height: 1920 }), 1080);
  assert.equal(kinds.linesOf({ width: 1920, height: 1080 }), 1080);
  assert.equal(kinds.linesOf({ width: 0, height: 720 }), 720);
});
