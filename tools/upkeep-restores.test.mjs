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
async function ticks({ said, marks = [], early = false }) {
  const me = { id: "did:B" };
  const desc = { kind: "direct", name: "#7Qwvx6", owner: "did:A", nonce: "n1" };
  desc.id = await idOf(desc.owner, desc.nonce);
  const list = [];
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
  };
  const made = (id, v) => ({ id, idBytes: id, name: v.name, kind: v.kind, governance: { owner: v.owner, nonce: v.nonce }, tables: { channel: `x${id.slice(0, 12)}-log` } });
  const mods = {
    space: {
      account: { strict: async () => me },
      mine: { strict: async () => [...list] },
      forget: nop,
      idOf,
      describe: async (id, v) => made(id, v),
      record: async (id, v) => (recorded.push([id, v]), list.push(made(id, v))),
    },
    conversation: {
      accept: async () => [],
      rowOf: (d, extra = {}) => ({ kind: d.kind, name: d.name, owner: d.owner, nonce: d.nonce ?? null, ...extra }),
      reportReads: nop,
      selfState: async () => ({ placed: null }),
      observe: nop,
      relist: nop,
      lapse: nop,
      keepReaders: nop,
    },
    roles: { of: async () => ({ settled: Promise.resolve(), left: false, namesMe: true, roster: () => [], role: () => null, policy: () => "members" }) },
    keys: { writable: async () => true },
    storage: { table: async n => tables[n] },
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
        keysMoved: () => {},
      },
    },
    index: { health: nop, inbox: { strict: async () => [{ kind: "invited", from: "did:A", desc, at: 5 }] } },
    moderation: { of: async () => ({ enforce: async () => 0 }) },
    lifecycle: { job: (name, o) => ((run ??= o.run), { now: () => {} }), become: () => {}, transition: () => {}, journal: async () => [], logOnce: () => {}, MACHINES: { group: { events: {} } } },
    node: { idle: nop },
    directory: { publish: nop },
    "blog-press": { publishDue: nop },
    circles: { sync: nop },
    items: { syncPublic: nop },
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
  await run();
  await new Promise(r => setTimeout(r, 0));
  return { desc, list: list.map(s => s.id), recorded, handed, decides, kept: kept.map(r => r.key) };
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
