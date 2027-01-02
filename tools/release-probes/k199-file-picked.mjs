// "REPLACE THE FILE", THE PICKER OPEN LONGER THAN A CLICK COUNTS (owner 2027-01-02: "publishing.begin: only when you click or type
// in the app"): the click that opened it still counts when the file is chosen. And an app that says so itself gets nothing by it.
//   node k199-file-picked.mjs <fresh> [s in the picker, default 130]     (needs ffmpeg; PORT_A)
//   RULE=1: the second part too, 10 minutes: an app's word alone is no click.
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const [fresh, wait = "130"] = process.argv.slice(2);
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, got === undefined ? "" : JSON.stringify(got)?.slice(0, 600)), ok || fails.push(what));
const dir = mkdtempSync("/tmp/k199-");
const made = (name, hz) => (execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=640x360:r=24:d=12", "-f", "lavfi", "-i", `sine=${hz}:r=48000:d=12`, "-c:v", "libx264", "-preset", "ultrafast", "-g", "48", "-pix_fmt", "yuv420p", "-metadata", `comment=${fresh}`, "-c:a", "aac", `${dir}/${name}.mp4`]), `${dir}/${name}.mp4`);
const [film, other] = [made("Harbour", 440), made("Harbour again", 660)];
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
p.on("dialog", d => d.accept().catch(() => {}));
// (Not `traced`: it looks into the page every 2 s, and each look counts as a click.)
await p.goto(`http://127.0.0.1:${process.env.PORT_A ?? 17692}/v1/contract/web/${SITE}/?fresh=${fresh}#/settings`);
await pageReady(p);
const ev = (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg);
if (await ev(async () => !!(await (await app.require("auth")).check()))) {
  await ev(async () => (await app.require("auth")).logout()).catch(() => {});
  await p.reload();
  await pageReady(p);
}
await register({ p, f: p.frameLocator("#app"), ev }, `${fresh}00001`, { say: () => {} });
const input = sel => until(sel, async () => { for (const f of p.frames()) if (await f.locator(sel).count().catch(() => 0)) return f.locator(sel).first(); }, 60000);
const jobs = async () => (await ev(async () => (await (await app.require("tasks")).list()).map(t => `${t.what} | ${t.s}`)));
await ev(() => (location.hash = "#/studio"));
await p.waitForTimeout(500);
await ev(() => (location.hash = "#/studio/up/video"));
await (await input(".cw-up input[type=file][name=file]")).setInputFiles(film);
await (await input(".cw-up input[name=title]")).fill("Harbour");
await p.waitForTimeout(1500);
await (await input(".cw-up button.go")).click();
const ref = await until("the film", () => ev(async () => {
  const [items, space, kinds] = await Promise.all(["items", "space", "kinds"].map(n => app.require(n)));
  return (await items.list({ by: (await space.account()).id }, "new", kinds.inDomain("video"))).find(x => x.title === "Harbour")?.ref;
}), 120000, { every: 1000 });
say("the film is there");
await ev(r => (location.hash = `#/studio/e/${encodeURIComponent(r)}`), ref);
const replace = await input(".st label:has(input[type=file][name=again])");
await p.waitForTimeout(3000);
const refused = async () => { for (const f of p.frames()) for (const t of await f.locator(".st").allInnerTexts().catch(() => [])) return /[^\n]*(only when you click|too long after your last click)[^\n]*/.exec(t)?.[0] ?? null; };

// (Chosen by the browser's own protocol: Playwright's way, and every look at the page, counts as a click of the person's.)
const frame = await (async () => { for (const f of p.frames()) if (await f.locator(".st").count().catch(() => 0)) return f; })();
const cdp = await p.context().newCDPSession(frame).catch(() => p.context().newCDPSession(p));
await cdp.send("Page.enable");
await cdp.send("Page.setInterceptFileChooserDialog", { enabled: true });
const opened = new Promise(r => cdp.once("Page.fileChooserOpened", r));
await replace.click({ delay: 70 });
const { backendNodeId } = await opened;
say(`the picker is open for ${wait} s`);
await p.waitForTimeout(Number(wait) * 1000);
await cdp.send("DOM.setFileInputFiles", { files: [other], backendNodeId });
await (await input(".cw-parts .chose:not([hidden]) .send")).click();
await p.waitForTimeout(6000);
const went = await until("replaced", async () => (await jobs()).some(t => /^Uploaded a new file/.test(t)) || (await refused()), 90000).catch(() => null);
check("the file chosen late takes the other's place", went === true, { refused: await refused(), jobs: await jobs() });

// THE RULE STAYS: the app's frame writes with no click, then says a file was chosen.
if (process.env.RULE) {
  await p.waitForTimeout(1000);
  const tried = await (async () => {
    for (const f of p.frames()) if (await f.locator(".st").count().catch(() => 0)) return f.evaluate(async secs => {
      const ask = (op, ...args) => new Promise(r => { const id = 1e9 + Math.floor(performance.now() * 10) + Math.random(); const on = e => e.data?.id === id && (removeEventListener("message", on), r(e.data.ok ? "ok" : e.data.error)); addEventListener("message", on); parent.postMessage({ id, op, args }, "*"); });
      await new Promise(r => setTimeout(r, secs * 1000));
      await ask("picking"); await ask("picked");
      return ask("copy", "not by a click");
    }, 610);
  })().catch(e => e.message);
  check("an app that only says so writes nothing", /last click/.test(tried), tried);
}
console.log("RESULT", fails.length ? `FAIL ${fails.length}: ${fails.join("; ")}` : "PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
