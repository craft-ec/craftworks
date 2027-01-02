// SEARCH INSIDE CHAT MESSAGES: in the search at the top and on Chat's own page; far back in a channel's history; one place
// alone; never a channel one may not read, never one taken out; and no word of it leaves the page.
//   node k205-message-search.mjs <a folder for pictures>      two nodes (17691, 17692), about 3 min
import { mkdirSync } from "node:fs";
const { chromium, devices } = await import(process.env.PLAYWRIGHT);
const { SITE, pageReady, register, until } = await import("./trace.mjs");
const D = process.argv[2] ?? "/tmp/k205", OLD = Number(process.env.OLD ?? 420);
mkdirSync(D, { recursive: true });
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const t0 = Date.now(), say = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(0) + "s", ...a);
let bad = 0;
const ok = (what, v, more = "") => (v || bad++, say(v ? "OK  " : "FAIL", what, v ? "" : more), v);
process.on("uncaughtException", e => { say("CRASH", e.stack); process.exit(1); });
const sent = []; // every frame a page gave its node
async function open(port, at, opts = { viewport: { width: 1200, height: 800 } }) {
  const c = await b.newContext({ deviceScaleFactor: 2, ...opts }), p = await c.newPage();
  p.on("pageerror", e => ok("no error on the page", false, e.message));
  p.on("websocket", w => w.on("framesent", f => sent.push(Buffer.from(f.payload))));
  const iv = setInterval(() => p.evaluate(() => [...(document.getElementById("__freenet_perm_overlay")?.querySelectorAll("button") ?? [])].find(x => x.innerText.trim() === "Allow")?.click()).catch(() => {}), 1000);
  const u = { p, port, f: p.frameLocator("#app"), ev: (f, a) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(f, a), close: () => (clearInterval(iv), c.close()) };
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${Date.now()}${at}`);
  await pageReady(p);
  return u;
}
const enter = async (port, called) => {
  const u = await open(port, "#/chat");
  const id = await register(u, `p${Date.now()}`, { called, say });
  await u.close();
  const v = { ...(await open(port, "#/chat")), id };
  await until("their card", () => v.ev(async h => (await (await app.require("directory")).publish({ handle: h }), true), called).catch(() => null), 180000);
  return v;
};
const [a, z] = await Promise.all([enter(17691, "alice"), enter(17692, "bobby")]);
say("two accounts");
// A space of two, a channel its admins read, and a conversation.
const sid = await a.ev(async did => {
  const [space, conv, roles] = await Promise.all(["space", "conversation", "roles"].map(n => app.require(n)));
  const sp = await space.create("server", "Harbour");
  await (await roles.of(sp)).settled;
  await conv.invite(sp, did);
  return sp.id;
}, z.id);
const did = await a.ev(async did => (await (await app.require("conversation")).direct(did)).id, z.id);
const channels = u => u.ev(async sid => (await (await app.require("conversation")).channels((await (await app.require("space")).mine()).find(s => s.id === sid))).list().map(c => c.name), sid).catch(() => []);
await until("the first channel", async () => (await channels(a)).includes("general"), 120000);
await a.ev(async sid => {
  const [space, conv] = await Promise.all(["space", "conversation"].map(n => app.require(n)));
  const chs = await conv.channels((await space.mine()).find(s => s.id === sid));
  await chs.add("bridge");
  for (let i = 0; i < 100 && !chs.list().some(c => c.name === "bridge"); i++) await new Promise(r => setTimeout(r, 300));
  await chs.setRead(chs.list().find(c => c.name === "bridge"), "admins");
}, sid);
// What was written: a long history in #general, its oldest word once; the same word in the admins' channel and the conversation.
await until("the history written", () => a.ev(async ([sid, did, OLD]) => {
  const [space, conv, items] = await Promise.all(["space", "conversation", "items"].map(n => app.require(n)));
  const mine = await space.mine(), sp = mine.find(s => s.id === sid), chs = await conv.channels(sp);
  const gen = await items.room(chs.list().find(c => c.name === "general"));
  const day = 86400000, now = Date.now();
  const from = now - 40 * day;
  for (let i = 0; i < OLD; i += 30) await Promise.all(Array.from({ length: Math.min(30, OLD - i) }, (_, k) => gen.post("message", i + k === 2 ? "The old lighthouse keeper left a note" : `Tide table, line ${i + k}`, { at: from + Math.floor(((i + k) / OLD) * 39 * day) })));
  await gen.post("message", "We painted the Lighthouse door **red** today");
  const b = chs.list().find(c => c.name === "bridge");
  const g = (await space.mine()).find(s => s.id === b.item.meta.group);
  await (await items.room(space.channel(g, b.id.split("/").pop(), b.name))).post("message", "The lighthouse budget is secret");
  await (await items.room(mine.find(s => s.id === did))).post("message", "Meet me at the lighthouse at nine");
  return true;
}, [sid, did, OLD]), 240000, { said: (_, __, m) => say("writing:", m) });
say("written");
const shownIn = u => u.ev(async () => (await app.require("activity")).talks().map(p => `${p.where}:${p.room.list().length}`));
await until("there at the other", async () => { const l = await shownIn(z); return l.some(x => /^#general.*:[1-9]/.test(x)) && l.some(x => /^a direct message:[1-9]/.test(x)); }, 300000).catch(async e => (say(await shownIn(z)), Promise.reject(e)));
await until("its newest there", () => z.ev(async () => (await app.require("message-search")).held("lighthouse").length === 2), 120000);
sent.length = 0;
// AT THE TOP.
const top = z.f.locator(".bar .find input"), hits = z.f.locator(".bar .find .cw-said");
await top.click();
await top.pressSequentially("lighthouse", { delay: 20 });
await hits.first().waitFor({ timeout: 30000 });
await z.p.waitForTimeout(1500);
const said = (await hits.allInnerTexts()).map(x => x.replace(/\s+/g, " "));
ok("at the top: the conversation's and the channel's", said.length === 2 && said.some(x => /Meet me at the lighthouse/.test(x)) && said.some(x => /painted the Lighthouse door red.*#general/.test(x)), said);
ok("at the top: nothing of the admins' channel", !said.some(x => /secret/.test(x)), said);
await z.p.screenshot({ path: `${D}/1-at-the-top.png` });
await hits.filter({ hasText: "painted" }).click();
await z.f.locator(".cw-room .msg.flash", { hasText: "painted" }).waitFor({ timeout: 60000 }).then(() => ok("a press opens the channel at it", true), () => ok("a press opens the channel at it", false));
// ITS PAGE, from the top; back through everything.
await top.click();
await top.fill("lighthouse");
await z.f.locator(".bar .find .results button", { hasText: "Search all messages" }).click();
const look = z.f.locator(".cw-look"), rows = look.locator("li"), state = look.locator(".state");
await look.waitFor({ timeout: 30000 });
ok("the address says nothing of what is looked for", !/lighthouse/i.test(z.p.url() + (await z.ev(() => location.hash))), z.p.url());
const t1 = Date.now();
await until("looked through all", async () => /all there are/.test(await state.innerText()), 120000).catch(async () => say(await state.innerText()));
say(`looked back in ${Date.now() - t1} ms:`, await state.innerText());
const all = (await rows.allInnerTexts()).map(x => x.replace(/\s+/g, " "));
ok("the page: all three, the oldest last", all.length === 3 && /old lighthouse keeper/.test(all[2]) && !all.some(x => /secret/.test(x)), all);
ok("the page: the words marked", (await look.locator("mark").allInnerTexts()).every(x => /^lighthouse$/i.test(x)) && (await look.locator("mark").count()) === 3);
await z.p.screenshot({ path: `${D}/2-page.png` });
await rows.filter({ hasText: "keeper" }).locator("button").click();
await z.f.locator(".cw-room .msg.flash, .cw-room .msg", { hasText: "keeper" }).first().waitFor({ timeout: 60000 }).then(() => ok("the oldest opens in its channel", true), () => ok("the oldest opens in its channel", false));
await z.p.waitForTimeout(1000);
await z.p.screenshot({ path: `${D}/3-opened.png` });
// IN ONE PLACE, from its title bar.
await z.ev(h => (location.hash = h), `#/chat/${did}`);
await z.f.locator(".cw-room.direct .msg").first().waitFor({ timeout: 60000 });
await z.p.screenshot({ path: `${D}/4-button.png` });
await z.f.locator('.cw-room h2 button[aria-label="Search in here"]').click();
await look.locator("input").waitFor({ timeout: 30000 });
await look.locator("input").fill("lighthouse");
await until("one place looked through", async () => /in 1 place, all there are/.test(await state.innerText()), 60000).catch(async () => say(await state.innerText()));
ok("in one place: its own alone", (await rows.count()) === 1 && /Meet me/.test(await rows.innerText()), await rows.allInnerTexts());
await look.locator("input").fill("zebra");
await look.locator(".cw-state", { hasText: "Nothing found" }).waitFor({ timeout: 30000 }).then(() => ok("nothing found, said", true), () => ok("nothing found, said", false));
// NO WORD OF IT LEFT THE PAGE.
const leaked = ["lighthouse", "zebra"].filter(w => sent.some(f => f.toString("latin1").toLowerCase().includes(w)));
ok(`no word looked for in the ${sent.length} frames its pages sent`, sent.length > 0 && !leaked.length, leaked);
// TAKEN OUT by its writer: found no more, on a page that was open.
await look.locator("select").selectOption("");
await look.locator("input").fill("lighthouse");
await until("all three again", async () => (await rows.count()) === 3, 60000);
await a.ev(async did => {
  const [space, items] = await Promise.all(["space", "items"].map(n => app.require(n)));
  const r = await items.room((await space.mine()).find(s => s.id === did));
  await r.remove(r.list().find(m => /Meet me/.test(m.body)).id);
}, did);
await until("the deleted one gone", async () => (await rows.count()) === 2, 120000).then(() => ok("one deleted is found no more", true), () => ok("one deleted is found no more", false));
// WHO MAY READ THE ADMINS' CHANNEL finds it.
await a.ev(() => (location.hash = "#/chat/search"));
await a.f.locator(".cw-look input").fill("budget");
await a.f.locator(".cw-look li", { hasText: "secret" }).waitFor({ timeout: 120000 }).then(() => ok("its reader finds it in the admins' channel", true), () => ok("its reader finds it in the admins' channel", false));
// A PHONE.
const m = await open(17692, "#/chat/search", { ...devices["Pixel 7"] });
await m.f.locator(".cw-look input").fill("lighthouse");
await until("found on a phone", async () => (await m.f.locator(".cw-look li").count()) === 2, 180000).then(() => ok("a phone: found", true), () => ok("a phone: found", false));
await m.p.waitForTimeout(800);
ok("a phone: nothing wider than it", await m.ev(() => document.documentElement.scrollWidth <= innerWidth));
await m.p.screenshot({ path: `${D}/5-phone.png` });
say(bad ? `RESULT ${bad} FAILED` : "RESULT all passed");
await b.close();
process.exit(bad ? 1 : 0);
