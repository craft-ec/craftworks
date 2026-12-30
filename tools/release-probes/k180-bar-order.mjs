// THE BAR's OPEN APPS stay where they are (onlyabrak, 12-30: "do not move open app to the left. just maintain the arrangement
// as per open"): in the order they were opened, a new one last; one used again, from the bar, by its address or from the
// browser, moves none; one closed and opened again is last. All of them are there, and where there are more than fit, the
// bar scrolls and the one just opened is in sight. On a computer and on a phone, by a visitor (nothing pinned).
//   node k180-bar-order.mjs [port]        (one node with the site, nobody logged in on it; about 40 s; SHOTS=<dir>: pictures)
const { chromium } = await import(process.env.PLAYWRIGHT ?? `${process.env.HOME}/dev/atelier/node_modules/playwright-core/index.mjs`);
const { SITE, pageReady, until } = await import(new URL("./trace.mjs", import.meta.url));
const port = /^\d{5}$/.test(process.argv[2] ?? "") ? process.argv[2] : "17691"; // (run.sh gives every probe the run's id: not a port.)
const b = await chromium.launch({ headless: true, executablePath: process.env.CHROME });
const bad = [], errors = [];
const check = (what, ok, got) => (console.log(ok ? "ok    " : "FAILED", what, ok || got === undefined ? "" : JSON.stringify(got).slice(0, 500)), ok || bad.push(what));
const FIRST = ["chat", "board", "video", "audio", "image", "wiki"];
async function run(label, opts, touch) {
  const p = await (await b.newContext(opts)).newPage();
  p.on("pageerror", e => errors.push(`${label}: ${e.message}`));
  const f = p.frameLocator("#app");
  await p.goto(`http://127.0.0.1:${port}/v1/contract/web/${SITE}/#/`);
  await pageReady(p);
  const ev = (g, a) => p.frames().find(x => x !== p.mainFrame() && x.url() !== "about:srcdoc").evaluate(g, a);
  await f.locator(".cw-dock .browser").waitFor({ timeout: 60000 });
  // What stands on the bar: the open apps, each with its place on it, and the one lit.
  const bar = () => ev(() => {
    const on = [...document.querySelectorAll(".cw-dock > a")].slice(1);
    return { names: on.map(a => a.ariaLabel), at: on.map(a => a.offsetLeft), here: on.find(a => a.classList.contains("here"))?.ariaLabel ?? null };
  });
  const name = app => ev(r => app.apps.find(a => a.route === `/${r}`).name, app);
  const lit = n => until(`${n} lit`, async () => (await bar()).here === n, 20000);
  const names = [];
  for (const app of FIRST) {
    await ev(a => (location.hash = `#/discover/${a}`), app);
    names.push(await name(app));
    await lit(names.at(-1));
  }
  let was = await bar();
  const same = async (what, want = was) => { const now = await bar(); check(`${label}: ${what}`, JSON.stringify([now.names, now.at]) === JSON.stringify([want.names, want.at]), [want, now]); };
  check(`${label}: six opened: all there, as they were opened`, was.names.join() === names.join(), was);
  for (const n of [names[3], names[0], names[5], names[1]]) {
    const icon = f.locator(`.cw-dock > a[aria-label="${n}"]`);
    await (touch ? icon.tap() : icon.click());
    await lit(n);
    await same(`${n} pressed: nothing moves`);
  }
  await ev(() => (location.hash = "#/discover/video"));
  await lit(names[2]);
  await same("one opened again by its address: nothing moves");
  await f.locator(".cw-dock .browser").click();
  await f.locator(".cw-viewer .all .tile a").filter({ hasText: new RegExp(`^${names[4]}$`) }).first().click();
  await lit(names[4]);
  await same("one opened again from the browser: nothing moves");
  await f.locator(".cw-dock > a").first().click();
  await until("Home", async () => (await bar()).here === null, 20000);
  await same("Home: nothing moves");
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/bar-${label}.png` });
  await ev(() => dispatchEvent(new CustomEvent("craftworks:close-app", { detail: { route: "/board" } })));
  check(`${label}: one closed: gone, the others as they were`, (await bar()).names.join() === names.filter(n => n !== names[1]).join(), await bar());
  await ev(() => (location.hash = "#/discover/board"));
  await lit(names[1]);
  check(`${label}: …opened again: last`, (await bar()).names.join() === [...names.filter(n => n !== names[1]), names[1]].join(), await bar());
  // MANY: every app there is.
  await p.setViewportSize({ width: Math.min(opts.viewport.width, 700), height: opts.viewport.height });
  const all = await ev(() => app.apps.filter(a => (a.views ?? []).includes("public")).map(a => a.name + "|" + a.route));
  for (const x of all) {
    const [n, r] = x.split("|");
    await ev(r => (location.hash = `#/discover${r}`), r);
    await until(`${n} lit`, async () => (await bar()).here === n, 20000).catch(() => null);
    const got = await ev(() => { const d = document.querySelector(".cw-dock"), h = d.querySelector(".here")?.getBoundingClientRect(), r = d.getBoundingClientRect(); return h && { ok: h.left >= r.left - 1 && h.right <= r.right + 1, page: document.documentElement.scrollWidth <= innerWidth, bar: r.right <= innerWidth + 1 && r.left >= 0 }; });
    if (!got?.ok || !got.page || !got.bar) check(`${label}: ${n}, among many: in sight`, false, got);
  }
  const many = await bar();
  check(`${label}: ${many.names.length} open: each there once`, many.names.length >= all.length && new Set(many.names).size === many.names.length, many.names);
  // (Scrolled part way: the one pressed stays under the finger.)
  await ev(() => (document.querySelector(".cw-dock").scrollLeft = 200));
  const seen = n => ev(n => Math.round(document.querySelector(`.cw-dock > a[aria-label="${n}"]`).getBoundingClientRect().left), n);
  const mid = await ev(() => { const w = innerWidth / 2; return [...document.querySelectorAll(".cw-dock > a")].find(a => a.getBoundingClientRect().left > w - 40).ariaLabel; });
  const before = await seen(mid);
  const icon = f.locator(`.cw-dock > a[aria-label="${mid}"]`);
  await (touch ? icon.tap() : icon.click());
  await lit(mid);
  check(`${label}: among many, scrolled: ${mid} pressed stays under the pointer`, Math.abs((await seen(mid)) - before) <= 1, [before, await seen(mid)]);
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/bar-${label}-many.png` });
}
try {
  await run("computer", { viewport: { width: 1280, height: 800 } }, false);
  await run("phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, true);
} catch (e) {
  check(`stopped: ${String(e?.message ?? e).split("\n")[0]}`, false);
}
check("no error on any page", !errors.length, errors);
await b.close();
console.log(bad.length ? `RESULT FAIL (${bad.length}): ${bad.join(" | ")}` : "RESULT PASS");
process.exit(bad.length ? 1 : 0);
