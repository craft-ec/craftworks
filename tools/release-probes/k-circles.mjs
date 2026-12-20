// CIRCLES KEPT BY THE NODE (G2c 4a — circles.rs, acts::kept Group::Circle), on fx/fy: A (fx) and B (fy) are TWO accounts.
// B's page makes its FOLLOWERS circle (its mandate names `circle:followers`) and nothing else: from then on B's NODE keeps
// it. A FOLLOWS B (a notice into B's inbox) — B's node writes `follower/<A>` in B's `people`, hands A a credential
// (`cred-followers/<A>`, told into A's inbox) — A's node holds it (`credin-followers/<B>` in A's `people`) — and B's node
// puts A on the circle's list (`added`). A UNFOLLOWS: B's node takes the follower row and the credential back and A off
// the circle (`remove`). Every cross-device step waits CROSS_DEVICE_MS at most, read from what each PAGE reads.
//   node k-circles.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { traced, traceDir, pageReady, until, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
let pageN = 0;
const [fresh, phase = "all"] = process.argv.slice(2);
// A PIN is the node's: each run its own (a PIN registered by an earlier run is taken).
const PIN = { a: `${fresh}1`, b: `${fresh}2`, c: `${fresh}3`, z: `${fresh}4` };
const site = port => `http://127.0.0.1:${port}/v1/contract/web/EckhKsQWCG6hSJqhRvxXqBEkFMBCm41YHTKnKRmMznpJ/?fresh=${fresh}`;
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const wait = ms => new Promise(r => setTimeout(r, ms));
const wants = new Map();
// (PER NODE: each node serves its own last copy of the site — 10-28, fx's update never reached fy or fz — so a page must
// run what ITS node serves, published there too.)
const wantV = port => { if (!wants.has(port)) wants.set(port, fetch(`http://127.0.0.1:${port}/v1/contract/web/EckhKsQWCG6hSJqhRvxXqBEkFMBCm41YHTKnKRmMznpJ/manifest.json`).then(r => r.arrayBuffer()).then(b => crypto.subtle.digest("SHA-256", b)).then(h => Buffer.from(h).toString("hex").slice(0, 12))); return wants.get(port); };
async function open(port, hash = "#/settings") {
  const ctx = await b.newContext();
  const p = await ctx.newPage();
  await traced(p, `${port}-${++pageN}`, TRACE);
  // (The node's permission prompt — Background, for wake-ups — allowed.)
  const allow = setInterval(() => p.evaluate(() => [...(document.getElementById("__freenet_perm_overlay")?.querySelectorAll("button") ?? [])].find(x => x.innerText.trim() === "Allow")?.click()).catch(() => {}), 2000);
  p.on("close", () => clearInterval(allow));
  await p.goto(site(port) + hash);
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  // THE VERSION JUST PUBLISHED, on every page (as the upgrade gate): fx's manifest's hash — a node serves the version
  // before until the new one's pieces arrive (10-28: fy ran an older groups package than fx in one run).
  const want = await wantV(port);
  for (let end = Date.now() + 300000; ; ) {
    const v = await fr()?.evaluate(() => app.siteV).catch(() => null);
    if (v === want) break;
    if (Date.now() > end) throw new Error(`the page on ${port} runs ${v ?? "nothing"}, not the version just published (${want})`);
    say(`  page on ${port} runs ${v ?? "nothing yet"}, waiting for ${want}`);
    await p.goto("about:blank");
    await p.goto(site(port) + hash);
    await pageReady(p);
  }
  return { ctx, p, port, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
}
async function register(u, pin, handle) {
  // LOGIN IS THE NODE'S: whoever is logged in there from before logs out first.
  // (LOGGED IN decided by auth, once it has started — 10-31, k86-mls: the button looked for before auth started missed a
  // session an earlier run left in a build registered again.)
  if ((await u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) || (await u.f.getByRole("button", { name: "Log out" }).count())) {
    await u.f.getByRole("button", { name: "Log out" }).first().click({ force: true });
    await until("logged out", () => u.ev(async () => !(await (await app.require("auth")).check.strict())), 60000).catch(() => null);
    await u.p.goto("about:blank");
    await u.p.goto(site(u.port) + "#/chat");
    await pageReady(u.p);
  }
  const dlg = u.f.locator(".auth-dialog");
  await dlg.locator("[data-tab=register]").click();
  await dlg.locator("[data-panel=register] input[name=pin]").fill(pin);
  await dlg.locator("[data-panel=register] input[name=again]").fill(pin);
  await dlg.locator('[data-panel=register] button:has-text("Next")').click();
  await dlg.locator("input[name=kept]").check({ timeout: 60000 }).catch(async e => { say("register: the words step did not show — the dialog says:", JSON.stringify((await dlg.innerText().catch(() => "?")).slice(0, 600))); throw e; });
  await dlg.locator('button:has-text("Create my account")').click();
  // Logged in (the account known), not a fixed wait: registration waits on the identity build up to 180 s.
  for (let i = 0; i < 48; i++) {
    await u.p.waitForTimeout(5000);
    if (await u.ev(async () => !!(await (await app.require("space")).account())).catch(() => false)) break;
  }
  // THE CARD WRITTEN, waited for (10-31: written before the account's tree placed this device, it was refused once
  // and the next step found "no card yet").
  await until("the card written", () => u.ev(async () => ((await (await app.require("directory")).publish()), true)).catch(e => (say(handle, "card publish:", e.message), null)), 180000).catch(e => say(handle, e.message));
  return u.ev(async () => (await (await app.require("space")).account()).id);
}
const step = async (what, p, ms = 180000) => { say("…", what); let t; try { return await Promise.race([p, new Promise((_, no) => (t = setTimeout(() => no(new Error(`STALLED at: ${what}`)), ms)))]); } finally { clearTimeout(t); } };
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, JSON.stringify(got)?.slice(0, 400)), ok || fails.push(what));
const A = await open(17691);
const aDid = await step("A registers on fx", register(A, PIN.a, "alice"), 300000);
const B = await open(17692);
const bDid = await step("B registers on fy", register(B, PIN.b, "bob"), 300000);
say("A", aDid.slice(12, 20), "B", bDid.slice(12, 20));
// B's FOLLOWERS CIRCLE, made by its page (the mandate names it; the node keeps it from here).
const cid = await step("B makes its followers circle", B.ev(async () => (await (await app.require("circles")).of("followers")).id), 300000).catch(e => (say("circle:", e.message), null));
check("B's followers circle made", !!cid, cid);
// A row of `people` as a page reads it now (the table read again each time: what the node wrote, the page shows).
const rowOf = (u, key) => u.ev(async key => { const t = await (await app.require("storage")).table("people"); await t.settled; return t.rows().find(r => r.key === key)?.value ?? null; }, key).catch(e => "ERR " + e.message);
const peopleKeys = u => u.ev(async () => { const t = await (await app.require("storage")).table("people"); await t.settled; return t.rows().map(r => r.key.replace(/did:craftec:(.{8}).*/, "$1")); }).catch(e => ["ERR " + e.message]);
// The circle as B's page reads it: its list and its `added` acts.
const circleOf = u => u.ev(async id => {
  const sp = (await (await app.require("space")).mine()).find(s => s.id === id);
  if (!sp) return { ERR: "not in my spaces" };
  const r = await (await app.require("roles")).of.strict(sp);
  await r.refresh();
  return { roster: r.roster(), added: r.acts("added").map(a => a.did), removed: r.acts("remove").map(a => a.did) };
}, cid).catch(e => ({ ERR: e.message }));
// Polled until `ok(value)`, CROSS_DEVICE_MS at most: { v, ms } (ms null: never).
const waitFor = async (what, get, ok, ms = CROSS_DEVICE_MS) => {
  const t0 = Date.now(); let v = null;
  for (const end = t0 + ms; Date.now() < end; ) { v = await get(); if (ok(v)) { say(`  ${what}: ${Date.now() - t0} ms`); return { v, ms: Date.now() - t0 }; } await wait(5000); }
  return { v, ms: null };
};
say("B's circle before the follow:", JSON.stringify(await circleOf(B)));
check("B's people has no follower before (control)", (await rowOf(B, `follower/${aDid}`)) === null, await peopleKeys(B));
// A FOLLOWS B.
await step("A follows B", A.ev(async did => ((await (await (await app.require("edge")).people()).set("follow", did, true)), true), bDid), 180000).catch(e => say("follow:", e.message));
const fol = await waitFor("B's node writes the follower row", () => rowOf(B, `follower/${aDid}`), v => typeof v === "string" && !v.startsWith("ERR"));
check("B's page reads follower/<A> (written by B's node)", fol.ms !== null, { v: fol.v, keys: await peopleKeys(B) });
const iss = await waitFor("B's node issues A a credential", () => rowOf(B, `cred-followers/${aDid}`), v => typeof v === "string" && /"token":"[0-9a-f]{32}"/.test(v));
check("B's page reads cred-followers/<A> with a token", iss.ms !== null, iss.v);
const issued = iss.v ? JSON.parse(iss.v)?.about?.token ?? null : null;
const held = await waitFor("A's node holds the credential", () => rowOf(A, `credin-followers/${bDid}`), v => typeof v === "string" && /"token":"[0-9a-f]{32}"/.test(v));
const heldTok = held.v && !String(held.v).startsWith("ERR") ? JSON.parse(held.v)?.about?.token ?? null : null;
check("A's page reads credin-followers/<B> naming the token B issued", held.ms !== null && heldTok === issued, { held: held.v, issued, keys: await peopleKeys(A) });
const inC = await waitFor("B's node puts A on the circle", () => circleOf(B), v => Array.isArray(v?.roster) && v.roster.includes(aDid) && v.added.includes(aDid));
check("B's circle lists A (`added`)", inC.ms !== null, inC.v);
// (Told: A's page enters the circle by itself — said, not decided here.)
say("A's spaces hold B's circle:", await A.ev(async id => (await (await app.require("space")).mine()).some(s => s.id === id), cid).catch(e => "ERR " + e.message));
// A UNFOLLOWS B.
await step("A unfollows B", A.ev(async did => ((await (await (await app.require("edge")).people()).set("follow", did, false)), true), bDid), 180000).catch(e => say("unfollow:", e.message));
const off = await waitFor("B's node takes the follower row out", () => rowOf(B, `follower/${aDid}`), v => v === null);
check("B's page reads no follower/<A> after the unfollow", off.ms !== null, { v: off.v, keys: await peopleKeys(B) });
const rev = await waitFor("B's node takes the credential back", () => rowOf(B, `cred-followers/${aDid}`), v => v === null);
check("B's page reads no cred-followers/<A> after the unfollow", rev.ms !== null, rev.v);
const outC = await waitFor("B's node takes A off the circle", () => circleOf(B), v => Array.isArray(v?.roster) && !v.roster.includes(aDid) && v.removed.includes(aDid));
check("B's circle no longer lists A (`remove`)", outC.ms !== null, outC.v);
say("TIMES (ms):", JSON.stringify({ follower: fol.ms, issued: iss.ms, held: held.ms, added: inC.ms, unfollowed: off.ms, revoked: rev.ms, removed: outC.ms }));
say("RESULT", fails.length ? "FAIL " + fails.join("; ") : "PASS");
await b.close();
process.exit(0);
