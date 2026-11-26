// A LONG-LIVED ACCOUNT's TREE STILL SAVES (FOUNDATION "A SAVED TREE HOLDS WHAT NO FEED HOLDS", 11-26), on fx/fy: fx
// registers, fy logs in by the words, both are placed in the account's tree; then fx changes its key
// until the WHOLE tree (what builds before this one saved, `g2/`) is past the tail's 64 KiB one-row limit — where every
// save was refused (k87-three on fy, a87 measured ~21 operations). Each key change is saved (a refused save fails it);
// the held row (`g3/account/<member>`) stays small; a page opened afresh restores the tree from it and the feeds — placed,
// every generation reached before — and the two devices still read each other's rows written after.
//   node k95-long-tree.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { traced, traceDir, pageReady, until } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
let pageN = 0;
const [fresh] = process.argv.slice(2);
const PIN = { a: `${fresh}1`, b: `${fresh}2` };
const ROW = 64 * 1024;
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
  for (let i = 0; i < 60; i++) { await u.p.waitForTimeout(5000); if (await u.ev(async () => (await (await app.require("space")).account())?.id).catch(() => null)) break; }
  return u.ev(async () => (await (await app.require("space")).account())?.id).catch(() => null);
}
const step = async (what, p, ms = 180000) => { say("…", what); let t; try { return await Promise.race([p, new Promise((_, no) => (t = setTimeout(() => no(new Error(`STALLED at: ${what}`)), ms)))]); } finally { clearTimeout(t); } };
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, JSON.stringify(got)?.slice(0, 400)), ok || fails.push(what));
// The account's tree as this page holds it: placed, members, generations, the saved sizes, the channel's operations, the
// held and whole rows in the `beekem` table.
const tree = (u, reconcile = true) => u.ev(async rec => {
  const t = await (await app.require("members")).account();
  // (Reconciled, or synced: either loads the tree — a page opened afresh restores it from the held row and the feeds.)
  await (rec ? t.reconcile() : t.sync());
  const st = await (await app.require("storage")).table("beekem");
  await st.settled;
  const ch = await (await app.require("storage")).table((await app.require("space")).tables.channel);
  const rows = st.rows().filter(r => r.value && /^g[23]\/account\//.test(r.key)).map(r => [r.key.slice(0, 20), r.value.length]);
  return { placed: t.placed(), members: t.members().length, gens: t.generationNumbers(), sizes: t.savedSizes(), ops: ch.rows().filter(r => r.key.startsWith("o/") && r.value).length, rows };
}, reconcile);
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
for (let i = 0; i < 12 && !(f2?.placed && a2?.members === 2); i++) {
  a2 = await step("fx reconciles", tree(A), 300000).catch(e => ({ ERR: e.message }));
  await F.p.waitForTimeout(8000);
  f2 = await step("fy reconciles", tree(F), 300000).catch(e => ({ ERR: e.message }));
}
check("both devices placed", a2?.members === 2 && !!f2?.placed, { a2, f2 });

// FX CHANGES THE KEY until the whole tree is past the one-row limit (at most 120 changes): each change SAVED — a refused
// save rejects it. fy follows (a sync every few). (One device changes it: two changing it at once, as fast as a page
// can, leave concurrent heads — another path, not the saved form's; a first run did that, and fy took ~4 min to get
// fx's concurrent generation.)
let n = 0, last = null, refused = null;
for (; n < 120; n++) {
  const u = A;
  if (n % 6 === 5) await F.ev(async () => (await (await app.require("members")).account()).sync()).catch(() => null);
  const r = await step(`key change ${n + 1} on ${u.port}`, u.ev(async () => { try { await (await (await app.require("members")).account()).rotate(); return null; } catch (e) { return String(e.message ?? e); } }), 180000).catch(e => e.message);
  if (r) { refused = { at: n + 1, on: u.port, why: r.slice(0, 300) }; break; }
  if (n % 6 === 5 || n >= 30) {
    last = await tree(u, false);
    say(`after ${n + 1} changes on ${u.port}:`, JSON.stringify(last.sizes), "ops", last.ops);
    if (last.sizes.whole > ROW + 8192) { n += 1; break; }
  }
}
check("every key change saved (none refused)", !refused, refused);
const fa = await step("fx after", tree(A), 300000);
const ff = await step("fy after", tree(F), 300000);
say("fx:", JSON.stringify({ ...fa, gens: fa.gens.length }), "fy:", JSON.stringify({ ...ff, gens: ff.gens.length }));
check(`the whole tree is past the one-row limit (the form before would be refused) after ${n} changes`, fa.sizes.whole > ROW && ff.sizes.whole > ROW, { fx: fa.sizes, fy: ff.sizes, ops: fa.ops });
check("the held row is written and small, on both", [fa, ff].every(x => x.sizes.held && x.sizes.held < 16 * 1024 && x.rows.some(([k, len]) => k.startsWith("g3/account/") && len === x.sizes.held)), { fx: fa.rows, fy: ff.rows });
check("both still placed, two members", fa.placed && ff.placed && fa.members === 2 && ff.members === 2, null);

// A PAGE OPENED AFRESH on fx: the tree restored from the held row and the feeds.
const gensBefore = fa.gens;
await A.ctx.close();
const A2 = await open(17691);
const r1 = await step("fx afresh: the account's tree restored", tree(A2, false), 300000).catch(e => ({ ERR: e.message }));
say("fx afresh:", JSON.stringify({ ...r1, gens: r1.gens?.length }));
check("restored afresh: placed, every generation reached before", r1.placed && gensBefore.every(g => r1.gens.includes(g)), { before: gensBefore.length, after: r1.gens?.length, missing: gensBefore.filter(g => !r1.gens?.includes(g)).slice(0, 5) });
// …and keys still work both ways.
await step("fx writes", A2.ev(async () => (await (await app.require("storage")).table("pins")).put("k95a", "from fx, after a long life")));
await step("fy writes", F.ev(async () => (await (await app.require("storage")).table("pins")).put("k95f", "from fy, after a long life")));
check("fy reads fx's row written after", (await pinOf(F, "k95a", 240000)) === "from fx, after a long life", null);
check("fx (afresh) reads fy's row written after", (await pinOf(A2, "k95f", 240000)) === "from fy, after a long life", null);
// One more key change from the restored page: saved.
const r2 = await step("fx afresh changes the key", A2.ev(async () => { try { await (await (await app.require("members")).account()).rotate(); return (await (await app.require("members")).account()).savedSizes(); } catch (e) { return { ERR: String(e.message ?? e) }; } }), 180000).catch(e => ({ ERR: e.message }));
check("a key change from the restored page is saved", !r2.ERR && r2.held < 16 * 1024, r2);
say("RESULT", fails.length ? `FAIL ${fails.join("; ")}` : "PASS");
await b.close();
