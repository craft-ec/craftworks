// THE WIKI's LOOK AND SEARCH (12-31, onlyabrak: "UI is dated"; "we need to have search bar too on the wiki page so that
// user don't feel lost"), on two nodes: someone's own wiki of one page, a public space's of many — by its owner, by someone
// outside the space. The search box is on every page but the one that makes a page; it finds titles and text, says so when
// there is none, opens what is chosen with the keyboard; the front page leads into a page's part; what a page could do
// before it still does (one part edited, a suggestion's way, history and restore, a link to a page not written).
//
//   node k189-wiki.mjs <fresh>        SHOTS=<folder>: pictures too
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
import { SITE, traced, traceDir, pageReady, until, register } from "./trace.mjs";
const DIR = traceDir(import.meta.url);
const RUN = process.argv[2] ?? Date.now().toString(36);
const T0 = Date.now(), log = (...a) => console.log(((Date.now() - T0) / 1000).toFixed(0).padStart(4), ...a);
const bad = [];
const check = (ok, what) => (log(ok ? "ok  " : "FAIL", what), ok || bad.push(what));
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
let n = 0;
async function open(port, hash) {
  const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage(), u = { p, port, f: p.frameLocator("#app") };
  await traced(p, `${port}-${++n}`, DIR);
  p.on("pageerror", e => bad.push(`page error: ${e.message.slice(0, 120)}`));
  u.frame = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  u.ev = (g, a) => u.frame().evaluate(g, a);
  // (The app draws in its own frame.)
  u.see = (sel, ms = 60000) => until(sel, async () => {
    for (const f of p.frames().slice(1)) { const l = f.locator(sel).first(); if (await l.isVisible().catch(() => false)) return l; }
    return null;
  }, ms, { every: 200 });
  u.gone = async sel => !(await u.see(sel, 1500).catch(() => null));
  u.to = h => u.ev(h => void (location.hash = h), h);
  u.at = () => u.ev(() => decodeURIComponent(location.hash));
  u.search = async q => { const i = await u.see(".wk-search input"); await i.fill(""); await i.pressSequentially(q); };
  u.shot = async name => process.env.SHOTS && p.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/${hash}`);
  return u;
}
let result = "FAIL";
try {
  const [a, c] = await Promise.all([[17691, "Ana"], [17692, "Ben"]].map(async ([port, called]) => {
    const u = await open(port, "#/settings");
    await pageReady(u.p);
    // (A node someone is logged in on, from a run before: logged out first.)
    if (await u.ev(async () => (await (await app.require("space")).me()))) {
      await u.ev(async () => void (await (await app.require("auth")).logout())).catch(() => null);
      await u.p.waitForTimeout(4000);
    }
    await register(u, "2468101", { called, say: () => {} });
    await until("the card", () => u.ev(async () => ((await (await app.require("directory")).publish()), true)), 180000);
    return u;
  }));
  const word = `zebra${RUN.replace(/\W/g, "")}`;
  const sid = await until("a public space", () => a.ev(async name => {
    const S = await app.require("space");
    const s = (await S.mine()).find(x => x.name === name) ?? (await S.create("server", name));
    const r = await (await app.require("roles")).of(s);
    await r.settled;
    await r.act({ act: "policy", path: "", action: "read", who: "anyone" });
    await r.enable("wiki", true);
    return s.id;
  }, `Wiki ${RUN}`), 180000, { every: 3000 });
  const errs = await a.ev(async ([sid, word]) => {
    const W = await app.require("wiki-pages");
    const sp = (await (await app.require("space")).mine()).find(s => s.id === sid);
    const out = [];
    const pages = [["Main page", `Welcome. See [[Fruit/Apples]] and [[Not yet]].\n\n## First\n${"A line of it.\n\n".repeat(40)}## Second\n${"More of it.\n\n".repeat(40)}`], ["Fruit/Apples", `Lead of apples.\n\n## Picking\nthe ${word} tree`], ...["Bees", "Compost", "Hens", "Water", "Wind", "Tools", "Gate"].map(t => [t, `About ${t}.`])];
    for (const [t, x] of pages) await (await W.of({ space: sp })).create(t, x).catch(e => out.push(e.message));
    await (await W.of({ who: "mine" })).create("Alone", `One page. ${word}\n\n## One\na\n\n## Two\nb`, { audience: "public" }).catch(e => out.push(e.message));
    return out;
  }, [sid, word]);
  check(!errs.length, `pages made ${errs.join("; ")}`);
  const W = `#/s/${sid}/wiki`;

  // 1. THE FRONT PAGE of a wiki of many pages, and into a part of a page from it.
  await a.to(W);
  await a.see(".wk .start h2 >> text=Main page");
  check(!!(await a.see(".wk .letters a >> text=Apples")) && !!(await a.see(".wk .want a >> text=Not yet")), "the front page: where to start, every page, what is to be written");
  await a.shot("front");
  await (await a.see(".wk .start nav a >> text=Second")).click();
  await a.see(".wk .open h1 >> text=Main page");
  check((await a.at()).startsWith(`${W}/t/Main page/part-`), "a part named on the front page opens its page");
  check(await until("the part marked", async () => (await (await a.see(".wk .toc a[aria-current]")).innerText()) === "Second", 10000).catch(() => false), "the part being read is marked in the contents");

  // 2. SEARCH, from the page being read.
  await a.search(word);
  const hit = await a.see(".wk .found a >> text=Fruit/Apples");
  check((await hit.innerHTML()).length > 0 && !!(await a.see(".wk .found mark")), "a word of a page's text finds it while another is read");
  await a.p.keyboard.press("ArrowDown");
  await a.p.keyboard.press("Enter");
  await a.see(".wk .open h1 >> text=Apples");
  check(await a.gone(".wk .found"), "opened with the keyboard, and the list of results put away");
  await a.search("nosuchword");
  check(!!(await a.see(".wk .found >> text=No page in")), "nothing found is said, under the box");
  await a.p.keyboard.press("Enter");
  await a.see(".wk .nothing");
  check((await a.at()) === `${W}/q/nosuchword` && !!(await a.see(".wk .nothing a >> text=Write")), "…and on a page of its own, with the way to write it");
  await a.search("apples");
  await a.p.keyboard.press("Escape");
  check(await a.gone(".wk .found"), "Escape puts the results away");
  await a.p.keyboard.press("Enter");
  check(!!(await a.see(".wk .entries .entry >> text=Fruit/Apples")), "Enter lists what was found");

  // 3. WHAT A PAGE COULD DO: one part edited, its history, a version restored.
  await a.to(`${W}/t/Fruit%2FApples`);
  await a.see(".wk .open h1 >> text=Apples");
  await (await a.see(".wk .sec:nth-child(2) > .edit")).click();
  await a.see(".wk .editing");
  await a.p.waitForTimeout(500);
  await (await a.see(".wk .editing .rich")).click();
  await a.p.keyboard.press("Control+End");
  await a.p.keyboard.type(" and the pear");
  await (await a.see(".wk .editing button >> text=Save")).click();
  check(!!(await a.see(".wk .sec >> text=and the pear")), "one part edited");
  await (await a.see(".wk .tools button >> text=History")).click();
  await (await a.see("dialog.wk-history button >> text=Restore")).click();
  await until("restored", async () => (await a.gone("dialog.wk-history")) && (await a.gone(".wk .sec >> text=and the pear")), 60000);
  check(true, "a version restored from its history");
  await a.to(`${W}/t/Not%20yet`);
  await (await a.see(".wk .open a >> text=Write it")).click();
  await a.see(".wk .cw-make input[name=title]");
  check(await a.gone(".wk-search"), "a page to write: opened with its title, no search box over what is being written");

  // 4. A WIKI OF ONE PAGE.
  await a.to("#/wiki");
  check(!!(await a.see(".wk .start h2 >> text=Alone")) && (await a.gone(".wk .letters")), "a wiki of one page opens with that page");
  await a.shot("one");

  // 5. SOMEONE OUTSIDE THE SPACE, on another node: its pages have their text, are searched, and are read only as before.
  await c.to(W);
  await until("the space's front page, with its words", async () => (await (await c.see(".wk .start .lead", 5000)).innerText()).includes("Welcome"), 120000, { every: 2000 });
  check(true, "from outside the space: the front page has its words");
  await c.search(word);
  await (await c.see(".wk .found a >> text=Fruit/Apples")).click();
  check(!!(await c.see(`.wk .sec >> text=the ${word} tree`)), "…a page found by its text, opened, its text there");

  // 6. EVERYONE: whose wikis, each page's first words, and the search over all of them.
  await c.to("#/discover/wiki");
  check(!!(await c.see(".wk .entry p >> text=About")), "Everyone: pages with their first words");
  await c.shot("everyone");
  await c.search(word);
  check(!!(await c.see(".wk .found a >> text=Alone")) && !!(await c.see(".wk .found a >> text=Fruit/Apples")), "Everyone's search finds pages of different wikis by their text");
  result = bad.length ? "FAIL" : "PASS";
} catch (e) {
  bad.push(e.message.slice(0, 160));
  log("stopped:", e.stack?.slice(0, 500));
  for (const [i, x] of b.contexts().entries()) await x.pages()[0]?.screenshot({ path: `${DIR}/k189-stopped-${i}.png` }).catch(() => null);
}
console.log(`RESULT ${result}${bad.length ? ` (${bad.length}): ${bad.slice(0, 6).join(" | ")}` : ""}`);
await b.close();
process.exit(result === "PASS" ? 0 : 1);
