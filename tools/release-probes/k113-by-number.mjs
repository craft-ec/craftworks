// K10.9 FEEDS BY NUMBER (`items.feed` count, `feed-bar`): 20 at a time whenever made, on two nodes. A (fx) writes posts from
// up to 20 months ago, in public and in a space: its feeds give the newest 20 and the next 20, the same items in the same
// order as everything read whole, and end when there are no more. One removed: the next takes its place. One arriving late:
// in its place by time. Board's page shows posts older than 30 days without a press, and the next as its end is scrolled to.
// B (fz, another account) sees A's public ones in Home the same way.
//   node k113-by-number.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, nodeTrace, pageReady, until, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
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
const A = await open(17691);
const aDid = await step("A registers on fx", register(A, PIN.a, "alice"), 300000);
await A.ev(() => { window.__ev = []; app.on(e => /posts|not saved/i.test(`${e.step} ${e.what ?? ""}`) && window.__ev.push(`${e.t} ${e.step} ${String(e.what ?? "").slice(0, 140)}`)); });
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, JSON.stringify(got)?.slice(0, 400)), ok || fails.push(what));

const DAY = 86400e3;
// A page of a feed beside the same read whole: titles, whether there are more, and whether it is the whole's first `n`.
const page = (u, src, n) => u.ev(async ([src, n]) => {
  const items = await app.require("items");
  const l = await items.feed(src, { kinds: ["post"], sort: "new", count: n });
  const all = await items.feed(src, { kinds: ["post"], sort: "new", window: "all" });
  return { n: l.length, more: l.state?.more, all: all.length, same: l.map(x => x.ref).join() === all.slice(0, n).map(x => x.ref).join(), titles: l.map(x => x.title) };
}, [src, n]);
const settledPage = async (u, src, n, ok) => { let x = null; await until("the page", async () => ok((x = await page(u, src, n))), 120000, { every: 1500 }).catch(() => null); return x; };
const brief = x => x && { n: x.n, more: x.more, all: x.all, same: x.same };
const post = (u, title, days, o = {}) => u.ev(async ([title, at, o]) => (await app.require("items")).submit({ title, body: `about ${title}`, kind: "post", at, ...o }), [title, Date.now() - days * DAY, o]);

// QUIET: nothing in the last 30 days.
await step("A posts three, long ago", (async () => { for (const [t, d] of [["old 1", 100], ["old 2", 250], ["old 3", 600]]) await post(A, t, d); })());
for (const [name, src] of [["its own", { yours: true }], ["Home", { home: true }], ["its feed", { feed: true }]]) {
  const x = await settledPage(A, src, 20, x => x.n >= 3 && x.same);
  check(`quiet: ${name} shows them, and says these are all`, x.titles.filter(t => /^old/.test(t)).join() === "old 1,old 2,old 3" && x.same && x.more === false, brief(x));
}
const shown = u => Promise.all(u.p.frames().map(f => f.evaluate(() => [...document.querySelectorAll(".bd .wall > *")].filter(e => /about /.test(e.innerText)).length).catch(() => 0))).then(ns => Math.max(...ns));
A.ev(() => (location.hash = "#/board")).catch(() => null);
await until("Board's page shows the three", async () => (await shown(A)) === 3, 60000).catch(() => null);
check("quiet: Board's page shows them without a press", (await shown(A)) === 3, await shown(A));

// BUSY: 60 more, every third in a space.
const sid = await step("A makes a space", A.ev(async () => (await (await app.require("space")).create("server", "Mine")).id));
await step("A posts sixty, over 20 days", (async () => { for (let i = 0; i < 60; i++) await post(A, `new ${i}`, i / 3 + 0.01, i % 3 === 2 ? { board: sid, audience: "members" } : {}); })(), 400000);
for (const [name, src] of [["its own", { yours: true }], ["its feed", { feed: true }], ["the space", { space: sid }], ["Home", { home: true }], ["all it may open", { open: true }]])
  for (const n of [20, 40]) {
    const x = await settledPage(A, src, n, x => x.same && x.n === Math.min(n, x.all) && x.all >= 20);
    check(`busy: ${name}, the newest ${n}`, x.same && x.n === Math.min(n, x.all) && x.more === x.all > n, brief(x));
  }
const end = await settledPage(A, { yours: true }, 80, x => x.n === 63);
check("busy: its own to the end", end.n === 63 && end.more === false && end.same, brief(end));

// REMOVED, and LATE.
const first = await settledPage(A, { yours: true }, 20, x => x.same);
await step("the first removed", A.ev(async () => { const items = await app.require("items"); const l = await items.feed({ yours: true }, { kinds: ["post"], sort: "new", count: 1 }); await items.remove(l[0].ref); }));
const after = await settledPage(A, { yours: true }, 20, x => x.titles[0] === first.titles[1] && x.n === 20);
check("removed: the next takes its place", after.titles.slice(0, 19).join() === first.titles.slice(1).join() && after.n === 20 && after.same, after.titles);
await step("one arrives late", post(A, "late", 2.2));
const late = await settledPage(A, { yours: true }, 20, x => x.titles.includes("late"));
check("late: in its place by time", late.same && late.titles.indexOf("late") > 0 && late.titles.indexOf("late") < 19, late.titles);

// ANOTHER PERSON's Home, and Board's page scrolled to its end (your posts there: your profile's, not the space's).
const Z = await open(17693);
await step("Z registers on fz", register(Z, PIN.z, "zed"), 300000);
const z = await settledPage(Z, { home: true }, 20, x => x.n === 20 && x.same && x.titles.includes("late"));
check("another person's Home: the newest 20", z.n === 20 && z.same && z.more === true, brief(z));
const z2 = await settledPage(Z, { home: true }, 60, x => x.titles.includes("old 3") && x.same);
check("another person's Home: to the end", z2.same && z2.more === false && z2.titles.includes("old 3"), brief(z2));

// THE NEWEST FIRST, THE REST BEHIND (`items.profilePosts` soon): a page just opened gives A's posts from their profile's
// newest page; what others said of them, the oldest ones and an edit follow by themselves.
await step("Z answers a post of A's", Z.ev(async did => { const items = await app.require("items"); const p = (await items.feed({ person: did }, { kinds: ["post"], sort: "new", count: 40 })).find(x => x.title === "late"); await items.comment(p.ref, null, "seen"); await items.vote(p.ref, 1); }, aDid));
const A2 = await open2(A);
const soon = await A2.ev(async did => { const l = await (await app.require("items")).feed({ person: did }, { kinds: ["post"], sort: "new", count: 20 }); return { n: l.length, more: l.state?.more }; }, aDid);
check("a page just opened: a person's newest 20", soon.n === 20 && soon.more === true, soon);
let said = null;
await until("what others said", async () => { said = await A2.ev(async did => { const p = (await (await app.require("items")).feed({ person: did }, { kinds: ["post"], sort: "new", count: 20 })).find(x => x.title === "late"); return p && { comments: p.comments, score: p.score }; }, aDid); return said?.comments === 1 && said?.score === 1; }, 120000, { every: 1500 }).catch(() => null);
check("then its comment and its vote are counted", said?.comments === 1 && said?.score === 1, said);
const oldest = await A2.ev(async did => { const items = await app.require("items"); const l = await items.feed({ person: did }, { kinds: ["post"], sort: "new", count: 100 }); const o = l.find(x => x.title === "old 3"); await items.editItem(o.ref, "about old 3, edited"); return { n: l.length, body: (await items.get(o.ref))?.body }; }, aDid);
check("and its oldest is there to edit", oldest.n === 43 && oldest.body === "about old 3, edited", oldest);
await A2.p.close();
A.ev(() => (location.hash = "#/settings")).catch(() => null);
await wait(1500);
A.ev(() => (location.hash = "#/board")).catch(() => null);
await until("Board's page shows 20", async () => (await shown(A)) >= 20, 60000).catch(() => null);
const at20 = await shown(A);
const seenAt = [at20];
for (let i = 0; i < 8; i++) {
  for (const f of A.p.frames()) await f.evaluate(() => document.querySelector(".cw-feedbar-older")?.scrollIntoView()).catch(() => null);
  await wait(1500);
  seenAt.push(await shown(A));
}
check("Board's page: 20, then the rest as its end is scrolled to", at20 >= 20 && at20 <= 40 && seenAt.at(-1) === 43, seenAt);
// DATED A YEAR AHEAD (`kinds.dated`: an item's date is its writer's word): listed after all the others, taking no place on
// the page before, for its writer and for another person; not in Home, nor the week's Hot. One four minutes ahead: in its place.
await step("A posts one dated next year, and one four minutes ahead", (async () => { await post(A, "next year", -365); await post(A, "a fast clock", -4 / 1440); })());
// (Home's public lists are kept by month: that one is in next year's, and not in Home before.)
for (const [who, u, src] of [["its writer", A, { yours: true }], ["another person, on its writer's page", Z, { person: aDid }]]) {
  const top = await settledPage(u, src, 20, x => x.titles[0] === "a fast clock" && x.same);
  check(`dated ahead: ${who}, the newest 20`, top.n === 20 && top.same && top.titles[0] === "a fast clock" && !top.titles.includes("next year"), top.titles);
  const every = await settledPage(u, src, 100, x => x.titles.at(-1) === "next year");
  check(`dated ahead: ${who}, last of all`, every.titles.at(-1) === "next year" && every.more === false, every.titles.slice(-3));
}
const zh = await settledPage(Z, { home: true }, 20, x => x.titles[0] === "a fast clock" && x.same);
check("dated ahead: another person's Home", zh.n === 20 && zh.same && zh.titles[0] === "a fast clock" && !zh.titles.includes("next year"), zh.titles);
const hot = await Z.ev(async () => (await (await app.require("items")).feed({ home: true }, { kinds: ["post"], sort: "hot", window: "week" })).map(x => x.title));
check("dated ahead: not in the week's Hot", hot.includes("a fast clock") && !hot.includes("next year"), hot.length);
Z.ev(() => (location.hash = "#/board")).catch(() => null);
await until("Board's page of another person", async () => (await shown(Z)) >= 20, 60000).catch(() => null);
await Z.p.screenshot({ path: `${TRACE}/board.png` });
say("RESULT", fails.length ? `FAIL ${fails.join("; ")}` : "PASS");
await b.close();
