// THE COPIES DELEGATES OF EARLIER RELEASES let go by every page, not by the one alone that registered the new one
// (`packages/copies.js` `endEarlier`). 12-29, a live node: that page never came to it, and the earlier build went on
// copying, two releases later.
// Run with no node and no page:   node --test tools/copies-earlier.test.mjs     (`COPIES_JS`: another copy of the file)
import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
const mod = await import(process.env.COPIES_JS ? pathToFileURL(process.env.COPIES_JS).href : new URL("../packages/copies.js", import.meta.url).href);

// `on`: the builds this node holds; `silent`: how many asks each gives no answer to.
async function page({ on, silent = {}, known = 3, earlier = ["old1:h", "old2:h"] }) {
  const did = [];
  let n = 0;
  const frames = what => build => [++n, { what, build, id: n }];
  const core = {
    frames_copies_status: frames("status"),
    frames_copies_clear: frames("clear"),
    frames_copies_back: frames("back"),
    frames_register_prior: build => ({ what: "register", build }),
    frames_unregister_prior: build => ({ what: "unregister", build }),
  };
  const ask = async ({ what, build, id }, wanted) => {
    did.push(`${what} ${build.split(":")[0]}`);
    const key = build.split(":")[0];
    if (what === "register") return on.add(key), { kind: "registered", delegate: key };
    if (what === "unregister") return on.delete(key), { kind: "unregistered" };
    if (!on.has(key)) return { kind: "delegate-missing", delegate: key };
    if (silent[key]-- > 0) throw new Error("no answer");
    const said = { kind: "identity", answers: [{ id, answer: what === "status" ? { known, copies: known } : { taken: true } }] };
    assert.ok(wanted(said));
    return said;
  };
  const jobs = [];
  const ctx = {
    require: async w => (w === "node" ? { core, ask, bytes: x => x } : w === "copies-build" ? new TextEncoder().encode(["new:h", ...earlier].join("\n")) : new Uint8Array(4)),
    optional: (_w, p, d) => Promise.resolve(p).catch(d),
    background: (_w, p) => jobs.push(p),
    log() {},
  };
  const copies = await mod.start(ctx);
  const look = async () => (await copies.look(), await Promise.all(jobs));
  return { copies, look, on, did, count: x => did.filter(d => d === x).length };
}

test("the new build here already, an earlier one still at work: it is told, and unregistered", async () => {
  const p = await page({ on: new Set(["new", "old2"]) });
  await p.look();
  assert.deepEqual([...p.on], ["new"]);
  assert.equal(p.count("register new"), 0);
});
test("one that gives no answer once: the next look tells it again, and no one a second time", async () => {
  const p = await page({ on: new Set(["new", "old1", "old2"]), silent: { old1: 1 } });
  await p.look();
  assert.deepEqual([...p.on], ["new", "old1"]);
  await p.look();
  await p.look();
  assert.deepEqual([...p.on], ["new"]);
  assert.equal(p.count("clear old1"), 2);
  assert.equal(p.count("clear old2"), 1);
});
test("one that never answers: three times a page, no more", async () => {
  const p = await page({ on: new Set(["new", "old1"]), silent: { old1: 99 } });
  for (let i = 0; i < 6; i++) await p.look();
  assert.equal(p.count("clear old1"), 3);
});
test("registered now, and handed nothing yet: the earlier ones keep theirs until it is", async () => {
  const p = await page({ on: new Set(["old1"]), known: 0 });
  await p.look();
  assert.deepEqual([...p.on], ["old1", "new"]);
});
// 12-30, 0.2.160: a node without this delegate was asked of each journal whether it is copied, 90 s each with no answer.
test("whether a contract is copied is not asked of a node that has no copies delegate", async () => {
  const { copies, did } = await page({ on: new Set() });
  assert.equal(await copies.has("aa"), false);
  assert.equal(await copies.has("bb"), false);
  assert.deepEqual(did, ["status new"]);
});
