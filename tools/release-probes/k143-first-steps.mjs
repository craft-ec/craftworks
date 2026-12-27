// A NEW ACCOUNT's START (the audit, 12-27): a name asked at sign-up and on the card after it, or left empty and offered
// on Home; the three first steps on the Home of someone in no space, gone once they are in one, or put away; and the
// person's picture in the top bar: their card, Settings, Log out.
//
//   node k143-first-steps.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
import { SITE, traced, traceDir, pageReady, until, register } from "./trace.mjs";
const DIR = traceDir(import.meta.url);
const RUN = process.argv[2] ?? Date.now().toString(36);
const T0 = Date.now(), log = (...a) => console.log(((Date.now() - T0) / 1000).toFixed(0).padStart(4), ...a);
const bad = [];
const check = (ok, what) => (log(ok ? "ok  " : "FAIL", what), ok || bad.push(what));
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const open = async (port, pin, called) => {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 800 } })).newPage(), u = { p, port, f: p.frameLocator("#app") };
  await traced(p, `${port}`, DIR);
  u.frame = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  u.ev = (g, a) => u.frame().evaluate(g, a);
  u.steps = () => u.f.locator(".steps li .to").allInnerTexts();
  u.sees = async (want, ms = 60000) => {
    for (const t = Date.now(); Date.now() - t < ms; await p.waitForTimeout(500)) if (await want().catch(() => false)) return true;
    return false;
  };
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/#/`);
  await pageReady(p);
  u.did = await register(u, pin, { called, say: () => {} });
  return u;
};
const menu = u => u.f.locator(".bar .me > button");
let result = "FAIL";
try {
  const name = `Ann ${RUN.slice(-4)}`;
  const a = await open(17691, "2468101", name);
  check(await a.sees(() => menu(a).isVisible()), "a name given: their picture in the top bar");
  check(await a.sees(async () => (await a.ev(async did => (await app.require("directory")).handle(did), a.did)) === name, 120000), "the name given at sign-up is on their card");
  check(await a.sees(async () => (await a.steps()).join() === "Join a space,Make a space,Write a post"), "Home: the three first steps");
  if (process.env.SHOTS) await a.p.screenshot({ path: `${process.env.SHOTS}/steps.png` });
  await menu(a).click();
  check(await a.sees(async () => (await a.f.locator(".bar .me .results").innerText()).includes(name), 10000), "the picture's list: their name");
  if (process.env.SHOTS) await a.p.screenshot({ path: `${process.env.SHOTS}/menu.png` });
  await a.f.locator(".bar .me .results .who").click();
  check(await a.sees(() => a.f.locator(".cw-person").first().isVisible(), 10000), "the picture's list: their card opens");
  await a.p.keyboard.press("Escape");
  await a.f.locator(".steps .to", { hasText: "Write a post" }).click();
  check(await a.sees(async () => (await Promise.all(a.p.frames().slice(1).map(x => x.evaluate(() => /Create a post/.test(document.body.innerText)).catch(() => false)))).some(Boolean), 20000), "Write a post: the composer");
  await until("a post", () => a.ev(async t => !!(await (await app.require("items")).submit({ kind: "post", title: t, body: "words", files: [], audience: "public", board: null, meta: {} })), `First ${RUN}`), 120000, { every: 3000 });
  await a.ev(() => (location.hash = "#/"));
  check(await a.sees(async () => (await a.steps()).join() === "Join a space,Make a space"), "a post written: that step is gone");
  await until("a space", () => a.ev(async n => !!(await (await app.require("space")).create("server", n)), `Club ${RUN}`), 180000, { every: 3000 });
  check(await a.sees(async () => !(await a.steps()).length), "in a space: the first steps are gone");
  if (!(await a.f.locator(".bar .me .results").isVisible())) await menu(a).click();
  await a.f.locator(".bar .me .results button", { hasText: "Log out" }).click();
  check(await a.sees(() => a.f.locator(".bar .end .login-go").isVisible()), "Log out: a visitor's bar");
  check(!(await menu(a).isVisible()), "logged out: no picture");

  const c = await open(17692, "1357911", "");
  check(await c.sees(async () => (await c.steps())[0] === "Choose your name"), "no name given: Home offers to choose one");
  await c.f.locator('.steps header button[title="Hide the first steps"]').click();
  check(await c.sees(async () => !(await c.steps()).length, 20000), "put away: gone");
  await c.p.waitForTimeout(8000);
  await c.p.reload();
  await pageReady(c.p);
  await c.sees(() => menu(c).isVisible());
  await c.p.waitForTimeout(8000);
  check(!(await c.steps()).length, "loaded again: still put away");
  if (!bad.length) result = "PASS";
} catch (e) {
  log("FAILED:", e.message.slice(0, 400));
} finally {
  console.log(`RESULT ${result}${bad.length ? ` (${bad.length}): ${bad.join(" | ")}` : ""}`);
  await b.close();
  process.exit(result === "PASS" ? 0 : 1);
}
