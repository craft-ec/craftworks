// SAVES WHILE ANOTHER NODE STANDS STILL (12-29): a silent node further on costs a write 15 s and then 60 s before freenet
// answers "kept". One of the four nodes (fz) loses every large packet, and only those: it stays connected and never answers a
// write (a stopped one is dropped after 25 to 30 s; STOP=1 tries that). Needs root and iptables in the nodes' own network. A (fx) makes 12 tables, one every 2 s (each a large write), while the
// lifecycle journal's kind of table takes six full batches. No save may read as failed, and the journal's go last.
//   PRIVATE_NODES=<the node set> node k167-silent-node.mjs <fresh>
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, register } = await import(new URL("./trace.mjs", import.meta.url));
const [fresh] = process.argv.slice(2);
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : JSON.stringify(got)?.slice(0, 600)), ok || fails.push(what));
const fz = Number(readFileSync(`${process.env.PRIVATE_NODES}/fz/pid`, "utf8"));
const lossy = how => process.env.STOP
  ? process.kill(fz, how === "-A" ? "SIGSTOP" : "SIGCONT")
  : execFileSync("iptables", [how, "INPUT", "-p", "udp", "--dport", "37693", "-m", "length", "--length", "700:65535", "-j", "DROP"]);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const p = await (await b.newContext()).newPage();
await traced(p, "17691", traceDir(import.meta.url));
await p.goto(`http://127.0.0.1:17691/v1/contract/web/${SITE}/?fresh=${fresh}#/home`);
await pageReady(p);
const ev = (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg);
const A = { p, f: p.frameLocator("#app"), ev };
await register(A, `${fresh}-a1`, { say });
await p.waitForTimeout(20000); // (the sign-up's own writes done)
let got;
lossy("-A");
try {
  say("fz silent");
  got = await ev(async () => {
    const storage = await app.require("storage");
    const timed = async f => {
      const t = performance.now();
      const error = await f().then(() => null, e => String(e?.message ?? e).slice(0, 120));
      return { ms: Math.round(performance.now() - t), error };
    };
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const journal = Promise.all([0, 1, 2, 3, 4, 5].map(d => timed(async () => {
      const t = await storage.table(`moves-2020010${d + 1}`);
      await t.putRows(Array.from({ length: 64 }, (_, i) => [`${i}`, "x".repeat(200)]), false);
    })));
    const mine = [];
    for (let i = 0; i < 12; i++) mine.push(timed(async () => (await storage.table(`mine-${i}`)).put("a", "b"))), await wait(2000);
    return { mine: await Promise.all(mine), journal: await journal, waits: (await app.require("node")).waits(20) };
  });
} finally {
  lossy("-D");
}
const ms = got.mine.map(x => x.ms).sort((x, y) => x - y);
say(`the person's saves: median ${(ms[5] / 1000).toFixed(1)} s, slowest ${(ms.at(-1) / 1000).toFixed(1)} s: ${ms.join(" ")}`);
say(`the journal's: ${got.journal.map(x => `${x.ms}${x.error ? ` (${x.error})` : ""}`).join(", ")}`);
say("waits", JSON.stringify(got.waits).slice(0, 1500));
check("no save of the person's reads as failed", got.mine.every(x => !x.error), got.mine.filter(x => x.error));
check("none of the journal's reads as failed", got.journal.every(x => !x.error), got.journal.filter(x => x.error));
console.log(fails.length ? `RESULT FAIL: ${fails.join("; ")}` : "RESULT PASS");
await b.close();
