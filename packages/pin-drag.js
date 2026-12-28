// PINNING BY DRAGGING, a component: a thing is pinned by dropping it in a pinned area and unpinned by dragging it out
// (owner 12-25: "the pin icon is ugly … drag and drop into pin area or remove from pin area. for mobile, long press and
// drag and drop too"). A mouse drags at once; a finger holds first, so a swipe still scrolls and a tap still opens.
//
//   const drag = await ctx.require("pin-drag");
//   drag.area(el, { over, around })      // a PINNED AREA: `el`. `over`: the larger element a drop counts on (the dock's
//                                        // bar); `around`: what the area heads — with the area scrolled out of sight, a
//                                        // place to drop shows at the top of what is seen of it
//   drag.empty("a note")                 // what an area shows with nothing in it yet
//   drag.how("an app", "to the bar")     // the words of how, for a mouse and for a finger
//   box.append(drag.item(box, { ref, name, on, kept, ghost }))   // `box` can be dragged. `on`: pinned now; `kept`: this
//                                        // is its place in the area (dragged out: unpinned); `ghost()`: what follows
//   drag.item(box, { …, to, lift, done })   // `lift()`: picked up; `done(did)`: let go (false: nothing came of it).
//                                        // `to` ({ label, move(x, y) → inside, end(dropped) }): another place it can be
//                                        // dropped, and nothing is pinned then (Home); `only`: there alone, never pinned (a
//                                        // widget; its box takes no Pin button)
//   drag.now(refs)   drag.onChange(fn)   // the pins read, with what was just dropped and is still being saved
//   drag.busy(redraw)                    // true while something is held: `redraw` is called once it is let go
//
// WITHOUT DRAGGING: `item` gives back a button in words, "Pin" or "Unpin", unseen until it has the focus — by Tab, by a
// right click (or the menu key) on the thing, or by holding it and letting go without moving. A screen reader has it always.
const HOLD = 420; // ms a finger rests before the thing is picked up
const SLOP = 9; // px a finger may tremble while it rests
const START = 6; // px a mouse moves before a press is a drag

// WHAT A DROP DOES (pure): pinned (true), unpinned (false), or nothing (null).
export const outcome = ({ on, kept, inside }) => (inside ? (on ? null : true) : kept && on ? false : null);

export async function start(ctx) {
  const pins = await (await ctx.require("edge")).pins();
  const { h } = await ctx.require("theme");
  const style = document.createElement("style");
  style.textContent = `@layer components {
    .cw-pin-item { position: relative; -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }
    .cw-pin-item.held { opacity: .35; }
    .cw-pinning, .cw-pinning * { cursor: grabbing !important; }
    .cw-pin-key { position: absolute; z-index: 3; left: 50%; bottom: 0; translate: -50% 0; opacity: 0; pointer-events: none; font: inherit; font-size: var(--cw-text-sm); font-weight: 600; line-height: 1.4;
      padding: 4px 14px; border: 0; border-radius: var(--cw-radius-pill); background: var(--cw-accent); color: var(--cw-accent-fg); box-shadow: var(--cw-shadow-lg); cursor: pointer; white-space: nowrap; }
    .cw-pin-item:has(> .cw-pin-key:focus) > .cw-pin-key { opacity: 1; pointer-events: auto; }
    .cw-pin-key + .cw-pin-key { bottom: 34px; }
    .cw-pin-empty { display: grid; place-items: center; box-sizing: border-box; min-height: 60px; margin: var(--cw-space-2) 0; padding: var(--cw-space-3); border: 1.5px dashed var(--cw-line);
      border-radius: var(--cw-radius); color: var(--cw-muted); font-size: var(--cw-text-sm); text-align: center; }
    .cw-pin-touch { display: none; }
    @media (hover: none) and (pointer: coarse) { .cw-pin-touch { display: inline; } .cw-pin-mouse { display: none; } }
    /* While something is held, every place it can go shows itself; the one under it, more. */
    .cw-pinning .cw-pin-area { border-radius: var(--cw-radius); outline: 2px dashed var(--cw-accent); outline-offset: -2px; }
    .cw-pinning .cw-pin-area .cw-pin-empty { border-color: transparent; }
    .cw-pinning .cw-pin-area.under { background: var(--cw-accent-soft); outline-style: solid; }
    .cw-pin-bar { position: fixed; z-index: 90; display: grid; place-items: center; box-sizing: border-box; height: 64px; border-radius: var(--cw-radius); outline: 2px dashed var(--cw-accent); outline-offset: -2px;
      background: var(--cw-surface); color: var(--cw-accent); font-weight: 600; box-shadow: var(--cw-shadow-lg); }
    .cw-pin-bar.under { background: var(--cw-accent); color: var(--cw-accent-fg); }
    .cw-pin-ghost { position: fixed; z-index: 2147482600; left: 0; top: 0; display: grid; justify-items: center; gap: 6px; }
    .cw-pin-ghost > :last-child { filter: drop-shadow(0 8px 14px rgb(0 0 0 / .3)); }
    .cw-pin-ghost b { padding: 2px 10px; border-radius: var(--cw-radius-pill); background: var(--cw-fg); color: var(--cw-bg); font-size: var(--cw-text-xs); font-weight: 600; }
    .cw-pin-ghost b:empty { visibility: hidden; }
    .cw-pin-said { position: fixed; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
}`;
  const said = h("div", { className: "cw-pin-said", role: "status" });
  document.head.append(style);
  document.body.append(said);

  // WHAT IS PINNED NOW: the table's, and over it what was just asked and is still being written (a save takes seconds;
  // the thing moves at once, and goes back if the save fails).
  const want = new Map(); // ref → { on }
  const told = new Set();
  const tell = () => told.forEach(f => f());
  pins.onChange(tell);
  const now = refs => [...new Set([...refs, ...want.keys()])].filter(r => want.get(r)?.on ?? true);
  const last = new Map(); // ref → its save under way (one after another: the last asked is what stays)
  function set(ref, on, name) {
    const mine = { on };
    want.set(ref, mine);
    said.textContent = `${name} ${on ? "pinned" : "unpinned"}`;
    tell();
    const save = (last.get(ref) ?? Promise.resolve()).then(() => pins.set(ref, on)).catch(e => ctx.failed("pin failed", e, `${ref}: ${e?.message ?? e}`));
    last.set(ref, save);
    save.then(() => {
      if (last.get(ref) === save) last.delete(ref);
      if (want.get(ref) === mine) want.delete(ref), tell();
    });
  }

  const areas = new Set();
  const within = (r, x, y) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  // WHAT IS SEEN of an element: cut by everything that scrolls around it, an app's frame included.
  const seen = el => new Promise(ok => {
    const o = new IntersectionObserver(([e]) => (o.disconnect(), ok(e.intersectionRect)));
    o.observe(el);
  });
  function area(el, { over = el, around = null } = {}) {
    for (const a of areas) if (!a.el.isConnected && a.used) areas.delete(a);
    areas.add({ el, over, around });
  }

  let held = null; // what is being dragged
  const waiting = new Set();
  const busy = f => !!held && !!waiting.add(f);

  function lift(it, x, y, touch) {
    const g = h("div", { className: "cw-pin-ghost", ariaHidden: "true" }, h("b"), it.ghost()); // (its label above: below, the end of the screen would cut it on the bar)
    held = { it, g, touch, bars: [], at: [], inside: false, label: g.querySelector("b") };
    it.el.classList.add("held");
    document.documentElement.classList.add("cw-pinning");
    document.body.append(g);
    const mine = held;
    it.lifted?.();
    for (const a of areas) {
      if (it.only || !a.el.isConnected) continue;
      a.used = true;
      // (Something lying in the wider place already, and not pinned, is pinned only on the area itself: a nudge does nothing.)
      const place = !it.kept && a.over.contains(it.el) ? a.el : a.over;
      place.classList.add("cw-pin-area");
      held.at.push(place);
      if (a.around) Promise.all([seen(a.el), seen(a.around)]).then(([own, all]) => {
        if (held !== mine || !all.width) return;
        held.top = all.top + 4; // (never above what is seen: an app's frame cuts it there)
        if (own.height >= 48) return;
        const bar = h("div", { className: "cw-pin-bar", textContent: it.kept ? "Pinned" : "Drop here to pin" });
        bar.style.cssText = `left:${all.left + 8}px;top:${all.top + 8}px;width:${all.width - 16}px`;
        document.body.append(bar);
        held.bars.push(bar);
        move(held.x, held.y);
      });
    }
    move(x, y);
  }
  function move(x, y) {
    const { it, g, touch, bars, at, label } = held;
    held.x = x;
    held.y = y;
    held.inside = false;
    for (const p of [...at, ...bars]) {
      const under = within(p.getBoundingClientRect(), x, y);
      p.classList.toggle("under", under);
      held.inside ||= under;
    }
    held.there = !!it.to?.move(x, y) && !held.inside;
    const to = outcome({ ...it, inside: held.inside });
    label.textContent = held.there ? it.to.label : to === null ? "" : to ? "Pin" : "Unpin";
    // (Above a finger, which would hide it.)
    const [w, t] = [g.offsetWidth, g.offsetHeight];
    g.style.transform = `translate(${x - w / 2}px, ${Math.max(held.top ?? -Infinity, touch ? y - t - 12 : y - t + g.lastChild.getBoundingClientRect().height / 2)}px)`;
  }
  addEventListener("craftworks:home", () => held && move(held.x, held.y)); // (Home came into view under what is held)
  function drop(cancelled = false) {
    const { it, g, bars, at, inside, there } = held;
    held = null;
    it.el.classList.remove("held");
    document.documentElement.classList.remove("cw-pinning");
    for (const p of at) p.classList.remove("cw-pin-area", "under");
    for (const b of bars) b.remove();
    // (Kept under the pointer until the press is over: the click that ends it lands on nothing, and opens nothing.)
    g.style.opacity = 0;
    setTimeout(() => g.remove());
    const to = cancelled || there ? null : outcome({ ...it, inside });
    const redraws = [...waiting];
    waiting.clear();
    it.to?.end(there && !cancelled);
    if (to !== null) set(it.ref, to, it.name);
    it.done?.(to !== null || (there && !cancelled));
    redraws.forEach(f => f());
  }

  // (A control within the thing keeps its own press.)
  const own = (e, el) => {
    const c = e.target.closest?.("button, input, textarea, select, video, audio");
    return !!c && c !== el && el.contains(c);
  };
  function item(el, { ref, name, on, kept = false, ghost, className = "", to = null, only = false, lift: lifted = null, done = null }) {
    const it = { el, ref, name, on, kept, ghost, to, only, lifted, done };
    const key = h("button", { type: "button", className: `cw-pin-key ${className}`.trim(), textContent: on ? "Unpin" : "Pin", ariaLabel: `${on ? "Unpin" : "Pin"} ${name}` });
    key.dataset.pin = `${ref}${kept ? " kept" : ""}`;
    key.onmousedown = e => e.preventDefault(); // (the focus stays, and with it the button)
    key.onkeydown = e => void (e.stopPropagation(), e.key === "Escape" && key.blur()); // (never `false` back: that stops the key)
    key.onclick = e => {
      e.preventDefault();
      e.stopPropagation();
      if (e.detail) key.blur(); // (pressed by a pointer: done with it; by the keyboard: the focus stays, `keepFocus`)
      set(ref, !on, name);
    };
    el.classList.add("cw-pin-item");
    for (const a of [el, ...el.querySelectorAll("a, img")]) a.draggable = false;

    // A MOUSE.
    el.addEventListener("pointerdown", e => {
      if (e.pointerType !== "mouse" || e.button || e.ctrlKey || held || own(e, el)) return;
      let mine = false;
      const go = m => {
        if (!mine && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < START) return;
        if (!m.buttons) return end(true);
        if (!mine) return (mine = true), lift(it, m.clientX, m.clientY, false);
        move(m.clientX, m.clientY);
      };
      const end = cancelled => {
        off.abort();
        if (mine) drop(cancelled);
      };
      const off = new AbortController();
      const at = { signal: off.signal };
      addEventListener("pointermove", go, at);
      addEventListener("pointerup", () => end(false), at);
      addEventListener("dragstart", d => d.preventDefault(), at); // (the browser's own drag, of a link or of marked words, would take the pointer)
      addEventListener("pointercancel", () => end(true), at);
      addEventListener("blur", () => end(true), at);
      addEventListener("keydown", k => k.key === "Escape" && mine && (k.stopPropagation(), end(true)), { ...at, capture: true });
    });

    // A FINGER: rests on it, then it is picked up. Moved before that, it is a scroll, and nothing of ours. (Listened to
    // on the thing itself: a finger's events stay with what it touched first, even once a redraw took that away.)
    let touch = null; // { x, y, timer, up, moved }
    const letGo = cancelled => {
      const t = touch;
      touch = null;
      clearTimeout(t?.timer);
      if (t?.up) drop(cancelled || !t.moved);
      return t;
    };
    el.addEventListener("touchstart", e => {
      if (e.touches.length > 1 || held || own(e, el)) return void letGo(true);
      const { clientX: x, clientY: y } = e.touches[0];
      const t = (touch = { x, y, up: false, moved: false });
      t.timer = setTimeout(() => ((t.up = true), lift(it, x, y, true)), HOLD);
    }, { passive: true });
    el.addEventListener("touchmove", e => {
      if (!touch) return;
      const { clientX: x, clientY: y } = e.touches[0];
      const far = Math.hypot(x - touch.x, y - touch.y) > SLOP;
      if (!touch.up) return void (far && letGo(true));
      if (e.cancelable) e.preventDefault(); // (picked up: the page stays still)
      touch.moved ||= far;
      if (touch.moved) move(x, y);
    }, { passive: false });
    el.addEventListener("touchend", e => {
      const t = letGo(false);
      if (!t?.up) return;
      if (e.cancelable) e.preventDefault(); // (no click: held, it does not open)
      // (Its box may have been drawn anew meanwhile: the button of the one there is.)
      if (!t.moved) (key.isConnected ? key : [...document.querySelectorAll(".cw-pin-key")].find(k => k.dataset.pin === key.dataset.pin))?.focus({ preventScroll: true });
    });
    el.addEventListener("touchcancel", () => letGo(true));

    // The right click, the menu key; and a finger's hold, whose own menu would take the finger away.
    el.addEventListener("contextmenu", e => {
      if (own(e, el) || (!key.isConnected && !touch)) return;
      e.preventDefault();
      if (!touch && !held) key.focus({ preventScroll: true });
    });
    return key;
  }

  // REDRAWN BY `draw`, the focus where it was: the same thing's button (or, its place in the area gone, the other one's).
  function keepFocus(host, draw) {
    const at = document.activeElement;
    const was = host.contains(at) ? at.dataset.pin ?? at.closest(".cw-pin-item")?.querySelector(".cw-pin-key")?.dataset.pin : null;
    const link = was && !at.dataset.pin;
    draw();
    if (!was) return;
    const keys = [...host.querySelectorAll(".cw-pin-key")];
    const key = keys.find(k => k.dataset.pin === was) ?? keys.find(k => k.dataset.pin === was.replace(/ kept$/, ""));
    (link ? key?.closest(".cw-pin-item")?.querySelector("a") : key)?.focus({ preventScroll: true });
  }

  const how = (what, to) => [h("span", { className: "cw-pin-mouse", textContent: `Drag ${what} ${to}.` }), h("span", { className: "cw-pin-touch", textContent: `Touch and hold ${what}, then drag it ${to}.` })];
  const empty = what => h("p", { className: "cw-pin-empty" }, h("span", {}, ...how(what, "here to pin it")));

  return { area, item, how, empty, now, onChange: f => (told.add(f), () => told.delete(f)), busy, keepFocus };
}
