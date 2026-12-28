// A COPY TO KEEP (`office-copy`, `ctx.save`): in an app's frame, which may start no download of its own, A (fx) writes a
// document, a spreadsheet and a presentation as a person does and downloads each at once, what was typed last in it; a
// file in Drive, one linked in a post and a form's answers come too. The short notes on what can be lost are there, and
// their link opens the page about it.
//   node k148-keep-a-copy.mjs <fresh>          (SHOTS=<dir>: pictures)
import { readFile } from "node:fs/promises";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
import { SITE, traced, traceDir, pageReady, register } from "./trace.mjs";
import { start as zipStart } from "../../packages/zip.js";
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const SHOTS = process.env.SHOTS;
const zip = await zipStart({});
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : String(JSON.stringify(got)).slice(0, 700)), ok || fails.push(what));
const context = await b.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1, acceptDownloads: true });
// (What the printer is given: the page that prints says so, headless too.)
const printed = [];
await context.exposeBinding("cwPrinted", (_, what) => void printed.push(what));
await context.addInitScript(() => addEventListener("beforeprint", () => cwPrinted(`${document.title}|${document.body.innerText}`)));
const p = await context.newPage();
await traced(p, "17691", TRACE);
p.on("pageerror", e => check("no error on the page", false, e.message));
p.on("console", m => /is not granted|not declared|sandboxed/.test(m.text()) && say("console:", m.text().slice(0, 200)));
await p.goto(`http://127.0.0.1:17691/v1/contract/web/${SITE}/?fresh=${fresh}#/settings`);
await pageReady(p);
const page = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
const ev = (fn, arg) => page().evaluate(fn, arg);
const u = { p, f: p.frameLocator("#app"), ev };
// The frame (the page's or the app's) that shows `sel`, once one does.
async function where(sel, ms = 30000) {
  for (const end = Date.now() + ms; Date.now() < end; await p.waitForTimeout(250))
    for (const f of p.frames().slice(1)) if (await f.locator(sel).first().isVisible().catch(() => false)) return f.locator(sel);
  throw new Error(`nothing shows ${sel}`);
}
const go = hash => ev(h => void (location.hash = h), hash);
const shot = async name => SHOTS && (await p.waitForTimeout(800), await p.screenshot({ path: `${SHOTS}/${name}.png` }));
// What a press gives: the file's name and bytes, or null.
async function taken(what, press) {
  const got = p.waitForEvent("download", { timeout: 45000 }).catch(() => null);
  await press();
  const d = await got;
  check(`${what}: a file comes`, !!d, null);
  return d && { name: d.suggestedFilename(), bytes: await readFile(await d.path()) };
}
const menu = async label => {
  await (await where(".os .menus > div > button:text-is('File')")).click();
  await (await where(`.os .drop button:has-text("${label}")`)).click();
};
async function prints(what, press, want) {
  printed.length = 0;
  await press();
  for (const end = Date.now() + 10000; !printed.length && Date.now() < end; ) await p.waitForTimeout(100);
  check(`${what} is printed, all of it`, printed.length === 1 && want.test(printed[0]), printed);
}
const part = async (got, name) => (got && (await (await zip.open(new Blob([got.bytes]))).text(name))) ?? "";
const made = async (route, title) => {
  await go(`#/${route}/new`);
  await (await where("input[name=title]")).fill(title);
  await (await where("button[type=submit]:text-is('Create')")).click();
  await where(".os .top");
};
try {
  // (Someone logged in on this node already: as good.)
  if (!(await ev(async () => !!(await (await app.require("auth")).check())).catch(() => false))) await register(u, `${fresh}-k148`, { say });

  await made("docs", "Trip: plan/2");
  const text = await where(".de .page");
  await text.click();
  await p.keyboard.type("Bring the tent and the map");
  let got = await taken("a document as Word", () => menu("Word"));
  check("... named as it is", got?.name === "Trip plan 2.docx", got?.name);
  check("... with what was typed last", (await part(got, "word/document.xml")).includes("Bring the tent and the map"), got?.bytes.length);
  got = await taken("a document as Markdown", () => menu("Markdown"));
  check("... its text", got?.bytes.toString().trim() === "Bring the tent and the map", got?.bytes.toString());
  await prints("a document", () => menu("Print"), /^Trip: plan\/2\|\s*Bring the tent and the map\s*$/);
  await (await where(".de .page")).click();
  await prints("a document, by Ctrl+P,", () => p.keyboard.press("Control+p"), /Bring the tent/);
  // (The panel that asks for the address takes the focus: the document must still be the one open after it.)
  await (await where(".de .page")).click();
  await p.keyboard.press("Control+End");
  for (let i = 0; i < 3; i++) await p.keyboard.press("Shift+ArrowLeft");
  await p.keyboard.press("Control+k");
  await where(".cw-ask input");
  await p.waitForTimeout(1500);
  await p.keyboard.press("Control+a");
  await p.keyboard.type("https://example.com/map");
  await p.keyboard.press("Enter");
  check("a link made in a document stays", (await (await where('.de .page a:text-is("map")', 5000).catch(() => null))?.getAttribute("href")) === "https://example.com/map", null);
  await (await where(".os .menus > div > button:text-is('File')")).click();
  await shot("file-menu");
  await p.keyboard.press("Escape");

  await made("sheets", "Costs");
  await (await where('td[data-r="0"][data-c="0"]')).click();
  await p.keyboard.type("12");
  await p.keyboard.press("Enter");
  await (await where('td[data-r="2"][data-c="1"]')).dblclick(); // (a cell opened by two presses, too)
  await p.keyboard.type("7");
  await (await where('td[data-r="1"][data-c="0"]')).click();
  await p.keyboard.type("=A1*2"); // (not entered: still being typed)
  await shot("sheet");
  got = await taken("a spreadsheet as Excel", () => menu("Excel"));
  const cells = await part(got, "xl/worksheets/sheet1.xml");
  check("... its numbers, and the cell still being typed", /<v>12<\/v>/.test(cells) && /<f>A1\*2<\/f><v>24<\/v>/.test(cells) && /r="B3"[^>]*><v>7</.test(cells), cells);
  got = await taken("a spreadsheet as CSV", () => menu("CSV"));
  check("... its values", got?.bytes.toString() === "\ufeff12,\r\n24,\r\n,7\r\n", got?.bytes.toString());
  await prints("a spreadsheet", async () => (await where(".os .tools button[title^='Print']")).click(), /^Costs\|12\s+24\s+7\s*$/);

  await made("slides", "Talk");
  await (await where(".os .tools button[title='New slide']")).click();
  await (await where(".sd .stage .t")).click();
  await p.keyboard.type("Why we sail");
  await (await where(".sd .notes")).click();
  await p.keyboard.type("Start slowly");
  got = await taken("a presentation as PowerPoint", () => menu("PowerPoint"));
  check("... its slide", (await part(got, "ppt/slides/slide1.xml")).includes("Why we sail"), null);
  check("... and what was typed last, its notes", (await part(got, "ppt/notesSlides/notesSlide1.xml")).includes("Start slowly"), null);
  await prints("a presentation", () => menu("Print"), /^Talk\|\s*Why we sail\s*$/);

  // THE NOTE under one's own list, and its link.
  await go("#/docs");
  const note = await where(".oa .leaves");
  check("the note under the list", /not an archive.*File, Download/s.test(await note.innerText()), await note.innerText());
  await shot("list");
  const opened = context.waitForEvent("page", { timeout: 15000 }).catch(() => null);
  await note.locator("a").click();
  const tab = await opened;
  await tab?.waitForURL(/github/, { timeout: 5000, waitUntil: "commit" }).catch(() => {});
  check("its link opens a tab", !!tab, null);
  say("the tab:", tab?.url());
  await tab?.close();

  // WHAT WAS THERE BEFORE and gave nothing: a file in Drive, one linked in a post, a form's answers.
  const mine = `${fresh}.txt`; // (Drive's own: a file of a post opens the post there)
  const refs = await ev(async mine => {
    const [items, files, drive, markdown] = await Promise.all(["items", "files", "drive-store", "markdown"].map(n => app.require(n)));
    const put = (text, name) => files.put(new File([text], name, { type: "text/plain" }), { public: true, app: "drive" });
    const f = await put("the lease", "lease.txt");
    await drive.add(await put(`kept: ${mine}`, mine), { public: true });
    const canvas = Object.assign(document.createElement("canvas"), { width: 300, height: 200 });
    canvas.getContext("2d").fillRect(0, 0, 200, 100);
    const pic = await files.put(new File([await new Promise(done => canvas.toBlob(done, "image/png"))], "pic.png", { type: "image/png" }), { public: true, app: "board" });
    const form = await items.submit({ kind: "form", title: "Who comes", body: "", meta: { fields: [{ id: "q1", type: "short", label: "Name" }], open: true }, audience: "public" });
    const post = await items.submit({ kind: "post", title: "A file", body: `Read [the lease](file:${markdown.keyOf(f)}) and [this](https://example.com/). ![pic](file:${markdown.keyOf(pic)})`, files: [f, pic], audience: "public" });
    return { post: items.pageOf(post, "post"), form };
  }, mine);
  await go(refs.post);
  got = await taken("a file linked in a post", async () => (await where('a:text-is("the lease")')).first().click());
  check("... its bytes", got?.bytes.toString() === "the lease", got?.name);
  await (await where("img.cw-md-media")).first().click();
  check("a picture in a post opens large", !!(await where("dialog.cw-md-full[open] img", 5000).catch(() => null)), null);
  await p.keyboard.press("Escape");
  const out = context.waitForEvent("page", { timeout: 6000 }).catch(() => null);
  await (await where('a:text-is("this")')).first().click();
  say("a link to another site, in a post, opens:", !!(await out));
  await go(`#/form/r/${encodeURIComponent(refs.form)}`);
  got = await taken("a form's answers", async () => (await where("button:text-is('Export CSV')")).click());
  check("... its questions", /^Submitted,Respondent,Name/.test(got?.bytes.toString() ?? ""), got?.bytes.toString());
  await go("#/drive");
  await shot("drive");
  await go("#/drive/f/Documents"); // (where Drive puts a text file)
  await (await where(`.dv :text-is("${mine}")`)).first().click();
  got = await taken("a file in Drive", async () => (await where(".dv .crumbs button:text-is('Open')")).click());
  check("... its bytes", got?.bytes.toString() === `kept: ${mine}`, got?.name);
  await go("#/audio/up");
  // (A second of silence, a WAV: the note comes with the form, once something is chosen.)
  const wav = Buffer.alloc(44 + 8000);
  wav.write("RIFF", 0), wav.writeUInt32LE(36 + 8000, 4), wav.write("WAVEfmt ", 8), wav.writeUInt32LE(16, 16), wav.writeUInt16LE(1, 20), wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24), wav.writeUInt32LE(8000, 28), wav.writeUInt16LE(1, 32), wav.writeUInt16LE(8, 34), wav.write("data", 36), wav.writeUInt32LE(8000, 40), wav.fill(128, 44);
  await where(".pickit");
  for (const f of p.frames().slice(1)) if (await f.locator(".pickit").count()) await f.locator('input[type="file"]').first().setInputFiles({ name: "quiet.wav", mimeType: "audio/wav", buffer: wav });
  await where('.s:has(a:text-is("Privacy and reliability"))');
  check("the note on the upload page", true);
  await shot("upload");
  // ON A PHONE: nothing wider than the screen.
  await p.setViewportSize({ width: 390, height: 844 });
  for (const at of ["docs", "drive"]) {
    await go(`#/${at}`);
    const link = await where('a:text-is("Privacy and reliability")');
    const r = await link.first().boundingBox();
    check(`on a phone, ${at}: the note's link is on the screen`, r && r.x >= 0 && r.x + r.width <= 390, r);
    await shot(`phone-${at}`);
  }
} catch (e) {
  check("the run", false, e.message);
  await shot("failed");
}
await b.close();
console.log(fails.length ? `RESULT FAIL: ${fails.join("; ")}` : "RESULT PASS");
process.exit(fails.length ? 1 : 0);
