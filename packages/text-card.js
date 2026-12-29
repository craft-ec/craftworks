// TEXT CARD, a component: A FILE OR AN ITEM ATTACHED IN A TEXT, as an object — a small card where it was put: its icon, its
// name, what it is; a press opens or downloads it. The other of the two ways a thing goes into a text (12-29, onlyabrak: one
// button for Insert and Attach, "either attach as object or display"): DISPLAYED it is drawn whole, as `markdown` does.
// THE TEXT ITSELF SAYS WHICH, in the Markdown any version reads (one from before draws a card as a plain link):
//     ![name](file:KEY)     displayed        [name](file:KEY)               a card
//     ![title](item:REF)    displayed        [title](#/<app>/…/p/<REF>)     a card
//
//   const card = await ctx.require("text-card");
//   card.fileMd(key, ref, attached)   card.itemMd(ref, title, page, attached)   // a thing, as Markdown
//   card.read(md)                                 // what one says: { file | item, title, page?, attached } | null
//   card.isFile(words, ref)                       // a link with the file's own name is its card; other words, a link
//   card.file(ref)   card.item(title, page)       // the card (`onclick` is its user's)
//   card.pick(host, now, on)                      // Display | Attach, as two buttons in `host`; `on(attached)`
//   card.menu(thing, { attached, both, on, off }) // the same over a thing in a text being written, with Remove
const CSS = `@layer components {
    a.cw-tcard.cw-tcard { display: inline-grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 0 var(--cw-space-2); max-width: min(320px, 100%); box-sizing: border-box; margin: 2px 4px 2px 0; padding: 7px 12px 7px 8px; vertical-align: middle;
      border: 1px solid var(--cw-line); border-radius: var(--cw-radius-sm); background: var(--cw-surface); color: var(--cw-fg); text-decoration: none; line-height: 1.3; cursor: pointer; }
    a.cw-tcard.cw-tcard:hover { background: var(--cw-hover); }
    .cw-tcard > .ic { grid-row: 1 / 3; display: grid; place-items: center; width: 34px; height: 34px; border-radius: var(--cw-radius-sm); background: var(--cw-accent-soft); color: var(--cw-accent); }
    .cw-tcard > b { font-size: var(--cw-text-sm); font-weight: 600; }
    .cw-tcard > small { font-size: var(--cw-text-xs); color: var(--cw-muted); }
    .cw-tcard > :is(b, small) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .cw-aspick { display: inline-flex; gap: 2px; padding: 2px; border-radius: var(--cw-radius-pill); background: var(--cw-hover); }
    .cw-aspick button { display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 0 12px; border: 0; border-radius: var(--cw-radius-pill); background: none; color: var(--cw-muted); font: inherit; font-size: var(--cw-text-sm); font-weight: 600; cursor: pointer; }
    .cw-aspick button[aria-pressed=true] { background: var(--cw-surface); color: var(--cw-fg); box-shadow: 0 1px 3px #0003; }
    .cw-asmenu { position: fixed; z-index: 95; display: flex; align-items: center; gap: var(--cw-space-1); padding: 5px; border: 1px solid var(--cw-line); border-radius: var(--cw-radius-pill); background: var(--cw-surface); box-shadow: var(--cw-shadow-lg); }
    @media (pointer: coarse) { .cw-aspick button { min-height: 40px; } }
}`;
const REF = "(?:space:[0-9a-f]{64}|did:craftec:[1-9A-HJ-NP-Za-km-z]{20,64})\\/[A-Za-z0-9_-]{4,80}";
const PAGE = new RegExp(`^#\\/(?:s\\/[0-9a-f]{64}\\/)?([a-z-]{1,24})\\/(?:\\S*\\/)?p\\/(${REF})$`);
const clean = name => String(name ?? "").replace(/[[\]\n\\`*_~|^]/g, " ").replace(/\s+/g, " ").trim();
const bare = name => String(name ?? "").replace(/[^\p{L}\p{N}]+/gu, "");
export async function start(ctx) {
  const [theme, kinds] = await Promise.all(["theme", "kinds"].map(n => ctx.require(n)));
  const { h, icon } = theme;
  document.head.append(h("style", { textContent: CSS }));
  const displays = ref => !!kinds.mediaOf(ref);
  const domainOf = ref => kinds.mediaOf(ref)?.domain ?? "file";

  const fileMd = (key, ref, attached) => `${attached || !displays(ref) ? "" : "!"}[${clean(ref.name) || "file"}](file:${key})`;
  const itemMd = (ref, title, page, attached) => (attached && PAGE.test(page ?? "") ? `[${clean(title) || "Untitled"}](${page})` : `![${clean(title)}](item:${ref})`);
  function read(md) {
    const m = /^(!?)\[([^\]]*)\]\(((?:[^()\s]|\([^()\s]*\))+)\)$/.exec(String(md ?? "").trim());
    if (!m) return null;
    const [, shown, title, to] = m;
    if (to.startsWith("file:")) return { file: to.slice(5), title, attached: !shown };
    if (shown && to.startsWith("item:")) return { item: to.slice(5), title, attached: false };
    const page = shown ? null : PAGE.exec(to);
    return page ? { item: page[2], title, page: to, attached: true } : null;
  }
  const isFile = (words, ref) => !!bare(ref?.name) && bare(words) === bare(ref.name);

  const LABEL = { file: "File" };
  const drawn = (pic, name, about, href = "#") => h("a", { className: "cw-tcard", href, title: name }, h("span", { className: "ic" }, icon(pic)), h("b", { textContent: name }), h("small", { textContent: about }));
  // (A film or a song is kept as the list of its versions, `x.mp4.video.json`: named as what it was, the list's size not said.)
  const LIST = /\.(video|audio)\.json$/;
  const named = ref => String(ref?.name ?? "").replace(LIST, "") || "file";
  const file = ref => drawn(domainOf(ref), named(ref), [LABEL[domainOf(ref)] ?? kinds.media().find(m => m.domain === domainOf(ref))?.label, LIST.test(ref.name ?? "") ? null : theme.size(ref.size ?? 0)].filter(Boolean).join(" · "));
  function item(title, page) {
    const app = PAGE.exec(page)?.[1] ?? "board";
    return drawn(app, title || "Untitled", app === "board" ? "Post" : app === "blog" ? "Article" : `${app[0].toUpperCase()}${app.slice(1)}`, page);
  }

  // THE TWO WAYS, as one switch.
  function pick(host, now, on) {
    const draw = attached => host.replaceChildren(...[[false, "image", "Display", "Shown whole, in the text"], [true, "clip", "Attach", "A small card in the text, that opens it"]].map(([v, pic, text, title]) =>
      h("button", { type: "button", title, ariaPressed: String(v === attached), onmousedown: e => e.preventDefault(), onclick: () => (draw(v), v !== attached && on(v)) }, icon(pic), text)));
    host.classList.add("cw-aspick");
    draw(now);
    return host;
  }
  // …OVER A THING in the text being written (pressed there): how it goes in, changed; or taken out. `both`: it can be
  // displayed at all (any other file is a card always).
  let shut = null;
  function menu(thing, { attached, both = true, on, off }) {
    shut?.();
    const box = h("div", { className: "cw-asmenu", role: "toolbar", ariaLabel: "How it goes in" }, both ? pick(h("span"), attached, v => (close(), on(v))) : null, h("button", { type: "button", className: "cw-btn icon", title: "Remove", ariaLabel: "Remove", onmousedown: e => e.preventDefault(), onclick: () => (close(), off()) }, icon("close")));
    const outside = e => !box.contains(e.target) && close();
    const moved = () => Math.abs(thing.getBoundingClientRect().top - r.top) > 4 && close();
    const close = (shut = () => {
      shut = null;
      box.remove();
      removeEventListener("pointerdown", outside, true);
      removeEventListener("scroll", moved, true);
      removeEventListener("keydown", close, true);
    });
    (thing.closest("dialog[open]") ?? document.body).append(box);
    const [r, w, t] = [thing.getBoundingClientRect(), box.offsetWidth, box.offsetHeight];
    box.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
    box.style.top = `${r.top - t - 6 > 8 ? r.top - t - 6 : Math.min(r.bottom + 6, innerHeight - t - 8)}px`;
    addEventListener("pointerdown", outside, true);
    addEventListener("scroll", moved, true);
    addEventListener("keydown", close, true);
    return box;
  }
  return { named, fileMd, itemMd, read, isFile, displays, file, item, pick, menu };
}
