// K10.8 YOUR OWN LIST (`packages/yours.js`), on three nodes: A (fx) writes a public post, a private one, one in a space of
// its own and one in Z's space (fz): the list becomes whole, and a page opened afresh shows them all at once. One edited,
// one made private, one moved to a space, one removed: the list follows, with nothing listed twice. A's second device
// (fy, by the words) holds the same list, and what each writes reaches the other's. A leaves Z's space: its post there
// is off the list.
//   node k109-yours.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, nodeTrace, pageReady, until, wordsForm, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
let pageN = 0;
const [fresh] = process.argv.slice(2);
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
// A on fx: registered — its WORDS captured as the dialog shows them once.
const A = await open(17691);
let words = null;
A.p.on("framenavigated", () => {});
const capture = setInterval(async () => { if (words) return; const w = await A.f.locator("form.words-once .shown li").allTextContents().catch(() => []); if (w.length >= 12) words = w.join(" "); }, 300);
const aDid = await step("A registers on fx", register(A, PIN.a, "alice"), 300000);
await A.ev(() => { window.__ev = []; app.on(e => /yours|not saved|sealing/i.test(`${e.step} ${e.what ?? ""}`) && window.__ev.push(`${e.t} ${e.step} ${String(e.what ?? "").slice(0, 140)}`)); });
clearInterval(capture);
say("A", aDid.slice(12, 20), "| words captured:", !!words);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, JSON.stringify(got)?.slice(0, 400)), ok || fails.push(what));
async function wordsLogin(u, pin) {
  if ((await u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) || (await u.f.getByRole("button", { name: "Log out", exact: true }).count())) {
    await u.f.getByRole("button", { name: "Log out", exact: true }).first().click({ force: true });
    await until("logged out", () => u.ev(async () => !(await (await app.require("auth")).check.strict())), 60000).catch(() => null);
    await u.p.goto("about:blank");
    await u.p.goto(site(u.port) + "#/settings");
    await pageReady(u.p);
  }
  const d = u.f.locator(".auth-dialog");
  await wordsForm(d);
  await d.locator("form.words textarea[name=words]").fill(words);
  await d.locator("form.words input[name=pin]").fill(pin);
  await d.locator("form.words input[name=again]").fill(pin);
  await d.locator("form.words button[type=submit], form.words button:not([type])").first().click();
  for (const end = Date.now() + CROSS_DEVICE_MS; Date.now() < end; ) { await u.p.waitForTimeout(5000); if (await u.ev(async () => (await (await app.require("space")).account())?.id).catch(() => null)) break; }
  for (let i = 0; i < 24; i++) { if (await u.ev(async () => !!(await (await app.require("keys")).ready())).catch(() => false)) break; await u.p.waitForTimeout(5000); }
}

// The list, in the page: titles by ref, or null while it is not whole. And the feed drawn from it, with its state.
const listed = u => u.ev(async () => { const l = await (await app.require("yours")).held(["post"], 0); return l && l.map(e => `${e.title}${e.private ? " (private)" : ""}${e.board ? ` @${e.board.name}` : ""}`).sort(); });
const feed = u => u.ev(async () => { const l = await (await app.require("items")).feed({ yours: true }, { kinds: ["post"], sort: "new", window: "all" }); return { s: l.state?.s ?? null, titles: l.map(e => `${e.title}${e.private ? " (private)" : ""}${e.board ? ` @${e.board.name}` : ""}`).sort() }; });
const same = (x, want) => JSON.stringify(x) === JSON.stringify([...want].sort());
const becomes = async (what, u, want, ms = 120000) => {
  let got = null;
  await until(what, async () => same((got = await listed(u).catch(e => [e.message])), want), ms, { every: 1000 }).catch(() => null);
  check(what, same(got, want), got);
};
const spaceBy = `async id => (await (await app.require("space")).mine()).find(s => s.id === id)`;
const post = (u, title, o = {}) => u.ev(async ([title, o]) => (await app.require("items")).submit({ title, body: `about ${title}`, kind: "post", ...o }), [title, o]);

const Z = await open(17693);
await step("Z registers on fz", register(Z, PIN.z, "zed"), 300000);
const make = (u, name) => u.ev(async name => (await (await app.require("space")).create("server", name)).id, name);
const zsid = await step("Z makes a space", make(Z, "Zeds"));
const sid = await step("A makes a space", make(A, "Mine"));
const code = await step("Z's code", Z.ev(async ([id, by]) => (await app.require("conversation")).createInvite(await (0, eval)(by)(id), { uses: 1 }), [zsid, spaceBy]));
await step("A asks to join", A.ev(async c => (await app.require("conversation")).join(c), code));
const placedIn = u => u.ev(async ([id, by]) => { const sp = await (0, eval)(by)(id); if (!sp) return false; const g = (await app.require("members")).group(sp); await g.reconcile(); return g.placed(); }, [zsid, spaceBy]).catch(() => false);
await until("A placed in Z's space", async () => (await placedIn(Z), await placedIn(A)), CROSS_DEVICE_MS, { every: 5000 });

const r = {};
r.open = await step("A posts", post(A, "open"));
r.own = await step("A posts privately", post(A, "own", { audience: "private" }));
r.here = await step("A posts in its space", post(A, "here", { board: sid, audience: "members" }));
r.there = await step("A posts in Z's space", post(A, "there", { board: zsid, audience: "members" }));
await step("the feed asked", feed(A));
const four = ["open", "own (private)", "here @Mine", "there @Zeds"];
await becomes("the list is whole, with all four", A, four);
let first = null;
{
  const A2 = await step("a page opened afresh", open2(A));
  first = await step("its first feed", feed(A2));
  check("a fresh page has all four from the list, still being read", same(first.titles, four) && first.s === "unknown", first);
  await until("the places answer", async () => (await feed(A2)).s !== "unknown", 120000, { every: 1000 }).catch(() => null);
  const then = await feed(A2);
  check("then the places say the same", same(then.titles, four) && then.s !== "unknown", then);
}
await step("A edits one", A.ev(async ref => (await app.require("items")).editItem(ref, "changed", { title: "open now" }), r.open));
await becomes("the edited title is listed", A, ["open now", "own (private)", "here @Mine", "there @Zeds"]);
await step("A makes it private", A.ev(async ref => (await app.require("share")).setAudience(ref, "private"), r.open), 240000);
await becomes("made private: listed once, as private", A, ["open now (private)", "own (private)", "here @Mine", "there @Zeds"]);
await step("A moves its private one to its space", A.ev(async ([ref, id, by]) => { const it = await (await app.require("items")).get(ref); return (await app.require("share")).moveTo(it, await (0, eval)(by)(id)); }, [r.own, sid, spaceBy]), 240000);
await becomes("moved: listed once, where it went", A, ["open now (private)", "own @Mine", "here @Mine", "there @Zeds"]);
await step("A removes one", A.ev(async ref => (await app.require("items")).remove(ref), r.here));
const three = ["open now (private)", "own @Mine", "there @Zeds"];
await becomes("removed: off the list", A, three);

say("A words captured:", !!words);
const F = await open(17692);
await step("fy logs in with the words", wordsLogin(F, PIN.b), 420000);
await becomes("the second device holds the same list", F, three, CROSS_DEVICE_MS);
await step("fy posts", post(F, "from fy"));
await becomes("fy's post on fx's list", A, [...three, "from fy"], CROSS_DEVICE_MS);
await step("fx posts", post(A, "from fx"));
await becomes("fx's post on fy's list", F, [...three, "from fy", "from fx"], CROSS_DEVICE_MS);

await step("A leaves Z's space", A.ev(async ([id, by]) => { await (await app.require("space")).leave(await (0, eval)(by)(id)); }, [zsid, spaceBy]), 240000);
const left = ["open now (private)", "own @Mine", "from fy", "from fx"];
const A3 = await step("a page opened afresh", open2(A));
await step("its feed asked", feed(A3));
await becomes("the space left: its post is off the list", A3, left);
await until("the places answer", async () => (await feed(A3)).s !== "unknown", 120000, { every: 1000 }).catch(() => null);
const end = await feed(A3);
check("the feed says the same", same(end.titles, left), end);
say("RESULT", fails.length ? `FAIL ${fails.join("; ")}` : "PASS");
await b.close();
