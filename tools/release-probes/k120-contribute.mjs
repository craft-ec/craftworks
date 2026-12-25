// A CONTRIBUTION FROM WALLET TO PAYOUT (TOKEN §7g), on a site published with the token on, a payment token owned by A and
// contributions open (`kinds.LEVELS_OPEN`): A (fx) uses what B (fy) posted and contributes 100 for a day, closing early
// (`close`); the split names B; A's level shows to B; once closed A's page settles it — B is paid 90 and Craftworks 10,
// each matched in $CRAFT, locked.
//   node k120-contribute.mjs did             // A logged in on fx: its account (hex), for the payment token
//   HEIGHTS=1500 node k120-contribute.mjs <fresh>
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
    return { height: await t.now(), wren: { priv: await priv(H), did: w.balance, begun: w.begun }, craft: { staked: c.staked, matches: c.matches.length }, rec };
  });
  // MONEY: some of A's own token made private.
  let a = await held(A);
  say("A holds", a);
  if (Number(a.wren.priv) < 200 * U) {
    await A.ev(async () => { const t = await app.require("tokens"); await t.purse.shield(await (await app.require("auth")).check.strict(), t.hexOf(t.pay), String(1000n * 1000000000n)); });
    a = await until("A's money is private", async () => { const x = await held(A); return Number(x.wren.priv) >= 1000 * U ? x : null; }, 300000, { every: 5000 });
  }
  check("A has money to give", true, a);
  // USE: A reads what B posted.
  const ref = await B.ev(async () => (await app.require("items")).submit({ title: "something good", body: "read me", kind: "post", audience: "public" }));
  await A.ev(async ref => {
    const u = await app.require("usage");
    const m = Object.assign(new EventTarget(), { currentTime: 0, paused: false, seeking: false, playbackRate: 1 });
    u.watch(m, ref, { kind: "post", title: "something good" });
    for (let i = 0; i <= 30; i++) { m.currentTime = i; m.dispatchEvent(new Event("timeupdate")); }
    await u.flush();
  }, ref);
  // (What B and Craftworks held before: these accounts may have been paid by an earlier run.)
  const house = () => A.ev(async () => { const t = await app.require("tokens"), core = (await app.require("node")).core; const v = id => t.run(() => core.wallet_view(t.code, t.beacon, t.idlogCode, id, t.contribution.share)); return [(await v(t.pay)).balance, (await v(t.bytes(t.craft))).staked]; });
  const [b0, h0] = [await held(B), await house()];
  const more = (now, was) => Number(now) - Number(was);
  // GIVE.
  const close = await A.ev(async ([n]) => { const c = await app.require("contributions"); const at = await (await app.require("tokens")).now() + n; await c.give(100n * 1000000000n, 1, { close: at }); return at; }, [Number(process.env.HEIGHTS ?? 1500)]);
  say("given, closes at", close);
  const mine = () => A.ev(async () => { const c = await app.require("contributions"); const l = (await c.list()).at(-1); return { ...l, p: undefined, given: await c.given(l.p) }; });
  let g = await until("its money is accepted", async () => { const x = await mine(); return x.given.why ? null : x; }, 180000, { every: 4000 }).catch(() => null);
  g ??= await mine();
  check("given for real", !g.given.why && g.given.by === A.did && g.given.amount === String(100 * U), g);
  await A.ev(async () => (await app.require("contributions")).work());
  g = await mine();
  const to = d => g.given.lines?.find(l => l[0] === d)?.[1];
  check("split: 90 to B, 10 Craftworks'", to(B.did) === String(90 * U) && g.given.share === String(10 * U), g.given);
  const level = await until("A's level read by B", () => B.ev(async d => { const c = (await (await app.require("directory")).card(d, { fresh: true }))?.contrib ?? []; const l = await (await app.require("contributions")).levelOf(d, c); return l.id !== "free" ? l : null; }, A.did), 120000, { every: 4000 }).catch(() => null);
  check("A's level shows to B", level?.id === "vip", level);
  const lie = await B.ev(async d => { const c = (await (await app.require("directory")).card(d, { fresh: true }))?.contrib ?? []; const k = await app.require("contributions"); const me = (await (await app.require("space")).account()).id; return [await k.levelOf(me, c), await k.levelOf(me, [{ at: Date.now(), amount: 1000, days: 30 }])].map(x => x.id); }, A.did);
  check("another's contribution, or a made-up one, makes no level", lie.every(x => x === "free"), lie);
  const paid = () => B.ev(async () => { const c = await app.require("contributions"); await c.work(); return c.paid(); });
  const p0 = await until("B sees what pays it", async () => { const l = await paid(); return l.length ? l : null; }, 120000, { every: 5000 }).catch(() => []);
  check("B sees 90 coming", p0[0]?.amount === String(90 * U) && !p0[0].settled, p0);
  await A.go("/wallet/contribute"); await A.p.waitForTimeout(12000); await A.p.screenshot({ path: `${process.env.SHOTS ?? TRACE}/k120-contribute.png` });
  await B.go("/wallet/earnings"); await B.p.waitForTimeout(12000); await B.p.screenshot({ path: `${process.env.SHOTS ?? TRACE}/k120-earnings.png` });
  // CLOSED, then settled by A's page.
  await until("it closed", async () => (await A.ev(async () => (await app.require("tokens")).now())) > close + 4, 900000, { every: 5000 });
  say("closed");
  const done = await until("settled", async () => { await A.ev(async () => (await app.require("contributions")).work()); const x = await mine(); return x.settled ? x : null; }, 400000, { every: 5000 }).catch(() => null);
  check("A's page settled it", !!done, done?.settled);
  const gain = x => [more(x.wren.priv, b0.wren.priv), more(x.craft.staked, b0.craft.staked)];
  const got = await until("B holds it", async () => { const x = gain(await held(B)); return x.every(n => n >= 90 * U) ? x : null; }, 300000, { every: 5000 }).catch(async () => gain(await held(B)));
  check("B was paid 90, now private, and 90 $CRAFT locked", got.every(n => n === 90 * U), got);
  const h1 = await house();
  check("Craftworks was paid 10, and 10 $CRAFT locked", h1.every((x, i) => more(x, h0[i]) === 10 * U), [h0, h1]);
  const rest = await held(A);
  check("A was paid nothing and matched nothing", rest.craft.staked === "0", rest);
} catch (e) {
  fails.push(String(e.stack ?? e).slice(0, 700));
}
console.log(fails.length ? `RESULT FAIL ${JSON.stringify(fails)}` : "RESULT PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
