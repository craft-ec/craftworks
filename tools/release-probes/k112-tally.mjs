// K11.2 VIEWS COUNTED FROM THE ITEM's OWN LIST (docs/REWARDS.md §3a: its TALLY, a signed entry a person), on fx and fy: A
// (fx) reads what B (fy) posted. One view, no pointer to A's profile, the entry signed by A's device; time told again only
// once it doubled; a viewer in both the old way and the new counted once; an item with 1,100 made-up viewers (more than
// one bag holds) still takes and shows a real one, opens no profile for them, and a checked read finds the real one alone;
// a view of a public space's item from outside it reaches the space.
//   node k112-tally.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, pageReady, until, register, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const t0 = Date.now(); let failed = 0;
const say = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(0) + "s", ...a);
const check = (w, ok, d) => (ok || failed++, say(ok ? "ok    " : "FAILED", w, d === undefined ? "" : JSON.stringify(d).slice(0, 500)));
const b = await chromium.launch({ executablePath: process.env.CHROME });
const fresh = process.argv[2] ?? String(Date.now()).slice(-6);
async function page(port, ctx) {
  const p = await (ctx ?? (await b.newContext())).newPage();
  const u = { p, port, sent: 0, con: [] };
  p.on("websocket", w => w.on("framesent", () => u.sent++));
  p.on("pageerror", e => u.con.push(e.message));
  setInterval(() => p.evaluate(() => [...(document.getElementById("__freenet_perm_overlay")?.querySelectorAll("button") ?? [])].find(x => x.innerText.trim() === "Allow")?.click()).catch(() => {}), 2000).unref();
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  u.f = p.frameLocator("#app"); u.ev = (g, a) => fr().evaluate(g, a);
  u.go = async h => { await p.goto("about:blank"); await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${Date.now()}${h}`); await pageReady(p); };
  await u.go("#/settings"); return u;
}
const out = async u => { if (await u.ev(async () => !!(await (await app.require("auth")).check.strict()))) { await u.f.getByRole("button", { name: "Log out" }).first().click({ force: true }); await until("logged out", () => u.ev(async () => !(await (await app.require("auth")).check.strict())), 60000); await u.go("#/settings"); } };
const [A, B] = await Promise.all([page(17691), page(17692)]);
await Promise.all([out(A), out(B)]);
const [aDid, bDid] = await Promise.all([register(A, fresh + "1", { say }), register(B, fresh + "2", { say })]);
say("registered", aDid?.slice?.(12, 20), bDid?.slice?.(12, 20));
const refs = await B.ev(async () => { const i = await app.require("items"); const o = []; for (const n of ["one", "two", "three"]) o.push(await i.submit({ title: n, body: "text " + n, kind: "post", audience: "public" })); return o; });
say("B posted", refs);

const about = (u, ref, o = {}) => u.ev(async ([ref, o]) => (await app.require("index")).about(ref, o), [ref, o]);
const seen = (u, ref) => u.ev(async ref => { const i = await (await app.require("items")).get(ref); return i && { counts: i.counts, line: (await app.require("signals")).summary(i) }; }, ref);
const sees = async (what, u, ref, ok, ms = CROSS_DEVICE_MS) => { let got; await until(what, async () => ok((got = await seen(u, ref))), ms, { every: 1000 }).catch(() => {}); check(what, !!got && ok(got), got); };
const entries = (u, ref) => u.ev(async ref => { const b = await app.require("bags"); const all = await b.chain((r, k) => b.refAddress(k ? `${r} #${k}` : r), ref, "a list"); return all.filter(x => x.length === 164).length; }, ref);

// 1. one view
await A.ev(async ref => (await app.require("items")).view(ref), refs[0]);
await sees("B sees one view", B, refs[0], x => x?.counts?.view === 1);
const l = await about(B, refs[0], { checked: true });
const devs = await B.ev(async did => { const d = await (await app.require("directory")).devices(did); return [...(Array.isArray(d) ? d : (d?.keys?.() ?? []))].map(String); }, aDid);
check("its entry is A's, by A's own device, with no pointer to A's profile", l.from.length === 0 && l.tally.length === 1 && l.tally[0].did === aDid && l.tally[0].keys.every(k => devs.includes(k)), { l, devs });
// 2. time, told as it doubles
for (const s of [90, 100, 150, 200]) await A.ev(async ([ref, s]) => (await app.require("items")).used(ref, { s, b: 1000 }), [refs[0], s]);
const held = await about(A, refs[0]);
check("90, 100, 150, 200 s: told at 90 and at 200", held.tally[0]?.s === 200 && (await entries(A, refs[0])) === 3, { held, entries: await entries(A, refs[0]) });
// 3. a viewer the old way (a reaction, and a pointer to their profile) and the new: once
await A.ev(async ([ref, me]) => { const i = await app.require("items"); await i.signal(ref, "view"); await (await app.require("index")).point(ref, { from: me }); await i.used(ref, { s: 5 }); }, [refs[2], aDid]);
await sees("a viewer both ways is one view", B, refs[2], x => x?.counts?.view === 1 && x.counts.time > 0);
// …and where the login build does not sign it (one from before): the old way, a pointer
const r4 = await B.ev(async () => (await app.require("items")).submit({ title: "four", body: "x", kind: "post", audience: "public" }));
await A.ev(async ref => { const id = (await app.require("auth")).identity, was = id.tokenSign; id.tokenSign = async () => ({ refused: "NotAnEntry" }); try { await (await app.require("items")).view(ref); } finally { id.tokenSign = was; } }, r4);
await sees("a view the login build does not sign is still counted, the old way", B, r4, x => x?.counts?.view === 1);
const old = await about(B, r4);
check("…by a pointer to A's profile", old.tally.length === 0 && old.from.includes(aDid), old);
// 4. 1,100 made-up viewers, then a real one
const put = await A.ev(async ref => {
  const [node, bags, spaces] = await Promise.all(["node", "bags", "space"].map(n => app.require(n)));
  const Core = node.glue.CraftworksCore, t = performance.now();
  const one = () => bags.chained((r, k) => bags.refAddress(k ? `${r} #${k}` : r), ref, Core.tally_entry(ref, crypto.getRandomValues(new Uint8Array(32)), crypto.getRandomValues(new Uint8Array(32)), 0, 0, 1, new Uint8Array(64)), "a made-up viewer");
  for (let i = 0; i < 1100; i += 50) await Promise.all(Array.from({ length: 50 }, one));
  return Math.round(performance.now() - t);
}, refs[1]);
say("1,100 made-up viewers in,", put, "ms");
await A.ev(async ref => (await app.require("items")).view(ref), refs[1]);
await sees("all are counted, the real one with them", B, refs[1], x => x?.counts?.view === 1101);
const c = await about(B, refs[1], { checked: true });
check("a checked read finds the real one alone", c.tally.length === 1 && c.tally[0].did === aDid, c.tally.slice(0, 3));
const g = await page(17691, A.p.context());
const s0 = g.sent;
const r = await g.ev(async ref => { const i = await app.require("items"); const t = performance.now(); const l = await i.feed({ person: ref.slice(0, ref.lastIndexOf("/")) }, { kinds: ["post"], sort: "new", window: "all" }); return { ms: Math.round(performance.now() - t), view: l.find(x => x.ref === ref)?.counts?.view }; }, refs[1]);
await g.p.waitForTimeout(6000);
check("a list with it opens no profile for them (under 200 messages)", g.sent - s0 < 200 && r.view === 1101, { ...r, messages: g.sent - s0 });
// 5. a public space's item, read from outside it
const sref = await until("a public space and its post", () => B.ev(async () => {
  const [space, roles, items] = await Promise.all(["space", "roles", "items"].map(n => app.require(n)));
  const sp = (window.__sp ??= await space.create("server", "Open to all"));
  const rs = await roles.of(sp);
  await rs.settled;
  if (!window.__open) await rs.act({ act: "policy", path: "", action: "read", who: "anyone" }), (window.__open = true);
  return items.submit({ title: "in the open", body: "x", kind: "post", board: sp.id, audience: "public" });
}).catch(e => (say(" ", e.message.slice(0, 160)), null)), 60000, { every: 3000 });
await until("B's page has the space open, its list not there", () => seen(B, sref), 60000);
const reached = await until("A finds the space from outside", () => A.ev(async ref => { const i = await app.require("items"); const o = await i.outsideOf(ref); return !!o && !!(await i.get(ref, { outside: o })); }, sref), 240000, { every: 3000 }).catch(e => (say(e.message), false));
check("A reads a public space's item from outside", reached);
if (reached) {
  await A.ev(async ref => { const i = await app.require("items"); await i.view(ref, { outside: await i.outsideOf(ref) }); }, sref);
  // (B's page read the space's list when it opened it, before anyone was in it: it must find out by itself.)
  await sees("its members see A's view", B, sref, x => x?.counts?.view === 1);
  const sl = await about(B, sref.slice(0, sref.lastIndexOf("/")), { checked: true });
  check("told in the space's list, with no pointer to A's profile", sl.from.length === 0 && sl.tally.length === 1 && sl.tally[0].did === aDid, sl);
}
console.log(failed ? `RESULT FAIL (${failed})` : "RESULT PASS");
await b.close();
process.exit(failed ? 1 : 0);
