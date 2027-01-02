// OPEN SHEET, a service of `office-open`: an Excel workbook, or rows of CSV → a spreadsheet's keys (`sheet-book`). Every sheet
// of a workbook, its formulas (one that calls what `sheet-functions` has not is kept as the result Excel left beside it,
// and that is told), number formats, bold, italic, colours, alignment, and the widths of its columns.
const MOST_CELLS = 100_000;
const MOST_LETTERS = 12_000; // in one cell
// Excel's own numbers for its formats.
const BUILT = { 1: "0", 2: "0.00", 3: "#,##0", 4: "num", 9: "0%", 10: "0.00%", 11: "0.00E+00", 14: "date", 15: "d-mmm-yy", 16: "d-mmm", 17: "mmm-yy", 18: "h:mm AM/PM", 19: "h:mm:ss AM/PM", 20: "h:mm", 21: "h:mm:ss", 22: "datetime", 37: "#,##0;(#,##0)", 38: "#,##0;(#,##0)", 39: "#,##0.00;(#,##0.00)", 40: "#,##0.00;(#,##0.00)", 41: "#,##0", 42: '"$"#,##0', 43: "#,##0.00", 44: "cur", 45: "mm:ss", 46: "[h]:mm:ss", 47: "mm:ss", 48: "0.0E+0", 49: "text" };
const on = n => !!n && !["0", "false", "none"].includes(n.attrs.val ?? "1");
const hex = rgb => (/^[0-9a-f]{6,8}$/i.test(rgb ?? "") ? `#${rgb.slice(-6).toLowerCase()}` : "");

// THE LOOKS of a workbook: the n-th → ours (`sheet-grid`: b, i, u, s, al, n, bg, co).
export function looksOf(styles, theme) {
  const scheme = theme?.at("themeElements", "clrScheme")?.kids.filter(k => k.name).map(k => hex(k.at("srgbClr")?.attrs.val ?? k.at("sysClr")?.attrs.lastClr)) ?? [];
  // (Its theme's colours are numbered light first, and told lighter or darker by a tint.)
  const colour = c => {
    if (!c) return "";
    const from = c.attrs.rgb ? hex(c.attrs.rgb) : c.attrs.theme ? scheme[[1, 0, 3, 2][c.attrs.theme] ?? Number(c.attrs.theme)] ?? "" : "";
    const tint = Number(c.attrs.tint ?? 0);
    return from && tint ? `#${[1, 3, 5].map(i => ((v = parseInt(from.slice(i, i + 2), 16)) => Math.round(tint < 0 ? v * (1 + tint) : v + (255 - v) * tint))()).map(v => v.toString(16).padStart(2, "0")).join("")}` : from;
  };
  const codes = new Map((styles?.at("numFmts")?.all("numFmt") ?? []).map(({ attrs: a }) => [a.numFmtId, a.formatCode]));
  const fonts = (styles?.at("fonts")?.all("font") ?? []).map(f => ({ b: on(f.at("b")), i: on(f.at("i")), u: on(f.at("u")), s: on(f.at("strike")), co: ((c = colour(f.at("color"))) => (/^#(000000|ffffff)?$/.test(c) ? "" : c))() }));
  const fills = (styles?.at("fills")?.all("fill") ?? []).map(f => ((p = f.at("patternFill")) => (p?.attrs.patternType === "solid" ? colour(p.at("fgColor")) : ""))());
  return (styles?.at("cellXfs")?.all("xf") ?? []).map(x => {
    const id = x.attrs.numFmtId ?? "0";
    const code = codes.get(id) ?? BUILT[id] ?? "";
    const al = x.at("alignment")?.attrs.horizontal;
    const look = { ...fonts[x.attrs.fontId], bg: fills[x.attrs.fillId] ?? "", al: ["left", "center", "right"].includes(al) ? al : "", n: /^General$/i.test(code) ? "" : code === "@" ? "text" : code.slice(0, 120) };
    if (look.bg === "#ffffff") look.bg = "";
    return Object.fromEntries(Object.entries(look).flatMap(([k, v]) => (v ? [[k, v === true ? 1 : v]] : [])));
  });
}

export async function start(ctx) {
  const [B, F, C] = await Promise.all(["sheet-book", "sheet-format", "sheet-calc"].map(n => ctx.require(n)));
  const two = n => String(n).padStart(2, "0");
  // A day as a workbook counts it → as it is typed here.
  function day(v, n) {
    const p = F.partsOf(v);
    const clock = `${two(p.h)}:${two(p.mi)}${p.s ? `:${two(p.s)}` : ""}`;
    if (v < 1 && v >= 0 && !/[yd]/i.test(n.replace(/"[^"]*"/g, "")) && !/^date/.test(n)) return clock;
    return v < 1 ? null : `${p.y}-${two(p.mo)}-${two(p.d)}${Number.isInteger(v) ? "" : ` ${clock}`}`;
  }
  const literal = v => (typeof v === "string" ? F.asText(v.slice(0, MOST_LETTERS)) : typeof v === "boolean" ? String(v).toUpperCase() : String(v));

  async function office(z, root, { xml, count, leftOut, no }) {
    const book = await z.read(root);
    const rels = await z.relations(root);
    const of = type => [...rels.values()].find(r => r.type === type)?.to;
    const strings = ((await z.read(of("sharedStrings") ?? "")) ?? xml("<a/>")).all("si").map(textOf);
    const looks = looksOf(await z.read(of("styles") ?? ""), await z.read(of("theme") ?? ""));
    const since = /^(1|true)$/.test(book.at("workbookPr")?.attrs.date1904 ?? "") ? 1462 : 0;
    const listed = (book.at("sheets")?.all("sheet") ?? []).map(s => ({ name: s.attrs.name ?? "Sheet", ...rels.get(s.attrs["r:id"] ?? s.attrs["relationships:id"]) })).filter(s => s.type === "worksheet");
    if (!listed.length) throw no("There is no sheet in this workbook.");
    // ITS SHEETS, named first: a formula may name any of them.
    const cells = {};
    listed.forEach((s, i) => {
      s.id = i ? B.newId("s") : "main";
      cells[`t:${s.id}`] = JSON.stringify({ name: s.name, at: i });
    });
    const names = new Map((book.at("definedNames")?.all("definedName") ?? []).filter(n => !n.attrs.localSheetId && !/^_xlnm/.test(n.attrs.name)).map(n => [n.attrs.name.toLowerCase(), n.text]));
    const empty = B.bookOf(cells);
    const given = { strings, looks, since, names, shared: null };
    const all = { n: 0, cut: 0, merged: 0, past: 0, rules: 0 };
    const left = []; // formulas: { key, was: the result beside it, array }
    for (const s of listed) {
      const page = await z.read(s.to);
      sheetOf(page, empty.tab(s.id), { ...given, shared: new Map() }, cells, left, all);
      if (all.n > MOST_CELLS) throw no(`This workbook has more than ${MOST_CELLS.toLocaleString("en-US")} filled cells, too many to open here.`);
      all.merged += page.at("mergeCells")?.all("mergeCell").length ?? 0;
      all.rules += page.all("conditionalFormatting").length;
    }
    const kept = settle(cells, left);
    return {
      cells: Object.entries(cells),
      size: `${listed.length > 1 ? `${count(listed.length, "sheet")}, ` : ""}${count(all.n, "filled cell")}`,
      told: [
        ...leftOut([[z.many(/^xl\/charts\/chart\d*\.xml$/), "chart"], [z.many(/^xl\/media\//), "picture"], [z.many(/^xl\/(threadedC|c)omments[^/]*\/?[^/]*\.xml$/), "sheet’s comments", "sheets’ comments"], [z.many(/^xl\/pivotTables\//), "pivot table"], [z.many(/vbaProject\.bin$/), "set of macros", "sets of macros"], [all.rules, "rule for colouring cells", "rules for colouring cells"]]),
        ...(all.merged ? [`${count(all.merged, "merged cell")} ${all.merged === 1 ? "is" : "are"} apart again: what was in ${all.merged === 1 ? "it" : "them"} stands in the first.`] : []),
        ...(kept ? [`${count(kept, "formula")} ${kept === 1 ? "uses" : "use"} something Sheets doesn’t have: ${kept === 1 ? "its result is" : "their results are"} kept in ${kept === 1 ? "its" : "their"} place.`] : []),
        ...(all.cut ? [`${count(all.cut, "cell")} held more than ${MOST_LETTERS.toLocaleString("en-US")} letters: the rest is cut off.`] : []),
        ...(all.past ? [`${count(all.past, "cell")} past row ${B.ROWS.toLocaleString("en-US")} or column ${B.colName(B.COLS - 1)} ${all.past === 1 ? "is" : "are"} left out.`] : []),
      ],
    };
  }
  // (How it is said aloud, in East Asian files, is not a part of it.)
  const textOf = n => n.kids.map(k => (k.name === "t" ? k.text : k.name === "r" ? k.at("t")?.text ?? "" : "")).join("");

  function sheetOf(page, t, given, cells, left, all) {
    let r = -1;
    for (const row of page.at("sheetData")?.all("row") ?? []) {
      r = row.attrs.r ? Number(row.attrs.r) - 1 : r + 1;
      let c = -1;
      for (const x of row.all("c")) {
        const at = x.attrs.r ? /^([A-Z]+)/.exec(x.attrs.r) : null;
        c = at ? B.colIndex(at[1]) : c + 1;
        const got = cellOf(x, r, c, given);
        if (!got) continue;
        if (r >= B.ROWS || c >= B.COLS) {
          if (got.raw) all.past++;
          continue;
        }
        const key = t.key("c", r, c);
        if (got.raw) {
          all.n++;
          if (got.cut) all.cut++;
          cells[key] = got.raw[0] === "=" ? t.kept(got.raw) : got.raw;
          if (got.raw[0] === "=") left.push({ key, was: got.was, array: got.array });
        }
        if (Object.keys(got.look).length) cells[t.key("f", r, c)] = JSON.stringify(got.look);
      }
    }
    for (const { attrs: a } of page.at("cols")?.all("col") ?? []) {
      const px = Math.round(Number(a.width) * 7 + 5);
      if (!(px > 0) || a.hidden === "1" || Math.abs(px - 100) < 8) continue;
      for (let c = Number(a.min) - 1; c < Math.min(Number(a.max), B.COLS, 200); c++) cells[t.key("w", null, c)] = String(Math.min(800, Math.max(24, px)));
    }
  }
  // ONE CELL: what it is to hold (`raw`), how it looks, and for a formula the result beside it.
  function cellOf(x, r, c, { strings, looks, since, names, shared }) {
    const look = { ...looks[x.attrs.s] };
    const v = x.at("v")?.text;
    const type = x.attrs.t ?? "n";
    let was = null;
    if (type === "s") was = strings[Number(v)] ?? "";
    else if (type === "inlineStr") was = x.at("is") ? textOf(x.at("is")) : "";
    else if (type === "b") was = v === "1";
    else if (type === "str" || type === "e" || type === "d") was = v ?? "";
    else if (v != null && v !== "") was = Number(v);
    if (typeof was === "number" && !Number.isFinite(was)) was = null;
    const dated = typeof was === "number" && look.n && F.isDate(look.n);
    if (dated) was += since;
    const f = x.at("f");
    const src = f && formulaOf(f, r, c, shared, names);
    if (src) return { raw: `=${src}`, look, was: type === "e" ? { e: was } : was, array: f.attrs.t === "array" };
    if (was === null || was === "") return look.bg ? { raw: "", look } : null;
    if (type === "e") return { raw: was === "#N/A" ? "=NA()" : F.asText(was), look };
    const typed = dated ? day(was, look.n) : null;
    if (type === "d") return { raw: was.replace("T", " ").replace(/ 00:00:00(\.0+)?$|\.\d+$/, ""), look };
    return { raw: typed ?? literal(was), look, cut: typeof was === "string" && was.length > MOST_LETTERS };
  }
  function formulaOf(f, r, c, shared, names) {
    let src = f.text.trim();
    if (f.attrs.t === "shared") {
      const id = f.attrs.si;
      if (src) shared.set(id, { src, r, c });
      else if (shared.has(id)) src = ((m = shared.get(id)) => B.moved(m.src, r - m.r, c - m.c))();
    }
    // (A name given to cells stands for them.)
    if (names.size) src = src.replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'|[A-Za-z_\\][\w.]*(?![\w.(!])/g, w => (/^["']/.test(w) ? w : names.get(w.toLowerCase()) ?? w));
    return src.replace(/_xlfn\.(_xlws\.)?/gi, "").slice(0, 8000);
  }
  // FORMULAS THAT DON'T COME OUT HERE as they did there are their results: those this can't read, and those that fail where
  // Excel's did not. → how many.
  function settle(cells, left) {
    let n = 0;
    const give = x => {
      if (x.was == null || (typeof x.was === "object")) return;
      cells[x.key] = literal(x.was);
      n++;
    };
    const own = left.filter(x => C.parses(cells[x.key]) || (give(x), false));
    const book = B.bookOf(cells);
    const calc = C.of(book);
    const until = performance.now() + 4000;
    for (const x of own) {
      if (x.was == null || typeof x.was === "object") continue;
      if (performance.now() > until) break; // (the rest are parsed, and worked out when looked at)
      const t = book.tab(/^(s\w+)!/.exec(x.key)?.[1] ?? "main");
      const at = t.placeOf(x.key);
      const v = calc.value(t, at.r, at.c);
      const same = typeof v === "number" && typeof x.was === "number" ? Math.abs(v - x.was) <= 1e-6 * Math.max(1, Math.abs(x.was)) : v === x.was;
      if (C.isErr(v) || (x.array && !same)) give(x);
    }
    return n;
  }

  // ── CSV ── `,` `;` a tab or `|` between, whichever its first lines use the most evenly.
  function plain(text, ext, { count, no }) {
    const by = ext === "tsv" ? "\t" : between(text);
    const rows = F.rowsOf(text, by);
    while (rows.length && rows.at(-1).every(x => x === "")) rows.pop();
    const cells = [];
    let past = 0;
    rows.forEach((row, r) => row.forEach((x, c) => {
      if (x === "") return;
      if (r >= B.ROWS || c >= B.COLS) return void past++;
      cells.push([`c:${B.nameOf(r, c)}`, typed(x.slice(0, MOST_LETTERS), by)]);
    }));
    if (cells.length > MOST_CELLS) throw no(`This file has ${count(cells.length, "filled cell")}. Up to ${MOST_CELLS.toLocaleString("en-US")} can be opened here.`);
    return { cells, size: `${count(rows.length, "row")}, ${count(Math.max(0, ...rows.slice(0, 1000).map(x => x.length)), "column")}`, told: past ? [`${count(past, "cell")} past row ${B.ROWS.toLocaleString("en-US")} or column ${B.colName(B.COLS - 1)} left out.`] : [] };
  }
  function between(text) {
    const head = text.slice(0, 20_000);
    const even = by => ((ns = F.rowsOf(head, by).slice(0, 20).map(x => x.length)) => (ns[0] > 1 ? ns.filter(n => n === ns[0]).length * 100 + ns[0] : 0))();
    return [",", ";", "\t", "|"].reduce((a, b) => (even(b) > even(a) ? b : a));
  }
  // (`0123` and a number of 16 digits are names of things, not numbers; where `;` parts the cells, `1.234,5` is a number.)
  function typed(x, by) {
    if (/^[-+]?0\d/.test(x) || /^\d{16,}$/.test(x)) return `'${x}`;
    if (by === ";" && /^-?(\d{1,3}(\.\d{3})+|\d+),\d+$/.test(x)) return x.replace(/\./g, "").replace(",", ".");
    if (x[0] === "=") return C.parses(x) ? x : F.asText(x);
    // (`'-3 apples`, `'=x`: marked as words by what wrote the file, this app too.)
    return x[0] === "'" && !/^'[=+\-@]/.test(x) ? `'${x}` : x;
  }
  return { office, plain };
}
