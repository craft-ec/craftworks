// A SPACE ITS LIST LOST IS PUT BACK — BY ITS NODE's WORD ONLY (12-09, gate-3 run 3: a v465 page forgot both of B's spaces,
// "no tree (its owner's key operations read empty)", and the next build brought neither back — B had no spaces, read
// neither the row nor the DM). `upkeep` hands each space this account's list held and took out (the row's deletion in
// `spaces`), not left on purpose, to its node as KNOWN (`identity::MANDATE_KNOWN`); the node judges it from its WHOLE
// picture: `listed` → put back by the list's one write (`space.record`); `not-listed` (a real kick) → stays out.
// Run with no node and no page:   node --test tools/upkeep-restores.test.mjs
// `UPKEEP_JS`: another copy of the file to test (the negative control: cddac44's — nothing is ever put back).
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
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
const idOf = async (owner, nonce) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`craftworks space\0${owner}\0${nonce}`)));

// Two ticks of upkeep for B, whose list LOST a DM A told it of (its row deleted; the invite still in B's inbox). The node
// answers the KNOWN space it is handed with `said`. `marks`: the account's kept-once rows (`left:` — left on purpose).
// THE OWNER's CASE (`owner`: this account is A, who made the DM — never invited, no earlier version of its row): its row
// from the space's DESCRIPTION held in it (`about`: `abouts` — its rows, keyed by the describing account).
async function ticks({ said, marks = [], early = false, owner = false, abouts = [], held = false, placed = null, refuse = 0, wait = 0 }) {
  const me = { id: owner ? "did:A" : "did:B" };
  const desc = { kind: "direct", name: "#7Qwvx6", owner: "did:A", nonce: "n1" };
  desc.id = await idOf(desc.owner, desc.nonce);
  const list = [];
  const described = [];
  const tried = []; // each write of the description: whether it was said to be the person's
  const recorded = [];
  const handed = [];
  const decides = [];
  const kept = [...marks.map(k => ({ key: k, value: "1" }))];
  let run = null;
  let seq = 7;
  const decided = [{ seq, space: "00".repeat(32), step: "rekey-idle", why: "x", at: 1 }];
  // (`early`: its node said it BEFORE this page handed it — an earlier page's hand-over, then a reload — and keeps that
  // case once: no later word comes, gate-4 12-10.)
  if (early) decided.push({ seq: ++seq, space: desc.id, step: said, why: "x", at: 1 });
  const nop = async () => {};
  const tables = {
    spaces: { settled: Promise.resolve(), removed: () => list.some(s => s.id === desc.id) ? [] : [{ key: desc.id, id: "del1" }], history: async () => [] },
    keypacks: { settled: Promise.resolve(), rows: () => kept, put: async (key, value) => void kept.push({ key, value }) },
    [`x${desc.id.slice(0, 12)}-about`]: { settled: Promise.resolve(), rows: () => abouts, put: async (k, v, user) => {
      tried.push(user);
      if (tried.length <= refuse) throw new Error("not saved — your node has not answered whether it exists yet");
      described.push([k, JSON.parse(v)]);
    } },
  };
  const made = (id, v) => ({ id, idBytes: id, name: v.name, kind: v.kind, with: v.with ?? null, governance: { owner: v.owner, nonce: v.nonce }, tables: { channel: `x${id.slice(0, 12)}-log` } });
  // (`held`: the space on this list all along — its description written into it once.)
  if (held) list.push(made(desc.id, { ...desc, with: "did:A" }));
  const mods = {
    space: {
      account: { strict: async () => me },
      mine: { strict: async () => [...list] },
      forget: nop,
      idOf,
      tableOf: (sp, name) => `x${sp.id.slice(0, 12)}-${name}`,
      describe: async (id, v) => made(id, v),
      record: async (id, v) => (recorded.push([id, v]), list.push(made(id, v))),
    },
    conversation: {
      accept: async () => [],
      rowOf: (d, extra = {}) => ({ kind: d.kind, name: d.name, owner: d.owner, nonce: d.nonce ?? null, ...extra }),
      reportReads: nop,
      selfState: async () => ({ placed, u: [] }),
      observe: nop,
    },
    roles: { of: async () => ({ settled: Promise.resolve(), left: false, namesMe: true, roster: () => [], role: () => null, policy: () => "members" }) },
    keys: { writable: async () => true },
    storage: { listPublicTables: nop, table: async n => tables[n] ?? { settled: Promise.resolve(), rows: () => [], put: nop } },
    auth: {
      identity: {
        upkeepStatus: async () => ({ upkeep: { decided: [...decided] } }),
        // THE NODE: a KNOWN space handed is judged (`said`), a word with a later sequence.
        upkeepMandate: async (_, spaces) => {
          for (const s of spaces.filter(s => s.state === "6b6e6f776e")) handed.push(s.space), early || decided.push({ seq: ++seq, space: s.space, step: said, why: "x", at: 2 });
          return {};
        },
        followNow: nop,
        decide: async id => void decides.push(id),
        callCounts: () => ({}),
        upkeepWatch: async () => ({}),
        readsForNode: nop,
        carryForNode: nop,
        keysMoved: () => {},
      },
    },
    index: { health: nop, inbox: { strict: async () => (owner ? [] : [{ kind: "invited", from: "did:A", desc, at: 5 }]) } },
    moderation: { of: async () => ({ enforce: async () => 0 }) },
    lifecycle: { job: (name, o) => ((run ??= o.run), { now: () => {} }), become: () => {}, transition: () => {}, journal: async () => [], logOnce: () => {}, MACHINES: { group: { events: {} } } },
    node: { idle: nop, within: p => p },
    activity: { looked: nop },
    directory: { publish: nop, shown: (did, handle) => `${handle ?? ""}#${did.slice(4, 10)}`, card: async did => ({ handle: did === "did:B" ? "bee" : null }) },
    "blog-press": { publishDue: nop },
    circles: { sync: nop },
    items: { syncPublic: nop, settleAll: nop, settleLists: nop },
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
  await new Promise(r => setTimeout(r, 0));
  const now = Date.now;
  if (wait) Date.now = () => now() + wait;
  await run().finally(() => (Date.now = now));
  await new Promise(r => setTimeout(r, 0));
  return { desc, list: list.map(s => s.id), recorded, handed, decides, described, tried, kept: kept.map(r => r.key) };
}

test("a space its list lost, its node's whole picture listing this account: put back", async () => {
  const { desc, list, recorded, handed, decides } = await ticks({ said: "listed" });
  assert.deepEqual(decides.slice(0, 1), [desc.id], "its node asked to judge it now");
  assert.deepEqual(handed.slice(0, 1), [desc.id], "handed to its node as a space known of");
  assert.deepEqual(list, [desc.id], "back on this person's list");
  assert.deepEqual(recorded[0][1], { kind: "direct", name: "#7Qwvx6", owner: "did:A", nonce: "n1", with: "did:A" }, "its row, from the invite");
});

test("control: a space it was kicked from (its node says `not-listed`) stays out, judged once", async () => {
  const { desc, list, kept } = await ticks({ said: "not-listed" });
  assert.deepEqual(list, []);
  assert.ok(kept.includes(`known-out:${desc.id}|del1`), `marked judged: ${kept}`);
});

test("control: a space left on purpose is never handed", async () => {
  const desc = { owner: "did:A", nonce: "n1" };
  const { list, handed } = await ticks({ said: "listed", marks: [`left:${await idOf(desc.owner, desc.nonce)}`] });
  assert.deepEqual(handed, []);
  assert.deepEqual(list, []);
});

test("its node's word said before this page handed it (a reload; the case kept once): put back", async () => {
  const { desc, list } = await ticks({ said: "listed", early: true });
  assert.deepEqual(list, [desc.id]);
});

// THE OWNER (12-09, gate107-3): A's v465 page forgot the DM A made; A was never invited and no tree of its list ever held
// the row (added and deleted in the tail before the first flush). Its row: from the description B's page wrote in the DM.
test("the owner's space its list lost, described in the space by its other member: put back with its own row", async () => {
  const d = { kind: "direct", name: "#A0", owner: "did:A", nonce: "n1", by: "did:B", with: "did:A" };
  const { desc, list, recorded, handed } = await ticks({ said: "listed", owner: true, abouts: [{ key: "did:B", value: JSON.stringify(d), id: "b1" }] });
  assert.deepEqual(handed.slice(0, 1), [desc.id], "handed to its node as a space known of");
  assert.deepEqual(list, [desc.id], "back on the owner's list");
  assert.deepEqual(recorded[0][1], { kind: "direct", name: "bee#B", owner: "did:A", nonce: "n1", with: "did:B" }, "its row: the owner's own, with the other member");
});

test("the owner's space described by the owner itself: put back with the row it wrote", async () => {
  const d = { kind: "direct", name: "#7Qwvx6", owner: "did:A", nonce: "n1", by: "did:A", with: "did:B" };
  const { desc, list, recorded } = await ticks({ said: "listed", owner: true, abouts: [{ key: "did:A", value: JSON.stringify(d), id: "a1" }] });
  assert.deepEqual(list, [desc.id]);
  assert.deepEqual(recorded[0][1], { kind: "direct", name: "#7Qwvx6", owner: "did:A", nonce: "n1", with: "did:B" });
});

test("control: an owner's space LEFT on purpose (`left:`) stays out, its description there or not", async () => {
  const d = { kind: "direct", name: "#A0", owner: "did:A", nonce: "n1", by: "did:B", with: "did:A" };
  const { list, handed } = await ticks({ said: "listed", owner: true, marks: [`left:${await idOf("did:A", "n1")}`], abouts: [{ key: "did:B", value: JSON.stringify(d), id: "b1" }] });
  assert.deepEqual(handed, []);
  assert.deepEqual(list, []);
});

test("control: a description whose owner and nonce do not prove the id is never taken", async () => {
  const d = { kind: "direct", name: "#A0", owner: "did:A", nonce: "n2", by: "did:B", with: "did:A" };
  const { list, handed } = await ticks({ said: "listed", owner: true, abouts: [{ key: "did:B", value: JSON.stringify(d), id: "b1" }] });
  assert.deepEqual(handed, []);
  assert.deepEqual(list, []);
});

test("a space on the list, its tree placing this device: its description written into it once, keyed by this account", async () => {
  const { desc, described, kept } = await ticks({ said: "listed", held: true, placed: true });
  assert.deepEqual(described, [["did:B", { kind: "direct", name: "#7Qwvx6", owner: "did:A", nonce: "n1", by: "did:B", with: "did:A" }]], "written once over two ticks");
  assert.ok(kept.includes(`about:${desc.id}`), `kept once: ${kept}`);
});

// 12-09, k90 on 613ba1e: B, joined and not yet placed (its history still in its inbox), wrote its description into the
// space - a write that waits on the node's generation to write with, asked again ~every 1.6 s for 150 s, refused, and
// begun again each tick: its node, deciding for it the whole time, skipped its wake-ups and never opened the history.
test("a space on the list its tree does not place this device in yet: no description written (no write waits on keys)", async () => {
  for (const placed of [false, null]) {
    const { described, kept } = await ticks({ said: "listed", held: true, placed });
    assert.deepEqual(described, [], `placed ${placed}: nothing written`);
    assert.ok(!kept.some(k => k.startsWith("about:")), `placed ${placed}: not kept as written: ${kept}`);
  }
});

// 12-25, live v469: "Saving this space's description … Not saved" shown to a person who saved nothing, and the refused
// write begun again every tick.
test("its description refused: not tried again the next tick, tried again later, and never said to be the person's save", async () => {
  const soon = await ticks({ said: "listed", held: true, placed: true, refuse: 1 });
  assert.deepEqual(soon.tried, [false], "one try over two ticks, the page's own");
  assert.ok(!soon.kept.some(k => k.startsWith("about:")), "not kept as written");
  const later = await ticks({ said: "listed", held: true, placed: true, refuse: 1, wait: 6 * 60000 });
  assert.deepEqual(later.tried, [false, false]);
  assert.equal(later.described.length, 1, "written once its pause is over");
  assert.ok(later.kept.some(k => k.startsWith("about:")));
});
