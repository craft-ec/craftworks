// CONTENT RATINGS (`rating`, `kinds.RATINGS`, `items.rule`; 12-31): the choice in the forms, the 18+ and Adult marks, what is
// hidden and said to be, Settings, a link to a hidden one, an album, a playlist, the player, the bell. A (fx) publishes and
// says what each is; B (fy) follows A and chooses what they see; V (fz) is a visitor.
//   node k190-ratings.mjs <fresh>        (SHOTS=<dir>: pictures)
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const SHOTS = process.env.SHOTS;
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : (JSON.stringify(got) ?? "").slice(0, 700)), ok || fails.push(what));
async function open(port, hash) {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 })).newPage();
  await traced(p, `${port}`, TRACE);
  p.on("pageerror", e => check(`no error on the page (${port})`, false, e.message));
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  const u = { p, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
  u.go = async h => (await u.ev(h => { location.hash = h; }, h), await p.waitForTimeout(900));
  u.find = async sel => { for (const x of p.frames()) if (await x.locator(sel).first().isVisible().catch(() => false)) return x.locator(sel).first(); return null; };
  u.at = (sel, ms = 60000) => until(sel, () => u.find(sel), ms, { every: 300 });
  // (Only what is seen: an app left stays on the page, hidden.)
  u.texts = async sel => (await Promise.all(p.frames().map(f => f.locator(sel).evaluateAll(es => es.filter(e => e.checkVisibility()).map(e => e.innerText)).catch(() => [])))).flat();
  u.all = async () => (await u.texts("body")).join("\n");
  u.sees = async (want, ms = 60000) => { for (const t = Date.now(); Date.now() - t < ms; await p.waitForTimeout(400)) if (await want().catch(() => false)) return true; return false; };
  u.shot = async name => SHOTS && (await p.waitForTimeout(900), await p.screenshot({ path: `${SHOTS}/${name}.png` }));
  return u;
}
let done = false;
const wav = (() => { // two seconds of a quiet tone
  const n = 16000, w = Buffer.alloc(44 + n * 2);
  w.write("RIFF", 0), w.writeUInt32LE(36 + n * 2, 4), w.write("WAVEfmt ", 8), w.writeUInt32LE(16, 16), w.writeUInt16LE(1, 20), w.writeUInt16LE(1, 22), w.writeUInt32LE(8000, 24), w.writeUInt32LE(16000, 28), w.writeUInt16LE(2, 32), w.writeUInt16LE(16, 34), w.write("data", 36), w.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) w.writeInt16LE(Math.round(900 * Math.sin(i / 3)), 44 + i * 2);
  return w;
})();
try {
  const [A, B, V] = await Promise.all([open(17691, "#/chat"), open(17692, "#/chat"), open(17693, "#/discover/board")]);
  [A.did, B.did] = await Promise.all([register(A, "2468101", { say, called: "Aina" }), register(B, "1357911", { say, called: "Ben" })]);
  await until("B follows A", () => B.ev(async did => ((await (await (await app.require("edge")).people()).set("follow", did, true)), true), A.did).catch(() => false), 120000, { every: 2000 });
  const make = (title, tags, more = {}) => until(`${title} made`, () => A.ev(async x => {
    const files = x.wav ? [{ ...(await (await app.require("files")).put(new File([Uint8Array.from(atob(x.wav), c => c.charCodeAt(0))], `${x.title}.wav`, { type: "audio/wav" }), { public: true, app: "audio" })), duration: 2 }] : [];
    return (await app.require("items")).submit({ kind: x.kind ?? "post", title: x.title, body: "words", files, audience: "public", board: null, meta: { ...x.meta, tags: x.tags } });
  }, { title, tags, ...more }).catch(e => (say(title, e.message.split("\n")[0].slice(0, 200)), null)), 120000, { every: 3000 });

  // (A space of A's with B in it: what its board has is what the bell tells of.)
  const sid = await until("a space made", () => A.ev(async () => {
    const sp = await (await app.require("space")).create("server", "Night owls");
    const r = await (await app.require("roles")).of(sp);
    await r.settled;
    await r.enable("text", true);
    return sp.id;
  }).catch(() => null), 120000, { every: 5000 });
  const code = await A.ev(async id => (await app.require("conversation")).createInvite((await (await app.require("space")).mine()).find(s => s.id === id), { uses: 3 }), sid);
  await B.ev(async c => (await app.require("conversation")).join(c), code);
  await until("B in it", () => B.ev(async id => { const sp = (await (await app.require("space")).mine()).find(s => s.id === id); return !!sp && (await (await app.require("roles")).of(sp)).apps().includes("board"); }, sid).catch(() => null), CROSS_DEVICE_MS, { every: 1500 });
  const said = (title, body, tags) => until(`${title} posted`, () => A.ev(async x => (await app.require("items")).submit({ kind: "post", files: [], audience: "members", ...x }), { title, body, board: sid, meta: { tags } }).catch(e => (say(title, e.message.split("\n")[0].slice(0, 160)), null)), 120000, { every: 3000 });
  await said("Dice until dawn", "words", ["nsfw", "nsfw-mature"]);
  await said("Nothing worn", "words", ["nsfw"]);
  await said("Nothing worn, for you", `[@Ben](person:${B.did}) look`, ["nsfw"]);

  // 1. THE CHOICE: in the form of a post, folded; in an upload's, open.
  await A.go("#/board/submit");
  await (await A.at("form.cw-pub input[name=title]")).fill("Cards after midnight");
  await (await A.at("form.cw-pub :is(textarea:not([hidden]), [contenteditable=true])")).click();
  await A.p.keyboard.type("Poker, whisky and bad decisions.");
  check("a post's form: one quiet line, no rating", (await A.texts(".cw-rating-fold summary")).join() === "Content rating: No rating", await A.texts(".cw-rating-fold summary"));
  await (await A.at(".cw-rating-fold summary")).click();
  await (await A.at('.cw-rating input[value="mature"]')).check();
  check("…and says what was chosen", (await A.texts(".cw-rating-fold summary")).join() === "Content rating: Mature", await A.texts(".cw-rating-fold summary"));
  await (await A.at(".cw-rating")).scrollIntoViewIfNeeded();
  await A.shot("1-post-form");
  await (await A.at("form.cw-pub select[name=audience]")).selectOption("public");
  await (await A.at("form.cw-pub button.go")).click();
  const post = await until("the post is there", () => A.ev(async did => (await (await app.require("items")).list({ by: did }, "new", "post", { window: "all" })).find(x => x.title === "Cards after midnight") ?? null, A.did), 90000, { every: 1000 });
  check("kept as both tags: a page from before hides it", post.meta?.tags?.join() === "nsfw,nsfw-mature", post.meta);

  await A.go("#/audio/up");
  await A.at(".cw-btn");
  for (const f of A.p.frames()) { const i = f.locator('input[type=file][accept*="audio"]').first(); if (await i.count()) { await i.setInputFiles({ name: "Hurt.wav", mimeType: "audio/wav", buffer: wav }); break; } }
  await (await A.at("input[name=title]")).fill("Hurt less");
  await (await A.at('input[type=radio][value="music"]')).check({ force: true });
  await (await A.at('.cw-rating input[value="mature"]')).check();
  for (const [f, v] of [["artist", "Nine Copper Bells"], ["album", "Rust"]]) { const i = await A.find(`input[name="meta.${f}"]`); check(`an upload has ${f}`, !!i); await i?.fill(v); }
  await (await A.at(".cw-rating")).scrollIntoViewIfNeeded();
  await A.shot("2-upload-form");
  await (await A.at("button.go")).click();
  const song = await until("the song is there", () => A.ev(async did => (await (await app.require("items")).feed({ yours: true }, { kinds: ["music"], sort: "new", window: "all" })).find(x => x.title === "Hurt less") ?? null, A.did), 120000, { every: 1500 });
  check("an upload's rating, in its tags", song.meta?.tags?.join() === "nsfw,nsfw-mature", song.meta);

  const tune = (title, tags, track) => make(title, tags, { kind: "music", wav: wav.toString("base64"), meta: { artist: "Nine Copper Bells", album: "Rust", track } });
  const clean = await tune("Quiet morning", [], "2");
  const adult = await tune("Closer still", ["nsfw", "industrial"], "3");
  await make("Bread at dawn", ["cooking"]);
  const nude = await make("For grown people alone", ["nsfw", "secretone"]);
  const list = await A.ev(async refs => (await app.require("bundles")).make("Evening", null, { audience: "public", playlist: true, members: refs }), [song.ref, clean, adult]);
  say("made");

  // 2. B, as everyone is at first: Mature with its mark, Adult gone and said to be.
  const board = async () => (await B.texts(".bd .wall")).join("\n");
  const left = async u => (await u.texts(".cw-left")).join(" ");
  await B.go("#/discover/board");
  check("Board: the mature post, with 18+", await B.sees(async () => /Cards after midnight/.test(await board()) && /Bread at dawn/.test(await board()) && (await B.texts(".bd .cw-rated")).includes("18+"), CROSS_DEVICE_MS), await board());
  check("…the adult one hidden, and said", !/grown people/.test(await board()) && (await B.sees(async () => /1 item hidden by your content settings/.test(await left(B)), 90000)), [await board(), await left(B)]);
  await B.shot("3-board");
  const none = await V.sees(async () => { const t = (await V.texts(".bd .wall")).join("\n"); return /Cards after midnight/.test(t) && !/grown people/.test(t); }, CROSS_DEVICE_MS);
  check("a visitor sees the same", none && (await V.texts(".cw-rated")).includes("18+"), await V.all());
  await V.shot("4-visitor");
  await B.go(`#/discover/board/p/${nude}`);
  check("a hidden one's link asks first", await B.sees(async () => /Adult content/.test(await B.all()) && /Show anyway/.test(await B.all())) && !/grown people/.test(await B.all()), await B.all());
  await B.shot("5-link");
  await (await B.at('button:text-is("Show anyway")')).click();
  check("…and shows it on asking, marked", await B.sees(async () => /grown people/.test(await B.all()) && (await B.texts(".cw-rated")).includes("Adult")), await B.all());

  // 3. MUSIC: the album, a playlist, the player.
  await B.go("#/discover/audio");
  await B.p.waitForTimeout(1500);
  await B.shot("6-audio-home");
  const albumAt = await B.ev(async () => { const M = await app.require("media-catalog"); return M.pathOf?.("album", "Nine Copper Bells", "Rust") ?? null; });
  await B.go(`#/discover/audio/${albumAt ?? "album/nine%20copper%20bells/rust"}`);
  const tracks = async () => (await B.texts(".cw-lib .track")).join("\n");
  check("the album: two songs, one with 18+", await B.sees(async () => /Hurt less\s*18\+/.test(await tracks()) && /Quiet morning/.test(await tracks()), CROSS_DEVICE_MS), [albumAt, await tracks(), await B.ev(() => location.hash)]);
  check("…and the third said to be hidden", !/Closer still/.test(await B.all()) && (await B.sees(async () => /1 song hidden by your content settings/.test(await left(B)), 90000)), await left(B));
  await B.shot("7-album");
  await B.go(`#/bundle/p/${list}`);
  check("a playlist: the hidden one keeps its place, unnamed", await B.sees(async () => /Adult content/.test(await B.all()) && /Hurt less/.test(await B.all()), 90000) && !/Closer still/.test(await B.all()), await B.all());
  await B.shot("8-playlist");
  await (await B.at('button:has-text("Play all")')).click();
  check("the player: 18+ beside the name", await B.sees(async () => (await B.texts(".cw-np .cw-rated, .cw-player .cw-rated, [class*=np] .cw-rated")).includes("18+"), 60000), await B.all());
  await B.shot("9-player");
  const never = !(await B.sees(async () => /Closer still/.test(await B.all()), 8000));
  check("…and never the hidden one", never, await B.all());

  // 4. THE BELL: nothing of the hidden post; one that names B is told, without its words.
  const bell = () => B.ev(async () => { const a = await app.require("activity"); return [...a.recent(), ...(a.mentions?.() ?? [])].map(x => x.text); });
  check("the bell: the mature post, not the adult one", (await B.sees(async () => /Dice until dawn/.test((await bell()).join("\n")) && (await bell()).includes("Adult content, hidden by your settings"), 60000)) && !/Nothing worn/.test((await bell()).join("\n")), await bell());
  await (await B.at('button[aria-label^="Notifications"]')).click();
  await B.shot("14-bell");
  await (await B.at('button[aria-label^="Notifications"]')).click();

  // 5. SETTINGS, both ways, at once in every list.
  await B.go("#/settings/content");
  await B.at(".cw-choice");
  await B.shot("10-settings");
  const press = async (which, text) => { await (await B.at(`.cw-choice[aria-label="${which}"] button:text-is("${text}")`)).click(); return B.sees(async () => (await (await B.find(`.cw-choice[aria-label="${which}"] button:text-is("${text}")`))?.getAttribute("aria-pressed")) === "true", 60000); };
  check("Mature hidden", await press("Mature", "Hide"));
  await B.go("#/discover/board");
  check("Board: both gone, two said", await B.sees(async () => !/Cards after|grown/.test(await board()) && /Bread at dawn/.test(await board()) && /2 items hidden/.test(await left(B)), 60000), [await board(), await left(B)]);
  await B.go("#/settings/content");
  check("Adult shown", await press("Adult", "Show"));
  check("Mature shown again", await press("Mature", "Show with 18+ tag"));
  await B.go("#/discover/board");
  check("Board: all three, each marked, no line", await B.sees(async () => /Cards after/.test(await board()) && /grown/.test(await board()) && ["18+", "Adult"].every(async x => (await B.texts(".bd .cw-rated")).includes(x)) && !(await left(B)), 60000), [await board(), await left(B)]);
  await B.shot("11-adult-shown");
  check("its rating is no word on it", !/#nsfw/.test(await B.all()), await B.all());
  const words = await B.ev(async () => { const t = await app.require("tags"); return [...(await t.suggest("nsf")), ...(await t.suggest("secret"))]; });
  check("no rating, and no adult item's tag, is suggested", !words.length, words);

  // 6. A WHOLE ALBUM AT ONCE, by its uploader (Studio).
  await A.ev(async refs => { const D = await app.require("media-details"); for (const r of refs) await D.change(r, { rating: "mature" }); }, [clean, adult]);
  const tags = await A.ev(async refs => { const i = await app.require("items"); return (await Promise.all(refs.map(r => i.get(r)))).map(x => x.meta.tags.join()); }, [clean, adult]);
  check("changed together, their own tags kept", tags.join("|") === "nsfw,nsfw-mature|nsfw,nsfw-mature,industrial", tags);
  if (SHOTS) {
    await B.p.setViewportSize({ width: 390, height: 844 });
    await B.go(`#/discover/audio/${albumAt ?? "album/nine%20copper%20bells/rust"}`);
    await B.shot("12-phone-album");
    await B.go("#/settings/content");
    await B.shot("13-phone-settings");
  }
  done = true;
} catch (e) {
  check("ran to its end", false, e.message.split("\n")[0]);
}
await b.close();
console.log(`RESULT: ${done && !fails.length ? "PASS" : `FAIL — ${fails.join("; ")}`}`);
process.exit(fails.length ? 1 : 0);
