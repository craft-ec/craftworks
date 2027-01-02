// BUNDLE VIEW, a component: how a BUNDLE looks, the same in every app that shows one (Bundle, Audio, Video) — its tile in
// a list, a new one's button, and its members on its page (`item-page`, the look "list"). A PLAYLIST is a bundle made to
// be played (`meta.playlist`): called so, and listed in Audio and Video. Any bundle with songs, podcasts or videos in it
// plays: all of them in order or shuffled, or from any one.
//
//   const view = await ctx.require("bundle-view");
//   view.tiles(items, { href, by })            // href: ref → its page; by: say who made each
//   view.maker(sp, { playlist, made, fail })   // ["New …"]; made(ref) once it is
//   await view.create(anchor, sp, { playlist, folder, members, ok })   // its name and who sees it asked, then made: its
//                                              // reference, or null (turned down)
//   view.members(item, { outside })            // its members: played, and (its author's) moved, taken out
export async function start(ctx) {
  const [items, kinds, theme, bundles, directory, now, playRow, cards, links, rating] = await Promise.all(["items", "kinds", "theme", "bundles", "directory", "now-playing", "play-row", "cards", "links", "rating"].map(n => ctx.require(n)));
  const { h, icon, row } = theme;
  const style = document.createElement("style");
  style.textContent = `@layer components {
    /* A STACK, its size on it; a playlist, the covers of what is in it. */
    .cw-bundles { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 230px), 1fr)); gap: var(--cw-space-5) var(--cw-space-4); }
    .cw-bundles a { display: grid; gap: 2px; color: inherit; text-decoration: none; min-width: 0; align-content: start; }
    .cw-bundles .stack { position: relative; aspect-ratio: 16 / 9; margin: 8px 0 6px; border-radius: var(--cw-radius); background: var(--cw-accent-soft); color: var(--cw-accent); display: grid; place-items: center; font-size: 2.2rem; box-shadow: 0 -4px 0 -1px var(--cw-bg), 0 -5px 0 -1px var(--cw-line), 0 -8px 0 -3px var(--cw-bg), 0 -9px 0 -3px var(--cw-line); }
    .cw-bundles .stack .covers { position: absolute; inset: 0; display: flex; overflow: hidden; border-radius: inherit; }
    .cw-bundles .stack .covers img { flex: 1; min-width: 0; height: 100%; object-fit: cover; }
    .cw-bundles .stack > .n { position: absolute; right: 8px; bottom: 8px; font-size: var(--cw-text-xs); font-weight: 600; background: var(--cw-bg); color: var(--cw-fg); border-radius: var(--cw-radius-sm); padding: 2px 8px; }
    .cw-bundles b { font-weight: 600; overflow-wrap: anywhere; }
    .cw-bundles a:hover b { color: var(--cw-accent); }
    .cw-bundles small { color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-bundle-in { display: grid; gap: var(--cw-space-3); }
    .cw-bundle-in .top { display: flex; flex-wrap: wrap; align-items: center; gap: var(--cw-space-2); }
    .cw-bundle-in .top span { color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-bundle-in ol { list-style: none; margin: 0; padding: 0; counter-reset: n; }
    .cw-bundle-in li { display: flex; align-items: center; gap: var(--cw-space-1); counter-increment: n; }
    .cw-bundle-in li::before { content: counter(n); flex: none; width: 1.6em; text-align: right; color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-bundle-in li > :first-child { flex: 1; min-width: 0; }
    .cw-bundle-in .tools { display: flex; flex: none; }
    .cw-bundle-in .said { color: var(--cw-danger); margin: 0; }
    @media (max-width: 640px) { .cw-bundle-in li::before { display: none; } .cw-bundle-in .tools > * { padding-inline: 6px; } }
}`;
  document.head.append(style);

  // The icon of each domain, for what has no picture of its own.
  const ICONS = { video: "video", audio: "audio", image: "image", book: "book", text: "board", note: "note", document: "docs", wiki: "wiki", vote: "vote", bundle: "bundle", form: "form", caption: "caption", link: "link", file: "drive", doc: "docs", sheet: "sheets", slides: "slides", request: "search", template: "templates", website: "builder" };
  const isPlaylist = it => it?.meta?.playlist === true;
  // A FOLDER: one made in Bookmarks, to keep links and saved things in.
  const isFolder = it => it?.meta?.folder === true;
  const nameOf = it => (isPlaylist(it) ? "Playlist" : isFolder(it) ? "Folder" : "Bundle");
  const refsOf = it => (Array.isArray(it?.meta?.members) ? it.meta.members.filter(m => typeof m === "string") : []);
  const isPublic = it => it.audience === "public" || !!it.pub;
  const some = (n, one = "item") => `${n} ${one}${n === 1 ? "" : "s"}`;
  // One member as this person may read it, wherever it is; null: not theirs to open, or gone.
  const read = ref => ctx.optional("bundle-view: member", (async () => items.get(ref, { outside: await items.outsideOf(ref) }))(), () => null);
  const coverOf = it => it?.files?.find(x => x.preview)?.preview ?? null;

  function tiles(list, { href, by = false }) {
    return h("div", { className: "cw-bundles" }, ...list.map(b => {
      const refs = refsOf(b);
      const stack = h("div", { className: "stack" }, icon(isPlaylist(b) ? "queue" : isFolder(b) ? "folder" : "bundle"), h("span", { className: "n", textContent: some(refs.length) }));
      if (isPlaylist(b) && refs.length)
        ctx.background("bundle-view: covers", Promise.all(refs.slice(0, 3).map(read)).then(got => {
          const pics = [...new Set(got.map(coverOf).filter(Boolean))];
          if (pics.length) stack.firstChild.replaceWith(h("div", { className: "covers" }, ...pics.map(src => h("img", { src, alt: "" }))));
        }));
      return h("a", { href: href(b.ref) }, stack, h("b", { textContent: b.title || "Untitled" }), h("small", {}, ...(by ? [directory.nameEl(b.by), " · "] : []), `${theme.when(b.at)}${isPublic(b) ? " · public" : ""}`));
    }));
  }

  // A NEW ONE, wherever one is made: its name, and who sees it (`audience`, the one choice).
  async function create(anchor, sp = null, { playlist = false, folder = false, members = [], ok = "Make it" } = {}) {
    const who = await (await ctx.require("audience")).picker({ space: sp, kind: "bundle" });
    const name = await theme.ask(anchor, { text: `The ${playlist ? "playlist" : folder ? "folder" : "bundle"}'s name`, value: "", ok, who });
    return name?.trim() ? bundles.make(name, sp, { audience: who.value(), write: who.write(), playlist, folder, members }) : null;
  }
  function maker(sp, { playlist = false, made, fail }) {
    const word = playlist ? "playlist" : "bundle";
    const make = h("button", {
      type: "button",
      className: "cw-btn primary",
      onclick: e => ctx.background("bundle-view: a new one", create(e.currentTarget, sp, { playlist }).then(ref => ref && made(ref), fail)),
    }, icon("plus"), ` New ${word}`);
    return [make];
  }

  // Its length in words: "1 h 20 min".
  const lasting = s => (s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : s >= 60 ? `${Math.round(s / 60)} min` : `${Math.round(s)} s`);

  function members(first, { outside = null } = {}) {
    const ref = first.ref;
    const said = h("p", { className: "said", hidden: true });
    const fail = e => ((said.textContent = ctx.say(e)), (said.hidden = false));
    const host = h("div");
    let playable = [];
    const plays = playRow.create({ list: () => playable });
    const view = ctx.view(host, {
      read: async () => {
        const b = (await items.get(ref, { outside })) ?? first;
        const refs = refsOf(b);
        const [me, got] = await Promise.all([(await ctx.require("space")).me(), Promise.all(refs.map(read))]);
        // (What this person's settings hide keeps its place, unnamed: opened, its page asks first.)
        const covered = await Promise.all(got.map(it => (it ? items.covered(it) : null)));
        return { b, refs, got, covered, mine: !outside && !!me && b.by === me };
      },
      looks: { loading: () => theme.loading("Reading what is in it…") },
      draw: d => draw(d),
    });
    // (Only its author changes a bundle: the tools are theirs.)
    const act = p => p.then(() => ((said.hidden = true), view.refresh()), fail);
    const tools = (refs, i, later) => {
      const small = (title, k, run, disabled = false) => h("button", { type: "button", className: "cw-btn icon", title, ariaLabel: title, disabled, onclick: e => ((e.currentTarget.disabled = true), act(run())) }, icon(k));
      return h("span", { className: "tools" },
        small("Move up", "arrowup", () => bundles.move(ref, refs[i], -1), !i),
        small("Move down", "arrowdown", () => bundles.move(ref, refs[i], 1), i === refs.length - 1),
        later ? small("Done: take it out", "check", () => bundles.drop(ref, refs[i])) : small("Take out", "close", () => bundles.drop(ref, refs[i])));
    };
    function draw({ b, refs, got, covered, mine }) {
      plays.clear();
      const files = got.map((it, i) => (covered[i] ? null : plays.fileOf(it)));
      playable = refs.filter((_, i) => files[i]);
      if (!refs.length) return theme.state(mine ? isFolder(b) ? "Nothing in it yet. Save a link here, or press Save on anything and tick this folder." : isPlaylist(b) ? "Nothing in it yet. Press Save on a song, a podcast or a video, and tick this playlist." : "Nothing in it yet. Open any item, and choose “Add to a bundle” from its ⋯ menu." : "Nothing in it yet.");
      const start = shuffle => e => {
        said.hidden = true;
        ctx.background("bundle-view: play", now.playAll(playable, { shuffle }).catch(fail));
      };
      const long = files.reduce((n, f) => n + (f?.duration ?? 0), 0);
      const top = h("div", { className: "top" },
        ...(playable.length ? [h("button", { type: "button", className: "cw-btn primary", onclick: start(false) }, icon("play"), " Play all"), h("button", { type: "button", className: "cw-btn", onclick: start(true) }, icon("shuffle"), " Shuffle")] : []),
        h("span", { textContent: `${some(refs.length)}${long ? ` · ${lasting(long)}` : ""}` }));
      const line = (r, i) => {
        const it = got[i];
        const own = mine ? tools(refs, i, b.meta?.later === true) : null;
        if (!it) return h("li", {}, row({ pic: icon("lock"), name: "Not available to you" }), own);
        if (covered[i]) return h("li", {}, row({ pic: icon("hide"), name: covered[i] === "removed" ? "Removed from Craftworks" : `${kinds.RATINGS[covered[i]].name} content`, sub: [covered[i] === "removed" ? "Reported, and confirmed by a moderator" : "Hidden by your content settings"], href: items.pageOf(r, it.kind) }), own);
        const pic = coverOf(it);
        const label = kinds.of(it.kind)?.label ?? it.kind;
        const from = it.meta?.artist ?? it.meta?.show ?? it.meta?.author ?? null;
        // (Yours alone, in one that others see: they are shown "Not available to you" there.)
        const alone = it.private && !b.private ? " · only you can open this" : "";
        const f = files[i];
        const x = row({
          pic: pic ? h("img", { src: pic, alt: "" }) : icon(ICONS[kinds.domain(it.kind)] ?? "file"),
          name: it.title || String(it.body ?? "").slice(0, 60) || "Untitled",
          sub: [it.kind === "link" ? `${links.shown(links.parse(it.meta?.url)) || "This address cannot be opened"} · ` : `${label} · `, from ?? directory.nameEl(it.by), alone],
          href: items.pageOf(r, it.kind),
          end: [rating.mark(it, { alone: true }), f?.duration ? h("span", { textContent: cards.clock(f.duration) }) : null].filter(Boolean),
        });
        // (A link opens where it goes; its own page is a step further.)
        if (it.kind === "link") return h("li", {}, links.anchor(it, { className: "cw-row" }, ...x.childNodes), own);
        return h("li", {}, plays.on(x, it), own);
      };
      return h("div", { className: "cw-bundle-in" }, top, h("ol", {}, ...refs.map(line)));
    }
    return h("div", { className: "cw-bundle-in" }, host, said);
  }
  return { tiles, create, maker, members, isPlaylist, isFolder, nameOf };
}
