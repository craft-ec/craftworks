// UPLOADS AS DRAFTS IN STUDIO (`publishing`, `upload-drafts`, `publisher`, `studio`): the old upload address opens Studio's;
// what is filled in is there after a refresh; an upload cut off by a refresh and by the browser killed goes on from its
// draft with its file chosen again (another file is said to be another), and is published with its details; each media
// kind has its draft; one is deleted. SHOTS=<dir>: pictures of it.
//   node k156-studio-drafts.mjs <fresh>          (needs ffmpeg)
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, copyFileSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register, loginForm } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const PORT = process.env.PORT_A ?? 17691;
const PIN = `${fresh}00001`;
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, got === undefined ? "" : JSON.stringify(got)?.slice(0, 700)), ok || fails.push(what));
const dir = mkdtempSync("/tmp/k156-");
const seed = [...fresh].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 1e6, 7);
const ff = (...a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a]);
// (Small enough to go up as they are, in one version.)
const film = (name, n, secs = 67) => (ff("-f", "lavfi", "-i", `testsrc2=s=640x360:r=24:d=${secs}`, "-f", "lavfi", "-i", `sine=440:d=${secs}`, "-vf", `noise=alls=20:allf=t:all_seed=${seed + n}`, "-c:v", "libx264", "-preset", "veryfast", "-b:v", "1500k", "-maxrate", "1500k", "-bufsize", "1500k", "-pix_fmt", "yuv420p", "-c:a", "aac", `${dir}/${name}`), `${dir}/${name}`);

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
// (Left out: one posted with a few of its pieces still on their way — `late`, which stays until they are stored — and the small
// pictures the killed browser was at, no draft's: a hidden note of them stays.)
const rows = u => u.ev(async () => {
  const all = (await (await app.require("storage")).table("uploads")).rows().filter(r => r.value);
  const late = new Set(all.filter(r => !r.key.includes("/")).filter(r => { const v = JSON.parse(r.value); return !v.draft && (v.late || (v.made && !v.of)); }).map(r => r.key));
  return all.filter(r => !late.has(r.key.split("/")[0])).length;
});
const value = async (u, sel) => (await input(u, sel)).inputValue();

const u = await open("A", "#/settings");
if (await u.ev(async () => !!(await (await app.require("auth")).check()))) {
  await u.ev(async () => (await app.require("auth")).logout()).catch(() => {});
  await u.p.reload();
  await pageReady(u.p);
}
await register(u, PIN, { called: "Mira Holt", say: () => {} });
say("registered");
const one = process.env.FILM ? (copyFileSync(process.env.FILM, `${dir}/${process.env.FILM.split("/").at(-1)}`), `${dir}/${process.env.FILM.split("/").at(-1)}`) : film("Evening boats.mp4", 1);
const other = film("Another.mp4", 2, 3);
writeFileSync(`${dir}/en.vtt`, "WEBVTT\n\n00:00:01.000 --> 00:00:04.000\nThe first boat is coming in.\n");

// 1. FILLED IN, NOT PUBLISHED; THE PAGE LOADED AGAIN.
await goTo(u, "#/video/up");
await until("Studio's upload page", () => u.p.url().includes("#/studio/up/video"), 30000).catch(() => {});
check("the old upload address opens Studio's", u.p.url().includes("#/studio/up/video"), u.p.url().split("#")[1]);
await says(u, ".st-up a[href='#/studio']", /Studio/).then(() => check("its back link is Studio's", true), e => check("its back link is Studio's", false, e.message));
await (await input(u, ".cw-up input[type=file][name=file]")).setInputFiles(one);
await (await within(u, ".cw-up input[name=title]")).fill("Evening boats in the harbour");
await (await within(u, ".cw-up textarea[name=body]")).fill("Three boats coming home at sunset, filmed from the old pier.");
await (await within(u, ".cw-up input[name=tags]")).fill("sea, boats");
await (await within(u, ".cw-up select[name=audience]")).selectOption("friends");
await (await input(u, ".cw-up input[name=subs]")).setInputFiles(`${dir}/en.vtt`);
await says(u, ".cw-up .foot", /Kept as a draft/, 20000).catch(() => {});
await u.p.waitForTimeout(1500);
let d = await kept(u);
check("it is a draft as it is filled in", d.length === 1 && d[0].title === "Evening boats in the harbour" && !d[0].begun, d.map(x => ({ ...x, thumb: x.thumb?.length })));
await again(u);
await goTo(u, "#/studio");
await says(u, ".st .drafts", /Evening boats/).catch(() => {});
check("after a refresh it is in Studio, not uploaded yet", /Evening boats in the harbour.*Not uploaded yet/.test(await words(u, ".st .drafts")), await words(u, ".st .drafts"));
await (await within(u, ".st .draft a.primary")).click();
await within(u, ".cw-up .anew");
const got = { title: await value(u, ".cw-up input[name=title]"), body: await value(u, ".cw-up textarea[name=body]"), tags: await value(u, ".cw-up input[name=tags]"), who: await value(u, ".cw-up select[name=audience]"), subs: await words(u, ".cw-up .subs") };
check("its details are back", got.title === "Evening boats in the harbour" && /old pier/.test(got.body) && got.tags === "sea, boats" && got.who === "friends" && /en\.vtt/.test(got.subs), got);
await (await input(u, ".cw-up .anew input[type=file]")).setInputFiles(other);
await says(u, ".cw-up .said", /not the file/).catch(() => {});
check("another file is said to be another", /Another\.mp4 is not the file.*Use this file instead/.test(await words(u, ".cw-up .said")), await words(u, ".cw-up .said"));
await (await input(u, ".cw-up .anew input[type=file]")).setInputFiles(one);
await u.p.waitForTimeout(1500);
check("one never begun waits for Publish", (await words(u, ".cw-up button.go")) === "Publish");

// 2. CUT OFF BY A REFRESH.
const sent = async pct => until(`${pct}% sent`, () => u.ev(async p => (await (await app.require("files")).uploads()).some(x => x.draft && x.done * 100 >= p), pct), 240000, { every: 200 }).catch(async e => {
  say("SO FAR", JSON.stringify(await u.ev(async () => ({ list: await (await app.require("publishing")).list(), uploads: await (await app.require("files")).uploads(), drafts: (await (await app.require("publishing")).drafts()).map(d => [d.title, d.sent, d.said]) })).catch(x => x.message), (k, v) => (k === "thumb" ? undefined : v)).slice(0, 900), await words(u, ".st-up"));
  throw e;
});
dialogs.length = 0;
await (await within(u, ".cw-up button.go")).click();
await sent(35);
await again(u);
check("the browser asks before the page is left", dialogs.includes("beforeunload"), dialogs);
await goTo(u, "#/studio");
await says(u, ".st .drafts", /sent · \d+%/).catch(() => {});
d = await kept(u);
check("stopped, it is in Studio with how much is sent", d.length === 1 && d[0].begun && d[0].sent >= 0.3 && d[0].sent < 1 && /not finished · [\d.]+ \wB of [\d.]+ \wB sent · \d+%/.test(await words(u, ".st .drafts")), { sent: d[0]?.sent, said: await words(u, ".st .drafts") });
await shot(u, "1-studio-drafts");
await (await within(u, ".st .draft a.primary")).click();
await within(u, ".cw-up .anew");
const status = async (what, x, sel, re) => { const got = await says(x, sel, re, 15000).then(() => null, () => words(x, sel)); check(`its status ${what}`, got === null, got ?? undefined); };
await status("on the page that continues it", u, ".st-up .cw-status", /^Draft, not published yet$/); // (who will see it: the dropdown says it, once)
await status("... which says that it is published by itself", u, ".cw-up .foot", /It is published automatically when the upload finishes/);
await shot(u, "2-continue");
// WHO SEES IT, chosen beside "Continue upload" and nowhere else.
const box = async (x, sel) => (await within(x, sel)).boundingBox();
const [sel, go] = [await box(u, ".cw-up .foot select[name=audience]"), await box(u, ".cw-up button.go")];
check("who sees it is a dropdown in one row with the button", Math.abs(sel.y + sel.height / 2 - go.y - go.height / 2) < 8 && go.x - sel.x - sel.width < 24, { sel, go });
check("... the only one", (await Promise.all(u.p.frames().map(f => f.locator(".cw-up select[name=audience]").count().catch(() => 0)))).reduce((a, b) => a + b) === 1);
const sofar = async () => words(u, ".cw-up .sofar");
const whoSees = async v => (await within(u, ".cw-up select[name=audience]")).selectOption(v);
const had = await sofar();
await whoSees("private");
await status("says nothing of who sees it", u, ".st-up .cw-status", /^Draft, not published yet$/);
check("friends or only you: what was sent still counts", /\d+% is already sent/.test(had) && (await sofar()) === had, [had, await sofar()]);
await whoSees("public");
await says(u, ".cw-up .sofar", /sent again from the start/).then(() => check("made public: it says the file is sent again", true), e => check("made public: it says the file is sent again", false, e.message));
await shot(u, "2b-continue-public");
// (Saves held for 15 s, as a slow node's are: the draft opened at once is still as it was left.)
await u.ev(async () => {
  const t = await (await app.require("storage")).table("uploads");
  const put = t.put;
  globalThis.landed = 0;
  t.put = async (...a) => (await new Promise(r => setTimeout(r, 15000)), await put.apply(t, a), void globalThis.landed++);
  globalThis.quick = () => (t.put = put);
});
await whoSees("private");
await u.p.waitForTimeout(300);
await whoSees("public");
await (await within(u, ".cw-up .foot button:text-is('Later')")).click();
await goTo(u, "#/studio");
await says(u, ".st .drafts", /Evening boats/).catch(() => {});
await (await within(u, ".st .draft a.primary")).click();
await within(u, ".cw-up .anew");
check("... opened before its save landed", (await u.ev(async () => globalThis.landed)) === 0);
check("left for later, the choice is kept", (await value(u, ".cw-up select[name=audience]")) === "public" && /sent again from the start/.test(await sofar()), [await value(u, ".cw-up select[name=audience]"), await sofar()]);
await until("saved", () => u.ev(async () => globalThis.landed > 0), 60000);
await u.ev(async () => globalThis.quick());
await whoSees("friends");
await until("all saved", () => u.ev(async () => (await (await app.require("publishing")).drafts())[0]?.who === "Your friends"), 60000);
await u.p.waitForTimeout(1500);
check("changed back, what was sent counts again", (await sofar()) === had, await sofar());
// (The choice saved too, behind those held above: a browser killed before that shows the one before it.)
await until("its choice saved", () => u.ev(async () => (await (await app.require("storage")).table("uploads")).rows().some(r => /^d\/[^/]+$/.test(r.key) && r.value && JSON.parse(r.value).audience === "friends")), 60000);
await u.p.setViewportSize({ width: 390, height: 844 });
await shot(u, "2c-continue-phone");
await u.p.setViewportSize({ width: 1280, height: 900 });
await (await input(u, ".cw-up .anew input[type=file]")).setInputFiles(one);
const on = await says(u, ".cw-up .going", /Uploading[^%]*?(\d+)%/, 40000).then(m => +m[1], () => null); // (the first share of the sending: what was sent before counts; the file is read and made ready before that)
check("its file chosen, it goes on at once, from where it was", on >= 25, on);
await status("while it is sent", u, ".st-up .cw-status", /^Uploading$/);
await shot(u, "3-going-on");
await sent(60);

// 3. CUT OFF AGAIN, THE BROWSER KILLED.
execFileSync("pkill", ["-9", "-P", String(process.pid)]);
b = null;
const v = await open("A2", "#/settings");
if (!(await v.ev(async () => !!(await (await app.require("auth")).check())))) await loginForm(v, PIN, (preset, l) => l.at(-1), { ms: 120000 });
await home(v);
await goTo(v, "#/studio");
await says(v, ".st .drafts", /sent · \d+%/).catch(() => {});
d = await kept(v);
check("after the browser was killed the draft is there, further on", d.length === 1 && d[0].sent >= 0.5, { drafts: d.map(x => [x.sent, x.sents]), uploads: await v.ev(async () => (await app.require("files")).uploads()) });
const task = await until("the task", () => v.ev(async () => (await (await app.require("tasks")).list()).find(t => /not finished/.test(t.what))), 40000).catch(() => null);
check("the header's list says it too, and opens it", /sent · \d+%|% sent/.test(task?.where) && task.href === `#/studio/up/video/draft/${d[0]?.id}`, task && { what: task.what, where: task.where, href: task.href });
// (Picked as if it were new: the draft is found by the file.)
await goTo(v, "#/studio/up/video");
await (await input(v, ".cw-up input[type=file][name=file]")).setInputFiles(one);
await says(v, ".cw-up .foot", /started this one before/).catch(() => {});
check("the same file picked anew finds its draft", (await value(v, ".cw-up input[name=title]")) === "Evening boats in the harbour" && /Continue upload/.test(await words(v, ".cw-up .foot")), await words(v, ".cw-up .foot"));
// (Now for everyone, with part of it sent for friends: sent again under its own key, and nothing of the first stays.)
await (await within(v, ".cw-up select[name=audience]")).selectOption("public");
await (await within(v, ".cw-up button.go")).click();
await says(v, ".cw-up .going", /Published/, 240000);
await status("once it is up", v, ".st-up .cw-status", /^Published Everyone sees it$/);
await shot(v, "4-published");
const it = await v.ev(async () => {
  const items = await app.require("items");
  const [i] = await items.list({ by: (await (await app.require("space")).account()).id }, "new", ["video", "movie", "clip"]).catch(() => []);
  const [x] = i ? [i] : await items.feed({ yours: true }, { kinds: ["video", "movie"], sort: "new", window: "all" });
  return x && { title: x.title, body: x.body, tags: x.meta?.tags, pub: (await items.placeOf(x.ref)).public, captions: (await (await app.require("caption-store")).tracksFor(x.ref)).length };
});
check("published with its details", it?.title === "Evening boats in the harbour" && /old pier/.test(it.body) && it.tags?.join() === "sea,boats" && it.pub === true && it.captions === 1, it);
// (What was kept of it goes just after "Published" is said, with the last of its pieces stored.)
await until("nothing kept of it", async () => (await rows(v)) === 0, 60000).catch(() => {});
check("no draft and nothing of its upload is left", (await kept(v)).length === 0 && (await rows(v)) === 0, { drafts: (await kept(v)).length, rows: await rows(v) });

// 4. EACH KIND.
ff("-f", "lavfi", "-i", `mandelbrot=s=900x600`, "-frames:v", "1", `${dir}/Harbour lights.png`);
ff("-f", "lavfi", "-i", "sine=330:d=20", "-c:a", "aac", "-metadata", "title=Low tide", "-metadata", "artist=The Piers", `${dir}/Low tide.m4a`);
writeFileSync(`${dir}/Tide tables.pdf`, `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 400]>>endobj\ntrailer<</Root 1 0 R>>`);
for (const [type, name] of [["image", "Harbour lights.png"], ["audio", "Low tide.m4a"], ["book", "Tide tables.pdf"]]) {
  await goTo(v, `#/studio/up/${type}`);
  await v.p.waitForTimeout(700);
  await (await input(v, ".cw-up input[type=file][name=file]")).setInputFiles(`${dir}/${name}`);
  await until(`${type}: kept`, async () => (await kept(v)).some(x => x.domain === type), 25000).then(() => check(`${type}: a draft too`, true), e => check(`${type}: a draft too`, false, e.message));
}
await v.p.waitForTimeout(1500);
await goTo(v, "#/studio");
await until("three drafts", async () => /Harbour/.test(await words(v, ".st .drafts")) && /Low tide/.test(await words(v, ".st .drafts")), 20000).catch(() => {});
await status("in Studio's list, a draft", v, ".st .draft .cw-status", /^Draft, not published yet /);
await status("in Studio's list, a published one", v, ".st .line:not(.top) .cw-status", /^Published Everyone sees it$/);
await shot(v, "5-all-kinds");
await v.p.setViewportSize({ width: 390, height: 844 });
await shot(v, "6-phone");
await v.p.setViewportSize({ width: 1280, height: 900 });
const kinds3 = await kept(v);
for (const d of kinds3) {
  await goTo(v, `#/studio/up/${d.domain}/draft/${d.id}`);
  await until("its page", async () => (await value(v, ".cw-up input[name=title]").catch(() => "")) === d.title, 15000).catch(() => {});
  await status(`of a draft: ${d.domain}`, v, ".st-up .cw-status", /^Draft, not published yet$/);
  if (d.domain === "book") await shot(v, "7-book");
}
await goTo(v, "#/studio");
await (await within(v, ".st .line a.it")).click();
await status("on the page that edits it", v, ".st .cw-head .cw-status", /^Published$/);
await shot(v, "8-edit");
await goTo(v, "#/studio");
await within(v, ".st .draft button.danger");
const n = (await kept(v)).length;
await (await within(v, ".st .draft button.danger")).click();
await (await within(v, "dialog button:has-text('Delete'), .cw-ask button:has-text('Delete')", 8000).catch(() => within(v, "button:has-text('Delete'):not(.danger)", 5000))).click();
await until("one fewer", async () => (await kept(v)).length === n - 1, 15000).then(() => check("a draft is deleted", true), () => check("a draft is deleted", false, n));
console.log("RESULT", fails.length ? `FAIL ${fails.length}: ${fails.join("; ")}` : "PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
