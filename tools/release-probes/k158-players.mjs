// THE PLAYERS (12-29): the quality said on the video's own controls and changed there, what the keys, a finger and the
// buttons do, what is said when a film can't be read, and a book opened again where it was left.
//   node k158-players.mjs <fresh>          (needs ffmpeg; ONLY=quality,keys,…; REFS=<a file it wrote> uses what is there)
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const ONLY = process.env.ONLY?.split(",");
const NEEDS = { quality: ["film"], av1: ["av1"], plain: ["plain"], keys: ["film"], finger: ["film"], stuck: ["plain"], talk: ["talk"], book: ["book"], kept: ["film"], photos: ["pic0", "pic1", "pic2", "post"], steady: ["pic1", "old", "tall", "film", "book"], kinds: ["film", "talk", "book", "pic1"] };
const PORT = process.env.PORT_A ?? 17691;
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, got === undefined ? "" : JSON.stringify(got)?.slice(0, 500)), ok || fails.push(what));
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME, args: ["--autoplay-policy=no-user-gesture-required"] });
const wait = ms => new Promise(r => setTimeout(r, ms));

async function open(label, hash, { phone = false } = {}) {
  const c = await b.newContext(phone ? { viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true } : { viewport: { width: 1280, height: 860 } });
  const p = await c.newPage();
  p.setDefaultTimeout(8000);
  const errs = [];
  p.on("pageerror", e => errs.push(e.message));
  await traced(p, label, TRACE);
  await p.goto(`http://127.0.0.1:${PORT}/v1/contract/web/${SITE}/?fresh=${Date.now()}${hash}`);
  await pageReady(p);
  const u = { p, errs, f: p.frameLocator("#app"), ev: (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg) };
  // The frame that shows `sel` (an app's own, inside the page's).
  u.where = (sel, ms = 40000) => until(sel, async () => { for (const f of p.frames()) if (await f.locator(sel).first().isVisible().catch(() => 0)) return f; }, ms, { every: 200 });
  return u;
}
const page = (k, app) => R[k].at.replace("#/board", `#/${app}`);

// WHAT IS PLAYED: a film with a large original, one in AV1, a file as it came, a song, a book.
async function make() {
  const dir = mkdtempSync("/tmp/k158-");
  const ff = (...a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a], { stdio: "ignore" });
  const seed = [...fresh].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 1e6, 7);
  const film = (name, codec, secs, n) => ff("-f", "lavfi", "-i", `testsrc2=s=1920x1080:r=24:d=${secs}`, "-f", "lavfi", "-i", `sine=440:d=${secs}`, "-vf", `noise=alls=12:allf=t:all_seed=${seed + n}`, ...codec, "-pix_fmt", "yuv420p", "-g", "72", "-c:a", "aac", "-movflags", "+faststart", `${dir}/${name}`);
  film("film.mp4", ["-c:v", "libx264", "-preset", "ultrafast", "-b:v", "6M", "-maxrate", "7M", "-bufsize", "7M"], 24, 1);
  film("av1.mp4", ["-c:v", "libsvtav1", "-preset", "12", "-b:v", "3M"], 15, 2);
  film("plain.mp4", ["-c:v", "libx264", "-preset", "ultrafast", "-b:v", "3M"], 12, 3);
  ff("-f", "lavfi", "-i", "sine=330:d=400", "-c:a", "libmp3lame", "-b:a", "64k", `${dir}/talk.mp3`);
  const pg = await b.newPage();
  await pg.setContent(Array.from({ length: 5 }, (_, i) => `<h1 style="page-break-before:always">Chapter ${i + 1}</h1><p>${fresh}</p>`).join(""));
  writeFileSync(`${dir}/book.pdf`, await pg.pdf());
  for (const i of [0, 1, 2]) ff("-f", "lavfi", "-i", `gradients=s=1600x1000:n=3:seed=${seed + i}:d=1`, "-frames:v", "1", `${dir}/pic${i}.jpg`);
  ff("-f", "lavfi", "-i", `gradients=s=1500x1100:n=3:seed=${seed + 7}:d=1`, "-frames:v", "1", `${dir}/old.jpg`);
  ff("-f", "lavfi", "-i", `gradients=s=900x1600:n=3:seed=${seed + 8}:d=1`, "-frames:v", "1", `${dir}/tall.jpg`);
  const u = await open("made", "#/settings");
  if (await u.ev(async () => !!(await (await app.require("auth")).check()))) {
    await u.ev(async () => (await app.require("auth")).logout()).catch(() => {});
    await u.p.reload();
    await pageReady(u.p);
  }
  await register(u, `${fresh}00001`, { called: "Ann Moe", say: () => {} });
  // (This machine has no hardware encoder: one that asks for none.)
  await u.ev(() => { const soft = ({ hardwareAcceleration, ...c }) => c; const [can, set] = [VideoEncoder.isConfigSupported.bind(VideoEncoder), VideoEncoder.prototype.configure]; VideoEncoder.isConfigSupported = c => (/^(av01|hvc1|hev1)/.test(c.codec) ? Promise.resolve({ supported: false, config: c }) : can(soft(c))); VideoEncoder.prototype.configure = function (c) { return set.call(this, soft(c)); }; });
  const out = {};
  const asked = ONLY ? new Set(ONLY.flatMap(s => NEEDS[s])) : null;
  for (const [k, name, type, kind, title] of [["film", "film.mp4", "video/mp4", "movie", "Ferry"], ["av1", "av1.mp4", "video/mp4", "movie", "Ferry, AV1"], ["plain", "plain.mp4", "video/mp4", "video", "As it came"], ["talk", "talk.mp3", "audio/mpeg", "podcast", "A talk"], ["book", "book.pdf", "application/pdf", "book", "Notes"], ...[0, 1, 2].map(i => [`pic${i}`, `pic${i}.jpg`, "image/jpeg", "photo", `Picture ${i + 1}`]), ["old", "old.jpg", "image/jpeg", "photo", "An older one"], ["tall", "tall.jpg", "image/jpeg", "photo", "A tall one"]].filter(x => !asked || asked.has(x[0])))
    out[k] = await u.ev(async ([d, k, name, type, kind, title]) => {
      const file = new File([Uint8Array.from(atob(d), c => c.charCodeAt(0))], name, { type });
      const o = { public: true, app: k === "book" ? "book" : type.split("/")[0] };
      const r = k === "plain" || k === "book" ? { ...(await (await app.require("files")).put(file, { ...o, inline: false })), name, ...(k === "book" ? { book: true } : {}) } : type.startsWith("image/") ? await (await app.require("image-studio")).make(file, o) : await (await app.require("video-studio")).make(file, o);
      if (k === "old") delete r.width, delete r.height; // (as one from before they were kept)
      const said = /photo|book/.test(kind);
      const items = await app.require("items");
      const item = await items.submit({ kind, title, body: said ? "What it is" : "", files: [r], audience: "public" });
      return { item, said, file: r, at: await items.pageOf(item) };
    }, [readFileSync(`${dir}/${name}`).toString("base64"), k, name, type, kind, title]);
  if (out.pic2) out.post = await u.ev(async files => {
    const [md, items] = [await app.require("markdown"), await app.require("items")];
    const item = await items.submit({ kind: "post", title: "Three pictures", body: files.map(f => `![${f.name}](file:${md.keyOf(f)})`).join("\n\n"), files, audience: "public" });
    return { item, at: await items.pageOf(item) };
  }, [0, 1, 2].map(i => out[`pic${i}`].file));
  if (out.film) await u.ev(async r => (await app.require("caption-store")).add(r, "WEBVTT\n\n00:00.000 --> 00:23.000\nThe boats come home\n", { lang: "en" }), out.film.item);
  for (const k of ["film", "av1"].filter(k => out[k])) say(k, await until(`${k}'s smaller ones`, () => u.ev(async r => { const m = await (await app.require("video-player")).manifest((await (await app.require("items")).get(r)).files[0]); return !m.pending?.length && m.renditions.map(r => r.codec + r.height).join(); }, out[k].item), 150000, { every: 2000 }));
  await u.p.close();
  writeFileSync(`/tmp/k158-refs.json`, JSON.stringify(out));
  return out;
}
const R = process.env.REFS ? JSON.parse(readFileSync(process.env.REFS)) : await make();
say("ready");

const quality = f => f.locator("button.quality").innerText().then(t => t.replace(/\s+/g, " ").trim());
const v = (f, fn) => f.evaluate(`(v => ${fn})(document.querySelector(".cw-pc video"))`);
// (Its controls are hidden while it plays: the mouse over it shows them.)
const press = async (f, sel) => { await f.locator(".cw-pc").first().hover({ position: { x: 300, y: 130 } }); await f.locator(".cw-pc").first().hover({ position: { x: 320, y: 120 } }); await f.locator(sel).click(); };
async function started(u) {
  const f = await u.where(".cw-media .start");
  await f.locator(".cw-media .start").click();
  if (!u.p.viewportSize || u.p.viewportSize().width > 500) await f.locator(".cw-pc").first().hover({ position: { x: 300, y: 120 } });
  await until("it plays", () => v(f, "v.currentTime > 0.5 && v.videoHeight"), 40000, { every: 200 });
  return f;
}
const look = async (name, k, app, phone = false, own = {}) => {
  const u = await open(`steady ${name}`, "#/settings", { phone });
  await u.p.addInitScript(() => {
    const seen = (globalThis.__seen = []);
    const tick = () => {
      const m = document.querySelector(".cw-page > .cw-media"), t = document.querySelector(".cw-page > h1");
      if (m && t?.offsetHeight) {
        const [a, b] = [m.getBoundingClientRect(), t.getBoundingClientRect()];
        const img = m.querySelector(".frame img"), i = img?.getBoundingClientRect();
        const s = `${Math.round(b.top - a.top)}`;
        if (seen.at(-1)?.s !== s) seen.push({ s, of: t.textContent });
        if (i && img.naturalWidth) { const w = [Math.round(i.width), Math.round(i.height), /^blob/.test(img.src) ? "whole" : "preview"].join(" "); (globalThis.__img ??= new Set()).add(w); }
      }
      requestAnimationFrame(() => setTimeout(tick)); // (as painted, not before its layout is done)
    };
    tick();
  });
  await u.p.goto(`http://127.0.0.1:${PORT}/v1/contract/web/${SITE}/?fresh=${Date.now()}${own.at ?? page(k, app)}`);
  await pageReady(u.p);
  const f = await u.where(".cw-page > h1");
  if (app === "image") await until("whole", () => f.evaluate(() => /^blob/.test(document.querySelector(".frame img").src)), 30000);
  if (app === "book") await until("a page", () => f.evaluate(() => !!document.querySelector(".cw-bv .pages canvas")), 40000);
  if (app === "video" && !own.at) (await started({ ...u, where: u.where }), await wait(1500));
  await wait(1200);
  const [seen, img, shot] = await f.evaluate(() => [globalThis.__seen, [...(globalThis.__img ?? [])], { files: [...document.querySelectorAll(".cw-page .about .cw-att > *")].map(x => x.innerText.split("\n")[0]), about: document.querySelector(".cw-page .about")?.innerText }]);
  check(`${name}: nothing under it moved while it loaded`, seen.length === 1, seen);
  if (img.length) check(`${name}: its preview had its very size`, new Set(img.map(x => x.replace(/ \w+$/, ""))).size === 1 && (name.includes("cached") || img.some(x => /preview/.test(x))), img);
  if (own.at) check(`${name}: under its description only the file added on purpose`, /What it is/.test(shot.about) && shot.files.length === 1 && /extra\.txt/.test(shot.files[0]), shot);
  else if (R[k].said) check(`${name}: its own file is not listed again under its description`, shot.about && !shot.files.length, shot);
  check(`${name}: no page error`, !u.errs.length, u.errs);
  if (process.env.SHOTS) await u.p.screenshot({ path: `${process.env.SHOTS}/${name.replace(/\W+/g, "-")}.png` });
  return [u, f];
};
const steps = {
  async quality() {
    const u = await open("quality", page("film", "video"));
    const f = await started(u);
    const first = await quality(f);
    check("the quality is on the controls, Auto and what plays", /^Auto \d+p$/.test(first), first);
    check("on Auto it goes up to the original", await until("1080p", async () => (await quality(f)) === "Auto 1080p", 30000).catch(() => 0), await quality(f));
    await press(f, "button.quality");
    const rows = await f.locator(".cw-pc-menu button").allInnerTexts();
    check("one press lists them, no codec's name among them", rows.length >= 3 && !/264|AV1|avc/i.test(rows.join()), rows.map(x => x.replace(/\s+/g, " ")));
    await f.locator(".cw-pc-menu button", { hasText: /^360p/ }).click();
    check("the menu is gone and its button has the focus", await f.evaluate(() => document.querySelector(".cw-pc-menu").hidden && document.activeElement.classList.contains("quality")));
    check("a lower one chosen plays", await until("360", () => v(f, "v.videoHeight === 360 && !v.paused"), 15000).catch(() => 0), await quality(f));
    check("and its button says it alone", (await quality(f)) === "360p", await quality(f));
    await press(f, "button.quality");
    await f.locator(".cw-pc-menu button", { hasText: /^1080p/ }).click();
    check("the original chosen plays", await until("1080", () => v(f, "v.videoHeight === 1080"), 15000).catch(() => 0), await quality(f));
    check("no page error", !u.errs.length, u.errs);
    await u.p.close();
  },
  async av1() {
    const u = await open("av1", page("av1", "video"));
    const f = await started(u);
    await press(f, "button.quality");
    const rows = (await f.locator(".cw-pc-menu button").allInnerTexts()).map(x => x.replace(/\s+/g, " ").trim());
    check("an AV1 original has the smaller H.264 ones below it", rows.some(x => /^1080p/.test(x)) && rows.some(x => /^360p/.test(x)), rows);
    await f.locator(".cw-pc-menu button", { hasText: /^360p/ }).click();
    check("and goes down to one", await until("360", () => v(f, "v.videoHeight === 360 && !v.error"), 15000).catch(() => 0), await v(f, "[v.videoHeight, v.error?.message]"));
    const at = await v(f, "v.currentTime");
    check("and goes on", await until("on", () => v(f, `v.currentTime > ${at} + 1`), 10000).catch(() => 0));
    await u.p.close();
  },
  async kept() {
    const put = q => u.ev(async q => (await (await app.require("edge")).prefs()).set("quality", q), q);
    let u = await open("kept", page("film", "video"));
    let f = await started(u);
    await press(f, "button.quality");
    await f.locator(".cw-pc-menu button", { hasText: /^Data saver/ }).click();
    check("data saver goes down, and says so", await until("360", async () => (await quality(f)) === "Saver 360p", 15000).catch(() => 0), await quality(f));
    await wait(9000);
    check("and stays there", (await quality(f)) === "Saver 360p", await quality(f));
    await until("kept", () => u.ev(async () => JSON.stringify((await (await (await app.require("edge")).prefs()).get("quality")) ?? null) === '{"computer":"data"}'), 45000);
    await u.p.reload();
    await pageReady(u.p);
    f = await started(u);
    check("the next one starts with it", (await quality(f)) === "Saver 360p", await quality(f));
    await u.p.close();
    u = await open("kept, a phone", page("film", "video"), { phone: true });
    f = await started(u);
    check("a phone keeps its own", /^Auto /.test(await quality(f)), await quality(f));
    await put({ computer: 1080 });
    await u.p.close();
    u = await open("kept, 1080p", page("film", "video"));
    f = await started(u);
    check("a height kept is the one played from the start", (await quality(f)) === "1080p" && (await v(f, "v.currentTime")) < 8, await quality(f));
    await put(false);
    await u.p.close();
  },
  async photos() {
    const u = await open("photos", page("pic1", "image"));
    let f = await u.where(".cw-media.pic img");
    const title = () => f.locator("h1").first().innerText().catch(() => "");
    let next, before;
    const at = () => ((next = f.locator(".pic .turn.after")), (before = f.locator(".pic .turn.before")));
    at();
    check("a picture opened by its address offers the ones around it", await until("both", async () => (await next.isVisible()) && (await before.isVisible()), 20000).catch(() => 0));
    await next.click();
    // (From a person's address to one's own page of it: the app's frame may be another.)
    await wait(1500);
    f = await u.where(".cw-media.pic img");
    at();
    check("the next one, with its page", await until("1", async () => (await title()) === "Picture 1", 10000).catch(() => 0), await title());
    check("the last has no next", await until("none", async () => (await before.isVisible()) && !(await next.isVisible()), 10000).catch(() => 0));
    await f.locator(".pic .frame").focus();
    await u.p.keyboard.press("ArrowLeft");
    await until("2", async () => (await title()) === "Picture 2", 10000).catch(() => 0);
    await until("its frame has the focus", () => f.evaluate(() => document.activeElement.classList.contains("frame")), 5000).catch(() => 0);
    await until("around", () => before.isVisible(), 5000).catch(() => 0);
    await u.p.keyboard.press("ArrowLeft");
    check("the arrow keys go on from one to the next", await until("3", async () => (await title()) === "Picture 3", 10000).catch(() => 0), await title());
    await until("around", () => next.isVisible(), 5000).catch(() => 0);
    await f.locator('.pic button[title^="Full screen"]').click();
    await until("full", () => f.evaluate(() => !!document.fullscreenElement), 5000);
    await next.click();
    const alt = () => f.locator(".pic img").first().getAttribute("alt");
    check("full screen it stays full screen", (await until("2", async () => (await alt()) === "Picture 2", 10000).catch(() => 0)) && (await f.evaluate(() => !!document.fullscreenElement)), await alt());
    await f.evaluate(() => document.exitFullscreen());
    check("and its page has followed when it is left", await until("2", async () => (await title()) === "Picture 2", 10000).catch(() => 0), await title());
    check("no page error", !u.errs.length, u.errs);
    await u.p.close();
    const w = await open("a post's", page("post", "board"));
    const g = await w.where(".cw-md img.cw-md-media");
    await g.locator(".cw-md img.cw-md-media").first().click();
    const big = () => g.locator(".cw-md-full img").getAttribute("src");
    const was = await big();
    await g.locator(".cw-md-full button.after").click();
    check("a post's pictures go from one to the next too", (await big()) !== was && (await g.locator(".cw-md-full button.before").isVisible()));
    await w.p.keyboard.press("ArrowRight");
    check("the last has no next there either", !(await g.locator(".cw-md-full button.after").isVisible()));
    await w.p.keyboard.press("Escape");
    check("Escape shuts it", await until("shut", async () => !(await g.locator(".cw-md-full").count()), 5000).catch(() => 0));
    await w.p.close();
  },
  // ONE SIZE from the first moment: nothing under a picture, a film or a book moves as it loads, nor from one picture to the
  // next; and its own file is not listed again under what is said about it.
  async steady() {
    for (const phone of [false, true]) {
      const on = phone ? "phone" : "computer";
      for (const k of ["pic1", "old", "tall"]) await (await look(`${k}, ${on}`, k, "image", phone))[0].p.close();
      await (await look(`film, ${on}`, "film", "video", phone))[0].p.close();
      await (await look(`book, ${on}`, "book", "book", phone))[0].p.close();
    }
    const [u, f] = await look("from one to the next", "old", "image", false);
    const top = () => f.evaluate(() => Math.round(document.querySelector(".cw-page > h1").getBoundingClientRect().top - document.querySelector(".cw-page > .cw-media").getBoundingClientRect().top));
    const name = () => f.locator("h1").first().innerText();
    const [was, first] = [await top(), await name()];
    await until("around", () => f.locator(".pic .turn.before").isVisible(), 20000);
    await f.locator(".pic .turn.before").click();
    await until("the other", async () => (await name()) !== first, 10000);
    check("the frame is the same for the next picture", (await top()) === was, [was, await top()]);
    await u.p.close();
  },
  // EVERY KIND of media, with a second file put there on purpose, one's own and in a space: that file is under its
  // description, its own is not, and nothing moves as it loads. In a post it shows itself, no file beside it.
  async kinds() {
    const u = await open("kinds made", "#/settings");
    const made = await u.ev(async R => {
      const [items, files, space] = await Promise.all(["items", "files", "space"].map(n => app.require(n)));
      const extra = { ...(await files.put(new File(["more"], "extra.txt", { type: "text/plain" }), { public: true, app: "text" })), name: "extra.txt" };
      const sp = await space.create("server", "Film club");
      const KINDS = [["video", "film"], ["movie", "film"], ["episode", "film"], ["music-video", "film"], ["short", "film"], ["audio", "talk"], ["music", "talk"], ["podcast", "talk"], ["audiobook", "talk"], ["image", "pic1"], ["photo", "pic1"], ["artwork", "pic1"], ["book", "book"], ["comic", "book"]];
      const META = { episode: { show: "Boats", season: "1", episode: "2" }, music: { artist: "The Tide", album: "Low water", track: "1" }, podcast: { show: "Harbour talk" }, audiobook: { book: "The sea", author: "A. Writer" } };
      const out = [];
      for (const [where, board] of [["own", null], ["in a space", sp.id]])
        for (const [kind, k] of KINDS.filter(([x]) => !board || ["movie", "music", "photo", "book"].includes(x))) {
          const item = await items.submit({ ...(board ? { board, audience: "members" } : { audience: "public" }), kind, title: `${kind}, ${where}`, body: "What it is", files: [R[k].file, extra], meta: META[kind] ?? {} });
          out.push({ name: `${kind}, ${where}`, item, kind, app: { film: "video", talk: "audio", pic1: "image", book: "book" }[k], at: await items.pageOf(item, kind) });
        }
      const text = out.filter(x => ["movie, own", "music, own", "photo, own", "book, own"].includes(x.name)).map(x => `![${x.name}](item:${x.item})`).join("\n\n");
      const item = await items.submit({ kind: "post", title: "Things to see", body: text, files: [], audience: "public" });
      const of = ["photo, own", "music, own"].map(n => out.find(x => x.name === n).item);
      const album = await items.submit({ kind: "bundle", title: "An album", body: "What is in it", files: [], meta: { members: of }, audience: "public" });
      return { out, post: await items.pageOf(item), album: await items.pageOf(album, "bundle") };
    }, R);
    await u.p.close();
    const queue = [...made.out];
    await Promise.all([0, 1, 2].map(async () => { while (queue.length) { const x = queue.shift(); await look(x.name, x.name, x.app, false, { at: x.at.replace(/^#\/board/, `#/${x.app}`) }).then(([w]) => w.p.close(), e => check(`${x.name}: ${e.message.slice(0, 200)}`, false, x.at)); } }));
    for (const [name, at] of [["an album made by hand", made.album], ["an album of songs", made.out.find(x => x.name === "music, own").at.replace(/^#\/board/, "#/audio")]]) {
      const l = await open(name, at);
      // (Songs' own album: by its name on one of them.)
      if (/songs/.test(name)) await (await l.where(".cw-page .fields a >> text=Low water")).locator(".cw-page .fields a", { hasText: "Low water" }).click();
      await wait(6000);
      const got = await Promise.all(l.p.frames().map(f => f.evaluate(() => ({ files: document.querySelectorAll(".cw-att").length, text: document.body.innerText.replace(/\s+/g, " ").slice(0, 400) })).catch(() => null)));
      check(`${name}: what is in it, no file listed`, got.some(x => /music, own/.test(x?.text)) && !got.some(x => x?.files), got.filter(Boolean).map(x => x.text.slice(-250)));
      if (process.env.SHOTS) await l.p.screenshot({ path: `${process.env.SHOTS}/${name.replace(/\W+/g, "-")}.png` });
      await l.p.close();
    }
    const w = await open("in a post", made.post);
    const g = await w.where(".cw-embed");
    const drawn = await until("four things", () => g.evaluate(() => { const l = [...document.querySelectorAll(".cw-embed")].map(e => e.innerText.replace(/\s+/g, " ").trim()); return l.length === 4 && !l.some(x => x === "…") && l; }), 30000).catch(() => null);
    await wait(2500);
    const got = await g.evaluate(() => ({ texts: [...document.querySelectorAll(".cw-embed")].map(e => e.innerText.replace(/\s+/g, " ").trim()), files: document.querySelectorAll(".cw-att").length }));
    check("in a post each shows itself, no file beside it", drawn && !got.files && !got.texts.some(t => /extra\.txt|pic1\.jpg|book\.pdf|film\.mp4|talk\.mp3/.test(t)), got);
    if (process.env.SHOTS) await w.p.screenshot({ path: `${process.env.SHOTS}/post.png` });
    await w.p.close();
  },
  async plain() {
    const u = await open("plain", page("plain", "video"));
    const f = await started(u);
    check("a file as it came says its quality too", (await quality(f)) === `${await v(f, "v.videoHeight")}p`, await quality(f));
    await u.p.close();
  },
  async keys() {
    const u = await open("keys", page("film", "video"));
    const f = await started(u);
    const box = f.locator(".cw-pc").first();
    await v(f, "v.pause()");
    await box.evaluate(e => e.focus());
    const near = async (what, k, t) => { await u.p.keyboard.press(k); await wait(150); const now = await v(f, "v.currentTime"); check(what, Math.abs(now - t) < 0.6, now); };
    await near("Home", "Home", 0);
    await near("l is ten seconds on", "l", 10);
    await near("left is five back", "ArrowLeft", 5);
    await near("5 is the half", "5", (await v(f, "v.duration")) / 2);
    await u.p.keyboard.press("k");
    await wait(400);
    check("k plays", !(await v(f, "v.paused")));
    const cc = () => f.locator("button.cc").getAttribute("aria-pressed");
    await until("captions", async () => (await cc()) != null, 10000);
    const was = await cc();
    await u.p.keyboard.press("Control+c");
    await wait(300);
    check("Ctrl+C leaves the captions alone", (await cc()) === was);
    await u.p.keyboard.press("c");
    await wait(500);
    check("c changes them", (await cc()) !== was, [was, await cc()]);
    await f.locator("button.rate").focus();
    await u.p.keyboard.press("Space");
    await wait(300);
    check("Space on a button presses that button only", !(await v(f, "v.paused")) && !(await f.locator(".cw-pc-menu").isHidden()));
    await u.p.keyboard.press("ArrowDown");
    await u.p.keyboard.press("Enter");
    await wait(300);
    check("a speed chosen by the keys, said by its button", (await f.locator("button.rate").innerText()) === "1.25×", await f.locator("button.rate").innerText());
    await press(f, "button.rate");
    await u.p.keyboard.press("Escape");
    check("Escape shuts the menu", await f.locator(".cw-pc-menu").isHidden());
    const line = await f.locator(".cw-pc-line").boundingBox();
    await u.p.mouse.move(line.x + line.width * 0.2, line.y + 9);
    await u.p.mouse.down();
    await u.p.mouse.move(line.x + line.width * 0.6, line.y + 9, { steps: 4 });
    const knob = await f.locator(".cw-pc-line .knob").evaluate(e => parseFloat(e.style.left));
    await u.p.mouse.up();
    await wait(300);
    const now = await v(f, "v.currentTime / v.duration");
    check("the line dragged: its knob goes along, and it plays from there", Math.abs(knob - 60) < 2 && Math.abs(now - 0.6) < 0.05, [knob, now]);
    check("no page error", !u.errs.length, u.errs);
    await u.p.close();
  },
  async finger() {
    const u = await open("finger", page("film", "video"), { phone: true });
    const f = await started(u);
    const box = f.locator(".cw-pc video");
    const size = await box.boundingBox();
    const idle = () => f.locator(".cw-pc").first().evaluate(e => e.classList.contains("idle"));
    await until("hidden", idle, 8000);
    await box.tap({ position: { x: size.width / 2, y: 50 } });
    await wait(250);
    check("a tap shows the controls, and it plays on", !(await idle()) && !(await v(f, "v.paused")));
    check("the quality is there on a phone", await f.locator("button.quality").isVisible(), await quality(f));
    await f.locator("button.quality").tap();
    const menu = await f.locator(".cw-pc-menu").boundingBox();
    check("its menu is whole on the screen", menu.x >= 0 && menu.y >= 0 && menu.x + menu.width <= 390 && menu.y + menu.height <= 800, menu);
    await f.locator(".cw-pc-menu button").first().tap();
    await v(f, "(v.pause(), v.currentTime = 2, 0)");
    await wait(600);
    const spot = { position: { x: size.width * 0.9, y: size.height * 0.3 } };
    await box.tap(spot);
    await box.tap(spot);
    await wait(300);
    const at = await v(f, "v.currentTime");
    check("two taps on the right go ten seconds on", Math.abs(at - 12) < 1, at);
    check("no page error", !u.errs.length, u.errs);
    await u.p.close();
  },
  async stuck() {
    const u = await open("stuck", page("plain", "video"));
    const f = await u.where(".cw-media .start");
    // (The files are read by the page around the app's frame.)
    const every = fn => Promise.all(u.p.frames().map(x => x.evaluate(fn).catch(() => null)));
    await every(async () => {
      const files = await app.require("files");
      const was = files.range;
      files.range = () => ((window.asked = 1), Promise.reject(Object.assign(new Error("not there"), { kind: "gone" })));
      window.back = () => (files.range = was);
    });
    await f.locator(".cw-media .start").click();
    const again = f.locator(".cw-pc-state button");
    check("what can't be read is said on the picture, with Try again", await until("said", () => again.isVisible(), 20000).catch(() => 0), await f.locator(".cw-pc-state").innerText().catch(() => null));
    await every(() => void window.back?.());
    await again.click();
    check("Try again plays it", await until("plays", () => v(f, "v.currentTime > 0.5"), 20000).catch(() => 0));
    check("and what was said is gone", !(await f.locator(".cw-pc").first().evaluate(e => e.classList.contains("stuck"))));
    await u.p.close();
  },
  async talk() {
    const u = await open("talk", page("talk", "audio"));
    const f = await u.where(".cw-mv .cover");
    await f.locator(".cw-mv .cover").click();
    const on = f.locator('.cw-pc-row button[title^="On 10"]');
    await until("its buttons", () => on.isVisible(), 20000);
    const at = async () => { const [m, s] = (await f.locator(".cw-pc-times span").first().innerText()).split(":").map(Number); return m * 60 + s; };
    await until("plays", async () => (await at()) >= 1, 20000);
    const was = await at();
    await on.click();
    await wait(400);
    check("a long audio has ten seconds on", (await at()) - was >= 9, [was, await at()]);
    check("no quality on an audio", !(await f.locator("button.quality").count()) || !(await f.locator("button.quality").isVisible()));
    await u.p.close();
  },
  async book() {
    const u = await open("book", page("book", "book"));
    let f = await u.where(".cw-bv .where");
    const where = () => f.locator(".cw-bv .where .where").innerText();
    await until("page 1 or later", async () => /Page/.test(await where()), 20000);
    await f.locator(".cw-bv .pages").focus();
    for (let i = 0; i < 5; i++) await u.p.keyboard.press("ArrowLeft");
    for (let i = 0; i < 2; i++) await u.p.keyboard.press("ArrowRight");
    check("the arrows turn its pages", (await where()) === "Page 3 of 5" || /^Page 3 of/.test(await where()), await where());
    // (Kept 1.5 s after the last turn; a new account's very first save to its table takes some 15 s.)
    const saved = () => f.evaluate(async () => Object.keys((await (await (await app.require("edge")).prefs()).get("reading")) ?? {}).length);
    check("its page is kept in the account", await until("kept", saved, 45000).catch(() => 0));
    await wait(1000);
    await u.p.reload();
    await pageReady(u.p);
    f = await u.where(".cw-bv .where");
    check("opened again after a reload, it is where it was left", await until("page 3", async () => /^Page 3 of/.test(await where()), 15000).catch(() => 0), await where());
    check("no page error", !u.errs.length, u.errs);
    await u.p.close();
  },
};
const all = Object.entries(steps).filter(([k]) => !ONLY || ONLY.includes(k));
// (What is chosen is kept in the account: those that choose come last, one after the other, each from Auto.)
const CHOOSE = ["quality", "av1", "kept"];
const queue = all.filter(([k]) => !CHOOSE.includes(k));
await Promise.all([0, 1, 2].map(async () => { while (queue.length) { const [k, run] = queue.shift(); await run().catch(e => check(`${k}: ${e.message.slice(0, 300)}`, false)); } }));
for (const [k, run] of all.filter(([k]) => CHOOSE.includes(k))) {
  const u = await open("on Auto again", "#/video");
  await u.ev(async () => (await (await app.require("edge")).prefs()).set("quality", false)).catch(e => say("on Auto again:", e.message));
  await u.p.close();
  await run().catch(e => check(`${k}: ${e.message.slice(0, 300)}`, false));
}
await b.close();
say(fails.length ? `RESULT: ${fails.length} FAILED: ${fails.join("; ")}` : "RESULT: ALL PASS");
process.exit(fails.length ? 1 : 0);
