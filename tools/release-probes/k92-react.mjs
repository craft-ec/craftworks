// #56 A REACTION IN A SPACE CHANNEL, on fx/fy: A (fx) and B (fy) are two accounts; A makes a space, B joins by A's
// code. A posts a message in the space's first channel; B reads it and reacts; A reads B's reaction on it; B takes it
// back; A reads it gone. (Reported broken before the 11-01 fixes — task #56.)   node k92-react.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { traced, traceDir, pageReady, until, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
let pageN = 0;
const [fresh, phase = "all"] = process.argv.slice(2);
// A PIN is the node's: each run its own (a PIN registered by an earlier run is taken).
const PIN = { a: `${fresh}1`, b: `${fresh}2`, c: `${fresh}3`, z: `${fresh}4` };
const site = port => `http://127.0.0.1:${port}/v1/contract/web/EckhKsQWCG6hSJqhRvxXqBEkFMBCm41YHTKnKRmMznpJ/?fresh=${fresh}`;
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const wait = ms => new Promise(r => setTimeout(r, ms));
const wants = new Map();
// (PER NODE: each node serves its own last copy of the site — 10-28, fx's update never reached fy or fz — so a page must
// run what ITS node serves, published there too.)
const wantV = port => { if (!wants.has(port)) wants.set(port, fetch(`http://127.0.0.1:${port}/v1/contract/web/EckhKsQWCG6hSJqhRvxXqBEkFMBCm41YHTKnKRmMznpJ/manifest.json`).then(r => r.arrayBuffer()).then(b => crypto.subtle.digest("SHA-256", b)).then(h => Buffer.from(h).toString("hex").slice(0, 12))); return wants.get(port); };
async function open(port, hash = "#/settings") {
  const ctx = await b.newContext();
  const p = await ctx.newPage();
  await traced(p, `${port}-${++pageN}`, TRACE);
  // (The node's permission prompt — Background, for wake-ups — allowed.)
  const allow = setInterval(() => p.evaluate(() => [...(document.getElementById("__freenet_perm_overlay")?.querySelectorAll("button") ?? [])].find(x => x.innerText.trim() === "Allow")?.click()).catch(() => {}), 2000);
  p.on("close", () => clearInterval(allow));
  await p.goto(site(port) + hash);
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  // THE VERSION JUST PUBLISHED, on every page (as the upgrade gate): fx's manifest's hash — a node serves the version
  // before until the new one's pieces arrive (10-28: fy ran an older groups package than fx in one run).
  const want = await wantV(port);
  for (let end = Date.now() + 300000; ; ) {
    const v = await fr()?.evaluate(() => app.siteV).catch(() => null);
    if (v === want) break;
    if (Date.now() > end) throw new Error(`the page on ${port} runs ${v ?? "nothing"}, not the version just published (${want})`);
    say(`  page on ${port} runs ${v ?? "nothing yet"}, waiting for ${want}`);
    await p.goto("about:blank");
    await p.goto(site(port) + hash);
    await pageReady(p);
  }
  return { ctx, p, port, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
}
async function register(u, pin, handle) {
  // LOGIN IS THE NODE'S: whoever is logged in there from before logs out first.
  // (LOGGED IN decided by auth, once it has started — 10-31, k86-mls: the button looked for before auth started missed a
  // session an earlier run left in a build registered again.)
  if ((await u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) || (await u.f.getByRole("button", { name: "Log out" }).count())) {
    await u.f.getByRole("button", { name: "Log out" }).first().click({ force: true });
    await until("logged out", () => u.ev(async () => !(await (await app.require("auth")).check.strict())), 60000).catch(() => null);
    await u.p.goto("about:blank");
    await u.p.goto(site(u.port) + "#/chat");
    await pageReady(u.p);
  }
  const dlg = u.f.locator(".auth-dialog");
  await dlg.locator("[data-tab=register]").click();
  await dlg.locator("[data-panel=register] input[name=pin]").fill(pin);
  await dlg.locator("[data-panel=register] input[name=again]").fill(pin);
  await dlg.locator('[data-panel=register] button:has-text("Next")').click();
  await dlg.locator("input[name=kept]").check({ timeout: 60000 }).catch(async e => { say("register: the words step did not show — the dialog says:", JSON.stringify((await dlg.innerText().catch(() => "?")).slice(0, 600))); throw e; });
  await dlg.locator('button:has-text("Create my account")').click();
  // Logged in (the account known), not a fixed wait: registration waits on the identity build up to 180 s.
  for (let i = 0; i < 48; i++) {
    await u.p.waitForTimeout(5000);
    if (await u.ev(async () => !!(await (await app.require("space")).account())).catch(() => false)) break;
  }
  // THE CARD WRITTEN, waited for (10-31: written before the account's tree placed this device, it was refused once
  // and the next step found "no card yet").
  await until("the card written", () => u.ev(async () => ((await (await app.require("directory")).publish()), true)).catch(e => (say(handle, "card publish:", e.message), null)), 180000).catch(e => say(handle, e.message));
  return u.ev(async () => (await (await app.require("space")).account()).id);
}
const epochOf = (u, id) => u.ev(async id => { const sp = (await (await app.require("space")).mine()).find(s => s.id === id); return sp ? (await (await app.require("keys")).group(sp).ready())?.epoch ?? null : null; }, id);
const admitRun = (u, id) => u.ev(async id => { const sp = (await (await app.require("space")).mine()).find(s => s.id === id); return (await app.require("conversation")).admit(sp); }, id);
const acceptRun = u => u.ev(async () => (await (await app.require("conversation")).accept()).map(s => s.id));

const step = async (what, p, ms = 180000) => { say("…", what); let t; try { return await Promise.race([p, new Promise((_, no) => (t = setTimeout(() => no(new Error(`STALLED at: ${what}`)), ms)))]); } finally { clearTimeout(t); } };
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, JSON.stringify(got)?.slice(0, 400)), ok || fails.push(what));
const A = await open(17691);
const aDid = await step("A registers on fx", register(A, PIN.a, "alice"), 300000);
const B = await open(17692);
const bT0 = Date.now();
const bDid = await step("B registers on fy", register(B, PIN.b, "bob"), 300000);
// MEASURED (G2c 3c/3d.4): when B's MEMBER reaches B's card as fx's node holds it — B's node writes it in the round that
// reads the card without it; read fresh from A's page every 3 s (8750b33: in 5 of 6 runs never). Said, not checked.
const memberOnFx = (async () => {
  for (let end = Date.now() + 300000; Date.now() < end; await wait(3000)) {
    const c = await A.ev(async did => { const x = await (await app.require("directory")).card(did, { fresh: true }); return x ? { beekem: !!x.beekem, seq: x.seq } : null; }, bDid).catch(() => null);
    if (c?.beekem) return say(`MEASURE B's member on its card, read on fx: ${((Date.now() - bT0) / 1000).toFixed(1)} s after B began registering (card seq ${c.seq})`);
  }
  say("MEASURE B's member on its card, read on fx: NOT within 300 s");
})();
const sid = await step("A makes a space", A.ev(async () => (await (await app.require("space")).create("server", "React space")).id), 120000).catch(e => say("space:", e.message));
const code = await A.ev(async id => { const sp = (await (await app.require("space")).mine()).find(s => s.id === id); return (await app.require("conversation")).createInvite(sp, { uses: 1 }); }, sid);
await step("B joins", B.ev(async c => (await app.require("conversation")).join(c), code), 180000).catch(e => say("join:", e.message));
// THE ROOM: the space's first channel, opened as Chat opens it (`conversation.channels` → `content.in`).
const room = (u, act) => u.ev(async ([id, act]) => {
  const sp = (await (await app.require("space")).mine()).find(x => x.id === id);
  if (!sp) return { ERR: "not in my spaces" };
  const chs = await (await app.require("conversation")).channels(sp);
  const ch = (await chs.list())[0];
  if (!ch) return { ERR: "no channel" };
  const r = await (await app.require("content")).in(ch);
  await r.settled;
  let out = null;
  if (act?.post) out = await r.post("message", act.post);
  if (act?.react) await r.react(act.react[0], act.react[1], act.react[2]);
  const items = r.list().map(x => ({ id: x.id, body: x.body, by: String(x.by).slice(12, 20) }));
  const reactions = r.reactions().map(x => ({ item: x.item, emoji: x.emoji, by: String(x.by).slice(12, 20) }));
  return { out, items, reactions };
}, [sid, act]).catch(e => ({ ERR: e.message }));
const until2 = async (what, u, ok, ms) => { let r = null; for (let end = Date.now() + ms; Date.now() < end; ) { r = await room(u); if (ok(r)) return r; await wait(5000); } return r; };
let bIn = null;
for (const end = Date.now() + CROSS_DEVICE_MS; Date.now() < end; ) { bIn = await room(B); if (!bIn?.ERR) break; await wait(10000); }
check("B opens the space's channel", !bIn?.ERR, bIn);
const posted = await step("A posts", room(A, { post: "react to this" }), 120000);
const msgId = posted?.out;
check("A's message is in the channel", !!msgId && posted.items.some(x => x.id === msgId), posted);
const bSees = await until2("B reads A's message", B, r => r?.items?.some(x => x.id === msgId), CROSS_DEVICE_MS);
check("B reads A's message", !!bSees?.items?.some(x => x.id === msgId), bSees);
const reacted = await step("B reacts", room(B, { react: [msgId, "👍", true] }), 120000);
check("B's reaction is on B's side", !!reacted?.reactions?.some(x => x.item === msgId && x.emoji === "👍" && x.by === bDid.slice(12, 20)), reacted);
const aSees = await until2("A reads B's reaction", A, r => r?.reactions?.some(x => x.item === msgId && x.emoji === "👍" && x.by === bDid.slice(12, 20)), CROSS_DEVICE_MS);
check("A reads B's reaction on its message", !!aSees?.reactions?.some(x => x.item === msgId && x.emoji === "👍" && x.by === bDid.slice(12, 20)), aSees);
await step("B takes it back", room(B, { react: [msgId, "👍", false] }), 120000);
const aGone = await until2("A reads it gone", A, r => r?.reactions && !r.reactions.some(x => x.item === msgId && x.by === bDid.slice(12, 20)), CROSS_DEVICE_MS);
check("A reads B's reaction gone", !!aGone?.reactions && !aGone.reactions.some(x => x.item === msgId && x.by === bDid.slice(12, 20)), aGone);
await memberOnFx;
say("RESULT", fails.length ? "FAIL " + fails.join("; ") : "PASS");
await b.close();
process.exit(0);
