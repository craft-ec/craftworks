// THE DOCK (the layout's footer), as macOS's: Home, the apps PINNED (the account's pins, `app:<route>`; dropped here
// to pin, dragged out to unpin: `pin-drag`), then the apps
// OPEN this session — each a dot under it, and going back to it where you left it — and the BROWSER, over the
// whole page: every app installed, and in a tab beside them every widget Home can have (its ×, Esc or a click anywhere that
// is not one of them closes it). Picked up there, an app or a widget is carried to Home, the browser out of the way: an app
// dropped on the dock is pinned; an app or a widget dropped on Home is placed there. (The apps open are in the dock, not listed there
// again: owner 12-28.) Switching apps is here; the header names the app.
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
    .cw-viewer { position: fixed; inset: 0; z-index: 2147482500; background: color-mix(in srgb, var(--cw-bg) 82%, transparent); backdrop-filter: blur(18px);
      overflow: auto; overscroll-behavior: contain; box-sizing: border-box; padding: 40px var(--cw-space-5) 60px; }
    /* Something of it is being carried: out of the way, not gone (a finger's moves go to what it touched first). */
    .cw-viewer.away { opacity: 0; pointer-events: none; backdrop-filter: none; }
    .cw-viewer > .shut { position: sticky; top: -24px; z-index: 4; float: right; width: 44px; height: 44px; margin: -24px -8px 0 0; display: grid; place-items: center; border-radius: var(--cw-radius-pill); background: var(--cw-surface); box-shadow: var(--cw-shadow); }
    .cw-viewer > .what { max-width: 1000px; margin-inline: auto; }
    .cw-viewer h3 { margin: 0 0 var(--cw-space-1); font-size: var(--cw-text-xl); }
    .cw-viewer .tabs { display: flex; gap: var(--cw-space-5); margin: 0 52px var(--cw-space-3) 0; }
    .cw-viewer .tabs button { border: 0; border-bottom: 3px solid transparent; border-radius: 0; background: none; padding: 8px 0; min-height: 44px; font-size: var(--cw-text-xl); font-weight: 650; color: var(--cw-muted); }
    .cw-viewer .tabs button[aria-selected="true"] { color: var(--cw-fg); border-color: var(--cw-accent); }
    .cw-viewer .how { margin-block: 0; color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-viewer .cats h4 { margin: var(--cw-space-4) 0 var(--cw-space-1); color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-viewer .gets { list-style: none; margin: var(--cw-space-4) 0 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 290px), 1fr)); gap: var(--cw-space-3); }
    .cw-viewer .get { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: var(--cw-space-3); box-sizing: border-box; height: 100%; min-height: 88px; padding: var(--cw-space-3) var(--cw-space-4); border-radius: var(--cw-radius); background: var(--cw-surface); box-shadow: inset 0 0 0 1px var(--cw-line); cursor: grab; }
    .cw-viewer .get .sign, .cw-pin-ghost .sign { display: grid; place-items: center; font-size: 34px; }
    .cw-viewer .get .sign > .cw-i { width: 26px; height: 26px; margin: 4px; color: var(--cw-accent); }
    .cw-viewer .get p { margin: 0; color: var(--cw-muted); font-size: var(--cw-text-sm); line-height: 1.4; }
    .cw-get-ghost { display: flex; align-items: center; gap: var(--cw-space-3); padding: 12px 18px; border-radius: var(--cw-radius); background: var(--cw-surface); color: var(--cw-fg); font-weight: 600; }
    .cw-viewer .foot { margin-block: var(--cw-space-5) 0; display: flex; flex-wrap: wrap; gap: var(--cw-space-2); }
    @media (max-width: 640px) { .cw-viewer { padding-inline: var(--cw-space-3); } }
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
  let pinned = new Set();
  let installed = null;
  let guest = false; // (nobody logged in: an app opens its public side)
  const icon = (a, { href, here, isOpen, label }) =>
    h("a", { href, className: `${isOpen ? "open" : ""} ${here ? "here" : ""}`.trim(), ariaLabel: label ?? a.name }, h("span", { className: "up" }, a.line ? line(a.line) : appIcon(a)), h("span", { className: "tip", textContent: label ?? a.name }));

  // PINNING (`pin-drag`), once it is loaded and someone is logged in. (No Pin button in the dock: the app browser's tiles have it.)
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
      h("button", { type: "button", className: "browser", ariaLabel: "Browser: apps and widgets", onclick: () => browse() }, h("span", { className: "up" }, line("apps")), h("span", { className: "tip", textContent: "Browser" })),
    );
  }

  // THE BROWSER: every app installed, by category; and every widget (`home-board`), for whoever keeps a Home. Drawn AT
  // ONCE from the apps this page knows; the installed list, the pins and what is new filled in as they answer (audit 10-13:
  // a slow node's read held the overlay for minutes, and each click stacked another). One at a time: opening it again closes
  // the one before.
  let closeViewer = null;
  let icons = null;
  let activity = null;
  const redrawn = () => dispatchEvent(new CustomEvent("craftworks:browser-changed"));
  ctx.background("footer: app-icons", ctx.require("app-icons").then(m => (icons = m)));
  async function viewer(tab = "apps") {
    icons ??= await ctx.require("app-icons");
    const board = drag ? await ctx.require("home-board") : null; // (a visitor arranges nothing)
    if (!board) tab = "apps";
    closeViewer?.();
    note(); // (the app open, at the address it is at now: it may have changed its own since the page was shown)
    const v = h("div", { className: "cw-viewer", role: "dialog", ariaLabel: board ? "Apps and widgets" : "Apps" });
    const off = new AbortController();
    const on = (what, f) => addEventListener(what, f, { signal: off.signal });
    const close = () => (v.remove(), off.abort(), closeViewer === close && (closeViewer = null));
    closeViewer = close;
    const carried = () => v.classList.contains("away");
    on("keydown", e => e.key === "Escape" && !carried() && close());
    // (A choice moves the page — the loader takes `#` links before this overlay sees the click: closed on the move. But for
    // the move to Home while something is carried there.)
    on("hashchange", () => carried() || close());
    // A CLICK ANYWHERE THAT IS NOT AN APP CLOSES IT (a guest's report, 12-28: only the bare edges did, and the headings
    // and the space between the apps, nearly all of it, did nothing).
    v.onclick = e => !e.target.closest("a, button, .get") && close();
    // CARRIED (onlyabrak, 12-28: "browser still fullscreen but show the home when app or widget is drag to drop"): Home and
    // the dock come into view; let go where it does nothing, the browser is back.
    const carry = {
      lift: () => {
        v.classList.add("away");
        if (ctx.route !== "/" || ctx.sub) location.hash = "#/";
      },
      done: did => (did ? close() : v.classList.remove("away")),
    };
    // An app, by its address. The one the page is ALREADY at closes this instead: a link there moves nothing, so no
    // `hashchange` would come and the loader keeps the click (the same report: Chat, chosen in Chat, did nothing).
    const tileOf = a => {
      const href = open.get(a.route)?.hash ?? ctx.entryOf(a, { guest });
      // (Without dragging: on it, by Tab or a right click, Pin and beside it Home.)
      const id = `app${a.route}`;
      const pin = drag && (box => {
        const pinKey = drag.item(box, { ref: `app:${a.route}`, name: a.name, on: pinned.has(a.route), ghost: () => appIcon(a, 60), to: board.carry(id), ...carry });
        const home = h("button", { type: "button", className: "cw-pin-key", textContent: board.has(id) ? "Off Home" : "To Home", ariaLabel: board.has(id) ? `Take ${a.name} off Home` : `Put ${a.name} on Home`, onmousedown: e => e.preventDefault(), onclick: e => (e.stopPropagation(), board.set(id, !board.has(id))) });
        home.dataset.pin = `home:${id}`;
        const both = document.createDocumentFragment();
        both.append(pinKey, home);
        return both;
      });
      return { app: a, href, open: href === location.hash ? close : null, pin, count: a.counts && activity ? activity.total(a.counts) : 0 };
    };
    let all = ctx.apps ?? [];
    const group = ([c, apps]) => {
      const g = h("div", { className: "all" });
      icons.grid(g, apps.map(tileOf));
      return [h("h4", { textContent: c }), g];
    };
    const appsTab = () => [
      ...(drag ? [h("p", { className: "how" }, ...drag.how("an app", "to the bar or to Home to keep it there"))] : []), // (a visitor keeps nothing)
      h("div", { className: "cats" }, ...icons.byCategory(all).flatMap(group)),
      h("div", { className: "foot" }, h("button", { type: "button", className: "cw-btn", textContent: "Report a problem", onclick: () => (close(), ctx.background("footer: report", ctx.require("report").then(r => r.open({ from: "menu" })))) })),
    ];
    // A WIDGET: what it shows, and Add or Remove for whoever drags nothing.
    const sign = w => h("span", { className: "sign" }, w.app ? appIcon({ route: `/${w.app}` }) : line(w.pic));
    const widgetOf = w => {
      const act = h("button", { type: "button", className: w.on ? "cw-btn" : "cw-btn primary", textContent: w.on ? "Remove" : "Add", ariaLabel: `${w.on ? "Remove" : "Add"} ${w.name}`, onclick: () => board.set(w.id, !w.on) });
      act.dataset.w = w.id;
      const box = h("li", { className: "get" }, sign(w), h("div", {}, h("b", { textContent: w.name }), h("p", { textContent: w.note })), act);
      drag.item(box, { ref: `widget:${w.id}`, name: w.name, on: false, only: true, to: board.carry(w.id), ghost: () => h("div", { className: "cw-get-ghost" }, sign(w), w.name), ...carry });
      return box;
    };
    const widgetsTab = () => [
      h("p", { className: "how" }, ...drag.how("a widget", "to its place on Home")),
      h("ul", { className: "gets" }, ...board.list(r => all.some(a => a.route === r)).map(widgetOf)),
      h("div", { className: "foot" }, h("button", { type: "button", className: "cw-btn", textContent: "Put back the first widgets", onclick: () => board.reset() })),
    ];
    const TABS = [["apps", "Apps", appsTab], ["widgets", "Widgets", widgetsTab]];
    const pick = (id, focus) => ((tab = id), drawAll(), (v.scrollTop = 0), focus && v.querySelector("[aria-selected=true]").focus());
    const tabs = () => h("div", { className: "tabs", role: "tablist", onkeydown: e => /^Arrow(Left|Right)$/.test(e.key) && pick(tab === "apps" ? "widgets" : "apps", true) },
      ...TABS.map(([id, name]) => h("button", { type: "button", role: "tab", id: `cw-tab-${id}`, ariaSelected: String(id === tab), tabIndex: id === tab ? 0 : -1, textContent: name, onclick: () => pick(id, true) })));
    const shut = h("button", { type: "button", className: "cw-flat shut", title: "Close", ariaLabel: "Close", onclick: close }, line("close"));
    const what = h("div", { className: "what" });
    v.append(shut, what);
    function drawAll() {
      if (!v.isConnected || drag?.busy(drawAll)) return;
      const at = what.contains(document.activeElement) ? document.activeElement.dataset.w : null; // (the widget's button pressed keeps the focus)
      const put = () => what.replaceChildren(board ? tabs() : h("h3", { textContent: "All apps" }), h("div", board ? { role: "tabpanel", ariaLabel: TABS.find(([id]) => id === tab)[1] } : {}, ...TABS.find(([id]) => id === tab)[2]()));
      drag ? drag.keepFocus(what, put) : put();
      if (at) [...what.querySelectorAll("[data-w]")].find(b => b.dataset.w === at)?.focus({ preventScroll: true });
    }
    // (An app may change its own address while this is open: which one the page is at is drawn again.)
    on("craftworks:address", () => (note(), drawAll()));
    on("craftworks:browser-changed", drawAll); // (the pins, what is new, the widgets)
    document.body.append(v);
    drawAll();
    // (The focus in it: Esc reaches this page, not an app's frame that had the focus.)
    shut.focus({ preventScroll: true });
    if (installed) ctx.optional("footer: installed.list", installed.list(), () => null).then(got => got?.length && ((all = got), drawAll()));
    if (!activity) ctx.background("footer: activity", ctx.require("activity").then(a => ((activity = a), a.onChange(redrawn), redrawn())));
  }
  const browse = tab => ctx.background("footer: the browser", viewer(tab));
  addEventListener("craftworks:browser", e => browse(e.detail?.tab)); // (Home's own button for it)

  addEventListener("craftworks:route", () => (note(), draw()));
  // AN APP CLOSED (the header's ×): no longer among the open apps in the dock.
  addEventListener("craftworks:close-app", e => (open.delete(e.detail?.route), draw()));
  addEventListener("craftworks:installed", () => draw());
  note();
  draw();
  // The pins (the account's: the same on every device).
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
      redrawn();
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
