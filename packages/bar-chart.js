// BAR CHART, a component: one count over time, a bar a day (a week, a month), in the page's own colours. Pointed at, touched
// or stepped through with the arrow keys, a bar says its number in the line above it; the same numbers as a table below.
//
//   const chart = await ctx.require("bar-chart");
//   el.append(chart.bars(rows, { title, noun: ["viewer", "viewers"] }))    // rows: [{ label, n }], the oldest first
//   chart.overDays(days, { from, to })     // rows of { day (since 1970, UTC) → n }: by day, by week past a month, by month past half a year
export const DAY = 86400000;
// Pure (tools/bar-chart.test.mjs).
export function overDays(days, { from, to }) {
  const span = to - from + 1;
  const step = span <= 31 ? 1 : span <= 182 ? 7 : 0;
  const at = (d, o) => new Date(d * DAY).toLocaleDateString(undefined, { timeZone: "UTC", ...o });
  const count = (a, b) => Object.entries(days).reduce((n, [d, v]) => n + (Number(d) >= a && Number(d) <= b ? v : 0), 0);
  const out = [];
  if (step) {
    // (Whole weeks back from today: the first may be short.)
    for (let b = to; b >= from; b -= step) {
      const a = Math.max(from, b - step + 1);
      const say = { day: "numeric", month: "short" };
      out.unshift({ label: a === b ? at(a, say) : `${at(a, say)} to ${at(b, say)}`, n: count(a, b) });
    }
    return out;
  }
  const d = new Date(from * DAY);
  for (let [y, m] = [d.getUTCFullYear(), d.getUTCMonth()]; Date.UTC(y, m, 1) / DAY <= to; m++) {
    const a = Date.UTC(y, m, 1) / DAY;
    out.push({ label: at(a, { month: "short", year: "numeric" }), n: count(a, Date.UTC(y, m + 1, 1) / DAY - 1) });
  }
  return out;
}

export async function start(ctx) {
  const { h } = await ctx.require("theme");
  document.head.append(h("style", { textContent: `@layer components {
    .cw-bars { margin: 0; display: grid; gap: 6px; min-width: 0; }
    .cw-bars figcaption { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 var(--cw-space-3); } .cw-bars figcaption b { font-weight: 600; }
    .cw-bars .said { color: var(--cw-muted); font-size: var(--cw-text-sm); font-variant-numeric: tabular-nums; }
    .cw-bars .plot { display: flex; align-items: stretch; gap: 2px; height: 120px; margin-top: 14px; position: relative; border-bottom: 1px solid var(--cw-line); border-top: 1px dashed var(--cw-line); outline-offset: 3px; touch-action: pan-y; }
    .cw-bars .most { position: absolute; bottom: 100%; left: 0; color: var(--cw-muted); font-size: var(--cw-text-xs); pointer-events: none; }
    .cw-bars .plot > span { flex: 1 1 0; min-width: 0; display: flex; align-items: flex-end; justify-content: center; }
    .cw-bars .plot i { width: 100%; max-width: 28px; background: var(--cw-accent); border-radius: 4px 4px 0 0; } .cw-bars .plot > span.on { background: var(--cw-hover); }
    .cw-bars .ends { display: flex; justify-content: space-between; color: var(--cw-muted); font-size: var(--cw-text-xs); }
    .cw-bars summary { color: var(--cw-muted); font-size: var(--cw-text-sm); cursor: pointer; } .cw-bars table { border-collapse: collapse; width: 100%; font-size: var(--cw-text-sm); } .cw-bars :is(th, td) { text-align: left; padding: 4px 0; border-bottom: 1px solid var(--cw-line); font-weight: 400; } .cw-bars :is(th, td):last-child { text-align: right; font-variant-numeric: tabular-nums; }
    @media (forced-colors: active) { .cw-bars .plot i { background: CanvasText; } }
  }` }));
  function bars(rows, { title, noun: [one, more] }) {
    const most = Math.max(0, ...rows.map(r => r.n));
    const say = r => `${r.label}: ${r.n.toLocaleString()} ${r.n === 1 ? one : more}`;
    const all = rows.reduce((n, r) => n + r.n, 0);
    const none = `${all.toLocaleString()} ${all === 1 ? one : more} in all`;
    const said = h("span", { className: "said", role: "status", textContent: none });
    // (One day only: a single bar says nothing its number doesn't.)
    if (rows.length < 2) return h("figure", { className: "cw-bars" }, h("figcaption", {}, h("b", { textContent: title }), h("span", { className: "said", textContent: rows[0] ? say(rows[0]) : none })));
    const cols = rows.map(r => h("span", {}, r.n ? h("i", { style: `height:${Math.max(2, (r.n / most) * 100)}%` }) : null));
    let at = -1;
    const show = i => {
      cols[at]?.classList.remove("on");
      at = i;
      cols[at]?.classList.add("on");
      said.textContent = rows[at] ? say(rows[at]) : none;
    };
    const plot = h("div", { className: "plot", tabIndex: 0, role: "group", ariaLabel: `${title}. ${none}. Arrow keys read each bar.` }, ...cols, most ? h("span", { className: "most", textContent: most.toLocaleString() }) : null);
    const under = e => show(Math.min(rows.length - 1, Math.max(0, Math.floor(((e.clientX - plot.getBoundingClientRect().left) / plot.clientWidth) * rows.length))));
    plot.addEventListener("pointermove", under);
    plot.addEventListener("pointerdown", under);
    plot.addEventListener("pointerleave", e => e.pointerType === "mouse" && show(-1));
    plot.addEventListener("keydown", e => {
      const to = { ArrowLeft: at < 0 ? rows.length - 1 : at - 1, ArrowRight: at + 1, Home: 0, End: rows.length - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      show(Math.min(rows.length - 1, Math.max(0, to)));
    });
    plot.addEventListener("blur", () => show(-1));
    return h("figure", { className: "cw-bars" },
      h("figcaption", {}, h("b", { textContent: title }), said),
      plot,
      h("div", { className: "ends", ariaHidden: "true" }, h("span", { textContent: rows[0]?.label ?? "" }), rows.length > 1 ? h("span", { textContent: rows.at(-1).label }) : null),
      h("details", {}, h("summary", { textContent: "As a table" }), h("table", {}, h("tbody", {}, ...[...rows].reverse().filter(r => r.n).map(r => h("tr", {}, h("td", { textContent: r.label }), h("td", { textContent: r.n.toLocaleString() })))))));
  }
  return { bars, overDays, DAY };
}
