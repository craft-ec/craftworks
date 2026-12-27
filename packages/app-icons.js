// APP ICONS, a component: an app as every Home shows it — its icon and name, a pill with what is new in it; or DIMMED,
// with an Add, for an app a space does not use yet. One look for the personal Home, a space's Home and Discover's.
// UI only: counts are the caller's (`activity`), pinning is `pin-drag`'s.
//
//   const icons = await ctx.require("app-icons");
//   icons.grid(host, [{ app, href, count, add, note, pin }])   // add: fn (dimmed, "+ Add"); pin(tile): made draggable;
//                                                              // no href: dimmed, `note` saying why
//   icons.drawer(host, items, { empty })   // ALL APPS, grouped by category (`byCategory`)
//   const desk = icons.desk(host, { items, pinKey, empty })   // THE HOME LAYOUT, the same for every Home (yours and a
//                                          // space's): ALL APPS (the drawer), each dragged to the dock to pin it. `items()`: the tiles now;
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
  const { h: el, appIcon } = await ctx.require("theme");
  // A tile: the app's link (or, not used yet, the dimmed app and its Add) and, beside it — never inside: the loader
  // takes every click on a `#` link — its Pin button (`pin-drag`'s, unseen until it has the focus).
  function tile({ app, href, count = 0, pin = null, add = null, note = null }) {
    const face = [el("span", { className: "icon" }, appIcon(app)), el("span", { className: "name", textContent: app.name })];
    // No link (`note`: why — "members", from outside): the app shown, dimmed, not opened.
    const body = add
      ? el("div", { className: "app off" }, ...face, el("button", { type: "button", textContent: "+ Add", onclick: add }))
      : !href
        ? el("div", { className: "app off", title: note ?? "" }, ...face, note ? el("small", { textContent: note }) : null)
        : el("a", { className: "app", href }, ...face, count ? el("span", { className: "cw-badge new", textContent: String(count) }) : null);
    const t = el("div", { className: "tile" }, body);
    if (pin) t.append(pin(t));
    return t;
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
  // THE DESK: every app. What is pinned is in the dock and only there (owner 12-25: "no need to show pinned section on the
  // home page. because the pin is on the bar"): an app is pinned by dragging it to the dock (`pin-drag`; the dock's side
  // of it is `footer`'s). With none pinned, one line under the apps says how.
  function desk(host, { items, pinKey, empty = null }) {
    const all = el("div", {});
    const how = el("p", { className: "cw-code", hidden: true });
    host.replaceChildren(el("div", { className: "cw-desk" }, all, how));
    let pins = null;
    let drag = null;
    const redraw = () => {
      if (!host.isConnected || drag?.busy(redraw)) return;
      const draw = () => {
        const on = new Set(drag ? drag.now(pins.refs("app:")) : []);
        const tiles = items().map(t => ({ ...t, pin: drag && t.href ? box => drag.item(box, { ref: pinKey(t.app), name: t.app.name, on: on.has(pinKey(t.app)), ghost: () => appIcon(t.app, 60) }) : null }));
        how.hidden = !drag || !tiles.length || items().some(t => on.has(pinKey(t.app)));
        drawer(all, tiles, { empty });
      };
      drag ? drag.keepFocus(host, draw) : draw();
    };
    redraw();
    Promise.all([ctx.require("edge").then(e => e.pins()), ctx.require("pin-drag")]).then(
      ([t, d]) => {
        if (t.guest) return; // (a visitor keeps no pins)
        pins = t;
        drag = d;
        how.append(...drag.how("an app", "to the bar below to keep it there"));
        drag.onChange(redraw);
        redraw();
      },
      e => ctx.log("desk without pins", { what: e?.message ?? String(e) }),
    );
    return { redraw };
  }
  return { grid, tile, drawer, desk, byCategory };
}
