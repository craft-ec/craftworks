// A POST OPENED BY ITS LINK, first thing on a page (`item-page`): its votes and reactions are the post's, as they come, not what
// had come when it was drawn. Three people on fx vote on Aina's post, two comment, one reacts; Vera (fz) and a visitor open it by its link.
// A vote cast there counts at once and stays.
//   node k153-votes-by-link.mjs <fresh>        (fresh nodes)
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : JSON.stringify(got)?.slice(0, 700)), ok || fails.push(what));
async function open(port, hash) {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 })).newPage();
  await traced(p, `${port}-${hash.replace(/\W+/g, "")}`, TRACE);
  p.on("pageerror", e => check(`no error on the page (${port})`, false, e.message));
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  await pageReady(p);
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  const u = { p, f: p.frameLocator("#app"), ev: (fn, arg) => fr().evaluate(fn, arg) };
  return u;
}
let last = null;
const as = async (name, does) => {
  const u = last ?? (last = await open(17691, "#/chat"));
  if (await u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false)) {
    await u.ev(async () => (await app.require("auth")).logout()).catch(() => {});
    await u.p.reload();
    await pageReady(u.p);
  }
  const did = await register(u, `${fresh}${name.length}${name.charCodeAt(0)}${name.charCodeAt(1)}`, { say, called: name, ms: 60000 });
  await does(u);
  say(name, "done");
  return did;
};

const V = await open(17693, "#/chat");
await register(V, `${fresh}777`, { say, called: "Vera", ms: 60000 });
let ref = null;
await as("Aina", async u => { ref = await u.ev(async () => (await app.require("items")).submit({ kind: "post", title: "Which bread?", body: "What should I bake?", audience: "public" })); });
for (const name of ["Dan", "Eli", "Fay"])
  await as(name, u => u.ev(async ([ref, name]) => {
    const items = await app.require("items");
    await items.vote(ref, 1);
    if (name !== "Fay") await items.comment(ref, ref, `from ${name}`);
    else await items.signal(ref, "react", (await app.require("signals")).of("react").choices[0], { on: true });
  }, [ref, name]));

// (What the row under the post says: its votes, how many comments, its reactions.)
const row = async p => (await Promise.all(p.frames().map(f => f.evaluate(() => [...document.querySelectorAll(".cw-acts")].slice(0, 1).map(e => ({ votes: e.querySelector(".cw-votes .n")?.innerText, mine: e.querySelector(".cw-votes .up")?.ariaPressed, comments: e.querySelector("button.count span")?.innerText, reacts: [...e.querySelectorAll(".cw-reacts .chip:not([title])")].map(x => x.innerText.trim()).join() }))).catch(() => [])))).flat()[0];
async function byLink(who, ctx, app = "board") {
  const p = await ctx.newPage();
  await traced(p, `link-${who}`, TRACE);
  await p.goto(`http://127.0.0.1:17693/v1/contract/web/${SITE}/?fresh=${fresh}#/discover/${app}/p/${ref}`);
  const t0 = Date.now();
  const seen = [];
  await until("its votes", async () => { const x = await row(p); if (x && JSON.stringify(x) !== JSON.stringify(seen.at(-1)?.x)) seen.push({ at: Date.now() - t0, x }); return x?.votes === "3" && x.comments === "2" && x.reacts.endsWith("1"); }, 20000, { every: 100 }).catch(() => null);
  say(who, JSON.stringify(seen));
  const x = seen.at(-1)?.x;
  check(`${who}, by its link: three votes, two comments, a reaction`, x?.votes === "3" && x.comments === "2" && x.reacts.endsWith("1"), x);
  return p;
}
const p = await byLink("Vera", V.p.context());
await byLink("a visitor", await b.newContext());
await byLink("a visitor, in Blog", await b.newContext(), "blog");
// HER OWN VOTE: counted at once, and not taken back by what is read after it.
for (const f of p.frames()) if (await f.locator(".cw-votes .up").first().isVisible().catch(() => false)) { await f.locator(".cw-votes .up").first().click(); break; }
const said = [];
for (let i = 0; i < 40; i++) { const x = await row(p); const now = `${x?.votes} ${x?.mine}`; if (now !== said.at(-1)) said.push(now); await p.waitForTimeout(150); }
check("her vote counts at once and stays", said.at(-1) === "4 true" && (said.length === 1 || said.join() === "3 false,4 true"), said);
say("her vote, as it was shown:", said.join(", "));
// READ AGAIN ONLY AS SOMETHING ARRIVES: nothing drawn over and over on a page left alone.
let drawn = 0;
for (const f of p.frames()) drawn += await f.evaluate(async () => { const t = document.querySelector(".cw-cm .tree"); if (!t) return 0; let n = 0; const o = new MutationObserver(() => (n += 1)); o.observe(t, { childList: true }); await new Promise(r => setTimeout(r, 6000)); o.disconnect(); return n; }).catch(() => 0);
check("a page left alone is not drawn over and over", drawn <= 2, drawn);
say("RESULT", fails.length ? `FAIL ${fails.join("; ")}` : "PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
