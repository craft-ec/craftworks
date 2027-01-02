// THE LOGIN DIALOG FITS ITS SCREEN (`packages/login.js`): whatever the dialog holds — a node listing many accounts (the
// test nodes list 100+: every run registers its own) — the dialog stays inside the viewport and scrolls its own body;
// every way in (the accounts, the ways on, the tabs) can be reached, on a desktop and at a phone's width. In a real
// browser (headless Chrome), the theme and the login component with a stub `auth` listing N accounts:
//   node --test tools/login-dialog.test.mjs
// (11-28, k95-long-tree / k85-two / k87-three: "Use recovery words instead" visible but outside the viewport — the
// account list, drawn in the background, grew the centred card past the screen's top and bottom; nothing scrolled.)
// `LOGIN_JS`: another copy of login.js to test (the negative control: the one before the fix fails). `SHOTS`: a
// directory, each case screenshotted there.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";

const PKG = new URL("../packages/", import.meta.url);
const LOGIN = process.env.LOGIN_JS ?? new URL("login.js", PKG).pathname;
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${homedir()}/dev/atelier/node_modules/playwright-core/index.mjs`);
const shells = `${homedir()}/Library/Caches/ms-playwright`;
const CHROME =
  process.env.CHROME ??
  readdirSync(shells)
    .filter(d => d.startsWith("chromium_headless_shell-"))
    .sort()
    .map(d => `${shells}/${d}/chrome-headless-shell-mac-arm64/chrome-headless-shell`)
    .at(-1);

const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<body><main style="height:3000px">a page behind</main><script type="module">
  const N = +new URLSearchParams(location.search).get("n");
  const theme = await (await import("/theme.js")).start({ require: async () => null });
  const NAMES = ["Mira Lindqvist", "Tomas", "Ada Okafor"];
  const didOf = i => "did:craftec:" + ((i + 11) * 7654321).toString(16).slice(-6).padStart(6, "a").replaceAll("0", "z") + "7khJ4mQxT8vRk2pWcN5sYb7LdGe3UfZa9XtM";
  const accounts = Array.from({ length: N }, (_, i) => ({ did: didOf(i), prior: null }));
  const AWAY = didOf(900), NOPASS = didOf(901);
  const names = new Map([...accounts.map((a, i) => [a.did, NAMES[i]]), [AWAY, "Mira Lindqvist"], [NOPASS, "Tomas"]]);
  const shown = did => (names.get(did) ?? "") + "#" + did.slice(12, 18);
  window.said = { unlock: [], join: [] };
  let tries = 5;
  const auth = {
    identity: {}, // (its build is here: nothing said of fetching it)
    check: { strict: async () => null },
    accounts: async seen => (seen?.(accounts.slice(0, 1)), new URLSearchParams(location.search).has("stuck") && (await new Promise(() => {})), await new Promise(r => setTimeout(r, 50)), accounts),
    unnamed: () => new URLSearchParams(location.search).has("old"),
    unread: () => new URLSearchParams(location.search).has("unread"),
    unlock: async (pin, did, o) => (window.said.unlock.push([pin, did, o]), pin === "246810" ? { unlocked: { did } } : --tries ? { wrongPin: { triesLeft: tries } } : { locked: true }),
    join: async (entropy, pin, o) => (window.said.join.push([entropy, pin, { did: o?.did }]), { unlocked: { did: o?.did } }),
    accept: a => ((window.opened = a.unlocked.did), a),
  };
  const recovery = {
    find: async t => (await new Promise(r => setTimeout(r, 50)), !t.startsWith("did:craftec:") ? { unreadable: true } : names.has(t) ? { did: t, handle: names.get(t), passphrase: t === AWAY } : { missing: true }),
    open: async (did, p) => { if (p !== "a long passphrase here") throw new Error("that passphrase does not open this account's recovery"); return "ENTROPY"; },
  };
  const mods = { auth, theme, recovery, keys: {}, lifecycle: { carry: () => (window.carried = true) }, node: { glue: { CraftworksCore: { entropy_of: w => { if (w.split(" ").length !== 12) throw "those are not recovery words"; return "WORDS"; } } } }, directory: { name: async did => shown(did) } };
  const ctx = {
    require: async n => mods[n],
    background: (_, p) => p,
    optional: (_, p) => p,
    log: () => {},
    say: e => e.message,
    every: (el, ms, fn) => { const t = setInterval(fn, ms); return () => clearInterval(t); },
  };
  Object.assign(window, { AWAY, NOPASS, accounts });
  const login = await (await import("/login.js")).start(ctx);
  login.session({ tab: "login" });
  // Drawn: every account listed (in the background, as on a node).
  while (document.querySelector(".pick")?.dataset.read !== "1" || document.querySelectorAll(".auth-dialog .accounts button").length < N) await new Promise(r => setTimeout(r, 10));
  window.drawn = true;
</script>`;
const server = createServer((req, res) => {
  const path = new URL(req.url, "http://x").pathname;
  if (path === "/") return res.writeHead(200, { "content-type": "text/html" }), res.end(page);
  try {
    const body = readFileSync(path === "/login.js" ? LOGIN : new URL(path.slice(1), PKG));
    res.writeHead(200, { "content-type": "text/javascript" }), res.end(body);
  } catch {
    res.writeHead(404), res.end();
  }
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ headless: true, executablePath: CHROME });
after(async () => (await browser.close(), server.close()));

// A control is REACHABLE: its whole box inside the viewport, and the point at its centre is the control itself (not
// covered, not clipped by a scroller that hides it).
async function reach(p, sel) {
  const el = p.locator(sel).first();
  await el.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
  return el.evaluate(e => {
    const r = e.getBoundingClientRect();
    const inside = r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth && r.height > 0;
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { inside, hit: hit === e || e.contains(hit), box: [Math.round(r.top), Math.round(r.bottom)], vh: innerHeight };
  });
}

for (const [w, h] of [[1280, 720], [390, 700]]) {
  for (const n of [0, 118, 400]) {
    test(`${w}×${h}, ${n} accounts listed: the dialog fits the viewport and every way in is reachable`, async () => {
      const ctx = await browser.newContext({ viewport: { width: w, height: h } });
      const p = await ctx.newPage();
      await p.goto(`${base}?n=${n}`);
      await p.waitForFunction(() => window.drawn === true, null, { timeout: 10000 });
      const card = await p.locator(".auth-dialog .card").evaluate(c => {
        const r = c.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
      });
      if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/login-${w}x${h}-${n}.png` });
      assert.ok(card.top >= 0 && card.bottom <= h && card.left >= 0 && card.right <= w, `the card inside ${w}×${h}: ${JSON.stringify(card)}`);
      const reachable = async (...sels) => {
        for (const sel of sels) {
          const r = await reach(p, sel);
          assert.ok(r.inside && r.hit, `${sel} reachable: ${JSON.stringify(r)}`);
        }
      };
      await reachable(".auth-dialog [data-tab=register]", ".auth-dialog .close");
      // None saved here: the next step is already there. Else the list, its last account included, and the way past it.
      if (n) (await reachable(".accounts button:last-child", ".pick [data-to=find]"), await p.locator(".pick [data-to=find]").click({ timeout: 3000 }));
      await reachable("form.find button:not(.swap)", "form.find [data-to=words]");
      await p.locator("form.find [data-to=words]").click({ timeout: 3000 });
      await reachable("form.words button:not(.swap)", "form.words [data-to=find]");
      // The page behind never scrolls (the dialog's body does).
      await p.mouse.move(w / 2, h / 2);
      await p.mouse.wheel(0, 4000);
      await p.waitForTimeout(200);
      assert.equal(await p.evaluate(() => scrollY), 0, "the page behind did not scroll");
      await ctx.close();
    });
  }
}

// THE STEPS, as a person takes them: who first, then the proof.
const open = async (query, [w, h] = [1280, 720]) => {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: process.env.SHOTS ? 2 : 1, colorScheme: process.env.DARK ? "dark" : "light" });
  const p = await ctx.newPage();
  await p.goto(`${base}?${query}`);
  await p.waitForFunction(() => window.drawn === true, null, { timeout: 10000 });
  const shot = name => (process.env.SHOTS ? p.screenshot({ path: `${process.env.SHOTS}/${name}-${w}.png` }) : null);
  const shows = async name => assert.deepEqual(await p.locator("[data-screen]:visible").evaluateAll(l => l.map(x => x.dataset.screen)), [name], `the ${name} screen, alone`);
  return { p, shot, shows, close: () => ctx.close() };
};
for (const size of [[1280, 720], [390, 700]]) {
  test(`${size[0]}: a saved account: picked by name, its own PIN; a wrong one said, and the tries left`, async () => {
    const { p, shot, shows, close } = await open("n=3", size);
    await shows("pick");
    assert.equal(await p.locator("input[name=pin]:visible").count(), 0, "no PIN asked before an account is picked");
    await p.locator(".accounts button", { hasText: "Tomas" }).waitFor();
    await shot("1-pick");
    await p.locator(".accounts button", { hasText: "Tomas" }).click();
    await shows("device");
    assert.match(await p.locator("form.device .whom").innerText(), /Tomas/, "whose PIN is asked is shown");
    await shot("2-pin");
    await p.keyboard.type("111111");
    await p.keyboard.press("Enter");
    await p.locator("form.device .said.bad").waitFor();
    assert.match(await p.locator("form.device .said").innerText(), /Wrong PIN for this account\. 4 tries left/);
    await shot("3-wrong-pin");
    await p.keyboard.type("246810"); // (the wrong one is selected: typing replaces it)
    await p.keyboard.press("Enter");
    await p.waitForFunction(() => window.opened);
    const did = await p.evaluate(() => accounts[1].did);
    assert.equal(await p.evaluate(() => window.opened), did);
    assert.deepEqual((await p.evaluate(() => window.said.unlock)).map(([pin, d]) => [pin, d]), [["111111", did], ["246810", did]], "each PIN sent for the account picked");
    await close();
  });
  test(`${size[0]}: a first login on this node: the id, whose account it is, then its passphrase or its words`, async () => {
    const { p, shot, shows, close } = await open("n=0", size);
    await shows("find");
    await shot("4-find");
    const look = async text => (await p.locator("form.find input[name=id]").fill(text), await p.locator("form.find button:not(.swap)").click());
    await look("mira");
    await p.locator("form.find .said.bad", { hasText: "not an account id" }).waitFor();
    await look("did:craftec:nobody");
    await p.locator("form.find .said.bad", { hasText: "No account with that id" }).waitFor();
    await shot("5-not-found");
    await look(await p.evaluate(() => AWAY));
    await p.locator("form.pass").waitFor();
    await shows("pass");
    assert.match(await p.locator("form.pass .whom").innerText(), /Mira Lindqvist/, "whose account it is, before anything secret");
    await shot("6-passphrase");
    await p.locator("form.pass [data-to=find]").click();
    await look(await p.evaluate(() => NOPASS));
    await p.locator("form.words").waitFor();
    await shows("words");
    assert.equal(await p.locator("form.words [data-to=pass]").isVisible(), false, "no passphrase offered where none is set");
    await shot("7-words");
    await p.locator("form.words textarea").fill("a b c d e f g h i j k l");
    await p.locator("form.words input[name=pin]").fill("135790");
    await p.locator("form.words input[name=again]").fill("135791");
    await p.locator("form.words button:not(.swap)").click();
    await p.locator("form.words .said", { hasText: "differ" }).waitFor();
    await p.locator("form.words input[name=again]").fill("135790");
    await p.locator("form.words button:not(.swap)").click();
    await p.waitForFunction(() => window.opened);
    assert.deepEqual(await p.evaluate(() => window.said.join), [["WORDS", "135790", { did: await p.evaluate(() => NOPASS) }]], "the words checked against the account found");
    await close();
  });
}
test("an earlier version that did not answer: the list says an account may be missing, saved accounts or none; and says nothing once all answered", async () => {
  for (const [q, n] of [["n=2&unread", 2], ["n=0&unread", 0], ["n=2", 2]]) {
    const { p, shows, close } = await open(q);
    await shows("pick");
    assert.equal(await p.locator(".accounts button").count(), n);
    assert.equal(await p.locator(".looking:visible", { hasText: "did not answer" }).count(), q.includes("unread") ? 1 : 0);
    await close();
  }
});
// 28 Dec 2026, a node whose earlier build was cut off at every ask: "Still looking" for minutes, and nothing said that the
// words need not wait for it.
test("an earlier version that does not answer: after 15 s the list says so, and the recovery words are one tap away", async () => {
  for (const [w, h] of [[1280, 720], [390, 700]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 });
    const p = await ctx.newPage();
    await p.clock.install();
    await p.goto(`${base}?n=1&stuck`);
    await p.locator(".accounts button").waitFor();
    assert.equal(await p.locator(".by-words:visible").count(), 0, "not at once");
    await p.clock.runFor(16000);
    await p.locator(".looking:visible", { hasText: "don't have to wait" }).waitFor();
    if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/still-looking-${w}.png` });
    const r = await reach(p, ".by-words");
    assert.ok(r.inside && r.hit, JSON.stringify(r));
    await p.locator(".by-words").click();
    assert.ok(await p.locator("form.words textarea").isVisible());
    assert.equal(await p.locator("form.words .whom:visible").count(), 0, "no account named: the words say which");
    await ctx.close();
  }
});
test("a wrong passphrase said; the id of an account saved here asks only its PIN; the words alone name no account", async () => {
  const { p, shows, close } = await open("n=3");
  await p.locator(".pick [data-to=find]").click();
  await p.locator("form.find input[name=id]").fill(await p.evaluate(() => AWAY));
  await p.keyboard.press("Enter");
  await p.locator("form.pass input[name=passphrase]").fill("not the passphrase");
  await p.locator("form.pass input[name=pin]").fill("135790");
  await p.locator("form.pass input[name=again]").fill("135790");
  await p.keyboard.press("Enter");
  await p.locator("form.pass .said.bad", { hasText: "does not open" }).waitFor();
  await p.locator("form.pass [data-to=find]").click();
  await p.locator("form.find input[name=id]").fill(await p.evaluate(() => accounts[2].did));
  await p.keyboard.press("Enter");
  await p.locator("form.device").waitFor();
  assert.match(await p.locator("form.device").innerText(), /Ada Okafor[\s\S]*already saved/);
  await p.locator("form.device [data-to=pick]").click();
  await p.locator(".pick [data-to=find]").click();
  await p.locator("form.find [data-to=words]").click();
  await shows("words");
  assert.equal(await p.locator("form.words .whom").isVisible(), false, "nobody named");
  await p.locator("form.words textarea").fill("a b c d e f g h i j k l");
  await p.locator("form.words input[name=pin]").fill("135790");
  await p.locator("form.words input[name=again]").fill("135790");
  await p.keyboard.press("Enter");
  await p.waitForFunction(() => window.said.join.length);
  assert.equal((await p.evaluate(() => window.said.join))[0][2].did, null);
  await close();
});
test("the PIN forgotten or locked: the proof of the account picked, its passphrase offered once known; an earlier version's account only where one may be", async () => {
  const { p, shows, close } = await open("n=1");
  await p.locator(".accounts button").click();
  for (let i = 0; i < 5; i++) {
    await p.locator("form.device input[name=pin]").fill("111111");
    await p.keyboard.press("Enter");
    await p.locator("form.device .said.bad", { hasText: i < 4 ? `${4 - i} tr` : "locked" }).waitFor();
  }
  await p.locator("form.device .forgot").click();
  await shows("words");
  assert.match(await p.locator("form.words .whom").innerText(), /Mira Lindqvist/);
  await p.locator("form.words [data-to=find]").click();
  assert.equal(await p.locator("form.find .old").isVisible(), false);
  await close();
  const old = await open("n=0&old");
  await old.p.locator("form.find .old").click();
  await old.shows("device");
  await old.p.keyboard.type("246810");
  await old.p.keyboard.press("Enter");
  await old.p.waitForFunction(() => window.said.unlock.length);
  assert.deepEqual((await old.p.evaluate(() => window.said.unlock))[0].slice(0, 2), ["246810", null]);
  await old.close();
});

test("the page left while the dialog was open: once logged in it starts again; not left, it is not", async () => {
  for (const [left, loads] of [[true, 2], [false, 1]]) {
    const p = await (await browser.newContext()).newPage();
    let n = 0;
    p.on("load", () => (n += 1));
    await p.goto(`${base}?n=1`);
    await p.waitForFunction(() => window.drawn === true, null, { timeout: 10000 });
    if (left) await p.evaluate(() => (location.hash = "#/elsewhere"));
    await p.locator(".auth-dialog .accounts button").first().click();
    await p.locator("form.device input[name=pin]").fill("246810");
    await p.locator("form.device button:has-text('Log in')").click();
    await p.waitForTimeout(700);
    assert.equal(n, loads, left ? "left: loaded again" : "not left: the asker goes on");
    await p.context().close();
  }
});
