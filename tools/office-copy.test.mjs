// A COPY TO KEEP (packages/office-copy.js, `zip.pack`): a document, a spreadsheet and a presentation as the editors hold
// them → files whose parts say the same, read back through the app's own ZIP reader.
import { test } from "node:test";
import assert from "node:assert/strict";
import { start } from "../packages/office-copy.js";
import * as zip from "../packages/zip.js";
import * as doc from "../packages/doc-editor.js";
import * as book from "../packages/sheet-book.js";
import * as format from "../packages/sheet-format.js";
import * as functions from "../packages/sheet-functions.js";
import * as calc from "../packages/sheet-calc.js";
import * as deck from "../packages/slide-deck.js";
import * as form from "../packages/form-fields.js";

const PACKAGES = { "doc-editor": doc, "sheet-book": book, "sheet-format": format, "sheet-functions": functions, "slide-deck": deck, "form-fields": form, zip: { ...(await zip.start({})) } };
PACKAGES["sheet-calc"] = await calc.start({ require: async n => PACKAGES[n] });
const copies = await start({ require: async n => PACKAGES[n] });
const open = async (kind, id, value) => {
  const { name, blob } = await copies.make(kind, id, "My file", value);
  assert.equal(name, `My file.${id}`);
  return id === "md" || id === "csv" ? new TextDecoder("utf-8", { ignoreBOM: true }).decode(await blob.arrayBuffer()) : PACKAGES.zip.open(blob);
};

const DOC = doc.toDoc("# Plan & <more>\n\nSome **bold**, *italic* and [a link](https://example.com/?a=1&b=2).\n\n1. one\n2. two\n\n> said\n\n- x\n\n1. again");

test("a document as Word: its styles, its marks, its link, each numbered list from 1", async () => {
  const z = await open("doc", "docx", DOC);
  const body = await z.text("word/document.xml");
  assert.match(body, /<w:pStyle w:val="Heading1"\/><\/w:pPr><w:r><w:t xml:space="preserve">Plan &amp; &lt;more&gt;</);
  assert.match(body, /<w:rPr><w:b\/><\/w:rPr><w:t xml:space="preserve">bold</);
  assert.match(await z.text("word/_rels/document.xml.rels"), /Target="https:\/\/example\.com\/\?a=1&amp;b=2" TargetMode="External"/);
  assert.deepEqual([...body.matchAll(/<w:numId w:val="(\d)"/g)].map(m => m[1]), ["2", "2", "1", "3"]);
});

test("a control character never breaks the file, a link that is no web address is only text", async () => {
  const z = await open("doc", "docx", { text: "a\u0001b\tc", marks: [{ start: 0, end: 3, name: "link", value: "javascript:alert(1)" }] });
  const body = await z.text("word/document.xml");
  assert.match(body, />ab<\/w:t><\/w:r><w:r><w:t xml:space="preserve"><\/w:t><w:tab\/><w:t xml:space="preserve">c</);
  assert.ok(!/hyperlink/.test(body) && !/javascript/.test(await z.text("word/_rels/document.xml.rels")));
});

test("a document as Markdown", async () => assert.match(await open("doc", "md", DOC), /^# Plan & <more>\n\nSome \*\*bold\*\*/));

const CELLS = { "c:A1": "2", "c:A2": "3.5", "c:B1": "=SUM(A1:A2)", "c:B2": "=A1/0", "c:C1": "=NOPE(1)", "c:C2": "=2^3^2", "c:D3": 'say "hi", you', "c:D4": "+1 555", "f:B1": '{"b":true,"n":"cur","al":"center"}', "f:Z9": '{"i":true}' };

test("a spreadsheet as Excel: numbers, formulas with their results, what is no formula as it was typed", async () => {
  const s = await (await open("sheet", "xlsx", { cells: CELLS })).text("xl/worksheets/sheet1.xml");
  assert.match(s, /<c r="B1" s="1"><f>SUM\(A1:A2\)<\/f><v>5\.5<\/v><\/c>/);
  assert.match(s, /<c r="B2" t="e"><f>A1\/0<\/f><v>#DIV\/0!<\/v>/);
  assert.match(s, /<c r="C1" t="inlineStr"><is><t xml:space="preserve">=NOPE\(1\)</);
  assert.match(s, /<c r="C2"><f>2\^3\^2<\/f><v>64<\/v>/);
});

test("a spreadsheet as CSV: its values, to its last filled cell, nothing in it run", async () =>
  assert.equal(await open("sheet", "csv", { cells: CELLS }), '\ufeff2,5.5,#NAME?,\r\n3.5,#DIV/0!,64,\r\n,,,"say ""hi"", you"\r\n,,,\'+1 555\r\n'));

test("a presentation as PowerPoint: its slides in order, those deleted left out, its notes with their slide", async () => {
  const z = await open("deck", "pptx", { cells: { "deck:theme": "dark", "s:b:pos": "2", "s:b:layout": "content", "s:b:title": "Two", "s:b:body": "x\n\ny", "s:b:notes": "say this", "s:a:pos": "1", "s:a:layout": "title", "s:a:title": "One", "s:c:pos": "3", "s:c:title": "Gone", "s:c:gone": "1" } });
  assert.match(await z.text("ppt/slides/slide1.xml"), /<a:t>One</);
  assert.equal([...(await z.text("ppt/slides/slide2.xml")).matchAll(/<a:buChar/g)].length, 2);
  assert.match(await z.text("ppt/notesSlides/notesSlide2.xml"), /say this/);
  assert.ok(!z.names().includes("ppt/slides/slide3.xml"));
  // Every part is declared, every part a relation names is there.
  const declared = await z.text("[Content_Types].xml");
  for (const n of z.names().filter(n => n.endsWith(".xml") && n !== "[Content_Types].xml")) assert.ok(declared.includes(`"/${n}"`), n);
});

test("nothing in it yet: a file all the same", async () => {
  for (const [kind, id, value] of [["doc", "docx", { text: "", marks: [] }], ["sheet", "xlsx", { cells: {} }], ["sheet", "csv", { cells: {} }], ["deck", "pptx", { cells: {} }]]) assert.ok(await open(kind, id, value));
});

test("on paper: a document's lists closed, what a person typed never markup", async () => {
  const { html } = await copies.paper("doc", DOC);
  assert.match(html, /<h1>Plan &amp; &lt;more&gt;<\/h1>/);
  assert.match(html, /<b>bold<\/b>.*<i>italic<\/i>.*<a href="https:\/\/example.com\/\?a=1&amp;b=2">a link<\/a>/);
  assert.match(html, /<ol><li>one<\/li><li>two<\/li><\/ol>.*<blockquote>said<\/blockquote>.*<ul><li>x<\/li><\/ul>.*<ol><li>again<\/li><\/ol>$/);
  const bad = await copies.paper("doc", { text: "x", marks: [{ start: 0, end: 1, name: "link", value: "javascript:alert(1)" }] });
  assert.doesNotMatch(bad.html, /javascript/);
});

test("on paper: a sheet's rows that hold something, as shown; every slide of a deck", async () => {
  const s = await copies.paper("sheet", { cells: { "c:A1": "0.5", "f:A1": '{"n":"pct","b":true}', "c:B2": "=A1*4", "c:A2": "<b>" } });
  assert.equal(s.html, `<table><tr><td class="n" style="font-weight:700">50%</td><td></td></tr><tr><td>&lt;b&gt;</td><td class="n">2</td></tr></table>`);
  const d = await copies.paper("deck", { cells: { "s:a:pos": 1, "s:a:layout": "title", "s:a:title": "Hi <i>", "s:a:body": "there", "s:b:pos": 2, "s:b:title": "Two", "s:b:body": "x\ny", "s:b:notes": "secret", "s:c:pos": 3, "s:c:layout": '"><script>' } });
  assert.equal(d.html.match(/<section /g).length, 3);
  assert.match(d.html, /Hi &lt;i&gt;<\/h1><p>there<\/p>.*<li>x<\/li><li>y<\/li>/);
  assert.doesNotMatch(d.html, /secret|script/);
});
