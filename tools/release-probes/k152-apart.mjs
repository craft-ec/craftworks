// PEOPLE ONE FOLLOWS AND STRANGERS, APART: Aina's post, answered and voted on by three strangers and by Ben.
// Vera (the other node) follows Ben: his comment stands before the strangers', more voted though theirs are, under a line of
// their own that folds them; his vote is told beside the number, which counts everybody; what he asks for in Books comes
// before what more strangers want. Someone who follows nobody (Ben) and a visitor see one list, as ever.
//   node k152-apart.mjs <fresh>        (SHOTS=<dir>: pictures; fresh nodes)
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const SHOTS = process.env.SHOTS;
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : JSON.stringify(got)?.slice(0, 700)), ok || fails.push(what));
async function open(port, hash) {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 })).newPage();
  await traced(p, `${port}-${hash.replace(/\W+/g, "")}`, TRACE);
  p.on("pageerror", e => check(`no error on the page (${port})`, false, e.message));
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  const u = { p, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
  u.go = async h => (await u.ev(h => { location.hash = h; }, h), await p.waitForTimeout(900));
  u.all = async fn => (await Promise.all(p.frames().map(f => f.evaluate(fn).catch(() => [])))).flat();
  u.click = async sel => { for (const x of p.frames()) if (await x.locator(sel).first().isVisible().catch(() => false)) return x.locator(sel).first().click(); throw new Error(`not there: ${sel}`); };
  u.shot = async name => {
    if (!SHOTS) return;
    await p.waitForTimeout(1000);
    await p.screenshot({ path: `${SHOTS}/${name}.png` });
    await p.setViewportSize({ width: 390, height: 844 });
    await p.waitForTimeout(1000);
    await p.screenshot({ path: `${SHOTS}/${name}-phone.png` });
    await p.setViewportSize({ width: 1280, height: 900 });
  };
  return u;
}
// (What a thread shows, top to bottom: each top comment's words, the line between, folded or not.)
const thread = u => u.all(() => [...document.querySelectorAll(".cw-cm > .tree > *")].flatMap(e => (e.matches(".far") ? [`— ${e.innerText}`] : e.matches(".tree") ? (e.hidden ? [] : [...e.children].map(c => c.querySelector(".text")?.innerText.trim())) : [e.querySelector(".text")?.innerText.trim() ?? e.innerText.trim()])));
const until_ = (what, read, ok, ms = 90000) => { let x; return until(what, async () => ok((x = await read())), ms).then(() => x, () => x); };

let last = null;
const as = async (name, does) => {
  const u = last ?? (last = await open(17691, "#/chat"));
  if (await u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) {
    await u.ev(async () => (await app.require("auth")).logout()).catch(() => {});
    await u.p.reload();
    await pageReady(u.p);
  }
  const did = await register(u, `${fresh}${name.length}${name.charCodeAt(0)}${name.charCodeAt(1)}`, { say, called: name, ms: 60000 });
  await does(u);
  say(name, "done");
  return did;
};
const says = (u, ref, text, { up = [], asks = [] } = {}) => u.ev(async ([ref, text, up, asks]) => {
  const items = await app.require("items");
  await items.vote(ref, 1);
  await items.comment(ref, ref, text);
  for (const t of up) { const c = (await items.thread(ref)).find(c => c.body === t); if (c) await items.vote(c.ref, 1, ref); }
  for (const [title, author] of asks) await (await app.require("requests")).ask({ of: "book", title, meta: { author } });
  if (asks.length) await (await app.require("catalog")).run();
}, [ref, text, up, asks]);

const V = await open(17693, "#/chat");
V.did = await register(V, `${fresh}777`, { say, called: "Vera", ms: 60000 });
let ref = null;
await as("Aina", async u => { ref = await u.ev(async () => (await app.require("items")).submit({ kind: "post", title: "Which bread for a first try?", body: "I have flour, salt and a pot. What should I bake?", audience: "public" })); });
const [DAN, ELI, FAY, BEN] = ["Buy my course on bread, link in my profile!", "Sourdough, always sourdough.", "Any of them. Flour is flour.", "Start with a no-knead loaf: it is hard to get wrong, and you have all you need."];
const HOT = ["Salt and Paper", "Iris Lowe"];
await as("Dan", u => says(u, ref, DAN, { asks: [HOT] }));
await as("Eli", u => says(u, ref, ELI, { up: [DAN], asks: [HOT] }));
await as("Fay", u => says(u, ref, FAY, { up: [DAN, ELI], asks: [HOT] }));
let benPage = null;
const ben = await as("Ben", async u => { await says(u, ref, BEN, { asks: [["The Quiet Mile", "Teo Marsh"]] }); benPage = u; });

const PAGE = `#/discover/board/p/${ref}`;
await V.go(PAGE);
let t = await until_("all four comments", () => thread(V), x => x.length === 4);
check("following nobody: one list, the most voted first", t.length === 4 && t[0] === DAN && !t.some(x => x?.startsWith("—")), t);
await V.shot("comments-following-nobody");

await V.ev(async did => (await (await app.require("edge")).people()).set("follow", did, true), ben);
await V.go("#/chat");
await V.go(PAGE);
t = await until_("apart", () => thread(V), x => x.length === 5);
check("following Ben: his first, then the line, then the strangers'", t[0] === BEN && t[1]?.includes("From people you don't follow · 3") && t[2] === DAN && t.length === 5, t);
const near = await until_("Ben's vote", () => V.all(() => [...document.querySelectorAll(".cw-votes")].slice(0, 1).map(e => [e.querySelector(".n").innerText, e.querySelector(".near")?.title ?? null])), x => x[0]?.[1], 60000);
check("the number counts everyone; beside it, those one follows", near[0]?.[0] === "4" && near[0]?.[1] === "1 up from people you follow", near);
await V.shot("comments");
// BY ITS LINK, first thing on a page: the same two numbers, as they come.
const direct = await V.p.context().newPage();
await direct.goto(`http://127.0.0.1:17693/v1/contract/web/${SITE}/?fresh=${fresh}${PAGE}`);
const row = async () => (await Promise.all(direct.frames().map(f => f.evaluate(() => [...document.querySelectorAll(".cw-votes")].slice(0, 1).map(e => [e.querySelector(".n").innerText, e.querySelector(".near")?.title ?? null, e.querySelectorAll(".near").length])).catch(() => [])))).flat()[0];
const byLink = await until_("the votes by its link", row, x => x?.[0] === "4" && x[1], 20000);
check("by its link: the same numbers", byLink?.[0] === "4" && byLink[1] === "1 up from people you follow" && byLink[2] === 1, byLink);
await direct.close();
// ON A PHONE (touch, so its buttons are larger): the row under a post on one line, the ⋯ always on its first.
const phone = await V.p.context().newPage();
const cdp = await V.p.context().newCDPSession(phone);
const sized = width => phone.setViewportSize({ width, height: 844 });
await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
await sized(390);
await phone.goto(`http://127.0.0.1:17693/v1/contract/web/${SITE}/?fresh=${fresh}#/discover/board`);
await pageReady(phone);
// (Opened from the list, its votes read by then: a post opened by its link draws them once, as far as they have come.)
await until("the votes on the phone's list", async () => (await Promise.all(phone.frames().map(f => f.locator(".cw-votes .near").count().catch(() => 0)))).some(Boolean), 30000).catch(() => null);
await phone.frames().find(x => x !== phone.mainFrame() && x.url() !== "about:srcdoc").evaluate(h => { location.hash = h; }, PAGE);
const line = async () => (await Promise.all(phone.frames().map(f => f.evaluate(() => [...document.querySelectorAll(".cw-acts")].filter(e => e.querySelector(".near") && e.querySelector(".cw-more")).slice(0, 1).map(e => { const mid = x => { const r = x.getBoundingClientRect(); return r.top + r.height / 2; }; const at = mid(e.querySelector(".cw-votes")); return { coarse: matchMedia("(pointer: coarse)").matches, off: [...e.children].filter(x => x.getBoundingClientRect().height && Math.abs(mid(x) - at) > 12).map(x => x.className || x.title), dots: Math.abs(mid(e.querySelector(".cw-more")) - at), out: e.scrollWidth - e.clientWidth }; })).catch(() => [])))).flat()[0];
for (const width of [430, 390, 360]) {
  await sized(width);
  await phone.waitForTimeout(500);
  const x = await until_("the row on a phone", line, x => x?.coarse, 20000);
  check(`a phone ${width} wide: one line, the ⋯ on it`, x && x.coarse && x.dots < 8 && !x.off.length && x.out <= 0, x);
  if (SHOTS) await phone.screenshot({ path: `${SHOTS}/comments-touch-${width}.png` });
}
await V.click(".cw-cm .far");
t = await thread(V);
check("the strangers' folded by a press", t.length === 2 && t[0] === BEN && t[1].endsWith("show"), t);
await V.shot("comments-folded");

await V.go("#/discover/board");
const card = await until_("the vote on its card", () => V.all(() => [...document.querySelectorAll(".cw-votes .near")].map(e => e.title)), x => x.length > 0, 60000);
check("on its card too", card.length > 0, card);
await V.shot("board");

await V.go("#/discover/book/requests");
const rows = () => V.all(() => [...document.querySelectorAll(".cw-req .rows > *")].map(e => (e.matches("h2") ? `— ${e.innerText}` : e.querySelector(".what b")?.innerText)).filter(Boolean));
t = await until_("the requests apart", rows, x => x.length === 4);
check("what those one follows ask for first, though more want the other", t.join("|") === "— Wanted by people you follow|The Quiet Mile|— Wanted by others|Salt and Paper", t);
const who = await V.all(() => [...document.querySelectorAll(".cw-req .near")].map(e => e.innerText));
check("by name", who.length === 1 && /Ben/.test(who[0]) && /asks$/.test(who[0]), who);
await V.shot("requests");

await benPage.go(PAGE);
t = await until_("Ben's page", () => thread(benPage), x => x.length === 4);
check("Ben, who follows nobody: one list", t.length === 4 && !t.some(x => x?.startsWith("—")), t);
say("RESULT", fails.length ? `FAIL ${fails.join("; ")}` : "PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
