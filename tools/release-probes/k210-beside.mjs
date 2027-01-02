// WHO ELSE HAS A DOCUMENT OPEN, AND WHERE IN IT THEY ARE (`presence`, `beside`; 2027-01-02). A shares a document and a presentation with B, an editor of
// them on another node. Each must see the other's mark; A's cursor moved without typing must move on B's page, and where A types B's page must show it
// there, also once B wrote above it; the slide A is on is marked on B's. One who closes it goes from the other's page. Counted: what it writes (words
// while nobody moves, and no tree for them). A PUBLIC one: a visitor sees who types, never who only looks.
//   node k210-beside.mjs <fresh>      (SHOTS=<dir>; ONLY=public, ONLY=kinds: the last part, without the text's; about 4 min)
const { chromium } = await import(process.env.PLAYWRIGHT);
import fs from "node:fs";
import { SITE, traced, traceDir, pageReady, register, until } from "./trace.mjs";
const TRACE = traceDir(import.meta.url), [fresh] = process.argv.slice(2);
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [], ONLY = process.env.ONLY ?? "";
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, got === undefined ? "" : JSON.stringify(got)?.slice(0, 260)), ok || fails.push(what));
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const ctxs = {};
for (const port of [17691, 17693]) ctxs[port] = await b.newContext({ viewport: { width: 1180, height: 760 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 });
let k = 0;
async function open(port, hash) {
  const p = await ctxs[port].newPage();
  const label = `${port}-${k++}`;
  await traced(p, label, TRACE);
  p.on("dialog", d => d.accept().catch(() => {}));
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  const u = { p, f: p.frameLocator("#app"), port, trace: `${TRACE}/${label}.trace` };
  u.ev = (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg);
  u.at = (sel, ms = 120000) => until(sel, async () => { for (const x of p.frames()) if (await x.locator(sel).first().isVisible().catch(() => false)) return x; return null; }, ms, { every: 200 });
  return u;
}
const ROUTE = { doc: "docs", sheet: "sheets", deck: "slides" };
async function editor(port, kind, ref, readOnly = false) {
  const u = await open(port, `#/${ROUTE[kind]}/p/${encodeURIComponent(ref)}`);
  u.app = await u.at(readOnly ? ".os .page" : { doc: ".os .page[contenteditable=true]", sheet: ".os td[data-r]", deck: ".os .strip .thumb" }[kind]);
  return u;
}
const marks = u => u.app.locator(".bs button").evaluateAll(xs => xs.map(x => x.title));
// Where the other's cursor stands on this page: the letters before it, by where it is drawn.
const cursor = u => u.app.evaluate(() => {
  const c = document.querySelector(".bs-over .car");
  if (!c) return null;
  const q = c.getBoundingClientRect(), r = document.caretRangeFromPoint(q.left + 0.5, q.top + q.height / 2);
  if (!r) return "off the screen";
  const line = (r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement).closest("[data-start]");
  const before = document.createRange();
  before.setStart(line, 0), before.setEnd(r.startContainer, r.startOffset);
  return before.toString();
});
async function soon(what, read, ok, ms = 30000) {
  const t0 = Date.now();
  let got = null;
  await until(what, async () => ok((got = await read())), ms, { every: 200 }).catch(() => {});
  check(what, !!ok(got), { got, s: (Date.now() - t0) / 1000 });
}
const shot = (u, name) => process.env.SHOTS && u.p.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
// What this page's log says was written of its `here` table.
const wrote = u => fs.readFileSync(u.trace, "utf8").split("\n").filter(x => / (written: here\b|here: .*tree block\(s\) put)/.test(x));
try {
  const [A, B] = await Promise.all([open(17691, "#/home"), open(17693, "#/home")]);
  // (Logged in there from an earlier run: that account, named as here.)
  for (const [u, called] of [[A, "Ana"], [B, "Ben"]]) {
    const on = await until("the page knows who is logged in", () => u.ev(async () => (await (await app.require("space")).account())?.id ?? "nobody"), 40000).catch(() => "nobody");
    if (on === "nobody") await register(u, `${fresh}-pin-${called}`, { called, say });
    else await u.ev(async handle => (await app.require("directory")).publish({ handle }), called);
  }
  const did = await B.ev(async () => (await app.require("space")).me.strict());
  const refs = await A.ev(async did => {
    const [c, share] = await Promise.all(["codoc", "share"].map(n => app.require(n)));
    const out = {};
    for (const kind of ["doc", "sheet", "deck"]) {
      const ref = await c.create({ board: null, title: { doc: "Trip to Kuching", sheet: "Costs", deck: "Plan" }[kind], audience: "private", kind });
      if (kind === "doc") await c.splice(ref, 0, 0, "Where we stay\nNear the river, two nights.\nWhat we bring\nRain coats and good shoes.");
      if (kind === "sheet") await c.set(ref, "c:A1", "Hotel");
      if (kind === "deck") for (const n of [1, 2, 3]) for (const [a, v] of [["pos", `${n}`], ["layout", "title"], ["title", `Slide ${n}`]]) await c.set(ref, `s:n${n}:${a}`, v);
      out[kind] = (await share.with(ref, [{ did, role: "editor" }])) ?? ref;
    }
    const pub = await c.create({ board: null, title: "For everyone", audience: "public", kind: "doc" });
    await c.splice(pub, 0, 0, "Read by all.");
    return { ...out, pub };
  }, did);
  say("made", refs);
  if (ONLY !== "public" && ONLY !== "kinds") {
  const a = await editor(17691, "doc", refs.doc);
  await a.p.waitForTimeout(5000);
  check("alone: nobody shown", (await marks(a)).length === 0);
  const bb = await editor(17693, "doc", refs.doc);
  await soon("B sees A", () => marks(bb), x => x?.length === 1 && /Ana/.test(x[0]), 90000);
  await soon("A sees B", () => marks(a), x => x?.length === 1 && /Ben/.test(x[0]), 90000);
  const line = (u, n) => u.app.locator(".os .page [data-start]").nth(n);
  await line(a, 1).click();
  await a.p.keyboard.press("End");
  await soon("A's cursor, moved without typing, moves on B's page", () => cursor(bb), x => x === "Near the river, two nights.");
  await line(a, 3).click();
  await a.p.keyboard.press("End");
  await a.p.keyboard.type(" And a map.", { delay: 60 });
  await soon("where A types", () => cursor(bb), x => x === "Rain coats and good shoes. And a map.");
  await shot(bb, "1-doc");
  await line(bb, 0).click();
  await bb.p.keyboard.press("End");
  await bb.p.keyboard.type(" in May", { delay: 60 });
  check("B writes above it: A's cursor stays by its words", (await cursor(bb)) === "Rain coats and good shoes. And a map.", await cursor(bb));
  await soon("and A sees where B wrote", () => cursor(a), x => x === "Where we stay in May");
  await bb.p.waitForTimeout(6000);
  check("A's cursor still there on B's page", (await cursor(bb)) === "Rain coats and good shoes. And a map.", await cursor(bb));
  await line(a, 3).click({ clickCount: 3 });
  await bb.app.locator(".bs-over .sel").first().waitFor({ timeout: 20000 }).catch(() => {});
  check("what A selected is shown", (await bb.app.locator(".bs-over .sel").count()) > 0);
  await shot(bb, "2-doc-selected");
  const n0 = wrote(a).length;
  await a.p.waitForTimeout(65000);
  const w = wrote(a);
  check("65 s with nobody moving: a word or two, and still there", w.length > n0 && w.length - n0 <= 2 && (await marks(a)).length === 1, w.slice(n0));
  check("no tree filed for them", !w.some(x => / here: .*tree block/.test(x)));
  await bb.p.close();
  await soon("B closed it: gone from A's page", () => marks(a), x => x?.length === 0, 130000);
  }
  if (ONLY !== "public") for (const kind of ["deck", "sheet"]) {
    const [x, y] = await Promise.all([editor(17691, kind, refs[kind]), editor(17693, kind, refs[kind])]);
    await soon(`${kind}: B sees A`, () => marks(y), m => m?.length === 1 && /Ana/.test(m[0]), 90000);
    if (kind === "deck") {
      await x.app.locator(".strip .thumb").nth(2).click();
      await soon("the slide A is on is marked on B's", () => y.app.locator(".strip .thumb").evaluateAll(ts => ts.map(t => t.querySelector(".bs-tag")?.textContent ?? "")), m => m && !m[0] && !m[1] && /Ana/.test(m[2]));
    }
    if (kind === "sheet") {
      const cell = u => u.app.locator('.os td[data-r="3"][data-c="2"]').first();
      await cell(x).click();
      // (Where the frame is drawn on B's page, beside the cell it must be on.)
      const off = async () => { const [m, c] = [await y.app.locator(".other").first().boundingBox({ timeout: 500 }), await cell(y).boundingBox({ timeout: 500 })]; return m && c ? [await y.app.locator(".other").first().innerText(), Math.round(m.x - c.x), Math.round(m.y - c.y)] : null; };
      await soon("the cell A is on is marked on B's", () => off().catch(() => null), m => m && /Ana/.test(m[0]) && Math.abs(m[1]) <= 2 && Math.abs(m[2]) <= 2);
    }
    await shot(y, kind);
    await x.p.close(), await y.p.close();
  }
  const [pa, pb] = [await editor(17691, "doc", refs.pub), await editor(17693, "doc", refs.pub, true)];
  await pa.app.locator(".os .page [data-start]").first().click();
  // (It was written a moment ago, or some minutes: shown for GONE after that, and no longer.)
  await soon("public: one who wrote it is no longer shown to a visitor", () => marks(pb), x => x?.length === 0, 110000);
  await pb.p.waitForTimeout(6000);
  check("nor is one who only looks", (await marks(pb)).length === 0, await marks(pb));
  await pa.p.keyboard.press("End");
  await pa.p.keyboard.type(" Soon more.", { delay: 60 });
  await soon("public: one who types is", () => marks(pb), x => x?.length === 1 && /Ana/.test(x[0]), 60000);
  check("the writer is not shown the visitor", (await marks(pa)).length === 0);
  console.log(fails.length ? `RESULT FAIL: ${fails.length}: ${fails.join("; ")}` : "RESULT PASS");
} catch (e) {
  say("STOPPED:", String(e?.stack ?? e).slice(0, 800));
  console.log("RESULT FAIL: stopped");
} finally {
  await b.close();
}
