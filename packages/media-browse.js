// MEDIA BROWSE, a component: the Audio and Video apps' LIBRARY, in whatever place is open (`where`: everything public,
// yours, a space's, a person's) — its HOME of rows (carry on, new, albums, artists, shows, genres …), a page listing
// each of what it is browsed by (`artists`, `albums`, `genres` …), and a page for ONE of them (an artist, an album, a
// show with its seasons, a genre, a year …). Made from the items that place reads for this person (`where.read`): what
// they may not open is in no list. What goes in which group is `media-catalog`'s; the plain list with its feed bar is
// the app's own (`…/all`).
// IN PUBLIC (`who` "discover") a page of one of them, and a list of their names, is read from that catalog's own public
// list (`catalog`), the newest first and more on asking — never everybody's items sorted here; what this person's own
// places hold beside it (their items, their spaces', whom they follow) is added as it is read.
//
// THE PUBLIC HOME (Audio's and Video's) IS MADE FROM MANY PLACES (`items.front`), a few items from each, never one list of
// the newest: a row that mixes them (`spread`: a busy one takes nobody's room), a row for a space, one for those you
// follow; then, as they come near, what is popular, a few names of each catalog and a genre's own list.
//
// ONE TITLE, SEVERAL UPLOADS (`media-catalog` `titles`): a film, a book or a comic is one card in every row and list, and
// that opens the TITLE's page: what it is, as the upload that plays first says, and each upload as a VERSION, opened on its
// own page (its comments, its views). Which is first: of those this person knows, then the film itself, the best picture.
// Whom nobody here knows, past a few, and what is of another length, is folded away. An album, a show or an audiobook
// several uploaded shows one person's whole, the others' a press away.
//
//   const browse = await ctx.require("media-browse");
//   browse.reads(sub)                       // this address (after the place's) is one of its pages
//   const b = browse.open({ at, app, domain, yours });   host.append(b.el);   b.stop()
export async function start(ctx) {
  const [M, theme, kinds, cards, directory, catalog, rating] = await Promise.all(["media-catalog", "theme", "kinds", "cards", "directory", "catalog", "rating"].map(n => ctx.require(n)));
  const { h, icon, blank } = theme;
  const { removable } = await ctx.require("left-off");
  const style = h("style", { textContent: `@layer components {
    .cw-lib { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-5); }
    .cw-lib-nav { display: flex; gap: var(--cw-space-2); overflow-x: auto; scrollbar-width: none; margin-inline: calc(-1 * var(--cw-gutter)); padding: 2px var(--cw-gutter); }
    .cw-lib-nav a { flex: none; padding: 7px 14px; border-radius: var(--cw-radius-pill); background: var(--cw-hover); color: var(--cw-fg); text-decoration: none; font-size: var(--cw-text-sm); font-weight: 600; }
    .cw-lib-nav a:hover { background: var(--cw-pressed); }
    .cw-lib-nav a[aria-current] { background: var(--cw-fg); color: var(--cw-bg); }
    .cw-lib h2 { margin: 0; font-size: var(--cw-text-xl); letter-spacing: -.01em; }
    .cw-lib .bar { display: flex; align-items: center; min-height: 34px; gap: var(--cw-space-3); min-width: 0; }
    .cw-lib .bar > h2 { flex: 1; min-width: 0; }
    .cw-lib .bar > a { color: var(--cw-muted); font-size: var(--cw-text-sm); font-weight: 600; text-decoration: none; }
    .cw-lib .bar > a:hover { color: var(--cw-fg); text-decoration: underline; }
    .cw-lib .part { display: grid; gap: var(--cw-space-3); min-width: 0; }
    /* A ROW of the home: one line, moved sideways (by hand, or its two arrows where there is a pointer). */
    .cw-lib .line { display: grid; grid-auto-flow: column; grid-auto-columns: var(--tile, 176px); gap: var(--cw-space-4); overflow-x: auto; scroll-snap-type: x proximity; scroll-padding-inline: var(--cw-gutter); scrollbar-width: none; margin-inline: calc(-1 * var(--cw-gutter)); padding: 2px var(--cw-gutter); }
    .cw-lib .line > * { scroll-snap-align: start; }
    .cw-lib .line.wide { --tile: 280px; }
    .cw-lib .arrows { display: flex; gap: 4px; }
    .cw-lib .arrows button { width: 32px; height: 32px; padding: 0; display: grid; place-items: center; border-radius: 50%; border: 1px solid var(--cw-line); background: none; color: var(--cw-fg); cursor: pointer; }
    .cw-lib .arrows button:hover { background: var(--cw-hover); }
    .cw-lib .arrows button:disabled { opacity: .35; cursor: default; }
    .cw-lib .arrows .next svg { transform: scaleX(-1); }
    @media (pointer: coarse) { .cw-lib .arrows { display: none; } }
    .cw-lib .tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(46%, 168px), 1fr)); gap: var(--cw-space-5) var(--cw-space-4); }
    .cw-lib .tiles.wide { grid-template-columns: repeat(auto-fill, minmax(min(100%, 260px), 1fr)); }
    .cw-lib .tile { display: grid; gap: 2px; align-content: start; min-width: 0; color: inherit; text-decoration: none; }
    .cw-lib .art { display: block; position: relative; aspect-ratio: 1; border-radius: var(--cw-radius); overflow: hidden; background: var(--cw-accent-soft); margin-bottom: 8px; box-shadow: var(--cw-shadow); }
    .cw-lib .art.film { aspect-ratio: 16 / 9; }
    .cw-lib .art.film.tall { aspect-ratio: 9 / 16; }
    .cw-lib .art.round { border-radius: 50%; }
    .cw-lib .art img { width: 100%; height: 100%; object-fit: cover; display: block; transition: transform .25s; }
    .cw-lib a:hover > .art img { transform: scale(1.04); }
    .cw-lib .art .cw-face { width: 100%; height: 100%; border-radius: inherit; }
    .cw-lib .art .len { position: absolute; right: 6px; bottom: 6px; background: rgba(0, 0, 0, .8); color: #fff; font-size: var(--cw-text-xs); padding: 1px 5px; border-radius: 4px; font-variant-numeric: tabular-nums; }
    .cw-lib .art .done { position: absolute; left: 0; bottom: 0; height: 4px; background: var(--cw-accent); }
    /* A WRITER, a publisher: their books, one over another (a face nobody gave would be a made-up one). */
    .cw-lib .art.pile { background: none; box-shadow: none; overflow: visible; border-radius: 0; }
    .cw-lib .art.pile img { position: absolute; bottom: 0; left: 50%; width: 58%; height: auto; max-height: 96%; aspect-ratio: 2 / 3; border-radius: 4px 8px 8px 4px; box-shadow: var(--cw-shadow); translate: calc(-50% + var(--n) * 34%) 0; scale: calc(1 - .12 * var(--n) * var(--n)); z-index: calc(3 - var(--z)); }
    .cw-lib a:hover > .art.pile img { transform: none; }
    .cw-lib .top > .art.pile { width: 230px; aspect-ratio: 1.15; box-shadow: none; }
    .cw-lib .tile b { font-weight: 600; line-height: 1.3; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
    .cw-lib .tile span.s { color: var(--cw-muted); font-size: var(--cw-text-sm); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .cw-lib .tile.mid { text-align: center; }
    /* A GENRE, a category, a year: its name on a colour of its own. */
    .cw-lib .words { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(46%, 180px), 1fr)); gap: var(--cw-space-3); }
    .cw-lib .word { position: relative; overflow: hidden; min-height: 92px; box-sizing: border-box; padding: 12px 14px; border-radius: var(--cw-radius); background: var(--of); color: #fff; text-decoration: none; display: grid; align-content: space-between; gap: 2px; }
    .cw-lib .word b { font-size: var(--cw-text-lg); line-height: 1.2; overflow-wrap: anywhere; max-width: 72%; }
    .cw-lib .word span { font-size: var(--cw-text-sm); }
    .cw-lib .word img { position: absolute; right: -16px; bottom: -10px; width: 74px; height: 74px; object-fit: cover; border-radius: var(--cw-radius-sm); transform: rotate(18deg); box-shadow: 0 4px 14px rgba(0, 0, 0, .35); }
    .cw-lib .word:hover { filter: brightness(1.08); }
    /* ONE of them: its picture, what it is, what can be done — on its own picture, blurred. */
    .cw-lib .top { position: relative; isolation: isolate; overflow: hidden; display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: end; gap: var(--cw-space-5); padding: var(--cw-space-5); border-radius: var(--cw-radius); background: #26282e; color: #fff; }
    .cw-lib .top > .back { position: absolute; inset: -40px; z-index: -1; opacity: .55; }
    .cw-lib .top > .back img { width: 100%; height: 100%; object-fit: cover; filter: blur(36px) saturate(1.3); }
    .cw-lib .top::before { content: ""; position: absolute; inset: 0; z-index: -1; background: linear-gradient(180deg, rgba(0, 0, 0, .3), rgba(0, 0, 0, .62)); }
    .cw-lib .top > .art { width: 208px; margin: 0; box-shadow: 0 10px 34px rgba(0, 0, 0, .45); }
    .cw-lib .top > .art.film { width: 320px; }
    .cw-lib .top .what { display: grid; gap: 6px; min-width: 0; }
    .cw-lib .top .what > span { font-size: var(--cw-text-sm); }
    .cw-lib .top h1 { margin: 0; font-size: clamp(1.7rem, 4.4cqi + .6rem, 3.2rem); line-height: 1.08; letter-spacing: -.025em; overflow-wrap: anywhere; }
    .cw-lib .top a { color: #fff; font-weight: 600; }
    .cw-lib .top .do { display: flex; flex-wrap: wrap; gap: var(--cw-space-2); margin-top: var(--cw-space-3); }
    .cw-lib .top .do button { display: inline-flex; align-items: center; gap: 8px; font: inherit; font-weight: 650; padding: 10px 20px; border-radius: var(--cw-radius-pill); border: 1px solid rgba(255, 255, 255, .55); background: rgba(0, 0, 0, .25); color: #fff; cursor: pointer; }
    .cw-lib .top .do button.main { background: #fff; border-color: #fff; color: #17181b; }
    .cw-lib .top .do button:hover { filter: brightness(.9); }
    .cw-lib-in { container-type: inline-size; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-5); }
    @media (max-width: 640px) {
      .cw-lib { gap: var(--cw-space-5); }
      .cw-lib .line { --tile: 140px; gap: var(--cw-space-3); } .cw-lib .line.wide { --tile: 232px; }
      .cw-lib .top { grid-template-columns: minmax(0, 1fr); justify-items: center; text-align: center; gap: var(--cw-space-4); padding: var(--cw-space-4); }
      .cw-lib .top > .art { width: min(200px, 56vw); } .cw-lib .top > .art.film { width: 100%; }
      .cw-lib .top .do { justify-content: center; }
    }
    /* TRACKS: a number, or the cover, that plays it; its name, over who it is by; how long. */
    .cw-lib .tracks { display: grid; }
    .cw-lib .track { display: grid; grid-template-columns: 44px minmax(0, 1fr) auto; align-items: center; gap: var(--cw-space-3); padding: 7px var(--cw-space-2); border-radius: var(--cw-radius-sm); }
    .cw-lib .track.on .n b, .cw-lib .track.on .at.no { color: var(--cw-accent); }
    .cw-lib .track:hover { background: var(--cw-hover); }
    .cw-lib .track.film { grid-template-columns: 168px minmax(0, 1fr) auto; align-items: start; padding-block: 10px; }
    .cw-lib .track .at { position: relative; width: 44px; height: 44px; padding: 0; border: 0; border-radius: var(--cw-radius-sm); overflow: hidden; background: none; color: var(--cw-muted); font: inherit; font-variant-numeric: tabular-nums; cursor: pointer; display: grid; place-items: center; }
    .cw-lib .track .at img { width: 100%; height: 100%; object-fit: cover; }
    .cw-lib .track .at > .go { position: absolute; inset: 0; display: grid; place-items: center; color: #fff; background: rgba(0, 0, 0, .38); }
    .cw-lib .track .at > .go.bare { opacity: 0; }
    .cw-lib .track:hover .at > .go.bare, .cw-lib .track .at:focus-visible > .go.bare { opacity: 1; }
    .cw-lib .track .at.no { grid-template-columns: auto auto; gap: 4px; }
    .cw-lib .track .at.no:hover { color: var(--cw-fg); }
    .cw-lib .track .at.no .cw-i { width: .95em; height: .95em; }
    .cw-lib .track.film .art { margin: 0; }
    .cw-lib .track .n { min-width: 0; display: grid; gap: 1px; color: inherit; text-decoration: none; }
    .cw-lib .track .n b { font-weight: 600; overflow-wrap: anywhere; }
    .cw-lib .by { cursor: pointer; }
    .cw-lib .by:hover { text-decoration: underline; color: var(--cw-fg); }
    .cw-lib .track .n > span { color: var(--cw-muted); font-size: var(--cw-text-sm); overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
    .cw-lib .track .len { color: var(--cw-muted); font-size: var(--cw-text-sm); font-variant-numeric: tabular-nums; }
    @media (max-width: 640px) { .cw-lib .track.film { grid-template-columns: 124px minmax(0, 1fr) auto; } }
    .cw-lib .disc { margin: var(--cw-space-3) 0 2px; font-size: var(--cw-text-sm); font-weight: 600; color: var(--cw-muted); }
    .cw-lib .seasons { display: flex; flex-wrap: wrap; gap: var(--cw-space-2); }
    .cw-lib .seasons button { font: inherit; font-size: var(--cw-text-sm); font-weight: 600; padding: 7px 14px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-pill); background: none; color: var(--cw-fg); cursor: pointer; }
    .cw-lib .seasons button[aria-pressed="true"] { background: var(--cw-fg); color: var(--cw-bg); border-color: transparent; }
    .cw-lib .fix { display: flex; flex-wrap: wrap; align-items: center; gap: var(--cw-space-2) var(--cw-space-3); position: sticky; top: 0; z-index: 2; background: var(--cw-bg); padding: var(--cw-space-2) 0; }
    .cw-lib .fix label, .cw-lib .track.pick { cursor: pointer; }
    .cw-lib .fix .s { color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-lib .track.pick { grid-template-columns: 24px 44px minmax(0, 1fr) auto; }
    .cw-lib input[type=checkbox] { width: 20px; height: 20px; margin: 0; accent-color: var(--cw-accent); }
}` });
  style.textContent += `@layer components {
    /* A TITLE's versions: who uploaded each, what sets it apart. */
    .cw-lib .vers { display: grid; }
    .cw-lib .ver { display: grid; grid-template-columns: 40px minmax(0, 1fr) auto; align-items: center; gap: var(--cw-space-3); width: 100%; box-sizing: border-box; padding: 10px var(--cw-space-2); border: 0; border-top: 1px solid var(--cw-line); background: none; color: inherit; font: inherit; text-align: start; text-decoration: none; cursor: pointer; }
    .cw-lib .vers > .ver:first-child { border-top: 0; }
    .cw-lib .ver:hover { background: var(--cw-hover); }
    .cw-lib .ver .n { display: grid; gap: 2px; min-width: 0; }
    .cw-lib .ver .n b { font-weight: 600; overflow-wrap: anywhere; }
    .cw-lib .ver .n span { color: var(--cw-muted); font-size: var(--cw-text-sm); overflow-wrap: anywhere; }
    .cw-lib .ver .tag { padding: 3px 10px; border-radius: var(--cw-radius-pill); background: var(--cw-hover); font-size: var(--cw-text-sm); font-weight: 600; white-space: nowrap; }
    .cw-lib .ver[aria-pressed="true"] .tag { background: var(--cw-fg); color: var(--cw-bg); }
    .cw-lib details.vers-more > summary { cursor: pointer; padding: 10px var(--cw-space-2); font-weight: 600; color: var(--cw-muted); border-top: 1px solid var(--cw-line); }
    .cw-lib details.vers-more > summary:hover { color: var(--cw-fg); }
    .cw-lib .part > .s { margin: 0; color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-lib .about { margin: 0; white-space: pre-line; overflow-wrap: anywhere; max-width: 72ch; }
    .cw-lib .top > .art.cover { width: 190px; aspect-ratio: 2 / 3; }
}`;
  document.head.append(style);

  // WHAT EACH APP IS BROWSED BY, in its order: a page of ONE KIND (`kind/movie`), or of a dimension (`media-catalog`).
  const LISTS = { artists: "artist", albums: "album", shows: "show", podcasts: "show", books: "book", genres: "genre", categories: "category", years: "year", people: "person", authors: "author", publishers: "publisher" };
  const NAV = {
    audio: [["", "Overview"], ["songs", "Songs"], ["albums", "Albums"], ["artists", "Artists"], ["podcasts", "Podcasts"], ["books", "Audiobooks"], ["genres", "Genres"], ["categories", "Categories"], ["people", "Hosts and narrators"], ["years", "Years"], ["all", "Everything"]],
    video: [["", "Overview"], ["movies", "Movies"], ["shows", "Shows"], ["music", "Music videos"], ["shorts", "Shorts"], ["artists", "Artists"], ["people", "Cast and directors"], ["genres", "Genres"], ["categories", "Categories"], ["years", "Years"], ["all", "Everything"]],
    // (Book's first page is its shelf, the app's own list.)
    book: [["", "Books"], ["authors", "Authors"], ["publishers", "Publishers"], ["years", "Years"]],
  };
  const OF_KIND = { songs: "music", movies: "movie", music: "music-video", shorts: "short" };
  const PAGES = new Set([...Object.keys(LISTS), ...Object.keys(OF_KIND), "unsorted"]);
  const reads = sub => !sub || PAGES.has(sub) || !!M.readPath(sub);

  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const fileOf = it => it.files?.find(f => f?.duration || f?.preview) ?? it.files?.[0] ?? null;
  const coverOf = it => it?.files?.find(f => f?.preview)?.preview ?? null;
  const tintOf = seed => theme.face("", seed).style.getPropertyValue("--of");
  // The chips over every page of the library, the plain list's too.
  // (On a phone the one open is moved into sight.)
  const nav = (at, domain, on) => {
    const n = chips(at, domain, on);
    const cur = n.querySelector("[aria-current]");
    if (cur) requestAnimationFrame(() => (n.scrollLeft = cur.offsetLeft - n.offsetLeft - (n.clientWidth - cur.offsetWidth) / 2));
    return n;
  };
  // (WHAT IS ASKED FOR, `request-page`: everybody's, so beside everybody's things and your own; no space's, no person's.)
  const navOf = (at, domain) => at.who === "discover" || at.who === "mine" ? [NAV[domain][0], ["requests", "Requests"], ...NAV[domain].slice(1)] : NAV[domain];
  const chips = (at, domain, on) => h("nav", { className: "cw-lib-nav", ariaLabel: "Browse" }, ...navOf(at, domain).map(([sub, label]) => h("a", { href: at.href(sub), textContent: label, ...(sub === on ? { ariaCurrent: "page" } : {}) })));

  // PLAY a list from one of it on (`now-playing`: the page's one player, which goes on when this page is left).
  async function play(it, list, { outside }) {
    const now = await ctx.require("now-playing");
    await now.play({ item: it.ref, outside: await outside(it.ref) }, { list: list.map(x => x.ref) });
  }
  const shuffled = list => {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };

  function open({ at, app, domain, yours = "Yours" }) {
    const audio = domain === "audio";
    const video = domain === "video";
    const mine = it => it.by === at.me;
    const outside = async ref => (await ctx.require("items")).outsideOf(ref);
    // (One of another app's — a writer's audiobook, on their page in Book: its page there.)
    const APP = { audio: "audio", video: "video", book: "book", image: "image" };
    const here = it => kinds.domain(it.kind) === domain;
    const placeOf = (it, sub) => (here(it) ? at.href(sub) : `#/${at.who === "discover" ? "discover/" : ""}${APP[kinds.domain(it.kind)] ?? "drive"}/${sub}`);
    const pageOf = it => placeOf(it, `p/${it.ref}`);
    const el = h("div", { className: "cw-lib" });
    const body = h("div", { className: "cw-lib-in" });
    const said = h("p", { className: "said", role: "alert", hidden: true });
    const failed = e => ((said.textContent = ctx.say(e)), (said.hidden = false));
    // WHAT PLAYS NOW, marked on its rows.
    const rows = new Map(); // a file's key → its rows here
    let playing = null;
    const keyOf = f => f?.root ?? f?.inline?.slice(0, 64) ?? null;
    const mark = () => rows.forEach((rs, k) => rs.forEach(r => r.classList.toggle("on", !!k && k === playing)));
    const told = ctx.optional("media browse: playing", ctx.require("now-playing").then(now => now.onChange(s => ((playing = s?.key ?? null), mark()))), () => null);
    const start = (it, list) => ((said.hidden = true), play(it, list, { outside }).catch(failed));
    const sub = at.sub;
    const one = M.readPath(sub);
    const NAV_OF = { film: "movies", work: "", comic: "", artist: "artists", album: "albums", show: audio ? "podcasts" : "shows", book: "books", author: audio ? "books" : "authors", publisher: "publishers", genre: "genres", category: "categories", year: "years", person: "people" };
    el.append(nav(at, domain, one ? NAV_OF[one.by] : sub), said, body);

    // ---- PARTS
    const art = (src, { round = false, film = false, tall = false, seed = "", none = domain, len = null, done = null } = {}) =>
      h("span", { className: `art${round ? " round" : ""}${film ? " film" : ""}${tall ? " tall" : ""}` }, src ? (film ? theme.framed(src, { tall, loading: "lazy" }) : h("img", { src, alt: "", loading: "lazy" })) : round ? sized(theme.face(seed, seed)) : blank(none), len ? h("span", { className: "len", textContent: cards.clock(len) }) : null, done ? h("i", { className: "done", style: `width:${Math.round(done * 100)}%` }) : null);
    // (A mark as large as the round it fills.)
    const sized = f => ((f.style.fontSize = "120px"), f);
    // One of what it is browsed by, as a tile.
    const ROUND = new Set(["artist", "person", "author"]);
    // Of books: their covers (the first in front), or nothing where none has one.
    const pile = g => {
      const covers = domain === "book" && ["author", "publisher"].includes(g.by) ? [...new Set(byYear(g.items).map(coverOf).filter(Boolean))].slice(0, 3) : [];
      return covers.length ? h("span", { className: "art pile" }, ...covers.map((src, i) => { const img = h("img", { src, alt: "", loading: "lazy" }); img.style.setProperty("--n", String([0, 1, -1][i])); img.style.setProperty("--z", String(i)); return img; })) : null;
    };
    const byYear = list => [...list].sort((a, b) => (lib.details(b).year ?? 0) - (lib.details(a).year ?? 0) || (b.at ?? 0) - (a.at ?? 0));
    const unit = g => (!g.items.length || g.few ? "" : `${countOf(g)}${g.some ? " or more" : ""}`);
    // (A film two people uploaded is one.)
    const titlesIn = g => new Set(g.items.map(i => lib.titleOf(i)?.key ?? i.ref)).size;
    const countOf = g => (g.by === "show" ? plural(g.items.length, "episode") : g.by === "book" ? plural(g.items.length, "part") : domain === "book" ? plural(titlesIn(g), "book") : audio ? plural(g.items.length, g.items.every(i => i.kind === "music") ? "song" : "track") : plural(titlesIn(g), "video"));
    const tileOf = g =>
      h("a", { className: `tile${ROUND.has(g.by) ? " mid" : ""}`, href: at.href(g.path) }, pile(g) ?? art(g.cover, { round: ROUND.has(g.by), film: video && !ROUND.has(g.by), seed: g.name }), h("b", { textContent: g.name }), h("span", { className: "s", textContent: [g.sub, g.by === "album" ? g.year : null, g.few && ["show", "book"].includes(g.by) && !g.sub ? cards.ago(g.at) : null, g.by === "album" && g.sub ? null : unit(g)].filter(Boolean).join(" · ") }));
    const wordOf = g => {
      const w = h("a", { className: "word", href: at.href(g.path) }, h("b", { textContent: g.name }), h("span", { textContent: unit(g) }), g.cover ? h("img", { src: g.cover, alt: "", loading: "lazy" }) : null);
      w.style.setProperty("--of", tintOf(g.key));
      return w;
    };
    // An item itself, as a tile. (Its name with its content rating beside it.)
    const markedName = it => h("b", {}, it.title, rating.mark(it));
    const by = it => {
      const d = lib.details(it);
      const name = d.artist || d.show || d.book || d.author;
      return name ? cards.maker(it, pageOf(it), name) : directory.nameEl(it.by, "span");
    };
    // (`title`: it stands for all its versions — its name, its picture, how many — and opens the title's page.)
    const itemTile = (it, { done = null, title = null, tall = false } = {}) => {
      if (title) return titleTile(title);
      if (kinds.domain(it.kind) === "book") return cards.card(it, { href: pageOf(it), actions: [] });
      const f = fileOf(it);
      const d = lib.details(it);
      const line = it.kind === "movie" ? [d.year, d.genres[0]].filter(Boolean).join(" · ") : it.kind === "episode" && d.show ? [d.show, numbered(d)].filter(Boolean).join(" · ") : null;
      return h("a", { className: "tile", href: pageOf(it) }, art(coverOf(it), { film: video, tall, len: f?.duration, done }), markedName(it), h("span", { className: "s" }, line || by(it)));
    };
    // (One left part way, as `now.recent` gives it: how far, and a way to take it off that row.)
    const leftTile = (x, it) => removable(itemTile(it, { done: x.of ? x.at / x.of : 0 }), x, it.title || "Untitled");
    const versions = t => plural(t.versions.length, "version");
    function titleTile(t) {
      const it = t.item;
      if (kinds.domain(it.kind) === "book") {
        const c = cards.card({ ...it, title: t.name, files: t.cover && !coverOf(it) ? [{ ...it.files?.[0], preview: t.cover }] : it.files }, { href: placeOf(it, t.path), actions: [], by: false });
        (c.querySelector(".in") ?? c).append(h("span", { className: "s", textContent: versions(t) }));
        return c;
      }
      return h("a", { className: "tile", href: placeOf(it, t.path) }, art(t.cover, { film: true, len: fileOf(it)?.duration }), h("b", {}, t.name, rating.mark(it)), h("span", { className: "s", textContent: [t.year, versions(t)].filter(Boolean).join(" · ") }));
    }
    // Items as their tiles, one for each title.
    const tilesOf = its => M.titles(its, { lib }).map(x => itemTile(x.item, { title: x.title }));
    const numbered = d => (d.season != null && d.episode != null ? `S${d.season} E${d.episode}` : d.episode != null ? `Episode ${d.episode}` : "");
    const bar = (title, href = null, extra = null) => h("div", { className: "bar" }, h("h2", { textContent: title }), href ? h("a", { href, textContent: "See all", ariaLabel: `See all: ${title}` }) : null, extra);
    function shelf(title, tiles, { href = null, wide = false } = {}) {
      if (!tiles.length) return null;
      const line = h("div", { className: `line${wide ? " wide" : ""}` }, ...tiles);
      const go = dir => h("button", { type: "button", className: dir > 0 ? "next" : "prev", ariaLabel: dir > 0 ? `More of ${title}` : `Back in ${title}`, onclick: () => line.scrollBy({ left: dir * line.clientWidth * 0.85, behavior: "smooth" }) }, icon("back"));
      const arrows = h("div", { className: "arrows", hidden: true }, go(-1), go(1));
      const sizes = () => {
        arrows.style.display = line.scrollWidth > line.clientWidth + 4 ? "" : "none";
        arrows.firstChild.disabled = line.scrollLeft < 4;
        arrows.lastChild.disabled = line.scrollLeft + line.clientWidth > line.scrollWidth - 4;
      };
      arrows.hidden = false;
      line.addEventListener("scroll", sizes, { passive: true });
      new ResizeObserver(sizes).observe(line);
      return h("section", { className: "part" }, bar(title, href, arrows), line);
    }
    const block = (title, kids, cls, href = null) => (kids.length ? h("section", { className: "part" }, title ? bar(title, href) : null, h("div", { className: cls }, ...kids)) : null);

    // A TRACK (or an episode, a film): `list` is what plays on after it; `no`: its number in place of its cover.
    function track(it, list, { no = undefined, sub: line = null } = {}) {
      const f = fileOf(it);
      const len = f?.duration ? h("span", { className: "len", textContent: cards.clock(f.duration) }) : h("span");
      const name = `Play ${it.title}`;
      if (video)
        return h("div", { className: "track film" }, h("a", { href: pageOf(it), ariaLabel: it.title }, art(coverOf(it), { film: true })), h("a", { className: "n", href: pageOf(it) }, markedName(it), h("span", {}, line ?? by(it)), it.body ? h("span", { textContent: it.body.slice(0, 200) }) : null), len);
      const src = coverOf(it);
      const at_ = no !== undefined ? h("button", { type: "button", className: "at no", ariaLabel: name, onclick: () => start(it, list) }, no != null ? h("span", { textContent: no }) : null, icon("play")) : h("button", { type: "button", className: "at", ariaLabel: name, onclick: () => start(it, list) }, src ? h("img", { src, alt: "", loading: "lazy" }) : blank("audio"), h("span", { className: `go${src ? "" : " bare"}` }, icon("play")));
      const row = h("div", { className: "track" }, at_, h("a", { className: "n", href: pageOf(it) }, markedName(it), line === "" ? null : h("span", {}, line ?? by(it))), len);
      const k = keyOf(f);
      if (k) (rows.get(k) ?? rows.set(k, []).get(k)).push(row), row.classList.toggle("on", k === playing);
      return row;
    }
    const tracks = (list, o = () => ({})) => h("div", { className: "tracks" }, ...list.map(it => track(it, list, o(it))));

    // ---- WHAT IS READ: this place's items, whenever made. Lately first (drawn at once); the rest behind it.
    let lib = M.of([]);
    let whole = false;
    let behind = null;
    let going = []; // what was left part way (`now-playing`: podcasts, audiobooks, long videos), the last first
    const begun = async () => {
      if (at.guest || sub || !["mine", "discover"].includes(at.who)) return [];
      const now = await ctx.require("now-playing");
      return now.recent(kinds.inDomain(domain));
    };
    // WHOSE COMES FIRST among several uploads of one thing: one's own, those of whom one follows and of one's spaces.
    // (Accounts known to be a company's go before them, once they can be told: here.)
    let known_ = new Set();
    const order = { trusts: it => known_.has(it.by) || known_.has(String(it.ref).split("/")[0]), tall: Math.round((globalThis.screen?.height ?? 1080) * (globalThis.devicePixelRatio || 1)) };
    const knows = at.guest ? Promise.resolve() : ctx.optional("media browse: who is known here", catalog.known().then(s => void (known_ = new Set(s))), () => null);
    knows.then(() => known_.size && el.isConnected && (fromMany ? paint() : view.refresh()));
    const LATELY = 60;
    const readAll = async window => {
      const items = await ctx.require("items");
      // (HOME: what is public, and — logged in — what your spaces, whom you follow and you have.)
      return at.who === "discover" ? items.feed({ open: true }, { kinds: kinds.inDomain(domain), sort: "new", window, hidden: true }) : at.read({ window, hidden: true });
    };

    // ---- READ FROM THE PUBLIC CATALOGS
    const listedBy = !one && !!LISTS[sub];
    let fromLists = at.who === "discover" && (!!one || listedBy);
    const got = new Map(); // ref → item: what was read of the one open
    let next; // where to read on (undefined: not read yet; null: that is all)
    let own = []; // this person's own places' items
    let ownRead = null;
    // Whose page shows what they made in every app (a writer's books and audiobooks; an artist's songs and music videos).
    const EVERYWHERE = new Set(["artist", "author", "person"]);
    const kindsOf = by => (EVERYWHERE.has(by) ? kinds.inCatalog(by) : kinds.inDomain(domain));
    // (What stands in an order is read whole; of the rest, the newest, and more on asking.)
    const WHOLE = new Set(["album", "show", "book", "film", "work", "comic"]);
    const [PAGE, MOST] = [60, 1500];
    // WHAT THIS PERSON's SETTINGS HIDE of what is on this page: said under it (`rating.left`), never gone without a word.
    const hid = new Map();
    const covered = its => its?.forEach(it => hid.set(it.ref, it));
    const isUnder = it => M.placesOf(it).some(p => p.by === one.by && p.key === M.keyOf(one.names));
    const leftOut = () => rating.left([...hid.values()].filter(it => !one || isUnder(it)));
    async function more() {
      const page = await catalog.read.strict(one.by, one.names, { kinds: kindsOf(one.by), n: PAGE, from: next ?? null });
      for (const it of page.items) got.set(it.ref, it);
      covered(page.hidden);
      page.missing.forEach(ref => missing.add(ref));
      next = page.next;
      arriving = page.arriving;
    }
    let arriving = false;
    let looks = 0;
    // (A title: its maker's list as well, `M.madeBy`.)
    let makers = null;
    const fromMaker = async () => {
      const m = M.titled(one.by) ? M.madeBy(one.by, one.pick[0]) : null;
      const page = m ? await catalog.read(m.by, m.names, { kinds: kindsOf(one.by), n: PAGE }) : null;
      const more = M.named(page?.items ?? [], one.by, one.names[0]).filter(it => !got.has(it.ref));
      for (const it of more) got.set(it.ref, it);
      if (more.length && next !== undefined) view.refresh();
    };
    // (Listed and not there: gone, or its place still arriving: asked again when something has.)
    const missing = new Set();
    async function arrived() {
      if (!missing.size) return;
      const its = await catalog.check.strict(one.by, one.names, [...missing], { kinds: kindsOf(one.by) });
      arriving = its.state?.s === "unknown";
      for (const it of its) missing.delete(it.ref), got.set(it.ref, it);
      covered(its.state?.hid);
      its.state?.hid?.forEach(it => missing.delete(it.ref));
    }
    async function fromCatalog() {
      if (!at.guest && !ownRead) {
        const ks = one ? kindsOf(one.by) : kinds.inDomain(domain);
        ownRead = ctx.background("media browse: your places", ctx.require("items").then(items => items.feed({ feed: true }, { kinds: ks, sort: "new", window: "all", hidden: true })).then(its => (covered(its?.state?.hid), its?.length && ((own = its), view.refresh()))));
      }
      if (one) {
        makers ??= ctx.background("media browse: its maker's list", fromMaker());
        await (next === undefined ? more() : arrived());
        // (Some still arriving end nothing: a made-up entry is one that never comes. Three reads in a row with nothing: Show more.)
        for (let none = 0; next && none < 3 && (WHOLE.has(one.by) || !got.size) && got.size < MOST; ) {
          const had = got.size;
          await more();
          none = got.size > had ? 0 : none + 1;
        }
        if (!got.size) await makers;
        const its = [...got.values(), ...own.filter(i => !got.has(i.ref))];
        if (its.length) return its;
        // (Looked for a few times, then drawn as it is: its place may be closed for good. What comes later is still drawn.)
        if (arriving && looks < 6) return setTimeout(() => view.refresh(), 1500 * ++looks), ctx.stated([], { s: "unknown", why: "its items are arriving" });
        return missing.size || hid.size ? [] : null; // (what was listed is gone: nothing here. Nothing listed: read as before the catalogs)
      }
      if (!known.parts) await moreNames();
      return known.names.length || own.length ? { own, names: known.names.length } : null;
    }
    // THE NAMES, a part at a time (by first letter), until a page is full.
    const known = { parts: null, at: 0, names: [] };
    const NAMES = 60;
    async function moreNames() {
      const by = LISTS[sub];
      const full = known.names.length + NAMES;
      if (!known.parts) {
        const first = await catalog.names.strict(by, domain);
        known.parts = first.parts;
        known.names.push(...first.names);
        known.at = 1;
      }
      while (known.at < known.parts.length && known.names.length < full) {
        const some = known.parts.slice(known.at, known.at + 6);
        known.at += some.length;
        for (const p of await Promise.all(some.map(part => catalog.names.strict(by, domain, { part })))) known.names.push(...p.names);
      }
    }
    // ONE NAME's tile: its picture and how many, from the newest under it, read as it comes into sight; a name with
    // nothing behind it now (what it named was removed, or was never there) goes.
    const seen = new Map(); // a name's key → its group (null: nothing)
    const near = new IntersectionObserver(es => es.forEach(e => e.isIntersecting && (near.unobserve(e.target), e.target.look?.())), { rootMargin: "300px" });
    function nameTile(by, names, draw) {
      const key = M.keyOf(names);
      const g0 = { by, key, names, name: names.at(-1), sub: names.length > 1 ? names[0] : "", path: M.pathOf(by, ...names), items: [], cover: null };
      const set = g => (g ? draw(g) : null);
      if (seen.has(key)) return set(seen.get(key));
      let tile = draw(g0);
      const look = (tries = 0) => ctx.background("media browse: a name", (async () => {
        // (Not answered in time: looked for again, like one still arriving.)
        const page = await catalog.read.strict(by, names, { kinds: kinds.inDomain(domain), n: 12 }).catch(e => ({ items: [], next: null, arriving: true, e }));
        if (page.e && tries >= 6) throw page.e;
        const g = M.of(page.items, order).find(by, names);
        // (Some of them on their way: what has come is drawn, and the rest looked for.)
        const later = page.arriving && tries < 6;
        if (g || !later) {
          seen.set(key, g ? { ...g, some: !!page.next || later } : null);
          const now = set(seen.get(key));
          now ? tile.replaceWith(now) : tile.remove();
          tile = now ?? tile;
        }
        if (later) setTimeout(() => tile.isConnected && look(tries + 1), 1500 * (tries + 1));
      })());
      tile.look = look;
      near.observe(tile);
      return tile;
    }
    // More of what is open: read, and drawn.
    const moreButton = (has, read) => {
      if (!has) return null;
      const b = h("button", { type: "button", className: "cw-btn", style: "justify-self:center", textContent: "Show more", onclick: () => ((b.disabled = true), read().then(() => view.refresh(), e => ((b.disabled = false), failed(e)))) });
      return b;
    };

    // ---- THE HOME
    const latest = list => [...list].sort(kinds.newer);
    const viewed = list => [...list].sort((a, b) => (b.counts?.view ?? 0) - (a.counts?.view ?? 0) || kinds.newer(a, b));
    const most = gs => [...gs].sort((a, b) => b.views - a.views || b.items.length - a.items.length || b.at - a.at);
    const of = kind => lib.items.filter(i => (kind === "short" ? kinds.isShort(i) : i.kind === kind));
    // SHORTS stand upright, side by side, in a row and on a page of their own.
    const shortTile = it => itemTile(it, { tall: true });
    function home() {
      const all = lib.items;
      const pop = viewed(all).filter(i => i.counts?.view);
      const g = by => lib.groups(by);
      const n = 20;
      const words = (title, by, href) => block(title, most(g(by)).slice(0, 8).map(wordOf), "words", at.href(href));
      // (An album, a show or an audiobook of one's newest things stands for its tracks: a page of twelve songs is one tile.)
      const fresh = [];
      const seen = new Set();
      for (const it of latest(all)) {
        const group = ["album", "show", "book"].flatMap(by => lib.within(by, [it]))[0];
        if (group && group.items.length > 1) seen.has(group.path) || (seen.add(group.path), fresh.push(tileOf(group)));
        else {
          const t = lib.titleOf(it);
          if (t && t.versions.length > 1) seen.has(t.key) || (seen.add(t.key), fresh.push(titleTile(t)));
          else fresh.push(itemTile(it));
        }
        if (fresh.length >= n) break;
      }
      const wide = { wide: video };
      const byRef = new Map(all.map(i => [i.ref, i]));
      const left = going.filter(x => byRef.has(x.ref)).map(x => leftTile(x, byRef.get(x.ref)));
      const carryOn = shelf(audio ? "Continue listening" : "Continue watching", left, wide);
      return audio
        ? [
            carryOn,
            shelf("New", fresh, { href: at.href("all") }),
            pop.length > 3 ? shelf("Popular", pop.slice(0, n).map(i => itemTile(i))) : null,
            shelf("Albums", latest(g("album")).slice(0, n).map(tileOf), { href: at.href("albums") }),
            shelf("Artists", most(g("artist")).slice(0, n).map(tileOf), { href: at.href("artists") }),
            shelf("Podcasts", latest(g("show")).slice(0, n).map(tileOf), { href: at.href("podcasts") }),
            shelf("Audiobooks", latest(g("book")).slice(0, n).map(tileOf), { href: at.href("books") }),
            words("Genres", "genre", "genres"),
            words("Categories", "category", "categories"),
            loose(),
          ]
        : [
            carryOn,
            shelf("New", fresh, { href: at.href("all"), ...wide }),
            pop.length > 3 ? shelf("Popular", tilesOf(pop).slice(0, n), wide) : null,
            shelf("Movies", tilesOf(latest(of("movie"))).slice(0, n), { href: at.href("movies"), ...wide }),
            shelf("Shows", latest(g("show")).slice(0, n).map(tileOf), { href: at.href("shows"), ...wide }),
            shelf("Shorts", latest(of("short")).slice(0, n).map(shortTile), { href: at.href("shorts") }),
            shelf("Music videos", latest(of("music-video")).slice(0, n).map(i => itemTile(i)), { href: at.href("music"), ...wide }),
            // A row for each genre with enough in it.
            ...most(g("genre")).filter(x => x.items.length >= 3).slice(0, 4).map(x => shelf(x.name, tilesOf(x.items).slice(0, n), { href: at.href(x.path), ...wide })),
            words("Genres", "genre", "genres"),
            words("Categories", "category", "categories"),
            loose(),
          ];
    }
    // ---- THE PUBLIC HOME, from many places
    const N = 20;
    const placeOf_ = it => it.board?.id ?? it.by;
    const few = g => ({ ...g, few: true }); // (a group made of the few read: how many it has is not known)
    // A ROW's ITEMS AS ITS CARDS, the one place: a film stands for all its uploads, an album, a show or an audiobook for its
    // tracks. [{ key, as, make }]
    // (`as`: what it is drawn from — a card is made again only when that changed.)
    function cardsOf(its, n = N) {
      const out = new Map();
      for (const it of its) {
        const t = lib.titleOf(it);
        if (t && t.versions.length > 1) {
          if (!out.has(t.key)) out.set(t.key, { key: t.key, as: JSON.stringify([t.path, t.name, t.year, t.cover, t.item.ref, t.versions.length]), make: () => titleTile(t) });
          if (out.size >= n) break;
          continue;
        }
        const g = ["album", "show", "book"].flatMap(by => lib.within(by, [it]))[0];
        const key = g && g.items.length > 1 ? g.path : it.ref;
        if (!out.has(key)) out.set(key, key === it.ref ? { key, as: JSON.stringify(it), make: () => itemTile(it) } : groupCard(g));
        if (out.size >= n) break;
      }
      return [...out.values()];
    }
    // (One from each in turn — whose: its place, or what `of` says — the newest place first: in the order of time alone
    // the first six on a row were one busy space's.)
    const mixed = (its, of = placeOf_) => cardsOf(M.spread(latest(its), of));
    const groupCard = (g, draw = tileOf) => ({ key: g.path, as: JSON.stringify([g.name, g.sub, g.year, g.at, g.cover]), make: () => draw(few(g)) });
    // The rows on the page, each kept as it is drawn again: its place sideways, and every card that did not change.
    const page = h("div", { className: "cw-lib-in" });
    const drawnRows = new Map(); // id → { el, host, cards: key → { as, el } }
    function row(id, title, cards_, { href = null, wide = false, words: ws = false } = {}) {
      if (!cards_.length) return drawnRows.delete(id), null;
      const had = drawnRows.get(id);
      const cards = new Map(cards_.map(c => [c.key, had?.cards.get(c.key)?.as === c.as ? had.cards.get(c.key) : { as: c.as, el: c.make() }]));
      const els = [...cards.values()].map(c => c.el).filter(Boolean);
      if (!els.length) return drawnRows.delete(id), null;
      // (Its arrows look again at how much there is: the row itself stays as wide as it was.)
      // (Still at its start: it stays there. The browser follows the card it had snapped to as others come in before it.)
      if (had) {
        const start = had.host.scrollLeft < 5;
        (had.cards = cards), inPlace(had.host, els);
        if (start) had.host.scrollLeft = 0;
        had.host.dispatchEvent(new Event("scroll"));
        return had.el;
      }
      const el = ws ? block(title, els, "words", href) : shelf(title, els, { href, wide });
      drawnRows.set(id, { el, host: el.lastElementChild, cards });
      return el;
    }
    // (Only what is not where it belongs is moved: an element taken off the page loses how far it was scrolled.)
    function inPlace(host, els) {
      const want = new Set(els);
      for (const c of [...host.children]) if (!want.has(c)) c.remove();
      els.forEach((e, i) => host.children[i] !== e && host.insertBefore(e, host.children[i] ?? null));
    }
    // READ AS IT COMES NEAR, once, after the first rows have what they need: { [id]: what it gave }.
    const later = new Map(); // id → { asked, got, tries }
    const reached = new IntersectionObserver(es => es.forEach(e => e.isIntersecting && (reached.unobserve(e.target), e.target.reach?.())), { rootMargin: "200px" });
    const marks = new Map();
    function whenNear(id, reads) {
      if (!arrivedAll || reads.every(([k]) => later.get(k)?.asked)) return marks.get(id)?.remove(), null;
      const m = marks.get(id) ?? marks.set(id, h("i", { ariaHidden: "true", style: "height:1px;margin-top:-1px" })).get(id);
      m.reach = () => reads.forEach(([k, read]) => {
        const x = later.get(k) ?? { asked: false, got: null, tries: 0 };
        if (x.asked) return;
        x.asked = true;
        later.set(k, x);
        // (Null: still arriving. Asked again a few times, a little later each.)
        ctx.background(`media browse: ${k}`, read().then(got => {
          if (got === null && ++x.tries < 6) return void setTimeout(() => ((x.asked = false), paint()), 1500 * x.tries);
          x.got = got;
          paint();
        }));
      });
      reached.observe(m);
      return m;
    }
    let parts = [];
    let arrivedAll = false;
    let spacesShown = []; // (in the order they came: a row stays where it is as others arrive)
    // A FEW NAMES of a catalog: some of its letters, drawn by lot and the same all day.
    async function someNames(by) {
      const day = Math.floor(Date.now() / 86400000);
      const lot = xs => [...xs].map((x, i) => [((i + 1) * 2654435761 * (day + 1)) % 4294967296, x]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
      const first = await catalog.names(by, domain);
      const more = await Promise.all(lot(first.parts.filter(p => p !== first.part)).slice(0, 3).map(part => catalog.names(by, domain, { part })));
      return lot([first, ...more].flatMap(x => lot(x.names).slice(0, 12))).slice(0, 24);
    }
    // (Those of what was read first, then of the catalog's, each read as it comes into sight.)
    function named(by, draw = tileOf) {
      const own = most(lib.groups(by));
      const have = new Set(own.map(g => g.key));
      const rest = (later.get(`names ${by}`)?.got ?? []).filter(n => !have.has(M.keyOf(n)));
      return [...own.slice(0, N).map(g => groupCard(g, draw)), ...rest.slice(0, Math.max(0, N - own.length)).map(n => ({ key: M.pathOf(by, ...n), as: seen.has(M.keyOf(n)) ? "read" : "name", make: () => nameTile(by, n, g => draw(few(g))) }))];
    }
    const DIMS = audio ? ["album", "artist", "show", "book", "genre", "category"] : ["show", "genre", "category"];
    const names = by => [`names ${by}`, () => someNames(by)];
    // THE GENRES with a row of their own: those of what was read, then others.
    // (First those with the most who made something in them.)
    const whose = it => { const d = M.details(it); return M.norm(d.artist || d.show) || placeOf_(it); };
    const genres = () => {
      const all = [...lib.groups("genre").map(g => [new Set(g.items.map(whose)).size, g]).sort((a, b) => b[0] - a[0] || b[1].at - a[1].at).map(x => x[1].names), ...(later.get("names genre")?.got ?? [])];
      return [...new Map(all.map(n => [M.keyOf(n), n])).values()].slice(0, 4);
    };
    function genreRow(n) {
      const [key, wide] = [M.keyOf(n), video];
      const own = lib.find("genre", n)?.items ?? [];
      const listed = later.get(`genre ${key}`)?.got ?? [];
      const its = [...new Map([...own, ...listed].map(i => [i.ref, i])).values()].sort(kinds.newer);
      const cards = mixed(its, whose);
      return cards.length > 2 || (cards.length && !later.get(`genre ${key}`)?.got) ? row(`genre ${key}`, n[0], cards, { href: at.href(M.pathOf("genre", ...n)), wide }) : null;
    }
    const readGenre = n => [`genre ${M.keyOf(n)}`, async () => { const page = await catalog.read("genre", n, { kinds: kinds.inDomain(domain), n: 24 }); return page.items.length || !page.arriving ? page.items : null; }];
    let half = []; // the items left half way, wherever they are

    function many() {
      const every = [...new Map([...parts.flatMap(p => p.items), ...half, ...[...later].flatMap(([k, x]) => (k.startsWith("genre ") || k === "popular" ? x.got ?? [] : []))].map(i => [i.ref, i])).values()];
      lib = M.of(every, order);
      const wide = { wide: video };
      const of_ = kind => latest([...new Map(parts.filter(p => p.kind === kind).flatMap(p => p.items).map(i => [i.ref, i])).values()]);
      // YOUR SPACES: a row each where there is enough for one, the last written to first; the others share one.
      const own = parts.filter(p => p.kind === "space").map(p => ({ ...p, cards: cardsOf(latest(p.items)) }));
      const full = own.filter(p => p.cards.length >= 3).sort((a, b) => kinds.newer(a.items[0], b.items[0]));
      spacesShown = [...spacesShown.filter(id => full.some(p => p.id === id)), ...full.map(p => p.id).filter(id => !spacesShown.includes(id))].slice(0, 5);
      const spaces = spacesShown.map(id => full.find(p => p.id === id)).map(p => row(`space ${p.id}`, p.name ?? "A space", p.cards, { href: `#/s/${p.id}/${app}`, ...wide }));
      const others = own.filter(p => !spacesShown.includes(p.id)).flatMap(p => p.items);
      const begun_ = going.map(x => [x, every.find(i => i.ref === x.ref)]).filter(x => x[1]);
      const pop = later.get("popular")?.got ?? [];
      const kindRow = (kind, title, sub) => row(kind, title, cardsOf(latest(of(kind))), { href: at.href(sub), ...wide });
      const all = [
        row("going", audio ? "Continue listening" : "Continue watching", begun_.map(([x, it]) => ({ key: x.ref, as: JSON.stringify([x, it.title]), make: () => leftTile(x, it) })), wide),
        row("new", "New", mixed(parts.flatMap(p => p.items)), { href: at.href("all"), ...wide }),
        row("followed", "From people you follow", mixed(of_("followed")), { href: `#/${app}/following`, ...wide }),
        ...spaces,
        row("spaces", spaces.length ? "More from your spaces" : "From your spaces", mixed(others), wide),
        whenNear("popular", [["popular", async () => (await items_()).feed({ home: true }, { kinds: kinds.inDomain(domain), sort: "popular", window: "month", count: 60 }).then(its => its.filter(i => i.counts?.view))], ...DIMS.map(names)]),
        pop.length > 3 ? row("popular", "Popular", cardsOf(viewed(M.spread(pop, placeOf_, N))), wide) : null,
        ...(audio
          ? [row("albums", "Albums", named("album"), { href: at.href("albums") }), row("artists", "Artists", named("artist"), { href: at.href("artists") }), row("podcasts", "Podcasts", named("show"), { href: at.href("podcasts") }), row("books", "Audiobooks", named("book"), { href: at.href("books") })]
          : [kindRow("movie", "Movies", "movies"), row("shows", "Shows", named("show"), { href: at.href("shows"), ...wide }), row("short", "Shorts", latest(of("short")).slice(0, N).map(it => ({ key: it.ref, as: JSON.stringify(it), make: () => shortTile(it) })), { href: at.href("shorts") }), kindRow("music-video", "Music videos", "music")]),
        whenNear("genres", genres().map(readGenre)),
        ...genres().map(genreRow),
        row("genres", "Genres", named("genre", wordOf).slice(0, 8), { href: at.href("genres"), words: true }),
        row("categories", "Categories", named("category", wordOf).slice(0, 8), { href: at.href("categories"), words: true }),
        row("loose", "No details yet", cardsOf(latest(lib.unsorted)), { href: at.href("unsorted"), ...wide }),
      ].filter(Boolean);
      inPlace(page, all);
      return page;
    }
    const items_ = () => ctx.require("items");
    const paint = () => page.isConnected && many();

    // WHAT NO PAGE PLACES (no artist, show, genre …): its own row, never out of sight.
    const loose = () => shelf("No details yet", latest(lib.unsorted).slice(0, 20).map(i => itemTile(i)), { href: at.href("unsorted"), wide: video });
    // …and its page: yours corrected there, several at once.
    function unsorted() {
      const list = latest(lib.unsorted);
      const own = list.filter(mine);
      const rest = list.filter(i => !mine(i));
      const chosen = new Set();
      const count = h("span", { className: "s" });
      const add = h("button", { type: "button", className: "cw-btn primary", textContent: "Add details", disabled: true });
      const boxes = [];
      const all = h("input", { type: "checkbox", onchange: e => (boxes.forEach(b => (b.checked = e.target.checked)), chosen.clear(), e.target.checked && own.forEach(i => chosen.add(i)), told()) });
      const told = () => ((count.textContent = chosen.size ? `${chosen.size} chosen` : "Choose one or more to say what they are."), (add.disabled = !chosen.size), (all.checked = chosen.size === own.length));
      add.onclick = async () => (await (await ctx.require("media-details")).edit([...chosen], { apply: async (refs, c, told) => (await ctx.require("bulk")).edit(refs, c, told) })) && view.refresh();
      const row = it => {
        const src = coverOf(it);
        const b = h("input", { type: "checkbox", ariaLabel: `Choose ${it.title}`, onchange: e => (e.target.checked ? chosen.add(it) : chosen.delete(it), told()) });
        boxes.push(b);
        const f = fileOf(it);
        return h("label", { className: "track pick" }, b, h("span", { className: "at" }, src ? h("img", { src, alt: "" }) : blank(domain)), h("span", { className: "n" }, h("b", { textContent: it.title }), h("span", { textContent: cards.ago(it.at) })), f?.duration ? h("span", { className: "len", textContent: cards.clock(f.duration) }) : h("span"));
      };
      told();
      return [
        theme.head("No details yet", { sub: "Nothing says who made these or what they are, so they are on no other page." }),
        own.length ? h("section", { className: "part" }, h("div", { className: "fix" }, h("label", {}, all, " All"), count, add), h("div", { className: "tracks" }, ...own.map(row))) : null,
        rest.length ? block(own.length ? "From others" : null, rest.map(i => itemTile(i)), `tiles${audio ? "" : " wide"}`) : null,
      ];
    }

    // ---- A LIST OF THEM
    const NONE = {
      artists: `No artists yet. A ${video ? "music video" : "song"} shows here once it says who it is by.`,
      albums: "No albums yet. A song shows here once it says which album it is on.",
      podcasts: "No podcasts yet. An episode shows here once it says which show it is from.",
      shows: "No shows yet. An episode shows here once it says which show it is from.",
      books: "No audiobooks yet.",
      authors: "No authors yet. A book shows here once it says who wrote it.",
      publishers: "No publishers yet. They come from what each book says.",
      genres: "No genres yet. They come from what each upload says it is.",
      categories: "No categories yet. They come from what each upload says it is.",
      years: "No years yet. They come from what each upload says.",
      people: video ? "No cast or directors yet. They come from the films and shows that name them." : "No hosts or narrators yet. They come from the podcasts and audiobooks that name them.",
      songs: "No songs yet.",
      movies: "No movies yet.",
      music: "No music videos yet.",
      shorts: "No shorts yet.",
    };
    const labelOf = s => NAV[domain].find(x => x[0] === s)?.[1] ?? kinds.fieldLabel(s);
    function listed() {
      if (sub === "unsorted") return lib.unsorted.length ? unsorted() : [theme.state("Everything here says what it is.")];
      const top = theme.head(labelOf(sub));
      if (OF_KIND[sub]) {
        const list = latest(of(OF_KIND[sub]));
        if (!list.length) return [top, theme.state(NONE[sub])];
        return [top, audio ? h("section", {}, buttons(list), tracks(list, it => ({ sub: subOf(it) }))) : sub === "shorts" ? block(null, list.map(shortTile), "tiles") : block(null, tilesOf(list), "tiles wide")];
      }
      const by = LISTS[sub];
      const gs = lib.groups(by);
      if (fromLists) {
        const mine_ = new Map(gs.map(g => [g.key, g]));
        const names = [...new Map([...known.names, ...gs.map(g => g.names)].map(n => [M.keyOf(n), n])).values()].sort((a, b) => (by === "year" ? Number(b[0]) - Number(a[0]) : M.norm(a.at(-1)).localeCompare(M.norm(b.at(-1)))));
        const word = ["genre", "category", "year"].includes(by);
        const tile = n => (mine_.has(M.keyOf(n)) ? (word ? wordOf : tileOf)(mine_.get(M.keyOf(n))) : nameTile(by, n, word ? wordOf : tileOf));
        if (!names.length) return [top, theme.state(NONE[sub] ?? "Nothing yet.")];
        return [top, block(null, names.map(tile).filter(Boolean), word ? "words" : `tiles${video && !ROUND.has(by) ? " wide" : ""}`), moreButton(known.at < (known.parts?.length ?? 0), moreNames)];
      }
      if (!gs.length) return [top, theme.state(NONE[sub] ?? "Nothing yet.")];
      if (by === "year") {
        const decades = new Map();
        for (const g of gs) (decades.get(Math.floor(g.name / 10)) ?? decades.set(Math.floor(g.name / 10), []).get(Math.floor(g.name / 10))).push(g);
        return [top, ...[...decades].map(([d, xs]) => block(`${d}0s`, xs.map(wordOf), "words"))];
      }
      if (by === "genre" || by === "category") return [top, block(null, gs.map(wordOf), "words")];
      return [top, block(null, gs.map(tileOf), `tiles${video && !ROUND.has(by) ? " wide" : ""}`)];
    }
    // A song's line: who, and which album.
    const subOf = it => {
      const d = lib.details(it);
      return d.artist ? h("span", {}, cards.maker(it, pageOf(it), d.artist), d.album ? ` · ${d.album}` : "") : d.album || null;
    };
    const buttons = list => (audio ? h("div", { className: "seasons" }, h("button", { type: "button", className: "cw-btn primary", onclick: () => start(list[0], list) }, icon("play"), " Play all")) : null);

    // ---- ONE OF THEM
    const total = list => {
      const s = list.reduce((n, i) => n + (fileOf(i)?.duration ?? 0), 0);
      return s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : s >= 60 ? `${Math.round(s / 60)} min` : s ? "under a minute" : null;
    };
    function top(g, facts, list) {
      const D = M.DIMENSIONS[g.by];
      const own = g.items.filter(mine);
      const f = video && !ROUND.has(g.by);
      return h("header", { className: "top" },
        g.cover ? h("span", { className: "back" }, h("img", { src: g.cover, alt: "" })) : null,
        pile(g) ?? art(g.cover, { round: ROUND.has(g.by), film: f, seed: g.name }),
        h("div", { className: "what" },
          h("span", { textContent: g.by === "show" && audio ? "Podcast" : D.one }),
          h("h1", { textContent: g.name }),
          h("span", {}, ...facts.filter(Boolean).flatMap((x, i) => [i ? " · " : null, x])),
          h("div", { className: "do" },
            domain !== "book" && list.length ? h("button", { type: "button", className: "main", onclick: () => start(list[0], list) }, icon("play"), "Play") : null,
            audio && list.length > 2 && !["show", "book"].includes(g.by) ? h("button", { type: "button", onclick: () => { const s = shuffled(list); start(s[0], s); } }, "Shuffle") : null,
            own.length && own.length === g.items.length && ["album", "show", "book"].includes(g.by) ? h("button", { type: "button", onclick: async () => (await (await ctx.require("media-details")).edit(own)) && view.refresh() }, icon("edit"), "Edit") : null)));
    }
    // (An audiobook's parts, an album's songs: one tile, its own page.)
    const wholes = list => {
      const done = new Set();
      return list.flatMap(it => {
        const g = ["album", "show", "book"].flatMap(by => lib.within(by, [it]))[0];
        if (!g || g.items.length < 2) {
          const t = lib.titleOf(it);
          if (!t || t.versions.length < 2) return [itemTile(it)];
          return done.has(t.key) ? [] : (done.add(t.key), [titleTile(t)]);
        }
        if (done.has(g.path)) return [];
        done.add(g.path);
        const t = tileOf(g);
        t.href = placeOf(it, g.path);
        return [t];
      });
    };
    const linkTo = (by, ...names) => (names[0] ? h("a", { href: at.href(M.pathOf(by, ...names)), textContent: names[0] }) : null);
    let season = null;
    // ---- A TITLE: what it is, and every upload of it
    const said_ = it => { const c = it.counts ?? {}; return [c.view ? plural(c.view, "view") : null, c.comment ? plural(c.comment, "comment") : null]; };
    const picture = n => (n >= 2000 ? "4K" : n ? `${n}p` : null);
    // ONE VERSION's line. (`more`: others by the same person, a press away: one person takes one line.)
    function version(t, xs, { tag = null } = {}) {
      const line = (it, tag) => {
        const a = t.about.get(it.ref) ?? {};
        const f = fileOf(it);
        const d = lib.details(it);
        const facts = [a.edition, picture(a.height), f?.duration ? cards.clock(f.duration) : null, kinds.domain(it.kind) === "book" ? [it.meta?.publisher, d.year].filter(Boolean).join(", ") : null, a.trusted && !mine(it) ? "From someone you know" : mine(it) ? "Yours" : null, ...said_(it), cards.ago(it.at)];
        return h("a", { className: "ver", href: pageOf(it) }, directory.faceEl(it.by, 40), h("span", { className: "n" }, h("b", {}, directory.nameEl(it.by, "span")), h("span", { textContent: facts.filter(Boolean).join(" · ") })), h("span", { className: "tag", textContent: tag ?? "Open" }));
      };
      const [first, ...more] = xs;
      return more.length ? h("div", {}, line(first, tag), h("details", { className: "vers-more" }, h("summary", { textContent: `${more.length} more from them` }), h("div", { className: "vers" }, ...more.map(it => line(it))))) : line(first, tag);
    }
    const byWho = its => [...its.reduce((m, it) => (m.get(it.by) ?? m.set(it.by, []).get(it.by)).push(it) && m, new Map()).values()];
    const SHOWN = 5;
    const [verb, does] = domain === "book" ? ["Read", "read"] : ["Play", "played"];
    let otherForms = null; // a book's audiobook, an audiobook's book
    function titlePage() {
      const t = lib.titleAt(one.by, one.names[0], one.pick);
      if (!t) return null;
      const it = t.item;
      const d = lib.details(it);
      const about = x => t.about.get(x.ref) ?? {};
      const fit = byWho(t.versions.filter(v => !about(v).odd));
      const known = fit.filter(xs => xs.some(v => about(v).trusted));
      const shown = known.length ? known : fit.slice(0, SHOWN);
      const rest = [...fit.filter(xs => !shown.includes(xs)), ...byWho(t.versions.filter(v => about(v).odd))];
      const words = t.versions.find(v => v.body);
      const same = lib.titles(t.by).filter(x => x !== t && x.named === t.named && !t.maybe.some(m => m.ref === x.item.ref));
      const makers = t.makers.flatMap((n, i) => [i ? ", " : null, h("a", { href: at.href(M.pathOf(t.by === "film" ? "person" : "author", n)), textContent: n })]);
      const several = t.versions.length > 1;
      // (A film plays on its own page, a book opens there: its comments and its uploader with it.)
      const go = h("a", { className: "cw-btn primary", style: "display:inline-flex;align-items:center;gap:8px;text-decoration:none", href: pageOf(it) }, domain === "book" ? null : icon("play"), verb);
      const looks = domain === "book" ? "art cover" : "art film";
      const cover = t.cover ? h("span", { className: looks }, domain === "book" ? h("img", { src: t.cover, alt: "" }) : theme.framed(t.cover)) : Object.assign(art(null, { film: domain !== "book" }), { className: looks });
      return [
        h("header", { className: "top" },
          t.cover ? h("span", { className: "back" }, h("img", { src: t.cover, alt: "" })) : null,
          cover,
          h("div", { className: "what" },
            h("span", { textContent: kinds.of(it.kind)?.label ?? "" }),
            h("h1", { textContent: t.issue ? `${t.name} #${t.issue}` : t.name }),
            h("span", {}, ...[t.year, makers.length ? h("span", {}, ...makers) : null, d.genres.slice(0, 3).join(", "), several ? versions(t) : null].filter(Boolean).flatMap((x, i) => [i ? " · " : null, x])),
            several || t.coverBy ? h("span", {}, several ? `${verb} opens the version from ` : null, several ? directory.nameEl(it.by, "span") : null, t.coverBy ? [several ? ". Cover from " : "Cover from "].join("") : null, t.coverBy ? directory.nameEl(t.coverBy, "span") : null) : null,
            h("div", { className: "do" }, go))),
        words ? h("p", { className: "about", textContent: words.body.slice(0, 1200) }) : null,
        h("section", { className: "part" }, bar(several ? "Versions" : "Uploaded by"), h("div", { className: "vers" },
          ...shown.map(xs => version(t, xs, { tag: several && xs[0] === it ? `${verb}s first` : null })),
          rest.length ? h("details", { className: "vers-more", open: !shown.length }, h("summary", { textContent: `Other uploads (${rest.reduce((n, xs) => n + xs.length, 0)})` }), h("div", { className: "vers" }, ...rest.map(xs => version(t, xs)))) : null)),
        t.maybe.length ? h("section", { className: "part" }, bar("Possibly the same"), h("p", { className: "s", textContent: `These leave out ${t.by === "film" ? "the director or the year" : "who wrote it"}, so they stay apart.` }), h("div", { className: "vers" }, ...byWho(t.maybe).map(xs => version(t, xs)))) : null,
        otherForms?.length ? shelf(domain === "book" ? "Listen" : "Read", otherForms) : null,
        same.length ? shelf("Others with this name", same.slice(0, 20).map(x => (x.versions.length > 1 ? titleTile(x) : itemTile(x.item))), { wide: video }) : null,
        moreButton(!!next && fromLists, more),
      ];
    }
    // A BOOK's AUDIOBOOK, and an audiobook's book: by its name and who wrote it, from the other's own list.
    async function formsOf() {
      if (otherForms || at.who !== "discover" || !["work", "book"].includes(one.by)) return;
      otherForms = [];
      const t = one.by === "work" ? lib.titleAt("work", one.names[0], one.pick) : null;
      const [writers, name] = one.by === "work" ? [t?.makers ?? [], t?.name] : [M.artistsOf(one.names[0]), M.nameOfTitle(one.names[1]).name];
      if (!writers.length || !name) return;
      const is = one.by === "work" ? "book" : "work";
      const page = await catalog.read(is, is === "book" ? [writers[0], name] : [name], { kinds: [is === "book" ? "audiobook" : "book"], n: 40 });
      const there = M.of(page.items, order);
      if (is === "book") otherForms = there.groups("book").map(g => { const x = tileOf(g); x.href = placeOf(g.items[0], g.path); return x; });
      else otherForms = there.titles("work").filter(x => !x.loose && x.makers.some(m => writers.some(w => M.norm(w) === M.norm(m)))).map(x => (x.versions.length > 1 ? titleTile(x) : itemTile(x.item)));
      if (otherForms.length) view.refresh();
    }

    // AN ALBUM, A SHOW, AN AUDIOBOOK SEVERAL UPLOADED: whose is shown, and the others' a press away.
    let whose_ = null;
    function versionsOf(g) {
      if (!g.sources) return null;
      const on = g.sources.find(s => s.who === whose_) ?? null;
      const line = (s, i) => {
        const b = h("button", { type: "button", className: "ver", ariaPressed: String(on ? on === s : !i), onclick: () => ((whose_ = s.who), redraw_()) }, directory.faceEl(s.who, 40), h("span", { className: "n" }, h("b", {}, directory.nameEl(s.who, "span")), h("span", { textContent: [countOf({ ...g, items: s.items }), total(s.items), s.who === at.me ? "Yours" : s.trusted ? "From someone you know" : null].filter(Boolean).join(" · ") })), h("span", { className: "tag", textContent: (on ? on === s : !i) ? "Shown" : "Show" }));
        return b;
      };
      const lines = g.sources.map(line);
      const few = g.sources.some(s => s.trusted) ? g.sources.filter(s => s.trusted).length : SHOWN;
      return h("section", { className: "part" }, bar("Versions"), h("div", { className: "vers" }, ...lines.slice(0, few), lines.length > few ? h("details", { className: "vers-more", open: !!on && g.sources.indexOf(on) >= few }, h("summary", { textContent: `Other uploads (${lines.length - few})` }), h("div", { className: "vers" }, ...lines.slice(few))) : null));
    }
    const redraw_ = () => (rows.clear(), body.replaceChildren(h("div", { className: "cw-lib-in" }, ...[...single(), leftOut()].filter(Boolean))));

    function single() {
      if (M.titled(one.by)) return titlePage() ?? [theme.state(`Nothing here for “${one.names[0]}” now.`), moreButton(!!next && fromLists, more)];
      const found = lib.find(one.by, one.names);
      const chosen = found?.sources?.find(s => s.who === whose_);
      const whole_ = chosen ? { ...found, items: chosen.items } : found;
      if (!whole_) return [theme.state(`Nothing here for “${one.names.filter(Boolean).at(-1) ?? ""}” now.`)];
      // (What they made in other apps: beside it, each opened there.)
      const others = whole_.items.filter(i => !here(i));
      const g = others.length ? { ...whole_, items: whole_.items.filter(here), cover: coverOf(whole_.items.find(i => here(i) && coverOf(i))) } : whole_;
      if (next) g.some = true;
      const elsewhere = [...new Set(others.map(i => kinds.domain(i.kind)))].map(d => shelf({ audio: "Listen", video: "Watch", book: "Read" }[d] ?? "More", wholes(others.filter(i => kinds.domain(i.kind) === d)).slice(0, 40), { wide: d === "video" }));
      const older = moreButton(!!next && fromLists, more);
      const list = domain === "book" ? byYear(g.items) : video && g.by !== "show" ? M.titles(g.items, { lib }).map(x => x.item) : g.items; // (a film once, whoever uploaded it)
      if (!list.length) return [top(g, [], list), ...elsewhere, older];
      const wide = video ? " wide" : "";
      const count = unit(g);
      if (g.by === "album") {
        const discs = [...new Set(list.map(i => lib.details(i).disc ?? 1))];
        const row = it => { const d = lib.details(it); return track(it, list, { no: d.track, sub: M.norm(d.artist) === M.norm(g.sub) ? "" : d.artist }); };
        const more = lib.groups("album").filter(x => x !== g && M.norm(x.sub) === M.norm(g.sub) && g.sub && g.sub !== "Various artists");
        return [
          top(g, [g.sub === "Various artists" ? g.sub : linkTo("artist", g.sub), g.year && linkTo("year", String(g.year)), count, total(list)], list),
          h("div", { className: "tracks" }, ...discs.flatMap(n => [discs.length > 1 ? h("p", { className: "disc", textContent: `Disc ${n}` }) : null, ...list.filter(i => (lib.details(i).disc ?? 1) === n).map(row)])),
          versionsOf(g),
          shelf(`More by ${g.sub}`, more.map(tileOf)),
        ];
      }
      if (g.by === "show") {
        const seasons = [...new Set(list.map(i => lib.details(i).season).filter(n => n != null))];
        // (A podcast's newest first; a show's from its beginning, a season at a time.)
        if (seasons.length > 1 && !seasons.includes(season)) season = audio ? seasons.at(-1) : seasons[0];
        const here = seasons.length > 1 ? list.filter(i => (lib.details(i).season ?? season) === season) : list;
        const shown = audio ? [...here].reverse() : here;
        const chips = seasons.length > 1 ? h("div", { className: "seasons", role: "group", ariaLabel: "Season" }, ...seasons.map(n => h("button", { type: "button", textContent: `Season ${n}`, ariaPressed: String(n === season), onclick: () => ((season = n), redraw_()) }))) : null;
        const hosts = [...new Set(list.map(i => lib.details(i).host).filter(Boolean))];
        return [top(g, [hosts.slice(0, 3).join(", "), seasons.length > 1 ? plural(seasons.length, "season") : null, count], shown), chips, tracks(shown, it => { const d = lib.details(it); return { sub: [numbered(d), cards.ago(it.at)].filter(Boolean).join(" · ") }; }), versionsOf(g)];
      }
      if (g.by === "book") return [top(g, [linkTo("author", g.sub), count, total(list)], list), tracks(list, it => ({ no: lib.details(it).chapter, sub: lib.details(it).narrator || "" })), versionsOf(g), otherForms?.length ? shelf("Read", otherForms) : null];
      if (g.by === "artist") {
        const songs = viewed(list);
        const albums = lib.within("album", list);
        const own = albums.filter(x => M.norm(x.sub) === M.norm(g.name)).sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
        const on = albums.filter(x => !own.includes(x));
        const extra = songs.slice(5);
        const rest = h("div", { hidden: true }, tracks(extra, it => ({ sub: lib.details(it).album || "" })));
        const showAll = extra.length ? h("button", { type: "button", className: "cw-btn", style: "justify-self:start", textContent: `Show all ${songs.length}`, onclick: e => ((rest.hidden = false), e.target.remove()) }) : null;
        return [
          top(g, [own.length ? plural(own.length, "album") : null, count], songs),
          audio ? h("section", { className: "part" }, bar("Songs"), h("div", { className: "tracks" }, ...songs.slice(0, 5).map(it => track(it, songs, { sub: lib.details(it).album || "" }))), rest, showAll) : block("Videos", songs.map(i => itemTile(i)), "tiles wide"),
          shelf("Albums", own.map(tileOf)),
          shelf("Also on", on.map(tileOf)),
          ...elsewhere,
          older,
        ];
      }
      // A GENRE, a category, a year, an author, a person: what is in it, by what it is.
      return [
        top(g, [count, total(list)], list),
        shelf("Albums", most(lib.within("album", list)).slice(0, 20).map(tileOf), {}),
        g.by === "author" ? null : shelf("Artists", most(lib.within("artist", list)).slice(0, 20).map(tileOf)),
        shelf(audio ? "Podcasts" : "Shows", most(lib.within("show", list)).slice(0, 20).map(tileOf), { wide: video }),
        shelf("Audiobooks", most(lib.within("book", list)).slice(0, 20).map(tileOf)),
        audio ? h("section", { className: "part" }, bar(list.every(i => i.kind === "music") ? "Songs" : "Tracks"), tracks(list, it => ({ sub: subOf(it) }))) : block(domain === "book" ? "Books" : "Videos", tilesOf(list), `tiles${wide}`),
        ...elsewhere,
        older,
      ];
    }

    const fromMany = at.who === "discover" && !sub && domain !== "book";
    const view = ctx.view(body, {
      read: async () => {
        // (Which version is first is said once, not changed under a reader. A catalog's list waits for the same.)
        if (one) await knows;
        if (fromMany) {
          const got = await (await items_()).front.strict(kinds.inDomain(domain));
          if (!going.length) {
            going = await ctx.optional("media browse: begun", begun(), () => []);
            const away = going.map(x => x.ref).filter(ref => !got.some(p => p.items.some(i => i.ref === ref)));
            if (away.length) ctx.background("media browse: left half way", (await items_()).feed({ refs: away }, { kinds: kinds.inDomain(domain), sort: "new" }).then(its => ((half = [...its]), paint())));
          }
          return got;
        }
        if (fromLists) {
          const its = await fromCatalog();
          if (its) return its;
          // (Its list is empty: its items' authors have not opened the app since there were lists. Read as everywhere.)
          fromLists = false;
        }
        going = await ctx.optional("media browse: begun", begun(), () => []);
        if (!whole) {
          const got = await readAll(LATELY);
          covered(got.state?.hid);
          // (Nothing lately, or not the one asked for: the whole is waited for, never "nothing here" from a part.)
          if (got.length && (one ? M.of(got).find(one.by, one.names) : !sub || got.length > 40)) {
            if (!behind) behind = ctx.background("media browse: the rest", readAll("all").then(() => ((whole = true), view.refresh())));
            return got;
          }
        }
        const all = await readAll("all");
        covered(all.state?.hid);
        whole = true;
        return all;
      },
      empty: d => Array.isArray(d) && !d.length,
      draw: got => {
        if (fromMany) {
          (parts = got), (arrivedAll = got.state?.s !== "unknown" || !!got.state.passed);
          const p = many();
          return p.parentNode === body ? body : p;
        }
        lib = M.of(Array.isArray(got) ? got : got.own, order);
        rows.clear();
        if (one) ctx.background("media browse: its other forms", formsOf());
        return h("div", { className: "cw-lib-in" }, ...[...(one ? single() : sub ? listed() : home()), one || sub ? leftOut() : null].filter(Boolean));
      },
      looks: {
        loading: () => theme.loading("Reading the library…"),
        empty: () => h("div", {}, theme.state(at.who === "mine" ? `Nothing in ${yours.toLowerCase()} yet.` : "Nothing here yet.", { icon: app, act: at.guest || (at.others && at.who !== "discover") ? null : h("a", { className: "cw-btn primary", href: at.who === "discover" ? `#/${app}/up` : at.href("up") }, icon("upload"), " Upload") }), leftOut()),
      },
    });
    return { el, stop: () => (view.stop(), near.disconnect(), reached.disconnect(), told.then(off => typeof off === "function" && off())) };
  }
  return { open, reads, nav };
}
