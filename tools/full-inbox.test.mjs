// AN ITEM INTO AN INBOX FULL BY ITS BYTES that this page has not read (`packages/bags.js` `drop`): refused as made for a
// bag with room, then the bag is read and the item sent once more over what it holds. (12-29: a person's inbox full of
// long history answers refused every invite.)
// Run with no node and no page:   node --test tools/full-inbox.test.mjs     (`BAGS_JS`: another copy of the file)
import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
const mod = await import(process.env.BAGS_JS ? pathToFileURL(process.env.BAGS_JS).href : new URL("../packages/bags.js", import.meta.url).href);

// `full`: a bag that takes only an item made over what it holds; `never`: one that takes none.
async function page({ full = false, never = false } = {}) {
  const held = new Set();
  const puts = [];
  const hex = b => Buffer.from(b).toString("hex");
  const core = {
    bag_add: (_c, address) => [hex(address), { over: held.has(hex(address)) }, null],
    bag_payloads: (_a, id) => (held.has(id) ? [new Uint8Array(9)] : []),
    frames_follow: () => [null, []],
  };
  const node = {
    core,
    glue: { CraftworksCore: { bag_id: (_c, a) => hex(a), id_name: b => hex(b), inbox_address: b => b } },
    WAIT: { hint: 20, answer: 50 },
    ask: async frames => (puts.push(frames.over), never || (full && !frames.over) ? { kind: "refused", said: "operation_error" } : { kind: "put" }),
    within: p => p,
    listen: () => {},
    onContract: () => {},
    changed: id => held.delete(id),
    contract: async id => (held.add(id), { held: true }),
    bytes: h => new Uint8Array(Buffer.from(h, "hex")),
    setCopies: () => {},
  };
  const ctx = { require: async n => (n === "node" ? node : new Uint8Array(4)), optional: (_w, p, d) => Promise.resolve(p).catch(d), log() {}, failed() {}, background() {} };
  return { bags: await mod.start(ctx), puts };
}
const A = new Uint8Array(32).fill(7);

test("into a full inbox not read here: refused, read, and kept the second time", async () => {
  const p = await page({ full: true });
  await p.bags.drop(A, new Uint8Array(5), "an invite");
  assert.deepEqual(p.puts, [false, true]);
});
test("into one with room: one write, nothing read", async () => {
  const p = await page();
  await p.bags.drop(A, new Uint8Array(5), "an invite");
  assert.deepEqual(p.puts, [false]);
});
test("refused both times: said, never tried a third", async () => {
  const p = await page({ never: true });
  await assert.rejects(p.bags.drop(A, new Uint8Array(5), "an invite"), /an invite: the node said operation_error/);
  assert.equal(p.puts.length, 2);
});
