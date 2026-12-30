// GUIDE, a service: THE WEBSITES THAT EXPLAIN CRAFTWORKS, by group — what the app browser's Guide tab lists. The list is
// kept on the Craftworks guide website itself (onlyabrak, 12-30: "something that can be updated without the need to publish
// Craftworks"): its page "Guides", published again, is the new list. Only its owner can: its address is its key's.
//
//   const guide = await ctx.require("guide");
//   guide.list()          // [{ name, sites: [{ name, line, href }] }]: at once, the last read here, else the one below
//   await guide.read()    // read again; true: it is another list than before
//
// THAT PAGE, made in Builder and read by anyone as it stands: a heading 2 is a group; under it, for each website, a heading 3
// (its name), a paragraph (a line about it) and a button to it. Everything else on it is passed over.
// NOTHING OF IT IS TRUSTED: names and lines are taken as plain words, and only Freenet addresses are links.

// THE GUIDE WEBSITE's address (published by onlyabrak, 12-30); null: only the list below.
export const SITE = "By2wiSwSXUP2mue4BPopoDQ5xeBZY3ELpw2L32W1PB7o";
const PAGE = "/guides.html";
// THE LIST UNTIL ONE IS READ, or where the website cannot be found: the websites there are.
export const FIRST = [
  { name: "Utilities", sites: [{ name: "Builder", line: "Make your own website without code, step by step.", key: "FDoZfSQC3XiwxiEEtJ7EDyCMMAUFWjMoqiArYvVT658" }] }, // (Builder's own foot line opens it too: `CREDIT` in site-build.js)
];
const words = (t, most) => {
  const all = [...String(t ?? "").replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim()];
  return all.length > most ? `${all.slice(0, most - 1).join("").trim()}…` : all.join("");
};

// THE PAGE AS A LIST (pure): `doc` a document, `keyOf(address)`: a Freenet site's key and path, or null.
export function listOf(doc, keyOf) {
  const groups = [];
  let group = null, site = null;
  for (const e of doc.querySelectorAll("h2, h3, p, a[href]")) {
    const tag = e.localName;
    if (tag === "h2") (groups.push((group = { name: words(e.textContent, 40), sites: [] })), (site = null));
    else if (!group) continue;
    else if (tag === "h3") site = { name: words(e.textContent, 60), line: "" };
    else if (!site) continue;
    else if (tag === "p" && !site.line) site.line = words(e.textContent, 160);
    if (tag !== "a" || !site?.name || e.closest("h2, h3, p")) continue; // (a link in the words is no website of the list)
    const to = keyOf(e.getAttribute("href"));
    if (to && group.sites.length < 40) (group.sites.push({ ...site, ...to }), (site = null)); // (the first link is where it is)
  }
  return groups.filter(g => g.name && g.sites.length).slice(0, 20);
}

export async function start(ctx) {
  const links = await ctx.require("links");
  const at = { site: SITE }; // (a test's nodes have a website of their own)
  let now = FIRST;
  const keyOf = u => {
    const l = links.parse(u);
    return l?.type === "freenet" ? { key: l.key, path: l.path } : null;
  };
  const hrefOf = ({ key, path = "/" }) => links.hrefOf({ type: "freenet", key, path });
  const list = () => [
    ...(at.site ? [{ name: "Start here", sites: [{ name: "Craftworks", line: "What Craftworks is, and what you can do with it.", href: hrefOf({ key: at.site }) }] }] : []),
    ...now.map(g => ({ name: g.name, sites: g.sites.map(({ name, line, ...to }) => ({ name, line, href: hrefOf(to) })) })),
  ];
  // (A website not found, or its page without a list: what is known stays.)
  let reading = null;
  const read = () => (reading ??= again().finally(() => (reading = null)));
  async function again() {
    if (!at.site) return false;
    const doc = await ctx.optional("guide: the website's list", links.pageOf({ key: at.site, path: PAGE }), () => null);
    const got = doc ? listOf(doc, keyOf) : [];
    const other = !!got.length && JSON.stringify(got) !== JSON.stringify(now);
    if (other) now = got;
    return other;
  }
  return { list, read, at };
}
