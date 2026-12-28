// HOME's BOARD, a component: what lies on Home, where and how large — widgets (`home-widgets`) and apps, each app an icon in
// one cell (onlyabrak, 12-28: "The widget can be set its height and weight? app also can be drop on home instead just bar?").
// THE GRID: twelve columns on a computer, eight on a narrower window, four on a phone; rows of one height. Things lie in
// their ORDER, each in the first place it fits: so the same list reads on any width, and nothing ever lies over another.
// KEPT for the account (`edge.prefs`), the same on every device: "home", a computer's ([ "news:4x4", "app/chat", … ]), and
// "home-phone", a phone's: the SAME things in an order and in sizes of their own (one added or removed is so on both).
//
//   const board = await ctx.require("home-board");
//   const b = await board.mount(host, { guest, has })   // on Home. has(route): the app is installed here
//   b.redraw()                                          // the apps installed changed
//   b.arrange()   b.onArrange(fn)                       // moving, sizing and removing: on or off; fn(on)
//   board.list(has)            // every widget there is, for the browser (`footer`): [{ id, name, note, app, pic, on }]
//   board.has(id)   board.set(id, on)   board.reset()   // `id`: a widget's, or `app/<name>`
//   board.carry(id)            // dragged onto Home from the browser: another place to drop for `pin-drag` (its `to`)
const FIRST = ["news", "posts", "continue", "spaces", "notes", "video", "docs", "audio", "start"];
const [COLUMNS, NARROW, PHONE, TALLEST] = [12, 8, 4, 8];
const [ROW, GAP] = [80, 12]; // px

// ---- PURE: a layout is [{ id, w, h }]. `all`: the widgets (their sizes).
const isApp = id => /^app\/[a-z0-9-]+$/.test(id);
const between = (n, least, most) => Math.min(most, Math.max(least, Math.round(n) || least));
// A size it may have, there: an app one cell; a widget never under its least, nor wider than the grid.
export const sized = (all, id, [w, h], phone) =>
  isApp(id) ? { id, w: 1, h: 1 } : { id, w: between(w, phone ? all[id].leastPhone : all[id].least[0], phone ? PHONE : COLUMNS), h: between(h, all[id].least[1], TALLEST) };
export const fresh = (all, id, phone) => sized(all, id, isApp(id) ? [1, 1] : phone ? all[id].phone : all[id].size, phone);
// What was kept: each known thing once; nothing kept (not a list): the first ones.
export function layoutOf(all, kept, phone = false) {
  const seen = new Set();
  return (Array.isArray(kept) ? kept : FIRST)
    .map(x => /^([a-z0-9/-]+)(?::(\d+)x(\d+))?$/.exec(String(x)) ?? [])
    .filter(([, id]) => id && (isApp(id) || Object.hasOwn(all, id)) && !seen.has(id) && seen.add(id))
    .map(([, id, w, h]) => (w ? sized(all, id, [+w, +h], phone) : fresh(all, id, phone)));
}
export const keptOf = layout => layout.map(({ id, w, h }) => (isApp(id) ? id : `${id}:${w}x${h}`));
// `own` (another form's order and sizes) holding exactly the things of `list`: one it lacks last, in its first size there.
export const alike = (all, list, own, phone) => {
  const has = new Set(list.map(x => x.id));
  const kept = (own ?? []).filter(x => has.has(x.id));
  return [...kept, ...list.filter(x => !kept.some(k => k.id === x.id)).map(x => fresh(all, x.id, phone))];
};
// `id` put in the place of `other`.
export function moved(layout, id, other) {
  const [from, to] = [id, other].map(x => layout.findIndex(l => l.id === x));
  const out = layout.filter(l => l.id !== id);
  out.splice(to, 0, layout[from]);
  return out;
}
const same = (a, b) => keptOf(a).join() === keptOf(b).join();

const CSS = `@layer components {
  .cw-board { display: grid; grid-template-columns: repeat(var(--cols), minmax(0, 1fr)); grid-auto-rows: ${ROW}px; grid-auto-flow: dense; gap: ${GAP}px; }
  .cw-board > * { grid-column: span var(--w); grid-row: span var(--h); }
  .cw-board > .bare { grid-column: 1 / -1; grid-row: span 3; }
  .cw-on-home { position: relative; min-width: 0; }
  .cw-on-home > a { position: relative; box-sizing: border-box; height: 100%; display: grid; justify-items: center; align-content: center; gap: 6px; border-radius: var(--cw-radius); color: inherit; text-decoration: none; }
  .cw-on-home > a:hover { background: var(--cw-hover); }
  .cw-on-home .cw-app-i { font-size: 46px; }
  .cw-on-home .name { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--cw-text-sm); line-height: 1.2; }
  .cw-on-home .cw-badge { position: absolute; top: 2px; left: calc(50% + 12px); margin: 0; }
  /* BEING ARRANGED: what is in them rests; a widget is held by its head, an app anywhere. */
  .cw-board .tools { display: flex; }
  .cw-board .tools button { padding: 8px; line-height: 0; }
  @media (pointer: coarse) { .cw-widget .tools button { padding: 12px 10px; } }
  .cw-board.arranging .cw-widget > .in { opacity: .25; }
  .cw-board.arranging :is(.cw-widget > header, .cw-on-home) { cursor: grab; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
  .cw-board.arranging .cw-widget > header { background: var(--cw-hover); }
  .cw-board.arranging .cw-on-home { border-radius: var(--cw-radius); background: var(--cw-chrome); box-shadow: inset 0 0 0 1px var(--cw-line); }
  .cw-board.arranging .cw-on-home > a { align-content: start; padding-top: 4px; pointer-events: none; }
  .cw-board.arranging .cw-on-home .cw-app-i { font-size: 38px; }
  .cw-board.arranging .cw-on-home :is(.name, .cw-badge) { display: none; }
  .cw-on-home > .tools { position: absolute; inset: auto 0 2px; justify-content: center; }
  .cw-on-home > .tools button { padding: 5px 3px; }
  .cw-on-home > .tools .cw-i { width: 16px; height: 16px; }
  .cw-board .held { opacity: .6; outline: 2px dashed var(--cw-accent); outline-offset: -2px; border-radius: var(--cw-radius); }
  .cw-widget > .size { position: absolute; inset: 48px 0 0; display: grid; align-content: center; justify-content: center; gap: var(--cw-space-2); pointer-events: none; }
  .cw-widget > .size > div { pointer-events: auto; display: grid; grid-template-columns: 4em auto 2em auto; align-items: center; justify-items: center; padding: 2px 4px 2px 12px; border-radius: var(--cw-radius-pill); background: var(--cw-surface); box-shadow: var(--cw-shadow); font-size: var(--cw-text-sm); }
  .cw-widget > .size > div > span { justify-self: start; }
  .cw-widget > .size button { padding: 7px; line-height: 0; }
  .cw-widget > .corner { position: absolute; right: 0; bottom: 0; width: 34px; height: 34px; cursor: nwse-resize; touch-action: none; }
  .cw-widget > .corner::after { content: ""; position: absolute; right: 7px; bottom: 7px; width: 13px; height: 13px; border: solid var(--cw-accent); border-width: 0 4px 4px 0; border-bottom-right-radius: 6px; }
}`;

// THE LAYOUT, one for the page: Home and the browser both change it here, in `b`, which every part below is given.
export async function start(ctx) {
  const [theme, edge, widgets] = await Promise.all(["theme", "edge", "home-widgets"].map(n => ctx.require(n)));
  const { h, icon } = theme;
  const all = widgets.all;
  document.head.append(h("style", { textContent: CSS }));
  const kept = { prefs: null, saving: null, unsaved: false };
  const b = {
    ctx, theme, h, icon, edge, widgets, all,
    home: layoutOf(all, null),
    phone: null, // (none kept yet: the computer's order, each in its size there)
    shown: null, // Home's board, while it is on the page
    moving: false, // true while one is carried, "size" while its corner is dragged
    activity: null,
    appOf: id => (ctx.apps ?? []).find(a => `app${a.route}` === id) ?? null,
    nameOf: id => (isApp(id) ? b.appOf(id)?.name : all[id].name) ?? id,
    onPhone: () => (b.shown?.grid.isConnected ? b.shown.columns() === PHONE : innerWidth < 640),
    layout: () => (b.onPhone() ? alike(all, b.home, b.phone, true) : b.home),
    put: to => (b.onPhone() ? ((b.phone = to), (b.home = alike(all, to, b.home, false))) : (b.home = to)),
    tell: () => (b.shown?.place(), dispatchEvent(new CustomEvent("craftworks:browser-changed"))),
    read: () => read(b, kept),
    save: () => save(b, kept),
    change: to => (b.put(to), b.tell(), b.save()),
  };
  const has = id => b.home.some(l => l.id === id);
  // (The browser asks before Home was ever shown: what is kept is read, and it is told.)
  const list = installed => {
    ctx.background("home: what is kept", b.read());
    return Object.entries(all).filter(([, w]) => !w.app || installed(`/${w.app}`)).map(([id, { name, note, app = null, pic = null }]) => ({ id, name, note, app, pic, on: has(id) }));
  };
  const set = (id, on) => ctx.background("home: one set", b.read().then(() => on !== has(id) && b.change(on ? [...b.layout(), fresh(all, id, b.onPhone())] : b.layout().filter(l => l.id !== id))));
  const reset = () => ctx.background("home: put back", b.read().then(() => ((b.home = layoutOf(all, null)), (b.phone = b.phone && layoutOf(all, null, true)), b.tell(), b.save())));
  return { mount: (host, how) => mount(b, host, how), list, has, set, reset, carry: id => carry(b, id) };
}

// WHAT IS KEPT, read once and heard from then on.
async function read(b, kept) {
  const p = await b.edge.prefs();
  if (p === kept.prefs) return;
  kept.prefs = p;
  // (Changed on another device, or read only now: taken over, never under what is being moved or saved.)
  const take = () => {
    if (p !== kept.prefs || kept.saving || b.moving) return;
    const [home, phone] = [layoutOf(b.all, p.get("home")), Array.isArray(p.get("home-phone")) ? layoutOf(b.all, p.get("home-phone"), true) : null];
    if (!same(home, b.home) || !same(phone ?? [], b.phone ?? [])) Object.assign(b, { home, phone }), b.tell();
  };
  p.onChange(take);
  take();
}

// One save at a time, the last one last; only what differs.
function save(b, kept) {
  kept.unsaved = true;
  kept.saving ??= b.ctx.background("home: kept", (async () => {
    while (kept.unsaved) {
      kept.unsaved = false;
      for (const [name, l] of [["home", b.home], ["home-phone", b.phone]]) {
        const v = l && keptOf(l);
        if (v && JSON.stringify(kept.prefs.get(name)) !== JSON.stringify(v)) await kept.prefs.set(name, v);
      }
    }
  })().finally(() => (kept.saving = null)));
}

// ---- ONE CARRIED OVER HOME: it lies where the pointer is, the others make room; near the top or the bottom of the page,
// the page moves on. One brought from the browser is on Home only while it is over it. `end(false)`: as it was before.
function hold(b, id) {
  const { grid, tiles } = b.shown;
  const before = { home: b.home, phone: b.phone, list: b.layout() };
  const brought = !before.list.some(l => l.id === id);
  const page = grid.closest(".slot-body > section") ?? document.documentElement;
  let [x, y, over, going, last, edge] = [-1, -1, null, true, before.list, 0];
  b.moving = true;
  const mark = on => tiles.get(id)?.el.classList.toggle("held", on);
  const lay = to => (b.put(to), b.shown.place(), mark(true));
  const back = () => ((b.home = before.home), (b.phone = before.phone), b.shown.place());
  const inside = () => {
    const r = page.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  };
  const move = () => {
    const here = inside();
    const there = b.layout().some(l => l.id === id);
    if (brought && here !== there) here ? lay(last.some(l => l.id === id) ? last : [...before.list, fresh(b.all, id, b.onPhone())]) : ((last = b.layout()), back());
    if (!here) return;
    const el = tiles.get(id)?.el;
    const at = document.elementsFromPoint(x, y).map(e => e.closest(".cw-board > *")).find(e => e && grid.contains(e)); // (what is carried is over it)
    if (!at) return; // (between two: as it is)
    const other = at === el ? null : at;
    // (Once for each it comes over: two of unlike sizes would else change places for ever.)
    if (other === over) return;
    over = other;
    const to = other && [...tiles].find(([, t]) => t.el === other)?.[0];
    if (to) lay(moved(b.layout(), id, to));
  };
  const step = () => {
    if (!going) return;
    const r = page.getBoundingClientRect();
    const by = !inside() ? 0 : y < r.top + 50 ? -10 : y > r.bottom - 50 ? 10 : 0;
    if (!by) edge = 0;
    else if (performance.now() - (edge ||= performance.now()) > 350) page.scrollBy(0, by); // (rested there: not on its way to the bar)
    if (x >= 0) move(); // (what lies under a pointer at rest changes too: Home coming into view, the page moving on)
    requestAnimationFrame(step);
  };
  mark(true);
  requestAnimationFrame(step);
  return {
    stands: () => b.shown.grid === grid && grid.isConnected,
    move: (px, py) => (([x, y] = [px, py]), move(), inside()),
    end: dropped => {
      going = b.moving = false;
      mark(false);
      if (!dropped) back();
      else if (!same(b.layout(), before.list)) b.save();
      dispatchEvent(new CustomEvent("craftworks:browser-changed"));
      if (dropped) tiles.get(id)?.el.scrollIntoView({ block: "nearest" });
    },
  };
}

// FROM THE BROWSER: Home may still be on its way when it is picked up, or be drawn anew meanwhile: held on the one there is.
function carry(b, id) {
  let held = null;
  return {
    label: "Place here",
    move: (x, y) => {
      if (held && !held.stands()) held = held.end(false);
      held ??= b.shown?.grid.isConnected ? hold(b, id) : null;
      return !!held?.move(x, y);
    },
    end: dropped => (held?.end(dropped), (held = null)),
  };
}

// ITS CORNER DRAGGED: as large as the pointer says, in whole cells.
function stretch(b, id) {
  const { grid, tiles } = b.shown;
  const { home, phone } = b;
  const was = b.layout();
  const r = tiles.get(id).el.getBoundingClientRect();
  const cell = (grid.clientWidth + GAP) / b.shown.columns();
  b.moving = "size";
  return {
    move: (x, y) => {
      const now = tiles.get(id).el.getBoundingClientRect();
      const to = sized(b.all, id, [(x - r.left + GAP) / cell, (y - now.top + GAP) / (ROW + GAP)], b.onPhone());
      const is = b.layout().find(l => l.id === id);
      if (to.w !== is.w || to.h !== is.h) b.put(b.layout().map(l => (l.id === id ? to : l))), b.shown.place();
    },
    end: dropped => {
      b.moving = false;
      if (!dropped) (b.home = home), (b.phone = phone), b.shown.place();
      else if (!same(b.layout(), was)) b.save();
    },
  };
}

// ---- AN APP on Home: its icon, its name, what is new in it.
function appTile(b, id) {
  const { ctx, theme, h } = b;
  const a = b.appOf(id);
  const link = h("a", { href: ctx.entryOf(a) }, theme.appIcon(a), h("span", { className: "name", textContent: a.name }));
  const el = h("div", { className: "cw-on-home" }, link);
  const count = () => {
    const n = a.counts && b.activity ? b.activity.total(a.counts) : 0;
    link.querySelector(".cw-badge")?.remove();
    if (n) link.append(h("span", { className: "cw-badge", textContent: String(n) }));
  };
  count();
  return { el, head: el, count };
}
const counting = b => b.ctx.background("home: activity", b.ctx.require("activity").then(a => {
  if (b.activity) return;
  b.activity = a;
  const say = () => b.shown?.tiles.forEach(t => t.count?.());
  a.onChange(say);
  say();
}));

// ---- WHAT ARRANGES ONE, WITHOUT DRAGGING: its buttons, the focus kept on the one pressed.
function controls(b, x, t, before, after) {
  const { h, icon, all } = b;
  const kept = t.el.contains(document.activeElement) ? document.activeElement.dataset.k : null;
  const clear = () => t.el.querySelectorAll(".tools, .size, .corner").forEach(e => e.remove());
  clear();
  const key = (k, pic, label, run) => {
    const e = h("button", { type: "button", className: "cw-flat", title: label, ariaLabel: `${label}: ${b.nameOf(x.id)}`, disabled: !run, onclick: run }, icon(pic));
    e.dataset.k = k;
    return e;
  };
  t.head.append(h("div", { className: "tools" },
    key("up", "arrowup", "Move earlier", before && (() => b.change(moved(b.layout(), x.id, before.id)))),
    key("dn", "arrowdown", "Move later", after && (() => b.change(moved(b.layout(), x.id, after.id)))),
    key("x", "close", "Remove from Home", () => b.change(b.layout().filter(l => l.id !== x.id)))));
  if (!isApp(x.id)) {
    const step = (dw, dh) => {
      const to = sized(all, x.id, [x.w + dw, x.h + dh], b.onPhone());
      return to.w === x.w && to.h === x.h ? null : () => b.change(b.layout().map(l => (l.id === x.id ? to : l)));
    };
    const line = (name, n, less, more, k) => h("div", { role: "group", ariaLabel: name }, h("span", { textContent: name }), key(`${k}-`, "minus", `${name} less`, less), h("b", { textContent: String(n), role: "status" }), key(`${k}+`, "plus", `${name} more`, more));
    t.el.append(h("div", { className: "size" }, line("Width", x.w, step(-1, 0), step(1, 0), "w"), line("Height", x.h, step(0, -1), step(0, 1), "h")), h("div", { className: "corner", title: "Drag to change its size" }));
  }
  if (kept) ([...t.el.querySelectorAll("[data-k]")].find(e => e.dataset.k === kept && !e.disabled) ?? t.el.querySelector("[data-k]:not(:disabled)"))?.focus({ preventScroll: true });
}

// By a mouse or a finger: a widget by its head or its corner, an app anywhere.
function dragging(b, grid, tiles, isOn) {
  grid.addEventListener("pointerdown", e => {
    const id = [...tiles].find(([, t]) => t.el.contains(e.target))?.[0];
    if (!isOn() || !id || e.button || e.target.closest("button")) return;
    const corner = e.target.closest(".corner");
    if (!corner && !isApp(id) && !e.target.closest("header")) return;
    e.preventDefault();
    const held = corner ? stretch(b, id) : hold(b, id);
    held.move(e.clientX, e.clientY);
    const off = new AbortController();
    const end = dropped => (off.abort(), b.shown.place(), held.end(dropped), b.shown.place());
    const on = (what, f) => addEventListener(what, x => (x.pointerId ?? e.pointerId) === e.pointerId && f(x), { signal: off.signal, capture: true });
    on("pointermove", m => held.move(m.clientX, m.clientY));
    on("pointerup", () => end(true));
    on("pointercancel", () => end(false));
    on("keydown", k => k.key === "Escape" && (k.stopPropagation(), end(false)));
  });
}

// THE BOARD, drawn in `host`.
async function mount(b, host, { guest = false, has = () => true } = {}) {
  const { h, theme, all, appOf, widgets } = b;
  if (!guest) await b.read();
  const grid = h("div", { className: "cw-board" });
  host.replaceChildren(grid);
  const tiles = new Map();
  const open = phone => Object.keys(all).filter(id => all[id].guest).map(id => fresh(all, id, phone));
  const usable = ({ id }) => (isApp(id) ? !!appOf(id) && has(appOf(id).route) : !all[id].app || has(`/${all[id].app}`));
  const columns = () => {
    const w = grid.clientWidth || innerWidth - 32;
    return w >= 960 ? COLUMNS : w >= 600 ? NARROW : PHONE;
  };
  const now = () => (guest ? open(columns() === PHONE) : b.layout()).filter(usable);
  const told = [];
  let arranging = false;

  // (Placed by moving what differs: what stays is never read or drawn again.)
  function place() {
    const list = now();
    const cols = columns();
    grid.style.setProperty("--cols", cols);
    for (const [id, t] of tiles) if (!list.some(x => x.id === id)) t.el.remove(), tiles.delete(id);
    list.forEach((x, i) => {
      if (!tiles.has(x.id)) tiles.set(x.id, isApp(x.id) ? appTile(b, x.id) : widgets.tile(x.id, { guest, has }));
      const { el, body } = tiles.get(x.id);
      el.style.setProperty("--w", Math.min(cols, x.w));
      el.style.setProperty("--h", x.h);
      if (body) body.inert = arranging;
      if (grid.children[i] !== el) grid.insertBefore(el, grid.children[i] ?? null);
    });
    if (arranging && b.moving !== true) list.forEach((x, i) => controls(b, x, tiles.get(x.id), list[i - 1], list[i + 1]));
    grid.querySelector(":scope > .bare")?.remove();
    if (!list.length && !guest) grid.append(h("div", { className: "bare" }, theme.state("Nothing on Home.", { act: h("button", { type: "button", className: "cw-btn primary", textContent: "Add widgets", onclick: () => dispatchEvent(new CustomEvent("craftworks:browser", { detail: { tab: "widgets" } })) }) })));
    if (!b.activity && list.some(x => isApp(x.id))) counting(b);
  }
  const arrange = () => {
    arranging = !arranging;
    grid.classList.toggle("arranging", arranging);
    if (!arranging) grid.querySelectorAll(".tools, .size, .corner").forEach(e => e.remove());
    place();
    told.forEach(f => f(arranging));
  };
  if (!guest) {
    dragging(b, grid, tiles, () => arranging);
    b.shown = { grid, tiles, place, columns };
  }
  // (A link, while arranging, opens nothing. A right click on a head or an app, or a finger's hold: arranging.)
  grid.addEventListener("click", e => arranging && e.target.closest("a") && (e.preventDefault(), e.stopPropagation()), true);
  grid.addEventListener("contextmenu", e => !guest && e.target.closest(".cw-widget > header, .cw-on-home") && (e.preventDefault(), arranging || arrange()));
  let was = columns();
  const width = new ResizeObserver(() => (!grid.isConnected ? width.disconnect() : columns() !== was && ((was = columns()), place())));
  width.observe(host);
  place();
  if (!guest) dispatchEvent(new CustomEvent("craftworks:home")); // (something may be on its way here: `pin-drag`)
  return { redraw: place, arrange, onArrange: f => told.push(f) };
}
