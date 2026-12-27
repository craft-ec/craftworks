// BUNDLE, an app: the bundles of each group (yours, or a space's that enables them) — make one, open it: its page
// (`item-page`) with its members of any kind (a video, a book, a post …) in order, its comments, votes, who sees it. Items are added to a bundle from their own page ("Add to a bundle", `item-page`). UI only:
// bundles are `bundles`', how one looks `bundle-view`'s, items `items`'.
export async function mount(ctx, el) {
  const [items, look, theme] = await Promise.all(["items", "bundle-view", "theme"].map(n => ctx.require(n)));
  const where = await ctx.require("where");
  // A FEED as every content app's (owner 10-16: "Bundles should be feed still"): the one feed bar picks and orders
  // what is listed — New paged by Older, the ranked feeds with their period — yours, Following, Discover, a space's.
  const bar = (await ctx.require("feed-bar")).create({ onChange: () => draw(), onMore: () => views.forEach(v => v.refresh()) });
  const { h, back, head } = theme;
  el.innerHTML = `<style>@layer apps {
    .bd { padding: var(--cw-space-3) var(--cw-gutter); display: grid; gap: var(--cw-space-4); }
    .bd .row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
    .bd .said { color: var(--cw-danger); margin: 0; }
  }</style><div class="bd"></div>`;
  const root = el.querySelector(".bd");
  const said = h("p", { className: "said", hidden: true });
  const fail = e => ((said.textContent = ctx.say(e)), (said.hidden = false));

  let at = null;
  // Each screen's changing part is a VIEW (`ctx.view`): read, drawn, drawn again when it changes; stopped on a new route.
  let views = [];
  async function list() {
    const sp = at.space && !at.outside ? at.space : null;
    // DISCOVER (and someone else's, or a space from outside): the bundles they show in public — as every app's.
    // (Following, Friends, Saved, Shared: `where`'s pages, each read by the one feed.)
    const feed = at.following || at.friends || at.saved || at.shared;
    const others = feed || at.who === "discover" || at.who === "person" || at.outside;
    const place = feed ? { feed: true } : at.who === "discover" ? { discover: true } : at.who === "person" ? { by: at.person } : at.outside ? { outside: at.space } : sp ? { board: sp.id } : { by: await (await ctx.require("space")).me() };
    const read = async () => (at.saved ? await at.read({ kinds: ["bundle"] }) : bar.reorder(await (feed ? at.read({ kinds: ["bundle"], sort: bar.sort(), ...bar.options() }) : items.list(place, bar.sort(), "bundle", bar.options()))));
    const href = ref => at.href(`p/${ref}`);
    const make = others ? [] : look.maker(sp, { made: ref => (location.hash = href(ref)), fail });
    const listEl = h("div");
    root.replaceChildren(
      head(at.title ?? "Bundles", { acts: others ? (at.who === "person" ? [h("button", { type: "button", className: "cw-btn primary", textContent: "Follow, message…", onclick: async e => (await ctx.require("person")).open(e.currentTarget, at.person) })] : []) : make }),
      ...(at.saved ? [] : [bar.el()]),
      listEl,
      said,
    );
    views.push(
      ctx.view(listEl, {
        read,
        draw: bs =>
          h(
            "div",
            {},
            look.tiles(bs, { href, by: others }),
            at.saved ? null : bar.older("Older bundles", bs.length),
          ),
        looks: { empty: () => h("div", {}, theme.state(at.saved ? "Nothing saved: “Save” on a bundle keeps it here." : feed ? `Nothing ${bar.span()}: your spaces, the people you follow and your friends make bundles here.` : others ? `No public bundles ${bar.span()}.` : `No bundles ${bar.span()}.`, { icon: "bundle" }), at.saved ? null : bar.older("Older bundles", 0)), loading: () => theme.loading("Reading the bundles…") },
      }),
    );
  }

  const draw = async () => {
    for (const v of views) v.stop();
    views = [];
    said.hidden = true;
    at = await where.of({ kind: "bundle", app: "bundle" });
    const mine = at.who === "mine";
    at.tabs([], { yoursOn: mine && !at.sub });
    root.replaceChildren(theme.loading("Reading the bundles…"));
    const s = at.sub;
    // ONE BUNDLE: the one item page — its members, played and ordered (`bundle-view`), its comments, votes, who sees it,
    // its EDITIONS and copies (item > edition > copy, as every item's) — framed here. (`b/<ref>`: its address before 12-25.)
    const pm = /(?:^|\/)[pb]\/(.+)$/.exec(s);
    if (pm) {
      const bref = decodeURIComponent(pm[1]);
      const page = await (await ctx.require("item-page")).show(bref, { app: "bundle", back: at.base, discover: at.who === "discover", outside: await items.outsideOf(bref) }).catch(e => h("p", { textContent: ctx.say(e) }));
      return root.replaceChildren(back(at.base, "Bundles"), page);
    }
    return list().catch(fail);
  };
  where.onMove(el, () => draw());
  await draw();
}
