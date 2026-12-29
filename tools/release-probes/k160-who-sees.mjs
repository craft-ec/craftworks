// WHO SEES IT, WHO CAN COMMENT, WHO CAN VOTE AND REACT (`audience`): one control in every app. FORMS (17691): on each page
// that makes something, yours and in a space, one dropdown, beside its button, with the same list. RULES (17691, 17692):
// comments turned off on something out already, the ones there stay; nobody votes; in a space, a role alone comments.
//   node k160-who-sees.mjs <fresh>      (ONLY=forms,rules · SHOTS=<dir>: pictures, a computer's and a phone's)
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const { SHOTS, ONLY = "forms,rules" } = process.env;
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : JSON.stringify(got)?.slice(0, 900)), ok || fails.push(what));
async function open(port, called) {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 })).newPage();
  await traced(p, `${port}`, TRACE);
  p.on("pageerror", e => check(`no error on the page (${port})`, false, e.message));
  p.on("console", m => /is not granted|not declared/.test(m.text()) && check(`nothing refused to the app (${port})`, false, m.text()));
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}#/chat`);
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  const u = { p, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
  u.find = (css, ms = 45000) => until(css, async () => { for (const f of p.frames()) { const x = f.locator(css).filter({ visible: true }); if (await x.count().catch(() => 0)) return x.first(); } return null; }, ms, { every: 200 });
  u.all = async css => (await Promise.all(p.frames().map(f => f.locator(css).filter({ visible: true }).count().catch(() => 0)))).reduce((a, n) => a + n, 0);
  u.words = async css => (await Promise.all(p.frames().map(f => f.evaluate(css => [...document.querySelectorAll(css)].map(x => x.innerText).join("\n"), css).catch(() => "")))).join("\n");
  u.go = hash => u.ev(h => { location.hash = h; }, hash);
  // (Logged in on this node already, by the run before: as that one.)
  const me = await u.ev(async () => ((await (await app.require("auth")).check()) ? (await app.require("space")).me() : null)).catch(() => null);
  u.did = me ?? (await register(u, `${fresh}-${called}`, { say, called }));
  await u.ev(async () => (await app.require("activity"))?.notices?.off?.()).catch(() => {});
  return u;
}
const [A, B] = await Promise.all([open(17691, "Ada"), ONLY.includes("rules") ? open(17692, "Bob") : null]);
const quiet = async u => { for (const f of u.p.frames()) await f.getByText("Not now", { exact: true }).click({ timeout: 200 }).catch(() => null); };
// A SPACE where all is on, and a role in it.
const sid = await until("a space", () => A.ev(async () => {
  const [space, roles] = await Promise.all(["space", "roles"].map(n => app.require(n)));
  const sp = (await space.mine()).find(s => s.name === "Hill walkers") ?? (await space.create("server", "Hill walkers"));
  const r = await roles.of(sp);
  await r.settled;
  for (const c of r.capabilities()) if (!r.enabled().includes(c)) await r.enable(c, true);
  if (!r.roles().length) await r.act({ act: "role", role: "a1b2c3d4e5f6", name: "Guides", perms: ["post"] });
  if (r.policyIn("text", "read") !== "anyone") await r.act({ act: "policy", path: "", action: "read", who: "anyone" });
  return sp.id;
}).catch(e => (say(e.message.split("\n")[0]), null)), 90000, { every: 3000 });

if (ONLY.includes("forms")) {
  const YOURS = ["Everyone (public)", "Your followers", "Your friends", "Only you"];
  const SPACES = ["Everyone (public)", "This space's members", "Admins only", "Guides only", "Chosen people…", "Only you"];
  const press = css => async () => (await A.find(css)).click();
  // (A file chosen: the page asks for its details then. The audio is silence, the others only named as what they are.)
  const wav = Buffer.concat([Buffer.from("524946462428000057415645666d74201000000001000100401f0000803e0000020010006461746100280000", "hex"), Buffer.alloc(10240)]);
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  const chosen = (name, mimeType, buffer = Buffer.from("words")) => () => until("the file's input", async () => { for (const x of A.p.frames()) if (await x.locator(".cw-up input[type=file][name=file]").count().catch(() => 0)) return x.locator(".cw-up input[type=file][name=file]").setInputFiles({ name, mimeType, buffer }).then(() => true); return null; }, 30000);
  const mail = async () => { const x = await until("the form", async () => (await A.all(".cw-seen")) ? "form" : (await A.all('button:has-text("Turn on this space")')) ? "mail" : null, 20000); if (x === "mail") await (await A.find('button:has-text("Turn on this space")')).click(); };
  const FORMS = [
    ["post", "board/submit"], ["blog", "blog/write"], ["note", "note", press(".keep .composer :is(textarea, [contenteditable=true])")],
    ["doc", "docs/new"], ["sheet", "sheets/new"], ["slides", "slides/new"], ["form", "form/new", mail], ["poll", "vote/new-poll"], ["wiki", "wiki/new"], ["paste", "paste/new"],
    ["video", "studio/up/video", chosen("Evening walk.mp4", "video/mp4")], ["audio", "studio/up/audio", chosen("River song.wav", "audio/wav", wav)], ["image", "studio/up/image", chosen("The pass.png", "image/png", png)], ["book", "studio/up/book", chosen("Trail guide.pdf", "application/pdf")],
    ["link", "bookmarks/new"], ["folder", "bookmarks/folders", press('.bm button:has-text("New folder")')], ["playlist", "audio/lists", press('button:has-text("New playlist")')], ["bundle", "bundle", press('button:has-text("New bundle")')],
    ["file", "drive", async () => { for (const x of A.p.frames()) if (await x.locator("input[type=file]").count().catch(() => 0)) return x.locator("input[type=file]").first().setInputFiles({ name: "route.txt", mimeType: "text/plain", buffer: Buffer.from("words") }); }],
  ];
  const only = process.env.FORM?.split(",");
  for (const [name, route, then] of FORMS.filter(([n]) => !only || only.includes(n))) for (const place of ["yours", "space"]) {
    if (place === "space" && ["link", "folder"].includes(name)) continue; // (Bookmarks is one's own)
    try {
      await A.p.setViewportSize({ width: 1280, height: 900 });
      await A.go("#/chat");
      await A.p.waitForTimeout(400);
      await A.go(place === "space" ? (route.startsWith("studio/up") ? `#/${route}/in/${sid}` : `#/s/${sid}/${route}`) : `#/${route}`);
      await A.p.waitForTimeout(1200);
      if (then) await then();
      const what = `${name}, ${place}`;
      const sel = await A.find(".cw-seen", 30000);
      await quiet(A);
      await A.p.waitForTimeout(500);
      const got = await sel.evaluate(l => {
        const box = l.closest("form, .foot, .bar, .row, .cw-ask") ?? l.parentElement;
        const s = l.querySelector("select");
        // The button that makes it: the nearest of the main ones, in reading order around the choice.
        const at = l.getBoundingClientRect();
        const row = getComputedStyle(l.parentElement).display === "contents" ? l.parentElement.parentElement : l.parentElement;
        const go = [...row.querySelectorAll("button, a.cw-btn")].filter(x => x.offsetParent && !/^(Cancel|Later)$/.test(x.textContent.trim())).map(x => ({ t: x.textContent.trim(), r: x.getBoundingClientRect() })).sort((a, c) => Math.hypot(a.r.x - at.right, a.r.y - at.y) - Math.hypot(c.r.x - at.right, c.r.y - at.y))[0]
          ?? [...box.querySelectorAll("button")].filter(x => x.offsetParent).map(x => ({ t: x.textContent.trim(), r: x.getBoundingClientRect() })).at(-1);
        return { options: s ? [...s.options].map(o => o.textContent) : l.textContent, go: go?.t, gap: go ? Math.round(Math.max(go.r.x - at.right, at.x - go.r.right, 0)) : null, down: go ? Math.round(go.r.y + go.r.height / 2 - at.y - at.height / 2) : null };
      });
      const more = (await A.words(".cw-aud summary")).trim();
      if (place === "space" && more) check(`${what}: comments and votes as the space allows`, /Everyone this space allows$/.test(more), [more, await until("said", async () => { const x = (await A.words(".cw-aud summary")).trim(); return /space allows/.test(x) ? x : null; }, 5000).catch(() => A.find(".cw-aud select[name=vote]", 3000).catch(async () => { for (const f of A.p.frames()) { const x = await f.evaluate(() => [...document.querySelectorAll(".cw-aud")].map(e => e.outerHTML)).catch(() => []); if (x.length) return { innerText: () => x }; } }).then(x => x.innerText()))]);
      say(what, JSON.stringify({ ...got, options: undefined }), more);
      const list = place === "yours" ? YOURS : SPACES;
      const extra = name === "paste" ? ["Anyone with the link"] : [];
      check(`${what}: the one list`, Array.isArray(got.options) ? JSON.stringify(got.options.filter(o => !extra.includes(o))) === JSON.stringify(list) : name === "wiki", got.options);
      check(`${what}: one choice on the page, by its button`, (await A.all("select[name=audience]")) + (await A.all("span.cw-seen")) === 1 && got.gap != null && (Math.abs(got.down) < 12 ? got.gap < 30 : Math.abs(got.down) < 70), { ...got, n: await A.all("select[name=audience]") });
      if (SHOTS) await A.p.screenshot({ path: `${SHOTS}/${name}-${place}.png` });
      await A.p.setViewportSize({ width: 390, height: 844 });
      await A.p.waitForTimeout(700);
      if (await A.all(".cw-ask")) await A.p.keyboard.press("Escape"), await then(), await A.p.waitForTimeout(500); // (a panel by its button: opened there)
      const wide = await A.find(".cw-seen", 5000).then(x => x.evaluate(l => { const r = l.getBoundingClientRect(), d = document.documentElement; return { r: Math.round(r.right), w: innerWidth, over: d.scrollWidth - d.clientWidth }; })).catch(e => ({ e: e.message.slice(0, 100) }));
      check(`${what}: fits a phone`, wide.r <= wide.w && wide.over <= 1, wide);
      if (SHOTS) await A.p.screenshot({ path: `${SHOTS}/${name}-${place}-phone.png` });
      await A.p.keyboard.press("Escape");
    } catch (e) {
      await A.p.screenshot({ path: `${SHOTS ?? TRACE}/not-${name}-${place}.png` }).catch(() => {});
      check(`${name}, ${place}: reached`, false, e.message.split("\n")[0]);
    }
  }
}

if (ONLY.includes("rules")) {
  await A.p.setViewportSize({ width: 1280, height: 900 });
  const make = x => A.ev(async x => (await app.require("items")).submit({ kind: "post", body: "Bring boots.", ...x }), x);
  const pageOf = (u, ref) => u.ev(async r => (await app.require("items")).pageOf(r, "text"), ref);
  const show = async (u, ref, want, ms = CROSS_DEVICE_MS) => {
    await u.go(await pageOf(u, ref));
    return until(String(want), async () => { const t = await u.words(".cw-cm"); return want.test(t) ? t : null; }, ms, { every: 700 }).catch(() => u.words(".cw-cm"));
  };
  // 1. OPEN, one comment by B; then turned off by A from the page.
  const one = await make({ title: `Sunday walk ${fresh}`, audience: "public", write: { comment: "anyone", vote: "anyone", react: "anyone", save: "anyone", share: "anyone", tag: "anyone" } });
  await show(B, one, /Comment/);
  const say_ = async (u, words) => { const t = await u.find(".cw-cm :is(textarea, [contenteditable=true])", 60000); await t.click(); await u.p.keyboard.type(words); await (await u.find('.cw-cm button:text-is("Comment")')).click(); };
  await say_(B, "Is the pass open?");
  let t = await show(A, one, /Is the pass open/);
  check("A has B's comment", /Is the pass open/.test(t), t);
  if (SHOTS) await A.p.screenshot({ path: `${SHOTS}/comments-on.png` });
  await (await A.find('.cw-cm button:has-text("Turn comments off")')).click();
  t = await until("off", async () => { const x = await A.words(".cw-cm"); return /Comments are off/.test(x) ? x : null; }, 60000).catch(() => A.words(".cw-cm"));
  await A.p.waitForTimeout(1500);
  t = await A.words(".cw-cm");
  check("off: said, the comment there stays, no box", /Comments are off/.test(t) && /Is the pass open/.test(t) && !(await A.all(".cw-cm textarea, .cw-cm [contenteditable=true]")), t);
  if (SHOTS) await A.p.screenshot({ path: `${SHOTS}/comments-off.png` });
  t = await show(B, one, /Comments are off[\s\S]*Is the pass open/);
  check("B sees them off, its comment there, no box", /Comments are off/.test(t) && /Is the pass open/.test(t) && !(await B.all(".cw-cm textarea, .cw-cm [contenteditable=true]")), t);
  check("B may still vote", await B.ev(async r => { const i = await app.require("items"); return i.mayWriteOn(await i.get(r), "vote"); }, one), null);
  await (await A.find('.cw-cm button:has-text("Turn comments on")')).click();
  t = await until("on", async () => ((await A.all(".cw-cm textarea, .cw-cm [contenteditable=true]")) ? A.words(".cw-cm") : null), 60000).catch(() => A.words(".cw-cm"));
  check("on again: a box, and the comment", /Is the pass open/.test(t) && !/Comments are off/.test(t), t);
  // 2. NOBODY VOTES.
  const two = await make({ title: `No votes ${fresh}`, audience: "public", write: { comment: "anyone", vote: "nobody", react: "nobody", save: "nobody", share: "nobody", tag: "nobody" } });
  await show(B, two, /Comment/);
  check("nobody votes: B may comment, not vote or react", JSON.stringify(await B.ev(async r => { const i = await app.require("items"), it = await i.get(r); return Promise.all(["comment", "vote", "react"].map(a => i.mayWriteOn(it, a))); }, two)) === "[true,false,false]", null);
  check("... and has no React button", await until("none", async () => (await B.all('.cw-reacts [title="React"]')) === 0 || null, 20000).catch(() => false), null);
  if (SHOTS) await B.p.screenshot({ path: `${SHOTS}/no-votes.png` });
  // 3. A SPACE's ROLE alone comments.
  const code = await A.ev(async id => { const sp = (await (await app.require("space")).mine()).find(s => s.id === id); return (await app.require("conversation")).createInvite(sp, { uses: 1 }); }, sid);
  await B.ev(async c => (await app.require("conversation")).join(c), code);
  const three = await make({ title: `For guides ${fresh}`, board: sid, audience: "members", write: { comment: "role:a1b2c3d4e5f6" } });
  const may = () => B.ev(async r => { const i = await app.require("items"), it = await i.get(r); return it ? i.mayWriteOn(it, "comment") : null; }, three).catch(() => null);
  check("not a guide: B may not comment", (await until("B has it", async () => { const m = await may(); return m === null ? null : { m }; }, CROSS_DEVICE_MS, { every: 1500 }).catch(() => null))?.m === false, await may());
  await A.ev(async ([id, did]) => { const [space, roles] = await Promise.all(["space", "roles"].map(n => app.require(n))); await (await roles.of((await space.mine()).find(s => s.id === id))).act({ act: "assign", did, role: "a1b2c3d4e5f6", on: true }); }, [sid, B.did]);
  check("made a guide: B may", await until("B may", async () => (await may()) || null, CROSS_DEVICE_MS, { every: 1500 }).catch(() => false), await may());
  await show(B, three, /Comment/);
  await say_(B, "I will lead");
  t = await show(A, three, /I will lead/);
  check("A reads it", /I will lead/.test(t), t);
  // 4. A BUNDLE for friends is among one's own.
  const four = await A.ev(async t => (await app.require("bundles")).make(t, null, { audience: "friends" }), `Friends' set ${fresh}`);
  check("a bundle for friends is listed", await until("listed", () => A.ev(async r => (await (await app.require("bundles")).of(null)).some(x => x.ref === r) || null, four), 30000).catch(() => false), null);
}
await b.close();
say("RESULT", fails.length ? `FAIL ${fails.length}: ${fails.join("; ")}` : "PASS");
process.exit(fails.length ? 1 : 0);
