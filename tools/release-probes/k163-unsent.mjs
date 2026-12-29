// k163 — WHAT IS NOT SAVED YET (`outbox`): in a space's channel, a direct conversation, a River room and the comments of a
// post, with a save made slow and one refused: the box is empty at Send, the message stands in the list as sending, what
// is typed meanwhile is never touched, a refused one is sent again as the same message, and nothing is there twice.
//
// (River: INVITE, the code `riverctl invite create` gives for a room made on these nodes.)
//   A=17691 B=17692 PLAYWRIGHT=… SITE=… node tools/release-probes/k163-unsent.mjs      (SHOTS=dir: pictures; ONLY=space,…)
const { chromium } = await import(process.env.PLAYWRIGHT);
const { SITE, pageReady, register, until } = await import("./trace.mjs");
const { A = 17691, B = 17692, SHOTS, ONLY } = process.env;
const t0 = Date.now(), say = (...a) => console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s`, ...a);
let bad = 0;
const check = (what, ok, more) => (ok || bad++, say(ok ? "ok    " : "FAILED", what, ok ? "" : JSON.stringify(more)?.slice(0, 700) ?? ""));
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
async function open(port, at, called) {
  const c = await browser.newContext({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 2 });
  const p = await c.newPage();
  p.on("pageerror", e => check(`no page error on ${port}`, false, e.message));
  const u = { p, port, f: p.frameLocator("#app"), ev: (f, a) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(f, a) };
  u.load = async h => (await p.goto("about:blank"), await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${Date.now()}${h}`), await pageReady(p));
  u.go = async h => (await u.ev(x => void (location.hash = x), h), await p.waitForTimeout(500));
  u.shot = n => SHOTS && p.screenshot({ path: `${SHOTS}/${n}.png` });
  await u.load(at);
  if (!(await u.ev(async () => await (await app.require("space")).me()))) await register(u, `p${Date.now()}`, { called, say });
  return u;
}
// THE SAVES of this page made slow, or refused, at the one place each is asked for (`hold`: ms; `refuse`: how many times).
const slow = u => u.ev(async () => {
  const w = (window.probe = { hold: 0, refuse: 0, sent: [] });
  const over = (o, k, name) => {
    const real = o[k].bind(o);
    o[k] = async (...a) => {
      const no = w.refuse > 0 && w.refuse--;
      w.sent.push(name);
      await new Promise(f => setTimeout(f, w.hold));
      if (no) throw new Error("the node refused it");
      return real(...a);
    };
  };
  const items = await app.require("items"), river = await app.require("river");
  const done = new WeakSet();
  const roomed = (o, k) => {
    const real = o[k].bind(o);
    o[k] = async (...a) => {
      const r = await real(...a);
      if (r?.post && !done.has(r)) done.add(r), over(r, "post", k);
      return r;
    };
  };
  roomed(items, "room"), roomed(river, "talk"), over(items, "comment", "comment");
});
const set = (u, o) => u.ev(x => void Object.assign(window.probe, x), o);

// One place: `box` where one types, `one` a message in it, `lines` those with these words.
async function place(u, name, { box, one, other = null }) {
  // (An app in a frame of its own, as Board: the frame that has the box.)
  const f = await until(`${name}: where one types`, async () => { for (const x of u.p.frames()) if (await x.locator(box).count().catch(() => 0)) return x; }, 90000);
  const ed = f.locator(box).first();
  await ed.waitFor({ timeout: 90000 });
  await until(`${name}: may write`, () => ed.getAttribute("contenteditable").then(x => x === "true"), 90000);
  const type = async (t, enter = true) => (await ed.click(), await u.p.keyboard.type(t), enter && (await send()));
  const send = () => (one.includes(".c") && name === "comments" ? f.locator(".cm-top button.go").click() : u.p.keyboard.press("Enter"));
  const typed = () => ed.innerText().then(t => t.trim());
  const lines = t => f.locator(one, { hasText: t });
  const state = t => lines(t).locator(".cw-unsent").first().innerText({ timeout: 1500 }).catch(() => null);
  const gone = (t, ms = 60000) => until(`${name}: "${t}" saved`, async () => (await lines(t).count()) === 1 && !(await lines(t).locator(".cw-unsent").count()), ms).then(() => true, () => false);

  await set(u, { hold: 5000, refuse: 0 });
  await type(`first ${name}`);
  await u.p.waitForTimeout(300);
  check(`${name}: the box is empty at once`, (await typed()) === "", await typed());
  check(`${name}: it stands in the list as sending`, /^Sending/.test(await state(`first ${name}`)), await state(`first ${name}`));
  await type(`second ${name}`);
  await u.p.waitForTimeout(200);
  check(`${name}: the next is its own message`, (await lines(`second ${name}`).count()) === 1 && !(await lines(`second ${name}`).innerText()).includes("first"), await lines(`second ${name}`).allInnerTexts());
  await type("half a thought", false);
  await u.shot(`${name}-sending`);
  check(`${name}: both saved, each once`, (await gone(`first ${name}`)) && (await gone(`second ${name}`)), [await lines("first").allInnerTexts(), await lines("second").allInnerTexts()]);
  check(`${name}: what was being typed is untouched`, (await typed()) === "half a thought", await typed());
  await u.p.keyboard.press("ControlOrMeta+A");
  await u.p.keyboard.press("Backspace");

  await set(u, { hold: 1500, refuse: 1 });
  await type(`refused ${name}`);
  await type("typing on", false);
  await until(`${name}: said`, async () => /^Not sent/.test(await state(`refused ${name}`)), 20000).then(() => check(`${name}: a refused one says so where it stands`, true), async () => check(`${name}: a refused one says so`, false, await state(`refused ${name}`)));
  await u.shot(`${name}-refused`);
  if (other) {
    await other.leave();
    await other.back();
    await until(`${name}: held`, async () => /^Not sent/.test(await state(`refused ${name}`)), 30000).then(() => check(`${name}: still there after leaving and coming back`, true), async () => check(`${name}: still there after leaving`, false, await lines("refused").allInnerTexts()));
  }
  const before = other ? "" : "typing on";
  await lines(`refused ${name}`).locator('.cw-unsent button:text-is("Send again")').click();
  check(`${name}: sent again, once`, await gone(`refused ${name}`), await lines("refused").allInnerTexts());
  check(`${name}: the box as it was`, (await typed()) === before, await typed());
  if (before) await u.p.keyboard.press("ControlOrMeta+A"), await u.p.keyboard.press("Backspace");

  await set(u, { hold: 200, refuse: 1 });
  await type(`thrown ${name}`);
  await lines(`thrown ${name}`).locator('.cw-unsent button:text-is("Discard")').click({ timeout: 20000 });
  await u.p.waitForTimeout(400);
  check(`${name}: discarded`, (await lines(`thrown ${name}`).count()) === 0);
  await set(u, { hold: 0, refuse: 0 });
  return f;
}
const ROOM = { box: ".cw-room .compose .rich", one: ".cw-room .msg" };
const step = async (name, f) => {
  if (ONLY && !ONLY.split(",").includes(name)) return;
  try {
    await f();
  } catch (e) {
    check(name, false, e.message);
    await u.shot(`fail-${name}`);
  }
};

const v = await open(B, "#/chat", "Bea");
const other = await v.ev(async () => await (await app.require("space")).me());
const u = await open(A, "#/chat", "Ann");
await slow(u);

await step("space", async () => {
  const sid = await u.ev(async () => (await (await app.require("space")).create("server", "Unsent")).id);
  await u.go(`#/s/${sid}/chat`);
  const at = await until("the channel", () => u.f.locator(".cw-room .compose .rich").count().then(n => n && u.ev(() => location.hash)), 90000);
  await place(u, "space", { ...ROOM, other: { leave: () => u.go("#/chat"), back: () => u.go(at) } });
});
await step("direct", async () => {
  const id = await u.ev(async did => (await (await app.require("conversation")).direct(did)).id, other);
  await u.go(`#/chat/${id}`);
  await place(u, "direct", ROOM);
  await v.load("#/chat");
  await v.go(`#/chat/${id}`);
  const n = async t => v.f.locator(".cw-room .msg", { hasText: t }).count();
  await until("the other has them", async () => (await n("refused direct")) === 1, 120000).then(() => 0, () => 0);
  check("direct: the other has each once", (await n("first direct")) === 1 && (await n("second direct")) === 1 && (await n("refused direct")) === 1 && (await n("thrown")) === 0, await v.f.locator(".cw-room").innerText({ timeout: 3000 }).catch(() => "no room"));
});
await step("river", async () => {
  if (!process.env.INVITE) return say("river: not run (INVITE: a room's invite)");
  const owner = await u.ev(async code => (await app.require("river")).join(code, "Ann Lee"), process.env.INVITE);
  await u.go(`#/chat/river/${String(owner).slice(0, 16)}`);
  await place(u, "river", ROOM);
});
await step("comments", async () => {
  await u.go(await u.ev(async () => { const i = await app.require("items"); return i.pageOf(await i.submit({ title: "To comment on", body: "x", kind: "post", audience: "public" }), "post"); }));
  const f = await place(u, "comments", { box: ".cw-cm .cm-top .rich", one: ".cw-cm .c" });
  // A REPLY, slow, and another being written meanwhile.
  await set(u, { hold: 4000 });
  const c = f.locator(".cw-cm .c", { hasText: "first comments" }).first(), d = f.locator(".cw-cm .c", { hasText: "second comments" }).first();
  const reply = async (x, t) => (await x.locator('.acts button:text-is("Reply")').first().click(), await x.locator(".reply .rich").click(), await u.p.keyboard.type(t));
  await reply(c, "a slow reply");
  await c.locator(".reply button.go").click();
  check("reply: stands under its comment", await until("under", () => c.locator(".c .cw-unsent").count(), 3000).then(() => true, () => false));
  await reply(d, "another being written");
  await u.shot("reply-sending");
  await until("saved", async () => !(await c.locator(".cw-unsent").count()), 60000).catch(() => 0);
  await u.p.waitForTimeout(2500);
  check("reply: saved, there once, no line under it", (await f.locator(".cw-cm .c .c", { hasText: "a slow reply" }).count()) === 1 && !(await f.locator(".cw-cm .cw-unsent").count()), await f.locator(".cw-cm").innerText());
  check("reply: the other is still being written", (await d.locator(".reply .rich").innerText({ timeout: 2000 }).catch(() => null))?.trim() === "another being written");
});
console.log(bad ? `RESULT FAIL (${bad})` : "RESULT PASS");
await browser.close();
process.exit(bad ? 1 : 0);
