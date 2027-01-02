// ATTACHMENTS, a component: FILES on an item (a message, a post, a mail) — picked with 📎: a file from this device
// (sent at once, with its progress, and listed in Drive: every upload is), or one ALREADY in Drive (yours, or the
// space's: its reference given, nothing sent again); the item waits for them. And SHOWN: an image as its thumbnail (made by `image-studio` when picked, kept in the
// reference: a list never downloads the image), opened full on a click; any other file as its name and size, with
// Download. The bytes are `files`' (sealed, coded, raced); the reference rides in the item, so who reads the item
// reads its files — and nobody else.
//
//   const att = await ctx.require("attachments");
//   const pick = att.picker({ space, public, audience, open })   // audience: () => the item's (`items.uploadPlace` decides
//                                                // where its uploads go); else space + public as given
//                                                // { el, files(): [ref], busy(): bool, clear(), onChange(fn),
//                                                //   addFiles([File]), take(ref), preset([ref]), onReady(fn(ref, File|null)) }
//                                                // public: a boolean, or a function asked when each file is picked
//   host.append(att.show(item.files))            // nothing for none
// WHAT IS ASKED before private files are for anyone (`picker`'s `sure`, Share's "Who sees it").
const goesPublic = names => {
  const [one, two] = names.map(n => `“${n}”`);
  const all = names.length === 1 ? one : names.length === 2 ? `${one} and ${two}` : `${one}, ${two} and ${names.length - 2} more`;
  return `${all} ${names.length === 1 ? "is" : "are"} private now. Anyone will be able to open ${names.length === 1 ? "it" : "them"}.`;
};
// WHAT ONE ROW HOLDS (pure): an item with its files is one row of at most 65,536 bytes, its words and its seal in it too.
// `ROOM`: characters its small files and its pictures' previews take of it together; `SMALL`: of those, the small files.
// Sealed mail and a form's answers are written at twice their length: `SEALED_ROOM` for a mail; none for an answer, whose
// fields each have files of their own.
export const ROOM = 40 * 1024;
export const SEALED_ROOM = 26 * 1024;
const SMALL = 24 * 1024;
const textOf = size => Math.ceil(size / 3) * 4;
// Whether one more of `size` bytes may ride in the row with those there (`held`: their sizes); else it is stored by itself.
export const rides = (held, size, room = ROOM) => held.reduce((n, s) => n + textOf(s), 0) + textOf(size) <= Math.min(SMALL, room);
// The files with as many PREVIEWS as there is room for, in their order: a picture without one is read whole as it comes
// into view. (12-30: four photos in one message were over the limit by their previews alone.)
export function light(refs, room = ROOM) {
  let left = room - refs.reduce((n, r) => n + (r.inline?.length ?? 0), 0);
  return refs.map(r => {
    if (!r.preview || r.preview.length <= left) return (left -= r.preview?.length ?? 0), r;
    const { preview: _, ...rest } = r;
    return rest;
  });
}
export async function start(ctx) {
  const [files, drive, kinds] = await Promise.all(["files", "drive-store", "kinds"].map(n => ctx.require(n)));
  const style = document.createElement("style");
  style.textContent = `@layer components {

    .cw-att-pick { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
    .cw-att-pick > button.clip { border: 0; background: none; font-size: var(--cw-text-lg); cursor: pointer; padding: 2px 4px; color: var(--cw-muted); }
    .cw-att-pick > button.clip:hover { color: var(--cw-fg); }
    .cw-att-chip { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-pill);
      padding: 2px 4px 2px 8px; font-size: var(--cw-text-xs); max-width: 260px; background: var(--cw-surface); }
    .cw-att-chip .n { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .cw-att-chip .p { color: var(--cw-muted); }
    .cw-att-chip.err { border-color: var(--cw-danger); color: var(--cw-danger); }
    .cw-att-chip button { border: 0; background: none; cursor: pointer; color: var(--cw-muted); padding: 0 2px; }
    .cw-att { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 180px)); gap: var(--cw-space-2); margin-top: 6px; }
    .cw-att-pick { position: relative; }
    .cw-att-menu { position: absolute; bottom: 100%; left: 0; z-index: 5; display: grid; background: var(--cw-surface); border: 1px solid var(--cw-line);
      border-radius: var(--cw-radius-sm); box-shadow: var(--cw-shadow-lg); padding: 4px; min-width: 160px; }
    .cw-att-menu[hidden] { display: none; }
    .cw-att-menu button, .cw-att-menu .cw-att-file { font: inherit; text-align: left; border: 0; background: none; color: var(--cw-fg); padding: 6px 10px; cursor: pointer; border-radius: var(--cw-radius-sm); white-space: nowrap; }
    .cw-att-menu .cw-att-file:hover { background: var(--cw-hover); }
    .cw-att-file { position: relative; display: block; }
    .cw-att-file input { position: absolute; width: 1px; height: 1px; opacity: 0; overflow: hidden; pointer-events: none; }
    .cw-att-menu button:hover { background: var(--cw-hover); }
    .cw-att-full { border: 0; padding: 0; background: transparent; max-width: 96vw; max-height: 96vh; }
    .cw-att-full::backdrop { background: rgba(0, 0, 0, .8); }
    .cw-att-full img, .cw-att-full video { max-width: 96vw; max-height: 92vh; display: block; }
    .cw-att-full p { color: #fff; margin: 8px 0 0; font-size: var(--cw-text-sm); }
}`;
  document.head.append(style);
  const theme = await ctx.require("theme");
  const { h, icon, size: sizeOf } = theme;
  const isImage = r => kinds.mediaOf(r)?.domain === "image";

  // `media`: a video or an audio goes through the media pipeline (`video-studio`: streamed, its poster or album cover,
  // its length, its video id — what its subtitles, lyrics and transcripts are found by), as in Videos and Audio.
  // `publish`: a NEW image, video or audio uploaded here becomes an ITEM of its kind by the one path (`publisher`, the
  // same as its app's upload page) — for whom the item being written is; one taken from Drive is an item already.
  // (A conversation's files — a message, a mail — stay its own: no `publish`.)
  // A LINE THAT PICKS FILES: a <label> around its own file input — the browser opens its chooser on the click itself
  // (no script calling `input.click()` on a hidden input, which Safari ignores, in a sandboxed frame above all).
  // `onFiles(files)` when some are chosen; `after()` once clicked (a menu closing).
  function fileButton(text, { accept = "", onFiles, after = () => {} } = {}) {
    const input = h("input", { type: "file", multiple: true, accept, tabIndex: -1 });
    input.onchange = () => {
      const fs = [...input.files];
      input.value = "";
      if (fs.length) onFiles(fs);
    };
    return h("label", { className: "cw-att-file", onclick: () => setTimeout(after) }, text, input);
  }

  // A MENU opened beside its button: on the side with more room (above or below), never past the screen — as tall as
  // that side allows, scrolling within. Every attach and insert menu opens through it.
  // A MENU placed in the WINDOW by its anchor (fixed: never clipped by a card or a list that hides what spills out),
  // above or below it — wherever there is more room under the top bar — and within the window's width.
  function fitMenu(menu, anchor = menu.parentElement) {
    const r = anchor.getBoundingClientRect();
    const top = Math.max(0, document.querySelector(".bar")?.getBoundingClientRect().bottom ?? 0);
    const above = r.top - top - 8;
    const below = innerHeight - r.bottom - 8;
    const up = above > below;
    Object.assign(menu.style, { position: "fixed", top: up ? "auto" : `${r.bottom + 4}px`, bottom: up ? `${innerHeight - r.top + 4}px` : "auto", maxHeight: `${Math.max(120, up ? above : below)}px`, overflowY: "auto", boxSizing: "border-box", zIndex: "80" });
    // Within the window's width: its left by the anchor, moved in when it would spill out.
    menu.style.left = "0px";
    menu.style.right = "auto";
    const w = menu.offsetWidth;
    menu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
  }
  // A placed menu follows nothing: closed when the page scrolls under it.
  addEventListener("scroll", e => document.querySelectorAll(".cw-att-menu, .cw-reacts .pick").forEach(m => m.style.position === "fixed" && !m.hidden && !m.contains(e.target) && (m.hidden = true)), true);
  // SMALL FILES IN THE ROW, as many as fit (`rides`), of one picker's `items`: `holds` is what each takes, counted as it is
  // added, so that several at once are counted together. `fitted`: one that came whole (its own item's, one in Drive)
  // past that is stored by itself.
  const inRow = (items, room, app) => {
    const fits = (size, but = null) => rides(items.filter(i => i !== but).map(i => i.holds ?? 0), size, room);
    const claim = (it, size) => ((it.holds = fits(size, it) ? size : 0), fits(size, it));
    async function fitted(it, ref, at) {
      if (!ref.inline || claim(it, ref.size)) return ref;
      const { inline: _, ...rest } = ref;
      return { ...rest, ...(await files.put(new File([await files.get(ref)], ref.name, { type: ref.type }), { space: at.space, public: at.public, app, inline: false })) };
    }
    return { claim, fitted };
  };
  function picker({ space = null, public: pub = false, audience = null, open: willOpen = null, from = null, media = false, publish = false, room = ROOM } = {}) {
    // WHERE AN UPLOAD GOES: the item's audience given (`audience()`, the picker's value) — where the item will live, the
    // one rule (`items.uploadPlace`: a whole space's item in it, a narrower one your own first); else as named.
    const uploadAt = async () => (audience ? (await ctx.require("items")).uploadPlace({ board: space && space.kind !== "account" ? space.id : null, audience: audience() }) : { space, public: typeof pub === "function" ? !!pub() : pub });
    const chips = h("span", { className: "cw-att-pick" });
    // 📎: this device, or Drive.
    const menu = h("span", { className: "cw-att-menu", hidden: true },
      fileButton("From this device", { onFiles: fs => fs.forEach(f => add(f)), after: () => (menu.hidden = true) }),
      h("button", { type: "button", textContent: "From Drive", onclick: () => ((menu.hidden = true), fromDrive()) }),
    );
    const el = h("span", { className: "cw-att-pick" }, h("button", { type: "button", className: "clip", title: "Attach files", ariaLabel: "Attach files", onclick: () => ((menu.hidden = !menu.hidden), menu.hidden || fitMenu(menu)) }, icon("clip")), menu, chips);
    // The menu closes on a click anywhere outside it (and its clip).
    document.addEventListener("pointerdown", e => {
      if (el.isConnected && !menu.hidden && !el.contains(e.target)) menu.hidden = true;
    });
    const items = []; // { file, ref, busy, error, chip, asked, below: attached under the text, by 📎 or by an earlier version }
    let inText = null; // (a text's own picker: whether a file is in it now)
    const changed = [];
    const tell = () => changed.forEach(f => f());
    const sent = []; // sent, not listed in Drive yet: listed together once none is on its way (one write for them all)
    const readied = []; // told each file once it is ready: (ref, the File it came from, or null from Drive; attached: a card)
    // (Where there is a text it goes into it, and its chip is done with; else it stays below, by its chip.)
    const told = (it, file, attached) => (readied.forEach(f => f(it.ref, file, attached)), below(it, !inText || (!!it.was && !!it.below)));
    const below = (it, on) => ((it.below = on), it.chip.remove(), on && chips.append(it.chip), tell());
    const row = inRow(items, room, from?.app ?? null);
    const kept = () => items.filter(i => i.ref && (i.below || !inText || inText(i.ref)));
    const chipOf = (it, name, end) => h("span", { className: "cw-att-chip" }, h("span", { className: "n", textContent: name, title: name }), end, h("button", { type: "button", title: "Remove", textContent: "✕", onclick: () => (it.busy || it.error || !inText ? items.splice(items.indexOf(it), 1) : null, (it.was = false), below(it, false)) }));
    // WHETHER ANYONE READS what this goes in, as it is chosen now (`open()`: once published, where a draft is kept private).
    const publicNow = () => (willOpen ? !!willOpen() : audience ? audience() === "public" : typeof pub === "function" ? !!pub() : !!pub);
    const placeNow = () => (space && space.kind !== "account" ? space : null);
    // FROM DRIVE (`insert-panel`): one of this person's uploads, or of a space's Drive, attached as its reference (ready at
    // once, nothing sent again): the item's readers read it. Or a file from this device, dropped there.
    async function fromDrive() {
      const at = placeNow();
      const got = await (await ctx.require("insert-panel")).open({ attach: true, isPublic: publicNow(), place: at && { id: at.id, name: at.name } });
      if (got?.files) got.files.forEach(f => add(f));
      if (got?.ref) take(got.ref, got.asked);
    }
    // WHAT WAS ON IT ALREADY (`preset`): in its text, or below it as a version before put them.
    const sort = () => inText && items.forEach(i => i.was && below(i, !inText(i.ref)));
    // BEFORE IT IS MADE (or saved): asked once about each file that went in while this was not for anyone, and now is —
    // one uploaded here or one of Drive's alike. (Asked already where it was chosen for something public: `asked`.)
    async function sure(anchor) {
      const left = publicNow() ? kept().filter(i => !i.asked) : [];
      if (!left.length) return true;
      if (!(await theme.ask(anchor, { text: goesPublic(left.map(i => i.ref.name)), ok: "Make public" }))) return false;
      left.forEach(i => (i.asked = true));
      return true;
    }
    // A file from ANOTHER space's Drive is adopted where an upload would go (`uploadAt`: the item's place, or yours for
    // a narrower audience — `submit` puts it where the item goes): who reads it is who reads the item.
    function take(ref, asked = false, attached = false) {
      uploadAt()
        .then(async at => row.fitted({}, await files.adopt(ref, at.space, { app: from?.app ?? null, pub: at.public }), at))
        .then(r => ready(r, { asked, attached }), e => ctx.failed("attachments", e, `${ref.name}: ${e.message ?? e}`));
    }
    function ready(ref, { quiet = false, asked = false, attached = false } = {}) {
      // (On it already: put in the text again, attached once.)
      const had = items.find(i => i.ref && (i.ref.root ?? i.ref.inline) === (ref.root ?? ref.inline));
      if (had) return (had.asked ||= asked), void (quiet || told(had, null, attached));
      const it = { file: null, ref, busy: false, error: null, asked, was: quiet, holds: ref.inline ? ref.size : 0 };
      it.chip = chipOf(it, ref.name, h("span", { className: "p", textContent: sizeOf(ref.size) }));
      items.push(it);
      if (quiet) below(it, true);
      else told(it, null, attached);
    }
    function add(file, attached = false) {
      const it = { file, ref: null, busy: true, error: null, asked: publicNow() };
      const pct = h("span", { className: "p", textContent: "0%" });
      it.chip = chipOf(it, file.name, pct);
      chips.append(it.chip);
      items.push(it);
      tell();
      // (The same file on it already — attached and displayed, or sent twice: kept once.)
      const arrived = () => {
        const had = items.find(i => i !== it && i.ref && (i.ref.root ?? i.ref.inline) === (it.ref.root ?? it.ref.inline));
        if (had) items.splice(items.indexOf(it), 1), it.chip.remove(), (had.asked ||= it.asked);
        // (Taken off while it was on its way: it is not wanted.)
        if (had || items.includes(it)) told(had ?? it, file, attached);
      };
      (async () => {
        // A MEDIA file goes to its domain's MAKER (`kinds`: an image's thumbnail, a video's or an audio's renditions —
        // the same as its app's); anything else as it is.
        const m = kinds.mediaOf(file.type);
        const at = await uploadAt();
        const inline = row.claim(it, file.size);
        const opts = { space: at.space, app: from?.app, public: at.public, inline, onProgress: e => (pct.textContent = [e.stage === "uploading" ? "" : e.stage, theme.sentOf(e.done, e.size), `${Math.round((e.p || 0) * 100)}%`].filter(Boolean).join(" · ")) };
        // PUBLISHED: the one upload form over the editor (`publisher.dialog`: kind, title, fields, who sees it — for whom
        // the item being written is, to start) — cancelled, nothing is sent and the file leaves the editor.
        if (m?.maker && publish) {
          pct.textContent = "publishing…";
          const done = await (await ctx.require("publisher")).dialog(file, { space: space && space.kind !== "account" ? space : null, initial: opts.public ? "public" : space && space.kind !== "account" ? "members" : "private", app: from?.app });
          if (!done) {
            items.splice(items.indexOf(it), 1);
            it.chip.remove();
            return;
          }
          it.ref = { ...(await row.fitted(it, done.ref, at)), name: file.name };
          // (Its own item may be for fewer than what it is put in.)
          if (it.asked && done.item) it.asked = !!(await ctx.optional("attachments: placeOf", (await ctx.require("items")).placeOf(done.item), () => null))?.public;
          pct.textContent = sizeOf(file.size);
          arrived();
          return;
        }
        const ref = m?.maker
          ? await (await ctx.require(m.maker)).make(file, opts)
          : await drive.upload(file, { space: at.space, from, public: opts.public, inline, onProgress: e => (pct.textContent = e.phase === "reading" ? "reading…" : `${theme.sentOf(e.done, e.size)} · ${Math.round((100 * e.done) / Math.max(1, e.size))}%`) });
        it.ref = { ...ref, name: file.name };
        if (!ref.inline) it.holds = 0;
        sent.push(it.ref);
        pct.textContent = sizeOf(file.size);
        arrived();
      })()
        .catch(e => {
          it.error = e.message ?? String(e);
          it.chip.classList.add("err");
          pct.textContent = "not sent";
          it.chip.title = it.error;
        })
        .finally(() => {
          it.busy = false;
          tell();
          if (sent.length && !items.some(i => i.busy)) ctx.background("attachments: listed in Drive", drive.note(sent.splice(0), { app: from?.app ?? null, space: placeNow()?.id ?? null }));
        });
    }
    return {
      el,
      files: () => light(kept().map(i => i.ref), room),
      // (…and those taken out of the text since: an undo puts one back.)
      all: () => items.filter(i => i.ref).map(i => i.ref),
      chips,
      // THE TEXT these go into: `f(ref)`, whether one is in it now.
      within: f => ((inText = f), sort()),
      sort,
      busy: () => items.some(i => i.busy),
      failed: () => items.some(i => i.error),
      clear: () => (items.splice(0), chips.replaceChildren(), tell()),
      onChange: f => changed.push(f),
      // Files sent from elsewhere (the editor's 🖼); files already on the item (an edit: listed, nothing sent again);
      // told when each file is ready.
      addFiles: (list, attached = false) => list.forEach(f => add(f, attached)),
      fromDrive,
      take,
      // Where what is attached goes: the space, and whether it is public now (a new item made from the editor goes there).
      where: () => ({ space, public: publicNow() }),
      // (`asked`: they are open to anyone already, or were asked about when the draft was saved.)
      preset: (refs, asked = publicNow()) => (refs ?? []).forEach(r => ready(r, { quiet: true, asked })),
      sure,
      onReady: f => readied.push(f),
    };
  }

  // Open a file full: a MEDIA file in a dialog by its domain's VIEWER (`kinds`: an image drawn, a video or an audio
  // by `media-view` — the one player, streamed, as in its app); anything else saved.
  async function openFull(ref, note, item = null) {
    const m = kinds.mediaOf(ref);
    // Counted for its ITEM (`usage.trackItem`).
    if (item) ctx.background("attachments: ctx.require", ctx.require("usage").then(u => u.trackItem(item, [ref])));
    const show = (media, url = null) => {
      const d = h("dialog", { className: "cw-att-full" }, media, h("p", { textContent: m && m.view !== "image" ? kinds.fileTitle(ref) : `${ref.name} · ${sizeOf(ref.size)}` }));
      d.addEventListener("click", e => e.target === d && d.close());
      d.addEventListener("close", () => (d.remove(), url && URL.revokeObjectURL(url)));
      document.body.append(d);
      d.showModal();
    };
    if (m && m.view !== "image") return show((await ctx.require(m.view)).create({ file: ref, cover: false }).el);
    note.textContent = "Loading…";
    try {
      const blob = await files.get(ref, { onProgress: e => (note.textContent = `Loading ${Math.round((100 * e.done) / Math.max(1, e.size))}%`) });
      note.textContent = "";
      if (m) {
        const url = URL.createObjectURL(blob);
        show(h("img", { src: url, alt: ref.name }), url);
      } else {
        await ctx.save(ref.name, blob);
      }
    } catch (e) {
      note.textContent = ctx.say(e);
    }
  }

  // SAVE TO DRIVE: a file someone shared, made yours — listed at once, copied into your space in the background (so
  // it stays yours whoever leaves where it came from).
  const saveButton = (r, note) =>
    h("button", {
      type: "button",
      className: "save",
      title: "Save to your Drive",
      textContent: "Save to Drive",
      onclick: e => files.adopt(r, null, { app: "drive" }).then(ref => drive.add(ref, { from: { saved: true } })).then(() => ((e.target.textContent = "In Drive ✓"), (e.target.disabled = true)), err => (note.textContent = ctx.say(err))),
    });

  // THE FILES of an item (what its text does not show inline): each the file look (`cards`: the same as in Drive, as
  // anywhere a file shows) — opened on a click, saved to your Drive from its menu.
  const cards = await ctx.require("cards");
  function show(refs, { item = null } = {}) {
    const list = (Array.isArray(refs) ? refs : []).filter(r => r && typeof r === "object" && r.name && (r.inline || (r.key && r.root)));
    if (!list.length) return null;
    return h(
      "div",
      { className: "cw-att" },
      ...list.map(r => {
        const note = h("span", { className: "s" });
        const open = () => openFull(r, note, item);
        return cards.card({ kind: "file", files: [r], title: r.name }, { href: null, by: false, open, below: note, actions: [h("button", { type: "button", textContent: "Open", onclick: open }), saveButton(r, note)] });
      }),
    );
  }

  return { picker, SEALED_ROOM, goesPublic, fileButton, fitMenu, show, open: (ref, note = document.createElement("span"), item = null) => openFull(ref, note, item), sizeOf, isImage };
}
