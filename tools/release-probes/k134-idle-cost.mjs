// K134 WHAT AN IDLE PAGE COSTS ITS NODE (12-26, the page's question every 3 s): fy's CPU over 4 minutes, one page open with
// one space, nothing else asked. No pass or fail: a number to compare two builds by.
import { readFileSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT);
const { SITE, pageReady, register } = await import(new URL("./trace.mjs", import.meta.url));
const fresh = process.argv[2] ?? String(Date.now()).slice(-6), FOR = Number(process.env.FOR ?? 240000);
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const cpu = n => { const s = readFileSync(`/proc/${readFileSync(process.env.PRIVATE_NODES + `/${n}/pid`, "utf8").trim()}/stat`, "utf8").split(") ")[1].split(" "); return (Number(s[11]) + Number(s[12])) * 10; };
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
try {
  const p = await (await b.newContext()).newPage(), u = { p, port: 17692, f: p.frameLocator("#app") };
  u.ev = (g, a) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(g, a);
  await p.goto(`http://127.0.0.1:17692/v1/contract/web/${SITE}/?fresh=${Date.now()}#/settings`); await pageReady(p);
  await register(u, `${fresh}1`, { say: () => {} });
  await u.ev(async () => { const S = await app.require("space"), st = await app.require("storage"), s = await S.create("server", "idle"); const t = await st.table(S.tableOf(s, "up"), s); await t.settled; await t.put("before", "yes"); });
  await p.waitForTimeout(150000);
  const at = ["fy", "fx"].map(cpu), c0 = await u.ev(async () => (await app.require("auth")).identity.callCounts());
  await p.waitForTimeout(FOR);
  const to = ["fy", "fx"].map(cpu), c1 = await u.ev(async () => (await app.require("auth")).identity.callCounts());
  say("calls", JSON.stringify(c0).slice(0, 600)); say("calls after", JSON.stringify(c1).slice(0, 600));
  say(`RESULT PASS fy ${to[0] - at[0]} ms of CPU in ${FOR / 1000} s, fx (no page) ${to[1] - at[1]} ms`);
} catch (e) { say("RESULT FAIL", e.message.slice(0, 300)); }
await b.close(); process.exit(0);
