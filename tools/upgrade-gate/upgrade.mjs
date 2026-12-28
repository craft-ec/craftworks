// ENTER BY ITSELF (FOUNDATION "Members and keys", 10-17) on fx/fy, traced: (helpers from admit.mjs) ADMISSION, one rule (10-13), on fx/fy: A (fx) makes a space and a one-use code; B (fy) joins by it; A's page lets B in.
// THE LOOP CHECK: requests that must NOT be let in — B asking again from the epoch it holds, a request with no key of
// its own, a request naming B but carrying C's key, the same request again — and A's admit run repeatedly over them:
// the space's epoch must not move. Then A's page CLOSED: C (fy) asks by a second code and A's NODE lets it in; A's page
// reopened lets nobody in again (the node's record read).
//   node admit.mjs <fresh> [phase]
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const [fresh, phase = "all"] = process.argv.slice(2);
// A PIN is the node's: each run its own (a PIN registered by an earlier run is taken).
const PIN = { a: `${fresh}1`, b: `${fresh}2`, c: `${fresh}3` };
const site = port => `http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}`;
let SID = null;
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
// EVERY PAGE's WHOLE TRACE kept (<OUT>/upgrade-trace/<port>-<n>.trace), as the probes keep theirs: a failure READ, never
// re-run (10-31, gate 2: B's login retired nothing, and nothing said where its walk was).
const { SITE, traced, traceDir, CROSS_DEVICE_MS } = await import(new URL("../release-probes/trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
let pageN = 0;
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const wait = ms => new Promise(r => setTimeout(r, ms));
async function open(port, hash = "#/settings") {
  const ctx = await b.newContext();
  const p = await ctx.newPage();
  await traced(p, `${port}-${++pageN}`, TRACE);
  // THE NODE's BACKGROUND PROMPT ("run … even with its tab closed"): Allow, as the person would — wake-ups need it.
  const allow = setInterval(() => p.evaluate(() => [...(document.getElementById("__freenet_perm_overlay")?.querySelectorAll("button") ?? [])].find(b => b.innerText.trim() === "Allow")?.click()).catch(() => {}), 2000);
  p.on("close", () => clearInterval(allow));
  await p.goto(site(port) + hash);
  await p.waitForTimeout(25000);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  // THE VERSION JUST PUBLISHED, running (WANT_V: its manifest's siteV): a page runs the version before until the new
  // one's pieces arrive — the "old" accounts were registered on whatever fx ran before (10-20: a build published there
  // earlier that day, the candidate's own: nothing to hand over, nothing retired). Reloaded until it runs it, 5 min.
  const want = process.env.WANT_V;
  for (let end = Date.now() + 300000; want; ) {
    const v = await fr()?.evaluate(() => app.siteV).catch(() => null);
    if (v === want) break;
    if (Date.now() > end) throw new Error(`fx runs ${v ?? "nothing"}, not the version just published (${want})`);
    say(`  page on ${port} runs ${v ?? "nothing yet"}, waiting for ${want}`);
    await p.goto("about:blank");
    await p.goto(site(port) + hash);
    await p.waitForTimeout(20000);
  }
  return { ctx, p, port, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
}
async function register(u, pin, handle) {
  // LOGIN IS THE NODE'S: whoever is logged in there from before logs out first.
  // (Its menu's Log out moved: the one logout, `auth.logout` — the page reloads, the call loses its page.)
  if (await u.ev(async () => !!(await (await app.require("space")).account())).catch(() => false)) {
    await u.ev(async () => (await app.require("auth")).logout()).catch(() => null);
    await u.p.waitForTimeout(10000);
    await u.p.goto("about:blank");
    await u.p.goto(site(u.port) + "#/chat");
    await u.p.waitForTimeout(25000);
  }
  const dlg = u.f.locator(".auth-dialog");
  // (A visitor is told in the page now, and logs in from its button — 12-27, v487.)
  if (!(await dlg.first().waitFor({ timeout: 8000 }).then(() => true, () => false))) await u.f.locator(".cw-login-page button").first().click();
  // THE PAGE MAY RELOAD UNDER THE REGISTRATION (12-09, gate 3 with OLD=v459: the identity build registered, register-wasm
  // loaded, the page reloaded — the dialog filled before it was gone, nothing submitted, and the harness waited out its
  // 300 s for an account that was never asked for). A mark in the app frame's window before each submission: the mark
  // gone and no account = the page reloaded and the submission was lost — submitted again, at most REG_RESUBMITS times,
  // each named. A registration that never completes still fails, by name.
  const REG_RESUBMITS = 2;
  const hasAccount = () => u.ev(async () => typeof app?.require === "function" && !!(await (await app.require("space")).account())).catch(() => false);
  const submit = async () => {
    await u.ev(() => (window.__upRegistering = true)).catch(() => null);
    await dlg.locator("[data-tab=register]").click();
    await dlg.locator("[data-panel=register] input[name=pin]").fill(pin);
    await dlg.locator("[data-panel=register] input[name=again]").fill(pin);
    await dlg.locator('[data-panel=register] button:has-text("Next")').click();
    await u.p.waitForTimeout(5000);
    await dlg.locator("input[name=kept]").check();
    await dlg.locator('button:has-text("Create my account")').click();
  };
  await submit();
  // Logged in (the account known), not a fixed wait: registration waits on the identity build up to 180 s.
  let resubmits = 0, registered = false;
  for (let i = 0; i < 48 && !registered; i++) {
    await u.p.waitForTimeout(5000);
    if (/PIN is taken/.test((await dlg.innerText().catch(() => "")) ?? "")) throw new Error(`${handle}'s PIN ${pin} is taken on ${u.port}: not registered${resubmits ? ` (after ${resubmits} resubmit(s): an earlier submission registered it before the reload)` : ""}`);
    if (await hasAccount()) { registered = true; break; }
    // (false = this frame's window has no mark: a new page; null = no frame to ask yet — undecided, asked again.)
    if ((await u.ev(() => window.__upRegistering === true).catch(() => null)) !== false) continue;
    // RELOADED: a login's own reload carries an account once its app is up — waited for (60 s) before resubmitting.
    let up = false;
    for (let end = Date.now() + 60000; Date.now() < end && !up; ) { await u.p.waitForTimeout(3000); up = await hasAccount(); }
    if (up) { say(`0r ${handle}: the page reloaded after registering on ${u.port} — logged in`); registered = true; break; }
    if (resubmits >= REG_RESUBMITS) throw new Error(`${handle}: registration lost to a page reload ${resubmits + 1} time(s) on ${u.port} (${REG_RESUBMITS} resubmit(s) made): not registered`);
    resubmits++;
    say(`0r ${handle}: the page reloaded during registration on ${u.port} (identity build registered → reload), no account — resubmitting (${resubmits} of ${REG_RESUBMITS})`);
    await submit();
    i = 0;
  }
  if (!registered) throw new Error(`${handle}: registration on ${u.port} never completed (no account 240 s after the last submission; ${resubmits} resubmit(s))`);
  await u.p.waitForTimeout(10000);
  // THE PAGE MAY RELOAD after its login (11-28, gate 1: the card publish lost its page to a navigation, and the id read
  // then ran in the new frame before its app was there — "app.require is not a function"). Each step waits for the
  // page's app and its account, up to 2 min; an account that never appears fails as that, by name.
  const known = async () => {
    for (let end = Date.now() + 120000; ; ) {
      const id = await u.ev(async () => typeof app?.require === "function" ? (await (await app.require("space")).account())?.id ?? null : null).catch(() => null);
      if (id) return id;
      if (Date.now() > end) throw new Error(`${handle}: no account on ${u.port}'s page 2 min after registering`);
      await u.p.waitForTimeout(2000);
    }
  };
  await known();
  // (Bounded: a publish that never answers must not eat the registration's budget — the card is waited for by name below.)
  await sub(`${handle}'s card publish`, u.ev(async () => (await app.require("directory")).publish()), 60000).catch(e => say(handle, "card publish:", e.message));
  return known();
}
const epochOf = (u, id) => u.ev(async id => { const sp = (await (await app.require("space")).mine()).find(s => s.id === id); return sp ? (await (await app.require("keys")).group(sp).ready())?.epoch ?? null : null; }, id);
const admitRun = (u, id) => u.ev(async id => { const sp = (await (await app.require("space")).mine()).find(s => s.id === id); return (await app.require("conversation")).admit(sp); }, id);
const acceptRun = u => u.ev(async () => (await (await app.require("conversation")).accept()).map(s => s.id));


// MEMBERS AND KEYS on fx/fy (10-16): every step BOUNDED, its stall named; each answer read from the app's own state.
const sub = async (what, p, ms = 120000) => { let t; const r = await Promise.race([p, new Promise((_, no) => (t = setTimeout(() => no(new Error(`STALLED at: ${what} (${ms / 1000} s)`)), ms)))]); clearTimeout(t); return r; };
const until = async (what, test, ms, every = 10000) => { const end = Date.now() + ms; for (;;) { const v = await sub(`${what} (one check)`, test(), 90000).catch(e => (say(what, "check:", e.message), null)); if (v) return v; if (Date.now() > end) throw new Error(`NOT WITHIN ${ms / 1000} s: ${what}`); await wait(every); } };
const leaves = (u, id) => u.ev(async id => { const sp = (await (await app.require("space")).mine()).find(s => s.id === id); if (!sp) return null; const { glue } = await app.require("node"); const st = await (await app.require("keys")).group(sp).ready(); return (st?.members ?? []).filter(m => m.cred).map(m => glue.did_of(new Uint8Array(m.cred.match(/../g).slice(4, 36).map(x => parseInt(x, 16))))); }, id);
const nodeSaid = async u => ((await u.ev(async () => (await (await app.require("auth")).identity.upkeepStatus())?.upkeep ?? null))?.decided ?? []).slice(-4).map(d => `${d.step}: ${d.why}`).join(" / ");
// TELEMETRY BY DEFAULT: after every step, each page's lifecycle moves since the last print (group, member, join) and
// its node's record — printed whether the step passed or not.
const seenAt = new Map();
async function trace(label, u) {
  if (!u) return;
  const since = seenAt.get(u) ?? 0;
  const j = await u.ev(async since => (await (await app.require("lifecycle")).journal()).filter(e => ["group", "member", "join"].includes(e.m) && e.at > since).map(e => [e.at, `${new Date(e.at).toISOString().slice(11, 19)} ${e.m} ${String(e.key).slice(0, 10)} ${e.event} ${e.from}>${e.to} ${e.why ?? e.waits ?? ""} ${e.by ?? ""}`]), since).catch(x => [[0, `journal not read: ${x.message}`]]);
  if (j.length) seenAt.set(u, Math.max(since, ...j.map(([at]) => at)));
  const st = await u.ev(async () => (await (await app.require("auth")).identity.upkeepStatus())?.upkeep ?? null).catch(() => null);
  say(`  [${label}] journal:\n     ` + (j.map(([, l]) => l).join("\n     ") || "(no moves)") + `\n  [${label}] node: wake-ups ${st?.wakeups ?? "?"}, round at ${st?.roundAt ?? "?"}, decided ${JSON.stringify((st?.decided ?? []).slice(-6).map(d => `${d.step}: ${d.why}`))}`);
}
const out = {};
const K3 = {};
let KA = null, KB = null;
let A = null;
const errs = [];
const inSpace = (u, id) => u.ev(async id => !!(await (await app.require("space")).mine()).find(s => s.id === id), id);
const sp = `const sp = (await (await app.require("space")).mine()).find(s => s.id === id);`;
const logout = async u => {
  await u.f.locator("body").evaluate(() => (location.hash = "#/settings"));
  await u.p.waitForTimeout(8000);
  await u.f.getByRole("button", { name: "Log out" }).first().click({ force: true });
  await u.p.waitForTimeout(10000);
  await u.ctx.close();
};

// THE UPGRADE GATE: a lived-in account on the OLD build (UP_PHASE=old), then the NEW build published and the same
// accounts unlocked with their PINs (UP_PHASE=new). State between the phases in $UPGRADE_STATE.
import { clearState, writeState, readState } from "./state.mjs";
const STATE = process.env.UPGRADE_STATE ?? `${process.env.TMPDIR ?? "/tmp"}/craftworks-upgrade.json`;
// (The run the state is OF: run.sh's id; by hand, the fresh tag without its phase letter.)
const RUN = process.env.UPGRADE_RUN ?? fresh.replace(/[a-z]$/, "");
const upPhase = process.env.UP_PHASE;
const row = (u, id, table, key) => u.ev(async ([id, table, key]) => { const s = (await (await app.require("space")).mine()).find(x => x.id === id); if (!s) return "NO SPACE"; const st = await app.require("storage"); const sp = await app.require("space"); const t = await st.table(sp.tableOf(s, table), s); await t.settled; const dec = await t.decided?.().catch(e => ({ err: e.message })); const r = t.rows().find(r => r.key === key); return r?.value ?? `MISSING (${JSON.stringify(dec ?? t.state)})`; }, [id, table, key]);
const put = (u, id, table, key, value) => u.ev(async ([id, table, key, value]) => { const s = (await (await app.require("space")).mine()).find(x => x.id === id); const st = await app.require("storage"); const sp = await app.require("space"); const t = await st.table(sp.tableOf(s, table), s); await t.put(key, value); return "ok"; }, [id, table, key, value]).catch(e => "ERR " + e.message);
const channels = (u, id) => u.ev(async id => { const s = (await (await app.require("space")).mine()).find(x => x.id === id); if (!s) return "NO SPACE"; const c = await (await app.require("conversation")).channels(s); await c.settled; return c.list().map(x => x.name ?? x.id); }, id).catch(e => "ERR " + e.message);
const reconcile = (u, id) => u.ev(async id => { const s = (await (await app.require("space")).mine()).find(x => x.id === id); return s ? (await app.require("members")).group(s).reconcile() : "NO SPACE"; }, id).catch(e => ({ err: e.message }));
const deep = (u, id) => u.ev(async id => { const s = (await (await app.require("space")).mine()).find(x => x.id === id); if (!s) return "NO SPACE"; const r = await (await app.require("roles")).of(s); await r.settled; const st = await app.require("storage"); const sp = await app.require("space"); const t = await st.table(sp.board(s).messages, s); await t.settled; const ep = ((await (await app.require("auth")).identity.epochSecrets(s.idBytes, 2 ** 24).catch(() => [])) ?? []).map(([e]) => e); return { acts: r.acts().length, board: t.rows().filter(x => x.value).length, epochs: ep, problems: st.problemsIn(s.id).length }; }, id).catch(e => "ERR " + e.message);
// A ROW READ UNTIL IT READS `want` (bounded: `DM_WITHIN`), with the seconds from `since` to readable — or why not, with
// the last read: `<value> (readable N s after …)` / `NOT READABLE: …`.
const DM_KEY = "dm";
const DM_WANT = "a direct message on the old build";
const DM_WITHIN = CROSS_DEVICE_MS;
const readable = async (u, id, table, key, want, since, from) => {
  let last = null;
  const v = await until(`B reads ${table}/${key}`, async () => ((last = await row(u, id, table, key).catch(e => "ERR " + e.message)), last === want ? last : null), DM_WITHIN, 5000).catch(() => null);
  const s = Math.round((Date.now() - since) / 1000);
  return v ? `${v} (readable ${s} s after ${from})` : `NOT READABLE within ${DM_WITHIN / 1000} s (${s} s; last read: ${String(last).slice(0, 120)})`;
};
const mine = u => u.ev(async () => (await (await app.require("space")).mine()).map(s => `${s.kind}:${s.id.slice(0, 8)}`)).catch(e => "ERR " + e.message);
// BOTH ACCOUNTS LOG IN with their PINs on the build just published (`label`), and each login's retirement of the build
// before is watched (`retireMs`; 0 = the same identity build, nothing to retire). Only the moves SINCE THIS LOGIN count:
// the journal is the account's, and in the three-hop gate it already holds the MID login's retirement of BIRTH's build.
async function loginBoth(st, label, tag, retireMs = 300000) {
  const loginAt = {};
  // (LOGIN IS THE NODE'S: whoever is logged in there from an earlier run logs out first — else the unlock below
  // tests that account, not this one.)
  for (const [n, u, pin, did] of [["A", KA, st.pins.a, st.aDid], ["B", KB, st.pins.b, st.bDid]]) {
    // (LOGGED IN decided by auth, once it has started — 10-31, k86-mls: the button looked for before auth started missed a
    // session an earlier run left in a build registered again.)
    if ((await u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) || (await u.f.getByRole("button", { name: "Log out" }).count())) {
      await u.f.getByRole("button", { name: "Log out" }).first().click({ force: true });
      await u.p.waitForTimeout(10000);
      await u.p.goto("about:blank");
      await u.p.goto(site(u.port) + "#/settings");
      await u.p.waitForTimeout(25000);
    }
    loginAt[n] = Date.now();
    const r = await sub(`${n} unlocks`, u.ev(async ([pin, did]) => (await app.require("auth")).unlock(pin, did).then(x => JSON.stringify(x).slice(0, 200), e => "ERR " + e.message), [pin, did]), 300000).catch(e => e.message);
    // (A session opened: the page loaded again, as a login does.)
    await u.p.goto("about:blank");
    await u.p.goto(site(u.port) + "#/settings");
    await u.p.waitForTimeout(40000);
    const who = await u.ev(async () => (await (await app.require("space")).account())?.id ?? null).catch(e => "ERR " + e.message);
    // THE ACCOUNT's KEYS after the login, traced (a run of 7 on 10-19 lost the account's own epoch 0 — "another
    // branch's" — after a relogin; this is what tells why if it happens again).
    const trace = await u.ev(() => new Promise(r => { const o = []; app.on(e => /lifecycle (account|session)|account keys|account's|recover|keys:|epoch 0|sealed|fork|branch/i.test(`${e.step} ${e.what ?? ""}`) && o.push(`${e.t ?? ""} ${e.step}: ${String(e.what ?? "").slice(0, 200)}`)); setTimeout(() => r(o.slice(-25)), 50); })).catch(e => ["ERR " + e.message]);
    say(`${tag}t ${n} account trace:\n     ` + trace.join("\n     "));
    say(`${tag} ${n} unlocks on the ${label} build: ${r}; account ${who === did ? "is " + n + "'s" : "WRONG: " + who}`);
    if (who !== did) throw new Error(`${n}'s unlock did not open ${n}'s account`);
  }
  // THE RECOVERY (after a login): watched until the login RETIRED the old build (its keys gathered on the way), its log
  // printed. (Was "holds epoch 0 again": a space has had no MLS epochs since K8.6 — its epochs are the tree's
  // generations — so it waited 300 s per account on every run, gate86 included, for what is never built.)
  // The login's work on the earlier builds: its LIFECYCLE moves (`build`: retired / silent / stopped / keys / epochs),
  // the not-here ones counted — and the member move from the trace.
  const logOf = async (u, since) => {
    const moves = await u.ev(async since => (await (await app.require("lifecycle")).journal()).filter(e => e.m === "build" && e.at >= since), since).catch(e => [{ event: "ERR " + e.message }]);
    const notHere = moves.filter(e => e.event === "not-here").length;
    const lines = moves.filter(e => e.event !== "not-here").map(e => `build ${String(e.key).slice(0, 10)} ${e.event} ${e.from}>${e.to} ${JSON.stringify(Object.fromEntries(Object.entries(e).filter(([k]) => !["m", "key", "from", "to", "event", "at", "v"].includes(k))))}`);
    const moved = await u.ev(() => new Promise(r => { const o = []; app.on(e => /member moved/i.test(`${e.step}`) && o.push(`${e.step}: ${String(e.what ?? "").slice(0, 220)}`)); setTimeout(() => r(o.slice(-4)), 50); })).catch(e => ["ERR " + e.message]);
    return [...moved, ...lines, `(${notHere} build(s) not on this node)`, moves.some(e => e.event === "retired") || retiredIn(u, since) ? "RETIRED: yes" : "RETIRED: NONE"];
  };
  // (Its page's own trace says it too: a login ends in a reload since f4c37c6b, and the journal may lose the line kept over
  // it — 12-25, v472 to the next: both accounts' logins retired the old build, their journals held nothing.)
  const { readdirSync, readFileSync } = await import("node:fs");
  const retiredIn = (u, since) => {
    const from = new Date(since).toISOString().slice(11, 23);
    const lines = readdirSync(TRACE).filter(f => f.startsWith(`${u.port}-`)).flatMap(f => readFileSync(`${TRACE}/${f}`, "utf8").split("\n"));
    return lines.find(l => l.slice(0, 12) >= from && l.includes("→ RETIRED (retired)"))?.slice(0, 160) ?? null;
  };
  for (const [n, u] of [["A", KA], ["B", KB]]) {
    const got = !retireMs ? "(the same identity build: nothing to retire)" : await until(`${n}'s login retired the old build`, async () => (await u.ev(async since => (await (await app.require("lifecycle")).journal()).filter(e => e.m === "build" && e.event === "retired" && e.at >= since).map(e => String(e.key).slice(0, 10)), loginAt[n]).catch(() => [])).join(",") || retiredIn(u, loginAt[n]), retireMs, 5000).catch(e => e.message);
    say(`${tag}b ${n} recovery: ${JSON.stringify(got).slice(0, 200)}\n     ` + (await logOf(u, loginAt[n])).join("\n     "));
  }
}
try {
  if (upPhase === "old") {
    clearState(STATE);
    KA = await open(17691, "#/settings");
    const aDid = await sub("A registers", register(KA, PIN.a, "anna"), 300000);
    KB = await open(17692, "#/settings");
    const bDid = await sub("B registers", register(KB, PIN.b, "bob"), 300000);
    await KB.ev(async () => (await app.require("members")).me());
    // WHEN B's CARD NAMES ITS MEMBER, AND WHEN A's COPY DOES (11-27, gate 3 on 3a5501f: A read "no member on its card
    // yet" for B 23 s after B's page put it there): each read as the page holds it — no fresh read, nothing changed.
    const bMemberAt = Date.now();
    const cardSays = async (u, did) => u.ev(async did => { const c = await (await app.require("directory")).card(did); return c ? `member ${c.beekem ? "YES" : "NO"}, inbox ${c.inbox ? "yes" : "no"}, nodes ${c.nodes?.length ?? 0}${c.seq != null ? `, seq ${c.seq}` : ""}` : "no card"; }, did).catch(e => "ERR " + e.message);
    const aOfB = async when => say(`   A's copy of B's card ${when}: ${await cardSays(KA, bDid)} (${Math.round((Date.now() - bMemberAt) / 1000)} s after B's page put its member)`);
    say("0c B's own card:", await cardSays(KB, bDid));
    // B's CARD WITH ITS INBOX, as A sees it, before A writes to B (11-28, gate 2: B's page reloaded after its login, the
    // card publish lost its page, and A's direct message was refused — "that person has no card with an inbox yet").
    // The page publishes its card itself on its next tick; waited for, CROSS_DEVICE_MS, and failed by name when it never comes.
    await until("B's card has its inbox, as A reads it", async () => / inbox yes/.test(await cardSays(KA, bDid)) || null, CROSS_DEVICE_MS, 10000)
      .catch(async e => { throw new Error(`${e.message} — B's own card: ${await cardSays(KB, bDid)}; A's copy: ${await cardSays(KA, bDid)}`); });
    say("0d A's copy of B's card:", await cardSays(KA, bDid));
    // THE SPACE MADE — RETRIED AS ITS PAGE TELLS THE PERSON (gate-1 of 12-12 on release105: "spaces: not saved — this
    // space's keys are being brought in step …; try again in a moment"). BIRTH's node (release105, account_round.rs:342
    // → :44) cleared the account's writing mark from a read of the account's channel with NO operations yet (whole: 0
    // waiting) — the page had marked it 6 s before and does not mark the same generation again — so the account-sealed
    // `spaces` write found no generation (storage.js:818). Fixed since 11-28 in the node this gate upgrades to
    // (`decide::keep_generations`: an empty or short read LEAVES the mark); BIRTH's own build is what it is. Only that
    // refusal is retried, every 15 s within CROSS_DEVICE_MS — what a person does; any other error, or still refused at
    // the deadline, fails the phase as before. Nothing after it checks less.
    const createdBy = Date.now() + CROSS_DEVICE_MS;
    let sid = null;
    for (let n = 1; !sid; n++) {
      try {
        sid = await KA.ev(async () => (await (await app.require("space")).create("server", "Upgrade space")).id);
        if (n > 1) say(`0e A's space made on try ${n}, ${Math.round((Date.now() - (createdBy - CROSS_DEVICE_MS)) / 1000)} s after the first`);
      } catch (e) {
        if (!/try again in a moment/.test(e.message) || Date.now() > createdBy) throw e;
        say(`0e A's space save refused on the birth build (try ${n}) — retried in 15 s, as its page says: ${String(e.message).split("\n")[0].slice(0, 200)}`);
        await wait(15000);
      }
    }
    await KA.ev(async ([id, d]) => { const s = (await (await app.require("space")).mine()).find(x => x.id === id); return (await app.require("conversation")).invite(s, d); }, [sid, bDid]);
    await until("A reconciles B in", async () => { const r = await reconcile(KA, sid); return r?.added?.length || (r?.placed !== false && (await KA.ev(async id => { const s = (await (await app.require("space")).mine()).find(x => x.id === id); return (await app.require("members")).group(s).members().length; }, sid)) >= 2); }, CROSS_DEVICE_MS, 20000);
    await until("B in the space", async () => (await acceptRun(KB), await KB.ev(async id => !!(await (await app.require("space")).mine()).find(x => x.id === id), sid)), CROSS_DEVICE_MS);
    await until("B placed", async () => { const r = await reconcile(KB, sid); return KB.ev(async id => { const s = (await (await app.require("space")).mine()).find(x => x.id === id); return (await app.require("members")).group(s).placed(); }, sid); }, CROSS_DEVICE_MS, 20000);
    say("1 put before:", await put(KA, sid, "up", "before", "written on the old build"));
    await aOfB("before the DM");
    const dm = await KA.ev(async d => (await (await app.require("conversation")).direct(d)).id, bDid).catch(e => "ERR " + e.message);
    say("2 direct conversation:", dm);
    await aOfB("after the DM");
    say("   dm put:", await put(KA, dm, "up", "dm", "a direct message on the old build"));
    const dmAt = Date.now();
    await until("B sees the channel list", async () => { const c = await channels(KB, sid); return Array.isArray(c) && c.length ? c : null; }, CROSS_DEVICE_MS, 20000).catch(e => say("   (no channel list on the old build:", e.message, ")"));
    const before = { channels: await channels(KB, sid), aChannels: await channels(KA, sid), aDeep: await deep(KA, sid), bDeep: await deep(KB, sid), row: await until("B reads 'before'", async () => { const v = await row(KB, sid, "up", "before"); return String(v).startsWith("MISSING") ? null : v; }, CROSS_DEVICE_MS, 20000).catch(e => e.message), aSpaces: await mine(KA), bSpaces: await mine(KB) };
    say("3 OLD BUILD, B sees:", JSON.stringify(before));
    // B READS THE DM ON THE OLD BUILD TOO (11-27, gate 3 on 3a5501f: nothing checked it before the upgrade — B had
    // entered the DM's tree by itself, asked for no history, and first failed to read the DM 6 min later, after it).
    say("3d OLD BUILD, B reads the DM:", await readable(KB, dm, "up", DM_KEY, DM_WANT, dmAt, "A wrote it"));
    writeState(STATE, RUN, { sid, dm, aDid, bDid, pins: PIN, before });
  } else if (upPhase === "mid") {
    // THE THREE-HOP GATE's MIDDLE (BIRTH → MID → NEW): the accounts made on BIRTH log in on MID — the population that
    // lives on the live build — and every old-phase read is checked there: their space, the row, the DM.
    const st = readState(STATE, RUN);
    Object.assign(PIN, st.pins);
    KA = await open(17691, "#/settings");
    KB = await open(17692, "#/settings");
    await loginBoth(st, "MID", "m4", process.env.UP_RETIRE === "0" ? 0 : 300000);
    // RUN 3's SHAPE, ASKED FOR (`UP_MID_RELOADS=n`): A's and B's MID pages reloaded up to n times, each given 60 s of upkeep —
    // run 3's loss came from a reload while the owner's key operations read empty. Stops at the first space lost.
    // BOTH accounts' pages (12-09, gate107-3: the OWNER, A, lost the DM it made — the case that matters most: the product
    // owner owns spaces), reloaded together; stops once either has lost one.
    for (let i = 1; i <= Number(process.env.UP_MID_RELOADS ?? 0); i++) {
      await Promise.all([[KA, 17691], [KB, 17692]].map(async ([u, port]) => {
        await u.p.goto("about:blank");
        await u.p.goto(site(port) + "#/settings");
      }));
      await KB.p.waitForTimeout(60000);
      const ms = { a: await mine(KA), b: await mine(KB) };
      say(`m4r reload ${i}: ${JSON.stringify(ms)}`);
      if (Object.values(ms).some(m => Array.isArray(m) && [st.sid, st.dm].some(id => !m.some(x => x.endsWith(`:${id.slice(0, 8)}`))))) break;
    }
    const t0 = Date.now();
    const has = async (u, id) => { const m = await mine(u); return Array.isArray(m) && m.some(x => x.endsWith(`:${id.slice(0, 8)}`)); };
    const holds = async (u, who) => until(`${who} holds the space on MID`, () => has(u, st.sid), CROSS_DEVICE_MS, 10000).catch(e => e.message);
    const reads = async (u, who) => { let last = null; return until(`${who} reads 'before' on MID`, async () => ((last = await row(u, st.sid, "up", "before")), last === "written on the old build" ? last : null), CROSS_DEVICE_MS, 10000).catch(e => `${e.message} (last read: ${String(last).slice(0, 160)})`); };
    const spaces = { a: await holds(KA, "A"), b: await holds(KB, "B") };
    const mid = { spaces, aBefore: await reads(KA, "A"), bBefore: await reads(KB, "B"), aSpaces: await mine(KA), bSpaces: await mine(KB), aChannels: await channels(KA, st.sid), bChannels: await channels(KB, st.sid), aDm: await row(KA, st.dm, "up", DM_KEY), aDeep: await deep(KA, st.sid), bDeep: await deep(KB, st.sid) };
    say("m5 MID BUILD reads:", JSON.stringify(mid));
    const dmRead = await readable(KB, st.dm, "up", DM_KEY, DM_WANT, t0, "the mid phase's checks began");
    say("m5d MID BUILD, B reads the DM:", dmRead);
    // A SPACE LOST ON MID (12-09, gate-3 run 3: B's v465 page forgot both its spaces after a reload — "no tree (its
    // owner's key operations read empty)"): which of the run's spaces each account's list no longer holds — recorded in
    // the state, the reads that rest on it excused here; the NEW phase must find them restored (4r), else it fails.
    const lost = {};
    for (const [n, u] of [["a", KA], ["b", KB]]) {
      const m = await mine(u);
      const gone = [st.sid, st.dm].filter(id => Array.isArray(m) && !m.some(x => x.endsWith(`:${id.slice(0, 8)}`)));
      if (gone.length) lost[n] = gone;
    }
    if (Object.keys(lost).length) {
      say("m6 LOST on MID (the new phase must restore):", JSON.stringify(lost));
      writeState(STATE, RUN, { ...st, midLost: lost });
    }
    // B's DM HELD BUT UNREAD ON MID (12-12, gate107-3 on 510d376): B's v465 page held the DM, its `up` table "present",
    // A's feed never gathered — v465's `gatherOne` stops silently on a writer's catalog not there / not listing / sealed
    // here and never gathers it again (5ccbf79, in the candidate: every outcome said, a sealed catalog gathered again
    // when its keys arrive). The MID build's defect, recorded and said (m7) — the NEW phase must read the DM (8d, 300 s),
    // else the gate fails there. Only that shape: the space on B's list, the row MISSING from a present table.
    const unread = !lost.b && !lost.a?.includes(st.dm) && !dmRead.startsWith(DM_WANT + " (readable") && /last read: MISSING \(\{"s":"present"/.test(dmRead) ? [st.dm] : null;
    if (unread) {
      say("m7 UNREAD on MID (the new phase must read it):", JSON.stringify({ b: unread }), dmRead);
      writeState(STATE, RUN, { ...readState(STATE, RUN), midUnread: { b: unread } });
    }
    // (B's read of the DM on MID excused too when its OWNER, A, lost it there — 12-09, the owner's gate-1: A's v465 page
    // forgot the DM after a reload and B no longer read A's message on MID; the new phase must read it again, 8d.)
    const bad = [!lost.a && spaces.a !== true && `A's space: ${spaces.a}`, !lost.b && spaces.b !== true && `B's space: ${spaces.b}`, !lost.a && mid.aBefore !== "written on the old build" && `A's row: ${mid.aBefore}`, !lost.b && mid.bBefore !== "written on the old build" && `B's row: ${mid.bBefore}`, !unread && !lost.b && !lost.a?.includes(st.dm) && !dmRead.startsWith(DM_WANT + " (readable") && `B's DM: ${dmRead}`].filter(Boolean);
    if (bad.length) throw new Error(`MID build: an old-phase read failed — ${bad.join("; ")}`);
    K3.mid = Object.keys(lost).length || unread ? `${Object.keys(lost).length ? `LOST on MID: ${JSON.stringify(lost)}` : ""}${unread ? ` UNREAD on MID: B's DM` : ""}`.trim() : "every old-phase read on MID";
  } else {
    const st = readState(STATE, RUN);
    Object.assign(PIN, st.pins);
    KA = await open(17691, "#/settings");
    KB = await open(17692, "#/settings");
    await loginBoth(st, "NEW", "4", process.env.UP_RETIRE === "0" ? 0 : 300000);
    const t0 = Date.now();
    // THE SPACES LOST ON MID (m6), RESTORED: each back on its account's list within CROSS_DEVICE_MS — by its node's word
    // (`listed`, upkeep's spaces known of) — else the gate fails here, by name.
    for (const [n, ids] of Object.entries(st.midLost ?? {})) {
      const u = n === "a" ? KA : KB;
      const back = await until(`${n.toUpperCase()}'s spaces lost on MID back on its list`, async () => { const m = await mine(u); return Array.isArray(m) && ids.every(id => m.some(x => x.endsWith(`:${id.slice(0, 8)}`))) ? m : null; }, CROSS_DEVICE_MS, 10000).catch(e => e.message);
      if (!Array.isArray(back)) throw new Error(`NEW build: ${n.toUpperCase()}'s spaces lost on MID not restored — ${back}`);
      say(`4r ${n.toUpperCase()}'s spaces lost on MID RESTORED (${Math.round((Date.now() - t0) / 1000)} s): ${JSON.stringify(back)}`);
    }
    const check = async () => ({
      aSpaces: await mine(KA), bSpaces: await mine(KB),
      aChannels: await channels(KA, st.sid), bChannels: await channels(KB, st.sid),
      aBefore: await row(KA, st.sid, "up", "before"), bBefore: await row(KB, st.sid, "up", "before"),
      bDm: await row(KB, st.dm, "up", "dm"),
      aDeep: await deep(KA, st.sid), bDeep: await deep(KB, st.sid),
    });
    say("5 NEW BUILD at once:", JSON.stringify(await check()));
    say("   A reconciles:", JSON.stringify(await reconcile(KA, st.sid)).slice(0, 300));
    say("   B reconciles:", JSON.stringify(await reconcile(KB, st.sid)).slice(0, 300));
    say("6 after reconcile:", JSON.stringify(await check()));
    say("7 A puts after:", await put(KA, st.sid, "up", "after", "written on the new build"));
    const after = await until("B reads 'after'", async () => { const v = await row(KB, st.sid, "up", "after"); return String(v).startsWith("MISSING") ? null : v; }, CROSS_DEVICE_MS, 20000).catch(e => e.message);
    say("8 B reads after:", after, `(${Math.round((Date.now() - t0) / 1000)} s)`);
    // THE DM POLLED, as "before" and "after" are — never one read (11-27, gate 3 on 3a5501f: B's one read at the end came
    // 20 s before the history it had just asked for arrived): readable within the deadline, or the gate fails.
    // (`UP_CONTROL_DM_KEY`: the POSITIVE CONTROL — a row never written, read on the new build: the gate must FAIL.)
    const dmNew = await readable(KB, st.dm, "up", process.env.UP_CONTROL_DM_KEY ?? DM_KEY, DM_WANT, t0, "the new phase's checks began");
    say("8d B reads the DM:", dmNew);
    // (The DM B held but could not read on MID (m7): read here, or the gate fails — said by name.)
    if (st.midUnread?.b) say(`8u B's DM unread on MID ${dmNew.startsWith(DM_WANT + " (readable") ? "READ on NEW" : "STILL UNREAD on NEW"}`);
    K3.final = await check();
    K3.after = after;
    for (const [n, u] of [["A", KA], ["B", KB]]) {
      const j = await u.ev(async () => (await (await app.require("lifecycle")).journal()).filter(e => e.m === "group" && /^(keys|follow-keys)/.test(e.event)).map(e => `${e.event}: ${String(e.why ?? "").slice(0, 120)}`)).catch(e => ["ERR " + e.message]);
      say(`9 ${n} key moves:\n     ` + j.join("\n     "));
    }
    // A NEWCOMER TO A SPACE MADE ON THE OLD BUILD (12-23): it had no work list, where a newcomer asks for the older keys.
    // C (fz) joins with A's and B's pages open; then D (fw) with every other page closed — the nodes alone answer. Each
    // must read the row written on the OLD build, and the one written after.
    const invite = () => KA.ev(async id => { const s = (await (await app.require("space")).mine()).find(x => x.id === id); return (await app.require("conversation")).createInvite(s, { uses: 1 }); }, st.sid);
    const codes = [await sub("A's code for C", invite()), await sub("A's code for D", invite())];
    const others = [KA, KB];
    for (const [i, n, port, handle] of [[0, "C", 17693, "carol"], [1, "D", 17694, "dave"]]) {
      const u = await open(port, "#/settings");
      const did = await sub(`${n} registers`, register(u, `${fresh}n${i}`, handle), 400000);
      if (n === "D") for (const o of others) await o.ctx.close();
      const since = Date.now();
      await sub(`${n} joins`, u.ev(async c => (await app.require("conversation")).join(c).then(() => null), codes[i]), 180000);
      say(`10 ${n} (${did.slice(12, 20)}) joined, ${n === "D" ? "every other page closed" : "A's and B's pages open"}`);
      const old = await readable(u, st.sid, "up", "before", "written on the old build", since, `${n} joined`);
      const now = await readable(u, st.sid, "up", "after", "written on the new build", since, `${n} joined`);
      const chans = await channels(u, st.sid).catch(e => "ERR " + e.message);
      const ok = /\(readable /.test(old) && /\(readable /.test(now);
      say(`10${n.toLowerCase()} ${n} ${ok ? "READS" : "DOES NOT READ"} the old build's space: before: ${old}; after: ${now}; channels ${JSON.stringify(chans)}`);
      if (!ok) await trace(n, u);
      others.push(u);
    }
  }
} catch (e) {
  say("FAILED:", e.message);
  K3.failed = e.message;
}
say("RESULT", JSON.stringify(K3));
await b.close();
