// THE PARTS OF AN UPLOAD, in Studio (`upload-parts`, `media-parts`, `files-mend`; owner 2027-01-02: "It should show which components
// is available. And user select which components they want to repair or reupload"). A film whose 360p lost a few pieces and whose
// 720p lost too many: each is said so; Repair puts the first back with no file, and says the second needs it; another film is
// known as another, and nothing is sent until its person says so; the film itself brings 720p back, only what was missing sent. What was never made is made when chosen. A photo that lost
// too much comes back from the same photo. Another node then finds all of it.
//   node k201-upload-parts.mjs <fresh>          (needs ffmpeg; SHOTS=<dir>: pictures of it)
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, got === undefined ? "" : JSON.stringify(got)?.slice(0, 900)), ok || fails.push(what));
const dir = mkdtempSync("/tmp/k201-");
const seed = [...fresh].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 1e6, 7);
const ff = (...a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a]);
const film = (name, n) => (ff("-f", "lavfi", "-i", "testsrc2=s=1280x720:r=24:d=20", "-f", "lavfi", "-i", "sine=440:r=48000:d=20", "-vf", `noise=alls=20:allf=t:all_seed=${seed + n}`, "-c:v", "libx264", "-preset", "ultrafast", "-b:v", "3M", "-maxrate", "3M", "-bufsize", "3M", "-g", "48", "-pix_fmt", "yuv420p", "-c:a", "aac", `${dir}/${name}`), `${dir}/${name}`);
const [harbour, other] = [film("Harbour at dawn.mp4", 1), film("Another film.mp4", 2)];
const photo = `${dir}/Market.png`;
ff("-f", "lavfi", "-i", "testsrc2=s=1600x1000:d=1", "-vf", `noise=alls=60:all_seed=${seed}`, "-frames:v", "1", photo);

const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME, args: ["--autoplay-policy=no-user-gesture-required"] });
async function open(port, label, hash) {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 1000 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 })).newPage();
  p.on("dialog", d => d.accept().catch(() => {}));
  await traced(p, label, TRACE);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  return { p, f: p.frameLocator("#app"), ev: (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg) };
}
const [A, G] = await Promise.all([open(process.env.PORT_A ?? 17692, "A", "#/settings"), open(process.env.PORT_G ?? 17693, "G", "#/")]);
if (await A.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) {
  await A.ev(async () => (await app.require("auth")).logout()).catch(() => {});
  await A.p.reload();
  await pageReady(A.p);
}
await register(A, `${fresh}1`, { say: () => {} });
say("registered");
const shot = async name => process.env.SHOTS && (await A.p.waitForTimeout(700), A.p.screenshot({ path: `${process.env.SHOTS}/${name}.png` }));

// UPLOADED WITH LOSSES: pieces said to be stored and never sent — the nth asks of a file whose name fits (`lose`: [[pattern, [n …]]]).
// `all`: the film's other versions are made too, as in a page that stays open.
const upload = (path, { title, kind, lose, all = false }) => A.ev(async ({ data, name, type, title, kind, lose, all, code }) => {
  const load = async t => (await import(URL.createObjectURL(new Blob([t], { type: "text/javascript" })))).start;
  const ctx = over => { const c = { require: async n => over[n] ?? app.require(n), optional: async (_w, p, f) => { try { return await (typeof p === "function" ? p() : p); } catch { return typeof f === "function" ? f() : f; } }, background: (_w, p) => Promise.resolve(p).catch(e => console.error("probe", e)), total: (_w, _e, f) => f, cache: (m, k, f) => (m.has(k) || m.set(k, f()), m.get(k)), say: e => e?.message, log() {}, failed: (_w, e) => console.error("probe", e), every() {} }; return c; };
  const node = await app.require("node");
  let [now, n, lost] = ["", 0, {}];
  const ask = (frames, want, what, ...rest) => {
    const r = lose.find(([re]) => new RegExp(re).test(now));
    if (r?.[1].includes(n++)) return (lost[now] = (lost[now] ?? 0) + 1), Promise.resolve({ kind: "put" });
    return node.ask(frames, want, what, ...rest);
  };
  const own = await (await load(code.files))(ctx({ node: { ...node, ask } }));
  const files = { ...own, put: (f, o) => ((now = f.name), (n = 0), own.put(f, o)) };
  const file = new File([await (await fetch(data)).blob()], name, { type });
  const items = await app.require("items");
  let ref;
  if (kind === "image") ref = await files.put(file, { public: true, app: "image", inline: false });
  else {
    const studio = await (await load(code.studio))(ctx({ files, lifecycle: { job() {} }, ...(all ? {} : { items: { ...items, onChange() {} } }) }));
    ref = await studio.make(file, { public: true, app: "video" });
  }
  const item = await items.submit({ kind, title, body: "", files: [ref], audience: "public", meta: {} });
  if (all) for (let i = 0; i < 90; i++) {
    await new Promise(r => setTimeout(r, 1000));
    const m = await (await app.require("video-player")).manifest((await items.get(item)).files[0]).catch(() => null);
    if (m && !m.pending.length) break;
  }
  return { item, lost };
}, { data: `data:application/octet-stream;base64,${readFileSync(path).toString("base64")}`, name: path.split("/").at(-1), type: kind === "image" ? "image/png" : "video/mp4", title, kind, lose, all, code: Object.fromEntries([["files", "files"], ["studio", "video-studio"]].map(([k, f]) => [k, readFileSync(new URL(`../../packages/${f}.js`, import.meta.url), "utf8")])) });

// THE PANEL, as it is read: { part: [its name, its words] }, and its line.
const frame = async () => { for (const f of A.p.frames()) if (await f.locator(".cw-parts").count().catch(() => 0)) return f; };
const panel = async () => (await frame())?.evaluate(() => ({ parts: Object.fromEntries([...document.querySelectorAll(".cw-parts [data-part]")].map(r => [r.dataset.part, `${r.querySelector("b").textContent} | ${r.querySelector(".is").textContent}${r.querySelector("input").checked ? " | chosen" : ""}`])), line: document.querySelector(".cw-parts .job")?.textContent ?? "", adding: document.querySelector(".cw-parts .adding")?.textContent ?? "", chose: document.querySelector(".cw-parts .chose:not([hidden])")?.innerText ?? "", top: document.querySelector(".cw-parts .top")?.textContent ?? "" })).catch(() => null);
const goTo = async ref => (await A.ev(() => (location.hash = "#/studio")), await A.p.waitForTimeout(500), await A.ev(r => (location.hash = `#/studio/e/${encodeURIComponent(r)}`), ref));
const looked = (what, ok, ms = 120000) => until(what, async () => { const x = await panel(); return x && ok(x) ? x : null; }, ms, { every: 400 }).catch(async () => ({ late: true, ...(await panel()) }));
const settled = () => looked("looked at", x => /^A few pieces/.test(x.top) && !/Looking|Not looked/.test(Object.values(x.parts).join()));
const chosen = re => looked(`chosen: ${re}`, x => re.test(x.chose), 60000);
const over = re => looked(`over: ${re}`, x => re.test(x.line), 240000);
const choose = async (...ids) => { const f = await frame(); for (const r of await f.locator(".cw-parts [data-part]").all()) { const id = await r.getAttribute("data-part"); const t = r.locator("input"); if (await t.isEnabled()) await t.setChecked(ids.includes(id)); } };
const again = async path => (await frame()).locator(".cw-parts input[name=again]").setInputFiles(path);
const whole = (u, ref) => u.ev(async ref => {
  const [items, player, files] = await Promise.all(["items", "video-player", "files"].map(n => app.require(n)));
  const it = await items.get(ref);
  if (!it) return null;
  const f = it.files[0];
  if (!/craftworks/.test(f.type)) return { file: (await files.look(f)).s };
  const m = await player.manifest(f);
  return { list: (await files.look(f)).s, source: m.source ? (await files.look(m.source)).s : null, ...Object.fromEntries(await Promise.all(m.renditions.map(async r => [r.height, (await files.look(r.ref)).s]))) };
}, ref);

// 1. THE FILM.
const one = await upload(harbour, { title: "Harbour at dawn", kind: "video", all: true, lose: [["360p", [2, 5, 9, 20]], ["720p", [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]]] });
say("the film is up", one);
await goTo(one.item);
let x = await settled();
check("its parts, each as it is", /^360p \| Available/.test(x.parts["avc-360"]) && /^720p \| Needs you: .*missing.* chosen$/.test(x.parts["avc-720"]) && /Not kept/.test(x.parts.original), x);
await shot("1-parts");
await choose("avc-360", "avc-720");
await (await frame()).locator(".cw-parts .mend").click();
x = await looked("at work", x => /Being repaired now: looking for each piece/.test(Object.values(x.parts).join()), 20000);
check("the part it is at says its step, the other waits", !x.late && /Waiting its turn|\| Available/.test(Object.values(x.parts).join()), x);
await shot("2-repairing");
x = await over(/put back|Nothing was missing/);
check("repaired without the file where enough is left, and said where not", /4 missing pieces put back/.test(x.line) && /Too little is left of 720p/.test(x.line) && /4 pieces put back/.test(x.parts["avc-360"]) && /missing.*chosen/i.test(x.parts["avc-720"]), x);
await shot("3-repaired");
await choose("avc-720");
await again(other);
x = await chosen(/is another file/);
check("another film is known, and nothing is sent yet", !x.late && /the rest stays as it is/.test(x.chose) && ["avc-360", "avc-720"].every(id => /chosen$/.test(x.parts[id])) && !/chosen$/.test(x.parts.original), x);
await shot("3b-another");
await (await frame()).locator(".cw-parts .chose button", { hasText: "Cancel" }).click();
await choose("avc-720");
await again(harbour);
x = await looked("the same film looked at", x => /Being uploaded now/.test(Object.values(x.parts).join()), 30000);
await shot("4-again");
x = await over(/parts? uploaded/);
check("the film itself brings 720p back", !x.late && /^720p \| Available/.test(x.parts["avc-720"]), x);
await shot("5-whole");
await choose("original");
await again(harbour);
x = await looked("the original kept", x => /parts? uploaded/.test(x.line) && /Available/.test(x.parts.original), 120000);
check("what was not kept is added when chosen", !x.late, x);
let g;
await until("all of it, elsewhere", async () => { g = await whole(G, one.item); return g && g.source && Object.values(g).every(s => s === "whole"); }, 90000, { every: 3000 }).catch(() => {});
check("another node finds all of it", g?.source === "whole" && g[360] === "whole" && g[720] === "whole" && g.list === "whole", g);

// 2. A VERSION NOT MADE: the page closed before it was.
const two = await upload(other, { title: "Left part way", kind: "video", lose: [] });
await goTo(two.item);
x = await settled();
check("a version still to be made says so", /^720p \| Needs you: not added yet/.test(x.parts["avc-720"]), x.parts);
await choose("avc-720");
check("... and is not repaired, having nothing", await (await frame()).locator(".cw-parts .mend").isDisabled());
await again(other);
x = await looked("720p made", x => /parts? uploaded/.test(x.line) && /^720p \| Available/.test(x.parts["avc-720"]), 120000);
check("... and is made from the same file", !x.late, x);

// 3. A PHOTO, one file.
const three = await upload(photo, { title: "Market", kind: "image", lose: [["png", Array.from({ length: 40 }, (_, i) => i)]] });
await goTo(three.item);
x = await settled();
check("a photo that is gone", /^The photo \| Needs you: missing/.test(x.parts.file), x);
await shot("6-photo");
await choose("file");
await again(photo);
x = await over(/parts? uploaded|another/);
check("... comes back from the same photo", /parts? uploaded/.test(x.line), x);
await until("the photo, elsewhere", async () => (g = await whole(G, three.item))?.file === "whole", 60000, { every: 3000 }).catch(() => {});
check("... for another node too", g?.file === "whole", g);

// 4. A PHONE.
if (process.env.SHOTS) {
  await A.p.setViewportSize({ width: 390, height: 844 });
  await goTo(one.item);
  await settled();
  await shot("7-phone");
  const wide = await (await frame()).evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check("nothing wider than a phone", wide <= 0, wide);
}
console.log("RESULT", fails.length ? `FAIL ${fails.length}: ${fails.join("; ")}` : "PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
