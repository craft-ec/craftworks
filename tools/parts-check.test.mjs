// The parts check (tools/parts-check.mjs) on copies of the packages:   node --test tools/parts-check.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const run = change => {
  const d = mkdtempSync(join(tmpdir(), "parts-"));
  cpSync(join(root, "packages"), join(d, "packages"), { recursive: true, filter: f => !f.endsWith("/build") });
  mkdirSync(join(d, "publish/src"), { recursive: true });
  cpSync(join(root, "publish/src/packages.rs"), join(d, "publish/src/packages.rs"));
  const edit = (f, a, b) => { const s = readFileSync(join(d, f), "utf8"); assert.ok(s.includes(a), `${f} holds ${a}`); writeFileSync(join(d, f), s.replace(a, b)); };
  change?.(edit);
  const r = spawnSync("node", [join(root, "tools/parts-check.mjs"), d], { encoding: "utf8" });
  return { code: r.status, out: r.stdout + r.stderr };
};

test("the packages as they are pass", () => assert.equal(run().code, 0));
test("a name nobody puts on `our` is named with its line", () => assert.match(run(e => e("packages/storage-tail.js", "our.reopenPasses", "our.reopenPases")).out, /storage-tail\.js:\d+: takes `reopenPases`/));
test("a part the publisher does not list is named", () => assert.match(run(e => e("publish/src/packages.rs", '("lifecycle-journal", "service"', '("journal", "service"')).out, /its part "lifecycle-journal" is not listed/));
test("`our` used for something else is named", () => assert.match(run(e => e("packages/lifecycle-journal.js", "let capSaid = null;", "let capSaid = null;\n  const f = our => our;")).out, /`our` is declared 2 times/));
test("a part whose start is not async is named: the loader could not open the page", () => assert.match(run(e => e("packages/storage-keys.js", "start = async ctx", "start = ctx")).out, /storage-keys\.js: its `start` is not async/));
