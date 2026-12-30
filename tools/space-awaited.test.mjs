// WHEN A SPACE IS SAID TO WAIT FOR ITS KEYS (`space.awaited`): joined of late, or this device just logged in with the words.
import test from "node:test";
import assert from "node:assert/strict";
import { start } from "../packages/space.js";

const HERE = "ab".repeat(32), HOUR = 3600e3;
async function awaited({ group = "UNKNOWN", locked = 1, since, owner = "did:them", moves = [], me = "did:me" }) {
  const caps = {
    fault: { Fault: Error },
    auth: { check: { strict: async () => ({ did: me, member: HERE }) } },
    node: { glue: { account_tables: () => "[]" }, hex: x => x, bytes: x => x },
    lifecycle: { state: () => ({ s: group }), journal: async () => moves },
    storage: { lockedIn: () => locked },
  };
  const ctx = { require: async n => caps[n], total: (_, or, f) => async (...a) => { try { return await f(...a); } catch { return or(); } }, optional: async p => p };
  return (await start(ctx)).awaited({ id: "s", since, governance: { owner } });
}
const joined = (ago, device = HERE.slice(0, 16)) => [{ m: "account", event: "joined", device, at: Date.now() - ago }];

test("a device just logged in with the words waits for its spaces' keys, its own spaces' too", async () => {
  assert.equal(await awaited({ moves: joined(60e3) }), true);
  assert.equal(await awaited({ moves: joined(60e3), owner: "did:me" }), true);
  assert.equal(await awaited({ moves: joined(60e3), group: "NOT_HELD" }), true);
});
test("not once it reads, nor for another device's login, an old one, or none", async () => {
  assert.equal(await awaited({ moves: joined(60e3), locked: 0 }), false);
  assert.equal(await awaited({ moves: joined(60e3), group: "HELD" }), false);
  assert.equal(await awaited({ moves: joined(60e3, "cd".repeat(8)) }), false);
  assert.equal(await awaited({ moves: joined(2 * HOUR) }), false);
  assert.equal(await awaited({}), false);
});
test("a space joined of late waits until its group is held and nothing is locked; one's own never does", async () => {
  const since = Date.now() - 60e3;
  assert.equal(await awaited({ since, locked: 0 }), true);
  assert.equal(await awaited({ since, group: "HELD" }), true);
  assert.equal(await awaited({ since, group: "HELD", locked: 0 }), false);
  assert.equal(await awaited({ since: Date.now() - 2 * HOUR }), false);
  assert.equal(await awaited({ since, owner: "did:me" }), false);
});
