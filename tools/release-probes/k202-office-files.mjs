// FILES FROM OTHER PROGRAMS, and a fuller Sheets (1-2). An Excel workbook of two sheets, a CSV, a Word document and a PowerPoint
// presentation opened from their apps' lists: what each holds is said before it is made, it opens as it was, it is saved (read
// again after a reload), and a file of the wrong sort is said. Then two people in one sheet: a row put in by one while the
// other writes below it, both there for both, the sum right.
//   node k202-office-files.mjs <fresh>      (SHOTS=dir; FILES=dir with in.xlsx, in.docx, in.pptx of other programs; about 2 minutes)
import { readFileSync } from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT);
import { SITE, traced, traceDir, pageReady, register, until } from "./trace.mjs";
const TRACE = traceDir(import.meta.url), [fresh] = process.argv.slice(2), { SHOTS, FILES } = process.env;
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok || got === undefined ? "" : JSON.stringify(got)?.slice(0, 400)), ok || fails.push(what), ok);

// Files made here by the app's own writers, unless other programs' are given.
const P = new URL("../../packages/", import.meta.url), loaded = {};
const ctx = { log() {}, require: async n => (loaded[n] ??= (async m => (["doc-editor", "slide-deck"].includes(n) ? m : (await m.start?.(ctx)) ?? m))(await import(new URL(`${n}.js`, P)))) };
const made = async (kind, id, value) => (FILES ? readFileSync(`${FILES}/in.${id}`) : Buffer.from(await (await (await ctx.require("office-copy")).make(kind, id, "in", value)).blob.arrayBuffer()));
const XLSX = { "t:main": '{"name":"Data","at":0}', "t:sabc": '{"name":"Sums","at":1}', "c:A1": "Name", "c:B1": "Qty", "f:A1": '{"b":1,"bg":"#1d7544"}', "c:A2": "apple", "c:B2": "6.5", "c:A3": "pear", "c:B3": "2.5", "sabc!c:A1": "total", "sabc!c:B1": "=SUM({main}!B2:B3)" };
const files = {
  xlsx: { name: "in.xlsx", mimeType: "", buffer: await made("sheet", "xlsx", { cells: XLSX }) },
  docx: { name: "in.docx", mimeType: "", buffer: await made("doc", "docx", { text: "The plan\nSome bold\n", marks: [{ start: 0, end: 9, name: "block", value: "h1" }, { start: 14, end: 18, name: "bold", value: null }] }) },
  pptx: { name: "in.pptx", mimeType: "", buffer: await made("deck", "pptx", { cells: { "s:a:pos": "1", "s:a:layout": "title", "s:a:title": "Harbour choir", "s:a:body": "Spring" } }) },
  csv: { name: "prices.csv", mimeType: "", buffer: Buffer.from("Item;Price\nOats;2,50\nMilk;-1,10\n") },
};

const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const contexts = {};
let k = 0;
async function open(port, hash) {
  const p = await (contexts[port] ??= await b.newContext({ deviceScaleFactor: 2, viewport: { width: 1280, height: 800 } })).newPage();
  await traced(p, `${port}-${k++}`, TRACE);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}#/${hash}`);
  await pageReady(p);
  const ev = (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg);
  // (Where `sel` is: the page, or an app's own frame in it.)
  const at = (sel, ms = 60000) => until(sel, async () => { for (const f of p.frames()) if (await f.locator(sel).first().isVisible().catch(() => false)) return f; return null; }, ms, { every: 200 });
  return { p, f: p.frameLocator("#app"), ev, at, shot: async n => SHOTS && p.screenshot({ path: `${SHOTS}/${n}.png` }) };
}
const button = (f, name) => f.getByRole("button", { name, exact: true }).first();
// A file opened from the app's list: what New says of it; made, its page.
async function opened(U, route, file, shot) {
  await U.ev(h => (location.hash = h), `#/${route}`);
  const f = await U.at(`.oa button:has-text("Open a file")`);
  const asks = U.p.waitForEvent("filechooser");
  await button(f, "Open a file").click();
  await (await asks).setFiles(file);
  const n = await U.at(".oa .from p, .oa .said:not(:empty)", 20000);
  const words = await n.locator(".oa .from p, .oa .said").allTextContents();
  const title = await n.locator('.oa input[name="title"]').inputValue({ timeout: 1000 }).catch(() => null);
  if (title == null) return { words: words.join(" ").trim() };
  await U.shot(`${shot}-new`);
  await button(n, "Create").click();
  const e = await U.at(".oa .os");
  await until(`${shot}: saved`, () => e.locator(".os").getByText("All changes saved").count(), 60000);
  await U.shot(shot);
  return { words: words.join(" ").trim(), title, e };
}
// (Someone logged in on that node already: as good.)
const enter = async (U, pin) => (await until("whether someone is logged in", () => U.ev(async () => ((await (await app.require("auth")).check()) ? "yes" : "no")).catch(() => null), 30000)) === "yes" || register(U, pin, { say });
const cell = (f, r, c) => f.locator(`td[data-r="${r}"][data-c="${c}"]`);

try {
  const A = await open(17691, "home");
  await enter(A, `${fresh}-k202`);

  const x = await opened(A, "sheets", files.xlsx, "xlsx");
  say("New says:", x.words);
  check("Excel: what it holds is said, its title taken", /in\.xlsx · 2 sheets/.test(x.words) && x.title === "in", x);
  check("Excel: its cells", (await cell(x.e, 0, 0).textContent()) === "Name" && (await cell(x.e, 1, 1).textContent()) === "6.5");
  await x.e.locator(".sg .tabs button").nth(1).click();
  check("Excel: its second sheet's formula", Number(await cell(x.e, 0, 1).textContent()) === (FILES ? 31 : 9), await cell(x.e, 0, 1).textContent());
  await A.p.reload(), await pageReady(A.p);
  const again = await A.at(".sg td[data-r]");
  check("Excel: there after a reload", await until("its cells", async () => (await cell(again, 1, 0).textContent()) === "apple", 60000).catch(() => false));

  const c = await opened(A, "sheets", files.csv, "csv");
  check("CSV: numbers with a comma", (await cell(c.e, 1, 1).textContent()) === "2.5" && (await cell(c.e, 2, 1).textContent()) === "-1.1", await cell(c.e, 1, 1).textContent());
  const d = await opened(A, "docs", files.docx, "docx");
  say("New says:", d.words);
  check("Word: its title is a title, its bold bold", (await d.e.locator(".os h1").filter({ hasText: "The plan" }).count()) > 0 && /bold/.test((await d.e.locator(".os :is(b, strong)").allTextContents()).join()), (await d.e.locator(".os").innerHTML()).slice(0, 300));
  const s = await opened(A, "slides", files.pptx, "pptx");
  check("PowerPoint: its first slide", (await s.e.locator(".sd").getByText("Harbour choir").count()) > 0);
  const no = await opened(A, "docs", files.xlsx, "wrong");
  check("a file of another sort is said", /Excel file\. Open it in Sheets/.test(no.words), no.words);
  await A.ev(h => (location.hash = h), "#/sheets");
  await until("the sheet's tile", async () => (await (await A.at(".oa .list")).locator(".paper.sheet").allTextContents()).some(t => t.includes("Oats2.5")), 60000).then(() => check("the list shows the first cells", true), () => check("the list shows the first cells", false));
  await A.shot("list");

  // TWO PEOPLE in one sheet.
  const B = await open(17692, "home");
  await enter(B, `${fresh}-k202b`);
  const ref = await A.ev(async () => {
    const c = await app.require("codoc"), ref = await c.create({ title: "k202 both", audience: "public", kind: "sheet" });
    await c.fill(ref, { cells: [["c:A1", "1"], ["c:A2", "2"], ["c:A3", "3"], ["c:A5", "=SUM(A1:A3)"]] });
    return ref;
  });
  const Q = await open(17692, `sheets/p/${encodeURIComponent(ref)}`);
  const q = await Q.at(".sg td[data-r]", 120000);
  check("another person sees its sum", await until("the sum", async () => (await cell(q, 4, 0).textContent()) === "6", 120000).catch(() => false), await cell(q, 4, 0).textContent());
  await A.ev(h => (location.hash = h), `#/sheets/p/${encodeURIComponent(ref)}`);
  const a = await until("A's sheet", async () => { const f = await A.at(".sg td[data-r]"); return (await cell(f, 4, 0).textContent()) === "6" && f; }, 60000);
  await cell(a, 1, 0).click();
  await button(a, "Insert").click();
  await a.getByText("Row above", { exact: true }).last().click();
  await A.p.keyboard.type("10"), await A.p.keyboard.press("Enter");
  check("a row put in, in the sum", (await cell(a, 5, 0).textContent()) === "16", await cell(a, 5, 0).textContent());
  check("the other sees it there", await until("the sum", async () => (await cell(q, 5, 0).textContent()) === "16", 120000).catch(() => false), await cell(q, 5, 0).textContent());
  console.log(fails.length ? `RESULT FAIL: ${fails.length}: ${fails.join("; ")}` : "RESULT PASS");
} catch (e) {
  say("STOPPED:", String(e?.stack ?? e).slice(0, 800));
  for (const [port, c] of Object.entries(contexts)) for (const [i, p] of c.pages().entries()) SHOTS && (await p.screenshot({ path: `${SHOTS}/stopped-${port}-${i}.png` }).catch(() => 0));
  console.log("RESULT FAIL: stopped");
} finally {
  await b.close();
}
