// THE CONNECTION TO THE NODE GONE while a film goes up (owner 2027-01-02: a laptop lost its internet, its node is behind an ssh
// tunnel): nothing passes for a minute, then the tunnel is closed and refuses, <s> in all. The upload goes on by itself after.
//   node k200-line-gone.mjs <fresh> [s, default 600]     (needs ffmpeg; PORT_A)
import net from "node:net";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const [fresh, gone = "600"] = process.argv.slice(2);
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, got === undefined ? "" : JSON.stringify(got)?.slice(0, 600)), ok || fails.push(what));
const dir = mkdtempSync("/tmp/k199-");
const made = (name, hz) => (execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=1280x720:r=24:d=60", "-f", "lavfi", "-i", `sine=${hz}:r=48000:d=60`, "-c:v", "libx264", "-preset", "ultrafast", "-b:v", "6M", "-g", "48", "-pix_fmt", "yuv420p", "-metadata", `comment=${fresh}`, "-c:a", "aac", `${dir}/${name}.mp4`]), `${dir}/${name}.mp4`);
const film = made("Harbour", 440);
// THE LINE: everything between the page and its node goes through here.
let line = "open";
const ends = new Set();
const PORT = Number(process.env.LINE ?? 17792);
net.createServer(c => {
  if (line === "closed") return c.destroy();
  const s = net.connect(Number(process.env.PORT_A ?? 17692), "127.0.0.1");
  const on = (from, to) => { from.on("data", d => (line === "open" && from.last !== "lost" ? to.write(d) || (from.pause(), to.once("drain", () => from.resume())) : (from.last = to.last = "lost"))); from.on("close", () => (ends.delete(from), to.destroy())); from.on("error", () => to.destroy()); ends.add(from); };
  on(c, s), on(s, c);
}).listen(PORT, "127.0.0.1");
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
p.on("dialog", d => d.accept().catch(() => {}));
await traced(p, "A", traceDir(import.meta.url));
await p.goto(`http://127.0.0.1:${PORT}/v1/contract/web/${SITE}/?fresh=${fresh}#/settings`);
await pageReady(p);
const ev = (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg);
if (await ev(async () => !!(await (await app.require("auth")).check()))) {
  await ev(async () => (await app.require("auth")).logout()).catch(() => {});
  await p.reload();
  await pageReady(p);
}
await register({ p, f: p.frameLocator("#app"), ev }, `${fresh}00001`, { say: () => {} });
const input = sel => until(sel, async () => { for (const f of p.frames()) if (await f.locator(sel).count().catch(() => 0)) return f.locator(sel).first(); }, 60000);
await ev(() => (location.hash = "#/studio"));
await p.waitForTimeout(500);
await ev(() => (location.hash = "#/studio/up/video"));
await (await input(".cw-up input[type=file][name=file]")).setInputFiles(film);
await (await input(".cw-up input[name=title]")).fill("Harbour");
await p.waitForTimeout(1500);
await (await input(".cw-up button.go")).click();
// (Its line, and that of the part it is at, once its parts are listed.)
const words = async () => { for (const f of p.frames()) { const got = await f.evaluate(() => [...document.querySelectorAll('.cw-up .job .line, .cw-up .cw-parts [data-is="busy"]')].map(x => x.innerText).join(" ")).catch(() => ""); if (got.trim()) return got.replace(/\s+/g, " ").trim(); } return ""; };
const all = [];
const t0 = Date.now();
const see = async (re, ms) => { for (const end = Date.now() + ms; Date.now() < end; await p.waitForTimeout(250)) { const t = await words(); if (t && t.replace(/\d+/g, "#") !== all.at(-1)?.[1].replace(/\d+/g, "#")) all.push([Math.round((Date.now() - t0) / 1000), t]); if (re.test(t)) return t; } return null; };
await see(/uploading .*[1-9]\d* (KB|MB|B) of/i, 90000);
say("the line is gone:", await words());
line = "silent";
await see(/^Published|never said/, 60000);
line = "closed";
ends.forEach(x => x.destroy());
say("... and closed:", await words());
await see(/^never said/, (Number(gone) - 60) * 1000);
say("before it is back:", await words());
check("it says what it waits for", all.some(([, t]) => /connection to your Freenet node is closed|has not answered/.test(t)), all.slice(-8));
line = "open";
const back = Date.now();
check("the upload goes on by itself", !!(await see(/^Published/, 300000)), all.slice(-8));
say(`${((Date.now() - back) / 1000).toFixed(1)} s after the line was back`);
console.log("RESULT", fails.length ? `FAIL ${fails.length}: ${fails.join("; ")}` : "PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
