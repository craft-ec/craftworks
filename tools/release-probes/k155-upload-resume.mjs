// AN UPLOAD CUT OFF, by a refresh and by the browser killed: the same file picked again goes on from the pieces already
// up, on the upload page. What each page sends to its node is counted; `CUT` says at how much of the bar it is cut.
//   node k155-upload-resume.mjs <fresh>          (needs ffmpeg)
import { execFileSync } from "node:child_process";
import { mkdtempSync, statSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register, loginForm } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const CUT = Number(process.env.CUT ?? 45);
const PORT = process.env.PORT_A ?? 17691;
const SECS = process.env.SECS ?? 200;
const PIN = `${fresh}00001`;
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, got === undefined ? "" : JSON.stringify(got)?.slice(0, 700)), ok || fails.push(what));
const dir = mkdtempSync("/tmp/k155-");
const seed = [...fresh].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 1e6, 7);
// Films of their own each run, SECS long at about 1.5 Mbps: small enough to go up as they are, in one version.
const film = (name, n) => (execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `testsrc2=s=640x360:r=24:d=${SECS}`, "-f", "lavfi", "-i", `sine=440:d=${SECS}`, "-vf", `noise=alls=20:allf=t:all_seed=${seed + n}`, "-c:v", "libx264", "-preset", "veryfast", "-b:v", "1500k", "-maxrate", "1500k", "-bufsize", "1500k", "-pix_fmt", "yuv420p", "-c:a", "aac", `${dir}/${name}`]), `${dir}/${name}`);

let b = null;
async function open(label, hash) {
  b ??= await chromium.launch({ headless: true, executablePath: process.env.CHROME, args: ["--autoplay-policy=no-user-gesture-required"] });
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const u = { p, sent: 0, f: p.frameLocator("#app"), ev: (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg) };
  p.on("websocket", ws => ws.on("framesent", e => (u.sent += e.payload.length)));
  await traced(p, label, TRACE);
  await p.goto(`http://127.0.0.1:${PORT}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  return u;
}
const within = (u, sel, ms = 60000) => until(sel, async () => {
  for (const f of u.p.frames()) if (await f.locator(sel).count().catch(() => 0)) return f.locator(sel).first();
}, ms);
const words = async u => (await Promise.all(u.p.frames().map(f => f.evaluate(() => document.querySelector(".cw-up")?.innerText ?? "").catch(() => "")))).join(" ").replace(/\s+/g, " ");
const uploads = u => u.ev(async () => (await app.require("files")).uploads());
const goTo = async (u, hash) => u.ev(h => (location.hash = h), hash);
async function begin(u, path) {
  await goTo(u, "#/video");
  await u.p.waitForTimeout(1000);
  await goTo(u, "#/video/up");
  await (await within(u, ".cw-up input[type=file][name=file]")).setInputFiles(path);
  const go = await within(u, ".cw-up button.go");
  await u.p.waitForTimeout(1500);
  u.sent = 0;
  await go.click();
}
const at = (u, pct) => until(`${pct}% sent`, async () => { const [x] = await uploads(u); return x && x.done * 100 >= pct && say(`cut at ${Math.round(x.done * 100)}%:`, (await words(u)).slice(0, 160)) === undefined; }, 900000, { every: 300 });
const published = async u => (await until("published", async () => /Published/.test(await words(u)), 900000, { every: 200 }), Number(u.sent));
const MB = n => Math.round(n / 1e4) / 100;

const u = await open("A", "#/settings");
if (await u.ev(async () => !!(await (await app.require("auth")).check()))) {
  await u.ev(async () => (await app.require("auth")).logout()).catch(() => {});
  await u.p.reload();
  await pageReady(u.p);
}
await register(u, PIN, { say: () => {} });
say("registered");
// (What a film takes when it is not cut: measured once, `RATE` times its size.)
const RATE = Number(process.env.RATE ?? 2.5);
const need = path => statSync(path).size * RATE;

// A REFRESH.
const one = film("Refreshed.mp4", 2);
await begin(u, one);
await at(u, CUT);
const before = u.sent;
await u.p.reload();
await pageReady(u.p);
await until("the account again", () => u.ev(async () => !!(await (await app.require("space")).account())), 60000).catch(() => {});
let list = await uploads(u);
check("after a refresh the unfinished upload is listed, by the file's name", list.length === 1 && list[0].name === "Refreshed.mp4", list);
await begin(u, one);
const rest = await published(u);
check("... the same file goes on: little is sent twice", before + rest < need(one) * 1.25, { whole: MB(need(one)), before: MB(before), after: MB(rest), twice: `${Math.round(((before + rest) / need(one) - 1) * 100)}%` });

if (!process.env.ONLY) {
// THE BROWSER KILLED.
const two = film("Killed.mp4", 3);
await begin(u, two);
await at(u, CUT);
const was = u.sent;
execFileSync("pkill", ["-9", "-P", String(process.pid)]);
b = null;
const v = await open("A2", "#/settings");
if (!(await v.ev(async () => !!(await (await app.require("auth")).check())))) say("log in", JSON.stringify(await loginForm(v, PIN, (preset, l) => l.at(-1), { ms: 120000 })).slice(0, 200));
await until("the account again", () => v.ev(async () => !!(await (await app.require("space")).account())), 60000);
list = await until("the upload listed", async () => ((list = await uploads(v)), list.length && list), 20000).catch(() => []);
check("after the browser was killed the unfinished upload is listed", list.length === 1 && list[0].name === "Killed.mp4", list);
await begin(v, two);
const last = await published(v);
check("... the same file goes on: little is sent twice", was + last < need(two) * 1.25, { whole: MB(need(two)), before: MB(was), after: MB(last), twice: `${Math.round(((was + last) / need(two) - 1) * 100)}%` });
// (A film's small description file, written again in the background, is listed for a moment.)
check("nothing left unfinished", await until("none listed", async () => (await uploads(v)).length === 0, 30000).then(() => true, () => false), await uploads(v));
}
console.log("RESULT", fails.length ? `FAIL ${fails.length}: ${fails.join("; ")}` : "PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
