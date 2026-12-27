// K11.1 USE COUNTED ONCE, NEVER LOST (docs/REWARDS.md §3a), on fx and fy: A (fx, and its second device on fy) uses what B
// posted. Two devices, then two tabs, counting one item at once are added up; a write refused once is not lost; a made-up
// total is bounded by the item's age; a public total is one row; a day's statement adds every page's rows, and takes a
// device's late one within its grace.
//   node k111-usage.mjs <fresh>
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
say("registered", aDid?.slice?.(12, 20), bDid?.slice?.(12, 20), !!words);
const refs = await B.ev(async () => { const i = await app.require("items"); const o = []; for (const n of ["one", "two", "three"]) o.push(await i.submit({ title: n, body: "text " + n, kind: "post", audience: "public" })); return o; });
say("B posted", refs);
// B leaves fy; A's second device comes in there
await B.f.getByRole("button", { name: "Log out", exact: true }).first().click({ force: true });
await until("logged out", () => B.ev(async () => !(await (await app.require("auth")).check.strict())), 60000);
await B.go("#/settings");
const d = B.f.locator(".auth-dialog"); await wordsForm(d);
await d.locator("form.words textarea[name=words]").fill(words);
await d.locator("form.words input[name=pin]").fill(fresh + "3"); await d.locator("form.words input[name=again]").fill(fresh + "3");
await d.locator("form.words button[type=submit], form.words button:not([type])").first().click();
await until("A on fy", () => B.ev(async () => (await (await app.require("space")).account())?.id).then(x => x === aDid), 300000, { every: 1000 });
await until("keys", () => B.ev(async () => !!(await (await app.require("keys")).ready())), 120000, { every: 1000 });
const A2 = B; say("A's second device in on fy");
const watch = `async (ref, n) => { const u = await app.require("usage"); const m = Object.assign(new EventTarget(), { currentTime: 0, paused: false, seeking: false, playbackRate: 1 }); u.watch(m, ref, { kind: "video", title: "x" }); for (let i = 0; i <= n; i++) { m.currentTime = i; m.dispatchEvent(new Event("timeupdate")); } }`;
const use = (u, ref, n) => u.ev(async ([w, ref, n]) => { await (0, eval)(w)(ref, n); await (await app.require("usage")).flush(); }, [watch, ref, n]);
const secs = (u, ref) => u.ev(async ref => (await (await app.require("usage")).month()).filter(x => x.ref === ref).map(x => x.s).reduce((a, b) => a + b, 0), ref);
const settle = async (what, us, ref, want) => { let got; const t = Date.now(); await until(what, async () => { got = await Promise.all(us.map(u => secs(u, ref))); return got.every(x => x === want); }, CROSS_DEVICE_MS, { every: 2000 }).catch(() => {}); check(what, got.every(x => x === want), { want, got, after: `${Math.round((Date.now() - t) / 1000)} s` }); };
// 1. two devices at once
await Promise.all([use(A, refs[0], 40), use(A2, refs[0], 30)]);
await settle("two devices at once: 40 s + 30 s", [A, A2], refs[0], 70);
// 2. two tabs of one node at once
const tab = await page(17691, A.p.context());
await secs(tab, refs[1]);
await Promise.all([use(A, refs[1], 25), use(tab, refs[1], 20)]);
await settle("two tabs at once: 25 s + 20 s", [A, tab], refs[1], 45);
// 3. a write that fails once
await A.ev(async ([w, ref]) => { const s = await app.require("storage"); const t = await s.table("usage"); const put = t.put; let n = 0; try { t.put = async (...a) => { if (n++ < 2) throw new Error("the node was busy"); return put(...a); }; window.__patched = t.put !== put; } catch (e) { window.__patched = String(e); } await (0, eval)(w)(ref, 15); await (await app.require("usage")).flush(); try { t.put = put; } catch {} await (await app.require("usage")).flush(); }, [watch, refs[2]]);
say("patched:", await A.ev(() => window.__patched));
await settle("a write the node refused once: 15 s", [A], refs[2], 15);
// 4. a false total
await A.ev(async ref => (await app.require("items")).signal(ref, "time", 1e12), refs[0]);
const seen = async (u, ref) => u.ev(async ref => { const i = (await (await app.require("items")).feed({ person: ref.slice(0, ref.lastIndexOf("/")) }, { kinds: ["post"], sort: "new", window: "all" })).find(x => x.ref === ref); return i && { counts: i.counts, line: (await app.require("signals")).summary(i) }; }, ref);
let S; await until("seen", async () => (S = await seen(A2, refs[0]))?.counts?.time > 0, CROSS_DEVICE_MS).catch(() => {});
check("a false total of 1e12 s is not shown", !(S?.counts?.time > 1e6) && S?.counts?.time > 0, S);
// 5. one row a total, and the day's statement
const r = await A.ev(async ref => {
  const items = await app.require("items"), space = await app.require("space"), storage = await app.require("storage"), usage = await app.require("usage");
  const out = {};
  const acc = await space.account();
  const mark = "23f1", tail12 = acc.id.slice(12, 24);
  // a sum in one's own profile, beside a row the version before wrote
  const posts = await storage.publicTail("posts", acc.shared); await posts.answer?.();
  const id = ref;
  await posts.put("r-" + id + "-" + mark + "-36-30-" + tail12, JSON.stringify({ kind: "reaction", item: id, emoji: "⏱60", at: Date.now(), by: acc.id }));
  await items.signal(ref, "time", 120); await items.signal(ref, "time", 180);
  const mineOf = t => t.rows().filter(r => r.value && r.key.includes(mark)).map(r => JSON.parse(r.value).emoji);
  out.profile = mineOf(posts);
  // …and in a space's room
  const sp = await space.create("server", "Counted");
  const sref = await items.submit({ title: "in it", body: "x", kind: "post", board: sp.id, audience: "members" });
  await items.signal(sref, "time", 10); await items.signal(sref, "time", 25); await items.signal(sref, "view");
  await new Promise(r => setTimeout(r, 500));
  out.space = (await items.feed({ space: sp.id }, { kinds: ["post"], sort: "new", window: "all" })).find(x => x.ref === sref)?.counts;
  // the day's statement: a contribution, two pages' rows of yesterday, then a third that arrives late
  const day = usage.dayOf(Date.now() - 86400000), today = usage.dayOf();
  const c = await storage.table("contrib"), u = await storage.table("usage"); await c.settled; await u.settled;
  await c.put("c:1", JSON.stringify({ at: Date.now() - 5 * 86400000, amount: 30, days: 30 }));
  const by = n => "did:craftec:" + n + "/t1";
  const row = (d, n, tag, s) => u.put("d:" + d + ":" + by(n) + tag, JSON.stringify({ kind: "video", s, b: 0, n: 0 }));
  await row(day, "ana", "#aaaaaaaa", 100); await row(day, "ana", "#bbbbbbbb", 200); await row(day, "ben", "#aaaaaaaa", 100);
  await usage.publishStatements();
  const st = await storage.publicTail("statements", acc.shared); await st.answer?.();
  const get = d => JSON.parse(st.rows().find(r => r.key === d)?.value ?? "null");
  out.first = get(day);
  await row(day, "ben", "#cccccccc", 200);
  await usage.publishStatements();
  out.late = get(day); out.today = get(today); out.days = st.rows().map(r => r.key);
  const l = await usage.ledger(); out.refused = l.refused; out.total = l.total;
  return out;
}, refs[0]);
check("a sum is one row, the old version's gone", JSON.stringify(r.profile) === '["⏱180"]', r.profile);
check("…and in a space", r.space?.time === 25 && r.space?.view === 1, r.space);
const share = (s, n) => (s?.creators?.["did:craftec:" + n] ?? 0) + (s?.unclaimed?.["did:craftec:" + n] ?? 0);
check("yesterday: every page's rows added (3 to 1)", Math.abs(share(r.first, "ana") / share(r.first, "ben") - 3) < 1e-6 && r.first.final === false, r.first);
check("a device's late row is counted within the grace (1 to 1)", Math.abs(share(r.late, "ana") / share(r.late, "ben") - 1) < 1e-6, r.late);
check("every day adds up", r.refused === 0, { days: r.days, total: r.total, today: r.today });
console.log(failed ? `RESULT FAIL (${failed})` : "RESULT PASS");
await b.close();
process.exit(failed ? 1 : 0);
