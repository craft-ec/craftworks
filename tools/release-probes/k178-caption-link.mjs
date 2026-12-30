// ONE SONG's CAPTIONS OPENED BY THEIR LINK (`#/caption/for/<item>`), and a form, a poll and a document by theirs, on a page
// just opened (12-30: the first said "its posts are still arriving" with "Try again", for its maker and for others: this
// person's OWN list had not answered, and nothing looked again; the others said "not there" on a late answer). Opened by
// its maker, by someone else logged in and by a visitor; then with this person's own posts held back `HOLD` ms on their way
// to the page (the song and what is on it are shown all the same), and with the maker's (still looking, then shown).
//   node k178-caption-link.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register, holding } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, JSON.stringify(got)?.slice(0, 500)), ok || fails.push(what));
const pause = ms => new Promise(r => setTimeout(r, ms));
const HOLD = 12000;
const frame = p => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
let n = 0;
async function open(port, hash, held = null) {
  const p = await (await b.newContext({ viewport: { width: 1200, height: 900 } })).newPage();
  if (held) await p.addInitScript(holding, { ids: held, ms: HOLD });
  await traced(p, `${port}-${++n}`, TRACE);
  p.on("pageerror", e => check("no error on the page", false, e.message));
  p.t0 = Date.now();
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${Date.now()}#${hash}`);
  return { p, ev: (fn, arg) => frame(p).evaluate(fn, arg), f: p.frameLocator("#app") };
}
const join = async (port, name) => {
  const u = await open(port, "/chat");
  await pageReady(u.p);
  if (await u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) {
    await u.ev(async () => (await app.require("auth")).logout()).catch(() => {});
    await u.p.reload();
    await pageReady(u.p);
  }
  await register(u, `${fresh}-${name}`, { say, called: name });
  // (Its own posts' contract, to hold back; a space of its own, as most have.)
  return Object.assign(u, await u.ev(async () => {
    const [space, storage, node] = await Promise.all(["space", "storage", "node"].map(x => app.require(x)));
    const acc = await space.account.strict();
    for (const x of ["First", "Second"]) await space.create("server", `${x} room`);
    return { posts: node.hex((await storage.publicTail("posts", acc.shared)).id) };
  }));
};
const [A, B] = await Promise.all([join(17691, "Ann"), join(17692, "Bea")]);
const made = await A.ev(async t => {
  const [items, files, subs, space, codoc] = await Promise.all(["items", "files", "caption-store", "space", "codoc"].map(x => app.require(x)));
  const N = 80000, v = new DataView(new ArrayBuffer(44 + N)), s = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  s(0, "RIFF"); v.setUint32(4, 36 + N, true); s(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); s(36, "data"); v.setUint32(40, N, true);
  new Uint8Array(v.buffer).fill(128, 44);
  const f = await files.put(new File([v.buffer], `${t}.wav`, { type: "audio/wav" }), { public: true, app: "audio", inline: false });
  const make = o => items.submit({ body: "", files: [], audience: "public", ...o });
  const song = await make({ kind: "music", title: `Song ${t}`, files: [f] });
  const words = await subs.add(song, "WEBVTT\n\n00:00.000 --> 00:05.000\nla la\n", { lang: "cy" });
  const form = await make({ kind: "form", title: `Form ${t}`, meta: { fields: [{ id: "a", type: "text", label: "Your name" }], open: true, once: false, editable: true } });
  const poll = await make({ kind: "poll", title: `Poll ${t}`, meta: { options: ["Yes", "No"], open: true, multiple: false, results: "live" } });
  const doc = await codoc.create({ board: null, title: `Paper ${t}`, audience: "public", kind: "doc" });
  return { song, words, form, poll, doc };
}, fresh);
say("made", made);
await until("they reached the other node", () => B.ev(async refs => {
  const items = await app.require("items");
  return (await Promise.all(refs.map(r => items.get(r)))).every(Boolean);
}, Object.values(made)), 120000, { every: 1500 });
await Promise.all([A, B].map(u => u.p.context().close()));

// WHAT THE PAGE SAYS, by the moment it was first so (ms from its opening), until `stop` or `ms`.
async function watched({ p }, want, stop, ms) {
  const at = {};
  for (;;) {
    const x = (await Promise.all(p.frames().map(f => Promise.race([f.evaluate(() => [document.body.innerText, ...[...document.querySelectorAll("input")].map(i => i.value)].join("\n")).catch(() => ""), pause(1500).then(() => "")])))).join("\n");
    for (const [k, is] of Object.entries(want)) if (!(k in at) && is.test(x)) at[k] = Date.now() - p.t0;
    if (stop.every(k => k in at)) return at;
    if (Date.now() - p.t0 > ms) return Object.assign(at, { end: x.slice(-300).replace(/\s+/g, " ") });
    await pause(100);
  }
}
const FAILED = { failed: /Try again|did not load/, gone: /not there|not here|no longer here/, looking: /Still looking for it|Still arriving/ };
const enc = encodeURIComponent;
async function look(what, port, hash, want, held, ok) {
  const u = await open(port, hash, held);
  const at = await watched(u, { ...FAILED, ...want }, Object.keys(want), 45000);
  check(what, !("failed" in at) && !("gone" in at) && Object.keys(want).every(k => k in at) && (!ok || ok(at)), at);
  await u.p.context().close();
}
const SONG = { song: new RegExp(`Song ${fresh}`), words: /Welsh/ };
const captions = `/caption/for/${enc(made.song)}`;
// ONE NODE's pages one after another (each a FIRST opening), the three nodes beside each other.
const lanes = [
  async () => {
    await look("its maker, first opening", 17691, captions, { ...SONG, add: /Add another language/ });
    await look("its maker, the caption's own editor", 17691, `/caption/e/${enc(made.words)}`, { line: /Edit lyrics/, song: SONG.song });
    await look("its maker, all they captioned", 17691, "/caption", { ...SONG });
    // ADDED on the page while this person's own posts are still on their way: what they chose stays, and the new one is listed.
    const u = await open(17691, captions, [A.posts]);
    // (The app is in a frame of its own inside the page's.)
    u.f = await until("the way to add one", async () => { for (const x of u.p.frames()) if (await x.locator(".adds input[type=file]").count().catch(() => 0)) return x; }, 40000);
    const file = u.f.locator(".adds input[type=file]");
    await file.setInputFiles({ name: "words.fr.vtt", mimeType: "text/vtt", buffer: Buffer.from("WEBVTT\n\n00:00.000 --> 00:04.000\nla vie\n") });
    await u.f.locator("form.adds").waitFor({ state: "visible", timeout: 10000 });
    await pause(HOLD);
    check("a file chosen stays chosen as the rest arrives", (await u.f.locator("form.adds select[name=lang]").inputValue()) === "fr" && (await u.f.locator("form.adds").isVisible()));
    await u.f.locator("form.adds button:has-text('Add')").click();
    const added = await watched(u, { ...FAILED, french: /French/, welsh: /Welsh/, rows: /Add another language/ }, ["french", "welsh", "rows"], 60000);
    check("... and is listed once added", !("end" in added) && (await until("two of them", async () => (await u.f.locator(".cw-rows .lang").count()) === 2, 30000).catch(() => false)), added);
    await u.p.screenshot({ path: `${TRACE}/captions.png` });
  },
  async () => {
    await look("someone else, first opening", 17692, captions, { ...SONG, add: /Add another language/ });
    await look("someone else, their own posts late: the song and its captions don't wait", 17692, captions, SONG, [B.posts], at => at.song < HOLD && at.words < HOLD);
    await look("someone else, the maker's posts late: still looking, then shown", 17692, captions, SONG, [A.posts], at => at.looking < HOLD && at.song >= HOLD - 3000);
    await look("someone else, a document, its maker's posts late: never \"not there\"", 17692, `/docs/p/${enc(made.doc)}`, { shown: new RegExp(`Paper ${fresh}`) }, [A.posts]);
  },
  async () => {
    await look("a visitor, first opening", 17693, captions, SONG);
    for (const [what, hash, want] of [["a form", `/form/p/${enc(made.form)}`, `Form ${fresh}`], ["a poll", `/vote/p/${enc(made.poll)}`, `Poll ${fresh}`]])
      await look(`a visitor, ${what}, its maker's posts late: never "not there"`, 17693, hash, { shown: new RegExp(want) }, [A.posts]);
  },
];
await Promise.all(lanes.map(f => f().catch(e => check("a page looked at", false, e.message))));
const none = await watched(await open(17693, `/caption/for/${enc(`${made.song.slice(0, made.song.lastIndexOf("/"))}/t0my8tfpp0000000`)}`), FAILED, ["gone"], 60000);
check("one never made is said to be not here", "gone" in none, none);
await b.close();
say("RESULT", fails.length ? `FAIL ${fails.join("; ")}` : "PASS");
process.exit(fails.length ? 1 : 0);
