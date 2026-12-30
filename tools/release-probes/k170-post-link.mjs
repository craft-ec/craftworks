// A POST OPENED BY ITS OWN LINK while its writer's posts are still on their way (`items-one` get, `where.opening`; 12-29,
// live: a public Board post said "This post is not there" to a visitor, though it opened from Home): the answers about the
// writer's card and posts are held back `HOLD` ms on their way to a visitor's page. The page says that it is still looking,
// never "not there", and shows the post as it arrives; so does one whose writer's card no longer lists their posts. One that
// was never made is said to be not there once its writer's posts have answered.
//   node k170-post-link.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, register, holding } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url);
const [fresh] = process.argv.slice(2);
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [];
const check = (what, ok, got) => (say(ok ? "PASS" : "FAIL", what, ok ? "" : JSON.stringify(got)?.slice(0, 600)), ok || fails.push(what));
const pause = ms => new Promise(r => setTimeout(r, ms));
const HOLD = 20000;
const frame = p => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
async function open(port, name, hash, held = null) {
  const p = await (await b.newContext({ viewport: { width: 1200, height: 900 } })).newPage();
  if (held) await p.addInitScript(holding, { ids: held, ms: HOLD });
  await traced(p, name, TRACE);
  p.on("pageerror", e => check("no error on the page", false, e.message));
  p.t0 = Date.now();
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${Date.now()}#${hash}`);
  if (!held) await pageReady(p);
  return p;
}
const A = await open(17691, "17691", "/chat");
const ev = (fn, arg) => frame(A).evaluate(fn, arg);
await register({ p: A, f: A.frameLocator("#app"), ev }, `${fresh}-Ann`, { say, called: "Ann" });
const make = (title, meta = {}) => ev(async o => (await app.require("items")).submit({ kind: "post", audience: "public", files: [], ...o }), { title, body: `The words of ${title}`, meta });
await make(`River ${fresh}`);
const { ref, posts, card } = await ev(async title => {
  const [items, space, storage, node] = await Promise.all(["items", "space", "storage", "node"].map(n => app.require(n)));
  const acc = await space.account.strict();
  const idOf = async n => node.hex((await storage.publicTail(n, acc.shared)).id);
  const it = (await items.list({ from: { mine: true }, kinds: ["post"] }).catch(() => [])).find(x => x.title === title);
  return { ref: it?.ref, posts: await idOf("posts"), card: await idOf("card") };
}, `River ${fresh}`);
say("the post", ref, "its writer's posts", posts.slice(0, 8), "card", card.slice(0, 8));
const did = ref.slice(0, ref.lastIndexOf("/"));

// WHAT THE PAGE SAYS, by the moment it was first so (ms from its opening).
async function watched(p, want, stop, ms = 90000) {
  const at = {};
  for (;;) {
    const x = (await Promise.all(p.frames().map(f => Promise.race([f.evaluate(() => document.body.innerText).catch(() => ""), pause(1500).then(() => "")])))).join("\n");
    for (const [k, is] of Object.entries(want)) if (!(k in at) && is.test(x)) (at[k] = Date.now() - p.t0), say("  ", k, at[k]);
    if (stop in at) return at;
    if (Date.now() - p.t0 > ms) return say("   shown at the end:", x.slice(-300).replace(/\n+/g, " | ")), at;
    await pause(150);
  }
}
const WANT = { looking: /Still looking for it/, gone: /not there|not here/, shown: new RegExp(`The words of River ${fresh}`) };
const page = (app, r = ref) => `/${app}/u/${did}/p/${r}`;
for (const [what, app, held, port] of [["Board, its writer's posts late", "board", [posts], 17692], ["Board, their card and posts late", "board", [card, posts], 17692], ["Blog, their posts late", "blog", [posts], 17692]]) {
  const p = await open(port, `${port}-${app}`, page(app), held);
  const at = await watched(p, WANT, "shown");
  check(`${what}: it says that it is still looking`, at.looking < HOLD, at);
  check(`${what}: never said to be not there`, !("gone" in at), at);
  check(`${what}: the post is shown as it arrives, whatever else is late`, at.shown >= HOLD - 2000 && at.shown < HOLD + 6000, at);
  await p.close();
}
const none = await watched(await open(17692, "17692-none", page("board", `${did}/t0my8tfpp0000000`)), WANT, "gone");
check("one never made is said to be not there", none.gone < 60000, none);
// A CARD that lost its `posts` (k117).
await ev(async () => (await (await app.require("storage")).publicTail("card", (await (await app.require("space")).account.strict()).shared)).put("posts", "", false));
await pause(5000);
const lost = await watched(await open(17692, "17692-lost", page("board")), WANT, "shown", 60000);
check("one whose writer's card does not list their posts opens", "shown" in lost && !("gone" in lost), lost);
await b.close();
say("RESULT", fails.length ? `FAIL ${fails.join("; ")}` : "PASS");
process.exit(fails.length ? 1 : 0);
