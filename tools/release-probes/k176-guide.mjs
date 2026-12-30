// THE GUIDE (`guide`, the app browser's third tab): the list in the code at first; then the one on a website made and
// published here, read by a visitor on the other node, on a computer and a phone: its groups and websites in its order, as
// plain words, nothing of it a link but a Freenet address; one pressed opens in a tab of its own, on the visitor's node; the
// website published again, the list follows; a website not found, or without the page, leaves what was known.
//   node k176-guide.mjs <fresh>          (SHOTS=<folder>: pictures; about a minute and a half)
import fs from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh = Date.now().toString(36)] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : JSON.stringify(got)?.slice(0, 900)), ok || fails.push(what));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
async function open(port, label, opts = {}) {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1, ...opts })).newPage();
  await traced(p, label, TRACE);
  p.on("pageerror", e => check(`no error on the page (${label})`, false, e.message));
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}#/`);
  await pageReady(p);
  const u = { p, f: p.frameLocator("#app") };
  u.ev = (g, a) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(g, a);
  u.shut = async () => (await u.f.locator(".cw-viewer").count()) && u.f.locator(".cw-viewer .shut").click();
  u.guide = async () => {
    await u.shut();
    await u.f.locator(".cw-dock button.browser").click();
    await u.f.locator("#cw-tab-guide").click();
    await u.f.locator(".cw-viewer .cats a.get").first().waitFor();
  };
  // What the tab lists: [["Utilities", ["Builder", "a line", "/v1/…"]], …]
  u.list = () => u.ev(() => [...document.querySelectorAll(".cw-viewer .cats h4")].map(x => [x.textContent, ...[...x.nextElementSibling.querySelectorAll("a.get")].map(a => [a.querySelector("b").textContent, a.querySelector("p").textContent, new URL(a.href).pathname])]));
  u.from = site => u.ev(async site => void ((await app.require("guide")).at.site = site), site);
  u.shot = async name => process.env.SHOTS && (await p.waitForTimeout(700), p.screenshot({ path: `${process.env.SHOTS}/${name}.png` }));
  return u;
}
try {
  const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
  const [A, V, P, D] = await Promise.all([open(17691, "17691"), open(17692, "17692"), open(17692, "phone", phone), open(17692, "dark", { colorScheme: "dark" })]);
  const FIRST = [["Utilities", ["Builder", "Make your own website without code, step by step.", "/v1/contract/web/FDoZfSQC3XiwxiEEtJ7EDyCMMAUFWjMoqiArYvVT658/"]]];
  const start = key => ["Start here", ["Craftworks", "What Craftworks is, and what you can do with it.", `/v1/contract/web/${key}/`]];
  // (The website itself is on the network, not on a node of these two: its address first, then the list in the code.)
  const { SITE: GUIDE } = await import(new URL("../../packages/guide.js", import.meta.url));
  await V.guide();
  check("a visitor: the guide website, then the list in the code", same(await V.list(), [start(GUIDE), ...FIRST]), await V.list());
  check("…and its tabs", (await V.f.locator(".cw-viewer .tabs").innerText()).split(/\s+/).join(" ") === "Apps Guide");
  await V.shot("guide-first");
  await P.guide();
  await P.shot("guide-first-phone");

  // A WEBSITE WITH THE LIST, made as Builder keeps one and published by its own service.
  if (!(await A.ev(async () => !!(await (await app.require("auth")).check.strict())))) await register(A, `${fresh}-Ann`, { say, called: "Ann" });
  const sample = JSON.parse(fs.readFileSync(new URL("../../packages/site-samples.json", import.meta.url), "utf8"))[0].site;
  let n = 0;
  const t = (tag, text) => ({ id: `g${++n}`, type: "text", tag, text, s: {} });
  const go = (href, text = "Open the guide") => ({ id: `g${++n}`, type: "button", text, href, s: {} });
  const card = (...kids) => ({ id: `g${++n}`, type: "box", s: {}, kids });
  const guides = kids => ({ id: "guides", name: "Guides", kids: [{ id: `g${++n}`, type: "section", s: {}, kids }] });
  const home = { id: "home", name: "Start", kids: [t("h1", "Craftworks")] };
  const units = (...more) => {
    const pages = [home, ...more];
    return { site: JSON.stringify({ ...sample, name: "Craftworks", files: [], parts: {}, master: { kids: [] }, layouts: [], pages: undefined, order: pages.map(p => p.id) }), ...Object.fromEntries(pages.map(p => [`page:${p.id}`, JSON.stringify(p)])) };
  };
  const publish = (id, units) => A.ev(async ([id, units]) => {
    const sites = await app.require("sites");
    const had = !!id;
    if (id) await sites.keepDraft(id, { units });
    else id = await sites.make({ units });
    const to = had ? (await sites.list()).find(s => s.id === id).versions[0].id : undefined;
    const r = await sites.publish(id, () => {}, had ? { to } : { kind: "normal", name: "One", pin: true, list: false });
    return { id, key: r.address };
  }, [id, units]);
  const bare = await publish(null, units());
  say("published", bare.key);
  await V.from(bare.key);
  await V.guide();
  const START = start(bare.key);
  await V.p.waitForTimeout(3000);
  check("a website without the page: the list in the code stays, after it", same(await V.list(), [START, ...FIRST]), await V.list());

  const at = `http://127.0.0.1:7509/v1/contract/web/${bare.key}/`;
  const long = "word ".repeat(80);
  const page = guides([
    t("h1", "All guides"), t("p", "Before the first group: passed over."), go(at),
    t("h2", "Communication"), card(t("h3", "Communication"), t("p", "Talk with **people**, [here](https://example.com/) or in a space."), go(at)), card(t("h3", "Chat"), t("p", "Messages, groups and rooms."), t("p", "A second paragraph."), go(at)),
    t("h2", "Office"), card(t("h3", "Not there yet"), t("p", "No button.")),
    t("h2", "Media"), card(t("h3", "Elsewhere"), t("p", "On the web."), go("https://example.com/")), card(t("h3", "<img src=x onerror=alert(1)>"), t("p", long), go(at)),
    t("h2", "Utilities"), card(t("h3", "Builder"), t("p", "Your own website."), go(at)),
  ]);
  await publish(bare.id, units(page));
  const LISTED = [START,
    ["Communication", ["Communication", "Talk with people, here or in a space.", START[1][2]], ["Chat", "Messages, groups and rooms.", START[1][2]]],
    ["Media", ["<img src=x onerror=alert(1)>", `${long.slice(0, 159)}…`, START[1][2]]],
    ["Utilities", ["Builder", "Your own website.", START[1][2]]]];
  // (A node shows its copy of a website for up to 30 s after a change: the tab opened again until it follows.)
  const follows = (u, want) => until("the new list", async () => (await u.guide(), await u.p.waitForTimeout(1500), same(await u.list(), want)), 90000, { every: 3000 }).catch(() => false);
  check("the website published with the list: the tab follows, its words plain, its links Freenet's only", await follows(V, LISTED), await V.list());
  await V.p.waitForTimeout(500);
  const [tab] = await Promise.all([V.p.context().waitForEvent("page"), V.f.locator(".cw-viewer a.get", { hasText: "Chat" }).click()]);
  await tab.waitForLoadState();
  check("one pressed: in a tab of its own, on the visitor's node, the browser still open", tab.url().startsWith(`http://127.0.0.1:17692${START[1][2]}`) && (await V.f.locator(".cw-viewer").count()) === 1, tab.url());
  await tab.close();

  // FOR THE PICTURES, and the list changed: as the websites may be one day.
  const real = guides(["Communication:Chat,Mail,Contact", "Community:Blog,Board,Vote,Wiki", "Media:Video,Audio,Image,Book", "Office:Docs,Sheets,Slides,Form,Note", "Utilities:Builder,Drive,Bookmarks"].flatMap(x => {
    const [g, l] = x.split(":");
    return [t("h2", g), ...[g, ...l.split(",")].map(name => card(t("h3", name), t("p", name === g ? `What ${l.split(",").slice(0, -1).join(", ")} and ${l.split(",").at(-1)} do, and when to use which.` : `How to use ${name}, step by step.`), go(at)))];
  }));
  await publish(bare.id, units(real));
  await Promise.all([P.from(bare.key), D.from(bare.key)]);
  const five = async u => until("five groups", async () => (await u.guide(), await u.p.waitForTimeout(1500), (await u.list()).length === 6), 90000, { every: 3000 }).catch(() => false);
  check("published again: the new list", await five(V), await V.list());
  check("…on a phone", await five(P), await P.list());
  check("…in the dark", await five(D), await D.list());
  check("nothing wider than the phone", await P.ev(() => document.querySelector(".cw-viewer").scrollWidth <= innerWidth));
  check("every website has its picture", (await V.ev(() => [...document.querySelectorAll(".cw-viewer .sign")].filter(x => x.querySelector(".emoji") || !x.querySelector("svg path, svg circle, svg rect")).length)) === 0);
  await V.shot("guide-many"), await P.shot("guide-many-phone"), await D.shot("guide-many-dark");
  await V.from("1".repeat(44));
  await V.guide();
  await V.p.waitForTimeout(3000);
  check("a website that is not found: the list stays", (await V.list()).length === 6, await V.list());

  // LOGGED IN: beside Widgets, by the arrow keys, round.
  await A.guide();
  await A.f.locator("#cw-tab-guide").focus();
  const go2 = async k => (await A.p.keyboard.press(k), A.ev(() => document.activeElement.id));
  check("logged in: three tabs, by the keys", same([await go2("ArrowLeft"), await go2("ArrowLeft"), await go2("ArrowLeft"), await go2("ArrowRight")], ["cw-tab-widgets", "cw-tab-apps", "cw-tab-guide", "cw-tab-apps"]));
} catch (e) {
  check(`the run: ${e.message.split("\n")[0]}`, false, e.stack);
}
console.log(fails.length ? `RESULT FAIL (${fails.length}): ${fails.join(" | ")}` : "RESULT PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
