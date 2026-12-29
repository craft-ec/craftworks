// BUILDER EVERYONE, a component: THE WEBSITES PEOPLE PUBLISHED AND LISTED (`site-listing`), as every app shows what others
// make — everyone's, those of who you follow, a person's, those you saved — and one by itself, with its votes and comments.
//
//   const everyone = (await ctx.require("builder-everyone")).pages({ refresh })   // refresh(): the page drawn again
//   await everyone.list(at)   await everyone.one(at, ref)      // at: `where.of`'s answer → an element
export async function start(ctx) {
  const [theme, items, view, feed, sites] = await Promise.all(["theme", "items", "template-view", "feed-bar", "sites"].map(n => ctx.require(n)));
  const { h, head, back, state } = theme;
  function pages({ refresh }) {
    const bar = feed.create({ onChange: refresh, onMore: refresh });
    const nameOf = at => (at.who === "discover" ? "Websites" : at.title);
    async function list(at) {
      const plain = at.saved || at.shared; // (all of them at once, no feed to choose)
      const got = plain ? await at.read() : bar.reorder(await at.read({ sort: bar.sort(), ...bar.options() }));
      const none = at.saved ? "Nothing saved yet: Save on a website keeps it here." : at.shared ? "Nothing shared yet." : `No websites here ${bar.span()}. Publish one of yours and it can be listed.`;
      const body = got.length ? view.tiles(got, { href: it => at.href(`p/${it.ref}`) }) : got.state?.s === "unknown" ? theme.loading("Looking for websites…") : state(none, { icon: "builder" });
      // (Its `state`: still arriving, it is read again by itself, `ctx.view`.)
      return Object.assign(h("div", { style: "display:contents" }, head(nameOf(at), { sub: at.who === "discover" ? "Made in Builder by people here" : null }), ...(plain ? [] : [bar.el()]), body, ...(plain ? [] : [bar.older("Older websites", got.length)])), { state: got.state });
    }
    // (Its address is its maker's word: only one that is an address at all is opened.)
    async function one(at, ref) {
      const outside = await items.outsideOf(ref);
      const it = await items.get.strict(ref, { outside });
      if (it?.kind === "template") return (location.hash = items.pageOf(ref, "template")), theme.loading("Opening Templates…"); // (they were here for a while)
      const page = await (await ctx.require("item-page")).show(ref, { app: "builder", back: at.base, discover: at.who === "discover", outside, item: it });
      const way = back(at.base, nameOf(at));
      if (it?.kind !== "website" || (items.isNsfw(it) && it.by !== at.me && !(await items.nsfwShown()))) return h("div", { style: "display:contents" }, way, page);
      const url = await sites.urlOf(it.meta?.address);
      const mine = it.by === at.me ? (await sites.list()).find(s => s.listed === ref) : null;
      const acts = [mine && h("a", { className: "cw-btn", href: `#/builder/p/${mine.id}`, textContent: "Edit in Builder" }), url && h("a", { className: "cw-btn primary", href: url, textContent: "Open the website" })].filter(Boolean);
      const look = view.large(it);
      return h("div", { style: "display:contents" }, way, head(it.title || "Untitled", { sub: "Website made in Builder", acts }), url ? h("a", { className: "look", href: url, ariaLabel: `Open ${it.title}` }, look) : h("p", { textContent: "Its address can’t be read, so it can’t be opened from here." }), page);
    }
    return { list, one };
  }
  return { pages };
}
