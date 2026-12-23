// "RUN IN THE BACKGROUND" ALLOWED on fresh nodes, once each, before any probe: freenet asks it the first time a node
// registers the identity build, for 60 s, and an unanswered prompt grants nothing. Without it the node never wakes its
// delegate up. (12-23, the first Linux run: `logout.mjs`, the first page of a probe run, presses nothing; the prompt
// timed out on fy, fz and fw, they stayed at wake-up 0, and every probe waiting on their background work failed.)
//   node allow-background.mjs [port …]     (default: the four test nodes; SITE, PLAYWRIGHT, CHROME as the probes)
const { SITE, pageReady, until } = await import(new URL("../release-probes/trace.mjs", import.meta.url));
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const ports = process.argv.slice(2).length ? process.argv.slice(2) : ["17691", "17692", "17693", "17694"];
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
let missed = 0;
for (const port of ports) {
  const p = await (await b.newContext()).newPage();
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=allow${Date.now()}#/settings`);
  const pressed = until("the prompt answered", () => p.evaluate(() => {
    const x = [...(document.getElementById("__freenet_perm_overlay")?.querySelectorAll("button") ?? [])].find(x => x.innerText.trim() === "Allow");
    x?.click();
    return !!x;
  }), 90000).catch(() => false);
  await pageReady(p);
  const ok = await pressed;
  await p.waitForTimeout(3000);   // (the answer reaches the node over the page's own connection)
  console.log(`${port}: ${ok ? "allowed" : "NOT ASKED (allowed before, or its prompt timed out: wipe the node)"}`);
  if (!ok) missed++;
  await p.close();
}
await b.close();
process.exit(missed ? 1 : 0);
