// A SAVE THAT FAILS IN NOTE AND IN BUILDER (1-2). Note closed its editor first and then saved: refused, what was written was gone, in a note changed and in a
// new one. Builder said "Not saved", and sent it only with the next change. The login program refuses to sign for a while, then signs again: Note gives the
// text back where it was written; Builder says it is not saved yet and saves it by itself, also with its editor left meanwhile.
//   node k193-note-builder-saves.mjs <fresh>      (SHOTS=dir; about 2 minutes)
const { chromium } = await import(process.env.PLAYWRIGHT);
import { SITE, traced, traceDir, pageReady, register, until } from "./trace.mjs";
const TRACE = traceDir(import.meta.url), [fresh] = process.argv.slice(2);
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, got === undefined ? "" : JSON.stringify(got)?.slice(0, 260)), ok || fails.push(what));
const pause = ms => new Promise(r => setTimeout(r, ms));
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const ctx = await b.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 });
let k = 0;
async function open(hash) {
  const p = await ctx.newPage();
  await traced(p, `a-${k++}`, TRACE);
  const u = { p, warned: 0 };
  p.on("dialog", d => (d.type() === "beforeunload" && (u.warned += 1), d.accept().catch(() => {})));
  await p.goto(`http://127.0.0.1:17691/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  u.f = p.frameLocator("#app");
  u.ev = (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg);
  u.at = (sel, ms = 90000) => until(sel, async () => { for (const x of p.frames()) if (await Promise.race([x.locator(sel).first().isVisible().catch(() => false), pause(2000)])) return x; return null; }, ms, { every: 200 });
  u.shot = name => process.env.SHOTS && p.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  return u;
}
const refuse = (u, on) => u.ev(async on => {
  const id = await app.require("identity");
  if (on) (window.k193sign ??= id.sign), (window.k193n = 0), (id.sign = async () => ((window.k193n += 1), { refused: "k193: not now" }));
  else id.sign = window.k193sign;
  return window.k193n;
}, on);
const refused = async (u, what) => { const n = await refuse(u, false); if (!n) throw new Error(`${what}: nothing was refused, so nothing is shown`); return n; };
try {
  let u = await open("#/note");
  await register(u, `${fresh}-k193`, { say });
  // ── NOTE ──
  let a = await u.at(".keep .composer .body");
  const body = ":is([contenteditable=true], textarea):visible";
  const note = async text => {
    await a.locator(".composer .body").locator(body).first().click();
    await u.p.keyboard.type(text);
    await a.locator(".composer .title").fill(`T ${text}`);
  };
  const cards = () => a.locator(".keep .notes").innerText().catch(() => "");
  await note("first words");
  await a.locator(".composer .close").click();
  await until("the first note", async () => /first words/.test(await cards()), 60000);
  await refuse(u, true);
  await note("second words");
  const reader = await a.locator(".composer select[name=audience]").evaluate(s => (s.value = [...s.options].map(o => o.value).find(v => v !== s.value && v !== "list:new"), s.dispatchEvent(new Event("change", { bubbles: true })), s.value)).catch(() => null);
  await a.locator(".composer .close").click();
  await until("the refusal said", async () => /Could not save/.test(await a.locator(".keep > .said").textContent()), 120000);
  await pause(700);
  const back = { title: await a.locator(".composer .title").inputValue(), text: await a.locator(".composer .body").evaluate(e => `${e.querySelector("textarea")?.value ?? ""} ${e.innerText}`), reader: await a.locator(".composer select[name=audience]").inputValue().catch(() => null) };
  check("Note: a new note refused is given back", back.title === "T second words" && /second words/.test(back.text), back);
  check("Note: with who was to see it", back.reader === reader, [back.reader, reader]);
  await u.shot("note-new");
  await refused(u, "a new note");
  if (/second words/.test(back.text)) {
    await a.locator(".composer .close").click();
    await until("the second note", async () => /second words/.test(await cards()), 60000).catch(() => {});
  }
  check("Note: saved the next time, once", ((await cards()).match(/T second words/g) ?? []).length === 1, await cards());
  // (What was refused is said no longer once it is saved: its card is there before the save is answered.)
  check("Note: what a failed save said goes once one is saved", await until("the line gone", async () => !(await a.locator(".keep > .said").textContent()), 60000).then(() => true, () => false), await a.locator(".keep > .said").textContent());
  // (A note changed.)
  await a.locator(".keep .notes").getByText("first words").last().click();
  await until("the editor", async () => a.locator("dialog.editor[open]").count(), 20000);
  await a.locator("dialog.editor .body").locator(body).first().click();
  await u.p.keyboard.press("Control+End");
  await u.p.keyboard.type(" and more");
  await refuse(u, true);
  const typed = await a.locator("dialog.editor .body").evaluate(e => e.innerText.slice(-60));
  await a.locator("dialog.editor .done").click();
  await until("the refusal said", async () => /Could not save/.test(await a.locator(".keep > .said").textContent()), 40000).catch(async e => {
    say("typed", JSON.stringify(typed), "said", await a.locator(".keep > .said").textContent(), "refused", await u.ev(() => window.k193n), "open", await a.locator("dialog.editor[open]").count(), (await cards()).replace(/\n+/g, " | ").slice(0, 300));
    throw e;
  });
  await pause(700);
  const again = (await a.locator("dialog.editor[open]").count()) ? await a.locator("dialog.editor .body").evaluate(e => `${e.querySelector("textarea")?.value ?? ""} ${e.innerText}`) : null;
  check("Note: a change refused is given back", /first words and more/.test(again ?? ""), again);
  await refused(u, "a note changed");
  if (again) await a.locator("dialog.editor .done").click();
  await pause(4000);
  u = await open("#/note");
  a = await u.at(".keep .notes");
  await until("the notes", async () => /first words and more/.test(await cards()), 30000).catch(() => {});
  check("Note: both there after a reload", /first words and more/.test(await cards()) && /second words/.test(await cards()), (await cards()).slice(0, 200));
  // ── BUILDER ──
  u = await open("#/builder/new");
  a = await u.at("#site-name");
  await a.locator("#site-name").fill("K193");
  await a.locator(".starts button").nth(1).click();
  a = await u.at(".bd .right h2");
  const id = await until("the website", () => u.ev(async () => (await (await app.require("sites")).list())[0]?.id), 60000);
  const kept = () => a.locator(".kept").textContent();
  await until("saved", async () => /^Saved/.test(await kept()), 120000);
  const write = async next => {
    await a.locator(".canvas").locator("p").first().dblclick();
    await u.p.keyboard.press("Control+A");
    await u.p.keyboard.type(next);
    await u.p.keyboard.press("Escape");
  };
  await refuse(u, true);
  await write("Words one");
  await until("its save answered", async () => /Not saved/.test(await kept()), 60000);
  check("Builder: refused, said as not saved", true, await kept());
  say("why", await u.ev(id => app.require("sites").then(s => s.keepDraft(id, {})).then(x => `saved: ${x}`, e => String(e?.stack ?? e).slice(0, 500)), id), "refused", await u.ev(() => window.k193n));
  await u.shot("builder");
  await pause(6000);
  await refused(u, "a website");
  check("Builder: saved by itself, nothing more typed", await until("saved", async () => /^Saved/.test(await kept()), 60000).then(() => true, () => false), await kept());
  // (Left while it can't be saved; opened again in the same page it is as it was left; then saved.)
  await refuse(u, true);
  await write("Words two");
  await until("its save answered", async () => /Not saved/.test(await kept()), 60000);
  await u.p.evaluate(() => (location.hash = "#/builder")).catch(() => {});
  await pause(3000);
  const held = await u.ev(async id => JSON.stringify((await (await app.require("sites")).load(id)).units), id);
  check("Builder: left and opened again, as it was left", /Words two/.test(held), held.length);
  await refused(u, "a website, left");
  await pause(25000);
  const v = await open("#/home");
  const there = async () => /Words two/.test(await v.ev(async id => JSON.stringify((await (await app.require("sites")).load(id)).units), id).catch(e => String(e)));
  check("Builder: saved with its editor closed: a page opened afresh has it", await until("there", there, 45000, { every: 1000 }).then(() => true, () => false));
  console.log(fails.length ? `RESULT FAIL: ${fails.length}: ${fails.join("; ")}` : "RESULT PASS");
} catch (e) {
  say("STOPPED:", String(e?.stack ?? e).slice(0, 800));
  console.log("RESULT FAIL: stopped");
} finally {
  await b.close();
}
