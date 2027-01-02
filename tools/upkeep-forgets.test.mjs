// A SPACE IS FORGOTTEN ONLY ON ITS NODE's WORD (G2c 3c/3d.3, FOUNDATION "ONE PICTURE, ONE DECIDER"): `upkeep` takes a
// space out of this person's list as NOT LISTED only when the account's node said `not-listed` of it from its WHOLE
// picture (`decide::not_listed`) — never on the page's own read of its list. Live (upgrade gate and k90 extra2, 12-02):
// a freshly reloaded page read a DM's list "whole" with its acts table open on 0 feeds while the writers bag named 2 —
// "its list — 1 listed" — and forgot a DM it was listed in ("unlisted (list of 1, whole)").
// Run with no node and no page:   node --test tools/upkeep-forgets.test.mjs
// `UPKEEP_JS`: another copy of the file to test (the negative control: e0493c5's — it forgets on the page's own read).
import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

globalThis.addEventListener = () => {};
globalThis.dispatchEvent = () => true;
globalThis.CustomEvent ??= class CustomEvent {
  constructor(type, init) {
    this.type = type;
    this.detail = init?.detail;
  }
};
const UPKEEP = process.env.UPKEEP_JS ? pathToFileURL(process.env.UPKEEP_JS).href : new URL("../packages/upkeep.js", import.meta.url).href;

// One tick of upkeep over one space: the PAGE's read of its list (`page`: what roles says — listed 1, not this account),
// the NODE's latest word on it (`said`). What was forgotten, and why.
async function tick({ said, namesMe }) {
  const me = { id: "did:B" };
  const sp = { id: "0d782139bd4b", name: "#BwKEvg", kind: "direct", governance: { owner: "did:A" }, tables: { channel: "ch" } };
  const forgot = [];
  const moved = [];
  let run = null;
  // THE PAGE's OWN READ, as the live trace had it: 1 listed (not B), "whole", no act here naming B.
  const r = { settled: Promise.resolve(), left: false, unlisted: true, namesMe, roster: () => ["did:A"], role: () => null, policy: () => "members" };
  const nop = async () => {};
  const mods = {
    space: { account: { strict: async () => me }, mine: { strict: async () => [sp] }, forget: async s => void forgot.push(s.id) },
    conversation: { accept: async () => [], reportReads: nop, selfState: async () => ({ placed: null }), observe: nop },
    roles: { of: async () => r },
    keys: { writable: async () => true },
    auth: {
      identity: {
        upkeepStatus: async () => ({ upkeep: { decided: said ? [{ seq: 7, space: sp.id, step: said, why: "x", at: 1 }] : [] } }),
        upkeepMandate: async () => ({}),
        followNow: nop,
        callCounts: () => ({}),
        upkeepWatch: async () => ({}),
        readsForNode: nop,
        carryForNode: nop,
        keysMoved: () => {},
      },
    },
    index: { health: nop },
    moderation: { of: async () => ({ enforce: async () => 0 }) },
    lifecycle: {
      job: (name, o) => ((run ??= o.run), { now: () => {} }),
      become: (m, id, to, d) => moved.push([id, to, d?.why]),
      transition: () => {},
      journal: async () => [],
      logOnce: () => {},
      MACHINES: { group: { events: {} } },
    },
    node: { idle: nop, within: p => p },
    activity: { looked: nop },
    directory: { publish: nop },
    "blog-press": { publishDue: nop },
    circles: { sync: nop },
    items: { syncPublic: nop, settleAll: nop, settleLists: nop },
    storage: { listPublicTables: nop },
  };
  const ctx = {
    space: null,
    require: async n => mods[n] ?? {},
    background: (n, p) => void Promise.resolve(p).catch(() => {}),
    optional: (n, p, fb) => Promise.resolve(p).catch(fb),
    failed: () => {},
    log: () => {},
  };
  const { start } = await import(`${UPKEEP}?${Math.random()}`);
  await start(ctx);
  await run();
  return { forgot, moved };
}

test("the page's own 'whole' list not naming this account forgets nothing while its node says otherwise", async () => {
  const { forgot } = await tick({ said: "keys-in-step", namesMe: false });
  assert.deepEqual(forgot, [], "a DM this person is in, kept");
  const { forgot: none } = await tick({ said: null, namesMe: false });
  assert.deepEqual(none, [], "the node not asked yet: kept");
});

test("control: its node's `not-listed` (from its whole picture) forgets it", async () => {
  const { forgot, moved } = await tick({ said: "not-listed", namesMe: false });
  assert.deepEqual(forgot, ["0d782139bd4b"]);
  assert.match(moved[0][2], /not listed \(its node read the list whole\)/);
});

test("an act this page holds naming this account (a join just written) keeps it against an older word of its node", async () => {
  const { forgot } = await tick({ said: "not-listed", namesMe: true });
  assert.deepEqual(forgot, []);
});
