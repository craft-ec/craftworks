// SAVE PANEL, a component: "Add to…", after Save is pressed — the one place a thing is put in FOLDERS and PLAYLISTS, the
// same in every app (`actions` opens it from its Save button; Bookmarks beside each thing). It is saved already: ignored,
// the panel goes and it stays saved. Folders hold anything; playlists are offered for what plays. Both are bundles
// (`bundles`: `meta.folder`, `meta.playlist`), a tick one of its members.
// READ OR WATCH LATER is a folder like any other, made the first time it is ticked (`meta.later`).
//
//   const panel = await ctx.require("save-panel");
//   await panel.open(item, anchor, { saved })   // once it is closed: false when it was removed from what is saved here.
//                                               // saved: it is kept by its star (its Remove shown); not: one's own link
export async function start(ctx) {
  const [theme, kinds] = await Promise.all(["theme", "kinds"].map(n => ctx.require(n)));
  const { h, icon } = theme;
  const css = document.createElement("style");
  css.textContent = `@layer components {
    .cw-saving { position: fixed; z-index: 60; width: min(300px, calc(100vw - 16px)); box-sizing: border-box; max-height: min(460px, calc(100vh - 16px)); overflow-y: auto; display: grid; gap: var(--cw-space-2);
      padding: var(--cw-space-3); background: var(--cw-surface); color: var(--cw-fg); border: 1px solid var(--cw-line); border-radius: var(--cw-radius); box-shadow: var(--cw-shadow-lg); font-size: var(--cw-text-sm); }
    .cw-saving header { display: flex; align-items: center; gap: var(--cw-space-2); }
    .cw-saving header b { flex: 1; font-size: 1rem; }
    .cw-saving h4 { margin: var(--cw-space-2) 0 0; color: var(--cw-muted); font-size: var(--cw-text-xs); font-weight: 600; }
    .cw-saving .into { display: flex; align-items: center; gap: 10px; min-height: 40px; padding: 0 6px; border-radius: var(--cw-radius-sm); cursor: pointer; }
    .cw-saving .into:hover { background: var(--cw-hover); }
    .cw-saving .into input { width: 18px; height: 18px; margin: 0; flex: none; accent-color: var(--cw-accent); }
    .cw-saving .into span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .cw-saving form { display: flex; gap: 6px; }
    .cw-saving form input { flex: 1; min-width: 0; }
    .cw-saving p { margin: 0; color: var(--cw-muted); }
    .cw-saving p.said { color: var(--cw-danger); }
    .cw-saving p.said:empty { display: none; }
    @media (max-width: 640px) { .cw-saving { left: 8px !important; right: 8px; top: auto !important; bottom: 8px; width: auto; max-height: 70vh; } }
}`;
  document.head.append(css);
  const LATER = "Read or watch later";
  const plays = it => ["audio", "video"].includes(kinds.domain(it.kind));
  const rectOf = a => { const r = a?.getBoundingClientRect?.(); return r ? { left: r.left, top: r.top, bottom: r.bottom } : null; };

  let shut = null; // the one open, closed by the next
  async function open(it, anchor = null, { saved = true, at = rectOf(anchor) } = {}) {
    // (An app in its frame: the page's own panel — the app is told only whether it stays saved.)
    if (ctx.system) return ctx.system("save-panel", { ref: it.ref, saved, item: it.kind, by: at });
    shut?.();
    const bundles = await ctx.require("bundles");
    const said = h("p", { className: "said", role: "alert" });
    const list = h("div", {}, h("p", { textContent: "Reading your folders…" }));
    const playable = plays(it);
    let still = true;
    let done;
    const closed = new Promise(ok => (done = ok));
    const fail = e => (said.textContent = ctx.say(e));
    // ONE TICK: in, or out, at once; a failure puts it back.
    const tick = (title, on, run) => {
      const c = h("input", { type: "checkbox", checked: on, onchange: async () => {
        c.disabled = true;
        said.textContent = "";
        await run(c.checked).catch(e => ((c.checked = !c.checked), fail(e)));
        c.disabled = false;
      } });
      return h("label", { className: "into" }, c, h("span", { textContent: title }));
    };
    const into = b => tick(b.title, b.has, on => (on ? bundles.add(b.ref, it.ref) : bundles.drop(b.ref, it.ref)));
    const maker = (word, flag, box) => {
      const name = h("input", { className: "field", placeholder: `New ${word}`, ariaLabel: `New ${word}'s name`, maxLength: 120 });
      const go = h("button", { className: "cw-btn icon", title: `Make the ${word}`, ariaLabel: `Make the ${word}` }, icon("plus"));
      return h("form", { onsubmit: async e => {
        e.preventDefault();
        const title = name.value.trim();
        if (!title || go.disabled) return;
        go.disabled = true;
        said.textContent = "";
        await bundles.make(title, null, { [flag]: true, members: [it.ref] }).then(ref => (box.append(into({ ref, title, has: true })), (name.value = "")), fail);
        go.disabled = false;
      } }, name, go);
    };
    const draw = async () => {
      const all = (await bundles.mineFor(it.ref)).filter(b => b.ref !== it.ref);
      const later = all.find(b => b.later);
      let made = later?.ref ?? null;
      const first = tick(LATER, !!later?.has, async on => {
        if (made) return on ? bundles.add(made, it.ref) : bundles.drop(made, it.ref);
        made = await bundles.make(LATER, null, { folder: true, later: true, members: [it.ref] });
      });
      const folders = h("div", {}, first, ...all.filter(b => b.folder && b !== later).map(into));
      const lists = h("div", {}, ...all.filter(b => b.playlist).map(into));
      list.replaceChildren(h("h4", { textContent: "Folders" }), folders, maker("folder", "folder", folders), ...(playable ? [h("h4", { textContent: "Playlists" }), lists, maker("playlist", "playlist", lists)] : []));
      place();
    };
    const remove = saved && h("button", { type: "button", className: "cw-btn", textContent: "Remove from saved", onclick: async () => {
      remove.disabled = true;
      await (await ctx.require("actions")).setSaved(it.ref, false).then(() => ((still = false), close()), e => ((remove.disabled = false), fail(e)));
    } });
    const box = h("div", { className: "cw-saving", ariaLabel: "Add to" },
      h("header", {}, h("b", { textContent: saved ? "Saved. Add to…" : "Add to…" }), h("button", { type: "button", className: "cw-btn icon", title: "Close", ariaLabel: "Close", onclick: () => close() }, icon("close"))),
      list, said, remove || null);
    box.setAttribute("role", "dialog");
    const place = () => {
      const r = at ?? { left: innerWidth / 2 - 150, top: innerHeight / 3, bottom: innerHeight / 3 };
      box.style.left = `${Math.max(8, Math.min(r.left, innerWidth - box.offsetWidth - 8))}px`;
      const under = r.bottom + 6 + box.offsetHeight <= innerHeight - 8;
      box.style.top = `${under ? r.bottom + 6 : Math.max(8, r.top - 6 - box.offsetHeight)}px`;
    };
    // (Left by a press anywhere else, Escape, or another page.)
    const outside = e => !box.contains(e.target) && close();
    const key = e => e.key === "Escape" && close();
    const close = () => {
      if (shut === close) shut = null;
      box.remove();
      removeEventListener("pointerdown", outside, true);
      removeEventListener("blur", away);
      removeEventListener("keydown", key, true);
      removeEventListener("hashchange", close);
      done(still);
    };
    // (A press in an app's frame is not heard here: the page losing the focus to it is.)
    const away = () => setTimeout(() => document.activeElement?.tagName === "IFRAME" && box.dataset.used && close());
    shut = close;
    (anchor?.closest?.("dialog[open]") ?? document.body).append(box);
    place();
    box.addEventListener("focusin", () => (box.dataset.used = "1"));
    addEventListener("pointerdown", outside, true);
    addEventListener("blur", away);
    addEventListener("keydown", key, true);
    addEventListener("hashchange", close);
    ctx.background("save-panel: folders", draw().catch(e => (list.replaceChildren(), fail(e))));
    return closed;
  }
  return { open };
}
