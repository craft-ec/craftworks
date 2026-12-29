// WHAT IS A LINK (`links.parse`): web and Freenet addresses alone, the node's own address left out; nothing that runs.
//   node --test tools/links.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { parse, hrefOf, shown, plainName, appPage, brief, elsewhere, start } from "../packages/links.js";

const OWN = "EckhKsQWCG6hSJqhRvxXqBEkFMBCm41YHTKnKRmMznpJ";
const KEY = "6sKr8YuBnCnJFjTAyXCqQbPXkVyTzGSVcmZkMTyMFiSP";
const SITE = `http://127.0.0.1:7509/v1/contract/web/${OWN}/`;
const at = t => parse(t, SITE);

test("a Freenet site is the same link from any node", () => {
  const want = `freenet:${KEY}/a/b?x=1#top`;
  for (const t of [`http://127.0.0.1:7509/v1/contract/web/${KEY}/a/b?x=1#top`, `http://localhost:50509/v2/contract/web/${KEY}/a/b?x=1#top`, `https://gate.example/v1/contract/web/${KEY}/a/b?x=1&__sandbox=1#top`, `/v1/contract/web/${KEY}/a/b?x=1#top`, `${KEY}/a/b?x=1#top`, want]) assert.equal(at(t)?.url, want, t);
  assert.equal(at(KEY).url, `freenet:${KEY}/`);
  assert.equal(at(`http://127.0.0.1:7509/v1/contract/web/${KEY}`).url, `freenet:${KEY}/`);
  assert.equal(hrefOf(at(KEY), "http://127.0.0.1:9999/v1/contract/web/x/"), `http://127.0.0.1:9999/v1/contract/web/${KEY}/`);
  assert.match(shown(at(KEY)), /^Freenet · 6sKr8YuB…$/);
});
test("without what the writer's page had read; and Freenet's own way to give one", () => {
  assert.equal(at(`http://127.0.0.1:7509/v1/contract/web/${KEY}/?auth_state=abc%3D&x=1#/p?auth_state=abc`).url, `freenet:${KEY}/?x=1#/p`);
  assert.equal(at(`https://freenet.org/open#${KEY}/?invitation=ab_c-1`).url, `freenet:${KEY}/?invitation=ab_c-1`);
  assert.equal(at(`https://freenet.org/open#${KEY}`).url, `freenet:${KEY}/`);
  assert.equal(at("https://freenet.org/open").type, "web");
});
test("what is in Craftworks opens in place", () => {
  assert.deepEqual(at(`${SITE}#/board`), { type: "here", hash: "#/board", url: "craftworks:#/board" });
  assert.equal(at(SITE).hash, "#/");
  const page = `#/discover/board/p/did:craftec:${"a".repeat(30)}/abcd1234`;
  assert.equal(at(`http://10.0.0.1:7509/v1/contract/web/${KEY}/${page}`).hash, page);
  assert.equal(at("craftworks:#/note").hash, "#/note");
  assert.equal(appPage("https://example.com/#/x"), null);
});
test("the web", () => {
  assert.equal(at("https://example.com/a?b#c").url, "https://example.com/a?b#c");
  assert.equal(at("example.com/page").url, "https://example.com/page");
  assert.equal(at("www.example.com").url, "https://www.example.com/");
  assert.equal(at("example.com:8080/x").url, "https://example.com:8080/x");
  assert.equal(shown(at("www.example.com")), "example.com");
  assert.match(at("https://раypal.com/").host, /^xn--/); // (letters that look like others: as they are sent)
});
test("an address in a text is drawn in short", () => {
  assert.equal(brief(`http://127.0.0.1:7509/v1/contract/web/${KEY}/a/b?x=1#top`, SITE), "Freenet · 6sKr8YuB…");
  assert.equal(brief("https://example.com/a", SITE), "https://example.com/a");
  assert.equal(brief(`https://www.example.com/${"long/".repeat(20)}`, SITE), "example.com/…");
});
test("words that name another place than the link's say so", () => {
  for (const w of ["paypal.com", "https://paypal.com/login", "Go to PayPal.com!", `freenet:${KEY}`, "(www.paypal.com)"]) assert.equal(elsewhere(w, "https://evil.example/x", SITE), "evil.example", w);
  for (const w of ["evil.example", "https://www.evil.example/other", "the docs", "read this. then that"]) assert.equal(elsewhere(w, "https://evil.example/x", SITE), null, w);
  assert.match(elsewhere(OWN.replace("E", "F"), `http://x/v1/contract/web/${KEY}/`, SITE), /^Freenet · 6sKr8YuB…$/);
});
test("so in a text's HTML", async () => {
  globalThis.document = { createElement: () => ({}), head: { append() {} } };
  globalThis.location = new URL(SITE);
  globalThis.addEventListener ??= () => {};
  const links = await start({ site: SITE, system: async () => null, require: async () => ({}) });
  const md = await (await import("../packages/markdown.js")).start({ require: async n => (n === "links" ? links : { mediaOf: () => null, read: () => null, isFile: () => false }) });
  const a = t => [...md.html(t).matchAll(/<a [^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/g)].map(m => [m[1], m[2]]);
  const long = `https://example.com/${"x".repeat(60)}?a=1&b=2`;
  assert.deepEqual(a(`see ${long} now`), [[long.replace("&", "&amp;"), "example.com/…"]]);
  assert.deepEqual(a(`http://10.0.0.2:7509/v1/contract/web/${KEY}/`), [[`http://127.0.0.1:7509/v1/contract/web/${KEY}/`, "Freenet · 6sKr8YuB…"]]);
  assert.equal(a(`[a site](http://localhost:50509/v1/contract/web/${KEY}/p?a=1&auth_state=xyz#top)`)[0][0], `http://127.0.0.1:7509/v1/contract/web/${KEY}/p?a=1#top`);
  assert.deepEqual(a(`http://localhost:50509/v1/contract/web/${OWN}/#/board`), [["#/board", "Craftworks"]]);
  assert.equal(a("[a page](http://localhost:3000/v1/x?auth_state=1)")[0][0], "http://localhost:3000/v1/x?auth_state=1");
  assert.deepEqual(a(`at freenet:${KEY}/x_y_z here`), [[`http://127.0.0.1:7509/v1/contract/web/${KEY}/x_y_z`, "Freenet · 6sKr8YuB…"]]);
  assert.deepEqual(a("[pay**pal**.com](https://evil.example/) [pay\\pal\\.com](https://evil.example/) [here](https://evil.example/)").map(x => x[1].replace(/<[^>]*>/g, "")), ["paypal.com (evil.example)", "pay\\pal.com (evil.example)", "here"]);
  assert.deepEqual(a(`freenet:${"0".repeat(44)}`), []);
});
test("nothing else is a link", () => {
  for (const t of ["", "hello", "javascript:alert(1)", "JaVaScRiPt:alert(1)", " javascript:alert(1)", "java\nscript:alert(1)", "data:text/html,<script>1</script>", "file:///etc/passwd", "blob:http://x/1", "vbscript:x", "ftp://example.com/", "about:blank", "mailto:a@b.co", "https://google.com@evil.example/", "https://user:pw@example.com/", "https://", "http://exa mple.com", "https://example.com/\u202egnp.exe", "craftworks:javascript:alert(1)", "craftworks:#/a\"onclick=x", "#/a<b", "a@b.co", `https://example.com/${"a".repeat(3000)}`, null, 7])
    assert.equal(at(t), null, String(t).slice(0, 40));
});
test("a site's own name is plain words", () => {
  assert.equal(plainName("  A\n\u202e site \u0000 "), "A site");
  assert.equal([...plainName("x".repeat(500))].length, 120);
});
