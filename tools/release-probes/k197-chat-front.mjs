// CHAT's FRONT PAGE WITH A DEVICE THAT SAYS NOTHING (01-02, live v531: Chat drawn after 60 s, held by the list of
// conversations of every device of the account). An account on two nodes, a conversation begun on each. On the second, a new
// page at Chat while nothing of the first's list of spaces is answered: the page and the conversation known there show at
// once, with the rest said as still coming; answered after 25 s, the other one shows too.
//
//   node k197-chat-front.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
import { SITE, traced, traceDir, pageReady, until, register, wordsForm } from "./trace.mjs";
const DIR = traceDir(import.meta.url), RUN = process.argv[2] ?? Date.now().toString(36);
const T0 = Date.now(), at = () => ((Date.now() - T0) / 1000).toFixed(0), bad = [];
const note = (...a) => console.log(at().padStart(4), ...a);
const check = (ok, what) => (note(ok ? "PASS" : "FAIL", what), ok || bad.push(what));
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
async function open(port, label, hash, c = null, ready = true) {
  c ??= await b.newContext({ viewport: { width: 1280, height: 800 } });
  const p = await c.newPage(), u = { p, c, port, f: p.frameLocator("#app"), t0: Date.now() };
  await traced(p, `${port}-${label}`, DIR);
  setInterval(() => p.evaluate(() => [...(document.getElementById("__freenet_perm_overlay")?.querySelectorAll("button") ?? [])].find(x => x.innerText.trim() === "Allow")?.click()).catch(() => {}), 700);
  u.ev = (g, a) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(g, a);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/${hash}`);
  if (ready) await pageReady(p);
  return u;
}
let result = "FAIL";
try {
  const [a, x, y, d] = await Promise.all([open(17691, "first", "#/settings"), open(17692, "other", "#/settings"), open(17694, "another", "#/settings"), open(17693, "second", "#/settings")]);
  let words = null;
  const seen = setInterval(async () => { const w = await a.f.locator("form.words-once .shown li").allTextContents().catch(() => []); if (w.length >= 12) words = w.join(" "); }, 200);
  await Promise.all([register(a, "2468101", { say: () => {} }), register(x, "1357911", { say: () => {} }), register(y, "1122334", { say: () => {} })]);
  clearInterval(seen);
  const ids = await Promise.all([a, x, y].map(u => u.ev(async () => (await (await app.require("space")).account()).id)));
  for (const u of [a, x, y]) await until("the card", () => u.ev(async () => ((await (await app.require("directory")).publish()), true)).catch(() => null), 180000);
  const form = d.f.locator(".auth-dialog form.words");
  await wordsForm(d.f.locator(".auth-dialog"));
  await form.locator("textarea[name=words]").fill(words);
  await form.locator("input[name=pin]").fill("9753111");
  await form.locator("input[name=again]").fill("9753111");
  await form.locator("button[type=submit], button:not([type])").first().click();
  await until("the second device logged in", () => d.ev(async id => (await (await app.require("space")).account())?.id === id, ids[0]).catch(() => null), 240000);
  const direct = (u, did) => until("a conversation begun", () => u.ev(async did => (await (await app.require("conversation")).direct(did)).id, did).catch(e => (note("…", e.message.slice(0, 120)), null)), 240000, { every: 3000 });
  const made = [await direct(a, ids[1]), await direct(d, ids[2])];
  await until("both known on the second", () => d.ev(async w => { const l = (await (await app.require("conversation")).list()).map(s => s.id); return w.every(x => l.includes(x)); }, made), 240000, { every: 1000 });
  // (A space of its own on each too: the panel lists them.)
  const space = (u, n) => u.ev(async n => { const sp = await (await app.require("space")).create("server", n); return sp.id; }, n);
  const own = [await space(a, `One ${RUN}`), await space(d, `Two ${RUN}`)];
  await until("both spaces known on the second", () => d.ev(async w => { const l = (await (await app.require("space")).mine()).map(s => s.id); return w.every(x => l.includes(x)); }, own), 240000, { every: 1000 });
  const first = await a.ev(async () => (await (await app.require("space")).account()).self);
  // The contracts of the first device's lists, as the second's page asked for them.
  const gets = await d.ev(async self => [...(await app.require("node")).gets()].map(([id, r]) => [id, r.what ?? ""]).filter(([, w]) => /spaces/.test(w)), first);
  note("its lists of spaces, as asked for:", JSON.stringify(gets.map(([i, w]) => [i.slice(0, 8), w.slice(0, 60)])));
  const mine = await d.ev(async () => [...(await app.require("node")).gets()].length);
  note("asked in all", mine);
  await new Promise(r => setTimeout(r, 15000));
  const which = await d.ev(async self => {
    const S = await app.require("storage"), t = await S.feedsOf("spaces", [self]);
    return [...(await app.require("node")).gets()].map(([id, r]) => [id, r.what ?? ""]).filter(([, w]) => w.includes(self.slice(0, 8)) || /spaces/.test(w)).map(([id, w]) => [id, w.slice(0, 80)]);
  }, first);
  note(JSON.stringify(which).slice(0, 600));
  const hex = id => (/^[0-9a-f]{64}$/.test(id) ? id : Buffer.from(id, "base64").toString("hex"));
  // (The other device's list is asked for first, then its own.)
  const hold = { ids: which.slice(0, 1).map(([id]) => hex(id)), n: 0, until: Infinity, kept: [] };
  await d.p.close();
  await d.c.routeWebSocket(/./, ws => {
    const node = ws.connectToServer();
    ws.onMessage(m => {
      const h = typeof m === "string" ? "" : Buffer.from(m).toString("hex");
      if (h.length < 400 && hold.ids.some(x => h.includes(x)) && Date.now() < hold.until) return void (hold.n++, hold.kept.push(() => node.send(m)));
      node.send(m);
    });
    node.onMessage(m => ws.send(m));
  });
  const v = await open(17693, "front", "#/chat", d.c, false);
  const text = () => v.f.locator("body").innerText({ timeout: 1000 }).catch(() => "");
  const t = {};
  for (const end = Date.now() + 150000; Date.now() < end; ) {
    const s = await text(), shown = await v.f.locator(".cw-side a[href]").evaluateAll(l => l.map(x => x.getAttribute("href"))).catch(() => []), now = ((Date.now() - v.t0) / 1000).toFixed(1);
    if (!t.frame && /New conversation/.test(s)) t.frame = now;
    if (!t.second && shown.includes(`#/chat/${made[1]}`)) t.second = now;
    if (!t.pick && /Pick a conversation/.test(s)) t.pick = now;
    if (!t.coming && /Still loading|has not sent the whole list/.test(s)) t.coming = now;
    if (!t.first && shown.includes(`#/chat/${made[0]}`)) t.first = now;
    if (!t.two && s.includes(`Two ${RUN}`)) t.two = now;
    if (!t.one && s.includes(`One ${RUN}`)) t.one = now;
    if (!t.whole && t.one && t.first && !/Still loading/.test(s)) t.whole = now;
    if (/No conversations yet/.test(s)) t.none = now;
    if (Date.now() - v.t0 > 25000 && hold.until === Infinity && !process.env.SILENT) { (hold.until = 0), hold.kept.forEach(f => f()); note("answered from now on", JSON.stringify(t)); await v.p.screenshot({ path: `${DIR}/front.png` }); }
    if (t.pick && t.second && t.two && t.whole) break;
    await new Promise(r => setTimeout(r, 200));
  }
  note("held", hold.n, "seen at", JSON.stringify(t));
  check(hold.n > 0, "the first device's list was held back");
  check(t.second < 15 && t.pick < 15 && t.two < 15, `the conversation known here shows in the panel (${t.second} s), the space (${t.two} s), and the page (${t.pick} s)`);
  check(!!t.coming, "the rest is said to be coming");
  check(!t.none, "never said to have none");
  if (!process.env.SILENT) check(t.first > 24 && t.one > 24 && !!t.whole, `the first device's show once it is answered (${t.first} s, ${t.one} s), and nothing is said to be loading (${t.whole} s)`);
  const named = await v.ev(async () => (await app.require("node")).waits(40).find(w => /every device/.test(w.what)));
  check(!!named && (process.env.SILENT || named.max > 15000), `the page's record names that wait (${JSON.stringify(named)})`);
  result = bad.length ? "FAIL" : "PASS";
} catch (e) {
  note("CRASH", e.stack?.slice(0, 600));
}
note(`RESULT ${result}`);
await b.close();
process.exit(result === "PASS" ? 0 : 1);
