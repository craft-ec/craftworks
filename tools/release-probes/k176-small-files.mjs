// SMALL FILES, JUST UNDER AND JUST OVER WHAT A ROW HOLDS (12-30: every file of 48 to 64 KiB was refused with its item, a mail's
// from 24 KiB, four photos in one message by their previews): put in Drive by its page, and by the one picker in a post, a
// note, a comment, a message, a mail, with several at once; then read back whole, the public ones by a visitor on another node.
//   node k176-small-files.mjs <fresh>
import { SITE, pageReady, register, until } from "./trace.mjs";
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const [fresh = Date.now()] = process.argv.slice(2);
const t0 = Date.now();
const say = (...a) => console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s`, ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : String(JSON.stringify(got)).slice(0, 700)), ok || fails.push(what), ok);
const stop = async e => (console.log("CRASH", e.stack), await A?.p.screenshot({ path: "/tmp/k176.png" }).catch(() => {}), process.exit(1));
process.on("uncaughtException", stop), process.on("unhandledRejection", stop);
const b = await chromium.launch({ executablePath: process.env.CHROME });
async function open(port, at) {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
  const page = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  const u = { p, f: p.frameLocator("#app"), ev: (fn, arg) => page().evaluate(fn, arg) };
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${at}`);
  await pageReady(p);
  return u;
}
const A = await open(17691, "#/drive");
if (!(await A.ev(async () => !!(await (await app.require("space")).account())))) await register(A, `s${fresh}`, { called: "small", say });
await A.p.waitForTimeout(5000);

// Bytes no two runs' alike, made on the page and known again by their hash.
await A.ev(fresh => {
  globalThis.bytesOf = (n, seed) => { const x = new Uint8Array(n); let s = (Number(fresh) % 1e9) + seed * 7919 + n; for (let i = 0; i < n; i++) x[i] = (s = (s * 1103515245 + 12345) % 2147483648) >> 16; return x; };
  globalThis.sha = async x => [...new Uint8Array(await crypto.subtle.digest("SHA-256", x))].map(v => v.toString(16).padStart(2, "0")).join("");
  // A photo: noise over colour, so that its preview is a heavy one.
  globalThis.photo = async (i, w = 900) => { const c = Object.assign(document.createElement("canvas"), { width: w, height: w }); const g = c.getContext("2d"); for (let y = 0; y < w; y += 6) for (let x = 0; x < w; x += 6) (g.fillStyle = `hsl(${(x * i + y) % 360} 60% ${30 + Math.random() * 40}%)`), g.fillRect(x, y, 6, 6); return new Uint8Array(await (await new Promise(r => c.toBlob(r, "image/jpeg", 0.8))).arrayBuffer()); };
  // The one picker, as an editor uses it.
  globalThis.pick = async (o, list) => { const p = (await app.require("attachments")).picker({ media: true, ...o }); p.addFiles(list); const t = Date.now(); while (p.busy() && Date.now() - t < 120000) await new Promise(r => setTimeout(r, 100)); if (p.failed()) throw new Error(`not sent: ${p.el.textContent}`); return p.files(); };
  globalThis.back = async refs => { const F = await app.require("files"); return Promise.all(refs.map(async r => sha(new Uint8Array(await (await F.get(r)).arrayBuffer())))); };
}, fresh);
const SIZES = [15999, 16000, 16001, 40000, 48000, 49152, 50000, 60000, 65535, 65536, 65537, 80000];
const fileOf = `n => new File([bytesOf(n, 1)], "f" + n + ".bin", { type: "application/octet-stream" })`;

// ONE: every size put in Drive, by its own page's button.
const bufs = await A.ev(async s => Promise.all(s.map(async n => { const x = bytesOf(n, 2); return { b: btoa(Array.from(x, c => String.fromCharCode(c)).join("")), sha: await sha(x) }; })), SIZES);
// (Drive runs in a frame of its own.)
const seenIn = (sel, ms = 60000) => until(sel, async () => { for (const f of A.p.frames().slice(1)) { const l = f.locator(`${sel} >> visible=true`).first(); if (await l.isVisible().catch(() => false)) return l; } return null; }, ms, { every: 200 });
await seenIn('button:has-text("Upload")');
const field = await until("Drive's own file field", async () => { for (const f of A.p.frames().slice(1)) if (await f.locator("input[type=file]").count().catch(() => 0)) return f.locator("input[type=file]").first(); return null; }, 60000);
await field.setInputFiles(SIZES.map((n, i) => ({ name: `d${n}-${fresh}.bin`, mimeType: "application/octet-stream", buffer: Buffer.from(bufs[i].b, "base64") })));
await (await seenIn("button.go")).click();
const t1 = Date.now();
const listed = async () => A.ev(async fresh => { const l = (await (await app.require("drive-store")).list(null)).filter(r => r.ref.name.includes(`-${fresh}.bin`)); return l.map(r => ({ n: r.ref.name, size: r.ref.size, inline: !!r.ref.inline, ref: r.ref })); }, fresh);
const all = (await until("every size in Drive", async () => { const l = await listed(); return new Set(l.map(x => x.n)).size === SIZES.length && l; }, 180000, { every: 1500 }).catch(() => null)) ?? (await listed());
check(`Drive took all ${SIZES.length} sizes, 15,999 to 80,000 bytes, each once (${((Date.now() - t1) / 1000).toFixed(0)} s)`, all.length === SIZES.length, all.map(x => x.n));
check("up to 16,000 bytes in the row, over it by itself", all.every(x => x.inline === x.size <= 16000), all.map(x => [x.size, x.inline]));
const got = await A.ev(refs => back(refs), all.map(x => x.ref));
check("each read back whole", all.every((x, i) => got[i] === bufs[SIZES.indexOf(x.size)].sha), all.map(x => x.size));

// TWO: one at a time and several at once, wherever a file goes with words.
const where = {
  "a public post": async (n, list) => A.ev(async ([src, list]) => { const mk = eval(src), it = await app.require("items"); const files = await pick({ audience: () => "public" }, list.map(mk)); const ref = await it.submit({ title: `post ${list}`, body: "w".repeat(8000), kind: "post", files, audience: "public" }); return { ref, want: await Promise.all(list.map(async n => sha(bytesOf(n, 1)))) }; }, [fileOf, list]),
  "a note": async (n, list) => A.ev(async ([src, list]) => { const mk = eval(src), it = await app.require("items"); const files = await pick({ audience: () => "private" }, list.map(mk)); const ref = await it.submit({ title: `note ${list}`, body: "w".repeat(8000), kind: "note", files, audience: "private" }); return { ref, want: await Promise.all(list.map(async n => sha(bytesOf(n, 1)))) }; }, [fileOf, list]),
};
const LISTS = [[48000], [65536], [16000, 16000, 16000, 16000, 16000], [15000, 60000, 9000, 50000, 3000, 12000], Array(12).fill(5000)];
const seen = [];
for (const [what, make] of Object.entries(where))
  for (const list of LISTS) {
    // (Several of one size are told apart by a byte: the same file twice is kept once.)
    const uniq = list.map((n, i) => n - i);
    const r = await make(what, uniq).catch(e => ({ why: e.message }));
    const files = r.ref && (await A.ev(async ref => { const x = await (await app.require("items")).get(ref); return { h: await back(x.files), n: x.files.length, row: JSON.stringify(x.files).length, inline: x.files.filter(f => f.inline).length }; }, r.ref));
    check(`${what} with ${list.length === 1 ? `a file of ${list[0]}` : `${list.length} files (${files?.inline} in the row)`}`, files && files.n === uniq.length && r.want.every(h => files.h.includes(h)), r.why ?? files);
    if (what === "a public post" && r.ref) seen.push([r.ref, r.want]);
  }
// FOUR PHOTOS, heavy previews: a post, a message, a comment.
const photos = await A.ev(async () => { const it = await app.require("items"); const list = await Promise.all([1, 2, 3, 4].map(async i => new File([await photo(i)], `p${i}.jpg`, { type: "image/jpeg" }))); const files = await pick({ audience: () => "public" }, list); const ref = await it.submit({ title: "four photos", body: "seen on a walk", kind: "post", files, audience: "public" }); await it.comment(ref, null, "a comment", { files }); const all = await pick({}, list); return { ref, previews: files.map(f => f.preview?.length ?? 0), again: all.length }; }).catch(e => ({ why: e.message }));
check("four photos in one post, and in a comment", !!photos.ref && photos.previews.some(n => n), photos.why ?? photos.previews);
// THREE: a message, by Chat's own box.
const sid = await A.ev(async () => (await (await app.require("space")).create("server", "Small files")).id);
await A.ev(h => void (location.hash = h), `#/s/${sid}/chat`);
await until("the composer", () => A.f.locator(".cw-room .compose .rich[contenteditable=true]").count(), 60000);
const say3 = [[48000, 65536], [16000, 15998, 15997]];
for (const [i, list] of say3.entries()) {
  const sent = await A.ev(async ([src, list, sid, i]) => { const mk = eval(src); const sp = (await (await app.require("space")).mine()).find(s => s.id === sid); return (await pick({ space: sp, from: { app: "chat" } }, list.map(mk))).map(f => !!f.inline); }, [fileOf, list, sid, i]);
  await A.f.locator(".cw-room .compose button.insert").click();
  const input = A.f.locator("dialog.cw-insert input[type=file]");
  await input.waitFor({ state: "attached", timeout: 30000 });
  await input.setInputFiles(await Promise.all(list.map(async n => ({ name: `c${n}.bin`, mimeType: "application/octet-stream", buffer: Buffer.from(await A.ev(n => btoa(Array.from(bytesOf(n, 3), c => String.fromCharCode(c)).join("")), n), "base64") }))));
  // (While a file is on its way the box says so and keeps the message: Enter again until it is taken.)
  const box = A.f.locator(".cw-room .compose .rich");
  await until("the files in the message", async () => (await box.locator("[data-md]").count()) >= list.length || (await A.f.locator(".cw-room .compose .cw-att-chip").count()) >= list.length, 60000).catch(() => null);
  await box.focus();
  await A.p.keyboard.press("Control+End");
  await A.p.keyboard.type(`files ${i}`);
  await until("the box empty", async () => (await A.p.keyboard.press("Enter"), await A.p.waitForTimeout(1500), !(await box.textContent()).includes(`files ${i}`)), 90000, { every: 1500 }).catch(() => null);
  const ok = await until("the message saved", async () => (await A.f.locator(".cw-unsent").count()) === 0 && (await A.f.locator(".cw-room", { hasText: `files ${i}` }).count()) > 0, 60000).catch(() => null);
  check(`a message with files of ${list}`, !!ok, { sent, says: await A.f.locator(".cw-unsent").allTextContents() });
}
// FOUR: a mail to a second person (sealed: written at twice its length).
const B = await open(17692, "#/mail");
if (!(await B.ev(async () => !!(await (await app.require("space")).account())))) await register(B, `t${fresh}`, { called: "other", say });
const did = await B.ev(async () => (await (await app.require("space")).account()).id);
for (const list of [[24000], [48000], [16000, 15000, 9000]]) {
  const r = await until("sent", () => A.ev(async ([src, list, did]) => { const mk = eval(src), at = await app.require("attachments"); const files = await pick({ from: { app: "mail" }, room: at.SEALED_ROOM }, list.map(mk)); await (await app.require("conversation")).mail.send([did], `mail ${list}`, "w".repeat(2000), null, files); return { ok: true }; }, [fileOf, list, did]).catch(e => (/no inbox yet/.test(e.message) ? null : { why: e.message })), 90000, { every: 3000 }).catch(e => ({ why: e.message }));
  check(`a mail with files of ${list}`, !!r.ok, r.why);
}
// FIVE: the public posts' files, by a visitor on another node.
const V = await open(17692, "#/");
for (const [ref, want] of seen) {
  const n = await until("the post's files", () => V.ev(async ref => { const x = await (await app.require("items")).get(ref); const F = await app.require("files"); if (!x?.files?.length) return null; return Promise.all(x.files.map(async r => [...new Uint8Array(await crypto.subtle.digest("SHA-256", await (await F.get(r)).arrayBuffer()))].map(v => v.toString(16).padStart(2, "0")).join(""))); }, ref).catch(() => null), 90000, { every: 2000 }).catch(() => null);
  check(`a visitor reads the ${want.length} file(s) of a post`, !!n && want.every(h => n.includes(h)), n?.length);
}
console.log(`RESULT ${fails.length ? `FAIL ${fails.length}: ${fails.join("; ")}` : "PASS"}`);
await b.close();
process.exit(fails.length ? 1 : 0);
