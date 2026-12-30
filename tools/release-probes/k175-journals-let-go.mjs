// k175: THE JOURNALS LEAVE THE ROOM FOR COPIES (12-29, a live node: 4,040 of the delegate's 4,096 places taken, most by 50
// day journals nobody reads). The folder is filled with journals as an earlier page handed them; then a document of many pieces,
// for which there is no place, and "Keep everything now": the journals let go of, every piece of the document copied, no table
// named as without room, and the next page's run lets go of nothing.
//   (FILL=<file>: fills only, notes what it wrote there; FILLED=<file>: goes on from it, on the same nodes; both: hands the journals over again) (SLOW=<dir>: writes `filled` there and waits for `slow` before the button) OUT=… TRACEMOD=…/trace.mjs SITE=… node k175-journals-let-go.mjs <run>
// Slow deletes, as on a busy node: strace -f -p <the node> -e trace=unlink,unlinkat -e inject=unlink,unlinkat:delay_enter=10000
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
import { SITE, traced, traceDir, pageReady, register, until } from "./trace.mjs";
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : String(JSON.stringify(got)).slice(0, 700)), ok || fails.push(what));
const PIN = "734912";
async function person(port, name) {
  const context = await b.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 });
  const open = async hash => {
    const p = await context.newPage();
    await traced(p, `${port}-${Date.now() % 1e6}`, TRACE);
    p.on("pageerror", e => check("no error on the page", false, e.message));
    await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
    await pageReady(p);
    const page = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
    return { p, f: p.frameLocator("#app"), ev: (fn, arg) => page().evaluate(fn, arg) };
  };
  const u = process.env.FILLED && !process.env.FILL ? null : await open("#/settings");
  if (!process.env.FILLED) await register(u, PIN, { called: name, say });
  return { open, u };
}
const ROOM = 4096, DAYS = 6, ROWS = 600;
try {
  const A = await person(17691, "Ann");
  const write = (u, name, rows) => u.ev(async ({ name, rows }) => {
    const [storage, node] = await Promise.all(["storage", "node"].map(m => app.require(m)));
    const t = await storage.table(name);
    await t.settled;
    for (let i = 0; i < rows; i += 30) await t.putRows(Array.from({ length: 30 }, (_, j) => [`k175-${String(i + j).padStart(4, "0")}`, JSON.stringify({ i: i + j, text: [...crypto.getRandomValues(new Uint8Array(1400))].map(b => b.toString(16)).join("") })]));
    await t.flushOwn();
    const own = (await storage.own()).find(x => x.app === name);
    return { name, id: node.hex(own.id), ids: own.blocksNow(), root: own.rootNow() };
  }, { name, rows });
  // The journals, copied as an earlier page did it: head and pieces handed, how each is made told, its record saying so.
  const { readFileSync, writeFileSync, existsSync } = await import("node:fs");
  let days = [], doc;
  // (FILLED=<file>: a set this probe filled before, `FILL` alone; its account still logged in there.)
  if (process.env.FILLED) ({ days, doc } = JSON.parse(readFileSync(process.env.FILLED)));
  if (A.u) {
  // (This page's own keeping copies nothing and lets go of nothing: the document is to find no place, the journals to stay.)
  await A.u.ev(async () => {
    const copies = await app.require("copies");
    window.__hand = copies.hand;
    copies.hand = copies.letGo = async () => false;
    copies.shorten = async () => null;
  });
  if (!doc) for (let d = 1; d <= DAYS; d += 3) days.push(...(await Promise.all([d, d + 1, d + 2].map(x => write(A.u, `moves-202611${String(x).padStart(2, "0")}`, ROWS)))));
  doc ??= await write(A.u, "doc-k175", 600);
  say("journals:", days.map(d => d.ids.length).join(" + "), "pieces; the document:", doc.ids.length);
  const filled = await A.u.ev(async days => {
    const [copies, storage] = await Promise.all(["copies", "storage"].map(m => app.require(m)));
    const recs = await storage.table("keep");
    for (const d of days) {
      if (!(await window.__hand(`t/${d.id}`, 3, d.ids, { root: d.root }))) throw new Error(`${d.name}: not taken whole`);
      await recs.put(d.id, JSON.stringify({ name: d.name, at: Date.now(), tree: d.ids.length, copied: copies.build, onNode: true, by: (await app.require("identity")).build }));
    }
    let c;
    for (let i = 0, was = -1, still = 0; i < 400 && still < 20; i++) (c = await copies.look()), (still = c && c.copies === was ? still + 1 : 0), (was = c?.copies ?? was);
    return c;
  }, days);
  say("filled:", JSON.stringify(filled));
  check("control: the folder is full", filled.known >= ROOM && filled.copies >= ROOM - 20, filled);
  await A.u.p.close();
  if (process.env.FILL) {
    writeFileSync(process.env.FILL, JSON.stringify({ days, doc }));
    await b.close();
    process.exit(fails.length ? 1 : 0);
  }
  }
  // (Deletes slowed from here on, by whoever runs this: its file is waited for.)
  if (process.env.SLOW) {
    writeFileSync(`${process.env.SLOW}/filled`, "");
    await until("the deletes slowed", async () => existsSync(`${process.env.SLOW}/slow`), 60000);
  }
  // THE BUTTON, on a page just opened.
  const run = async () => {
    const u = await A.open("#/settings/storage");
    const button = u.f.locator(".keep-now"), said = u.f.locator(".kept-said");
    await until("the Storage page", () => button.isVisible(), 60000);
    await u.ev(async () => {
      const copies = await app.require("copies");
      const { hand, letGo, shorten } = copies;
      window.__k175 = { hands: 0, lets: 0, steps: 0, no: 0, slowest: 0 };
      const timed = (k, f) => async (...a) => {
        const t0 = performance.now();
        window.__k175[k]++;
        try {
          return await f(...a);
        } catch (e) {
          window.__k175.no++;
          throw e;
        } finally {
          window.__k175.slowest = Math.max(window.__k175.slowest, Math.round(performance.now() - t0));
        }
      };
      Object.assign(copies, { hand: timed("hands", hand), letGo: timed("lets", letGo), shorten: timed("steps", shorten) });
    });
    const t0 = Date.now();
    await button.click();
    await until("the button's answer", async () => (await button.isEnabled()) && /^(Finished|Stopped)|^\d+ of \d+ kept/.test(await said.innerText()), 900000, { every: 1000, said: () => said.innerText() });
    const text = await said.innerText();
    say(`after ${Math.round((Date.now() - t0) / 1000)} s:`, text);
    const { asked, look, has } = await u.ev(async ({ doc, days }) => {
      const [copies, storage, node] = await Promise.all(["copies", "storage", "node"].map(m => app.require(m)));
      const now = (await storage.own()).find(t => node.hex(t.id) === doc);
      const has = {};
      const held = new Set((await copies.held(doc)) ?? []);
      has.doc = now.blocksNow().filter(i => !held.has(i)).length;
      has.journals = 0;
      for (const d of days) for (let i = 0; i < d.ids.length; i += 25) has.journals += await copies.has(d.ids[i]);
      return { asked: window.__k175, look: await copies.look(), has };
    }, { doc: doc.id, days });
    say("asked:", JSON.stringify(asked), "now:", JSON.stringify(look), "not there of the document / still there of the journals:", JSON.stringify(has));
    return { u, text, asked, look, has };
  };
  const first = await run();
  check("no question of it was cut off", !first.asked.no, first.asked);
  check("nothing of the journals is copied any more", first.has.journals === 0, first.has);
  check("every piece of the document is copied", first.has.doc === 0, first.has);
  check("no table named", !/No room|Not copied|not kept/.test(first.text), first.text);
  check("the page says that every piece is copied", (m => m && m[1] === m[2])(/([\d,]+) of ([\d,]+) pieces copied/.exec(first.text)), first.text);
  check("its room is free again", first.look.known < ROOM - 2000, first.look);
  await first.u.p.close();
  const second = await run();
  check("the next page's run lets go of nothing", second.asked.lets + second.asked.steps === 0, second.asked);
  check("…and all is copied still", second.has.doc === 0 && !/No room|Not copied|not kept/.test(second.text), second.text);
} catch (e) {
  check("ran to its end", false, e.message);
}
await b.close();
say(fails.length ? `RESULT FAIL ${fails.length}: ${fails.join("; ")}` : "RESULT PASS");
process.exit(fails.length ? 1 : 0);
