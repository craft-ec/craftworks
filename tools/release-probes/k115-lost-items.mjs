// K11.5 NOT FOUND IS NOT REMOVED (12-25, live v472: every node had lost someone's posts, and their own list — the one
// record left — emptied itself). On one node: A writes a public post, a private one and one in its space. A page whose
// node does not answer for the tables that hold them, then one whose node has none of them: every item stays listed.
// Removed for good, by a page that does not touch the list, they leave it.
//   node k115-lost-items.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, nodeTrace, pageReady, until } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
let pageN = 0;
const [fresh] = process.argv.slice(2);
// A PIN is the node's: each run its own (a PIN registered by an earlier run is taken).
const PIN = { a: `${fresh}1` };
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
const swap = (buf, from, to) => {
  let n = 0;
  for (const [i, id] of from.entries()) for (let at = buf.indexOf(id); at >= 0; at = buf.indexOf(id, at + 32)) to[i].copy(buf, at), n++;
  return n;
};
async function losing(p, lost) {
  const real = lost.ids.map(x => Buffer.from(x, "hex"));
  const none = real.map(x => Buffer.from(x.map(b => b ^ 0xa5)));
  lost.met = 0;
  await p.routeWebSocket(/./, ws => {
    const node = ws.connectToServer();
    const pass = (to, from, by) => m => {
      if (typeof m === "string") return to.send(m);
      const b = Buffer.from(m);
      const n = swap(b, from, by);
      lost.met += n;
      if (!n || !lost.silent) to.send(b);
    };
    ws.onMessage(pass(node, real, none));
    node.onMessage(pass(ws, none, real));
  });
}
// Another page of the same browser (logged in there): opened afresh, the first one left as it is.
// `lost`: { ids, silent } — what its node says of the contracts `ids` (hex): that it has none (asked for under ids nobody
// ever made, so the node itself answers), or nothing at all.
async function open2(u, lost = null) {
  const p = await u.ctx.newPage();
  if (lost) await losing(p, lost);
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

const sid = await step("A makes a space", A.ev(async name => (await (await app.require("space")).create("server", name)).id, "Mine"));
const r = {};
r.open = await step("A posts", post(A, "open"));
r.own = await step("A posts privately", post(A, "own", { audience: "private" }));
r.here = await step("A posts in its space", post(A, "here", { board: sid, audience: "members" }));
await step("the feed asked", feed(A));
const three = ["open", "own (private)", "here @Mine"];
await becomes("the list is whole, with all three", A, three);

// WHERE THEY ARE: the tables that hold posts — the public one, the private one, the space's two boards.
const ids = await step("their tables", A.ev(async () => { const s = await app.require("storage"); const all = [...(await s.describe()), ...(await s.describeSpaces()).flatMap(x => x.tables)]; return all.filter(t => /^(posts|journal)$|board$/.test(t.name) && t.address).map(t => ({ name: t.name, id: t.address })); }));
say("tables", JSON.stringify(ids.map(x => `${x.name} ${x.id.slice(0, 8)}`)));
check("the three places found", ids.length >= 3, ids.length);
await wait(8000); // (what was written, gone through)
await A.p.close();

for (const silent of [true, false]) {
  const what = silent ? "a node that does not answer" : "a node that has none of them";
  const lost = { ids: ids.map(x => x.id), silent };
  const B = await step(`${what}: a page opened`, open2(A, lost));
  const first = await step("its first feed", feed(B));
  check(`${what}: the list is shown`, same(first.titles, three), first);
  // Read again and again for as long as a place not found is read and the list corrected by it.
  for (let i = 0; i < 12; i++) await feed(B).catch(() => null), await wait(5000);
  check(`${what}: its places were asked for`, lost.met > 0, lost.met);
  const then = await feed(B).catch(e => ({ s: e.message, titles: [] }));
  // (Not answered: shown still, from the list. None there: the places' answer, that nothing is.)
  check(`${what}: the feed ${silent ? "still shows them" : "says what the places say"}`, silent ? same(then.titles, three) && then.s === "unknown" : then.s !== "unknown", then);
  await becomes(`${what}: every item still listed`, B, three, 1000);
  await B.p.close();
}
const C = await step("a page whose node answers", open2(A));
await step("its feed asked", feed(C));
await until("the places answer", async () => (await feed(C)).s !== "unknown", 120000, { every: 1000 }).catch(() => null);
const back = await feed(C);
check("all three there again", same(back.titles, three) && back.s !== "unknown", back);
// REALLY REMOVED, by a page that keeps no list (as an older one): the places read next say so.
for (const [name, ref] of Object.entries(r)) await step(`A removes ${name}`, C.ev(async ref => { const y = await app.require("yours"); const note = y.note; y.note = async () => null; try { await (await app.require("items")).remove(ref); } finally { y.note = note; } }, ref));
await wait(5000);
await C.p.close();
const D = await step("a page opened afresh", open2(A));
await step("its feed asked", feed(D));
await becomes("removed: off the list, on their places' word", D, []);
say("RESULT", fails.length ? `FAIL ${fails.join("; ")}` : "PASS");
await b.close();
