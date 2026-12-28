// ABOUT CRAFTWORKS (12-28): open to a visitor, by its address, from the apps menu and from Home; the three addresses as
// onlyabrak sent them, each copied whole, and its QR code read off the screen, light and dark, and on a phone when asked
// for; the links to the source and to what people can rely on; every licence, in full;
// "Report a problem"; nothing wider than a phone. Logged in: from Settings, at the foot of its side panel.
//   node k148-about.mjs [port]          (one node with the site; about 40 s; it makes one account)
// SHOTS=<dir>: pictures.
import { createHash } from "node:crypto";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
import { SITE, until, register } from "./trace.mjs";
import { read } from "../qr-read.mjs";
const port = /^\d{5}$/.test(process.argv[2] ?? "") ? process.argv[2] : "17691"; // (run.sh gives every probe the run's id: not a port.)
const GIFTS = { Bitcoin: "01d58b92ece3fe785004e549515427307910e15d536e6d5d662859a2644a4030", Ethereum: "a1085edeab3a19bfceb0b52a0d42e37c795703a7373371d010d079f1392fe185", Solana: "91fe2d606c3776367842fbf0e4bbe2313cca5ab653e5754ec86ce1d522125de3" };
const sha = t => createHash("sha256").update(t).digest("hex");
const bad = [], errors = [];
const check = (ok, what, got) => (console.log(ok ? "ok  " : "FAIL", what, ok || got === undefined ? "" : JSON.stringify(got)), ok || bad.push(what));
// (The device's own scale too: apps in frames are laid out at half width without it.)
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME, args: process.env.SHOTS ? ["--force-device-scale-factor=2"] : [] });
const open = async (hash, viewport = { width: 1280, height: 860 }) => {
  const c = await b.newContext({ viewport, ...(process.env.SHOTS ? { deviceScaleFactor: 2 } : {}) });
  const p = await c.newPage(), u = { c, p, f: p.frameLocator("#app") };
  p.on("pageerror", e => errors.push(e.message));
  u.ev = (g, a) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(g, a);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/${hash}`);
  await until(`the dock on ${hash}`, () => u.f.locator(".cw-dock button").isVisible(), 90000);
  return u;
};
const shot = async (u, name) => process.env.SHOTS && (await u.p.waitForTimeout(500), await u.p.screenshot({ path: `${process.env.SHOTS}/${name}.png` }));
const about = u => u.f.locator(".about .give code").first().waitFor({ timeout: 30000 });
// THE CODE AS DRAWN: a picture of it, its squares by the light at the middle of each, and the white edge a camera needs.
const scan = async (u, coin) => {
  const png = await u.f.locator(".about .give li", { hasText: coin }).locator("svg").screenshot();
  const all = await u.ev(async b64 => {
    const img = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], { type: "image/png" }));
    const c = new OffscreenCanvas(img.width, img.height).getContext("2d");
    c.drawImage(img, 0, 0);
    const at = i => Math.floor(((i + 0.5) * img.width) / 41);
    return Array.from({ length: 41 }, (_, y) => Array.from({ length: 41 }, (_, x) => c.getImageData(at(x), at(y), 1, 1).data[0]));
  }, png.toString("base64"));
  // (The very corners are round.)
  const edge = all.every((row, y) => row.every((v, x) => (y > 3 && y < 37 && x > 3 && x < 37) || ((y === 0 || y === 40) && (x === 0 || x === 40)) || v > 250));
  if (!edge) throw new Error("no white edge");
  return read(all.slice(4, 37).map(row => row.slice(4, 37).map(v => (v < 5 ? 1 : v > 250 ? 0 : NaN))));
};
const scans = async (u, where) => {
  for (const [coin, is] of Object.entries(GIFTS)) {
    const says = await scan(u, coin).catch(e => `unreadable: ${e.message.slice(0, 200)}`);
    check(sha(says) === is, `${coin}: its QR code, ${where}`, says);
  }
};
// (The login is the node's, not the browser's: left in, every "visitor" after it would be that account.)
const leave = u => u.ev(async () => { const a = await app.require("auth"); if (await a.check.strict()) await a.logout(); }).catch(() => null).then(() => until("nobody logged in", () => u.f.locator(".bar .end .login-go").isVisible(), 60000));
let result = "FAIL";
try {
  const before = await open("#/");
  await leave(before);
  await before.c.close();
  const u = await open("#/about");
  await about(u);
  check(!(await u.f.locator(".auth-dialog").count()), "a visitor: the page, and no login asked");
  check((await u.f.locator(".bar .name").innerText()).trim() === "About", "the top bar names it");
  check(/Made by onlyabrak/.test(await u.f.locator(".about").innerText()) && /^[0-9a-f]{12}$/.test(await u.f.locator(".about .facts code").innerText()), "its author, and the version");
  await shot(u, "about-computer");
  for (const [coin, is] of Object.entries(GIFTS)) {
    const li = u.f.locator(".about .give li", { hasText: coin });
    check(sha(await li.locator("code").innerText()) === is, `${coin}: the address shown`);
    await li.getByRole("button", { name: /^Copy/ }).click();
    await li.getByText("Copied ✓").waitFor({ timeout: 5000 });
    // (Read back as a person would: pasted.)
    await u.ev(() => { const t = document.createElement("textarea"); t.id = "pasted"; document.body.append(t); t.focus(); });
    await u.p.keyboard.press("Control+V");
    const got = await u.ev(() => { const t = document.getElementById("pasted"); t.remove(); return t.value; });
    check(sha(got) === is, `${coin}: the address copied`, got);
  }
  await scans(u, "light");
  await u.p.emulateMedia({ colorScheme: "dark" });
  await until("the dark look", () => u.ev(() => matchMedia("(prefers-color-scheme: dark)").matches), 5000);
  await scans(u, "dark");
  await u.f.locator(".about .give").scrollIntoViewIfNeeded();
  await shot(u, "about-dark");
  await u.p.emulateMedia({ colorScheme: "light" });
  const links = await u.f.locator(".about a[target=_blank]").evaluateAll(as => as.map(a => a.href));
  for (const want of ["https://github.com/craft-ec/craftworks", "https://github.com/craft-ec/craftworks/blob/main/docs/PRIVACY-AND-RELIABILITY.md"]) check(links.includes(want), `a link to ${want}`, links);
  // (Pressed: a tab of its own, at that address, this page left as it is.)
  const [tab] = await Promise.all([u.c.waitForEvent("page", { timeout: 15000 }), u.f.locator(".about a", { hasText: "Source code on GitHub" }).click()]);
  const went = await until("the tab's address", async () => (tab.url().includes("github.com") || tab.url().startsWith("chrome-error") ? tab.url() : null), 20000).catch(() => tab.url());
  check(/github\.com|chrome-error/.test(went), "the source opens in a tab of its own", went);
  await tab.close();
  check(await u.f.locator(".about .give").isVisible(), "and this page stays");
  await u.f.locator(".about button", { hasText: "Report a problem" }).click();
  check(await until("the report form", () => u.f.locator("dialog[open]").count(), 20000).catch(() => false), "Report a problem opens its form");
  await u.p.keyboard.press("Escape");
  await u.ev(() => document.querySelectorAll("dialog[open]").forEach(d => d.close()));
  await u.f.locator(".about .with").scrollIntoViewIfNeeded();
  await shot(u, "about-computer-end");
  await u.f.locator(".about a", { hasText: "All licences" }).click();
  await u.f.locator(".about pre").waitFor({ timeout: 60000 });
  const text = await u.f.locator(".about pre").innerText();
  check(["GNU LESSER GENERAL PUBLIC LICENSE", "Mozilla Public License Version 2.0", "Apache License", "the Automerge contributors", "Telecom ParisTech", "freenet-stdlib"].every(t => text.includes(t)), "every licence, in full");
  await shot(u, "licences");

  const v = await open("#/");
  await v.f.locator(".how a", { hasText: "About Craftworks" }).click();
  await about(v);
  check(true, "a visitor's Home leads to it");
  await v.f.locator('.cw-dock button[aria-label^="Browser"]').click();
  await v.f.locator(".cw-viewer .foot").scrollIntoViewIfNeeded();
  await shot(v, "apps-menu");
  await v.f.locator(".cw-viewer .foot").getByText("About Craftworks").click();
  check(await until("the menu closed", async () => !(await v.f.locator(".cw-viewer").count()), 5000).catch(() => false), "the apps menu, on About already: it closes");
  await v.ev(() => (location.hash = "#/discover/board"));
  await until("Board", () => v.ev(() => app.route === "/board"), 60000);
  await v.f.locator('.cw-dock button[aria-label^="Browser"]').click();
  await v.f.locator(".cw-viewer .foot").getByText("About Craftworks").click();
  await about(v);
  check(!(await v.f.locator(".cw-viewer").count()), "the apps menu leads to it, and closes");

  const m = await open("#/about", { width: 390, height: 844 });
  await about(m);
  check(await m.ev(() => [...document.querySelectorAll(".about, .about *")].every(e => e.getBoundingClientRect().right <= innerWidth + 1)), "a phone: nothing past its edge");
  await shot(m, "about-phone");
  await m.f.locator(".about .give").scrollIntoViewIfNeeded();
  await shot(m, "about-phone-donate");
  check(!(await m.f.locator(".about .give svg:visible").count()), "a phone: Copy, and no code until asked for");
  for (const coin of Object.keys(GIFTS)) await m.f.locator(".about .give li", { hasText: coin }).getByRole("button", { name: /QR code/ }).click();
  await scans(m, "on a phone, asked for");
  check(await m.ev(() => [...document.querySelectorAll(".about, .about *")].every(e => e.getBoundingClientRect().right <= innerWidth + 1)), "a phone, the codes shown: nothing past its edge");
  await shot(m, "about-phone-code");

  await register(v, String(Date.now()).slice(-7), { say: () => {} });
  await v.ev(() => (location.hash = "#/settings/look"));
  const foot = v.f.locator(".cw-side .foot a", { hasText: "About Craftworks" });
  await foot.waitFor({ timeout: 60000 });
  await shot(v, "settings");
  await foot.click();
  await about(v);
  check(true, "Settings leads to it");
  await leave(v);
  check(!errors.length, "no error on any page", errors);
  if (!bad.length) result = "PASS";
} catch (e) {
  console.log("FAILED:", e.message.slice(0, 400));
} finally {
  console.log(`RESULT ${result}${bad.length ? ` (${bad.length}): ${bad.join(" | ")}` : ""}`);
  await b.close();
  process.exit(result === "PASS" ? 0 : 1);
}
