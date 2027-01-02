// A WHOLE FILM PAST 2 GB UPLOADED FROM STUDIO (`video-studio`, `video-copy`, `files`): published in its lowest quality,
// its full quality added behind it, each with sound; someone at another node plays it from start to end. The browser's
// memory is watched (a page that runs out of it is loaded again by the browser, and its picked file is gone).
//   node k192-long-upload.mjs <fresh> <film>      (ITEM=<its address>: played only, uploaded before)
// (A 2.3 GB film is some 14,000 pieces, and a 1.0.0 node keeps 8,192 items nobody follows: four nodes, each of which gets
// every piece, lose a part of it. Ten nodes, no bandwidth cap, and 12 GB of hosting each.)
import { execFileSync } from "node:child_process";
import { mkdtempSync, statSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh, path] = process.argv.slice(2);
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, got === undefined ? "" : JSON.stringify(got)?.slice(0, 900)), ok || fails.push(what));
// (Every process of that browser: a tab's names no profile.)
const tree = prof => {
  const ps = execFileSync("ps", ["-eo", "pid,ppid,rss,args"], { maxBuffer: 1 << 26 }).toString().split("\n").slice(1).map(l => l.trim().split(/\s+/));
  const of = new Set(ps.filter(x => x.join(" ").includes(prof)).map(x => x[0]));
  for (let n = 0; n !== of.size; ) { n = of.size; for (const x of ps) if (of.has(x[1])) of.add(x[0]); }
  return ps.filter(x => of.has(x[0])).map(x => x[2] / 1024);
};
// (A profile on disk: one without it keeps every Blob in memory, and holds no film of this size.)
const all = [];
async function open(port, label, hash) {
  const prof = mkdtempSync(`/tmp/k192-${label}-`);
  const c = await chromium.launchPersistentContext(prof, { headless: true, executablePath: process.env.CHROME, viewport: { width: 1280, height: 900 }, args: ["--autoplay-policy=no-user-gesture-required"] });
  all.push(c);
  const p = await c.newPage();
  await traced(p, label, TRACE);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  const loads = { n: 0 };
  p.on("framenavigated", f => f === p.mainFrame() && loads.n++);
  p.on("crash", () => (say("CRASHED", label), fails.push(`${label} crashed`)));
  const mb = () => Math.round(tree(prof).reduce((n, x) => n + x, 0));
  return { p, loads, mb, f: p.frameLocator("#app"), ev: (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg) };
}
const input = (u, sel) => until(sel, async () => { for (const f of u.p.frames()) if (await f.locator(sel).count().catch(() => 0)) return f.locator(sel).first(); }, 60000);
const words = async (u, sel) => (await Promise.all(u.p.frames().map(f => f.evaluate(s => document.querySelector(s)?.innerText ?? "", sel).catch(() => "")))).join(" ").replace(/\s+/g, " ").trim();
const now = (u, title) => u.ev(async title => {
  const [items, player, space, kinds] = await Promise.all(["items", "video-player", "space", "kinds"].map(n => app.require(n)));
  const it = (await items.list({ by: (await space.account()).id }, "new", kinds.inDomain("video"))).find(x => x.title === title);
  if (!it) return null;
  const m = await player.manifest(it.files[0]);
  return { ref: it.ref, made: m.renditions.map(r => `${r.codec} ${r.height}`), mb: m.renditions.map(r => Math.round(r.ref?.size / 1e6)), sound: m.renditions.map(r => /opus|mp4a/.test(r.mime)), pending: m.pending.length, source: !!m.source };
}, title);

let m = { ref: process.env.ITEM };
if (!m.ref) {
const title = "A long film";
const A = await open(process.env.PORT_A ?? 17691, "A", "#/settings");
// (Someone still logged in on the node, from a run before: out first.)
if (await A.ev(async () => !!(await (await app.require("auth")).check()))) {
  await A.ev(async () => (await app.require("auth")).logout()).catch(() => {});
  await A.p.reload();
  await pageReady(A.p);
}
await register(A, `${fresh}00001`, { say: () => {} });
say("registered", `${statSync(path).size} bytes`);
const t0 = Date.now(), mins = () => Math.round((Date.now() - t0) / 6000) / 10;
await A.ev(() => (location.hash = "#/studio/up/video"));
await (await input(A, ".cw-up input[type=file][name=file]")).setInputFiles(path);
await (await input(A, ".cw-up input[name=title]")).fill(title);
await (await input(A, ".cw-up select[name=audience]")).selectOption("public");
await A.p.waitForTimeout(1500);
await (await input(A, ".cw-up button.go")).click();
let most = 0, last = "";
const loaded = A.loads.n;
const follow = async () => {
  const mb = A.mb();
  most = Math.max(most, mb);
  const said = (await words(A, ".cw-up")).slice(-160);
  if (said !== last) say(`${mins()} min`, `${mb} MB`, (last = said));
  return said;
};
// 1. IN ITS LOWEST QUALITY FIRST.
await until("published", async () => /Published in \d+p|can't|not published|failed/i.test(await follow()), 3 * 3600e3, { every: 5000 });
m = await now(A, title);
check("published in its lowest quality, with sound", m?.made.join() === "avc 360" && m.sound.every(Boolean) && m.pending > 0, { ...m, min: mins() });
// 2. ITS FULL QUALITY BEHIND IT.
for (let i = 0; ; i++) {
  await follow();
  if (i % 6 === 0) {
    m = await now(A, title).catch(() => m);
    const tasks = await A.ev(async () => (await app.require("tasks")).list?.()?.map?.(t => `${t.what}: ${t.step ?? ""} ${Math.round((t.p ?? 0) * 100)}%`).join("; ")).catch(() => "");
    say(`${mins()} min`, `${A.mb()} MB`, JSON.stringify(m?.made), tasks ?? "");
    if (m?.pending === 0 || mins() > 240) break;
  }
  await A.p.waitForTimeout(10000);
}
check("its full quality added, with sound, the original stored nowhere", m.pending === 0 && m.made.length > 1 && m.sound.every(Boolean) && !m.source, { ...m, min: mins() });
// (Chrome keeps up to 2 GB of Blobs in its own process before they go to disk; the tab itself is 1.3 GB at most.)
check("the page was never loaded again, its memory bounded", A.loads.n === loaded && most < 4500, { loads: A.loads.n - loaded, mostMB: most });
}

// 3. SOMEONE ELSE PLAYS IT, TO THE END.
const G = await open(process.env.PORT_G ?? 17693, "G", "#/");
const played = await G.ev(async item => {
  const [items, player] = await Promise.all(["items", "video-player"].map(n => app.require(n)));
  const until = async (f, ms) => { for (const end = Date.now() + ms; Date.now() < end; ) { const x = await f(); if (x) return x; await new Promise(r => setTimeout(r, 200)); } return null; };
  const it = await until(() => items.get(item).catch(() => null), 120000);
  if (!it) return { why: "not found" };
  const v = document.body.appendChild(Object.assign(document.createElement("video"), { muted: true }));
  window.__v = v, window.__notes = [];
  await player.play(v, it.files[0], { onNote: n => n && __notes.push(n) });
  const got = [];
  for (const t of [0, 0.25, 0.65, 0.97].map(x => Math.floor(x * it.files[0].duration))) {
    const s = performance.now();
    v.currentTime = t;
    v.play().catch(() => {});
    const sound = v.webkitAudioDecodedByteCount;
    const ok = await until(() => v.currentTime > t + 3 && v.currentTime < t + 15, 60000);
    got.push({ t, ok: !!ok, s: Math.round((performance.now() - s) / 100) / 10, sound: v.webkitAudioDecodedByteCount > sound, size: `${v.videoWidth}x${v.videoHeight}` });
  }
  return { got, length: v.duration };
}, m.ref);
check("another person plays it at the start and at three places sought, and hears it", played.got?.every(x => x.ok && x.sound), played);
await G.ev(() => { __v.currentTime = 0; __v.playbackRate = 16; __v.play(); __v.onended = () => (window.__ended = true); });
let at = -1, still = 0, end = null, n = 0;
while (!(end = await G.ev(() => window.__ended ?? false)) && still < 24) {
  // (Its speed set again each time: loading anew puts it back to one.)
  const t = await G.ev(() => ((__v.playbackRate = 16), __v.paused && !window.__ended && __v.play().catch(() => {}), __v.currentTime));
  still = t > at ? 0 : still + 1;
  if (still === 4 || n++ % 6 === 0) say(still ? "stands still at" : "at", Math.round(t), "s");
  at = t;
  await G.p.waitForTimeout(5000);
}
check("... and from start to end without a stop for good", end, await G.ev(() => ({ at: __v.currentTime, length: __v.duration, error: __v.error?.message, notes: __notes.slice(-4), sizes: `${__v.videoWidth}x${__v.videoHeight}` })));
console.log("RESULT", fails.length ? `FAIL ${fails.length}: ${fails.join("; ")}` : "PASS");
for (const c of all) await c.close();
process.exit(fails.length ? 1 : 0);
