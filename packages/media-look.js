// MEDIA LOOK, a component: a video's, an audio's, an image's or a book's look WHOLE — on its own page (`item-page`), the same wherever it
// opens. The player (`media-view`: its tracks by its video id), a video's scrub strip of frames, an audio's cover
// (and a speed for a podcast or an audiobook), its captions or lyrics, said in time beside it; while its uploader's
// devices still make it, what is done.
//
//   const look = await ctx.require("media-look");
//   const m = look.full(item, { outside, list, turnTo })   // item: from items.get; list: the references around it, or what
//                                             // reads them (an audio's next one, an image's next and previous); turnTo(ref, list): opens one of those)
//   await m.ready                             // (its shape is known: nothing under it moves later)
//   host.append(m.el)                         // then, once in the page:
//   m.start()                                 // a video plays; an audio shows its cover with ▶
const CSS = `@layer components {

    .cw-media { display: grid; gap: var(--cw-space-3); }
    .cw-media > :empty { display: none; }
    .cw-media video:not(.cw-pc > video) { width: 100%; max-height: 70vh; background: #000; border-radius: var(--cw-radius); }
    .cw-media .level, .cw-made { font-size: var(--cw-text-xs); color: var(--cw-muted); }
    .cw-media .stage { position: relative; }
    .cw-media .stage .start { position: absolute; inset: 0; z-index: 2; display: grid; place-items: center; width: 100%; height: 100%; padding: 0; border: 0; border-radius: 0; background: transparent; cursor: pointer; }
    .cw-media .stage .start > span { display: grid; place-items: center; width: 68px; height: 68px; border-radius: 50%; background: rgba(0, 0, 0, .55); color: #fff; font-size: 1.8rem; transition: background .15s; }
    .cw-media .stage .start:hover > span { background: var(--cw-accent); color: var(--cw-accent-fg); }
    /* (What it is called is the page's title, beside it.) */
    .cw-media .cw-mv .tags { display: none; }
    .cw-media .stage .start:focus-visible > span { outline: 3px solid var(--cw-accent); outline-offset: 2px; }
    /* A PICTURE: on the page's own quiet ground, its buttons over a corner of it. ITS FRAME IS ONE SIZE, while it loads and
       from one picture to the next (on a phone, the picture's own shape: --shape); the picture whole inside it, its preview
       at the very place and size of itself, never larger than it is (--w, --h). */
    .cw-media.pic { position: relative; }
    .cw-media.pic .frame { position: relative; width: 100%; box-sizing: border-box; aspect-ratio: 16 / 10; max-height: 80vh; background: var(--cw-chrome); border-radius: var(--cw-radius); overflow: auto; cursor: zoom-in; touch-action: pan-x pan-y pinch-zoom; }
    @media (max-width: 799px) { .cw-media.pic .frame { aspect-ratio: var(--shape, 4 / 3); } }
    .cw-media.pic .frame img { position: absolute; inset: 0; margin: auto; width: min(100%, var(--w, 100%)); height: min(100%, var(--h, 100%)); max-width: none; max-height: none; object-fit: contain; }
    .cw-media.pic.actual .frame { display: grid; cursor: grab; place-items: start; justify-content: safe center; align-content: safe center; }
    .cw-media.pic.actual .frame.held { cursor: grabbing; }
    .cw-media.pic.actual .frame img { position: static; margin: 0; width: auto; height: auto; }
    .cw-media.pic:fullscreen { display: grid; grid-template-rows: minmax(0, 1fr); background: #000; }
    .cw-media.pic:fullscreen .frame { aspect-ratio: auto; height: 100%; max-height: none; border-radius: 0; background: none; outline: 0; }
    .cw-media.pic > .tools { position: absolute; top: 10px; right: 10px; display: flex; gap: 6px; }
    .cw-media.pic > .tools button { display: grid; place-items: center; width: 40px; height: 40px; padding: 0; border: 0; border-radius: 50%; background: rgba(20, 20, 22, .6); color: #fff; font-size: 1.1rem; }
    .cw-media.pic > .tools button:hover { background: rgba(20, 20, 22, .85); }
    .cw-media.pic > .turn { position: absolute; top: 50%; translate: 0 -50%; display: grid; place-items: center; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 50%; background: rgba(20, 20, 22, .6); color: #fff; font-size: 1.2rem; }
    .cw-media.pic > .turn[hidden], .cw-media.pic.actual > .turn { display: none; }
    .cw-media.pic > .turn:hover { background: rgba(20, 20, 22, .85); }
    .cw-media.pic > .turn.before { left: 10px; } .cw-media.pic > .turn.after { right: 10px; }
    .cw-media.pic:not(.actual) .frame { touch-action: pan-y pinch-zoom; }
    .cw-media.pic > .level { position: absolute; left: 10px; top: 10px; padding: 5px 12px; border-radius: var(--cw-radius-pill); background: rgba(20, 20, 22, .6); color: #fff; font-size: var(--cw-text-sm); }
    .cw-media.pic > .level.stuck { position: static; justify-self: start; padding: 0; background: none; color: var(--cw-danger); }
}`;

export async function start(ctx) {
  const [player, kinds, studio, files, mediaView, cards, space, chrome, images] = await Promise.all(["video-player", "kinds", "video-studio", "files", "media-view", "cards", "space", "player-chrome", "image-studio"].map(n => ctx.require(n)));
  document.head.append(Object.assign(document.createElement("style"), { textContent: CSS }));
  const theme = await ctx.require("theme");
  const { h } = theme;
  const fileOf = v => v.files?.find(f => f.type === studio.MANIFEST || /^(video|audio)\//.test(f.type ?? "")) ?? v.files?.[0] ?? null;

  // ITS USE counted (`usage.trackItem`: the data its file brings, for the item) — a picture's and a book's, as a video's in `begin`.
  const trackFile = (v, f) => f && ctx.background("media-look: ctx.require", ctx.require("usage").then(u => u.trackItem(v.ref, [f], { kind: v.kind, title: v.title ?? f.name ?? null })));

  // A PICTURE's SIZE in its frame: from its reference; one from before it was kept there has its preview's shape, and its
  // own size once read.
  const sized = (frame, f) => ["width", "height"].forEach(k => (f?.[k] ? frame.style.setProperty(`--${k[0]}`, `${f[k]}px`) : frame.style.removeProperty(`--${k[0]}`)));
  const shaped = async (frame, f) => {
    sized(frame, f);
    const s = await images.shapeOf(f);
    if (s) frame.style.setProperty("--shape", `${s.width} / ${s.height}`);
  };
  // WHERE IN THE PICTURE a press is, 0 to 1 each way: it stands whole in the middle of its box.
  function pointIn(img, at) {
    const box = img.getBoundingClientRect();
    const s = Math.min(box.width / img.naturalWidth, box.height / img.naturalHeight);
    const part = (p, middle, whole) => Math.max(0, Math.min(1, 0.5 + (p - middle) / whole)) || 0;
    return [part(at.clientX, box.left + box.width / 2, s * img.naturalWidth), part(at.clientY, box.top + box.height / 2, s * img.naturalHeight)];
  }

  // AN IMAGE whole: its preview at once, the picture itself when read; a click shows it at its own size, there where it was
  // clicked, and it is moved by holding it; full screen, with its buttons or f.
  // THE ONES AROUND IT: ‹ and ›, ← and →, a finger's swipe. Its page moves with it; full screen, the picture alone does, and
  // its page follows when full screen is left.
  function picture(v, { list = null, turnTo = null } = {}) {
    const fileIn = x => x.files?.find(y => kinds.mediaOf(y)?.domain === "image") ?? x.files?.[0] ?? null;
    const first = v.ref;
    let f = fileIn(v);
    const img = h("img", { alt: v.title ?? "", src: f?.preview ?? "" });
    const note = h("span", { className: "level" });
    const frame = h("div", { className: "frame", tabIndex: 0, role: "group", ariaLabel: v.title || "The picture" }, img);
    const zoom = h("button", { type: "button", onclick: () => size() });
    const whole = h("button", { type: "button", title: "Full screen (f)", ariaLabel: "Full screen", hidden: !document.fullscreenEnabled, onclick: () => ctx.background("media-look: full screen", document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen()) }, theme.icon("fullscreen"));
    const el = h("div", { className: "cw-media pic" }, frame, h("div", { className: "tools" }, zoom, whole), note);
    const turns = [["before", "Previous", "back", -1], ["after", "Next", "next", 1]].map(([cls, name, i, by]) => h("button", { type: "button", className: `turn ${cls}`, title: `${name} (${by < 0 ? "←" : "→"})`, ariaLabel: name, hidden: true, onclick: () => turn(by) }, theme.icon(i)));
    el.append(...turns);
    let around = [];
    let follow = true; // its page follows as full screen is left
    const beside = by => around[around.indexOf(v.ref) + by] ?? null;
    const offer = () => turns.forEach((b, i) => (b.hidden = !around.includes(v.ref) || !beside(i ? 1 : -1)));
    const turn = (by, byKey = false) => ctx.background("media-look: the next picture", (async () => {
      const ref = beside(by);
      if (!ref) return;
      if (document.fullscreenElement !== el) {
        await turnTo(ref, around);
        if (byKey) document.querySelector(".cw-media.pic .frame")?.focus({ preventScroll: true }); // (ready for the next press)
        return;
      }
      const was = v.ref;
      const items = await ctx.require("items");
      const next = await items.get(ref, { outside: await items.outsideOf(ref) });
      if (v.ref !== was) return; // (turned again meanwhile)
      // (One with a gate before it is opened on its page, where it is asked for.)
      const gated = !next || next.meta?.gate || next.meta?.level || (await items.covered(next));
      if (gated) return (follow = false), await document.exitFullscreen(), turnTo(ref, around);
      v = next;
      f = fileIn(v);
      img.alt = frame.ariaLabel = v.title || "The picture";
      sized(frame, f);
      img.src = f?.preview ?? "";
      items.view(ref);
      offer();
      frame.focus({ preventScroll: true });
      await start();
    })());
    el.addEventListener("fullscreenchange", () => document.fullscreenElement !== el && follow && v.ref !== first && ctx.background("media-look: its page", turnTo(v.ref, around)));
    const size = (at = null) => {
      const [x, y] = at ? pointIn(img, at) : [0.5, 0.5];
      const on = el.classList.toggle("actual");
      zoom.replaceChildren(theme.icon(on ? "minus" : "plus"));
      zoom.title = zoom.ariaLabel = on ? "Fit to the page" : "Its full size";
      if (on) frame.scrollTo(x * frame.scrollWidth - frame.clientWidth / 2, y * frame.scrollHeight - frame.clientHeight / 2);
    };
    el.classList.add("actual"), size();
    // (Larger than its frame, it is moved by holding it; a press that moved it does not make it small again.)
    let moved = false;
    let from = null; // a finger put down on the whole picture: where
    frame.onpointerdown = e => {
      moved = false;
      from = e.pointerType === "touch" && !el.classList.contains("actual") ? e : null;
      if (e.pointerType !== "mouse" || e.button || !el.classList.contains("actual")) return;
      e.preventDefault();
      frame.setPointerCapture(e.pointerId);
      const [x, y] = [e.clientX + frame.scrollLeft, e.clientY + frame.scrollTop];
      frame.classList.add("held");
      frame.onpointermove = m => {
        if (Math.hypot(x - frame.scrollLeft - m.clientX, y - frame.scrollTop - m.clientY) > 4) moved = true;
        if (moved) frame.scrollTo(x - m.clientX, y - m.clientY);
      };
    };
    frame.onpointerup = frame.onpointercancel = e => {
      frame.onpointermove = null;
      frame.classList.remove("held");
      const [x, y] = from && e.type === "pointerup" ? [e.clientX - from.clientX, e.clientY - from.clientY] : [0, 0];
      from = null;
      if (Math.abs(x) > 45 && Math.abs(x) > 2 * Math.abs(y)) (moved = true), turn(x < 0 ? 1 : -1);
    };
    frame.onclick = e => moved || size(e);
    el.onkeydown = e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "f" && !whole.hidden) whole.click();
      else if (e.target === frame && (e.key === "Enter" || e.key === " ")) size();
      else if (/^Arrow(Left|Right)$/.test(e.key) && !el.classList.contains("actual")) turn(e.key === "ArrowLeft" ? -1 : 1, true);
      else return;
      e.preventDefault();
    };
    const start = async () => {
      if (el.classList.contains("actual")) size();
      if (!f) return;
      const mine = f;
      note.classList.remove("stuck");
      note.textContent = "Loading…";
      trackFile(v, f);
      try {
        const blob = await files.get(f, { onProgress: e => mine === f && (note.textContent = `Loading ${Math.round((100 * e.done) / Math.max(1, e.size))}%`) });
        if (mine !== f) return;
        // (Drawn in the preview's place once it can be, never an empty moment between the two.)
        const own = await images.ready(URL.createObjectURL(blob));
        if (mine !== f) return;
        if (!(f.width && f.height)) sized(frame, { width: own.naturalWidth, height: own.naturalHeight });
        img.src = own.src;
        note.textContent = "";
      } catch (e) {
        if (mine !== f) return;
        note.classList.add("stuck");
        note.textContent = ctx.say(e);
      }
    };
    // (Asked for with nothing read yet, the list may not have it: looked at again as what the page reads arrives.)
    const lookAround = async () => {
      const read = async () => ((around = typeof list === "function" ? await list() : list), offer());
      await read();
      if (typeof list !== "function" || around.includes(v.ref)) return;
      const more = () => (el.isConnected && !around.includes(v.ref) ? ctx.background("media-look: the ones around", read()) : removeEventListener("craftworks:data", more));
      addEventListener("craftworks:data", more);
    };
    const begin = () => {
      if (list && turnTo) ctx.background("media-look: the ones around", lookAround());
      return start();
    };
    return { el, ready: shaped(frame, f), start: begin, media: null, file: f };
  }

  // A BOOK whole: its reader (`book-view`), open at once.
  function reader(v) {
    const f = v.files?.find(x => kinds.mediaOf(x)?.domain === "book") ?? v.files?.[0] ?? null;
    const el = h("div", { className: "cw-media" });
    // (Its reader and its page's shape are here before its page is: it keeps its place from the first moment.)
    let tall = null;
    const ready = ctx.optional("media-look: the reader", ctx.require("book-view").then(async bv => (tall = await bv.shapeOf(f))), () => null);
    const start = async () => {
      if (!f) return;
      trackFile(v, f);
      const bv = await ctx.require("book-view");
      el.replaceChildren(bv.create({ file: f, item: v.ref, cover: false, kind: v.kind, tall }).el);
    };
    return { el, ready, start, media: null, file: f };
  }

  function full(v, { outside = null, list = null, turnTo = null } = {}) {
    if (kinds.domain(v.kind) === "image") return picture(v, { list, turnTo });
    if (kinds.domain(v.kind) === "book") return reader(v);
    const audio = kinds.domain(v.kind) === "audio";
    const f = fileOf(v);
    // THE CONTROLS ON THE PICTURE (`player-chrome`): timeline with the scrub strip's frames, quality, subtitles, sound,
    // full screen — attached when ▶ starts the player (before it: the poster and a ▶, nothing loaded).
    let c = null;
    let levels = null;
    let level = null;
    let strip = null;
    let shape = f;
    const onLevels = (...given) => ((levels = given), c?.levels(...given));
    const onLevel = i => ((level = i), c?.level(i));
    const view = mediaView.create({ file: f, item: v.ref, kind: audio ? "audio" : "video", outside, list, itemKind: v.kind, onLevel, onLevels, cover: audio, place: audio, begin: audio ? null : () => start.click() });
    const video = view.media;
    if (!audio && f?.preview) video.poster = theme.pictureOf(f.preview) ?? "";
    // The whole poster is the ▶ (a click anywhere on it starts the player).
    const start = h("button", { type: "button", className: "start", title: "Play", "aria-label": "Play" }, h("span", {}, chrome.icon("play")));
    const stage = audio ? null : chrome.frame(h("div", { className: "stage" }, video, start), { width: f?.width, height: f?.height });
    if (!audio) video.controls = false;
    const scrubStrip = async () => {
      if (f?.type !== studio.MANIFEST) return;
      const m = await player.manifest(f);
      if (!m.strip) return;
      strip = { ...m.strip, url: URL.createObjectURL(await files.get(m.strip.ref)) };
      c?.strip(strip);
    };
    // STILL BEING MADE (the uploader's devices, in the background): what is done, and what now.
    const making = h("span", { className: "cw-made", role: "status" });
    const el = h("div", { className: "cw-media" }, audio ? view.el : stage, view.note);
    let quiet = 0; // checks in a row with nothing being made (the work may not have started yet)
    const showMaking = async () => {
      if (!el.isConnected || v.by !== (await space.me.strict())) return;
      const pr = await studio.progress(v.ref);
      making.textContent = pr ? `Processing ${pr.done} of ${pr.of}: ${pr.stage}${pr.size ? ` · ${theme.sentOf(pr.sent, pr.size)}` : ""}${pr.p ? ` · ${Math.round(pr.p * 100)}%` : ""}` : "";
      quiet = pr ? 0 : quiet + 1;
      if (quiet < 6) setTimeout(showMaking, 3000);
    };
    const begin = () => {
      setTimeout(showMaking, 500);
      // ITS USE counted (`usage`): the time it plays, and the data its files bring — the manifest's, the frames', every
      // rendition's (whichever plays).
      ctx.background("media-look: ctx.require", ctx.require("usage").then(async u => {
        const info = { kind: v.kind, title: v.title ?? f?.name ?? null };
        if (!audio) u.watch(video, v.ref, info); // (an audio's time is counted where it plays: `now-playing`)
        if (!f) return;
        u.track(v.ref, info, [f]);
        if (f.type === studio.MANIFEST) {
          const m = await ctx.optional("media-look: player.manifest", player.manifest(f), () => null);
          if (m) u.track(v.ref, info, [m.strip?.ref, ...m.renditions.map(r => r.ref)]);
        }
      }));
      if (f) view.prepare().catch(e => (view.note.textContent = ctx.say(e)));
      if (f && !audio)
        start.onclick = () => {
          start.remove();
          c = chrome.attach(stage, video, { duration: f.duration ?? 0, width: f.width, height: f.height });
          if (strip) c.strip(strip);
          if (levels) c.levels(...levels);
          if (level != null) c.level(level);
          view.on(c);
          view.play({ autoplay: true }).catch(e => (view.note.textContent = ctx.say(e)));
        };
      // IN THE SMALL WINDOW until now (`now-playing`): it goes on here, from where it is.
      if (f && !audio)
        ctx.background("media-look: taken back", (async () => {
          const now = await ctx.require("now-playing");
          const was = await now.takeBack(now.keyOf(f), { file: f, item: v.ref, outside });
          if (!was) return;
          // (Left before now, half seen: from there once it is played.)
          if (was.from) return void video.addEventListener("loadedmetadata", () => (video.currentTime = was.at), { once: true });
          video.addEventListener("loadedmetadata", () => ((video.currentTime = was.at), was.paused && video.pause()), { once: true });
          start.click();
        })());
      ctx.background("media-look: scrubStrip", scrubStrip());
    };
    // (`making`, and `said`: its lyrics or transcript, for the page to place: beside an audio's cover, under a video's title —
    // they come later, and move neither the player nor what it is called.)
    // (Its shape: from its reference; of one sent as it was, with none there, its cover's.)
    const ready = audio || (f?.width && f?.height) ? null : ctx.optional("media-look: its shape", images.shapeOf(f).then(s => void (s && chrome.frame(stage, (shape = s)))), () => null);
    return { el, ready, get upright() { return !audio && kinds.upright(shape); }, get shape() { return shape; }, start: begin, media: video, said: view.said, making, file: f };
  }

  return { full, fileOf };
}
