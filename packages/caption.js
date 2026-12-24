// CAPTION, a page (the Caption app): the lens on captions — subtitles, lyrics, transcripts (`caption-store`) — YOURS (`#/caption`: every
// track you made, on any video), a SPACE's (`#/s/<space>/subtitles`: a group working on its videos' subtitles — every
// track on them, by any member, and each of its videos to add one to), a media item's (`#/caption/for/<ref>`: its tracks, by anyone, and one added — a
// file or pasted text), and one track EDITED (`#/caption/e/<ref>`: its label, language and cues as WebVTT; exported
// as WebVTT or SRT: the data is portable). UI only.
export async function mount(ctx, el) {
  const [subs, items, directory, theme, space, cards] = await Promise.all(["caption-store", "items", "directory", "theme", "space", "cards"].map(n => ctx.require(n)));
  // The FEED BAR (every content app's): which tracks, over which window, in which order.
  const bar = (await ctx.require("feed-bar")).create({ onChange: () => draw() });
  const me = await space.me();
  el.innerHTML = `
    <style>@layer apps {
      .sb { display: grid; gap: var(--cw-space-3); padding: var(--cw-space-3) var(--cw-gutter); }
      .sb h2 { margin: var(--cw-space-3) 0 0; }
      .sb .lang { font-size: var(--cw-text-sm); font-weight: 700; text-transform: uppercase; }
      .sb .s { color: var(--cw-muted); font-size: var(--cw-text-sm); margin: 0; }
      .sb .on { display: flex; align-items: center; gap: var(--cw-space-3); flex-wrap: wrap; }
      .sb .on a:first-child { flex: 1; min-width: 0; color: inherit; font-weight: 600; text-decoration: none; }
      .sb form, .sb .ed { display: grid; gap: var(--cw-space-3); max-width: 760px; }
      .sb form { border-top: 1px solid var(--cw-line); padding-top: var(--cw-space-4); margin-top: var(--cw-space-4); }
      .sb textarea { font-family: var(--cw-font-mono); font-size: 13px; line-height: 1.6; min-height: 420px; padding: var(--cw-space-3); }
      .sb .row { display: flex; gap: var(--cw-space-2); flex-wrap: wrap; align-items: center; }
      .sb .row input[name=label], .sb .row .grow { flex: 1; min-width: 10em; }
      .sb .said { color: var(--cw-danger); margin: 0; }
      @media (max-width: 640px) { .sb .cw-row > .end { grid-column: 2; justify-self: start; margin-left: -8px; } }
    }</style>
    <div class="sb"></div>`;
  const root = el.querySelector(".sb");
  const { h, icon, head, row: line } = theme;
  // WHERE (`where`: yours, a space's, a person's — their tracks —, Discover — public videos and audio, each with
  // its tracks), read at each draw.
  const where = await ctx.require("where");
  const actionsCap = await ctx.require("actions");
  let at = await where.of({ kind: "caption", app: "caption" });
  const sp = () => at.space?.id ?? null;
  const route = () => {
    const s = at.sub;
    if (sp() && !s) return { space: sp() };
    if (at.who === "discover" && !s) return { discover: true };
    if (at.who === "person") return { person: at.person };
    if (at.saved) return { saved: true };
    // `for/<item>~<file key>`: a media file inside an item (inline in a post).
    if (s.startsWith("for/")) {
      const [item, key] = s.slice(4).split("~");
      return { for: decodeURIComponent(item), file: key ?? null };
    }
    if (s.startsWith("e/")) return { edit: decodeURIComponent(s.slice(2)) };
    return { mine: true };
  };
  // Where an item is shown: the one link (`items.pageOf`) — a video or a track where it plays, a post on its board.
  const itemsCap0 = await ctx.require("items");
  const watchHref = (ref, kind = null) => itemsCap0.pageOf(ref, kind ?? "video");
  const postHref = ref => itemsCap0.pageOf(ref, "post");
  const download = (text, name, type) => {
    const a = h("a", { href: URL.createObjectURL(new Blob([text], { type })), download: name });
    document.body.append(a);
    a.click();
    a.remove();
  };
  const itemOf = async ref => await items.get(ref);
  const title = async ref => (await itemOf(ref))?.title ?? "an item";
  // A TRACK: its look is the kind's (`cards`); the item it is for, and its tools, given.
  const row = async t => {
    const it = await itemOf(t.in);
    const tool = (textContent, title, onclick) => h("button", { type: "button", className: "cw-flat", textContent, title, onclick });
    return line({
      pic: h("span", { className: "lang", textContent: (t.lang || "–").slice(0, 3) }),
      name: t.label || t.lang || "Subtitles",
      sub: [h("a", { href: watchHref(t.in, it?.kind), textContent: it?.title ?? "an item" }), ...(t.by === me ? [] : [" · by ", directory.nameEl(t.by)]), t.place ? ` · in ${t.place.name ?? "a space"}` : ""],
      end: [
        t.by === me ? h("a", { className: "cw-btn", href: `#/caption/e/${encodeURIComponent(t.ref)}`, textContent: "Edit" }) : actionsCap.save(t),
        tool(".vtt", "Download as WebVTT", async () => download(await subs.text(t), `${t.label || "subtitles"}.vtt`, "text/vtt")),
        tool(".srt", "Download as SRT", async () => download(subs.toSrt(await subs.text(t)), `${t.label || "subtitles"}.srt`, "application/x-subrip")),
      ],
    });
  };

  // Each list is a VIEW (`ctx.view`: loading, empty, redrawn when what it read changes); its intro and the bar drawn once.
  let listView = null;
  async function mine(by = null, saved = false) {
    const host = h("div");
    listView = ctx.view(host, {
      // SAVED: `where`'s (the tracks you saved).
      read: async () => (saved ? (await at.read()).map(subs.shape) : bar.reorder(await subs.mine({ sort: bar.sort(), ...bar.options(), ...(by ? { person: by } : {}) }))),
      draw: async list => h("div", {}, h("div", { className: "cw-rows" }, ...(await Promise.all(list.map(row)))), bar.older("Older", list.length)),
      looks: { empty: () => h("div", {}, theme.state(`None ${bar.span()}.`), bar.older("Older", 0)) },
    });
    return h("div", {}, head(at.title, { sub: by ? "Their subtitle, lyrics and transcript tracks." : "Subtitles, lyrics and transcripts. Add one from a video's or a track's page." }), saved ? null : bar.el(), host);
  }

  // A SPACE's subtitle work — or DISCOVER's (the public network's): its videos and audio, each with its tracks (any
  // reader's) and a way to add one.
  async function inSpace(id) {
    const kindsCap = await ctx.require("kinds");
    const media = [...kindsCap.inDomain("video"), ...kindsCap.inDomain("audio")];
    const host = h("div");
    listView = ctx.view(host, {
      read: async () => {
        const videos = await items.list(id ? { board: id } : { discover: true }, "new", media, id ? {} : bar.options());
        return Promise.all(videos.map(async v => ({ v, tracks: await subs.of(v.ref) })));
      },
      draw: async list =>
        h(
          "div",
          {},
          ...(await Promise.all(
            list.map(async ({ v, tracks }) => h("section", {}, h("h2", { className: "on" }, h("a", { href: watchHref(v.ref, v.kind), textContent: v.title }), h("a", { className: "cw-btn", href: `#/caption/for/${encodeURIComponent(v.ref)}` }, icon("plus"), "Add a track")), tracks.length ? h("div", { className: "cw-rows" }, ...(await Promise.all(tracks.map(row)))) : h("p", { className: "s", textContent: "No subtitles yet." }))),
          )),
        ),
      looks: { empty: id ? "No videos or audio in this space yet: subtitles, lyrics and transcripts go with them." : "No public videos or audio yet." },
    });
    return h("div", {}, head(at.title, { sub: id ? "This space's videos and their subtitles. Any member adds a track or a translation, and edits their own." : "Public videos and audio with their subtitles, lyrics and transcripts. Anyone adds a track or a translation." }), ...(id ? [] : [bar.el()]), host);
  }

  async function forItem(ref, fileKey = null) {
    // A FILE inside the item: its own tracks (by its video id), made for it.
    const itemNow = fileKey ? await itemOf(ref) : null;
    const markdownCap = fileKey ? await ctx.require("markdown") : null;
    const file = fileKey ? (itemNow?.files ?? []).find(f => markdownCap.keyOf(f) === fileKey) ?? null : null;
    if (fileKey && !file) return theme.state("That file is not in this item (any more).");
    const list = file ? await subs.ofFile(ref, file) : await subs.of(ref);
    // The places a track can be kept: with the video (where this person may add), their own, their spaces with Subtitles.
    const roles = await ctx.require("roles");
    const mine = await space.mine();
    const teams = [];
    for (const s of mine.filter(x => x.kind === "server")) if ((await (await roles.of(s))?.apps())?.includes("caption")) teams.push(s);
    const withVideo = ref.startsWith("space:") ? mine.some(s => ref.startsWith(`space:${s.id}/`)) : true;
    const placeSel = h(
      "select",
      { name: "place" },
      ...(withVideo ? [h("option", { value: "with", textContent: "with the video" })] : []),
      h("option", { value: "own", textContent: "as your own" }),
      ...teams.filter(s => !ref.startsWith(`space:${s.id}/`)).map(s => h("option", { value: s.id, textContent: `in ${space.shown(s)}` })),
    );
    const said = h("p", { className: "said", hidden: true });
    const f = h(
      "form",
      {},
      h("h3", { textContent: "Add a track" }),
      h("input", { type: "file", name: "file", accept: ".vtt,.srt,text/vtt" }),
      h("textarea", { name: "text", rows: 6, placeholder: "…or paste WebVTT or SRT here", style: "min-height:120px" }),
      h("div", { className: "row" }, h("input", { name: "label", placeholder: "Label (e.g. English)" }), h("input", { name: "lang", placeholder: "Language (en)", style: "width:9em" })),
      // WHERE it is kept (like a Drive file): with the video, your own, or a team's space — found by the video's id.
      h("div", { className: "row" }, h("span", { className: "s", textContent: "Keep it " }), placeSel, h("button", { className: "go", textContent: "Add" })),
      said,
    );
    f.onsubmit = async e => {
      e.preventDefault();
      const src = f.elements.file.files[0] ?? (f.elements.text.value.trim() || null);
      if (!src) return;
      said.hidden = true;
      const v = placeSel.value;
      const place = v === "with" ? undefined : v === "own" ? null : mine.find(s => s.id === v);
      await subs.add(ref, src, { label: f.elements.label.value.trim(), lang: f.elements.lang.value.trim(), ...(file ? { file } : {}), ...(place !== undefined ? { place } : {}) }).then(draw, err => ((said.textContent = ctx.say(err)), (said.hidden = false)));
    };
    const it = itemNow ?? (await itemOf(ref));
    return h("div", {}, head("Subtitles"), h("p", { className: "s" }, "For ", file ? `${file.name} in ` : "", h("a", { href: file ? postHref(ref) : watchHref(ref, it?.kind), textContent: it?.title ?? "an item" })), list.length ? h("div", { className: "cw-rows" }, ...(await Promise.all(list.map(row)))) : theme.state("No subtitles yet."), f);
  }

  async function editor(ref) {
    const t = (await subs.mine()).find(x => x.ref === ref);
    if (!t) return theme.state("Only its author edits a track.");
    const text = h("textarea", { value: await subs.text(t) });
    const label = h("input", { value: t.label, placeholder: "Label", className: "grow" });
    const lang = h("input", { value: t.lang, placeholder: "Language", style: "width:9em" });
    const said = h("p", { className: "s" });
    return h(
      "div",
      { className: "ed" },
      await (async () => { const it = await itemOf(t.in); return h("div", {}, head("Edit the track"), h("p", { className: "s" }, "For ", h("a", { href: watchHref(t.in, it?.kind), textContent: it?.title ?? "an item" }))); })(),
      h("div", { className: "row" }, label, lang),
      text,
      h(
        "div",
        { className: "row" },
        h("button", { className: "cw-btn primary", type: "button", textContent: "Save", onclick: e => ((said.textContent = ""), theme.action(e.currentTarget, () => subs.update(ref, { label: label.value.trim(), lang: lang.value.trim(), text: text.value }), { busy: "Saving…", done: "Saved ✓" })().catch(err => (said.textContent = ctx.say(err)))) }),
        h("button", { type: "button", className: "cw-btn", textContent: "Download .vtt", onclick: () => download(subs.toVtt(text.value), `${label.value || "subtitles"}.vtt`, "text/vtt") }),
        h("button", { type: "button", className: "cw-btn", textContent: "Download .srt", onclick: () => download(subs.toSrt(text.value), `${label.value || "subtitles"}.srt`, "application/x-subrip") }),
        h("button", { type: "button", className: "cw-btn danger", textContent: "Delete", onclick: async () => (await subs.remove(ref), (location.hash = "#/caption")) }),
        said,
      ),
    );
  }

  let drawn = "";
  async function draw() {
    listView?.stop();
    listView = null;
    at = await where.of({ kind: "caption", app: "caption" });
    const w = route();
    drawn = where.key();
        // THE TABS (`where`'s, in every app's order): Your captions · Discover.
    at.tabs([], { yoursOn: !!w.mine && !w.saved });
    root.replaceChildren(theme.loading("Reading…"));
    const body = await (w.space ? inSpace(w.space) : w.discover ? inSpace(null) : w.for ? forItem(w.for, w.file) : w.edit ? editor(w.edit) : w.person ? mine(w.person) : w.saved ? mine(null, true) : mine()).catch(e => h("p", { className: "said", textContent: ctx.say(e) }));
    if (drawn === where.key()) root.replaceChildren(body);
  }
  await draw();
  where.onMove(el, () => where.key() !== drawn && draw());
}
