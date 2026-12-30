// BUILDER (`builder`, `builder-editor`, `site-master`, `sites`): a site made from the sample; a word changed on the MASTER
// is on every page, one changed on a page stays that page's; a layer hidden on one page only; an agent's change through the
// command box, a wrong one refused, publishing refused to it; kept over a reload; PUBLISHED, and read by a visitor on the
// other node (17692), with the foot line on it, nothing asked from outside; changed and published again at the same address.
// Its size said before; a large picture from this device read by link, a small one of it in the site; that picture in Drive
// once, and still on the site after it is taken off Drive's list.
//   node k161-builder.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const { CREDIT } = await import(new URL("../../packages/site-build.js", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : JSON.stringify(got)?.slice(0, 600)), ok || fails.push(what));
const NAME = `Bikes ${fresh}`;
const pause = ms => new Promise(r => setTimeout(r, ms));

const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } });
const p = await ctx.newPage();
await traced(p, "17691", TRACE);
p.on("pageerror", e => check("no error on the page", false, e.message));
p.on("console", m => /is not granted|not declared/.test(m.text()) && check("nothing refused to the app", false, m.text()));
const go = async hash => {
  await p.goto("about:blank");
  await p.goto(`http://127.0.0.1:17691/v1/contract/web/${SITE}/?fresh=${fresh}#${hash}`);
  await pageReady(p);
};
await go("/chat");
const page = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
const me = await page().evaluate(async () => ((await (await app.require("auth")).check()) ? (await app.require("space")).me() : null)).catch(() => null);
if (!me) await register({ p, f: p.frameLocator("#app"), ev: (fn, arg) => page().evaluate(fn, arg) }, `${fresh}-Ann`, { say, called: "Ann" });

// The frame Builder is in, once `css` is there. (A frame on its way out never answers: not waited for.)
const within = css => until(css, async () => { for (const f of p.frames()) if (await Promise.race([f.locator(css).count().catch(() => 0), pause(2000)])) return f; return null; }, 90000, { every: 300 });
await go("/builder/new");
let a = await within("#site-name");
await p.getByText("Not now", { exact: true }).click({ timeout: 1500 }).catch(() => null);
const inDrive = () => page().evaluate(async () => (await (await app.require("drive-store")).list(null)).map(r => [r.ref.name, r.where ?? null, r.sent ?? null]));
const drive0 = new Set((await inDrive()).map(r => r[2])); // (an account of a run before may hold some)
await a.locator("#site-name").fill(NAME);
await a.locator(".starts button").nth(1).click();
a = await within(".bd .right h2");

const text = () => a.locator(".canvas").evaluate(e => [...e.shadowRoot.querySelectorAll(".root")].map(x => x.innerText).join(" "));
const tab = t => a.locator(`.tabs [data-tab=${t}]`).click();
const to = async id => (await tab("site"), await a.locator(`.left [data-page="${id}"]`).first().click(), await pause(400));
const write = async (now, next) => {
  await a.locator(".canvas").locator("p", { hasText: now }).first().dblclick();
  await p.keyboard.press("ControlOrMeta+A");
  await p.keyboard.type(next);
  await p.keyboard.press("Escape");
  await pause(400);
};
// ── THE MASTER, AND A PAGE ──
await to("master");
await write("Tove's Bikes", "Everywhere");
await to("prices");
check("the master's change is on a page", (await text()).includes("Everywhere"), await text());
await write("Everywhere", "Only here");
await to("master");
await write("Everywhere", "Again");
await to("prices");
check("a page keeps what it changed itself", (await text()).includes("Only here"), await text());
await to("find");
check("another page follows", (await text()).includes("Again"), await text());
await tab("layers");
await a.locator('.left [data-hide][aria-label*="Bottom bar"]').first().click();
await pause(400);
check("a layer hidden on this page", !(await text()).includes("Harbour Street"), await text());
await to("prices");
check("… and not on another", (await text()).includes("Harbour Street"), await text());

// ── AN AGENT, by the command box ──
await tab("site");
await a.locator(".left [data-do=agent]").click();
await a.locator(".dlg [data-do=agentlet]").click();
await a.locator("[data-do=agentbox]").click({ timeout: 30000 });
const ask = async q => (await a.locator("#cmd").fill(JSON.stringify(q)), await a.locator("[data-do=agentrun]").click(), await pause(800), JSON.parse(await a.locator("#ans").inputValue()));
const site = await ask({ do: "read" });
const copied = `http://127.0.0.1:17691${CREDIT}?__sandbox=1`; // (another site's address, as one copies it from the address bar)
site.master.kids.splice(1, 0, { type: "text", tag: "p", text: `Open every day, [the guide](${copied})` }, { type: "button", text: "To the guide", href: copied });
const did = await ask({ do: "change", site: JSON.stringify(site) });
check("an agent's change is taken", /^Changed/.test(did.done ?? ""), did);
const no = await ask({ do: "change", edits: [{ old: "nowhere to be found", new: "x" }] });
check("a wrong one is refused, with why", no.wrong?.length === 1, no);
check("an agent can't publish", !!(await ask({ do: "publish" })).wrong);
await a.locator(".dlg [data-do=close]").first().click();
check("its change is on every page", (await text()).includes("Open every day"), await text());

// ── KEPT, PUBLISHED, READ ELSEWHERE ──
// (A new account's first private file waits for its node's first salt: 2 to 145 s, 12-29.)
await until("saved", async () => /^Saved/.test(await a.locator(".kept").textContent()), 240000);
await go("/builder");
a = await within(".site a");
await a.locator(".site a", { hasText: NAME }).first().click();
a = await within(".bd .right h2");
await to("prices");
check("kept over a reload", (await text()).includes("Only here") && (await text()).includes("Open every day"), await text());
// A picture that can't be made small: 1500 x 1000 of noise.
await to("home");
await a.locator(".canvas").locator("img").first().click();
await a.locator("[data-side=content]").click();
const noise = await p.evaluate(async () => {
  const c = Object.assign(document.createElement("canvas"), { width: 1500, height: 1000 });
  const x = c.getContext("2d");
  const d = x.createImageData(1500, 1000);
  for (let i = 0; i < d.data.length; i += 65536) crypto.getRandomValues(d.data.subarray(i, i + 65536));
  for (let i = 3; i < d.data.length; i += 4) d.data[i] = 255;
  x.putImageData(d, 0, 0);
  return c.toDataURL("image/jpeg", 0.8).split(",")[1];
});
await a.locator("#pf").setInputFiles({ name: "noise.jpg", mimeType: "image/jpeg", buffer: Buffer.from(noise, "base64") });
await until("the picture in the draft", async () => /^Saved/.test(await a.locator(".kept").textContent()) && (await a.locator(".canvas").locator("img").first().getAttribute("src"))?.startsWith("blob:"), 60000);
const publish = async () => {
  await a.locator("[data-do=publish]").click();
  const weight = await a.locator(".weight b").textContent({ timeout: 60000 }).catch(() => null);
  check("its size is said before", /^\d+ KB$/.test(weight ?? ""), weight);
  await a.locator("[data-do=publishnow]").click();
  await a.locator(".dlg code, .dlg .bad").first().waitFor({ timeout: 180000 });
  const at = await a.locator(".dlg code").first().textContent({ timeout: 1000 }).catch(() => null);
  check("published", !!at, await a.locator(".dlg").innerText());
  await a.locator(".dlg [data-do=close]").first().click();
  return at;
};
const visit = async (at, file, press = false) => {
  const v = await (await b.newContext({ viewport: { width: 1200, height: 900 } })).newPage();
  const outside = [];
  v.on("request", r => /^https?:\/\/(?!127\.0\.0\.1)/.test(r.url()) && outside.push(r.url()));
  await v.goto(at.replace("17691", "17692") + file).catch(() => null);
  await pause(2500);
  // (The foot line is in a closed root, so a site's own CSS can't reach it: its text is read from the page's source.)
  const linked = await until("the whole picture", () => v.frames().at(-1).evaluate(() => { const i = document.querySelector("img[data-link]"); return i ? i.dataset.state === "whole" && i.naturalWidth : 0; }), file ? 1 : 15000).catch(() => null);
  const { said, foot } = await v.frames().at(-1).evaluate(async () => ({ said: document.body.innerText, foot: document.querySelector("body > footer")?.offsetHeight > 10 && /Built with <b>Craftworks<\/b>/.test(await (await fetch(location.href)).text().catch(() => "")) })).catch(() => ({ said: "", foot: false }));
  let opens = null;
  if (press) {
    // (Its shadow root is closed: pressed where it stands on the page, as a person does.)
    const at = await v.frames().at(-1).evaluate(() => { const f = document.querySelector("body > footer"); f.scrollIntoView({ block: "end" }); const r = f.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
    const [to] = await Promise.all([v.context().waitForEvent("page", { timeout: 15000 }), v.mouse.click(...at)]).catch(() => [null]);
    opens = to && await until("an address", () => /^http/.test(to.url()) && to.url(), 15000).catch(() => to.url());
  }
  await v.context().close();
  return { said, foot, outside, linked, opens };
};
const at = await publish();
if (at) {
  const seen = await until("the site on the other node", async () => { const x = await visit(at, "prices.html"); return x.said.includes("Only here") ? x : null; }, 120000, { every: 3000 }).catch(() => null);
  check("a visitor on the other node reads it", !!seen, seen);
  check("the foot line is on it", seen?.foot === true, seen);
  const front = await visit(at, "", true);
  // (That website is on the live network only, so here its address is checked, not what it shows.)
  check("the foot line opens the Builder website, on the visitor's own node", front.opens === "http://127.0.0.1:17692" + CREDIT, front.opens);
  // ── A LINK TO ANOTHER SITE ON FREENET, in a text and of a button: on the visitor's own node, in a tab of its own ──
  const l = await (await b.newContext()).newPage();
  await l.goto(at.replace("17691", "17692") + "prices.html"), await pause(2500);
  for (const name of ["the guide", "To the guide"]) {
    const [to] = await Promise.all([l.context().waitForEvent("page", { timeout: 15000 }), l.frames().at(-1).getByRole("link", { name, exact: true }).click({ timeout: 10000 })]).catch(() => [null]);
    const opened = to && await until("an address", () => /^http/.test(to.url()) && to.url(), 15000).catch(() => to.url());
    check(`“${name}” opens it on the visitor's own node`, opened === "http://127.0.0.1:17692" + CREDIT, opened);
  }
  await l.context().close();
  check("the large picture is read by link, whole", front.linked === 1500, front.linked);
  check("nothing is asked from outside", seen?.outside.length === 0, seen?.outside);
  // ── IN DRIVE: what was added from this device, once; not the sample's pictures, nor the copy made at Publish ──
  const rows = await until("it in Drive", async () => { const l = (await inDrive()).filter(r => !drive0.has(r[2])); return l.some(r => r[0] === "noise.webp") ? l : null; }, 30000).catch(async () => (await inDrive()).filter(r => !drive0.has(r[2])));
  check("the picture is in Drive once, and nothing else of the site", rows.length === 1 && rows[0][1] === "In a website", rows);
  await page().evaluate(async () => (await app.require("sites")).openly(new File([new Uint8Array(40000).fill(7)], "song.mp3", { type: "audio/mpeg" })).then(() => null));
  const song = await until("the song", async () => (await inDrive()).filter(r => r[0] === "song.mp3").length, 30000).catch(() => 0);
  check("a song from this device too", song === 1, song);
  await page().evaluate(async id => (await app.require("drive-store")).forget(id), rows[0]?.[2]);
  check("taken off Drive's list", !(await inDrive()).some(r => r[2] === rows[0]?.[2]));
  await to("prices");
  await write("Only here", "Second time");
  check("the same address again", (await publish()) === at);
  check("the change arrives", await until("the change", async () => (await visit(at, "prices.html")).said.includes("Second time"), 120000, { every: 5000 }).catch(() => false));
  check("the picture is still on it", (await visit(at, "")).linked === 1500);
}
await b.close();
say("RESULT", fails.length ? `FAIL ${fails.length}: ${fails.join("; ")}` : "PASS");
process.exit(fails.length ? 1 : 0);
