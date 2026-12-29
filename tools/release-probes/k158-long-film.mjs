// A LONG FILM (over 300 MB), sent as a person does it: published, or stopped on the way (`CUTS`, in percent: the first by a
// refresh, the next by the browser killed) and gone on with from its draft. EVERY PIECE SENT is known by its bytes, so
// what is sent again is counted, not guessed. Then someone else, at another node, plays it from its start to its end.
//   FILM=<a file> CUTS=55,80 PORT_A=17691 PORT_B=17692 node k158-long-film.mjs <fresh>       (some minutes a film)
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { statSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register, loginForm } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const FILM = process.env.FILM;
const CUTS = (process.env.CUTS ?? "55,80").split(",").filter(Boolean).map(Number);
const [PORT, FAR] = [process.env.PORT_A ?? 17691, process.env.PORT_B ?? 17692];
const PIN = `${fresh}00001`;
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, got === undefined ? "" : JSON.stringify(got)?.slice(0, 900)), ok || fails.push(what));
const MB = n => Math.round(n / 1e4) / 100;

// WHAT IS SENT: a frame of 100 KB or more is a piece; its middle names it.
const seen = new Set();
const count = { all: 0, pieces: 0, twice: 0, again: 0 };
const part = { sent: 0, twice: 0 };
const sentOne = ({ payload }) => {
  const x = Buffer.from(payload);
  count.all += x.length;
  part.sent += x.length;
  if (x.length < 1e5) return;
  const at = x.length >> 1;
  const name = createHash("sha1").update(x.subarray(at, at + 20000)).digest("base64");
  count.pieces++;
  if (seen.has(name)) (count.twice++, (count.again += x.length), (part.twice += x.length));
  seen.add(name);
};
let b = null;
async function open(label, hash, port = PORT) {
  b ??= await chromium.launch({ headless: true, executablePath: process.env.CHROME, args: ["--autoplay-policy=no-user-gesture-required"] });
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  p.on("dialog", d => d.accept().catch(() => {}));
  const u = { p, f: p.frameLocator("#app"), ev: (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg) };
  if (port === PORT) p.on("websocket", ws => ws.on("framesent", sentOne));
  await traced(p, label, TRACE);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  return u;
}
const input = (u, sel) => until(sel, async () => { for (const f of u.p.frames()) if (await f.locator(sel).count().catch(() => 0)) return f.locator(sel).first(); }, 60000);
const words = async (u, sel) => (await Promise.all(u.p.frames().map(f => f.evaluate(s => document.querySelector(s)?.innerText ?? "", sel).catch(() => "")))).join(" ").replace(/\s+/g, " ").trim();
const goTo = (u, hash) => u.ev(h => (location.hash = h), hash);
const home = u => until("the account again", () => u.ev(async () => !!(await (await app.require("space")).account())), 60000);
const drafts = u => u.ev(async () => (await app.require("publishing")).drafts());

let u = await open("A", "#/settings");
if (await u.ev(async () => !!(await (await app.require("auth")).check()))) {
  await u.ev(async () => (await app.require("auth")).logout()).catch(() => {});
  await u.p.reload();
  await pageReady(u.p);
}
await register(u, PIN, { say: () => {} });
say(`registered; the film is ${MB(statSync(FILM).size)} MB`);
part.sent = part.twice = count.all = 0;
await goTo(u, "#/studio/up/video");
await (await input(u, ".cw-up input[type=file][name=file]")).setInputFiles(FILM);
await (await input(u, ".cw-up select[name=audience]")).selectOption("public");
await until("kept", async () => (await drafts(u)).length === 1, 60000);
let t = Date.now();
await (await input(u, ".cw-up button.go")).click();
for (const [i, cut] of CUTS.entries()) {
  let shown = 0;
  await until(`${cut}% sent`, async () => {
    const [x] = (await u.ev(async () => (await app.require("files")).uploads())).filter(x => x.draft);
    if (x && x.done * 100 >= shown + 10) say(`${(shown = Math.floor(x.done * 10) * 10)}% of its pieces stored, ${MB(part.sent)} MB sent`);
    return x && x.done * 100 >= cut;
  }, 1500000, { every: 500 });
  const bar = await words(u, ".cw-up .going");
  if (i === 0) {
    await u.p.reload();
    await pageReady(u.p);
  } else {
    execFileSync("pkill", ["-9", "-P", String(process.pid)]);
    b = null;
    u = await open(`A${i + 1}`, "#/settings");
    if (!(await u.ev(async () => !!(await (await app.require("auth")).check())))) await loginForm(u, PIN, (preset, l) => l.at(-1), { ms: 120000 });
  }
  await home(u);
  const [d] = await drafts(u);
  const past = d.sent * statSync(FILM).size;
  check(`stopped by ${i ? "the browser killed" : "a refresh"}: its draft says how much is sent, past 150 MB`, d.sent * 100 >= cut - 3 && past > 150e6, { sent: d.sent, film: `${MB(past)} MB of it`, bar, up: MB(part.sent), again: MB(part.twice), secs: Math.round((Date.now() - t) / 1000) });
  part.sent = part.twice = 0;
  t = Date.now();
  await goTo(u, `#/studio/up/video/draft/${d.id}`);
  await (await input(u, ".cw-up .anew input[type=file]")).setInputFiles(FILM);
}
await until("published", async () => /Published/.test(await words(u, ".cw-up .going")), 1500000, { every: 500 });
say(`published: this last part ${MB(part.sent)} MB, ${MB(part.twice)} MB of it again, ${Math.round((Date.now() - t) / 1000)} s`);
// (A stop loses what is under way, not yet answered for: six generations of 24 pieces, about 40 MB as sent, whatever the
// film's length. A piece a busy node answers late is sent again too: a few in a hundred.)
check("little is sent twice", count.again < CUTS.length * 42e6 + count.all * 0.05, { sent: MB(count.all), again: MB(count.again), pieces: count.pieces, twice: count.twice, share: `${Math.round((count.again / (count.all - count.again)) * 1000) / 10}%` });
check("no draft left", !(await drafts(u)).length);

// PLAYED TO ITS END by someone else, at 4 times its speed; every frame is counted as it is decoded.
const href = await until("its link", async () => (await Promise.all(u.p.frames().map(f => f.evaluate(() => [...document.querySelectorAll(".cw-up .going a")].map(a => a.getAttribute("href"))).catch(() => [])))).flat().find(h => h?.includes("/p/")), 20000);
const ref = decodeURIComponent(href.split("/p/")[1].split(/[/?]/)[0]);
await u.p.close();
const v = await open("B", "#/settings", FAR);
await v.ev(async ref => {
  const [items, player] = await Promise.all(["items", "video-player"].map(n => app.require(n)));
  const s = (window.k158 = { at: 0, waits: 0, said: null, stalls: [] });
  const it = await items.get(ref);
  const el = Object.assign(document.createElement("video"), { muted: true });
  document.body.append(el);
  el.onwaiting = () => s.waits++;
  el.onerror = () => (s.said = `error ${el.error?.code} ${el.error?.message}`);
  player.play(el, it.files[0], { onNote: n => n && (s.said = n) }).catch(e => (s.said = e.message));
  el.play().catch(() => {});
  setInterval(() => ((el.playbackRate = 4), Object.assign(s, { at: el.currentTime, all: el.duration, ended: el.ended, size: `${el.videoWidth}x${el.videoHeight}`, frames: el.getVideoPlaybackQuality().totalVideoFrames }), el.paused && !el.ended && el.play().catch(() => {})), 250);
}, ref);
const from = Date.now();
await until("played to its end", () => v.ev(() => window.k158.ended), 600000, { every: 1000 }).catch(() => {});
const r = await v.ev(() => window.k158);
check("it plays from its start to its end, at another node", !!r.ended && r.all - r.at < 0.5 && r.frames > 0, { ...r, secs: Math.round((Date.now() - from) / 1000) });
console.log("RESULT", fails.length ? `FAIL ${fails.length}: ${fails.join("; ")}` : "PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
