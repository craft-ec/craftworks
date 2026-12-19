// K8.7 A REMOVAL TAKES BACK EVERYTHING, on fx/fy (built on k85-two): fx registers, fy logs in with the words; fy
// makes a space; fy REMOVES fx — the key log's data key rotates, fy keeps the new seed, the account's tables move, the
// page loads again; the space swaps the account's member. (Header kept from admit.mjs:)
// ADMISSION, one rule (10-13), on fx/fy: A (fx) makes a space and a one-use code; B (fy) joins by it; A's page lets B in.
// THE LOOP CHECK: requests that must NOT be let in — B asking again from the epoch it holds, a request with no key of
// its own, a request naming B but carrying C's key, the same request again — and A's admit run repeatedly over them:
// the space's epoch must not move. Then A's page CLOSED: C (fy) asks by a second code and A's NODE lets it in; A's page
// reopened lets nobody in again (the node's record read).
//   node admit.mjs <fresh> [phase]
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { traced, traceDir, pageReady, until, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
let pageN = 0;
const [fresh, phase = "all"] = process.argv.slice(2);
// A PIN is the node's: each run its own (a PIN registered by an earlier run is taken).
const PIN = { a: `${fresh}1`, b: `${fresh}2`, c: `${fresh}3` };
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
// A on fx: registered — its WORDS captured as the dialog shows them once.
const A = await open(17691);
let words = null;
A.p.on("framenavigated", () => {});
const capture = setInterval(async () => { if (words) return; const w = await A.f.locator("form.words-once .shown li").allTextContents().catch(() => []); if (w.length >= 12) words = w.join(" "); }, 300);
const aDid = await step("A registers on fx", register(A, PIN.a, "alice"), 300000);
await A.ev(() => { window.__ev = []; app.on(e => /writers|reopen|table open|pins|directory|gather|sealing/i.test(`${e.step} ${e.what ?? ""}`) && window.__ev.push(`${e.t} ${e.step} ${String(e.what ?? "").slice(0, 140)}`)); });
clearInterval(capture);
say("A", aDid.slice(12, 20), "| words captured:", !!words);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, JSON.stringify(got)?.slice(0, 400)), ok || fails.push(what));
const tree = process.env.NO_TREE ? async () => ({ placed: true, members: 2, gens: ["-"], said: "no tree (control)" }) : u => u.ev(async () => {
  const t = await (await app.require("members")).account();
  const said = await t.reconcile();
  const ch = await (await app.require("storage")).table((await app.require("space")).tables.channel);
  const keys = ch.rows().map(r => r.key.slice(0, 2));
  return { said: JSON.stringify(said).slice(0, 240), placed: t.placed(), members: t.members().length, gens: t.generationNumbers(), o: keys.filter(k => k === "o/").length, d: keys.filter(k => k === "d/").length, g: keys.filter(k => k === "g/").length };
});
const a1 = await step("fx: the account's tree", tree(A), 300000);
check("fx makes the tree", a1.placed && a1.gens.length >= 1, a1);
await step("fx writes", A.ev(async () => (await (await app.require("storage")).table("pins")).put("k85a", "from fx")));
// fy: the same account by its WORDS.
const F = await open(17692);
const logs = { A: [], F: [] };
A.p.on("console", m => /pins|not saved|sealed|tables|directory|k85/i.test(m.text()) && logs.A.push(m.text().slice(0, 200)));
F.p.on("console", m => /pins|not saved|sealed|tables|directory|k85/i.test(m.text()) && logs.F.push(m.text().slice(0, 200)));
if ((await F.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) || (await F.f.getByRole("button", { name: "Log out" }).count())) {
  await F.f.getByRole("button", { name: "Log out" }).first().click({ force: true });
  await until("logged out", () => F.ev(async () => !(await (await app.require("auth")).check.strict())), 60000).catch(() => null);
  await F.p.goto("about:blank");
  await F.p.goto(site(17692) + "#/settings");
  await pageReady(F.p);
}
const dlg = F.f.locator(".auth-dialog");
await dlg.locator("[data-tab=login]").click();
await dlg.locator("button.swap[data-to=words]").click();
await dlg.locator("form.words textarea[name=words]").fill(words);
await dlg.locator("form.words input[name=pin]").fill(PIN.b);
await dlg.locator("form.words input[name=again]").fill(PIN.b);
await dlg.locator("form.words button[type=submit], form.words button:not([type])").first().click();
for (const end = Date.now() + CROSS_DEVICE_MS; Date.now() < end; ) { await F.p.waitForTimeout(5000); if (await F.ev(async () => (await (await app.require("space")).account())?.id).catch(() => null)) break; }
check("fy is the same account", (await F.ev(async () => (await (await app.require("space")).account())?.id).catch(() => null)) === aDid, null);
for (let i = 0; i < 24; i++) { if (await F.ev(async () => !!(await (await app.require("keys")).ready())).catch(() => false)) break; await F.p.waitForTimeout(5000); }
// fy writes its leaf (not placed yet); fx adds it; fy is placed.
const f1 = await step("fy: first reconcile", tree(F), 300000).catch(e => ({ ERR: e.message }));
say("fy first:", JSON.stringify(f1).slice(0, 300));
let a2 = null, f2 = null;
for (const end = Date.now() + CROSS_DEVICE_MS; Date.now() < end && !(f2?.placed && a2?.members === 2); ) {
  a2 = await step("fx reconciles", tree(A), 300000).catch(e => ({ ERR: e.message }));
  await F.p.waitForTimeout(8000);
  f2 = await step("fy reconciles", tree(F), 300000).catch(e => ({ ERR: e.message }));
}
check("fx adds fy: two members", a2?.members === 2, a2);
check("fy placed in the account's tree", !!f2?.placed, f2);
const read = await step("fy reads fx's row", F.ev(async ms => { for (const end = Date.now() + ms; Date.now() < end; ) { const v = (await (await app.require("storage")).table("pins")).rows().find(r => r.key === "k85a")?.value; if (v) return v; await new Promise(r => setTimeout(r, 5000)); } return null; }, CROSS_DEVICE_MS), CROSS_DEVICE_MS + 30000).catch(e => e.message);
check("fy reads what fx wrote", read === "from fx", read);
await step("fy writes", F.ev(async () => (await (await app.require("storage")).table("pins")).put("k85f", "from fy")));
const back = await step("fx reads fy's row", A.ev(async ms => { for (const end = Date.now() + ms; Date.now() < end; ) { const v = (await (await app.require("storage")).table("pins")).rows().find(r => r.key === "k85f")?.value; if (v) return v; await new Promise(r => setTimeout(r, 5000)); } return null; }, CROSS_DEVICE_MS), CROSS_DEVICE_MS + 30000).catch(e => e.message);
check("fx reads what fy wrote", back === "from fy", back);
// WHERE IT STOPS: each side's view of the account's devices, fy's own pins feed, fx's view of fy's.
const view = u => u.ev(async () => {
  const S = await app.require("storage");
  const nodes = await S.nodes().catch(e => "ERR " + e.message);
  const me = (await (await app.require("space")).account())?.self;
  const feeds = Array.isArray(nodes) ? await S.feedsOf("pins", nodes).catch(e => "ERR " + e.message) : null;
  const pins = await S.table("pins");
  const trace = (window.__trace ?? []).slice(-0);
  const mw = await (await app.require("membership")).writers().catch(e => "ERR " + e.message);
  const kr = await (await app.require("keys")).ready().catch(e => ({ ERR: e.message }));
  return { mlsWriters: Array.isArray(mw) ? mw.map(n => String(n).slice(0, 10)) : mw, mlsEpoch: kr?.epoch, mlsMembers: kr?.members?.length, me: String(me).slice(0, 10), nodes: Array.isArray(nodes) ? nodes.map(n => String(n).slice(0, 10)) : nodes, feeds: Array.isArray(feeds) ? feeds.map(f => ({ owner: String(f.owner).slice(0, 10), keys: f.rows.map(r => r.key) })) : feeds, merged: pins.rows().map(r => r.key), state: pins.state ?? null };
});
// (On failure: where it stops — each side's view.)
if (back !== "from fy") {
  say("fx view:", JSON.stringify(await view(A).catch(e => ({ ERR: e.message }))).slice(0, 1500));
  say("fy view:", JSON.stringify(await view(F).catch(e => ({ ERR: e.message }))).slice(0, 1500));
}
const gOf = u => u.ev(async () => (await (await app.require("storage")).table((await app.require("space")).tables.channel)).rows().filter(r => r.key.startsWith("g/")).length);
const g1 = await gOf(A).catch(() => -1);
await A.p.waitForTimeout(60000);
const g2 = await gOf(A).catch(() => -2);
check("no more key changes once both are placed (escrows over a minute)", g1 === g2, { g1, g2 });
// A SPACE fy makes before the removal, a row in it.
const sid = await step("fy makes a space", F.ev(async () => (await (await app.require("space")).create("server", "Rotation space")).id), 120000).catch(e => say("space:", e.message));
const board = (u, put) => u.ev(async ([id, put]) => {
  const sp = (await (await app.require("space")).mine()).find(x => x.id === id);
  if (!sp) return "NO SPACE";
  const t = await (await app.require("storage")).table((await app.require("space")).board(sp).messages, sp);
  await t.settled;
  if (put) await t.put(put[0], put[1]);
  return t.rows().filter(r => r.value).map(r => r.key);
}, [sid, put]).catch(e => "ERR " + e.message);
say("fy space rows before:", JSON.stringify(await board(F, ["rot-before", "written before the rotation"])));
const treeOf = u => u.ev(async id => {
  const sp = (await (await app.require("space")).mine()).find(x => x.id === id);
  const g = (await app.require("members")).group(sp);
  await g.reconcile();
  const me = await (await app.require("members")).me();
  return { placed: g.placed(), members: g.members().map(x => String(x).slice(0, 8)), me: String(me.id).slice(0, 8) };
}, sid).catch(e => ({ ERR: e.message }));
const t0 = await step("fy's space tree before", treeOf(F), 120000);
say("fy's space tree before:", JSON.stringify(t0));
const facts = u => u.ev(async () => {
  const node = await app.require("node"), auth = await app.require("auth");
  const s = await auth.check();
  const [dc, ic] = await Promise.all(["devices-wasm", "idlog-wasm"].map(n => app.require(n)));
  await auth.identity.readKeyLog(s.didBytes);
  const d = JSON.parse(node.core.account_devices_now(dc, ic, s.didBytes, null, true) ?? "null");
  const card = await (await app.require("directory")).card(s.did, { fresh: true });
  return { session: String(s.data).slice(0, 12), head: String(d?.data).slice(0, 12), seq: d?.seq, devices: d?.devices?.length, cardMember: !!card?.beekem, was: (card?.was ?? []).length };
}).catch(e => ({ ERR: e.message }));
say("fy before:", JSON.stringify(await facts(F)));
// AN OWN FILE before the removal (G2c 4a): fy uploads to the account's own files — its first salt the node's — and
// reads its row: keyed under the own salt numbered 0, which the removed fx holds.
const OWN_BYTES = 200000;
const ownFile = await step("fy uploads an own file", F.ev(async n => {
  const files = await app.require("files");
  const bytes = new Uint8Array(n).map((_, i) => (i * 2654435761) >>> 13);
  const ref = await files.put(new File([bytes], "k87-own.bin"), { space: null, inline: false, app: "drive" });
  const row = await files.rowOf(null, ref.id);
  return { id: ref.id, key: row?.key, n: row?.n };
}, OWN_BYTES), 600000).catch(e => ({ ERR: e.message }));
say("fy's own file before:", JSON.stringify(ownFile));
check("fy's own file keyed under the own first salt (n 0)", ownFile?.n === 0 && !!ownFile.key, ownFile);
// THE REMOVAL: fy removes fx with the words — its page loads again on the new key.
const fxNode = await A.ev(async () => (await (await app.require("membership")).nodes())?.find(n => n.me)?.key);
const fxIndex = await F.ev(async k => (await (await app.require("membership")).nodes())?.find(n => n.key === k)?.index, fxNode);
await step("fy removes fx", F.ev(async ([i, w]) => { const W = (await app.require("node")).glue.CraftworksCore.entropy_of(w); await (await app.require("membership")).remove(i, W); return true; }, [fxIndex, words]), 300000).catch(e => say("remove (the page loads again):", e.message.slice(0, 120)));
const after = await until("fy's rotation finished (its key log, its card)", async () => { const f = await facts(F); return f?.head && f.head === f.session && f.seq >= 1 && f.cardMember && f.was >= 1 ? f : null; }, 300000).catch(async () => facts(F));
say("fy after:", JSON.stringify(after));
check("the key log's data key rotated and fy holds it", after.head && after.head === after.session && after.seq >= 1, after);
check("fy's card at the new address names a member and keeps the replaced one", after.cardMember && after.was >= 1, after);
if (!after.cardMember) {
  const tr = await F.ev(() => new Promise(r => { const o = []; app.on(e => /card|member|directory|rotat|data key|account keys|ready|lifecycle|generation|not-yet|reload|adopt|moved|logged in|failed/i.test(`${e.step} ${e.what ?? ""}`) && o.push(`${e.t ?? ""} ${e.step}: ${String(e.what ?? "").slice(0, 240)}`)); setTimeout(() => r(o.slice(-60)), 50); })).catch(e => ["ERR " + e.message]);
  say("fy card trace:\n  " + tr.join("\n  "));
  // LATE or NEVER: the same facts again, one and three minutes on.
  const nodeNow = () => F.ev(() => new Promise(async r => { const n = await app.require("node"); const o = []; app.on(e => /written: card|card's tree|allowed: card|card:|members: me|account keys/i.test(`${e.step}: ${e.what ?? ""}`) && o.push(`${e.t ?? ""} ${e.step}: ${String(e.what ?? "").slice(0, 160)}`)); setTimeout(() => r({ inFlight: n.inFlight().slice(0, 6), waits: n.waits(6), card: o.slice(-25) }), 50); })).catch(e => ({ ERR: e.message }));
  say("fy node at the failure:", JSON.stringify(await nodeNow(), null, 1));
  for (const w of [60000, 120000]) { await F.p.waitForTimeout(w); say(`fy after +${w / 1000}s:`, JSON.stringify(await facts(F))); say(`fy node +${w / 1000}s:`, JSON.stringify(await nodeNow(), null, 1)); }
}
let t1 = null;
for (let i = 0; i < 12; i++) { t1 = await step("fy's space tree after", treeOf(F), 180000).catch(e => ({ ERR: e.message })); if (t1?.placed && !t1.members.includes(t0?.me)) break; await F.p.waitForTimeout(10000); }
say("fy's space tree after:", JSON.stringify(t1));
check("the space places the account's NEW member, the old one out", t1?.placed && t1.me !== t0?.me && !t1.members.includes(t0?.me), { t0, t1 });
let rows = await board(F, ["rot-after", "written after the rotation"]);
if (!Array.isArray(rows)) { say("fy write refused:", String(rows).slice(0, 200)); await F.p.waitForTimeout(60000); rows = await board(F, ["rot-after", "written after the rotation"]); say("fy write +60s:", JSON.stringify(rows).slice(0, 200)); }
check("fy reads the space's rows before and after", Array.isArray(rows) && rows.includes("rot-before") && rows.includes("rot-after"), rows);
const fxNow = await step("fx status", A.ev(async () => (await (await app.require("keys")).ready())?.removed ?? "no status"), 30000).catch(e => "ERR " + e.message);
say("fx (removed) status:", JSON.stringify(fxNow));

// R6 (KEYS SOUND 3): THE REMOVED DEVICE reads nothing written after and its writes are not read; a device logged in by
// the words AFTER the removal reads before and after. Each "not read" with its control (the same reader reads a row
// from before), and every read asked again for a bounded time (a "not there" at once proves nothing).
const pinOf = (u, key, ms) => u.ev(async ([key, ms]) => {
  for (const end = Date.now() + ms; ; ) {
    const v = await (await app.require("storage")).table("pins").then(t => t.rows().find(r => r.key === key)?.value ?? null, e => "ERR " + e.message);
    if (v || Date.now() > end) return v;
    await new Promise(r => setTimeout(r, 5000));
  }
}, [key, ms]).catch(e => "ERR " + e.message);
const spaceSees = (u, key, ms) => u.ev(async ([id, key, ms]) => {
  for (const end = Date.now() + ms; ; ) {
    const sp = (await (await app.require("space")).mine().catch(() => [])).find(x => x.id === id);
    const rows = sp ? await (await app.require("storage")).table((await app.require("space")).board(sp).messages, sp).then(async t => (await t.settled, t.rows().filter(r => r.value).map(r => r.key)), () => []) : [];
    if (rows.includes(key) || Date.now() > end) return rows.includes(key);
    await new Promise(r => setTimeout(r, 5000));
  }
}, [sid, key, ms]).catch(() => false);
await step("fy writes after the removal", F.ev(async () => (await (await app.require("storage")).table("pins")).put("k87-after", "from fy, after fx was removed")));
check("the removed fx reads none of the account's rows written after", (await pinOf(A, "k87-after", 90000)) !== "from fy, after fx was removed", null);
// (No control on fx's side: a removed device FORGETS everything — keys.js "REMOVED" — so "reads nothing after" is
// decided by the design; the stayers' checks below are the ones that can fail.)
check("the removed fx reads none of the space's rows written after", !(await spaceSees(A, "rot-after", 90000)), null);
// THE OWN FILE AFTER THE REMOVAL (G2c 4a unit d): the own salt rotated by the nodes (n ≥ 1, made after a removal) and
// the file re-keyed under it by fy's node — not left under salt 0, which the removed fx holds — and still whole on fy
// (the 15-minute re-key limit, REKEY_MS).
const ownAfter = await step("fy's own file re-keyed", F.ev(async ([id, n, ms]) => {
  const files = await app.require("files");
  const t = await (await app.require("storage")).table("files");
  let last = null;
  for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 10000))) {
    await t.settled;
    const salt = (() => { try { return JSON.parse(t.rows().find(r => r.key === "salt")?.value ?? "null"); } catch { return null; } })();
    const row = await files.rowOf(null, id);
    last = { salt: salt && { n: salt.n, removals: salt.removals }, row: row && { n: row.n, key: row.key } };
    if (!(salt?.n >= 1 && row?.n === salt.n)) continue;
    // (Read until whole or the deadline: the copy's pieces were just put by the node — a read "not found (yet)" is
    // read again, kept as the last answer. Live k87-rot 12-14 on 92c2f8b: re-keyed by 22:09:03, the one read then threw.)
    try {
      const got = await files.get(await files.current({ id, key: row.key, root: row.root, in: null, size: n }));
      return { ...last, whole: got?.size === n || got?.byteLength === n || got?.length === n };
    } catch (e) {
      last = { ...last, readErr: String(e?.message ?? e).slice(0, 200) };
    }
  }
  return last;
}, [ownFile?.id, OWN_BYTES, 960000]), 1000000).catch(e => ({ ERR: e.message }));
say("fy's own file after:", JSON.stringify(ownAfter));
check("the own salt rotated on the removal (n ≥ 1, made after it)", ownAfter?.salt?.n >= 1 && ownAfter.salt.removals >= 1, ownAfter);
check("fy's own file re-keyed under it — not under the salt fx holds — and whole", ownAfter?.row?.n === ownAfter?.salt?.n && ownAfter?.row?.key !== ownFile?.key && ownAfter?.whole === true, { before: ownFile, after: ownAfter });
const fxWrote = await A.ev(async () => (await (await app.require("storage")).table("pins")).put("k87-gone", "from fx, after its removal").then(() => "written", e => "refused: " + e.message)).catch(e => "refused: " + e.message);
say("fx's write after its removal:", fxWrote);
check("fy does not read what the removed fx writes after", (await pinOf(F, "k87-gone", 90000)) === null, fxWrote);
check("fy still reads what fx wrote as a member (its rows adopted before the removal)", (await pinOf(F, "k85a", 30000)) === "from fx", null);
// THE WORDS AFTER: a third device (fz) logs in by the words once the data key has rotated.
const Z = await open(17693);
if ((await Z.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) || (await Z.f.getByRole("button", { name: "Log out" }).count())) {
  await Z.f.getByRole("button", { name: "Log out" }).first().click({ force: true });
  await until("logged out", () => Z.ev(async () => !(await (await app.require("auth")).check.strict())), 60000).catch(() => null);
  await Z.p.goto("about:blank");
  await Z.p.goto(site(17693) + "#/settings");
  await pageReady(Z.p);
}
const zd = Z.f.locator(".auth-dialog");
await zd.locator("[data-tab=login]").click();
await zd.locator("button.swap[data-to=words]").click();
await zd.locator("form.words textarea[name=words]").fill(words);
await zd.locator("form.words input[name=pin]").fill(PIN.c);
await zd.locator("form.words input[name=again]").fill(PIN.c);
await zd.locator("form.words button[type=submit], form.words button:not([type])").first().click();
for (const end = Date.now() + CROSS_DEVICE_MS; Date.now() < end; ) { await Z.p.waitForTimeout(5000); if (await Z.ev(async () => (await (await app.require("space")).account())?.id).catch(() => null)) break; }
check("fz (words, after the removal) is the same account", (await Z.ev(async () => (await (await app.require("space")).account())?.id).catch(() => null)) === aDid, null);
check("fz reads the account's rows from before and after", (await pinOf(Z, "k85a", CROSS_DEVICE_MS)) === "from fx" && (await pinOf(Z, "k87-after", CROSS_DEVICE_MS)) === "from fy, after fx was removed", null);
check("fz does not read what the removed fx wrote after", (await pinOf(Z, "k87-gone", 30000)) === null, null);
check("fz reads the space's rows from before and after", (await spaceSees(Z, "rot-before", CROSS_DEVICE_MS)) && (await spaceSees(Z, "rot-after", CROSS_DEVICE_MS)), null);
// A LATER DEVICE TAKES THE OWN FILES (G2c 4a): fz's node, on its first account mark, reads the account's own files once
// and TAKES the rows fy's node re-keyed — fy's node serves its new pieces only once another node fetched them (FOUNDATION
// §3). Then fy's page reads its own file whole, and so does fz's.
const ownWhole = (P, ms) => P.ev(async ([id, n, ms]) => {
  const files = await app.require("files");
  let last = null;
  for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 10000))) {
    const row = await files.rowOf(null, id);
    if (!(row?.n >= 1)) { last = { row: row && { n: row.n } }; continue; }
    try {
      const got = await files.get(await files.current({ id, key: row.key, root: row.root, in: null, size: n }));
      return { n: row.n, whole: got?.size === n || got?.byteLength === n || got?.length === n };
    } catch (e) {
      last = { n: row.n, readErr: String(e?.message ?? e).slice(0, 200) };
    }
  }
  return last;
}, [ownFile?.id, OWN_BYTES, ms]).catch(e => ({ ERR: e.message }));
const fzOwn = await ownWhole(Z, CROSS_DEVICE_MS);
say("fz reads fy's own file:", JSON.stringify(fzOwn));
check("fz reads the own file re-keyed on fy, whole", fzOwn?.whole === true, fzOwn);
const fyOwn = await ownWhole(F, CROSS_DEVICE_MS);
say("fy reads its own file once fz joined:", JSON.stringify(fyOwn));
check("fy reads its own file whole once another device of the account joined", fyOwn?.whole === true, fyOwn);
say("RESULT", fails.length ? `FAIL ${fails.join("; ")}` : "PASS");
await b.close();
