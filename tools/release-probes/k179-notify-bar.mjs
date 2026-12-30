// FREENET's QUESTION ABOUT NOTIFICATIONS ("Get notified of new messages?") lies over the foot of the page until it is
// answered (12-30: over the dock, the app browser's button could not be pressed). While it is there nothing of the dock is
// under it, on a computer and a phone; answered, or not asked, the page is as it was.
//   node k179-notify-bar.mjs <fresh, 8 letters: the PIN too> [port]     (SHOTS=<dir>: pictures; under a minute)
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh = Date.now().toString(36), port = "17691"] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : JSON.stringify(got)?.slice(0, 900)), ok || fails.push(what));
// `answer`: what this browser says once "Enable" is pressed. (Headless, it has refused already and nothing is asked.)
async function open(label, answer, opts) {
  const p = await (await b.newContext({ deviceScaleFactor: process.env.SHOTS ? 2 : 1, ...opts })).newPage();
  await p.addInitScript(answer => {
    if (!window.Notification || window !== top) return;
    const key = "k179-permission"; // (kept as a browser keeps it)
    Object.defineProperty(Notification, "permission", { get: () => localStorage.getItem(key) ?? "default" });
    Notification.requestPermission = async () => (localStorage.setItem(key, answer), answer);
  }, answer);
  await traced(p, label, TRACE);
  p.on("pageerror", e => check(`no error on the page (${label})`, false, e.message));
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}#/`);
  await pageReady(p);
  const u = { p, f: p.frameLocator("#app"), bar: p.locator('[aria-label="Enable notifications"]') };
  u.ev = (g, a) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(g, a);
  u.shot = async name => process.env.SHOTS && (await p.waitForTimeout(700), p.screenshot({ path: `${process.env.SHOTS}/${name}.png` }));
  // How far the lowest thing one can press in the dock is above the question (or the window's foot).
  u.above = async () => {
    const at = async l => (await l.boundingBox()) ?? null;
    const low = Math.max(...(await Promise.all((await u.f.locator(".cw-dock :is(a, button), .cw-side-open").all()).map(async l => ((await l.isVisible()) ? ((x) => x.y + x.height)(await at(l)) : 0)))));
    return (((await u.bar.count()) ? (await at(u.bar)).y : p.viewportSize().height) - low);
  };
  u.browser = async () => {
    await u.f.locator(".cw-dock button.browser").click({ timeout: 5000 });
    const open = await u.f.locator(".cw-viewer").count();
    await u.f.locator(".cw-viewer .shut").click();
    return open === 1;
  };
  return u;
}
try {
  const wide = { viewport: { width: 1400, height: 950 } }, phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
  const u = await open("computer", "granted", wide);
  if (!(await u.ev(async () => !!(await (await app.require("auth")).check.strict())))) check("a visitor is not asked", !(await u.bar.count())), await register(u, `${fresh}-Ann`, { say, called: "Ann" });
  const ph = await open("phone", "granted", phone);
  for (const [n, v] of [["computer", u], ["phone", ph]]) {
    await v.bar.waitFor({ timeout: 60000 });
    await v.p.waitForTimeout(1500);
    await v.shot(`asked-${n}`);
    check(`${n}: asked, the dock is above the question`, (await v.above()) >= 0, await v.above());
    check(`${n}: …and the app browser's button can be pressed`, await v.browser().catch(e => e.message.split("\n")[0]) === true);
    check(`${n}: nothing wider than the window`, await v.ev(() => document.documentElement.scrollWidth <= innerWidth));
  }
  for (const width of [320, 360, 430, 600, 761, 820]) {
    await ph.p.setViewportSize({ width, height: 800 });
    await ph.p.waitForTimeout(300);
    const room = await ph.above();
    check(`${width} wide: the dock above the question, not far`, room >= 0 && room < 60, room);
  }
  await ph.p.setViewportSize(phone.viewport);
  await u.p.reload(); // (asked again: it was not answered)
  await pageReady(u.p);
  await u.bar.waitFor({ timeout: 60000 });
  await u.p.waitForTimeout(1500);
  check("the page loaded again: the same", (await u.above()) >= 0, await u.above());
  for (const [n, v, word] of [["computer", u, "Not now"], ["phone", ph, "Enable"]]) {
    await v.bar.locator("button", { hasText: word }).click();
    await v.p.waitForTimeout(700);
    const was = [await v.bar.count(), await v.ev(() => [document.documentElement.classList.contains("cw-asked"), document.querySelector(".cw-dock-bar").offsetHeight])];
    check(`${n}: "${word}" pressed: the dock at the foot again`, JSON.stringify(was) === "[0,[false,60]]", was);
    await v.p.reload();
    await pageReady(v.p);
    await v.p.waitForTimeout(4000);
    check(`${n}: …and after a reload, not asked`, !(await v.bar.count()) && (await v.ev(() => document.querySelector(".cw-dock-bar").offsetHeight)) === 60);
    await v.shot(`answered-${n}`);
  }
} catch (e) {
  check(`the run: ${e.message.split("\n")[0]}`, false, e.stack);
}
console.log(fails.length ? `RESULT FAIL (${fails.length}): ${fails.join(" | ")}` : "RESULT PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
