// THE APP'S OWN PROOF OF STORAGE (TOKEN §7a), on a site published with the token on: B (fy) puts up a public file; A (fx)
// and B keep and prove for as long as asked; then what a statement says of each, and who a payment of the file's readers
// would name as its storers (`keeper.of`).
//   MINUTES=12 node k121-storage.mjs
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, pageReady, register } = await import(new URL("./trace.mjs", import.meta.url));
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a.map(x => (typeof x === "string" ? x : JSON.stringify(x))));
async function open(port) {
  const p = await (await b.newContext()).newPage();
  setInterval(() => p.evaluate(() => [...(document.getElementById("__freenet_perm_overlay")?.querySelectorAll("button") ?? [])].find(x => x.innerText.trim() === "Allow")?.click()).catch(() => {}), 2000).unref();
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${Date.now()}#/settings`);
  await pageReady(p);
  const u = { p, port, f: p.frameLocator("#app"), ev: (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg) };
  await p.waitForTimeout(8000);
  u.did = (await u.ev(async () => (await (await app.require("space")).account())?.id ?? null)) ?? (await register(u, `k121${port}`, { say }));
  return u;
}
const [A, B] = [await open(17691), await open(17692)];
say("A", A.did, "B", B.did);
const ref = await B.ev(async () => {
  const body = new Uint8Array(600000);
  for (let i = 0; i < body.length; i += 60000) crypto.getRandomValues(body.subarray(i, i + 60000));
  const r = await (await app.require("files")).put(new Blob([body]), { space: await (await app.require("space")).account(), public: true, app: "drive" });
  return { id: r.id, key: r.key, size: r.size };
});
say("B's file", ref);
const look = u => u.ev(async ([key, dids]) => {
  const [keeper, statement, node, tokens, clock] = await Promise.all(["keeper", "statement", "node", "tokens", "beacon"].map(n => app.require(n)));
  const epoch = Math.floor((clock.status().height ?? 0) / 1024);
  const proven = {};
  for (const d of dids) proven[d.slice(12, 18)] = await statement.proven(epoch, tokens.hexOf(node.didBytes(d))).catch(e => e.message);
  return { height: clock.status().height, proven, of: await keeper.of(key).then(l => l.map(d => d.slice(12, 18)), e => e.message), status: keeper.status() };
}, [ref.key, [A.did, B.did]]);
const end = Date.now() + Number(process.env.MINUTES ?? 12) * 60000;
while (Date.now() < end) {
  await A.p.waitForTimeout(60000);
  for (const u of [A, B]) say(u === A ? "A" : "B", await look(u).catch(e => e.message.slice(0, 200)));
}
await b.close();
process.exit(0);
