// K137 A TAB NOBODY LOOKS AT IS STILL HERE (12-26): hidden for minutes, its page goes on telling its node's delegate so (the
// job "upkeep: first reads", every 3 s; past 5 s of silence a page may be taken as gone, `first.rs`). A browser holds a
// hidden page's own timers to one a minute after 5 min — 10 s here, by its own setting.
// A whole Chromium (CHROME_FULL), driven by its debugging port and let go of while hidden: Playwright, connected, has
// every page say it is looked at.
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT);
const { SITE, pageReady, register } = await import(new URL("./trace.mjs", import.meta.url));
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PORT = 19337, FOR = Number(process.env.FOR ?? 150000);
const c = spawn(process.env.CHROME_FULL ?? "/opt/pw-browsers/chromium", ["--headless=new", "--no-sandbox", `--remote-debugging-port=${PORT}`, `--user-data-dir=${mkdtempSync("/tmp/k137-")}`, "--enable-features=IntensiveWakeUpThrottling:grace_period_seconds/10", "about:blank"], { stdio: "ignore" });
const connect = async () => {
  for (let i = 0; ; i++) {
    try {
      return await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
    } catch (e) {
      if (i > 20) throw e;
      await sleep(500);
    }
  }
};
const frame = p => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
let ok = false;
try {
  let b = await connect(), p = b.contexts()[0].pages()[0];
  const u = { p, port: 17692, f: p.frameLocator("#app"), ev: (g, a) => frame(p).evaluate(g, a) };
  await p.goto(`http://127.0.0.1:17692/v1/contract/web/${SITE}/?fresh=${Date.now()}#/settings`); await pageReady(p);
  await register(u, `${Date.now()}`.slice(-7), { say: () => {} });
  await sleep(15000);
  await u.ev(async () => {
    const id = (await app.require("auth")).identity, was = id.firstReads, t0 = Date.now();
    globalThis.beats = [];
    globalThis.seen = [];
    id.firstReads = (...a) => (beats.push(Date.now() - t0), seen.push(document.visibilityState), was.apply(id, a));
  });
  await sleep(10000);
  say("looked at:", (await u.ev(() => beats.length)), "in 10 s");
  await b.close(); // (disconnected: the page is itself again)
  const j = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: "PUT" })).json();
  await fetch(`http://127.0.0.1:${PORT}/json/activate/${j.id}`);
  await sleep(FOR);
  b = await connect();
  p = b.contexts()[0].pages().find(x => x.url().includes(SITE));
  const r = await frame(p).evaluate(() => ({ beats, hidden: seen.filter(s => s === "hidden").length, now: beats.at(-1) }));
  const gaps = r.beats.slice(1).map((x, i) => x - r.beats[i]), worst = Math.max(...gaps);
  say(`${r.beats.length} told, ${r.hidden} while hidden; the longest silences ${gaps.sort((a, b) => b - a).slice(0, 4).join(", ")} ms`);
  ok = r.hidden > 0 && worst < 5000;
  say(`RESULT ${ok ? "PASS" : "FAIL"} longest ${worst} ms`);
} catch (e) {
  say("RESULT FAIL", e.message.slice(0, 300));
}
c.kill();
process.exit(0);
