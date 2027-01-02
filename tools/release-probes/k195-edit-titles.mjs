// A TITLE CHANGED AFTER POSTING, by its author, where its text is changed (onlyabrak, 1-2: "Blog and Board cannot change
// title"). A (fx) makes a Board post and a Blog article by their own forms, then changes each one's title on its page's
// ⋯ → Edit: the new title is on the page, in the list and in the item as stored, its text and tags as they were; an empty
// title is refused; the version before is in its author's History, and in nobody else's. A private paste with none is given one, and the version before restored from its history.
//   node k195-edit-titles.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const SHOTS = process.env.SHOTS ?? TRACE;
const [fresh] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : JSON.stringify(got)?.slice(0, 600)), ok || fails.push(what));
const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
await traced(p, "17691", TRACE);
await p.goto(`http://127.0.0.1:17691/v1/contract/web/${SITE}/?fresh=${fresh}#/chat`);
await pageReady(p);
// (Another person's page, not logged in, on the node of `port`: its app's frame.)
const open = async port => {
  const o = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await traced(o, `${port}`, TRACE);
  await o.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}#/board`);
  await pageReady(o);
  return o.frames().find(x => x !== o.mainFrame() && x.url() !== "about:srcdoc");
};
const main = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
const ev = (fn, arg) => main().evaluate(fn, arg);
// (A node somebody is logged in on already: as them.)
if (!(await ev(async () => (await app.require("auth")).check.strict()))) await register({ p, f: p.frameLocator("#app"), ev }, `${fresh}-Ann`, { say, called: "Ann" });
const go = async hash => (await ev(h => void (location.hash = h), hash), await p.waitForTimeout(500));
// (The page's own frame, or an app's: wherever it is drawn.)
const inAny = (sel, ms = 30000, on = p) => until(sel, async () => {
  for (const x of on.frames()) for (const l of await x.locator(sel).all().catch(() => [])) if (await l.isVisible().catch(() => false)) return l;
  return null;
}, ms, { every: 200 });
const stored = ref => ev(async r => { const it = await (await app.require("items")).get(r); return it && { title: it.title, body: it.body, tags: it.meta?.tags ?? [] }; }, ref);
const refOf = title => until(`${title} is there`, () => ev(async t => (await (await app.require("items")).list({ from: { mine: true }, by: await (await app.require("space")).me() }, "new", "post", { window: "all" })).find(x => x.title === t)?.ref ?? null, title), 45000);
const shot = n => p.screenshot({ path: `${SHOTS}/k195-${n}.png` });
const step = async (what, fn) => { try { return await fn(); } catch (e) { await shot(`failed-${fails.length}`); check(what, false, e.message.split("\n")[0]); return null; } };
const edit = async () => { await (await inAny(".cw-acts button.dots")).click(); await (await inAny('.cw-acts .cw-more button:text-is("Edit")')).click(); };

// BOARD.
await step("a Board post's title is changed on its page", async () => {
  await go("#/board/submit");
  await (await inAny("form.cw-pub input[name=title]")).fill(`Frist ${fresh}`);
  await (await inAny("form.cw-pub :is(textarea:not([hidden]), [contenteditable=true])")).click();
  await p.keyboard.type("The words of it #walks");
  await (await inAny("form.cw-pub button.go")).click();
  const ref = await refOf(`Frist ${fresh}`);
  await go(`#/board/p/${ref}`);
  await edit();
  const title = await inAny(".cw-page .editing input[name=title]");
  check("Board: the form starts with the title it has", (await title.inputValue()) === `Frist ${fresh}`, await title.inputValue());
  await shot("board-edit");
  await title.fill("  ");
  await (await inAny(".cw-page .editing button.go")).click();
  await inAny('.cw-page .editing .said:has-text("title")');
  check("Board: an empty title is refused", (await stored(ref)).title === `Frist ${fresh}`);
  await title.fill(`First ${fresh}`);
  await (await inAny(".cw-page .editing button.go")).click();
  await inAny(`.cw-page h1:text-is("First ${fresh}")`);
  const now = await stored(ref);
  check("Board: the new title is kept, its text and tags as they were", now.title === `First ${fresh}` && now.body === "The words of it #walks" && now.tags.includes("walks"), now);
  await shot("board-after");
  await go("#/board");
  await inAny(`.cw-post h3:text-is("First ${fresh}")`);
  check("Board: the list shows the new title", true);
  // ITS HISTORY: the title before, its author's to see and to bring back; to anyone else the post is what it says now.
  const others = await open(17692);
  const seen = await others.evaluate(async r => {
    const [items, content, it] = [await app.require("items"), await app.require("content"), await (await app.require("items")).get(r)];
    const room = await content.in({ kind: "public", did: it.by, name: "posts" });
    return { title: it.title, edited: !!it.edited, history: (await items.history(r)).length, room: (await room.history(r.slice(r.lastIndexOf("/") + 1))).length };
  }, ref);
  check("Board: someone else reads the new title, and no earlier version", seen.title === `First ${fresh}` && seen.edited && !seen.history && !seen.room, seen);
  await others.evaluate(h => void (location.hash = h), `#/board/u/${ref.slice(0, ref.lastIndexOf("/"))}/p/${ref}`);
  const dots = await inAny(".cw-page .cw-acts button.dots", 30000, others.page());
  await dots.click();
  await inAny('.cw-page .cw-acts .cw-more button:has-text("Label")', 30000, others.page());
  check("Board: History is not offered to someone else", !(await Promise.all(others.page().frames().map(x => x.locator('.cw-page .cw-more button:has-text("History")').count()))).some(Boolean));
  await others.page().close();
  await go(`#/board/p/${ref}`);
  await inAny(".cw-page h1");
  await (await inAny(".cw-page .cw-acts button.dots")).click();
  await (await inAny('.cw-page .cw-acts .cw-more button:has-text("History")')).click();
  await inAny(`dialog.cw-history .t:text-is("Frist ${fresh}")`);
  await shot("history");
  await (await inAny('dialog.cw-history button:text-is("Restore")')).click();
  await inAny(`.cw-page h1:text-is("Frist ${fresh}")`);
  const back = await stored(ref);
  check("Board: the title before is brought back from its history", back.title === `Frist ${fresh}` && back.body === "The words of it #walks", back);
});

// A PASTE, private and with no title.
await step("a paste with no title is given one, and its version before restored", async () => {
  const ref = await ev(async () => { const x = await (await app.require("items")).submit({ kind: "paste", audience: "private", files: [], title: "", body: "if (a * b * c)\n    go();", meta: {} }); return x?.ref ?? x; });
  await go(await ev(async r => (await app.require("items")).pageOf(r, "paste"), ref));
  await edit();
  await (await inAny(".cw-page .editing input[name=title]")).fill(`Named ${fresh}`);
  await (await inAny(".cw-page .editing button.go")).click();
  await inAny(`.cw-page .t:text-is("Named ${fresh}")`);
  const now = await stored(ref);
  check("Paste: a title is given, its text to the letter as it was", now.title === `Named ${fresh}` && now.body === "if (a * b * c)\n    go();", now);
  await until("the version before in its history", async () => {
    await (await inAny(".cw-acts button.dots")).click();
    await (await inAny('.cw-acts .cw-more button:has-text("History")')).click();
    if (await inAny('dialog.cw-history button:text-is("Restore")', 2500).catch(() => null)) return true;
    await (await inAny('dialog.cw-history button:text-is("Close")')).click();
    return false;
  }, 20000);
  await (await inAny('dialog.cw-history button:text-is("Restore")')).click();
  const back = await until("restored with no title", async () => !(await stored(ref)).title, 10000).catch(() => false);
  check("a version with no title is restored with none", back, await stored(ref));
});

// A NOTE, on its own page.
await step("a note's title is changed on its page", async () => {
  const ref = await ev(async () => { const x = await (await app.require("items")).submit({ kind: "note", audience: "private", files: [], title: "Shoping", body: "Milk", meta: {} }); return x?.ref ?? x; });
  await go(await ev(async r => (await app.require("items")).pageOf(r, "note"), ref));
  await edit();
  await (await inAny(".cw-page .editing input[name=title]")).fill("Shopping");
  await (await inAny(".cw-page .editing button.go")).click();
  await inAny('.cw-page .t:text-is("Shopping")');
  const now = await stored(ref);
  check("Note: the new title is kept, its text as it was", now.title === "Shopping" && now.body === "Milk", now);
});

// BLOG.
await step("a Blog article's title is changed in its editor", async () => {
  await go("#/blog/write");
  await (await inAny(".blw textarea[name=title]")).fill(`Artcle ${fresh}`);
  await (await inAny(".blw [contenteditable=true]")).click();
  await p.keyboard.type("What the article says.");
  await (await inAny('.blw .do button.primary')).click();
  const ref = await refOf(`Artcle ${fresh}`);
  await go(`#/blog/p/${ref}`);
  await inAny(`.art h1:has-text("Artcle ${fresh}")`);
  await edit();
  const title = await inAny('.blw textarea[name=title]');
  check("Blog: its title is at the head of the page", (await title.inputValue()) === `Artcle ${fresh}`, await title.inputValue());
  await p.waitForTimeout(500);
  await shot("blog-edit");
  await title.fill("");
  await (await inAny('.blw .do button.primary')).click();
  await inAny('.blw .said:has-text("title")');
  check("Blog: an empty title is refused", (await stored(ref)).title === `Artcle ${fresh}`);
  await title.fill(`Article ${fresh}`);
  check("Blog: the bar's name says the same", (await (await inAny(".blw input.name")).inputValue()) === `Article ${fresh}`);
  await (await inAny('.blw .do button.primary')).click();
  await inAny(`.art h1:has-text("Article ${fresh}")`);
  const now = await stored(ref);
  check("Blog: the new title is kept, its text as it was", now.title === `Article ${fresh}` && now.body.trim() === "What the article says.", now);
  await shot("blog-after");
  // (A long one, on a phone: whole, in as many lines as it takes.)
  await p.setViewportSize({ width: 390, height: 844 });
  await go(`#/blog/edit/${ref}`);
  const long = await inAny('.blw textarea[name=title]');
  await long.fill("A title that goes on for quite a few words, so that it takes several lines");
  check("Blog: a long title is shown whole on a phone", await long.evaluate(e => e.scrollHeight <= e.clientHeight + 1 && e.clientHeight > 60));
  await shot("blog-phone");
  await p.setViewportSize({ width: 1280, height: 900 });
  await go("#/blog");
  await inAny(`h3 a:text-is("Article ${fresh}")`);
  check("Blog: its front page shows the new title", true);
});
await b.close();
say("RESULT", fails.length ? `FAIL ${fails.join("; ")}` : "PASS");
process.exit(fails.length ? 1 : 0);
