// A PUBLIC RULE WRITTEN AFTER ITS WRITER WAS PUT OUT COUNTS FOR NOBODY OUTSIDE (beside k195: the departed record is read
// only when a rule's writer is nobody's device). Two public spaces, an admin with two devices who turned Notes on in both.
// Put out of the first; its second device dropped from its account, still an admin of the second. Each page, still open,
// then writes two more rules by hand: one of now, one dated before. A visitor reads both spaces: Notes counts, the late
// ones don't; with the record's answer 6 s late, and with none at all, they don't either.
//
//   node k196-late-acts.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
import { SITE, traced, traceDir, pageReady, until, register, wordsForm } from "./trace.mjs";
const DIR = traceDir(import.meta.url), RUN = process.argv[2] ?? Date.now().toString(36);
const T0 = Date.now(), at = () => ((Date.now() - T0) / 1000).toFixed(0), bad = [];
const note = (...a) => console.log(at().padStart(4), ...a);
const check = (ok, what) => (note(ok ? "PASS" : "FAIL", what), ok || bad.push(what));
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
// `hold`: { ids, ms }: what the node is asked of those contracts answers that much later (Infinity: never).
async function open(port, label, hash, hold = null) {
  const c = await b.newContext({ viewport: { width: 1280, height: 800 } });
  const held = { n: 0 };
  if (hold)
    await c.routeWebSocket(/./, ws => {
      const node = ws.connectToServer();
      ws.onMessage(m => {
        const id = typeof m === "string" ? "" : Buffer.from(m).toString("hex");
        if (!hold.ids.some(x => id.includes(x))) return node.send(m);
        held.n++;
        if (hold.ms !== Infinity) setTimeout(() => node.send(m), hold.ms);
      });
      node.onMessage(m => ws.send(m));
    });
  const p = await c.newPage(), u = { p, port, f: p.frameLocator("#app"), held };
  await traced(p, `${port}-${label}`, DIR);
  setInterval(() => p.evaluate(() => [...(document.getElementById("__freenet_perm_overlay")?.querySelectorAll("button") ?? [])].find(x => x.innerText.trim() === "Allow")?.click()).catch(() => {}), 700);
  u.ev = (g, a) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(g, a);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/${hash}`);
  await pageReady(p);
  return u;
}
const roles = (u, id, f, arg) => u.ev(`(async () => { const S = await app.require("space"), sp = (await S.mine.strict()).find(s => s.id === "${id}"), r = await (await app.require("roles")).of(sp); await r.settled; return (${f})(r, ${JSON.stringify(arg ?? null)}, sp); })()`);
// The space's public rules as this page holds them, kept open.
const holds = (u, id) => u.ev(async id => {
  const S = await app.require("space"), sp = (await S.mine.strict()).find(s => s.id === id);
  window.k196 = { sp, t: await (await app.require("storage")).table(S.tableOf(sp, "pub-acts"), sp) };
  await window.k196.t.settled;
  return true;
}, id);
// Two rules by hand, as its own turning Notes on reads: one of now, one dated a minute before that.
const late = (u, apps = ["wiki", "sheets"]) => u.ev(async apps => {
  (await app.require("storage")).refuse(null); // (a page that doesn't refuse itself, as somebody else's would be)
  const { t, sp } = window.k196, mine = t.each().filter(r => r.value && r.id?.startsWith(sp.self)).map(r => ({ key: r.key, v: JSON.parse(r.value) })).find(r => JSON.stringify(r.v).includes('"note"'));
  if (!mine) return "its own rule is not in its table";
  const wrote = [];
  for (const [app, when] of [[apps[0], Date.now()], [apps[1], mine.v.at - 60000]]) {
    const key = mine.key.slice(0, -4) + Math.floor(Math.random() * 65536).toString(16).padStart(4, "0");
    wrote.push([app, await t.put(key, JSON.stringify({ ...mine.v, at: when }).replaceAll('"note"', `"${app}"`)).then(() => "written", e => e.message.slice(0, 120))]);
  }
  return wrote;
}, apps);
let result = "FAIL";
try {
  const a = await open(17691, "owner", "#/settings"), c = await open(17693, "admin", "#/settings"), d = await open(17694, "second", "#/settings");
  let words = null;
  const seen = setInterval(async () => { const w = await c.f.locator("form.words-once .shown li").allTextContents().catch(() => []); if (w.length >= 12) words = w.join(" "); }, 200);
  await Promise.all([register(a, "2468101", { say: () => {} }), register(c, "1357911", { say: () => {} })]);
  clearInterval(seen);
  const cat = await c.ev(async () => (await (await app.require("space")).account()).id);
  await until("the admin's card", () => c.ev(async () => ((await (await app.require("directory")).publish()), true)).catch(() => null), 180000);
  const form = d.f.locator(".auth-dialog form.words");
  await wordsForm(d.f.locator(".auth-dialog"));
  await form.locator("textarea[name=words]").fill(words);
  await form.locator("input[name=pin]").fill("9753111");
  await form.locator("input[name=again]").fill("9753111");
  await form.locator("button[type=submit], button:not([type])").first().click();
  await until("the second device logged in", () => d.ev(async id => (await (await app.require("space")).account())?.id === id, cat).catch(() => null), 240000);
  note("the admin has two devices");
  const spaces = [];
  for (const [i, u] of [[0, c], [1, d]]) {
    const s = await a.ev(async n => { const sp = await (await app.require("space")).create("server", n); return { id: sp.id, kind: sp.kind, name: sp.name, owner: sp.governance.owner, nonce: sp.governance.nonce, governance: sp.governance }; }, `Late ${RUN} ${i}`);
    await roles(a, s.id, async r => { await r.act({ act: "policy", path: "", action: "read", who: "anyone" }); await r.enable("text", true); await r.act({ act: "policy", path: "", action: "join", who: "anyone" }); });
    await until("joined", () => c.ev(async d => ((await (await app.require("conversation")).joinOpen(d)), true), s).catch(() => null), 60000, { every: 2000 });
    await until("on the owner's list", () => roles(a, s.id, (r, did) => r.roster().includes(did), cat).catch(() => null), 120000, { every: 1000 });
    await roles(a, s.id, (r, did) => r.grant(did, "admin").then(() => true), cat);
    await until("Notes turned on by the admin's device", () => roles(u, s.id, (r, did) => r.can(did, "apps") && r.enable("note", true).then(() => true), cat).catch(() => null), 300000, { every: 2000 });
    await until("its rules held open", () => holds(u, s.id).catch(() => null), 60000);
    await until("the owner reads it", () => roles(a, s.id, r => r.apps().includes("note")).catch(() => null), 120000, { every: 1000 });
    // (A rule written by hand counts while its writer may: what the late ones below are measured against.)
    note("by hand, while it may:", JSON.stringify(await late(u, ["slides", "drive"])));
    await until("the owner reads that too", () => roles(a, s.id, r => r.apps().includes("slides")).catch(() => null), 60000).catch(() => check(false, `space ${i}: a rule by hand counts while its writer may`));
    spaces.push(s);
  }
  note("Notes on in both, by one device each");
  await new Promise(r => setTimeout(r, 20000));
  const devices = () => c.ev(async () => (l => (l.members ?? l).length)(await (await app.require("membership")).nodes.strict())).catch(() => null);
  note("devices", await devices());
  // (It loads the page again when done: the answer is the list after it.)
  await c.ev(async words => {
    const M = await app.require("membership"), all = await M.nodes.strict(), me = (await (await app.require("space")).account()).self, other = (all.members ?? all).find(m => m.key !== me);
    await M.remove(other.index, (await app.require("node")).glue.CraftworksCore.entropy_of(words));
  }, words).catch(e => note("…", e.message.slice(0, 160)));
  await pageReady(c.p);
  await until("one device left", async () => (await devices()) === 1, 120000, { every: 2000 }).catch(async () => note("devices now", await devices()));
  await until("the first space's rules held open again", () => holds(c, spaces[0].id).catch(() => null), 120000, { every: 1000 });
  await a.ev(async ([id, did]) => (await (await app.require("moderation")).of((await (await app.require("space")).mine()).find(s => s.id === id))).remove(did), [spaces[0].id, cat]);
  note("put out of the first space; the second device dropped");
  await new Promise(r => setTimeout(r, 30000));
  note("written after: put out", JSON.stringify(await late(c).catch(e => e.message.slice(0, 200))), "· dropped", JSON.stringify(await late(d).catch(e => e.message.slice(0, 200))));
  await new Promise(r => setTimeout(r, 10000));
  const look = async (hold, ms) => {
    const v = await open(17692, hold ? `late${hold.ms}` : "visitor", "#/store", hold);
    const see = await v.ev(async ([ds, ms]) => {
      const R = await app.require("roles"), out = [];
      for (const d of ds) {
        const t = Date.now();
        let pr = null;
        while (!pr && Date.now() - t < 40000) (pr = await R.ofPublic.strict(d).catch(() => null)) || (await new Promise(r => setTimeout(r, 300)));
        const ready = Date.now() - t, first = pr?.apps().filter(x => ["note", "slides", "wiki", "sheets"].includes(x));
        while (!pr?.apps().includes("note") && Date.now() - t < ms) await new Promise(r => setTimeout(r, 100));
        const ok = Date.now() - t;
        await new Promise(r => setTimeout(r, 4000));
        out.push({ ready, first, note: pr?.apps().includes("note") ? ok : null, late: pr?.apps().filter(x => ["wiki", "sheets"].includes(x)), all: pr?.apps() });
      }
      const gets = [...(await app.require("node")).gets()], S = await app.require("space");
      return { out, ids: gets.filter(([, r]) => ds.some(d => (r.what ?? "").includes(S.tableOf(d, "pub-departed")))).map(([id]) => id), acts: gets.filter(([, r]) => ds.some(d => (r.what ?? "").includes(S.tableOf(d, "pub-acts")))).length };
    }, [spaces, ms]);
    return { ...see, held: v.held.n };
  };
  const hex = id => (/^[0-9a-f]{64}$/.test(id) ? id : Buffer.from(id, "base64").toString("hex"));
  const now = await look(null, 40000);
  note("seen", JSON.stringify(now.out), "records asked for:", now.ids.length, now.ids[0]);
  now.out.forEach((x, i) => (check(x.note !== null && x.all.includes("slides"), `space ${i}: what was written before counts`), check(!x.late?.length, `space ${i}: nothing written after does (${x.late})`)));
  for (const ms of [6000, Infinity]) {
    const s = await look({ ids: now.ids.map(hex), ms }, ms === Infinity ? 15000 : 40000);
    note(`the record ${ms === Infinity ? "never answered" : "6 s late"}: held ${s.held}`, JSON.stringify(s.out));
    check(s.held > 0, "its answers were held back");
    s.out.forEach((x, i) => (check(!x.late?.length && !x.first?.some(y => !["note", "slides"].includes(y)), `space ${i}: nothing written after counts`), ms === Infinity || check(x.note !== null, `space ${i}: Notes counts once the record is here (${x.note} ms)`)));
  }
  result = bad.length ? "FAIL" : "PASS";
} catch (e) {
  note("CRASH", e.stack?.slice(0, 600));
}
note(`RESULT ${result}`);
await b.close();
process.exit(result === "PASS" ? 0 : 1);
