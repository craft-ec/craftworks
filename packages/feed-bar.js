// FEED BAR, a component: the one way every content app (Board, Videos, Audio, a composed app) chooses and orders what
// it lists — as Grid's. A FEED picks the set: New (by date, 20 at a time, more as the end is scrolled to), Hot
// (every vote and comment), Best (net votes and comments), Rising (interactions per hour of age), Top (net votes, or
// comments) or Popular (how many people viewed it) — the ranked ones over TODAY, THIS WEEK or THIS MONTH, their counts
// over the same window (`items.list`). A SORT then only reorders what is shown: by time, votes, comments or views, ▲▼.
// Each shows 20 and more as its end is scrolled to; what is read is what holds those (New), or that window, never all.
//
//   const bar = (await ctx.require("feed-bar")).create({ onChange: draw, onMore: refresh, kinds: [{ id, label }] })   // one setup for all
//                                                  // (`onMore`: the list alone read again, the page and its place kept)
//   bar.kind()                                     // the kind chosen (null: all)
//   host.append(bar.el())                         // the controls (drawn again with each list)
//   await items.list(where, bar.sort(), kind, bar.options())   // the feed and its window
//   bar.reorder(list)                              // the shown set in the chosen sort
//                                                  // (given the list as it was read: it says whether there are more)
//   bar.older(label, shown)                        // a button for the next 20 — null: these are all. Its end in view asks
//                                                  // on its own; a list that keeps adding nothing (`shown`) waits for a click
//   const cards = feedBar.keeper()   cards(list, make)   // a list's elements, made again only for an item that changed
//   bar.span()                                     // words for the window ("this week"; New has none: "yet")
const PAGE = 20;
const STALL = 5;
export async function start(ctx) {
  const [{ h, icon }, { dated, newer }, rating] = await Promise.all([ctx.require("theme"), ctx.require("kinds"), ctx.require("rating")]);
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
    @media (pointer: coarse) { .cw-feedbar .feeds button, .cw-feedbar .narrow :is(select, button) { min-height: 44px; min-width: 44px; } }
    @media (max-width: 640px) { .cw-feedbar { row-gap: 0; border-bottom: 0; } .cw-feedbar .feeds { flex: 1 0 100%; border-bottom: 1px solid var(--cw-line); margin: 0; } }
    .cw-feedbar-looking { margin: var(--cw-space-4) 0; color: var(--cw-muted); font-size: var(--cw-text-sm); text-align: center; }
    .cw-feedbar-older { display: block; margin: var(--cw-space-5) auto; font: inherit; font-size: var(--cw-text-sm); font-weight: 600; padding: 7px 18px; border-radius: var(--cw-radius-pill);
      border: 1px solid var(--cw-line); background: var(--cw-surface); color: var(--cw-fg); cursor: pointer; }
}`;
  document.head.append(style);

  // ONE CONFIGURATION for every app (owner 10-15: "why filter is not standard and one implementation across? board has
  // period for new. but video doesn't. consolidate one implementation"; "new should not has period. because it is limited
  // to pagination and smart loading only"): no app picks its own start — every feed opens on New (paged: Older, and
  // more as its end is scrolled to — no period); the RANKED feeds have their period; an app's sub-kinds are the bar's
  // own KIND filter (`kinds`: e.g. movie, episode, short), never chips of its own.
  function create({ onChange = () => {}, onMore = onChange, kinds = [] } = {}) {
    const st = { arriving: false, looking: false, sort: "new", window: "week", by: "votes", reorder: "ranked", desc: true, count: PAGE, more: false, counts: [], kind: null, hidden: 0 };
    const again = () => ((st.count = PAGE), (st.counts = []));
    const changed = () => onChange(st);
    const pick = (ariaLabel, options, value, set) => h("select", { ariaLabel, onchange: e => (set(e.target.value), again(), changed()) }, ...options.map(([v, t]) => h("option", { value: v, textContent: t, selected: v === value })));
    let on = null; // the controls last drawn: gone while there is nothing at all to choose from or to order (12-27)
    function next(label, shown) {
      // (Some of the lists it is made from have not answered: said under what is here, and it is drawn again when they do.)
      if (st.looking && shown) return h("p", { className: "cw-feedbar-looking", role: "status", textContent: "Still looking for more…" });
      if (!st.more) return null;
      const page = st.count / PAGE;
      st.counts[page] = shown;
      const b = h("button", { type: "button", className: "cw-feedbar-older", textContent: label, onclick: () => ((st.count += PAGE), onMore(st)) });
      b.dataset.page = page;
      if (!st.arriving && (page <= STALL || shown > (st.counts[page - STALL] ?? 0))) new IntersectionObserver((es, io) => es.some(e => e.isIntersecting) && (io.disconnect(), b.click()), { rootMargin: "300px" }).observe(b);
      return b;
    }
    return {
      state: st,
      sort: () => st.sort,
      options: () => ({ ...(st.sort === "new" ? {} : { window: st.window }), by: st.by, count: st.count }),
      // The KIND chosen (null: all of the app's kinds).
      kind: () => st.kind,
      el: () =>
        (on = h(
          "div",
          { className: "cw-feedbar" },
          h("div", { className: "feeds", role: "group", ariaLabel: "Which ones" }, ...[["new", "New"], ["hot", "Hot"], ["best", "Best"], ["rising", "Rising"], ["top", "Top"], ["popular", "Popular"]].map(([v, t]) =>
            h("button", { type: "button", textContent: t, ariaPressed: String(st.sort === v), onclick: () => ((st.sort = v), again(), changed()) }))),
          h("div", { className: "narrow" },
            st.sort === "new" ? null : pick("Over", [["day", "Today"], ["week", "This week"], ["month", "This month"]], st.window, v => (st.window = v)),
            st.sort === "top" ? pick("Top by", [["votes", "By votes"], ["comments", "By comments"]], st.by, v => (st.by = v)) : null,
            kinds.length > 1 ? pick("Kind", [["", "All kinds"], ...kinds.map(k => [k.id, k.label])], st.kind ?? "", v => (st.kind = v || null)) : null,
            pick("Order", [["ranked", "Default order"], ["time", "By time"], ["votes", "By votes"], ["comments", "By comments"], ["views", "By views"]], st.reorder, v => (st.reorder = v)),
            st.reorder === "ranked" ? null : h("button", { type: "button", title: st.desc ? "Most first" : "Least first", ariaLabel: st.desc ? "Most first" : "Least first", onclick: () => ((st.desc = !st.desc), changed()) }, icon(st.desc ? "arrowdown" : "arrowup")),
          ),
        )),
      reorder: list => {
        st.more = !!list.state?.more;
        st.arriving = !!list.state?.arriving;
        st.looking = list.state?.s === "unknown";
        st.hidden = list.state?.hidden ?? 0;
        if (on) on.hidden = !list.length && st.sort === "new" && !st.kind && !st.more && !st.arriving && (list.state?.s ?? "present") !== "unknown";
        const key = { time: p => dated(p.at), votes: p => p.score ?? 0, comments: p => p.comments ?? 0, views: p => p.counts?.view ?? 0 }[st.reorder];
        const out = key ? [...list].sort((a, b) => (st.desc ? key(b) - key(a) : key(a) - key(b)) || newer(a, b)) : [...list];
        return list.state ? ctx.stated(out, { ...list.state, page: st.count }) : out;
      },
      // THE NEXT PAGE — on a click, or as the end comes into view. (While some of this page is still arriving
      // it waits: it is drawn again when it has. What is listed may be fewer than were asked for: an app
      // shows only some of them. A few pages in a row that add nothing, and it waits for a click.)
      // (Under it all: how many this person's settings hide, `rating.left`.)
      older: (label = "Older", shown = 0) => {
        const [left, on] = [rating.left(st.hidden), next(label, shown)];
        return left && on ? h("div", { style: "display:contents" }, left, on) : left ?? on;
      },
      span: () => (st.sort === "new" ? "yet" : { day: "today", week: "this week", month: "this month" }[st.window]),
    };
  }
  // THE CARDS OF ONE LIST, each made once while its item stays the same: a list drawn again (its next page, a vote) makes
  // only what is new. (Each card asks the page some ten things, and an app's frame may ask 400 a second: 120 posts drawn
  // whole again took 4 to 6 s — 12-25.) `const cards = keeper()` for a list, then `cards(items, make)` at each draw.
  const keeper = () => {
    let had = new Map(); // ref → { as, el }
    return (list, make) => {
      const now = new Map();
      const els = list.map(it => {
        const as = JSON.stringify(it);
        const was = had.get(it.ref);
        const el = was?.as === as ? was.el : make(it);
        now.set(it.ref, { as, el });
        return el;
      });
      had = now;
      return els;
    };
  };
  return { create, keeper };
}
