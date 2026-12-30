// PUBLISHING BEHIND WHAT THE PERSON DOES (`site-jobs`), on a line where each large save takes seconds: a draft's own pictures
// still being saved, Publish is off and what to do is said, and they go on with another app open; then published with its
// window closed and another app open, in the header's list, a newer Craftworks held meanwhile, its large pictures after it;
// an edit made meanwhile is a change, not lost; the page closed in the middle: the next one publishes it (about 3 minutes).
//   node k180-publish-behind.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME, args: process.env.SHOTS ? ["--force-device-scale-factor=2"] : [] });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : JSON.stringify(got)?.slice(0, 600)), ok || fails.push(what));
const pause = ms => new Promise(r => setTimeout(r, ms));
const NAME = `Shop ${fresh}`;
const context = await b.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 });
// (Each frame of more than 64 KB sent `__late` ms later: in the outer page, where Freenet's connections are.)
await context.addInitScript(() => {
  const W = WebSocket;
  globalThis.WebSocket = class extends W {
    send(x) { return globalThis.__late && (x.byteLength ?? x.size ?? 0) > 65536 ? void setTimeout(() => this.readyState === 1 && super.send(x), globalThis.__late) : super.send(x); }
  };
});
const open = async name => {
  const p = await context.newPage();
  await traced(p, name, TRACE);
  p.setDefaultTimeout(30000);
  p.on("pageerror", e => check("no error on the page", false, e.message));
  p.on("dialog", d => d.accept().catch(() => null));
  const go = async hash => (await p.goto("about:blank"), await p.goto(`http://127.0.0.1:17691/v1/contract/web/${SITE}/?fresh=${fresh}#${hash}`), await pageReady(p));
  const within = (css, ms = 90000) => until(css, async () => { for (const f of p.frames()) if (await Promise.race([f.locator(css).count().catch(() => 0), pause(2000)])) return f; return null; }, ms, { every: 300 });
  const ev = (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg);
  return { p, go, within, ev, late: ms => p.evaluate(ms => (globalThis.__late = ms), ms), to: h => ev(h => void (location.hash = h), h), shot: n => process.env.SHOTS && p.screenshot({ path: `${process.env.SHOTS}/${n}.png` }) };
};
let A = await open("first");
process.on("uncaughtException", async e => { say("stopped:", e.message.slice(0, 300)); await A.p.screenshot({ path: `${process.env.SHOTS ?? TRACE}/stopped.png` }).catch(() => null); process.exit(1); });
await A.go("/chat");
const me = await A.ev(async () => ((await (await app.require("auth")).check()) ? (await app.require("space")).me() : null)).catch(() => null);
if (!me) await register({ p: A.p, f: A.p.frameLocator("#app"), ev: A.ev }, `${fresh}-Ann`, { say, called: "Ann" });

await A.go("/builder/new");
let a = await A.within("#site-name");
await A.p.getByText("Not now", { exact: true }).click({ timeout: 1500 }).catch(() => null);
await a.locator("#site-name").fill(NAME);
await a.locator(".starts button").nth(1).click();
a = await A.within(".bd .right h2", 180000);
const saved = () => until("saved", async () => /^(Saved.*|Published)$/.test(await a.locator(".kept").textContent()), 240000);
await saved();
const id = await A.p.evaluate(() => /p\/(\w{16})/.exec(location.hash)[1]);
const now = () => A.ev(async i => {
  const l = await (await app.require("sites")).load(i);
  const rows = (await (await app.require("storage")).table("sites")).rows().filter(r => r.value && r.key.startsWith(i));
  return { left: l.left, missing: l.missing.length, live: l.live, changed: l.changed, name: l.name, large: rows.filter(r => r.key.startsWith(i + "/l/")).map(r => !JSON.parse(r.value).wait), mark: rows.some(r => r.key === i + "/go") };
}, id);
const list = () => A.ev(async () => (await (await app.require("tasks")).list()).map(x => [x.s, x.what, x.where, x.why].join(" | ")));
const held = () => A.ev(async () => !(await (await app.require("drafts")).flush()));

// ── ITS OWN PICTURES FIRST ── (a file of it, its pictures now large ones no node has seen)
const file = await A.ev(async i => {
  const [T, sites] = await Promise.all(["site-template", "sites"].map(n => app.require(n)));
  const s = await sites.load(i);
  const { order, ...site } = JSON.parse(s.units.site);
  const t = JSON.parse(await (await T.pack({ styles: [], files: [], names: {}, css: "", ...site, pages: order.map(p => JSON.parse(s.units["page:" + p])), media: Object.fromEntries(s.pictures.map(p => [p, "here"])) }, "site", null, p => sites.picture(i, p))).text());
  for (const k of Object.keys(t.pictures)) {
    const c = Object.assign(document.createElement("canvas"), { width: 1700, height: 1100 });
    const x = c.getContext("2d");
    for (let n = 0; n < 9000; n++) (x.fillStyle = `hsl(${Math.random() * 360} 70% 50%)`), x.fillRect(Math.random() * 1700, Math.random() * 1100, 40, 30);
    t.pictures[k] = c.toDataURL("image/webp", 0.8);
  }
  return JSON.stringify(t);
}, id);
await A.late(5000);
await a.locator(".tabs [data-tab=site]").click();
const [c] = await Promise.all([A.p.waitForEvent("filechooser"), a.locator("[data-do=sitefile]").click()]);
await c.setFiles({ name: "new.json", mimeType: "application/json", buffer: Buffer.from(file) });
await a.locator("[data-do=sitefilenow]").click({ timeout: 90000 });
await a.locator(".wait:not([hidden])").waitFor({ timeout: 60000 });
const words = await a.locator(".wait").innerText();
check("its pictures not saved yet: said how many, what to do", /\d+ left/.test(words) && /other apps in this tab/.test(words) && /Don’t close or reload/.test(words) && /Publish comes on by itself/.test(words), words);
check("Publish is off meanwhile", await a.locator("header [data-do=publish]").isDisabled());
await A.shot("k180-saving");
await A.to("#/chat");
const before = (await now()).left;
await until("in the list", async () => (await list()).some(x => /^doing \| Saving \d+ pictures? of/.test(x)), 20000).catch(() => null);
check("in the header's list, in another app", (await list()).some(x => /^doing \| Saving \d+ pictures? of .*Keep Craftworks open/.test(x)), await list());
check("a newer Craftworks waits", await held());
await until("all saved", async () => !(await now()).left, 240000);
check("they were saved while another app was open", before > 0 && !(await now()).missing, { before, now: await now() });
await A.to(`#/builder/p/${id}`);
a = await A.within(".bd .right h2");
await until("Publish on", () => a.locator("header [data-do=publish]").isEnabled(), 30000);
check("Publish is on, the notice gone", await a.locator(".wait").isHidden());

// ── PUBLISHED BEHIND ──
const press = async () => {
  await a.locator("header [data-do=publish]").click();
  await a.locator(".dlg .weight b").waitFor({ timeout: 90000 });
  await a.locator("[data-do=publishnow]").click();
  await a.locator(".dlg [data-do=close]", { hasText: "Close this window" }).waitFor({ timeout: 60000 });
};
await saved();
await A.late(12000);
await press();
check("its window says it can be closed", /You can close this window/.test(await a.locator(".dlg").innerText()));
await A.shot("k180-window");
await a.locator(".dlg [data-do=close]").click();
check("the line at the top says it goes on", /Publishing/.test(await a.locator(".kept").textContent()));
await A.ev(async i => { const s = await app.require("sites"); const l = await s.load(i); await s.keepDraft(i, { units: { site: JSON.stringify({ ...JSON.parse(l.units.site), name: "Edited meanwhile" }) } }); }, id);
await A.to("#/chat");
check("in the header's list", (await list()).some(x => /^doing \| Publishing/.test(x)), await list());
check("a newer Craftworks waits for it", await held());
await A.to(`#/builder/p/${id}`);
a = await A.within(".bd .right h2");
await until("joined", async () => /Publishing/.test(await a.locator(".kept").textContent()), 10000).catch(() => null);
const joined = (await now()).live || /Publishing/.test(await a.locator(".kept").textContent());
check("the draft opened again knows of it", joined);
await until("published", async () => (await now()).live, 180000);
const one = await now();
check("an edit made meanwhile is kept, as a change", one.name === "Edited meanwhile" && one.changed, one);
check("its large pictures come after it", one.large.length > 0 && one.large.some(x => !x), one);
await A.late(1500);
await until("its large pictures there", async () => (await now()).large.every(Boolean), 300000);
check("all of them arrived", true);
await until("let go", async () => !(await held()), 60000);

// ── THE PAGE CLOSED IN THE MIDDLE ──
await A.go(`/builder/p/${id}`);
a = await A.within(".bd .right h2");
await saved();
await A.late(60000);
await press();
await until("written down", async () => (await now()).mark, 30000);
const old = A;
A = await open("second");
await old.p.close({ runBeforeUnload: false });
await A.go("/builder");
const t = Date.now();
await until("published by the next page", async () => (await now()).live > one.live, 330000).catch(() => null);
const two = await now();
check(`the next page published it (${Math.round((Date.now() - t) / 1000)} s)`, two.live > one.live && !two.changed && !two.mark, { one, two });
say(fails.length ? `RESULT FAIL ${fails.length}: ${fails.join("; ")}` : "RESULT PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
