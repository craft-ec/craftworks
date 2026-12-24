// WHO JOINED BY A CODE, SEEN BY A VISITOR (12-24, Blog's visitor saw 5 of 9 articles: the owner's alone). A (fx) owns a
// public space, B (fy) joins it by a code, both write a public post. A visitor on fz, logged in to nothing, sees both
// posts and both members — and nothing the visitor can read holds the code. FORGED: B writes a vouch and a join for Z
// (fz, never let in), and Z a join of its own: Z is no member to anyone. PRIVATE: a second space of A's, B in by a code:
// no vouch is ever written there, and a visitor sees its owner alone.
//   node k100-public-joiner.mjs <fresh>
//   OLD=<built tree before> NEW=<built tree under test> node k100-public-joiner.mjs <fresh>
// With OLD and NEW: everything up to the visitor is made on OLD (the control: the visitor sees A alone), then NEW is
// published and A logs in again; B's page is never opened again, and nobody joins again.
import { execSync } from "node:child_process";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register, loginForm, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const here = new URL(".", import.meta.url).pathname;
let pageN = 0;
const [fresh] = process.argv.slice(2);
const { OLD, NEW } = process.env;
const site = port => `http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}`;
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, JSON.stringify(got)?.slice(0, 700)), ok || fails.push(what));
const step = async (what, p, ms = 420000) => { say("…", what); let t; try { return await Promise.race([p, new Promise((_, no) => (t = setTimeout(() => no(new Error(`STALLED at: ${what}`)), ms)))]); } finally { clearTimeout(t); } };
const manifest = port => execSync(`curl -sf -m 60 "http://127.0.0.1:${port}/v1/contract/web/${SITE}/manifest.json" | sha256sum | cut -c1-12`, { encoding: "utf8" }).trim();
const publish = dir => { for (const port of [17691, 17692, 17693]) say(`publish ${dir.split("/").pop()} to ${port}:`, execSync(`bash ${here}publish-to.sh ${dir} ${port}`, { encoding: "utf8" }).trim().replace(/\n/g, " | ")); };
async function load(u, hash) {
  for (let end = Date.now() + 300000; ; ) {
    await u.p.goto("about:blank");
    await u.p.goto(site(u.port) + hash);
    await pageReady(u.p);
    const [v, want] = [await u.fr()?.evaluate(() => app.siteV).catch(() => null), manifest(u.port)];
    if (v === want) return u;
    if (Date.now() > end) throw new Error(`the page on ${u.port} runs ${v ?? "nothing"}, not ${want}`);
  }
}
async function open(port, hash = "#/chat") {
  const ctx = await b.newContext();
  const p = await ctx.newPage();
  await traced(p, `${port}-${++pageN}`, TRACE);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  return load({ ctx, p, port, fr, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) }, hash);
}
async function join(port, pin) {
  const u = await open(port);
  if (await u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) {
    await u.ev(async () => (await app.require("auth")).logout()).catch(() => {});
    await load(u, "#/chat");
  }
  u.did = await register(u, pin, { say });
  await until("the card written", () => u.ev(async () => ((await (await app.require("directory")).publish()), true)).catch(() => null), 180000);
  return u;
}
// A public space and a private one of A's; `text` read by anyone in the first.
const make = (u, name, pub) => until(`${name} made`, () => u.ev(async ([name, pub]) => {
  const sp = await (await app.require("space")).create("server", name);
  const r = await (await app.require("roles")).of(sp);
  await r.settled;
  if (pub) await r.act({ act: "policy", path: "", action: "read", who: "anyone" });
  if (pub) await r.enable("text", true); // (Blog and Board on)
  const { id, kind, governance } = sp;
  return { id, name, kind, governance };
}, [name, pub]).catch(e => (say(" ", e.message.slice(0, 160)), null)), 180000, { every: 10000 });
const invite = (u, id) => u.ev(async id => (await app.require("conversation")).createInvite((await (await app.require("space")).mine()).find(s => s.id === id), { uses: 3 }), id);
const enter = (u, code) => u.ev(async c => (await app.require("conversation")).join(c), code);
const listed = (u, id, did) => until("joined", () => u.ev(async ([id, did]) => { const sp = (await (await app.require("space")).mine()).find(s => s.id === id); return sp && (await (await app.require("roles")).of(sp)).roster().includes(did); }, [id, did]).catch(() => null), CROSS_DEVICE_MS, { every: 5000 });
const post = (u, id, title) => until(`posted: ${title}`, () => u.ev(async ([id, title]) => (await app.require("items")).submit({ board: id, title, body: "for everyone", kind: "post", audience: "public" }), [id, title]).catch(e => (say(" ", e.message.slice(0, 160)), null)), CROSS_DEVICE_MS, { every: 10000 });
// What a VISITOR gets: the members and posts, and every public act it read, raw.
const seen = (u, desc) => u.ev(async desc => {
  const r = await (await app.require("roles")).ofPublic(desc);
  await r.settled;
  await r.refresh();
  const got = await (await app.require("items")).list({ outside: desc }, "new", ["post"], { window: "all" });
  return { members: r.roster(), posts: got.map(x => x.title).sort(), acts: r.acts() };
}, desc).catch(e => ({ ERR: e.message, members: [], posts: [], acts: [] }));
// (ONE PAGE, looked at until it shows what is waited for: a page just loaded lists what has arrived so far, and a load
// before every look only ever saw that.)
const visit = async (desc, done, ms) => {
  const v = await open(17693, "#/discover/board");
  const t0 = Date.now();
  let got = await seen(v, desc);
  while (!done(got) && Date.now() - t0 < ms) {
    await new Promise(r => setTimeout(r, 3000));
    got = await seen(v, desc);
  }
  const guest = await v.ev(async () => !(await (await app.require("space")).account())).catch(() => null);
  await v.ctx.close();
  say(`  seen after ${Math.round((Date.now() - t0) / 1000)} s`, got.ERR ?? "");
  return { ...got, guest };
};

if (OLD) publish(OLD);
const Z = await step("Z registers on fz", join(17693, `${fresh}-z9`));
await Z.ev(async () => (await app.require("auth")).logout()).catch(() => {});
await Z.ctx.close();
const A = await step("A registers on fx", join(17691, `${fresh}-a1`));
const B = await step("B registers on fy", join(17692, `${fresh}-b2`));
const short = d => d.slice(12, 20);
say("A", short(A.did), "B", short(B.did), "Z", short(Z.did));
const open_ = await step("the public space", make(A, "Open paper", true));
const shut = await step("the private space", make(A, "Closed room", false));
const codes = [await invite(A, open_.id), await invite(A, shut.id)];
for (const [i, d] of [open_, shut].entries()) {
  await step(`B joins ${d.name}`, enter(B, codes[i]));
  await step(`A lists B in ${d.name}`, listed(A, d.id, B.did));
}
await step("A posts", post(A, open_.id, "by the owner"));
await step("B posts", post(B, open_.id, "by the joiner"));
// FORGED, from B's own public feed: the owner's word for Z, and a join naming Z.
const forged = await B.ev(async ([id, z]) => {
  const space = await app.require("space");
  const sp = (await space.mine()).find(s => s.id === id);
  const t = await (await app.require("storage")).table(space.tableOf(sp, "pub-acts"), sp);
  const at = Date.now();
  await t.put("f0f0f0f0f0f0f0f0", JSON.stringify({ act: "join", join: "code", did: z, p: "0".repeat(64), at }));
  await t.put("f1f1f1f1f1f1f1f1", JSON.stringify({ act: "vouched", did: z, join: "f0f0f0f0f0f0f0f0", at }));
  return t.rows().filter(r => r.key.startsWith("f0f0") || r.key.startsWith("f1f1")).length;
}, [open_.id, Z.did]).catch(e => e.message);
check("(set up) B's forged acts are written", forged === 2, forged);

const both = g => g.posts.includes("by the owner") && g.posts.includes("by the joiner") && g.members.includes(B.did);
if (OLD) {
  const was = await step("a visitor on OLD", visit(open_, both, 40000));
  check("control: on OLD a visitor sees the owner's post alone", was.posts.includes("by the owner") && !was.posts.includes("by the joiner") && !was.members.includes(B.did), { ...was, acts: was.acts.length, members: was.members.map(short) });
  await B.ctx.close();
  publish(NEW);
  await load(A, "#/chat");
  if (!(await A.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false))) {
    const l = await step("A logs in on NEW", loginForm(A, `${fresh}-a1`, (preset, all) => (preset === A.did || !all.includes(A.did) ? undefined : A.did), { say }), 700000);
    check("A logs in on NEW", l.did === A.did, l.said);
  }
}
const now = await step("a visitor", visit(open_, both, 600000), 900000);
check("the visitor is logged in to nothing", now.guest === true, now.guest);
check("a visitor sees the owner's post and the joiner's", now.posts.includes("by the owner") && now.posts.includes("by the joiner"), now.posts);
// BLOG's OWN PAGE, as the visitor opens it by a link: both writers' articles on it (12-24, 5 of 9 were).
const page = await step("a visitor on Blog", (async () => {
  const v = await open(17693, `#/s/${open_.id}/blog`);
  // (Blog runs in a frame of its own: every frame's words.)
  const words = async () => (await Promise.all(v.p.frames().map(f => f.evaluate(() => document.body?.innerText ?? "").catch(() => "")))).join("\n");
  const both = x => /by the owner/.test(x) && /by the joiner/.test(x);
  let x = await words();
  for (const end = Date.now() + 240000; !both(x) && Date.now() < end; x = await words()) await new Promise(r => setTimeout(r, 2000));
  if (process.env.SHOTS) await v.p.screenshot({ path: `${process.env.SHOTS}/blog-visitor.png` });
  await v.ctx.close();
  return { ok: both(x), x: x.slice(0, 500) };
})(), 700000);
check("Blog's page shows a visitor both writers' articles", page.ok, page.x);
check("a visitor sees the joiner on the member list", now.members.includes(A.did) && now.members.includes(B.did), now.members.map(short));
check("Z, vouched for by a member and by no owner, is no member", !now.members.includes(Z.did), now.members.map(short));
const text = JSON.stringify(now.acts);
check("nothing a visitor reads holds a code or an invite", now.acts.length > 0 && !codes.some(c => text.includes(c)) && !now.acts.some(a => /invite/.test(a.act)), now.acts.map(a => a.act));
const inside = await A.ev(async id => { const sp = (await (await app.require("space")).mine()).find(s => s.id === id); return (await (await app.require("roles")).of(sp)).roster(); }, open_.id);
check("A's own member list is the same two", inside.length === 2 && inside.includes(B.did), inside.map(short));
// PRIVATE: what A's node wrote in that space's public acts, read on A's page; and what a visitor makes of it.
const vouches = await A.ev(async id => {
  const space = await app.require("space");
  const sp = (await space.mine()).find(s => s.id === id);
  const t = await (await app.require("storage")).table(space.tableOf(sp, "pub-acts"), sp);
  await t.settled;
  return t.rows().filter(r => r.value).map(r => JSON.parse(r.value).act);
}, shut.id);
check("no vouch in the private space", !vouches.includes("vouched"), vouches);
const outside = await step("a visitor at the private space", visit(shut, () => false, 20000));
check("a visitor at the private space sees neither its member nor a post", !outside.members.includes(B.did) && !outside.posts.length, { members: outside.members.map(short), posts: outside.posts, err: outside.ERR });
say("RESULT", fails.length ? "FAIL " + fails.join("; ") : "PASS");
await b.close();
process.exit(0);
