// FEED BAR, a component: the one way every content app (Board, Videos, Audio, a composed app) chooses and orders what
// it lists — as Grid's. A FEED picks the set: New (by date, a month at a time, older as the end is scrolled to), Hot
// (every vote and comment), Best (net votes and comments), Rising (interactions per hour of age), Top (net votes, or
// comments) or Popular (how many people viewed it) — the ranked ones over TODAY, THIS WEEK or THIS MONTH, their counts
// over the same window (`items.list`). A SORT then only reorders what is shown: by time, votes, comments or views, ▲▼.
// What is read is that window, never all.
//
//   const bar = (await ctx.require("feed-bar")).create({ onChange: draw, kinds: [{ id, label }] })   // one setup for all
//   bar.kind()                                     // the kind chosen (null: all)
//   host.append(bar.el())                         // the controls (drawn again with each list)
//   await items.list(where, bar.sort(), kind, bar.options())   // the feed and its window
//   bar.reorder(list)                              // the shown set in the chosen sort
//   bar.older(label, shown)                        // New: a button reaching a month further back — and, while the last
//                                                  // month added items (`shown`: how many are listed), its end in view
//                                                  // reaches further on its own; an empty or stalled list waits for a click
//   bar.span()                                     // words for the window ("this week", "in the last 30 days")
export async function start(ctx) {
  const { h, icon } = await ctx.require("theme");
  const style = document.createElement("style");
  style.textContent = `@layer components {

    .cw-feedbar { display: flex; gap: var(--cw-space-2) var(--cw-space-4); align-items: center; flex-wrap: wrap; justify-content: space-between; border-bottom: 1px solid var(--cw-line); min-width: 0; }
    .cw-feedbar .feeds { display: flex; min-width: 0; overflow-x: auto; scrollbar-width: none; margin-bottom: -1px; }
    .cw-feedbar .feeds button { flex: none; border: 0; border-radius: 0; background: none; color: var(--cw-muted); font: inherit; font-weight: 500; padding: 9px 12px; cursor: pointer; border-bottom: 2px solid transparent; }
    .cw-feedbar .feeds button:hover { color: var(--cw-fg); }
    .cw-feedbar .feeds button[aria-pressed="true"] { color: var(--cw-fg); font-weight: 650; border-bottom-color: var(--cw-accent); }
    .cw-feedbar .narrow { display: flex; gap: 2px; align-items: center; min-width: 0; }
    .cw-feedbar .narrow select, .cw-feedbar .narrow button { font: inherit; font-size: var(--cw-text-sm); padding: 5px 6px; border-radius: var(--cw-radius-sm); border: 0; background: none; color: var(--cw-muted); cursor: pointer; }
    .cw-feedbar .narrow :is(select, button):hover { background: var(--cw-hover); color: var(--cw-fg); }
    .cw-feedbar .narrow option { background: var(--cw-surface); color: var(--cw-fg); }
    @media (max-width: 640px) { .cw-feedbar { row-gap: 0; border-bottom: 0; } .cw-feedbar .feeds { flex: 1 0 100%; border-bottom: 1px solid var(--cw-line); margin: 0; } }
    .cw-feedbar-older { display: block; margin: var(--cw-space-5) auto; font: inherit; font-size: var(--cw-text-sm); font-weight: 600; padding: 7px 18px; border-radius: 999px;
      border: 1px solid var(--cw-line); background: var(--cw-surface); color: var(--cw-fg); cursor: pointer; }
}`;
  document.head.append(style);

  // ONE CONFIGURATION for every app (owner 10-15: "why filter is not standard and one implementation across? board has
  // period for new. but video doesn't. consolidate one implementation"; "new should not has period. because it is limited
  // to pagination and smart loading only"): no app picks its own start — every feed opens on New (paged: Older, and
  // more as its end is scrolled to — no period); the RANKED feeds have their period; an app's sub-kinds are the bar's
  // own KIND filter (`kinds`: e.g. movie, episode, short), never chips of its own.
  function create({ onChange = () => {}, kinds = [] } = {}) {
    const st = { sort: "new", window: "week", by: "votes", reorder: "ranked", desc: true, months: 1, counts: [], kind: null };
    const changed = () => onChange(st);
    const pick = (ariaLabel, options, value, set) => h("select", { ariaLabel, onchange: e => (set(e.target.value), changed()) }, ...options.map(([v, t]) => h("option", { value: v, textContent: t, selected: v === value })));
    return {
      state: st,
      sort: () => st.sort,
      options: () => ({ window: st.sort === "new" ? 30 * st.months : st.window, by: st.by }),
      // The KIND chosen (null: all of the app's kinds).
      kind: () => st.kind,
      el: () =>
        h(
          "div",
          { className: "cw-feedbar" },
          h("div", { className: "feeds", role: "group", ariaLabel: "Which ones" }, ...[["new", "New"], ["hot", "Hot"], ["best", "Best"], ["rising", "Rising"], ["top", "Top"], ["popular", "Popular"]].map(([v, t]) =>
            h("button", { type: "button", textContent: t, ariaPressed: String(st.sort === v), onclick: () => ((st.sort = v), (st.months = 1), (st.counts = []), changed()) }))),
          h("div", { className: "narrow" },
            st.sort === "new" ? null : pick("Over", [["day", "Today"], ["week", "This week"], ["month", "This month"]], st.window, v => (st.window = v)),
            st.sort === "top" ? pick("Top by", [["votes", "By votes"], ["comments", "By comments"]], st.by, v => (st.by = v)) : null,
            kinds.length > 1 ? pick("Kind", [["", "All kinds"], ...kinds.map(k => [k.id, k.label])], st.kind ?? "", v => (st.kind = v || null)) : null,
            pick("Order", [["ranked", "Default order"], ["time", "By time"], ["votes", "By votes"], ["comments", "By comments"], ["views", "By views"]], st.reorder, v => (st.reorder = v)),
            st.reorder === "ranked" ? null : h("button", { type: "button", title: st.desc ? "Most first" : "Least first", ariaLabel: st.desc ? "Most first" : "Least first", onclick: () => ((st.desc = !st.desc), changed()) }, icon(st.desc ? "arrowdown" : "arrowup")),
          ),
        ),
      reorder: list => {
        if (st.reorder === "ranked") return list;
        const key = { time: p => p.at, votes: p => p.score ?? 0, comments: p => p.comments ?? 0, views: p => p.counts?.view ?? 0 }[st.reorder];
        return [...list].sort((a, b) => (st.desc ? key(b) - key(a) : key(a) - key(b)) || b.at - a.at);
      },
      // NEW reaches a month further back — on a click, or as the end comes into view, but only while reaching back
      // still finds items (the month before added some): an empty list, or one a month added nothing to, would
      // otherwise reach back forever on its own.
      older: (label = "Older", shown = 0) => {
        if (st.sort !== "new") return null;
        st.counts[st.months] = shown;
        const b = h("button", { type: "button", className: "cw-feedbar-older", textContent: label, onclick: () => ((st.months += 1), changed()) });
        const grew = shown > 0 && shown > (st.counts[st.months - 1] ?? 0);
        if (grew) new IntersectionObserver((es, io) => es.some(e => e.isIntersecting) && (io.disconnect(), b.click()), { rootMargin: "300px" }).observe(b);
        return b;
      },
      span: () => (st.sort === "new" ? `in the last ${30 * st.months} days` : { day: "today", week: "this week", month: "this month" }[st.window]),
    };
  }
  return { create };
}
