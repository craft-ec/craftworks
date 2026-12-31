// A CHANGE WHOSE SAVE FAILS, in Docs, Sheets and Slides (12-31). The editor said "All changes saved" as soon as a change was made, before its save was
// answered; a refused one was dropped while the page went on showing it, and everything the same page wrote after it waited for it for ever.
// REFUSED: the login program refuses to sign for a while (as it does over a list its node can't find); then signs again. UNANSWERED: the node itself
// stands still (SIGSTOP). Then the page is loaded again: what the person wrote must be there, and "saved" said only of what is. A second person, an
// editor of the document on another node, must read all of it, and what they write must reach the first.
//   node k190-doc-saves.mjs <fresh>      (KINDS=doc,sheet,deck  SHOTS=<dir>  TWO=1: with the second person, `doc` only; about 1.5 min a kind)
import fs from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT);
import { SITE, traced, traceDir, pageReady, register, until } from "./trace.mjs";
const TRACE = traceDir(import.meta.url), [fresh] = process.argv.slice(2);
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, got === undefined ? "" : JSON.stringify(got)?.slice(0, 260)), ok || fails.push(what));
const nodePid = Number(fs.readFileSync(`${process.env.PRIVATE_NODES}/fx/pid`, "utf8"));
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const ctxs = { 17691: await b.newContext({ viewport: { width: 1280, height: 860 } }), 17693: await b.newContext({ viewport: { width: 1280, height: 860 } }) };
let k = 0, still = false;
async function open(port, hash) {
  const p = await ctxs[port].newPage();
  await traced(p, `${port}-${k++}`, TRACE);
  const u = { p, warned: 0, port };
  p.on("dialog", d => (d.type() === "beforeunload" && (u.warned += 1), d.accept().catch(() => {})));
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  u.f = p.frameLocator("#app");
  u.ev = (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg);
  u.at = (sel, ms = 90000) => until(sel, async () => { for (const x of p.frames()) if (await x.locator(sel).first().isVisible().catch(() => false)) return x; return null; }, ms, { every: 200 });
  return u;
}
const ROUTE = { doc: "docs", sheet: "sheets", deck: "slides" };
const editor = async (port, kind, ref) => {
  const u = await open(port, `#/${ROUTE[kind]}/p/${encodeURIComponent(ref)}`);
  u.app = await u.at(".os .top");
  u.kind = kind;
  await u.at({ doc: ".os .page[contenteditable=true]", sheet: ".os td[data-r]", deck: ".os .stage .t[contenteditable]" }[kind]);
  await u.p.waitForTimeout(1500);
  return u;
};
const status = u => u.app.locator(".os .top").innerText().then(s => /All changes saved|Saving…|Not saved[^\n]*/.exec(s)?.[0] ?? s.replace(/\s+/g, " ").slice(0, 120)).catch(e => String(e.message).slice(0, 80));
// The n-th thing written, as a person does.
const LINES = ["alpha ", "bravo ", "charlie ", "delta ", "echo "];
async function type(u, n, word = LINES[n]) {
  if (u.kind === "doc") {
    await u.app.locator(".os .page[contenteditable=true]").first().click();
    await u.p.keyboard.press("Control+End");
    return u.p.keyboard.type(word, { delay: 20 });
  }
  if (u.kind === "sheet") {
    await u.app.locator(`.os td[data-r="${n + 1}"]`).first().click();
    await u.p.keyboard.type(word.trim(), { delay: 20 });
    return u.p.keyboard.press("Enter");
  }
  await u.app.locator(".os .stage .t[contenteditable]").first().click();
  await u.p.keyboard.press("Control+End");
  await u.p.keyboard.type(word, { delay: 20 });
  await u.app.locator(".os .stage .t[contenteditable]").first().evaluate(e => e.blur());
}
// What is there, by the document itself, in a page that has just read it.
const words = (u, ref) => u.ev(async ref => { const s = await (await app.require("codoc")).state(ref); return `${s.text} ${Object.values(s.cells ?? {}).join(" ")}`; }, ref).then(s => LINES.concat("beta ").map(w => w.trim()).filter(w => s.includes(w)));
// (Read until it is there, half a minute at most: a page just opened may show what its node had a moment before.)
const reads = async (u, ref, want) => {
  const t0 = Date.now();
  let w = [];
  await until("read", async () => (w = await words(u, ref)) && want.every(x => w.includes(x)), 30000, { every: 500 }).catch(() => {});
  return { all: want.every(x => w.includes(x)), w, s: Math.round((Date.now() - t0) / 100) / 10 };
};
const refuse = (u, on) => u.ev(async on => {
  const id = await app.require("identity");
  if (on) (window.k190sign ??= id.sign), (id.sign = async () => ({ refused: "k190: WouldFork { last_seq: 0 }" }));
  else id.sign = window.k190sign;
}, on);
const stop = on => (process.kill(nodePid, on ? "SIGSTOP" : "SIGCONT"), (still = on));
const settledSaid = (u, ms) => until("saved", async () => /All changes saved/.test(await status(u)), ms, { every: 500 }).then(() => true, () => false);
try {
  const H = await open(17691, "#/home");
  await register(H, `${fresh}-k190`, { say });
  const make = kind => H.ev(kind => app.require("codoc").then(async c => {
    const ref = await c.create({ board: null, title: `k190 ${kind}`, audience: "private", kind });
    if (kind === "deck") for (const [a, v] of [["pos", "1"], ["layout", "title"], ["title", "Deck "]]) await c.set(ref, `s:one:${a}`, v);
    return ref;
  }), kind);
  let B = null, bDid = null;
  if (process.env.TWO) {
    B = await open(17693, "#/home");
    await register(B, `${fresh}-k190b`, { say });
    bDid = await B.ev(async () => (await app.require("space")).me.strict());
  }
  for (const kind of (process.env.KINDS ?? "doc,sheet,deck").split(",")) {
    let ref = await make(kind);
    if (B && kind === "doc") {
      ref = (await H.ev(async ([ref, did]) => (await app.require("share")).with(ref, [{ did, role: "editor" }]), [ref, bDid])) ?? ref;
      say("shared with a second person, an editor");
    }
    await H.p.waitForTimeout(3000);
    let u = await editor(17691, kind, ref);
    await type(u, 0);
    check(`${kind}: the first change is said to be saved`, await settledSaid(u, 60000), await status(u));
    await refuse(u, true);
    await type(u, 1);
    await u.p.waitForTimeout(8000);
    let s = await status(u);
    check(`${kind}: refused: not said to be saved`, !/All changes saved/.test(s), s);
    await refuse(u, false);
    await type(u, 2);
    check(`${kind}: signed again: everything saved in the end`, await settledSaid(u, 90000), await status(u));
    await u.p.waitForTimeout(3000);
    await u.p.close({ runBeforeUnload: false });
    u = await editor(17691, kind, ref);
    let r = await reads(u, ref, ["alpha", "bravo", "charlie"]);
    check(`${kind}: after a reload all three are there`, r.all, r);
    if (B && kind === "doc") {
      const E = await editor(17693, kind, ref).catch(e => (say("B:", String(e.message).slice(0, 200)), null));
      const got = E && (await until("B reads all", async () => { const x = await words(E, ref); return x.includes("charlie") && x.includes("bravo") && x; }, 90000).catch(() => null)) ;
      check("doc: the second person reads all three", !!got, E && (await words(E, ref)));
      if (E) {
        await type(E, 0, "beta ");
        check("doc: what the second person wrote is said to be saved", await settledSaid(E, 60000), await status(E));
        const back = await until("A reads B", async () => (await words(u, ref)).includes("beta"), 90000).then(() => true, () => false);
        check("doc: and the first person reads it", back, await words(u, ref));
        await E.p.close();
      }
    }
    // The node stands still while a change is made, then goes on: the change is saved in the end.
    stop(true);
    await type(u, 3);
    await u.p.waitForTimeout(3000);
    const early = await status(u);
    await u.p.waitForTimeout(15000);
    s = await status(u);
    if (process.env.SHOTS) for (const w of [390, 1280]) await u.p.setViewportSize({ width: w, height: 860 }), await u.p.waitForTimeout(700), await u.p.screenshot({ path: `${process.env.SHOTS}/${kind}-${w}.png` });
    check(`${kind}: not answered: not said to be saved`, ![early, s].some(x => /All changes saved/.test(x)), [early, s]);
    stop(false);
    check(`${kind}: the node goes on: everything saved in the end`, await settledSaid(u, 150000), await status(u));
    await u.p.close();
    u = await editor(17691, kind, ref);
    r = await reads(u, ref, ["alpha", "bravo", "charlie", "delta"]);
    check(`${kind}: after a reload that one is there too`, r.all, r);
    // The page closed on a save not answered: the browser asks first.
    stop(true);
    await type(u, 4);
    await u.p.waitForTimeout(3000);
    await u.p.close({ runBeforeUnload: true });
    await new Promise(r => setTimeout(r, 1500));
    check(`${kind}: closing the page on an unanswered save asks first`, u.warned > 0, u.warned);
    if (!u.p.isClosed()) await u.p.close();
    stop(false);
    await new Promise(r => setTimeout(r, 3000));
  }
  console.log(fails.length ? `RESULT FAIL: ${fails.length}: ${fails.join("; ")}` : "RESULT PASS");
} catch (e) {
  say("STOPPED:", String(e?.stack ?? e).slice(0, 800));
  console.log("RESULT FAIL: stopped");
} finally {
  if (still) stop(false);
  await b.close();
}
