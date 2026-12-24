// A PUBLIC SPACE REACHES DISCOVER, AND STAYS OWED UNTIL IT DOES (12-24: the owner's node marked it listed when it was
// SENT; the write waited on a list nobody had made and was let go — in no Discover till the next day). A (fx) makes a
// space and makes it public; a visitor on fz, logged in to nothing, finds it in Discover's list. A PRIVATE space of A's
// is never there. And IDLE COSTS NOTHING: a visitor's Discover left open, a space listed, does not read its list over and
// over (12-24: about 6 times a second, for as long as it was open). Run it on nodes where no space was ever listed: there the list itself is still to be made.
//   node k99-discover-listing.mjs <fresh>
import { readFileSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register, nodeTraceRaw } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
let pageN = 0;
const [fresh] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, JSON.stringify(got)?.slice(0, 700)), ok || fails.push(what));
async function open(port, hash) {
  const ctx = await b.newContext();
  const p = await ctx.newPage();
  await traced(p, `${port}-${++pageN}`, TRACE);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  return { ctx, p, port, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
}
const spaces = u => u.ev(async () => (await (await app.require("index")).spaces()).map(d => d.id)).catch(e => ({ ERR: e.message }));
const V = await open(17693, "#/discover/board");
say("listed before:", JSON.stringify(await spaces(V)));
await V.ctx.close();
const A = await open(17691, "#/chat");
if (await A.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) {
  await A.ev(async () => (await app.require("auth")).logout()).catch(() => {});
  await A.p.reload();
  await pageReady(A.p);
}
A.did = await register(A, `${fresh}-a1`, { say });
const make = (name, pub) => until(`${name} made`, () => A.ev(async ([name, pub]) => {
  const sp = await (await app.require("space")).create("server", name);
  const r = await (await app.require("roles")).of(sp);
  await r.settled;
  if (pub) await r.act({ act: "policy", path: "", action: "read", who: "anyone" });
  return sp.id;
}, [name, pub]).catch(e => (say(" ", e.message.slice(0, 160)), null)), 180000, { every: 10000 });
const shut = await make("Closed room", false);
const id = await make("Open paper", true);
const t0 = Date.now();
say("made public", id.slice(0, 12));
let got = null;
for (const end = t0 + 900000; Date.now() < end; ) {
  const v = await open(17693, "#/discover/board");
  got = await spaces(v);
  await v.ctx.close();
  if (Array.isArray(got) && got.includes(id)) break;
  await new Promise(r => setTimeout(r, 15000));
}
check("a visitor on another node finds the space in Discover's list", Array.isArray(got) && got.includes(id), { got, after: `${Math.round((Date.now() - t0) / 1000)} s` });
check("the private space is not there", Array.isArray(got) && !got.includes(shut), got);
const idle = await open(17693, "#/discover/board");
await until("the visitor's list read", async () => (await spaces(idle)).length > 0, 60000).catch(() => null);
await new Promise(r => setTimeout(r, 15000)); // (what is still arriving, arrived)
const reads = () => (readFileSync(`${TRACE}/17693-${pageN}.trace`, "utf8").match(/posts: Discover: /g) ?? []).length;
const before = reads();
await new Promise(r => setTimeout(r, 30000));
check("a visitor's Discover left open does not read itself over and over", before > 0 && reads() - before <= 10, { before, in30s: reads() - before });
await idle.ctx.close();
say("the node on it:", JSON.stringify(nodeTraceRaw(17691).filter(l => /Discover|held back|let go/.test(l)).slice(-12)).slice(0, 2500));
say("RESULT", fails.length ? "FAIL " + fails.join("; ") : "PASS");
await b.close();
process.exit(0);
