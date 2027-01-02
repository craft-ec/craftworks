// THE PAGE STOPPED BY THE BROWSER in the middle of work on a film's parts (owner 2027-01-02: an upload in Edge, its tab behind others,
// stood for 20 minutes). Out of view the page opens the channel that keeps it going; stopped all the same (its processes, longer
// than the two minutes after which a making is taken for hung) it goes on by itself, and nothing is made or listed twice.
//   node k206-frozen-parts.mjs <fresh> versions|upload|repair     (needs ffmpeg; PORT_A, an account each; STILL=<s>, default 170; SHOTS=<dir>)
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const [fresh, PART = "versions"] = process.argv.slice(2);
const SECS = Number(process.env.SECS ?? 90);
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, got === undefined ? "" : JSON.stringify(got)?.slice(0, 900)), ok || fails.push(what));
const dir = mkdtempSync("/tmp/k206-");
const seed = [...fresh].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 1e6, 7);
const film = (name, n) => (execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `testsrc2=s=1280x720:r=24:d=${SECS}`, "-f", "lavfi", "-i", `sine=440:r=48000:d=${SECS}`, "-vf", `noise=alls=20:allf=t:all_seed=${seed + n}`, "-c:v", "libx264", "-preset", "ultrafast", "-b:v", "5M", "-maxrate", "5M", "-bufsize", "5M", "-g", "48", "-pix_fmt", "yuv420p", "-c:a", "ac3", `${dir}/${name}`]), `${dir}/${name}`);
const one = film("One.mkv", 1), two = PART === "upload" && film("Two.mkv", 2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const p = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
p.on("dialog", d => d.accept().catch(() => {}));
await p.goto(`http://127.0.0.1:${process.env.PORT_A ?? 17692}/v1/contract/web/${SITE}/?fresh=${fresh}#/settings`);
await pageReady(p);
const ev = (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg);
if (await ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) {
  await ev(async () => (await app.require("auth")).logout()).catch(() => {});
  await p.reload();
  await pageReady(p);
}
await register({ p, f: p.frameLocator("#app"), ev }, `${fresh}1`, { say: () => {} });
await ev(() => { window.__l = []; app.on(e => /awake|video|files|upload/.test(e.step) && window.__l.push(`${e.step}: ${e.what ?? ""}`)); });
const input = sel => until(sel, async () => { for (const f of p.frames()) if (await f.locator(sel).count().catch(() => 0)) return f.locator(sel).first(); }, 60000);
const words = async sel => (await Promise.all(p.frames().map(f => f.evaluate(s => document.querySelector(s)?.innerText ?? "", sel).catch(() => "")))).join(" ").replace(/\s+/g, " ").trim();
const says = (sel, re, ms = 60000) => until(`${sel} says ${re}`, async () => re.exec(await words(sel)), ms, { every: 100 }).then(m => m.input.slice(0, 700), async () => `NOT ${re}: ${(await words(sel)).slice(0, 600)}`);
const ok = s => !s.startsWith("NOT");
const goTo = hash => ev(h => (location.hash = h), hash);
const list = ref => ev(async ref => {
  const [items, player, files] = await Promise.all(["items", "video-player", "files"].map(n => app.require(n)));
  const m = await player.manifest((await items.get(ref)).files[0]);
  return { name: m.name, heights: m.renditions.map(r => r.height), src: m.renditions.map(r => !!r.src), pending: m.pending.length, there: await Promise.all(m.renditions.map(async r => (await files.look(r.ref)).s)) };
}, ref);
// (A process of this test's browser: its line of parents leads here.)
const own = x => { for (let n = Number(x); n > 1; ) { if (n === process.pid) return true; n = Number(readFileSync(`/proc/${n}/stat`, "latin1").split(") ").at(-1).split(" ")[1]); } return false; };
async function stopped() {
  await ev(() => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" }); document.dispatchEvent(new Event("visibilitychange")); });
  await p.waitForTimeout(1200);
  const held = (await ev(() => window.__l)).filter(x => /kept from stopping/.test(x));
  check("out of view, the page is held", held.length > 0, held);
  const pages = execFileSync("pgrep", ["-f", "type=renderer"]).toString().split("\n").filter(Boolean).filter(x => { try { return readFileSync(`/proc/${x}/cmdline`, "latin1").includes("--type=renderer") && own(x); } catch { return false; } });
  pages.forEach(x => process.kill(Number(x), "SIGSTOP"));
  say("stopped", pages.length, "processes");
  await new Promise(r => setTimeout(r, Number(process.env.STILL ?? 170) * 1000));
  pages.forEach(x => process.kill(Number(x), "SIGCONT"));
  await ev(() => { delete document.visibilityState; document.dispatchEvent(new Event("visibilitychange")); });
  say("… and going on");
}
const end = async () => {
  const l = await ev(() => window.__l);
  check("nothing was taken for hung and begun a second time", !l.some(x => /no progress for 2 minutes/.test(x)), l.filter(x => /awake|background/.test(x)).slice(-6));
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/${PART}.png` });
};

await goTo("#/studio/up/video");
await (await input(".cw-up input[type=file][name=file]")).setInputFiles(one);
await says(".cw-plan", /360p .*720p /);
await (await input(".cw-up input[name=title]")).fill("Kept going");
await (await input(".cw-up select[name=audience]")).selectOption("public");
await p.waitForTimeout(1000);
await (await input(".cw-up button.go")).click();
let s = await says(".cw-up .jobs", /360p .*Uploaded.* 720p .*Being added now: [^·]* · [1-9][\d.]* MB of/, 300000);
check("published, 720p on its way", ok(s), s);
if (PART === "versions") await stopped();
s = await says(".cw-up .jobs", /720p .*MB Uploaded/, 300000);
check("720p is added", ok(s), s);
if (PART === "versions") await end();
const ref = await until("the item", () => ev(async () => {
  const [items, space, kinds] = await Promise.all(["items", "space", "kinds"].map(n => app.require(n)));
  return (await items.list({ by: (await space.account()).id }, "new", kinds.inDomain("video"))).find(x => x.title === "Kept going")?.ref;
}), 30000);
if (PART !== "versions") {
  await goTo(`#/studio/e/${encodeURIComponent(ref)}`);
  await says(".st .cw-parts", /720p .*Available/);
  const tick = async want => { for (const f of p.frames()) for (const r of await f.locator(".cw-parts [data-part]").all()) { const t = r.locator("input"); if (await t.isEnabled()) await t.setChecked(want.includes(await r.getAttribute("data-part"))); } };
  if (PART === "upload") {
    await (await input(".st input[type=file][name=again]")).setInputFiles(two);
    await says(".cw-parts .chose:not([hidden])", /another file/);
    await tick(["avc-720"]);
    await (await input(".cw-parts .chose:not([hidden]) .send")).click();
    s = await says(".st .cw-parts", /720p .*Being uploaded now: [^·]* · [1-9][\d.]* MB of/, 120000);
  } else {
    await tick(["avc-360", "avc-720"]);
    await (await input(".st .cw-parts .mend")).click();
    s = await says(".st .cw-parts", /Being repaired now/, 30000);
  }
  check("at work", ok(s), s);
  await stopped();
  s = await says(".st .cw-parts .job", PART === "upload" ? /1 part uploaded/ : /put back|Nothing was missing/, 300000);
  check("it goes on to its end by itself", ok(s), s);
  await end();
}
const m = await until("all of it", async () => { const m = await list(ref); return m.pending === 0 && m.there.every(x => x === "whole") ? m : null; }, 60000, { every: 3000 }).catch(() => list(ref));
check("each quality there, once", m.heights.join() === "360,720" && !m.pending && m.there.every(x => x === "whole") && m.src.join() === (PART === "upload" ? "false,true" : "false,false"), m);
console.log("RESULT", fails.length ? `FAIL ${fails.length}: ${fails.join("; ")}` : "PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
