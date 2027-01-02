// A FILM THE VERSION BEFORE LEFT SILENT AND STUCK (AC-3 sound dropped, its full quality never made, its original stored):
// made here by that version's own code, then "Upload" in Studio with the same file: the same item, every
// version, each with its sound, nothing pending and no task left of the old one; someone at another node hears it.
//   OLD=<dir with that version's video-studio.js and video-copy.js> node k193-replace-silent.mjs <fresh> <film>
import { readFileSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh, path] = process.argv.slice(2);
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, got === undefined ? "" : JSON.stringify(got)?.slice(0, 700)), ok || fails.push(what));

const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME, args: ["--autoplay-policy=no-user-gesture-required"] });
const dialogs = [];
async function open(port, label, hash) {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 })).newPage();
  p.on("dialog", d => (dialogs.push(d.type()), d.accept().catch(() => {})));
  await traced(p, label, TRACE);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  return { p, f: p.frameLocator("#app"), ev: (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg) };
}
const shot = (u, name) => process.env.SHOTS && u.p.waitForTimeout(700).then(() => u.p.screenshot({ path: `${process.env.SHOTS}/${name}.png` }));
const input = (u, sel) => until(sel, async () => { for (const f of u.p.frames()) if (await f.locator(sel).count().catch(() => 0)) return f.locator(sel).first(); }, 60000);
const words = async (u, sel) => (await Promise.all(u.p.frames().map(f => f.evaluate(s => document.querySelector(s)?.innerText ?? "", sel).catch(() => "")))).join(" ").replace(/\s+/g, " ").trim();
const says = (u, sel, re, ms = 60000) => until(`${sel} says ${re}`, async () => re.exec(await words(u, sel)), ms, { every: 200 }).then(m => m[0], async () => `NOT ${re}: ${(await words(u, sel)).slice(0, 300)}`);
const goTo = (u, hash) => u.ev(h => (location.hash = h), hash);
async function upload(u, path, title) {
  await goTo(u, "#/studio");
  await u.p.waitForTimeout(500);
  await goTo(u, "#/studio/up/video");
  await (await input(u, ".cw-up input[type=file][name=file]")).setInputFiles(path);
  await (await input(u, ".cw-up input[name=title]")).fill(title);
  await (await input(u, ".cw-up select[name=audience]")).selectOption("public");
  await u.p.waitForTimeout(1500);
  await (await input(u, ".cw-up button.go")).click();
}
// The item of that title, as its manifest says it is now.
const now = (u, title) => u.ev(async title => {
  const [items, player, space, kinds] = await Promise.all(["items", "video-player", "space", "kinds"].map(n => app.require(n)));
  const it = (await items.list({ by: (await space.account()).id }, "new", kinds.inDomain("video"))).find(x => x.title === title);
  if (!it) return null;
  const m = await player.manifest(it.files[0]);
  return { ref: it.ref, made: m.renditions.map(r => r.height), sound: m.renditions.map(r => /opus|mp4a/.test(r.mime)), pending: m.pending.length, source: !!m.source, base: !!it.files[0].base };
}, title);
const plays = (u, item) => u.ev(async item => {
  const [items, player] = await Promise.all(["items", "video-player"].map(n => app.require(n)));
  const it = await items.get(item);
  if (!it) return { why: "not found" };
  const v = document.body.appendChild(Object.assign(document.createElement("video"), { muted: true }));
  let why = "";
  const how = await Promise.race([player.play(v, it.files[0], { onNote: n => (why = n || why) }).catch(e => ((why = e.message), null)), new Promise(r => setTimeout(() => r(null), 60000))]);
  v.play().catch(() => {});
  const end = Date.now() + 20000;
  while (v.currentTime < 1.5 && Date.now() < end) await new Promise(r => setTimeout(r, 100));
  const got = { how, why, at: v.currentTime, sound: v.webkitAudioDecodedByteCount, heights: (await player.manifest(it.files[0])).renditions.map(r => r.height) };
  v.remove();
  return got;
}, item).catch(e => ({ why: e.message }));
const whole = (u, title) => until("all made", async () => (await now(u, title))?.pending === 0, 240000, { every: 1000 }).catch(() => {});
const mayUpdate = u => u.ev(async () => (await app.require("drafts")).flush());

const [A, G] = await Promise.all([open(process.env.PORT_A ?? 17691, "A", "#/settings"), open(process.env.PORT_G ?? 17693, "G", "#/")]);
if (await A.ev(async () => !!(await (await app.require("auth")).check()))) {
  await A.ev(async () => (await app.require("auth")).logout()).catch(() => {});
  await A.p.reload();
  await pageReady(A.p);
}
await register(A, `${fresh}00001`, { say: () => {} });
say("registered");


// 1. AS THE VERSION BEFORE MADE IT.
const code = Object.fromEntries(["video-studio", "video-copy"].map(n => [n, readFileSync(`${process.env.OLD}/${n}.js`, "utf8").replace('"no-preference" : "prefer-hardware"', '"no-preference" : "no-preference"')])); // (no hardware encoder here)
const old = await A.ev(async ({ code, film }) => {
  const load = async t => (await import(URL.createObjectURL(new Blob([t], { type: "text/javascript" })))).start;
  const ctx = over => ({ require: async n => over[n] ?? app.require(n), optional: async (_w, p, f) => { try { return await p; } catch (e) { return f(e); } }, background: (_w, p) => Promise.resolve(p).catch(() => null), total: (_w, _e, f) => f, cache: (m, k, f) => (m.has(k) || m.set(k, f()), m.get(k)), every: () => () => {}, log() {}, failed: (_w, e) => console.error("probe", e) });
  const copy = await (await load(code["video-copy"]))(ctx({}));
  const studio = await (await load(code["video-studio"]))(ctx({ "video-copy": copy, lifecycle: { job() {} }, items: { list: async () => [], onChange() {} } }));
  const file = new File([Uint8Array.from(atob(film), c => c.charCodeAt(0))], "Silent.mp4", { type: "video/mp4" });
  const ref = await studio.make(file, { public: true, app: "video" });
  const item = await (await app.require("items")).submit({ kind: "video", title: "Silent", body: "", files: [ref], audience: "public", meta: {} });
  // (What its page left behind: it said it was making 1080p.)
  const t = await (await app.require("storage")).table("encodes");
  await t.settled;
  await t.put(item, JSON.stringify({ device: "gone", at: Date.now() - 300000, stage: "encoding H.264 1080p", p: 0, done: 1, of: 2 }));
  return item;
}, { code, film: readFileSync(path).toString("base64") });
// (Loaded again, as its page was: that version's code is gone from it.)
await A.p.reload();
await pageReady(A.p);
await until("the account again", () => A.ev(async () => !!(await (await app.require("space")).account())), 60000);
let m = await until("its item", () => now(A, "Silent"), 60000);
check("as the version before left it: silent, its full quality pending, its original stored", m.ref === old && !m.sound[0] && m.pending > 0 && m.source, m);
const tasks = u => u.ev(async () => (await (await app.require("tasks")).list()).map(t => `${t.what} | ${t.where}`));
say("tasks", await tasks(A));
await goTo(A, `#/studio/e/${encodeURIComponent(m.ref)}`);
let said = await says(A, ".st", /Puts back missing pieces/);
say("Studio", (await words(A, ".st")).slice(0, 500));
await shot(A, "1-stuck");

// 2. THE SAME FILE, IN ITS PLACE.
await (await input(A, ".st input[type=file][name=again]")).setInputFiles(path);
await A.p.waitForTimeout(1500);
say("Studio", (await words(A, ".st")).slice(0, 700));
await until("replaced", async () => { const x = await now(A, "Silent"); return x && x.pending === 0 && x.sound.every(Boolean) && (m = x); }, 240000, { every: 2000 }).catch(async () => (m = await now(A, "Silent")));
check("every version is made, each with sound, at the same address", m.ref === old && m.made.includes(360) && m.made.includes(1080) && m.sound.every(Boolean) && m.pending === 0, m);
await until("no task left", async () => !(await tasks(A)).some(t => /Adding|Higher quality|not finished/.test(t)), 60000, { every: 2000 }).catch(() => {});
const left = await tasks(A);
check("nothing of the old one is still under way", !left.some(t => /Adding|Higher quality|not finished/.test(t)), left);
check("... nor its row kept", await A.ev(async ref => { const t = await (await app.require("storage")).table("encodes"); await t.settled; return !t.rows().some(r => r.key === ref && r.value); }, old));
let r;
await until("a visitor hears it", async () => (r = await plays(G, old)).at > 1 && r.sound > 0 && r.heights?.length === m.made.length, 120000, { every: 2000 }).catch(() => {});
check("someone at another node sees and hears it", r.at > 1 && r.sound > 0 && r.heights?.length === m.made.length, r);
console.log("RESULT", fails.length ? `FAIL ${fails.length}: ${fails.join("; ")}` : "PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
