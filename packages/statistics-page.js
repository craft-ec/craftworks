// STATISTICS, a page for moderators (`moderators` says who): all of Craftworks in numbers, public things only, `#/statistics`.
// What it shows is `site-stats`', counted on this person's own node. (One item's own numbers: `item-stats`, for everyone.) UI only.
const STYLE = `@layer apps {
    .sts { padding: var(--cw-space-3) var(--cw-gutter) var(--cw-space-5); display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-5); max-width: 860px; align-content: start; } .sts .in { padding: 0; }
    .sts .s { color: var(--cw-muted); font-size: var(--cw-text-sm); margin: 0; } .sts h2 { margin: 0 0 var(--cw-space-2); font-size: var(--cw-text-lg); }
    .sts .two { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr)); gap: var(--cw-space-5); }
    .sts .scroll { overflow-x: auto; } .sts table.t { border-collapse: collapse; width: 100%; } .sts table.t :is(th, td) { text-align: right; padding: 8px 0 8px var(--cw-space-3); border-bottom: 1px solid var(--cw-line); font-variant-numeric: tabular-nums; white-space: nowrap; }
    .sts table.t :is(th, td):first-child { text-align: left; padding-left: 0; white-space: normal; overflow-wrap: anywhere; } .sts table.t th { color: var(--cw-muted); font-size: var(--cw-text-sm); font-weight: 600; } .sts table.t tbody th { color: inherit; font-size: inherit; font-weight: 400; }
  }`;
export async function mount(ctx, el) {
  const [theme, mods] = await Promise.all(["theme", "moderators"].map(n => ctx.require(n)));
  const { h } = theme;
  const style = h("style", { textContent: STYLE });
  const host = h("div", { className: "sts" });
  el.replaceChildren(style, host);
  host.replaceChildren(theme.head("Statistics"), theme.loading("Opening your account on your node…"));
  await mods.soon(true);
  if (!(await mods.am())) {
    const no = theme.state("Only moderators open this page. An item's own statistics are in its ⋯ menu, for everyone.", { icon: "chart", act: h("a", { className: "cw-btn", href: "#/studio/stats", textContent: "Your uploads' statistics" }) });
    host.replaceChildren(theme.head("Statistics"), no);
    // (Named while it says so: it opens by itself, as Moderation does.)
    let again = false;
    return void mods.onChange(() => ctx.background("statistics: named meanwhile", mods.am().then(am => am && !again && no.isConnected && ((again = true), mount(ctx, el)))));
  }
  const [stats, itemStats, chart, signals, items, kinds] = await Promise.all(["site-stats", "item-stats", "bar-chart", "signals", "items", "kinds"].map(n => ctx.require(n)));
  (await ctx.require("moderation-menu")).show("statistics");
  const body = h("div");
  const said = h("p", { className: "s", role: "status" });
  const again = h("button", { type: "button", className: "cw-btn", textContent: "Count again", onclick: () => stats.again() });
  host.replaceChildren(theme.head("Statistics", { sub: "Everything public in Craftworks. Only moderators see this page.", acts: [again] }), said, body);
  const named = new Map(); // an item → its title, or null
  const nameOf = ref => ctx.cache(named, ref, () => items.outsideOf(ref).then(outside => items.get.strict(ref, { outside })).then(it => it?.title ?? null), () => null);
  const appName = route => `${route[0].toUpperCase()}${route.slice(1)}`;
  const row = (first, ...rest) => h("tr", {}, h("th", { scope: "row" }, first), ...rest.map(x => h("td", { textContent: typeof x === "number" ? x.toLocaleString() : x })));
  const table = (heads, rows) => h("div", { className: "scroll" }, h("table", { className: "t" }, h("thead", {}, h("tr", {}, ...heads.map(t => h("th", { scope: "col", textContent: t })))), h("tbody", {}, ...rows)));
  const time = s => (s ? signals.spent(s) : "0 s");
  const inside = x => {
    const today = Math.floor(Date.now() / chart.DAY);
    const from = Math.min(today, ...Object.keys(x.posted).map(Number).filter(d => d > 20000));
    const over = days => chart.overDays(days, { from, to: today });
    return [
      itemStats.figures([["Public items posted", x.items], ["Public spaces", x.spaces], ["People who posted", x.people], ["Views", x.views], ["Total time", time(x.time)]]),
      h("div", { className: "two" },
        chart.bars(over(x.posted), { title: "New public items", noun: ["item", "items"] }),
        chart.bars(over(x.viewed), { title: "New views", noun: ["view", "views"] })),
      h("section", {}, h("h2", { textContent: "By app" }), table(["App", "Items", "Views", "Time"], Object.entries(x.apps).sort((a, b) => b[1].views - a[1].views || b[1].items - a[1].items).map(([app, n]) => row(appName(app), n.items, n.views, time(n.time))))),
      x.top.length ? h("section", {}, h("h2", { textContent: "Most viewed" }), table(["Item", "Views", "Time"], x.top.map(t => {
        const a = h("a", { href: items.pageOf(t.ref, t.kind), textContent: kinds.of(t.kind)?.label ?? "An item" });
        ctx.background("statistics: an item's name", nameOf(t.ref).then(name => name && (a.textContent = name)));
        return row(a, t.views, time(t.time));
      }))) : null,
      h("p", { className: "s", textContent: "Counted on your node from the public lists and from what each public item's own counter says. Private and members-only things are not in it, and neither are unlisted items. Items deleted since they were posted are. Nobody can see who viewed what, and a count is what people's own pages said: it can be made up." }),
    ].filter(Boolean);
  };
  // WHERE THE COUNTING IS, said above what was counted, which is drawn again only as it changes.
  const progress = x => {
    again.disabled = x.busy;
    said.textContent = x.busy ? (x.of ? `Counting: ${(x.of - x.left).toLocaleString()} of ${x.of.toLocaleString()} items read. You can leave this page; it goes on where it was.` : "Reading the public lists…")
      : x.at ? `Counted ${theme.when(x.at)}.${x.unread ? ` ${x.unread.toLocaleString()} did not answer and show as they last were.` : ""}` : "Not counted yet.";
  };
  const view = ctx.view(body, {
    read: async () => {
      const { at, left, of, busy, unread, ...x } = await stats.now();
      progress({ at, left, of, busy, unread });
      return { ...x, known: !!(at || x.items) };
    },
    empty: () => false,
    draw: x => h("div", { className: "sts in" }, ...(x.known ? inside(x) : [])),
    looks: { loading: "Opening what was counted…" },
  });
  stats.onChange(() => host.isConnected && view.refresh());
  // (Beside the page, which is there at once: a first counting may take long.)
  ctx.background("statistics: counted", stats.soon());
}
