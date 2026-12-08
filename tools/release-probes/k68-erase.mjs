// #68 A BINDING NOBODY ERASES, on fx/fy/fz: A (fx) and B (fy) are two accounts; A makes a space, B joins by A's code,
// A KICKS B. B then rewrites its card WITHOUT its member (what a kicked member may do) and closes. A FRESH device of A's
// (fz, by the words — nothing of the space cached) merges the space's tree: it places A, keeps B out, and no key
// operation waits on B's history (the add's binding, `b/<member>` in the adder's feed, says whose B's member is).
//   node k68-erase.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { traced, traceDir, pageReady, until, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
let pageN = 0;
const [fresh, phase = "all"] = process.argv.slice(2);
// A PIN is the node's: each run its own (a PIN registered by an earlier run is taken).
const PIN = { a: `${fresh}1`, b: `${fresh}2`, c: `${fresh}3`, z: `${fresh}4` };
const site = port => `http://127.0.0.1:${port}/v1/contract/web/EckhKsQWCG6hSJqhRvxXqBEkFMBCm41YHTKnKRmMznpJ/?fresh=${fresh}`;
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const wait = ms => new Promise(r => setTimeout(r, ms));
const wants = new Map();
// (PER NODE: each node serves its own last copy of the site — 10-28, fx's update never reached fy or fz — so a page must
// run what ITS node serves, published there too.)
const wantV = port => { if (!wants.has(port)) wants.set(port, fetch(`http://127.0.0.1:${port}/v1/contract/web/EckhKsQWCG6hSJqhRvxXqBEkFMBCm41YHTKnKRmMznpJ/manifest.json`).then(r => r.arrayBuffer()).then(b => crypto.subtle.digest("SHA-256", b)).then(h => Buffer.from(h).toString("hex").slice(0, 12))); return wants.get(port); };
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
  if ((await u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) || (await u.f.getByRole("button", { name: "Log out" }).count())) {
    await u.f.getByRole("button", { name: "Log out" }).first().click({ force: true });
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
const epochOf = (u, id) => u.ev(async id => { const sp = (await (await app.require("space")).mine()).find(s => s.id === id); return sp ? (await (await app.require("keys")).group(sp).ready())?.epoch ?? null : null; }, id);
const admitRun = (u, id) => u.ev(async id => { const sp = (await (await app.require("space")).mine()).find(s => s.id === id); return (await app.require("conversation")).admit(sp); }, id);
const acceptRun = u => u.ev(async () => (await (await app.require("conversation")).accept()).map(s => s.id));

const step = async (what, p, ms = 180000) => { say("…", what); let t; try { return await Promise.race([p, new Promise((_, no) => (t = setTimeout(() => no(new Error(`STALLED at: ${what}`)), ms)))]); } finally { clearTimeout(t); } };
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, JSON.stringify(got)?.slice(0, 400)), ok || fails.push(what));
let words = null;
const A = await open(17691);
const capture = setInterval(async () => { if (words) return; const w = await A.f.locator("form.words-once .shown li").allTextContents().catch(() => []); if (w.length >= 12) words = w.join(" "); }, 300);
const aDid = await step("A registers on fx", register(A, PIN.a, "alice"), 300000);
clearInterval(capture);
const B = await open(17692);
const bDid = await step("B registers on fy", register(B, PIN.b, "bob"), 300000);
say("A", aDid.slice(12, 20), "B", bDid.slice(12, 20), "| words captured:", !!words);
const sid = await step("A makes a space", A.ev(async () => (await (await app.require("space")).create("server", "Binding space")).id), 120000).catch(e => say("space:", e.message));
const treeOf = u => u.ev(async id => {
  const sp = (await (await app.require("space")).mine()).find(x => x.id === id);
  if (!sp) return { placed: false, members: [], ERR: "not in my spaces" };
  const g = (await app.require("members")).group(sp);
  const said = await g.reconcile();
  const me = await (await app.require("members")).me();
  // (G2c 3b: the merge is the NODE's — what waits is said in its case, `Decided.why`: "… (N placed, M waiting, …)".)
  const w = /(\d+) waiting/.exec(String(said?.why ?? ""));
  return { placed: g.placed(), members: g.members().map(x => String(x).slice(0, 8)), me: String(me.id).slice(0, 8), waiting: w ? Number(w[1]) : null, waits: [String(said?.why ?? "").slice(0, 200)] };
}, sid).catch(e => ({ ERR: e.message }));
const code = await A.ev(async id => { const sp = (await (await app.require("space")).mine()).find(s => s.id === id); return (await app.require("conversation")).createInvite(sp, { uses: 1 }); }, sid);
await step("B joins", B.ev(async c => (await app.require("conversation")).join(c), code), 180000).catch(e => say("join:", e.message));
let tA = null, tB = null;
for (const end = Date.now() + CROSS_DEVICE_MS; Date.now() < end; ) {
  tA = await step("A's space tree", treeOf(A), 120000).catch(e => ({ ERR: e.message }));
  tB = await step("B's space tree", treeOf(B), 120000).catch(e => ({ ERR: e.message }));
  if (tA?.members?.length === 2 && tB?.placed) break;
  await wait(10000);
}
check("A's tree places B", tA?.members?.length === 2 && tA.members.includes(tB?.me), { tA, tB });
await step("A kicks B", A.ev(async ([id, did]) => { const sp = (await (await app.require("space")).mine()).find(s => s.id === id); return (await (await app.require("moderation")).of(sp)).remove(did); }, [sid, bDid]), 180000).catch(e => say("kick:", e.message));
let tK = null;
for (let i = 0; i < 18; i++) {
  tK = await step("A's space tree after the kick", treeOf(A), 120000).catch(e => ({ ERR: e.message }));
  if (tK?.members && !tK.members.includes(tB?.me)) break;
  await wait(10000);
}
check("A's tree takes B out", !!tK?.members && !tK.members.includes(tB?.me), { tK });
// B ERASES its member from its card (a kicked member's own card is its own to write), then closes — its page would set it again.
const erased = await B.ev(async () => {
  const sp = await (await app.require("space")).account.strict();
  const t = await (await app.require("storage")).publicTail("card", sp.shared);
  await t.put("beekem", "");
  return t.rows().find(r => r.key === "beekem")?.value ?? null;
}).catch(e => "ERR " + e.message);
say("B's card member after the erase:", JSON.stringify(erased));
await B.ctx.close();
// A's CODE for C made now, then A's page CLOSED: what C needs of the space's history is answered by A's NODE (R7 —
// FOUNDATION (f); 11-03: with A's page open, A's page answered and the node's answer went unseen).
const code2 = await A.ev(async id => { const sp = (await (await app.require("space")).mine()).find(s => s.id === id); return (await app.require("conversation")).createInvite(sp, { uses: 1 }); }, sid);
await A.ctx.close();
// C: a NEW ACCOUNT on fz, joining after the erase.
const Z = await open(17693);
const cDid = await step("C registers on fz", register(Z, PIN.z, "carol"), 300000);
// (Control: the card C reads for B really has no member now — else this run tests nothing.)
let bCard = null;
for (const end = Date.now() + CROSS_DEVICE_MS; Date.now() < end; ) { bCard = await Z.ev(async d => { const c = await (await app.require("directory")).card(d, { fresh: true }); return c ? { beekem: c.beekem ?? null } : null; }, bDid).catch(e => ({ ERR: e.message })); if (bCard && !bCard.beekem) break; await wait(5000); }
check("control: C reads B's card without its member", !!bCard && !bCard.beekem, bCard);
await step("C joins", Z.ev(async c => (await app.require("conversation")).join(c), code2), 180000).catch(e => say("join C:", e.message));
let tZ = null;
for (const end = Date.now() + CROSS_DEVICE_MS; Date.now() < end; ) {
  tZ = await step("C's space tree", treeOf(Z), 120000).catch(e => ({ ERR: e.message }));
  if (tZ?.placed && tZ.waiting === 0) break;
  await wait(10000);
}
check("C's fresh tree places C", !!tZ?.placed, tZ);
check("B stays out in C's tree", !!tZ?.members && !tZ.members.includes(tB?.me), tZ);
check("no key operation waits on B's history in C's merge", tZ?.waiting === 0, tZ);
say("RESULT", fails.length ? "FAIL " + fails.join("; ") : "PASS");
await b.close();
process.exit(0);
