// A LONG DOCUMENT MADE PUBLIC, PRIVATE AGAIN, AND SHARED (1-2). Where it was went first, and its whole text was then written in its new place as one row:
// over some 45 KB that was refused, and the document was gone. A writes one of about 75 KB that can't be pressed smaller, and a short one; each is made public
// (a second person on another node reads it), private again, then shared with that person. After every step a page opened afresh must read all of it.
//   node k191-doc-moves.mjs <fresh>      (LETTERS=25000; about 2 minutes)
const { chromium } = await import(process.env.PLAYWRIGHT);
import { SITE, traced, traceDir, pageReady, register, until } from "./trace.mjs";
const TRACE = traceDir(import.meta.url), [fresh] = process.argv.slice(2), LETTERS = Number(process.env.LETTERS ?? 25000);
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, got === undefined ? "" : JSON.stringify(got)?.slice(0, 260)), ok || fails.push(what));
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const ctxs = { 17691: await b.newContext(), 17693: await b.newContext() };
let k = 0;
async function open(port) {
  const p = await ctxs[port].newPage();
  await traced(p, `${port}-${k++}`, TRACE);
  p.on("dialog", d => d.accept().catch(() => {}));
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}#/home`);
  await pageReady(p);
  return { p, f: p.frameLocator("#app"), ev: (fn, arg) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(fn, arg) };
}
const text = (u, ref) => u.ev(ref => app.require("codoc").then(c => c.state(ref)).then(s => s.text, e => `(${String(e?.message ?? e).slice(0, 120)})`), ref);
// A page opened afresh on `port` reads `want` of `ref`, within a minute.
async function reads(what, port, ref, want) {
  const t0 = Date.now();
  let got = "", u = await open(port);
  await until(what, async () => (got = await text(u, ref)) === want, 60000, { every: 1000 }).catch(() => {});
  check(what, got === want, { letters: got.length, of: want.length, s: Math.round((Date.now() - t0) / 1000), ...(got.length < 200 && got !== want ? { got } : {}) });
  await u.p.close();
}
const doing = (u, fn, arg) => { let late; const t0 = Date.now(); return Promise.race([u.ev(fn, arg).then(ref => ({ ref }), e => ({ said: String(e.message).slice(0, 200) })), new Promise(r => (late = setTimeout(r, 150000, { said: "not done in 150 s" })))]).then(r => (clearTimeout(late), { ...r, s: Math.round((Date.now() - t0) / 1000) })); };
try {
  const [A, B] = await Promise.all([open(17691), open(17693)]);
  await register(A, `${fresh}-k191`, { say });
  await register(B, `${fresh}-k191b`, { say });
  const did = await B.ev(async () => (await app.require("space")).me.strict());
  for (const [name, n] of [["long", LETTERS], ["short", 300]]) {
    const { ref: first, want } = await A.ev(async ([name, n]) => {
      const c = await app.require("codoc");
      const ref = await c.create({ board: null, title: `k191 ${name}`, audience: "private", kind: "doc" });
      const r = crypto.getRandomValues(new Uint16Array(n));
      const want = Array.from(r, x => String.fromCharCode(0x4e00 + (x % 20000))).join("");
      // (Written as a person's typing is, a piece at a time.)
      for (let i = 0; i < n; i += 3000) await c.splice(ref, i, 0, want.slice(i, i + 3000)), await new Promise(r => setTimeout(r, 1500));
      return { ref, want };
    }, [name, n]);
    await reads(`${name}: as it was made`, 17691, first, want);
    let ref = first;
    for (const to of ["public", "private"]) {
      const r = await doing(A, ([ref, to]) => app.require("share").then(s => s.setAudience(ref, to)), [ref, to]);
      check(`${name}: made ${to}`, !r.said, r);
      ref = r.ref ?? ref;
      await reads(`${name}: ${to}, all of it is there`, 17691, ref, want);
      if (to === "public") await reads(`${name}: another person reads it`, 17693, ref, want);
    }
    const r = await doing(A, ([ref, did]) => app.require("share").then(s => s.with(ref, [{ did, role: "editor" }])), [ref, did]);
    check(`${name}: shared with a person`, !r.said, r);
    ref = r.ref ?? ref;
    await Promise.all([reads(`${name}: shared, all of it is there`, 17691, ref, want), reads(`${name}: that person reads it`, 17693, ref, want)]);
  }
  console.log(fails.length ? `RESULT FAIL: ${fails.length}: ${fails.join("; ")}` : "RESULT PASS");
} catch (e) {
  say("STOPPED:", String(e?.stack ?? e).slice(0, 800));
  console.log("RESULT FAIL: stopped");
} finally {
  await b.close();
}
