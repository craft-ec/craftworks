// ONE SHARE BUTTON WITH A MENU (12-29): Copy link and Send in a message everywhere; Share with people for what is worked on
// together, never for media. Ada (fx) sends Bob (fy) a public picture: it shows in his Chat. Her private one: that he could not
// open it is said first, and nothing is sent or opened to him until she presses the button that lets him; then he sees it, and
// nobody else is let in. A space's: no way to let him in is offered. One goes to a space's channel. Media has no Shared page in
// the panel; what is shared is still at its address, and named on Saved. A visitor copies the link alone.
//   node k156-share-menu.mjs <fresh>        (SHOTS=<dir>: pictures; fresh nodes)
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const SHOTS = process.env.SHOTS;
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME, args: SHOTS ? ["--force-device-scale-factor=2"] : [] });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : JSON.stringify(got)?.slice(0, 700)), ok || fails.push(what));
async function open(port, hash) {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: SHOTS ? 2 : 1 })).newPage();
  await traced(p, `${port}`, TRACE);
  p.on("pageerror", e => check(`no error on the page (${port})`, false, e.message));
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  const u = { p, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
  u.go = async h => (await u.ev(h => { location.hash = h; }, h), await p.waitForTimeout(1200));
  // The first place `css` is seen in, the page or an app's frame.
  u.find = (css, ms = 60000) => until(css, async () => { for (const f of p.frames()) { const x = f.locator(css).filter({ visible: true }); if (await x.count().catch(() => 0)) return x.first(); } return null; }, ms, { every: 300 });
  u.press = async (css, ms) => (await u.find(css, ms)).click();
  u.text = async () => (await Promise.all(p.frames().map(f => f.evaluate(() => document.body?.innerText ?? "").catch(() => "")))).join("\n");
  u.shows = async (want, ms = 60000) => !!(await until(want, async () => ((await u.text()).includes(want) ? true : null), ms, { every: 500 }).catch(() => null));
  u.shot = async (name, phone = false) => {
    if (!SHOTS) return;
    await p.getByText("Not now", { exact: true }).click({ timeout: 300 }).catch(() => null);
    if (phone) await p.setViewportSize({ width: 390, height: 844 });
    await p.waitForTimeout(900);
    await p.screenshot({ path: `${SHOTS}/${name}.png` });
    if (phone) await p.setViewportSize({ width: 1280, height: 860 });
  };
  return u;
}
const [A, B] = await Promise.all([[17691, "Ada", "a1"], [17692, "Bob", "b2"]].map(async ([port, called, pin]) => {
  const u = await open(port, "#/chat");
  if (await u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) {
    await u.ev(async () => (await app.require("auth")).logout()).catch(() => {});
    await u.p.reload();
    await pageReady(u.p);
  }
  u.did = await register(u, `${fresh}-${pin}`, { say, called });
  return u;
}));

// ADA's THINGS: two pictures (public, only hers), a document, and a space's picture.
const mine = await until("Ada's things", () => A.ev(async () => {
  const [items, studio, space, roles] = await Promise.all(["items", "image-studio", "space", "roles"].map(n => app.require(n)));
  const paint = async (title, hues) => {
    const c = Object.assign(document.createElement("canvas"), { width: 960, height: 600 });
    const x = c.getContext("2d");
    const sky = x.createLinearGradient(0, 0, 0, 600);
    hues.forEach((h, i) => sky.addColorStop(i / (hues.length - 1), h));
    x.fillStyle = sky, x.fillRect(0, 0, 960, 600);
    x.fillStyle = "#fff8", x.beginPath(), x.arc(700, 190, 60, 0, 7), x.fill();
    ["#0004", "#0006", "#0009"].forEach((s, i) => { x.fillStyle = s; x.beginPath(); x.moveTo(0, 600); for (let k = 0; k <= 960; k += 20) x.lineTo(k, 330 + i * 80 + 40 * Math.sin(k / (90 + i * 30) + i * 2)); x.lineTo(960, 600); x.fill(); });
    return new File([await new Promise(ok => c.toBlob(ok, "image/png"))], `${title}.png`, { type: "image/png" });
  };
  const photo = async (title, audience, hues, board = null) => items.submit({ kind: "photo", title, body: "", audience, board, files: [await studio.make(await paint(title, hues), { public: audience === "public", app: "drive", space: board ? (await space.mine()).find(s => s.id === board) : undefined })] });
  const sp = (await space.mine()).find(s => s.name === "Hill walkers") ?? (await space.create("server", "Hill walkers"));
  const r = await roles.of(sp);
  await r.settled;
  await r.enable("image", true); // (Chat is always on)
  const chs = await (await app.require("conversation")).channels(sp);
  await chs.settled;
  if (!chs.list().length) await chs.add("general");
  return {
    open: await photo("Morning over the hills", "public", ["#f6b26b", "#e06666", "#674ea7"]),
    own: await photo("Our cabin", "private", ["#76a5af", "#a2c4c9", "#ffe599"]),
    spaces: await photo("Route for Sunday", "members", ["#93c47d", "#b6d7a8", "#fff2cc"], sp.id),
    doc: await items.submit({ kind: "doc", title: "Trip plan", body: "Pack boots.", audience: "private" }),
    sp: sp.id,
  };
}).catch(e => (say(e.message.split("\n")[0].slice(0, 300)), null)), 180000, { every: 4000 });
const page = (u, ref, kind) => u.ev(async ([r, k]) => (await app.require("items")).pageOf(r, k), [ref, kind]);
const SHARE = '.cw-acts .sharing > button[aria-label="Share"]';
const menu = async u => (await u.press(SHARE), await u.p.waitForTimeout(400), (await (await u.find(".cw-acts .sharing .more-menu")).innerText()).split("\n").map(x => x.trim()).filter(Boolean));
const panel = u => u.find(".cw-send");

// 1. THE MENU: media, a document, and the ⋯ beside it.
await A.go(await page(A, mine.open, "photo"));
let got = await menu(A);
check("a picture's Share: copy its link, or send it", got.join("|") === "Copy link|Send in a message…", got);
await A.shot("1-share-menu");
if (SHOTS) {
  await A.p.setViewportSize({ width: 390, height: 844 });
  await A.p.waitForTimeout(800);
  await A.p.mouse.click(200, 5); // (the wide window's menu is out of this one: closed first)
  if (!(await A.p.frames().reduce(async (y, f) => (await y) || f.locator(".sharing .more-menu").first().isVisible().catch(() => false), false))) await A.press(SHARE);
  await A.p.waitForTimeout(500);
  await A.p.screenshot({ path: `${SHOTS}/1-share-menu-phone.png` });
  await A.p.setViewportSize({ width: 1280, height: 860 });
  await A.p.waitForTimeout(800);
  if (!(await A.p.frames().reduce(async (y, f) => (await y) || f.locator(".sharing .more-menu").first().isVisible().catch(() => false), false))) await A.press(SHARE);
}
await A.press('.cw-acts .sharing button:has-text("Copy link")');
check("its link is copied", await A.shows("Link copied", 8000));
await A.press('.cw-acts .cw-more > button[aria-label="More"]');
got = await (await A.find(".cw-acts .cw-more .more-menu")).innerText();
check("its ⋯ says who sees it, and shares with nobody", got.includes("Who sees it…") && !got.includes("Share with"), got);
await A.press('.cw-acts .cw-more button:has-text("Who sees it…")');
got = await (await A.find("dialog.cw-share")).innerText();
check("who sees it: that alone", /Who sees it/.test(got) && !/People/.test(got) && !/Add/.test(got), got);
await A.press('dialog.cw-share button:has-text("Done")');
await A.go(await page(A, mine.doc, "doc"));
got = await menu(A);
check("a document's Share: with people too, in the same menu", got.join("|") === "Copy link|Send in a message…|Share with people…", got);
await A.shot("2-share-menu-document");
await A.press('.cw-acts .sharing button:has-text("Share with people…")');
got = await (await A.find("dialog.cw-share")).innerText();
check("... which opens who has it", /People/.test(got), got);
await A.press('dialog.cw-share button:has-text("Done")');

// 2. A PUBLIC ONE, to someone by their id: nothing to say, sent, and there.
const sendTo = async (u, ref, kind, who) => {
  await u.go(await page(u, ref, kind));
  await menu(u);
  await u.press('.cw-acts .sharing button:has-text("Send in a message")');
  await panel(u);
  if (who.startsWith("did:")) {
    await (await u.find(".cw-send input[type=search]")).fill(who);
    await u.p.keyboard.press("Enter");
  } else await u.press(`.cw-send .to:has-text("${who}")`);
  await until("checked", async () => { const t = await (await u.find('.cw-send button[type="submit"]')).innerText(); return /Checking/.test(t) ? null : t; }, 60000);
};
await sendTo(A, mine.open, "photo", B.did);
got = await (await panel(A)).innerText();
check("a public one is sent with nothing to say", !/couldn't open/.test(got) && /\bSend\b/.test(got), got);
await (await A.find(".cw-send textarea")).fill("From this morning. Look at that light!");
await A.shot("3-send-to-a-person");
await A.press('.cw-send button[type="submit"]');
check("sent", await A.shows("Sent to Bob", 120000), await A.text().then(t => t.slice(-400)));
await A.press('.cw-send button:has-text("Open the conversation")');
check("Ada's conversation shows it, with her words", (await A.shows("From this morning", 60000)) && (await A.shows("Morning over the hills", 60000)));
await A.shot("4-in-the-conversation");
const talk = await until("Bob has the conversation", () => B.ev(async () => (await (await app.require("conversation")).list()).find(s => s.kind === "direct")?.id ?? null), CROSS_DEVICE_MS, { every: 2000 });
await B.go(`#/chat/${talk}`);
check("Bob reads the words", await B.shows("From this morning", CROSS_DEVICE_MS));
const drawn = (u, title) => until(`${title} drawn`, async () => (await Promise.all(u.p.frames().map(f => f.evaluate(t => [...document.querySelectorAll(".cw-embed")].some(e => e.innerText.includes(t) && [...e.querySelectorAll("img")].some(i => i.naturalWidth > 100)), title).catch(() => false)))).some(Boolean) || null, CROSS_DEVICE_MS, { every: 1000 }).catch(() => false);
check("... and sees the picture", await drawn(B, "Morning over the hills"));
await B.shot("5-what-they-see");

// 3. ONLY HERS: said first; closed without a press, nothing changes; pressed, Bob alone is let in.
const about = title => A.ev(async t => { const [items, share] = await Promise.all(["items", "share"].map(n => app.require(n))); const it = (await items.feed({ yours: true }, { kinds: ["photo"], sort: "new", window: "all" })).find(i => i.title === t); return it && { ref: it.ref, people: await share.people(it.ref) }; }, title);
await sendTo(A, mine.own, "photo", "Bob");
got = await (await panel(A)).innerText();
check("only hers: that Bob couldn't open it is said, and the button says what it does", /Only you can see this photo: Bob couldn't open it\./.test(got) && /Let Bob see it, and send/.test(got), got);
await A.shot("6-only-you");
await A.shot("6-only-you-phone", true);
await A.press('.cw-send button[aria-label="Close"]');
got = await about("Our cabin");
check("closed: nobody was let in", got?.ref === mine.own && got.people === null, got);
await sendTo(A, mine.own, "photo", "Bob");
await A.press('.cw-send button[type="submit"]');
check("let in and sent", await A.shows("Sent to Bob", 180000), await A.text().then(t => t.slice(-400)));
await A.press('.cw-send button:has-text("Done")');
got = await until("moved", async () => { const x = await about("Our cabin"); return x?.people ? x : null; }, 60000).catch(() => about("Our cabin"));
check("Bob alone was let in, to look only", got?.people?.length === 2 && got.people.some(p => p.did === B.did && p.role === "viewer") && got.people.some(p => p.did === A.did && p.role === "owner"), got);
check("the page follows it", decodeURIComponent(await A.ev(() => location.hash)).includes(got?.ref), await A.ev(() => location.hash));
check("Bob sees the picture in the conversation", await drawn(B, "Our cabin"));

// 4. A SPACE's: Bob is not in it. Nothing is offered that would take it from its members.
await sendTo(A, mine.spaces, "photo", "Bob");
got = await (await panel(A)).innerText();
check("a space's: said, with no way to let him in here", /Only members of Hill walkers.* can see this photo: Bob couldn't open it/.test(got) && /change who sees it first/.test(got) && /Send anyway/.test(got) && !/Let Bob/.test(got), got);
await A.press('.cw-send button[aria-label="Choose someone else"]');
await A.press('.cw-send .to:has-text("Hill walkers")');
await A.find('.cw-send select[aria-label="Channel"]');
await until("checked", async () => ((await (await A.find('.cw-send button[type="submit"]')).innerText()) === "Send" ? true : null), 60000).catch(() => null);
got = await (await panel(A)).innerText();
check("to its own space's channel: nothing to say", !/couldn't open/.test(got), got);
await A.press('.cw-send button[type="submit"]');
check("sent to the channel", await A.shows("Sent to Hill walkers", 120000), await A.text().then(t => t.slice(-400)));
await A.press('.cw-send button:has-text("Open the conversation")');
check("the channel shows it", !!(await drawn(A, "Route for Sunday")));

// 5. THE PANEL: no Shared page for media; what is shared is still reached.
const side = async app => (await A.go(`#/${app}`), await A.p.waitForTimeout(2500), A.ev(a => (app.actions?.[`/${a}`] ?? []).map(e => e.label), app).catch(() => null));
for (const app of ["video", "audio", "image", "book"]) { got = await side(app); check(`${app}: no Shared in the panel`, Array.isArray(got) && got.includes("Saved") && !got.includes("Shared"), got); }
for (const app of ["docs", "note", "drive", "board"]) { got = await side(app); check(`${app}: Shared is there`, got?.includes("Shared"), got); }
await A.go("#/image/saved");
check("Saved names what was shared", await A.shows("Shared with chosen people (1)", 60000), await A.text().then(t => t.slice(-400)));
await A.shot("7-saved");
await A.press('a:has-text("Shared with chosen people")');
check("the old address still shows it", (await A.shows("Our cabin", 60000)) && (await A.ev(() => location.hash)) === "#/image/shared");

// 6. A VISITOR: the link is theirs to copy; sending asks them to log in.
await B.ev(async () => (await app.require("auth")).logout()).catch(() => {});
const V = await open(17692, "#/");
check("logged out", !(await V.ev(async () => await (await app.require("space")).me()).catch(() => null)));
await V.go(await page(A, mine.open, "photo"));
got = await menu(V);
check("a visitor has the same two", got.join("|") === "Copy link|Send in a message…", got);
await V.press('.cw-acts .sharing button:has-text("Send in a message")');
check("sending asks a visitor to log in", await V.shows("You need an account to do that", 30000));
console.log(fails.length ? `RESULT FAIL: ${fails.join("; ")}` : "RESULT PASS");
await b.close();
