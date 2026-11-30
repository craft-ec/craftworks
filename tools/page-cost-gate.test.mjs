// THE PAGE's COST GATE (FOUNDATION §3 R7's page analogue of `delegate/src/cost_gate_tests.rs`, run by build.sh): the
// page's REAL door (`node.js`), identity lanes (`identity.js`), access, storage, directory and lifecycle, against a
// FAKE NODE that answers SLOWLY (every GET and every identity request past WAIT.hint) and NOT THERE for every contract
// nobody made — an open page, LIVED IN for MINUTES of the page's clock with no user action: its views' clocks and
// watchers asking what they ask (a member's devices and card again, a writer's page again while the first is open, a
// key check saying its step each pass). It FAILS on:
//   1. ONE ASK TWICE: an identical ask (a GET of one contract, one identity request) sent while the same is in flight;
//   2. NO READ "IN CASE": a GET of a contract no listing or card mark names (here: an unmarked card's devices
//      contract), or a LISTED contract answered NOT THERE asked again while its listing (the card) is unchanged;
//   3. ONCE PER CHANGE: a table's readers told of a change when a read answered the same, or a journal row written
//      for a step repeated with unchanged inputs;
//   4. IDLE COSTS NOTHING: identity (delegate) requests — and GETs — after the first minute, with nothing changing.
//   5. A KEY ASKED ONCE IS HELD (the OWNER-SHAPED page: 4 spaces of 12 tables, 3 generations each and a handed-over
//      history with a gap, the account's tables and its day journal): over 10 idle minutes of `craftworks:keys` events
//      with nothing changed, history answers handed again, the files' re-key walk — identity asks after the first idle
//      minute, by kind and by table: 0. And held is not stale: a NEW generation held moves the tables' writes onto it.
// Each prints its count. Each has a NEGATIVE CONTROL — the same page with one rule taken out (a mutant copy of the
// package) — which must fail exactly that assertion: a gate that cannot fail is no gate.
//   node --test tools/page-cost-gate.test.mjs
// (`GATE_MINUTES`: how long the page is lived in — default 10.)
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const MINUTES = Number(process.env.GATE_MINUTES ?? 10);
const GET_MS = 4000; // past WAIT.hint (1.5 s): a reader shown "as held" asks again while the first is open
const IDENTITY_MS = 5000; // the identity delegate parked on its network work: its answers late
const OWNER_IDENTITY_MS = 500; // the owner's shape: ~300 asks to open it, 4 at a time (`LANE_LIMIT`)
const pkg = n => new URL(`../packages/${n}.js`, import.meta.url);
const src = n => readFileSync(pkg(n), "utf8");

// MUTANTS (the negative controls): a package's source with ONE rule taken out — the rule's text must be there, so a
// control can never go stale silently (the source moved on and the mutation changed nothing).
const tmp = mkdtempSync(join(tmpdir(), "page-cost-gate-"));
process.on("exit", () => rmSync(tmp, { recursive: true, force: true }));
let mutants = 0;
function mutant(name, from, to) {
  const s = src(name);
  assert.ok(s.includes(from), `the control's rule is no longer in packages/${name}.js: ${from}`);
  const f = join(tmp, `${name}-${++mutants}.mjs`);
  writeFileSync(f, s.replace(from, to));
  return pathToFileURL(f).href;
}

globalThis.location = { protocol: "http:", host: "node", hostname: "node" };
globalThis.addEventListener ??= () => {};
globalThis.dispatchEvent ??= () => true;
globalThis.CustomEvent ??= class CustomEvent {
  constructor(type, init) {
    this.type = type;
    this.detail = init?.detail;
  }
};
globalThis.sessionStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {} };

// THE GROUP's STEPS as the one list says them (`rules/src/steps.rs`), as tools/lifecycle.test.mjs reads them.
const stepsRs = readFileSync(new URL("../rules/src/steps.rs", import.meta.url), "utf8");
const stepConsts = Object.fromEntries([...stepsRs.matchAll(/pub const ([A-Z_]+): &str = "([a-z-]+)";/g)].map(m => [m[1], m[2]]));
const groupSteps = [...stepsRs.matchAll(/\(("?[A-Za-z_-]+"?), (true|false)\)/g)].map(m => [m[1].startsWith('"') ? m[1].slice(1, -1) : stepConsts[m[1]], m[2] === "true"]);

const enc = new TextEncoder();
const dec = new TextDecoder();
const hexOf = b => [...b].map(x => x.toString(16).padStart(2, "0")).join("");
const bytesOf = h => new Uint8Array(String(h).match(/../g)?.map(x => parseInt(x, 16)) ?? []);

// THE OWNER's SHAPE (11-25, v459: 4 spaces on BeeKEM, a dozen tables each, several generations per space, one with 68
// MLS epochs of history handed over): generations numbered as the tree numbers them (2^24 and up), a space's older
// MLS epochs handed over as its history, one epoch of it nobody holds (a history gap: "no key for epoch …").
const GEN = 2 ** 24;
const OWNER = {
  spaces: ["S1", "S2", "S3", "S4"],
  spaceTables: ["board", "acts", "pub-posts", "pub-media", "files", "messages", "keys-history", "card", "tables", "pins", "journal", "keypacks"],
  accountTables: ["board", "acts", "files", "messages", "keys-history", "tables", "pins", "keypacks", "spaces", "moves-20261106"],
  generations: [GEN + 1, GEN + 2, GEN + 3],
  history: [3, 5, 6], // MLS epochs handed over (kept to read)
  gap: 4, // sealed with, held by nobody
  gapTables: ["board", "messages"],
};
const KIND = { frames_table_key_at: "the key of “…”", frames_table_key: "the key of “…”", frames_epoch_hold: "keeping a generation's key to read", frames_epoch_keep: "keeping an earlier epoch's key", frames_decide: "the node deciding", frames_sign: "signing", frames_grant: "asking for “…”" };
// (Which page path sends an ask — by what it asks: the newest key is `sealNewest`'s walk and an open's, a numbered
// epoch's is `epochKeys` (an open's settle, `rekey` on every keys event), a table's own key is `access.key`.)
const PATH = { frames_table_key_at: a => (a[1] === -1 ? "storage sealNewest/open: keyAt(-1)" : "storage epochKeys (settle/rekey): keyAt(epoch)"), frames_table_key: () => "access.key (open/reopen)", frames_epoch_hold: () => "epochHold (members/conversation keepHistory)" };

// ONE OPEN PAGE on a fresh fake node. `mods`: which copy of each package (a mutant for a control). `owner`: the owner's
// shape opened too, then lived in idle (assertion 5); `newGeneration`: a generation held mid-idle (held, not stale).
async function livePage(mods = {}, { owner = false, newGeneration = false, write = false } = {}) {
  // THE PAGE's EVENTS (the owner's shape: `craftworks:keys` is what walks its tables): a real bus; otherwise none.
  if (owner) {
    const bus = new EventTarget();
    globalThis.addEventListener = bus.addEventListener.bind(bus);
    globalThis.dispatchEvent = e => bus.dispatchEvent(e);
  } else {
    globalThis.addEventListener = () => {};
    globalThis.dispatchEvent = () => true;
  }
  // NAMES ↔ IDS: every contract a 32-byte id, named for the report.
  const names = new Map(); // hex → label
  const ids = new Map(); // label → bytes
  const reg = label => {
    if (!ids.has(label)) {
      const b = new Uint8Array(32);
      b.set(enc.encode(String(ids.size + 1).padStart(6, "0")));
      ids.set(label, b);
      names.set(hexOf(b), label);
    }
    return ids.get(label);
  };
  const nameOf = h => names.get(h) ?? h;
  const labelOf = b => nameOf(hexOf(b));

  // THE NETWORK: what is MADE (a GET answers it; any other: NOT THERE).
  const made = new Map(); // hex → { tail } | {}
  const tailId = (ownerHex, label) => hexOf(reg(`tail ${nameOf(ownerHex)} ${label}`));
  const card = (who, rows) => made.set(tailId(hexOf(reg(`data ${who}`)), "card"), { tail: { rows, seq: 1, pending: 0 } });
  const cred = who => hexOf(reg(`cred ${who}`));
  for (const who of ["ME", "A", "B", "C"]) made.set(hexOf(reg(`log ${who}`)), {});
  // A: marked, its devices contract made. B: NOT marked (its card names its devices), none made. C: marked, but its
  // devices contract was never made (the 11-05 listing-before-make). ME: unmarked; this page puts its devices (a login).
  card("A", [{ key: "nodes", value: JSON.stringify([cred("A")]) }, { key: "devices", value: "1" }]);
  card("B", [{ key: "nodes", value: JSON.stringify([cred("B")]) }]);
  card("C", [{ key: "nodes", value: JSON.stringify([cred("C")]) }, { key: "devices", value: "1" }]);
  card("ME", [{ key: "nodes", value: JSON.stringify([cred("ME")]) }]);
  made.set(hexOf(reg("devices A")), {});
  // A writer's public table the page reads by pages (named to it: its name is the listing).
  made.set(tailId(hexOf(reg("data A")), "notes"), { tail: { rows: [{ key: "n1", value: "x" }], seq: 1, pending: 0 } });
  // WHAT A LISTING OR MARK NAMES (the reads allowed): the key logs, the cards, the named table, the devices contracts
  // the cards' marks list (A, C) and the one this page puts (ME). Never B's.
  const listed = new Set(["log ME", "log A", "log B", "log C", "tail data ME card", "tail data A card", "tail data B card", "tail data C card", "tail data A notes", "devices A", "devices C", "devices ME"]);

  // THE COUNTS.
  const c = { gets: [], twice: [], unlisted: [], absentAgain: [], identity: [], told: 0, journalRepeats: [], journalPuts: 0 };
  // THE DELEGATE's KEYS (the owner's shape): per space label ("" the account's) the epochs it holds, and the one marked
  // to write with.
  const holds = new Map(); // space → Map(epoch → secret label)
  const writing = new Map(); // space → epoch
  const marksOnDecide = new Map(); // space → the epoch its node's round marks when its page asks `Decide { why: write }`
  const heldIn = sp => holds.get(sp) ?? (holds.set(sp, new Map()), holds.get(sp));
  const tkey = (sp, e, table) => hexOf(enc.encode(`${sp}/${e}/${table}`));
  // A space tail's epochs (what its rows are sealed with) and what this page gave the core for each.
  const sealedWith = new Map(); // tail hex → [epoch]
  const given = new Set(); // `${tail hex}|${epoch}`
  const inFlight = new Map(); // ask → n
  const absentUnder = new Map(); // devices contract → the card state it was answered NOT THERE under
  const cardState = who => JSON.stringify(made.get(tailId(hexOf(reg(`data ${who}`)), "card"))?.tail?.rows ?? null);
  const minute = () => Math.floor(Date.now() / 60000) - Math.floor(T0 / 60000);

  // THE CORE (the page's wasm): framing as JSON, what the node answered held as the real core holds it.
  const views = new Map(); // hex → a tail's view
  const held = new Set(); // hex: a contract whose state the core holds
  const keyed = new Set(); // hex: a tail whose page epoch key the core holds
  const frame = o => enc.encode(JSON.stringify(o));
  let asks = 0;
  const delegate = (call, args) => {
    const n = ++asks;
    const plain = args.map(a => (a instanceof Uint8Array ? `@${labelOf(a)}` : typeof a === "bigint" ? String(a) : a));
    return [n, [frame({ op: "delegate", call, n, args: plain })]];
  };
  const coreMethods = {
    identity_key: () => "1d".repeat(16),
    take: u8 => {
      const s = dec.decode(u8);
      const said = JSON.parse(s);
      if (said.kind === "tail") views.set(said.id, said);
      if (said.kind === "got") held.add(said.id);
      return s;
    },
    frames_follow: id => [0, [frame({ op: "get", id: hexOf(id) })]],
    frames_get: id => [0, [frame({ op: "get", id: hexOf(id) })]],
    devices_put: (_c, _i, did) => {
      const idBytes = reg(`devices ${labelOf(did)}`);
      return { id: hexOf(idBytes), idBytes, frames: [frame({ op: "put", id: hexOf(idBytes) })] };
    },
    idlog_keys: (_c, did) => ({ data: hexOf(reg(`data ${labelOf(did)}`)) }),
    tail_open: (_code, owner, label) => tailId(hexOf(owner), label),
    tail_get: id => [0, [frame({ op: "get", id: hexOf(id), tail: true })]],
    tail_view: id => {
      const h = hexOf(id);
      const v = views.get(h);
      // (A sealed space tail: its epochs asked until each was GIVEN — a key, or none: the real core then answers.)
      if (v?.kind === "tail-keys") {
        const left = (sealedWith.get(h) ?? []).filter(e => !given.has(`${h}|${e}`));
        return JSON.stringify(left.length ? { kind: "tail-keys", id: h, epochs: left } : { kind: "tail", id: h, tail: made.get(h)?.tail ?? { rows: [], seq: 1, pending: 0 } });
      }
      return JSON.stringify(v ?? { kind: "get-failed", id: h });
    },
    tail_page: id => JSON.stringify(keyed.has(hexOf(id)) ? { kind: "tail-page", rows: [], next: null } : { kind: "tail-keys", id: hexOf(id), epochs: [7] }),
    tail_epoch_key: (id, e, key) => (given.add(`${hexOf(id)}|${e}`), key?.length && keyed.add(hexOf(id))),
    tail_raw: () => [],
    tail_root_log: () => [],
    tail_pending: () => 0,
    tail_next: () => 2,
    account_devices_step: (_d, _i, _did, creds, marked, asked) => JSON.stringify(marked && !asked ? { readDevices: true } : { devices: (creds ?? []).map(hexOf), unread: creds ? null : "their card not read" }),
    account_devices_ever: () => [],
  };
  class CraftworksCore {
    constructor() {
      return new Proxy(this, { get: (_t, k) => (k === "then" ? undefined : coreMethods[k] ?? (k.startsWith("frames_") ? (...a) => delegate(k, a) : () => undefined)) });
    }
    static idlog_id = (_code, did) => reg(`log ${labelOf(did)}`);
    static id_name = () => "name";
  }
  const glue = new Proxy(
    {
      default: async () => {},
      CraftworksCore,
      hex_of: hexOf,
      space_table_key: (sp, table) => tkey(labelOf(sp), "space", table),
      blind_name: (_k, app) => `b-${app}`,
      bytes_of: bytesOf,
      did_bytes: did => reg(String(did).replace("did:craftec:", "did ")),
      did_of: b => labelOf(b).replace("did ", "did:craftec:"),
      group_steps: () => JSON.stringify(groupSteps),
      ws_url: () => "ws://node",
    },
    { get: (t, k) => (k === "then" ? undefined : t[k] ?? (() => undefined)) },
  );
  // (A DID's label is `did X`; its key log, data key and devices contract name X.)
  for (const who of ["ME", "A", "B", "C"]) names.set(hexOf(reg(`did ${who}`)), `${who}`);

  // THE NODE: a socket whose every answer comes late.
  let socket = null;
  const reply = said => socket?.onmessage?.({ data: frame(said).buffer });
  function handle(f) {
    const m = JSON.parse(dec.decode(f));
    if (m.op === "put") {
      made.set(m.id, made.get(m.id) ?? {});
      return void setTimeout(() => reply({ kind: "put", key: m.id }), GET_MS);
    }
    const ask = m.op === "get" ? `GET ${nameOf(m.id)}` : `identity ${m.call} ${JSON.stringify(m.args, (k, v) => (v instanceof Uint8Array ? labelOf(v) : typeof v === "bigint" ? String(v) : v))}`;
    if (inFlight.get(ask)) c.twice.push(ask);
    inFlight.set(ask, (inFlight.get(ask) ?? 0) + 1);
    const done = () => inFlight.set(ask, inFlight.get(ask) - 1);
    if (m.op === "get") {
      const name = nameOf(m.id);
      c.gets.push({ name, minute: minute() });
      if (!listed.has(name)) c.unlisted.push(name);
      if (name.startsWith("devices ")) {
        const who = name.slice(8);
        if (absentUnder.has(name) && absentUnder.get(name) === cardState(who) && !made.has(m.id)) c.absentAgain.push(name);
      }
      return void setTimeout(() => {
        done();
        const x = made.get(m.id);
        if (!x && name.startsWith("devices ")) absentUnder.set(name, cardState(name.slice(8)));
        const sealed = sealedWith.get(m.id)?.filter(e => !given.has(`${m.id}|${e}`));
        reply(!x ? { kind: "get-failed", id: m.id } : sealed?.length ? { kind: "tail-keys", id: m.id, epochs: sealed } : x.tail ? { kind: "tail", id: m.id, tail: x.tail } : { kind: "got", id: m.id });
      }, GET_MS);
    }
    if (m.op === "delegate") {
      const a = m.args ?? [];
      const sp = String(a[2] ?? "@").slice(1);
      c.identity.push({ call: m.call, minute: minute(), at: Date.now(), table: m.call.startsWith("frames_table_key") ? `${sp ? `${sp} ` : ""}${a[0]}` : m.call === "frames_epoch_hold" ? `${sp || "account"} epoch ${a[0]}` : null, path: PATH[m.call]?.(a) ?? m.call });
      let answer = m.call === "frames_grant" ? { granted: true } : m.call === "frames_table_key" ? { tableKey: "7t".repeat(16) } : {};
      if (m.call === "frames_table_key_at") {
        if (!owner || a[0] === "notes") answer = { tableKey: "7k".repeat(16), epoch: 7 };
        else {
          const h = heldIn(sp);
          // (The newest: the NODE's mark only — none marked, none to write with: never the newest held, G2c 3a.)
          const e = a[1] === -1 ? (writing.get(sp) ?? null) : a[1];
          answer = e != null && h.has(e) ? { tableKey: tkey(sp, e, a[0]), epoch: e } : { refused: `no key for epoch ${a[1]}` };
        }
      }
      if (m.call === "frames_epoch_hold" || m.call === "frames_epoch_keep") (heldIn(String(a[2]).slice(1)).set(a[0], a[1]), (answer = { held: true }));
      // (THE MARK IS THE NODE's — G2c 3a: set by its rounds, `nodeMarks`; a page's `Decide` answered as of the last.)
      // (The round it runs — in the request, after its answer — marks `marksOnDecide` for a write: the next request sees it.)
      if (m.call === "frames_decide") {
        const at = String(a[0]).slice(1);
        answer = { decided: { seq: 0, placed: true, writing: writing.get(at) ?? null, why: "", wanted: [] } };
        if (a[2] === true && marksOnDecide.has(at)) writing.set(at, marksOnDecide.get(at));
      }
      return void setTimeout(() => (done(), reply({ kind: "identity", answers: [{ id: m.n, answer }] })), m.n ? (owner ? OWNER_IDENTITY_MS : IDENTITY_MS) : 0);
    }
  }
  const flat = (f, out = []) => (f instanceof Uint8Array ? out.push(f) : Array.isArray(f) ? f.forEach(x => flat(x, out)) : null, out);
  globalThis.WebSocket = class {
    constructor() {
      socket = this;
      queueMicrotask(() => this.onopen?.());
    }
    send(f) {
      for (const one of flat(f)) handle(one);
    }
    close() {}
  };

  // THE PAGE's OTHER PARTS, as stand-ins: the account (this DID, logged in), its spaces (none open), its index.
  const ME = "did:craftec:ME";
  const journal = new Map(); // table → Map(row → value)
  const journalSeen = new Set();
  const journalTable = name => {
    const rows = journal.get(name) ?? (journal.set(name, new Map()), journal.get(name));
    return {
      rows: () => [...rows].map(([key, value]) => ({ key, value })),
      settled: Promise.resolve(),
      put: async (k, v) => {
        c.journalPuts += 1;
        const x = JSON.parse(v);
        const same = JSON.stringify([x.m, x.key, x.event, x.why ?? "", x.from, x.to]);
        if (x.from === x.to && journalSeen.has(same)) c.journalRepeats.push(`${x.m} ${x.key} ${x.event}`);
        journalSeen.add(same);
        rows.set(k, v);
      },
    };
  };
  const load = async (name, url) => (await import(url ?? pkg(name).href)).start(ctx);
  const started = new Map();
  let identity = null;
  const ctx = {
    params: new URLSearchParams(),
    uses: [],
    log: () => {},
    failed: () => {},
    say: e => String(e?.message ?? e),
    background: (w, p) => Promise.resolve(p).catch(() => {}),
    optional: (w, f, fb) => Promise.resolve().then(() => (typeof f === "function" ? f() : f)).catch(() => (typeof fb === "function" ? fb() : fb)),
    total: (w, fb, f) => f,
    least: states => states[0],
    cache: (m, k, f) => {
      if (!m.has(k)) {
        const p = Promise.resolve().then(f);
        m.set(k, p);
        p.catch(() => m.get(k) === p && m.delete(k));
      }
      return m.get(k);
    },
    require: name => {
      if (!started.has(name)) started.set(name, make(name));
      return started.get(name);
    },
  };
  const anything = new Proxy({}, { get: (t, k) => (k === "then" ? undefined : () => undefined) });
  async function make(name) {
    if (["fault", "node", "access", "directory", "lifecycle"].includes(name)) return load(name, mods[name]);
    if (name === "identity") return (identity = await load("identity", mods.identity));
    if (name === "storage") {
      const s = await load("storage", mods.storage);
      return { ...s, table: n => (String(n).startsWith("moves-") ? Promise.resolve(journalTable(n)) : s.table(n)) };
    }
    if (name === "core-glue") return glue;
    if (name === "auth") {
      const id = await ctx.require("identity");
      return { identity: id, check: Object.assign(async () => ({ did: ME, didBytes: glue.did_bytes(ME), member: "dev0" }), { strict: async () => ({ did: ME, didBytes: glue.did_bytes(ME), member: "dev0" }) }) };
    }
    if (name === "space") return { tables: { catalog: "catalog", members: "members", channel: "channel" }, tableOf: (_sp, n) => n, shared: s => !!s?.id, account: Object.assign(async () => null, { strict: async () => null }), mine: Object.assign(async () => [], { strict: async () => [] }) };
    if (name === "index") return { health: async () => true, OPEN: "open", spacePointers: Object.assign(async () => [], { strict: async () => [] }), watchSpace: async () => {}, spacePoint: async () => {} };
    if (name === "feed-glue") return { default: async () => {}, merge_feeds: () => [] };
    if (name === "blocks") return { fetch: async () => {} };
    if (name === "keys") return { ready: async () => null, onChange: () => {}, mustWrite: async () => {} };
    if (name.endsWith("-wasm")) return new Uint8Array(0);
    return anything;
  }

  // THE PAGE's CLOCK: the node's answers, the door's backoff, the views' clocks and the journal's flush all run on it.
  mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: Date.parse("2026-11-06T09:00:00Z") });
  const realNow = performance.now.bind(performance);
  performance.now = () => Date.now();
  const T0 = Date.now();
  const flush = async () => {
    for (let i = 0; i < 8; i++) await new Promise(r => setImmediate(r));
  };
  const run = async ms => {
    for (let t = 0; t < ms; t += 100) (mock.timers.tick(100), await flush());
  };
  // (Waited on with the clock running: every answer comes on it. At most 10 minutes of it.)
  const until = async p => {
    let done = false;
    const q = Promise.resolve(p).finally(() => (done = true));
    for (let t = 0; !done && t < 600000; t += 100) (mock.timers.tick(100), await flush());
    assert.ok(done, "the page's setup never finished on its clock");
    return q;
  };
  try {
    const [fault, directory, storage, life] = await until(Promise.all(["fault", "directory", "storage", "lifecycle"].map(n => ctx.require(n))));
    fault.reportTo(() => {});
    // A LOGIN on this page: its device's credential put into the account's devices contract (made here: read).
    await until(identity.addDevices(glue.did_bytes(ME), [bytesOf(cred("ME"))]));
    // THE WATCHED: the card A's member check follows, and the writer's table read by pages.
    const people = ["did:craftec:A", "did:craftec:B", "did:craftec:C", ME];
    const cardA = await until(directory.publicOf(people[0], "card"));
    cardA.onChange(() => (c.told += 1));
    const notesT = await until(storage.publicTail("notes", hexOf(reg("data A")), { unlisted: true }));
    // AN OPEN PAGE, NO USER ACTION: every second a writer's page asked (a late view re-asking); every 3 s each member's
    // devices read again (a member check's fresh read), the account's own devices (the keys' ready), the card A read
    // fresh (a key check), and a group's key check saying its step.
    let tick = 0;
    const step = groupSteps.find(([, quiet]) => quiet)?.[0] ?? groupSteps[0][0];
    const timer = setInterval(() => {
      tick += 1;
      ctx.background("page", notesT.page({ lo: "n", hi: "o", limit: 50 }));
      if (tick % 3) return;
      for (const d of people) ctx.background("page", directory.devices(d, true));
      ctx.background("page", directory.devicesRead(glue.did_bytes(ME)));
      ctx.background("page", directory.devicesEver(people[0]));
      ctx.background("page", cardA.reread());
      life.transition("group", "space-1", step, { why: "waiting on the tree" });
    }, 1000);
    if (!owner) {
      await run(MINUTES * 60000);
      clearInterval(timer);
      await run(2 * IDENTITY_MS);
      return { c, minutes: MINUTES, passes: Math.floor(tick / 3) };
    }
    // THE OWNER's SHAPE OPENED: its spaces' generations and history handed to the identity as the page's members and
    // conversation hand them (`members.keepGenerations`: each held; the newest marked by the NODE; `keepHistory`),
    // then every table opened through the storage (each space's by its writer, sealed with every generation and, for
    // some, the history gap).
    const did = s => reg(`space ${s}`);
    const secret = (s, e) => reg(`secret ${s ?? "account"} ${e}`);
    const keysEvent = detail => dispatchEvent(new CustomEvent("craftworks:keys", detail ? { detail } : undefined));
    const handHistory = s =>
      Promise.all([...OWNER.generations, ...OWNER.history].map(e => identity.epochHold(e, secret(s, e), s ? did(s) : undefined))).then(() => keysEvent(s ? { space: hexOf(did(s)) } : null));
    await until(Promise.all([null, ...OWNER.spaces].map(handHistory)));
    // (THE NODE marks each one's newest — its rounds, `decide::keep_generations`; the page sends no mark, G2c 3a.)
    const nodeMarks = (e, s) => writing.set(s ? labelOf(did(s)) : "", e);
    for (const s of [null, ...OWNER.spaces]) nodeMarks(OWNER.generations.at(-1), s);
    const opened = [];
    for (const s of OWNER.spaces) {
      const spObj = { id: hexOf(did(s)), idBytes: did(s), name: s, tables: {} };
      const w = hexOf(reg(`writer ${s}`));
      for (const t of OWNER.spaceTables) {
        for (const label of [t, `b-${t}`]) {
          const id = tailId(w, label);
          made.set(id, { tail: { rows: [], seq: 1, pending: 0 } });
          sealedWith.set(id, [...OWNER.generations, ...OWNER.history, ...(OWNER.gapTables.includes(t) ? [OWNER.gap] : [])]);
        }
        opened.push(storage.log(t, w, { space: spObj }));
      }
    }
    const me = hexOf(reg("data ME"));
    for (const t of OWNER.accountTables) {
      for (const label of [t, `b-${t}`]) {
        const id = tailId(me, label);
        made.set(id, { tail: { rows: [], seq: 1, pending: 0 } });
        sealedWith.set(id, [...OWNER.generations]);
      }
      opened.push(storage.log(t, me));
    }
    const tables = await until(Promise.all(opened.map(p => p.catch(e => ({ failed: e?.message ?? String(e) })))));
    await run(60000);
    // A WRITE WITH NO GENERATION TO WRITE WITH (G2c 3a): S1's mark CLEARED by its node (its round found one out), the
    // page told (`keysMoved`, as `absorb` does) and its tables sealing with none; its node's round marks GEN+3 on the
    // page's `Decide { why: write }`. Then one write to S1's acts: what it asked, and what it sealed with.
    // `write: "moved"` (live k85-two, 11-29): the mark STANDS at GEN+3 while this page's own tree reaches GEN+4 (its key
    // change — one put out holds GEN+3); its node marks GEN+4 once asked. The write must ask, and seal with GEN+4.
    if (write) {
      const s1 = labelOf(did("S1"));
      const t = tables.find(x => x?.spaceId && hexOf(x.spaceId) === hexOf(did("S1")) && x.app === "acts") ?? tables.find(x => x?.spaceId && hexOf(x.spaceId) === hexOf(did("S1")));
      if (write === "removed") {
        // (G2c 3b, k88-join-kick: the space's group REMOVED here — put out — and its node's mark cleared.)
        writing.delete(s1);
        identity.keysMoved(hexOf(did("S1")));
        await until(storage.sealNewest());
        life.become("group", hexOf(did("S1")), "removed", { why: "put out (test)" });
      } else if (write === "moved") {
        // (A first write: whatever the setup's holds left unasked, asked — then the page's own key change.)
        await until(t.put("w0", "v").catch(() => null));
        await until(identity.epochHold(GEN + 4, secret("S1", GEN + 4), did("S1")).then(() => keysEvent({ space: hexOf(did("S1")) })));
        await until(storage.sealNewest());
        marksOnDecide.set(s1, GEN + 4);
      } else {
        writing.delete(s1);
        identity.keysMoved(hexOf(did("S1")));
        await until(storage.sealNewest());
        marksOnDecide.set(s1, GEN + 3);
      }
      const before = t.sealing?.epoch;
      const n0 = c.identity.length;
      const r = await until(t.put("w1", "v").then(() => "written", e => String(e?.message ?? e)));
      const asked = c.identity.slice(n0).map(x => x.call);
      clearInterval(timer);
      return { before, after: t.sealing?.epoch, asked, said: r };
    }
    // IDLE: nothing changes. What the page does meanwhile (what fires on an owner's open page): a keys event every
    // minute (members, keys, auth, upkeep say one after their calls), each space's history answered again every 5
    // minutes (`conversation.keepHistory`: its every epoch handed again, then a keys event), the files' re-key walk
    // every 2 minutes (`file-keys` → `storage.sealNewest()`).
    const T1 = Date.now();
    let n = 0;
    const idle = setInterval(() => {
      n += 1;
      keysEvent();
      if (n % 2 === 0) ctx.background("owner", storage.sealNewest());
      if (n % 5 === 0) for (const s of OWNER.spaces) ctx.background("owner", handHistory(s));
      // HELD, NOT STALE: a new generation of S1 (the tree reached it — `members.keepGenerations`: held; the NODE marks it
      // to write with, its decision absorbed — `keysMoved` — and a keys event).
      if (newGeneration && n === 4)
        ctx.background("owner", identity.epochHold(GEN + 4, secret("S1", GEN + 4), did("S1")).then(() => (nodeMarks(GEN + 4, "S1"), identity.keysMoved(hexOf(did("S1"))))).then(() => keysEvent({ space: hexOf(did("S1")) })));
    }, 60000);
    await run(MINUTES * 60000);
    clearInterval(idle);
    clearInterval(timer);
    await run(10000);
    const writesWith = Object.fromEntries(OWNER.spaces.map(s => [s, [...new Set(tables.filter(t => t?.spaceId && hexOf(t.spaceId) === hexOf(did(s))).map(t => t.sealing?.epoch))]]));
    return { c, minutes: MINUTES, passes: Math.floor(tick / 3), T1, idleMinutes: n, opened: tables.filter(t => !t?.failed).length, failed: tables.filter(t => t?.failed).map(t => t.failed).slice(0, 3), writesWith };
  } finally {
    performance.now = realNow;
    mock.timers.reset();
  }
}

// THE ASSERTIONS, each with its count printed (`say`: the line), each a function of one page's counts.
const perMinute = (xs, n) => Array.from({ length: n + 1 }, (_, m) => xs.filter(x => x.minute === m).length);
const CHECKS = {
  "one ask twice": r => ({ n: r.c.twice.length, what: [...new Set(r.c.twice)].slice(0, 4) }),
  "no read in case": r => ({ n: r.c.unlisted.length + r.c.absentAgain.length, what: [...new Set([...r.c.unlisted.map(x => `unlisted ${x}`), ...r.c.absentAgain.map(x => `absent again ${x}`)])].slice(0, 4) }),
  "once per change": r => ({ n: r.c.told + r.c.journalRepeats.length, what: [`told on the same ${r.c.told}`, `journal repeats ${r.c.journalRepeats.length}`, ...new Set(r.c.journalRepeats)].slice(0, 4) }),
  "idle costs nothing": r => {
    const ids = perMinute(r.c.identity, r.minutes);
    const gets = perMinute(r.c.gets, r.minutes);
    return { n: ids.slice(1).reduce((a, b) => a + b, 0) + gets.slice(1).reduce((a, b) => a + b, 0), what: [`identity a minute ${ids.join(",")}`, `GETs a minute ${gets.join(",")}`] };
  },
};
const say = (tag, name, x) => console.log(`${tag} ${name}: ${x.n} ${JSON.stringify(x.what)}`);

test(`the open page, idle ${MINUTES} minutes against a slow node: every assertion at zero`, async () => {
  const r = await livePage();
  console.log(`GATE totals: ${r.c.gets.length} GET(s), ${r.c.identity.length} identity request(s), ${r.c.journalPuts} journal row(s), ${r.passes} pass(es) of the page's clock`);
  console.log(`GATE reads: ${r.c.gets.map(g => g.name).join(", ")}; identity: ${r.c.identity.map(x => x.call).join(", ")}`);
  assert.ok(r.passes >= MINUTES * 19, "the page's clock ran");
  const bad = [];
  for (const [name, f] of Object.entries(CHECKS)) {
    const x = f(r);
    say("GATE", name, x);
    if (x.n) bad.push(name);
  }
  assert.deepEqual(bad, [], "the page's cost gate");
});

// A WRITE ASKS THE NODE, AND SENDS NO MARK (G2c phase 3a, FOUNDATION "ONE PICTURE, ONE DECIDER"): a write to a table
// with no generation to write with (its space's mark cleared by its node) asks its node ONE `Decide { why: write }` —
// never `EpochWrite`, never a tree of its own — and seals with the generation the node then marks. CONTROL: the build
// before (7d583da's storage.js and identity.js, `WRITE_OLD_DIR`, else `git show`): it asks its own tree
// (`members.readyToWrite`), the node is never asked, and the write is refused with no generation.
const oldCopy = name => {
  const dir = process.env.WRITE_OLD_DIR;
  const text = dir ? readFileSync(join(dir, `${name}.js`), "utf8") : execFileSync("git", ["show", `7d583da:packages/${name}.js`], { cwd: new URL("..", import.meta.url).pathname, encoding: "utf8" });
  const f = join(tmp, `old-${name}.mjs`);
  writeFileSync(f, text);
  return pathToFileURL(f).href;
};
test("a write with no generation to write with asks its node once and seals with the node's mark", async () => {
  const r = await livePage({}, { owner: true, write: true });
  const decides = r.asked.filter(x => x === "frames_decide").length;
  console.log(`GATE write asks: ${JSON.stringify(r.asked)}; sealed with ${r.before} → ${r.after}; the write: ${r.said.slice(0, 120)}`);
  assert.equal(r.before, -1, "the mark cleared: nothing to write with before the write");
  assert.equal(decides, 1, "one Decide");
  assert.ok(!r.asked.includes("frames_epoch_write"), "no mark sent by the page");
  assert.equal(r.after, GEN + 3, "sealed with the generation the node marked");
  assert.doesNotMatch(r.said, /no generation to write with/);
});
// A WRITE AFTER THIS PAGE's OWN KEY CHANGE ASKS ITS NODE FIRST (live k85-two on fx/fy, 11-29: fy took fx out of the
// account's tree and its next write sealed with the generation fx held — the node's mark from before its key change).
// CONTROL: the same page without the trigger (`identity.unasked` taken out of the write path) seals with the old one.
test("a write after this page's tree reached a new generation asks its node, and seals with what it marks", async () => {
  const r = await livePage({}, { owner: true, write: "moved" });
  console.log(`GATE write after a key change here: ${JSON.stringify(r.asked)}; sealed with ${r.before} → ${r.after}`);
  assert.equal(r.before, GEN + 3, "the mark before: the generation one put out holds");
  assert.equal(r.asked.filter(x => x === "frames_decide").length, 1, "one Decide");
  assert.equal(r.after, GEN + 4, "sealed with the generation the node marked once asked");
});
// A WRITE TO A SPACE THIS ACCOUNT WAS PUT OUT OF is refused AT ONCE, naming that, and asks its node nothing (G2c 3b,
// k88-join-kick on fy, 12-01: B kicked waited 120 s on "unmandated" before its refusal). CONTROL: storage.js without
// the rule asks the node and waits its whole bound.
test("a write to a space this account was put out of is refused at once, asking its node nothing", async () => {
  const r = await livePage({}, { owner: true, write: "removed" });
  console.log(`GATE write after removal: ${JSON.stringify(r.asked)}; the write: ${r.said.slice(0, 140)}`);
  assert.match(r.said, /not a member of its space any more/);
  assert.ok(!r.asked.includes("frames_decide"), "its node not asked");
});
test("control — no such rule: the write to a space put out of asks its node", async () => {
  const storage = mutant("storage", 'if (t.sealing?.space && (await ctx.require("lifecycle")).state("group", spaceKey(t.sealing.space))?.s === "REMOVED")', "if (false)");
  const r = await livePage({ storage }, { owner: true, write: "removed" });
  console.log(`CONTROL write after removal, no rule: ${JSON.stringify(r.asked)}; the write: ${r.said.slice(0, 140)}`);
  assert.ok(r.asked.includes("frames_decide"), "the control fires: its node asked");
});
test("control — no trigger: the write after a key change seals with the mark from before", async () => {
  const storage = mutant("storage", "t.sealing.epoch === -1 || auth.identity.unasked(t.sealing.space ?? undefined)", "t.sealing.epoch === -1");
  const r = await livePage({ storage }, { owner: true, write: "moved" });
  console.log(`CONTROL write after a key change, no trigger: ${JSON.stringify(r.asked)}; sealed with ${r.before} → ${r.after}`);
  assert.equal(r.after, GEN + 3, "the control fires: sealed with the generation one put out holds");
});
test("control — the build before: the write never asks its node, and is refused", async () => {
  const r = await livePage({ storage: oldCopy("storage"), identity: oldCopy("identity") }, { owner: true, write: true });
  console.log(`CONTROL write asks (7d583da): ${JSON.stringify(r.asked)}; sealed with ${r.before} → ${r.after}; the write: ${r.said.slice(0, 160)}`);
  assert.ok(!r.asked.includes("frames_decide"), "the old page asks no Decide");
  assert.equal(r.after, -1, "the control fires: nothing sealed — its own tree was asked");
});

// THE DEVICES CONTRACT HAS ONE READER (`directory.devicesRead`): the page above drives it; every other package reaches
// an account's devices through it — a package calling `readDevices` itself reads around the mark (11-06: `keys`'
// `devicesNow` and the account tree's check did, every check). Control: the check finds such a call in a source given.
const READERS = /\bidentity\.readDevices\s*\(/g;
const aroundTheMark = text => (text.match(READERS) ?? []).length;
test("an account's devices contract is read only through directory.devicesRead", async () => {
  const { readdirSync } = await import("node:fs");
  const dir = new URL("../packages/", import.meta.url);
  const bad = readdirSync(dir).filter(f => f.endsWith(".js") && f !== "directory.js" && aroundTheMark(readFileSync(new URL(f, dir), "utf8")));
  const own = aroundTheMark(src("directory"));
  console.log(`GATE devices read around the mark: ${bad.length} package(s) ${JSON.stringify(bad)}; directory's own readers: ${own}`);
  assert.deepEqual(bad, []);
  assert.equal(own, 1, "directory reads it in one place: devicesRead");
  const control = aroundTheMark("if (!(await auth.identity.readDevices(didB))) return null;");
  console.log(`CONTROL devices read around the mark (a pre-11-06 keys.js line): ${control}`);
  assert.equal(control, 1, "the control did not fire");
});

// THE DEVICES CONTRACT HAS ONE MAKER (`directory.devicesPut`): it writes the card's `devices` mark after every make —
// the mark every reader reads the contract by. A package writing it itself makes it unmarked (11-06, remove-control-bk:
// `keys`' credential write, the card marked only by a publish that waited on the device's place — a reloaded device read
// its devices from a card naming none, keyless for good; and identity's words change and removal put theirs directly).
// So: no package but directory calls `identity.addDevices` / `identity.putDevices`, and identity itself puts the
// contract only inside `addDevices` (its words change and removal are handed the door). Controls: pre-fix lines found.
const MAKERS = /\bidentity\.(addDevices|putDevices)\s*\(/g;
const unmarkedMakes = text => (text.match(MAKERS) ?? []).length;
const IDENTITY_PUTS = /\bawait putDevices\s*\(/g;
const identityPuts = text => (text.match(IDENTITY_PUTS) ?? []).length;
test("an account's devices contract is made only through directory.devicesPut", async () => {
  const { readdirSync } = await import("node:fs");
  const dir = new URL("../packages/", import.meta.url);
  const bad = readdirSync(dir).filter(f => f.endsWith(".js") && f !== "directory.js" && unmarkedMakes(readFileSync(new URL(f, dir), "utf8")));
  const own = unmarkedMakes(src("directory"));
  const inIdentity = identityPuts(src("identity"));
  console.log(`GATE devices made around the mark: ${bad.length} package(s) ${JSON.stringify(bad)}; directory's own makers: ${own}; identity's own puts: ${inIdentity}`);
  assert.deepEqual(bad, []);
  assert.equal(own, 2, "directory makes it in one place: devicesPut (credentials, or a prepared put)");
  assert.equal(inIdentity, 1, "identity puts it only inside addDevices: its words change and removal go through the door handed them");
  assert.match(src("directory"), /async function devicesPut\([\s\S]{0,700}t\.put\("devices", "1"\)/, "devicesPut marks the card after the make");
  const control = unmarkedMakes("    await auth.identity.addDevices(did, [cred]);");
  const controlIdentity = identityPuts("    await put(c.log, \"the account's key log\");\n    await putDevices(did, c.devices);\n    await putDevices(did, core.devices_put(devicesCode, idlogCode, did, creds));");
  console.log(`CONTROL devices made around the mark (a pre-fix keys.js line): ${control}; identity puts (pre-fix changeWords + addDevices): ${controlIdentity}`);
  assert.equal(control, 1, "the control did not fire");
  assert.notEqual(controlIdentity, 1, "the identity control did not fire");
});

// THE NEGATIVE CONTROLS: one rule out, its assertion must fire (and print its count).
const CONTROLS = [
  // (These two with the identity's key holder out too: since 11-26 it answers a key asked again — the page's repeat no
  // longer reaches the delegate — so either rule alone out costs nothing the node sees. Both out: the 11-05/11-25 cost.)
  ["one ask twice", "storage: a page already asked joins the one in flight (and identity's key holder)", { storage: () => mutant("storage", "if (pagesAsked.has(k)) return pagesAsked.get(k);", ""), identity: () => mutant("identity", "if (h && h.era === at) return h.p;", "") }],
  ["no read in case", "directory: the devices contract read without the card's mark", { directory: () => mutant("directory", "const marked = !!c?.hasDevices || made > 0;", "const marked = true;") }],
  ["no read in case", "directory: a marked contract answered NOT THERE asked again under the same card", { directory: () => mutant("directory", "devicesAbsent.get(k) !== under && ", "") }],
  ["once per change", "storage: a read answering the same tells its readers", { storage: () => mutant("storage", "if (same) return;", "") }],
  ["once per change", "lifecycle: a step repeated with the same reason journaled again", { lifecycle: () => mutant("lifecycle", 'if (steps.get(event) === String(why ?? "")) return true;', "") }],
  ["idle costs nothing", "storage: a page's epoch key not kept by the core (and identity's key holder)", { storage: () => mutant("storage", "core.tail_epoch_key(bytes(idHex), e, k.key ? bytes(k.key) : new Uint8Array(0), false);", ""), identity: () => mutant("identity", "if (h && h.era === at) return h.p;", "") }],
];
for (const [check, what, mods] of CONTROLS)
  test(`control — ${what}: "${check}" fires`, async () => {
    const r = await livePage(Object.fromEntries(Object.entries(mods).map(([k, f]) => [k, f()])));
    const x = CHECKS[check](r);
    say("CONTROL", `${check} (${what})`, x);
    assert.ok(x.n > 0, `the control did not fire: "${check}" stayed at 0 with ${what}`);
  });

// 5. A KEY ASKED ONCE IS HELD — the OWNER's SHAPE, idle: identity asks after its first idle minute, by kind, by the page
// path that sent them and by table (the threshold: 0); and HELD, NOT STALE: a new generation held mid-idle moves its
// space's tables' writes onto it. Controls: the holder made to ask always, the hand-over made to send again, the holder
// made never to let go.
const countBy = (xs, f) => Object.fromEntries([...xs.reduce((m, x) => m.set(f(x), (m.get(f(x)) ?? 0) + 1), new Map())].sort((a, b) => b[1] - a[1]));
const OWNER_IDLE = r => {
  const xs = r.c.identity.filter(x => x.at >= r.T1 + 60000);
  const perMinute = Array.from({ length: r.idleMinutes + 1 }, (_, m) => r.c.identity.filter(x => x.at >= r.T1 + m * 60000 && x.at < r.T1 + (m + 1) * 60000).length);
  const byTable = Object.fromEntries(Object.entries(countBy(xs, x => x.table ?? x.call)).slice(0, 12));
  return { n: xs.length, what: { perMinute, byKind: countBy(xs, x => KIND[x.call] ?? x.call), byPath: countBy(xs, x => x.path), byTable } };
};
const OWNER_FRESH = r => {
  const wrong = Object.entries(r.writesWith).filter(([s, es]) => es.length !== 1 || es[0] !== (s === "S1" ? GEN + 4 : GEN + 3));
  return { n: wrong.length, what: r.writesWith };
};
const sayOwner = (tag, name, x) => console.log(`${tag} ${name}: ${x.n} ${JSON.stringify(x.what)}`);
test(`the OWNER-shaped page, idle ${MINUTES} minutes: a key asked once is held — identity asks after the first idle minute 0`, async () => {
  const r = await livePage({}, { owner: true });
  const setup = r.c.identity.filter(x => x.at < r.T1);
  console.log(`GATE owner shape: ${r.opened} table(s) opened (${r.failed.length} failed ${JSON.stringify(r.failed)}); ${setup.length} identity ask(s) to open it ${JSON.stringify(countBy(setup, x => KIND[x.call] ?? x.call))}; ${r.idleMinutes} idle minute(s); writes with ${JSON.stringify(r.writesWith)}`);
  assert.ok(r.opened >= OWNER.spaces.length * OWNER.spaceTables.length + OWNER.accountTables.length, "the owner's tables opened");
  const x = OWNER_IDLE(r);
  sayOwner("GATE", "a key asked once is held (idle identity asks by kind, path, table)", x);
  assert.equal(x.n, 0, "idle identity asks after the first idle minute");
});
test("the OWNER-shaped page: a new generation held is written with (held, not stale)", async () => {
  const r = await livePage({}, { owner: true, newGeneration: true });
  const x = OWNER_FRESH(r);
  sayOwner("GATE", "held, not stale (each space's tables write with)", x);
  assert.equal(x.n, 0, "every space's tables write with its newest generation");
});
const OWNER_CONTROLS = [
  [OWNER_IDLE, "identity: the held key asked again every time", { identity: () => mutant("identity", "if (h && h.era === at) return h.p;", "") }],
  [OWNER_IDLE, "identity: a generation handed again sent again", { identity: () => mutant("identity", "if (h && h.secret === s) return h.p;", "") }],
  [OWNER_FRESH, "identity: a held key never let go when its space moves", { identity: () => mutant("identity", "if (h && h.era === at) return h.p;", "if (h) return h.p;") }, { newGeneration: true }],
];
for (const [check, what, mods, opts = {}] of OWNER_CONTROLS)
  test(`control — ${what}: fires`, async () => {
    const r = await livePage(Object.fromEntries(Object.entries(mods).map(([k, f]) => [k, f()])), { owner: true, ...opts });
    const x = check(r);
    sayOwner("CONTROL", what, x);
    assert.ok(x.n > 0, `the control did not fire: ${what}`);
  });
