// AUDIO AND VIDEO, BROWSED: by artist, album, show, genre, year, category (`media-browse`) — in every place, and only what
// its viewer may open. A (fx) publishes an album, a song for A alone, an episode, one that says nothing, and an album in a
// space for its members. A sees all of A's own, each on its pages, the album in its order. B (fy), a GUEST and then logged
// in, sees A's public ones and never the private one, nor the space's; no Edit on another's. What A corrects, B sees.
// A's playlist is listed in both apps.
//   node k105-browse.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : JSON.stringify(got)?.slice(0, 600)), ok || fails.push(what));
async function open(port, hash) {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await traced(p, `${port}`, TRACE);
  p.on("pageerror", e => check(`no error on the page (${port})`, false, e.message));
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  return { p, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
}
// The library's own words (never the side panel's).
const lib = async u => (await Promise.all(u.p.frames().map(f => f.evaluate(() => document.querySelector(".cw-lib")?.innerText ?? "").catch(() => "")))).join("\n");
const shows = async (u, hash, want, ms = 20000) => {
  await u.ev(h => { location.hash = h; }, hash);
  await new Promise(r => setTimeout(r, 700)); // (the page before it gone)
  for (const end = Date.now() + ms; ; await new Promise(r => setTimeout(r, 400))) {
    const t = await lib(u);
    if (want.every(w => t.includes(w)) || Date.now() > end) return t;
  }
};
const has = (t, yes, no = []) => yes.every(x => t.includes(x)) && !no.some(x => t.includes(x));
const inOrder = (t, xs) => xs.every((x, i) => t.includes(x) && (!i || t.lastIndexOf(x) > t.lastIndexOf(xs[i - 1])));

const [A, B] = await Promise.all([open(17691, "#/chat"), open(17692, "#/chat")]);
const loggedIn = u => u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false);
for (const u of [A, B])
  if (await loggedIn(u)) {
    await u.ev(async () => (await app.require("auth")).logout()).catch(() => {});
    await u.p.reload();
    await pageReady(u.p);
  }
A.did = await register(A, `${fresh}-a1`, { say });
const NIGHT = { artist: "Ada Finch", album: "Night Garden", year: "2020", genre: "Folk" };
const SONGS = [
  { kind: "music", title: "Closing Song", meta: { ...NIGHT, track: "3" } },
  { kind: "music", title: "Opening Song", meta: { ...NIGHT, track: "1" } },
  { kind: "music", title: "Middle Song", meta: { ...NIGHT, track: "2" } },
  { kind: "music", title: "Secret Song", meta: { ...NIGHT, album: "Kept Album", genre: "Hidden genre" }, audience: "private" },
  { kind: "podcast", title: "First Talk", meta: { show: "Long Talks", episode: "1", category: "Society", host: "Ines Roth" } },
  { kind: "audiobook", title: "Chapter One", meta: { author: "Iris Lowe", book: "Salt and Paper", chapter: "1", narrator: "Teo Marsh" } },
  { kind: "audio", title: "Unnamed recording", meta: {} },
];
const make = (x, board = null) => until(`${x.title} made`, () => A.ev(async ([x, board]) => {
  const [items, files] = await Promise.all(["items", "files"].map(n => app.require(n)));
  const audience = x.audience ?? (board ? "members" : "public");
  const f = await files.put(new File([x.title], `${x.title}.bin`, { type: "audio/mp4" }), { public: audience === "public", app: "drive", inline: true });
  return items.submit({ kind: x.kind, title: x.title, body: "", files: [f], audience, board, meta: x.meta });
}, [x, board]).catch(e => (say(x.title, e.message.split("\n")[0].slice(0, 200)), null)), 120000, { every: 3000 });
const pictures = async (u, name) => {
  await u.p.waitForTimeout(1500);
  await u.p.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  await u.p.setViewportSize({ width: 390, height: 844 });
  await u.p.waitForTimeout(1200);
  await u.p.screenshot({ path: `${process.env.SHOTS}/${name}-phone.png` });
  await u.p.setViewportSize({ width: 1280, height: 900 });
};
const refs = {};
for (const x of SONGS) refs[x.title] = await make(x);
const room = await until("a space", () => A.ev(async () => {
  const [space, roles] = await Promise.all(["space", "roles"].map(n => app.require(n)));
  const sp = (await space.mine()).find(s => s.name === "Band room") ?? (await space.create("server", "Band room"));
  const r = await roles.of(sp);
  await r.settled;
  await r.enable("audio", true);
  return sp.id;
}).catch(e => (say(e.message.split("\n")[0].slice(0, 200)), null)), 120000, { every: 3000 });
await make({ kind: "music", title: "Rehearsal Take", meta: { artist: "The Band", album: "Demos", track: "1" } }, room);
say("made");

// A's OWN.
let t = await shows(A, "#/audio", ["Night Garden", "Ada Finch", "Long Talks", "Unnamed recording"]);
check("the home holds the album, its artist, the podcast and the one that says nothing", has(t, ["Night Garden", "Ada Finch", "Long Talks", "Unnamed recording"]), t);
t = await shows(A, "#/audio/album/Ada%20Finch/Night%20Garden", ["Closing Song"]);
check("an album is in its songs' order", inOrder(t, ["Opening Song", "Middle Song", "Closing Song"]) && !t.includes("Secret Song"), t);
t = await shows(A, "#/audio/artist/Ada%20Finch", ["Kept Album"]);
check("an artist has every album, the private one too for its owner", has(t, ["Night Garden", "Kept Album"], ["First Talk"]), t);
for (const [sub, yes] of [["genres", "Folk"], ["genre/Folk", "Middle Song"], ["years", "2020"], ["year/2020", "Middle Song"], ["categories", "Society"], ["category/Society", "First Talk"], ["show/Long%20Talks", "First Talk"], ["unsorted", "Unnamed recording"]]) {
  t = await shows(A, `#/audio/${sub}`, [yes]);
  check(`its page ${sub}`, t.includes(yes), t);
}
// HOME is the library's twin: the same tabs and pages, with all A may open — the private song and the space's too.
const tabsOf = async u => (await Promise.all(u.p.frames().map(f => f.evaluate(() => [...document.querySelectorAll(".cw-lib-nav a")].map(a => a.innerText)).catch(() => [])))).flat().join("|");
await shows(A, "#/audio", ["Night Garden"]);
const tabs = await tabsOf(A);
t = await shows(A, "#/discover/audio", ["Night Garden", "Demos"]);
const homeTabs = await tabsOf(A);
check("Home has the library's tabs", !!tabs && homeTabs === tabs, [tabs, homeTabs]);
check("Home holds the private song's album and the space's", has(t, ["Night Garden", "Kept Album", "Demos"]), t);
await A.ev(h => { location.hash = h; }, "#/discover/audio/all");
const listed = async () => (await Promise.all(A.p.frames().map(f => f.evaluate(() => [...document.querySelectorAll(".cw-song")].map(x => x.innerText).join("\n")).catch(() => "")))).join("\n");
await until("Home's whole list", async () => has(await listed(), ["Secret Song", "Rehearsal Take", "Middle Song"]), 20000).catch(() => null);
check("... and so does its list of everything", has(await listed(), ["Secret Song", "Rehearsal Take", "Middle Song"]), await listed());
// A NAME, in a list, opens its page: not the song's.
for (const [where, inn] of [["#/audio/songs", ".cw-lib"], ["#/audio/all", ".cw-song"]]) {
  await A.ev(h => { location.hash = h; }, where);
  await until(`a name in ${where}`, async () => (await Promise.all(A.p.frames().map(f => f.evaluate(inn => { const x = [...document.querySelectorAll(`${inn} .by`)].find(x => x.textContent === "Ada Finch"); x?.click(); return !!x; }, inn).catch(() => false)))).some(Boolean), 20000).catch(() => null);
  const at = await until("their page", async () => (/\/audio\/artist\/Ada/.test(await A.ev(() => location.hash)) ? "there" : null), 5000).catch(() => A.ev(() => location.hash));
  check(`an artist's name in ${where} opens their page`, at === "there", at);
}
// (... and a person's name in a card opens their card, the list staying.)
await A.ev(h => { location.hash = h; }, "#/audio/all");
await until("a person's name", async () => (await Promise.all(A.p.frames().map(f => f.evaluate(() => { const x = [...document.querySelectorAll(".cw-song .by")].find(x => x.textContent.startsWith("#")); x?.click(); return !!x; }).catch(() => false)))).some(Boolean), 20000).catch(() => null);
await new Promise(r => setTimeout(r, 1500));
check("a person's name in a card leaves the list open", (await A.ev(() => location.hash)) === "#/audio/all", await A.ev(() => location.hash));
// PLAYLISTS: one made is listed in both apps (an app reads only the kinds it is granted: 12-25, a merge dropped it, and
// the page said there were none).
await A.ev(async refs => (await app.require("bundles")).make("Rainy Walk", null, { playlist: true, members: refs }), [refs["Opening Song"], refs["First Talk"]]);
for (const where of ["#/audio/lists", "#/video/lists"]) {
  await A.ev(h => { location.hash = h; }, where);
  const listed = await until(`the playlist in ${where}`, async () => (await Promise.all(A.p.frames().map(f => f.evaluate(() => /Rainy Walk/.test(document.querySelector(".vd")?.innerText ?? "")).catch(() => false)))).some(Boolean), 15000).catch(() => false);
  check(`a playlist is listed in ${where}`, !!listed, listed);
}
// A SPACE's: its own, and only its own.
t = await shows(A, `#/s/${room}/audio`, ["Demos"]);
check("a space's home holds what is in the space, and nothing of A's own", has(t, ["Demos", "The Band"], ["Night Garden", "Long Talks"]), t);
t = await shows(A, `#/s/${room}/audio/album/The%20Band/Demos`, ["Rehearsal Take"]);
check("a space's album has its page", t.includes("Rehearsal Take"), t);

// B, FROM OUTSIDE: a guest, then logged in.
const seen = async who => {
  const at = `#/audio/u/${A.did}`;
  let t = await shows(B, at, ["Night Garden", "Long Talks"], CROSS_DEVICE_MS);
  check(`${who}: A's home, without the private song or the space's`, has(t, ["Night Garden", "Long Talks"], ["Secret Song", "Kept Album", "Hidden genre", "Demos", "Rehearsal Take"]), t);
  t = await shows(B, `${at}/album/Ada%20Finch/Night%20Garden`, ["Closing Song"]);
  check(`${who}: A's album in order, with nothing to edit`, inOrder(t, ["Opening Song", "Middle Song", "Closing Song"]) && !/\bEdit\b/.test(t), t);
  t = await shows(B, `${at}/artist/Ada%20Finch`, ["Night Garden"]);
  check(`${who}: the artist without the private album`, has(t, ["Night Garden"], ["Kept Album", "Secret Song"]), t);
  t = await shows(B, `${at}/genres`, ["Folk"]);
  check(`${who}: the genres without the private song's`, has(t, ["Folk"], ["Hidden genre"]), t);
  t = await shows(B, `${at}/unsorted`, ["Unnamed recording"]);
  check(`${who}: no details to add to another's`, !/Add details/.test(t), t);
};
await seen("a guest");
if (process.env.SHOTS) await B.p.screenshot({ path: `${process.env.SHOTS}/browse-guest.png` });
B.did = await register(B, `${fresh}-b2`, { say });
await seen("someone logged in");

// WHO IS IN A PODCAST OR AN AUDIOBOOK, apart from who makes the music; and what an empty one says.
t = await shows(B, `#/audio/u/${A.did}/people`, ["Ines Roth", "Teo Marsh"]);
check("hosts and narrators: a podcast's and an audiobook's, no artist or writer", has(t, ["Hosts and narrators", "Ines Roth", "Teo Marsh"], ["Ada Finch", "Iris Lowe"]), t);
if (process.env.SHOTS) await pictures(B, "people");
t = await shows(B, `#/audio/u/${A.did}/artists`, ["Ada Finch"]);
check("artists: who the music is by, no host or narrator", has(t, ["Ada Finch"], ["Ines Roth", "Teo Marsh"]), t);
// (One thing of each that names nobody: with nothing at all, the whole place says so instead.)
for (const kind of ["audio", "video"]) await until(`B's ${kind}`, () => B.ev(async kind => (await app.require("items")).submit({ kind, title: `Bare ${kind}`, body: "", files: [], audience: "public", meta: {} }), kind).catch(() => null), 60000, { every: 3000 });
for (const [app, sub, words] of [["audio", "people", "No hosts or narrators yet."], ["video", "people", "No cast or directors yet."], ["audio", "artists", "A song shows here"], ["video", "artists", "A music video shows here"]]) {
  t = await shows(B, `#/${app}/u/${B.did}/${sub}`, [words]);
  check(`nothing in ${app}'s ${sub}: ${words}`, t.includes(words), t);
  if (process.env.SHOTS && sub === "people") await pictures(B, `empty-${app}`);
}

// CORRECTED by A, seen by B.
await A.ev(async ([ref, meta]) => { const items = await app.require("items"); const it = (await items.list({}, "new", ["podcast"], { window: "all" })).find(i => i.ref === ref); await items.editItem(ref, it.body ?? "", { title: it.title, meta: { ...it.meta, ...meta } }); }, [refs["First Talk"], { category: "History" }]);
t = await shows(A, "#/audio/category/History", ["First Talk"]);
check("corrected, it is on its new category's page", t.includes("First Talk"), t);
t = await shows(B, `#/audio/u/${A.did}/category/History`, ["First Talk"], CROSS_DEVICE_MS);
check("... and for someone else", t.includes("First Talk"), t);
console.log(fails.length ? `RESULT FAIL: ${fails.join("; ")}` : "RESULT PASS");
await b.close();
