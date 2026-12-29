// LINKS IN THE RICH EDITOR AND BACK (packages/md-editor.js: toMd; `markdown.asWritten`): a text opened there and saved, nothing
// typed, is the same text, however a reader sees its links.   node --test tools/md-editor.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";

// (The page, as much of it as `toMd` reads: elements from the renderer's own HTML.)
class El {
  constructor(tag, attrs = {}) {
    Object.assign(this, { tagName: tag.toUpperCase(), nodeType: 1, attrs, childNodes: [], dataset: {}, style: {}, classList: { contains: c => (attrs.class ?? "").split(" ").includes(c) } });
    for (const [k, v] of Object.entries(attrs)) if (k.startsWith("data-")) this.dataset[k.slice(5)] = v;
  }
  get children() { return this.childNodes.filter(n => n.nodeType === 1); }
  get textContent() { return this.childNodes.map(n => n.textContent).join(""); }
  set textContent(t) { this.childNodes = [{ nodeType: 3, textContent: t, cloneNode() { return this; } }]; }
  getAttribute(k) { return this.attrs[k] ?? null; }
  append(...ns) { this.childNodes.push(...ns); }
  cloneNode() { return this; }
}
const unesc = s => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
function parsed(html) {
  const at = [new El("div")];
  for (const [, close, tag, attrs, text] of html.matchAll(/<(\/?)([a-z0-9]+)([^>]*)>|([^<]+)/g)) {
    if (text !== undefined) at.at(-1).append({ nodeType: 3, textContent: unesc(text), cloneNode() { return this; } });
    else if (close) at.pop();
    else {
      const el = new El(tag, Object.fromEntries([...attrs.matchAll(/([a-z-]+)(?:="([^"]*)")?/g)].map(([, k, v]) => [k, unesc(v ?? "")])));
      at.at(-1).append(el);
      if (!/^(br|hr|img|input)$/.test(tag)) at.push(el);
    }
  }
  assert.equal(at.length, 1);
  return at[0];
}
globalThis.document = { createElement: t => new El(t), head: { append() {} } };
globalThis.addEventListener = () => {};
globalThis.location = { href: "http://127.0.0.1:7509/v1/contract/web/8BML18q83goxGT5d2dRdyRrWVmtZwsZdJzygU6aigCJj/", origin: "http://127.0.0.1:7509", pathname: "/v1/contract/web/8BML18q83goxGT5d2dRdyRrWVmtZwsZdJzygU6aigCJj/", hash: "" };
const any = new Proxy(() => null, { get: (_, k) => (k === "then" ? undefined : () => null) });
const links = await (await import("../packages/links.js")).start({ require: async () => any });
const plainTheme = { h: (t, a = {}, ...xs) => Object.assign(new El(t, a), { childNodes: xs.filter(Boolean) }), icon: () => new El("svg"), size: n => `${n} B` };
const card = await (await import("../packages/text-card.js")).start({ require: async n => (n === "theme" ? plainTheme : { mediaOf: r => (/^image/.test(r?.type) ? { domain: "image" } : null), media: () => [{ domain: "image", label: "Image" }] }) });
const markdown = await (await import("../packages/markdown.js")).start({ require: async n => (n === "links" ? links : n === "text-card" ? card : { mediaOf: () => null }) });
const { toMd } = await (await import("../packages/md-editor.js")).start({ require: async n => (n === "markdown" ? markdown : n === "text-card" ? card : n === "theme" ? { h: (t, a = {}) => new El(t, a), icon: () => new El("svg") } : any) });

const KEY = "7tHVUHFn9ELHMYDhUeHYnLupapUKFTLT2Fd54b5MNhFL";
const TEXTS = {
  "a long bare address": "https://example.com/a/very/long/way/to/a/page/that/goes/on?and=on&on=x_y_z",
  "a short bare address": "https://example.org/x",
  "a Freenet address": `http://127.0.0.1:50509/v1/contract/web/${KEY}/room?x=1`,
  "a Freenet address with no node": `freenet:${KEY}/room`,
  "words naming another place": "[paypal.com](https://evil.example/login)",
  "marked words naming another place": "[the **paypal.com** page](https://evil.example/2)",
  "a named link": "[my site](https://example.net/y)",
  "a named Freenet link": `[a room](freenet:${KEY}/room)`,
  "addresses among words": "see https://example.org/x_y (and https://example.net/) or [this](https://example.net/y), then on",
};
for (const [name, text] of Object.entries(TEXTS))
  test(`kept as written: ${name}`, () => {
    let now = text;
    for (let i = 0; i < 3; i++) assert.equal((now = toMd(parsed(markdown.asWritten(now)))), text);
  });

test("a reader still sees the short and the warned forms", () => {
  assert.match(markdown.html(TEXTS["a long bare address"]), />example\.com\/…</);
  assert.match(markdown.html(TEXTS["words naming another place"]), />paypal\.com \(evil\.example\)</);
});

test("written on after an address: text, the address whole", () => {
  const root = parsed(markdown.asWritten("https://example.org/x_y"));
  root.children[0].children[0].textContent += " and *more*";
  assert.equal(toMd(root), "https://example.org/x_y and \\*more\\*");
});

// ONE BUTTON, TWO WAYS (12-29): what the Markdown says of a file or an item is read back as it was put.
test("displayed or attached: said by the text, read back", () => {
  const ref = "did:craftec:97YdA7ESsXc1AwCJxTwHvK5rXpkT8WLGi2UafQTvhwQZ/t0my8bhafdf34bd6d4";
  const pic = { name: "a [b]_c^d.jpg", type: "image/jpeg" };
  const pdf = { name: "x.zip", type: "application/zip" };
  for (const attached of [false, true]) {
    assert.deepEqual(card.read(card.fileMd("k1", pic, attached)), { file: "k1", title: "a b c d.jpg", attached });
    const page = `#/board/u/did:craftec:97YdA7ESsXc1AwCJxTwHvK5rXpkT8WLGi2UafQTvhwQZ/p/${ref}`;
    const it = card.read(card.itemMd(ref, "Two (good) days", page, attached));
    assert.equal(it.item, ref);
    assert.equal(it.attached, attached);
  }
  assert.equal(card.read(card.fileMd("k2", pdf, false)).attached, true); // (never displayed: a card always)
  assert.ok(card.isFile("a b c d.jpg", pic));
  assert.ok(!card.isFile("the report", pic)); // (a link of someone's own words stays one)
  assert.equal(card.read("[tag](#/tag/x)"), null);
  assert.equal(card.read(`[x](https://example.org/#/board/p/${ref})`), null);
});
