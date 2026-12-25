// ADDRESSES OUTSIDE CRAFTWORKS (`confirm`, tools/link-check): A (fy) names a website and a GitHub account in Settings; K
// (fx) keeps a list, written by the program itself, which opens a small web of this probe's own; B (fz) uses K's list
// from K's card, and reads A's. Then: another claiming the same website is not shown; the line taken out by A goes at
// once; the site away, taken over, the line removed.   node k118-confirm.mjs <fresh>
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const fresh = process.argv[2] ?? String(Date.now()).slice(-6);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, JSON.stringify(got)?.slice(0, 500)), ok || fails.push(what));
let pageN = 0;
async function open(port, hash) {
  const p = await (await b.newContext({ viewport: { width: 1100, height: 1000 }, deviceScaleFactor: 2 })).newPage();
  await traced(p, `${port}-${++pageN}`, TRACE);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  return { p, port, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
}
const shot = (u, n) => u.p.screenshot({ path: path.join(TRACE, `${n}.png`) });
const go = (u, h) => u.ev(h => void (location.hash = h), h);

// THE WEB of this probe.
const web = {};
const srv = http.createServer((q, r) => {
  const x = web[q.headers.host]?.[q.url] ?? 404;
  typeof x === "number" ? r.writeHead(x).end() : r.end(x);
});
await new Promise(y => srv.listen(0, "127.0.0.1", y));
const HOSTS = path.join(TRACE, "hosts.json"), PIN = path.join(TRACE, "pin");
fs.writeFileSync(HOSTS, JSON.stringify(Object.fromEntries(["pat.example.com", "raw.githubusercontent.com"].map(h => [h, `127.0.0.1:${srv.address().port}`]))));
fs.writeFileSync(PIN, `${fresh}-k1`);
const program = () => new Promise(y => execFile(process.execPath, [new URL("../link-check/check.mjs", import.meta.url).pathname, "--site", SITE, "--port", "17691", "--hosts", HOSTS], { env: { ...process.env, LINK_CHECK_PIN_FILE: PIN }, timeout: 300000 }, (e, out, err) => (say("program:", (out + err).trim().replace(/\n/g, " | ").slice(0, 900)), y({ ok: !e, out }))));

const [K, A, B] = await Promise.all([17691, 17692, 17693].map(port => open(port, "#/settings")));
const [k, a, bb] = await Promise.all([[K, "k1"], [A, "a1"], [B, "b1"]].map(([u, n]) => register(u, `${fresh}-${n}`, { say })));
await Promise.all([K, A, B].map(u => u.ev(async n => (await app.require("directory")).publish({ handle: n }), { 17691: "checker", 17692: "pat", 17693: "reader" }[u.port])));
say("accounts", k, a, bb);
const of = (u, did) => u.ev(async did => (await (await app.require("confirm")).of(did)).map(x => ({ shown: x.shown, since: x.since, at: x.at, by: x.by })), did).catch(e => ({ ERR: e.message }));
const sees = (n, what, ms = 300000) => { const t = Date.now(); let l; return until(what, async () => ((l = await of(B, a)), Array.isArray(l) && l.length === n && [l]), ms, { every: 2000 }).then(() => check(what, true, { l, after: `${Math.round((Date.now() - t) / 1000)} s` }), () => check(what, false, l)); };
const backdate = days => K.ev(async days => { const kp = (await app.require("confirm")).keeper; for (const r of await kp.rows()) await kp.found(r.key, JSON.parse(r.value).did, Date.now() - days * 86400000); }, days);

// A NAMES THEM, as a person does.
await go(A, "#/settings");
const form = A.f.locator("section:has(h3:text-is('Also on')) form");
await form.waitFor({ timeout: 60000 });
await form.locator("input").fill("http://localhost/x");
await form.locator("button").click();
check("what is no address is refused", /front address/.test(await A.f.locator("section:has(h3:text-is('Also on')) .said").innerText()), null);
for (const x of ["https://pat.example.com/", "github.com/PatBuilds"]) {
  await form.locator("input").fill(x);
  await form.locator("button").click();
  await until(`${x} added`, async () => (await form.locator("input").inputValue()) === "" && (await form.locator("button").isEnabled()), 180000).catch(async e => check(`${x} added`, false, await A.f.locator("section:has(h3:text-is('Also on'))").innerText()));
}
await until("drawn", () => A.f.locator("section:has(h3:text-is('Also on')) details").count().then(n => n === 2), 60000).catch(() => check("both drawn", false));
await shot(A, "1-settings-added");
// B claims the same website: its page names A.
await B.ev(async () => (await app.require("confirm")).add("pat.example.com"));

web["pat.example.com"] = { "/": `<html><head><meta name="craftworks" content="${a}"></head><body>craftworks ${bb}</body></html>` };
web["raw.githubusercontent.com"] = { "/patbuilds/patbuilds/HEAD/craftworks.txt": `craftworks ${a}\n` };
let r = await program();
check("the program finds both", r.ok && /"found":2/.test(r.out), r.out.slice(-200));
check("nothing is shown to one who uses no list", (await of(B, a)).length === 0, await of(B, a));

// B TAKES K's LIST, from K's card.
await B.ev(async did => (await app.require("person")).open(document.body, did), k);
await B.f.locator(".cw-person button:has-text('Use their address checks')").click({ timeout: 120000 }).catch(async e => check("K's card offers its checks", false, await B.f.locator(".cw-person").innerText()));
await sees(2, "A's two lines, to B on another node");
await B.ev(async did => (await app.require("person")).open(document.body, did), a);
const lines = B.f.locator(".cw-person .cw-also > div");
await until("on the card", async () => (await lines.count()) === 2, 60000).catch(() => null);
check("on A's card, in words", /^Also on pat\.example\.com, checked .* by checker#/.test((await lines.allInnerTexts())[0] ?? ""), await lines.allInnerTexts());
await shot(B, "2-card");
check("the site's word decides between two claims", (await of(B, bb)).length === 0, await of(B, bb));
await A.ev(async did => (await app.require("confirm")).lists().then(l => l.set(did, true)), k);
await until("A told", async () => (await A.f.locator("section:has(h3:text-is('Also on'))").innerText()).match(/Shown on your card/g)?.length === 2, 120000).catch(() => null);
check("A's settings say they are shown", /Shown on your card/.test(await A.f.locator("section:has(h3:text-is('Also on'))").innerText()), null);
await shot(A, "3-settings-checked");
const since = (await of(B, a)).find(x => x.shown === "pat.example.com")?.since;

// TAKEN OUT BY A: gone without the program.
await A.ev(async () => (await app.require("confirm")).remove("github:patbuilds"));
await sees(1, "the one A took out is gone, with no round");

// AWAY: kept, with its date.
await backdate(8);
web["pat.example.com"] = { "/": 503, "/.well-known/craftworks.txt": 503 };
await program();
check("the site away: the row is kept", (await K.ev(async () => (await app.require("confirm")).keeper.rows())).some(x => x.key === "site:pat.example.com"), null);
// CHECKED AGAIN: a new date, the same start.
web["pat.example.com"] = { "/.well-known/craftworks.txt": `craftworks ${a}` };
await program();
await until("checked again", async () => (await of(B, a))[0]?.at > Date.now() - 600000, 300000, { every: 2000 }).catch(() => null);
const again = await of(B, a);
check("checked again: a new date, the same start", again[0]?.at > Date.now() - 600000 && again[0]?.since === since, { again, since });
// TAKEN OVER: B's id there.
await backdate(8);
web["pat.example.com"] = { "/.well-known/craftworks.txt": `craftworks ${bb}` };
await program();
await sees(0, "taken over: A's line is gone");
let l = null;
await until("and is B's", async () => (l = await of(A, bb)).length === 1, 300000, { every: 2000 }).catch(() => null);
check("and is B's, from now", l?.length === 1 && l[0].since > since, { l, since });
// REMOVED from the site.
await backdate(8);
web["pat.example.com"] = {};
await program();
await until("gone", async () => (l = await of(A, bb)).length === 0, 300000, { every: 2000 }).catch(() => null);
check("the line removed from the site: gone", l.length === 0, l);
say("RESULT", fails.length ? "FAIL " + fails.join("; ") : "PASS");
await b.close();
srv.close();
process.exit(fails.length ? 1 : 0);
