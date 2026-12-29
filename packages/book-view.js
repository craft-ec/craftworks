// BOOK VIEW, a component: the ONE way a book or a comic is read — on its Books page (`media-look`), and written inline
// in a post or a comment (a COVER until opened: nothing loads before). The READER (`book-studio`): PAGES (a PDF, a
// comic) one at a time or as a SPREAD of two, a comic right to left when asked (manga); CHAPTERS (an EPUB) flowing,
// its text larger or smaller. ◀ ▶, a press on a side of the page, a swipe, the line under it and the keys turn; where the
// reader was is kept for this person, on every device, for the last 40 books (a guest's: for this page).
//
//   const bv = await ctx.require("book-view");
//   const v = bv.create({ file, item, cover })   // file: the book's reference; cover: true → its cover until opened
//   host.append(v.el)
//                                                // (tall: `await bv.shapeOf(file)`, known before: its place kept from the first moment)
//   v.open()                                     // open the reader now (a cover: its click does)
const CSS = `@layer components {

    .cw-bv { display: grid; gap: 6px; max-width: 100%; }
    .cw-bv .cover { position: relative; padding: 0; cursor: pointer; width: min(200px, 100%); aspect-ratio: 2 / 3; overflow: hidden; color: #fff; background: #222;
      border: 1px solid var(--cw-line); border-radius: var(--cw-radius-sm); }
    .cw-bv .cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .cw-bv .cover .ic { position: absolute; inset: 0; display: grid; place-items: center; font-size: 2.5rem; opacity: .6; }
    .cw-bv .cover .cap { position: absolute; left: 0; right: 0; bottom: 0; padding: 22px 10px 8px; font-size: var(--cw-text-sm); text-align: left;
      background: linear-gradient(transparent, rgba(0, 0, 0, .75)); }
    .cw-bv .bar { display: flex; gap: 4px; align-items: center; color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-bv .bar button { display: inline-grid; place-items: center; min-width: 40px; height: 40px; padding: 0 10px; border: 0; border-radius: var(--cw-radius-pill); background: none; color: var(--cw-fg); font: inherit; font-weight: 600; cursor: pointer; }
    .cw-bv .bar button:hover:not(:disabled) { background: var(--cw-hover); }
    .cw-bv .bar button.on { background: var(--cw-accent-soft); color: var(--cw-accent); }
    .cw-bv .bar button:disabled { opacity: .35; }
    .cw-bv .bar .cw-i { width: 1.4em; height: 1.4em; }
    .cw-bv .bar .grow { flex: 1; }
    .cw-bv .bar .where { font-variant-numeric: tabular-nums; white-space: nowrap; }
    /* (The line through the book: every page of it, or every chapter.) */
    .cw-bv .bar input[type=range] { -webkit-appearance: none; appearance: none; flex: 1; min-width: 60px; height: 24px; min-height: 0; margin: 0 6px; padding: 0; border: 0; box-shadow: none; cursor: pointer;
      background: linear-gradient(var(--cw-accent), var(--cw-accent)) var(--from, 0) 50% / var(--v, 0%) 4px no-repeat, linear-gradient(var(--cw-line), var(--cw-line)) 0 50% / 100% 4px no-repeat; }
    .cw-bv .bar input.rtl { direction: rtl; --from: 100%; }
    .cw-bv .bar input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; width: 14px; height: 14px; border-radius: 50%; background: var(--cw-accent); border: 0; }
    .cw-bv .bar input[type=range]::-moz-range-thumb { width: 14px; height: 14px; border-radius: 50%; background: var(--cw-accent); border: 0; }
    /* (As tall while the book loads as with a page in it.) */
    .cw-bv .bar { min-height: 40px; }
    .cw-bv .pages { box-sizing: border-box; display: flex; justify-content: center; align-items: safe center; gap: 4px; background: var(--cw-chrome); border-radius: var(--cw-radius); padding: var(--cw-space-3); min-height: 240px; overflow: auto; touch-action: pan-y pinch-zoom; }
    .cw-bv .pages.rtl { flex-direction: row-reverse; }
    .cw-bv .pages > * { max-width: 100%; height: auto; box-shadow: var(--cw-shadow-lg); background: #fff; }
    .cw-bv .pages.two > * { max-width: calc(50% - 2px); }
    .cw-bv .pages img { max-height: 100%; object-fit: contain; }
    .cw-bv .flow { width: 100%; height: 75vh; border: 1px solid var(--cw-line); border-radius: var(--cw-radius); background: #fff; }
    .cw-bv .note { color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-bv:fullscreen { background: var(--cw-bg); padding: 12px; overflow: auto; align-content: start; }
    .cw-bv:fullscreen .flow { height: calc(100vh - 80px); }
    @media (max-width: 640px) { .cw-bv .bar.turns .part { display: none; } .cw-bv .pages { padding: 6px; } }
}`;

export async function start(ctx) {
  const [files, studio, edge, space, images] = await Promise.all(["files", "book-studio", "edge", "space", "image-studio"].map(n => ctx.require(n)));
  document.head.append(Object.assign(document.createElement("style"), { textContent: CSS }));
  const { h, icon } = await ctx.require("theme");
  // WHERE THE READER WAS, per book: in this page at once, and among this person's own choices (`edge.prefs`: every device),
  // a moment after the last page turned. (12-29: it was held by the page alone, and gone with it.)
  const PLACES = "reading";
  const KEEP = 40;
  const places = new Map();
  const placeKey = (item, file) => item ?? file?.root ?? file?.name;
  const prefs = async () => ((await space.account()) ? await edge.prefs() : null);
  // (Read inside an app's frame, where the choices are asked of the page: awaited.)
  const kept = async p => (await p?.get(PLACES)) ?? {};
  const placeOf = async k => places.get(k) ?? (await ctx.optional("book-view: places", prefs().then(kept), () => ({})))[k]?.[0] ?? {};
  const later = new Map();
  function keepPlace(k, v) {
    places.set(k, { ...v });
    clearTimeout(later.get(k));
    later.set(k, setTimeout(() => ctx.background("book-view: place kept", (async () => {
      const p = await prefs();
      if (!p) return;
      const all = { ...(await kept(p)), [k]: [places.get(k), Date.now()] };
      await p.set(PLACES, Object.fromEntries(Object.entries(all).sort((a, b) => b[1][1] - a[1][1]).slice(0, KEEP)));
    })()), 1500));
  }

  // A page's shape, as its cover's (none: a sheet of paper's).
  async function shapeOf(file) {
    const s = await images.shapeOf(file);
    return s ? s.height / s.width : 1.414;
  }
  // WHERE ITS PAGES GO, as tall from the first moment as with a page in it (`tall`: a page's height for its width), its cover
  // there until one is drawn. hold(parts): its height kept for so many pages side by side; the room each of them has.
  function seat(file, tall) {
    const cover = file?.preview ? h("img", { src: file.preview, alt: "" }) : null;
    const pages = h("div", { className: "pages", tabIndex: 0 }, cover);
    let parts = 1;
    const hold = (n = parts) => {
      parts = n;
      const width = Math.max(320, (pages.clientWidth || 800) - 24) / parts;
      const height = Math.min(Math.max(320, (document.fullscreenElement ? innerHeight - 130 : innerHeight * 0.8) - 24), width * tall);
      pages.style.height = `${Math.round(height + 24)}px`;
      if (cover) cover.style.height = `${height}px`;
      return [width, height];
    };
    // (Again where its width is another: once it is in the page, as the window changes.)
    new ResizeObserver(() => hold()).observe(pages);
    hold();
    return { pages, hold };
  }
  // A PRESS on a side of the page turns it that way (`side(right)`); a finger's swipe too.
  function pressed(pages, side) {
    let from = null;
    pages.onpointerdown = e => (from = e.button ? null : { x: e.clientX, y: e.clientY });
    pages.onpointerup = e => {
      if (!from) return;
      const [dx, dy] = [e.clientX - from.x, e.clientY - from.y];
      from = null;
      if (Math.abs(dx) > 45 && Math.abs(dx) > 2 * Math.abs(dy)) return e.pointerType !== "mouse" && side(dx < 0);
      if (Math.hypot(dx, dy) > 8) return;
      const box = pages.getBoundingClientRect();
      const x = (e.clientX - box.left) / box.width;
      if (x < 0.33 || x > 0.67) side(x > 0.5);
    };
  }
  function create({ file, item = null, cover = true, kind = null, tall: known = null } = {}) {
    const el = h("div", { className: "cw-bv" });
    const comic = kind === "comic" || studio.formatOf(file) === "cbz";
    const note = h("span", { className: "note" });
    let opened = false;

    async function open() {
      if (opened) return;
      opened = true;
      // ITS PLACE KEPT while it is read: the bars and the page as they will be, its cover where its first page comes.
      const tall = known ?? (await shapeOf(file));
      const { pages, hold } = seat(file, tall);
      el.replaceChildren(h("div", { className: "bar" }, note), studio.formatOf(file) === "epub" ? h("div", { className: "flow" }) : pages, h("div", { className: "bar", hidden: file?.pages === 1 }), h("span", { className: "note" }));
      note.textContent = "Loading the book…";
      let book;
      try {
        const blob = await files.get(file, { onProgress: e => (note.textContent = `Loading ${Math.round((100 * e.done) / Math.max(1, e.size))}%`) });
        note.textContent = "Opening…";
        book = await studio.open(blob, studio.formatOf(file) ?? undefined);
      } catch (e) {
        note.textContent = ctx.say(e);
        el.replaceChildren(note);
        opened = false;
        return;
      }
      note.textContent = "";
      const key = placeKey(item, file);
      const place = { at: 0, two: false, rtl: false, size: 100, ...(await placeOf(key)) };
      let was = JSON.stringify(place);
      const count = book.pages ?? book.chapters ?? 0;
      const flow = !book.pages;
      const where = h("span", { className: "where" });
      const part = h("span", { className: "part" });
      const frame = flow ? h("iframe", { className: "flow", sandbox: "", title: "The book" }) : null;
      const btn = (label, onclick, title = "") => h("button", { type: "button", onclick, title, ariaLabel: title }, label);
      const prev = btn(icon("back"), () => turn(place.rtl && !flow ? 1 : -1), "Back");
      const next = btn(icon("next"), () => turn(place.rtl && !flow ? -1 : 1), "Next");
      const line = h("input", { type: "range", min: 1, max: count, step: 1, ariaLabel: flow ? "Chapter" : "Page", oninput: () => say(line.value - 1), onchange: () => ((place.at = line.value - 1), draw()) });
      const twoBtn = flow || count < 2 ? null : btn("Two pages", () => ((place.two = !place.two), draw()), "Two pages side by side");
      const rtlBtn = flow || !comic ? null : btn("Right to left", () => ((place.rtl = !place.rtl), draw()), "Read right to left (manga)");
      const smaller = flow ? btn("A−", () => ((place.size = Math.max(60, place.size - 10)), draw())) : null;
      const larger = flow ? btn("A+", () => ((place.size = Math.min(220, place.size + 10)), draw())) : null;
      const whole = btn(icon("fullscreen"), () => (document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen?.()), "Full screen");
      el.addEventListener("fullscreenchange", () => draw());
      const bar = h("div", { className: "bar" }, h("span", { className: "where" }, where, part), h("span", { className: "grow" }), twoBtn, rtlBtn, smaller, larger, whole);
      const turns = h("div", { className: "bar turns", hidden: count < 2 }, prev, line, next);
      const step = () => (!flow && place.two ? 2 : 1);
      const turn = d => {
        const at = Math.max(0, Math.min(count - 1, place.at + d * step()));
        if (at !== place.at) (place.at = at), draw();
      };
      const side = right => turn(right === (place.rtl && !flow) ? -1 : 1); // (the way the book is read)
      el.onkeydown = e => {
        if (e.ctrlKey || e.metaKey || e.altKey || e.target === line) return;
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") side(e.key === "ArrowRight");
        else if (e.key === "PageDown" || e.key === "PageUp") turn(e.key === "PageDown" ? 1 : -1);
        else if (e.key === "f") whole.click();
        else return;
        e.preventDefault();
      };
      pressed(pages, side);
      const say = (at = place.at) => {
        const last = !flow && place.two ? Math.min(count, at + 2) : at + 1; // the last page in view
        where.textContent = flow ? `Chapter ${at + 1} of ${count}` : last > at + 1 ? `Pages ${at + 1} and ${last} of ${count}` : `Page ${at + 1} of ${count}`;
        part.textContent = ` · ${Math.round((100 * last) / Math.max(1, count))}%`;
        line.value = at + 1;
        line.style.setProperty("--v", `${count > 1 ? (100 * at) / (count - 1) : 0}%`);
        line.classList.toggle("rtl", place.rtl && !flow);
        const [back, on] = place.rtl && !flow ? [next, prev] : [prev, next];
        back.disabled = at <= 0;
        on.disabled = last >= count;
      };
      let drawing = 0;
      async function draw() {
        const mine = ++drawing;
        if (JSON.stringify(place) !== was) (was = JSON.stringify(place)), keepPlace(key, place);
        twoBtn?.classList.toggle("on", place.two);
        rtlBtn?.classList.toggle("on", place.rtl);
        say();
        try {
          if (flow) {
            // The reader's look goes IN the chapter (its frame is of no origin the reader can reach into).
            const style = `html { font-size: ${place.size}%; } body { max-width: 42em; margin: 1.5em auto; padding: 0 1.2em; line-height: 1.6; font-family: Georgia, serif; color: #222; background: #fff; } img, svg { max-width: 100%; height: auto; }`;
            const { html } = await book.chapter(place.at, { style });
            if (mine !== drawing) return;
            frame.srcdoc = html;
            return;
          }
          pages.classList.toggle("two", place.two);
          pages.classList.toggle("rtl", place.rtl);
          // A page fits the reader: its share of the width, and the screen's height.
          const [width, height] = hold(place.two ? 2 : 1);
          const shownPages = await Promise.all([place.at, ...(place.two && place.at + 1 < count ? [place.at + 1] : [])].map(i => book.page(i, width, height)));
          if (mine === drawing) pages.replaceChildren(...shownPages);
        } catch (e) {
          if (mine === drawing) note.textContent = ctx.say(e);
        }
      }
      if (!count) {
        note.textContent = "This book has no pages that can be read here.";
        el.replaceChildren(note);
        return;
      }
      place.at = Math.min(place.at, count - 1);
      el.replaceChildren(bar, flow ? frame : pages, turns, note);
      await draw();
    }

    if (cover) {
      el.append(
        h(
          "button",
          { type: "button", className: "cover", title: `Read ${file?.name ?? "the book"}`, onclick: () => open() },
          file?.preview ? h("img", { src: file.preview, alt: "" }) : h("span", { className: "ic" }, icon("book")),
          h("span", { className: "cap", textContent: `Read${file?.pages ? ` · ${file.pages} pages` : ""}` }),
        ),
      );
    } else queueMicrotask(open);
    return { el, open };
  }

  return { create, shapeOf };
}
