// K140 A SPACE's LIST OF WRITERS HOLDS EACH DEVICE ONCE, AND A FULL ONE LOSES NOBODY (12-27, live: a list of 1,024 entries,
// the most a bag holds, half of them one device's bare entry). A (fy) makes a space, B (fx) joins; A's new device (fz)
// logs in by the words and its page is opened RELOADS times: entries against devices listed. FILL=n: before that, n bare
// entries more, as the versions before wrote them (a random nonce each). Then C (fw) joins and writes: A and B read it.
//   STAYS=1 (with FILL and BITS=17): only whether what went out while the list filled, put
// back once in vain, is there again (5 min).
//   BITS=15: as if 8 times as many were written. AWAY=1: B's page closed meanwhile, then opened again.
// UPGRADE=<tree>: run on a build before the fix; its list broken, the site is published from <tree> and only one page is
// opened again (WHO=a: A's; z: B's), the refused new device's left as it is: how long until that one writes.
//   RELOADS=3 FILL=0 node k140-writers-list.mjs <fresh>
import { execFileSync } from "node:child_process";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, wordsForm, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url), n = (k, d) => Number(process.env[k] ?? d), RELOADS = n("RELOADS", 3), FILL = n("FILL", 0), BITS = n("BITS", 12), AWAY = !!process.env.AWAY, UPGRADE = process.env.UPGRADE, WHO = process.env.WHO ?? "a";
const [fresh] = process.argv.slice(2);
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
async function open(port) {
  const p = await (await b.newContext()).newPage();
  await traced(p, String(port), TRACE);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}#/settings`); await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  return { p, port, f: p.frameLocator("#app"), ev: (g, a) => fr().evaluate(g, a), again: async () => { await p.reload(); await pageReady(p); } };
}
const fails = [], check = (what, ok, saw) => { say(ok ? "PASS" : "FAIL", what, saw === undefined ? "" : JSON.stringify(saw)); if (!ok) fails.push(what); };
const board = (u, sid, put) => u.ev(async ([sid, put]) => {
  const S = await app.require("space"), sp = (await S.mine()).find(x => x.id === sid);
  if (!sp) return "NO SPACE";
  const t = await (await app.require("storage")).table(S.board(sp).messages, sp);
  await t.settled;
  if (put) await t.put(put[0], put[1]);
  return t.rows().filter(r => r.value).map(r => r.key);
}, [sid, put ?? null]).catch(e => `ERR ${e.message.slice(0, 160)}`);
const seen = async (u, sid, key, ms = 180000) => { const t0 = Date.now(); for (let r; Date.now() - t0 < ms; await sleep(3000)) if (Array.isArray(r = await board(u, sid)) && r.includes(key)) return Math.round((Date.now() - t0) / 1000); return null; };
// The list as this page's node holds it: its entries, the devices they name, and the most one device has.
const list = (u, sid) => u.ev(async sid => {
  const S = await app.require("space"), sp = (await S.mine()).find(s => s.id === sid), I = await app.require("index");
  const x = await I.spacePointers(sp, "writers"), by = new Map();
  for (const i of x) by.set(i.w, (by.get(i.w) ?? 0) + 1);
  return { entries: x.length, devices: by.size, most: Math.max(...by.values()), ws: [...by.keys()], named: x.filter(i => i.did).map(i => i.w) };
}, sid);
const short = l => ({ entries: l.entries, devices: l.devices, most: l.most });
try {
  const [a, z, c] = await Promise.all([open(17692), open(17691), open(17694)]);
  let words = null;
  const looking = setInterval(async () => { const w = await a.f.locator("form.words-once .shown li").allTextContents().catch(() => []); if (w.length >= 12) words = w.join(" "); }, 200);
  const [did] = await Promise.all([register(a, `${fresh}1`, { say }), register(z, `${fresh}2`, { say }), register(c, `${fresh}4`, { say })]);
  clearInterval(looking);
  const [sid, code] = await a.ev(async () => { const s = await (await app.require("space")).create("server", "Listed"); return [s.id, await (await app.require("conversation")).createInvite(s, { uses: 5 })]; });
  const join = u => u.ev(async c => (await app.require("conversation")).join(c).then(() => null), code);
  await join(z);
  await board(a, sid, ["a1", "A"]); await board(z, sid, ["b1", "B"]);
  check("A reads B before", (await seen(a, sid, "b1")) !== null);
  const before = await list(a, sid);
  say("the list:", JSON.stringify(short(before)));
  // (AWAY=1: B's page closed while the list fills. An open page puts its own device back; what is away can't.)
  if (AWAY) { await sleep(30000); await z.p.goto("about:blank"); say("B's page closed"); }
  if (FILL) {
    // (BITS of work each: 12, as written once; 15, what is left of 8 times as many — `core/examples/full_list.rs`.)
    const at = await a.ev(async sid => {
      const S = await app.require("space"), sp = (await S.mine()).find(s => s.id === sid), I = await app.require("index"), glue = (await app.require("node")).glue;
      const hex = async x => (typeof (x = await x) === "string" ? x : [...x].map(v => v.toString(16).padStart(2, "0")).join(""));
      return [await hex((await app.require("bags")).refAddress(`space ${glue.space_table_key(sp.idBytes, "bag-writers")}`)), glue.bag_open_key(sp.idBytes), I.OPEN, JSON.stringify({ w: sp.self })];
    }, sid);
    const nonces = execFileSync(process.env.CARGO ?? "cargo", ["run", "-q", "--release", "--manifest-path", new URL("../../core/Cargo.toml", import.meta.url).pathname, "--example", "full_list", "--", ...at.map(String), String(FILL), String(BITS)], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim().split("\n");
    say("entries made:", nonces.length);
    // (STAYS=1: the first put-back of each device goes nowhere, as one pushed out again before anyone read it there.)
    if (process.env.STAYS) await a.ev(async sid => {
      const I = await app.require("index"), put = I.spacePoint, lost = (window.lostListings = new Set());
      I.spacePoint = async (sp, name, item, o) => (sp.id === sid && name === "writers" && item.did && !lost.has(item.w) ? void lost.add(item.w) : put(sp, name, item, o));
    }, sid);
    // (Put by a core that holds no copy of the list: as the versions before put them, never with more work.)
    await a.ev(async ([at, nonces]) => {
      const N = await app.require("node"), code = await app.require("bag-wasm"), of = s => Uint8Array.from(s.match(/../g), x => parseInt(x, 16));
      const old = new N.glue.CraftworksCore(new TextDecoder().decode(await app.require("identity-build")));
      const one = async x => {
        const [id, frames] = old.bag_add(code, of(at[0]), N.glue.bag_seal(at[1], at[2], new TextEncoder().encode(at[3]), of(x))), key = N.glue.CraftworksCore.id_name(of(id));
        await N.ask(frames, m => m.kind === "put" && m.key === key, "filling the list", 60000);
      };
      for (let i = 0; i < nonces.length; i += 16) await Promise.all(nonces.slice(i, i + 16).map(one));
    }, [at, nonces]);
    await sleep(20000);
    const l = await list(a, sid);
    say("filled:", JSON.stringify(short(l)), "devices lost:", before.ws.filter(w => !l.ws.includes(w)).length, "of", before.ws.length);
    // STAYS=1: nothing more than this: every device is there WITH its account within two minutes, and still is after.
    if (process.env.STAYS) {
      const t0 = Date.now(), gone = async () => { const { named } = await list(a, sid); return before.ws.filter(w => !named.includes(w)).map(w => w.slice(0, 6)); };
      let g, t = null;
      while (Date.now() - t0 < 150000) { g = await gone(); if (g.length) t = null; else t ??= Math.round((Date.now() - t0) / 1000); await sleep(5000); }
      const lost = await a.ev(() => window.lostListings.size);
      if (!lost) { say("RESULT", "NOTHING WENT OUT: run it again"); process.exit(0); }
      check("every device's listing with its account is back, and stays", !g.length, g.length ? g : `${t} s`);
      say("RESULT", fails.length ? `FAIL ${fails.join("; ")}` : "PASS");
      process.exit(0);
    }
  }
  const back = async () => {
    const url = `http://127.0.0.1:${z.port}/v1/contract/web/${SITE}/#/settings`;
    await z.p.goto(url); await pageReady(z.p);
    const t0 = Date.now(), bw = await until("B's device", () => z.ev(async sid => (await (await app.require("space")).mine()).find(s => s.id === sid)?.self, sid).catch(() => null), 120000);
    await board(z, sid);
    let there = false;
    while (!(there = (await list(a, sid)).ws.includes(bw)) && Date.now() - t0 < 120000) await sleep(5000);
    check("B, its page open again, is on the list", there, Math.round((Date.now() - t0) / 1000));
  };
  if (AWAY && !UPGRADE) await back();
  const l = await open(17693), dlg = l.f.locator(".auth-dialog"), form = dlg.locator("form.words");
  await wordsForm(dlg);
  await form.locator("textarea[name=words]").fill(words);
  for (const k of ["pin", "again"]) await form.locator(`input[name=${k}]`).fill(`${fresh}3`);
  await form.locator("button:not([type])").first().click();
  await until("logged in by the words", () => l.ev(async () => (await (await app.require("space")).account())?.id ?? null).catch(() => null).then(x => x === did), 240000, { every: 300 });
  await until("the space on the new device", () => l.ev(async sid => (await (await app.require("space")).mine()).some(s => s.id === sid), sid).catch(() => false), 300000, { every: 1000 });
  say("A's new device lists the space");
  for (let i = 0; i <= RELOADS; i++) {
    if (i) await Promise.all([a, z, l].map(u => u.again()));
    await sleep(60000);
    say(`after ${i} reload(s):`, JSON.stringify(short(await list(a, sid).catch(e => ({ ERR: e.message.slice(0, 100) })))), "on the new device:", JSON.stringify(short(await list(l, sid).catch(e => ({ ERR: e.message.slice(0, 100) })))));
  }
  const refused = async () => { const x = await board(l, sid, ["a0", "refused?"]); return Array.isArray(x) ? null : x; };
  if (UPGRADE) {
    const no = await refused();
    say("before the fix, A's new device:", no ?? "writes");
    if (!no) { say("RESULT", "NOTHING BROKEN: run it again"); process.exit(0); }
    for (const port of [17691, 17692]) execFileSync(new URL("./publish-to.sh", import.meta.url).pathname, [UPGRADE, String(port)], { stdio: "ignore" });
    await sleep(20000);
    await { a, z }[WHO].again();
    const t0 = Date.now();
    say("the fix published; opened again:", WHO === "a" ? "A's page" : "B's page");
    let still = no;
    while ((still = await refused()) && Date.now() - t0 < 600000) await sleep(3000);
    check("the refused device writes, its own page as it was", !still, still ?? `${Math.round((Date.now() - t0) / 1000)} s`);
  }
  if (AWAY && UPGRADE) await back();
  const lw = await board(l, sid, ["a2", "A's new device"]);
  check("A's new device writes", Array.isArray(lw), lw);
  check("B reads A's new device", (await seen(z, sid, "a2")) !== null);
  await join(c);
  const cw = await board(c, sid, ["c1", "C"]);
  check("C joins and writes", Array.isArray(cw), cw);
  const [ra, rz, rc] = await Promise.all([seen(a, sid, "c1"), seen(z, sid, "c1"), seen(c, sid, "b1")]);
  check("A and B read C, C reads B", ra !== null && rz !== null && rc !== null, [ra, rz, rc]);
  const end = await list(a, sid), own = await Promise.all([a, z, l, c].map(u => u.ev(async sid => (await (await app.require("space")).mine()).find(s => s.id === sid)?.self, sid).catch(() => null)));
  check("every device is on the list", own.every(w => w && end.ws.includes(w)), { ...short(end), there: own.map(w => `${w?.slice(0, 6)} ${end.ws.includes(w)}`) });
  if (!FILL) check("no device is on it more than 4 times", end.most <= 4, end.most);
} catch (e) { say("ERR", e.message.slice(0, 400)); fails.push("it stopped"); }
say("RESULT", fails.length ? `FAIL ${fails.join("; ")}` : "PASS");
process.exit(0);
