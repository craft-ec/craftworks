// STUDIO (`studio`, `bulk`, `media-details`): A (fx) has uploads of every kind, in public, for itself and in a space. They
// are all in one list; found, narrowed, sorted; twenty changed on one press (a frame's click alone gives 16 writes), a
// long description not cut by it; seen by nobody else, then by everyone; one edited (title, cover, tags, who may comment),
// its file replaced with its comments kept; B's (fy) comment read and answered; one deleted, gone for B.
//   node k142-studio.mjs <fresh>          (SHOTS=<dir>: pictures, a computer's and a phone's)
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const { execFileSync } = await import("node:child_process");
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
  p.on("console", m => /is not granted|not declared/.test(m.text()) && check(`nothing refused to the app (${port})`, false, m.text()));
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  return { p, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
}
const frameWith = async (u, sel) => {
  for (const f of u.p.frames()) if (await f.evaluate(sel => !!document.querySelector(sel), sel).catch(() => false)) return f;
  return null;
};
const words = async (u, sel) => (await Promise.all(u.p.frames().map(f => f.evaluate(sel => [...document.querySelectorAll(sel)].map(x => x.innerText).join("\n"), sel).catch(() => "")))).join("\n");
const go = (u, hash) => u.ev(h => { location.hash = h; }, hash);
const shows = async (u, hash, want, ms = CROSS_DEVICE_MS, sel = ".st") => {
  if (hash) await go(u, hash);
  await new Promise(r => setTimeout(r, 700));
  for (const end = Date.now() + ms; ; await new Promise(r => setTimeout(r, 400))) {
    const t = await words(u, sel);
    if (want.every(w => (w instanceof RegExp ? w.test(t) : t.includes(w))) || Date.now() > end) return t;
  }
};
const shot = async (u, name) => {
  if (!SHOTS) return;
  await u.p.waitForTimeout(1200);
  await u.p.screenshot({ path: `${SHOTS}/${name}.png` });
  await u.p.setViewportSize({ width: 390, height: 844 });
  await u.p.waitForTimeout(1200);
  await u.p.screenshot({ path: `${SHOTS}/${name}-phone.png` });
  await u.p.setViewportSize({ width: 1280, height: 900 });
  await u.p.waitForTimeout(600);
};
const [A, B] = await Promise.all([open(17691, "#/chat"), open(17692, "#/chat")]);
for (const u of [A, B]) {
  if (!(await u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false))) continue;
  await u.ev(async () => (await app.require("auth")).logout()).catch(() => {});
  await u.p.reload();
  await pageReady(u.p);
}
// A VISITOR is told in the page, and logs in from there. (Any page may itself ask a visitor to log in some seconds after it
// opens: closed, where it comes.)
const G = await open(17692, "#/studio");
let t = await shows(G, null, ["Log in to open yours"], 60000, ".cw-state");
check("a visitor is told", t.includes("Log in to open yours"), t);
await G.f.locator(".auth-dialog button.close").first().click({ timeout: 8000 }).catch(() => {});
await shot(G, "visitor");
await (await frameWith(G, ".cw-state button")).locator(".cw-state button").first().click();
check("... and can log in from there", await G.f.locator(".auth-dialog").waitFor({ timeout: 20000 }).then(() => true, () => false), null);
await G.p.close();
[A.did, B.did] = await Promise.all([register(A, `${fresh}-a1`, { say }), register(B, `${fresh}-b2`, { say })]);
const T = SHOTS ? "" : ` ${fresh}`;

// WHAT A HAS: made as an upload makes it (`items.submit`).
const put = x => A.ev(async x => {
  const [items, files] = await Promise.all(["items", "files"].map(n => app.require(n)));
  const c = Object.assign(document.createElement("canvas"), { width: x.w ?? 320, height: x.h ?? 320 });
  const g = c.getContext("2d");
  const sky = g.createLinearGradient(0, 0, c.width * 0.4, c.height);
  sky.addColorStop(0, `hsl(${x.hue} 60% 30%)`); sky.addColorStop(1, `hsl(${x.hue + 50} 75% 68%)`);
  g.fillStyle = sky; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = `hsl(${x.hue + 60} 85% 80%)`; g.beginPath(); g.arc(c.width * 0.68, c.height * 0.36, c.height * 0.13, 0, 7); g.fill();
  for (let i = 0; i < 3; i++) { g.fillStyle = `hsl(${x.hue - 10} 45% ${26 - i * 7}%)`; g.beginPath(); g.moveTo(0, c.height); for (let k = 0; k <= 32; k++) g.lineTo((k / 32) * c.width, c.height * (0.62 + i * 0.12) + Math.sin(k * 0.45 + i * 2 + x.hue) * c.height * 0.06); g.lineTo(c.width, c.height); g.fill(); }
  const f = await files.put(new File([x.title + Math.random()], `${x.title}.bin`, { type: x.type }), { public: !x.board && x.audience !== "private", app: "drive", inline: true });
  const board = x.board ?? null;
  return items.submit({ kind: x.kind, title: x.title, body: x.body ?? "", board, audience: x.audience ?? (board ? "members" : "public"), at: Date.now() - (x.days ?? 0) * 86400000,
    files: [{ ...f, ...(x.bare ? {} : { preview: c.toDataURL("image/jpeg", 0.8) }), ...(x.long ? { duration: x.long } : {}), ...(x.kind === "book" ? { book: true } : {}) }], meta: x.meta ?? {} });
}, x);
const V = { w: 480, h: 270, type: "video/mp4" }, S = { type: "audio/mpeg" }, BK = { type: "application/pdf", w: 260, h: 390 }, IM = { type: "image/jpeg", w: 400, h: 400 };
const CLUB = await A.ev(async n => (await (await app.require("space")).create("server", n)).id, `Harbour Film Club${T}`);
const LONG = `The crossing in one take. ${"We left before first light and came back with the tide. ".repeat(60)}The end of it.`;
const film = await put({ ...V, kind: "video", title: `Crossing the bay at dawn${T}`, body: LONG, long: 754, hue: 205, meta: { tags: ["sea", "boats"] } });
await put({ ...V, kind: "video", title: `How we built the slipway${T}`, body: "Six weekends, start to finish.", long: 1312, hue: 24, days: 3 });
await put({ ...V, kind: "video", title: `Raw footage, second camera${T}`, long: 3805, hue: 265, bare: true, audience: "private", days: 4 });
await put({ ...V, kind: "video", title: `Club night: short films${T}`, body: "The four that were shown.", long: 5120, hue: 330, board: CLUB, days: 6 });
const photo = await put({ ...IM, kind: "image", title: `Fog over the harbour${T}`, body: "", hue: 190, days: 2 });
const buoy = await put({ ...IM, kind: "image", title: `Red buoy${T}`, body: "From the pier.", hue: 0, days: 9 });
await put({ ...BK, kind: "book", title: `Notes on small boats${T}`, body: "Second edition.", hue: 140, days: 12, meta: { author: "Iris Lowe" } });
const songs = [];
for (const [i, n] of ["Low Water", "Harbour Lights", "Rope and Tar", "Nine Knots", "The Pilot", "Slack Tide", "Lamp Room", "Salt", "Northerly", "Moorings", "Home by Six", "Fathoms", "The Long Pier", "Gull Song", "Undertow", "Breakwater", "Night Ferry", "Cast Off", "Dry Dock", "Tidemark"].entries())
  songs.push(await put({ ...S, kind: "music", title: `${n}${T}`, hue: 30 + i * 16, long: 150 + i * 9, days: 14 + i, meta: { artist: "The Mooring Lines" } }));
say("made", songs.length + 7);

// B LOOKS, votes and comments.
await until("B sees the film", () => B.ev(async ref => !!(await (await app.require("items")).get(ref)), film), CROSS_DEVICE_MS * 2, { every: 2000 });
await B.ev(async ([film, photo]) => {
  const items = await app.require("items");
  await items.view(film); await items.view(photo); await items.vote(film, 1);
  await items.comment(film, null, "The light at four minutes in is wonderful. Which camera was this?");
}, [film, photo]);

// THE LIST.
t = await shows(A, "#/studio", ["27 uploads", "Crossing the bay"], CROSS_DEVICE_MS * 2);
check("every kind and place is in one list", ["27 uploads", "Raw footage", "Harbour Film Club", "Fog over", "Notes on small", "Only you", "Members"].every(w => t.includes(w)), t);
let f = await until("the studio", () => frameWith(A, ".st .line .it"), 60000);
t = await shows(A, null, [/1\s+1\s+1/], CROSS_DEVICE_MS);
check("its views, comments and votes", /1\s+1\s+1/.test(t), t.slice(0, 1500));
await shot(A, "uploads");
await f.fill('.st input[type=search]', "buoy");
t = await words(A, ".st");
check("found by a word", t.includes("1 of 27") && t.includes("Red buoy") && !t.includes("slipway"), t);
await f.fill('.st input[type=search]', "");
await f.selectOption('.st select[aria-label="Seen by anyone"]', "not");
t = await words(A, ".st .line");
check("narrowed to what is not public", t.includes("2 of 27") && t.includes("Raw footage") && t.includes("Club night"), t);
await f.selectOption('.st select[aria-label="Seen by anyone"]', "");
await f.selectOption('.st select[aria-label="Nothing missing"]', "cover");
t = await words(A, ".st .line");
check("narrowed to what has no cover", t.includes("1 of 27") && t.includes("Raw footage"), t);
await f.selectOption('.st select[aria-label="Nothing missing"]', "");

// TWENTY AT ONCE: their details.
await shows(A, "#/studio/audio", ["20 uploads"]);
f = await frameWith(A, ".st .line.top .tick");
await f.click(".st .line.top .tick");
await f.waitForSelector(".st .chosen:not([hidden])");
check("twenty are chosen", (await words(A, ".st .chosen")).includes("20 chosen"), await words(A, ".st .chosen"));
await shot(A, "chosen");
await f.locator(".st .chosen button", { hasText: "Edit details" }).click();
await f.fill('.cw-mdet [name="meta.album"]', "Slack Water");
await f.fill('.cw-mdet [name="addTags"]', "sea, songs");
await shot(A, "together");
await f.locator(".cw-mdet button[type=submit]").click();
await f.waitForSelector(".cw-mdet", { state: "detached", timeout: 180000 }).catch(() => {});
const albums = await A.ev(async refs => { const items = await app.require("items"); return (await Promise.all(refs.map(r => items.get(r)))).filter(i => i?.meta?.album === "Slack Water" && i.meta.artist && i.meta.tags?.join() === "sea,songs").length; }, songs);
check("twenty changed on one press, the rest of each kept", albums === 20, [albums, await words(A, ".cw-mdet")]);

// WHO SEES THEM: two, not in public any more; then again.
const line = (name) => f.locator(".st .line", { hasText: name });
const choose = async (...names) => { for (const n of names) await line(n).locator(".tick").click(); };
const seenOf = refs => A.ev(async refs => { const items = await app.require("items"); return Promise.all(refs.map(async r => (await items.placeOf((await items.get(r)) ?? r))?.public)); }, refs);
t = await words(A, ".st .chosen");
if (t.includes("chosen")) await f.locator(".st .chosen button", { hasText: "Clear" }).click();
await choose("Low Water", "Harbour Lights");
await f.locator(".st .chosen button", { hasText: "Stop showing in public" }).click();
await until("hidden", async () => (await words(A, ".st .line")).split("Only you").length === 3, 120000).catch(() => null);
check("two are not public any more", (await seenOf(songs.slice(0, 2))).every(x => x === false), await words(A, ".st"));
await choose("Low Water", "Harbour Lights");
await f.locator(".st .chosen button", { hasText: "Make public" }).click();
await until("asked", async () => (await words(A, ".cw-ask")).includes("Show 2 items to everyone"), 20000).catch(() => null);
check("the page asks before showing them to everyone", (await words(A, ".cw-ask")).includes("Show 2 items to everyone"), await words(A, ".cw-ask"));
await (await frameWith(A, ".cw-ask")).click(".cw-ask button[type=submit]");
await until("public", async () => (await seenOf(songs.slice(0, 2))).every(Boolean), 120000).catch(() => null);
check("and they are public again", (await seenOf(songs.slice(0, 2))).every(Boolean), await words(A, ".st"));

// ONE: its page.
await go(A, `#/studio/e/${encodeURIComponent(film)}`);
f = await until("its form", () => frameWith(A, '.st .cw-mdf [name="title"]'), 60000);
check("its whole description is there", (await f.inputValue('.cw-mdf [name="body"]')) === LONG.trim(), (await f.inputValue('.cw-mdf [name="body"]')).length);
await A.p.waitForTimeout(1500);
await shot(A, "one");
const made = (...args) => execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", ...args, "pipe:1"], { maxBuffer: 1 << 26 });
const png = made("-i", "color=c=orange:s=320x180", "-frames:v", "1", "-f", "image2pipe", "-c:v", "png");
const before = await A.ev(async r => { const i = await (await app.require("items")).get(r); return { cover: i.files[0].preview, key: i.files[0].key ?? i.files[0].hash ?? JSON.stringify(i.files[0]).length }; }, film);
await f.fill('.cw-mdf [name="title"]', `Crossing the bay${T}`);
await f.setInputFiles('.cw-mdf [name="cover"]', { name: "c.png", mimeType: "image/png", buffer: png });
await A.p.waitForTimeout(1000);
await f.locator(".cw-mdf button[type=submit]").click();
const now = () => A.ev(async r => { const i = await (await app.require("items")).get(r); return i && { title: i.title, body: i.body, cover: i.files[0]?.preview, name: i.files[0]?.name, tags: i.meta.tags, comments: i.comments, pub: i.pub }; }, film);
await until("saved", async () => (await now())?.title === `Crossing the bay${T}`, 60000).catch(() => null);
let n = await now();
check("one edited: title and cover new, the rest as it was", n.title === `Crossing the bay${T}` && n.cover && n.cover !== before.cover && n.body === LONG.trim() && n.tags.join() === "sea,boats", { ...n, cover: n.cover?.length, body: n.body?.length });

// ITS FILE REPLACED.
await A.p.waitForTimeout(1500);
f = await until("its form", () => frameWith(A, '.st [name="replace"]'), 60000);
await f.setInputFiles('.st [name="replace"]', { name: "wrong.png", mimeType: "image/png", buffer: png });
await until("said", async () => (await words(A, ".st > .said")).includes("is not a video"), 20000).catch(() => null);
check("a picture does not replace a video", (await words(A, ".st > .said")).includes("is not a video"), await words(A, ".st > .said"));
const clip = made("-i", "testsrc2=s=320x180:r=12:d=2", "-c:v", "libvpx", "-b:v", "150k", "-f", "webm");
await f.setInputFiles('.st [name="replace"]', { name: "second-cut.webm", mimeType: "video/webm", buffer: clip });
await until("replaced", async () => { const x = await A.ev(async () => (await (await app.require("publishing")).list()).filter(j => j.replace)); return ["done", "failed"].includes(x[0]?.state); }, 240000).catch(() => null);
const cover = n.cover;
n = await now();
const job = await A.ev(async () => (await (await app.require("publishing")).list()).find(j => j.replace));
check("its file replaced: same address, its comment, its cover and its title kept", job?.state === "done" && n.cover === cover && n.title === `Crossing the bay${T}` && n.comments === 1 && JSON.stringify(await A.ev(async r => (await (await app.require("items")).get(r)).files, film)).length !== before.key, { job, n: { ...n, cover: n.cover?.length, body: n.body?.length } });
check("B has the new one at the same address", await until("B's", () => B.ev(async ([r, title]) => (await (await app.require("items")).get(r))?.title === title, [film, `Crossing the bay${T}`]), CROSS_DEVICE_MS, { every: 2000 }).catch(() => false), null);

// WHO SEES ONE, and who may comment, from its page.
await go(A, `#/studio/e/${encodeURIComponent(buoy)}`);
f = await until("its form", async () => { const x = await frameWith(A, '.st [name="audience"]'); return x && (await x.inputValue('.cw-mdf [name="title"]')).startsWith("Red buoy") ? x : null; }, 60000);
const ruleOf = () => A.ev(async r => { const items = await app.require("items"); const i = await items.get(r); return { write: i?.meta?.write ?? null, pub: (await items.placeOf(i ?? r)).public, body: i?.body }; }, buoy);
const picks = await f.locator('.cw-aud [name="write"] option').evaluateAll(o => o.map(x => x.value));
await f.locator(".cw-aud").evaluate(x => x.querySelectorAll("details").forEach(d => (d.open = true)));
await f.selectOption('.cw-aud [name="write"]', picks.at(-1));
await f.locator(".cw-mdf button[type=submit]").click();
await until("its rule", async () => Object.values((await ruleOf()).write ?? {}).includes(picks.at(-1)), 60000).catch(() => null);
let rule = await ruleOf();
check("who may comment, changed from its page", Object.values(rule.write ?? {}).includes(picks.at(-1)) && rule.pub === true, { rule, picks });
await A.p.waitForTimeout(1500);
f = await until("its form", () => frameWith(A, '.st [name="audience"]'), 60000);
check("... and shown there again", (await f.inputValue('.cw-aud [name="write"]')) === picks.at(-1), await f.inputValue('.cw-aud [name="write"]'));
await f.selectOption('.cw-aud [name="audience"]', "private");
await f.locator(".cw-mdf button[type=submit]").click();
await until("private", async () => !(await ruleOf()).pub, 60000).catch(() => null);
rule = await ruleOf();
check("only for oneself, from its page: the rest of it kept", rule.pub === false && rule.body === "From the pier.", rule);

// COMMENTS: read, answered.
t = await shows(A, "#/studio/comments", ["Which camera"]);
check("what B wrote is there, and on what", t.includes("Which camera") && t.includes("Crossing the bay"), t);
await shot(A, "comments");
f = await frameWith(A, ".st .talk");
await f.locator(".st .talk button", { hasText: "Reply" }).first().click();
await f.fill(".st .talk textarea", "A borrowed one, thank you!");
await f.locator(".st .talk button[type=submit]").click();
t = await shows(A, null, ["answered"], 60000);
check("answered here", /· answered/.test(t), t);
check("B reads the answer", await until("the answer", () => B.ev(async r => JSON.stringify(await (await app.require("items")).thread(r)).includes("A borrowed one"), film), CROSS_DEVICE_MS, { every: 2000 }).catch(() => false), null);

// STATS: counts, never names.
t = await shows(A, "#/studio/stats", ["Most viewed", "Crossing the bay"]);
check("the numbers", /27\s*\n?\s*Uploads/i.test(t) || /Uploads\s*\n?\s*27/i.test(t), t.slice(0, 600));
const nameB = await B.ev(async d => (await app.require("directory")).name(d), B.did).catch(() => null);
check("never who", !nameB || !t.includes(nameB), nameB);
await shot(A, "stats");

// ONE DELETED, asked by the page.
await shows(A, "#/studio/image", ["2 uploads"]);
f = await frameWith(A, ".st .line .it");
await choose("Fog over");
await f.locator(".st .chosen button", { hasText: "Delete" }).click();
await until("asked", async () => (await words(A, ".cw-ask")).includes("Delete 1 item"), 20000).catch(() => null);
await (await frameWith(A, ".cw-ask")).click(".cw-ask button[type=submit]");
t = await shows(A, null, ["1 upload"], 60000, ".st .line.top");
check("deleted: gone from the list", !(await words(A, ".st .line")).includes("Fog over"), t);
check("... and for B", await until("gone for B", () => B.ev(async r => !(await (await app.require("items")).get(r)), photo), CROSS_DEVICE_MS, { every: 2000 }).catch(() => false), null);

say("RESULT", fails.length ? `FAIL ${fails.length}: ${fails.join("; ")}` : "PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
