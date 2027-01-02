// ITEM STATS, a component: one item's numbers, for whoever reads it, the same in every app: who viewed it (how many, and new
// ones by day), the time they spent, and what they did with it. From what its list says (`items.get`'s counts): nothing is
// collected for it, and nobody can see WHO viewed a public item.
//
//   const stats = await ctx.require("item-stats");
//   stats.button(item)                        // "Statistics", a button that opens them (an app's own row of tools)
//   await stats.open(item, { outside })       // in a dialog (every item's ⋯ menu: `actions`)
//   stats.panel(item)                         // as they stand on a page (Studio)
export async function start(ctx) {
  const [theme, signals, chart, kinds] = await Promise.all(["theme", "signals", "bar-chart", "kinds"].map(n => ctx.require(n)));
  const { h } = theme;
  document.head.append(h("style", { textContent: `@layer components {
    .cw-stats { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-4); } .cw-stats p { margin: 0; color: var(--cw-muted); font-size: var(--cw-text-sm); overflow-wrap: anywhere; }
    .cw-figs { display: grid; grid-template-columns: repeat(auto-fit, minmax(96px, 1fr)); gap: var(--cw-space-3); margin: 0; } .cw-figs div { display: grid; align-content: start; }
    .cw-figs dt { order: 2; color: var(--cw-muted); font-size: var(--cw-text-sm); } .cw-figs dd { margin: 0; font-size: var(--cw-text-xl); font-weight: 700; font-variant-numeric: tabular-nums; }
    .cw-figs.small dd { font-size: var(--cw-text-lg); }
    dialog.cw-stats-box { box-sizing: border-box; max-height: calc(100dvh - 24px); overflow-y: auto; } .cw-stats-box h2 { margin: 0 0 2px; } .cw-stats-box .name { margin: 0 0 var(--cw-space-4); color: var(--cw-muted); overflow-wrap: anywhere; } .cw-stats-box .row { display: flex; justify-content: flex-end; margin-top: var(--cw-space-4); }
  }` }));
  const figures = (pairs, cls = "") => h("dl", { className: `cw-figs ${cls}` }, ...pairs.filter(Boolean).map(([k, v]) => h("div", {}, h("dt", { textContent: k }), h("dd", { textContent: typeof v === "number" ? v.toLocaleString() : v }))));
  // HOW LONG IT PLAYS, for what plays: the average is also said as a part of it.
  const lengthOf = it => (["video", "audio"].includes(kinds.domain(it.kind)) ? (it.files?.find(f => f?.duration)?.duration ?? 0) : 0);
  function panel(it) {
    const n = id => it.counts?.[id] ?? 0;
    const views = n("view");
    const each = views ? n("time") / views : 0;
    const length = lengthOf(it);
    const today = Math.floor(Date.now() / chart.DAY);
    const days = it.viewDays ?? {};
    const from = Math.min(today, Math.floor((it.at ?? Date.now()) / chart.DAY), ...Object.keys(days).map(Number));
    const reacts = Object.values(it.counts?.react ?? {}).reduce((a, b) => a + b, 0);
    return h("div", { className: "cw-stats" },
      figures([
        ["Views", it.countsMore ? `${views.toLocaleString()}+` : views],
        ["Total time", n("time") ? signals.spent(n("time")) : "0 s"],
        ["Average per viewer", each >= 1 ? signals.spent(each) : "0 s"],
        length && each ? ["Played on average", `${Math.min(100, Math.round((each / length) * 100))}%`] : null,
      ]),
      views ? chart.bars(chart.overDays(days, { from, to: today }), { title: "New viewers", noun: ["viewer", "viewers"] }) : h("p", { textContent: "Nobody has opened it yet, or their count is still on its way." }),
      figures([["Votes", it.score ?? 0], ["Comments", it.comments ?? 0], ["Reactions", reacts], ["Saves", n("save")], ["Shares", n("share")]], "small"),
      h("p", { textContent: `Each person who is logged in counts once; whoever made it is not counted. Time counts from 5 seconds on.${it.private || (it.board && !it.pub) ? "" : " Nobody can see who viewed it."}` }));
  }
  let shown = null;
  async function open(it, { outside = null } = {}) {
    if (shown?.open) return;
    const close = h("button", { type: "button", className: "cw-btn", textContent: "Close", onclick: () => shown.close() });
    const body = h("div", {}, panel(it));
    const d = (shown = h("dialog", { className: "cw-sheet cw-stats-box", ariaLabel: "Statistics" }, h("h2", { textContent: "Statistics" }), h("p", { className: "name", textContent: it.title || kinds.of(it.kind)?.label || "" }), body, h("div", { className: "row" }, close)));
    d.onclose = () => d.remove();
    d.onclick = e => e.target === d && d.close();
    document.body.append(d);
    d.showModal();
    // (What the list it was opened from counted is shown at once; the item read again, whole, in its place.)
    const items = await ctx.require("items");
    const fresh = await ctx.optional("item stats: read again", items.get(it.ref, { outside: outside ?? (await items.outsideOf(it.ref)) }), () => null);
    if (fresh && d.open) body.replaceChildren(panel(Object.assign({}, fresh, { comments: Math.max(fresh.comments ?? 0, it.comments ?? 0) })));
  }
  const button = it => h("button", { type: "button", className: "cw-btn", textContent: "Statistics", onclick: () => ctx.background("item stats: opened", open(it)) });
  return { panel, open, button, figures };
}
