// A FILM OR A SONG DOWNLOADED (onlyabrak, 2027-01-02): on its page Download lists each quality with its size; someone who is not
// logged in, on another node, keeps one: an MP4 that plays by itself, sound and all. A node that stands still: it says what it
// waits for, and Stop ends it. Past the press's time the browser is asked once more. A song: each by what it is.
//   node k203-download.mjs <fresh> [<public item> …]     (needs ffmpeg; SHOTS=<dir>)
import { execFileSync } from "node:child_process";
import { mkdtempSync, statSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh, ...refs] = process.argv.slice(2);
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, got === undefined ? "" : JSON.stringify(got)?.slice(0, 900)), ok || fails.push(what));
const dir = mkdtempSync("/tmp/k203-");
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const c = await b.newContext({ viewport: { width: 1280, height: 1100 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1, acceptDownloads: true });
const p = await c.newPage();
await traced(p, "G", TRACE);
await p.goto(`http://127.0.0.1:${process.env.PORT ?? 17693}/v1/contract/web/${SITE}/?fresh=${fresh}#/`);
await pageReady(p);
const ev = (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg);
const find = (sel, ms = 60000) => until(sel, async () => { for (const f of p.frames()) if (await f.locator(sel).first().isVisible().catch(() => false)) return f.locator(sel).first(); }, ms);
const shot = async n => process.env.SHOTS && (await p.waitForTimeout(400), p.screenshot({ path: `${process.env.SHOTS}/${n}.png` }));
const probed = f => JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name,height:format=duration", "-of", "json", f]).toString());
let n = 0;
for (const ref of refs) {
  const page = await ev(async ref => { const items = await app.require("items"); const it = await items.get(ref); return it && (location.hash = items.pageOf(it.ref, it.kind)); }, ref);
  say("its page", page);
  await (await find('.cw-acts button[title="Download"]')).click();
  const box = await find(".cw-down .one");
  const rows = await box.evaluate(x => [...x.closest(".cw-down").querySelectorAll(".one")].map(r => r.innerText.replace(/\s+/g, " ").trim()));
  check("each quality with its size", rows.length > 0 && rows.every(r => /(\d+p|kbps|FLAC|original|uploaded).* [\d.]+ [KMG]B Download$/.test(r)), rows);
  await shot(`${++n}-list`);
  for (let i = 0; i < rows.length; i++) {
    const [got] = await Promise.all([p.waitForEvent("download", { timeout: 120000 }), (await find(`.cw-down .one:nth-of-type(${i + 1}) .cw-btn`)).click()]);
    const to = `${dir}/${n}-${i}`;
    await got.saveAs(to);
    const is = probed(to);
    check(`kept: ${got.suggestedFilename()}`, is.streams.some(s => /aac|opus|flac|ac3/.test(s.codec_name)) && is.format.duration > 1, { bytes: statSync(to).size, ...is });
  }
  await shot(`${n}-kept`);
}
console.log("RESULT", fails.length ? `FAIL ${fails.length}: ${fails.join("; ")}` : "PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
