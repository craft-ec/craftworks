// A SCREEN CHANGED WHILE A PERSON TYPES IN IT is drawn when they stop, and not read over and over until then
// (`packages/runtime.js` `ctx.view`; 12-25: with its answer at hand it read again at once, for ever, and the page froze).
//   node --test tools/view-typing.test.mjs
import test from "node:test";
import assert from "node:assert/strict";

const page = new EventTarget();
globalThis.addEventListener = (...a) => page.addEventListener(...a);
globalThis.removeEventListener = (...a) => page.removeEventListener(...a);
globalThis.document = { activeElement: null };
globalThis.Node = class {};
const { install } = await import("../packages/runtime.js");
const wait = ms => new Promise(r => setTimeout(r, ms));

test("changed while typing: read once, drawn when they stop", async () => {
  const ctx = { require: async () => ({}), say: String };
  install(ctx, { handled: (w, e) => assert.fail(`${w}: ${e}`), stateOf: () => "failed", theme: async () => ({}) });
  const el = Object.assign(new EventTarget(), { isConnected: true, replaceChildren() {}, contains: () => true, querySelector: () => null });
  let [held, reads, value, drawn] = [false, 0, "one", []];
  const v = ctx.view(el, {
    hold: () => held,
    // (Past 1000 reads it fails, so that this test ends where the page did not.)
    read: async () => (++reads > 1000 ? Promise.reject(new Error("read without end")) : [value]),
    draw: ([x]) => void drawn.push(x),
  });
  await wait(20);
  held = true;
  value = "two";
  reads = 0;
  v.refresh();
  await wait(700);
  assert.equal(reads, 1, "read again while they type");
  assert.deepEqual(drawn, ["one"]);
  held = false;
  await wait(600);
  assert.deepEqual(drawn, ["one", "two"]);
  held = true;
  value = "three";
  v.refresh();
  await wait(20);
  held = false;
  el.dispatchEvent(new Event("focusout"));
  await wait(20);
  assert.deepEqual(drawn, ["one", "two", "three"], "leaving the field draws it at once");
  v.stop();
});
