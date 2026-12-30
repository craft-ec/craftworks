// AN ITEM'S HISTORY ACROSS A KEY CHANGE (12-24, 5bd8da91): A (fx), B (fy) and C (fz) in one space. A writes a note and
// edits it twice, removes C — the space's key moves, so A's table is sealed again under another key — and edits it once
// more. A page of B's opened only then (it holds none of the old blocks) reads the note's History: every version from
// before the removal, with its text. Then A's tables are kept (`keep.now`), on the page that wrote and on one opened
// afresh: nothing of that table's history lost, unkeyed or damaged. On 49cfd5f9 the old trees are looked for at addresses
// made from the new key.
//   node k97-history-after-removal.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
let pageN = 0;
const [fresh] = process.argv.slice(2);
const PIN = { a: `${fresh}1`, b: `${fresh}2`, c: `${fresh}3` };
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
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, JSON.stringify(got)?.slice(0, 900)), ok || fails.push(what));
const TEXT = ["one: as first written", "two: the first edit", "three: the second edit", "four: after C was removed"];

const A = await open(17691);
const aDid = await step("A registers on fx", register(A, PIN.a), 420000);
let B = await open(17692);
const bDid = await step("B registers on fy", register(B, PIN.b), 420000);
const C = await open(17693);
const cDid = await step("C registers on fz", register(C, PIN.c), 420000);
say("A", aDid.slice(12, 20), "B", bDid.slice(12, 20), "C", cDid.slice(12, 20));
const sid = await step("A makes a space", A.ev(async () => (await (await app.require("space")).create("server", "History space")).id));
const invite = () => A.ev(async id => { const sp = (await (await app.require("space")).mine()).find(s => s.id === id); return (await app.require("conversation")).createInvite(sp, { uses: 1 }); }, sid);
for (const [who, u] of [["B", B], ["C", C]]) await step(`${who} joins`, u.ev(async c => (await app.require("conversation")).join(c), await invite())).catch(e => say(who, "join:", e.message));
const treeOf = u => u.ev(async id => {
  const sp = (await (await app.require("space")).mine()).find(x => x.id === id);
  if (!sp) return { placed: false, members: [], ERR: "not in my spaces" };
  const g = (await app.require("members")).group(sp);
  await g.reconcile();
  return { placed: g.placed(), members: g.members().map(x => String(x).slice(0, 8)), me: String((await (await app.require("members")).me()).id).slice(0, 8) };
}, sid).catch(e => ({ ERR: e.message }));
const each = { every: 10000, each: 120000, said: say };
let t = {};
await until("A, B and C placed", async () => ((t = { A: await treeOf(A), B: await treeOf(B), C: await treeOf(C) }), t.A.members?.length === 3 && t.B.placed && t.C.placed), CROSS_DEVICE_MS, each).catch(e => say(e.message));
check("A's tree places A, B and C, and each its own page", t.A.members?.length === 3 && t.B.placed === true && t.C.placed === true, t);
// (B away while the note is written: its page shows it only once all of this is done.)
await B.p.close();

// The key A's note table writes under: its generation, as the table itself holds it.
const keyOf = () => A.ev(async id => {
  const sp = (await (await app.require("space")).mine()).find(s => s.id === id);
  const t = await (await app.require("storage")).table((await app.require("space")).board(sp).messages, sp);
  return t.sealing?.epoch ?? null;
}, sid).catch(e => `ERR ${e.message}`);
const moved = () => Number.isInteger(k0) && Number.isInteger(k1) && k1 >= 0 && k1 !== k0;
const ref = await step("A writes a note", A.ev(async ([id, body]) => (await app.require("items")).submit({ board: id, kind: "note", title: "History", body, audience: "members" }), [sid, TEXT[0]]));
const edit = body => A.ev(async ([ref, body]) => void (await (await app.require("items")).editItem(ref, body, { title: "History" })), [ref, body]);
await step("A edits it", edit(TEXT[1]));
await step("A edits it again", edit(TEXT[2]));
const historyOf = u => u.ev(async ref => (await (await app.require("items")).history(ref)).map(v => v.body), ref).catch(e => [`ERR ${e.message}`]);
say("A's own page, before the removal, reads:", JSON.stringify(await step("A reads its history", historyOf(A))));

const k0 = await keyOf();
await step("A removes C", A.ev(async ([id, did]) => { const sp = (await (await app.require("space")).mine()).find(s => s.id === id); return (await (await app.require("moderation")).of(sp)).remove(did); }, [sid, cDid]));
const outOk = x => !!x?.members && !x.members.includes(t.C.me) && x.members.includes(t.A.me) && x.members.includes(t.B.me);
let tK = null, k1 = null;
await until("C out, and the key moved", async () => ((tK = await treeOf(A)), (k1 = await keyOf()), outOk(tK) && moved()), CROSS_DEVICE_MS, each).catch(e => say(e.message));
check("C is out of the space, and its key moved", outOk(tK) && moved(), { k0, k1, tK });
await step("A edits it after the removal", edit(TEXT[3]));
say("A's table writes with epoch", await keyOf());

// B, ON A PAGE OPENED ONLY NOW.
B = await open(17692);
const now = await until("B reads the note as it is now", () => B.ev(async ref => { const it = await (await app.require("items")).get(ref); return it?.body?.startsWith("four") ? it.body : null; }, ref), CROSS_DEVICE_MS, each).catch(e => (say(e.message), null));
check("B reads the note as it is now", now === TEXT[3], now);
// (Every read said. Old blocks come over the network: asked again for a bounded time, the first complete read ends it.)
const missing = got => TEXT.slice(0, 3).filter(x => !got.includes(x));
let got = [], reads = 0;
await until("B reads every version from before the removal", async () => ((got = await historyOf(B)), say(`B's read ${++reads} of its history:`, JSON.stringify(got)), missing(got).length === 0), CROSS_DEVICE_MS, each).catch(e => say(e.message));
check("B reads every version from before the removal", missing(got).length === 0, { reads, got, missing: missing(got) });
const shown = await step("B opens History", B.ev(async ref => {
  const it = await (await app.require("items")).get(ref);
  await (await app.require("history")).open(document.body, ref, { current: it });
  return [...document.querySelectorAll("dialog.cw-history .v .b")].map(x => x.textContent);
}, ref)).catch(e => [`ERR ${e.message}`]);
check("B's History dialog shows them", missing(shown).length === 0, shown);

// KEPT, by the page that wrote it and by one opened afresh.
// (The button asks a table's old versions once a day only: the page opened afresh is asked for them by the table itself.)
const kept = (u, old = false) => u.ev(async ([id, old]) => {
  const sp = (await (await app.require("space")).mine()).find(s => s.id === id);
  const S = await app.require("space");
  const name = S.board(sp).messages;
  await (await app.require("storage")).table(name, sp); // (open here: what is kept is what this page has open)
  if (old) { const ts = (await (await app.require("storage")).ownAnswered()).tables; const t = ts.find(x => x.app === name); return { of: ts.length, errors: t ? [] : [ts.map(x => x.app)], table: t ? [{ ...(await t.keep({ history: true })), ids: undefined }] : [] }; }
  const all = await (await app.require("keep")).now();
  return { of: all.length, errors: all.filter(x => x.error).map(x => `${x.name}: ${x.error}`), table: all.filter(x => x.name === name) };
}, [sid, old]);
// (The button copies a table as it is now; its old versions are the daily keeping's: `old`.)
const whole = (r, old = false) => r.table?.length === 1 && !r.table[0].error && (!old || r.table[0].history > 0) && ["lost", "unkeyed", "damaged"].every(k => r.table[0][k] === 0);
const k = await step("A keeps its tables", kept(A), 900000).catch(e => ({ ERR: e.message }));
check("kept by the page that wrote it: lost 0, unkeyed 0, damaged 0", whole(k), k);
await A.p.close();
const A2 = await open(17691);
const k2 = await step("A keeps its tables, on a page opened afresh", kept(A2, true), 900000).catch(e => ({ ERR: e.message }));
check("kept by a page opened afresh: lost 0, unkeyed 0, damaged 0", whole(k2, true), k2);
say("RESULT", fails.length ? "FAIL " + fails.join("; ") : "PASS");
await b.close();
process.exit(0);
