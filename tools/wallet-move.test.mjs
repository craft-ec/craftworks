// WHAT A REMOVED DEVICE COULD STILL SPEND IS MOVED (packages/tokens.js `moveFromRemoved`; docs/TOKEN.md §7f): after a
// device is removed, the device that removed it makes a new wallet seed and moves every balance the older seeds own to
// it — once, by one page, and nothing is paid from an older seed meanwhile.
// Run with no node and no page:   node --test tools/wallet-move.test.mjs
// NEGATIVE CONTROL: `TOKENS_JS` = the file before (13437349's packages/tokens.js) — every test fails (nothing moves).
import test from "node:test";
import assert from "node:assert/strict";

const TOKENS = process.env.TOKENS_JS ?? new URL("../packages/tokens.js", import.meta.url).href;
const { start } = await import(TOKENS.startsWith("file:") ? TOKENS : `file://${TOKENS}`);
const hex = b => Buffer.from(b).toString("hex");
const T = "77".repeat(32);

// THE ACCOUNT's network: its private `wallet` table and its members table (every device's), and the token's balances by
// one-time owner. `page(member)`: one page of the device `member`.
function account() {
  const wallet = new Map();
  const members = new Map();
  const balances = new Map();
  const sends = [];
  const table = m => ({ rows: () => [...m].map(([key, value]) => ({ key, value })), put: async (k, v) => void m.set(k, v), remove: async k => void m.delete(k), onChange() {} });
  let clock = 0;
  const Core = {
    beacon_id: () => "aa".repeat(32),
    craft_id: () => "cc".repeat(32),
    standing_epoch: () => 1024,
    stealth_public: seed => ({ scan: hex(seed), spend: hex(seed) }),
  };
  async function page(member) {
    const jobs = {};
    const core = {
      beacon_height: () => 5000,
      wallet_private: (_c, _b, _i, _t, owners) => ({ done: { balance: String([...owners].reduce((n, o) => n + (balances.get(hex(o)) ?? 0), 0)) } }),
      wallet_send_private: (_c, _b, _i, id, seed, mine, scan, _spend, amount, _one) => {
        const from = [...mine].map(a => hex(a.slice(84, 116)));
        const to = (++clock).toString(16).padStart(64, "0");
        sends.push({ member, from, to, amount: Number(amount), card: hex(scan), seed: hex(seed) });
        for (const o of from) balances.set(o, 0);
        balances.set(to, Number(amount));
        const a = new Uint8Array(148);
        a.set(Buffer.from(to, "hex"), 84);
        return { done: { announces: [a], rest: [], puts: [] } };
      },
    };
    let card = {};
    const has = {
      "tokens-config": new TextEncoder().encode("{}"),
      beacon: { status: () => ({ id: "aa".repeat(32), height: 5000 }) },
      node: { core, glue: { CraftworksCore: Core }, ask: async () => ({}), read: async () => true, changed() {} },
      auth: { check: Object.assign(async () => ({ did: "did:me", didBytes: new Uint8Array(32), member }), { strict: async () => ({ did: "did:me", didBytes: new Uint8Array(32), member }) }), identity: {} },
      membership: { credentials: async () => [] },
      storage: { table: async name => table(name === "members" ? members : wallet) },
      index: { bag: { chained: async () => {} } },
      directory: { card: async () => ({ pay: card }), setPay: async k => void (card = k) },
      space: { tables: { members: "members" } },
      lifecycle: { job: (name, j) => void (jobs[name] = j) },
    };
    const ctx = { require: async n => has[n] ?? new Uint8Array(0), background: (_w, p) => void p?.catch?.(() => {}), log() {}, failed() {}, optional: async (_w, p, other) => p.catch(other) };
    const tokens = await start(ctx);
    await new Promise(r => setTimeout(r, 5));
    return { purse: tokens.purse, pass: () => jobs["wallet-move"].run(), card: () => card };
  }
  const seed = (b, cut) => wallet.set(`seed/${b.repeat(8)}`, JSON.stringify({ seed: b.repeat(32), epoch: 0, ...(cut ? { cut } : {}) }));
  const holds = (b, to, amount, more = {}) => {
    const a = new Uint8Array(148);
    a.set(Buffer.from(to, "hex"), 84);
    wallet.set(`found/${to}`, JSON.stringify({ a: hex(a), seed: b.repeat(8), token: T, to, done: true, ...more }));
    balances.set(to, amount);
  };
  const removed = (epoch, by) => members.set(`x/gone${epoch}`, JSON.stringify({ epoch, at: 1, by }));
  const seedsHeld = () => [...wallet].filter(([k]) => k.startsWith("seed/")).map(([, v]) => JSON.parse(v));
  return { page, seed, holds, removed, sends, wallet, balances, seedsHeld };
}
const X = "11".repeat(32);
const Y = "22".repeat(32);

test("after a removal the remover makes a new seed and moves every balance to it, once", async () => {
  const a = account();
  a.seed("ab");
  a.holds("ab", X, 30);
  a.holds("ab", Y, 12);
  const p = await a.page("d1");
  await p.pass();
  assert.equal(a.sends.length, 0, "nobody removed: nothing moves");
  a.removed(3, "d1");
  for (let i = 0; i < 5; i++) await p.pass();
  const fresh = a.seedsHeld().find(s => s.cut === 3);
  assert.ok(fresh, "a new seed");
  assert.equal(a.sends.length, 1, "one debit");
  assert.equal(a.sends[0].amount, 42);
  assert.equal(a.sends[0].card, fresh.seed, "to the new seed");
  assert.equal(p.card().scan, fresh.seed, "and payments from now on too");
  const kept = p.purse.found().find(f => f.to === a.sends[0].to);
  assert.equal(kept.seed, fresh.seed.slice(0, 16), "kept found under the new seed");
});

test("only the device that removed moves; two of its pages never both", async () => {
  const a = account();
  a.seed("ab");
  a.holds("ab", X, 30);
  a.removed(3, "d1");
  const other = await a.page("d2");
  for (let i = 0; i < 3; i++) await other.pass();
  assert.equal(a.sends.length + a.seedsHeld().length, 1, "the other device: no seed, no debit");
  const [p, q] = [await a.page("d1"), await a.page("d1")];
  for (let i = 0; i < 4; i++) await Promise.all([p.pass(), q.pass()]);
  assert.equal(a.sends.length, 1, "one debit from two pages");
});

test("nothing is paid from a seed a removed device holds", async () => {
  const a = account();
  a.seed("ab");
  a.holds("ab", X, 30);
  a.removed(3, "d1");
  const other = await a.page("d2");
  assert.deepEqual(await other.purse.privately(T), []);
  a.seed("cd", 3);
  a.holds("cd", Y, 5);
  assert.deepEqual((await other.purse.privately(T)).map(g => g.mine.map(f => f.to)), [[Y]]);
});

test("a second removal moves it all again; an edition's later sales follow", async () => {
  const a = account();
  a.seed("ab");
  a.holds("ab", X, 7, { edition: "ee".repeat(32) });
  a.removed(3, "d1");
  const p = await a.page("d1");
  for (let i = 0; i < 3; i++) await p.pass();
  assert.equal(a.sends.length, 1);
  a.balances.set(X, 4); // a sale after the move
  await p.pass();
  assert.deepEqual(a.sends.map(s => s.amount), [7, 4]);
  for (const [k, v] of a.wallet) if (k.startsWith("found/")) a.wallet.set(k, JSON.stringify({ ...JSON.parse(v), done: true }));
  a.removed(5, "d1");
  for (let i = 0; i < 3; i++) await p.pass();
  assert.equal(a.sends.slice(2).reduce((n, s) => n + s.amount, 0), 11, "what the first new seed held moved on");
  assert.equal(new Set(a.seedsHeld().map(s => s.cut ?? 0)).size, 3);
});
