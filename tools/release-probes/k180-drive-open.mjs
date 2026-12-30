// WHAT DRIVE LISTS, OPENED (12-30, onlyabrak: a large picture put in a website opened as "This app did not start: that person
// has no key log yet"): one sent in Chat, by a comment or in a website is no item, and was given an item's page. Each kind
// Drive lists is pressed, in the grid and in the list: what has a page opens it, the others open here, whole. The address
// such a file had before, opened: Drive, with no error.
//   node k180-drive-open.mjs <fresh, 4 letters or more>        (one node, 17691; SHOTS=<dir>: pictures)
import fs from "node:fs";
const { SITE, pageReady, register, until } = await import(new URL("./trace.mjs", import.meta.url));
const { chromium } = await import(process.env.PLAYWRIGHT);
const [fresh = `d${Date.now().toString(36)}`] = process.argv.slice(2);
const { SHOTS } = process.env;
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : String(JSON.stringify(got)).slice(0, 600)), ok || fails.push(what), ok);
const stop = e => (console.log("CRASH", e.stack ?? e), process.exit(1));
process.on("uncaughtException", stop), process.on("unhandledRejection", stop);
const b = await chromium.launch(SHOTS ? {} : { executablePath: process.env.CHROME });
const p = await (await b.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: SHOTS ? 2 : 1 })).newPage();
const frames = () => p.frames().slice(1);
const ev = (f, a) => frames().find(x => x.url() !== "about:srcdoc").evaluate(f, a);
const A = { p, f: p.frameLocator("#app"), ev };
const load = async at => (await p.goto("about:blank"), await p.goto(`http://127.0.0.1:17691/v1/contract/web/${SITE}/?fresh=${fresh}${Date.now()}${at}`, { timeout: 180000 }), await pageReady(p));
const shot = async n => SHOTS && (await p.waitForTimeout(500), await p.screenshot({ path: `${SHOTS}/${n}.png` }));
const see = (sel, ms = 30000) => until(sel, async () => { for (const f of frames()) { const l = f.locator(sel).first(); if (await l.isVisible().catch(() => false)) return l; } return null; }, ms, { every: 200 });
const words = async () => (await Promise.all(frames().map(f => f.evaluate(() => document.body?.innerText ?? "").catch(() => "")))).join("\n");
await load("#/settings");
if (!(await ev(async () => !!(await (await app.require("space")).account())))) await register(A, `${fresh}-a1`, { called: "alice", say: () => {} });

// ONE OF EACH: in a website (a large one, as Builder keeps it), in a chat, in a comment, a document by mail's way; a photo, a post's, and Drive's own.
const sample = JSON.parse(fs.readFileSync(new URL("../../packages/site-samples.json", import.meta.url), "utf8"))[0].site;
const units = { site: JSON.stringify({ ...sample, name: "Shots", files: [], parts: {}, master: { kids: [] }, layouts: [], pages: undefined, order: ["home"] }), "page:home": JSON.stringify({ id: "home", name: "Start", kids: [] }) };
await ev(async ([units, fresh]) => {
  const [sites, items, files, drive, uploaded, images] = await Promise.all(["sites", "items", "files", "drive-store", "uploaded", "image-studio"].map(n => app.require(n)));
  const draw = async (name, w, h) => {
    const c = Object.assign(document.createElement("canvas"), { width: w, height: h });
    const x = c.getContext("2d");
    const d = x.createImageData(w, h);
    for (let o = 0; o < d.data.length; o += 65536) crypto.getRandomValues(d.data.subarray(o, Math.min(o + 65536, d.data.length)));
    for (let i = 3; i < d.data.length; i += 4) d.data[i] = 255;
    x.putImageData(d, 0, 0);
    return new File([await new Promise(r => c.toBlob(r, "image/png"))], `${name}-${fresh}.png`, { type: "image/png" });
  };
  const put = async (name, app_, w = 400, h = 300) => { const f = await draw(name, w, h); return { ...(await files.put(f, { app: app_ })), preview: await images.thumbnail(f) }; };
  const big = await draw("website", 1400, 900);
  window.id = await sites.make({ units, pictures: { p1: big }, added: { p1: big.name } });
  await sites.saved(window.id);
  await uploaded.note([await put("chat", "chat")], { app: "chat" });
  await uploaded.note([await files.put(new File(["words ".repeat(9000)], `paper-${fresh}.txt`, { type: "text/plain" }), { app: "mail" })], { app: "mail" });
  const post = await items.submit({ title: "A post", body: "x", kind: "post", files: [await put("post", "board")], audience: "private" });
  await items.comment(post, post, "a comment", { files: [await put("comment", "board")] });
  await items.submit({ title: "A photo", body: "", kind: "photo", files: [await put("photo", "photo")], audience: "private" });
  await drive.upload(await draw("own", 400, 300), { from: { app: "drive" } });
}, [units, fresh]);
const listed = () => ev(async fresh => (await (await app.require("drive-store")).list(null)).filter(r => r.ref.name.includes(fresh)).map(r => ({ name: r.ref.name.split("-")[0], id: r.id, folder: r.folder, sent: !!r.sent, page: r.page ?? null, size: r.ref.size })), fresh);
const KINDS = ["website", "chat", "paper", "post", "comment", "photo", "own"];
const rows = await until("all in Drive", async () => { const l = await listed(); return KINDS.every(k => l.some(r => r.name === k)) && l; }, 100000).catch(listed);
check("Drive has one of each", KINDS.every(k => rows.filter(r => r.name === k).length === 1), rows);
say("the website's picture:", rows.find(r => r.name === "website")?.size, "bytes");

// PRESSED, each: in the grid, then in the list.
const WRONG = /did not start|no key log|not here: removed/;
async function pressed(r, list) {
  const how = `${r.name}, in the ${list ? "list" : "grid"}`;
  await load(`#/drive/f${r.folder}`);
  if (list) await (await see('button[title="Show as a list"]')).click();
  const tile = await see(list ? `.cw-rows :is(a, div, button).go:has-text("${r.name}-${fresh}"), .cw-rows a:has-text("${r.name}-${fresh}")` : `.cw-file[title="${r.name}-${fresh}.${r.name === "paper" ? "txt" : "png"}"] .pic`);
  const saved = r.name === "paper" ? p.waitForEvent("download", { timeout: 30000 }).then(d => d.suggestedFilename(), () => null) : null;
  await tile.click();
  const got = await until("opened", async () => {
    const w = await words();
    if (WRONG.test(w)) return w.match(/[^\n]*(did not start|no key log|not here: removed)[^\n]*/)[0];
    if (saved) return (await Promise.race([saved, new Promise(y => setTimeout(y, 200))])) ? "saved" : null;
    for (const f of frames()) {
      const s = await f.evaluate(() => ({ here: [...document.querySelectorAll("dialog.cw-att-full[open] img")].some(i => i.naturalWidth > 300), at: location.hash })).catch(() => null);
      if (s?.here) return "here";
    }
    const at = await ev(() => location.hash);
    return /\/p\//.test(at) && (await p.locator("body").count()) && (w.includes(`${r.name}-${fresh}`) || /A post|A photo/.test(w)) ? "its page" : null;
  }, 45000).catch(() => "nothing opened");
  check(`${how}: ${got}`, got === (r.name === "paper" ? "saved" : r.sent ? "here" : "its page"), got);
  if (!list && r.name === "website") await shot("website-picture");
}
for (const r of rows) for (const list of [false, true]) await pressed(r, list);

// THE ADDRESS ONE HAD BEFORE.
await load(`#/drive/p/${encodeURIComponent(rows.find(r => r.name === "website").id)}`);
const old = await until("Drive", async () => { const w = await words(); return WRONG.test(w) ? "an error" : (await ev(() => location.hash)) === "#/drive" && /Images/.test(w) && "Drive"; }, 45000).catch(() => "neither");
check(`the address from before: ${old}`, old === "Drive", old);
console.log(fails.length ? `RESULT FAIL (${fails.length})` : "RESULT PASS");
process.exit(fails.length ? 1 : 0);
