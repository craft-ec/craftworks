// THE NUMBERS SHOWN (`bar-chart`'s days, `site-stats`' sums): every one of them in exactly one bar, and what is read again.
import test from "node:test";
import assert from "node:assert/strict";
import { overDays, DAY } from "../packages/bar-chart.js";
import { stale, summed } from "../packages/site-stats.js";
const to = Math.floor(Date.UTC(2027, 0, 2) / DAY);

test("days, weeks, months: nothing lost, nothing twice", () => {
  for (const back of [0, 1, 30, 31, 100, 181, 182, 400]) {
    const days = Object.fromEntries(Array.from({ length: back + 1 }, (_, n) => [to - n, n + 1]));
    const rows = overDays(days, { from: to - back, to });
    assert.equal(rows.reduce((n, r) => n + r.n, 0), ((back + 1) * (back + 2)) / 2, `${back} days back`);
    assert.ok(rows.length <= 31, `${rows.length} bars`);
  }
});
test("read again: daily what was posted or viewed lately, weekly what was not", () => {
  const now = Date.now(), old = now - 200 * DAY, day = t => Math.floor(t / DAY);
  assert.equal(stale(null, now), true);
  assert.equal(stale(["post", now - DAY, 0, 0, now - 3600e3, {}], now), false);
  assert.equal(stale(["post", now - DAY, 0, 0, now - DAY, {}], now), true);
  assert.equal(stale(["post", old, 0, 0, now - DAY, {}], now), false);
  assert.equal(stale(["post", old, 1, 0, now - DAY, { [day(now - DAY)]: 1 }], now), true);
  assert.equal(stale(["post", old, 0, 0, now - 8 * DAY, {}], now), true);
});
test("added up by app, by day, and the most viewed first", () => {
  const at = Date.UTC(2027, 0, 1), d = at / DAY;
  const s = summed([["a", ["video", at, 2, 30, 0, { [d]: 1, [d + 1]: 1 }, "x"]], ["b", ["song", at, 5, 9, 0, { [d]: 5 }, "x"]], ["c", ["post", at, 0, 0, 0, {}, "y"]]], k => ({ video: "video", song: "audio" })[k] ?? "board");
  assert.deepEqual([s.items, s.views, s.time, s.people], [3, 7, 39, 2]);
  assert.deepEqual(s.viewed, { [d]: 6, [d + 1]: 1 });
  assert.deepEqual(s.apps.board, { items: 1, views: 0, time: 0 });
  assert.deepEqual(s.top.map(t => t.ref), ["b", "a"]);
});
