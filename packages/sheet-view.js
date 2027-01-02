// SHEET VIEW, a component: a spreadsheet's cells DRAWN — column letters, row numbers, the cells between them, its sheets
// along the foot. Only what is on the screen is there: a sheet of 100,000 rows is as quick as one of ten. It knows
// nothing of typing or saving (`sheet-grid` does): it is told what to draw and says where a cell is.
//
//   const v = (await ctx.require("sheet-view")).create()
//   v.el                        // the cells, in the one box that scrolls; a cell is `td[data-r][data-c]`, a header `th[data-r]`, `th[data-c]`
//   v.draw({ tab, calc, box, cur, others })   // `tab`, `calc`: sheet-book's, sheet-calc's; `box`, `cur`: what is chosen; `others`: who else is where
//   v.reveal(r, c)   v.over(r, c, input)      // brought into sight; a field put over a cell (null: taken away)
//   v.size → { r, c }           // how many rows and columns it shows now (more as one goes on)
export async function start(ctx) {
  const theme = await ctx.require("theme");
  const { isErr } = await ctx.require("sheet-calc");
  const B = await ctx.require("sheet-book");
  const h = theme.h;
  const [ROW, HEAD, SIDE] = [22, 24, 48];
  const css = document.createElement("style");
  css.textContent = `@layer components {
    .sg .wrap { overflow: auto; position: relative; outline: none; }
    .sg table { border-collapse: separate; border-spacing: 0; table-layout: fixed; font-size: 13px; }
    .sg :is(th, td) { box-sizing: border-box; height: ${ROW}px; line-height: ${ROW - 1}px; padding: 0 4px; border: solid var(--cw-line); border-width: 0 1px 1px 0; white-space: pre; overflow: hidden; text-overflow: ellipsis; }
    .sg th { position: sticky; background: var(--cw-bg-sunken, #f1f3f4); color: var(--cw-muted); font-weight: 500; z-index: 2; user-select: none; text-align: center; cursor: default; }
    .sg th.on { background: var(--cw-accent-soft); color: var(--cw-accent); }
    .sg thead th { top: 0; height: ${HEAD}px; }
    .sg tbody th { left: 0; }
    .sg thead th.corner { left: 0; z-index: 3; }
    .sg thead th i { position: absolute; right: 0; top: 0; width: 7px; height: 100%; cursor: col-resize; touch-action: none; }
    .sg thead th i:hover { background: var(--cw-accent); }
    .sg tr.rest td { border: 0; padding: 0; }
    .sg td { cursor: cell; }
    .sg td.num { text-align: right; }
    .sg td.bool { text-align: center; }
    .sg td.err { color: var(--cw-danger); }
    .sg td.sel { background-image: linear-gradient(var(--cw-accent-soft, #e8f0fe), var(--cw-accent-soft, #e8f0fe)); }
    .sg td.cur { outline: 2px solid var(--cw-accent, #1a73e8); outline-offset: -2px; }
    .sg td.long { overflow: visible; }
    .sg td.long > span { display: block; position: relative; z-index: 1; overflow: hidden; text-overflow: ellipsis; background: var(--cw-surface); height: ${ROW - 1}px; margin-left: -2px; padding-left: 2px; }
    .sg .over { position: absolute; z-index: 1; box-sizing: border-box; height: ${ROW}px; border: 0; border-radius: 0; outline: 2px solid var(--cw-accent); outline-offset: -1px; font: inherit; font-size: 13px; background: var(--cw-surface); color: var(--cw-fg); padding: 0 4px; }
    .sg .other { position: absolute; z-index: 1; box-sizing: border-box; border: 2px solid var(--who); pointer-events: none; }
    .sg .other b { position: absolute; left: -2px; bottom: 100%; background: var(--who); color: #fff; font-size: 10px; font-weight: 600; line-height: 14px; padding: 0 4px; white-space: nowrap; }
  }`;
  document.head.append(css);
  const ruler = document.createElement("canvas").getContext("2d");

  // ONE CELL, as it is to look. `on`: what `draw` was given, and the grid's `size` and `font`.
  function cellOf(on, r, c) {
    const { tab, calc, box, cur } = on;
    const v = calc.value(tab, r, c);
    const look = tab.look(r, c);
    const td = h("td", { textContent: v == null ? "" : calc.shown(tab, r, c).replace(/\s*\n\s*/g, " ") });
    td.dataset.r = r;
    td.dataset.c = c;
    if (typeof v === "number") td.classList.add("num");
    if (typeof v === "boolean") td.classList.add("bool");
    if (isErr(v)) td.classList.add("err");
    dress(td, look);
    if (r >= box.r0 && r <= box.r1 && c >= box.c0 && c <= box.c1 && (box.r0 !== box.r1 || box.c0 !== box.c1)) td.classList.add("sel");
    if (r === cur.r && c === cur.c) td.classList.add("cur");
    if (typeof v === "string" && !["right", "center"].includes(look.al)) runsOn(on, td, r, c, look);
    return td;
  }
  function dress(td, { b, i, u, s, al, bg, co }) {
    const st = td.style;
    if (b) st.fontWeight = "700";
    if (i) st.fontStyle = "italic";
    if (u || s) st.textDecoration = `${u ? "underline" : ""} ${s ? "line-through" : ""}`;
    if (al) st.textAlign = al;
    if (colour(bg)) ((st.backgroundColor = bg), (st.color = dark(bg) ? "#fff" : "#1f1f1f"));
    if (colour(co)) st.color = co;
  }
  const colour = x => /^#[0-9a-f]{6}$/i.test(x ?? "");
  const dark = x => [1, 3, 5].reduce((n, i, k) => n + parseInt(x.slice(i, i + 2), 16) * [0.299, 0.587, 0.114][k], 0) < 140;
  // WORDS LONGER THAN THEIR CELL go on over the empty ones after it.
  function runsOn({ tab, size, font }, td, r, c, look) {
    ruler.font = `${look.b ? "700 " : ""}13px ${font}`;
    const need = ruler.measureText(td.textContent).width + 10;
    let [to, room] = [c, tab.width(c)];
    while (room < need && to + 1 < size.c && tab.raw(r, to + 1) === "") room += tab.width(++to);
    if (to === c) return;
    const words = h("span", { textContent: td.textContent });
    words.style.width = `${Math.min(need, room - 8)}px`;
    if (td.style.backgroundColor) words.style.background = td.style.backgroundColor;
    td.replaceChildren(words);
    td.classList.add("long");
  }

  // HOW WIDE a column must be for its words (the first 500 filled).
  function fitOf({ tab, calc, font }, c) {
    let w = 30;
    for (let r = 0, n = 0; r < tab.used.r && n < 500; r++) {
      if (tab.raw(r, c) === "") continue;
      n++;
      ruler.font = `${tab.look(r, c).b ? "700 " : ""}13px ${font}`;
      w = Math.max(w, ruler.measureText(calc.shown(tab, r, c)).width + 12);
    }
    return Math.min(600, Math.ceil(w));
  }

  function create() {
    const table = h("table", {});
    const marks = h("div", {});
    const wrap = h("div", { className: "wrap", tabIndex: 0 }, table, marks);
    const size = { r: 1000, c: 26 };
    let now = null; // what `draw` was last given
    let lefts = [0]; // where each column begins, and the last one ends
    let drawn = null; // the rows and columns there now
    let held = null; // { r, c, input }

    // WHAT IS IN SIGHT, and somewhat around it.
    function window_() {
      const [top, left] = [wrap.scrollTop, wrap.scrollLeft];
      const r0 = Math.max(0, Math.floor(top / ROW) - 12);
      const r1 = Math.min(size.r, Math.ceil((top + (wrap.clientHeight || 600)) / ROW) + 12);
      let c0 = lefts.findIndex(x => x > left) - 1;
      let c1 = lefts.findIndex(x => x > left + (wrap.clientWidth || 1000));
      c0 = Math.max(0, (c0 < 0 ? size.c : c0) - 2);
      c1 = Math.min(size.c, (c1 < 0 ? size.c : c1) + 2);
      return { r0: Math.min(r0, Math.max(0, size.r - 1)), r1, c0, c1 };
    }
    // (It grows where one is going: past what is filled, and where one stands.)
    function grow() {
      const { tab, cur } = now;
      size.r = Math.min(B.ROWS, Math.max(size.r, Math.ceil((Math.max(tab.used.r, cur.r) + 50) / 100) * 100));
      size.c = Math.min(B.COLS, Math.max(size.c, tab.used.c + 3, cur.c + 3));
      lefts = [0];
      for (let c = 0; c < size.c; c++) lefts.push(lefts[c] + tab.width(c));
    }

    let font = "sans-serif";

    function paint() {
      const { box, tab } = now;
      const w = window_();
      drawn = w;
      font = getComputedStyle(wrap).fontFamily || font;
      const on = { ...now, size, font };
      const cols = Array.from({ length: w.c1 - w.c0 }, (_, i) => w.c0 + i);
      const [before, after] = [lefts[w.c0], lefts[size.c] - lefts[w.c1]];
      const width = px => h("col", { style: `width:${px}px` });
      const gap = n => (n > 0 ? [h("tr", { className: "rest", style: `height:${n * ROW}px` }, h("td", { colSpan: cols.length + 3, style: `height:${n * ROW}px` }))] : []);
      const head = h("tr", {}, h("th", { className: "corner", title: "Choose all" }), h("th", { ariaHidden: "true" }), ...cols.map(c => {
        const th = h("th", { className: c >= box.c0 && c <= box.c1 ? "on" : "", scope: "col" }, B.colName(c), h("i", { title: "Drag to change its width, press twice to fit" }));
        th.dataset.c = c;
        return th;
      }), h("th", { ariaHidden: "true" }));
      const rows = [];
      for (let r = w.r0; r < w.r1; r++) {
        const th = h("th", { className: r >= box.r0 && r <= box.r1 ? "on" : "", scope: "row", textContent: String(r + 1) });
        th.dataset.r = r;
        rows.push(h("tr", {}, th, h("td", {}), ...cols.map(c => cellOf(on, r, c)), h("td", {})));
      }
      table.style.width = `${SIDE + lefts[size.c]}px`;
      table.replaceChildren(h("colgroup", {}, width(SIDE), width(before), ...cols.map(c => width(tab.width(c))), width(after)), h("thead", {}, head), h("tbody", {}, ...gap(w.r0), ...rows, ...gap(size.r - w.r1)));
      marks.replaceChildren(...now.others.filter(o => o.r < size.r && o.c < size.c).map(o => {
        const el = h("div", { className: "other" }, h("b", { textContent: o.name }));
        el.style.setProperty("--who", o.color);
        return place(el, o.r, o.c);
      }));
      if (held) place(held.input, held.r, held.c);
    }
    function place(el, r, c) {
      Object.assign(el.style, { left: `${SIDE + lefts[c]}px`, top: `${HEAD + r * ROW}px`, width: `${lefts[c + 1] - lefts[c]}px`, height: `${ROW}px` });
      return el;
    }
    let asked = 0;
    wrap.addEventListener("scroll", () => {
      asked ||= requestAnimationFrame(() => {
        asked = 0;
        if (!now) return;
        // (At its end, a thousand rows more.)
        if (wrap.scrollTop + wrap.clientHeight > HEAD + size.r * ROW - 4 && size.r < B.ROWS) ((size.r = Math.min(B.ROWS, size.r + 1000)), (drawn = null));
        const w = window_();
        if (!drawn || w.r0 < drawn.r0 - 6 || w.r1 > drawn.r1 + 6 || w.c0 < drawn.c0 || w.c1 > drawn.c1) paint();
      });
    });
    new ResizeObserver(() => now && paint()).observe(wrap);

    return {
      el: wrap,
      size,
      draw: next => ((now = { others: [], ...next }), grow(), paint()),
      reveal(r, c) {
        const [x, y] = [lefts[c], r * ROW];
        const [W, H] = [wrap.clientWidth - SIDE, wrap.clientHeight - HEAD];
        if (y < wrap.scrollTop) wrap.scrollTop = y;
        else if (y + ROW > wrap.scrollTop + H) wrap.scrollTop = y + ROW - H;
        if (x < wrap.scrollLeft) wrap.scrollLeft = x;
        else if (lefts[c + 1] > wrap.scrollLeft + W) wrap.scrollLeft = Math.min(x, lefts[c + 1] - W);
      },
      page: () => Math.max(1, Math.floor((wrap.clientHeight - HEAD) / ROW) - 1),
      over(r, c, input) {
        held?.input.remove();
        held = input && { r, c, input };
        if (input) (input.classList.add("over"), marks.after(place(input, r, c)));
      },
      fit: c => fitOf({ ...now, font }, c),
    };
  }
  return { create };
}
