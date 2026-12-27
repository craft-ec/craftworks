// A NEW ACCOUNT's FIRST PUBLIC POSTS ARE SEEN BY OTHERS (12-25: the page's "posts" and the node's "beekem" written to the
// public card as the same step, one lost, and everyone else was told "none", for good): on fx/fy/fz/fw at once, four new
// accounts register and each posts at once; the next node's person must see all three. ROUNDS (3) times: twelve accounts. And again at the
// end, on pages opened anew, once each account's node has written its card (`beekem`): a loss that comes after the first look.
//   node k118-first-post.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const fresh = process.argv[2] ?? String(Date.now()).slice(-6), ROUNDS = Number(process.env.ROUNDS ?? 3);
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
async function open(port) {
  const p = await (await b.newContext()).newPage();
  setInterval(() => p.evaluate(() => [...(document.getElementById("__freenet_perm_overlay")?.querySelectorAll("button") ?? [])].find(x => x.innerText.trim() === "Allow")?.click()).catch(() => {}), 2000).unref();
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  const u = { p, port, f: p.frameLocator("#app"), ev: (g, a) => fr().evaluate(g, a) };
  u.go = async h => { await p.goto("about:blank"); await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${Date.now()}${h}`); await pageReady(p); };
  await u.go("#/settings");
  return u;
}
const isIn = u => u.ev(async () => !!(await (await app.require("auth")).check.strict()));
async function out(u) {
  if (!(await isIn(u))) return;
  await u.f.getByRole("button", { name: "Log out", exact: true }).first().click({ force: true });
  await until("logged out", async () => !(await isIn(u)), 60000);
  await u.go("#/settings");
}
const us = await Promise.all([17691, 17692, 17693, 17694].map(open));
const lost = [], all = [];
let made = 0;
for (let r = 0; r < ROUNDS; r++) {
  await Promise.all(us.map(out));
  const refs = await Promise.all(us.map(async (u, i) => {
    await register(u, `${fresh}${r}${i}`, { say: () => {} });
    return u.ev(async () => { const items = await app.require("items"), o = []; for (const n of ["one", "two", "three"]) o.push(await items.submit({ title: n, body: `text ${n}`, kind: "post", audience: "public" })); return o; });
  }));
  await Promise.all(us.map(async (u, i) => {
    const mine = refs[(i + 1) % us.length], who = mine[0].slice(0, mine[0].lastIndexOf("/")), t = Date.now();
    let n = null;
    while (Date.now() - t < 45000 && n !== 3) {
      n = await u.ev(async who => (await (await app.require("items")).feed({ person: who }, { kinds: ["post"], sort: "new", window: "all" })).length, who).catch(e => e.message.slice(0, 120));
      if (n !== 3) await new Promise(x => setTimeout(x, 1000));
    }
    made += 1;
    all.push({ who, reader: i });
    say(n === 3 ? "PASS" : "FAIL", `round ${r}: ${u.port} sees the first posts of ${who.slice(12, 20)}`, JSON.stringify({ n, ms: Date.now() - t }));
    if (n !== 3) lost.push(who);
  }));
}
await Promise.all(us.map(u => u.go("#/settings")));
await Promise.all(all.map(async ({ who, reader }) => {
  const u = us[(reader + 1) % us.length], t = Date.now();
  let c = null, n = null;
  while (Date.now() - t < 200000 && !(c?.member && n === 3)) {
    c = await u.ev(async who => { const c = await (await app.require("directory")).card(who, { fresh: true }); return c && { member: !!c.beekem, rows: c.rowKeys }; }, who).catch(e => ({ err: e.message.slice(0, 120) }));
    n = c?.member ? await u.ev(async who => (await (await app.require("items")).feed({ person: who }, { kinds: ["post"], sort: "new", window: "all" })).length, who).catch(e => e.message.slice(0, 120)) : null;
    if (c?.member && n !== 3 && Date.now() - t > 45000) break;
    if (!(c?.member && n === 3)) await new Promise(x => setTimeout(x, 1000));
  }
  const ok = c?.member && n === 3;
  say(ok ? "PASS" : "FAIL", `at the end: ${u.port} sees the first posts of ${who.slice(12, 20)}`, JSON.stringify({ n, ...c, ms: Date.now() - t }));
  if (!ok && !lost.includes(who)) lost.push(who);
}));
say("RESULT", lost.length ? `FAIL ${lost.length} of ${made} new accounts' first posts not seen by others` : "PASS");
await b.close();
process.exit(lost.length ? 1 : 0);
