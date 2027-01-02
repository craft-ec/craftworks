// CAPTION, a page (the Caption app): the lens on captions — subtitles, lyrics, transcripts (`caption-store`).
//   `#/caption`                YOURS: the titles of the videos and audio they are for, each with its captions at a glance,
//                              opening its page below; one whose video is gone can be put on another (`…/m/<ref>`)
//   `#/s/<space>/caption`, Discover   its videos and audio, each with its captions and a way to add one
//   `…/for/<item>[~<file>]`    ONE video's or audio's: every caption on it, by anyone; add one — a file, or written here
//   `…/e/<ref>`                THE EDITOR: the video playing beside the lines, each with its times and words
//   `…/n/<item>[~<file>]`, `…/c/<ref>`, `…/t/<ref>`   the same editor: a new one, your own version of someone's, or a
//                              translation of one (its lines beside yours, its times kept)
// Only its author changes a caption; anyone else makes their own version. In and out as WebVTT or SRT. UI only.

// An editor's own name for its unsaved work (`caption-store.draft`).
const slot = (mode, ref, key) => `${mode}|${ref}|${key ?? ""}`;

export async function mount(ctx, el) {
  const [subs, items, directory, theme, space, kinds, markdown] = await Promise.all(["caption-store", "items", "directory", "theme", "space", "kinds", "markdown"].map(n => ctx.require(n)));
  // The FEED BAR (every content app's): which captions, over which window, in which order.
  const bar = (await ctx.require("feed-bar")).create({ onChange: () => draw(), onMore: () => listView?.refresh() });
  const me = await space.me();
  const MEDIA = [...kinds.inDomain("video"), ...kinds.inDomain("audio")];
  el.innerHTML = `
    <style>@layer apps {
      .sb { display: grid; gap: var(--cw-space-4); padding: var(--cw-space-3) var(--cw-gutter); }
      .sb .s { color: var(--cw-muted); font-size: var(--cw-text-sm); margin: 0; }
      .sb .said { color: var(--cw-danger); margin: 0; }
      .sb .said:empty { display: none; }
      .sb .lang { font-size: var(--cw-text-xs); font-weight: 700; text-transform: uppercase; letter-spacing: .03em; }
      .sb .group { padding: var(--cw-space-4) 0 var(--cw-space-2); }
      .sb .of { display: grid; grid-template-columns: 104px minmax(0, 1fr) auto; gap: var(--cw-space-3); align-items: center; }
      .sb .of .still { display: grid; place-items: center; aspect-ratio: 16 / 9; border-radius: var(--cw-radius-sm); overflow: hidden; background: var(--cw-accent-soft); color: var(--cw-accent); }
      .sb .of .still img { width: 100%; height: 100%; object-fit: cover; }
      .sb .of h2, .sb .of h1 { margin: 0; font-size: 1.0625rem; overflow-wrap: anywhere; }
      .sb .of h1 { font-size: var(--cw-text-xl); }
      .sb .of a.t { color: inherit; text-decoration: none; }
      .sb .of a.t:hover { text-decoration: underline; }
      .sb .titles { display: grid; }
      .sb .of.title { grid-template-columns: 128px minmax(0, 1fr); padding: var(--cw-space-3) var(--cw-space-2); border-bottom: 1px solid var(--cw-line); color: inherit; text-decoration: none; }
      .sb .of.title:hover { background: var(--cw-hover); }
      .sb .of.title > div { display: grid; gap: 3px; min-width: 0; }
      .sb .of.title .s b { color: var(--cw-fg); font-weight: 600; }
      .sb .of.title .still { position: relative; }
      .sb .of .long { position: absolute; right: 5px; bottom: 5px; padding: 1px 5px; border-radius: 4px; background: rgba(0, 0, 0, .72); color: #fff; font-size: var(--cw-text-xs); font-variant-numeric: tabular-nums; }
      .sb .facts { display: flex; flex-wrap: wrap; gap: 0 var(--cw-space-4); }
      .sb .waiting { color: var(--cw-accent); font-weight: 600; }
      .sb .group .cw-rows { margin-top: var(--cw-space-2); }
      .sb .more { position: relative; }
      .sb .more > summary { list-style: none; cursor: pointer; }
      .sb .more > summary::-webkit-details-marker { display: none; }
      .sb .more > div { position: absolute; right: 0; top: 100%; z-index: 5; display: grid; min-width: 220px; padding: 6px; background: var(--cw-surface); border: 1px solid var(--cw-line); border-radius: var(--cw-radius); box-shadow: var(--cw-shadow-lg); }
      .sb .more > div > * { display: block; text-align: left; padding: 9px 12px; border: 0; background: none; color: var(--cw-fg); font-size: var(--cw-text-sm); font-weight: 500; text-decoration: none; border-radius: var(--cw-radius-sm); cursor: pointer; }
      .sb .more > div > *:hover { background: var(--cw-hover); }
      .sb .more > div > .danger { color: var(--cw-danger); }
      /* ADDING ONE: what it says, its language, where it is kept. */
      .sb .adds { display: grid; gap: var(--cw-space-3); max-width: 640px; }
      .sb .ways { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: var(--cw-space-3); }
      .sb .way { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 2px var(--cw-space-3); align-items: center; text-align: left; padding: var(--cw-space-4); border: 1px solid var(--cw-line); border-radius: var(--cw-radius); background: var(--cw-surface); color: var(--cw-fg); text-decoration: none; cursor: pointer; }
      .sb .way:hover, .sb .way.over { border-color: var(--cw-accent); background: var(--cw-accent-soft); }
      .sb .way svg { grid-row: 1 / span 2; color: var(--cw-accent); }
      .sb .way b { font-weight: 600; }
      .sb .way span { color: var(--cw-muted); font-size: var(--cw-text-sm); }
      .sb .fields { display: flex; flex-wrap: wrap; gap: var(--cw-space-3); align-items: end; }
      .sb .fields label:not(.cw-seen) { display: grid; gap: 4px; font-size: var(--cw-text-sm); font-weight: 600; flex: 1 1 140px; min-width: 0; }
      .sb .fields input, .sb .fields select { font-weight: 400; width: 100%; box-sizing: border-box; min-height: 38px; }
      .sb .fields .addit { min-height: 38px; }
      /* THE EDITOR: the player beside the lines; on a phone above them, staying in view. */
      .sb .ed { display: grid; gap: var(--cw-space-4); }
      .sb .desk { display: grid; grid-template-columns: minmax(280px, 5fr) minmax(0, 7fr); gap: var(--cw-space-5); align-items: start; }
      .sb .play { position: sticky; top: var(--cw-space-3); display: grid; gap: var(--cw-space-3); z-index: 4; background: var(--cw-bg); }
      .sb .tools { display: flex; flex-wrap: wrap; gap: var(--cw-space-2); align-items: center; }
      .sb .tools .tool { display: inline-flex; align-items: center; gap: 6px; }
      .sb .tools .now { font-variant-numeric: tabular-nums; font-size: var(--cw-text-sm); color: var(--cw-muted); margin-left: auto; }
      .sb .lines { display: grid; }
      .sb .line { display: grid; grid-template-columns: 34px 104px minmax(0, 1fr) 34px; gap: var(--cw-space-2); padding: var(--cw-space-2); border-radius: var(--cw-radius); border: 1px solid transparent; }
      .sb .line.sel { border-color: var(--cw-accent); }
      .sb .line.on { background: var(--cw-accent-soft); }
      .sb .line .times { display: grid; gap: 4px; align-content: start; }
      .sb .line .times input { width: 100%; box-sizing: border-box; font-variant-numeric: tabular-nums; font-size: var(--cw-text-sm); padding: 5px 7px; }
      .sb .line input.bad { border-color: var(--cw-danger); color: var(--cw-danger); }
      .sb .line textarea { width: 100%; box-sizing: border-box; min-height: 62px; resize: vertical; line-height: 1.45; padding: 7px 9px; font-family: inherit; field-sizing: content; }
      .sb .line .beside { margin: 0 0 4px; color: var(--cw-muted); font-size: var(--cw-text-sm); white-space: pre-line; }
      .sb .line .act { padding: 7px; align-self: start; }
      .sb .line.plain { grid-template-columns: minmax(0, 1fr) 34px; padding-block: 3px; }
      .sb .line.plain textarea { min-height: 38px; }
      .sb .line.verse { margin-top: var(--cw-space-4); }
      .sb .press { flex: 1 1 100%; display: grid; gap: 2px; justify-items: start; text-align: left; padding: var(--cw-space-3) var(--cw-space-4); }
      .sb .press span { font-size: var(--cw-text-lg); font-weight: 500; white-space: pre-line; overflow-wrap: anywhere; }
      .sb textarea.raw { font-family: var(--cw-font-mono); font-size: var(--cw-text-sm); line-height: 1.6; min-height: 480px; padding: var(--cw-space-3); width: 100%; box-sizing: border-box; }
      @media (max-width: 760px) {
        .sb .of { grid-template-columns: 84px minmax(0, 1fr); }
        .sb .of.title { grid-template-columns: 104px minmax(0, 1fr); align-items: start; padding: var(--cw-space-3) 0; }
        .sb .of > .end { grid-column: 1 / -1; justify-self: start; }
        .sb .desk { grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-3); }
        .sb .play { top: 0; padding: var(--cw-space-2) 0; border-bottom: 1px solid var(--cw-line); }
        .sb .play video { max-height: 30vh; }
        .sb .line { grid-template-columns: 34px minmax(0, 1fr) 34px; padding: var(--cw-space-2) 0; }
        .sb .line .times { grid-column: 2; grid-template-columns: 1fr 1fr; }
        .sb .line .what { grid-column: 1 / -1; grid-row: 2; }
        .sb .line .x { grid-column: 3; grid-row: 1; }
        .sb .line.plain { grid-template-columns: minmax(0, 1fr) 34px; }
        .sb .line.plain .what { grid-column: 1; grid-row: 1; }
        .sb .line.plain .x { grid-column: 2; }
        .sb .line.plain textarea { min-height: 42px; }
        .sb .line textarea { min-height: 52px; font-size: 16px; }
        .sb .line .times input { font-size: 16px; }
      }
    }</style>
    <div class="sb"></div>`;
  const root = el.querySelector(".sb");
  const { h, icon, head, row: line } = theme;
  const where = await ctx.require("where");
  const actionsCap = await ctx.require("actions");
  let at = await where.of({ kind: "caption", app: "caption" });
  let unsaved = null; // the work not saved yet, read at each page's start
  const isUnsaved = (mode, ref, key) => unsaved?.slot === slot(mode, ref, key);
  const link = (page, ref) => `#/caption/${page}/${encodeURIComponent(ref)}`;
  const route = () => {
    const s = at.sub;
    // `for/<item>~<file>`: a media file inside an item (inline in a post). `c/<caption>~<item>`: made for THIS post of
    // the same media, not the one the caption was made on.
    const m = /^(for|n|e|c|t|m)\/(.+)$/.exec(s);
    if (m) {
      const [ref, key] = m[2].split("~").length > 1 && ["for", "n", "c", "t"].includes(m[1]) ? [m[2].slice(0, m[2].lastIndexOf("~")), m[2].slice(m[2].lastIndexOf("~") + 1)] : [m[2], null];
      return { page: m[1], ref: decodeURIComponent(ref), file: key };
    }
    if (at.space) return { page: "media", space: at.space.id };
    if (at.who === "discover") return { page: "media" };
    if (at.who === "person") return { page: "list", person: at.person };
    return { page: "list", via: at.saved || at.shared || at.following || at.friends };
  };
  const pageOf = it => items.pageOf(it.ref, it.kind);
  // Its captions COUNTED and offered, by what they are called: 2 captions, 1 transcript, 2 sets of lyrics.
  const howMany = (n, it) => (nameFor(it) === "Lyrics" ? (n === 1 ? "Lyrics" : `${n} sets of lyrics`) : plural(n, nameFor(it).replace(/s$/, "").toLowerCase()));
  const addOf = it => `Add ${nameFor(it) === "Transcript" ? "a " : ""}${nameFor(it).toLowerCase()}`;
  const nameFor = it => kinds.attachLabel("caption", it?.kind ?? "video");
  // An item this person may read, wherever it is; null: gone, or not theirs to read. Not answered yet: `not-yet`, for the
  // page to look again (`where.opening`), or a list to say so (`isLate`).
  const itemOf = async ref => items.get.strict(ref, { outside: await items.outsideOf(ref) });
  const isLate = e => ["not-yet", "transient"].includes(e?.kind);
  const fileOf = (it, key) => (key ? (it?.files ?? []).find(f => markdown.keyOf(f) === key) : (it?.files ?? []).find(f => ["video", "audio"].includes(kinds.mediaOf(f)?.domain))) ?? null;
  const download = (text, name, type) => ctx.save(name, new Blob([text], { type }));
  const saveAs = (parsed, name, kind) => (kind === "srt" ? download(subs.toSrt(parsed), `${name}.srt`, "application/x-subrip") : download(subs.write(parsed), `${name}.vtt`, "text/vtt"));
  const down = async (t, kind) => {
    const got = await subs.lines(t);
    if (!got) throw new Error("It did not load: try again.");
    await saveAs(got, t.name, kind);
  };
  // The ⋯ of one: closed by a click anywhere else, or on one of its entries.
  document.addEventListener("pointerdown", e => el.querySelectorAll(".more[open]").forEach(d => d.contains(e.target) || (d.open = false)));
  const more = entries => {
    const d = h("details", { className: "more" }, h("summary", { className: "cw-btn icon", title: "More", ariaLabel: "More" }, icon("more")), h("div", {}, ...entries.filter(Boolean)));
    d.addEventListener("click", e => e.target.closest(".more > div > *") && setTimeout(() => (d.open = false), 0));
    return d;
  };
  const entry = (textContent, run, danger = false) => h("button", { type: "button", className: danger ? "danger" : "", textContent, onclick: e => ctx.background("caption: an action", run(e)) });
  const erase = async (t, anchor, then) => {
    if (!(await theme.ask(anchor.closest(".more") ?? anchor, { text: `Delete ${t.name}? This cannot be undone.`, ok: "Delete" }))) return;
    await subs.remove(t.ref);
    then();
  };

  // ONE CAPTION in a list: its language, its name, who made it and where it is kept, what can be done with it.
  const row = (t, { it = null, onGone = () => draw() } = {}) => {
    const mine = t.by === me;
    const on = page => `${link(page, t.ref)}${it && t.here === false ? `~${encodeURIComponent(it.ref)}` : ""}`;
    const code = (t.lang || "").split("-")[0];
    return line({
      pic: h("span", { className: "lang", textContent: code || "?" }),
      name: t.name,
      sub: [
        t.lang && t.name !== subs.languageName(t.lang) ? `${subs.languageName(t.lang)} · ` : "",
        ...(mine ? ["Yours"] : ["By ", directory.nameEl(t.by)]),
        !mine && t.first ? ", who posted it" : "",
        t.here === false ? " · made on another post of it" : "",
        t.place && it?.board?.id !== t.place.id ? ` · kept in ${t.place.name ?? "a space"}` : "",
        ` · ${t.edited ? `edited ${theme.when(t.edited)}` : theme.when(t.at)}`,
        ["e", "c", "t"].some(mode => unsaved?.slot.startsWith(`${mode}|${t.ref}|`)) ? " · changes not saved yet" : "",
      ],
      end: [
        mine ? h("a", { className: "cw-btn", href: link("e", t.ref), textContent: "Edit" }) : me ? h("a", { className: "cw-btn", href: on("c"), textContent: "Make my version" }) : null,
        more([
          me ? h("a", { href: on("t"), textContent: "Translate it" }) : null,
          mine || !me ? null : actionsCap.save(t),
          entry("Download .vtt", () => down(t, "vtt")),
          entry("Download .srt", () => down(t, "srt")),
          mine ? h("a", { href: link("m", t.ref), textContent: "Move to another…" }) : null,
          mine || t.mayRemove ? entry("Delete", e => erase(t, e.target, onGone), true) : null,
        ]),
      ].filter(Boolean),
    });
  };
  // WHAT IT IS FOR: a still, its title, what there is of it.
  const still = it => {
    const f = fileOf(it);
    return h("span", { className: "still" }, f?.preview ? h("img", { src: f.preview, alt: "" }) : icon(it && kinds.domain(it.kind) === "audio" ? "audio" : "video"));
  };
  const of = (it, { sub = null, end = null, title = "h2" } = {}) =>
    h("div", { className: "of" }, still(it), h("div", {}, h(title, {}, it ? h("a", { className: "t", href: pageOf(it), textContent: it.title || "Untitled" }) : "What it was for is no longer here"), sub ? h("p", { className: "s" }, sub) : null), end ? h("span", { className: "end" }, end) : null);

  // ONE TITLE of a list: a row that opens its page (`…/for/<item>`), and its captions at a glance — how many and in which
  // languages, whose, when one last changed, who can see this person's.
  const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
  const seenBy = t => (t.open ? "everyone" : t.place ? `members of ${t.place.name ?? "its space"}` : "only you");
  function titled({ ref, it, late, tracks, all }) {
    const mine = all.filter(t => t.by === me);
    const theirs = all.length - mine.length;
    const names = [...new Set(all.map(t => subs.languageName(t.lang) || t.name))];
    const seen = [...new Set((mine.length ? mine : tracks).map(seenBy))];
    const last = Math.max(...all.map(t => t.edited || t.at));
    const length = fileOf(it)?.duration;
    const mark = still(it);
    if (length) mark.append(h("span", { className: "long", textContent: subs.time(Math.round(length)).replace(/^0|\.0+$/g, "") }));
    const facts = [
      theirs ? (mine.length ? `${mine.length} yours, ${theirs} by others` : `${theirs} by others`) : all.length > 1 ? "All yours" : "Yours",
      `Changed ${theme.when(last)}`,
      seen.join() === "only you" ? "Only you see them" : `${mine.length && theirs ? "Yours seen by" : "Seen by"} ${seen.join(" or ")}`,
    ];
    const waiting = all.some(t => ["e", "c", "t"].some(mode => unsaved?.slot.startsWith(`${mode}|${t.ref}|`))) || unsaved?.slot.startsWith(`n|${ref}|`);
    return h("a", { className: "of title", href: link("for", ref) }, mark, h("div", {},
      h("h2", { textContent: it ? it.title || "Untitled" : late ? "Its title has not arrived yet" : "What it was for is no longer here" }),
      h("p", { className: "s" }, h("b", { textContent: howMany(all.length, it) }), ` · ${names.slice(0, 4).join(", ")}${names.length > 4 ? ` and ${names.length - 4} more` : ""}`),
      h("p", { className: "s facts" }, ...facts.map(f => h("span", { textContent: f }))),
      waiting ? h("p", { className: "s waiting", textContent: "Changes not saved yet" }) : null));
  }

  // Each list is a VIEW (`ctx.view`: loading, empty, redrawn when what it read changes); its intro and the bar drawn once.
  let listView = null;
  async function list({ person = null, via = false }) {
    const host = h("div");
    listView = ctx.view(host, {
      read: async () => {
        const got = via ? await at.read(at.saved ? {} : { sort: bar.sort(), ...bar.options() }) : null;
        const ts = got ? ctx.stated(got.map(subs.shape), (at.saved ? got : bar.reorder(got)).state) : bar.reorder(await subs.mine({ sort: bar.sort(), ...bar.options(), ...(person ? { person } : {}) }));
        // BY WHAT THEY ARE FOR, in the order they came.
        const groups = new Map();
        for (const t of ts) (groups.get(t.in) ?? groups.set(t.in, []).get(t.in)).push(t);
        const out = await Promise.all([...groups].map(async ([ref, tracks]) => {
          let late = false;
          const it = await ctx.optional("caption: its video", itemOf(ref).catch(e => (isLate(e) ? ((late = true), null) : Promise.reject(e))), () => null);
          // (Everyone's on it, not only those listed here; one of theirs on another file of a post is not among them.)
          const on = it ? await subs.tracksFor(ref, undefined, { outside: await items.outsideOf(ref) }) : [];
          return { ref, it, late, tracks, all: [...on, ...tracks.filter(t => !on.some(x => x.ref === t.ref))] };
        }));
        return ctx.stated(out, out.some(g => g.late) ? { ...ts.state, s: "unknown", why: "what some are for not read yet" } : ts.state);
      },
      draw: groups =>
        // (Another person's, its video gone: there is no page of it to open, so it stands here itself.)
        h("div", {}, h("div", { className: "titles" }, ...groups.map(g =>
          g.it || g.late || g.tracks.every(t => t.by === me) ? titled(g) : h("section", { className: "group" }, of(null), h("div", { className: "cw-rows" }, ...g.tracks.map(t => row(t)))),
        )), at.saved ? null : bar.older("Older", groups.length)),
      looks: { empty: () => h("div", {}, theme.state(at.saved ? "Nothing saved yet." : person || via ? `No captions ${bar.span()}.` : `You made no captions ${bar.span()}. Open a video, a song or a podcast and add them there.`, { icon: "caption" }), at.saved ? null : bar.older("Older", 0)) },
    });
    return h("div", {}, head(at.title, { sub: person || via ? null : "Subtitles, lyrics and transcripts you made, by what they are for." }), at.saved ? null : bar.el(), host);
  }

  // A SPACE's videos and audio, or DISCOVER's, each with the languages it has.
  async function media(id) {
    const host = h("div");
    listView = ctx.view(host, {
      read: async () => {
        const vs = bar.reorder(await items.list(id ? { board: id } : { discover: true }, "new", MEDIA, bar.options()));
        const out = await Promise.all(vs.map(async it => ({ it, tracks: await subs.tracksFor(it.ref, undefined, { outside: await items.outsideOf(it.ref) }) })));
        return ctx.stated(out, vs.state);
      },
      draw: vs =>
        h("div", {}, ...vs.map(({ it, tracks }) =>
          h("section", { className: "group" }, of(it, {
            sub: tracks.length ? [...new Set(tracks.map(t => t.name))].join(", ") : `No ${nameFor(it).toLowerCase()} yet`,
            end: h("a", { className: "cw-btn", href: link("for", it.ref), textContent: tracks.length ? "Open" : addOf(it) }),
          }))), bar.older("Older", vs.length)),
      looks: { empty: id ? "No videos or audio in this space yet. Captions go with them." : "No public videos or audio yet." },
    });
    return h("div", {}, head(at.title, { sub: id ? "What is in this space, and the languages each has. Any member can add one." : "Public videos and audio, and the languages each has. Anyone can add one." }), ...(id ? [] : [bar.el()]), host);
  }

  // THE LANGUAGE, chosen from a list (the reader's own first), or any other by its code.
  function language(value = "") {
    const known = subs.languages();
    const own = [...new Set((navigator.languages ?? []).map(l => l.split("-")[0]))].map(code => known.find(l => l.code === code)).filter(Boolean);
    const opt = l => h("option", { value: l.code, textContent: l.name, selected: l.code === value });
    const odd = value && !known.some(l => l.code === value) ? [{ code: value, name: subs.languageName(value) || value }] : [];
    const sel = h("select", { name: "lang" }, h("option", { value: "", textContent: "Choose a language" }), ...odd.map(opt), ...own.map(l => h("option", { value: l.code, textContent: l.name, selected: l.code === value })), ...known.filter(l => !own.includes(l)).map(opt), h("option", { value: "other", textContent: "Another language…" }));
    let last = value;
    sel.onchange = async () => {
      if (sel.value !== "other") return void (last = sel.value);
      const code = ((await theme.ask(sel, { text: "Its language code, such as gsw or zh-Hant", value: "" })) || "").trim();
      const name = subs.languageName(code);
      if (name) sel.prepend(h("option", { value: code, textContent: name }));
      sel.value = name ? (last = code) : last;
    };
    return Object.assign(sel, { put: code => ((sel.value = code), (last = sel.value)) });
  }
  // WHERE IT IS KEPT: with the video (where this person may add there), their own, or a team's space.
  async function keeps(it) {
    const roles = await ctx.require("roles");
    const spaces = await space.mine();
    const teams = (await Promise.all(spaces.filter(x => x.kind === "server").map(async s => ((await (await roles.of(s))?.apps())?.includes("caption") ? s : null)))).filter(Boolean);
    const inside = !it.ref.startsWith("space:") || spaces.some(s => it.ref.startsWith(`space:${s.id}/`));
    const named = await Promise.all(teams.filter(s => !it.ref.startsWith(`space:${s.id}/`)).map(async s => ({ s, name: await space.shown(s) })));
    const sel = h("select", { name: "place" }, ...(inside ? [h("option", { value: "with", textContent: "Everyone who can open it" })] : []), h("option", { value: "own", textContent: it.private || (it.board && !it.pub) ? "Only you" : "Anyone, kept on your profile" }), ...named.map(({ s, name }) => h("option", { value: s.id, textContent: `Members of ${name}` })));
    return { sel, value: () => (sel.value === "with" ? {} : { place: sel.value === "own" ? null : spaces.find(s => s.id === sel.value) }) };
  }

  // ONE VIDEO's or AUDIO's captions, and adding one. Drawn as soon as IT is read; its captions are a view of their own under
  // it, which goes on as the rest answers. (12-30: this person's whole list was waited for first, and one not answered yet,
  // as on most pages just opened, stood as a failure in the page's place, with nothing looking again.)
  async function forItem(ref, key) {
    const it = await itemOf(ref);
    // THIS PERSON's on it, wherever each is kept and whichever file of a post it is for — its video here or gone.
    const own = async () => {
      if (!me || key) return [];
      const all = await subs.mine({ sort: "new", window: "all" }).catch(e => (isLate(e) ? ctx.stated([], { s: "unknown", why: "your own not read yet" }) : Promise.reject(e)));
      return ctx.stated(all.filter(t => t.in === ref), all.state);
    };
    const mine = it ? [] : await own();
    if (!it)
      return mine.length
        ? h("div", {}, theme.back("#/caption", "Your captions"), h("div", { className: "group" }, of(null, { title: "h1", sub: "Move them to another video or audio, or download them." })), h("div", { className: "cw-rows" }, ...mine.map(t => row(t))))
        : where.missing("That video or audio is not here any more.");
    const file = key ? fileOf(it, key) : undefined;
    if (key && !file) return theme.state("That file is not in this post any more.");
    const outside = await items.outsideOf(it.ref);
    const NAME = nameFor(it);
    const adding = h("h2", { textContent: addOf(it) });
    const host = h("div");
    listView = ctx.view(host, {
      read: async () => {
        const [on, mine] = await Promise.all([subs.tracksFor(it.ref, file, { outside }), own()]);
        return ctx.stated([...on, ...mine.filter(t => !on.some(x => x.ref === t.ref))], mine.state?.s === "unknown" ? mine.state : null);
      },
      draw: tracks => ((adding.textContent = "Add another language"), h("div", { className: "cw-rows" }, ...tracks.map(t => row(t, { it })))),
      hold: () => !!host.querySelector(".more[open]"),
      looks: { empty: () => ((adding.textContent = addOf(it)), theme.state(`No ${NAME.toLowerCase()} yet.`)) },
    });
    const said = h("p", { className: "said", role: "alert" });
    const lang = language();
    const kept = me ? await keeps(it) : null;
    // A FILE CHOSEN (or dropped): its language read from its name, asked for where that does not say.
    let chosen = null;
    const picked = h("form", { hidden: true, className: "adds" });
    const input = h("input", { type: "file", accept: ".vtt,.srt,.lrc,.txt,text/vtt,text/plain", hidden: true });
    const what = h("p", { className: "s" });
    const take = async f => {
      if (!f) return;
      said.textContent = "";
      const text = await f.text();
      const n = subs.parse(text, { duration: fileOf(it, key)?.duration });
      if (!n.cues.length) return void (said.textContent = `${f.name} has no lines in it. Choose a .vtt, .srt or .lrc file.`);
      chosen = f;
      what.textContent = `${f.name}: ${n.cues.length} ${n.cues.length === 1 ? "line" : "lines"}${!n.untimed ? "" : subs.heard(it, file) ? ", with no times. They are shown as plain text: you can set the times after, as it plays." : ", with no times. They are spread evenly: set them in the editor after."}`;
      lang.put(subs.languageOf(f.name));
      picked.hidden = false;
    };
    input.onchange = () => ctx.background("caption: a file", take(input.files[0]));
    const drop = h("button", { type: "button", className: "way", onclick: () => input.click() }, icon("upload"), h("b", { textContent: "Upload a file" }), h("span", { textContent: ".vtt, .srt or .lrc" }));
    for (const ev of ["dragover", "dragleave", "drop"]) drop.addEventListener(ev, e => (e.preventDefault(), drop.classList.toggle("over", ev === "dragover"), ev === "drop" && ctx.background("caption: a file", take(e.dataTransfer.files[0]))));
    if (me) {
      picked.append(what, h("div", { className: "fields" }, h("label", {}, "Language", lang)), h("div", { className: "fields" }, theme.seen(kept.sel), h("button", { className: "cw-btn primary addit", textContent: "Add" })));
      const add = theme.action(picked.querySelector("button"), async () => {
        await subs.add(it.ref, chosen, { lang: lang.value, ...(file ? { file } : {}), ...kept.value() });
        await draw();
      }, { busy: "Adding…", done: "Added ✓" });
      picked.onsubmit = e => {
        e.preventDefault();
        said.textContent = lang.value ? "" : "Choose its language, so people can find it.";
        if (lang.value) add().catch(err => (said.textContent = ctx.say(err)));
      };
    }
    const newHref = `${link("n", it.ref)}${key ? `~${key}` : ""}`;
    return h("div", {},
      theme.back(pageOf(it), "Back"),
      h("div", { className: "group" }, of(it, { title: "h1", sub: file ? `${NAME} for ${file.name}` : NAME })),
      host,
      me
        ? h("section", { className: "adds", style: "margin-top:var(--cw-space-5)" }, adding,
            h("div", { className: "ways" }, drop, h("a", { className: "way", href: newHref }, icon("edit"), h("b", { textContent: isUnsaved("n", it.ref, key) ? "Go on writing" : "Write them here" }), h("span", { textContent: isUnsaved("n", it.ref, key) ? "What you wrote is not saved yet" : "Type or paste while it plays" }))),
            input, said, picked)
        : null,
    );
  }

  // MOVE one to another video or audio of yours (the one it was for was replaced, or is gone).
  async function move(ref) {
    const t = await subs.one(ref);
    if (!t || t.by !== me) return theme.state("Only its author moves a caption.");
    const said = h("p", { className: "said", role: "alert" });
    const vs = (await items.feed.strict({ yours: true }, { kinds: MEDIA, sort: "new", window: "all" })).filter(v => v.ref !== t.in);
    return h("div", {}, theme.back("#/caption", "Your captions"), head(`Move ${t.name}`, { sub: "Choose the video or audio it goes with. Its lines and times stay the same." }), said,
      vs.length
        ? h("div", {}, ...vs.map(v => {
            const b = h("button", { type: "button", className: "cw-btn", textContent: "Move here" });
            const run = theme.action(b, async () => (await subs.moveTo(ref, v.ref), (location.hash = link("for", v.ref))), { busy: "Moving…", done: "Moved ✓" });
            b.onclick = () => run().catch(e => (said.textContent = ctx.say(e)));
            return h("section", { className: "group" }, of(v, { sub: theme.when(v.at), end: b }));
          }))
        : theme.state("You have no other video or audio."));
  }

  // THE EDITOR. `mode`: e (one of yours), n (new, for an item), c (your version of another's), t (a translation of one).
  async function editor(mode, ref, key = null) {
    const from = mode === "n" ? null : await subs.one(ref, { outside: await items.outsideOf(ref) });
    if (mode !== "n" && !from) return where.missing("That caption is not here any more.");
    if (!me) return theme.state("Log in to write captions.");
    if (mode === "e" && from.by !== me) return theme.state("Only its author edits a caption.", { act: h("a", { className: "cw-btn", href: link("c", ref), textContent: "Make my version" }) });
    const it = await itemOf(from ? (mode !== "e" && key ? decodeURIComponent(key) : from.in) : ref);
    if (!it && mode !== "e") return where.missing("That video or audio is not here any more.");
    const others = it ? await subs.tracksFor(it.ref, undefined, { outside: await items.outsideOf(it.ref) }) : [];
    // (The file it is for: the one named, else the item's own; in a post, the one whose captions hold this one.)
    let file = it ? fileOf(it, mode === "n" ? key : null) : null;
    if (it && from && !["video", "audio"].includes(kinds.domain(it.kind)))
      for (const f of it.files ?? []) if (["video", "audio"].includes(kinds.mediaOf(f)?.domain) && (await subs.tracksFor(it.ref, f)).some(t => t.ref === from.ref)) file = f;
    const was = from ? await subs.lines(from) : null;
    if (from && !was) return theme.state("Its lines did not load.", { failed: true, act: h("button", { type: "button", className: "cw-btn", textContent: "Try again", onclick: () => draw() }) });
    const mySlot = slot(mode, ref, key);
    const left = isUnsaved(mode, ref, key) ? unsaved : null;
    let headOf = left?.head ?? was?.head ?? "";
    // HEARD, not seen: a song's or a talk's words may have no times, and are then plain lines here too.
    const audio = subs.heard(it, file);
    const read = was ? subs.asHeard(was, audio) : null;
    let untimed = !!(left ? left.untimed : read?.untimed);
    let timing = null; // the times being set as it plays
    let cues = left?.cues ?? (read?.cues ?? []).map(c => ({ ...c, text: mode === "t" ? "" : c.text }));
    let beside = mode === "t" ? read.cues : null;
    let sel = 0;
    let raw = null; // the text, while it is edited as one
    const said = h("p", { className: "said", role: "alert" });
    const state = h("span", { className: "s", role: "status", textContent: left ? "Not saved" : "" });
    // (Kept a moment after the last change, and at once when a field is left.)
    let owed = null;
    const keep = () => {
      if (!owed) return;
      clearTimeout(owed);
      owed = null;
      ctx.background("caption: unsaved work", subs.keepDraft({ slot: mySlot, head: headOf, cues, untimed, lang: lang.value, label: label.value }));
    };
    const touched = () => {
      clearTimeout(owed);
      owed = setTimeout(keep, 1000);
      state.textContent = "Not saved";
      said.textContent = "";
      v?.show(cues);
    };
    const settled = async () => {
      clearTimeout(owed);
      owed = null;
      state.textContent = "";
      if (left || (await subs.draft())?.slot === mySlot) await subs.keepDraft(null);
    };

    // THE PLAYER, saying these lines as they are typed.
    const mv = file ? await ctx.require("media-view") : null;
    const v = mv?.create({ file, item: it.ref, itemKind: it.kind, outside: await items.outsideOf(it.ref) }) ?? null;
    v?.show(cues);
    const m = v?.media ?? null;
    const T = () => Math.round((m?.currentTime ?? 0) * 1000) / 1000;
    const clockNow = h("span", { className: "now", textContent: subs.time(0) });

    const lines = h("div", { className: "lines" });
    let rows = [];
    const select = i => {
      sel = i;
      rows.forEach((r, k) => r.classList.toggle("sel", k === i));
    };
    // The words of the one beside that are said during a line.
    const besideOf = (c, i) => untimed ? (beside?.[i]?.text ?? "") : (beside ?? []).filter(b => b.start < c.end && b.end > c.start && Math.min(b.end, c.end) - Math.max(b.start, c.start) > 0.3 * Math.min(b.end - b.start, c.end - c.start)).map(b => b.text).join("\n");
    const lineOf = (c, i) => {
      const r = h("div", { className: `line${untimed ? " plain" : ""}${c.gap ? " verse" : ""}` });
      const timeBox = which => {
        const box = h("input", { value: subs.time(c[which]), ariaLabel: `Line ${i + 1} ${which === "start" ? "starts" : "ends"}`, inputMode: "decimal", autocomplete: "off" });
        box.onchange = () => {
          const s = subs.seconds(box.value);
          if (s == null) return void box.classList.add("bad");
          c[which] = s;
          box.value = subs.time(s);
          check();
          touched();
        };
        r[which] = box;
        return box;
      };
      const words = h("textarea", { value: c.text, rows: 2, ariaLabel: `Line ${i + 1}`, placeholder: beside ? "Your translation" : nameFor(it) === "Lyrics" ? "What is sung" : "What is said" });
      words.oninput = () => ((c.text = words.value), touched());
      // (Never `false` back: that stops the key, so nothing could be typed.)
      words.onkeydown = e => {
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) e.preventDefault(), insert();
      };
      r.words = words;
      const under = besideOf(c, i);
      r.append(...[
        untimed ? null : h("button", { type: "button", className: "cw-btn icon act", title: "Play from this line", ariaLabel: `Play from line ${i + 1}`, disabled: !m, onclick: () => (select(i), (m.currentTime = c.start), ctx.background("caption: play", m.play())) }, icon("play")),
        untimed ? null : h("div", { className: "times" }, timeBox("start"), timeBox("end")),
        h("div", { className: "what" }, under ? h("p", { className: "beside", textContent: under }) : null, words),
        h("button", { type: "button", className: "cw-btn icon act x", title: "Remove this line", ariaLabel: `Remove line ${i + 1}`, onclick: () => (c.gap && cues[i + 1] && (cues[i + 1].gap = true), cues.splice(i, 1), (sel = Math.min(sel, cues.length - 1)), drawLines(), touched()) }, icon("close")),
      ].filter(Boolean));
      r.addEventListener("focusin", () => {
        select(i);
        if (!untimed && m?.paused && Number.isFinite(m.duration)) m.currentTime = c.start + 0.01;
      });
      return r;
    };
    // WHAT IS WRONG with the times: the first line that ends before it starts.
    const check = () => {
      let bad = -1;
      if (untimed) return bad;
      cues.forEach((c, i) => {
        const wrong = !(c.end > c.start);
        rows[i]?.end.classList.toggle("bad", wrong);
        if (wrong && bad < 0) bad = i;
      });
      return bad;
    };
    const drawLines = () => {
      rows = cues.map(lineOf);
      drawTools();
      lines.replaceChildren(...(rows.length ? rows : [theme.state(`No lines yet. Play it, and press Add a line where someone ${nameFor(it) === "Lyrics" ? "sings" : "speaks"}. Or paste a whole text with ⋯, Edit as text.`)]));
      select(sel);
      check();
    };
    // A NEW LINE where the player is (nothing playing: after the last one), up to the next line at most.
    const insert = () => {
      if (untimed) {
        cues.splice((sel = Math.min(sel + 1, cues.length)), 0, { start: 0, end: 0, text: "", settings: "" });
        drawLines();
        touched();
        return rows[sel].words.focus();
      }
      const t = m ? T() : (cues.at(-1)?.end ?? 0);
      const start = !m || cues.some(c => c.start <= t && t < c.end) ? (cues.find(c => c.start <= t && t < c.end)?.end ?? t) : t;
      const next = cues.find(c => c.start > start)?.start ?? Infinity;
      const c = { start, end: Math.min(start + 3, next), text: "", settings: "" };
      cues.push(c);
      cues.sort((a, b) => a.start - b.start);
      sel = cues.indexOf(c);
      drawLines();
      touched();
      rows[sel].words.focus();
    };
    const stamp = which => {
      const c = cues[sel];
      if (!c) return;
      c[which] = T();
      if (which === "start" && c.end <= c.start) c.end = c.start + 2;
      rows[sel][which].value = subs.time(c[which]);
      rows[sel].end.value = subs.time(c.end);
      // (Its end set: on to the next line, as someone timing a text goes.)
      if (which === "end" && cues[sel + 1]) select(sel + 1), rows[sel].scrollIntoView({ block: "nearest" });
      check();
      touched();
    };
    const tool = (textContent, run, title, name = null) => h("button", { type: "button", className: "cw-btn tool", title, onclick: run }, name ? icon(name) : null, textContent);
    const tools = h("div", { className: "tools" });
    const drawTools = () => ((lines.inert = !!timing), tools.replaceChildren(...(timing ? timingTools() : untimed ? [tool("Add a line", insert, "After the chosen one (Ctrl+Enter)", "plus"), m ? tool("Set the times as it plays", startTiming, "Play it, and press once as each line starts", "play") : null] : [tool("Add a line", insert, "Where the player is (Ctrl+Enter)", "plus"), m ? tool("Starts now", () => stamp("start"), "The chosen line starts where the player is") : null, m ? tool("Ends now", () => stamp("end"), "The chosen line ends where the player is") : null, m ? clockNow : null]).filter(Boolean)));
    // THE TIMES SET AS IT PLAYS: from the top, one press as each line starts (the button keeps the keyboard: Space is a
    // press). Nothing changes until the last line; stopped before, the lines stay without times.
    const press = h("button", { type: "button", className: "cw-btn primary press", onclick: () => mark() });
    const timingTools = () => {
      const n = timing.length;
      press.replaceChildren(h("b", { textContent: `Line ${n + 1} of ${cues.length} starts now` }), h("span", { textContent: cues[n].text }));
      return [press, n ? tool("Back one line", unmark, "Hear the last one again", "back") : null, tool("Stop", () => stopTiming(), "Leave the lines without times"), clockNow];
    };
    const follow = () => {
      drawTools();
      select(timing.length);
      rows[sel]?.scrollIntoView({ block: "nearest" });
      press.focus({ preventScroll: true });
    };
    const startTiming = () => {
      cues = cues.filter(c => c.text.trim());
      if (!cues.length) return void (said.textContent = "Write or paste its lines first.");
      timing = [];
      drawLines();
      m.currentTime = 0;
      ctx.background("caption: play", m.play());
      follow();
    };
    const stopTiming = () => ((timing = null), m.pause(), drawLines());
    const unmark = () => {
      m.currentTime = Math.max(0, timing.pop() - 2);
      ctx.background("caption: play", m.play());
      follow();
    };
    const mark = () => {
      timing.push(T());
      if (timing.length < cues.length) return follow();
      // (A line lasts until the next; before a new verse, no longer than it takes to sing: the music between shows none.)
      const starts = timing;
      cues.forEach((c, i) => {
        const next = starts[i + 1] ?? (Number.isFinite(m.duration) ? m.duration : Infinity);
        c.start = starts[i];
        c.end = Math.max(c.start + 0.1, i + 1 < cues.length && !cues[i + 1].gap ? next : Math.min(next, c.start + 6));
        delete c.gap;
      });
      timing = null;
      untimed = false;
      sel = 0;
      drawLines();
      touched();
      state.textContent = "All lines have their times. Not saved";
    };
    let onNow = "";
    const lightNow = () => {
      clockNow.textContent = subs.time(m.currentTime);
      if (untimed) return;
      const on = cues.flatMap((c, i) => (c.start <= m.currentTime && m.currentTime < c.end ? [i] : [])).join();
      if (on === onNow) return;
      onNow = on;
      rows.forEach((r, i) => r.classList.toggle("on", on.split(",").includes(String(i))));
      if (!m.paused && on && !lines.contains(document.activeElement)) rows[Number(on.split(",")[0])]?.scrollIntoView({ block: "center", behavior: "smooth" });
    };
    if (m) for (const ev of ["timeupdate", "seeked"]) m.addEventListener(ev, lightNow);

    // AS TEXT: the whole of it, WebVTT (or SRT, LRC, plain lines pasted), read back into lines.
    const place = h("div", {}, lines);
    const plainText = () => cues.map((c, i) => `${c.gap && i ? "\n" : ""}${c.text}`).join("\n");
    const asText = () => {
      if (timing) stopTiming();
      if (raw) {
        const p = subs.parse(raw.value, { duration: file?.duration ?? m?.duration });
        if (raw.value.replace(/^WEBVTT\s*/, "").trim() && !p.cues.length) return void (said.textContent = "No lines were found in that text.");
        if (raw.value !== raw.was) (cues = p.cues), (headOf = p.head), (untimed = audio && !!p.untimed), (sel = 0), touched();
        raw = null;
        tools.hidden = false;
        drawLines();
        return place.replaceChildren(lines);
      }
      const text = !cues.length ? "" : untimed ? plainText() : subs.write({ head: headOf, cues });
      raw = Object.assign(h("textarea", { className: "raw", value: text, ariaLabel: "The captions as text", placeholder: "Paste WebVTT, SRT, LRC, or plain lines: one for each line said" }), { was: text });
      tools.hidden = true;
      place.replaceChildren(raw, h("div", { className: "tools", style: "margin-top:var(--cw-space-2)" }, tool("Back to lines", asText, "")));
      raw.focus();
    };
    const shift = async e => {
      const s = Number(String((await theme.ask(e.target.closest(".more"), { text: "Move every line by how many seconds? Use a minus sign to make them earlier.", value: "0.5" })) ?? "").replace(",", "."));
      if (!s || !Number.isFinite(s)) return;
      for (const c of cues) (c.start = Math.max(0, c.start + s)), (c.end = Math.max(0, c.end + s));
      drawLines();
      touched();
    };

    // WHAT IT IS: its language, its name where the language does not say enough, and (a new one) where it is kept.
    const lang = language(left ? left.lang : mode === "e" || mode === "c" ? from.lang : "");
    const label = h("input", { value: left ? left.label : mode === "e" && from.name !== subs.languageName(from.lang) ? from.name : "", placeholder: `Optional, such as “${nameFor(it) === "Captions" ? "With sound effects" : nameFor(it) === "Lyrics" ? "Live version" : "Shortened"}”`, maxLength: 60, autocomplete: "off" });
    lang.addEventListener("change", touched);
    label.oninput = touched;
    const kept = mode === "e" ? null : await keeps(it);
    const compare = others.filter(t => t.ref !== (mode === "e" ? ref : null));
    const besideSel = compare.length ? h("select", {}, h("option", { value: "", textContent: "Nothing" }), ...compare.map(t => h("option", { value: t.ref, textContent: t.name, selected: mode === "t" && t.ref === ref }))) : null;
    if (besideSel) besideSel.onchange = async () => {
      const t = compare.find(x => x.ref === besideSel.value);
      const got = t && (await subs.lines(t));
      beside = got ? subs.asHeard(got, audio).cues : null;
      drawLines();
    };
    // (The times taken off again: a pause becomes a new verse.)
    const noTimes = async () => {
      cues.forEach((c, i) => i && c.start - cues[i - 1].end >= 3 && (c.gap = true));
      untimed = true;
      drawLines();
      touched();
    };
    const save = h("button", { type: "button", className: "cw-btn primary", textContent: "Save" });
    const run = theme.action(save, async () => {
      if (timing) stopTiming();
      if (raw) asText();
      if (raw) throw new Error("No lines were found in that text.");
      const bad = check();
      if (bad >= 0) {
        select(bad);
        rows[bad].scrollIntoView({ block: "center" });
        throw new Error(`Line ${bad + 1} ends before it starts.`);
      }
      if (rows.some(r => r.querySelector(".times .bad"))) throw new Error("One of the times is not a time. Write it as 01:02.500.");
      if (!cues.some(c => c.text.trim())) throw new Error("There is nothing in it yet.");
      if (!lang.value) throw new Error("Choose its language, so people can find it.");
      const text = subs.write(untimed ? { head: headOf, ...evenly() } : { head: headOf, cues: [...cues].sort((a, b) => a.start - b.start) });
      if (mode === "e") {
        const now = await subs.update(ref, { lang: lang.value, label: label.value.trim(), text });
        await settled();
        if (now !== ref) location.hash = link("e", now);
      } else {
        await subs.add(it.ref, text, { lang: lang.value, label: label.value.trim(), ...(file && !["video", "audio"].includes(kinds.domain(it.kind)) ? { file } : {}), ...kept.value() });
        await settled();
        location.hash = back;
      }
    }, { busy: "Saving…", done: "Saved ✓" });
    save.onclick = () => ((said.textContent = ""), run().catch(e => (said.textContent = ctx.say(e))));

    const back = it ? `${link("for", it.ref)}${file && !["video", "audio"].includes(kinds.domain(it.kind)) ? `~${markdown.keyOf(file)}` : ""}` : "#/caption";
        const name = () => label.value.trim() || subs.languageName(lang.value) || "captions";
    // (Kept with no times, spread evenly all the same: an older version reads them so.)
    const evenly = () => {
      const kept = cues.filter(c => c.text.trim());
      const each = (file?.duration || kept.length * 3) / Math.max(1, kept.length);
      return { cues: kept.map((c, i) => ({ ...c, start: i * each, end: (i + 1) * each })), untimed: true };
    };
    const now = () => ({ head: headOf, ...(untimed ? evenly() : { cues }) });
    drawLines();
    // (Loaded once it stands on the page, nothing played.)
    if (v) requestAnimationFrame(() => ctx.background("caption: its video", v.play()));
    const page = h("div", { className: "ed" },
      theme.back(back, it?.title || "Your captions"),
      head({ e: `Edit ${nameFor(it).toLowerCase()}`, n: `Write ${nameFor(it).toLowerCase()}`, c: `Your version of ${from?.name}`, t: `Translate ${from?.name}` }[mode], {
        acts: [state, kept ? theme.seen(kept.sel) : null, save, more([entry("Edit as text", async () => raw || asText()), entry("Shift every line…", async e => untimed || (await shift(e))), audio ? entry("Take the times off", async () => untimed || raw || timing || (await noTimes())) : null, entry("Download .vtt", async () => saveAs(now(), name(), "vtt")), entry("Download .srt", async () => saveAs(now(), name(), "srt")), entry("Undo everything not saved", async () => (await settled(), await draw())), mode === "e" ? entry("Delete", e => erase(from, e.target, () => ctx.background("caption: deleted", settled().then(() => (location.hash = back)))), true) : null])],
      }),
      said,
      h("div", { className: "fields" }, h("label", {}, "Language", lang), h("label", {}, "Name", label), besideSel ? h("label", {}, "Show beside it", besideSel) : null),
      h("div", { className: "desk" }, h("div", { className: "play" }, v?.el ?? theme.state("What it was for is no longer here. You can still edit its lines."), tools), place),
    );
    page.addEventListener("focusout", keep);
    return page;
  }

  let drawn = "";
  async function draw() {
    listView?.stop();
    listView = null;
    at = await where.of({ kind: "caption", app: "caption" });
    unsaved = me ? await subs.draft() : null;
    const w = route();
    drawn = where.key();
    // THE TABS (`where`'s, in every app's order): Your captions · Discover.
    at.tabs([], { yoursOn: w.page === "list" && !w.via && !w.person });
    root.replaceChildren(theme.loading({ media: "Reading what is in this space…", list: "Reading the captions…" }[w.page] ?? "Opening the captions…"));
    // (One video's, one caption's: opened by its address, `where.opening` — still looking until every place answered.)
    const one = { for: () => forItem(w.ref, w.file), m: () => move(w.ref) }[w.page] ?? (() => editor(w.page, w.ref, w.file));
    const body = await ({ media: () => media(w.space), list: () => list(w) }[w.page] ?? (() => where.opening(one)))().catch(e => theme.state(ctx.say(e), { failed: true, act: h("button", { type: "button", className: "cw-btn", textContent: "Try again", onclick: () => draw() }) }));
    if (drawn === where.key()) root.replaceChildren(body);
  }
  await draw();
  where.onMove(el, () => where.key() !== drawn && draw());
}
