// HEADER: a top bar like a Mac's menu bar. On the left: ⌂ (home) and the CURRENT APP's name; the search across every
// app; on the right: notifications, mentions, tasks (what is being saved or sent). The app's MENU — its sub-pages and actions, what it put
// under its route in `ctx.actions` — is the side panel's (`places-side`), never drawn here (owner 10-15: "remove the top
// navigation and maintain only side navigation"; until 10-18 the header still drew it until the panel took it over —
// the menu shown on top first, then moved to the side). The app's own component (the layout names it), so editing it is
// publishing the app, never the loader.
export function mount(ctx, el) {
  // (Its elements by `theme.h`, taken where each part first draws: the bar itself mounts at once.)
  const theme = ctx.require("theme");
  el.innerHTML = `
    <style>@layer components {
      .bar { display: flex; align-items: center; gap: 6px; background: var(--cw-chrome); height: var(--cw-bar); box-sizing: border-box;
        font-size: var(--cw-text-sm); position: relative; }
      .bar .name { white-space: nowrap; min-width: 0; font-size: 1rem; font-weight: 650; letter-spacing: -.01em; display: inline-flex; align-items: center; gap: 9px; }
      .bar .inbox > button { display: inline-flex; align-items: center; justify-content: center; min-width: 36px; height: 36px; font-size: 1rem; }
      .bar .name .close { border: 0; background: none; color: var(--cw-muted); font: inherit; font-size: 1.1em; line-height: 1; padding: 6px; border-radius: var(--cw-radius-sm); cursor: pointer; display: inline-grid; margin-left: -4px; }
      .bar .name .close .cw-i { width: 14px; height: 14px; }
      .bar .name .close:hover, .bar .name .close:focus-visible { background: var(--cw-hover); color: var(--cw-fg); }
      .bar .end { margin-left: auto; }
      .bar .find { position: relative; }
      .bar .find > input { font: inherit; padding: 5px 12px 5px 34px; border-radius: var(--cw-radius-sm); border: 1px solid var(--cw-line); width: 17em; background: var(--cw-surface); color: inherit; }
      .bar .find > .cw-i { position: absolute; left: 10px; top: 50%; translate: 0 -50%; color: var(--cw-muted); pointer-events: none; z-index: 62; }
      .bar .find .results { position: absolute; top: calc(100% + 4px); right: 0; z-index: 60; display: grid; padding: var(--cw-space-1); width: min(28em, calc(100vw - 32px));
        max-height: 70vh; overflow-y: auto; background: var(--cw-surface); border: 1px solid var(--cw-line); border-radius: var(--cw-radius); box-shadow: var(--cw-shadow-lg); }
      .bar .find .results[hidden] { display: none; }
      .bar .find .results .head { color: var(--cw-muted); font-size: var(--cw-text-xs); font-weight: 600; padding: 8px var(--cw-space-2) 2px; }
      .bar .find .results a, .bar .find .results button { display: block; text-align: left; font: inherit; color: inherit; text-decoration: none; border: 0; background: none;
        padding: 5px var(--cw-space-2); border-radius: var(--cw-radius-sm); cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .bar .find .results a:hover, .bar .find .results button:hover, .bar .find .results .sel { background: var(--cw-hover); }
      .bar .find .results .none { color: var(--cw-muted); padding: 6px var(--cw-space-2); margin: 0; }
      /* A PHONE: one row — the search its icon, opened over the whole bar while it is used. */
      @media (max-width: 640px) {
        .bar { gap: 6px; }
        .bar .find > input { width: 40px; height: 40px; padding: 0; box-sizing: border-box; border-color: transparent; background: none; cursor: pointer; }
        .bar .find > input::placeholder { color: transparent; }
        .bar .find { position: relative; }
        .bar .find:focus-within, .bar .find:has(.results:not([hidden])) { position: static; }
        .bar .find:focus-within > .cw-i, .bar .find:has(.results:not([hidden])) > .cw-i { left: 18px; }
        .bar .find:focus-within > input::placeholder { color: var(--cw-muted); }
        .bar .inbox > button { min-width: 40px; height: 40px; }
        .bar .tasks > button.failed { min-width: 40px; height: 32px; }
        .bar .tasks > button.failed .w { display: none; }
        .bar .find:focus-within > input, .bar .find:has(.results:not([hidden])) > input { position: absolute; inset: 6px 8px; z-index: 61; width: auto; height: auto; padding: 0 12px 0 36px; background: var(--cw-surface); border-color: var(--cw-line); font-size: 1rem; }
        .bar .find .results { left: 8px; right: 8px; width: auto; }
      }
      .bar .inbox > button { white-space: nowrap; }
      .bar .find, .bar .inbox, .bar .end { flex: 0 0 auto; }
      .bar .inbox { position: relative; }
      .bar .inbox .results { position: absolute; top: calc(100% + 4px); right: 0; z-index: 60; display: grid; padding: var(--cw-space-1); width: min(26em, calc(100vw - 32px));
        max-height: 70vh; overflow-y: auto; background: var(--cw-surface); border: 1px solid var(--cw-line); border-radius: var(--cw-radius); box-shadow: var(--cw-shadow-lg); }
      .bar .inbox .results[hidden] { display: none; }
      .bar .inbox .results button { display: grid; gap: 2px; text-align: left; font: inherit; color: inherit; border: 0; background: none; padding: 6px var(--cw-space-2);
        border-radius: var(--cw-radius-sm); cursor: pointer; }
      .bar .inbox .results button:hover { background: var(--cw-hover); }
      .bar .inbox .results .where { color: var(--cw-muted); font-size: var(--cw-text-xs); }
      .bar .inbox .results .why { color: var(--cw-danger); font-size: var(--cw-text-sm); }
      .bar .inbox .results button.new { position: relative; padding-left: 22px; }
      .bar .inbox .results button.new::before { content: ""; position: absolute; left: 8px; top: 12px; width: 8px; height: 8px; border-radius: 50%; background: var(--cw-accent); }
      .bar .inbox .results button.new .what { font-weight: 600; }
      .bar .inbox[data-of] .results > button:not(.new) { padding-left: 22px; }
      .bar .inbox .results .unread { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
      .bar .inbox .results .all { display: flex; justify-content: flex-end; }
      .bar .inbox .results .all button { color: var(--cw-muted); font-size: var(--cw-text-sm); }
      .bar .inbox .results .what { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .bar .tasks > button { position: relative; }
      .bar .tasks > button.doing::after { content: ""; position: absolute; left: 50%; top: 50%; width: 28px; height: 28px; margin: -14px 0 0 -14px; box-sizing: border-box; border-radius: 50%;
        border: 2px solid var(--cw-line); border-top-color: var(--cw-accent); animation: bar-turn 1s linear infinite; }
      .bar .tasks > button.failed::after { content: none; }
      .bar .tasks > button.failed { gap: 5px; padding: 0 10px; background: var(--cw-danger); color: var(--cw-surface); font-size: var(--cw-text-sm); font-weight: 650; }
      .bar .tasks > button.failed .w { margin-left: -2px; }
      @keyframes bar-turn { to { rotate: 1turn; } }
      .bar .tasks .live { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
      .bar .inbox .results .task { display: grid; grid-template-columns: 20px minmax(0, 1fr); gap: 2px 10px; align-items: center; box-sizing: border-box; width: 100%; padding: 8px var(--cw-space-2); min-width: 0; }
      .bar .tasks .task > * { grid-column: 2; }
      .bar .tasks .task > .pic { grid-column: 1; grid-row: 1; display: grid; place-items: center; color: var(--cw-muted); }
      .bar .tasks .task > .pic .cw-i { width: 18px; height: 18px; }
      .bar .tasks .task .ring { width: 14px; height: 14px; box-sizing: border-box; border-radius: 50%; border: 2px solid var(--cw-line); border-top-color: var(--cw-accent); animation: bar-turn 1s linear infinite; }
      .bar .inbox .results .task .what { white-space: normal; overflow-wrap: anywhere; }
      .bar .tasks .task.failed .what, .bar .tasks .task.failed > .pic { color: var(--cw-danger); font-weight: 600; }
      .bar .tasks .task .why { font-size: var(--cw-text-sm); }
      .bar .tasks .failed-row { display: flex; align-items: flex-start; }
      .bar .inbox .results .failed-row > .task { flex: 1; }
      .bar .inbox .results .again { flex: none; width: auto; margin-top: 4px; padding: 4px 10px; }
      .bar .inbox .results .put { flex: none; display: grid; place-items: center; width: 36px; height: 36px; padding: 0; }
      @media (prefers-reduced-motion: reduce) { .bar .tasks > button.doing::after, .bar .tasks .task .ring { animation: none; } }
      .bar .inbox .results .none { color: var(--cw-muted); padding: 6px var(--cw-space-2); margin: 0; }
      /* On a phone a list goes by the SCREEN's edges: its button is not at the bar's end. */
      @media (max-width: 640px) {
        .bar .inbox { position: static; }
        .bar .inbox .results { left: 8px; right: 8px; width: auto; }
      }

    }</style>
    <nav class="bar">
      <span class="name"></span>
      <span class="end"></span>
      <span class="inbox" data-of="recent"><button type="button" class="cw-flat" title="Notifications" aria-label="Notifications"></button><div class="results" hidden></div></span>
      <span class="inbox" data-of="mentions"><button type="button" class="cw-flat" title="Mentions" aria-label="Mentions"></button><div class="results" hidden></div></span>
      <span class="inbox tasks"><button type="button" class="cw-flat" title="Tasks" aria-label="Tasks"></button><span class="live" role="status"></span><div class="results" hidden></div></span>
      <span class="find"><input type="search" placeholder="Search or paste a link" aria-label="Search everything" autocomplete="off"><div class="results" hidden></div></span>
    </nav>`;
  // Its icons, as soon as the theme is here (it is what every page starts with).
  ctx.background("header: icons", theme.then(t => {
    for (const [at, name] of [[".inbox[data-of=recent] > button", "bell"], [".inbox[data-of=mentions] > button", "at"], [".tasks > button", "tasks"]]) {
      const b = el.querySelector(at);
      if (b && !b.querySelector(".cw-i")) b.prepend(t.icon(name));
    }
    el.querySelector(".find")?.prepend(t.icon("search"));
  }));
  // NOTIFICATIONS (the bell: a conversation or channel with its newest message, a post or a comment on a board) and
  // MENTIONS (@: every message, post or comment that mentions this person), newest first, each opened at that very item —
  // with how many are not read (`activity`). READ ONES STAY, quieter: looking at the list clears nothing.
  for (const box of el.querySelectorAll(".inbox[data-of]")) {
    const of = box.dataset.of;
    const btn = box.querySelector("button");
    const out = box.querySelector(".results");
    ctx.optional("header: activity", ctx
      .require("activity")
      .then(async activity => {
        const { h, icon, time, loading } = await theme;
        const badge = n => (n ? h("span", { className: "cw-badge", textContent: String(n) }) : null);
        const directory = await ctx.require("directory");
        const list = () => activity[of]();
        const drawBtn = () => btn.replaceChildren(...[icon(of === "recent" ? "bell" : "at"), badge(list().reduce((n, x) => n + x.count, 0))].filter(Boolean));
        let refused = null; // { key, why }: one that could not be opened, said on it
        let drawn = null; // what the list shows, so the same list is never drawn again under a finger
        let pressed = false;
        const openOne = async x => {
          const why = await ctx.optional("header: open", x.open(), () => "This could not be opened. Try again in a moment.");
          refused = why ? { key: x.key, why } : null;
          out.hidden = !why;
          drawList();
        };
        const row = x =>
          h("button", { type: "button", className: x.read ? "" : "new", onclick: () => ctx.background("header: open", openOne(x)) },
            h("span", { className: "where" }, x.by ? directory.nameEl(x.by) : null, ` · ${x.where}${x.on ? ` · on ${x.on}` : ""}${x.count > 1 ? ` · ${x.count} new` : ""} · `, time(x.at), x.read ? null : h("span", { className: "unread", textContent: "Not read" })),
            h("span", { className: "what", textContent: x.text }),
            refused?.key === x.key ? h("span", { className: "why", role: "status", textContent: refused.why }) : null);
        const drawList = () => {
          if (out.hidden || pressed) return;
          const all = list();
          const is = JSON.stringify([all, refused, activity.ready()]);
          if (is === drawn && out.firstChild) return;
          drawn = is;
          const top = out.scrollTop;
          const focused = [...out.querySelectorAll("button")].indexOf(document.activeElement);
          const none = of === "recent" ? "Nothing yet. Messages, posts and comments from your spaces and conversations show here." : "Nobody has mentioned you yet.";
          out.replaceChildren(
            ...(all.some(x => !x.read) ? [h("div", { className: "all" }, h("button", { type: "button", textContent: "Mark all as read", onclick: () => ctx.background("header: all read", activity.markAllRead(of)) }))] : []),
            ...(all.length ? all.map(row) : activity.ready() ? [h("p", { className: "none", textContent: none })] : [loading("Looking in your spaces…")]),
          );
          out.scrollTop = top;
          if (focused >= 0) out.querySelectorAll("button")[focused]?.focus({ preventScroll: true });
        };
        // (Never drawn again between a press and its click: the row pressed would be gone, and the click with it.)
        out.addEventListener("pointerdown", () => (pressed = true));
        for (const e of ["pointerup", "pointercancel"]) addEventListener(e, () => pressed && setTimeout(() => ((pressed = false), drawList())));
        drawBtn();
        activity.onChange(() => (drawBtn(), drawList()));
        btn.onclick = () => {
          out.hidden = !out.hidden;
          refused = drawn = null;
          drawList();
        };
      }), () => box.hidden = true);
    addEventListener("mousedown", e => !out.hidden && !box.contains(e.target) && (out.hidden = true), true);
  }
  // TASKS (`tasks`: what is being saved, sent, uploaded or deleted for this person, in words) — always there, beside the
  // other two: a ring round it while something is under way, and what FAILED said on it in red until it is put away or
  // saved (owner 12-24: the floating bubble is gone, so a failure is never only inside a closed list).
  {
    const box = el.querySelector(".tasks");
    const btn = box.querySelector("button");
    const out = box.querySelector(".results");
    const live = box.querySelector(".live");
    const told = new Set(); // failures already spoken
    ctx.optional("header: tasks", (async () => {
      const [tasks, { h, icon, time }] = await Promise.all([ctx.require("tasks"), theme]);
      const LOOK = { failed: "alert", done: "check" };
      const row = x => {
        const go = x.href && x.href !== location.hash;
        const line = h(go ? "button" : "div", { className: `task ${x.s}` },
          h("span", { className: "pic" }, LOOK[x.s] ? icon(LOOK[x.s]) : h("span", { className: "ring" })),
          h("span", { className: "what", textContent: x.what }),
          x.why ? h("span", { className: "why", textContent: x.why }) : null,
          h("span", { className: "where" }, [x.where, x.s === "doing" ? "in progress" : ""].filter(Boolean).join(" · "), x.s !== "doing" && x.at ? [x.where ? " · " : "", time(x.at)] : null));
        if (go) (line.type = "button"), (line.title = "Open the page it was started on"), (line.onclick = () => ((out.hidden = true), (location.hash = x.href)));
        return x.s === "failed" ? h("div", { className: "failed-row" }, line, x.retry ? h("button", { type: "button", className: "again", textContent: "Try again", onclick: () => x.retry() }) : null, h("button", { type: "button", className: "cw-flat put", title: "Put away", ariaLabel: `Put away: ${x.what}`, onclick: () => ctx.background("header: put away", tasks.putAway(x.id)) }, icon("close"))) : line;
      };
      let asked = 0;
      const draw = async () => {
        const n = ++asked;
        const list = await tasks.list();
        if (n !== asked) return;
        const failed = list.filter(x => x.s === "failed");
        const doing = list.some(x => x.s === "doing");
        btn.classList.toggle("doing", doing);
        btn.classList.toggle("failed", !!failed.length);
        btn.title = btn.ariaLabel = failed.length ? `Tasks: ${failed.length} failed` : doing ? "Tasks: in progress" : "Tasks";
        btn.replaceChildren(icon(failed.length ? "alert" : "tasks"), ...(failed.length ? [h("span", { className: "n", textContent: String(failed.length) }), h("span", { className: "w", textContent: " failed" })] : []));
        const fresh = failed.filter(x => !x.ids?.every(i => told.has(i)));
        for (const x of failed) x.ids?.forEach(i => told.add(i));
        if (fresh.length) live.textContent = fresh.map(x => `${x.what}. ${x.why ?? ""}`).join(" ");
        if (!out.hidden) out.replaceChildren(...(list.length ? list.map(row) : [h("p", { className: "none", textContent: "Nothing is being saved or sent." })]));
      };
      const tick = () => ctx.background("header: tasks", draw());
      tasks.onChange(tick);
      tick();
      btn.onclick = () => ((out.hidden = !out.hidden), tick());
    })(), () => (box.hidden = true));
    addEventListener("mousedown", e => !out.hidden && !box.contains(e.target) && (out.hidden = true), true);
  }
  // SEARCH, across every app: a shared item's LINK (`items.linkOf`, from any address — a node's, a server's own domain)
  // or its reference opens it; `#tag` its tag's page; text finds APPS, SPACES, PEOPLE (`person.mentionable`: their
  // card) and ITEMS of every kind — what this person reads (their spaces, whom they follow) and Discover's.
  {
    const box = el.querySelector(".find");
    const input = box.querySelector("input");
    const out = box.querySelector(".results");
    const close = () => (out.hidden = true);
    const go = href => (close(), (input.value = ""), (location.hash = href));
    let itemsHeld = null; // the items read once per opening of the search (not per key)
    let asked = 0;
    async function find() {
      const { h, appIcon } = await theme;
      const q = input.value.trim();
      const n = ++asked;
      if (!q) return close();
      const [items, space, person, kinds] = await Promise.all(["items", "space", "person", "kinds"].map(x => ctx.require(x)));
      const groups = [];
      const ref = items.refOf(q);
      if (ref) {
        const page = /#\/\S*\/p\//.test(q) ? q.slice(q.indexOf("#")) : null;
        groups.push(["Open", [h("button", { type: "button", textContent: "Open this item", onclick: async () => go(page ?? items.pageOf(ref, (await items.get(ref))?.kind ?? "post")) })]]);
      } else if (/^did:craftec:[1-9A-HJ-NP-Za-km-z]{20,64}$/.test(q)) {
        // A PERSON's id: their card, and their space.
        const shownAs = (await ctx.require("directory")).nameEl(q);
        groups.push(["Person", [h("button", { type: "button", onclick: e => person.open(e.currentTarget, q) }, "", shownAs, " — their card"), h("a", { href: `#/u/${q}`, textContent: "Their space", onclick: e => (e.preventDefault(), go(`#/u/${q}`)) })]]);
      } else if (/^(space:)?[0-9a-f]{64}$/.test(q)) {
        // A SPACE's id: opened (yours, or a public one).
        const id = q.replace(/^space:/, "");
        const known = [...(await space.mine()), ...(await items.publicSpaces())].find(s => s.id === id);
        groups.push(["Space", [h("a", { href: `#/s/${id}`, textContent: `${known?.name ?? "This space"}`, onclick: e => (e.preventDefault(), go(`#/s/${id}`)) })]]);
      } else if (/^#[^\s#]+$/.test(q)) {
        groups.push(["Tag", [h("a", { href: `#/tag/${encodeURIComponent(q.slice(1).toLowerCase())}`, textContent: `# ${q.slice(1).toLowerCase()}`, onclick: e => (e.preventDefault(), go(`#/tag/${encodeURIComponent(q.slice(1).toLowerCase())}`)) })]]);
      } else {
        const t = q.replace(/^@/, "").toLowerCase();
        const apps = ctx.apps.filter(a => (a.views ?? []).includes("personal") && a.name.toLowerCase().includes(t));
        if (apps.length) groups.push(["Apps", apps.slice(0, 5).map(a => h("a", { href: ctx.entryOf(a), onclick: e => (e.preventDefault(), go(`#${a.route}`)) }, appIcon(a), ` ${a.name}`))]);
        const mine = (await space.mine()).filter(s => s.kind === "server" && !s.group);
        const pub = await items.publicSpaces();
        const seen = new Set();
        const sps = [...mine, ...pub].filter(s => s?.name && s.name.toLowerCase().includes(t) && !seen.has(s.id) && seen.add(s.id)).slice(0, 5);
        if (sps.length) groups.push(["Spaces", sps.map(s => h("a", { href: `#/s/${s.id}`, textContent: `${s.name}`, onclick: e => (e.preventDefault(), go(`#/s/${s.id}`)) }))]);
        if (n !== asked) return;
        const people = (await person.mentionable(t)).slice(0, 5);
        if (people.length) groups.push(["People", people.map(p => h("button", { type: "button", textContent: `${p.shown}`, onclick: e => person.open(e.currentTarget, p.did) }))]);
        out.replaceChildren(...groups.flatMap(([head, rows]) => [h("div", { className: "head", textContent: head }), ...rows]), h("p", { className: "none", textContent: "Looking in items…" }));
        out.hidden = false;
        const shown = kinds.all().filter(k => !["channel", "folder", "delegation"].includes(k));
        itemsHeld ??= Promise.all([
          items.list({ feed: true }, "new", shown, { window: "all" }),
          items.list({ discover: true }, "new", shown, { window: "all" }),
        ]).then(([a, b]) => {
          const seen = new Set();
          return [...a, ...b].filter(it => !seen.has(it.ref) && seen.add(it.ref));
        });
        const found = (await itemsHeld).filter(it => !(it.meta?.expires < Date.now()) && `${it.title ?? ""} ${it.body ?? ""}`.toLowerCase().includes(t)).slice(0, 8);
        if (n !== asked) return;
        if (found.length) groups.push(["Items", found.map(it => h("a", { href: items.pageOf(it.ref, it.kind), onclick: e => (e.preventDefault(), go(items.pageOf(it.ref, it.kind))) }, appIcon(ctx.apps.find(a => a.route === `/${items.appOf(it.kind)}`) ?? { icon: "📄" }), ` ${it.title || String(it.body ?? "").slice(0, 60) || "untitled"}`))]);
      }
      if (n !== asked) return;
      out.replaceChildren(...(groups.length ? groups.flatMap(([head, rows]) => [h("div", { className: "head", textContent: head }), ...rows]) : [h("p", { className: "none", textContent: `Nothing found for “${q}”.` })]));
      out.hidden = false;
    }
    let timer = null;
    input.addEventListener("input", () => (clearTimeout(timer), (timer = setTimeout(() => ctx.background("header: find", find()), 250))));
    input.addEventListener("focus", () => ((itemsHeld = null), input.value.trim() && ctx.background("header: find", find())));
    input.addEventListener("keydown", e => {
      if (e.key === "Escape") return close(), input.blur();
      if (e.key === "Enter") out.querySelector("a, button")?.click();
    });
    addEventListener("mousedown", e => !out.hidden && !box.contains(e.target) && !e.target.closest?.(".cw-person") && close(), true);
  }
  // THE APP's NAME (ARCHITECTURE §1, "The desktop": no space dropdown, no app dropdown — apps are opened from Home, and
  // where an app is, its spaces, is the APP's to show: `places`, as its manifest says).
  async function switcher() {
    const { icon, appIcon } = await theme;
    const box = el.querySelector(".name");
    const app = ctx.apps.find(a => a.route === ctx.route);
    const here = ctx.route === "/" || ctx.route === "/space" ? "Home" : ctx.route === "/settings" ? "Settings" : (app?.name ?? "");
    // CLOSE THE APP (×, beside its name): back where it was opened from — a space's home in a space, yours otherwise —
    // and out of the dock's open apps (`craftworks:close-app`: the footer drops it).
    const close = app && ctx.route !== "/" && ctx.route !== "/space"
      ? Object.assign(document.createElement("button"), { type: "button", className: "close", title: `Close ${app.name}`, ariaLabel: `Close ${app.name}`, onclick: () => (dispatchEvent(new CustomEvent("craftworks:close-app", { detail: { route: app.route } })), (location.hash = ctx.space && ctx.space !== "discover" ? `#/s/${ctx.space}` : "#/")) })
      : null;
    close?.append(icon("close"));
    box.replaceChildren(...(app ? [appIcon(app, 26)] : []), here, ...(close ? [close] : []));
  }

  // THE SPACE you are in: its name (logged in); a click opens the spaces panel. What is unread in your other spaces on it.
  // THE HEADER's HEIGHT, as it is (two rows on a phone): what panels below it place by —
  // `--cw-bar-now`, never `--cw-bar` (the bar's own height: 10-15, measured while a remount had it collapsed, it wrote
  // `--cw-bar: 1px` and the bar locked itself at 1px — the header cut off). A detached bar (an older mount) stops.
  const barEl = el.querySelector(".bar");
  if (barEl && typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(() => {
      if (!barEl.isConnected) return void ro.disconnect();
      if (barEl.offsetHeight > 0) document.documentElement.style.setProperty("--cw-bar-now", `${barEl.offsetHeight}px`);
    });
    ro.observe(barEl);
  }
  switcher();
  addEventListener("craftworks:route", switcher);
  addEventListener("craftworks:auth", () => switcher());
  // THE BACKGROUND — on every page, AFTER it: started one at a time, each once the node is idle (the page's own reads
  // answered), never on a clock that lands among them. ACTIVITY (what is new: notified, whichever app is open);
  // UPKEEP (spaces told of, entered); FILE KEYS (every file on the key its access calls for); KEEP (this person's
  // data kept on the network); VIDEO STUDIO (renditions still to make); MEMBERS (every space's keys kept to its list).
  ctx.background("header: async", (async () => {
    const node = await ctx.require("node");
    for (const name of ["activity", "upkeep", "members", "file-keys", "keep", "video-studio"]) {
      await node.idle();
      await ctx.background("header: ctx.require", ctx.require(name));
    }
  })());
}
