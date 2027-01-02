// JOB CHECK (the build's): A TIMER IS EITHER A JOB OR A VIEW'S CLOCK (FOUNDATION.md §7.4). Background work runs as a
// lifecycle JOB (`lifecycle.job`: its needs, its state, its reports); a clock that only moves what is shown runs through
// `ctx.every(el, ms, fn)`, which stops when its element leaves the page. Any other `setInterval` is work nobody sees —
// it fails the build, naming each site.
//
//   node tools/job-check.mjs [repo dir]
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = process.argv[2] ?? new URL("..", import.meta.url).pathname;
const pkgs = join(root, "packages");
// The two homes: the job's own timer (and its worker's, for a hidden tab), and the view clock's.
const HOMES = { "lifecycle.js": 2, "runtime.js": 1 };
const bad = [];
const code = src => src.replace(/(^|[^:"'`\\])\/\/[^\n]*/g, (m, a) => a + " ".repeat(m.length - a.length));
for (const f of readdirSync(pkgs).filter(f => f.endsWith(".js"))) {
  const src = code(readFileSync(join(pkgs, f), "utf8"));
  const hits = [...src.matchAll(/\bsetInterval\(/g)].map(m => src.slice(0, m.index).split("\n").length);
  if (hits.length > (HOMES[f] ?? 0)) bad.push(`packages/${f}: setInterval at line(s) ${hits.join(", ")} — a lifecycle job (background work) or ctx.every (a view's clock)`);
}
// A PRIVATE WAIT (§4: "private loops become per-call `policy` overrides" — one retry table, `fault.attempt`): a
// sleep (`new Promise(r => setTimeout(r, …))`) is the policy's own (fault.js), the door's reconnect (node.js), or a
// race's deadline (a wait bounded, never a retry). NOT_YET: the 11-01 audit's — it only shrinks.
const SLEEP = /new Promise\(\(?\w*\)?\s*=>\s*setTimeout\(\s*\w+\s*,/g;
const SLEEP_HOMES = {
  "fault.js": 1, // the POLICY's wait between attempts
  "identity-keys.js": 2, // keys asked for in the same moment gathered into one message (15 ms), and leave asked for just after them; never a retry
  "node.js": 2, // the door's reconnect; its deadline race (`within`)
  "files.js": 1, // piece rounds (`files::ASK_ROUNDS`, the node's too): pieces are content-addressed, never pushed
  "files-mend.js": 1, // the same, where a person asks whether a file is still there: gone only when asked for three times
  "site-jobs.js": 1, // a publish an earlier page began: left to that page for 3 minutes, which may still be open (its lease; nothing tells when it closed)
  "sites.js": 1, // pictures being saved are in the header's list once it takes 3 s (what is shown, never a retry)
  "loader.js": 4, // the busy mark's cap (the machinery); how long a pack is waited for alone (a deadline, never a retry); how long a report waits on what may hang (the same); how long the spare pieces of a pack are held back (a head start)
  "storage-tail.js": 1, // A WRITE IS SPACED: a step held to freenet's 100 ms gap (a deadline, never a retry — FOUNDATION)
};
const SLEEP_NOT_YET = {
  "storage-tail.js": 2, // a forked write's step polled; a jittered retry — restored 11-01 (its rework broke k87-three)
};
for (const f of readdirSync(pkgs).filter(f => f.endsWith(".js"))) {
  const src = code(readFileSync(join(pkgs, f), "utf8"));
  const hits = [...src.matchAll(SLEEP)].map(m => src.slice(0, m.index).split("\n").length);
  const allowed = (SLEEP_HOMES[f] ?? 0) + (SLEEP_NOT_YET[f] ?? 0);
  if (hits.length > allowed) bad.push(`packages/${f}: ${hits.length} sleep(s), at most ${allowed} at line(s) ${hits.join(", ")} — a retry is the POLICY's (\`fault.attempt\`), a wait for a read is its event`);
  // (Fewer than listed: SAID, never failed — a fix in progress, another writer's included, lowers it when it lands.)
  else if (SLEEP_NOT_YET[f] && hits.length < allowed) console.log(`job-check: packages/${f}: ${hits.length} sleep(s) — its NOT_YET count can be lowered to ${Math.max(0, hits.length - (SLEEP_HOMES[f] ?? 0))}`);
}
if (bad.length) {
  console.error(`job-check: ${bad.length} file(s) with a timer outside a job or a view's clock\n${bad.join("\n")}`);
  process.exit(1);
}
console.log("job-check: ok");
