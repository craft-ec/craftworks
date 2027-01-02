// HOW FAR AN UPLOAD IS (`publishing.js` `progressOf`): the bar only goes on, in the order `video-studio` says its stages.
// Run with no node and no page:   node --test tools/publishing-progress.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { progressOf } from "../packages/publishing.js";
import { stepOf } from "../packages/video-studio.js";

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

test("a video's upload says each step, and which version it is at", () => {
  const said = stage => progressOf({ stage, step: stepOf(stage), p: 0.5 }).said;
  assert.equal(said("encoding H.264 360p"), "Making 360p");
  assert.equal(said("storing H.264 360p"), "Uploading 360p");
  assert.equal(said("storing the video 1080p"), "Uploading 1080p");
  assert.equal(said("checked, storing the sound"), "Asking your node what it has of the file already");
  assert.equal(said("checking, storing the video 1080p"), "Checking 1080p before it is sent");
  assert.equal(said("loading the Dolby sound reader"), "Loading the Dolby sound reader");
  assert.equal(said("preparing the video"), "Copying the picture and converting the sound");
  assert.equal(said("preparing the video, silent"), "Copying the picture");
  assert.equal(said("encoding the sound"), "Converting the sound");
  assert.equal(progressOf({ stage: "uploading", p: 0.5 }).said, "Uploading");
});
test("nothing before the cover moves the bar, and no stage a video says is unknown", () => {
  for (const stage of ["loading the film reader", "tags", "tracks", "length", "checking, storing H.264 360p", "checked, storing H.264 360p"]) assert.equal(progressOf({ stage }).p, 0, stage);
  for (const stage of ["naming", "storing the small pictures"]) assert.equal(progressOf({ stage }).p, 0.95, stage);
});
