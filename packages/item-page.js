// ITEM PAGE, a component: THE page of any item — a post, a video, an audio, an image, a note, a file — wherever it is
// opened from. Its KIND decides what shows (`kinds.parts`): its look whole (a video's or an audio's player — `media-look`
// —, else its card's look, `cards`), its votes, its about, its comments; everything around it is the same for every
// kind: who made it, where, when; one action bar (`actions`); one comment thread (`comments`). An app only frames it.
//
//   const page = await ctx.require("item-page");
//   host.append(await page.show(ref, { outside, app, back, discover, item }))
//     // outside: the space's public description when this person is not in it; app: whose page (comments' files);
//     // back: where to go once it is removed; discover: shown from Discover (Flag, not Edit); item: read already;
//     // list: the references it was opened from, in order (an audio's next one)
export async function start(ctx) {
  const [items, kinds, cards, actions, markdown, attachments, mdEditor] = await Promise.all(["items", "kinds", "cards", "actions", "markdown", "attachments", "md-editor"].map(n => ctx.require(n)));
  const style = document.createElement("style");
  style.textContent = `@layer components {

    .cw-page { display: grid; gap: var(--cw-space-4); max-width: 760px; margin-inline: auto; width: 100%; box-sizing: border-box; padding-bottom: var(--cw-space-5); }
    .cw-page > * { min-width: 0; }
    /* A video, a picture, a book: as wide as it can be read or watched; what is said about it under it. */
    .cw-page.wide { max-width: 1100px; }
    /* A TRACK: its cover and controls beside what it is and what is said about it. */
    @media (min-width: 800px) {
      .cw-page.audio { grid-template-columns: 360px minmax(0, 1fr); column-gap: var(--cw-space-5); align-items: start; }
      .cw-page.audio > * { grid-column: 2; }
      .cw-page.audio > .cw-media { grid-column: 1; grid-row: 1 / span 30; }
      .cw-page.audio .line { justify-content: flex-start; }
    }
    /* AN UPRIGHT FILM (a Short): as high as the window lets it be; on a computer, what is said about it beside it. */
    .cw-page.upright { --cw-pc-tall: 78dvh; }
    @media (min-width: 800px) {
      .cw-page.upright { --cw-pc-tall: 82dvh; grid-template-columns: min(44%, var(--cw-pc-tall) * var(--w) / var(--h)) minmax(0, 1fr); column-gap: var(--cw-space-5); align-items: start; }
      .cw-page.upright > * { grid-column: 2; }
      .cw-page.upright > .cw-media { grid-column: 1; grid-row: 1 / span 30; position: sticky; top: var(--cw-space-3); }
      .cw-page.upright .line { justify-content: flex-start; }
    }
    .cw-page > .cw-made:empty { display: none; }
    .cw-page h1 { font-size: var(--cw-text-2xl); margin: 0; overflow-wrap: anywhere; }
    .cw-page .line { display: flex; gap: var(--cw-space-3); align-items: center; flex-wrap: wrap; justify-content: space-between; }
    .cw-page .line .who { display: flex; align-items: center; gap: 10px; }
    .cw-page .line .who > span:last-child { display: grid; }
    .cw-page .line .who .by { font-weight: 600; color: var(--cw-fg); cursor: pointer; }
    .cw-page .s { color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-page .fields { display: flex; gap: 4px var(--cw-space-4); flex-wrap: wrap; font-size: var(--cw-text-sm); color: var(--cw-muted); }
    .cw-page .about { background: var(--cw-surface-2); border-radius: var(--cw-radius); padding: var(--cw-space-3) var(--cw-space-4); overflow-wrap: anywhere; line-height: 1.55; }
    .cw-page .about p { margin: 0 0 var(--cw-space-2); } .cw-page .about p:last-child { margin: 0; }
    .cw-page .thread { border-top: 1px solid var(--cw-line); padding-top: var(--cw-space-4); max-width: 760px; }
    .cw-page .thread > h3 { margin: 0 0 var(--cw-space-3); font-size: var(--cw-text-lg); }
    .cw-page .said { color: var(--cw-danger); margin: 0; }
    .cw-page .editing { display: grid; gap: var(--cw-space-2); }
    .cw-page .editing .row { display: flex; gap: var(--cw-space-2); justify-content: flex-end; align-items: center; }
}`;
  document.head.append(style);
  const { h, field } = await ctx.require("theme");
  const directory = await ctx.require("directory");

  // WHAT SOMEONE WROTE, whole (`markdown`): its media and embedded items where they were written, its other files below.
  // (`own`: the file the page itself plays or shows, not listed again under its description.)
  // (A template's one file is the template: its app's to read and to replace, never listed or taken out here.)
  const attached = it => (["template", "website"].includes(it.kind) ? [] : (it.files ?? []));
  const written = (it, own = null) =>
    h("div", { className: "text" }, it.body ? markdown.render(it.body, it.files ?? [], { item: it.ref, tags: items.tagsOf(it) }) : null, attachments.show(attached(it).filter(f => f !== own && !markdown.inlined(it.body).has(markdown.keyOf(f)))));

  // A PASTE's text, as its app's own form has it: plain, in a monospace field.
  const plainText = it => {
    const el = h("textarea", { value: it.body ?? "", rows: 14, spellcheck: false, ariaLabel: "Its text", style: "font-family:var(--cw-font-mono);width:100%;box-sizing:border-box" });
    return { el, value: () => el.value, files: () => it.files ?? [], busy: () => false, focus: () => el.focus() };
  };

  // EDIT one's own in place: its title, its text and its files (kept where it is — its space's, public as it is; or the profile's),
  // saved as a new version (shown "(edited)").
  async function editIn(host, it, done) {
    // (A link: its address, its name and what is said about it, in the form it was made with.)
    if (it.kind === "link") return host.replaceChildren((await ctx.require("links")).form({ item: it, cancel: () => done(), done: () => done() }));
    // (A template: its name, what it is for, its tags; what is in it is changed in its app.)
    // (A website: the same, its name being the site's own.)
    if (["template", "website"].includes(it.kind)) return host.replaceChildren((await ctx.require("template-form")).form({ item: it, cancel: () => done(), done: () => done() }));
    // (Where it is and whether it is public: `items.placeOf`, the one answer.)
    const at = await items.placeOf(it);
    const sp = at.place;
    const pub = at.public;
    const pick = attachments.picker({ space: sp, from: { app: items.appOf(it.kind) }, public: () => pub, media: true, publish: true });
    pick.preset(it.files ?? []);
    const code = it.kind === "paste"; // (its text exactly as typed: never read as Markdown, nor trimmed)
    const ed = code ? plainText(it) : mdEditor.create({ value: it.body ?? "", pick, label: "Edit" });
    // Its TITLE, in a field in place of the one the page shows. (Not a file's: its name, Drive's to change; nor a wiki
    // page's: its address, `wiki-pages`.) One that has to have a title is never left without.
    const title = ["file", "wiki"].includes(kinds.domain(it.kind)) ? null : h("input", { name: "title", value: it.title ?? "", maxLength: 300, autocomplete: "off" });
    const needed = kinds.titled(it.kind) && !!it.title;
    // Its TAGS edited with it (the one pair of fields: `publisher.tagFields`).
    const tg = (await ctx.require("publisher")).tagFields(items.tagsOf(it), { text: () => ed.value(), space: sp?.id ?? null, domain: kinds.policyDomain(it.kind) });
    ed.el.addEventListener("input", tg.look);
    const said = h("p", { className: "said", hidden: true });
    const save = h("button", { type: "button", className: "go", textContent: "Save" });
    save.onclick = async () => {
      if (ed.busy()) return ((said.textContent = "Still sending the files: a moment…"), (said.hidden = false));
      const named = title?.value.trim();
      if (needed && named === "") return ((said.textContent = "Give it a title first."), (said.hidden = false), title.focus());
      save.disabled = true;
      const tags = tg.value();
      await items.editItem(it.ref, code ? ed.value() : ed.value().trim(), { ...(title ? { title: named } : {}), files: ed.files(), meta: { ...(it.meta ?? {}), tags } }).then(done, e => ((said.textContent = ctx.say(e)), (said.hidden = false)));
      save.disabled = false;
    };
    // ITS HISTORY where it is edited (`history`): an earlier version restored instead of saving this.
    const hist = it.edited ? (await ctx.require("history")).button(it.ref, { current: it, restored: () => done() }) : null;
    host.replaceChildren(h("div", { className: "editing" }, title ? field(needed ? "Title" : "Title (optional)", title) : null, ed.el, tg.el, h("div", { className: "row" }, said, hist, h("button", { type: "button", textContent: "Cancel", onclick: () => done() }), save)));
    const shown = title && host.closest(".cw-page")?.querySelector("h1");
    if (shown) shown.hidden = true; // (drawn again once saved or cancelled)
    ed.focus();
  }

  // PLAYED LATER: an audio or a video put in the queue (`now-playing`), from its ⋯ menu.
  function queueing(it, outside) {
    if (!["audio", "video", "book"].includes(kinds.domain(it.kind))) return [];
    const put = (textContent, done, next) =>
      h("button", { type: "button", textContent, onclick: e => {
        e.stopPropagation();
        const b = e.currentTarget;
        ctx.require("now-playing").then(n => n.enqueue({ item: it.ref, outside }, { next })).then(() => (b.textContent = done), err => (b.textContent = ctx.say(err)));
      } });
    return [put("Play next", "Plays next ✓", true), put("Add to queue", "In the queue ✓", false)];
  }

  // A BUNDLE's name changed, by its author.
  function renaming(it, outside, done) {
    if (!kinds.isBundle?.(it.kind) || outside) return [];
    const b = h("button", { type: "button", textContent: "Rename…", hidden: true, onclick: async e => {
      e.stopPropagation();
      const { ask } = await ctx.require("theme");
      const name = await ask(b, { text: "Its name", value: it.title ?? "", ok: "Rename" });
      if (name?.trim() && name.trim() !== it.title) await (await ctx.require("bundles")).rename(it.ref, name).then(done, err => ask(b, { text: ctx.say(err) }));
    } });
    ctx.background("item page: rename", ctx.require("space").then(async space => (b.hidden = (await space.me()) !== it.by)));
    return [b];
  }

  // ITS COMMENTS: the one thread. (Who may comment is its author's card's word: one slow to come holds up the comments, not
  // the page — 12-29, a post stood unread behind it for 20 s.)
  function threadOf(it, { outside, app, bar }) {
    const head = h("h3", { textContent: "Comments" });
    const label = n => `${n} Comment${n === 1 ? "" : "s"}`;
    const wait = h("p", { className: "s", textContent: "Reading the comments…" });
    const el = h("div", { className: "thread" }, head, wait);
    const read = ctx.require("comments").then(c => c.create({ item: it, outside, app: app ?? items.appOf(it.kind) })).then(thread => {
      // Its COUNT, from the very comments drawn (replies included) — the same rule as a list's count.
      // The row's count is the thread's. Its votes and reactions are read again with them (they come from the same people,
      // often after the page is drawn).
      thread.onCount?.(n => ((head.textContent = n ? label(n) : "Comments"), bar.again(n)));
      wait.replaceWith(thread.el);
    });
    read.catch(e => (ctx.failed("item page", e, "its comments not shown"), wait.replaceWith(h("p", { className: "said", textContent: ctx.say(e) }))));
    return el;
  }

  // What one below an item's level is told: levels are not offered yet.
  const toGive = () => h("p", { className: "note", textContent: "PRO and VIP are not available yet." });

  // A MODERATOR's WORD later than a page was drawn (`items.removal`: confirmed, or undone): the page gives way to the one that
  // says so. One listener for all; a page no longer there is let go.
  const drawn = new Set(); // { page (weakly), ref, gone, again }
  const late = async (e, opt) => {
    const gone = await items.removal(e.ref, opt);
    const page = e.page.deref();
    if ((gone?.at ?? 0) === (e.gone?.at ?? 0) || !page?.isConnected || !drawn.delete(e)) return;
    page.replaceWith(await e.again());
  };
  items.onChange(() => {
    for (const e of drawn) e.page.deref() ? e.page.deref().isConnected && ctx.background("item page: a moderator's word", late(e)) : drawn.delete(e);
  });
  const follow = (page, ref, gone, again) => {
    const e = { page: new WeakRef(page), ref, gone, again };
    drawn.add(e);
    ctx.background("item page: a moderator's word", late(e, { whole: true }));
    return page;
  };

  async function show(ref, { outside = null, app = null, back = null, discover = false, item = null, shown = false, list = null } = {}) {
    outside ??= await items.outsideOf(ref); // (its space's public side, where this person is not in it)
    const it = item ?? (await items.get.strict(ref, { outside }));
    if (!it) return (await ctx.require("where")).missing("This is not here: removed, or not found.");
    // ONE THIS PERSON's SETTINGS HIDE (`items.covered`): said, and shown only on asking.
    // (One a moderator removed for everyone: said, with no way past it.)
    const why = shown ? null : await items.covered(it);
    const again = () => show(ref, { outside, app, back, discover, item: it, list });
    if (why) {
      const gone = why === "removed" ? await items.removal(it.ref) : null;
      const gate = h("div", { className: "cw-page" }, (await ctx.require("rating")).gate(it, () => ctx.background("item page: shown on asking", show(ref, { outside, app, back, discover, item: it, shown: true, list }).then(x => gate.replaceWith(x))), gone));
      return follow(gate, it.ref, gone, again);
    }
    // A SEALED LEVEL'S ITEM (rewards §5a: a teaser naming where it is sealed): a member of its level group reads it
    // there; one at the level ASKS in (once: any member, or the creator's node with no page open, lets them in); one
    // below it is told where to give.
    const gate = it.meta?.gate;
    if (gate?.space && gate?.ref && (it.meta.level === "pro" || it.meta.level === "vip")) {
      const space = await ctx.require("space");
      if ((await space.mine.strict()).some(s => s.id === gate.space)) return show(gate.ref, { app, back, discover });
      const usage = await ctx.require("usage");
      const mine = await ctx.optional("item-page: usage.level", usage.level(), () => ({ id: "free", name: "Free" }));
      const name = it.meta.level === "vip" ? "VIP" : "PRO and VIP";
      const about = h("div", { className: "about" });
      if (await usage.reaches(mine.id, it.meta.level)) {
        // AT THE LEVEL: in by itself (its level the proof — `conversation.joinLevel`), then the item opens.
        const conversation = await ctx.require("conversation");
        if (gate.owner && gate.nonce) {
          const inNow = await conversation.joinLevel(gate).then(() => true, e => (ctx.failed("item", e, `entering ${gate.name ?? gate.space.slice(0, 8)}: ${e.message}`), false));
          if (inNow) return show(gate.ref, { app, back, discover });
        }
        about.append(h("p", { textContent: `${name} · you: ${mine.name} · ${gate.owner ? "could not enter yet — try again shortly" : "made before levels could be entered: ask its author"}` }));
      } else about.append(h("p", { textContent: `${name} · you: ${mine.name}` }), toGive());
      return h("div", { className: "cw-page" }, h("h1", { textContent: it.title || "" }), about);
    }
    // A LEVEL'S ITEM from before sealing (rewards §5a) for someone below it: said, with where to contribute — its
    // author always opens it. Enforced here, in Craftworks' pages only.
    const lv = it.meta?.level;
    if (lv === "pro" || lv === "vip") {
      const usage = await ctx.require("usage");
      if (!(await usage.mayOpen(lv, it.by))) {
        const mine = await ctx.optional("item-page: usage.level", usage.level(), () => ({ name: "Free" }));
        return h(
          "div",
          { className: "cw-page" },
          h("h1", { textContent: it.title || "" }),
          h("div", { className: "about" }, h("p", { textContent: `${lv === "vip" ? "VIP" : "PRO · VIP"} · you: ${mine.name}` }), toGive()),
        );
      }
    }
    const parts = kinds.parts(it.kind);
    // VIEWED: its page opened counts once for this reader (`items.view`; never one's own), where votes are kept.
    if (parts.votes) items.view(ref, { outside });
    const page = h("div", { className: `cw-page${parts.look === "player" || parts.look === "picture" || parts.look === "reader" ? " wide" : ""}${kinds.domain(it.kind) === "audio" ? " audio" : ""}` });
    // REMOVED BY A MODERATOR: its uploader alone is here (`items.covered`), and is told why.
    const gone = shown ? null : await items.removal(it.ref);
    if (gone) page.append((await ctx.require("rating")).removed(gone, () => ctx.background("item page: another look", ctx.require("report-item").then(r => r.open(it.ref, { look: true })))));
    if (!shown) follow(page, it.ref, gone, again);
    // ADD TO A BUNDLE: its place in the ⋯ menu, filled once it is known what there is to add to (`offerBundles`).
    const bundleAt = (page.bundleAt = h("span", { style: "display:contents" }));
    // OPENED: counted in this person's month (`usage`).
    // Its TIME: what played, for a video or an audio (`media-look`); else the time on this page.
    ctx.background("item-page: ctx.require", ctx.require("usage").then(u => {
      const info = { kind: it.kind, title: it.title ?? null };
      u.opened(it.ref ?? ref, info);
      if (kinds.parts(it.kind).look !== "player") u.reading(page, it.ref ?? ref, info);
    }));
    const redraw = async () => page.replaceWith(await show(ref, { outside, app, back, discover, list }));
    // ANOTHER ITEM IN ITS PLACE (the picture before or after): its page drawn here, the address with it; the app is not begun
    // again, and Back is still the list.
    const turnTo = async (to, around) => {
      if (!ctx.stay) return void (location.hash = `${back}/p/${to}`);
      const next = await show(to, { app, back, discover, list: around });
      if (!page.isConnected) return;
      page.replaceWith(next);
      await ctx.stay(`${back}/p/${to}`);
    };
    const removed = () => (location.hash = back ?? items.pageOf(ref, it.kind).replace(/\/(p|w)\/.*$/, ""));
    let host = null; // where its text is, to edit in place
    // (A note's or a paste's card draws its own text: the form is then in the card's place — pressed, Edit did nothing, 1-2.
    // A file is changed in Drive.)
    let card = null;
    const inPlace = (parts.look === "card" || parts.look === "list") && parts.votes && !["file", "document"].includes(kinds.domain(it.kind));
    // THE SAME ROW as in a list (Grid's): 💬 its count — here it goes down to the comments.
    let threadAt = null;
    const down = parts.look === "player" ? await (await ctx.require("media-download")).of(it) : null;
    const bar = actions.bar(it, { outside, after: down ? [down.button] : [], menu: [...queueing(it, outside), ...renaming(it, outside, () => redraw()), bundleAt], vote: parts.votes, comments: parts.comments, open: () => threadAt?.scrollIntoView({ behavior: "smooth", block: "start" }), discover, removed, changed: redraw, edit: inPlace ? () => (host.isConnected || card.replaceWith(host), editIn(host, it, redraw)) : ["audio", "video", "image", "book"].includes(kinds.domain(it.kind)) ? async () => (await (await ctx.require("media-details")).edit([it])) && redraw() : null });
    // ITS LOOK, WHOLE.
    if (parts.look === "player" || parts.look === "picture" || parts.look === "reader") {
      const m = (await ctx.require("media-look")).full(it, { outside, list, turnTo: back ? turnTo : null });
      await m.ready; // (its shape is known: nothing under it moves as it loads)
      if (m.upright) page.classList.add("upright"), page.style.setProperty("--w", m.shape.width), page.style.setProperty("--h", m.shape.height);
      const k = kinds.of(it.kind);
      // WHO MADE IT, WHAT IT IS OF (`media-catalog`): each a way to everything else of theirs, in this place.
      const M = back && ["audio", "video", "book"].includes(kinds.domain(it.kind)) ? await ctx.require("media-catalog") : null;
      const all = M?.placesOf(it) ?? [];
      const mediaPlaces = all.filter(p => !M.titled(p.by) && p.by !== "tag"); // (its tags are among its marks)
      const linked = new Set(mediaPlaces.map(p => p.field));
      // THE OTHER UPLOADS OF THIS FILM OR BOOK, where there are any: its title's page.
      const title = all.find(p => M.titled(p.by));
      const others = h("div", { className: "fields", hidden: true });
      if (title && discover)
        ctx.background("item-page: its other versions", (async () => {
          const catalog = await ctx.require("catalog");
          const d = M.details(it);
          const m = M.madeBy(title.by, [...d.directors, ...d.authors][0]);
          const [got, theirs] = await Promise.all([catalog.read(title.by, title.names, { kinds: [it.kind], n: 60 }), m && catalog.read(m.by, m.names, { kinds: [it.kind], n: 60 })]);
          const its = new Map([it, ...got.items, ...M.named(theirs?.items ?? [], title.by, title.names[0])].map(i => [i.ref, i]));
          const t = M.of([...its.values()]).titleOf(it);
          if (t && t.versions.length > 1) others.append(h("a", { href: `${back}/${t.path}`, textContent: `All ${t.versions.length} versions` })), (others.hidden = false);
        })());
      const fields = [
        ...[...linked].map(f => h("span", {}, `${kinds.fieldLabel(f)}: `, ...mediaPlaces.filter(p => p.field === f).flatMap((p, i) => [i ? ", " : null, h("a", { href: `${back}/${p.path}`, textContent: p.name })]))),
        ...(k?.fields ?? []).filter(x => it.meta?.[x] && !linked.has(x)).map(x => h("span", { textContent: `${kinds.fieldLabel(x)}: ${it.meta[x]}` })),
      ];
      page.append(
        ...[
          m.el,
          h("h1", { textContent: it.title }),
          h("div", { className: "line" }, h("span", { className: "who" }, directory.faceEl(it.by, 36), h("span", {}, cards.author(it.by, items.appOf(it.kind)), h("span", { className: "s", textContent: `${cards.ago(it.at)}${k ? ` · ${k.label}` : ""}${cards.counted(it)}${it.private ? " · only you" : ""}` }))), bar),
          down?.panel ?? null,
          fields.length ? h("div", { className: "fields" }, ...fields) : null,
          others,
          cards.marks(it),
          m.making ?? null,
          m.said ?? null,
          parts.about && it.body ? h("div", { className: "about" }, written(it, m.file)) : null,
        ].filter(Boolean),
      );
      queueMicrotask(() => m.start());
    } else if (parts.look === "list") {
      // A BUNDLE, a PLAYLIST: what is in it, to play and to open (`bundle-view`), under what it is.
      const look = await ctx.require("bundle-view");
      host = h("div", {}, it.body ? h("div", { className: "about" }, written(it)) : null);
      page.append(
        h("h1", { textContent: it.title || "Untitled" }),
        h("div", { className: "line" }, h("span", { className: "who" }, directory.faceEl(it.by, 36), h("span", {}, cards.author(it.by, items.appOf(it.kind)), h("span", { className: "s", textContent: `${cards.ago(it.at)} · ${look.nameOf(it)}${it.private ? " · only you" : ""}` }))), bar),
        host,
        look.members(it, { outside }),
      );
    } else {
      host = h("div", {}, written(it));
      page.append((card = cards.card(it, { href: null, body: host, actions: [bar], by: true })));
    }
    if (parts.comments) page.append((threadAt = threadOf(it, { outside, app, bar })));
    return page;
  }

  // ADD TO A BUNDLE, on every item's page (one place, every app): your bundles, and those of the space the item is in
  // (when you are in it) — a bundle holds items of any kind. A song, a podcast or a video: wherever
  // it is from. Not on a bundle's own page, nor (what doesn't play) from outside. (Folders and playlists: the panel Save
  // opens, `save-panel`.)
  const playable = it => ["audio", "video"].includes(kinds.domain(it.kind));
  async function withBundles(ref, o = {}) {
    const page = await show(ref, o);
    if (!page?.bundleAt) return page;
    // The page returned AT ONCE; the picker put in when its reads answer (audit 10-13: a slow node held every item page
    // behind them).
    ctx.background("item page: bundles", offerBundles(ref, o, page));
    return page;
  }
  async function offerBundles(ref, o, page) {
    try {
      const space = await ctx.require("space");
      if (!(await space.me.strict())) return;
      const it = o.item ?? (await items.get(ref, { outside: o.outside ?? null }));
      if (!it || kinds.isBundle?.(it.kind) || ((o.outside || o.discover) && !playable(it))) return;
      const { ask } = await ctx.require("theme");
      const put = (b, run) => run().then(title => title && (b.textContent = `In ${title} ✓`), e => ask(b, { text: ctx.say(e) }));
      const say = (textContent, run) => h("button", { type: "button", textContent, onclick: e => (e.stopPropagation(), e.preventDefault(), run(e.currentTarget)) });
      // In an APP's FRAME: the host's picker lists your bundles, makes a new one and adds to the one chosen — the app is
      // told its name, never the list.
      if (ctx.system) return page.bundleAt.replaceChildren(say("Add to a bundle…", b => put(b, () => ctx.system("pick-bundle", { ref: it.ref }))));
      const bundles = await ctx.require("bundles");
      const all = await bundles.mineFor(it.ref);
      const make = say("New bundle…", b => put(b, async () => {
        const made = await (await ctx.require("bundle-view")).create(b, null, { members: [it.ref] });
        return made && ((await items.get(made))?.title || "a new bundle");
      }));
      // (Chosen in the menu itself: its bundles in the entry's place.)
      page.bundleAt.replaceChildren(say("Add to a bundle…", () => page.bundleAt.replaceChildren(make, ...all.filter(x => !x.playlist && !x.folder).map(x => say(x.has ? `In ${x.title} ✓` : `Add to ${x.title}`, b => x.has || put(b, () => bundles.add(x.ref, it.ref).then(() => x.title)))))));
    } catch (e) {
      ctx.failed("item page", e, "add to a bundle not offered");
    }
  }
  // (Read here, `item` not given: opened as `where.opening` says.)
  const opened = async (ref, o = {}) => (o.item ? withBundles(ref, o) : (await ctx.require("where")).opening(() => withBundles(ref, o)));
  return { show: opened };
}
