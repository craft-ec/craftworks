// K161 A LOGIN WHOSE PAGE IS CLOSED AT ONCE IS FINISHED BY THE NEXT PAGE (12-29: a new device logged in with the 12 words
// and closed within seconds was never put on its account: "logged in", no spaces, for good). A (fy) registers, makes a
// space and writes; the new device (fz) logs in with the words and its page is closed CUT ms after the node took the
// login (the answer of `provision`); opened again: on its account, the space read and written, A reads it.
//   REG=n: the page of a REGISTRATION closed so (fx), n times: opened again, it makes a space and writes.
//   AGAIN=1: a device stuck so by a build before the fix (nothing sent with the login): the page says what to do, and
//   logging out and in again with the words mends it (with REG too).
//   CUT=0 node k161-cut-login.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, askLogin, wordsForm, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url), CUT = Number(process.env.CUT ?? 0), { REG, AGAIN } = process.env;
const [fresh] = process.argv.slice(2);
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
async function open(port) {
  const c = await b.newContext(), p = await c.newPage();
  await traced(p, String(port), TRACE);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}#/settings`); await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  return { c, p, f: p.frameLocator("#app"), ev: (g, a) => fr().evaluate(g, a) };
}
const fails = [], check = (what, ok, saw) => { say(ok ? "PASS" : "FAIL", what, saw === undefined ? "" : JSON.stringify(saw)); if (!ok) fails.push(what); };
const who = u => u.ev(async () => (await (await app.require("space")).account())?.id ?? null).catch(() => null);
const board = (u, sid, put) => u.ev(async ([sid, put]) => {
  const S = await app.require("space"), sp = (await S.mine()).find(x => x.id === sid);
  if (!sp) return "NO SPACE";
  const t = await (await app.require("storage")).table(S.board(sp).messages, sp);
  await t.settled;
  if (put) await t.put(put[0], put[1]);
  return t.rows().filter(r => r.value).map(r => r.key);
}, [sid, put ?? null]).catch(e => `ERR ${e.message.slice(0, 160)}`);
const devices = u => u.ev(async () => { const s = await (await app.require("auth")).check(), g = (await app.require("node")).glue; return (await (await app.require("directory")).devices(g.did_of(s.didBytes), true)).length; }).catch(e => `ERR ${e.message.slice(0, 80)}`);
// The page closed CUT ms after its node took the login.
async function cutting(u, press) {
  let cut;
  const gone = new Promise(r => (cut = r));
  await u.p.exposeBinding("nodeTookIt", () => setTimeout(() => u.c.close().then(cut), CUT));
  await u.ev(async alone => {
    const id = (await app.require("auth")).identity, was = id.provision;
    id.provision = async (...a) => { const r = await was(...(alone ? a.slice(0, 4) : a)); if (r.unlocked) nodeTookIt(); return r; };
  }, !!AGAIN);
  await press();
  await Promise.race([gone, sleep(240000).then(() => { throw new Error("the login was never taken"); })]);
  say(`the page closed ${CUT} ms after the login was taken`);
}
const byWords = async (u, words) => {
  const dlg = u.f.locator(".auth-dialog"), form = dlg.locator("form.words");
  await askLogin(u); await wordsForm(dlg);
  await form.locator("textarea[name=words]").fill(words);
  for (const k of ["pin", "again"]) await form.locator(`input[name=${k}]`).fill(`${fresh}3`);
  return () => form.locator("button:not([type])").first().click();
};
const within = async (ms, f, ok) => { const t0 = Date.now(); for (let x; ; await sleep(1500)) { x = await f(); if (ok(x)) return [Math.round((Date.now() - t0) / 1000), x]; if (Date.now() - t0 > ms) return [null, x]; } };
try {
  if (REG) {
    for (let i = 1; i <= Number(REG); i++) {
      let u = await open(17691);
      const dlg = u.f.locator(".auth-dialog"), p = dlg.locator("[data-panel=register]");
      await askLogin(u); await dlg.locator("[data-tab=register]").click();
      for (const k of ["pin", "again"]) await p.locator(`input[name=${k}]`).fill(`${fresh}2${i}`);
      await p.locator('button:has-text("Next")').click();
      await dlg.locator("input[name=kept]").waitFor({ state: "visible", timeout: 300000 });
      const words = (await dlg.locator("form.words-once .shown li").allTextContents()).join(" "); await dlg.locator("input[name=kept]").check();
      await cutting(u, () => dlg.locator('button:has-text("Create my account")').click());
      u = await open(17691);
      check(`${i}: opened again: logged in`, !!(await who(u)));
      if (AGAIN) {
        const said = () => u.f.locator("body").innerText();
        check(`${i}: the page says what to do`, (await within(60000, said, x => /not fully added to your account/.test(x)))[0] !== null);
        await u.ev(async () => (await app.require("auth")).logout()); await u.p.reload(); await pageReady(u.p);
        await (await byWords(u, words))();
        await until("logged in again", async () => !!(await who(u)), 240000);
        await sleep(5000);
      }
      const on = await within(60000, () => devices(u), n => n === 1);
      check(`${i}: the device is on its account`, on[0] !== null, on);
      if (on[0] !== null) {
        const sid = await u.ev(async () => (await (await app.require("space")).create("server", "Cut")).id).catch(e => `ERR ${e.message.slice(0, 200)}`);
        const w = await within(90000, () => board(u, sid, ["r1", "R"]), Array.isArray);
        check(`${i}: it makes a space and writes`, w[0] !== null, w);
      }
      await u.ev(async () => (await app.require("auth")).logout()); await u.c.close();
    }
  } else {
    const a = await open(17692);
    let words = null;
    const looking = setInterval(async () => { const w = await a.f.locator("form.words-once .shown li").allTextContents().catch(() => []); if (w.length >= 12) words = w.join(" "); }, 200);
    const did = await register(a, `${fresh}1`, { say });
    clearInterval(looking);
    const sid = await a.ev(async () => (await (await app.require("space")).create("server", "Cut")).id);
    say("A writes", JSON.stringify(await board(a, sid, ["a1", "A"])));
    await sleep(20000);
    let l = await open(17693);
    await cutting(l, await byWords(l, words));
    l = await open(17693);
    check("opened again: logged in", (await who(l)) === did);
    const on = await within(AGAIN ? 40000 : 90000, () => devices(l), n => n === 2);
    const mends = async on => {
      check("the new device is on the account", on[0] !== null, on);
      const r = await within(180000, () => board(l, sid), x => Array.isArray(x) && x.includes("a1"));
      check("it reads the space", r[0] !== null, r);
      const w = await within(120000, () => board(l, sid, ["l1", "L"]), Array.isArray);
      check("it writes", w[0] !== null, w);
      check("A reads it", (await within(120000, () => board(a, sid), x => Array.isArray(x) && x.includes("l1")))[0] !== null);
    };
    if (AGAIN) {
      say("before the fix, the new device is on the account:", JSON.stringify(on));
      check("the page says what to do", (await within(30000, () => l.f.locator("body").innerText(), x => /not fully added to your account/.test(x)))[0] !== null);
      await l.ev(async () => (await app.require("auth")).logout()); await l.p.reload(); await pageReady(l.p);
      await (await byWords(l, words))();
      await until("logged in again", async () => (await who(l)) === did, 240000);
      await sleep(5000);
      await mends(await within(120000, () => devices(l), n => n === 2 || n === 3));
    } else await mends(on);
  }
} catch (e) { say("ERR", e.message.slice(0, 400)); fails.push("it stopped"); }
say("RESULT", fails.length ? `FAIL ${fails.join("; ")}` : "PASS");
process.exit(0);
