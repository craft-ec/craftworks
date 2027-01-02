// READ CHECK (the build's): EVERY CONTRACT THAT CAN CHANGE IS READ ONCE, THEN FOLLOWED (FOUNDATION.md §2 R6; owner
// 10-15: "we should not be making unnecessary calls … not using the same data already available"). The one door is
// `node.contract`: the first GET subscribes, pushes keep the core's copy, a held contract answers with no GET, an absent
// one is asked again only on the door's own backoff. A GET built anywhere else, a consuming `take_got` of a followed
// contract, or a private retry loop is a second way to read — it fails the build, naming each site.
//
//   node tools/read-check.mjs [repo dir]
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = process.argv[2] ?? new URL("..", import.meta.url).pathname;
const pkgs = join(root, "packages");
const bad = [];
const lineOf = (src, i) => src.slice(0, i).split("\n").length;
// [pattern, { file: how many sites there }, what it is]
const ONE = [
  [
    /\bcore\.(frames_get|frames_follow|tail_get)\(/g,
    // node: the door's own three — `contract` (a contract that can change: followed) and `get` (a content-addressed one —
    // a tree block, a file piece: never changes, read once per page; blocks and files read through it, the sweep's
    // batch 4, 10-17), and `holding`, what is followed a moment for its copy; index, storage, upkeep: the frames each
    // hands the door. (The loader's newest version: through the door.)
    { "node.js": 3, "bags.js": 1, "storage-tail.js": 1, "upkeep.js": 1 },
    "a GET built outside the door (`node.contract`)",
  ],
  // (node: `changed`, and `letGo` — a GET made for the delegate, of a contract this page does not read.)
  [/\bcore\.take_got\(/g, { "node.js": 2, "blocks.js": 1, "files-pieces.js": 2 }, "a held copy TAKEN (`held_state` reads it; only immutable reads are freed)"],
];
const BANNED = [
  [/\bbackoff\(/g, "a retry loop of its own: the door asks an absent contract again (`node.onContract`)"],
  // R4: a per-page cache of a READ kept by hand keeps its failure (or a fallback in its place) for the page's life —
  // `ctx.cache(map, key, make, fallback?)` forgets a failure.
  [/if \(!(\w+)\.has\([^)]*\)\)\s*\1\.set\([^\n]*(\.then\(|ctx\.optional\(|ctx\.require\()/g, "a cache of a read kept by hand: `ctx.cache` (a failure is forgotten, FOUNDATION §2 R4)"],
  // ONE READ STATE (FOUNDATION §2; 10-24): what a read gives carries its state by `ctx.stated` and combines by
  // `ctx.least` — a second mark beside it (an `arriving` flag, an `answered()` check) is computed again at each layer
  // and dropped by one, and a list drew "no posts" while it was still arriving.
  [/defineProperty\([^,]+,\s*["'](arriving|answered)["']|\banswered:\s*\(\)\s*=>|\.answered\(\)/g, "a second read-state mark: the read's `state` (`ctx.stated`, `ctx.least`)"],
];
const code = src => src.replace(/(^|[^:"'`\\])\/\/[^\n]*/g, (m, a) => a + " ".repeat(m.length - a.length));
for (const f of readdirSync(pkgs).filter(f => f.endsWith(".js"))) {
  const src = code(readFileSync(join(pkgs, f), "utf8"));
  for (const [re, homes, what] of ONE) {
    const hits = [...src.matchAll(re)];
    const n = homes[f] ?? 0;
    if (hits.length > n) bad.push(`packages/${f}: ${hits.length} site(s), at most ${n} — ${what} (lines ${hits.map(m => lineOf(src, m.index)).join(", ")})`);
  }
  for (const [re, what] of BANNED) for (const m of src.matchAll(re)) bad.push(`packages/${f}:${lineOf(src, m.index)}: ${what}`);
}
// A CLOCK DECIDING A READ (R5: "nothing is decided by a clock"; R6: an absent contract is asked again only by the
// door): a read's result compared against the time it was read (`Date.now() - x.at`), or a read polled until a deadline
// (`Date.now() + n` … `Date.now() < end`). Sites per file: HOMES (a clock that is the thing itself, each its reason) and
// NOT_YET (the 11-01 audit's — it only shrinks: a site fixed lowers its count here, and a count above it fails).
const CLOCK = /Date\.now\(\)\s*-\s*[\w$.?]+\s*[<>]=?|Date\.now\(\)\s*\+\s*\d|Date\.now\(\)\s*<\s*[\w$.]+/g;
const CLOCK_HOMES = {
  "node.js": 3, // the door: a HELD copy's freshness, an ABSENT contract's one backoff, a failed GET's (R6)
  "keep.js": 3, // its schedule: a run's records written once a minute; a table kept again a DAY on, a person's websites too; and a keeping given up once nothing moved for two minutes
  "blog-press.js": 1, // scheduled posts: due by their time (checked at most once a minute)
  "storage-keys.js": 1, // the reopen event, at most every 30 s (a redraw's pace, not a read)
  "doc-editor.js": 2, "sheet-grid.js": 1, "slide-deck.js": 1, // typing in progress; an undo step's grouping
  "now-playing.js": 5, // what plays: its place between two tellings, how often a place is told or kept
  "usage.js": 1, // a view's clock (time on the page)
  "awake.js": 2, // the browser stopped the page (a clock's own gap), and how long that is said: decides no read
  "bags.js": 2, // the computer slept (a timer's own gap, AWAY): its lists looked over once more; what a node just started
  // did not find is not said to be missing (NEIGHBOURS: what is WRITTEN, no read waits by it)
  "index.js": 1, // the date from which an unsigned notice counts no more (`identity::NOTICE_SIGNED_SINCE_MS`)
  "river.js": 1, // a message dated ahead of now is not counted as new until its time: its writer sets the date
  "apphost.js": 1, // a gesture's credit: one action's writes, 2 minutes at most (CREDIT_WRITES)
  "files-notes.js": 1, // how often what is stored of an upload is written down (RECORD_MS: a write's pace)
  "upload-parts.js": 1, // a look at an upload's parts, asked for by its person: seen less than ten minutes ago, its pieces are not read again
  "video-studio.js": 4, // an encode lease: quiet for LEASE_QUIET, another device takes it; progress said every 5 s
};
const CLOCK_NOT_YET = {
  "storage-tail.js": 2, // an undecided tail not read again within a minute; a forked write's step polled FORK_WAIT — restored 11-01 (its rework broke k87-three)
  };
// A READ's OWN TIMER, by name: `card_due` (a card's re-read by clock, A1) — page and node.
const NAMED = [[/\bcard_due\(/g, {}, "a card read again by a clock (`card_due`): the door follows it (R6)"]];
// A PAGE RELOAD to take a change (R3: "No page reload"): only the loader (a new version) and the login/trace tools.
const RELOAD = /\blocation\.reload\(/g;
const RELOAD_HOMES = { "loader.js": 1, "trace.js": 1, "auth.js": 1, "login.js": 1, "where.js": 1 }; // a new version; a new session (log in; `auth.restart`: log out, a data key rotated)
const RELOAD_NOT_YET = {};
const ratchet = (f, hits, homes, notYet, what) => {
  const allowed = (homes[f] ?? 0) + (notYet[f] ?? 0);
  if (hits.length > allowed) bad.push(`packages/${f}: ${hits.length} site(s), at most ${allowed} — ${what} (lines ${hits.join(", ")})`);
  // (Fewer than listed: SAID, never failed — a fix in progress, another writer's included, lowers it when it lands.)
  else if (notYet[f] && hits.length < allowed) console.log(`read-check: packages/${f}: ${hits.length} site(s) of ${what} — its NOT_YET count can be lowered to ${Math.max(0, hits.length - (homes[f] ?? 0))}`);
};
for (const f of readdirSync(pkgs).filter(f => f.endsWith(".js"))) {
  const src = code(readFileSync(join(pkgs, f), "utf8"));
  const at = re => [...src.matchAll(re)].map(m => lineOf(src, m.index));
  ratchet(f, at(CLOCK), CLOCK_HOMES, CLOCK_NOT_YET, "a clock deciding a read");
  for (const [re, notYet, what] of NAMED) ratchet(f, at(re), {}, notYet, what);
  ratchet(f, at(RELOAD), RELOAD_HOMES, RELOAD_NOT_YET, "a page reload to take a change");
}
// THE NODE (delegate, rules, identity — Rust): the same rules. A contract that can change is GOT SUBSCRIBED (its
// change wakes the round, R6 / §3 follow round); only content-addressed reads (file pieces) are not. A round run again by
// a wake-up count or a time beside the change (`EVERY`, `_MS`, `STUCK`, `AGAIN`, `KEEP` against a `saturating_sub`) is a
// clock deciding a read — R5: a listed contract found NOT THERE is asked again when its listing changes (`absent_of`).
const rust = dir => readdirSync(join(root, dir)).filter(f => f.endsWith(".rs") && !f.endsWith("tests.rs")).map(f => `${dir}/${f}`);
const rcode = src => src.split("\n").map(l => (/^\s*\/\//.test(l) ? "" : l.replace(/\/\/.*$/, ""))).join("\n").replace(/#\[cfg\(test\)\]\s*mod \w+\s*\{[\s\S]*$/, "");
const UNSUBSCRIBED = /subscribe:\s*false/g;
const UNSUB_HOMES = { "delegate/src/file_io.rs": 2, "delegate/src/table.rs": 3, "delegate/src/versioned.rs": 1, "delegate/src/kept.rs": 1, "delegate/src/first.rs": 2, "delegate/src/door.rs": 1 }; // (table.rs: `devices_of` — another account's devices, whose a signature is: read once, since anyone can have themselves asked for; door.rs: `again` — a contract held already, asked only for the call its answer makes, the answer used by nothing; first.rs: a contract the node lacks, followed once its answer is here — asked with no page, or after a page said twice it is there and the node still lacks it;) file pieces, tree blocks, a versioned copy (FOUNDATION "VERSIONED COPIES"): content-addressed, never change; what the node keeps: read to be kept, its answer used by nothing
const UNSUB_NOT_YET = {};
const RCLOCK = /saturating_sub\([^)]*\)\s*(?:>=|<|>|<=)\s*[\w:]*(?:EVERY|_MS|STUCK|AGAIN|KEEP)\b|saturating_sub\([^)]*\)\s*(?:>=|<|>|<=)\s*(?:crate::)?\w*::EVERY/g;
const RCLOCK_HOMES = {
  "identity/src/lib.rs": 2, // an in-use mark is a LEASE: kept IN_USE_WAKEUPS while a login keeps marking it
  "delegate/src/upkeep.rs": 2, // STUCK: a round whose request the node never answered is let go (a wait's deadline, not a re-read)
  "delegate/src/history_round.rs": 1, // `soon`: this node's own ASK, unanswered for 6 s, posted once more (R7: the asker retries) — a write, no read and no round by it
  "delegate/src/kept.rs": 1, // the day between two readings of what this node keeps (keep.js's own, page closed): decides nothing, drives no round
};
const RCLOCK_NOT_YET = {
};
const RNAMED = [[/\b(again_of|card_due)\(/g, {}, "a read's own retry clock (`again_of`, `card_due`)"]];
for (const f of [...rust("delegate/src"), ...rust("rules/src"), ...rust("identity/src")]) {
  const src = rcode(readFileSync(join(root, f), "utf8"));
  const at = re => [...src.matchAll(re)].map(m => lineOf(src, m.index));
  const check = (hits, homes, notYet, what) => {
    const allowed = (homes[f] ?? 0) + (notYet[f] ?? 0);
    if (hits.length > allowed) bad.push(`${f}: ${hits.length} site(s), at most ${allowed} — ${what} (lines ${hits.join(", ")})`);
    else if (notYet[f] && hits.length < allowed) console.log(`read-check: ${f}: ${hits.length} site(s) of ${what} — its NOT_YET count can be lowered to ${Math.max(0, hits.length - (homes[f] ?? 0))}`);
  };
  check(at(UNSUBSCRIBED), UNSUB_HOMES, UNSUB_NOT_YET, "a changing contract got without following it");
  check(at(RCLOCK), RCLOCK_HOMES, RCLOCK_NOT_YET, "a round run again by a clock beside its change");
  for (const [re, notYet, what] of RNAMED) check(at(re), {}, notYet, what);
}
if (bad.length) {
  console.error(`read-check: ${bad.length} site(s) read outside the one door\n${bad.join("\n")}`);
  process.exit(1);
}
const left = [CLOCK_NOT_YET, RELOAD_NOT_YET, UNSUB_NOT_YET, RCLOCK_NOT_YET].reduce((n, o) => n + Object.values(o).reduce((a, b) => a + b, 0), 0) + [...NAMED, ...RNAMED].reduce((n, [, o]) => n + Object.values(o).reduce((a, b) => a + b, 0), 0);
console.log(`read-check: ok (${left} site(s) not yet on the door — the 11-01 audit)`);
