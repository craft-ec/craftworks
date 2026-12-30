// K171 A PUBLIC SPACE SEEN FROM OUTSIDE AND THEN JOINED, in the same page (30 Dec 2026): what its people change afterwards
// reaches that page. Its public acts were read as a visitor reads them (not followed), and joining never read them again: a
// role, a removal came only with a reload (`storage-tail`, `follow`). A (fx) owns four public spaces; B (fy) joins each, two of them seen first. In
// one of each two B is given a role, in the other B is removed.
//   node k171-seen-then-joined.mjs <fresh>      (WAIT=120: seconds a change may take)
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url), WAIT = Number(process.env.WAIT ?? 120) * 1000, ROLE = "a1b2c3d4e5f6";
const [fresh] = process.argv.slice(2);
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [], check = (what, ok, saw) => { say(ok ? "PASS" : "FAIL", what, saw === undefined ? "" : JSON.stringify(saw)); if (!ok) fails.push(what); };
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
async function open(port) {
  const p = await (await b.newContext()).newPage();
  await traced(p, String(port), TRACE);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}#/settings`); await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  return { p, f: p.frameLocator("#app"), ev: (g, a) => fr().evaluate(g, a), again: async () => { await p.reload(); await pageReady(p); } };
}
// Seconds until `check` holds, or null.
const after = async (check, ms = WAIT) => { const t0 = Date.now(); return until("it", () => check().catch(() => null), ms, { every: 500 }).then(() => Math.round((Date.now() - t0) / 100) / 10, () => null); };
try {
  const [A, B] = await Promise.all([open(17691), open(17692)]);
  await register(A, `${fresh}1`, { say });
  const did = await register(B, `${fresh}2`, { say });
  const make = name => A.ev(async ([name, ROLE]) => {
    const [space, roles, conv] = await Promise.all(["space", "roles", "conversation"].map(n => app.require(n))), sp = await space.create("server", name), r = await roles.of(sp);
    await r.settled;
    await r.enable("text", true);
    await r.act({ act: "role", role: ROLE, name: "Guides", perms: ["post"] });
    await r.act({ act: "policy", path: "", action: "read", who: "anyone" });
    return { id: sp.id, name, code: await conv.createInvite(sp, { uses: 5 }) };
  }, [name, ROLE]);
  const inA = (s, fn, a) => A.ev(new Function("x", `return (async () => { const [id, did, ROLE, a] = x, space = await app.require("space"), sp = (await space.mine()).find(s => s.id === id), r = await (await app.require("roles")).of(sp); return (${fn})({ sp, r, did, ROLE, a }); })()`), [s.id, did, ROLE, a]);
  const atB = s => B.ev(async ([id, did]) => {
    const sp = (await (await app.require("space")).mine()).find(s => s.id === id);
    if (!sp) return { in: false, listed: false, post: false };
    const r = await (await app.require("roles")).of(sp);
    return { listed: true, post: !!r.can(did, "post"), in: !r.left && !!r.role(did), role: r.role(did), held: r.held(did), acts: r.acts().length };
  }, [s.id, did]);
  for (const seen of [false, true]) {
    const what = seen ? "seen from outside first" : "never seen before joining";
    const [one, two] = [await make(`Role ${seen}`), await make(`Out ${seen}`)];
    if (seen) for (const s of [one, two]) {
      // As the front page and Find spaces read it, by its public address.
      await B.ev(h => { location.hash = h; }, `#/s/${s.id}/board`);
      say(`${s.name}: B looks at it from outside`);
      await new Promise(r => setTimeout(r, 15000));
      say("  ", await B.ev(() => document.body.innerText.replace(/\s+/g, " ").slice(0, 160)).catch(e => e.message));
    }
    for (const s of [one, two]) await B.ev(async c => void (await (await app.require("conversation")).join(c)), s.code);
    for (const s of [one, two]) check(`${s.name}: B is in it`, (await after(async () => (await atB(s)).in)) !== null, await atB(s));
    await new Promise(r => setTimeout(r, 20000));
    await inA(one, "({ r, did, ROLE }) => r.act({ act: 'assign', did, role: ROLE, on: true })");
    await inA(two, "async ({ sp, did }) => void (await (await (await app.require('moderation')).of(sp)).remove(did))");
    const [role, out] = await Promise.all([after(async () => (await atB(one)).held.includes(ROLE)), after(async () => !(await atB(two)).in)]);
    check(`${what}: the role reaches B's page`, role !== null, role ?? await atB(one).catch(e => e.message));
    check(`${what}: B's page knows it was removed`, out !== null, out ?? await atB(two).catch(e => e.message));
    // LET GO of it without a reload: no right to post at once, and out of B's own spaces.
    if (out !== null) {
      check(`${what}: removed, B may not post there`, !(await atB(two)).post);
      const t = await after(async () => !(await atB(two)).listed);
      check(`${what}: removed, the space is gone from B's own`, t !== null, t);
    }
    if (role === null || out === null) {
      await B.again();
      const t = await Promise.all([after(async () => (await atB(one)).held.includes(ROLE)), after(async () => !(await atB(two)).in)]);
      say(`${what}: after a reload, the role in ${t[0]} s, the removal in ${t[1]} s`);
    }
  }
} catch (e) { say("ERR", e.message.slice(0, 400)); fails.push("it stopped"); }
say("RESULT", fails.length ? `FAIL ${fails.join("; ")}` : "PASS");
process.exit(0);
