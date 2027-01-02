// BOOKMARKS, an app (`#/bookmarks`, a space's `#/s/<space>/bookmarks`): everything a person keeps, in one place — LINKS to
// other Freenet sites and to the web (items of kind `link`: `links`), what they SAVED in any app (its star: `actions`),
// their PLAYLISTS and their FOLDERS. UI only: a folder and a playlist are bundles (`bundles`: `meta.folder`,
// `meta.playlist`), the same ones Bundle, Audio and Video list, never a copy; one thing may be in several.
// Everyone, Following, a space, a person: the links they show there, as every app's.
export async function mount(ctx, el) {
  const [items, kinds, theme, links, bundles, look, actions, where, edge] = await Promise.all(["items", "kinds", "theme", "links", "bundles", "bundle-view", "actions", "where", "edge"].map(n => ctx.require(n)));
  const { h, icon, row, back, head, state } = theme;
  const bar = (await ctx.require("feed-bar")).create({ onChange: () => draw(), onMore: () => views.forEach(v => v.refresh()) });
  el.innerHTML = `<style>@layer apps {
    .bm { padding: var(--cw-space-3) var(--cw-gutter); display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-4); }
    .bm .said { color: var(--cw-danger); margin: 0; }
    .bm .said:empty { display: none; }
    .bm .all { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-5); }
    .bm .types { display: flex; gap: var(--cw-space-2); overflow-x: auto; scrollbar-width: none; margin-inline: calc(-1 * var(--cw-gutter)); padding: 2px var(--cw-gutter); }
    .bm .types button { flex: none; padding: 7px 14px; border: 0; font: inherit; cursor: pointer; border-radius: var(--cw-radius-pill); background: var(--cw-hover); color: var(--cw-fg); font-size: var(--cw-text-sm); font-weight: 600; }
    .bm .types button:hover { background: var(--cw-pressed); }
    .bm .types button[aria-pressed="true"] { background: var(--cw-fg); color: var(--cw-bg); }
    .bm section > header { display: flex; align-items: center; gap: var(--cw-space-3); margin: 0 0 var(--cw-space-2); }
    .bm section > header h2 { margin: 0; font-size: var(--cw-text-lg); }
    .bm section > header > :not(h2) { margin-left: auto; flex: none; }
    .bm .sets { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 230px), 1fr)); gap: var(--cw-space-2); }
    .bm .set { display: flex; align-items: center; border: 1px solid var(--cw-line); border-radius: var(--cw-radius); padding-right: 6px; min-width: 0; }
    .bm :is(.set, .line) > :first-child { --cw-row-line: 0; flex: 1; min-width: 0; }
    .bm .line { display: flex; align-items: center; border-bottom: 1px solid var(--cw-line); }
    .bm .line .tools { display: flex; flex: none; align-items: center; }
    .bm .line .tools > :not(.cw-save) { min-width: 40px; min-height: 40px; display: inline-grid; place-items: center; border: 0; background: none; color: var(--cw-muted); cursor: pointer; border-radius: var(--cw-radius-sm); }
    .bm .line .tools > :not(.cw-save):hover { background: var(--cw-hover); color: var(--cw-fg); }
  }</style><div class="bm"></div>`;
  const root = el.querySelector(".bm");
  const said = h("p", { className: "said", role: "alert" });
  const fail = e => (said.textContent = ctx.say(e));

  const NAMES = { link: "Links", text: "Posts", note: "Notes", file: "Files", form: "Forms", wiki: "Wiki pages", vote: "Votes", doc: "Documents", sheet: "Spreadsheets", slides: "Presentations", chat: "Channels", request: "Requests", bundle: "Bundles", template: "Templates", website: "Websites" };
  const typeName = d => NAMES[d] ?? kinds.domainName(d);
  const ICONS = { link: "link", text: "board", file: "drive", doc: "docs", sheet: "sheets", request: "search", template: "templates", website: "builder" };
  const coverOf = it => it.files?.find(x => x.preview)?.preview ?? null;
  const isFolder = look.isFolder;
  const isList = look.isPlaylist;

  let at = null;
  let views = [];
  let type = ""; // the type shown alone (a domain), "" for everything
  let last = null; // what was read last, whole

  const setHref = b => at.href(`p/${b.ref}`);
  // A FOLDER or a PLAYLIST in short: its name, how many; a playlist's ▶ plays it all, in the page's one player.
  function setRow(b) {
    const refs = Array.isArray(b.meta?.members) ? b.meta.members.filter(m => typeof m === "string") : [];
    const x = row({ pic: icon(isList(b) ? "queue" : b.meta?.later ? "clock" : "folder"), name: b.title || "Untitled", sub: `${refs.length} item${refs.length === 1 ? "" : "s"}`, href: setHref(b) });
    if (!isList(b) || !refs.length) return h("div", { className: "set" }, x);
    const play = h("button", { type: "button", className: "cw-btn icon", title: `Play ${b.title}`, ariaLabel: `Play ${b.title}`, onclick: async () => {
      said.textContent = "";
      const now = await ctx.require("now-playing");
      await now.playAll(refs).then(plays => plays || (said.textContent = "Nothing in this playlist can be played."), fail);
    } }, icon("play"));
    return h("div", { className: "set" }, x, play);
  }
  // PUT IN A FOLDER, or a playlist: the panel Save opens.
  const folderButton = it => h("button", { type: "button", title: "Add to a folder", ariaLabel: `Add ${it.title || "it"} to a folder`, onclick: e => {
    const b = e.currentTarget;
    said.textContent = "";
    ctx.require("save-panel").then(p => p.open(it, b, { saved: false })).catch(fail);
  } }, icon("folder"));

  // ONE THING KEPT: a link opens where it goes; anything else its own page.
  function line(it, me) {
    const domain = kinds.domain(it.kind);
    const mine = it.by === me;
    const isLink = domain === "link";
    const l = isLink ? links.parse(it.meta?.url) : null;
    const pic = coverOf(it);
    const x = row({
      pic: pic ? h("img", { src: pic, alt: "" }) : icon(isLink ? (l?.type === "web" ? "globe" : "link") : (ICONS[domain] ?? domain)),
      name: it.title || String(it.body ?? "").slice(0, 80) || "Untitled",
      sub: [isLink ? (l ? links.shown(l) : "This address cannot be opened") : (kinds.of(it.kind)?.label ?? it.kind), ` · ${theme.when(it.at)}`, isLink && mine && !it.private ? " · public" : ""],
      href: isLink ? null : items.pageOf(it.ref, it.kind),
    });
    const go = isLink ? links.anchor(it, { className: "cw-row", title: l ? links.hrefOf(l) : "" }, ...x.childNodes) : x;
    return h("div", { className: "line" }, go, h("span", { className: "tools" },
      folderButton(it),
      isLink && mine ? null : actions.save(it),
      isLink ? h("a", { href: at.href(`p/${it.ref}`), title: "Details", ariaLabel: `Details of ${it.title}` }, icon("more")) : null));
  }

  // EVERYTHING KEPT: links of one's own and what was saved, the latest first; folders and playlists above.
  async function readAll() {
    const KEPT = kinds.all().filter(k => !["channel", "folder", "delegation"].includes(k));
    const [own, saved, sets, pins] = await Promise.all([
      items.feed.strict({ yours: true }, { kinds: ["link"], sort: "new", window: "all" }),
      items.feed.strict({ saved: true }, { kinds: KEPT }),
      bundles.of.strict(null),
      edge.pins().then(p => p.refs("saved:", { newest: true, when: true })),
    ]);
    const when = new Map(pins.map(([k, t]) => [k.slice(6), t]));
    const all = new Map([...own, ...saved].map(it => [it.ref, it]));
    const isSet = it => isFolder(it) || isList(it);
    const rows = [...all.values()].filter(it => !isSet(it)).sort((a, b) => (when.get(b.ref) ?? b.at) - (when.get(a.ref) ?? a.at));
    const theirs = [...new Map([...sets.map(b => b.item), ...saved].filter(isSet).map(it => [it.ref, it])).values()];
    const unknown = [own, saved, sets].some(x => x.state?.s === "unknown");
    const got = { rows, folders: theirs.filter(isFolder).sort((a, b) => !!b.meta?.later - !!a.meta?.later), playlists: theirs.filter(isList), state: { s: unknown ? "unknown" : "present" } };
    // (Still arriving and holding fewer than are shown: those stay.)
    if (unknown && last && rows.length + theirs.length < last.rows.length + last.folders.length + last.playlists.length) return { ...last, state: got.state };
    return (last = got);
  }
  const newSet = (what, primary = false) => h("button", { type: "button", className: `cw-btn${primary ? " primary" : ""}`, onclick: e => ctx.background("bookmarks: a new one", look.create(e.currentTarget, null, { [what]: true }).then(ref => ref && (location.hash = at.href(`p/${ref}`)), fail)) }, icon("plus"), what === "folder" ? " New folder" : " New playlist");
  const saveLink = () => h("a", { className: "cw-btn primary", href: at.href("new") }, icon("plus"), " Save a link");
  const section = (title, act, body) => h("section", {}, h("header", {}, h("h2", { textContent: title }), act), body);
  const FEW = 6;

  function home() {
    const host = h("div");
    root.replaceChildren(head(at.title, { sub: "Links, and everything you saved in any app", acts: [saveLink()] }), said, host);
    const view = ctx.view(host, {
      read: readAll,
      empty: () => false,
      looks: { loading: () => theme.loading("Reading your bookmarks…") },
      draw: ({ rows, folders, playlists, state: st }) => {
        const types = [...new Set(rows.map(it => kinds.domain(it.kind)))].sort((a, b) => (b === "link") - (a === "link") || typeName(a).localeCompare(typeName(b)));
        if (type && !types.includes(type)) type = "";
        const chip = (d, name) => h("button", { type: "button", textContent: name, ariaPressed: String(type === d), onclick: () => ((type = d), redraw()) });
        const sets = (title, what, all) => section(title, all.length > FEW ? h("a", { href: at.href(`${what}s`), textContent: `All ${all.length}` }) : newSet(what), all.length ? h("div", { className: "sets" }, ...all.slice(0, FEW).map(setRow)) : h("p", { style: "margin:0;color:var(--cw-muted);font-size:var(--cw-text-sm)", textContent: what === "folder" ? "A folder holds links and anything you saved, together." : "Songs, podcasts and videos, played one after another." }));
        const arriving = st.s === "unknown" ? h("p", { className: "cw-state", role: "status", textContent: "More may be saved: your node has not sent the whole list yet." }) : null;
        const nothing = () => (arriving ? null : state("Links you save are kept here, and everything you save in any app with its star.", { icon: "bookmarks", act: saveLink() }));
        const redraw = () => box.replaceWith(make());
        let box = null;
        const make = () => {
          const shownNow = type ? rows.filter(it => kinds.domain(it.kind) === type) : rows;
          return (box = h("div", { className: "all" },
          types.length > 1 ? h("div", { className: "types", role: "group", ariaLabel: "Type" }, chip("", "All"), ...types.map(d => chip(d, typeName(d)))) : null,
          type ? null : sets("Folders", "folder", folders),
          type ? null : sets("Playlists", "playlist", playlists),
          section(type ? typeName(type) : "Everything", null, shownNow.length ? h("div", { className: "cw-rows" }, ...shownNow.map(it => line(it, at.me))) : nothing()),
          arriving));
        };
        return make();
      },
    });
    views.push(view);
  }

  // ALL THE FOLDERS, or all the playlists: yours, and those you saved.
  function sets(what) {
    const host = h("div");
    root.replaceChildren(back(at.base, "Bookmarks"), head(what === "folder" ? "Folders" : "Playlists", { acts: [newSet(what, true)] }), said, host);
    views.push(ctx.view(host, {
      read: async () => { const got = await readAll(); return ctx.stated(what === "folder" ? got.folders : got.playlists, got.state); },
      draw: all => h("div", { className: "sets" }, ...all.map(setRow)),
      looks: { empty: () => state(what === "folder" ? "No folders yet. A folder holds links and anything you saved, together." : "No playlists yet. Make one here, or press Save on a song, a podcast or a video.", { icon: what === "folder" ? "folder" : "queue" }), loading: () => theme.loading(what === "folder" ? "Reading your folders…" : "Reading your playlists…") },
    }));
  }

  // THE LINKS OF A PLACE: everyone's, those you follow, a space's, a person's; your Saved: whatever it is.
  function list() {
    const host = h("div");
    const sp = at.space && !at.outside ? at.space : null;
    root.replaceChildren(head(at.title, { acts: sp ? [saveLink()] : [] }), ...(at.saved ? [] : [bar.el()]), said, host);
    views.push(ctx.view(host, {
      read: async () => (at.saved ? at.read({ kinds: kinds.all().filter(k => !["channel", "folder", "delegation"].includes(k)) }) : bar.reorder(await at.read({ kinds: ["link"], sort: bar.sort(), ...bar.options() }))),
      draw: all => h("div", {}, h("div", { className: "cw-rows" }, ...all.map(it => (kinds.isBundle(it.kind) ? setRow(it) : line(it, at.me)))), at.saved ? null : bar.older("Older links", all.length)),
      looks: { empty: () => state(at.saved ? "Nothing saved yet: the star on anything keeps it here." : `No links here ${bar.span()}.`, { icon: "bookmarks" }) },
    }));
  }

  const draw = async () => {
    for (const v of views) v.stop();
    views = [];
    said.textContent = "";
    at = await where.of({ kind: "link", app: "bookmarks" });
    const s = at.sub;
    const mine = at.who === "mine";
    const on = /^(folders|playlists)$/.exec(s)?.[1] ?? null;
    at.tabs(mine ? [{ label: "Folders", icon: "folder", href: "#/bookmarks/folders", on: on === "folders" }, { label: "Playlists", icon: "queue", href: "#/bookmarks/playlists", on: on === "playlists" }] : [], { yoursOn: mine && !on, create: { label: "Save a link", href: at.href("new") } });
    root.replaceChildren(theme.loading("Reading what you saved…"));
    const page = /^p\/(.+)$/.exec(s);
    if (page) {
      const ref = decodeURIComponent(page[1]);
      const outside = await items.outsideOf(ref);
      const body = await (await ctx.require("item-page")).show(ref, { app: "bookmarks", back: at.base, discover: at.who === "discover", outside }).catch(e => state(ctx.say(e), { failed: true }));
      const it = at.me && kinds.isBundle ? await ctx.optional("bookmarks: the folder", items.get(ref, { outside }), () => null) : null;
      return root.replaceChildren(back(at.base, at.title), ...(it && isFolder(it) && it.by === at.me ? [h("div", {}, h("a", { className: "cw-btn primary", href: at.href(`new/${ref}`) }, icon("plus"), " Save a link here"))] : []), body);
    }
    const made = /^new(?:\/(.+))?$/.exec(s);
    if (made && at.me && !at.others) {
      const folder = made[1] ? decodeURIComponent(made[1]) : "";
      const home = folder ? at.href(`p/${folder}`) : at.base;
      return root.replaceChildren(links.form({ back: [home, folder ? "Folder" : at.title], head: "Save a link", folder, space: at.space, cancel: home, done: () => (location.hash = home) }));
    }
    if (mine && on) return sets(on.slice(0, -1));
    if (mine && !at.saved && !at.shared && !at.following && !at.friends) return home();
    return list();
  };
  where.onMove(el, () => draw());
  await draw();
}
