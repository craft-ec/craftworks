// SENT IN A MESSAGE, EVERY KIND (12-29): a video, a song, a book and a document, each three ways — public, only Ada's (she lets Bob
// see it, and sends), and a space's Bob is not in (sent anyway). For each: what the panel says first; how it is drawn in Bob's Chat;
// that the video and the song play there; that its own page opens to him — and that a space's stays shut, there and by its address.
//   node k157-send-kinds.mjs <fresh, 4 letters or more>        (SHOTS=<dir>: pictures; ONLY=video,music,…)
import { execFileSync } from "node:child_process";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const { SHOTS, ONLY } = process.env;
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME, args: ["--autoplay-policy=no-user-gesture-required", ...(SHOTS ? ["--force-device-scale-factor=2"] : [])] });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : JSON.stringify(got)?.slice(0, 600)), ok || fails.push(what));
async function open(port) {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 1000 }, deviceScaleFactor: SHOTS ? 2 : 1 })).newPage();
  p.setDefaultTimeout(20000);
  await traced(p, `${port}`, TRACE);
  p.on("pageerror", e => check(`no error on the page (${port})`, false, e.message));
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}#/chat`);
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  const u = { p, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
  u.go = async h => (await u.ev(h => { location.hash = h; }, h), await p.waitForTimeout(1000));
  u.find = (css, ms = 60000) => until(css, async () => { for (const f of p.frames()) { const x = f.locator(css).filter({ visible: true }); if (await x.count().catch(() => 0)) return x.first(); } return null; }, ms, { every: 250 });
  u.press = async (css, ms) => (await u.find(css, ms)).click();
  // The first frame whose answer to `fn` is one.
  u.any = async (fn, arg) => { for (const f of p.frames()) { const x = await f.evaluate(fn, arg).catch(() => null); if (x) return x; } return null; };
  u.text = async () => (await Promise.all(p.frames().map(f => f.evaluate(() => document.body?.innerText ?? "").catch(() => "")))).join("\n");
  u.shows = (want, ms = 60000) => until(want, async () => (want.test(await u.text()) ? true : null), ms, { every: 400 }).catch(() => false);
  u.quiet = async () => { for (const f of p.frames()) await f.getByText("Not now", { exact: true }).click({ timeout: 250 }).catch(() => null); };
  return u;
}
const [A, B] = await Promise.all([[17691, "Ada", "a1"], [17692, "Bob", "b2"]].map(async ([port, called, pin]) => {
  const u = await open(port);
  if (await u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) {
    await u.ev(async () => (await app.require("auth")).logout()).catch(() => {});
    await u.p.reload();
    await pageReady(u.p);
  }
  u.did = await register(u, `${fresh}-${pin}`, { say, called });
  return u;
}));
const ff = (...a) => execFileSync("ffmpeg", ["-v", "error", ...a, "pipe:1"], { maxBuffer: 1 << 26 }).toString("base64");
const pg = await b.newPage();
await pg.setContent("<h1>A walk in the hills</h1><p>Chapter one.</p>");
const F = {
  video: [ff("-f", "lavfi", "-i", "testsrc=s=640x360:d=12:r=10", "-f", "lavfi", "-i", "sine=440:d=12", "-c:v", "libvpx", "-c:a", "libvorbis", "-f", "webm"), "webm", "video/webm"],
  music: [ff("-f", "lavfi", "-i", "sine=440:d=12", "-f", "mp3"), "mp3", "audio/mpeg"],
  book: [(await pg.pdf()).toString("base64"), "pdf", "application/pdf"],
  doc: null,
};
await pg.close();
const KINDS = Object.keys(F).filter(k => !ONLY || ONLY.split(",").includes(k));
const TITLE = { video: "film", music: "song", book: "book", doc: "plan" };
const WAYS = ["open", "own", "space"];
const made = await A.ev(async ([F, KINDS, TITLE]) => {
  const [items, files, kinds, space, roles] = await Promise.all(["items", "files", "kinds", "space", "roles"].map(n => app.require(n)));
  const sp = await space.create("server", "Hill walkers");
  const r = await roles.of(sp);
  await r.settled;
  for (const a of ["video", "audio", "book", "doc"]) await r.enable(a, true).catch(() => {});
  const out = {};
  for (const kind of KINDS) for (const [way, audience] of [["open", "public"], ["own", "private"], ["space", "members"]]) {
    const board = way === "space" ? sp.id : null;
    const title = `The ${way} ${TITLE[kind]}`;
    try {
      const d = kinds.domain(kind), x = F[kind], o = { public: way === "open", app: d, space: board ? sp : undefined };
      let f = [];
      if (x) {
        const file = new File([Uint8Array.from(atob(x[0]), c => c.charCodeAt(0))], `${title}.${x[1]}`, { type: x[2] });
        f = [d === "book" ? { ...(await files.put(file, o)), name: file.name, book: true } : await (await app.require("video-studio")).make(file, o)];
      }
      const codoc = kind === "doc" ? await app.require("codoc") : null;
      const ref = codoc ? await codoc.create({ board, title, audience }) : await items.submit({ kind, title, body: "", files: f, audience, board });
      if (codoc) await codoc.splice(ref, 0, 0, "Pack warm boots.");
      out[`${way} ${kind}`] = { ref, title, at: items.pageOf(ref, kind) };
    } catch (e) { out[`${way} ${kind}`] = { err: e.message }; }
  }
  return out;
}, [F, KINDS, TITLE]);
check("made", Object.values(made).every(v => v.ref), Object.entries(made).filter(([, v]) => v.err));

// ADA SENDS each to Bob.
for (const way of WAYS) for (const kind of KINDS) {
  const what = `${way} ${kind}`, it = made[what];
  if (!it?.ref) continue;
  A.ev(async ref => { (await app.require("send-panel")).open(ref); }, it.ref).catch(() => {});
  await (await A.find(".cw-send input[type=search]")).fill(B.did);
  await A.p.keyboard.press("Enter");
  const button = await until("checked", async () => { const t = await (await A.find('.cw-send button[type="submit"]')).innerText(); return /Checking/.test(t) ? null : t; }, 60000).catch(() => null);
  const said = await (await A.find(".cw-send")).innerText();
  const right = { open: button === "Send" && !/couldn't open/.test(said), own: /^Let .* see it, and send$/.test(button) && /Only you can see/.test(said), space: button === "Send anyway" && /Only members of Hill walkers/.test(said) }[way];
  check(`${what}: said before sending`, right, { button, said });
  await A.press('.cw-send button[type="submit"]');
  check(`${what}: sent`, await A.shows(/Sent to /, 120000), (await A.text()).slice(-300));
  if (way === "space") it.moved = it.ref;
  await A.press('.cw-send button:has-text("Done")');
}

// WHAT BOB HAS.
const talk = await until("Bob has the conversation", () => B.ev(async () => (await (await app.require("conversation")).list()).find(s => s.kind === "direct")?.id ?? null), CROSS_DEVICE_MS, { every: 1500 });
await B.go(`#/chat/${talk}`);
await B.quiet();
const N = KINDS.length;
await until("every message", async () => ((await B.any(n => document.querySelectorAll(".cw-embed").length >= n, 3 * N)) ? true : null), CROSS_DEVICE_MS, { every: 700 }).catch(() => null);
const cardOf = title => B.any(t => { const e = [...document.querySelectorAll(".cw-embed")].find(e => e.innerText.includes(t)); if (!e || e.querySelector('.cw-md-ph')) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return { text: e.innerText.slice(0, 200), w: r.width, h: r.height, over: e.scrollWidth > e.clientWidth + 1, href: [...e.querySelectorAll("a")].map(a => a.getAttribute("href"))[0] ?? null, media: !!e.querySelector("video, audio, [aria-label^=Play], [title^=Play]"), pics: e.querySelectorAll('img').length, html: e.outerHTML.slice(0, 1500) }; }, title);
for (const way of ["open", "own"]) for (const kind of KINDS) {
  const what = `${way} ${kind}`, it = made[what];
  if (!it?.ref) continue;
  const c = await until(what, () => cardOf(it.title), 60000, { every: 700 }).catch(() => null);
  check(`${what}: Bob's Chat shows it`, !!c && !c.over, c ?? (await B.text()).slice(-500));
  if (!c) continue;
  it.card = c;
  if (kind === "video" || kind === "music") check(`${what}: one picture, not two`, c.pics <= 1 && !/<div class="thumb/.test(c.html), c.pics);
  if (kind === "doc") check(`${what}: says no made-up place`, !/\bin\n/.test(c.text), c.text);
  say("  card", Math.round(c.w), "x", Math.round(c.h), JSON.stringify(c.text), c.href?.slice(0, 40));
  await B.p.waitForTimeout(500);
  if (SHOTS) await B.p.screenshot({ path: `${SHOTS}/card-${way}-${kind}.png` });
  if (kind !== "video" && kind !== "music") continue;
  const plays = await until("plays", () => B.any(t => {
    const e = [...document.querySelectorAll(".cw-embed")].find(e => e.innerText.includes(t));
    if (!e) return null;
    const on = [...document.querySelectorAll("video,audio")].find(m => !m.paused && m.currentTime > 0.3); // (a song's: in the page's player)
    if (on) return on.pause(), true;
    const s = [...e.querySelectorAll("button, .start")].find(x => /play/i.test(`${x.title} ${x.ariaLabel} ${x.className}`) || x.classList.contains("start"));
    if (s && !e.dataset.pressed) (e.dataset.pressed = 1), s.click();
    return null;
  }, it.title), 25000, { every: 600 }).catch(() => false);
  check(`${what}: plays in the conversation`, plays, c.html);
}
const shut = await B.any(() => [...document.querySelectorAll(".cw-embed")].filter(e => /not available to you/.test(e.innerText)).length);
check(`a space's ${N}: shown as not available`, shut === N, { shut, text: (await B.text()).slice(-600) });
check("... and named nowhere but in the words", !(await B.any(() => [...document.querySelectorAll(".cw-embed")].some(e => /The space/.test(e.innerText)))));
if (SHOTS) await B.p.screenshot({ path: `${SHOTS}/card-space.png` });

// THE PAGE STAYS CALM: items shut to its reader were asked for again at every change, thousands of times (12-29: 4 GB, no answer).
const mb = await B.any(() => Math.round(performance.memory.usedJSHeapSize / 1e6));
check("Bob's page stays light", mb && mb < 400, mb);

// EACH ONE's PAGE, opened from its card.
const OPENS = { video: "video", music: ".cw-page .cw-mv, .cw-page [title^=Play], .cw-page .controls", book: "canvas, iframe, embed, .cw-page a, .cw-page button", doc: "[contenteditable], .ProseMirror, .page" };
for (const way of WAYS) for (const kind of KINDS) {
  const what = `${way} ${kind}`, it = made[what];
  if (!it?.ref) continue;
  await B.go(it.card?.href?.startsWith("#") ? it.card.href : it.at);
  if (way === "space") {
    await B.p.waitForTimeout(2500);
    const t = await B.text();
    check(`${what}: its page stays shut`, !t.includes(`${it.title}`) && !/Pack warm boots/.test(t), t.slice(-300));
    continue;
  }
  const ok = (await B.shows(kind === "doc" ? /Pack warm boots/ : new RegExp(it.title), 45000)) && !!(await B.find(OPENS[kind], 30000).catch(() => null));
  check(`${what}: its page opens`, ok, { href: it.card?.href, text: (await B.text()).slice(-400) });
  if (way === "own" && kind !== "doc") check(`${what}: goes back to what is shared`, (await B.text()).includes("Shared with chosen people"), (await B.text()).slice(0, 400));
  if (SHOTS) await (await B.p.waitForTimeout(1200), B.p.screenshot({ path: `${SHOTS}/page-${way}-${kind}.png` }));
}
console.log(fails.length ? `RESULT FAIL: ${fails.join("; ")}` : "RESULT PASS");
await b.close();
