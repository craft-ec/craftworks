// WHAT A PAGE ASKS OF A NODE THAT CAN'T GET A LIST (1-2, members' health reports: one read tried about 100 times in 5 minutes, 30 s each). A (fx) posts 40
// times, so the list is in blocks; B (fy) opens A's profile, with every ask for a block of a list of posts unanswered for 30 s (put into the page's own
// `node.get` by patching packages/node.js first: `globalThis.k194drop`). Counted: how many were sent, for how many blocks. Then they are answered again.
//   node k194-slow-lists.mjs <fresh>      (MINUTES=5)
const { chromium } = await import(process.env.PLAYWRIGHT);
import { SITE, traced, traceDir, pageReady, register, until } from "./trace.mjs";
const TRACE = traceDir(import.meta.url), [fresh] = process.argv.slice(2), MINUTES = Number(process.env.MINUTES ?? 5);
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
async function open(port, hash) {
  const p = await (await b.newContext()).newPage();
  await traced(p, `${port}`, TRACE);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  return { p, f: p.frameLocator("#app"), ev: (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg) };
}
try {
  const V = await open(17692, "#/home"); // (a visitor: what is read is A's alone)
  const A = await open(17691, "#/home");
  await register(A, `${fresh}-k194`, { say });
  const did = await A.ev(async () => (await app.require("space")).me.strict());
  await A.ev(async () => { const items = await app.require("items"); for (let i = 0; i < 40; i++) await items.submit({ kind: "post", audience: "public", board: null, title: `post ${i}`, body: "x".repeat(600) }); });
  say("posted");
  await new Promise(r => setTimeout(r, 15000));
  await V.ev(() => void (globalThis.k194drop = true));
  await V.ev(did => void (location.hash = `#/u/${did}`), did);
  const count = () => V.ev(() => { const a = globalThis.k194?.asks ?? []; return { sent: a.length, blocks: new Set(a).size }; });
  for (let m = 1; m <= MINUTES; m++) await new Promise(r => setTimeout(r, 60000)), say(`after ${m} min`, JSON.stringify(await count()));
  await V.ev(() => void (globalThis.k194drop = false));
  const t0 = Date.now();
  const ok = await until("the posts", async () => { for (const f of V.p.frames()) if (/post 3\d/.test(await f.locator("body").innerText().catch(() => ""))) return true; return false; }, 180000, { every: 1000 }).then(() => true, () => false);
  say("packets come through again: the posts show", ok, `${Math.round((Date.now() - t0) / 1000)} s`);
  console.log(ok ? "RESULT PASS" : "RESULT FAIL: the posts never showed");
} catch (e) {
  say("STOPPED:", String(e?.stack ?? e).slice(0, 800));
  console.log("RESULT FAIL: stopped");
} finally {
  await b.close();
}
