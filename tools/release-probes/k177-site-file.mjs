// A WEBSITE CHANGED WITH A FILE (`builder-file`): a draft with changes of its own, published; then a file of it made elsewhere —
// a page changed, one more, one less, one picture another — takes its place. What is lost is said before; Cancel changes
// nothing; the draft is then what a new website from that file is; one step of Undo brings back what was, and Redo the file's;
// published again, the address, each page's own address and the version stay, and a visitor on 17692 reads the new.
//   node k177-site-file.mjs <fresh> [old.json new.json]      // (two files of one's own: only shown and compared)
import { readFileSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh, OLD, NEW] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME, args: process.env.SHOTS ? ["--force-device-scale-factor=2"] : [] });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : JSON.stringify(got)?.slice(0, 600)), ok || fails.push(what));
const pause = ms => new Promise(r => setTimeout(r, ms));
const NAME = `Shop ${fresh}`;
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
process.on("uncaughtException", async e => { say("stopped:", e.message.slice(0, 300)); await A.p.screenshot({ path: `${process.env.SHOTS ?? TRACE}/stopped.png` }).catch(() => null); process.exit(1); });
const V = await open(17692, "17692");
await A.go("/chat");
const me = await A.page().evaluate(async () => ((await (await app.require("auth")).check()) ? (await app.require("space")).me() : null)).catch(() => null);
if (!me) await register({ p: A.p, f: A.p.frameLocator("#app"), ev: (fn, arg) => A.page().evaluate(fn, arg) }, `${fresh}-Ann`, { say, called: "Ann" });

await A.go("/builder/new");
let a = await A.within("#site-name");
await A.p.getByText("Not now", { exact: true }).click({ timeout: 1500 }).catch(() => null);
if (!OLD) await a.locator("#site-name").fill(NAME);
const file0 = OLD && { name: "old.json", mimeType: "application/json", buffer: readFileSync(OLD) };
if (file0) await a.locator(".starts input[type=file]").setInputFiles(file0);
else await a.locator(".starts button").nth(1).click();
a = await A.within(".bd .right h2", 180000);
const saved = () => until("saved", async () => /^(Saved.*|Published)$/.test(await a.locator(".kept").textContent()), 240000);
await saved();
const d = a.locator(".dlg");
A.p.setDefaultTimeout(30000);
const id = () => A.p.evaluate(() => /p\/(\w{16})/.exec(location.hash)[1]);
// (The draft as it is in the account, in the words of `site-text`, without the numbers of things.)
const draft = async site => A.page().evaluate(async i => {
  const s = await (await app.require("sites")).load(i);
  const { order, ...site } = JSON.parse(s.units.site);
  return { site: { styles: [], files: [], css: "", ...site, pages: order.map(p => JSON.parse(s.units["page:" + p])) }, versions: s.versions };
}, site);
const strip = s => JSON.stringify(s, (k, v) => (["id", "base", "names", "media", "src", "name", "template", "ref", "listing", "layout", "under", "href"].includes(k) || v === "" || (v && typeof v === "object" && !Object.keys(v).length) ? undefined : v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v)).replace(/page:[\w-]+/g, "page:");
const publish = async () => {
  await a.locator("header [data-do=publish]").click();
  await d.locator(".weight b").waitFor({ timeout: 90000 });
  await d.locator("[data-do=publishnow]").click();
  await d.locator("code, .bad").first().waitFor({ timeout: 180000 });
  const at = await d.locator("code").first().textContent({ timeout: 1000 }).catch(() => null);
  await d.locator("[data-do=close]").first().click();
  return at;
};
const choose = async (name, text) => {
  await a.locator(".tabs [data-tab=site]").click();
  const [c] = await Promise.all([A.p.waitForEvent("filechooser"), a.locator("[data-do=sitefile]").click()]);
  await c.setFiles({ name, mimeType: "application/json", buffer: Buffer.from(text) });
  await d.locator("h2, p").first().waitFor({ timeout: 90000 });
  return d.innerText();
};

// ── A DRAFT, PUBLISHED; a file of it, changed elsewhere ──
const mine = await id();
let text = NEW && readFileSync(NEW, "utf8");
if (!text) {
  const [f, noise] = await A.page().evaluate(async i => {
    const [T, sites] = await Promise.all(["site-template", "sites"].map(n => app.require(n)));
    const s = await sites.load(i);
    const { order, ...site } = JSON.parse(s.units.site);
    const whole = { styles: [], files: [], names: {}, css: "", ...site, pages: order.map(p => JSON.parse(s.units["page:" + p])), media: Object.fromEntries(s.pictures.map(p => [p, "here"])) };
    const c = Object.assign(document.createElement("canvas"), { width: 300, height: 200 });
    c.getContext("2d").fillStyle = "#c04010", c.getContext("2d").fillRect(0, 0, 300, 200);
    return [await (await T.pack(whole, "site", null, p => sites.picture(i, p))).text(), c.toDataURL("image/webp")];
  }, mine);
  const t = JSON.parse(f);
  const [first, last] = [t.site.pages[0], t.site.pages.at(-1)];
  first.kids.push({ type: "section", s: { layout: "stack" }, kids: [{ type: "text", tag: "h2", text: "Written in the file, see [the new page](page:fresh)" }] });
  t.site.pages = t.site.pages.filter(p => p !== last).map(p => (p.under === last.id ? { ...p, under: undefined } : p));
  // (Its pages have other numbers than here, two of them each other's: a file made again elsewhere.)
  const say2 = JSON.stringify(t.site).replaceAll(`page:${last.id}`, "page:home");
  t.site = JSON.parse(say2);
  t.site.pages.push({ id: last.id, name: "Fresh page", layout: first.layout, kids: [{ type: "section", s: { layout: "stack" }, kids: [{ type: "text", tag: "h1", text: "A page that is new" }] }] });
  t.site = JSON.parse(JSON.stringify(t.site).replaceAll("page:fresh", `page:${last.id}`));
  t.pictures[Object.keys(t.pictures)[0]] = noise;
  text = JSON.stringify(t);
}
await a.locator('.left [data-page]').first().click();
await a.locator(".canvas").locator("h1").first().dblclick();
await A.p.keyboard.press("ControlOrMeta+A"), await A.p.keyboard.type("Only in the draft"), await A.p.keyboard.press("Escape"), await pause(400);
await a.locator(".tabs [data-tab=site]").click(), await a.locator("[data-do=newpage]").click(), await pause(300);
await saved();
const at = await publish();
const was = await draft(mine);
const names = was.site.names;
check("published, with a page of its own", !!at && was.site.pages.at(-1).name === "New page", names);

// ── WHAT IS LOST, SAID; CANCEL ──
const wrong = await choose("wrong.json", '{"craftworks-template":1,"what":"site","site":{}}');
check("a file that is no website is refused in words", /not a template that can be used/.test(wrong), wrong);
await d.locator("[data-do=close]").first().click();
const said = await choose("new.json", text);
say(said.replace(/\s+/g, " "));
await shot(A.p, "1-what-is-lost");
check("it names the page that goes, and what is written over", /What you lose from the draft/.test(said) && /will be gone:[^.]*New page/.test(said) && /different in the file:[^.]*Home/.test(said), said);
check("…that the addresses and versions stay", /addresses and its versions stay/.test(said));
await d.locator("[data-do=close]").click(), await pause(1500);
check("Cancel changes nothing", JSON.stringify((await draft(mine)).site) === JSON.stringify(was.site));

// ── CHANGED, UNDO, REDO ──
await choose("new.json", text);
const t0 = Date.now();
await d.locator("[data-do=sitefilenow]").click();
await d.waitFor({ state: "hidden" }), await pause(1500), await saved();
say("changed and saved in", (Date.now() - t0) / 1000, "s");
await a.locator(".tabs [data-tab=site]").click(), await shot(A.p, "2-changed");
const now = await draft(mine);
check("it keeps its name", now.site.name === was.site.name, now.site.name);
check("a page of the same name keeps its number", now.site.pages.every(p => (o => !o || o.id === p.id)(was.site.pages.find(q => q.name === p.name))) && now.site.pages.every(p => was.site.pages.some(q => q.name === p.name) || !was.site.pages.some(q => q.id === p.id)), now.site.pages.map(p => [p.id, p.name]));
const both = await A.page().evaluate(async i => (await (await app.require("sites")).load(i)).missing, mine);
check("no picture is missing", !both.length, both);
await a.locator("[data-do=undo]").click(), await pause(1500), await saved();
check("one Undo brings back what was", JSON.stringify((await draft(mine)).site) === JSON.stringify(was.site), strip((await draft(mine)).site).slice(0, 300));
await a.locator("[data-do=redo]").click(), await pause(1500), await saved();
check("Redo has the file's again", JSON.stringify((await draft(mine)).site) === JSON.stringify(now.site));
const again = await choose("new.json", text);
check("the same file once more: nothing to change", /already as it is in this file/.test(again), again);
await d.locator("[data-do=close]").first().click();

// ── PUBLISHED AGAIN ──
const at2 = await publish();
const end = await draft(mine);
check("the same address and version", at2 === at && end.versions.length === 1, [at, at2, end.versions]);
check("each page's own address is as it was", Object.entries(end.site.names).every(([k, v]) => !names[k] || names[k] === v), [names, end.site.names]);
const seen = await until("the new one on 17692", async () => {
  const v = await (await b.newContext()).newPage();
  await v.goto(at.replace("17691", "17692")).catch(() => null), await pause(1500);
  const t = await v.frames().at(-1).evaluate(() => document.body.innerText).catch(() => "");
  await v.context().close();
  return !t.includes("Only in the draft") && t.length > 200 && t;
}, 120000, { every: 4000 }).catch(() => "");
check("a visitor on the other node reads the file's", NEW ? !!seen : /Written in the file/.test(seen), seen.slice(0, 200));

// ── THE SAME as a new website from that file ──
await A.go("/builder/new");
a = await A.within("#site-name");
await a.locator(".starts input[type=file]").setInputFiles({ name: "new.json", mimeType: "application/json", buffer: Buffer.from(text) });
a = await A.within(".bd .right h2", 180000);
await until("saved", async () => /^Saved/.test(await a.locator(".kept").textContent()), 240000);
const other = await draft(await id());
const [x, y] = [strip(end.site), strip(other.site)];
const p = [...x].findIndex((c, i) => c !== y[i]);
check("the draft is what a new website from the file is", x === y, p < 0 ? "one is longer" : [x.slice(Math.max(0, p - 80), p + 120), y.slice(Math.max(0, p - 80), p + 120)]);
await b.close();
say("RESULT", fails.length ? `FAIL ${fails.length}: ${fails.join("; ")}` : "PASS");
process.exit(fails.length ? 1 : 0);
