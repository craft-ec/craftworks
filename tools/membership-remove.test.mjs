// A REMOVAL CREDENTIALS AGAIN EVERY DEVICE THAT STAYS, AS THE DEVICES LIST STANDS NOW (G2c 3d, live k87-three on 2373):
// `keys`' copy of the devices list is kept until the account's devices change as its card shows it — a device
// credentialed after it (the card's `devices` mark already set) is not in it. fy removed fx from that copy and
// credentialed fy alone: fz, which stays, was dropped and forgot everything. Before 3d the page's account tree read the
// devices list on every reconcile and refreshed it by the way. `membership.remove` drops the copy first
// (`craftworks:devices`) and reads the list again.
// Run with no node and no page:   node --test tools/membership-remove.test.mjs
// `MEMBERSHIP_JS`: another copy of the file (the negative control: 87c26f2's — it reads the copy as it was).
import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const MEMBERSHIP = process.env.MEMBERSHIP_JS ?? new URL("../packages/membership.js", import.meta.url).href;
const load = async p => import(p.startsWith("file:") ? p : pathToFileURL(p).href);
const listeners = new Map();
globalThis.addEventListener = (type, f) => listeners.set(type, [...(listeners.get(type) ?? []), f]);
globalThis.dispatchEvent = e => ((listeners.get(e.type) ?? []).forEach(f => f(e)), true);
globalThis.CustomEvent ??= class CustomEvent {
  constructor(type, init) {
    this.type = type;
    this.detail = init?.detail;
  }
};

test("a removal credentials again every device the devices list holds now", async () => {
  const dev = (index, key) => ({ index, key, cred: `cred-${key}` });
  // (Read afresh, the list may ORDER the devices otherwise — live k87-three on 2375: the caller's index named fx in
  // its list and fy in the fresh one, and fy was left out of the devices that stay.)
  const stale = { epoch: 0, me: 1, members: [dev(0, "fx"), dev(1, "fy")] };
  const now = { epoch: 0, me: 0, members: [dev(0, "fy"), dev(1, "fz"), dev(2, "fx")] };
  let copy = stale;
  addEventListener("craftworks:devices", () => (copy = now));
  let stayed = null;
  const ready = Object.assign(async () => copy, { strict: async () => copy });
  const mods = {
    keys: { ready, onChange: () => {}, remove: async () => ({ epoch: 1, members: [] }), rotateData: async () => {} },
    auth: {
      check: Object.assign(async () => ({ didBytes: "d" }), { strict: async () => ({ didBytes: "d" }) }),
      identity: { readKeyLog: async () => true, decide: async () => ({ placed: true }), removeDevice: async (_d, _w, creds) => ((stayed = creds), { seq: 1 }) },
    },
    space: { tables: { members: "members" }, account: Object.assign(async () => null, { strict: async () => null }) },
    storage: { adopt: async () => {}, table: async () => ({ rows: () => [], put: async () => {} }) },
    node: { core: {}, bytes: x => x },
    "idlog-wasm": null,
    members: { account: async () => ({ sync: async () => ({}), placed: () => true }) },
    directory: { devicesPut: async () => {} },
    moderation: { retire: async () => {} },
  };
  const ctx = {
    require: async n => mods[n],
    optional: async (_w, p, fb) => {
      try {
        return await (typeof p === "function" ? p() : p);
      } catch {
        return fb();
      }
    },
    background: (_w, p) => Promise.resolve(p).catch(() => {}),
    log: () => {},
    failed: () => {},
    total: (_n, _fb, f) => f,
  };
  const membership = await (await load(MEMBERSHIP)).start(ctx);
  await membership.remove(0, "words");
  assert.deepEqual(stayed, ["cred-fy", "cred-fz"], "fy and fz credentialed again — the list as it stands now, fz in it, fx (the index the caller chose) out");
});
