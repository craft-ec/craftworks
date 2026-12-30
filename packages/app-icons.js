// APP ICONS, a component: an app as a tile — its icon and name, a pill with what is new in it; or DIMMED, with an Add, for
// an app a space does not use yet. One look for the app browser (`footer`), a person's page and Discover's.
// UI only: counts are the caller's (`activity`), pinning is `pin-drag`'s.
//
//   const icons = await ctx.require("app-icons");
//   icons.grid(host, [{ app, href, count, add, note, pin, open }])   // add: fn (dimmed, "+ Add"); pin(tile): made draggable;
//                                                                    // open: fn, a button in place of the link;
//                                                                    // no href: dimmed, `note` saying why
//   icons.byCategory(items, appOf)
// APPS BY CATEGORY (pure): [[category, items]], categories by name and "Other" last, each by name within.
export function byCategory(items, appOf = x => x) {
  const cat = x => appOf(x).category || "Other";
  const cats = [...new Set(items.map(cat))].sort((a, b) => (a === "Other") - (b === "Other") || a.localeCompare(b));
  return cats.map(c => [c, items.filter(x => cat(x) === c).sort((a, b) => String(appOf(a).name).localeCompare(String(appOf(b).name)))]);
}

// EACH GROUP's PICTURE (a name of `theme`'s LINES), wherever a group stands for itself: the store's shelves, its website.
export const GROUPS = { Communication: "chat", Media: "play", Community: "people", Office: "docs", Utilities: "folder", System: "cog" };

export async function start(ctx) {
  const style = document.createElement("style");
  style.textContent = `@layer components {

    .cw-icons { display: grid; grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)); gap: var(--cw-space-1); }
    .cw-icons .tile { position: relative; }
    .cw-icons .app { position: relative; display: grid; justify-items: center; align-content: start; gap: 8px; padding: var(--cw-space-3) 4px 10px; border-radius: var(--cw-radius);
      text-decoration: none; color: inherit; text-align: center; }
    .cw-icons button.app { width: 100%; border: 0; background: none; font: inherit; line-height: inherit; cursor: pointer; }
    .cw-icons :is(a, button).app:hover { background: var(--cw-hover); }
    .cw-icons .icon { font-size: 52px; line-height: 1; display: grid; }
    .cw-icons .name { font-size: var(--cw-text-sm); font-weight: 500; line-height: 1.25; }
    .cw-icons .app .new { position: absolute; top: 4px; left: calc(50% + 12px); margin: 0; box-shadow: 0 0 0 2px var(--cw-bg); }
    .cw-icons .off .icon, .cw-icons .off .name { opacity: .45; }
    .cw-icons .off button { font: inherit; font-size: var(--cw-text-xs); border: 1px solid var(--cw-line); background: var(--cw-surface); color: var(--cw-accent);
      border-radius: var(--cw-radius-pill); padding: 1px 8px; cursor: pointer; }
    .cw-icons .empty { grid-column: 1 / -1; color: var(--cw-muted); font-size: var(--cw-text-sm); margin: var(--cw-space-3) 0; }
    @media (max-width: 640px) { .cw-icons { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
}`;
  document.head.append(style);
  const { h: el, appIcon } = await ctx.require("theme");
  // A tile: the app's link (or, not used yet, the dimmed app and its Add) and, beside it — never inside: the loader
  // takes every click on a `#` link — its Pin button (`pin-drag`'s, unseen until it has the focus).
  function tile({ app, href, count = 0, pin = null, add = null, note = null, open = null }) {
    const face = [el("span", { className: "icon" }, appIcon(app)), el("span", { className: "name", textContent: app.name })];
    // No link (`note`: why — "members", from outside): the app shown, dimmed, not opened.
    const body = add
      ? el("div", { className: "app off" }, ...face, el("button", { type: "button", textContent: "+ Add", onclick: add }))
      : !href
        ? el("div", { className: "app off", title: note ?? "" }, ...face, note ? el("small", { textContent: note }) : null)
        : el(open ? "button" : "a", { className: "app", ...(open ? { type: "button", onclick: open } : { href }) }, ...face, count ? el("span", { className: "cw-badge new", textContent: String(count) }) : null);
    const t = el("div", { className: "tile" }, body);
    if (pin) t.append(pin(t));
    return t;
  }
  function grid(host, items, empty = null) {
    host.classList.add("cw-icons");
    host.replaceChildren(...(items.length ? items.map(tile) : empty ? [el("p", { className: "empty", textContent: empty })] : []));
  }
  return { grid, tile, byCategory, GROUPS };
}
