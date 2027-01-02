// A VIDEO UPLOADED, THE LOWEST QUALITY FIRST (`video-studio`), every version made from the file as it was picked: a 1080p
// film with Dolby Digital sound is published in 360p, with its sound, and its 1080p added behind it, while an update of
// the page waits; the original is stored nowhere. One whose page is loaded again part way stays in 360p, says so in
// Studio, and goes on once the same file is chosen. One whose sound no browser reads (DTS) is refused, and says why.
//   node k191-lowest-first.mjs <fresh>          (needs ffmpeg; SHOTS=<dir>: pictures of it)
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const SECS = process.env.SECS ?? 60;
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, got === undefined ? "" : JSON.stringify(got)?.slice(0, 700)), ok || fails.push(what));
const dir = mkdtempSync("/tmp/k191-");
const seed = [...fresh].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 1e6, 7);
const film = (name, n, ...sound) => (execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `testsrc2=s=1920x1080:r=24:d=${SECS}`, "-f", "lavfi", "-i", `sine=440:r=48000:d=${SECS}`, "-vf", `noise=alls=20:allf=t:all_seed=${seed + n}`, "-c:v", "libx264", "-preset", "ultrafast", "-b:v", "5M", "-maxrate", "5M", "-bufsize", "5M", "-g", "48", "-pix_fmt", "yuv420p", "-ac", "6", ...sound, `${dir}/${name}`]), `${dir}/${name}`);

const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME, args: ["--autoplay-policy=no-user-gesture-required"] });
const dialogs = [];
async function open(port, label, hash) {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 })).newPage();
  p.on("dialog", d => (dialogs.push(d.type()), d.accept().catch(() => {})));
  await traced(p, label, TRACE);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  return { p, f: p.frameLocator("#app"), ev: (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg) };
}
const shot = (u, name) => process.env.SHOTS && u.p.waitForTimeout(700).then(() => u.p.screenshot({ path: `${process.env.SHOTS}/${name}.png` }));
const input = (u, sel) => until(sel, async () => { for (const f of u.p.frames()) if (await f.locator(sel).count().catch(() => 0)) return f.locator(sel).first(); }, 60000);
const words = async (u, sel) => (await Promise.all(u.p.frames().map(f => f.evaluate(s => document.querySelector(s)?.innerText ?? "", sel).catch(() => "")))).join(" ").replace(/\s+/g, " ").trim();
const says = (u, sel, re, ms = 60000) => until(`${sel} says ${re}`, async () => re.exec(await words(u, sel)), ms, { every: 200 }).then(m => m[0], async () => `NOT ${re}: ${(await words(u, sel)).slice(0, 300)}`);
const goTo = (u, hash) => u.ev(h => (location.hash = h), hash);
async function upload(u, path, title) {
  await goTo(u, "#/studio");
  await u.p.waitForTimeout(500);
  await goTo(u, "#/studio/up/video");
  await (await input(u, ".cw-up input[type=file][name=file]")).setInputFiles(path);
  await (await input(u, ".cw-up input[name=title]")).fill(title);
  await (await input(u, ".cw-up select[name=audience]")).selectOption("public");
  await u.p.waitForTimeout(1500);
  await (await input(u, ".cw-up button.go")).click();
}
// The item of that title, as its manifest says it is now.
const now = (u, title) => u.ev(async title => {
  const [items, player, space, kinds] = await Promise.all(["items", "video-player", "space", "kinds"].map(n => app.require(n)));
  const it = (await items.list({ by: (await space.account()).id }, "new", kinds.inDomain("video"))).find(x => x.title === title);
  if (!it) return null;
  const m = await player.manifest(it.files[0]);
  return { ref: it.ref, made: m.renditions.map(r => r.height), sound: m.renditions.map(r => /opus|mp4a/.test(r.mime)), pending: m.pending.length, source: !!m.source, base: !!it.files[0].base };
}, title);
const plays = (u, item) => u.ev(async item => {
  const [items, player] = await Promise.all(["items", "video-player"].map(n => app.require(n)));
  const it = await items.get(item);
  if (!it) return { why: "not found" };
  const v = document.body.appendChild(Object.assign(document.createElement("video"), { muted: true }));
  let why = "";
  const how = await Promise.race([player.play(v, it.files[0], { onNote: n => (why = n || why) }).catch(e => ((why = e.message), null)), new Promise(r => setTimeout(() => r(null), 60000))]);
  v.play().catch(() => {});
  const end = Date.now() + 20000;
  while (v.currentTime < 1.5 && Date.now() < end) await new Promise(r => setTimeout(r, 100));
  const got = { how, why, at: v.currentTime, sound: v.webkitAudioDecodedByteCount, heights: (await player.manifest(it.files[0])).renditions.map(r => r.height) };
  v.remove();
  return got;
}, item).catch(e => ({ why: e.message }));
const whole = (u, title) => until("all made", async () => (await now(u, title))?.pending === 0, 240000, { every: 1000 }).catch(() => {});
const mayUpdate = u => u.ev(async () => (await app.require("drafts")).flush());

const [A, G] = await Promise.all([open(process.env.PORT_A ?? 17691, "A", "#/settings"), open(process.env.PORT_G ?? 17693, "G", "#/")]);
if (await A.ev(async () => !!(await (await app.require("auth")).check()))) {
  await A.ev(async () => (await app.require("auth")).logout()).catch(() => {});
  await A.p.reload();
  await pageReady(A.p);
}
await register(A, `${fresh}00001`, { say: () => {} });
say("registered");

// 1. ITS SOUND IN AC-3.
let t = Date.now();
await upload(A, film("Dolby.mp4", 1, "-c:a", "ac3"), "Dolby");
let said = await says(A, ".cw-up", /Published in 360p\. Adding 1080p: keep this page open/, 240000);
check("published in the lowest quality first", !said.startsWith("NOT"), { said, s: (Date.now() - t) / 1000 });
await shot(A, "1-published-in-360p");
let m = await now(A, "Dolby");
// (Studio goes on showing what is added behind it, in its list and on the film's page, until the last one: owner 2027-01-02.)
await goTo(A, "#/studio");
said = await says(A, ".cw-open", /1 more version to add · .*keep this page open/, 20000);
check("Studio's list shows the version being added", !said.startsWith("NOT"), said);
await shot(A, "1b-list");
await goTo(A, `#/studio/e/${encodeURIComponent(m.ref)}`);
said = await says(A, ".st .cw-parts", /1080p .*Being added now: .*?MB of [\d.]+ MB/, 40000);
check("its page shows each part, and how much of the one it is at is sent", !said.startsWith("NOT"), said);
await shot(A, "1c-parts");
check("... with its sound, the original stored nowhere", m?.made[0] === 360 && m.sound[0] && !m.source, m);
check("an update of the page waits while the rest is made", m.pending ? (await mayUpdate(A)) === false : null, m.pending);
let r;
await until("a visitor plays it", async () => (r = await plays(G, m.ref)).at > 1 && r.sound > 0, 120000, { every: 2000 }).catch(() => {});
check("a visitor sees and hears it", r.at > 1 && r.sound > 0, r);
await whole(A, "Dolby");
m = await now(A, "Dolby");
check("its full quality is added, with its sound", m.made.join() === "360,1080" && m.sound.every(Boolean) && !m.source, { ...m, s: (Date.now() - t) / 1000 });
check("... then an update no longer waits", await until("free", () => mayUpdate(A), 60000).then(() => true, () => false));
await until("the visitor has both", async () => (r = await plays(G, m.ref)).heights?.length === 2 && r.at > 1, 120000, { every: 2000 }).catch(() => {});
check("... and a visitor plays it", r.heights?.length === 2 && r.at > 1 && r.sound > 0, r);

// 2. LOADED AGAIN PART WAY.
const cut = film("Cut.mp4", 2, "-c:a", "aac");
await upload(A, cut, "Cut off");
said = await says(A, ".cw-up", /Published in 360p/, 240000);
dialogs.length = 0;
await A.p.reload();
await pageReady(A.p);
check("the browser asks before the page is left", dialogs.includes("beforeunload"), dialogs);
await until("the account again", () => A.ev(async () => !!(await (await app.require("space")).account())), 60000);
m = await until("its item", () => now(A, "Cut off"), 60000).catch(() => null);
check("cut off, it stays in what was made", m?.made.join() === "360" && m.pending === 1, m);
await A.p.waitForTimeout(12000); // (its background starts 5 s after the page)
check("... nothing is read back or made without its file", (await now(A, "Cut off")).pending === 1 && (await mayUpdate(A)) === true);
await goTo(A, "#/studio");
said = await says(A, ".cw-open", /Cut off.* Needs you: .*1080p (not added yet|was being added in another page)/i, 20000);
check("Studio's list says it needs its person", !said.startsWith("NOT"), said);
await goTo(A, `#/studio/e/${encodeURIComponent(m.ref)}`);
said = await says(A, ".st .cw-parts", /1080p .*Needs you: not added yet\. Choose the same file again/);
check("Studio says so", !said.startsWith("NOT"), said);
await shot(A, "2-choose-again");
await (await input(A, ".st input[type=file][name=again]")).setInputFiles(cut);
said = await says(A, ".st .cw-parts", /Being (added|uploaded) now: .*Keep this page open/, 20000);
check("the same file chosen, it goes on", !said.startsWith("NOT"), said);
await whole(A, "Cut off");
m = await now(A, "Cut off");
check("... to its full quality, the film's own bytes", m.made.join() === "360,1080" && m.base && !m.source, m);

// 3. ITS SOUND NOT READABLE.
await upload(A, film("Dts.mkv", 3, "-c:a", "dca", "-strict", "-2"), "No sound");
said = await says(A, ".cw-up", /The sound of this film is in a format browsers can't read \(DTS\)/, 60000);
check("a film that would be silent is refused, and says why", !said.startsWith("NOT") && !(await now(A, "No sound")), said);
await shot(A, "3-refused");
console.log("RESULT", fails.length ? `FAIL ${fails.length}: ${fails.join("; ")}` : "PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
