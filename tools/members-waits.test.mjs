// A MERGE LEFT WAITING IS MERGED AGAIN WHEN WHAT IT WAITS ON ARRIVES (`packages/members.js`, FOUNDATION "AN ACT NOT
// READ YET IS A MISSING INPUT"): a page that only READS a space's tree (`group(sp).sync()`, no reconcile following it)
// merged on a list read SHORT — its own add waiting on an act not read yet — and, the list read whole a moment later,
// merged nothing again: it read a tree without itself (11-27, v460 k90-kick-closed on fx: C's fresh page, its list 1
// act of 5, its add and A's operations after it waiting on act 49fb8ec0; the list whole 97 ms later; C read a tree
// placing A alone).
// Run with no node and no page:   node --test tools/members-waits.test.mjs
// `MEMBERS_JS`: another copy of the file to test (the negative control: the build before 11-27 — nothing merged again).
// BeeKEM is a stand-in: its merge places this account's member (cc) beside the creator's (aa) only on a list read
// whole — on a short one the add of cc WAITS, as `groups::admitted` makes it (`Check::act_unread`).
import test from "node:test";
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
const MEMBERS = process.env.MEMBERS_JS ?? new URL("../packages/members.js", import.meta.url).href;

function world() {
  const tick = () => new Promise(r => setTimeout(r, 20));
  let merges = 0;
  // THE LIST: read short until the test says it is whole; its changes told to whoever follows it.
  const roleListeners = [];
  const roles = { whole: false };
  const r = {
    refresh: async () => {},
    roster: () => ["did:A", "did:C"],
    acts: () => [],
    whole: () => roles.whole,
    onChange: f => roleListeners.push(f),
  };
  const listChanged = () => roleListeners.forEach(f => f());
  // TABLES: the account's state (`beekem`) and the space's key operations (two: A's root, A's add of C).
  const tables = new Map();
  const table = name => {
    if (!tables.has(name)) {
      const rows = name === "pub-keyops" ? [{ key: "o/root", value: "root" }, { key: "o/addC", value: "addC" }] : [];
      const listeners = [];
      tables.set(name, { rows: () => rows, put: async (k, v) => rows.push({ key: k, value: v }), settled: Promise.resolve(), onChange: f => listeners.push(f), versions: () => [], listeners });
    }
    return tables.get(name);
  };
  class Tree {
    constructor() {
      this.m = [];
    }
    merge_all(ops, list) {
      merges += 1;
      this.m = ops.includes("root") ? ["aa"] : [];
      const waits = [];
      if (ops.includes("addC")) list.short ? waits.push("add cc by aa: its act 49fb8ec0 not read yet (the list read short)") : this.m.push("cc");
      return { applied: this.m.length, waiting: waits.length, waits, refused: [], misses: [] };
    }
    members() {
      return [...this.m];
    }
    placed() {
      return this.m.includes("cc");
    }
    generations() {
      return [];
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
    beekem_op_info: () => null,
    BeeList: class {
      constructor() {
        this.short = false;
      }
      set_short(s) {
        this.short = s;
      }
    },
    BeeGroup: { empty: () => new Tree(), load: () => new Tree(), restore: () => [new Tree(), null, []], saved_unpublished: () => [] },
  };
  const life = { transition: () => {}, become: () => {}, job: () => {}, logOnce: () => {} };
  const mods = {
    storage: { table: async n => table(n), writersOf: async () => ({ byNode: new Map() }) },
    space: { tableOf: (_sp, n) => n, account: async () => ({ id: "did:C" }), mine: Object.assign(async () => [], { strict: async () => [] }) },
    directory: { onDevices: () => {}, card: async () => null, setMember: async () => {}, dataKey: async () => null },
    auth: { check: async () => ({ did: "did:C" }), identity: { spaceMember: async () => ({ spaceMember: { seed: "00", credential: "c" } }), epochHold: async () => {}, epochWrite: async () => {}, readKeyLog: async () => null } },
    node: { glue: { keyop_row: v => JSON.stringify({ op: v }), entry_move: () => "null", check_dids: () => "[]", binding_member: () => null }, hex: x => String(x), bytes: x => x, core: {} },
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
  const opsChanged = () => table("pub-keyops").listeners.forEach(f => f());
  return { ctx, roles, listChanged, opsChanged, tick, merges: () => merges };
}

test("a read on a list read short, its own add waiting on an act not read yet, is merged again once the list reads whole", async () => {
  const w = world();
  const members = await (await load(MEMBERS)).start(w.ctx);
  const g = members.group({ id: "s1", idBytes: "s1", name: "Kick space" });
  await g.sync();
  assert.deepEqual(g.members(), ["aa"], "on the short list the add of this account's member waits");
  // (Changes while the list is still short merge nothing that could place it — and still leave it waiting.)
  w.roles.whole = true;
  w.listChanged();
  await w.tick();
  await w.tick();
  assert.deepEqual(g.members(), ["aa", "cc"], "the list read whole: the waiting add merged again with no caller asking — this account placed");
  assert.equal(g.placed(), true);
});

test("a merge that left nothing waiting merges nothing again on a change (no repeated merge)", async () => {
  const w = world();
  w.roles.whole = true;
  const members = await (await load(MEMBERS)).start(w.ctx);
  const g = members.group({ id: "s2", idBytes: "s2", name: "Whole space" });
  await g.sync();
  assert.deepEqual(g.members(), ["aa", "cc"]);
  const n = w.merges();
  w.listChanged();
  w.opsChanged();
  await w.tick();
  assert.equal(w.merges(), n, "nothing waited: no merge again");
});
