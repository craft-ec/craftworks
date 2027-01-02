// THE NODE ASKED WHETHER IT HOLDS THIS IDENTITY BUILD (packages/identity.js `start`): the question goes as FRAMES the
// node reads (`frames_who` is `[id, frames]`), its answer is THIS ask's, and a node that holds the build is never sent a
// Register. 12-18/12-19, v466: the ask went as `[id, frames]` whole — an id and an array, nothing the node reads — every
// load waited 10 s on it, then registered (the owner's node logged no delegate request before each Register).
// Run with no node and no page:   node --test tools/identity-held.test.mjs
// NEGATIVE CONTROL: `IDENTITY_JS` = the build before (e416f06's packages/identity.js) — every test fails (the question sent unreadable).
import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { part } from "./parts.mjs";

const load = async p => import(p.startsWith("file:") ? p : pathToFileURL(p).href);
const IDENTITY = process.env.IDENTITY_JS ?? new URL("../packages/identity.js", import.meta.url).href;
const FAULT = new URL("../packages/fault.js", import.meta.url).href;
globalThis.addEventListener = () => {};
globalThis.dispatchEvent = () => true;
globalThis.CustomEvent = class CustomEvent {
  constructor(type, init) {
    this.type = type;
    this.detail = init?.detail;
  }
};
const KEY = "1d".repeat(16);

// THE FAKE NODE, as the real one: it reads only FRAMES (each a frame object made by the core); anything else it never
// answers (here: at once, as the page's wait running out would). `answer(frame)`: what it says to a frame it reads.
function world(answer) {
  const sent = [];
  let n = 0;
  const core = new Proxy(
    { identity_key: () => KEY, frames_together: frames => frames, frames_register_identity: () => [{ call: "frames_register_identity", n: 0 }] },
    { get: (t, k) => t[k] ?? (String(k).startsWith("frames_") ? (...args) => ((n += 1), [n, [{ call: k, args, n }]]) : undefined) },
  );
  const node = {
    whenAnswers: async () => {},
    WAIT: { save: 90000 },
    core,
    glue: {},
    hex: b => b,
    listen: () => {},
    ask: async (frames, match, what) => {
      if (!Array.isArray(frames) || !frames.every(f => f && typeof f === "object" && "call" in f)) {
        sent.push({ call: "UNREADABLE", what });
        throw new Error(`${what}: no answer from the node (it read nothing it was sent)`);
      }
      for (const f of frames) sent.push({ call: f.call });
      const said = answer(frames[0]);
      if (!match(said)) throw Object.assign(new Error(`${what}: no answer from the node (${JSON.stringify(said)})`), { kind: "transient" });
      return said;
    },
    read: async () => true,
    get: async id => (sent.push({ call: "GET", id }), { kind: "got", id }),
    letGo: () => {},
    onContract: () => () => {},
  };
  const mods = { node, "identity-archive": new Uint8Array(0), "identity-wasm": new Uint8Array(8) };
  const asked = [];
  const ctx = {
    log: () => {},
    failed: () => {},
    background: (_w, p) => Promise.resolve(p).catch(() => {}),
    optional: (_w, f, fb) => Promise.resolve().then(() => (typeof f === "function" ? f() : f)).catch(() => (typeof fb === "function" ? fb() : fb)),
    require: async name => {
      const made = await part(name, ctx);
      if (made) return made;
      if (name === "fault") return (mods.fault ??= await (await load(FAULT)).start(ctx));
      asked.push(name);
      return mods[name];
    },
  };
  return { ctx, sent, asked };
}
const registered = { kind: "registered", delegate: KEY };

test("a node that holds this build answers the question, and is sent no Register", async () => {
  const w = world(f =>
    f.call === "frames_who" ? { kind: "identity", answers: [{ id: f.n, answer: { refused: "NoSession" } }] } : f.call === "frames_register_identity" ? registered : { kind: "other" },
  );
  await (await load(IDENTITY)).start(w.ctx);
  assert.deepEqual(w.sent.map(x => x.call), ["frames_who"], "the question read by the node, nothing else sent");
  assert.ok(!w.asked.includes("identity-wasm"), "its 3.2 MB of code never fetched");
});

test("a node without this build says so naming it, and is sent the Register at once", async () => {
  const w = world(f => (f.call === "frames_who" ? { kind: "delegate-missing", delegate: KEY } : f.call === "frames_register_identity" ? registered : { kind: "other" }));
  const id = await (await load(IDENTITY)).start(w.ctx);
  // THE PAGE DOES NOT WAIT FOR IT (12-29): nobody is logged in there, said at once; its code comes behind the page.
  assert.deepEqual(w.sent.map(x => x.call), ["frames_who"]);
  assert.equal(id.here(), false);
  assert.deepEqual(await id.who(), { refused: "NoSession" });
  assert.ok(!w.asked.includes("identity-wasm"), "not fetched before the page is drawn");
});

// WHAT NEEDS THE BUILD WAITS FOR IT, and brings it: registered once for all that ask, then each asked; a session it still
// had is told.
test("a build the node lacks is registered by the first ask that needs it, once", async () => {
  let there = false;
  const yes = f => ({ kind: "identity", answers: [{ id: f.n, answer: f.call === "frames_who" ? { unlocked: { did: "aa" } } : { accounts: [] } }] });
  const w = world(f => (f.call === "frames_register_identity" ? ((there = true), registered) : there ? yes(f) : { kind: "delegate-missing", delegate: KEY }));
  const id = await (await load(IDENTITY)).start(w.ctx);
  const told = [];
  id.whenHere(x => told.push(x));
  const [a, b] = await Promise.all([id.accounts(), id.accounts()]);
  assert.deepEqual([a, b], [{ accounts: [] }, { accounts: [] }]);
  assert.equal(w.sent.filter(x => x.call === "frames_register_identity").length, 1);
  assert.deepEqual(w.sent.slice(0, 3).map(x => x.call), ["frames_who", "frames_register_identity", "frames_who"]);
  assert.ok(id.here());
  assert.deepEqual(told, [{ unlocked: { did: "aa" } }]);
  assert.deepEqual(await id.who(), { unlocked: { did: "aa" } });
});

test("another ask's answer, or another build missing, is not this question's answer", async () => {
  // (The node's frames meet every waiter: an answer to another id, or "no such delegate" for an earlier build, says
  // nothing about this one — silence: asked again, and only then registered.)
  for (const other of [{ kind: "identity", answers: [{ id: 999, answer: {} }] }, { kind: "delegate-missing", delegate: "an-earlier-build" }]) {
    const w = world(f => (f.call === "frames_who" ? other : f.call === "frames_register_identity" ? registered : { kind: "other" }));
    await (await load(IDENTITY)).start(w.ctx);
    assert.deepEqual(w.sent.map(x => x.call), ["frames_who", "frames_who", "frames_register_identity"], JSON.stringify(other));
  }
});

// A BUSY BUILD (12-24, v468, the owner's reload after a login: "Could not load"): waiting on the network it runs nothing
// for up to 75 s, and the node refuses what comes past 8 requests, naming nobody. (NEGATIVE CONTROL: 363a2a31's
// identity.js — the refusal unheard, a Register sent into the same full queue, its refusal the page's failure.)
const busy = { kind: "refused", said: "the node refused the request" };
const here = f => ({ kind: "identity", answers: [{ id: f.n, answer: { refused: "NoSession" } }] });
test("a refusal is a busy build: asked again until it answers, nothing registered; who is logged in the same", async () => {
  let left = 2;
  const w = world(f => (f.call === "frames_who" ? (left-- > 0 ? busy : here(f)) : busy));
  const id = await (await load(IDENTITY)).start(w.ctx);
  assert.deepEqual(w.sent.map(x => x.call), ["frames_who", "frames_who", "frames_who"]);
  left = 1;
  assert.deepEqual(await id.who(), { refused: "NoSession" });
});
test("a build the node lacks, its Register refused: asked and registered again, no failure", async () => {
  let left = 1;
  let there = false;
  const w = world(f => (f.call === "frames_who" ? (there ? here(f) : { kind: "delegate-missing", delegate: KEY }) : f.call !== "frames_register_identity" ? here(f) : left-- > 0 ? busy : ((there = true), registered)));
  const id = await (await load(IDENTITY)).start(w.ctx);
  await id.accounts();
  assert.deepEqual(w.sent.map(x => x.call).slice(0, 5), ["frames_who", "frames_register_identity", "frames_who", "frames_register_identity", "frames_who"]);
});

// AN ACCOUNT's KEY LOG REFUSED WITH NO MORE THAN "operation_error" (12-28, 1.0.0, beside a delegate the node was cutting
// off): sent again, the same state. (NEGATIVE CONTROL: a57327e5's identity.js — the registration ended there.)
test("a registration whose key log the node refuses is sent again, twice at most", async () => {
  for (const [refusals, ends] of [[2, "made"], [3, "refused"]]) {
    let left = refusals;
    const w = world(f => (f.call === "frames_who" ? here(f) : left-- > 0 ? { kind: "refused", said: "operation_error" } : { kind: "put", key: "LOG" }));
    Object.assign((await w.ctx.require("node")).core, {
      words_plan: () => ({ inceptionDid: "did" }),
      join_account: () => ({ did: "did", didBytes: "aa", data: "d", log: { id: "LOG", frames: [{ call: "PUT log", n: 1 }] } }),
    });
    const load1 = w.ctx.require;
    w.ctx.require = async name => (/-wasm$/.test(name) ? new Uint8Array(1) : load1(name));
    const id = await (await load(IDENTITY)).start(w.ctx);
    const real = globalThis.setTimeout;
    globalThis.setTimeout = (g, ms, ...a) => real(g, ms / 100, ...a);
    const got = await id.accountOf(new Uint8Array(16), { fresh: true }).then(() => "made", e => (assert.match(e.message, /refused the account's key log \(operation_error\)/), "refused")).finally(() => (globalThis.setTimeout = real));
    assert.equal(got, ends);
    assert.equal(w.sent.filter(x => x.call === "PUT log").length, 3);
  }
});

// THE READS ITS DELEGATE WAITS ON, told in the same message as an answer this page waits for (`FIRST_ID`): a message a
// question took reaches no listener, so they were got only when asked for again, up to 10 s later (12-25, 0.2.160: a
// newcomer's old messages after 26 s, 11 s on v472). Got at once, and said THERE.
// 12-30: every page asked "who is logged in" twice, one round trip after the other: whether the build is here is the same question.
test("the start's answer serves the first who is logged in: once, never after another ask of the build", async () => {
  const w = world(here);
  const id = await (await load(IDENTITY)).start(w.ctx);
  assert.deepEqual(await id.who(), { refused: "NoSession" });
  assert.deepEqual(w.sent.map(x => x.call), ["frames_who"], "asked once");
  await id.who();
  assert.deepEqual(w.sent.map(x => x.call), ["frames_who", "frames_who"], "asked again the second time");
  const v = world(here);
  const other = await (await load(IDENTITY)).start(v.ctx);
  await other.lock();
  await other.who();
  assert.deepEqual(v.sent.map(x => x.call), ["frames_who", "frames_lock", "frames_who"], "a session that may have moved is asked for");
});

test("the reads told with an answer are got at once", async () => {
  let told = false;
  const w = world(f => {
    const answers = [{ id: f.n, answer: { refused: "NoSession" } }];
    if (told && f.call === "frames_who") answers.push({ id: 0xffffffff, answer: { firstReads: ["aa".repeat(32)] } });
    return { kind: "identity", answers };
  });
  const id = await (await load(IDENTITY)).start(w.ctx);
  await id.who(); // (the start's own answer)
  told = true;
  await id.who();
  await new Promise(r => setTimeout(r, 50));
  // (Said twice since 12-26: still here, at once, then what it got.)
  assert.deepEqual(w.sent.map(x => x.call), ["frames_who", "frames_who", "GET", "frames_first_reads", "frames_first_reads"]);
});

// TWO EARLIER BUILDS ASKED AT ONCE (the login form's list): every frame meets every waiter, and the older build, which
// cannot read the question, answers id 0 — its own answer, never the other's. 12-24, k93-newest-member: OLDEST's "0" was
// taken for MID's, the form listed no account and waited 30 s on OLDEST. (NEGATIVE CONTROL: ffa9696e's identity.js.)
test("a build that cannot read the question answers for itself alone", async () => {
  const [OLD, NEW] = ["01d".repeat(10), "2e3".repeat(10)];
  const w = world(() => {});
  const asked = [];
  const waiting = [];
  // (Every waiter hears every frame, as the page's `ask`; this build says at once that the node holds it.)
  const heard = said => waiting.filter(x => x.match(said)).forEach(x => x.yes(said));
  (await w.ctx.require("node")).ask = ([f], match) =>
    new Promise((yes, no) => {
      asked.push(f);
      waiting.push({ match, yes });
      setTimeout(() => no(new Error("no answer in time")), 200);
      if (f.call === "frames_who") heard({ kind: "identity", delegate: KEY, answers: [{ id: f.n, answer: { refused: "NoSession" } }] });
    });
  const { accountsFrom } = await (await load(IDENTITY)).start(w.ctx);
  const both = Promise.all([accountsFrom(`${NEW}:code`), accountsFrom(`${OLD}:code`)]);
  await new Promise(r => setTimeout(r, 20));
  heard({ kind: "identity", delegate: OLD, answers: [{ id: 0, answer: "unreadable" }] });
  heard({ kind: "identity", delegate: NEW, answers: [{ id: asked.find(f => f.args?.[0] === `${NEW}:code`).n, answer: { accounts: ["X"] } }] });
  assert.deepEqual(await both, [{ accounts: ["X"] }, null]);
});

// THE ACCOUNT's NODE ASKED TO LOOK, as each page load does (12-25: every key its first tables had just asked for was
// dropped by it, and asked again, two round trips a table): what the answer shows unchanged stays held.
// (NEGATIVE CONTROL: ceb5754's identity.js — all three asked again.)
test("a look that changes nothing keeps the keys held; another generation marked drops the newest one's", async () => {
  let writing = 7;
  const w = world(f => {
    const is = answer => ({ kind: "identity", answers: [{ id: f.n, answer }] });
    if (f.call === "frames_table_key_at" && f.args[0] === "sealed") return is({ refused: "no key" });
    if (f.call === "frames_table_key_at") return is({ tableKey: "aa", epoch: f.args[1] === -1 ? writing : f.args[1] });
    if (f.call === "frames_table_key") return is({ tableKey: "bb" });
    if (f.call === "frames_decide") return is({ decided: { writing, placed: true } });
    return is({ refused: "NoSession" });
  });
  w.ctx.require = (req => async n => (n === "node" ? { ...(await req(n)), bytes: x => x } : req(n)))(w.ctx.require);
  const id = await (await load(IDENTITY)).start(w.ctx);
  const ask = async () => (await id.tableKey("notes"), await id.tableKeyAt("notes"), await id.tableKeyAt("notes", 3), await id.tableKeyAt("sealed"));
  const asked = async f => ((w.sent.length = 0), await f(), w.sent.map(x => x.call).filter(c => c.startsWith("frames_table_key")).length);
  assert.equal(await asked(ask), 4);
  assert.equal(await asked(ask), 0, "held");
  await id.decide();
  assert.equal(await asked(ask), 1, "only the one refused is asked again");
  writing = 8;
  await id.decide();
  assert.equal(await asked(ask), 2, "the newest one's, and the one refused");
  await id.grant(["notes"]);
  assert.equal(await asked(ask), 1, "a grant only adds: what was refused before it is asked again");
});

// WHAT THE PAGE WAITS FOR GOES BEFORE UPKEEP's QUESTIONS (12-30, live: a busy node answers this build's questions one at a
// time, 0.3 s each, and Chat's chain of keys waited out every other space's round, the inbox and the journal's keys).
// (NEGATIVE CONTROL: 6bb1b6eb's identity.js — the spaces' rounds and the journal's key go first.)
test("the open page's keys go before other spaces' rounds and keys, and a space's look keeps its keys", async () => {
  const HERE = "11".repeat(32), THERE = "22".repeat(32);
  const w = world(f => {
    const is = answer => ({ kind: "identity", answers: [{ id: f.n, answer }] });
    if (f.call === "frames_table_key_at") return is({ tableKey: "aa", epoch: 7 });
    if (f.call === "frames_decide") return is({ decided: { writing: 7, placed: true } });
    return is({ refused: "NoSession" });
  });
  w.ctx.space = HERE;
  w.ctx.require = (req => async n => {
    if (n !== "node") return req(n);
    const node = await req(n);
    node.core.frames_together = frames => [{ call: "together", all: frames.map(f => f.args[0]), n: frames[0].n }];
    // One message at a time, as a busy build answers; each question of one that carries several is answered.
    let last = Promise.resolve();
    const ask = (frames, match, what) => {
      const f = frames[0];
      const said = last.then(() => new Promise(r => setTimeout(r, 5))).then(() => {
        order.push(f.call === "together" ? f.all.join("+") : `${f.call.replace("frames_", "")} ${f.args?.[0] ?? ""}`.slice(0, 40));
        if (f.call !== "together") return node.ask(frames, match, what);
        return { kind: "identity", answers: f.all.map((_, i) => ({ id: f.n + i, answer: { tableKey: "aa", epoch: 7 } })) };
      });
      last = said.catch(() => {});
      return said;
    };
    return { ...node, bytes: x => x, ask };
  })(w.ctx.require);
  const order = [];
  const id = await (await load(IDENTITY)).start(w.ctx);
  order.length = 0;
  const upkeep = [THERE, "33".repeat(32), "44".repeat(32), "55".repeat(32), "66".repeat(32)].map(s => id.decide(s));
  const journal = id.tableKeyAt("moves-20817");
  await new Promise(r => setTimeout(r, 2));
  const mine = id.tableKeyAt("notes", -1, HERE);
  await mine;
  assert.ok(order.filter(x => x.startsWith("decide")).length <= 1, `the page's key at most behind the one already asked (${order})`);
  await Promise.all([...upkeep, journal]);
  assert.equal(order.filter(x => x.startsWith("decide")).length, 5, "and upkeep's all asked after it");
  order.length = 0;
  await id.decide(HERE);
  await id.tableKeyAt("notes", -1, HERE);
  assert.deepEqual(order.filter(x => /table_key|together/.test(x)), [], `the key held through the look (${order})`);
});

// ONE MESSAGE FOR WHAT IS ASKED TOGETHER (12-30, live v524, Chat: some twenty short questions between login and start, one
// after another), and a newest key asked for again by its own number is the one held.
test("questions of the same moment go in one message; the newest key serves its own generation, and one met is asked for the space's other tables", async () => {
  const HERE = "11".repeat(32);
  let messages = [];
  const w = world(() => ({}));
  const node = await w.ctx.require("node");
  const answers = f => ({ id: f.n, answer: f.call === "frames_table_key_at" ? { tableKey: "aa", epoch: f.args[1] === -1 ? 7 : f.args[1] } : { refused: "NoSession" } });
  node.bytes = x => x;
  node.ask = async frames => (messages.push(frames.map(f => (f.call === "frames_table_key_at" ? `${f.args[0]} ${f.args[1]}` : f.call))), { kind: "identity", answers: frames.map(answers) });
  const id = await (await load(IDENTITY)).start(w.ctx);
  messages = [];
  await Promise.all([id.tableKeyAt("x-a", -1, HERE), id.tableKeyAt("x-b", -1, HERE), id.deviceMember(new Uint8Array(32))]);
  assert.deepEqual(messages, [["x-a -1", "x-b -1", "frames_device_member"]]);
  messages = [];
  assert.equal((await id.tableKeyAt("x-a", 7, HERE)).epoch, 7);
  await new Promise(r => setTimeout(r, 40));
  assert.deepEqual(messages, [], "the newest one's own number: held, for its other tables too");
  await id.tableKeyAt("x-a", 3, HERE);
  assert.deepEqual(messages, [["x-a 3", "x-b 3"]], "an older one, met in one table");
});
