// AN ADDRESS IN A SITE (`site-build` href): what becomes a link, and what never does.   node --test tools/site-links.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { href } from "../packages/site-build.js";
const site = { pages: [{ id: "home", name: "Home" }], names: {}, parts: {}, layouts: [], master: {} };
const K = "FDoZfSQC3XiwxiEEtJ7EDyCMMAUFWjMoqiArYvVT658";
const to = `/v1/contract/web/${K}/`;
test("another site on Freenet: the path alone, whatever node it was copied from", () => {
  for (const u of [to, to.slice(0, -1), `http://127.0.0.1:7509${to}`, `http://localhost:7509${to}`, `https://node.example.org${to}`, `http://127.0.0.1:7509${to}?__sandbox=1`]) assert.equal(href(u, site, true), to, u);
  assert.equal(href(`http://127.0.0.1:7509${to}publish-it.html?a=1&__sandbox=1#top`, site, true), `${to}publish-it.html?a=1#top`);
  assert.equal(href(`${to}#/discover/builder`, site, true), `${to}#/discover/builder`);
});
test("nothing else of a node, and nothing hidden", () => {
  for (const u of ["/", "/v1/contract/web/", "/v1/contract/command", "/v1/contract/web/short/", `${to}../../../command`, `//evil.example${to}`, `javascript:alert(1)${to}`, `${to}"><b>`, "data:text/html,x"]) assert.ok(!/javascript|data:|"|\/\/|command/.test(href(u, site, true)) && !/^\/(?!v1\/contract\/web\/\w{40})/.test(href(u, site, true)), `${u} → ${href(u, site, true)}`);
});
test("the web, mail and pages as before", () => {
  assert.equal(href("https://freenet.org", site, true), "https://freenet.org");
  assert.equal(href("mailto:a@b.c", site, true), "mailto:a@b.c");
  assert.equal(href("page:home", site, true), "index.html");
  assert.equal(href("page:nowhere", site, true), "");
});
