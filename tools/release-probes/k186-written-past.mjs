// A TABLE THIS NODE CAN'T FIND, WRITTEN OVER? (12-31) A writes 60 rows of a table; the others have them. Then fx is stopped, the table's head and
// blocks are taken out of its store (as 1.0.x deletes them on a full node), and it starts again CUT OFF from the others (iptables): it answers
// "not there". A logs in and writes one row more. The others reached again: all rows must be there, or the save refused in words.
//   FILL=<the fill tool> node k186-written-past.mjs <fresh>    (WAITS=<s a save is waited for>; REACH=1: control, never cut off)
import fs from "node:fs";
import { execFileSync } from "node:child_process";
const { chromium } = await import(process.env.PLAYWRIGHT);
import { SITE, traced, traceDir, pageReady, register, askLogin, loginForm } from "./trace.mjs";
const TRACE = traceDir(import.meta.url), [fresh] = process.argv.slice(2), PIN = `${fresh}-k186`;
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const ROOT = process.env.PRIVATE_NODES, NODES = new URL("../cloud/nodes.sh", import.meta.url).pathname;
const nodes = how => execFileSync("bash", [NODES, how], { env: { ...process.env, NODES: "fx" }, stdio: ["ignore", "pipe", "pipe"], timeout: 100000 }).toString().trim().split("\n").at(-1);
const cut = how => { for (const [c, d] of [["INPUT", "--dports"]]) execFileSync("iptables", [how, c, "-p", "udp", "-m", "multiport", d, "37692,37693,37694", "-j", "DROP"]); };
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
let k = 0, isCut = false;
const open = async () => {
  const p = await (await b.newContext()).newPage();
  await traced(p, `17691-${k++}`, TRACE);
  p.on("dialog", d => d.accept().catch(() => {}));
  await p.goto(`http://127.0.0.1:17691/v1/contract/web/${SITE}/?fresh=${fresh}#/home`);
  await pageReady(p);
  return { p, f: p.frameLocator("#app"), ev: (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg) };
};
const rows = u => u.ev(async () => { const t = await (await app.require("storage")).table("k186"); await t.settled.catch(() => {}); return { n: t.rows().filter(r => r.value).length, absent: !!t.absent }; }).catch(e => String(e.message).slice(0, 200));
try {
  let u = await open();
  await register(u, PIN, { say });
  const id = await u.ev(async () => {
    const t0 = performance.now();
    const t = await (await app.require("storage")).table("k186");
    await t.settled;
    for (let i = 0; i < 60; i += 20) await t.putRows(Array.from({ length: 20 }, (_, j) => [`r-${String(i + j).padStart(3, "0")}`, "x".repeat(300)]));
    const own = (await (await app.require("storage")).own()).find(x => x.app === "k186");
    window.k186 = Math.round(performance.now() - t0);
    return [...own.id].map(x => x.toString(16).padStart(2, "0")).join("");
  });
  say("written:", id, JSON.stringify(await rows(u)), `a new account's first 60 rows, right after it was made: ${await u.ev(() => window.k186)} ms`);
  await u.p.waitForTimeout(Number(process.env.AFTER ?? 15) * 1000);
  await u.p.close();
  say(nodes("stop"));
  fs.writeFileSync("/tmp/k186.ids", id);
  const db = execFileSync("find", [`${ROOT}/fx/data`, "-name", "db", "-type", "f"]).toString().trim().split("\n")[0];
  say(execFileSync(process.env.FILL, ["del", db, "/tmp/k186.ids"]).toString().trim());
  if (!process.env.REACH) cut("-A"), (isCut = true);
  say(nodes("start"), isCut ? "(cut off)" : "");
  u = await open();
  // (The login program keeps the session over the node's restart: logged in still.)
  await u.p.waitForTimeout(20000);
  const inside = await u.ev(async () => !!(await (await app.require("space")).account())).catch(() => false);
  say("logged in still:", inside);
  if (!inside) await askLogin(u), await loginForm(u, PIN, undefined, { say });
  await u.p.waitForTimeout(5000);
  say("read on the node cut off:", JSON.stringify(await rows(u)));
  const saved = await u.ev(async ms => {
    const t0 = performance.now(), t = await (await app.require("storage")).table("k186");
    const how = await Promise.race([t.put("one-more", "y").then(() => "saved", e => `refused: ${String(e?.message ?? e).slice(0, 200)}`), new Promise(r => setTimeout(() => r("no answer"), ms))]);
    return [how, Math.round(performance.now() - t0)];
  }, Number(process.env.WAITS ?? 180) * 1000);
  say("one row more:", JSON.stringify(saved));
  // A list never made is saved at once, cut off or not.
  const made = await u.ev(async () => { const t0 = performance.now(), t = await (await app.require("storage")).table("k186-new"); return [await t.put("a", "b").then(() => "saved", e => `refused: ${String(e?.message ?? e).slice(0, 200)}`), Math.round(performance.now() - t0)]; });
  say("a new list:", JSON.stringify(made));
  // The page loaded again within the hour: refused still.
  await u.p.close();
  u = await open();
  await u.p.waitForTimeout(8000);
  const again = await u.ev(async () => (await app.require("storage")).table("k186").then(t => t.put("one-more", "y")).then(() => "saved", e => `refused: ${String(e?.message ?? e).slice(0, 160)}`));
  say("after a reload:", again);
  if (isCut) cut("-D"), (isCut = false);
  // Reached again: the same row, tried as the person would.
  const after = await u.ev(async ms => {
    const t0 = performance.now(), t = await (await app.require("storage")).table("k186");
    for (;;) {
      const e = await t.put("after", "z").then(() => null, e => String(e?.message ?? e).slice(0, 160));
      if (!e || performance.now() - t0 > ms) return [e ?? "saved", Math.round(performance.now() - t0)];
      await new Promise(r => setTimeout(r, 5000));
    }
  }, 240000);
  say("a row once the others are reached:", JSON.stringify(after));
  await u.p.waitForTimeout(60000);
  await u.p.close();
  u = await open();
  await u.p.waitForTimeout(20000);
  const end = await rows(u);
  say("read after the others were reached again:", JSON.stringify(end));
  const want = 60 + (saved[0] === "saved" || again === "saved") + (after[0] === "saved");
  console.log(end.n >= want && made[0] === "saved" && after[0] === "saved" ? "RESULT PASS" : `RESULT FAIL: ${end.n ?? end} rows of ${want}, new list ${made[0]}, after ${after[0]}`);
} catch (e) {
  say("STOPPED:", String(e?.stack ?? e).slice(0, 800));
  console.log("RESULT FAIL: stopped");
} finally {
  if (isCut) cut("-D");
  await b.close();
}
