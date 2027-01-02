// A VIDEO's COVER CHOSEN FROM ITS OWN PICTURES (`cover-picker`): at upload from the file picked, in Studio from the film
// already up, each as sharp as an uploaded one and in the film's shape (a vertical film too); one's own picture still.
// And WHAT WAS LEFT PART WAY taken off "Continue watching" and Home's Continue (`left-off`), and put back.
//   node k193-video-cover.mjs <fresh>          (one node; needs ffmpeg; PHONE=1: a phone's screen; SHOTS=<dir>: pictures of it)
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, got === undefined ? "" : JSON.stringify(got)?.slice(0, 500)), ok || fails.push(what));
const dir = mkdtempSync("/tmp/k193-");
const ff = (...a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a]);
// Its colour goes once round in its length, so a picture says what moment it is of.
const film = (name, w, h, secs) => (ff("-f", "lavfi", "-i", `color=red:s=${w}x${h}:r=10:d=${secs}`, "-f", "lavfi", "-i", `sine=440:r=48000:d=${secs}`, "-vf", `hue=H=2*PI*t/${secs},drawtext=text='${fresh}':fontsize=20:x=4:y=4:fontcolor=white`, "-c:v", "libx264", "-preset", "ultrafast", "-g", "40", "-pix_fmt", "yuv420p", "-c:a", "aac", `${dir}/${name}`), `${dir}/${name}`);
const own = (ff("-f", "lavfi", "-i", "color=white:s=640x360", "-frames:v", "1", `${dir}/own.png`), `${dir}/own.png`);

const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME, args: ["--autoplay-policy=no-user-gesture-required"] });
const p = await (await b.newContext({ ...(process.env.PHONE ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : { viewport: { width: 1280, height: 900 } }), deviceScaleFactor: process.env.SHOTS ? 2 : 1 })).newPage();
p.on("dialog", d => d.accept().catch(() => {}));
await traced(p, "A", TRACE);
await p.goto(`http://127.0.0.1:${process.env.PORT_A ?? 17691}/v1/contract/web/${SITE}/?fresh=${fresh}#/settings`);
await pageReady(p);
const ev = (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg);
const A = { p, f: p.frameLocator("#app"), ev };
const shot = name => process.env.SHOTS && p.waitForTimeout(700).then(() => p.screenshot({ path: `${process.env.SHOTS}/${name}.png` }));
const find = (sel, ms = 60000) => until(sel, async () => { for (const f of p.frames()) if (await f.locator(sel).count().catch(() => 0)) return f.locator(sel); }, ms);
const goTo = hash => ev(h => (location.hash = h), hash);
// The picture of an item: its size and its colour (a hue; null: none, as white is).
const cover = title => ev(async title => {
  const [items, space, kinds] = await Promise.all(["items", "space", "kinds"].map(n => app.require(n)));
  const it = (await items.list({ by: (await space.account()).id }, "new", kinds.inDomain("video"))).find(x => x.title === title);
  if (!it?.files?.[0]?.preview) return it ? { ref: it.ref } : null;
  const i = Object.assign(new Image(), { src: it.files[0].preview });
  await i.decode();
  const c = Object.assign(document.createElement("canvas"), { width: i.width, height: i.height });
  const g = c.getContext("2d");
  g.drawImage(i, 0, 0);
  const [r, gr, bl] = [...g.getImageData(i.width >> 1, i.height >> 1, 1, 1).data].map(x => x / 255);
  const [max, min] = [Math.max(r, gr, bl), Math.min(r, gr, bl)];
  const d = max - min;
  const hue = d < 0.1 ? null : Math.round(60 * (max === r ? ((gr - bl) / d + 6) % 6 : max === gr ? (bl - r) / d + 2 : (r - gr) / d + 4));
  return { ref: it.ref, w: i.width, h: i.height, hue, bytes: it.files[0].preview.length };
}, title);
const near = (hue, want) => hue != null && Math.min(Math.abs(hue - want), 360 - Math.abs(hue - want)) < 25;
async function begin(path, title) {
  await goTo("#/studio");
  await p.waitForTimeout(500);
  await goTo("#/studio/up/video");
  await (await find(".cw-up input[type=file][name=file]")).first().setInputFiles(path);
  await (await find(".cw-up input[name=title]")).first().fill(title);
  await (await find(".cw-up select[name=audience]")).first().selectOption("public");
}
const publish = async title => {
  await (await find(".cw-up button.go")).first().click();
  return until(`${title} published`, async () => (await cover(title))?.ref && cover(title), 120000);
};
if (await ev(async () => !!(await (await app.require("auth")).check()))) {
  await ev(async () => (await app.require("auth")).logout()).catch(() => {});
  await p.reload();
  await pageReady(p);
}
await register(A, `${fresh}00001`, { say: () => {} });
say("registered");

// 1. AT UPLOAD, a long film.
let t = Date.now();
await begin(film("Long.mp4", 320, 180, 660), "Long");
let tiles = await find(".cw-up .cw-covers canvas");
check("the pictures of the file are offered", (await tiles.count()) === 24, { n: await tiles.count(), s: (Date.now() - t) / 1000 });
const first = await (await find(".cw-up .cw-covers button")).first().getAttribute("title");
check("... the one it would have is the first, and chosen", first === "As it is now" && (await (await find('.cw-up .cw-covers button[aria-checked="true"]')).first().getAttribute("title")) === first, first);
await tiles.nth(12).click();
await shot("1-upload");
check("one is chosen", (await (await find('.cw-up .cw-covers button[aria-checked="true"]')).first().getAttribute("title")) === "At 5:30");
let c = await publish("Long");
check("the one chosen is its cover", near(c.hue, 180) && c.w === 320 && c.h === 180, c);
const long = c.ref;

// 2. A VERTICAL one, and a picture of one's own.
await begin(film("Tall.mp4", 180, 320, 20), "Tall");
tiles = await find(".cw-up .cw-covers canvas");
await tiles.nth(10).click();
await shot("2-upload-vertical");
c = await publish("Tall");
check("a vertical film's is vertical", near(c.hue, 180) && c.w === 180 && c.h === 320, c);
await begin(film("Own.mp4", 320, 180, 21), "Own");
tiles = await find(".cw-up .cw-covers canvas");
await tiles.nth(5).click();
await (await find(".cw-up input[type=file][name=cover]")).first().setInputFiles(own);
await until("its own picture", async () => (await (await find('.cw-up .cw-covers button[aria-checked="true"]')).first().getAttribute("title")) === "Your own picture", 15000).catch(() => {});
c = await publish("Own");
check("one's own picture can be uploaded instead", c.hue === null && c.w === 320, c);

// 3. A FILM ALREADY UP.
await goTo(`#/studio/e/${encodeURIComponent(c.ref)}`);
tiles = await find(".cw-mdf .cw-covers canvas");
check("Studio offers the film's pictures", (await tiles.count()) > 5, await tiles.count());
await tiles.nth(3).click();
await shot("3-studio");
await (await find(".cw-mdf button[type=submit]")).first().click();
c = await until("saved", async () => { const x = await cover("Own"); return x.hue !== null && x; }, 60000).catch(() => cover("Own"));
check("the one chosen there is its cover, from the film itself", near(c.hue, 108) && c.w === 320 && c.h === 180, c);

// …and it stays while the film's higher qualities are still added to it (each writes its item again).
const big = `${dir}/Big.mp4`;
ff("-f", "lavfi", "-i", "mandelbrot=s=1920x1080:r=24", "-t", "20", "-vf", `drawtext=text='${fresh}':fontsize=40:x=9:y=9:fontcolor=white`, "-c:v", "libx264", "-preset", "ultrafast", "-b:v", "6M", "-g", "48", "-pix_fmt", "yuv420p", big);
t = Date.now();
await begin(big, "Big");
await find(".cw-up .cw-covers canvas");
say("1080p: its pictures after", (Date.now() - t) / 1000, "s");
await shot("8-upload-film");
c = await publish("Big");
const versions = () => ev(async ref => { const it = await (await app.require("items")).get(ref); const m = await (await app.require("video-player")).manifest(it.files[0]); return { made: m.renditions.map(r => r.height), pending: m.pending.length }; }, c.ref);
const before = await versions();
await goTo(`#/studio/e/${encodeURIComponent(c.ref)}`);
await (await find(".cw-mdf .cw-covers canvas")).nth(7).click();
await (await find(".cw-mdf input[type=file][name=cover]")).first().setInputFiles(own);
await until("its own picture", async () => (await (await find('.cw-mdf .cw-covers button[aria-checked="true"]')).first().getAttribute("title")) === "Your own picture", 15000).catch(() => {});
await (await find(".cw-mdf button[type=submit]")).first().click();
await until("all made", async () => !(await versions()).pending, 120000, { every: 1000 }).catch(() => {});
await p.waitForTimeout(1500);
const white = await cover("Big");
check("a cover chosen while versions are added stays", before.pending > 0 && !(await versions()).pending && white.hue === null && white.bytes < 2000, { before, after: await versions(), cover: white });

// 4. CONTINUE WATCHING.
const left = () => ev(async () => (await (await app.require("now-playing")).recent()).map(x => [x.ref, x.at]));
await ev(async ref => (await (await app.require("edge")).prefs()).set("playing", { [ref]: [300, Date.now(), 660, "video"] }), long);
await goTo("#/discover/video");
const off = await find(".cw-left button.off");
await off.first().hover();
await shot("4-continue");
await off.first().click();
await until("taken off", async () => !(await left()).length, 40000).catch(() => {});
check("taken off Continue watching", !(await left()).length, await left());
await shot("5-removed");
await (await find(".cw-left .gone button")).first().click();
await until("back", async () => (await left()).length, 40000).catch(() => {});
check("... Undo puts it back where it was", (await left())[0]?.[1] === 300, await left());
await goTo("#/");
await (await find('.cw-widget[aria-label="Continue"]')).first().scrollIntoViewIfNeeded(); // (read once it is in view)
const row = await find(".cw-widget .cw-left");
await row.first().scrollIntoViewIfNeeded();
await row.first().hover();
await shot("6-home");
await row.first().locator("button.off").click();
await until("taken off", async () => !(await left()).length, 40000).catch(() => {});
check("taken off Home's Continue", !(await left()).length, await left());
await shot("7-home-removed");
await goTo("#/discover/video");
await p.waitForTimeout(3000);
let n = 0;
for (const f of p.frames()) n += await f.locator(".cw-left").count().catch(() => 0);
check("... and it stays off", n === 0, n);
console.log("RESULT", fails.length ? `FAIL ${fails.length}: ${fails.join("; ")}` : "PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
