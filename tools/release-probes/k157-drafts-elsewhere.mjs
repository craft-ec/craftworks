// UPLOADS AS DRAFTS, THE OTHER WAYS IN (k156 has the plain one): into a space, several at once, a file replaced, and the
// form over an editor. Each cut off by a refresh where that applies, and gone on with from its draft.
//   node k157-drafts-elsewhere.mjs <fresh>          (needs ffmpeg)
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register, loginForm } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const PORT = process.env.PORT_A ?? 17691;
const PIN = `${fresh}00001`;
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, got === undefined ? "" : JSON.stringify(got)?.slice(0, 700)), ok || fails.push(what));
const dir = mkdtempSync("/tmp/k157-");
const seed = [...fresh].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 1e6, 7);
const ff = (...a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a]);
// (Small enough to go up as they are, in one version.)
const film = (name, n, secs = 20) => (ff("-f", "lavfi", "-i", `testsrc2=s=640x360:r=24:d=${secs}`, "-f", "lavfi", "-i", `sine=440:d=${secs}`, "-vf", `noise=alls=20:allf=t:all_seed=${seed + n}`, "-c:v", "libx264", "-preset", "veryfast", "-b:v", "1500k", "-maxrate", "1500k", "-bufsize", "1500k", "-pix_fmt", "yuv420p", "-c:a", "aac", `${dir}/${name}`), `${dir}/${name}`);

let b = null;
const dialogs = [];
async function open(label, hash) {
  b ??= await chromium.launch({ headless: true, executablePath: process.env.CHROME, args: ["--autoplay-policy=no-user-gesture-required"] });
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 })).newPage();
  p.on("dialog", d => (dialogs.push(d.type()), d.accept().catch(() => {})));
  const u = { p, f: p.frameLocator("#app"), ev: (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg) };
  await traced(p, label, TRACE);
  await p.goto(`http://127.0.0.1:${PORT}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  return u;
}
const shot = (u, name) => process.env.SHOTS && u.p.waitForTimeout(700).then(() => u.p.screenshot({ path: `${process.env.SHOTS}/${name}.png` }));
const within = (u, sel, ms = 60000) => until(sel, async () => {
  for (const f of u.p.frames()) if (await f.locator(sel).first().isVisible().catch(() => 0)) return f.locator(sel).first();
}, ms);
const input = (u, sel) => until(sel, async () => { for (const f of u.p.frames()) if (await f.locator(sel).count().catch(() => 0)) return f.locator(sel).first(); }, 60000);
const words = async (u, sel) => (await Promise.all(u.p.frames().map(f => f.evaluate(s => document.querySelector(s)?.innerText ?? "", sel).catch(() => "")))).join(" ").replace(/\s+/g, " ").trim();
const says = (u, sel, re, ms = 60000) => until(`${sel} says ${re}`, async () => re.exec(await words(u, sel)), ms, { every: 200 });
const goTo = (u, hash) => u.ev(h => (location.hash = h), hash);
const home = u => until("the account again", () => u.ev(async () => !!(await (await app.require("space")).account())), 60000);
const again = async u => (await u.p.reload(), await pageReady(u.p), await home(u));
const kept = u => u.ev(async () => (await app.require("publishing")).drafts());
// (Not those posted with a few pieces still on their way to a slow node: `late`, no draft's, listed nowhere, gone once the
// pieces are there.)
const rows = u => u.ev(async () => {
  const all = (await (await app.require("storage")).table("uploads")).rows().filter(r => r.value);
  const late = new Set(all.filter(r => !r.key.includes("/")).filter(r => { const v = JSON.parse(r.value); return v.late && !v.draft; }).map(r => r.key));
  return all.filter(r => !late.has(r.key.split("/")[0])).length;
});
const value = async (u, sel) => (await input(u, sel)).inputValue();

const u = await open("A", "#/settings");
if (await u.ev(async () => !!(await (await app.require("auth")).check()))) {
  await u.ev(async () => (await app.require("auth")).logout()).catch(() => {});
  await u.p.reload();
  await pageReady(u.p);
}
await register(u, PIN, { called: "Tom Reed", say: () => {} });
say("registered");
const pic = (name, n) => (ff("-f", "lavfi", "-i", `testsrc2=s=1200x800:d=1`, "-vf", `noise=alls=30:all_seed=${seed + n}`, "-frames:v", "1", `${dir}/${name}`), `${dir}/${name}`);
const [first, second] = [film("Ferry.mp4", 1, 40), film("Ferry, longer.mp4", 2, 67)];
const pics = [pic("Quay.png", 3), pic("Crane.png", 4)];
const sent = async pct => until(`${pct}% sent`, () => u.ev(async p => (await (await app.require("files")).uploads()).some(x => x.draft && x.done < 1 && x.done * 100 >= p), pct), 120000, { every: 200 });
const ONLY = process.env.ONLY?.split(","); // (its numbers below: ONLY=2,4)
const step = async (what, f, n) => { if (ONLY && !ONLY.includes(n)) return; try { await f(); } catch (e) { check(what, false, e.message); } };

// 1. INTO A SPACE: cut off, the draft still goes there.
let film1 = null;
await step("into a space", async () => {
  const id = await u.ev(async n => (await (await app.require("space")).create("server", n)).id, `Harbour ${fresh}`);
  await goTo(u, `#/studio/up/video/in/${id}`);
  await (await input(u, ".cw-up input[type=file][name=file]")).setInputFiles(first);
  await (await within(u, ".cw-up input[name=title]")).fill("The ferry");
  await until("kept", async () => (await kept(u)).length === 1, 25000);
  await (await within(u, ".cw-up button.go")).click();
  await sent(25);
  await again(u);
  const [d] = await kept(u);
  check("into a space: its draft knows the space", d?.space?.id === id && d.begun, { space: d?.space, id, sent: d?.sent });
  await goTo(u, `#/studio/up/video/draft/${d.id}`);
  await (await input(u, ".cw-up .anew input[type=file]")).setInputFiles(first);
  await says(u, ".cw-up .going", /Published/, 120000);
  const links = async () => (await Promise.all(u.p.frames().map(f => f.evaluate(() => [...document.querySelectorAll(".cw-up .going a")].map(a => a.getAttribute("href"))).catch(() => [])))).flat();
  const page = await until("its link", async () => (await links()).find(h => h?.includes("/p/")), 20000);
  const it = await u.ev(async r => { const x = await (await app.require("items")).get(r); return x && { ref: x.ref, title: x.title, space: x.space?.id ?? x.space }; }, decodeURIComponent(page.split("/p/")[1].split("/")[0].split("?")[0])).catch(e => ({ e: e.message }));
  film1 = it?.ref ?? null;
  check("into a space: published there, no draft left", it?.title === "The ferry" && it.ref.startsWith(`space:${id}`) && !(await kept(u)).length, { it, drafts: (await kept(u)).length });
}, "1");

// 2. SEVERAL AT ONCE.
await step("several at once", async () => {
  await goTo(u, "#/studio/up/image");
  await u.p.waitForTimeout(700);
  await (await input(u, ".cw-up input[type=file][name=file]")).setInputFiles(pics);
  await until("two drafts", async () => (await kept(u)).length === 2, 15000).catch(async e => { await shot(u, "k157-several"); throw Error(`${e.message}: ${JSON.stringify((await kept(u)).map(x => x.name))}; ${(await words(u, ".cw-up")).slice(0, 300)}`); });
  await again(u);
  const ds = await kept(u);
  check("several at once: a draft of each", ds.length === 2 && ds.map(x => x.name).sort().join() === "Crane.png,Quay.png", ds.map(x => x.name));
  for (const d of ds) {
    await goTo(u, `#/studio/up/image/draft/${d.id}`);
    await until("the form of it", async () => (await value(u, ".cw-up input[name=title]").catch(() => "")) === d.title, 20000).catch(() => {});
    await (await input(u, ".cw-up .anew input[type=file]")).setInputFiles(`${dir}/${d.name}`);
    await u.p.waitForTimeout(1200);
    await (await within(u, ".cw-up button.go")).click();
    await says(u, ".cw-up .going", /Published/, 60000);
  }
  check("several at once: each published from its draft", !(await kept(u)).length, (await kept(u)).length);
}, "2");

// 3. A FILE REPLACED, cut off.
await step("a file replaced", async () => {
  const edit = await u.ev(async r => (await app.require("items")).get(r).then(x => JSON.stringify(x.files)), film1);
  await goTo(u, `#/studio/e/${encodeURIComponent(film1)}`);
  await (await input(u, '.cw-parts [name="again"]')).setInputFiles(second);
  await (await within(u, ".cw-parts .chose:not([hidden]) .send")).click({ timeout: 60000 });
  await sent(25);
  await again(u);
  const [d] = await kept(u);
  check("a file replaced: cut off, it is a draft", d?.replace === film1 && d.begun, d && { replace: d.replace, sent: d.sent });
  await goTo(u, "#/studio");
  const said = await says(u, ".st .drafts", /sent · \d+%/, 20000).then(() => words(u, ".st .drafts"), e => e.message);
  await (await within(u, ".st .draft a.primary")).click();
  await (await input(u, '.cw-parts [name="again"]')).setInputFiles(second);
  await (await within(u, ".cw-parts .chose:not([hidden]) .send")).click({ timeout: 60000 });
  await until("replaced", () => u.ev(async () => (await (await app.require("publishing")).list()).some(j => j.replace && j.state === "done")), 120000);
  const now = await u.ev(async r => { const x = await (await app.require("items")).get(r); return { files: JSON.stringify(x.files), title: x.title }; }, film1);
  await until("nothing kept of it", async () => (await rows(u)) === 0, 60000).catch(() => {});
  check("a file replaced: gone on with, same address, no draft left", now.files !== edit && now.title === "The ferry" && !(await kept(u)).length && !(await rows(u)), { said, title: now.title, drafts: (await kept(u)).length, rows: await rows(u) });
}, "3");

// 4. OVER AN EDITOR.
await step("over an editor", async () => {
  await goTo(u, "#/board/submit");
  await u.p.waitForTimeout(1500);
  await u.ev(() => { window.k157 = null; app.require("publisher").then(p => p.dialog(null, { domain: "image", initial: "private" })).then(x => (window.k157 = x ?? "closed"), e => (window.k157 = { e: e.message })); });
  await (await input(u, "dialog .cw-up input[type=file][name=file], .cw-up input[type=file][name=file]")).setInputFiles(pic("Buoy.png", 5));
  await u.p.waitForTimeout(1500);
  await (await within(u, ".cw-up button.go")).click();
  const done = await until("the dialog's answer", () => u.ev(() => window.k157), 60000);
  check("over an editor: published, its address handed back, no draft left", !done.e && done !== "closed" && !(await kept(u)).length, { done, drafts: (await kept(u)).length });
}, "4");
console.log("RESULT", fails.length ? `FAIL ${fails.length}: ${fails.join("; ")}` : "PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
