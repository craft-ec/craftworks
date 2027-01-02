// LEFT OFF, a component: a thing in a list of what was left part way ("Continue watching", Home's Continue), with a way to
// take it off that list (onlyabrak, 2027-01-02: "allow user to remove items from continue playing"). It stays in its place
// until the list is drawn anew, saying so, with a way back.
//
//   const { removable } = await ctx.require("left-off");
//   list.append(removable(tile, x, title))      // tile: its link; x: as `now-playing.recent` gave it
const CSS = `@layer components {
  .cw-left { position: relative; display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; min-width: 0; }
  .cw-left > button.off { position: absolute; top: 6px; right: 6px; z-index: 1; display: grid; place-items: center; width: 32px; height: 32px; padding: 0; border: 0; border-radius: 50%; background: rgba(20, 20, 22, .7); color: #fff; font-size: 1rem; cursor: pointer; opacity: 0; transition: opacity .15s; }
  .cw-left:is(:hover, :focus-within) > button.off { opacity: 1; }
  .cw-left > button.off:hover { background: rgba(20, 20, 22, .95); }
  .cw-left > button.off:focus-visible { outline: 2px solid var(--cw-accent); outline-offset: 2px; }
  @media (hover: none) { .cw-left > button.off { opacity: 1; } .cw-left > button.off::after { content: ""; position: absolute; inset: -6px; } }
  /* (A line of a list: at its end, on the list's own ground.) */
  .cw-left > .cw-row { padding-right: 48px; }
  .cw-left > .cw-row ~ button.off { top: 50%; translate: 0 -50%; background: none; color: var(--cw-muted); }
  .cw-left > .cw-row ~ button.off:hover { background: var(--cw-hover); color: var(--cw-fg); }
  .cw-left > .gone { display: flex; flex-wrap: wrap; align-items: center; align-content: center; justify-content: center; gap: var(--cw-space-2); min-height: 56px; margin: 0; color: var(--cw-muted); font-size: var(--cw-text-sm); }
  .cw-left > .tile ~ .gone { position: absolute; inset: 0; }
  .cw-left > .gone.said { position: static; color: var(--cw-danger); }
  .cw-left[hidden], .cw-left > .gone[hidden] { display: none; }
  .cw-rows > .cw-left:last-child > .cw-row { border-bottom: 0; }
  .cw-left.off > a { visibility: hidden; }
  .cw-left.off > .cw-row { display: none; }
  .cw-left.off > button.off { display: none; }
}`;
export async function start(ctx) {
  const { h, icon } = await ctx.require("theme");
  document.head.append(h("style", { textContent: CSS }));

  function removable(tile, x, title) {
    const gone = h("p", { className: "gone", role: "status", hidden: true });
    const off = h("button", { type: "button", className: "off", title: "Remove from this list", ariaLabel: `Remove ${title} from this list`, onclick: () => go(true) }, icon("close"));
    const undo = h("button", { type: "button", className: "cw-btn", textContent: "Undo", ariaLabel: `Undo: ${title} back on this list`, onclick: () => go(false) });
    const el = h("div", { className: "cw-left" }, tile, off, gone);
    const show = is => (el.classList.toggle("off", is), (gone.hidden = !is));
    // (Shown at once; not saved after all, it is back as it was, and why is said.)
    async function go(is) {
      const now = await ctx.require("now-playing");
      show(is);
      gone.classList.remove("said");
      gone.replaceChildren("Removed", undo);
      (is ? undo : off).focus({ preventScroll: true });
      undo.disabled = off.disabled = true;
      try {
        await now.forget(x.ref, is ? null : x);
      } catch (e) {
        ctx.failed("left-off", e, `${x.ref}: ${e?.message ?? e}`);
        show(!is);
        if (is) gone.classList.add("said"), (gone.hidden = false), gone.replaceChildren(await ctx.say(e));
      }
      undo.disabled = off.disabled = false;
    }
    return el;
  }
  return { removable };
}
