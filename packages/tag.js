// TAG, a page: everything tagged `#<tag>` (`#/tag/<tag>`) — every kind, the same look as anywhere (`cards`), from
// what this person reads (the spaces they are in, whom they follow) and all that is public (the tag's own list). A TAG
// is an item's own, its author's (`items.tagsOf`: what it is, for everyone); what one's settings hide by its rating stays hidden
// (`items.list`). FOLLOWED here (`tags`), its new public posts are in Following. `#/tag`: this person's tags, and a finder.
export async function mount(ctx, el) {
  const [items, cards, actions, theme, kinds, tags, space] = await Promise.all(["items", "cards", "actions", "theme", "kinds", "tags", "space"].map(n => ctx.require(n)));
  const feedBar = await ctx.require("feed-bar");
  const me = await space.me();
  const h = theme.h;
  // Every kind that stands on its own and has a look (a channel is a place, a folder Drive's, a delegation Vote's record).
  const shown = kinds.all().filter(k => !["channel", "folder", "delegation", "request"].includes(k));
  // WHICH KIND (the bar's own filter): the domains a tag is used in.
  const some = [["post", "Posts", ["post"]], ...[["video", "Videos"], ["audio", "Audio"], ["image", "Images"], ["book", "Books"]].map(([d, label]) => [d, label, kinds.inDomain(d)])];
  const bar = feedBar.create({ onChange: () => draw(), onMore: () => results?.refresh(), kinds: some.map(([id, label]) => ({ id, label })) }); // (both: below)
  const tagNow = () => items.normalTags(decodeURIComponent(String(ctx.sub ?? "").split("/")[0] ?? ""))[0] ?? "";
  el.innerHTML = `
    <style>@layer apps {
      .tg { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-3); padding: var(--cw-space-3) var(--cw-gutter); }
      .tg .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 260px), 1fr)); gap: var(--cw-space-3); align-items: start; }
      .tg .find { max-width: 420px; }
    }</style>
    <div class="tg"><div class="top"></div><div class="controls"></div><div class="results"></div></div>`;
  const [top, controls, grid] = [".top", ".controls", ".results"].map(s => el.querySelector(s));
  // THE RESULTS: a VIEW (`ctx.view` — loading, empty, redrawn when what it read changes); the tag's own cards.
  const cardsOf = feedBar.keeper();
  // (Made for a tag, and let go where none is named.)
  let results = null;
  const begin = () => ctx.view(grid, {
    read: async () => {
      const tag = tagNow();
      const ks = some.find(([id]) => id === bar.kind())?.[2] ?? shown;
      // (All this person may open, public or theirs: ONE feed, one ranking.)
      return bar.reorder(await items.feed({ open: true }, { kinds: ks, sort: bar.sort(), tag, ...bar.options() }));
    },
    draw: list =>
      h(
        "div",
        {},
        h("div", { className: "grid" }, ...cardsOf(list, p => {
          const open = () => (location.hash = items.pageOf(p.ref, p.kind));
          return cards.card(p, { open, actions: [actions.bar(p, { open, changed: () => results?.refresh(), removed: () => results?.refresh() })] });
        })),
        bar.older("Older", list.length),
      ),
    looks: { empty: () => h("div", {}, theme.state(`Nothing tagged #${tagNow()} ${bar.span()}.`, { icon: "tag" }), bar.older("Older", 0)), loading: () => theme.loading(`Finding #${tagNow()}…`) },
  });
  const linked = t => `#/tag/${encodeURIComponent(t)}`;
  // NO TAG NAMED: this person's, and any other found by its name.
  async function finder() {
    const mine = me ? await ctx.optional("tag: yours", tags.yours(), () => []) : [];
    const input = h("input", { type: "search", ariaLabel: "Find a tag", placeholder: "Find a tag", autocomplete: "off" });
    top.replaceChildren(theme.head("Tags", { sub: "What posts, articles, videos and everything else are about" }));
    controls.replaceChildren(...[tags.bar("tag", { mine, href: t => (t ? linked(t) : "#/tag"), chosen: me ? () => finder() : null })].filter(Boolean));
    grid.replaceChildren(h("form", { className: "find", onsubmit: e => { e.preventDefault(); const [t] = items.normalTags(input.value); if (t) location.hash = linked(t); } }, tags.suggesting(input, { one: true, picked: t => (location.hash = linked(t)) })));
  }
  async function draw() {
    const tag = tagNow();
    if (!tag) return void (results?.stop(), (results = null), await finder());
    const on = me ? (await ctx.optional("tag: yours", tags.yours(), () => [])).includes(tag) : false;
    if (tag !== tagNow()) return;
    top.replaceChildren(theme.head(`#${tag}`, { acts: me && kinds.wordTags([tag]).length ? [tags.followButton(tag, on)] : [] }));
    controls.replaceChildren(bar.el());
    results ? await results.refresh() : (results = begin());
  }
  await draw();
  (await ctx.require("where")).onMove(el, () => draw());
}
