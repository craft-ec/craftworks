// THE APP BROWSER, a component: over the whole page, every app installed, by category; in a tab beside them, for whoever
// keeps a Home, every widget it can have (`home-board`); and in the last, the guide: the websites that explain it all.
// Its ×, Esc or a click anywhere that is not one of them closes it.
// Picked up here, an app or a widget is carried to Home, the browser out of the way: an app dropped on the dock is pinned; an
// app or a widget dropped on Home is placed there. (The apps open are in the dock, not listed here again: owner 12-28.)
//
//   (await ctx.require("app-browser")).show({ tab, open, note, installed, guest, drag, pinned })   // the dock's (`footer`):
//       // `tab`: "apps" | "widgets" | "guide"; `open`: route → { hash }, the open apps' last places, brought up to date by `note()`;
//       // `installed`: that service, or null; `drag`: `pin-drag`, null for a visitor; `pinned(app)`
//   "craftworks:browser" (detail { tab }) opens it from anywhere; "craftworks:browser-changed" has it drawn again.
const CSS = `@layer components {
    .cw-viewer { position: fixed; inset: 0; z-index: 2147482500; background: color-mix(in srgb, var(--cw-bg) 82%, transparent); backdrop-filter: blur(18px);
      overflow: auto; overscroll-behavior: contain; box-sizing: border-box; padding: 40px var(--cw-space-5) 60px; }
    /* Something of it is being carried: out of the way, not gone (a finger's moves go to what it touched first). */
    .cw-viewer.away { opacity: 0; pointer-events: none; backdrop-filter: none; }
    .cw-viewer > .shut { position: sticky; top: -24px; z-index: 4; float: right; width: 44px; height: 44px; margin: -24px -8px 0 0; display: grid; place-items: center; border-radius: var(--cw-radius-pill); background: var(--cw-surface); box-shadow: var(--cw-shadow); }
    .cw-viewer > .what { max-width: 1000px; margin-inline: auto; }
    .cw-viewer .tabs { display: flex; gap: var(--cw-space-5); margin: 0 52px var(--cw-space-3) 0; }
    .cw-viewer .tabs button { border: 0; border-bottom: 3px solid transparent; border-radius: 0; background: none; padding: 8px 0; min-height: 44px; font-size: var(--cw-text-xl); font-weight: 650; color: var(--cw-muted); }
    .cw-viewer .tabs button[aria-selected="true"] { color: var(--cw-fg); border-color: var(--cw-accent); }
    .cw-viewer .how { margin-block: 0; padding: 0; color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-viewer .cats h4 { margin: var(--cw-space-4) 0 var(--cw-space-1); color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-viewer .gets { list-style: none; margin: var(--cw-space-4) 0 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 290px), 1fr)); gap: var(--cw-space-3); }
    .cw-viewer .get { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: var(--cw-space-3); box-sizing: border-box; height: 100%; min-height: 88px; padding: var(--cw-space-3) var(--cw-space-4); border-radius: var(--cw-radius); background: var(--cw-surface); box-shadow: inset 0 0 0 1px var(--cw-line); cursor: grab; }
    .cw-viewer .get .sign, .cw-pin-ghost .sign { display: grid; place-items: center; font-size: 34px; }
    .cw-viewer .get .sign > .cw-i { width: 26px; height: 26px; margin: 4px; color: var(--cw-accent); }
    .cw-viewer .get p { margin: 0; color: var(--cw-muted); font-size: var(--cw-text-sm); line-height: 1.4; }
    .cw-viewer a.get { color: inherit; text-decoration: none; cursor: pointer; }
    .cw-viewer a.get:hover { background: var(--cw-hover); }
    .cw-viewer a.get > .cw-i { color: var(--cw-muted); }
    .cw-viewer .cats .gets { margin-top: var(--cw-space-1); }
    .cw-get-ghost { display: flex; align-items: center; gap: var(--cw-space-3); padding: 12px 18px; border-radius: var(--cw-radius); background: var(--cw-surface); color: var(--cw-fg); font-weight: 600; }
    .cw-viewer .foot { margin-block: var(--cw-space-5) 0; display: flex; flex-wrap: wrap; gap: var(--cw-space-2); }
    @media (max-width: 640px) { .cw-viewer { padding-inline: var(--cw-space-3); } }
}`;

export async function start(ctx) {
  const [theme, icons] = await Promise.all(["theme", "app-icons"].map(n => ctx.require(n)));
  document.head.append(theme.h("style", { textContent: CSS }));
  const kit = { ctx, theme, icons, activity: null, guide: null, close: null }; // (`close`: the one shown; one at a time)
  return { show: async with_ => browser({ ...with_, kit, board: with_.drag ? await ctx.require("home-board") : null }) }; // (a visitor arranges nothing)
}

const redrawn = () => dispatchEvent(new CustomEvent("craftworks:browser-changed"));

// SHOWN. Drawn AT ONCE from the apps this page knows; the installed list, the pins and what is new filled in as they answer
// (audit 10-13: a slow node's read held the overlay for minutes, and each click stacked another). Opening it again closes
// the one before.
function browser(b) {
  const { kit, board, drag, note, installed } = b;
  const { ctx, theme: { h, icon } } = kit;
  kit.close?.();
  note(); // (the app open, at the address it is at now: it may have changed its own since the page was shown)
  const v = h("div", { className: "cw-viewer", role: "dialog", ariaLabel: board ? "Apps, widgets and guide" : "Apps and guide" });
  const off = new AbortController();
  const on = (what, f) => addEventListener(what, f, { signal: off.signal });
  const close = () => (v.remove(), off.abort(), kit.close === close && (kit.close = null));
  Object.assign(b, { v, close, carry: carrying(b, v, close), all: ctx.apps ?? [], tab: b.tab === "widgets" && !board ? "apps" : b.tab || "apps" });
  kit.close = close;
  const carried = () => v.classList.contains("away");
  on("keydown", e => e.key === "Escape" && !carried() && close());
  // (A choice moves the page — the loader takes `#` links before this overlay sees the click: closed on the move. But for
  // the move to Home while something is carried there.)
  on("hashchange", () => carried() || close());
  // A CLICK ANYWHERE THAT IS NOT AN APP CLOSES IT (a guest's report, 12-28: only the bare edges did, and the headings
  // and the space between the apps, nearly all of it, did nothing).
  v.onclick = e => void (e.target.closest("a, button, .get") || close()); // (`void`: false given back would stop a link)
  const shut = h("button", { type: "button", className: "cw-flat shut", title: "Close", ariaLabel: "Close", onclick: close }, icon("close"));
  const what = h("div", { className: "what" });
  v.append(shut, what);
  const draw = (b.draw = () => {
    if (!v.isConnected || drag?.busy(draw)) return;
    const at = what.contains(document.activeElement) ? document.activeElement.dataset.w : null; // (the widget's button pressed keeps the focus)
    const put = () => what.replaceChildren(...tabbed(b));
    drag ? drag.keepFocus(what, put) : put();
    if (at) [...what.querySelectorAll("[data-w]")].find(x => x.dataset.w === at)?.focus({ preventScroll: true });
  });
  // (An app may change its own address while this is open: which one the page is at is drawn again.)
  on("craftworks:address", () => (note(), draw()));
  on("craftworks:browser-changed", draw); // (the pins, what is new, the widgets)
  document.body.append(v);
  draw();
  // (The focus in it: Esc reaches this page, not an app's frame that had the focus.)
  shut.focus({ preventScroll: true });
  if (installed) ctx.optional("app-browser: installed.list", installed.list(), () => null).then(got => got?.length && ((b.all = got), draw()));
  // (The guide's list read behind what is shown, ready when its tab is pressed.)
  ctx.background("app-browser: the guide", ctx.require("guide").then(g => ((kit.guide = g), redrawn(), g.read())).then(isNew => isNew && redrawn()));
  if (!kit.activity) ctx.background("app-browser: activity", ctx.require("activity").then(a => ((kit.activity = a), a.onChange(redrawn), redrawn())));
}

// CARRIED (onlyabrak, 12-28: "browser still fullscreen but show the home when app or widget is drag to drop"): Home and the
// dock come into view; let go where it does nothing, the browser is back.
const carrying = ({ kit: { ctx } }, v, close) => ({
  lift: () => {
    v.classList.add("away");
    if (ctx.route !== "/" || ctx.sub) location.hash = "#/";
  },
  done: did => (did ? close() : v.classList.remove("away")),
});

// THE TABS, and the one chosen under them (a visitor keeps no Home: no widgets).
function tabbed(b) {
  const { h } = b.kit.theme;
  const TABS = [["apps", "Apps", appsTab], ...(b.board ? [["widgets", "Widgets", widgetsTab]] : []), ["guide", "Guide", guideTab]];
  const pick = id => ((b.tab = id), b.draw(), (b.v.scrollTop = 0), b.v.querySelector("[aria-selected=true]").focus());
  const beside = by => TABS[(TABS.findIndex(([id]) => id === b.tab) + by + TABS.length) % TABS.length][0];
  const [, name, shows] = TABS.find(([id]) => id === b.tab);
  return [
    h("div", { className: "tabs", role: "tablist", onkeydown: e => /^Arrow(Left|Right)$/.test(e.key) && pick(beside(e.key === "ArrowLeft" ? -1 : 1)) },
      ...TABS.map(([id, textContent]) => h("button", { type: "button", role: "tab", id: `cw-tab-${id}`, ariaSelected: String(id === b.tab), tabIndex: id === b.tab ? 0 : -1, textContent, onclick: () => pick(id) }))),
    h("div", { role: "tabpanel", ariaLabel: name }, ...shows(b)),
  ];
}

// AN APP, by its address. The one the page is ALREADY at closes this instead: a link there moves nothing, so no `hashchange`
// would come and the loader keeps the click (the same report: Chat, chosen in Chat, did nothing).
function tileOf(b, a) {
  const { kit, drag, board, close, carry } = b;
  const { ctx, activity, theme: { h, appIcon } } = kit;
  const href = b.open.get(a.route)?.hash ?? ctx.entryOf(a, { guest: b.guest });
  // (Without dragging: on it, by Tab or a right click, Pin and beside it Home.)
  const id = `app${a.route}`;
  const pin = drag && (box => {
    const pinKey = drag.item(box, { ref: `app:${a.route}`, name: a.name, on: b.pinned(a), ghost: () => appIcon(a, 60), to: board.carry(id), ...carry });
    const home = h("button", { type: "button", className: "cw-pin-key", textContent: board.has(id) ? "Off Home" : "To Home", ariaLabel: board.has(id) ? `Take ${a.name} off Home` : `Put ${a.name} on Home`, onmousedown: e => e.preventDefault(), onclick: e => (e.stopPropagation(), board.set(id, !board.has(id))) });
    home.dataset.pin = `home:${id}`;
    const both = document.createDocumentFragment();
    both.append(pinKey, home);
    return both;
  });
  return { app: a, href, open: href === location.hash ? close : null, pin, count: a.counts && activity ? activity.total(a.counts) : 0 };
}
function appsTab(b) {
  const { ctx, icons, theme: { h } } = b.kit;
  const group = ([c, apps]) => {
    const g = h("div", { className: "all" });
    icons.grid(g, apps.map(a => tileOf(b, a)));
    return [h("h4", { textContent: c }), g];
  };
  const report = () => (b.close(), ctx.background("app-browser: report", ctx.require("report").then(r => r.open({ from: "menu" }))));
  const about = { className: "cw-btn", textContent: "About Craftworks" };
  return [
    ...(b.drag ? [h("p", { className: "how" }, ...b.drag.how("an app", "to the bar or to Home to keep it there"))] : []), // (a visitor keeps nothing)
    h("div", { className: "cats" }, ...icons.byCategory(b.all).flatMap(group)),
    h("div", { className: "foot" }, h("button", { type: "button", className: "cw-btn", textContent: "Report a problem", onclick: report }),
      location.hash === "#/about" ? h("button", { type: "button", ...about, onclick: b.close }) : h("a", { href: "#/about", ...about })),
  ];
}

// A WIDGET: what it shows, and Add or Remove for whoever drags nothing.
function widgetOf({ kit: { theme: { h, icon, appIcon } }, board, drag, carry }, w) {
  const sign = () => h("span", { className: "sign" }, w.app ? appIcon({ route: `/${w.app}` }) : icon(w.pic));
  const act = h("button", { type: "button", className: w.on ? "cw-btn" : "cw-btn primary", textContent: w.on ? "Remove" : "Add", ariaLabel: `${w.on ? "Remove" : "Add"} ${w.name}`, onclick: () => board.set(w.id, !w.on) });
  act.dataset.w = w.id;
  const box = h("li", { className: "get" }, sign(), h("div", {}, h("b", { textContent: w.name }), h("p", { textContent: w.note })), act);
  drag.item(box, { ref: `widget:${w.id}`, name: w.name, on: false, only: true, to: board.carry(w.id), ghost: () => h("div", { className: "cw-get-ghost" }, sign(), w.name), ...carry });
  return box;
}
function widgetsTab(b) {
  const { h } = b.kit.theme;
  return [
    h("p", { className: "how" }, ...b.drag.how("a widget", "to its place on Home")),
    h("ul", { className: "gets" }, ...b.board.list(r => b.all.some(a => a.route === r)).map(w => widgetOf(b, w))),
    h("div", { className: "foot" }, h("button", { type: "button", className: "cw-btn", textContent: "Put back the first widgets", onclick: () => b.board.reset() })),
  ];
}

// THE GUIDE (onlyabrak, 12-30: "another tab beside widget as Guide which link to all the websites"): the websites `guide`
// knows, by group, each in a tab of its own; this stays open behind it.
function guideTab({ kit: { ctx, icons, guide, theme } }) {
  const { h, icon, appIcon } = theme;
  const apps = ctx.apps ?? [];
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();
  const pic = name => apps.find(a => same(a.name, name)) ?? { pic: icons.GROUPS[Object.keys(icons.GROUPS).find(c => same(c, name))] ?? "home" };
  const card = s =>
    h("li", {}, h("a", { className: "get", href: s.href, target: "_blank", rel: "noopener noreferrer" }, h("span", { className: "sign" }, appIcon(pic(s.name))), h("div", {}, h("b", { textContent: s.name }), h("p", { textContent: s.line })), icon("out")));
  if (!guide) return [theme.loading("Opening the guide…")];
  return [
    h("p", { className: "how", textContent: "Websites that show how things work here. Each opens in a new tab." }),
    h("div", { className: "cats" }, ...guide.list().flatMap(g => [h("h4", { textContent: g.name }), h("ul", { className: "gets" }, ...g.sites.map(card))])),
  ];
}
