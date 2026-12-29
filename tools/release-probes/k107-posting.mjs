// WHAT IS MADE IN EACH APP, by its own form, carries the rules its maker's Settings give it ("Permissions": who may
// comment, vote …), and any choice made on the form itself. A (fx), before any setting: a post and a note are open to
// anyone. A then sets everything to "Your followers" may comment and Board's posts to "Nobody", and makes one public
// item in each app. B (fy), a stranger, comments on the one made before, and is refused on those made after; votes on all.
//   node k107-posting.mjs <fresh>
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
const [A, B] = await Promise.all([open(17691, "#/chat"), open(17692, "#/chat")]);
[A.did, B.did] = await Promise.all([register(A, `${fresh}-a1`, { say }), register(B, `${fresh}-b1`, { say })]);
const go = async hash => (await A.ev(h => { location.hash = h; }, hash), await A.p.waitForTimeout(500));
// (The page's own frame, or an app's: wherever it is drawn.)
const inAny = (sel, ms = 45000) => until(sel, async () => {
  for (const x of A.p.frames()) if (await x.locator(sel).first().isVisible().catch(() => false)) return x.locator(sel).first();
  return null;
}, ms, { every: 300 });
const text = async () => (await Promise.all(A.p.frames().map(f => f.evaluate(() => document.body?.innerText ?? "").catch(() => "")))).join("\n");
const pub = async (within = "") => (await inAny(`${within} select[name=audience]`)).selectOption("public");
const rich = async (within, words) => { const t = await inAny(`${within} :is(textarea:not([hidden]), [contenteditable=true])`); await t.click(); await A.p.keyboard.type(words); };
// ONE MADE by its app's form: the item as stored.
async function made(kind, title, how) {
  const t = Date.now();
  try {
    await how(title);
    const it = await until(`${title} is there`, () => A.ev(async ([did, kind, title]) => {
      const it = (await (await app.require("items")).list({ by: did }, "new", kind, { window: "all" })).find(x => x.title === title);
      if (!it) return null;
      const items = await app.require("items");
      // (One for a level: its rule is on the sealed item, never on its public teaser.)
      const own = it.meta?.gate?.ref ? await items.get(it.meta.gate.ref) : it;
      return own ? { ref: it.ref, kind: it.kind, audience: (await items.placeOf(it)).audience, write: own.meta?.write ?? null, level: own.meta?.level ?? null } : null;
    }, [A.did, kind, title]).catch(() => null), 60000, { every: 700 });
    say(`${title}: ${((Date.now() - t) / 1000).toFixed(1)}s ${JSON.stringify(it.write)}`);
    return it;
  } catch (e) {
    await A.p.screenshot({ path: `${process.env.SHOTS ?? TRACE}/k107-${kind}-${fresh}.png` }).catch(() => {});
    check(`${title}: made by its form`, false, `${e.message.split("\n")[0]} | ${(await text()).slice(-250)}`);
    return null;
  }
}
const post = async title => {
  await go("#/board/submit");
  await (await inAny("form.cw-pub input[name=title]")).fill(title);
  await rich("form.cw-pub", "words");
  await pub("form.cw-pub");
  await (await inAny("form.cw-pub button.go")).click();
};
const note = (own, level = "") => async title => {
  await go("#/home");
  await go("#/note");
  await rich(".keep .composer", "words");
  await (await inAny(".keep .composer input.title")).fill(title);
  await pub(".keep .composer");
  if (own) {
    await (await inAny(".keep .composer .cw-aud > details > summary")).click();
    for (const s of ["comment", "vote"]) await (await inAny(`.keep .composer .cw-aud select[name=${s}]`)).selectOption(own);
    if (level) await (await inAny(".keep .composer .cw-aud select[name=level]")).selectOption(level);
  }
  await (await inAny(".keep .composer .close")).click();
};

const before = await made("post", "Before settings", post);
check("a post with no settings: anyone may comment and vote", before?.write?.comment === "anyone" && before?.write?.vote === "anyone", before);

// SETTINGS.
await go("#/settings/permissions");
await inAny(".cw-appset details.app");
const apps = await until("the apps listed", async () => {
  for (const x of A.p.frames()) {
    const l = await x.evaluate(() => [...document.querySelectorAll(".cw-appset details.app > summary > b")].map(e => e.textContent)).catch(() => []);
    if (l.length) return l;
  }
  return null;
});
check("Settings list the apps", ["Board", "Video", "Audio", "Image", "Book", "Note", "Vote", "Form", "Wiki", "Drive"].every(a => apps.some(x => x.includes(a))), apps);
await A.p.screenshot({ path: `${process.env.SHOTS ?? TRACE}/k107-settings-${fresh}.png` });
const setTo = async (within, who) => {
  const s = await inAny(`${within} select[aria-label^="comment at"]`);
  await s.selectOption(who);
  const btn = await inAny(`${within} button[type=submit]`);
  await btn.click();
  await until("saved", async () => /Saved/.test(await btn.textContent().catch(() => "")) || null, 30000, { every: 150 });
};
await setTo("#settings-everything", "followers");
await (await inAny("#settings-text > summary")).click();
await setTo("#settings-text form", "nobody");
const line = await (await inAny("#settings-text > summary > small")).textContent();
check("Board's line says what differs", /Nobody/.test(line), line);

// ONE IN EACH APP, public.
const want = (it, who, what) => it && check(what, it.audience === "public" && it.write?.comment === who && it.write?.vote === "anyone", it);
const after = await made("post", "After settings", post);
want(after, "nobody", "a post: Board's own setting");
const n1 = await made("note", "Note after", note());
want(n1, "followers", "a note: what everything is set to");
const n2 = await made("note", "Note its own", note("friends"));
n2 && check("a note: what was chosen on it", n2.write?.vote === "friends", n2);
// (PRO and VIP are offered only while the site's switch is on, `kinds.LEVELS_OPEN`: off, no form names them.)
const levels = await A.ev(async () => (await app.require("kinds")).LEVELS_OPEN);
const n3 = levels ? await made("note", "Note for PRO", note("nobody", "pro")) : null;
if (!levels) {
  const n4 = await made("note", "Note for nobody", note("nobody"));
  n4 && check("a note: nobody may comment or vote, for no level", n4.write?.vote === "nobody" && n4.write?.comment === "nobody" && !n4.level, n4);
  const named = await A.ev(async () => {
    const audience = await app.require("audience");
    const out = [];
    for (const k of ["post", "note", "music", "movie", "photo", "file", "book"]) if (/\b(PRO|VIP)\b/.test((a => a.seen.textContent + a.more.textContent)(await audience.picker({ kind: k })))) out.push(k);
    return out;
  });
  check("no form offers PRO or VIP while they are closed", named.length === 0, named);
}
n3 && check("a note for PRO only: kept so, with what was chosen on it", n3.level === "pro" && n3.write?.vote === "nobody", n3);
const poll = await made("poll", "Poll after", async t => {
  await go("#/vote/new-poll");
  await (await inAny("input[name=question]")).fill(t);
  await (await inAny("textarea[name=options]")).fill("Yes\nNo");
  await pub();
  await (await inAny("form.cw-make button[type=submit]")).click();
});
want(poll, "followers", "a poll");
want(await made("form", "Form after", async t => {
  await go("#/form/new");
  await (await inAny("form.cw-make input[name=title]")).fill(t);
  await (await inAny("input[placeholder='Question']")).fill("Why?");
  await pub();
  await (await inAny("form.cw-make button[type=submit]")).click();
}), "followers", "a form");
want(await made("wiki", "Page after", async t => {
  await go("#/wiki/new");
  await (await inAny("form.cw-make input[name=title]")).fill(t);
  await rich("", "words");
  await pub();
  await (await inAny("form.cw-make button[type=submit]")).click();
}), "followers", "a wiki page");
want(await made("file", "after.txt", async t => {
  await go("#/drive");
  await inAny("button.cw-btn.primary:visible >> text=Upload");
  await until("the file taken", async () => {
    for (const x of A.p.frames()) if (await x.locator("input[type=file]").count().catch(() => 0)) return x.locator("input[type=file]").first().setInputFiles({ name: t, mimeType: "text/plain", buffer: Buffer.from("words") }).then(() => true);
    return null;
  });
  await pub("dialog.dv-who");
  await (await inAny("dialog.dv-who button.go")).click();
}), "followers", "a file");
want(await made("image", "Picture after", async t => {
  await go("#/image/up");
  const i = await until("the upload page", async () => {
    for (const x of A.p.frames()) if (await x.locator(".cw-up label.drop input[name=file]").count().catch(() => 0)) return x.locator(".cw-up label.drop input[name=file]");
    return null;
  });
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  await i.setInputFiles({ name: "p.png", mimeType: "image/png", buffer: png });
  await (await inAny(".cw-up input[name=title]")).fill(t);
  await pub(".cw-up");
  await (await inAny(".cw-up .foot .go")).click();
}), "followers", "a picture");
for (const [kind, route] of [["doc", "docs"], ["sheet", "sheets"], ["deck", "slides"]]) {
  const it = await made(kind, `${route} after`, async t => {
    await go(`#/${route}/new`);
    await (await inAny("form.cw-make input[name=title]")).fill(t);
    await pub("form.cw-make");
    await (await inAny("form.cw-make button[type=submit]")).click();
  });
  // (These keep no rule of their own: they follow the settings as they are.)
  it && check(`${route}: made, public`, it.audience === "public", it);
}

// B, A STRANGER.
const asB = (ref, what) => B.ev(async ([ref, what]) => {
  const items = await app.require("items");
  const outside = await items.outsideOf(ref);
  const it = await items.get(ref, { outside });
  if (!it) return null;
  const roles = await app.require("roles");
  return { may: await roles.mayWrite({ action: what, item: it, writer: await (await app.require("space")).me(), r: null }) };
}, [ref, what]).catch(e => ({ e: e.message.split("\n")[0].slice(0, 200) }));
const settled = (ref, what, is) => until(what, async () => { const g = await asB(ref, what); return g?.may === is ? g : null; }, CROSS_DEVICE_MS, { every: 500 }).catch(() => asB(ref, what));
for (const [it, what, is, name] of [[before, "comment", true, "may comment on the post made before"], [after, "comment", false, "may not comment on the post made after"], [after, "vote", true, "may vote on the post made after"], [n1, "comment", false, "may not comment on the note"], [poll, "vote", true, "may vote in the poll"]]) {
  if (!it) continue;
  const g = await settled(it.ref, what, is);
  check(`B ${name}`, g?.may === is, g);
}
const pe = [...(A.p.errs ?? []), ...(B.p.errs ?? [])];
check("no page error", !pe.length, pe);
await b.close();
console.log(fails.length ? `RESULT FAIL (${fails.length}): ${fails.join(" · ")}` : "RESULT PASS");
process.exit(fails.length ? 1 : 0);
