// BLOG, an app (`#/blog`): a LENS over Board's posts — the same posts, read as ARTICLES; no store of its own (§1, §7).
// Its states (a draft, a schedule, a review) are `blog-press`'s, kept on the posts themselves; how a blog looks (its
// front: title, tagline, header picture, theme, categories, About) is `blog-press`'s too.
//   A BLOG     yours `#/blog`, a person's `#/blog/u/<did>`, a space's `#/s/<space>/blog` (several writers; where its
//              editors approve — its setting, `app-settings` — a member's article goes to them first)
//     …                       its FRONT PAGE, in its theme: classic, magazine, minimal
//     …/cat/<tag>  …/t/<tag>  a category (a name for a tag)   a tag
//     …/about  …/search/<q>   its About page   its articles found
//     …/by/<did>              a writer's articles there
//     …/p/<ref>               AN ARTICLE: cover, reading column, contents, byline, tags, the ones before and after it,
//                             comments
//     …/write[/<draft>]  …/edit/<ref>     the writer (`blog-write`: the Docs editor)
//     …/manage/<posts|writers|comments|look|stats>   the one place it is run (`blog-manage`)
//   LISTS      `#/discover/blog` public articles, and Following, Friends, Saved, Shared (`where`'s): one row each
// UI only. Its look is `theme`'s tokens; what an item is, `items`'; who may, `roles`'.
export async function mount(ctx, el) {
  const [items, press, theme, space, cards, markdown, attachments, directory, person, kinds, rating] = await Promise.all(
    ["items", "blog-press", "theme", "space", "cards", "markdown", "attachments", "directory", "person", "kinds", "rating"].map(n => ctx.require(n)),
  );
  const me = await space.me();
  const whereCap = await ctx.require("where");
  const h = theme.h;
  el.innerHTML = `
    <style>@layer apps {
      .bl { display: grid; gap: var(--cw-space-4); padding: var(--cw-space-4) var(--cw-gutter) var(--cw-space-5); min-width: 0; }
      .bl.writing { padding: 0; min-height: 100vh; }
      .bl h2 { margin: 0; }
      .bl a:not(.cw-btn) { color: inherit; }
      .bl .s { color: var(--cw-muted); font-size: var(--cw-text-sm); margin: 0; }
      .bl .head { display: flex; gap: var(--cw-space-3); align-items: center; flex-wrap: wrap; }
      .bl .head h2 { flex: 1; min-width: 0; overflow-wrap: anywhere; }
      .bl .chips { display: flex; gap: 6px; flex-wrap: wrap; }
      .bl .chips a { text-decoration: none; font-size: var(--cw-text-sm); padding: 2px 10px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-pill); }
      .bl .pg { max-width: 1080px; width: 100%; margin: 0 auto; display: grid; gap: var(--cw-space-5); min-width: 0; }
      .bl .more { justify-self: center; }
      .bl .pic { display: block; overflow: hidden; border-radius: var(--cw-radius); background: var(--cw-hover); aspect-ratio: 16 / 9; }
      .bl .pic img { width: 100%; height: 100%; object-fit: cover; display: block; }
      .bl .post { min-width: 0; }
      .bl .post h3 { margin: 0; font-family: var(--cw-font-read); overflow-wrap: anywhere; line-height: 1.25; }
      .bl .post h3 a, .bl .post .in { text-decoration: none; }
      .bl .post h3 a:hover { text-decoration: underline; }
      .bl .post .ex { margin: 0; font-family: var(--cw-font-read); display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
      .bl .post .in { font-size: var(--cw-text-sm); font-weight: 600; color: var(--cw-accent); }

      /* THE BLOG's OWN TOP: its picture, its name, its menu. */
      .bl .mast { display: grid; gap: var(--cw-space-3); }
      .bl .mast .banner { width: 100%; aspect-ratio: 4 / 1; min-height: 120px; object-fit: cover; border-radius: var(--cw-radius); display: block; }
      .bl .mast .name { display: flex; gap: var(--cw-space-2) var(--cw-space-3); align-items: center; flex-wrap: wrap; }
      .bl .mast .name > div { flex: 1; min-width: min(16em, 100%); }
      @media (max-width: 640px) { .bl .mast .name > div { min-width: 55%; } .bl .mast .name > .cw-btn:not(.primary) { order: 1; } }
      .bl .mast h1 { margin: 0; font-family: var(--cw-font-read); font-size: clamp(1.75rem, 5vw, 2.75rem); line-height: 1.1; overflow-wrap: anywhere; }
      .bl .mast h1 a { text-decoration: none; }
      .bl .mast .tagline { margin: var(--cw-space-1) 0 0; color: var(--cw-muted); }
      .bl .mast.slim .name a { font-family: var(--cw-font-read); font-size: var(--cw-text-lg); font-weight: 700; color: var(--cw-fg); text-decoration: none; }
      .bl .menu { display: flex; gap: var(--cw-space-2) var(--cw-space-4); align-items: center; flex-wrap: wrap; border-block: 1px solid var(--cw-line); padding: var(--cw-space-2) 0; }
      .bl .menu nav { flex: 1; display: flex; gap: var(--cw-space-4); overflow-x: auto; min-width: 0; }
      .bl .menu nav a { text-decoration: none; white-space: nowrap; color: var(--cw-muted); padding: var(--cw-space-1) 0; }
      .bl .menu nav a:hover, .bl .menu nav a.on { color: var(--cw-fg); }
      .bl .menu nav a.on { font-weight: 600; box-shadow: 0 2px var(--cw-accent); }
      .bl .find { display: flex; align-items: center; gap: 6px; color: var(--cw-muted); }
      .bl .find input { width: 11em; box-sizing: border-box; }
      @media (max-width: 600px) { .bl .menu nav { flex-basis: 100%; } .bl .find { width: 100%; } .bl .find input { flex: 1; min-width: 0; } }

      /* CLASSIC: one column of articles, the blog's own things beside it. */
      .bl .classic { display: grid; grid-template-columns: minmax(0, 1fr) 260px; gap: var(--cw-space-5) calc(2 * var(--cw-space-5)); }
      .bl .classic .posts { display: grid; gap: calc(2 * var(--cw-space-5)); align-content: start; min-width: 0; }
      .bl .classic .post { display: grid; gap: var(--cw-space-2); }
      .bl .classic .post h3 { font-size: var(--cw-text-2xl); }
      .bl .classic aside { display: grid; gap: var(--cw-space-5); align-content: start; font-size: var(--cw-text-sm); min-width: 0; }
      .bl .classic aside h4 { margin: 0 0 var(--cw-space-2); font-size: 1rem; }
      .bl .classic aside p { margin: 0; }
      .bl .classic aside ul { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--cw-space-2); }
      .bl .classic aside li { display: flex; gap: var(--cw-space-2); justify-content: space-between; }
      .bl .classic aside a { text-decoration: none; } .bl .classic aside a:hover { text-decoration: underline; }
      @media (max-width: 860px) { .bl .classic { grid-template-columns: minmax(0, 1fr); } }

      /* MAGAZINE: the first large, the others in a grid. */
      .bl .mag { display: grid; gap: calc(1.5 * var(--cw-space-5)); }
      .bl .mag .lead { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: var(--cw-space-5); align-items: center; }
      .bl .mag .lead:not(:has(.pic)) { grid-template-columns: minmax(0, 1fr); }
      .bl .mag .lead h3 { font-size: clamp(1.6rem, 4vw, 2.4rem); line-height: 1.12; }
      .bl .mag .txt { display: grid; gap: var(--cw-space-2); align-content: start; min-width: 0; }
      .bl .mag .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(260px, 100%), 1fr)); gap: calc(1.5 * var(--cw-space-5)) var(--cw-space-5); }
      .bl .mag .grid .post { display: grid; gap: var(--cw-space-3); align-content: start; }
      .bl .mag .grid h3 { font-size: var(--cw-text-lg); }
      @media (max-width: 700px) { .bl .mag .lead { grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-3); } }

      /* MINIMAL: titles and dates, by year. */
      .bl .min { display: grid; gap: var(--cw-space-5); max-width: 40rem; width: 100%; margin: 0 auto; }
      .bl .min h4 { margin: 0 0 var(--cw-space-1); color: var(--cw-muted); font-weight: 400; font-size: 1rem; }
      .bl .min .post { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--cw-space-3); align-items: baseline; padding: var(--cw-space-2) 0; }
      .bl .min .post h3 { font-size: var(--cw-text-lg); }
      .bl .pg:has(.min) .mast { max-width: 40rem; width: 100%; margin: 0 auto; }

      /* A LIST across blogs (Discover, Following, Saved): one article a row. */
      .bl .list { display: grid; gap: var(--cw-space-5); max-width: 860px; width: 100%; margin: 0 auto; }
      .bl .list .post { display: grid; grid-template-columns: minmax(0, 1fr) 180px; gap: var(--cw-space-4); }
      .bl .list .post:not(:has(.pic)) { grid-template-columns: minmax(0, 1fr); }
      .bl .list .txt { display: grid; gap: var(--cw-space-1); align-content: start; min-width: 0; }
      .bl .list .post h3 { font-size: var(--cw-text-xl); }
      .bl .list .pic { aspect-ratio: 4 / 3; align-self: start; }
      @media (max-width: 600px) { .bl .list .post { grid-template-columns: minmax(0, 1fr) 96px; gap: var(--cw-space-3); } .bl .list .pic { aspect-ratio: 1; } }

      /* THE ARTICLE: a wide reading column, its contents beside it where there is room. */
      .bl .art { display: grid; grid-template-columns: minmax(0, 42rem) 14rem; gap: var(--cw-space-5); justify-content: center; }
      .bl .art:not(:has(.toc)) { grid-template-columns: minmax(0, 42rem); }
      .bl .art > .col { display: grid; gap: var(--cw-space-3); min-width: 0; align-content: start; }
      .bl .art .cover { border-radius: var(--cw-radius); overflow: hidden; }
      .bl .art .cover > * { display: block; width: 100%; max-width: none; max-height: 60vh; margin: 0; }
      .bl .art .cover img { object-fit: cover; }
      .bl .art h1 { margin: 0; font-family: var(--cw-font-read); font-size: clamp(1.8rem, 5vw, 2.6rem); line-height: 1.15; overflow-wrap: anywhere; text-wrap: balance; }
      .bl .art .in { text-decoration: none; font-size: var(--cw-text-sm); font-weight: 600; color: var(--cw-accent); }
      .bl .art .by { display: flex; gap: 6px; align-items: baseline; flex-wrap: wrap; color: var(--cw-muted); font-size: var(--cw-text-sm); }
      .bl .art .col > .body { font-family: var(--cw-font-read); font-size: 1.1875rem; line-height: 1.65; }
      .bl .art .col > .body .cw-md h1, .bl .art .col > .body .cw-md h2, .bl .art .col > .body .cw-md h3 { scroll-margin-top: var(--cw-space-4); }
      .bl .art .flag { padding: var(--cw-space-2) var(--cw-space-3); border-radius: var(--cw-radius-sm); background: var(--cw-hover); }
      .bl .art .beside { display: grid; grid-template-columns: 1fr 1fr; gap: var(--cw-space-4); border-top: 1px solid var(--cw-line); padding-top: var(--cw-space-4); }
      .bl .art .beside:empty { display: none; }
      .bl .art .beside a { display: grid; gap: 2px; text-decoration: none; font-weight: 600; overflow-wrap: anywhere; align-content: start; }
      .bl .art .beside a:hover b { text-decoration: underline; }
      .bl .art .beside .newer { grid-column: 2; text-align: right; }
      .bl .art .thread { border-top: 1px solid var(--cw-line); padding-top: var(--cw-space-3); }
      .bl .art .thread h3 { margin: 0 0 var(--cw-space-2); }
      .bl .toc { position: sticky; top: var(--cw-space-4); align-self: start; font-size: var(--cw-text-sm); }
      .bl .toc.in-text { display: none; position: static; border-block: 1px solid var(--cw-line); padding: var(--cw-space-2) 0; }
      .bl .toc summary { cursor: pointer; font-weight: 600; }
      .bl .toc summary + ol { margin-top: var(--cw-space-2); }
      .bl .toc h4 { margin: 0 0 var(--cw-space-2); font-size: var(--cw-text-sm); color: var(--cw-muted); }
      .bl .toc ol { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
      .bl .toc button { font: inherit; text-align: left; background: none; border: 0; padding: 2px 0; color: var(--cw-fg); cursor: pointer; }
      .bl .toc button:hover { color: var(--cw-accent); }
      @media (max-width: 1000px) { .bl .art, .bl .art:has(.toc) { grid-template-columns: minmax(0, 42rem); } .bl nav.toc { display: none; } .bl .toc.in-text { display: block; } }
    }</style>
    <div class="bl"></div>`;
  const outer = el.querySelector(".bl");
  const ago = cards.ago;
  const day = at => new Date(at).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
  const blogOf = it => (it?.meta?.blog && typeof it.meta.blog === "object" ? it.meta.blog : {});
  const minutes = it => press.readingTime(it.body).minutes || 1;
  const coverIn = it => press.coverOf(it, { kindOf: markdown.kindOf, keyOf: markdown.keyOf, inlined: markdown.inlined(it.body) }) ?? it.files?.find(x => markdown.kindOf(x) === "image");
  const picOf = it => {
    const f = coverIn(it);
    return f?.preview ?? (f?.inline ? `data:${f.type};base64,${f.inline}` : null);
  };
  const none = (text, o) => theme.state(text, o);
  const link = (textContent, href, cls = "") => h("a", { className: `cw-btn${cls}`, href, textContent });

  let at = null;
  let view = null;
  // WHAT A LIST ACROSS BLOGS READS AND HOW IT IS ORDERED: the one feed bar (Board's, Videos'). A blog itself is in the
  // order it was written.
  const tags = await ctx.require("tags");
  const bar = (await ctx.require("feed-bar")).create({ onChange: () => draw(), onMore: () => view?.refresh() });
  // Where an article opens: its space's blog, else its author's (yours: yours).
  const placeBase = it => (it.board?.id ? `#/s/${it.board.id}/blog` : it.by === me ? "#/blog" : `#/blog/u/${it.by}`);
  const pageOf = it => `${placeBase(it)}/p/${it.ref}`;

  // A BLOG's ARTICLES, whole, newest first — read once for what a page draws, again when data changed.
  let held = null; // { key, list }
  addEventListener("craftworks:data", () => (held = null));
  const articlesOf = ({ sp = null, did = null }) => {
    const key = sp?.id ?? did;
    if (held?.key !== key) {
      const list = items.list.strict(sp ? { board: sp.id } : { by: did }, "new", "post", { window: "all" }).then(async all => {
        const { posts } = await press.front(sp ? { space: sp } : { person: did });
        return all.filter(it => press.isArticle(it, { posts }) && !it.private);
      });
      held = { key, list };
      ctx.optional("blog: articles", list, () => (held?.list === list && (held = null)));
    }
    return held.list;
  };
  const here = () => articlesOf({ sp: at.space, did: at.person ?? me });
  let whole = true; // the front this page was last drawn with, read whole
  const frontHere = async () => {
    const f = await press.front(at.space ? { space: at.space } : { person: at.person ?? me });
    whole = f.whole;
    return f;
  };

  // THE BLOG's TOP: its picture (its own pages), its name, its tagline, its menu and search. `on`: the entry open.
  function mast(front, on, { slim = false } = {}) {
    const entries = [["", "Home"], ...front.categories.map(c => [`cat/${encodeURIComponent(c.tag)}`, c.name]), ...(front.about.trim() ? [["about", "About"]] : [])];
    const q = h("input", { type: "search", placeholder: "Search this blog", ariaLabel: "Search this blog", value: on === "search" ? decodeURIComponent(at.sub.slice(7)) : "" });
    const name = h("a", { href: at.base });
    if (front.title) name.textContent = front.title;
    else if (at.space) name.append(...theme.named(space.shown(at.space)));
    else name.append(directory.nameEl(at.person ?? me, "span"));
    return h("header", { className: `mast${slim ? " slim" : ""}` },
      front.cover && !slim ? h("img", { className: "banner", src: front.cover, alt: "" }) : null,
      h("div", { className: "name" },
        h("div", {}, h(slim ? "div" : "h1", slim ? { className: "s" } : {}, name), front.tagline && !slim ? h("p", { className: "tagline", textContent: front.tagline }) : null),
        // FOLLOW: the one follow — a person's menu, as Board's; a space's is the side panel's (Join, Follow).
        at.who === "person" ? h("button", { type: "button", className: "cw-btn primary", textContent: "Follow…", onclick: e => person.open(e.currentTarget, at.person) }) : null,
        front.mayChange && !slim ? link("Change the look", at.href("manage/look")) : null,
        !slim && me && (at.who === "mine" || (at.space && !at.others && !at.space.outside)) ? h("a", { className: "cw-btn primary", href: at.href("write"), textContent: "Write" }) : null),
      h("div", { className: "menu" },
        h("nav", { ariaLabel: "Blog" }, ...entries.map(([sub, text]) => h("a", { href: sub ? at.href(sub) : at.base, className: sub === on ? "on" : "", textContent: text, ...(sub === on ? { ariaCurrent: "page" } : {}) }))),
        h("form", { className: "find", role: "search", onsubmit: e => (e.preventDefault(), q.blur(), q.value.trim() && (location.hash = at.href(`search/${encodeURIComponent(q.value.trim())}`))) }, theme.icon("search"), q)));
  }

  // AN ARTICLE in a list: its parts, laid out by the list it is in.
  // (`large`: shown wide, so read whole, its preview until then.)
  const picture = (it, href, large = false) => {
    if (large && coverIn(it)) {
      const img = markdown.fileView(coverIn(it), { alt: "" });
      img.onclick = null;
      return h("a", { className: "pic", href, tabIndex: -1, ariaHidden: "true" }, img);
    }
    const src = picOf(it);
    return src ? h("a", { className: "pic", href, tabIndex: -1, ariaHidden: "true" }, h("img", { src, alt: "", loading: "lazy" })) : null;
  };
  const heading = (it, href) => h("h3", {}, h("a", { href, textContent: it.title || "Untitled" }), rating.mark(it));
  // (Its opening words: what stands before its first heading, else all of it.)
  const excerpt = it => {
    const opening = String(it.body ?? "").split(/^#{1,6}\s/m).find(x => markdown.plain(x).trim()) ?? "";
    const text = markdown.plain(opening).trim();
    return text ? h("p", { className: "ex", textContent: text.slice(0, 320) }) : null;
  };
  const line = (it, { by = true, where = false } = {}) =>
    h("p", { className: "s" }, ...(by ? [cards.author(it.by, "blog"), " · "] : []), day(it.at), ` · ${minutes(it)} min read`, where && it.board ? ` · ${space.shown(it.board)}` : "", it.aud === "members" ? " · members only" : "");
  const catOf = (it, front) => front.categories.find(c => items.tagsOf(it).includes(c.tag)) ?? null;
  const inCat = (it, front) => {
    const c = catOf(it, front);
    return c ? h("a", { className: "in", href: `${placeBase(it)}/cat/${encodeURIComponent(c.tag)}`, textContent: c.name }) : null;
  };

  // THE ARTICLES in the blog's THEME (its front page, a category, a tag, a search, a writer: all alike).
  const STEP = 12;
  let showing = { key: "", n: STEP };
  function themed(list, all, front, { home = false } = {}) {
    if (showing.key !== whereCap.key()) showing = { key: whereCap.key(), n: STEP };
    const by = !!at.space;
    const some = list.slice(0, front.theme === "minimal" ? showing.n * 5 : showing.n);
    const more = some.length < list.length ? h("button", { type: "button", className: "cw-btn more", textContent: "Older articles", onclick: () => ((showing.n += STEP), draw()) }) : null;
    const post = (it, ...kids) => h("article", { className: "post" }, ...kids);
    if (front.theme === "minimal") {
      const years = new Map();
      for (const it of some) {
        const y = new Date(it.at).getFullYear();
        (years.get(y) ?? years.set(y, []).get(y)).push(it);
      }
      return [h("div", { className: "min" }, ...[...years].map(([y, xs]) => h("section", {}, h("h4", { textContent: String(y) }), ...xs.map(it => post(it, heading(it, pageOf(it)), h("span", { className: "s", textContent: new Date(it.at).toLocaleDateString(undefined, { month: "short", day: "numeric" }) }))))), more)];
    }
    if (front.theme === "magazine") {
      // (The first one large on the front page only: a category or a search is a plain grid.)
      const [lead, ...others] = home ? some : [null, ...some];
      const text = it => h("div", { className: "txt" }, inCat(it, front), heading(it, pageOf(it)), excerpt(it), line(it, { by }));
      const large = lead ? post(lead, picture(lead, pageOf(lead), true), text(lead)) : null;
      large?.classList.add("lead");
      return [h("div", { className: "mag" }, large, others.length ? h("div", { className: "grid" }, ...others.map(it => post(it, picture(it, pageOf(it)), text(it)))) : null, more)];
    }
    // CLASSIC, its side: About's first words, the categories, what is read most.
    const counts = tag => all.filter(it => items.tagsOf(it).includes(tag)).length;
    const read = all.filter(it => it.counts?.view).sort((a, b) => b.counts.view - a.counts.view).slice(0, 5);
    const aside = [
      front.about.trim() ? h("section", {}, h("h4", { textContent: "About" }), h("p", {}, `${markdown.plain(front.about).slice(0, 180)}${markdown.plain(front.about).length > 180 ? "… " : " "}`, h("a", { href: at.href("about"), textContent: "More" }))) : null,
      front.categories.length ? h("section", {}, h("h4", { textContent: "Categories" }), h("ul", {}, ...front.categories.map(c => h("li", {}, h("a", { href: at.href(`cat/${encodeURIComponent(c.tag)}`), textContent: c.name }), h("span", { className: "s", textContent: String(counts(c.tag)) }))))) : null,
      read.length >= 3 ? h("section", {}, h("h4", { textContent: "Most read" }), h("ul", {}, ...read.map(it => h("li", {}, h("a", { href: pageOf(it), textContent: it.title || "Untitled" }))))) : null,
    ].filter(Boolean);
    const box = h("div", { className: "classic" }, h("div", { className: "posts" }, ...some.map(it => post(it, picture(it, pageOf(it), true), inCat(it, front), heading(it, pageOf(it)), line(it, { by }), excerpt(it))), more), aside.length ? h("aside", {}, ...aside) : null);
    if (!aside.length) box.style.gridTemplateColumns = "minmax(0, 46rem)", (box.style.justifyContent = "center");
    return [box];
  }

  // A BLOG's PAGES that list: its front, a category, a tag, a search, a writer's.
  async function blog(sub) {
    const [front, all] = await Promise.all([frontHere(), here()]);
    const [kind, raw = ""] = [sub.split("/")[0], sub.slice(sub.indexOf("/") + 1)];
    const arg = sub.includes("/") ? decodeURIComponent(raw) : "";
    const page = (on, head, list, empty, opts) => h("div", { className: "pg" }, mast(front, on), head, ...(list.length ? themed(list, all, front, opts) : [none(empty, { icon: "blog" })]));
    if (kind === "cat" || kind === "t") {
      const cat = front.categories.find(c => c.tag === arg);
      return page(cat ? `cat/${encodeURIComponent(arg)}` : null, h("h2", { textContent: cat?.name ?? `#${arg}` }), all.filter(it => items.tagsOf(it).includes(arg)), `Nothing in ${cat?.name ?? `#${arg}`} yet.`);
    }
    if (kind === "search") {
      const names = new Map(await Promise.all([...new Set(all.map(it => it.by))].map(async did => [did, await ctx.optional("blog: directory.name", directory.name(did), () => "")])));
      const found = press.find(all, arg, { nameOf: did => names.get(did) ?? "" });
      return page("search", h("h2", { textContent: `${found.length} ${found.length === 1 ? "article" : "articles"} for “${arg}”` }), found, "Nothing here has all of those words. Try fewer, or another spelling.");
    }
    if (kind === "by") return page(null, h("h2", {}, "Articles by ", cards.author(arg, "blog")), all.filter(it => it.by === arg), "Nothing published here by this writer.");
    if (kind === "about") return h("div", { className: "pg" }, mast(front, "about"), h("div", { className: "art" }, h("div", { className: "col" }, h("h1", { textContent: "About" }), front.about.trim() ? h("div", { className: "body" }, markdown.render(front.about)) : none("This blog has not said anything about itself."))));
    const mine = at.who === "mine" || (at.space && !at.others && !at.space.outside);
    return page("", null, all, mine ? "Nothing published yet. Write your first article and it shows here." : "Nothing published yet.", { home: true });
  }

  // A LIST ACROSS BLOGS: what the feed bar picks; Discover and Following searched too.
  async function stream(sub) {
    // (`…/t/<tag>`: those with that tag alone.)
    const [, root = "", tagged] = /^(?:(.*?)\/)?t\/([^/]+)$/.exec(sub) ?? [null, sub];
    const tag = tagged ? decodeURIComponent(tagged).toLowerCase() : null;
    const q = sub.startsWith("search/") ? decodeURIComponent(sub.slice(7)) : "";
    const title = at.saved ? "Saved articles" : at.shared ? "Shared with you" : at.who === "discover" ? (q ? `“${q}”` : "Everyone") : /^friends/.test(sub) ? "Your friends' articles" : "Following";
    const read = at.saved || at.shared ? at.read.strict({ kinds: ["post"] }) : at.read.strict({ kinds: ["post"], ...(q ? { sort: "new", window: 365 } : { sort: bar.sort(), ...bar.options(), ...(tag ? { tag } : {}) }) });
    const all = q || at.saved || at.shared ? await read : bar.reorder(await read);
    const got = all.filter(it => press.isArticle(it) && (at.saved || at.shared || !it.private));
    const list = q ? press.find(got, q) : got;
    const find = h("input", { type: "search", placeholder: "Search public articles", ariaLabel: "Search public articles", value: q });
    const href = it => (at.who === "discover" ? at.href(`p/${it.ref}`) : pageOf(it));
    const say = at.saved ? "Nothing saved yet. Save on an article keeps it here." : at.shared ? "Nothing shared with you." : q ? "No public article of the last year has all of those words." : tag ? `No articles tagged #${tag} ${bar.span()}.` : at.who === "discover" ? `No public articles ${bar.span()}.` : `Nothing ${bar.span()}. What the people and spaces you follow publish shows here.`;
    // ITS TAGS over it (`tags`): yours first, chosen and put in order there, and a row of the newest of each of the first few.
    const listed = !(at.saved || at.shared || q);
    const front = listed && !!me && (at.who === "discover" || at.following);
    const mine = front ? await ctx.optional("blog: your tags", tags.yours(), () => []) : [];
    const place = `blog ${at.who} ${root}`;
    const hrefOf = t => { const base = root ? at.href(root) : at.base; return t ? `${base}/t/${encodeURIComponent(t)}` : base; };
    if (listed) tags.saw(place, list);
    const rows = at.who === "discover" && listed && !tag && mine.length ? await tags.rows(mine, { kinds: ["post"], only: press.isArticle }) : [];
    const looking = all.state?.s === "unknown";
    return Object.assign(h("div", { className: "list" },
      h("div", { className: "head" }, h("h2", { textContent: title }), at.who === "discover" ? h("form", { className: "find", role: "search", onsubmit: e => (e.preventDefault(), find.blur(), (location.hash = find.value.trim() ? at.href(`search/${encodeURIComponent(find.value.trim())}`) : at.base)) }, theme.icon("search"), find) : null, at.who === "discover" && me ? h("a", { className: "cw-btn primary", href: "#/blog/write", textContent: "Write" }) : null),
      listed ? tags.bar(place, { mine, now: tag, href: hrefOf, chosen: front ? () => draw() : null }) : null,
      rows.length ? tags.shelves(rows, { href: hrefOf, open: href }) : null,
      listed ? bar.el() : null,
      ...(list.length ? list.map(it => h("article", { className: "post" }, h("div", { className: "txt" }, heading(it, href(it)), excerpt(it), line(it, { where: true })), picture(it, href(it)))) : [looking ? theme.loading("Looking for articles…") : none(say, { icon: "blog" })]),
      listed ? bar.older("Older articles", list.length) : null), { state: all.state });
  }

  // AN ARTICLE whole.
  async function article(ref) {
    outer.replaceChildren(theme.loading("Opening the article…"));
    outer.replaceChildren(await whereCap.opening(() => articleRead(ref)));
  }
  async function articleRead(ref) {
    const outside = await items.outsideOf(ref);
    const it = await items.get.strict(ref, { outside });
    if (!it) return whereCap.missing("This article is not there: removed, or not found.");
    // GATED (hidden by its reader's settings, removed by a moderator, a level's item): the one item page decides what shows.
    if (it.meta?.gate || it.meta?.level || (await items.covered(it)) || (await items.removal(it.ref)))
      return (await ctx.require("item-page")).show(ref, { outside, app: "blog", back: at.base, discover: at.who === "discover", item: it });
    const b = blogOf(it);
    const home = placeBase(it);
    const front = await press.front(it.board ? { space: at.space?.id === it.board.id ? at.space : outside ? { ...outside, outside: true } : it.board } : { person: it.by });
    const inlined = markdown.inlined(it.body);
    const cover = press.coverOf(it, { kindOf: markdown.kindOf, keyOf: markdown.keyOf, inlined });
    const toc = press.headingsOf(it.body);
    items.view(ref, { outside });
    const col = h("div", { className: "col" });
    // REVIEW COPY: said, and — an editor's — approved or declined here.
    if (b.review === "pending") {
      const sp = it.board?.id ? await items.boardOf(it.board.id) : null;
      const editor = sp ? await press.mayEdit(sp) : false;
      col.append(h("div", { className: "flag" }, h("b", { textContent: "In review. " }), "Only members see it until an editor approves it.", editor && it.by !== me ? (await ctx.require("blog-manage")).verdict(ref, () => draw()) : null));
    }
    if (it.private) col.append(h("div", { className: "flag", textContent: b.draft ? "A draft: only you see it." : "Only you see this." }));
    if (cover) col.append(h("div", { className: "cover" }, markdown.fileView(cover, { item: it.ref, alt: it.title })));
    const cat = inCat(it, front);
    if (cat) col.append(cat);
    col.append(h("h1", {}, it.title || "Untitled", rating.mark(it)));
    col.append(
      h(
        "div",
        { className: "by" },
        cards.author(it.by, "blog"),
        h("span", { textContent: `· ${day(it.at)}` }),
        it.edited ? h("span", { textContent: `· updated ${ago(it.edited)}` }) : null,
        h("span", { textContent: `· ${minutes(it)} min read` }),
        it.board ? h("a", { href: `${home}/by/${it.by}`, textContent: "All by this writer" }) : null,
      ),
    );
    // ITS TEXT whole (`markdown`), its other files below (its cover shown above).
    const md = markdown.render(it.body, it.files ?? [], { item: it.ref, tags: items.tagsOf(it) });
    const rest = (it.files ?? []).filter(f => !inlined.has(markdown.keyOf(f)) && f !== cover);
    col.append(h("div", { className: "body" }, md, rest.length ? attachments.show(rest, { item: it.ref }) : null));
    // ITS CONTENTS: each heading drawn (top level, in order) given its slug; a click scrolls there (the address is the app's).
    const drawnHeads = [...md.querySelectorAll(":scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > h5, :scope > h6")];
    toc.forEach((x, i) => {
      const hd = drawnHeads[i]?.textContent.trim() === x.text ? drawnHeads[i] : drawnHeads.find(d => d.textContent.trim() === x.text && !d.id);
      if (hd) hd.id = `h-${x.slug}`;
    });
    // (Beside the text where there is room; on a narrow screen folded, under its title.)
    const contents = () => h("ol", {}, ...toc.map(x => h("li", { style: `padding-left:${(x.level - Math.min(...toc.map(y => y.level))) * 12}px` }, h("button", { type: "button", textContent: x.text, onclick: () => md.querySelector(`#h-${CSS.escape(x.slug)}`)?.scrollIntoView({ behavior: "smooth", block: "start" }) }))));
    const nav = toc.length >= 3 ? h("nav", { className: "toc", ariaLabel: "Contents" }, h("h4", { textContent: "Contents" }), contents()) : null;
    if (nav) col.querySelector(".by").after(h("details", { className: "toc in-text" }, h("summary", { textContent: "Contents" }), contents()));
    const tags = kinds.wordTags(it).filter(t => !front.categories.some(c => c.tag === t));
    if (tags.length) col.append(h("div", { className: "chips" }, ...tags.map(t => h("a", { href: `${home}/t/${encodeURIComponent(t)}`, textContent: `#${t}` }))));
    // ITS ACTIONS (`actions`: votes, share, save … edit, delete) and ITS COMMENTS (`comments`: the one thread).
    let threadAt = null;
    const actionsCap = await ctx.require("actions");
    const bar = actionsCap.bar(it, {
      outside,
      vote: true,
      open: () => threadAt?.scrollIntoView({ behavior: "smooth", block: "start" }),
      discover: at.who === "discover",
      removed: () => (location.hash = at.base),
      changed: () => draw(),
      edit: it.by === me && !it.private ? () => (location.hash = `${home}/edit/${it.ref}`) : null,
      // Shared as the ARTICLE it is read as here (this page's own address), not its Board page.
      link: () => `${ctx.site ?? `${location.origin}${location.pathname}`}${pageOf(it)}`,
    });
    col.append(bar);
    // THE ONES BEFORE AND AFTER IT in its blog: put in once its blog is read (the article never waits for them).
    const beside = h("nav", { className: "beside", ariaLabel: "More from this blog" });
    if (press.isArticle(it) && !it.private)
      ctx.background("blog: beside", articlesOf({ sp: it.board ?? null, did: it.by }).then(all => {
        const { older, newer } = press.around(all, it.ref);
        const to = (x, cls, label) => (x ? h("a", { className: cls, href: pageOf(x) }, h("span", { className: "s", textContent: label }), h("b", { textContent: x.title || "Untitled" })) : null);
        beside.replaceChildren(...[to(older, "older", "Previous"), to(newer, "newer", "Next")].filter(Boolean));
      }));
    const thread = await (await ctx.require("comments")).create({ item: it, outside, app: "blog" });
    const head = h("h3", { textContent: "Comments" });
    // (The row's count, votes and reactions with them, as on an item's page.)
    thread.onCount?.(n => ((head.textContent = n ? `${n} Comment${n === 1 ? "" : "s"}` : "Comments"), bar.again(n)));
    threadAt = h("div", { className: "thread" }, head, thread.el);
    col.append(beside, threadAt);
    // (Its blog's top, small: read from Discover too, it says whose it is and leads there.)
    const top = at.who === "discover" ? h("div", { className: "head" }, link("Back to public articles", at.base), link("Open this blog", home)) : mast(front, null, { slim: true });
    const page = h("div", { className: "art" }, col, nav);
    // ITS TIME read (`usage`), as every item page counts it.
    ctx.background("blog: ctx.require", ctx.require("usage").then(u => (u.opened(it.ref, { kind: it.kind, title: it.title ?? null }), u.reading(page, it.ref, { kind: it.kind, title: it.title ?? null }))));
    return h("div", { className: "pg" }, top, page);
  }

  // WRITE: a new article (here: your blog, or the space open), a draft (`write/<ref>`), or a published one changed
  // (`edit/<ref>`).
  async function write({ draftRef = null, editRef = null } = {}) {
    outer.replaceChildren(theme.loading("Opening the editor…"));
    const it = draftRef || editRef ? await items.get(draftRef ?? editRef) : null;
    if ((draftRef || editRef) && (!it || it.by !== me)) return outer.replaceChildren(none("Not yours to change, or not there."));
    const placeId = editRef ? (it.board?.id ?? null) : draftRef ? (blogOf(it).place ?? null) : (at.space?.id ?? null);
    const sp = placeId ? await items.boardOf(placeId) : null;
    if (placeId && !sp) return outer.replaceChildren(none("You are not in the space this is for."));
    const front = await press.front(sp ? { space: sp } : { person: me });
    outer.classList.add("writing");
    await (await ctx.require("blog-write")).open({ root: outer, sp, it, draftRef, editRef, front, home: sp ? `#/s/${sp.id}/blog` : "#/blog", pageOf, go: hash => (location.hash = hash), stay: hash => ctx.background("blog: address", ctx.stay(hash)) });
  }

  const SECTIONS = [["posts", "Posts", "file"], ["writers", "Writers", "people"], ["comments", "Comments", "comment"], ["look", "Look", "palette"], ["stats", "Stats", "chart"]];
  let drawn = null;
  let holding = false; // something typed in Manage, not saved yet
  async function draw() {
    at = await whereCap.of({ kind: "post", app: "blog" });
    drawn = whereCap.key();
    holding = false;
    view?.stop();
    view = null;
    outer.classList.remove("writing");
    // ITS OWN SETTINGS (a space's, for who may manage its apps): drawn here, in the app.
    if (at.sub === "settings") return void (at.tabs([]), await at.settings(outer));
    const s = at.sub;
    const mine = at.who === "mine";
    const inside = !!at.space && !at.others && !at.space.outside;
    const manage = s === "manage" || s.startsWith("manage/") || s === "drafts" || s === "review";
    // (`…/drafts` and `…/review`, as they were linked before Manage: its Posts.)
    const sub = s === "drafts" ? "posts/drafts" : s === "review" ? "posts/review" : s.replace(/^manage\/?/, "") || "posts";
    // MANAGE in the side panel, its pages beneath it: yours always there (owner 10-22, no nav that comes and goes), and
    // the open space's own beneath the space.
    const manageOf = (base, on) => ({ label: "Manage", icon: "edit", href: `${base}/manage`, on,
      menu: SECTIONS.map(([k, label, icon]) => ({ label, icon, href: `${base}/manage/${k}`, on: on && sub.split("/")[0] === k })) });
    at.tabs([manageOf("#/blog", mine && manage), ...(inside ? [{ ...manageOf(at.base, manage), here: true }] : [])], { yoursOn: mine && !manage && !/^(write|edit|p)(\/|$)/.test(s) });
    // WRITING (a new article, a draft, an edit) and an ARTICLE's page: drawn once — never again under its writer.
    const once = s.startsWith("p/")
      ? () => article(decodeURIComponent(s.slice(2)))
      : s === "write" && !at.others
        ? () => write()
        : s.startsWith("write/") && !at.others
          ? () => write({ draftRef: decodeURIComponent(s.slice(6)) })
          : s.startsWith("edit/") && !at.others
            ? () => write({ editRef: decodeURIComponent(s.slice(5)) })
            : null;
    if (once) return void (await once().catch(async e => outer.replaceChildren(theme.state((await ctx.say(e)) ?? "", { failed: true }))));
    // EVERY OTHER PAGE: a VIEW (`ctx.view`, render form) — built again when what it reads changes, put in place only
    // when it differs, never over what is being typed.
    const pageNow = async s => {
      if (at.who === "discover" || at.saved || at.shared || at.following || at.friends) return stream(s);
      if (manage && (mine || inside)) return (await ctx.require("blog-manage")).page({ at: { ...at, me }, sub, articles: here, front: await frontHere(), pageOf, touched: () => (holding = true), draw: () => draw() });
      return blog(s);
    };
    view = ctx.view(outer, {
      render: async () => {
        whole = true;
        const page = await pageNow(s);
        // (Its look or settings STILL ARRIVING: the page says so to its view, which reads it again by itself — a page
        // drawn before they came stayed on "still arriving" when nothing else changed after.)
        return whole ? page : ctx.stated(page, { s: "unknown" });
      },
      hold: () => holding,
    });
  }
  await draw();
  whereCap.onMove(el, () => {
    if (whereCap.key() === drawn) return;
    draw();
  });
}
