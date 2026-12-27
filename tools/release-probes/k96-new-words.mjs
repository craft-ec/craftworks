// NEW RECOVERY WORDS ON THE PAGE THAT REGISTERED (12-23, beside k95): fx registers and, with no reload, changes its words;
// a page opened afresh finds every escrow of the account's keys (`g/<n>` in its channel) opening with the NEW words —
// a page that never read the channel reseals none, and the new words recover none of the account's keys.
//   node k96-new-words.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
let pageN = 0;
const [fresh] = process.argv.slice(2);
const PIN = { a: `${fresh}1`, b: `${fresh}2` };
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
  if ((await u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) || (await u.f.getByRole("button", { name: "Log out", exact: true }).count())) {
    await u.f.getByRole("button", { name: "Log out", exact: true }).first().click({ force: true });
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
const step = async (what, p, ms = 180000) => { say("…", what); let t; try { return await Promise.race([p, new Promise((_, no) => (t = setTimeout(() => no(new Error(`STALLED at: ${what}`)), ms)))]); } finally { clearTimeout(t); } };
// fx registers; its words captured as the dialog shows them once.
const A = await open(17691);
let words = null;
const capture = setInterval(async () => { if (words) return; const w = await A.f.locator("form.words-once .shown li").allTextContents().catch(() => []); if (w.length >= 12) words = w.join(" "); }, 300);
const aDid = await step("fx registers", register(A, PIN.a), 300000);
clearInterval(capture);
say("account", String(aDid).slice(12, 20), "| words captured:", !!words);

await A.ev(async () => { await (await (await app.require("members")).account()).reconcile(); });
await A.p.waitForTimeout(40000); // (a person takes longer; upkeep looks at its node every 30 s)
const neu = await step("words changed on the page that registered", A.ev(async words => {
  const node = await app.require("node"), auth = await app.require("auth"), membership = await app.require("membership"), directory = await app.require("directory");
  const s = await auth.check.strict(), old = node.glue.CraftworksCore.entropy_of(words), fresh = crypto.getRandomValues(new Uint8Array(old.length));
  await auth.identity.changeWords(s.didBytes, old, fresh, await membership.credentials(), p => directory.devicesPut(s.didBytes, p));
  return { hex: node.hex(fresh), opens: await auth.identity.wordsOpen(s.didBytes, fresh) };
}, words));
say("the new words open the account:", neu.opens);
const read = u => u.ev(async hex => {
  const node = await app.require("node");
  const ch = await (await app.require("storage")).table((await app.require("space")).tables.channel);
  await ch.settled; await ch.decided?.();
  const g = ch.rows().filter(r => r.key.startsWith("g/") && r.value);
  return { escrows: g.length, open: g.filter(r => { try { return !!node.glue.CraftworksCore.account_escrow_open(node.bytes(hex), node.bytes(r.value)); } catch { return false; } }).length };
}, neu.hex);
await A.ctx.close();
const A2 = await open(17691);
let got = null;
for (let i = 0; i < 12; i++) { got = await read(A2); if (got.escrows && got.open === got.escrows) break; await A2.p.waitForTimeout(5000); }
say("escrows of the account's keys, and those the new words open:", JSON.stringify(got));
say("RESULT", neu.opens && got.escrows > 0 && got.open === got.escrows ? "PASS" : "FAIL the new words do not open every key escrow");
await b.close();
