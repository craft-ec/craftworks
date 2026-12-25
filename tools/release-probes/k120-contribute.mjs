// A CONTRIBUTION FROM WALLET TO PAYOUT (TOKEN §7h), on a site published with the token on, a payment token owned by A,
// contributions open (`kinds.LEVELS_OPEN`) and small rounds (`tokens-config` `round`: 2 people): A (fx) and B (fy) each use what the
// other posted; A gives 4 parts, B 1 (its money in two places: brought together first). A's level shows to B. The round closes,
// both are asked (too few to hide among) and say yes; every note written, the votes count them, the pages settle: B is
// paid 18, A 4.5, Craftworks 2.5, each matched in $CRAFT, locked.
//   node k120-contribute.mjs did             // A logged in on fx: its account (hex), for the payment token
//   node k120-contribute.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, JSON.stringify(got)?.slice(0, 600) ?? ""), ok || fails.push(what));
async function open(port) {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 1000 } })).newPage();
  await traced(p, `${port}`, TRACE);
  setInterval(() => p.evaluate(() => [...(document.getElementById("__freenet_perm_overlay")?.querySelectorAll("button") ?? [])].find(x => x.innerText.trim() === "Allow")?.click()).catch(() => {}), 2000).unref();
  const go = async h => { await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${Date.now()}#${h}`); await pageReady(p); };
  await go("/settings");
  const u = { p, go, f: p.frameLocator("#app"), ev: (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg) };
  await p.waitForTimeout(8000);
  u.did = (await u.ev(async () => (await (await app.require("space")).account())?.id ?? null)) ?? (await register(u, `${fresh}${port}`, { say }));
  return u;
}
try {
  const A = await open(17691);
  if (fresh === "did") {
    console.log("DID", await A.ev(async d => { const n = await app.require("node"); return [...n.didBytes(d)].map(x => x.toString(16).padStart(2, "0")).join(""); }, A.did));
    process.exit(0);
  }
  const B = await open(17692);
  say("A", A.did, "B", B.did);
  const U = 1000000000;
  const held = u => u.ev(async () => {
    const t = await app.require("tokens"), core = (await app.require("node")).core, H = t.hexOf(t.pay);
    const me = await (await app.require("auth")).check.strict();
    const rec = await t.purse.receiveAll();
    const of = id => t.purse.found().filter(f => f.token === id).map(f => t.bytes(f.to));
    const priv = async id => (of(id).length ? (await t.run(() => core.wallet_private(t.code, t.beacon, t.idlogCode, t.bytes(id), of(id)))).balance : "0");
    const v = id => t.run(() => core.wallet_view(t.code, t.beacon, t.idlogCode, t.bytes(id), me.didBytes));
    const [w, c] = [await v(H), await v(t.craft)];
    return { height: await t.now(), wren: Number(await priv(H)), onId: Number(w.balance), craft: Number(c.staked), matches: c.matches.length, rec };
  });
  // (Payments an earlier run left, on another token: forgotten, or they would be counted among these.)
  for (const u of [A, B]) await u.ev(async () => { const t = await (await app.require("storage")).table("gave"); await t.settled; for (const r of t.rows()) if (/^[rp]\//.test(r.key)) await t.remove(r.key); });
  // MONEY: some of A's own token made private; two payments of 3 to B, who has nothing.
  let a = await held(A);
  if (a.wren < 200 * U) {
    await A.ev(async () => { const t = await app.require("tokens"); await t.purse.shield(await (await app.require("auth")).check.strict(), t.hexOf(t.pay), String(1000n * 1000000000n)); });
    a = await until("A's money is private", async () => { const x = await held(A); return x.wren >= 1000 * U ? x : null; }, 300000, { every: 5000 });
  }
  let bh = await held(B);
  if (bh.wren < 5 * U) {
    await B.ev(async () => (await app.require("tokens")).purse.ensureCard(await (await app.require("auth")).check.strict()));
    const keys = await until("B's card has its pay keys", () => A.ev(async d => (await (await app.require("directory")).card(d, { fresh: true }))?.pay ?? null, B.did), 120000, { every: 4000 });
    for (let i = 1; i <= 2; i++) {
      await A.ev(async ([k, d]) => { const t = await app.require("tokens"); await t.purse.pay(t.hexOf(t.pay), k, "3000000000", d); }, [keys, B.did]);
      bh = await until(`B has payment ${i}`, async () => { const x = await held(B); return x.wren >= 3 * i * U ? x : null; }, 300000, { every: 5000 });
      a = await until("A's rest is back", async () => { const x = await held(A); return x.wren >= 200 * U ? x : null; }, 300000, { every: 5000 });
    }
  }
  check("both have money to give", a.wren >= 200 * U && bh.wren >= 5 * U, [a, bh]);
  // USE: each reads what the other posted.
  const post = (u, title) => u.ev(async title => (await app.require("items")).submit({ title, body: "read me", kind: "post", audience: "public" }), title);
  const use = (u, ref) => u.ev(async ref => {
    const s = await app.require("usage");
    const m = Object.assign(new EventTarget(), { currentTime: 0, paused: false, seeking: false, playbackRate: 1 });
    s.watch(m, ref, { kind: "post", title: "something good" });
    for (let i = 0; i <= 30; i++) { m.currentTime = i; m.dispatchEvent(new Event("timeupdate")); }
    await s.flush();
  }, ref);
  await use(A, await post(B, "something good by B"));
  await use(B, await post(A, "something good by A"));
  const house = () => A.ev(async () => { const t = await app.require("tokens"), core = (await app.require("node")).core; const v = id => t.run(() => core.wallet_view(t.code, t.beacon, t.idlogCode, id, t.contribution.share)); return [Number((await v(t.pay)).balance), Number((await v(t.bytes(t.craft))).staked)]; });
  const h0 = await house();
  // GIVE, both into one round: early enough in its period.
  const net = await A.ev(async () => JSON.parse((await app.require("tokens")).contribution.net));
  await until("a period with time left", async () => net.len - ((await A.ev(async () => (await app.require("tokens")).now())) % net.len) > 1600, 600000, { every: 5000 });
  const give = (u, n) => u.ev(async n => (await app.require("contributions")).give(n), n);
  const work = u => u.ev(async () => (await app.require("contributions")).work());
  const mine = u => u.ev(async () => (await (await app.require("contributions")).list()).at(-1));
  const to = (u, what, states, ms = 400000) => until(what, async () => { await work(u); const x = await mine(u); return states.includes(x?.state) ? x : null; }, ms, { every: 3000 });
  const refused = await B.ev(async () => (await app.require("contributions")).give(3).then(() => null, e => e.message));
  check("more than one has is refused, and nothing kept", /not enough/.test(refused ?? "") && !(await mine(B)), refused);
  await give(A, 4);
  await give(B, 1);
  const together = await mine(B);
  check("B's money, in two places, is brought together first", together.state === "gathering", together);
  const ga = await to(A, "A's payment is in its round", ["open", "sharing"]);
  check("A gave 20", ga.amount === 20, ga);
  const level = await until("A's level read by B", () => B.ev(async d => { const c = (await (await app.require("directory")).card(d, { fresh: true }))?.contrib ?? []; const l = await (await app.require("contributions")).levelOf(d, c); return l.id !== "free" ? l : null; }, A.did), 120000, { every: 4000 }).catch(() => null);
  check("A's level shows to B", level?.id === "vip" && level.perMonth === 20, level);
  const lie = await B.ev(async d => { const c = (await (await app.require("directory")).card(d, { fresh: true }))?.contrib ?? []; const k = await app.require("contributions"); return [await k.levelOf("did:craftworks:nobody", c), await k.levelOf(d, [{ at: Date.now(), amount: 1000, days: 30 }])].map(x => x.id); }, A.did);
  check("another's payment, or a made-up one, makes no level", lie.every(x => x === "free"), lie);
  await to(B, "B's payment is in its round", ["open", "sharing"], 600000);
  const [sa, sb] = [await to(A, "the round closed", ["sharing"], 600000), await to(B, "…for B too", ["sharing"])];
  check("both are asked first: only two paid", sa.few && sb.few && sa.people === 2 && sa.written === 0 && sb.written === 0, [sa, sb]);
  await A.go("/wallet/contribute"); await A.p.waitForTimeout(12000); await A.p.screenshot({ path: `${process.env.SHOTS ?? TRACE}/k120-asked.png` });
  for (const u of [A, B]) await u.ev(async () => { const c = await app.require("contributions"); await c.goOn((await c.list()).at(-1).key, true); });
  // (What each held before the payouts.)
  const before = [await held(A), await held(B)];
  const seen = [];
  const [ca, cb] = await Promise.all([A, B].map((u, i) => until(`${"AB"[i]}'s notes are written`, async () => { await work(u); const x = await mine(u); seen.push(`${"AB"[i]}${x.written}`); return x.written + x.none === x.notes || x.state !== "sharing" ? x : null; }, 900000, { every: 3000 })));
  check("every note written: 36 and 9", ca.written === 36 && cb.written === 9, [ca, cb, seen.length]);
  const [da, db] = await Promise.all([A, B].map((u, i) => to(u, `${"AB"[i]}'s payment is paid out`, ["paid"], 900000).catch(() => mine(u))));
  check("counted and paid out", da.state === "paid" && db.state === "paid", [da, db]);
  const gain = async (u, i, n) => { const f = async () => { const x = await held(u); return [x.wren - before[i].wren, x.craft - before[i].craft]; }; return until(`${"AB"[i]} holds it`, async () => { const x = await f(); return x[0] >= n && x[1] >= n ? x : null; }, 300000, { every: 5000 }).catch(f); };
  const [gA, gB] = [await gain(A, 0, 4.5 * U), await gain(B, 1, 18 * U)];
  check("B was paid 18, A 4.5, each as much $CRAFT locked", gB.every(x => x === 18 * U) && gA.every(x => x === 4.5 * U), [gA, gB]);
  const h1 = await house();
  check("Craftworks was paid 2.5, and 2.5 $CRAFT locked", h1.every((x, i) => x - h0[i] === 2.5 * U), [h0, h1]);
  await A.go("/wallet/contribute"); await A.p.waitForTimeout(12000); await A.p.screenshot({ path: `${process.env.SHOTS ?? TRACE}/k120-contribute.png` });
  await B.go("/wallet/earnings"); await B.p.waitForTimeout(12000); await B.p.screenshot({ path: `${process.env.SHOTS ?? TRACE}/k120-earnings.png` });
} catch (e) {
  fails.push(String(e.stack ?? e).slice(0, 700));
}
console.log(fails.length ? `RESULT FAIL ${JSON.stringify(fails)}` : "RESULT PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
