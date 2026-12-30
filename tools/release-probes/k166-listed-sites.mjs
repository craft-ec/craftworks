// WEBSITES ON BUILDER'S EVERYONE PAGE (`site-listing`, `builder-everyone`): a new site published is listed only if its maker
// ticks it (12-30: the first is often a test), and is their pinned version then; a visitor on the other node (17692) sees it drawn, opens its page and the site itself; its name changed and
// published again, it is the same entry, with what was said about it kept; unticked, it is gone from the list and still
// published; one published before there was a list is not ticked; one taken down is gone from the list too.
//   node k166-listed-sites.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : JSON.stringify(got)?.slice(0, 600)), ok || fails.push(what));
const pause = ms => new Promise(r => setTimeout(r, ms));
const NAME = `Bikes ${fresh}`;
// (SHOTS=<folder>: pictures of it, as it goes.)
const shot = (pg, name) => process.env.SHOTS && pause(1500).then(() => pg.screenshot({ path: `${process.env.SHOTS}/${name}.png` }));
const base = port => `http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}`;
const open = async (port, name) => {
  const p = await (await b.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 })).newPage();
  await traced(p, name, TRACE);
  p.on("pageerror", e => check("no error on the page", false, e.message));
  p.on("console", m => /is not granted|not declared/.test(m.text()) && check("nothing refused to the app", false, m.text()));
  const go = async hash => (await p.goto("about:blank"), await p.goto(`${base(port)}#${hash}`), await pageReady(p));
  // (The frame `css` is in. A frame on its way out never answers: not waited for.)
  const within = (css, ms = 90000) => until(css, async () => { for (const f of p.frames()) if (await Promise.race([f.locator(css).count().catch(() => 0), pause(2000)])) return f; return null; }, ms, { every: 300 }).catch(async e => { say("on the page:", (await Promise.all(p.frames().map(f => Promise.race([f.evaluate(() => document.body.innerText.slice(-500)).catch(() => ""), pause(1500)])))).join(" || ").replace(/\n+/g, " | ")); await shot(p, "stuck"); throw e; });
  const page = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  return { p, go, within, page };
};
const A = await open(17691, "17691");
const V = await open(17692, "17692");
await A.go("/chat");
const me = await A.page().evaluate(async () => ((await (await app.require("auth")).check()) ? (await app.require("space")).me() : null)).catch(() => null);
if (!me) await register({ p: A.p, f: A.p.frameLocator("#app"), ev: (fn, arg) => A.page().evaluate(fn, arg) }, `${fresh}-Ann`, { say, called: "Ann" });

await A.go("/builder/new");
let a = await A.within("#site-name");
await A.p.getByText("Not now", { exact: true }).click({ timeout: 1500 }).catch(() => null);
await a.locator("#site-name").fill(NAME);
await a.locator(".starts button").nth(1).click();
a = await A.within(".bd .right h2", 180000); // (a new account: its first private picture waits for its node, up to a minute)
// (A new account's first private file waits for its node's first salt: 2 to 145 s, 12-29.)
const saved = () => until("saved", async () => /^(Saved.*|Published)$/.test(await a.locator(".kept").textContent()), 240000);
const publish = async (tick, first) => {
  await saved();
  await a.locator("[data-do=publish]").click();
  const box = a.locator(".dlg #listed");
  await box.waitFor({ timeout: 30000 });
  const was = await box.isChecked();
  if (tick !== null) await box.setChecked(tick);
  if (first) await shot(A.p, "publish");
  await a.locator("[data-do=publishnow]").click();
  await a.locator(".dlg code, .dlg .bad").first().waitFor({ timeout: 180000 });
  const said = await a.locator(".dlg").innerText();
  await a.locator(".dlg [data-do=close]").first().click();
  return { was, said };
};
const listed = () => A.page().evaluate(async () => (await (await app.require("items")).feed({ yours: true }, { kinds: ["website"], sort: "new", window: "all" })).map(x => ({ ref: x.ref, title: x.title, body: x.body, meta: x.meta, files: x.files.map(f => f.size) })));
const mine = async name => (await listed()).filter(x => x.title === name);

const one = await publish(true, true);
check("a new one is not ticked by itself; ticked, it is said to be listed", !one.was && /Everyone page too/.test(one.said), one);
const [it] = await mine(NAME);
check("it is an item, with a small picture", !!it?.meta.address && it.files[0] < 250000, it);

// ── A VISITOR ──
const seen = name => until(`${name} in the list`, async () => {
  await V.go("/discover/builder");
  const f = await V.within(".cw-templates a, .cw-state", 30000);
  const l = await f.evaluate(() => [...document.querySelectorAll(".cw-templates > *")].map(x => x.innerText));
  if (!l.some(t => t.includes(name))) return null;
  return until("drawn", async () => ((await f.locator(".cw-templates > *", { hasText: name }).locator(".in").evaluate(e => e.shadowRoot.textContent.length)) > 300 ? f : null), 30000);
}, 180000, { every: 3000 }).catch(() => null);
let v = await seen(NAME);
check("a visitor sees it on Everyone, drawn", !!v);
await shot(V.p, "everyone");
await v.locator(".cw-templates a", { hasText: NAME }).first().click();
v = await V.within("a.look .cw-tpic.large");
// (Its own headings: not those in the picture.)
const names = await v.evaluate(() => [...document.querySelectorAll("h1")].filter(x => x.offsetHeight).map(x => x.textContent));
const href = await v.locator(".cw-head a.primary").getAttribute("href");
await until("its first page", async () => (await v.locator(".look .in").evaluate(e => e.shadowRoot.textContent.length)) > 300, 30000).catch(() => null);
check("its page: opens the site, one name, votes and comments", href?.endsWith(`/v1/contract/web/${it?.meta.address}/`) && names.length === 1 && (await v.locator(".cw-page .cw-votes").count()) > 0 && (await v.locator(".thread").count()) > 0, { href, names });
await shot(V.p, "website");
const away = await (await b.newContext()).newPage();
check("the site itself opens there", await until("the site", async () => (await away.goto(href).catch(() => null), await pause(1500), (await away.frames().at(-1).evaluate(() => document.body.innerText).catch(() => "")).includes("Old bikes")), 60000, { every: 2000 }).catch(() => false));
await away.context().close();

// ── ITS NAME CHANGED, PUBLISHED AGAIN; what its maker wrote about it stays ──
await A.page().evaluate(async r => { const items = await app.require("items"); const x = await items.get(r); await items.editItem(r, "We mend them all", { title: x.title, meta: { ...x.meta, tags: ["bikes"] } }); }, it.ref);
await a.locator(".tabs [data-tab=site]").click();
await a.locator("#sn").fill(`${NAME} two`), await a.locator("#sn").press("Tab"), await pause(700);
const two = await publish(null);
const [again] = await mine(`${NAME} two`);
check("published again: the same entry, its new name, its words and tags kept", two.was && again?.ref === it.ref && again.body === "We mend them all" && again.meta.tags?.[0] === "bikes" && !(await mine(NAME)).length, { two, again });
await A.go(`/builder/p/${it.ref}`);
let w = await A.within(".cw-head a.primary");
check("its maker edits it in Builder from there", /#\/builder\/p\/[0-9a-f]{16}$/.test((await w.locator(".cw-head a", { hasText: "Edit in Builder" }).getAttribute("href").catch(() => "")) ?? ""));
await A.go("/builder");
w = await A.within(".site a");
check("said in the list of theirs", /listed for everyone/.test(await w.locator(".site", { hasText: `${NAME} two` }).innerText()));
await shot(A.p, "yours-sites");
await w.locator(".site > a", { hasText: `${NAME} two` }).click();
a = await A.within(".bd .right h2");

// ── NO LONGER LISTED, STILL PUBLISHED ──
const off = await publish(false);
check("unticked: said, and gone from the list", /no longer on/.test(off.said) && !(await listed()).some(x => x.ref === it.ref), off);
const still = await publish(null);
check("…it stays unticked, as one published before there was a list", !still.was && !/Everyone page/.test(still.said), still);
const back = await publish(true);
check("listed again by its maker's tick", /Everyone page too/.test(back.said) && (await mine(`${NAME} two`)).length === 1, back);
await A.go("/builder");
w = await A.within(".site a");
const row = w.locator(".site", { hasText: `${NAME} two` });
await row.getByText("Delete", { exact: true }).click();
await w.locator(".cw-ask button[type=submit]").click();
check("taken down: gone from the list", await until("gone", async () => !(await mine(`${NAME} two`)).length, 60000).catch(() => false));
await b.close();
say("RESULT", fails.length ? `FAIL ${fails.length}: ${fails.join("; ")}` : "PASS");
