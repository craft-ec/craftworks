// A DRAFT NOT SAVED IS TRIED AGAIN BY ITSELF, and never written as another account's (`packages/drafts.js`). Before, a
// write that failed waited for the next key typed. Run with no node and no page:   node --test tools/drafts-again.test.mjs
// `DRAFTS_JS`: another copy of the file (the negative control: the one before fails both).
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const on = new Map();
globalThis.addEventListener = (t, f) => (on.get(t) ?? on.set(t, []).get(t)).push(f);
globalThis.document = { addEventListener() {}, querySelector: () => null, body: {}, visibilityState: "visible" };
globalThis.MutationObserver = class { observe() {} };
class HTMLElement {}
class HTMLTextAreaElement extends HTMLElement {
  name = "note";
  value = "";
  closest = q => (q === ".slot-body" || q === "[data-component]" ? { dataset: { component: "box" } } : null);
  getAttribute = () => null;
}
Object.assign(globalThis, { HTMLElement, HTMLTextAreaElement, HTMLInputElement: class extends HTMLElement {} });
const { start } = await import(pathToFileURL(process.env.DRAFTS_JS ?? new URL("../packages/drafts.js", import.meta.url).pathname).href);

const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
async function page() {
  on.clear();
  const puts = [];
  const node = { down: true, account: "did:a" };
  let held = null; // the next save waits, and fails when told
  const hold = () => { let fail; held = new Promise((_, no) => (fail = no)); return e => fail(e); };
  const table = { put: async (k, v) => (puts.push([node.account, JSON.parse(v).v]), held) ? held.finally(() => (held = null)) : (node.down ? Promise.reject(new Error("no answer")) : null), remove: async () => {} };
  const has = { space: { account: { strict: async () => ({ id: node.account }) } }, storage: { table: () => table } };
  const drafts = await start({ require: async n => has[n], optional: (_, p, f) => p.catch(f), failed() {}, log() {}, background() {}, route: "notes" });
  const field = new HTMLTextAreaElement();
  const type = v => ((field.value = v), on.get("input").forEach(f => f({ target: field })));
  return { drafts, puts, node, type, hold };
}
const pass = async ms => (mock.timers.tick(ms), settle());

test("a draft whose save failed is tried again with nothing typed, and stops once it is held", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const { drafts, puts, node, type } = await page();
  type("hello");
  await pass(2000);
  assert.deepEqual([puts.length, drafts.owed()], [1, 1]);
  await pass(5000);
  assert.equal(puts.length, 2, "again after 5 s");
  await pass(5000);
  assert.equal(puts.length, 2, "then twice as long");
  node.down = false;
  await pass(5000);
  assert.deepEqual([puts.length, drafts.owed()], [3, 0]);
  await pass(120_000);
  assert.equal(puts.length, 3);
  mock.timers.reset();
});

test("what one account typed is not written as the next one's", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const { drafts, puts, node, type } = await page();
  type("mine");
  await pass(2000);
  node.account = "did:b";
  node.down = false;
  on.get("craftworks:auth").forEach(f => f({ detail: { did: "did:b" } }));
  await drafts.flush();
  await pass(120_000);
  assert.deepEqual(puts, [["did:a", "mine"]]);
  mock.timers.reset();
});

test("a save still on its way as the account changes, failing after, is not written as the next one's", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const { drafts, puts, node, type, hold } = await page();
  const fail = hold();
  type("mine");
  await pass(2000);
  node.account = "did:b";
  node.down = false;
  on.get("craftworks:auth").forEach(f => f({ detail: { did: "did:b" } }));
  fail(new Error("no answer"));
  await settle();
  await pass(120_000);
  assert.deepEqual([puts, drafts.owed()], [[["did:a", "mine"]], 0]);
  mock.timers.reset();
});
