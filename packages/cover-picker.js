// COVER PICKER, a component: a video's cover (its thumbnail in every list) chosen from the film's own pictures
// (onlyabrak, 2027-01-02: "let user pick which to be their thumbnail instead while maintain custom upload thumbnail").
// At upload they are read from the file picked (`video-studio.frames`); for a film already up they are those shown while
// seeking (its manifest's strip), and the one chosen is then read from the film itself, as the strip's are small.
// Each keeps the film's shape. One's own picture is added beside them (`add`) by whoever shows this.
//
//   const covers = await ctx.require("cover-picker");
//   const p = covers.field({ read: () => covers.ofFile(file), pick: cover => … })   // cover: a data: URL; null: the first one's, as it was
//   const p = covers.field({ read: () => covers.ofVideo(ref), pick })               // (ref: the item's file)
//   host.append(p.el)
//   p.add(src, cover, now = true)   // a picture of its own beside them, chosen (`now`): the one it has (cover: null), one uploaded
//   await p.settled()        // the one chosen is as sharp as it gets (pick was told)
const CSS = `@layer components {
  .cw-covers { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; min-width: 0; }
  .cw-covers .all { display: flex; flex-wrap: wrap; gap: 8px; max-height: 236px; overflow-y: auto; overscroll-behavior: contain; padding: 4px; margin-block: -4px; }
  .cw-covers .all:empty { display: none; }
  .cw-covers .all button { position: relative; display: block; padding: 0; border: 0; border-radius: var(--cw-radius-sm); background: #000; outline: 1px solid var(--cw-line); overflow: hidden; cursor: pointer; line-height: 0; }
  .cw-covers .all :is(canvas, img) { display: block; width: auto; height: auto; max-width: 112px; max-height: 112px; }
  .cw-covers .all button:hover { outline: 2px solid var(--cw-line); outline-offset: 1px; }
  .cw-covers .all button[aria-checked="true"] { outline: 3px solid var(--cw-accent); outline-offset: 1px; }
  .cw-covers .all button:focus-visible { outline: 3px solid var(--cw-fg); outline-offset: 1px; }
  .cw-covers p { margin: 0; color: var(--cw-muted); font-size: var(--cw-text-sm); }
}`;
const SHARP_WAIT = 20000; // ms: a film slow to answer: the strip's own picture is the cover then

export async function start(ctx) {
  const { h } = await ctx.require("theme");
  const { clock } = await ctx.require("player-chrome");
  const images = await ctx.require("image-studio");
  document.head.append(h("style", { textContent: CSS }));

  const blobOf = c => new Promise(r => c.toBlob(r, "image/png"));
  const coverOf = async c => images.thumbnail(await blobOf(c));
  // A SPRITE's pictures, each on a canvas of its own: [{ t, canvas }].
  async function cut({ blob, n, cols, w, h: tall, every }) {
    const sheet = await createImageBitmap(blob);
    return Array.from({ length: n }, (_, i) => {
      const canvas = h("canvas", { width: w, height: tall });
      canvas.getContext("2d").drawImage(sheet, (i % cols) * w, Math.floor(i / cols) * tall, w, tall, 0, 0, w, tall);
      return { t: i * every, canvas };
    });
  }
  const ofFile = async file => {
    const s = await (await ctx.require("video-studio")).frames(file);
    return s && { pictures: await cut(s), sharp: null };
  };
  async function ofVideo(ref) {
    const player = await ctx.require("video-player");
    const files = await ctx.require("files");
    const strip = ref?.type === player.MANIFEST ? (await player.manifest(ref)).strip : null;
    return strip && { pictures: await cut({ ...strip, blob: await files.get(strip.ref) }), sharp: t => frameAt(player, ref, t) };
  }
  // THE FILM's OWN PICTURE at that moment, from one of its small versions.
  async function frameAt(player, ref, t) {
    const v = h("video", { muted: true, playsInline: true, ariaHidden: "true" });
    v.style.cssText = "position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none";
    document.body.append(v);
    const late = new Promise((_, no) => setTimeout(() => no(new Error("the film did not answer in time")), SHARP_WAIT));
    try {
      const there = new Promise((ok, no) => {
        v.addEventListener("loadedmetadata", () => (v.currentTime = t), { once: true });
        v.addEventListener("error", () => no(new Error(v.error?.message || "it does not play here")), { once: true });
        const look = () => !v.seeking && v.readyState >= 2 && Math.abs(v.currentTime - t) < 0.5 && ok();
        for (const e of ["seeked", "loadeddata", "canplay"]) v.addEventListener(e, look);
      });
      await Promise.race([Promise.all([there, player.play(v, ref, { want: 480 })]), late]);
      const c = h("canvas", { width: v.videoWidth, height: v.videoHeight });
      c.getContext("2d").drawImage(v, 0, 0);
      return c;
    } finally {
      v.pause();
      v.removeAttribute("src");
      v.load();
      v.remove();
    }
  }

  function field({ read, pick }) {
    const all = h("div", { className: "all", role: "radiogroup", ariaLabel: "Thumbnail" });
    const said = h("p", { role: "status", textContent: "Reading pictures from the video…" });
    const el = h("div", { className: "cw-covers" }, all, said);
    let sharp = null;
    let run = 0; // (the last one chosen is the one that counts)
    let busy = Promise.resolve();
    const mark = b => [...all.children].forEach(x => ((x.ariaChecked = String(x === b)), (x.tabIndex = x === b ? 0 : -1)));
    const tile = (picture, name, choose) => {
      const b = h("button", { type: "button", role: "radio", ariaChecked: "false", tabIndex: -1, title: name, ariaLabel: name, onclick: () => (mark(b), choose()) }, picture);
      return b;
    };
    // (A group of choices, from the keyboard: the arrows go from one to the next.)
    all.addEventListener("keydown", e => {
      const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      const at = [...all.children].indexOf(document.activeElement);
      if (!by || at < 0) return;
      e.preventDefault();
      const to = all.children[(at + by + all.children.length) % all.children.length];
      to.focus();
      to.click();
    });
    async function chosen({ t, canvas }) {
      const mine = ++run;
      const small = await coverOf(canvas);
      if (mine !== run || !small) return;
      pick(small);
      if (!sharp) return;
      const large = await ctx.optional("cover-picker: the film's own picture", sharp(t).then(coverOf), () => null);
      if (large && mine === run) pick(large);
    }
    function add(src, cover, now = true) {
      const b = tile(h("img", { src, alt: "" }), cover ? "Your own picture" : "As it is now", () => (run++, pick(cover)));
      all.prepend(b);
      if (now) run++, mark(b);
    }
    ctx.background("cover-picker: pictures", ctx.optional("cover-picker: read", read(), () => null).then(got => {
      said.hidden = !!got;
      if (!got) return void (said.textContent = "No pictures can be read from this video here. You can upload your own.");
      sharp = got.sharp;
      all.append(...got.pictures.map(p => tile(p.canvas, `At ${clock(p.t)}`, () => (busy = ctx.background("cover-picker: chosen", chosen(p))))));
      if (!all.querySelector("[aria-checked=true]")) all.firstElementChild.tabIndex = 0;
    }));
    return { el, add, settled: async () => void (await busy) };
  }
  return { field, ofFile, ofVideo };
}
