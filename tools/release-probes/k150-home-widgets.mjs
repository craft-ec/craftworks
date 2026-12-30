// HOME's WIDGETS and the APP BROWSER (onlyabrak, 12-28): by a mouse, a finger and the keyboard, an app and a widget carried
// from the browser to Home, moved, sized, taken off; kept after a reload; a phone's own order and sizes of the same things;
// a note taken there; no app open listed in the browser. And a visitor's Home, from another node.
//   node k150-home-widgets.mjs <fresh> [port] [visitor's port]        (SHOTS=<dir>: pictures; about a minute)
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const DIR = traceDir(import.meta.url);
const [fresh = Date.now().toString(36), port = "17691", other = "17692"] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const bad = [], errors = [];
const check = (what, ok, got) => (say(ok ? "ok    " : "FAILED", what, ok || got === undefined ? "" : JSON.stringify(got).slice(0, 400)), ok || bad.push(what));
async function open(at, label, opts) {
  const p = await (await b.newContext(opts)).newPage();
  await traced(p, label, DIR);
  p.on("pageerror", e => errors.push(`${label}: ${e.message}`));
  const u = { p, f: p.frameLocator("#app"), wait: ms => p.waitForTimeout(ms) };
  u.ev = (g, a) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(g, a);
  u.shot = n => (process.env.SHOTS ? p.screenshot({ path: `${process.env.SHOTS}/${n}.png` }) : null);
  // What lies on Home, in its order: [["New for you", 4, 4], ["app Mail", 1, 1], …]
  u.on = () => u.ev(() => [...document.querySelectorAll(".cw-board > :is(.cw-widget, .cw-on-home)")].map(e => [e.querySelector("h2")?.textContent ?? `app ${e.querySelector(".name").textContent}`, +e.style.getPropertyValue("--w"), +e.style.getPropertyValue("--h")]));
  u.names = async () => (await u.on()).map(x => x[0]);
  u.kept = () => u.ev(async () => { const s = await (await app.require("edge")).prefs(); return [s.get("home"), s.get("home-phone")]; });
  u.open = async tab => {
    if (!(await u.f.locator(".cw-viewer").count())) await u.f.locator(".cw-dock .browser").click();
    await u.f.locator(`#cw-tab-${tab}`).click();
    await u.wait(300);
  };
  u.app = n => u.f.locator(".cw-viewer .all .tile").filter({ hasText: new RegExp(`^${n}`) }).first();
  u.widget = n => u.f.locator(`.cw-widget[aria-label="${n}"]`);
  u.away = () => u.f.locator(".cw-viewer.away").count();
  await p.goto(`http://127.0.0.1:${at}/v1/contract/web/${SITE}/#/`);
  await pageReady(p);
  return u;
}
// (The browser is drawn again as what is installed and new is read: one drawn away meanwhile is looked for again.)
const mid = async (l, by = [0, 0]) => (await l.scrollIntoViewIfNeeded().catch(() => l.scrollIntoViewIfNeeded()), await l.boundingBox().then(r => [r.x + r.width / 2 + by[0], r.y + r.height / 2 + by[1]]));
// Picked up, carried in steps, let go: `hand` is a mouse or a finger.
async function carry(u, hand, from, to, { shot = null, escape = false } = {}) {
  await hand.down(...from);
  if (hand.holds) await u.wait(700);
  for (let i = 1; i <= 14; i++) await hand.move(from[0] + ((to[0] - from[0]) * i) / 14, from[1] + ((to[1] - from[1]) * i) / 14), await u.wait(30);
  await u.wait(400);
  const said = await u.f.locator(".cw-pin-ghost b").textContent({ timeout: 500 }).catch(() => null);
  const away = await u.away();
  if (shot) await u.shot(shot);
  if (escape) await u.p.keyboard.press("Escape");
  await hand.up();
  await u.wait(500);
  return { said, away };
}
try {
  const u = await open(port, "computer", { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
  // (Logged in there from an earlier run: out first — the login is the node's.)
  if (await u.ev(async () => !!(await (await app.require("auth")).check.strict()))) await u.ev(async () => void (await (await app.require("auth")).logout())), await u.wait(3000);
  await register(u, `${fresh}1`, { called: "Ann", say });
  await u.f.locator(".cw-board .cw-widget").first().waitFor({ timeout: 60000 });
  await u.wait(3000);
  const FIRST = ["New for you", "Latest posts", "Continue", "Your spaces", "Notes", "New videos", "Your documents", "New music and podcasts", "Start something"];
  check("a new account's Home: the first widgets, no app list", JSON.stringify(await u.names()) === JSON.stringify(FIRST), await u.names());
  const m = { down: (x, y) => u.p.mouse.move(x, y).then(() => u.p.mouse.down()), move: (x, y) => u.p.mouse.move(x, y), up: () => u.p.mouse.up() };

  // THE BROWSER, from another app: Home and the bar come into view while something is carried.
  await u.ev(() => (location.hash = "#/note"));
  await u.wait(2500);
  await u.open("apps");
  await u.shot("browser-apps");
  check("the browser lists no open apps", !/open/i.test((await u.f.locator(".cw-viewer h3, .cw-viewer h4").allTextContents()).join(" ")));
  let d = await carry(u, m, await mid(u.app("Mail")), [200, 330], { shot: "carry-app-home" });
  check("an app carried to Home: the browser out of the way, then placed there", d.away === 1 && d.said === "Place here" && (await u.names())[0] === "app Mail" && !(await u.f.locator(".cw-viewer").count()), [d, await u.names()]);
  check("…not pinned", !(await u.f.locator('.cw-dock .pins a[aria-label="Mail"]').count()));
  await u.open("apps");
  d = await carry(u, m, await mid(u.app("Chat")), await mid(u.f.locator(".cw-dock-bar")), { shot: "carry-app-bar" });
  check("an app carried to the bar: pinned, not on Home", d.said === "Pin" && (await u.f.locator('.cw-dock .pins a[aria-label="Chat"]').count()) === 1 && !(await u.names()).includes("app Chat"), [d, await u.names()]);
  await u.open("widgets");
  await u.shot("browser-widgets");
  d = await carry(u, m, await mid(u.f.locator(".cw-viewer .get", { hasText: "New pictures" }), [-60, 0]), [900, 300], { shot: "carry-widget" });
  check("a widget carried to Home: placed", d.said === "Place here" && (await u.names()).includes("New pictures"), [d, await u.names()]);
  await u.open("widgets");
  const was = await u.on();
  await carry(u, m, await mid(u.f.locator(".cw-viewer .get", { hasText: "New books" }), [-60, 0]), [700, 300], { escape: true });
  check("Escape while carrying: Home as it was, the browser back", JSON.stringify(await u.on()) === JSON.stringify(was) && (await u.f.locator(".cw-viewer:not(.away)").count()) === 1, await u.on());

  // BY THE KEYBOARD: the browser's Add; an app's To Home.
  await u.f.locator('.cw-viewer button[aria-label="Add Mail"]').focus();
  await u.p.keyboard.press("Enter");
  await u.wait(400);
  check("keyboard: Add puts a widget on Home, the focus kept", (await u.names()).includes("Mail") && (await u.ev(() => document.activeElement.ariaLabel)) === "Remove Mail", await u.names());
  await u.f.locator("#cw-tab-widgets").focus();
  await u.p.keyboard.press("ArrowLeft");
  await u.app("Wiki").locator("a").focus();
  await u.p.keyboard.press("Tab");
  await u.p.keyboard.press("Tab");
  check("keyboard: To Home beside Pin", (await u.ev(() => document.activeElement.ariaLabel)) === "Put Wiki on Home");
  await u.p.keyboard.press("Enter");
  await u.wait(400);
  check("…puts the app on Home", (await u.names()).includes("app Wiki"), await u.names());
  await u.p.keyboard.press("Escape");
  await u.wait(200);
  check("Escape closes the browser", !(await u.f.locator(".cw-viewer").count()));

  // ARRANGED: the corner, the buttons, the head, the cross.
  const size = async n => (await u.on()).find(x => x[0] === n)?.slice(1).join("x");
  await u.f.locator(".arrange").click();
  await u.wait(300);
  await u.shot("arranging");
  const corner = await mid(u.widget("Latest posts").locator(".corner"));
  await carry(u, m, corner, [corner[0] - 290, corner[1] - 92], { shot: "resizing" });
  check("its corner dragged: narrower and lower", (await size("Latest posts")) === "5x3", await size("Latest posts"));
  await u.widget("Latest posts").locator('[data-k="w+"]').focus();
  await u.p.keyboard.press("Enter");
  await u.p.keyboard.press("Enter");
  check("its Width button, twice: the focus kept", (await size("Latest posts")) === "7x3", await size("Latest posts"));
  for (let i = 0; i < 9; i++) await u.widget("Latest posts").locator('[data-k="w-"]').click({ timeout: 700 }).catch(() => null);
  check("never under its least width", (await size("Latest posts")) === "3x3" && (await u.widget("Latest posts").locator('[data-k="w-"]').isDisabled()), await size("Latest posts"));
  const before = await u.names();
  await u.widget("Latest posts").locator("header").scrollIntoViewIfNeeded();
  await carry(u, m, await mid(u.widget("Latest posts").locator("header h2")), await mid(u.widget("New for you").locator("header h2")));
  check("a widget moved by its head", before.indexOf("Latest posts") > before.indexOf("New for you") && (await u.names()).indexOf("Latest posts") < (await u.names()).indexOf("New for you"), [before, await u.names()]);
  await u.widget("Continue").locator('[data-k="x"]').click();
  check("a widget taken off", !(await u.names()).includes("Continue"));
  await u.f.locator(".arrange").click();
  await u.f.locator(".taken input").fill("Written on Home");
  await u.p.keyboard.press("Enter");
  check("a note taken on Home shows there", !!(await until("the note", async () => (await u.f.locator(".noted a").allTextContents()).join().includes("Written on Home"), 20000).catch(() => null)));
  const mine = await u.on();
  await until("saved", async () => (await u.kept())[0]?.length === mine.length, 20000).catch(() => null);
  await u.p.reload();
  await pageReady(u.p);
  await until("Home again", async () => (await u.on()).length === mine.length, 30000).catch(() => null);
  check("after a reload: the same", JSON.stringify(await u.on()) === JSON.stringify(mine), [mine, await u.on()]);

  // A WIDGET's NAME opens what it shows (onlyabrak, 12-29): everyone's things, that app's Everyone; one's own, one's own page.
  const leads = await u.ev(() => Object.fromEntries([...document.querySelectorAll(".cw-widget h2 a")].map(a => [a.textContent, a.getAttribute("href")])));
  const own = { "Your spaces": "#/spaces", Notes: "#/note", "Your documents": "#/docs", Mail: "#/mail" };
  const everyone = { "Latest posts": "#/discover/board", "New videos": "#/discover/video", "New music and podcasts": "#/discover/audio", "New pictures": "#/discover/image" };
  check("a widget's name leads to Everyone, one of one's own things to those", Object.entries({ ...own, ...everyone }).every(([n, to]) => leads[n] === to), leads);
  for (const [n, to] of Object.entries(everyone)) {
    await u.widget(n).locator("h2 a").click();
    const said = await until(n, async () => (await u.ev(() => location.hash)) === to && (await u.f.locator("body").innerText()).includes("Everyone"), 15000).catch(() => false);
    check(`…${n}: its app opens at Everyone`, said, await u.ev(() => location.hash));
    await u.ev(() => (location.hash = "#/"));
    await u.widget(n).waitFor();
  }

  // A PHONE, its finger: the same things, an order and sizes of its own.
  const v = await open(port, "phone", { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  await until("the phone's Home", async () => (await v.on()).length === mine.length, 30000).catch(() => null);
  check("a phone: the same things, none wider than it", (await v.on()).every(x => x[1] <= 4) && (await v.names()).sort().join() === mine.map(x => x[0]).sort().join(), await v.on());
  const c = await v.p.context().newCDPSession(v.p);
  const touch = (type, ...at) => c.send("Input.dispatchTouchEvent", { type, touchPoints: at.length ? [{ x: at[0], y: at[1] }] : [] });
  const t = { holds: true, down: (x, y) => touch("touchStart", x, y), move: (x, y) => touch("touchMove", x, y), up: () => touch("touchEnd") };
  await v.open("widgets");
  await v.shot("phone-widgets");
  d = await carry(v, t, await mid(v.f.locator(".cw-viewer .get", { hasText: "New books" }), [-80, 0]), [200, 330], { shot: "phone-carry" });
  check("a widget held and carried to Home by a finger", d.said === "Place here" && (await v.names()).includes("New books"), [d, await v.names()]);
  await v.open("apps");
  await v.shot("phone-apps");
  d = await carry(v, t, await mid(v.app("Docs")), await mid(v.f.locator(".cw-dock-bar")));
  check("an app held and carried to the bar", d.said === "Pin" && (await v.f.locator('.cw-dock .pins a[aria-label="Docs"]').count()) === 1, d);
  await v.f.locator(".arrange").tap();
  await v.wait(300);
  await v.shot("phone-arranging");
  const low = (await v.on()).find(x => x[0] === "Latest posts")[2];
  await v.widget("Latest posts").locator('[data-k="h+"]').tap();
  await v.f.locator(".arrange").tap();
  const [computers, phones] = await until("the phone's saved", async () => { const k = await v.kept(); return k[1]?.some(x => x === `posts:4x${low + 1}`) && k; }, 20000).catch(() => [[], []]);
  check("a phone's sizes are its own, the things the same on both", computers.includes("posts:3x3") && computers.length === phones.length && computers.some(x => x.startsWith("book")), [computers, phones]);
  check("nothing wider than the phone", await v.ev(() => document.querySelector("#app > .slot-body > section").scrollWidth <= innerWidth));

  // A VISITOR, on another node.
  const w = await open(other, "visitor", { viewport: { width: 1280, height: 900 } });
  if (await w.f.locator(".welcome").count()) {
    check("a visitor's Home: nothing to arrange", !(await w.f.locator(".arrange").count()));
    await w.f.locator(".welcome .all-apps").click();
    check("a visitor's browser: every app and the guide, no widgets", (await w.app("Video").isVisible()) && (await w.f.locator(".cw-viewer .tabs").innerText()).split(/\s+/).join(" ") === "Apps Guide");
    await w.app("Video").locator("a").click();
    check("…each opens its public side", !!(await until("Video", async () => (await w.ev(() => location.hash)).includes("/discover/video"), 10000).catch(() => null)));
  } else say("(someone is logged in on the other node: the visitor not looked at)");
} catch (e) {
  check(`the run: ${e.message.split("\n")[0]}`, false, e.stack);
}
check("no error on any page", !errors.length, errors);
console.log(bad.length ? `RESULT FAIL (${bad.length}): ${bad.join(" | ")}` : "RESULT PASS");
await b.close();
process.exit(bad.length ? 1 : 0);
