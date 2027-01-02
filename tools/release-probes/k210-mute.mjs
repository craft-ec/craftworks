// MUTE (Chat's design, 2027-01-02): a channel, a conversation and a whole space muted by one person: nothing in their bell,
// no count, nothing from the browser, on both of their pages; "Mentions" tells of those alone; taken back, it all counts
// again. A (17691) writes, B (17692) mutes.
//   node k210-mute.mjs <fresh>     (SHOTS=<dir>: pictures)
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, register, until, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const [fresh = Date.now().toString(36)] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, d) => { say(ok ? "PASS" : "FAIL", what, ok ? "" : JSON.stringify(d ?? null).slice(0, 700)); if (!ok) fails.push(what); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const t = x => `${fresh.slice(-5)}-${x}`; // (words of this run alone)
const MUTED = ["general-two", "board-one", "hello-one"];
let n = 0;
async function open(port, size = { width: 1280, height: 860 }, ctx = null) {
  ctx ??= await b.newContext({ viewport: size, deviceScaleFactor: process.env.SHOTS ? 2 : 1 });
  const p = await ctx.newPage();
  await p.setViewportSize(size);
  // What the app asks the browser to show (freenet's page is asked by a message).
  await p.addInitScript(() => { if (window === top) { window.__shown = []; addEventListener("message", e => e.data?.type === "notification" && window.__shown.push(`${e.data.title} | ${e.data.body}`)); } });
  await traced(p, `${port}-${++n}`, traceDir(import.meta.url));
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  const u = { p, ctx, f: p.frameLocator("#app"), ev: (fn, a) => fr().evaluate(fn, a) };
  const allow = setInterval(() => p.evaluate(() => [...(document.getElementById("__freenet_perm_overlay")?.querySelectorAll("button") ?? [])].find(x => x.innerText.trim() === "Allow")?.click()).catch(() => {}), 2000);
  p.on("close", () => clearInterval(allow));
  u.hash = h => u.ev(h => void (location.hash = h), h);
  u.shown = () => p.evaluate(() => window.__shown);
  u.shot = name => (process.env.SHOTS ? p.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : null);
  u.now = () => u.ev(async () => { const a = await app.require("activity"); return { recent: a.recent().map(e => ({ where: e.where, count: e.count, read: e.read, text: e.text })), mentions: a.mentions().map(e => ({ text: e.text, read: e.read })) }; });
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/#/chat`);
  await pageReady(p);
  return u;
}
const end = async () => { say(`RESULT: ${fails.length ? `FAIL ${fails.join(" | ")}` : "PASS"}`); await b.close(); process.exit(fails.length ? 1 : 0); };
const [A, B] = await Promise.all([open(17691), open(17692)]);
try {
  // (Nodes logged in by a run before: gone on with, nothing muted.)
  const inAlready = u => u.ev(async () => !!(await (await app.require("space")).account()));
  await Promise.all([[A, "a"], [B, "b"]].map(async ([u, x]) => (await inAlready(u)) || register(u, `${fresh}-${x}`, { say })));
  await B.ev(async () => { const m = await app.require("mute"); await m.ready(); for (const p of m.list()) await m.set(p.key, null); });
  await until("nothing new to begin with", () => B.ev(async () => { const a = await app.require("activity"); if (!a.ready()) return false; await a.markAllRead("recent"); return !a.recent().some(e => !e.read && !e.apart) && "yes"; }).then(async y => y && (await wait(3000), !(await B.now()).recent.some(e => !e.read))), 90000);
  const bDid = await B.ev(async () => (await (await app.require("space")).account()).id);
  const { s, code } = await until("the space", () => A.ev(async () => {
    const [space, C] = await Promise.all(["space", "conversation"].map(n => app.require(n)));
    const sp = (await space.mine()).find(s => s.name === "Harbour Club") ?? (await space.create("server", "Harbour Club"));
    const chs = await C.channels(sp);
    await chs.settled;
    if (!chs.list().some(c => c.name === "boats")) await chs.add("boats");
    const r = await (await app.require("roles")).of(sp);
    await r.settled;
    if (!r.apps().includes("board")) await r.enable("text", true);
    return { s: sp.id, code: await C.createInvite(sp, { uses: 1 }) };
  }).catch(e => (say("  again:", e.message.slice(0, 160)), null)), 240000, { every: 3000 });
  await until("B joins", () => B.ev(async c => (await (await app.require("conversation")).join(c), true), code).catch(() => null), 240000, { every: 4000 });
  const ids = await until("B has both channels", () => B.ev(async s => {
    const sp = (await (await app.require("space")).mine()).find(x => x.id === s);
    const c = sp && (await (await app.require("conversation")).channels(sp));
    const o = Object.fromEntries((c?.list() ?? []).map(c => [c.name, c.id.split("/").pop()]));
    return o.boats && o.general ? o : null;
  }, s).catch(() => null), CROSS_DEVICE_MS, { every: 3000 });
  const d = await A.ev(async did => (await (await app.require("conversation")).direct(did)).id, bDid);
  await until("B has the conversation", () => B.ev(async d => (await (await app.require("space")).mine()).some(x => x.id === d), d), CROSS_DEVICE_MS, { every: 3000 });
  say("ready");
  const post = (where, text) => A.ev(async ([s, d, where, text]) => {
    const [S, I, C] = await Promise.all(["space", "items", "conversation"].map(n => app.require(n)));
    const all = await S.mine(), sp = all.find(x => x.id === s);
    if (where === "board") return void (await (await I.room(S.board(sp))).post("post", "A few words", { title: text }));
    const chs = await C.channels(sp);
    await chs.settled;
    await (await I.room(where === "dm" ? all.find(x => x.id === d) : chs.list().find(c => c.name === where))).post("message", text);
  }, [s, d, where, text]);
  const got = (text, u = B) => until(text, () => u.ev(async ([s, d, text]) => {
    const [S, I, C] = await Promise.all(["space", "items", "conversation"].map(n => app.require(n)));
    const all = await S.mine(), sp = all.find(x => x.id === s), chs = await C.channels(sp);
    for (const c of [...chs.list(), all.find(x => x.id === d), S.board(sp)]) if ((await I.room(c)).list().some(m => `${m.title ?? ""} ${m.body ?? ""}`.includes(text))) return true;
    return null;
  }, [s, d, text]), CROSS_DEVICE_MS, { every: 1000 });
  const counted = (u, text) => until(text, async () => (await u.now()).recent.some(e => !e.read && e.text.includes(text)), 90000).then(() => true, () => false);
  // Muted: here, and no word of it anywhere (looked at some seconds after it came).
  const silent = async (what, text) => {
    await got(text);
    await wait(4000);
    const [now, shown] = [await B.now(), await B.shown()];
    check(`${what}: not in the bell, nothing from the browser`, !JSON.stringify(now.recent).includes(text) && !shown.some(x => x.includes(text)), { now: now.recent, shown });
  };
  const told = async (what, text) => {
    check(`${what}: in the bell`, await counted(B, text), (await B.now()).recent);
    check(`${what}: and the browser tells`, await until(text, async () => (await B.shown()).some(x => x.includes(text)), 20000).then(() => true, () => false), await B.shown());
  };
  const choose = async label => {
    const dlg = B.f.locator("dialog.cw-tells[open]");
    await B.f.locator('.cw-room h2 .acts button[title^="Notifications"]').click({ timeout: 90000 });
    await dlg.locator(".cw-setting", { hasText: label }).first().click({ timeout: 30000 });
    await B.shot(`window-${label.replace(/\W+/g, "-")}`);
    await dlg.locator('button[type="submit"]').click();
    await dlg.waitFor({ state: "detached", timeout: 60000 });
  };
  const marks = () => B.ev(() => [...document.querySelectorAll(".cw-side .line")].filter(x => x.querySelector(".quiet")).map(x => x.querySelector(".what").textContent));
  const away = () => B.hash("#/settings/notifications");
  await away();
  await post("boats", t("boats-one"));
  await told("nothing muted, a message", t("boats-one"));

  await until("B has the board", () => B.ev(async s => { const r = await (await app.require("roles")).of((await (await app.require("space")).mine()).find(x => x.id === s)); await r.settled; return r.apps().includes("board"); }, s), CROSS_DEVICE_MS);
  await post("board", t("board-zero"));
  await told("nothing muted, a post on the board", t("board-zero"));

  // A CHANNEL, muted where it is read.
  await B.hash(`#/s/${s}/chat/${ids.boats}`);
  await choose("Muted");
  check("the channel is marked muted in the side panel", await until("the mark", async () => (await marks()).includes("boats"), 20000).then(() => true, () => false), await marks());
  check("its button says so", (await B.f.locator(".cw-room h2 .acts button[title^=\"Notifications\"]").first().getAttribute("title")) === "Notifications: muted");
  await B.shot("channel-muted");
  await away();
  await post("boats", t("boats-two"));
  await silent("a muted channel", t("boats-two"));
  const nums = await B.ev(async ([s, c]) => { const a = await app.require("activity"); return { space: a.of(s, "chat"), here: a.unread(`${s}/${c}`) }; }, [s, ids.boats]);
  check("no count beside the space", nums.space === 0, nums);
  await post("general", t("general-one"));
  await told("the channel beside it", t("general-one"));
  check("the settings list it", await until("the list", () => B.ev(() => [...document.querySelectorAll(".cw-setting")].some(x => /#boats · Harbour Club/.test(x.innerText) && x.querySelector("select")?.value === "none")), 20000).then(() => true, () => false), null);
  await B.shot("settings-list");

  // ANOTHER PAGE of the same person, opened after: the same.
  const B2 = await open(17692, { width: 390, height: 800 }, B.ctx);
  await until("the second page has looked", () => B2.ev(async () => (await app.require("activity")).ready()), 180000);
  await counted(B2, t("general-one"));
  const two = (await B2.now()).recent;
  check("on a page opened later: still muted, nothing kept from before", !JSON.stringify(two).includes(t("boats-")) && JSON.stringify(two).includes(t("general-one")), two);
  await B2.hash(`#/s/${s}/chat/${ids.boats}`);
  check("on a phone: the button is there", await B2.f.locator('.cw-room h2 .acts button[title="Notifications: muted"]').waitFor({ timeout: 90000 }).then(() => true, () => false), null);
  await B2.shot("phone");
  await B2.p.close();

  // MENTIONS ONLY.
  await B.hash(`#/s/${s}/chat/${ids.boats}`);
  await choose("Mentions");
  await away();
  await post("boats", t("boats-three"));
  check("mentions only: a message counts", await counted(B, t("boats-three")), (await B.now()).recent);
  await wait(3000);
  check("…and the browser says nothing of it", !(await B.shown()).some(x => x.includes(t("boats-three"))), await B.shown());
  await post("boats", `${t("boats-four")} [you](person:${bDid})`);
  check("…a mention is told", await until("the mention", async () => (await B.shown()).some(x => x.includes(t("boats-four"))), 90000).then(() => true, () => false), await B.shown());

  // A CONVERSATION.
  await B.hash(`#/chat/${d}`);
  await choose("Muted");
  await away();
  await post("dm", t("hello-one"));
  await silent("a muted conversation", t("hello-one"));

  // A WHOLE SPACE, in its settings: its channels and its board, but the channel with a choice of its own.
  await B.hash(`#/spaces/${s}`);
  const sel = B.f.locator('select[aria-label="Your notifications from this space"]');
  await sel.selectOption("none", { timeout: 60000 });
  await until("saved", () => B.ev(async s => (await app.require("mute")).own(s) === "none", s), 60000);
  await B.shot("space-settings");
  await away();
  await post("general", t("general-two"));
  await silent("a channel of a muted space", t("general-two"));
  await post("board", t("board-one"));
  await silent("a muted space's board", t("board-one"));
  await post("boats", t("boats-five"));
  check("the channel with its own choice still counts", await counted(B, t("boats-five")), (await B.now()).recent);
  await B.p.reload();
  await pageReady(B.p);
  await until("looked again", () => B.ev(async () => (await app.require("activity")).ready()), 180000);
  const after = (await B.now()).recent;
  check("after a reload: the same", !MUTED.some(x => JSON.stringify(after).includes(t(x))), after);

  // TAKEN BACK: what was not read counts again; nothing old is told by the browser.
  for (const k of [s, d]) await B.ev(async k => (await app.require("mute")).set(k, null), k);
  for (const x of [t("general-two"), t("board-one"), t("hello-one")]) check(`taken back: ${x} counts`, await counted(B, x), (await B.now()).recent);
  check("…and the browser tells nothing old", !(await B.shown()).some(x => MUTED.some(m => x.includes(t(m)))), await B.shown());
  await post("general", t("general-three"));
  await told("and new ones again", t("general-three"));
} catch (e) {
  check(`the run: ${e.message.slice(0, 500)}`, false);
  await B.shot("err");
}
await end();
