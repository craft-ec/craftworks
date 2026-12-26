// K122 WHAT A REMOVED PERSON WROTE STAYS (12-25; FOUNDATION "WHERE A DEPARTED ACCOUNT's FEEDS STOOD"; moderation.js
// DEPARTED: "what it wrote still counts, up to there, for everyone who opens the space later, never after"). A (fy), C
// (fz) and D (fw) in one space; D writes a chat message, a post, a file and a table's row, all read by both; A removes D;
// D's page, still open on what it held, writes one of each again. Then A's and C's pages, open and opened afresh, read
// every one from before and none from after.
//   node k122-removed-stays.mjs <fresh>     PUB=1: a public space, read by a visitor on fx too
//                                           WATCH=<ms>: looked at again after that long
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, nodeTrace, pageReady, until, CROSS_DEVICE_MS, register: registerForm } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url), { PUB, WATCH } = process.env;
const [fresh] = process.argv.slice(2);
const site = port => `http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}#/settings`;
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const wait = ms => new Promise(r => setTimeout(r, ms));
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, JSON.stringify(got)?.slice(0, 700) ?? ""), ok || fails.push(what), ok);
const step = async (what, p, ms = 240000) => { say("…", what); let t; try { return await Promise.race([p, new Promise((_, no) => (t = setTimeout(() => no(new Error(`STALLED at: ${what}`)), ms)))]); } finally { clearTimeout(t); } };
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
async function open(port) {
  const p = await (await b.newContext()).newPage();
  await traced(p, String(port), TRACE);
  await p.goto(site(port));
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  return { p, port, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
}
const account = u => u.ev(async () => (await (await app.require("space")).account())?.id ?? null).catch(() => null);
async function register(u, pin) {
  u.did = await registerForm(u, pin, { say });
  await until("the card written", () => u.ev(async () => ((await (await app.require("directory")).publish()), true)).catch(() => null), 180000);
}

// THE SPACE as a page reads it: its first channel's messages, its posts, the file's bytes, the rows of a table.
const look = (u, ids = {}) => u.ev(async ([id, file]) => {
  const S = await app.require("space"), sp = (await S.mine()).find(s => s.id === id);
  if (!sp) return { ERR: "not in my spaces" };
  const soon = (p, ms = 8000) => Promise.race([p, new Promise(r => setTimeout(r, ms))]);
  const said = async f => { try { return await f(); } catch (e) { return `ERR ${String(e.message).slice(0, 120)}`; } };
  return {
    chat: await said(async () => { const ch = (await (await (await app.require("conversation")).channels(sp)).list())[0], r = await (await app.require("content")).in(ch); await soon(r.settled); return r.list().map(x => x.body).sort(); }),
    posts: await said(async () => (await soon((await app.require("items")).list({ board: id }, "new", ["post"], { window: "all" })) ?? []).map(x => x.title).sort()),
    rows: await said(async () => { const t = await (await app.require("storage")).table(S.tableOf(sp, "probe"), sp); await soon(t.settled); return t.rows().filter(r => r.value).map(r => r.key).sort(); }),
    file: file ? await said(async () => { const F = await app.require("files"), b = await soon((async () => new Uint8Array(await (await F.get(await F.current(file))).arrayBuffer()))(), 20000); return b ? b.length === 200000 && b.every((x, i) => x === ((i * 31) & 255)) : "no answer in 20 s"; }) : null,
  };
}, [sid, ids.file ?? null]).catch(e => ({ ERR: e.message.slice(0, 160) }));
// ONE OF EACH WRITTEN by a page, `hold`: by the handles it opened as a member (D's, after it is out).
const writes = (u, tag, hold = false) => u.ev(async ([id, tag, hold]) => {
  const S = await app.require("space");
  if (!hold) {
    const sp = (await S.mine()).find(s => s.id === id), ch = (await (await (await app.require("conversation")).channels(sp)).list())[0];
    window.k122 = { sp, room: await (await app.require("content")).in(ch), board: await (await app.require("content")).in(S.board(sp, { pub: !!window.k122pub })), t: await (await app.require("storage")).table(S.tableOf(sp, "probe"), sp) };
    await k122.room.settled; await k122.t.settled;
  }
  const out = {}, one = async (what, f) => { try { out[what] = (await Promise.race([f(), new Promise((_, no) => setTimeout(() => no(new Error("no answer in 60 s")), 60000))])) ?? true; } catch (e) { out[what] = `ERR ${String(e.message).slice(0, 120)}`; } };
  await one("chat", () => k122.room.post("message", tag));
  await one("post", () => (hold ? k122.board.post("post", tag, { title: tag }) : app.require("items").then(i => i.submit({ board: id, title: tag, body: tag, kind: "post", audience: window.k122pub ? "public" : "members" }))));
  await one("row", () => k122.t.put(tag, tag).then(() => true));
  if (!hold) await one("file", async () => (await app.require("files")).put(new Blob([new Uint8Array(200000).map((_, i) => (i * 31) & 255)]), { space: k122.sp, app: "probe", inline: false }));
  return out;
}, [sid, tag, hold]);
const has = (g, tag, file = true) => !!g && g.chat?.includes?.(tag) && g.posts?.includes?.(tag) && g.rows?.includes?.(tag) && (!file || g.file === true);
const none = (g, tag) => !!g && Array.isArray(g.chat) && ![g.chat, g.posts, g.rows].some(x => x?.includes?.(tag));
const wants = async (u, ids, tags, ms) => { let g; const t0 = Date.now(); await until("all read", async () => { g = await look(u, ids); return tags.every(t => has(g, t, t === "d-before")); }, ms, { every: 3000 }).catch(() => null); return { ok: tags.every(t => has(g, t, t === "d-before")), s: Math.round((Date.now() - t0) / 1000), g }; };
const afresh = async u => { await u.p.goto("about:blank"); await u.p.goto(site(u.port)); await pageReady(u.p); };

let sid;
const [A, D, C] = await Promise.all([open(17692), open(17694), open(17693)]);
await step("A, C and D register", Promise.all([register(A, `${fresh}1`), register(D, `${fresh}2`), register(C, `${fresh}3`)]), 500000);
const desc = await step("A makes a space", A.ev(async pub => {
  const sp = await (await app.require("space")).create("server", "Removed stays"), r = await (await app.require("roles")).of(sp);
  await r.settled;
  if (pub) await r.act({ act: "policy", path: "", action: "read", who: "anyone" });
  await r.enable("text", true);
  return { id: sp.id, name: "Removed stays", kind: sp.kind, governance: sp.governance };
}, !!PUB));
sid = desc.id;
const code = await A.ev(async id => (await app.require("conversation")).createInvite((await (await app.require("space")).mine()).find(s => s.id === id), { uses: 2 }), sid);
await step("C and D join", Promise.all([C, D].map(u => u.ev(async c => (await app.require("conversation")).join(c), code))));
const members = u => u.ev(async id => { const sp = (await (await app.require("space")).mine()).find(s => s.id === id); if (!sp) return 0; const g = (await app.require("members")).group(sp); await g.sync(); return g.placed() ? g.members().length : 0; }, sid).catch(() => 0);
await until("A, C and D placed", async () => (await Promise.all([A, C, D].map(members))).every(n => n === 3), CROSS_DEVICE_MS, { every: 3000 }).catch(e => check(e.message, false));
await until("the space's channel on every page", async () => (await Promise.all([A, C, D].map(u => u.ev(async id => { const sp = (await (await app.require("space")).mine()).find(s => s.id === id); return (await (await (await app.require("conversation")).channels(sp)).list()).length; }, sid).catch(() => 0)))).every(Boolean), CROSS_DEVICE_MS, { every: 3000 });
if (PUB) await Promise.all([A, D].map(u => u.ev(() => void (window.k122pub = true))));
const ids = await step("D writes one of each", writes(D, "d-before"));
say("D wrote", JSON.stringify(ids).slice(0, 400));
await step("A writes one of each", writes(A, "a-before"));
for (const [n, u] of [["A", A], ["C", C]]) { const r = await wants(u, ids, ["d-before", "a-before"], CROSS_DEVICE_MS); check(`${n} reads what D wrote as a member (${r.s} s)`, r.ok, r.g); }
await step("A removes D", A.ev(async ([id, did]) => (await (await app.require("moderation")).of((await (await app.require("space")).mine()).find(s => s.id === id))).remove(did), [sid, D.did]));
await until("D out of A's and C's trees", async () => (await Promise.all([A, C].map(members))).every(n => n === 2), CROSS_DEVICE_MS, { every: 3000 }).catch(e => check(e.message, false));
await step("A writes after", writes(A, "a-after"));
say("D's page writes after its removal:", JSON.stringify(await step("D writes after", writes(D, "d-after", true))));
await wait(20000);
const views = async when => {
  for (const [n, u] of [["A", A], ["C", C]]) {
    const r = await wants(u, ids, ["d-before", "a-before", "a-after"], 60000);
    check(`${n}, ${when}: everything from before the removal is there (${r.s} s)`, r.ok, r.g);
    check(`${n}, ${when}: nothing D wrote after it is`, none(r.g, "d-after"));
  }
};
await views("its page still open");
await Promise.all([afresh(A), afresh(C)]);
await views("its page opened afresh");
if (PUB) {
  const V = await open(17691); let got;
  const titles = () => V.ev(async d => (await (await app.require("items")).list({ outside: d }, "new", ["post"], { window: "all" })).map(x => x.title).sort(), desc).catch(e => [e.message]);
  await until("the visitor reads", async () => (got = await titles()).includes("d-before") && got.includes("a-after"), 120000, { every: 3000 }).catch(() => null);
  check("a visitor reads D's post from before, none from after", got.includes("d-before") && got.includes("a-after") && !got.includes("d-after"), got);
}
if (WATCH) { await wait(Number(WATCH)); await Promise.all([afresh(A), afresh(C)]); await views(`afresh again ${WATCH / 60000} min later`); }
say("THE RECORD:", JSON.stringify(await A.ev(async id => { const S = await app.require("space"), sp = (await S.mine()).find(s => s.id === id), t = await (await app.require("storage")).table(S.tableOf(sp, "departed"), sp); await t.settled; return t.rows().map(r => [r.key.slice(0, 8), r.value]); }, sid).catch(e => e.message)));
await Promise.all([nodeTrace(A, "A", TRACE), nodeTrace(C, "C", TRACE)]);
say("RESULT", fails.length ? `FAIL ${fails.join("; ")}` : "PASS");
process.exit(fails.length ? 1 : 0);
