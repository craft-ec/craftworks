// THE ORDER a video's versions are made in (`video-studio` `inOrder`): watchable soonest, everywhere, then better.
// Run with no node and no page:   node --test tools/video-steps.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { inOrder, named } from "../packages/video-studio.js";
const said = l => inOrder(l).map(x => (x.original ? "original" : `${x.codec} ${x.height}${x.copied ? " copied" : ""}`)).join(", ");
const v = (codec, ...hs) => hs.map(height => ({ codec, height }));

test("the lowest first, and of two as high the one every browser plays", () => {
  assert.equal(said([...v("av1", 1080, 720, 480), ...v("avc", 720, 360)]), "avc 360, av1 480, avc 720, av1 720, av1 1080");
  assert.equal(said([{ codec: "av1", height: 360, copied: true }, ...v("avc", 360)]), "avc 360, av1 360 copied");
});
test("the film's own packets in their place, the original last of all", () => {
  assert.equal(said([{ original: true }, { codec: "avc", height: 800, copied: true }, ...v("avc", 360)]), "avc 360, avc 800 copied, original");
});
// (An added version is known by its name: two of one film's must never share one — `nextOf`.)
test("an upright film's versions each have a name of their own, as a step and once made", () => {
  const steps = [[360, 640], [480, 854], [720, 1280], [1080, 1920]];
  const asStep = steps.map(([lines, height]) => named({ codec: "avc", height, lines }));
  assert.deepEqual(asStep, ["H.264 360p", "H.264 480p", "H.264 720p", "H.264 1080p"]);
  assert.deepEqual(steps.map(([width, height]) => named({ codec: "avc", width, height })), asStep);
});
