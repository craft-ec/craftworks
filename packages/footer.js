// THE DOCK (the layout's footer), as macOS's: Home, the apps PINNED (your Home's pins, `app:<route>`; dropped here to
// pin, dragged out to unpin: `pin-drag`), then the apps
// OPEN this session — each a dot under it, and going back to it where you left it — and the APP VIEWER: the apps open,
// each where it was, and every app installed (Mission Control and Launchpad in one overlay; its ×, Esc or a click
// anywhere that is not an app closes it). Switching apps is here; the header names the app.
// (A new version of the app reaches an open page by itself: the loader loads it once nothing would be lost.)
export function mount(ctx, el) {
  // Every open page keeps the network's clock going (`beacon`: it extends the beacon when it stalls) — where the site
  // has the token's packages at all.
  if (!ctx.shaOf?.("beacon")) return mountDock(ctx, el);
  ctx.require("beacon").catch(e => ctx.log("beacon", { what: e.message ?? String(e) }));
  // …and publishes the current epoch's statement if nobody has (`statement`: anyone may).
  ctx.require("statement").catch(e => ctx.log("statement", { what: e.message ?? String(e) }));
  // …and witnesses what its stake is drawn for (`witness`: its member key, through its identity delegate).
  ctx.require("witness").catch(e => ctx.log("witness", { what: e.message ?? String(e) }));
  mountDock(ctx, el).catch(e => ctx.failed("footer", e, `the dock: ${e?.message ?? e}`));
}

async function mountDock(ctx, el) {
  el.innerHTML = `<style>@layer components {
    /* THE DOCK's BAR: the page ends at its line — nothing of the page behind the dock, no empty strip above it. */
    .cw-dock-bar { display: flex; justify-content: center; align-items: center; height: var(--cw-dock-h); box-sizing: border-box; background: var(--cw-chrome); }
    .cw-dock { position: relative; z-index: 45; display: flex; align-items: center; gap: 4px; max-width: 100%; }
    .cw-dock a, .cw-dock button { position: relative; flex: none; display: grid; place-items: center; padding: 0; width: 44px; height: 48px; font-size: 34px; line-height: 1;
      text-decoration: none; border: 0; background: none; cursor: pointer; border-radius: var(--cw-radius); color: inherit; }
    .cw-dock .up { transition: transform .12s; }
    .cw-dock a:hover .up, .cw-dock button:hover .up { transform: translateY(-3px); }
    .cw-dock .up { display: grid; place-items: center; width: 1em; height: 1em; }
    .cw-dock .up > .cw-i { width: 24px; height: 24px; }
    /* Open: a dot under it; the one on screen: a bar in its colour. */
    .cw-dock .open::after, .cw-dock .here::after { content: ""; position: absolute; bottom: 0; width: 4px; height: 4px; border-radius: 2px; background: var(--cw-muted); }
    .cw-dock .here::after { width: 18px; background: var(--cw-accent); }
    @media (prefers-reduced-motion: reduce) { .cw-dock .up { transition: none; } }
    /* The PINNED apps; with none, an empty place: where the first one goes. */
    .cw-dock .pins { display: flex; gap: 4px; }
    /* (Nothing pinned: its place shows only while an app is dragged to it.) */
    body:not(:has(.cw-pin-ghost)) .cw-dock .pins.none, body:not(:has(.cw-pin-ghost)) .cw-dock .pins.none + .sep { width: 0; margin: 0; border: 0; overflow: hidden; }
    .cw-dock .pins.none { box-sizing: border-box; width: 36px; height: 36px; margin: 0 4px; border: 1.5px dashed var(--cw-muted); border-radius: var(--cw-radius); opacity: .6; }
    .cw-pinning .cw-dock .pins.none { border-color: var(--cw-accent); opacity: 1; }
    .cw-dock .sep { width: 1px; align-self: stretch; margin: 10px 6px; background: var(--cw-line); }
    .cw-dock .tip { position: absolute; bottom: 54px; padding: 2px 8px; border-radius: var(--cw-radius-sm); background: var(--cw-surface); border: 1px solid var(--cw-line);
      font-size: var(--cw-text-xs); white-space: nowrap; pointer-events: none; opacity: 0; transition: opacity .1s; }
    .cw-dock a:hover .tip, .cw-dock button:hover .tip, .cw-dock a:focus-visible .tip { opacity: 1; }
    /* A PHONE: the ☰ of the side panel has the bar's left end (places-side), the dock the rest — it scrolls, never covers. */
    @media (max-width: 760px) { .cw-dock-bar { padding: 0 8px 0 56px; } .cw-dock { overflow-x: auto; scrollbar-width: none; gap: 2px; } .cw-dock .sep { margin-inline: 2px; } .cw-dock .tip { display: none; } }
    /* The page's TRACE is opened from the header while there are bars (its own button: only on a page with none). */
    #cw-trace:not(.on) { display: none; }
    .cw-viewer { position: fixed; inset: 0; z-index: 2147482500; background: color-mix(in srgb, var(--cw-bg) 70%, transparent); backdrop-filter: blur(18px);
      overflow: auto; padding: 48px 24px 120px; }
    .cw-viewer > .shut { position: sticky; top: -32px; z-index: 1; float: right; width: 44px; height: 44px; margin: -32px -8px 0 0; display: grid; place-items: center; border-radius: var(--cw-radius-pill); background: var(--cw-surface); box-shadow: var(--cw-shadow); }
    /* (Where the page already is: a button, looking as the links beside it.) */
    .cw-viewer .card, .cw-viewer .all button { font: inherit; text-align: left; cursor: pointer; }
    .cw-viewer .all button { border: 0; background: none; padding: 0; align-content: start; text-align: center; }
    .cw-viewer h3 { max-width: 1000px; margin: 0 auto 12px; font-size: var(--cw-text-xl); }
    .cw-viewer .open { max-width: 1000px; margin: 0 auto 32px; display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 14px; }
    .cw-viewer .card { display: grid; gap: 6px; padding: 16px; border-radius: var(--cw-radius); background: var(--cw-surface); border: 1px solid var(--cw-line);
      box-shadow: var(--cw-shadow); text-decoration: none; color: inherit; }
    .cw-viewer .card small { color: var(--cw-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .cw-viewer .card.here { outline: 2px solid var(--cw-accent); }
    .cw-viewer .cats h4 { max-width: 1000px; margin: 18px auto 10px; color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-viewer .all { max-width: 1000px; margin: 0 auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 18px 8px; }
    .cw-viewer .all a, .cw-viewer .all button { display: grid; justify-items: center; gap: 6px; text-decoration: none; color: inherit; font-size: var(--cw-text-sm); }
    .cw-viewer .foot { max-width: 1000px; margin: 32px auto 0; display: flex; flex-wrap: wrap; gap: 8px; }
    .cw-viewer .none { max-width: 1000px; margin: 0 auto 32px; color: var(--cw-muted); }
  }</style><div class="cw-np-at"></div><div class="cw-dock-bar"><nav class="cw-dock" aria-label="Dock"></nav></div>`;
  const dock = el.querySelector(".cw-dock");
  // WHAT IS PLAYING, in its small window (`player-window`).
  ctx.background("footer: player-window", ctx.require("player-window").then(w => w.mount(el.querySelector(".cw-np-at"))));
  const { h, icon: line, appIcon } = await ctx.require("theme");
  const appOf = route => (ctx.apps ?? []).find(a => a.route === route);

  // THE APPS OPEN this session: each app's last place (its address), newest first.
  const open = new Map(); // route → { hash, at }
  const note = () => {
    const a = appOf(ctx.route);
    if (!a) return;
    open.delete(a.route);
    open.set(a.route, { hash: location.hash || ctx.entryOf(a), at: Date.now() });
  };
  const placeOf = hash => {
    const s = decodeURIComponent(String(hash).replace(/^#\/?/, ""));
    const m = /^s\/([0-9a-f]{8})/.exec(s);
    return m ? `in a space (${m[1]}…)` : s.includes("/p/") ? "an item" : s.split("/").slice(1).join(" / ") || "its start";
  };

  let pinned = new Set();
  let installed = null;
  let guest = false; // (nobody logged in: an app opens its public side)
  const icon = (a, { href, here, isOpen, label }) =>
    h("a", { href, className: `${isOpen ? "open" : ""} ${here ? "here" : ""}`.trim(), ariaLabel: label ?? a.name }, h("span", { className: "up" }, a.line ? line(a.line) : appIcon(a)), h("span", { className: "tip", textContent: label ?? a.name }));

  // PINNING (`pin-drag`), once it is loaded and someone is logged in. (No Pin button in the dock: Home's tiles have it.)
  let drag = null;
  const held = (a, el, kept) => (drag?.item(el, { ref: `app:${a.route}`, name: a.name, on: kept, kept, ghost: () => appIcon(a, 52) }), el);
  const pinsEl = h("span", { className: "pins" });

  function draw() {
    if (drag?.busy(draw)) return;
    const here = ctx.route;
    const pins = (ctx.apps ?? []).filter(a => pinned.has(a.route));
    // THE DOCK (owner 10-21): Home | the pinned apps | the LAST FOUR opened (not pinned) | the browser (every app).
    const recent = [...open.keys()].reverse().map(appOf).filter(a => a && !pinned.has(a.route)).slice(0, 4);
    pinsEl.classList.toggle("none", !pins.length);
    pinsEl.title = pins.length ? "" : "Drag an app here to pin it";
    pinsEl.replaceChildren(...pins.map(a => held(a, icon(a, { href: open.get(a.route)?.hash ?? ctx.entryOf(a), here: here === a.route, isOpen: open.has(a.route) }), true)));
    dock.replaceChildren(
      icon({ line: "home", name: "Home" }, { href: "#/", here: here === "/", label: "Home" }),
      ...(pins.length || drag ? [h("span", { className: "sep" }), pinsEl] : []),
      ...(recent.length ? [h("span", { className: "sep" })] : []),
      ...recent.map(a => held(a, icon(a, { href: open.get(a.route).hash, here: here === a.route, isOpen: true }), false)),
      h("span", { className: "sep" }),
      h("button", { type: "button", ariaLabel: "Browser: open apps and all apps", onclick: () => viewer() }, h("span", { className: "up" }, line("apps")), h("span", { className: "tip", textContent: "Browser" })),
    );
  }

  // THE APP VIEWER: the apps open (where each was), then every app installed. Drawn AT ONCE from the apps this page
  // knows; the installed list filled in when it answers (audit 10-13: a slow node's read held the overlay for minutes,
  // and each click stacked another). One at a time: opening it again closes the one before.
  let closeViewer = null;
  let byCategory = null;
  ctx.background("footer: app-icons", ctx.require("app-icons").then(m => (byCategory = m.byCategory)));
  function viewer() {
    closeViewer?.();
    note(); // (the app open, at the address it is at now: it may have changed its own since the page was shown)
    const v = h("div", { className: "cw-viewer", role: "dialog", ariaLabel: "Apps" });
    const close = () => (v.remove(), removeEventListener("keydown", onKey), removeEventListener("hashchange", close), removeEventListener("craftworks:address", drawAll), closeViewer === close && (closeViewer = null));
    const onKey = e => e.key === "Escape" && close();
    addEventListener("keydown", onKey);
    // (A choice moves the page — the loader takes `#` links before this overlay sees the click: closed on the move.)
    addEventListener("hashchange", close);
    closeViewer = close;
    // A CLICK ANYWHERE THAT IS NOT AN APP CLOSES IT (a guest's report, 12-28: only the bare edges did, and the headings
    // and the space between the apps, nearly all of it, did nothing).
    v.onclick = e => !e.target.closest("a, button") && close();
    // An app, by its address. The one the page is ALREADY at closes this instead: a link there moves nothing, so no
    // `hashchange` would come and the loader keeps the click (the same report: Chat, chosen in Chat, did nothing).
    const to = (href, props, ...inside) => (href === location.hash ? h("button", { type: "button", ...props, onclick: close }, ...inside) : h("a", { href, ...props }, ...inside));
    // ALL APPS, BY CATEGORY (`app-icons.byCategory`: the one grouping — Home's and the App Store's too).
    const tileOf = a => to(open.get(a.route)?.hash ?? ctx.entryOf(a, { guest }), {}, appIcon(a, 52), h("span", { textContent: a.name }));
    const grid = all => h("div", { className: "cats" }, ...(byCategory ? byCategory([...all]) : [["", [...all].sort((x, y) => x.name.localeCompare(y.name))]]).flatMap(([c, apps]) => [c ? h("h4", { textContent: c }) : null, h("div", { className: "all" }, ...apps.map(tileOf))]));
    const shut = h("button", { type: "button", className: "cw-flat shut", title: "Close", ariaLabel: "Close", onclick: close }, line("close"));
    const apps = h("div");
    v.append(shut, apps);
    let all = ctx.apps ?? [];
    const draw = () => {
      const openList = [...open.entries()].reverse().map(([route, o]) => [appOf(route), o]).filter(([a]) => a);
      apps.replaceChildren(
        h("h3", { textContent: "Open" }),
        openList.length
          ? h("div", { className: "open" }, ...openList.map(([a, o]) => to(o.hash, { className: `card ${a.route === ctx.route ? "here" : ""}` }, appIcon(a, 40), h("b", { textContent: a.name }), h("small", { textContent: placeOf(o.hash) }))))
          : h("p", { className: "none", textContent: "No app open yet." }),
        h("h3", { textContent: "All apps" }),
        grid(all),
        h("div", { className: "foot" }, h("button", { type: "button", className: "cw-btn", textContent: "Report a problem", onclick: () => (close(), ctx.background("footer: report", ctx.require("report").then(r => r.open({ from: "menu" })))) }), to("#/about", { className: "cw-btn" }, "About Craftworks")),
      );
    };
    // (An app may change its own address while this is open: which one the page is at is drawn again.)
    const drawAll = () => (note(), draw());
    addEventListener("craftworks:address", drawAll);
    draw();
    document.body.append(v);
    // (The focus in it: Esc reaches this page, not an app's frame that had the focus.)
    shut.focus({ preventScroll: true });
    if (installed) ctx.optional("footer: installed.list", installed.list(), () => null).then(got => got?.length && v.isConnected && ((all = got), draw()));
  }

  addEventListener("craftworks:route", () => (note(), draw()));
  // AN APP CLOSED (the header's ×): no longer among the open apps — the dock and the browser's OPEN list.
  addEventListener("craftworks:close-app", e => (open.delete(e.detail?.route), draw()));
  addEventListener("craftworks:installed", () => draw());
  note();
  draw();
  // Your Home's pins (the account's: the same on every device).
  const readPins = async () => {
    const p = await (await ctx.require("edge")).pins();
    guest = !!p.guest;
    if (p.guest || drag) return;
    drag = await ctx.require("pin-drag");
    drag.area(pinsEl, { over: el.querySelector(".cw-dock-bar") });
    const start = pinned;
    const read = () => {
      const on = new Set(drag.now(p.refs("app:")));
      const had = pinned;
      pinned = new Set((ctx.apps ?? []).map(a => a.route).filter(r => on.has(`app:${r}`)));
      draw();
      // (On a phone the dock scrolls: one just pinned is brought into sight.)
      const i = [...pinned].findIndex(r => !had.has(r));
      if (had !== start && i >= 0) pinsEl.children[i]?.scrollIntoView({ block: "nearest", inline: "nearest" });
    };
    drag.onChange(read);
    read();
  };
  ctx.background("footer: edge", readPins());
  addEventListener("craftworks:auth", () => ctx.background("footer: edge", readPins()));
  ctx.background("footer: installed", ctx.require("installed").then(i => (installed = i)));
}
