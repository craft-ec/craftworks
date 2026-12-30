// A PUBLIC SPACE OPENED BEFORE IT IS LISTED (12-30: its owner's node lists it about half a minute after it is made; a
// visitor there before was told "for its members only" until they reloaded): the page says so, looks on, and opens by
// itself — its Board, its own page, for a visitor and for someone logged in. A members' space stays what it was, and is
// not drawn again and again; a login begun there is left alone.
//
//   node k179-listed-late.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
import { SITE, traced, traceDir, pageReady, until, register } from "./trace.mjs";
const DIR = traceDir(import.meta.url), RUN = process.argv[2] ?? Date.now().toString(36);
const T0 = Date.now(), at = () => ((Date.now() - T0) / 1000).toFixed(0), bad = [];
const check = (ok, what) => (console.log(at().padStart(4), ok ? "PASS" : "FAIL", what), ok || bad.push(what));
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
let n = 0;
async function open(port, hash) {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 800 } })).newPage(), u = { p, port, f: p.frameLocator("#app") };
  await traced(p, `${port}-${++n}`, DIR);
  u.frame = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  u.ev = (g, a) => u.frame().evaluate(g, a);
  u.text = async () => (await Promise.all(p.frames().slice(1).map(x => x.evaluate(() => (document.querySelector(".slot-body") ?? document.body).innerText).catch(() => "")))).join(" ").replace(/\s+/g, " ");
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/${hash}`);
  return u;
}
let result = "FAIL";
try {
  const a = await open(17691, "#/settings"), c = await open(17693, "#/settings");
  await Promise.all([pageReady(a.p), pageReady(c.p)]);
  await Promise.all([register(a, "2468101", { say: () => {} }), register(c, "1357911", { say: () => {} })]);
  await until("A's card", () => a.ev(async () => ((await (await app.require("directory")).publish()), true)), 180000);
  const space = (name, pub) => until(`the space ${name}`, () => a.ev(async ([name, pub]) => {
    const S = await app.require("space");
    const s = (await S.mine()).find(x => x.name === name) ?? (await S.create("server", name));
    const r = await (await app.require("roles")).of(s);
    await r.settled;
    if (pub) await r.act({ act: "policy", path: "", action: "read", who: "anyone" });
    // (Its LAST act turns Notes on: a page opened before it has to see it come. Until 12-30 it was never turned on: Notes
    // was refused rightly, and passed only when looked at between two pages.)
    await r.enable("text", true);
    await r.enable("note", true);
    return s.id;
  }, [name, pub]), 180000, { every: 3000 });
  const shut = await space(`Shut ${RUN}`, false), openS = await space(`Open ${RUN}`, true);
  console.log(at().padStart(4), "both made");
  const looks = [["a visitor, its Board", 17692, `#/s/${openS}/board`], ["a visitor, its page", 17692, `#/s/${openS}`], ["a visitor, a frame's app (Notes)", 17692, `#/s/${openS}/note`], ["someone logged in, its Board", null, `#/s/${openS}/board`], ["someone logged in, its page", null, `#/spaces/${openS}`]];
  const REFUSED = /Still looking for this space|members only|not in this space|not listed/i;
  const late = looks.map(async ([who, port, hash], i) => {
    const u = port ? await open(port, hash) : i === 3 ? (await c.ev(h => (location.hash = h), hash), c) : null;
    if (!u) return;
    let told = null;
    const shown = await until(who, async () => { const t = await u.text(); told ??= REFUSED.test(t) ? t.slice(0, 220) : null; return !REFUSED.test(t) && (await u.f.locator("body").innerText()).includes(`Open ${RUN}`); }, 150000, { every: 500 }).catch(() => false);
    check(shown, `${who}: open with no reload at ${at()} s${told ? `, told before: ${told}` : ", never told"}${shown ? "" : ` — NOW: ${(await u.text()).slice(0, 200)}`}`);
  });
  const s = await open(17692, `#/s/${shut}/board`), l = await open(17692, `#/s/${shut}/board`);
  for (const u of [s, l]) await until("a members' space, said", async () => /log in to open it/i.test(await u.text()), 60000).catch(() => null);
  await s.ev(() => { window.__drawn = 0; new MutationObserver(m => (window.__drawn += m.some(x => x.addedNodes.length))).observe(document.querySelector(".slot-body"), { childList: true, subtree: true }); });
  await l.f.locator(".slot-body button", { hasText: /log in/i }).first().click({ timeout: 10000 }).catch(() => null);
  await until("the login dialog", () => l.f.locator(".auth-dialog").count(), 20000).catch(() => null);
  await Promise.all(late);
  await s.p.waitForTimeout(30000);
  const [t, drawn] = [await s.text(), await s.ev(() => window.__drawn)];
  check(/for its members only/.test(t) && !t.includes(`Shut ${RUN}`), `a members' space: still said so (${t.slice(0, 300)})`);
  check(drawn <= 2, `…and left alone: drawn again ${drawn} time(s)`);
  check(await l.f.locator(".auth-dialog").count(), "a login begun there is still open");
  await c.ev(h => (location.hash = h), `#/spaces/${openS}`);
  check(await until("listed", async () => (await c.text()).includes(`Open ${RUN}`), 60000).catch(() => false), "its page under Spaces, for someone logged in");
  result = bad.length ? `FAIL (${bad.length})` : "PASS";
} catch (e) {
  console.log(at(), "FAIL", e.message);
}
console.log("RESULT", result);
await b.close();
process.exit(result === "PASS" ? 0 : 1);
