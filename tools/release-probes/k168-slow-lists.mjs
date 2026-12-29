// AN EVERYONE PAGE WHOSE LISTS ANSWER LATE (`items-feed`, `items-rooms` pointersSoon; 12-29, live: Templates stood empty for 60
// to 80 s, a list nobody had written to yet being looked for on the whole network): the answers about the public lists of
// templates and websites are held back `HOLD` ms on their way to the page. It is there at once all the same, says that it is
// looking, shows what this person shows everyone (not what is theirs alone), adds others' as they arrive, and says "none"
// only once every list has answered.
//   FRESH=1 node k168-slow-lists.mjs <fresh>     (FRESH: new nodes, where nobody ever made any)
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : JSON.stringify(got)?.slice(0, 600)), ok || fails.push(what));
const pause = ms => new Promise(r => setTimeout(r, ms));
const HOLD = 20000, SOON = 12000;
const FRESH = !!process.env.FRESH; // (new nodes, nobody in any of these lists yet: "none" is what it says)
// (SHOTS=<folder>: pictures of it, as it goes.)
const shot = (pg, name) => process.env.SHOTS && pause(1500).then(() => pg.screenshot({ path: `${process.env.SHOTS}/${name}.png` }));
const base = port => `http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}`;
const open = async (port, name, held = null) => {
  const p = await (await b.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 })).newPage();
  if (held) await p.addInitScript(holding, { ids: held, ms: HOLD });
  await traced(p, name, TRACE);
  p.on("pageerror", e => check("no error on the page", false, e.message));
  p.on("console", m => /is not granted|not declared/.test(m.text()) && check("nothing refused to the app", false, m.text()));
  const go = async hash => (await p.goto("about:blank"), await p.goto(`${base(port)}#${hash}`), await pageReady(p));
  // (The frame `css` is in. A frame on its way out never answers: not waited for.)
  const within = (css, ms = 90000) => until(css, async () => { for (const f of p.frames()) if (await Promise.race([f.locator(css).count().catch(() => 0), pause(2000)])) return f; return null; }, ms, { every: 300 }).catch(async e => { say("on the page:", (await Promise.all(p.frames().map(f => Promise.race([f.evaluate(() => document.body.innerText.slice(-500)).catch(() => ""), pause(1500)])))).join(" || ").replace(/\n+/g, " | ")); await shot(p, "stuck"); throw e; });
  const page = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  return { p, go, within, page };
};
// (In the page: a message from the node that names one of these lists is handed on `ms` later.)
const holding = ({ ids, ms }) => {
  const names = ids.map(x => x.match(/../g).map(b => parseInt(b, 16)));
  const has = u => names.some(n => { for (let i = u.indexOf(n[0]); i >= 0; i = u.indexOf(n[0], i + 1)) if (n.every((b, k) => u[i + k] === b)) return true; return false; });
  const Own = window.WebSocket;
  window.WebSocket = class extends Own {
    constructor(...a) {
      super(...a);
      this.addEventListener("message", e => {
        if (e.later || !(e.data instanceof ArrayBuffer) || !has(new Uint8Array(e.data))) return;
        e.stopImmediatePropagation();
        window.__heldBack = (window.__heldBack ?? 0) + 1;
        setTimeout(() => this.dispatchEvent(Object.assign(new MessageEvent("message", { data: e.data }), { later: true })), ms);
      });
    }
  };
};
const A = await open(17691, "17691");
await A.go("/chat");
const me = await A.page().evaluate(async () => ((await (await app.require("auth")).check()) ? (await app.require("space")).me() : null)).catch(() => null);
if (!me) await register({ p: A.p, f: A.p.frameLocator("#app"), ev: (fn, arg) => A.page().evaluate(fn, arg) }, `${fresh}-Ann`, { say, called: "Ann" });
const ids = await A.page().evaluate(async () => {
  const index = await app.require("index");
  const months = Array.from({ length: index.monthsKept() }, (_, i) => index.monthBefore(index.monthOf(), i));
  return Promise.all(["template", "website"].flatMap(d => months.map(m => index.pointersId(`discover:${d}:${m}`))));
});
const S = await open(17691, "17691-slow", ids);
const V = await open(17692, "17692-slow", ids);
const LOOKING = /Looking for|Still looking/;

// WHAT IS ON AN APP's PAGE, by the moment it was first so (ms from its opening).
async function watched(who, hash, css, want, ms = 120000) {
  await who.p.goto("about:blank");
  const t0 = Date.now();
  await who.p.goto(`${base(who === V ? 17692 : 17691)}#${hash}`);
  const at = {};
  const text = async () => {
    for (const f of who.p.frames()) {
      const x = await Promise.race([f.locator(css).first().innerText({ timeout: 400 }).catch(() => null), pause(1500).then(() => null)]);
      if (x) return x;
    }
    return "";
  };
  for (;;) {
    const x = await text();
    for (const [k, is] of Object.entries(want)) if (!(k in at) && is(x)) (at[k] = Date.now() - t0), say("  ", hash, k, at[k]);
    if (Object.keys(want).every(k => k in at)) break;
    if (Date.now() - t0 > ms) { say("   shown at the end:", x.slice(0, 300)); break; }
    await pause(150);
  }
  at.held = (await Promise.all(who.p.frames().map(f => Promise.race([f.evaluate(() => window.__heldBack ?? 0).catch(() => 0), pause(1500).then(() => 0)])))).reduce((a, n) => a + n, 0);
  return at;
}
const make = (kind, title, audience, meta) => A.page().evaluate(async o => (await app.require("items")).submit({ body: "", files: [], ...o }), { kind, title, audience, meta });
const PAGES = [
  { hash: "/discover/templates", css: ".tp", kind: "template", none: /No templates here/, meta: { app: "builder", what: "site" } },
  { hash: "/discover/builder", css: ".bl", kind: "website", none: /No websites here/, meta: { address: SITE } },
];
for (const { hash, css, kind, none } of PAGES) {
  const it = await watched(V, hash, css, { looking: x => LOOKING.test(x) && /Hot/.test(x), answered: x => /^(Templates|Websites)\n/.test(x) && !LOOKING.test(x), ...(FRESH ? { none: x => none.test(x) } : {}) });
  check(`${kind}: the lists were late`, it.held >= 1 && !(it.answered < HOLD), it);
  check(`${kind}: the page is there at once, and says it is looking`, it.looking < SOON, it);
  check(`${kind}: it says what there is once the lists have answered, not one after another`, it.answered < 2 * HOLD - 5000 && (!FRESH || it.none <= it.answered + 1000), it);
}
for (const { hash, css, kind, meta } of PAGES) {
  await make(kind, `Mine ${kind} ${fresh}`, "public", meta);
  await make(kind, `Secret ${kind} ${fresh}`, "private", meta);
  const mine = x => x.includes(`Mine ${kind} ${fresh}`);
  let leaked = false;
  const own = await watched(S, hash, css, { mine, looking: x => ((leaked ||= x.includes("Secret")), mine(x) && LOOKING.test(x)), done: x => mine(x) && !LOOKING.test(x) });
  if (kind === "template") await shot(S.p, "own-at-once");
  check(`${kind}: one's own is there at once, others' still looked for`, own.mine < SOON && own.looking < SOON && own.done > HOLD - 2000, own);
  check(`${kind}: nothing private among them`, !leaked, leaked);
  const theirs = await watched(V, hash, css, { looking: x => LOOKING.test(x), arrived: x => mine(x), done: x => mine(x) && !LOOKING.test(x) });
  check(`${kind}: somebody else's is added as it arrives`, theirs.looking < SOON && theirs.done > HOLD - 2000, theirs);
}
await b.close();
say("RESULT", fails.length ? `FAIL ${fails.join("; ")}` : "PASS");
process.exit(fails.length ? 1 : 0);
