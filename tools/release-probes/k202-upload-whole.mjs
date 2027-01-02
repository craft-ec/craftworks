// AN UPLOAD FROM THE FILE PICKED TO THE FILE REPLACED (owner 2027-01-02), nothing that played before taken away:
// the plan is shown before anything is sent; each quality has its line until the last is there; the same film chosen under
// "Upload" is known, and nothing is sent; the line cut while a quality is being added, it goes on by itself;
// one quality made from another film, the other stays; then all of it from that film: the old one plays until the new is as good.
//   node k202-upload-whole.mjs <fresh>      (needs ffmpeg; SHOTS=<dir>; PID_A: the node to stop and start, its process id; CUT=<s>; PHONE=1: A at a phone's width)
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const SECS = process.env.SECS ?? 40;
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, got === undefined ? "" : JSON.stringify(got)?.slice(0, 900)), ok || fails.push(what));
const dir = mkdtempSync("/tmp/k202-");
const seed = [...fresh].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 1e6, 7);
const film = (name, n, ...more) => (execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `testsrc2=s=1280x720:r=24:d=${SECS}`, "-f", "lavfi", "-i", `sine=440:r=48000:d=${SECS}`, "-vf", `noise=alls=20:allf=t:all_seed=${seed + n}`, "-c:v", "libx264", "-preset", "ultrafast", "-b:v", "5M", "-maxrate", "5M", "-bufsize", "5M", "-g", "48", "-pix_fmt", "yuv420p", "-c:a", "ac3", ...more, `${dir}/${name}`]), `${dir}/${name}`);
const [one, two, cut] = [film("One.mkv", 1), film("Two.mkv", 2), film("Cut.mkv", 3, "-t", String(SECS - 8))];
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME, args: ["--autoplay-policy=no-user-gesture-required"] });
async function open(port, label, hash) {
  const p = await (await b.newContext({ ...(process.env.PHONE && label === "A" ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 1000 } }), ...(process.env.AGENT && label === "A" ? { userAgent: process.env.AGENT } : {}), deviceScaleFactor: process.env.SHOTS ? 2 : 1 })).newPage();
  p.on("dialog", d => d.accept().catch(() => {}));
  // (A fresh node's permission prompt — Background, for wake-ups — allowed: it lies over the page.)
  setInterval(() => p.evaluate(() => [...(document.getElementById("__freenet_perm_overlay")?.querySelectorAll("button") ?? [])].find(x => x.innerText.trim() === "Allow")?.click()).catch(() => {}), 2000).unref();
  await traced(p, label, TRACE);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  return { p, f: p.frameLocator("#app"), ev: (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg) };
}
const [A, G] = await Promise.all([open(process.env.PORT_A ?? 17692, "A", "#/settings"), open(process.env.PORT_G ?? 17693, "G", "#/")]);
if (await A.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) {
  await A.ev(async () => (await app.require("auth")).logout()).catch(() => {});
  await A.p.reload();
  await pageReady(A.p);
}
await register(A, `${fresh}1`, { say: () => {} });
const shot = async name => process.env.SHOTS && (await A.p.waitForTimeout(500), A.p.screenshot({ path: `${process.env.SHOTS}/${name}.png` }));
const input = sel => until(sel, async () => { for (const f of A.p.frames()) if (await f.locator(sel).count().catch(() => 0)) return f.locator(sel).first(); }, 60000);
const words = async sel => (await Promise.all(A.p.frames().map(f => f.evaluate(s => document.querySelector(s)?.innerText ?? "", sel).catch(() => "")))).join(" ").replace(/\s+/g, " ").trim();
const says = (sel, re, ms = 60000) => until(`${sel} says ${re}`, async () => re.exec(await words(sel)), ms, { every: 200 }).then(m => m.input.slice(0, 700), async () => `NOT ${re}: ${(await words(sel)).slice(0, 600)}`);
const ok = s => !s.startsWith("NOT");
const goTo = hash => A.ev(h => (location.hash = h), hash);
// What a visitor can watch of it now: its heights, each there, and whether it plays.
const seen = ref => G.ev(async ref => {
  const [items, player, files] = await Promise.all(["items", "video-player", "files"].map(n => app.require(n)));
  const it = await items.get(ref);
  if (!it) return { why: "not found" };
  const m = await player.manifest(it.files[0]);
  const v = document.body.appendChild(Object.assign(document.createElement("video"), { muted: true }));
  let why = "";
  await Promise.race([player.play(v, it.files[0], { onNote: n => (why = n || why) }).catch(e => (why = e.message)), new Promise(r => setTimeout(r, 30000))]);
  v.play().catch(() => {});
  const end = Date.now() + 15000;
  while (!(v.currentTime > 0.5) && Date.now() < end) await new Promise(r => setTimeout(r, 100));
  const at = v.currentTime;
  v.remove();
  return { name: m.name, heights: m.renditions.map(r => r.height), src: m.renditions.map(r => !!r.src), sound: m.renditions.every(r => /mp4a|opus/.test(r.mime)), there: await Promise.all(m.renditions.map(async r => (await files.look(r.ref)).s)), plays: at > 0.5, why };
}, ref).catch(e => ({ why: e.message }));
const whole = s => s?.plays && s.sound && s.there.every(x => x === "whole");
const mine = title => A.ev(async title => {
  const [items, space, kinds] = await Promise.all(["items", "space", "kinds"].map(n => app.require(n)));
  return (await items.list({ by: (await space.account()).id }, "new", kinds.inDomain("video"))).find(x => x.title === title)?.ref;
}, title);

// 1. THE PLAN, then each quality's line.
await goTo("#/studio");
await A.p.waitForTimeout(500);
await goTo("#/studio/up/video");
await (await input(".cw-up input[type=file][name=file]")).setInputFiles(one);
let s = await says(".cw-plan", /360p .*about .*720p .*the film's own picture .*MB/, 60000);
check("the plan, before anything is sent", ok(s) && /Not made: The original file/.test(s), s);
await shot("1-plan");
await (await input(".cw-up input[name=title]")).fill("Long film");
await (await input(".cw-up select[name=audience]")).selectOption("public");
await A.p.waitForTimeout(1000);
await (await input(".cw-up button.go")).click();
s = await says(".cw-up .jobs", /360p .*Being added now: .*720p .*Waiting its turn/, 60000);
check("each quality has its line while it is uploaded", ok(s), s);
await shot("2-uploading");
s = await says(".cw-up .jobs", /360p .*Uploaded.* 720p .*Being added now: /, 240000);
check("published, the page goes on showing the next", ok(s), s);
await shot("3-next");
const ref = await until("the item", () => mine("Long film"), 30000);

// 2. THE LINE CUT while it is added: it goes on by itself.
await goTo(`#/studio/e/${encodeURIComponent(ref)}`);
if (process.env.PID_A) {
  process.kill(Number(process.env.PID_A), "SIGSTOP");
  say("the node stands still");
  await A.p.waitForTimeout(Number(process.env.CUT ?? 40) * 1000);
  await shot("4-silent");
  s = await words(".st .cw-parts");
  check("meanwhile it says the node does not answer", /Being added now: [^·]* · .*Your Freenet node has not answered for \d+ s/.test(s), s);
  process.kill(Number(process.env.PID_A), "SIGCONT");
}
s = await says(".st .cw-parts", /720p .*Available.*/, 20000);
await until("all of it", async () => /^((?!Being added|Waiting its turn|Needs you).)*$/.test(await words(".st .cw-parts")), 300000, { every: 1000 }).catch(() => {});
s = await words(".st .cw-parts");
check("after the line was cut, every quality is there with nothing pressed", !/Being added|Waiting its turn|Needs you/.test(s) && /720p/.test(s), s);
let v;
await until("a visitor", async () => whole((v = await seen(ref))) && v.heights.length === 2, 120000, { every: 3000 }).catch(() => {});
check("a visitor has both, with their sound", whole(v) && v.heights.length === 2, v);

// 3. THE SAME FILM under "Upload".
const tick = async want => { for (const f of A.p.frames()) for (const r of await f.locator(".cw-parts [data-part]").all()) { const t = r.locator("input"); if (await t.isEnabled()) await t.setChecked(want.includes(await r.getAttribute("data-part"))); } };
const picked = ".cw-parts .chose:not([hidden])";
// (Looked through to the end first: a part found hurt is mended from the same file at once, and there is nothing to choose.)
await until("looked at", async () => !/Looking for/.test(await words(".st .cw-parts")), 90000, { every: 1000 }).catch(() => {});
say(`before the same file: ${await words(".st .cw-parts")}`);
await (await input(".st input[type=file][name=again]")).setInputFiles(one);
s = await says(picked, /the same file this was uploaded from, and every part is there already/, 60000);
check("the same film is known, and with nothing missing nothing is sent", ok(s), s);
await shot("5-same");
await (await input(`${picked} button:not(.send)`)).click();

// 4. ONE QUALITY from another cut: said before, and the other stays as it is.
await (await input(".st input[type=file][name=again]")).setInputFiles(cut);
s = await says(picked, /another file/, 60000);
check("every quality is ticked of another film", ok(s) && !/jumps/.test(s), s);
await tick(["avc-360"]);
s = await says(picked, /It is 8 seconds shorter.*720p.*jumps.*Take away what isn't ticked/, 10000);
check("another length is said, with what stays", ok(s), s);
await (await input(picked)).scrollIntoViewIfNeeded();
await shot("6-one-quality");
await (await input(`${picked} .send`)).click();
s = await says(".cw-parts .job", /1 part uploaded/, 240000);
check("the ticked quality is made from it", ok(s), s);
await until("a visitor", async () => whole((v = await seen(ref))) && v.src.join() === "true,false", 60000, { every: 3000 }).catch(() => {});
check("... and the other stays, both playing", whole(v) && v.heights.join() === "360,720" && v.src.join() === "true,false", v);
await shot("7-two-files");

// 5. ANOTHER FILM, all of it: the old one plays until the new one is as good.
await A.p.waitForTimeout(3000);
await (await input(".st input[type=file][name=again]")).setInputFiles(two);
s = await says(picked, /another file/, 60000);
await (await input(`${picked} .send`)).click();
s = await says(".st .jobs", /New file for .*360p .*720p/, 60000);
check("its own list of qualities", ok(s), s);
const during = [];
let went = null;
const t = Date.now();
while (Date.now() - t < 300000) {
  const x = await seen(ref);
  // (A few spare pieces missing, "thin", stops nothing: it plays.)
  during.push(`${x.name} ${x.heights} ${x.plays && x.sound && x.there.every(t => ["whole", "thin"].includes(t)) ? "plays" : `NOT ${JSON.stringify({ plays: x.plays, sound: x.sound, there: x.there, why: x.why })}`}`);
  if (during.length === 2) await shot("8-all-new");
  if (x.name === "Two.mkv") { went = x; break; }
  await A.p.waitForTimeout(1500);
}
check("the old one played in both qualities until the new one had both", went && during.every(d => /360,720 plays$/.test(d)), during);
s = await says(".st .cw-parts", /720p .*Available/, 60000);
check("its page shows the new one's parts", ok(s), s);
// (DOWNLOAD, the best first, as it looks: k203 saves with it.)
await A.ev(async ref => { const items = await app.require("items"); const it = await items.get(ref); location.hash = items.pageOf(it.ref, it.kind); }, ref);
await (await input('.cw-acts button[title="Download"]')).click();
s = await says(".cw-down", /720p .*MB.*360p .*MB/, 30000);
check("Download lists both", ok(s), s);
await shot("9-download");
console.log("RESULT", fails.length ? `FAIL ${fails.length}: ${fails.join("; ")}` : "PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
