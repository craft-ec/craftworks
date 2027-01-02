// THE DEPARTED RECORD OF A PUBLIC SPACE ASKED FOR ONLY WHEN IT CAN SAY SOMETHING (01-02, live v531: 26 of 26 asked for in
// one page were not answered in 30 s; that record is made only once somebody left). Three public spaces, each with rules
// written by its owner and by an admin; from the third the admin is removed. A visitor sees the admin's rule in all three,
// and asks for the third's record alone.
//
//   node k195-departed-asked.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
import { SITE, traced, traceDir, pageReady, until, register } from "./trace.mjs";
const DIR = traceDir(import.meta.url), RUN = process.argv[2] ?? Date.now().toString(36);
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
  const a = await open(17691, "owner", "#/settings"), c = await open(17693, "admin", "#/settings");
  await Promise.all([register(a, "2468101", { say: () => {} }), register(c, "1357911", { say: () => {} })]);
  const cat = await c.ev(async () => (await (await app.require("space")).account()).id);
  const roles = (u, id, f, arg) => u.ev(`(async () => { const S = await app.require("space"), sp = (await S.mine.strict()).find(s => s.id === "${id}"), r = await (await app.require("roles")).of(sp); await r.settled; return (${f})(r, ${JSON.stringify(arg ?? null)}, sp); })()`);
  const spaces = [];
  for (let i = 0; i < 3; i++) {
    const d = await a.ev(async n => {
      const sp = await (await app.require("space")).create("server", n);
      return { id: sp.id, kind: sp.kind, name: sp.name, owner: sp.governance.owner, nonce: sp.governance.nonce, governance: sp.governance };
    }, `Asked ${RUN} ${i}`);
    await roles(a, d.id, async r => { await r.act({ act: "policy", path: "", action: "read", who: "anyone" }); await r.enable("text", true); await r.act({ act: "policy", path: "", action: "join", who: "anyone" }); });
    await until("joined", () => c.ev(async d => ((await (await app.require("conversation")).joinOpen(d)), true), d).catch(() => null), 60000, { every: 2000 });
    await until("on the owner's list", () => roles(a, d.id, (r, did) => r.roster().includes(did), cat).catch(() => null), 120000, { every: 1000 });
    await roles(a, d.id, (r, did) => r.grant(did, "admin").then(() => true), cat);
    await until("may set the apps", () => roles(c, d.id, (r, did) => r.can(did, "apps"), cat).catch(() => null), 120000, { every: 1000 });
    await until("the admin's rule written", () => roles(c, d.id, r => r.enable("note", true).then(() => true)).catch(() => null), 120000, { every: 2000 });
    spaces.push(d);
    console.log(at().padStart(4), "space", i, "made, its admin turned Notes on");
  }
  await until("the owner has the last rule", () => roles(a, spaces[2].id, r => r.apps().includes("note")).catch(() => null), 60000);
  await a.ev(async ([id, did]) => (await (await app.require("moderation")).of((await (await app.require("space")).mine()).find(s => s.id === id))).remove(did), [spaces[2].id, cat]);
  await new Promise(r => setTimeout(r, +(process.env.SETTLE ?? 25000)));
  for (const port of [17692, 17694]) {
    const v = await open(port, "visitor", "#/store");
    const see = await v.ev(async ds => {
      const R = await app.require("roles"), out = [], t0 = Date.now();
      for (const d of ds) {
        const t = Date.now();
        let pr = null;
        while (!pr && Date.now() - t < 40000) (pr = await R.ofPublic.strict(d).catch(() => null)) || (await new Promise(r => setTimeout(r, 300)));
        const ready = Date.now() - t;
        while (!pr?.apps().includes("note") && Date.now() - t < 40000) await new Promise(r => setTimeout(r, 100));
        out.push({ note: !!pr?.apps().includes("note"), ready, ms: Date.now() - t, members: pr?.roster().length });
      }
      await new Promise(r => setTimeout(r, 2000));
      const S = await app.require("space"), gets = [...(await app.require("node")).gets()].map(([, r]) => r.what ?? "");
      return { out, asked: ds.map(d => gets.filter(w => w.includes(S.tableOf(d, "pub-departed"))).length), ms: Date.now() - t0, kinds: gets.filter(w => /pub-departed/.test(w)).length };
    }, spaces);
    see.out.forEach((x, i) => check(x.note, `${port}: the admin's rule counts in space ${i}${i === 2 ? ", its admin removed" : ""}: ready after ${x.ready} ms, seen after ${x.ms} ms, ${x.members} on its list`));
    check(!see.asked[0] && !see.asked[1], `${port}: nobody left spaces 0 and 1, and their record is not asked for (asked: ${see.asked}; in the whole page ${see.kinds})`);
    check(see.asked[2] > 0, `${port}: the third's is`);
  }
  result = bad.length ? "FAIL" : "PASS";
} catch (e) {
  console.log(at().padStart(4), "CRASH", e.stack?.slice(0, 600));
}
console.log(at().padStart(4), `RESULT ${result}`);
await b.close();
process.exit(result === "PASS" ? 0 : 1);
