// WHAT WAS PUBLISHED FROM ONE DRAFT (`site-versions`, `builder-publish`, `builder-versions`): to a new address, not pinned
// and not on Everyone by itself; as a permanent copy, which a visitor on the other node (17692) reads, and whose state the
// node takes changed neither under its own address nor under another's; to a second address, pinned and on Everyone; the pin
// moved to the permanent copy, the same entry with its comment; one address replaced, the others as they were; the copy's
// file saved, its exact bytes; one address taken down, another pinned for it; the draft deleted, the permanent copy still there.
//   node k172-site-versions.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME, args: process.env.SHOTS ? ["--force-device-scale-factor=2"] : [] });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : JSON.stringify(got)?.slice(0, 600)), ok || fails.push(what));
const pause = ms => new Promise(r => setTimeout(r, ms));
const NAME = `Shop ${fresh}`;
// (SHOTS=<folder>: pictures of it, as it goes.)
const shot = (pg, name) => process.env.SHOTS && pause(1500).then(() => pg.screenshot({ path: `${process.env.SHOTS}/${name}.png` }));
const base = port => `http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}`;
const open = async (port, name) => {
  const p = await (await b.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 })).newPage();
  await traced(p, name, TRACE);
  p.on("pageerror", e => check("no error on the page", false, e.message));
  p.on("console", m => /is not granted|not declared/.test(m.text()) && check("nothing refused to the app", false, m.text()));
  const go = async hash => (await p.goto("about:blank"), await p.goto(`${base(port)}#${hash}`), await pageReady(p));
  // (The frame `css` is in. A frame on its way out never answers: not waited for.)
  const within = (css, ms = 90000) => until(css, async () => { for (const f of p.frames()) if (await Promise.race([f.locator(css).count().catch(() => 0), pause(2000)])) return f; return null; }, ms, { every: 300 }).catch(async e => { say("on the page:", (await Promise.all(p.frames().map(f => Promise.race([f.evaluate(() => document.body.innerText.slice(-500)).catch(() => ""), pause(1500)])))).join(" || ").replace(/\n+/g, " | ")); await shot(p, "stuck"); throw e; });
  const page = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  return { p, go, within, page };
};
const A = await open(17691, "17691");
process.on("uncaughtException", async e => { say("stopped:", e.message.slice(0, 300)); await A.p.screenshot({ path: `${process.env.SHOTS ?? TRACE}/stopped.png` }).catch(() => null); process.exit(1); });
const V = await open(17692, "17692");
await A.go("/chat");
const me = await A.page().evaluate(async () => ((await (await app.require("auth")).check()) ? (await app.require("space")).me() : null)).catch(() => null);
if (!me) await register({ p: A.p, f: A.p.frameLocator("#app"), ev: (fn, arg) => A.page().evaluate(fn, arg) }, `${fresh}-Ann`, { say, called: "Ann" });

await A.go("/builder/new");
let a = await A.within("#site-name");
await A.p.getByText("Not now", { exact: true }).click({ timeout: 1500 }).catch(() => null);
await a.locator("#site-name").fill(NAME);
await a.locator(".starts button").nth(1).click();
a = await A.within(".bd .right h2", 180000);
const saved = () => until("saved", async () => /^(Saved.*|Published)$/.test(await a.locator(".kept").textContent()), 240000);
await saved();
const d = a.locator(".dlg");
const word = async text => {
  await a.locator(".tabs [data-tab=site]").click();
  await a.locator('.left [data-page="home"]').first().click();
  await a.locator(".canvas").locator("h1").first().dblclick();
  await A.p.keyboard.press("ControlOrMeta+A"), await A.p.keyboard.type(text), await A.p.keyboard.press("Escape"), await pause(400);
  await saved();
};
const ask = async (to, { name, pin, listed, shots } = {}) => {
  await a.locator("header [data-do=publish]").click();
  await d.locator("#listed").waitFor();
  const first = { to: await d.locator("[name=to]:checked").evaluate(x => x.closest("label").innerText), pin: await d.locator("#pin").isChecked(), listed: await d.locator("#listed").isChecked() };
  await d.locator(".choice", { hasText: to }).first().click();
  if (name) await d.locator("#vn").fill(name);
  if (to === "A permanent copy") {
    first.held = await d.locator("[data-do=publishnow]").isDisabled();
    if (shots) await d.locator(".weight b").waitFor(), await shot(A.p, shots);
    await d.locator("#sure").check();
  } else if (shots) await d.locator(".weight b").waitFor(), await shot(A.p, shots);
  if (pin !== undefined) await d.locator("#pin").setChecked(pin);
  if (listed !== undefined) await d.locator("#listed").setChecked(listed);
  first.pinNow = await d.locator("#pin").isChecked();
  await d.locator("[data-do=publishnow]").click();
  await d.locator("code, .bad").first().waitFor({ timeout: 180000 });
  const at = await d.locator("code").first().textContent({ timeout: 1000 }).catch(() => null);
  const said = await d.innerText();
  if (shots) await shot(A.p, `${shots}-done`);
  await d.locator("[data-do=close]").first().click();
  return { ...first, at, said };
};
const list = async () => { await a.locator(".tabs [data-tab=site]").click(); await a.locator("[data-do=versions]").click(); await d.locator(".ver").first().waitFor(); };
const rows = () => d.locator(".ver").evaluateAll(l => l.map(x => ({ name: x.querySelector(".vname").value, pinned: !!x.querySelector("b.badge"), at: x.querySelector("code").textContent, note: x.querySelector(".note").textContent })));
const ver = name => d.locator(".ver").filter({ has: a.locator(`.vname[value="${name}"]`) });
const back = () => d.locator(".ver").first().waitFor({ timeout: 120000 });
const mine = () => A.page().evaluate(async n => (await (await app.require("items")).feed({ yours: true }, { kinds: ["website"], sort: "new", window: "all" })).filter(x => x.title === n).map(x => ({ ref: x.ref, address: x.meta.address })), NAME);
const visit = async at => {
  const v = await (await b.newContext()).newPage();
  await v.goto(at.replace("17691", "17692")).catch(() => null);
  await pause(1500);
  const said = await v.frames().at(-1).evaluate(() => document.body.innerText).catch(() => "");
  await v.context().close();
  return said;
};
const reads = (at, text) => until(text, async () => (await visit(at)).includes(text), 120000, { every: 4000 }).catch(() => false);
const idOf = at => at.split("/web/")[1].replace("/", "");

// ── TO AN ADDRESS, THEN A PERMANENT COPY, THEN A SECOND ADDRESS ──
A.p.setDefaultTimeout(20000);
await word("First words");
const test = await ask("At an address of its own", { name: "Test", shots: "1-publish" });
check("a new one is neither pinned nor on Everyone by itself", !test.pin && !test.listed && !!test.at && !(await mine()).length, test);
const copy = await ask("A permanent copy", { name: "Opening day", shots: "2-permanent" });
check("a permanent copy waits for the person to say they understand", copy.held && !!copy.at && copy.at !== test.at, copy);
check("the address used last is chosen before", /Test/.test(copy.to), copy.to);
check("a visitor on the other node reads the copy", await reads(copy.at, "First words"));
await word("Second words");
const main = await ask("A new address", { name: "Main", listed: true });
check("on Everyone with none pinned: this one is pinned for it", main.pinNow && /Everyone page too/.test(main.said), main);
const [it] = await until("on Everyone", async () => ((l => l.length && l)(await mine())), 30000).catch(() => [{}]);
check("Everyone opens the second address", it.address === idOf(main.at), it);
check("the first address and the copy are as they were", (await reads(test.at, "First words")) && (await reads(copy.at, "First words")) && (await reads(main.at, "Second words")));

// ── THE COPY CAN'T BE CHANGED: asked of the node itself ──
const tried = await A.page().evaluate(async at => {
  const [node, F, X, wasm] = await Promise.all(["node", "site-file", "site-xz", "webapp-wasm"].map(n => app.require(n)));
  const { core, glue, ask, hex } = node;
  const id = glue.CraftworksCore.id_bytes(at);
  await node.read(id, "the copy");
  const was = core.held_state(hex(id));
  const hash = x => { const h = new glue.FileHasher(); h.update(x); return h.finish(); };
  const other = F.plain(X.xz(F.tar([{ name: "index.html", bytes: new TextEncoder().encode("<h1>Changed</h1>") }])));
  const put = async (params, state) => { const [address, frames] = core.frames_put_as(wasm, params, state); const said = await ask(Array.from(frames), x => (x.kind === "put" && x.key === address) || x.kind === "refused", "a probe's put", 20000).catch(e => ({ kind: e.message })); return { address, kind: said.kind, said: said.said }; };
  return { same: await put(hash(was), was), changed: await put(hash(was), other), short: await put(hash(other).slice(0, 31), other), long: await put(new Uint8Array([...hash(other), 0]), other), own: await put(hash(other), other) };
}, idOf(copy.at));
check("the same bytes are taken again, at the same address", tried.same.kind === "put" && tried.same.address === idOf(copy.at), tried.same);
check("other content is refused at that address", tried.changed.address === idOf(copy.at) && tried.changed.kind !== "put", tried.changed);
check("wrong parameters are refused", tried.short.kind !== "put", tried.short);
say("one byte more of parameters:", tried.long.kind, tried.long.said ?? "", "· own hash:", tried.own.kind);
check("the copy is still as it was", await reads(copy.at, "First words"));

// ── THE LIST: a name, the pin moved (a comment stays), the file ──
await A.page().evaluate(async r => (await app.require("items")).comment(r, null, "A comment to keep"), it.ref);
await list();
check("the pinned one is first, the others newest first", (l => l.length === 3 && l[0].name === "Main" && l[0].pinned && l[1].name === "Opening day" && l[2].name === "Test")(await rows()), await rows());
await shot(A.p, "3-list");
await ver("Opening day").locator(".vname").fill("The opening"), await A.p.keyboard.press("Tab"), await pause(1500);
await d.locator("[data-do=close]").first().click(), await list();
check("a name changed", (await rows()).some(r => r.name === "The opening"), await rows());
await ver("The opening").locator("[data-ver^=pin]").click(), await back();
check("the pin moved", (l => l[0].name === "The opening" && l[0].pinned && l.filter(x => x.pinned).length === 1)(await rows()), await rows());
const [moved] = await mine();
const kept = await A.page().evaluate(async r => JSON.stringify(await (await app.require("items")).thread(r)), it.ref).catch(() => null);
check("Everyone opens the copy now, the same entry", moved?.ref === it.ref && moved.address === idOf(copy.at), { moved, it });
check("…with its comment", String(kept).includes("A comment to keep"), kept);
const [file] = await Promise.all([A.p.waitForEvent("download", { timeout: 60000 }), ver("The opening").locator("[data-ver^=file]").click()]).catch(e => [say(e.message), null][1] ?? [null]);
const got = file && (await import("node:fs")).readFileSync(await file.path());
const same = got && (await A.page().evaluate(async ([at, b64]) => {
  const [node, wasm] = await Promise.all(["node", "webapp-wasm"].map(n => app.require(n)));
  const state = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const h = new node.glue.FileHasher(); h.update(state);
  return node.core.frames_put_as(wasm, h.finish(), state)[0] === at;
}, [idOf(copy.at), got.toString("base64")]));
check("its file is the copy, byte for byte: it gives the same address", same === true, file?.suggestedFilename());
await d.locator("[data-do=close]").first().click();

// ── ONE REPLACED, ONE TAKEN DOWN ──
await word("Third words");
const again = await ask("Test");
check("published again at the first address", again.at === test.at && (await reads(test.at, "Third words")), again);
check("…and only there", (await reads(main.at, "Second words")) && (await reads(copy.at, "First words")));
check("…Everyone still opens the pinned one", (await mine())[0]?.address === idOf(copy.at), await mine());
await list();
await ver("Main").locator("[data-ver^=pin]").click(), await back();
await ver("Main").locator("[data-ver^=down]").click();
await shot(A.p, "4-take-down");
await d.locator("#next").selectOption({ label: "Test" });
await d.locator("[data-ver^=downnow]").click(), await back();
check("taken down: another is pinned", (l => l.length === 2 && l[0].name === "Test" && l[0].pinned)(await rows()), await rows());
check("its address says so", await reads(main.at, "taken down by its owner"));
check("Everyone opens the one pinned instead", (l => l[0]?.ref === it.ref && l[0].address === idOf(test.at))(await mine()), await mine());
await d.locator("[data-do=close]").first().click();

// ── THE DRAFT DELETED ──
await A.go("/builder");
const w = await A.within(".site a");
const row = w.locator(".site", { hasText: NAME });
await row.getByText("Delete", { exact: true }).click();
check("it says that the permanent copy stays", /Its permanent copy stays on Freenet/.test(await w.locator(".cw-ask").innerText()), await w.locator(".cw-ask").innerText());
await shot(A.p, "5-delete");
await w.locator(".cw-ask button[type=submit]").click();
check("gone from Everyone", await until("gone", async () => !(await mine()).length, 60000).catch(() => false));
check("the other address is taken down, the copy is there", (await reads(test.at, "taken down by its owner")) && (await reads(copy.at, "First words")));
// (Its rows go last, after its addresses are taken down: waited for. Then once more, 20 s on: nothing puts one back.)
const count = () => A.page().evaluate(async n => { const t = await (await app.require("storage")).table("sites"); return (await t.rows()).filter(r => r.value?.includes(n)).length; }, NAME);
check("nothing of it is left in the account", await until("its rows gone", async () => !(await count()), 30000).then(() => true, () => false));
await pause(20000);
const left = await count();
check("…and nothing puts it back", left === 0, left);
await b.close();
say("RESULT", fails.length ? `FAIL ${fails.length}: ${fails.join("; ")}` : "PASS");
process.exit(fails.length ? 1 : 0);
