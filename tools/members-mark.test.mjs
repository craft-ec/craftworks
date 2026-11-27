// THE WRITING MARK HAS ONE OWNER, THE IDENTITY (`packages/members.js` `keepGenerations` / `generationToWrite`,
// FOUNDATION "ONE RULE MOVES IT"): the node's round moves it too, so a page's write never trusts what it sent before —
// it sends the tree's mark again (11-28, upgrade gate on v459: the node's account round cleared the mark after an empty
// read; the page's own copy still named the generation, its write never sent it again, and its first space save was
// refused "someone put out is still in its tree", nobody being out). And a write refused names its case.
// Run with no node and no page:   node --test tools/members-mark.test.mjs
// `MEMBERS_JS`: another copy of the file to test (the negative control: the build before 11-28 — the cleared mark never
// re-sent, the write refused).
// BeeKEM is a stand-in: its `mark` (`Group::mark`) says what the test sets — write generation 7, or leave (a short read).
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
const SECRET = new Uint8Array(32).fill(7);

function world() {
  const says = { mark: { write: ["7", SECRET] } };
  // THE IDENTITY: the one owner of the mark (`epochWrite`), each request recorded.
  const identity = { mark: undefined, writes: [] };
  const r = { refresh: async () => {}, roster: () => ["did:A", "did:C"], acts: () => [], whole: () => true, onChange: () => {} };
  const tables = new Map();
  const table = name => {
    if (!tables.has(name)) {
      const rows = name === "pub-keyops" ? [{ key: "o/root", value: "root" }] : [];
      tables.set(name, { rows: () => rows, put: async (k, v) => rows.push({ key: k, value: v }), settled: Promise.resolve(), onChange: () => {}, versions: () => [] });
    }
    return tables.get(name);
  };
  class Tree {
    merge_all() {
      return { applied: 1, waiting: 0, waits: [], refused: [], misses: [] };
    }
    members() {
      return ["aa", "cc"];
    }
    placed() {
      return true;
    }
    generations() {
      return [["7", SECRET]];
    }
    put_out() {
      return false;
    }
    current() {
      return ["7", SECRET, null];
    }
    mark() {
      return says.mark;
    }
    // (The build before 11-28 asked `writable`: the same judgement, null when not clean.)
    writable() {
      return says.mark.write ?? null;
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
      set_short() {}
    },
    BeeGroup: { empty: () => new Tree(), load: () => new Tree(), restore: () => [new Tree(), null, []], saved_unpublished: () => [] },
  };
  const life = { transition: () => {}, become: () => {}, job: () => {}, logOnce: () => {} };
  const auth = {
    check: async () => ({ did: "did:C" }),
    identity: {
      spaceMember: async () => ({ spaceMember: { seed: "00", credential: "c" } }),
      epochHold: async () => {},
      epochWrite: async epoch => (identity.writes.push(epoch), (identity.mark = epoch)),
      readKeyLog: async () => null,
    },
  };
  const mods = {
    storage: { table: async n => table(n), writersOf: async () => ({ byNode: new Map() }) },
    space: { tableOf: (_sp, n) => n, account: async () => ({ id: "did:C" }), mine: Object.assign(async () => [], { strict: async () => [] }) },
    directory: { onDevices: () => {}, card: async () => null, setMember: async () => {}, dataKey: async () => null },
    auth,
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
        return typeof fb === "function" ? fb() : fb;
      }
    },
    background: (_what, p) => Promise.resolve(p).catch(() => {}),
    log: () => {},
  };
  return { ctx, says, identity };
}

test("a write after the node cleared the mark sends the tree's mark again — never refused on a copy of it", async () => {
  const w = world();
  const members = await (await load(MEMBERS)).start(w.ctx);
  const g = members.group({ id: "s1", idBytes: "s1", name: "Space" });
  await g.readyToWrite();
  assert.equal(w.identity.mark, 7, "the page marked generation 7");
  // THE NODE's ROUND CLEARED IT (an empty read of the channel, before the fix).
  w.identity.mark = null;
  const ready = await g.readyToWrite();
  assert.equal(w.identity.mark, 7, `the write sent the tree's mark again (identity asked: ${JSON.stringify(w.identity.writes)})`);
  assert.equal(ready?.[0], "7", "ready to write with generation 7");
});

test("a tree that judges nothing leaves the mark, and the write refused names that case (no 'someone put out')", async () => {
  const w = world();
  const members = await (await load(MEMBERS)).start(w.ctx);
  const g = members.group({ id: "s2", idBytes: "s2", name: "Space" });
  await g.readyToWrite();
  assert.equal(w.identity.mark, 7);
  // A SHORT READ now: the tree places nobody it can judge by.
  w.says.mark = { leave: "the tree does not place this device (0 member(s)), which the list still lists: a short read judges nothing" };
  const n = w.identity.writes.length;
  const ready = await g.readyToWrite();
  assert.equal(w.identity.writes.length, n, "nothing sent: the mark left as it was");
  assert.equal(w.identity.mark, 7);
  assert.match(String(ready?.why), /short read judges nothing/, `the refusal names the case: ${JSON.stringify(ready)}`);
  assert.doesNotMatch(String(ready?.why), /put out/);
});
