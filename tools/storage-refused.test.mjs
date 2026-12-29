// A STEP THE NODE REFUSES, SENT AGAIN (`packages/storage.js` `step`): a node with no peer refuses a page's UPDATE of a
// table only its delegate put (a new space's `files`, made with its salt), until the page has carried it
// (`identity.carryForNode`). The same signed step then goes again: never signed twice, never dropped. 12-25, one private
// node, freenet 0.2.180: a new space's first upload was refused, the next took 33 s (FORK_WAIT, for the step dropped).
// Run with no node and no page:   node --test tools/storage-refused.test.mjs
// `STORAGE_JS`: another copy of the file (the negative control: ca640dbb's — the first three tests fail).
import test, { after } from "node:test";
import { part } from "./parts.mjs";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const load = async p => import(p.startsWith("file:") ? p : pathToFileURL(p).href);
globalThis.addEventListener ??= () => {};
globalThis.dispatchEvent ??= () => true;
globalThis.CustomEvent ??= class CustomEvent {
  constructor(type, init) {
    this.type = type;
    this.detail = init?.detail;
  }
};
globalThis.navigator ??= {};
const faultMod = await load(new URL("../packages/fault.js", import.meta.url).href);
const storageMod = await load(process.env.STORAGE_JS ?? new URL("../packages/storage.js", import.meta.url).href);

const FLUSH_AT = 32; // data::FLUSH_AT
const REFUSED = code => ({ kind: "refused", said: `Refused { said: "the node refused the request", code: "${code}" }` });
let seq = 1;
let resets = 0;
const prepared = () => ({ params: new Uint8Array(0), seq: seq + 1, valueHash: new Uint8Array(0) });
// THE NODE: what happened, in order; a step's frames refused `refusals` times with `code`, then taken.
let did = [];
let refusals = 0;
let code = "operation_error";
let kind = "update";
// ANOTHER WRITER's step taken in this one's place, pushed to this page before its own is answered (once).
let rival = false;
let heard = () => {};
// THE NODE SILENT at the next step: no answer at all (once).
let silent = false;
let opened = null; // the last table opened: its id
const core = new Proxy(
  {
    tail_open: (_code, owner, label) => (opened = `t-${owner}-${label}`),
    tail_view: id => JSON.stringify({ kind: "tail", id, tail: { rows: [], seq } }),
    tail_raw: () => [],
    tail_root_log: () => [],
    tail_root: () => null,
    tail_next: () => seq + 1,
    tail_pending: () => 0,
    tail_prepare: prepared,
    tail_commit: () => ((seq += 1), [kind, [`step ${seq}`]]),
    tail_reset: () => void (resets += 1),
    // (The step asked after, against what this page holds — none given — or the answer's summary, here always a later one's.)
    tail_landed: (_id, at, _hash, summary) => (summary === undefined ? !(rival && at === seq) : null),
  },
  { get: (o, k) => (k === "then" ? undefined : o[k] ?? (() => undefined)) },
);
const anything = new Proxy({}, { get: (o, k) => (k === "then" ? undefined : () => undefined) });
const node = {
  core,
  glue: new Proxy({ CraftworksCore: { id_name: () => "name", flush_at: () => FLUSH_AT, flush_due: n => n >= FLUSH_AT } }, { get: (o, k) => (k === "then" ? undefined : o[k] ?? (() => undefined)) }),
  ask: async (frames, match) => {
    did.push(`sent ${frames[0]}`);
    if (silent) throw ((silent = false), new Error("no answer from the node in 60 s"));
    if (rival) heard({ kind: "tail", id: opened, tail: { rows: [], seq } }), (rival = false);
    const said = refusals > 0 ? (refusals--, REFUSED(code)) : { kind: kind === "put" ? "put" : "updated", key: "name", summary: "00" };
    assert.ok(match(said));
    return said;
  },
  listen: f => void (heard = f),
  WAIT: { hint: 40, show: 80, ask: 1000, answer: 2000 },
  within: (p, ms, dflt = undefined) => Promise.race([p, new Promise(r => setTimeout(r, ms, dflt))]),
  contract: async id => ({ kind: "tail", id, tail: { rows: [], seq }, held: true }),
  onContract: () => () => {},
  changed: () => {},
  dataChanged: () => {},
  bytes: x => (x instanceof Uint8Array ? x : String(x)),
  hex: x => x,
};
const auth = { identity: { sign: async () => (did.push("signed"), { signed: new Uint8Array(1) }), writing: async () => ({}), carryForNode: async () => void did.push("carried") } };
const access = { allowed: async () => true, key: async () => ({ key: "k" }), keyAt: async () => ({ epoch: 0, key: "k" }) };
const ctx = {
  log: () => {},
  failed: (w, e) => console.error(`failed: ${w}: ${e?.message ?? e}`),
  say: e => String(e?.message ?? e),
  background: (w, p) => Promise.resolve(p).catch(() => {}),
  optional: (w, f, fb) => Promise.resolve().then(() => (typeof f === "function" ? f() : f)).catch(() => (typeof fb === "function" ? fb() : fb)),
  total: (w, fb, f) => f,
  least: states => states[0],
  require: async name => {
    const p = await part(name, ctx);
    if (p) return p;
    if (name === "fault") return fault;
    if (name === "node") return node;
    if (name === "access") return access;
    if (name === "auth") return auth;
    if (name === "space") return { tables: { catalog: "catalog", members: "members", channel: "channel" }, account: Object.assign(async () => null, { strict: async () => null }) };
    if (name === "blocks") return { fetch: async () => {}, put: async () => {} };
    if (name === "feed-glue") return { default: async () => {} };
    if (name === "lifecycle") return { on: () => {}, transition: () => {}, state: () => undefined };
    return anything;
  },
};
const fault = await faultMod.start(ctx);
fault.reportTo(() => {});
const storage = await storageMod.start(ctx);

const put = async (label, n, k = "update", c = "operation_error") => {
  const t = await storage.log(label, "owner1");
  await t.settled;
  [did, refusals, kind, code, resets] = [[], n, k, c, 0];
  const e = await t.put("k", "v", false).then(() => null, e => e);
  return { e, did: did.join(", ") };
};

test("an update refused once: the node's writes carried, the same signed step sent again", async () => {
  const r = await put("a", 1);
  assert.equal(r.e, null);
  assert.match(r.did, /^signed, sent (step \d+), carried, sent \1$/);
  assert.equal(resets, 0, "the step was never dropped");
});

test("refused again (the carry under way had listed before the table was made): carried and sent once more", async () => {
  const r = await put("b", 2);
  assert.equal(r.e, null);
  assert.match(r.did, /^signed, sent (step \d+), carried, sent \1, carried, sent \1$/);
});

test("refused each time: the write fails and says so, after three sends", async () => {
  const r = await put("c", 9);
  assert.match(String(r.e?.message), /the write was refused: .*operation_error/);
  assert.match(r.did, /^signed, sent (step \d+)(, carried, sent \1){2}$/);
  assert.equal(resets, 1);
});

test("another refusal, or a table's first PUT: refused at once, as before", async () => {
  for (const [label, k, c] of [["d", "update", "shutdown"], ["e", "put", "operation_error"]]) {
    const r = await put(label, 1, k, c);
    assert.ok(r.e, label);
    assert.match(r.did, /^signed, sent step \d+$/);
  }
});

// (Control: 45ae63c4's storage.js: the page went on as if the step were taken, and the next write was refused as well.)
test("a step the node never answers: the write fails, and what the page holds is dropped and read again", async () => {
  await storage.log("g", "owner1").then(t => t.settled);
  silent = true;
  const r = await put("g", 0);
  assert.match(String(r.e?.message), /no answer from the node/);
  assert.match(r.did, /^signed, sent step \d+$/, "never sent twice by itself");
  assert.equal(resets, 1);
});

// Two writers of one tail at the same step (two devices): the other's kept, and pushed here before this one's answer. The
// page took the answer to its own as "kept", and its row was nowhere. (Control: a87e4397's storage.js fails.)
test("another writer's step pushed in this one's place before the answer: not kept, built again on it", async () => {
  await storage.log("f", "owner1").then(t => t.settled);
  rival = true;
  const r = await put("f", 0);
  assert.equal(r.e, null);
  assert.match(r.did, /^signed, sent step (\d+), signed, sent step \d+$/);
  assert.equal(resets, 1, "what this page held is dropped, and read again");
});

// What the node says of anything but a tail (a bag, a delegate) passes this listener too, and those after it.
test("a push that is not a table's: heard without an error", () => {
  for (const kind of ["bag", "register", "identity"]) heard({ kind, id: "00" });
});

// (A table's quiet flush is a page timer: the file ends with its tests.)
after(() => setTimeout(() => process.exit(process.exitCode ?? 0), 0));
