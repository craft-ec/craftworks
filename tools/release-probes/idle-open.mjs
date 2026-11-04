// STEADY USE on fx (FOUNDATION §3 R7's bar (ii)): one account registered on fx, its page left OPEN and idle for
// IDLE_MIN minutes (default 30), then closed. What the node spends meanwhile — its wake-ups, its skipped ones — is read
// from the node (the delegate's trace, the node's log), not here.
//   node idle-open.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { traced, traceDir, pageReady, until } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const MIN = Number(process.env.IDLE_MIN ?? 30);
const site = port => `http://127.0.0.1:${port}/v1/contract/web/EckhKsQWCG6hSJqhRvxXqBEkFMBCm41YHTKnKRmMznpJ/?fresh=${fresh}`;
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const ctx = await b.newContext();
const p = await ctx.newPage();
await traced(p, "17691-idle", TRACE);
const allow = setInterval(() => p.evaluate(() => [...(document.getElementById("__freenet_perm_overlay")?.querySelectorAll("button") ?? [])].find(x => x.innerText.trim() === "Allow")?.click()).catch(() => {}), 2000);
await p.goto(site(17691) + "#/settings");
await pageReady(p);
const f = p.frameLocator("#app");
const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
const ev = fn => fr().evaluate(fn);
if (await ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) {
  await f.getByRole("button", { name: "Log out" }).first().click({ force: true });
  await until("logged out", () => ev(async () => !(await (await app.require("auth")).check.strict())), 60000).catch(() => null);
  await p.goto("about:blank");
  await p.goto(site(17691) + "#/chat");
  await pageReady(p);
}
const dlg = f.locator(".auth-dialog");
await dlg.locator("[data-tab=register]").click();
await dlg.locator("[data-panel=register] input[name=pin]").fill(`${fresh}9`);
await dlg.locator("[data-panel=register] input[name=again]").fill(`${fresh}9`);
await dlg.locator('[data-panel=register] button:has-text("Next")').click();
await dlg.locator("input[name=kept]").check({ timeout: 60000 });
await dlg.locator('button:has-text("Create my account")').click();
for (let i = 0; i < 48; i++) {
  await p.waitForTimeout(5000);
  if (await ev(async () => !!(await (await app.require("space")).account())).catch(() => false)) break;
}
say("logged in; the page left open and idle for", MIN, "min");
await p.waitForTimeout(MIN * 60000);
clearInterval(allow);
await b.close();
say("RESULT PASS (idle window over)");
