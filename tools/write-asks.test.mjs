// A WRITE ASKS THE NODE (G2c phase 3a, FOUNDATION "ONE PICTURE, ONE DECIDER"; was tools/members-mark.test.mjs): the
// page's generation to write with is the NODE's mark — `identity.writing` asks `Decide { why: write }`, answers at once
// the reads the node's door waits on (`wanted`: each read once through the door, SAID with its state) and asks again
// until it waits on none, then asks whether a mark is held (`marked`) — again while none, a refusal naming the node's
// case. The page never sends `EpochWrite` (the fake identity has no such frame: a page sending it throws), and a space
// the node is not handed (`unmandated`) has the mandate handed at once (`craftworks:mandate`).
// The storage's write path on top of this (one Decide, sealed with the node's mark) is tools/page-cost-gate.test.mjs's
// "a write with no generation to write with asks its node once".
// Run with no node and no page:   node --test tools/write-asks.test.mjs
// NEGATIVE CONTROL: `IDENTITY_JS` / `MEMBERS_JS` = another copy of the file (the build before, 7d583da: it has no
// `writing`, and its members' write path sends `EpochWrite` itself) — the tests must fail.
import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const load = async p => import(p.startsWith("file:") ? p : pathToFileURL(p).href);
const IDENTITY = process.env.IDENTITY_JS ?? new URL("../packages/identity.js", import.meta.url).href;
const MEMBERS = process.env.MEMBERS_JS ?? new URL("../packages/members.js", import.meta.url).href;
const FAULT = new URL("../packages/fault.js", import.meta.url).href;
const events = [];
globalThis.addEventListener = () => {};
globalThis.dispatchEvent = e => (events.push(e), true);
globalThis.CustomEvent = class CustomEvent {
  constructor(type, init) {
    this.type = type;
    this.detail = init?.detail;
  }
};

// THE FAKE NODE: its identity answers by `script(call, args)`; every frame sent recorded; a GET answered `got`.
function world(script) {
  const sent = [];
  const reads = [];
  let n = 0;
  const core = new Proxy(
    { first_read: () => {}, identity_key: () => "1d".repeat(16) },
    {
      get: (t, k) => t[k] ?? (String(k).startsWith("frames_") ? (...args) => ((n += 1), [n, [{ call: k, args, n }]]) : undefined),
    },
  );
  const node = {
    core,
    glue: {},
    hex: b => (typeof b === "string" ? b : [...b].map(x => x.toString(16).padStart(2, "0")).join("")),
    bytes: h => h,
    ask: async frames => {
      // (FRAMES only, as the node reads: an `[id, frames]` handed whole is nothing it reads — tools/identity-held.test.mjs.)
      const f = frames[0];
      if (typeof f !== "object") throw new Error("sent something the node does not read");
      sent.push({ call: f.call, args: f.args });
      return { kind: "identity", answers: [{ id: f.n, answer: script(f.call, f.args) }] };
    },
    get: async id => (reads.push(id), { kind: "got", id }),
    read: async () => true,
    onContract: () => () => {},
    within: (p, ms, dflt) => Promise.race([p, new Promise(r => setTimeout(r, ms, dflt))]),
    WAIT: { hint: 1500, show: 5000, ask: 30000, answer: 120000 },
  };
  const mods = { node, "identity-archive": new Uint8Array(0) };
  const ctx = {
    log: () => {},
    failed: () => {},
    background: (_w, p) => Promise.resolve(p).catch(() => {}),
    optional: (_w, f, fb) => Promise.resolve().then(() => (typeof f === "function" ? f() : f)).catch(() => (typeof fb === "function" ? fb() : fb)),
    require: async name => {
      if (name === "fault") return (mods.fault ??= await (await load(FAULT)).start(ctx));
      return mods[name];
    },
  };
  return { ctx, sent, reads, node };
}
const decided = (writing, wanted = [], why = "") => ({ decided: { seq: 1, placed: true, writing, why, wanted } });

test("a write's Decide: the reads its node waits on answered, asked again, then its mark — no mark sent", async () => {
  let decides = 0;
  let marked = null; // the node's round marks generation 7 once it has read X
  const w = world((call, args) => {
    if (call === "frames_decide") {
      decides += 1;
      // (As of the LAST round: the first names X; once X is said, its round marks 7 — said by the next request.)
      const a = decided(marked, decides === 1 ? ["xx"] : []);
      if (decides >= 2) marked = 7;
      return a;
    }
    if (call === "frames_first_reads") return { firstReads: [] };
    if (call === "frames_who") return { who: true };
    throw new Error(`the page asked ${call}`);
  });
  const identity = await (await load(IDENTITY)).start(w.ctx);
  const space = "s1";
  let checks = 0;
  const d = await identity.writing(space, async () => ((checks += 1), marked != null));
  assert.deepEqual(w.reads, ["xx"], "the read the node waited on read once through the door");
  const said = w.sent.filter(x => x.call === "frames_first_reads").map(x => JSON.parse(x.args[0]));
  assert.deepEqual(said, [[["xx", true]]], "…and said with its state");
  assert.equal(decides, 2, "asked again once it was said, then no more");
  assert.equal(checks, 1, "the mark asked after the round");
  assert.equal(marked, 7);
  assert.ok(w.sent.filter(x => x.call === "frames_decide").every(x => x.args[2] === "write" && x.args[0] === space), "each a write's Decide for its space");
  assert.ok(!w.sent.some(x => x.call === "frames_epoch_write"), "no mark sent by the page");
  assert.equal(d.why, "");
});

// A READ NEVER WAITS ON ITSELF (live k85-two on build 2298, 11-29): the node names the same read again in the answer to
// what the page said of it — the page says it, and is done; asked again, it reads it again.
test("a read the node names again after it is said never waits on itself", async () => {
  let decides = 0;
  const w = world(call => {
    if (call === "frames_decide") return (decides += 1), decided(decides >= 3 ? 7 : null, decides >= 3 ? [] : ["xx"]);
    if (call === "frames_first_reads") return { firstReads: ["xx"] };
    if (call === "frames_who") return { who: true };
    throw new Error(`the page asked ${call}`);
  });
  const identity = await (await load(IDENTITY)).start(w.ctx);
  const d = await Promise.race([identity.writing("s6"), new Promise(r => setTimeout(r, 20000, "STUCK"))]);
  assert.notEqual(d, "STUCK", "the write's ask ended");
  assert.equal(d.writing, 7);
  assert.ok(w.reads.filter(x => x === "xx").length >= 2, `read again when named again (${w.reads.length})`);
});

// A TREE BLOCK a table of the page waits on too comes back as THAT TABLE's view, naming the block (`block`) — the read
// for the node is answered by it and SAID (live k87-three on 2301, 11-29: unmatched, each read waited out WAIT.ask and
// was never said; the node wanted the card's blocks 80 times over).
test("a block the node waits on, answered as a table's view naming it, is said", async () => {
  let decides = 0;
  const w = world(call => {
    if (call === "frames_decide") return (decides += 1), decided(decides >= 2 ? 7 : null, decides >= 2 ? [] : ["b1"]);
    if (call === "frames_first_reads") return { firstReads: [] };
    if (call === "frames_who") return { who: true };
    throw new Error(`the page asked ${call}`);
  });
  // (The node's answer to a GET of block b1, as the core says it when a table of the page also waits on it.)
  w.node.get = async (id, _what, { match }) => {
    const said = { kind: "tail", id: "the-table", block: id };
    return match(said) ? said : { kind: "get-failed", id, waited: true };
  };
  const identity = await (await load(IDENTITY)).start(w.ctx);
  await identity.decide("s7", { write: true });
  const said = w.sent.filter(x => x.call === "frames_first_reads").map(x => JSON.parse(x.args[0]));
  assert.deepEqual(said, [[["b1", true]]], "the block said, with its state");
});

// A WRITE WAITS FOR THE NODE's DECISION WHILE IT CAN REACH ONE (G2c 3b, live k95-long-tree on 16c3391, 11-29: refused after
// 30 tries — `MARK_TRIES` — every answer "its picture is short", the node still reading its channel): a node that says
// "short" for 40 asks and then marks is waited for — never refused for "short" alone; past the write's one bound
// (`wait`), refused naming the node's case and how long it was asked. NEGATIVE CONTROL: `IDENTITY_JS` = 16c3391's
// identity.js — refused at its 30th try.
test("a node still deciding is waited for within the write's bound, never refused for a short picture alone", async () => {
  let decides = 0;
  const short = "account-tree: its picture is short (its own feed read at seq 7, below seq 77 its identity signed)";
  const w = world(call => {
    if (call === "frames_decide") return (decides += 1), decided(decides > 40 ? 9 : null, [], decides > 40 ? "" : short);
    if (call === "frames_who") return { who: true };
    if (call === "frames_first_reads") return { firstReads: [] };
    throw new Error(`the page asked ${call}`);
  });
  w.node.WAIT = { ...w.node.WAIT, hint: 1 };
  const identity = await (await load(IDENTITY)).start(w.ctx);
  const d = await identity.writing("s8", undefined, 20000);
  assert.equal(d.writing, 9, `waited for the node's mark (${decides} asks): ${d.why}`);
  // PAST THE BOUND: refused, naming the node's case and the time asked.
  decides = -1e9;
  const late = await identity.writing("s9", undefined, 300);
  assert.equal(late.writing, null);
  assert.match(String(late.why), /picture is short.*still undecided after \d+ s of asking/, "the refusal names the node's case and the wait");
});

test("a node that marks nothing: asked again within its bound, the write refused naming the node's case", async () => {
  let decides = 0;
  const w = world(call => {
    if (call === "frames_decide") return (decides += 1), decided(null, [], "not marked clean: someone put out is still in its tree");
    if (call === "frames_who") return { who: true };
    if (call === "frames_first_reads") return { firstReads: [] };
    throw new Error(`the page asked ${call}`);
  });
  const identity = await (await load(IDENTITY)).start(w.ctx);
  const until = Date.now() + 5000;
  // (Its bound: the caller's — storage's `within(…, WAIT.answer)`; here the marked check gives up after 3 asks.)
  const d = await identity.writing("s2", async () => decides >= 3 || Date.now() > until ? Promise.reject(new Error("given up")) : false);
  assert.ok(decides >= 2, `asked again while none was marked (${decides})`);
  assert.equal(d.writing, null);
  assert.match(String(d.why), /someone put out/, "the refusal names the node's case");
});

test("a space the node is not handed: the mandate handed at once (craftworks:mandate)", async () => {
  events.length = 0;
  const w = world(call => {
    if (call === "frames_decide") return decided(3, [], "unmandated: this node's mandate does not name the space yet");
    if (call === "frames_who") return { who: true };
    throw new Error(`the page asked ${call}`);
  });
  const identity = await (await load(IDENTITY)).start(w.ctx);
  await identity.decide("s3", { write: true });
  assert.ok(events.some(e => e.type === "craftworks:mandate"), "the mandate asked for");
  // CONTROL: a handed space asks nothing more.
  events.length = 0;
  const w2 = world(call => (call === "frames_decide" ? decided(3) : call === "frames_who" ? { who: true } : {}));
  await (await (await load(IDENTITY)).start(w2.ctx)).decide("s4", { write: true });
  assert.ok(!events.some(e => e.type === "craftworks:mandate"), "control: a handed space — no mandate asked");
});

// THE GROUP's generation to write with (`members.group(sp).writing()`, the files' re-key and the account's new seed):
// the node's mark, its secret the identity's (G2c 3b: a space's tree is the node's — the page holds none) — the page
// decides nothing, sends nothing.
test("a group's generation to write with is the node's mark, never the page's", async () => {
  const SECRET = new Uint8Array(32).fill(7);
  const asked = [];
  class Tree {
    generations() {
      return [["6", new Uint8Array(32).fill(6)], ["7", SECRET]];
    }
    placed() {
      return true;
    }
  }
  const auth = {
    check: async () => ({ did: "did:C" }),
    identity: {
      writing: async sp => (asked.push(sp), { writing: 2 ** 24 + 7, why: "" }),
      epochSecrets: async () => [[2 ** 24 + 6, new Uint8Array(32).fill(6)], [2 ** 24 + 7, SECRET]],
      epochHold: async () => {},
      // (A page sending the mark: recorded — the build before sends it from its tree.)
      epochWrite: async e => asked.push(`epochWrite ${e}`),
      spaceMember: async () => ({ spaceMember: { seed: "00", credential: "c" } }),
      readKeyLog: async () => null,
    },
  };
  const G = { default: async () => {}, beekem_member: () => ["cc", "leaf"], BeeGroup: { empty: () => new Tree(), load: () => new Tree(), restore: () => [new Tree(), null, []], saved_unpublished: () => [] } };
  const mods = {
    auth,
    "groups-glue": G,
    "groups-wasm": null,
    "idlog-wasm": null,
    storage: { table: async () => ({ rows: () => [], put: async () => {}, settled: Promise.resolve(), onChange: () => {} }), writersOf: async () => ({ byNode: new Map() }) },
    space: { tableOf: (_sp, n) => n, account: async () => ({ id: "did:C" }), mine: Object.assign(async () => [], { strict: async () => [] }) },
    directory: { onDevices: () => {}, card: async () => null, dataKey: async () => null },
    node: { glue: {}, hex: x => String(x), bytes: x => x, core: {} },
    lifecycle: { transition: () => {}, become: () => {}, job: () => {}, logOnce: () => {} },
  };
  const ctx = {
    require: async n => mods[n],
    optional: async (_w, p, fb) => {
      try {
        return await (typeof p === "function" ? p() : p);
      } catch {
        return typeof fb === "function" ? fb() : fb;
      }
    },
    background: (_w, p) => Promise.resolve(p).catch(() => {}),
    log: () => {},
  };
  const members = await (await load(MEMBERS)).start(ctx);
  const g = members.group({ id: "s5", idBytes: "s5", name: "Space" });
  const w = await g.writing();
  assert.deepEqual(asked, ["s5"], "the node asked, for its space; nothing sent by the page");
  assert.deepEqual(w, [String(2 ** 24 + 7), SECRET], "the node's generation, its secret the identity's");
});

// A COPY THE NODE HOLDS FROM A PAGE's WORD IS SAID WHEN A PAGE FOLLOWS IT (G2c 4a, live k87-resume on 46f07a8): the
// node's `Decided.follow` names a contract it holds from an earlier page's read (the account's key log); the page that
// wrote it closed before its push was said, so the node holds the old state. The page following it now SAYS its state
// once at once — not only on a later push (the key log does not change again: the node never saw its rotation).
test("a contract the node names to follow is said once with its state when followed, with no push", async () => {
  const w = world((call) => {
    if (call === "frames_decide") return { decided: { seq: 1, placed: true, writing: 7, why: "", wanted: [], follow: ["kk"] } };
    if (call === "frames_first_reads") return { firstReads: [] };
    if (call === "frames_who") return { who: true };
    throw new Error(`the page asked ${call}`);
  });
  const identity = await (await load(IDENTITY)).start(w.ctx);
  await identity.decide();
  for (let i = 0; i < 50 && !w.sent.some(x => x.call === "frames_first_reads"); i++) await new Promise(r => setTimeout(r, 10));
  const said = w.sent.filter(x => x.call === "frames_first_reads").map(x => JSON.parse(x.args[0]));
  assert.deepEqual(said, [[["kk", true]]], "the followed contract said with its state, no push needed");
  // (…ONCE A SESSION: named to follow again by every later Decide, never said again for it — only a push says it again.)
  await identity.decide();
  await identity.decide();
  await new Promise(r => setTimeout(r, 100));
  assert.equal(w.sent.filter(x => x.call === "frames_first_reads").length, 1, "a re-follow says nothing again");
});
