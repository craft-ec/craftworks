// A file from somebody's computer → what Docs, Sheets and Slides hold (`office-open` and its three readers). Round trips
// through `office-copy`, and parts made by hand for what other programs write.
//   node --test tools/office-open.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
const P = new URL("../packages/", import.meta.url);
const loaded = {};
const SCREEN = ["doc-editor", "slide-deck"]; // (what these read and write is asked of them, not drawn)
const ctx = { log() {}, require: async n => (loaded[n] ??= (async m => (SCREEN.includes(n) ? m : (await m.start?.(ctx)) ?? m))(await import(new URL(`${n}.js`, P)))) };
const opens = await ctx.require("office-open");
const copies = await ctx.require("office-copy");
const zip = await ctx.require("zip");

const file = (name, ...bits) => new File(bits, name);
const packed = (name, parts) => file(name, zip.pack(Object.entries(parts).map(([n, text]) => ({ name: n, text }))));
const rels = (...list) => `<Relationships>${list.map(([id, type, to, out]) => `<Relationship Id="${id}" Type="http://x/${type}" Target="${to}"${out ? ' TargetMode="External"' : ""}/>`).join("")}</Relationships>`;
const cellsOf = async (name, ...bits) => Object.fromEntries((await opens.read("sheet", file(name, ...bits))).cells);
const copied = async (kind, id, value) => file(`a.${id}`, (await copies.make(kind, id, "a", value)).blob);

test("CSV: its separator, quotes, lines within a cell, and what only looks like a number", async () => {
  assert.deepEqual(await cellsOf("a.csv", '\ufeffname,n\r\n"a ""b"", c","two\nlines"\r\n0042,-3.5\r\n'), { "c:A1": "name", "c:B1": "n", "c:A2": 'a "b", c', "c:B2": "two\nlines", "c:A3": "'0042", "c:B3": "-3.5" });
  assert.deepEqual(await cellsOf("b.csv", "a;b\n1.234,5;-2,5\n"), { "c:A1": "a", "c:B1": "b", "c:A2": "1234.5", "c:B2": "-2.5" });
  assert.deepEqual(await cellsOf("c.tsv", "a\tb, c\n"), { "c:A1": "a", "c:B1": "b, c" });
});

test("CSV: as old Windows programs wrote it", async () => {
  assert.equal((await cellsOf("a.csv", new Uint8Array([0x4d, 0xfc, 0x6c, 0x2c, 0x31])))["c:A1"], "Mül");
});

test("CSV of this app, read back: numbers below nought are numbers, words that look like formulas are words", async () => {
  const cells = { "c:A1": "-3", "c:B1": "'=x", "c:C1": "=A1*2", "c:A2": "'007" };
  assert.deepEqual(await cellsOf("a.csv", await copied("sheet", "csv", { cells })), { "c:A1": "-3", "c:B1": "'=x", "c:C1": "-6", "c:A2": "'007" });
});

test("Excel, there and back: sheets, formulas between them, formats, colours, widths", async () => {
  const cells = { "t:main": '{"name":"One","at":0}', "t:sabc": '{"name":"Two & 2","at":1}', "c:A1": "5", "f:A1": '{"b":1,"bg":"#ffee00"}', "c:A2": "2026-02-17", "c:B1": "={sabc}!A1*$A$1", "sabc!c:A1": "=SUM({main}!A1:A1)", "w:B": "215", "c:C1": "'0042" };
  const got = await opens.read("sheet", await copied("sheet", "xlsx", { cells }));
  const back = Object.fromEntries(got.cells);
  const two = Object.keys(back).find(k => k.startsWith("t:s")).slice(2);
  assert.equal(JSON.parse(back[`t:${two}`]).name, "Two & 2");
  assert.equal(back["c:B1"], `={${two}}!A1*$A$1`);
  assert.equal(back[`${two}!c:A1`], "=SUM({main}!A1:A1)");
  assert.equal(back["c:A2"], "2026-02-17");
  assert.equal(back["c:C1"], "'0042");
  assert.equal(back["w:B"], "215");
  const look = JSON.parse(back["f:A1"]);
  assert.deepEqual([look.b, look.bg], [1, "#ffee00"]);
  assert.deepEqual(got.told, []);
});

test("Word: titles, lists, looks, links; a taken-out part and a field's code are not read; pictures told", async () => {
  const p = (inner, props = "") => `<w:p>${props && `<w:pPr>${props}</w:pPr>`}${inner}</w:p>`;
  const r = (text, props = "") => `<w:r>${props && `<w:rPr>${props}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r>`;
  const body = p(r("Title"), '<w:pStyle w:val="berschrift1"/>') + p(r("a ") + r("b", "<w:b/>") + r("c", '<w:b w:val="0"/>')) + p(`<w:hyperlink r:id="r9">${r("site")}</w:hyperlink><w:del><w:r><w:delText>gone</w:delText></w:r></w:del><w:ins>${r(" &amp; new")}</w:ins><w:r><w:instrText>PAGE</w:instrText></w:r>`) + p("<w:r><w:drawing><a:blip/></w:drawing></w:r>");
  const got = await opens.read("doc", packed("My plan.docx", {
    "_rels/.rels": rels(["r1", "officeDocument", "word/document.xml"]),
    "word/_rels/document.xml.rels": rels(["r1", "styles", "styles.xml"], ["r9", "hyperlink", "https://example.com/", true]),
    "word/styles.xml": '<w:styles><w:style w:type="paragraph" w:styleId="berschrift1"><w:name w:val="heading 1"/></w:style></w:styles>',
    "word/document.xml": `<w:document><w:body>${body}</w:body></w:document>`,
  }));
  assert.equal(got.title, "My plan");
  assert.match(got.text, /^Title\na bc\nsite & new\n/);
  assert.doesNotMatch(got.text, /gone|PAGE/);
  const mark = n => got.marks.filter(m => m.name === n).map(m => [got.text.slice(m.start, m.end).trim(), m.value]);
  assert.deepEqual(mark("block"), [["Title", "h1"]]);
  assert.deepEqual(mark("bold").map(x => x[0]), ["b"]);
  assert.deepEqual(mark("link"), [["site", "https://example.com/"]]);
  assert.match(got.told.join(), /1 picture is left out/);
});

test("Word, there and back", async () => {
  const text = "Plan\nfirst\nsecond bold\n";
  const marks = [{ start: 0, end: 5, name: "block", value: "h1" }, { start: 5, end: 11, name: "block", value: "ul" }, { start: 18, end: 22, name: "bold", value: null }];
  const got = await opens.read("doc", await copied("doc", "docx", { text, marks }));
  assert.equal(got.text.trim(), text.trim());
  const as = m => got.text.slice(m.start, m.end).trim();
  assert.deepEqual(got.marks.map(m => [m.name, m.value, as(m)]).sort(), [["block", "h1", "Plan"], ["block", "ul", "first"], ["bold", null, "bold"]]);
});

test("PowerPoint, there and back: titles, points, notes", async () => {
  const cells = { "s:a:pos": "1", "s:a:layout": "title", "s:a:title": "Choir", "s:a:body": "Spring", "s:b:pos": "2", "s:b:layout": "content", "s:b:title": "Songs", "s:b:body": "one\ntwo", "s:b:notes": "say this" };
  const got = await opens.read("deck", await copied("deck", "pptx", { cells }));
  const field = f => got.cells.filter(([k]) => k.endsWith(`:${f}`)).map(([, v]) => v);
  assert.deepEqual([field("title"), field("body")], [["Choir", "Songs"], ["Spring", "one\ntwo"]]);
  assert.equal(got.size, "2 slides");
});

test("what can't be opened is said, each in its own words", async () => {
  const says = async (kind, f) => opens.read(kind, f).then(() => "opened", e => (assert.equal(e.kind, "refused-expected"), e.message));
  assert.match(await says("sheet", await copied("doc", "docx", { text: "a\n", marks: [] })), /This is a Word file\. Open it in Docs\./);
  assert.match(await says("doc", file("old.doc", new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0]))), /before 2007/);
  assert.match(await says("doc", packed("a.odt", { "content.xml": "<x/>" })), /OpenDocument/);
  assert.match(await says("sheet", file("a.png", "x")), /not a file that can be opened here/);
  assert.match(await says("sheet", file("a.csv", "")), /empty/);
  assert.match(await says("doc", file("a.docx", "PK\x03\x04broken")), /damaged/);
});
