// A SPACE's RULES READ TOO EARLY (12-30: what someone outside reads of a space's rules was read once; read while the
// space was being opened to all, it stayed "for its members", and joining it was refused, until a reload): visitors on
// three nodes read them the moment the space is made, and see it open by themselves (ROUNDS, 3); someone logged in who
// read them too early joins it with no reload. And Notes of a public space, refused while it is off there, opens by itself
// once it is turned on.
//
//   node k188-opened-late.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
import { SITE, traced, traceDir, pageReady, until, register } from "./trace.mjs";
const DIR = traceDir(import.meta.url), RUN = process.argv[2] ?? Date.now().toString(36), ROUNDS = +(process.env.ROUNDS ?? 3);
const T0 = Date.now(), at = () => ((Date.now() - T0) / 1000).toFixed(0), bad = [];
const check = (ok, what) => (console.log(at().padStart(4), ok ? "PASS" : "FAIL", what), ok || bad.push(what));
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
async function open(port, label, hash) {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 800 } })).newPage(), u = { p, port, f: p.frameLocator("#app") };
  await traced(p, `${port}-${label}`, DIR);
  setInterval(() => p.evaluate(() => [...(document.getElementById("__freenet_perm_overlay")?.querySelectorAll("button") ?? [])].find(x => x.innerText.trim() === "Allow")?.click()).catch(() => {}), 700);
  u.ev = (g, a) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(g, a);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/${hash}`);
  await pageReady(p);
  return u;
}
let result = "FAIL";
try {
  const a = await open(17691, "owner", "#/settings"), c = await open(17693, "joiner", "#/settings");
  await Promise.all([register(a, "2468101", { say: () => {} }), register(c, "1357911", { say: () => {} })]);
  const visitors = await Promise.all([17692, 17694].map(p => open(p, "visitor", "#/store")));
  // Made, and opened to all by three acts one after another: read is anyone's, Notes on, joining is anyone's.
  const made = n => a.ev(async n => {
    const sp = await (await app.require("space")).create("server", n);
    return { id: sp.id, kind: sp.kind, name: sp.name, owner: sp.governance.owner, nonce: sp.governance.nonce, governance: sp.governance };
  }, n);
  const opened = id => a.ev(async id => {
    const sp = (await (await app.require("space")).mine.strict()).find(s => s.id === id), r = await (await app.require("roles")).of(sp);
    await r.settled;
    await r.act({ act: "policy", path: "", action: "read", who: "anyone" });
    await r.enable("note", true);
    await r.act({ act: "policy", path: "", action: "join", who: "anyone" });
  }, id);
  const sees = (u, d) => u.ev(async d => {
    const roles = await app.require("roles"), t = Date.now(), sleep = ms => new Promise(r => setTimeout(r, ms));
    let pr = null;
    while (!pr && Date.now() - t < 30000) (pr = await roles.ofPublic.strict(d).catch(() => null)) || (await sleep(300));
    await pr?.settled;
    const ok = () => !!pr && pr.apps().includes("note") && pr.readsAnyone("note"), first = ok();
    pr?.openLater?.("note", "note");
    while (!ok() && Date.now() - t < 30000) await sleep(200);
    return { ok: ok(), first, ms: Date.now() - t };
  }, d);
  for (let i = 0; i < ROUNDS; i++) {
    const d = await made(`Late ${RUN} ${i}`);
    // (The joiner's page reads them too early as well: it is given no `openLater`, its Join has to look again.)
    const early = c.ev(async d => void (await (await app.require("roles")).ofPublic(d)), d);
    const looks = Promise.all(visitors.map(u => sees(u, d)));
    await opened(d.id);
    (await looks).forEach((x, k) => check(x.ok, `round ${i}: a visitor on ${visitors[k].port} sees the space open ${x.ok ? `after ${x.ms} ms` : "never (30 s)"}${x.first ? ", at once" : ""}`));
    await early;
    const t = Date.now(), no = await c.ev(async d => void (await (await app.require("conversation")).joinOpen(d)), d).then(() => null, e => e.message.split("\n")[0]);
    check(!no, `round ${i}: joined by someone who read its rules too early ${no ? `— refused: ${no}` : `in ${Date.now() - t} ms`}`);
  }
  // THE PAGE ITSELF: Notes of a public space where it is off is refused; turned on, the page opens by itself.
  const d = await made(`Page ${RUN}`);
  await a.ev(async id => {
    const sp = (await (await app.require("space")).mine.strict()).find(s => s.id === id), r = await (await app.require("roles")).of(sp);
    await r.settled;
    await r.act({ act: "policy", path: "", action: "read", who: "anyone" });
    await r.enable("text", true);
  }, d.id);
  const v = await open(17692, "page", `#/s/${d.id}/note`), REFUSED = /for its members/;
  const text = async () => (await Promise.all(v.p.frames().slice(1).map(x => x.evaluate(() => (document.querySelector(".slot-body") ?? document.body).innerText).catch(() => "")))).join(" ").replace(/\s+/g, " ");
  const asked = () => v.ev(async id => (await app.require("items")).publicSpace(id).then(x => !!x), d.id).catch(() => false);
  check(await until("listed, and refused", async () => (await asked()) && REFUSED.test(await text()), 150000, { every: 1000 }).catch(() => false), "Notes, off in a public space, is for its members");
  await a.ev(async id => { const sp = (await (await app.require("space")).mine.strict()).find(s => s.id === id); await (await (await app.require("roles")).of(sp)).enable("note", true); }, d.id);
  const t1 = Date.now(), shown = await until("Notes open", async () => { const x = await text(); return !REFUSED.test(x) && !/not found|Still looking|Could not/.test(x) && (await v.p.waitForTimeout(3000), !REFUSED.test(await text())); }, 60000, { every: 500 }).catch(() => false);
  check(shown, `turned on, it opens with no reload ${shown ? `after ${((Date.now() - t1) / 1000).toFixed(1)} s` : ""} — ${(await text()).slice(0, 160)}`);
  result = bad.length ? `FAIL (${bad.length})` : "PASS";
} catch (e) {
  console.log("FAIL", String(e?.stack ?? e).slice(0, 600));
}
console.log(`RESULT ${result}`);
process.exit(result === "PASS" ? 0 : 1);
