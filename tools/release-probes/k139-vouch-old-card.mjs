// A VOUCH IS SEEN THOUGH ITS MAKER'S CARD IS AN OLD ONE (12-27, live: Wren's first vouch on both nodes and in the list, and the
// one it was for saw nothing: their node held a copy of Wren's card from before it listed `vouches`, so the page never asked
// for the table). Made here by taking that row off the card again, once the vouch is saved: a reader then has what
// an old copy gives. For where trust starts (W for A), and for someone connected (A for D). As k121: `make` (its file is
// used here), then the site published with W in place of Wren (`ROOTS` in packages/reputation.js, for the test only).
//   node k139-vouch-old-card.mjs <k121's file>
import { readFileSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register, loginForm, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const P = JSON.parse(readFileSync(process.argv[2], "utf8"));
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : JSON.stringify(got)?.slice(0, 600)), ok || fails.push(what));
async function open(port, hash = "#/chat") {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await traced(p, `${port}`, TRACE);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${Date.now()}${hash}`);
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  return { p, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg), go: h => fr().evaluate(h => void (location.hash = h), h) };
}
const as = async k => {
  const o = await open(17691);
  await o.ev(async () => { const a = await app.require("auth"); if (await a.check()) await a.logout(); }).catch(() => null);
  await o.p.waitForTimeout(2500);
  await o.p.close();
  const u = await open(17691);
  const r = await loginForm(u, P[k].pin, (_, listed) => listed.find(d => d === P[k].did), { say() {} });
  if (r.did !== P[k].did) throw new Error(`${P[k].name} did not log in: ${r.said}`);
  return u;
};
const profile = (u, k) => u.f.locator(".them .cw-standing").innerText().catch(() => "");
const says = async (what, u, sel, re, ms = Number(process.env.WAIT ?? CROSS_DEVICE_MS)) => {
  const text = () => u.f.locator(sel).first().innerText().catch(() => "");
  check(what, !!(await until(what, async () => re.test(await text()), ms).catch(() => false)), await text());
};
// The vouch made, then its table's row taken off the card.
const vouchOldCard = async (u, k, me) => {
  await u.ev(async did => (await app.require("vouch")).set(did, true), P[k].did);
  await u.p.waitForTimeout(6000);
  const left = await u.ev(async me => { const t = await (await app.require("directory")).publicOf.strict(me, "card"); await t.answer(); const had = t.rows().some(r => r.key === "vouches" && r.value); await t.remove("vouches"); return [had, t.rows().some(r => r.key === "vouches" && r.value)]; }, P[me].did);
  check(`${P[me].name}'s card listed the vouches, and is as it was before now`, left[0] && !left[1], left);
  await u.p.waitForTimeout(4000);
};
try {
  // (A reader on the other node: a person's page is shown to someone logged in.)
  const r = await open(17692);
  await register(r, `88${Date.now() % 10000 + 10000}`.slice(0, 6), { say() {} });
  await r.p.waitForTimeout(3000);
  await r.p.close();
  const before = await open(17692, `#/u/${P.A.did}`); // left open: on another node, before any vouch
  await says("before: nobody vouched for Maya", before, ".them .cw-standing", /Nobody|could not|Could not/i, 90000);
  say("  it says:", await profile(before));
  const w = await as("W");
  await vouchOldCard(w, "A", "W");
  await w.p.close();
  const g = await open(17692, `#/u/${P.A.did}`);
  await says("Maya's profile, opened on another node", g, ".them .cw-standing", /Vouched for by 1 person\s*\n?\s*By Wren/);
  await says("…and the page open since before it", before, ".them .cw-standing", /Vouched for by 1 person\s*\n?\s*By Wren/);
  const a = await as("A");
  await a.go("#/settings/card");
  await says("Maya's own card in Settings", a, ".acc .cw-standing", /Vouched for by 1 person/, 60000);
  await a.f.locator(".acc .who .cw-vouched").waitFor({ timeout: 30000 }).then(() => check("the mark beside her own name", true), e => check("the mark beside her own name", false, e.message.slice(0, 80)));
  if (process.env.SHOTS) await a.p.screenshot({ path: `${process.env.SHOTS}/own-card.png` });
  await a.go("#/settings/reputation");
  await says("Maya's Reputation page", a, ".acc .cw-standing", /Vouched for by 1 person/, 60000);
  await vouchOldCard(a, "D", "A");
  await a.p.close();
  await g.go(`#/u/${P.D.did}`);
  await says("Priya, vouched for by Maya, whose card is old too", g, ".them .cw-standing", /Vouched for by 1 person\s*\n?\s*By Maya/);
  const e = await open(17692, `#/u/${P.E.did}`);
  await says("Tomas: nobody", e, ".them .cw-standing", /Nobody has vouched for them yet/, 60000);
  // STILL: a page left alone does not read itself over and over.
  const n = await e.ev(async () => { let n = 0; const f = () => n++; addEventListener("craftworks:data", f); await new Promise(r => setTimeout(r, 20000)); removeEventListener("craftworks:data", f); return n; });
  check("a page left alone stays quiet", n < 20, n);
} catch (e) {
  check("the probe ran to its end", false, e.message);
}
await b.close();
console.log(fails.length ? `RESULT FAIL: ${fails.join("; ")}` : "RESULT PASS");
process.exit(fails.length ? 1 : 0);
