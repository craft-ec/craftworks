// AUDIO's HOME IS MADE FROM MANY PLACES (`items.front`; onlyabrak, 12-25: "if media feed follow just a time feed for 20
// latest item, it will not cover most bags"), on two nodes: A (fx) has two quiet spaces and then a busy one with more songs
// than a row holds; B (fy), whom A follows, makes public ones. Each place is on A's "New", the busy one never first six in a row; each busy
// place has its own row. A page opened afresh shows them before the places are read. One deleted, and one just made,
// show as they are. B and a guest see what is public, never A's spaces' or private ones.
//   node k117-many-places.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : JSON.stringify(got)?.slice(0, 900)), ok || fails.push(what));
let pageN = 0;
async function open(port, hash, ctx = null) {
  ctx ??= await b.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage();
  await traced(p, `${port}-${++pageN}`, TRACE);
  p.on("pageerror", e => check(`no error on the page (${port})`, false, e.message));
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  return { ctx, p, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
}
// Home's rows: { title: [its cards' names] }.
const rows = async u => Object.fromEntries((await Promise.all(u.p.frames().map(f => f.evaluate(() => [...document.querySelectorAll(".cw-lib .part")].map(s => [s.querySelector("h2")?.innerText ?? "", [...s.querySelectorAll(".tile > b, .word > b")].map(x => x.innerText)])).catch(() => [])))).flat());
const go = (u, h) => u.ev(h => { location.hash = h; }, h);
const home = async (u, what, ok, ms = 30000) => {
  let got = null;
  await until(what, async () => ok((got = await rows(u))), ms).catch(() => null);
  check(what, !!got && ok(got), got);
  return got ?? {};
};

const [A, B] = await Promise.all([open(17691, "#/chat"), open(17692, "#/chat")]);
for (const u of [A, B])
  if (await u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) {
    await u.ev(async () => (await app.require("auth")).logout()).catch(() => {});
    await u.p.reload();
    await pageReady(u.p);
  }
A.did = await register(A, `${fresh}-a7`, { say });
B.did = await register(B, `${fresh}-b7`, { say });
const make = (u, title, o = {}) => until(`${title} made`, () => u.ev(async ([title, o]) => {
  const [items, files] = await Promise.all(["items", "files"].map(n => app.require(n)));
  const audience = o.audience ?? (o.board ? "members" : "public");
  const f = await files.put(new File([title], `${title}.bin`, { type: "audio/mp4" }), { public: audience === "public", app: "drive", inline: true });
  return items.submit({ kind: "music", title, body: "", files: [f], audience, board: o.board ?? null, meta: { artist: o.artist ?? title } });
}, [title, o]).catch(e => (say(title, e.message.split("\n")[0].slice(0, 200)), null)), 120000, { every: 3000 });
const space = name => until(name, () => A.ev(async name => {
  const [space, roles] = await Promise.all(["space", "roles"].map(n => app.require(n)));
  const sp = (await space.mine()).find(s => s.name === name) ?? (await space.create("server", name));
  const r = await roles.of(sp);
  await r.settled;
  await r.enable("audio", true);
  return sp.id;
}, name).catch(e => (say(e.message.split("\n")[0].slice(0, 200)), null)), 120000, { every: 3000 });

await make(B, "Public one");
await make(B, "Public two");
await A.ev(async did => (await (await app.require("edge")).people()).set("follow", did, true), B.did);
const quiet = await space("Quiet room");
const quietRef = await make(A, "Quiet song", { board: quiet });
await make(A, "Small song", { board: await space("Small room") });
await make(A, "Secret song", { audience: "private" });
const busy = await space("Busy room");
for (let i = 1; i <= 24; i += 4) await Promise.all([0, 1, 2, 3].map(j => make(A, `Busy ${i + j}`, { board: busy, artist: "Busy" })));
say("made");

const EACH = ["Quiet song", "Small song", "Secret song", "Public two", "Public one"];
const covers = (r, want = EACH) => want.every(x => r.New?.includes(x));
await go(A, "#/discover/audio");
let r = await home(A, "every place is on New, beside a busier one", r => covers(r) && r.New.some(x => x.startsWith("Busy")), CROSS_DEVICE_MS);
check("each place's newest stands first, one of the busy one", r.New?.slice(0, 4).filter(x => x.startsWith("Busy")).length === 1, r.New);
check("the busy space has a row of its own, a few of its newest", r["Busy room"]?.length === 12 && r["Busy room"][0] === "Busy 24", r["Busy room"]);
check("the quiet ones share one", ["Quiet song", "Small song"].every(x => r["More from your spaces"]?.includes(x)), r);
check("whom A follows has a row", ["Public one", "Public two"].every(x => r["From people you follow"]?.includes(x)), r);

// KEPT, and shown at once by a page opened afresh.
await until("Home kept", () => A.ev(async () => (await (await app.require("yours")).front.last(["music"])).length >= 20), 90000, { every: 2000 }).catch(() => null);
const A2 = await open(17691, "#/settings", A.ctx);
const kept = await A2.ev(async () => (await (await app.require("yours")).front.last(["music"])).map(x => x.title));
check("what Home was made of is kept, some of each place", EACH.every(x => kept.includes(x)), kept);
await A2.p.close();
// REMOVED, and MADE, while Home is open.
await A.ev(async ref => (await app.require("items")).remove(ref), quietRef);
await home(A, "one deleted leaves", r => covers(r, EACH.slice(1)) && !JSON.stringify(r).includes("Quiet song"), 60000);
await make(A, "Just made", { board: quiet });
await home(A, "one just made shows", r => r.New?.includes("Just made"), 60000);

// B, AND A GUEST: what is public, and nothing else.
const hidden = ["Quiet song", "Small song", "Secret song", "Just made", "Busy"];
for (const who of ["B", "a guest"]) {
  if (who === "a guest") {
    await B.ev(async () => (await app.require("auth")).logout()).catch(() => {});
    await B.p.goto("about:blank");
    await B.p.goto(`http://127.0.0.1:17692/v1/contract/web/${SITE}/?fresh=${fresh}g#/discover/audio`);
    await pageReady(B.p);
  } else await go(B, "#/discover/audio");
  const r = await home(B, `${who} sees what is public`, r => ["Public one", "Public two"].every(x => r.New?.includes(x)), 60000);
  await new Promise(r => setTimeout(r, 5000));
  const all = JSON.stringify([r, await rows(B)]);
  check(`${who} sees nothing of A's spaces or private ones`, !hidden.some(x => all.includes(x)), all);
}
console.log(fails.length ? `RESULT FAIL: ${fails.join("; ")}` : "RESULT PASS");
await b.close();
