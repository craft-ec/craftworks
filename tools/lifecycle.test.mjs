// LIFECYCLES (`packages/lifecycle.js`, FOUNDATION.md §1, §3): moves only from the states the table allows, guards
// that say no refuse, one report per move — run with no node and no page:   node --test tools/lifecycle.test.mjs
// `LIFECYCLE_JS`: another copy of the file to test (the negative control: one whose `create` guard is removed lets a
// words login make a second group, and fails).
import nodeTest, { after } from "node:test";
import { part } from "./parts.mjs";
// (Each test's failure COUNTED here and printed: the file exits by its own count — 11-01, `process.exitCode` was not
// set yet when `after` forced the exit, so a failing test exited 0.)
const failures = [];
const test = (name, fn) =>
  nodeTest(name, async (...a) => {
    try {
      await fn(...a);
    } catch (e) {
      failures.push(name);
      console.error(`FAILED: ${name}\n${e?.stack ?? e}`);
      throw e;
    }
  });
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const load = async p => import(p.startsWith("file:") ? p : pathToFileURL(p).href);
const faultMod = await load(new URL("../packages/fault.js", import.meta.url).href);
const lifeMod = await load(process.env.LIFECYCLE_JS ?? new URL("../packages/lifecycle.js", import.meta.url).href);
globalThis.dispatchEvent ??= () => true;
globalThis.CustomEvent ??= class CustomEvent {
  constructor(type, init) {
    this.type = type;
    this.detail = init?.detail;
  }
};
// THE GROUP's STEPS as the one list says them (`rules/src/steps.rs` — what `core.group_steps` returns): read from the Rust
// source itself, so this test runs on the real list.
import { readFileSync } from "node:fs";
const stepsRs = readFileSync(new URL("../rules/src/steps.rs", import.meta.url), "utf8");
const stepConsts = Object.fromEntries([...stepsRs.matchAll(/pub const ([A-Z_]+): &str = "([a-z-]+)";/g)].map(m => [m[1], m[2]]));
const groupSteps = [...stepsRs.matchAll(/\(("?[A-Za-z_-]+"?), (true|false)\)/g)].map(m => [m[1].startsWith('"') ? m[1].slice(1, -1) : stepConsts[m[1]], m[2] === "true"]);
const healths = [];
// A JOURNAL's STORE, when a test gives one (`store`): each day's table a map of rows; `failAt`: the row number that
// throws once (a write refused part-way through a batch); `writes`: the store's write calls (a `put` or a `putRows`).
// None: the store throws (nothing kept).
let store = null;
const ctx = {
  log: () => {},
  background: (w, p) => Promise.resolve(p).catch(() => {}),
  optional: (w, f, fb) => Promise.resolve().then(() => (typeof f === "function" ? f() : f)).catch(() => (typeof fb === "function" ? fb() : fb)),
  require: async name => {
    if (name === "fault") return fault;
    if (name === "storage" && store) {
      const row = (n, k, v) => {
        if (++store.puts === store.failAt) throw new Error("refused once");
        (store.rows[n] ??= new Map()).set(k, v);
      };
      return { table: async n => (store.tables[n] ??= { rows: () => [...(store.rows[n] ??= new Map())].map(([key, value]) => ({ key, value })), put: async (k, v) => ((store.writes = (store.writes ?? 0) + 1), row(n, k, v)), putRows: async rows => { store.writes = (store.writes ?? 0) + 1; for (const [k, v] of rows) row(n, k, v); } }) };
    }
    if (name === "auth") return { check: async () => ({ member: "dev" }) };
    if (name === "health") return { report: async item => (healths.push(item), true) };
    if (name === "node") return { glue: { group_steps: () => JSON.stringify(groupSteps) } };
    const p = await part(name, ctx);
    if (p) return p;
    throw new Error(`no ${name}`);
  },
};
const fault = await faultMod.start(ctx);
fault.reportTo(() => {});
const L = await lifeMod.start(ctx);
const tick = () => new Promise(r => setTimeout(r, 0));

// (K8.6 — the account on its tree alone: a REGISTRATION credentials a new account's first device, a WORDS LOGIN opens
// the generations' escrows and writes its credential; neither joins or makes an MLS group. These two tested the MLS-era
// table — "a channel answered absent", "its info" — and failed once it changed; 10-31, rewritten to the table as it is.)
test("only a registration credentials a new account's first device", () => {
  L.transition("account", "a", "login", { fresh: true });
  assert.throws(() => L.transition("account", "a", "walk", { fresh: true }), e => e.kind === "refused");
  assert.equal(L.state("account", "a").s, "CONFIRMING_CHANNEL", "a refused move leaves the state as it was");
  // (Only on a channel answered ABSENT — R1: present or not decided, nothing is made over it.)
  for (const channel of ["present", "unknown", undefined]) assert.throws(() => L.transition("account", "a", "create", { fresh: true, channel }), e => e.kind === "refused", `a channel ${channel}`);
  L.transition("account", "a", "create", { fresh: true, channel: "absent" });
  L.transition("account", "a", "made", {});
  assert.equal(L.state("account", "a").s, "MEMBER");
});

test("a words login never makes an account's first device — it opens the escrows and writes its credential", () => {
  L.transition("account", "b", "login", { fresh: false });
  assert.throws(() => L.transition("account", "b", "create", { fresh: false }), e => e.kind === "refused");
  L.transition("account", "b", "walk", { fresh: false });
  L.transition("account", "b", "join", {});
  L.transition("account", "b", "joined", {});
  assert.equal(L.state("account", "b").s, "MEMBER");
});

test("a move the table does not allow from here is a bug, thrown", () => {
  assert.throws(() => L.transition("account", "c", "joined", {}), e => e.kind === "bug");
  assert.throws(() => L.transition("account", "c", "nonsense", {}), e => e.kind === "bug");
  assert.equal(L.state("account", "c").s, "NONE");
});

test("one health report per move, with its from and to; listeners told; a snapshot of where each stands", async () => {
  healths.length = 0;
  const heard = [];
  L.on("session", (key, to, from) => heard.push(`${key}:${from}>${to}`));
  L.transition("session", "s", "keyless", { why: "keys not held" });
  L.transition("session", "s", "open", {});
  await tick();
  assert.deepEqual(healths.map(h => [h.k, h.to]), [["lifecycle-session", "GUEST>OPEN_KEYLESS"], ["lifecycle-session", "OPEN_KEYLESS>OPEN"]]);
  assert.deepEqual(heard, ["s:GUEST>OPEN_KEYLESS", "s:OPEN_KEYLESS>OPEN"]);
  assert.equal(L.snapshot().session.s, "OPEN");
});

test("a job runs only while its needs hold; paused (once) with why, resumed when they hold again", async () => {
  healths.length = 0;
  let ok = "nobody is logged in";
  let runs = 0;
  const j = L.job("t", { every: 10, needs: async () => ok, run: async () => runs++ });
  await new Promise(r => setTimeout(r, 40));
  assert.equal(runs, 0, "not run while its needs do not hold");
  assert.equal(L.state("job", "t").s, "PAUSED");
  ok = true;
  await new Promise(r => setTimeout(r, 40));
  assert.ok(runs >= 2, `run once its needs hold (${runs} runs)`);
  j.stop();
  const n = runs;
  await new Promise(r => setTimeout(r, 30));
  assert.equal(runs, n, "stopped: never run again");
  const moves = healths.filter(h => h.k === "lifecycle-job").map(h => h.to);
  assert.deepEqual(moves, ["IDLE>STOPPED"], "runs, pauses and resumes are quiet (the visit's snapshot has them); a stop is reported");
});

test("become moves only on a change", async () => {
  healths.length = 0;
  L.become("group", "x", "held");
  L.become("group", "x", "held");
  L.become("group", "x", "not-held", {});
  await tick();
  assert.deepEqual(healths.map(h => h.to), ["UNKNOWN>HELD", "HELD>NOT_HELD"]);
});

test("two ticks at once (a timer and now()) never move the job from a state they did not see", async () => {
  healths.length = 0;
  let runs = 0;
  const j = L.job("race", { every: 1000, needs: () => new Promise(r => setTimeout(() => r(true), 20)), run: async () => (runs++, new Promise(r => setTimeout(r, 30))) });
  await Promise.all([j.now(), j.now(), j.now()]);
  await new Promise(r => setTimeout(r, 80));
  j.stop();
  assert.ok(runs >= 1);
  assert.equal(healths.filter(h => /bug|refused/.test(h.k)).length, 0);
});

test("progress is the lifecycle's: one process each, how it ended kept, a failure until it is put away", async () => {
  let told = 0;
  const was = globalThis.dispatchEvent;
  globalThis.dispatchEvent = e => (e.type === "craftworks:progress" && (told += 1), true);
  const of = id => L.procs().find(p => p.id === id);
  try {
    L.transition("account", "p", "login", {});
    assert.match(of("account|p").text, /1 of 4/);
    L.transition("account", "p", "walk", { channel: "present", info: true });
    assert.match(of("account|p").text, /2 of 4/, "the next stage replaces it");
    L.transition("delete", "x", "request", { what: "a post" });
    assert.match(of("delete|x").text, /Deleting a post/);
    L.transition("delete", "x", "gone", {});
    assert.equal(of("delete|x").s, "done");
    // DELETING: what it is told of stays off the move's detail (reported, journaled); two of one place at once are two.
    const did = "did:craftec:HqTG4rvUb9kXbD2emuW5cZfUeWL7FPQc3QTC8TGkfMbZ";
    let release;
    const first = L.deleting("item", `${did}/t0aaaaaaaa1`, tell => (tell({ title: "Boat" }), new Promise(r => (release = r))), "hidden");
    await L.deleting("item", `${did}/t0aaaaaaaa2`, async tell => tell({ title: "Sail" }), "hidden");
    release();
    await first;
    const dels = L.procs().filter(p => p.machine === "delete" && p.about);
    assert.deepEqual(dels.map(p => [p.s, p.about.title, p.detail.title]).sort(), [["done", "Boat", undefined], ["done", "Sail", undefined]]);
    await assert.rejects(L.deleting("item", `${did}/t0aaaaaaaa3`, async () => { throw new Error("only its author removes it"); }, "hidden"), /only its author/);
    assert.deepEqual(L.procs().filter(p => p.s === "failed").map(p => p.why), ["only its author removes it"]);
    L.putAway(L.procs().filter(p => p.s === "failed").map(p => p.id));
    L.transition("account", "p", "join", {});
    L.transition("account", "p", "joined", { epoch: 1 });
    assert.match(of("account|p").text, /4 of 4/);
    L.transition("account", "p", "loaded", {});
    assert.equal(of("account|p").s, "doing", "loaded again within its last stage: still under way, never done in those words");
    assert.equal(of("account|p").s, "doing", "its last stage is still under way");
    // A SAVE of the person's: its rows kept for the words, through its end; a background one is no process shown.
    L.transition("save", "t#1", "owe", { user: true, what: "t", rows: [{ key: "k", title: "Boat" }] });
    L.transition("save", "t#1", "refuse", { user: true, what: "t", why: "no answer" });
    assert.deepEqual([of("save|t#1").s, of("save|t#1").why, of("save|t#1").detail.rows[0].title], ["failed", "no answer", "Boat"]);
    L.transition("save", "t#2", "owe", { user: false, what: "t" });
    L.transition("save", "t#2", "refuse", { user: false, what: "t", why: "no answer" });
    assert.equal(of("save|t#2"), undefined);
    for (let i = 0; i < 60; i++) L.transition("save", `d#${i}`, "owe", { user: true, what: "t", rows: [] }), L.transition("save", `d#${i}`, "held", {});
    assert.ok(L.procs().length < 50, "the finished ones are not kept without end");
    assert.equal(of("save|t#1").s, "failed", "a failure stays");
    L.putAway(["save|t#1"]);
    assert.equal(of("save|t#1"), undefined);
    // A machine with no progress (a space's membership) says nothing.
    const n = told;
    L.transition("group", "s", "held", {});
    assert.equal(told, n);
  } finally {
    globalThis.dispatchEvent = was;
  }
});

test("a report never names a space asked to join", async () => {
  healths.length = 0;
  L.transition("join", "s-named", "ask", { s: "5a5a5a", name: "Private Club" });
  await new Promise(r => setTimeout(r, 20));
  assert.equal(healths.length, 1);
  assert.equal(healths[0].d.s, "5a5a5a");
  assert.doesNotMatch(JSON.stringify(healths), /Private Club/);
});

// A REQUEST TO JOIN never hangs (owner 10-17): asked; then CANCELLED by the asker, REJECTED by one who may invite, or
// MEMBER (let in — or in by a code, the open door, a level — entered by itself). Every move reported, keyed by the space.
test("a request ends: asked, then cancelled, rejected or in — every move reported", async () => {
  const from = healths.length;
  L.transition("join", "s-cancel", "ask", { s: "5a5a5a" });
  L.transition("join", "s-cancel", "cancelled", {});
  L.transition("join", "s-reject", "ask", {});
  L.transition("join", "s-reject", "rejected", { why: "not now" });
  L.transition("join", "s-in", "ask", {});
  L.transition("join", "s-in", "joined", { why: "told" });
  // In by a code with no request first: straight to MEMBER.
  L.transition("join", "s-code", "joined", { why: "code" });
  await tick();
  assert.deepEqual(healths.slice(from).map(h => [h.s, h.to]), [
    ["s-cancel", "NONE>REQUESTED"],
    ["s-cancel", "REQUESTED>CANCELLED"],
    ["s-reject", "NONE>REQUESTED"],
    ["s-reject", "REQUESTED>REJECTED"],
    ["s-in", "NONE>REQUESTED"],
    ["s-in", "REQUESTED>MEMBER"],
    ["s-code", "NONE>MEMBER"],
  ]);
  // A request after its end is a new one.
  assert.equal(L.transition("join", "s-reject", "ask", {}), "REQUESTED");
  // The retired deciders' machine is gone: a move on it is a bug, never silent.
  assert.throws(() => L.transition("member", "q:x", "admit", {}), e => e.kind === "bug");
});

// A GROUP's STEP (a commit, a join — 10-14: an epoch moved twice and nothing said by what): kept and reported, the
// state unchanged; a routine step kept only (not reported); a step the table does not list is a bug, never silent.
test("a group's commit is a step: reported, the state kept; routine steps quiet", async () => {
  const g = "5a".repeat(32);
  const from = healths.length;
  L.transition("group", g, "held", { e: 4 });
  assert.equal(L.transition("group", g, "commit", { space: g, from: 4, to: 5, intent: "add" }), "HELD");
  L.transition("group", g, "log-open-written", { space: g, epoch: 5 });
  await tick();
  assert.deepEqual(healths.slice(from).map(h => [h.k, h.to]), [["lifecycle-group", "UNKNOWN>HELD"], ["lifecycle-group", "HELD>HELD"]]);
  assert.match(healths.at(-1).why, /^commit:/);
  assert.throws(() => L.transition("group", g, "made-up-step", {}), e => e.kind === "bug");
});

test("the group's steps are the one list's: the node's names known, an unknown one refused as a bug", () => {
  assert.ok(groupSteps.length > 40, `read ${groupSteps.length} steps`);
  for (const [name] of groupSteps) assert.ok(L.MACHINES.group.events[name], `${name} in the table`);
  assert.ok(L.MACHINES.group.quiet.includes("keys-in-step") && !L.MACHINES.group.quiet.includes("keys-reconciled"));
  L.transition("group", "s", "out-plan", { by: "node" });
  assert.throws(() => L.transition("group", "s", "follow-plan", {}), e => e.kind === "bug", "the old prefixed names are gone");
});

test("a step repeated with the same reason is recorded once — another step between or not; a move, or another reason, again", async () => {
  const seen = [];
  L.on("group", (key, to, from, event, d) => key === "once" && seen.push(`${event}:${d.why}`));
  L.transition("group", "once", "keys-short", { why: "not whole" });
  L.transition("group", "once", "keys-short", { why: "not whole" });
  L.transition("group", "once", "keys-short", { why: "still not whole" });
  L.transition("group", "once", "keys-in-step", { why: "placed" });
  L.transition("group", "once", "keys-short", { why: "still not whole" });
  L.transition("group", "once", "held", {});
  L.transition("group", "once", "keys-short", { why: "still not whole" });
  await tick();
  assert.deepEqual(seen, ["keys-short:not whole", "keys-short:still not whole", "keys-in-step:placed", "held:undefined", "keys-short:still not whole"]);
});

// 11-05, v457 (the owner's page): one space's key check said three steps each pass — keys-unmapped, keys-refused,
// keys-waiting — the same each time, for >10 minutes; each followed a DIFFERENT step, so a rule keyed by the key's last
// step alone recorded all three every pass (the day's journal at step 237 in ~25 minutes).
test("a check's steps said each pass, unchanged, are recorded once", async () => {
  const seen = [];
  L.on("group", (key, to, from, event) => key === "pass" && seen.push(event));
  for (let pass = 0; pass < 5; pass++) {
    L.transition("group", "pass", "keys-unmapped", { why: "2nH8C5sc: no member on its card yet" });
    L.transition("group", "pass", "keys-refused", { why: "a tree's root signed by did:craftec:HLt27" });
    L.transition("group", "pass", "keys-waiting", { why: "3 operation(s) wait" });
  }
  await tick();
  assert.deepEqual(seen, ["keys-unmapped", "keys-refused", "keys-waiting"]);
});

test("a journal line is logged once per change (logOnce)", () => {
  assert.equal(L.logOnce("t", "k", "a"), true);
  assert.equal(L.logOnce("t", "k", "a"), false);
  assert.equal(L.logOnce("t", "k", "b"), true);
  assert.equal(L.logOnce("t", "other", "b"), true, "per key");
});

// EARLIER BUILDS ON A NODE (FOUNDATION §3, B1–B6) — a MODEL TEST: seeded random sequences of every event the walks send,
// over the real table; after each, what moved is checked against the invariants, restated here from the document.
test("the build machine holds B1–B6, B8, B9 over random sequences", () => {
  let seed = 0x1031;
  // (The generator's HIGH bits: its low ones repeat in short cycles, and some event-and-detail pairs never came up.)
  const rnd = n => ((seed = (seed * 1103515245 + 12345) >>> 0) >>> 16) % n;
  const DIDS = ["did:a", "did:b", "did:c"];
  // THE ORACLE's OWN RECORD of each build's accounts, from the moves it made — never the machine's detail (10-31: a step
  // replaced it, and a test reading it could not see B1 broken).
  const truth = new Map();
  const MOVES = new Set(["lists", "cannot-say", "silent", "kept", "absent", "revived", "retired", "unregistered"]);
  const acc = (key, st) => (["LISTS", "UNREGISTERED", "RETIRED"].includes(st.s) ? truth.get(key) ?? null : null);
  const names = (key, st, did) => Array.isArray(acc(key, st)) && acc(key, st).includes(did);
  const says = (key, st) => Array.isArray(acc(key, st));
  let moved = 0;
  let taken = 0;
  for (let run = 0; run < 300; run++) {
    const key = `b${run}`;
    for (let i = 0; i < 40; i++) {
      const before = L.state("build", key);
      const did = rnd(4) === 0 ? null : DIDS[rnd(3)];
      const accounts = rnd(3) === 0 ? null : DIDS.filter(() => rnd(2));
      const ev = rnd(7) === 0 ? "take" : ["lists", "cannot-say", "silent", "kept", "absent", "pin", "revive", "revived", "retired", "sweep", "unregistered"][rnd(11)];
      const d = { did, accounts, archived: !!rnd(3), inUse: !rnd(4), kept: !!rnd(4), gather: !!rnd(2), movedFrom: !rnd(3), newer: rnd(3) ? null : "bNEWER" };
      let ok = true;
      try {
        L.transition("build", key, ev, d);
      } catch {
        ok = false;
      }
      if (!ok) continue;
      moved += 1;
      if (ev === "take") taken += 1;
      if (MOVES.has(ev)) truth.set(key, ["lists", "kept", "retired", "unregistered"].includes(ev) ? d.accounts : null);
      // B1: a PIN only to one that cannot say whom it holds, or names the account.
      if (ev === "pin") assert.ok(!says(key, before) || names(key, before, did), `PIN to ${before.s} ${JSON.stringify(truth.get(key))} for ${did}`);
      // B6: the retirement walk's PIN only to the build moved from, or one naming the account.
      if (ev === "pin" && d.gather) assert.ok(d.movedFrom || names(key, before, did), `the retirement walk asked ${before.s} for ${did}`);
      // B5, B1, B6: registered again only archived, only for an account it may hold, the retirement walk only naming it.
      if (ev === "revive") {
        assert.ok(d.archived, "revived without its code archived");
        assert.ok(!says(key, before) || names(key, before, did), `revived for ${did} though it names others`);
        if (d.gather) assert.ok(names(key, before, did), "the retirement walk revived one not naming the account");
      }
      // B3, B4, B5, B2: swept only archived, not in use, kept here, and never a silent (or unknown) one.
      if (ev === "sweep") {
        assert.ok(d.archived && !d.inUse && d.kept, `swept with ${JSON.stringify(d)}`);
        assert.ok(["LISTS", "CANNOT_SAY", "RETIRED"].includes(before.s), `swept from ${before.s}`);
        // B9: never one naming the account logged in (`did`) that this login did not retire.
        assert.ok(before.s === "RETIRED" || !names(key, before, did), `swept ${before.s} ${JSON.stringify(truth.get(key))} naming ${did}`);
      }
      // B8: the member taken from a build only when no newer build names the account.
      if (ev === "take") assert.ok(!d.newer, "the member taken though a newer build names the account");
    }
  }
  assert.ok(moved > 1000, `the sequences moved the machine (${moved} moves)`);
  assert.ok(taken > 20, `the member taken in the sequences (${taken} times)`);
});

// B8, B9 (11-06, v458, the owner's first login): the member is taken only from the newest build naming the account, and
// the sweep leaves a build naming the account logged in that the login did not retire. (The random sequences above
// rarely sit in LISTS long enough to sweep one: each case here once, with its control.)
test("B8: no member taken where a newer build names the account; B9: no sweep of a build naming the account, not retired", () => {
  const ok = { archived: true, inUse: false, kept: true };
  L.transition("build", "guard-b8", "lists", { accounts: ["did:a"] });
  assert.throws(() => L.transition("build", "guard-b8", "take", { did: "did:a", newer: "kNEWER" }), /a newer build .* names the account/);
  L.transition("build", "guard-b8", "take", { did: "did:a", newer: null });
  L.transition("build", "guard-b9", "lists", { accounts: ["did:a"] });
  assert.throws(() => L.transition("build", "guard-b9", "sweep", { ...ok, did: "did:a" }), /holds the account logged in here and this login did not retire it/);
  L.transition("build", "guard-b9", "sweep", { ...ok, did: "did:b" }); // (another account's login: B2 keeps its list)
  L.transition("build", "guard-b9r", "lists", { accounts: ["did:a"] });
  L.transition("build", "guard-b9r", "retired", { accounts: ["did:a"] });
  L.transition("build", "guard-b9r", "sweep", { ...ok, did: "did:a" }); // (retired by this login: swept)
  L.transition("build", "guard-b9n", "lists", { accounts: ["did:a"] });
  L.transition("build", "guard-b9n", "sweep", ok); // (no account named — a words login's, an owed sweep: as before)
});

// A STEP KEEPS WHAT ITS STATE SAYS (10-31, k91): a build that lists [a], asked a PIN for a (a step), still refuses a PIN
// for b — the step's own detail never replaces the build's account list.
test("a step never replaces what a build's state says (B1 after a step)", () => {
  L.transition("build", "step-keeps", "lists", { accounts: ["did:a"] });
  L.transition("build", "step-keeps", "pin", { did: "did:a" });
  assert.throws(() => L.transition("build", "step-keeps", "pin", { did: "did:b" }), /names other accounts/);
  assert.deepEqual(L.state("build", "step-keeps").detail.accounts, ["did:a"]);
});

// A MOVE NOT KEPT YET IS NEVER DROPPED (10-31, gate: a refused journal write dropped a login's retirement): with nothing
// to write to (no storage here), the move stays owed — `keepNow` says so, every time.
test("a journal write that fails keeps the moves owed", async () => {
  L.transition("build", "owed", "lists", { accounts: ["did:a"] });
  assert.equal(await L.keepNow(), false, "not kept: owed");
  assert.equal(await L.keepNow(), false, "still owed, not dropped");
});

test("a batch written again after a failure part-way puts each move once", async () => {
  // (The moves the tests before left owed — their store threw — kept first, into a store of their own.)
  store = { tables: {}, rows: {}, puts: 0, failAt: 0 };
  assert.equal(await L.keepNow(), true, "control: the backlog kept");
  store = { tables: {}, rows: {}, puts: 0, failAt: 2 };
  for (const k of ["p1", "p2", "p3"]) L.transition("build", k, "lists", { accounts: ["did:" + k] });
  // (The first put lands, the second is refused: the batch owed — then written again by the next flush, all three kept.)
  assert.equal(await L.keepNow(), false, "refused part-way: owed, not dropped");
  assert.equal(await L.keepNow(), true, "the next flush keeps it");
  const rows = Object.values(store.rows).flatMap(m => [...m.values()].map(v => JSON.parse(v))).filter(v => ["p1", "p2", "p3"].includes(v.key));
  assert.deepEqual(rows.map(v => v.key).sort(), ["p1", "p2", "p3"], "each move once — never the first twice");
  store = null;
});

// A BATCH IN FLIGHT IS NOT KEPT YET (12-12, gate on d547f8c: the retry timer took B's backlog — its login's `retired`
// among it — out of `pending`; the unlock's `keepNow` flushed only the moves after it, saw `pending` empty and said
// kept; the login reloaded the page and the backlog was never written). `keepNow` says kept only once every batch
// taken before it is written. (Before the fix: true while the first batch's put still hung — the retirement missing.)
test("keepNow never says kept while an earlier batch is still being written", async () => {
  store = { tables: {}, rows: {}, puts: 0, failAt: 0 };
  assert.equal(await L.keepNow(), true, "control: the backlog kept");
  let release;
  const gate = new Promise(r => (release = r));
  const real = ctx.require;
  let held = true;
  // (The store's first put of the retirement hangs until released: the batch is in flight.)
  ctx.require = async name => {
    const m = await real(name);
    if (name !== "storage") return m;
    return { table: async n => { const t = await m.table(n); return { ...t, put: async (k, v) => { if (held && JSON.parse(v).key === "inflight-retired") await gate; return t.put(k, v); } }; } };
  };
  try {
    L.transition("build", "inflight-retired", "lists", { accounts: ["did:x"] });
    const first = L.keepNow(); // takes the batch with the retirement — in flight, its put hanging
    await tick();
    L.transition("build", "inflight-after", "lists", { accounts: ["did:y"] });
    const second = L.keepNow();
    const said = await Promise.race([second, new Promise(r => setTimeout(() => r("still waiting"), 200))]);
    const kept = () => Object.values(store.rows).flatMap(m => [...m.values()].map(v => JSON.parse(v).key));
    assert.ok(said !== true || kept().includes("inflight-retired"), `said kept (${said}) with the retirement not written: ${kept().filter(k => k.startsWith("inflight"))}`);
    held = false;
    release();
    assert.equal(await first, true);
    assert.equal(await second, true, "once the batch before it is written: kept");
    assert.deepEqual(kept().filter(k => k.startsWith("inflight")).sort(), ["inflight-after", "inflight-retired"], "both written");
  } finally {
    ctx.require = real;
    store = null;
  }
});

// ACROSS PAGES (the journal's own rule, `keep`): a step the journal already holds — written by an earlier page, other
// steps of the same key after it — is not written again by this one.
test("the journal does not write again a step an earlier page recorded, whatever steps followed it", async () => {
  store = { tables: {}, rows: {}, puts: 0, failAt: 0 };
  assert.equal(await L.keepNow(), true, "control: the backlog kept");
  const now = Date.now();
  const day = `moves-${new Date(now).toISOString().slice(0, 10).replace(/-/g, "")}`;
  const k = "earlier-page";
  const steps = [["keys-unmapped", "no member on its card yet"], ["keys-refused", "a root signed by another"], ["keys-waiting", "3 operation(s) wait"]];
  store.rows[day] = new Map(steps.map(([event, why], i) => [`${(now - 1000 + i).toString(36)}-prior${i}`, JSON.stringify({ m: "group", key: k, from: "UNKNOWN", to: "UNKNOWN", event, why, at: now - 1000 + i })]));
  for (const [event, why] of steps) L.transition("group", k, event, { why });
  L.transition("group", k, "keys-waiting", { why: "2 operation(s) wait" });
  assert.equal(await L.keepNow(), true);
  const mine = [...store.rows[day].values()].map(v => JSON.parse(v)).filter(v => v.key === k && v.device !== undefined);
  assert.deepEqual(mine.map(v => `${v.event}:${v.why}`), ["keys-waiting:2 operation(s) wait"], "only the changed step written");
  store = null;
});

// A LOGIN's OWED MOVES ARE ONE WRITE (12-23, gate on 67d5390: B's 167 owed moves were 167 writes, one step each — 63 s,
// past the unlock's 60 s bound; the page reloaded with its retirement unwritten). The control (67d5390's lifecycle.js:
// a `put` a move) makes 167.
test("a login's 167 owed moves go to the journal as one write, every one kept", async () => {
  store = { tables: {}, rows: {}, puts: 0, failAt: 0 };
  assert.equal(await L.keepNow(), true, "control: the backlog kept");
  store = { tables: {}, rows: {}, puts: 0, failAt: 0, writes: 0 };
  for (let i = 0; i < 166; i++) L.transition("build", `login-${i}`, "absent", { accounts: null });
  L.transition("build", "login-own", "lists", { accounts: ["did:b"] });
  assert.equal(await L.keepNow(), true);
  const kept = Object.values(store.rows).flatMap(m => [...m.values()].map(v => JSON.parse(v).key)).filter(k => k.startsWith("login-"));
  console.log(`journal writes for 167 owed moves: ${store.writes}`);
  assert.equal(kept.length, 167, "every move kept");
  assert.equal(store.writes, 1, `one write (${store.writes})`);
  store = null;
});

// A PAGE LOADED AGAIN does not record again a move into the state THIS DEVICE recorded the key in, by the same event
// (12-23: each load moved the node's 159 absent builds UNKNOWN → ABSENT, written again every time); another device's
// move is its own, and a move into another state is new. The control (67d5390's) writes all three again.
test("a move this device recorded already — same event, same state — is not written again; another device's is", async () => {
  store = { tables: {}, rows: {}, puts: 0, failAt: 0 };
  assert.equal(await L.keepNow(), true, "control: the backlog kept");
  const now = Date.now();
  const day = `moves-${new Date(now).toISOString().slice(0, 10).replace(/-/g, "")}`;
  const prior = [["again-mine", "dev"], ["again-other", "other-device"], ["again-moved", "dev"]];
  store.rows[day] = new Map(prior.map(([key, device], i) => [`${(now - 1000 + i).toString(36)}-again${i}`, JSON.stringify({ m: "build", key, from: "UNKNOWN", to: "ABSENT", event: "absent", at: now - 1000 + i, device })]));
  L.transition("build", "again-mine", "absent", { accounts: null });
  L.transition("build", "again-other", "absent", { accounts: null });
  L.transition("build", "again-moved", "lists", { accounts: ["did:z"] });
  assert.equal(await L.keepNow(), true);
  const mine = [...store.rows[day].values()].map(v => JSON.parse(v)).filter(v => v.key.startsWith("again-") && v.device === "dev" && v.at >= now);
  assert.deepEqual(mine.map(v => `${v.key}:${v.event}`).sort(), ["again-moved:lists", "again-other:absent"], "only the moves not recorded by this device written");
  store = null;
});

// ACROSS A LOGIN's RELOAD (12-25, the owner's: 60 s behind an accepted PIN, asking whether the moves were kept): what is
// owed, in flight or not, rides in the frame's name; the page after it writes it — for that account alone, once.
test("a login's owed moves are carried over its reload, taken by that account's session only, and the name emptied", async () => {
  const page = async () => lifeMod.start(ctx);
  store = { tables: {}, rows: {}, puts: 0, failAt: 0 };
  globalThis.name = "";
  const before = await page();
  assert.equal(before.cameFromLogin, false);
  before.transition("build", "carried-1", "lists", { accounts: ["did:a"] });
  before.carry();
  assert.equal(globalThis.name, "", "nobody logged in: nothing named");
  before.transition("session", "me", "open", { did: "did:a" });
  before.afterReload("build", "looked-1", "seek", { why: "looked for 1 key(s)" });
  before.carry();
  const name = globalThis.name;
  const kept = () => Object.values(store.rows).flatMap(m => [...m.values()].map(v => JSON.parse(v).key)).filter(k => k === "carried-1").length;
  const other = await page(), looked = [], others = [];
  const hear = (l, to) => l.on("build", (key, _to, _from, event, d) => event === "seek" && to.push(`${key} ${d.why}`));
  hear(other, others);
  assert.equal(globalThis.name, "", "read once");
  assert.equal(other.cameFromLogin, true);
  other.transition("session", "me", "open", { did: "did:b" });
  await other.keepNow();
  assert.equal(kept(), 0, "another account's session never takes them");
  globalThis.name = name;
  const after_ = await page();
  hear(after_, looked);
  after_.transition("session", "me", "open", { did: "did:a" });
  assert.equal(await after_.keepNow(), true);
  assert.equal(kept(), 1, "written by the page after the reload");
  await new Promise(r => setTimeout(r));
  assert.deepEqual([looked, others], [["looked-1 looked for 1 key(s)"], []], "what the login left to say: a move of the page after it, that account's");
  await before.keepNow();
  store = null;
});

// A `hidden` job ticks by a worker's clock; by the page's own where the browser gives none (refused, or it failed to load).
test("a hidden job goes on where the browser gives no worker", async () => {
  const was = [globalThis.Worker, URL.createObjectURL];
  URL.createObjectURL = () => "blob:x";
  try {
    for (const [what, make] of [["refused", () => { throw new Error("SecurityError"); }], ["failed", w => setTimeout(() => w.onerror?.({}), 5)]]) {
      globalThis.Worker = class { constructor() { make(this); } terminate() {} };
      let n = 0;
      const L = await lifeMod.start(ctx);
      const j = L.job(`hidden ${what}`, { every: 10, hidden: true, run: async () => void (n += 1) });
      await new Promise(r => setTimeout(r, 120));
      j.stop();
      const at = n;
      assert.ok(at >= 3, `${what}: it went on (${at} runs)`);
      await new Promise(r => setTimeout(r, 40));
      assert.equal(n, at, "stopped for good");
    }
  } finally {
    [globalThis.Worker, URL.createObjectURL] = was;
  }
});

// THE FILE ENDS when its tests have: a job's interval and the journal's retry are a page's timers, alive as long as the
// page (10-31: `node --test` never exited, its tests long passed). Their result stands as the exit status.
after(() => setTimeout(() => (failures.length && console.error(`${failures.length} failed: ${failures.join("; ")}`), process.exit(failures.length ? 1 : (process.exitCode ?? 0))), 0));
