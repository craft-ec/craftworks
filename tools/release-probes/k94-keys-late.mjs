// k94 A SPACE OPENED BEFORE ITS KEYS ARRIVE becomes readable WITHOUT A RELOAD (FOUNDATION §2 R3 — 11-06, v458, the
// owner's first page after login: the Craftworks space's tables "unreadable (its tree is sealed with a key this page
// does not hold … held none)", its keys kept at 17:27, the space unreadable until the owner reloaded).
// On the build published to fx: Y registers on fz, makes a space, writes a row; the page loads again, and before the
// space's table opens, the page's IDENTITY is made to answer as the owner's did then — the table's keys not held yet,
// each answer slow (a busy identity; only its answers' timing is set here: the node, the core, the blocks and the
// storage are the page's own). The table opens unreadable. Then the keys ARRIVE (the identity answers with them) and
// the page is told twice, the second while the first pass still waits on the identity — as a retirement walk tells it.
// The table must read its row, in place, on the same page load.
//   node k94-keys-late.mjs <fresh>
import { execSync } from "node:child_process";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
let pageN = 0;
const [fresh] = process.argv.slice(2);
// (6 or more, whatever the run id: a shorter PIN never leaves the form — 11-25, "r123"+"8".)
const PIN = `${fresh}-k94-8`;
const SITE = "EckhKsQWCG6hSJqhRvxXqBEkFMBCm41YHTKnKRmMznpJ";
const AP = Number(process.env.K94_PORT ?? 17693);
const site = port => `http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}`;
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, JSON.stringify(got)?.slice(0, 500)), ok || fails.push(what));
const manifestOf = port => execSync(`curl -sf -m 60 "http://127.0.0.1:${port}/v1/contract/web/${SITE}/manifest.json" | shasum -a 256 | cut -c1-12`, { encoding: "utf8" }).trim();
// THE BUILD fx serves: every page here runs it, or the run stops.
const target = manifestOf(17691);
say("the build on fx:", target);
const ctx = await b.newContext();
const p = await ctx.newPage();
await traced(p, `${AP}-${++pageN}`, TRACE);
setInterval(() => p.evaluate(() => [...(document.getElementById("__freenet_perm_overlay")?.querySelectorAll("button") ?? [])].find(x => x.innerText.trim() === "Allow")?.click()).catch(() => {}), 2000);
const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
const U = { p, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
async function pinned(hash = "#/settings") {
  for (let end = Date.now() + 300000; ; ) {
    await (await p.context().newCDPSession(p)).send("Network.clearBrowserCache").catch(() => {});
    await p.goto("about:blank");
    await p.goto(site(AP) + hash);
    await pageReady(p);
    const v = await fr()?.evaluate(() => app.siteV).catch(() => null);
    if (v === target) return;
    if (Date.now() > end) throw new Error(`the page on ${AP} runs ${v ?? "nothing"}, not the build on fx (${target})`);
    say(`  page runs ${v ?? "nothing yet"}, waiting for ${target}`);
  }
}
async function logout() {
  if (!(await U.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false))) return;
  await U.ev(async () => (await app.require("auth")).logout()).catch(e => say("logout:", e.message.slice(0, 80)));
  await until("logged out", () => U.ev(async () => !(await (await app.require("auth")).check.strict())), 60000).catch(() => null);
  await pinned();
}

// 1. Y registers, makes a space, writes a row.
await pinned();
await logout();
await pinned("#/chat");
const Y = await register(U, PIN, { say });
say("Y", Y.slice(12, 20));
const sid = await until("a space made", () => U.ev(async () => (await (await app.require("space")).create("server", "k94 space")).id).catch(e => (say("  space:", e.message.slice(0, 160)), null)), 300000, { every: 10000 });
const wrote = await until("the row written", () => U.ev(async id => { const s = (await (await app.require("space")).mine()).find(x => x.id === id); const st = await app.require("storage"); const sp = await app.require("space"); const t = await st.table(sp.tableOf(s, "up"), s); await t.put("before", "written before the reload"); return "ok"; }, sid).catch(e => (say("  put:", e.message.slice(0, 160)), null)), 300000, { every: 10000 }).catch(e => `ERR ${e.message}`);
check("the row written", wrote === "ok", wrote);

// 2. The page loads again (nothing of the table open on it); its identity answers as the owner's did: the table's keys
// not held yet, slowly. The table opens unreadable; the keys arrive; the page is told twice, the second mid-pass.
await pinned();
const origin0 = await U.ev(() => performance.timeOrigin);
const r = await U.ev(async id => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const s = (await (await app.require("space")).mine()).find(x => x.id === id);
  if (!s) return { err: "NO SPACE" };
  const st = await app.require("storage");
  const sp = await app.require("space");
  const access = await app.require("access");
  const { WAIT } = await app.require("node");
  const name = sp.tableOf(s, "up");
  const real = access.keyAt;
  const slow = Math.max(3 * WAIT.hint, 1500);
  let held = false;
  const asked = [];
  // (THE IDENTITY's answers for this table's epochs: as when asked — not held yet, or the real key — each after `slow`.)
  access.keyAt = async (table, e, o) => {
    if (table !== name) return real.call(access, table, e, o);
    const h = held;
    asked.push({ e, held: h, at: Math.round(performance.now()) });
    await sleep(slow);
    return h ? real.call(access, table, e, o) : { why: "not held here yet (k94: the owner's identity at 17:26)" };
  };
  const keys = () => dispatchEvent(new CustomEvent("craftworks:keys", { detail: { space: s.id } }));
  const rowsOf = t => t.rows().filter(x => x.value).map(x => `${x.key}=${x.value}`);
  try {
    const t = await st.table(name, s);
    // OPENED WITHOUT ITS ROW: the row's epoch key asked and not held — the table UNREADABLE (its tree sealed with it),
    // or PRESENT without that row (the row still in the tail: a row under an epoch with no key is left out). Either is
    // the owner's "cannot read it".
    const without = () => asked.some(a => a.e >= 0 && !a.held) && t.state?.s !== "unknown" && !rowsOf(t).includes("before=written before the reload");
    for (let end = performance.now() + 60000; !without() && performance.now() < end; ) await sleep(200);
    const opened = { state: t.state, rows: rowsOf(t) };
    if (!without()) return { err: "the table did not open without its row", opened, asked };
    keys(); // (a first event: its pass asks the identity — not held yet)
    await sleep(slow / 3);
    held = true; // THE KEYS ARRIVE…
    const arrived = performance.now();
    keys(); // …and the page is told, while that pass still waits
    let after = null;
    for (let end = performance.now() + 60000; performance.now() < end; await sleep(250)) {
      const now = await st.table(name, s);
      after = { state: now.state, rows: rowsOf(now), same: now === t, ms: Math.round(performance.now() - arrived) };
      if (after.rows.length) break;
    }
    // WITHIN ONE PASS of being told (the pass in flight ends, the next asks the key: two of the identity's answers, and
    // a margin) — not on some LATER keys event the page happens to make (11-25, k94 on eae6c53: the event was dropped,
    // and the row read 21 s later only because the page's own group reconcile told it again; the owner's page was told
    // nothing more, and stayed unreadable until a reload).
    return { opened, after, asked, slow, bound: 2 * slow + 3000 };
  } finally {
    access.keyAt = real;
  }
}, sid).catch(e => ({ err: e.message }));
say("k94:", JSON.stringify(r).slice(0, 1500));
check("the table opened without its row (its key not held yet)", !!r?.opened && !r.err && !r.opened.rows.includes("before=written before the reload"), r?.opened ?? r);
check("its row reads once the keys arrive — within one pass of being told, without a reload", r?.after?.rows?.includes("before=written before the reload") && r.after.ms <= r.bound, { ...(r?.after ?? r), bound: r?.bound });
check("the same page load (no reload)", (await U.ev(() => performance.timeOrigin)) === origin0, null);
await logout();
say("RESULT", fails.length ? `FAIL ${fails.join("; ")}` : "PASS");
await b.close();
process.exit(0);
