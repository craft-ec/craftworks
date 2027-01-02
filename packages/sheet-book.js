// SHEET BOOK, pure: what a spreadsheet's keys (`codoc`'s cells, each the last write winning) SAY: its sheets, each one's
// rows and columns in order, and what stands in each cell. A ROW HAS A LASTING NAME: the one it was born with. Row 5 is
// `5` for good, also once it is shown as row 6; a row put in later is `{r…}`, a column `{k…}`. So putting a row in, or
// taking one out, is ONE key, whoever else is writing in the sheet then, and no cell below it is written again.
//
//   c:A5  c:{kab12}5     what a cell holds        f:A5  f:A  f:5   how a cell, a column, a row looks (JSON)
//   w:A                  a column's width, px
//   r:{its name}         a row put in: its PLACE `12.g4` (after row 12, and among those put in there by what follows);
//   k:{its name}         a column. Taken out: `-` and its place (one born there: `-`)
//   t:main  t:s…         a sheet: JSON { name, at, gone }; `main` is the first, there without it. Every other sheet's keys
//                        start with its name: s…!c:A5
//
// A FORMULA is KEPT by these names (`kept`) and SHOWN by the ones on the screen (`seen`): after a row goes in above it,
// `=A5` is kept as it was and reads `=A6`. A `$` stays where it was typed: it counts when a formula is copied (`moved`).
//
//   const book = bookOf(cells)   book.tabs → [{ id, name }]   const t = book.tab(id)
//   t.key("c", r, c)   t.raw(r, c)   t.rows / t.cols: idAt(i) indexOf(id) …   t.used → { r, c }   t.filled() → [{ r, c, raw }]
export const ROWS = 100_000;
export const COLS = 702; // (A to ZZ)

export function colName(c) {
  let s = "";
  for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
export const colIndex = s => [...s.toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
export const nameOf = (r, c) => `${colName(c)}${r + 1}`;
export function parseRef(s) {
  const m = /^\$?([A-Z]{1,3})\$?([1-9][0-9]*)$/.exec(String(s).toUpperCase());
  if (!m) return null;
  const at = { r: Number(m[2]) - 1, c: colIndex(m[1]) };
  return at.c < COLS && at.r < ROWS ? at : null;
}

// ── A PLACE between two ── (`[n, f]`: after the one born as the n-th; `f` orders those put in there, as text, so there is
// always room for one more). Its end is by chance: two people putting one in at the same spot at once get two places.
const DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz";
function among(a, b) {
  let out = "";
  let open = b == null;
  for (let i = 0; ; i++) {
    const x = i < a.length ? DIGITS.indexOf(a[i]) : 0;
    const y = open ? 36 : DIGITS.indexOf(b[i] ?? "0");
    if (y - x > 1) return out + DIGITS[x + 1 + Math.floor((y - x - 1) / 2)] + DIGITS[1 + Math.floor(Math.random() * 35)];
    out += DIGITS[x];
    if (y > x) open = true;
  }
}
const before = (a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0);
function places(a, b, n) {
  if (n < 1) return [];
  const m = a[0] === b[0] ? [a[0], among(a[1], b[1])] : [a[0], among(a[1], null)];
  const left = Math.floor((n - 1) / 2);
  return [...places(a, m, left), m, ...places(m, b, n - 1 - left)];
}

// ONE WAY of a sheet, its rows or its columns: `said`: name → its value (above); `born(name)` its number if it was born
// there (1, 2, …), `named(n)` back. Kept as RUNS: those born side by side as one.
function axis(said, limit, born, named) {
  const at = new Map(); // put in: name → [place, gone]
  const marks = [];
  for (const [id, v] of said) {
    const gone = v.startsWith("-");
    const n = born(id);
    if (n) gone && marks.push({ place: [n, ""] });
    else {
      const m = /^-?(\d+)\.([0-9a-z]+)$/.exec(v);
      if (!m) continue;
      const place = [Number(m[1]), m[2]];
      at.set(id, [place, gone]);
      if (!gone) marks.push({ place, id });
    }
  }
  marks.sort((a, b) => before(a.place, b.place) || (a.id < b.id ? -1 : 1));
  const runs = []; // { i: where it begins on the screen, n: the first one's number, count } or { i, id, place }
  let [i, next] = [0, 1];
  const upTo = n => n > next && (runs.push({ i, n: next, count: n - next }), (i += n - next), (next = n));
  for (const m of marks) {
    if (m.id) (upTo(m.place[0] + 1), runs.push({ i: i++, id: m.id, place: m.place }));
    else (upTo(m.place[0]), (next = m.place[0] + 1));
  }
  runs.push({ i, n: next, count: Infinity });
  const last = ok => {
    let [lo, hi] = [0, runs.length];
    while (lo < hi) ok(runs[(lo + hi) >> 1]) ? (lo = ((lo + hi) >> 1) + 1) : (hi = (lo + hi) >> 1);
    return runs[lo - 1];
  };
  const placeOf = id => (born(id) ? [born(id), ""] : at.get(id)?.[0] ?? null);
  // Where the first one at a place, or after it, stands now.
  const from = place => {
    const r = last(x => before(x.place ?? [x.n, ""], place) <= 0);
    if (!r) return 0;
    if (r.id) return r.i + (before(r.place, place) ? 1 : 0);
    return r.i + Math.min(place[0] - r.n + (place[1] ? 1 : 0), r.count);
  };
  const idAt = i => {
    const r = last(x => x.i <= i);
    return r.id ?? named(r.n + i - r.i);
  };
  const same = !marks.length;
  const indexOf = id => {
    const place = placeOf(id);
    if (!place) return -1;
    const i = same ? place[0] - 1 : from(place);
    return i < limit && idAt(i) === id ? i : -1;
  };
  return {
    same, // as it was born: every name is what is shown
    idAt,
    indexOf,
    // A span between two of them, either gone now: what is left of it, or null.
    span(a, b) {
      let [p, q] = [placeOf(a), placeOf(b)];
      if (!p || !q) return null;
      if (before(p, q) > 0) [p, q] = [q, p];
      const to = from(q);
      const ends = placeOf(idAt(to));
      const s = [from(p), ends && !before(ends, q) ? to : to - 1];
      return s[0] <= s[1] && s[0] < limit ? [s[0], Math.min(s[1], limit - 1)] : null;
    },
    // PUT IN before the i-th: `n` places, as their values. TAKEN OUT: the i-th's value.
    placesAt: (i, n) => places(i ? placeOf(idAt(i - 1)) : [0, ""], placeOf(idAt(i)), n).map(p => p.join(".")),
    goneAt: i => ((id, v) => [id, `-${v ? v[0].join(".") : ""}`])(idAt(i), at.get(idAt(i))),
  };
}
const ROW = { born: id => (/^\d+$/.test(id) ? Number(id) : 0), named: String };
const COL = { born: id => (/^[A-Z]+$/.test(id) ? colIndex(id) + 1 : 0), named: n => colName(n - 1) };
const bare = id => id.replace(/[{}]/g, "");
const braced = id => (/^[a-z]/.test(id) ? `{${id}}` : id);
export const newId = sort => sort + Array.from(crypto.getRandomValues(new Uint8Array(7)), b => DIGITS[b % 36]).join("");

// ── ITS REFERENCES ── in a formula's text, by either names: a cell, a range, whole columns or rows, each with its sheet.
const C = String.raw`[A-Za-z]{1,3}|\{k[a-z0-9]+\}`;
const R = String.raw`[1-9][0-9]*|\{r[a-z0-9]+\}`;
const SHEET = String.raw`'(?:[^']|'')+'|[A-Za-z_\u0080-\uffff][\w.\u0080-\uffff]*|\{(?:s[a-z0-9]+|main)\}`;
export const REF = String.raw`(?:(${SHEET})!)?(?:(\$?)(${C})(\$?)(${R})(?::(\$?)(${C})(\$?)(${R}))?|(\$?)(${C}):(\$?)(${C})|(\$?)(${R}):(\$?)(${R}))(?![\w.(!{])`;
export const REF_GROUPS = 17;
const REFS = new RegExp(String.raw`"(?:[^"]|"")*"|(?<![\w.}$!'])${REF}`, "g");
// A match of REF (its groups) as its ends: { sheet, c: [[$, name], …] or null, r: … }: one end for a cell, two for a range.
export function refOf([sheet, d1, c1, d2, r1, d3, c2, d4, r2, e1, c3, e2, c4, g1, r3, g2, r4]) {
  const two = (a, x, b, y) => (x == null ? null : y == null ? [[a, x]] : [[a, x], [b, y]]);
  return { sheet: sheet ?? null, c: two(d1, c1, d3, c2) ?? two(e1, c3, e2, c4), r: two(d2, r1, d4, r2) ?? two(g1, r3, g2, r4) };
}
const written = ({ sheet, c, r }) => {
  const end = i => `${c ? c[i].join("") : ""}${r ? r[i].join("") : ""}`;
  return `${sheet ? `${sheet}!` : ""}${end(0)}${(c ?? r).length > 1 ? `:${end(1)}` : ""}`;
};
const each = (src, f) => src.replace(REFS, (all, ...g) => (all[0] === '"' ? all : f(refOf(g), all)));
// (A name that could be read as something else goes in quotes, as every spreadsheet writes it.)
const quoted = name => (/^[A-Za-z_][\w.]*$/.test(name) && !/^[A-Za-z]{1,3}\d+$/.test(name) ? name : `'${name.replace(/'/g, "''")}'`);

// A FORMULA COPIED `dr` rows down and `dc` columns right (as shown): what has no `$` goes along.
export const moved = (src, dr, dc) =>
  each(src, ref => {
    const go = (ends, d, read, write, limit) => ends?.map(([fix, x]) => (fix ? [fix, x] : ((i => (i < 0 || i >= limit ? null : ["", write(i)]))(read(x) + d))));
    const c = go(ref.c, dc, colIndex, colName, COLS);
    const r = go(ref.r, dr, x => Number(x) - 1, i => String(i + 1), ROWS);
    return [...(c ?? []), ...(r ?? [])].includes(null) ? "#REF!" : written({ ...ref, c, r });
  });
// A REFERENCE being typed, its `$` in turn: A1, $A$1, A$1, $A1 (F4, as spreadsheets do).
export const fixed = text =>
  each(text, ref => {
    const turn = { "": "$$", $$: " $", " $": "$ ", "$ ": "" };
    const now = ref.c && ref.r ? `${ref.c[0][0] || " "}${ref.r[0][0] || " "}`.replace("  ", "") : (ref.c ?? ref.r)[0][0] ? "$ " : " $";
    const to = turn[now] || "  ";
    return written({ ...ref, c: ref.c?.map(([, x]) => [to[0].trim(), x]) ?? null, r: ref.r?.map(([, x]) => [to[1].trim(), x]) ?? null });
  });

const NAME = new RegExp(`^(${C})(${R})$`);
const KEY = /^(?:(s[a-z0-9]+)!)?([cfrkw]):(.+)$/;
const json = s => {
  try {
    return JSON.parse(s) ?? {};
  } catch {
    return {};
  }
};

export function bookOf(cells) {
  const sheets = new Map([["main", { id: "main", name: "Sheet 1", at: 0 }]]);
  const said = new Map(); // a sheet's name → { c, f, r, k, w }: each name → value
  const of = id => said.get(id) ?? said.set(id, { c: new Map(), f: new Map(), r: new Map(), k: new Map(), w: new Map() }).get(id);
  for (const [key, v] of Object.entries(cells)) {
    const m = KEY.exec(key);
    if (m) of(m[1] ?? "main")[m[2]].set(m[3], String(v));
    else if (/^t:(main|s[a-z0-9]+)$/.test(key)) {
      const { name, at, gone } = json(v);
      sheets.set(key.slice(2), { id: key.slice(2), name: String(name || "Sheet"), at: Number(at) || 0, gone: !!gone });
    }
  }
  // (Never none: the last one taken out by two people at once is there still.)
  const all = [...sheets.values()].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  const tabs = all.some(t => !t.gone) ? all.filter(t => !t.gone) : all.slice(0, 1);
  const open = new Map();
  const tab = id => open.get(id) ?? (tabs.some(t => t.id === id) ? open.set(id, tabOf(tabs.find(t => t.id === id))).get(id) : null);

  function tabOf({ id, name }) {
    const s = of(id);
    const rows = axis(s.r, ROWS, ROW.born, ROW.named);
    const cols = axis(s.k, COLS, COL.born, COL.named);
    const prefix = id === "main" ? "" : `${id}!`;
    const nameAt = (r, c) => (r == null ? cols.idAt(c) : c == null ? rows.idAt(r) : `${braced(cols.idAt(c))}${braced(rows.idAt(r))}`);
    let held = null; // where each filled cell stands now: r * COLS + c → what it holds
    const used = { r: 0, c: 0 }; // (how many rows and columns hold something)
    const standing = () => {
      if (held) return held;
      held = new Map();
      for (const [n, raw] of s.c) {
        const m = raw !== "" && NAME.exec(n);
        const [r, c] = m ? [rows.indexOf(bare(m[2])), cols.indexOf(bare(m[1]))] : [-1, -1];
        if (r < 0 || c < 0) continue;
        held.set(r * COLS + c, raw);
        used.r = Math.max(used.r, r + 1);
        used.c = Math.max(used.c, c + 1);
      }
      return held;
    };
    const t = {
      id,
      name,
      rows,
      cols,
      key: (sort, r, c) => `${prefix}${sort}:${nameAt(r, c)}`, // (a whole column: r null; a whole row: c null)
      raw: (r, c) => standing().get(r * COLS + c) ?? "",
      // HOW A CELL LOOKS: its own, over its row's (`f:5`), over its column's (`f:B`). `own`: one of these by itself (r or c null).
      look: (r, c) => (s.f.size ? { ...json(s.f.get(cols.idAt(c)) ?? "{}"), ...json(s.f.get(rows.idAt(r)) ?? "{}"), ...json(s.f.get(nameAt(r, c)) ?? "{}") } : {}),
      own: (r, c) => json(s.f.get(nameAt(r, c)) ?? "{}"),
      width: c => Math.min(800, Math.max(24, Number(s.w.get(cols.idAt(c))) || 100)),
      get used() {
        return standing(), used;
      },
      filled: () => [...standing()].map(([i, raw]) => ({ r: Math.floor(i / COLS), c: i % COLS, raw })),
      // WHERE a cell's key stands now, or null.
      placeOf: key => ((m = NAME.exec(key.startsWith(`${prefix}c:`) ? key.slice(prefix.length + 2) : "")) => ((r, c) => (r >= 0 && c >= 0 ? { r, c } : null))(m ? rows.indexOf(bare(m[2])) : -1, m ? cols.indexOf(bare(m[1])) : -1))(),
      // EVERY CELL that holds something or has a look.
      dressed: () => [...new Set([...s.c.keys(), ...s.f.keys()])].flatMap(n => t.placeOf(`${prefix}c:${n}`) ?? []),
      // ROWS or COLUMNS (`way`: "r", "k") PUT IN before the i-th, or TAKEN OUT: the keys to write, [[key, value]].
      putIn: (way, i, n) => (way === "r" ? rows : cols).placesAt(i, n).map(v => [`${prefix}${way}:${newId(way)}`, v]),
      takeOut: (way, i, n) => Array.from({ length: n }, (_, j) => (way === "r" ? rows : cols).goneAt(i + j)).map(([x, v]) => [`${prefix}${way}:${x}`, v]),
      // A FORMULA's text, from what is seen to what is kept, and back.
      kept: src => each(src, (ref, as) => {
        const on = ref.sheet ? book.named(ref.sheet) : t;
        if (!on) return as;
        const go = (ends, read, limit, way) => ends?.map(([fix, x]) => (read(x) < limit ? [fix, braced(way.idAt(read(x)))] : null));
        const c = go(ref.c, colIndex, COLS, on.cols);
        const r = go(ref.r, x => Number(x) - 1, ROWS, on.rows);
        return [...(c ?? []), ...(r ?? [])].includes(null) ? as : written({ sheet: ref.sheet && `{${on.id}}`, c, r });
      }),
      seen: src => each(src, (ref, as) => {
        const on = ref.sheet ? (ref.sheet[0] === "{" ? tab(bare(ref.sheet)) : book.named(ref.sheet)) : t;
        if (!on) return ref.sheet[0] === "{" ? "#REF!" : as;
        const box = spanOf(on, ref);
        if (!box) return "#REF!";
        const ends = (given, [a, b], write) => given?.map(([fix], i) => [fix, write(i ? b : a)]) ?? null;
        return written({ sheet: ref.sheet && quoted(on.name), c: ends(ref.c, [box.c0, box.c1], colName), r: ends(ref.r, [box.r0, box.r1], i => String(i + 1)) });
      }),
    };
    return t;
  }
  const book = {
    tabs: tabs.map(({ id, name }) => ({ id, name })),
    tab,
    named: n => ((name => tab(tabs.find(t => t.name.toLowerCase() === name.toLowerCase())?.id))(n[0] === "'" ? n.slice(1, -1).replace(/''/g, "'") : n)),
    // A SHEET PUT IN at the end, RENAMED, TAKEN OUT: the key to write.
    addTab: (name, id = newId("s")) => [`t:${id}`, JSON.stringify({ name, at: Math.max(...all.map(t => t.at)) + 1 })],
    setTab: (id, change) => ((t => [`t:${id}`, JSON.stringify({ name: t.name, at: t.at, ...change })])(sheets.get(id))),
  };
  return book;
}
// WHERE A REFERENCE (kept) STANDS on its sheet now: { r0, r1, c0, c1 }, or null where nothing of it is left.
export function spanOf(tab, { c, r }) {
  const way = (ends, on, limit) => {
    if (!ends) return [0, limit - 1];
    const ids = ends.map(([, x]) => bare(x[0] === "{" ? x : x.toUpperCase()));
    if (ids.length > 1) return on.span(...ids);
    const i = on.indexOf(ids[0]);
    return i < 0 ? null : [i, i];
  };
  const [cs, rs] = [way(c, tab.cols, COLS), way(r, tab.rows, ROWS)];
  return cs && rs ? { c0: cs[0], c1: cs[1], r0: rs[0], r1: rs[1] } : null;
}

export const start = async () => ({ ROWS, COLS, REF, REF_GROUPS, colName, colIndex, nameOf, parseRef, moved, fixed, refOf, newId, bookOf, spanOf });
