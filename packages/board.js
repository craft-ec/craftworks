// BOARD, a page: posts, Reddit-style, CONFINED to the place open (the spaces panel). In a SHARED space
// (`#/s/<space>/board`): its own posts only — its members post, its roles and moderation apply. In the PERSONAL space
// (`#/board`): your own posts, your profile (public: what your followers read); another person's profile is
// `#/board/u/<did>`; and the FEED (`#/board/feed`: the personal view gathers — the boards of every space you are in,
// and the profiles you follow). A POST with its comment tree: `…/board/p/<ref>`; CREATE: `…/board/submit`. As Grid's:
// a FEED — New (by date, a month at a time, older as the end is scrolled to), Hot, Best, Rising or Top (votes or
// comments) over TODAY, THIS WEEK or THIS MONTH, their counts over the same window — and a SORT reordering what is
// shown. What is read is that window of the board, never all of it.
// Any list by one TAG: `…/t/<tag>` (`tags`: the chips over it, and on Everyone a row of the newest of each of yours).
// UI only: posts are `posts`', names `directory`'s, and a name opens the one `person` menu (follow; in a space, its
// role and removal). The space itself (its members, settings, invites) is its Home's.
export async function mount(ctx, el) {
  // WHERE it is — its spaces — shown as this app chooses (`places`: a subtle group line).
  const [posts, directory, person, theme, space, roles, cards] = await Promise.all(["items", "directory", "person", "theme", "space", "roles", "cards"].map(n => ctx.require(n)));
  const me = await space.me();
  // The FEED BAR (shared by every content app, as Grid's): the feed, its window, and a sort of what is shown.
  const feedBar = await ctx.require("feed-bar");
  const tags = await ctx.require("tags");
  const bar = feedBar.create({ onChange: () => draw(), onMore: () => listView?.refresh() });
  // WHERE Board is (`where`: the one reading of an address — yours, a space's, a person's, Discover), read at each draw.
  const whereCap = await ctx.require("where");
  let at = await whereCap.of({ kind: "post", app: "board" });
  const discovering = () => at.who === "discover";
  const base = () => at.base;
  // The route: what is shown.
  // (`…/t/<tag>`, in any of its lists: those with that tag alone.)
  const parted = () => { const m = /^(?!p\/)(?:(.*)\/)?t\/([^/]+)$/.exec(at.sub); return m ? { s: m[1] ?? "", tag: decodeURIComponent(m[2]).toLowerCase() } : { s: at.sub, tag: null }; };
  const route = () => ({ ...routeOf(parted().s), tag: parted().tag });
  const routeOf = s => {
    // DISCOVER (the public view): every public board, one space's (`b/<id>`), or a public post (`p/<ref>`).
    if (discovering()) {
      // A public board's composer, for one not in it whose policy lets anyone post.
      const sub = /^b\/([0-9a-f]{64})\/submit$/.exec(s);
      if (sub) return { pub: sub[1], board: sub[1], submit: true };
      if (s.startsWith("b/")) return { pub: s.slice(2) };
      if (s.startsWith("p/")) return { post: s.slice(2), pub: s.slice(2).match(/^space:([0-9a-f]{64})\//)?.[1] };
      return { discover: true };
    }
    const inSpace = at.space ? { board: at.space.id } : {};
    if (s.startsWith("p/")) return { ...inSpace, post: s.slice(2) };
    if (s === "submit" && !at.others) return { ...inSpace, submit: true };
    // Following, Friends, Saved, Shared: `where`'s pages, each read by the one feed (`at.read`).
    if (at.saved || at.following || at.friends || at.shared) return { via: true, saved: at.saved };
    if (at.who === "person") return { by: at.person };
    return at.space ? inSpace : { by: me };
  };
  // The top bar: its sub-pages — the posts, and Create post.
  const setActions = async w => {
    // THE TABS (`where`'s, in every app's order): Your posts · Feed · Create post · Discover — a space's: Posts and
    // Create post; a person's: none. Each lit only on its own page.
    const page = !w.post && !w.submit && !w.via;
    at.tabs(
      [
      ],
      { yoursOn: page && w.by === me, create: { label: "Post", href: at.space ? `${base()}/submit` : "#/board/submit", on: !!w.submit } },
    );
  };
  el.innerHTML = `
    <style>@layer apps {
      /* ONE COLUMN, edge to edge: whose board it is, then its posts as a wall of tiles. */
      .bd { display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; gap: var(--cw-space-4); padding: var(--cw-space-3) var(--cw-gutter) var(--cw-space-5); }
      .bd .wall { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 330px), 1fr)); column-gap: var(--cw-space-4); grid-auto-rows: 8px; }
      /* (Each tile as tall as what it holds, the next one close under it: its rows counted as it is drawn: wallOf.) */
      .bd .wall > * { align-self: start; }
      .bd > div:empty { display: none; }
      .bd > .read { width: 100%; max-width: 760px; margin-inline: auto; box-sizing: border-box; }
      /* A SPACE's board: its colour, its face, who is in it. */
      .bd .top { border-radius: var(--cw-radius); background: var(--cw-chrome); overflow: clip; display: grid; grid-template-columns: minmax(0, 1fr); }
      .bd:has(.cw-state > .cw-btn.primary) .top .cw-btn.primary[href$="/submit"] { display: none; }
      .bd .top .band { height: 92px; background: linear-gradient(120deg, var(--of), color-mix(in srgb, var(--of) 55%, #000)); }
      .bd .top .who { display: flex; flex-wrap: wrap; align-items: center; gap: var(--cw-space-3) var(--cw-space-4); padding: 0 var(--cw-space-5) var(--cw-space-4); }
      .bd .top .pic { margin-top: -30px; border: 4px solid var(--cw-chrome); border-radius: 20px; background: var(--cw-chrome); align-self: start; line-height: 0; }
      .bd .top .words { flex: 1 1 200px; min-width: 0; padding-top: var(--cw-space-3); }
      .bd .top h1 { margin: 0; font-size: var(--cw-text-2xl); line-height: 1.2; letter-spacing: -.02em; overflow-wrap: anywhere; }
      .bd .top p { margin: 4px 0 0; color: var(--cw-muted); font-size: var(--cw-text-sm); }
      .bd .rules { margin: 0; padding: var(--cw-space-3) var(--cw-space-5); border-top: 1px solid var(--cw-line); }
      .bd .rules summary { cursor: pointer; font-weight: 600; }
      .bd .rules p { margin: var(--cw-space-2) 0 0; white-space: pre-wrap; overflow-wrap: anywhere; max-width: 70ch; }
      .bd .read .rules { margin-top: var(--cw-space-3); border: 0; border-radius: var(--cw-radius); background: var(--cw-chrome); padding: var(--cw-space-3) var(--cw-space-4); margin-bottom: var(--cw-space-4); }
      .bd a.in { display: inline-flex; align-items: center; gap: var(--cw-space-2); color: var(--cw-fg); font-weight: 600; text-decoration: none; }
      .bd a.in:hover span { text-decoration: underline; }
      .bd .place { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--cw-space-2); margin-bottom: var(--cw-space-4); }
      @media (max-width: 640px) { .bd .top .band { height: 64px; } .bd .top .who { padding-inline: var(--cw-space-4); } .bd .rules { padding-inline: var(--cw-space-4); } }
    }</style>
    <div class="bd"></div>`;
  const main = el.querySelector(".bd");
  const h = (await ctx.require("theme")).h;
  let here = null; // the server of the board shown (a name clicked there offers its role and removal)
  const who = did => {
    const n = directory.nameEl(did, "span", { className: "by", onclick: e => (e.stopPropagation(), person.open(e.currentTarget, did, here ? { space: here } : {})) });
    return n;
  };

  // AN ITEM's ACTIONS (`actions`: the same in every app — vote, comments, share, save, hide, flag, edit, remove — by
  // the one check). From OUTSIDE (a space's post this person is not in): its public description.
  const actionsCap = await ctx.require("actions");
  const outsideFor = it => () => posts.outsideOf(it.ref);

  // A POST in a list: its look is the kind's (`cards`); its votes and its tools given. Its own page: `item-page`.
  function postCard(p) {
    // A post opens where it lives: in Discover (read from outside), in its space, or in the personal space.
    const open = () => (location.hash = discovering() ? `#/discover/board/p/${p.ref}` : posts.pageOf(p.ref, p.kind ?? "post"));
    const acts = actionsCap.bar(p, { short: true, outside: outsideFor(p), vote: true, open, discover: discovering(), removed: () => listView?.refresh(), changed: () => listView?.refresh() });
    return cards.card(p, { href: null, open, actions: [acts], tile: true, where: !at.space && !route().pub });
  }

  // A SPACE's BOARD, its top: its colour and face, its name, who is in it and what may be done there; its rules folded.
  // (`d`: a public space seen from outside — how to join it, or Open where this person is in.)
  // (A view: who is in it, read again as it arrives.)
  let topView = null;
  function spaceTop({ sp = null, d = null }, acts) {
    const x = sp ?? d;
    const box = h("div", {});
    let open = false; // (its rules, as this person left them)
    topView = ctx.view(box, {
      read: async () => {
        const r = sp ? await roles.of(sp) : await roles.ofPublic(d);
        // (Read with await: the same here and in an app's frame, where they cross the bridge.)
        if (sp) {
          const n = (await r.members()).length;
          const said = [`${n} member${n === 1 ? "" : "s"}`, `you: ${(await r.role(me)) ?? "member"}`];
          if (await r.readsAnyone("text")) said.push("public");
          if (!(await r.allowsIn("post", me, "text"))) said.push("only its admins post, anyone in it comments and votes");
          return { said, rules: await r.config("board", "rules", "") };
        }
        // Who takes part, as its policy says (`roles`: each of post, comment, vote — anyone, or its members).
        const said = ["public"];
        for (const a of ["post", "comment", "vote"]) said.push(`${a}: ${(await r.policyIn("text", a)) === "anyone" ? "anyone" : "members"}`);
        return { said, mine: (await space.mine()).some(s => s.id === d.id), join: await r.policy("", "join"), posts: (await r.policyIn("text", "post")) === "anyone" };
      },
      empty: () => false,
      looks: { loading: () => theme.head(space.shown(x)) },
      draw: async ({ said, rules, mine, join, posts }) => {
        const to = sp ? acts : mine ? [h("a", { className: "cw-btn primary", href: `#/s/${d.id}/board`, textContent: "Open in your space" })]
          : [posts ? h("a", { className: "cw-btn", href: `#/discover/board/b/${d.id}/submit`, textContent: "Create post" }) : null, await (await ctx.require("join-button")).control(d, { open: `#/s/${d.id}/board`, policy: join })];
        const face = theme.face(space.shown(x), x.id, { size: 64, square: true });
        const folded = rulesOf(rules, open);
        if (folded) folded.ontoggle = () => (open = folded.open);
        const top = h("section", { className: "top" }, h("div", { className: "band" }), h("div", { className: "who" }, h("span", { className: "pic" }, face), h("div", { className: "words" }, h("h1", {}, ...theme.named(space.shown(x))), h("p", { textContent: said.join(" · ") })), ...to), folded);
        top.style.setProperty("--of", face.style.getPropertyValue("--of"));
        return top;
      },
    });
    return box;
  }
  // BOARD'S OWN RULES in a space (its owner and admins write them), folded.
  const rulesOf = (rules, open = false) => (rules ? h("details", { className: "rules", open }, h("summary", { textContent: "Rules" }), h("p", { textContent: rules })) : null);

  // THE WALL: tiles in the order they are read, each spanning the rows its own height takes.
  const spans = new ResizeObserver(es => {
    for (const { target } of es) target.style.gridRowEnd = `span ${Math.ceil((target.offsetHeight + 16) / 8)}`;
  });
  const wallOf = tiles => {
    spans.disconnect(); // (those of the list drawn before)
    for (const t of tiles) spans.observe(t);
    return h("div", { className: "wall" }, ...tiles);
  };

  const sortBar = () => bar.el();

  // THE POSTS: a VIEW (`ctx.view` — loading, empty, redrawn when what it read changes); the banner and the sort bar
  // drawn once. Its own cards.
  let listView = null;
  async function listPage(w) {
    const outside = w.pub ? await descOf(w.pub) : null;
    const pub = w.discover || w.pub;
    const sp = !pub && w.board ? ((await posts.boardOf(w.board)) ?? (at.space?.id === w.board ? at.space : null)) : null; // (one just joined is not among the boards read before)
    // ITS HEAD: whose posts these are, and Create post where this person may.
    const mayPost = !sp || (await (await roles.of(sp)).allowsIn("post", me, "text"));
    const create = !w.pub && mayPost && (!w.by || w.by === me) && !w.via && me ? [h("a", { className: "cw-btn primary", href: at.space ? `${base()}/submit` : "#/board/submit" }, theme.icon("plus"), "Create post")] : [];
    const coming = await whereCap.arrivingIn(sp);
    const head = sp || outside ? spaceTop({ sp, d: outside }, create) : theme.head(w.pub ? "A public board" : w.discover ? "Everyone" : w.board ? "A space" : w.by === me ? "Your posts" : (at.title ?? "Posts"), { acts: create, sub: w.discover && !w.pub ? "Public posts, from people and spaces" : null });
    if (w.by && w.by !== me) {
      head.querySelector("h1").replaceChildren(who(w.by));
      head.prepend(directory.faceEl(w.by, 44));
      head.append(h("button", { type: "button", className: "cw-btn", textContent: "Follow, message…", onclick: e => person.open(e.currentTarget, w.by) }));
    }
    const empty = () => {
      const span = bar.span();
      if (w.tag) return `No posts tagged #${w.tag} ${span}.`;
      if (w.saved) return "Nothing saved: “Save” on a post keeps it here.";
      return pub ? `No public posts ${span}.` : w.board ? `No posts ${span}.` : w.by === me ? `You have not posted ${span}.` : `No posts ${span}.`;
    };
    const host = h("div", {});
    const cardsOf = feedBar.keeper();
    // ITS TAGS over it (`tags`): on the front pages yours first, chosen and put in order there; elsewhere those in use.
    const front = !!me && (w.discover || at.following);
    const mine = front ? await ctx.optional("board: your tags", tags.yours(), () => []) : [];
    const [{ s }, chips] = [parted(), h("div", {})];
    const root = s ? `${base()}/${s}` : base();
    const hrefOf = t => (t ? `${root}/t/${encodeURIComponent(t)}` : root);
    const drawChips = () => chips.replaceChildren(...[w.saved ? null : tags.bar(`board ${root}`, { mine, now: w.tag, href: hrefOf, chosen: front ? () => draw() : null })].filter(Boolean));
    drawChips();
    // …and a row of the newest of each of the first few of yours.
    const rows = w.discover && !w.pub && !w.tag && mine.length ? h("div", {}) : null;
    if (rows) ctx.background("board: your tags' rows", tags.rows(mine, { kinds: ["post"] }).then(r => r.length && rows.replaceChildren(tags.shelves(r, { href: hrefOf, open: it => `#/discover/board/p/${it.ref}` }))));
    const opts = () => ({ ...bar.options(), ...(w.tag ? { tag: w.tag } : {}) });
    listView = ctx.view(host, {
      // SAVED: `where`'s (what you saved, of Board's kinds).
      read: async () => {
        // (A public space not found YET — a page just opened: still arriving, and the page drawn whole once it is.)
        if (w.pub && !outside) {
          if (await descOf(w.pub)) return ctx.background("board: a space found", draw()), ctx.stated([], { s: "unknown" });
          return ctx.stated([], { s: "unknown" });
        }
        return w.saved ? at.read() : w.via ? bar.reorder(await at.read({ sort: bar.sort(), ...opts() })) : bar.reorder(await posts.list(w.discover ? { discover: true } : outside ? { outside } : w.board ? { board: w.board } : w.feed ? { feed: true } : { by: w.by }, bar.sort(), "post", opts()));
      },
      draw: list => (tags.saw(`board ${root}`, list), drawChips(), h("div", {}, wallOf(cardsOf(list, p => postCard(p))), w.saved ? null : bar.older("Older posts", list.length))),
      looks: { empty: async () => h("div", { style: "display:contents" }, (await whereCap.unread(sp)) ?? theme.state(empty(), { icon: "board", act: bar.sort() === "new" && create.length ? h("a", { className: "cw-btn primary", href: create[0].getAttribute("href") }, theme.icon("plus"), "Create post") : null }), w.saved ? null : bar.older("Older posts", 0)), loading: () => theme.loading("Reading the posts…") },
    });
    return [head, coming, chips, rows, w.saved ? null : sortBar(), host].filter(Boolean);
  }

  // A public space's description (Discover): `items.publicSpace`.
  const descOf = posts.publicSpace;
  // (Opened by its link: said to be not there only once every place it may be in has answered, `where.opening`.)
  const postPage = async ref => [await whereCap.opening(() => postRead(ref))];
  async function postRead(ref) {
    const w = route();
    // (A space's own link opened by someone not in it: from outside too — it said "not there" to every visitor, 12-27.)
    const outside = w.pub ? await descOf(w.pub, { wait: 30000 }) : await posts.outsideOf(ref);
    const p = await posts.get.strict(ref, { outside });
    if (!p) return whereCap.missing("This post is not there: removed, or not found.");
    // ITS PAGE: the one item page (`item-page`) — the post whole, its votes, its comments — framed here, the board it is
    // on over it (from outside, how to join it).
    const on = p.board ?? outside;
    const mine = on && (await space.mine()).some(s => s.id === on.id);
    const place = on ? h("div", { className: "place" }, h("a", { className: "in", href: mine || !outside ? `#/s/${on.id}/board` : `#/discover/board/b/${on.id}` }, theme.face(space.shown(on), on.id, { size: 28, square: true }), h("span", { textContent: space.shown(on) })),
      outside && !mine ? await (await ctx.require("join-button")).control(outside, { open: `#/s/${on.id}/board`, policy: await (await roles.ofPublic(outside)).policy("", "join") }) : null) : null;
    return h("div", { className: "read" }, on ? null : theme.back(base(), discovering() ? "All posts" : at.title), place, await (await ctx.require("item-page")).show(ref, { item: p, outside, app: "board", back: base(), discover: discovering() }));
  }

  // CREATE: the one composer (`publisher.form`, the text domain's) — in this space, or from outside a public board.
  async function submitPage(board) {
    const sp = board ? (await posts.boardOf(board)) ?? (await descOf(board)) : null;
    const f = await (await ctx.require("publisher")).form({ domain: "text", space: sp, app: "board", onPublished: ({ item }) => (location.hash = `${base()}/p/${item}`), onCancel: () => (location.hash = base()) });
    const own = board ? await posts.boardOf(board) : null;
    return [h("div", { className: "cw-make" }, theme.back(base(), sp ? space.shown(sp) : "Your posts"), theme.head("Create a post", { sub: sp ? `In ${space.shown(sp)}${own ? "" : ", for everyone: you are not a member"}` : null }), own ? rulesOf(await (await roles.of(own)).config("board", "rules", ""), true) : null, f)];
  }

  // What is drawn (its route): the loader's route event right after mounting names the same page — drawing it again
  // would replace the page under someone typing (and a comment sent from the old page would land where nobody looks).
  let drawnFor = null;
  const routeKey = whereCap.key;
  async function draw() {
    listView?.stop();
    topView?.stop();
    listView = topView = null;
    drawnFor = routeKey();
    at = await whereCap.of({ kind: "post", app: "board" });
    // ITS OWN SETTINGS (a space's, for who may manage its apps): drawn here, in the app.
    if (at.sub === "settings") return void (at.tabs([]), await at.settings(main));
    const w = route();
    // On screen: this space's board (both tables) is read as it arrives (`activity`).
    const onBoard = w.board ? await posts.boardOf(w.board) : null;
    ctx.background("board: ctx.require", ctx.require("activity").then(activity => activity.showing(onBoard ? [space.board(onBoard), space.board(onBoard, { pub: true })] : null)));
    await setActions(w);
    here = discovering() ? null : w.board ? await posts.boardOf(w.board) : w.post?.startsWith("space:") ? await posts.boardOf(w.post) : null;
    const parts = await (w.post ? postPage(w.post) : w.submit ? submitPage(w.board) : listPage(w));
    main.replaceChildren(...parts.filter(Boolean));
  }
  main.replaceChildren(theme.loading("Reading the posts…"));
  await draw();
  whereCap.onMove(el, () => routeKey() !== drawnFor && draw());
}
