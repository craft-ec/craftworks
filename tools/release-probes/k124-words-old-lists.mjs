// K124 THE WORDS OPEN AN ACCOUNT LAST USED BEFORE ITS TREE (12-26, live: logged in with its words, an account last used on
// v441 listed no space). On an old build (before v447: the account's keys were MLS epochs) A (fy) registers, makes a
// space and writes in it and in its own notes. The new build is published; A's old node stays off the new build. Then A
// logs in on fz with the words alone: its space is listed, its rows open, and it writes there.
//   OLD=<built tree, v446 or older> NEW=<built tree> node k124-words-old-lists.mjs <fresh>
//   GONE=1: A's old node is switched off before the login        BOTH=1: A used two devices on the old build (fy, fw)
//   FIRST=<built tree>: the words log in on that build first (v479's: it listed nothing), then again on NEW, same node
//   MEMBER=1: the space is B's (fw), A joined it by a code; B moves to the new build and writes on before A comes
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, nodeTrace, pageReady, until, CROSS_DEVICE_MS, wordsForm, loginForm, askLogin } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url), { OLD, NEW, GONE, BOTH, FIRST, MEMBER } = process.env, here = new URL(".", import.meta.url).pathname;
const [fresh] = process.argv.slice(2);
const site = port => `http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}#/settings`;
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const wait = ms => new Promise(r => setTimeout(r, ms));
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, JSON.stringify(got)?.slice(0, 900) ?? ""), ok || fails.push(what), ok);
const step = async (what, p, ms = 240000) => { say("…", what); let t; try { return await Promise.race([p, new Promise((_, no) => (t = setTimeout(() => no(new Error(`STALLED at: ${what}`)), ms)))]); } finally { clearTimeout(t); } };
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const served = async port => Buffer.from(await crypto.subtle.digest("SHA-256", await (await fetch(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/manifest.json`)).arrayBuffer())).toString("hex").slice(0, 12);
let target = null;
async function publish(tree, ports) {
  for (const port of ports) say("publish", tree.split("/").pop(), port, execFileSync("bash", [`${here}publish-to.sh`, tree, String(port)], { encoding: "utf8" }).trim().replace(/\n/g, " | "));
  target = await served(ports[0]);
}
async function open(port) {
  const p = await (await b.newContext()).newPage();
  await traced(p, `${port}-${target}`, TRACE);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  await until(`${port} serves ${target}`, async () => (await served(port).catch(() => null)) === target, 300000, { every: 3000 });
  for (const end = Date.now() + 300000; ; ) {
    await p.goto("about:blank"); await p.goto(site(port)); await pageReady(p);
    if ((await fr()?.evaluate(() => app.siteV).catch(() => null)) === target) break;
    if (Date.now() > end) throw new Error(`the page on ${port} does not run ${target}`);
    await wait(3000);
  }
  // (Freenet's own question over the page: Allow, whenever it shows.)
  setInterval(() => p.evaluate(() => [...(document.getElementById("__freenet_perm_overlay")?.querySelectorAll("button") ?? [])].find(x => x.innerText.trim() === "Allow")?.click()).catch(() => {}), 1000).unref();
  return { p, port, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
}
const account = u => u.ev(async () => (await (await app.require("space")).account())?.id ?? null).catch(() => null);
// (The old build's dialog: its own form, `wordsForm` knows both builds' way to the words.)
async function register(u, pin) {
  let words = null;
  const seen = setInterval(async () => { const w = await u.f.locator("form.words-once .shown li").allTextContents().catch(() => []); if (w.length >= 12) words = w.join(" "); }, 200);
  const dlg = u.f.locator(".auth-dialog");
  await askLogin(u);
  await dlg.locator("[data-tab=register]").click({ timeout: 120000 });
  await dlg.locator("[data-panel=register] input[name=pin]").fill(pin);
  await dlg.locator("[data-panel=register] input[name=again]").fill(pin);
  await dlg.locator('[data-panel=register] button:has-text("Next")').click();
  await dlg.locator("input[name=kept]").check({ timeout: 60000 });
  await until("the words shown", async () => words, 20000);
  await dlg.locator('button:has-text("Create my account")').click();
  u.did = await until("registered", () => account(u), 300000);
  clearInterval(seen);
  u.words = words;
  await until("the card written", () => u.ev(async () => ((await (await app.require("directory")).publish()), true)).catch(() => null), 180000);
}
async function byWords(u, words, pin) {
  const dlg = u.f.locator(".auth-dialog"), form = dlg.locator("form.words");
  await askLogin(u);
  await wordsForm(dlg);
  await form.locator("textarea[name=words]").fill(words);
  await form.locator("input[name=pin]").fill(pin);
  await form.locator("input[name=again]").fill(pin);
  const go = form.locator("button[type=submit], button:not([type])").first();
  await go.click();
  // (With a node just switched off, the key log can go unanswered once: "try again in a moment", as a person does.)
  let again = 0;
  u.did = await until("logged in by the words", async () => {
    const did = await account(u);
    if (!did && /try again/.test(await form.innerText({ timeout: 1000 }).catch(() => "")) && (await go.isEnabled({ timeout: 1000 }).catch(() => false)) && again < 4) (say("the login says to try again:", ++again), await go.click().catch(() => null), await wait(5000));
    return did;
  }, 380000, { every: 2000 });
}
const put = (u, sid, k) => u.ev(async ([id, k]) => {
  const S = await app.require("space"), sp = id && (await S.mine()).find(s => s.id === id), T = await app.require("storage");
  if (id && !sp) throw new Error("the space is not listed");
  const t = await (sp ? T.table(S.tableOf(sp, "probe"), sp) : T.table("notes"));
  await t.settled;
  await t.put(k, `v ${k}`);
  return true;
}, [sid, k]).catch(e => String(e.message).slice(0, 200));
const puts = async (u, sid, k) => { let said; await until(`${k} saved`, async () => (said = await put(u, sid, k)) === true, 180000, { every: 3000 }).catch(() => check(`${k} saved`, false, said)); };
const reads = (u, sid) => u.ev(async id => {
  const S = await app.require("space"), T = await app.require("storage"), mine = await S.mine(), sp = mine.find(s => s.id === id);
  const keys = async t => (await Promise.race([t.settled, new Promise(r => setTimeout(r, 8000))]), t.rows().filter(r => r.value).map(r => r.key).sort());
  return { listed: mine.map(s => s.name), complete: mine.complete, notes: await keys(await T.table("notes")), space: sp ? await keys(await T.table(S.tableOf(sp, "probe"), sp)) : null };
}, sid).catch(e => ({ error: String(e.message).slice(0, 200) }));

await publish(OLD, [17691, 17692]);
const A = await open(17692);
await step("A registers on the old build", register(A, `${fresh}1`), 400000);
let B = null;
if (MEMBER) await step("B registers on the old build", register((B = await open(17694)), `${fresh}4`), 400000);
const sid = await step(`${MEMBER ? "B" : "A"} makes a space`, (B ?? A).ev(async () => (await (await app.require("space")).create("server", "October")).id));
if (MEMBER) {
  const code = await B.ev(async id => (await app.require("conversation")).createInvite((await (await app.require("space")).mine()).find(s => s.id === id), { uses: 1 }), sid);
  await step("A joins by the code", A.ev(async c => (await app.require("conversation")).join(c), code));
  await puts(B, sid, "by-b");
  await until("A reads B's row", async () => (await reads(A, sid)).space?.includes("by-b"), CROSS_DEVICE_MS, { every: 3000 }).catch(e => check(e.message, false));
}
await puts(A, sid, "in-space"); await puts(A, null, "own-note");
if (BOTH) {
  const W = await open(17694);
  await step("A logs in on a second device, the old build", byWords(W, A.words, `${fresh}2`), 400000);
  await until("the second device lists the space", async () => (await reads(W, sid)).space?.includes("in-space"), CROSS_DEVICE_MS, { every: 3000 }).catch(e => check(e.message, false));
  await puts(W, null, "second-note");
  await wait(20000); await W.p.close();
}
say("A on the old build reads", JSON.stringify(await reads(A, sid)));
await wait(20000);
await A.p.close();
await publish(FIRST ?? NEW, [17691]);
if (MEMBER) {
  await wait(20000); await B.p.close();
  const b2 = await open(17694);
  const r = await loginForm(b2, `${fresh}4`, (_, listed) => (listed.includes(B.did) ? B.did : ""), { say });   // (a build from before 10-30 names no account)
  check("B on the new build", r.did === B.did, r);
  B = await open(17694);
  await puts(B, sid, "by-b-new");
}
if (GONE) { process.kill(Number(readFileSync(`${process.env.PRIVATE_NODES}/fy/pid`, "utf8")), "SIGKILL"); say("fy switched off"); await wait(90000); }
if (FIRST) {
  const f = await open(17693);
  await step("the words first on the build before the fix", byWords(f, A.words, `${fresh}3`), 400000);
  await wait(90000);   // (its page writes what it writes: its card, its lists)
  say("there it reads", JSON.stringify(await reads(f, sid)));
  await f.p.close();
  await publish(NEW, [17691]);
  const o = await open(17693);
  // (The account is saved on this node now, its PIN known or not: the words again.)
  if (await account(o)) { await o.f.getByRole("button", { name: "Log out", exact: true }).first().click({ force: true }); await until("logged out", async () => !(await account(o)), 60000); }
  await o.p.close();
}
const L = await open(17693);
await step("A logs in with the words on another node, the new build", byWords(L, A.words, `${fresh}3`), 400000);
check("the same account", L.did === A.did);
const want = r => r.listed?.includes("October") && r.space?.includes("in-space") && r.notes?.includes("own-note") && (!BOTH || r.notes.includes("second-note")) && (!MEMBER || (r.space.includes("by-b") && r.space.includes("by-b-new")));
let got; const t0 = Date.now();
await until("everything there", async () => want((got = await reads(L, sid))), CROSS_DEVICE_MS, { every: 2000 }).catch(() => null);
check(`the space listed, its rows and the account's own notes read (${Math.round((Date.now() - t0) / 1000)} s)`, want(got), got);
if (got.space) { await puts(L, sid, "after"); await puts(L, null, "note-after"); got = await reads(L, sid); check("what it writes now reads back", got.space?.includes("after") && got.notes?.includes("note-after"), got); }
const L2 = (await L.p.close(), await open(17693));
await until("read again", async () => want((got = await reads(L2, sid))), 120000, { every: 2000 }).catch(() => null);
check("the same in the page opened afresh", want(got), got);
if (MEMBER) check("B reads what A writes now", await until("A's row on B's page", async () => (await reads(B, sid)).space?.includes("after"), CROSS_DEVICE_MS, { every: 3000 }).then(() => true, () => false));
// (A VOUCH is signed by a device on the account's list: refused, nothing saved, while the login had not finished.)
const to = await L2.ev(async () => (await app.require("node")).glue.did_of(crypto.getRandomValues(new Uint8Array(32))));
const said = await L2.ev(async did => (await app.require("vouch")).set(did, true).then(() => true, e => String(e?.message ?? e)), to);
const O = await open(17691);
check("it vouches, read on another node", said === true && (await until("the vouch", () => O.ev(async me => (await (await app.require("vouch")).of.strict(me)).length === 1, A.did).catch(() => false), 120000, { every: 3000 }).then(() => true, () => false)), said);
await nodeTrace(L2, "A-new", TRACE);
say("RESULT", fails.length ? `FAIL ${fails.join("; ")}` : "PASS");
process.exit(fails.length ? 1 : 0);
