// PLACES SIDE, a component (the layout's side slot — owner 10-15: "for all app, move spaces to side panel. youtube and
// reddit works like that"): every app's places in one panel (`places.side`), the app's own content beside it. On a
// phone the panel is a drawer: a ☰ button at the left of the page opens it, a choice or a tap outside closes it.
// Every app has it, Chat too (its conversations and channels are lines of it) — onlyabrak 12-24: one sidebar for all.
export async function mount(ctx, el) {
  const places = await ctx.require("places");
  const { h, icon } = await ctx.require("theme");
  const style = h("style", {
    textContent: `@layer components {
      /* THE ONE SIDEBAR: every app's, the same — a line is a picture and a name, the open one filled in the app's
         colour; what belongs to the open space (or to a page with parts) sits indented beneath it; Settings last. */
      .cw-side { width: 232px; box-sizing: border-box; padding: var(--cw-space-3) var(--cw-space-2); overflow-y: auto; scrollbar-width: thin; background: var(--cw-chrome); }
      .cw-side:empty { display: none; }
      .cw-side section { margin: 0; }
      .cw-side nav { min-height: 100%; display: flex; flex-direction: column; gap: var(--cw-space-5); }
      .cw-side ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 2px; }
      .cw-side li { min-width: 0; }
      .cw-side .line { display: flex; align-items: center; gap: 10px; box-sizing: border-box; width: 100%; min-height: 34px; margin: 0; padding: 4px 10px; border: 0; border-radius: var(--cw-radius-sm); background: none; color: inherit; font: inherit; line-height: 1.3; text-align: left; text-decoration: none; cursor: pointer; }
      .cw-side .line:hover { background: var(--cw-hover); }
      .cw-side .line > .pic { flex: none; width: 20px; height: 20px; display: grid; place-items: center; color: var(--cw-muted); }
      .cw-side .line > .pic .cw-i { width: 18px; height: 18px; }
      .cw-side .line > .what { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .cw-side .line.on { background: color-mix(in srgb, var(--cw-accent) 14%, transparent); color: var(--cw-accent); font-weight: 600; }
      .cw-side .line.on > .pic { color: inherit; }
      .cw-side .line.unread { font-weight: 600; }
      .cw-side .line.open { font-weight: 600; }
      .cw-side .line.add { color: var(--cw-muted); }
      .cw-side .line .cw-badge { flex: none; margin: 0; }
      .cw-side .line > .quiet { flex: none; display: grid; color: var(--cw-muted); }
      .cw-side .line > .quiet .cw-i { width: 15px; height: 15px; }
      .cw-side li > ul { margin: 2px 0 var(--cw-space-2) 19px; padding-left: 6px; border-left: 1px solid var(--cw-line); }
      .cw-side h4 { margin: 0 0 4px; padding: 0 10px; font-size: var(--cw-text-xs); color: var(--cw-muted); font-weight: 600; }
      .cw-side .ctl { padding: var(--cw-space-2) 10px; }
      .cw-side .foot { position: sticky; bottom: calc(-1 * var(--cw-space-3)); margin: auto 0 calc(-1 * var(--cw-space-3)); padding: var(--cw-space-2) 0 var(--cw-space-3); background: var(--cw-chrome); border-top: 1px solid var(--cw-line); }
      .cw-side-open { display: none; }
      @media (max-width: 760px) {
        .cw-side { width: min(300px, 84vw); }
        .cw-side .line { min-height: 44px; }
        .cw-side-open { display: inline-grid; place-items: center; position: fixed; left: 8px; bottom: calc((var(--cw-dock-h) + var(--cw-ask) - 44px) / 2); z-index: 46; width: 44px; height: 44px; padding: 0; border: 0; font-size: var(--cw-text-xl); border-radius: var(--cw-radius-sm); }
        .cw-side-open[hidden] { display: none; }
      }
    }`,
  });
  const panel = h("div");
  const slot = () => el.closest(".slot-side");
  const open = h("button", { type: "button", className: "cw-side-open cw-flat", title: "Menu", ariaLabel: "Menu", hidden: true, onclick: () => shut(!slot()?.classList.contains("open")) }, icon("menu"));
  const shut = on => (slot()?.classList.toggle("open", !!on), open.setAttribute("aria-expanded", String(!!on)));
  el.replaceChildren(style, panel);
  document.body.append(open);
  // A choice made, or a tap outside: the drawer closes (on a phone).
  // (A link's click is the loader's, stopped there: its press is heard, and the address changing.)
  panel.addEventListener("pointerup", e => e.target.closest(".line") && setTimeout(() => shut(false)));
  addEventListener("hashchange", () => shut(false), { signal: ctx.signal });
  addEventListener("pointerdown", e => !el.contains(e.target) && !open.contains(e.target) && shut(false), { signal: ctx.signal });
  addEventListener("keydown", e => e.key === "Escape" && shut(false), { signal: ctx.signal });
  ctx.signal?.addEventListener("abort", () => open.remove());
  places.side(panel);
  // The ☰ only where the panel has something to show.
  const showing = () => {
    open.hidden = !(panel.childElementCount && panel.textContent.trim());
  };
  new MutationObserver(showing).observe(panel, { childList: true });
}
