// PRESENT in Slides, and an office app's bars (12-30: the show was drawn outside the slide's own look: tiny words in a
// thin strip on black; and a document longer than the screen took its name and tools away with it as it scrolled).
// Every layout in the show looks as it does in the editor, in the widest 16:9 the screen has: computer, phone upright and
// on its side, light and dark; next, back and out by keys, click and touch. Then Docs, Sheets and Slides: the bars stay.
//   node k177-present.mjs <fresh>        (SHOTS=<dir>: pictures; PORT: the node, 17691)
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const { SHOTS, PORT = "17691" } = process.env;
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : JSON.stringify(got)?.slice(0, 700)), ok || fails.push(what));
const c = await b.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: SHOTS ? 2 : 1 });
async function open(hash, ctx = c) {
  const p = await ctx.newPage();
  await traced(p, `${PORT}-${hash.replace(/\W+/g, "-").slice(0, 20)}`, TRACE);
  p.on("pageerror", e => check("no error on the page", false, e.message));
  await p.goto(`http://127.0.0.1:${PORT}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  const u = { p, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
  // (The app's own frame, by what is on screen in it.)
  u.at = (sel, ms = 60000) => until(sel, async () => { for (const x of p.frames()) if (await x.locator(sel).first().isVisible().catch(() => false)) return x; return null; }, ms, { every: 200 });
  u.shot = async name => SHOTS && (await p.waitForTimeout(300), await p.screenshot({ path: `${SHOTS}/${name}.png` }));
  return u;
}
const SLIDES = [
  { layout: "title", title: "Harbour choir", body: "Spring concert, 2027" },
  { layout: "content", title: "What we sang", body: "Lantern Street\nSlow Harbour\nLong Way North" },
  { layout: "section", title: "What comes next", body: "" },
  { layout: "blank" },
];
let done = false;
try {
  const A = await open("#/docs");
  // (A node someone is logged in on already: used as it is.)
  if (!(await A.ev(async () => !!(await (await app.require("auth")).check.strict())))) await register(A, "2468101", { say, called: "Aina" });
  await until("the account's page ready", () => A.ev(async () => !!(await (await app.require("auth")).check.strict())).catch(() => false));
  // MADE by the same doors the app's own page uses.
  const make = (kind, title, cells, text) => A.ev(async x => {
    const codoc = await app.require("codoc");
    const ref = await codoc.create({ board: null, title: x.title, audience: "private", kind: x.kind });
    for (const [k, v] of Object.entries(x.cells ?? {})) await codoc.set(ref, k, v);
    if (x.text) await codoc.splice(ref, 0, 0, x.text);
    return ref;
  }, { kind, title, cells, text });
  const cells = { "deck:theme": "ocean" };
  SLIDES.forEach((s, i) => Object.entries({ pos: String(i + 1), ...s }).forEach(([k, v]) => v && (cells[`s:slide${i}:${k}`] = v)));
  const [deck, doc] = [await make("deck", "Concert", cells), await make("doc", "Long letter", null, "A line of it.\n".repeat(120))];
  const sheet = await make("sheet", "Costs", { "c:A1": "Rent" });
  const state = await c.storageState();
  say("made");

  // A SLIDE's MEASURES, each a share of its own width: the same in the editor and in the show.
  const slide = (f, root) => f.evaluate(root => {
    const sl = document.querySelector(`${root} .stage .sl`), r = sl.getBoundingClientRect(), st = getComputedStyle(sl), w = r.width;
    const of = q => { const e = sl.querySelector(q); return e && { size: +(parseFloat(getComputedStyle(e).fontSize) / w).toFixed(3), y: +((e.getBoundingClientRect().top - r.top) / w).toFixed(2), align: getComputedStyle(e).textAlign }; };
    return { layout: sl.className, words: sl.innerText.replace(/\s+/g, " ").trim(), box: [r.left, r.top, r.width, r.height].map(Math.round), screen: [innerWidth, innerHeight], look: { bg: st.backgroundColor, t: of(".t"), b: of(".b") } };
  }, root);
  async function show(name, options, touch) {
    const ctx = await b.newContext({ ...options, storageState: state, deviceScaleFactor: SHOTS ? 2 : 1 });
    const u = await open(`#/slides/p/${encodeURIComponent(deck)}`, ctx);
    const f = await u.at(".sd .stage .sl");
    await until("its four slides", () => f.evaluate(() => document.querySelectorAll(".sd .thumb").length === 4), 60000);
    await u.shot(`${name}-editor`);
    const edited = [];
    for (let i = 0; i < 4; i++) {
      await f.locator(".sd .thumb").nth(i).click();
      edited.push(await slide(f, ".sd"));
    }
    await f.locator(".sd .thumb").first().click();
    const present = f.locator('.os .tools button[title^="Present"]');
    const starts = async () => (await present.scrollIntoViewIfNeeded(), touch ? await present.tap() : await present.click(), await u.at(".sd-show .stage .sl"), await u.p.waitForTimeout(400));
    const hint = () => f.locator(".sd-show .hint").innerText();
    const side = async x => { const s = await f.evaluate(() => [innerWidth, innerHeight]); await f.locator(".sd-show").tap({ position: { x: s[0] * x, y: s[1] / 2 } }); };
    const next = i => (touch ? side(0.8) : i % 2 ? u.p.keyboard.press("ArrowRight") : f.locator(".sd-show").click());
    await starts();
    for (let i = 0; i < 4; i++) {
      const s = await slide(f, ".sd-show");
      const [x, y, w, h] = s.box, [W, H] = s.screen, full = Math.min(W, (H * 16) / 9);
      check(`${name}, slide ${i + 1}: as wide as the screen lets it, 16:9, in the middle`, Math.abs(w - full) < 2 && Math.abs(h - (w * 9) / 16) < 2 && Math.abs(x * 2 + w - W) < 3 && Math.abs(y * 2 + h - H) < 3, s);
      const e = edited[i], near = (a, b) => (!a && !b) || (a && b && Math.abs(a.size - b.size) < 0.002 && a.align === b.align);
      check(`${name}, slide ${i + 1}: its words and look as in the editor`, s.look.bg === e.look.bg && near(s.look.t, e.look.t) && (SLIDES[i].layout === "section" || near(s.look.b, e.look.b)), { shown: s.look, edited: e.look });
      check(`${name}, slide ${i + 1}: the one after the one before`, (await hint()).startsWith(`${i + 1} / 4`) && s.words.includes((SLIDES[i].title ?? "").trim()), [await hint(), s.words]);
      await u.shot(`${name}-${i + 1}`);
      if (i < 3) await next(i);
    }
    await (touch ? side(0.1) : u.p.keyboard.press("ArrowLeft"));
    check(`${name}: back one`, (await hint()).startsWith("3 / 4"), await hint());
    if (touch) check(`${name}: no keys named where there are none`, !/Esc/.test(await hint()), await hint());
    const gone = async what => check(`${name}: ${what}`, await until(what, () => f.evaluate(() => !document.querySelector(".sd-show") && !document.fullscreenElement), 5000, { every: 100 }).catch(() => false));
    await u.p.keyboard.press("Escape");
    await gone("Escape ends it");
    // (The browser's own way out of full screen — its Escape, a phone's Back: the page is told no key.)
    await starts();
    if (await until("full screen", () => f.evaluate(() => !!document.fullscreenElement), 3000, { every: 100 }).catch(() => false)) {
      await f.evaluate(() => document.exitFullscreen());
      await gone("out of full screen, it ends");
    } else check(`${name}: it is full screen`, false);
    await ctx.close();
  }
  // THE BARS: a page longer than the screen scrolls in its own place; the name and the tools stay, the editor fills the app.
  async function bars(name, options) {
    const ctx = await b.newContext({ ...options, storageState: state, deviceScaleFactor: SHOTS ? 2 : 1 });
    for (const [app, ref, ed] of [["docs", doc, ".de .page"], ["sheets", sheet, ".sg"], ["slides", deck, ".sd"]]) {
      const u = await open(`#/${app}/p/${encodeURIComponent(ref)}`, ctx);
      const f = await u.at(`.os ${ed}`);
      if (app === "docs") await until("its text", () => f.evaluate(() => document.querySelector(".de .page").innerText.length > 1000), 60000);
      // ("Opening Sheets…" stands above it for one frame more.)
      await until("nothing above it", () => f.evaluate(() => !document.querySelector(".cw-loading")), 5000, { every: 50 }).catch(() => null);
      const at = () => f.evaluate(() => { const q = s => document.querySelector(s).getBoundingClientRect(); return { top: Math.round(q(".os .name").top), tools: Math.round(q(".os .tools").top), foot: Math.round(q(".os").bottom), h: innerHeight, over: document.body.scrollHeight - document.body.clientHeight, moved: document.querySelector(".os .body").scrollTop }; });
      const was = await at();
      const box = await f.locator(".os .body").boundingBox();
      await u.p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await u.p.mouse.wheel(0, 400);
      await u.p.waitForTimeout(400);
      const now = await at();
      check(`${name}, ${app}: the name and tools stay, the editor ends where the app does`, now.top === was.top && now.top >= 0 && now.tools === was.tools && now.over <= 0 && Math.abs(now.foot - now.h) < 2, { was, now });
      if (app === "docs") check(`${name}, docs: the page itself scrolls`, now.moved > 300, now);
      await u.shot(`${name}-bars-${app}`);
      await u.p.close();
    }
    await ctx.close();
  }
  const computer = { viewport: { width: 1280, height: 860 } };
  const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
  await show("computer", computer);
  await Promise.all([show("computer-dark", { ...computer, colorScheme: "dark" }), show("phone", phone, true)]);
  await show("phone-side-dark", { ...phone, viewport: { width: 844, height: 390 }, colorScheme: "dark" }, true);
  await Promise.all([bars("computer", computer), bars("narrow", { viewport: { width: 390, height: 844 } })]);
  done = true;
} catch (e) {
  check("the probe ran to its end", false, e.message);
}
console.log(`RESULT: ${done && !fails.length ? "PASS" : `FAIL — ${fails.join("; ")}`}`);
await b.close();
process.exit(fails.length ? 1 : 0);
