// k93 THE MEMBER FROM THE NEWEST BUILD HOLDING IT (FOUNDATION B1, B8, B9 — 11-06, v458, the owner's first login): a
// login that did not NAME its account took the member from an older build that could not say whom it held, and the
// sweep unregistered the newer build that held the account's member. Every login here is made on the FORM, as a person
// makes it (`loginForm`): the account the form preselects, or the one picked on its list — never a record (the page
// has no store: B7).
// Three identity builds on one node, the owner's history in small: X registered on OLDEST (a build that cannot say whom
// it holds — the owner's retired AD1L…), moved to MID by a login there (the build before the release — the owner's
// v457 gZHr…, which lists X) and a row written on MID; NEW published (the release, its own identity build); X logs in
// with its PIN, the form naming X (its default, or X picked on the list). The member must come from MID, MID must not
// be swept before it is retired, the row written on MID must read, and no PIN may go to a build listing other accounts
// (B1).
//   OLDEST=<built tree, cannot say> MID=<built tree, lists> NEW=<built tree under test> node k93-newest-member.mjs <fresh>
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, pinOnListing, register: registerOn, loginForm } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
let pageN = 0;
const [fresh] = process.argv.slice(2);
// (6 or more, whatever the run id: a shorter PIN never leaves the form.)
const PIN = `${fresh}-k93-7`;
const AP = Number(process.env.K93_PORT ?? 17694);
const site = port => `http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}`;
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const here = new URL(".", import.meta.url).pathname;
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, JSON.stringify(got)?.slice(0, 400)), ok || fails.push(what));
const step = async (what, p, ms = 180000) => { say("…", what); let t; try { return await Promise.race([p, new Promise((_, no) => (t = setTimeout(() => no(new Error(`STALLED at: ${what}`)), ms)))]); } finally { clearTimeout(t); } };
// THE BUILD JUST PUBLISHED (fx's manifest): its hash every page must run, and its identity build (`<key>:<code hash>`).
let target = null;
const manifest = port => JSON.parse(execSync(`curl -sf -m 60 "http://127.0.0.1:${port}/v1/contract/web/${SITE}/manifest.json"`, { encoding: "utf8" }));
const manifestOf = port => execSync(`curl -sf -m 60 "http://127.0.0.1:${port}/v1/contract/web/${SITE}/manifest.json" | shasum -a 256 | cut -c1-12`, { encoding: "utf8" }).trim();
// (The node serves the site before for some seconds more: its manifest read at once was the old one's, and every page then
// waited for a build no node serves again — 12-27, twice of twice. A build published over itself changes nothing: 60 s.)
const pub = dir => {
  const was = manifestOf(17691);
  say("publish", dir.split("/").pop(), execSync(`bash ${here}publish-to.sh ${dir} 17691`, { encoding: "utf8" }).trim().replace(/\n/g, " | "));
  for (let i = 0; i < 60 && (target = manifestOf(17691)) === was; i++) execSync("sleep 1");
  const build = manifest(17691).identity_build;
  say("  the build now:", target, "identity", String(build).slice(0, 12));
  return build;
};
async function page(ctx = null) {
  ctx ??= await b.newContext();
  const p = await ctx.newPage();
  await traced(p, `${AP}-${++pageN}`, TRACE);
  const allow = setInterval(() => p.evaluate(() => [...(document.getElementById("__freenet_perm_overlay")?.querySelectorAll("button") ?? [])].find(x => x.innerText.trim() === "Allow")?.click()).catch(() => {}), 2000);
  p.on("close", () => clearInterval(allow));
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  return { ctx, p, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg), fr };
}
// The page (re)loaded on the build just published — the node's copy, which follows fx by the network.
async function pinned(u, hash = "#/settings") {
  // THE NODE SERVES IT FIRST (12-24: the page opened 15 ms after the publish, the site's new version not yet on this
  // node but the loader's, a site of its own, already there: the old manifest's runtime was never served, and the page
  // gave up after its 120 s — past this probe's wait for it to settle). Asked as a browser does: the node unpacks a new
  // version when its page is asked for.
  await until(`${AP} serves the build just published`, async () => (await fetch(site(AP)).then(r => r.text()), manifestOf(AP) === target), 180000, { every: 1000 });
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
  await u.ev(async () => (await app.require("auth")).logout()).catch(e => say("logout:", e.message.slice(0, 80)));
  await until("logged out", () => u.ev(async () => !(await (await app.require("auth")).check.strict())), 60000).catch(() => null);
  await pinned(u);
}
async function register(u, pin) {
  await logout(u);
  await pinned(u, "#/chat");
  return registerOn(u, pin, { ms: 600000, say });
}
// A LOGIN ON THE FORM (logged out first, on a page that asks for it): `choose(preset, listed)` as `loginForm`'s; then
// the page loaded again on the build under test.
async function loginAs(u, pin, choose) {
  await logout(u);
  await pinned(u, "#/chat");
  const r = await step("log in on the form", loginForm(u, pin, choose, { say }), 900000).catch(e => ({ did: null, said: e.message }));
  say("login:", JSON.stringify({ ...r, did: r.did?.slice(12, 20) ?? null, preset: r.preset?.slice(12, 20) ?? r.preset }));
  await pinned(u);
  return r;
}
// THE ACCOUNT's KEYS on this build, as its page reads them: the account tree's generations (`members.account()`) and
// the account's MLS epochs from before the tree (`identity.accountEpochSecrets`) — what its writes are sealed with.
const accountKeys = u => u.ev(async () => {
  const gens = (await (await app.require("members")).account()).generationNumbers().map(String);
  const mls = ((await (await app.require("auth")).identity.accountEpochSecrets(2 ** 24)) ?? []).map(([e]) => `mls${e}`);
  return [...mls, ...gens];
}).catch(e => `ERR ${e.message}`);
// WHAT THE LOGIN'S PAGE SAID it moved, from which build (`member moved` lines in this probe's traces since `since`).
const movedLines = since => fs.readdirSync(TRACE).filter(f => f.endsWith(".trace") && parseInt(f.split("-")[1], 10) >= since).flatMap(f => fs.readFileSync(path.join(TRACE, f), "utf8").split("\n").filter(l => / member moved: /.test(l)).map(l => l.slice(0, 12) + l.slice(l.indexOf(" member moved:"))));
const holds = (u, prior) => u.ev(async p => !(await (await app.require("auth")).identity.accountsFrom(p))?.missing, prior);
const row = (u, id, table, key) => u.ev(async ([id, table, key]) => { const s = (await (await app.require("space")).mine()).find(x => x.id === id); if (!s) return "NO SPACE"; const st = await app.require("storage"); const sp = await app.require("space"); const t = await st.table(sp.tableOf(s, table), s); await t.settled; const dec = await t.decided?.().catch(e => ({ err: e.message })); const r = t.rows().find(r => r.key === key); return r?.value ?? `MISSING (${JSON.stringify(dec ?? t.state)})`; }, [id, table, key]);
const put = (u, id, table, key, value) => u.ev(async ([id, table, key, value]) => { const s = (await (await app.require("space")).mine()).find(x => x.id === id); const st = await app.require("storage"); const sp = await app.require("space"); const t = await st.table(sp.tableOf(s, table), s); await t.put(key, value); return "ok"; }, [id, table, key, value]).catch(e => "ERR " + e.message);
// THE BUILD MACHINE's moves of `key` (its first 12) in this probe's page traces since `since` — `RETIRED`, `UNREGISTERED`.
const movesOf = (key, since) => {
  const out = [];
  for (const f of fs.readdirSync(TRACE).filter(f => f.endsWith(".trace") && parseInt(f.split("-")[1], 10) >= since))
    for (const l of fs.readFileSync(path.join(TRACE, f), "utf8").split("\n")) {
      const m = new RegExp(`lifecycle build: ${key.slice(0, 12)}: (\\w+) → (\\w+) \\((\\w+)\\)`).exec(l);
      if (m) out.push(`${l.slice(0, 12)} ${m[1]}→${m[2]} (${m[3]})`);
    }
  return out.sort();
};

// 1. OLDEST (cannot say whom it holds): X registered.
const OLDEST = pub(process.env.OLDEST);
let U = await page();
await pinned(U);
const X = await step("X registers on OLDEST", register(U, PIN), 600000);
say("X", X?.slice(12, 20), "OLDEST", OLDEST?.slice(0, 12));
await logout(U);
await U.ctx.close();

// 2. MID (lists its accounts): X logs in — "another account" (OLDEST cannot say), the member moved to MID; a space and
// a row written on MID.
const MID = pub(process.env.MID);
U = await page();
await pinned(U);
// (X is on OLDEST, which cannot say whom it holds: no build lists X — the person picks "Another account" where the
// form lists others; none listed, the form has nothing to pick.)
const m = await loginAs(U, PIN, (preset, listed) => (listed.length ? "" : undefined));
check("X logs in on MID (its member moved from OLDEST)", m.did === X, m);
const midKeys = await until("the account's keys read on MID", async () => { const k = await accountKeys(U); return Array.isArray(k) && k.length ? k : null; }, 180000).catch(e => `ERR ${e.message}`);
say("the account's keys on MID:", JSON.stringify(midKeys));
// (Made once the account's keys are in step after the login — "try again in a moment" is the page's own answer then.)
// (11-25: MID — v457 — refused every write of an account born on OLDEST — v446 — for 10 minutes and more, "this space's
// keys are being brought in step"; a row then cannot be written there: said, and the keys check below stands for it.)
const sid = await until("a space made on MID", () => U.ev(async () => (await (await app.require("space")).create("server", "k93 space")).id).catch(e => (say("  space:", e.message.slice(0, 160)), null)), 180000, { every: 10000 }).catch(e => `ERR ${e.message}`);
say("space on MID:", sid);
const midRow = String(sid).startsWith("ERR") ? "NOT WRITTEN" : await until("the row written on MID", async () => ((await put(U, sid, "up", "before", "written on MID")) === "ok" ? "ok" : null), 180000, { every: 10000 }).catch(e => `ERR ${e.message}`);
say("put on MID:", midRow);
await logout(U);
const browser = U.ctx;
await U.p.close();

// 3. NEW: X logs in on the form — in the same browser (as the owner after a release; it keeps nothing for the page —
// B7). A NEW page, so this step's traces are its own.
// THE LOGIN NAMES X ON THE FORM (B1, B7): the form's default when it preselects X (the newest build listing accounts
// lists X alone), else X picked on its list — what a person does on a node holding other accounts too (11-25, v459
// run.sh: fw listed 9; the unnamed-login path found nothing to name and the run tested nothing). Which one, said.
const NEW = pub(process.env.NEW);
check("three identity builds", new Set([OLDEST, MID, NEW]).size === 3, { OLDEST: OLDEST?.slice(0, 12), MID: MID?.slice(0, 12), NEW: NEW?.slice(0, 12) });
U = await page(browser);
const since = pageN;
await pinned(U);
const order = await U.ev(([a, b]) => [app.identityPrior.indexOf(a), app.identityPrior.indexOf(b)], [MID, OLDEST]);
check("NEW's history has MID newer than OLDEST", order[0] >= 0 && order[1] > order[0], { mid: order[0], oldest: order[1] });
const n = await loginAs(U, PIN, (preset, listed) => (preset === X || !listed.includes(X) ? undefined : X));
check("the form lists X", n.listed > 0 && n.picked === X, { listed: n.listed, picked: n.picked?.slice(12, 20) ?? n.picked });
say(n.preset === X ? "the form PRESELECTED X (its default)" : `the form preselected ${n.preset ? n.preset.slice(12, 20) : "nothing"}: X picked on the list`);
check("X logs in on NEW, the form naming it", n.did === X, n);
const movedHere = movedLines(since).filter(l => / from the earlier build /.test(l));
check("the member came from MID, the newest build holding it (B8)", movedHere.length > 0 && movedHere.every(l => l.includes(`from the earlier build ${MID.slice(0, 12)}`)), { moved: movedHere, MID: MID.slice(0, 12), OLDEST: OLDEST.slice(0, 12) });
const mid = movesOf(MID, since);
const retiredAt = mid.findIndex(l => /→RETIRED/.test(l));
const sweptAt = mid.findIndex(l => /→UNREGISTERED/.test(l));
check("MID retired, and never unregistered before it was (B9)", retiredAt >= 0 && (sweptAt < 0 || sweptAt > retiredAt), mid);
// (Its keys moved from the build it was taken from: the account's group, every epoch, its spaces, this device's seed.)
const moved = movedLines(since);
let lastKeys = null, firstKeys = null; const newKeys = await until("the account's keys read on NEW", async () => { const k = await accountKeys(U); firstKeys ??= k; lastKeys = k; return Array.isArray(k) && (!Array.isArray(midKeys) || midKeys.every(x => k.includes(x))) ? k : null; }, 60000).catch(() => lastKeys).catch(e => `ERR ${e.message}`);
check("every key the account held on MID is held on NEW", Array.isArray(midKeys) && Array.isArray(newKeys) && midKeys.every(k => newKeys.includes(k)), { mid: midKeys, now: newKeys });
check("the member's keys moved from MID (the page's own account of the move)", moved.some(l => l.includes(`from the earlier build ${MID.slice(0, 12)}`)) && moved.some(l => / its keys: /.test(l)) && !moved.some(l => l.includes(`from the earlier build ${OLDEST.slice(0, 12)}`)), moved);
// (READ UNTIL IT READS, BOUNDED — a just-written catalog may still be on its way to NEW's view; the product's fix is the
// node's writes carried by its page at once, `Decided.carry` — this wait never stands in for it: 120 s, then MISSING.)
if (midRow === "ok") {
  let last = null;
  const got = await until("the row written on MID, read on NEW", async () => ((last = await row(U, sid, "up", "before")) === "written on MID" ? last : null), 120000, { every: 5000 }).catch(() => null);
  check("the row written on MID reads on NEW", got === "written on MID", got ?? last);
}
else say("NOT RUN the row written on MID reads on NEW — MID refused the write:", midRow);
say("MID still registered:", await holds(U, MID));
const spray = await pinOnListing(TRACE, U.ev, AP);
check("no PIN to a build naming other accounts (B1)", spray.length === 0, spray.slice(0, 6));
say("RESULT", fails.length ? `FAIL ${fails.join("; ")}` : "PASS");
await b.close();
