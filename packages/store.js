// APP STORE, an app (ARCHITECTURE §1, "The desktop"): every app in the catalog — this site's for now — with what it is,
// what it needs a space to enable, and Install or Remove (`installed`). An app not ours is offered only once apps run in
// their own frames (FOUNDATION.md build order 8): until then the catalog is the site's own apps.
export async function mount(ctx, el) {
  const installed = await ctx.require("installed");
  const { h, icon, appIcon, head, state } = await ctx.require("theme");
  const { byCategory } = await ctx.require("app-icons");
  el.innerHTML = `<style>@layer apps {
    .st { max-width: 1120px; margin-inline: auto; box-sizing: border-box; padding: var(--cw-space-5) var(--cw-gutter) calc(var(--cw-space-5) * 2); }
    .st .find { position: relative; max-width: 420px; margin-top: var(--cw-space-4); }
    .st .find .cw-i { position: absolute; left: 12px; top: 50%; translate: 0 -50%; color: var(--cw-muted); }
    .st .find input { width: 100%; box-sizing: border-box; padding: 10px 12px 10px 38px; font-size: 1rem; }
    .st h2 { margin: calc(var(--cw-space-5) * 1.5) 0 var(--cw-space-2); }
    .st ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 330px), 1fr)); column-gap: calc(var(--cw-space-5) * 1.5); }
    .st li { display: grid; grid-template-columns: 60px minmax(0, 1fr) auto; column-gap: var(--cw-space-4); align-items: center; padding: var(--cw-space-4) 0; border-bottom: 1px solid var(--cw-line); }
    .st li b { font-size: 1.0625rem; font-weight: 650; }
    .st li p { margin: 0; color: var(--cw-muted); font-size: var(--cw-text-sm); line-height: 1.4; }
    .st .do { display: grid; justify-items: center; gap: 2px; }
    .st .do .open { background: var(--cw-accent-soft); color: var(--cw-accent); border-color: transparent; border-radius: var(--cw-radius-pill); padding: 5px 18px; min-height: 0; }
    .st .do .go { border-radius: var(--cw-radius-pill); padding: 5px 18px; font-size: var(--cw-text-sm); font-weight: 600; }
    .st .do .off { border: 0; background: none; color: var(--cw-muted); font-size: var(--cw-text-xs); padding: 4px 8px; }
    .st .do .off:hover { color: var(--cw-danger); }
  }</style><div class="st"></div>`;
  const root = el.querySelector(".st");
  const said = h("p", { className: "said", hidden: true });
  // THE CATALOG: a VIEW (`ctx.view`) — what is installed read, drawn, and drawn again when it changes (here or on
  // another device of the account).
  const list = h("div");
  const find = h("input", { type: "search", placeholder: "Find an app", ariaLabel: "Find an app" });
  root.replaceChildren(head("App Store", { sub: "Every app here is yours to add or remove. Removing one keeps what you made with it." }), h("div", { className: "find" }, icon("search"), find), said, list);
  // WHAT IS TYPED: only the apps whose name, kind or words have it.
  const none = state("", {});
  const narrow = (box = list) => {
    const q = find.value.trim().toLowerCase();
    let shown = 0;
    for (const s of box.querySelectorAll("section")) {
      let here = 0;
      const off = !q && !!shelf() && s.dataset.shelf !== shelf(); // (what is typed is looked for on every shelf)
      for (const li of s.querySelectorAll("li")) li.hidden = !!q && !li.dataset.words.includes(q), here += !li.hidden;
      s.hidden = !here || off;
      shown += here;
    }
    none.hidden = !!shown;
    none.firstChild.textContent = `No app matches “${find.value.trim()}”.`;
  };
  // ITS SHELVES, in the side panel (`#/store/<kind of app>`): all of them, or one.
  const where = await ctx.require("where");
  const SHELF = { Communication: "chat", Media: "play", Community: "people", Office: "docs", Utilities: "folder", System: "cog" };
  const cats = byCategory(ctx.apps ?? []);
  // THE NAMES BEFORE 12-29 (Productivity, Social, Office suite), in a link kept or typed in the search: a shelf's address
  // opens the one that took its name, or every app if none did — never an empty page.
  const RENAMED = { social: "community", "office suite": "office" };
  const ONCE = { Community: "social", Office: "office suite productivity", Utilities: "productivity" };
  const APP_ONCE = { "/builder": "office", "/templates": "office" }; // (in Office until 12-30)
  const shelf = () => {
    const asked = decodeURIComponent(ctx.sub ?? "").toLowerCase();
    const s = RENAMED[asked] ?? asked;
    return cats.some(([c]) => c.toLowerCase() === s) ? s : "";
  };
  const shelves = () => where.menu([{ label: "All apps", icon: "store", href: "#/store", on: !shelf() }, ...cats.map(([c]) => ({ label: c, icon: SHELF[c] ?? "apps", href: `#/store/${encodeURIComponent(c.toLowerCase())}`, on: shelf() === c.toLowerCase() }))]);
  shelves();
  where.onMove(el, () => (shelves(), narrow()));
  find.oninput = () => narrow();
  const shelved = (c, s) => ((s.dataset.shelf = c.toLowerCase()), s);
  const v = ctx.view(list, {
    read: async () => [...(await installed.list()).map(a => a.route)].sort(),
    draw: haveList => {
      const have = new Set(haveList);
      // BY CATEGORY (`app-icons.byCategory`: the one grouping, Home's too).
      const box = h("div", {}, ...cats.map(([c, apps]) => shelved(c, h("section", { style: "margin:0" }, h("h2", { textContent: c }), h(
        "ul",
        {},
        ...apps.map(a => {
          const on = have.has(a.route);
          const set = to => installed.set(a.route, to).then(() => v.refresh(), e => ((said.textContent = ctx.say(e)), (said.hidden = false)));
          // Installed: OPEN is what is done here; Remove beside it, quiet (the system's own apps stay).
          const act = on
            ? [h("a", { className: "cw-btn open", href: ctx.entryOf(a), textContent: "Open" }), installed.system(a.route) ? null : h("button", { type: "button", className: "off", textContent: "Remove", title: `Remove ${a.name}: what you made with it stays yours`, onclick: () => set(false) })]
            : [h("button", { type: "button", className: "go", textContent: "Install", onclick: () => set(true) })];
          const li = h("li", {}, appIcon(a, 60), h("div", {}, h("b", { textContent: a.name }), h("p", { textContent: a.about ?? "" })), h("div", { className: "do" }, ...act));
          li.dataset.words = `${a.name} ${c} ${ONCE[c] ?? ""} ${APP_ONCE[a.route] ?? ""} ${a.about ?? ""}`.toLowerCase();
          return li;
        }),
      )))), none);
      narrow(box); // (drawn again after an install: still what was typed)
      return box;
    },
    // (Nothing installed is still a catalog to draw.)
    empty: () => false,
  });
  addEventListener("craftworks:installed", () => el.isConnected && v.refresh(), { signal: ctx.signal });
}
