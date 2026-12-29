// AN ARTICLE IN THE DOCS EDITOR AND BACK (packages/doc-editor.js: toDoc, toMarkdown): a post's Markdown opened, changed
// nowhere and written again SHOWS THE SAME — judged by the one renderer (`markdown`'s html), not by the text; what the
// editor has no style for is kept exactly.   node --test tools/doc-markdown.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { toDoc, toMarkdown, shifted } from "../packages/doc-editor.js";

globalThis.document = { createElement: () => ({}), head: { append() {} } };
const md = await (await import("../packages/markdown.js")).start({ require: async () => ({ mediaOf: () => null, appPage: () => null, parse: () => null, brief: u => u, elsewhere: () => null, read: () => null, isFile: () => false }) });
const there = body => toMarkdown(toDoc(body));

const CORPUS = {
  paragraphs: "One paragraph.\n\nAnother, with a line\nbroken inside it.\n\n\n\nA third.",
  headings: "# Title\n\nText\n\n## Part\n### Smaller\n#### Smallest\ntext right after",
  marks: "Some **bold**, *italic*, _italic too_, __bold too__, ***both***, ~~gone~~ and `code *kept*`.",
  adjacent: "**bold*****both****italic* end",
  escapes: "snake\\_case, 2 \\* 3 \\* 4, \\[not a link\\], a \\\\ backslash, \\# not a heading",
  links: "See [the **docs**](https://example.org/a_b_(c)) and https://example.org/x_y_z?q=1 now.",
  mentions: "Hi [@ann#abc123](person:did:craftec:7Yb9mW2kq4RtXfHnPzLcDe) and @bob#AbC123 there.",
  lists: "- one\n- two **b**\n- three\n\n1. first\n2. second",
  nested: "- one\n  - inner\n  - inner 2\n- two\n\nafter",
  tasks: "- [ ] to do\n- [x] done",
  quote: "> said **this**\n>\n> - and\n> - that\n\nend",
  fence: "Before\n```js\nconst a = `x`;\n\n# not a heading\n```\n```\ntwo\n```\nafter",
  table: "| A | B |\n| --- | --- |\n| 1 | **2** |\n| 3 | 4 |\n\nafter",
  rule: "above\n\n---\n\nbelow",
  media: "![a_b.png](file:abc_1-2)\n\ntext ![x](item:did:craftec:7Yb9mW2kq4RtXfHnPzLcDe/abcd_ef) inline",
  spoilers: "a ||hidden *x*|| b >!also!< c^(up) d^2\n\n>!a hidden\nparagraph!<",
  lookalikes: "1\\. not a list\n\n\\- nor this\n\n\\> nor this",
  cjk: "日本語の**太字**です。",
};
for (const [name, body] of Object.entries(CORPUS))
  test(`shows the same: ${name}`, () => {
    assert.equal(md.html(there(body)), md.html(body));
    assert.equal(there(there(body)), there(body), "written twice, the same text");
  });

test("what is typed is text: marks typed by hand show as typed", () => {
  for (const t of ["# not a heading", "- not a list", "1. nor this", "> nor this", "---", "a * b * c", "**x**", "[a](b)", "a_b_c", "```"]) {
    const html = md.html(toMarkdown({ text: t, marks: [] }));
    assert.equal(html.replace(/<\/?p>/g, "").replace(/&gt;/g, ">"), t);
  }
});

test("styles written: headings, lists numbered from one, quote, empty paragraphs dropped", () => {
  const text = "Title\nintro\n\na\nb\nsaid";
  const block = (start, end, value) => ({ start, end, name: "block", value });
  assert.equal(toMarkdown({ text, marks: [block(0, 6, "h1"), block(13, 15, "ol"), block(15, 17, "ol"), block(17, 21, "quote"), { start: 6, end: 11, name: "bold" }] }), "# Title\n\n**intro**\n\n1. a\n2. b\n\n> said");
});

test("typing right after an embed is text, not more of it", () => {
  assert.deepEqual(shifted([{ start: 0, end: 4, name: "md" }], 4, 0, 2), [{ start: 0, end: 4, name: "md" }]);
});
