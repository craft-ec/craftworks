// HOW MUCH OF AN UPLOAD IS SENT (owner 2027-01-02: "any upload should also more details of how much was uploaded. not just
// percentage"): "8.1 MB of 30.0 MB" beside the percentage for a video (and which version it is at), a song, a photo, a
// file in Drive and one attached in a chat; in Studio, and in the header's list while a video's rest is added.
//   node k195-how-much-sent.mjs <fresh>          (needs ffmpeg; SHOTS=<dir>: pictures of it; PART=video|media|files: only that,
// so the three can run side by side, each at its own node (PORT_A): one account is open on a node at a time)
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const [fresh] = process.argv.slice(2);
const SHOTS = process.env.SHOTS;
const part = n => !process.env.PART || process.env.PART === n;
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, got === undefined ? "" : JSON.stringify(got)?.slice(0, 500)), ok || fails.push(what));
const dir = mkdtempSync("/tmp/k195-");
const make = (name, ...a) => (execFileSync("ffmpeg", ["-v", "error", "-y", ...a, `${dir}/${name}`]), `${dir}/${name}`);
const seed = [...fresh].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 1e6, 7);
const film = part("video") && make("Harbour.mp4", "-f", "lavfi", "-i", "testsrc2=s=1920x1080:r=24:d=60", "-f", "lavfi", "-i", "sine=440:r=48000:d=60", "-vf", `noise=alls=20:allf=t:all_seed=${seed}`, "-c:v", "libx264", "-preset", "ultrafast", "-b:v", "5M", "-maxrate", "5M", "-bufsize", "5M", "-g", "48", "-pix_fmt", "yuv420p", "-c:a", "aac");
const song = part("media") && make("Song.wav", "-f", "lavfi", "-i", `anoisesrc=r=48000:d=600:seed=${seed}`, "-ac", "2");
const photo = part("media") && make("Photo.png", "-f", "lavfi", "-i", "color=gray:s=2600x2000", "-vf", `noise=alls=100:allf=t:all_seed=${seed}`, "-frames:v", "1");
const plain = `${dir}/Papers.bin`;
writeFileSync(plain, randomBytes(24e6));
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
process.on("uncaughtException", async e => (say("STOPPED", e.message), await p?.screenshot({ path: `/tmp/k195-${process.env.PART ?? "all"}-stopped.png` }).catch(() => {}), process.exit(1)));
const p = await (await b.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 })).newPage();
p.on("dialog", d => d.accept().catch(() => {}));
await traced(p, "A", traceDir(import.meta.url));
await p.goto(`http://127.0.0.1:${process.env.PORT_A ?? 17691}/v1/contract/web/${SITE}/?fresh=${fresh}#/settings`);
await pageReady(p);
const A = { p, f: p.frameLocator("#app"), ev: (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg) };
if (await A.ev(async () => !!(await (await app.require("auth")).check()))) {
  await A.ev(async () => (await app.require("auth")).logout()).catch(() => {});
  await p.reload();
  await pageReady(p);
}
await register(A, `${fresh}00001`, { say: () => {} });
say("registered");
const input = sel => until(sel, async () => { for (const f of p.frames()) if (await f.locator(sel).count().catch(() => 0)) return f.locator(sel).first(); }, 60000);
const AMOUNT = /\d[\d.]* (?:KB|MB|GB) of \d[\d.]* (?:KB|MB|GB)/;
// Everything said in `sel` while `done` is not: each line once.
async function said(sel, done, name, ms = 120000) {
  const all = new Set();
  let shot = false;
  for (const end = Date.now() + ms; Date.now() < end; ) {
    for (const f of p.frames()) for (const t of await f.locator(sel).allInnerTexts().catch(() => [])) all.add(t.replace(/\s+/g, " ").trim());
    if (!shot && SHOTS && [...all].some(t => AMOUNT.test(t) && !/^0 B/.test(t))) (shot = true), await p.screenshot({ path: `${SHOTS}/${name}.png` });
    if (await done([...all])) break;
    await p.waitForTimeout(40);
  }
  return [...all];
}
const go = h => A.ev(h => (location.hash = h), h);
async function publish(type, path, title, wait = false) {
  await go("#/studio");
  await p.waitForTimeout(500);
  await go(`#/studio/up/${type}`);
  await (await input(".cw-up input[type=file][name=file]")).setInputFiles(path);
  const t = await input(".cw-up input[name=title]");
  await t.fill(title);
  await p.waitForTimeout(1500);
  await (await input(".cw-up button.go")).click();
  // (Its line, and that of the part it is at, where its parts are listed.)
  return said('.cw-up .job .line, .cw-up .cw-parts [data-is="busy"]', l => l.some(x => /^Published/.test(x)), `1-${type}`, 240000);
}
const amounts = l => l.filter(t => AMOUNT.test(t));
let l;
if (part("video")) {
l = await publish("video", film, "Harbour");
check("a video: how much, and which version", l.some(t => /making 360p/i.test(t)) && amounts(l).some(t => /uploading 360p · /i.test(t)), amounts(l).slice(0, 3));
const tasks = await (async () => { const all = new Set(); for (let i = 0; i < 150; i++) { for (const t of await A.ev(async () => (await (await app.require("tasks")).list()).filter(t => /Adding/.test(t.what)).map(t => t.where)).catch(() => [])) all.add(t); if ([...all].some(t => AMOUNT.test(t))) break; await p.waitForTimeout(300); } return [...all]; })();
check("the rest of it, in the list of what goes on", tasks.some(t => AMOUNT.test(t)), tasks);
}
// (The amount and the percentage beside it say the same, to a point; "in all": making it is in it too.)
const agree = l => amounts(l).filter(t => !/% in all/.test(t)).every(t => { const [, a, u, b, v, pc] = /([\d.]+) (KB|MB|GB) of ([\d.]+) (KB|MB|GB).*?(\d+)%/.exec(t) ?? []; const k = { KB: 1, MB: 1e3, GB: 1e6 }; return !a || Math.abs((100 * a * k[u]) / (b * k[v]) - pc) <= 3; });
if (part("media")) {
l = await publish("audio", song, "Song");
check("a song", amounts(l).length > 0 && agree(l), amounts(l).slice(0, 6));
l = await publish("image", photo, "Photo");
check("a photo", amounts(l).length > 0 && agree(l), amounts(l).slice(0, 6));
}
if (part("files")) {
await go("#/drive");
await input(".dv .ups");
await (await input("input[type=file][multiple]")).setInputFiles(plain);
await (await input("dialog.dv-who button.go, dialog.dv-who button:has-text('Upload')")).click();
l = await said(".ups div", x => x.some(t => /^Papers\.bin: .*9\d%$/.test(t)), "4-drive", 60000);
check("a file in Drive", l.some(t => /^Papers\.bin: /.test(t) && AMOUNT.test(t)), l.filter(t => /^Papers\.bin: /.test(t)).slice(0, 4));
const sid = await A.ev(async () => (await (await app.require("space")).create("server", "Walkers")).id);
await go(`#/s/${sid}/chat`);
await until("the composer", () => A.f.locator(".cw-room .compose .rich[contenteditable=true]").count(), 60000);
writeFileSync(plain, randomBytes(24e6));
await A.f.locator(".cw-room .compose button.insert").click();
await (await input("dialog.cw-insert input[type=file]")).setInputFiles(plain);
// (Behind the file in Drive, still on its way: "reading" until its own first pieces are sent.)
l = await said(".cw-room .compose", x => x.some(t => /9\d%/.test(t)), "5-chat", 240000);
check("a file attached in a chat", amounts(l).length > 0, amounts(l).slice(0, 3).concat(l.slice(0, 3)));
}
console.log("RESULT", fails.length ? `FAIL ${fails.length}: ${fails.join("; ")}` : "PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
