// BOOKMARKS (12-28): a link kept as an item ("Only you" at first), beside what is saved in any app, folders and playlists.
// A (fx): a website and a Freenet site saved by the form, addresses that could run something refused; a link in a post on
// Board pressed — asked about, saved from there; a post and a song starred; a folder with a link and the post, a playlist
// played; a link opened (a tab of its own, the right address), changed, deleted. B (fy) sees A's public link in Everyone,
// and none of the others.
//   node k147-bookmarks.mjs <fresh>      SITE, PLAYWRIGHT, CHROME; PORTS=17691,17692; OTHER=<the key of another site the
//                                        nodes can find, for its name>; SHOTS=<folder>: pictures
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const [PA, PB] = (process.env.PORTS ?? "17691,17692").split(",").map(Number);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME, args: process.env.SHOTS ? ["--force-device-scale-factor=2"] : [] });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : JSON.stringify(got)?.slice(0, 700)), ok || fails.push(what));
async function open(port, hash) {
  const cx = await b.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 });
  const p = await cx.newPage();
  await traced(p, `${port}`, TRACE);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  return { cx, p, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
}
const text = async u => (await Promise.all(u.p.frames().map(f => f.evaluate(() => document.body?.innerText ?? "").catch(() => "")))).join("\n");
const go = async (u, hash) => (await u.ev(h => { location.hash = h; }, hash), await new Promise(r => setTimeout(r, 900)));
const shows = async (u, want, ms = 60000) => !!(await until(want, async () => ((await text(u)).includes(want) ? true : null), ms, { every: 400 }).catch(() => null));
// The first place `css` is seen in, the page or an app's frame.
const find = (u, css, ms = 30000) => until(css, async () => { for (const f of u.p.frames()) { const x = f.locator(css).filter({ visible: true }); if (await x.count().catch(() => 0)) return x.first(); } return null; }, ms, { every: 300 });
const press = async (u, css, ms) => (await find(u, css, ms)).click();
const shot = async (u, name) => process.env.SHOTS && (await u.p.getByText("Not now", { exact: true }).click({ timeout: 300 }).catch(() => null), await new Promise(r => setTimeout(r, 700)), await u.p.screenshot({ path: `${process.env.SHOTS}/${name}.png` }).catch(e => say("no picture:", name, e.message.split("\n")[0])));
const listed = u => find(u, ".bm .all").then(x => x.innerText());

const [A, B] = await Promise.all([open(PA, "#/chat"), open(PB, "#/")]);
for (const u of [A, B])
  if (await u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) {
    await u.ev(async () => (await app.require("auth")).logout()).catch(() => {});
    await u.p.reload();
    await pageReady(u.p);
  }
A.did = await register(A, `${fresh}-a1`, { say });
await go(A, "#/bookmarks");
check("nothing yet: said, with a way to start", await shows(A, "Links you save are kept here"), (await text(A)).slice(-600));
await shot(A, "empty");

// 1. THE FORM.
const form = async (url, { title = null, who = null } = {}) => {
  await go(A, "#/bookmarks");
  await press(A, '.bm a.cw-btn[href$="/new"]');
  await (await find(A, ".cw-linkform input[name=url]")).fill(url);
  await until("who sees it", async () => (await find(A, ".cw-linkform select[name=audience]")).count());
  if (title) await (await find(A, ".cw-linkform input[name=title]")).fill(title);
  if (who) await (await find(A, ".cw-linkform select[name=audience]")).selectOption(who);
};
await form("https://freenet.org/about?x=1", { title: "Freenet, the project" });
const start = await (await find(A, ".cw-linkform select[name=audience]")).inputValue();
check("a new link starts at Only you", start === "private", start);
await shot(A, "form");
await press(A, ".cw-linkform .go");
check("it is in the list", await shows(A, "Freenet, the project"), await text(A));
await form("https://example.com/for-everyone", { title: `Public page ${fresh}`, who: "public" });
await press(A, ".cw-linkform .go");
check("a public one is in the list, and says so", (await shows(A, `Public page ${fresh}`)) && /example\.com[^\n]*public/.test(await listed(A)), await text(A));
for (const bad of ["javascript:alert(1)", "data:text/html,x", "file:///etc/passwd", "https://bank.example@evil.example/"]) {
  await form(bad, { title: "Bad" });
  await press(A, ".cw-linkform .go");
  check(`refused: ${bad}`, await shows(A, "not an address that can be saved", 8000), (await text(A)).slice(-400));
}
const FREENET = process.env.OTHER ?? null;
if (FREENET) {
  await go(A, "#/bookmarks");
  await go(A, "#/bookmarks/new");
  await (await find(A, ".cw-linkform input[name=url]")).pressSequentially(`http://127.0.0.1:7509/v1/contract/web/${FREENET}/`);
  const name = await until("its name from the site", async () => (await (await find(A, ".cw-linkform input[name=title]")).inputValue()) || null, 60000).catch(() => "");
  check("a Freenet site's name is filled in from the site", !!name, await text(A).then(t => t.slice(-500)));
  say("its name:", name);
  if (!name) await (await find(A, ".cw-linkform input[name=title]")).fill("Another site");
  await shot(A, "form-freenet");
  await press(A, ".cw-linkform .go");
  await shows(A, "Freenet · ");
  const kept = await A.ev(async () => (await (await app.require("items")).feed({ yours: true }, { kinds: ["link"], sort: "new", window: "all" })).map(i => i.meta.url));
  check("kept without the node it was copied from", kept.includes(`freenet:${FREENET}/`), kept);
}
// (An address nobody holds: said, and saved all the same.)
await go(A, "#/bookmarks");
await go(A, "#/bookmarks/new");
await (await find(A, ".cw-linkform input[name=url]")).fill("6sKr8YuBnCnJFjTAyXCqQbPXkVyTzGSVcmZkMTyMFiSP");
check("a site that is not found: said", await shows(A, "could not find this site", 60000), (await text(A)).slice(-400));

// 2. A LINK IN A POST: asked about, with its whole address, and saved from there.
const refs = await A.ev(async ([fresh]) => {
  const [items, files] = await Promise.all(["items", "files"].map(n => app.require(n)));
  const post = await items.submit({ kind: "post", title: "Good reading", body: "See [the manual](https://docs.example.org/manual) first.", audience: "private" });
  const song = async t => items.submit({ kind: "music", title: t, body: "", audience: "private", meta: { artist: "Ada Finch" }, files: [await files.put(new File([t], "track.bin", { type: "audio/mp4" }), { public: false, app: "drive", inline: true })] });
  const songs = [await song("Morning Song"), await song("Evening Song")];
  const list = await (await app.require("bundles")).make("Road trip", null, { playlist: true, members: songs });
  const acts = await app.require("actions");
  await acts.setSaved(post, true);
  await acts.setSaved(songs[0], true);
  return { post, songs, list };
}, [fresh]);
await go(A, await A.ev(async r => (await app.require("items")).pageOf(r, "post"), refs.post));
await press(A, 'a[href="https://docs.example.org/manual"]', 60000);
const sheet = await find(A, ".cw-linksheet").then(x => x.innerText()).catch(e => e.message);
check("a link in a post asks first, showing its address", sheet.includes("https://docs.example.org/manual") && sheet.includes("Save link"), sheet);
await shot(A, "sheet");
await press(A, '.cw-linksheet button:has-text("Save link")');
const got = await (await find(A, ".cw-linksheet input[name=title]")).inputValue();
check("its words are the name offered", got === "the manual", got);
await find(A, ".cw-linksheet select[name=audience]");
await shot(A, "sheet-save");
await press(A, ".cw-linksheet .go");
check("saved from there", await shows(A, "It is in Bookmarks."), await text(A));
await press(A, '.cw-linksheet a:has-text("Open Bookmarks")');

// 3. EVERYTHING IN ONE PLACE, by type.
const all = await until("all of it", async () => { const t = await listed(A).catch(() => ""); return ["the manual", "Good reading", "Morning Song", "Road trip", "Freenet, the project"].every(x => t.includes(x)) ? t : null; }, 60000).catch(() => listed(A));
check("links, a saved post, a saved song and the playlist, in one page", all.includes("the manual") && all.includes("Good reading") && all.includes("Morning Song") && all.includes("Road trip"), all);
await press(A, '.bm .types button:has-text("Links")');
const only = await listed(A);
check("Links alone", only.includes("the manual") && !only.includes("Good reading") && !only.includes("Morning Song"), only);
await press(A, '.bm .types button:has-text("All")');

// 4. A FOLDER: a link and a post together.
for (const [name, first] of [["the manual", true], ["Good reading", false]]) {
  await press(A, `.bm .line button[aria-label="Add ${name} to a folder"]`);
  if (first) {
    await press(A, '.cw-saving button:has-text("New folder")');
    await (await find(A, ".cw-ask input")).fill("Reading list");
    await press(A, ".cw-ask button[type=submit]");
  } else await press(A, '.cw-saving .into:has-text("Reading list") input');
  await until("it is in", () => A.ev(async ([n]) => (await (await app.require("bundles")).of(null)).find(b => b.title === "Reading list")?.members.length === n, [first ? 1 : 2]), 60000);
  await press(A, '.cw-saving button[title="Close"]');
}
check("the folder holds two", !!(await until("2 items", async () => (/Reading list\s*\n\s*2 items/.test(await listed(A)) ? true : null), 60000).catch(() => null)), await listed(A));
await shot(A, "all");
await press(A, '.bm .set a:has-text("Reading list")');
const inFolder = (await shows(A, "Good reading")) && (await find(A, ".cw-bundle-in ol").then(x => x.innerText()));
check("opened, a link and a post are in it", /the manual/.test(inFolder) && /Good reading/.test(inFolder), inFolder);
await shot(A, "folder");

// 4b. SAVE, in an app: saved at once, and "Add to…" with the folders and, for a song, the playlists.
await go(A, await A.ev(async r => (await app.require("items")).pageOf(r, "music"), refs.songs[1]));
await press(A, '.cw-acts button[aria-label="Save"]', 60000);
const panel = await until("the panel", async () => { const t = await A.f.locator(".cw-saving").innerText().catch(() => ""); return t.includes("Road trip") ? t : null; }, 60000).catch(() => "");
check("Save opens Add to…: folders, playlists, Read or watch later", ["Reading list", "Road trip", "Read or watch later", "Remove from saved"].every(x => panel.includes(x)), panel);
check("and it is saved already", await A.ev(async r => (await app.require("actions")).isSaved(r), refs.songs[1]), "");
check("the playlist it is in is ticked", await A.f.locator('.cw-saving .into:has-text("Road trip") input').isChecked(), "");
await press(A, '.cw-saving .into:has-text("Read or watch later") input');
await until("in the later folder", () => A.ev(async r => (await (await app.require("bundles")).of(null)).some(b => b.item.meta.later && b.members.includes(r)), refs.songs[1]), 60000);
await shot(A, "save-panel");
await A.p.mouse.click(5, 5);
check("left, it closes", !!(await until("closed", async () => (await A.f.locator(".cw-saving").count()) === 0 || null, 5000).catch(() => null)), "");
await press(A, '.cw-acts button[aria-label="Save"]');
await press(A, '.cw-saving button:has-text("Remove from saved")');
check("taken off there", !!(await until("not saved", () => A.ev(async r => !(await (await app.require("actions")).isSaved(r)), refs.songs[1]), 30000).catch(() => null)), "");

// 5. A PLAYLIST played from here, in the one player.
await go(A, "#/bookmarks/playlists");
await press(A, '.bm .set button[aria-label="Play Road trip"]');
const plays = await until("it plays", () => A.ev(async () => (await app.require("now-playing")).track()?.title ?? null), 30000).catch(() => null);
check("its ▶ plays it in the one player", plays === "Morning Song", plays);
await shot(A, "playlists");
await A.ev(async () => (await app.require("now-playing")).close()).catch(e => say("close:", e.message.split("\n")[0]));

// 5b. IN CHAT, which is on the page itself (no frame): a message's link asks first too.
const chat = await A.ev(async n => {
  const sp = await (await app.require("space")).create("server", n);
  const ch = (await (await (await app.require("conversation")).channels(sp)).list())[0];
  const room = await (await app.require("content")).in(ch);
  await room.settled;
  await room.post("message", "look at https://docs.example.org/from-chat today");
  return `#/s/${sp.id}/chat/${ch.id.split("/").pop()}`;
}, `Club ${fresh}`);
await go(A, chat);
await press(A, 'a[href="https://docs.example.org/from-chat"]', 60000);
const inChat = await find(A, ".cw-linksheet").then(x => x.innerText()).catch(e => e.message);
check("a link in Chat asks first", inChat.includes("https://docs.example.org/from-chat") && inChat.includes("Save link"), inChat);
await press(A, '.cw-linksheet button:text-is("Cancel")');

// 6. OPENED: one's own at once, in a tab of its own.
await go(A, "#/bookmarks");
await A.cx.route("https://freenet.org/**", r => r.fulfill({ contentType: "text/html", body: "<title>there</title>" }));
const [tab] = await Promise.all([A.cx.waitForEvent("page", { timeout: 20000 }).catch(() => null), press(A, '.bm .line a:has-text("Freenet, the project")')]);
await tab?.waitForLoadState().catch(() => {});
check("one's own link opens in a tab of its own", tab?.url() === "https://freenet.org/about?x=1" && (await tab.evaluate(() => window.opener === null)), tab?.url());
await tab?.close();

// 7. CHANGED, then DELETED.
const ref = await A.ev(async () => (await (await app.require("items")).feed({ yours: true }, { kinds: ["link"], sort: "new", window: "all" })).find(i => i.title === "Freenet, the project").ref);
await go(A, `#/bookmarks/p/${ref}`);
await find(A, ".cw-post .cw-goes");
await shot(A, "link-page");
await press(A, ".cw-acts button.dots");
await press(A, '.more-menu button:text-is("Edit")');
await (await find(A, ".cw-linkform input[name=title]")).fill("Freenet itself");
await press(A, ".cw-linkform .go");
await go(A, "#/bookmarks");
check("changed", await shows(A, "Freenet itself"), await listed(A));
await go(A, `#/bookmarks/p/${ref}`);
await press(A, ".cw-acts button.dots");
await press(A, '.more-menu button:text-is("Delete")');
await press(A, '.cw-ask button:has-text("Delete")');
await go(A, "#/bookmarks");
check("deleted", !!(await until("gone", async () => { const t = await listed(A); return t.includes("the manual") && !t.includes("Freenet itself") ? true : null; }, 60000).catch(() => null)), await listed(A));

// 8. WHAT OTHERS SEE: a visitor on another node, the public one alone.
await go(B, "#/discover/bookmarks");
const seen = await shows(B, `Public page ${fresh}`, CROSS_DEVICE_MS);
const bt = await text(B);
check("a visitor sees the public link", seen, bt.slice(-600));
check("and none of the private ones", !/the manual|Freenet itself|Reading list/.test(bt), bt.slice(-600));
await shot(B, "everyone");
await press(B, `.bm .line a:has-text("Public page ${fresh}")`);
check("someone else's link asks first", (await find(B, ".cw-linksheet").then(x => x.innerText())).includes("https://example.com/for-everyone"), "");

if (process.env.SHOTS)
  for (const [name, hash] of [["phone-all", "#/bookmarks"], ["phone-form", "#/bookmarks/new"]]) {
    await A.p.setViewportSize({ width: 390, height: 844 });
    await go(A, hash);
    await shot(A, name);
  }
console.log(fails.length ? `RESULT FAIL: ${fails.join("; ")}` : "RESULT PASS");
await b.close();
