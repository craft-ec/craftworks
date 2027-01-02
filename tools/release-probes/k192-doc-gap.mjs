// A DOCUMENT HIT BEFORE THE FIX (1-2): one change was never saved, so all that page made after it can't be shown. A document, a spreadsheet and a presentation
// with one row taken out: a page opened afresh shows what is before it, says after a minute how many changes can't be shown, copies out what was typed in
// them, and the health report counts them without a word of theirs.
//   node k192-doc-gap.mjs <fresh>      (SHOTS=dir; about 2 minutes)
const { chromium } = await import(process.env.PLAYWRIGHT);
import { SITE, traced, traceDir, pageReady, register, until } from "./trace.mjs";
const TRACE = traceDir(import.meta.url), [fresh] = process.argv.slice(2);
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, got === undefined ? "" : JSON.stringify(got)?.slice(0, 300)), ok || fails.push(what));
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const ctx = await b.newContext({ deviceScaleFactor: 2 });
let k = 0;
async function open(hash) {
  const p = await ctx.newPage();
  await traced(p, `a-${k++}`, TRACE);
  await p.goto(`http://127.0.0.1:17691/v1/contract/web/${SITE}/?fresh=${fresh}#/${hash}`);
  await pageReady(p);
  return { p, f: p.frameLocator("#app"), ev: (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg) };
}
const KINDS = {
  doc: { at: "docs", put: (c, ref, i, w) => c.splice(ref, 0, 0, `${w} `), copied: "three \nfour " },
  sheet: { at: "sheets", put: (c, ref, i, w) => c.set(ref, `c:A${i + 1}`, w), copied: "A3: three\nA4: four" },
  deck: { at: "slides", put: (c, ref, i, w) => c.set(ref, "s:one:title", w), copied: "four" },
};
try {
  const A = await open("home");
  await register(A, `${fresh}-k192`, { say });
  await Promise.all(Object.entries(KINDS).map(async ([kind, { at, put, copied }]) => {
    const ref = await A.ev(async ([kind, put]) => {
      const f = (0, eval)(`(${put})`), [c, items, content] = await Promise.all(["codoc", "items", "content"].map(n => app.require(n)));
      const ref = await c.create({ board: null, title: `k192 ${kind}`, audience: "private", kind });
      const it = await items.get(ref), t = await content.table((await items.placeOf(it)).table(`doc-${it.id}`));
      let gone;
      for (const [i, w] of ["one", "two", "three", "four"].entries()) {
        const before = new Set(t.rows().map(r => r.key));
        await f(c, ref, i, w);
        for (let n = 0; n < 300 && (await c.state(ref)).saving.left; n++) await new Promise(r => setTimeout(r, 100));
        if (w === "two") gone = t.rows().find(r => !before.has(r.key)).key;
      }
      await t.putRows([[gone, ""]]);
      return ref;
    }, [kind, String(put)]);
    const P = await open(`${at}/p/${encodeURIComponent(ref)}`);
    const gap = P.p.frames().length && (await until(`${kind}: the notice`, async () => {
      for (const f of P.p.frames()) if (await f.locator(".oa .gap:not([hidden])").count().catch(() => 0)) return f;
      return null;
    }, 120000, { every: 1000 }).catch(() => null));
    check(`${kind}: said that some can't be shown`, !!gap, gap ? await gap.locator(".oa .gap span").textContent() : undefined);
    if (!gap) return;
    if (process.env.SHOTS) await P.p.screenshot({ path: `${process.env.SHOTS}/${kind}.png` }), await P.p.setViewportSize({ width: 390, height: 800 }), await P.p.screenshot({ path: `${process.env.SHOTS}/${kind}-phone.png` });
    // (What is copied: heard in the page's own copy event.)
    for (const f of P.p.frames()) await f.evaluate(() => { const t = navigator.clipboard; if (t) t.writeText = async x => void (window.copied_ = x); document.addEventListener("copy", () => (window.copied_ = document.activeElement?.value ?? String(getSelection())), true); }).catch(() => {});
    await gap.locator(".oa .gap button").click();
    const got = await until(`${kind}: copied`, async () => { for (const f of P.p.frames()) { const c = await f.evaluate(() => window.copied_).catch(() => null); if (c) return c; } return null; }, 10000).catch(() => null);
    check(`${kind}: what was typed is copied`, got === copied, got);
    const faults = await P.ev(() => app.require("health").then(h => h.sent?.()).catch(e => String(e)));
    say(`${kind}: reports`, JSON.stringify(faults)?.slice(0, 300));
    await P.p.close();
  }));
  console.log(fails.length ? `RESULT FAIL: ${fails.length}: ${fails.join("; ")}` : "RESULT PASS");
} catch (e) {
  say("STOPPED:", String(e?.stack ?? e).slice(0, 800));
  console.log("RESULT FAIL: stopped");
} finally {
  await b.close();
}
