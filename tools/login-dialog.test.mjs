// THE LOGIN DIALOG FITS ITS SCREEN (`packages/login.js`): whatever the dialog holds — a node listing many accounts (the
// test nodes list 100+: every run registers its own) — the dialog stays inside the viewport and scrolls its own body;
// every way in (the swap buttons, Log in, the tabs) can be reached, on a desktop and at a phone's width. In a real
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
  await (await import("/theme.js")).start();
  const accounts = Array.from({ length: N }, (_, i) => ({ did: "did:craftec:" + String(i).padStart(8, "0") + "abcdefgh" }));
  const auth = { check: { strict: async () => null }, accounts: async () => accounts, namedOf: () => null };
  const mods = { auth, keys: {}, node: { glue: {} }, directory: null };
  const ctx = {
    require: async n => mods[n],
    background: (_, p) => p,
    optional: (_, p) => p,
    log: () => {},
  };
  const login = await (await import("/login.js")).start(ctx);
  login.session({ tab: "login" });
  // Drawn: the accounts listed (in the background, as on a node).
  while (document.querySelectorAll(".auth-dialog input[name=acct]").length < N + (N ? 1 : 0)) await new Promise(r => setTimeout(r, 10));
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
      for (const sel of [".auth-dialog [data-tab=register]", ".auth-dialog .close", "form.device button:not(.swap)", "button.swap[data-to=words]", "button.swap[data-to=pass]"]) {
        const r = await reach(p, sel);
        assert.ok(r.inside && r.hit, `${sel} reachable: ${JSON.stringify(r)}`);
      }
      // The probe's step, as a person's: the swap pressed (a real click, no force), then the words form's Log in.
      await p.locator("button.swap[data-to=words]").click({ timeout: 3000 });
      const go = await reach(p, "form.words button:not(.swap)");
      assert.ok(go.inside && go.hit, `the words form's Log in reachable: ${JSON.stringify(go)}`);
      // The page behind never scrolls (the dialog's body does).
      await p.mouse.move(w / 2, h / 2);
      await p.mouse.wheel(0, 4000);
      await p.waitForTimeout(200);
      assert.equal(await p.evaluate(() => scrollY), 0, "the page behind did not scroll");
      await ctx.close();
    });
  }
}
