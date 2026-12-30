// K184 THE SPACES APP LISTS EVERY PUBLIC SPACE (onlyabrak, 30 Dec 2026: "Space app should show all public space"), whatever
// apps it has and however one gets in; never a private one. A (fx) makes three spaces: one anyone may join, one anyone may
// see and none join, one private. A visitor (fz) finds the two at `#/spaces`, with no login asked, and opens one. B (fy),
// logged in, finds them under their own spaces and joins one there. A makes one private again: a page opened after does not list it.
//   node k184-all-public.mjs <fresh>      (SHOTS=<folder>: pictures)
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, traced, traceDir, pageReady, until, register } = await import(new URL("./trace.mjs", import.meta.url));
const TRACE = traceDir(import.meta.url), SHOTS = process.env.SHOTS, fresh = process.argv[2] ?? String(Date.now()).slice(-6);
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const fails = [], check = (what, ok, saw) => { say(ok ? "PASS" : "FAIL", what, saw === undefined ? "" : JSON.stringify(saw).slice(0, 600)); if (!ok) fails.push(what); };
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
async function open(port, hash, more = {}) {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1, ...more })).newPage();
  await traced(p, `${port}-${more.viewport ? "phone" : "page"}`, TRACE);
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/?fresh=${fresh}${hash}`);
  if (port !== 17693) await pageReady(p); // (it presses Log in for a probe that wants the dialog: not for a visitor)
  const f = p.frameLocator("#app"), fr = () => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc");
  const u = { p, f, ev: (g, a) => fr().evaluate(g, a), go: h => u.ev(h => { location.hash = h; }, h), shot: name => SHOTS && p.screenshot({ path: `${SHOTS}/${name}.png` }) };
  // (An earlier run's account still logged in on that node: out first.)
  if (port !== 17693 && (await u.ev(async () => !!(await (await app.require("auth")).check())).catch(() => false))) {
    await u.ev(async () => (await app.require("auth")).logout()).catch(() => {});
    await p.reload();
    await pageReady(p);
  }
  // Every card of the list: its name, its words, where it leads, its buttons.
  u.cards = () => u.ev(() => [...document.querySelectorAll(".sa .cw-find .space")].map(c => ({ name: c.querySelector(".name").innerText, href: c.querySelector(".name").getAttribute("href"), says: c.querySelector(".what").innerText.replace(/\s+/g, " "), does: [...c.querySelectorAll(".do :is(button, a)")].map(x => x.innerText) })));
  return u;
}
const lists = (u, names, ms = 240000) => until("the list", async () => { const c = await u.cards(); return names.every(n => c.some(x => x.name.includes(n))) && c; }, ms, { every: 1000 }).catch(() => u.cards());
const of = (cards, name) => cards.find(c => c.name.includes(name));
try {
  const A = await open(17691, "#/settings");
  await register(A, `${fresh}1`, { say });
  const make = (name, read, join, about) => A.ev(async ([name, read, join, about]) => {
    const [space, roles, conv] = await Promise.all(["space", "roles", "conversation"].map(n => app.require(n))), sp = await space.create("server", name), r = await roles.of(sp);
    await r.settled;
    if (read) await r.act({ act: "policy", path: "", action: "read", who: "anyone" });
    if (join) await conv.setJoin(sp, "open");
    if (about) await r.act({ act: "config", app: "space", key: "about", value: about });
    return sp.id;
  }, [name, read, join, about]);
  const [free, seen, shut] = [`Garden club ${fresh}`, `Town news ${fresh}`, `Family ${fresh}`];
  const ids = { free: await make(free, true, true, "Seeds, plants and advice."), seen: await make(seen, true, false), shut: await make(shut, false, false) };
  say("made", JSON.stringify(ids));

  const V = await open(17693, "#/spaces");
  let c = await lists(V, [free, seen]);
  check("a visitor finds both public spaces in Spaces", !!of(c, free) && !!of(c, seen), c);
  check("the private one is not there", !of(c, shut));
  check("no login is asked of the visitor", (await V.f.locator(".auth-dialog").count()) === 0);
  await V.shot("visitor");
  await V.f.locator(".sa .cw-find .name", { hasText: seen }).click();
  const page = await until("its page", () => V.ev(n => { const t = document.querySelector(".sa")?.innerText ?? ""; return !document.querySelector(".cw-find") && t.includes(n) && t.replace(/\s+/g, " "); }, seen), 60000).catch(() => null);
  check("a click opens the space's own page", !!page, page);

  const B = await open(17692, "#/spaces");
  await register(B, `${fresh}2`, { say });
  await B.go("#/spaces");
  c = await lists(B, [free, seen]);
  check("someone logged in finds both, under their own spaces", !!of(c, free) && !!of(c, seen) && !of(c, shut), c);
  check("the open one can be joined there, the other followed", of(c, free)?.does.includes("Join") && !of(c, seen)?.does.includes("Join") && of(c, seen)?.does.includes("Follow"));
  await B.shot("logged-in");
  await B.f.locator(".sa .cw-find .space", { hasText: free }).getByRole("button", { name: "Join" }).click();
  const joined = await until("joined", async () => { const x = of(await B.cards(), free); return x?.does.includes("Open") && x; }, 300000, { every: 1000 }).catch(() => null);
  check("joined there, the card says Open", !!joined, joined ?? await B.cards());
  const own = await until("among their own", () => B.ev(n => document.querySelector(".sa .cw-rows")?.innerText.includes(n), free), 60000).catch(() => false);
  check("and it is among their own", own);
  const says = await until("in it", async () => { const x = of(await B.cards(), free); return /you are in it/.test(x?.says) && x.href === `#/s/${ids.free}` && x; }, 60000).catch(() => null);
  check("the card says they are in it and leads into it", !!says, says ?? of(await B.cards(), free));
  await B.shot("joined");
  // (Typing in a form is not lost as the list is drawn again.)
  await B.f.locator(".sa input[name=name]").fill("half a name");
  await A.ev(async id => { const sp = (await (await app.require("space")).mine()).find(s => s.id === id), r = await (await app.require("roles")).of(sp); await r.act({ act: "policy", path: "", action: "read", who: "members" }); }, ids.seen);
  // (A page opened after, as k102-made-private: one already open does not follow the acts of spaces it is not in.)
  const gone = await until("gone", async () => {
    const W = await open(17693, "#/spaces"), c = await lists(W, [free], 20000);
    await W.p.context().close();
    return of(c, free) && !of(c, seen);
  }, 240000, { every: 3000 }).catch(() => false);
  check("made private again, a page opened after does not list it", gone);
  check("what was being typed stayed", (await B.f.locator(".sa input[name=name]").inputValue()) === "half a name");

  // THE APPS' OWN PAGE of it is as it was.
  await V.go("#/discover/chat/spaces");
  await V.go("#/discover/board/spaces");
  const own2 = await until("Board's page", () => V.ev(() => document.querySelector(".cw-find h1")?.innerText.includes("Find spaces") && document.querySelector(".cw-find").innerText), 60000).catch(() => null);
  check("an app's own Find spaces still opens", !!own2, own2);
  if (SHOTS) {
    const P = await open(17693, "#/spaces", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await lists(P, [free]);
    await P.shot("phone");
  }
} catch (e) { say("ERR", e.message.slice(0, 600)); fails.push("it stopped"); }
say("RESULT", fails.length ? `FAIL ${fails.join("; ")}` : "PASS");
await b.close();
process.exit(fails.length ? 1 : 0);
