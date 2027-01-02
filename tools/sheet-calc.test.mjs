// WHAT A SPREADSHEET COMES TO (packages/sheet-book.js, sheet-format.js, sheet-calc.js, sheet-functions.js): what its formulas
// give, and that they go on meaning the same cells when rows, columns and sheets are put in and taken out.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as B from "../packages/sheet-book.js";
import * as F from "../packages/sheet-format.js";
import * as functions from "../packages/sheet-functions.js";
import { start } from "../packages/sheet-calc.js";

const PACKAGES = { "sheet-book": B, "sheet-format": F, "sheet-functions": functions };
const C = await start({ require: async n => PACKAGES[n] });
const cells = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [/^[ctfw]:|!/.test(k) ? k : `c:${k}`, v]));
const sheet = (o, tab = "main") => {
  const book = B.bookOf(cells(o));
  const calc = C.of(book);
  const at = k => B.parseRef(k);
  return { book, t: book.tab(tab), of: k => ((v, { r, c }) => v(book.tab(tab), r, c))(calc.value, at(k)), shown: k => calc.shown(book.tab(tab), at(k).r, at(k).c) };
};
const one = (f, o = {}) => ((v = sheet({ ...o, Z99: `=${f}` }).of("Z99")) => v?.e ?? v)();

test("values, refs, precedence, functions over ranges", () => {
  const s = sheet({ A1: "2", A2: "3", A3: "5", B1: "=a1*A2+A3", B2: "=SUM(A1:A3)", B3: "=AVERAGE(A1:A3)", B4: "=(A1+A2)^2/5", B5: "=MAX(A1:A3)-MIN($A$1:A$3)", B6: "=COUNT(A1:B5)", C1: "hello" });
  assert.deepEqual(["B1", "B2", "B3", "B4", "B5", "B6", "C1", "D9"].map(s.of), [11, 10, 10 / 3, 5, 3, 8, "hello", null]);
  assert.equal(one("2^3^2"), 64);
  assert.equal(one("-2^2"), 4);
  assert.equal(one('50%*4&" kg"'), "2 kg");
  assert.equal(one("0.1+0.2=0.3"), true);
});

test("errors: a circle, a division by zero, text in arithmetic, what does not parse, what is not there", () => {
  const s = sheet({ A1: "=B1", B1: "=A1", A2: "=1/0", A3: "=C1+1", C1: "word", A4: "=2+*3", A5: "=A2+1", A6: "=NOPE(1)", A7: "=Nowhere!A1" });
  assert.deepEqual(["A1", "A2", "A3", "A4", "A5", "A6", "A7"].map(k => s.of(k).e), ["#CYCLE!", "#DIV/0!", "#VALUE!", "#ERROR!", "#DIV/0!", "#NAME?", "#REF!"]);
  assert.equal(one("IFERROR(1/0,7)"), 7);
});

test("a balance carried down 50,000 rows", () => {
  const o = { A1: "1" };
  for (let i = 2; i <= 50_000; i++) o[`A${i}`] = `=A${i - 1}+1`;
  assert.equal(sheet(o).of("A50000"), 50_000);
  assert.equal(one("SUM(A:A)", { A1: "1", A70000: "2" }), 3);
});

test("looking up, conditions, words, days, money", () => {
  const o = { A1: "apple", B1: "3", A2: "pear", B2: "5", A3: "Apricot", B3: "7", A4: "'12", D1: "2027-01-31", D2: "2026-03-15" };
  const is = { 'VLOOKUP("PEAR",A1:B3,2,FALSE)': 5, 'XLOOKUP("fig",A1:A3,B1:B3,"none")': "none", "INDEX(B:B,MATCH(\"ap*\",A:A,0))": 3, 'SUMIF(A:A,"ap*",B:B)': 10, 'SUMIF(A1:A3,"ap*",B1)': 10, 'COUNTIF(B1:B9,">3")': 2, 'SUMIFS(B1:B3,A1:A3,"<>pear",B1:B3,">3")': 7, 'SUMPRODUCT((B1:B3>3)*B1:B3)': 12, "COUNTBLANK(A1:A10)": 6, 'SUBSTITUTE("a-b-c","-","+",2)': "a-b+c", 'TEXT(D1,"d mmmm yyyy")': "31 January 2027", "MONTH(EDATE(D1,1))": 2, "DAY(EDATE(D1,1))": 28, 'DATEDIF(D2,D1,"m")': 10, "ROUND(PMT(0.05/12,360,-200000),2)": 1073.64, "ROUND(2.675,2)": 2.68, "MOD(-3,5)": 2, 'IFS(1>2,"a",TRUE,"b")': "b", "LEN(A4)": 2, "ISTEXT(A4)": true, "ROWS(A1:B3)": 3 };
  for (const [f, v] of Object.entries(is)) assert.equal(one(f, o), v, f);
  const s = sheet({ ...o, E1: "=D1+7", E2: "=D1-D2", E3: "$5", E4: "=E3*3" });
  assert.deepEqual(["E1", "E2", "E4"].map(s.shown), ["2027-02-07", "322", "$15.00"]);
});

test("number formats, ours and Excel's", () => {
  const is = [[0.256, "pct", "25.6%"], [0.1 + 0.2, "", "0.3"], [1234.5, "#,##0.00", "1,234.50"], [-5, '#,##0;[Red]("x"#,##0)', "(x5)"], [0, '0;-0;"-"', "-"], [46053.75, "dd/mm/yyyy h:mm AM/PM", "31/01/2026 6:00 PM"], [1.5, "[h]:mm", "36:00"], [12345, "0.00E+00", "1.23E+04"], [0.5, "0.0%", "50.0%"], [7, "000", "007"], [1234567, "#,##0.0,,\"M\"", "1.2M"], ["hi", '0;0;0;"<"@">"', "<hi>"], [0.25, "#.00", ".25"], [2, "[$€-407] 0.00", "€ 2.00"]];
  for (const [v, n, s] of is) assert.equal(F.shown(v, n), s, n);
  assert.deepEqual(["1,234", "12%", "007", "'007", "2027-02-30", "TRUE", "1 2"].map(s => F.input(s).v), [1234, 0.12, 7, "007", "2027-02-30", true, "1 2"]);
  assert.equal(F.input(F.asText("2027-01-01")).v, "2027-01-01");
});

test("a formula copied: what has a $ stays", () => {
  assert.equal(B.moved('=A1+$A1+A$1+$A$1+SUM(B2:B$9)&"A1"+LOG10(A1)', 1, 2), '=C2+$A2+C$1+$A$1+SUM(D3:D$9)&"A1"+LOG10(C2)');
  assert.equal(B.moved("=A1+'My A1'!B2", -1, 0), "=#REF!+'My A1'!B1");
  assert.equal(B.moved("=SUM(A:A)+SUM(2:$3)", 1, 1), "=SUM(B:B)+SUM(3:$3)");
  assert.deepEqual([1, 2, 3, 4].reduce(xs => [...xs, B.fixed(xs.at(-1))], ["A1"]), ["A1", "$A$1", "A$1", "$A1", "A1"]);
});

test("rows and columns put in and taken out: one key each, every formula on the same cells", () => {
  const data = cells({ A1: "1", A2: "2", A3: "3", B1: "=SUM(A1:A3)", B2: "=$A$3*2" });
  const t = () => B.bookOf(data).tab("main");
  const write = pairs => (assert.ok(pairs.every(([, v]) => v.length < 40)), pairs.forEach(([k, v]) => (data[k] = v)));
  const see = k => ((x, { r, c }) => x.seen(x.raw(r, c)))(t(), B.parseRef(k));
  write(t().putIn("r", 1, 1));
  assert.deepEqual([see("A2"), see("A3"), see("B1"), see("B3")], ["", "2", "=SUM(A1:A4)", "=$A$4*2"]);
  data[t().key("c", 1, 0)] = "10";
  assert.equal(C.of(B.bookOf(data)).value(t(), 0, 1), 16);
  // A formula typed now names the new row; a column before it all; then the first and the last row go.
  data[t().key("c", 5, 0)] = t().kept("=a2+A1");
  write(t().putIn("k", 0, 2));
  assert.equal(see("C6"), "=C2+C1");
  assert.equal(see("D1"), "=SUM(C1:C4)");
  write(t().takeOut("r", 3, 1));
  assert.equal(see("D1"), "=SUM(C1:C3)");
  assert.equal(see("D3"), "=#REF!*2");
  write(t().takeOut("r", 0, 1));
  assert.equal(see("C4"), "=C1+#REF!");
  // Back again, by taking the key away (undo).
  delete data["r:1"];
  assert.equal(see("C5"), "=C2+C1");
});

test("put in at the same spot a thousand times, and a thousand at once: in order, its keys short", () => {
  const data = {};
  const t = () => B.bookOf(data).tab("main");
  for (let i = 0; i < 300; i++) {
    const [[k, v]] = t().putIn("r", 1, 1);
    data[k] = v;
    data[t().key("c", 1, 0)] = String(i);
  }
  assert.deepEqual([1, 2, 300].map(r => t().raw(r, 0)), ["299", "298", "0"]);
  const many = t().putIn("r", 5, 1000);
  assert.ok(Math.max(...many.map(([, v]) => v.length)) < 80, String(Math.max(...many.map(([, v]) => v.length))));
  many.forEach(([k, v]) => (data[k] = v));
  assert.deepEqual(many.map(([k]) => t().rows.indexOf(k.slice(2))), many.map((_, i) => 5 + i));
  for (const i of [0, 1, 6, 1004, 1300, 5000]) assert.equal(t().rows.indexOf(t().rows.idAt(i)), i);
});

test("several sheets: a formula holds on to the sheet it names, renamed or gone", () => {
  const data = cells({ A1: "4" });
  const [key, v] = B.bookOf(data).addTab("My costs", "s2");
  data[key] = v;
  const book = () => B.bookOf(data);
  data["s2!c:A1"] = book().tab("s2").kept("='Sheet 1'!A1*2");
  data["c:B1"] = book().tab("main").kept("=SUM('my costs'!A:A)+1");
  assert.equal(C.of(book()).value(book().tab("main"), 0, 1), 9);
  data[key] = book().setTab("s2", { name: "Costs" })[1];
  assert.equal(book().tab("main").seen(data["c:B1"]), "=SUM(Costs!A:A)+1");
  data[key] = book().setTab("s2", { gone: true })[1];
  assert.equal(C.of(book()).value(book().tab("main"), 0, 1).e, "#REF!");
  assert.equal(book().tab("main").seen(data["c:B1"]), "=SUM(#REF!)+1");
});
