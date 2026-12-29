// SITE XZ: what it presses, the xz of this computer opens again to the same bytes; and pages that repeat come out small.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { xz } from "../packages/site-xz.js";

const opened = b => {
  const r = spawnSync("xz", ["-dc"], { input: b, maxBuffer: 1e8 });
  assert.equal(r.status, 0, String(r.stderr));
  return new Uint8Array(r.stdout);
};
const same = d => assert.deepEqual(Buffer.compare(Buffer.from(opened(xz(d))), Buffer.from(d)), 0);
let seed = 7;
const any = n => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0), (seed >>> 8) % n);
const noise = n => Uint8Array.from({ length: n }, () => any(256));
const words = n => new TextEncoder().encode(Array.from({ length: n }, () => ["<p>", "</p>", "color:#fff;", "the ", "and ", "page", "\n", String(any(1000))][any(8)]).join(""));

test("opened again as it was", () => {
  for (const d of [[], [0], [1, 2], [255, 255, 255]]) same(Uint8Array.from(d));
  for (const n of [1000, 65535, 65536, 65537, 200000]) same(noise(n)), same(new Uint8Array(n)), same(words(n >> 2));
  for (let i = 0; i < 60; i++) same(Buffer.concat(Array.from({ length: 1 + any(6) }, () => [noise(any(9000)), words(any(4000)), new Uint8Array(any(3000)).fill(any(256))][any(3)])));
  // Few different bytes: short matches, near ones, the last four distances.
  for (let i = 0; i < 60; i++) same(Uint8Array.from({ length: any(20000) }, () => any(2 + (i % 5))));
  // Pictures between pages: stored chunks among pressed ones, matches across them.
  const page = words(30000);
  same(Buffer.concat([page, noise(150000), page, noise(70000), page]));
});

test("pages that repeat are small", () => {
  const page = words(3000);
  const all = Buffer.concat(Array.from({ length: 12 }, () => page));
  assert.ok(xz(all).length < xz(page).length * 1.1);
});
