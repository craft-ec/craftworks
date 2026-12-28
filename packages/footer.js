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

  // THE BROWSER (`app-browser`), told what the dock knows: where each open app was, the pins, what is installed.
  const redrawn = () => dispatchEvent(new CustomEvent("craftworks:browser-changed"));
  const browse = tab => ctx.background("footer: the browser", ctx.require("app-browser").then(b => b.show({ tab, open, note, installed, guest, drag, pinned: a => pinned.has(a.route) })));
  addEventListener("craftworks:browser", e => browse(e.detail?.tab)); // (Home's own button for it)
  ctx.background("footer: app-browser", ctx.require("app-browser")); // (there before it is asked for)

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
