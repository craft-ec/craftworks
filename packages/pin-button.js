// PIN BUTTON, a component: the one pin for every page — pressed when the thing is pinned, kept in step with the
// account's pins (the `edge` capability) by itself. A page only places it (position, size).
//
//   const pin = await ctx.require("pin-button");
//   el.append(pin.button("notes:<id>", { onSet: on => … }))
// A button is NEVER put inside a `#` link: the loader takes every click on one. Place it beside the link.
export async function start(ctx) {
  const pins = await (await ctx.require("edge")).pins();
  const { has, set } = pins;
  const t = { onChange: pins.onChange };

  // One look for a pin everywhere: unpinned grey and faint, pinned filled in the accent. A page places it (position, size).
  const { icon } = await ctx.require("theme");
  const style = document.createElement("style");
  style.textContent = `@layer components {

    .cw-pin { border: 0; background: none; cursor: pointer; line-height: 1; padding: var(--cw-space-1); border-radius: 50%; display: inline-grid; place-items: center; color: var(--cw-muted); }
    .cw-pin[aria-pressed="false"]:not(:hover, :focus-visible) { opacity: .55; }
    .cw-pin[aria-pressed="true"] { color: var(--cw-accent); }
    .cw-pin[aria-pressed="true"] .cw-i { fill: currentColor; }
    .cw-pin:hover { background: var(--cw-hover); }
    .cw-pin.small { font-size: 14px; }
}`;
  document.head.append(style);

  // Every live button follows the table: a pin changed anywhere (this page, another tab, another node) shows at once.
  const buttons = new Set();
  const paint = (b, on) => {
    b.setAttribute("aria-pressed", String(on));
    b.title = on ? "Unpin" : "Pin";
  };
  // (Read with `await`: the same in the page and in an app's frame.)
  t.onChange(async () => {
    for (const b of buttons) {
      if (!b.isConnected) buttons.delete(b);
      else paint(b, await has(b.dataset.ref));
    }
  });

  function button(ref, { onSet, className = "" } = {}) {
    const b = Object.assign(document.createElement("button"), { type: "button", className: `cw-pin ${className}`.trim() });
    b.append(icon("pin"));
    b.dataset.ref = ref;
    paint(b, false);
    (async () => paint(b, await has(ref)))();
    b.onclick = async e => {
      e.stopPropagation();
      const on = b.getAttribute("aria-pressed") !== "true";
      paint(b, on); // at once; the table's change confirms it (or puts it back if the write fails)
      onSet?.(on);
      set(ref, on).catch(async err => {
        paint(b, await has(ref));
        ctx.failed("pin failed", err, `${ref}: ${err?.message ?? err}`);
      });
    };
    buttons.add(b);
    return b;
  }

  return { button };
}
