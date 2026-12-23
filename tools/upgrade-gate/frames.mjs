// THE APPS DRAW (the upgrade gate's last check): Home, a person's Board and Discover's spaces opened on the candidate —
// each must DRAW its own text (an app's frame: `#cw-app`; Discover: the host's page) with NO page error. A read checked
// from the page is not a screen: 10-24 to 10-25 every app frame threw on its boot answer (`ctx.stated` called before the
// runtime was installed) and drew nothing, while every read the gate checked answered (owner: "no discover home page
// loaded").
//   node frames.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE } = await import(new URL("../release-probes/trace.mjs", import.meta.url));
const [fresh] = process.argv.slice(2);
const site = `http://127.0.0.1:17691/v1/contract/web/${SITE}/?fresh=${fresh}`;
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const PAGES = [
  ["#/discover/board", p => p.frames().find(f => f.url() === "about:srcdoc"), () => document.getElementById("cw-app")?.innerText ?? ""],
  ["#/board", p => p.frames().find(f => f.url() === "about:srcdoc"), () => document.getElementById("cw-app")?.innerText ?? ""],
  ["#/discover/board/spaces", p => p.frames().find(f => f !== p.mainFrame() && f.url() !== "about:srcdoc"), () => document.querySelector(".cw-discover-spaces")?.innerText ?? ""],
];
let failed = 0;
for (const [hash, frameOf, read] of PAGES) {
  const p = await b.newPage();
  const errs = [];
  p.on("pageerror", e => errs.push(e.message.slice(0, 160)));
  await p.goto(site + hash, { timeout: 180000, waitUntil: "commit" });
  // (11-01: a FAULT drawn is not drawn — "Could not be read", "Try again" — nor a placeholder beside other text. Sampled
  // until the screen is drawn whole, 3 minutes at most: a page draws its header before its feed, so a first sample
  // with "Loading…" in it is waited past, never failed — release100's gates 1–2 failed Discover's board on it.)
  const faultOf = t => /Could not|couldn.t|Try again|not be read|failed|Loading…|Still arriving…/i.test(t);
  let text = "";
  for (let i = 0; i < 36 && (!text || faultOf(text)) && !errs.length; i++) {
    await p.waitForTimeout(5000);
    text = ((await frameOf(p)?.evaluate(read).catch(() => "")) ?? "").replace(/\s+/g, " ").trim();
  }
  const fault = faultOf(text);
  const ok = !!text && !fault && !errs.length;
  if (!ok) failed += 1;
  console.log(`${ok ? "DRAWS" : "FAILED"} ${hash}: ${JSON.stringify(text.slice(0, 100))}${errs.length ? ` page errors: ${JSON.stringify(errs)}` : ""}`);
  await p.close();
}
await b.close();
console.log(failed ? `FRAMES: FAILED (${failed})` : "FRAMES: PASS");
process.exit(failed ? 1 : 0);
