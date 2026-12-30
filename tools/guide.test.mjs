// THE GUIDE's FIRST LIST (packages/guide.js): each name an app's or a group's, each address one, Builder's the same as in the
// foot line of every website made with it.
//   node --test tools/guides.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { FIRST, SITE } from "../packages/guide.js";
import { CREDIT } from "../packages/site-build.js";
const { apps } = JSON.parse(fs.readFileSync(new URL("../publish/src/apps.json", import.meta.url), "utf8"));
const all = FIRST.flatMap(g => g.sites);

test("every website listed is a group's or an app's, once", () => {
  for (const g of FIRST) assert.ok(apps.some(a => a.category === g.name), g.name);
  for (const s of all) assert.ok(apps.some(a => a.name === s.name || a.category === s.name), s.name), assert.ok(s.line);
  const keys = [...all.map(s => s.key), ...(SITE ? [SITE] : [])];
  for (const k of keys) assert.match(k, /^[1-9A-HJ-NP-Za-km-z]{43,44}$/);
  assert.equal(new Set(keys).size, keys.length);
});
test("Builder's is the one its foot line opens", () => assert.equal(CREDIT, `/v1/contract/web/${all.find(s => s.name === "Builder").key}/`));
