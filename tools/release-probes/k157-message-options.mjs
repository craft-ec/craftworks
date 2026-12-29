// A MESSAGE's OPTIONS IN CHAT (Reply, React, Edit…): shown as the mouse is over it, whatever the window's size; at a tap
// where nothing hovers (a phone); on the message the keyboard is on. In a space's channel and in a direct conversation.
//   node k157-message-options.mjs <a folder for pictures>      two nodes (17691, 17692), 1 to 3 min
import { mkdirSync } from "node:fs";
const { chromium, devices } = await import(process.env.PLAYWRIGHT);
const { SITE, pageReady, register, until } = await import("./trace.mjs");
const D = process.argv[2] ?? "/tmp/k157";
mkdirSync(D, { recursive: true });
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const t0 = Date.now(), say = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(0) + "s", ...a);
let bad = 0;
const ok = (what, v, more = "") => (v || bad++, say(v ? "OK  " : "FAIL", what, v ? "" : more), v);
process.on("uncaughtException", e => { say("CRASH", e.stack); process.exit(1); });
async function open(port, at, opts = { viewport: { width: 1200, height: 800 } }) {
  const c = await b.newContext({ deviceScaleFactor: 2, ...opts }), p = await c.newPage();
  p.on("pageerror", e => ok("no error on the page", false, e.message));
  const iv = setInterval(() => p.evaluate(() => [...(document.getElementById("__freenet_perm_overlay")?.querySelectorAll("button") ?? [])].find(x => x.innerText.trim() === "Allow")?.click()).catch(() => {}), 1000);
  const u = { p, port, f: p.frameLocator("#app"), ev: (f, a) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(f, a), close: () => (clearInterval(iv), c.close()) };
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${Date.now()}${at}`);
  await pageReady(p);
  return u;
}
const enter = async (port, called) => {
  const u = await open(port, "#/chat");
  const had = await u.ev(async () => (await (await app.require("space")).account())?.id ?? null); // (a run before this one)
  if (had) return { ...u, id: had };
  const id = await register(u, `p${Date.now()}`, { called, say });
  await u.close();
  const v = { ...(await open(port, "#/chat")), id };
  await until("their card", () => v.ev(async h => (await (await app.require("directory")).publish({ handle: h }), true), called).catch(() => null), 180000);
  return v;
};
const [a, z] = await Promise.all([enter(17691, "alice"), enter(17692, "bobby")]);
say("two accounts");
const go = (u, h) => u.ev(h => (location.hash = h), h);
const msgs = u => u.f.locator(".cw-room .msg[tabindex]");
const msg = (u, text) => msgs(u).filter({ has: u.f.locator(".text", { hasText: text }) }).last();
const write = async (u, text) => {
  await u.f.locator(".cw-room .compose .rich[contenteditable=true]").click();
  await u.p.keyboard.type(text);
  await u.p.keyboard.press("Enter");
  await msg(u, text).waitFor({ timeout: 30000 }).catch(async e => (await u.p.screenshot({ path: `${D}/stuck.png` }), Promise.reject(e)));
  await until("sent", async () => (await u.f.locator(".cw-room .compose .send").innerText()) === "Send", 30000, { every: 50 }); // (Enter while one is still sent does nothing)
};
const shown = (u, text) => msg(u, text).locator(".tools").isVisible();
const count = async u => (await Promise.all((await u.f.locator(".cw-room .msg .tools").all()).map(t => t.isVisible()))).filter(Boolean).length;
const away = u => u.f.locator(".cw-room h2").hover();
const sid = await a.ev(async () => (await (await app.require("space")).create("server", "Chat space")).id);
const did = await a.ev(async did => (await (await app.require("conversation")).direct(did)).id, z.id);
const words = "A long message of many words, so that its first line reaches the right edge of the list of messages where the options are shown, and goes on under it.";
const places = [["the channel", `#/s/${sid}/chat`, `/s/${sid}/chat`], ["the conversation", `#/chat/${did}`, ""]];
for (const [what, hash] of places) {
  await go(a, hash);
  await a.f.locator(".cw-room .compose .rich[contenteditable=true]").waitFor({ timeout: 180000 });
  for (const t of ["one", "two", words, "four"]) await write(a, t);
  await a.p.waitForTimeout(1500);
  await away(a);
  ok(`${what}: none shown with the mouse elsewhere`, (await count(a)) === 0, `${await count(a)}`);
  const before = await msgs(a).evaluateAll(l => l.map(x => x.getBoundingClientRect().top));
  await msg(a, "two").locator(".text").hover();
  ok(`${what}: shown with the mouse over`, (await shown(a, "two")) && (await count(a)) === 1, `${await count(a)}`);
  ok(`${what}: nothing moves`, JSON.stringify(before) === JSON.stringify(await msgs(a).evaluateAll(l => l.map(x => x.getBoundingClientRect().top))));
  await a.p.screenshot({ path: `${D}/${what.slice(4)}-hover.png` });
  await msg(a, "A long message").locator(".text").hover();
  ok(`${what}: over the next, only the next's`, (await shown(a, "A long message")) && (await count(a)) === 1, `${await count(a)}`);
  const lap = await msg(a, "A long message").evaluate(li => li.querySelector(".tools").getBoundingClientRect().bottom - li.querySelector(".text").getBoundingClientRect().top);
  ok(`${what}: its words are not covered`, lap <= 5, `${lap}px`);
  await msg(a, "four").locator(".text").click({ position: { x: 3, y: 3 } });
  await away(a);
  ok(`${what}: a click leaves nothing open`, (await count(a)) === 0, `${await count(a)}`);
  // The options worked by mouse: from the message up to them.
  await msg(a, "four").locator(".text").hover();
  await msg(a, "four").locator('.tools button:text-is("React")').hover();
  await msg(a, "four").locator('.tools button:text-is("React")').click();
  ok(`${what}: React shows its choices`, await msg(a, "four").locator(".pick").isVisible());
  await away(a);
  ok(`${what}: gone with the mouse`, (await count(a)) === 0, `${await count(a)}`);
  await msg(a, "four").locator(".text").hover();
  ok(`${what}: React closed again`, !(await msg(a, "four").locator(".pick").isVisible()));
  await msg(a, "four").locator('.tools button:text-is("React")').click();
  await msg(a, "four").locator(".pick button").first().click();
  await msg(a, "four").locator(".chips button").waitFor({ timeout: 60000 }).then(() => ok(`${what}: a reaction given`, true), () => ok(`${what}: a reaction given`, false));
  await msg(a, "one").locator(".text").hover();
  await msg(a, "one").locator('.tools button:text-is("Reply")').click();
  ok(`${what}: Reply`, /one/.test(await a.f.locator(".cw-room .replying").innerText()));
  await write(a, "an answer");
  // Edit: no options over the editor.
  await msg(a, "two").locator(".text").hover();
  await msg(a, "two").locator('.tools button:text-is("Edit")').click();
  const ed = a.f.locator(".cw-room .editing .rich");
  await ed.click();
  ok(`${what}: none over the editor`, (await count(a)) === 0, `${await count(a)}`);
  await a.p.keyboard.press("End");
  await a.p.keyboard.type(" edited");
  await a.p.keyboard.press("Enter");
  await msg(a, "two edited").waitFor({ timeout: 60000 }).then(() => ok(`${what}: Edit`, true), () => ok(`${what}: Edit`, false));
  // By KEYBOARD: back from the composer to the newest, up two, into its options.
  await away(a);
  await a.f.locator(".cw-room .compose .rich").click();
  await until("a message by keyboard", async () => (await a.p.keyboard.press("Shift+Tab"), a.ev(() => !!document.activeElement.closest("li[tabindex]"))), 20000, { every: 50 });
  await a.ev(() => document.activeElement.closest("li").focus());
  await a.p.keyboard.press("ArrowUp");
  ok(`${what}: by keyboard, the message above`, (await shown(a, "four")) && (await count(a)) === 1, `${await count(a)}`);
  await a.p.keyboard.press("Tab");
  const on = await a.ev(() => document.activeElement.textContent);
  ok(`${what}: and into its options`, on.length < 12 && (await shown(a, "four")), on);
  await a.f.locator(".cw-room .compose .rich").click();
}
// At the TOP EDGE of the list, and in a window as narrow as a phone's: by mouse still.
await a.p.setViewportSize({ width: 400, height: 520 });
for (let i = 0; i < 8; i++) await write(a, `line ${i}`);
await a.f.locator(".cw-room .msgs").hover();
await a.p.mouse.wheel(0, -120);
await a.p.waitForTimeout(500);
const edge = msg(a, "line 2");
await edge.evaluate(li => { const l = li.closest(".msgs"); l.scrollTop += li.getBoundingClientRect().top - l.getBoundingClientRect().top - 6; });
await a.p.waitForTimeout(300);
await edge.locator(".text").hover();
ok("a narrow window, by mouse, at the top edge: whole", await edge.evaluate(li => { const t = li.querySelector(".tools").getBoundingClientRect(), l = li.closest(".msgs").getBoundingClientRect(); return t.height > 0 && t.top >= l.top && t.left >= 0 && t.right <= innerWidth; }), JSON.stringify(await edge.evaluate(li => [li.querySelector(".tools").getBoundingClientRect(), li.closest(".msgs").getBoundingClientRect()])));
await a.p.screenshot({ path: `${D}/narrow.png` });
// The other's side of it: theirs has Hide, not Edit.
await until("there", async () => { await go(z, "#/chat"); await z.p.waitForTimeout(2000); await go(z, `#/chat/${did}`); await z.p.waitForTimeout(2000); return msg(z, "line 7").count(); }, 180000);
await msg(z, "line 7").locator(".text").hover();
ok("another's message: its options", /Reply\s*React\s*.*Hide/s.test(await msg(z, "line 7").locator(".tools").innerText()), await msg(z, "line 7").locator(".tools").innerText());
await z.p.screenshot({ path: `${D}/theirs.png` });
// A PHONE: nothing until a tap; a second tap closes.
const m = await open(17691, `#/chat/${did}`, { ...devices["Pixel 7"] });
await msg(m, "line 5").waitFor({ timeout: 180000 });
await m.p.waitForTimeout(3000);
ok("a phone: none before a tap", (await count(m)) === 0, `${await count(m)}`);
await msg(m, "line 5").locator(".text").tap();
ok("a phone: a tap opens them", (await shown(m, "line 5")) && (await count(m)) === 1, `${await count(m)}`);
const over = await msg(m, "line 5").evaluate(li => li.querySelector(".tools").getBoundingClientRect().bottom - li.querySelector(".text").getBoundingClientRect().top);
ok("a phone: its words are not covered", over <= 5, `${over}px`);
await m.p.screenshot({ path: `${D}/phone.png` });
await msg(m, "line 5").locator(".text").tap();
ok("a phone: a second tap closes them", (await count(m)) === 0, `${await count(m)}`);
say(bad ? `RESULT ${bad} FAILED` : "RESULT all passed");
await b.close();
process.exit(bad ? 1 : 0);
