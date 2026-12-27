// K132 AN OPEN, IDLE PAGE's DELEGATE NEVER WAITS ON THE NETWORK (12-26, the owner's first login on v475: two silences of 64 s).
// fy: A's page. fx, fz: its peers, each stopped most of the time, while a newcomer on fz joins A's space.
import { readFileSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT);
const { SITE, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const fresh = process.argv[2] ?? String(Date.now()).slice(-6), ROUNDS = Number(process.env.KROUNDS ?? 3);
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const FOR = Number(process.env.FOR ?? 40000);
const sleep = ms => new Promise(r => setTimeout(r, ms)), STOP = Number(process.env.STOP ?? 2500), RUN = Number(process.env.RUN ?? 700);
const sig = (n, s) => process.kill(Number(readFileSync(process.env.PRIVATE_NODES + `/${n}/pid`, "utf8")), s);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
async function open(port) {
  const p = await (await b.newContext()).newPage();
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  const u = { p, port, f: p.frameLocator("#app"), ev: (g, a) => fr().evaluate(g, a) };
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${Date.now()}#/settings`); await pageReady(p);
  return u;
}
let worst = 0; const took = [];
try {
  const [a, z] = await Promise.all([open(17692), open(17693)]);
  await Promise.all([register(a, `${fresh}1`, { say: () => {} }), register(z, `${fresh}2`, { say: () => {} })]);
  const { sid, code } = await a.ev(async () => {
    const S = await app.require("space"), st = await app.require("storage"), s = await S.create("server", "idle");
    const t = await st.table(S.tableOf(s, "up"), s); await t.settled; await t.put("before", "yes");
    return { sid: s.id, code: await (await app.require("conversation")).createInvite(s, { uses: 9 }) };
  });
  await z.ev(async c => (await app.require("conversation")).join(c).then(() => null), code);
  const read = u => u.ev(async id => { const S = await app.require("space"), s = (await S.mine()).find(x => x.id === id); if (!s) return null; const t = await (await app.require("storage")).table(S.tableOf(s, "up"), s); await t.settled; return t.rows().find(r => r.key === "before")?.value ?? null; }, sid).catch(() => null);
  await until("B reads the space", async () => JSON.stringify(await read(z))?.includes("yes"), 240000);
  say("joined"); await z.p.context().close(); await a.p.waitForTimeout(20000);
  const who = (await a.ev(async () => { const [, fr] = (await app.require("node")).core.frames_who(); return (Array.isArray(fr) ? fr : [fr]).map(x => Array.from(x)); })).map(x => Uint8Array.from(x));
  const ws = new WebSocket("ws://127.0.0.1:17692/v1/contract/command?encodingProtocol=native"); ws.binaryType = "arraybuffer";
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error("the tool's socket")); });
  const ping = () => new Promise(ok => { const t = performance.now(), e = setTimeout(() => ok(90000), 90000); ws.onmessage = () => { clearTimeout(e); ok(Math.round(performance.now() - t)); }; for (const f of who) ws.send(f); });
  const pings = async forMs => { const o = []; for (const end = Date.now() + forMs; Date.now() < end; ) { const x = await ping(); o.push(x); if (x > 400) say(`  waited ${x} ms`); await sleep(100); } return o; };
  const calm = await pings(3000); say(`calm: ${calm.length} questions, longest ${Math.max(...calm)} ms`);
  for (let r = 0; r < ROUNDS; r++) {
    const c = await open(17693);
    if (await c.ev(async () => !!(await (await app.require("auth")).check.strict()))) {
      await c.f.getByRole("button", { name: "Log out", exact: true }).first().click({ force: true });
      await until("logged out", async () => !(await c.ev(async () => !!(await (await app.require("auth")).check.strict()))), 60000);
      await c.p.goto("about:blank"); await c.p.goto(`http://127.0.0.1:17693/v1/contract/web/${SITE}/?fresh=${Date.now()}#/settings`); await pageReady(c.p);
    }
    await register(c, `${fresh}${3 + r}`, { say: () => {} }); await a.p.waitForTimeout(15000);
    // (The peers slow: each stopped most of the time. A's page stays open and idle; its delegate is asked by a tool on the
    // node's own socket, no page to it, one question after another: each one waiting is the delegate's own wait.)
    let on = true; const cyc = (async () => { while (on) { for (const n of ["fx", "fz"]) sig(n, "SIGSTOP"); await sleep(STOP); for (const n of ["fx", "fz"]) sig(n, "SIGCONT"); await sleep(RUN); } })();
    const j = c.ev(async c => (await app.require("conversation")).join(c).then(() => null), code).catch(e => say("join:", e.message.slice(0, 100)));
    const all = await pings(FOR), ms = all.filter(x => x > 400);
    on = false; await cyc; await j; took.push(...ms); say(`round ${r}: ${all.length} questions, ${ms.length} waited over 0.4 s: ${ms.join(", ")} ms`); worst = Math.max(worst, ...ms, 0);
    await c.p.context().close();
  }
} catch (e) { say("ERR", e.message.slice(0, 300)); worst = 1e9; } finally { for (const n of ["fx", "fz"]) sig(n, "SIGCONT"); }
say(`RESULT ${worst < 2000 ? "PASS" : "FAIL"} longest ${worst} ms`); await b.close(); process.exit(0);
