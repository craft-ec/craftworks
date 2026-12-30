// FIND SPACES, a component: an app's page of the public spaces that have it on (`#/discover/<app>/spaces`; Chat's, whose
// Home is your own messages, `#/discover/chat`). The same page for every app: each space its card — what is newest there
// of this app's kinds (its covers, or the space's own colour), its name, who is in it and how one gets in, what it says
// it is, and Join / Follow / Open (`join-button`). The list is `where.spacesFor`'s, the one list.
//
//   const find = await ctx.require("find-spaces");
//   find.page(host, "audio")      // draws it in the app's place (its menu is `where`'s)
//   find.all(host, { first })     // EVERY public space, whatever apps it has (the Spaces app: onlyabrak 12-30); `first`: the
//                                 // page's first heading. Its views: `stop()`
export async function start(ctx) {
  const [theme, where, space, items, kinds] = await Promise.all(["theme", "where", "space", "items", "kinds"].map(n => ctx.require(n)));
  const { h, icon } = theme;
  document.head.append(h("style", { textContent: `@layer components {
    .cw-find { padding: var(--cw-space-3) var(--cw-gutter) var(--cw-space-5); display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; gap: var(--cw-space-5); }
    .cw-find.part { padding: 0; } /* a part of a page that has its own margins */
    .cw-find .seek { position: relative; flex: 0 1 280px; min-width: 0; }
    .cw-find .seek .cw-i { position: absolute; left: 13px; top: 50%; translate: 0 -50%; color: var(--cw-muted); pointer-events: none; }
    .cw-find .seek input { width: 100%; box-sizing: border-box; padding: 9px 14px 9px 38px; border-radius: var(--cw-radius-pill); }
    .cw-find .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 290px), 1fr)); gap: var(--cw-space-5) var(--cw-space-4); }
    .cw-find .space { display: grid; grid-template-rows: auto 1fr auto; min-width: 0; border-radius: var(--cw-radius); background: var(--cw-chrome); overflow: hidden; }
    /* Its newest covers side by side, or its own colour. */
    .cw-find .art { position: relative; display: flex; height: 124px; overflow: hidden; background: linear-gradient(135deg, var(--of), color-mix(in srgb, var(--of) 62%, #000)); }
    .cw-find .art img { flex: 1 1 0; min-width: 0; height: 100%; object-fit: cover; transition: transform .25s; }
    .cw-find .art:hover img { transform: scale(1.04); }
    .cw-find .art > .cw-i { position: absolute; right: -14px; bottom: -22px; width: 116px; height: 116px; color: #fff; opacity: .2; }
    .cw-find .what { display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; gap: 4px; padding: 0 var(--cw-space-4); min-width: 0; }
    .cw-find .what > .cw-face { justify-self: start; position: relative; margin: -28px 0 4px; box-shadow: 0 0 0 4px var(--cw-chrome); }
    .cw-find .name { color: var(--cw-fg); text-decoration: none; font-size: var(--cw-text-lg); font-weight: 650; line-height: 1.25; letter-spacing: -.01em; overflow-wrap: anywhere; }
    .cw-find .name:hover { text-decoration: underline; }
    .cw-find .what p { margin: 0; color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-find .what p.about { color: var(--cw-fg); display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
    .cw-find .what p.new:not([hidden]) { display: flex; gap: .3em; white-space: nowrap; }
    .cw-find .what p.new a { min-width: 0; overflow: hidden; text-overflow: ellipsis; color: inherit; font-weight: 600; text-decoration: none; }
    .cw-find .what p.new a:hover { text-decoration: underline; }
    .cw-find .do { padding: var(--cw-space-4); }
    @media (max-width: 640px) { .cw-find .seek { flex: 1 1 100%; } .cw-find .grid { gap: var(--cw-space-4); } }
}` }));

  const JOIN = { anyone: "anyone can join", ask: "ask to join" };
  // WHAT IS NEWEST in them, of this app's kinds: the public feed's own read.
  async function newest(app) {
    const domains = ctx.apps.find(a => a.route === `/${app}`)?.needs ?? [];
    const ks = domains.flatMap(d => kinds.inDomain(d));
    if (!ks.length) return [];
    const all = await items.feed.strict({ home: true }, { kinds: ks, sort: "new", window: "all" });
    return ctx.stated(all.filter(it => spaceOf(it)), all.state);
  }
  const spaceOf = it => /^space:([0-9a-f]{64})\//.exec(it.ref)?.[1] ?? null;
  const coverOf = it => it.files?.find(f => f?.preview)?.preview ?? null;

  function page(host, app) {
    const name = ctx.apps.find(a => a.route === `/${app}`)?.name ?? app;
    return draw(host, app, { head: box => theme.head("Find spaces", { sub: `Public spaces with ${name}`, acts: [box] }), empty: `No public space has ${name} yet.` });
  }
  function all(host, { first = false } = {}) {
    const title = "Public spaces", sub = "Every space anyone can see.";
    const head = box => (first ? theme.head(title, { sub, acts: [box] }) : h("header", { className: "cw-head" }, h("div", {}, h("h2", { textContent: title }), h("p", { textContent: sub })), box));
    return draw(host, null, { head, empty: "There is no public space yet." });
  }
  // (`app` null: every public space, none read for what is newest in it.)
  function draw(host, app, { head, empty }) {
    const seek = h("input", { type: "search", placeholder: "Find a space by name", ariaLabel: "Find a space by name", oninput: () => narrow() });
    const box = h("label", { className: "seek", hidden: true }, icon("search"), seek);
    const body = h("div", {});
    const behind = h("div", { hidden: true });
    host.replaceChildren(h("div", { className: `cw-find${app ? "" : " part"}` }, head(box), body), behind);
    // (By name, among those shown; nothing is asked again.)
    const none = h("div", { hidden: true }, theme.state("No space here has that name."));
    const narrow = () => {
      const q = seek.value.trim().toLowerCase();
      const cards = [...body.querySelectorAll(".space")];
      for (const c of cards) c.hidden = !c.dataset.name.includes(q);
      none.hidden = !cards.length || cards.some(c => !c.hidden);
    };
    let fresh = new Map(); // space id → its newest items here
    const wasIn = new Map(); // space id → in it when this page first showed it
    const parts = new Map(); // space id → what is drawn of them
    const fill = () => {
      for (const [id, { art, line }] of parts) {
        const its = fresh.get(id) ?? [];
        const covers = its.map(coverOf).filter(Boolean).slice(0, 3);
        art.replaceChildren(...(covers.length ? covers.map(src => h("img", { src, alt: "", loading: "lazy" })) : [icon(app ?? "spaces")]));
        line.hidden = !its.length;
        if (its.length) line.replaceChildren(h("span", { textContent: "Newest:" }), h("a", { href: `#/discover/${app}/p/${its[0].ref}`, textContent: its[0].title || "untitled" }), h("span", {}, "· ", theme.time(its[0].at)));
      }
    };
    // (A view of its own, drawn into the cards: they never wait for it, and it is read again while it arrives.)
    const news = app && ctx.view(behind, {
      read: () => newest(app),
      draw: its => {
        fresh = new Map();
        for (const it of its) fresh.set(spaceOf(it), [...(fresh.get(spaceOf(it)) ?? []), it]);
        fill();
        return h("div", {});
      },
      looks: { loading: () => h("div", {}), empty: () => h("div", {}), notRead: () => h("div", {}), failed: () => h("div", {}) },
    });
    async function card({ d, pr, inIt, n }) {
      const shown = space.shown(d);
      const policy = await pr.policy("", "join");
      // (Not in it: where the app shows it to anyone, else its own page — what it is, what opens from outside, Join.)
      const there = app ? `#/s/${d.id}/${app}` : `#/s/${d.id}`;
      const href = !inIt && (!app || app === "chat") ? `#/spaces/${d.id}` : there;
      const about = String((await pr.config("space", "about", "")) ?? "").trim();
      const pic = theme.face(shown, d.id, { size: 56, square: true });
      const art = h("a", { className: "art", href, tabIndex: -1, ariaHidden: "true" });
      const line = h("p", { className: "new", hidden: true });
      parts.set(d.id, { art, line });
      const join = await (await ctx.require("join-button")).control(d, { open: there, policy });
      const el = h("article", { className: "space" }, art,
        h("div", { className: "what" }, pic, h("a", { className: "name", href }, ...theme.named(shown)), h("p", { textContent: [n ? `${n} member${n === 1 ? "" : "s"}` : null, inIt ? "you are in it" : (JOIN[policy] ?? "by invite")].filter(Boolean).join(" · ") }), about ? h("p", { className: "about", textContent: about }) : null, line),
        h("div", { className: "do" }, join));
      el.style.setProperty("--of", pic.style.getPropertyValue("--of"));
      el.dataset.name = shown.toLowerCase();
      return el;
    }
    const list = ctx.view(body, {
      // (Whether this person is in each, and how many are, read with it: one just joined is drawn so.)
      read: async () => {
        const [list, mine] = await Promise.all([where.spacesFor(app), space.mine()]);
        const out = await Promise.all(list.map(async x => ({ ...x, inIt: mine.some(s => s.id === x.d.id), n: (await x.pr.members()).length })));
        for (const x of out) if (!wasIn.has(x.d.id)) wasIn.set(x.d.id, x.inIt);
        return ctx.stated(out, list.state);
      },
      draw: async list => {
        parts.clear();
        // (Those to be found first, the ones this person was in already after them; one joined here stays where it is.)
        const cards = await Promise.all([...list].sort((a, b) => wasIn.get(a.d.id) - wasIn.get(b.d.id)).map(x => ctx.optional("find-spaces: a space", card(x), () => null)));
        box.hidden = list.length < 7;
        fill();
        return h("div", {}, h("div", { className: "grid" }, ...cards), none);
      },
      looks: { empty: () => theme.state(empty) },
    });
    return { stop: () => [news, list].forEach(v => v?.stop()) };
  }
  return { page, all };
}
