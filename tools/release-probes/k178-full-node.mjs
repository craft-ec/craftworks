// KEEP EVERYTHING NOW ON A FULL NODE (12-30, live): a 1.0.0 node that holds 8,192 contracts nobody follows deletes the next one as it
// comes, before the copies delegate can look at it: "1,539 of 1,562 pieces copied", ten minutes of trying, and a save read as refused.
// Here fx is filled BEFORE the run (`fill`, tools/cloud) and what fills it is read again and again by this probe, so that new ones go first.
// NEGATIVE CONTROL: daa473be — pieces left without a copy, or a tree block "refused".
//   node k178-full-node.mjs <fresh> <file of the filling's ids, hex, one a line>
import fs from "node:fs";
const PORT = process.env.PORT ?? 17691; // (another: a slow line to the same node, tools beside it)
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
import { SITE, traced, traceDir, pageReady, register, until } from "./trace.mjs";
const TRACE = traceDir(import.meta.url);
const [fresh, file] = process.argv.slice(2);
const ROWS = Number(process.env.ROWS ?? 300);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : String(JSON.stringify(got)).slice(0, 700)), ok || fails.push(what));
const context = await b.newContext({ viewport: { width: 1280, height: 900 } });
const pages = [];
const open = async hash => {
  const p = await context.newPage();
  const label = `17691-${Date.now() % 1e6}`;
  pages.push(`${TRACE}/${label}.trace`);
  await traced(p, label, TRACE);
  await p.goto(`http://127.0.0.1:${PORT}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  const page = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  return { p, f: p.frameLocator("#app"), ev: (fn, arg) => page().evaluate(fn, arg) };
};
const traces = () => pages.flatMap(f => fs.readFileSync(f, "utf8").split("\n"));
try {
  const u = await open("#/settings");
  await register(u, "734912", { called: "Ann", say });
  const write = (names, tag) => u.ev(async ([names, rows, tag]) => {
    const storage = await app.require("storage");
    for (const name of names) {
      const t = await storage.table(name);
      await t.settled;
      for (let i = 0; i < rows; i += 30) await t.putRows(Array.from({ length: 30 }, (_, j) => [`k178-${String(i + j).padStart(4, "0")}`, JSON.stringify({ tag, text: [...crypto.getRandomValues(new Uint8Array(400))].join("") })]));
      await t.flushOwn();
    }
  }, [names, ROWS, tag]);
  await write(["doc-a", "doc-b"], 1);
  say("two documents written");
  // THE NODE's OLD ONES made dear to it.
  const ids = fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
  const warm = await context.newPage();
  await warm.goto(`http://127.0.0.1:17691/v1/contract/web/${SITE}/?fresh=${fresh}#/discover`);
  await pageReady(warm);
  const wf = () => warm.frames().find(x => x !== warm.mainFrame() && x.url() !== "about:srcdoc");
  for (let r = 0; r < 12; r++)
    for (let i = 0; i < ids.length; i += 2000)
      await wf().evaluate(async ids => {
        const { core, ask, bytes } = await app.require("node");
        const q = [...ids];
        await Promise.all(Array.from({ length: 64 }, async () => { for (let id; (id = q.pop()); ) await ask(core.frames_get(bytes(id))[1], x => x.id === id || x.block === id, "warming", 8000).catch(() => null), core.take_got(id); }));
      }, ids.slice(i, i + 2000));
  await warm.close();
  say(`${ids.length} old items read again and again`);
  // Written NOW, on the full node: new trees, whose pieces it deletes as they come.
  const failed = [];
  for (let i = 0; i < 3; i++) if (await write(["doc-a", "doc-b"], 2 + i).then(() => false, e => (failed.push(e.message.slice(0, 200)), true))) say("a save failed:", failed.at(-1));
  await u.p.close();
  const s = await open("#/settings/storage");
  const button = s.f.locator(".keep-now"), said = s.f.locator(".kept-said");
  await until("the Storage page", () => button.isEnabled(), 120000);
  for (const which of ["first", "second"]) {
    const t0 = Date.now();
    await button.evaluate(x => x.click());
    await until("the button's answer", async () => (await button.isEnabled()) && /^(Finished|Stopped)|^\d+ of \d+ kept/.test(await said.innerText()), 1500000, { every: 1000, said: () => said.innerText() }).catch(async e => say("STUCK:", e.message));
    const text = await said.innerText();
    say(`${which}, after ${Math.round((Date.now() - t0) / 1000)} s:`, text);
    const n = /([\d,]+) of ([\d,]+) pieces copied on this device\./.exec(text);
    check(`${which} press: every table kept, every piece copied`, n && n[1] === n[2] && !/No room|Not copied|not kept/.test(text), text);
  }
  say("copies:", JSON.stringify(await s.ev(async () => (await app.require("copies")).look())));
  say("answers:", JSON.stringify(await s.ev(async () => { const { refused, unanswered } = (await app.require("node")).answers(); return { refused, unanswered }; })));
  check("no save failed", !failed.length, failed);
  const refused = traces().filter(l => /a tree block was refused/.test(l));
  check("no save read as refused", !refused.length, refused);
} catch (e) {
  check("ran to its end", false, e.message);
}
await b.close();
say(fails.length ? `RESULT FAIL ${fails.length}: ${fails.join("; ")}` : "RESULT PASS");
process.exit(fails.length ? 1 : 0);
