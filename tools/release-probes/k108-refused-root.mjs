// A LEFTOVER TREE HOLDS NOBODY'S SAVES (12-25, live: Craftworks' owner could save nothing private there), on fx/fy/fz: A
// (fx) makes a space, B (fy) joins. B makes a ROOT OF ITS OWN and takes A in, and A changes its key twice there — what a
// page of October did before only the creator could make a root — each written in its writer's key operations. Then C
// (fz) joins: its node starts from that space as it stands and must mark a generation. C WRITES and A reads it; A KICKS B
// and writes on, C reads it, B does not.   node k108-refused-root.mjs <fresh>
// CONTROL (aa44ea1a): C's write is refused, "its keys are not ready to write with (keys-in-step: … 3 waiting …)".
import { createHash } from "node:crypto";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
let pageN = 0;
const [fresh, phase = "all"] = process.argv.slice(2);
// A PIN is the node's: each run its own (a PIN registered by an earlier run is taken).
const PIN = { a: `${fresh}1`, b: `${fresh}2`, c: `${fresh}3`, z: `${fresh}4` };
const site = port => `http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}`;
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const wait = ms => new Promise(r => setTimeout(r, ms));
const wants = new Map();
// (PER NODE: each node serves its own last copy of the site — 10-28, fx's update never reached fy or fz — so a page must
// run what ITS node serves, published there too.)
const wantV = port => { if (!wants.has(port)) wants.set(port, fetch(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/manifest.json`).then(r => r.arrayBuffer()).then(b => crypto.subtle.digest("SHA-256", b)).then(h => Buffer.from(h).toString("hex").slice(0, 12))); return wants.get(port); };
async function open(port, hash = "#/settings") {
  const ctx = await b.newContext();
  const p = await ctx.newPage();
  await traced(p, `${port}-${++pageN}`, TRACE);
  // (The node's permission prompt — Background, for wake-ups — allowed.)
  const allow = setInterval(() => p.evaluate(() => [...(document.getElementById("__freenet_perm_overlay")?.querySelectorAll("button") ?? [])].find(x => x.innerText.trim() === "Allow")?.click()).catch(() => {}), 2000);
  p.on("close", () => clearInterval(allow));
  await p.goto(site(port) + hash);
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  // THE VERSION JUST PUBLISHED, on every page (as the upgrade gate): fx's manifest's hash — a node serves the version
  // before until the new one's pieces arrive (10-28: fy ran an older groups package than fx in one run).
  const want = await wantV(port);
  for (let end = Date.now() + 300000; ; ) {
    const v = await fr()?.evaluate(() => app.siteV).catch(() => null);
    if (v === want) break;
    if (Date.now() > end) throw new Error(`the page on ${port} runs ${v ?? "nothing"}, not the version just published (${want})`);
    say(`  page on ${port} runs ${v ?? "nothing yet"}, waiting for ${want}`);
    await p.goto("about:blank");
    await p.goto(site(port) + hash);
    await pageReady(p);
  }
  return { ctx, p, port, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
}
async function register(u, pin, handle) {
  // LOGIN IS THE NODE'S: whoever is logged in there from before logs out first.
  // (LOGGED IN decided by auth, once it has started — 10-31, k86-mls: the button looked for before auth started missed a
  // session an earlier run left in a build registered again.)
  if ((await u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) || (await u.f.getByRole("button", { name: "Log out", exact: true }).count())) {
    await u.f.getByRole("button", { name: "Log out", exact: true }).first().click({ force: true });
    await until("logged out", () => u.ev(async () => !(await (await app.require("auth")).check.strict())), 60000).catch(() => null);
    await u.p.goto("about:blank");
    await u.p.goto(site(u.port) + "#/chat");
    await pageReady(u.p);
  }
  const dlg = u.f.locator(".auth-dialog");
  await dlg.locator("[data-tab=register]").click();
  await dlg.locator("[data-panel=register] input[name=pin]").fill(pin);
  await dlg.locator("[data-panel=register] input[name=again]").fill(pin);
  await dlg.locator('[data-panel=register] button:has-text("Next")').click();
  await dlg.locator("input[name=kept]").check({ timeout: 60000 }).catch(async e => { say("register: the words step did not show — the dialog says:", JSON.stringify((await dlg.innerText().catch(() => "?")).slice(0, 600))); throw e; });
  await dlg.locator('button:has-text("Create my account")').click();
  // Logged in (the account known), not a fixed wait: registration waits on the identity build up to 180 s.
  for (let i = 0; i < 48; i++) {
    await u.p.waitForTimeout(5000);
    if (await u.ev(async () => !!(await (await app.require("space")).account())).catch(() => false)) break;
  }
  // THE CARD WRITTEN, waited for (10-31: written before the account's tree placed this device, it was refused once
  // and the next step found "no card yet").
  await until("the card written", () => u.ev(async () => ((await (await app.require("directory")).publish()), true)).catch(e => (say(handle, "card publish:", e.message), null)), 180000).catch(e => say(handle, e.message));
  return u.ev(async () => (await (await app.require("space")).account()).id);
}

const step = async (what, p, ms = 180000) => { say("…", what); let t; try { return await Promise.race([p, new Promise((_, no) => (t = setTimeout(() => no(new Error(`STALLED at: ${what}`)), ms)))]); } finally { clearTimeout(t); } };
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, JSON.stringify(got)?.slice(0, 400)), ok || fails.push(what));
const [A, B, C] = await Promise.all([17691, 17692, 17693].map(p => open(p)));
const [aDid, bDid, cDid] = await step("A, B and C register", Promise.all([register(A, PIN.a, "alice"), register(B, PIN.b, "bob"), register(C, PIN.c, "carol")]), 400000);
const sid = await step("A makes a space", A.ev(async () => (await (await app.require("space")).create("server", "Leftover space")).id), 120000);
const board = (u, put) => u.ev(async ([id, put]) => {
  const sp = (await (await app.require("space")).mine()).find(x => x.id === id) ?? window.__probeSpace;
  if (!sp) return "NO SPACE";
  window.__probeSpace = sp;
  const t = await (await app.require("storage")).table((await app.require("space")).board(sp).messages, sp);
  await t.settled;
  if (put) await t.put(put[0], put[1]);
  return t.rows().filter(r => r.value).map(r => r.key);
}, [sid, put]).catch(e => "ERR " + e.message);
const treeOf = u => u.ev(async id => {
  const sp = (await (await app.require("space")).mine()).find(x => x.id === id);
  if (!sp) return { placed: false, members: [], ERR: "not in my spaces" };
  const g = (await app.require("members")).group(sp);
  await g.reconcile();
  return { placed: g.placed(), members: g.members().map(x => String(x).slice(0, 8)) };
}, sid).catch(e => ({ ERR: e.message }));
const has = async (u, key, ms) => { for (const end = Date.now() + ms; Date.now() < end; ) { const r = await board(u); if (Array.isArray(r) && r.includes(key)) return true; await wait(4000); } return false; };
const said = u => u.ev(async id => ((await (await app.require("auth")).identity.upkeepStatus())?.upkeep?.decided ?? []).filter(d => String(d.space) === id).map(d => `${d.step}: ${d.why}`).slice(-3), sid).catch(e => [e.message]);
const joins = async (u, n) => {
  const code = await A.ev(async id => (await app.require("conversation")).createInvite((await (await app.require("space")).mine()).find(s => s.id === id), { uses: 1 }), sid);
  await step("the join", u.ev(async c => (await app.require("conversation")).join(c), code), 180000).catch(e => say("join:", e.message));
  await until(`${n} placed in the joiner's tree and in A's`, async () => { const [x, y] = await Promise.all([treeOf(u), treeOf(A)]); return x.placed && x.members.length === n && y.members?.length === n; }, CROSS_DEVICE_MS, { every: 4000 });
};
await joins(B, 2);
check("A writes before the leftover (control)", (await board(A, ["a-0", "before"])).includes?.("a-0"), await board(A));
// THE LEFTOVER. Each page makes its own operations with its own member, as the pages of October did.
const mine = u => u.ev(async () => { const m = await (await app.require("members")).me(); return { id: String(m.id), leaf: m.leaf }; });
const [ma, mb] = await Promise.all([mine(A), mine(B)]);
const make = (u, o) => u.ev(async ([sid, o]) => {
  const node = await app.require("node"), G = await app.require("groups-glue"), m = await (await app.require("members")).me();
  const space = (await (await app.require("space")).mine()).find(s => s.id === sid), un = node.bytes, hex = node.hex, zero = new Uint8Array(32);
  let ops;
  if (o.take) {
    const [g, root] = G.BeeGroup.create(space.idBytes, m.seed, zero);
    ops = [root, g.add(un(o.take.id), un(o.take.leaf), new Uint8Array(32).fill(0xaa))];
  } else {
    // (A's own page took B's root then: here a check whose owner is B.)
    const l = new G.BeeList([[o.b.id, "did:b", o.b.leaf], [o.a.id, "did:a", o.a.leaf]], ["did:a", "did:b"], "did:b", [["aa".repeat(32), true, "did:a"]]);
    const g = G.BeeGroup.empty(space.idBytes, m.seed);
    const r = g.merge_all(o.ops.map(un), l);
    if (r.applied !== 2) throw new Error("the leftover not taken: " + JSON.stringify(r));
    ops = [g.rotate()[0], g.rotate()[0]];
  }
  return ops.map(hex);
}, [sid, o]).then(async ops => {
  // (Each in its writer's key operations, a row an operation: its hash, its hex — `rules::members::keyop_key`.)
  await u.ev(async ([sid, rows]) => {
    const space = (await (await app.require("space")).mine()).find(s => s.id === sid);
    const t = await (await app.require("storage")).table((await app.require("space")).tableOf(space, "pub-keyops"), space);
    await t.settled;
    for (const [k, v] of rows) await t.put(k, v);
  }, [sid, ops.map(o => [createHash("sha256").update(Buffer.from(o, "hex")).digest("hex"), o])]);
  return ops;
});
const onB = await step("B's own root, A taken in", make(B, { take: ma }));
await step("A's two key changes on it", make(A, { a: ma, b: mb, ops: onB }));
await until("A's node read them", async () => (await treeOf(A), (await said(A)).some(w => /3 waiting|3 set aside|2 set aside|2 waiting/.test(w))), CROSS_DEVICE_MS, { every: 4000 }).catch(e => say(e.message));
say("A's node says", JSON.stringify(await said(A)));
await joins(C, 3).catch(e => check("C placed", false, e.message));
const c1 = await board(C, ["c-1", "C, who joined after"]);
say("C's node says", JSON.stringify(await said(C)));
check("C saves in the space", c1.includes?.("c-1") && !String(c1).startsWith("ERR"), c1);
check("A reads what C wrote", await has(A, "c-1", CROSS_DEVICE_MS), await board(A));
// (B's board opened while it is a member: its page may hear of the removal within seconds, and then lists the space no more.)
check("B reads it too, before it is put out", await has(B, "c-1", CROSS_DEVICE_MS), await board(B));
await step("A kicks B", A.ev(async ([id, did]) => (await (await app.require("moderation")).of((await (await app.require("space")).mine()).find(s => s.id === id))).remove(did), [sid, bDid]), 180000).catch(e => say("kick:", e.message));
await until("A's tree takes B out", async () => { const t = await treeOf(A); return t.members?.length === 2 && !t.members.includes(mb.id.slice(0, 8)); }, CROSS_DEVICE_MS, { every: 4000 }).then(() => check("A's tree takes B out", true), e => check("A's tree takes B out", false, e.message));
const a2 = await board(A, ["a-2", "after B left"]);
check("A saves after the kick", a2.includes?.("a-2") && !String(a2).startsWith("ERR"), a2);
check("C reads it", await has(C, "a-2", CROSS_DEVICE_MS), await board(C));
check("B's board still reads (control)", Array.isArray(await board(B)), await board(B));
check("B does not read what A writes after the kick", !(await has(B, "a-2", 60000)), await board(B));
say("A's node says", JSON.stringify(await said(A)));
say("RESULT", fails.length ? "FAIL " + fails.join("; ") : "PASS");
await b.close();
process.exit(0);
