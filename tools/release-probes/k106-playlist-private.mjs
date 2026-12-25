// A PUBLIC PLAYLIST HOLDING WHAT ITS VIEWER MAY NOT OPEN names none of it. A (fx) puts in one public playlist: a public
// song, a song for A alone, a song that was public and is made private later, and one of a space B is not in. B (fy), a
// GUEST and then logged in, opens it from its link, from A's playlists, and plays it: the public song is there, each of the
// others reads "Not available to you", and their names, artists and albums are nowhere in B's page, its text or its markup.
//   node k106-playlist-private.mjs <fresh>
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
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  return { p, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
}
const all = async (u, what) => (await Promise.all(u.p.frames().map(f => f.evaluate(w => document.documentElement?.[w] ?? "", what).catch(() => "")))).join("\n");
const text = async u => (await Promise.all(u.p.frames().map(f => f.evaluate(() => document.body?.innerText ?? "").catch(() => "")))).join("\n");
const go = async (u, hash) => (await u.ev(h => { location.hash = h; }, hash), await new Promise(r => setTimeout(r, 700)));
const shows = async (u, want, ms = CROSS_DEVICE_MS) => (await until(want, async () => ((await text(u)).includes(want) ? true : null), ms, { every: 400 }).catch(() => null), text(u));

// (B at Home: Chat would ask a guest to log in, over what is looked at here.)
const [A, B] = await Promise.all([open(17691, "#/chat"), open(17692, "#/home")]);
for (const u of [A, B])
  if (await u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) {
    await u.ev(async () => (await app.require("auth")).logout()).catch(() => {});
    await u.p.reload();
    await pageReady(u.p);
  }
A.did = await register(A, `${fresh}-a1`, { say });
const make = (title, audience, meta, board = null) => until(`${title} made`, () => A.ev(async ([title, audience, meta, board]) => {
  const [items, files] = await Promise.all(["items", "files"].map(n => app.require(n)));
  const f = await files.put(new File([title], "track.bin", { type: "audio/mp4" }), { public: audience === "public", app: "drive", inline: true });
  return items.submit({ kind: "music", title, body: "", files: [f], audience, board, meta });
}, [title, audience, meta, board]).catch(e => (say(title, e.message.split("\n")[0].slice(0, 200)), null)), 120000, { every: 3000 });
const open1 = await make("Open Song", "public", { artist: "Ada Finch" });
const secret = await make("Zqsecret Song", "private", { artist: "Zqhidden Artist", album: "Zqkept Album" });
const later = await make("Zqlater Song", "public", { artist: "Zqlater Artist" });
const room = await until("a space", () => A.ev(async () => {
  const [space, roles] = await Promise.all(["space", "roles"].map(n => app.require(n)));
  const sp = (await space.mine()).find(s => s.name === "Zqroom") ?? (await space.create("server", "Zqroom"));
  const r = await roles.of(sp);
  await r.settled;
  await r.enable("audio", true);
  return sp.id;
}).catch(e => (say(e.message.split("\n")[0].slice(0, 200)), null)), 120000, { every: 3000 });
const inRoom = await make("Zqroom Song", "members", { artist: "Zqroom Band" }, room);
const list = await A.ev(async refs => (await app.require("bundles")).make("Road trip", null, { audience: "public", playlist: true, members: refs }), [open1, secret, later, inRoom]);
const at = await A.ev(async r => (await app.require("items")).pageOf(r, "bundle"), list);
await go(A, at);
let t = await shows(A, "Zqroom Song", 30000);
check("control: A's own page of it names all four", ["Open Song", "Zqsecret Song", "Zqlater Song", "Zqroom Song"].every(x => t.includes(x)), t.slice(-600));

const NAMES = /Zqsecret|Zqhidden|Zqkept|Zqroom/;
const LATER = /Zqlater/;
const none = async (what, names) => {
  const [seen, html] = [await text(B), await all(B, "outerHTML")];
  check(`${what}: no name of what is not theirs, in its text or its markup`, !names.test(seen) && !names.test(html), (seen + html).match(new RegExp(`.{0,80}(${names.source}).{0,80}`))?.[0]);
};
const look = async (who, names, closed) => {
  await go(B, "#/home");
  await go(B, at);
  let t = await shows(B, "Open Song");
  t = (await until("its rows", async () => { const x = await text(B); return (x.match(/Not available to you/g) ?? []).length === closed ? x : null; }, 30000, { every: 400 }).catch(() => text(B)));
  check(`${who}: the playlist from its link, ${closed} of 4 not available`, t.includes("Road trip") && t.includes("Open Song") && (t.match(/Not available to you/g) ?? []).length === closed, t.slice(-600));
  await none(`${who}, the playlist`, names);
  if (process.env.SHOTS) await B.p.screenshot({ path: `${process.env.SHOTS}/playlist-${who.replace(/\W+/g, "-")}.png` });
  const clicked = await until("Play all", async () => { for (const f of B.p.frames()) { const x = f.locator(".cw-bundle-in button.cw-btn.primary"); if (await x.count().catch(() => 0)) return x.first().click().then(() => true); } return null; }, 10000).catch(() => false);
  await new Promise(r => setTimeout(r, 2500));
  check(`${who}: Play all is there`, clicked === true, clicked);
  await none(`${who}, playing it`, names);
  await go(B, `#/audio/u/${A.did}`);
  await shows(B, "Open Song", 30000);
  await none(`${who}, A's audio`, names);
  // WHAT THE PAGE HOLDS of it, asked as an app would: the item itself, and the playlist's own row.
  const held = await B.ev(async ([refs, list]) => { const items = await app.require("items"); return JSON.stringify([await Promise.all(refs.map(r => items.get(r).catch(() => null))), await items.get(list)]); }, [[secret, inRoom, ...(closed === 3 ? [later, moved ?? later] : [])], list]).catch(e => `ERR ${e.message}`);
  check(`${who}: asked for by its reference, nothing of it is given`, !held.startsWith("ERR") && held.includes("Road trip") && !names.test(held), held);
};
await look("a guest", NAMES, 2);
const moved = await A.ev(async r => (await app.require("share")).setAudience(r, "private"), later).catch(e => (check("a public song is made private", false, e.message), null));
say("one made private", moved === later ? "where it was" : "moved");
const BOTH = new RegExp(`${NAMES.source}|${LATER.source}`);
// (What B's open page had read while it was public is B's own: a page opened after it shows none.)
await until("made private, for others", async () => { await B.p.reload(); await pageReady(B.p); await go(B, at); await shows(B, "Open Song", 30000); return !LATER.test(await text(B)) || null; }, CROSS_DEVICE_MS, { every: 3000 }).catch(() => null);
await B.p.reload();
await pageReady(B.p);
await look("a guest, one made private since", BOTH, 3);
B.did = await register(B, `${fresh}-b2`, { say });
await look("a second account", BOTH, 3);
console.log(fails.length ? `RESULT FAIL: ${fails.join("; ")}` : "RESULT PASS");
await b.close();
