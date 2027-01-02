// WHAT THE NODE DID, RECORDED ONCE AND ITS LOSSES SAID BY THE NODE (`upkeep.absorb`): a step lost to the node's limit is
// reported from the node's own list of what it dropped (`dropped`) — never guessed from a gap in its numbers (a case the
// node records again is re-numbered: the gap loses nothing — 12-19 live, "2 of the node's steps dropped before a page
// read them" with its node's numbers at 4..13 under a limit of 128). And what was recorded is THIS device's: another
// device's journal rows carry ITS node's numbers.
// Run with no node and no page:   node --test tools/upkeep-dropped.test.mjs
// NEGATIVE CONTROL: `UPKEEP_JS` = e416f06's packages/upkeep.js — the first two tests fail.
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
const ME = "ab".repeat(16);
const SP = "5b".repeat(32);

// One absorb of the node's status: its decisions (`decided`: their numbers), what it dropped, the account's journal.
async function absorb({ decided, dropped = [], journal }) {
  const moves = [];
  let run = null;
  const nop = async () => {};
  const mods = {
    space: { account: { strict: async () => ({ id: "did:B" }) }, mine: { strict: async () => [] }, forget: nop },
    conversation: { accept: async () => [], reportReads: nop, selfState: async () => ({ placed: null }), observe: nop, relist: nop, lapse: nop, keepReaders: nop },
    roles: { of: async () => ({}) },
    keys: { writable: async () => true },
    auth: {
      check: async () => ({ member: ME + "ffff" }),
      identity: {
        upkeepStatus: async () => ({ upkeep: { decided: decided.map(seq => ({ seq, space: SP, step: "keys-short", why: `w${seq}`, at: 1 })), dropped } }),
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
      become: nop,
      transition: (m, key, event, d) => moves.push({ key, event, seq: d?.seq, n: d?.n }),
      journal: async () => journal,
      logOnce: () => {},
      MACHINES: { group: { events: { "keys-short": {} } } },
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
  return { dropped: moves.filter(x => x.event === "node-dropped"), steps: moves.filter(x => x.event === "keys-short").map(x => x.seq) };
}
const row = (seq, device = ME.slice(0, 16)) => ({ by: "node", seq, device, m: "group", at: seq });

test("a re-numbered case (a gap in the node's numbers, nothing dropped) is not reported dropped", async () => {
  const r = await absorb({ decided: [3, 4], journal: [row(1)] });
  assert.deepEqual(r.dropped, [], "no loss said");
  assert.deepEqual(r.steps, [3, 4], "both steps recorded");
});

test("another device's rows (its node's numbers) neither hide this node's steps nor make a gap", async () => {
  const r = await absorb({ decided: [2, 3], journal: [row(1), row(50, "cd".repeat(8))] });
  assert.deepEqual(r.steps, [2, 3], "this node's steps past this device's record");
  assert.deepEqual(r.dropped, []);
});

test("control: what the node says it dropped past this device's record is reported, with how many", async () => {
  const r = await absorb({ decided: [4, 5], dropped: [1, 2, 3], journal: [row(1)] });
  assert.deepEqual(r.dropped.map(x => x.n), [2], "2 and 3 lost (1 was recorded)");
  assert.deepEqual(r.steps, [4, 5]);
});
