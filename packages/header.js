// HEADER: a top bar like a Mac's menu bar. On the left: ⌂ (home) and the CURRENT APP's name; the search across every
// app; on the right: notifications, mentions, tasks (what is being saved or sent), the trace. The app's MENU — its sub-pages and actions, what it put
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
      @media (pointer: coarse) { .bar .name .close { min-width: 44px; min-height: 44px; place-content: center; } }
      :root[data-trace="off"] .bar .trace { display: none; }
      .bar .name .close:hover, .bar .name .close:focus-visible { background: var(--cw-hover); color: var(--cw-fg); }
      .bar .end { margin-left: auto; }
      /* A VISITOR: nothing of theirs to notify, mention or save — Log in and Create an account in that place. */
      .bar.guest .inbox:not(.trace) { display: none; }
      /* YOU: your picture, its list your card, Settings and Log out. */
      .bar .me > button { display: grid; place-items: center; padding: 0; }
      .bar .inbox.me .results { left: auto; width: min(16em, calc(100vw - 32px)); }
      .bar .inbox.me .results > * { display: flex; align-items: center; gap: 10px; min-height: 40px; box-sizing: border-box; padding: 6px var(--cw-space-2); border-radius: var(--cw-radius-sm); color: inherit; text-decoration: none; }
      .bar .inbox.me .results > a:hover { background: var(--cw-hover); }
      .bar .inbox.me .results .who { min-width: 0; font-weight: 600; }
      .bar .inbox.me .results .who > span:last-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .bar .inbox.me .results .cw-i { width: 18px; height: 18px; color: var(--cw-muted); flex: none; margin-inline: 5px; }
      .bar .end .login-go { margin-right: 4px; }
      .bar .end .login-go button { white-space: nowrap; }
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
        .bar { gap: 2px; }
        .bar .find > input { width: 40px; height: 40px; padding: 0; box-sizing: border-box; border-color: transparent; background: none; cursor: pointer; }
        .bar .find > input::placeholder { color: transparent; }
        .bar .find { position: relative; }
        .bar .find:focus-within, .bar .find:has(.results:not([hidden])) { position: static; }
        .bar .find:focus-within > .cw-i, .bar .find:has(.results:not([hidden])) > .cw-i { left: 18px; }
        .bar .find:focus-within > input::placeholder { color: var(--cw-muted); }
        .bar .inbox > button { min-width: 40px; height: 40px; }
        .bar .end .login-go button:not(.primary) { display: none; }
        .bar .tasks > button.failed { min-width: 40px; height: 32px; }
        .bar .tasks > button.failed .w { display: none; }
        .bar .find:focus-within > input, .bar .find:has(.results:not([hidden])) > input { position: absolute; inset: 6px 8px; z-index: 61; width: auto; height: auto; padding: 0 12px 0 36px; background: var(--cw-surface); border-color: var(--cw-line); font-size: 1rem; }
        .bar .find .results { left: 8px; right: 8px; width: auto; }
      }
      @media (max-width: 400px) { .bar .inbox > button { min-width: 36px; } .bar .find > input { width: 36px; } .bar .name { gap: 6px; } }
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
      .bar .tasks .inside { padding: 0 var(--cw-space-2) 10px 38px; font-size: var(--cw-text-sm); }
      .bar .tasks .inside ol { list-style: none; margin: 2px 0 8px; padding: 0; display: grid; gap: 6px; }
      .bar .tasks .inside li { display: grid; grid-template-columns: 16px minmax(0, 1fr) auto; gap: 8px; align-items: baseline; }
      .bar .tasks .inside li .pic { display: grid; place-items: center; align-self: center; color: var(--cw-muted); }
      .bar .tasks .inside li .pic .cw-i { width: 14px; height: 14px; }
      .bar .tasks .inside li.failed, .bar .tasks .inside li.failed .pic { color: var(--cw-danger); }
      .bar .tasks .inside .took { color: var(--cw-muted); font-variant-numeric: tabular-nums; }
      .bar .tasks .inside .ring { width: 12px; height: 12px; box-sizing: border-box; border-radius: 50%; border: 2px solid var(--cw-line); border-top-color: var(--cw-accent); animation: bar-turn 1s linear infinite; }
      .bar .tasks .inside p { margin: 0 0 8px; padding: 0; overflow-wrap: anywhere; }
      .bar .tasks .inside .acts { display: flex; flex-wrap: wrap; gap: 6px; }
      .bar .tasks .foot { position: sticky; bottom: calc(-1 * var(--cw-space-2)); display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; padding: 10px var(--cw-space-2); border-top: 1px solid var(--cw-line); background: var(--cw-surface); font-size: var(--cw-text-sm); }
      .bar .inbox .results .act { display: inline-block; padding: 6px 12px; border: 1px solid var(--cw-line); background: var(--cw-surface); font-weight: 600; }
      .bar .inbox .results .again { flex: none; width: auto; margin-top: 4px; padding: 4px 10px; }
      .bar .inbox .results .put { flex: none; display: grid; place-items: center; width: 36px; height: 36px; padding: 0; }
      @media (prefers-reduced-motion: reduce) { .bar .tasks > button.doing::after, .bar .tasks .task .ring, .bar .tasks .inside .ring { animation: none; } }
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
      <span class="inbox trace"><button type="button" class="cw-flat" title="Trace: what this page did" aria-label="Trace: what this page did"></button></span>
      <span class="find"><input type="search" placeholder="Search or paste a link" aria-label="Search everything" autocomplete="off"><div class="results" hidden></div></span>
      <span class="inbox me" hidden><button type="button" class="cw-flat" title="You: your card, Settings, Log out" aria-label="You: your card, Settings, Log out" aria-expanded="false"></button><div class="results" hidden></div></span>
    </nav>`;
  // Its icons, as soon as the theme is here (it is what every page starts with).
  // (What every wait says it waits for: started with the page, needed most while the rest is late.)
  ctx.background("header: steps", ctx.require("steps"));
  ctx.background("header: icons", theme.then(t => {
    for (const [at, name] of [[".inbox[data-of=recent] > button", "bell"], [".inbox[data-of=mentions] > button", "at"], [".tasks > button", "tasks"], [".trace > button", "pulse"]]) {
      const b = el.querySelector(at);
      if (b && !b.querySelector(".cw-i")) b.prepend(t.icon(name));
    }
    el.querySelector(".find")?.prepend(t.icon("search"));
  }));
  // WHO IS HERE: a visitor's bar, until someone logs in (the page starts again then).
  ctx.background("header: who", (async () => {
    const s = await (await ctx.require("auth")).check.strict();
    if (s) return you(s.did);
    el.querySelector(".end").replaceChildren((await ctx.require("login")).buttons());
    el.querySelector(".bar").classList.add("guest");
    addEventListener("craftworks:auth", () => (el.querySelector(".end").replaceChildren(), el.querySelector(".bar").classList.remove("guest"), switcher(), ctx.background("header: you", ctx.require("auth").then(a => a.check.strict()).then(s => s && you(s.did)))), { once: true });
    switcher();
  })());
  // YOU (the audit, 12-27: a person's own card, Settings and Log out were only reached from an app's side panel), where
  // a visitor has Log in and Create an account.
  async function you(did) {
    const [directory, life, { h, icon }] = await Promise.all([ctx.require("directory"), ctx.require("lifecycle"), theme]);
    const box = el.querySelector(".me");
    const btn = box.querySelector("button");
    const out = box.querySelector(".results");
    const show = on => ((out.hidden = !on), btn.setAttribute("aria-expanded", String(on)));
    const draw = () => {
      btn.replaceChildren(directory.faceEl(did, 28));
      out.replaceChildren(
        h("button", { type: "button", className: "who", title: "Your card", onclick: () => (show(false), ctx.background("header: your card", ctx.require("person").then(p => p.open(btn, did)))) }, directory.faceEl(did, 28), directory.nameEl(did)),
        h("a", { href: "#/settings", onclick: () => show(false) }, icon("settings"), "Settings"),
        h("button", { type: "button", onclick: () => ctx.background("header: log out", ctx.require("auth").then(a => a.logout())) }, icon("out"), "Log out"));
    };
    draw();
    box.hidden = false;
    btn.onclick = () => (out.hidden && draw(), show(out.hidden)); // (drawn as it opens: their name may be newer)
    addEventListener("mousedown", e => !box.contains(e.target) && show(false), true);
    box.addEventListener("keydown", e => e.key === "Escape" && (show(false), btn.focus()));
    // THE NAME CHOSEN AT SIGN-UP goes on their card now (kept until it is there: `life.chosenName`).
    const called = life.chosenName();
    if (!called) return;
    // (Refused while the account's tree has not placed this device, seconds after a sign-up: tried again. 12-30: 4 of 21 new
    // accounts on busy nodes had no name for anybody else, asked for once and never again.)
    const soon = { tries: 12, wait: n => Math.min(1000 * 2 ** n, 30000), report: "final" };
    await (await ctx.require("fault")).attempt("header", "the name chosen at sign-up", () => directory.publish({ handle: called }), { policy: { "not-yet": soon, refused: soon } });
    life.chosenName(null);
    draw();
    dispatchEvent(new CustomEvent("craftworks:named"));
  }
  // THE TRACE (the loader's: what this page did, what went wrong), beside the other three (owner 12-25). Its panel is the
  // loader's own, over the page: pressed again, closed.
  el.querySelector(".trace > button").onclick = () => document.getElementById("cw-trace")?.click();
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
        // (A channel, a conversation or a River room counts ONE, however much is unread in it — owner 12-30; how many
        // messages is said on its own line here, and beside it in Chat. A post's comments count each.)
        const counts = x => (x.ref || x.apart ? x.count : Math.min(1, x.count));
        const drawBtn = () => btn.replaceChildren(...[icon(of === "recent" ? "bell" : "at"), badge(list().reduce((n, x) => n + counts(x), 0))].filter(Boolean));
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
            h("span", { className: "where" }, x.by ? directory.nameEl(x.by) : x.name ?? null, `${x.by || x.name ? " · " : ""}${x.where}${x.on ? ` · on ${x.on}` : ""}${x.count > 1 ? ` · ${x.count} new` : ""} · `, time(x.at), x.read ? null : h("span", { className: "unread", textContent: "Not read" })),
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
            ...(all.some(x => !x.read && !x.apart) ? [h("div", { className: "all" }, h("button", { type: "button", textContent: "Mark all as read", onclick: () => ctx.background("header: all read", activity.markAllRead(of)) }))] : []),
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
      const [tasks, { h, icon, time, nodeDown }] = await Promise.all([ctx.require("tasks"), theme]);
      const LOOK = { failed: "alert", done: "check" };
      // ONE TASK OPENED (12-25, owner: "can we click on each item to see what is the list of action it does and what wrong
      // with it?"): its steps in order, each with how long it took; what the last one waits for, or why it failed; and what
      // can be done: again, the page it was started on, its lines in the trace.
      const took = ms => (ms < 1000 ? "" : ms < 90000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60000)} min`);
      let opened = null; // the ids of the one opened (a save that fails is another row of the list, of the same process)
      const isOpen = x => !!opened && (x.ids ?? [x.id]).some(i => opened.includes(i));
      const keyed = (b, k) => ((b.dataset.k = k), b); // (found again when the list is drawn again)
      const button = (text, onclick, key) => keyed(h("button", { type: "button", className: "act", textContent: text, onclick }), key);
      const steps = x => {
        const all = x.steps ?? [];
        const end = x.s === "doing" ? Date.now() : x.at;
        return h("ol", {}, ...all.map((s, i) => {
          const last = i === all.length - 1;
          const how = !last || x.s === "done" ? "done" : x.s;
          return h("li", { className: how }, h("span", { className: "pic" }, how === "doing" ? h("span", { className: "ring" }) : icon(LOOK[how])), h("span", { textContent: s.what }), h("span", { className: "took", textContent: took((all[i + 1]?.at ?? end) - s.at) }));
        }));
      };
      const inside = x => {
        const slow = x.s === "doing" && x.steps?.length && Date.now() - x.steps.at(-1).at > 10000;
        const go = x.href && x.href !== location.hash;
        return h("div", { className: "inside" },
          x.steps?.length ? steps(x) : h("p", { className: "none", textContent: "No steps were noted for this one." }),
          x.said && x.said !== x.why ? h("p", { className: "said", textContent: x.said }) : null,
          slow ? h("p", { textContent: `${nodeDown() ?? `This step has taken ${took(Date.now() - x.steps.at(-1).at)}: your node has not said it is done.`} It goes on by itself. You can keep using Craftworks, but keep this page open.` }) : null,
          x.s === "failed" && !x.again ? h("p", { textContent: go ? "To try again, open the page it was started on and do it there." : "To try again, do it again on this page." }) : null,
          h("div", { className: "acts" },
            x.again ? button("Try again", () => ctx.background("header: again", again(x)), "again") : null,
            go ? button("Open its page", () => ((out.hidden = true), (location.hash = x.href)), "page") : null,
            x.log && ctx.openTrace ? button("See it in the trace", () => ((out.hidden = true), ctx.openTrace({ ...x.log, what: x.what, why: x.s === "failed" ? (x.why ?? x.said) : null })), "trace") : null,
            x.s === "failed" || slow ? button("Report this", () => report({ from: "task", what: x.what, why: x.why ?? x.said ?? null, log: x.log ?? null }), "report") : null));
      };
      // A PROBLEM REPORTED, and what became of the ones before: under the list, whatever is in it (12-25, owner: "the better
      // place to have it is in the trace / progress"). Theirs are kept in their account: shown once it is known.
      const report = about => ((out.hidden = true), ctx.background("header: report", ctx.require("report").then(r => r.open(about))));
      let known = false;
      ctx.background("header: whose reports", ctx.optional("header: the account", ctx.require("space").then(s => s.account()), () => null).then(me => ((known = !!me), paint())));
      const foot = () => h("div", { className: "foot" },
        button("Report a problem", () => report({ from: "menu" }), "report-any"),
        known ? button("Your reports", () => ((out.hidden = true), (location.hash = "#/reports/all")), "reports") : null);
      // (Again: this failure is put away; how it goes now is a row of its own.)
      const again = async x => {
        const going = x.again();
        await tasks.putAway(x.id);
        await ctx.optional("header: tried again", Promise.resolve(going), () => null); // (refused again: said by its new row)
      };
      const row = x => {
        const on = isOpen(x);
        const line = keyed(h("button", { type: "button", className: `task ${x.s}`, title: on ? "Hide its steps" : "Show its steps", ariaExpanded: String(on), onclick: () => ((opened = on ? null : (x.ids ?? [x.id])), paint()) },
          h("span", { className: "pic" }, LOOK[x.s] ? icon(LOOK[x.s]) : h("span", { className: "ring" })),
          h("span", { className: "what", textContent: x.what }),
          x.why ? h("span", { className: "why", textContent: x.why }) : null,
          h("span", { className: "where" }, [x.where, x.s === "doing" ? "in progress" : ""].filter(Boolean).join(" · "), x.s !== "doing" && x.at ? [x.where ? " · " : "", time(x.at)] : null)), `row|${x.id}`);
        const top = x.s === "failed" ? h("div", { className: "failed-row" }, line, x.again && !on ? h("button", { type: "button", className: "again", textContent: "Try again", onclick: () => ctx.background("header: again", again(x)) }) : null, h("button", { type: "button", className: "cw-flat put", title: "Put away", ariaLabel: `Put away: ${x.what}`, onclick: () => ctx.background("header: put away", tasks.putAway(x.id)) }, icon("close"))) : line;
        return on ? h("div", { className: "opened" }, top, inside(x)) : top;
      };
      let asked = 0;
      let shown = null; // the list as last said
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
        shown = list;
        paint();
      };
      const paint = () => {
        const list = shown;
        if (out.hidden || !list) return;
        const held = out.contains(document.activeElement) ? document.activeElement.dataset.k : null; // (drawn again under the keyboard)
        out.replaceChildren(...(list.length ? list.map(row) : [h("p", { className: "none", textContent: "Nothing is being saved or sent." })]), foot());
        if (held) [...out.querySelectorAll("[data-k]")].find(b => b.dataset.k === held)?.focus();
      };
      const tick = () => ctx.background("header: tasks", draw());
      tasks.onChange(tick);
      tick();
      ctx.every(el, 1000, () => opened && paint()); // (its seconds, and the steps it takes: nothing asked)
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
      const tagRow = t => h("a", { href: `#/tag/${encodeURIComponent(t)}`, textContent: `#${t}`, onclick: e => (e.preventDefault(), go(`#/tag/${encodeURIComponent(t)}`)) });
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
      } else if (/^#[^\s#]+$/.test(q) && items.normalTags(q)[0]) {
        // (A `#word`: its page, and the tags in use that begin so.)
        const more = await ctx.optional("header: tags", ctx.require("tags").then(x => x.suggest(q)), () => []);
        groups.push(["Tags", [items.normalTags(q)[0], ...more].map(tagRow)]);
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
        const people = (await person.mentionable(t, { wide: true })).slice(0, 5);
        if (people.length) groups.push(["People", people.map(p => h("button", { type: "button", textContent: `${p.shown}`, onclick: e => person.open(e.currentTarget, p.did) }))]);
        const tagged = /\s/.test(q) ? [] : (await ctx.optional("header: tags", ctx.require("tags").then(async x => [...(await x.suggest(q, { whole: true }))]), () => [])).filter(x => x.startsWith(t)).slice(0, 4);
        if (n !== asked) return;
        if (tagged.length) groups.push(["Tags", tagged.map(tagRow)]);
        // (What people wrote to this person: looked for among what is here, on this page alone — `message-search`.)
        const talk = await ctx.optional("header: messages", ctx.require("chat-search").then(s => s.found(q, () => (close(), (input.value = "")))), () => []);
        if (n !== asked) return;
        if (talk.length) groups.push(["Messages", talk]);
        out.replaceChildren(...groups.flatMap(([head, rows]) => [h("div", { className: "head", textContent: head }), ...rows]), h("p", { className: "none", textContent: "Looking in items…" }));
        out.hidden = false;
        const shown = kinds.all().filter(k => !["channel", "folder", "delegation", "request"].includes(k));
        itemsHeld ??= Promise.all([
          items.list({ feed: true }, "new", shown, { window: "all" }),
          items.list({ discover: true }, "new", shown, { window: "all" }),
        ]).then(([a, b]) => {
          const seen = new Set();
          return [...a, ...b].filter(it => !seen.has(it.ref) && seen.add(it.ref));
        });
        const found = (await itemsHeld).filter(it => !(it.meta?.expires < Date.now()) && `${it.title ?? ""} ${it.body ?? ""} ${kinds.wordTags(it).join(" ")}`.toLowerCase().includes(t)).slice(0, 8);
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
    const here = ctx.route === "/" || ctx.route === "/space" ? "Home" : ctx.route === "/settings" ? "Settings" : ctx.route === "/reports" ? "Reports" : ctx.route === "/moderation" ? "Moderation" : ctx.route === "/statistics" ? "Statistics" : ctx.route === "/about" ? "About" : (app?.name ?? "");
    // CLOSE THE APP (×, beside its name): your Home, in a space too (a space's own address opens the Space app, so
    // closing one app opened another) — and out of the dock's open apps (`craftworks:close-app`: the footer drops it).
    const close = app && ctx.route !== "/" && ctx.route !== "/space"
      ? Object.assign(document.createElement("button"), { type: "button", className: "close", title: `Close ${app.name}`, ariaLabel: `Close ${app.name}`, onclick: () => (dispatchEvent(new CustomEvent("craftworks:close-app", { detail: { route: app.route } })), (location.hash = "#/")) })
      : null;
    close?.append(icon("close"));
    // (A visitor's Home by the name of what they are visiting.)
    const guest = el.querySelector(".bar").classList.contains("guest");
    box.replaceChildren(...(app ? [appIcon(app, 26)] : []), guest && here === "Home" ? "Craftworks" : here, ...(close ? [close] : []));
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
  // THE BACKGROUND — on every page, AFTER it (SENDING first: what is saved here and at no other node yet): started one at a time, each once the node is idle (the page's own reads
  // answered), never on a clock that lands among them. ACTIVITY (what is new: notified, whichever app is open);
  // UPKEEP (spaces told of, entered); FILE KEYS (every file on the key its access calls for); KEEP (this person's
  // data kept on the network); VIDEO STUDIO (renditions still to make); MEMBERS (every space's keys kept to its list).
  ctx.background("header: async", (async () => {
    const node = await ctx.require("node");
    for (const name of ["sending", "activity", "upkeep", "members", "file-keys", "keep", "river", "video-studio"]) {
      await node.idle();
      await ctx.background("header: ctx.require", ctx.require(name));
    }
  })());
}
