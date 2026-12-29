// MEDIA, a page: ONE page for every MEDIA app — a LENS on a content DOMAIN (`kinds`) chosen by its route: VIDEOS
// (`#/video`: video, movie, TV episode, music video, short), AUDIO (`#/audio`: music, podcast, audiobook) and IMAGES
// (`#/image`: image, photo, artwork — a wall of pictures) and BOOKS (`#/book`: book, comic — a shelf of covers, read in
// the reader), YouTube-, Spotify- and Flickr-shaped; a composed app shows several the same way. Its SUB-TYPES filter the list. CHANNEL-FIRST: yours
// (each public, or only you) and those you follow (`…`: the feed; `…/mine`; `…/c/<did>`: someone's); SAVED (the pin
// edge); DISCOVER. In a SPACE (`#/s/<space>/…`): its members' items, public while its domain reads in public. WATCH/
// LISTEN: `…/p/<ref>` (its page: `item-page`) — streamed by byte range (`video-player`), a like (▲), comments, and its timed text
// (`caption-store`: Captions on a video, Lyrics on a song, a Transcript on a podcast — shown in time for audio).
// REQUESTS: `…/requests` (`request-page`: what people look for); `…/up/<one of them>` uploads it. UPLOAD: `…/up` (`publisher`: several at once, tags and cover from each file). UI only.
export async function mount(ctx, el) {
  const [items, person, theme, space, kinds] = await Promise.all(["items", "person", "theme", "space", "kinds"].map(n => ctx.require(n)));
  // WHICH APP this page is (its route): its domain, its words.
  const APPS = {
    "/video": { app: "video", domain: "video", icon: "▶️", name: "Video", one: "video", ones: "videos", accept: "video/*", mine: "Your channel", audio: false },
    "/audio": { app: "audio", domain: "audio", icon: "🎧", name: "Audio", one: "track", ones: "tracks", accept: "audio/*", mine: "Your library", audio: true },
    "/book": { app: "book", domain: "book", icon: "📚", name: "Book", one: "book", ones: "books", accept: ".pdf,.epub,.cbz", mine: "Your shelf", shelf: true },
    "/image": { app: "image", domain: "image", icon: "🖼", name: "Image", one: "image", ones: "images", accept: "image/*", mine: "Your photostream", picture: true },
  };
  const C_ROUTE = APPS[ctx.route] ? ctx.route : "/video";
  const C = APPS[C_ROUTE];
  const VIDEO = kinds.inDomain(C.domain);
  const LISTS = C.app === "audio" || C.app === "video";
  // The FEED BAR (shared by every content app, as Grid's): the feed, its window, and a sort of what is shown.
  const feedBar = await ctx.require("feed-bar");
  const bar = feedBar.create({ onChange: () => draw(), onMore: () => listView?.refresh(), kinds: VIDEO.map(k => ({ id: k, label: kinds.of(k).label })) });
  const me = await space.me();
  el.innerHTML = `
    <style>@layer apps {
      .vd { display: grid; gap: var(--cw-space-3); padding: var(--cw-space-3) var(--cw-gutter); }
      .vd h1 { overflow-wrap: anywhere; }
      .vd .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 270px), 1fr)); gap: var(--cw-space-5) var(--cw-space-4); }
      .vd .said { color: var(--cw-danger); margin: 0; }
      .vd div.up { display: grid; gap: var(--cw-space-4); max-width: 1080px; width: 100%; margin-inline: auto; padding-top: var(--cw-space-2); }
      /* BOOKS stand on their shelf: covers of one height, the board under them. */
      .vd .shelf { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: var(--cw-space-5) var(--cw-space-5); }
      @media (max-width: 640px) { .vd .shelf { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--cw-space-5) var(--cw-space-4); } }
      /* PICTURES fill each line edge to edge, every line one height, none cropped (its shape: --r). */
      .vd .wall { display: flex; flex-wrap: wrap; gap: var(--cw-space-3) var(--cw-space-2); --line: 230px; }
      .vd .wall > * { flex: var(--r, 1.5) 1 calc(var(--r, 1.5) * var(--line)); max-width: calc(var(--r, 1.5) * var(--line) * 1.7); min-width: 0; }
      @media (max-width: 640px) { .vd .wall { --line: 170px; } .vd .wall > * { max-width: 100%; } }
    }</style>
    <div class="vd"></div>`;
  const root = el.querySelector(".vd");
  const { h, icon, head } = theme;
  // WHERE it is (`where`: the one reading of an address — yours, a space's, a person's, Discover), read at each draw.
  const where = await ctx.require("where");
  let at = await where.of({ kinds: VIDEO, app: C.app });
  const base = () => at.base;
  const route = () => {
    const s = at.sub;
    if (s.startsWith("p/")) return { watch: decodeURIComponent(s.slice(2)) };
    // (`up/<a request>`: what somebody asks for, its details filled in — `requests`.)
    if (s === "up" || s.startsWith("up/")) return { up: true, asked: s.slice(3) || null };
    if (asking()) return { asks: true };
    // PLAYLISTS (yours; in a space, its members'): what plays in order, songs, podcasts and videos alike (`bundle-view`).
    if (LISTS && /^lists(\/|$)/.test(s)) return { lists: true, one: decodeURIComponent(s.slice(6)) || null };
    if (at.who === "person") return { by: at.person };
    if (at.who === "discover") return { discover: true };
    if (at.who === "space") return { board: at.space.id };
    // Yours, Following, Friends, Saved, Shared: `where`'s pages, each read by the one feed.
    return { via: true, saved: at.saved };
  };
  // THE LIBRARY (`media-browse`): Audio's and Video's own pages — home, artists, albums, shows, genres … — in the place
  // open; every item in one list is its `…/all`. (Who you follow, your friends, Saved and Shared stay lists.)
  const browse = C.picture ? null : await ctx.require("media-browse");
  // (Book's first page is its shelf: the list, under the library's chips.)
  const inLibrary = () => !!browse && !at.saved && !at.shared && !at.following && !at.friends;
  // WHAT IS ASKED FOR (`request-page`): everybody's, in Home and in yours.
  const wanted = C.picture ? null : await ctx.require("request-page");
  const asking = () => !!wanted && (at.who === "discover" || at.who === "mine") && wanted.reads(at.sub);
  const browsing = () => inLibrary() && !(C.shelf && !at.sub) && browse.reads(at.sub);
  // A public space's video seen from OUTSIDE (Discover, a followed space): `items.outsideOf`.
  const outsideOf = items.outsideOf;
  function top(w) {
    // THE TABS (`where`'s, the same in every app): Home · Discover · You (yours, following, friends, saved, shared); Upload.
    const asks = wanted ? [{ label: "Requests", icon: "flag", href: `#/discover/${C.app}/requests`, on: !!w.asks, role: "home", public: true }] : [];
    // (MANAGED in Studio: one's own uploads of every kind.)
    if (!at.guest) asks.push({ label: "Studio", icon: "studio", href: `#/studio/${C.app}`, on: false });
    at.tabs(LISTS && !at.guest ? [...asks, { label: "Playlists", icon: "queue", href: `#/${C.app}/lists`, on: !!w.lists && !at.space }, ...(at.space && !at.outside ? [{ label: "Playlists", icon: "queue", href: at.href("lists"), on: !!w.lists, here: true }] : [])] : asks, {
      yoursOn: !!w.via && !at.saved && !at.shared && !at.following && !at.friends,
      create: { label: "Upload", href: at.space ? `${base()}/up` : `#/${C.app}/up`, on: !!w.up },
    });
    // (Its page, the upload and the playlists have their own heading.)
    if (w.watch || w.up || w.lists) return [];
    if (w.asks) return [browse.nav(at, C.domain, "requests")];
    // (Its library's chips are its own; an inner page has its own heading.)
    if (browsing() && at.sub) return [];
    const mayUp = !at.guest && at.who !== "person" && !at.outside;
    const title = w.via && !at.saved && !at.shared && !at.following && !at.friends ? C.mine : at.title;
    return [
      head(title, {
        sub: at.space ? C.name : null,
        acts: [
          at.who === "person" ? h("button", { type: "button", className: "cw-btn", textContent: "Follow, message…", onclick: e => person.open(e.currentTarget, at.person) }) : null,
          mayUp && w.via && !at.space && title === C.mine ? h("a", { className: "cw-btn", href: `#/studio/${C.app}`, textContent: "Manage" }) : null,
          mayUp ? h("a", { className: "cw-btn primary", href: at.space ? `${base()}/up` : `#/${C.app}/up` }, icon("upload"), "Upload") : null,
        ].filter(Boolean),
      }),
      inLibrary() && at.sub === (C.shelf ? "" : "all") ? browse.nav(at, C.domain, at.sub) : null,
      w.saved || browsing() ? null : bar.el(),
    ].filter(Boolean);
  }

  // A video's or a track's CARD: its kind's look (`cards`), opened here (in Discover: from outside).
  const cards = await ctx.require("cards");
  const M = C.shelf ? await ctx.require("media-catalog") : null;
  // A tile: the item, linked to its page — the action row (votes, comments, share, …) is on the page, not here
  // (owner 10-06: feeds show items; their page acts on one).
  const card = v => {
    if (C.audio) return song(v);
    // (A book several uploaded: its title's page, with every version.)
    const c = (C.picture ? cards.picture : cards.card)(v, { href: `${base()}/${v.title_ ? v.title_.path : `p/${v.ref}`}`, actions: [], by: !v.title_ });
    if (v.title_) (c.querySelector(".in") ?? c).append(h("span", { className: "s", textContent: `${v.title_.n} versions` }));
    // (A picture's shape is known once it is here: its line is filled by it.)
    const img = C.picture && c.querySelector("img");
    if (img) img.onload = () => c.style.setProperty("--r", (img.naturalWidth / Math.max(1, img.naturalHeight)).toFixed(3));
    return c;
  };

  // A TRACK: its row, and a ▶ on its cover that plays it here (the row itself opens its page).
  const plays = (await ctx.require("play-row")).create({ list: () => around });
  const song = v => plays.on(cards.track(v, { href: `${base()}/p/${v.ref}` }), v);

  // THE LIST: a VIEW (`ctx.view` — loading, empty, redrawn when what it read changes); its own grid and cards.
  let listView = null;
  let around = []; // the list last shown, in order: what plays after a track opened from it
  function list(w) {
    const host = h("div");
    const none = () => {
      const when = bar.span();
      return w.saved ? `Nothing saved: “Save” on a ${C.one} keeps it here.` : w.feed ? `No ${C.ones} ${when} from you or what you follow.` : w.discover ? `No public ${C.ones} ${when}.` : w.by === me ? `You have uploaded nothing ${when}.` : `No ${C.ones} ${when}.`;
    };
    // (Nothing yet, where this person may upload: that button.)
    const startHere = w => (bar.sort() !== "new" || w.saved || at.guest || at.who === "person" || at.outside ? null : h("a", { className: "cw-btn primary", href: at.space ? `${base()}/up` : `#/${C.app}/up` }, icon("upload"), "Upload"));
    const cardsOf = feedBar.keeper();
    plays.clear();
    listView = ctx.view(host, {
      // SAVED: `where`'s (what you saved, of this app's kinds).
      read: async () => {
        const ks = bar.kind() ? [bar.kind()] : VIDEO;
        return w.saved ? at.read() : bar.reorder(await (w.via ? at.read({ kinds: ks, sort: bar.sort(), ...bar.options() }) : w.discover && LISTS ? items.feed({ open: true }, { kinds: ks, sort: bar.sort(), ...bar.options() }) : items.list(w, bar.sort(), ks, bar.options())));
      },
      draw: shown => ((around = shown.map(v => v.ref)), h("div", {}, h("div", { className: C.picture ? "wall" : C.audio ? "cw-rows" : C.shelf ? "shelf" : "grid" }, ...cardsOf(C.shelf ? M.titles(shown).map(x => (x.title ? { ...x.item, title: x.title.name, title_: { path: x.title.path, n: x.versions.length } } : x.item)) : shown, card)), w.saved ? null : bar.older("Older", shown.length))),
      looks: { empty: () => h("div", {}, theme.state(w.saved || !at.shared ? none() : `No ${C.ones} were shared with you, or by you.`, { icon: C.app, act: startHere(w) }), w.saved ? null : bar.older("Older", 0)), loading: () => theme.loading(`Reading the ${C.ones}…`) },
    });
    return w.saved ? h("div", {}, sharedBefore(), host) : host;
  }
  // SHARED WITH CHOSEN PEOPLE (yours, or with you): said on Saved where there is any, and only there (`where`: media has no
  // Shared page in the panel).
  function sharedBefore() {
    const line = h("p", { hidden: true, style: "margin:0 0 var(--cw-space-3)" });
    ctx.background("media: shared before", items.feed({ shared: true }, { kinds: VIDEO, sort: "new", window: "all" }).then(l => {
      if (l.length) line.append(h("a", { href: `#/${C.app}/shared`, textContent: `Shared with chosen people (${l.length})` })), (line.hidden = false);
    }));
    return line;
  }

  // ITS PAGE: the one item page (`item-page`) — its player, likes, comments — framed here.
  async function watch(ref) {
    const page = await (await ctx.require("item-page")).show(ref, { outside: await outsideOf(ref), app: C.app, back: base(), discover: at.who === "discover", list: around });
    // (Shared with chosen people: its group is named as it is, and no place to go back to.)
    const alone = String(at.space?.group ?? "").startsWith("item:");
    return h("div", {}, alone ? theme.back(`#/${C.app}/shared`, "Shared with chosen people") : theme.back(base(), at.title), page);
  }

  // PLAYLISTS: each its covers and its name; one opened is its page (`item-page`: played, ordered, shared).
  async function playlists(w) {
    if (w.one) return h("div", { className: "up" }, theme.back(at.href("lists"), "Playlists"), await (await ctx.require("item-page")).show(w.one, { outside: await outsideOf(w.one), back: at.href("lists") }));
    const [bundles, look] = await Promise.all(["bundles", "bundle-view"].map(n => ctx.require(n)));
    const sp = at.space && !at.outside ? at.space : null;
    const said = h("p", { className: "said", hidden: true });
    const host = h("div");
    const href = ref => at.href(`lists/${ref}`);
    listView = ctx.view(host, {
      read: async () => (await bundles.of.strict(sp)).map(b => b.item).filter(look.isPlaylist),
      draw: ls => look.tiles(ls, { href, by: !!sp }),
      looks: { empty: () => theme.state(`No playlists yet. Make one here, or press Save on a song, a podcast or a video.`), loading: () => theme.loading("Reading the playlists…") },
    });
    return h("div", { className: "up" }, head("Playlists", { sub: sp ? space.shown(sp) : null, acts: look.maker(sp, { playlist: true, made: ref => (location.hash = href(ref)), fail: e => ((said.textContent = ctx.say(e)), (said.hidden = false)) }) }), said, host);
  }

  // UPLOAD: the one form (`publisher`), several files at once; it stays, saying how far each is.
  async function upload(ref) {
    const asked = ref && (await ctx.optional("media: the request", (await ctx.require("requests")).one(ref), () => null));
    const f = await (await ctx.require("publisher")).form({ domain: C.domain, space: at.space, app: C.app, many: true, page: `${base()}/p/`, asked });
    return h("div", { className: "up" }, theme.back(base(), at.space ? at.title : C.mine), head(`Upload ${C.ones}`, { sub: at.space ? `To ${space.shown(at.space)}` : null }), f);
  }

  let drawn = "";
  function library() {
    listView = browse.open({ at, app: C.app, domain: C.domain, yours: C.mine });
    return listView.el;
  }
  const asksPage = () => ((listView = wanted.open({ at, app: C.app, domain: C.domain })), listView.el);
  async function draw() {
    listView?.stop();
    listView = null;
    at = await where.of({ kinds: VIDEO, app: C.app });
    const w = route();
    drawn = where.key();
    root.replaceChildren(...top(w), theme.loading(w.lists ? "Reading the playlists…" : w.watch ? `Opening the ${C.one}…` : w.asks ? "Reading the requests…" : `Reading the ${C.ones}…`));
    const body = await Promise.resolve(w.watch ? watch(w.watch) : w.up ? upload(w.asked) : w.asks ? asksPage() : w.lists ? playlists(w) : browsing() ? library() : list(w)).catch(e => h("p", { className: "said", textContent: ctx.say(e) }));
    if (drawn === where.key()) root.replaceChildren(...top(w), body);
  }
  await draw();
  where.onMove(el, () => where.key() !== drawn && draw(), C_ROUTE);
}
