// THE LOGIN'S WALK OVER EARLIER BUILDS (`packages/auth.js`, FOUNDATION "Earlier builds on a node", B1, B7, B8, B9): run
// with no node and no page:   node --test tools/auth-walk.test.mjs
// The page has NO store (B7: the node shell's frame is sandboxed without allow-same-origin — every browser store throws,
// as here): a login reads every build once, and the account it names when the person names none is DERIVED from the
// lists — the one the newest build listing accounts lists alone; otherwise the person picks. The find walk is only for
// an account no build lists.
// `AUTH_JS`, `LIFECYCLE_JS`: other copies of the files to test (the negative control: the build before 11-25 kept a
// localStorage record that never wrote, and found-walked an unnamed login the lists could not name).
import nodeTest, { after } from "node:test";
import { part } from "./parts.mjs";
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

// THE PAGE's globals auth touches: events, a document — and its stores, which REFUSE as the sandboxed frame's do (11-25,
// fx: "The document is sandboxed and lacks the 'allow-same-origin' flag"). Every touch counted.
let storeTouched = 0;
for (const k of ["localStorage", "sessionStorage"])
  Object.defineProperty(globalThis, k, {
    configurable: true,
    get: () => {
      storeTouched += 1;
      throw new Error(`Failed to read the '${k}' property from 'Window': The document is sandboxed and lacks the 'allow-same-origin' flag.`);
    },
  });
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
  cache: async (map, key, make) => (map.has(key) || map.set(key, make()), map.get(key)),
};
const fault = await faultMod.start({ ...base, require: async () => { throw new Error("none"); } });
fault.reportTo(() => {});
// (The group's steps are not this test's: none.)
const L = await lifeMod.start({ ...base, require: async n => (await part(n, base)) ?? (n === "fault" ? fault : n === "auth" ? { check: async () => null } : n === "node" ? { glue: { group_steps: () => "[]" } } : Promise.reject(new Error(`no ${n}`))) });
const life = { ...L, MACHINES: L.MACHINES, state: L.state, transition: L.transition, accountsOf: L.accountsOf, keepNow: async () => true, job: () => {} };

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
    moveKeysFrom: async p => (asked.other.add(p), { moved: 0, spaces: 0, whole: true }),
    closePinFrom: async () => ({ kept: true }),
    retireFrom: async p => (asked.other.add(p), { retired: true }),
    epochsFrom: async () => ({ kept: 0 }),
    park: async () => ({ parked: true }),
    unregisterPrior: async () => ({ gone: true }),
    lock: async () => ({}),
    parkedFrom: async () => ({ parked: [] }),
    lockFrom: async () => ({ loggedOut: true }),
  };
  const ctx = {
    ...base,
    identityPrior: prior,
    require: async n => {
      if (n === "identity") return id;
      if (n === "node") return { glue: { did_of: () => DID }, hex: x => x, bytes: () => new Uint8Array(1) };
      if (n === "lifecycle") return life;
      if (n === "fault") return fault;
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

test("no store: a chosen account's login reads every build once (said), its PIN to the one build listing it, and touches no browser store", async () => {
  logs.length = 0;
  storeTouched = 0;
  const n = node(3);
  const { list, r } = await login(n);
  assert.ok(r.unlocked, "logged in");
  assert.equal(n.asked.accountsFrom.length, 200, "every build read once");
  assert.ok(list.some(a => a.did === DID && a.prior === n.holds), "the holding build listed");
  assert.ok(logs.some(l => /200 earlier build\(s\) read in .* every build/.test(l)), "the full read is said");
  assert.equal(storeTouched, 0, "no browser store touched (the frame has none)");
});

// THE MEMBER FROM THE NEWEST BUILD HOLDING IT (FOUNDATION B1, B8, B9; 11-06, v458, the owner's first login): a login
// that does not name its account. A node of builds, newest first, each as `{ lists | cannot, holds }`: what it answers
// asked for its accounts, and the account whose member its PIN opens ("X": the one logging in).
function routed(builds, { current = [], kept = [], ownPin = false, inUse = async () => ({ inUse: [] }) } = {}) {
  run += 1;
  const prior = builds.map((_, i) => `r${run}q${i}:h${i}`);
  const by = new Map(prior.map((p, i) => [p, builds[i]]));
  const ev = []; // every act, in order: [what, build]
  const marks = []; // the builds marked in use
  const parks = []; // the lists kept HERE for the earlier builds: [build, accounts]
  const id = {
    buildKey: () => NEW,
    who: async () => ({}),
    accounts: async () => ({ accounts: current }),
    accountsFrom: async p => (by.get(p).gone && !by.get(p).back ? { missing: true } : by.get(p).late > 0 ? ((by.get(p).late -= 1), { silent: true }) : "lists" in by.get(p) ? { accounts: by.get(p).lists } : {}),
    parkedAccounts: async () => ({ parked: kept.map(([i, accounts]) => ({ prior: prior[i] ?? i(prior), accounts })) }),
    parkedFrom: async p => (by.get(p).keptLate > 0 ? ((by.get(p).keptLate -= 1), { silent: true }) : { parked: (by.get(p).kept ?? []).map(([i, accounts]) => ({ prior: prior[i], accounts })) }),
    lockFrom: async p => (ev.push(["lock", p]), { loggedOut: true }),
    // (`alone`: a build that finds a member by its PIN alone, v467 and older.)
    closePinFrom: async p => (by.get(p).alone ? (ev.push(["closePin", p]), { replaced: true }) : { kept: true }),
    using: async p => (marks.push(p), {}),
    inUse: () => inUse(prior, ev),
    archived: async () => new Set(prior),
    registerPrior: async p => (by.get(p).gone ? ((by.get(p).back = true), ev.push(["register", p]), { registered: true }) : { said: "not in this test" }),
    unlock: async (_pin, did) => (current.includes(did) && ownPin ? { unlocked: { did: "aa" } } : { wrongPin: { triesLeft: 4 } }),
    handoverFrom: async p => (ev.push(["handover", p]), by.get(p).holds === "X" ? { handed: { seed: "00", did: "aa", data: null } } : { wrongPin: { triesLeft: 4 } }),
    provision: async () => ({ unlocked: { did: "aa", member: "m1", data: null } }),
    moveKeysFrom: async (p, _pin, _did, o) => (ev.push([o?.epochsOnly ? "gather" : "keys", p]), { moved: 0, spaces: 0, whole: !by.get(p).partly }),
    retireFrom: async p => (ev.push(["retire", p]), by.get(p).refuse ? { said: "refused" } : by.get(p).holds === "X" ? { retired: true } : { wrong: true, said: "not a member there" }),
    epochsFrom: async () => ({ kept: 0 }),
    park: async (p, accounts) => (parks.push([p, accounts]), { parked: true }),
    unregisterPrior: async p => (Object.assign(by.get(p), { gone: true, back: false }), ev.push(["unregister", p]), { gone: true }),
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
      if (n === "space") return { mine: { strict: async () => [] } };
      throw new Error(`no ${n}`);
    },
  };
  return { ctx, ev, parks, marks, prior };
}
const firstOf = (ev, what, p) => ev.findIndex(([w, x]) => w === what && x === p);
const notSweptBeforeRetired = (ev, p) => firstOf(ev, "unregister", p) < 0 || firstOf(ev, "unregister", p) > firstOf(ev, "retire", p);

test("an unnamed login whose account a stale build (cannot say) also holds: the member from the newest build listing it, retired before any sweep", async () => {
  logs.length = 0;
  // N (lists the owner), a build listing only another account, N-1 (lists the owner), a retired build that cannot say
  // (the owner's stale member), one holding nobody. N, the newest build listing accounts, lists the owner alone: named.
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

test("an unnamed login, the newest build listing accounts lists two (fw's state): not named — the person picks; no PIN anywhere, no find walk", async () => {
  logs.length = 0;
  const n = routed([{ lists: [DID, OTHER], holds: "X" }, { lists: [DID], holds: "X" }, { lists: [OTHER], holds: "O" }, { cannot: true, holds: "X" }]);
  const auth = await authMod.start(n.ctx);
  assert.equal(auth.namedOf(await auth.accounts()), null, "nothing preselected");
  const r = await auth.unlock("1234", null);
  assert.ok(r.choose && !r.unlocked, `the person is asked to pick (${JSON.stringify(r)})`);
  assert.deepEqual(n.ev.filter(([w]) => w === "handover"), [], "no PIN to any earlier build (B1: none named; the find walk is not the person's pick)");
  assert.ok(logs.some(l => /not nameable \(2 listed\): the person picks/.test(l)), "said");
});

test("the same node, the person PICKS the account on the list: its PIN to N, the newest build listing it; the member from N, N retired before any sweep", async () => {
  const n = routed([{ lists: [DID, OTHER], holds: "X" }, { lists: [DID], holds: "X" }, { lists: [OTHER], holds: "O" }, { cannot: true, holds: "X" }]);
  const [N, N1, other, old] = n.prior;
  const auth = await authMod.start(n.ctx);
  const r = await auth.unlock("1234", DID);
  assert.ok(r.unlocked, `logged in (${JSON.stringify(r)})`);
  assert.equal(r.movedFrom, N, "the member moved from N");
  assert.ok(firstOf(n.ev, "retire", N) >= 0 && firstOf(n.ev, "retire", N1) >= 0, "N and N-1 retired");
  assert.ok(notSweptBeforeRetired(n.ev, N), "N never swept before it was retired");
  assert.equal(n.ev.filter(([w, p]) => p === other && w !== "unregister").length, 0, "B1: nothing asked of the build listing only another account");
  assert.equal(firstOf(n.ev, "handover", old), -1, "no find walk: no PIN to a build that cannot say");
});

test("THE DEFAULT ACCOUNT (namedOf): this build's alone first; else the newest earlier build listing accounts, alone; several or none: none", async () => {
  const n = routed([{ cannot: true }, { lists: [DID], holds: "X" }, { lists: [OTHER, DID], holds: "O" }]);
  const auth = await authMod.start(n.ctx);
  const list = await auth.accounts();
  assert.deepEqual(list.map(a => a.did), [DID, OTHER], "each account under the newest build listing it");
  assert.equal(auth.namedOf(list), DID, "the newest earlier build listing accounts lists DID alone");
  assert.equal(auth.namedOf([{ did: OTHER, prior: null }, ...list]), OTHER, "this build's own account first (used since the release)");
  assert.equal(auth.namedOf([{ did: OTHER, prior: null }, { did: "did:key:z3", prior: null }, ...list]), null, "this build lists two: none");
  assert.equal(auth.namedOf([]), null, "nothing listed: none");
});

test("an unnamed login, the named account's PIN wrong: a wrong PIN — no find walk to builds that cannot say", async () => {
  // N lists DID; its handover refuses this PIN (it is not DID's); an older build cannot say and would take it.
  const n = routed([{ lists: [DID], holds: "O" }, { cannot: true, holds: "X" }]);
  const auth = await authMod.start(n.ctx);
  const r = await auth.unlock("1234", null);
  assert.ok(r.wrongPin && !r.unlocked, `a wrong PIN (${JSON.stringify(r)})`);
  assert.equal(firstOf(n.ev, "handover", n.prior[1]), -1, "no PIN to the build that cannot say");
});

test("an unnamed login, NO build lists any account (k93's step on MID): the find walk — the member from the build that cannot say", async () => {
  const n = routed([{ cannot: true }, { cannot: true, holds: "X" }]);
  const auth = await authMod.start(n.ctx);
  const r = await auth.unlock("1234", null);
  assert.ok(r.unlocked, `logged in (${JSON.stringify(r)})`);
  assert.equal(r.movedFrom, n.prior[1]);
});

test("'another account' (the person said none listed): never named from the lists — no PIN to a listing build", async () => {
  const n = routed([{ lists: [DID], holds: "X" }, { cannot: true }]);
  const auth = await authMod.start(n.ctx);
  const r = await auth.unlock("1234", null, { another: true });
  assert.ok(!r.unlocked, "the PIN of a listed account is not taken as another's");
  assert.equal(firstOf(n.ev, "handover", n.prior[0]), -1, "no PIN to the build listing an account");
  assert.ok(firstOf(n.ev, "handover", n.prior[1]) >= 0, "the build that cannot say asked (the find walk)");
});

test("the sweep never unregisters a build naming the account logged in that this login did not retire (B9)", async () => {
  // N hands the member over but refuses to retire; the build listing another account is swept.
  const n = routed([{ lists: [DID], holds: "X", refuse: true }, { lists: [OTHER], holds: "O" }]);
  const auth = await authMod.start(n.ctx);
  const r = await auth.unlock("1234", DID);
  assert.ok(r.unlocked);
  assert.equal(firstOf(n.ev, "unregister", n.prior[0]), -1, "N (holding the account, not retired) not swept");
  auth.accept({ unlocked: { did: "aa", member: "m1", data: null } });
  await auth.houseKeep();
  assert.equal(firstOf(n.ev, "unregister", n.prior[0]), -1, "…nor by the housekeeping after the login");
  assert.ok(logs.some(l => /still holds keys/.test(l)), "…and that it still holds the account is said");
  assert.ok(firstOf(n.ev, "unregister", n.prior[1]) >= 0, "a build naming another account swept (the control)");
});

// THE CHOSEN ACCOUNT NO BUILD HERE LISTS (11-27, gate107-1, fy): this build lists other accounts; the one build that
// held B's member is not in this build's history (a candidate published only to a test node); every earlier build it
// knows is gone. B's right PIN came back {"wrongPin":{"triesLeft":4}} — this build counted a try for an account it
// never held. No PIN goes where it opens nothing (B1), and no "wrong PIN" is made of an account found nowhere.
const counting = async n => {
  const id = await n.ctx.require("identity");
  const tries = [];
  const unlock = id.unlock;
  id.unlock = async pin => (tries.push(pin), unlock(pin));
  return tries;
};
test("a chosen account no build lists, this build listing others: no PIN to this build, not a wrong PIN — missing", async () => {
  const n = routed([{ lists: [] }, { lists: [] }], { current: [OTHER, "did:key:z3"] });
  const tries = await counting(n);
  const auth = await authMod.start(n.ctx);
  const r = await auth.unlock("1234", DID);
  assert.deepEqual(tries, [], "no PIN to this build (it lists only others)");
  assert.ok(!r.wrongPin && r.missing, `missing, not a wrong PIN (${JSON.stringify(r)})`);
  assert.deepEqual(n.ev.filter(([w]) => w === "handover"), [], "no PIN to an earlier build listing nobody it was asked for");
});
test("control: the chosen account THIS build lists, its PIN wrong — a wrong PIN, the try counted by this build", async () => {
  const n = routed([{ lists: [] }], { current: [DID, OTHER] });
  const tries = await counting(n);
  const auth = await authMod.start(n.ctx);
  const r = await auth.unlock("000000", DID);
  assert.deepEqual(tries, ["000000"], "the PIN went to this build (it holds the account)");
  assert.ok(r.wrongPin, `a wrong PIN (${JSON.stringify(r)})`);
});
// ONE PIN, ONE ACCOUNT (12-24: two accounts here may have the same one). Every ask names the account it is for — this
// build's (`identity.unlock`) and an earlier one's (`askPin`: tools/identity-pin.test.mjs says what it makes of a build
// that reads no account).
const node2 = n => {
  const node = { glue: { did_of: b => (b === "bb" ? OTHER : DID) }, hex: x => x, bytes: x => x };
  const require = n.ctx.require;
  n.ctx.require = async name => (name === "node" ? node : require(name));
};
test("this build's PIN ask names the account picked; two here and none picked: no PIN asked, the person picks", async () => {
  const n = routed([{ lists: [] }], { current: [DID, OTHER] });
  const id = await n.ctx.require("identity");
  const asks = [];
  id.unlock = async (pin, did) => (asks.push([pin, did]), { wrongPin: { triesLeft: 4 } });
  const auth = await authMod.start(n.ctx);
  await auth.unlock("1234", OTHER);
  const r = await auth.unlock("1234", null);
  assert.deepEqual(asks, [["1234", OTHER]]);
  assert.ok(r.choose, JSON.stringify(r));
});
test("every PIN ask of an earlier build names the account: its handover, names, keys and retirement", async () => {
  const n = routed([{ lists: [DID, OTHER], holds: "X" }]);
  const id = await n.ctx.require("identity");
  const asks = [];
  const was = { ...id };
  id.handoverFrom = async (p, pin, did) => (asks.push(["handover", did]), { handed: { seed: "00", did: "aa", data: "cc" } });
  id.namesFrom = async (p, pin, did) => (asks.push(["names", did]), null);
  id.moveKeysFrom = async (p, pin, did, o) => (asks.push(["keys", did]), was.moveKeysFrom(p, pin, did, o));
  id.retireFrom = async (p, pin, did) => (asks.push(["retire", did]), was.retireFrom(p));
  const r = await (await authMod.start(n.ctx)).unlock("1234", DID);
  assert.ok(r.unlocked, JSON.stringify(r));
  assert.deepEqual(asks, [["handover", DID], ["names", DID], ["keys", DID], ["retire", DID]]);
});
test("'another account', the PIN opening one the node LISTS (in a build that cannot say): not logged in, nothing said of it", async () => {
  const n = routed([{ lists: [OTHER] }, { cannot: true }]);
  node2(n);
  const id = await n.ctx.require("identity");
  let moved = 0;
  id.handoverFrom = async () => ({ handed: { seed: "00", did: "bb", data: null } });
  id.provision = async () => ((moved += 1), { unlocked: { did: "bb", member: "m1", data: null } });
  const auth = await authMod.start(n.ctx);
  const r = await auth.unlock("1234", null, { another: true });
  id.handoverFrom = async () => ({ wrongPin: {} });
  assert.deepEqual(r, await auth.unlock("0000", null, { another: true }), "the same as a PIN nobody has");
  assert.equal(moved, 0);
});
test("a chosen account no build lists, this build listing NOTHING: no PIN to this build", async () => {
  const n = routed([{ lists: [] }], { current: [] });
  const tries = await counting(n);
  const r = await (await authMod.start(n.ctx)).unlock("1234", DID);
  assert.deepEqual(tries, []);
  assert.ok(r.missing, JSON.stringify(r));
});

// A PIN SET ANEW (12-24): the words login of an account saved here cancels its old PIN in the earlier builds too.
function resetting(builds, { current, handed, kept }) {
  const n = routed(builds, { current, kept });
  const by = [];
  const cancelled = [];
  return n.ctx.require("identity").then(id => {
    Object.assign(id, {
      accountOf: async () => ({ did: DID, didBytes: "aa", data: new Uint8Array(32) }),
      publicOf: () => "p",
      memberByWords: async (did, _data, prior) => (by.push([did, prior]), handed ? { handed: { seed: "5eed", did: "aa" } } : null),
      replacePinFrom: async (prior, _seed, did, pin) => (cancelled.push([prior, did, pin]), n.ev.push(["replacePin", prior]), builds[n.prior.indexOf(prior)].alone ? { pin: "unknown", alone: true } : { pin, alone: false }),
      keysOfMember: async (_seed, _did, pin, _data, prior) => (n.ev.push(["keysOfMember", prior, pin]), [["", []], ["s1", [[1, "a"], [7, "g"], [5, "e"]]]]),
      keepLacking: async (epochs, space) => (n.ev.push(["keepLacking", space, epochs.map(e => e[0])]), epochs.length),
    });
    return { n, by, cancelled };
  });
}
test("the words of an account saved here, a new PIN: its old one cancelled in every earlier build naming it, no other", async () => {
  const { n, by, cancelled } = await resetting([{ lists: [DID, OTHER], holds: "X" }, { lists: [OTHER], holds: "O" }, { lists: [DID], holds: "X" }, { cannot: true }], { current: [DID], handed: true });
  const auth = await authMod.start(n.ctx);
  const r = await auth.join(new Uint8Array(16), "777777");
  assert.ok(r.unlocked);
  assert.deepEqual(by, [[DID, null]], "its member asked of this build, which holds it");
  assert.deepEqual(cancelled, [[n.prior[0], DID, "777777"], [n.prior[2], DID, "777777"]]);
  assert.ok(firstOf(n.ev, "retire", n.prior[0]) >= 0, "and retired there: its upkeep is this build's");
});
test("only an earlier build has it: its member asked there; one from before the question gives none — logged in, nothing sent there", async () => {
  const { n, by, cancelled } = await resetting([{ lists: [DID], holds: "X" }], { current: [], handed: false });
  const r = await (await authMod.start(n.ctx)).join(new Uint8Array(16), "777777");
  assert.ok(r.unlocked);
  assert.deepEqual(by, [[DID, n.prior[0]]]);
  assert.deepEqual(cancelled, []);
});
test("this build's own list not answered as a PIN is set anew: this build is asked for the member, and the old PIN there is still replaced", async () => {
  const { n, by, cancelled } = await resetting([{ lists: [DID], holds: "X" }], { current: [DID], handed: true });
  const id = await n.ctx.require("identity");
  id.accounts = async () => {
    throw new Error("held");
  };
  assert.ok((await (await authMod.start(n.ctx)).join(new Uint8Array(16), "777777")).unlocked);
  assert.deepEqual(by, [[DID, null]]);
  assert.deepEqual(cancelled.map(c => c[0]), [n.prior[0]]);
});
// (12-30, live: an account restored on its own node; a key only the entry before it held did not come back.)
test("the keys of the member before the words are read before another is made, and kept by it: newest first, then from the oldest", async () => {
  for (const [current, prior] of [[[DID], null], [[], 0]]) {
    const { n } = await resetting([{ lists: [DID], holds: "X" }], { current, handed: true });
    const id = await n.ctx.require("identity");
    const provision = id.provision;
    id.provision = async (...a) => (n.ev.push(["provision"]), provision(...a));
    assert.ok((await (await authMod.start(n.ctx)).join(new Uint8Array(16), "777777")).unlocked);
    const at = k => n.ev.findIndex(e => e[0] === k);
    assert.deepEqual(n.ev[at("keysOfMember")], ["keysOfMember", prior === null ? null : n.prior[prior], "777777"]);
    assert.ok(at("keysOfMember") < at("provision") && at("provision") < at("keepLacking"), JSON.stringify(n.ev));
    assert.deepEqual(n.ev.filter(e => e[0] === "keepLacking"), [["keepLacking", "s1", [7, 1, 5]]]);
  }
});
// (12-30: an account restored before the words took its keys over: the entry before is known to an earlier build only.)
async function seeking({ gaps = { "a|5": [2, 0] }, mark = null, held = [], builds, away = [], codeOf = null }) {
  const n = routed(builds.map(() => ({ lists: [OTHER], holds: "O" })), { current: [DID], ownPin: true });
  const id = await n.ctx.require("identity"), require = n.ctx.require, marks = { gaps, "sought-2": mark && [n.prior[0].split(":")[0], 3, mark] }, regs = new Set(away.map(i => n.prior[i]));
  const at = p => builds[n.prior.indexOf(p)];
  n.ctx.require = async name => (name === "identity-build" ? new TextEncoder().encode("own:x") : name === "storage" ? { upkeepMark: async k => marks[k], setUpkeepMark: async (k, v) => void (marks[k] = v) } : require(name));
  Object.assign(id, {
    unlock: async () => ({ unlocked: { did: "aa" } }),
    handoverFrom: async p => (n.ev.push(["me", p]), { handed: { seed: "11", did: "aa", data: "dd" } }),
    namesFrom: async () => null,
    archived: async () => new Set(n.prior),
    registerPrior: async p => (n.ev.push(["register", p]), regs.delete(p), { registered: true }),
    unregisterPrior: async p => (n.ev.push(["unregister", p]), { gone: true }),
    lockFrom: async p => void n.ev.push(["lock", p]),
    memberByWords: async (_d, _s, p) => (regs.has(p) ? { missing: true } : at(p).silent ? { silent: true } : at(p).seed ? { handed: { seed: at(p).seed } } : { refused: "NotTheAccount" }),
    setPinFrom: async (p, _s, did, pin) => (n.ev.push(["pin", p, did, pin]), true),
    keysOfMember: async (_s, _d, _p, _x, p) => (p === "own:x" ? [["a", held.map(e => [e, "k"])]] : (n.ev.push(["keys", p]), Object.assign([["a", at(p).keys.map(e => [e, "k"])]], { whole: true }))),
    keepLacking: async (epochs, space) => (n.ev.push(["keep", space, epochs.map(e => e[0])]), epochs.length),
  });
  const said = []; // (what the page after the login's reload puts into its health record)
  life.afterReload = (...move) => void said.push(move);
  if (codeOf) id.archived = async () => new Set(codeOf.map(i => n.prior[i]));
  const r = await (await authMod.start(n.ctx)).unlock("4321", DID);
  assert.ok(r.unlocked);
  return { n, marks, said, of: k => n.ev.filter(e => e[0] === k).map(e => e[1]) };
}
test("a key asked for in vain is looked for at a PIN login, newest earlier build first, up to the one that gives it", async () => {
  const { n, marks, of } = await seeking({ builds: [{ seed: "11", keys: [] }, { seed: "22", keys: [5, 7] }, { seed: "33", keys: [5] }] });
  assert.deepEqual(of("keys"), [n.prior[1]], JSON.stringify(n.ev));
  assert.deepEqual(n.ev.filter(e => e[0] === "pin"), [["pin", n.prior[1], DID, "4321"]], "its PIN there: the present one");
  assert.deepEqual(n.ev.filter(e => e[0] === "keep").map(e => e[2]), [[7, 5]]);
  assert.equal(marks["sought-2"][1], 3);
});
test("two missing keys in two earlier builds: both found; one more missing than last time: looked for again", async () => {
  const { n, of } = await seeking({ gaps: { "a|5": [2, 0], "a|6": [1, 0] }, mark: 1, builds: [{ seed: "22", keys: [5] }, { seed: "33", keys: [6] }, { seed: "44", keys: [5, 6] }] });
  assert.deepEqual(of("keys"), n.prior.slice(0, 2));
});
test("nothing missing, held by now, or looked for already: no earlier build asked", async () => {
  for (const o of [{ gaps: {} }, { held: [5] }, { mark: 1 }]) {
    const { of } = await seeking({ builds: [{ seed: "22", keys: [5] }], ...o });
    assert.deepEqual([of("pin"), of("keys"), of("lock")], [[], [], []]);
  }
});
test("a build that does not answer is not taken for one without the key: looked for again at the next PIN login", async () => {
  const { marks, of } = await seeking({ builds: [{ silent: true, keys: [] }] });
  assert.deepEqual([of("pin"), marks["sought-2"][1]], [[], 1]);
});
test("another account's build gives nothing and gets no PIN; one put away goes away again, also when it has nothing", async () => {
  const { n, of } = await seeking({ builds: [{ keys: [5] }, { seed: "22", keys: [9] }], away: [1] });
  assert.deepEqual([of("pin"), of("register"), of("unregister"), of("lock")], [[n.prior[1]], [n.prior[1]], [n.prior[1]], [n.prior[1]]]);
  assert.deepEqual(of("keep"), []);
});
test("what the look came to is said after the reload: how many keys, found, each build's answer, never a key or a space", async () => {
  const { n, said } = await seeking({ gaps: { "a|5": [2, 0], "a|6": [1, 0] }, builds: [{ seed: "11", keys: [] }, { seed: "22", keys: [5] }, { silent: true, keys: [] }] });
  const [machine, , event, d] = said[0];
  assert.deepEqual([said.length, machine, event, d.of, d.found, d.cut], [1, "build", "seek", 2, 1, false]);
  assert.deepEqual(d.asked, ["there, present entry only", "there, entry before: 1 key(s)", "there, no answer"]);
  assert.match(d.why, /^looked for 2 key\(s\) in \d+ s: 1 found; 1: there/);
  assert.ok(!/a\|5|4321|did:/.test(JSON.stringify(d)) && !JSON.stringify(d).includes(n.prior[1]));
});
test("a build gone from the node whose code nobody kept is passed over, and an older one asked in its place", async () => {
  const { said, of, marks } = await seeking({ builds: [{ seed: "22", keys: [5] }, { seed: "22", keys: [] }, { seed: "22", keys: [] }, { seed: "22", keys: [5] }], away: [0, 3], codeOf: [3] });
  assert.equal(said[0][3].asked[0], "not there, no code to start it");
  assert.equal(said[0][3].found, 1, JSON.stringify(said));
  assert.deepEqual([of("register").length, of("unregister").length, marks["sought-2"][1]], [1, 1, 3]);
});
test("a registration, and an account not on this node: no earlier build asked for a member", async () => {
  const { n, by } = await resetting([{ lists: [OTHER], holds: "O" }], { current: [], handed: true });
  const auth = await authMod.start(n.ctx);
  await auth.join(new Uint8Array(16), "777777", { fresh: true });
  await auth.join(new Uint8Array(16), "777777");
  assert.deepEqual(by, []);
});

test("the PIN there is replaced BEFORE this build has the new one: a page closed between leaves no old PIN there", async () => {
  const { n } = await resetting([{ lists: [DID], holds: "X" }], { current: [DID], handed: true });
  const id = await n.ctx.require("identity");
  const provision = id.provision;
  id.provision = async (...a) => (n.ev.push(["provision"]), provision(...a));
  assert.ok((await (await authMod.start(n.ctx)).join(new Uint8Array(16), "777777")).unlocked);
  const [set, made, retired] = [firstOf(n.ev, "replacePin", n.prior[0]), n.ev.findIndex(e => e[0] === "provision"), firstOf(n.ev, "retire", n.prior[0])];
  assert.ok(set >= 0 && set < made && made < retired, JSON.stringify(n.ev));
});
test("one that finds a member by its PIN alone, unregistered under a newer build naming the account: registered again, its PIN replaced, the account has left it — the next PIN set asks nothing there", async () => {
  const { n, cancelled } = await resetting([{ lists: [DID], holds: "X" }, { gone: true, lists: [DID, OTHER], holds: "X", alone: true }], { current: [DID], handed: true, kept: [[1, [DID, OTHER]]] });
  const auth = await authMod.start(n.ctx);
  assert.ok((await auth.join(new Uint8Array(16), "777777")).unlocked);
  assert.deepEqual(cancelled.map(c => c[0]), n.prior);
  assert.ok(firstOf(n.ev, "register", n.prior[1]) >= 0);
  assert.deepEqual(n.parks.filter(p => p[0] === n.prior[1]).at(-1), [n.prior[1], [OTHER]]);
  cancelled.length = 0;
  assert.ok((await auth.join(new Uint8Array(16), "888888")).unlocked);
  assert.ok(!cancelled.some(c => c[0] === n.prior[1]), JSON.stringify(cancelled));
});

// WHAT A MOVE LEAVES IN THE EARLIER BUILDS (B10, 12-24).
test("the session the walk opened in an earlier build is closed, after its last ask there and before the sweep", async () => {
  const n = routed([{ lists: [DID, OTHER], holds: "X" }]);
  assert.ok((await (await authMod.start(n.ctx)).unlock("1234", DID)).unlocked);
  const p = n.prior[0];
  const [retire, lock, gone] = ["retire", "lock", "unregister"].map(w => firstOf(n.ev, w, p));
  assert.ok(retire >= 0 && lock > retire && gone > lock, JSON.stringify(n.ev));
});
test("a words login that cancels an old PIN there closes the session it opened there", async () => {
  const { n } = await resetting([{ lists: [DID], holds: "X" }], { current: [DID], handed: true });
  await (await authMod.start(n.ctx)).join(new Uint8Array(16), "777777");
  // (Closed after the PIN is set there, and again after the last ask.)
  assert.deepEqual(n.ev.filter(e => e[1] === n.prior[0]).map(e => e[0]).slice(0, 4), ["replacePin", "lock", "retire", "lock"], JSON.stringify(n.ev));
});
test("this build opened the account, an earlier one has another PIN for it: one try there, then it is kept as left, the others there still listed", async () => {
  const n = routed([{ lists: [DID, OTHER], holds: "O" }], { current: [DID], ownPin: true });
  await (await authMod.start(n.ctx)).unlock("1234", DID);
  assert.deepEqual(n.ev.filter(e => e[0] === "retire"), [["retire", n.prior[0]]]);
  assert.deepEqual(n.parks[0], [n.prior[0], [OTHER]]);
});
test("…and the next login asks it nothing for that account, though that build itself still names it", async () => {
  const n = routed([{ lists: [DID, OTHER], holds: "O" }], { current: [DID], ownPin: true, kept: [[0, [OTHER]]] });
  const auth = await authMod.start(n.ctx);
  await auth.unlock("1234", DID);
  assert.equal(firstOf(n.ev, "retire", n.prior[0]), -1, JSON.stringify(n.ev));
  assert.deepEqual((await auth.accounts()).map(a => [a.did, a.prior]), [[DID, null], [OTHER, n.prior[0]]]);
});
test("control: an account the kept list does not name and NO newer build holds is still that build's", async () => {
  const n = routed([{ lists: [DID, OTHER], holds: "X" }], { kept: [[0, [OTHER]]] });
  assert.deepEqual((await (await authMod.start(n.ctx)).accounts()).map(a => a.did), [DID, OTHER]);
});
test("a build unregistered by the build BEFORE this one: its accounts listed from what that one kept, kept here, and its PIN opens it", async () => {
  const n = routed([{ lists: [OTHER], holds: "O", kept: [[1, [DID]]] }, { gone: true, lists: [DID], holds: "X" }]);
  const auth = await authMod.start(n.ctx);
  assert.deepEqual((await auth.accounts()).map(a => [a.did, a.prior]), [[OTHER, n.prior[0]], [DID, n.prior[1]]]);
  assert.deepEqual(n.parks[0], [n.prior[1], [DID]]);
  assert.ok((await auth.unlock("1234", DID)).unlocked, JSON.stringify(n.ev));
  assert.ok(firstOf(n.ev, "register", n.prior[1]) >= 0);
});

// AN EARLIER BUILD SLOW TO ANSWER (B12; 12-24, freenet 0.2.160: v467's queue held 44 s, the page gave up after 30).
// (The policy's 10 s waits, a hundredth of it here.)
const quickly = async f => {
  const real = globalThis.setTimeout;
  globalThis.setTimeout = (g, ms, ...a) => real(g, ms / 100, ...a);
  try {
    return await f();
  } finally {
    globalThis.setTimeout = real;
  }
};
test("a build silent when the list is read is read again: its accounts listed, told as they come, nothing left unread", async () => {
  const n = routed([{ lists: [DID, OTHER], holds: "X", late: 3 }]);
  const auth = await authMod.start(n.ctx);
  const told = [];
  const list = await quickly(() => auth.accounts(l => told.push(l.length)));
  assert.deepEqual(list.map(a => a.did), [DID, OTHER]);
  assert.equal(told[0], 0);
  assert.equal(told.at(-1), 2);
  assert.equal(auth.unread(), false);
});
// 28 Dec 2026: the newest build cut off at every ask; what the others list came only once its 30 s were over.
test("one that does not answer holds back its own accounts alone: the others' are told as they answer", async () => {
  const n = routed([{ lists: [OTHER], holds: null }, { lists: [DID], holds: "X" }]);
  const id = await n.ctx.require("identity");
  const from = id.accountsFrom;
  let answer;
  const stuck = new Promise(r => (answer = r));
  id.accountsFrom = async p => (p === n.prior[0] && (await stuck), from(p));
  const auth = await authMod.start(n.ctx);
  let told = [];
  const all = auth.accounts(l => (told = l.map(a => a.did)));
  await new Promise(r => setTimeout(r, 50));
  assert.deepEqual(told, [DID], "listed while the newest is still silent");
  answer();
  assert.deepEqual((await all).map(a => a.did), [OTHER, DID]);
});
// 12-28, freenet 1.0.0: v493's build cut off at every run answers nobody, and each ask of it holds the node 5 to 10 s
// more. (NEGATIVE CONTROL: a57327e5's auth.js — asked 8 times, 299 s; and the list's own asks went on beside it.)
test("a words login asks a silent build once and goes on; the list's own asks of it wait meanwhile", async () => {
  const { n } = await resetting([{ lists: [DID], holds: "X", late: 99 }], { current: [], handed: true });
  const id = await n.ctx.require("identity");
  const from = id.accountsFrom;
  let asks = 0;
  let joining = false;
  let beside = 0;
  id.accountsFrom = async p => ((asks += 1), joining && (beside += 1), from(p));
  const auth = await authMod.start(n.ctx);
  assert.ok((await quickly(() => auth.join(new Uint8Array(16), "777777"))).unlocked);
  assert.equal(asks, 1);
  // The dialog's list, being asked again as the words are given: nothing more is asked until they have logged in.
  const listed = quickly(async () => {
    const list = auth.accounts();
    await new Promise(r => setTimeout(r, 15000));
    assert.ok(asks > 1, "control: the list asks it again");
    const provision = id.provision;
    id.provision = async (...a) => (await new Promise(r => setTimeout(r, 25000)), provision(...a));
    joining = true;
    const r = await auth.join(new Uint8Array(16), "777777", { fresh: true });
    joining = false;
    return (await list, r);
  });
  assert.ok((await listed).unlocked);
  assert.equal(beside, 0);
});
test("one that never answers: the login says so, and it is never unregistered", async () => {
  const n = routed([{ lists: [DID, OTHER], holds: "X", late: 99 }]);
  const auth = await authMod.start(n.ctx);
  assert.deepEqual(await quickly(() => auth.accounts()), []);
  assert.equal(auth.unread(), true);
  assert.ok((await quickly(() => auth.unlock("1234", DID))).unlocked, "its PIN is answered");
  assert.equal(firstOf(n.ev, "unregister", n.prior[0]), -1, JSON.stringify(n.ev));
  assert.deepEqual(n.parks, [], "nothing kept of what was never read");
});
test("silent until the account logs in: its list is read before it is unregistered, the OTHER account there kept with it", async () => {
  const n = routed([{ lists: [DID, OTHER], holds: "X", late: 8 }]);
  const auth = await authMod.start(n.ctx);
  assert.ok((await quickly(() => auth.unlock("1234", DID))).unlocked);
  assert.ok(firstOf(n.ev, "unregister", n.prior[0]) > firstOf(n.ev, "retire", n.prior[0]), JSON.stringify(n.ev));
  // (Its keys are all here: this account has left it, the other is kept.)
  assert.deepEqual(n.parks.at(-1), [n.prior[0], [OTHER]]);
});
test("a chosen account a build already lists waits for no OLDER silent build", async () => {
  const n = routed([{ lists: [DID], holds: "X" }, { lists: [OTHER], holds: "O", late: 1 }]);
  const auth = await authMod.start(n.ctx);
  assert.ok((await auth.unlock("1234", DID)).unlocked);
  assert.equal(auth.unread(), true, "the older one was not asked again");
});
test("a build kept as 'cannot say' that can (its list was never read): registered again, its accounts listed and kept; none older than one that truly cannot", async () => {
  const n = routed([{ gone: true, lists: [DID, OTHER], holds: "X" }, { gone: true, cannot: true }, { gone: true, cannot: true }], { current: [DID], kept: [[0, null], [1, null], [2, null]] });
  const list = await (await authMod.start(n.ctx)).accounts();
  assert.deepEqual(list.map(a => [a.did, a.prior]), [[DID, null], [OTHER, n.prior[0]]]);
  assert.deepEqual(n.parks[0], [n.prior[0], [DID, OTHER]]);
  // …and put away again, each at once (B14), what it said kept; no mark, which only a login makes.
  assert.deepEqual(n.ev, [["register", n.prior[0]], ["unregister", n.prior[0]], ["register", n.prior[1]], ["unregister", n.prior[1]]]);
  assert.deepEqual(n.marks, []);
  assert.deepEqual(n.parks.slice(-2), [[n.prior[1], null], [`asked:${n.prior[1]}`, []]]);
});
// B14: A BUILD STARTED ONLY TO BE ASKED (12-27, the publishing node: one from October ran on for hours after a dialog).
const asked1 = [[0, null], [p => `asked:${p[0]}`, []]];
test("one that truly could not say is not started again at the next opening; its PIN still opens an account only it holds", async () => {
  const n = routed([{ gone: true, cannot: true, holds: "X" }], { kept: asked1 });
  const auth = await authMod.start(n.ctx);
  assert.deepEqual(await auth.accounts(), []);
  assert.deepEqual(n.ev, []);
  assert.ok(auth.unnamed(), "an account no list names may be here");
  assert.ok((await auth.unlock("1234", null, { another: true })).unlocked, JSON.stringify(n.ev));
  assert.ok(firstOf(n.ev, "register", n.prior[0]) < firstOf(n.ev, "handover", n.prior[0]));
});
test("one already running from before is put away as the dialog lists: only one put away once before, and not while a login uses it", async () => {
  const of = (o = {}) => routed([{ lists: [OTHER], holds: "O" }, { cannot: true }], { kept: [[1, null]], ...o });
  const n = of();
  await (await authMod.start(n.ctx)).accounts();
  assert.deepEqual(n.ev, [["unregister", n.prior[1]]]);
  for (const [why, o] of [
    ["never judged by a sweep", { kept: [] }],
    ["another page's login uses it", { inUse: async p => ({ inUse: [p[1]] }) }],
    ["who uses it is not answered", { inUse: async () => null }],
  ]) {
    const m = of(o);
    await (await authMod.start(m.ctx)).accounts();
    assert.equal(firstOf(m.ev, "unregister", m.prior[1]), -1, why);
  }
});
test("two lists asked for at once start it once, and nothing older", async () => {
  const n = routed([{ gone: true, cannot: true }, { gone: true, cannot: true }], { kept: [[0, null], [1, null]] });
  const auth = await authMod.start(n.ctx);
  await Promise.all([auth.accounts(), auth.accounts()]);
  assert.deepEqual(n.ev, [["register", n.prior[0]], ["unregister", n.prior[0]]]);
});
test("a PIN given while it is being put away: this page's own login keeps it, or waits and starts it again", async () => {
  // (Given as the uses are asked: the login's walk first, or the putting away first — either way the PIN is answered.)
  for (const wait of [0, 5]) {
    let walk;
    const n = routed([{ gone: true, cannot: true, holds: "X" }], { kept: [[0, null]], inUse: async () => (await new Promise(r => setTimeout(r, wait)), { inUse: [] }) });
    const auth = await authMod.start(n.ctx);
    const listing = auth.accounts();
    await new Promise(r => setTimeout(r, 2));
    walk = auth.unlock("1234", null, { another: true });
    await listing;
    assert.ok((await walk).unlocked, JSON.stringify(n.ev));
    const got = firstOf(n.ev, "handover", n.prior[0]);
    const last = n.ev.slice(0, got).filter(([w]) => w === "register" || w === "unregister").at(-1);
    assert.equal(last[0], "register", `on the node as its PIN is asked: ${JSON.stringify(n.ev)}`);
  }
});
test("the housekeeping after a login whose own mark still holds a build: held back, and put away at the job's next run", async () => {
  let marked = true;
  const kept = [];
  const builds = [{ lists: [OTHER] }, { lists: [OTHER, "did:key:zMoved"] }];
  const n = routed(builds, { current: [DID, "did:key:zMoved"], ownPin: true, kept, inUse: async p => ({ inUse: marked ? [p[1]] : [] }) });
  life.cameFromLogin = true;
  const auth = await authMod.start(n.ctx);
  auth.accept({ unlocked: { did: "aa", member: "m1", data: null } });
  await auth.houseKeep();
  assert.deepEqual(n.ev, [["unregister", n.prior[0]]]);
  // (The login that used it moved an account out of it meanwhile: the list kept then stands.)
  marked = false;
  kept.push([1, [OTHER]]);
  await auth.houseKeep();
  assert.deepEqual(n.ev.at(-1), ["unregister", n.prior[1]]);
  assert.deepEqual(n.parks.at(-1), [n.prior[1], [OTHER]]);
  const done = n.ev.length;
  await auth.houseKeep();
  assert.equal(n.ev.length, done, "done");
  life.cameFromLogin = false;
});
test("a visit that is no login puts away one still running that was put away before, older than the newest 8", async () => {
  const n = routed([...Array.from({ length: 12 }, () => ({ gone: true })), { cannot: true }, { gone: true, cannot: true }], { current: [DID], ownPin: true, kept: [[12, null], [13, null]] });
  const auth = await authMod.start(n.ctx);
  auth.accept({ unlocked: { did: "aa", member: "m1", data: null } });
  logs.length = 0;
  await auth.houseKeep();
  assert.deepEqual(n.ev, [["unregister", n.prior[12]]]);
  assert.ok(!logs.some(l => /every build/.test(l)), JSON.stringify(logs));
});
test("the build before slow to say what it kept: asked again, never taken for 'nothing'", async () => {
  const builds = keptLate => [{ lists: [OTHER], holds: "O", kept: [[1, [DID]]], keptLate }, { gone: true, lists: [DID], holds: "X" }];
  const n = routed(builds(2));
  assert.deepEqual((await quickly(async () => (await authMod.start(n.ctx)).accounts())).map(a => a.did), [OTHER, DID]);
  // …and never answering, it is not unregistered by the login of its own account: what it kept would be gone with it.
  const m = routed([{ ...builds(99)[0], holds: "X", lists: [DID] }, { gone: true, lists: [OTHER], holds: "O" }]);
  assert.ok((await quickly(async () => (await authMod.start(m.ctx)).unlock("1234", DID))).unlocked);
  assert.equal(firstOf(m.ev, "unregister", m.prior[0]), -1, JSON.stringify(m.ev));
});

// AN ACCOUNT THIS BUILD HOLDS is opened by this build alone (B13): its words may have cancelled the PIN an earlier one has.
test("this build's own list not answered: the old PIN, picked or not, is asked of no earlier build and takes no member there", async () => {
  for (const did of [DID, null]) {
    const n = routed([{ lists: [DID], holds: "X", late: did ? 0 : 99 }], { current: [DID] });
    const id = await n.ctx.require("identity");
    let provisioned = 0;
    id.accounts = async () => { throw new Error("no answer in time"); };
    id.provision = async () => ((provisioned += 1), { unlocked: { did: "aa" } });
    const r = await quickly(async () => (await authMod.start(n.ctx)).unlock("1234", did, { another: !did }));
    assert.ok(r.slow, JSON.stringify(r));
    assert.equal(provisioned, 0);
    if (did) assert.equal(firstOf(n.ev, "handover", n.prior[0]), -1);
  }
});

// THE OLD PIN REPLACED BY ONE NOBODY KNOWS (B11).
test("v467's PIN of a moved account is replaced once its keys were read, before its session is closed; it is kept as left, the others there listed", async () => {
  const n = routed([{ lists: [DID, OTHER], holds: "X", alone: true }]);
  assert.ok((await (await authMod.start(n.ctx)).unlock("1234", DID)).unlocked);
  const p = n.prior[0];
  const order = ["keys", "retire", "closePin", "lock", "unregister"].map(w => firstOf(n.ev, w, p));
  assert.ok(order.every((x, i) => x >= 0 && (!i || x > order[i - 1])), JSON.stringify(n.ev));
  assert.ok(n.parks.length && n.parks.every(([b, a]) => b === p && a.length === 1 && a[0] === OTHER), JSON.stringify(n.parks));
});
test("a key there not read (no answer): its PIN stays, and the account is still that build's", async () => {
  for (const at of [0, 1]) {
    const n = routed([{ lists: [DID], holds: "X", alone: true, partly: at === 0 }, { lists: [DID], holds: "X", alone: true, partly: at === 1 }]);
    await (await authMod.start(n.ctx)).unlock("1234", DID);
    assert.equal(firstOf(n.ev, "closePin", n.prior[at]), -1);
    assert.ok(firstOf(n.ev, "closePin", n.prior[1 - at]) >= 0, "control: the other's is replaced");
    assert.deepEqual(n.parks.filter(([b]) => b === n.prior[at]).map(([, a]) => a), [[DID]]);
  }
});
test("an account moved before this release, its old build switched off: registered again at its next login, its PIN there replaced, switched off again — and never registered for it after", async () => {
  const builds = () => [{ gone: true, lists: [DID, OTHER], holds: "X", alone: true }];
  const a = routed(builds(), { current: [DID], ownPin: true, kept: [[0, [DID, OTHER]]] });
  await (await authMod.start(a.ctx)).unlock("1234", DID);
  const order = ["register", "retire", "closePin", "lock", "unregister"].map(w => firstOf(a.ev, w, a.prior[0]));
  assert.ok(order.every((x, i) => x >= 0 && (!i || x > order[i - 1])), JSON.stringify(a.ev));
  assert.deepEqual(a.parks.at(-1), [a.prior[0], [OTHER]]);
  const b = routed(builds(), { current: [DID], ownPin: true, kept: [[0, [OTHER]]] });
  await (await authMod.start(b.ctx)).unlock("1234", DID);
  assert.deepEqual(b.ev, []);
});

// A LOGIN ENDS AT ITS PIN (12-25, the owner's: 181 s from the PIN accepted to the page).
test("no earlier build holds the account: the PIN's answer ends the login — nothing walked, swept or waited for; the sweep is the housekeeping's", async () => {
  const n = routed([{ lists: [OTHER], holds: "O" }], { current: [DID], ownPin: true });
  life.keepNow = () => new Promise(() => {}); // (a journal that is never kept)
  const auth = await authMod.start(n.ctx);
  const told = [];
  const r = await auth.unlock("1234", DID, { tell: t => told.push(t) });
  assert.ok(r.unlocked);
  assert.deepEqual([n.ev, told], [[], []]);
  auth.accept({ unlocked: { did: "aa", member: "m1", data: null } });
  await auth.houseKeep();
  assert.ok(firstOf(n.ev, "unregister", n.prior[0]) >= 0, JSON.stringify(n.ev));
  assert.deepEqual(n.parks, [[n.prior[0], [OTHER]]]);
  life.keepNow = async () => true;
});
test("a build silent as the PIN is given is not waited for; the housekeeping reads it, says it still holds the account, and leaves it on the node", async () => {
  const n = routed([{ lists: [DID], holds: "X", late: 1 }], { current: [DID], ownPin: true });
  const auth = await authMod.start(n.ctx);
  const r = await auth.unlock("1234", DID);
  assert.deepEqual(n.ev, []);
  auth.accept({ unlocked: { did: "aa", member: "m1", data: null } });
  logs.length = 0;
  await quickly(() => auth.houseKeep());
  assert.ok(logs.some(l => /still holds keys/.test(l)), JSON.stringify(logs));
  assert.equal(firstOf(n.ev, "unregister", n.prior[0]), -1);
});
test("a build that asks for the account (it keeps its PIN) gives its keys ONCE: the login says so meanwhile, and the next one asks it nothing", async () => {
  const builds = () => [{ gone: true, lists: [DID, OTHER], holds: "X" }];
  const a = routed(builds(), { current: [DID], ownPin: true, kept: [[0, [DID, OTHER]]] });
  const told = [];
  await (await authMod.start(a.ctx)).unlock("1234", DID, { tell: t => told.push(t) });
  assert.ok(firstOf(a.ev, "gather", a.prior[0]) >= 0 && told.length === 1, JSON.stringify([a.ev, told]));
  assert.deepEqual(a.parks.at(-1), [a.prior[0], [OTHER]]);
  const b = routed(builds(), { current: [DID], ownPin: true, kept: [[0, a.parks.at(-1)[1]]] });
  await (await authMod.start(b.ctx)).unlock("1234", DID);
  assert.deepEqual(b.ev, []);
});
test("housekeeping on a visit that is no login: the newest 8 builds asked, and no more where none is on the node; the oldest are swept first", async () => {
  const gone = routed(Array.from({ length: 20 }, () => ({ gone: true })), { current: [DID], ownPin: true });
  const auth = await authMod.start(gone.ctx);
  auth.accept({ unlocked: { did: "aa", member: "m1", data: null } });
  logs.length = 0;
  await auth.houseKeep();
  assert.ok(logs.some(l => /8 earlier build\(s\) read/.test(l)) && !logs.some(l => /every build/.test(l)), JSON.stringify(logs));
  const cut = routed([{ lists: [OTHER] }, ...Array.from({ length: 19 }, () => ({ gone: true })), { lists: [OTHER] }], { current: [DID], ownPin: true });
  const again = await authMod.start(cut.ctx);
  again.accept({ unlocked: { did: "aa", member: "m1", data: null } });
  await again.houseKeep();
  assert.deepEqual(cut.ev.filter(e => e[0] === "unregister").map(e => e[1]), [cut.prior[20], cut.prior[0]]);
});

after(() => setTimeout(() => (failures.length && console.error(`${failures.length} failed: ${failures.join("; ")}`), process.exit(failures.length ? 1 : (process.exitCode ?? 0))), 0));
