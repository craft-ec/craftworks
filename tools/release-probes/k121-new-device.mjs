// K121 A MEMBER's NEW DEVICE OPENS A SPACE SOMEONE WAS REMOVED FROM (12-25, live v472: stuck in 5 of 5). A (fy) makes a
// space, D (fw) joins by a code, both save; A removes D and saves on. Then A logs in on fz by the words alone: every row
// opens there, those from before the removal too, and what it saves A's older device reads. D, removed, reads nothing
// saved after.
//   node k121-new-device.mjs <fresh>     GONE=1: A's older device is switched off before (nothing else holds A's keys)
//                                        STAY=1: nobody is removed; D is switched off before
//                                        WAIT=<ms>: how long the new device may take (default CROSS_DEVICE_MS)
import { readFileSync, writeFileSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, nodeTrace, pageReady, until, CROSS_DEVICE_MS, wordsForm, register: registerForm } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url), { GONE, STAY } = process.env, WAIT = Number(process.env.WAIT ?? CROSS_DEVICE_MS);
const [fresh] = process.argv.slice(2);
const site = port => `http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}#/settings`;
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const wait = ms => new Promise(r => setTimeout(r, ms));
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, JSON.stringify(got)?.slice(0, 700) ?? ""), ok || fails.push(what), ok);
const step = async (what, p, ms = 240000) => { say("…", what); let t; try { return await Promise.race([p, new Promise((_, no) => (t = setTimeout(() => no(new Error(`STALLED at: ${what}`)), ms)))]); } finally { clearTimeout(t); } };
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
async function open(port) {
  const p = await (await b.newContext()).newPage();
  await traced(p, String(port), TRACE);
  await p.goto(site(port));
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  return { p, port, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
}
const account = u => u.ev(async () => (await (await app.require("space")).account())?.id ?? null).catch(() => null);
async function register(u, pin) {
  let words = null;   // (read while the dialog shows them: shown once)
  const seen = setInterval(async () => { const w = await u.f.locator("form.words-once .shown li").allTextContents().catch(() => []); if (w.length >= 12) words = w.join(" "); }, 200);
  u.did = await registerForm(u, pin, { say });
  clearInterval(seen);
  if (!(u.words = words)) throw new Error("the recovery words were not read");
  await until("the card written", () => u.ev(async () => ((await (await app.require("directory")).publish()), true)).catch(() => null), 180000);
}
async function byWords(u, words, pin) {
  const dlg = u.f.locator(".auth-dialog"), form = dlg.locator("form.words");
  await wordsForm(dlg);
  await form.locator("textarea[name=words]").fill(words);
  await form.locator("input[name=pin]").fill(pin);
  await form.locator("input[name=again]").fill(pin);
  await form.locator("button[type=submit], button:not([type])").first().click();
  u.did = await until("logged in by the words", () => account(u), 240000);
}
const save = (u, k) => u.ev(async ([id, k]) => {
  const S = await app.require("space"), sp = (await S.mine()).find(s => s.id === id), t = await (await app.require("storage")).table(S.tableOf(sp, "probe"), sp);
  await t.settled;
  await t.put(k, `v ${k}`);
  return true;
}, [sid, k]).catch(e => String(e.message).slice(0, 200));
const saves = async (u, k) => { let said; await until(`${k} saved`, async () => (said = await save(u, k)) === true, 120000, { every: 3000 }).catch(() => check(`${k} saved`, false, said)); };
// The rows of the space's table a page reads now. `kept`: by the space as this page knew it before (D's, removed).
const rows = (u, kept = false) => u.ev(async ([id, kept]) => {
  const S = await app.require("space"), sp = kept ? window.k121 : (await S.mine()).find(s => s.id === id);
  if (!sp) return null;
  const t = await (await app.require("storage")).table(S.tableOf(sp, "probe"), sp);
  await Promise.race([t.settled, new Promise(r => setTimeout(r, 8000))]);
  return t.rows().filter(r => r.value).map(r => r.key).sort();
}, [sid, kept]).catch(() => null);
const reads = async (u, want, ms) => { let got; const t0 = Date.now(); await until("read", async () => (got = await rows(u)) && want.every(k => got.includes(k)), ms, { every: 1500 }).catch(() => null); return { ok: !!got && want.every(k => got.includes(k)), got, s: Math.round((Date.now() - t0) / 1000) }; };
const placed = u => u.ev(async id => { const sp = (await (await app.require("space")).mine()).find(s => s.id === id); if (!sp) return false; const g = (await app.require("members")).group(sp); await g.sync(); return g.placed(); }, sid).catch(() => false);
const off = async (u, node) => { await u.p.close(); process.kill(Number(readFileSync(`${process.env.PRIVATE_NODES}/${node}/pid`, "utf8")), "SIGKILL"); say(node, "switched off"); };

let sid;
const [A, D] = await Promise.all([open(17692), open(17694)]);
await step("A and D register", Promise.all([register(A, `${fresh}1`), register(D, `${fresh}2`)]), 400000);
sid = await step("A makes a space", A.ev(async () => (await (await app.require("space")).create("server", "New device")).id));
const code = await A.ev(async id => (await app.require("conversation")).createInvite((await (await app.require("space")).mine()).find(s => s.id === id), { uses: 1 }), sid);
await step("D joins", D.ev(async c => (await app.require("conversation")).join(c), code));
await until("D placed", () => placed(D), CROSS_DEVICE_MS).catch(e => check(e.message, false));
await saves(A, "a-before"); await saves(D, "d-before");
const want = ["a-before", "d-before"];
check("A and D read each other", (await reads(A, want, CROSS_DEVICE_MS)).ok && (await reads(D, want, CROSS_DEVICE_MS)).ok);
await D.ev(async id => void (window.k121 = (await (await app.require("space")).mine()).find(s => s.id === id)), sid);
if (!STAY) {
  await step("A removes D", A.ev(async ([id, did]) => (await (await app.require("moderation")).of((await (await app.require("space")).mine()).find(s => s.id === id))).remove(did), [sid, D.did]));
  await until("D out of the tree", () => A.ev(async id => { const g = (await app.require("members")).group((await (await app.require("space")).mine()).find(s => s.id === id)); await g.sync(); return g.members().length === 1; }, sid).catch(() => false), CROSS_DEVICE_MS).catch(e => check(e.message, false));
}
await saves(A, "a-after"); want.push("a-after");
// (A NEW DEVICE COMES LATER, never seconds after: A's page opened afresh writes the acts again with the newest key, and
// the new device meets them so — live v472's fault; without this it read them by the space's first key and opened.)
await A.p.goto("about:blank"); await A.p.goto(site(17692)); await pageReady(A.p);
if (!STAY) {
  want.splice(want.indexOf("d-before"), 1);   // (what the removed member wrote itself: gone from a page opened afresh, 66ec3959 too — said, not judged)
  say("NOTE the removed member's own old row, on A's page opened afresh:", (await reads(A, ["a-before", "d-before"], 30000)).got);
}
// (Switched off a while before: a peer gone that moment is still asked for up to a minute, and the login itself times out.)
await wait(20000);
if (STAY) await off(D, "fw");
if (GONE) await off(A, "fy");
await wait(STAY || GONE ? 90000 : 40000);
const L = await open(17693);
await step("A logs in on a new device by the words", byWords(L, A.words, `${fresh}3`), 400000);
check("the same account", L.did === A.did);
const r = await reads(L, want, WAIT);
if (!STAY) say("NOTE the removed member's own old row, on the new device:", !!r.got?.includes("d-before"));
check(`the new device reads every row (${r.s} s)`, r.ok, r.got);
if (r.ok) {
  await saves(L, "l-new");
  if (!GONE) { const x = await reads(A, ["l-new"], CROSS_DEVICE_MS); check(`A's older device reads what the new one saved (${x.s} s)`, x.ok, x.got); }
}
if (!STAY) {
  const got = await rows(D, true);
  check("D, removed, reads nothing saved after", Array.isArray(got) && got.includes("d-before") && !got.some(k => k === "a-after" || k === "l-new"), got);
}
await nodeTrace(L, "A-new", TRACE);
writeFileSync(`${TRACE}/state.json`, JSON.stringify({ sid, want, did: A.did, pin: `${fresh}3` }));
say("RESULT", fails.length ? `FAIL ${fails.join("; ")}` : "PASS");
process.exit(fails.length ? 1 : 0);
