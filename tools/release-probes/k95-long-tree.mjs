// A LONG-LIVED ACCOUNT's TREE, KEPT BY ITS NODES (G2c 3d — FOUNDATION "ONE PICTURE, ONE DECIDER"), on fx/fy: fx
// registers, fy logs in by the words, both are placed in the account's tree by their nodes; then fx ASKS its node for
// key changes (`members.account().rotate()` → `Decide { why: rotate }`: the node makes each from a settled picture) until
// the account's channel has rows well past one flush (a page writes nothing to it now: the NODE flushes its tree —
// before 3d a page did, and a node's rows stopped at 32 pending); each change written (one more operation); a page
// opened afresh is placed, every generation held before still held; the two devices still read each other's rows written
// after; one more key change from the restored page is made. (Before 3d this probe drove the PAGE's own tree and its
// saved row, `g3/`, past the tail's one-row limit — the page keeps no tree now.)
//   node k95-long-tree.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { traced, traceDir, pageReady, until, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
let pageN = 0;
const [fresh] = process.argv.slice(2);
const PIN = { a: `${fresh}1`, b: `${fresh}2` };
const SITE = "EckhKsQWCG6hSJqhRvxXqBEkFMBCm41YHTKnKRmMznpJ";
const site = port => `http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}`;
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const wants = new Map();
const wantV = port => { if (!wants.has(port)) wants.set(port, fetch(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/manifest.json`).then(r => r.arrayBuffer()).then(b => crypto.subtle.digest("SHA-256", b)).then(h => Buffer.from(h).toString("hex").slice(0, 12))); return wants.get(port); };
async function open(port, hash = "#/settings") {
  const ctx = await b.newContext();
  const p = await ctx.newPage();
  await traced(p, `${port}-${++pageN}`, TRACE);
  await p.goto(site(port) + hash);
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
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
async function logOut(u) {
  if ((await u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) || (await u.f.getByRole("button", { name: "Log out" }).count())) {
    await u.f.getByRole("button", { name: "Log out" }).first().click({ force: true });
    await until("logged out", () => u.ev(async () => !(await (await app.require("auth")).check.strict())), 60000).catch(() => null);
    await u.p.goto("about:blank");
    await u.p.goto(site(u.port) + "#/settings");
    await pageReady(u.p);
  }
}
async function register(u, pin) {
  await logOut(u);
  const dlg = u.f.locator(".auth-dialog");
  await dlg.locator("[data-tab=register]").click();
  await dlg.locator("[data-panel=register] input[name=pin]").fill(pin);
  await dlg.locator("[data-panel=register] input[name=again]").fill(pin);
  await dlg.locator('[data-panel=register] button:has-text("Next")').click();
  await dlg.locator("input[name=kept]").check({ timeout: 60000 });
  await dlg.locator('button:has-text("Create my account")').click();
  for (let i = 0; i < 48; i++) {
    await u.p.waitForTimeout(5000);
    if (await u.ev(async () => !!(await (await app.require("space")).account())).catch(() => false)) break;
  }
  await until("the card written", () => u.ev(async () => ((await (await app.require("directory")).publish()), true)).catch(() => null), 180000).catch(e => say(e.message));
  return u.ev(async () => (await (await app.require("space")).account()).id);
}
async function byWords(u, words, pin) {
  await logOut(u);
  const dlg = u.f.locator(".auth-dialog");
  await dlg.locator("[data-tab=login]").click();
  await dlg.locator("button.swap[data-to=words]").click();
  await dlg.locator("form.words textarea[name=words]").fill(words);
  await dlg.locator("form.words input[name=pin]").fill(pin);
  await dlg.locator("form.words input[name=again]").fill(pin);
  await dlg.locator("form.words button[type=submit], form.words button:not([type])").first().click();
  for (const end = Date.now() + CROSS_DEVICE_MS; Date.now() < end; ) { await u.p.waitForTimeout(5000); if (await u.ev(async () => (await (await app.require("space")).account())?.id).catch(() => null)) break; }
  return u.ev(async () => (await (await app.require("space")).account())?.id).catch(() => null);
}
const step = async (what, p, ms = 180000) => { say("…", what); let t; try { return await Promise.race([p, new Promise((_, no) => (t = setTimeout(() => no(new Error(`STALLED at: ${what}`)), ms)))]); } finally { clearTimeout(t); } };
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, JSON.stringify(got)?.slice(0, 400)), ok || fails.push(what));
// The account's tree as its NODE says it (asked — the account's round run in the request): placed, members, the
// generations the identity holds, and the channel's rows as the page reads them (operations, all rows).
const tree = u => u.ev(async () => {
  const t = await (await app.require("members")).account();
  const said = await t.reconcile();
  const ch = await (await app.require("storage")).table((await app.require("space")).tables.channel);
  await ch.settled;
  return { placed: t.placed(), members: t.members().length, gens: t.generationNumbers(), why: String(said?.why ?? "").slice(0, 160), ops: ch.rows().filter(r => r.key.startsWith("o/") && r.value).length, rows: ch.rows().filter(r => r.value).length };
});
const pinOf = (u, key, ms) => u.ev(async ([key, ms]) => {
  for (const end = Date.now() + ms; ; ) {
    const v = await (await app.require("storage")).table("pins").then(t => t.rows().find(r => r.key === key)?.value ?? null, e => "ERR " + e.message);
    if (v || Date.now() > end) return v;
    await new Promise(r => setTimeout(r, 5000));
  }
}, [key, ms]).catch(e => "ERR " + e.message);

// fx registers; its words captured as the dialog shows them once.
const A = await open(17691);
let words = null;
const capture = setInterval(async () => { if (words) return; const w = await A.f.locator("form.words-once .shown li").allTextContents().catch(() => []); if (w.length >= 12) words = w.join(" "); }, 300);
const aDid = await step("fx registers", register(A, PIN.a), 300000);
clearInterval(capture);
say("account", String(aDid).slice(12, 20), "| words captured:", !!words);
const a1 = await step("fx: the account's tree", tree(A), 300000);
check("fx makes the tree", a1.placed, a1);
// fy: the same account by its words; both placed.
const F = await open(17692);
check("fy is the same account", (await byWords(F, words, PIN.b)) === aDid, null);
let a2 = null, f2 = null;
for (const end = Date.now() + CROSS_DEVICE_MS; Date.now() < end && !(f2?.placed && a2?.members === 2); ) {
  a2 = await step("fx reconciles", tree(A), 300000).catch(e => ({ ERR: e.message }));
  await F.p.waitForTimeout(8000);
  f2 = await step("fy reconciles", tree(F), 300000).catch(e => ({ ERR: e.message }));
}
check("both devices placed", a2?.members === 2 && !!f2?.placed, { a2, f2 });

// FX ASKS ITS NODE FOR KEY CHANGES until the account's channel holds well past one flush of rows (at most 60 asks; each
// change adds an operation and its generation's escrow): each one MADE — its operation in the channel within 3 minutes.
// fy's node follows. (One device changes it: two at once leave concurrent heads — the heads' rule, not this probe's.)
const ROWS = 48;
let n = 0, last = await tree(A), refused = null;
for (; n < 60 && last.rows < ROWS; n++) {
  if (n % 6 === 5) await F.ev(async () => (await (await app.require("members")).account()).sync()).catch(() => null);
  const before = last.ops;
  const r = await step(`key change ${n + 1} asked of fx's node`, A.ev(async () => { try { await (await (await app.require("members")).account()).rotate(); return null; } catch (e) { return String(e.message ?? e); } }), 180000).catch(e => e.message);
  if (r) { refused = { at: n + 1, why: r.slice(0, 300) }; break; }
  for (let i = 0; i < 36; i++) {
    last = await tree(A);
    if (last.ops > before) break;
    await A.p.waitForTimeout(5000);
  }
  if (last.ops <= before) { refused = { at: n + 1, why: `no new operation in 3 min: ${last.why}` }; break; }
  if (n % 6 === 5) say(`after ${n + 1} changes:`, JSON.stringify({ ...last, gens: last.gens.length }));
}
check("every key change asked was made by fx's node", !refused, refused);
const fa = await step("fx after", tree(A), 300000);
const ff = await step("fy after", tree(F), 300000);
say("fx:", JSON.stringify({ ...fa, gens: fa.gens.length }), "fy:", JSON.stringify({ ...ff, gens: ff.gens.length }));
check(`the account's channel past ${ROWS} rows — flushed by the node (pages write none) — after ${n} changes`, fa.rows >= ROWS, { rows: fa.rows, ops: fa.ops });
check("both still placed, two members", fa.placed && ff.placed && fa.members === 2 && ff.members === 2, { fa, ff });

// A PAGE OPENED AFRESH on fx: placed, as its node says, every generation held before still held.
const gensBefore = fa.gens;
await A.ctx.close();
const A2 = await open(17691);
const r1 = await step("fx afresh: the account's tree as its node says", tree(A2), 300000).catch(e => ({ ERR: e.message }));
say("fx afresh:", JSON.stringify({ ...r1, gens: r1.gens?.length }));
check("afresh: placed, every generation held before", r1.placed && gensBefore.every(g => r1.gens.includes(g)), { before: gensBefore.length, after: r1.gens?.length, missing: gensBefore.filter(g => !r1.gens?.includes(g)).slice(0, 5) });
// …and keys still work both ways.
await step("fx writes", A2.ev(async () => (await (await app.require("storage")).table("pins")).put("k95a", "from fx, after a long life")));
await step("fy writes", F.ev(async () => (await (await app.require("storage")).table("pins")).put("k95f", "from fy, after a long life")));
check("fy reads fx's row written after", (await pinOf(F, "k95a", CROSS_DEVICE_MS)) === "from fx, after a long life", null);
check("fx (afresh) reads fy's row written after", (await pinOf(A2, "k95f", CROSS_DEVICE_MS)) === "from fy, after a long life", null);
// One more key change asked from the restored page: made.
const opsBefore = (await tree(A2)).ops;
await step("fx afresh asks a key change", A2.ev(async () => { try { await (await (await app.require("members")).account()).rotate(); return null; } catch (e) { return String(e.message ?? e); } }), 180000).catch(e => e.message);
let r2 = null;
for (let i = 0; i < 36; i++) {
  r2 = await tree(A2);
  if (r2.ops > opsBefore) break;
  await A2.p.waitForTimeout(5000);
}
check("a key change asked from the restored page is made", r2.ops > opsBefore, { before: opsBefore, after: r2.ops, why: r2.why });
say("RESULT", fails.length ? `FAIL ${fails.join("; ")}` : "PASS");
await b.close();
