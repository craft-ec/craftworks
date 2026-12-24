// k91 AN UNREGISTERED BUILD's ACCOUNTS (10-31): every login unregisters the archived earlier builds from its node (one
// node-wide wake-up budget, shared by every registered build — 10-30, fz: 41 builds starved the current one). An
// account only an unregistered build holds must still be LISTED by the login and LOG IN — its build registered again
// from the release's archive, its member handed over.
// On fz: X and Y registered on OLD (a build that lists its accounts); NEW published; X logs in — OLD retired, its
// accounts KEPT here, OLD unregistered; logged out, the login still lists Y (OLD's); Y logs in — OLD registered again,
// Y's member moved, OLD unregistered again.
//   OLD=<built tree> NEW=<built tree> node k91-parked.mjs <fresh>
import { execSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, pinSpray, pinOnListing } = await import(new URL("./trace.mjs", import.meta.url));
// (LATE_OLD=<ms>: OLD answers that late — k103-late-old-build runs this file so.)
const LATE = Number(process.env.LATE_OLD ?? 0);
const TRACE = traceDir(LATE ? new URL("k103-late-old-build.mjs", import.meta.url) : import.meta.url);
let pageN = 0;
const [fresh] = process.argv.slice(2);
const PIN = { x: `${fresh}1`, y: `${fresh}2` };
const site = port => `http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}`;
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const here = new URL(".", import.meta.url).pathname;
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, JSON.stringify(got)?.slice(0, 400)), ok || fails.push(what));
const step = async (what, p, ms = 180000) => { say("…", what); let t; try { return await Promise.race([p, new Promise((_, no) => (t = setTimeout(() => no(new Error(`STALLED at: ${what}`)), ms)))]); } finally { clearTimeout(t); } };
// THE BUILD JUST PUBLISHED (fx's manifest hash): every page runs it, or the run stops.
let target = null;
const manifestOf = port => execSync(`curl -sf -m 60 "http://127.0.0.1:${port}/v1/contract/web/${SITE}/manifest.json" | shasum -a 256 | cut -c1-12`, { encoding: "utf8" }).trim();
const pub = dir => {
  say("publish", dir.split("/").pop(), execSync(`bash ${here}publish-to.sh ${dir} 17691`, { encoding: "utf8" }).trim().replace(/\n/g, " | "));
  target = manifestOf(17691);
  say("  the build now:", target);
};
const AP = 17693;
let U = null;
// OLD's ANSWERS HELD BACK (LATE): once armed, each message to the page naming OLD's delegate waits until LATE ms after the
// first of them, as a node that runs that build's queue late.
const held = { key: null, from: 0, n: 0, armed: false };
const arm = () => Object.assign(held, { from: 0, n: 0, armed: true });
const bytesOf = b58 => {
  let n = 0n;
  for (const c of b58) n = n * 58n + BigInt("123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz".indexOf(c));
  return Buffer.from(n.toString(16).padStart(64, "0"), "hex");
};
const late = ws => {
  const node = ws.connectToServer();
  node.onMessage(m => {
    if (!held.armed || !held.key || !Buffer.from(m).includes(held.key)) return ws.send(m);
    held.from ||= Date.now();
    held.n += 1;
    setTimeout(() => ws.send(m), Math.max(0, held.from + LATE - Date.now()));
  });
};
async function page() {
  const ctx = await b.newContext();
  if (LATE) await ctx.routeWebSocket(/\/v1\/contract\/command/, late);
  const p = await ctx.newPage();
  await traced(p, `${AP}-${++pageN}`, TRACE);
  const allow = setInterval(() => p.evaluate(() => [...(document.getElementById("__freenet_perm_overlay")?.querySelectorAll("button") ?? [])].find(x => x.innerText.trim() === "Allow")?.click()).catch(() => {}), 2000);
  p.on("close", () => clearInterval(allow));
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  return { ctx, p, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg), fr };
}
// The page (re)loaded on the build just published — the node's copy, which follows fx by the network.
async function pinned(u, hash = "#/settings") {
  for (let end = Date.now() + 300000; ; ) {
    await (await u.p.context().newCDPSession(u.p)).send("Network.clearBrowserCache").catch(() => {});
    await u.p.goto("about:blank");
    await u.p.goto(site(AP) + hash);
    await pageReady(u.p);
    const v = await u.fr()?.evaluate(() => app.siteV).catch(() => null);
    if (v === target) return;
    if (Date.now() > end) throw new Error(`the page on ${AP} runs ${v ?? "nothing"}, not the build just published (${target})`);
    say(`  page runs ${v ?? "nothing yet"}, the node serves ${manifestOf(AP)}, waiting for ${target}`);
  }
}
async function logout(u) {
  if (!(await u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false))) return;
  // (The page restarts itself on a logout — its frame goes away under this evaluate: said, never a crash, as k86-reg.)
  await u.ev(async () => (await app.require("auth")).logout()).catch(e => say("logout:", e.message.slice(0, 80)));
  await until("logged out", () => u.ev(async () => !(await (await app.require("auth")).check.strict())), 60000).catch(() => null);
  await pinned(u);
}
async function register(u, pin) {
  await logout(u);
  // (The login dialog as k87-three opens it: from a page that asks for one.)
  await pinned(u, "#/chat");
  const dlg = u.f.locator(".auth-dialog");
  await dlg.locator("[data-tab=register]").click();
  await dlg.locator("[data-panel=register] input[name=pin]").fill(pin);
  await dlg.locator("[data-panel=register] input[name=again]").fill(pin);
  await dlg.locator('[data-panel=register] button:has-text("Next")').click();
  await dlg.locator("input[name=kept]").check({ timeout: 60000 }).catch(async e => { say("register: the words step did not show — the dialog says:", JSON.stringify((await dlg.innerText().catch(() => "?")).slice(0, 600))); throw e; });
  await dlg.locator('button:has-text("Create my account")').click();
  await until("registered", () => u.ev(async () => (await (await app.require("space")).account())?.id ?? null).catch(() => null), 240000);
  return u.ev(async () => (await (await app.require("space")).account()).id);
}
const accounts = u => u.ev(async () => (await (await app.require("auth")).accounts()).map(a => ({ did: a.did, prior: a.prior ? a.prior.slice(0, 12) : null })));
// Whether this node holds a build (`<key>:<code hash>`): its answer to a question that needs no PIN.
// (FROM freenet 0.2.177, #6821, UnregisterDelegate takes back this app's registration alone: the build's wake-ups end, its
// code stays and answers — gone from fz is asked only of an earlier one. Its binary: `FREENET_fz`, else `FREENET`.)
const version = execSync(`"${process.env.FREENET_fz || process.env.FREENET || "freenet"}" --version`, { encoding: "utf8" }).match(/(\d+)\.(\d+)\.(\d+)/).slice(1).map(Number);
const STAYS = version[0] > 0 || version[1] > 2 || (version[1] === 2 && version[2] >= 177);
// (There, the page's own lifecycle line, `RETIRED → UNREGISTERED`, once for each login so far: `times`.)
const taken = prior => readdirSync(TRACE).filter(f => /^17693-.*\.trace$/.test(f)).flatMap(f => readFileSync(`${TRACE}/${f}`, "utf8").split("\n")).filter(l => l.includes(`lifecycle build: ${prior.slice(0, 12)}: RETIRED → UNREGISTERED`)).length;
const unregistered = async (u, prior, times) => !!prior && (STAYS ? taken(prior) >= times : !(await holds(u, prior)));
const holds = (u, prior) => u.ev(async p => !(await (await app.require("auth")).identity.accountsFrom(p))?.missing, prior);
async function unlockAs(u, pin, did) {
  await logout(u);
  const r = await step("unlock", u.ev(async ([pin, did]) => (await app.require("auth")).unlock(pin, did).then(x => JSON.stringify(x).slice(0, 160), e => "ERR " + e.message), [pin, did]), 400000).catch(e => e.message);
  say("unlock:", r);
  await pinned(u);
  return until("logged in as the account chosen", () => u.ev(async () => (await (await app.require("space")).account())?.id ?? null).catch(() => null), 120000).catch(() => null);
}

// 1. OLD: X and Y registered on fz.
pub(process.env.OLD);
U = await page();
await pinned(U);
const X = await step("X registers on OLD", register(U, PIN.x), 300000);
const Y = await step("Y registers on OLD", register(U, PIN.y), 300000);
say("X", X?.slice(12, 20), "Y", Y?.slice(12, 20));
await logout(U);

// 2. NEW: both listed, each with the build holding it.
pub(process.env.NEW);
if (LATE) {
  // (OLD's delegate: the last line of its tree's identity history, written by its publish above.)
  held.key = bytesOf(readFileSync(`${process.env.OLD}/contracts/identity-history`, "utf8").trim().split("\n").at(-1).split(":")[0]);
  arm();
}
await pinned(U);
let before = await accounts(U);
if (LATE) {
  const lists = () => [X, Y].every(did => before.some(a => a.did === did && a.prior));
  const whole = await until("the login lists X and Y", async () => lists() || ((before = await accounts(U)), lists()), 180000, { every: 5000 }).catch(() => false);
  check("OLD's answers were held back", held.n > 0, held.n);
  check("the list completes though OLD answers late", !!whole, before);
  // Again, on a page that has not read the list yet: X logs in, named, while OLD is silent.
  arm();
  await pinned(U);
}
const xPrior = before.find(a => a.did === X)?.prior;
const yPrior = before.find(a => a.did === Y)?.prior;
check("NEW lists X and Y, each held by an earlier build", !!xPrior && !!yPrior, { before, xPrior, yPrior });
// (OLD in full, `<key>:<code hash>`: the earlier build NEW's history names.)
const OLD = yPrior ? await U.ev(p => app.identityPrior.find(x => x.startsWith(p)) ?? null, yPrior) : null;

// 3. X logs in: OLD retired, its accounts kept here, OLD unregistered.
check("X logs in on NEW", (await unlockAs(U, PIN.x, X)) === X, X);
// (Read on the NODE — the sweep ran on the page before the login reloaded it.)
const gone = await unregistered(U, OLD, 1);
check("OLD unregistered after X's login", gone, { gone, OLD: OLD?.slice(0, 12) });
const parked = await U.ev(async () => (await (await app.require("auth")).identity.parkedAccounts())?.parked ?? null);
check("OLD's accounts kept here (Y among them)", !!parked?.find(p => p.prior === OLD && p.accounts.includes(Y)), parked);

// 4. Logged out: the login still lists Y, with OLD.
await logout(U);
const after = await accounts(U);
check("logged out, the login still lists Y with its build", !!yPrior && after.find(a => a.did === Y)?.prior === yPrior, after);

// 5. Y logs in: OLD registered again, Y's member moved; OLD unregistered again.
check("Y logs in on NEW though its build was unregistered", (await unlockAs(U, PIN.y, Y)) === Y, Y);
const goneAgain = await unregistered(U, OLD, 2);
check("OLD unregistered again after Y's login", goneAgain, { gone: goneAgain, OLD: OLD?.slice(0, 12) });
const spray = await pinOnListing(TRACE, U.ev, 17693);
check("no PIN to a build naming other accounts (FOUNDATION B1)", spray.length === 0, spray.slice(0, 6));
say("RESULT", fails.length ? `FAIL ${fails.join("; ")}` : "PASS");
await b.close();
