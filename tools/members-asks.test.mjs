// A SPACE's KEYS ARE ITS NODE's (G2c 3b, FOUNDATION "ONE PICTURE, ONE DECIDER"): entering a space, making one, or
// showing its tree ASKS the node (`identity.decide` — its round for that space run in the request) and writes NO key
// operation, holds no generation, writes no bridge row. Before 3b (e5c00fe) the page merged the operations itself and
// a listed account not placed ENTERED BY ITSELF from its page — its own add and a key change written into its feed,
// beside its node doing the same (phase 2 found the re-entry storm there, members.js:552).
// Run with no node and no page:   node --test tools/members-asks.test.mjs
// `MEMBERS_JS`: another copy of the file to test (the negative control: e5c00fe's — it writes ops and asks no node).
// BeeKEM is a stand-in: A's root places A's member (aa); C is listed and not placed.
import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const load = async p => import(p.startsWith("file:") ? p : pathToFileURL(p).href);
const events = [];
const listeners = new Map();
globalThis.addEventListener = (type, f) => listeners.set(type, [...(listeners.get(type) ?? []), f]);
globalThis.dispatchEvent = e => (events.push(e), true);
globalThis.CustomEvent ??= class CustomEvent {
  constructor(type, init) {
    this.type = type;
    this.detail = init?.detail;
  }
};
const MEMBERS = process.env.MEMBERS_JS ?? new URL("../packages/members.js", import.meta.url).href;

function world() {
  const r = { refresh: async () => {}, roster: () => ["did:A", "did:C"], acts: () => [], whole: () => true, onChange: () => {} };
  const tables = new Map();
  const writes = [];
  const table = name => {
    if (!tables.has(name)) {
      const rows = name === "pub-keyops" ? [{ key: "o/root", value: "root" }] : [];
      tables.set(name, { rows: () => rows, put: async (k, v) => (writes.push([name, k]), rows.push({ key: k, value: v })), settled: Promise.resolve(), onChange: () => {}, versions: () => [], canWrite: () => true });
    }
    return tables.get(name);
  };
  class Tree {
    constructor() {
      this.m = [];
      this.gens = [];
    }
    merge_all(ops) {
      if (ops.includes("root")) (this.m = ["aa"]), (this.gens = [[2 ** 24, "s0"]]);
      return { applied: this.m.length, waiting: 0, waits: [], refused: [], misses: [] };
    }
    add(id) {
      this.m.push(String(id));
      return "add-self";
    }
    rotate() {
      this.gens.push([2 ** 24 + 1, "s1"]);
      return ["rot-self"];
    }
    members() {
      return [...this.m];
    }
    placed() {
      return this.m.includes("cc");
    }
    generations() {
      return [...this.gens];
    }
    reconcile() {
      return { ops: [], added: [], removed: [], not: [] };
    }
    current() {
      return [null, null, null];
    }
    put_out() {
      return false;
    }
    unpublished() {
      return [];
    }
    rebuilt() {
      return [this, { refused: [], waits: [] }];
    }
    retire() {
      return [];
    }
    save_held() {
      return "h";
    }
    save_known() {
      return "k";
    }
    take_known() {}
  }
  const G = {
    default: async () => {},
    beekem_member: () => ["cc", "leaf"],
    beekem_signed_leaf: () => ["leaf"],
    beekem_op_info: () => null,
    beekem_bindings_owed: () => [],
    BeeList: class {
      set_short() {}
    },
    BeeGroup: { empty: () => new Tree(), load: () => new Tree(), restore: () => [new Tree(), null, []], saved_unpublished: () => [], create: () => [new Tree(), "root2"] },
  };
  const life = { transition: () => {}, become: () => {}, job: () => {}, logOnce: () => {} };
  const asks = [];
  const holds = [];
  const mods = {
    storage: { table: async n => table(n), writersOf: async () => ({ byNode: new Map() }), keepAlternates: () => 0, readOnly: () => ({ settled: Promise.resolve(), rows: () => [], state: { s: "present" } }) },
    space: { tableOf: (_sp, n) => n, account: async () => ({ id: "did:C" }), mine: Object.assign(async () => [], { strict: async () => [] }) },
    directory: { onDevices: () => {}, card: async () => ({ beekem: "v", seq: 1 }), dataKey: async () => null },
    auth: {
      check: async () => ({ did: "did:C" }),
      identity: {
        spaceMember: async () => ({ spaceMember: { seed: "00", credential: "c" } }),
        epochHold: async (...a) => holds.push(a),
        epochSecrets: async () => [[2 ** 24, "s0"]],
        readKeyLog: async () => null,
        decide: async (space, o) => (asks.push([space, o]), { seq: 1, placed: true, writing: 2 ** 24, why: "keys-in-step: x", wanted: [], follow: [], members: ["aa", "cc"], accounts: ["did:A", "did:C"] }),
        writing: async () => ({ placed: true, writing: 2 ** 24, members: ["aa", "cc"] }),
      },
    },
    node: { glue: { keyop_row: v => JSON.stringify({ op: v }), keyop_key: op => `o/${op}`, keyop_inline: () => true, binding_key: id => `b/${id}`, entry_move: () => "null", check_dids: () => "[]", binding_member: () => null, beekem_member: () => JSON.stringify({ id: "cc", leaf: "l" }), did_bytes: x => x }, hex: x => String(x), bytes: x => x, core: { beekem_superseded: () => "{}" } },
    "groups-glue": G,
    "groups-wasm": null,
    "idlog-wasm": null,
    roles: { of: Object.assign(async () => r, { strict: async () => r }) },
    lifecycle: life,
  };
  const ctx = {
    require: async n => mods[n],
    optional: async (_what, p, fb) => {
      try {
        return await (typeof p === "function" ? p() : p);
      } catch {
        return fb();
      }
    },
    background: (_what, p) => Promise.resolve(p).catch(() => {}),
    log: () => {},
  };
  return { ctx, writes, asks, holds };
}
const sp = id => ({ id, idBytes: id, name: "DM", governance: { owner: "did:A" } });

test("entering a space asks its node once and writes no key operation, holds no generation, writes no bridge row", async () => {
  const w = world();
  const members = await (await load(MEMBERS)).start(w.ctx);
  const g = members.group(sp("dm1"));
  await g.reconcile();
  assert.deepEqual(w.asks.map(([s]) => s), ["dm1"], "one Decide for the space");
  assert.deepEqual(w.writes, [], "no key operation, binding or bridge row written by the page");
  assert.deepEqual(w.holds, [], "no generation held by the page (the node's round holds them)");
  assert.equal(events.filter(e => e.type === "craftworks:history-gap" || e.type === "craftworks:key-missing").length, 0, "no history ask from the page's own entry");
});

test("what the page shows of a space's tree is what its node said", async () => {
  const w = world();
  const members = await (await load(MEMBERS)).start(w.ctx);
  const g = members.group(sp("dm2"));
  assert.equal(g.placed(), null, "nothing said yet: not 'not placed'");
  await g.sync();
  assert.equal(g.placed(), true);
  assert.deepEqual(g.members(), ["aa", "cc"], "the members the node's tree places");
  // (Whose keys are current: the NODE's word, `Decided.accounts` — G2c 3e: no card read by the page to judge it.)
  assert.equal(await g.holds("did:C"), true, "C: among the accounts the node says its tree places");
  assert.equal(await g.holds("did:B"), false, "B: not among them");
  assert.deepEqual(await g.writing(), [String(2 ** 24), "s0"], "the node's mark, its secret the identity's");
  assert.deepEqual(w.writes, [], "and nothing written");
});

// k87-rot on fz (G2c 3b's first live run): the node held the space's generation, and the page's board — read once
// before it did — was never read again: this page's own `keepGenerations` used to say `craftworks:keys`, nothing said it
// for the node's. Each node decision on a space (upkeep's absorb → `craftworks:node-decided`) tells its tables.
test("a node decision on a space tells its tables their keys may have moved, and its state is asked again", async () => {
  const w = world();
  const members = await (await load(MEMBERS)).start(w.ctx);
  const g = members.group(sp("dm3"));
  await g.said();
  assert.equal(w.asks.length, 1, "asked once");
  await g.said();
  assert.equal(w.asks.length, 1, "current: not asked again");
  const before = events.length;
  for (const f of listeners.get("craftworks:node-decided") ?? []) f({ detail: { space: "dm3" } });
  assert.ok(events.slice(before).some(e => e.type === "craftworks:keys" && e.detail?.space === "dm3"), "the space's tables told");
  await g.said();
  assert.equal(w.asks.length, 2, "asked again after the node decided on it");
});

// k87-rot on fz, its second run: a table of the space read once before the node's round held its generation, and nothing
// asked the node again. A read finding no key for a space's epoch (`craftworks:key-missing`, G2c 3c) asks the node, once per
// space and epoch, and tells the space's tables when the identity now holds it; an epoch it does not hold tells nothing.
test("a read missing a space's key asks its node once, and its tables are told when the key is held", async () => {
  const w = world();
  w.ctx.require = (r => async n => (n === "space" ? { ...(await r("space")), mine: Object.assign(async () => [sp("dm4")], { strict: async () => [sp("dm4")] }) } : r(n)))(w.ctx.require);
  await (await load(MEMBERS)).start(w.ctx);
  const gap = epoch => Promise.all((listeners.get("craftworks:key-missing") ?? []).map(f => f({ detail: { space: "dm4", epoch } })));
  const before = events.length;
  await gap(2 ** 24);
  await new Promise(r => setTimeout(r, 10));
  assert.deepEqual(w.asks.map(([s]) => s), ["dm4"], "the node asked for the space");
  assert.ok(events.slice(before).some(e => e.type === "craftworks:keys" && e.detail?.space === "dm4"), "held now: its tables told");
  await gap(2 ** 24);
  await new Promise(r => setTimeout(r, 10));
  assert.equal(w.asks.length, 1, "the same epoch again: not asked again");
  const mid = events.length;
  await gap(2 ** 24 + 9);
  await new Promise(r => setTimeout(r, 10));
  assert.equal(w.asks.length, 2, "another epoch: asked");
  assert.ok(!events.slice(mid).some(e => e.type === "craftworks:keys"), "not held: nothing told (no loop)");
});

// k90-kick-closed on fx (G2c 3b): a page loaded after a key change read the space's tables before its node held the new
// generation. The node's answer naming a mark this page had not heard tells the space's tables; the same mark again
// tells nothing.
test("an answer naming a new mark tells the space's tables, the same mark again nothing", async () => {
  const w = world();
  const members = await (await load(MEMBERS)).start(w.ctx);
  const g = members.group(sp("dm5"));
  const keys = () => events.filter(e => e.type === "craftworks:keys" && e.detail?.space === "dm5").length;
  await g.reconcile();
  assert.equal(keys(), 1, "the first mark heard: told");
  await g.reconcile();
  assert.equal(keys(), 1, "the same mark: nothing");
});

// k95-long-tree on 17a0280 (G2c 3d): fy's node came to hold fx's newest account generation minutes after fy's `pins`
// read "no key here for epoch 393403833", and nothing told the account's tables (the page's account tree, which used
// to, is gone). A read missing an ACCOUNT generation (`craftworks:key-missing`, `space: null`) asks the account's node
// until its answer names that generation, then tells the account's tables; told once, not asked again.
// (MEMBERS_JS = 17a0280's members.js: never asks — FAILS.)
test("a read missing an account generation asks the account's node until it holds it, then tells the account's tables", async () => {
  const w = world();
  let held = ["16777216"];
  w.ctx.require = (r => async n => {
    const m = await r(n);
    if (n !== "auth") return m;
    return { ...m, identity: { ...m.identity, decide: async (space, o) => (w.asks.push([space, o]), w.asks.length >= 3 && (held = [...held, "77"]), { seq: 1, placed: true, members: ["aa"], generations: held }) } };
  })(w.ctx.require);
  w.ctx.require = (r => async n => (n === "space" ? { ...(await r("space")), tables: { channel: "channel" } } : r(n)))(w.ctx.require);
  await (await load(MEMBERS)).start(w.ctx);
  // (This instance's listener alone — the last registered: the earlier tests' instances would ask their own nodes.)
  const mine = (listeners.get("craftworks:key-missing") ?? []).at(-1);
  const gap = epoch => mine?.({ detail: { space: null, epoch } });
  const before = events.length;
  const channel = await (await w.ctx.require("storage")).table("channel");
  let changed = [];
  channel.onChange = f => (changed.push(f), () => (changed = changed.filter(x => x !== f)));
  gap(77);
  for (let i = 0; i < 4; i++) {
    await new Promise(r => setTimeout(r, 20));
    changed.forEach(f => f());
  }
  await new Promise(r => setTimeout(r, 20));
  assert.ok(w.asks.length >= 3 && w.asks.every(([s]) => s === undefined), `the account's node asked until it held it (${w.asks.length})`);
  assert.ok(events.slice(before).some(e => e.type === "craftworks:keys"), "held now: the account's tables told");
  const n = w.asks.length;
  gap(77);
  await new Promise(r => setTimeout(r, 20));
  assert.equal(w.asks.length, n, "the same generation, told: not asked again");
});
