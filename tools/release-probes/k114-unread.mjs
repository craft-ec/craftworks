// K11.4 UNREAD IN EVERY SPACE, on two nodes: B (fy) is in seven spaces of A's (fx) — more than a page looks at together
// (`activity.scan`, AT_ONCE). A posts in the first and the last with B's page closed: B's next page counts one in each and
// none in the others, and its housekeeping (`upkeep`, which comes after) still finds every space held.
//   node k114-unread.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, register, until, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
let pageN = 0;
const [fresh] = process.argv.slice(2);
const site = port => `http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}`;
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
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
const fails = [];
const check = (what, ok, d) => { say(ok ? "PASS" : "FAIL", what, JSON.stringify(d ?? null).slice(0, 400)); if (!ok) fails.push(what); };
const N = 7;

const [A, B] = await Promise.all([open(17691), open(17692)]);
for (const u of [A, B])
  if (await u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) {
    await u.ev(async () => (await app.require("auth")).logout()).catch(() => {});
    await u.p.goto("about:blank");
    await u.p.goto(site(u.port) + "#/chat");
    await pageReady(u.p);
  } else {
    await u.p.goto(site(u.port) + "#/chat");
    await pageReady(u.p);
  }
say("A and B register");
await register(A, `${fresh}-a`, { say });
await register(B, `${fresh}-b`, { say });
say("A makes the spaces, B joins each");
const ids = [];
const counts = () => B.ev(async ids => { const a = await app.require("activity"); return ids.map(id => a.of(id)); }, ids).catch(() => []);
for (let i = 0; i < N; i++) {
  const { id, code } = await until(`space ${i}`, () => A.ev(async i => {
    const [space, roles] = await Promise.all(["space", "roles"].map(n => app.require(n)));
    const sp = (await space.mine()).find(s => s.name === `Room ${i}`) ?? (await space.create("server", `Room ${i}`));
    const r = await roles.of(sp);
    await r.settled;
    if (!r.apps().includes("board")) await r.enable("text", true); // (Board counts what is new only where the space uses it)
    return { id: sp.id, code: await (await app.require("conversation")).createInvite(sp, { uses: 1 }) };
  }, i).catch(() => null), 120000, { every: 3000 });
  await B.ev(async c => (await app.require("conversation")).join(c), code);
  ids.push(id);
}
const post = (id, title) => until(`${title} posted`, () => A.ev(async ([board, title]) => (await app.require("items")).submit({ kind: "post", title, body: "", files: [], audience: "members", board, meta: {} }), [id, title]).catch(() => null), 120000, { every: 3000 });
const here = (u, id) => u.ev(async id => (await (await app.require("items")).list({ board: id }, "new", ["post"], { window: "all" })).map(x => x.title), id).catch(() => []);
await Promise.all(ids.map((id, i) => post(id, `seen ${i}`)));
await until("B reads one post in each", async () => (await Promise.all(ids.map((id, i) => here(B, id).then(t => t.includes(`seen ${i}`))))).every(Boolean), CROSS_DEVICE_MS, { every: 3000 });
await until("one counted in each", async () => (await counts()).join() === ids.map(() => 1).join(), Number(process.env.EACH_MS ?? CROSS_DEVICE_MS), { every: 1000 }).catch(async () => say("  counted:", JSON.stringify(await counts()), JSON.stringify(await B.ev(async () => { const a = await app.require("activity"); return { ready: a.ready(), recent: a.recent().map(e => [e.where, e.text, e.read]) }; }).catch(e => e.message))));
await until("all marked read", () => B.ev(async ids => { const a = await app.require("activity"); await a.markAllRead("recent"); return ids.every(id => !a.of(id)); }, ids), 60000, { every: 1000 });
await new Promise(r => setTimeout(r, 6000)); // (what is read is kept)
await B.p.goto("about:blank");
// The spaces B's page looks at first and last, by its own order.
const order = await A.ev(async () => (await (await app.require("space")).mine()).map(s => s.id));
const [first, last] = [order.find(x => ids.includes(x)), order.findLast(x => ids.includes(x))];
await post(first, "new in the first");
await post(last, "new in the last");
say("B opens its page again");
await B.p.goto(site(17692) + "#/settings");
await pageReady(B.p);
const t0 = Date.now();
const want = ids.map(id => (id === first || id === last ? 1 : 0));
await until("both counted", async () => (await counts()).join() === want.join(), CROSS_DEVICE_MS).catch(() => null);
const got = await counts();
check("one unread in the first and in the last, none elsewhere", got.join() === want.join(), { got, want, ms: Date.now() - t0 });
const held = () => B.ev(async ids => { const life = await app.require("lifecycle"); return ids.map(id => life.state("group", id)?.s ?? null); }, ids).catch(() => []);
await until("each held", async () => { const h = await held(); return h.length === N && h.every(s => s === "HELD"); }, CROSS_DEVICE_MS).catch(() => null);
check("its housekeeping came after, and holds every space", (await held()).join() === ids.map(() => "HELD").join(), await held());

say("RESULT", fails.length ? `FAIL ${fails.join("; ")}` : "PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
