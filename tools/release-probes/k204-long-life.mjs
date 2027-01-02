// THE LIFE OF A LONG FILM (the uploads rework's release test, owner 2027-01-02): over 2 GB and an hour, Dolby sound. Uploaded from
// Studio; its page put in the background; its node silent for ten minutes; the page closed half way and opened again, the same file
// chosen; one quality repaired; one made from another cut; all of it from that cut. All along someone at another node watches: what
// played once goes on playing. At the end they download a quality.
//   node k204-long-life.mjs <fresh> <film> <another cut>     PID_A=<its node>; CUT=600 (s), HIDE=300 (s); SHOTS=<dir>; nodes: see k192
import { execFileSync } from "node:child_process";
import { mkdtempSync, statSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh, path, cut] = process.argv.slice(2);
const t0 = Date.now(), say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, got === undefined ? "" : JSON.stringify(got)?.slice(0, 1200)), ok || fails.push(what));
const title = "A long film";
// (A profile on disk: one without it keeps every Blob in memory.)
const profs = { A: mkdtempSync("/tmp/k204-A-"), G: mkdtempSync("/tmp/k204-G-") };
async function open(label, port, hash) {
  const c = await chromium.launchPersistentContext(profs[label], { headless: true, executablePath: process.env.CHROME, viewport: { width: 1280, height: 1100 }, deviceScaleFactor: 2, acceptDownloads: true, args: ["--autoplay-policy=no-user-gesture-required"] });
  const p = await c.newPage();
  p.on("dialog", d => d.accept().catch(() => {}));
  p.on("crash", () => (say("CRASHED", label), fails.push(`${label} crashed`)));
  await traced(p, label, TRACE);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  return { c, p, f: p.frameLocator("#app"), ev: (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg) };
}
let A = await open("A", process.env.PORT_A ?? 17692, "#/settings");
const G = await open("G", process.env.PORT_G ?? 17693, "#/");
const shot = async (name, u = A) => process.env.SHOTS && (await u.p.screenshot({ path: `${process.env.SHOTS}/${name}.png` }).catch(() => {}));
const input = (sel, u = A) => until(sel, async () => { for (const f of u.p.frames()) if (await f.locator(sel).count().catch(() => 0)) return f.locator(sel).first(); }, 90000);
const words = async sel => (await Promise.all(A.p.frames().map(f => f.evaluate(s => document.querySelector(s)?.innerText ?? "", sel).catch(() => "")))).join(" ").replace(/\s+/g, " ").trim();
const says = (sel, re, ms, step = 1000) => until(`${sel} says ${re}`, async () => re.exec(await words(sel)), ms, { every: step }).then(m => m.input.slice(0, 900), async () => `NOT ${re}: ${(await words(sel)).slice(0, 900)}`);
const ok = s => !s.startsWith("NOT");
const goTo = hash => A.ev(h => (location.hash = h), hash);
if (await A.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) {
  await A.ev(async () => (await app.require("auth")).logout()).catch(() => {});
  await A.p.reload();
  await pageReady(A.p);
}
await register(A, `${fresh}00001`, { say: () => {} });
say("registered;", statSync(path).size, "bytes");

// SOMEONE WATCHING, all along: every 30 s each quality listed is played at a place of its own; once it did, it must go on.
let ref = null, look = true;
const could = new Map(); // `${film}|${height}` → how often
const watch = (async () => {
  while (look) {
    await new Promise(r => setTimeout(r, 30000));
    if (!ref) continue;
    const s = await G.ev(async ref => {
      const [items, player] = await Promise.all(["items", "video-player"].map(n => app.require(n)));
      const it = await items.get(ref);
      const m = await player.manifest(it.files[0]);
      const out = [];
      for (const r of m.renditions) {
        const v = document.body.appendChild(Object.assign(document.createElement("video"), { muted: true }));
        const one = { ...it.files[0] };
        player.play(v, one, { onLevels: (_l, pick) => pick?.(m.renditions.indexOf(r)) }).catch(() => {});
        const t = Math.floor(Math.random() * 0.9 * (r.src ? Math.min(m.duration, 290) : m.duration));
        v.currentTime = t;
        v.play().catch(() => {});
        const end = Date.now() + 45000;
        while (Date.now() < end && !(v.currentTime > t + 1 && v.videoWidth)) await new Promise(r => setTimeout(r, 200));
        out.push({ h: r.height, src: !!r.src, t, ok: v.currentTime > t + 1, sound: v.webkitAudioDecodedByteCount > 0, size: `${v.videoWidth}x${v.videoHeight}` });
        v.removeAttribute("src"), v.load(), v.remove();
      }
      return { name: m.name, out };
    }, ref).catch(e => ({ why: e.message.split("\n")[0] }));
    for (const x of s.out ?? []) {
      const key = `${s.name}|${x.h}|${x.src}`;
      if (x.ok) could.set(key, (could.get(key) ?? 0) + 1);
      else if (could.has(key)) say("WATCHER: stopped playing", key, JSON.stringify(x)), stops.push({ at: step, key, ...x });
    }
    if (!s.out) say("WATCHER", JSON.stringify(s));
    watchers.push(step);
  }
})();
const stops = [], watchers = [];
let step = "upload";
const went = name => (check(`watched during "${step}": nothing that played stopped`, !stops.some(x => x.at === step), { looks: watchers.filter(x => x === step).length, plays: [...could.keys()], stops: stops.filter(x => x.at === step).slice(0, 4) }), (step = name), say("──", name, `${Math.round((Date.now() - t0) / 60000)} min`));
const mine = () => A.ev(async title => {
  const [items, space, kinds] = await Promise.all(["items", "space", "kinds"].map(n => app.require(n)));
  return (await items.list({ by: (await space.account()).id }, "new", kinds.inDomain("video"))).find(x => x.title === title)?.ref;
}, title).catch(() => null);
const made = () => A.ev(async ref => { const [items, player] = await Promise.all(["items", "video-player"].map(n => app.require(n))); const m = await player.manifest((await items.get(ref)).files[0]); return { made: m.renditions.map(r => `${r.height}${r.src ? " other" : ""} ${Math.round(r.size / 1e6)} MB`), pending: m.pending.length, name: m.name }; }, ref).catch(e => ({ why: e.message }));

// 1. THE PLAN, AND UP.
await goTo("#/studio/up/video");
await (await input(".cw-up input[type=file][name=file]")).setInputFiles(path);
let s = await says(".cw-plan", /360p .*1080p .*the film's own picture .*MB|GB/, 120000);
check("the plan", ok(s), s);
await shot("01-plan");
await (await input(".cw-up input[name=title]")).fill(title);
await (await input(".cw-up select[name=audience]")).selectOption("public");
await A.p.waitForTimeout(1500);
await (await input(".cw-up button.go")).click();
s = await says(".cw-up .jobs", /360p .*Being added now: .*1080p .*Waiting its turn/, 120000);
check("each quality with its line", ok(s), s);
await shot("02-making-360p");

// 2. IN THE BACKGROUND: hidden, its timers once a second, as a browser does. (A real hidden tab: k137, and the line-room checks.)
await Promise.all(A.p.frames().map(f => f.evaluate(() => {
  for (const [k, v] of [["visibilityState", "hidden"], ["hidden", true]]) Object.defineProperty(document, k, { configurable: true, get: () => v });
  const own = (window.__own = [setTimeout, setInterval]);
  window.setTimeout = (f, ms, ...a) => own[0].call(window, f, Math.max(1000, ms || 0), ...a);
  window.setInterval = (f, ms, ...a) => own[1].call(window, f, Math.max(1000, ms || 0), ...a);
  document.dispatchEvent(new Event("visibilitychange"));
}).catch(() => {})));
const before = await words(".cw-up .jobs");
await A.p.waitForTimeout(Number(process.env.HIDE ?? 300) * 1000);
await Promise.all(A.p.frames().map(f => f.evaluate(() => { [window.setTimeout, window.setInterval] = window.__own; delete document.visibilityState; delete document.hidden; document.dispatchEvent(new Event("visibilitychange")); }).catch(() => {})));
s = await words(".cw-up .jobs");
check("in the background it went on", s !== before && !/failed|stopped/i.test(s), { before: before.slice(0, 250), after: s.slice(0, 250) });
s = await says(".cw-up .jobs", /360p .*Uploaded.*1080p .*Being added now: [^·]* · [1-9][\d.]* MB of/, 90 * 60000, 5000);
check("published in 360p, 1080p on its way", ok(s), s);
ref = await until("the item", mine, 60000);
await shot("03-published-adding-1080p");

// 3. ITS NODE SILENT for ten minutes.
went("node silent");
await goTo(`#/studio/e/${encodeURIComponent(ref)}`);
await says(".st .cw-parts", /1080p .*Being added now/, 60000);
await A.p.waitForTimeout(60000); // (someone watches the 360p meanwhile)
process.kill(Number(process.env.PID_A), "SIGSTOP");
await A.p.waitForTimeout(Number(process.env.CUT ?? 600) * 1000);
say("after", process.env.CUT ?? 600, "s the page says:", (await words(".st .cw-parts")).slice(0, 400));
await shot("04-node-silent");
process.kill(Number(process.env.PID_A), "SIGCONT");
const amount = async () => { const m = /Being added now: uploading[^·]* · ([\d.]+) (MB|GB) of/.exec(await words(".st .cw-parts")); return m ? m[1] * (m[2] === "GB" ? 1000 : 1) : null; };
const at = await amount();
const later = await until("it goes on", async () => { const n = await amount(); return n > (at ?? 0) + 20 ? n : null; }, 300000, { every: 2000 }).catch(() => null);
check("its node back, it goes on by itself", later !== null, { at, later });

// 4. THE PAGE CLOSED, half way.
went("page closed");
const part = await amount();
await A.p.waitForTimeout(8000);
await A.c.close();
A = await open("A", process.env.PORT_A ?? 17692, "#/studio");
s = await says(".cw-open", /A long film .*Needs you: .*1080p/i, 120000);
check("opened again, Studio's list says what it needs", ok(s), s);
await shot("05-needs-you");
await goTo(`#/studio/e/${encodeURIComponent(ref)}`);
s = await says(".st .cw-parts", /1080p .*Needs you: .*Choose the same file again/, 60000);
check("… and its page", ok(s), s);
await shot("06-choose-again");
await (await input(".st input[type=file][name=again]")).setInputFiles(path);
s = await says(".st .cw-parts", /Checking (whether|that) it is the same file, all of it/, 20000, 100);
check("the file is compared, and says so", ok(s), s.slice(0, 200));
s = await says(".st .cw-parts", /1080p .*Being uploaded now: uploading[^·]* · [1-9][\d.]* (MB|GB) of/i, 30 * 60000, 500);
const first = /uploading[^·]* · ([\d.]+) (MB|GB) of/i.exec(s);
check("it goes on from what was stored", first && first[1] * (first[2] === "GB" ? 1000 : 1) > part * 0.7, { part, from: first?.[0] });
s = await says(".st .cw-parts .job", /1 part uploaded/, 90 * 60000, 5000);
check("1080p is there", ok(s), { s, ...(await made()) });
await shot("07-all-there");
await A.p.waitForTimeout(100000);

// 5. ONE QUALITY REPAIRED.
went("repair");
const tick = async want => { for (const f of A.p.frames()) for (const r of await f.locator(".cw-parts [data-part]").all()) { const t = r.locator("input"); if (await t.isEnabled()) await t.setChecked(want.includes(await r.getAttribute("data-part"))); } };
await tick(["avc-360"]);
await (await input(".st .cw-parts .mend")).click();
s = await says(".st .cw-parts .job", /put back|Nothing was missing|All of it|Too little|later/, 20 * 60000, 2000);
check("360p repaired", /put back|Nothing was missing/.test(s), s);
await shot("08-repaired");

// 6. ONE QUALITY FROM ANOTHER CUT.
went("one quality from another cut");
await (await input(".st input[type=file][name=again]")).setInputFiles(cut);
const picked = ".cw-parts .chose:not([hidden])";
await says(picked, /another file/, 120000);
await tick(["avc-360"]);
s = await says(picked, /shorter.*1080p.*jumps/, 10000);
check("another length is said before", ok(s), s);
await shot("09-another-cut");
await (await input(`${picked} .send`)).click();
s = await says(".st .cw-parts .job", /1 part uploaded/, 20 * 60000, 2000);
check("made from it, 1080p stays", ok(s) && /360 other/.test((await made()).made?.join()), { s, ...(await made()) });
await A.p.waitForTimeout(100000);

// 7. ALL OF IT FROM THAT CUT: the old one plays until then.
went("all from another cut");
await (await input(".st input[type=file][name=again]")).setInputFiles(cut);
await says(picked, /another file/, 120000);
await tick(["avc-360", "avc-1080"]);
await (await input(`${picked} .send`)).click();
await says(".st .jobs", /New file for/, 60000);
await shot("10-all-new");
await until("the new one", async () => (await made()).name === cut.split("/").at(-1), 30 * 60000, { every: 5000 }).catch(() => {});
check("the new one is there in both", /^360 .*1080 /.test((await made()).made?.join()), await made());
await A.p.waitForTimeout(100000);
went("download");

// 8. KEPT by the one who watched.
await G.ev(async ref => { const items = await app.require("items"); const it = await items.get(ref); location.hash = items.pageOf(it.ref, it.kind); }, ref);
await (await input('.cw-acts button[title="Download"]', G)).click();
const [got] = await Promise.all([G.p.waitForEvent("download", { timeout: 300000 }), (await input(".cw-down .one .cw-btn", G)).click()]);
await got.saveAs("/tmp/k204-kept.mp4");
const is = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name,height:format=duration", "-of", "json", "/tmp/k204-kept.mp4"]).toString());
check("downloaded", is.streams.length === 2 && is.format.duration > 200, { name: got.suggestedFilename(), ...is });
await shot("11-download", G);
look = false;
await watch;
console.log("RESULT", fails.length ? `FAIL ${fails.length}: ${fails.join("; ")}` : "PASS");
await Promise.all([A.c.close(), G.c.close()]);
process.exit(fails.length ? 1 : 0);
