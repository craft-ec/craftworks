// THE PRESENTER VIEW in Slides (design audit, 2 Jan 2027: speaker notes could be written and were shown nowhere while
// presenting). One press: the speaker has this slide, the next one, the notes and the time; the audience has the slides
// alone, in a window of their own that never holds the notes. Steps from either window; the window closed, opened again,
// gone with the show and with the app. On a phone: the notes, and no second window.
//   node k201-presenter.mjs <fresh>      (SHOTS=<dir>: pictures; PORT: the node, 17691; CHROME: the whole browser to
//                                         check full screen too, which the headless shell refuses a second window)
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const { SHOTS, PORT = "17691" } = process.env;
const SHELL = /headless.shell/.test(process.env.CHROME ?? "");
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, seen) => (say(ok ? "ok  " : "FAIL", what, ok ? "" : JSON.stringify(seen) ?? ""), ok || fails.push(what), ok);
const LONG = "Breathe. Thank the parents by name.\n\n" + "Say where the next rehearsal is. ".repeat(40);
const SLIDES = [
  { layout: "title", title: "Harbour choir", body: "Spring concert, 2027", notes: LONG },
  { layout: "content", title: "What we sang", body: "Lantern Street\nSlow Harbour", notes: "SECRET two" },
  { layout: "blank" },
];
async function open(hash, ctx) {
  const p = await ctx.newPage();
  await traced(p, `${PORT}-${hash.replace(/\W+/g, "-").slice(0, 20)}`, TRACE);
  p.on("pageerror", e => check("no error on the page", false, e.message));
  await p.goto(`http://127.0.0.1:${PORT}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  const u = { p, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
  u.at = (sel, ms = 60000) => until(sel, async () => { for (const x of p.frames()) if (await x.locator(sel).first().isVisible().catch(() => false)) return x; return null; }, ms, { every: 200 });
  return u;
}
const shot = async (p, name) => SHOTS && (await p.waitForTimeout(300), await p.screenshot({ path: `${SHOTS}/${name}.png` }));
const soon = (what, f, ms = 6000) => until(what, f, ms, { every: 100 }).catch(() => false);
let done = false;
try {
  const c = await b.newContext({ viewport: { width: 1280, height: 860 } });
  const A = await open("#/docs", c);
  if (!(await A.ev(async () => !!(await (await app.require("auth")).check.strict())))) await register(A, "2468101", { say, called: "Aina" });
  await until("the account's page ready", () => A.ev(async () => !!(await (await app.require("auth")).check.strict())).catch(() => false));
  const cells = { "deck:theme": "ocean" };
  SLIDES.forEach((s, i) => Object.entries({ pos: String(i + 1), ...s }).forEach(([k, v]) => v && (cells[`s:slide${i}:${k}`] = v)));
  const deck = await A.ev(async cells => {
    const codoc = await app.require("codoc");
    const ref = await codoc.create({ board: null, title: "Concert", audience: "private", kind: "deck" });
    for (const [k, v] of Object.entries(cells)) await codoc.set(ref, k, v);
    return ref;
  }, cells);
  const state = await c.storageState();
  say("made");

  async function opened(options) {
    const ctx = await b.newContext({ ...options, storageState: state }); // (Never at 2: the test browser then lays the first page out at half size once a second window opens.)
    const u = await open(`#/slides/p/${encodeURIComponent(deck)}`, ctx);
    const f = await u.at(".sd .stage .sl");
    await until("its slides", () => f.evaluate(() => document.querySelectorAll(".sd .thumb").length === 3));
    const view = () => f.evaluate(() => { const q = s => document.querySelector(`.sd-talk ${s}`); return document.querySelector(".sd-talk") ? { place: q("[role=status]").textContent, now: q(".now").innerText, next: q(".next").innerText, notes: q(".words").textContent, win: q(".win").hidden ? null : q(".win").innerText, time: q(".time").textContent } : null; });
    return { ctx, u, f, view, press: n => f.locator(".sd-talk").getByRole("button", { name: n, exact: true }) };
  }
  const fits = (f, name) => f.evaluate(() => [...document.querySelectorAll(".sd-talk .top, .sd-talk .now, .sd-talk .next, .sd-talk .said, .sd-talk .foot, .sd-talk button")].filter(e => e.offsetParent).map(e => [e.className || e.textContent, e.getBoundingClientRect()]).filter(([, r]) => r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || !r.width).map(([n]) => n)).then(out => check(`${name}: all of it on the screen`, !out.length, out));

  async function computer(name, options) {
    const { ctx, u, f, view, press } = await opened(options);
    const begin = async () => {
      const [w] = await Promise.all([ctx.waitForEvent("page", { timeout: 15000 }), f.locator('.os .tools button[title^="Open presenter view"]').click()]);
      await w.waitForSelector(".stage .sl", { timeout: 15000 });
      return w;
    };
    let w = await begin();
    const words = () => w.locator(".stage").innerText();
    let v = await view();
    check(`${name}: the speaker sees slide 1, the next, and the notes`, v.place === "Slide 1 of 3" && /Harbour choir/.test(v.now) && /What we sang/.test(v.next) && v.notes === LONG, v);
    check(`${name}: the audience sees slide 1`, /Harbour choir/.test(await words()), await words());
    check(`${name}: said that the slides window is there`, await soon("said", async () => /audience sees/.test((await view()).win)), v.win);
    await fits(f, name);
    await shot(u.p, `${name}-presenter`);
    await shot(w, `${name}-window`);
    await u.p.keyboard.press("ArrowRight");
    check(`${name}: a key goes on in both`, await soon("both on 2", async () => (await view()).place === "Slide 2 of 3" && /Slow Harbour/.test(await words())), await view());
    check(`${name}: the notes never reach the audience's window`, !/SECRET|Breathe/.test(await w.content()));
    const size = await w.evaluate(() => { const r = document.querySelector(".stage").getBoundingClientRect(); return [r.width, r.height, innerWidth, innerHeight]; });
    check(`${name}: the slide fills its window, 16:9`, Math.abs(size[0] - Math.min(size[2], size[3] * 16 / 9)) < 2 && Math.abs(size[1] - size[0] * 9 / 16) < 2, size);
    await w.bringToFront();
    // (Twenty steps with no click in the speaker's window: none is refused as "only when you click".)
    for (let i = 0; i < 20; i++) await w.keyboard.press(i % 2 ? "ArrowRight" : "ArrowLeft");
    await w.keyboard.press("PageDown");
    check(`${name}: keys in the slides window step both`, await soon("both on 3", async () => (await view()).place === "Slide 3 of 3" && (await words()).trim() === ""), await view());
    v = await view();
    check(`${name}: the last one said, and no notes said`, /last slide/.test(v.next) && /No notes/.test(v.notes), v);
    await w.locator(".sd-show").click();
    if (SHELL) say("NOT CHECKED: full screen of the slides window (CHROME is the headless shell)");
    else check(`${name}: a click there makes it full screen`, await soon("full", () => w.evaluate(() => !!document.fullscreenElement)));
    await u.p.bringToFront();
    await press("Back").click();
    check(`${name}: the Back button`, await soon("on 2", async () => (await view()).place === "Slide 2 of 3"), await view());
    await until("a second gone by", async () => (await view()).time !== "00:00", 5000, { every: 100 });
    await press("Pause").click();
    const t = (await view()).time;
    await u.p.waitForTimeout(1500);
    check(`${name}: the time stands while paused`, (await view()).time === t && t !== "00:00", [t, (await view()).time]);
    await w.close();
    check(`${name}: closed by the person: said, with a way back`, await soon("said", async () => /is closed/.test((await view()).win)), (await view()).win);
    [w] = await Promise.all([ctx.waitForEvent("page"), press("Open the slides window").click()]);
    await w.waitForSelector(".stage .sl");
    check(`${name}: opened again at the same slide`, /Slow Harbour/.test(await words()), await words());
    await u.p.bringToFront();
    await u.p.keyboard.press("Escape");
    check(`${name}: Escape ends it, its window closed`, await soon("ended", async () => w.isClosed() && !(await view())), w.isClosed());
    w = await begin();
    await u.ev(() => void (location.hash = "#/slides"));
    check(`${name}: the app left for its list: the show and the window gone`, await soon("gone", async () => w.isClosed(), 15000), w.isClosed());
    await ctx.close();
  }
  // THE BROWSER HOLDS THE WINDOW BACK (`window.open` gives none): asked for once more on the page itself; without it, the
  // notes are there all the same.
  async function blocked() {
    const { ctx, u, f, view, press } = await opened({ viewport: { width: 1280, height: 860 } });
    await u.ev(() => { const real = window.open; let n = 0; window.open = (...a) => (n++ % 2 ? real(...a) : null); });
    await f.locator('.os .tools button[title^="Open presenter view"]').click();
    const [no, yes] = ["Without it", "Open it"].map(name => u.f.getByRole("button", { name, exact: true }));
    await no.click();
    check("held back: the notes without the window", await soon("said", async () => { const v = await view(); return v.notes === LONG && /is closed/.test(v.win); }), await view());
    await u.ev(() => void window.open("about:blank", "_self_none")?.close()); // (the next press is held back again)
    await press("Open the slides window").click();
    const [w] = await Promise.all([ctx.waitForEvent("page", { timeout: 10000 }), yes.click()]);
    check("held back: opened by a press on the page", await soon("drawn", async () => /Harbour choir/.test(await w.locator(".stage").innerText())));
    await ctx.close();
  }
  async function phone(name, options) {
    const { ctx, u, f, view, press } = await opened(options);
    const b_ = f.locator('.os .tools button[title^="Open presenter view"]');
    await b_.scrollIntoViewIfNeeded();
    await b_.tap();
    await f.waitForSelector(".sd-talk");
    await fits(f, name);
    await shot(u.p, name);
    await press("Next").tap();
    const v = await view();
    check(`${name}: the next slide's notes, and no second window`, v.notes === "SECRET two" && v.win === null && ctx.pages().length === 1, [v, ctx.pages().length]);
    await press("End").tap();
    check(`${name}: End ends it`, (await view()) === null);
    await ctx.close();
  }
  const wide = { viewport: { width: 1280, height: 860 } };
  const small = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
  await computer("computer", wide);
  await blocked();
  await Promise.all([computer("narrow-dark", { viewport: { width: 820, height: 620 }, colorScheme: "dark" }), phone("phone", small), phone("phone-side-dark", { ...small, viewport: { width: 844, height: 390 }, colorScheme: "dark" })]);
  done = true;
} catch (e) {
  check("the probe ran to its end", false, e.message);
}
console.log(`RESULT: ${done && !fails.length ? "PASS" : `FAIL — ${fails.join("; ")}`}`);
await b.close();
process.exit(fails.length ? 1 : 0);
