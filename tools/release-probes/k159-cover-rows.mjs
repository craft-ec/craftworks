// HOME's WIDGETS OF COVERS (onlyabrak, 12-29: "Widget with height 4 only show 1 line for video and audio instead of two
// line"): videos, music, pictures and books, in every width and height a widget can have, on a computer, a narrow window and
// a phone. Its rows fill its height: no whole row is missing, nothing is cut, and 4 high shows two rows of videos, music and pictures.
// Under each cover its name and whose it is, photos too (12-29: "widget photo should show uploader details").
// And with few of them, all are shown. What the feed gives is made up here: twenty of each, with a title of their own.
//   node k159-cover-rows.mjs <fresh> [port]        (one node, one account; about a minute; SHOTS=<dir>: pictures)
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, register } = await import(new URL("./trace.mjs", import.meta.url));
const DIR = traceDir(import.meta.url);
const [fresh = Date.now().toString(36), port = "17691"] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const bad = [], errors = [];
const check = (what, ok, got) => (say(ok ? "ok    " : "FAILED", what, ok || got === undefined ? "" : JSON.stringify(got).slice(0, 600)), ok || bad.push(what));
const KINDS = { video: ["New videos", 3, 3], audio: ["New music and podcasts", 2, 3], image: ["New pictures", 2, 3], book: ["New books", 2, 3] }; // name, least width and height

async function open(label, opts) {
  const p = await (await b.newContext(opts)).newPage();
  await traced(p, label, DIR);
  p.on("pageerror", e => errors.push(`${label}: ${e.message}`));
  const u = { p, f: p.frameLocator("#app"), wait: ms => p.waitForTimeout(ms), columns: 0 };
  u.ev = (g, a) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(g, a);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/#/about`); // (not Home: the feed is changed before it is read)
  await pageReady(p);
  return u;
}
// The feed's answer, `many` of each kind asked for.
const made = (u, many) => u.ev(async many => {
  const [items, kinds] = await Promise.all(["items", "kinds"].map(n => app.require(n)));
  const pic = (w, h, i) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="hsl(${i * 47} 60% 60%)"/></svg>`)}`;
  const me = (await (await app.require("auth")).check.strict()).did; // (a photo's uploader: this account)
  const real = items.feed.strict;
  items.feed.strict = async (src, how) => {
    const app_ = ["video", "audio", "image", "book"].find(a => String(how.kinds) === String(kinds.inDomain(a)));
    if (!app_) return real(src, how);
    const kind = how.kinds[0];
    return Object.assign(Array.from({ length: many }, (_, i) => ({ ref: `made-${kind}-${i}`, kind, title: `Number ${i + 1} with a rather long name`, by: me, at: Date.now() - i * 6e4, meta: app_ === "image" || i % 3 === 0 ? {} : { artist: "Someone", author: "Someone" }, files: [{ preview: pic(320, 180, i) }] })), { state: { s: "present" } });
  };
}, many);
// Home, holding only these: [[id, w, h], …].
const lay = (u, list) => u.ev(async list => {
  const s = await (await app.require("edge")).prefs();
  const v = list.map(([id, w, h]) => `${id}:${w}x${h}`);
  await s.set("home", v);
  await s.set("home-phone", v);
}, list);
// Each widget of covers as drawn: its rows, how full it is, and what one more row would need.
const seen = u => u.ev(() => [...document.querySelectorAll(".cw-widget:has(.covers)")].map(e => {
  const room = e.querySelector(".shows").getBoundingClientRect();
  const all = [...e.querySelectorAll(".cover")];
  const on = all.filter(x => !x.hidden).map(x => x.getBoundingClientRect());
  const least = parseFloat(e.querySelector(".covers").style.getPropertyValue("--least"));
  const pic = all[0].firstChild.getBoundingClientRect();
  const leastTall = least * (pic.height / pic.width) + (on[0].height - pic.height);
  const tops = [...new Set(on.map(r => Math.round(r.top)))];
  return { name: e.querySelector("h2").textContent, w: +e.style.getPropertyValue("--w"), h: +e.style.getPropertyValue("--h"), all: all.length, on: on.length, rows: tops.length, columns: on.filter(r => Math.round(r.top) === tops[0]).length, wide: Math.round(pic.width), least,
    lines: all.every(x => [...x.children].map(c => c.tagName).join() === "SPAN,B,SMALL" && x.querySelector("small").textContent.trim()), tall: Math.round(on[0].height - pic.height),
    could: Math.max(1, Math.floor((room.height + 12.5) / (leastTall + 12))), cut: on.some(r => r.bottom > room.bottom + 1 || r.right > Math.min(room.right, e.getBoundingClientRect().right) + 1), empty: Math.round(room.bottom - Math.max(...on.map(r => r.bottom))) };
}));
async function everySize(u, label, widths) {
  const wrong = [], fours = [], lines = [];
  for (const w of widths) for (const h of [2, 3, 4, 5, 6, 8]) {
    const list = Object.entries(KINDS).filter(([, [, lw, lh]]) => w >= lw && h >= lh).map(([id]) => [id, w, h]);
    if (!list.length) continue;
    await lay(u, list);
    // (Read once it comes into view: each is brought there.)
    for (const [id] of list) await u.f.locator(`.cw-widget[aria-label="${KINDS[id][0]}"]`).scrollIntoViewIfNeeded();
    await u.f.locator(".cw-widget:has(.covers)").nth(list.length - 1).waitFor({ timeout: 20000 });
    await u.wait(350);
    const got = await seen(u);
    if (got.length !== list.length) wrong.push([w, h, "drawn", got.length]);
    for (const g of got) {
      // (As many rows as fit at the least size, unless all twenty are shown in fewer.)
      if (g.cut || (g.rows < g.could && g.on < g.all)) wrong.push(g);
      if (g.h === 4 && /video|music|pictures/.test(g.name)) fours.push(g);
      if (!g.lines || g.tall !== got[0].tall) lines.push(g);
    }
    // (Music and pictures, both square, lie alike.)
    const [a, b] = ["music", "pictures"].map(n => got.find(g => g.name.includes(n)));
    if (a && b && (a.rows !== b.rows || a.columns !== b.columns || a.wide !== b.wide)) lines.push([a, b]);
    if (process.env.SHOTS && h === 4) await u.f.locator(".cw-board").screenshot({ path: `${process.env.SHOTS}/covers-${label}-${w}x${h}.png` });
  }
  check(`${label}: at every size, as many whole rows as fit, nothing cut`, !wrong.length, wrong);
  check(`${label}: a name and whose it is under every cover, music and pictures alike`, !lines.length, lines);
  check(`${label}: 4 high, two rows of videos, of music and of pictures`, fours.length > 0 && fours.every(g => g.rows === 2), fours.map(g => [g.name, g.w, g.rows, g.columns]));
}
try {
  const first = await open("computer", { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
  if (!(await first.ev(async () => !!(await (await app.require("auth")).check.strict())))) await register(first, `${fresh}1`, { called: "Ann", say });
  for (const [label, opts, widths] of [
    ["computer", { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 }, [2, 3, 4, 6, 8, 12]],
    ["narrow window", { viewport: { width: 800, height: 900 } }, [2, 3, 4, 6, 8]],
    ["phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, [2, 3, 4]],
    ["small phone", { viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true }, [2, 4]],
  ]) {
    const u = await open(label, opts);
    await made(u, 20);
    await lay(u, [["video", 8, 4]]);
    await u.ev(() => (location.hash = "#/"));
    await everySize(u, label, widths);
    await u.p.context().close();
  }
  const few = await open("few", { viewport: { width: 1280, height: 900 } });
  await made(few, 3);
  await lay(few, [["video", 8, 4], ["audio", 8, 4], ["book", 12, 4]]);
  await few.ev(() => (location.hash = "#/"));
  await few.f.locator(".cw-widget:has(.covers)").nth(1).waitFor({ timeout: 20000 });
  await few.f.locator('.cw-widget[aria-label="New books"]').scrollIntoViewIfNeeded();
  await few.f.locator(".cw-widget:has(.covers)").nth(2).waitFor({ timeout: 20000 });
  await few.wait(500);
  const three = await seen(few);
  check("three of each: all shown, nothing cut", three.length === 3 && three.every(g => g.on === 3 && !g.cut), three);
  if (process.env.SHOTS) await few.f.locator(".cw-board").screenshot({ path: `${process.env.SHOTS}/covers-few.png` });
  check("no error on any page", !errors.length, errors);
} catch (e) {
  check(`stopped: ${String(e?.message ?? e).split("\n")[0]}`, false);
}
await b.close();
console.log(bad.length ? `RESULT FAIL (${bad.length}): ${bad.join(" | ")}` : "RESULT PASS");
