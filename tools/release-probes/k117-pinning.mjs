// PINNING BY DRAGGING (`pin-drag`; owner 12-25), one node, one account: an app dropped on the bar is pinned and one
// dragged off it is not, by mouse and by a held finger; a click, a tap and a swipe do what they did; the keyboard, the
// right click and a hold let go in place reach the same in words; the same in Note, with its Pinned out of sight too.
//   node k117-pinning.mjs <fresh> [port]        (SHOTS=<dir>: pictures of each step)
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register, loginForm } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh, port = "17692"] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
let failed = 0;
const check = (what, ok, d) => (ok || failed++, say(ok ? "ok    " : "FAILED", what, ok || d === undefined ? "" : JSON.stringify(d).slice(0, 400)));
const errors = [];
async function open(opts, label) {
  const p = await b.newPage({ deviceScaleFactor: 2, ...opts });
  await traced(p, label, TRACE);
  p.on("pageerror", e => errors.push(`${label}: ${e.message}`));
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  const u = { p, f: p.frameLocator("#app"), ev: (g, a) => fr().evaluate(g, a), hash: h => fr().evaluate(h => void (location.hash = h), h) };
  u.go = async h => {
    await p.goto("about:blank");
    await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${Date.now()}${h}`);
    await pageReady(p);
  };
  u.shot = n => (process.env.SHOTS ? p.screenshot({ path: `${process.env.SHOTS}/${n}.png` }) : null);
  u.at = () => u.ev(() => location.hash);
  // An app in the app browser (12-28: Home lists none), opened for it; and the browser closed again, off the bar.
  u.app = async n => {
    if (!(await u.f.locator(".cw-viewer").count())) await u.f.locator(".cw-dock button.browser").click();
    return u.f.locator(".cw-viewer .all .tile").filter({ hasText: new RegExp(`^${n}`) }).first();
  };
  u.shut = async () => ((await u.f.locator(".cw-viewer").count()) && (await u.f.locator(".cw-viewer .shut").click()), p.waitForTimeout(200));
  u.pins = () => u.f.locator(".cw-dock .pins > a").evaluateAll(xs => xs.map(x => x.getAttribute("aria-label")));
  u.saved = () => u.ev(async () => (await (await app.require("edge")).pins()).refs("app:").sort());
  u.settle = (name, want) => until(name, async () => JSON.stringify(await u.saved()) === JSON.stringify(want), 20000).then(() => check(`saved: ${name}`, true), async () => check(`saved: ${name}`, false, await u.saved()));
  return u;
}
const mid = async l => {
  await l.scrollIntoViewIfNeeded().catch(() => null); // (an app lower in the browser than the window: 12-30, Drive, once Utilities had two more)
  // (A thing drawn again just then has no box: asked until it is there — 12-26, Home drawn again after a pin was saved.)
  let r = null;
  for (const end = Date.now() + 10000; !(r = await l.boundingBox()) && Date.now() < end; ) await new Promise(f => setTimeout(f, 50));
  return [r.x + r.width / 2, r.y + Math.min(r.height / 2, 40)];
};
const mouse = u => ({
  down: (x, y) => u.p.mouse.move(x, y).then(() => u.p.mouse.down()),
  move: (x, y) => u.p.mouse.move(x, y, { steps: 12 }),
  up: () => u.p.mouse.up(),
});
const finger = async u => {
  const c = await u.p.context().newCDPSession(u.p);
  let last;
  const send = (type, pts) => c.send("Input.dispatchTouchEvent", { type, touchPoints: pts });
  return {
    down: (x, y) => ((last = [x, y]), send("touchStart", [{ x, y }])),
    move: async (x, y) => {
      const [a, b0] = last;
      for (let i = 1; i <= 12; i++) await send("touchMove", [{ x: a + ((x - a) * i) / 12, y: b0 + ((y - b0) * i) / 12 }]), await u.p.waitForTimeout(16);
      last = [x, y];
    },
    up: () => send("touchEnd", []),
  };
};
// From one thing to a point, a picture taken while it is held there.
async function drag(u, hand, from, to, { hold = 0, shot = null, cancel = false, inApp = false } = {}) {
  await hand.down(...from);
  if (hold) await u.p.waitForTimeout(hold);
  await hand.move(...to);
  await u.p.waitForTimeout(150);
  const during = await (inApp ? u.f.frameLocator("iframe").first() : u.f).locator("html").evaluate(x => ({ held: x.classList.contains("cw-pinning"), label: x.querySelector(".cw-pin-ghost b")?.textContent ?? null, bar: !!x.querySelector(".cw-pin-bar") }));
  if (shot) await u.shot(shot);
  if (cancel) await u.p.keyboard.press("Escape");
  await hand.up();
  await u.p.waitForTimeout(200);
  return during;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

try {
  // A COMPUTER.
  const u = await open({ viewport: { width: 1280, height: 900 } }, "computer");
  await u.go("#/settings");
  // (Logged in there from an earlier run: out first — the login is the node's.)
  if (await u.ev(async () => !!(await (await app.require("auth")).check.strict()))) {
    await u.f.getByRole("button", { name: "Log out", exact: true }).first().click();
    await until("logged out", () => u.ev(async () => !(await (await app.require("auth")).check.strict())), 60000);
    await u.go("#/settings");
  }
  const me = await register(u, `${fresh}1`, { say });
  await u.go("#/");
  await u.f.locator(".cw-dock .pins.none").waitFor({ state: "attached", timeout: 60000 }); // (an empty place shows only while something is dragged: 40fa1eb6)
  await (await u.app("Wiki")).waitFor();
  await u.p.waitForTimeout(1500);
  check("no pin icon, no Pinned section on Home", (await u.f.locator(".cw-pin").count()) === 0 && !/Pinned/.test(await u.f.locator(".cw-board").innerText()));
  check("the browser says how", /Drag an app to the bar/.test(await u.f.locator(".cw-viewer .how").innerText()));
  await u.shot("computer-1-nothing-pinned");
  const m = mouse(u);
  const bar = async () => mid(u.f.locator(".cw-dock-bar"));
  let d = await drag(u, m, await mid(await u.app("Chat")), await bar(), { shot: "computer-2-dragging" });
  check("held over the bar it says Pin", d.held && d.label === "Pin", d);
  check("dropped on the bar: pinned at once, no app opened", same(await u.pins(), ["Chat"]) && ["", "#/"].includes(await u.at()), [await u.pins(), await u.at()]);
  await u.settle("Chat", ["app:/chat"]);
  await drag(u, m, await mid(await u.app("Note")), await bar());
  await drag(u, m, await mid(await u.app("Drive")), await bar());
  await u.settle("Chat, Drive, Note", ["app:/chat", "app:/drive", "app:/note"]);
  await u.p.mouse.move(640, 450);
  await u.shot("computer-3-pinned");
  d = await drag(u, m, await mid(await u.app("Mail")), [900, 200]);
  check("dropped on Home: placed there, not pinned", d.label === "Place here" && (await u.pins()).length === 3 && (await u.f.locator(".cw-on-home").innerText()).startsWith("Mail"), [d, await u.pins()]);
  await drag(u, m, await mid(await u.app("Mail")), await bar(), { cancel: true });
  check("Escape: nothing", (await u.pins()).length === 3, await u.pins());
  await u.shut();
  const pinned = n => u.f.locator(`.cw-dock .pins > a[aria-label="${n}"]`);
  const [nx, ny] = await mid(pinned("Note"));
  await drag(u, m, [nx, ny], [nx + 120, ny]);
  check("moved along the bar: stays, nothing opened", (await u.pins()).length === 3 && ["", "#/"].includes(await u.at()), [await u.pins(), await u.at()]);
  d = await drag(u, m, await mid(pinned("Drive")), [700, 500], { shot: "computer-4-off-the-bar" });
  check("dragged off the bar: unpinned", d.label === "Unpin" && same(await u.pins(), ["Chat", "Note"]), [d, await u.pins()]);
  await u.settle("Chat, Note", ["app:/chat", "app:/note"]);
  // Without dragging.
  await (await u.app("Mail")).locator("a").focus();
  await u.p.keyboard.press("Tab");
  await u.p.waitForTimeout(100);
  const focus = () => u.ev(() => document.activeElement?.getAttribute("aria-label"));
  check("Tab from an app: its Pin button", (await focus()) === "Pin Mail" && (await (await u.app("Mail")).locator(".cw-pin-key").first().evaluate(x => getComputedStyle(x).opacity)) === "1", await focus());
  await u.shot("computer-5-keyboard");
  await u.p.keyboard.press("Enter");
  await u.p.waitForTimeout(300);
  check("Enter: pinned, the focus kept", (await u.pins()).includes("Mail") && (await focus()) === "Unpin Mail", [await u.pins(), await focus()]);
  await u.settle("Chat, Mail, Note", ["app:/chat", "app:/mail", "app:/note"]);
  await u.p.waitForTimeout(300);
  check("…still kept once saved", (await focus()) === "Unpin Mail", await focus());
  await u.p.keyboard.press("Enter");
  await u.settle("Chat, Note again", ["app:/chat", "app:/note"]);
  await (await u.app("Mail")).click({ button: "right" });
  await u.p.waitForTimeout(100);
  await (await u.app("Mail")).locator(".cw-pin-key").first().click();
  check("right click, Pin", (await u.pins()).includes("Mail") && ["", "#/"].includes(await u.at()), [await u.pins(), await u.at()]);
  await (await u.app("Mail")).click({ button: "right" });
  await u.p.waitForTimeout(100);
  await (await u.app("Mail")).locator(".cw-pin-key").first().click();
  await u.settle("Mail out again", ["app:/chat", "app:/note"]);
  // A click still opens; the opened app, not pinned, is nudged along the bar.
  await (await u.app("Wiki")).locator("a").click();
  await until("Wiki open", async () => (await u.at()).includes("/wiki"), 20000);
  const recent = u.f.locator('.cw-dock > a[aria-label="Wiki"]');
  await recent.waitFor();
  const [rx, ry] = await mid(recent);
  await drag(u, m, [rx, ry], [rx + 14, ry]);
  check("an open app nudged on the bar: not pinned", (await u.pins()).length === 2, await u.pins());
  await drag(u, m, [rx, ry], await mid(pinned("Note")));
  check("…dropped among the pinned: pinned", (await u.pins()).includes("Wiki"), await u.pins());
  await u.settle("Chat, Note, Wiki", ["app:/chat", "app:/note", "app:/wiki"]);
  await u.go("#/");
  await u.f.locator(".cw-dock .pins > a").first().waitFor({ timeout: 60000 });
  check("after a reload: the same", (await u.pins()).length === 3, await u.pins());

  // NOTE.
  await u.go("#/note");
  const nf = () => u.f.frameLocator("iframe").first();
  await nf().locator(".composer").waitFor({ timeout: 60000 });
  await u.ev(async () => {
    const items = await app.require("items");
    const say = ["Groceries|Rice, eggs, coffee, limes", "Book list|The Dispossessed", "Trip|Trains leave at 9:40 from platform 3", "Ideas|A shelf by the window", "Recipe|Two cups of flour, one of sugar, a pinch of salt", "Call|Ask about the boiler", "Garden|Water the basil in the morning", "Gift|A good pen", "Measurements|Desk 140 by 70", "Films|Paris, Texas", "Running|Five kilometres on Tuesday", "Wifi|Under the router"];
    for (const x of say) await items.submit({ kind: "note", audience: "private", title: x.split("|")[0], body: x.split("|")[1], meta: { color: null, archived: false } });
  }).catch(e => say("notes by items.submit:", e.message));
  await until("the notes shown", async () => (await nf().locator(".cw-note").count()) >= 12, 120000);
  const card = n => nf().locator(".cards.others .cw-note").filter({ hasText: n }).first();
  await u.p.waitForTimeout(800);
  await u.shot("note-1-nothing-pinned");
  check("Note: no pin icon", (await nf().locator(".cw-pin").count()) === 0);
  d = await drag(u, m, await mid(card("Groceries")), await mid(nf().locator(".pinned-section")));
  const kept = () => nf().locator(".cards.pinned .cw-note").count();
  await until("the note pinned", async () => (await kept()) === 1, 15000).then(() => check("Note: dropped on Pinned: pinned", true), async () => check("Note: dropped on Pinned: pinned", false, await kept()));
  await u.p.waitForTimeout(1500);
  check("Note: its editor not opened", !(await nf().locator("dialog.editor[open]").count()));
  await u.shot("note-2-pinned");
  await drag(u, m, await mid(nf().locator(".cards.pinned .cw-note").first()), [900, 700]);
  await until("the note unpinned", async () => (await kept()) === 0, 15000).then(() => check("Note: dragged out: unpinned", true), async () => check("Note: dragged out: unpinned", false, await kept()));
  await card("Groceries").click();
  await u.p.waitForTimeout(400);
  check("Note: a click opens it", (await nf().locator("dialog.editor[open]").count()) === 1);
  await nf().locator("dialog.editor .done").click();
  await u.p.close();

  // A PHONE, its finger.
  const v = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, "phone");
  await v.go("#/");
  await v.f.locator(".cw-dock .pins > a").first().waitFor({ timeout: 60000 });
  await (await v.app("Wiki")).waitFor();
  await v.p.waitForTimeout(1200);
  const t = await finger(v);
  const vbar = async () => mid(v.f.locator(".cw-dock-bar"));
  const top = () => v.ev(() => [...document.querySelectorAll("#app *, .cw-viewer")].reduce((n, x) => Math.max(n, x.scrollTop), 0));
  const start = await mid(await v.app("Book"));
  await drag(v, t, start, [start[0], start[1] - 180]);
  check("a swipe scrolls, and holds nothing", (await top()) > 60 && (await v.pins()).length === 3, [await top(), await v.pins()]);
  await v.p.waitForTimeout(600);
  await v.ev(() => [...document.querySelectorAll("#app *, .cw-viewer")].forEach(x => x.scrollTop && (x.scrollTop = 0)));
  d = await drag(v, t, await mid(await v.app("Audio")), await vbar(), { hold: 600, shot: "phone-1-dragging" });
  check("held, then dropped on the bar: pinned, not opened", d.label === "Pin" && (await v.pins()).includes("Audio") && ["", "#/"].includes(await v.at()), [d, await v.pins(), await v.at()]);
  check("…the page stood still meanwhile", (await top()) === 0, await top());
  await v.settle("Audio too", ["app:/audio", "app:/chat", "app:/note", "app:/wiki"]);
  await v.p.waitForTimeout(400);
  await v.shot("phone-2-pinned");
  await v.shut();
  d = await drag(v, t, await mid(v.f.locator('.cw-dock .pins > a[aria-label="Audio"]')), [200, 420], { hold: 600, shot: "phone-3-off-the-bar" });
  check("held, dragged off the bar: unpinned", d.label === "Unpin" && !(await v.pins()).includes("Audio"), [d, await v.pins()]);
  await v.settle("Audio out", ["app:/chat", "app:/note", "app:/wiki"]);
  const [mx, my] = await mid(await v.app("Mail"));
  await t.down(mx, my);
  await v.p.waitForTimeout(600);
  await t.up();
  await v.p.waitForTimeout(300);
  await v.shot("phone-4-held-in-place");
  check("held and let go in place: the Pin button, nothing opened", (await v.ev(() => document.activeElement?.getAttribute("aria-label"))) === "Pin Mail" && ["", "#/"].includes(await v.at()), await v.at());
  await (await v.app("Mail")).locator(".cw-pin-key").first().tap();
  check("…pressed: pinned", (await v.pins()).includes("Mail"), await v.pins());
  await v.settle("Mail too", ["app:/chat", "app:/mail", "app:/note", "app:/wiki"]);
  await (await v.app("Book")).locator("a").tap();
  await until("Book open", async () => (await v.at()).includes("/book"), 20000).then(() => check("a tap opens", true), async () => check("a tap opens", false, await v.at()));
  // Note on a phone, scrolled down: Pinned is out of sight, a place to drop comes to where one is.
  await v.go("#/note");
  const vf = () => v.f.frameLocator("iframe").first();
  await until("the notes shown", async () => (await vf().locator(".cw-note").count()) >= 12, 120000);
  await v.p.setViewportSize({ width: 390, height: 520 });
  await v.p.waitForTimeout(800);
  const one = vf().locator(".cards.others .cw-note").filter({ hasText: "Groceries" }).first();
  await one.evaluate(x => x.scrollIntoView({ block: "center" }));
  await v.p.waitForTimeout(500);
  const from = await mid(one);
  d = await drag(v, t, from, [195, 110], { hold: 600, shot: "phone-5-note", inApp: true });
  check("Note, scrolled: a place to drop in sight", d.label === "Pin" && d.bar, d);
  await until("pinned", async () => (await vf().locator(".cards.pinned .cw-note").count()) === 1, 15000).then(() => check("…dropped there: pinned", true), async () => check("…dropped there: pinned", false));
  // LOGGED OUT and in again: the bar has the account's pins, then too.
  await v.p.setViewportSize({ width: 390, height: 844 });
  await v.ev(async () => void (await (await app.require("auth")).logout()));
  await v.p.waitForTimeout(3000);
  await v.go("#/settings");
  const login = await loginForm(v, `${fresh}1`, (preset, listed) => me ?? undefined, { ms: 60000, say });
  check("logged in again", !!login.did, login);
  await v.hash("#/");
  await until("its pins", async () => (await v.pins()).length === 4, 30000).then(() => check("…and its pins on the bar", true), async () => check("…and its pins on the bar", false, await v.pins()));
  await v.p.emulateMedia({ colorScheme: "dark" });
  await v.p.waitForTimeout(500);
  await drag(v, t, await mid(await v.app("Audio")), await vbar(), { hold: 600, shot: "phone-6-dark" });
} catch (e) {
  check(`the run: ${e.message}`, false, e.stack);
  for (const c of b.contexts()) for (const p of c.pages()) if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/error.png` }).catch(() => {});
}
check("no error on any page", !errors.length, errors);
console.log(failed ? `RESULT FAIL (${failed})` : "RESULT PASS");
await b.close();
process.exit(failed ? 1 : 0);
