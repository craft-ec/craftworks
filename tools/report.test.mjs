// A PERSON's REPORT: the problems made of reports and progress (tools/report-fold.json: the command line's test too), the
// same problem recognised, and the trace lines chosen to go with it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { folded } from "../packages/report-desk.js";
import { alike, linesOf } from "../packages/report.js";

test("reports and progress make the same problems as on the command line", () => {
  const f = JSON.parse(readFileSync(new URL("./report-fold.json", import.meta.url)));
  assert.deepEqual(folded(f.reports, f.events).map(x => ({ ...x, reports: x.reports.map(r => r.id), notes: x.notes.map(e => e.id) })), f.problems);
});

test("the same failure is one problem, whatever it was called", () => {
  assert.equal(alike("Not saved: your note “Shopping” | no answer in 60 s"), alike("Not saved: your note “Trip 2027” | no answer in 75 s"));
  assert.notEqual(alike("Not saved: your note “Shopping”"), alike("Not sent: your message “Shopping”"));
});

test("the lines sent: about the failed thing, the page's failures, and no more than fit", () => {
  const started = Date.now() - 600000;
  const ev = (t, step, what) => ({ t, step, what });
  const events = [ev(1000, "save failed", "old one"), ev(2000, "connected", "far before"), ev(300000, "asked", "about the note"), ev(301000, "asked", "something else"), ev(590000, "asked", "far after")];
  const log = { from: started + 300000, to: started + 301000, find: "note" };
  const all = linesOf(events, started, log, 5000);
  assert.equal(all.length, 3);
  assert.match(all[0], /old one/);
  // (Little room: what names the thing comes first.)
  const few = linesOf(events, started, log, 45);
  assert.equal(few.length, 1);
  assert.match(few[0], /about the note/);
});
