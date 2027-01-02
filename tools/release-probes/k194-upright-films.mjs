// UPRIGHT FILMS (`kinds.isShort`, `video-studio` `ladder`): one of 1080×1920 is made in every size by its shorter side, from
// 360×640 up to its own; a plain video that is short and upright is on the Shorts page without being called one, and not
// one that lies; its card there is higher than wide, and in a row of wide ones its picture stands whole. Its page has
// the player at its own shape, what is said about it beside it on a computer and under it on a phone.
//   node k194-upright-films.mjs <fresh>          (needs ffmpeg; SHOTS=<dir>: pictures of it)
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, got === undefined ? "" : JSON.stringify(got)?.slice(0, 700)), ok || fails.push(what));
const dir = mkdtempSync("/tmp/k194-");
// (At a rate too high to be copied as it is: every size is made here.)
const film = (name, size, hue) => (execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `gradients=s=${size}:r=24:d=3:speed=0.02:seed=${hue}:n=4`, "-f", "lavfi", "-i", "sine=440:r=48000:d=3", "-vf", "noise=alls=60:allf=t", "-c:v", "libx264", "-preset", "ultrafast", "-b:v", "24M", "-minrate", "24M", "-bufsize", "24M", "-g", "48", "-pix_fmt", "yuv420p", "-c:a", "aac", `${dir}/${name}`]), `${dir}/${name}`);

const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME, args: ["--autoplay-policy=no-user-gesture-required"] });
async function open(port, label, hash, viewport) {
  const p = await (await b.newContext({ viewport, deviceScaleFactor: process.env.SHOTS ? 2 : 1 })).newPage();
  p.on("dialog", d => d.accept().catch(() => {}));
  await traced(p, label, TRACE);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  return { p, f: p.frameLocator("#app"), ev: (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg) };
}
const shot = (u, name) => process.env.SHOTS && u.p.waitForTimeout(1500).then(() => u.p.screenshot({ path: `${process.env.SHOTS}/${name}.png` }));
const find = (u, sel, ms = 60000) => until(sel, async () => { for (const f of u.p.frames()) if (await f.locator(sel).count().catch(() => 0)) return f; }, ms);
const input = async (u, sel) => (await find(u, sel)).locator(sel).first();
const goTo = (u, hash) => u.ev(h => (location.hash = h), hash);
async function upload(u, path, title, kind) {
  await goTo(u, "#/studio");
  await u.p.waitForTimeout(500);
  await goTo(u, "#/studio/up/video");
  await (await input(u, ".cw-up input[type=file][name=file]")).setInputFiles(path);
  await (await input(u, ".cw-up input[name=title]")).fill(title);
  if (kind) await (await input(u, `.cw-up input[name=kind][value="${kind}"]`)).check({ force: true });
  await (await input(u, ".cw-up select[name=audience]")).selectOption("public");
  await u.p.waitForTimeout(1500);
  await (await input(u, ".cw-up button.go")).click();
}
const now = (u, title) => u.ev(async title => {
  const [items, player, space, kinds] = await Promise.all(["items", "video-player", "space", "kinds"].map(n => app.require(n)));
  const it = (await items.list({ by: (await space.account()).id }, "new", kinds.inDomain("video"))).find(x => x.title === title);
  if (!it) return null;
  const m = await player.manifest(it.files[0]);
  return { ref: it.ref, kind: it.kind, file: [it.files[0].width, it.files[0].height], made: m.renditions.map(r => `${r.width}x${r.height}`), pending: m.pending.length };
}, title);
const whole = (u, title) => until(`${title} all made`, async () => { const x = await now(u, title); return x?.pending === 0 && x; }, 300000, { every: 2000 }).catch(() => now(u, title));
const box = (f, sel) => f.evaluate(s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; }, sel);

const [WIDE, PHONE] = [{ width: 1280, height: 900 }, { width: 390, height: 844 }];
const PORT = process.env.PORT_A ?? 17691;
const A = await open(PORT, "A", "#/settings", WIDE);
if (await A.ev(async () => !!(await (await app.require("auth")).check()))) {
  await A.ev(async () => (await app.require("auth")).logout()).catch(() => {});
  await A.p.reload();
  await pageReady(A.p);
}
await register(A, `${fresh}00001`, { say: () => {} });
say("registered");
const films = [["Harbour at dawn", "1080x1920", null, 3], ["Night market", "720x1280", "short", 11], ["The long road", "1280x720", null, 23]];
for (const [title, size, kind, hue] of films) await upload(A, film(`${title}.mp4`, size, hue), title, kind), await until("posted", () => now(A, title), 180000, { every: 1000 }), say("posted", title);
const [up, short, lying] = [await whole(A, films[0][0]), await whole(A, films[1][0]), await whole(A, films[2][0])];
check("an upright film is made by its shorter side, up to its own size", up?.made.join() === "360x640,480x854,720x1280,1080x1920", up);
check("… and one of 720×1280", short?.made.join() === "360x640,480x854,720x1280", short);
check("one that lies, as before", lying?.made.join() === "640x360,854x480,1280x720", lying);

const tiles = f => f.evaluate(() => [...document.querySelectorAll(".cw-lib .tile")].map(t => { const a = t.querySelector(".art").getBoundingClientRect(); return { name: t.querySelector("b").textContent, upright: a.height > a.width, whole: !!t.querySelector("img.cw-whole") }; }));
for (const [name, vp] of [["computer", WIDE], ["phone", PHONE]]) {
  // (A page of its own: what played on the one before would go on in its small window.)
  const A = await open(PORT, name, "#/video", vp);
  await goTo(A, "#/video/shorts");
  const f = await find(A, ".cw-lib .art.tall img");
  await A.p.waitForTimeout(1500);
  const ts = await tiles(f);
  check(`${name}: the Shorts page has the two upright ones, each higher than wide`, ts.length === 2 && ts.every(t => t.upright && !t.whole), ts);
  await shot(A, `shorts-${name}`);
  await goTo(A, "#/video");
  const g = await find(A, ".cw-lib .line .art.tall img");
  await A.p.waitForTimeout(1500);
  const rows = await g.evaluate(() => [...document.querySelectorAll(".cw-lib .part")].map(s => [s.querySelector("h2")?.textContent, [...s.querySelectorAll(".tile")].map(t => `${t.querySelector("b").textContent}${t.querySelector(".art.tall") ? " tall" : ""}${t.querySelector("img.cw-whole") ? " whole" : ""}`).sort()]));
  check(`${name}: a row of Shorts, and in New their pictures stand whole`, rows.find(r => r[0] === "Shorts")?.[1].join() === "Harbour at dawn tall,Night market tall" && rows.find(r => r[0] === "New")?.[1].includes("The long road") && rows.find(r => r[0] === "New")[1].some(x => / whole$/.test(x)), rows);
  await shot(A, `home-${name}`);
  await goTo(A, "#/discover/video");
  const d = await find(A, ".cw-lib .line .art.tall img").catch(() => null);
  check(`${name}: everyone's home has a row of Shorts too`, !!d && (await d.evaluate(() => [...document.querySelectorAll(".cw-lib .bar h2")].some(x => x.textContent === "Shorts"))));
  await goTo(A, `#/video/p/${up.ref}`);
  const p = await find(A, ".cw-page.upright .start");
  await A.p.waitForTimeout(1000);
  const before = await box(p, ".cw-page .cw-pc");
  await p.locator(".start").click();
  const played = await until("it plays", () => p.evaluate(() => { const v = document.querySelector(".cw-page video"); return v?.currentTime > 1 && [v.videoWidth, v.videoHeight]; }), 60000).catch(e => e.message);
  const [pc, h1] = [await box(p, ".cw-page .cw-pc"), await box(p, ".cw-page h1")];
  const room = await p.evaluate(() => [innerWidth, innerHeight, document.documentElement.scrollWidth]);
  check(`${name}: its player has its shape and stays as it is`, Math.abs(pc.w / pc.h - 9 / 16) < 0.01 && JSON.stringify(pc) === JSON.stringify(before) && pc.h <= room[1] && room[2] <= room[0], { before, pc, h1, room, played });
  check(`${name}: its name is ${name === "phone" ? "under" : "beside"} it`, name === "phone" ? h1.y >= pc.y + pc.h : h1.x >= pc.x + pc.w && h1.y < pc.y + pc.h, { pc, h1 });
  check(`${name}: it plays upright`, played[1] > played[0], played);
  const q = await p.evaluate(() => document.querySelector(".cw-page button.quality")?.textContent);
  check(`${name}: its quality is said by its shorter side`, /(360|480|720|1080)p$/.test(q ?? ""), q);
  await shot(A, `player-${name}`);
  await goTo(A, `#/video/p/${lying.ref}`);
  const l = await find(A, ".cw-page:not(.upright) .start");
  await A.p.waitForTimeout(700);
  const [lp, lh] = [await box(l, ".cw-page .cw-pc"), await box(l, ".cw-page h1")];
  check(`${name}: one that lies has its page as before`, Math.abs(lp.w / lp.h - 16 / 9) < 0.02 && lh.y >= lp.y + lp.h, { lp, lh });
}
await goTo(A, "#/video/all");
const e = await find(A, ".cw-card .thumb img.cw-whole");
await A.p.waitForTimeout(1000);
const all = await e.evaluate(() => [...document.querySelectorAll(".cw-card")].map(c => [c.querySelector(".t").textContent, !!c.querySelector("img.cw-whole")]));
check("Everything: the upright ones whole in their frames", all.length === 3 && all.every(([t, w]) => w === (t !== "The long road")), all);
await shot(A, "everything");
await b.close();
console.log(fails.length ? `RESULT FAIL ${fails.join(" | ")}` : "RESULT PASS");
process.exit(fails.length ? 1 : 0);
