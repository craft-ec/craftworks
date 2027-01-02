// PUBLISHER, a capability: the ONE way a new ITEM is made — a written one (a post, a note: title, text, files) or a
// FILE become an item of its kind — from its app's page (Board's Create post; Videos', Audio's, Images', Books' upload),
// uploaded inline in an editor (a post, a comment), or made new from any editor's Insert: the same form every way. This is
// the form; the work is `publishing`'s, in the page: it goes on when the app is left. The file's own TAGS name it
// (title; artist, album, year, genre where its kind has those fields); a COVER chosen replaces its own; who sees it is
// `audience`'s. A file taken from Drive is never published again: it is an item already.
//
//   const publisher = await ctx.require("publisher");
//   host.append(await publisher.form({ domain, space, app, many, page }))    // THE form (its app's page): `domain` a
//                                                                           // media one (files) or a written one
//                                                                           // (`kinds.written()`: text, note, which take
//                                                                           // `onPublished`)
//                                                                           // (`asked`: a request it is for, its details filled in)
//                                                                           // (`draft`: an upload not finished, by its id
//                                                                           // in `publishing`: its details are back, and it
//                                                                           // goes on once its file is chosen again)
//   const done = await publisher.dialog(file, { domain, space, initial, app })  // the same form over an editor (or null)
//   const tg = publisher.tagFields(tags, { text, space, domain })   // its tags and content rating: { el, box, tags, rating,
//                                            // value(), look }. `text()`: what it says — its #words are tags too, and `look`
//                                            // shows them as it changes; `box`: the tags' field alone, with its suggestions
export async function start(ctx) {
  const [kinds, items, theme, tagsUI, markdown, rating] = await Promise.all(["kinds", "items", "theme", "tags", "markdown", "rating"].map(n => ctx.require(n)));
  const h = theme.h;
  const style = document.createElement("style");
  style.textContent = `@layer components {

    .cw-pub .s { color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-pub input:not([type=checkbox]):not([type=file]), .cw-pub textarea, .cw-pub select { font: inherit; padding: 6px 8px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-sm); background: var(--cw-surface); color: var(--cw-fg); }
    /* THE UPLOAD: a place to drop files, then what was chosen beside its details, then how far each is. One column
       where it is narrow (a phone, an editor's dialog), whatever the window. */
    .cw-up { container-type: inline-size; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-4); }
    .cw-up .s { color: var(--cw-muted); font-size: var(--cw-text-sm); overflow-wrap: anywhere; margin: 0; }
    .cw-up .said { color: var(--cw-danger); margin: 0; }
    .cw-up input[type=file] { position: absolute; width: 1px; height: 1px; padding: 0; border: 0; opacity: 0; overflow: hidden; }
    .cw-up label:has(> input[type=file]) { position: relative; cursor: pointer; justify-self: start; display: inline-flex; align-items: center; gap: 6px; }
    .cw-up label:has(> input[type=file]:focus-visible) { outline: 2px solid var(--cw-accent); outline-offset: 2px; }
    .cw-up label.drop:has(> input[type=file]) { display: grid; place-items: center; align-content: center; justify-self: stretch; gap: var(--cw-space-3); min-height: min(420px, 52vh); padding: var(--cw-space-5); box-sizing: border-box; text-align: center;
      border: 2px dashed color-mix(in srgb, var(--cw-accent) 38%, var(--cw-line)); border-radius: var(--cw-radius); background: color-mix(in srgb, var(--cw-accent) 4%, var(--cw-bg)); transition: background .15s, border-color .15s; }
    .cw-up .drop:hover, .cw-up.over .drop { background: var(--cw-accent-soft); border-color: var(--cw-accent); }
    .cw-up .drop > b { font-size: var(--cw-text-xl); font-weight: 650; letter-spacing: -.01em; }
    .cw-up .drop .tile { display: grid; place-items: center; width: 72px; height: 72px; border-radius: 22px; background: var(--cw-accent-soft); color: var(--cw-accent); font-size: var(--cw-text-2xl); }
    .cw-up .pickit { display: inline-flex; align-items: center; }
    .cw-up .cols { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-5); }
    .cw-up .cols > aside { order: -1; }
    .cw-up .main, .cw-up section, .cw-up aside { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--cw-space-4); align-content: start; }
    .cw-up .main { gap: var(--cw-space-5); }
    .cw-up .main > section + section { border-top: 1px solid var(--cw-line); padding-top: var(--cw-space-5); }
    .cw-up h2 { margin: 0; }
    .cw-up .f { display: grid; gap: 6px; }
    .cw-up .f > b { font-size: var(--cw-text-sm); font-weight: 600; }
    .cw-up .two { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); gap: var(--cw-space-3); }
    .cw-up .two:empty { display: none; }
    .cw-up :is(input:not([type=checkbox], [type=radio], [type=file]), textarea, select) { width: 100%; box-sizing: border-box; padding: 9px 12px; }
    .cw-up textarea { resize: vertical; }
    .cw-up .kinds { display: flex; flex-wrap: wrap; gap: var(--cw-space-2); }
    .cw-up .kinds label { position: relative; cursor: pointer; }
    .cw-up .kinds input { position: absolute; opacity: 0; inset: 0; margin: 0; cursor: pointer; }
    .cw-up .kinds span { display: block; padding: 7px 14px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-pill); font-size: var(--cw-text-sm); font-weight: 550; }
    .cw-up .kinds label:hover span { background: var(--cw-hover); }
    .cw-up .kinds input:checked + span { background: var(--cw-accent-soft); border-color: var(--cw-accent); color: var(--cw-accent); }
    .cw-up .kinds input:focus-visible + span { outline: 2px solid var(--cw-accent); outline-offset: 2px; }
    .cw-up .row { display: flex; flex-wrap: wrap; gap: var(--cw-space-2); align-items: center; }
    .cw-up section > .row:has(> h2) { justify-content: space-between; }
    .cw-up .subs { display: grid; gap: 4px; }
    .cw-up .subs:empty { display: none; }
    .cw-up .sub { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: var(--cw-space-2); overflow-wrap: anywhere; font-size: var(--cw-text-sm); }
    .cw-up .stage { display: grid; place-items: center; overflow: hidden; border-radius: var(--cw-radius); background: var(--cw-accent-soft); aspect-ratio: 16 / 9; }
    .cw-up .stage.audio { aspect-ratio: 1; width: min(100%, 220px); }
    .cw-up .stage.book { aspect-ratio: 2 / 3; width: min(100%, 180px); }
    .cw-up .stage.image { aspect-ratio: auto; max-height: 46vh; min-height: 120px; }
    .cw-up .stage :is(video, img) { display: block; width: 100%; height: 100%; min-height: 0; object-fit: cover; }
    .cw-up .stage.video :is(video, img) { object-fit: contain; background: #000; }
    .cw-up .stage.image img { max-height: 46vh; object-fit: contain; }
    .cw-up .anew { display: grid; gap: var(--cw-space-3); padding: var(--cw-space-4); border: 1px solid var(--cw-line); border-radius: var(--cw-radius); background: var(--cw-accent-soft); }
    .cw-up aside audio { width: 100%; }
    .cw-up aside b { font-weight: 600; color: var(--cw-fg); }
    /* (What is done here, in reach however long the details are.) */
    .cw-up .foot { position: sticky; margin-top: calc(-1px - var(--cw-space-4)); bottom: 0; z-index: 2; display: flex; flex-wrap: wrap; gap: var(--cw-space-2); align-items: center; padding: var(--cw-space-3) 0; background: var(--cw-bg); border-top: 1px solid var(--cw-line); }
    .cw-up .foot :is(.said, .all) { flex: 1 0 100%; }
    .cw-up .foot .go { min-width: 140px; }
    .cw-up .sofar { display: grid; gap: var(--cw-space-2); }
    .cw-up .list, .cw-up .jobs { display: grid; gap: var(--cw-space-3); }
    .cw-up .jobs:empty { display: none; }
    .cw-up .one, .cw-up .job { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: var(--cw-space-3); }
    .cw-up .one > div, .cw-up .what { display: grid; gap: 4px; min-width: 0; }
    .cw-up .pic { width: 72px; height: 72px; overflow: hidden; border-radius: var(--cw-radius-sm); display: grid; }
    .cw-up .pic img { width: 100%; height: 100%; object-fit: cover; }
    .cw-up .going { gap: var(--cw-space-5); max-width: 720px; }
    .cw-up .what > b { font-weight: 600; overflow-wrap: anywhere; }
    .cw-up .line { display: flex; justify-content: space-between; gap: var(--cw-space-3); }
    .cw-up .job[data-state=failed] .line .s { color: var(--cw-danger); }
    .cw-up .job[data-state=done] .line .s { color: var(--cw-ok); }
    .cw-up .bar { height: 6px; border-radius: 3px; overflow: hidden; background: var(--cw-hover); }
    .cw-up .bar i { display: block; height: 100%; border-radius: 3px; background: var(--cw-accent); transition: width .3s; }
    @container (max-width: 480px) { .cw-up .job > .row { grid-column: 2 / -1; } .cw-up .pic { width: 56px; height: 56px; } .cw-up .foot .go { flex: 1; } .cw-up .foot .cw-seen { flex: 1 0 100%; max-width: none; } }
    @container (min-width: 760px) {
      .cw-up .cols:not(.wide) { grid-template-columns: minmax(0, 1fr) minmax(260px, 380px); gap: 40px; }
      .cw-up .cols > aside { order: 0; position: sticky; top: var(--cw-space-3); align-self: start; }
      .cw-up .stage.audio { width: 260px; }
      .cw-up .stage.book { width: 220px; }
    }
    dialog .cw-up .foot { bottom: calc(-1 * var(--cw-space-4)); padding-bottom: var(--cw-space-4); margin-bottom: calc(-1 * var(--cw-space-4)); }
    dialog .cw-up { margin-top: var(--cw-space-3); }
    dialog .cw-up :is(.stage.image, .stage.image img) { max-height: 26vh; }
    @media (prefers-reduced-motion: reduce) { .cw-up .bar i, .cw-up .drop { transition: none; } }
    dialog.cw-pub-dlg { width: min(600px, 94vw); box-sizing: border-box; max-height: 92dvh; overflow-y: auto; border: 1px solid var(--cw-line); border-radius: var(--cw-radius); background: var(--cw-bg); color: var(--cw-fg); }
}`;
  document.head.append(style);

  // ITS TAGS (public: what it is, for everyone — `items.tagsOf`) and its CONTENT RATING (`rating`): the same two fields in every form.
  // (Those its text says are the text's: taken out there, they are gone.)
  const tagFields = (initial = [], { text = () => "", space = null, domain = "text", fold = true } = {}) => {
    const inText = () => items.normalTags(markdown.tagsIn(text()).join(" "));
    const said = new Set(inText());
    const tags = h("input", { name: "tags", placeholder: "cooking, travel", ariaLabel: "Tags", value: kinds.wordTags(initial).filter(t => !said.has(t)).join(", "), autocomplete: "off" });
    const from = h("p", { className: "s", style: "margin:0;color:var(--cw-muted);font-size:var(--cw-text-sm)", hidden: true });
    const box = h("div", { style: "display:grid;gap:6px" }, tagsUI.suggesting(tags, { space, domain }), from);
    let timer = null;
    const drawFrom = () => {
      const now = inText();
      from.hidden = !now.length;
      from.textContent = `From your text: ${now.map(t => `#${t}`).join(" ")}`;
    };
    drawFrom();
    const look = () => (clearTimeout(timer), (timer = setTimeout(drawFrom, 400)));
    const held = rating.picker({ value: kinds.ratingOf(initial), fold });
    return {
      tags,
      rating: held,
      box,
      look,
      el: h("div", { style: "display:grid;gap:6px" }, box, held.el),
      // (Its rating first: an item keeps twenty tags, and that one is never the one left out.)
      value: () => kinds.rated(held.value(), items.normalTags([tags.value, ...inText()].join(" "))),
    };
  };
  // A WRITTEN item (a post, a note): its kind (the domain's), a title (optional where its kind is untitled), its text
  // in the one editor (media inline, files, other items embedded), whom it is for. In a space this person is not in
  // (its policy lets anyone post): public, from outside, as `publish`.
  async function written({ domain, space, initial, app, onPublished, onCancel }) {
    const [audience, attachments, mdEditor] = await Promise.all(["audience", "attachments", "md-editor"].map(n => ctx.require(n)));
    const outside = space && !(await items.boardOf.strict(space.id)) ? space : null;
    const ks = kinds.inDomain(domain);
    const kindSel = h("select", { name: "kind" }, ...ks.map(k => h("option", { value: k, textContent: kinds.of(k).label })));
    const who = outside ? audience.fixed("public") : await audience.picker({ space, kind: ks[0], initial });
    const pick = attachments.picker({ space: outside ? null : space, from: { app }, media: true, publish: true, ...(outside ? { public: true } : { audience: () => who.value() }) });
    const ed = mdEditor.create({ pick, label: "Text" });
    const said = h("p", { className: "said", hidden: true });
    const title = h("input", { name: "title", required: kinds.titled(ks[0]), maxLength: 300, autocomplete: "off" });
    const tg = tagFields([], { text: () => ed.value(), space: space?.id ?? null, domain });
    ed.el.addEventListener("input", tg.look);
    const go = h("button", { className: "cw-btn primary go" });
    const words = theme.publishes(go, who);
    // POSTED ONCE (`theme.action`): the button locked and saying "Publishing…" from the first press.
    const post = theme.action(
      go,
      async () => {
        const tags = tg.value();
        const item = await items.submit({ board: space?.id ?? null, outside, title: title.value.trim(), body: ed.value(), kind: kindSel.value, files: ed.files(), meta: { ...(tags.length ? { tags } : {}), ...(who.level() ? { level: who.level() } : {}) }, audience: outside ? "public" : who.value(), write: outside ? null : who.write() });
        onPublished({ item, title: title.value.trim() });
      },
      words,
    );
    const f = theme.make({
      parts: [ks.length > 1 ? theme.field("What it is", kindSel) : null, theme.field(kinds.titled(ks[0]) ? "Title" : "Title (optional)", title), theme.field("Text", ed.el), theme.field("Tags", tg.el)],
      who,
      go,
      cancel: onCancel,
      said,
    });
    f.classList.add("cw-pub");
    f.onsubmit = e => {
      e.preventDefault();
      said.hidden = true;
      if (ed.busy()) return ((said.textContent = "Still sending the files: a moment…"), (said.hidden = false));
      ctx.background("publisher: sure", ed.sure(go).then(yes => yes && post().catch(err => ((said.textContent = ctx.say(err)), (said.hidden = false)))));
    };
    return f;
  }

  // A FILE CHOSEN, as the upload page shows it: its film to play, its picture, or its cover. `draw`: again, its cover changed.
  function stageOf(x, domain) {
    const stage = h("div", { className: `stage ${domain}` });
    const drawn = src => h("img", { src, alt: "" });
    const draw = () => {
      const src = x.cover ?? x.thumb;
      if (domain === "video") {
        const on = stage.firstChild;
        if (on) return void (on.matches("video") ? (on.poster = src ?? "") : src && stage.replaceChildren(drawn(src)));
        const v = h("video", { src: x.url, controls: true, playsInline: true, preload: "metadata", ...(src ? { poster: src } : {}) });
        v.onerror = () => stage.replaceChildren(x.cover ?? x.thumb ? drawn(x.cover ?? x.thumb) : theme.blank("video"));
        return void stage.append(v);
      }
      const shown = domain === "image" ? x.url : src;
      stage.replaceChildren(shown ? drawn(shown) : theme.blank(domain));
    };
    return { stage, draw };
  }

  // HOW FAR each upload is, a line: here, and in the header's list wherever this person goes. (`thumbs`: id → its picture.)
  function linesOf({ domain, publishing, look, thumbs }) {
    const { icon, blank } = theme;
    const rows = new Map();
    function rowOf(j) {
      let r = rows.get(j.id);
      if (!r) {
        const bar = h("i", {});
        r = { bar, word: h("span", { className: "s" }), pct: h("span", { className: "s", style: "white-space:nowrap" }), acts: h("div", { className: "row" }), state: null };
        r.track = h("div", { className: "bar", role: "progressbar", ariaLabel: j.title }, bar);
        r.el = h("div", { className: "job" }, h("span", { className: "pic" }, thumbs.get(j.id) ? h("img", { src: thumbs.get(j.id), alt: "" }) : blank(domain)), h("div", { className: "what" }, h("b", { textContent: j.title }), h("div", { className: "line" }, r.word, r.pct), r.track, (r.parts = h("div"))), r.acts);
        rows.set(j.id, r);
      }
      const pct = Math.round(j.p * 100);
      // (One bar: of the part it is at, in its line, where the parts are listed.)
      const inPart = j.state === "running" && !!look && !!j.parts?.some(p => p.id === j.at);
      r.word.textContent = inPart ? j.waits : j.said;
      r.pct.textContent = j.state === "running" && !inPart ? j.pct : "";
      r.bar.style.width = `${pct}%`;
      r.track.ariaValueNow = String(pct);
      // ITS PARTS, each with how far it is, until the last one is there (`parts-panel`).
      if (j.parts && look) {
        if (j.state === "done" && !r.live) r.parts.replaceChildren((r.live = look.live(j.item)));
        else if (j.state !== "done") r.parts.replaceChildren(look.plain(j.parts, { at: j.at, step: j.step, sent: j.sent, size: j.size, p: j.part }));
      }
      r.track.hidden = inPart || !["running", "waiting"].includes(j.state);
      if (r.state !== j.state) {
        r.state = j.state;
        r.el.dataset.state = j.state;
        r.acts.replaceChildren(
          ...(j.state === "done" ? [h("a", { className: "cw-btn", href: j.href, textContent: `Open` })] : []),
          ...(j.state === "failed" ? [h("button", { type: "button", className: "cw-btn", textContent: "Try again", onclick: () => ctx.background("publisher: retry", publishing.retry(j.id)) }), h("button", { type: "button", className: "cw-btn icon", ariaLabel: `Remove ${j.title}`, onclick: () => ctx.background("publisher: forget", publishing.forget(j.id)) }, icon("close"))] : []),
        );
      }
      return r.el;
    }
    return { rowOf, clear: () => rows.clear() };
  }

  // A MEDIA item's UPLOAD, whole: a place to drop files; then what was chosen, seen, beside its details; then how far
  // each one is, and a way to it. The work itself is the page's (`publishing`): it goes on when this app is left.
  // `many`: several at once, each with its title, the other details shared (its app's page).
  async function upload({ spec, file, space, initial, app, onPublished, onCancel, many, page, asked = null, draft = null }) {
    const [publishing, audience, catalog, detailsUI, covers] = await Promise.all(["publishing", "audience", "media-catalog", "media-details", "cover-picker"].map(n => ctx.require(n)));
    const { icon, blank, setting, size } = theme;
    const av = spec.maker === "video-studio";
    const own = { video: "video", audio: "audio file", image: "image", book: "book" }[spec.domain] ?? "file";
    const plural = many ? `${own}s` : `a${/^[aeiou]/.test(own) ? "n" : ""} ${own}`;
    const outside = space && !(await items.boardOf.strict(space.id)) ? space : null;
    const el = h("form", { className: "cw-up" });
    const said = h("p", { className: "said", role: "alert", hidden: true });
    const say = t => ((said.textContent = t ?? ""), (said.hidden = !t));
    const chosen = []; // { file, title, cover, thumb, about, tags, el … }; `file` null: a draft's, not chosen again yet
    const was = draft && (await publishing.one(draft));

    // WHAT IS CHOSEN: only what this app takes.
    const books = spec.domain === "book" ? await ctx.require("book-studio") : null;
    const takes = f => (books ? !!books.formatOf(f) : kinds.mediaOf(f.type)?.domain === spec.domain || (!f.type && av));
    const FORMATS = { video: "MP4, MOV, WebM, MKV and most others", audio: "MP3, M4A, FLAC, WAV and most others", image: "JPG, PNG, WebP, GIF and others", book: "PDF, EPUB or CBZ" }[spec.domain] ?? "";
    function take(list) {
      const fs = [...(list ?? [])];
      if (!fs.length) return;
      const good = fs.filter(takes);
      const no = fs.filter(f => !takes(f));
      say(no.length ? `${no.length === 1 ? `${no[0].name} is` : `${no.length} of these are`} not ${no.length === 1 ? `a${/^[aeiou]/.test(own) ? "n" : ""} ${own}` : `${own}s`}, so ${no.length === 1 ? "it was" : "they were"} left out.` : good.length > 1 && !many ? "One at a time here: only the first was taken." : "");
      if (!good.length) return;
      if (chosen.some(x => !x.file)) return void ctx.background("publisher: its file", goOn(good[0]));
      if (many && !chosen.length && good.length === 1) return void ctx.background("publisher: known", known(good[0]));
      add(good);
    }
    // (ONE STOPPED BEFORE, picked as if it were new: its details and what was sent are still here.)
    async function known(f) {
      const id = await ctx.optional("publisher: known", publishing.check(null, f), () => null);
      const d = id && (await ctx.optional("publisher: its draft", publishing.one(id), () => null));
      if (!d || chosen.length) return add([f]);
      await back(d);
      await goOn(f, { ask: true });
      say("");
      kept.textContent = "You started this one before: its details are back.";
    }
    function add(good) {
      if (!many) letGo();
      for (const f of many ? good : good.slice(0, 1)) if (!chosen.some(x => x.file.name === f.name && x.file.size === f.size && x.file.lastModified === f.lastModified)) chosen.push(entry(f));
      details();
    }
    const letGo = () => chosen.splice(0).forEach(x => x.url && URL.revokeObjectURL(x.url));
    // (Taken out of the form by its person: no draft of it stays.)
    const thrown = xs => xs.forEach(x => x.draft && ctx.background("publisher: thrown away", publishing.remove(x.draft)));
    // ONE CHOSEN: its title and picture, filled from the file itself.
    function entry(f, d = null) {
      const x = { file: d ? null : f, draft: d?.id ?? null, was: d, url: d ? null : URL.createObjectURL(f), cover: d?.cover ?? null, thumb: d?.thumb ?? null, about: null, facts: h("span", { textContent: size(f.size) }) };
      x.title = h("input", { value: d?.title ?? f.name.replace(/\.[^.]+$/, ""), maxLength: 300, required: true, autocomplete: "off", ariaLabel: `Title of ${f.name}` });
      x.title.oninput = () => (x.typed = true);
      if (want && !want.meta.whole && !chosen.length) (x.title.value = want.title), (x.typed = true);
      x.pic = h("span", { className: "pic" }, blank(spec.domain));
      if (d) x.typed = true;
      x.ready = d ? null : ctx.optional("publisher: read", read(x), () => null);
      return x;
    }
    // A DRAFT's DETAILS put back, as they were left.
    async function back(d) {
      if (d.kind && ks.includes(d.kind)) kindBox.querySelector(`[value="${d.kind}"]`).checked = kindSaid = true;
      chosen.splice(0, chosen.length, entry(d, d));
      for (const f of kinds.of(kindNow()).fields) if (typeof d.meta?.[f] === "string") inputOf(f).value = d.meta[f];
      body.value = d.body;
      const said = items.normalTags(markdown.tagsIn(d.body).join(" "));
      tg.tags.value = kinds.wordTags(d).filter(t => !said.includes(t)).join(", ");
      tg.rating.set(kinds.ratingOf(d));
      tg.look();
      keep.checked = !!d.keepOriginal;
      lossless.checked = !!d.lossless;
      subs.splice(0, subs.length, ...d.subtitles);
      drawSubs();
      wordsLabel();
      await seenAs({ initial: d.audience, write: d.write, level: d.meta?.level ?? "" });
      details();
    }
    // ITS FILE CHOSEN AGAIN: the same one goes on (at once, where it was being sent); another is said to be another.
    async function goOn(f, { ask = false } = {}) {
      const [x] = chosen;
      const d = x.was;
      if (!ask && !(await publishing.check(d.id, f))) {
        const use = h("button", { type: "button", className: "cw-btn", textContent: "Use this file instead", onclick: () => (say(""), take_(x, f), details()) });
        say(`${f.name} is not the file this upload was started with (${d.name}, ${size(d.size)}).`);
        return void said.append(" ", use);
      }
      say("");
      take_(x, f);
      details();
      if (d.begun && !ask) el.requestSubmit();
    }
    const take_ = (x, f) => {
      Object.assign(x, { file: f, url: URL.createObjectURL(f) });
      x.ready = ctx.optional("publisher: read", read(x), () => null);
    };
    const lasts = s => (s ? `${s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}` : Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : null);
    async function read(x) {
      const f = x.file;
      const facts = [];
      let t = null;
      if (av) {
        t = await ctx.optional("publisher: probe", (await ctx.require("video-studio")).probe(f), () => null);
        x.thumb = t?.cover ?? null;
        if (spec.domain === "video") {
          const m = await (await ctx.require("video-player")).meta(f);
          x.thumb ??= m.poster;
          facts.push(lasts(m.duration), m.height ? `${m.width} × ${m.height}` : null);
        }
      } else if (books) {
        const r = await books.prepare(f);
        Object.assign(x, { file: r.file, about: r.about, thumb: r.about.preview ?? null });
        t = r.about.tags;
        facts.push(r.about.format.toUpperCase(), r.about.pages ? `${r.about.pages} pages` : null);
      } else x.thumb = await (await ctx.require("image-studio")).thumbnail(f);
      if (t?.title && !x.typed) x.title.value = t.title;
      x.tags = t;
      drawLossless();
      // WHAT ITS TAGS SAY IT IS (a song names its artist and album), until this person says.
      const said = chosen.map(c => (c.tags ? catalog.kindOf(c.tags) : null));
      if (spec.domain === "audio" && !kindSaid && said.every(k => k && k === said[0])) (kindBox.querySelector(`[value="${said[0]}"]`).checked = true), drawFields(), wordsLabel();
      x.facts.textContent = [...facts, size(f.size)].filter(Boolean).join(" · ");
      if (chosen.length === 1) fill(t);
      pictured(x);
      keepSoon();
    }
    const pictured = x => {
      const src = x.cover ?? x.thumb;
      if (src) x.pic.replaceChildren(h("img", { src, alt: "" }));
      if (chosen.length === 1 && chosen[0] === x) x.redraw?.();
    };

    // THE DROP PLACE.
    const picker = (label, cls) => {
      const i = h("input", { type: "file", name: "file", accept: spec.accept, multiple: !!many, onchange: e => (take(e.target.files), (e.target.value = "")) });
      return h("label", { className: cls }, i, ...label);
    };
    const touch = matchMedia("(pointer: coarse)").matches; // (nothing is dragged on a phone)
    const drop = picker(
      [h("span", { className: "tile" }, icon("upload")), h("b", { textContent: touch ? `Choose ${plural}` : `Drop ${plural} here` }), h("span", { className: "cw-btn primary pickit" }, "Choose from this device"), h("span", { className: "s", textContent: FORMATS })],
      "drop",
    );
    let over = 0;
    el.addEventListener("dragenter", e => (e.preventDefault(), over++, el.classList.add("over")));
    el.addEventListener("dragleave", () => --over <= 0 && ((over = 0), el.classList.remove("over")));
    el.addEventListener("dragover", e => e.preventDefault());
    el.addEventListener("drop", e => (e.preventDefault(), (over = 0), el.classList.remove("over"), el.dataset.at !== "going" && take(e.dataTransfer.files)));

    // THE DETAILS: made once, kept while files are added or taken away.
    const field = (label, control, note = null) => h("label", { className: "f" }, h("b", { textContent: label }), control, note ? h("span", { className: "s", textContent: note }) : null);
    const ks = kinds.inDomain(spec.domain);
    const kindBox = h("div", { className: "kinds", role: "radiogroup", ariaLabel: "What it is" }, ...ks.map(k => h("label", {}, h("input", { type: "radio", name: "kind", value: k, checked: k === spec.kind }), h("span", { textContent: kinds.of(k).label }))));
    const kindNow = () => kindBox.querySelector("input:checked").value;
    const held = new Map(); // a field's input, kept from one kind to the next
    const fieldsBox = h("div", { className: "two" });
    const inputOf = f => held.get(f) ?? (held.set(f, h("input", { name: `meta.${f}`, autocomplete: "off", ...(kinds.numeric(f) ? { inputMode: "numeric" } : {}), oninput: e => delete e.target.dataset.filled })), held.get(f));
    let kindSaid = false;
    // (Several at once: what differs from one to the next — a song's number — is each file's own, never asked for all.)
    const fieldsNow = () => kinds.of(kindNow()).fields.filter(f => chosen.length < 2 || !kinds.oneEach(f));
    // (What a file's tags filled goes with that file: another chosen beside it keeps its own.)
    const drawFields = () => (held.forEach(i => i.dataset.filled && ((i.value = ""), delete i.dataset.filled)), fieldsBox.replaceChildren(...fieldsNow().map(f => field(kinds.fieldLabel(f), detailsUI.offered(inputOf(f), f, spec.domain)))), chosen.length === 1 && fill(chosen[0].tags));
    kindBox.onchange = () => ((kindSaid = true), drawFields(), wordsLabel());
    const fill = t => t && fieldsNow().forEach(f => { const v = t[catalog.tagFor(kindNow(), f)]; if (v && !inputOf(f).value) (inputOf(f).value = v), (inputOf(f).dataset.filled = "1"); });
    const body = h("textarea", { name: "body", rows: 4 });
    const tg = tagFields([], { text: () => body.value, space: space?.id ?? null, domain: spec.domain, fold: false });
    body.addEventListener("input", tg.look);
    let who = null;
    const whoBox = h("div", { style: "display:contents" });
    // WHO WILL SEE IT is chosen beside the button that publishes it, and nowhere else (owner 12-29: "When do user select
    // visibility? I don't see it selectable there"); who may comment and vote is with the other details.
    const seen = h("div", { style: "display:contents" });
    async function seenAs(as) {
      who = outside ? audience.fixed("public") : await audience.picker({ space, kind: spec.kind, ...as });
      whoBox.replaceChildren(who.more ?? "");
      seen.replaceChildren(who.seen);
    }
    await seenAs({ initial });
    const keep = h("input", { type: "checkbox", name: "keep", className: "cw-switch" });
    // (A FLAC's own sound, offered beside the smaller versions: said only where one is chosen.)
    const lossless = h("input", { type: "checkbox", name: "lossless", className: "cw-switch" });
    const losslessBox = h("div", { hidden: true });
    const drawLossless = () => {
      const flacs = chosen.filter(x => x.tags?.flac);
      losslessBox.hidden = !flacs.length && !lossless.checked;
      const more = flacs.reduce((n, x) => n + x.file.size, 0);
      losslessBox.replaceChildren(setting("Offer it lossless too", `Listeners can choose the full FLAC sound.${more ? ` Uploads about ${size(more)} more.` : ""}`, lossless));
    };
    // Its TIMED TEXT: files, listed as they are added.
    const subs = [];
    const subsName = () => (kinds.attachLabel("caption", kindNow()));
    const subsList = h("div", { className: "subs" });
    const subsIn = h("input", { type: "file", name: "subs", accept: ".vtt,.srt,.lrc,text/vtt", multiple: true, onchange: e => (subs.push(...e.target.files), (e.target.value = ""), drawSubs()) });
    const subsWord = h("b", {});
    const subsAdd = h("span", {});
    const wordsLabel = () => ((subsWord.textContent = subsName()), (subsAdd.textContent = `Add ${subsName().toLowerCase()}`));
    const drawSubs = () => subsList.replaceChildren(...subs.map(s => h("span", { className: "sub" }, icon("file"), h("span", { textContent: s.name }), h("button", { type: "button", className: "cw-btn icon", ariaLabel: `Remove ${s.name}`, onclick: () => (subs.splice(subs.indexOf(s), 1), drawSubs()) }, icon("close")))));
    drawFields();
    wordsLabel();
    // FOR A REQUEST (`requests`: an item): what it asks for is said already — its kind, its fields, its title.
    const want = asked && ks.includes(asked.meta?.of) ? asked : null;
    if (want) {
      kindBox.querySelector(`[value="${want.meta.of}"]`).checked = kindSaid = true;
      for (const f of kinds.of(want.meta.of).fields) if (typeof want.meta[f] === "string") inputOf(f).value = want.meta[f];
      tg.rating.set(kinds.ratingOf(want));
      drawFields();
      wordsLabel();
    }

    // WHAT WAS CHOSEN, SEEN: played, shown, or its cover — another cover chosen on it.
    function preview(x) {
      if (!x.file) return missing(x);
      const { stage, draw } = stageOf(x, spec.domain);
      // A VIDEO's COVER, from its own pictures (read once, however often this is drawn): the one it has is the first of them.
      const from = spec.domain === "video" ? (x.from ??= covers.field({ read: () => covers.ofFile(x.file), pick: c => ((x.cover = c), (x.picked = true), pictured(x), keepSoon()) })) : null;
      const has = () => {
        if (from && x.thumb && !x.first) (x.first = true), from.add(x.thumb, null, !x.picked && !x.cover);
        if (from && x.cover && !x.picked) (x.picked = true), from.add(x.cover, x.cover);
      };
      x.redraw = () => (draw(), has());
      x.redraw();
      const cover = spec.domain === "image" ? null : h("label", { className: "cw-btn" }, h("input", { type: "file", name: "cover", accept: "image/*", onchange: async e => {
        const c = e.target.files[0];
        const t = c && (await (await ctx.require("image-studio")).thumbnail(c));
        if (c && !t) return say(`${c.name} could not be used as a cover. Try another image.`);
        if (t) (say(""), (x.cover = t), (x.picked = true), pictured(x), from?.add(t, t), keepSoon());
      } }), icon("image"), from ? "Upload your own" : "Change cover");
      const files_ = h("p", { className: "s" }, h("b", { textContent: x.file.name }), h("br"), x.facts);
      if (from) return h("aside", {}, stage, files_, file ? null : h("div", { className: "row" }, again()), h("section", { style: "gap:var(--cw-space-2)" }, h("div", { className: "row" }, h("b", { textContent: "Thumbnail" }), cover), from.el));
      return h("aside", {}, stage, spec.domain === "audio" ? h("audio", { src: x.url, controls: true, preload: "metadata" }) : null, files_, h("div", { className: "row" }, cover, file ? null : again()));
    }
    // …A DRAFT's, whose file has to be chosen again: which one, and how much of it is there already.
    function missing(x) {
      const d = x.was;
      const src = x.cover ?? x.thumb;
      return h("aside", {},
        src ? h("div", { className: `stage ${spec.domain}` }, h("img", { src, alt: "" })) : null,
        h("div", { className: "anew" },
          h("b", { textContent: d.begun ? "Choose the file again to go on" : "Choose the file again" }),
          sofar,
          picker([icon("upload"), "Choose the file"], "cw-btn primary"),
          h("p", { className: "s", textContent: "Your browser cannot open it by itself." })));
    }
    // (HOW MUCH IS THERE for who sees it as chosen now: a file for everyone and one for some are sent as different pieces.)
    const sofar = h("div", { className: "sofar" });
    function saySofar() {
      const d = chosen.length === 1 && !chosen[0].file ? chosen[0].was : null;
      if (!d) return;
      const at = outside ? d.sent : (d.sents[who.value()] ?? d.sents.other);
      const lost = !at && Object.values(d.sents).some(Boolean);
      sofar.replaceChildren(
        h("p", { className: "s" }, h("b", { textContent: d.name }), h("br"), `${size(d.size)}${at ? ` · ${Math.round(at * 100)}% is already sent` : ""}`),
        ...(at ? [h("div", { className: "bar" }, h("i", { style: `width:${Math.round(at * 100)}%` })), h("p", { className: "s", textContent: "Only what is missing is sent." })] : []),
        ...(lost ? [h("p", { className: "s again", textContent: "With this choice of who sees it, the file is sent again from the start." })] : []));
    }
    const again = () => (many ? picker([icon("plus"), "Add more"], "cw-btn") : picker([icon("undo"), "Choose another"], "cw-btn"));
    // SEVERAL: each with its title, a way out.
    const several = () =>
      h("section", {}, h("div", { className: "row" }, h("h2", { textContent: `${chosen.length} ${own}s` }), again()), h("div", { className: "list" }, ...chosen.map(x => h("div", { className: "one" }, x.pic, h("div", {}, x.title, h("span", { className: "s" }, x.facts)), h("button", { type: "button", className: "cw-btn icon", ariaLabel: `Remove ${x.file.name}`, onclick: () => (thrown([x]), URL.revokeObjectURL(x.url), chosen.splice(chosen.indexOf(x), 1), details()) }, icon("close"))))));
    const go = h("button", { className: "cw-btn primary big go" });
    const whoIs = () => (outside ? "Everyone (public)" : (who.sel.selectedOptions[0]?.textContent ?? ""));
    // WHETHER IT IS PUBLISHED, and who sees it or will: `el.status`, which the page this form is on has beside its title.
    const status = (el.status = h("span", { hidden: true, role: "status" }));
    // (Who sees it: the choice below says it, and once it is published this does — never both, owner 12-29.)
    const showStatus = (is, who) => ((status.hidden = !is), is ? status.replaceChildren(theme.status(is, who)) : status.replaceChildren());
    const saySeen = () => (saySofar(), el.dataset.at === "details" && showStatus("draft"));
    // (Kept at once, not after a pause: what is opened next must never be seen by more than chosen last.)
    seen.addEventListener("change", () => setTimeout(() => (saySeen(), many && (clearTimeout(soon), ctx.background("publisher: draft", keepNow())))));
    // KEPT AS IT IS FILLED IN: a draft of each, in Studio, from the moment its file is chosen (`publishing`).
    const kept = h("span", { className: "s" });
    let soon = null;
    const keepSoon = () => many && el.dataset.at === "details" && (clearTimeout(soon), (soon = setTimeout(() => ctx.background("publisher: draft", keepNow()), 800)));
    async function keepNow() {
      const xs = chosen.filter(x => x.file || x.was);
      if (!xs.length || el.dataset.at !== "details" || who.value() === "list:new") return;
      const slow = setTimeout(() => (kept.textContent = "Saving the draft…"), 500);
      // (Named before it is saved: Publish then goes on with the same draft, and waits for no save. 12-30: beside a silent node
      // one took minutes, and the button seemed dead.)
      xs.forEach(x => (x.draft ??= `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`));
      const ids = await ctx.optional("publisher: draft", publishing.saveDraft(jobsOf(xs)), () => null);
      clearTimeout(slow);
      kept.textContent = ids ? "Kept as a draft in Studio" : "";
    }
    el.addEventListener("input", keepSoon);
    el.addEventListener("change", keepSoon);
    function details() {
      if (!chosen.length) return pick();
      el.dataset.at = "details";
      saySeen();
      const one = chosen.length === 1 ? chosen[0] : null;
      go.textContent = one ? (one.was?.begun ? "Continue upload" : "Publish") : `Publish ${chosen.length} ${own}s`;
      if (one) one.title.name = "title";
      drawLossless();
      drawFields();
      el.replaceChildren(
        h("p", { className: "s" }, `${kinds.FADES} `, theme.relyOn()),
        h("div", { className: `cols${one ? "" : " wide"}` },
          h("div", { className: "main" },
            one ? h("section", {}, field("Title", one.title), field("Description", body)) : several(),
            one?.file && av ? look.planned(one.file, [keep, lossless], () => ({ keepOriginal: keep.checked, lossless: lossless.checked })) : null,
            h("section", {}, one ? null : h("h2", { textContent: "For all of them" }), h("div", { className: "f" }, h("b", { textContent: "What it is" }), kindBox), fieldsBox, h("div", { className: "f" }, h("b", { textContent: "Tags" }), tg.box, h("span", { className: "s", textContent: "Separate them with commas." })), one && av ? h("div", { className: "f" }, subsWord, subsList, h("label", { className: "cw-btn add" }, subsIn, icon("plus"), subsAdd), h("span", { className: "s", textContent: `${spec.domain === "audio" ? ".vtt, .srt or .lrc" : ".vtt or .srt"}, one file for each language. You can add them later too.` })) : null),
            h("section", {}, h("div", { className: "f" }, h("b", { textContent: "Content rating" }), tg.rating.el), whoBox, h("div", {}, losslessBox, av ? setting("Keep the original file", "Uses more storage. A newer format can be made from it later.", keep) : null)),
          ),
          one ? preview(one) : null,
        ),
        h("div", { className: "foot" }, said, seen, go, h("button", { type: "button", className: "cw-btn big", textContent: chosen.some(x => x.was) ? "Later" : "Cancel", onclick: () => (clearTimeout(soon), chosen.some(x => x.was) && keepNow(), thrown(chosen.filter(x => !x.was)), letGo(), onCancel ? onCancel() : pick()) }), kept, h("p", { className: "s all", textContent: `${one ? "It is" : "They are"} published automatically when the upload finishes.` })),
      );
      keepSoon();
    }

    const thumbs = new Map();
    const look = av ? await ctx.require("parts-look") : null;
    const { rowOf, clear } = linesOf({ domain: spec.domain, publishing, look, thumbs });
    let ids = []; // those begun here
    const jobsBox = h("div", { className: "jobs" });
    const heading = h("h2", {});
    const note = h("p", { className: "s" });
    const after = h("div", { className: "row" });
    let ended = false;
    async function moved(list) {
      const shown = list.filter(j => ids.includes(j.id) || (many && j.domain === spec.domain && j.state !== "done"));
      const els = shown.map(rowOf);
      if (els.length !== jobsBox.children.length || els.some((x, i) => jobsBox.children[i] !== x)) jobsBox.replaceChildren(...els);
      if (el.dataset.at !== "going") return;
      const left = shown.filter(j => ["running", "waiting"].includes(j.state)).length;
      const failed = shown.filter(j => j.state === "failed").length;
      const n = shown.length;
      heading.textContent = left ? (n > 1 ? `Uploading ${left} of ${n}` : "Uploading") : failed ? (n > 1 ? `${failed} of ${n} not published` : "Not published") : n > 1 ? "All published" : "Published";
      heading.hidden = n === 1 && status.isConnected; // (said beside the title)
      const paused = shown.find(j => j.paused)?.paused; // (by the browser, in the background: `awake`)
      note.textContent = left ? `${n > 1 ? "They are" : "It is"} published automatically ${av ? `as soon as the smallest quality ${n > 1 ? "of each " : ""}is up, and the others are added after it` : "when the upload finishes"}. You can use other apps meanwhile, but keep this browser tab open.${paused ? ` ${paused}.` : ""}${theme.sleeps || (paused ? " To keep it going there, bring this tab to the front, or tell the browser never to put this site to sleep." : "")}` : "";
      note.hidden = !left;
      showStatus(left ? "uploading" : failed ? "failed" : "published", !left && !failed && new Set(shown.map(j => j.who)).size === 1 ? shown[0].who : null);
      after.hidden = !!left;
      if (onPublished && !ended && ids.length && ids.every(id => shown.find(j => j.id === id)?.state === "done")) {
        ended = true;
        onPublished(await publishing.result(ids[0]));
      }
    }
    // (Asked of the page as this element is there: gone, no longer told.)
    const stop = await publishing.onChange(l => (el.isConnected || !el.dataset.seen ? ctx.background("publisher: moved", moved(l)) : stop?.()));
    function going() {
      el.dataset.at = "going";
      after.replaceChildren(onCancel ? h("button", { type: "button", className: "cw-btn", textContent: "Close", onclick: () => onCancel() }) : h("button", { type: "button", className: "cw-btn primary", textContent: "Upload more", onclick: () => ((ids = []), pick()) }));
      el.replaceChildren(h("section", { className: "going" }, heading, jobsBox, note, after));
    }
    function pick() {
      el.dataset.at = "pick";
      showStatus(null);
      el.replaceChildren(...(want ? [h("p", { className: "s" }, "For a request: ", h("b", { textContent: want.title }), ". Its details are filled in once you choose the file.")] : []), drop, said, jobsBox);
      ctx.background("publisher: jobs", refresh());
    }
    async function refresh() {
      const l = await publishing.list();
      l.forEach(j => j.thumb && thumbs.set(j.id, j.thumb));
      await moved(l);
    }

    const send = async () => {
      await Promise.all(chosen.map(x => x.ready));
      clearTimeout(soon);
      const jobs = jobsOf(chosen);
      ids = await publishing.begin(jobs);
      ids.forEach((id, i) => jobs[i].cover ?? jobs[i].thumb ? thumbs.set(id, jobs[i].cover ?? jobs[i].thumb) : null);
      going();
      // (The next ones start with clean details.)
      letGo();
      subs.splice(0);
      drawSubs();
      body.value = tg.tags.value = kept.textContent = "";
      held.forEach(i => (i.value = ""));
      clear();
      await refresh();
    };
    function jobsOf(xs) {
      const kind = kindNow();
      const tags = tg.value();
      const one = chosen.length === 1;
      const meta = { ...Object.fromEntries(fieldsNow().map(f => [f, inputOf(f).value.trim()]).filter(([, v]) => v)), ...(tags.length ? { tags } : {}), ...(who.level() ? { level: who.level() } : {}) };
      return xs.map(x => ({
        draft: x.draft,
        file: x.file ?? x.was?.stands,
        domain: spec.domain,
        space,
        outside,
        audience: outside ? "public" : who.value(),
        who: whoIs(),
        write: outside ? null : who.write(),
        kind,
        title: x.title.value.trim(),
        body: one ? body.value : "",
        meta,
        thumb: x.thumb,
        cover: x.cover,
        book: x.about,
        subtitles: one ? [...subs] : [],
        keepOriginal: keep.checked,
        lossless: lossless.checked,
        app,
        page,
      }));
    }
    let sending = false;
    el.onsubmit = async e => {
      e.preventDefault();
      if (sending || el.dataset.at !== "details") return;
      if (chosen.some(x => !x.file)) return say("Choose its file first."), el.querySelector(".anew input[type=file]")?.focus();
      const empty = chosen.find(x => !x.title.value.trim());
      if (empty) return say("Give it a title first."), empty.title.focus();
      sending = go.disabled = true;
      say("");
      try {
        await send();
      } catch (err) {
        say(ctx.say(err));
      } finally {
        sending = go.disabled = false;
      }
    };
    if (was) await back(was);
    else if (draft) say("This draft is not here any more: published, or deleted.");
    if (file) add([file]);
    if (!chosen.length) pick();
    el.dataset.seen = "1";
    return el;
  }

  // THE FORM — the ONE way in, wherever it is made: its app's page (`form`, in place) or an editor (`dialog`, over the
  // post being written). `file`: given (an editor's), else picked here.
  async function form({ domain, file = null, space = null, initial = null, app = null, onPublished = null, onCancel = null, many = false, page = null, asked = null, draft = null } = {}) {
    if (!file && kinds.written().includes(domain)) return written({ domain, space, initial, app: app ?? domain, onPublished, onCancel });
    const spec = kinds.media().find(m => m.domain === (domain ?? kinds.mediaOf(file?.type)?.domain));
    if (!spec) throw new Error("not a kind that is published");
    return upload({ spec, file, space, initial, app, onPublished, onCancel, many, page, asked, draft });
  }
  // THE FORM OVER AN EDITOR: published ({ item, ref, title }) or cancelled (null). No file: a NEW item of `domain`
  // (Insert's New: written, or a file picked in the form).
  function dialog(file, { domain = null, space = null, initial = null, app = null } = {}) {
    return new Promise(async resolve => {
      const d = h("dialog", { className: "cw-pub-dlg" });
      const end = v => (d.close(), d.remove(), resolve(v));
      d.addEventListener("cancel", e => (e.preventDefault(), end(null)));
      const named = file ? `Publish ${file.name}` : `New ${(kinds.media().find(m => m.domain === domain)?.label ?? kinds.of(kinds.inDomain(domain)[0])?.label ?? domain).toLowerCase()}`;
      try {
        d.append(h("h3", { textContent: named }), await form({ file, domain, space, initial, app, onPublished: end, onCancel: () => end(null) }));
      } catch (e) {
        return resolve(Promise.reject(e));
      }
      document.body.append(d);
      d.showModal();
    });
  }
  return { form, dialog, tagFields };
}
