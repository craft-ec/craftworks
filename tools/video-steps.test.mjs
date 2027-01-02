// THE ORDER a video's versions are made in (`video-studio` `inOrder`): watchable soonest, everywhere, then better.
// Run with no node and no page:   node --test tools/video-steps.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { inOrder } from "../packages/video-studio.js";
const said = l => inOrder(l).map(x => (x.original ? "original" : `${x.codec} ${x.height}${x.copied ? " copied" : ""}`)).join(", ");
const v = (codec, ...hs) => hs.map(height => ({ codec, height }));

test("the lowest first, and of two as high the one every browser plays", () => {
  assert.equal(said([...v("av1", 1080, 720, 480), ...v("avc", 720, 360)]), "avc 360, av1 480, avc 720, av1 720, av1 1080");
  assert.equal(said([{ codec: "av1", height: 360, copied: true }, ...v("avc", 360)]), "avc 360, av1 360 copied");
});
test("the film's own packets in their place, the original last of all", () => {
  assert.equal(said([{ original: true }, { codec: "avc", height: 800, copied: true }, ...v("avc", 360)]), "avc 360, avc 800 copied, original");
});
