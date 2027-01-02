// SONGS, PHOTOS AND BOOKS under the one Upload of their page in Studio (onlyabrak, 2027-01-02: "work the same for audio?"): a song's
// parts are said by what they are; one made from another file, the rest stays; all from another; a photo and a book from another
// file, and the same one known. Each at the same address, and there for someone at another node.
//   node k205-other-uploads.mjs <fresh>      (ffmpeg; an AAC encoder in the browser, as k190; PORT_A, PORT_G; SHOTS=<dir>)
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, got === undefined ? "" : JSON.stringify(got)?.slice(0, 900)), ok || fails.push(what));
const dir = mkdtempSync("/tmp/k205-");
const seed = [...fresh].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 1e6, 7);
const ff = (...a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a]);
const song = (name, n, secs, ...codec) => (ff("-f", "lavfi", "-i", `anoisesrc=d=${secs}:c=pink:a=0.4:r=44100:seed=${seed + n}`, ...codec, `${dir}/${name}`), `${dir}/${name}`);
const photo = (name, n) => (ff("-f", "lavfi", "-i", "testsrc2=s=1600x1000:d=1", "-vf", `noise=alls=60:all_seed=${seed + n}`, "-frames:v", "1", `${dir}/${name}`), `${dir}/${name}`);
const pdf = (name, words) => {
  const parts = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>", "<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 400]/Contents 4 0 R/Resources<</Font<</F 5 0 R>>>>>>", null, "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"];
  const text = `BT /F 24 Tf 40 200 Td (${words}) Tj ET`;
  parts[3] = `<</Length ${text.length}>>stream\n${text}\nendstream`;
  let out = "%PDF-1.4\n";
  const at = parts.map((p, i) => { const o = out.length; out += `${i + 1} 0 obj${p}endobj\n`; return o; });
  const x = out.length;
  out += `xref\n0 6\n0000000000 65535 f \n${at.map(o => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`;
  return writeFileSync(`${dir}/${name}`, out), `${dir}/${name}`;
};
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
async function open(port, label, hash) {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 1000 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 })).newPage();
  p.on("dialog", d => d.accept().catch(() => {}));
  await traced(p, label, TRACE);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  return { p, f: p.frameLocator("#app"), ev: (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg) };
}
const [A, G] = await Promise.all([open(process.env.PORT_A ?? 17691, "A", "#/settings"), open(process.env.PORT_G ?? 17693, "G", "#/")]);
if (await A.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) {
  await A.ev(async () => (await app.require("auth")).logout()).catch(() => {});
  await A.p.reload();
  await pageReady(A.p);
}
await register(A, `${fresh}00001`, { say: () => {} });
say("registered");
const shot = async n => process.env.SHOTS && (await A.p.waitForTimeout(500), A.p.screenshot({ path: `${process.env.SHOTS}/${n}.png` }));
const input = sel => until(sel, async () => { for (const f of A.p.frames()) if (await f.locator(sel).count().catch(() => 0)) return f.locator(sel).first(); }, 60000);
const words = async sel => (await Promise.all(A.p.frames().map(f => f.evaluate(s => document.querySelector(s)?.innerText ?? "", sel).catch(() => "")))).join(" ").replace(/\s+/g, " ").trim();
const says = (sel, re, ms = 60000) => until(`${sel} says ${re}`, async () => re.exec(await words(sel)), ms, { every: 200 }).then(m => m.input.slice(0, 700), async () => `NOT ${re}: ${(await words(sel)).slice(0, 700)}`);
const ok = s => !s.startsWith("NOT");
const KINDS = { audio: "music", image: null, book: null };
async function upload(path, domain, title, box = null) {
  await A.ev(() => (location.hash = "#/studio"));
  await A.p.waitForTimeout(700);
  await A.ev(d => (location.hash = `#/studio/up/${d}`), domain);
  await (await input(".cw-up input[type=file][name=file]")).setInputFiles(path);
  await (await input(".cw-up input[name=title]")).fill(title);
  await A.p.waitForTimeout(1500);
  if (box) await (await input(box)).check();
  await (await input(".cw-up select[name=audience]")).selectOption("public");
  await A.p.waitForTimeout(700);
  await (await input(".cw-up button.go")).click();
  const ref = await until(`${title} published`, () => A.ev(async ([title, domain]) => {
    const [items, space, kinds] = await Promise.all(["items", "space", "kinds"].map(n => app.require(n)));
    return (await items.list({ by: (await space.account()).id }, "new", kinds.inDomain(domain))).find(x => x.title === title)?.ref;
  }, [title, domain]), 120000, { every: 1000 });
  await A.ev(r => (location.hash = `#/studio/e/${encodeURIComponent(r)}`), ref);
  await until("looked at", async () => /A few pieces/.test(await words(".st .cw-parts")), 60000);
  return ref;
}
const give = async path => (await input(".st input[type=file][name=again]")).setInputFiles(path);
const picked = ".cw-parts .chose:not([hidden])";
const tick = async want => { for (const f of A.p.frames()) for (const r of await f.locator(".cw-parts [data-part]").all()) { const t = r.locator("input"); if (await t.isEnabled()) await t.setChecked(want.includes(await r.getAttribute("data-part"))); } };
const is = (u, ref) => u.ev(async ref => {
  const [items, player, files] = await Promise.all(["items", "video-player", "files"].map(n => app.require(n)));
  const f = (await items.get(ref))?.files[0];
  if (f?.type !== player.MANIFEST) return { name: f?.name, size: f?.size, there: f?.inline ? "whole" : (await files.look(f)).s };
  const m = await player.manifest(f);
  return { name: m.name, parts: m.renditions.map(r => `${r.codec}${Math.round((r.bits ? 0 : r.bitrate) / 1000)}${r.src ? "*" : ""}`).join(), there: (await Promise.all(m.renditions.map(async r => (await files.look(r.ref)).s))).join() };
}, ref).catch(e => ({ why: e.message }));
const elsewhere = async (ref, good) => { let x; await until("elsewhere", async () => good((x = await is(G, ref))), 60000, { every: 2000 }).catch(() => {}); return x; };
let s, x;

// 1. A SONG.
const [evening, morning] = [song("Evening.flac", 1, 30, "-c:a", "flac", "-sample_fmt", "s16"), song("Morning.flac", 2, 20, "-c:a", "flac", "-sample_fmt", "s16")];
const one = await upload(evening, "audio", "Evening", "input[name=lossless]");
s = await words(".st .cw-parts");
check("a song's parts, each by what it is", /AAC 96 kbps .*AAC 192 kbps .*FLAC 16-bit, 44.1 kHz lossless/.test(s) && !/\b(Small|High)\b/.test(s), s);
await shot("1-song");
await give(evening);
s = await says(picked, /the same file this was uploaded from, and every part is there/);
check("the same song is known", ok(s), s);
await give(morning).catch(() => {});
await (await input(`${picked} button:not(.send)`)).click();
await give(morning);
s = await says(picked, /another file/);
await tick(["sound-96000"]);
s = await says(picked, /10 seconds shorter.*AAC 192 kbps.*jumps/, 10000);
check("another song, one quality of it: what stays is said", ok(s), s);
await shot("2-song-another");
await (await input(`${picked} .send`)).click();
s = await says(".st .cw-parts .job", /1 part uploaded/, 90000);
x = await elsewhere(one, x => /aac96\*/.test(x.parts ?? "") && !/gone|part/.test(x.there));
check("… made from it, the others stay", x.parts === "aac96*,aac192,flac0" && x.there === "whole,whole,whole", x);
await give(morning);
s = await says(picked, /another file/);
await tick(["sound-96000", "sound-192000", "lossless"]);
await shot("3-song-all");
await (await input(`${picked} .send`)).click();
x = await elsewhere(one, x => x.name === "Morning.flac");
check("all of it from that song", x.parts === "aac96,aac192,flac0" && x.there === "whole,whole,whole", x);

// 2. A PHOTO, 3. A BOOK: one file each.
for (const [domain, title, first, second] of [["image", "Market", photo("Market.png", 1), photo("Harbour.png", 2)], ["book", "A short book", pdf("One.pdf", `One ${fresh}`), pdf("Two.pdf", `Two and more ${fresh}`)]]) {
  const ref = await upload(first, domain, title);
  const was = await is(A, ref);
  await give(second);
  s = await says(picked, /another file.*It takes the place of what is here/);
  check(`${title}: another file is known`, ok(s), s);
  await shot(`4-${domain}`);
  await (await input(`${picked} .send`)).click();
  x = await elsewhere(ref, x => x.size && x.size !== was.size);
  check(`${title}: the new one is there, at the same address`, x.size !== was.size && x.there === "whole", { was, x });
  await until("its page again", async () => /A few pieces/.test(await words(".st .cw-parts")), 30000).catch(() => {});
  await A.p.waitForTimeout(3000);
  say("as the page says it:", (await words(".st")).slice(0, 400));
}
s = await words(".st");
check("the word Replace is gone", !/replac/i.test(s), s.slice(0, 300));
console.log("RESULT", fails.length ? `FAIL ${fails.length}: ${fails.join("; ")}` : `PASS ${one}`);
await b.close();
process.exit(fails.length ? 1 : 0);
