// A SONG IN SEVERAL QUALITIES (1-02): a FLAC uploaded by the form, offered lossless too; another person, on another node,
// hears it, chooses FLAC and AAC 96 kbps on its cover, and finds the choice kept; the same where pieces can't be fed to the
// browser (an iPhone); a 24-bit one plays; an MP3 has no lossless switch and no more than its source is worth.
//   node k190-song-quality.mjs <fresh>      (needs ffmpeg, and a browser that encodes AAC: Chrome on Linux has no encoder,
//                                           so there the tree published carries @mediabunny/aac-encoder; PIX=<folder>: pictures)
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const [A, B] = [process.env.PORT_A ?? 17691, process.env.PORT_B ?? 17692];
const PIX = process.env.PIX;
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, got === undefined ? "" : JSON.stringify(got)?.slice(0, 400)), ok || fails.push(what));
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME, args: ["--autoplay-policy=no-user-gesture-required"] });

// (What each page showed where it stopped, beside its trace.)
const pages = [];
const stop = async e => {
  for (const u of pages) await u.p.screenshot({ path: `${TRACE}/${u.label}.png` }).catch(() => {});
  say(`RESULT FAIL: stopped: ${e.message}`);
  process.exit(1);
};
process.on("uncaughtException", stop), process.on("unhandledRejection", stop);
async function open(port, label, hash, { phone = false, init = null, c = null } = {}) {
  c ??= await b.newContext(phone ? { viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : { viewport: { width: 1280, height: 860 }, deviceScaleFactor: PIX ? 2 : 1 });
  if (init) await c.addInitScript(init);
  const p = await c.newPage();
  p.setDefaultTimeout(20000);
  await traced(p, label, TRACE);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${Date.now()}${hash}`);
  await pageReady(p);
  const u = { p, c, label, f: p.frameLocator("#app") };
  pages.push(u);
  u.main = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  u.ev = (fn, arg) => u.main().evaluate(fn, arg);
  u.where = (sel, ms = 90000) => until(sel, async () => { for (const f of p.frames()) if (await f.locator(sel).first().isVisible().catch(() => 0)) return f; }, ms, { every: 200 });
  return u;
}
const dir = mkdtempSync("/tmp/k190-");
const seed = [...fresh].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 1e6, 7);
execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "gradients=s=600x600:n=3:d=1", "-frames:v", "1", `${dir}/cover.jpg`]);
const song = (name, rate, ...codec) => execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `anoisesrc=d=60:c=pink:a=0.4:r=${rate}:seed=${seed}`, "-f", "lavfi", "-i", `sine=440:d=60:r=${rate}`, "-i", `${dir}/cover.jpg`, "-filter_complex", "[0][1]amerge=inputs=2[a]", "-map", "[a]", ...(/flac$/.test(name) ? ["-map", "2:v", "-c:v", "copy", "-disposition:v", "attached_pic"] : []), ...codec, "-metadata", `title=${name.replace(/\..*/, "")}`, "-metadata", "artist=The Tests", "-metadata", "album=Qualities", "-t", "60", `${dir}/${name}`]);
song("Evening.flac", 44100, "-c:a", "flac", "-sample_fmt", "s16");
song("Deep.flac", 96000, "-c:a", "flac", "-sample_fmt", "s32");
song("Radio.mp3", 44100, "-b:a", "128k");

// (A node keeps who was logged in there: a run before this one's.)
async function person(u, ...who) {
  if (await u.ev(async () => !!(await (await app.require("auth")).check()))) {
    await u.ev(async () => (await app.require("auth")).logout()).catch(() => {});
    await u.p.reload();
    await pageReady(u.p);
  }
  await register(u, ...who);
}

// UPLOADED by the form.
const a = await open(A, "ann", "#/settings");
await person(a, `${fresh}00001`, { called: "Ann Moe", say: () => {} });
say("registered");
async function upload(name, { lossless }) {
  await a.ev(() => { location.hash = "#/studio"; });
  await a.p.waitForTimeout(1500);
  await a.ev(() => { location.hash = "#/studio/up/audio"; });
  const f = await a.where(".cw-up label.drop");
  await f.locator(".cw-up input[type=file]").first().setInputFiles(`${dir}/${name}`);
  await f.locator(".cw-up input[name=title]").waitFor();
  await until("its tags read", async () => (await f.locator(".cw-up input[name='meta.artist']").inputValue()) === "The Tests", 30000);
  const box = f.locator("input[name=lossless]");
  check(`${name}: ${lossless === null ? "no lossless switch" : "a lossless switch"}`, (await box.isVisible()) === (lossless !== null), await f.locator(".cw-up").innerText().then(t => t.match(/Offer it lossless[^]*?more\./)?.[0]));
  if (lossless) await box.check();
  if (PIX && lossless && name === "Evening.flac") await box.scrollIntoViewIfNeeded(), await a.p.screenshot({ path: `${PIX}/1-upload.png` });
  await f.locator(".cw-up .foot select").first().selectOption("public").catch(() => {});
  await f.locator(".cw-up .go").click();
  const at = Date.now();
  const title = name.replace(/\..*/, "");
  const got = await until(`${name} published`, () => a.ev(async title => {
    const [items, space, player] = [await app.require("items"), await app.require("space"), await app.require("video-player")];
    const me = await space.account();
    const it = (await items.list({ by: me.id }, "new", ["music"])).find(x => x.title === title);
    if (!it?.files?.[0]) return null;
    const m = it.files[0].type === player.MANIFEST ? await player.manifest(it.files[0]) : null;
    return { at: await items.pageOf(it.ref), audience: it.public ?? null, made: m?.renditions.map(r => ({ codec: r.codec, bitrate: r.bitrate, size: r.size, bits: r.bits, rate: r.rate })) ?? null };
  }, title), 300000, { every: 1500 });
  say(name, `published in ${Math.round((Date.now() - at) / 1000)} s`, JSON.stringify(got));
  return got;
}
const evening = await upload("Evening.flac", { lossless: true });
check("a FLAC is made small, high and lossless", evening.made?.map(r => `${r.codec}${r.codec === "aac" ? r.bitrate / 1000 : r.bits}`).join() === "aac96,aac192,flac16", evening.made);
const deep = await upload("Deep.flac", { lossless: true });
check("a 24-bit one keeps its depth and rate", deep.made?.at(-1).bits === 24 && deep.made.at(-1).rate === 96000);
const radio = await upload("Radio.mp3", { lossless: null });
check("an MP3 of 128 kbps is made at 96 and 160", radio.made?.map(r => `${r.codec}${r.bitrate / 1000}`).join() === "aac96,aac160", radio.made);

// HEARD by another person on another node. What the page's <audio> is fed is read off it: its own time and no fault.
const heard = u => u.ev(() => { const x = document.querySelector("body > audio"); return x && { t: x.currentTime, paused: x.paused, err: x.error?.message ?? null, src: x.src.slice(0, 5) }; });
const goesOn = async (u, what, secs = 3) => {
  const t0 = (await until("it plays", async () => { const x = await heard(u); return x && !x.paused && x.t > 0.3 && x; }, 60000)).t;
  await u.p.waitForTimeout(secs * 1000);
  const x = await heard(u);
  check(`${what}: it plays on`, !x.err && x.t - t0 > secs - 1.2, { from: t0, ...x });
};
const word = f => f.locator(".cw-pc button.quality").first().innerText().then(t => t.replace(/\s+/g, " ").trim());
const choose = async (f, name) => { await f.locator(".cw-pc button.quality").first().click(); await f.locator(".cw-pc-menu button", { hasText: name }).first().click(); };
async function listen(u, song) {
  await u.ev(at => { location.hash = at; }, song.at);
  const f = await u.where("button.cover.audio, .cw-pc.audio");
  if (await f.locator("button.cover.audio").first().isVisible()) await f.locator("button.cover.audio").first().click();
  await f.locator(".cw-pc button.quality").first().waitFor();
  return f;
}
const bo = await open(B, "bo", "#/settings");
await person(bo, `${fresh}00002`, { called: "Bo Lind", say: () => {} });
let f = await listen(bo, evening);
await goesOn(bo, "automatic");
check("automatic is High, never Lossless", (await until("said", async () => /^Auto AAC 192 kbps$/.test(await word(f)) && word(f), 15000).catch(() => word(f))) === "Auto AAC 192 kbps", await word(f));
await f.locator(".cw-pc button.quality").first().click();
const menu = await f.locator(".cw-pc-menu").innerText();
check("its menu: Auto, Lossless, High, Small", /Auto[^]*FLAC 16-bit, 44.1 kHz\s*lossless[^]*AAC 192 kbps[^]*AAC 96 kbps/.test(menu) && !/Data saver/.test(menu), menu);
if (PIX) await bo.p.screenshot({ path: `${PIX}/2-menu.png` });
await bo.p.keyboard.press("Escape");
// The whole time while it changes is watched: no silence.
const still = bo.ev(async () => { let worst = 0, last = performance.now(), t = null; for (const end = last + 12000; performance.now() < end; ) { const x = document.querySelector("body > audio"); if (x && x.currentTime !== t) (t = x.currentTime), (last = performance.now()); worst = Math.max(worst, performance.now() - last); await new Promise(r => setTimeout(r, 50)); } return Math.round(worst); });
await choose(f, "FLAC");
check("no silence while it changes (under 400 ms)", (await still) < 400, await still);
check("Lossless is what is said", (await word(f)) === "FLAC 16-bit, 44.1 kHz", await word(f));
await goesOn(bo, "lossless");
await choose(f, "AAC 96 kbps");
await goesOn(bo, "small", 8);
await choose(f, "FLAC");
await bo.ev(() => { document.querySelector("body > audio").currentTime = 42; });
await goesOn(bo, "lossless, from 0:42");
// KEPT for the next song, and for the same person's next visit.
f = await listen(bo, deep);
check("the next song is lossless at once", (await until("said", async () => (await word(f)) === "FLAC 16-bit, 44.1 kHz", 20000).catch(() => null)) !== null, await word(f));
await goesOn(bo, "24-bit, 96 kHz", 20);
f = await listen(bo, radio);
await goesOn(bo, "an MP3's, with Lossless chosen");
check("…is heard in the best it has", /AAC \d+ kbps$/.test(await word(f)), await word(f));
await bo.p.reload();
await pageReady(bo.p);
f = await listen(bo, evening);
check("after a reload it is Lossless still", (await until("said", async () => (await word(f)) === "FLAC 16-bit, 44.1 kHz", 20000).catch(() => null)) !== null, await word(f));
await goesOn(bo, "after a reload");
// ITS LOSSLESS PARTS COME TOO SLOWLY (each after 25 s): it is heard in High meanwhile, and says so.
await bo.ev(async song => {
  const [files, player, items] = [await app.require("files"), await app.require("video-player"), await app.require("items")];
  const it = await items.get(decodeURIComponent(song.split("/p/")[1]));
  const root = (await player.manifest(it.files[0])).renditions.find(r => r.codec === "flac").ref.root;
  const range = files.range;
  files.range = async (ref, ...x) => (ref.root === root && (await new Promise(r => setTimeout(r, 25000))), range(ref, ...x));
}, deep.at);
f = await listen(bo, deep);
await goesOn(bo, "its lossless parts late", 12);
check("…and its button says what is still to come", /^FLAC 16-bit, 44.1 kHz, AAC 192 kbps until it is here$/.test((await f.locator(".cw-pc button.quality").first().getAttribute("title")).replace("Quality: ", "")), await f.locator(".cw-pc button.quality").first().getAttribute("title"));
await bo.p.close();

// The same person's PHONE, which has a choice of its own; and a browser with no MediaSource.
const ph = await open(B, "phone", evening.at, { phone: true });
f = await listen(ph, evening);
await goesOn(ph, "on a phone");
if (PIX) await f.locator(".cw-pc button.quality").first().click(), await ph.p.screenshot({ path: `${PIX}/3-phone.png` });
await ph.p.close();
const ios = await open(B, "ios", evening.at, { phone: true, init: "delete window.MediaSource; delete window.ManagedMediaSource;" });
f = await listen(ios, evening);
await goesOn(ios, "without MediaSource");
await choose(f, "FLAC");
await until("lossless whole", async () => (await word(f)) === "FLAC 16-bit, 44.1 kHz", 30000).catch(() => {});
await goesOn(ios, "without MediaSource, lossless");
await b.close();
say(fails.length ? `RESULT FAIL ${fails.length}: ${fails.join("; ")}` : "RESULT PASS");
process.exit(fails.length ? 1 : 0);
