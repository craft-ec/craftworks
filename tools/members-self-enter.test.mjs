// A MEMBER THAT ENTERS A TREE BY ITSELF ASKS FOR THE HISTORY BELOW ITS ENTRY in that same step (`packages/members.js`
// reconcile → `craftworks:history-gap`, the one ask `conversation` sends; FOUNDATION "Members and keys" (f), 11-27).
// Measured (gate 3 on 3a5501f): A made the DM's tree and sealed its `up` row with an A-only generation; B entered the
// tree by itself 9 s later and asked for nothing — its asks came only from a FAILED read, and nothing read that row until
// the upgrade 6 min later; the gate's read came before the answer.
// Run with no node and no page:   node --test tools/members-self-enter.test.mjs
// `MEMBERS_JS`: another copy of the file to test (the negative control: the build before 11-27 asks nothing on entry).
// BeeKEM is a stand-in: A's root places A's member (aa) at generation 100; C's own add places cc, its key change makes
// generation 200 — the generation C entered at.
import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const load = async p => import(p.startsWith("file:") ? p : pathToFileURL(p).href);
const events = [];
globalThis.addEventListener ??= () => {};
globalThis.dispatchEvent = e => (events.push(e), true);
globalThis.CustomEvent ??= class CustomEvent {
  constructor(type, init) {
    this.type = type;
    this.detail = init?.detail;
  }
};
const MEMBERS = process.env.MEMBERS_JS ?? new URL("../packages/members.js", import.meta.url).href;

// `addedByA`: A's add of C is on A's feed (C is placed by it, not by itself — the control).
function world({ addedByA = false } = {}) {
  const r = { refresh: async () => {}, roster: () => ["did:A", "did:C"], acts: () => [], whole: () => true, onChange: () => {} };
  const tables = new Map();
  const table = name => {
    if (!tables.has(name)) {
      const rows = name === "pub-keyops" ? [{ key: "o/root", value: "root" }, ...(addedByA ? [{ key: "o/addC", value: "addC" }] : [])] : [];
      tables.set(name, { rows: () => rows, put: async (k, v) => rows.push({ key: k, value: v }), settled: Promise.resolve(), onChange: () => {}, versions: () => [], canWrite: () => false });
    }
    return tables.get(name);
  };
  class Tree {
    constructor() {
      this.m = [];
      this.gens = [];
    }
    merge_all(ops) {
      if (ops.includes("root")) (this.m = ["aa"]), (this.gens = [[100, "s100"]]);
      if (ops.includes("addC")) this.m.push("cc"), this.gens.push([150, "s150"]);
      return { applied: this.m.length, waiting: 0, waits: [], refused: [], misses: [] };
    }
    add(id) {
      this.m.push(String(id));
      return "add-self";
    }
    rotate() {
      this.gens.push([200, "s200"]);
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
    writable() {
      return null;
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
    BeeGroup: { empty: () => new Tree(), load: () => new Tree(), restore: () => [new Tree(), null, []], saved_unpublished: () => [] },
  };
  const life = { transition: () => {}, become: () => {}, job: () => {}, logOnce: () => {} };
  const mods = {
    storage: { table: async n => table(n), writersOf: async () => ({ byNode: new Map() }), keepAlternates: () => 0 },
    space: { tableOf: (_sp, n) => n, account: async () => ({ id: "did:C" }), mine: Object.assign(async () => [], { strict: async () => [] }) },
    directory: { onDevices: () => {}, card: async () => null, setMember: async () => {}, dataKey: async () => null },
    auth: { check: async () => ({ did: "did:C" }), identity: { spaceMember: async () => ({ spaceMember: { seed: "00", credential: "c" } }), epochHold: async () => {}, epochWrite: async () => {}, epochSecrets: async () => [], readKeyLog: async () => null } },
    node: { glue: { keyop_row: v => JSON.stringify({ op: v }), keyop_key: op => `o/${op}`, keyop_inline: () => true, binding_key: id => `b/${id}`, entry_move: () => "null", check_dids: () => "[]", binding_member: () => null }, hex: x => String(x), bytes: x => x, core: {} },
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
  return { ctx, table };
}
const sp = id => ({ id, idBytes: id, name: "DM", governance: { owner: "did:A" } });
const gaps = id => events.filter(e => e.type === "craftworks:history-gap" && e.detail?.space === id);

test("a member that enters the tree by itself asks for the history below its entry generation in that same step", async () => {
  const w = world();
  const members = await (await load(MEMBERS)).start(w.ctx);
  const g = members.group(sp("dm1"));
  const said = await g.reconcile();
  assert.equal(said.entered, true, "C, listed and not placed, entered by itself");
  assert.equal(g.placed(), true);
  assert.ok(w.table("pub-keyops").rows().some(x => x.value === "add-self"), "its own add written");
  const asked = gaps("dm1");
  assert.equal(asked.length, 1, "its history asked once, in the entering step — no read failed first");
  assert.ok(Number(asked[0].detail.below) >= 200, `asked below its entry generation (200): ${JSON.stringify(asked[0].detail)}`);
});

test("control: a member placed by another's add asks nothing on its reconcile (its admitter hands it its history)", async () => {
  const w = world({ addedByA: true });
  const members = await (await load(MEMBERS)).start(w.ctx);
  const g = members.group(sp("dm2"));
  const said = await g.reconcile();
  assert.notEqual(said.entered, true);
  assert.equal(g.placed(), true, "placed by A's add");
  assert.equal(gaps("dm2").length, 0, "no ask: nothing entered by itself");
});
