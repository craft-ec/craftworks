// THE PUBLIC CATALOGS (`catalog`): what a person makes public is listed under its artist, album, writer, genre … by its own
// schema, and only that. A (fx) publishes a song, a book and an audiobook of one writer, a film, and in a public space a
// song for everyone and one for its members; keeps one to itself and one unlisted. B (fy), a GUEST, reads the lists as they
// are (a pointer, nothing else) and the pages made from them; then A renames, hides and removes, and B lists falsely.
//   node k110-catalog.mjs <fresh>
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
const shows = async (u, hash, want, ms = 20000, not = []) => {
  await u.ev(h => { location.hash = h; }, hash);
  await new Promise(r => setTimeout(r, 700)); // (the page before it gone)
  for (const end = Date.now() + ms; ; await new Promise(r => setTimeout(r, 400))) {
    const t = await lib(u);
    if ((want.every(w => t.includes(w)) && !not.some(w => t.includes(w)) && t.length > 90) || Date.now() > end) return t;
  }
};
const has = (t, yes, no = []) => yes.every(x => t.includes(x)) && !no.some(x => t.includes(x));
const [A, B] = await Promise.all([open(17691, "#/chat"), open(17692, "#/chat")]);
const loggedIn = u => u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false);
for (const u of [A, B])
  if (await loggedIn(u)) {
    await u.ev(async () => (await app.require("auth")).logout()).catch(() => {});
    await u.p.reload();
    await pageReady(u.p);
  }
A.did = await register(A, `${fresh}-a1`, { say });
const T = fresh; // (every name this run's own: the lists hold what every run before put there)
const SONG = { kind: "music", title: `Open Song ${T}`, meta: { artist: `Ada ${T}`, album: `Garden ${T}`, year: "2020", genre: `Folk ${T}` } };
const make = (x, board = null) => until(`${x.title} made`, () => A.ev(async ([x, board]) => {
  const [items, files] = await Promise.all(["items", "files"].map(n => app.require(n)));
  const audience = x.audience ?? "public";
  const type = { music: "audio/mp4", audiobook: "audio/mp4", movie: "video/mp4", book: "application/pdf" }[x.kind];
  const f = await files.put(new File([x.title], `${x.title}.bin`, { type }), { public: audience === "public", app: "drive", inline: true });
  return items.submit({ kind: x.kind, title: x.title, body: "", files: [{ ...f, ...(x.kind === "book" ? { book: true } : {}) }], audience, board, meta: x.meta });
}, [x, board]).catch(e => (say(x.title, e.message.split("\n")[0].slice(0, 200)), null)), 120000, { every: 3000 });
// A list as its bags hold it.
const raw = (u, name) => u.ev(async name => { const long = (await app.require("index")).bag.long; const out = []; for (let k = null; ; ) { const got = await long.read(name, k); out.push(...got.items); if ((k = got.before) === null) return out; } }, name).catch(e => [{ ERR: e.message }]);
const key = s => s.toLowerCase();
const listed = async (name, ref, ms = CROSS_DEVICE_MS) => { for (const end = Date.now() + ms; ; await new Promise(r => setTimeout(r, 2000))) { const l = await raw(B, name); if (l.some(x => x.ref === ref) || Date.now() > end) return l; } };

const song = await make(SONG);
const kept = await make({ ...SONG, title: `Kept Song ${T}`, audience: "private", meta: { ...SONG.meta, album: `Kept album ${T}` } });
const unlisted = await make({ ...SONG, title: `Unlisted Song ${T}`, meta: { ...SONG.meta, album: `Unlisted album ${T}`, unlisted: true } });
const book = await make({ kind: "book", title: `Book ${T}`, meta: { author: `Writer ${T}`, publisher: `Press ${T}`, year: "2020" } });
const heard = await make({ kind: "audiobook", title: `Chapter ${T}`, meta: { author: `Writer ${T}`, book: `Told ${T}`, chapter: "1" } });
const film = await make({ kind: "movie", title: `Film ${T}`, meta: { director: `Writer ${T}`, cast: `Actor ${T}`, genre: `Folk ${T}`, year: "2020" } });
const other = await make({ ...SONG, title: `Other Song ${T}`, meta: { artist: `Eve ${T}`, genre: `Folk ${T}` } });
const room = await until("a public space", () => A.ev(async name => {
  const [space, roles] = await Promise.all(["space", "roles"].map(n => app.require(n)));
  const sp = (await space.mine()).find(s => s.name === name) ?? (await space.create("server", name));
  const r = await roles.of(sp);
  await r.settled;
  if (!r.isPublic?.()) await r.act({ act: "policy", path: "", action: "read", who: "anyone" });
  await r.enable("audio", true);
  return sp.id;
}, `Hall ${T}`).catch(e => (say(e.message.split("\n")[0].slice(0, 200)), null)), 180000, { every: 5000 });
const hall = await make({ ...SONG, title: `Hall Song ${T}`, meta: { artist: `Hall band ${T}` } }, room);
const members = await make({ ...SONG, title: `Members Song ${T}`, audience: "members", meta: { artist: `Hall band ${T}`, album: `Members album ${T}` } }, room);
say("made");

const inArtist = await listed(`catalog/1/artist/${key(`Ada ${T}`)}`, song);
check("the song is under its artist", inArtist.some(x => x.ref === song), inArtist);
check("an entry says where, what kind and when: nothing else", inArtist.length === 1 && Object.keys(inArtist[0]).sort().join() === "at,kind,ref", inArtist);
const folk = `catalog/1/genre/${key(`Folk ${T}`)}`;
await listed(`${folk}\nmovie`, film);
const [parts, songs, films] = [await raw(B, folk), await listed(`${folk}\nmusic`, other), await raw(B, `${folk}\nmovie`)];
check("a genre keeps songs and films apart, and lists its parts", parts.map(x => x.p).sort().join() === "movie,music" && films.length === 1 && songs.length === 2, [parts, songs, films]);
const writer = await listed(`catalog/1/author/${key(`Writer ${T}`)}`, heard);
check("a book and an audiobook of one writer are in one list", [book, heard].every(r => writer.some(x => x.ref === r)), writer);
const band = await listed(`catalog/1/artist/${key(`Hall band ${T}`)}`, hall);
check("a public space's song is listed, its members' is not", band.length === 1 && band[0].ref === hall, [band, members]);
const none = (await Promise.all([`Kept album ${T}`, `Unlisted album ${T}`].map(a => raw(B, `catalog/1/album/${key(`Ada ${T}`)}\n${key(a)}`)))).flat();
const hidden = [...none, ...(await raw(B, `catalog/1/album/${key(`Hall band ${T}`)}\n${key(`Members album ${T}`)}`))];
check("nothing private, unlisted or a space's members' is on any list", !hidden.length && ![...inArtist, ...songs].some(x => x.ref === kept || x.ref === unlisted), hidden);
const names = JSON.stringify(await raw(B, "catalog/1/names/album\naudio/k").then(async k => [...k, ...(await raw(B, "catalog/1/names/album\naudio/u")), ...(await raw(B, "catalog/1/names/album\naudio/m"))]));
check("nor is its name", !names.includes(T), names);

// THE PAGES, for a guest.
const at = s => encodeURIComponent(s);
let t = await shows(B, `#/discover/audio/artist/${at(`Ada ${T}`)}`, [SONG.title], CROSS_DEVICE_MS);
check("a guest: the artist's page", has(t, [SONG.title], ["Kept", "Unlisted"]), t);
t = await shows(B, `#/discover/audio/artist/${at(`Hall band ${T}`)}`, ["Hall Song"], CROSS_DEVICE_MS);
check("a guest: a public space's song on its artist's page", has(t, ["Hall Song"], ["Members"]), t);
t = await shows(B, `#/discover/book/author/${at(`Writer ${T}`)}`, [`Book ${T}`, "Listen"], CROSS_DEVICE_MS);
check("a guest: the writer's page, with the audiobook", has(t, [`Book ${T}`, "Listen", `Chapter ${T}`]), t);
t = await shows(B, `#/discover/video/person/${at(`Actor ${T}`)}`, [`Film ${T}`], CROSS_DEVICE_MS);
check("a guest: an actor's page", t.includes(`Film ${T}`), t);
t = await shows(B, `#/discover/audio/genre/${at(`Folk ${T}`)}`, [SONG.title, `Other Song ${T}`], CROSS_DEVICE_MS);
check("a guest: a genre's songs", has(t, [SONG.title, `Other Song ${T}`], [`Film ${T}`]), t);

// A FALSE ENTRY (B's page: anyone may add one), and a name with nothing behind it.
await B.ev(async ([T, other]) => { const long = (await app.require("index")).bag.long; await long.add(`catalog/1/artist/ada ${T}`.toLowerCase(), [{ ref: other, kind: "music", at: Date.now() }]); await long.add("catalog/1/names/artist\naudio/a", [{ n: [`Aaa nobody ${T}`] }]); }, [T, other]);
t = await shows(B, `#/discover/audio/artist/${at(`Ada ${T}`)}`, [SONG.title]);
check("listed falsely, it is not shown", has(t, [SONG.title], ["Other Song"]), t);
await B.p.reload(); await pageReady(B.p);
t = await shows(B, "#/discover/audio/artists", [`Ada ${T}`, "1 song"], CROSS_DEVICE_MS, [`Aaa nobody ${T}`]);
check("a name with nothing behind it leaves the list", has(t, [`Ada ${T}`], [`Aaa nobody ${T}`]), t);

// RENAMED, KEPT TO ONESELF, REMOVED.
await A.ev(async ([ref, T]) => { const items = await app.require("items"); const it = await items.get(ref); await items.editItem(ref, it.body ?? "", { title: it.title, meta: { ...it.meta, artist: `Bea ${T}` } }); }, [song, T]);
await listed(`catalog/1/artist/${key(`Bea ${T}`)}`, song);
await B.p.reload(); await pageReady(B.p);
t = await shows(B, `#/discover/audio/artist/${at(`Bea ${T}`)}`, [SONG.title], CROSS_DEVICE_MS);
check("renamed, it is on the new name's page", t.includes(SONG.title), t);
t = await shows(B, `#/discover/audio/artist/${at(`Ada ${T}`)}`, [], CROSS_DEVICE_MS, [SONG.title]);
check("... and not on the old one's", !t.includes(SONG.title), t);
await A.ev(async ([song, other]) => { const items = await app.require("items"); await items.setAudienceHere(song, "private"); await items.remove(other); }, [song, other]);
await B.p.reload(); await pageReady(B.p);
t = await shows(B, `#/discover/audio/artist/${at(`Bea ${T}`)}`, [], CROSS_DEVICE_MS, [SONG.title]);
check("made private, it is on no page", !t.includes(SONG.title), t);
t = await shows(B, `#/discover/audio/artist/${at(`Eve ${T}`)}`, [], CROSS_DEVICE_MS, ["Other Song"]);
check("removed, it is on no page", !t.includes("Other Song"), t);
t = await shows(B, `#/discover/audio/genre/${at(`Folk ${T}`)}`, [], 20000, [SONG.title, "Other Song"]);
check("... nor on its genre's", has(t, [], [SONG.title, "Other Song"]), t);
console.log(fails.length ? `RESULT FAIL: ${fails.join("; ")}` : "RESULT PASS");
await b.close();
