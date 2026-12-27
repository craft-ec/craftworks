// K11.6 THE FEED LAST SHOWN (`yours.home`: Audio's and Video's Home, `items.feed` { open }), on two nodes: A (fx) is in Z's
// space (fz). What Z posts there shows on A's Home, and a page opened afresh shows it at once, before the space is read.
// While A is away Z writes one more, deletes one and keeps one to its admins: each shows as it is once the space answers,
// and in the list kept. A leaves the space: nothing of it is left on the list.
//   node k116-home-list.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, nodeTrace, pageReady, until, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
let pageN = 0;
const [fresh] = process.argv.slice(2);
// A PIN is the node's: each run its own (a PIN registered by an earlier run is taken).
const PIN = { a: `${fresh}1`, z: `${fresh}4` };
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
// Another page of the same browser (logged in there): opened afresh, the first one left as it is.
async function open2(u) {
  const p = await u.ctx.newPage();
  await p.goto(site(u.port) + "#/settings");
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  return { ctx: u.ctx, p, port: u.port, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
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
const A = await open(17691);
const aDid = await step("A registers on fx", register(A, PIN.a, "alice"), 300000);
say("A", aDid.slice(12, 20));
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, JSON.stringify(got)?.slice(0, 400)), ok || fails.push(what));

const spaceBy = `async id => (await (await app.require("space")).mine()).find(s => s.id === id)`;
const post = (u, title, o = {}) => u.ev(async ([title, o]) => (await app.require("items")).submit({ title, body: `about ${title}`, kind: "post", ...o }), [title, o]);

const Z = await open(17693);
await step("Z registers on fz", register(Z, PIN.z, "zed"), 300000);
const make = (u, name) => u.ev(async name => (await (await app.require("space")).create("server", name)).id, name);
const zsid = await step("Z makes a space", make(Z, "Zeds"));
const code = await step("Z's code", Z.ev(async ([id, by]) => (await app.require("conversation")).createInvite(await (0, eval)(by)(id), { uses: 1 }), [zsid, spaceBy]));
await step("A asks to join", A.ev(async c => (await app.require("conversation")).join(c), code));
const placedIn = u => u.ev(async ([id, by]) => { const sp = await (0, eval)(by)(id); if (!sp) return false; const g = (await app.require("members")).group(sp); await g.reconcile(); return g.placed(); }, [zsid, spaceBy]).catch(() => false);
await until("A placed in Z's space", async () => (await placedIn(Z), await placedIn(A)), CROSS_DEVICE_MS, { every: 5000 });


// A's Home, and the list kept of it: the titles of what is Z's.
const home = u => u.ev(async () => { const l = await (await app.require("items")).feed({ open: true }, { kinds: "post", sort: "new", count: 20 }); return { arriving: !!l.state?.arriving, titles: l.filter(e => e.board).map(e => e.title).sort() }; });
const kept = u => u.ev(async () => (await (await app.require("yours")).home.last(["post"])).filter(e => e.board).map(e => e.title).sort());
const same = (x, want) => JSON.stringify(x) === JSON.stringify([...want].sort());
const becomes = async (what, f, want, ms = CROSS_DEVICE_MS) => {
  let got = null;
  await until(what, async () => same((got = await f().catch(e => ({ e: e.message })))?.titles ?? got, want) && !got.arriving, ms, { every: 2000 }).catch(() => null);
  check(what, same(got?.titles ?? got, want) && !got?.arriving, got);
};
const inZeds = { board: zsid, audience: "members" };
const r = {};
for (const x of ["stays", "goes", "narrows"]) r[x] = await step(`Z posts ${x}`, post(Z, x, inZeds));
const three = ["stays", "goes", "narrows"];
await becomes("A's Home has all three", () => home(A), three);
await becomes("the list keeps them", () => (home(A), kept(A)), three, 150000);
await A.p.close();

await step("Z deletes one", Z.ev(async ref => (await app.require("items")).remove(ref), r.goes));
await step("Z keeps one to the admins", Z.ev(async ref => (await app.require("share")).setAudience(ref, "admins"), r.narrows), 240000);
await step("Z posts another", post(Z, "new", inZeds));
await wait(10000);
{
  const A2 = await step("a page opened afresh", open2(A));
  const first = await step("its first Home", home(A2));
  check("at once from the list, still arriving", same(first.titles, three) && first.arriving, first);
  await becomes("then as the space says", () => home(A2), ["stays", "new"]);
  await becomes("and so the list", () => (home(A2), kept(A2)), ["stays", "new"], 150000);
  await A2.p.close();
}
const A3 = await step("a page opened afresh again", open2(A));
const again = await step("its first Home", home(A3));
check("the deleted and the narrowed one are not shown, even at first", same(again.titles, ["stays", "new"]), again);
await step("A leaves the space", A3.ev(async ([id, by]) => { await (await app.require("space")).leave(await (0, eval)(by)(id)); }, [zsid, spaceBy]), 240000);
await becomes("left: not on Home", () => home(A3), []);
await becomes("left: off the list", () => (home(A3), kept(A3)), [], 150000);
say("RESULT", fails.length ? `FAIL ${fails.join("; ")}` : "PASS");
await b.close();
