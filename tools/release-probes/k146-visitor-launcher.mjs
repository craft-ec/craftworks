// THE APP VIEWER, by a visitor (a guest's report, 12-28: "clicked the app launcher and it did not let me exit it.
// Clicking anywhere did nothing"): opened on Chat's public side, it closes on its ×, on Escape, on a click anywhere that
// is not an app, and on the app the page is already at; another app opens. The same for an app that opens on another
// address than its front door. And no page a visitor opens reads the id of nobody (`vouch: mine`, the same day's health).
//   node k146-visitor-launcher.mjs [port]          (one node with the site; about 40 s)
// FIREFOX=<binary> PUPPETEER=<puppeteer-core's folder>: the same in Firefox. SHOTS=<dir>: pictures.
import { createRequire } from "node:module";
const { SITE, until } = await import(new URL("./trace.mjs", import.meta.url));
const port = /^\d+$/.test(process.argv[2] ?? "") ? process.argv[2] : "17691"; // (run.sh gives every probe the run's id: not a port.)
const url = hash => `http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${Date.now()}${hash}`;
const FF = process.env.FIREFOX;
const size = { width: 1280, height: 860 };
const said = []; // every console line and page error, of every page
let b, newPage;
if (FF) {
  const pup = createRequire(import.meta.url)(process.env.PUPPETEER);
  b = await pup.launch({ browser: "firefox", executablePath: FF, headless: true });
  newPage = async s => { const p = await b.newPage(); await p.setViewport(s); return p; };
} else {
  const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
  b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
  newPage = async s => (await b.newContext({ viewport: s })).newPage();
}
const fails = [];
const check = (what, ok, got) => (console.log(ok ? "PASS" : "FAIL", what, ok || got === undefined ? "" : JSON.stringify(got)), ok || fails.push(what));
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function open(hash, s = size) {
  const p = await newPage(s);
  p.on("console", m => said.push(m.text()));
  p.on("pageerror", e => said.push(`pageerror ${e.message}`));
  await p.goto(url(hash));
  const f = await until(`the dock on ${hash}`, async () => {
    for (const x of p.frames()) if (x !== p.mainFrame() && (await x.evaluate(() => !!globalThis.app?.on && !!document.querySelector(".cw-dock button")).catch(() => false))) return x;
  }, 90000);
  return { p, f };
}
async function launcher(u, name) {
  const isOpen = () => u.f.evaluate(() => !!document.querySelector(".cw-viewer"));
  const show = async () => {
    if (!(await isOpen())) await u.f.evaluate(() => document.querySelector('.cw-dock button[aria-label^="Browser"]').click());
    await until("the viewer", isOpen, 5000, { every: 50 });
    await sleep(300);
  };
  const hash = () => u.f.evaluate(() => location.hash);
  // (The middle of what `sel` finds — with `text` in it —, or a point beside it: a real click, where a person's lands.)
  const at = (sel, text = "", by = [0, 0]) => u.f.evaluate(([sel, text, by]) => {
    const e = [...document.querySelectorAll(sel)].find(x => x.textContent.includes(text));
    if (!e) return null;
    e.scrollIntoView({ block: "center" });
    const r = e.getBoundingClientRect();
    return [r.x + r.width / 2 + by[0] * (r.width / 2 + 3), r.y + r.height / 2 + by[1] * (r.height / 2 + 3)];
  }, [sel, text, by]);
  const press = async (what, point, { goes = null } = {}) => {
    const was = await hash();
    if (!point) return check(`${name}: ${what}`, false, "nothing to press");
    await u.p.mouse.click(...point);
    await sleep(500);
    const now = await hash();
    check(`${name}: ${what}`, !(await isOpen()) && (goes ? now.includes(goes) : now === was), { open: await isOpen(), was, now });
  };
  await show();
  if (process.env.SHOTS) await u.p.screenshot({ path: `${process.env.SHOTS}/launcher-${name.replace(/\W+/g, "-")}.png` });
  await press("its × closes it", await at(".cw-viewer .shut"));
  for (const [what, sel, text, by] of [["the heading", ".cw-viewer h3", "All apps", [0, 0]], ["a category's name", ".cw-viewer h4", "", [0, 0]], ["between two apps", ".cw-viewer .all a", "Board", [0, 1]]])
    await show(), await press(`a click on ${what} closes it`, await at(sel, text, by));
  await show();
  await press("a click at the side closes it", [5, 400]);
  const own = await u.f.evaluate(() => app.apps.find(a => a.route === app.route).name);
  await show();
  await press(`its own tile (${own}) closes it`, await at(".cw-viewer .all button", own));
  await show();
  await u.p.keyboard.press("Escape");
  await sleep(300);
  check(`${name}: Escape closes it`, !(await isOpen()));
  // (A second one never stacks, and the page's own address told while it is open leaves it open, its × still there.)
  await show();
  await u.f.evaluate(() => dispatchEvent(new CustomEvent("craftworks:address")));
  check(`${name}: drawn again in place`, await u.f.evaluate(() => document.querySelectorAll(".cw-viewer").length === 1 && document.activeElement === document.querySelector(".cw-viewer .shut")));
  await press("another app opens", await at(".cw-viewer .all a", "Board"), { goes: "/board" });
}
let result = "FAIL";
try {
  const [chat, video, phone] = await Promise.all([open("#/discover/chat"), open("#/discover/video"), open("#/discover/chat", { width: 390, height: 844 })]);
  await sleep(3000);
  for (const [u, n] of [[chat, "Chat"], [video, "Video"], [phone, "Chat on a phone"]]) await launcher(u, n);
  // THE VOUCHES, asked for as a page showing a person's mark does, on a page of its own for each app the reports name: what
  // the page's own health counts (a failure handled is in no console), and what a visitor's vouches answer.
  await Promise.all(["chat", "video", "audio", "book", "image"].map(async app_ => {
    const u = await open(`#/discover/${app_}`);
    const v = await u.f.evaluate(async () => {
      const vouch = await app.require("vouch");
      await new Promise(r => setTimeout(r, 3000));
      const { faults } = await app.pageHealth();
      const bad = [];
      if (faults.bug) app.on(e => e.bad && bad.push(`${e.t} ${e.step}: ${e.what}`)); // (what it was, from the page's own trace)
      return { bugs: faults.bug ?? 0, ...(faults.bug ? { bad } : {}), mine: (await vouch.mine()).length, has: vouch.has("nobody"), set: await vouch.set("nobody", true).then(() => "done", e => e.kind ?? e.message) };
    });
    check(`${app_}: no fault of the page's own`, v.bugs === 0, v);
    check(`${app_}: a visitor vouches for nobody, and is asked to log in to`, v.mine === 0 && !v.has && v.set === "login-needed", v);
  }));
  const nobody = [...new Set(said.filter(x => /reading 'id'|\bis null\b|null is not an object|pageerror/.test(x)))];
  check("no error on any page", !nobody.length, nobody.slice(0, 4));
  result = fails.length ? "FAIL" : "PASS";
} catch (e) {
  console.log("stopped:", e.stack?.slice(0, 600));
}
console.log(`RESULT ${result}${fails.length ? ` (${fails.length}): ${fails.join(" | ")}` : ""}`);
await b.close();
process.exit(result === "PASS" ? 0 : 1);
