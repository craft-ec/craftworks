// TEMPLATES (the Templates app: `templates`, `template-view`, `template-form`; Builder's side: `site-template`, `builder-templates`,
// `builder-from`, `site-preview`): a site, a layout and a section saved as templates; the section and the layout looked at, then
// put into a site; a private one said to be so, and its file without the item that was inserted; a visitor on the other node
// (17692) sees the shared ones drawn, never the private one, from Builder's old address too; someone else there votes and
// comments, and both are seen where one is chosen; a website made from one, and from its file on this device; one renamed, changed in Builder and saved in its
// own place, deleted; one of an app not known here listed, never a broken page; one tampered with refused, nothing asked
// from outside.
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
// (SHOTS=<folder>: pictures of it, as it goes.)
const shot = (pg, name) => process.env.SHOTS && pause(1500).then(() => pg.screenshot({ path: `${process.env.SHOTS}/${name}.png` }));
const pause = ms => new Promise(r => setTimeout(r, ms));

const ctx = await b.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 });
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
const inDrive = () => page().evaluate(async () => (await (await app.require("drive-store")).list(null)).map(r => r.ref.name));
const drive0 = await inDrive(); // (an account of a run before may hold some)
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
// ── SAVED ── (with a large picture from this device in it)
await a.locator(".canvas").locator("img").first().click();
await a.locator("[data-side=content]").click();
const photo = await p.evaluate(async () => {
  // (Larger than what `sites` takes out of a site at all, WORTH: at 6,000 it was by chance 288 bytes too small once.)
  const c = Object.assign(document.createElement("canvas"), { width: 1500, height: 1000 });
  const x = c.getContext("2d");
  for (let i = 0; i < 9000; i++) (x.fillStyle = `hsl(${Math.random() * 360} 70% 50%)`), x.fillRect(Math.random() * 1500, Math.random() * 1000, 60, 40);
  return c.toDataURL("image/jpeg", 0.9).split(",")[1];
});
await a.locator("#pf").setInputFiles({ name: "photo.jpg", mimeType: "image/jpeg", buffer: Buffer.from(photo, "base64") });
await until("the picture in the draft", async () => /^Saved/.test(await a.locator(".kept").textContent()) && (await a.locator(".canvas").locator("img").first().getAttribute("src"))?.startsWith("blob:"), 240000);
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
check("seen whole before it is put in", await dlg().locator(".cw-tone .cw-votes").waitFor({ timeout: 30000 }).then(() => true, () => false), await dlg().innerText());
await shot(p, "chooser-one");
await dlg().getByText("Add this section", { exact: true }).click();
check("a section from a template", await until("the section", async () => (await sections()) > had, 60000).catch(() => false));
await tab("site");
await a.locator("[data-do=layoutfrom]").click();
await dlg().locator(".cw-templates button", { hasText: NAMES.layout }).first().click({ timeout: 60000 });
await dlg().getByText("Add this layout", { exact: true }).click({ timeout: 30000 });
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
await until("the draft saved", async () => /^Saved/.test(await a.locator(".kept").textContent()), 240000);

// ── A VISITOR, on the other node ──
const v = await (await b.newContext({ viewport: { width: 1360, height: 860 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 })).newPage();
const outside = [];
for (const x of [p, v]) x.on("request", r => /^https?:\/\/(?!127\.0\.0\.1)/.test(r.url()) && outside.push(r.url()));
await v.goto(`http://127.0.0.1:17692/v1/contract/web/${SITE}/?fresh=${fresh}#/discover/builder/templates`);
const seen = async f => { for (const x of v.frames()) { const r = await Promise.race([x.evaluate(f).catch(() => null), pause(2000)]); if (r) return r; } return null; };
const list = await until("the shared ones, drawn", async () => { const l = await seen(() => { const t = [...document.querySelectorAll(".cw-templates > *")]; return t.length ? t.map(x => [x.innerText, x.querySelector(".in")?.shadowRoot?.textContent.length ?? 0]) : null; }); return Object.values(NAMES).every(n => l?.some(([t, drawn]) => t.includes(n) && drawn > 500)) ? l : null; }, 240000, { every: 3000 }).catch(() => null);
check("a visitor sees the shared ones, drawn", !!list);
check("… and not the private one", !!list && !list.some(([t]) => t.includes(`Mine ${fresh}`)), list);
await shot(v, "catalog");
check("Builder's old address led to Templates", /#\/discover\/templates/.test(await v.evaluate(() => location.hash).catch(() => "")) || v.frames().some(f => /#\/discover\/templates/.test(f.url())), v.frames().map(f => f.url().slice(-60)));

// ── SOMEONE ELSE, there: a vote and a comment ──
const site = (await page().evaluate(async t => (await (await app.require("items")).feed({ yours: true }, { kinds: ["template"], sort: "new", window: "all" })).find(x => x.title === t)?.ref, NAMES.site));
const vpage = () => v.frames().find(x => x !== v.mainFrame() && x.url() !== "about:srcdoc");
const vgo = async hash => (await v.goto("about:blank"), await v.goto(`http://127.0.0.1:17692/v1/contract/web/${SITE}/?fresh=${fresh}#${hash}`), await pageReady(v));
await vgo("/chat");
const known = await vpage().evaluate(async () => !!(await (await app.require("auth")).check())).catch(() => false); // (a run before may have left him here)
if (!known) await register({ p: v, f: v.frameLocator("#app"), ev: (fn, arg) => vpage().evaluate(fn, arg) }, `${fresh}-Ben`, { say, called: "Ben" });
await vgo(`/discover/templates/p/${site}`);
const inV = css => until(css, async () => { for (const f of v.frames()) if (await Promise.race([f.locator(css).count().catch(() => 0), pause(2000)])) return f; return null; }, 90000, { every: 300 });
let w = await inV(".cw-page .cw-votes .up");
await until("his to vote on", async () => !(await w.locator(".cw-page .cw-votes .up").first().isDisabled()), 60000);
await w.locator(".cw-page .cw-votes .up").first().click();
await w.locator(".thread :is(textarea:not([hidden]), [contenteditable=true])").first().click();
await v.keyboard.type("Just what I needed");
await w.locator(".thread button", { hasText: /^(Comment|Send|Post)$/ }).first().click();
check("he comments", await until("his comment", async () => (await w.locator(".thread").innerText()).includes("Just what I needed"), 60000).catch(() => false));
await pause(3000);
await shot(v, "one");
await v.context().close();

// ── WHERE ONE IS CHOSEN: what others think of it, then a website made from it ──
const loud = await until("the vote and the comment", async () => { await go(`/builder/from/${site}`); a = await within(".cw-tone .cw-tpic.large"); const t = await a.locator(".cw-tone").innerText(); return (await a.locator(".cw-tone .cw-votes .n").innerText()) === "1" && /1 comment/i.test(t) ? t : null; }, 180000, { every: 5000 }).catch(() => null);
check("Builder shows its vote and its comment", !!loud, await a.locator(".cw-tone").innerText());
check("… and what is in it", await until("the facts", async () => /\d+ pages/.test(await a.locator(".cw-tfacts").innerText()), 20000).catch(() => false));
await a.locator(".cw-tone > details > summary").click();
check("… and the comment itself", await until("the comment", async () => (await a.locator(".cw-tone").innerText()).includes("Just what I needed"), 60000).catch(() => false));
await shot(p, "from");
await a.locator(".use input").fill(`Made ${fresh}`);
await a.locator(".use .go").click();
a = await within(".bd .right h2");
check("a website made from it", (await a.locator(".canvas").evaluate(e => e.shadowRoot.textContent)).includes("Tove"));
// ── ITS LARGE PICTURE is its maker's public file, by link: whole in a website made from it, and the same file once that is
// published; one that is gone leaves the small one; one only they see keeps its pictures inside. ──
const wide = () => until("the picture", async () => (await a.locator(".canvas").locator("img").first().evaluate(i => i.naturalWidth)) || null, 30000).catch(() => 0);
check("the large picture is whole in it", (await wide()) === 1500, await wide());
await until("the draft saved", async () => /^Saved/.test(await a.locator(".kept").textContent()), 60000);
await go("/");
const links = await page().evaluate(async ({ name, title, only }) => {
  const [items, T, sites, storage, drive] = await Promise.all(["items", "site-template", "sites", "storage", "drive-store"].map(n => app.require(n)));
  const all = await items.feed({ yours: true }, { kinds: ["template"], sort: "new", window: "all" });
  const got = await T.open(all.find(x => x.title === title));
  const link = Object.values(got.links)[0];
  const id = Object.keys(got.links)[0];
  const gone = await T.whole({ ...got, links: { [id]: { ...link, key: "ab".repeat(32), root: "cd".repeat(32) } } });
  const made = (await sites.list()).find(s => s.name === name);
  await sites.publish(made.id);
  const put = (await (await storage.table("sites")).rows()).filter(r => r.value && r.key.startsWith(`${made.id}/l/`)).map(r => JSON.parse(r.value));
  return { n: Object.keys(got.links).length, small: got.blobs[id].size, size: link.size, missing: gone.missing, stays: gone.blobs[id].size, same: put.map(r => [r.key === link.key, r.root === link.root]), inside: Object.keys((await T.open(all.find(x => x.title === only))).links).length, drive: (await drive.list(null)).map(r => r.ref.name) };
}, { name: `Made ${fresh}`, title: NAMES.site, only: `Mine ${fresh}` });
check("it is by link, with a small one inside", links.n === 1 && links.small < links.size * 0.7, links);
check("one that is gone leaves the small one", links.missing === 1 && links.stays === links.small, links);
check("published again it is the same file", links.same.length === 1 && links.same[0].every(Boolean), links);
check("one only they see has it inside", links.inside === 0, links);
const drive1 = links.drive.slice();
for (const n of drive0) drive1.splice(drive1.indexOf(n), 1);
check("Drive has the maker's photo once, and nothing of the template", drive1.length === 1 && drive1[0] === "photo.webp", drive1);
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
check("its pictures are kept", await until("all kept", async () => (await a.locator(".kept").innerText()) === "Saved", 240000).catch(() => false), await a.locator(".kept").innerText());
const madeAt = await page().evaluate(() => location.hash.slice(1));
// (Listed in Drive behind that, a moment after "Saved": the browser asks before a page is left meanwhile, this one would just go.)
await pause(3000);
await go("/");
await go(madeAt);
a = await within(".bd .right h2");
await pause(2000);
check("opened again, nothing of it is missing", !(await a.locator(".dlg[open]").count()), await a.locator(".dlg").innerText().catch(() => ""));
const parts = JSON.parse(its);
const its_ = Object.keys(parts.pictures ?? {}).filter(k => !Object.hasOwn(parts.links ?? {}, k)).filter(k => !/^p[a-z0-9]{8,}$/.test(k)).map(k => `${k}.webp`); // (those are the photo added above: in Drive under its own name already)
check("a website file's own pictures are in Drive, once each", await until("listed", async () => { const now = await inDrive(); return its_.length > 0 && its_.every(n => now.filter(x => x === n).length === 1) && now.length === drive1.length + drive0.length + its_.filter(n => !drive0.includes(n)).length; }, 20000).catch(() => false), [its_, await inDrive()]);

// ── YOURS, LOOKED AFTER ──
await go(`/templates/edit/${site}`);
a = await within(".tp form input");
await a.locator(".tp form input").first().fill(`${NAMES.site} two`);
await a.locator(".tp form textarea").first().fill("For anyone who mends things.");
await shot(p, "edit");
await a.locator(".tp form .go").click();
a = await within(".tp .cw-tpic.large");
check("renamed", await until("the name", async () => (await a.locator(".tp").innerText()).includes(`${NAMES.site} two`), 60000).catch(() => false));
const before = await page().evaluate(async r => { const it = await (await app.require("items")).get(r); return { root: it.files[0].root ?? it.files[0].inline, body: it.body, app: it.meta.app, what: it.meta.what }; }, site);
check("its words kept, and what it is", before.body === "For anyone who mends things." && before.app === "builder" && before.what === "site", before);
await go(`/builder/edit/${site}`);
a = await within(".bl .cw-btn.go");
await a.locator(".bl .cw-btn.go").click();
a = await within(".bd .right h2");
await tab("page");
await a.locator("#pn").fill("Front");
await a.locator("#pn").press("Tab");
await tab("site");
await a.locator("[data-do=savesite]").click();
await ready();
check("saved in its own place, unless told otherwise", (await dlg().locator(".go").innerText()) === "Replace it", await dlg().innerText());
await dlg().locator(".go").click();
await dlg().getByText("See it", { exact: true }).waitFor({ timeout: 120000 });
const after = await page().evaluate(async r => { const it = await (await app.require("items")).get(r); return { root: it.files[0].root ?? it.files[0].inline, body: it.body, text: await (await (await app.require("files")).get(it.files[0])).text() }; }, site);
check("the same template, changed", after.root !== before.root && after.body === before.body && after.text.includes('"Front"') && !after.text.includes(site), { ...after, text: after.text.length });
await until("the draft saved", async () => /^Saved/.test(await a.locator(".kept").textContent()), 60000);
await go(`/builder/edit/${site}`);
a = await within(".bl .cw-btn.go");
const drafts = () => page().evaluate(async () => (await (await app.require("sites")).list()).length);
const were = await drafts();
await a.locator(".bl .cw-btn.go").click();
a = await within(".bd .right h2");
check("its draft opened again, not another made", (await drafts()) === were, were);
await page().evaluate(async t => (await app.require("items")).submit({ kind: "template", title: t, body: "Of an app of later", files: [], audience: "private", meta: { app: "later", what: "thing" } }), `Later ${fresh}`);
await go("/templates");
a = await within(".cw-templates a");
check("one of an app not known here is listed", await until("it", async () => (await a.locator(".tp").innerText()).includes(`Later ${fresh}`), 60000).catch(() => false));
const tile = a.locator(".cw-templates > div", { hasText: `Mine ${fresh}` });
await shot(p, "yours");
await tile.getByText("Delete", { exact: true }).click();
await a.locator(".cw-ask button[type=submit]").click();
check("deleted", await until("gone", async () => !(await a.locator(".tp").innerText()).includes(`Mine ${fresh}`), 60000).catch(() => false));
await a.locator(".cw-templates a", { hasText: `Later ${fresh}` }).click();
check("… and its page says why it is not drawn", await until("the words", async () => { for (const f of p.frames()) if (/newer Craftworks/.test(await Promise.race([f.locator(".tp").innerText({ timeout: 1000 }).catch(() => ""), pause(1500).then(() => "")]))) return true; return false; }, 60000).catch(() => false));
// ── ONE TAMPERED WITH ──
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
