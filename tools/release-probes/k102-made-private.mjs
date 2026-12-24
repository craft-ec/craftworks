// WHAT WAS SAID ABOUT A PUBLIC POST, ONCE THE POST IS NOT PUBLIC (12-24). A (fx) posts in public; A and B (fy) comment
// and vote on it. A guest on fz, logged in to nothing, reads all of it (the control). Then A narrows who sees it — the
// profile's post made private, the space's post kept to its members — and the guest, on a page opened after, reads
// neither the post nor A's words about it in either public place, nor (the space's) B's once B's page has been open again.
//   node k102-made-private.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, JSON.stringify(got)?.slice(0, 700)), ok || fails.push(what));
let pageN = 0;
async function open(port, hash = "#/chat") {
  const ctx = await b.newContext();
  const p = await ctx.newPage();
  await traced(p, `${port}-${++pageN}`, TRACE);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  return { ctx, p, port, fr, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
}
async function join(port, pin) {
  const u = await open(port);
  if (await u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) {
    await u.ev(async () => (await app.require("auth")).logout()).catch(() => {});
    await u.p.reload();
    await pageReady(u.p);
  }
  u.did = await register(u, pin, { say });
  await until("the card written", () => u.ev(async () => ((await (await app.require("directory")).publish()), true)), 180000);
  return u;
}
const tried = (what, u, fn, arg, ms = CROSS_DEVICE_MS) => until(what, () => u.ev(fn, arg).catch(e => (say(" ", what, e.message.split("\n")[0].slice(0, 160)), null)), ms, { every: 3000 });
const submit = (u, it) => tried(`posted ${it.title}`, u, async it => (await app.require("items")).submit({ kind: "post", audience: "public", body: "the post itself", ...it }), it);
const comment = (u, ref, body) => tried(body, u, async ([ref, body]) => (await (await app.require("items")).comment(ref, null, body), true), [ref, body]);
const vote = (u, ref) => tried("voted", u, async ref => (await (await app.require("items")).vote(ref, 1), true), ref);
// EVERY WORD and mark a guest can read in these people's public tails and the space's public place, on a fresh page.
// (A page looked at until it shows what is waited for, `done`: one just loaded lists what has arrived so far — and a new
// one every 30 s: a guest's page reads a space's public feeds as they were when it opened.)
const seenBy = async (dids, desc, done, ms) => {
  for (const end = Date.now() + ms; ; ) {
    const got = await seenOn(dids, desc, done, Math.min(30000, Math.max(0, end - Date.now())));
    if ((!got.ERR && done(got)) || Date.now() > end) return got;
  }
};
const seenOn = async (dids, desc, done, ms) => {
  const v = await open(17693, "#/discover/board");
  const look = () => v.ev(async ([dids, desc]) => {
    const [content, space] = [await app.require("content"), await app.require("space")];
    const rooms = (globalThis.__rooms ??= await Promise.all([...dids.map(did => content.in({ kind: "public", did, name: "posts" })), content.in(space.board(desc, { outside: true }))]));
    await Promise.all(rooms.map(r => r.settled));
    const words = rs => rs.flatMap(r => r.list().map(x => `${x.title ?? ""}|${x.body}`));
    return { account: !!(await space.account()), profile: words(rooms.slice(0, -1)), space: words(rooms.slice(-1)), marks: rooms.flatMap(r => r.reactions().map(x => `${x.emoji} ${x.item}`)) };
  }, [dids, desc]).catch(e => ({ ERR: e.message, profile: [], space: [], marks: [] }));
  let got;
  for (const end = Date.now() + ms; ; ) {
    got = await look();
    if ((!got.ERR && done(got)) || Date.now() > end) break;
    await new Promise(r => setTimeout(r, 2000));
  }
  await v.ctx.close();
  return got;
};
const has = (list, w) => list.some(x => x.includes(w));

const [A, B] = await Promise.all([join(17691, `${fresh}-a1`), join(17692, `${fresh}-b2`)]);
say("A", A.did.slice(12, 20), "B", B.did.slice(12, 20));
const desc = await tried("the public space", A, async () => {
  const sp = await (await app.require("space")).create("server", "Open paper");
  const r = await (await app.require("roles")).of(sp);
  await r.settled;
  await r.act({ act: "policy", path: "", action: "read", who: "anyone" });
  await r.enable("text", true);
  return { id: sp.id, name: sp.name, kind: sp.kind, governance: sp.governance };
});
const code = await A.ev(async id => (await app.require("conversation")).createInvite((await (await app.require("space")).mine()).find(s => s.id === id), { uses: 3 }), desc.id);
await B.ev(async c => (await app.require("conversation")).join(c), code);
await tried("B is a member", B, async id => !!(await (await app.require("space")).mine()).find(s => s.id === id), desc.id);
const p1 = await submit(A, { title: "profile post" });
const p2 = await submit(A, { title: "space post", board: desc.id });
await tried("B reads the space's post, public", B, async ref => (await (await app.require("items")).placeOf(ref)).public === true, p2);
await tried("A lists B", A, async ([id, did]) => (await (await app.require("roles")).of((await (await app.require("space")).mine()).find(s => s.id === id))).roster().includes(did), [desc.id, B.did]);
await Promise.all([(async () => { await comment(A, p1, "A on profile"); await comment(A, p2, "A on space"); await vote(A, p1); })(), (async () => { await comment(B, p1, "B on profile"); await comment(B, p2, "B on space"); })()]);
const WORDS = { profile: ["profile post", "A on profile", "B on profile"], space: ["space post", "A on space", "B on space"] };
const all = g => Object.entries(WORDS).every(([k, ws]) => ws.every(w => has(g[k], w)));
const before = await seenBy([A.did, B.did], desc, all, CROSS_DEVICE_MS);
check("control: a guest reads every word while they are public", all(before) && before.account === false, before);
const aud = (ref, v) => tried(`${v}`, A, async ([ref, v]) => (await app.require("share")).setAudience(ref, v), [ref, v]);
const q1 = await aud(p1, "private");
const q2 = await aud(p2, "members");
const goneA = g => !g.ERR && !has(g.profile, "profile post") && !has(g.profile, "A on profile") && !has(g.space, "space post") && !has(g.space, "A on space") && !g.marks.some(m => m.includes(p1));
// MADE PRIVATE BEFORE 12-24: a comment about it left in A's public tail — as A's page finds it when it next opens.
const left = await A.ev(async ref => {
  const r = await (await app.require("content")).in({ kind: "public", did: ref.slice(0, ref.lastIndexOf("/")), name: "posts" });
  await r.settled;
  await r.putOwn("t0left0000000left", JSON.stringify({ kind: "comment", body: "A from before", at: Date.now(), by: ref.slice(0, ref.lastIndexOf("/")), re: ref, in: ref }));
  return true;
}, q1).catch(e => e.message);
const stale = await seenBy([A.did], desc, g => has(g.profile, "A from before"), 60000);
check("(set up) a comment left public by an earlier version", left === true && has(stale.profile, "A from before"), stale.profile);
const after = await seenBy([A.did, B.did], desc, goneA, 60000);
check("the posts are gone for a guest", !after.ERR && !has(after.profile, "profile post") && !has(after.space, "space post"), after);
check("A's comment on the profile's post is gone for a guest", !after.ERR && !has(after.profile, "A on profile"), after.profile);
check("A's vote on it is gone for a guest", !after.ERR && !after.marks.some(m => m.includes(p1)), after.marks);
check("A's comment on the space's post is gone for a guest", !after.ERR && !has(after.space, "A on space"), after.space);
// WHAT ONLY ITS WRITER'S PAGE CAN TAKE IN, the next time it is open: B's words about both, and A's from before.
await Promise.all([A, B].map(async u => (await u.p.reload(), await pageReady(u.p))));
const later = await seenBy([A.did, B.did], desc, g => !g.ERR && !has(g.space, "B on space") && !has(g.profile, "B on profile") && !has(g.profile, "A from before"), 120000);
check("B's comment on the space's post is gone for a guest once B's page was open", !later.ERR && !has(later.space, "B on space"), later.space);
check("B's comment on A's private post is gone for a guest once B's page was open", !later.ERR && !has(later.profile, "B on profile"), later.profile);
check("A's comment from before is gone for a guest once A's page was open", !later.ERR && !has(later.profile, "A from before"), later.profile);
const mine = await A.ev(async ([a, b]) => { const items = await app.require("items"); return Promise.all([a, b].map(async r => (await items.thread(r)).map(c => c.body))); }, [q1, q2]).catch(e => e.message);
check("A still reads the comments on both", mine[0]?.includes?.("A on profile") && mine[0]?.includes?.("A from before") && mine[1]?.includes?.("A on space") && mine[1]?.includes?.("B on space"), mine);
const back = await aud(q1, "public");
const again = await seenBy([A.did, B.did], desc, g => has(g.profile, "A on profile"), 60000);
check("made public again: A's comment with it", back && has(again.profile, "profile post") && has(again.profile, "A on profile"), again.profile);
console.log(fails.length ? `RESULT FAIL: ${fails.join("; ")}` : "RESULT PASS");
await b.close();
