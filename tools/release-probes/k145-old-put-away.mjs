// K145 AN OLD LOGIN BUILD STARTED ONLY TO BE ASKED IS PUT AWAY (FOUNDATION B14; 12-27, the publishing node: one from
// October, registered by a visitor's login dialog, was still waking and writing hours later).
// On fy: four accounts on OLD, a build that cannot say whom it holds (before 10-30). MID (before the fix) is published
// and one logs in with its words; OLD is put away, a visitor's dialog starts it again and it runs on. Then NEW: the next
// dialog puts it away; a second asks nothing; the accounts only OLD holds still log in, by PIN — other pages
// listing the accounts at the same moment — and by words, and their rows read; OLD is put away after each, its files kept.
//   OLD=<built tree before 7411310a> MID=<built tree before the fix> NEW=<built tree> node k145-old-put-away.mjs <fresh>
//   HELD=1: instead, A logs in on NEW while MID's mark is still on OLD: held back 45 s on, put away ten minutes later
//   RACE=1: instead, X's move from OLD made slow (the node's every answer to its page 300 ms late) while other pages list
import { readFileSync, readdirSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, CROSS_DEVICE_MS, wordsForm, loginForm, askLogin } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url), { OLD, MID, NEW, HELD, RACE, PRIVATE_NODES: N } = process.env, here = new URL(".", import.meta.url).pathname;
const [fresh] = process.argv.slice(2), P = 17692;
const site = (port, h = "#/settings") => `http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${h}`;
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const wait = ms => new Promise(r => setTimeout(r, ms));
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, JSON.stringify(got)?.slice(0, 700) ?? ""), ok || fails.push(what), ok);
const step = async (what, p, ms = 240000) => { say("…", what); let t; try { return await Promise.race([p, new Promise((_, no) => (t = setTimeout(() => no(new Error(`STALLED at: ${what}`)), ms)))]); } finally { clearTimeout(t); } };
process.on("unhandledRejection", e => { say("RESULT FAIL", e?.message ?? e); process.exit(1); });
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const served = async port => Buffer.from(await crypto.subtle.digest("SHA-256", await (await fetch(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/manifest.json`)).arrayBuffer())).toString("hex").slice(0, 12);
let target;
async function publish(tree) { const was = await served(17691); say("publish", execFileSync("bash", [`${here}publish-to.sh`, tree, "17691"], { encoding: "utf8" }).trim().replace(/\n/g, " | ").slice(0, 200)); target = await until("the site moved on fx", async () => { const n = await served(17691).catch(() => was); return n !== was && n; }, 120000); say("site now", target); }
let n = 0;
async function open(port, h, late = 0) {
  const ctx = await b.newContext();
  if (late) await ctx.routeWebSocket(/\/v1\/contract\/command/, ws => ws.connectToServer().onMessage(m => void setTimeout(() => ws.send(m), late)));
  const p = await ctx.newPage();
  const my = ++n;
  await traced(p, `${port}-${my}`, TRACE);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  setInterval(() => p.evaluate(() => [...(document.getElementById("__freenet_perm_overlay")?.querySelectorAll("button") ?? [])].find(x => x.innerText.trim() === "Allow")?.click()).catch(() => {}), 1000).unref();
  await until(`${port} serves ${target}`, async () => (await served(port).catch(() => null)) === target, 300000, { every: 3000 });
  for (const end = Date.now() + 300000; ; ) {
    await p.goto("about:blank"); await p.goto(site(port, h)); await pageReady(p);
    if ((await fr()?.evaluate(() => app.siteV).catch(() => null)) === target) break;
    if (Date.now() > end) throw new Error(`the page on ${port} does not run ${target}`);
    await wait(3000);
  }
  return { p, n: my, port, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
}
const account = u => u.ev(async () => (await (await app.require("space")).account())?.id ?? null).catch(() => null);
async function register(u, pin) {
  let words = null;
  const seen = setInterval(async () => { const w = await u.f.locator("form.words-once .shown li").allTextContents().catch(() => []); if (w.length >= 12) words = w.join(" "); }, 200);
  const dlg = u.f.locator(".auth-dialog");
  await dlg.locator("[data-tab=register]").click({ timeout: 120000 });
  await dlg.locator("[data-panel=register] input[name=pin]").fill(pin);
  await dlg.locator("[data-panel=register] input[name=again]").fill(pin);
  await dlg.locator('[data-panel=register] button:has-text("Next")').click();
  await dlg.locator("input[name=kept]").check({ timeout: 60000 });
  await until("the words shown", async () => words, 20000);
  await dlg.locator('button:has-text("Create my account")').click();
  u.did = await until("registered", () => account(u), 300000);
  clearInterval(seen); u.words = words;
  await until("the card written", () => u.ev(async () => ((await (await app.require("directory")).publish()), true)).catch(() => null), 180000);
}
async function byWords(u, words, pin) {
  const dlg = u.f.locator(".auth-dialog"), form = dlg.locator("form.words");
  await wordsForm(dlg);
  await form.locator("textarea[name=words]").fill(words);
  await form.locator("input[name=pin]").fill(pin);
  await form.locator("input[name=again]").fill(pin);
  const go = form.locator("button[type=submit], button:not([type])").first();
  await go.click(); let again = 0;
  u.did = await until("logged in by the words", async () => {
    const did = await account(u);
    if (!did && /try again/.test(await form.innerText({ timeout: 1000 }).catch(() => "")) && (await go.isEnabled({ timeout: 1000 }).catch(() => false)) && again < 4) (say("try again", ++again), await go.click().catch(() => null), await wait(5000));
    return did;
  }, 380000, { every: 2000 });
}
const put = (u, sid, k) => u.ev(async ([id, k]) => {
  const S = await app.require("space"), sp = (await S.mine()).find(s => s.id === id), T = await app.require("storage");
  if (!sp) throw new Error("the space is not listed");
  const t = await T.table(S.tableOf(sp, "probe"), sp); await t.settled; await t.put(k, `v ${k}`); return true;
}, [sid, k]).catch(e => String(e.message).slice(0, 200));
const puts = async (u, sid, k) => { let s; await until(`${k} saved`, async () => (s = await put(u, sid, k)) === true, 240000, { every: 3000 }).catch(() => check(`${k} saved`, false, s)); };
const state = u => u.ev(async () => {
  const S = await app.require("space"), T = await app.require("storage"), M = await app.require("moderation"), mine = await S.mine(), out = {};
  for (const sp of mine.filter(s => s.kind === "server")) {
    const t = await T.table(S.tableOf(sp, "probe"), sp);
    await Promise.race([t.settled, new Promise(r => setTimeout(r, 8000))]);
    const members = await (await app.require("roles")).of(sp).then(r => (r.members?.() ?? r.list?.() ?? []).map(m => (m.did ?? m).slice(12, 20)).sort(), e => String(e.message)).catch(e => String(e));
    out[sp.name] = { rows: t.rows().filter(r => r.value).map(r => r.key).sort(), members };
  }
  return out;
}).catch(e => ({ error: String(e.message).slice(0, 200) }));

let key = null;
// OLD's OWN FILES on the node (freenet's secrets store): the names, and how many were written since `t`. (It counts its
// wake-ups in one, so a build that runs writes each minute: said the same on every freenet — from 0.2.177 an
// unregistered build still answers, only its wake-ups end.)
const dir = () => execFileSync("bash", ["-c", `find ${N}/fy/data -type d -name '${key}*' -path '*secret*' | head -1`], { encoding: "utf8" }).trim();
const files = (t = 0) => { const names = [], late = []; const walk = d => { for (const e of readdirSync(d, { withFileTypes: true })) { const f = `${d}/${e.name}`; if (e.name === ".snapshots") continue; if (e.isDirectory()) walk(f); else { names.push(f); if (statSync(f).mtimeMs > t) late.push(f); } } }; walk(dir()); return { names, late: late.length }; };
const runs = async (ms = 150000) => { const t = Date.now(); await wait(ms); return files(t).late; };
const lines = (n, re) => readFileSync(`${TRACE}/${P}-${n}.trace`, "utf8").split("\n").filter(l => l.includes(key.slice(0, 12)) && re.test(l));
const started = n => lines(n, /registered again: registered/).length, away = n => lines(n, /unregistered: yes/).length;
const logout = async u => { await u.ev(async () => (await app.require("auth")).logout()).catch(() => null); await wait(8000); await u.p.close(); };
async function dialog(ms = 12000) { const v = await open(P, "#/chat"), k = v.n; await askLogin(v); await wait(ms); await v.p.close(); return k; }
const other = (u, pin) => loginForm(u, pin, () => "", { say });

await publish(OLD);
key = readFileSync(`${OLD}/contracts/identity-history`, "utf8").trim().split("\n").at(-1).split(":")[0];
const who = {};
for (const [i, name] of (HELD ? ["A"] : RACE ? ["A", "X"] : ["A", "X", "Y", "Z"]).entries()) {
  const u = await open(P);
  await step(`${name} registers on OLD`, register(u, `${fresh}${i}`), 500000);
  const sid = await u.ev(async name => (await (await app.require("space")).create("server", name)).id, `of-${name}`);
  await puts(u, sid, `row-${name}`);
  who[name] = { did: u.did, words: u.words, pin: `${fresh}${i}`, sid };
  await wait(20000); await logout(u);
}
const own = (u, name) => until(`${name}'s row`, async () => (await state(u))[`of-${name}`]?.rows.includes(`row-${name}`), CROSS_DEVICE_MS, { every: 3000 }).then(() => true, () => false);

await publish(MID);
let u = await open(P);
await step("A logs in on MID with its words", byWords(u, who.A.words, who.A.pin), 500000);
await wait(100000); await logout(u);
u = await open(P); if (await account(u)) await logout(u); else await u.p.close();
if (!RACE) await dialog();
const marked = Date.now();
// (FROM freenet 0.2.177 an unregistered build still answers: no dialog registers it again, so none leaves it running.)
const version = execFileSync(process.env.FREENET_fy || process.env.FREENET || "freenet", ["--version"], { encoding: "utf8" }).match(/(\d+)\.(\d+)\.(\d+)/).slice(1).map(Number);
const STAYS = version[0] > 0 || version[1] > 2 || version[2] >= 177;
if (!RACE) check(`control: MID's dialog ${STAYS ? "starts nothing" : "leaves OLD running, nobody logged in"}`, (await runs()) > 0 === !STAYS);

await publish(NEW);
const had = files().names;
const done = () => (say("RESULT", fails.length ? `FAIL ${fails.join("; ")}` : "PASS"), process.exit(fails.length ? 1 : 0));
if (HELD) {
  await dialog();   // (a login's page marks nothing now: the mark there is MID's)
  u = await open(P);
  const a = await loginForm(u, who.A.pin, (_, l) => (l.includes(who.A.did) ? who.A.did : ""), { say });
  check("A logs in on NEW", a.did === who.A.did, a);
  await wait(90000);
  check("held back by the mark, 45 s after the login", lines(u.n, /a login on this node is using it/).length > 0 && away(u.n) === 0);
  const t = Date.now();
  check("put away at the housekeeping's next run", await until("put away", async () => away(u.n) > 0, 25 * 60000, { every: 10000 }).then(() => Math.round((Date.now() - t) / 1000), () => false));
  check("it runs no more", (await runs()) === 0);
  check("its files are all there", had.every(f => files().names.includes(f)));
  check("A's row reads", await own(u, "A"), await state(u));
  done();
}
if (RACE) {
  // (MID's page, logged out, listed the accounts too: its mark must be over, or it is what holds OLD there.)
  if (!STAYS) await wait(Math.max(0, marked + 12 * 60000 - Date.now()));
  const f = await dialog();
  if (!STAYS) check("asked once and put away", away(f) === 1, { started: started(f), away: away(f) });
  u = await open(P, "#/settings", 300);
  await askLogin(u);
  let moving = true;
  const pages = [];
  const listing = (async () => { while (moving) { pages.push(open(P, "#/chat").then(async v => (await v.ev(async () => (await (await app.require("auth")).accounts()).length).catch(() => null), await wait(1500), await v.p.close(), v.n))); await wait(1200); } })();
  const x = await step("X logs in by its PIN, slowly, other pages listing", other(u, who.X.pin), 700000);
  moving = false; await listing;
  // (While X's page works on it: from its first ask there to its own putting away. Before and after, others may.)
  const at = l => l.slice(0, 12), from = at(lines(u.n, /asked for the member: handed/)[0] ?? "99"), to = at(lines(u.n, /unregistered: yes/).at(-1) ?? "99");
  const during = (i, re) => lines(i, re).filter(l => at(l) > from && at(l) < to).length;
  const ns = await Promise.all(pages), held = ns.filter(i => during(i, /a login on this node is using it/)).length, went = ns.filter(i => during(i, /unregistered: yes/)).length;
  check("X logged in", x.did === who.X.did, x);
  check("other pages found OLD there in the middle of the move, and left it", held > 2 && !went, { pages: ns.length, from, to, held, went });
  check("X's row reads", await own(u, "X"), await state(u));
  check("its files are all there", had.every(f => files().names.includes(f)));
  done();
}
let k;
if (!STAYS) {
  // (MID's list marked it in use, as a login does: for ten wake-ups nobody may put it away.)
  k = await dialog();
  check("NEW's dialog leaves one a login's mark is on", away(k) === 0);
  await wait(Math.max(0, marked + 12 * 60000 - Date.now()));
}
k = await dialog();
check("NEW's dialog puts away the one already running", away(k) === 1, { started: started(k), away: away(k) });
check("it runs no more", (await runs()) === 0);
k = await dialog();
check("the next dialog starts it no more", started(k) === 0, { started: started(k), away: away(k) });
check("its files are all there", had.every(f => files().names.includes(f)), { had: had.length, now: files().names.length });

// X, ONLY ON OLD, BY ITS PIN — visitors' pages opening beside it, each listing the accounts, a third of a second apart.
u = await open(P); let nU = u.n;
await askLogin(u);
const beside = Promise.all(Array.from({ length: 8 }, async (_, i) => {
  await wait(i * 350);
  const v = await open(P, "#/chat");
  const all = await v.ev(async () => (await (await app.require("auth")).accounts()).length).catch(e => String(e.message).slice(0, 80));
  await wait(3000); await v.p.close();
  return all;
}));
let r = await step("X logs in by its PIN, eight pages listing beside it", other(u, who.X.pin), 700000);
check("X logged in", r.did === who.X.did, { ...r, beside: await beside });
check("X's row reads", await own(u, "X"), await state(u));
// ITS PAGE LEFT OPEN: OLD goes at the housekeeping's next run, the login's mark lapsed.
check("OLD put away with X's page open", await until("put away", async () => away(nU) > 0, 25 * 60000, { every: 10000 }).then(() => true, () => false));
check("it runs no more after X's login", (await runs()) === 0);
await logout(u);

// Y BY ITS WORDS, Z BY ITS PIN once OLD was put away again and again.
u = await open(P); nU = u.n;
await step("Y logs in with its words", byWords(u, who.Y.words, `${fresh}8`), 500000);
check("Y, by its words", u.did === who.Y.did); check("Y's row reads", await own(u, "Y"), await state(u));
await logout(u); await dialog();
u = await open(P);
r = await step("Z logs in by its PIN", other(u, who.Z.pin), 700000);
check("Z logged in", r.did === who.Z.did, r); check("Z's row reads", await own(u, "Z"), await state(u));
await logout(u);
// A PLAIN LOGIN of an account this build holds: OLD not started for it, nor left running.
u = await open(P); nU = u.n;
r = await loginForm(u, who.X.pin, (_, l) => (l.includes(who.X.did) ? who.X.did : ""), { say });
check("X logs in again, listed", r.did === who.X.did && r.listed > 0, r);
check("OLD not started for it", started(nU) === 0);
check("its files are all there at the end", had.every(f => files().names.includes(f)), { had: had.length, now: files().names.length });
done();
