// REQUESTS (`requests`, `request-page`): on three nodes, A (fx) asks for a film in the form, B (fy) sees it and asks too: two
// want it, whoever looks. A guest sees the most wanted first. B uploads it from the request, its details filled in: it is
// under "Now here" for everyone, no longer wanted, and A's bell says so. A says it is not it: wanted again, by one; then
// takes it back. Someone who asks for what is here is shown it first.
//   node k141-requests.mjs <fresh>          (SHOTS=<dir>: pictures, a computer's and a phone's)
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const SHOTS = process.env.SHOTS;
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : JSON.stringify(got)?.slice(0, 900)), ok || fails.push(what));
async function open(port, hash) {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 })).newPage();
  await traced(p, `${port}`, TRACE);
  p.on("pageerror", e => check(`no error on the page (${port})`, false, e.message));
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  return { p, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
}
// (The app's own frame, inside the page's: the one that has `sel`.)
const frameWith = async (u, sel) => {
  for (const f of u.p.frames()) if (await f.evaluate(sel => !!document.querySelector(sel), sel).catch(() => false)) return f;
  return null;
};
const words = async (u, sel) => (await Promise.all(u.p.frames().map(f => f.evaluate(sel => [...document.querySelectorAll(sel)].map(x => x.innerText).join("\n"), sel).catch(() => "")))).join("\n");
const go = (u, hash) => u.ev(h => { location.hash = h; }, hash);
const shows = async (u, hash, want, ms = CROSS_DEVICE_MS, sel = ".cw-req") => {
  if (hash) await go(u, hash);
  await new Promise(r => setTimeout(r, 700)); // (the page before it gone)
  for (const end = Date.now() + ms; ; await new Promise(r => setTimeout(r, 400))) {
    const t = await words(u, sel);
    if (want.every(w => (w instanceof RegExp ? w.test(t) : t.includes(w))) || Date.now() > end) return t;
  }
};
// (Rows as they stand: [how many, name, everything it says].)
const rows = async u => (await Promise.all(u.p.frames().map(f => f.evaluate(() => [...document.querySelectorAll(".cw-req .row")].map(r => [r.querySelector(".n b").innerText, r.querySelector(".what b").innerText, r.innerText])).catch(() => [])))).flat();
const rowOf = async (u, name) => (await rows(u)).find(r => r[1] === name);
const press = async (u, name, label) => {
  const f = await until(`"${label}" beside ${name}`, () => frameWith(u, ".cw-req .row"), 60000);
  await f.locator(".cw-req .row", { hasText: name }).locator("button, a", { hasText: label }).first().click({ timeout: 60000 });
};
const shot = async (u, name) => {
  if (!SHOTS) return;
  // (a guest is asked to log in some seconds after a page: closed, where it comes.)
  await u.f.locator(".auth-dialog button.close").first().click({ timeout: 6000 }).catch(() => {});
  await u.p.waitForTimeout(1200);
  await u.p.screenshot({ path: `${SHOTS}/${name}.png` });
  await u.p.setViewportSize({ width: 390, height: 844 });
  await u.p.waitForTimeout(1200);
  await u.p.screenshot({ path: `${SHOTS}/${name}-phone.png` });
  await u.p.setViewportSize({ width: 1280, height: 900 });
};
const [A, B, G] = await Promise.all([open(17691, "#/chat"), open(17692, "#/chat"), open(17693, "#/discover/book")]);
const out = async u => {
  if (!(await u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false))) return;
  await u.ev(async () => (await app.require("auth")).logout()).catch(() => {});
  await u.p.reload();
  await pageReady(u.p);
};
for (const u of [A, B, G]) await out(u);
[A.did, B.did] = await Promise.all([register(A, `${fresh}-a1`, { say }), register(B, `${fresh}-b2`, { say })]);

const T = SHOTS ? "" : ` ${fresh}`;
const [BOOK, OTHER, WRITER] = [`Salt and Paper${T}`, `The Quiet Mile${T}`, `Iris Lowe${T}`];
const LIST = "#/discover/book/requests";
const listed = u => until("listed", () => u.ev(async () => (await (await app.require("catalog")).run()) === 0), 120000, { every: 3000 }).catch(() => null);

// A ASKS, in the form.
let t = await shows(A, LIST, ["Make a request"]);
// (The page's head is drawn before its list is read — 12-28, 0.2.160: read between the two, it said neither.)
if (!(await rows(A)).length) t = await shows(A, null, ["Nothing is asked for yet"], 60000);
check("nothing asked for says so", (await rows(A)).length > 0 || t.includes("Nothing is asked for yet"), t);
await go(A, `${LIST}/ask`);
let f = await until("the form", () => frameWith(A, ".cw-req form"), 60000);
await f.locator(".cw-req button[type=submit]").first().click();
check("a request with no title is not sent", (await words(A, ".cw-req .said")).includes("title"), await words(A, ".cw-req"));
await f.fill('[name="title"]', BOOK);
await f.fill('[name="meta.author"]', WRITER);
await f.fill('[name="meta.year"]', "2018");
await f.fill('[name="body"]', "The first edition, if anyone has it.");
await shot(A, "form");
await f.locator(".cw-req button[type=submit]").first().click();
t = await shows(A, null, [BOOK, "You asked"], 120000);
check("asked: it is among one's own", t.includes(BOOK) && t.includes("You asked"), t);
await A.ev(async o => (await app.require("requests")).ask(o), { of: "book", title: OTHER, meta: { author: `Teo Marsh${T}` } });
await listed(A);
await go(A, "#/chat"); // (what is on the screen when it comes is no news)

// B, ON THE OTHER NODE, asks too.
t = await shows(B, LIST, [BOOK, OTHER]);
check("the other node sees what is asked for", t.includes(BOOK) && t.includes(OTHER) && t.includes("first edition"), t);
await press(B, BOOK, "I want this too");
await until("B's counted", async () => (await rowOf(B, BOOK))?.[0] === "2", 120000).catch(() => null);
check("one more asks: two want it", (await rowOf(B, BOOK))?.[0] === "2" && (await rowOf(B, BOOK))[2].includes("You asked"), await rows(B));
await listed(B);

// A GUEST: the most wanted first, both people counted; nothing to do but ask.
t = await shows(G, LIST, [/2\s+want it/]);
check("a guest sees the most wanted first", (await rows(G)).map(r => [r[0], r[1]]).filter(r => [BOOK, OTHER].includes(r[1])).join() === `2,${BOOK},1,${OTHER}`, await rows(G));
check("the list says what the number is", t.includes("not a vote"), t);
await shot(G, "wanted");

// B HAS IT: uploaded from the request.
await go(B, LIST);
await press(B, BOOK, "Upload it");
f = await until("the upload form", () => frameWith(B, ".cw-up input[type=file]"), 60000);
check("the upload says what it is for", (await words(B, ".cw-up")).includes(BOOK), await words(B, ".cw-up"));
const pdf = "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 440]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF";
await f.locator(".cw-up input[type=file]").first().setInputFiles({ name: "scan0001.pdf", mimeType: "application/pdf", buffer: Buffer.from(pdf) });
await f.waitForSelector('.cw-up [name="title"]', { timeout: 60000 });
await B.p.waitForTimeout(1500);
const filled = await f.evaluate(() => Object.fromEntries(["title", "meta.author", "meta.year"].map(n => [n, document.querySelector(`.cw-up [name="${n}"]`)?.value])));
check("its details are filled in", filled.title === BOOK && filled["meta.author"] === WRITER && filled["meta.year"] === "2018", filled);
await shot(B, "upload");
await f.locator(".cw-up button.go").click();
await until("uploaded", async () => (await frameWith(B, ".cw-up .job[data-state=done]")) !== null, 180000).catch(() => null);
check("uploaded", !!(await frameWith(B, ".cw-up .job[data-state=done]")), await words(B, ".cw-up"));
await listed(B);

t = await shows(G, `${LIST}/here`, [BOOK, "It is here"]);
check("a guest finds it under Now here, with a way to it", t.includes("It is here") && !!(await frameWith(G, '.cw-req .here a[href*="/p/did:craftec:"]')), t);
await shot(G, "here");
t = await shows(G, LIST, [OTHER]);
check("... and no longer among the most wanted", t.includes(OTHER) && !t.includes(BOOK), t);

// ASKING FOR WHAT IS HERE: shown it first.
await go(B, `${LIST}/ask`);
f = await until("the form", () => frameWith(B, ".cw-req form"), 60000);
await f.fill('[name="title"]', BOOK.toUpperCase());
await f.locator(".cw-req button[type=submit]").first().click();
t = await shows(B, null, ["here already"], 120000);
check("asked for what is here: shown it first", t.includes("here already") && t.includes("Ask anyway"), t);
await shot(B, "already");

// A IS TOLD, says it is not it, then takes it back.
await A.p.reload();
await pageReady(A.p);
const bell = () => A.ev(async () => (await app.require("activity")).recent().map(x => `${x.where}: ${x.text}`));
await until("the bell", async () => (await bell()).some(x => x.includes(BOOK)), 180000, { every: 3000 }).catch(() => null);
check("who asked is told", (await bell()).some(x => x.includes("is here now") && x.includes(BOOK)), await bell());
t = await shows(A, `${LIST}/mine`, ["Not what I asked for"]);
await shot(A, "yours");
await press(A, BOOK, "Not what I asked for");
await until("said", async () => !(await rowOf(A, BOOK))?.[2].includes("Not what I asked for"), 60000).catch(() => null);
t = await shows(A, LIST, [BOOK]);
check("not it for one: wanted again, by one", (await rowOf(A, BOOK))?.[0] === "1", await rows(A));
await shows(A, `${LIST}/mine`, [BOOK]);
await press(A, BOOK, "Got it");
await until("gone", async () => !(await rowOf(A, BOOK)), 60000).catch(() => null);
check("taken back: gone from one's own", !(await rowOf(A, BOOK)) && !!(await rowOf(A, OTHER)), await rows(A));
check("the bell is quiet again", !(await bell()).some(x => x.includes(BOOK)), await bell());

for (const app_ of ["audio", "video"]) {
  t = await shows(G, `#/discover/${app_}/requests`, ["Make a request"]);
  check(`${app_} has its own`, t.includes("Most wanted"), t);
}
say("RESULT", fails.length ? `FAIL ${fails.length}: ${fails.join("; ")}` : "PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
