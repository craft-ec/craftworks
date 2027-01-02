// EVERY UPLOAD IN DRIVE, AND PUT AGAIN WHERE ONE WRITES (`uploaded`, `drive-store`, `insert-panel`): A (fx) sends a picture
// in a chat, a note, a space's post, a public post and a comment; Drive lists each once. In a new public post, ＋ Insert
// gives them back: one already public at once, a private one only after the question, neither sent again; a visitor (fy)
// sees both. In Chat one goes as a card. Each displayed or attached, and changed afterwards; earlier posts as they were. One sent in a chat is taken off Drive and stays off.
//   node k154-uploads.mjs <fresh>          (SHOTS=<dir>: pictures;  PICS=<dir>: six .jpg to use, else drawn)
import { readFileSync, readdirSync } from "node:fs";
import { SITE, pageReady, register, until } from "./trace.mjs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const [fresh = Date.now()] = process.argv.slice(2);
const { SHOTS, PICS } = process.env;
const t0 = Date.now();
const say = (...a) => console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s`, ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : String(JSON.stringify(got)).slice(0, 900)), ok || fails.push(what), ok);
const stop = e => (console.log("CRASH", e.stack), process.exit(1));
process.on("uncaughtException", stop), process.on("unhandledRejection", stop);
// (The browser's own headless: with `executablePath` a frame drew at half its size at two pixels a point, 12-29.)
const b = await chromium.launch(SHOTS ? {} : { executablePath: process.env.CHROME });
async function open(port, at, vp = { width: 1280, height: 860 }, more = {}) {
  const p = await (await b.newContext({ viewport: vp, deviceScaleFactor: SHOTS ? 2 : 1, ...more })).newPage();
  p.on("pageerror", e => check("no error on the page", false, e.message));
  p.on("console", m => /not granted|refused/i.test(m.text()) && check("nothing refused to an app", false, m.text().slice(0, 300)));
  const page = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  const u = { p, f: p.frameLocator("#app"), ev: (fn, arg) => page().evaluate(fn, arg) };
  u.load = async at => (await p.goto("about:blank"), await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${Date.now()}${at}`), await pageReady(p));
  u.go = async h => (await u.ev(h => void (location.hash = h), h), await p.waitForTimeout(500));
  // What shows, in the page or an app's frame.
  u.see = (sel, ms = 30000) => until(sel, async () => { for (const f of p.frames().slice(1)) { const l = f.locator(sel).first(); if (await l.isVisible().catch(() => false)) return l; } return null; }, ms, { every: 200 });
  u.press = async (sel, ms) => (await u.see(sel, ms)).click();
  u.shot = async n => SHOTS && (await p.waitForTimeout(700), await p.screenshot({ path: `${SHOTS}/${n}.png` }));
  await u.load(at);
  return u;
}
const A = await open(process.env.PORT_A ?? 17691, "#/chat");
if (!(await A.ev(async () => !!(await (await app.require("space")).account())))) await register(A, `p${fresh}`, { called: "alice", say });
// SIX PICTURES, no two runs' alike (each upload is known by what is in it).
const NAMES = ["harbour-at-dusk", "pine-ridge", "desert-road", "snow-field", "red-boathouse", "tea-garden"];
const pics = {};
for (const [i, n] of NAMES.entries()) {
  const from = PICS && readdirSync(PICS).includes(`${n}.jpg`) ? readFileSync(`${PICS}/${n}.jpg`).toString("base64") : await A.ev(i => { const c = Object.assign(document.createElement("canvas"), { width: 640, height: 480 }); const x = c.getContext("2d"); x.fillStyle = `hsl(${i * 60} 70% 50%)`; x.fillRect(0, 0, 640, 480); return c.toDataURL("image/jpeg").split(",")[1]; }, i);
  pics[n] = { name: `${n}-${fresh}.jpg`, mimeType: "image/jpeg", buffer: Buffer.concat([Buffer.from(from, "base64"), Buffer.from(`${n}${fresh}`)]) };
}
if (PICS) for (const n of NAMES) pics[n].name = `${n}.jpg`;
const name = n => pics[n].name;
const drive = (sp = null) => A.ev(async sp => { const s = sp && (await (await app.require("space")).mine()).find(x => x.id === sp); return (await (await app.require("drive-store")).list(s || null)).map(r => ({ n: r.ref.name, h: r.ref.h ?? r.ref.root ?? r.ref.inline?.slice(-40), where: r.where ?? null, pub: r.pub, at: r.at, ids: [r.ref.h, r.ref.id, r.ref.root].map(x => x?.slice(0, 8)), id: r.id.slice(-24) })); }, sp);
const start = Date.now();
const mine = async () => (await drive()).filter(r => r.at > start - 5000);

// ONE: a picture sent in each place.
const sid = await A.ev(async () => (await (await app.require("space")).create("server", "Walkers")).id);
await A.go(`#/s/${sid}/chat`);
await until("the composer", () => A.f.locator('.cw-room .compose .rich[contenteditable=true]').count(), 60000);
await A.press(".cw-room .compose button.insert");
await (await A.see("dialog.cw-insert")).locator("input[type=file]").setInputFiles(pics["harbour-at-dusk"]);
await until("the chat's picture up", () => A.f.locator(".cw-room .compose .rich .media img").count(), 40000);
await A.f.locator(".cw-room .compose .rich").focus();
await A.p.keyboard.type("Look at this");
await A.p.keyboard.press("Enter");
const made = async (n, app_, o) => A.ev(async ([app_, sid, pub, n, b64]) => { const f = new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], n, { type: "image/jpeg" }); const sp = sid ? (await (await app.require("space")).mine()).find(s => s.id === sid) : null; return (await app.require("image-studio")).make(f, { space: sp, app: app_, public: pub }); }, [app_, o.sid ?? null, !!o.pub, name(n), pics[n].buffer.toString("base64")]);
const refs = [await made("pine-ridge", "note", {}), await made("desert-road", "board", { sid }), await made("snow-field", "board", { pub: true }), await made("red-boathouse", "board", { pub: true })];
await A.ev(async ([sid, r1, r2, r3, r4]) => {
  const it = await app.require("items");
  await it.submit({ title: "Weekend walk", body: "note", kind: "note", files: [r1], audience: "private" });
  await it.submit({ board: sid, title: "The desert road", body: "x", kind: "post", files: [r2], audience: "members" });
  const p = await it.submit({ title: "First snow", body: "x", kind: "post", files: [r3], audience: "public" });
  await it.comment(p, p, "a comment", { files: [r4] });
}, [sid, ...refs]);
say("a picture in a chat, a note, a space's post, a public post, a comment");
// (Asked as Drive asks. A comment's or an earlier message's own is looked for a minute after the last look at most.)
const first = NAMES.slice(0, 5).map(name);
const all = await until("every upload in Drive", async () => { const l = await mine(); return first.every(n => l.some(r => r.n === n)) && l; }, 75000).catch(() => null);
check("Drive has all five", !!all, all ?? (await mine()));
check("each once", (all ?? []).length === 5, all);
check("the chat's says where it was sent", all?.find(r => r.n === first[0])?.where === "Sent in Chat", all);

// TWO: ＋ Insert in a public post.
const tileOf = n => `dialog.cw-insert .up[title="${name(n)}"]`;
const insert = async () => (await A.press("form.cw-pub button.insert, form.cw-pub .insert button"), await A.see("dialog.cw-insert"));
await A.go("#/board/submit");
await (await A.see("form.cw-pub input[name=title], form.cw-pub input.title, form.cw-pub input[type=text], form.cw-pub input:not([type])")).fill("Two good days out");
const rich = await A.see("form.cw-pub .rich[contenteditable=true]");
await rich.click();
await A.p.keyboard.type("Snow, then the ridge. ");
await insert();
await A.see(tileOf("snow-field"));
await A.shot("insert");
await A.press(tileOf("snow-field"));
const inText = async () => rich.evaluate(e => [...e.querySelectorAll("img")].map(i => i.naturalWidth > 0));
check("a public one goes in at once", !!(await until("in the text", async () => (await inText()).length === 1, 15000).catch(() => null)), await rich.innerHTML());
await insert();
await A.press(tileOf("pine-ridge"));
const asked = await A.see(".cw-ask", 8000).catch(() => null);
check("a private one is asked about", /private now/.test((await asked?.innerText()) ?? ""), null);
await A.shot("insert-private");
await A.press(".cw-ask button:has-text('Insert anyway')");
check("…and goes in on a yes", !!(await until("in the text", async () => (await inText()).length === 2, 30000).catch(() => null)), await rich.innerHTML());
await insert();
await A.press(tileOf("snow-field"));
check("the same one a second time", !!(await until("in the text", async () => (await inText()).length === 3, 15000).catch(() => null)), await rich.innerHTML());
await A.shot("inserted");
await A.press("form.cw-pub button.primary, form.cw-pub button[type=submit]");
const post = await until("published", () => A.ev(async start => { const items = await app.require("items"); const it = (await items.feed({ yours: true }, { kinds: ["post"], sort: "new", window: "all" })).find(x => x.title === "Two good days out" && x.at > start); return it && { ref: it.ref, link: items.linkOf(it.ref, "post"), files: it.files.map(f => [f.name, f.h ?? f.root, f.root ?? null]) }; }, start), 60000);
check("two files on it, one of them put in twice", post.files.length === 2, post);
check("the public one was not sent again", post.files.some(f => f[2] === (refs[2].root ?? null) && f[0] === name("snow-field")), [post, refs[2].root]);
const listed = await mine();
const after = listed.map(r => r.n);
check("Drive has each once still", after.length === 5 && new Set(after).size === 5, listed);

// THREE: a visitor on another node sees both.
const V = await open(process.env.PORT_G ?? 17692, post.link.slice(post.link.indexOf("#")));
const seen = await until("the visitor's pictures", async () => { for (const f of V.p.frames().slice(1)) { const n = await f.evaluate(() => [...document.querySelectorAll("img")].filter(i => i.naturalWidth > 100).length).catch(() => 0); if (n >= 2) return n; } return 0; }, 45000).catch(() => 0);
check("a visitor sees both pictures", seen >= 2, seen);
await V.shot("visitor");
await V.p.context().close();

// FOUR: ＋ Insert in Chat, attached: a card in the message; a file sent from this device through the panel.
await A.go(`#/s/${sid}/chat`);
await until("the composer", () => A.f.locator('.cw-room .compose .rich[contenteditable=true]').count(), 60000);
await A.press(".cw-room .compose button.insert");
await A.press('.cw-insert .cw-aspick button:has-text("Attach")');
await A.press(tileOf("red-boathouse"));
await A.see(`.cw-room .compose .rich .cw-tcard:has-text("${name("red-boathouse")}")`);
await A.f.locator(".cw-room .compose .rich").focus();
await A.p.keyboard.press("Enter");
check("a file without words, sent in Chat as a card", !!(await until("sent", () => A.f.locator(`.cw-room .cw-md:not([contenteditable]) .cw-tcard:has-text("${name("red-boathouse")}")`).count(), 30000).catch(() => null)));
await A.go("#/board/submit");
await insert();
await (await A.see("dialog.cw-insert")).locator("input[type=file]").setInputFiles(pics["tea-garden"]);
await A.press(".cw-pub-dialog button.primary, dialog[open] form.cw-pub button.primary, dialog[open] button:has-text('Publish')", 20000).catch(e => say("no form over the editor:", e.message));
check("one from this device goes in", !!(await until("in Drive", async () => (await mine()).filter(r => r.n === name("tea-garden")).length === 1, 60000).catch(() => null)), await mine());

// FIVE: what they wrote, by word and by link.
await A.go("#/board");
await A.go("#/board/submit");
await insert();
await A.press('dialog.cw-insert .tabs button:has-text("What you wrote")');
await A.see('dialog.cw-insert .rows button:has-text("Two good days out")');
await A.shot("insert-wrote");
await (await A.see("dialog.cw-insert input[type=search]")).fill(post.link);
check("a link finds its one item", !!(await until("found", async () => (await A.f.locator("dialog.cw-insert .rows button").count()) === 1, 15000).catch(() => null)));
await A.press("dialog.cw-insert .rows button");
check("…and it goes in the text", !!(await until("in the text", async () => (await (await A.see("form.cw-pub .rich")).innerText()).includes("Two good days out") || (await (await A.see("form.cw-pub .rich")).innerHTML()).includes("item:"), 15000).catch(() => null)));

// Their Drive's FOLDERS: opened, gone back from, and one of theirs put in; a word typed looks in all of them.
const trips = `Trips ${fresh}`; // (a run's own: the nodes may have an earlier one's)
await A.ev(async ([r, folder]) => (await app.require("drive-store")).add(r, { from: { app: "drive" }, folder, public: false }), [refs[2], `/${trips}/Winter`]);
await A.go("#/board");
await A.go("#/board/submit");
await insert();
const dirs = async () => (await A.see("dialog.cw-insert .grid")).locator(".up.dir").evaluateAll(l => l.map(b => b.innerText.replace(/\s+/g, " ").trim()));
await A.press("dialog.cw-insert button.dirs");
await A.see(`dialog.cw-insert .up.dir[title="${trips}"]`);
check("the folders, as Drive has them", (await dirs()).includes(`${trips} 1 file`) && (await dirs()).some(d => d.startsWith("Images ")), await dirs());
await A.shot("insert-folders");
await A.press(`dialog.cw-insert .up.dir[title="${trips}"]`);
await A.press('dialog.cw-insert .up.dir[title="Winter"]');
await A.see(tileOf("snow-field"));
check("only that folder's file in it", (await A.see("dialog.cw-insert .grid").then(g => g.locator(".up").count())) === 1);
await A.shot("insert-in-a-folder");
await (await A.see("dialog.cw-insert input[type=search]")).fill(name("red-boathouse").slice(0, 12));
check("a word typed looks in every folder", !!(await A.see(tileOf("red-boathouse"), 5000).catch(() => null)));
await (await A.see("dialog.cw-insert input[type=search]")).fill("");
await A.see(tileOf("snow-field"));
await A.press("dialog.cw-insert .crumbs button[title=Back]");
check("back to the folder above", (await dirs()).join() === "Winter 1 file", await dirs());
await A.press("dialog.cw-insert .crumbs button[title=Back]");
await A.see(`dialog.cw-insert .up.dir[title="${trips}"]`);
await A.press("dialog.cw-insert .crumbs button[title=Back]");
check("…and out to all of them", !!(await A.see("dialog.cw-insert .up.new", 5000).catch(() => null)));
await A.press("dialog.cw-insert button.dirs");
await A.press(`dialog.cw-insert .up.dir[title="${trips}"]`);
await A.press('dialog.cw-insert .up.dir[title="Winter"]');
await A.press(tileOf("snow-field"));
// (Its entry in Drive is private, but a public post has the file already: nothing to ask.)
check("one put in from its folder", !!(await A.see("form.cw-pub .rich .media img", 15000).catch(() => null)));

// SIX: DISPLAY OR ATTACH, said at Insert and changed afterwards; one file both ways is one upload, either taken out leaving
// the other. A post from before (its file below the text; words that link to it) reads and edits as it did.
const chips = async () => (await A.see("form.cw-pub .rich")).evaluate(e => [...e.querySelectorAll("[data-md]")].map(x => (x.dataset.md.startsWith("!") ? "display" : "attach") + (x.dataset.md.includes("](file:") ? "" : " item")));
const over = async (n, what) => (await (await A.see("form.cw-pub .rich, .editing .rich")).locator(".media").nth(n).click(), await A.press(`.cw-asmenu ${what === "Remove" ? "[title=Remove]" : `button:has-text("${what}")`}`), await A.p.waitForTimeout(700));
const pageOf = (title, sub = null) => until(title, () => A.ev(async ([t, start]) => { const i = await app.require("items"); const it = (await i.feed({ yours: true }, { kinds: ["post"], sort: "new", window: "all" })).find(x => x.title === t && x.at > start); return it && { ref: it.ref, page: i.pageOf(it.ref, "post"), files: it.files.map(f => f.name), body: it.body }; }, [title, start]), 30000);
const put = async (tab, sel, way) => { await insert(); if (way) await A.press(`.cw-insert .cw-aspick button:has-text("${way}")`); if (tab) await A.press(`dialog.cw-insert .tabs button:has-text("${tab}")`); await A.press(sel); await A.p.waitForTimeout(700); };
await A.go("#/board");
await A.go("#/board/submit");
await (await A.see("form.cw-pub input[name=title]")).fill("Both ways");
await (await A.see("form.cw-pub .rich")).click();
await put(null, tileOf("snow-field"));
await put(null, tileOf("snow-field"), "Attach");
await put("What you wrote", 'dialog.cw-insert .rows button:has-text("Two good days out")', "Attach");
check("displayed, attached, and a post attached", (await chips()).join() === "display,attach,attach item", await chips());
await over(2, "Display");
await over(0, "Attach");
check("both changed afterwards", (await chips()).join() === "attach,attach,display item", await chips());
await over(0, "Display");
await over(2, "Attach");
check("…and back", (await chips()).join() === "display,attach,attach item", await chips());
await A.shot("both-ways");
await A.press("form.cw-pub button.go");
const two = await pageOf("Both ways");
check("one file on it", two.files.length === 1, two);
const reads = u => until("read", async () => { for (const f of u.p.frames().slice(1)) { const r = await f.evaluate(() => { const e = [...document.querySelectorAll(".cw-md")].find(x => x.offsetParent && x.querySelector(".cw-tcard, img")); return e && { cards: [...e.querySelectorAll(".cw-tcard b")].map(b => b.textContent), pictures: [...e.querySelectorAll("img")].filter(i => i.naturalWidth > 100).length }; }).catch(() => null); if (r?.pictures) return r; } return null; }, 45000);
const W = await open(process.env.PORT_G ?? 17692, two.page);
const read = await reads(W).catch(() => null);
check("a visitor sees the picture and two cards", read?.pictures === 1 && read.cards.join() === `${name("snow-field")},Two good days out`, read);
const widths = async u => { for (const f of u.p.frames().slice(1)) { const r = await f.evaluate(() => { const i = [...document.querySelectorAll(".cw-md img.cw-md-media")].find(x => x.offsetParent && x.naturalWidth > 100); return i && [Math.round(i.getBoundingClientRect().width), i.closest(".cw-md").clientWidth, Math.round(i.getBoundingClientRect().height)]; }).catch(() => null); if (r) return r; } return null; };
const w = await widths(W);
check("displayed as wide as the text", !!w && Math.abs(w[0] - w[1]) <= 1 && w[1] > 400, w);
await W.shot("both-ways-read");
await W.press(`.cw-tcard:has-text("${name("snow-field")}")`);
check("a picture's card opens it", !!(await W.see("dialog.cw-att-full img", 15000).catch(() => null)));
await W.p.context().close();
const edit = async page => { await A.go(page); await A.press("button.dots[title=More]"); await A.press('button:text-is("Edit")'); await A.see(".editing .rich"); await A.p.waitForTimeout(500); };
const saveEdit = async () => (await A.press(".editing button.go"), await A.p.waitForTimeout(2500));
await edit(two.page);
await over(0, "Remove");
await saveEdit();
let now = await pageOf("Both ways");
check("the displayed one out, the attached one keeps the file", now.files.length === 1 && !now.body.includes("![") && now.body.includes("](file:"), now);
await edit(two.page);
await over(0, "Remove");
await saveEdit();
now = await pageOf("Both ways");
check("both out: the file is off the post", now.files.length === 0 && !now.body.includes("file:"), now);
const old = await A.ev(async r => { const i = await app.require("items"); const key = (await app.require("markdown")).keyOf(r); const a = await i.submit({ title: "From before", body: "Below.", kind: "post", files: [r], audience: "public" }); const b = await i.submit({ title: "Words from before", body: `See [my walk](file:${key}).`, kind: "post", files: [r], audience: "public" }); return [i.pageOf(a, "post"), i.pageOf(b, "post")]; }, refs[2]);
await A.go(old[0]);
check("an earlier post shows its file below", !!(await A.see(".text .cw-att img, .text .cw-att .cw-card, .text > :not(.cw-md) img", 20000).catch(() => null)));
await A.shot("from-before");
await edit(old[0]);
await A.shot("from-before-edit");
await (await A.see(".editing .rich")).click();
await A.p.keyboard.type("Still. ");
await saveEdit();
now = await pageOf("From before");
check("…and has it after an edit", now.files.length === 1 && now.body.includes("Still.") && !now.body.includes("file:"), now);
await A.go(old[1]);
check("words that link to a file stay words", !!(await A.see('.cw-md a:not(.cw-tcard):has-text("my walk")', 20000).catch(() => null)));

// SEVEN: put in while the post is private, then the post set to Everyone: asked at Publish — a file of Drive's and one from
// this device alike; and once more where a private item made is opened up (Share).
await A.go("#/board");
await A.go("#/board/submit");
await (await A.see("form.cw-pub input[name=title]")).fill("Kept, then shown");
const aud = async v => (await A.see("form.cw-pub select:has(option[value=public])")).selectOption(v);
await aud("private");
await insert();
await A.press(tileOf("desert-road"));
const texts = async () => (await A.see("form.cw-pub .rich")).evaluate(e => e.querySelectorAll("img").length);
await until("in the text", async () => (await texts()) === 1, 20000);
check("nothing asked while it is private", !(await A.f.locator(".cw-ask").count()));
await A.press("form.cw-pub button.go");
await until("saved privately", () => A.ev(async start => (await (await app.require("items")).feed({ yours: true }, { kinds: ["post"], sort: "new", window: "all" })).some(x => x.title === "Kept, then shown" && x.at > start), start), 30000);
await A.go("#/board");
await A.go("#/board/submit");
await (await A.see("form.cw-pub input[name=title]")).fill("Switched to everyone");
await aud("private");
await insert();
await A.press(tileOf("desert-road"));
await until("in the text", async () => (await texts()) === 1, 20000);
await aud("public");
await A.press("form.cw-pub button.go");
const ask2 = await (await A.see(".cw-ask", 8000).catch(() => null))?.innerText();
check("asked at Publish once it is for everyone", /private now/.test(ask2 ?? "") && ask2.includes(name("desert-road")), ask2);
await A.shot("publish-question");
await A.press(".cw-ask button:has-text('Cancel')");
const has = t => A.ev(async ([t, start]) => (await (await app.require("items")).feed({ yours: true }, { kinds: ["post"], sort: "new", window: "all" })).find(x => x.title === t && x.at > start)?.ref ?? null, [t, start]);
await A.p.waitForTimeout(1500);
check("a no publishes nothing", !(await has("Switched to everyone")));
await A.press("form.cw-pub button.go");
await A.press(".cw-ask button:has-text('Make public')");
check("a yes does", !!(await until("published", () => has("Switched to everyone"), 30000).catch(() => null)));
const kept = await has("Kept, then shown");
await A.ev(async ref => void (await app.require("share")).open(ref), kept);
await (await A.see("dialog[open] select:has(option[value=public])")).selectOption("public");
await A.press("dialog[open] button:text-is('Change')");
check("asked where a private post is opened up", /Anyone will be able to open/.test((await (await A.see(".cw-ask", 8000).catch(() => null))?.innerText()) ?? ""));
await A.press(".cw-ask button:has-text('Cancel')");
check("…and a no changes nothing", !(await A.ev(async ref => { const i = await app.require("items"); return (await i.placeOf(await i.get(ref))).public; }, kept)));
await A.press("dialog[open] button:has-text('Done')");

// EIGHT: off Drive, and off it stays.
await A.go("#/drive/f/Images");
await A.see(`text=${name("harbour-at-dusk")}`);
await A.shot("drive");
await A.press(`:is(.cw-card, article):has-text("${name("harbour-at-dusk")}") button:has-text("Remove from Drive")`);
await A.press(".cw-ask button:has-text('Remove')");
const gone = async () => !(await mine()).some(r => r.n === name("harbour-at-dusk"));
check("taken off Drive", !!(await until("gone", gone, 15000).catch(() => null)), await mine());
await A.load("#/drive");
await mine();
await A.p.waitForTimeout(6000);
check("…and still off it after a reload", await gone(), await mine());
await A.p.context().close();
if (SHOTS) {
  const M = await open(process.env.PORT_A ?? 17691, "#/board/submit", { width: 390, height: 844 }, { isMobile: true, hasTouch: true });
  await M.press("form.cw-pub button.insert, form.cw-pub .insert button");
  await M.see("dialog.cw-insert .up img");
  await M.shot("insert-phone");
}
console.log(fails.length ? `RESULT FAIL (${fails.length})` : "RESULT PASS");
process.exit(fails.length ? 1 : 0);
