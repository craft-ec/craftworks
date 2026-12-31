// A SAVE THIS NODE HOLDS IS GONE ON WITH, and what no other node has said it has is SENT AGAIN (`packages/node.js` `goneOn`,
// `packages/sending.js`): 12-29, one silent node made a save wait 75 s that was on one's own node in milliseconds.
//   node --test tools/sending.test.mjs
import test, { after } from "node:test";
import assert from "node:assert/strict";
const load = p => import(new URL(`../packages/${p}.js`, import.meta.url).href);
const [faultMod, nodeMod, sendingMod] = await Promise.all(["fault", "node", "sending"].map(load));
globalThis.addEventListener ??= () => {};
globalThis.dispatchEvent ??= () => true;
globalThis.CustomEvent ??= class { constructor(type) { this.type = type; } };
globalThis.location ??= { protocol: "http:", host: "127.0.0.1:1", hostname: "127.0.0.1" };
const wait = ms => new Promise(r => setTimeout(r, ms));
// THE NODE: holds a put at once, answers it when `say(id)` is called; a GET of what it holds is answered, of anything else not.
const [A, B, D] = ["aa".repeat(32), "bb".repeat(32), "dd".repeat(32)]; // (D: a table open in the page)
const held = new Set();
let gets = 0;
let sock, first;
const socks = []; // (the side ones, closed at the end)
globalThis.WebSocket = class {
  constructor() { sock = this; first ? socks.push(this) : (first = this); setTimeout(() => this.onopen?.(), 0); }
  say(o) { this.onmessage?.({ data: new TextEncoder().encode(JSON.stringify(o)).buffer }); }
  send(f) {
    if (f.get) return void ((gets += 1), held.has(f.get) && setTimeout(() => this.say(f.get === D ? { kind: "tail", id: f.get } : { kind: "got", id: f.get }), 1));
    if (!f.lost) held.add(f.id);
  }
  close() { this.onclose?.(); }
};
const hexOf = b => Buffer.from(b).toString("hex");
const glue = {
  default: async () => {},
  hex_of: hexOf,
  bytes_of: h => new Uint8Array(Buffer.from(h, "hex")),
  ws_url: () => "ws://x",
  CraftworksCore: class {
    take(d) { return new TextDecoder().decode(d); }
    take_got() { return null; }
    frames_get(id) { return [hexOf(id), [{ get: hexOf(id) }]]; }
  },
};
let fault;
const ctx = {
  params: new URLSearchParams(), log: () => {}, failed: () => {},
  background: (w, p) => Promise.resolve(p).catch(() => {}),
  optional: (w, f, fb) => Promise.resolve().then(() => (typeof f === "function" ? f() : f)).catch(() => (typeof fb === "function" ? fb() : fb)),
  require: async n => (n === "fault" ? fault : n === "core-glue" ? glue : new Uint8Array(0)),
};
fault = await faultMod.start(ctx);
fault.reportTo(() => {});
const node = await nodeMod.start(ctx);
node.WAIT.own = 30;
const put = (id, o = {}, f = {}, ms = 1000) => node.ask([{ id, byteLength: 90000, ...f }], x => (x.kind === "put" && x.key === id) || x.kind === "refused", id, ms, null, o);

test("not answered, and on this node: gone on with, said to be on its way; its answer still comes", async () => {
  let told;
  node.onItsWay(x => (told = x));
  const a = await put(A, { own: A });
  assert.deepEqual(a, { kind: "put", onItsWay: true });
  assert.equal(told.id, A);
  sock.say({ kind: "put", key: A });
  assert.equal((await told.answer).key, A);
});
test("answered in time: nothing looked for", async () => {
  gets = 0;
  const p = put(A, { own: A });
  await wait(5);
  sock.say({ kind: "put", key: A });
  assert.equal((await p).key, A);
  await wait(60);
  assert.equal(gets, 0);
});
test("not on this node either: waited for as ever, and a refusal is the save's", async () => {
  const p = put(B, { own: B }, { lost: true });
  await wait(80);
  sock.say({ kind: "refused", said: "no" });
  assert.equal((await p).kind, "refused");
  await assert.rejects(put(B, { own: B }, { lost: true }), e => e.kind === "transient");
});
test("a table's own first write, open here: gone on with too", async () => {
  assert.equal((await put(D, { own: D })).onItsWay, true);
});
test("`quiet`: gone on with, and not told", async () => {
  let told = 0;
  node.onItsWay(() => told++);
  assert.equal((await put(A, { own: A, quiet: true })).onItsWay, true);
  assert.equal(told, 0);
});
test("without `own` nothing is gone on with", async () => {
  await assert.rejects(put(A), e => e.kind === "transient");
});

test("without the bound its place is given back once it is gone on with", async () => {
  const C = i => i.toString(16).padStart(64, "0");
  const old = Array.from({ length: 4 }, (_, i) => put(C(i + 100), { own: C(i + 100) }, {}, 5000));
  await wait(1100);
  const next = put(C(5), { own: C(5), bulk: true }); // (one nobody waits for may be the fifth on the main connection)
  await wait(5);
  first.say({ kind: "put", key: C(5) }); // (on the main connection, answered before four older ones: no bound)
  await next;
  await wait(2100); // (…and the four still wait)
  const many = Array.from({ length: 40 }, (_, i) => put(C(i + 10), { own: C(i + 10) }));
  const t0 = performance.now();
  await Promise.all([...old, ...many]);
  assert.ok(performance.now() - t0 < 400, `${performance.now() - t0} ms`);
});

// (The clock `ms` further on.)
const clock = performance.now;
const late = ms => { const was = performance.now; performance.now = () => was.call(performance) + ms; };
after(() => (performance.now = clock));
// SENDING, over a node of its own: `answers`: what each time of sending again gives.
async function sending({ rows = {}, answers = ["put"], loggedIn = true, holds = () => true, queued = 0, put = null } = {}) {
  const st = { rows: new Map(Object.entries(rows)), sent: [], jobs: {}, tasks: [], on: null };
  const t = { settled: Promise.resolve(), rows: () => [...st.rows].map(([key, value]) => ({ key, value })), putRows: async r => (await put?.(), r).forEach(([k, v]) => (v === null ? st.rows.delete(k) : st.rows.set(k, v))) };
  const parts = {
    node: {
      WAIT: { own: 8000, save: 90000 }, bytes: x => x, onItsWay: f => (st.on = f), whole: async id => holds(id),
      core: { frames_again: id => [id, [{ id }]] }, hex: x => x, glue: { CraftworksCore: { id_bytes: x => x } },
      ask: async (_f, m, w, _ms, _s, o = {}) => (queued && late(queued), o.begun?.(), st.sent.push(_f[0].id), (answers.length > 1 ? answers.shift() : answers[0]) === "put" ? { kind: "put", key: _f[0].id } : { kind: "refused" }),
    },
    fault: { Fault: fault.Fault, attempt: async (_s, _w, f, { policy }) => { for (let n = 1; ; n++) try { return await f(); } catch (e) { if (n >= policy.transient.tries) throw e; } } },
    storage: { table: async () => t }, space: { account: async () => (loggedIn ? {} : null) },
    tasks: { add: x => (st.tasks.push(x.what), { update: y => st.tasks.push(y.what), drop: () => st.tasks.push(null), fail: (why, o) => st.tasks.push({ why, ...o }) }) },
    drafts: { holds: f => (st.holds = f) }, lifecycle: { job: (n, j) => (st.jobs[n] = j) },
  };
  st.s = await sendingMod.start({ ...ctx, require: async n => parts[n] });
  return st;
}
test("on its way: counted, the page held until there is a row for the next one, nothing said; the row gone once another node has it", async () => {
  const st = await sending();
  let answer;
  st.on({ id: A, answer: new Promise(r => (answer = r)) });
  assert.equal(st.s.count(), 1);
  assert.equal(st.holds(), true);
  await wait(1100);
  assert.ok(st.rows.has(A));
  assert.equal(st.holds(), false, "noted: the next page goes on with it");
  answer({ kind: "put" });
  await wait(1100);
  assert.equal(st.s.count(), 0);
  assert.deepEqual(st.tasks, []);
  assert.deepEqual(st.sent, []);
  assert.equal(st.rows.size, 0);
});
test("its answer a refusal or none: sent again until taken; never taken, its row stays for the next page", async () => {
  let st = await sending({ answers: ["refused", "refused", "put"] });
  st.on({ id: A, answer: Promise.resolve({ kind: "refused" }) });
  await wait(1100);
  assert.equal(st.sent.length, 3);
  assert.equal(st.rows.size, 0);
  st = await sending({ answers: ["refused"] });
  st.on({ id: A, answer: Promise.reject(new Error("no answer")) });
  await wait(1100);
  assert.equal(st.sent.length, 5);
  assert.ok(st.rows.has(A));
  assert.equal(st.s.count(), 0);
});
test("nobody takes any: a few are tried, not each of them; one takes them again: all go", async () => {
  const ids = Array.from({ length: 60 }, (_, i) => i.toString(16).padStart(64, "0"));
  const lost = () => Promise.reject(new Error("no answer"));
  let st = await sending({ answers: ["refused"] });
  for (const id of ids) st.on({ id, answer: lost() });
  await wait(1200);
  assert.ok(st.sent.length <= 20, "5 rounds of 4 at most");
  assert.equal(new Set(st.sent).size, st.sent.length, "never the same ones while others wait");
  assert.equal(st.rows.size, 60);
  assert.equal(st.s.count(), 0);
  st = await sending({ answers: [...Array(12).fill("refused"), "put"] });
  for (const id of ids) st.on({ id, answer: lost() });
  await wait(1200);
  assert.equal(st.sent.length, 72);
  assert.equal(st.rows.size, 0);
});
test("an earlier page's: three rounds that nobody took anything of end it", async () => {
  const rows = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [i.toString(16).padStart(64, "0"), JSON.stringify({ since: Date.now(), next: 1, n: 0 })]));
  const st = await sending({ rows, answers: ["refused"] });
  await st.jobs.sending.run();
  assert.equal(st.sent.length, 12);
  assert.equal(st.rows.size, 60);
});
test("an answer that came late is no other node's word: sent again", async () => {
  const st = await sending();
  const real = performance.now;
  st.on({ id: A, answer: new Promise(r => setTimeout(() => ((performance.now = () => real.call(performance) + 60000), r({ kind: "put" })), 5)) });
  await wait(50);
  performance.now = real;
  await wait(50);
  assert.deepEqual(st.sent, [A]);
});
test("one that waited long for its turn in the page, then was taken at once, is not sent again", async () => {
  const st = await sending({ queued: 60000 });
  st.on({ id: A, answer: Promise.reject(new Error("no answer")) });
  await wait(1100);
  assert.deepEqual(st.sent, [A]);
  assert.equal(st.rows.size, 0);
});
test("not noted (nobody logged in): the page is needed, and says so after a minute", async () => {
  const st = await sending({ loggedIn: false });
  const real = setTimeout;
  let later;
  globalThis.setTimeout = (f, ms) => (ms === 60000 ? ((later = f), 0) : real(f, ms));
  st.on({ id: A, answer: new Promise(() => {}) });
  globalThis.setTimeout = real;
  assert.deepEqual(st.tasks, []);
  later();
  assert.equal(st.holds(), true);
  assert.match(st.tasks[0], /1 part left/);
});
test("what an earlier page left is sent again and its row taken away; one just noted, or not held here, stays", async () => {
  const at = ms => JSON.stringify({ since: Date.now() - ms, next: Date.now() - ms + 120000, n: 0 });
  const st = await sending({ rows: { [A]: at(300000), [B]: at(1000), cc: at(300000), dd: at(8 * 864e5) }, holds: id => id === A });
  await st.jobs.sending.run();
  assert.deepEqual(st.sent, [A]);
  assert.deepEqual([...st.rows.keys()].sort(), [B, "cc"].sort());
});
test("a later round is noted before it is sent, its pauses grow, and after the last it stops and says so", async () => {
  const day = 864e5;
  const row = (due, n) => JSON.stringify({ since: Date.now() - 4 * day, next: Date.now() - due, n });
  let st = await sending({ rows: { [A]: row(-60e3, 1), [B]: row(1000, 1) }, answers: ["refused"] });
  await st.jobs.sending.run();
  assert.deepEqual(st.sent, [B], "only what is due");
  assert.equal(JSON.parse(st.rows.get(B)).n, 2);
  assert.ok(JSON.parse(st.rows.get(B)).next > Date.now() + 59 * 60e3, "an hour, after ten minutes");
  await st.jobs.sending.run();
  assert.deepEqual(st.sent, [B], "just sent: not again");
  st = await sending({ rows: { [A]: row(1000, 5) }, answers: ["refused", "put"] });
  await st.jobs.sending.run();
  assert.equal(st.sent.length, 1);
  assert.equal(st.rows.size, 0);
  const said = st.tasks.at(-1);
  assert.match(said.why, /own node/);
  await said.retry();
  await wait(1100);
  assert.equal(st.sent.length, 2);
  assert.equal(st.s.count(), 0);
});
after(() => socks.forEach(s => s.close()));

test("a write this node deleted before another had it: sent from the page, which holds it until then", async () => {
  let here = true;
  const st = await sending({ holds: () => here, answers: ["refused", "put"] });
  here = false;
  st.on({ id: "x", what: "w", frames: [{ id: "x", byteLength: 10 }], answer: Promise.resolve({ kind: "refused" }) });
  await new Promise(r => setTimeout(r, 1300));
  assert.deepEqual(st.sent, ["x", "x"], "sent until another node had it");
  assert.equal(st.rows.has("x"), false, "nothing left owed");
  assert.equal(st.s.count(), 0);
  // CONTROL: not held by the page (an earlier page's): nothing to send, its row stays.
  st.on({ id: "y", what: "w", answer: Promise.resolve({ kind: "refused" }) });
  await new Promise(r => setTimeout(r, 1300));
  assert.deepEqual(st.sent, ["x", "x"]);
  assert.equal(st.rows.has("y"), true);
});

test("the notes are saved one at a time: a save of them not answered holds the next one", async () => {
  let n = 0, give;
  const st = await sending({ answers: ["refused"], put: () => (n++, n === 1 ? new Promise(r => (give = r)) : null) });
  const on = id => st.on({ id, what: "w", answer: new Promise(() => {}) });
  on("a");
  await new Promise(r => setTimeout(r, 1100));
  for (const id of ["b", "c", "d"]) on(id), await new Promise(r => setTimeout(r, 1100));
  assert.equal(n, 1, "one save while it is not answered");
  give();
  await new Promise(r => setTimeout(r, 1100));
  assert.equal(n, 2, "then one for the three");
  assert.deepEqual([...st.rows.keys()].sort(), ["a", "b", "c", "d"]);
});
