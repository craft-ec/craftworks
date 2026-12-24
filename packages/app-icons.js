// APP ICONS, a component: an app as every Home shows it — its icon and name, a pill with what is new in it, and
// (where the Home keeps them) its pin; or DIMMED, with an Add, for an app a space does not use yet. One look for the
// personal Home, a space's Home and Discover's. UI only: counts are the caller's (`activity`), pins `pin-button`'s.
//
//   const icons = await ctx.require("app-icons");
//   icons.grid(host, [{ app, href, count, pin, add, note }])   // pin: beside the link; add: fn (dimmed, "+ Add");
//                                                              // no href: dimmed, `note` saying why
//   icons.drawer(host, items, { empty })   // ALL APPS, grouped by category (`byCategory`)
//   const desk = icons.desk(host, { items, pinKey, empty })   // THE HOME LAYOUT, the same for every Home (yours and a
//                                          // space's): PINNED, then ALL APPS (the drawer). `items()`: the tiles now;
//                                          // `pinKey(app)`: its pin's key (a space's own pins are its own). desk.redraw()
// APPS BY CATEGORY (pure): [[category, items]], categories by name and "Other" last, each by name within.
export function byCategory(items, appOf = x => x) {
  const cat = x => appOf(x).category || "Other";
  const cats = [...new Set(items.map(cat))].sort((a, b) => (a === "Other") - (b === "Other") || a.localeCompare(b));
  return cats.map(c => [c, items.filter(x => cat(x) === c).sort((a, b) => String(appOf(a).name).localeCompare(String(appOf(b).name)))]);
}

export async function start(ctx) {
  const style = document.createElement("style");
  style.textContent = `@layer components {

    .cw-icons { display: grid; grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)); gap: var(--cw-space-1); }
    .cw-icons .tile { position: relative; }
    .cw-icons .app { position: relative; display: grid; justify-items: center; align-content: start; gap: 8px; padding: var(--cw-space-3) 4px 10px; border-radius: var(--cw-radius);
      text-decoration: none; color: inherit; text-align: center; }
    .cw-icons a.app:hover { background: var(--cw-hover); }
    .cw-icons .icon { font-size: 52px; line-height: 1; display: grid; }
    .cw-icons .name { font-size: var(--cw-text-sm); font-weight: 500; line-height: 1.25; }
    .cw-icons .app .new { position: absolute; top: 4px; left: calc(50% + 12px); margin: 0; box-shadow: 0 0 0 2px var(--cw-bg); }
    .cw-icons .cw-pin { position: absolute; top: 4px; right: 4px; }
    .cw-icons .off .icon, .cw-icons .off .name { opacity: .45; }
    .cw-icons .off button { font: inherit; font-size: var(--cw-text-xs); border: 1px solid var(--cw-line); background: var(--cw-surface); color: var(--cw-accent);
      border-radius: var(--cw-radius-pill); padding: 1px 8px; cursor: pointer; }
    .cw-icons .empty { grid-column: 1 / -1; color: var(--cw-muted); font-size: var(--cw-text-sm); margin: var(--cw-space-3) 0; }
    /* A category a row: its name in a column of its own, its apps beside it — every row's apps on the same grid. */
    .cw-desk { max-width: 1040px; margin-inline: auto; padding: var(--cw-space-5) var(--cw-gutter); display: grid; gap: var(--cw-space-2); }
    .cw-drawer { display: grid; gap: var(--cw-space-2); }
    .cw-drawer > section { margin: 0; display: grid; grid-template-columns: 8.5rem minmax(0, 1fr); column-gap: var(--cw-space-4); padding-top: var(--cw-space-2); border-top: 1px solid var(--cw-line); }
    .cw-drawer > section:first-child { border-top: 0; }
    .cw-drawer h3 { margin: var(--cw-space-3) 0 0; font-size: var(--cw-text-sm); font-weight: 600; color: var(--cw-muted); }
    @media (max-width: 640px) {
      .cw-desk { padding: var(--cw-space-3) var(--cw-space-3) var(--cw-space-5); }
      .cw-drawer > section { grid-template-columns: minmax(0, 1fr); }
      .cw-drawer h3 { margin: var(--cw-space-2) var(--cw-space-2) 0; }
      .cw-icons { grid-template-columns: repeat(4, minmax(0, 1fr)); }
    }
}`;
  document.head.append(style);
  const { h: el, appIcon, icon } = await ctx.require("theme");
  // A tile: the app's link (or, not used yet, the dimmed app and its Add) and, beside it — never inside: the loader
  // takes every click on a `#` link — its pin.
  function tile({ app, href, count = 0, pin = null, add = null, note = null }) {
    const face = [el("span", { className: "icon" }, appIcon(app)), el("span", { className: "name", textContent: app.name })];
    // No link (`note`: why — "members", from outside): the app shown, dimmed, not opened.
    const body = add
      ? el("div", { className: "app off" }, ...face, el("button", { type: "button", textContent: "+ Add", onclick: add }))
      : !href
        ? el("div", { className: "app off", title: note ?? "" }, ...face, note ? el("small", { textContent: note }) : null)
        : el("a", { className: "app", href }, ...face, count ? el("span", { className: "cw-badge new", textContent: String(count) }) : null);
    return el("div", { className: "tile" }, body, pin);
  }
  function grid(host, items, empty = null) {
    host.classList.add("cw-icons");
    host.replaceChildren(...(items.length ? items.map(tile) : empty ? [el("p", { className: "empty", textContent: empty })] : []));
  }
  const row = (title, items) => {
    const g = el("div", {});
    grid(g, items);
    return el("section", {}, el("h3", { textContent: title }), g);
  };
  // THE DRAWER: the apps GROUPED BY CATEGORY, always (owner 10-21: "group app in home and app browser by default.
  // remove the option") — `byCategory`, the one grouping (the App Store's too).
  function drawer(host, items, { empty = null } = {}) {
    if (!items.length) return grid(host, [], empty);
    host.replaceChildren(el("div", { className: "cw-drawer" }, ...byCategory(items, i => i.app).map(([c, xs]) => row(c, xs))));
  }
  // THE DESK: Pinned (this person's pins of these apps) and All apps — pins and their buttons once they are read.
  function desk(host, { items, pinKey, empty = null }) {
    // (Nothing pinned: no empty place for it — one line under the apps saying how.)
    const pinned = el("div", { className: "cw-drawer", hidden: true });
    const all = el("div", {});
    const how = el("p", { className: "cw-code", hidden: true }, "Press ", icon("pin"), " on an app to keep it at the top and in the dock.");
    host.replaceChildren(el("div", { className: "cw-desk" }, pinned, all, how));
    let pins = null;
    let pinUI = null;
    const redraw = () => {
      if (!host.isConnected) return;
      const on = new Set(pins?.refs("app:") ?? []);
      const tiles = items().map(t => ({ ...t, pin: pins && pinUI && t.href ? pinUI.button(pinKey(t.app), { className: "small" }) : null }));
      const kept = tiles.filter(t => on.has(pinKey(t.app)));
      pinned.hidden = !kept.length;
      pinned.replaceChildren(...(kept.length ? [row("Pinned", kept)] : []));
      how.hidden = !!kept.length || !pins || !tiles.length;
      drawer(all, tiles, { empty });
    };
    redraw();
    Promise.all([ctx.require("edge").then(e => e.pins()), ctx.require("pin-button")]).then(
      ([t, ui]) => {
        pins = t;
        pinUI = ui;
        pins.onChange(redraw);
        redraw();
      },
      e => ctx.log("desk without pins", { what: e?.message ?? String(e) }),
    );
    return { redraw };
  }
  return { grid, tile, drawer, desk, byCategory };
}
