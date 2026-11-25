// THE LOGIN'S WALK OVER EARLIER BUILDS (`packages/auth.js`, FOUNDATION "Earlier builds on a node", B7): with this
// device's record of the build holding the account, a login after a release asks THAT build (and any newer), never
// every one; with no record, every build — run with no node and no page:   node --test tools/auth-walk.test.mjs
// The two cases are each other's control: the same node of 200 earlier builds, the record present or not.
// `AUTH_JS`, `LIFECYCLE_JS`: other copies of the files to test (the negative control, the build before 11-25: a login
// not naming its account took the member from a stale build and swept the newest one holding it, or did not log in).
import nodeTest, { after } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const failures = [];
const test = (name, fn) =>
  nodeTest(name, async (...a) => {
    try {
      await fn(...a);
    } catch (e) {
      failures.push(name);
      console.error(`FAILED: ${name}\n${e?.stack ?? e}`);
      throw e;
    }
  });
const load = async p => import(p.startsWith("file:") ? p : pathToFileURL(p).href);
const faultMod = await load(new URL("../packages/fault.js", import.meta.url).href);
const lifeMod = await load(process.env.LIFECYCLE_JS ?? new URL("../packages/lifecycle.js", import.meta.url).href);
const authMod = await load(process.env.AUTH_JS ?? new URL("../packages/auth.js", import.meta.url).href);

// THE PAGE's globals auth touches: its stores, events, a document.
const store = () => {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), clear: () => m.clear() };
};
globalThis.localStorage = store();
globalThis.sessionStorage = store();
globalThis.addEventListener ??= () => {};
globalThis.dispatchEvent ??= () => true;
globalThis.document ??= { addEventListener: () => {}, visibilityState: "visible" };
globalThis.CustomEvent ??= class CustomEvent {
  constructor(type, init) {
    this.type = type;
    this.detail = init?.detail;
  }
};

const DID = "did:key:zOwner";
const OTHER = "did:key:zOther";
const NEW = "kNEW";
const logs = [];
const base = {
  log: (what, d) => logs.push(`${what}: ${d?.what ?? ""}`),
  background: (w, p) => Promise.resolve(p).catch(() => {}),
  optional: (w, f, fb) => Promise.resolve().then(() => (typeof f === "function" ? f() : f)).catch(() => (typeof fb === "function" ? fb() : fb)),
  total: (n, fb, f) => f,
};
const fault = await faultMod.start({ ...base, require: async () => { throw new Error("none"); } });
fault.reportTo(() => {});
// (The group's steps are not this test's: none.)
const L = await lifeMod.start({ ...base, require: async n => (n === "fault" ? fault : n === "auth" ? { check: async () => null } : n === "node" ? { glue: { group_steps: () => "[]" } } : Promise.reject(new Error(`no ${n}`))) });
const life = { ...L, MACHINES: L.MACHINES, state: L.state, transition: L.transition, accountsOf: L.accountsOf, keepNow: async () => true };

// A NODE of 200 earlier builds (`p<i>`, newest first) — the owner's on 11-05: one holds the member (`holder`), one other
// lists another account, the rest were unregistered before (missing). Every ask of an earlier build counted.
let run = 0;
function node(holder) {
  run += 1;
  const prior = Array.from({ length: 200 }, (_, i) => `r${run}p${i}:h${i}`);
  const holds = prior[holder];
  const lister = prior[holder + 7];
  const asked = { accountsFrom: [], other: new Set() };
  const id = {
    buildKey: () => NEW,
    who: async () => ({}),
    accounts: async () => ({ accounts: [] }),
    accountsFrom: async p => (asked.accountsFrom.push(p), p === holds ? { accounts: [DID] } : p === lister ? { accounts: [OTHER] } : { missing: true }),
    parkedAccounts: async () => ({ parked: [] }),
    using: async p => (asked.other.add(p), {}),
    inUse: async () => ({ inUse: [] }),
    archived: async () => new Set(),
    registerPrior: async () => ({ said: "not in this test" }),
    unlock: async () => ({ wrongPin: true }),
    handoverFrom: async p => (asked.other.add(p), p === holds ? { handed: { seed: "00", did: "aa", data: null } } : { refused: "not here" }),
    provision: async () => ({ unlocked: { did: "aa", member: "m1", data: null } }),
    moveKeysFrom: async p => (asked.other.add(p), { moved: 0, spaces: 0 }),
    retireFrom: async p => (asked.other.add(p), { retired: true, witnessed: 0 }),
    epochsFrom: async () => ({ kept: 0 }),
    park: async () => ({ parked: true }),
    unregisterPrior: async () => ({ gone: true }),
    lock: async () => ({}),
  };
  const ctx = {
    ...base,
    identityPrior: prior,
    require: async n => {
      if (n === "identity") return id;
      if (n === "node") return { glue: { did_of: () => DID }, hex: x => x, bytes: () => new Uint8Array(1) };
      if (n === "lifecycle") return life;
      if (n === "fault") return fault;
      if (n === "members") return { account: async () => ({ readyToWrite: async () => true }) };
      if (n === "space") return { mine: { strict: async () => [] } };
      throw new Error(`no ${n}`);
    },
  };
  return { ctx, asked, prior, holds };
}
// A LOGIN as the dialog makes it: the accounts listed, one chosen, its PIN.
async function login(n) {
  const auth = await authMod.start(n.ctx);
  const list = await auth.accounts();
  const r = await auth.unlock("1234", DID);
  return { auth, list, r };
}
const recorded = () => JSON.parse(localStorage.getItem("craftworks.auth.held") ?? "null");

test("no record: every earlier build asked for its accounts (the full walk, said), then the build recorded", async () => {
  localStorage.clear();
  logs.length = 0;
  const n = node(3);
  const { list, r } = await login(n);
  assert.ok(r.unlocked, "logged in");
  assert.equal(n.asked.accountsFrom.length, 200, "every build read once");
  assert.ok(list.some(a => a.did === DID && a.prior === n.holds), "the holding build listed");
  assert.ok(logs.some(l => /no record of the build holding an account here: every build/.test(l)), "the full walk is said");
  assert.deepEqual(recorded(), { [DID]: NEW }, "the walk ended: this build recorded as holding the account");
});

test("the record present: a login after a release asks the one build holding the account", async () => {
  localStorage.clear();
  logs.length = 0;
  const n = node(0);
  // (The record the login before wrote — its build is this release's newest earlier one.)
  localStorage.setItem("craftworks.auth.held", JSON.stringify({ [DID]: n.holds.split(":")[0] }));
  const { list, r } = await login(n);
  assert.ok(r.unlocked, "logged in");
  assert.deepEqual(n.asked.accountsFrom, [n.holds], "ONE build asked for its accounts");
  assert.deepEqual([...n.asked.other], [n.holds], "no other build asked anything (B6: only the one moved from)");
  assert.deepEqual(list, [{ did: DID, prior: n.holds }]);
  assert.ok(logs.some(l => /1 earlier build\(s\) read of 200/.test(l)), "the scoped read is said");
  assert.deepEqual(recorded(), { [DID]: NEW }, "the record moved to this build");
});

test("the record names an older build: it and the builds newer than it are read, never one older", async () => {
  localStorage.clear();
  const n = node(4);
  localStorage.setItem("craftworks.auth.held", JSON.stringify({ [DID]: n.holds.split(":")[0] }));
  const { r } = await login(n);
  assert.ok(r.unlocked);
  assert.deepEqual(n.asked.accountsFrom.sort(), n.prior.slice(0, 5).sort(), "the recorded build and the 4 newer");
});

test("a stale record (its build does not list the account): every build, said", async () => {
  localStorage.clear();
  logs.length = 0;
  const n = node(3);
  localStorage.setItem("craftworks.auth.held", JSON.stringify({ [DID]: n.prior[1].split(":")[0] }));
  const { r } = await login(n);
  assert.ok(r.unlocked, "logged in from the build that holds it");
  assert.equal(n.asked.accountsFrom.length, 200);
  assert.ok(logs.some(l => /not listed by the build the record names: every build/.test(l)));
});

test("a record naming a build this release does not list: every build, said", async () => {
  localStorage.clear();
  logs.length = 0;
  const n = node(3);
  localStorage.setItem("craftworks.auth.held", JSON.stringify({ [DID]: "kGONE" }));
  await login(n);
  assert.equal(n.asked.accountsFrom.length, 200);
  assert.ok(logs.some(l => /does not list: every build/.test(l)));
});

test("'another account' on a scoped list reads every build and lists the one this device never logged in to", async () => {
  localStorage.clear();
  const n = node(0);
  localStorage.setItem("craftworks.auth.held", JSON.stringify({ [DID]: n.holds.split(":")[0] }));
  const auth = await authMod.start(n.ctx);
  assert.deepEqual((await auth.accounts()).map(a => a.did), [DID], "scoped: only the recorded account");
  assert.equal(n.asked.accountsFrom.length, 1);
  const every = await auth.accounts({ every: true });
  assert.deepEqual(every.map(a => a.did), [DID, OTHER], "every build: the other account listed too");
  assert.equal(n.asked.accountsFrom.length, 200, "each build read once (the recorded one not again)");
});

// THE MEMBER FROM THE NEWEST BUILD HOLDING IT (FOUNDATION B1, B8, B9; 11-06, v458, the owner's first login): a login
// that does not name its account. A node of builds, newest first, each as `{ lists | cannot, holds }`: what it answers
// asked for its accounts, and the account whose member its PIN opens ("X": the one logging in).
function routed(builds, { current = [] } = {}) {
  run += 1;
  const prior = builds.map((_, i) => `r${run}q${i}:h${i}`);
  const by = new Map(prior.map((p, i) => [p, builds[i]]));
  const ev = []; // every act, in order: [what, build]
  const id = {
    buildKey: () => NEW,
    who: async () => ({}),
    accounts: async () => ({ accounts: current }),
    accountsFrom: async p => ("lists" in by.get(p) ? { accounts: by.get(p).lists } : {}),
    parkedAccounts: async () => ({ parked: [] }),
    using: async () => ({}),
    inUse: async () => ({ inUse: [] }),
    archived: async () => new Set(prior),
    registerPrior: async () => ({ said: "not in this test" }),
    unlock: async () => ({ wrongPin: { triesLeft: 4 } }),
    handoverFrom: async p => (ev.push(["handover", p]), by.get(p).holds === "X" ? { handed: { seed: "00", did: "aa", data: null } } : { wrongPin: { triesLeft: 4 } }),
    provision: async () => ({ unlocked: { did: "aa", member: "m1", data: null } }),
    moveKeysFrom: async (p, _pin, o) => (ev.push([o?.epochsOnly ? "gather" : "keys", p]), { moved: 0, spaces: 0 }),
    retireFrom: async p => (ev.push(["retire", p]), by.get(p).refuse ? { said: "refused" } : by.get(p).holds === "X" ? { retired: true, witnessed: 0 } : { said: "not a member there" }),
    epochsFrom: async () => ({ kept: 0 }),
    park: async () => ({ parked: true }),
    unregisterPrior: async p => (ev.push(["unregister", p]), { gone: true }),
    lock: async () => ({}),
  };
  const ctx = {
    ...base,
    identityPrior: prior,
    require: async n => {
      if (n === "identity") return id;
      if (n === "node") return { glue: { did_of: () => DID }, hex: x => x, bytes: () => new Uint8Array(1) };
      if (n === "lifecycle") return life;
      if (n === "fault") return fault;
      if (n === "members") return { account: async () => ({ readyToWrite: async () => true }) };
      if (n === "space") return { mine: { strict: async () => [] } };
      throw new Error(`no ${n}`);
    },
  };
  return { ctx, ev, prior };
}
const firstOf = (ev, what, p) => ev.findIndex(([w, x]) => w === what && x === p);
const notSweptBeforeRetired = (ev, p) => firstOf(ev, "unregister", p) < 0 || firstOf(ev, "unregister", p) > firstOf(ev, "retire", p);

test("an unnamed login whose account a stale build (cannot say) also holds: the member from the newest build listing it, retired before any sweep", async () => {
  localStorage.clear();
  logs.length = 0;
  // N (lists the owner), a build listing only another account, N-1 (lists the owner), a retired build that cannot say
  // (the owner's stale member), one holding nobody. Two accounts listed, none recorded: not named — the find walk.
  const n = routed([{ lists: [DID], holds: "X" }, { lists: [OTHER], holds: "O" }, { lists: [DID], holds: "X" }, { cannot: true, holds: "X" }, { cannot: true }]);
  const [N, other, N1, stale] = n.prior;
  const auth = await authMod.start(n.ctx);
  const r = await auth.unlock("1234", null);
  assert.ok(r.unlocked, "logged in");
  assert.equal(r.movedFrom, N, `the member moved from N (moved from ${r.movedFrom})`);
  assert.ok(firstOf(n.ev, "keys", N) >= 0 && firstOf(n.ev, "keys", stale) < 0, "its keys from N, never the stale build's");
  assert.ok(firstOf(n.ev, "retire", N) >= 0, "N retired");
  assert.ok(notSweptBeforeRetired(n.ev, N), "N never swept before it was retired");
  assert.ok(firstOf(n.ev, "retire", N1) >= 0, "N-1 (naming the account) retired too");
  assert.equal(n.ev.filter(([w, p]) => p === other && w !== "unregister").length, 0, "B1: nothing asked of the build listing another account");
});

test("an unnamed login, the account listed by N and N-1 only and recorded on this device: the member from N, N retired before any sweep", async () => {
  localStorage.clear();
  logs.length = 0;
  const n = routed([{ lists: [DID, OTHER], holds: "X" }, { lists: [DID], holds: "X" }, { lists: [OTHER], holds: "O" }, { cannot: true }]);
  const [N, N1, other, old] = n.prior;
  // (Both accounts listed; this device's record names the owner's — its login on N-1 wrote it.)
  localStorage.setItem("craftworks.auth.held", JSON.stringify({ [DID]: N1.split(":")[0] }));
  const auth = await authMod.start(n.ctx);
  const r = await auth.unlock("1234", null);
  assert.ok(r.unlocked, `logged in (${JSON.stringify(r)})`);
  assert.equal(r.movedFrom, N, "the member moved from N");
  assert.ok(firstOf(n.ev, "retire", N) >= 0 && firstOf(n.ev, "retire", N1) >= 0, "N and N-1 retired");
  assert.ok(notSweptBeforeRetired(n.ev, N), "N never swept before it was retired");
  assert.equal(n.ev.filter(([w, p]) => p === other && w !== "unregister").length, 0, "B1: nothing asked of the build listing only another account");
  assert.equal(firstOf(n.ev, "handover", old), -1, "no find walk: no PIN to a build that cannot say");
  assert.ok(logs.some(l => /named from the lists/.test(l)), "the naming said");
});

test("'another account' (the person said none listed): never named from the lists — no PIN to a listing build", async () => {
  localStorage.clear();
  const n = routed([{ lists: [DID], holds: "X" }, { cannot: true }]);
  const auth = await authMod.start(n.ctx);
  const r = await auth.unlock("1234", null, { another: true });
  assert.ok(!r.unlocked, "the PIN of a listed account is not taken as another's");
  assert.equal(firstOf(n.ev, "handover", n.prior[0]), -1, "no PIN to the build listing an account");
  assert.ok(firstOf(n.ev, "handover", n.prior[1]) >= 0, "the build that cannot say asked (the find walk)");
});

test("the sweep never unregisters a build naming the account logged in that this login did not retire (B9)", async () => {
  localStorage.clear();
  // N hands the member over but refuses to retire; the build listing another account is swept.
  const n = routed([{ lists: [DID], holds: "X", refuse: true }, { lists: [OTHER], holds: "O" }]);
  const auth = await authMod.start(n.ctx);
  const r = await auth.unlock("1234", DID);
  assert.ok(r.unlocked);
  assert.equal(firstOf(n.ev, "unregister", n.prior[0]), -1, "N (holding the account, not retired) not swept");
  assert.ok(firstOf(n.ev, "unregister", n.prior[1]) >= 0, "a build naming another account swept (the control)");
});

after(() => setTimeout(() => (failures.length && console.error(`${failures.length} failed: ${failures.join("; ")}`), process.exit(failures.length ? 1 : (process.exitCode ?? 0))), 0));
