// The text of a caption, in and out (`packages/caption-store.js`'s `text`): node --test tools/caption-text.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { text } from "../packages/caption-store.js";
const { parse, write, toSrt, seconds } = text;

test("SRT, with its commas, numbers and a Windows file's line ends", () => {
  const { cues } = parse("\uFEFF1\r\n00:00:01,000 --> 00:00:02,500\r\nHello\r\nthere\r\n\r\n2\r\n01:00:03,000 --> 01:00:04,000\r\n<i>Bye</i>\r\n");
  assert.deepEqual(cues.map(c => [c.start, c.end, c.text]), [[1, 2.5, "Hello\nthere"], [3603, 3604, "<i>Bye</i>"]]);
});
test("WebVTT keeps its head and a line's settings through a round trip", () => {
  const src = "WEBVTT\n\nSTYLE\n::cue { color: red }\n\n00:01.000 --> 00:02.000 align:start\nHi\n";
  const once = write(parse(src));
  assert.match(once, /^WEBVTT/);
  assert.match(once, /STYLE\n::cue/);
  assert.match(once, /align:start/);
  assert.equal(write(parse(once)), once);
});
test("LRC: each line until the next", () => {
  const { cues } = parse("[ti:Song]\n[00:01.00]One\n[00:03.50]Two\n");
  assert.deepEqual(cues.map(c => [c.start, c.text]), [[1, "One"], [3.5, "Two"]]);
  assert.equal(cues[0].end, 3.5);
});
test("plain lines have no times, and are spread over the length", () => {
  const p = parse("One\nTwo\n", { duration: 10 });
  assert.ok(p.untimed);
  assert.deepEqual(p.cues.map(c => c.text), ["One", "Two"]);
  assert.ok(p.cues[0].end <= p.cues[1].start && p.cues[1].end <= 10);
});
test("out as SRT and back is the same lines", () => {
  const p = parse("WEBVTT\n\n00:01.000 --> 00:02.250\nHi\nthere\n\n01:00:00.000 --> 01:00:01.000\nEnd\n");
  assert.deepEqual(parse(toSrt(p)).cues.map(c => [c.start, c.end, c.text]), p.cues.map(c => [c.start, c.end, c.text]));
});
test("a time typed by hand", () => {
  assert.equal(seconds("1:02.5"), 62.5);
  assert.equal(seconds("01:02,500"), 62.5);
  assert.equal(seconds("nonsense"), null);
});
test("words with no times stay so through a save, line by line and verse by verse", () => {
  const p = parse("One\nTwo\n\nThree\nFour\n", { duration: 40 });
  assert.deepEqual(p.cues.map(c => [c.text, !!c.gap]), [["One", false], ["Two", false], ["Three", true], ["Four", false]]);
  const kept = write(p);
  const again = parse(kept, { duration: 40 });
  assert.ok(again.untimed);
  assert.deepEqual(again.cues.map(c => [c.text, !!c.gap]), p.cues.map(c => [c.text, !!c.gap]));
  assert.equal(write(again), kept);
  // An earlier version reads the same file: every verse, none lost.
  assert.deepEqual(kept.split(/\n\s*\n/).filter(b => b.includes("-->")).map(b => b.split("\n").slice(1).join("|").replace(/\|$/, "")), ["One|Two", "Three|Four"]);
});
