// WHAT IS A LINK (`links.parse`): web and Freenet addresses alone, the node's own address left out; nothing that runs.
//   node --test tools/links.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { parse, hrefOf, shown, plainName, appPage } from "../packages/links.js";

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
test("nothing else is a link", () => {
  for (const t of ["", "hello", "javascript:alert(1)", "JaVaScRiPt:alert(1)", " javascript:alert(1)", "java\nscript:alert(1)", "data:text/html,<script>1</script>", "file:///etc/passwd", "blob:http://x/1", "vbscript:x", "ftp://example.com/", "about:blank", "mailto:a@b.co", "https://google.com@evil.example/", "https://user:pw@example.com/", "https://", "http://exa mple.com", "https://example.com/\u202egnp.exe", "craftworks:javascript:alert(1)", "craftworks:#/a\"onclick=x", "#/a<b", "a@b.co", `https://example.com/${"a".repeat(3000)}`, null, 7])
    assert.equal(at(t), null, String(t).slice(0, 40));
});
test("a site's own name is plain words", () => {
  assert.equal(plainName("  A\n\u202e site \u0000 "), "A site");
  assert.equal([...plainName("x".repeat(500))].length, 120);
});
