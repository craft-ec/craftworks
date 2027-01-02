// A PAGE IN THE BACKGROUND GOES ON WORKING (`packages/awake.js`): a channel only while something long is under way and the page is out of
// view, and a page that stood still says so.
//   node --test tools/awake.test.mjs
import test from "node:test";
import assert from "node:assert/strict";

const on = {};
let agent = "Mozilla/5.0 (X11; Linux x86_64) Chrome/159.0.0.0 Safari/537.36";
Object.defineProperty(globalThis, "navigator", { configurable: true, get: () => ({ userAgent: agent }) });
globalThis.document = { visibilityState: "visible", addEventListener: (k, f) => (on[k] = f) };
globalThis.dispatchEvent = () => (awake.words(), true); // (who is told asks at once)
globalThis.CustomEvent ??= class {};
let open = 0;
globalThis.RTCPeerConnection = class {
  constructor() { open += 1; }
  close() { open -= 1; }
  createDataChannel() { return {}; }
  async setLocalDescription() { this.localDescription = {}; }
  async setRemoteDescription() {}
};
let job = null;
const said = [];
const ctx = { log: (k, d) => said.push(d.what), background: (_w, p) => p, optional: (_w, p, f) => p.catch(f), require: async () => ({ job: (_n, j) => (job = j) }) };
const awake = await (await import("../packages/awake.js")).start(ctx);
const see = s => ((document.visibilityState = s), on.visibilitychange());

test("the channel: only out of view, only with work under way", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  see("hidden");
  assert.equal(open, 0, "nothing under way");
  const [a, b] = [awake.hold("an upload"), awake.hold("another")];
  assert.equal(open, 2);
  a();
  a();
  t.mock.timers.tick(61000);
  assert.equal(open, 2, "one still goes on");
  see("visible");
  t.mock.timers.tick(1);
  assert.equal(open, 0, "looked at: not needed");
  see("hidden");
  assert.equal(open, 2);
  b();
  t.mock.timers.tick(61000);
  assert.equal(open, 0, "over");
});

test("stood still for nine minutes: known, and said; a clock held to one a minute is not that", async t => {
  t.mock.timers.enable({ apis: ["Date"] });
  const over = awake.hold("an upload");
  await new Promise(r => setImmediate(r));
  for (let n = 0; n < 5; n++) t.mock.timers.tick(60000), job.run();
  assert.equal(awake.words(), "");
  t.mock.timers.tick(556000);
  job.run();
  assert.match(awake.words(), /paused this page for 9 minutes/);
  assert.match(said.at(-1), /stood still for 556 s/);
  over();
  t.mock.timers.tick(16 * 60000);
  assert.equal(awake.words(), "", "not for ever");
  // Nothing under way all that time: nothing to say.
  assert.notEqual(job.needs(), true);
  t.mock.timers.tick(600000);
  awake.hold("the next")();
  job.run();
  assert.equal(awake.words(), "");
  see("visible");
});

test("no channel in Edge, nor on a Mac", async () => {
  for (const a of ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/159.0.0.0 Safari/537.36 Edg/159.0.0.0", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/159.0.0.0 Safari/537.36"]) {
    agent = a;
    const one = await (await import("../packages/awake.js")).start(ctx);
    document.visibilityState = "hidden";
    const was = open; // (the other one's, above, lingers)
    const over = one.hold("an upload");
    assert.equal(open, was);
    over();
  }
});
