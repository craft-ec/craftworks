// SHEET CALC, a service, pure: what a spreadsheet's cells COME TO. A formula is parsed once (by its text), worked out when
// asked for and remembered until the sheet changes: what nobody looks at costs nothing. Its functions are in `sheet-functions`.
// A value is a number, text, TRUE or FALSE, null (an empty cell), an ERROR (`{ e: "#DIV/0!" }`), or, inside a formula, a
// BLOCK of them (`{ h, w, at(i, j) }`: a range, or what comes of one).
//
//   const calc = (await ctx.require("sheet-calc")).of(book)     // a book: `sheet-book`
//   calc.value(tab, r, c)    calc.format(tab, r, c)             // its number format: its own, or what its formula gives
//   calc.shown(tab, r, c)    calc.parses("=SUM(A1)")            // a formula this can read, with functions it has
const err = e => Object.freeze({ e });
export const ERR = { DIV: err("#DIV/0!"), VALUE: err("#VALUE!"), REF: err("#REF!"), NAME: err("#NAME?"), NA: err("#N/A"), NUM: err("#NUM!"), BAD: err("#ERROR!"), CYCLE: err("#CYCLE!") };
export const isErr = v => v !== null && typeof v === "object" && typeof v.e === "string";
export const isBlock = v => v !== null && typeof v === "object" && typeof v.at === "function";
export const blockOf = rows => ({ h: rows.length, w: rows[0]?.length ?? 0, at: (i, j) => rows[i]?.[j] ?? null });
const raise = e => {
  throw e;
};

// ── READ ── a formula (as it is kept) → its tree; anything it cannot read throws ERR.BAD.
function parser(B) {
  const TOKEN = new RegExp(String.raw`\s*(?:("(?:[^"]|"")*")|(#(?:DIV\/0!|VALUE!|REF!|NAME\?|N\/A|NUM!|NULL!))|${B.REF}|(\d+\.?\d*(?:[eE][-+]?\d+)?|\.\d+(?:[eE][-+]?\d+)?)|([A-Za-z_][\w.]*)|(<>|<=|>=|[-+*/^&=<>(),%]))`, "y");
  function tokens(src) {
    const out = [];
    TOKEN.lastIndex = 0;
    const end = src.trimEnd().length;
    while (TOKEN.lastIndex < end) {
      const m = TOKEN.exec(src);
      if (!m) raise(ERR.BAD);
      const ref = m.slice(3, 3 + B.REF_GROUPS);
      const [num, name, op] = m.slice(3 + B.REF_GROUPS);
      if (m[1]) out.push({ k: "v", v: m[1].slice(1, -1).replace(/""/g, '"') });
      else if (m[2]) out.push({ k: "v", v: err(m[2]) });
      else if (num) out.push({ k: "v", v: Number(num) });
      else if (name) out.push({ k: "name", name: name.toUpperCase().replace(/^_XLFN\.(_XLWS\.)?/, "") });
      else if (op) out.push({ k: op });
      else out.push({ k: "ref", ref: B.refOf(ref) });
    }
    return out;
  }
  const LEVELS = [["=", "<>", "<", ">", "<=", ">="], ["&"], ["+", "-"], ["*", "/"], ["^"]];
  return src => {
    const ts = tokens(src);
    let i = 0;
    const take = k => ts[i]?.k === k && !!++i;
    function atom() {
      const t = ts[i++];
      if (!t) raise(ERR.BAD);
      if (t.k === "v") return t;
      if (t.k === "ref") return t;
      if (t.k === "-" || t.k === "+") return { k: "neg", sign: t.k === "-" ? -1 : 1, a: signed() };
      if (t.k === "(") {
        const e = level(0);
        return take(")") ? e : raise(ERR.BAD);
      }
      if (t.k !== "name") raise(ERR.BAD);
      if (!take("(")) return t.name === "TRUE" || t.name === "FALSE" ? { k: "v", v: t.name === "TRUE" } : { k: "v", v: ERR.NAME, unknown: true };
      const args = [];
      if (!take(")")) {
        // (An argument left out, `IF(A1,,2)`, is an empty one.)
        do args.push(ts[i]?.k === "," || ts[i]?.k === ")" ? { k: "v", v: null } : level(0));
        while (take(","));
        if (!take(")")) raise(ERR.BAD);
      }
      return { k: "f", name: t.name, args };
    }
    // (A sign holds closer than a power: -2^2 is 4, as in every spreadsheet.)
    function signed() {
      let a = atom();
      while (take("%")) a = { k: "pct", a };
      return a;
    }
    function level(n) {
      if (n === LEVELS.length) return signed();
      let a = level(n + 1);
      for (;;) {
        const op = ts[i]?.k;
        if (!LEVELS[n].includes(op)) return a;
        i++;
        a = { k: "op", op, a, b: level(n + 1) };
      }
    }
    const tree = level(0);
    return i === ts.length ? tree : raise(ERR.BAD);
  };
}

// ── WHAT A VALUE IS WHERE A NUMBER, OR TEXT, IS WANTED ──
export function kinds(F) {
  const one = v => (isBlock(v) ? (v.h === 1 && v.w === 1 ? v.at(0, 0) : raise(ERR.VALUE)) : v);
  const solid = v => ((v = one(v)), isErr(v) ? raise(v) : v);
  const num = v => {
    v = solid(v);
    if (typeof v === "number") return v;
    if (v == null || v === "") return v == null ? 0 : raise(ERR.VALUE);
    if (typeof v === "boolean") return v ? 1 : 0;
    const n = F.input(v).v;
    return typeof n === "number" ? n : raise(ERR.VALUE);
  };
  const str = v => ((v = solid(v)), v == null ? "" : typeof v === "number" ? F.plain(v) : typeof v === "boolean" ? (v ? "TRUE" : "FALSE") : v);
  const bool = v => ((v = solid(v)), typeof v === "string" ? (/^true$/i.test(v) ? true : /^false$/i.test(v) ? false : raise(ERR.VALUE)) : !!v);
  // (Numbers before words before TRUE and FALSE; words without regard to capitals; an empty cell like what it meets.)
  const rank = v => ({ number: 0, string: 1, boolean: 2 })[typeof v];
  const compare = (a, b) => {
    const like = (x, y) => x ?? (typeof y === "string" ? "" : typeof y === "boolean" ? false : 0);
    [a, b] = [like(solid(a), solid(b)), like(solid(b), solid(a))];
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    if (typeof a === "string") ((a = a.toLowerCase()), (b = b.toLowerCase()));
    // (0.1 + 0.2 is 0.3 here too: 15 digits count.)
    if (typeof a === "number" && a !== b && a.toPrecision(15) === b.toPrecision(15)) return 0;
    return a < b ? -1 : a > b ? 1 : 0;
  };
  return { one, solid, num, str, bool, compare };
}

export const start = async ctx => {
  const [B, F, functions] = await Promise.all([ctx.require("sheet-book"), ctx.require("sheet-format"), ctx.require("sheet-functions")]);
  const K = kinds(F);
  const { solid, num, str, compare } = K;
  const FN = functions.of({ F, K, ERR, isErr, isBlock, blockOf });
  const parse = parser(B);
  const trees = new Map(); // a formula's text → its tree, or the error it is
  const treeOf = src => {
    if (trees.size > 20_000) trees.clear();
    let t = trees.get(src);
    if (!t) {
      try {
        t = parse(src);
      } catch (e) {
        t = isErr(e) ? { k: "v", v: e, unknown: true } : raise(e);
      }
      trees.set(src, t);
    }
    return t;
  };
  const OPS = {
    "+": (a, b) => num(a) + num(b),
    "-": (a, b) => num(a) - num(b),
    "*": (a, b) => num(a) * num(b),
    "/": (a, b) => num(a) / (num(b) || raise(ERR.DIV)),
    "^": (a, b) => num(a) ** num(b),
    "&": (a, b) => str(a) + str(b),
    "=": (a, b) => compare(a, b) === 0,
    "<>": (a, b) => compare(a, b) !== 0,
    "<": (a, b) => compare(a, b) < 0,
    ">": (a, b) => compare(a, b) > 0,
    "<=": (a, b) => compare(a, b) <= 0,
    ">=": (a, b) => compare(a, b) >= 0,
  };
  const safe = f => {
    try {
      const v = f();
      return typeof v === "number" && !Number.isFinite(v) ? ERR.NUM : v;
    } catch (e) {
      return isErr(e) ? e : raise(e);
    }
  };
  // ONE BY ONE over blocks: `A1:A9*2`, `A1:A9=B1:B9` are blocks again.
  const spread = (f, ...xs) => {
    const blocks = xs.filter(isBlock);
    if (!blocks.length) return f(...xs);
    const [h, w] = [Math.max(...blocks.map(b => b.h)), Math.max(...blocks.map(b => b.w))];
    if (h * w > 200_000) raise(ERR.NUM);
    const pick = (x, i, j) => (isBlock(x) ? x.at(x.h === 1 ? 0 : i, x.w === 1 ? 0 : j) : x);
    return blockOf(Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => safe(() => f(...xs.map(x => pick(x, i, j)))))));
  };
  const refsIn = (t, out = []) => (t.k === "ref" ? out.push(t.ref) : t.k === "f" ? t.args.forEach(a => refsIn(a, out)) : (t.a && refsIn(t.a, out), t.b && refsIn(t.b, out)), out);

  const DATED = { TODAY: "date", DATE: "date", EDATE: "date", EOMONTH: "date", WORKDAY: "date", DATEVALUE: "date", NOW: "datetime", TIME: "time", TIMEVALUE: "time", PMT: "cur", PV: "cur", FV: "cur", NPV: "cur" };
  const ALIKE = /^(SUM|AVERAGE|MIN|MAX|MEDIAN|LARGE|SMALL|ROUND|ROUNDUP|ROUNDDOWN|ABS|SUMIFS?|AVERAGEIFS?|MAXIFS|MINIFS|IF|IFERROR|IFNA|INDEX)$/;
  const LAST = /^(SUMIF|AVERAGEIF|IF)$/; // (what they give is their last argument's)
  // ITS FORMAT: chosen for it; else what was typed (`5%`), else its formula's: a sum of money is money, a day plus 7 a day.
  function formatsOf({ treeOf, raw, spot, id }) {
    const formats = new Map();
    function format(t, r, c) {
      const own = t.look(r, c).n;
      if (own) return own;
      const k = id(t, r, c);
      if (formats.has(k)) return formats.get(k);
      const src = raw(t, r, c);
      if (src === "") return "";
      formats.set(k, "");
      const n = src[0] === "=" ? of_(treeOf(src.slice(1)), t) : F.input(src).n ?? "";
      return formats.set(k, n).get(k);
    }
    function of_(x, t, deep = 0) {
      if (deep > 20) return "";
      if (x.k === "ref") {
        try {
          const s = spot(t, x.ref);
          return format(s.on, s.r0, s.c0);
        } catch {
          return "";
        }
      }
      if (x.k === "neg") return of_(x.a, t, deep + 1);
      if (x.k === "f") return DATED[x.name] ?? (ALIKE.test(x.name) && x.args.length ? of_(x.args[LAST.test(x.name) ? x.args.length - 1 : 0], t, deep + 1) : "");
      if (x.k !== "op" || !"+-*/".includes(x.op)) return "";
      const [a, b] = [of_(x.a, t, deep + 1), of_(x.b, t, deep + 1)];
      if (F.isDate(a) || F.isDate(b)) return F.isDate(a) && F.isDate(b) ? "" : "+-".includes(x.op) ? (F.isDate(a) ? a : b) : "";
      if ("+-".includes(x.op)) return a || b;
      return [a, b].find(n => n && n !== "pct") ?? (x.op === "*" && a === "pct" && b === "pct" ? "pct" : "");
    }
    return format;
  }

  function of(book) {
    const known = new Map(); // `sheet|place` → its value; while it is worked out: ERR.CYCLE
    const id = (t, r, c) => `${t.id}|${r * B.COLS + c}`;
    const spot = (tab, ref) => {
      const on = ref.sheet ? (ref.sheet[0] === "{" ? book.tab(ref.sheet.slice(1, -1)) : book.named(ref.sheet)) : tab;
      const s = on && B.spanOf(on, ref);
      return s ? { on, ...s } : raise(ERR.REF);
    };
    // A range, no further than what is filled: a whole column is as long as what stands in it.
    const range = ({ on, r0, r1, c0, c1 }) => {
      const h = Math.max(1, Math.min(r1 - r0 + 1, on.used.r - r0));
      const w = Math.max(1, Math.min(c1 - c0 + 1, on.used.c - c0));
      return { h, w, tall: r1 - r0 + 1, wide: c1 - c0 + 1, r0, c0, at: (i, j) => (r0 + i > r1 || c0 + j > c1 ? null : value(on, r0 + i, c0 + j)), cell: (i, j) => value(on, r0 + i, c0 + j) };
    };
    function work(t, at) {
      if (t.k === "v") return isErr(t.v) ? raise(t.v) : t.v;
      if (t.k === "ref") {
        const s = spot(at.tab, t.ref);
        return s.r0 === s.r1 && s.c0 === s.c1 ? solid(value(s.on, s.r0, s.c0)) : range(s);
      }
      if (t.k === "neg") return spread(a => t.sign * num(a), work(t.a, at));
      if (t.k === "pct") return spread(a => num(a) / 100, work(t.a, at));
      if (t.k === "op") return spread(OPS[t.op], work(t.a, at), work(t.b, at));
      const f = FN[t.name];
      if (!f) raise(ERR.NAME);
      if (t.args.length < (f.least ?? 0) || t.args.length > (f.most ?? 255)) raise(ERR.NA);
      // (Given as they are, not worked out yet: IF takes one way only, IFERROR looks at what went wrong, ROW at where.)
      if (f.lazy) return f.lazy(t.args.map(a => () => work(a, at)), { ...at, spot: i => (t.args[i]?.k === "ref" ? spot(at.tab, t.args[i].ref) : raise(ERR.VALUE)) });
      // (A single cell given to a function is a block of one: SUM passes over the words in it, as in any range.)
      const vs = t.args.map(a => (a.k === "ref" ? range(spot(at.tab, a.ref)) : work(a, at)));
      return f.each ? spread(f.each, ...vs) : f.run(...vs);
    }
    const raw = (t, r, c) => t.raw(r, c);
    function value(t, r, c) {
      const k = id(t, r, c);
      if (known.has(k)) return known.get(k);
      const src = raw(t, r, c);
      if (src === "") return null;
      if (src[0] !== "=") return known.set(k, F.input(src).v).get(k);
      ready(t, r, c, k);
      if (known.has(k)) return known.get(k);
      known.set(k, ERR.CYCLE);
      const v = safe(() => {
        const x = work(treeOf(src.slice(1)), { tab: t, r, c });
        return isBlock(x) ? x.at(0, 0) : x;
      });
      return known.set(k, v ?? 0).get(k);
    }
    // WHAT IT NEEDS, FIRST, and what those need, without one call inside another: a balance carried down ten thousand
    // rows is ten thousand deep. (A cell met again on its way is left: working it out finds the circle.)
    let readying = false;
    function ready(t, r, c, k) {
      if (readying) return;
      readying = true;
      const met = new Set([k]);
      const way = [{ t, r, c, k, next: needs(t, r, c) }];
      try {
        while (way.length) {
          const top = way.at(-1);
          const n = top.next.next();
          if (n.done) {
            way.pop();
            if (way.length) value(top.t, top.r, top.c);
          } else if (!met.has(n.value.k) && !known.has(n.value.k)) (met.add(n.value.k), way.push({ ...n.value, next: needs(n.value.t, n.value.r, n.value.c) }));
        }
      } finally {
        readying = false;
      }
    }
    function* needs(t, r, c) {
      for (const ref of refsIn(treeOf(raw(t, r, c).slice(1)))) {
        let s;
        try {
          s = spot(t, ref);
        } catch {
          continue;
        }
        const [h, w] = [Math.min(s.r1, s.on.used.r - 1), Math.min(s.c1, s.on.used.c - 1)];
        for (let i = s.r0; i <= h; i++) for (let j = s.c0; j <= w; j++) if (raw(s.on, i, j)[0] === "=") yield { t: s.on, r: i, c: j, k: id(s.on, i, j) };
      }
    }

    const format = formatsOf({ treeOf, raw, spot, id });
    return { value: (t, r, c) => value(t, r, c), format, shown: (t, r, c) => F.shown(value(t, r, c), format(t, r, c)) };
  }
  const known = x => x.k !== "f" ? !x.unknown && (!x.a || known(x.a)) && (!x.b || known(x.b)) : !!FN[x.name] && x.args.every(known);
  return { of, ERR, isErr, parses: src => known(treeOf(src.replace(/^=/, ""))), names: Object.keys(FN).sort() };
};
