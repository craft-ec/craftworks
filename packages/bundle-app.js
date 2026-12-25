// BUNDLE, an app: the bundles of each group (yours, or a space's that enables them) — make one, open it: its members
// of any kind (a video, a book, a post …) in order, moved up or down, taken out; its own page (comments, votes, who
// sees it) one link away. Items are added to a bundle from their own page ("Add to a bundle", `item-page`). UI only:
// bundles are `bundles`', items `items`'.
export async function mount(ctx, el) {
  const [bundles, items, kinds, cards, theme] = await Promise.all(["bundles", "items", "kinds", "cards", "theme"].map(n => ctx.require(n)));
  const where = await ctx.require("where");
  // A FEED as every content app's (owner 10-16: "Bundles should be feed still"): the one feed bar picks and orders
  // what is listed — New paged by Older, the ranked feeds with their period — yours, Following, Discover, a space's.
  const bar = (await ctx.require("feed-bar")).create({ onChange: () => draw() });
  const { h, icon, row, back, head } = theme;
  const directory = await ctx.require("directory");
  el.innerHTML = `<style>@layer apps {
    .bd { padding: var(--cw-space-3) var(--cw-gutter); display: grid; gap: var(--cw-space-4); }
    .bd .row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
    .bd .none { color: var(--cw-muted); }
    .bd .said { color: var(--cw-danger); margin: 0; }
    /* A BUNDLE: a stack, its size on it. */
    .bd .tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 230px), 1fr)); gap: var(--cw-space-5) var(--cw-space-4); }
    .bd .tile { display: grid; gap: 2px; color: inherit; text-decoration: none; min-width: 0; }
    .bd .tile .stack { position: relative; aspect-ratio: 16 / 9; margin: 8px 0 6px; border-radius: var(--cw-radius); background: var(--cw-accent-soft); color: var(--cw-accent); display: grid; place-items: center; font-size: 2.2rem; box-shadow: 0 -4px 0 -1px var(--cw-bg), 0 -5px 0 -1px var(--cw-line), 0 -8px 0 -3px var(--cw-bg), 0 -9px 0 -3px var(--cw-line); }
    .bd .tile .stack span { position: absolute; right: 8px; bottom: 8px; font-size: var(--cw-text-xs); font-weight: 600; background: var(--cw-bg); color: var(--cw-fg); border-radius: var(--cw-radius-sm); padding: 2px 8px; }
    .bd .tile b { font-weight: 600; overflow-wrap: anywhere; }
    .bd .tile:hover b { color: var(--cw-accent); }
    .bd .tile small { color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .bd .one { display: grid; gap: var(--cw-space-3); max-width: 860px; }
    .bd ol { list-style: none; margin: 0; padding: 0; counter-reset: n; }
    .bd li { display: flex; align-items: center; gap: var(--cw-space-1); counter-increment: n; }
    .bd li::before { content: counter(n); width: 1.6em; text-align: right; color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .bd li .cw-row { flex: 1; min-width: 0; }
    .bd li .end-tools { display: flex; }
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
    const read = async () => (at.saved ? await at.read({ kinds: ["bundle"] }) : bar.reorder(await (feed ? at.read({ kinds: ["bundle"], sort: bar.sort(), ...bar.options() }) : items.list(place, bar.sort(), "bundle", bar.options())))).map(b => ({ ref: b.ref, title: b.title || "untitled", members: Array.isArray(b.meta?.members) ? b.meta.members : [], item: b }));
    // WHO SEES a new one: in your space just you, or anyone (public — listed in Discover); in a shared space its members,
    // or anyone.
    const who = h("select", { ariaLabel: "Who sees it" }, ...(sp ? [["members", "Its members"], ["public", "Anyone (public)"]] : [["private", "Only you"], ["public", "Anyone (public)"]]).map(([v, t]) => h("option", { value: v, textContent: t })));
    const make = h("button", {
      type: "button",
      className: "cw-btn primary",
      onclick: async e => {
        const name = await theme.ask(e.currentTarget, { text: "The bundle's name", value: "", ok: "Make it" });
        if (name) await bundles.make(name, sp, { audience: who.value }).then(ref => (location.hash = at.href(`b/${encodeURIComponent(ref)}`)), fail);
      },
    }, icon("plus"), " New bundle");
    const listEl = h("div");
    root.replaceChildren(
      head(at.title ?? "Bundles", { acts: others ? (at.who === "person" ? [h("button", { type: "button", className: "cw-btn primary", textContent: "Follow, message…", onclick: async e => (await ctx.require("person")).open(e.currentTarget, at.person) })] : []) : [who, make] }),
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
            h("div", { className: "tiles" }, ...bs.map(b =>
              h("a", { className: "tile", href: at.href(`b/${encodeURIComponent(b.ref)}`) },
                h("div", { className: "stack" }, icon("bundle"), h("span", { textContent: `${b.members.length} item${b.members.length === 1 ? "" : "s"}` })),
                h("b", { textContent: b.title }),
                h("small", {}, others ? directory.nameEl(b.item.by) : null, `${others ? " · " : ""}${theme.when(b.item.at)}${b.item?.audience === "public" || b.item?.pub ? " · public" : ""}`)))),
            at.saved ? null : bar.older("Older bundles", bs.length),
          ),
        looks: { empty: () => h("div", {}, theme.state(at.saved ? "Nothing saved: “Save” on a bundle keeps it here." : feed ? `Nothing ${bar.span()}: your spaces, the people you follow and your friends make bundles here.` : others ? `No public bundles ${bar.span()}.` : `No bundles ${bar.span()}.`), at.saved ? null : bar.older("Older bundles", 0)), loading: () => theme.loading("Reading the bundles…") },
      }),
    );
  }

  async function one(bref) {
    const meId = await (await ctx.require("space")).me();
    const mineHere = at.who === "mine" || (at.who === "space" && !at.outside);
    const body = h("div");
    root.replaceChildren(back(at.base, "Bundles"), body, said);
    const v = ctx.view(body, {
      read: async () => {
        const b = (mineHere ? (await bundles.of(at.space && !at.outside ? at.space : null)).find(x => x.ref === bref) : null) ?? (await items.get(bref, { outside: await items.outsideOf(bref) }).then(it => (it ? { ref: it.ref, title: it.title, members: it.meta?.members ?? [], item: it } : null)));
        return b ? { b, got: await Promise.all(b.members.map(r => items.get(r))) } : null;
      },
      empty: d => !d,
      looks: { empty: "Not found.", loading: () => theme.loading("Reading the bundle…") },
      draw: ({ b, got }) => drawOne(bref, b, got, mineHere, meId, () => v.refresh()),
    });
    views.push(v);
  }
  // The icon of each domain with no picture of its own.
  const APP = { video: "video", audio: "audio", image: "image", book: "book", text: "board", note: "note", document: "docs", wiki: "wiki", vote: "vote", bundle: "bundle", form: "form", caption: "caption" };
  function drawOne(bref, b, got, mineHere, meId, again) {
    const rows = b.members.map((ref, i) => {
      const it = got[i];
      // (Only its author changes a bundle: the tools are theirs.)
      const tools = !mineHere || b.item?.by !== meId
        ? null
        : h(
            "span",
            { className: "end-tools" },
            h("button", { type: "button", className: "cw-btn icon", title: "Move up", ariaLabel: "Move up", disabled: !i, onclick: () => bundles.move(bref, ref, -1).then(again, fail) }, icon("arrowup")),
            h("button", { type: "button", className: "cw-btn icon", title: "Move down", ariaLabel: "Move down", disabled: i === b.members.length - 1, onclick: () => bundles.move(bref, ref, 1).then(again, fail) }, icon("arrowdown")),
            h("button", { type: "button", className: "cw-btn icon", title: "Take out", ariaLabel: "Take out", onclick: () => bundles.drop(bref, ref).then(again, fail) }, icon("close")),
          );
      if (!it) return h("li", {}, row({ pic: icon("lock"), name: "Not available to you" }), tools);
      const pic = it.files?.find(x => x.preview)?.preview;
      const name = it.title || String(it.body ?? "").slice(0, 60) || "Untitled";
      return h("li", {}, row({ pic: pic ? h("img", { src: pic, alt: "" }) : icon(APP[kinds.domain(it.kind)] ?? "file"), name, sub: [`${kinds.of(it.kind)?.label ?? it.kind} · `, directory.nameEl(it.by)], href: items.pageOf(ref, it.kind) }), tools);
    });
    return h(
      "div",
      { className: "one" },
      head(b.title || "Untitled", { sub: `${b.members.length} item${b.members.length === 1 ? "" : "s"}${b.item?.audience === "public" || b.item?.pub ? " · public" : ""}`, acts: [h("a", { className: "cw-btn", href: items.pageOf(bref, "bundle") }, icon("comment"), "Comments and sharing")] }),
      rows.length ? h("ol", {}, ...rows) : theme.state("Nothing in it yet. Open any item, and choose “Add to a bundle” from its ⋯ menu."),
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
    // A BUNDLE's OWN PAGE (`…/p/<ref>`): the one item page — its comments, votes, who sees it, its EDITIONS and copies
    // (item > edition > copy, as every item's) — framed here, with the way back to its members.
    const pm = /(?:^|\/)p\/(.+)$/.exec(s);
    if (pm) {
      const bref = decodeURIComponent(pm[1]);
      const page = await (await ctx.require("item-page")).show(bref, { app: "bundle", back: at.base, discover: at.who === "discover" }).catch(e => h("p", { textContent: ctx.say(e) }));
      return root.replaceChildren(back(at.href(`b/${encodeURIComponent(bref)}`), "Its items"), page);
    }
    return (s.startsWith("b/") ? one(decodeURIComponent(s.slice(2))) : list()).catch(fail);
  };
  where.onMove(el, () => draw());
  await draw();
}
