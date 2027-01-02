// THE SLIDES WINDOW (packages/slides-window.js): what an app can put in it is one slide's words and three colours.
import { test } from "node:test";
import assert from "node:assert/strict";
import { plainSlide } from "../packages/slides-window.js";

test("a slide's words and colours, and nothing else that was given", () => {
  const { slide, look } = plainSlide({ layout: "title", title: "Hi", body: null, notes: "for me alone", html: "<b>" }, { bg: "#0b3d5c", fg: "url(https://x.example/a)", accent: "#7fd1f5", more: 1 });
  assert.deepEqual(slide, { layout: "title", title: "Hi", body: "" });
  assert.deepEqual(look, { bg: "#0b3d5c", fg: "#202124", accent: "#7fd1f5" });
});

test("nothing given: an empty slide in the light look", () => {
  assert.deepEqual(plainSlide(), { slide: { layout: "", title: "", body: "" }, look: { bg: "#ffffff", fg: "#202124", accent: "#1a73e8" } });
});
