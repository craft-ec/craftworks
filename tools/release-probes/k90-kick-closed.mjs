// K90 KICK WITH EVERY PAGE CLOSED, on fx/fy/fz: A (fz — a node under freenet's 64-per-app background cap) owner, B (fy)
// and C (fx) members; A uploads a file; A KICKS B and
// every A and C page closes at once. With no A or C page open, a NODE takes B out of the space's tree and re-keys its
// files: their feeds change while closed (raw GETs from B's page), then C, reopened, reads (no reconcile) B out and the
// file under the new salt.   node k90-kick-closed.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, nodeTrace, pageReady, until, nodeTraceRaw, CROSS_DEVICE_MS, REKEY_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
let pageN = 0;
const [fresh, phase = "all"] = process.argv.slice(2);
// A PIN is the node's: each run its own (a PIN registered by an earlier run is taken).
const PIN = { a: `${fresh}1`, b: `${fresh}2`, c: `${fresh}3`, z: `${fresh}4` };
const site = port => `http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}`;
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const wait = ms => new Promise(r => setTimeout(r, ms));
const wants = new Map();
// (PER NODE: each node serves its own last copy of the site — 10-28, fx's update never reached fy or fz — so a page must
// run what ITS node serves, published there too.)
const wantV = port => { if (!wants.has(port)) wants.set(port, fetch(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/manifest.json`).then(r => r.arrayBuffer()).then(b => crypto.subtle.digest("SHA-256", b)).then(h => Buffer.from(h).toString("hex").slice(0, 12))); return wants.get(port); };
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
  if ((await u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) || (await u.f.getByRole("button", { name: "Log out", exact: true }).count())) {
    await u.f.getByRole("button", { name: "Log out", exact: true }).first().click({ force: true });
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
  // (NOT logged in after it: what the dialog says and the page's own auth trace — 10-29, two registrations failed.)
  if (!(await u.ev(async () => !!(await (await app.require("space")).account())).catch(() => false))) {
    say(handle, "registration did not finish — the dialog:", JSON.stringify((await u.f.locator(".auth-dialog").innerText().catch(() => "?")).slice(0, 500)));
    say(handle, "its trace:\n  " + (await u.ev(() => new Promise(r => { const o = []; app.on(e => /auth|register|identity|provision|signer|account|login|session|failed|refus/i.test(`${e.step} ${e.what ?? ""}`) && o.push(`${e.t ?? ""} ${e.step}: ${String(e.what ?? "").slice(0, 220)}`)); setTimeout(() => r(o.slice(-40)), 50); })).catch(e => ["ERR " + e.message])).join("\n  "));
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
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, JSON.stringify(got)?.slice(0, 500)), ok || fails.push(what));
const A = await open(17693);
const aDid = await step("A registers on fz", register(A, PIN.a, "alice"), 300000);
const B = await open(17692);
const bDid = await step("B registers on fy", register(B, PIN.b, "bob"), 300000);
const C = await open(17691);
const cDid = await step("C registers on fx", register(C, PIN.c, "carol"), 300000);
say("A", aDid.slice(12, 20), "B", bDid.slice(12, 20), "C", cDid.slice(12, 20));
const sid = await step("A makes a space", A.ev(async () => (await (await app.require("space")).create("server", "Kick space")).id), 120000).catch(e => say("space:", e.message));
const spOf = `(await (await app.require("space")).mine()).find(s => s.id === id)`;
const invite = () => A.ev(async id => { const sp = (await (await app.require("space")).mine()).find(s => s.id === id); return (await app.require("conversation")).createInvite(sp, { uses: 1 }); }, sid);
await step("B joins", B.ev(async c => (await app.require("conversation")).join(c), await invite()), 180000).catch(e => say("B join:", e.message));
await step("C joins", C.ev(async c => (await app.require("conversation")).join(c), await invite()), 180000).catch(e => say("C join:", e.message));
const treeOf = (u, reconcile = true) => u.ev(async ([id, reconcile]) => {
  const sp = (await (await app.require("space")).mine()).find(x => x.id === id);
  if (!sp) return { placed: false, members: [], ERR: "not in my spaces" };
  const g = (await app.require("members")).group(sp);
  if (reconcile) await g.reconcile(); else await g.sync();
  const me = await (await app.require("members")).me();
  return { placed: g.placed(), members: g.members().map(x => String(x).slice(0, 8)), me: String(me.id).slice(0, 8) };
}, [sid, reconcile]).catch(e => ({ ERR: e.message }));
let tA = null, tB = null, tC = null;
for (const end = Date.now() + CROSS_DEVICE_MS; Date.now() < end; ) {
  [tA, tB, tC] = [await treeOf(A), await treeOf(B), await treeOf(C)];
  if (tA?.members?.length === 3 && tB?.placed && tC?.placed) break;
  await wait(10000);
}
check("A's tree places A, B and C", tA?.members?.length === 3 && [tB?.me, tC?.me].every(m => tA.members.includes(m)), { tA, tB, tC });
// (10-31, release98: A's tree listed all three while B's and C's own pages were never placed — checked apart.)
check("B and C are placed, by their own pages", tB?.placed === true && tC?.placed === true, { tB, tC });
// A FILE in the space (not inline: its pieces are what a re-key moves).
const fileRef = await step("A uploads a file", A.ev(async id => { const sp = (await (await app.require("space")).mine()).find(s => s.id === id); const body = new Uint8Array(200000).map((_, i) => (i * 31) & 255); return (await app.require("files")).put(new Blob([body]), { space: sp, app: "probe", inline: false }); }, sid), 300000).catch(e => ({ ERR: e.message }));
const filesOf = u => u.ev(async id => {
  const sp = (await (await app.require("space")).mine()).find(s => s.id === id);
  if (!sp) return "NO SPACE";
  const S = await app.require("storage"), sn = (await app.require("space")).tableOf(sp, "files");
  const t = await S.table(sn, sp); await t.settled;
  const salt = t.rows().find(r => r.key === "salt" && r.value);
  const files = t.rows().filter(r => r.value && !r.key.startsWith("salt")).map(r => { try { const v = JSON.parse(r.value); return { key: r.key.slice(0, 10), n: v.n }; } catch { return { key: r.key.slice(0, 10) }; } });
  return { salt: salt ? JSON.parse(salt.value).n : null, files };
}, sid).catch(e => "ERR " + e.message);
let f0 = null;
for (const end = Date.now() + CROSS_DEVICE_MS; Date.now() < end; ) { f0 = await filesOf(C); if (f0?.files?.length) break; await wait(10000); }
check("C sees the file under the space's salt", f0?.files?.length >= 1 && f0.files[0].n === f0.salt, { f0, fileRef: JSON.stringify(fileRef).slice(0, 120) });
// THE FEEDS WATCHED: A's and C's own feeds of the space's key operations and files.
const feedsOf = u => u.ev(async id => {
  const sp = (await (await app.require("space")).mine()).find(s => s.id === id);
  const n = await app.require("node"), S = await app.require("storage"), sx = (await app.require("space")).tableOf(sp, "files");
  return (await S.own()).filter(x => x.app === sx || /keyops$/.test(x.app)).map(x => ({ app: x.app.slice(-8), id: n.hex(x.id) }));
}, sid).catch(e => [{ ERR: e.message }]);
const watched = [...(await feedsOf(A)).map(f => ({ ...f, who: "A" })), ...(await feedsOf(C)).map(f => ({ ...f, who: "C" }))];
say("watched feeds:", JSON.stringify(watched.map(w => `${w.who}:${w.app}:${String(w.id).slice(0, 8)}`)));
const fp = () => B.ev(async ids => { const n = await app.require("node"); const out = {}; for (const c of ids) { const j = JSON.stringify(await n.ask(n.core.frames_get(n.bytes(c))[1], x => x.id === c, "raw get", 10000).catch(() => null)); out[c] = j ? Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(j)))).slice(0, 4).map(x => x.toString(16).padStart(2, "0")).join("") : null; } return out; }, watched.map(w => w.id)).catch(e => ({ ERR: e.message }));
// A BASELINE ONCE THE FEEDS ARE STILL (10-29: A's upload, still spreading, counted as the node's work): two equal
// reads in a row, before the kick.
let base = await fp();
for (let end = Date.now() + 180000; Date.now() < end; ) {
  await wait(15000);
  const again = await fp();
  if (JSON.stringify(again) === JSON.stringify(base)) break;
  base = again;
}
// (K90_QUIET_MS: the space left alone this long first — a kick on nodes that have been quiet, their unused operations
// saved (`duty::SAVED_MAX`), beside the default's kick in the same minutes as the joins.)
if (process.env.K90_QUIET_MS) { say("quiet for", Number(process.env.K90_QUIET_MS) / 1000, "s"); await wait(Number(process.env.K90_QUIET_MS)); }
// THE KICK — then every A and C page closed.
const tKick = Date.now();
await step("A kicks B", A.ev(async ([id, did]) => { const sp = (await (await app.require("space")).mine()).find(s => s.id === id); return (await (await app.require("moderation")).of(sp)).remove(did); }, [sid, bDid]), 180000).catch(e => say("kick:", e.message));
await A.p.goto("about:blank");
await C.p.goto("about:blank");
const tClosed = Date.now();
say("closed", Math.round((tClosed - tKick) / 1000), "s after the kick began");
// WAITED ON THE FILES FEED MOVING from the still baseline, then STILL again (the node's new salt and the row it
// re-keyed — one wake-up, one or two updates; 10-29: waiting for two sat out the deadline). Deadline REKEY_MS (a file re-key).
const changes = {}, last = { ...base };
let filesMoved = false;
for (let end = Date.now() + REKEY_MS; Date.now() < end; ) {
  await wait(10000);
  const now = await fp();
  let movedNow = false;
  for (const w of watched) if (now[w.id] && last[w.id] && now[w.id] !== last[w.id]) { changes[w.id] = (changes[w.id] ?? 0) + 1; last[w.id] = now[w.id]; movedNow = true; say("moved:", `${w.who}:${w.app}`, Math.round((Date.now() - tKick) / 1000), "s after the kick"); }
  // DONE when A's NODE says it re-keyed this space's files (its trace, read with no page: this run's space is new, so
  // no line of an earlier run can match) — not when the tables go quiet (10-31: the key change moved them, went
  // quiet for 10 s, and the files' re-key came on the node's next pass, after the checks).
  if (nodeTraceRaw(17693).some(l => l.includes(`decided files-rekeyed [${String(sid).slice(0, 12)}]`))) {
    say("A's node re-keyed the space's files", Math.round((Date.now() - tKick) / 1000), "s after the kick");
    break;
  }
  // (Or C's node re-keyed them and A's node READ THEM BACK — its new pieces held there too, where C's page reads them:
  // FOUNDATION §3 "A NODE's NEW PIECES ARE TAKEN BY ANOTHER NODE", 11-27.)
  if (nodeTraceRaw(17693).some(l => l.includes(`decided files-taken [${String(sid).slice(0, 12)}]`))) {
    say("A's node read back the files C's node re-keyed", Math.round((Date.now() - tKick) / 1000), "s after the kick");
    break;
  }
  filesMoved ||= watched.some(w => !/keyops$/.test(w.app) && changes[w.id]);
}
// C REOPENED: what the nodes wrote, read (merged, no reconcile of its own first).
await C.p.goto(site(17691) + "#/settings");
await pageReady(C.p);
// (Asked again for a bounded time — a single read right after a reload proves nothing: 11-05, release103, C read the
// tree 24 s after A's node removed B, once, and still held B; every later check of the run passed.)
// (Asked until what is CHECKED holds — B out, A and C in — never until B alone is out: 11-27, v460 on fx, C's first
// read merged on a list read short — 1 act of 5 — its own add waiting on an act not read yet; that read stopped the
// loop, "B out" true of a tree placing A alone.) The FIRST read merges (`sync`); each read after reads the tree as the
// page holds it, no merge asked: only the page merging again by itself — a waiting operation merged when what it waits
// on arrives (`members` `waitsFollowed`) — places C.
const outOk = t => !!t?.members && !t.members.includes(tB?.me) && t.members.includes(tA?.me) && t.members.includes(tC?.me);
const heldOf = u => u.ev(async id => {
  const sp = (await (await app.require("space")).mine()).find(x => x.id === id);
  if (!sp) return { placed: false, members: [], ERR: "not in my spaces" };
  const g = (await app.require("members")).group(sp);
  const me = await (await app.require("members")).me();
  return { placed: g.placed(), members: g.members().map(x => String(x).slice(0, 8)), me: String(me.id).slice(0, 8), held: true };
}, sid).catch(e => ({ ERR: e.message }));
let tK = null;
const reads = [];
for (let end = Date.now() + CROSS_DEVICE_MS, first = true; ; first = false) {
  tK = first ? await treeOf(C, false) : await heldOf(C);
  reads.push(`${tK?.held ? "held" : "merged"}:${(tK?.members ?? []).length}`);
  if (outOk(tK) || Date.now() > end) break;
  await new Promise(r => setTimeout(r, 10000));
}
check("B is out of the space's tree (read by C, no reconcile)", outOk(tK), { tK, b: tB?.me, reads });
// (C's view WAITED for, not read once: the node's re-key reaches another node over seconds — 10-31: read 11 s after the
// node's `files-rekeyed`, C held the new salt and a pending row while the file's own row was still on its way.)
// (At least one file row: 11-01, `.every` over none was true while the file's row was still on its way.)
const rekeyed = f => { const ks = f?.files?.filter(x => x.key.startsWith("k/")) ?? []; return f?.salt > f0?.salt && ks.length > 0 && ks.every(x => x.n === f.salt); };
const f1 = await until("C reading the file re-keyed", async () => { const f = await filesOf(C); return rekeyed(f) ? f : null; }, REKEY_MS).catch(async () => filesOf(C));
check("the file is re-keyed under a new salt", rekeyed(f1), { f0, f1 });
// C — on another node — READS the file as it is now (its re-keyed pieces fetched over the network): the bytes A put.
// (Waited for, bounded: its re-keyed pieces reach C's node over seconds — "not found on the network (yet)" read once.)
const readOnce = () => C.ev(async ref => {
  const F = await app.require("files");
  const got = new Uint8Array(await (await F.get(await F.current(ref))).arrayBuffer());
  return { size: got.length, same: got.length === 200000 && got.every((x, i) => x === ((i * 31) & 255)), ref: JSON.stringify(await F.current(ref)).slice(0, 120) };
}, fileRef).catch(e => ({ ERR: e.message }));
const readBack = await until("C reading the re-keyed file's bytes", async () => { const r = await readOnce(); return r?.same ? r : null; }, REKEY_MS).catch(readOnce);
check("C reads the file's bytes after the re-key (from another node)", readBack?.same === true, readBack);
// THE NODES' OWN RECORD (always): what each node's rounds decided — the judge of who did it.
const nodeOf = u => u.ev(async () => (await (await app.require("auth")).identity.upkeepStatus())?.upkeep ?? null).catch(e => ({ ERR: e.message }));
const cNode = await nodeOf(C);
say("C's node:", JSON.stringify(cNode));
const tReopenA = Date.now();
await A.p.goto(site(17693) + "#/settings");
await pageReady(A.p);
const aNode = await nodeOf(A);
say("A's node:", JSON.stringify(aNode));
say("node traces:", "A (fz)", await nodeTrace(A, "A-fz", TRACE), "line(s); C (fx)", await nodeTrace(C, "C-fx", TRACE), "line(s)");
const spHex = await C.ev(async id => (await (await app.require("space")).mine()).find(s => s.id === id)?.id ?? null, sid).catch(() => null);
const after = d => (d?.decided ?? []).filter(x => x.at >= Math.floor(tKick / 1000) * 1000 && (!spHex || x.space === spHex || x.space?.startsWith?.(String(spHex).slice(0, 12))));
const decided = [...after(aNode).map(x => ({ node: "A", ...x })), ...after(cNode).map(x => ({ node: "C", ...x }))];
// (Who took B out is reported, not judged: B's own page — open, for the raw reads — takes its member out when kicked;
// otherwise a node does. That B is out is checked above.)
say("B taken out by:", decided.some(x => x.step === "keys-reconciled" && /1 removed/.test(x.why ?? "")) ? "a node" : "B's own page (kicked, it leaves)");
// (By the nodes' own lines naming this run's space — new, so only its kick re-keys it — never by the step's time: a step
// carries its WAKE-UP's, and a re-key done in the period the kick fell in says one from before the kick — 12-23, done 23 s
// after it.)
const rekeyedBy = [["A", 17693], ["C", 17691]].filter(([, port]) => nodeTraceRaw(port).some(l => l.includes(`decided files-rekeyed [${String(sid).slice(0, 12)}]`))).map(([w]) => w);
say("files re-keyed by the node of:", rekeyedBy.join(", ") || "none");
check("a NODE re-keyed the space's files (files-rekeyed, after the kick)", rekeyedBy.length > 0, decided.map(x => `${x.node} ${x.step}: ${String(x.why).slice(0, 90)}`));
// A's PAGE did no key change after the kick (its whole trace, on file).
const fsm = await import("node:fs");
const aTrace = (() => { try { return fsm.readFileSync(`${TRACE}/17693-1.trace`, "utf8"); } catch { return ""; } })();
const tag = String(spHex ?? "").slice(0, 12), closedAt = new Date(tClosed).toISOString().slice(11, 23); // (to the ms: a step in the second it closed in was the open page's, 12-24; from the page CLOSED: while open it may reconcile — 10-30, a kick of 8 s)
const reopened = new Date(tReopenA).toISOString().slice(11, 23);
const pageAfter = aTrace.split("\n").filter(l => l.slice(0, 12) >= closedAt && l.slice(0, 12) < reopened && l.includes(tag) && /keys-reconciled|keys-tree-entered/.test(l));
check("A's page made no key change after the kick (its trace)", pageAfter.length === 0, pageAfter.slice(0, 3));
say("RESULT", fails.length ? "FAIL " + fails.join("; ") : "PASS");
await b.close();
process.exit(0);
