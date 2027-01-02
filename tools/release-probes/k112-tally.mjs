// K11.2 VIEWS COUNTED FROM THE ITEM's OWN LIST, NEVER WHO VIEWED (docs/REWARDS.md §3a: its TALLY, an entry a person by a
// mark), on fx and fy: A (fx) reads what B (fy) posted. One view, with nothing of A in the entry, no pointer to A and no
// row in A's public profile; another mark on another item; the same mark, so one view, on A's second device; time told
// again only once it grew by a quarter; a viewer counted the old way (a reaction) not told again; an item with 1,100 made-up
// viewers (more than one bag holds) still takes and shows a real one and opens no profile for them; a view of a public
// space's item, by an outsider and then by a member, told in the space's list alone; one of a members-only item, in its room.
//   node k112-tally.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, pageReady, until, register, wordsForm, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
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
const out = async u => { if (await u.ev(async () => !!(await (await app.require("auth")).check.strict()))) { await u.f.getByRole("button", { name: "Log out", exact: true }).first().click({ force: true }); await until("logged out", () => u.ev(async () => !(await (await app.require("auth")).check.strict())), 60000); await u.go("#/settings"); } };
const [A, B] = await Promise.all([page(17691), page(17692)]);
await Promise.all([out(A), out(B)]);
let words = null;
const cap = setInterval(async () => { if (words) return; const w = await A.f.locator("form.words-once .shown li").allTextContents().catch(() => []); if (w.length >= 12) words = w.join(" "); }, 200);
const [aDid, bDid] = await Promise.all([register(A, fresh + "1", { say }), register(B, fresh + "2", { say })]); clearInterval(cap);
say("registered", aDid?.slice?.(12, 20), bDid?.slice?.(12, 20));
const refs = await B.ev(async () => { const i = await app.require("items"); const o = []; for (const n of ["one", "two", "three"]) o.push(await i.submit({ title: n, body: "text " + n, kind: "post", audience: "public" })); return o; });
say("B posted", refs);

const about = (u, ref, o = {}) => u.ev(async ([ref, o]) => (await app.require("index")).about(ref, o), [ref, o]);
const seen = (u, ref) => u.ev(async ref => { const i = await (await app.require("items")).get(ref); return i && { counts: i.counts, line: (await app.require("signals")).summary(i) }; }, ref);
const sees = async (what, u, ref, ok, ms = CROSS_DEVICE_MS) => { let got; await until(what, async () => ok((got = await seen(u, ref))), ms, { every: 1000 }).catch(() => {}); check(what, !!got && ok(got), got); };
const entries = (u, ref) => u.ev(async ref => { const b = await app.require("bags"); const all = await b.chain((r, k) => b.refAddress(k ? `${r} #${k}` : r), ref, "a list"); return all.filter(x => x.length === 44 && x[0] === 67 && x[1] === 87 && x[2] === 86 && x[3] === 1).length; }, ref);

// Whatever A says in public of a view: rows in A's profile, or in a space's public table.
const named = sp => A.ev(async ([id, did]) => {
  const [storage, space, content] = await Promise.all(["storage", "space", "content"].map(n => app.require(n)));
  const acc = await space.account(), posts = await storage.publicTail("posts", acc.shared);
  await posts.answer?.();
  const out = posts.rows().filter(r => /👁|⏱|⇣/u.test(r.value ?? "")).map(r => r.value);
  const s = id && (await space.mine()).find(x => x.id === id);
  if (s) { const r = await content.in(space.board(s, { pub: true })); await r.settled; out.push(...r.reactions().filter(x => x.by === did && /^(👁|⏱|⇣)/u.test(x.emoji)).map(x => x.emoji)); }
  return out;
}, [sp ?? null, aDid]);
const raw = (u, ref) => u.ev(async ref => { const b = await app.require("bags"); return (await b.chain((r, k) => b.refAddress(k ? `${r} #${k}` : r), ref, "a list")).map(x => [...x].map(v => v.toString(16).padStart(2, "0")).join("")); }, ref);

// 1. one view
await A.ev(async ref => (await app.require("items")).view(ref), refs[0]);
await sees("B sees one view", B, refs[0], x => x?.counts?.view === 1);
const l = await about(B, refs[0]), bytes = await raw(B, refs[0]);
const ids = await B.ev(async did => { const d = await (await app.require("directory")).devices(did); return [...(Array.isArray(d) ? d : (d?.keys?.() ?? []))].map(String); }, aDid);
const text = bytes.map(h => Buffer.from(h, "hex").toString("latin1")).join();
check("its list holds one 44-byte entry, nothing of A's in it", bytes.length === 1 && bytes[0].length === 88 && l.from.length === 0 && ids.length > 0 && !text.includes(aDid) && !ids.some(k => bytes[0].includes(k.slice(0, 16).toLowerCase())), { bytes, l, ids });
check("nothing in A's public profile says it", (await named()).length === 0, await named());
// 2. time, told again once it grew by a quarter: in seconds, from 5 on
for (const s of [4, 90, 100, 150, 200, 250]) await A.ev(async ([ref, s]) => (await app.require("items")).used(ref, { s, b: 1000 }), [refs[0], s]);
const held = await about(A, refs[0]);
check("4, 90, 100, 150, 200, 250 s: told as 90, 150, 200 and 250", held.tally.length === 1 && held.tally[0].s === 250 && (await entries(A, refs[0])) === 5, { held, entries: await entries(A, refs[0]) });
await sees("still one view", B, refs[0], x => x?.counts?.view === 1 && x.counts.time === 250 && !x.counts.data);
check("still nothing in A's public profile", (await named()).length === 0);
// 3. another item: another mark; and one viewed the old way (a reaction in A's profile) is not told again
const r4 = await B.ev(async () => (await app.require("items")).submit({ title: "four", body: "x", kind: "post", audience: "public" }));
await A.ev(async ref => (await app.require("items")).view(ref), r4);
await sees("a view of another item", B, r4, x => x?.counts?.view === 1);
const m4 = (await about(B, r4)).tally;
check("…by another mark", m4.length === 1 && m4[0].viewer !== held.tally[0].viewer, m4);
await A.ev(async ([ref, me]) => { const i = await app.require("items"); await i.signal(ref, "view"); await (await app.require("index")).point(ref, { from: me }); await i.used(ref, { s: 90 }); }, [refs[2], aDid]);
await sees("a viewer from before is one view", B, refs[2], x => x?.counts?.view === 1);
check("…not told again", (await about(B, refs[2])).tally.length === 0);
// 4. 1,100 made-up viewers, then a real one
const put = await A.ev(async ref => {
  const [node, bags, spaces] = await Promise.all(["node", "bags", "space"].map(n => app.require(n)));
  const Core = node.glue.CraftworksCore, t = performance.now();
  const one = () => bags.chained((r, k) => bags.refAddress(k ? `${r} #${k}` : r), ref, Core.tally_entry(ref, crypto.getRandomValues(new Uint8Array(32)), Math.floor(Date.now() / 86400000), 0), "a made-up viewer");
  for (let i = 0; i < 1100; i += 50) await Promise.all(Array.from({ length: 50 }, one));
  return Math.round(performance.now() - t);
}, refs[1]);
say("1,100 made-up viewers in,", put, "ms");
await A.ev(async ref => (await app.require("items")).view(ref), refs[1]);
await sees("all are counted, the real one with them", B, refs[1], x => x?.counts?.view === 1101);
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
  const list = sref.slice(0, sref.lastIndexOf("/")), sl = await about(B, list);
  check("told in the space's list, with no pointer to A's profile", sl.from.length === 0 && sl.tally.length === 1, sl);
  // A member of it: the same, for what anyone reads; what only members read, in the room.
  const id = list.slice(6);
  const code = await B.ev(async id => (await app.require("conversation")).createInvite((await (await app.require("space")).mine()).find(s => s.id === id), { uses: 1 }), id);
  await A.ev(async c => (await app.require("conversation")).join(c), code);
  const member = () => A.ev(async ([id, did]) => { const sp = (await (await app.require("space")).mine()).find(s => s.id === id); return !!sp && (await (await app.require("roles")).of(sp)).roster().includes(did); }, [id, aDid]).catch(() => false);
  await until("A is a member", member, 300000, { every: 2000 });
  const [open, shut] = await B.ev(async () => { const i = await app.require("items"); const o = []; for (const audience of ["public", "members"]) o.push(await i.submit({ title: `for ${audience}`, body: "x", kind: "post", board: window.__sp.id, audience })); return o; });
  for (const ref of [open, shut]) await until("A reads it", () => A.ev(async ref => !!(await (await app.require("items")).get(ref)), ref).catch(() => false), 120000, { every: 1000 });
  for (const ref of [open, shut]) await A.ev(async ref => { const i = await app.require("items"); await i.view(ref); await i.used(ref, { s: 90 }); }, ref);
  await sees("a member's view of a public item", B, open, x => x?.counts?.view === 1 && x.counts.time === 90);
  await sees("a member's view of a members-only item", B, shut, x => x?.counts?.view === 1 && x.counts.time === 90);
  const rows = await A.ev(async ([id, did]) => { const [space, content] = await Promise.all(["space", "content"].map(n => app.require(n))); const r = await content.in(space.board((await space.mine()).find(s => s.id === id))); await r.settled; return r.reactions().filter(x => x.by === did).map(x => `${x.item} ${x.emoji}`); }, [id, aDid]);
  check("the public one in the list alone, the other in the room alone", rows.length === 2 && rows.every(x => shut.endsWith(x.split(" ")[0])) && (await about(B, list)).tally.length === 2, rows);
  await A.ev(async () => (await app.require("items")).syncPublic());
  check("no public row of A's says any view but the one made the old way", (await named(id)).length === 1, await named(id));
}
// 6. A's second device (B leaves fy): the same mark, so nothing new to say
await out(B);
const d = B.f.locator(".auth-dialog"); await wordsForm(d);
await d.locator("form.words textarea[name=words]").fill(words);
await d.locator("form.words input[name=pin]").fill(fresh + "3"); await d.locator("form.words input[name=again]").fill(fresh + "3");
await d.locator("form.words button[type=submit], form.words button:not([type])").first().click();
await until("A on fy", () => B.ev(async () => (await (await app.require("space")).account())?.id).then(x => x === aDid), 300000, { every: 1000 });
await until("keys", () => B.ev(async () => !!(await (await app.require("keys")).ready())), 120000, { every: 1000 });
await B.ev(async ref => { const i = await app.require("items"); await i.view(ref); await i.used(ref, { s: 600 }); }, refs[0]);
const two = await about(B, refs[0]);
check("A's second device: the same mark, one view, the time theirs now", two.tally.length === 1 && two.tally[0].viewer === held.tally[0].viewer && two.tally[0].s === 600, two);
console.log(failed ? `RESULT FAIL (${failed})` : "RESULT PASS");
await b.close();
process.exit(failed ? 1 : 0);
