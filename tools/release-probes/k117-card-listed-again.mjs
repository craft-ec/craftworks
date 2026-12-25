// A CARD THAT LOST `posts` IS LISTED AGAIN BY ITS OWNER's NEXT PAGE, on fx and fy (12-25: a new account's page listed its
// first post on the card and the account's node wrote the card over it, from an older copy — k118-first-post; nobody else
// read those posts until the owner's next one). The row taken off as such a node left it; the owner opens the app and does
// nothing: the card lists the posts again, and another person reads them.
//   node k117-card-listed-again.mjs <fresh>
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register, CROSS_DEVICE_MS } = await import(new URL("./trace.mjs", import.meta.url));
const t0 = Date.now();
let failed = 0;
const say = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(0) + "s", ...a);
const check = (w, ok, d) => (ok || failed++, say(ok ? "ok    " : "FAILED", w, d === undefined ? "" : JSON.stringify(d).slice(0, 500)));
const b = await chromium.launch({ executablePath: process.env.CHROME });
const fresh = process.argv[2] ?? String(Date.now()).slice(-6);
let pages = 0;
async function page(port) {
  const p = await (await b.newContext()).newPage();
  const u = { p, port };
  await traced(p, `${port}-${++pages}`, traceDir(import.meta.url));
  setInterval(() => p.evaluate(() => [...(document.getElementById("__freenet_perm_overlay")?.querySelectorAll("button") ?? [])].find(x => x.innerText.trim() === "Allow")?.click()).catch(() => {}), 2000).unref();
  const fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  u.f = p.frameLocator("#app");
  u.ev = (g, a) => fr().evaluate(g, a);
  u.go = async h => {
    await p.goto("about:blank");
    await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${Date.now()}${h}`);
    await pageReady(p);
  };
  await u.go("#/settings");
  return u;
}
const own = u => u.ev(async () => (await (await app.require("storage")).publicTail("card", (await (await app.require("space")).account.strict()).shared)).rows().filter(r => r.value).map(r => r.key));
const R = await page(17691);
// What another person finds: the card's rows, and the posts.
const seen = did => R.ev(async did => {
  const d = await app.require("directory");
  const rows = async n => (await d.publicOf(did, n))?.rows().filter(r => r.value).map(r => r.key) ?? [];
  return { card: await rows("card"), posts: (await rows("posts")).length };
}, did).catch(e => ({ card: [], posts: 0, why: e.message.slice(0, 200) }));

const u = await page(17692);
const did = await register(u, fresh, { say: () => {} });
await u.ev(async () => void (await (await app.require("items")).submit({ title: "unlisted", body: "a post", kind: "post", audience: "public" })));
await until("its card lists posts", async () => (await own(u)).includes("posts"), 60000);
await u.ev(async () => (await (await app.require("storage")).publicTail("card", (await (await app.require("space")).account.strict()).shared)).put("posts", "", false));
check("(the card as an older build left it: no posts)", !(await own(u)).includes("posts"));
await u.go("#/");
const at = Date.now();
const again = await until("listed again", async () => (await own(u).catch(() => [])).includes("posts"), 90000).then(() => true, () => false);
check("its owner's next page lists the posts again, with no new post", again, { ms: Date.now() - at, card: await own(u) });
const found = await until("found", async () => (await seen(did)).posts > 0, CROSS_DEVICE_MS).then(() => true, () => false);
check("another person finds it then", found, await seen(did));
say(failed ? "RESULT FAIL" : "RESULT PASS");
process.exit(failed ? 1 : 0);
