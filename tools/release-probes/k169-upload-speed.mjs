// HOW LONG AN UPLOAD TAKES, from its button to "Published" (12-29): two photos of about 1 MB and a film of about 12 MB, first with every
// node answering, then with one (fz) that loses every large packet, as in k167 (root and iptables, the nodes' own network). A
// save is made while the film goes up. It compares two builds, so nothing here passes or fails but an upload that never ends.
//   PRIVATE_NODES=<the node set> node k169-upload-speed.mjs <fresh>   (PHOTOS=<n>, 2, then with the silent one SILENT=<n>, 5; FILMS=<n>, 1, both times; UPTO=<s>: given up on, 600)
import { execFileSync } from "node:child_process";
import { mkdtempSync, statSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const [fresh] = process.argv.slice(2);
const dir = mkdtempSync("/tmp/k168-");
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const lossy = how => execFileSync("iptables", [how, "INPUT", "-p", "udp", "--dport", "37693", "-m", "length", "--length", "700:65535", "-j", "DROP"]);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
p.on("dialog", d => d.accept().catch(() => {}));
await p.addInitScript(() => window === window.top && setInterval(() => [...(document.getElementById("__freenet_perm_overlay")?.querySelectorAll("button") ?? [])].find(x => /^Allow/.test(x.innerText.trim()))?.click(), 500));
const ev = (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg);
await traced(p, "17691", traceDir(import.meta.url));
await p.goto(`http://127.0.0.1:17691/v1/contract/web/${SITE}/?fresh=${fresh}#/home`);
await pageReady(p);
await register({ p, f: p.frameLocator("#app"), ev }, `${fresh}-a1`, { say });
await p.waitForTimeout(20000);
const within = (sel, ms = 90000) => until(sel, async () => { for (const f of p.frames()) if (await f.locator(sel).count().catch(() => 0)) return f.locator(sel).first(); }, ms);
const words = async () => (await Promise.all(p.frames().map(f => f.evaluate(() => document.querySelector(".cw-up")?.innerText ?? "").catch(() => "")))).join(" ").replace(/\s+/g, " ");
let n = 0;
async function upload(kind, how) {
  const seed = Number(String(fresh).slice(-5)) + ++n;
  const f = `${dir}/Screen ${n}.${kind === "image" ? "png" : "mp4"}`;
  execFileSync("ffmpeg", kind === "image"
    ? ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=720x500", "-vf", `noise=alls=100:allf=u:all_seed=${seed}`, "-frames:v", "1", f]
    : ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=1280x720:r=24:d=23", "-f", "lavfi", "-i", "sine=440:d=23", "-vf", `noise=alls=20:allf=t:all_seed=${seed}`, "-c:v", "libx264", "-b:v", "4M", "-maxrate", "4M", "-bufsize", "4M", "-g", "48", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", f]);
  await ev(() => (location.hash = "#/studio"));
  await p.waitForTimeout(1500);
  await ev(h => (location.hash = h), `#/studio/up/${kind}`);
  await p.waitForTimeout(1500);
  await (await within(".cw-up input[type=file][name=file]")).setInputFiles(f);
  await p.waitForTimeout(6000);
  const t0 = Date.now();
  await (await within(".cw-up button.go")).click();
  const s = () => ((Date.now() - t0) / 1000).toFixed(1);
  const save = kind === "video" ? new Promise(r => setTimeout(r, 4000)).then(() => ev(async n => { const t = performance.now(); await (await (await app.require("storage")).table(`beside-${n}`)).put("a", "b"); return Math.round(performance.now() - t); }, n)).catch(e => String(e.message).slice(0, 90)) : null;
  let last = "", steps = [];
  await until("published", async () => {
    const w = (/(Uploading|Making it ready|Getting it ready|Uploaded\. Publishing it|Reading the file|Published|Not published[^.]*|Waiting[^.]*)/.exec((await words()).replace(/^.*?(?=Screen)/, "")) ?? [])[0];
    if (w && w !== last) (last = w), steps.push(`${w} ${s()}`);
    return /Published/.test(w ?? "");
  }, +(process.env.UPTO ?? 600) * 1000, { every: 150 }).catch(e => steps.push(`FAIL never published: ${e.message.slice(0, 200)}`));
  say(`${how}: ${kind} of ${(statSync(f).size / 1e6).toFixed(1)} MB after ${s()} s${save ? `, a save beside it ${await save} ms` : ""} (${steps.join(", ")})`);
  await p.waitForTimeout(10000);
}
const all = async (how, photos) => { for (let i = 0; i < photos; i++) await upload("image", how); for (let i = 0; i < +(process.env.FILMS ?? 1); i++) await upload("video", how); };
await all("every node answers", +(process.env.PHOTOS ?? 2));
lossy("-A");
try {
  await all("one node silent", +(process.env.SILENT ?? 5));
} finally {
  lossy("-D");
}
say("waits", JSON.stringify(await ev(async () => (await app.require("node")).waits(8))).slice(0, 1500));
await b.close();
console.log("RESULT DONE");
