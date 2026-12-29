// KEEP EVERYTHING NOW (12-29): the Storage page's button, on a page that opened nothing else. A document no page has open,
// written without a copy (as before there were copies), and a private conversation's messages are kept and COPIED, piece by
// piece; the page says how many pieces are; and where not all fits, the largest table gives way whole and is named, with the
// small ones copied still. NEGATIVE CONTROL: a tree before it — the document and the messages have no copy after the button.
//   node k165-keep-everything.mjs <fresh>          (SHOTS=<dir>: pictures)
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
import { SITE, traced, traceDir, pageReady, register, until } from "./trace.mjs";
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : String(JSON.stringify(got)).slice(0, 700)), ok || fails.push(what));
const PIN = "734912";
async function person(port, name) {
  const context = await b.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 });
  const open = async hash => {
    const p = await context.newPage();
    await traced(p, `${port}-${Date.now() % 1e6}`, TRACE);
    p.on("pageerror", e => check("no error on the page", false, e.message));
    await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
    await pageReady(p);
    const page = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
    return { p, f: p.frameLocator("#app"), ev: (fn, arg) => page().evaluate(fn, arg) };
  };
  const u = await open("#/settings");
  await register(u, PIN, { called: name, say });
  return { open, u };
}
// The pieces of the table whose head is `id`, as this device has them copied.
const copied = (u, id) => u.ev(async id => {
  const [copies, { core, ask, bytes, hex, glue }] = await Promise.all(["copies", "node"].map(m => app.require(m)));
  for (const c of ["tail", "sealed", "block"]) core[`set_${c}_code`](await app.require(`${c}-wasm`));
  const [key] = new TextDecoder().decode(await app.require("copies-build")).split("\n");
  await copies.look().catch(() => copies.look()); // (0.2.160 can lose an answer)
  const out = [];
  for (let after; ; ) {
    const [n, frames] = core.frames_copies_back(key, bytes(id), after);
    const a = (await ask(frames, s => s.kind === "identity" && s.answers.some(x => x.id === n), "copies", 60000)).answers.find(x => x.id === n).answer;
    for (const p of a.puts ?? []) out.push(hex(glue.CraftworksCore.id_bytes(core.frames_copy(p.code, p.params, p.state)[0])));
    if (!a.next) return out;
    after = a.next;
  }
}, id);
const whole = (made, has) => made.ids.length > 0 && made.ids.every(i => has.includes(i));
try {
  const [A, B] = [await person(17691, "Ann"), await person(17692, "Ben")];
  const ben = await B.u.ev(async () => (await (await app.require("space")).account()).id);
  await until("Ben's card, with an inbox", () => A.u.ev(async ben => !!(await (await app.require("directory")).card(ben, { fresh: true }))?.inbox, ben), 120000);
  // Three tables of rows that fill a tree: a document's, a large one's, and the conversation's messages.
  const made = await A.u.ev(async ben => {
    const [storage, conversation, node, copies] = await Promise.all(["storage", "conversation", "node", "copies"].map(m => app.require(m)));
    const sp = await conversation.direct(ben);
    const out = {};
    for (const [k, name, at, rows] of [["doc", "doc-k165", null, 60], ["big", "doc-k165-long", null, 900], ["talk", sp.messages, sp, 60]]) {
      const t = await storage.table(name, at);
      await t.settled;
      for (let i = 0; i < rows; i += 30) await t.putRows(Array.from({ length: 30 }, (_, j) => [`k165-${String(i + j).padStart(4, "0")}`, JSON.stringify({ i: i + j, text: [...crypto.getRandomValues(new Uint8Array(400))].join("") })]));
      await t.flushOwn();
      const own = (await storage.own()).find(x => x.app === name);
      out[k] = { name, id: node.hex(own.id), ids: own.blocksNow() };
    }
    // (As if written before anything was copied: what the page handed as it flushed, let go of.)
    await new Promise(r => setTimeout(r, 4000));
    await copies.letGo(Object.values(out).map(t => `t/${t.id}`));
    return out;
  }, ben);
  for (const k in made) say(k, made[k].name, `${made[k].ids.length} pieces`);
  await A.u.p.close();
  const u = await A.open("#/settings/storage");
  const button = u.f.locator(".keep-now"), said = u.f.locator(".kept-said");
  await until("the Storage page", () => button.isVisible(), 60000);
  const opened = await u.ev(async names => (await (await app.require("storage")).own()).map(t => t.app).filter(a => names.includes(a)), Object.values(made).map(t => t.name));
  check("no page has them open", !opened.length, opened);
  for (const k in made) check(`control: ${k} is not copied before`, !whole(made[k], await copied(u, made[k].id)));
  const press = async () => {
    const t0 = Date.now();
    await button.click();
    await until("the button's answer", async () => (await button.isEnabled()) && /^(Finished|Stopped)|^\d+ of \d+ kept/.test(await said.innerText()), 600000, { every: 1000, said: () => said.innerText() }).catch(async e => say("STUCK:", e.message, await said.innerText()));
    say(`after ${Math.round((Date.now() - t0) / 1000)} s:`, await said.innerText());
    return said.innerText();
  };
  const first = await press();
  say("records:", JSON.stringify(await u.ev(async () => (await (await app.require("keep")).status()).map(r => [r.name, r.tree, r.blocks, !!r.copied, r.room, r.onNode]))));
  // (The tree as it is by now: a page tidies what it wrote.)
  const now = await u.ev(async ids => {
    const hex = (await app.require("node")).hex;
    return Object.fromEntries((await (await app.require("storage")).own()).filter(t => ids.includes(hex(t.id))).map(t => [hex(t.id), t.blocksNow()]));
  }, Object.values(made).map(t => t.id));
  for (const k in made) {
    const has = await copied(u, made[k].id);
    const was = made[k].ids;
    made[k].ids = now[made[k].id] ?? [];
    check(`${k}: all its pieces are copied after the button`, whole(made[k], has), { pieces: made[k].ids.length, not: made[k].ids.filter(i => !has.includes(i)).length, "of those written": was.filter(i => !has.includes(i)).length });
  }
  const n = /([\d,]+) of ([\d,]+) pieces copied on this device\./.exec(first);
  check("the page says that every piece is copied", n && n[1] === n[2] && !/No room|Not copied|not kept/.test(first), first);
  say("copies:", JSON.stringify(await u.ev(async () => (await app.require("copies")).look())));
  await u.f.locator("summary").first().click();
  check("the details show the document, no longer another app's", await u.f.locator("tr", { hasText: "doc-k165" }).first().innerText().then(t => /whole/.test(t)), await u.f.locator("tbody").innerText().catch(() => ""));
  if (process.env.SHOTS) await u.p.screenshot({ path: `${process.env.SHOTS}/kept.png` });
  // NOT ALL FITS: the room this page counts with made smaller, so that the long document is one too many.
  await u.ev(async ({ long }) => {
    const copies = await app.require("copies");
    const { known } = await copies.look();
    copies.room = known - Math.floor(long / 2);
  }, { long: made.big.ids.length });
  const second = await press();
  check("the long document is named as without room", /No room for a copy of: [^.]*doc-k165-long/.test(second), second);
  check("…and it alone of the three", !/No room for a copy of: [^.]*(messages|doc-k165(,|\.))/.test(second), second);
  check("fewer copied than there are, in the page's own numbers", (m => m && m[1] !== m[2])(/([\d,]+) of ([\d,]+) pieces copied/.exec(second)), second);
  const long = await copied(u, made.big.id);
  check("none of its pieces takes room", !made.big.ids.some(i => long.includes(i)), long.length);
  for (const k of ["doc", "talk"]) check(`${k}: still copied whole`, whole(made[k], await copied(u, made[k].id)));
  check("its row says so", /no room for its copy/.test(await u.f.locator("tr", { hasText: "doc-k165-long" }).first().innerText()));
  if (process.env.SHOTS) await u.p.screenshot({ path: `${process.env.SHOTS}/no-room.png` });
  // ONE THAT FAILS IS TRIED AGAIN; one nothing moves of for a while: the page says that it still works; one piece without a
  // copy is named (12-29, live: another table left out each run, and "1,613 of 1,614 pieces" with nothing said of the one).
  await u.ev(async ({ doc, talk }) => {
    const [storage, copies, index, { hex }] = await Promise.all(["storage", "copies", "index", "node"].map(m => app.require(m)));
    copies.room = 4096;
    const own = await storage.own();
    const [d, t] = [doc, talk].map(id => own.find(x => hex(x.id) === id));
    const [dk, tk] = [d.keep, t.keep];
    d.keep = async () => ((d.keep = dk), Promise.reject(new Error("no answer from the node in 60 s")));
    t.keep = async how => ((t.keep = tk), await new Promise(r => setTimeout(r, 45000)), tk(how));
    const [look, has, inbox] = [copies.look, copies.has, await index.inboxId()];
    copies.look = async () => (c => c && { ...c, known: c.known + 1 })(await look());
    copies.has = async id => id !== inbox && has(id);
    window.__k165 = () => Object.assign(copies, { look, has });
  }, { doc: made.doc.id, talk: made.talk.id });
  const texts = new Set();
  const watch = setInterval(() => said.innerText().then(t => texts.add(t), () => {}), 500);
  const third = await press();
  clearInterval(watch);
  await u.ev(() => window.__k165());
  const some = re => [...texts].some(t => re.test(t));
  check("a table that failed is tried again, and kept", some(/Trying again, /) && !/not kept/.test(third), third);
  check("while nothing moves, it says that it still works", some(/Still working, but nothing new for \d0 s/), [...texts].slice(-12));
  check("the one piece without a copy is named", /Not copied: what your account is found by\./.test(third), third);
  // A SAVE WHILE ITS TABLE IS KEPT is not held up, and nothing of it is lost: every piece's looking-up made to take 8 s.
  const during = await u.ev(async () => {
    const [storage, blocks] = await Promise.all(["storage", "blocks"].map(m => app.require(m)));
    const probe = blocks.probe;
    blocks.probe = (...a) => new Promise(r => setTimeout(r, 8000)).then(() => probe(...a));
    const t = await storage.table("doc-k165");
    const own = (await storage.own()).find(x => x.app === "doc-k165");
    let done = false;
    const kept = own.keep().finally(() => (done = true));
    await new Promise(r => setTimeout(r, 500));
    const t0 = performance.now();
    for (let i = 0; i < 120; i += 30) await t.putRows(Array.from({ length: 30 }, (_, j) => [`new-${String(i + j).padStart(4, "0")}`, "x".repeat(900)]));
    await t.flushOwn();
    const out = { ms: Math.round(performance.now() - t0), before: !done };
    const { unmade, damaged } = await kept;
    blocks.probe = probe;
    return { ...out, unmade, damaged };
  });
  check("120 rows saved and filed while the table is being kept", during.before && !during.unmade && !during.damaged, during);
  // GONE TO ANOTHER PAGE AND BACK, then the page loaded again: it says how far it is, goes on, and says when it finished.
  await u.ev(async () => {
    const blocks = await app.require("blocks");
    const probe = blocks.probe;
    blocks.probe = (...a) => new Promise(r => setTimeout(r, 1500)).then(() => probe(...a));
  });
  await button.click();
  await until("it says how far it is", async () => /Keeping \d+ of/.test(await said.innerText()), 60000);
  await u.ev(() => void (location.hash = "#/settings/security"));
  await until("another page", async () => !(await button.isVisible()), 20000);
  await u.ev(() => void (location.hash = "#/settings/storage"));
  await until("back on Storage: how far it is", async () => (await button.isVisible()) && /(Keeping|Copying)/.test(await said.innerText()), 20000).then(() => check("back on Storage, it says how far it is", true), async e => check("back on Storage, it says how far it is", false, e.message));
  await u.p.close();
  const v = await A.open("#/settings/storage");
  const again = v.f.locator(".kept-said");
  await until("gone on with", async () => /going on/.test(await again.innerText()), 30000).then(() => check("loaded again, it says that it stopped and goes on", true), async e => check("loaded again, it says that it stopped and goes on", false, [e.message, await again.innerText().catch(() => "")]));
  await until("finished", async () => /^Finished/.test(await again.innerText()), 600000);
  const last = await again.innerText();
  check("…and when it finished, all of it", !/not kept|Not copied|No room/.test(last), last);
  const rows = await v.ev(async () => { const t = await (await app.require("storage")).table("doc-k165"); await t.settled; return t.rows().length; });
  check("every row saved meanwhile is there", rows === 180, rows);
} catch (e) {
  check("ran to its end", false, e.message);
}
await b.close();
say(fails.length ? `RESULT FAIL ${fails.length}: ${fails.join("; ")}` : "RESULT PASS");
process.exit(fails.length ? 1 : 0);
