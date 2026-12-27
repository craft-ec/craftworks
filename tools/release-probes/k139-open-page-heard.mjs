// K139 AN OPEN PAGE IS NOT TAKEN AS GONE FOR LONG (12-27, live v481: Wren, just logged in by the words, waited 9 minutes
// behind the login build's own reads of the network, one after the other, 60 s each, the page open). A (fy) is in SPACES
// spaces, one of them B's (fx), and logs in on fz by the words: the login build there has much to read, and the device
// is not placed yet. Every other node stops answering, and the page hangs for HANG ms. From when it is back, a tool on
// the node's own socket asks the build one question after another for FOR ms: each wait is the build's own. One may be
// under way (75 s at most); a second must not follow. Before (v481): silent for 300 s of 420 s once, 35 s once.
//   HANG=150000 FOR=420000 node k139-open-page-heard.mjs <fresh>      SPACES=6
import { readFileSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, nodeTrace, pageReady, until, wordsForm, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url), n = (k, d) => Number(process.env[k] ?? d), SPACES = n("SPACES", 6), HANG = n("HANG", 150000), FOR = n("FOR", 420000);
const [fresh] = process.argv.slice(2);
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const others = s => { for (const x of ["fx", "fy", "fw"]) process.kill(Number(readFileSync(`${process.env.PRIVATE_NODES}/${x}/pid`, "utf8")), s); };
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
async function open(port) {
  const p = await (await b.newContext()).newPage();
  await traced(p, String(port), TRACE);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}#/settings`); await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  return { p, port, f: p.frameLocator("#app"), ev: (g, a) => fr().evaluate(g, a) };
}
let worst = 1e9;
try {
  const [a, z] = await Promise.all([open(17692), open(17691)]);
  let words = null;
  const seen = setInterval(async () => { const w = await a.f.locator("form.words-once .shown li").allTextContents().catch(() => []); if (w.length >= 12) words = w.join(" "); }, 200);
  const [did] = await Promise.all([register(a, `${fresh}1`, { say }), register(z, `${fresh}2`, { say })]);
  clearInterval(seen);
  const code = await z.ev(async () => { const s = await (await app.require("space")).create("server", "theirs"); return (await app.require("conversation")).createInvite(s, { uses: 1 }); });
  await a.ev(async c => (await app.require("conversation")).join(c).then(() => null), code);
  await a.ev(async k => { const S = await app.require("space"); for (let i = 0; i < k; i++) await S.create("server", `S${i}`); }, SPACES - 1);
  say("joined, spaces made"); await sleep(60000);
  const l = await open(17693), dlg = l.f.locator(".auth-dialog"), form = dlg.locator("form.words");
  await wordsForm(dlg);
  await form.locator("textarea[name=words]").fill(words);
  for (const k of ["pin", "again"]) await form.locator(`input[name=${k}]`).fill(`${fresh}3`);
  await form.locator("button:not([type])").first().click();
  await until("logged in by the words", () => l.ev(async () => (await (await app.require("space")).account())?.id ?? null).catch(() => null).then(x => x === did), 240000, { every: 300 });
  say("logged in by the words");
  const who = (await l.ev(async () => { const [, fr] = (await app.require("node")).core.frames_who(); return (Array.isArray(fr) ? fr : [fr]).map(x => Array.from(x)); })).map(x => Uint8Array.from(x));
  const ws = new WebSocket("ws://127.0.0.1:17693/v1/contract/command?encodingProtocol=native"); ws.binaryType = "arraybuffer";
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error("the tool's socket")); });
  const ping = () => new Promise(ok => { const t = performance.now(), e = setTimeout(() => ok(FOR), FOR); ws.onmessage = () => { clearTimeout(e); ok(Math.round(performance.now() - t)); }; for (const f of who) ws.send(f); });
  others("SIGSTOP"); say("the other nodes stopped; the page hangs");
  await l.ev(ms => { const end = Date.now() + ms; while (Date.now() < end); }, HANG);
  say("the page is back");
  worst = 0; const waits = [];
  for (const t0 = Date.now(); Date.now() - t0 < FOR; await sleep(200)) { const x = await ping(); worst = Math.max(worst, x); if (x > 2000) waits.push(x), say(`+${Math.round((Date.now() - t0) / 1000)}s waited ${x} ms`); }
  others("SIGCONT");
  await nodeTrace(l, "A-new", TRACE).catch(() => null);
  const total = waits.reduce((x, y) => x + y, 0);
  say(`${waits.length} question(s) waited over 2 s, ${total} ms in all, longest ${worst} ms`);
  worst = total;
} catch (e) { say("ERR", e.message.slice(0, 300)); } finally { try { others("SIGCONT"); } catch {} }
say(`RESULT ${worst < 80000 ? "PASS" : "FAIL"} the build silent ${worst} ms of ${FOR} after its page was back`);
process.exit(0);
