// HOW FAR AN UPLOAD IS (`publishing.js` `progressOf`): the bar only goes on, in the order `video-studio` says its stages.
// Run with no node and no page:   node --test tools/publishing-progress.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { progressOf } from "../packages/publishing.js";

const RUNS = {
  "copied": ["poster", "preparing the video", "scrub strip", "storing the video", "manifest"],
  "copied, an H.264 one made beside it": ["poster", "preparing the video", "scrub strip", "keeping the video", "encoding H.264 720p", "storing H.264 720p", "manifest"],
  "copied, the original kept": ["poster", "preparing the video", "scrub strip", "keeping the original", "storing the copy", "manifest"],
  "encoded": ["poster", "preparing the video", "scrub strip", "keeping the original", "encoding H.264 720p", "storing H.264 720p", "manifest"],
};
for (const [what, stages] of Object.entries(RUNS))
  test(`${what}: the bar never goes back, and only the last stage says Finishing`, () => {
    const at = stages.flatMap(stage => [0, 1].map(p => progressOf({ stage, p })));
    at.forEach((x, i) => i && assert.ok(x.p >= at[i - 1].p, `${stages[i >> 1]}: ${x.p} after ${at[i - 1].p}`));
    assert.deepEqual(at.map(x => x.said === "Finishing"), at.map((_, i) => i >= at.length - 2));
  });

test("a video's upload says which version it is at", () => {
  assert.equal(progressOf({ stage: "encoding H.264 360p", p: 0.5 }).said, "Making 360p");
  assert.equal(progressOf({ stage: "storing H.264 360p", p: 0.5 }).said, "Uploading 360p");
  assert.equal(progressOf({ stage: "uploading", p: 0.5 }).said, "Uploading");
});
