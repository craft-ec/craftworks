// SHEET FORMAT, pure: a cell's WORDS → its value, and a value → what the cell shows.
// `input(raw)`: what was typed → { v, n }: a number, a date (`2027-01-31`, `9:30`: a number of days since 30 December 1899,
// as every spreadsheet counts them), TRUE or FALSE, or text; `n`: the format it was typed in, if any. A `'` before it
// keeps it text (`'007`). `shown(v, n)`: by its NUMBER FORMAT — ours ("" automatic, "num", "pct", "cur", "date", "time",
// "datetime", "text") or a code as Excel writes them (`#,##0.00 "kg"`, `dd/mm/yyyy`, `0.0%;[Red]-0.0%`).
const DAY = 86_400_000;
const START = Date.UTC(1899, 11, 30);
export const serialOf = (y, mo, d, h = 0, mi = 0, s = 0) => (Date.UTC(y, mo - 1, d, h, mi, s) - START) / DAY;
export function partsOf(v) {
  const d = new Date(Math.round(((v * DAY) + START) / 1000) * 1000);
  return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds(), wd: d.getUTCDay() };
}
const TIME = String.raw`([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.\d+)?)?`;
const WHEN = new RegExp(String.raw`^(\d{4})-(\d{2})-(\d{2})(?:[T ]${TIME})?$`);
const CLOCK = new RegExp(`^${TIME}$`);
export function input(raw) {
  const s = String(raw ?? "");
  if (s[0] === "'") return { v: s.slice(1) };
  const t = s.trim();
  if (!t) return { v: s };
  if (/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t)) return { v: Number(t) };
  if (/^(true|false)$/i.test(t)) return { v: t.toLowerCase() === "true" };
  const m = /^([-+]?)(\$?)(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(%?)$/.exec(t);
  if (m && !(m[2] && m[5])) return { v: (Number(m[3].replace(/,/g, "") + (m[4] ?? "")) * (m[1] === "-" ? -1 : 1)) / (m[5] ? 100 : 1), n: m[5] ? "pct" : m[2] ? "cur" : `#,##0${m[4] ? `.${"0".repeat(m[4].length - 1)}` : ""}` };
  const w = WHEN.exec(t);
  if (w) {
    const v = serialOf(+w[1], +w[2], +w[3], +(w[4] ?? 0), +(w[5] ?? 0), +(w[6] ?? 0));
    const p = partsOf(v);
    return p.mo === +w[2] && p.d === +w[3] && v >= 0 ? { v, n: w[4] ? "datetime" : "date" } : { v: s };
  }
  const c = CLOCK.exec(t);
  return c ? { v: (+c[1] * 3600 + +c[2] * 60 + +(c[3] ?? 0)) / 86400, n: "time" } : { v: s };
}
// Words that would be read as something else, kept as the words they are.
export const asText = s => (s !== "" && (/^['=]/.test(s) || typeof input(s).v !== "string") ? `'${s}` : s);

// ROWS OF WORDS, `by` between them (CSV, or what a spreadsheet puts on the clipboard): one in quotes may hold anything, `""` a quote.
export function rowsOf(text, by = ",") {
  const rows = [[]];
  for (let i = 0; i <= text.length; ) {
    let word = "";
    if (text[i] === '"') {
      for (i++; i < text.length; i++) {
        if (text[i] !== '"') word += text[i];
        else if (text[i + 1] === '"') (word += '"', i++);
        else break;
      }
      i++;
    }
    let j = i;
    while (j < text.length && text[j] !== by && text[j] !== "\n" && text[j] !== "\r") j++;
    rows.at(-1).push(word + text.slice(i, j));
    if (j >= text.length) break;
    if (text[j] === by) i = j + 1;
    else ((i = j + (text[j] === "\r" && text[j + 1] === "\n" ? 2 : 1)), i < text.length && rows.push([]));
    if (i >= text.length && text[j] !== by) break;
  }
  return rows;
}

// A plain number: at most 12 digits that count (0.1 + 0.2 is 0.3).
export const plain = v => String(Number(v.toPrecision(12)));

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const two = n => String(n).padStart(2, "0");
const NAMED = { date: "yyyy-mm-dd", time: "hh:mm", datetime: "yyyy-mm-dd hh:mm", day: "d mmm yyyy" };
export const isDate = n => /^(date|time|datetime|day)$/.test(n) || (!/^(num|pct|cur|text|General)?$/.test(n) && piecesOf(sections(n)[0]).some(p => p.date));

const PARTS = /"([^"]*)"|\\(.)|_(.)|\*(.)|\[([^\]]*)\]|(AM\/PM|A\/P)|(General)|(y+|m+|d+|h+|s+|e+(?![-+]))|([0#?][0#?,.]*|\.[0#?]+)|(E[-+][0#]+)|([\s\S])/gi;
const once = (f, max = 500) => {
  const had = new Map();
  return k => had.get(k) ?? (had.size > max && had.clear(), had.set(k, f(k)).get(k));
};
// Its sections, parted by `;` (none inside quotes).
const sections = once(code => code.split(/;(?=(?:[^"]*"[^"]*")*[^"]*$)/));
// A section's pieces, in order: { text } as it stands, { date: "yyyy" }, { digits }, { exp }, { half: AM/PM }, { part: .00 of a second }.
const piecesOf = once(code => {
  const out = [];
  for (const [, str, esc, gap, fill, box, half, general, date, digits, exp, other] of code.matchAll(PARTS)) {
    if (str != null || esc != null) out.push({ text: str ?? esc });
    else if (gap != null) out.push({ text: " " });
    else if (fill != null) continue;
    else if (box != null) {
      const money = /^\$([^-]*)/.exec(box);
      if (money) out.push({ text: money[1] });
      else if (/^(h+|m+|s+)$/i.test(box)) out.push({ date: box.toLowerCase(), all: true });
    } else if (half) out.push({ half: half.length > 3 });
    else if (general) out.push({ general: true });
    else if (date) out.push({ date: date.toLowerCase() });
    else if (digits) out.push({ digits });
    else if (exp) out.push({ exp });
    else out.push({ text: other });
  }
  // `m` after hours or before seconds is minutes.
  const dates = out.filter(p => p.date);
  dates.forEach((p, i) => p.date[0] === "m" && !p.all && (dates[i - 1]?.date[0] === "h" || dates[i + 1]?.date[0] === "s") && (p.min = true));
  // (`ss.000`: the part of a second, not a number.)
  return out.map((p, i) => (p.digits && /^\.0+$/.test(p.digits) && out[i - 1]?.date?.[0] === "s" ? { text: "" } : p));
});

function dated(v, ps) {
  const t = partsOf(v);
  const half = ps.some(p => p.half != null);
  const hour = half ? t.h % 12 || 12 : t.h;
  const secs = Math.round(v * 86400);
  return ps
    .map(p => {
      if (p.half != null) return p.half ? (t.h < 12 ? "AM" : "PM") : t.h < 12 ? "A" : "P";
      if (!p.date) return p.text ?? p.digits ?? "";
      const [k, n] = [p.date[0], p.date.length];
      if (p.all) return String(Math.floor(secs / { h: 3600, m: 60, s: 1 }[k])).padStart(n, "0");
      if (k === "y" || k === "e") return n > 2 || k === "e" ? String(t.y) : two(t.y % 100);
      if (k === "d") return n > 3 ? DAYS[t.wd] : n === 3 ? DAYS[t.wd].slice(0, 3) : n === 2 ? two(t.d) : String(t.d);
      if (k === "h") return n > 1 ? two(hour) : String(hour);
      if (k === "s") return n > 1 ? two(t.s) : String(t.s);
      if (p.min) return n > 1 ? two(t.mi) : String(t.mi);
      return n > 4 ? MONTHS[t.mo - 1][0] : n > 3 ? MONTHS[t.mo - 1] : n === 3 ? MONTHS[t.mo - 1].slice(0, 3) : n === 2 ? two(t.mo) : String(t.mo);
    })
    .join("");
}
function counted(v, ps) {
  const at = ps.findIndex(p => p.digits);
  if (at < 0) return ps.map(p => (p.general ? plain(v) : p.text ?? "")).join("");
  // (Its digits may stand apart, `000-0000`: the later ones are of the whole part too, unless a point began.)
  const digits = ps[at].digits;
  const [whole, rest = ""] = digits.replace(/,+$/, "").split(".");
  const scale = /,*$/.exec(digits)[0].length;
  const pct = ps.filter(p => p.text === "%").length;
  const x = (v * 100 ** pct) / 1000 ** scale;
  const [most, least] = [rest.length, (rest.match(/0/g) ?? []).length];
  const first = (whole.match(/0/g) ?? []).length;
  const exp = ps.find(p => p.exp);
  const say = (n, int) => {
    const s = n.toLocaleString("en-US", { useGrouping: whole.includes(","), minimumFractionDigits: least, maximumFractionDigits: most, minimumIntegerDigits: Math.max(1, Math.min(21, int)) });
    return int === 0 && /^-?0(\.|$)/.test(s) ? s.replace("0", "") : s;
  };
  let num = exp ? "" : say(x, first);
  if (exp) {
    const e = x === 0 ? 0 : Math.floor(Math.log10(Math.abs(x)));
    num = `${say(x / 10 ** e, first)}E${e < 0 ? "-" : exp.exp[1] === "+" ? "+" : ""}${String(Math.abs(e)).padStart(exp.exp.length - 2, "0")}`;
  }
  return ps.map((p, i) => (i === at ? num : p.digits || p.exp ? "" : p.text ?? "")).join("");
}

export function shown(v, n = "") {
  if (v == null) return "";
  if (typeof v === "object") return v.e ?? "";
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (typeof v !== "number") {
    const own = n && sections(n)[3];
    return own ? own.replace(/"([^"]*)"|\\(.)/g, "$1$2").replace("@", () => v) : String(v);
  }
  if (!n || n === "text" || n === "General" || n === "@") return plain(v);
  if (n === "num") return v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (n === "pct") return `${(v * 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}%`;
  if (n === "cur") return v.toLocaleString(undefined, { style: "currency", currency: "USD" });
  const ss = sections(NAMED[n] ?? n);
  const own = v < 0 && ss.length > 1 ? 1 : v === 0 && ss.length > 2 ? 2 : 0;
  const ps = piecesOf(ss[own]);
  if (ps.some(p => p.date)) return v < 0 ? plain(v) : dated(v, ps);
  // (`# ?/?`, a fraction: shown as the number it is.)
  if (ps.some((p, i) => p.text === "/" && ps[i - 1]?.digits && ps[i + 1]?.digits)) return plain(v);
  return counted(own === 1 ? -v : v, ps);
}
export const codeOf = n => ({ num: "#,##0.00", pct: "0.##%", cur: '"$"#,##0.00', text: "@", ...NAMED })[n] ?? n;

export const start = async () => ({ input, asText, rowsOf, shown, serialOf, partsOf, plain, isDate, codeOf });
