// LOGIN: WHO FIRST, THEN THE PROOF (12-24). fx holds two accounts, A and B: the dialog lists both; A picked, B's PIN
// opens NOTHING (the node's identity refuses it, counted as a wrong try: B was logged in before), a wrong PIN is said with
// the tries left, A's own opens A. fy holds neither: an id nobody has is said to be nobody's; A's id shows whose account
// it is, a wrong passphrase is refused, the right one logs in; B's id with A's words is refused, with B's own logs in;
// both are then on fy's list — with ONE PIN there (12-24): B took A's and was told nothing, and each opens its own. A's PIN set
// anew on fx with its words: the old one opens nothing there any more.
//   node k98-login.mjs <fresh>          (SHOTS=<dir>: each step's screenshot, desktop and phone)
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
let pageN = 0;
const [fresh] = process.argv.slice(2);
const PIN = { a: `${fresh}1`, b: `${fresh}2`, a2: `${fresh}3`, new: `${fresh}5`, none: `${fresh}9` };
const PASS = "seven quiet herons over the estuary";
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
let failed = 0;
const check = (what, ok, d) => (ok || (failed += 1), console.log(ok ? "ok    " : "FAILED", what, ok ? "" : JSON.stringify(d ?? null).slice(0, 600)));
const manifestOf = port => fetch(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/manifest.json`).then(r => r.arrayBuffer()).then(b => crypto.subtle.digest("SHA-256", b)).then(h => Buffer.from(h).toString("hex").slice(0, 12));
async function open(port) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 });
  const p = await ctx.newPage();
  await traced(p, `${port}-${++pageN}`, TRACE);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  const u = { ctx, p, port, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
  u.load = async () => {
    const want = await manifestOf(port);
    await until(`the page on ${port} on the build under test`, async () => {
      await p.goto("about:blank");
      await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}#/settings`);
      await pageReady(p);
      return (await u.ev(() => app.siteV).catch(() => null)) === want;
    }, 300000);
  };
  await u.load();
  return u;
}
const who = u => u.ev(async () => (typeof app?.require === "function" ? ((await (await app.require("auth")).check.strict())?.did ?? null) : null));
const opened = (u, ms = 300000) => until("an account open on the page", () => who(u).catch(() => null), ms, { every: 1000 }).catch(() => null);
async function logout(u) {
  await u.ev(async () => (await app.require("auth")).logout()).catch(() => null);
  await until("logged out", async () => (await who(u).catch(() => "?")) === null, 60000).catch(() => null);
  await u.load();
  await u.f.locator(".auth-dialog").waitFor({ timeout: 120000 });
}
const shot = async (u, name) => {
  if (!process.env.SHOTS) return;
  await u.p.screenshot({ path: `${process.env.SHOTS}/${name}-desktop.png` });
  await u.p.setViewportSize({ width: 390, height: 844 });
  await u.p.waitForTimeout(300);
  await u.p.screenshot({ path: `${process.env.SHOTS}/${name}-phone.png` });
  await u.p.setViewportSize({ width: 1280, height: 800 });
};
const dlg = u => u.f.locator(".auth-dialog");
const bad = async (u, form, ms = 180000) => (await dlg(u).locator(`form.${form} .said.bad`).waitFor({ timeout: ms }), dlg(u).locator(`form.${form} .said`).innerText());
const pick = async (u, did) => {
  await until("the accounts read", () => dlg(u).locator('.pick[data-read="1"]').count(), 180000);
  await dlg(u).locator(`.accounts button[data-did="${did}"]`).click();
};
const pin = async (u, v) => (await dlg(u).locator("form.device input[name=pin]").fill(v), await dlg(u).locator("form.device button:not(.swap)").click());
const find = async (u, id) => (await dlg(u).locator("form.find input[name=id]").fill(id), await dlg(u).locator("form.find button:not(.swap)").click());
const newPin = async (u, form, v) => {
  for (const n of ["pin", "again"]) await dlg(u).locator(`form.${form} input[name=${n}]`).fill(v);
  await dlg(u).locator(`form.${form} button:not(.swap)`).click();
};
// An account registered on fx: its words as shown once, its card with a handle.
async function make(u, p, handle) {
  let words = null;
  const t = setInterval(async () => {
    const w = words ? [] : await u.f.locator("form.words-once .shown li").allTextContents().catch(() => []);
    if (w.length >= 12) words = w.join(" ");
  }, 200);
  const did = await register(u, p, { say });
  clearInterval(t);
  const card = await until(`${handle}'s card written`, () => u.ev(async h => (await (await app.require("directory")).publish({ handle: h })).handle, handle).catch(() => null), 240000, { every: 5000 }).catch(e => e.message);
  say(handle, did?.slice(12, 20), "words", !!words, "card", card);
  return { did, words };
}

try {
  const X = await open(17691);
  const A = await make(X, PIN.a, "Mira Lindqvist");
  const set = await until("A's passphrase set", () => X.ev(async ([w, p]) => (await (await app.require("recovery")).set(w, p), true), [A.words, PASS]).catch(e => (say("set:", e.message.slice(0, 200)), null)), 180000, { every: 5000 }).catch(e => e.message);
  check("A has a passphrase copy", set === true, set);
  await X.p.waitForTimeout(15000); // (its writes leave the page)
  await logout(X);
  const B = await make(X, PIN.b, "Tomas");
  await X.p.waitForTimeout(15000);
  await logout(X);

  await until("the accounts read", () => dlg(X).locator('.pick[data-read="1"]').count(), 180000);
  const rows = () => dlg(X).locator(".accounts button").allInnerTexts();
  await until("both named on the list", async () => { const r = await rows(); return r.some(x => /Mira/.test(x)) && r.some(x => /Tomas/.test(x)); }, 60000).catch(() => null);
  const list = await rows();
  check("fx lists both accounts by name", list.some(x => /Mira Lindqvist#/.test(x)) && list.some(x => /Tomas#/.test(x)), list);
  check("no PIN asked before one is picked", !(await dlg(X).locator("input[name=pin]:visible").count()));
  await shot(X, "1-pick");
  await pick(X, A.did);
  await shot(X, "2-pin");
  await pin(X, PIN.b);
  const other = await bad(X, "device").catch(e => e.message);
  check("A picked, B's PIN: a wrong PIN, nobody logged in", /Wrong PIN.*4 tries left/.test(other) && (await who(X).catch(() => "?")) === null, { other, who: await who(X).catch(e => e.message) });
  await pin(X, PIN.none);
  const wrong = await until("the tries said", async () => { const t = await dlg(X).locator("form.device .said").innerText(); return /3 tries left/.test(t) && t; }, 60000).catch(e => e.message);
  check("a PIN nobody has: wrong, with the tries left", /Wrong PIN.*left/.test(wrong), wrong);
  await shot(X, "3-wrong-pin");
  await pin(X, PIN.a);
  check("A's own PIN opens A", (await opened(X)) === A.did, await who(X).catch(e => e.message));

  // THE PIN FORGOTTEN: a new one set with the words cancels the old one on this node (12-24).
  await X.p.waitForTimeout(10000);
  await logout(X);
  await pick(X, A.did);
  await dlg(X).locator("form.device .forgot").click();
  await dlg(X).locator("form.words textarea").fill(A.words);
  await newPin(X, "words", PIN.new);
  check("A's words set a new PIN on fx", (await opened(X)) === A.did, await dlg(X).innerText().catch(e => e.message));
  await X.p.waitForTimeout(10000);
  await logout(X);
  await pick(X, A.did);
  await pin(X, PIN.a);
  const gone = await bad(X, "device").catch(e => e.message);
  check("the old PIN opens nothing", /Wrong PIN/.test(gone) && (await who(X).catch(() => "?")) === null, gone);
  await pin(X, PIN.new);
  check("the new one opens A", (await opened(X)) === A.did, await dlg(X).innerText().catch(e => e.message));

  const Y = await open(Number(process.env.SECOND ?? 17692)); // (SECOND: a node nobody has an account on, when fy has one)
  await dlg(Y).waitFor({ timeout: 120000 });
  await dlg(Y).locator("form.find").waitFor({ timeout: 180000 });
  check("a node with no account saved asks which one", true);
  await shot(Y, "4-first-login");
  const nobody = await Y.ev(async () => (await app.require("node")).glue.did_of(crypto.getRandomValues(new Uint8Array(32))));
  const t0 = Date.now();
  await find(Y, nobody);
  const none = await bad(Y, "find", 200000).catch(e => e.message);
  say(`an id nobody has: ${((Date.now() - t0) / 1000).toFixed(1)} s: ${none}`);
  check("an id nobody has is said so", /No account with that id/.test(none), none);
  await shot(Y, "5-not-found");
  const t1 = Date.now();
  await find(Y, `http://127.0.0.1:17691/x/#/u/${A.did}`); // (a link with it does too)
  await dlg(Y).locator("form.pass").waitFor({ timeout: 200000 });
  say(`A found in ${((Date.now() - t1) / 1000).toFixed(1)} s`);
  const whose = await dlg(Y).locator("form.pass .whom").innerText();
  check("whose account it is, before anything secret; its passphrase asked", /Mira Lindqvist#/.test(whose), whose);
  await shot(Y, "6-passphrase");
  await dlg(Y).locator("form.pass input[name=passphrase]").fill("seven loud herons over the estuary");
  await newPin(Y, "pass", PIN.a2);
  const refused = await bad(Y, "pass").catch(e => e.message);
  check("a wrong passphrase is refused", /does not open/.test(refused), refused);
  await dlg(Y).locator("form.pass input[name=passphrase]").fill(PASS);
  await newPin(Y, "pass", PIN.a2);
  check("the passphrase logs A in on fy", (await opened(Y)) === A.did, await dlg(Y).innerText().catch(e => e.message));
  await Y.p.waitForTimeout(20000);
  await logout(Y);

  await until("the accounts read", () => dlg(Y).locator('.pick[data-read="1"]').count(), 180000);
  await dlg(Y).locator(".pick [data-to=find]").click();
  await find(Y, B.did);
  await dlg(Y).locator("form.words").waitFor({ timeout: 200000 });
  await shot(Y, "7-words");
  await dlg(Y).locator("form.words textarea").fill(A.words);
  await newPin(Y, "words", PIN.a2);
  const theirs = await bad(Y, "words").catch(e => e.message);
  check("another account's words are refused", /different account/.test(theirs) && (await who(Y).catch(() => "?")) === null, theirs);
  await dlg(Y).locator("form.words textarea").fill(B.words);
  await newPin(Y, "words", PIN.a2);
  check("B's own words log B in on fy, with the PIN A has there: nothing said of it", (await opened(Y)) === B.did, await dlg(Y).innerText().catch(e => e.message));
  await Y.p.waitForTimeout(20000);
  await logout(Y);
  await pick(Y, A.did);
  await pin(Y, PIN.a2);
  check("A, saved on fy now, by its PIN there", (await opened(Y)) === A.did, await dlg(Y).innerText().catch(e => e.message));
  await logout(Y);
  await pick(Y, B.did);
  await pin(Y, PIN.a2);
  check("B by the same PIN: B, not A", (await opened(Y)) === B.did, await dlg(Y).innerText().catch(e => e.message));
} catch (e) {
  check(`the run: ${e.message}`, false, e.stack);
}
await browser.close();
console.log(failed ? `RESULT FAIL (${failed})` : "RESULT PASS");
process.exit(failed ? 1 : 0);
