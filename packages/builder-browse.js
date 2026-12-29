// BUILDER BROWSE, a component: TEMPLATES in Builder (`#/builder/templates`, `#/discover/builder`, …/p/<ref>) — the lists of them, the
// page of one, and using it. UI only: they are items (`site-template`), how one looks `template-view`'s, the app's own
// addresses and new websites `builder`'s, which gives this what it draws with.
//
//   const t = (await ctx.require("builder-browse")).pages({ said, fail, begin, at, again })   // at(): `where.of`'s answer now
//   await t.list()   await t.one(ref)   await t.toBegin(() => name)   // those to begin a new website from
export async function start(ctx) {
  const [theme, T, look, items, sites, feed] = await Promise.all(["theme", "site-template", "template-view", "items", "sites", "feed-bar"].map(n => ctx.require(n)));
  const { h, head, state } = theme;
  function pages({ said, fail, begin, at, again }) {
    const bar = feed.create({ onChange: again, onMore: again });
    // A WEBSITE BEGUN from one: a copy, with everything in it.
    async function beginFrom(it, name = "") {
      const { site, blobs } = await T.open(it);
      await begin({ ...site, name: name || site.name }, blobs);
    }
    // (For a new website: yours and those you saved, to press; the rest a page away.)
    async function toBegin(name) {
      const read = src => ctx.optional("builder: templates", T.lists(src, "site"), () => []);
      const all = [...new Map((await Promise.all([read({ yours: true }), read({ saved: true })])).flat().map(it => [it.ref, it])).values()];
      const more = h("a", { className: "cw-btn", href: "#/discover/builder", textContent: "Templates people share" });
      return [head("Or from a template", { acts: [more] }), all.length ? look.tiles(all, { pick: it => ((said.textContent = "Making it…"), beginFrom(it, name()).then(null, fail)) }) : h("p", { style: "margin:0;color:var(--cw-muted)", textContent: "Those you make or save are listed here." })];
    }
    async function list() {
      const own = at().sub === "templates";
      const read = async () => (own ? T.lists({ yours: true }) : at().saved ? at().read({ kinds: ["template"] }) : bar.reorder(await at().read({ kinds: ["template"], sort: bar.sort(), ...bar.options() })));
      const all = await read();
      const none = own ? "Templates you make are kept here. To make one, open a website and press “Save as a template” on its Site tab. One layout or one section can be a template too." : at().saved ? "Nothing saved yet: Save on a template keeps it here." : `No templates here ${bar.span()}.`;
      const href = it => at().href(`p/${it.ref}`);
      return h("div", { style: "display:contents" }, head(own ? "Your templates" : at().who === "discover" ? "Website templates" : at().title, { sub: own ? "" : "Websites, layouts and sections to begin from" }), ...(own || at().saved ? [] : [bar.el()]),
        all.length ? look.tiles(all, { href, by: !own }) : all.state?.s === "unknown" ? theme.loading("Looking for templates…") : state(none, { icon: "builder" }), ...(own || at().saved ? [] : [bar.older("Older templates", all.length)]), said);
    }
    // USING ONE: a website made from it, or a layout or a section put in one of yours.
    async function using(it) {
      const go = h("button", { type: "button", className: "cw-btn primary" });
      const press = (label, run, words) => ((go.textContent = label), (go.onclick = () => ((said.textContent = ""), theme.action(go, run, words)().then(null, fail))), go);
      if (at().guest) return [press("Log in to use it", async () => (await ctx.require("space")).loginNeeded(), { busy: "Log in to use it", done: "Log in to use it" })];
      const what = T.whatOf(it);
      if (what === "site") return [press("Make a website from it", () => beginFrom(it), { busy: "Making it…", done: "Made ✓" })];
      const mine = await sites.list();
      if (!mine.length) return [h("a", { className: "cw-btn primary", href: "#/builder/new", textContent: "Make a website first" })];
      const to = h("select", { style: "max-width:280px", ariaLabel: "The website" }, ...mine.map(s => h("option", { value: s.id, textContent: s.name })));
      return [press(`Add this ${what} to`, async () => (await (await ctx.require("builder-editor")).addTo(to.value, await T.open(it), it.title), (location.hash = `#/builder/p/${to.value}`)), { busy: "Adding it…", done: "Added ✓" }), to];
    }
    async function one(ref) {
      const outside = await items.outsideOf(ref);
      const it = await items.get.strict(ref, { outside });
      const page = await (await ctx.require("item-page")).show(ref, { app: "builder", back: at().base, discover: at().who === "discover", outside, item: it });
      const to = at().who === "mine" ? ["#/builder/templates", "Your templates"] : [at().base, at().who === "discover" ? "Website templates" : at().title];
      // (Adult content, hidden: the page asks first, and how it looks is not shown above it.)
      const hidden = it && items.isNsfw(it) && !(await items.nsfwShown());
      if (!it || hidden) return h("div", { style: "display:contents" }, theme.back(...to), page);
      return h("div", { style: "display:contents" }, theme.back(...to), head(it.title, { sub: look.nameOf(it), acts: await using(it) }), said, look.large(it), page);
    }
    return { list, one, toBegin };
  }
  return { pages };
}
