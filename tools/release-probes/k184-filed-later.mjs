// WHAT AN OPEN PAGE SAVES IN ORDINARY USE, and whether its own notes last (12-30): MIN minutes of pages opened, a note in `reads` every 50 s
// and in `usage` every 100 s, as counted on a live page. Its large saves are counted. Then a last note, the page closed at once: is it there on
// the next page, and on a second device logged in by the words; is it filed later (LATER=1: waited for, up to 16 min)?
//   node k184-filed-later.mjs <fresh>      (MIN=10)
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, pageReady, until, register, wordsForm } = await import(new URL(process.env.TRACEMOD ?? "./trace.mjs", import.meta.url));
const [fresh] = process.argv.slice(2);
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : JSON.stringify(got)?.slice(0, 500)), ok || fails.push(what));
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const sent = { n: 0, bytes: 0 };
async function user(port) {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await p.addInitScript(() => window === window.top && setInterval(() => [...(document.getElementById("__freenet_perm_overlay")?.querySelectorAll("button") ?? [])].find(x => /^Allow/.test(x.innerText.trim()))?.click(), 500));
  await p.routeWebSocket(/contract\/command/, ws => {
    const s = ws.connectToServer();
    ws.onMessage(m => (m.length > 20000 && ((sent.n += 1), (sent.bytes += m.length)), s.send(m))); // (a new contract: it carries its code)
    s.onMessage(m => ws.send(m));
  });
  const ev = (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg);
  const open = async () => (await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}#/settings`), await pageReady(p));
  await open();
  return { p, f: p.frameLocator("#app"), ev, open };
}
const A = await user(17691);
let words = null;
const cap = setInterval(async () => { if (words) return; const w = await A.f.locator("form.words-once .shown li").allTextContents().catch(() => []); if (w.length >= 12) words = w.join(" "); }, 200);
await register(A, `${fresh}-a1`, { say });
clearInterval(cap);
await A.p.waitForTimeout(90000); // (what an account's making files by itself)
const note = (table, key) => A.ev(async ([t, k]) => void (await (await (await app.require("storage")).table(t)).put(k, JSON.stringify({ at: Date.now() }))), [table, key]);
Object.assign(sent, { n: 0, bytes: 0 });
const t0 = Date.now(), MIN = +(process.env.MIN ?? 10);
const routes = ["home", "chat", "board", "drive", "video", "settings", "blog"];
for (let i = 0; Date.now() - t0 < MIN * 60000; i++) {
  await A.ev(r => (location.hash = `#/${r}`), routes[i % routes.length]);
  await note("reads", `probe-${i}`);
  if (i % 2) await note("usage", `probe-${i}`);
  await A.p.waitForTimeout(Math.max(0, t0 + (i + 1) * 50000 - Date.now()));
}
say(`IN USE: ${sent.n} new contract(s) saved in ${MIN} min, ${(sent.bytes / 1e6).toFixed(1)} MB: ${((sent.n / MIN) * 10).toFixed(0)} per 10 min`);
await note("reads", "the-last");
await A.p.goto("about:blank");
const has = u => u.ev(async () => { const t = await (await app.require("storage")).table("reads"); await t.settled; return t.rows().some(r => r.key === "the-last") && t.rows().filter(r => /^probe-/.test(r.key)).length; });
let t1 = Date.now();
await A.open();
const n = await until("the note on the next page", () => has(A), 60000).catch(() => 0);
check("the page closed at once: every note on the next page", n >= MIN, n);
say(`next page: ${((Date.now() - t1) / 1000).toFixed(1)} s to the notes`);
if (words) {
  t1 = Date.now();
  const B = await user(17693);
  try {
    const d = B.f.locator(".auth-dialog");
    await wordsForm(d);
    await d.locator("form.words textarea[name=words]").fill(words);
    for (const x of ["pin", "again"]) await d.locator(`form.words input[name=${x}]`).fill(`${fresh}-b1`);
    await d.locator("form.words button[type=submit], form.words button:not([type])").first().click();
    const got = await until("the notes on a second device", () => B.ev(async () => { const s = await app.require("storage"); const ts = [await s.table("reads"), ...(await s.siblings())].filter(t => t.app === "reads" || !t.app); await Promise.all(ts.map(t => t.settled)); return ts.some(t => t.rows().some(r => r.key === "the-last")); }), 240000).catch(() => false);
    say(`second device: ${((Date.now() - t1) / 1000).toFixed(1)} s from opening the page to the notes, login included`);
    check("a second device sees them", !!got, got);
    const again = Date.now();
    await B.open();
    await until("its page again", () => B.ev(async () => { const t = await (await app.require("storage")).table("reads"); await t.settled; return true; }), 60000).catch(() => {});
    say(`its page loaded again: ${((Date.now() - again) / 1000).toFixed(1)} s`);
  } catch (e) { check("a second device logs in", false, String(e).slice(0, 300)); }
} else check("(the words were read)", false);
if (process.env.LATER) {
  const root = () => A.ev(async () => (await app.require("storage")).own().then?.(ts => ts.find(t => t.app === "reads").blocksNow().join()));
  const was = await root();
  t1 = Date.now();
  const ok = await until("filed", async () => (await root()) !== was, 960000).catch(() => false);
  check("the next page files them", !!ok, null);
  say(`filed after ${((Date.now() - t1) / 60000).toFixed(1)} min`);
}
say("RESULT", fails.length ? `FAIL ${fails.join("; ")}` : "PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
