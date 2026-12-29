// TEMPLATES IN BUILDER (`site-template`, `builder-templates`, `builder-browse`, `template-view`): a site, a layout and a section
// saved as templates; the section and the layout put into a site; the lists; a private one said to be so, and its file
// without the item that was inserted; a visitor on the other node (17692) sees the shared ones drawn, never the private one;
// a website made from one, and from its file; one that was tampered with refused, nothing asked from outside.
//   node k162-templates.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : JSON.stringify(got)?.slice(0, 600)), ok || fails.push(what));
const NAME = `Bikes ${fresh}`;
const NAMES = { site: `Workshop ${fresh}`, layout: `Way back ${fresh}`, section: `Three cards ${fresh}` };
const pause = ms => new Promise(r => setTimeout(r, ms));

const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } });
const p = await ctx.newPage();
await traced(p, "17691", TRACE);
p.on("pageerror", e => check("no error on the page", false, e.message));
p.on("console", m => /is not granted|not declared/.test(m.text()) && check("nothing refused to the app", false, m.text()));
const go = async hash => {
  await p.goto("about:blank");
  await p.goto(`http://127.0.0.1:17691/v1/contract/web/${SITE}/?fresh=${fresh}#${hash}`);
  await pageReady(p);
};
await go("/chat");
const page = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
const me = await page().evaluate(async () => ((await (await app.require("auth")).check()) ? (await app.require("space")).me() : null)).catch(() => null);
if (!me) await register({ p, f: p.frameLocator("#app"), ev: (fn, arg) => page().evaluate(fn, arg) }, `${fresh}-Ann`, { say, called: "Ann" });

// The frame Builder is in, once `css` is there. (A frame on its way out never answers: not waited for.)
const within = css => until(css, async () => { for (const f of p.frames()) if (await Promise.race([f.locator(css).count().catch(() => 0), pause(2000)])) return f; return null; }, 90000, { every: 300 });
await go("/builder/new");
let a = await within("#site-name");
await p.getByText("Not now", { exact: true }).click({ timeout: 1500 }).catch(() => null);
await a.locator("#site-name").fill(NAME);
await a.locator(".starts button").nth(1).click();
a = await within(".bd .right h2");

const tab = t => a.locator(`.tabs [data-tab=${t}]`).click();
const dlg = () => a.locator(".dlg");
const ready = async () => dlg().locator("form input").first().waitFor({ timeout: 60000 });
const save = async (name, who = null) => {
  await ready();
  await dlg().locator("form input").first().fill(name);
  if (who) await dlg().locator("select[name=audience]").selectOption(who);
  await dlg().locator(".go").click();
  await dlg().getByText("See it", { exact: true }).or(dlg().locator(".bad:not(:empty)")).first().waitFor({ timeout: 120000 });
  const href = await dlg().locator("a.primary").getAttribute("href", { timeout: 2000 }).catch(() => null);
  check(`saved: ${name}`, !!href, await dlg().innerText());
  await dlg().locator("[data-do=close]").first().click();
  return href;
};
// ── SAVED ──
await tab("site");
await a.locator("[data-do=savesite]").click();
await save(NAMES.site);
await tab("site");
await a.locator('.left [data-page="layout-article"]').first().click();
await tab("page");
await a.locator("[data-do=savelayout]").click();
await save(NAMES.layout);
await tab("site");
await a.locator('.left [data-page="home"]').first().click();
await tab("layers");
await a.locator(".left [data-layer]").filter({ hasText: /^Section/ }).nth(1).click();
await a.locator("[data-do=savething]").click();
await save(NAMES.section);
// ── PUT IN ──
const sections = () => a.locator(".canvas").locator(".root .section").count();
const had = await sections();
await tab("blocks");
await a.locator("[data-do=sectionfrom]").click();
await dlg().locator(".cw-templates button", { hasText: NAMES.section }).first().click({ timeout: 60000 });
check("a section from a template", await until("the section", async () => (await sections()) > had, 60000).catch(() => false));
await tab("site");
await a.locator("[data-do=layoutfrom]").click();
await dlg().locator(".cw-templates button", { hasText: NAMES.layout }).first().click({ timeout: 60000 });
check("a layout from a template", await until("the layout", async () => (await a.locator("#pn").inputValue({ timeout: 1000 }).catch(() => "")) === NAMES.layout, 60000).catch(() => false));
// ── A PRIVATE ONE, with a private item in it ──
const note = await page().evaluate(async t => (await app.require("items")).submit({ kind: "note", title: t, body: "The shed's code is 1234", audience: "private" }), `Secret ${fresh}`);
await tab("site");
await a.locator('.left [data-page="home"]').first().click();
await tab("blocks");
await a.locator("[data-do=insert]").click();
const insert = p.frameLocator("#app").locator("dialog.cw-insert");
await insert.locator("input[type=search], .find input").first().fill(note);
await insert.locator(".rows button").first().click({ timeout: 60000 });
await p.frameLocator("#app").getByText("Insert anyway", { exact: true }).click({ timeout: 3000 }).catch(() => null);
await until("the note inserted", async () => (await a.locator(".canvas").evaluate(e => e.shadowRoot.textContent)).includes("shed"), 60000);
await tab("site");
await a.locator("[data-do=savesite]").click();
await ready();
check("what not everyone can see is named", await until("the line", async () => (await dlg().innerText()).includes(`“Secret ${fresh}”`), 20000).catch(() => false), await dlg().innerText());
const mine = await save(`Mine ${fresh}`, "private");
const kept = await page().evaluate(async r => { const it = await (await app.require("items")).get(r); return { only: it.private, text: await (await (await app.require("files")).get(it.files[0])).text() }; }, mine.split("/p/")[1]);
check("the private one is private", kept.only === true);
check("it does not say which item was inserted", !kept.text.includes(note.split("/").pop()) && kept.text.includes("shed"));
await until("the draft saved", async () => /^Saved/.test(await a.locator(".kept").textContent()), 60000);

// ── A VISITOR, on the other node ──
const v = await (await b.newContext({ viewport: { width: 1200, height: 900 } })).newPage();
const outside = [];
for (const x of [p, v]) x.on("request", r => /^https?:\/\/(?!127\.0\.0\.1)/.test(r.url()) && outside.push(r.url()));
await v.goto(`http://127.0.0.1:17692/v1/contract/web/${SITE}/?fresh=${fresh}#/discover/builder`);
const seen = async f => { for (const x of v.frames()) { const r = await Promise.race([x.evaluate(f).catch(() => null), pause(2000)]); if (r) return r; } return null; };
const list = await until("the shared ones, drawn", async () => { const l = await seen(() => { const t = [...document.querySelectorAll(".cw-templates > *")]; return t.length ? t.map(x => [x.innerText, x.querySelector(".in")?.shadowRoot?.textContent.length ?? 0]) : null; }); return Object.values(NAMES).every(n => l?.some(([t, drawn]) => t.includes(n) && drawn > 500)) ? l : null; }, 240000, { every: 3000 }).catch(() => null);
check("a visitor sees the shared ones, drawn", !!list);
check("… and not the private one", !!list && !list.some(([t]) => t.includes(`Mine ${fresh}`)), list);
await v.context().close();

// ── A WEBSITE FROM ONE, and one tampered with ──
await go("/builder/templates");
a = await within(".cw-templates a");
await a.locator(".cw-templates a", { hasText: NAMES.site }).first().click();
a = await within(".cw-tpic.large");
await a.locator("button", { hasText: "Make a website from it" }).click();
a = await within(".bd .right h2");
check("a website made from it", (await a.locator(".canvas").evaluate(e => e.shadowRoot.textContent)).includes("Tove"));
// ── THE SAME FROM ITS FILE on this device, under a name of its own; another file is refused. ──
await go("/");
const its = await page().evaluate(async () => {
  const [items, files] = [await app.require("items"), await app.require("files")];
  const it = (await items.feed({ yours: true }, { kinds: ["template"], sort: "new", window: "all" })).find(x => x.meta?.what === "site");
  return (await files.get(it.files[0])).text();
});
await go("/builder/new");
a = await within("#site-name");
const choose = body => a.locator(".starts input[type=file]").setInputFiles({ name: "template.json", mimeType: "application/json", buffer: Buffer.from(body) });
const refuses = async (what, body, words) => {
  await a.locator(".said").evaluateAll(l => l.forEach(x => (x.textContent = "")));
  await choose(body);
  check(`${what} is refused`, await until("the words", async () => words.test(await a.locator(".said").innerText({ timeout: 1000 })), 20000).catch(() => false));
};
const changed = f => { const t = JSON.parse(its); f(t); return JSON.stringify(t); };
await refuses("a file that is no template", "{}", /not a template that can be used/);
await refuses("a broken file", its.slice(0, 5000), /not a template that can be used/);
await refuses("one that loads something", changed(t => (t.site.css = "body{background:url(http://evil.example/x.png)}")), /not a template that can be used/);
await refuses("one with a script", changed(t => t.site.pages[0].kids.push({ type: "script", text: "alert(1)" })), /not a template that can be used/);
await refuses("a layout's file", changed(t => (t.what = "layout")), /not a whole website/);
await refuses("too large a file", " ".repeat(6.1e6), /too large/);
await a.locator("#site-name").fill(`From a file ${fresh}`);
await choose(its);
a = await within(".bd .right h2");
check("a website from a file", await until("its text", async () => (await a.locator(".canvas").evaluate(e => e.shadowRoot.textContent)).includes("Tove"), 20000).catch(() => false));
// (Its pictures are kept behind the editor: said until they are, and then there on a page opened afresh.)
check("its pictures are kept", await until("all kept", async () => (await a.locator(".kept").innerText()) === "Saved", 90000).catch(() => false), await a.locator(".kept").innerText());
const madeAt = await page().evaluate(() => location.hash.slice(1));
await go("/");
await go(madeAt);
a = await within(".bd .right h2");
await pause(2000);
check("opened again, nothing of it is missing", !(await a.locator(".dlg[open]").count()), await a.locator(".dlg").innerText().catch(() => ""));
await go("/");
const bad = await page().evaluate(async title => {
  const [items, files] = [await app.require("items"), await app.require("files")];
  const it = (await items.feed({ yours: true }, { kinds: ["template"], sort: "new", window: "all" })).find(x => x.meta?.what === "site");
  const f = JSON.parse(await (await files.get(it.files[0])).text());
  f.site.css = "body{background:url(http://evil.example/x.png)}";
  const ref = await files.put(new File([JSON.stringify(f)], "template.json", { type: it.files[0].type }), { app: "builder", inline: false });
  return items.pageOf(await items.submit({ kind: "template", title, body: "", files: [ref], audience: "private", meta: { what: "site" } }), "template");
}, `Bad ${fresh}`);
await go(bad.slice(1));
a = await within(".cw-tpic.large");
check("one tampered with is refused", await until("the words", async () => /not a template that can be used/.test(await a.locator(".cw-tpic.large").innerText()), 60000).catch(() => false));
check("nothing is asked from outside", !outside.length, outside);
await b.close();
say("RESULT", fails.length ? `FAIL ${fails.length}: ${fails.join("; ")}` : "PASS");
process.exit(fails.length ? 1 : 0);
