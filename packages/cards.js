// CARDS, a capability: each KIND's LOOK — one per domain, whatever app shows it (a video looks the same in Video, in
// Discover, in someone's space, in Drive). An app picks its kinds and its layout; the look is the kind's. An item's
// ACTIONS are given (`actions`: elements beside it), never part of the look; its link is the one page (`items.pageOf`).
//
//   const cards = await ctx.require("cards");
//   cards.card(item, { href, actions, by, corner, below, open, lead, body })   // its card, by its kind (else its
//         // domain) — `actions`: its tools; `corner`: one element in its corner; `below`: under it (labels);
//         // `by`: false hides who made it; `open`: what a click does where it is not a link (`href` null: a note edited
//         // in place); `lead`: beside it, first (a post's votes); `body`: its content whole (its own page), instead of
//         // the list's preview; `tile`: a post as a tile on a wall (its picture first); `where`: false leaves out the
//         // space it is in (a list that is that space's)
//   cards.track(item, { href })   // an audio as a library's row
//   cards.maker(item, href, name)   // who made a song (its show, its author): opens their page, beside `href`
//   cards.embed(ref)          // ANY item embedded in text (`![title](item:REF)`: a post, a note, a file, a video…) —
//                             // read with its own access; a video or an audio plays where it is, the rest is its card
//   cards.ago(at)   cards.clock(seconds)   cards.counted(item)   // "3 hours ago", "1:02:03", " · 3 views · 1 save" — one wording everywhere
export async function start(ctx) {
  const [kinds, items, directory, signals, labelUI, links] = await Promise.all(["kinds", "items", "directory", "signals", "label-menu", "links"].map(n => ctx.require(n)));
  const MANIFEST = "application/vnd.craftworks.video+json";
  const style = document.createElement("style");
  style.textContent = `@layer components {

    .cw-card { text-decoration: none; color: inherit; display: grid; gap: 6px; min-width: 0; }
    .cw-book .cover { position: relative; aspect-ratio: 2 / 3; border-radius: var(--cw-radius-sm); overflow: hidden; background: var(--cw-hover); display: grid; box-shadow: 0 1px 2px rgba(0, 0, 0, .2), 0 6px 14px rgba(0, 0, 0, .14); }
    .cw-book .cover::before { content: ""; position: absolute; inset: 0 auto 0 0; width: 7px; z-index: 1; background: linear-gradient(90deg, rgba(0,0,0,.22), rgba(255,255,255,.12) 60%, rgba(0,0,0,.12)); }
    .cw-book .cloth { background: var(--of); color: #fff; padding: 18% 12% 12% 16%; display: grid; grid-template-rows: 1fr auto; line-height: 1.25; }
    .cw-book .cloth b { font-family: var(--cw-font-read); font-size: var(--cw-text-lg); font-weight: 600; overflow-wrap: anywhere; }
    .cw-book .cloth span { font-size: var(--cw-text-xs); opacity: .85; }
    .cw-book .cover img { width: 100%; height: 100%; object-fit: cover; }
    .cw-book .cover .kind { position: absolute; left: 6px; top: 6px; font-size: var(--cw-text-xs); padding: 1px 6px; border-radius: 4px; background: rgba(0, 0, 0, .7); color: #fff; }
    .cw-pic { position: relative; display: block; border-radius: var(--cw-radius-sm); color: var(--cw-fg); text-decoration: none; }
    .cw-pic img { display: block; width: 100%; height: auto; border-radius: var(--cw-radius-sm); }
    .cw-pic:hover img { filter: brightness(.94); }
    .cw-pic .none { aspect-ratio: 4 / 3; border-radius: var(--cw-radius-sm); overflow: hidden; }
    /* Its title and who and when UNDER the picture (never over it: nothing hides until hover), then its row. */
    .cw-pic .over { padding: 6px 2px 2px; }
    .cw-pic .over .t { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .cw-pic .over .s { font-size: var(--cw-text-sm); color: var(--cw-muted); }
    .cw-pic .over .by { cursor: pointer; }
    .cw-card .thumb { position: relative; aspect-ratio: 16 / 9; background: var(--cw-hover); border-radius: var(--cw-radius); overflow: hidden;
      display: grid; place-items: center; }
    .cw-card .info { display: flex; gap: 10px; align-items: flex-start; padding-top: 4px; }
    .cw-card .info .t { line-height: 1.35; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .cw-song .len { font-variant-numeric: tabular-nums; min-width: 3.5em; text-align: right; }
    @media (max-width: 640px) { .cw-song .when { display: none; } }
    .cw-card .thumb.sq { aspect-ratio: 1; }
    .cw-card .thumb img { width: 100%; height: 100%; object-fit: cover; }
    .cw-card .dur { position: absolute; right: 6px; bottom: 6px; background: rgba(0,0,0,.8); color: #fff; font-size: var(--cw-text-xs);
      padding: 1px 5px; border-radius: 4px; }
    .cw-card .kind { position: absolute; left: 6px; top: 6px; background: rgba(0,0,0,.7); color: #fff; font-size: var(--cw-text-xs);
      padding: 1px 6px; border-radius: 4px; }
    .cw-card .t { font-weight: 600; overflow-wrap: anywhere; }
    .cw-card .s { color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-card .by, .cw-song .by { cursor: pointer; }
    .cw-card .by:hover, .cw-song .by:hover { text-decoration: underline; }
    .cw-card .acts { display: flex; gap: 6px; flex-wrap: wrap; }
    .cw-note { break-inside: avoid; margin: 0 0 var(--cw-space-3); border: 1px solid var(--cw-line); border-radius: var(--cw-radius);
      background: var(--cw-surface); padding: 12px 14px 6px; cursor: default; position: relative; display: block; gap: 0; }
    .cw-note[style*="background"] { color: var(--cw-on-pastel); border-color: transparent; }
    .cw-note .t { margin-bottom: 6px; }
    .cw-note .b { overflow-wrap: anywhere; max-height: 18em; overflow: hidden; }
    .cw-paste { display: grid; gap: 6px; padding: var(--cw-space-3); border: 1px solid var(--cw-line); border-radius: var(--cw-radius); background: var(--cw-surface); color: inherit; text-decoration: none; min-width: 0; }
    .cw-paste .t { font-weight: 600; }
    .cw-paste .s { font-size: var(--cw-text-xs); color: var(--cw-muted); margin: 0; }
    .cw-paste pre.code { margin: 0; padding: var(--cw-space-2); max-height: 14em; overflow: auto; background: var(--cw-hover); border-radius: var(--cw-radius-sm);
      font: 12.5px/1.5 ui-monospace, Menlo, Consolas, monospace; white-space: pre; tab-size: 2; }
    .cw-page .cw-paste pre.code { max-height: none; font-size: var(--cw-text-sm); }
    .cw-note .s { margin-top: 6px; font-size: var(--cw-text-xs); }
    .cw-note .acts { gap: 2px; margin-top: 6px; }
    .cw-note .acts button { border: 0; background: none; cursor: pointer; font-size: 15px; padding: var(--cw-space-1) 6px; border-radius: 50%; color: inherit; }
    .cw-note .acts button:hover { background: var(--cw-hover); }
    .cw-note .corner { position: absolute; top: 6px; right: 6px; }
    .cw-note .below { margin-top: var(--cw-space-2); }
    .cw-marks { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
    .cw-marks:not(:has(.nsfw, .tag, .cw-chip)) { display: none; }
    .cw-marks .tag { border: 0; background: none; color: var(--cw-accent); font: inherit; font-size: var(--cw-text-xs); padding: 0 2px; cursor: pointer; }
    .cw-marks .tag:hover { text-decoration: underline; }
    .cw-marks .nsfw { font-size: var(--cw-text-xs); }
    .cw-embed { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; margin: var(--cw-space-2) 0; }
    .cw-file { border: 1px solid var(--cw-line); border-radius: var(--cw-radius); background: var(--cw-surface); overflow: hidden;
      grid-template-rows: 120px auto; cursor: pointer; position: relative; gap: 0; }
    .cw-file:hover { border-color: var(--cw-muted); }
    .cw-file .pic { display: grid; place-items: center; overflow: hidden; }
    .cw-file .pic img { width: 100%; height: 100%; object-fit: cover; }
    .cw-file .cap { padding: 6px 8px; display: grid; gap: 2px; min-width: 0; }
    .cw-file .n { font-size: var(--cw-text-sm); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .cw-file .s { font-size: var(--cw-text-xs); }
    .cw-file .more { position: absolute; top: 6px; right: 6px; padding: 4px; line-height: 0; border-radius: 50%; background: var(--cw-surface);
      border: 1px solid var(--cw-line); cursor: pointer; font: inherit; color: inherit; }
    .cw-file .menu { position: absolute; top: 28px; right: 4px; z-index: 5; display: grid; background: var(--cw-surface); border: 1px solid var(--cw-line);
      border-radius: var(--cw-radius-sm); box-shadow: var(--cw-shadow-lg); padding: 4px; }
    .cw-file .menu button, .cw-file .menu a { border: 0; background: none; text-align: left; padding: 6px 10px; font: inherit; color: inherit; text-decoration: none; cursor: pointer; }
    .cw-file .menu button:hover, .cw-file .menu a:hover { background: var(--cw-hover); }
}`;
  style.textContent += `
    .cw-post { display: block; color: inherit; text-decoration: none; min-width: 0; }
    .cw-post.link { border-bottom: 1px solid var(--cw-line); }
    .cw-post.link:hover { background: var(--cw-hover); cursor: pointer; }
    .cw-post .in { padding: var(--cw-space-4) var(--cw-space-2) var(--cw-space-3); display: grid; gap: 6px; min-width: 0; }
    .cw-post.full .in { padding-top: var(--cw-space-2); gap: var(--cw-space-3); }
    .cw-post h1 { margin: 0; font-size: var(--cw-text-2xl); letter-spacing: -.01em; line-height: 1.3; font-weight: 700; overflow-wrap: anywhere; }
    .cw-post .acts { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-top: 2px; }
    .cw-post .meta { display: flex; flex-wrap: wrap; gap: 2px 7px; align-items: center; color: var(--cw-muted); font-size: var(--cw-text-sm); }
    .cw-post .meta .by { color: var(--cw-fg); font-weight: 600; }
    .cw-post .meta .cw-i { font-size: 1em; }
    .cw-post .meta .b { color: var(--cw-fg); font-weight: 700; }
    .cw-post .meta .by:hover { text-decoration: underline; cursor: pointer; }
    .cw-post h3 { margin: 0; font-size: var(--cw-text-lg); line-height: 1.3; font-weight: 600; overflow-wrap: anywhere; }
    .cw-post .text { overflow-wrap: anywhere; line-height: 1.55; margin: 0; }
    .cw-post.link .text { color: var(--cw-muted); }
    /* NOTHING HIDES UNTIL HOVER (a touch screen has none): what is there is shown. */
    .cw-stack { position: relative; margin: 6px 0; --stack-h: 340px; }
    @media (max-width: 480px) { .cw-stack { --stack-h: 240px; } }
    .cw-stack .vp { height: var(--stack-h); border: 1px solid var(--cw-line); border-radius: var(--cw-radius); overflow: hidden; background: var(--cw-bg);
      display: flex; align-items: center; justify-content: center; }
    .cw-stack .vp > * { width: 100%; height: 100%; max-width: none !important; max-height: none !important; margin: 0 !important; border: 0 !important; border-radius: 0 !important; }
    .cw-stack .vp img { object-fit: cover; }
    .cw-stack .vp video { object-fit: contain; background: #000; }
    .cw-stack .nav { position: absolute; top: calc(var(--stack-h) / 2); transform: translateY(-50%); background: rgba(0,0,0,.45); color: #fff; border: 0;
      border-radius: 50%; width: 34px; height: 34px; font-size: var(--cw-text-xl); line-height: 1; cursor: pointer; z-index: 3; }
    .cw-stack .nav.prev { left: 8px; } .cw-stack .nav.next { right: 8px; }
    .cw-stack .dots { display: flex; gap: 6px; justify-content: center; margin-top: 6px; }
    .cw-stack .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--cw-line); cursor: pointer; }
    .cw-stack .dot.on { background: var(--cw-accent); }
    .cw-post.link .text .preview { display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; margin: 0; }
    /* A TILE on a wall (Board): its picture first, edge to edge; its words; what can be done at its foot, level with its neighbours'. */
    .cw-post.tile { display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr); border-radius: var(--cw-radius); background: var(--cw-chrome); overflow: clip; cursor: pointer; box-shadow: inset 0 0 0 1px var(--cw-line); }
    .cw-post.tile:hover { box-shadow: 0 0 0 2px var(--cw-line); }
    .cw-post.tile .cw-stack { margin: 0; --stack-h: 210px; }
    .cw-post.tile .cw-stack .vp { border: 0; border-radius: 0; }
    .cw-post.tile .cw-stack .dots { position: absolute; left: 0; right: 0; bottom: 8px; margin: 0; }
    .cw-post.tile .in { grid-row: 2; padding: var(--cw-space-4) var(--cw-space-4) var(--cw-space-3); display: flex; flex-direction: column; gap: 8px; }
    .cw-post.tile h3 { font-size: var(--cw-text-xl); line-height: 1.25; font-weight: 650; letter-spacing: -.01em; }
    .cw-post.tile .text { color: var(--cw-muted); flex: 1 0 auto; }
    .cw-post.tile .text .preview { display: -webkit-box; -webkit-line-clamp: 7; -webkit-box-orient: vertical; overflow: hidden; margin: 0; }
    .cw-post.tile.pic .text .preview { -webkit-line-clamp: 2; }
    .cw-post.tile .acts { margin: 4px 0 0 -4px; }
    .cw-track { display: flex; flex-wrap: wrap; gap: 6px 12px; align-items: baseline; padding: 6px 0; border-bottom: 1px solid var(--cw-line); }
    .cw-track .n { font-weight: 600; }
    .cw-track .acts { display: flex; gap: 6px; margin-left: auto; }`;
  document.head.append(style);
  // Read LATER (they use cards themselves: `attachments` shows a file as its card): taken as they arrive.
  const later = {};
  for (const n of ["markdown", "attachments", "space"]) ctx.background("cards: ctx.require", ctx.require(n).then(m => (later[n] = m)));
  const when = (n, f) => {
    if (later[n]) return f(later[n]);
    const ph = document.createElement("span");
    ctx.optional("cards: ctx.require", ctx.require(n).then(m => ph.replaceWith(f(m) ?? "")), () => ph.remove());
    return ph;
  };
  const theme = await ctx.require("theme");
  const { h, icon, blank, face } = theme;
  const ago = theme.when;
  // What stands for a thing with no picture: its domain's app icon, or a sheet of paper.
  const blankOf = d => blank(["video", "audio", "image", "book"].includes(d) ? d : "file");
  // A COLOUR of its own for a thing (always the same: from its id).
  const tint = seed => face("", seed).style.getPropertyValue("--of");
  // Its COUNTED SIGNALS (`signals`: views, saves, shares — over the list's window): " · 3 views · 1 save".
  // Its counts, and its LEVEL (rewards §5a): who may open it.
  // A LEVEL'S ITEM shows no body on a card (its page decides who opens it: `item-page`).
  const gated = it => it?.meta?.level === "pro" || it?.meta?.level === "vip";
  const counted = it => signals.summary(it) + (it?.meta?.level === "pro" || it?.meta?.level === "vip" ? ` · ${it.meta.level.toUpperCase()}` : "");
  const clock = d => {
    d = Math.round(d || 0);
    const hh = Math.floor(d / 3600);
    const mm = Math.floor((d % 3600) / 60);
    const ss = String(d % 60).padStart(2, "0");
    return hh ? `${hh}:${String(mm).padStart(2, "0")}:${ss}` : `${mm}:${ss}`;
  };
  // The author: their name, opening their CARD (`person`: and Open, their home).
  const author = (did, app) =>
    // Their name: their CARD (what can be done with them, and Open: their home).
    directory.nameEl(did, "span", { className: "by", onclick: e => (e.preventDefault(), e.stopPropagation(), ctx.require("person").then(p => p.open(e.target, did))) });

  // VIDEO and AUDIO: a thumbnail (its preview, its length, its kind when not the plain one), its title, who and when.
  // (`played`: under its player, which has its picture and its length already.)
  function media(it, { href, actions, by, played = false }) {
    const domain = kinds.domain(it.kind);
    const audio = domain === "audio";
    const f = it.files?.find(x => x.type === MANIFEST || /^(video|audio)\//.test(x.type ?? "")) ?? it.files?.[0] ?? null;
    return h(
      "a",
      { className: "cw-card", href },
      played ? null : h(
        "div",
        { className: `thumb${audio ? " sq" : ""}` },
        f?.preview ? (audio ? h("img", { src: f.preview, alt: "" }) : theme.framed(f.preview)) : blankOf(domain),
        f?.duration ? h("span", { className: "dur", textContent: clock(f.duration) }) : null,
        it.kind !== domain ? h("span", { className: "kind", textContent: kinds.of(it.kind)?.label ?? it.kind }) : null,
      ),
      h(
        "div",
        { className: "info" },
        by && !audio ? directory.faceEl(it.by, 34) : null,
        h(
          "div",
          { style: "min-width:0" },
          h("div", { className: "t", textContent: it.title }),
          audio && madeBy(it) ? h("div", { className: "s" }, maker(it, href)) : null,
          h("div", { className: "s" }, by ? author(it.by, items.appOf(it.kind)) : null, `${by ? " · " : ""}${ago(it.at)}${counted(it)}${it.private ? " · only you" : ""}`),
        ),
      ),
      actions.length ? h("div", { className: "acts", onclick: e => e.preventDefault() }, ...actions) : null,
    );
  }

  const madeBy = it => it.meta?.artist ?? it.meta?.show ?? it.meta?.author ?? null;
  // WHO MADE A SONG (or its show), within a card that is itself a link: opens THEIR page (`media-catalog`), beside the
  // item's own, in the place that link is in.
  const maker = (it, href, name = madeBy(it)) => {
    const [, base] = /^(#.+?)\/p\/./.exec(href ?? "") ?? [];
    if (!base) return h("span", { textContent: name });
    const open = async () => {
      const at = (await ctx.require("media-catalog")).placesOf(it).find(x => ["artist", "show", "book", "author"].includes(x.by));
      location.hash = at ? `${base}/${at.path}` : href;
    };
    return h("span", { className: "by", textContent: name, onclick: e => (e.preventDefault(), e.stopPropagation(), ctx.background("cards: maker", open())) });
  };
  // A TRACK in a library: a row — its cover, its title over who made it, when it was added, how long it is.
  function track(it, { href = items.pageOf(it.ref, it.kind) } = {}) {
    const f = it.files?.find(x => x.type === MANIFEST || /^audio\//.test(x.type ?? "")) ?? it.files?.[0] ?? null;
    const r = theme.row({
      href,
      pic: f?.preview ? h("img", { src: f.preview, alt: "" }) : icon("audio"),
      name: it.title,
      sub: [...(madeBy(it) ? [maker(it, href), " · "] : []), author(it.by, "audio"), `${it.kind !== "audio" ? ` · ${kinds.of(it.kind)?.label ?? it.kind}` : ""}${counted(it)}${it.private ? " · only you" : ""}`].filter(Boolean),
      end: [h("span", { className: "when", textContent: ago(it.at) }), f?.duration ? h("span", { className: "len", textContent: clock(f.duration) }) : null].filter(Boolean),
    });
    r.classList.add("cw-song");
    return r;
  }

  // A NOTE: its colour, title and text (cut short), who wrote it (someone else's), its tools on hover.
  function note(it, { href, actions, by, corner, below, open }) {
    const c = h(
      href ? "a" : "div",
      { className: "cw-card cw-note", ...(href ? { href } : { tabIndex: 0 }) },
      it.title ? h("div", { className: "t", textContent: it.title }) : null,
      it.body && !gated(it) ? h("div", { className: "b" }, when("markdown", m => m.render(it.body, it.files ?? [], { item: it.ref ?? null, tags: items.tagsOf(it) }))) : null,
      below ? h("div", { className: "below" }, below) : null,
      by ? h("div", { className: "s" }, author(it.by, "note")) : null,
      corner ? h("div", { className: "corner" }, corner) : null,
      actions.length ? h("div", { className: "acts" }, ...actions) : null,
    );
    if (it.meta?.color) c.style.background = theme.colourOf(it.meta.color);
    if (open) (c.onclick = e => !e.target.closest("button, .corner, .below, .by") && open()), (c.onkeydown = e => e.key === "Enter" && open());
    return c;
  }

  // A FILE (an image, a document, any file): its picture (an image's preview) or its kind's icon, its name, who, its
  // size and date; its actions in a ⋯ menu; a click opens it (`open`).
  const sizeOf = (await ctx.require("theme")).size;
  function file(it, { actions, by, open, below }) {
    const ref = it.files?.[0] ?? {};
    const image = kinds.mediaOf(ref)?.domain === "image";
    const src = ref.preview ?? (image && ref.inline ? `data:${ref.type};base64,${ref.inline}` : null);
    const menu = h("div", { className: "menu", hidden: true }, ...actions);
    menu.onclick = () => (menu.hidden = true);
    return h(
      "div",
      { className: "cw-card cw-file", title: ref.name ?? it.title, onclick: e => !e.target.closest(".more, .menu, .by") && open?.() },
      h("div", { className: "pic" }, src ? h("img", { src, alt: "" }) : blankOf(kinds.mediaOf(ref)?.domain)),
      h("div", { className: "cap" }, h("span", { className: "n", textContent: ref.name ?? it.title }), h("span", { className: "s" }, by ? author(it.by, "drive") : null, `${by ? " · " : ""}${sizeOf(ref.size ?? 0)}${it.at ? ` · ${ago(it.at)}` : ""}`), below ?? null),
      actions.length ? h("button", { type: "button", className: "more", title: "More", ariaLabel: "More", onclick: () => (menu.hidden = !menu.hidden) }, icon("more")) : null,
      menu,
    );
  }

  // A CAROUSEL (Grid's media stack): a post's photos and videos, one at a time at one height — ‹ › and its dots, a
  // swipe on a phone; one alone as it is; none: nothing. At most 8.
  const VISUAL = new Set(["image", "video"]);
  function carousel(slides) {
    slides = slides.filter(Boolean).slice(0, 8);
    if (!slides.length) return null;
    const vp = h("div", { className: "vp" });
    const wrap = h("div", { className: `cw-stack${slides.length > 1 ? " multi" : ""}`, onclick: e => e.stopPropagation() }, vp);
    if (slides.length === 1) return vp.append(slides[0]), wrap;
    let at = 0;
    const dots = slides.map((_, i) => h("span", { className: "dot", onclick: e => (e.stopPropagation(), show(i)) }));
    const show = i => {
      at = (i + slides.length) % slides.length;
      vp.replaceChildren(slides[at]);
      dots.forEach((d, j) => d.classList.toggle("on", j === at));
    };
    wrap.append(
      h("button", { type: "button", className: "nav prev", textContent: "‹", title: "Previous", onclick: e => (e.stopPropagation(), show(at - 1)) }),
      h("button", { type: "button", className: "nav next", textContent: "›", title: "Next", onclick: e => (e.stopPropagation(), show(at + 1)) }),
      h("div", { className: "dots" }, ...dots),
    );
    let x0 = null;
    vp.addEventListener("touchstart", e => (x0 = e.touches[0].clientX), { passive: true });
    vp.addEventListener("touchend", e => {
      if (x0 == null) return;
      const dx = e.changedTouches[0].clientX - x0;
      if (Math.abs(dx) > 40) show(at + (dx < 0 ? 1 : -1));
      x0 = null;
    });
    show(0);
    return wrap;
  }

  // A POST (any text item: a post, a link, a question…): where it is, who and when, its title; in a list its text cut
  // short and its files' thumbnails (a list never plays anything) — on its own page (`body`) its content whole.
  function text(it, { href, actions, by, open, lead, body, tile, where: placed = true }) {
    const list = !body;
    const where = it.board && placed ? h("span", { className: "b", textContent: it.board.name ?? it.board.id?.slice(0, 8) }) : null;
    if (where) when("space", s => void (where.textContent = s.shown(it.board)));
    const stack = m => carousel(it.files.filter(f => VISUAL.has(m.kindOf(f))).map(f => m.fileView(f, { item: it.ref, alt: it.title })));
    const pictured = tile && it.files?.some(f => /^(image|video)\//.test(f.type ?? "") || f.type === MANIFEST);
    // WHO posted it, where and when; the title; the text (cut short in a list; whole on its page); then ONE row of what
    // can be done — its votes (`lead`) first — the same in a list and on its page.
    const c = h(
      list && href ? "a" : "article",
      { className: `cw-post${tile ? ` tile${pictured ? " pic" : ""}` : list ? " link" : " full"}`, ...(list && href ? { href } : {}) },
      pictured ? when("markdown", stack) : null,
      h(
        "div",
        { className: "in" },
        h(
          "div",
          { className: "meta" },
          by ? directory.faceEl(it.by, 24) : null,
          by ? author(it.by, "board") : null,
          where ? h("span", { textContent: "in" }) : null,
          where,
          it.pub ? h("span", { title: "Public" }, icon("globe")) : null,
          it.private ? h("span", {}, icon("lock"), " only you") : null,
          h("time", { textContent: ago(it.at), title: new Date(it.at).toLocaleString() }),
          it.edited ? h("span", { textContent: "(edited)" }) : null,
          counted(it) ? h("span", { textContent: counted(it).slice(1) }) : null,
        ),
        it.title ? h(list ? "h3" : "h1", { textContent: it.title }) : null,
        // In a list (Grid's): its photos and videos first, as ONE carousel; then its text cut short; then any other file.
        body ??
          h(
            "div",
            { className: "text" },
            it.files?.length && !pictured ? when("markdown", stack) : null,
            it.body && !gated(it) ? when("markdown", m => h("p", { className: "preview", textContent: m.plain(it.body) })) : null,
            it.files?.length ? when("markdown", m => when("attachments", a => (it.files.some(f => !VISUAL.has(m.kindOf(f))) ? a.show(it.files.filter(f => !VISUAL.has(m.kindOf(f))), { item: it.ref ?? null }) : null))) : null,
          ),
        lead || actions.length ? h("div", { className: "acts", onclick: e => e.stopPropagation() }, lead, ...actions) : null,
      ),
    );
    if (list && open && !href) c.onclick = e => !e.target.closest("button, a, .by, .cw-votes") && open();
    return c;
  }

  // A CAPTION track (subtitles, lyrics, a transcript): its label and language, who made it and where it is kept, the
  // item it is for (`about`: its link, given), its tools.
  function caption(it, { actions, by, below }) {
    return h(
      "div",
      { className: "cw-track" },
      h("span", { className: "n", textContent: it.label || it.lang || "Subtitles" }),
      h("span", { className: "s", textContent: it.lang || "—" }),
      by ? h("span", { className: "s" }, "by ", author(it.by, "caption"), it.place ? ` · in ${it.place.name ?? "a space"}` : "") : null,
      below,
      actions.length ? h("span", { className: "acts" }, ...actions) : null,
    );
  }

  // A PICTURE on a wall (Images): the picture itself (its preview), its title and who under it.
  function picture(it, { href = items.pageOf(it.ref, it.kind), by = true, actions = [], shown = null } = {}) {
    const ref = it.files?.find(x => kinds.mediaOf(x)?.domain === "image") ?? it.files?.[0] ?? {};
    const src = ref.preview ?? (ref.inline ? `data:${ref.type};base64,${ref.inline}` : null);
    return h(
      "a",
      { className: "cw-pic", href },
      shown ?? (src ? h("img", { src, alt: it.title ?? "", loading: "lazy" }) : h("div", { className: "none" }, blankOf("image"))),
      h("div", { className: "over" }, h("div", { className: "t", textContent: it.title }), h("div", { className: "s" }, by ? author(it.by, "image") : null, `${by ? " · " : ""}${ago(it.at)}${it.kind !== "image" ? ` · ${kinds.of(it.kind)?.label ?? it.kind}` : ""}${counted(it)}${it.private ? " · only you" : ""}`), marks(it)),
      actions.length ? h("div", { className: "acts", onclick: e => (e.preventDefault(), e.stopPropagation()) }, ...actions) : null,
    );
  }

  // A BOOK with no cover: bound in a colour of its own, its title and author on it.
  const cloth = it => {
    const c = h("div", { className: "cloth" }, h("b", { textContent: it.title || "Untitled" }), h("span", { textContent: it.meta?.author ?? it.meta?.writer ?? "" }));
    c.style.setProperty("--of", tint(it.ref));
    return c;
  };
  // A BOOK on a shelf: its cover (its preview), its title, its author (or a comic's writer), who and when.
  function book(it, { href, actions, by }) {
    const f = it.files?.find(x => kinds.mediaOf(x)?.domain === "book") ?? it.files?.[0] ?? null;
    return h(
      "a",
      { className: "cw-card cw-book", href },
      h("div", { className: "cover" }, f?.preview ? h("img", { src: f.preview, alt: "" }) : cloth(it), it.kind !== "book" ? h("span", { className: "kind", textContent: kinds.of(it.kind)?.label ?? it.kind }) : null),
      h("div", { className: "t", textContent: it.title }),
      it.meta?.author || it.meta?.writer ? h("div", { className: "s", textContent: it.meta.author ?? it.meta.writer }) : null,
      h("div", { className: "s" }, by ? author(it.by, "book") : null, `${by ? " · " : ""}${ago(it.at)}${f?.pages ? ` · ${f.pages} pages` : ""}${counted(it)}${it.private ? " · only you" : ""}`),
      actions.length ? h("div", { className: "acts", onclick: e => e.preventDefault() }, ...actions) : null,
    );
  }

  // ITS MARKS, the same on every look: 🔞 (tagged NSFW — shown because this person chose to see it, or theirs), its
  // TAGS (public, its author's: each opens every item with it, `#/tag/<tag>`) and this person's LABELS on it (private:
  // `label-menu`, one key for every kind). `labels: false`: the look shows them already (Notes' own chips).
  function marks(it, { labels = true } = {}) {
    const tags = items.tagsOf(it);
    const go = t => e => (e.preventDefault(), e.stopPropagation(), (location.hash = `#/tag/${encodeURIComponent(t)}`));
    return h(
      "div",
      // A click on its marks never follows the card's own link (a video's, a book's).
      { className: "cw-marks", onclick: e => (e.stopPropagation(), e.preventDefault()) },
      items.isNsfw(it) ? h("span", { className: "nsfw", title: "Adult content (NSFW)", textContent: "18+" }) : null,
      ...tags.filter(t => t !== "nsfw").map(t => h("button", { type: "button", className: "tag", textContent: `#${t}`, title: `Everything tagged #${t}`, onclick: go(t) })),
      // Tags OTHERS put on it (the tag signal: each with how many put it), beside its author's.
      ...Object.entries(it.counts?.tag ?? {})
        .filter(([t]) => !tags.includes(t))
        .sort((a, b) => b[1] - a[1])
        .map(([t, n]) => h("button", { type: "button", className: "tag", textContent: `#${t} ${n}`, title: `${n} ${n === 1 ? "person" : "people"} tagged it #${t}`, onclick: go(t) })),
      labels && it.ref ? labelUI.chips(labelUI.key(it.ref)) : null,
    );
  }

  // Each kind's look: its own (a caption), else its domain's.
  // A PASTE: its title, its language, its code coloured (`highlight`) — whole on its page, its first lines in a list;
  // an expired one says so (the text not shown).
  function paste(it, { href, actions, by, open }) {
    const expired = !!it.meta?.expires && it.meta.expires < Date.now();
    const pre = h("pre", { className: "code" }, gated(it) ? icon("lock") : when("highlight", hl => hl.code(String(it.body ?? ""), it.meta?.language)));
    const lang = it.meta?.language && it.meta.language !== "plain" ? it.meta.language : "text";
    const c = h(
      href ? "a" : "div",
      { className: "cw-card cw-paste", ...(href ? { href } : { tabIndex: 0 }) },
      h("div", { className: "t", textContent: it.title || "Untitled paste" }),
      h("div", { className: "s" }, `${lang}`, it.meta?.expires ? ` · ${expired ? "expired" : `expires ${ago(it.meta.expires)}`}` : "", it.meta?.unlisted ? " · unlisted" : "", by ? h("span", {}, " · ", author(it.by, "paste")) : null),
      expired ? h("p", { className: "s", textContent: "This paste has expired." }) : pre,
      actions.length ? h("div", { className: "acts" }, ...actions) : null,
    );
    if (open) c.onclick = e => !e.target.closest("button, .by") && open();
    return c;
  }
  // A LINK (Bookmarks): as anything written, with where it goes under its name (`links`).
  function link(it, o) {
    const c = text(it, o);
    const to = links.goes(it);
    const t = c.querySelector(".in > h3, .in > h1");
    t ? t.after(to) : c.querySelector(".in > .meta").after(to);
    return c;
  }
  // A TEMPLATE: what it is and whose app's, said; how it looks is its page's (`template-view`).
  function template(it, o) {
    const c = text({ ...it, files: [] }, o);
    const t = kinds.templateOf(it);
    (c.querySelector(".in > h3, .in > h1") ?? c.querySelector(".in > .meta")).after(h("p", { className: "s", style: "margin:0;color:var(--cw-muted);font-size:var(--cw-text-sm)", textContent: t ? `${t.name} template for ${t.appName}` : "A template this version cannot show yet" }));
    return c;
  }
  // A WEBSITE someone published and listed (`site-listing`): how it looks, and opening it, are its page's.
  function website(it, o) {
    const c = text({ ...it, files: [] }, o);
    (c.querySelector(".in > h3, .in > h1") ?? c.querySelector(".in > .meta")).after(h("p", { className: "s", style: "margin:0;color:var(--cw-muted);font-size:var(--cw-text-sm)", textContent: "Website made in Builder" }));
    return c;
  }
  const LOOKS = { template, website, video: media, audio: media, book, note, file, image: file, document: file, text, caption, paste, wiki: text, vote: text, bundle: text, link };
  function card(it, { href = items.pageOf(it.ref, it.kind), actions = [], by = true, corner = null, below = null, open = null, lead = null, body = null, tile = false, where = true } = {}) {
    // (A kind without a look of its own — a form, a document, a kind a later app brings — is its title and its words: one
    // such item threw here, and the whole list it was in, a person's Latest, stayed empty; 12-27.)
    const look = LOOKS[it.kind] ?? LOOKS[kinds.domain(it.kind)] ?? text;
    // Its marks: in the look's own place below it (a note, a file), else after it.
    const m = marks(it, { labels: !below });
    if (look === note || look === file) return look(it, { href, actions, by, corner, below: below ? h("div", {}, below, m) : m, open, lead, body });
    const el = look(it, { href, actions, by, corner, below, open, lead, body, tile, where });
    // (Above what can be done with it: its action row stays last.)
    const box = el.querySelector(".in") ?? el;
    box.insertBefore(m, [...box.children].find(x => x.classList.contains("acts")) ?? null);
    return el;
  }
  // AN ITEM EMBEDDED — in a post, a comment, a message, a note, a mail: by its reference, read as its reader may (what
  // they may not read is said, never shown); its kind's look: a video or an audio its player, the rest its card.
  // Not there YET (its place still arriving on a page just opened): drawn when it arrives — as every list is, on
  // `items`' changes — until then said not to be available.
  // Those WAITING are asked again together, once the changes pause, at most once in 2 s, one question for each item however
  // many places show it; one taken off the page waits no more. (Each asked at every change by itself: a conversation of 24
  // items, drawn again as its messages arrive, asked thousands of times and the page stopped answering, 12-29.)
  const waiting = new Set(); // { ph, draw, was } not drawn yet
  const asking = new Map(); // ref → its read, under way
  const readOnce = ref => {
    if (!asking.has(ref)) asking.set(ref, items.get.strict(ref).finally(() => asking.delete(ref)));
    return asking.get(ref);
  };
  let again = null;
  const askAgain = () => {
    if (!waiting.size) return;
    again ??= setTimeout(async () => {
      for (const w of waiting) {
        if (w.ph.isConnected) w.was = true;
        else if (w.was || ++w.off > 30) waiting.delete(w);
      }
      await Promise.all([...waiting].map(w => w.draw()));
      again = null;
      if (missed) (missed = false), askAgain();
    }, 2000);
  };
  let missed = false;
  items.onChange(() => (again ? (missed = true) : askAgain()));
  function embed(ref) {
    const ph = h("div", { className: "cw-embed" }, h("span", { className: "s", textContent: "…" }));
    let shown = false;
    const none = () => !shown && ph.replaceChildren(h("span", { className: "s", textContent: "(not available to you)" }));
    const w = { ph, was: false, off: 0 };
    const draw = (w.draw = () =>
      readOnce(ref)
        .then(async it => {
          if (shown) return;
          if (!it) return none();
          shown = true;
          waiting.delete(w);
          // ADULT CONTENT someone chose not to see: said, shown on asking (as its page asks).
          if (items.isNsfw(it) && !(await items.nsfwShown()) && !(await items.visible([it])).length)
            return ph.replaceChildren(h("button", { type: "button", className: "s", textContent: "Adult content, show it", onclick: e => (e.preventDefault(), e.stopPropagation(), show(it)) }));
          await show(it);
        })
        .catch(none));
    // (The picture itself, as wide as the text — its small one alone would be a blur; pressed, its page opens.)
    const wideOf = async it => {
      const ref = it.files?.find(x => kinds.mediaOf(x)?.domain === "image");
      const img = ref && h("span", { className: "cw-md" }, (await ctx.require("markdown")).fileView(ref, { item: it.ref, alt: it.title, wide: true }));
      if (img) img.firstChild.onclick = null;
      return img;
    };
    const show = async it => {
      const main = MEDIA.has(kinds.domain(it.kind)) ? (it.files?.find(x => x.type === MANIFEST || /^(video|audio)\//.test(x.type ?? "")) ?? null) : null;
      if (main) return ph.replaceChildren((await ctx.require("markdown")).fileView(main, { item: it.ref, alt: it.title, wide: true }), media(it, { href: items.pageOf(it.ref, it.kind), actions: [], by: true, played: true }));
      // (A PICTURE is shown as one, and opens its page; its file's card named the file alone.)
      if (kinds.domain(it.kind) === "image") return ph.replaceChildren(picture(it, { shown: await wideOf(it) }));
      // (Shared with chosen people: its group is named as it is, not a place to say.)
      const at = await ctx.optional("cards: items.placeOf", items.placeOf(it), () => null);
      ph.replaceChildren(card(it, { by: true, where: !at?.group }));
    };
    waiting.add(w);
    draw();
    return ph;
  }
  const MEDIA = new Set(["video", "audio"]);

  return { card, picture, track, embed, ago, clock, counted, marks, author, maker, sizeOf };
}
