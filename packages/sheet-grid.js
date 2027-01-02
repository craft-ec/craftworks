// SHEET GRID, a component: a spreadsheet as a spreadsheet app shows it — a FORMULA BAR (the chosen cell's name and what it
// holds), the CELLS (`sheet-view`), its SHEETS along the foot — and its toolbar and menus for the office shell. Over a
// co-edited document's CELLS (`codoc`), each key the last write winning, so two people in different cells never
// conflict; what the keys say is `sheet-book`'s, what the cells come to `sheet-calc`'s, how a value shows `sheet-format`'s.
// Keys: arrows move, with Shift choose, with Ctrl go to the edge of what is filled; Enter edits / commits (and moves down), Tab
// moves right, Delete clears, typing starts editing; in a formula a cell pressed puts its name in, F4 puts the `$` in.
//
//   const g = (await ctx.require("sheet-grid")).create({ cells, readOnly, onSets })   // onSets([[key, value or null], …])
//   g.canvas  g.tools  g.menus  g.undo()  g.redo()  g.set({ cells })  g.value()  g.busy()  g.readOnly(on)
//   g.at()   g.others([{ id, name, color, at }])     // the chosen cell by its lasting name; who else is on which
export async function start(ctx) {
  const [theme, B, F, C, view, hand] = await Promise.all(["theme", "sheet-book", "sheet-format", "sheet-calc", "sheet-view", "sheet-hand"].map(n => ctx.require(n)));
  const h = theme.h;
  const css = document.createElement("style");
  css.textContent = `@layer components {
    .sg { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; background: var(--cw-surface); height: 100%; min-height: 200px; }
    .sg .fx { display: flex; align-items: center; gap: 8px; padding: 4px 10px; border-bottom: 1px solid var(--cw-line); }
    .sg .fx .ref { min-width: 54px; font-weight: 600; color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .sg .fx input { flex: 1; min-width: 0; font: inherit; border: 0; outline: none; background: none; color: var(--cw-fg); padding: 4px; }
    .sg .tabs { display: flex; align-items: center; gap: 2px; overflow-x: auto; border-top: 1px solid var(--cw-line); padding: 3px 8px; }
    .sg .tabs button { flex: none; border: 0; background: none; color: var(--cw-muted); font: inherit; font-size: var(--cw-text-sm); padding: 4px 10px; border-radius: var(--cw-radius-sm); cursor: pointer; }
    .sg .tabs button:hover { background: var(--cw-hover); }
    .sg .tabs button[aria-pressed="true"] { background: var(--cw-accent-soft); color: var(--cw-accent); font-weight: 600; }
    .sg .tabs .add .cw-i { width: 14px; height: 14px; display: block; }
    .sg .tabs .sum { margin-left: auto; color: var(--cw-muted); font-size: var(--cw-text-xs); white-space: nowrap; padding: 0 6px; }
    .os .tools .tint { display: inline-grid; place-items: center; min-width: 32px; min-height: 32px; border-radius: var(--cw-radius-sm); cursor: pointer; position: relative; font-size: var(--cw-text-sm); }
    .os .tools .tint:hover { background: var(--cw-hover); }
    .os .tools .tint input { position: absolute; inset: 0; opacity: 0; width: 100%; height: 100%; cursor: pointer; }
    .os .tools .tint span { border-bottom: 3px solid var(--tint, var(--cw-line)); padding: 0 3px; line-height: 1.15; }
    .os .tools .tint .box { width: 15px; height: 15px; padding: 0; border: 1px solid var(--cw-muted); border-radius: 3px; background: var(--tint, #fff2cc); }
    dialog.sg-names { max-width: min(560px, 92vw); }
    dialog.sg-names ul { list-style: none; margin: 0 0 var(--cw-space-4); padding: 0; columns: 110px; font-size: var(--cw-text-sm); max-height: 50vh; overflow: auto; }
  }`;
  document.head.append(css);
  const FORMATS = [["", "Automatic"], ["num", "Number 1,000.00"], ["pct", "Percent %"], ["cur", "Currency $"], ["date", "Date 2027-01-31"], ["day", "Date 31 Jan 2027"], ["time", "Time 09:30"], ["datetime", "Date and time"], ["text", "Text"]];

  // WHAT IS WRITTEN, [[key, value or null]]: here at once, handed on together, one step to undo.
  function writing(g) {
    const undos = [];
    const redos = [];
    function write(pairs, record = true) {
      const step = [];
      for (const [key, to] of pairs) {
        const [before, after] = [g.data[key] ?? null, to === "" ? null : to ?? null];
        if (before === after) continue;
        after == null ? delete g.data[key] : (g.data[key] = after);
        step.push([key, before, after]);
      }
      if (!step.length) return;
      g.typing = Date.now();
      if (record) (undos.push(step), (redos.length = 0));
      read();
      g.onSets(step.map(([key, , after]) => [key, after]));
    }
    function read() {
      g.book = B.bookOf(g.data);
      g.calc = C.of(g.book);
      if (!g.tab()) ((g.sheet = g.book.tabs[0].id), g.goTo(g.places.get(g.sheet) ?? { r: 0, c: 0 }));
    }
    const back = (from, to, i) => {
      if (g.readOnly) return;
      const step = from.pop();
      if (!step) return;
      const at = g.cur;
      write(step.map(x => [x[0], x[i]]), false);
      to.push(step);
      // (Shown where it happened.)
      const first = step.map(([key]) => g.tab().placeOf(key)).find(Boolean);
      first ? g.goTo(first) : g.goTo(at);
      g.draw();
    };
    const undo = () => back(undos, redos, 1);
    const redo = () => back(redos, undos, 2);
    return { write, redo, undo, read };
  }

  // WHICH CELLS ARE CHOSEN: `cur`, the one that is written in; from `anchor` to it, the box; or whole rows, columns, all.
  function choosing(g) {
    const goTo = (at, extend = false) => {
      g.cur = { r: Math.max(0, Math.min(B.ROWS - 1, at.r)), c: Math.max(0, Math.min(B.COLS - 1, at.c)) };
      if (!extend) ((g.anchor = { ...g.cur }), (g.whole = null));
    };
    const box = () => {
      const b = { r0: Math.min(g.anchor.r, g.cur.r), r1: Math.max(g.anchor.r, g.cur.r), c0: Math.min(g.anchor.c, g.cur.c), c1: Math.max(g.anchor.c, g.cur.c) };
      if (g.whole === "r" || g.whole === "all") Object.assign(b, { c0: 0, c1: B.COLS - 1 });
      if (g.whole === "k" || g.whole === "all") Object.assign(b, { r0: 0, r1: B.ROWS - 1 });
      return b;
    };
    const inside = (b, { r, c }) => r >= b.r0 && r <= b.r1 && c >= b.c0 && c <= b.c1;
    // (What is typed in a cell to have what it holds: a formula by the names on the screen.)
    const held = (r, c) => ((raw = g.tab().raw(r, c)) => (raw[0] === "=" ? g.tab().seen(raw) : raw))();
    // WHAT IS TYPED, to what is kept. (In a cell that shows text, a number is the text it is.)
    const keep = (typed, r, c) => (typed.trim() === "" ? null : typed[0] === "=" && typed.length > 1 ? g.tab().kept(typed) : g.tab().look(r, c).n === "text" && typed[0] !== "'" ? F.asText(typed) : typed);
    const filled = b => g.tab().filled().filter(x => inside(b, x));
    function move(dr, dc, extend = false) {
      goTo({ r: g.cur.r + dr, c: g.cur.c + dc }, extend);
      g.draw();
      g.v.reveal(g.cur.r, g.cur.c);
    }
    // TO THE EDGE of what is filled, that way (Ctrl+arrow).
    function edge(dr, dc) {
      const on = (r, c) => r >= 0 && c >= 0 && r < g.tab().used.r && c < g.tab().used.c;
      let { r, c } = g.cur;
      const full = (x, y) => on(x, y) && g.tab().raw(x, y) !== "";
      const run = full(r, c) && full(r + dr, c + dc);
      do ((r += dr), (c += dc));
      while (on(r, c) && (run ? full(r + dr, c + dc) : !full(r, c)));
      return on(r, c) ? { r, c } : { r: dr > 0 ? Math.max(g.cur.r, g.tab().used.r - 1) : dr < 0 ? 0 : g.cur.r, c: dc > 0 ? Math.max(g.cur.c, g.tab().used.c - 1) : dc < 0 ? 0 : g.cur.c };
    }
    return { goTo, box, held, filled, move, keep, inside, edge };
  }

  // WHAT IS ON THE SCREEN.
  function drawing(g) {
    function draw() {
      const others = g.people.flatMap(p => ((at = p.at && g.tab().placeOf(p.at)) => (at ? [{ ...p, ...at }] : []))());
      g.v.draw({ tab: g.tab(), calc: g.calc, box: g.box(), cur: g.cur, others });
      const b = g.box();
      g.refEl.textContent = g.whole === "all" ? "All" : g.whole === "r" ? `${b.r0 + 1}:${b.r1 + 1}` : g.whole === "k" ? `${B.colName(b.c0)}:${B.colName(b.c1)}` : B.nameOf(g.cur.r, g.cur.c);
      if (document.activeElement !== g.fxIn && !g.editing) g.fxIn.value = g.held(g.cur.r, g.cur.c);
      const look = g.tab().look(g.cur.r, g.cur.c);
      for (const [k, b_] of Object.entries(g.toggles)) b_.ariaPressed = String(!!look[k]);
      const n = look.n ?? "";
      g.custom.hidden = !(g.custom.value = FORMATS.some(([x]) => x === n) ? "" : n);
      if (g.custom.value) g.custom.textContent = n;
      g.numSel.value = n;
      drawTabs(b);
    }
    function drawTabs(b) {
      const one = t => {
        const el = h("button", { type: "button", textContent: t.name, ariaPressed: String(t.id === g.sheet), title: t.id === g.sheet && !g.readOnly ? "Press again to rename it" : t.name });
        el.onclick = () => (t.id === g.sheet ? g.renameSheet(el) : g.openSheet(t.id));
        return el;
      };
      const add = h("button", { type: "button", className: "add", title: "New sheet", ariaLabel: "New sheet" }, theme.icon("plus"));
      add.onclick = () => g.addSheet();
      g.tabsEl.replaceChildren(...g.book.tabs.map(one), ...(g.readOnly ? [] : [add]), h("span", { className: "sum", textContent: summed(b) }));
    }
    // WHAT IS CHOSEN COMES TO, at the foot, as every spreadsheet says.
    function summed(b) {
      if (b.r0 === b.r1 && b.c0 === b.c1) return "";
      const ns = g.filled(b).map(({ r, c }) => g.calc.value(g.tab(), r, c)).filter(x => x != null);
      const numbers = ns.filter(x => typeof x === "number");
      const n = g.calc.format(g.tab(), b.r0, b.c0);
      const say = x => F.shown(x, n && !F.isDate(n) ? n : "");
      return numbers.length > 1 ? `Sum ${say(numbers.reduce((a, x) => a + x, 0))} · Average ${say(numbers.reduce((a, x) => a + x, 0) / numbers.length)} · Count ${ns.length}` : ns.length ? `Count ${ns.length}` : "";
    }
    return { draw };
  }

  // HOW THE CHOSEN CELLS LOOK. Whole rows and columns are dressed as such (one key), and what is dressed in them apart along with them.
  function dressing(g) {
    function format(patch) {
      if (g.readOnly) return;
      const b = g.box();
      const t = g.tab();
      const list = [];
      if (g.whole === "r") for (let r = b.r0; r <= b.r1; r++) list.push([r, null]);
      if (g.whole === "k" || g.whole === "all") for (let c = b.c0; c <= (g.whole === "all" ? g.v.size.c - 1 : b.c1); c++) list.push([null, c]);
      if (g.whole) list.push(...t.dressed().filter(x => g.inside(b, x) && Object.keys(t.own(x.r, x.c)).length).map(x => [x.r, x.c]));
      else for (let r = b.r0; r <= b.r1; r++) for (let c = b.c0; c <= b.c1; c++) list.push([r, c]);
      if (list.length > 20_000) list.length = 20_000;
      g.write(list.map(([r, c]) => {
        const f = { ...t.own(r, c), ...patch };
        // (Off where its row or column says on: said so; else just gone.)
        const under = r == null || c == null ? {} : { ...t.own(null, c), ...t.own(r, null) };
        for (const k of Object.keys(f)) if (!f[k]) under[k] ? (f[k] = 0) : delete f[k];
        return [t.key("f", r, c), Object.keys(f).length ? JSON.stringify(f) : null];
      }));
      g.draw();
    }
    const toggle = k => format({ [k]: !g.tab().look(g.cur.r, g.cur.c)[k] });
    const PLAIN = { b: "", i: "", u: "", s: "", al: "", n: "", bg: "", co: "" };
    function clear() {
      if (g.readOnly) return;
      const t = g.tab();
      g.write(g.filled(g.box()).map(({ r, c }) => [t.key("c", r, c), null]));
      g.draw();
    }
    return { toggle, clear, format, PLAIN };
  }

  // ITS SHEETS.
  function sheets(g) {
    const places = new Map(); // a sheet → where one was on it
    function openSheet(id) {
      g.commit();
      places.set(g.sheet, g.cur);
      g.sheet = id;
      g.goTo(places.get(id) ?? { r: 0, c: 0 });
      g.draw();
      g.wrap.scrollTop = g.wrap.scrollLeft = 0;
      g.v.reveal(g.cur.r, g.cur.c);
      g.wrap.focus({ preventScroll: true });
    }
    const freeName = () => {
      let n = g.book.tabs.length + 1;
      while (g.book.named(`Sheet ${n}`)) n++;
      return `Sheet ${n}`;
    };
    function addSheet() {
      if (g.readOnly) return;
      const [key, value] = g.book.addTab(freeName());
      g.write([[key, value]]);
      openSheet(key.slice(2));
    }
    async function renameSheet(anchor = g.tabsEl) {
      if (g.readOnly) return;
      const id = g.sheet;
      const name = (await theme.ask(anchor, { text: "The sheet’s name", value: g.tab().name, ok: "Rename" }))?.trim().slice(0, 60);
      if (!name || !g.book.tab(id) || name === g.book.tab(id).name) return;
      if (g.book.named(name) && g.book.named(name).id !== id) return void theme.ask(g.tabsEl, { text: `There is a sheet called “${name}” already.`, ok: "Close", only: true });
      g.write([g.book.setTab(id, { name })]);
      g.draw();
    }
    function removeSheet() {
      if (g.readOnly) return;
      if (g.book.tabs.length < 2) return void theme.ask(g.tabsEl, { text: "This is its only sheet.", ok: "Close", only: true });
      const at = g.book.tabs.findIndex(t => t.id === g.sheet);
      g.write([g.book.setTab(g.sheet, { gone: true })]);
      openSheet(g.book.tabs[Math.max(0, at - 1)].id);
    }
    return { places, renameSheet, openSheet, addSheet, removeSheet };
  }

  // ITS TOOLBAR GROUPS and MENUS (the office shell draws them).
  function toolbar(g) {
    const btn = (label, title, run, style = "") => {
      const b = h("button", { type: "button", title, ariaLabel: title, style }, label);
      b.onclick = () => (run(), g.wrap.focus({ preventScroll: true }));
      return b;
    };
    const tint = (sign, title, k, first) => {
      const input = h("input", { type: "color", value: first, ariaLabel: title });
      const word = h("span", { className: sign ? "" : "box", textContent: sign });
      input.onchange = () => (word.style.setProperty("--tint", input.value), g.format({ [k]: input.value }));
      return h("label", { className: "tint", title }, word, input);
    };
    const toggles = { b: btn("B", "Bold (Ctrl+B)", () => g.toggle("b"), "font-weight:700"), i: btn("I", "Italic (Ctrl+I)", () => g.toggle("i"), "font-style:italic"), u: btn("U", "Underline (Ctrl+U)", () => g.toggle("u"), "text-decoration:underline"), s: btn("S", "Strikethrough", () => g.toggle("s"), "text-decoration:line-through") };
    const custom = h("option", { hidden: true });
    const numSel = h("select", { title: "Number format", ariaLabel: "Number format" }, ...FORMATS.map(([x, t]) => h("option", { value: x, textContent: t })), custom);
    numSel.onchange = () => (g.format({ n: numSel.value }), g.wrap.focus({ preventScroll: true }));
    const align = al => () => g.format({ al });
    const tools = [
      [numSel],
      Object.values(toggles),
      [tint("A", "Text colour", "co", "#c5221f"), tint("", "Fill colour", "bg", "#fff2cc")],
      [btn(theme.icon("alignleft"), "Align left", align("left")), btn(theme.icon("aligncenter"), "Align center", align("center")), btn(theme.icon("alignright"), "Align right", align("right"))],
      [btn(theme.icon("sum"), "Sum of the cells above", () => g.sumAbove()), btn(theme.icon("clear"), "Clear cells (Delete)", () => g.clear())],
    ];
    return { toggles, custom, numSel, tools };
  }

  function menusOf(g) {
    const menus = {
      Edit: [
        { label: "Fill down", run: () => g.fill(true), keys: "Ctrl+D" },
        { label: "Fill right", run: () => g.fill(false), keys: "Ctrl+R" },
        "-",
        { label: "Delete rows", run: () => g.takeOut("r") },
        { label: "Delete columns", run: () => g.takeOut("k") },
        { label: "Delete this sheet", run: () => g.removeSheet() },
      ],
      Insert: [
        { label: "Row above", run: () => g.putIn("r", false) },
        { label: "Row below", run: () => g.putIn("r", true) },
        { label: "Column left", run: () => g.putIn("k", false) },
        { label: "Column right", run: () => g.putIn("k", true) },
        "-",
        { label: "Sheet", run: () => g.addSheet() },
        { label: "Sum (Σ)", run: () => g.sumAbove() },
      ],
      Format: [
        { label: "Bold", run: () => g.toggle("b"), keys: "Ctrl+B" },
        { label: "Italic", run: () => g.toggle("i"), keys: "Ctrl+I" },
        "-",
        ...FORMATS.map(([n, label]) => ({ label, run: () => g.format({ n }) })),
        "-",
        { label: "No fill colour", run: () => g.format({ bg: "" }) },
        { label: "Rename this sheet…", run: () => g.renameSheet() },
        { label: "Clear formatting", run: () => g.format(g.PLAIN) },
      ],
      Help: [{ label: "Functions", edits: false, run: () => names() }],
    };
    function names() {
      const close = h("button", { type: "button", className: "cw-btn primary", textContent: "Close", onclick: () => d.close() });
      const d = h("dialog", { className: "cw-sheet sg-names", ariaLabel: "Functions" }, h("h2", { textContent: "Functions" }), h("p", { textContent: "A formula starts with =, as in =SUM(A1:A9). A $ holds a row or column in place when the formula is copied, as in =A1*$B$1 (F4 puts it in). Another sheet’s cell is ='Sheet 2'!A1." }), h("ul", {}, ...C.names.map(n => h("li", { textContent: n }))), h("div", { className: "row" }, close));
      d.onclose = () => d.remove();
      document.body.append(d);
      d.showModal();
    }
    return { menus };
  }

  // ONE GRID: what it holds and where one is in it, `g`, shared by its parts: each puts in it what the others call.
  function create({ cells = {}, readOnly = false, onSets = () => {} } = {}) {
    const v = view.create();
    const book = B.bookOf(cells);
    const g = {
      data: { ...cells },
      book,
      calc: C.of(book),
      sheet: book.tabs[0].id, // the one shown
      cur: { r: 0, c: 0 },
      anchor: { r: 0, c: 0 },
      whole: null, // whole rows chosen ("r"), whole columns ("k"), or "all"
      editing: null, // { input, key, r, c }
      typing: 0, // when something was last typed
      people: [],
      readOnly,
      onSets,
      tab: () => g.book.tab(g.sheet),
      refEl: h("span", { className: "ref", textContent: "A1" }),
      fxIn: h("input", { ariaLabel: "Formula", spellcheck: false, autocomplete: "off" }),
      v,
      wrap: v.el,
      tabsEl: h("div", { className: "tabs" }),
    };
    for (const part of [writing, choosing, drawing, dressing, sheets, toolbar, hand.attach, menusOf]) Object.assign(g, part(g));
    const el = h("div", { className: "sg" }, h("div", { className: "fx" }, g.refEl, h("span", { textContent: "ƒx" }), g.fxIn), g.wrap, g.tabsEl);
    g.draw();
    return {
      el,
      canvas: el,
      fits: true, // (it scrolls by itself: the shell gives it its whole place)
      tools: g.tools,
      menus: g.menus,
      undo: g.undo,
      redo: g.redo,
      // ANOTHER's CELLS: drawn; one stays on the cell one was on, wherever it is now.
      set(next) {
        const was = [g.cur, g.anchor].map(x => g.tab().key("c", x.r, x.c));
        g.data = { ...(next.cells ?? {}) };
        g.read();
        const [c, a] = was.map(k => g.tab().placeOf(k));
        if (c) g.cur = c;
        if (a) g.anchor = a;
        if (!g.editing) g.draw();
      },
      // WHAT IT HOLDS now, a cell still being typed in too; and the sheet shown.
      value: () => (g.editing && (g.commit(), g.draw()), { cells: { ...g.data }, sheet: g.sheet }),
      busy: () => !!g.editing || document.activeElement === g.fxIn || Date.now() - g.typing < 1500,
      readOnly: on => ((g.readOnly = on), (g.fxIn.readOnly = on), g.draw()),
      at: () => g.tab().key("c", g.cur.r, g.cur.c),
      others: list => ((g.people = list), g.editing || g.draw()),
    };
  }
  return { create };
}
