// TAGS (`tags`, 12-27): suggested as they are typed, taken from a text's #words; the chips over Board's and Blog's lists,
// one's own picked and put in order there, with a row each; followed (their new public posts under Following); found in
// search. A (fx) publishes, B (fy) knows nobody. What is private, adult, or says its tag no more is on none of it.
//   node k144-tags.mjs <fresh>        (SHOTS=<dir>: pictures; fresh nodes, for those to be of this run alone)
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const SHOTS = process.env.SHOTS;
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : JSON.stringify(got)?.slice(0, 700)), ok || fails.push(what));
async function open(port, hash) {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 })).newPage();
  await traced(p, `${port}`, TRACE);
  p.on("pageerror", e => check(`no error on the page (${port})`, false, e.message));
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  const u = { p, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
  u.go = async h => (await u.ev(h => { location.hash = h; }, h), await p.waitForTimeout(900));
  // (The page's own frame, or an app's: wherever it is drawn.)
  u.find = async sel => { for (const x of p.frames()) if (await x.locator(sel).first().isVisible().catch(() => false)) return x.locator(sel).first(); return null; };
  u.at = (sel, ms = 60000) => until(sel, () => u.find(sel), ms, { every: 300 });
  u.texts = async sel => (await Promise.all(p.frames().map(f => f.locator(sel).allInnerTexts().catch(() => [])))).flat();
  u.sees = async (want, ms = 60000) => { for (const t = Date.now(); Date.now() - t < ms; await p.waitForTimeout(500)) if (await want().catch(() => false)) return true; return false; };
  u.shot = async name => SHOTS && (await p.waitForTimeout(800), await p.screenshot({ path: `${SHOTS}/${name}.png` }));
  return u;
}
const [T1, T2] = ["cooking", "travel"];
let done = false;
try {
  const [A, B] = await Promise.all([open(17691, "#/chat"), open(17692, "#/chat")]);
  [A.did, B.did] = await Promise.all([register(A, "2468101", { say, called: "Aina" }), register(B, "1357911", { say, called: "Ben" })]);
  const make = (title, body, tags, more = {}) => until(`${title} made`, () => A.ev(async x => {
    const files = [];
    if (x.color) {
      const c = Object.assign(document.createElement("canvas"), { width: 800, height: 450 }), g = c.getContext("2d");
      const l = g.createLinearGradient(0, 0, 800, 450);
      l.addColorStop(0, x.color[0]), l.addColorStop(1, x.color[1]);
      (g.fillStyle = l), g.fillRect(0, 0, 800, 450);
      const f = new File([await new Promise(d => c.toBlob(d, "image/jpeg", 0.8))], "picture.jpg", { type: "image/jpeg" });
      const preview = await (await app.require("image-studio")).thumbnail(f);
      files.push({ ...(await (await app.require("files")).put(f, { public: true, app: "board", inline: true })), preview });
    }
    return (await app.require("items")).submit({ kind: "post", title: x.title, body: x.body, files, audience: x.audience ?? "public", board: null, meta: { tags: x.tags } });
  }, { title, body, tags, ...more }).catch(e => (say(title, e.message.split("\n")[0].slice(0, 200)), null)), 120000, { every: 3000 });
  await make("Rice that never sticks", "Rinse it three times, rest it ten minutes, and leave the lid alone until the end.", [T1, "rice"], { color: ["#f2a65a", "#c8553d"] });
  await make("Three days in Penang", "Start early, eat often. A slow walk through George Town, one street at a time.", [T2, "food"], { color: ["#2a9d8f", "#264653"] });
  const soup = await make("A soup for rainy days", "Ginger, stock and whatever is left in the fridge. Forty minutes, one pot.", [T1, "soup"]);
  await make("Packing for a week in one bag", "Seven days, one small bag, and nothing you will miss.", [T2]);
  const bread = await make("Bread without a machine", "Flour, water, salt and a night of waiting.", [T1, "bread"]);
  await make("Kept to myself", "words", ["secretplan"], { audience: "private" });
  await make("For adults", "words", ["nsfw", "secretadult"]);
  say("made");

  // 1. A WRITES A POST: suggested as typed, its #words taken.
  await A.go("#/board/submit");
  await (await A.at("form.cw-pub input[name=title]")).fill("Sunday market breakfast");
  await (await A.at("form.cw-pub :is(textarea:not([hidden]), [contenteditable=true])")).click();
  await A.p.keyboard.type("Warm flatbread, eggs and too much coffee. #SlowMornings, every #market has one.");
  const field = await A.at("form.cw-pub input[name=tags]");
  await field.click();
  await A.p.keyboard.type("cook");
  check("typing a tag: the one in use is offered", await A.sees(async () => (await A.texts(".cw-tagin .offer button")).includes(`#${T1}`)), await A.texts(".cw-tagin .offer button"));
  check("the text's #words are said", await A.sees(async () => (await A.texts("form.cw-pub p.s")).some(t => /#slowmornings #market/.test(t))), await A.texts("form.cw-pub p.s"));
  await field.scrollIntoViewIfNeeded();
  await A.shot("1-suggested");
  await (await A.at(`.cw-tagin .offer button:text-is("#${T1}")`)).click();
  check("pressed: it takes the place of what was typed", (await field.inputValue()) === `${T1}, `, await field.inputValue());
  await (await A.at("form.cw-pub .cw-aud > label > select")).selectOption("public");
  await (await A.at("form.cw-pub button.go")).click();
  const mine = await until("the post is there", () => A.ev(async did => (await (await app.require("items")).list({ by: did }, "new", "post", { window: "all" })).find(x => x.title === "Sunday market breakfast") ?? null, A.did), 90000, { every: 1000 });
  check("its tags: the one chosen, and its #words", mine.meta?.tags?.join() === `${T1},slowmornings,market`, mine.meta);
  check("its page links its #words", await A.sees(async () => (await A.texts(".cw-md a.cw-tag")).includes("#SlowMornings")), await A.texts(".cw-md a"));

  // 2. B's BOARD: the tags in use, B's own picked, in order, with a row each.
  await B.go("#/discover/board");
  check("Everyone: the tags in use over the list", await B.sees(async () => { const t = await B.texts(".cw-tagbar a"); return [T1, T2].every(x => t.includes(`#${x}`)); }, CROSS_DEVICE_MS), await B.texts(".cw-tagbar a"));
  check("no tag of anything private or adult", !(await B.texts(".cw-tagbar a")).some(t => /secret|nsfw/.test(t)));
  await B.shot("2-board-in-use");
  await (await B.at(".cw-tagbar button")).click();
  for (const t of [T1, T2]) {
    await (await B.at(".cw-tagdlg .add input")).fill(t);
    await B.p.keyboard.press("Enter");
  }
  await (await B.at(`.cw-tagdlg button[aria-label="Move #${T2} up"]`)).click();
  check("the window: both, in the order given", (await B.texts(".cw-tagdlg li b")).join() === `#${T2},#${T1}`, await B.texts(".cw-tagdlg li b"));
  await B.shot("3-your-tags");
  await (await B.at(".cw-tagdlg button[type=submit]")).click();
  check("saved: yours first, in that order", await B.sees(async () => (await B.texts(".cw-tagbar a")).slice(0, 3).join() === `All,#${T2},#${T1}`), await B.texts(".cw-tagbar a"));
  const rows = async () => (await B.texts(".cw-tagrows h2")).join();
  check("a row of each on the front page", await B.sees(async () => (await rows()) === `#${T2},#${T1}`, CROSS_DEVICE_MS), await rows());
  check("a row holds that tag's posts", await B.sees(async () => { const t = await B.texts(".cw-tagrows section:last-child .one b"); return t.includes("Bread without a machine") && !t.includes("Packing for a week in one bag"); }), await B.texts(".cw-tagrows .one b"));
  await B.shot("4-board-yours");
  await (await B.at(`.cw-tagbar a:text-is("#${T1}")`)).click();
  const titles = () => B.texts(".bd .wall h3, .bd .wall .t, .bd .wall .title");
  const wall = async () => (await B.texts(".bd .wall")).join("\n");
  check("filtered: that tag's alone", await B.sees(async () => { const t = await wall(); return /Rice that never/.test(t) && /Bread without/.test(t) && !/Penang|Packing/.test(t); }), await wall());
  check("its address says so", /#\/discover\/board\/t\/cooking$/.test(await B.ev(() => location.hash)), await B.ev(() => location.hash));
  await B.shot("5-board-filtered");
  await B.p.reload();
  await pageReady(B.p);
  check("kept after a reload, filter and all", await B.sees(async () => (await B.texts(".cw-tagbar a")).slice(0, 3).join() === `All,#${T2},#${T1}` && /Rice that never/.test(await wall())), await B.texts(".cw-tagbar a"));

  // 3. FOLLOWED: B follows nobody.
  await B.go("#/board/following");
  check("Following: the tags' posts, from somebody not followed", await B.sees(async () => { const t = await wall(); return /Rice that never/.test(t) && /Penang/.test(t); }), await wall());
  await B.shot("6-following");
  const loose = await make("A quiet beach", "words", ["beach"]);
  await B.p.waitForTimeout(3000);
  check("…and none without one of them", !/A quiet beach/.test(await wall()));

  // 4. BLOG, the same.
  await B.go("#/discover/blog");
  check("Blog's front page: yours first, and their rows", await B.sees(async () => (await B.texts(".cw-tagbar a")).slice(0, 3).join() === `All,#${T2},#${T1}` && (await rows()) === `#${T2},#${T1}`), [await B.texts(".cw-tagbar a"), await rows()]);
  await B.shot("7-blog");
  await B.go(`#/discover/blog/t/${T2}`);
  check("Blog, filtered", await B.sees(async () => { const t = (await B.texts(".bl .list .post")).join("\n"); return /Penang/.test(t) && !/Rice/.test(t); }), await B.texts(".bl .list .post"));

  // 5. SEARCH, and a tag's own page.
  await (await B.at(".find input")).fill("#coo");
  check("search: a tag by how it begins", await B.sees(async () => (await B.texts(".find .results a")).includes(`#${T1}`)), await B.texts(".find .results"));
  await B.shot("8-search");
  await (await B.at(".find input")).fill("bread");
  check("search: the tag, and what has it", await B.sees(async () => { const t = (await B.texts(".find .results")).join("\n"); return /#bread/.test(t) && /Bread without a machine/.test(t); }), await B.texts(".find .results"));
  await B.p.keyboard.press("Escape");
  await B.go("#/tag/soup");
  await (await B.at(".tg .top button")).click();
  check("a tag's page: Follow", await B.sees(async () => (await B.texts(".tg .top button")).join().trim() === "Following #soup"), await B.texts(".tg .top button"));
  check("…is one of yours now", await B.sees(async () => (await B.ev(async () => (await (await app.require("tags")).yours()).join())) === `${T2},${T1},soup`));
  await B.shot("9-tag-page");

  // 6. NOT ITS TAG'S ANY MORE: one edited to say it no more, one made private.
  const said = await A.ev(async ([soup, bread]) => {
    const items = await app.require("items");
    const s = await items.get(soup);
    await items.editItem(soup, s.body, { title: s.title, meta: { tags: ["soup"] } });
    const b = await items.get(bread);
    await (await app.require("share")).setAudience(bread, "private");
    return [s?.title, b?.title];
  }, [soup, bread]).catch(e => e.message);
  say("changed", JSON.stringify(said));
  await B.go(`#/discover/board/t/${T1}`);
  check("edited: gone from the tag it no longer says", await B.sees(async () => { const t = await wall(); return /Rice that never/.test(t) && !/A soup for/.test(t); }, CROSS_DEVICE_MS), await wall());
  check("made private: gone", await B.sees(async () => !/Bread without/.test(await wall()), CROSS_DEVICE_MS), await wall());
  // MARKED ADULT afterwards, and DELETED: each public, seen on the tag's page first.
  const later = await make("Seen, then marked adult", "words", [T1]);
  const gone = await make("Seen, then deleted", "words", [T1]);
  const has = async t => (await wall()).includes(t);
  check("two more, public: there", await B.sees(async () => (await has("then marked adult")) && (await has("then deleted")), CROSS_DEVICE_MS), await wall());
  await A.ev(async ([later, gone]) => {
    const items = await app.require("items");
    const it = await items.get(later);
    await items.editItem(later, it.body, { title: it.title, meta: { ...it.meta, tags: ["nsfw", ...it.meta.tags] } });
    await items.remove(gone);
  }, [later, gone]);
  check("marked adult: gone", await B.sees(async () => !(await has("then marked adult")) && (await has("Rice that never")), CROSS_DEVICE_MS), await wall());
  check("deleted: gone", await B.sees(async () => !(await has("then deleted")) && (await has("Rice that never")), CROSS_DEVICE_MS), await wall());
  await B.p.reload();
  await pageReady(B.p);
  check("…and both still gone on a page loaded anew", (await B.sees(() => has("Rice that never"))) && !(await has("then marked adult")) && !(await has("then deleted")), await wall());
  for (const h of [`#/tag/${T1}`, `#/discover/blog/t/${T1}`, "#/discover/board", "#/board/following"]) {
    await B.go(h);
    const seen = async () => (await B.texts("body")).join("\n");
    check(`…nor on ${h}`, (await B.sees(async () => (await seen()).includes("Rice that never"))) && !/then marked adult|then deleted/.test(await seen()), (await seen()).slice(0, 400));
  }
  const all = await B.ev(async () => { const t = await app.require("tags"); return [...(await t.suggest("secret")), ...(await t.suggest("nsf"))]; });
  check("nothing private or adult is ever suggested to B", !all.length, all);

  if (SHOTS) {
    await B.p.setViewportSize({ width: 390, height: 844 });
    await B.go("#/discover/board");
    await B.at(".cw-tagrows h2");
    await B.shot("10-phone-board");
    await A.p.setViewportSize({ width: 390, height: 844 });
    await A.go("#/board");
    await A.shot("11-phone-yours");
  }
  done = true;
} catch (e) {
  check("ran to its end", false, e.message.split("\n")[0]);
}
await b.close();
console.log(`RESULT: ${done && !fails.length ? "PASS" : `FAIL — ${fails.join("; ")}`}`);
process.exit(fails.length ? 1 : 0);
