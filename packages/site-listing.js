// SITE LISTING, a service (`sites` uses it, in the page): A PUBLISHED WEBSITE ON BUILDER'S EVERYONE PAGE, for whoever chose
// that — an ITEM of kind `website`, so its votes, comments, tags and lists are every item's. It says who made the site,
// which its address alone does not (a site has a key of its own): so only its maker's tick puts it there (`sites.show`).
//
// ITS PICTURE is not an image: its first page as a template's file holds one (`site-template`), with small pictures, drawn by
// `site-preview`. Its other pages are there by name only, for its menu.
//
//   const listing = await ctx.require("site-listing");
//   await listing.has(ref)                                  // still there?
//   await listing.put({ site, address, picture, had })  →  ref   // listed, or the one it `had` brought up to date
//   await listing.remove(ref)
export async function start(ctx) {
  const [items, T, M] = await Promise.all(["items", "site-template", "site-master"].map(n => ctx.require(n)));
  // (Each other page as its layout has it, with nothing of its own.)
  function front(site) {
    const bare = ({ kids: _, s: _s, css: _c, ...p }) => M.begin(M.over(site, p), p);
    return { ...site, pages: site.pages.map((p, i) => (i ? bare(p) : p)) };
  }
  const has = async ref => !!(await items.get.strict(ref));
  async function put({ site, address, picture, had = null }) {
    const it = had ? await items.get.strict(had) : null;
    const [ref] = await T.placed([await T.pack(front(site), "site", null, picture)], "public");
    const about = site.pages[0].about ?? "";
    if (!it) return items.submit({ kind: "website", title: site.name, body: about, files: [ref], audience: "public", meta: { address } });
    // (What its maker wrote about it, and its tags, stay.)
    await items.editItem(had, it.body || about, { title: site.name, files: [ref], meta: { ...(it.meta ?? {}), address } });
    return had;
  }
  const remove = async ref => void ((await has(ref)) && (await items.remove(ref)));
  return { has, put, remove };
}
