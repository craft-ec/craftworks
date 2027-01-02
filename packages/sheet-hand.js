// SHEET HAND, a part of `sheet-grid`: what hands do on it — a cell typed in, formulas pointed at, the pointer, the keys, the
// clipboard, rows and columns put in and taken out, cells filled. Each part is given the grid's own `g` (what it holds,
// where one is in it, its parts' calls) and gives what the others call.
//
//   Object.assign(g, (await ctx.require("sheet-hand")).attach(g))
export async function start(ctx) {
  const [theme, B, F] = await Promise.all(["theme", "sheet-book", "sheet-format"].map(n => ctx.require(n)));
  const h = theme.h;

  // A CELL EDITED in its place. It is known by its key: a row put in above it by somebody else moves it, not what is typed.
  function typing(g) {
    function edit(start = null) {
      if (g.readOnly || g.editing) return;
      const { r, c } = g.cur;
      g.goTo({ r, c });
      g.draw();
      g.v.reveal(r, c);
      const input = h("input", { value: start ?? g.held(r, c), ariaLabel: `Cell ${B.nameOf(r, c)}`, spellcheck: false, autocomplete: "off" });
      g.editing = { input, key: g.tab().key("c", r, c), r, c };
      g.v.over(r, c, input);
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
      g.fxIn.value = input.value;
      input.onkeydown = e => {
        if (e.key === "Enter" || e.key === "Tab") (e.preventDefault(), commit(), e.key === "Enter" ? g.move(e.shiftKey ? -1 : 1, 0) : g.move(0, e.shiftKey ? -1 : 1), g.wrap.focus({ preventScroll: true }));
        else if (e.key === "Escape") (e.preventDefault(), drop(), g.draw(), g.wrap.focus({ preventScroll: true }));
        else if (e.key === "F4") (e.preventDefault(), dollars(input));
        e.stopPropagation();
      };
      input.oninput = () => ((g.typing = Date.now()), (g.fxIn.value = input.value));
      input.onblur = () => g.editing?.input === input && (commit(), g.draw());
    }
    const drop = () => ((g.editing = null), g.v.over(0, 0, null));
    function commit() {
      if (!g.editing) return;
      const { input, key, r, c } = g.editing;
      const to = input.value === g.held(r, c) && g.tab().key("c", r, c) === key ? undefined : g.keep(input.value, r, c);
      drop();
      if (to !== undefined) g.write([[key, to]]);
    }
    // F4: the reference the caret is at, its `$` in turn.
    function dollars(input) {
      const at = input.selectionStart;
      const left = /[$A-Za-z0-9:]*$/.exec(input.value.slice(0, at))[0];
      const right = /^[$A-Za-z0-9:]*/.exec(input.value.slice(at))[0];
      if (input.value[0] !== "=" || !(left + right)) return;
      const to = B.fixed(left + right);
      input.setRangeText(to, at - left.length, at + right.length, "end");
      input.oninput?.();
    }
    // A CELL PRESSED WHILE A FORMULA IS TYPED puts its name where the caret is, and a drag the range.
    let pointing = null; // { input, from, to, r, c }
    function point(r, c, go = false) {
      const input = document.activeElement;
      if (!go) {
        if (!(input === g.editing?.input || input === g.fxIn) || g.readOnly || input.value[0] !== "=" || !/[=(,+\-*/^&<>:]\s*$/.test(input.value.slice(0, input.selectionStart))) return false;
        pointing = { input, from: input.selectionStart, to: input.selectionEnd, r, c };
      }
      const p = pointing;
      const name = p.r === r && p.c === c ? B.nameOf(r, c) : `${B.nameOf(Math.min(p.r, r), Math.min(p.c, c))}:${B.nameOf(Math.max(p.r, r), Math.max(p.c, c))}`;
      p.input.setRangeText(name, p.from, p.to, "end");
      p.to = p.from + name.length;
      p.input.oninput?.();
      return true;
    }
    return { commit, point, edit, dollars };
  }

  // ROWS AND COLUMNS PUT IN and TAKEN OUT: as many as are chosen.
  function moving(g) {
    function putIn(way, after) {
      if (g.readOnly) return;
      const b = g.box();
      const n = way === "r" ? (g.whole === "k" || g.whole === "all" ? 1 : b.r1 - b.r0 + 1) : g.whole === "r" || g.whole === "all" ? 1 : b.c1 - b.c0 + 1;
      const i = way === "r" ? (after ? b.r1 + 1 : b.r0) : after ? b.c1 + 1 : b.c0;
      if (i >= (way === "r" ? B.ROWS : B.COLS)) return;
      g.write(g.tab().putIn(way, i, n));
      g.goTo(way === "r" ? { r: i, c: g.cur.c } : { r: g.cur.r, c: i });
      g.draw();
      g.v.reveal(g.cur.r, g.cur.c);
    }
    function takeOut(way) {
      if (g.readOnly) return;
      const b = g.box();
      // (Of all of them, or far past the end: only as far as the sheet goes on the screen.)
      const [from, to] = way === "r" ? [b.r0, Math.min(b.r1, g.v.size.r - 1)] : [b.c0, Math.min(b.c1, g.v.size.c - 1)];
      g.write(g.tab().takeOut(way, from, to - from + 1));
      g.goTo(way === "r" ? { r: from, c: g.cur.c } : { r: g.cur.r, c: from });
      g.draw();
    }
    // Cells put in from `at` on: [[what each holds, its look (or undefined: as it is there)]], a formula moved by `dr`, `dc`.
    function put(at, rows, dr = 0, dc = 0) {
      const t = g.tab();
      g.write(rows.flatMap((row, i) => row.flatMap(([text, look], j) => {
        const [r, c] = [at.r + i, at.c + j];
        if (r >= B.ROWS || c >= B.COLS) return [];
        const to = text === "" ? null : text[0] === "=" && text.length > 1 ? t.kept(B.moved(text, dr, dc)) : look ? text : g.keep(text, r, c);
        return [[t.key("c", r, c), to], ...(look ? [[t.key("f", r, c), Object.keys(look).length ? JSON.stringify(look) : null]] : [])];
      })));
    }
    // (`f(r, c)` → what goes there, [[r, c, [what it holds, its look], [rows, columns moved by]]]: one step.)
    function each(b, f) {
      const t = g.tab();
      const pairs = [];
      for (let r = b.r0; r <= b.r1; r++)
        for (let c = b.c0; c <= b.c1 && pairs.length < 100_000; c++)
          for (const [y, x, [text, look], by] of f(r, c)) {
            pairs.push([t.key("c", y, x), text === "" ? null : text[0] === "=" ? t.kept(B.moved(text, ...by)) : text]);
            if (look) pairs.push([t.key("f", y, x), Object.keys(look).length ? JSON.stringify(look) : null]);
          }
      g.write(pairs);
    }
    // FILLED DOWN (or right): the first row chosen into those under it; one cell alone takes the one above it.
    function fill(down) {
      if (g.readOnly || (g.whole && g.whole !== (down ? "k" : "r"))) return;
      const b = g.box();
      if (g.whole === "k") b.r1 = Math.max(b.r0, g.tab().used.r - 1);
      if (g.whole === "r") b.c1 = Math.max(b.c0, g.tab().used.c - 1);
      if (down ? b.r0 === b.r1 && b.r0 > 0 : b.c0 === b.c1 && b.c0 > 0) down ? b.r0-- : b.c0--;
      const from = (r, c) => (down ? [b.r0, c] : [r, b.c0]);
      each(b, (r, c) => ((y, x) => (y === r && x === c ? [] : [[r, c, [g.held(y, x), g.tab().look(y, x)], [r - y, c - x]]]))(...from(r, c)));
      g.draw();
    }
    function sumAbove() {
      if (g.readOnly || g.cur.r === 0) return;
      let top = g.cur.r - 1;
      while (top > 0 && typeof g.calc.value(g.tab(), top - 1, g.cur.c) === "number") top--;
      g.write([[g.tab().key("c", g.cur.r, g.cur.c), g.tab().kept(`=SUM(${B.nameOf(top, g.cur.c)}:${B.nameOf(g.cur.r - 1, g.cur.c)})`)]]);
      g.draw();
    }
    return { fill, each, put, sumAbove, takeOut, putIn };
  }

  // THE POINTER: a cell chosen, a drag chooses a box; a header its row or column; its edge dragged, the column's width.
  function pointer(g) {
    const spot = e => {
      const x = e.target.closest?.("td[data-r], th");
      return !x || !g.wrap.contains(x) ? null : x.tagName === "TD" ? { r: Number(x.dataset.r), c: Number(x.dataset.c) } : x.className.includes("corner") ? { all: true } : x.dataset.r ? { r: Number(x.dataset.r) } : x.dataset.c ? { c: Number(x.dataset.c), edge: e.target.tagName === "I" } : null;
    };
    let dragging = null;
    g.wrap.addEventListener("mousedown", e => {
      const at = spot(e);
      if (!at || g.editing?.input === e.target) return;
      e.preventDefault(); // (`draw` replaces the cell pressed: the browser would then take the focus from the grid, and what is typed next was lost.)
      if (at.edge) return;
      const cell = at.r != null && at.c != null;
      if (cell && g.point(at.r, at.c)) return void (dragging = "point");
      const again = cell && at.r === g.cur.r && at.c === g.cur.c && !g.whole;
      g.commit();
      if (e.button === 2 && g.inside(g.box(), { r: at.r ?? g.cur.r, c: at.c ?? g.cur.c })) return;
      if (at.all) (g.goTo({ r: 0, c: 0 }), (g.whole = "all"));
      else {
        const way = cell ? null : at.r != null ? "r" : "k";
        const go = { r: at.r ?? 0, c: at.c ?? 0 };
        if (!e.shiftKey || way !== g.whole) g.goTo(go);
        else g.goTo(go, true);
        g.whole = way;
        dragging = way ?? "cell";
      }
      g.draw();
      g.wrap.focus({ preventScroll: true });
      // (Pressed twice, it opens; and where there is no keyboard, a press on the chosen cell. Known by its second press: the
      // browser's own word for it goes to a cell that `draw` has replaced since.)
      if (again && e.button === 0 && (e.detail > 1 || matchMedia("(pointer: coarse)").matches)) g.edit();
    });
    g.wrap.addEventListener("mousemove", e => {
      if (!dragging || !(e.buttons & 1)) return void (dragging = null);
      const at = spot(e);
      if (!at || at.all) return;
      const to = { r: dragging === "k" ? 0 : at.r ?? g.cur.r, c: dragging === "r" ? 0 : at.c ?? g.cur.c };
      if (dragging === "point") return void (at.r != null && at.c != null && g.point(at.r, at.c, true));
      if (to.r === g.cur.r && to.c === g.cur.c) return;
      g.goTo(to, true);
      g.draw();
    });
    addEventListener("mouseup", () => (dragging = null));
    g.wrap.addEventListener("pointerdown", e => {
      const at = spot(e);
      if (!at?.edge || g.readOnly) return;
      const from = { x: e.clientX, w: g.tab().width(at.c), px: e.target.getBoundingClientRect().height / e.target.offsetHeight || 1 };
      const go = ev => Math.round(from.w + (ev.clientX - from.x) / from.px);
      const end = ev => {
        removeEventListener("pointerup", end);
        if (Math.abs(ev.clientX - from.x) < 3) return;
        g.write([[g.tab().key("w", null, at.c), String(Math.max(24, Math.min(800, go(ev))))]]);
        g.draw();
      };
      addEventListener("pointerup", end);
    });
    g.wrap.addEventListener("dblclick", e => {
      const at = spot(e);
      if (at?.edge && !g.readOnly) (g.write([[g.tab().key("w", null, at.c), String(g.v.fit(at.c))]]), g.draw());
    });
  }

  // THE KEYS, while no cell is being typed in.
  function keys(g) {
    const ARROWS = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    const KEYS = { z: e => (e.shiftKey ? g.redo() : g.undo()), y: () => g.redo(), b: () => g.toggle("b"), i: () => g.toggle("i"), u: () => g.toggle("u"), d: () => g.fill(true), r: () => g.fill(false), a: () => (g.goTo({ r: 0, c: 0 }), (g.whole = "all"), g.draw()) };
    g.wrap.addEventListener("keydown", e => {
      if (g.editing) return;
      const k = e.key;
      const mod = e.metaKey || e.ctrlKey;
      const does = f => (e.preventDefault(), e.stopPropagation(), f());
      if (mod && KEYS[k.toLowerCase()]) return does(() => KEYS[k.toLowerCase()](e));
      if (ARROWS[k]) return does(() => (mod ? ((at = g.edge(...ARROWS[k])) => g.move(at.r - g.cur.r, at.c - g.cur.c, e.shiftKey))() : g.move(...ARROWS[k], e.shiftKey)));
      if (k === "PageDown" || k === "PageUp") return does(() => g.move(k === "PageUp" ? -g.v.page() : g.v.page(), 0, e.shiftKey));
      if (k === "Home") return does(() => g.move(mod ? -g.cur.r : 0, -g.cur.c, e.shiftKey));
      if (k === "End") return does(() => g.move(mod ? g.tab().used.r - 1 - g.cur.r : 0, Math.max(0, g.tab().used.c - 1) - g.cur.c, e.shiftKey));
      if (k === "Tab") return does(() => g.move(0, e.shiftKey ? -1 : 1));
      if (k === "Enter" || k === "F2") return does(() => g.edit());
      if (k === "Delete" || k === "Backspace") return does(() => g.clear());
      if (k.length === 1 && !mod) does(() => g.edit(k));
    });
  }

  // COPY, CUT, PASTE: as other spreadsheets read it (rows of what is shown, a tab between), and for this one what the cells hold and how they look.
  function clipboard(g) {
    const OURS = "application/x-craftworks-cells";
    function taken(e, cut) {
      if (g.editing || e.target.closest?.("input")) return;
      const b = g.box();
      const [r1, c1] = [g.whole ? Math.min(b.r1, Math.max(b.r0, g.tab().used.r - 1)) : b.r1, g.whole ? Math.min(b.c1, Math.max(b.c0, g.tab().used.c - 1)) : b.c1];
      const rows = f => Array.from({ length: r1 - b.r0 + 1 }, (_, i) => Array.from({ length: c1 - b.c0 + 1 }, (_, j) => f(b.r0 + i, b.c0 + j)));
      const word = s => (/[\t\n"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
      e.clipboardData.setData("text/plain", rows((r, c) => word(g.calc.shown(g.tab(), r, c))).map(x => x.join("\t")).join("\n"));
      e.clipboardData.setData(OURS, JSON.stringify({ r: b.r0, c: b.c0, cut, rows: rows((r, c) => [g.held(r, c), g.tab().look(r, c)]) }));
      e.preventDefault();
      if (cut && !g.readOnly) g.clear();
    }
    g.wrap.addEventListener("copy", e => taken(e, false));
    g.wrap.addEventListener("cut", e => taken(e, true));
    g.wrap.addEventListener("paste", e => {
      if (g.editing || g.readOnly || e.target.closest?.("input")) return;
      e.preventDefault();
      const b = g.box();
      const at = { r: b.r0, c: b.c0 };
      const ours = e.clipboardData.getData(OURS);
      const own = ours && JSON.parse(ours);
      let rows = own ? own.rows : F.rowsOf(e.clipboardData.getData("text/plain").replace(/\n$/, ""), "\t").map(row => row.map(x => [x]));
      if (!rows.length) return;
      // (One cell, into several: in each of them.)
      const many = !g.whole && rows.length === 1 && rows[0].length === 1 && (b.r1 > b.r0 || b.c1 > b.c0);
      if (many) g.each(b, (r, c) => [[r, c, rows[0][0], own && !own.cut ? [r - own.r, c - own.c] : [0, 0]]]);
      else {
        g.put(at, rows, own && !own.cut ? at.r - own.r : 0, own && !own.cut ? at.c - own.c : 0);
        g.anchor = at;
        g.cur = { r: Math.min(B.ROWS - 1, at.r + rows.length - 1), c: Math.min(B.COLS - 1, at.c + rows[0].length - 1) };
        g.whole = null;
      }
      g.draw();
    });
  }

  // THE FORMULA BAR: what the cell holds, edited there too.
  function bar(g) {
    g.fxIn.onfocus = () => (g.fxIn.at = { ...g.cur, key: g.tab().key("c", g.cur.r, g.cur.c) });
    g.fxIn.oninput = () => (g.typing = Date.now());
    g.fxIn.onkeydown = e => {
      if (e.key === "Enter" && !g.readOnly) {
        e.preventDefault();
        if (g.fxIn.value !== g.held(g.fxIn.at.r, g.fxIn.at.c)) g.write([[g.fxIn.at.key, g.keep(g.fxIn.value, g.fxIn.at.r, g.fxIn.at.c)]]);
        g.wrap.focus({ preventScroll: true });
        g.move(1, 0);
      }
      if (e.key === "Escape") (e.preventDefault(), g.wrap.focus({ preventScroll: true }), g.draw());
      if (e.key === "F4") (e.preventDefault(), g.dollars(g.fxIn));
    };
    g.fxIn.readOnly = g.readOnly;
  }

  return { attach: g => Object.assign({}, ...[typing, moving, pointer, keys, clipboard, bar].map(part => part(g))) };
}
