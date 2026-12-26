// ONE TITLE, SEVERAL UPLOADS (`media-catalog` `titles`, `media-browse`): on two nodes, A (fx) and B (fy) publish the same
// film, book and album; B a remake of the film too, one that leaves out its year, and a clip that says it is the film. A guest
// sees one card for the film and one for the book, the remake and the one unsaid apart; the title's page lists both people's
// uploads, the clip folded away, never first. Who follows B has B's first. An item's page leads to its other versions.
//   node k138-titles.mjs <fresh>          (SHOTS=<dir>: pictures of the pages, a computer's and a phone's)
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const SHOTS = process.env.SHOTS;
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : JSON.stringify(got)?.slice(0, 900)), ok || fails.push(what));
async function open(port, hash) {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 })).newPage();
  await traced(p, `${port}`, TRACE);
  p.on("pageerror", e => check(`no error on the page (${port})`, false, e.message));
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  return { p, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
}
const words = async (u, sel) => (await Promise.all(u.p.frames().map(f => f.evaluate(sel => [...document.querySelectorAll(sel)].map(x => x.innerText).join("\n"), sel).catch(() => "")))).join("\n");
const links = async (u, sel) => (await Promise.all(u.p.frames().map(f => f.evaluate(sel => [...document.querySelectorAll(sel)].map(x => [x.innerText.replace(/\s+/g, " "), x.getAttribute("href")]), sel).catch(() => [])))).flat();
const shows = async (u, hash, want, ms = 30000, sel = ".cw-lib") => {
  await u.ev(h => { location.hash = h; }, hash);
  await new Promise(r => setTimeout(r, 700)); // (the page before it gone)
  for (const end = Date.now() + ms; ; await new Promise(r => setTimeout(r, 400))) {
    const t = await words(u, sel);
    if (want.every(w => t.includes(w)) || Date.now() > end) return t;
  }
};
const shot = async (u, name) => {
  if (!SHOTS) return;
  // (a guest is asked to log in some seconds after a page: closed, where it comes.)
  await u.f.locator(".auth-dialog button.close").first().click({ timeout: 6000 }).catch(() => {});
  await u.p.waitForTimeout(1200);
  await u.p.screenshot({ path: `${SHOTS}/${name}.png` });
  await u.p.setViewportSize({ width: 390, height: 844 });
  await u.p.waitForTimeout(1200);
  await u.p.screenshot({ path: `${SHOTS}/${name}-phone.png` });
  await u.p.setViewportSize({ width: 1280, height: 900 });
};

const [A, B] = await Promise.all([open(17691, "#/chat"), open(17692, "#/chat")]);
const loggedIn = u => u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false);
const out = async u => {
  if (!(await loggedIn(u))) return;
  await u.ev(async () => (await app.require("auth")).logout()).catch(() => {});
  await u.p.reload();
  await pageReady(u.p);
};
for (const u of [A, B]) await out(u);
[A.did, B.did] = await Promise.all([register(A, `${fresh}-a1`, { say }), register(B, `${fresh}-b2`, { say })]);

const T = SHOTS ? "" : ` ${fresh}`;
const [FILM, BOOK, ALBUM, WHO, WRITER, BAND] = [`The Long Tide${T}`, `Salt and Paper${T}`, `Harbour Lights${T}`, `Mara Voss${T}`, `Iris Lowe${T}`, `Nell Arden${T}`];
const make = (u, x) => until(`${x.title} made`, () => u.ev(async x => {
  const [items, files] = await Promise.all(["items", "files"].map(n => app.require(n)));
  const c = document.createElement("canvas");
  [c.width, c.height] = x.size;
  const g = c.getContext("2d");
  const [W, H] = x.size;
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, x.paint[0]), sky.addColorStop(1, x.paint[1]);
  g.fillStyle = sky, g.fillRect(0, 0, W, H);
  g.fillStyle = x.paint[2], g.beginPath(), g.arc(W * 0.68, H * 0.4, Math.min(W, H) * 0.17, 0, 7), g.fill();
  for (let i = 0; i < 4; i++) {
    g.fillStyle = `rgba(8, 14, 30, ${0.25 + i * 0.16})`;
    g.beginPath(), g.moveTo(0, H);
    for (let a = 0; a <= W; a += 6) g.lineTo(a, H * (0.6 + i * 0.09) + Math.sin(a / (W / 7) + i * 1.7 + x.paint[1].length) * H * 0.03);
    g.lineTo(W, H), g.fill();
  }
  const f = await files.put(new File([x.title + Math.random()], `${x.title}${x.ext}`, { type: x.type }), { public: true, app: "drive", inline: true });
  return items.submit({ kind: x.kind, title: x.title, body: x.body ?? "", files: [{ ...f, preview: c.toDataURL("image/jpeg", 0.85), ...(x.long ? { duration: x.long } : {}), ...(x.height ? { height: x.height, width: Math.round((x.height * 16) / 9) } : {}) }], audience: "public", meta: x.meta });
}, x).catch(e => (say(x.title, e.message.split("\n")[0].slice(0, 200)), null)), 120000, { every: 3000 });
const film = (title, meta, more = {}) => ({ kind: "movie", title, meta: { genre: "Drama", ...meta }, size: [480, 270], type: "video/mp4", ext: ".mp4", long: 6120, height: 1080, paint: ["#1d3f5e", "#e79a5b", "#ffe2b0"], ...more });
const TIDE = { director: WHO, year: "1998", cast: "Ola Brand, Teo Marsh" };
const book = more => ({ kind: "book", title: BOOK, meta: { author: WRITER, publisher: "Quay Press", year: "2018" }, size: [260, 380], type: "application/pdf", ext: ".pdf", paint: ["#5b4a86", "#d9b38c", "#fff1d0"], ...more });
const song = (i, title, paint) => ({ kind: "music", title, meta: { artist: BAND, album: ALBUM, track: String(i), year: "2021", genre: "Folk" }, size: [320, 320], type: "audio/mp4", ext: ".m4a", long: 180 + 11 * i, paint });
const refs = {};
await Promise.all([
  (async () => {
    refs.a = await make(A, film(FILM, TIDE, { body: "A lighthouse keeper’s daughter comes home for one winter, and finds the harbour has kept a secret for her." }));
    refs.aBook = await make(A, book({}));
    for (const [i, t] of ["First Light", "Low Water"].entries()) await make(A, song(i + 1, t, ["#24506b", "#8fc1c9", "#fff"]));
  })(),
  (async () => {
    refs.b = await make(B, film(FILM, TIDE, { height: 720, paint: ["#3a2447", "#c8553d", "#ffd28a"] }));
    refs.cut = await make(B, film(`${FILM} (Director's Cut)`, TIDE, { long: 7300, paint: ["#3a2447", "#c8553d", "#ffd28a"] }));
    refs.remake = await make(B, film(FILM, { director: `Ines Roth${T}`, year: "2023" }, { paint: ["#0f3d33", "#7fb77e", "#f4f1bb"] }));
    refs.bare = await make(B, film(FILM, { director: WHO }, { paint: ["#444", "#999", "#ddd"] }));
    refs.clip = await make(B, film(FILM, TIDE, { long: 95, height: 2160, paint: ["#7a1f3d", "#f2b880", "#fff"] }));
    refs.bBook = await make(B, book({ paint: ["#20402f", "#c9d08b", "#fff8d0"] }));
    for (const [i, t] of ["First Light", "Low Water", "Homeward"].entries()) await make(B, song(i + 1, t, ["#59304a", "#e8a0a0", "#fff"]));
  })(),
]);
say("made", Object.values(refs).filter(Boolean).length);
await Promise.all([A, B].map(u => until("listed", () => u.ev(async () => (await (await app.require("catalog")).run()) === 0), 120000, { every: 3000 }).catch(() => null)));

// A GUEST.
await out(B);
const enc = encodeURIComponent;
const page = `#/discover/video/film/${enc(FILM)}/${enc(WHO)}/1998`;
let t = await shows(B, `#/discover/video/person/${enc(WHO)}`, ["4 versions"], CROSS_DEVICE_MS);
check("a guest: one card for the film, however many uploaded it", /4 versions/.test(t) && t.split(FILM).length === 3 && /2 videos/.test(t), t);
await shot(B, "director");
t = await shows(B, `#/discover/video/genre/Drama`, [FILM, "4 versions"], CROSS_DEVICE_MS);
check("... in its genre too, the remake and the one that leaves out its year beside it", t.split(FILM).length === 4, t);
await shot(B, "genre");
t = await shows(B, page, ["Versions", "Possibly the same", "Others with this name", "Other uploads"], CROSS_DEVICE_MS);
check("its page: what it is, its versions, the one that may be it, the remake", ["Versions", "Possibly the same", "Others with this name", "1998", WHO, "4 versions", "lighthouse"].every(x => t.includes(x)), t);
const opens = async u => (await links(u, ".cw-lib .do a"))[0]?.[1] ?? "";
check("the best picture plays first, not the clip said to be it", (await opens(B)).endsWith(refs.a), [await opens(B), refs]);
check("the clip is folded away", /Other uploads \(1\)/.test(t), t);
let vs = await links(B, ".cw-lib a.ver");
check("each upload opens its own page", [refs.a, refs.b, refs.cut, refs.clip, refs.bare].every(r => vs.some(v => v[1].endsWith(r))) && !vs.some(v => v[1].endsWith(refs.remake)), vs);
await shot(B, "film");
t = await shows(B, `#/discover/video/p/${refs.b}`, ["All 4 versions"], CROSS_DEVICE_MS, ".cw-page");
check("an upload's page leads to its other versions", t.includes("All 4 versions") && (await links(B, ".cw-page .fields a")).some(x => decodeURIComponent(x[1]).includes(`film/${FILM}`)), t);
await shot(B, "upload");
t = await shows(B, `#/discover/book/author/${enc(WRITER)}`, ["2 versions"], CROSS_DEVICE_MS);
check("a book is one card", t.includes("2 versions") && t.split(BOOK).length === 2, t);
t = await shows(B, `#/discover/book/work/${enc(BOOK)}/${enc(WRITER)}`, ["Versions", "Quay Press"], CROSS_DEVICE_MS);
check("... and its page has both", (await links(B, ".cw-lib a.ver")).length === 2 && (await opens(B)).endsWith(refs.aBook), [t, await links(B, ".cw-lib a.ver")]);
await shot(B, "book");
t = await shows(B, `#/discover/audio/album/${enc(BAND)}/${enc(ALBUM)}`, ["Versions", "Homeward"], CROSS_DEVICE_MS);
check("an album two people uploaded: whole, each song once, both to choose", ["Homeward", "3 songs", "2 songs", "Versions"].every(x => t.includes(x)) && t.split("Low Water").length === 2, t);
await shot(B, "album");
await Promise.all(B.p.frames().map(f => f.evaluate(() => document.querySelector(".cw-lib .ver[aria-pressed=false]")?.click()).catch(() => {})));
t = await until("the other's", async () => { const t = await words(B, ".cw-lib"); return t.includes("Homeward") ? null : t; }, 8000).catch(() => words(B, ".cw-lib"));
check("... the other person's, a press away", t.includes("Low Water") && !t.includes("Homeward"), t);

// WHO FOLLOWS B: B's first.
await register(B, `${fresh}-c3`, { say });
await B.ev(async did => (await (await app.require("edge")).people()).set("follow", did, true), B.did);
await new Promise(r => setTimeout(r, 4000)); // (saved, before the page goes)
await B.p.reload();
await pageReady(B.p);
t = await shows(B, page, ["From someone you know", "Other uploads"], CROSS_DEVICE_MS);
check("whose viewer follows B: B's film plays first, the rest folded", (await opens(B)).endsWith(refs.b) && /Other uploads/.test(t), [await opens(B), refs, t]);
await shot(B, "film-followed");
t = await shows(B, "#/discover/video", ["versions"], CROSS_DEVICE_MS);
check("Home: one card for the film's uploads", /\d versions/.test(t), t);
await shot(B, "home");
t = await shows(B, "#/discover/book", ["2 versions"], CROSS_DEVICE_MS, ".vd");
check("Book's shelf: one card for the book", t.includes("2 versions"), t);
await shot(B, "shelf");
console.log(fails.length ? `RESULT FAIL: ${fails.join("; ")}` : "RESULT PASS");
await b.close();
