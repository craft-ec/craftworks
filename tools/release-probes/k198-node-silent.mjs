// A NODE THAT STOPS ANSWERING under an open page (its process paused, as an overloaded one is), while a film is uploaded:
// what the page goes on asking of it, what it says, and how soon it works again once the node does.
//   node k198-node-silent.mjs <fresh> <pid of the node> <s paused>     (needs ffmpeg; PORT_A: that node's; SHOTS=<dir>)
//   REPLACE=1: with "Upload" of a film that is there (owner's own case, 2027-01-02).
//   OTHERS=1: <pid> is its NEIGHBOURS' (several with commas). Its own node answers, so it is never called silent.
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const [fresh, pid, secs] = process.argv.slice(2);
const REPLACE = !!process.env.REPLACE; // the film is there already, and "Upload" in Studio is pressed on the stopped node
const DONE = REPLACE ? /Uploaded a new file/ : /^Published/;
const signal = s => pid.split(",").forEach(x => process.kill(Number(x), s));
const OTHERS = !!process.env.OTHERS;
const PAUSED = Number(secs ?? 100);
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, got === undefined ? "" : JSON.stringify(got)?.slice(0, 900)), ok || fails.push(what));
const dir = mkdtempSync("/tmp/k198-");
const made = (name, hz) => (execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=640x360:r=24:d=12", "-f", "lavfi", "-i", `sine=${hz}:r=48000:d=12`, "-c:v", "libx264", "-preset", "ultrafast", "-g", "48", "-pix_fmt", "yuv420p", "-metadata", `comment=${fresh}`, "-c:a", "ac3", `${dir}/${name}.mp4`]), `${dir}/${name}.mp4`);
const film = made("Harbour", 440), other = REPLACE && made("Harbour again", 660);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
process.on("exit", () => { try { signal("SIGCONT"); } catch {} });
const p = await (await b.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 })).newPage();
p.on("dialog", d => d.accept().catch(() => {}));
await traced(p, "A", traceDir(import.meta.url));
let frames = 0, bytes = 0, http = 0;
p.on("websocket", ws => ws.on("framesent", f => (frames++, (bytes += f.payload.length))));
p.on("request", () => http++);
await p.goto(`http://127.0.0.1:${process.env.PORT_A ?? 17692}/v1/contract/web/${SITE}/?fresh=${fresh}#/settings`);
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
await p.waitForTimeout(20000); // (its start's own work over)
// (Studio's row goes once the file is replaced: the list of what goes on says so.)
const line = async () => { const over = REPLACE && (await ev(async () => (await (await app.require("tasks")).list()).find(t => /^Uploaded a new file/.test(t.what))?.what).catch(() => null)); if (over) return over; for (const f of p.frames()) for (const t of await f.locator(REPLACE ? ".st .job" : ".cw-up .job .line").allInnerTexts().catch(() => [])) return t.replace(/\s+/g, " ").trim(); return ""; };
const all = [];
const t0 = Date.now();
const see = async (re, ms) => { for (const end = Date.now() + ms; Date.now() < end; await p.waitForTimeout(200)) { const t = await line(); if (t && t !== all.at(-1)?.[1]) all.push([Math.round((Date.now() - t0) / 1000), t]); if (re.test(t)) return t; } return null; };
if (REPLACE) {
  await (await input(".cw-up button.go")).click();
  const ref = await until("the film", () => ev(async () => {
    const [items, space, kinds] = await Promise.all(["items", "space", "kinds"].map(n => app.require(n)));
    return (await items.list({ by: (await space.account()).id }, "new", kinds.inDomain("video"))).find(x => x.title === "Harbour")?.ref;
  }), 120000, { every: 1000 });
  await p.waitForTimeout(5000);
  await ev(r => (location.hash = `#/studio/e/${encodeURIComponent(r)}`), ref);
  await input(".st input[type=file][name=again]");
}
say("the node stops");
signal("SIGSTOP");
if (REPLACE) await (await input(".st input[type=file][name=again]")).setInputFiles(other), await (await input(".cw-parts .chose:not([hidden]) .send")).click();
else await (await input(".cw-up button.go")).click();
frames = bytes = http = 0;
await see(/never said/, 40000);
const early = { frames, bytes, http };
if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/node-silent.png` });
if (OTHERS) {
  const stood = await ev(async () => (await app.require("node")).standing());
  await see(DONE, PAUSED * 1000 - 40000);
  say("its neighbours silent:", JSON.stringify(stood), JSON.stringify(all.slice(-12)));
  check("its own node is never called silent", !all.some(([, t]) => /has not answered/.test(t)) && !["silent", "lost"].includes(stood.s), stood);
  signal("SIGCONT");
  check("the film is published", all.some(([, t]) => DONE.test(t)) || !!(await see(DONE, 200000)), all.slice(-5));
  console.log("RESULT", fails.length ? `FAIL ${fails.length}: ${fails.join("; ")}` : "PASS");
  await b.close();
  process.exit(fails.length ? 1 : 0);
}
// (A report written meanwhile: kept, said, and sent by itself.)
await ev(async () => void (await app.require("report")).open({ from: "#/studio", what: "", why: "" }));
await (await input("dialog[open] textarea")).fill(`k198 ${fresh}`);
const press = async re => { for (const f of p.frames()) { const x = f.locator("dialog[open] button", { hasText: re }); if (await x.count().catch(() => 0)) return x.last().click(); } };
await press(/^Send/);
const words = async () => { for (const f of p.frames()) for (const t of await f.locator("dialog[open]").allInnerTexts().catch(() => [])) return t.replace(/\s+/g, " "); return ""; };
check("a report is kept, and says so", !!(await until("kept", async () => /Report kept.*not answering/.test(await words()), 15000).catch(() => null)), await words());
if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/report-kept.png` });
await press(/^Close$/);
const sentOnes = () => ev(async () => (await app.require("report")).sent().map(r => r.s));
frames = bytes = http = 0;
await see(/never said/, Math.max(0, PAUSED * 1000 - (Date.now() - t0)));
check("the report waits", !(await sentOnes()).includes("new"), await sentOnes());
say("the node paused: asked of it in the first 40 s", JSON.stringify(early), `then until it came back`, JSON.stringify({ frames, bytes, http }));
check("it says the node does not answer", all.some(([, t]) => /node (has not answered|is not answering)/i.test(t)), all.slice(-5));
frames = bytes = http = 0;
signal("SIGCONT");
const back = Date.now();
say("the node answers again");
check("the film goes on by itself, and is published", !!(await see(DONE, 300000)), all.slice(-5));
say(`${((Date.now() - back) / 1000).toFixed(1)} s after the node came back; asked of it meanwhile`, JSON.stringify({ frames, bytes, http }));
check("the report was sent by itself, once", !!(await until("sent", async () => (await sentOnes()).join() === "new", 60000).catch(() => null)), await sentOnes());
const top = await ev(async () => { const n = await app.require("node"); return n.waits?.(12).map(w => `${w.what} x${w.n}, unanswered ${w.timeouts}`) ?? null; }).catch(e => e.message);
say("the waits:", JSON.stringify(top));
console.log("RESULT", fails.length ? `FAIL ${fails.length}: ${fails.join("; ")}` : "PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
