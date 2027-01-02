// SHEET FUNCTIONS, pure: what a spreadsheet's formulas can call, by the names every spreadsheet has for them. Given by
// `sheet-calc`, which reads the formulas; each function is one of:
//   run(...args)    its arguments worked out: a value, or a block `{ h, w, at(i, j) }`
//   each(...args)   the same, but one by one over a block (`ABS(A1:A9)` is nine of them)
//   lazy(args, at)  given as functions, to be worked out only when called
// with `least` and `most` arguments. It gives a value (or a block), or throws an error (`ERR`).
export const of = given => {
  const tools = helpers(given);
  const all = {};
  for (const group of [maths, statistics, conditions, logic, lookups, words, days, money]) Object.assign(all, group({ ...given, ...tools }));
  return all;
};
export const start = async () => ({ of });

const run = (f, least = 1, most = 255) => ({ run: f, least, most });
const each = (f, least = f.length, most = f.length) => ({ each: f, least, most });
const lazy = (f, least = 1, most = 255) => ({ lazy: f, least, most });

function helpers({ K, F, isErr, isBlock }) {
  const raise = e => {
    throw e;
  };
  function* cells(v) {
    if (!isBlock(v)) return yield v;
    for (let i = 0; i < v.h; i++) for (let j = 0; j < v.w; j++) yield v.at(i, j);
  }
  // THE NUMBERS among its arguments: in a block only what is a number counts; one given by itself is read as one.
  const nums = vs => {
    const out = [];
    for (const v of vs)
      if (!isBlock(v)) out.push(K.num(v));
      else for (const x of cells(v)) isErr(x) ? raise(x) : typeof x === "number" && out.push(x);
    return out;
  };
  const sum = ns => ns.reduce((a, b) => a + b, 0);
  const whole = v => Math.trunc(K.num(v));
  // WHAT A CONDITION MEANS: `5`, `">=5"`, `"<>"`, `"app*"` (`*` any words, `?` one letter, `~` before one: itself).
  const meets = want => {
    want = K.one(want);
    if (isErr(want)) return v => isErr(v) && v.e === want.e;
    if (typeof want !== "string") return v => !isErr(v) && v != null && typeof v === typeof (want ?? 0) && K.compare(v, want ?? 0) === 0;
    const [, op, rest] = /^(<>|<=|>=|=|<|>)?([\s\S]*)$/.exec(want);
    const x = F.input(rest).v;
    if (op && !/^(=|<>)$/.test(op)) return v => v != null && !isErr(v) && typeof v === typeof x && { "<": c => c < 0, ">": c => c > 0, "<=": c => c <= 0, ">=": c => c >= 0 }[op](K.compare(v, x));
    const like = typeof x === "string" && /[*?~]/.test(rest) ? pattern(rest, "^", "$") : null;
    const is = v => (rest === "" ? v == null || (!op && v === "") : isErr(v) ? false : like ? typeof v === "string" && like.test(v) : v != null && typeof v === typeof x && K.compare(v, x) === 0);
    return op === "<>" ? v => !is(v) : is;
  };
  const pattern = (s, a = "", b = "") => new RegExp(a + s.replace(/~([*?~])|([*?])|[\\^$.|+()[\]{}]/g, (c, own, wild) => (own ? `\\${own}` : wild ? (wild === "*" ? "[\\s\\S]*" : "[\\s\\S]") : `\\${c}`)) + b, "i");
  return { raise, cells, nums, sum, whole, meets, pattern };
}

function maths({ K, ERR, raise, nums, sum, cells, whole }) {
  const { num } = K;
  const at = (f, v, d) => {
    const p = 10 ** whole(d ?? 0);
    const x = Number((Math.abs(num(v)) * p).toPrecision(15));
    return (Math.sign(num(v)) * f(x)) / p;
  };
  const step = f => (v, s = 1) => ((v = num(v)), (s = num(s)) === 0 ? 0 : Number((f(Number((v / s).toPrecision(15))) * s).toPrecision(15)));
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  const fact = n => (n < 0 ? raise(ERR.NUM) : n > 170 ? raise(ERR.NUM) : n < 2 ? 1 : n * fact(n - 1));
  const even = (v, odd) => {
    const x = Math.ceil(Math.abs(num(v)));
    return (Math.sign(num(v)) || 1) * (x % 2 === odd ? x : x + 1);
  };
  return {
    SUM: run((...vs) => sum(nums(vs))),
    PRODUCT: run((...vs) => nums(vs).reduce((a, b) => a * b, 1)),
    SUMSQ: run((...vs) => sum(nums(vs).map(x => x * x))),
    SUMPRODUCT: run((...vs) => {
      const [h, w] = [vs[0]?.h ?? 1, vs[0]?.w ?? 1];
      const all = vs.map(v => [...cells(v)]);
      // (Words, and TRUE, count as 0, as in Excel; a product written with `*` has made numbers of them.)
      if (vs.some(v => (v?.tall ?? v?.h ?? 1) !== (vs[0]?.tall ?? h) || (v?.wide ?? v?.w ?? 1) !== (vs[0]?.wide ?? w))) raise(ERR.VALUE);
      return sum(all[0].map((_, i) => all.reduce((p, xs) => p * ((x => (x && typeof x === "object" ? raise(x) : typeof x === "number" ? x : 0))(xs[i])), 1)));
    }),
    ABS: each(v => Math.abs(num(v))),
    SIGN: each(v => Math.sign(num(v))),
    INT: each(v => Math.floor(num(v))),
    TRUNC: each((v, d) => at(Math.floor, v, d), 1, 2),
    ROUND: each((v, d) => at(Math.round, v, d), 1, 2),
    ROUNDUP: each((v, d) => at(Math.ceil, v, d), 1, 2),
    ROUNDDOWN: each((v, d) => at(Math.floor, v, d), 1, 2),
    MROUND: each((v, s) => step(Math.round)(v, s)),
    CEILING: each(step(Math.ceil), 1, 2),
    FLOOR: each(step(Math.floor), 1, 2),
    EVEN: each(v => even(v, 0)),
    ODD: each(v => even(v, 1)),
    MOD: each((a, b) => ((a = num(a)), (b = num(b)) ? a - b * Math.floor(a / b) : raise(ERR.DIV))),
    QUOTIENT: each((a, b) => Math.trunc(num(a) / (num(b) || raise(ERR.DIV)))),
    POWER: each((a, b) => num(a) ** num(b)),
    SQRT: each(v => (num(v) < 0 ? raise(ERR.NUM) : Math.sqrt(num(v)))),
    EXP: each(v => Math.exp(num(v))),
    LN: each(v => (num(v) > 0 ? Math.log(num(v)) : raise(ERR.NUM))),
    LOG10: each(v => (num(v) > 0 ? Math.log10(num(v)) : raise(ERR.NUM))),
    LOG: each((v, b = 10) => (num(v) > 0 && num(b) > 0 ? (num(b) === 10 ? Math.log10(num(v)) : Math.log(num(v)) / Math.log(num(b))) : raise(ERR.NUM)), 1, 2),
    PI: run(() => Math.PI, 0, 0),
    GCD: run((...vs) => nums(vs).map(Math.trunc).reduce(gcd, 0)),
    LCM: run((...vs) => nums(vs).map(Math.trunc).reduce((a, b) => (a && b ? (a * b) / gcd(a, b) : 0), 1)),
    FACT: each(v => fact(whole(v))),
    COMBIN: each((n, k) => Math.round(Array.from({ length: whole(k) }, (_, i) => (whole(n) - i) / (i + 1)).reduce((a, b) => a * b, 1))),
    DEGREES: each(v => (num(v) * 180) / Math.PI),
    RADIANS: each(v => (num(v) * Math.PI) / 180),
    ...Object.fromEntries(["SIN", "COS", "TAN", "ASIN", "ACOS", "ATAN", "SINH", "COSH", "TANH"].map(n => [n, each(v => Math[n.toLowerCase()](num(v)))])),
    ATAN2: each((x, y) => Math.atan2(num(y), num(x))),
    RAND: run(() => Math.random(), 0, 0),
    RANDBETWEEN: run((a, b) => Math.ceil(num(a)) + Math.floor(Math.random() * (Math.floor(num(b)) - Math.ceil(num(a)) + 1)), 2, 2),
  };
}

function statistics({ K, ERR, raise, nums, sum, cells, whole }) {
  const { num } = K;
  const sorted = v => nums([v]).sort((a, b) => a - b);
  const some = ns => (ns.length ? ns : raise(ERR.DIV));
  const mean = ns => sum(some(ns)) / ns.length;
  const spreadOf = (ns, less) => (ns.length > less ? sum(ns.map(x => (x - mean(ns)) ** 2)) / (ns.length - less) : raise(ERR.DIV));
  const most = (ns, up) => ns.reduce((a, b) => (up ? b > a : b < a) ? b : a, ns[0] ?? 0);
  const share = (v, p) => {
    const ns = sorted(v);
    if (!ns.length || num(p) < 0 || num(p) > 1) raise(ERR.NUM);
    const i = num(p) * (ns.length - 1);
    const lo = Math.floor(i);
    return ns[lo] + (i - lo) * ((ns[lo + 1] ?? ns[lo]) - ns[lo]);
  };
  const nth = (v, k, top) => ((ns, n) => (n >= 1 && n <= ns.length ? (top ? ns[ns.length - n] : ns[n - 1]) : raise(ERR.NUM)))(sorted(v), whole(k));
  const count = f => run((...vs) => vs.reduce((n, v) => n + [...cells(v)].filter(f).length, 0));
  const rank = run((v, all, up = 0) => {
    const [x, ns] = [num(v), nums([all])];
    return ns.includes(x) ? 1 + ns.filter(n => (num(up) ? n < x : n > x)).length : raise(ERR.NA);
  }, 2, 3);
  const [stdev, stdevp] = [1, 0].map(less => run((...vs) => Math.sqrt(spreadOf(nums(vs), less))));
  const [vari, varp] = [1, 0].map(less => run((...vs) => spreadOf(nums(vs), less)));
  const percentile = run(share, 2, 2);
  const quartile = run((v, q) => share(v, whole(q) / 4), 2, 2);
  const mode = run((...vs) => {
    const by = new Map();
    for (const n of nums(vs)) by.set(n, (by.get(n) ?? 0) + 1);
    const top = Math.max(0, ...by.values());
    return top > 1 ? [...by].find(([, n]) => n === top)[0] : raise(ERR.NA);
  });
  return {
    AVERAGE: run((...vs) => mean(nums(vs))),
    MIN: run((...vs) => most(nums(vs), false)),
    MAX: run((...vs) => most(nums(vs), true)),
    COUNT: count(v => typeof v === "number"),
    COUNTA: count(v => v != null),
    // (A range ends where the sheet's filled cells do: what is past them is blank too.)
    COUNTBLANK: run(v => (v?.tall ?? 1) * (v?.wide ?? 1) - [...cells(v)].filter(x => x != null && x !== "").length, 1, 1),
    MEDIAN: run((...vs) => {
      const ns = nums(vs).sort((a, b) => a - b);
      const i = ns.length >> 1;
      return !ns.length ? raise(ERR.NUM) : ns.length % 2 ? ns[i] : (ns[i - 1] + ns[i]) / 2;
    }),
    MODE: mode,
    "MODE.SNGL": mode,
    LARGE: run((v, k) => nth(v, k, true), 2, 2),
    SMALL: run((v, k) => nth(v, k, false), 2, 2),
    RANK: rank,
    "RANK.EQ": rank,
    STDEV: stdev,
    "STDEV.S": stdev,
    STDEVP: stdevp,
    "STDEV.P": stdevp,
    VAR: vari,
    "VAR.S": vari,
    VARP: varp,
    "VAR.P": varp,
    PERCENTILE: percentile,
    "PERCENTILE.INC": percentile,
    QUARTILE: quartile,
    "QUARTILE.INC": quartile,
    CORREL: run((a, b) => {
      const [xs, ys] = [nums([a]), nums([b])];
      if (xs.length !== ys.length) raise(ERR.NA);
      const [mx, my] = [mean(xs), mean(ys)];
      const d = Math.sqrt(sum(xs.map(x => (x - mx) ** 2)) * sum(ys.map(y => (y - my) ** 2)));
      return d ? sum(xs.map((x, i) => (x - mx) * (ys[i] - my))) / d : raise(ERR.DIV);
    }, 2, 2),
  };
}

// SUMIF and its like: the cells where every condition holds.
function conditions({ ERR, raise, isBlock, meets, sum }) {
  const where = (pairs, take) => {
    const tests = [];
    for (let i = 0; i + 1 < pairs.length; i += 2) tests.push([isBlock(pairs[i]) ? pairs[i] : raise(ERR.VALUE), meets(pairs[i + 1])]);
    const [h, w] = [Math.max(...tests.map(([b]) => b.h)), Math.max(...tests.map(([b]) => b.w))];
    const all = tests[0][0];
    if (tests.some(([b]) => b.tall !== all.tall || b.wide !== all.wide)) raise(ERR.VALUE);
    const out = [];
    for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) if (tests.every(([b, ok]) => ok(b.at(i, j)))) out.push(take ? take(i, j) : 1);
    // (Past what is filled in the sheet every cell is blank: counted where that is asked for.)
    if (!take && tests.every(([, ok]) => ok(null))) out.length += all.tall * all.wide - h * w;
    return out;
  };
  // (Its values stand from its range's first cell on, as wide and tall as the one looked at.)
  const from = b => (i, j) => (isBlock(b) ? b.cell?.(i, j) ?? b.at(i, j) : raise(ERR.VALUE));
  const numbers = xs => xs.filter(x => (x && typeof x === "object" ? raise(x) : typeof x === "number"));
  const mean = ns => (ns.length ? sum(ns) / ns.length : raise(ERR.DIV));
  const ends = f => xs => ((ns = numbers(xs)) => (ns.length ? ns.reduce((a, b) => (f(b, a) ? b : a)) : 0))();
  return {
    COUNTIF: run((r, want) => where([r, want]).length, 2, 2),
    COUNTIFS: run((...pairs) => where(pairs).length, 2),
    SUMIF: run((r, want, take = r) => sum(numbers(where([r, want], from(take)))), 2, 3),
    SUMIFS: run((take, ...pairs) => sum(numbers(where(pairs, from(take)))), 3),
    AVERAGEIF: run((r, want, take = r) => mean(numbers(where([r, want], from(take)))), 2, 3),
    AVERAGEIFS: run((take, ...pairs) => mean(numbers(where(pairs, from(take)))), 3),
    MAXIFS: run((take, ...pairs) => ends((a, b) => a > b)(where(pairs, from(take))), 3),
    MINIFS: run((take, ...pairs) => ends((a, b) => a < b)(where(pairs, from(take))), 3),
  };
}

function logic({ K, ERR, isErr, raise, cells }) {
  const { one, bool, compare } = K;
  const truths = vs => {
    const out = vs.flatMap(v => [...cells(v)]).filter(v => v != null && (typeof v !== "string" || /^(true|false)$/i.test(v))).map(bool);
    return out.length ? out : raise(ERR.VALUE);
  };
  const tried = f => {
    try {
      const v = one(f());
      return typeof v === "number" && !Number.isFinite(v) ? ERR.NUM : v;
    } catch (e) {
      return isErr(e) ? e : raise(e);
    }
  };
  const is = f => lazy(([v]) => f(tried(v)), 1, 1);
  return {
    IF: lazy(([ok, yes, no]) => (bool(ok()) ? (yes ? yes() : true) : no ? no() : false), 1, 3),
    IFS: lazy(xs => {
      for (let i = 0; i + 1 < xs.length; i += 2) if (bool(xs[i]())) return xs[i + 1]();
      return raise(ERR.NA);
    }, 2),
    SWITCH: lazy(([v, ...xs]) => {
      const x = one(v());
      for (let i = 0; i + 1 < xs.length; i += 2) if (compare(x, one(xs[i]())) === 0) return xs[i + 1]();
      return xs.length % 2 ? xs.at(-1)() : raise(ERR.NA);
    }, 3),
    IFERROR: lazy(([v, other]) => ((x = tried(v)) => (isErr(x) ? other() : x))(), 2, 2),
    IFNA: lazy(([v, other]) => ((x = tried(v)) => (isErr(x) && x.e === ERR.NA.e ? other() : x))(), 2, 2),
    AND: run((...vs) => truths(vs).every(Boolean)),
    OR: run((...vs) => truths(vs).some(Boolean)),
    XOR: run((...vs) => truths(vs).filter(Boolean).length % 2 === 1),
    NOT: each(v => !bool(v)),
    TRUE: run(() => true, 0, 0),
    FALSE: run(() => false, 0, 0),
    NA: run(() => raise(ERR.NA), 0, 0),
    ISBLANK: is(v => v == null),
    ISNUMBER: is(v => typeof v === "number"),
    ISTEXT: is(v => typeof v === "string"),
    ISLOGICAL: is(v => typeof v === "boolean"),
    ISERROR: is(isErr),
    ISERR: is(v => isErr(v) && v.e !== ERR.NA.e),
    ISNA: is(v => isErr(v) && v.e === ERR.NA.e),
    ISEVEN: each(v => Math.trunc(Math.abs(K.num(v))) % 2 === 0),
    ISODD: each(v => Math.trunc(Math.abs(K.num(v))) % 2 === 1),
  };
}

function lookups({ K, ERR, isErr, isBlock, blockOf, raise, meets, whole }) {
  const { compare, one, bool } = K;
  const sort = v => typeof v;
  // WHERE IT IS in a list: exactly (words may have `*` and `?`), or the last one not past it, in a list that goes up (`down`: goes down).
  const exactly = (want, n, at, wild) => {
    const ok = wild && typeof want === "string" ? meets(`=${want}`) : null;
    for (let i = 0; i < n; i++) {
      const v = at(i);
      if (v == null || isErr(v)) continue;
      if (ok ? ok(v) : sort(v) === sort(want) && compare(v, want) === 0) return i;
    }
    return -1;
  };
  const upTo = (want, n, at, down = false) => {
    let found = -1;
    for (let i = 0; i < n; i++) {
      const v = at(i);
      if (v == null || isErr(v) || sort(v) !== sort(want)) continue;
      if (down ? compare(v, want) < 0 : compare(v, want) > 0) break;
      found = i;
    }
    return found;
  };
  const block = v => (isBlock(v) ? v : blockOf([[v]]));
  const asked = v => K.solid(v) ?? 0;
  const found = i => (i < 0 ? raise(ERR.NA) : i);
  const look = across => run((want, table, n, near = true) => {
    const [t, k] = [block(table), whole(n) - 1];
    if (k < 0) raise(ERR.VALUE);
    if (k >= (across ? t.tall ?? t.h : t.wide ?? t.w)) raise(ERR.REF);
    const [len, at] = across ? [t.w, i => t.at(0, i)] : [t.h, i => t.at(i, 0)];
    const i = found(bool(near) ? upTo(asked(want), len, at) : exactly(asked(want), len, at, true));
    return across ? t.at(k, i) : t.at(i, k);
  }, 3, 4);
  const line = v => ((b = block(v)) => [Math.max(b.h, b.w), i => (b.w === 1 ? b.at(i, 0) : b.at(0, i)), b])();
  const size = way => lazy((_, at) => ((s = at.spot(0)) => s[`${way}1`] - s[`${way}0`] + 1)(), 1, 1);
  const where = way => lazy((vs, at) => (vs.length ? at.spot(0)[`${way}0`] : at[way]) + 1, 0, 1);
  return {
    // (The last one not past it, in a list that goes up: beside it in `give`, or at the far side of the block itself.)
    LOOKUP: run((want, list, give) => {
      const b = block(list);
      const across = give === undefined ? b.w > b.h : b.w > 1;
      const i = found(upTo(asked(want), across ? b.w : b.h, k => (across ? b.at(0, k) : b.at(k, 0))));
      return give === undefined ? (across ? b.at(b.h - 1, i) : b.at(i, b.w - 1)) : line(give)[1](i);
    }, 2, 3),
    VLOOKUP: look(false),
    HLOOKUP: look(true),
    MATCH: run((want, list, how = 1) => {
      const [n, at] = line(list);
      const h = K.num(how);
      return 1 + found(h === 0 ? exactly(asked(want), n, at, true) : upTo(asked(want), n, at, h < 0));
    }, 2, 3),
    XLOOKUP: run((want, list, give, none, how = 0) => {
      const [[n, at, b], out] = [line(list), block(give)];
      let i = exactly(asked(want), n, at, K.num(how) === 2);
      if (i < 0 && Math.abs(K.num(how)) === 1) {
        // (The nearest, in a list in any order.)
        for (let j = 0; j < n; j++) {
          const v = at(j);
          if (v == null || isErr(v) || sort(v) !== sort(asked(want)) || compare(v, want) * K.num(how) < 0) continue;
          if (i < 0 || (compare(v, at(i)) * K.num(how) < 0)) i = j;
        }
      }
      if (i < 0) return none === undefined ? raise(ERR.NA) : one(none);
      return b.w === 1 ? blockOf([Array.from({ length: out.w }, (_, j) => out.at(i, j))]) : blockOf(Array.from({ length: out.h }, (_, j) => [out.at(j, i)]));
    }, 3, 6),
    INDEX: run((table, row, col) => {
      const t = block(table);
      let [r, c] = [whole(row ?? 0), whole(col ?? 0)];
      if (col === undefined && (t.tall ?? t.h) === 1) [r, c] = [1, r];
      if (r < 0 || c < 0 || r > (t.tall ?? t.h) || c > (t.wide ?? t.w)) raise(ERR.REF);
      if (r && c) return t.at(r - 1, c - 1);
      if (r) return blockOf([Array.from({ length: t.w }, (_, j) => t.at(r - 1, j))]);
      return c ? blockOf(Array.from({ length: t.h }, (_, i) => [t.at(i, c - 1)])) : t;
    }, 2, 3),
    CHOOSE: lazy(([n, ...xs]) => (xs[whole(n()) - 1] ?? (() => raise(ERR.VALUE)))(), 2),
    ROW: where("r"),
    COLUMN: where("c"),
    ROWS: size("r"),
    COLUMNS: size("c"),
  };
}

function words({ K, F, ERR, raise, cells, whole, pattern, isErr }) {
  const { num, str, bool } = K;
  const count = v => (v === undefined ? 1 : whole(v) < 0 ? raise(ERR.VALUE) : whole(v));
  const text = v => (isErr(v) ? raise(v) : str(v));
  const join = (...vs) => vs.flatMap(v => [...cells(v)].map(text)).join("");
  const where = (i, from) => (i < 0 ? raise(ERR.VALUE) : i + from);
  const date = v => {
    const x = typeof v === "number" ? v : F.input(str(v)).v;
    return typeof x === "number" ? x : raise(ERR.VALUE);
  };
  return {
    CONCAT: run(join),
    CONCATENATE: run(join),
    TEXTJOIN: run((by, skip, ...vs) => vs.flatMap(v => [...cells(v)].map(text)).filter(s => s !== "" || !bool(skip)).join(str(by)), 3),
    LEFT: each((s, n) => str(s).slice(0, count(n)), 1, 2),
    RIGHT: each((s, n) => (count(n) ? str(s).slice(-count(n)) : ""), 1, 2),
    MID: each((s, from, n) => (whole(from) < 1 ? raise(ERR.VALUE) : str(s).substr(whole(from) - 1, count(n)))),
    LEN: each(s => str(s).length),
    LOWER: each(s => str(s).toLowerCase()),
    UPPER: each(s => str(s).toUpperCase()),
    PROPER: each(s => str(s).toLowerCase().replace(/(^|[^\p{L}])(\p{L})/gu, (_, a, b) => a + b.toUpperCase())),
    TRIM: each(s => str(s).replace(/ +/g, " ").replace(/^ | $/g, "")),
    CLEAN: each(s => str(s).replace(/[\u0000-\u001f]/g, "")),
    SUBSTITUTE: each((s, a, b, nth) => {
      const parts = str(a) === "" ? [str(s)] : str(s).split(str(a));
      if (nth === undefined) return parts.join(str(b));
      const n = whole(nth);
      return n < parts.length ? [parts.slice(0, n).join(str(a)), parts.slice(n).join(str(a))].join(str(b)) : str(s);
    }, 3, 4),
    REPLACE: each((s, from, n, b) => str(s).slice(0, whole(from) - 1) + str(b) + str(s).slice(whole(from) - 1 + whole(n))),
    FIND: each((a, s, from = 1) => where(str(s).slice(whole(from) - 1).indexOf(str(a)), whole(from)), 2, 3),
    SEARCH: each((a, s, from = 1) => where(str(s).slice(whole(from) - 1).search(pattern(str(a))), whole(from)), 2, 3),
    REPT: each((s, n) => (str(s).length * whole(n) > 32767 ? raise(ERR.VALUE) : str(s).repeat(count(n)))),
    EXACT: each((a, b) => str(a) === str(b)),
    CHAR: each(n => String.fromCharCode(whole(n))),
    UNICHAR: each(n => String.fromCodePoint(whole(n))),
    CODE: each(s => str(s).charCodeAt(0) || raise(ERR.VALUE)),
    VALUE: each(s => num(s)),
    TEXT: each((v, code) => ((x = K.solid(v)) => F.shown(typeof x === "string" && typeof F.input(x).v === "number" ? F.input(x).v : x ?? 0, str(code)))()),
    T: each(v => (typeof v === "string" ? v : "")),
    N: each(v => (typeof v === "string" ? 0 : num(v))),
    DATEVALUE: each(s => Math.floor(date(s))),
    TIMEVALUE: each(s => date(s) % 1),
  };
}

function days({ K, F, ERR, raise, whole, nums }) {
  const { num } = K;
  const parts = v => (num(v) < 0 ? raise(ERR.NUM) : F.partsOf(num(v)));
  const now = () => ((d = new Date()) => F.serialOf(d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()))();
  // (The same day some months on, or that month's last.)
  const on = (v, months, day) => {
    const p = parts(v);
    const last = F.partsOf(F.serialOf(p.y, p.mo + months + 1, 0)).d;
    return F.serialOf(p.y, p.mo + months, Math.min(day ?? p.d, last));
  };
  const working = (v, off) => ![0, 6].includes(F.partsOf(v).wd) && !off.includes(v);
  const free = v => (v === undefined ? [] : nums([v]).map(Math.floor));
  const between = (a, b, unit) => {
    const [p, q] = [parts(a), parts(b)];
    if (num(a) > num(b)) raise(ERR.NUM);
    const months = (q.y - p.y) * 12 + q.mo - p.mo - (q.d < p.d ? 1 : 0);
    const u = { Y: Math.floor(months / 12), M: months, D: Math.floor(num(b)) - Math.floor(num(a)), YM: months % 12 };
    if (u[unit] !== undefined) return u[unit];
    if (unit === "MD") return Math.floor(num(b)) - on(a, months);
    return unit === "YD" ? Math.floor(num(b)) - on(a, Math.floor(months / 12) * 12) : raise(ERR.NUM);
  };
  return {
    TODAY: run(() => Math.floor(now()), 0, 0),
    NOW: run(now, 0, 0),
    DATE: each((y, m, d) => F.serialOf(whole(y) < 1900 ? whole(y) + 1900 : whole(y), whole(m), whole(d))),
    TIME: each((h, m, s) => ((whole(h) * 3600 + whole(m) * 60 + whole(s)) / 86400) % 1),
    YEAR: each(v => parts(v).y),
    MONTH: each(v => parts(v).mo),
    DAY: each(v => parts(v).d),
    HOUR: each(v => parts(v).h),
    MINUTE: each(v => parts(v).mi),
    SECOND: each(v => parts(v).s),
    WEEKDAY: each((v, how = 1) => ((w, h) => (h === 2 ? w || 7 : h === 3 ? (w + 6) % 7 : w + 1))(parts(v).wd, whole(how)), 1, 2),
    WEEKNUM: each((v, how = 1) => {
      const first = F.serialOf(parts(v).y, 1, 1);
      const lead = (F.partsOf(first).wd - (whole(how) === 2 ? 1 : 0) + 7) % 7;
      return Math.floor((Math.floor(num(v)) - first + lead) / 7) + 1;
    }, 1, 2),
    ISOWEEKNUM: each(v => {
      const d = Math.floor(num(v));
      const thursday = d - ((parts(d).wd + 6) % 7) + 3;
      return Math.floor((thursday - F.serialOf(F.partsOf(thursday).y, 1, 1)) / 7) + 1;
    }),
    EDATE: each((v, n) => on(v, whole(n))),
    EOMONTH: each((v, n) => on(v, whole(n), 31)),
    DAYS: each((b, a) => Math.floor(num(b)) - Math.floor(num(a))),
    DATEDIF: each((a, b, u) => between(a, b, K.str(u).toUpperCase())),
    NETWORKDAYS: run((a, b, off) => {
      let [x, y] = [Math.floor(num(a)), Math.floor(num(b))];
      const sign = x > y ? -1 : 1;
      if (sign < 0) [x, y] = [y, x];
      if (y - x > 100_000) raise(ERR.NUM);
      const none = free(off);
      let n = 0;
      for (; x <= y; x++) if (working(x, none)) n++;
      return n * sign;
    }, 2, 3),
    WORKDAY: run((a, n, off) => {
      let [x, left] = [Math.floor(num(a)), whole(n)];
      const [step, none] = [Math.sign(left), free(off)];
      if (Math.abs(left) > 100_000) raise(ERR.NUM);
      while (left) if (working((x += step), none)) left -= step;
      return x;
    }, 2, 3),
  };
}

function money({ K, ERR, raise, nums }) {
  const { num } = K;
  // (What `n` payments, a first sum and a last one come to at a rate, as every spreadsheet counts them: paid out is less than 0.)
  const grown = (rate, n) => (1 + rate) ** n;
  const due = (rate, when) => 1 + rate * (num(when) ? 1 : 0);
  return {
    PMT: each((rate, n, pv, fv = 0, when = 0) => {
      const [r, k, p, f] = [rate, n, pv, fv].map(num);
      return r ? (-(p * grown(r, k) + f) * r) / ((grown(r, k) - 1) * due(r, when)) : -(p + f) / (k || raise(ERR.NUM));
    }, 3, 5),
    FV: each((rate, n, pmt, pv = 0, when = 0) => {
      const [r, k, a, p] = [rate, n, pmt, pv].map(num);
      return r ? -(p * grown(r, k) + (a * due(r, when) * (grown(r, k) - 1)) / r) : -(p + a * k);
    }, 3, 5),
    PV: each((rate, n, pmt, fv = 0, when = 0) => {
      const [r, k, a, f] = [rate, n, pmt, fv].map(num);
      return r ? -(f + (a * due(r, when) * (grown(r, k) - 1)) / r) / grown(r, k) : -(f + a * k);
    }, 3, 5),
    NPER: each((rate, pmt, pv, fv = 0, when = 0) => {
      const [r, a, p, f] = [rate, pmt, pv, fv].map(num);
      const x = a * due(r, when);
      return r ? Math.log((x - f * r) / (x + p * r)) / Math.log(1 + r) : -(p + f) / (a || raise(ERR.NUM));
    }, 3, 5),
    NPV: run((rate, ...vs) => nums(vs).reduce((t, v, i) => t + v / grown(num(rate), i + 1), 0), 2),
    IRR: run(v => {
      const ns = nums([v]);
      const at = r => ns.reduce((t, x, i) => t + x / grown(r, i), 0);
      let [lo, hi] = [-0.9999, 1];
      while (at(hi) * at(lo) > 0 && hi < 1e6) hi *= 2;
      if (!(at(lo) * at(hi) <= 0)) raise(ERR.NUM);
      for (let i = 0; i < 200; i++) ((m = (lo + hi) / 2) => (at(lo) * at(m) <= 0 ? (hi = m) : (lo = m)))();
      return Number(((lo + hi) / 2).toPrecision(12));
    }, 1, 2),
  };
}
