// WHAT IS SAVED IS ON ITS APP's SAVED PAGE, WHATEVER ITS KIND, AGE AND PLACE (12-24: saved audio was not there — the media
// apps, Board and Bundle read Saved within their feed's window, by when the item was MADE). A (fx) saves one item of
// every app, made 45 days ago and today, then opens each app's Saved: both there, nothing of another app's, and the feed's
// "Hot" chosen before changes nothing. B's (fy) public track, saved by A from its page with the Save button, too; saved
// again off, it is gone. A save made on the page the login was made on is kept too.
//   node k104-saved.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, JSON.stringify(got)?.slice(0, 500)), ok || fails.push(what));
async function open(port, hash) {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await traced(p, `${port}`, TRACE);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  return { p, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
}
const [A, B] = await Promise.all([[17691, "a1"], [17692, "b2"]].map(async ([port, pin]) => {
  const u = await open(port, "#/chat");
  if (await u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) {
    await u.ev(async () => (await app.require("auth")).logout()).catch(() => {});
    await u.p.reload();
    await pageReady(u.p);
  }
  u.did = await register(u, `${fresh}-${pin}`, { say });
  return u;
}));
say("A", A.did.slice(12, 20), "B", B.did.slice(12, 20));
// (The text of the page and of every app's frame in it; the side panel's words are not an item's title.)
const text = async u => (await Promise.all(u.p.frames().map(f => f.evaluate(() => document.body?.innerText ?? "").catch(() => "")))).join("\n");
const go = (u, hash) => u.ev(h => { location.hash = h; }, hash);
// (One kind an app, each made twice: `old-<kind>`, `new-<kind>`.)
const KINDS = { video: "movie", audio: "music", image: "photo", book: "book", board: "post", bundle: "bundle", note: "note", paste: "paste", drive: "file", form: "form", vote: "poll", wiki: "wiki", bookmarks: "link", docs: "doc", sheets: "sheet", slides: "deck" };
const make = (u, kind, age, audience) => until(`${age}-${kind} made`, () => u.ev(async ([kind, age, audience]) => {
  const [items, files] = await Promise.all(["items", "files"].map(n => app.require(n)));
  const withFile = { movie: "video/mp4", music: "audio/wav", photo: "image/png", book: "application/epub+zip", file: "application/zip" }[kind];
  const title = `${age}-${kind}`;
  const f = withFile ? [await files.put(new File([title], `${title}.bin`, { type: withFile }), { public: audience === "public", app: "drive", inline: false })] : [];
  const meta = { form: { fields: [], open: true }, poll: { options: ["a", "b"], results: "live" }, bundle: { members: [] }, wiki: { key: title }, link: { url: "https://example.com/" } }[kind] ?? {};
  return items.submit({ kind, title, body: title, files: f, audience, meta, at: Date.now() - (age === "old" ? 45 * 86400e3 : 0) });
}, [kind, age, audience]).catch(e => (say(kind, e.message.split("\n")[0].slice(0, 200)), null)), 120000, { every: 3000 });
const all = Object.values(KINDS).flatMap(k => [[k, "old"], [k, "new"]]);
const refs = await Promise.all(all.map(([k, age]) => make(A, k, age, "public")));
say("made", refs.length);
// One in a SPACE of A's, for its members, beside those of A's own.
const [inSpace, proposal] = await until("a space's track and proposal", () => A.ev(async () => {
  const [items, space, roles, V] = await Promise.all(["items", "space", "roles", "vote-tally"].map(n => app.require(n)));
  const sp = (await space.mine()).find(s => s.name === "Saved room") ?? (await space.create("server", "Saved room"));
  const r = await roles.of(sp);
  await r.settled;
  for (const d of ["audio", "vote"]) await r.enable(d, true);
  const at = Date.now() - 45 * 86400e3;
  return [await items.submit({ kind: "audiobook", title: "old-audiobook", body: "", board: sp.id, audience: "members", at }), await items.submit({ kind: "proposal", title: "old-proposal", body: "", board: sp.id, audience: "members", meta: { quorum: 1 }, at })];
}).catch(e => (say(e.message.split("\n")[0].slice(0, 200)), null)), 120000, { every: 3000 });
// SAVED ON THE PAGE THE LOGIN WAS MADE ON (never loaded again since): kept, not refused as a guest's.
const first = await A.ev(async r => { const a = await app.require("actions"); await a.setSaved(r, true); return a.isSaved(r); }, refs[0]).catch(e => e.message.split("\n")[0]);
check("a save made before the page is loaded again is kept", first === true, first);
await A.p.reload();
await pageReady(A.p);
await A.ev(async refs => { const a = await app.require("actions"); for (const r of refs) await a.setSaved(r, true); }, refs);
check("every save is kept", await A.ev(async refs => { const s = await (await app.require("actions")).saved(); return refs.every(r => s.includes(r)); }, refs), refs.length);

// EACH APP's SAVED PAGE.
const titles = Object.values(KINDS).flatMap(k => [`old-${k}`, `new-${k}`]);
const onPage = async () => { const t = await text(A); return titles.filter(x => new RegExp(`${x}(?![a-z])`).test(t)); };
const pageShows = async (app, want, ms = 20000) => {
  await go(A, `#/${app}/saved`);
  await new Promise(r => setTimeout(r, 1200)); // (the page before it gone)
  let got;
  for (const end = Date.now() + ms; ; ) {
    got = await onPage();
    if (want.every(x => got.includes(x)) || Date.now() > end) break;
    await new Promise(r => setTimeout(r, 500));
  }
  return got;
};
const looked = async (app, how = "") => {
  // (Bookmarks: what is saved in any app.)
  const want = app === "bookmarks" ? titles : [`old-${KINDS[app]}`, `new-${KINDS[app]}`];
  const got = await pageShows(app, want, app === "bookmarks" ? 20000 : 8000);
  check(`${app}: its Saved${how} shows ${app === "bookmarks" ? "every app's" : "both, and nothing else"}`, want.every(x => got.includes(x)) && got.length === want.length, got);
  if (process.env.SHOTS) await A.p.screenshot({ path: `${process.env.SHOTS}/saved-${app}${how ? "-hot" : ""}.png` });
};
for (const app of Object.keys(KINDS)) await looked(app);
// THE FEED's OWN CHOICE (Hot: this week's) is not Saved's.
for (const app of ["audio", "board"]) {
  await go(A, `#/${app}${app === "audio" ? "/all" : ""}`); // (Audio's own address is its library: the feed is in Everything)
  await until("the feed's bar", async () => (await Promise.all(A.p.frames().map(f => f.evaluate(() => { const b = [...document.querySelectorAll(".cw-feedbar .feeds button")].find(b => b.innerText === "Hot"); b?.click(); return !!b; }).catch(() => false)))).some(Boolean), 20000);
  await looked(app, " after Hot");
}

// SOMEONE ELSE's, saved with the button on its page, by a person who then loads the site again.
const theirs = await make(B, "podcast", "old", "public");
await go(A, `#/audio/u/${B.did}/p/${theirs}`);
const press = () => until("its Save button", async () => (await Promise.all(A.p.frames().map(f => f.evaluate(() => { const b = document.querySelector('.cw-acts button[aria-label="Save"]'); b?.click(); return !!b; }).catch(() => false)))).some(Boolean), CROSS_DEVICE_MS, { every: 1000 });
await press();
await until("the save kept", () => A.ev(async r => (await app.require("actions")).isSaved(r), theirs), 30000);
titles.push("old-podcast", "old-audiobook", "old-proposal");
await A.ev(async refs => { const a = await app.require("actions"); for (const r of refs) await a.setSaved(r, true); }, [inSpace, proposal]);
let got = await pageShows("audio", ["old-audiobook"]);
check("a space's old track is on Audio's Saved", got.includes("old-audiobook") && !got.includes("old-proposal"), got);
got = await pageShows("vote", ["old-proposal"]);
check("a proposal is on Vote's Saved", got.includes("old-proposal"), got);
got = await pageShows("audio", ["old-podcast"]);
check("someone else's old track, saved from its page, is on Audio's Saved", got.includes("old-podcast"), got);
await A.p.reload();
await pageReady(A.p);
got = await pageShows("audio", ["old-podcast", "old-music"], 60000);
check("... and still after the page is loaded again", got.includes("old-podcast") && got.includes("old-music"), got);
await go(A, `#/audio/u/${B.did}/p/${theirs}`);
await press();
// (Pressed again: its panel, where it is taken off.)
await until("Remove from saved", async () => (await A.ev(() => { const x = [...document.querySelectorAll(".cw-saving button")].find(b => b.textContent === "Remove from saved"); x?.click(); return !!x; })) || null, 30000);
await until("the save undone", () => A.ev(async r => !(await (await app.require("actions")).isSaved(r)), theirs), 30000);
got = await pageShows("audio", ["old-music"]);
check("taken off, it is gone, and the others stay", !got.includes("old-podcast") && got.includes("old-music"), got);
console.log(fails.length ? `RESULT FAIL: ${fails.join("; ")}` : "RESULT PASS");
await b.close();
