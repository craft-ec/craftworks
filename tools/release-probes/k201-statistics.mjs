// STATISTICS (onlyabrak, 2027-01-02): every public item has its list from the start; what a reader does in each app is counted, in
// seconds from 5 on, also in an app's own frame and two minutes after the last input outside it; an item's numbers for everyone
// (`item-stats`); all of Craftworks' for moderators alone (`statistics-page`). A (fx) reads and is the first moderator, B (fy) makes.
//   node k201-statistics.mjs <fresh>        (SHOTS=<dir>: pictures; REFS=<file>: what was made, kept there and used again)
// THE SITE MUST NAME A: as k191-moderation, the first run writes MODERATORS_CONFIG's file and stops (exit 3); publish again, run again.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2), { SHOTS, REFS } = process.env;
const t0 = Date.now(), say = (...a) => console.log(`${Math.round((Date.now() - t0) / 1000)}s`, ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, got === undefined ? "" : (JSON.stringify(got) ?? "").slice(0, 500)), ok || fails.push(what));
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME, args: ["--autoplay-policy=no-user-gesture-required"] });
const wait = ms => new Promise(r => setTimeout(r, ms));
async function open(port, hash, o = {}) {
  const ctx = o.ctx ?? (await b.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1, ...o }));
  const p = await ctx.newPage();
  const u = { p, sent: [] };
  p.on("websocket", w => w.on("framesent", f => u.watch && typeof f.payload !== "string" && u.sent.push(Buffer.from(f.payload))));
  p.on("pageerror", e => check(`no error on the page (${port})`, false, e.message));
  await traced(p, `${port}`, TRACE);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${Date.now()}${hash}`);
  await pageReady(p);
  u.f = p.frameLocator("#app");
  u.ev = (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg);
  u.go = h => u.ev(h => void (location.hash = h), h);
  u.find = async sel => { for (const x of p.frames()) for (const l of await x.locator(sel).all().catch(() => [])) if (await l.isVisible().catch(() => false)) return l; return null; };
  u.at = (sel, ms = 60000) => until(sel, () => u.find(sel), ms, { every: 250 });
  u.text = async sel => (await u.at(sel)).innerText();
  u.shot = async name => SHOTS && (await wait(900), await p.screenshot({ path: `${SHOTS}/${name}.png` }));
  return u;
}
const who = async (u, pin, called) => (await u.ev(() => app.require("space").then(s => s.account()).then(a => a?.id ?? null)).catch(() => null)) ?? register(u, pin, { say, called });
// What the item's own list says now: null where there is none.
const listOf = (u, ref) => u.ev(async ref => { const [bags, index] = await Promise.all(["bags", "index"].map(n => app.require(n))); return (await bags.read(await bags.refAddress(ref), "a probe's look", { absent: true, strict: true })) === null ? null : (await index.about(ref)).tally; }, ref);
const counts = (u, ref) => u.ev(async ref => { const c = (await (await app.require("items")).get(ref))?.counts; return c && { view: c.view ?? 0, time: c.time ?? 0 }; }, ref);

// WHAT IS LOOKED AT, one of every app that shows an item.
async function make(B) {
  const dir = mkdtempSync("/tmp/k201-");
  const seed = [...fresh].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 1e6, 7);
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "gradients=s=640x360:n=4:speed=0.02:r=24:d=14", "-f", "lavfi", "-i", "sine=330:d=14", "-vf", `noise=alls=4:allf=t:all_seed=${seed}`, "-pix_fmt", "yuv420p", "-c:v", "libvpx", "-deadline", "realtime", "-cpu-used", "8", "-b:v", "500k", "-g", "48", "-c:a", "libopus", `${dir}/short.webm`]);
  return B.ev(async ([film, run]) => {
    const [items, codoc, files, wiki] = await Promise.all(["items", "codoc", "files", "wiki-pages"].map(n => app.require(n)));
    const text = "A paragraph of it, to read slowly.\n\n".repeat(60), o = {};
    const sub = async (k, x) => (o[k] = await items.submit({ body: text, files: [], audience: "public", ...x }));
    await sub("post", { kind: "post", title: "Night trains are back" });
    await sub("blog", { kind: "post", title: "How we rebuilt the harbour", meta: { blog: true } });
    await sub("unlisted", { kind: "post", title: "Only with the link", meta: { unlisted: true } });
    await sub("request", { kind: "request", title: "A film I look for", body: "", meta: { for: "movie" } });
    await sub("poll", { kind: "poll", title: "Tea or coffee?", body: "", meta: { options: ["Tea", "Coffee"], open: true, multiple: false, results: "live" } });
    await sub("form", { kind: "form", title: "Who comes on Friday", body: "", meta: { fields: [{ id: "q1", type: "short", label: "Name" }], open: true } });
    await sub("mine", { kind: "post", title: "Mine alone", audience: "private" });
    const file = new File([Uint8Array.from(atob(film), c => c.charCodeAt(0))], "short.webm", { type: "video/webm" });
    const put = { ...(await (await files.put(file, { public: true, app: "video", inline: false }))), name: "short.webm", duration: 14 };
    await sub("film", { kind: "video", title: "Harbour at dusk", body: "", files: [put] });
    o.doc = await codoc.create({ title: "Minutes of the meeting", audience: "public", kind: "doc" });
    const w = await (await wiki.of({ who: "mine" })).create(`Harbour ${run}`, text, { audience: "public" });
    o.wiki = w?.ref ?? w;
    return o;
  }, [readFileSync(`${dir}/short.webm`).toString("base64"), String(t0).slice(-5)]);
}

try {
  const [A, B] = await Promise.all([open(17691, "#/settings"), open(17692, "#/settings")]);
  const [a, by] = await Promise.all([who(A, `${fresh}1`, "Ana"), who(B, `${fresh}2`, "Ben")]);
  const first = await A.ev(async () => (await app.require("moderators")).holders()[0]?.did ?? null);
  if (first !== a) {
    writeFileSync(process.env.MODERATORS_CONFIG ?? "/tmp/moderators.json", JSON.stringify({ list: a }));
    say("the site names another first moderator: publish again with MODERATORS_CONFIG, then run this again");
    await wait(30000); // (the accounts reach both nodes)
    await b.close();
    process.exit(3);
  }
  const old = REFS && existsSync(REFS);
  const R = old ? JSON.parse(readFileSync(REFS, "utf8")) : await make(B);
  if (REFS && !old) writeFileSync(REFS, JSON.stringify(R));
  say("made", R);

  // 1. EVERY PUBLIC ITEM HAS ITS LIST, empty, before anyone asks for it; what is "only you" has none, and nothing is asked for.
  if (!old) {
    for (const k of ["post", "unlisted", "request", "poll", "form", "film", "doc", "wiki"]) {
      const l = await until(`${k}'s list`, () => listOf(A, R[k]), 30000, { every: 1500 }).catch(() => null);
      check(`its list is there, read from another node: ${k}`, l?.length === 0, l);
    }
  }
  const idOf = (u, ref) => u.ev(async ref => String(await (await app.require("index")).pointersId(ref)), ref);
  const A58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const raw = s => { if (/^[0-9a-f]{64}$/.test(s)) return Buffer.from(s, "hex"); let n = 0n; for (const c of s) n = n * 58n + BigInt(A58.indexOf(c)); return Buffer.from(n.toString(16).padStart(64, "0"), "hex"); };
  const [mine, seen] = (await Promise.all([idOf(B, R.mine), idOf(B, R.post)])).map(x => raw(x));
  const B2 = await open(17692, "#/settings", { ctx: B.p.context() });
  B2.watch = true;
  await B2.go(await B2.ev(async r => (await app.require("items")).pageOf(r, "post"), R.mine));
  await wait(6000);
  await B2.go(await B2.ev(async r => (await app.require("items")).pageOf(r, "post"), R.post));
  await wait(6000);
  const asked = id => B2.sent.filter(f => f.includes(id)).length;
  check("an item only its maker has: its list never asked for (control: a public one's is)", asked(mine) === 0 && asked(seen) > 0, { private: asked(mine), public: asked(seen) });
  await B2.p.close();

  // 2. READ IN EACH APP by A: viewed once, and its time, with the clock two minutes on while only the app's frame is touched.
  const pageOf = { post: `#/board/p/${R.post}`, blog: `#/blog/p/${R.blog}`, poll: `#/vote/p/${encodeURIComponent(R.poll)}`, form: `#/form/p/${encodeURIComponent(R.form)}`, doc: `#/docs/p/${encodeURIComponent(R.doc)}` };
  for (const k of ["post", "poll", "form", "doc"]) pageOf[k] = (await A.ev(async ([r, k]) => (await app.require("items")).pageOf(r, { poll: "poll", form: "form", doc: "doc" }[k] ?? "post"), [R[k], k])) ?? pageOf[k];
  pageOf.wiki = await A.ev(async r => (await app.require("items")).pageOf(r, "wiki"), R.wiki);
  const on = { post: "trains", blog: "harbour", poll: "Coffee", form: "Friday", doc: "Minutes", wiki: "Harbour" };
  const drawn = async (u, word) => { for (const f of u.p.frames().slice(1)) if (await f.evaluate(w => (document.body.innerText + [...document.querySelectorAll("input")].map(i => i.value).join()).includes(w), word).catch(() => false)) return true; return false; };
  const touch = async (u, s) => { for (let i = 0; i < s; i++) { await u.p.mouse.move(640 + (i % 9), 520 + (i % 7)); await u.p.mouse.wheel(0, 10); await wait(1000); } };
  // (Each in a page of its own, side by side; nothing is pressed: a link opened and scrolled is read too.)
  await Promise.all(Object.keys(pageOf).map(async k => {
    const u = await open(17691, pageOf[k], { ctx: A.p.context() });
    await until(`${k} is drawn`, () => drawn(u, on[k]), 60000).catch(e => check(`${k} opens`, false, pageOf[k]));
    await touch(u, 4);
    if (k === "post") for (const f of u.p.frames().slice(1)) await f.evaluate(() => { const n = Date.now.bind(Date); Date.now = () => n() + 125e3; }).catch(() => {});
    await touch(u, 8);
    await u.go("#/settings");
    await wait(12000);
    await u.p.close();
  }));
  // …and one closed at once while it is read: told by this person's next page (A2, below).
  const q = await open(17691, `#/board/p/${R.unlisted}`, { ctx: A.p.context() });
  await until("the unlisted one is drawn", () => drawn(q, "Only with the link"), 60000);
  await touch(q, 14);
  await q.p.close();
  await Promise.all(Object.keys(pageOf).map(async k => {
    let got;
    await until(`${k}'s numbers on the other node`, async () => (got = (await listOf(B, R[k]))?.map(e => e.s) ?? null)?.[0] >= 5, 30000, { every: 1500 }).catch(() => null);
    check(`counted on the other node, one viewer and their time: ${k}`, got?.length === 1 && got[0] >= 5 && got[0] <= 45, got);
  }))

  // 3. A SHORT OF UNDER A MINUTE, played in the Video app.
  const filmPage = await A.ev(async r => (await app.require("items")).pageOf(r, "video"), R.film);
  await A.go(filmPage);
  const v = await A.at("video", 60000);
  await v.click({ force: true }); // (nothing of it is fetched before it is asked for)
  await until("played to its end, or nearly", () => v.evaluate(v => v.ended || v.currentTime > 11), 60000);
  await A.shot("film");
  await A.go("#/settings");
  const film = await until("its time on the other node", async () => { const l = await listOf(B, R.film); return l?.[0]?.s >= 5 ? l.map(e => e.s) : null; }, 60000, { every: 1500 }).catch(() => null);
  if (!old) check("a 14-second film's time is counted", film?.length === 1 && film[0] >= 5 && film[0] <= 15, film);

  // (For the pictures: viewers of the film over a month, made up.)
  if (((await listOf(B, R.film)) ?? []).length < 100) await B.ev(async ref => {
    const [node, bags] = await Promise.all(["node", "bags"].map(n => app.require(n)));
    const today = Math.floor(Date.now() / 86400000);
    const one = n => bags.chained((r, k) => bags.refAddress(k ? `${r} #${k}` : r), ref, node.glue.CraftworksCore.tally_entry(ref, crypto.getRandomValues(new Uint8Array(32)), today - Math.floor(30 * (n / 160) ** 1.7), 5 + ((n * 7) % 10)), "a made-up viewer");
    for (let i = 0; i < 160; i += 40) await Promise.all(Array.from({ length: 40 }, (_, j) => one(i + j)));
  }, R.film);

  // 4. ITS STATISTICS, from the ⋯ of any item, and where an app has its own row of tools.
  const box = async (u, name) => { const t = await until("its statistics", async () => { const x = await u.find("dialog.cw-stats-box"); const s = x && (await x.innerText()); return /Views/.test(s ?? "") ? s : null; }, 20000).catch(() => ""); await u.shot(`item-${name}`); return t.replace(/\s+/g, " "); };
  const shut = async u => (await u.at("dialog.cw-stats-box button:text-is('Close')")).click();
  const A2 = await open(17691, filmPage, { ctx: A.p.context() });
  await (await A2.at(".cw-more .dots")).click();
  await (await A2.at(".more-menu button:text-is('Statistics')")).click();
  await until("all of its viewers", async () => /161/.test(await (await A2.find("dialog.cw-stats-box"))?.innerText()), 30000).catch(() => null);
  const ft = await box(A2, "film");
  check("the film's: viewers, time, the average", /161\s*Views|Views\s*161/.test(ft) && /Played on average/.test(ft) && /New viewers/.test(ft), ft);
  await shut(A2);
  for (const [k, sel] of [["form", "button:text-is('Statistics')"], ["poll", "button:text-is('Statistics')"], ["wiki", "button:text-is('Statistics')"]]) {
    await A2.go(pageOf[k]);
    await until(`${k} is drawn`, () => drawn(A2, on[k]), 60000);
    await (await A2.at(sel)).click();
    const t = await box(A2, k);
    check(`${k}'s own: one view and its time`, /Views 1 |1 Views/.test(`${t} `), t);
    await shut(A2);
  }
  await A2.go(pageOf.post);
  await (await A2.at("button.views, .cw-more .dots")).click();
  // (The count opens them at once, the ⋯ its menu first.)
  const opened = await A2.at("dialog.cw-stats-box, .more-menu:not([hidden]) button:text-is('Statistics')");
  if (await opened.evaluate(x => x.tagName === "BUTTON")) await opened.click();
  check("a post's, in Board's own frame", /Views/.test(await box(A2, "post")));
  await shut(A2);
  const B3 = await open(17692, "#/studio", { ctx: B.p.context() });
  await B3.go(`#/studio/e/${encodeURIComponent(R.film)}`);
  await wait(4000);
  await B3.shot("studio");

  const late = await until("the closed one's time", async () => { const l = await listOf(B, R.unlisted); return l?.[0]?.s >= 5 ? l.map(e => e.s) : null; }, 60000, { every: 1500 }).catch(() => null);
  check("closed while it was read: its time told by the next page", late?.length === 1 && late[0] <= 45, late ?? (await listOf(B, R.unlisted)));

  // 5. ALL OF CRAFTWORKS, for moderators alone.
  await B3.go("#/statistics");
  check("someone else is told it is for moderators", /Only moderators open this page/.test(await B3.text(".sts")), await B3.text(".sts"));
  await B3.shot("site-not-moderator");
  await A2.go("#/statistics");
  await wait(2500);
  await A2.shot("site-counting");
  const all = await until("counted", async () => { const t = await (await A2.find(".sts"))?.innerText(); return /Counted (?!on)/.test(t ?? "") && /By app/.test(t) ? t : null; }, 120000, { every: 1000 }).catch(() => "");
  check("the moderator sees the totals", /Public items posted/.test(all) && /Most viewed/.test(all) && /Harbour at dusk|Video/.test(all), all.replace(/\s+/g, " "));
  check("a moderator's side panel has both pages", !!(await A2.find("a[href='#/moderation']")) && !!(await A2.find("a[href='#/statistics']")));
  await A2.shot("site");
  const own = await A2.ev(async () => (await (await app.require("storage")).table("sitestats")).rows().map(r => r.key.slice(0, 2)));
  check("kept in the moderator's own table", own.includes("al") && own.includes("b:"), own);
  // (Dark, and a phone.)
  for (const [name, o] of [["dark", { colorScheme: "dark" }], ["phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }]]) {
    if (!SHOTS) break;
    const u = await open(17691, "#/statistics", o);
    await u.at(".sts table", 60000);
    await u.shot(`site-${name}`);
    await u.go(filmPage);
    await (await u.at(".cw-more .dots")).click();
    await (await u.at(".more-menu button:text-is('Statistics')")).click();
    await box(u, `film-${name}`);
    await u.p.close();
  }
  void by;
} catch (e) {
  check("the probe ran to its end", false, e.message);
}
console.log(fails.length ? `RESULT FAIL (${fails.length}): ${fails.join("; ")}` : "RESULT PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
