// K11.3 DISCOVER's LIST OF PUBLIC SPACES PAST ONE BAG (`index.spaces`, `acts::listing`): A (fx) has a public space in it;
// the list's first bag then filled to its cap with made-up spaces; A's next public space goes to the second bag, by A's
// node, and a visitor on fz, logged in to nothing, finds both, on the page that lists them too. Nothing of the first bag
// is put out by it.
//   node k113-spaces-list.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register, nodeTraceRaw } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const fresh = process.argv[2] ?? String(Date.now()).slice(-6);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, JSON.stringify(got)?.slice(0, 500)), ok || fails.push(what));
let pageN = 0;
async function open(port, hash) {
  const ctx = await b.newContext();
  const p = await ctx.newPage();
  await traced(p, `${port}-${++pageN}`, TRACE);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  return { ctx, p, port, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
}
// Each bag of the list, by its own address: how many items, and which of `ids` are in it.
const bags = (u, ids) => u.ev(async ids => {
  const g = await app.require("bags"), out = [];
  for (let k = 0; k < 4; k++) {
    const items = (await g.read(await g.refAddress(`discover:spaces${k ? ` #${k}` : ""}`), "a bag of the list", { strict: true })).map(x => new TextDecoder().decode(x));
    out.push({ n: items.length, has: ids.filter(id => items.some(t => t.includes(id))) });
  }
  return out;
}, ids).catch(e => ({ ERR: e.message }));
const A = await open(17691, "#/chat");
if (await A.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) {
  await A.ev(async () => (await app.require("auth")).logout()).catch(() => {});
  await A.p.reload();
  await pageReady(A.p);
}
await register(A, `${fresh}-a1`, { say });
const make = name => until(`${name} made`, () => A.ev(async name => {
  const sp = await (await app.require("space")).create("server", name);
  const r = await (await app.require("roles")).of(sp);
  await r.settled;
  await r.act({ act: "policy", path: "", action: "read", who: "anyone" });
  return sp.id;
}, name).catch(e => (say(" ", e.message.slice(0, 160)), null)), 180000, { every: 10000 });
const listed = (ids, ms = 900000) => until("listed", async () => { const l = await bags(A, ids); return Array.isArray(l) && ids.every(id => l.some(x => x.has.includes(id))) && l; }, ms, { every: 5000 }).catch(() => bags(A, ids));
const one = await make(`First ${fresh}`);
let t = Date.now();
let l = await listed([one]);
check("a space made public is listed", Array.isArray(l) && l.some(x => x.has.includes(one)), { l, after: `${Math.round((Date.now() - t) / 1000)} s` });
// MADE-UP SPACES (their ids prove no owner: a reader leaves them out), as many as the first bag takes.
await A.ev(async () => {
  const g = await app.require("bags"), at = await g.refAddress("discover:spaces");
  const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(x => x.toString(16).padStart(2, "0")).join("");
  const fake = i => new TextEncoder().encode(JSON.stringify({ id: hex(32), name: `x${i}`, kind: "server", governance: { owner: `did:craftec:z${hex(16)}`, nonce: null } }));
  const Core = (await app.require("node")).glue.CraftworksCore;
  for (;;) {
    const items = await g.read(at, "filling the list", { strict: true });
    if (Core.chained_full(items)) break;
    await Promise.all(Array.from({ length: Math.min(40, Math.max(1, 960 - items.length)) }, (_, i) => g.drop(at, fake(i), "a made-up space")));
  }
});
const before = await bags(A, [one]);
say("filled:", JSON.stringify(before));
check("the first bag is full, the space still in it", before[0]?.n >= 512 && before[0].has.includes(one), before);
// (A page makes the next bag on opening a public space of its own: a new page, as a day later.)
await A.p.reload();
await pageReady(A.p);
const two = await make(`Second ${fresh}`);
t = Date.now();
l = await listed([one, two]);
check("the next space goes to the second bag", l[1]?.has.includes(two) && !l[0].has.includes(two), { l, after: `${Math.round((Date.now() - t) / 1000)} s` });
check("nothing of the first is put out", l[0]?.n === before[0].n && l[0].has.includes(one), l);
// (One page, asked until it shows them, as its list is drawn: it says "still arriving" first — a page asked once and
// closed never saw them.)
let last = null;
const v = await open(17693, "#/discover/board/spaces");
t = Date.now();
const seen = await until("a visitor finds both", async () => {
  const r = await v.ev(async () => ({ list: (await (await app.require("index")).spaces()).map(d => d.id), shown: (await (await app.require("items")).publicSpaces()).map(d => d.id) })).catch(e => ({ ERR: e.message }));
  last = { list: r.list?.length, listed: [one, two].map(id => !!r.list?.includes(id)), shown: [one, two].map(id => !!r.shown?.includes(id)), ERR: r.ERR };
  return last.listed.every(Boolean) && last.shown.every(Boolean) && r;
}, 300000, { every: 1000 }).catch(e => ({ ERR: e.message }));
last.after = `${Math.round((Date.now() - t) / 1000)} s`;
check("a visitor on another node finds both, with none of the made-up ones shown", seen.shown?.length >= 2 && seen.shown.length < 50, { list: seen.list?.length, shown: seen.shown?.length, ERR: seen.ERR, last });
say("the node on it:", JSON.stringify(nodeTraceRaw(17691).filter(x => /Discover|let go/.test(x)).slice(-10)).slice(0, 2000));
say("RESULT", fails.length ? "FAIL " + fails.join("; ") : "PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
