// HOME's WIDGETS, a component (onlyabrak, 12-28: "make home as widget instead of repeated the same app browser"): what is
// going on in the apps, a few of each. Where they lie on Home, and how large, is `home-board`'s.
// Each is one entry of `WIDGETS`: what it reads and how it is drawn, through what its app has already (`items.feed`,
// `activity`, `now-playing`, `conversation.mail`): no read and no list of its own. It reads once it comes into view, and
// shows as many whole lines as its tile has room for (`fit`).
//
//   const widgets = await ctx.require("home-widgets");
//   widgets.all          // { <id>: { name, note, app | pic, guest, size, phone, least, leastPhone } }: `size` on a computer and
//                        // `phone` on one, [columns, rows] of the board; `least`: the smallest it still reads well at
//   const t = widgets.tile(id, { guest, has })   // { el, head, body }; has(route): the app is installed here
const COVER_GAP = 12; // px, between two covers
const CSS = `@layer components {
  .cw-widget { position: relative; margin: 0; display: grid; grid-template: auto minmax(0, 1fr) / minmax(0, 1fr); min-width: 0; border-radius: var(--cw-radius); background: var(--cw-chrome); box-shadow: inset 0 0 0 1px var(--cw-line); overflow: clip; }
  .cw-widget > header { display: flex; align-items: center; gap: var(--cw-space-2); min-height: 48px; box-sizing: border-box; padding: 4px var(--cw-space-2) 4px var(--cw-space-4); }
  .cw-widget > header .cw-app-i { font-size: 22px; }
  .cw-widget > header h2 { flex: 1; min-width: 0; margin: 0; font-size: 1rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cw-widget > header a { color: inherit; text-decoration: none; }
  .cw-widget > header a:hover { text-decoration: underline; }
  .cw-widget > .in { display: flex; flex-direction: column; min-height: 0; overflow: hidden; padding: 0 var(--cw-space-2) var(--cw-space-2); }
  .cw-widget .shows { flex: 1; min-height: 0; overflow: hidden; }
  .cw-widget .shows > .cw-loading { padding: var(--cw-space-3) var(--cw-space-2); }
  .cw-widget .cw-state { font-size: var(--cw-text-sm); height: 100%; box-sizing: border-box; align-content: center; }
  .cw-widget .cw-rows .cw-row { width: 100%; box-sizing: border-box; border-width: 0 0 1px; border-radius: 0; background: none; font: inherit; text-align: left; cursor: pointer; min-height: 56px; padding-block: 6px; }
  .cw-widget .cw-rows > :last-child { border-bottom: 0; }
  .cw-widget button.cw-row:hover { background: var(--cw-hover); }
  .cw-widget .cw-row > .n > * { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cw-widget .cw-row > .pic:has(.cw-face) { background: none; }
  .cw-widget .cw-row.read > .n > b { font-weight: 400; }
  .cw-widget .bar { display: block; height: 3px; margin-top: 4px; border-radius: 2px; background: var(--cw-line); }
  .cw-widget .bar > i { display: block; height: 100%; border-radius: inherit; background: var(--cw-accent); }
  .cw-widget .covers { display: grid; grid-template-columns: repeat(auto-fill, minmax(var(--least), 1fr)); justify-content: space-between; gap: ${COVER_GAP}px; padding: 0 var(--cw-space-2); }
  .cw-widget .cover { min-width: 0; display: grid; align-content: start; gap: 2px; color: inherit; text-decoration: none; }
  .cw-widget .cover > .pic { position: relative; aspect-ratio: var(--shape); border-radius: var(--cw-radius-sm); overflow: hidden; background: var(--cw-accent-soft); }
  .cw-widget .cover img { display: block; width: 100%; height: 100%; object-fit: cover; }
  .cw-widget .cover > :is(b, small) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 1.35; height: 1.35em; }
  .cw-widget .cover > b { font-size: var(--cw-text-sm); font-weight: 600; margin-top: 4px; }
  .cw-widget .cover > small { color: var(--cw-muted); }
  .cw-widget .cover:hover > .pic { outline: 2px solid var(--cw-line); }
  .cw-widget .taken { display: flex; gap: var(--cw-space-2); padding: 0 var(--cw-space-2) var(--cw-space-2); }
  .cw-widget .taken input { flex: 1; min-width: 0; padding: 8px 10px; }
  .cw-widget .noted { display: grid; gap: var(--cw-space-2); padding: 0 var(--cw-space-2); }
  .cw-widget .noted a { display: block; padding: 8px 12px; border-radius: var(--cw-radius-sm); background: var(--cw-surface); box-shadow: inset 0 0 0 1px var(--cw-line); color: inherit; text-decoration: none; }
  .cw-widget .noted a[style] { color: var(--cw-on-pastel); }
  .cw-widget .noted :is(b, span) { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cw-widget .noted span { font-size: var(--cw-text-sm); opacity: .8; }
  .cw-widget .places { display: grid; grid-template-columns: repeat(auto-fill, minmax(76px, 1fr)); gap: var(--cw-space-2); }
  .cw-widget .places a { position: relative; display: grid; justify-items: center; gap: 6px; padding: 10px 4px; border-radius: var(--cw-radius-sm); color: inherit; text-decoration: none; font-size: var(--cw-text-sm); min-width: 0; }
  .cw-widget .places a:hover { background: var(--cw-hover); }
  .cw-widget .places .t { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cw-widget .places .cw-badge { position: absolute; top: 4px; left: calc(50% + 10px); margin: 0; }
  .cw-widget .starts { display: grid; }
  .cw-widget .starts a { display: flex; align-items: center; gap: var(--cw-space-3); min-height: 44px; padding: 0 var(--cw-space-2); border-radius: var(--cw-radius-sm); color: inherit; text-decoration: none; }
  .cw-widget .starts a:hover { background: var(--cw-hover); }
  .cw-widget .starts .cw-app-i { font-size: 28px; }
}`;

export async function start(ctx) {
  const [theme, items, kinds, space, directory, edge, markdown] = await Promise.all(["theme", "items", "kinds", "space", "directory", "edge", "markdown"].map(n => ctx.require(n)));
  const { h, icon } = theme;
  const leftOff = await ctx.require("left-off");
  document.head.append(h("style", { textContent: CSS }));
  // What every widget is made with.
  const k = {
    ctx, h, icon, theme, items, kinds, space, directory, edge, markdown, leftOff,
    rows: xs => fit(h("div", { className: "cw-rows" }, ...xs)),
    link: (href, textContent) => h("a", { className: "cw-btn", href, textContent }),
    none: (text, act) => () => theme.state(text, { act }),
    hrefOf: it => items.pageOf(it.ref, it.kind),
    // WHO AND WHERE, in one line: "Ana in Makers#30fe18 · 2 hours ago".
    said: it => [directory.nameEl(it.by), it.board ? ` in ${space.shown(it.board)}` : "", ` · ${theme.when(it.at)}`],
    // (No widget shows votes or comments: those who gave them are not read. 12-29, a visitor's Home on a new node still
    // waited after 4 minutes, reading the cards and posts of everyone who ever answered what it listed.)
    newest: (src, of, n) => items.feed.strict(src, { kinds: of, sort: "new", count: n, withVotes: false }),
  };
  // (In the order the browser shows them.)
  const WIDGETS = { ...toDo(k), ...latest(k), ...written(k), ...added(k), ...starting(k) };
  // READ AGAIN as what is new changes (what else changes, each view hears itself). One hearer for every board shown.
  const live = new Set();
  let heard = null;
  const hear = () => (heard ??= ctx.background("home: activity", ctx.require("activity").then(a => a.onChange(() => live.forEach(v => (v.el.isConnected ? v.refresh() : live.delete(v)))))));

  // A WIDGET's TILE: its head (its app's icon, its name: a link to it), what it shows, read once it is in view.
  function tile(id, { guest = false, has = () => true } = {}) {
    const w = WIDGETS[id];
    const inside = h("div", { className: "shows" });
    const body = h("div", { className: "in" });
    // (Its name opens what it shows: one of everyone's things, that app's Everyone page; one of a person's own, theirs.
    // onlyabrak, 12-29: "Home widget link open to Your page. Should be open everyone page instead".)
    const href = w.app ? (guest || w.guest ? `#/discover/${w.app}` : `#/${w.app}`) : null;
    const el = h("section", { className: "cw-widget", ariaLabel: w.name },
      h("header", {}, w.app ? theme.appIcon({ route: `/${w.app}` }) : icon(w.pic), h("h2", {}, href ? h("a", { href, textContent: w.name }) : w.name)), body);
    let view = null;
    if (w.above && !guest) body.append(w.above(() => view?.refresh()));
    body.append(inside);
    const begin = () => {
      view = ctx.view(inside, {
        read: () => w.read(has),
        draw: d => ((el.hidden = false), w.draw(d)),
        // (A visitor makes nothing here: a widget with nothing to show them is left out until it has something.)
        looks: { empty: guest ? () => ((el.hidden = true), document.createTextNode("")) : w.empty, loading: () => theme.loading(`Reading ${w.name.toLowerCase()}…`) },
      });
      if (w.then) ctx.background(`home: ${id}`, w.then(() => el.isConnected && view.refresh()));
      if (id === "news" || id === "spaces") (live.add({ el, refresh: view.refresh }), hear());
    };
    const near = new IntersectionObserver(es => es.some(e => e.isIntersecting) && (near.disconnect(), begin()), { rootMargin: "200px" });
    near.observe(el);
    return { el, head: el.firstChild, body };
  }

  return { all: WIDGETS, tile };
}

const pictureOf = it => it.files?.find(f => f.preview)?.preview ?? null;

// ONLY WHAT FITS WHOLE in the room there is, whatever size it is given: the rest hidden, from the keyboard too.
const fit = box => inRoom(box, room => {
  const kids = [...box.children];
  kids.forEach(k => (k.hidden = false));
  const end = room.getBoundingClientRect().bottom + 1;
  const over = kids.map(k => k.getBoundingClientRect().bottom > end);
  kids.forEach((k, i) => (k.hidden = i > 0 && over[i]));
});
// `lay(room)`: now, and whenever the room changes.
function inRoom(box, lay) {
  const watch = new ResizeObserver(() => {
    const room = box.parentElement;
    if (!box.isConnected || !room) return watch.disconnect();
    lay(room);
  });
  // (Watched once it is in place: what gives the room is around it.)
  requestAnimationFrame(() => box.parentElement && watch.observe(box.parentElement));
  return box;
}
// COVERS FILL THE HEIGHT (onlyabrak, 12-29: "height 4 only show 1 line for video and audio instead of two"; made as wide as
// their columns, two rows missed the room by a few pixels): as many rows as fit at the least width, each cover then as large
// as that many rows allow. Fewer rows, of larger covers, where there are too few to begin the last one.
export function coverGrid({ width, height, words, ratio, least, many }) {
  const across = w => Math.max(1, Math.floor((width + COVER_GAP) / (w + COVER_GAP)));
  const shared = n => Math.floor((width - (n - 1) * COVER_GAP) / n);
  const grid = rows => {
    const most = Math.min(width, Math.max(least, Math.floor(((height + COVER_GAP) / rows - COVER_GAP - words) * ratio)));
    // One column more, the width shared out, if none is then under the least; else those that fit, spread.
    let columns = across(most);
    if (shared(columns) > most && shared(columns + 1) >= least) columns++;
    const all = Math.ceil(many / rows);
    if (all > columns && all <= across(least)) columns = all; // (every one shown, where they can be)
    return { rows, columns, w: Math.min(most, shared(columns)) };
  };
  let g = grid(Math.max(1, Math.floor((height + COVER_GAP) / (least / ratio + words + COVER_GAP))));
  while (g.rows > 1 && many <= g.columns * (g.rows - 1)) g = grid(g.rows - 1);
  return g;
}
// WHOSE a thing is: who made it, where that is said, else who uploaded it. The same line under every cover, photos too
// (onlyabrak, 12-29: "widget photo should show uploader details similar to other widget too").
const whose = ({ directory }, it) => it.meta?.artist ?? it.meta?.show ?? it.meta?.author ?? directory.nameEl(it.by);
const covers = (k, list, { shape, least }) => {
  const { h, theme, kinds, hrefOf } = k;
  const box = h("div", { className: "covers" }, ...list.map(it => {
    const pic = pictureOf(it);
    return h("a", { className: "cover", href: hrefOf(it), title: it.title ?? "" },
      h("span", { className: "pic" }, pic ? (kinds.domain(it.kind) === "video" ? theme.framed(pic) : h("img", { src: pic, alt: "" })) : theme.blank(kinds.domain(it.kind))),
      h("b", { textContent: it.title || "Untitled" }),
      h("small", {}, whose(k, it)));
  }));
  box.style.cssText = `--shape: ${shape}; --least: ${least}px`;
  return inRoom(box, room => {
    const [first] = box.children;
    if (!first) return;
    const pad = parseFloat(getComputedStyle(box).paddingLeft) * 2;
    const words = first.getBoundingClientRect().height - first.firstChild.getBoundingClientRect().height; // (as the reader's own letters make them)
    const [across, down] = shape.split("/").map(Number);
    const { w, columns, rows } = coverGrid({ width: room.clientWidth - pad, height: room.clientHeight, words, ratio: across / (down || 1), least, many: box.children.length });
    box.style.gridTemplateColumns = `repeat(${columns}, ${w}px)`;
    [...box.children].forEach((k, i) => (k.hidden = i >= columns * rows));
  });
};

// WHAT WAITS FOR THIS PERSON: what is new, what they left half way, their spaces.
const toDo = k => {
  const { ctx, h, icon, theme, items, kinds, space, rows, link, none, hrefOf, leftOff } = k;
  return {
    news: {
      size: [4, 4], phone: [4, 3], least: [3, 2], leastPhone: 4,
      name: "New for you", note: "Messages, posts and answers you have not read.", pic: "bell",
      read: async () => {
        const a = await ctx.require("activity");
        const list = a.recent().slice(0, 12);
        return ctx.stated(list, { s: list.length ? "present" : a.ready() ? "absent" : "unknown" });
      },
      draw: list => rows(list.map(x => entry(k, x))),
      empty: none("Nothing new. Messages and posts from others show here."),
    },
    continue: {
      size: [4, 4], phone: [4, 3], least: [3, 2], leastPhone: 4,
      name: "Continue", note: "Videos, podcasts and audiobooks you left part way.", pic: "play",
      read: async () => {
        const half = (await (await ctx.require("now-playing")).recent()).slice(0, 10);
        const got = await Promise.all(half.map(x => ctx.optional("home: left half way", items.get(x.ref), () => null).then(it => it && { it, x, at: x.at, of: x.of })));
        const covers = await items.rule();
        return got.filter(x => x && !covers(x.it));
      },
      draw: list => rows(list.map(({ it, x, at, of }) => {
        const pic = pictureOf(it);
        const r = theme.row({ href: hrefOf(it), pic: pic ? h("img", { src: pic, alt: "" }) : icon(kinds.domain(it.kind)), name: it.title || "Untitled", sub: [whose(k, it), of > at ? ` · ${Math.max(1, Math.round((of - at) / 60))} min left` : ""] });
        const run = h("i");
        run.style.width = `${of ? Math.min(100, (at / of) * 100) : 0}%`;
        r.querySelector(".n").append(h("div", { className: "bar" }, run));
        return leftOff.removable(r, x, it.title || "Untitled");
      })),
      empty: none("What you leave part way is here to go on with.", link("#/discover/video", "Find something to watch")),
    },
    spaces: {
      size: [4, 4], phone: [4, 3], least: [2, 2], leastPhone: 2,
      name: "Your spaces", note: "Each with what is new in it.", app: "spaces",
      read: async () => {
        const [mine, a] = await Promise.all([space.mine.strict(), ctx.require("activity")]);
        const all = mine.filter(s => s.kind === "server" && !space.isGroup(s)).map(s => ({ id: s.id, name: space.shown(s), n: a.of(s.id) }));
        return ctx.stated(all.sort((x, y) => y.n - x.n || x.name.localeCompare(y.name)).slice(0, 40), mine.state);
      },
      draw: list => fit(h("div", { className: "places" }, ...list.map(s => h("a", { href: `#/s/${s.id}`, title: s.name }, theme.face(s.name, s.id, { size: 44, square: true }), h("span", { className: "t", textContent: s.name.replace(/#[^#]*$/, "") }), s.n ? h("span", { className: "cw-badge", textContent: String(s.n) }) : null)))),
      empty: none("You are in no space yet.", link("#/discover/chat", "Look for one")),
    },
  };
};
// THE LATEST POSTS.
const latest = k => {
  const { ctx, h, theme, directory, markdown, rows, link, none, hrefOf, said, newest } = k;
  return {
    posts: {
      size: [8, 4], phone: [4, 4], least: [3, 2], leastPhone: 4,
      name: "Latest posts", note: "From your spaces, the people you follow and everyone.", app: "board", guest: true,
      read: () => newest({ open: true }, ["post"], 20).then(l => ctx.stated(l.slice(0, 12), l.state)),
      draw: list => rows(list.map(it => {
        const pic = pictureOf(it);
        return theme.row({ href: hrefOf(it), pic: pic ? h("img", { src: pic, alt: "" }) : directory.faceEl(it.by, 36), name: it.title || markdown.plain(it.body ?? "").slice(0, 120) || "Untitled", sub: said(it) });
      })),
      empty: none("No posts yet.", link("#/board/submit", "Write one")),
    },
  };
};
// WHAT THEY WROTE, and what was written to them.
const written = k => {
  const { ctx, h, icon, theme, edge, directory, markdown, rows, link, none, hrefOf, newest } = k;
  return {
    notes: {
      size: [4, 4], phone: [4, 4], least: [3, 2], leastPhone: 2,
      name: "Notes", note: "Write one here; your pinned and latest ones under it.", app: "note",
      above: again => taken(k, again),
      read: async () => {
        const [list, pins, labels] = await Promise.all([newest({ yours: true }, ["note"], 20), edge.pins(), ctx.require("label-menu")]);
        const kept = list.filter(n => !n.meta?.archived).map(n => ({ ...n, pinned: pins.has(labels.key(n.ref)) }));
        return ctx.stated(kept.sort((a, b) => b.pinned - a.pinned).slice(0, 12), list.state);
      },
      draw: list => fit(h("div", { className: "noted" }, ...list.map(n => {
        const body = markdown.plain(n.body ?? "").trim();
        const a = h("a", { href: hrefOf(n) }, h("b", { textContent: n.title || body.slice(0, 80) || "A note" }), n.title && body ? h("span", { textContent: body.slice(0, 160) }) : null);
        const colour = theme.colourOf(n.meta?.color);
        if (colour) a.style.background = colour;
        return a;
      }))),
      empty: none("Your notes show here."),
    },
    docs: {
      size: [4, 4], phone: [4, 3], least: [3, 2], leastPhone: 2,
      name: "Your documents", note: "Documents, spreadsheets and presentations.", app: "docs",
      read: () => newest({ yours: true }, ["doc", "sheet", "deck"], 12),
      draw: list => rows(list.map(it => theme.row({ href: hrefOf(it), pic: icon({ doc: "docs", sheet: "sheets", deck: "slides" }[it.kind]), name: it.title || "Untitled", sub: theme.when(it.edited || it.at) }))),
      empty: none("Nothing written yet.", link("#/docs/new", "New document")),
    },
    mail: {
      size: [4, 4], phone: [4, 3], least: [3, 2], leastPhone: 4,
      name: "Mail", note: "The latest in your inbox.", app: "mail",
      // (What is kept is shown at once; what is waiting in the inbox is fetched, as Mail does when it opens.)
      then: async again => {
        const { mail } = await ctx.require("conversation");
        await mail.onChange(again);
        await mail.fetch();
      },
      read: async () => (await (await ctx.require("conversation")).mail.list("in")).slice(0, 12),
      draw: list => rows(list.map(m => theme.row({ href: "#/mail", pic: String(m.from).startsWith("space:") ? theme.face("", m.from, { square: true }) : directory.faceEl(m.from, 36), name: m.subject || "(no subject)", sub: [String(m.from).startsWith("space:") ? "A space" : directory.nameEl(m.from), ` · ${theme.when(m.at)}`] }))),
      empty: none("No mail yet."),
    },
  };
};
// A MEDIA APP's newest, of all this person may open (the feed its own Home reads: the same twenty, kept the same way).
const media = (k, app, name, note, look, size) => ({
  name, note, app, guest: true, ...size,
  read: () => k.newest({ open: true }, k.kinds.inDomain(app), 20).then(l => k.ctx.stated(l.slice(0, 20), l.state)),
  draw: list => covers(k, list, look),
  empty: k.none("Nothing here yet.", k.link(`#/studio/up/${app}`, "Upload something")),
});

// WHAT WAS ADDED in the media apps.
const added = k => ({
  video: media(k, "video", "New videos", "Films, episodes and shorts you can open.", { shape: "16 / 9", least: 150 }, { size: [8, 4], phone: [4, 4], least: [3, 3], leastPhone: 4 }),
  audio: media(k, "audio", "New music and podcasts", "What was added to listen to.", { shape: "1", least: 92 }, { size: [8, 4], phone: [4, 4], least: [2, 3], leastPhone: 2 }),
  image: media(k, "image", "New pictures", "Photos and artwork.", { shape: "1", least: 92 }, { size: [4, 4], phone: [4, 4], least: [2, 3], leastPhone: 2 }),
  book: media(k, "book", "New books", "Books and comics to read.", { shape: "3 / 4", least: 100 }, { size: [4, 4], phone: [4, 4], least: [2, 3], leastPhone: 2 }),
});
// WAYS TO BEGIN.
const starting = k => {
  const { h, theme, none } = k;
  return {
    start: {
      size: [4, 4], phone: [4, 3], least: [2, 2], leastPhone: 2,
      name: "Start something", note: "A post, a document, an upload, a poll.", pic: "plus",
      read: installed => [["board", "Write a post", "#/board/submit"], ["docs", "New document", "#/docs/new"], ["sheets", "New spreadsheet", "#/sheets/new"], ["video", "Upload a video", "#/studio/up/video"], ["audio", "Upload music", "#/studio/up/audio"], ["vote", "Ask a question", "#/vote/new"]].filter(([a]) => installed(`/${a}`)).slice(0, 6),
      draw: list => fit(h("div", { className: "starts" }, ...list.map(([a, name, href]) => h("a", { href }, theme.appIcon({ route: `/${a}` }), name)))),
      empty: none("The apps that make things are not installed."),
    },
  };
};
// ONE THING NEW: opened where it is (`activity`), read by that; one that cannot be says why, in its place.
function entry({ ctx, h, theme, directory }, x) {
  // (Someone of a River room: known by the name they have there alone; an answer to a report: by nobody's.)
  const line = () => [x.by ? directory.nameEl(x.by) : x.name, `${x.by || x.name ? " · " : ""}${x.where} · ${theme.when(x.at)}`];
  const r = theme.row({ pic: x.by ? directory.faceEl(x.by, 36) : theme.face(x.name ?? x.where), name: x.text || "Something new", sub: line(), end: x.count ? [h("span", { className: "cw-badge", textContent: String(x.count) })] : [] });
  const b = h("button", { type: "button", className: `cw-row${x.read ? " read" : ""}`, onclick: () => ctx.background("home: open", (async () => {
    const why = await ctx.optional("home: open", x.open(), () => "This could not be opened. Try again in a moment.");
    if (why) b.querySelector(".n > span").textContent = why;
  })()) }, ...r.childNodes);
  return b;
}
// A NOTE TAKEN here: a line, Enter; only its writer's, as Note keeps one.
function taken({ ctx, h, items }, again) {
  const input = h("input", { placeholder: "Take a note…", ariaLabel: "Take a note", maxLength: 2000 });
  const go = h("button", { type: "submit", className: "cw-btn", textContent: "Save" });
  const f = h("form", { className: "taken" }, input, go);
  f.onsubmit = async e => {
    e.preventDefault();
    const body = input.value.trim();
    if (!body || go.disabled) return;
    go.disabled = true;
    try {
      await items.submit({ kind: "note", audience: "private", title: "", body, meta: { color: "", archived: false } });
      input.value = "";
      input.placeholder = "Take a note…";
      again();
    } catch (x) {
      // (What was typed stays, to be saved again.)
      ctx.log("home: note", { what: ctx.say(x) });
      go.textContent = "Not saved, try again";
    }
    if (!input.value) go.textContent = "Save";
    go.disabled = false;
  };
  return f;
}
